// Fire Sharker v0.7 — System Modules (IMPLEMENTATION_PLAN_V0.7 §2.3).
//
// 18 single-rank survival/utility modules (`sys_*`, 5 categories), 8 Module Bays max (9th+ triggers an
// inline SWAP). Every module carries compile-time safety literals (`weaponDamageBps: 0`, never grants
// shield charges / lives, never bypasses the Capacitor floor, never erases standard bullets).
// Stored per pilot as `PlayerState.modules` (`length ≤ 8`) + `PlayerState.moduleMask` (`u32`, `1 << ordinal`).
// Pure integer data — zero floats, zero `Math.*`, zero raw `/`.
import type { WeaponId } from './types';
import { WEAPON_PLANES } from './weaponPlanes';

export type SystemModuleId =
  | 'sys_aegis_cell'
  | 'sys_aegis_fast_lockout'
  | 'sys_aegis_shield_ram'
  | 'sys_aegis_quick_mint'
  | 'sys_thruster_afterburner'
  | 'sys_thruster_overdrive'
  | 'sys_thruster_stabilizers'
  | 'sys_ord_bay_expansion'
  | 'sys_ord_napalm_barrage'
  | 'sys_ord_shrapnel_burst'
  | 'sys_ord_score_emp'
  | 'sys_cap_graze_radar'
  | 'sys_cap_graze_siphon'
  | 'sys_cap_kill_surge'
  | 'sys_cap_emergency_bulwark'
  | 'sys_util_medal_tractor'
  | 'sys_util_point_defense'
  | 'sys_util_ace_telemetry';

export type SystemModuleCategory = 'aegis' | 'thrusters' | 'ordnance' | 'cap_graze' | 'utility';

export type SystemModuleEligibility = 'any' | 'requires_bomb_bay' | 'requires_shield_room';

/** Behavior flags OR-ed into `PilotStatBlock.systemFlags`. */
export const SYS_FLAG = {
  SHATTER_CLEARS_ORDNANCE: 1 << 0,
  SHIELDED_RAM_BOOST: 1 << 1,
  AFTERBURNER_DASH: 1 << 2,
  CRYO_RESIST: 1 << 3,
  BOMB_NAPALM_BARRAGE: 1 << 4,
  BOMB_SHRAPNEL: 1 << 5,
  BOMB_SCORE_EMP: 1 << 6,
  KILL_CHAIN_GRACE: 1 << 7,
  EMERGENCY_BULWARK: 1 << 8,
  POINT_DEFENSE_DRONE: 1 << 9,
  DISMANTLE_SCORE_BONUS: 1 << 10,
} as const;
export type SysFlag = (typeof SYS_FLAG)[keyof typeof SYS_FLAG];

/* ------------------------------------------------------------------ */
/* Safety caps (enforced by `derivePilotStats`)                         */
/* ------------------------------------------------------------------ */

export const MAX_SYSTEM_MODULES = 8;
export const MAX_CAPACITOR_BONUS_BPS = 5_000;
export const MIN_CAPACITOR_BONUS_BPS = -1_500;
export const MAX_MOVE_SPEED_FX = 864;
export const MAX_GRAZE_RADIUS_FX = 6_144;
export const MAX_TRACTOR_RADIUS_FX = 16_384;
export const MIN_SHATTER_LOCKOUT_TICKS = 120;
export const MIN_CHARGE_RECHARGE_TICKS_V4 = 2_400;
/** v0.9 g1: 1_920 → 1_680 (the floor only ever bounds Cryo-Cooled Cells, which moved 32 s → 28 s). */
export const MIN_CHARGE_RECHARGE_FLOOR_V4 = 1_680;
/** Hard ceiling on held shield charges (Bulwark native / Aegis Cell). */
export const MAX_SHIELD_CHARGES_V4 = 2;
/** Hard ceiling on held bombs (Fire Shark + Ordnance Rack). */
export const MAX_BOMBS_V4 = 4;
/** Base shatter Capacitor lockout before modules (`CAPACITOR_LOCKOUT_TICKS`). */
export const BASE_SHATTER_LOCKOUT_TICKS = 180;
/** Base pickup collection radius before modules (`PLAYER_PICKUP_R_FX`, 12 px). */
export const BASE_PICKUP_COLLECT_RADIUS_FX = 3_072;

