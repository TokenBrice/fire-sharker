// Fire Sharker — Core Sector 1 boss table (per-sector split of the Core V2 barrel; one file per sector).
// Split verbatim from `src/content/bosses/coreS1toS6.ts` (Core V2 Wave 0, D-079/D-080) so no two lanes ever share a file.
// Wave 3 (D-079 / D-080 / D-084): rebuilt as the S-1 IRON COLOSSUS, a 2-body siege engine on Boss Rig v2 —
// an armoured plow tractor (body 0) with two asymmetric shot-blocking plows that thrust forward on short rails,
// towing a peeking ammo tender (body 1). The tender's hopper and fuel drum are STAGED to Phase 2 (`activeFromPhase: 1`,
// Wave 3F): Phase 1 is the dual asymmetric plow siege, and crossing 60% HP uncouples the tender (`bodyDetach: [1]`)
// with both tender parts deploying LIVE on a wide 64 px orbit past the plows.
// Phase 2 sweeps the tender around the tractor while its supply tether (core -> drum) lashes down toward the pilot's
// lane and the tractor charges in telegraphed lanes; Phase 3 is the deeper legacy charge kit.
// Every legacy pin is preserved: the five part ids, their mount offsets (render sockets), the 420_000 + 4 x 65_000
// HP pool, bomb cap, Score, thermal flak and the three add waves.
// Pure declarative integer content: ZERO `Math.*`, ZERO float literals, ZERO raw division operators.
import {
  BOSS_CORE_ARMOR_MULT_BPS,
  COOP_BOSS_HP_SCALE_BPS,
  ENEMY_BULLET_MED_FX,
  ENEMY_BULLET_SLOW_FX,
  SECTOR1_BOSS_TIMEOUT_TICKS,
} from '../../sim/constants';
import type { BossDef, BossPartDef, BossPartId, EnemyAttackDef } from '../types';

/* ------------------------------------------------------------------ */
/* Part ids (locked: `BossPartId`, the core-s1-boss render rig & dossier) */
/* ------------------------------------------------------------------ */

const CORE_ID: BossPartId = 'boss_s1_colossus_core';
const PLOW_FL_ID: BossPartId = 'boss_s1_colossus_turret_fl';
const PLOW_FR_ID: BossPartId = 'boss_s1_colossus_turret_fr';
const HOPPER_RL_ID: BossPartId = 'boss_s1_colossus_turret_rl';
const DRUM_RR_ID: BossPartId = 'boss_s1_colossus_turret_rr';

/** HP pool (`v07TtkEnvelope` / `bossDismantle` pin S1 at 6_800 HP solo raw with a 3.5 % bomb cap). */
const CORE_HP_SUB = 420_000; // 4_200 HP armoured boiler core
const PART_HP_SUB = 65_000; // 650 HP per plow / tender part (never a bullet sponge)

/**
 * Plow thrust rails (root-relative `track_path`, Q24.8 px): each plow rides a short vertical rail in front of the
 * hull and ping-pongs along it, so the blade advances toward the pilot and retracts in a slow, readable rhythm.
 * The right plow starts at the far end of its rail, so the two blades always move in counter-phase.
 */
const PLOW_RAIL_SPEED_FX = 112; // 0.44 px per tick (26 px in ~59 t)
const PLOW_FL_RAIL: readonly { readonly xFx: number; readonly yFx: number }[] = [
  { xFx: -6_656, yFx: 4_096 }, // (-26, 16) px: heavy left ram, mounted furthest forward
  { xFx: -6_656, yFx: 10_752 }, // (-26, 42) px
];
const PLOW_FR_RAIL: readonly { readonly xFx: number; readonly yFx: number }[] = [
  { xFx: 7_168, yFx: 2_560 }, // (28, 10) px: staggered right shield plow
  { xFx: 7_168, yFx: 8_704 }, // (28, 34) px
];
const PLOW_FR_RAIL_LEN_FX = 6_144; // 24 px: starting arc length = far end, so the right plow retracts first

/**
 * Peeking ammo tender (Phase 2+): each tender part orbits the tender body on a flat ellipse, swinging out to 48 px
 * past the plows' flank (snipe window) and tucking back behind the core. The hopper starts on the left, the drum on
 * the right, half a period apart. The tender body itself rides a 56 x 64 px orbit around the root once uncoupled
 * (`bodies[0]`), so the drum sweeps from above the boiler row down toward the pilot's lane; the close-range pilot
 * bots hold at least 45 px below the boss row (`boss.y + 53 px` floor), clear of the 32 px thermal ring.
 */
