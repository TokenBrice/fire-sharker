// Fire Sharker — System Modules (Refit v2 §5, D-067).
//
// 23 single-rank Modules in 5 categories (`active` / `focus` / `hull` / `warhead` / `tactical`), 6 Module Bays
// max (a pick with every bay full opens the inline SWAP), at most 1 Active (bound to `INPUT_BIT.ACTIVE`).
// Every module carries compile-time safety literals (`weaponDamageBps: 0`, never grants shield charges / lives,
// never bypasses the Capacitor floor, never erases standard bullets). Heavy Plating's +1 max charge installs empty.
// Ordinals are a persisted contract (`moduleMask` is serialized in checkpoints and hashed into replay state): a new
// Module appends at the end of `SYSTEM_MODULE_ORDER` and never renumbers an existing one.
// Stored per pilot as `PlayerState.modules` (`length ≤ 6`) + `PlayerState.moduleMask` (`u32`, `1 << ordinal`).
// Pure integer data — zero floats, zero `Math.*`, zero raw `/`.
import type { WeaponId } from './types';
import { WEAPON_PLANES } from './weaponPlanes';

export type SystemModuleId =
  | 'sys_active_afterburner'
  | 'sys_active_echo'
  | 'sys_active_stasis'
  | 'sys_active_hijack'
  | 'sys_focus_strafe_rails'
  | 'sys_focus_knife_edge'
  | 'sys_focus_tractor'
  | 'sys_hull_heavy_plating'
  | 'sys_hull_reactive_armor'
  | 'sys_hull_ram_prow'
  | 'sys_hull_graze_battery'
  | 'sys_hull_vector_thrusters'
  | 'sys_warhead_carpet_run'
  | 'sys_warhead_split_charges'
  | 'sys_warhead_demolition'
  | 'sys_tac_point_defense'
  | 'sys_tac_salvage_rig'
  | 'sys_tac_gold_rush'
  | 'sys_tac_sabot_core'
  | 'sys_focus_dive_planes'
  | 'sys_focus_flywheel'
  | 'sys_hull_breakaway'
  | 'sys_warhead_reserve_pump';

export type SystemModuleCategory = 'active' | 'focus' | 'hull' | 'warhead' | 'tactical';

/** Offer / UI order of the 5 categories. */
export const SYSTEM_MODULE_CATEGORIES: readonly SystemModuleCategory[] = ['active', 'focus', 'hull', 'warhead', 'tactical'];

export type SystemModuleEligibility = 'any' | 'requires_bomb_bay' | 'requires_shield_room';

/**
 * Behavior flags OR-ed into `PilotStatBlock.systemFlags` (one per Module mechanic; Heavy Plating and Vector
 * Thrusters are stat-only).
 */
export const SYS_FLAG = {
  AFTERBURNER_DASH: 1 << 0,
  PHANTOM_ECHO: 1 << 1,
  STASIS_FIELD: 1 << 2,
  HIJACK_TETHER: 1 << 3,
  STRAFE_RAILS: 1 << 4,
  KNIFE_EDGE: 1 << 5,
  TRACTOR_FOCUS: 1 << 6,
  REACTIVE_ARMOR: 1 << 7,
  RAM_PROW: 1 << 8,
  GRAZE_BATTERY: 1 << 9,
  CARPET_RUN: 1 << 10,
  SPLIT_CHARGES: 1 << 11,
  DEMOLITION: 1 << 12,
  POINT_DEFENSE_DRONE: 1 << 13,
  SALVAGE_RIG: 1 << 14,
  GOLD_RUSH: 1 << 15,
  SABOT_CORE: 1 << 16,
  DIVE_PLANES: 1 << 17,
  FLYWHEEL: 1 << 18,
  BREAKAWAY_MOUNTS: 1 << 19,
  RESERVE_PUMP: 1 << 20,
} as const;
export type SysFlag = (typeof SYS_FLAG)[keyof typeof SYS_FLAG];

/* ------------------------------------------------------------------ */
/* Safety caps (enforced by `derivePilotStats`)                         */
/* ------------------------------------------------------------------ */