/* ------------------------------------------------------------------ */
/* Flag-driven behavior tuning (declarative, consumed by the sim)      */
/* ------------------------------------------------------------------ */

export const SYSTEM_MODULE_PARAMS = {
  /** `SHIELDED_RAM_BOOST`: shielded ram damage + push against light air (`≤ 12_000` SubHp). v0.9 g1: 9_000 → 12_000 (one-hit kill), 40 → 48 px. */
  shieldRamDamageSub: 12_000,
  shieldRamPushFx: 12_288,
  shieldRamLightAirMaxHpSub: 12_000,
  /** `AFTERBURNER_DASH` on `INPUT_BIT.ACTIVE`: 12t dash at 2.6× speed, 120t cooldown, 0 i-frames (v0.9 g1: was 10t / 180t). */
  afterburnerDashTicks: 12,
  afterburnerDashSpeedBps: 26_000,
  afterburnerCooldownTicks: 120,
  /** `CRYO_RESIST`: chill 90 → 31 ticks and S5 wind force ×0.35 (v0.9 g1: was ×0.5 / ×0.5). */
  cryoChillScaleBps: 3_500,
  cryoWindScaleBps: 3_500,
  /** `BOMB_NAPALM_BARRAGE`: 4 ground pools, 24 px, 6_000 SubHp/s, 240 ticks, 0 boss-part damage (v0.9 g1: was 4_000 / 180). */
  napalmPoolCount: 4,
  napalmPoolRadiusFx: 6_144,
  napalmPoolDpsSub: 6_000,
  napalmPoolTicks: 240,
  /** `BOMB_SHRAPNEL`: 16 radial non-boss shards at 40% bomb damage, 0 boss-part damage (v0.9 g1: was 12 × 25%). */
  shrapnelShardCount: 16,
  shrapnelDamageBps: 4_000,
  /** `BOMB_SCORE_EMP`: +250 Score per erased bullet/ordnance (cap 50), 0 Capacitor during bomb i-frames (v0.9 g1: was +150). */
  scoreEmpPerBullet: 250,
  scoreEmpMaxBullets: 50,
  /** `KILL_CHAIN_GRACE`: medal-miss grace window (v0.9 g1: 180 → 240 ticks). */
  killChainGraceTicks: 240,
  /** `POINT_DEFENSE_DRONE`: ordnance-only interceptor dart (`isInterceptor: true`). v0.9 g1: 36 → 24 t, 80 → 96 px. */
  pointDefenseCooldownTicks: 24,
  pointDefenseRangeFx: 24_576,
  /** `DISMANTLE_SCORE_BONUS`: +75% hardpoint Score (v0.9 g1: was +50%). */
  dismantleScoreBonusBps: 7_500,
} as const;

/* ------------------------------------------------------------------ */
/* Module definitions                                                  */
/* ------------------------------------------------------------------ */

export interface SystemModuleDef {
  readonly id: SystemModuleId;
  /** `0..17`; `moduleMask` bit index. */
  readonly ordinal: number;
  readonly category: SystemModuleCategory;
  readonly name: string;
  /** Concise player-facing effect summary. */
  readonly summary: string;
  readonly eligibility: SystemModuleEligibility;
  /** OR of `SYS_FLAG` bits. */
  readonly flags: number;
  readonly maxShieldChargesDelta: number;
  readonly capacitorRateBonusBps: number;
  readonly shatterLockoutDeltaTicks: number;
  readonly minRechargeTicksDelta: number;
  readonly moveSpeedBonusBps: number;
  readonly maxBombsDelta: number;
  readonly bombFragRateBonusBps: number;
  readonly grazeRadiusBonusFx: number;
  readonly grazeCapBonusBps: number;
  readonly killCapBonusBps: number;
  /** Capacitor bonus applied only while `lives <= 1`. */
  readonly emergencyCapBonusBps: number;
  /** Absolute magnet radius (single source; `0` = no magnet). */
  readonly tractorRadiusFx: number;
  readonly pickupCollectBonusFx: number;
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
    capacitorRateBonusBps: 0,
    shatterLockoutDeltaTicks: 0,
    minRechargeTicksDelta: 0,
    moveSpeedBonusBps: 0,
    maxBombsDelta: 0,
    bombFragRateBonusBps: 0,
    grazeRadiusBonusFx: 0,
    grazeCapBonusBps: 0,
    killCapBonusBps: 0,
    emergencyCapBonusBps: 0,
    tractorRadiusFx: 0,
    pickupCollectBonusFx: 0,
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
  'sys_aegis_cell',
  'sys_aegis_fast_lockout',
  'sys_aegis_shield_ram',
  'sys_aegis_quick_mint',
  'sys_thruster_afterburner',
  'sys_thruster_overdrive',
  'sys_thruster_stabilizers',
  'sys_ord_bay_expansion',
  'sys_ord_napalm_barrage',
  'sys_ord_shrapnel_burst',
  'sys_ord_score_emp',
  'sys_cap_graze_radar',
  'sys_cap_graze_siphon',
  'sys_cap_kill_surge',
  'sys_cap_emergency_bulwark',
  'sys_util_medal_tractor',
  'sys_util_point_defense',
  'sys_util_ace_telemetry',
];

