// Fire Sharker — Six Weapon-Bound Aircraft (`WEAPON_PLANE_ORDER`; Roster v2 / D-096).
//
// Picking a weapon IS picking a plane: every aircraft is keyed 1:1 by `WeaponId` (no `AirframeId`,
// no secondary weapon, no weapon swap). Pure integer data — zero floats, zero `Math.*`, zero raw `/`.
//
// Units: *Fx = Q24.8 (256 = 1 px), *Bps = basis points (10_000 = 100%), *Ticks = 60 Hz sim ticks,
// raw Capacitor/Score integers match `src/sim/constants.ts` gauge scale (`GAUGE_FULL = 600_000`).
//
// `noseOffsetFx` drives muzzle/beam-clip VFX ONLY (`muzzleNoseDyPx` in `planeHulls.ts`) and NEVER
// shifts sim shot-spawn `originY`.
import {
  CHAKRAM_CATCH_CAP_RAW,
  CHAKRAM_CATCH_COOLDOWN_TICKS,
  CHAKRAM_CATCH_RADIUS_FX,
  CHAKRAM_CATCH_SCORE,
  CHAKRAM_CATCH_SPEED_BPS,
  CHAKRAM_CATCH_SURGE_TICKS,
  CHAKRAM_TEMPO_CADENCE_PER_STACK_BPS,
  CHAKRAM_TEMPO_DECAY_STEP_TICKS,
  CHAKRAM_TEMPO_DMG_PER_STACK_BPS,
  CHAKRAM_TEMPO_MAX_STACKS,
  CHAKRAM_TEMPO_SPEED_PER_STACK_BPS,
} from '../sim/constants';
import type { WeaponId } from './types';

/** Native chassis rule carried by each weapon-bound aircraft. */
export type ChassisRuleKind =
  | 'no_bomb_bay'
  | 'overclocked_capacitor'
  | 'close_air_support'
  | 'heavy_ordnance_bay'
  | 'dual_aegis_hull'
  | 'kinetic_catch';

/** Short key used by render atlas IDs (`plane_<shortKey>_p{1|2}_<bank>`). */
export type WeaponPlaneShortKey = 'seeker' | 'beam' | 'spread' | 'flamer' | 'flame' | 'chakram';

/** Design pillar each aircraft embodies (UI copy keys off this). */
export type WeaponPlanePillar =
  | 'graze_dodger'
  | 'capacitor_sniper'
  | 'mobility_skirmisher'
  | 'ordnance_classic'
  | 'armor_brawler'
  | 'tempo_catcher';

export interface WeaponPlaneDef {
  readonly weaponId: WeaponId;
  readonly shortKey: WeaponPlaneShortKey;
  /** Airframe designation, e.g. `VX-5`. */
  readonly code: string;
  /** Callsign, e.g. `Volt Wasp`. */
  readonly callsign: string;
  /** Full display name `<code> <callsign>`. */
  readonly displayName: string;
  readonly pillar: WeaponPlanePillar;
  /** Display label for the pillar (e.g. `Graze / Dodger`). */
  readonly pillarLabel: string;
  /** Logical sprite width in px (native 2× atlas = `logicalW * 2`). */
  readonly logicalW: number;
  /** Logical sprite height in px (native 2× atlas = `logicalH * 2`). */
  readonly logicalH: number;
  /** Half wingspan in logical px (`≤ 14`). */
  readonly halfSpanPx: number;
  /** Muzzle nose offset ahead of the hitbox centre (VFX only, Q24.8). */
  readonly noseOffsetFx: number;
  /**
   * v0.8 R1 drawn-hull envelope about the hitbox centre (Q24.8): widest half span, nose reach (up) and tail reach
   * (down) of the v0.8 art. The sim clamps the pilot so the hull overhangs a field edge by at most 2 px, never
   * looser than the v0.7 clamp. Omitted = the v0.7 clamp.
   */
  readonly hullHalfWFx?: number;
  readonly hullNoseFx?: number;
  readonly hullTailFx?: number;
  readonly hitboxRadiusFx: number;
  /** Even integer so `focusSpeedFx = moveSpeedFx >> 1` is an exact 50% Precision Dodge. */
  readonly moveSpeedFx: number;
  readonly focusSpeedFx: number;
  readonly grazeRadiusFx: number;
  readonly startBombs: number;
  readonly maxBombs: number;
  readonly maxShieldCharges: number;
  readonly startShieldCharges: number;
  /** Chassis Capacitor gain-rate modifier (bps, signed). */
  readonly capacitorRateBonusBps: number;
  readonly lives: number;
  readonly chassisRule: ChassisRuleKind;
  /** Concise player-facing chassis rule label. */
  readonly ruleTitle: string;
  /** Concise player-facing chassis rule description. */
  readonly ruleSummary: string;
}