const TENDER_PEEK_RX_FX = 12_288; // 48 px
const TENDER_PEEK_RY_FX = 512; // 2 px
const TENDER_PEEK_PERIOD_TICKS = 600; // 10 s per swing (slow enough to lead at standoff)

/** D-084 T5: zone telegraphs tighten to 60 % from Threat 5 (the sim floors them at 24 t). */
const T5_ZONE_TELEGRAPH = { bps: 6_000 } as const;
/** D-084 T5: the supply tether telegraph shortens by 18 t from Threat 5 (the sim floors it at 24 t). */
const T5_TETHER_TIGHTEN = { deltaTicks: 18 } as const;

/* ------------------------------------------------------------------ */
/* Attacks                                                             */
/* ------------------------------------------------------------------ */

/** Left plow exhaust flak: an aimed 2-shot diamond pair on a longer clock (Wave 3F: 210t -> 240t). */
const PLOW_FL_FAN: EnemyAttackDef = {
  pattern: 'aimed', cooldownTicks: 240, firstShotDelayTicks: 140, rangeFx: 92_160,
  bulletShape: 'diamond', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_MED_FX,
  bulletCount: 2, spreadAng: 44, bulletRadiusFx: 448, grazeEligible: true,
};

/** Right plow flak mortar: a 64 t telegraphed landing ring under the pilot (8-orb burst on impact). */
const PLOW_FR_MORTAR: EnemyAttackDef = {
  pattern: 'curtain', cooldownTicks: 330, firstShotDelayTicks: 200, rangeFx: 92_160,
  bulletShape: 'orb', bulletDamageSub: 100, bulletSpeedFx: 0,
  bulletCount: 1, spreadAng: 0, bulletRadiusFx: 640, grazeEligible: false,
  zoneKind: 'mortar_zone', zoneShape: 'circle', zoneRadiusFx: 3_584,
  zoneTelegraphTicks: 64, zoneDurationTicks: 12,
};

/** Ammo hopper feed: a single slow, destructible heavy rocket lobbed at the nearest pilot. */
const HOPPER_ROCKET: EnemyAttackDef = {
  pattern: 'aimed', cooldownTicks: 330, firstShotDelayTicks: 120, rangeFx: 92_160,
  bulletShape: 'orb', bulletDamageSub: 150, bulletSpeedFx: ENEMY_BULLET_SLOW_FX,
  bulletCount: 1, spreadAng: 0, bulletRadiusFx: 512, grazeEligible: true,
  ordnanceKind: 'heavy_rocket',
};

/** D-084 T3: ember-flak burst fired where a plow or tender part breaks (never below Threat 3). */
const EMBER_FLAK_BURST: EnemyAttackDef = {
  pattern: 'radial', cooldownTicks: 0, firstShotDelayTicks: 0, rangeFx: 92_160,
  bulletShape: 'orb', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_MED_FX,
  bulletCount: 8, spreadAng: 1_024, bulletRadiusFx: 448, grazeEligible: true,
};

/** Phase 1 boiler curtain: a slow 4-orb fan poured straight down (Wave 3F: 5 orbs / 195t -> 4 orbs / 240t). */
const CORE_CURTAIN_SLOW: EnemyAttackDef = {
  pattern: 'curtain', cooldownTicks: 240, firstShotDelayTicks: 150, rangeFx: 92_160,
  bulletShape: 'orb', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_SLOW_FX,
  bulletCount: 4, spreadAng: 224, bulletRadiusFx: 640, grazeEligible: true,
};

/** Phase 2+ hull mortar: telegraphed landing ring under the pilot, tightening from Threat 5. */
function hullMortar(cooldownTicks: number, firstShotDelayTicks: number): EnemyAttackDef {
  return {
    pattern: 'curtain', cooldownTicks, firstShotDelayTicks, rangeFx: 92_160,
    bulletShape: 'orb', bulletDamageSub: 100, bulletSpeedFx: 0,
    bulletCount: 1, spreadAng: 0, bulletRadiusFx: 640, grazeEligible: false,
    zoneKind: 'mortar_zone', zoneShape: 'circle', zoneRadiusFx: 3_584,
    zoneTelegraphTicks: 64, zoneDurationTicks: 12,
    threatTelegraph: T5_ZONE_TELEGRAPH,
  };
}

/** Phase 2 aimed boiler vent: a 3-shot diamond fan on a longer clock (Wave 3F: 180t -> 220t). */
const CORE_VENT_FAN: EnemyAttackDef = {
  pattern: 'aimed', cooldownTicks: 220, firstShotDelayTicks: 110, rangeFx: 92_160,
  bulletShape: 'diamond', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_MED_FX,
  bulletCount: 3, spreadAng: 64, bulletRadiusFx: 448, grazeEligible: true,
};

