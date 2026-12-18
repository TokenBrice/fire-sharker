// Fire Sharker — Core Sector 7 boss table (per-sector split of the Core V2 barrel; the S7 lane owns this file in Waves 2–3).
// Wave 2 (D-079 / D-080 / D-084): rebuilt as the OBSIDIAN OUROBOROS — a 10-part articulated burrowing & air-breaching
// caldera drill-wyrm on Boss Rig v2. One drill head, eight `chain_follow` basalt segments and a tail stinger trail the head's
// exact wake along the 256-sample trail ring; every part shares one `presence` burrow cycle (the head breaches into the air
// layer through `layerOverride`), and the vents alternate through an even/odd `partShutterCycle`.
// Pure declarative integer content: ZERO `Math.*`, ZERO float literals, ZERO raw division operators.
import {
  BOSS_CORE_ARMOR_MULT_BPS,
  COOP_BOSS_HP_SCALE_BPS,
  ENEMY_BULLET_FAST_FX,
  ENEMY_BULLET_MED_FX,
  ENEMY_BULLET_SLOW_FX,
} from '../../sim/constants';
import type { BossDef, BossPartDef, BossPartId, BossPresenceCycleDef, EnemyAttackDef } from '../types';

/* ------------------------------------------------------------------ */
/* Part ids (locked: `BossPartId` and the S7 Ouroboros render rig)      */
/* ------------------------------------------------------------------ */

const CORE_ID: BossPartId = 'boss_s7_magma_behemoth_core';
const STINGER_ID: BossPartId = 'boss_s7_wyrm_stinger';
const SEG_0: BossPartId = 'boss_s7_wyrm_seg_0';
const SEG_1: BossPartId = 'boss_s7_wyrm_seg_1';
const SEG_2: BossPartId = 'boss_s7_wyrm_seg_2';
const SEG_3: BossPartId = 'boss_s7_wyrm_seg_3';
const SEG_4: BossPartId = 'boss_s7_wyrm_seg_4';
const SEG_5: BossPartId = 'boss_s7_wyrm_seg_5';
const SEG_6: BossPartId = 'boss_s7_wyrm_seg_6';
const SEG_7: BossPartId = 'boss_s7_wyrm_seg_7';
const EVEN_SEGMENT_IDS: readonly BossPartId[] = [SEG_0, SEG_2, SEG_4, SEG_6];
const ODD_SEGMENT_IDS: readonly BossPartId[] = [SEG_1, SEG_3, SEG_5, SEG_7];
const CHAIN_PART_IDS: readonly BossPartId[] = [SEG_0, SEG_1, SEG_2, SEG_3, SEG_4, SEG_5, SEG_6, SEG_7, STINGER_ID];

/**
 * HP pool: `v07TtkEnvelope` pins S7 at 26_400 HP solo raw (core + parts = 2_640_000 SubHp) with a 3.5 % bomb cap
 * (92_400). The drill head still carries the larger share so the core-HP phase bar keeps all three phases legible
 * even when a pilot strips the chain first. The neck ring (link 0, the head's `armorGroup` guard) is the sturdiest
 * link at 2_200 HP so the head stays armored and the coil holds into Phase 2 / 3 instead of every link melting
 * before the ring closes; body links sit at 1_000 HP and the stinger at 1_800 HP (never a bullet sponge).
 */
const CORE_HP_SUB = 1_540_000; // 15_400 HP
const NECK_HP_SUB = 220_000; // 2_200 HP
const SEGMENT_HP_SUB = 100_000; // 1_000 HP per basalt body segment
const STINGER_HP_SUB = 180_000; // 1_800 HP

/** `chain_follow` arc distance between links: segments sit 28..224 px behind the head, the stinger 252 px. */
const CHAIN_LINK_FX = 7_168; // 28 px

/**
 * Shared burrow cycle (`boss.elapsedTicks`, ticking through every phase): 9 s surfaced, a 40 t lava-ripple telegraph,
 * 1.5 s intangible underground, then a 40 t surfacing sonar (710 t per lap). The first dive lands at 9 s, inside
 * the opening Phase 1 stretch for every build, so the burrow / air-breach signature reads before the chain strips.
 */
const BURROW_CYCLE: BossPresenceCycleDef = {
  surfaceTicks: 540,
  warningTicks: 40,
  submergedTicks: 90,
};