/* ------------------------------------------------------------------ */
/* Chassis rule tuning (declarative, hashed into BASE_CONTENT and consumed by the sim). */
/* ------------------------------------------------------------------ */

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
/** `kinetic_catch` (Cobalt Glaive): catching returning core blades stacks Kinetic Tempo (0..5: +25% dmg, +10% rate, +20% speed) + Cap/Score (single source of truth in `src/sim/constants.ts`, hashed via `CHASSIS_RULE_PARAMS`). */
export {
  CHAKRAM_CATCH_RADIUS_FX,
  CHAKRAM_CATCH_CAP_RAW,
  CHAKRAM_CATCH_SCORE,
  CHAKRAM_CATCH_COOLDOWN_TICKS,
  CHAKRAM_CATCH_SURGE_TICKS,
  CHAKRAM_CATCH_SPEED_BPS,
  CHAKRAM_TEMPO_MAX_STACKS,
  CHAKRAM_TEMPO_DMG_PER_STACK_BPS,
  CHAKRAM_TEMPO_CADENCE_PER_STACK_BPS,
  CHAKRAM_TEMPO_SPEED_PER_STACK_BPS,
  CHAKRAM_TEMPO_DECAY_STEP_TICKS,
};

/** Grouped chassis rule tuning constants hashed into `BASE_CONTENT` (`CONTENT_HASH`). */
export const CHASSIS_RULE_PARAMS = {
  WASP_BOMB_PICKUP_SCORE,
  WASP_BOMB_PICKUP_SCORE_SHIELD_FULL,
  WASP_BOMB_PICKUP_CAP_RAW,
  WASP_OVERFLOW_SCORE_STEP_CAP,
  WASP_OVERFLOW_SCORE_BURST,
  SHRIKE_CLOSE_AIR_RADIUS_FX,
  SHRIKE_CLOSE_AIR_KILL_CAP_BPS,
  SHRIKE_CLOSE_AIR_DOUBLE_RADIUS_FX,
  SHRIKE_CLOSE_AIR_KILL_CAP_MULT,
  CHAKRAM_CATCH_RADIUS_FX,
  CHAKRAM_CATCH_CAP_RAW,
  CHAKRAM_CATCH_SCORE,
  CHAKRAM_CATCH_COOLDOWN_TICKS,
  CHAKRAM_CATCH_SURGE_TICKS,
  CHAKRAM_CATCH_SPEED_BPS,
  CHAKRAM_TEMPO_MAX_STACKS,
  CHAKRAM_TEMPO_DMG_PER_STACK_BPS,
  CHAKRAM_TEMPO_CADENCE_PER_STACK_BPS,
  CHAKRAM_TEMPO_SPEED_PER_STACK_BPS,
  CHAKRAM_TEMPO_DECAY_STEP_TICKS,
} as const;

/* ------------------------------------------------------------------ */
/* Catalog                                                             */
/* ------------------------------------------------------------------ */

/** Canonical Flight Deck order (left → right). */
export const WEAPON_PLANE_ORDER: readonly WeaponId[] = [
  'wpn_seeker',
  'wpn_beam',
  'wpn_spread',
  'wpn_flamer',
  'wpn_flame',
  'wpn_chakram',
];