export const MAX_SYSTEM_MODULES = 6;
/** At most one equipped Active (the ACTIVE button drives exactly one Module). */
export const MAX_ACTIVE_MODULES = 1;
export const MAX_CAPACITOR_BONUS_BPS = 5_000;
export const MIN_CAPACITOR_BONUS_BPS = -1_500;
export const MAX_MOVE_SPEED_FX = 864;
export const MAX_GRAZE_RADIUS_FX = 6_144;
export const MAX_TRACTOR_RADIUS_FX = 24_576;
export const MIN_SHATTER_LOCKOUT_TICKS = 120;
export const MIN_CHARGE_RECHARGE_TICKS_V4 = 2_400;
/** Hard ceiling on held shield charges (Bulwark native / Heavy Plating). */
export const MAX_SHIELD_CHARGES_V4 = 2;
/** Hard ceiling on held bombs (chassis bomb bays). */
export const MAX_BOMBS_V4 = 4;
/** Base shatter Capacitor lockout before modules (`CAPACITOR_LOCKOUT_TICKS`). */
export const BASE_SHATTER_LOCKOUT_TICKS = 180;
/** Base pickup collection radius (`PLAYER_PICKUP_R_FX`, 12 px). */
export const BASE_PICKUP_COLLECT_RADIUS_FX = 3_072;

/* ------------------------------------------------------------------ */
/* Flag-driven behavior tuning (declarative, consumed by the sim)      */
/* ------------------------------------------------------------------ */

