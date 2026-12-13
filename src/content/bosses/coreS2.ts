// Fire Sharker — Core Sector 2 boss table (per-sector split of the Core V2 barrel; one file per sector).
// Wave 3 (D-079 / D-080 / D-084): rebuilt as the S-2 AZURE DREADNOUGHT — a 90° turning naval dreadnought on
// Boss Rig v2. The root hull slews `turnAngle1024` 0 (bow-on) -> 256 (starboard broadside) -> 768 (port broadside),
// so every mount swings around the keel with it: the shot-blocking bow glacis turrets shield the citadel while the
// ship steams bow-on, then rotate out to the beam and open a clean lane on the magazine; the main battery alternates
// through gun-port blast shutters and powers the two broadside arc tethers; the deck catapults keep launching escorts
// while they live. Phase 3 breaks the burning stern loose into an orbiting body and fires the T5-tightened naval lance.
// Pure declarative integer content: ZERO `Math.*`, ZERO float literals, ZERO raw division operators.
import {
  BOSS_CORE_ARMOR_MULT_BPS,
  COOP_BOSS_HP_SCALE_BPS,
  ENEMY_BULLET_FAST_FX,
  ENEMY_BULLET_MED_FX,
  ENEMY_BULLET_SLOW_FX,
} from '../../sim/constants';
import type {
  BossDef,
  BossPartId,
  BossPartShutterCycleDef,
  BossSummonDef,
  BossTetherAttackDef,
  EnemyAttackDef,
} from '../types';

/* ------------------------------------------------------------------ */
/* Part ids (locked: `BossPartId`, the S2 NB3 pack and the render rig)  */
/* ------------------------------------------------------------------ */

const CORE_ID: BossPartId = 'boss_s2_dreadnought_core';
const TURRET_FL: BossPartId = 'boss_s2_dreadnought_turret_fl';
const TURRET_FR: BossPartId = 'boss_s2_dreadnought_turret_fr';
const TURRET_RL: BossPartId = 'boss_s2_dreadnought_turret_rl';
const TURRET_RR: BossPartId = 'boss_s2_dreadnought_turret_rr';
const AA_L: BossPartId = 'boss_s2_dreadnought_aa_l';
const AA_R: BossPartId = 'boss_s2_dreadnought_aa_r';
const ALL_PARTS: readonly BossPartId[] = [TURRET_FL, TURRET_FR, TURRET_RL, TURRET_RR, AA_L, AA_R];

const FULL_FIELD_FX = 92_160;

/** D-084 T5: the naval lance telegraph tightens to 60 % from Threat 5 (floored at the 24 t sim floor). */
const T5_TELEGRAPH = { bps: 6_000 } as const;
/** D-084 T5: each broadside arc telegraph shortens by 16 t from Threat 5 (40 t -> 24 t floor). */
const T5_TETHER = { deltaTicks: 16 } as const;

/* ------------------------------------------------------------------ */
/* Attacks                                                             */
/* ------------------------------------------------------------------ */

/** Forward bow guns: a 3-round diamond spread from the bow glacis turrets. */
const BOW_GUN_VOLLEY: EnemyAttackDef = {
  pattern: 'aimed', cooldownTicks: 155, firstShotDelayTicks: 140, rangeFx: FULL_FIELD_FX,
  bulletShape: 'diamond', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_MED_FX,
  bulletCount: 3, spreadAng: 52, bulletRadiusFx: 448, grazeEligible: true,
};

/** Aft torpedo tubes: braking destructible torpedo wakes (1.6 px/t, braking after 55 t ≈ 88 px of travel). */
const TORPEDO_WAKE: EnemyAttackDef = {
  pattern: 'curtain', cooldownTicks: 185, firstShotDelayTicks: 260, rangeFx: FULL_FIELD_FX,
  bulletShape: 'orb', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_SLOW_FX,
  bulletCount: 3, spreadAng: 128, bulletRadiusFx: 768, grazeEligible: true,
  ordnanceKind: 'mine', brakeAfterTicks: 55,
};

/** Catapult deck flak: a 2-needle AA burst from each flight-deck catapult. */
const CATAPULT_FLAK: EnemyAttackDef = {
  pattern: 'aimed', cooldownTicks: 140, firstShotDelayTicks: 170, rangeFx: FULL_FIELD_FX,
  bulletShape: 'needle', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_FAST_FX,
  bulletCount: 2, spreadAng: 28, bulletRadiusFx: 384, grazeEligible: true,
};