export const WEAPON_PLANES: Readonly<Record<WeaponId, WeaponPlaneDef>> = {
  wpn_seeker: {
    weaponId: 'wpn_seeker',
    shortKey: 'seeker',
    code: 'VX-5',
    callsign: 'Volt Wasp',
    displayName: 'VX-5 Volt Wasp',
    pillar: 'graze_dodger',
    pillarLabel: 'Graze / Dodger',
    logicalW: 16,
    logicalH: 16,
    halfSpanPx: 8,
    noseOffsetFx: 1_536,
    // v0.8 R1: v7-planes-jets art 29x30 (max over bank frames: x -14/+15, nose -13, tail +17).
    hullHalfWFx: 3_840,
    hullNoseFx: 3_328,
    hullTailFx: 4_352,
    hitboxRadiusFx: 384,
    moveSpeedFx: 704,
    focusSpeedFx: 352,
    grazeRadiusFx: 5_120,
    startBombs: 0,
    maxBombs: 0,
    maxShieldCharges: 1,
    startShieldCharges: 1,
    capacitorRateBonusBps: 0,
    lives: 3,
    chassisRule: 'no_bomb_bay',
    ruleTitle: 'No Bomb Bay',
    ruleSummary:
      'Carries no bombs. Bomb pickups pay +1,500 Score and +20% Capacitor (+3,000 Score if shield-full); every full gauge of shield-full overflow pays a +5,000 Score burst.',
  },
  wpn_beam: {
    weaponId: 'wpn_beam',
    shortKey: 'beam',
    code: 'PL-7',
    callsign: 'Prism Lancer',
    displayName: 'PL-7 Prism Lancer',
    pillar: 'capacitor_sniper',
    pillarLabel: 'Capacitor / Sniper',
    logicalW: 16,
    logicalH: 28,
    halfSpanPx: 8,
    noseOffsetFx: 3_328,
    // v0.8 R1: v7-planes-jets art 23x38 (x -11/+12, nose -17, tail +21).
    hullHalfWFx: 3_072,
    hullNoseFx: 4_352,
    hullTailFx: 5_376,
    hitboxRadiusFx: 448,
    moveSpeedFx: 736,
    focusSpeedFx: 368,
    grazeRadiusFx: 4_096,
    startBombs: 1,
    maxBombs: 2,
    maxShieldCharges: 1,
    startShieldCharges: 1,
    capacitorRateBonusBps: 2_500,
    lives: 3,
    chassisRule: 'overclocked_capacitor',
    ruleTitle: 'Overclocked Capacitor',
    ruleSummary: '+25% Capacitor gain rate from every source.',
  },
  wpn_spread: {
    weaponId: 'wpn_spread',
    shortKey: 'spread',
    code: 'FS-2',
    callsign: 'Cyan Shrike',
    displayName: 'FS-2 Cyan Shrike',
    pillar: 'mobility_skirmisher',
    pillarLabel: 'Mobility / Skirmisher',
    logicalW: 26,
    logicalH: 16,
    halfSpanPx: 13,
    noseOffsetFx: 1_280,
    // v0.8 R1: v7-planes-jets art 37x27 (max over bank frames: x -18/+19, nose -13, tail +14).
    hullHalfWFx: 4_864,
    hullNoseFx: 3_328,
    hullTailFx: 3_584,
    hitboxRadiusFx: 448,
    moveSpeedFx: 784,
    focusSpeedFx: 392,
    grazeRadiusFx: 4_096,
    startBombs: 1,
    maxBombs: 2,
    maxShieldCharges: 1,
    startShieldCharges: 1,
    capacitorRateBonusBps: 0,
    lives: 3,
    chassisRule: 'close_air_support',
    ruleTitle: 'Close Air Support',
    ruleSummary: 'Non-boss air and ground kills within 144 px pay ×1.5 kill Capacitor (×2 within 64 px).',
  },
  wpn_flamer: {
    weaponId: 'wpn_flamer',
    shortKey: 'flamer',
    code: 'MK-I',
    callsign: 'Fire Shark',
    displayName: 'MK-I Fire Shark',
    pillar: 'ordnance_classic',
    pillarLabel: 'Ordnance / Classic',
    logicalW: 20,
    logicalH: 22,
    halfSpanPx: 10,
    noseOffsetFx: 2_048,
    // v0.8 R2: v7-planes-props `v8s_plane_flamer_p1_b*` 34x32 (x ±17, nose -16, tail +16).
    hullHalfWFx: 4_352,
    hullNoseFx: 4_096,
    hullTailFx: 4_096,
    hitboxRadiusFx: 512,
    moveSpeedFx: 640,
    focusSpeedFx: 320,
    grazeRadiusFx: 4_096,
    startBombs: 2,
    maxBombs: 3,
    maxShieldCharges: 1,
    startShieldCharges: 1,
    capacitorRateBonusBps: 0,
    lives: 3,
    chassisRule: 'heavy_ordnance_bay',
    ruleTitle: 'Heavy Ordnance Bay',
    ruleSummary: 'The only native 3-bomb chassis: launches with 2 bombs, holds 3.',
  },
  wpn_flame: {
    weaponId: 'wpn_flame',
    shortKey: 'flame',
    code: 'HG-9',
    callsign: 'Iron Bastion',
    displayName: 'HG-9 Iron Bastion',
    pillar: 'armor_brawler',
    pillarLabel: 'Armor / Brawler',
    logicalW: 28,
    logicalH: 26,
    halfSpanPx: 14,
    noseOffsetFx: 2_560,
    // v0.8 R2: v7-planes-props `v8s_plane_flame_p1_b*` 42x37 (max over bank frames: x ±21, nose -19, tail +18; twin props inside).
    hullHalfWFx: 5_376,
    hullNoseFx: 4_864,
    hullTailFx: 4_608,
    hitboxRadiusFx: 576,
    moveSpeedFx: 640,
    focusSpeedFx: 320,
    grazeRadiusFx: 4_608,
    startBombs: 1,
    maxBombs: 2,
    maxShieldCharges: 2,
    startShieldCharges: 2,
    capacitorRateBonusBps: 0,
    lives: 3,
    chassisRule: 'dual_aegis_hull',
    ruleTitle: 'Dual Aegis Hull',
    ruleSummary: 'The only native 2-shield chassis (launches full).',
  },
  wpn_chakram: {
    weaponId: 'wpn_chakram',
    shortKey: 'chakram',
    code: 'KX-6',
    callsign: 'Cobalt Glaive',
    displayName: 'KX-6 Cobalt Glaive',
    pillar: 'tempo_catcher',
    pillarLabel: 'Tempo / Catcher',
    logicalW: 28,
    logicalH: 11,
    halfSpanPx: 14,
    noseOffsetFx: 1_024,
    // v0.8 R3: v7-planes-jets art 33x20 (max over bank frames: x -16/+17, nose -10, tail +10).
    hullHalfWFx: 4_352,
    hullNoseFx: 2_560,
    hullTailFx: 2_560,
    hitboxRadiusFx: 448,
    moveSpeedFx: 752,
    focusSpeedFx: 376,
    grazeRadiusFx: 4_608,
    startBombs: 1,
    maxBombs: 2,
    maxShieldCharges: 1,
    startShieldCharges: 1,
    capacitorRateBonusBps: 0,
    lives: 3,
    chassisRule: 'kinetic_catch',
    ruleTitle: 'Kinetic Catch',
    ruleSummary: 'Blades return straight to your apex spot; catching core blades within 18 px stacks Tempo (up to 5×: +25% dmg, +10% rate, +20% speed) + Cap/Score; dropped cores lose Tempo.',
  },
};

export function getWeaponPlane(weaponId: WeaponId): WeaponPlaneDef {
  return WEAPON_PLANES[weaponId];
}
