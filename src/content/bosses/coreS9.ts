// Fire Sharker — Core Sector 9 boss table: THE GATEKEEPER (`boss_s9_aegis_monolith`; D-079 / D-083 / D-084).
// An arena-spanning modular rail bastion. Three shot-blocking portcullis leaves armor the Piston Reactor Vault from
// the opening phase — they shutter-cycle (only the open leaf takes damage) while their plasma arcs electrify the gate —
// two spotlights fire telegraphed friendly-fire sniper rails the pilots can bait across the boss's own gate or carriages
// (or duck behind the wide sliding blast walls), and two rail carriages glide the side trenches. Every phase slides
// non-lethal blast walls across mid-arena: real bullet cover with a guaranteed >= 48 px corridor (D-083).
// Pure declarative integer content: ZERO `Math.*`, ZERO float literals, ZERO raw division operators.
import {
  BOSS_CORE_ARMOR_MULT_BPS,
  COOP_BOSS_HP_SCALE_BPS,
  ENEMY_BULLET_MED_FX,
  ENEMY_BULLET_SLOW_FX,
} from '../../sim/constants';
import type { BossDef, BossPartId, BossTetherAttackDef, EnemyAttackDef, SolidWallDef } from '../types';

const FULL_FIELD_FX = 92_160;

/* ------------------------------------------------------------------ */
/* Spotlight rails: telegraphed friendly-fire beams (D-083 rail bait)  */
/* ------------------------------------------------------------------ */

/** Sniper lock: aimed at the nearest pilot at fire time; the live line also cuts every boss part it crosses. */
const SPOTLIGHT_LOCK_RAIL: EnemyAttackDef = {
  pattern: 'beam', cooldownTicks: 360, firstShotDelayTicks: 150, rangeFx: FULL_FIELD_FX,
  bulletShape: 'needle', bulletDamageSub: 200, bulletSpeedFx: 0,
  bulletCount: 1, spreadAng: 0, bulletRadiusFx: 1_024, grazeEligible: true,
  isBeam: true, bindToSource: true, beamLengthFx: 69_120, telegraphTicks: 42, durationTicks: 24,
  friendlyFire: true, threatTelegraph: { bps: 6_000 },
};

/** Gate laser: a fixed south rail down the outboard lane beside each trench (it clears the carriages). */
const SPOTLIGHT_SWEEP_RAIL: EnemyAttackDef = {
  pattern: 'rail_line', cooldownTicks: 600, firstShotDelayTicks: 540, rangeFx: FULL_FIELD_FX,
  bulletShape: 'needle', bulletDamageSub: 150, bulletSpeedFx: 0,
  bulletCount: 1, spreadAng: 0, bulletRadiusFx: 768, grazeEligible: true,
  isBeam: true, bindToSource: true, beamLengthFx: 69_120, telegraphTicks: 42, durationTicks: 30,
  friendlyFire: true, threatTelegraph: { bps: 6_000 },
};

/* ------------------------------------------------------------------ */
/* Trench carriages: cross-lance fans + trench mortars                  */
/* ------------------------------------------------------------------ */

const CARRIAGE_LANCE_FAN: EnemyAttackDef = {
  pattern: 'aimed', cooldownTicks: 180, firstShotDelayTicks: 120, rangeFx: FULL_FIELD_FX,
  bulletShape: 'diamond', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_MED_FX,
  bulletCount: 3, spreadAng: 60, bulletRadiusFx: 448, grazeEligible: true,
};

const CARRIAGE_TRENCH_MORTAR: EnemyAttackDef = {
  pattern: 'curtain', cooldownTicks: 360, firstShotDelayTicks: 330, rangeFx: FULL_FIELD_FX,
  bulletShape: 'orb', bulletDamageSub: 100, bulletSpeedFx: 0,
  bulletCount: 1, spreadAng: 0, bulletRadiusFx: 640, grazeEligible: false,
  zoneKind: 'mortar_zone', zoneShape: 'circle', zoneRadiusFx: 5_120,
  zoneTelegraphTicks: 54, zoneDurationTicks: 12,
};

