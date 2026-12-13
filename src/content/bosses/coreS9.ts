// Fire Sharker — Core Sector 9 boss table: THE GATEKEEPER (`boss_s9_aegis_monolith`; D-079 / D-083 / D-084).
// An arena-spanning modular rail bastion. Three shot-blocking portcullis leaves armor the Piston Reactor Vault, two
// spotlights fire telegraphed friendly-fire sniper rails the pilots can bait across the boss's own gate or carriages
// (or duck behind the sliding blast walls), and two rail carriages glide the side trenches. Every phase slides
// non-lethal blast walls across mid-arena: real bullet cover with a guaranteed >= 48 px corridor (D-083).
// Pure declarative integer content: ZERO `Math.*`, ZERO float literals, ZERO raw division operators.
import {
  BOSS_CORE_ARMOR_MULT_BPS,
  COOP_BOSS_HP_SCALE_BPS,
  ENEMY_BULLET_MED_FX,
  ENEMY_BULLET_SLOW_FX,
} from '../../sim/constants';
import type { BossDef, BossPartId, EnemyAttackDef, SolidWallDef } from '../types';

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
 * Phase 1: two 16 x 12 px blast-door slabs (32 + 144 = 176 px) gliding toward each other across mid-arena
 * (y 194..206 px, below every close-range standoff and above the low hold line).
 */
const P1_BLAST_WALLS: readonly SolidWallDef[] = [
  { id: 0, xFx: 17_408, yFx: 51_200, halfWFx: 2_048, halfHFx: 1_536, vxFx: 384 },
  { id: 1, xFx: 51_712, yFx: 51_200, halfWFx: 2_048, halfHFx: 1_536, vxFx: -384 },
];

/** Phase 2: two 20 x 12 px slabs on staggered rails at double speed (40 + 144 = 184 px). */
const P2_BLAST_WALLS: readonly SolidWallDef[] = [
  { id: 0, xFx: 16_384, yFx: 50_688, halfWFx: 2_560, halfHFx: 1_536, vxFx: 512 },
  { id: 1, xFx: 52_736, yFx: 55_296, halfWFx: 2_560, halfHFx: 1_536, vxFx: -512 },
];

