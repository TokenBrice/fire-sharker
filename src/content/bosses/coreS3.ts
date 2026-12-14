// Fire Sharker — Core Sector 3 boss table (per-sector split of the Core V2 barrel; one file per sector).
// Split verbatim from `src/content/bosses/coreS1toS6.ts` (Core V2 Wave 0, D-079/D-080) so no two lanes ever share a file.
// Pure declarative integer content: ZERO `Math.*`, ZERO float literals, ZERO raw division operators.
//
// Core V2 Wave 3 (D-079 / D-084): S-3 RAIL FORTRESS — Articulated Curving 4-Car Siege Train.
// The Armored Boiler Locomotive (core) trams the three foundry track stops while two coupled consists race the twin
// switch rails under it on `track_path` arcs: the port consist (lead flak coupler car + blast-shutter railgun car) rolls
// to starboard, the starboard consist (slag mortar wagon + caboose junction coupler) rolls to port, and every rail car
// ping-pongs back through the junction (reversing rail switches). The couplers are the electrified `tethers[]` arcs
// spanning car to car (port coupler, starboard coupler and the junction arc across both rails): snapping a coupler car
// collapses every arc it anchors, and the railgun car and the caboose are the power cars behind the interceptor launches.
// Phase 2 reverses the locomotive at speed; Phase 3 is the runaway boiler overdrive (shutters blown open, radial ember
// curtains, the locomotive weaving the junction at full throttle).
import {
  BOSS_CORE_ARMOR_MULT_BPS,
  COOP_BOSS_HP_SCALE_BPS,
  ENEMY_BULLET_MED_FX,
  ENEMY_BULLET_SLOW_FX,
} from '../../sim/constants';
import type { BossDef, BossPartId, BossTetherAttackDef, EnemyAttackDef } from '../types';

const FULL_FIELD_FX = 92_160;

/* ------------------------------------------------------------------ */
/* Boiler locomotive (core) attacks                                    */
/* ------------------------------------------------------------------ */

/** Phase 1 boiler cross-rail lance straight down the centre track (T5 tightens the 48t charge to 28t). */
const P1_BOILER_LANCE: EnemyAttackDef = {
  pattern: 'rail_line', cooldownTicks: 210, firstShotDelayTicks: 120, rangeFx: FULL_FIELD_FX,
  bulletShape: 'needle', bulletDamageSub: 150, bulletSpeedFx: 0,
  bulletCount: 1, spreadAng: 0, bulletRadiusFx: 1_280, grazeEligible: true,
  isBeam: true, bindToSource: true, beamLengthFx: 69_120, telegraphTicks: 48, durationTicks: 38,
  threatTelegraph: { bps: 6_000 },
};

/** Phase 1 steam-ember curtain from the boiler stacks. */
const P1_EMBER_CURTAIN: EnemyAttackDef = {
  pattern: 'curtain', cooldownTicks: 185, firstShotDelayTicks: 180, rangeFx: FULL_FIELD_FX,
  bulletShape: 'orb', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_SLOW_FX,
  bulletCount: 7, spreadAng: 256, bulletRadiusFx: 640, grazeEligible: true,
};

/** Molten slag surge from the foundry troughs (x = 34 / 236 px lanes; >= 48t telegraph, T5 tightens 54t -> 32t). */
const SLAG_SPILL: EnemyAttackDef = {
  pattern: 'curtain', cooldownTicks: 240, firstShotDelayTicks: 60, rangeFx: FULL_FIELD_FX,
  bulletShape: 'orb', bulletDamageSub: 150, bulletSpeedFx: 0,
  bulletCount: 1, spreadAng: 0, bulletRadiusFx: 640, grazeEligible: false,
  zoneKind: 'slag_pool', zoneShape: 'rect', zoneHalfWFx: 6_144, zoneHalfHFx: 28_672,
  zoneTelegraphTicks: 54, zoneDurationTicks: 120,
  threatTelegraph: { bps: 6_000 },
};

/** Phase 2 boiler lance (T5 tightens the 48t charge to 28t). */
const P2_BOILER_LANCE: EnemyAttackDef = {
  pattern: 'rail_line', cooldownTicks: 205, firstShotDelayTicks: 105, rangeFx: FULL_FIELD_FX,
  bulletShape: 'needle', bulletDamageSub: 150, bulletSpeedFx: 0,
  bulletCount: 1, spreadAng: 0, bulletRadiusFx: 1_280, grazeEligible: true,
  isBeam: true, bindToSource: true, beamLengthFx: 69_120, telegraphTicks: 48, durationTicks: 34,
  threatTelegraph: { bps: 6_000 },
};

