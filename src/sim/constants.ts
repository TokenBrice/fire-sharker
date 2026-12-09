/**
 * Canonical constants for the Fire Sharker v0.7 simulation (single source of truth).
 * All spatial values are Q24.8 fixed-point (1 px = 256 units) unless suffixed `_PX`.
 * All rates are basis-points style integers (Bps: 10_000 = 100%).
 *
 * Gameplay tables (planes, weapons, overhauls, modules, schedules, kits, threat ranks,
 * flight paths, enemies, bosses, sectors) are never value-imported here: `src/sim/**`
 * reads them through the hashed `ContentRegistry`. The few integer literals below are
 * value-level twins of declarative content constants (parity-pinned by the catalog tests).
 */

import type { WeaponLevel } from '@content/types';

export const SIM_SCHEMA_VERSION = 6 as const;
export const REPLAY_FORMAT_VERSION = 4 as const;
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

// Radii (Q24.8). The per-pilot hitbox / graze ring live on `PlayerState.combatStats`
// (`pilotHitboxRadiusFx`); these are the v0.6-era chassis defaults still read by render/UI.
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
export const MAX_CAPACITOR_BONUS_BPS = 5_000;
export const MEDAL_CHAIN_STEP_BPS = 2_500;
export const MEDAL_CHAIN_MAX_BPS = 25_000;
export const SORTIE_MULT_MAX_BPS = 30_000;
export const GRAZE_MOMENTUM_MAX_BPS = 15_000;
export const BOSS_CORE_ARMOR_MULT_BPS = 2_500;
export const COOP_BOSS_HP_SCALE_BPS = 18_000;

// Timers (ticks @ 60 Hz unless noted)
export const TICK_NEVER = -60_000;
export const DEATHBOMB_WINDOW_TICKS = 3;
export const BOMB_MAX_HOLD_TICKS = 30;
export const BOMB_POST_BLAST_IFRAMES_TICKS = 90;
export const SHATTER_IFRAMES_BASE_TICKS = 54;
export const SHATTER_IFRAMES_CHAIN_TICKS = 30;
export const SHATTER_CHAIN_WINDOW_TICKS = 300;
export const SHATTER_BREAKER_WINDOW_TICKS = 600;
export const CAPACITOR_LOCKOUT_TICKS = 180;
export const MIN_CHARGE_RECHARGE_TICKS_V4 = 2_400;
export const RESPAWN_IFRAMES_TICKS = 120;
export const BEAM_GRAZE_COOLDOWN_TICKS = 30;
/** Fixed per-pilot beam graze ring capacity (`PlayerState.beamGrazeBeamIds` / `beamGrazeExpiresTicks`). */
export const BEAM_GRAZE_RING_SLOTS = 16;
export const RESCUE_BEACON_FULL_TICKS = 240;
export const RESCUE_BEACON_FAST_TICKS = 60;
export const SECTOR1_BOSS_TIMEOUT_TICKS = 7_200;
export const SECTOR_CLEAR_GRACE_TICKS = 180;
/**
 * v0.8 D6 hit-stop: whole-world freeze ticks (the level-up `world.hitStopTicks` hook; overlapping stops take the
 * longest, never the sum). Sim state only: settings never change it; the renderer softens it for reduced motion.
 */
export const HEAVY_KILL_HITSTOP_TICKS = 2;
export const BOSS_PART_BREAK_HITSTOP_TICKS = 4;
export const BOMB_HITSTOP_TICKS = 4;
export const BOSS_DEATH_HITSTOP_TICKS = 8;
export const VICTORY_AUTOPILOT_LOCK_TICKS = 112;

// Limits
export const BASE_STARTING_LIVES = 3;
export const EXTEND_RAW_MEDAL_MILESTONES = [30, 75] as const;
export const MAX_EXTENDS_PER_SORTIE = 2;
export const BOMB_EMP_MAX_BULLETS = 50;
/** Full-shield Capacitor overflow conversion rate into bomb fragments (25%). */
export const BOMB_OVERFLOW_RATE_BPS = 2_500;
/** Boss bomb anti-cheese: bombs inside this window after a boss-part bomb hit deal 0 boss damage (4.0 s). */
export const BOSS_BOMB_DAMAGE_COOLDOWN_TICKS = 240;
/** Seeker on-screen acquisition line: a target must already be 36 px below the top edge before homing may lock on. */
export const SEEKER_MIN_ACQUIRE_Y_FX = 9_216;
/** Seeker acquisition playfield side/bottom margin (8 px); never spawn-camp foes hugging the border. */
export const SEEKER_ACQUIRE_MARGIN_FX = 2_048;
/** P icons needed to advance FROM weaponLevel (index = level - 1: Lv1→2 = 1, Lv2→3 = 2, Lv3→4 = 3, Lv4→5 = 4, Lv5→6 = 5; 15 total to MAX). */
export const P_ICONS_FOR_NEXT_TIER = [1, 2, 3, 4, 5] as const;
export const MAX_WEAPON_LEVEL = 6 as const;