/** D-084 T5: beam / breach telegraphs tighten to 60 % from Threat 5 (floored at the 24 t sim floor). */
const T5_TELEGRAPH = { bps: 6_000 } as const;

/* ------------------------------------------------------------------ */
/* Attacks                                                             */
/* ------------------------------------------------------------------ */

/** Basalt segment magma vent: a 6-way radial ember fan rippling down the coil (staggered per link). */
function segmentVent(link: number): EnemyAttackDef {
  return {
    pattern: 'radial', cooldownTicks: 240, firstShotDelayTicks: 96 + link * 16, rangeFx: 92_160,
    bulletShape: 'orb', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_MED_FX,
    bulletCount: 6, spreadAng: 1_024, bulletRadiusFx: 448, grazeEligible: true,
  };
}

/** Tail stinger molten lance: a destructible heavy rocket swept at the nearest pilot from the far end of the chain. */
const STINGER_LANCE: EnemyAttackDef = {
  pattern: 'aimed', cooldownTicks: 150, firstShotDelayTicks: 120, rangeFx: 92_160,
  bulletShape: 'needle', bulletDamageSub: 150, bulletSpeedFx: ENEMY_BULLET_MED_FX,
  bulletCount: 1, spreadAng: 0, bulletRadiusFx: 512, grazeEligible: true,
  ordnanceKind: 'heavy_rocket',
};

/** D-084 T4: phase-exclusive cross-coil lance volley from the stinger (never fires below Threat 4). */
const STINGER_CROSS_VOLLEY: EnemyAttackDef = {
  pattern: 'aimed', cooldownTicks: 240, firstShotDelayTicks: 200, rangeFx: 92_160,
  bulletShape: 'needle', bulletDamageSub: 120, bulletSpeedFx: ENEMY_BULLET_FAST_FX,
  bulletCount: 3, spreadAng: 96, bulletRadiusFx: 448, grazeEligible: true,
  minThreatRank: 4,
};

/** D-084 T3: molten shard burst fired where a segment or the stinger cracks. */
const BREAK_SHARD_BURST: EnemyAttackDef = {
  pattern: 'radial', cooldownTicks: 0, firstShotDelayTicks: 0, rangeFx: 92_160,
  bulletShape: 'orb', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_MED_FX,
  bulletCount: 8, spreadAng: 1_024, bulletRadiusFx: 448, grazeEligible: true,
};

/** Phase 1 maw spit: a 3-way aimed ember fan from the drill head. */
const MAW_SPIT: EnemyAttackDef = {
  pattern: 'aimed', cooldownTicks: 150, firstShotDelayTicks: 130, rangeFx: 92_160,
  bulletShape: 'diamond', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_MED_FX,
  bulletCount: 3, spreadAng: 52, bulletRadiusFx: 448, grazeEligible: true,
};

/** Phase 1 slow cinder curtain poured straight down from the maw. */
const CINDER_CURTAIN: EnemyAttackDef = {
  pattern: 'curtain', cooldownTicks: 220, firstShotDelayTicks: 200, rangeFx: 92_160,
  bulletShape: 'orb', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_SLOW_FX,
  bulletCount: 5, spreadAng: 160, bulletRadiusFx: 640, grazeEligible: true,
};

/** Phase 2 lava breach: a telegraphed eruption ring lands under the nearest pilot and bursts into 8 orbs. */
const BREACH_ERUPTION: EnemyAttackDef = {
  pattern: 'curtain', cooldownTicks: 240, firstShotDelayTicks: 60, rangeFx: 92_160,
  bulletShape: 'orb', bulletDamageSub: 150, bulletSpeedFx: 0,
  bulletCount: 1, spreadAng: 0, bulletRadiusFx: 640, grazeEligible: false,
  zoneKind: 'mortar_zone', zoneShape: 'circle', zoneRadiusFx: 5_120,
  zoneTelegraphTicks: 60, zoneDurationTicks: 12,
  threatTelegraph: T5_TELEGRAPH,
};

/** Phase 2 magma lanes: molten slag pools flood the caldera troughs left / right of the plateau. */
const SLAG_LANES: EnemyAttackDef = {
  pattern: 'curtain', cooldownTicks: 300, firstShotDelayTicks: 150, rangeFx: 92_160,
  bulletShape: 'orb', bulletDamageSub: 150, bulletSpeedFx: 0,
  bulletCount: 1, spreadAng: 0, bulletRadiusFx: 640, grazeEligible: false,
  zoneKind: 'slag_pool', zoneShape: 'rect', zoneHalfWFx: 6_144, zoneHalfHFx: 28_672,
  zoneTelegraphTicks: 52, zoneDurationTicks: 90,
};

