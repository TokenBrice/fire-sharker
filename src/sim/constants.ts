/**
 * Canonical constants for the Fire Sharker simulation (single source of truth).
 * All spatial values are Q24.8 fixed-point (1 px = 256 units) unless suffixed `_PX`.
 * All rates are basis-points style integers (Bps: 10_000 = 100%).
 */

import type { WeaponLevel } from '@content/types';

export const SIM_SCHEMA_VERSION = 5 as const;
export const TICK_HZ = 60;
export const FX_SHIFT = 8;
export const FX_SCALE = 256;
export const FX_HALF = 128;
export const DMG_SCALE = 100;
export const BPS_ONE = 10_000;

// Playfield
export const PLAYFIELD_W_PX = 270;
export const PLAYFIELD_H_PX = 360;
export const PLAYFIELD_W_FX = 69_120;
export const PLAYFIELD_H_FX = 92_160;
export const TERRAIN_TILE_PX = 30;
export const TERRAIN_TILE_FX = 7_680;
export const PLAYER_MIN_X_FX = 2_048;
export const PLAYER_MAX_X_FX = 67_072;
export const PLAYER_MIN_Y_FX = 2_560;
export const PLAYER_MAX_Y_FX = 89_600;

// Speeds (Q24.8 per tick)
export const SPEED_MKI_FX = 640;
export const SPEED_VALKYRIE_FX = 768;
export const SPEED_IRONCLAD_FX = 512;
export const SPEED_PHANTOM_FX = 704;
export const ENEMY_BULLET_SLOW_FX = 410;
export const ENEMY_BULLET_MED_FX = 538;
export const ENEMY_BULLET_FAST_FX = 768;
export const SCROLL_BASE_FX = 256;
export const SCROLL_ELASTIC_MAX_FX = 384;

// Radii (Q24.8)
export const PLAYER_HITBOX_R_FX = 512; // 2 px
export const PLAYER_GRAZE_R_FX = 4_096; // 16 px
export const PLAYER_PICKUP_R_FX = 3_072; // 12 px
export const MEDAL_TRACTOR_R_FX = 9_216; // 36 px
export const SHATTER_PULSE_R_FX = 9_216; // 36 px
export const RESCUE_BEACON_TOUCH_R_FX = 5_120; // 20 px
export const SHARK_FIRE_MAX_EDGE_FX = 66_560; // 260 px (Lv 6 hard reach cap; Lv 1-6 grows 170->260 px)

// Gauges & basis-point modifiers
export const GAUGE_FULL = 600_000;
export const CAPACITOR_TRICKLE_PER_TICK = 20;
export const CAPACITOR_GRAZE_BASE = 3_000;
export const CAPACITOR_MEDAL_BASE = 12_000;
export const BOMB_FRAG_GRAZE_DIRECT = 1_500;
export const MAX_PERM_DPS_BONUS_BPS = 2_500;
export const MAX_CAPACITOR_BONUS_BPS = 5_000;
export const PROTO_REINFORCED_PENALTY_BPS = -4_000;
export const MEDAL_CHAIN_STEP_BPS = 2_500;
export const MEDAL_CHAIN_MAX_BPS = 25_000;
export const SORTIE_MULT_MAX_BPS = 30_000;
export const BOSS_CORE_ARMOR_MULT_BPS = 2_500;
export const COOP_BOSS_HP_SCALE_BPS = 18_000;

// Timers (ticks @ 60 Hz unless noted)
export const TICK_NEVER = -60_000;
export const SWAP_RAMP_TICKS = 15;
export const SWAP_RETROFIT_ICD_TICKS = 360;
export const DEATHBOMB_WINDOW_TICKS = 3;
export const BOMB_MAX_HOLD_TICKS = 30;
export const BOMB_POST_BLAST_IFRAMES_TICKS = 90;
export const SHATTER_IFRAMES_BASE_TICKS = 54;
export const SHATTER_IFRAMES_CHAIN_TICKS = 30;
export const SHATTER_CHAIN_WINDOW_TICKS = 300;
export const SHATTER_BREAKER_WINDOW_TICKS = 600;
export const CAPACITOR_LOCKOUT_TICKS = 180;
export const MIN_CHARGE_RECHARGE_TICKS = 3_600;
export const RESPAWN_IFRAMES_TICKS = 120;
export const BEAM_GRAZE_COOLDOWN_TICKS = 30;
export const RESCUE_BEACON_FULL_TICKS = 240;
export const RESCUE_BEACON_FAST_TICKS = 60;
export const SECTOR1_BOSS_TIMEOUT_TICKS = 5_400;
export const SECTOR_CLEAR_GRACE_TICKS = 180;
export const VICTORY_AUTOPILOT_LOCK_TICKS = 112;
export const MIN_CHARGE_RECHARGE_TICKS_V4 = 2_400;