// Boss, debuff, economy & VFX caps
export const BOSS_HULL_SOURCE_UID = -2;
export const CHILL_MAX_TICKS = 90;
export const CHILL_SPEED_BPS = 7_000;
export const CHILL_COOLDOWN_BPS = 12_000;
export const MAX_WIND_FORCE_FX = 90;
export const MAX_ARC_BOLTS_PER_PILOT = 6;
/** Safety bullet-clear shockwave radius on hull death / respawn (48 px). */
export const DEATH_CLEAR_RADIUS_FX = 12_288;
/** v0.6 Squadron-Wipe Bonus: paid when every member of a formation is destroyed by the player (zero escapes). */
export const SQUADRON_WIPE_BONUS_SCORE = 1_500;
/** v0.6 Fixed-capacity formation tracker size on `TimelineState` (one slot per tracked squadron). */
export const MAX_ACTIVE_FORMATIONS = 16;

/* ------------------------------------------------------------------ */
/* v0.7 value-level twins of declarative content constants              */
/* (parity pinned against @content/* by the catalog tests)              */
/* ------------------------------------------------------------------ */

/** `SystemModuleDef.flags` bits (twin of `@content/systemModules.SYS_FLAG`; resolved into `PilotStatBlock.systemFlags`). */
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

/** Flag-driven behavior tuning (twin of `@content/systemModules.SYSTEM_MODULE_PARAMS`). */
export const SYSTEM_MODULE_PARAMS = {
  /** `SHIELDED_RAM_BOOST`: shielded ram damage + push against light air (`<= 12_000` SubHp). v0.9 g1: 9_000 -> 12_000 (one-hit kill), 40 -> 48 px. */
  shieldRamDamageSub: 12_000,
  shieldRamPushFx: 12_288,
  shieldRamLightAirMaxHpSub: 12_000,
  /** `AFTERBURNER_DASH` on `INPUT_BIT.ACTIVE`: 12t dash at 2.6x speed, 120t cooldown, 0 i-frames (v0.9 g1: was 10t / 180t). */
  afterburnerDashTicks: 12,
  afterburnerDashSpeedBps: 26_000,
  afterburnerCooldownTicks: 120,
  /** `CRYO_RESIST`: chill 90 -> 31 ticks and S5 wind force x0.35 (v0.9 g1: was x0.5 / x0.5). */
  cryoChillScaleBps: 3_500,
  cryoWindScaleBps: 3_500,
  /** `BOMB_NAPALM_BARRAGE`: 4 ground pools, 24 px, 6_000 SubHp/s, 240 ticks, 0 boss-part damage (v0.9 g1: was 4_000 / 180). */
  napalmPoolCount: 4,
  napalmPoolRadiusFx: 6_144,
  napalmPoolDpsSub: 6_000,
  napalmPoolTicks: 240,
  /** `BOMB_SHRAPNEL`: 16 radial non-boss shards at 40% bomb damage, 0 boss-part damage (v0.9 g1: was 12 x 25%). */
  shrapnelShardCount: 16,
  shrapnelDamageBps: 4_000,
  /** `BOMB_SCORE_EMP`: +250 Score per erased bullet/ordnance (cap 50), 0 Capacitor during bomb i-frames (v0.9 g1: was +150). */
  scoreEmpPerBullet: 250,
  scoreEmpMaxBullets: 50,
  /** `KILL_CHAIN_GRACE`: medal-miss grace window (v0.9 g1: 180 -> 240 ticks). */
  killChainGraceTicks: 240,
  /** `POINT_DEFENSE_DRONE`: ordnance-only interceptor dart (`isInterceptor: true`). v0.9 g1: 36 -> 24 t, 80 -> 96 px. */
  pointDefenseCooldownTicks: 24,
  pointDefenseRangeFx: 24_576,
  /** `DISMANTLE_SCORE_BONUS`: +75% hardpoint Score (v0.9 g1: was +50%). */
  dismantleScoreBonusBps: 7_500,
} as const;

/** Arcade Pure boss HP multiplier (0 Overhauls, P-levels only; twin of `@content/draftSchedule.ARCADE_PURE_BOSS_HP_BPS`). */
export const ARCADE_PURE_BOSS_HP_BPS = 8_500;
/** Default `SectorDef.bossHpMultBps` when a stage authors none. */
export const DEFAULT_BOSS_HP_MULT_BPS = 10_000;
/** Zeppelin crates stop dropping at this Threat Rank (twin of `@content/draftSchedule.CRATE_DISABLED_THREAT_RANK`). */
export const CRATE_DISABLED_THREAT_RANK = 4;

/** Number of P icons needed to advance from `level` to `level + 1` (0 when already at `maxLevel`). */
export function pIconsRequiredForNextTier(
  level: WeaponLevel,
  maxLevel: WeaponLevel = MAX_WEAPON_LEVEL,
): number {
  if (level >= maxLevel) return 0;
  return P_ICONS_FOR_NEXT_TIER[level - 1] ?? 0;
}

export const MAX_ENEMY_BULLETS = 2048;
export const MAX_PLAYER_SHOTS = 1024;
export const MAX_ENEMIES = 256;
export const BOSS_RESERVED_SLOTS = 32;
export const MAX_PICKUPS = 512;
export const MAX_HAZARDS = 128;
export const MAX_EVENTS_PER_TICK = 512;

/** Per-pilot deterministic input bitmask (pure constants, safe for render/UI value-imports). */
export const INPUT_BIT = {
  UP: 1 << 0,
  DOWN: 1 << 1,
  LEFT: 1 << 2,
  RIGHT: 1 << 3,
  FIRE: 1 << 4,
  FOCUS: 1 << 5,
  BOMB: 1 << 6,
  SWAP: 1 << 7,
  ACTIVE: 1 << 8,
  AUTOFIRE_TOGGLE: 1 << 9,
} as const;