/** Phase 2 breach beam: the surfaced maw fires a fixed rail straight down the player's column. */
const BREACH_RAIL: EnemyAttackDef = {
  pattern: 'rail_line', cooldownTicks: 300, firstShotDelayTicks: 120, rangeFx: 92_160,
  bulletShape: 'needle', bulletDamageSub: 150, bulletSpeedFx: 0,
  bulletCount: 1, spreadAng: 0, bulletRadiusFx: 1_152, grazeEligible: true,
  isBeam: true, bindToSource: true, beamLengthFx: 69_120, telegraphTicks: 48, durationTicks: 30,
  threatTelegraph: T5_TELEGRAPH,
};

/** Phase 3 open-maw spiral: a rotating 4-arm ember spiral from the coiled head. */
const MAW_SPIRAL: EnemyAttackDef = {
  pattern: 'spiral', cooldownTicks: 60, firstShotDelayTicks: 100, rangeFx: 92_160,
  bulletShape: 'orb', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_SLOW_FX,
  bulletCount: 4, spreadAng: 256, bulletRadiusFx: 512, grazeEligible: true,
  spiralAngPerTick: 11, spiralDir: 1,
};

/** Phase 3 twin sweep: two slowly rotating maw beams that criss-cross the ring. */
const MAW_SWEEP: EnemyAttackDef = {
  pattern: 'beam', cooldownTicks: 240, firstShotDelayTicks: 80, rangeFx: 92_160,
  bulletShape: 'needle', bulletDamageSub: 150, bulletSpeedFx: 0,
  bulletCount: 2, spreadAng: 112, bulletRadiusFx: 1_024, grazeEligible: true,
  isBeam: true, bindToSource: true, beamAngVelAng: 2,
  beamLengthFx: 69_120, telegraphTicks: 50, durationTicks: 30,
  threatTelegraph: T5_TELEGRAPH,
};

/** D-084 T4: Phase 3 cross-coil lance volley from the open maw (never fires below Threat 4). */
const MAW_CROSS_VOLLEY: EnemyAttackDef = {
  pattern: 'aimed', cooldownTicks: 200, firstShotDelayTicks: 140, rangeFx: 92_160,
  bulletShape: 'needle', bulletDamageSub: 120, bulletSpeedFx: ENEMY_BULLET_FAST_FX,
  bulletCount: 5, spreadAng: 96, bulletRadiusFx: 448, grazeEligible: true,
  minThreatRank: 4,
};

/* ------------------------------------------------------------------ */
/* Parts                                                               */
/* ------------------------------------------------------------------ */

/**
 * Basalt segment: a chain link with a magma vent. Even / odd links sit in opposite shutter groups, so the coil always
 * shows an alternating wave of open vents while the closed ones deflect shots. The neck ring (link 0) shares the
 * head's `armorGroup`: the drill head stays armored until the neck is severed.
 */
function segment(id: BossPartId, link: number): BossPartDef {
  return {
    id,
    role: 'hardpoint',
    armorGroup: link === 0 ? 0 : 1,
    maxHpSub: link === 0 ? NECK_HP_SUB : SEGMENT_HP_SUB,
    armorBps: 0,
    hitboxRadiusFx: 3_584, // 14 px
    offsetXFx: 0,
    offsetYFx: 0,
    contactDamageSub: 200,
    scoreReward: 2,
    capacitorValue: 14_000,
    attacks: [segmentVent(link)],
    pose: { kind: 'chain_follow', offsetXFx: 0, offsetYFx: 0, chainIndex: link, segmentLenFx: CHAIN_LINK_FX },
    presence: BURROW_CYCLE,
    onBreakRevenge: { attack: BREAK_SHARD_BURST },
  };
}