/** D-084 T4+: foundry cross-rail lance volley — three locked rail lanes fan out from the boiler (T5: 48t -> 24t). */
const T4_CROSS_RAIL_LANCE: EnemyAttackDef = {
  pattern: 'rail_line', cooldownTicks: 300, firstShotDelayTicks: 240, rangeFx: FULL_FIELD_FX,
  bulletShape: 'needle', bulletDamageSub: 150, bulletSpeedFx: 0,
  bulletCount: 3, spreadAng: 128, bulletRadiusFx: 1_152, grazeEligible: true,
  isBeam: true, bindToSource: true, beamLengthFx: 69_120, telegraphTicks: 48, durationTicks: 34,
  minThreatRank: 4,
  threatTelegraph: { bps: 5_000 },
};

/** Phase 2 slag spiral. */
const P2_SLAG_SPIRAL: EnemyAttackDef = {
  pattern: 'spiral', cooldownTicks: 58, firstShotDelayTicks: 130, rangeFx: FULL_FIELD_FX,
  bulletShape: 'orb', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_SLOW_FX,
  bulletCount: 4, spreadAng: 256, bulletRadiusFx: 640, grazeEligible: true,
};

/** Phase 3 runaway boiler: the vents blow radial ember curtains in every direction. */
const P3_EMBER_RADIAL: EnemyAttackDef = {
  pattern: 'radial', cooldownTicks: 165, firstShotDelayTicks: 90, rangeFx: FULL_FIELD_FX,
  bulletShape: 'orb', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_SLOW_FX,
  bulletCount: 14, spreadAng: 1024, bulletRadiusFx: 512, grazeEligible: true,
};

/** Phase 3 runaway boiler: fast slag spiral. */
const P3_EMBER_SPIRAL: EnemyAttackDef = {
  pattern: 'spiral', cooldownTicks: 48, firstShotDelayTicks: 95, rangeFx: FULL_FIELD_FX,
  bulletShape: 'orb', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_MED_FX,
  bulletCount: 4, spreadAng: 204, bulletRadiusFx: 640, grazeEligible: true,
};

/* ------------------------------------------------------------------ */
/* Rail car attacks                                                    */
/* ------------------------------------------------------------------ */

/** Lead flak coupler car: aimed diamond flak fan. */
const FLAK_FAN: EnemyAttackDef = {
  pattern: 'aimed', cooldownTicks: 150, firstShotDelayTicks: 135, rangeFx: FULL_FIELD_FX,
  bulletShape: 'diamond', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_MED_FX,
  bulletCount: 3, spreadAng: 48, bulletRadiusFx: 448, grazeEligible: true,
};

/** Slag mortar wagon: lobs a telegraphed molten crucible into the foundry troughs (T5 tightens 54t -> 32t). */
const SLAG_CRUCIBLE: EnemyAttackDef = {
  pattern: 'curtain', cooldownTicks: 360, firstShotDelayTicks: 420, rangeFx: FULL_FIELD_FX,
  bulletShape: 'orb', bulletDamageSub: 150, bulletSpeedFx: 0,
  bulletCount: 1, spreadAng: 0, bulletRadiusFx: 640, grazeEligible: false,
  zoneKind: 'slag_pool', zoneShape: 'rect', zoneHalfWFx: 6_144, zoneHalfHFx: 28_672,
  zoneTelegraphTicks: 54, zoneDurationTicks: 120,
  threatTelegraph: { bps: 6_000 },
};

/** Slag mortar wagon: slow aimed slag lob. */
const SLAG_LOB_FAN: EnemyAttackDef = {
  pattern: 'aimed', cooldownTicks: 200, firstShotDelayTicks: 300, rangeFx: FULL_FIELD_FX,
  bulletShape: 'orb', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_SLOW_FX,
  bulletCount: 3, spreadAng: 72, bulletRadiusFx: 512, grazeEligible: true,
};