export const SYSTEM_MODULES: Readonly<Record<SystemModuleId, SystemModuleDef>> = {
  sys_aegis_cell: mod({
    id: 'sys_aegis_cell',
    ordinal: 0,
    category: 'aegis',
    name: 'Aegis Cell',
    summary: '+1 max shield charge (installs empty); -15% Capacitor gain rate.',
    eligibility: 'requires_shield_room',
    maxShieldChargesDelta: 1,
    capacitorRateBonusBps: -1_500,
  }),
  sys_aegis_fast_lockout: mod({
    id: 'sys_aegis_fast_lockout',
    ordinal: 1,
    category: 'aegis',
    name: 'Reinforced Capacitor',
    summary: 'Shatter lockout 180 → 120 ticks; shatters also clear enemy ordnance.',
    eligibility: 'any',
    flags: SYS_FLAG.SHATTER_CLEARS_ORDNANCE,
    shatterLockoutDeltaTicks: -60,
  }),
  sys_aegis_shield_ram: mod({
    id: 'sys_aegis_shield_ram',
    ordinal: 2,
    category: 'aegis',
    name: 'Aegis Ramming Prow',
    summary: 'While shielded, ramming light air (≤ 120 HP) deals 120 damage — a one-hit kill — and shoves 48 px (0 Capacitor on ram kills).',
    eligibility: 'any',
    flags: SYS_FLAG.SHIELDED_RAM_BOOST,
  }),
  sys_aegis_quick_mint: mod({
    id: 'sys_aegis_quick_mint',
    ordinal: 3,
    category: 'aegis',
    name: 'Cryo-Cooled Cells',
    summary: 'Shield recharge floor 40 s → 28 s.',
    eligibility: 'any',
    minRechargeTicksDelta: -720,
  }),
  sys_thruster_afterburner: mod({
    id: 'sys_thruster_afterburner',
    ordinal: 4,
    category: 'thrusters',
    name: 'Afterburner Thrusters',
    summary: 'ACTIVE: 12-tick afterburner dash (2 s cooldown, no i-frames).',
    eligibility: 'any',
    flags: SYS_FLAG.AFTERBURNER_DASH,
  }),
  sys_thruster_overdrive: mod({
    id: 'sys_thruster_overdrive',
    ordinal: 5,
    category: 'thrusters',
    name: 'Vector Thrusters',
    summary: '+15% move speed (Focus stays exactly 50%).',
    eligibility: 'any',
    moveSpeedBonusBps: 1_500,
  }),
  sys_thruster_stabilizers: mod({
    id: 'sys_thruster_stabilizers',
    ordinal: 6,
    category: 'thrusters',
    name: 'All-Weather Stabilizers',
    summary: '+8% move speed; cuts Cryo chill and wind drift by 65%.',
    eligibility: 'any',
    flags: SYS_FLAG.CRYO_RESIST,
    moveSpeedBonusBps: 800,
  }),
  sys_ord_bay_expansion: mod({
    id: 'sys_ord_bay_expansion',
    ordinal: 7,
    category: 'ordnance',
    name: 'Ordnance Rack',
    summary: '+1 max bomb (installs empty); +30% bomb-fragment gain.',
    eligibility: 'requires_bomb_bay',
    maxBombsDelta: 1,
    bombFragRateBonusBps: 3_000,
  }),
  sys_ord_napalm_barrage: mod({
    id: 'sys_ord_napalm_barrage',
    ordinal: 8,
    category: 'ordnance',
    name: 'Napalm Barrage',
    summary: 'Bombs leave 4 napalm pools that burn ground targets for 60 damage/s over 4 s (0 boss damage).',
    eligibility: 'requires_bomb_bay',
    flags: SYS_FLAG.BOMB_NAPALM_BARRAGE,
  }),
  sys_ord_shrapnel_burst: mod({
    id: 'sys_ord_shrapnel_burst',
    ordinal: 9,
    category: 'ordnance',
    name: 'Bomb Shrapnel',
    summary: 'Bombs burst into 16 radial shards at 40% bomb damage each vs non-boss foes (0 boss damage).',
    eligibility: 'requires_bomb_bay',
    flags: SYS_FLAG.BOMB_SHRAPNEL,
  }),
  sys_ord_score_emp: mod({
    id: 'sys_ord_score_emp',
    ordinal: 10,
    category: 'ordnance',
    name: 'EMP Harvester',
    summary: 'Bombs pay +250 Score per erased bullet (max 50).',
    eligibility: 'requires_bomb_bay',
    flags: SYS_FLAG.BOMB_SCORE_EMP,
  }),
  sys_cap_graze_radar: mod({
    id: 'sys_cap_graze_radar',
    ordinal: 11,
    category: 'cap_graze',
    name: 'Graze Radar',
    summary: '+6 px graze radius (graze ring capped at 24 px; hitbox unchanged).',
    eligibility: 'any',
    grazeRadiusBonusFx: 1_536,
  }),
  sys_cap_graze_siphon: mod({
    id: 'sys_cap_graze_siphon',
    ordinal: 12,
    category: 'cap_graze',
    name: 'Graze Siphon',
    summary: '+45% Capacitor from grazes (total gain bonus capped at +50%).',
    eligibility: 'any',
    grazeCapBonusBps: 4_500,
  }),
  sys_cap_kill_surge: mod({
    id: 'sys_cap_kill_surge',
    ordinal: 13,
    category: 'cap_graze',
    name: 'Kill Surge',
    summary: '+40% Capacitor from kills (total gain bonus capped at +50%); 4 s medal-chain grace.',
    eligibility: 'any',
    flags: SYS_FLAG.KILL_CHAIN_GRACE,
    killCapBonusBps: 4_000,
  }),
  sys_cap_emergency_bulwark: mod({
    id: 'sys_cap_emergency_bulwark',
    ordinal: 14,
    category: 'cap_graze',
    name: 'Emergency Bulwark',
    summary: '+50% Capacitor gain while on your last life (total gain bonus capped at +50%).',
    eligibility: 'any',
    flags: SYS_FLAG.EMERGENCY_BULWARK,
    emergencyCapBonusBps: 5_000,
  }),
  sys_util_medal_tractor: mod({
    id: 'sys_util_medal_tractor',
    ordinal: 15,
    category: 'utility',
    name: 'Tractor Array',
    summary: '64 px magnet pulls medals, P icons and bombs.',
    eligibility: 'any',
    tractorRadiusFx: 16_384,
  }),
  sys_util_point_defense: mod({
    id: 'sys_util_point_defense',
    ordinal: 16,
    category: 'utility',
    name: 'Point-Defense Drone',
    summary: 'Drone darts intercept enemy ordnance within 96 px, one every 0.4 s (ordnance only).',
    eligibility: 'any',
    flags: SYS_FLAG.POINT_DEFENSE_DRONE,
  }),
  sys_util_ace_telemetry: mod({
    id: 'sys_util_ace_telemetry',
    ordinal: 17,
    category: 'utility',
    name: 'Ace Telemetry',
    summary: '+8 px pickup reach; +75% hardpoint dismantle Score.',
    eligibility: 'any',
    flags: SYS_FLAG.DISMANTLE_SCORE_BONUS,
    pickupCollectBonusFx: 2_048,
  }),
};

export function getSystemModule(modId: SystemModuleId): SystemModuleDef {
  return SYSTEM_MODULES[modId];
}

/** `1 << ordinal` (`u32` module mask bit). */
export function moduleMaskBit(modId: SystemModuleId): number {
  return 1 << SYSTEM_MODULES[modId].ordinal;
}

/** Chassis eligibility: Wasp hides the 4 Ordnance modules; Bulwark hides Aegis Cell. */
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