const STINGER: BossPartDef = {
  id: STINGER_ID,
  role: 'hardpoint',
  armorGroup: 1,
  maxHpSub: STINGER_HP_SUB,
  armorBps: 0,
  hitboxRadiusFx: 3_072, // 12 px
  offsetXFx: 0,
  offsetYFx: 0,
  contactDamageSub: 250,
  scoreReward: 5,
  capacitorValue: 28_000,
  attacks: [STINGER_LANCE, STINGER_CROSS_VOLLEY],
  pose: { kind: 'chain_follow', offsetXFx: 0, offsetYFx: 0, chainIndex: 8, segmentLenFx: CHAIN_LINK_FX },
  presence: BURROW_CYCLE,
  onBreakRevenge: { attack: BREAK_SHARD_BURST },
};

const CORE: BossPartDef = {
  id: CORE_ID,
  role: 'core',
  armorGroup: 0,
  maxHpSub: CORE_HP_SUB,
  armorBps: 0,
  hitboxRadiusFx: 4_864, // 19 px drill head (the legacy S7 core's shot footprint)
  offsetXFx: 0,
  offsetYFx: 0,
  contactDamageSub: 300,
  scoreReward: 20,
  capacitorValue: 90_000,
  attacks: [],
  presence: BURROW_CYCLE,
  // Air breach: a surfaced head fights on the air layer, so a pilot that drifts into the drill head is rammed.
  layerOverride: 'air',
};

/* ------------------------------------------------------------------ */
/* Sector 7 Boss: Obsidian Ouroboros (26,400 HP, Burrow & Breach Wyrm) */
/* ------------------------------------------------------------------ */