/** Blast-shutter railgun car: a bound rail lance that drags across the lane as the car rolls (T5: 54t -> 32t). */
const RAILGUN_LANCE: EnemyAttackDef = {
  pattern: 'rail_line', cooldownTicks: 260, firstShotDelayTicks: 180, rangeFx: FULL_FIELD_FX,
  bulletShape: 'needle', bulletDamageSub: 150, bulletSpeedFx: 0,
  bulletCount: 1, spreadAng: 0, bulletRadiusFx: 1_024, grazeEligible: true,
  isBeam: true, bindToSource: true, beamLengthFx: 69_120, telegraphTicks: 54, durationTicks: 30,
  threatTelegraph: { bps: 6_000 },
};

/** Blast-shutter railgun car: twin cross-rail lances. */
const RAILGUN_CROSS_LANCE: EnemyAttackDef = {
  pattern: 'rail_line', cooldownTicks: 320, firstShotDelayTicks: 330, rangeFx: FULL_FIELD_FX,
  bulletShape: 'needle', bulletDamageSub: 150, bulletSpeedFx: 0,
  bulletCount: 2, spreadAng: 96, bulletRadiusFx: 1_024, grazeEligible: true,
  isBeam: true, bindToSource: true, beamLengthFx: 69_120, telegraphTicks: 54, durationTicks: 30,
  threatTelegraph: { bps: 6_000 },
};

/** Caboose junction coupler: aimed coupler bolts. */
const COUPLER_BOLTS: EnemyAttackDef = {
  pattern: 'aimed', cooldownTicks: 220, firstShotDelayTicks: 240, rangeFx: FULL_FIELD_FX,
  bulletShape: 'diamond', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_MED_FX,
  bulletCount: 2, spreadAng: 40, bulletRadiusFx: 448, grazeEligible: true,
};

/** D-084 T3: molten shrapnel burst where any rail car derails (Threat >= 3). */
const CAR_BREAK_SHRAPNEL: EnemyAttackDef = {
  pattern: 'radial', cooldownTicks: 1, firstShotDelayTicks: 1, rangeFx: FULL_FIELD_FX,
  bulletShape: 'orb', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_SLOW_FX,
  bulletCount: 10, spreadAng: 1024, bulletRadiusFx: 384, grazeEligible: true,
};

/* ------------------------------------------------------------------ */
/* Coupler arcs (tethers[])                                            */
/* ------------------------------------------------------------------ */

/**
 * Coupler arc between two live rail cars: 48t charge, then the arc burns for 60t between the moving cars (T5 shortens
 * the charge by `deltaTicks`, floored at 24t). A broken car snaps every arc it anchors.
 */
const couplerArc = (
  partAId: BossPartId,
  partBId: BossPartId,
  widthFx: number,
  telegraphTicks: number,
  deltaTicks: number,
  cooldownTicks: number,
): BossTetherAttackDef => ({
  partAId, partBId,
  damageSub: 150,
  widthFx,
  telegraphTicks,
  durationTicks: 60,
  cooldownTicks,
  threatTelegraph: { deltaTicks },
});

/** Port coupler: lead flak car <-> railgun car along the port switch rail. */
const PORT_COUPLER: BossTetherAttackDef = couplerArc(
  'boss_s3_rail_fortress_turret_fl', 'boss_s3_rail_fortress_turret_rl', 1_024, 48, 24, 300,
);
/** Starboard coupler: slag mortar wagon <-> caboose along the starboard switch rail. */
const STARBOARD_COUPLER: BossTetherAttackDef = couplerArc(
  'boss_s3_rail_fortress_turret_fr', 'boss_s3_rail_fortress_turret_rr', 1_024, 48, 24, 360,
);
/** Junction arc: railgun car <-> caboose across both switch rails (T5: 54t -> 24t). */
const JUNCTION_ARC: BossTetherAttackDef = couplerArc(
  'boss_s3_rail_fortress_turret_rl', 'boss_s3_rail_fortress_turret_rr', 1_280, 54, 30, 330,
);

/* ------------------------------------------------------------------ */
/* Switch rails (relative to the locomotive; Q24.8)                     */
/* ------------------------------------------------------------------ */

/**
 * Port switch rail (fl + rl): a 112 x 44 px arch under the boiler. The consist rolls to starboard at 1 px/t and
 * ping-pongs back through the junction (reversing rail switch).
 */