// Limits
export const BASE_STARTING_LIVES = 3;
export const EXTEND_RAW_MEDAL_MILESTONES = [30, 75] as const;
export const MAX_EXTENDS_PER_SORTIE = 2;
export const BASE_STARTING_BOMBS = 1;
export const BASE_MAX_BOMBS = 2;
export const BOMB_EMP_MAX_BULLETS = 50;
export const BOMB_BOSS_DAMAGE_CAP_SUB = 60_000;
/** Full-shield Capacitor overflow conversion rate into bomb fragments (25%). */
export const BOMB_OVERFLOW_RATE_BPS = 2_500;
/** Boss bomb anti-cheese: bombs inside this window after a boss-part bomb hit deal 0 boss damage (4.0 s). */
export const BOSS_BOMB_DAMAGE_COOLDOWN_TICKS = 240;
/** `ham2_flamer_dragon_focus` point-blank bonus radius (120 px from shot origin). */
export const FLAMER_POINT_BLANK_RADIUS_FX = 30_720;
export const FLAMER_POINT_BLANK_BONUS_BPS = 2_200;
/** Seeker on-screen acquisition line: a target must already be 36 px below the top edge before homing may lock on. */
export const SEEKER_MIN_ACQUIRE_Y_FX = 9_216;
/** Seeker acquisition playfield side/bottom margin (8 px); never spawn-camp foes hugging the border. */
export const SEEKER_ACQUIRE_MARGIN_FX = 2_048;
export const MAX_RETROFITS_PER_SORTIE = 5;
export const MAX_BOONS_PER_PILOT = 24;
/** P icons needed to advance FROM weaponLevel (index = level - 1: Lv1→2 = 1, Lv2→3 = 2, Lv3→4 = 3, Lv4→5 = 4, Lv5→6 = 5; 15 total to MAX). */
export const P_ICONS_FOR_NEXT_TIER = [1, 2, 3, 4, 5] as const;
/** v0.5 6-tier P icon curve (15 total to Lv 6; active canonical constants). */
export const V04_MAX_WEAPON_LEVEL = 6 as const;
export const V04_P_ICONS_FOR_NEXT_TIER = P_ICONS_FOR_NEXT_TIER;
/** Proportional substep ceiling (+10% max scale across `divTrunc(pProgress * P_SUBSTEP_CAP_BPS, req)` — zero dead pips, every tier jump stays >= +15%). */
export const P_SUBSTEP_DMG_BONUS_BPS = 400;
export const P_SUBSTEP_CAP_BPS = 1_000;
export const OVERCHARGE_SURPLUS_P_INTERVAL = 3;
export const MAX_WEAPON_LEVEL = 6 as const;

// v0.4 Boss, debuff, economy & VFX caps
export const BOSS_HULL_SOURCE_UID = -2;
export const CHILL_MAX_TICKS = 90;
export const CHILL_SPEED_BPS = 7_000;
export const CHILL_COOLDOWN_BPS = 12_000;
export const MAX_WIND_FORCE_FX = 90;
export const SALVAGE_MULT_BONUS_DIVISOR = 4;
export const MAX_ARC_BOLTS_PER_PILOT = 6;
/** Hard floor for Reinforced Cell shatter Capacitor lockout (2.0 s). */
export const REINFORCED_CELL_LOCKOUT_FLOOR_TICKS = 120;
/** Hard ceiling for cumulative direct weapon Boon+Hammer scaling so full builds stay <= 2.0x on boss clusters. */
export const MAX_HADES_WEAPON_DMG_BPS = 17_500;
/** Hard ceiling for Swarm wingman damage share against boss parts (10% of active weapon base damage). */
export const SWARM_BOSS_DAMAGE_CAP_BPS = 1_000;
/** Safety bullet-clear shockwave radius on hull death (48 px). */
export const DEATH_CLEAR_RADIUS_FX = 12_288;
/** v0.6 Squadron-Wipe Bonus: paid when every member of a formation is destroyed by the player (zero escapes). */
export const SQUADRON_WIPE_BONUS_SCORE = 1_500;
/** v0.6 Fixed-capacity formation tracker size on `TimelineState` (one slot per tracked squadron). */
export const MAX_ACTIVE_FORMATIONS = 16;