/* ------------------------------------------------------------------ */
/* D-084 T3: part-break shrapnel (Threat >= 3)                          */
/* ------------------------------------------------------------------ */

const CARRIAGE_BREAK_SHRAPNEL: EnemyAttackDef = {
  pattern: 'radial', cooldownTicks: 1, firstShotDelayTicks: 1, rangeFx: FULL_FIELD_FX,
  bulletShape: 'orb', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_MED_FX,
  bulletCount: 12, spreadAng: 1024, bulletRadiusFx: 384, grazeEligible: true,
};

const PORTCULLIS_BREAK_SHRAPNEL: EnemyAttackDef = {
  pattern: 'radial', cooldownTicks: 1, firstShotDelayTicks: 1, rangeFx: FULL_FIELD_FX,
  bulletShape: 'orb', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_SLOW_FX,
  bulletCount: 8, spreadAng: 1024, bulletRadiusFx: 384, grazeEligible: true,
};

/* ------------------------------------------------------------------ */
/* Piston Reactor Vault: hull-center curtains                          */
/* ------------------------------------------------------------------ */

const P1_REACTOR_CURTAIN: EnemyAttackDef = {
  pattern: 'curtain', cooldownTicks: 170, firstShotDelayTicks: 140, rangeFx: FULL_FIELD_FX,
  bulletShape: 'orb', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_SLOW_FX,
  bulletCount: 7, spreadAng: 256, bulletRadiusFx: 512, grazeEligible: true,
};

const P2_REACTOR_CURTAIN: EnemyAttackDef = {
  pattern: 'curtain', cooldownTicks: 150, firstShotDelayTicks: 120, rangeFx: FULL_FIELD_FX,
  bulletShape: 'orb', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_SLOW_FX,
  bulletCount: 7, spreadAng: 256, bulletRadiusFx: 512, grazeEligible: true,
};

const P2_REACTOR_LANCE: EnemyAttackDef = {
  pattern: 'aimed', cooldownTicks: 165, firstShotDelayTicks: 60, rangeFx: FULL_FIELD_FX,
  bulletShape: 'diamond', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_MED_FX,
  bulletCount: 5, spreadAng: 96, bulletRadiusFx: 448, grazeEligible: true,
};

/** D-084 T4+: the cross-trench barrage only exists at Threat >= 4. */
const T4_CROSS_TRENCH_BARRAGE: EnemyAttackDef = {
  pattern: 'curtain', cooldownTicks: 210, firstShotDelayTicks: 60, rangeFx: FULL_FIELD_FX,
  bulletShape: 'orb', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_SLOW_FX,
  bulletCount: 11, spreadAng: 320, bulletRadiusFx: 512, grazeEligible: true,
  minThreatRank: 4,
};

const P3_REACTOR_CURTAIN: EnemyAttackDef = {
  pattern: 'curtain', cooldownTicks: 120, firstShotDelayTicks: 90, rangeFx: FULL_FIELD_FX,
  bulletShape: 'orb', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_SLOW_FX,
  bulletCount: 9, spreadAng: 288, bulletRadiusFx: 512, grazeEligible: true,
};

const P3_REACTOR_SPIRAL: EnemyAttackDef = {
  pattern: 'spiral', cooldownTicks: 44, firstShotDelayTicks: 130, rangeFx: FULL_FIELD_FX,
  bulletShape: 'orb', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_SLOW_FX,
  bulletCount: 4, spreadAng: 256, bulletRadiusFx: 512, grazeEligible: true,
  spiralAngPerTick: 12, spiralDir: 1,
};

/* ------------------------------------------------------------------ */
/* Sliding blast walls (D-083): 2·ΣhalfW + (count + 1)·48 px <= 270 px  */
/* ------------------------------------------------------------------ */