/** Phase 3: three 14 x 12 px slabs on independent speeds (42 + 192 = 234 px). */
const P3_BLAST_WALLS: readonly SolidWallDef[] = [
  { id: 0, xFx: 14_336, yFx: 51_200, halfWFx: 1_792, halfHFx: 1_536, vxFx: 512 },
  { id: 1, xFx: 34_560, yFx: 51_200, halfWFx: 1_792, halfHFx: 1_536, vxFx: -384 },
  { id: 2, xFx: 54_784, yFx: 51_200, halfWFx: 1_792, halfHFx: 1_536, vxFx: 384 },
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

/** Electrified gate: the outer leaves span a laser gate across the portcullis while both stand (T5 tightens). */
const GATE_TETHER = {
  partAId: PORTCULLIS_L,
  partBId: PORTCULLIS_R,
  damageSub: 150,
  widthFx: 1_536,
  telegraphTicks: 48,
  durationTicks: 60,
  cooldownTicks: 300,
  threatTelegraph: { deltaTicks: 18 },
} as const;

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
  // The bastion trams between two rail stops above the gate (x 110 px <-> 160 px).
  motion: {
    kind: 'rail_traverse',
    trackXsFx: [28_160, 40_960],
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
    // Spotlights (x = root ± 90 px, outboard of the trenches): every lock line aimed at a pilot inside the
    // fortress span crosses a trench carriage or a portcullis leaf, so a pilot who sidesteps the 42t telegraph
    // baits the rail through the boss's own gate. The fixed south sweep rail runs the outboard lane and
    // clears each carriage (r 22 px @ ±60) by 8 px.
    {
      id: SPOTLIGHT_L, role: 'hardpoint', armorGroup: 1, maxHpSub: 160_000, armorBps: 0,
      hitboxRadiusFx: 3_584, offsetXFx: -23_040, offsetYFx: -7_680, contactDamageSub: 200,
      scoreReward: 2, capacitorValue: 24_000,
      attacks: [SPOTLIGHT_LOCK_RAIL, SPOTLIGHT_SWEEP_RAIL],
    },
    {
      id: SPOTLIGHT_R, role: 'hardpoint', armorGroup: 1, maxHpSub: 160_000, armorBps: 0,
      hitboxRadiusFx: 3_584, offsetXFx: 23_040, offsetYFx: -7_680, contactDamageSub: 200,
      scoreReward: 2, capacitorValue: 24_000,
      attacks: [
        { ...SPOTLIGHT_LOCK_RAIL, firstShotDelayTicks: 330 },
        { ...SPOTLIGHT_SWEEP_RAIL, firstShotDelayTicks: 840 },
      ],
    },
    // Trench carriages: 68 px vertical rails at x = root ± 60 px, ping-ponging at 1 px/tick.
    {
      id: CARRIAGE_L, role: 'hardpoint', armorGroup: 1, maxHpSub: 200_000, armorBps: 0,
      hitboxRadiusFx: 5_632, offsetXFx: -15_360, offsetYFx: -6_144, contactDamageSub: 200,
      scoreReward: 3, capacitorValue: 26_000,
      pose: {
        kind: 'track_path', offsetXFx: 0, offsetYFx: 0,
        points: [{ xFx: -15_360, yFx: -6_144 }, { xFx: -15_360, yFx: 11_264 }],
        speedFx: 256, trackOffsetFx: 0, oscillate: true, runawaySpeedFx: 640,
      },
      attacks: [CARRIAGE_LANCE_FAN, CARRIAGE_TRENCH_MORTAR],
      onBreakRevenge: { attack: CARRIAGE_BREAK_SHRAPNEL },
    },
    {
      id: CARRIAGE_R, role: 'hardpoint', armorGroup: 1, maxHpSub: 200_000, armorBps: 0,
      hitboxRadiusFx: 5_632, offsetXFx: 15_360, offsetYFx: 5_120, contactDamageSub: 200,
      scoreReward: 3, capacitorValue: 26_000,
      pose: {
        kind: 'track_path', offsetXFx: 0, offsetYFx: 0,
        points: [{ xFx: 15_360, yFx: -6_144 }, { xFx: 15_360, yFx: 11_264 }],
        speedFx: 256, trackOffsetFx: 17_408, oscillate: true, runawaySpeedFx: 640,
      },
      attacks: [
        { ...CARRIAGE_LANCE_FAN, firstShotDelayTicks: 210 },
        { ...CARRIAGE_TRENCH_MORTAR, firstShotDelayTicks: 480 },
      ],
      onBreakRevenge: { attack: CARRIAGE_BREAK_SHRAPNEL },
    },
    // Portcullis leaves: shot-blocking blast gates in front of the vault (Rail Cannon slugs pierce, D-072).
    {
      id: PORTCULLIS_L, role: 'hardpoint', armorGroup: 0, maxHpSub: 160_000, armorBps: 0,
      hitboxRadiusFx: 6_144, offsetXFx: -6_912, offsetYFx: 5_120, contactDamageSub: 200,
      scoreReward: 2, capacitorValue: 22_000, blocksShots: true,
      attacks: [],
      onBreakRevenge: { attack: PORTCULLIS_BREAK_SHRAPNEL },
    },
    {
      id: PORTCULLIS_C, role: 'hardpoint', armorGroup: 0, maxHpSub: 160_000, armorBps: 0,
      hitboxRadiusFx: 6_144, offsetXFx: 0, offsetYFx: 5_120, contactDamageSub: 200,
      scoreReward: 2, capacitorValue: 22_000, blocksShots: true,
      attacks: [],
      onBreakRevenge: { attack: PORTCULLIS_BREAK_SHRAPNEL },
    },
    {
      id: PORTCULLIS_R, role: 'hardpoint', armorGroup: 0, maxHpSub: 160_000, armorBps: 0,
      hitboxRadiusFx: 6_144, offsetXFx: 6_912, offsetYFx: 5_120, contactDamageSub: 200,
      scoreReward: 2, capacitorValue: 22_000, blocksShots: true,
      attacks: [],
      onBreakRevenge: { attack: PORTCULLIS_BREAK_SHRAPNEL },
    },
  ],
  phases: [
    // Phase 1 (100%–65%): Blast-Wall Siege & Friendly-Fire Rail — two gliding blast walls, spotlight rails,
    // carriages patrolling the trenches; the portcullis stays open.
    {
      hpThresholdBps: 10_000,
      coreAttacks: [P1_REACTOR_CURTAIN],
      activePartIds: ALL_HARDPOINTS,
      spawnEvents: [],
      solidWalls: P1_BLAST_WALLS,
    },
    // Phase 2 (65%–30%): Portcullis Breach & Trench Pinch — the outer leaves and the center leaf alternate
    // opening (partShutterCycle), the gate electrifies (tether), staggered walls speed up, and the bastion sways.
    {
      hpThresholdBps: 6_500,
      motion: { kind: 'patrol_sine', amplitudeFx: 5_120, periodTicks: 480 },
      coreAttacks: [P2_REACTOR_CURTAIN, P2_REACTOR_LANCE, T4_CROSS_TRENCH_BARRAGE],
      activePartIds: ALL_HARDPOINTS,
      tetherAttack: GATE_TETHER,
      partShutterCycle: { groupA: [PORTCULLIS_L, PORTCULLIS_R], groupB: [PORTCULLIS_C], periodTicks: 150 },
      solidWalls: P2_BLAST_WALLS,
      spawnEvents: [
        { atTick: 0, enemyId: 'enemy_red_blimp', count: 1, spacingTicks: 0,
          xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000,
          path: 'hover_then_leave', guaranteedDrop: 'power' },
      ],
    },
    // Phase 3 (30%–0%): Vault Overpressure — the gate is blown wide open, three fast blast walls cross the
    // arena, and the pistons cycle sweeping curtains + spirals.
    {
      hpThresholdBps: 3_000,
      motion: {
        kind: 'rail_traverse',
        trackXsFx: [28_160, 40_960],
        speedFx: 320,
        dwellTicks: 90,
      },
      coreAttacks: [P3_REACTOR_CURTAIN, P3_REACTOR_SPIRAL, T4_CROSS_TRENCH_BARRAGE],
      activePartIds: ALL_HARDPOINTS,
      tetherAttack: GATE_TETHER,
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
      [PORTCULLIS_C]: ['shot_block', 'armor_shell'],
      [PORTCULLIS_R]: ['shot_block', 'armor_shell', 'tether'],
    },
    origins: ['hull_center', 'part', 'tether', 'wall'],
  },
};