export const SYSTEM_MODULE_PARAMS = {
  /** `AFTERBURNER_DASH` on `INPUT_BIT.ACTIVE`: 12t dash at 2.6× speed, 120t cooldown, 0 i-frames. */
  afterburnerDashTicks: 12,
  afterburnerDashSpeedBps: 26_000,
  afterburnerCooldownTicks: 120,
  /** `PHANTOM_ECHO` (tap): 180t hologram at the tap point that the weapon fires from; 480t cooldown from the tap. */
  echoTicks: 180,
  echoCooldownTicks: 480,
  /**
   * `STASIS_FIELD` (tap): 56 px bubble slowing enemy bullets to 40% for a fixed 180t (3.0 s) active window, then
   * 300t (5.0 s) recharge. Gauge 900 full: drains 5 per active tick and refills 3 per inactive tick, starts full
   * every sector, needs full gauge (900) to activate; grazes of bullets inside your bubble pay 2x (multiplies with
   * Knife-Edge).
   */
  stasisGaugeMax: 900,
  stasisGaugeStart: 900,
  stasisDrainPerTick: 5,
  stasisRefillPerTick: 3,
  stasisRadiusFx: 14_336,
  stasisScaleBps: 4_000,
  stasisGrazeMult: 2,
  /**
   * `HIJACK_TETHER` (tap): captures the nearest non-boss air craft (max HP <= 200, no supply / drop carriers or
   * mini-bosses) within 80 px as a kill; the wingman escorts 360t 24 px off your wing (2 x 600 SubHp shots every 20t,
   * non-boss only), then rams straight up for 8_000 SubHp (boss parts through the bomb cap). 420t cooldown from capture.
   */
  hijackRangeFx: 20_480,
  hijackMaxHpSub: 20_000,
  hijackEscortTicks: 360,
  hijackWingOffsetFx: 6_144,
  hijackFlySpeedFx: 2_048,
  hijackFirePeriodTicks: 20,
  hijackShotDamageSub: 600,
  hijackShotSpeedFx: 2_304,
  hijackRamDamageSub: 8_000,
  hijackRamSpeedFx: 3_072,
  hijackRamRadiusFx: 2_560,
  hijackCooldownTicks: 420,
  /** `CARPET_RUN`: 6 blasts of 28 px walk from the plane to the top of the screen, one every 8t (3 with Split Charges). */
  carpetBlasts: 6,
  carpetRadiusFx: 7_168,
  carpetIntervalTicks: 8,
  /** `SPLIT_CHARGES`: stock counts half-charges (x2 bay); a half blast covers 90 px, half boss damage, 45t i-frames. */
  splitBlastRadiusFx: 23_040,
  splitIframeTicks: 45,
  /** `SALVAGE_RIG`: the holder's kills pay 0 Capacitor; air and heavy ground kills drop a 1.5x shield cell. */
  salvageCellBps: 15_000,
  salvageHeavyGroundMinHpSub: 20_000,
  /** `KNIFE_EDGE`: focused graze ring 8 px; focused grazes pay 3× Capacitor, Score and bomb fragments. */
  knifeEdgeGrazeRadiusFx: 2_048,
  knifeEdgeGrazeMult: 3,
  /** `REACTIVE_ARMOR`: 72 px shatter blast — cuts ordnance, shoves non-boss air 24 px, 4_000 SubHp to non-boss enemies. */
  reactiveArmorRadiusFx: 18_432,
  reactiveArmorPushFx: 6_144,
  reactiveArmorDamageSub: 4_000,
  /** `RAM_PROW`: shielded ram vs non-boss air ≤ 20_000 SubHp max HP deals 20_000; heavier craft shoved 48 px. */
  ramProwDamageSub: 20_000,
  ramProwLightAirMaxHpSub: 20_000,
  ramProwPushFx: 12_288,
  /** `GRAZE_BATTERY`: graze credit ×3; co-op hand-off to an Alive, shieldless partner within 64 px. */
  grazeBatteryMult: 3,
  grazeBatteryPartnerRangeFx: 16_384,
  /** `DEMOLITION`: bombs deal 3× to boss turrets / hardpoints (shared bomb budget); a broken part refunds half a bomb. */
  demolitionHardpointMult: 3,
  /** `POINT_DEFENSE_DRONE`: ordnance-only interceptor dart (`isInterceptor: true`), 24t cadence, 96 px of either pilot. */
  pointDefenseCooldownTicks: 24,
  pointDefenseRangeFx: 24_576,
  /** `GOLD_RUSH`: medal chain cap ×2.5 → ×4.0; a miss resets it; top-third catches advance 2 steps. */
  goldRushChainMaxBps: 40_000,
  goldRushTopSteps: 2,
  /** `DIVE_PLANES`: pure vertical focused input uses 87.5% of derived move speed (capped at `MAX_MOVE_SPEED_FX`). */
  divePlanesSpeedBps: 8_750,
  /** `FLYWHEEL`: after ≥ 48 consecutive physical Focus ticks, releasing retains weapon Focus for 10t at free move speed. */
  flywheelQualifyTicks: 48,
  flywheelCoastTicks: 10,
  /** `BREAKAWAY_MOUNTS`: for 90t after a real shield shatter, +96 Fx move speed per empty shield socket (capped at 864 Fx). */
  breakawayDurationTicks: 90,
  breakawaySpeedPerEmptyFx: 96,
  /** `RESERVE_PUMP`: full-shield non-trickle overflow routes 50% at 0 bomb stock and 12.5% otherwise (sampled once/credit). */
  reservePumpEmptyBps: 5_000,
  reservePumpLoadedBps: 1_250,
} as const;

/* ------------------------------------------------------------------ */
/* Module definitions                                                  */
/* ------------------------------------------------------------------ */

export interface SystemModuleDef {
  readonly id: SystemModuleId;
  /** `0..22`; `moduleMask` bit index. */
  readonly ordinal: number;
  readonly category: SystemModuleCategory;
  readonly name: string;
  /** Concise player-facing effect summary. */
  readonly summary: string;
  readonly eligibility: SystemModuleEligibility;
  /** OR of `SYS_FLAG` bits. */
  readonly flags: number;
  readonly maxShieldChargesDelta: number;
  readonly shatterLockoutDeltaTicks: number;
  readonly moveSpeedBonusBps: number;
  /** Absolute magnet radius (single source; `0` = no magnet; Tractor Focus applies it only while focused). */
  readonly tractorRadiusFx: number;
  /* Compile-time safety literals. */
  readonly weaponDamageBps: 0;
  readonly grantsShieldCharge: false;
  readonly bypassesCapacitorFloor: false;
  readonly grantsExtraLife: false;
  readonly erasesStandardBullets: false;
}