/** D-084 T3: flak burst where a bow turret breaks (Threat >= 3). */
const TURRET_BREAK_FLAK: EnemyAttackDef = {
  pattern: 'radial', cooldownTicks: 1, firstShotDelayTicks: 1, rangeFx: FULL_FIELD_FX,
  bulletShape: 'needle', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_MED_FX,
  bulletCount: 10, spreadAng: 1024, bulletRadiusFx: 384, grazeEligible: true,
};

/** D-084 T3: catapult deck detonation where a flight-deck catapult breaks (Threat >= 3). */
const CATAPULT_BREAK_FLAK: EnemyAttackDef = {
  pattern: 'radial', cooldownTicks: 1, firstShotDelayTicks: 1, rangeFx: FULL_FIELD_FX,
  bulletShape: 'orb', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_SLOW_FX,
  bulletCount: 8, spreadAng: 1024, bulletRadiusFx: 384, grazeEligible: true,
};

/** Phase 1 bow tubes: a braking torpedo volley down the line of advance (the bow-on signature). */
const P1_BOW_TORPEDOES: EnemyAttackDef = {
  pattern: 'curtain', cooldownTicks: 240, firstShotDelayTicks: 180, rangeFx: FULL_FIELD_FX,
  bulletShape: 'orb', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_SLOW_FX,
  bulletCount: 3, spreadAng: 128, bulletRadiusFx: 768, grazeEligible: true,
  ordnanceKind: 'mine', brakeAfterTicks: 55,
};

/** D-084 T4: broadside torpedo-fan barrage — never fires (and never clocks) below Threat 4. */
const T4_BROADSIDE_TORPEDO_FAN: EnemyAttackDef = {
  pattern: 'curtain', cooldownTicks: 240, firstShotDelayTicks: 90, rangeFx: FULL_FIELD_FX,
  bulletShape: 'orb', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_SLOW_FX,
  bulletCount: 7, spreadAng: 256, bulletRadiusFx: 768, grazeEligible: true,
  ordnanceKind: 'mine', brakeAfterTicks: 70, minThreatRank: 4,
};

/** Phase 1 bow-on curtain: a 7-orb sea spray down the flagship's line of advance. */
const P1_BOW_CURTAIN: EnemyAttackDef = {
  pattern: 'curtain', cooldownTicks: 175, firstShotDelayTicks: 145, rangeFx: FULL_FIELD_FX,
  bulletShape: 'orb', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_SLOW_FX,
  bulletCount: 7, spreadAng: 256, bulletRadiusFx: 640, grazeEligible: true,
};

/** Phase 2 starboard broadside: the beam fires a wide torpedo wake plus a 5-round gun fan. */
const P2_BROADSIDE_WAKE: EnemyAttackDef = {
  pattern: 'curtain', cooldownTicks: 210, firstShotDelayTicks: 80, rangeFx: FULL_FIELD_FX,
  bulletShape: 'orb', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_SLOW_FX,
  bulletCount: 3, spreadAng: 128, bulletRadiusFx: 768, grazeEligible: true,
  ordnanceKind: 'mine', brakeAfterTicks: 55,
};

const P2_GUN_FAN: EnemyAttackDef = {
  pattern: 'aimed', cooldownTicks: 150, firstShotDelayTicks: 60, rangeFx: FULL_FIELD_FX,
  bulletShape: 'diamond', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_MED_FX,
  bulletCount: 5, spreadAng: 96, bulletRadiusFx: 448, grazeEligible: true,
};

const P2_SPIRAL: EnemyAttackDef = {
  pattern: 'spiral', cooldownTicks: 60, firstShotDelayTicks: 115, rangeFx: FULL_FIELD_FX,
  bulletShape: 'orb', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_SLOW_FX,
  bulletCount: 4, spreadAng: 256, bulletRadiusFx: 640, grazeEligible: true,
};

/** Phase 3 port broadside: a heavier torpedo wake and a fast spiral. */
const P3_PORT_WAKE: EnemyAttackDef = {
  pattern: 'curtain', cooldownTicks: 195, firstShotDelayTicks: 70, rangeFx: FULL_FIELD_FX,
  bulletShape: 'orb', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_SLOW_FX,
  bulletCount: 4, spreadAng: 160, bulletRadiusFx: 768, grazeEligible: true,
  ordnanceKind: 'mine', brakeAfterTicks: 55,
};