export const BOSS_S7_MAGMA_BEHEMOTH: BossDef = {
  id: 'boss_s7_magma_behemoth',
  layer: 'ground',
  maxHpSub: CORE_HP_SUB,
  coopHpScaleBps: COOP_BOSS_HP_SCALE_BPS,
  coreArmorMultBps: BOSS_CORE_ARMOR_MULT_BPS,
  timeoutTicks: 7_200,
  bombDamageCapSub: 92_400, // 3.5% of 26,400 HP
  extendOnDefeat: false,
  // Phase 1: the head slithers across the caldera on a sweeping figure-8 while the chain ripples along its wake.
  motion: {
    kind: 'swoop_figure8',
    amplitudeXFx: 24_576, // 96 px
    amplitudeYFx: 6_144, // 24 px
    periodTicks: 560,
  },
  phaseTrigger: 'core_hp',
  entrySpeedFx: 384,
  hoverYFx: 26_624, // 104 px
  contactDamageSub: 300,
  parts: [
    CORE,
    segment(SEG_0, 0),
    segment(SEG_1, 1),
    segment(SEG_2, 2),
    segment(SEG_3, 3),
    segment(SEG_4, 4),
    segment(SEG_5, 5),
    segment(SEG_6, 6),
    segment(SEG_7, 7),
    STINGER,
  ],
  phases: [
    {
      hpThresholdBps: 10_000,
      // Peristalsis: even and odd vents alternate, so the ember fans ripple down the coil.
      partShutterCycle: { groupA: EVEN_SEGMENT_IDS, groupB: ODD_SEGMENT_IDS, periodTicks: 150 },
      coreAttacks: [MAW_SPIT, CINDER_CURTAIN],
      activePartIds: CHAIN_PART_IDS,
      spawnEvents: [
        { atTick: 600, enemyId: 'enemy_foundry_interceptor', count: 2, spacingTicks: 40,
          xFracBps: 1_500, xStepBps: 7_000, entryOffsetFx: 2_560, hpScaleBps: 10_000,
          path: 'strafe_h', coopOnly: true },
      ],
    },
    {
      hpThresholdBps: 6_500,
      // Tectonic weave: a deeper figure-8 between the slag troughs while the whole wyrm burrows and breaches on the
      // shared presence cycle.
      motion: {
        kind: 'swoop_figure8',
        amplitudeXFx: 15_360, // 60 px (x 75..195 px: the pilot chasing it stays clear of both slag troughs)
        amplitudeYFx: 12_288, // 48 px
        periodTicks: 500,
      },
      partShutterCycle: { groupA: EVEN_SEGMENT_IDS, groupB: ODD_SEGMENT_IDS, periodTicks: 150 },
      coreAttacks: [BREACH_ERUPTION, SLAG_LANES, BREACH_RAIL],
      activePartIds: CHAIN_PART_IDS,
      // The stinger's venom sacs keep burrowers seeping out of the tail until it is severed.
      summons: [
        { enemyId: 'enemy_slag_burrower', count: 2, path: 'scroll_ground', hpScaleBps: 10_000,
          intervalTicks: 420, initialDelayTicks: 240, maxAlive: 2, phaseAddScoreCap: 6,
          requiresPartId: STINGER_ID, spawnFromPart: true },
      ],
      spawnEvents: [
        { atTick: 0, enemyId: 'enemy_red_blimp', count: 1, spacingTicks: 0,
          xFracBps: 2_200, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000,
          path: 'hover_then_leave', guaranteedDrop: 'power' },
        { atTick: 120, enemyId: 'enemy_slag_minelayer', count: 1, spacingTicks: 0,
          xFracBps: 7_500, xStepBps: 0, entryOffsetFx: 3_072, hpScaleBps: 10_000,
          path: 'strafe_h' },
        { atTick: 320, enemyId: 'enemy_foundry_interceptor', count: 2, spacingTicks: 35,
          xFracBps: 2_000, xStepBps: 6_000, entryOffsetFx: 2_560, hpScaleBps: 10_000,
          path: 'strafe_h', minThreatRank: 1 },
      ],
    },
    {
      hpThresholdBps: 3_000,
      // The Ouroboros Ring: the head laps a 257 px octagon (42 px radius centred on the caldera, inside both slag
      // troughs) so the 252 px chain closes tail-to-jaw into a molten ring instead of trailing across the arena.
      motion: {
        kind: 'waypoints',
        points: [
          { xFx: 44_493, yFx: 35_821, dwellTicks: 0 },
          { xFx: 38_675, yFx: 30_003, dwellTicks: 0 },
          { xFx: 30_445, yFx: 30_003, dwellTicks: 0 },
          { xFx: 24_627, yFx: 35_821, dwellTicks: 0 },
          { xFx: 24_627, yFx: 44_051, dwellTicks: 0 },
          { xFx: 30_445, yFx: 49_869, dwellTicks: 0 },
          { xFx: 38_675, yFx: 49_869, dwellTicks: 0 },
          { xFx: 44_493, yFx: 44_051, dwellTicks: 0 },
        ],
        speedFx: 288,
      },
      partShutterCycle: { groupA: EVEN_SEGMENT_IDS, groupB: ODD_SEGMENT_IDS, periodTicks: 120 },
      coreAttacks: [MAW_SPIRAL, MAW_SWEEP, MAW_CROSS_VOLLEY],
      activePartIds: CHAIN_PART_IDS,
      spawnEvents: [
        { atTick: 150, enemyId: 'enemy_foundry_interceptor', count: 2, spacingTicks: 30,
          xFracBps: 2_000, xStepBps: 6_000, entryOffsetFx: 2_560, hpScaleBps: 10_000,
          path: 'strafe_h' },
        { atTick: 420, enemyId: 'enemy_foundry_interceptor', count: 2, spacingTicks: 40,
          xFracBps: 1_500, xStepBps: 7_000, entryOffsetFx: 2_560, hpScaleBps: 10_000,
          path: 'strafe_h', coopOnly: true },
      ],
    },
  ],
  pointBlankHazard: {
    triggerRadiusFx: 9_728,
    warningRadiusFx: 9_728,
    burnRadiusFx: 6_144,
    warningTicks: 48,
    burnTicks: 30,
    orbCount: 8,
    orbDamageSub: 100,
    orbSpeedFx: 512,
    cooldownTicks: 120,
    grazeEligible: false,
  },
  scoreReward: 20,
  timeoutScoreReward: 10,
  fullDismantleBonusScore: 10,
  phaseAddScoreCap: 6,
  antiSlop: {
    signature: 'burrowing_chain_wyrm',
    silhouetteShifts: ['burrow', 'breach'],
    consequences: {
      [SEG_0]: ['chain', 'armor_shell', 'guard'],
      [SEG_1]: ['chain', 'armor_shell'],
      [SEG_2]: ['chain', 'armor_shell'],
      [SEG_3]: ['chain', 'armor_shell'],
      [SEG_4]: ['chain', 'armor_shell'],
      [SEG_5]: ['chain', 'armor_shell'],
      [SEG_6]: ['chain', 'armor_shell'],
      [SEG_7]: ['chain', 'armor_shell'],
      [STINGER_ID]: ['chain', 'summon', 'ammo_tender'],
    },
    origins: ['hull_center', 'limb', 'below_player', 'arena_hazard', 'summon'],
  },
};