/**
 * Phase 1: two 48 x 22 px blast-door slabs (96 + 144 = 240 px) slam shut at the phase horn and glide toward each
 * other across mid-arena for 10 s (y 200 px, below every close-range standoff and above the low hold line) before
 * retracting, so the siege opens under real cover and then opens up into the rail-bait duel. They rest at the
 * corridor-safe flank bounds (x 72 / 198 px): the 48 px center lane under the vault stays the clean firing line.
 */
const P1_BLAST_WALLS: readonly SolidWallDef[] = [
  { id: 0, xFx: 18_432, yFx: 51_200, halfWFx: 6_144, halfHFx: 2_816, vxFx: 384, durationTicks: 600 },
  { id: 1, xFx: 50_688, yFx: 51_200, halfWFx: 6_144, halfHFx: 2_816, vxFx: -384, durationTicks: 600 },
];

/** Phase 2: two 48 x 22 px slabs on staggered rails at double speed (96 + 144 = 240 px), up for 8 s. */
const P2_BLAST_WALLS: readonly SolidWallDef[] = [
  { id: 0, xFx: 18_432, yFx: 50_688, halfWFx: 6_144, halfHFx: 2_816, vxFx: 512, durationTicks: 480 },
  { id: 1, xFx: 50_688, yFx: 55_296, halfWFx: 6_144, halfHFx: 2_816, vxFx: -512, durationTicks: 480 },
];

/** Phase 3: two faster 52 x 22 px slabs (104 + 144 = 248 px) on the same flank rails, up for 6 s. */
const P3_BLAST_WALLS: readonly SolidWallDef[] = [
  { id: 0, xFx: 18_944, yFx: 51_200, halfWFx: 6_656, halfHFx: 2_816, vxFx: 640, durationTicks: 360 },
  { id: 1, xFx: 50_176, yFx: 51_200, halfWFx: 6_656, halfHFx: 2_816, vxFx: -640, durationTicks: 360 },
];

/* ------------------------------------------------------------------ */
/* Shared part ids                                                     */
/* ------------------------------------------------------------------ */

const CORE: BossPartId = 'boss_s9_aegis_monolith_core';
const SPOTLIGHT_L: BossPartId = 'boss_s9_spotlight_l';
const SPOTLIGHT_R: BossPartId = 'boss_s9_spotlight_r';
const CARRIAGE_L: BossPartId = 'boss_s9_carriage_l';
const CARRIAGE_R: BossPartId = 'boss_s9_carriage_r';
const PORTCULLIS_L: BossPartId = 'boss_s9_portcullis_l';
const PORTCULLIS_C: BossPartId = 'boss_s9_portcullis_c';
const PORTCULLIS_R: BossPartId = 'boss_s9_portcullis_r';

const ALL_HARDPOINTS: readonly BossPartId[] = [
  SPOTLIGHT_L, SPOTLIGHT_R, CARRIAGE_L, CARRIAGE_R, PORTCULLIS_L, PORTCULLIS_C, PORTCULLIS_R,
];

/**
 * Electrified gate edges: each live edge charges for 48t, then arcs for 60t between its two leaves (T5 tightens
 * the charge by 18t). The two leaf-to-leaf arcs open the gate from Phase 1; the outer leaves add the full gate
 * span once the breach begins. A broken leaf snaps every edge it anchors.
 */
const leafEdge = (partAId: BossPartId, partBId: BossPartId, cooldownTicks: number): BossTetherAttackDef => ({
  partAId, partBId,
  damageSub: 150,
  widthFx: 1_536,
  telegraphTicks: 48,
  durationTicks: 60,
  cooldownTicks,
  threatTelegraph: { deltaTicks: 18 },
});