/** D-084 T4: twin mortar salvo (two landing rings astride the pilot), never fires below Threat 4. */
const T4_TWIN_MORTAR_SALVO: EnemyAttackDef = {
  pattern: 'curtain', cooldownTicks: 320, firstShotDelayTicks: 150, rangeFx: 92_160,
  bulletShape: 'orb', bulletDamageSub: 100, bulletSpeedFx: 0,
  bulletCount: 2, spreadAng: 0, bulletRadiusFx: 640, grazeEligible: false,
  zoneKind: 'mortar_zone', zoneShape: 'circle', zoneRadiusFx: 4_608,
  zoneTelegraphTicks: 60, zoneDurationTicks: 12,
  minThreatRank: 4,
};

/** Phase 3 boiler spiral: a slow rotating 4-arm ember spiral. */
const CORE_SPIRAL: EnemyAttackDef = {
  pattern: 'spiral', cooldownTicks: 110, firstShotDelayTicks: 90, rangeFx: 92_160,
  bulletShape: 'orb', bulletDamageSub: 100, bulletSpeedFx: ENEMY_BULLET_SLOW_FX,
  bulletCount: 4, spreadAng: 256, bulletRadiusFx: 640, grazeEligible: true,
  spiralAngPerTick: 9, spiralDir: 1,
};

/* ------------------------------------------------------------------ */
/* Parts                                                               */
/* ------------------------------------------------------------------ */

const CORE: BossPartDef = {
  id: CORE_ID,
  role: 'core',
  armorGroup: 0,
  maxHpSub: CORE_HP_SUB,
  armorBps: 0,
  hitboxRadiusFx: 5_120,
  offsetXFx: 0,
  offsetYFx: 0,
  contactDamageSub: 300,
  scoreReward: 185,
  capacitorValue: 60_000,
  attacks: [],
};

/** Heavy left ram plow: shot-blocking, furthest forward, guards the core's armour group. */
const PLOW_FL: BossPartDef = {
  id: PLOW_FL_ID,
  role: 'turret',
  armorGroup: 0,
  maxHpSub: PART_HP_SUB,
  armorBps: 0,
  hitboxRadiusFx: 3_328, // 13 px blade
  offsetXFx: -6_144,
  offsetYFx: 3_584,
  contactDamageSub: 200,
  scoreReward: 4,
  capacitorValue: 30_000,
  attacks: [PLOW_FL_FAN],
  blocksShots: true,
  pose: {
    kind: 'track_path', offsetXFx: 0, offsetYFx: 0,
    points: PLOW_FL_RAIL, speedFx: PLOW_RAIL_SPEED_FX, trackOffsetFx: 0, oscillate: true,
  },
  onBreakRevenge: { minThreatRank: 3, attack: EMBER_FLAK_BURST },
};

/** Staggered right shield plow with the flak mortar: counter-phase thrust, also shot-blocking. */
const PLOW_FR: BossPartDef = {
  id: PLOW_FR_ID,
  role: 'turret',
  armorGroup: 0,
  maxHpSub: PART_HP_SUB,
  armorBps: 0,
  hitboxRadiusFx: 3_328, // 13 px blade
  offsetXFx: 5_888,
  offsetYFx: 3_584,
  contactDamageSub: 200,
  scoreReward: 4,
  capacitorValue: 30_000,
  attacks: [PLOW_FR_MORTAR],
  blocksShots: true,
  pose: {
    kind: 'track_path', offsetXFx: 0, offsetYFx: 0,
    points: PLOW_FR_RAIL, speedFx: PLOW_RAIL_SPEED_FX, trackOffsetFx: PLOW_FR_RAIL_LEN_FX, oscillate: true,
  },
  onBreakRevenge: { minThreatRank: 3, attack: EMBER_FLAK_BURST },
};

/**
 * Left ammo hopper (tender body 1): swings out past the left plow while feeding heavy rockets to the core.
 * Staged to Phase 2 (`activeFromPhase: 1`): it spawns LIVE the moment the tender uncouples (`bodyDetach: [1]`), so
 * the rear ammo tender never dies in Phase 1 and guards the boiler's armorGroup 0 for the whole uncoupled sweep.
 */