const PORT_SWITCH_RAIL = [
  { xFx: -14_336, yFx: -1_024 },
  { xFx: -9_216, yFx: 7_168 },
  { xFx: 0, yFx: 10_240 },
  { xFx: 9_216, yFx: 7_168 },
  { xFx: 14_336, yFx: -1_024 },
] as const;

/** Starboard switch rail (fr + rr): the same arch 30 px lower; the consist races to port at 1.125 px/t. */
const STARBOARD_SWITCH_RAIL = [
  { xFx: -14_336, yFx: 6_656 },
  { xFx: -9_216, yFx: 14_848 },
  { xFx: 0, yFx: 17_920 },
  { xFx: 9_216, yFx: 14_848 },
  { xFx: 14_336, yFx: 6_656 },
] as const;

/** Rail car cruise speeds (Q24.8 per tick): the two consists race their opposite rails at a slightly different gait. */
const PORT_CAR_SPEED_FX = 256;
const STARBOARD_CAR_SPEED_FX = -288;

/* ------------------------------------------------------------------ */
/* Shared part ids                                                     */
/* ------------------------------------------------------------------ */

const FL: BossPartId = 'boss_s3_rail_fortress_turret_fl';
const FR: BossPartId = 'boss_s3_rail_fortress_turret_fr';
const RL: BossPartId = 'boss_s3_rail_fortress_turret_rl';
const RR: BossPartId = 'boss_s3_rail_fortress_turret_rr';
const CORE: BossPartId = 'boss_s3_rail_fortress_core';

const ALL_CARS: readonly BossPartId[] = [FL, FR, RL, RR];

/** Alternating blast-hoods: the port consist opens while the starboard consist is armored, then they swap. */
const CAR_SHUTTER_CYCLE = { groupA: [FL, RL], groupB: [FR, RR] } as const;

/** Railgun car + caboose launch foundry interceptors from the junction while they live. */
const JUNCTION_SUMMONS = [
  {
    enemyId: 'enemy_foundry_interceptor', count: 1, path: 'strafe_h', hpScaleBps: 10_000,
    intervalTicks: 420, initialDelayTicks: 240, maxAlive: 2, phaseAddScoreCap: 6,
    requiresPartId: RL, spawnFromPart: true,
  },
  {
    enemyId: 'enemy_foundry_interceptor', count: 1, path: 'strafe_h', hpScaleBps: 10_000,
    intervalTicks: 480, initialDelayTicks: 480, maxAlive: 2, phaseAddScoreCap: 6,
    requiresPartId: RR, spawnFromPart: true,
  },
] as const;