type ModuleSeed = Partial<
  Omit<
    SystemModuleDef,
    'weaponDamageBps' | 'grantsShieldCharge' | 'bypassesCapacitorFloor' | 'grantsExtraLife' | 'erasesStandardBullets'
  >
> &
  Pick<SystemModuleDef, 'id' | 'ordinal' | 'category' | 'name' | 'summary' | 'eligibility'>;

function mod(seed: ModuleSeed): SystemModuleDef {
  return {
    flags: 0,
    maxShieldChargesDelta: 0,
    shatterLockoutDeltaTicks: 0,
    moveSpeedBonusBps: 0,
    tractorRadiusFx: 0,
    ...seed,
    weaponDamageBps: 0,
    grantsShieldCharge: false,
    bypassesCapacitorFloor: false,
    grantsExtraLife: false,
    erasesStandardBullets: false,
  };
}

/** Canonical ordinal order (`index === ordinal`). */
export const SYSTEM_MODULE_ORDER: readonly SystemModuleId[] = [
  'sys_active_afterburner',
  'sys_active_echo',
  'sys_active_stasis',
  'sys_active_hijack',
  'sys_focus_strafe_rails',
  'sys_focus_knife_edge',
  'sys_focus_tractor',
  'sys_hull_heavy_plating',
  'sys_hull_reactive_armor',
  'sys_hull_ram_prow',
  'sys_hull_graze_battery',
  'sys_warhead_carpet_run',
  'sys_warhead_split_charges',
  'sys_warhead_demolition',
  'sys_tac_point_defense',
  'sys_tac_salvage_rig',
  'sys_tac_gold_rush',
  'sys_hull_vector_thrusters',
  'sys_tac_sabot_core',
  'sys_focus_dive_planes',
  'sys_focus_flywheel',
  'sys_hull_breakaway',
  'sys_warhead_reserve_pump',
];