const HOPPER_RL: BossPartDef = {
  id: HOPPER_RL_ID,
  role: 'turret',
  armorGroup: 0,
  activeFromPhase: 1,
  maxHpSub: PART_HP_SUB,
  armorBps: 0,
  hitboxRadiusFx: 3_072,
  offsetXFx: -6_144,
  offsetYFx: -4_096,
  contactDamageSub: 200,
  scoreReward: 4,
  capacitorValue: 30_000,
  attacks: [HOPPER_ROCKET],
  bodyIndex: 1,
  pose: {
    kind: 'orbit', offsetXFx: 0, offsetYFx: 0,
    rxFx: TENDER_PEEK_RX_FX, ryFx: TENDER_PEEK_RY_FX, startAng: 512, periodTicks: TENDER_PEEK_PERIOD_TICKS, dir: 1,
  },
  onBreakRevenge: { minThreatRank: 3, attack: EMBER_FLAK_BURST },
};

/** Right tow-coupler / fuel drum (tender body 1): the supply tether's far end; breaking it snaps the cable. */
const DRUM_RR: BossPartDef = {
  id: DRUM_RR_ID,
  role: 'turret',
  armorGroup: 0,
  activeFromPhase: 1,
  maxHpSub: PART_HP_SUB,
  armorBps: 0,
  hitboxRadiusFx: 3_072,
  offsetXFx: 5_888,
  offsetYFx: -4_096,
  contactDamageSub: 200,
  scoreReward: 4,
  capacitorValue: 30_000,
  attacks: [],
  bodyIndex: 1,
  pose: {
    kind: 'orbit', offsetXFx: 0, offsetYFx: 0,
    rxFx: TENDER_PEEK_RX_FX, ryFx: TENDER_PEEK_RY_FX, startAng: 0, periodTicks: TENDER_PEEK_PERIOD_TICKS, dir: 1,
  },
  onBreakRevenge: { minThreatRank: 3, attack: EMBER_FLAK_BURST },
};

const ALL_HARDPOINT_IDS: readonly BossPartId[] = [PLOW_FL_ID, PLOW_FR_ID, HOPPER_RL_ID, DRUM_RR_ID];

/** Co-op only flank escort pair (unpaid), shared by the opening and the final phase. */
const COOP_ESCORTS = {
  atTick: 600, enemyId: 'enemy_flank_interceptor', count: 2, spacingTicks: 40,
  xFracBps: 1_000, xStepBps: 8_000, entryOffsetFx: 2_560, hpScaleBps: 10_000,
  path: 'straight', coopOnly: true,
} as const;

/* ------------------------------------------------------------------ */
/* Sector 1 Boss: S-1 Iron Colossus (6,800 HP, Plow Tractor & Ammo Tender) */
/* ------------------------------------------------------------------ */

