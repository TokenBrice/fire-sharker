/**
 * Canonical constants for the Fire Sharker v0.7 simulation (single source of truth).
 * All spatial values are Q24.8 fixed-point (1 px = 256 units) unless suffixed `_PX`.
 * All rates are basis-points style integers (Bps: 10_000 = 100%).
 *
 * Gameplay tables (planes, weapons, overhauls, modules, schedules, kits, threat ranks,
 * flight paths, enemies, bosses, sectors) are never value-imported here: `src/sim/**`
 * reads them through the hashed `ContentRegistry`. The few tuning literals below that content
 * also needs live here once: `@content/*` re-exports them into the hashed registry tables.
 */

import type { WeaponLevel } from '@content/types';

export const SIM_SCHEMA_VERSION = 10 as const;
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
export const SHARK_FIRE_MAX_EDGE_FX = 46_080; // 180 px (exact 50% of 360 px screen; Lv 1-6 grows 150->180 px)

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
/** Full-shield Capacitor overflow conversion rate into bomb fragments (25%). */
export const BOMB_OVERFLOW_RATE_BPS = 2_500;
/** Boss bomb anti-cheese: bombs inside this window after a boss-part bomb hit deal 0 boss damage (4.0 s). */
export const BOSS_BOMB_DAMAGE_COOLDOWN_TICKS = 240;
/** Seeker on-screen acquisition line: a target must already be 36 px below the top edge before homing may lock on. */
export const SEEKER_MIN_ACQUIRE_Y_FX = 9_216;
/** Seeker acquisition playfield side/bottom margin (8 px); never spawn-camp foes hugging the border. */
export const SEEKER_ACQUIRE_MARGIN_FX = 2_048;
/** VX-5 Volt Wasp wing-pod trail ring capacity (16 samples spaced 4 px apart = 64 px trail). */
export const POD_TRAIL_SAMPLES = 16;
export const POD_TRAIL_STEP_FX = 1_024;
export const MAX_WING_PODS = 4;
/* Chassis rules below are the single source: `@content/weaponPlanes` re-exports them into the hashed `CHASSIS_RULE_PARAMS`. */
/** `no_bomb_bay` (Volt Wasp): bomb pickups pay Score + raw Capacitor instead of a bomb. */
export const WASP_BOMB_PICKUP_SCORE = 1_500;
/** `no_bomb_bay`: bomb pickup Score when the shield is already full. */
export const WASP_BOMB_PICKUP_SCORE_SHIELD_FULL = 3_000;
/** `no_bomb_bay`: raw Capacitor credited per bomb pickup (routed through normal i-frame/lockout gates). */
export const WASP_BOMB_PICKUP_CAP_RAW = 120_000;
/** `no_bomb_bay`: every this much full-shield Capacitor overflow pays one Score burst. */
export const WASP_OVERFLOW_SCORE_STEP_CAP = 600_000;
/** `no_bomb_bay`: Score burst paid per `WASP_OVERFLOW_SCORE_STEP_CAP` overflow (0 DPS, 0 bombs). */
export const WASP_OVERFLOW_SCORE_BURST = 5_000;
/** Cyan Shrike: raw kill Capacitor for non-boss air and ground kills within 144 px, doubled within 64 px. */
export const SHRIKE_CLOSE_AIR_RADIUS_FX = 36_864;
export const SHRIKE_CLOSE_AIR_KILL_CAP_BPS = 15_000;
export const SHRIKE_CLOSE_AIR_DOUBLE_RADIUS_FX = 16_384;
export const SHRIKE_CLOSE_AIR_KILL_CAP_MULT = 2;
/** KX-6 Cobalt Glaive `kinetic_catch` canonical tuning constants (re-exported & hashed via `@content/weaponPlanes`). */
export const CHAKRAM_CATCH_RADIUS_FX = 4_608;
export const CHAKRAM_CATCH_CAP_RAW = 6_000;
export const CHAKRAM_CATCH_SCORE = 250;
export const CHAKRAM_CATCH_COOLDOWN_TICKS = 12;
export const CHAKRAM_CATCH_SURGE_TICKS = 120;
export const CHAKRAM_CATCH_SPEED_BPS = 12_000;
export const CHAKRAM_TEMPO_MAX_STACKS = 5;
export const CHAKRAM_TEMPO_DMG_PER_STACK_BPS = 500;
export const CHAKRAM_TEMPO_CADENCE_PER_STACK_BPS = 200;
export const CHAKRAM_TEMPO_SPEED_PER_STACK_BPS = 400;
export const CHAKRAM_TEMPO_DECAY_STEP_TICKS = 24;
/** `overhaulRegs` index holding Kinetic Tempo stacks (`0..5`) on `wpn_chakram`. */
export const CHAKRAM_TEMPO_STACKS_REG = 2;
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
/* Core V2 caps (schema 8): Boss Rig v2, stage mechanics & Trophy Boons */
/* ------------------------------------------------------------------ */