/**
 * Centralized sentinel IDs stored in `PlayerState.beamGrazeCooldowns`.
 * All values are strictly `<= -200` (never evicted by beam-graze tick compaction
 * and never colliding with positive enemy beam UIDs) and guaranteed unique across systems.
 */
export const PILOT_SENTINEL_ID = {
  // combat.ts — Beam Harmonic Resonance & per-second boss-part DPS cap buckets
  BEAM_RESONANCE_TARGET: -201,
  BEAM_RESONANCE_HITS: -202,
  SWARM_BOSS_WINDOW_START: -203,
  SWARM_BOSS_WINDOW_DMG: -204,
  HADES_BOSS_WINDOW_START: -205,
  HADES_BOSS_WINDOW_DMG: -206,

  // weapons.ts & input.ts — Volley counters, timers, accumulators & Swarm pod cooldowns
  STATIC_ARC_COUNTER: -207,
  QUICKDRAW_SURGE: -208,
  SWARM_MISSILE_CD: -209,
  SWARM_PD_CD: -210,
  SWARM_FLANK_CD: -211,
  CADENCE_ACCUM: -212,
  SEEKER_RR: -213,

  // combat.ts / economy.ts / weapons.ts — Rolling grace & Blazing Overdrive kill-window timers
  KILL_SURGE_CHAIN_GRACE: -214,
  OVERDRIVE_KILL_EXPIRES: -215,
} as const;

/** Rolling kill-window duration (3.0 s) keeping Inferno `boon_inferno_blazing_overdrive` active after a kill. */
export const BLAZING_OVERDRIVE_KILL_WINDOW_TICKS = 180;

/** Number of P icons needed to advance from `level` to `level + 1` (0 when already at `maxLevel`). */
export function pIconsRequiredForNextTier(
  level: WeaponLevel,
  maxLevel: WeaponLevel = MAX_WEAPON_LEVEL,
): number {
  if (level >= maxLevel) return 0;
  return P_ICONS_FOR_NEXT_TIER[level - 1] ?? V04_P_ICONS_FOR_NEXT_TIER[level - 1] ?? 0;
}

/**
 * Proportional substep damage bonus in bps (`min(P_SUBSTEP_CAP_BPS, trunc((pProgress * P_SUBSTEP_CAP_BPS) / req))`).
 * Pure integer binary division — zero floats, zero `Math.*`, zero raw `/`, and zero circular import on `@sim/math/fixed`.
 */
export function substepBonusBps(
  pProgress: number,
  level: WeaponLevel,
  maxLevel: WeaponLevel = MAX_WEAPON_LEVEL,
): number {
  const req = pIconsRequiredForNextTier(level, maxLevel);
  if (req <= 1 || pProgress <= 0) return 0;
  if (pProgress >= req) return P_SUBSTEP_CAP_BPS;
  let rem = pProgress * P_SUBSTEP_CAP_BPS;
  let quot = 0;
  for (let bit = 10; bit >= 0; bit--) {
    const shifted = req << bit;
    if (rem >= shifted) {
      rem -= shifted;
      quot |= 1 << bit;
    }
  }
  return quot > P_SUBSTEP_CAP_BPS ? P_SUBSTEP_CAP_BPS : quot;
}
export const MAX_ENEMY_BULLETS = 2048;
export const MAX_PLAYER_SHOTS = 1024;
export const MAX_ENEMIES = 256;
export const BOSS_RESERVED_SLOTS = 32;
export const MAX_PICKUPS = 512;
export const MAX_HAZARDS = 128;
export const MAX_EVENTS_PER_TICK = 512;