const P3_SPIRAL: EnemyAttackDef = {
  pattern: 'spiral', cooldownTicks: 48, firstShotDelayTicks: 55, rangeFx: FULL_FIELD_FX,
  bulletShape: 'orb', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_MED_FX,
  bulletCount: 6, spreadAng: 170, bulletRadiusFx: 640, grazeEligible: true,
};

/** Phase 3 naval lance: a bind-to-source keel beam; the T5 telegraph tightens from Threat 5. */
const NAVAL_LANCE: EnemyAttackDef = {
  pattern: 'rail_line', cooldownTicks: 210, firstShotDelayTicks: 110, rangeFx: FULL_FIELD_FX,
  bulletShape: 'needle', bulletDamageSub: 150, bulletSpeedFx: 0,
  bulletCount: 1, spreadAng: 0, bulletRadiusFx: 1_280, grazeEligible: true,
  isBeam: true, bindToSource: true, beamLengthFx: 69_120, telegraphTicks: 48, durationTicks: 36,
  threatTelegraph: T5_TELEGRAPH,
};

/* ------------------------------------------------------------------ */
/* Broadside arcs, aft-bay shutters & catapult escorts                 */
/* ------------------------------------------------------------------ */

/** Dual-turret electric arcs spanning the beam (port pair / starboard pair); T5 tightens both telegraphs. */
const BROADSIDE_ARC_PORT: BossTetherAttackDef = {
  partAId: TURRET_FL, partBId: TURRET_RL, damageSub: 150, widthFx: 1_024,
  telegraphTicks: 40, durationTicks: 60, cooldownTicks: 240, threatTelegraph: T5_TETHER,
};

const BROADSIDE_ARC_STARBOARD: BossTetherAttackDef = {
  partAId: TURRET_FR, partBId: TURRET_RR, damageSub: 150, widthFx: 1_024,
  telegraphTicks: 40, durationTicks: 60, cooldownTicks: 300, threatTelegraph: T5_TETHER,
};

/** Gun-port blast shutters: the main battery alternates opening in diagonal pairs (dead-group bypass unlocks all). */
const GUN_PORT_SHUTTERS: BossPartShutterCycleDef = {
  groupA: [TURRET_FL, TURRET_RR], groupB: [TURRET_FR, TURRET_RL], periodTicks: 150,
};

/** Deck catapult escorts: `requiresPartId` permanently grounds each launch once its catapult is destroyed. */
const BOMBER_WING: BossSummonDef = {
  enemyId: 'enemy_torpedo_bomber', count: 2, path: 'dive', hpScaleBps: 10_000,
  intervalTicks: 300, initialDelayTicks: 120, maxAlive: 2, phaseAddScoreCap: 6,
  requiresPartId: AA_L, spawnFromPart: true,
};

const GUNBOAT_ESCORT: BossSummonDef = {
  enemyId: 'enemy_gunboat', count: 1, path: 'sea_drift', hpScaleBps: 24_000,
  intervalTicks: 340, initialDelayTicks: 200, maxAlive: 2, phaseAddScoreCap: 6,
  requiresPartId: AA_R, spawnFromPart: true,
};