/* ------------------------------------------------------------------ */
/* S-3 Rail Fortress (14,400 HP pool: 8,400 boiler + 6,000 rail cars)  */
/* ------------------------------------------------------------------ */
export const BOSS_S3_RAIL_FORTRESS: BossDef = {
  id: 'boss_s3_rail_fortress',
  layer: 'ground',
  maxHpSub: 840_000,
  coopHpScaleBps: COOP_BOSS_HP_SCALE_BPS,
  coreArmorMultBps: BOSS_CORE_ARMOR_MULT_BPS,
  timeoutTicks: 7_200,
  bombDamageCapSub: 50_400,
  extendOnDefeat: false,
  // Phase 1: the locomotive sweeps the three steel tracks in a slow W (X = {135, 68, 135, 202} px).
  motion: {
    kind: 'rail_traverse',
    trackXsFx: [34_560, 17_408, 34_560, 51_712],
    speedFx: 256,
    dwellTicks: 150,
  },
  phaseTrigger: 'core_hp',
  entrySpeedFx: 384,
  hoverYFx: 23_040,
  contactDamageSub: 300,
  parts: [
    // Car 1 — Armored Flak Coupler Car (port lead): a shot-blocking prow that drags across the boiler lane as it
    // rolls the port switch rail. Armors the boiler (armorGroup 0) and anchors the port coupler arc to the railgun car.
    {
      id: FL, role: 'turret', armorGroup: 0, maxHpSub: 180_000, armorBps: 0,
      hitboxRadiusFx: 3_072, offsetXFx: 9_728, offsetYFx: 6_144, contactDamageSub: 200,
      scoreReward: 2, capacitorValue: 32_000, blocksShots: true,
      pose: {
        kind: 'track_path', offsetXFx: 0, offsetYFx: 0,
        points: PORT_SWITCH_RAIL,
        speedFx: PORT_CAR_SPEED_FX, trackOffsetFx: 30_208, oscillate: true,
      },
      attacks: [FLAK_FAN],
      onBreakRevenge: { minThreatRank: 3, attack: CAR_BREAK_SHRAPNEL },
    },
    // Car 2 — Slag Mortar Wagon (starboard lead): lobs telegraphed crucibles into the foundry troughs and rides the
    // starboard coupler arc anchored to the caboose power car behind it.
    {
      id: FR, role: 'turret', armorGroup: 1, maxHpSub: 135_000, armorBps: 0,
      hitboxRadiusFx: 3_072, offsetXFx: -5_376, offsetYFx: 17_152, contactDamageSub: 200,
      scoreReward: 2, capacitorValue: 32_000,
      pose: {
        kind: 'track_path', offsetXFx: 0, offsetYFx: 0,
        points: STARBOARD_SWITCH_RAIL,
        speedFx: STARBOARD_CAR_SPEED_FX, trackOffsetFx: 8_448, oscillate: true,
      },
      attacks: [SLAG_CRUCIBLE, SLAG_LOB_FAN],
      onBreakRevenge: { minThreatRank: 3, attack: CAR_BREAK_SHRAPNEL },
    },
    // Car 3 — Blast-Shutter Railgun Car (port trailing): its bound lance drags across the lane as the car rolls.
    // Couples to the lead flak car through the port coupler arc and launches interceptors from the junction.
    {
      id: RL, role: 'turret', armorGroup: 1, maxHpSub: 135_000, armorBps: 0,
      hitboxRadiusFx: 3_072, offsetXFx: 6_912, offsetYFx: 7_936, contactDamageSub: 200,
      scoreReward: 2, capacitorValue: 32_000,
      pose: {
        kind: 'track_path', offsetXFx: 0, offsetYFx: 0,
        points: PORT_SWITCH_RAIL,
        speedFx: PORT_CAR_SPEED_FX, trackOffsetFx: 16_896, oscillate: true,
      },
      attacks: [RAILGUN_LANCE, RAILGUN_CROSS_LANCE],
      onBreakRevenge: { minThreatRank: 3, attack: CAR_BREAK_SHRAPNEL },
    },
    // Car 4 — Caboose Junction Coupler (starboard trailing): the train's power car. Armors the boiler (armorGroup 0),
    // anchors both the starboard coupler and the junction arc, and powers the rear interceptor launches.
    {
      id: RR, role: 'turret', armorGroup: 0, maxHpSub: 150_000, armorBps: 0,
      hitboxRadiusFx: 3_072, offsetXFx: 10_496, offsetYFx: 12_800, contactDamageSub: 200,
      scoreReward: 2, capacitorValue: 32_000,
      pose: {
        kind: 'track_path', offsetXFx: 0, offsetYFx: 0,
        points: STARBOARD_SWITCH_RAIL,
        speedFx: STARBOARD_CAR_SPEED_FX, trackOffsetFx: 21_760, oscillate: true,
      },
      attacks: [COUPLER_BOLTS],
      onBreakRevenge: { minThreatRank: 3, attack: CAR_BREAK_SHRAPNEL },
    },
    // Armored Boiler Locomotive — armored (x4) while the lead flak car or the caboose coupler (armorGroup 0) stands.
    {
      id: CORE, role: 'core', armorGroup: 0, maxHpSub: 840_000, armorBps: 0,
      hitboxRadiusFx: 5_120, offsetXFx: 0, offsetYFx: 0, contactDamageSub: 300,
      scoreReward: 18, capacitorValue: 75_000,
      attacks: [],
    },
  ],
  phases: [
    // Phase 1 (100%–65%): Switchyard Sweep — a smooth curved rail sweep under alternating blast-hoods and coupler arcs.
    {
      hpThresholdBps: 10_000,
      coreAttacks: [P1_EMBER_CURTAIN, P1_BOILER_LANCE],
      activePartIds: ALL_CARS,
      tethers: [PORT_COUPLER, STARBOARD_COUPLER],
      partShutterCycle: { ...CAR_SHUTTER_CYCLE, periodTicks: 240 },
      spawnEvents: [
        { atTick: 600, enemyId: 'enemy_foundry_interceptor', count: 2, spacingTicks: 40,
          xFracBps: 1_500, xStepBps: 7_000, entryOffsetFx: 2_560, hpScaleBps: 10_000,
          path: 'strafe_h', coopOnly: true },
      ],
    },
    // Phase 2 (65%–30%): Reversing Switchback — the locomotive slams between the outer tracks at full speed, the
    // junction arc electrifies both consists, molten slag floods the troughs and the rail cars launch interceptors.
    {
      hpThresholdBps: 6_500,
      motion: {
        kind: 'rail_traverse',
        trackXsFx: [17_408, 51_712],
        speedFx: 384,
        dwellTicks: 45,
      },
      coreAttacks: [SLAG_SPILL, P2_BOILER_LANCE, T4_CROSS_RAIL_LANCE, P2_SLAG_SPIRAL],
      activePartIds: ALL_CARS,
      tethers: [PORT_COUPLER, STARBOARD_COUPLER, JUNCTION_ARC],
      partShutterCycle: { ...CAR_SHUTTER_CYCLE, periodTicks: 180 },
      summons: [...JUNCTION_SUMMONS],
      spawnEvents: [
        { atTick: 0, enemyId: 'enemy_red_blimp', count: 1, spacingTicks: 0,
          xFracBps: 2_500, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000,
          path: 'hover_then_leave', guaranteedDrop: 'power' },
        { atTick: 120, enemyId: 'enemy_slag_minelayer', count: 1, spacingTicks: 0,
          xFracBps: 7_500, xStepBps: 0, entryOffsetFx: 3_072, hpScaleBps: 10_000,
          path: 'strafe_h' },
      ],
    },
    // Phase 3 (30%–0%): Runaway Boiler Overdrive — every blast-hood blows open, the vents rage radial ember curtains
    // and the locomotive weaves the junction at full throttle while the surviving rail cars race their opposite rails.
    {
      hpThresholdBps: 3_000,
      motion: {
        kind: 'waypoints',
        points: [
          { xFx: 17_408, yFx: 19_456, dwellTicks: 30 },
          { xFx: 34_560, yFx: 26_624, dwellTicks: 30 },
          { xFx: 51_712, yFx: 19_456, dwellTicks: 30 },
          { xFx: 34_560, yFx: 26_624, dwellTicks: 30 },
        ],
        speedFx: 384,
      },
      coreAttacks: [
        { ...SLAG_SPILL, cooldownTicks: 210, zoneTelegraphTicks: 48 },
        { ...T4_CROSS_RAIL_LANCE, cooldownTicks: 240, firstShotDelayTicks: 120 },
        P3_EMBER_RADIAL,
        P3_EMBER_SPIRAL,
      ],
      activePartIds: ALL_CARS,
      tethers: [
        { ...PORT_COUPLER, cooldownTicks: 240 },
        { ...STARBOARD_COUPLER, cooldownTicks: 270 },
        { ...JUNCTION_ARC, cooldownTicks: 270 },
      ],
      summons: [...JUNCTION_SUMMONS],
      spawnEvents: [
        { atTick: 300, enemyId: 'enemy_foundry_interceptor', count: 2, spacingTicks: 40,
          xFracBps: 1_500, xStepBps: 7_000, entryOffsetFx: 2_560, hpScaleBps: 10_000,
          path: 'strafe_h', coopOnly: true },
      ],
    },
  ],
  pointBlankHazard: {
    triggerRadiusFx: 9_728,
    warningRadiusFx: 9_728,
    burnRadiusFx: 6_144,
    warningTicks: 45,
    burnTicks: 30,
    orbCount: 8,
    orbDamageSub: 100,
    orbSpeedFx: 512,
    cooldownTicks: 120,
    grazeEligible: false,
  },
  scoreReward: 18,
  timeoutScoreReward: 9,
  fullDismantleBonusScore: 10,
  phaseAddScoreCap: 6,
  antiSlop: {
    signature: 'articulated_curving_siege_train',
    silhouetteShifts: ['detach', 'shed_armor'],
    consequences: {
      [FL]: ['rail_carriage', 'shot_block', 'tether', 'guard'],
      [FR]: ['rail_carriage', 'tether'],
      [RL]: ['rail_carriage', 'armor_shell', 'tether', 'summon'],
      [RR]: ['rail_carriage', 'armor_shell', 'tether', 'summon', 'guard'],
    },
    origins: ['hull_center', 'part', 'tether', 'summon', 'arena_hazard'],
  },
};