export const SYSTEM_MODULES: Readonly<Record<SystemModuleId, SystemModuleDef>> = {
  sys_active_afterburner: mod({
    id: 'sys_active_afterburner',
    ordinal: 0,
    category: 'active',
    name: 'Afterburner Thrusters',
    summary: 'ACTIVE: 12-tick afterburner dash (2 s cooldown, no i-frames).',
    eligibility: 'any',
    flags: SYS_FLAG.AFTERBURNER_DASH,
  }),
  sys_active_echo: mod({
    id: 'sys_active_echo',
    ordinal: 1,
    category: 'active',
    name: 'Phantom Echo',
    summary: 'ACTIVE: drop a 3 s hologram. Your weapon fires from it and aimed fire chases it (8 s cooldown).',
    eligibility: 'any',
    flags: SYS_FLAG.PHANTOM_ECHO,
  }),
  sys_active_stasis: mod({
    id: 'sys_active_stasis',
    ordinal: 2,
    category: 'active',
    name: 'Stasis Field',
    summary: 'ACTIVE: 3 s 56 px bubble slows enemy bullets to 40%; grazes inside pay 2× (5 s recharge).',
    eligibility: 'any',
    flags: SYS_FLAG.STASIS_FIELD,
  }),
  sys_active_hijack: mod({
    id: 'sys_active_hijack',
    ordinal: 3,
    category: 'active',
    name: 'Hijack Tether',
    summary: 'ACTIVE: capture a light craft within 80 px. It flies as your wingman for 6 s, then rams (7 s cooldown).',
    eligibility: 'any',
    flags: SYS_FLAG.HIJACK_TETHER,
  }),
  sys_focus_strafe_rails: mod({
    id: 'sys_focus_strafe_rails',
    ordinal: 4,
    category: 'focus',
    name: 'Strafe Rails',
    summary: 'While focused, your altitude locks and you strafe sideways at full speed.',
    eligibility: 'any',
    flags: SYS_FLAG.STRAFE_RAILS,
  }),
  sys_focus_knife_edge: mod({
    id: 'sys_focus_knife_edge',
    ordinal: 5,
    category: 'focus',
    name: 'Knife-Edge',
    summary: 'While focused, your graze ring shrinks to 8 px and each graze pays 3×.',
    eligibility: 'any',
    flags: SYS_FLAG.KNIFE_EDGE,
  }),
  sys_focus_tractor: mod({
    id: 'sys_focus_tractor',
    ordinal: 6,
    category: 'focus',
    name: 'Tractor Focus',
    summary: 'Focus pulls medals, P icons, bombs and shield cells within 96 px.',
    eligibility: 'any',
    flags: SYS_FLAG.TRACTOR_FOCUS,
    tractorRadiusFx: 24_576,
  }),
  sys_hull_heavy_plating: mod({
    id: 'sys_hull_heavy_plating',
    ordinal: 7,
    category: 'hull',
    name: 'Heavy Plating',
    summary: '+1 max shield charge (installs empty); -10% move speed.',
    eligibility: 'requires_shield_room',
    maxShieldChargesDelta: 1,
    moveSpeedBonusBps: -1_000,
  }),
  sys_hull_reactive_armor: mod({
    id: 'sys_hull_reactive_armor',
    ordinal: 8,
    category: 'hull',
    name: 'Reactive Armor',
    summary: 'A shatter blasts 72 px: cuts ordnance, shoves air and hits foes for 40. Shatter lockout 3 s → 2 s.',
    eligibility: 'any',
    flags: SYS_FLAG.REACTIVE_ARMOR,
    shatterLockoutDeltaTicks: -60,
  }),
  sys_hull_ram_prow: mod({
    id: 'sys_hull_ram_prow',
    ordinal: 9,
    category: 'hull',
    name: 'Ramming Prow',
    summary: 'While shielded, rams kill light air (≤ 200 HP) and shove heavier craft 48 px. Dashes ram their whole path.',
    eligibility: 'any',
    flags: SYS_FLAG.RAM_PROW,
  }),
  sys_hull_graze_battery: mod({
    id: 'sys_hull_graze_battery',
    ordinal: 10,
    category: 'hull',
    name: 'Graze Battery',
    summary: 'Your Capacitor fills only from grazes, at 3×. Co-op: grazes beside a shieldless partner charge theirs.',
    eligibility: 'any',
    flags: SYS_FLAG.GRAZE_BATTERY,
  }),
  sys_warhead_carpet_run: mod({
    id: 'sys_warhead_carpet_run',
    ordinal: 11,
    category: 'warhead',
    name: 'Carpet Run',
    summary: 'Your bomb walks 6 blasts from your plane to the top of the screen, erasing bullets in each.',
    eligibility: 'requires_bomb_bay',
    flags: SYS_FLAG.CARPET_RUN,
  }),
  sys_warhead_split_charges: mod({
    id: 'sys_warhead_split_charges',
    ordinal: 12,
    category: 'warhead',
    name: 'Split Charges',
    summary: 'Bombs come in half-charges: twice the stock, each a 90 px burst at half boss damage.',
    eligibility: 'requires_bomb_bay',
    flags: SYS_FLAG.SPLIT_CHARGES,
  }),
  sys_warhead_demolition: mod({
    id: 'sys_warhead_demolition',
    ordinal: 13,
    category: 'warhead',
    name: 'Demolition Charges',
    summary: 'Bombs deal 3× to boss turrets and hardpoints. Breaking one refunds half a bomb.',
    eligibility: 'requires_bomb_bay',
    flags: SYS_FLAG.DEMOLITION,
  }),
  sys_tac_point_defense: mod({
    id: 'sys_tac_point_defense',
    ordinal: 14,
    category: 'tactical',
    name: 'Point-Defense Drone',
    summary: 'Drone darts intercept enemy ordnance within 96 px of you or your partner, one every 0.4 s.',
    eligibility: 'any',
    flags: SYS_FLAG.POINT_DEFENSE_DRONE,
  }),
  sys_tac_salvage_rig: mod({
    id: 'sys_tac_salvage_rig',
    ordinal: 15,
    category: 'tactical',
    name: 'Salvage Rig',
    summary: 'Kills no longer charge your Capacitor. Air and heavy kills drop shield cells (1.5× charge) anyone can grab.',
    eligibility: 'any',
    flags: SYS_FLAG.SALVAGE_RIG,
  }),
  sys_tac_gold_rush: mod({
    id: 'sys_tac_gold_rush',
    ordinal: 16,
    category: 'tactical',
    name: 'Gold Rush',
    summary: 'Medal chain caps at ×4.0, but a miss resets it. Medals caught high up count twice.',
    eligibility: 'any',
    flags: SYS_FLAG.GOLD_RUSH,
  }),
  sys_hull_vector_thrusters: mod({
    id: 'sys_hull_vector_thrusters',
    ordinal: 17,
    category: 'hull',
    name: 'Vector Thrusters',
    summary: '+10% move speed (Focus stays exactly half).',
    eligibility: 'any',
    moveSpeedBonusBps: 1_000,
  }),
  sys_tac_sabot_core: mod({
    id: 'sys_tac_sabot_core',
    ordinal: 18,
    category: 'tactical',
    name: 'Sabot Core',
    summary: 'Primary shots gain +1 pierce against stage foes (boss parts still stop shots).',
    eligibility: 'any',
    flags: SYS_FLAG.SABOT_CORE,
  }),
  sys_focus_dive_planes: mod({
    id: 'sys_focus_dive_planes',
    ordinal: 19,
    category: 'focus',
    name: 'Dive Planes',
    summary: 'Pure vertical Focus moves at 87.5% speed. Diagonals stay half; Strafe Rails wins laterally.',
    eligibility: 'any',
    flags: SYS_FLAG.DIVE_PLANES,
  }),
  sys_focus_flywheel: mod({
    id: 'sys_focus_flywheel',
    ordinal: 20,
    category: 'focus',
    name: 'Flywheel',
    summary: 'Hold Focus 0.8 s, then release to keep focused fire for 10 ticks at full move speed.',
    eligibility: 'any',
    flags: SYS_FLAG.FLYWHEEL,
  }),
  sys_hull_breakaway: mod({
    id: 'sys_hull_breakaway',
    ordinal: 21,
    category: 'hull',
    name: 'Breakaway Mounts',
    summary: 'After a shield shatter, gain speed per empty shield slot for 1.5 s (capped at max speed).',
    eligibility: 'any',
    flags: SYS_FLAG.BREAKAWAY_MOUNTS,
  }),
  sys_warhead_reserve_pump: mod({
    id: 'sys_warhead_reserve_pump',
    ordinal: 22,
    category: 'warhead',
    name: 'Reserve Pump',
    summary: 'Full-shield overflow refills bombs at 50% when empty, or 12.5% while holding any bomb.',
    eligibility: 'requires_bomb_bay',
    flags: SYS_FLAG.RESERVE_PUMP,
  }),
};

export function getSystemModule(modId: SystemModuleId): SystemModuleDef {
  return SYSTEM_MODULES[modId];
}

/** `1 << ordinal` (`u32` module mask bit). */
export function moduleMaskBit(modId: SystemModuleId): number {
  return 1 << SYSTEM_MODULES[modId].ordinal;
}

export function isActiveModule(modId: SystemModuleId): boolean {
  return SYSTEM_MODULES[modId].category === 'active';
}

/** Chassis eligibility: Wasp hides the 4 Warheads; Bulwark hides Heavy Plating. */
export function isModuleEligibleForPlane(modId: SystemModuleId, weaponId: WeaponId): boolean {
  const plane = WEAPON_PLANES[weaponId];
  switch (SYSTEM_MODULES[modId].eligibility) {
    case 'requires_bomb_bay':
      return plane.maxBombs > 0;
    case 'requires_shield_room':
      return plane.maxShieldCharges < MAX_SHIELD_CHARGES_V4;
    default:
      return true;
  }
}

/** Ordered module list → `u32` mask. */
export function moduleMaskOf(modules: readonly SystemModuleId[]): number {
  let mask = 0;
  for (const id of modules) mask |= moduleMaskBit(id);
  return mask >>> 0;
}