/* ------------------------------------------------------------------ */
/* Sector 2 Boss: Azure Dreadnought (10,400 HP, Turning Broadside)     */
/* ------------------------------------------------------------------ */
export const BOSS_S2_DREADNOUGHT: BossDef = {
  id: 'boss_s2_dreadnought',
  layer: 'ground',
  maxHpSub: 500_000,
  coopHpScaleBps: COOP_BOSS_HP_SCALE_BPS,
  coreArmorMultBps: BOSS_CORE_ARMOR_MULT_BPS,
  timeoutTicks: 7_200,
  bombDamageCapSub: 36_400,
  extendOnDefeat: true,
  // Phase 1 bow-on: the root faces 0 (bow toward the pilot) and slews at 4 Ang/t toward every later phase target.
  motion: { kind: 'patrol_sine', amplitudeFx: 12_288, periodTicks: 512, turnAngle1024: 0, turnSpeedAng: 4 },
  phaseTrigger: 'core_hp',
  entrySpeedFx: 384,
  hoverYFx: 23_040,
  contactDamageSub: 300,
  parts: [
    // Bow glacis turrets: the shot-blocking armored bow. Every mount shares the citadel's armorGroup 0, so the
    // magazine stays ×4 armored until the whole armored hull is stripped.
    {
      id: TURRET_FL, role: 'turret', armorGroup: 0, maxHpSub: 100_000, armorBps: 0,
      hitboxRadiusFx: 2_816, offsetXFx: -9_216, offsetYFx: 4_608, contactDamageSub: 200,
      scoreReward: 2, capacitorValue: 26_000, blocksShots: true,
      attacks: [BOW_GUN_VOLLEY],
      onBreakRevenge: { attack: TURRET_BREAK_FLAK },
    },
    {
      id: TURRET_FR, role: 'turret', armorGroup: 0, maxHpSub: 100_000, armorBps: 0,
      hitboxRadiusFx: 2_816, offsetXFx: 9_216, offsetYFx: 4_608, contactDamageSub: 200,
      scoreReward: 2, capacitorValue: 26_000, blocksShots: true,
      attacks: [{ ...BOW_GUN_VOLLEY, cooldownTicks: 165, firstShotDelayTicks: 200 }],
      onBreakRevenge: { attack: TURRET_BREAK_FLAK },
    },
    // Aft torpedo batteries: the broadside arcs' outboard endpoints and the braking wake; they ride the stern body
    // that breaks loose in Phase 3.
    {
      id: TURRET_RL, role: 'turret', armorGroup: 0, maxHpSub: 100_000, armorBps: 0,
      hitboxRadiusFx: 2_816, offsetXFx: -9_728, offsetYFx: -4_096, contactDamageSub: 200,
      scoreReward: 2, capacitorValue: 26_000, bodyIndex: 1,
      attacks: [TORPEDO_WAKE],
      onBreakRevenge: { attack: TURRET_BREAK_FLAK },
    },
    {
      id: TURRET_RR, role: 'turret', armorGroup: 0, maxHpSub: 100_000, armorBps: 0,
      hitboxRadiusFx: 2_816, offsetXFx: 9_728, offsetYFx: -4_096, contactDamageSub: 200,
      scoreReward: 2, capacitorValue: 26_000, bodyIndex: 1,
      attacks: [{ ...TORPEDO_WAKE, firstShotDelayTicks: 320 }],
      onBreakRevenge: { attack: TURRET_BREAK_FLAK },
    },
    // Aft flight-deck catapults: each `requiresPartId` escort launch dies with its catapult.
    {
      id: AA_L, role: 'hardpoint', armorGroup: 0, maxHpSub: 70_000, armorBps: 0,
      hitboxRadiusFx: 2_304, offsetXFx: -4_608, offsetYFx: -5_632, contactDamageSub: 150,
      scoreReward: 2, capacitorValue: 20_000,
      attacks: [CATAPULT_FLAK],
      onBreakRevenge: { attack: CATAPULT_BREAK_FLAK },
    },
    {
      id: AA_R, role: 'hardpoint', armorGroup: 0, maxHpSub: 70_000, armorBps: 0,
      hitboxRadiusFx: 2_304, offsetXFx: 4_608, offsetYFx: -5_632, contactDamageSub: 150,
      scoreReward: 2, capacitorValue: 20_000,
      attacks: [{ ...CATAPULT_FLAK, firstShotDelayTicks: 230 }],
      onBreakRevenge: { attack: CATAPULT_BREAK_FLAK },
    },
    {
      id: CORE_ID, role: 'core', armorGroup: 0, maxHpSub: 500_000, armorBps: 0,
      hitboxRadiusFx: 3_584, offsetXFx: 0, offsetYFx: 0, contactDamageSub: 300,
      scoreReward: 18, capacitorValue: 70_000,
      attacks: [],
    },
  ],
  // The stern torpedo deck rides the root frame through both broadside turns, then breaks loose in Phase 3 as a
  // burning hulk circling the flagship (the `turn` silhouette shift's rig backing).
  bodies: [
    {
      offsetXFx: 0, offsetYFx: 0, turnRateAng: 4, speedFx: 0,
      mode: 'orbit_root', orbitRxFx: 15_360, orbitRyFx: 6_144, orbitPeriodTicks: 360,
    },
  ],
  phases: [
    // Phase 1 (100%–65%): Bow-On Approach — the flagship steams bow-first, glacis turrets shielding the citadel,
    // bow guns firing, aft tubes launching braking torpedo wakes and both catapults flying off escorts.
    {
      hpThresholdBps: 10_000,
      coreAttacks: [P1_BOW_CURTAIN, P1_BOW_TORPEDOES],
      activePartIds: ALL_PARTS,
      summons: [BOMBER_WING, GUNBOAT_ESCORT],
      spawnEvents: [
        { atTick: 600, enemyId: 'enemy_carrier_ace', count: 2, spacingTicks: 40,
          xFracBps: 1_500, xStepBps: 7_000, entryOffsetFx: 2_560, hpScaleBps: 10_000,
          path: 'ace_loop', coopOnly: true },
      ],
    },
    // Phase 2 (65%–30%): 90° Starboard Broadside Turn — the whole hull pivots 256 (90°) in ~1.1 s, swinging the
    // bow glacis out to the port beam and the aft batteries out to the starboard beam; both arcs electrify, the
    // gun ports alternate through their blast shutters and the T4 torpedo fan opens up from Threat 4.
    {
      hpThresholdBps: 6_500,
      motion: { kind: 'patrol_sine', amplitudeFx: 15_360, periodTicks: 448, turnAngle1024: 256, turnSpeedAng: 4 },
      coreAttacks: [P2_BROADSIDE_WAKE, P2_GUN_FAN, P2_SPIRAL, T4_BROADSIDE_TORPEDO_FAN],
      activePartIds: ALL_PARTS,
      tethers: [BROADSIDE_ARC_PORT, BROADSIDE_ARC_STARBOARD],
      partShutterCycle: GUN_PORT_SHUTTERS,
      summons: [
        { ...BOMBER_WING, intervalTicks: 280, initialDelayTicks: 90, hpScaleBps: 11_000 },
        { ...GUNBOAT_ESCORT, intervalTicks: 320, initialDelayTicks: 160, hpScaleBps: 24_500 },
      ],
      spawnEvents: [
        { atTick: 0, enemyId: 'enemy_red_blimp', count: 1, spacingTicks: 0,
          xFracBps: 2_200, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000,
          path: 'hover_then_leave', guaranteedDrop: 'power' },
        { atTick: 320, enemyId: 'enemy_carrier_ace', count: 2, spacingTicks: 40,
          xFracBps: 1_500, xStepBps: 7_000, entryOffsetFx: 2_560, hpScaleBps: 10_000,
          path: 'ace_loop', minThreatRank: 1 },
      ],
    },
    // Phase 3 (30%–0%): Counter-Turn Port Broadside — the hull swings 180° through bow-on to 768 (port broadside)
    // while the burning stern breaks loose and orbits the flagship; the arcs sweep with it, the torpedo wakes keep
    // braking and the citadel fires the T5-tightened naval lance.
    {
      hpThresholdBps: 3_000,
      motion: { kind: 'patrol_sine', amplitudeFx: 16_384, periodTicks: 384, turnAngle1024: 768, turnSpeedAng: 6 },
      bodyDetach: [1],
      coreAttacks: [P3_PORT_WAKE, P3_SPIRAL, NAVAL_LANCE, T4_BROADSIDE_TORPEDO_FAN],
      activePartIds: ALL_PARTS,
      tethers: [BROADSIDE_ARC_PORT, BROADSIDE_ARC_STARBOARD],
      partShutterCycle: GUN_PORT_SHUTTERS,
      summons: [
        { ...BOMBER_WING, intervalTicks: 300, initialDelayTicks: 100, hpScaleBps: 11_000 },
        { ...GUNBOAT_ESCORT, intervalTicks: 300, initialDelayTicks: 120, hpScaleBps: 24_000 },
      ],
      spawnEvents: [
        { atTick: 420, enemyId: 'enemy_torpedo_bomber', count: 2, spacingTicks: 40,
          xFracBps: 1_500, xStepBps: 7_000, entryOffsetFx: 2_560, hpScaleBps: 10_000,
          path: 'dive', coopOnly: true },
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
    signature: 'broadside_turning_naval_dreadnought',
    silhouetteShifts: ['turn'],
    consequences: {
      [TURRET_FL]: ['shot_block', 'tether'],
      [TURRET_FR]: ['shot_block', 'tether'],
      [TURRET_RL]: ['tether', 'armor_shell'],
      [TURRET_RR]: ['tether', 'armor_shell'],
      [AA_L]: ['summon'],
      [AA_R]: ['summon'],
    },
    origins: ['hull_center', 'summon', 'tether', 'body'],
  },
};