export const BOSS_S1_COLOSSUS: BossDef = {
  id: 'boss_s1_colossus',
  layer: 'ground',
  maxHpSub: CORE_HP_SUB,
  coopHpScaleBps: COOP_BOSS_HP_SCALE_BPS,
  coreArmorMultBps: BOSS_CORE_ARMOR_MULT_BPS,
  timeoutTicks: SECTOR1_BOSS_TIMEOUT_TICKS,
  bombDamageCapSub: 23_800,
  extendOnDefeat: false,
  // Phase 1: the tractor grinds across a short patrol while its plows thrust and the tender peeks.
  motion: { kind: 'patrol_sine', amplitudeFx: 5_120, periodTicks: 560 },
  phaseTrigger: 'core_hp',
  entrySpeedFx: 384,
  hoverYFx: 23_040,
  contactDamageSub: 300,
  parts: [PLOW_FL, PLOW_FR, HOPPER_RL, DRUM_RR, CORE],
  // Ammo tender (body 1): coupled 4 px behind the core line through Phase 1 (its hopper and drum are staged to
  // Phase 2), then Phase 2 uncouples it onto an independent 56 x 64 px sweep around the root (facing its direction
  // of travel). The 64 px vertical reach drops the fuel drum to ~190 px below the boss row at the Phase 3 lunge, so
  // the core -> drum supply tether lashes down toward the pilot's lane instead of hugging the boss row (24..196 px y).
  bodies: [
    { offsetXFx: 0, offsetYFx: -1_024, turnRateAng: 4, speedFx: 160, mode: 'orbit_root',
      orbitRxFx: 14_336, orbitRyFx: 16_384, orbitPeriodTicks: 600, orbitStartAng: 768 },
  ],
  phases: [
    {
      hpThresholdBps: 10_000,
      coreAttacks: [CORE_CURTAIN_SLOW],
      activePartIds: ALL_HARDPOINT_IDS,
      // No supply tether yet: the fuel drum is still coupled inside the tender and only deploys in Phase 2.
      spawnEvents: [COOP_ESCORTS],
    },
    {
      hpThresholdBps: 6_000,
      // Uncoupled: the tender sweeps around the tractor while it charges a clean lane (1.1 s exhaust telegraph).
      bodyDetach: [1],
      motion: {
        kind: 'charge_lunge',
        lungeYFx: 30_720, // +30 px forward surge
        chargeSpeedFx: 256,
        retreatSpeedFx: 192,
        warningTicks: 66,
        dwellTicks: 48,
        cycleTicks: 420,
        amplitudeFx: 5_120,
        periodTicks: 560,
      },
      coreAttacks: [hullMortar(300, 90), CORE_VENT_FAN, T4_TWIN_MORTAR_SALVO],
      activePartIds: ALL_HARDPOINT_IDS,
      tetherAttack: {
        partAId: CORE_ID, partBId: DRUM_RR_ID, damageSub: 150, widthFx: 1_024,
        telegraphTicks: 60, durationTicks: 45, cooldownTicks: 320, threatTelegraph: T5_TETHER_TIGHTEN,
      },
      spawnEvents: [
        // Single escort corvette on right flank, well clear of the left-flank recovery blimp.
        { atTick: 0, enemyId: 'enemy_missile_corvette', count: 1, spacingTicks: 0,
          xFracBps: 7_500, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000,
          path: 'hover_then_leave' },
        // Phase-2 recovery Red Blimp spawns on phase entry on the left flank so fast clears never skip it.
        { atTick: 0, enemyId: 'enemy_red_blimp', count: 1, spacingTicks: 0,
          xFracBps: 2_200, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000,
          path: 'hover_then_leave', guaranteedDrop: 'power' },
        { atTick: 320, enemyId: 'enemy_boss_drone', count: 2, spacingTicks: 24,
          xFracBps: 3_000, xStepBps: 4_000, entryOffsetFx: 2_560, hpScaleBps: 10_000,
          path: 'straight' },
      ],
    },
    {
      hpThresholdBps: 3_000,
      // Final charge kit: deeper lunges (+40 px) on a shorter cycle, still telegraphed for 1.1 s.
      motion: {
        kind: 'charge_lunge',
        lungeYFx: 33_280, // 130 px (readable forward surge leaving 230 px of dodge room)
        chargeSpeedFx: 256,
        retreatSpeedFx: 208,
        warningTicks: 66,
        dwellTicks: 48,
        cycleTicks: 330,
        amplitudeFx: 12_288,
        periodTicks: 416,
      },
      coreAttacks: [hullMortar(200, 60), CORE_SPIRAL, T4_TWIN_MORTAR_SALVO],
      activePartIds: ALL_HARDPOINT_IDS,
      tetherAttack: {
        partAId: CORE_ID, partBId: DRUM_RR_ID, damageSub: 150, widthFx: 1_024,
        telegraphTicks: 48, durationTicks: 54, cooldownTicks: 260, threatTelegraph: T5_TETHER_TIGHTEN,
      },
      spawnEvents: [
        { atTick: 260, enemyId: 'enemy_boss_drone', count: 2, spacingTicks: 24,
          xFracBps: 3_200, xStepBps: 3_600, entryOffsetFx: 2_560, hpScaleBps: 10_000,
          path: 'straight' },
        { ...COOP_ESCORTS, atTick: 480 },
      ],
    },
  ],
  pointBlankHazard: {
    triggerRadiusFx: 8_192,
    warningRadiusFx: 8_192,
    burnRadiusFx: 5_120,
    warningTicks: 54,
    burnTicks: 28,
    orbCount: 6,
    orbDamageSub: 100,
    orbSpeedFx: 460,
    cooldownTicks: 150,
    grazeEligible: false,
  },
  scoreReward: 185,
  timeoutScoreReward: 92,
  fullDismantleBonusScore: 15,
  phaseAddScoreCap: 6,
  antiSlop: {
    signature: 'dual_body_plow_and_peeking_tender',
    silhouetteShifts: ['detach'],
    consequences: {
      [PLOW_FL_ID]: ['shot_block', 'guard'],
      [PLOW_FR_ID]: ['shot_block', 'guard'],
      [HOPPER_RL_ID]: ['ammo_tender', 'orbiter'],
      [DRUM_RR_ID]: ['tether', 'orbiter'],
    },
    origins: ['hull_center', 'part', 'body', 'tether', 'arena_hazard'],
  },
};
