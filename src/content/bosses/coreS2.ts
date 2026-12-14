// Fire Sharker — Core Sector 2 boss table (per-sector split of the Core V2 barrel; one file per sector).
// Wave 3 (D-079 / D-080 / D-084): rebuilt as the S-2 AZURE DREADNOUGHT — a 90° turning naval dreadnought on
// Boss Rig v2. The root hull slews `turnAngle1024` 0 (bow-on) -> 256 (starboard broadside) -> 768 (port broadside),
// so every mount swings around the keel with it: the shot-blocking bow glacis turrets and the citadel's frontal
// "Cross the T" bow guard shield the magazine while the ship steams bow-on, then rotate out to the beam and open a
// clean lane on the magazine; the aft batteries arrive LIVE with the 90° turn and electrify the broadside arc
// tethers; the deck catapults arrive LIVE on the burning stern in Phase 3 and keep launching escorts while they live.
// Wave 3F staging (Council 3 P0): bow glacis `activeFromPhase: 0`, aft batteries `1`, stern catapults `2`, all
// `armorGroup: 0`, so no staged battery can be killed before its phase and every Phase 2 / Phase 3 transformation
// plays with live parts.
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
  pattern: 'curtain', cooldownTicks: 240, firstShotDelayTicks: 80, rangeFx: FULL_FIELD_FX,
  bulletShape: 'orb', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_SLOW_FX,
  bulletCount: 3, spreadAng: 128, bulletRadiusFx: 768, grazeEligible: true,
  ordnanceKind: 'mine', brakeAfterTicks: 55,
};

const P2_GUN_FAN: EnemyAttackDef = {
  pattern: 'aimed', cooldownTicks: 180, firstShotDelayTicks: 60, rangeFx: FULL_FIELD_FX,
  bulletShape: 'diamond', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_MED_FX,
  bulletCount: 5, spreadAng: 96, bulletRadiusFx: 448, grazeEligible: true,
};

const P2_SPIRAL: EnemyAttackDef = {
  pattern: 'spiral', cooldownTicks: 96, firstShotDelayTicks: 115, rangeFx: FULL_FIELD_FX,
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
  pattern: 'spiral', cooldownTicks: 108, firstShotDelayTicks: 55, rangeFx: FULL_FIELD_FX,
  bulletShape: 'orb', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_MED_FX,
  bulletCount: 6, spreadAng: 170, bulletRadiusFx: 640, grazeEligible: true,
};

/** Phase 3 naval lance: a bind-to-source keel beam; the T5 telegraph tightens from Threat 5. */
const NAVAL_LANCE: EnemyAttackDef = {
  pattern: 'rail_line', cooldownTicks: 300, firstShotDelayTicks: 110, rangeFx: FULL_FIELD_FX,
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
  telegraphTicks: 40, durationTicks: 48, cooldownTicks: 330, threatTelegraph: T5_TETHER,
};

const BROADSIDE_ARC_STARBOARD: BossTetherAttackDef = {
  partAId: TURRET_FR, partBId: TURRET_RR, damageSub: 150, widthFx: 1_024,
  telegraphTicks: 40, durationTicks: 48, cooldownTicks: 390, threatTelegraph: T5_TETHER,
};

/** Aft battery arc: the two staged torpedo batteries electrify the starboard beam once both arrive in Phase 2. */
const BROADSIDE_ARC_AFT: BossTetherAttackDef = {
  partAId: TURRET_RL, partBId: TURRET_RR, damageSub: 150, widthFx: 1_024,
  telegraphTicks: 40, durationTicks: 48, cooldownTicks: 360, threatTelegraph: T5_TETHER,
};

/**
 * Gun-port blast shutters: the bow glacis gun ports alternate opening (dead-group bypass unlocks all). The staged aft
 * batteries are open mounts: with the bow ports gone by Phase 2, a shuttered last battery would leave the pilot with
 * no open hardpoint half the time, so the broadside turn itself is the magazine's exposure window.
 */