/** Port leaf -> center leaf: the first arc snaps shut 90t into the phase. */
const GATE_EDGE_LC: BossTetherAttackDef = leafEdge(PORTCULLIS_L, PORTCULLIS_C, 270);
/** Center leaf -> starboard leaf: half a beat behind the port arc. */
const GATE_EDGE_CR: BossTetherAttackDef = leafEdge(PORTCULLIS_C, PORTCULLIS_R, 330);
/** Outer port -> outer starboard: the whole gate spanned while both outer leaves stand. */
const GATE_TETHER: BossTetherAttackDef = leafEdge(PORTCULLIS_L, PORTCULLIS_R, 300);

/** The alternating shutter cycle: the outer pair opens first, then the center leaf (dead-group bypass). */
const GATE_SHUTTER_CYCLE = { groupA: [PORTCULLIS_L, PORTCULLIS_R], groupB: [PORTCULLIS_C], periodTicks: 150 } as const;

/* ------------------------------------------------------------------ */
/* The Gatekeeper (29,600 HP pool: 17,600 vault + 12,000 hardpoints)    */
/* ------------------------------------------------------------------ */
export const BOSS_S9_AEGIS_MONOLITH: BossDef = {
  id: 'boss_s9_aegis_monolith',
  layer: 'ground',
  maxHpSub: 1_760_000, // core-only pool (the vault)
  coopHpScaleBps: COOP_BOSS_HP_SCALE_BPS,
  coreArmorMultBps: BOSS_CORE_ARMOR_MULT_BPS,
  timeoutTicks: 6_600,
  bombDamageCapSub: 103_600, // 3.5% of 29,600 HP
  extendOnDefeat: false,
  // The bastion trams between two rail stops above the gate (x 122 px <-> 148 px): the vault column stays inside
  // the 48 px center lane its own blast walls leave open, so a low-holding pilot is never walled off from the core.
  motion: {
    kind: 'rail_traverse',
    trackXsFx: [31_232, 37_888],
    speedFx: 192,
    dwellTicks: 150,
  },
  phaseTrigger: 'core_hp',
  entrySpeedFx: 384,
  hoverYFx: 23_040,
  contactDamageSub: 300,
  parts: [
    // Piston Reactor Vault — armored (x4) while any portcullis leaf (armorGroup 0) still stands.
    {
      id: CORE, role: 'core', armorGroup: 0, maxHpSub: 1_760_000, armorBps: 0,
      hitboxRadiusFx: 5_632, offsetXFx: 0, offsetYFx: 512, contactDamageSub: 300,
      scoreReward: 11, capacitorValue: 50_000,
      attacks: [],
    },
    // Spotlights (x = root ± 100 px, outboard of the trenches): every lock line aimed at a pilot inside the
    // fortress span crosses a trench carriage or a portcullis leaf, so a pilot who sidesteps the 42t telegraph
    // baits the rail through the boss's own gate. The fixed south sweep rail runs the outboard lane and
    // clears each carriage (r 22 px @ ±74) by 4 px.
    {
      id: SPOTLIGHT_L, role: 'hardpoint', armorGroup: 1, maxHpSub: 190_000, armorBps: 0,
      hitboxRadiusFx: 3_584, offsetXFx: -25_600, offsetYFx: -7_680, contactDamageSub: 200,
      scoreReward: 2, capacitorValue: 24_000,
      attacks: [SPOTLIGHT_LOCK_RAIL, SPOTLIGHT_SWEEP_RAIL],
    },
    {
      id: SPOTLIGHT_R, role: 'hardpoint', armorGroup: 1, maxHpSub: 190_000, armorBps: 0,
      hitboxRadiusFx: 3_584, offsetXFx: 25_600, offsetYFx: -7_680, contactDamageSub: 200,
      scoreReward: 2, capacitorValue: 24_000,
      attacks: [
        { ...SPOTLIGHT_LOCK_RAIL, firstShotDelayTicks: 330 },
        { ...SPOTLIGHT_SWEEP_RAIL, firstShotDelayTicks: 840 },
      ],
    },
    // Trench carriages: 68 px vertical rails at x = root ± 74 px, ping-ponging at 1 px/tick.
    {
      id: CARRIAGE_L, role: 'hardpoint', armorGroup: 1, maxHpSub: 230_000, armorBps: 0,
      hitboxRadiusFx: 5_632, offsetXFx: -18_944, offsetYFx: -6_144, contactDamageSub: 200,
      scoreReward: 3, capacitorValue: 26_000,
      pose: {
        kind: 'track_path', offsetXFx: 0, offsetYFx: 0,
        points: [{ xFx: -18_944, yFx: -6_144 }, { xFx: -18_944, yFx: 11_264 }],
        speedFx: 256, trackOffsetFx: 0, oscillate: true, runawaySpeedFx: 640,
      },
      attacks: [CARRIAGE_LANCE_FAN, CARRIAGE_TRENCH_MORTAR],
      onBreakRevenge: { attack: CARRIAGE_BREAK_SHRAPNEL },
    },
    {
      id: CARRIAGE_R, role: 'hardpoint', armorGroup: 1, maxHpSub: 230_000, armorBps: 0,
      hitboxRadiusFx: 5_632, offsetXFx: 18_944, offsetYFx: 5_120, contactDamageSub: 200,
      scoreReward: 3, capacitorValue: 26_000,
      pose: {
        kind: 'track_path', offsetXFx: 0, offsetYFx: 0,
        points: [{ xFx: 18_944, yFx: -6_144 }, { xFx: 18_944, yFx: 11_264 }],
        speedFx: 256, trackOffsetFx: 17_408, oscillate: true, runawaySpeedFx: 640,
      },
      attacks: [
        { ...CARRIAGE_LANCE_FAN, firstShotDelayTicks: 210 },
        { ...CARRIAGE_TRENCH_MORTAR, firstShotDelayTicks: 480 },
      ],
      onBreakRevenge: { attack: CARRIAGE_BREAK_SHRAPNEL },
    },
    // Portcullis leaves at x = -36 / 0 / +36 px (18 px hit circles, so the three read as a clean 108 px fence):
    // shot-blocking blast gates in front of the vault (Rail Cannon slugs pierce, D-072). They shutter-cycle from
    // Phase 1, so only the open leaf takes damage while its arc is live.
    {
      id: PORTCULLIS_L, role: 'hardpoint', armorGroup: 0, maxHpSub: 120_000, armorBps: 0,
      hitboxRadiusFx: 4_608, offsetXFx: -9_216, offsetYFx: 5_120, contactDamageSub: 200,
      scoreReward: 2, capacitorValue: 22_000, blocksShots: true,
      attacks: [],
      onBreakRevenge: { attack: PORTCULLIS_BREAK_SHRAPNEL },
    },
    {
      id: PORTCULLIS_C, role: 'hardpoint', armorGroup: 0, maxHpSub: 120_000, armorBps: 0,
      hitboxRadiusFx: 4_608, offsetXFx: 0, offsetYFx: 5_120, contactDamageSub: 200,
      scoreReward: 2, capacitorValue: 22_000, blocksShots: true,
      attacks: [],
      onBreakRevenge: { attack: PORTCULLIS_BREAK_SHRAPNEL },
    },
    {
      id: PORTCULLIS_R, role: 'hardpoint', armorGroup: 0, maxHpSub: 120_000, armorBps: 0,
      hitboxRadiusFx: 4_608, offsetXFx: 9_216, offsetYFx: 5_120, contactDamageSub: 200,
      scoreReward: 2, capacitorValue: 22_000, blocksShots: true,
      attacks: [],
      onBreakRevenge: { attack: PORTCULLIS_BREAK_SHRAPNEL },
    },
  ],
  phases: [
    // Phase 1 (100%–65%): Blast-Wall Siege & Gate Breach — two wide gliding blast walls, spotlight rails,
    // carriages patrolling the trenches, and the portcullis already shutter-cycling under its first two arcs.
    {
      hpThresholdBps: 10_000,
      coreAttacks: [P1_REACTOR_CURTAIN],
      activePartIds: ALL_HARDPOINTS,
      tethers: [GATE_EDGE_LC, GATE_EDGE_CR],
      partShutterCycle: GATE_SHUTTER_CYCLE,
      spawnEvents: [],
      solidWalls: P1_BLAST_WALLS,
    },
    // Phase 2 (65%–30%): Portcullis Breach & Trench Pinch — the outer leaves and the center leaf keep
    // alternating, the full gate span electrifies on a third edge, staggered walls speed up, and the bastion sways.
    {
      hpThresholdBps: 6_500,
      motion: { kind: 'patrol_sine', amplitudeFx: 5_120, periodTicks: 480 },
      coreAttacks: [P2_REACTOR_CURTAIN, P2_REACTOR_LANCE, T4_CROSS_TRENCH_BARRAGE],
      activePartIds: ALL_HARDPOINTS,
      tetherAttack: GATE_TETHER,
      tethers: [GATE_EDGE_LC, GATE_EDGE_CR],
      partShutterCycle: GATE_SHUTTER_CYCLE,
      solidWalls: P2_BLAST_WALLS,
      spawnEvents: [
        { atTick: 0, enemyId: 'enemy_red_blimp', count: 1, spacingTicks: 0,
          xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000,
          path: 'hover_then_leave', guaranteedDrop: 'power' },
      ],
    },
    // Phase 3 (30%–0%): Vault Overpressure — the gate is blown wide open, three fast blast walls cross the
    // arena, and the pistons cycle sweeping curtains + spirals. Any leaf still standing keeps its arcs.
    {
      hpThresholdBps: 3_000,
      motion: {
        kind: 'rail_traverse',
        trackXsFx: [31_232, 37_888],
        speedFx: 320,
        dwellTicks: 90,
      },
      coreAttacks: [P3_REACTOR_CURTAIN, P3_REACTOR_SPIRAL, T4_CROSS_TRENCH_BARRAGE],
      activePartIds: ALL_HARDPOINTS,
      tetherAttack: GATE_TETHER,
      tethers: [GATE_EDGE_LC, GATE_EDGE_CR],
      partShutterCycle: GATE_SHUTTER_CYCLE,
      solidWalls: P3_BLAST_WALLS,
      spawnEvents: [],
    },
  ],
  pointBlankHazard: {
    triggerRadiusFx: 8_192,
    warningRadiusFx: 8_192,
    burnRadiusFx: 6_144,
    warningTicks: 36,
    burnTicks: 24,
    orbCount: 8,
    orbDamageSub: 100,
    orbSpeedFx: 512,
    cooldownTicks: 150,
    grazeEligible: false,
  },
  scoreReward: 24,
  timeoutScoreReward: 12,
  fullDismantleBonusScore: 12,
  phaseAddScoreCap: 6,
  antiSlop: {
    signature: 'blast_wall_cover_friendly_fire_bastion',
    silhouetteShifts: ['detach', 'shed_armor'],
    consequences: {
      [SPOTLIGHT_L]: ['spotlight'],
      [SPOTLIGHT_R]: ['spotlight'],
      [CARRIAGE_L]: ['rail_carriage', 'ammo_tender'],
      [CARRIAGE_R]: ['rail_carriage', 'ammo_tender'],
      [PORTCULLIS_L]: ['shot_block', 'armor_shell', 'tether'],
      [PORTCULLIS_C]: ['shot_block', 'armor_shell', 'tether'],
      [PORTCULLIS_R]: ['shot_block', 'armor_shell', 'tether'],
    },
    origins: ['hull_center', 'part', 'tether', 'wall'],
  },
};