/** Boss Rig v2: bodies incl. the root. */
export const BOSS_MAX_BODIES = 4;
/** Authored `path` / `duel_ai` per-tick travel cap (6 px/t; the generic boss slew stays at 1.5 px/t). */
export const BOSS_PATH_MAX_STEP_FX = 1_536;
/** `chain_follow` trail ring: one root sample every 2 px of travel, 256 samples = a 510 px articulated chain. */
export const BOSS_TRAIL_SAMPLES = 256;
export const BOSS_TRAIL_SAMPLE_FX = 512;
export const BOSS_TRAIL_MAX_REACH_FX = BOSS_TRAIL_SAMPLE_FX * (BOSS_TRAIL_SAMPLES - 1);
/** A held mine shot in the claw deals this multiple of its `damageSub` to the holder (a fuse detonation deals ×1). */
export const GRAB_ORDNANCE_SHOT_MULT = 3;
/** Solid blast walls always leave at least this corridor (48 px) between walls and the field edges. */
export const SOLID_WALL_CORRIDOR_FX = 12_288;
/** D-084 T5: a tightened telegraph never drops below this many ticks. */
export const MIN_TELEGRAPH_TICKS_T5 = 24;
/** Reflector counter shots are suppressed inside this range of the shooter (48 px). */
export const REFLECTOR_MIN_RANGE_FX = 12_288;
/** Split-on-Death cluster bomblets chain-detonate inside this radius (44 px). */
export const SPLIT_CHAIN_RADIUS_FX = 11_264;
/** Shield Relay: damage reduction window (65–80%) and recipient cap. */
export const SHIELD_RELAY_DR_MIN_BPS = 6_500;
export const SHIELD_RELAY_DR_MAX_BPS = 8_000;
export const SHIELD_RELAY_MAX_ALLIES = 2;
/** Stage Vector / Vortex caps (Fx per tick). */
export const MAX_STAGE_WIND_FORCE_FX = 80;
export const MAX_VORTEX_FORCE_FX = 70;
/** Vortex fields overcharge loose medals pulled inside them by this multiple. */
export const VORTEX_MEDAL_MULT = 2;
/** `duel_ai` lagged-strafe ring cap (samples of the target pilot's position). */
export const DUEL_LAG_MAX_TICKS = 64;

/* ------------------------------------------------------------------ */
/* v0.7 tuning shared with content (single source: @content/* re-exports */
/* these, so `CONTENT_HASH` covers the exact values the sim reads)       */
/* ------------------------------------------------------------------ */

/** `SystemModuleDef.flags` bits (re-exported by `@content/systemModules`; resolved into `PilotStatBlock.systemFlags`). */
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

/** Flag-driven behavior tuning (re-exported and hashed via `@content/systemModules`). */
export const SYSTEM_MODULE_PARAMS = {
  /** `AFTERBURNER_DASH` on `INPUT_BIT.ACTIVE`: 12t dash at 2.6x speed, 120t cooldown, 0 i-frames. */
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
  /** `KNIFE_EDGE`: focused graze ring 8 px; focused grazes pay 3x Capacitor, Score and bomb fragments. */
  knifeEdgeGrazeRadiusFx: 2_048,
  knifeEdgeGrazeMult: 3,
  /** `REACTIVE_ARMOR`: 72 px shatter blast - cuts ordnance, shoves non-boss air 24 px, 4_000 SubHp to non-boss enemies. */
  reactiveArmorRadiusFx: 18_432,
  reactiveArmorPushFx: 6_144,
  reactiveArmorDamageSub: 4_000,
  /** `RAM_PROW`: shielded ram vs non-boss air <= 20_000 SubHp max HP deals 20_000; heavier craft shoved 48 px. */
  ramProwDamageSub: 20_000,
  ramProwLightAirMaxHpSub: 20_000,
  ramProwPushFx: 12_288,
  /** `GRAZE_BATTERY`: graze credit x3; co-op hand-off to an Alive, shieldless partner within 64 px. */
  grazeBatteryMult: 3,
  grazeBatteryPartnerRangeFx: 16_384,
  /** `DEMOLITION`: bombs deal 3x to boss turrets / hardpoints (shared bomb budget); a broken part refunds half a bomb. */
  demolitionHardpointMult: 3,
  /** `POINT_DEFENSE_DRONE`: ordnance-only interceptor dart (`isInterceptor: true`), 24t cadence, 96 px of either pilot. */
  pointDefenseCooldownTicks: 24,
  pointDefenseRangeFx: 24_576,
  /** `GOLD_RUSH`: medal chain cap x2.5 -> x4.0; a miss resets it; top-third catches advance 2 steps. */
  goldRushChainMaxBps: 40_000,
  goldRushTopSteps: 2,
  /** `DIVE_PLANES`: pure vertical focused input uses 87.5% of derived move speed (capped at `MAX_MOVE_SPEED_FX`). */
  divePlanesSpeedBps: 8_750,
  /** `FLYWHEEL`: after >= 48 consecutive physical Focus ticks, releasing retains weapon Focus for 10t at free move speed. */
  flywheelQualifyTicks: 48,
  flywheelCoastTicks: 10,
  /** `BREAKAWAY_MOUNTS`: for 90t after a real shield shatter, +96 Fx move speed per empty shield socket (capped at 864 Fx). */
  breakawayDurationTicks: 90,
  breakawaySpeedPerEmptyFx: 96,
  /** `RESERVE_PUMP`: full-shield non-trickle overflow routes 50% at 0 bomb stock and 12.5% otherwise (sampled once/credit). */
  reservePumpEmptyBps: 5_000,
  reservePumpLoadedBps: 1_250,
} as const;

/** Arcade Pure boss HP multiplier (0 Overhauls, P-levels only; re-exported and hashed via `@content/draftSchedule`). */
export const ARCADE_PURE_BOSS_HP_BPS = 8_500;
/** Default `SectorDef.bossHpMultBps` when a stage authors none. */
export const DEFAULT_BOSS_HP_MULT_BPS = 10_000;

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