const GUN_PORT_SHUTTERS: BossPartShutterCycleDef = {
  groupA: [TURRET_FL], groupB: [TURRET_FR], periodTicks: 150,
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
  maxHpSub: 560_000,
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
    // Bow glacis turrets (Phase 1: `activeFromPhase: 0`): the shot-blocking armored bow. Every mount shares the
    // citadel's armorGroup 0, so the magazine stays x4 armored until the whole armored hull is stripped.
    {
      id: TURRET_FL, role: 'turret', armorGroup: 0, activeFromPhase: 0, maxHpSub: 125_000, armorBps: 0,
      hitboxRadiusFx: 2_816, offsetXFx: -9_216, offsetYFx: 4_608, contactDamageSub: 200,
      scoreReward: 2, capacitorValue: 26_000, blocksShots: true,
      attacks: [BOW_GUN_VOLLEY],
      onBreakRevenge: { attack: TURRET_BREAK_FLAK },
    },
    {
      id: TURRET_FR, role: 'turret', armorGroup: 0, activeFromPhase: 0, maxHpSub: 125_000, armorBps: 0,
      hitboxRadiusFx: 2_816, offsetXFx: 9_216, offsetYFx: 4_608, contactDamageSub: 200,
      scoreReward: 2, capacitorValue: 26_000, blocksShots: true,
      attacks: [{ ...BOW_GUN_VOLLEY, cooldownTicks: 165, firstShotDelayTicks: 200 }],
      onBreakRevenge: { attack: TURRET_BREAK_FLAK },
    },
    // Aft torpedo batteries (Phase 2+: `activeFromPhase: 1`): they arrive LIVE as the Dreadnought turns 90° into the
    // starboard broadside, anchoring both broadside arcs' outboard endpoints and the braking wake. They ride the
    // stern body that breaks loose in Phase 3.
    {
      id: TURRET_RL, role: 'turret', armorGroup: 0, activeFromPhase: 1, maxHpSub: 40_000, armorBps: 0,
      hitboxRadiusFx: 2_816, offsetXFx: -9_728, offsetYFx: -4_096, contactDamageSub: 200,
      scoreReward: 2, capacitorValue: 26_000, bodyIndex: 1,
      attacks: [TORPEDO_WAKE],
      onBreakRevenge: { attack: TURRET_BREAK_FLAK },
    },
    {
      id: TURRET_RR, role: 'turret', armorGroup: 0, activeFromPhase: 1, maxHpSub: 70_000, armorBps: 0,
      hitboxRadiusFx: 2_816, offsetXFx: 9_728, offsetYFx: -4_096, contactDamageSub: 200,
      scoreReward: 2, capacitorValue: 26_000, bodyIndex: 1,
      attacks: [{ ...TORPEDO_WAKE, firstShotDelayTicks: 320 }],
      onBreakRevenge: { attack: TURRET_BREAK_FLAK },
    },
    // Aft flight-deck catapults (Phase 3: `activeFromPhase: 2`): they arrive LIVE on the detaching burning stern
    // body; each `requiresPartId` escort launch dies with its catapult.
    {
      id: AA_L, role: 'hardpoint', armorGroup: 0, activeFromPhase: 2, maxHpSub: 60_000, armorBps: 0,
      hitboxRadiusFx: 2_304, offsetXFx: -4_608, offsetYFx: -5_632, contactDamageSub: 150,
      scoreReward: 2, capacitorValue: 20_000, bodyIndex: 1,
      attacks: [CATAPULT_FLAK],
      onBreakRevenge: { attack: CATAPULT_BREAK_FLAK },
    },
    {
      id: AA_R, role: 'hardpoint', armorGroup: 0, activeFromPhase: 2, maxHpSub: 60_000, armorBps: 0,
      hitboxRadiusFx: 2_304, offsetXFx: 4_608, offsetYFx: -5_632, contactDamageSub: 150,
      scoreReward: 2, capacitorValue: 20_000, bodyIndex: 1,
      attacks: [{ ...CATAPULT_FLAK, firstShotDelayTicks: 230 }],
      onBreakRevenge: { attack: CATAPULT_BREAK_FLAK },
    },
    // Armored boiler citadel: a `mount` pose facing the pilot (+y = Angle1024 256) carries the "Cross the T" bow
    // glacis — a narrow frontal absorb arc. Bow-on (root angle 0) the glacis eats dead-centre shots, so the pilot
    // flanks slightly to reach the magazine; the instant the hull pivots to the starboard broadside (root angle 256)
    // the glacis faces 512 (astern) and the whole broadside magazine is exposed. The arc is intentionally only
    // +-1.7 deg (halfAngleAng 6): the T0 balance bots park dead-centre under the core (aim error < 2.5 deg), and a
    // wider glacis (the +-25 deg naval-geometry ideal) absorbs every one of their shots after the bow turrets fall,
    // stalling Phase 1 on the 65 % trigger until the 7_200 t timeout (measured: `average` 79 s / `skilled` 120 s
    // timeouts at halfAngleAng 72). At 6 the dead-centre shot still clinks while the bots' aim jitter gets through.
    {
      id: CORE_ID, role: 'core', armorGroup: 0, activeFromPhase: 0, maxHpSub: 560_000, armorBps: 0,
      hitboxRadiusFx: 3_584, offsetXFx: 0, offsetYFx: 0, contactDamageSub: 300,
      scoreReward: 18, capacitorValue: 70_000,
      attacks: [],
      pose: { kind: 'mount', offsetXFx: 0, offsetYFx: 0, angle1024: 256 },
      guard: { kind: 'absorb', halfAngleAng: 6 },
    },
  ],
  // The stern torpedo deck rides the root frame through the bow-on approach and the starboard turn, then breaks
  // loose in Phase 3 as a burning hulk circling the flagship on a 60 x 64 px orbit (the `turn` silhouette shift's
  // rig backing): its aft catapults sweep from above the flagship row down to ~154 px, into the upper-mid arena.
  bodies: [
    {
      offsetXFx: 0, offsetYFx: 0, turnRateAng: 4, speedFx: 0,
      mode: 'orbit_root', orbitRxFx: 15_360, orbitRyFx: 16_384, orbitPeriodTicks: 360,
    },
  ],
  phases: [
    // Phase 1 (100%–65%): Bow-On Approach — the flagship steams bow-first, the glacis turrets and the citadel's
    // frontal bow guard shielding the magazine, bow guns firing straight down the line of advance. The aft
    // batteries and flight decks are still inside the hull (staged to Phases 2 and 3).
    {
      hpThresholdBps: 10_000,
      coreAttacks: [P1_BOW_CURTAIN, P1_BOW_TORPEDOES],
      activePartIds: ALL_PARTS,
      spawnEvents: [
        { atTick: 600, enemyId: 'enemy_carrier_ace', count: 2, spacingTicks: 40,
          xFracBps: 1_500, xStepBps: 7_000, entryOffsetFx: 2_560, hpScaleBps: 10_000,
          path: 'ace_loop', coopOnly: true },
      ],
    },
    // Phase 2 (65%–30%): 90° Starboard Broadside Turn — the whole hull pivots 256 (90°) in ~1.1 s, swinging the
    // bow glacis (and the citadel's bow guard) out to the port beam while the aft torpedo batteries arrive LIVE on
    // the starboard beam; all three arcs electrify, any surviving bow gun ports keep alternating through their
    // blast shutters and the T4 torpedo fan opens up from Threat 4.
    {
      hpThresholdBps: 6_500,
      motion: { kind: 'patrol_sine', amplitudeFx: 8_192, periodTicks: 448, turnAngle1024: 256, turnSpeedAng: 4 },
      coreAttacks: [P2_BROADSIDE_WAKE, P2_GUN_FAN, P2_SPIRAL, T4_BROADSIDE_TORPEDO_FAN],
      activePartIds: ALL_PARTS,
      tethers: [BROADSIDE_ARC_PORT, BROADSIDE_ARC_STARBOARD, BROADSIDE_ARC_AFT],
      partShutterCycle: GUN_PORT_SHUTTERS,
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
    // while the burning stern breaks loose and orbits the flagship; both flight-deck catapults arrive LIVE on the
    // stern and launch their escorts, the arcs sweep with it, the torpedo wakes keep braking and the citadel fires
    // the T5-tightened naval lance.
    {
      hpThresholdBps: 3_000,
      motion: { kind: 'patrol_sine', amplitudeFx: 10_240, periodTicks: 448, turnAngle1024: 768, turnSpeedAng: 6 },
      bodyDetach: [1],
      coreAttacks: [P3_PORT_WAKE, P3_SPIRAL, NAVAL_LANCE, T4_BROADSIDE_TORPEDO_FAN],
      activePartIds: ALL_PARTS,
      tethers: [BROADSIDE_ARC_PORT, BROADSIDE_ARC_STARBOARD, BROADSIDE_ARC_AFT],
      partShutterCycle: GUN_PORT_SHUTTERS,
      summons: [
        { ...BOMBER_WING, intervalTicks: 320, initialDelayTicks: 90, hpScaleBps: 11_000 },
        { ...GUNBOAT_ESCORT, intervalTicks: 360, initialDelayTicks: 120, hpScaleBps: 24_000 },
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
