/**
 * Cosmetic VFX state (ARCHITECTURE §3 "renderer.vfxRng", CORE_DESIGN §8.1).
 *
 * Everything here lives strictly OUTSIDE `WorldState` and is driven by its own isolated
 * `vfxRng` stream (`createRng(runSeed, VFX_RNG_SALT)`), so sparks, shake and explosion
 * jitter can never perturb the deterministic sim or a replay hash. The sim is only ever
 * READ (events ring + optional read-only world lookups).
 *
 * Also hosts the headless Player-Fire Coverage Measurer used by the v0.1b composed
 * readability gate: a pure pixel-mask rasterizer of the exact `L4_PlayerFire` footprint.
 *
 * Zero PixiJS objects are constructed here: safe for headless Vitest.
 */
import { FX_SCALE, RESCUE_BEACON_FULL_TICKS, SHATTER_PULSE_R_FX } from '@sim/constants';
import { VFX_RNG_SALT, createRng, nextU32, type RngState } from '@sim/math/rng';
import type { SimEvent, SimEventRing, SimEventSize } from '@sim/state/events';
import type { PlayerShotSlot } from '@sim/state/pools';
import type { PlayerState, WorldState } from '@sim/state/world';
import { ArcadeBannerSystem } from './arcadeBanners';
import { getBombFlashMaxAlpha, getShakeMultiplier, type ScreenShakeMode } from './filters';
import { VictoryDanceController } from './victoryDance';
import {
  ENEMY,
  FX,
  HUD,
  ORDNANCE,
  PICKUP,
  PLAYER_FIRE_MAX_COVERAGE,
  PLAYER_FIRE_MAX_COVERAGE_PX,
  PLAYFIELD_H,
  PLAYFIELD_W,
  POWER,
  RENDER_H,
  RENDER_SCALE,
  RENDER_W,
  V03_LIVING,
  V04_PRESENTATION,
  WEAPON,
  type RenderLayerId,
} from './palette';
import {
  ENEMY_MUZZLE_MAX_TICKS,
  HUSK_SMOKE_MAX_ALPHA,
  LivingWorldSystem,
  type CasingFx,
  type DebrisFx,
  type DebrisKind,
  type EnemyMuzzleFlashFx,
  type LivingWorldVfxSink,
  type SmokePuffFx,
  type SteamArcFx,
  type SteamArcKind,
  type WaterFx,
  type WaterFxKind,
} from './livingWorld';
import { coreSpritePixelScale, coreSpriteSize, type RawBakedSprite, type SpriteId } from './sprites/proceduralBakery';
import type { TerrainSurfaceSampler } from './terrain/types';

export type {
  CasingFx,
  DebrisFx,
  DebrisKind,
  EnemyMuzzleFlashFx,
  SmokePuffFx,
  SteamArcFx,
  SteamArcKind,
  WaterFx,
  WaterFxKind,
};

// ─────────────────────────────────────────────────────────────────────────────
// Runtime overlay colours (everything the renderer draws procedurally, not baked)
// ─────────────────────────────────────────────────────────────────────────────

export interface RuntimeColor {
  readonly color: number;
  readonly layer: RenderLayerId;
}

/**
 * Every colour the renderer/VFX draws at runtime (rings, sparks, callouts, overlays).
 * Audited by `readability.test.ts` against the Palette Law (never the magenta band).
 */
export const RUNTIME_COLORS = {
  spark: { color: FX.spark, layer: 'L5_ExplosionsPickups' },
  sparkHot: { color: FX.flashCream, layer: 'L5_ExplosionsPickups' },
  sparkEmber: { color: FX.fireOrange, layer: 'L5_ExplosionsPickups' },
  grazeSpark: { color: HUD.graze, layer: 'L5_ExplosionsPickups' },
  bombRing: { color: FX.ring, layer: 'L5_ExplosionsPickups' },
  bombRingWarm: { color: FX.ringWarm, layer: 'L5_ExplosionsPickups' },
  bombFlash: { color: FX.flashWhite, layer: 'L5_ExplosionsPickups' },
  hitFlash: { color: FX.flashWhite, layer: 'L3_AirUnits' },
  beaconRing: { color: PICKUP.beaconRing, layer: 'L5_ExplosionsPickups' },
  beaconRingDark: { color: PICKUP.beaconRingDark, layer: 'L5_ExplosionsPickups' },
  warheadPulse: { color: ORDNANCE.warhead, layer: 'L5_ExplosionsPickups' },
  warheadFlash: { color: ORDNANCE.warheadFlash, layer: 'L5_ExplosionsPickups' },
  coreGlow: { color: FX.fireYellow, layer: 'L2_GroundUnits' },
  shieldHalo: { color: HUD.shatter, layer: 'L7_PlayerHitboxes' },
  shatterRing: { color: HUD.shatter, layer: 'L8_InWorldHUD' },
  shatterCore: { color: HUD.shatterCore, layer: 'L8_InWorldHUD' },
  flakWarning: { color: ENEMY.warnRed, layer: 'L5_ExplosionsPickups' },
  flakWarningHi: { color: ENEMY.hazard, layer: 'L5_ExplosionsPickups' },
  flakBurn: { color: FX.fireOrange, layer: 'L5_ExplosionsPickups' },
  calloutScore: { color: FX.flashCream, layer: 'L8_InWorldHUD' },
  calloutExtend: { color: PICKUP.beaconRing, layer: 'L8_InWorldHUD' },
  calloutShield: { color: HUD.shatter, layer: 'L8_InWorldHUD' },
  calloutDismantle: { color: FX.fireYellow, layer: 'L8_InWorldHUD' },
  calloutWarning: { color: ENEMY.warnRed, layer: 'L8_InWorldHUD' },
  calloutOutline: { color: HUD.pipOutline, layer: 'L8_InWorldHUD' },
  latencyMarker: { color: 0xffffff, layer: 'L8_InWorldHUD' },
  debugReadout: { color: HUD.graze, layer: 'L8_InWorldHUD' },
  // v0.2 weapon-tinted hit sparks, Shark Fire cap embers & power escalation payoff
  sparkSpread: { color: WEAPON.spread.bright, layer: 'L5_ExplosionsPickups' },
  sparkFlame: { color: WEAPON.flame.core, layer: 'L5_ExplosionsPickups' },
  sparkBeam: { color: WEAPON.beam.core, layer: 'L5_ExplosionsPickups' },
  sparkBeamHot: { color: WEAPON.beam.hot, layer: 'L5_ExplosionsPickups' },
  flameEmber: { color: WEAPON.flame.mid, layer: 'L5_ExplosionsPickups' },
  flameEmberHot: { color: WEAPON.flame.core, layer: 'L5_ExplosionsPickups' },
  powerRing: { color: POWER.gold, layer: 'L5_ExplosionsPickups' },
  powerRingHi: { color: POWER.goldHi, layer: 'L5_ExplosionsPickups' },
  levelRingEmerald: { color: POWER.emerald, layer: 'L5_ExplosionsPickups' },
  levelRingEmeraldHi: { color: POWER.emeraldHi, layer: 'L5_ExplosionsPickups' },
  maxAura: { color: POWER.gold, layer: 'L5_ExplosionsPickups' },
  powerSpark: { color: POWER.goldHi, layer: 'L5_ExplosionsPickups' },
  powerDownSpark: { color: POWER.calloutDown, layer: 'L5_ExplosionsPickups' },
  calloutPower: { color: POWER.calloutPower, layer: 'L5_ExplosionsPickups' },
  calloutLevel: { color: POWER.calloutLevel, layer: 'L5_ExplosionsPickups' },
  calloutMax: { color: POWER.calloutMax, layer: 'L5_ExplosionsPickups' },
  calloutDown: { color: POWER.calloutDown, layer: 'L5_ExplosionsPickups' },
  wingPip: { color: POWER.pip, layer: 'L3_AirUnits' },
  wingPipHi: { color: POWER.pipHi, layer: 'L3_AirUnits' },
  wingGold: { color: POWER.gold, layer: 'L3_AirUnits' },
  wingGoldHi: { color: POWER.goldHi, layer: 'L3_AirUnits' },
  levelFlash: { color: FX.flashWhite, layer: 'L3_AirUnits' },
  droneFocusGlow: { color: POWER.emeraldHi, layer: 'L3_AirUnits' },
  empRing: { color: WEAPON.spread.bright, layer: 'L5_ExplosionsPickups' },
  empRingCore: { color: WEAPON.spread.core, layer: 'L5_ExplosionsPickups' },
  // v0.3 living-world runtime colours (strictly non-L6, Palette Law audited)
  smokeDeep: { color: V03_LIVING.smokeDeep, layer: 'L1_GroundFX' },
  smokeMid: { color: V03_LIVING.smokeMid, layer: 'L1_GroundFX' },
  smokeSoft: { color: V03_LIVING.smokeSoft, layer: 'L1_GroundFX' },
  geyserBase: { color: V03_LIVING.geyserBase, layer: 'L5_ExplosionsPickups' },
  geyserMid: { color: V03_LIVING.geyserMid, layer: 'L5_ExplosionsPickups' },
  geyserFoam: { color: V03_LIVING.geyserFoam, layer: 'L5_ExplosionsPickups' },
  slagBase: { color: V03_LIVING.slagBase, layer: 'L5_ExplosionsPickups' },
  slagMid: { color: V03_LIVING.slagMid, layer: 'L5_ExplosionsPickups' },
  slagFoam: { color: V03_LIVING.slagFoam, layer: 'L5_ExplosionsPickups' },
  casingDark: { color: V03_LIVING.casingDark, layer: 'L5_ExplosionsPickups' },
  casingMid: { color: V03_LIVING.casingMid, layer: 'L5_ExplosionsPickups' },
  casingGlint: { color: V03_LIVING.casingGlint, layer: 'L5_ExplosionsPickups' },
  arcOuter: { color: V03_LIVING.arcOuter, layer: 'L5_ExplosionsPickups' },
  arcCore: { color: V03_LIVING.arcCore, layer: 'L5_ExplosionsPickups' },
  steamShadow: { color: V03_LIVING.steamShadow, layer: 'L5_ExplosionsPickups' },
  steamMid: { color: V03_LIVING.steamMid, layer: 'L5_ExplosionsPickups' },
  steamLight: { color: V03_LIVING.steamLight, layer: 'L5_ExplosionsPickups' },
  contrail: { color: V03_LIVING.contrail, layer: 'L3_AirUnits' },
  contactShadow: { color: V03_LIVING.huskDark, layer: 'L1_GroundFX' },
  airShadow: { color: V03_LIVING.huskDark, layer: 'L2_GroundUnits' },
  ricochetSpark: { color: ENEMY.steelHi, layer: 'L5_ExplosionsPickups' },
  ricochetHot: { color: FX.flashWhite, layer: 'L5_ExplosionsPickups' },
  enemyMuzzleFlash: { color: FX.fireOrange, layer: 'L5_ExplosionsPickups' },
  enemyMuzzleCore: { color: FX.fireYellow, layer: 'L5_ExplosionsPickups' },
  debrisSteel: { color: V03_LIVING.bridgeLight, layer: 'L5_ExplosionsPickups' },
  debrisArmor: { color: V03_LIVING.huskRim, layer: 'L5_ExplosionsPickups' },
  bossImplosionRing: { color: FX.flashCream, layer: 'L5_ExplosionsPickups' },
  // v0.4 5-weapon hit sparks, arcade banners, boss hazards, Aegis Electric Cobalt & victory choreography
  sparkSeeker: { color: WEAPON.seeker.bright, layer: 'L5_ExplosionsPickups' },
  sparkSeekerHot: { color: WEAPON.seeker.hot, layer: 'L5_ExplosionsPickups' },
  sparkRail: { color: WEAPON.rail.bright, layer: 'L5_ExplosionsPickups' },
  sparkRailHot: { color: WEAPON.rail.hot, layer: 'L5_ExplosionsPickups' },
  bannerBg: { color: V04_PRESENTATION.bannerBg, layer: 'L8_InWorldHUD' },
  bannerBorder: { color: V04_PRESENTATION.bannerBorder, layer: 'L8_InWorldHUD' },
  warningVermilion: { color: V04_PRESENTATION.warningVermilion, layer: 'L8_InWorldHUD' },
  warningVermilionDark: { color: V04_PRESENTATION.warningVermilionDark, layer: 'L8_InWorldHUD' },
  warningAmber: { color: V04_PRESENTATION.warningAmber, layer: 'L8_InWorldHUD' },
  warningText: { color: V04_PRESENTATION.warningText, layer: 'L8_InWorldHUD' },
  cautionAmber: { color: V04_PRESENTATION.cautionAmber, layer: 'L5_ExplosionsPickups' },
  cautionDark: { color: V04_PRESENTATION.cautionDark, layer: 'L5_ExplosionsPickups' },
  sectorCyan: { color: V04_PRESENTATION.sectorCyan, layer: 'L5_ExplosionsPickups' },
  sectorGold: { color: V04_PRESENTATION.sectorGold, layer: 'L5_ExplosionsPickups' },
  phaseAmber: { color: V04_PRESENTATION.phaseAmber, layer: 'L5_ExplosionsPickups' },
  clearGold: { color: V04_PRESENTATION.clearGold, layer: 'L8_InWorldHUD' },
  clearCream: { color: V04_PRESENTATION.clearCream, layer: 'L8_InWorldHUD' },
  pomGold: { color: V04_PRESENTATION.pomGold, layer: 'L5_ExplosionsPickups' },
  pomLime: { color: V04_PRESENTATION.pomLime, layer: 'L5_ExplosionsPickups' },
  mortarRing: { color: V04_PRESENTATION.mortarRing, layer: 'L5_ExplosionsPickups' },
  mortarCore: { color: V04_PRESENTATION.mortarCore, layer: 'L5_ExplosionsPickups' },
  mortarFill: { color: V04_PRESENTATION.mortarFill, layer: 'L5_ExplosionsPickups' },
  slagWarning: { color: V04_PRESENTATION.slagWarning, layer: 'L5_ExplosionsPickups' },
  slagGlow: { color: V04_PRESENTATION.slagGlow, layer: 'L5_ExplosionsPickups' },
  slagHot: { color: V04_PRESENTATION.slagHot, layer: 'L5_ExplosionsPickups' },
  cryoRing: { color: V04_PRESENTATION.cryoRing, layer: 'L5_ExplosionsPickups' },
  cryoFill: { color: V04_PRESENTATION.cryoFill, layer: 'L5_ExplosionsPickups' },
  cryoFrost: { color: V04_PRESENTATION.cryoFrost, layer: 'L3_AirUnits' },
  tetherOuter: { color: V04_PRESENTATION.tetherOuter, layer: 'L5_ExplosionsPickups' },
  tetherCore: { color: V04_PRESENTATION.tetherCore, layer: 'L5_ExplosionsPickups' },
  windStreak: { color: V04_PRESENTATION.windStreak, layer: 'L2_GroundUnits' },
  aegisCobalt: { color: V04_PRESENTATION.aegisCobalt, layer: 'L5_ExplosionsPickups' },
  aegisCobaltHi: { color: V04_PRESENTATION.aegisCobaltHi, layer: 'L5_ExplosionsPickups' },
  victoryGold: { color: V04_PRESENTATION.victoryGold, layer: 'L3_AirUnits' },
  victoryGoldHot: { color: V04_PRESENTATION.victoryGoldHot, layer: 'L3_AirUnits' },
  machRing: { color: V04_PRESENTATION.machRing, layer: 'L5_ExplosionsPickups' },
} as const satisfies Record<string, RuntimeColor>;

// ─────────────────────────────────────────────────────────────────────────────
// Player-fire render samples (shared by the renderer AND the coverage measurer)
// ─────────────────────────────────────────────────────────────────────────────

export interface PlayerShotRenderSample {
  readonly spriteId: SpriteId;
  readonly pilot: 0 | 1;
  /** Interpolated anchor position (playfield px, float). */
  readonly x: number;
  readonly y: number;
  readonly scaleX: number;
  readonly scaleY: number;
  /**
   * Highest on-screen row (playfield px, integer) the drawn sprite may reach: the sim's
   * hard range cap (`SHARK_FIRE_MAX_EDGE_FX`, 250 px) measured from the shot's muzzle
   * origin. `-Infinity` when the shot has no hard range cap.
   */
  readonly minTop: number;
  /**
   * Lowest on-screen row (playfield px, integer, exclusive bottom edge) the drawn sprite may
   * reach. Emerald Beam segments are clipped at the muzzle nose (`floor(originY) -
   * MUZZLE_NOSE_DY`) so no beam pixel ever draws through the fuselage or behind the tail,
   * at any interpolation alpha. `null` when the shot is not nose-anchored.
   */
  readonly maxBottom: number | null;
  /** Optional rotation in radians (0 for axis-aligned shots; used by oriented L4 `fx_arc_bolt` chains). */
  readonly rotation?: number;
}

type MutableSample = { -readonly [K in keyof PlayerShotRenderSample]: PlayerShotRenderSample[K] };

export interface ScreenRect {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

export interface MutableScreenRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

/**
 * Flame plumes widen as they travel (tapered Shark Fire), reaching 1.35× width at the range
 * cap (v0.2: 3→6 plumes per volley, so the per-plume growth is kept tight for the 2P budget).
 * The drawn leading edge is still clamped to the sim's hard range cap (see `shotScreenRect`).
 */
export const FLAME_PLUME_GROWTH_X = 0.35;
export const FLAME_PLUME_GROWTH_Y = 0.25;

type Tier = 1 | 2 | 3 | 4 | 5 | 6;

function tierOf(level: number): Tier {
  if (level >= 6) return 6;
  if (level === 5) return 5;
  if (level === 4) return 4;
  if (level === 3) return 3;
  if (level === 2) return 2;
  return 1;
}

const SPREAD_CENTER_IDS: Readonly<Record<Tier, SpriteId>> = {
  1: 'shot_spread_lv1',
  2: 'shot_spread_lv2',
  3: 'shot_spread_lv3',
  4: 'shot_spread_lv4',
  5: 'shot_spread_lv5',
  6: 'shot_spread_lv6',
};
const SPREAD_SIDE_IDS: Readonly<Record<Tier, SpriteId>> = {
  1: 'shot_spread_lv1_side',
  2: 'shot_spread_lv2_side',
  3: 'shot_spread_lv3_side',
  4: 'shot_spread_lv4_side',
  5: 'shot_spread_lv5_side',
  6: 'shot_spread_lv6_side',
};
const FLAME_IDS: Readonly<Record<Tier, SpriteId>> = {
  1: 'shot_flame_lv1',
  2: 'shot_flame_lv2',
  3: 'shot_flame_lv3',
  4: 'shot_flame_lv4',
  5: 'shot_flame_lv5',
  6: 'shot_flame_lv6',
};
const BACKDRAFT_IDS: Readonly<Record<Tier, SpriteId>> = {
  1: 'shot_flame_backdraft_lv1',
  2: 'shot_flame_backdraft_lv2',
  3: 'shot_flame_backdraft_lv3',
  4: 'shot_flame_backdraft_lv4',
  5: 'shot_flame_backdraft_lv5',
  6: 'shot_flame_backdraft_lv6',
};
const BEAM_IDS: Readonly<Record<Tier, SpriteId>> = {
  1: 'shot_beam_lv1',
  2: 'shot_beam_lv2',
  3: 'shot_beam_lv3',
  4: 'shot_beam_lv4',
  5: 'shot_beam_lv5',
  6: 'shot_beam_lv6',
};
const SEEKER_IDS: Readonly<Record<Tier, SpriteId>> = {
  1: 'shot_seeker_lv1',
  2: 'shot_seeker_lv2',
  3: 'shot_seeker_lv3',
  4: 'shot_seeker_lv4',
  5: 'shot_seeker_lv5',
  6: 'shot_seeker_lv6',
};
const SEEKER_NEEDLE_IDS: Readonly<Record<Tier, SpriteId>> = {
  1: 'shot_seeker_needle_lv1',
  2: 'shot_seeker_needle_lv2',
  3: 'shot_seeker_needle_lv3',
  4: 'shot_seeker_needle_lv4',
  5: 'shot_seeker_needle_lv5',
  6: 'shot_seeker_needle_lv6',
};
const RAIL_IDS: Readonly<Record<Tier, SpriteId>> = {
  1: 'shot_rail_lv1',
  2: 'shot_rail_lv2',
  3: 'shot_rail_lv3',
  4: 'shot_rail_lv4',
  5: 'shot_rail_lv5',
  6: 'shot_rail_lv6',
};
const RAIL_DART_IDS: Readonly<Record<Tier, SpriteId>> = {
  1: 'shot_rail_dart_lv1',
  2: 'shot_rail_dart_lv2',
  3: 'shot_rail_dart_lv3',
  4: 'shot_rail_dart_lv4',
  5: 'shot_rail_dart_lv5',
  6: 'shot_rail_dart_lv6',
};

/** Emerald Beam outer wing emitter threshold (`radiusFx <= 768` at Lv 1–3, `<= 512` at Lv 4–6). */
export const BEAM_WING_MAX_RADIUS_FX = 768;
export const BEAM_WING_MAX_RADIUS_FX_LV4 = 512;
/** Lv 4–6 core lane threshold (`radiusFx >= 1024`; inner `768` lanes stay slim `shot_beam_lv1` = 5 px so 7-lane Lv 6 stays `<= 38 px`/pilot). */
export const BEAM_LV4_CORE_MIN_RADIUS_FX = 1024;
/** Escort Cobalt Rail dart threshold (`hitboxRadiusFx <= 640`). */
export const RAIL_DART_MAX_RADIUS_FX = 640;

function pilotHasHammer(
  pilots: readonly Readonly<Pick<PlayerState, 'hammers'>>[] | undefined,
  pilot: 0 | 1,
  weaponId: PlayerShotSlot['weaponId'],
  hammerId: string,
): boolean {
  const p = pilots?.[pilot];
  if (!p?.hammers || p.hammers.length === 0) return false;
  for (let i = 0; i < p.hammers.length; i++) {
    const h = p.hammers[i]!;
    if (h.weaponId === weaponId && h.hammerId === hammerId) return true;
  }
  return false;
}

/** Sprite drawn for a player shot (wingman compact routing FIRST, then Hammer/legacy variant & Lv 1–6 tier). */
export function playerShotSpriteId(
  shot: Readonly<PlayerShotSlot>,
  pilots?: readonly Readonly<Pick<PlayerState, 'hammers'>>[],
): SpriteId {
  // Check `shot.isWingman` FIRST so wingman shots always use compact `<= 10×12` sprites
  // regardless of the pilot's active primary weapon (`wpn_flame` / `wpn_beam` / `wpn_spread` / `wpn_seeker` / `wpn_rail`).
  if (shot.isWingman) {
    return shot.homingTargetUid >= 0 || shot.retargetTimerTicks > 0
      ? 'shot_wingman_missile'
      : 'shot_wingman_dart';
  }
  const tier = tierOf(shot.weaponLevel);
  switch (shot.weaponId) {
    case 'wpn_flame': {
      const hasBackdraft =
        pilotHasHammer(pilots, shot.pilot, 'wpn_flame', 'ham1_flame_backdraft') ||
        shot.evolutionId === 'evol_flame_backdraft';
      if (hasBackdraft) return BACKDRAFT_IDS[tier];
      // Lv 3: 2-frame flickering wide ribbon.
      if (tier === 3) return ((shot.ageTicks >> 1) & 1) === 0 ? 'shot_flame_lv3' : 'shot_flame_lv3_alt';
      return FLAME_IDS[tier];
    }
    case 'wpn_beam': {
      if (shot.isArc) return 'shot_beam_arc';
      const wingMaxRadius = tier >= 4 ? BEAM_WING_MAX_RADIUS_FX_LV4 : BEAM_WING_MAX_RADIUS_FX;
      if (shot.radiusFx <= wingMaxRadius) {
        return 'shot_beam_wing';
      }
      // Lv 4–6 inner flanking lanes (`radiusFx = 768`) stay slim (`shot_beam_lv1` = 5 px logical) so 7-lane Lv 6 stays <= 38 px/pilot!
      if (tier >= 4 && shot.radiusFx < BEAM_LV4_CORE_MIN_RADIUS_FX) {
        return 'shot_beam_lv1';
      }
      const hasRailbeam =
        pilotHasHammer(pilots, shot.pilot, 'wpn_beam', 'ham1_beam_railbeam') ||
        shot.evolutionId === 'evol_beam_pierce';
      if (hasRailbeam) return 'shot_beam_rail';
      return BEAM_IDS[tier];
    }
    case 'wpn_spread':
      if (shot.isShrapnel) return 'shot_spread_flak';
      return shot.vx === 0 ? SPREAD_CENTER_IDS[tier] : SPREAD_SIDE_IDS[tier];
    case 'wpn_seeker': {
      const isHoming = shot.turnRateAng > 0 || shot.homingTargetUid >= 0 || shot.vx !== 0;
      return isHoming ? SEEKER_IDS[tier] : SEEKER_NEEDLE_IDS[tier];
    }
    case 'wpn_rail':
      if (shot.isHyperSabot) return 'shot_rail_hyper';
      if (shot.radiusFx > 0 && shot.radiusFx <= RAIL_DART_MAX_RADIUS_FX) return RAIL_DART_IDS[tier];
      return RAIL_IDS[tier];
  }
}

/** True when a Shark Fire plume's drawn leading edge is pinned at the 250 px range cap. */
export function isFlameTipFrame(sample: Readonly<PlayerShotRenderSample>): boolean {
  if (!Number.isFinite(sample.minTop)) return false;
  // Normalize sprite height by its pixelScale (Core-only cached metadata; never triggers buildAllSprites).
  const logicalH = coreSpriteSize(sample.spriteId).height / coreSpritePixelScale(sample.spriteId);
  const h = Math.max(1, Math.round(logicalH * sample.scaleY));
  return Math.round(sample.y - 0.5 * h) < sample.minTop;
}

function writeSample(
  out: PlayerShotRenderSample[],
  n: number,
  spriteId: SpriteId,
  pilot: 0 | 1,
  x: number,
  y: number,
  scaleX: number,
  scaleY: number,
  minTop: number,
  maxBottom: number | null = null,
  rotation = 0,
): MutableSample {
  let sample = out[n] as MutableSample | undefined;
  if (!sample) {
    sample = { spriteId, pilot, x, y, scaleX, scaleY, minTop, maxBottom, rotation };
    out[n] = sample;
  }
  sample.spriteId = spriteId;
  sample.pilot = pilot;
  sample.x = x;
  sample.y = y;
  sample.scaleX = scaleX;
  sample.scaleY = scaleY;
  sample.minTop = minTop;
  sample.maxBottom = maxBottom;
  sample.rotation = rotation;
  return sample;
}

/** Fill `out` with one render sample per active player shot (reuses `out`'s objects). */
export function samplePlayerShots(
  slots: readonly Readonly<PlayerShotSlot>[],
  alpha: number,
  out: PlayerShotRenderSample[] = [],
  pilots?: readonly Readonly<Pick<PlayerState, 'hammers'>>[],
): PlayerShotRenderSample[] {
  const a = Math.min(1, Math.max(0, alpha));
  let n = 0;
  for (const s of slots) {
    if (!s.active) continue;
    const xFx = s.x - s.vx * (1 - a);
    const yFx = s.y - s.vy * (1 - a);
    let scaleX = 1;
    let scaleY = 1;
    // Wingman shots are strictly exempt from FLAME_PLUME_GROWTH, flame tip-swap, range-cap clamp, and beam nose-clip.
    const isWingman = s.isWingman;
    // Leading-edge wall: the sim pins `y - radius` at `originY - hardRangeCapFx`, so the
    // drawn plume may never reach above that row either (ceil = stay on the muzzle side).
    const minTop = !isWingman && s.hardRangeCapFx > 0 ? Math.ceil((s.originY - s.hardRangeCapFx) / FX_SCALE) : -Infinity;
    if (!isWingman && s.weaponId === 'wpn_flame') {
      const range = s.hardRangeCapFx > 0 ? s.hardRangeCapFx : s.rangeFx;
      const t = range > 0 ? Math.min(1, Math.hypot(xFx - s.originX, yFx - s.originY) / range) : 0;
      scaleX = 1 + FLAME_PLUME_GROWTH_X * t;
      scaleY = 1 + FLAME_PLUME_GROWTH_Y * t;
    }
    // Nose anchor: Emerald Beam segments never draw below the muzzle nose they were fired
    // from (symmetric to the Shark Fire `minTop` wall), so no beam pixel crosses the fuselage.
    const maxBottom = !isWingman && s.weaponId === 'wpn_beam' && !s.isArc ? Math.floor(s.originY / FX_SCALE) - MUZZLE_NOSE_DY : null;
    // Nose-rotate Volt-Seeker projectiles, homing wingman missiles, and angled ricochet rounds along velocity vector.
    let rotation = 0;
    const isHomingMissile = isWingman && (s.homingTargetUid >= 0 || s.retargetTimerTicks > 0);
    const isSeeker = !isWingman && s.weaponId === 'wpn_seeker';
    const isRicochet = !isWingman && s.ricochetRemaining > 0 && s.vx !== 0;
    if ((isSeeker || isHomingMissile || isRicochet) && (s.vx !== 0 || s.vy !== 0)) {
      const r = Math.atan2(s.vy, s.vx) + Math.PI / 2;
      rotation = Math.abs(r) < 1e-4 ? 0 : r;
    }
    const sample = writeSample(
      out,
      n,
      playerShotSpriteId(s, pilots),
      s.pilot,
      xFx / FX_SCALE,
      yFx / FX_SCALE,
      scaleX,
      scaleY,
      minTop,
      maxBottom,
      rotation,
    );
    // Range-cap burst-out: a plume whose leading edge reaches the cap swaps to the fiery
    // 2-frame crown instead of being squashed against the wall.
    if (!isWingman && s.weaponId === 'wpn_flame' && isFlameTipFrame(sample)) {
      sample.spriteId = ((s.uid + s.ageTicks) & 1) === 0 ? 'shot_flame_tip_0' : 'shot_flame_tip_1';
    }
    n++;
  }
  out.length = n;
  return out;
}

/** Muzzle flare sprite per weapon family (all 5 weapons). */
export const MUZZLE_SPRITES = {
  spread: 'fx_muzzle_spread',
  flame: 'fx_muzzle_flame',
  beam: 'fx_muzzle_beam',
  seeker: 'fx_muzzle_seeker',
  rail: 'fx_muzzle_rail',
} as const satisfies Record<string, SpriteId>;
export type MuzzleKind = keyof typeof MUZZLE_SPRITES;
/** Flare lifetime (ticks): Spread/Seeker 2, Shark Fire / Beam / Rail 3. */
export const MUZZLE_TICKS: Readonly<Record<MuzzleKind, number>> = { spread: 2, flame: 3, beam: 3, seeker: 2, rail: 3 };
/** Flares sit bottom-anchored just above the ship centre, over the nose. */
export const MUZZLE_NOSE_DY = 8;

/**
 * Append one muzzle-flare sample per pilot with a live flare, anchored to the pilot's
 * interpolated position, after the `count` shot samples already in `out`. Flares live in
 * the SAME `L4_PlayerFire` RenderTexture as the shots, so they count toward coverage.
 */
export function appendMuzzleSamples(
  vfx: Readonly<Pick<VfxSystem, 'muzzles'>>,
  world: Readonly<Pick<WorldState, 'players'>>,
  alpha: number,
  out: PlayerShotRenderSample[],
): PlayerShotRenderSample[] {
  const a = Math.min(1, Math.max(0, alpha));
  let n = out.length;
  for (const m of vfx.muzzles) {
    if (!m.active) continue;
    const p = world.players[m.pilot];
    if (!p || !p.active || (p.status !== 'Alive' && p.status !== 'PendingDeathbomb')) continue;
    const x = Math.round((p.prevX + (p.x - p.prevX) * a) / FX_SCALE);
    const y = Math.round((p.prevY + (p.y - p.prevY) * a) / FX_SCALE) - MUZZLE_NOSE_DY;
    writeSample(out, n, MUZZLE_SPRITES[m.kind], m.pilot, x, y, 1, 1, -Infinity);
    n++;
  }
  out.length = n;
  return out;
}

/**
 * Append oriented `fx_arc_bolt` samples (`<= 6` active/pilot, `4t` TTL) into the SAME
 * `L4_PlayerFire` RenderTexture and coverage measurer as primary shots & muzzle flares.
 */
export function appendArcBoltSamples(
  vfx: Readonly<Pick<VfxSystem, 'arcBolts'>>,
  out: PlayerShotRenderSample[],
): PlayerShotRenderSample[] {
  let n = out.length;
  const logicalH = coreSpriteSize('fx_arc_bolt').height / coreSpritePixelScale('fx_arc_bolt');
  for (const b of vfx.arcBolts) {
    if (!b.active) continue;
    const dx = b.toX - b.fromX;
    const dy = b.toY - b.fromY;
    const len = Math.max(8, Math.hypot(dx, dy));
    const mx = (b.fromX + b.toX) * 0.5;
    const my = (b.fromY + b.toY) * 0.5;
    const rot = Math.atan2(dy, dx) - Math.PI / 2;
    const scaleY = len / Math.max(1, logicalH);
    writeSample(out, n, 'fx_arc_bolt', b.pilot, mx, my, 1, scaleY, -Infinity, null, rot);
    n++;
  }
  out.length = n;
  return out;
}

/**
 * Zero-GC variant of `shotScreenRect`: writes the integer logical destination rect of `sample`
 * directly into `out` and returns `out`.
 *
 * Range-capped plumes are compressed against `sample.minTop` (bottom edge kept), so the
 * drawn leading edge never extends past the sim's hard range cap from the muzzle.
 * Nose-anchored beam segments are cut at `sample.maxBottom` (top edge kept); a segment
 * entirely below its nose returns a zero-size rect (hidden).
 */
export function shotScreenRectInto(
  sample: PlayerShotRenderSample,
  spriteW: number,
  spriteH: number,
  anchorX: number,
  anchorY: number,
  pixelScale: 1 | 2,
  out: MutableScreenRect,
): MutableScreenRect {
  const logicalW = spriteW / pixelScale;
  const logicalH = spriteH / pixelScale;
  const width = Math.max(1, Math.round(logicalW * sample.scaleX));
  let height = Math.max(1, Math.round(logicalH * sample.scaleY));
  let top = Math.round(sample.y - anchorY * height);
  if (top < sample.minTop) {
    height = Math.max(1, top + height - sample.minTop);
    top = sample.minTop;
  }
  if (sample.maxBottom !== null && top + height > sample.maxBottom) {
    height = sample.maxBottom - top;
    if (height <= 0) {
      out.left = Math.round(sample.x - anchorX * width);
      out.top = sample.maxBottom;
      out.width = 0;
      out.height = 0;
      return out;
    }
  }
  out.left = Math.round(sample.x - anchorX * width);
  out.top = top;
  out.width = width;
  out.height = height;
  return out;
}

/**
 * Integer destination rect of a sample. The renderer places each L4 sprite with anchor 0
 * at `(left, top)` and size `width × height`, so this IS the on-screen footprint (also
 * rasterized by `measurePlayerVfxCoverage`).
 */
export function shotScreenRect(
  sample: PlayerShotRenderSample,
  spriteW: number,
  spriteH: number,
  anchorX: number,
  anchorY: number,
  pixelScale: 1 | 2 = 1,
): ScreenRect {
  return shotScreenRectInto(sample, spriteW, spriteH, anchorX, anchorY, pixelScale, {
    left: 0,
    top: 0,
    width: 0,
    height: 0,
  });
}

/** Native `540×720` (`RENDER_W × RENDER_H`) destination rect matching `shotScreenRect` identically. */
export function shotRenderRect(
  sample: PlayerShotRenderSample,
  spriteW: number,
  spriteH: number,
  anchorX: number,
  anchorY: number,
  pixelScale: 1 | 2 = 1,
): ScreenRect {
  const out = shotScreenRectInto(sample, spriteW, spriteH, anchorX, anchorY, pixelScale, {
    left: 0,
    top: 0,
    width: 0,
    height: 0,
  });
  out.left *= RENDER_SCALE;
  out.top *= RENDER_SCALE;
  out.width *= RENDER_SCALE;
  out.height *= RENDER_SCALE;
  return out;
}

// ─────────────────────────────────────────────────────────────────────────────
// Headless Player-Fire Coverage Measurer
// ─────────────────────────────────────────────────────────────────────────────

export const PLAYFIELD_AREA_PX = PLAYFIELD_W * PLAYFIELD_H;
export const RENDER_AREA_PX = RENDER_W * RENDER_H;
export const PLAYER_FIRE_MAX_COVERAGE_RENDER_PX = Math.floor(RENDER_AREA_PX * PLAYER_FIRE_MAX_COVERAGE);

export interface CoverageStats {
  readonly coveredPx: number;
  readonly coveredRenderPx: number;
  readonly coverageRatio: number;
  readonly withinBudget: boolean;
}

const coverageMask2x = new Uint8Array(RENDER_AREA_PX);
const rasterRectScratch: MutableScreenRect = { left: 0, top: 0, width: 0, height: 0 };

/**
 * Rasterize the exact `L4_PlayerFire` footprint into either a logical `270 × 360` (`97,200`)
 * or native 2× `540 × 720` (`388,800`) union mask (`1` = lit). Returns the number of lit
 * pixels in that mask's resolution. Shared by the coverage gate and beam continuity tests.
 */
export function rasterizePlayerVfxMask(
  shots: readonly PlayerShotRenderSample[],
  bakedSprites: ReadonlyMap<SpriteId, RawBakedSprite>,
  mask: Uint8Array,
): number {
  mask.fill(0);
  const is2xMask = mask.length === RENDER_AREA_PX;
  const maskW = is2xMask ? RENDER_W : PLAYFIELD_W;
  const maskH = is2xMask ? RENDER_H : PLAYFIELD_H;
  const scaleMul = is2xMask ? RENDER_SCALE : 1;
  let covered = 0;
  for (const shot of shots) {
    const sprite = bakedSprites.get(shot.spriteId);
    if (!sprite) continue;
    const ps = sprite.pixelScale ?? 1;
    const rot = shot.rotation ?? 0;
    if (rot !== 0) {
      const logicalW = sprite.width / ps;
      const logicalH = sprite.height / ps;
      const width = Math.max(1, Math.round(logicalW * shot.scaleX)) * scaleMul;
      const height = Math.max(1, Math.round(logicalH * shot.scaleY)) * scaleMul;
      const cx = shot.x * scaleMul;
      const cy = shot.y * scaleMul;
      const cos = Math.cos(rot);
      const sin = Math.sin(rot);
      const hw = width * 0.5;
      const hh = height * 0.5;
      const boundX = Math.abs(cos) * hw + Math.abs(sin) * hh;
      const boundY = Math.abs(sin) * hw + Math.abs(cos) * hh;
      const x0 = Math.max(0, Math.floor(cx - boundX));
      const y0 = Math.max(0, Math.floor(cy - boundY));
      const x1 = Math.min(maskW, Math.ceil(cx + boundX));
      const y1 = Math.min(maskH, Math.ceil(cy + boundY));
      for (let y = y0; y < y1; y++) {
        const dy = y + 0.5 - cy;
        const dstRow = y * maskW;
        for (let x = x0; x < x1; x++) {
          const dx = x + 0.5 - cx;
          const lx = dx * cos + dy * sin;
          const ly = -dx * sin + dy * cos;
          if (lx < -hw || lx >= hw || ly < -hh || ly >= hh) continue;
          const u = Math.min(sprite.width - 1, Math.max(0, Math.floor(((lx + hw) * sprite.width) / width)));
          const v = Math.min(sprite.height - 1, Math.max(0, Math.floor(((ly + hh) * sprite.height) / height)));
          if ((sprite.rgba[(v * sprite.width + u) * 4 + 3] ?? 0) === 0) continue;
          const di = dstRow + x;
          if (mask[di] === 0) {
            mask[di] = 1;
            covered++;
          }
        }
      }
      continue;
    }
    const r = shotScreenRectInto(shot, sprite.width, sprite.height, sprite.anchorX, sprite.anchorY, ps, rasterRectScratch);
    if (is2xMask) {
      r.left *= RENDER_SCALE;
      r.top *= RENDER_SCALE;
      r.width *= RENDER_SCALE;
      r.height *= RENDER_SCALE;
    }
    if (r.width <= 0 || r.height <= 0) continue;
    const x0 = Math.max(0, r.left);
    const y0 = Math.max(0, r.top);
    const x1 = Math.min(maskW, r.left + r.width);
    const y1 = Math.min(maskH, r.top + r.height);
    for (let y = y0; y < y1; y++) {
      const v = Math.min(sprite.height - 1, Math.floor(((y - r.top + 0.5) * sprite.height) / r.height));
      const srcRow = v * sprite.width;
      const dstRow = y * maskW;
      for (let x = x0; x < x1; x++) {
        const u = Math.min(sprite.width - 1, Math.floor(((x - r.left + 0.5) * sprite.width) / r.width));
        if ((sprite.rgba[(srcRow + u) * 4 + 3] ?? 0) === 0) continue;
        const di = dstRow + x;
        if (mask[di] === 0) {
          mask[di] = 1;
          covered++;
        }
      }
    }
  }
  return covered;
}

/**
 * Rasterize the exact `L4_PlayerFire` footprint into a native `540 × 720` (`RENDER_AREA_PX`)
 * union mask (`1` = lit). Returns the exact number of lit native render pixels.
 */
export function rasterizePlayerVfxMaskNative(
  shots: readonly PlayerShotRenderSample[],
  bakedSprites: ReadonlyMap<SpriteId, RawBakedSprite>,
  mask: Uint8Array = coverageMask2x,
): number {
  if (mask.length !== RENDER_AREA_PX) {
    throw new RangeError(`rasterizePlayerVfxMaskNative: expected mask length ${RENDER_AREA_PX}, got ${mask.length}`);
  }
  return rasterizePlayerVfxMask(shots, bakedSprites, mask);
}

/**
 * Rasterizes every shot's baked sprite (alpha > 0, nearest sampling, matching the GPU)
 * into the native `540×720` union mask for budget decisions — even when all active shots
 * have `pixelScale === 1` — so partial sub-texel coverage at scaled edges is never lost.
 * Reports exact `coveredRenderPx`, exact `coverageRatio`, conservative logical-equivalent
 * `coveredPx = Math.ceil(coveredRenderPx / 4)`, and `withinBudget = coveredRenderPx <= PLAYER_FIRE_MAX_COVERAGE_PX * 4`.
 */
export function measurePlayerVfxCoverage(
  shots: readonly PlayerShotRenderSample[],
  bakedSprites: ReadonlyMap<SpriteId, RawBakedSprite>,
): CoverageStats {
  const coveredRenderPx = rasterizePlayerVfxMaskNative(shots, bakedSprites, coverageMask2x);
  const scaleArea = RENDER_SCALE * RENDER_SCALE;
  return {
    coveredPx: Math.ceil(coveredRenderPx / scaleArea),
    coveredRenderPx,
    coverageRatio: coveredRenderPx / RENDER_AREA_PX,
    withinBudget: coveredRenderPx <= PLAYER_FIRE_MAX_COVERAGE_PX * scaleArea,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Cosmetic VFX system
// ─────────────────────────────────────────────────────────────────────────────

export interface VfxSettings {
  screenShake: ScreenShakeMode;
  reducedFlash: boolean;
}

export type ExplosionStage = 'small' | 'medium' | 'large';

export interface ExplosionFx {
  active: boolean;
  x: number;
  y: number;
  stage: ExplosionStage;
  /** Integer pixel scale (crisp). */
  scale: 1 | 2;
  delayTicks: number;
  ageTicks: number;
  ticksPerFrame: number;
  frames: readonly SpriteId[];
  /** Ground-origin explosions scroll with the terrain, locked to their crater decal. */
  groundAnchored: boolean;
  /** Terrain scroll (px) at spawn; only meaningful when `groundAnchored`. */
  scrollAtSpawnPx: number;
}

export interface SparkFx {
  active: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  color: number;
  size: 1 | 2;
  ageTicks: number;
}

/**
 * `power_step` (gold, P sub-step / surplus), `power_level` (emerald + gold double shockwave),
 * `power_max` (staggered MAX POWER rings) and `power_aura` (90-tick pulsing gold ring that
 * follows its pilot) are all drawn on shaken `L5`, strictly under `L6` enemy bullets.
 */
export type RingKind =
  | 'shatter'
  | 'bomb'
  | 'emp'
  | 'power_step'
  | 'power_level'
  | 'power_max'
  | 'power_aura'
  | 'boss_shockwave';

export interface RingFx {
  active: boolean;
  kind: RingKind;
  x: number;
  y: number;
  ageTicks: number;
  maxTicks: number;
  maxRadius: number;
  /** Stagger before the ring starts expanding (not drawn while > 0). */
  delayTicks: number;
  color: number;
  /** Pilot the ring follows (`power_aura`), `-1` = world-fixed. */
  pilot: -1 | 0 | 1;
}

export type CalloutLayer = 'L5_ExplosionsPickups' | 'L8_InWorldHUD';

export interface CalloutFx {
  active: boolean;
  text: string;
  color: number;
  x: number;
  y: number;
  ageTicks: number;
  maxTicks: number;
  /** Banner callouts are pinned (no rise) and blink. */
  banner: boolean;
  /** Power callouts live on L5 (under enemy bullets); score / system callouts on the L8 HUD. */
  layer: CalloutLayer;
}

export interface MuzzleFx {
  active: boolean;
  pilot: 0 | 1;
  kind: MuzzleKind;
  ticks: number;
}

export interface DecalFx {
  active: boolean;
  spriteId: SpriteId;
  x: number;
  y: number;
  scrollAtSpawnPx: number;
  ageTicks: number;
  maxTicks: number;
}

/** L4 `fx_arc_bolt` jagged electric chain (`<= 6` active per pilot, `4t` TTL, drawn inside `playerFireRT`). */
export interface ArcBoltFx {
  active: boolean;
  pilot: 0 | 1;
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
  ageTicks: number;
  maxTicks: number;
  flip: boolean;
}

/** L5 `fx_napalm_barrage_plume` brief ignition flash (strictly `<= 18t` TTL). */
export interface NapalmPlumeFx {
  active: boolean;
  x: number;
  y: number;
  ageTicks: number;
  maxTicks: number;
  scale: number;
  groundAnchored: boolean;
  scrollAtSpawnPx: number;
}

export const MAX_ARC_BOLTS_PER_PILOT = 6;
export const ARC_BOLT_TTL_TICKS = 4;
export const EMP_RING_RADIUS_PX = 190;
export const EMP_RING_TICKS = 28;
export const NAPALM_PLUME_TTL_TICKS = 16;
export const NAPALM_PLUME_MAX_TTL_TICKS = 18;

export const HIT_FLASH_TICKS = 4;
export const SHATTER_RING_RADIUS_PX = SHATTER_PULSE_R_FX / FX_SCALE; // 36
export const SHATTER_RING_TICKS = 18;
export const BOMB_RING_RADIUS_PX = 190;
export const BOMB_RING_TICKS = 32;
export const BOMB_FLASH_TICKS = 18;
export const MAX_SHAKE_PX = 6;
export const SHAKE_DECAY_PER_TICK = 0.045;
export const CALLOUT_TICKS = 48;
export const BANNER_TICKS = 150;

// v0.2 power escalation payoff (all cosmetic, all `vfxRng`).
/** Callouts rise from 28 px above the pilot. */
export const POWER_CALLOUT_DY = 28;
export const POWER_STEP_RING_R = 22;
export const POWER_STEP_RING_TICKS = 14;
export const POWER_STEP_CALLOUT_TICKS = 36;
export const POWER_STEP_SPARKS = 8;
export const POWER_SURPLUS_SPARKS = 10;
export const LEVEL_UP_RING_R = 34;
export const LEVEL_UP_RING_TICKS = 20;
export const LEVEL_UP_SPARKS = 16;
export const LEVEL_UP_CALLOUT_TICKS = 44;
export const LEVEL_UP_TRAUMA = 0.12;
export const MAX_POWER_RING_R = 42;
export const MAX_POWER_RING_TICKS = 24;
export const MAX_POWER_SPARKS = 24;
export const MAX_POWER_CALLOUT_TICKS = 45;
export const MAX_POWER_TRAUMA = 0.2;
/** Pulsing MAX aura: r = 18 px, clear of the r = 13/15 shield halo. */
export const MAX_AURA_RING_R = 18;
export const MAX_AURA_TICKS = 90;
export const LEVEL_DOWN_CALLOUT_TICKS = 36;
export const LEVEL_DOWN_SPARKS = 3;
/** Ship white-silhouette flash on level up (peak 0.9, 0.4 under reduced flash). */
export const LEVEL_FLASH_TICKS = 6;
/** Hit sparks per weapon tier (Lv 1..6), capped at one burst per enemy per tick. */
export const HIT_SPARKS_BY_TIER: readonly [number, number, number, number, number, number] = [1, 1, 2, 2, 3, 3];
/** Kill bursts at Lv 4 carry +50% sparks. */
export const LV4_KILL_SPARK_SCALE = 1.5;
/** Shark Fire plumes at the 250 px cap shed an ember roughly every 4 ticks. */
export const FLAME_EMBER_PERIOD = 4;
const BEAM_SPLASH_FRAMES: readonly SpriteId[] = ['fx_beam_splash_0', 'fx_beam_splash_1', 'fx_beam_splash_2'];

const MAX_EXPLOSIONS = 96;
const MAX_SPARKS = 384;
const MAX_RINGS = 16;
const MAX_CALLOUTS = 16;
const MAX_DECALS = 48;
const MAX_DEBRIS = 64;
const MAX_SMOKE_PUFFS = 64;
const MAX_WATER_FX = 32;
const MAX_CASINGS = 96;
const MAX_STEAM_ARCS = 32;
const MAX_ENEMY_MUZZLES = 32;
const MAX_NAPALM_PLUMES = 24;

const SM_FRAMES: readonly SpriteId[] = ['fx_explosion_sm_0', 'fx_explosion_sm_1', 'fx_explosion_sm_2', 'fx_explosion_sm_3', 'fx_explosion_sm_4'];
const LG_FRAMES: readonly SpriteId[] = [
  'fx_explosion_lg_0',
  'fx_explosion_lg_1',
  'fx_explosion_lg_2',
  'fx_explosion_lg_3',
  'fx_explosion_lg_4',
  'fx_explosion_lg_5',
];

const SHAKE_TRAUMA: Readonly<Record<ExplosionStage, number>> = { small: 0.06, medium: 0.16, large: 0.38 };
const SPARK_COUNT: Readonly<Record<ExplosionStage, number>> = { small: 4, medium: 8, large: 14 };

function makePool<T>(n: number, make: () => T): T[] {
  const out: T[] = [];
  for (let i = 0; i < n; i++) out.push(make());
  return out;
}

/** Claim an inactive slot, or recycle the oldest one (highest `ageTicks`). */
function claimSlot<T extends { active: boolean; ageTicks: number }>(pool: T[]): T {
  let oldest = pool[0] as T;
  for (const s of pool) {
    if (!s.active) return s;
    if (s.ageTicks > oldest.ageTicks) oldest = s;
  }
  return oldest;
}

export class VfxSystem implements LivingWorldVfxSink {
  /** Isolated cosmetic RNG (`VFX_RNG_SALT`); never touches `simRng` / `lootRng`. */
  readonly rng: RngState;
  /** Entity uid → remaining white-flash ticks (cosmetic only). */
  readonly hitFlashMap = new Map<number, number>();
  readonly explosions: ExplosionFx[];
  readonly sparks: SparkFx[];
  readonly rings: RingFx[];
  readonly callouts: CalloutFx[];
  readonly decals: DecalFx[];
  /** v0.3 semantic living-world pooled VFX. */
  readonly debris: DebrisFx[];
  readonly smokePuffs: SmokePuffFx[];
  readonly waterFx: WaterFx[];
  readonly casings: CasingFx[];
  readonly steamArcs: SteamArcFx[];
  readonly enemyMuzzles: EnemyMuzzleFlashFx[];
  /** L4 `fx_arc_bolt` chains partitioned strictly `6` slots per pilot (`0..5` P1, `6..11` P2). */
  readonly arcBolts: ArcBoltFx[];
  /** L5 `fx_napalm_barrage_plume` ignition flashes (strictly `<= 18t` TTL). */
  readonly napalmPlumes: NapalmPlumeFx[];
  /** Headless living-world & boss chain-detonation observer (seeded strictly by `this.rng`). */
  readonly living: LivingWorldSystem;
  /** v0.4 Headless Arcade Banners state machine (L5 combat alerts + L8 WARNING!/SECTOR CLEAR). */
  readonly banners: ArcadeBannerSystem;
  /** v0.4 Headless 180-tick Plane Victory Dance & S2–S6 bottom fly-in controller. */
  readonly victoryDance: VictoryDanceController;
  /** One muzzle flare per pilot (L4, refreshed by `player_shot_fired`). */
  readonly muzzles: readonly [MuzzleFx, MuzzleFx];
  /** Per-pilot level-up white-silhouette flash (remaining ticks). */
  readonly pilotFlash: [number, number] = [0, 0];
  /** Sim tick of the event batch being ingested (per-tick caps reset when it changes). */
  private eventTick = -1;
  /** Last observed sim tick for automatic full VFX reset on tick rewind. */
  private lastObservedTick = -1;
  /** Current cosmetic RNG seed (used when auto-resetting on tick rewind). */
  private runSeed: number;
  /** Enemy uids that already produced a hit burst this tick. */
  private readonly hitBurstUids = new Set<number>();
  /** Highest weapon tier that landed a hit this tick (kill bursts inherit it). */
  private tickHitTier = 0;
  /** Cosmetic tick counter (advances once per `step()`). */
  vfxTick = 0;
  bombFlashAlpha = 0;
  shakeTrauma = 0;
  shakeX = 0;
  shakeY = 0;
  private settings: VfxSettings;

  constructor(runSeed: number, settings: Partial<VfxSettings> = {}, terrainSampler?: TerrainSurfaceSampler) {
    this.runSeed = runSeed;
    this.rng = createRng(runSeed, VFX_RNG_SALT);
    this.settings = { screenShake: settings.screenShake ?? 'full', reducedFlash: settings.reducedFlash ?? false };
    this.explosions = makePool(MAX_EXPLOSIONS, () => ({
      active: false,
      x: 0,
      y: 0,
      stage: 'small' as ExplosionStage,
      scale: 1 as 1 | 2,
      delayTicks: 0,
      ageTicks: 0,
      ticksPerFrame: 3,
      frames: SM_FRAMES,
      groundAnchored: false,
      scrollAtSpawnPx: 0,
    }));
    this.sparks = makePool(MAX_SPARKS, () => ({ active: false, x: 0, y: 0, vx: 0, vy: 0, life: 0, maxLife: 1, color: FX.spark, size: 1 as 1 | 2, ageTicks: 0 }));
    this.rings = makePool(MAX_RINGS, () => ({
      active: false,
      kind: 'shatter' as RingKind,
      x: 0,
      y: 0,
      ageTicks: 0,
      maxTicks: 1,
      maxRadius: 0,
      delayTicks: 0,
      color: FX.ring,
      pilot: -1 as -1 | 0 | 1,
    }));
    this.callouts = makePool(MAX_CALLOUTS, () => ({
      active: false,
      text: '',
      color: 0xffffff,
      x: 0,
      y: 0,
      ageTicks: 0,
      maxTicks: 1,
      banner: false,
      layer: 'L8_InWorldHUD' as CalloutLayer,
    }));
    this.muzzles = [
      { active: false, pilot: 0, kind: 'spread', ticks: 0 },
      { active: false, pilot: 1, kind: 'spread', ticks: 0 },
    ];
    this.decals = makePool(MAX_DECALS, () => ({
      active: false,
      spriteId: 'crater_sm' as SpriteId,
      x: 0,
      y: 0,
      scrollAtSpawnPx: 0,
      ageTicks: 0,
      maxTicks: 1,
    }));
    this.debris = makePool(MAX_DEBRIS, () => ({
      active: false,
      kind: 'armor_plate' as DebrisKind,
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      rotation: 0,
      vRot: 0,
      scale: 1,
      color: V03_LIVING.huskRim,
      ageTicks: 0,
      maxTicks: 1,
      groundAnchored: false,
      scrollAtSpawnPx: 0,
    }));
    this.smokePuffs = makePool(MAX_SMOKE_PUFFS, () => ({
      active: false,
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      radius: 2,
      maxRadius: 8,
      alpha: 0.3,
      color: V03_LIVING.smokeMid,
      ageTicks: 0,
      maxTicks: 1,
      groundAnchored: false,
      scrollAtSpawnPx: 0,
    }));
    this.waterFx = makePool(MAX_WATER_FX, () => ({
      active: false,
      kind: 'geyser' as WaterFxKind,
      x: 0,
      y: 0,
      radius: 2,
      maxRadius: 16,
      height: 0,
      maxHeight: 20,
      color: V03_LIVING.geyserMid,
      foamColor: V03_LIVING.geyserFoam,
      ageTicks: 0,
      maxTicks: 1,
      groundAnchored: false,
      scrollAtSpawnPx: 0,
    }));
    this.casings = makePool(MAX_CASINGS, () => ({
      active: false,
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      rotation: 0,
      vRot: 0,
      color: V03_LIVING.casingMid,
      ageTicks: 0,
      maxTicks: 1,
    }));
    this.steamArcs = makePool(MAX_STEAM_ARCS, () => ({
      active: false,
      kind: 'steam_jet' as SteamArcKind,
      x: 0,
      y: 0,
      endX: 0,
      endY: 0,
      vx: 0,
      vy: 0,
      width: 2,
      color: V03_LIVING.steamMid,
      coreColor: V03_LIVING.steamLight,
      ageTicks: 0,
      maxTicks: 1,
    }));
    this.enemyMuzzles = makePool(MAX_ENEMY_MUZZLES, () => ({
      active: false,
      x: 0,
      y: 0,
      dirX: 0,
      dirY: 1,
      ageTicks: 0,
      maxTicks: ENEMY_MUZZLE_MAX_TICKS,
    }));
    this.arcBolts = makePool(MAX_ARC_BOLTS_PER_PILOT * 2, () => ({
      active: false,
      pilot: 0 as 0 | 1,
      fromX: 0,
      fromY: 0,
      toX: 0,
      toY: 0,
      ageTicks: 0,
      maxTicks: ARC_BOLT_TTL_TICKS,
      flip: false,
    }));
    this.napalmPlumes = makePool(MAX_NAPALM_PLUMES, () => ({
      active: false,
      x: 0,
      y: 0,
      ageTicks: 0,
      maxTicks: NAPALM_PLUME_TTL_TICKS,
      scale: 1,
      groundAnchored: false,
      scrollAtSpawnPx: 0,
    }));
    this.living = new LivingWorldSystem(this, terrainSampler);
    this.banners = new ArcadeBannerSystem();
    this.victoryDance = new VictoryDanceController();
  }

  /** Attach or clear the `TerrainSurfaceSampler` used by `LivingWorldSystem`. */
  setTerrainSampler(sampler: TerrainSurfaceSampler | null): void {
    this.living.setTerrainSampler(sampler);
  }

  /** Reset every cosmetic effect and reseed (new sortie / checkpoint restore). */
  reset(runSeed: number): void {
    this.runSeed = runSeed;
    const fresh = createRng(runSeed, VFX_RNG_SALT);
    this.rng.state = fresh.state;
    this.hitFlashMap.clear();
    for (const p of [
      this.explosions,
      this.sparks,
      this.rings,
      this.callouts,
      this.decals,
      this.muzzles,
      this.debris,
      this.smokePuffs,
      this.waterFx,
      this.casings,
      this.steamArcs,
      this.enemyMuzzles,
      this.arcBolts,
      this.napalmPlumes,
    ] as { active: boolean }[][]) {
      for (const s of p) s.active = false;
    }
    this.pilotFlash[0] = 0;
    this.pilotFlash[1] = 0;
    this.eventTick = -1;
    this.lastObservedTick = -1;
    this.hitBurstUids.clear();
    this.tickHitTier = 0;
    this.vfxTick = 0;
    this.bombFlashAlpha = 0;
    this.shakeTrauma = 0;
    this.shakeX = 0;
    this.shakeY = 0;
    this.living.reset();
    this.banners.reset();
    this.victoryDance.reset();
    this.lastVictoryContrailAge = -1;
  }

  /**
   * Clear sector-scoped decals & living-world aftermath on sector swap (PixiJS v8 teardown step c)
   * without resetting run RNG or pilot contrails/hit-flash timers.
   */
  clearSectorAftermath(): void {
    for (const p of [
      this.decals,
      this.debris,
      this.smokePuffs,
      this.waterFx,
      this.casings,
      this.steamArcs,
      this.enemyMuzzles,
      this.arcBolts,
      this.napalmPlumes,
    ] as { active: boolean }[][]) {
      for (const s of p) s.active = false;
    }
    this.living.clearSectorAftermath();
    this.banners.clearSector();
    this.victoryDance.reset();
    this.lastVictoryContrailAge = -1;
  }

  /** Trigger a full VFX + living-world reset whenever `world.tick` rewinds (e.g. sortie restart). */
  private checkTickRewind(world?: Readonly<WorldState>): void {
    if (!world) return;
    if (this.lastObservedTick >= 0 && world.tick < this.lastObservedTick) {
      this.reset(this.runSeed);
    }
    this.lastObservedTick = world.tick;
  }

  setSettings(next: Partial<VfxSettings>): void {
    this.settings = { ...this.settings, ...next };
    if (this.bombFlashAlpha > getBombFlashMaxAlpha(this.settings.reducedFlash)) {
      this.bombFlashAlpha = getBombFlashMaxAlpha(this.settings.reducedFlash);
    }
  }

  get currentSettings(): Readonly<VfxSettings> {
    return this.settings;
  }

  /** Uniform `[0, 1)` from the isolated VFX stream. */
  rand(): number {
    return nextU32(this.rng) / 0x1_0000_0000;
  }

  /** Signed `[-1, 1)`. */
  private srand(): number {
    return this.rand() * 2 - 1;
  }

  /** Current hit-flash strength `[0, 1]` for an entity uid (reduced-flash aware). */
  hitFlashAlpha(uid: number): number {
    const t = this.hitFlashMap.get(uid) ?? 0;
    if (t <= 0) return 0;
    const peak = this.settings.reducedFlash ? 0.4 : 0.9;
    return (peak * t) / HIT_FLASH_TICKS;
  }

  /** Level-up white-silhouette flash strength `[0, 1]` for a pilot (reduced-flash aware). */
  pilotFlashAlpha(pilot: 0 | 1): number {
    const t = this.pilotFlash[pilot];
    if (t <= 0) return 0;
    const peak = this.settings.reducedFlash ? 0.4 : 0.9;
    return (peak * t) / LEVEL_FLASH_TICKS;
  }

  /** MAX aura pulse `[0, 1]` (cosmetic clock). */
  auraPulse(): number {
    return 0.5 + 0.5 * Math.sin((this.vfxTick * 2 * Math.PI) / 20);
  }

  /** `P` badge: subtle ±1 px bob. */
  powerPickupBob(uid: number): number {
    return Math.round(Math.sin(((this.vfxTick + uid * 11) * 2 * Math.PI) / 40));
  }

  /** `P` badge: 2-frame gold glint (6 of every 24 ticks). */
  powerPickupGlint(uid: number): boolean {
    return (this.vfxTick + uid * 5) % 24 < 6;
  }

  /** Rescue Beacon aura pulse `[0, 1]` (cosmetic clock). */
  beaconPulse(): number {
    return 0.5 + 0.5 * Math.sin((this.vfxTick * 2 * Math.PI) / 30);
  }

  /** Ordnance warhead pulse `[0, 1]`. */
  warheadPulse(uid: number): number {
    return 0.5 + 0.5 * Math.sin(((this.vfxTick + uid * 7) * 2 * Math.PI) / 16);
  }

  /** Fraction of a beacon countdown remaining (for the ring countdown arc). */
  static beaconFraction(remainingTicks: number): number {
    return Math.min(1, Math.max(0, remainingTicks / RESCUE_BEACON_FULL_TICKS));
  }

  addShake(trauma: number): void {
    this.shakeTrauma = Math.min(1, this.shakeTrauma + trauma);
  }

  /**
   * `groundScrollPx`: terrain scroll at spawn for a ground-origin blast (it then scrolls
   * with the terrain, exactly like its crater decal); `null` for air / screen-space blasts.
   */
  spawnExplosion(stage: ExplosionStage, x: number, y: number, delayTicks = 0, groundScrollPx: number | null = null, sparkScale = 1): void {
    const groundAnchored = groundScrollPx !== null;
    const scrollAtSpawnPx = groundScrollPx ?? 0;
    const e = claimSlot(this.explosions);
    e.active = true;
    e.x = x;
    e.y = y;
    e.stage = stage;
    e.delayTicks = delayTicks;
    e.ageTicks = 0;
    e.frames = stage === 'small' ? SM_FRAMES : LG_FRAMES;
    e.scale = stage === 'large' ? 2 : 1;
    e.ticksPerFrame = stage === 'large' ? 4 : 3;
    e.groundAnchored = groundAnchored;
    e.scrollAtSpawnPx = scrollAtSpawnPx;
    this.spawnSparks(x, y, Math.round(SPARK_COUNT[stage] * sparkScale), stage === 'large' ? 2.6 : 1.8, stage === 'large' ? 26 : 18, false);
    if (stage === 'large') {
      for (let i = 0; i < 3; i++) {
        const sat = claimSlot(this.explosions);
        sat.active = true;
        sat.x = x + Math.round(this.srand() * 16);
        sat.y = y + Math.round(this.srand() * 12);
        sat.stage = 'small';
        sat.delayTicks = delayTicks + 4 + i * 4;
        sat.ageTicks = 0;
        sat.frames = SM_FRAMES;
        sat.scale = 1;
        sat.ticksPerFrame = 3;
        sat.groundAnchored = groundAnchored;
        sat.scrollAtSpawnPx = scrollAtSpawnPx;
      }
    }
    this.addShake(SHAKE_TRAUMA[stage]);
  }

  /** `color`: fixed spark tint (weapon-tinted hits, power gold); default = warm explosion mix. */
  spawnSparks(x: number, y: number, count: number, speed: number, life: number, graze: boolean, color = -1, hotColor = -1): void {
    for (let i = 0; i < count; i++) {
      const s = claimSlot(this.sparks);
      const ang = this.rand() * Math.PI * 2;
      const v = speed * (0.45 + 0.55 * this.rand());
      const roll = this.rand();
      s.active = true;
      s.ageTicks = 0;
      s.x = x;
      s.y = y;
      s.vx = Math.cos(ang) * v;
      s.vy = Math.sin(ang) * v;
      s.maxLife = Math.max(4, Math.round(life * (0.6 + 0.4 * this.rand())));
      s.life = s.maxLife;
      s.color = graze
        ? RUNTIME_COLORS.grazeSpark.color
        : color >= 0
          ? hotColor >= 0 && roll < 0.35
            ? hotColor
            : color
          : roll < 0.35
            ? RUNTIME_COLORS.sparkHot.color
            : roll < 0.75
              ? RUNTIME_COLORS.spark.color
              : RUNTIME_COLORS.sparkEmber.color;
      s.size = !graze && roll < 0.25 ? 2 : 1;
    }
  }

  /** One rising Shark Fire ember at the 250 px range wall. */
  spawnEmber(x: number, y: number): void {
    const s = claimSlot(this.sparks);
    const roll = this.rand();
    s.active = true;
    s.ageTicks = 0;
    s.x = x + Math.round(this.srand() * 4);
    s.y = y;
    s.vx = this.srand() * 0.5;
    s.vy = -0.6 - this.rand() * 0.8;
    s.maxLife = 10 + Math.round(this.rand() * 6);
    s.life = s.maxLife;
    s.color = roll < 0.4 ? RUNTIME_COLORS.flameEmberHot.color : RUNTIME_COLORS.flameEmber.color;
    s.size = 1;
  }

  /** Short sprite-frame effect (e.g. the 2-frame beam burn point) on L5, no sparks / shake. */
  spawnFrames(frames: readonly SpriteId[], x: number, y: number, ticksPerFrame: number): void {
    const e = claimSlot(this.explosions);
    e.active = true;
    e.x = Math.round(x);
    e.y = Math.round(y);
    e.stage = 'small';
    e.delayTicks = 0;
    e.ageTicks = 0;
    e.frames = frames;
    e.scale = 1;
    e.ticksPerFrame = ticksPerFrame;
    e.groundAnchored = false;
    e.scrollAtSpawnPx = 0;
  }

  /** Power escalation ring (`power_*` kinds); `pilot` makes it follow that ship. */
  spawnPowerRing(kind: Exclude<RingKind, 'shatter' | 'bomb' | 'emp' | 'boss_shockwave'>, x: number, y: number, radius: number, ticks: number, color: number, delayTicks = 0, pilot: -1 | 0 | 1 = -1): void {
    const r = claimSlot(this.rings);
    r.active = true;
    r.kind = kind;
    r.x = x;
    r.y = y;
    r.ageTicks = 0;
    r.maxTicks = ticks;
    r.maxRadius = radius;
    r.delayTicks = delayTicks;
    r.color = color;
    r.pilot = pilot;
  }

  /** Expanding shockwave ring emitted by the Boss Colossus reactor implosion. */
  spawnBossShockwaveRing(x: number, y: number, maxRadius: number, maxTicks: number, color: number, delayTicks = 0): void {
    const r = claimSlot(this.rings);
    r.active = true;
    r.kind = 'boss_shockwave';
    r.x = x;
    r.y = y;
    r.ageTicks = 0;
    r.maxTicks = maxTicks;
    r.maxRadius = maxRadius;
    r.delayTicks = delayTicks;
    r.color = color;
    r.pilot = -1;
  }

  spawnDebris(
    kind: DebrisKind,
    x: number,
    y: number,
    vx: number,
    vy: number,
    vRot: number,
    maxTicks: number,
    color: number,
    groundScrollPx: number | null = null,
    scale = 1,
  ): void {
    const d = claimSlot(this.debris);
    d.active = true;
    d.kind = kind;
    d.x = x;
    d.y = y;
    d.vx = vx;
    d.vy = vy;
    d.rotation = this.rand() * Math.PI * 2;
    d.vRot = vRot;
    d.scale = scale;
    d.color = color;
    d.ageTicks = 0;
    d.maxTicks = Math.max(1, maxTicks);
    d.groundAnchored = groundScrollPx !== null;
    d.scrollAtSpawnPx = groundScrollPx ?? 0;
  }

  spawnSmokePuff(
    x: number,
    y: number,
    vx: number,
    vy: number,
    maxRadius: number,
    alpha: number,
    color: number,
    maxTicks: number,
    groundScrollPx: number | null = null,
  ): void {
    const s = claimSlot(this.smokePuffs);
    s.active = true;
    s.x = x;
    s.y = y;
    s.vx = vx;
    s.vy = vy;
    s.radius = Math.max(2, maxRadius * 0.35);
    s.maxRadius = maxRadius;
    s.alpha = Math.min(HUSK_SMOKE_MAX_ALPHA, Math.max(0, alpha));
    s.color = color;
    s.ageTicks = 0;
    s.maxTicks = Math.max(1, maxTicks);
    s.groundAnchored = groundScrollPx !== null;
    s.scrollAtSpawnPx = groundScrollPx ?? 0;
  }

  spawnWaterFx(
    kind: WaterFxKind,
    x: number,
    y: number,
    maxRadius: number,
    maxHeight: number,
    maxTicks: number,
    groundScrollPx: number | null = null,
  ): void {
    const w = claimSlot(this.waterFx);
    w.active = true;
    w.kind = kind;
    w.x = x;
    w.y = y;
    w.radius = 2;
    w.maxRadius = maxRadius;
    w.height = 0;
    w.maxHeight = maxHeight;
    w.color = kind === 'slag_splash' ? RUNTIME_COLORS.slagMid.color : RUNTIME_COLORS.geyserMid.color;
    w.foamColor = kind === 'slag_splash' ? RUNTIME_COLORS.slagFoam.color : RUNTIME_COLORS.geyserFoam.color;
    w.ageTicks = 0;
    w.maxTicks = Math.max(1, maxTicks);
    w.groundAnchored = groundScrollPx !== null;
    w.scrollAtSpawnPx = groundScrollPx ?? 0;
  }

  spawnCasing(x: number, y: number, vx: number, vy: number, vRot: number, color: number, maxTicks: number): void {
    const c = claimSlot(this.casings);
    c.active = true;
    c.x = x;
    c.y = y;
    c.vx = vx;
    c.vy = vy;
    c.rotation = this.rand() * Math.PI * 2;
    c.vRot = vRot;
    c.color = color;
    c.ageTicks = 0;
    c.maxTicks = Math.max(1, maxTicks);
  }

  spawnSteamArc(
    kind: SteamArcKind,
    x: number,
    y: number,
    endX: number,
    endY: number,
    vx: number,
    vy: number,
    width: number,
    color: number,
    coreColor: number,
    maxTicks: number,
  ): void {
    const a = claimSlot(this.steamArcs);
    a.active = true;
    a.kind = kind;
    a.x = x;
    a.y = y;
    a.endX = endX;
    a.endY = endY;
    a.vx = vx;
    a.vy = vy;
    a.width = width;
    a.color = color;
    a.coreColor = coreColor;
    a.ageTicks = 0;
    a.maxTicks = Math.max(1, maxTicks);
  }

  spawnEnemyMuzzle(x: number, y: number, dirX: number, dirY: number, maxTicks = ENEMY_MUZZLE_MAX_TICKS): void {
    const m = claimSlot(this.enemyMuzzles);
    m.active = true;
    m.x = x;
    m.y = y;
    m.dirX = dirX;
    m.dirY = dirY;
    m.ageTicks = 0;
    m.maxTicks = Math.min(4, Math.max(1, maxTicks));
  }

  /** Spawn an L4 `fx_arc_bolt` jagged electric chain (`<= 6` active per pilot, `4t` TTL). */
  spawnArcBolt(pilot: 0 | 1, fromX: number, fromY: number, toX: number, toY: number): void {
    const start = pilot === 0 ? 0 : MAX_ARC_BOLTS_PER_PILOT;
    const end = start + MAX_ARC_BOLTS_PER_PILOT;
    let slot = this.arcBolts[start]!;
    for (let i = start; i < end; i++) {
      const candidate = this.arcBolts[i]!;
      if (!candidate.active) {
        slot = candidate;
        break;
      }
      if (candidate.ageTicks > slot.ageTicks) slot = candidate;
    }
    slot.active = true;
    slot.pilot = pilot;
    slot.fromX = fromX;
    slot.fromY = fromY;
    slot.toX = toX;
    slot.toY = toY;
    slot.ageTicks = 0;
    slot.maxTicks = ARC_BOLT_TTL_TICKS;
    slot.flip = this.rand() < 0.5;
  }

  /** Spawn an L5 Salvage EMP expanding ring (`fx_emp_ring`). */
  spawnEmpRing(x: number, y: number): void {
    const r = claimSlot(this.rings);
    r.active = true;
    r.kind = 'emp';
    r.x = x;
    r.y = y;
    r.ageTicks = 0;
    r.maxTicks = EMP_RING_TICKS;
    r.maxRadius = EMP_RING_RADIUS_PX;
    r.delayTicks = 0;
    r.color = RUNTIME_COLORS.empRing.color;
    r.pilot = -1;
  }

  /** Spawn an L5 `fx_napalm_barrage_plume` ignition flash (strictly clamped to `<= 18t` TTL). */
  spawnNapalmPlume(
    x: number,
    y: number,
    groundScrollPx: number | null = null,
    scale = 1,
    ttlTicks = NAPALM_PLUME_TTL_TICKS,
  ): void {
    const p = claimSlot(this.napalmPlumes);
    p.active = true;
    p.x = x;
    p.y = y;
    p.ageTicks = 0;
    p.maxTicks = Math.min(NAPALM_PLUME_MAX_TTL_TICKS, Math.max(1, ttlTicks));
    p.scale = scale;
    p.groundAnchored = groundScrollPx !== null;
    p.scrollAtSpawnPx = groundScrollPx ?? 0;
  }

  /** Trigger a flash clamped by both `maxAlpha` and `reducedFlash` accessibility cap. */
  triggerControlledFlash(maxAlpha: number): void {
    const cap = Math.min(maxAlpha, getBombFlashMaxAlpha(this.settings.reducedFlash));
    if (cap > this.bombFlashAlpha) this.bombFlashAlpha = cap;
  }

  /** Refresh a pilot's muzzle flare (L4, all 5 weapons). */
  triggerMuzzle(pilot: 0 | 1, weapon: string): void {
    const kind: MuzzleKind = weapon.includes('beam')
      ? 'beam'
      : weapon.includes('flame')
        ? 'flame'
        : weapon.includes('seeker')
          ? 'seeker'
          : weapon.includes('rail')
            ? 'rail'
            : 'spread';
    const m = this.muzzles[pilot];
    m.active = true;
    m.kind = kind;
    m.ticks = MUZZLE_TICKS[kind];
  }

  private lastVictoryContrailAge = -1;

  /**
   * Per-tick read-only world observation (after `ingestEvents`): Shark Fire plumes at the
   * 250 px range wall shed a tiny L5 ember every ~4 ticks so the limit reads as fiery.
   */
  observeWorld(world: Readonly<WorldState>): void {
    this.checkTickRewind(world);
    this.living.observeWorld(world);
    this.banners.observeWorld(world);
    this.victoryDance.observeWorld(world);
    const poses = this.victoryDance.sample(world, 0);
    if (this.victoryDance.pendingMachRing) {
      this.victoryDance.pendingMachRing = false;
      for (let i = 0; i < 2; i++) {
        const p = world.players[i];
        if (!p || !p.active || (p.status !== 'Alive' && p.status !== 'PendingDeathbomb')) continue;
        this.spawnBossShockwaveRing(poses[i]!.x, poses[i]!.y + 12, 38, 16, RUNTIME_COLORS.machRing.color);
      }
    }
    // Emit golden wingtip contrail ribbon nodes during S6 360° Barrel-Roll Salute (age 102..139) & Mach Climb (age 148..175)
    const danceAge = poses[0]!.ageTicks;
    if (danceAge < 0) {
      this.lastVictoryContrailAge = -1;
    } else if (danceAge !== this.lastVictoryContrailAge && world.hitStopTicks === 0) {
      this.lastVictoryContrailAge = danceAge;
      for (let i = 0; i < 2; i++) {
        const p = world.players[i];
        if (!p || !p.active || (p.status !== 'Alive' && p.status !== 'PendingDeathbomb')) continue;
        const pose = poses[i]!;
        if (!pose.visible || !pose.goldenContrails) continue;
        if (pose.phase !== 'wing_salute' && pose.phase !== 'mach_climb') continue;
        this.living.emitWingtipContrail(
          i as 0 | 1,
          pose.leftWingtipX,
          pose.leftWingtipY,
          pose.rightWingtipX,
          pose.rightWingtipY,
          0.62,
        );
      }
    }
    for (const s of world.pools.playerShots) {
      if (!s.active || s.isWingman || s.weaponId !== 'wpn_flame' || s.hardRangeCapFx <= 0) continue;
      const reachFx = s.originY - s.y + s.radiusFx;
      const speedFx = Math.abs(s.vy) + Math.abs(s.vx);
      if (reachFx < s.hardRangeCapFx - speedFx * 2) continue;
      if ((this.vfxTick + s.uid) % FLAME_EMBER_PERIOD !== 0) continue;
      this.spawnEmber(s.x / FX_SCALE, (s.originY - s.hardRangeCapFx) / FX_SCALE);
    }
  }

  spawnRing(kind: 'shatter' | 'bomb', x: number, y: number): void {
    const r = claimSlot(this.rings);
    r.active = true;
    r.kind = kind;
    r.x = x;
    r.y = y;
    r.ageTicks = 0;
    r.maxTicks = kind === 'shatter' ? SHATTER_RING_TICKS : BOMB_RING_TICKS;
    r.maxRadius = kind === 'shatter' ? SHATTER_RING_RADIUS_PX : BOMB_RING_RADIUS_PX;
    r.delayTicks = 0;
    r.color = kind === 'shatter' ? RUNTIME_COLORS.shatterRing.color : RUNTIME_COLORS.bombRing.color;
    r.pilot = -1;
  }

  spawnCallout(text: string, color: number, x: number, y: number, banner = false, ticks = 0, layer: CalloutLayer = 'L8_InWorldHUD'): void {
    const c = claimSlot(this.callouts);
    c.active = true;
    c.text = text;
    c.color = color;
    c.x = Math.round(x);
    c.y = Math.round(y);
    c.ageTicks = 0;
    c.maxTicks = ticks > 0 ? ticks : banner ? BANNER_TICKS : CALLOUT_TICKS;
    c.banner = banner;
    c.layer = layer;
  }

  /** Crisp outlined L5 power callout, clamped so the whole word stays on the playfield. */
  private spawnPowerCallout(text: string, color: number, x: number, y: number, ticks: number): void {
    const halfW = Math.ceil((text.length * 6 + 1) / 2) + 1;
    const cx = Math.min(PLAYFIELD_W - halfW, Math.max(halfW, x));
    const cy = Math.max(8, y - POWER_CALLOUT_DY);
    this.spawnCallout(text, color, cx, cy, false, ticks, 'L5_ExplosionsPickups');
  }

  /** Weapon tier of an event: `chain` (sim v0.2 payload) or the pilot's live level. */
  private eventTier(e: Readonly<SimEvent>, world?: Readonly<WorldState>): Tier {
    if (e.chain >= 1) return tierOf(e.chain);
    return tierOf(world?.players[e.pilot]?.weaponLevel ?? 1);
  }

  spawnDecal(spriteId: SpriteId, x: number, y: number, scrollPx: number): void {
    const d = claimSlot(this.decals);
    d.active = true;
    d.spriteId = spriteId;
    d.x = Math.round(x);
    d.y = Math.round(y);
    d.scrollAtSpawnPx = scrollPx;
    d.ageTicks = 0;
    d.maxTicks = 900;
  }

  triggerBombFlash(): void {
    this.bombFlashAlpha = getBombFlashMaxAlpha(this.settings.reducedFlash);
  }

  /**
   * Consume this tick's sim events (read-only). `world` is optional and only READ, for
   * scroll-anchored decals and the hit-flash fallback lookup.
   *
   * Event conventions: `enemy_hit.value` carries the hit entity uid (falls back to the
   * nearest active enemy within 24 px of the event when `value <= 0`); `enemy_destroyed`
   * with `kind === 'ground'` leaves a crater decal; `boss_defeated` with
   * `kind === 'full_dismantle'` (or `world.boss.fullDismantled`) shows `FULL DISMANTLE!`.
   */
  ingestEvents(ring: Readonly<SimEventRing>, world?: Readonly<WorldState>): void {
    this.checkTickRewind(world);
    const n = Math.min(ring.count, ring.events.length);
    for (let i = 0; i < n; i++) {
      const e = ring.events[i];
      if (e) this.ingestEvent(e, world);
    }
  }

  ingestEvent(e: Readonly<SimEvent>, world?: Readonly<WorldState>): void {
    const x = e.xFx / FX_SCALE;
    const y = e.yFx / FX_SCALE;
    const scrollPx = world ? world.timeline.totalScrollPxFx / FX_SCALE : 0;
    if (e.tick !== this.eventTick) {
      this.eventTick = e.tick;
      this.hitBurstUids.clear();
      this.tickHitTier = 0;
    }
    this.banners.ingestEvent(e, world);
    switch (e.type) {
      case 'player_shot_fired':
        this.triggerMuzzle(e.pilot, e.weapon);
        break;
      case 'enemy_hit': {
        const uid = e.value > 0 ? e.value : world ? nearestEnemyUid(world, e.xFx, e.yFx) : -1;
        if (uid > 0) this.hitFlashMap.set(uid, HIT_FLASH_TICKS);
        const tier = this.eventTier(e, world);
        if (tier > this.tickHitTier) this.tickHitTier = tier;
        // Cap: one weapon-tinted burst per enemy per tick (multi-lane beams hit many times).
        if (uid > 0) {
          if (this.hitBurstUids.has(uid)) break;
          this.hitBurstUids.add(uid);
        }
        if (e.armored) {
          this.spawnSparks(
            x,
            y,
            Math.max(2, (HIT_SPARKS_BY_TIER[tier - 1] ?? 1) + 1),
            1.8 + 0.25 * tier,
            10,
            false,
            RUNTIME_COLORS.ricochetSpark.color,
            RUNTIME_COLORS.ricochetHot.color,
          );
          break;
        }
        const beam = e.weapon.includes('beam');
        const [color, hot] = beam
          ? [RUNTIME_COLORS.sparkBeam.color, RUNTIME_COLORS.sparkBeamHot.color]
          : e.weapon.includes('flame')
            ? [RUNTIME_COLORS.sparkFlame.color, RUNTIME_COLORS.sparkHot.color]
            : e.weapon.includes('seeker')
              ? [RUNTIME_COLORS.sparkSeeker.color, RUNTIME_COLORS.sparkSeekerHot.color]
              : e.weapon.includes('rail')
                ? [RUNTIME_COLORS.sparkRail.color, RUNTIME_COLORS.sparkRailHot.color]
                : e.weapon.includes('spread')
                  ? [RUNTIME_COLORS.sparkSpread.color, RUNTIME_COLORS.spark.color]
                  : [-1, -1];
        this.spawnSparks(x, y, HIT_SPARKS_BY_TIER[tier - 1] ?? 1, 1.2 + 0.2 * tier, 8, false, color, hot);
        // The continuous beam visibly terminates with a crisp emerald-white burn point.
        if (beam) this.spawnFrames(BEAM_SPLASH_FRAMES, x, y, 2);
        break;
      }
      case 'enemy_destroyed': {
        const stage = sizeToStage(e.size);
        const ground = e.kind === 'ground';
        const killTier = Math.max(e.chain, this.tickHitTier);
        this.spawnExplosion(stage, x, y, 0, ground ? scrollPx : null, killTier >= 4 ? LV4_KILL_SPARK_SCALE : 1);
        if (ground) {
          const res = this.living.handleGroundDestroyed(e, world, x, y, scrollPx);
          if (res.spawnCrater) this.spawnDecal(stage === 'small' ? 'crater_sm' : 'crater_lg', x, y, scrollPx);
        } else if (e.kind !== '') {
          this.living.charCanopiesNear(x, y, scrollPx);
        }
        if (e.value > 0) this.spawnCallout(`+${e.value}`, RUNTIME_COLORS.calloutScore.color, x, y - 10);
        break;
      }
      case 'boss_hardpoint_destroyed':
        this.spawnExplosion('large', x, y);
        this.living.charCanopiesNear(x, y, scrollPx);
        if (e.value > 0) this.spawnCallout(`+${e.value}`, RUNTIME_COLORS.calloutScore.color, x, y - 14);
        break;
      case 'boss_armor_broken':
        this.spawnExplosion('medium', x, y);
        this.addShake(0.3);
        this.living.handleBossArmorBroken(x, y, e.value);
        break;
      case 'boss_defeated': {
        this.living.handleBossDefeated(e, world, x, y);
        break;
      }
      case 'boss_attack_cue':
        this.living.handleBossAttackCue(e, world);
        break;
      case 'boss_wind_cue':
        this.living.handleBossWindCue(e);
        break;
      case 'boss_warning':
        this.spawnCallout('BOSS WARNING', RUNTIME_COLORS.calloutWarning.color, PLAYFIELD_W / 2, PLAYFIELD_H / 2 - 20, true);
        break;
      case 'shield_shatter':
        this.spawnRing('shatter', x, y);
        this.spawnSparks(x, y, 10, 2.4, 14, true);
        this.addShake(0.22);
        break;
      case 'shield_ready':
        this.spawnCallout('SHIELD READY', RUNTIME_COLORS.calloutShield.color, x, y - 18);
        break;
      case 'extend_awarded':
        this.spawnCallout('EXTEND!', RUNTIME_COLORS.calloutExtend.color, x || PLAYFIELD_W / 2, (y || PLAYFIELD_H / 2) - 20);
        break;
      case 'bomb_detonated':
      case 'deathbomb_save': {
        const pilotOrd = world?.players[e.pilot]?.loadout.ordnanceKind;
        const isEmp = e.kind === 'salvage_emp' || pilotOrd === 'salvage_emp';
        const isNapalmBarrage = e.kind === 'napalm_barrage' || pilotOrd === 'napalm_barrage';
        if (isEmp) {
          this.spawnEmpRing(x, y);
        } else {
          this.spawnRing('bomb', x, y);
        }
        if (isNapalmBarrage) {
          const offsets: readonly (readonly [number, number])[] = [
            [-44, -22],
            [44, -22],
            [-44, 26],
            [44, 26],
          ];
          for (const [ox, oy] of offsets) {
            const px = Math.min(PLAYFIELD_W - 18, Math.max(18, x + ox));
            const py = Math.min(PLAYFIELD_H - 18, Math.max(18, y + oy));
            this.spawnNapalmPlume(px, py, scrollPx, 1, NAPALM_PLUME_MAX_TTL_TICKS);
          }
        }
        this.triggerBombFlash();
        this.addShake(0.55);
        this.living.handleBombBlast(x, y, scrollPx, world);
        break;
      }
      case 'evolution_proc': {
        if (e.kind === 'arc_chain') {
          const hasFrom = e.fromXFx !== 0 || e.fromYFx !== 0;
          const fromX = hasFrom ? e.fromXFx / FX_SCALE : x;
          const fromY = hasFrom ? e.fromYFx / FX_SCALE : Math.max(0, y - 18);
          this.spawnArcBolt(e.pilot, fromX, fromY, x, y);
          this.spawnSparks(x, y, 2, 1.5, 8, false, RUNTIME_COLORS.sparkBeam.color, RUNTIME_COLORS.sparkBeamHot.color);
        } else if (e.kind === 'napalm_ignite') {
          this.spawnNapalmPlume(x, y, scrollPx, 0.9, NAPALM_PLUME_TTL_TICKS);
          this.spawnSparks(x, y, 4, 1.5, 12, false, RUNTIME_COLORS.sparkFlame.color, RUNTIME_COLORS.flameEmberHot.color);
        } else if (e.kind === 'flak_burst') {
          this.spawnSparks(x, y, 6, 2.0, 10, false, RUNTIME_COLORS.sparkSpread.color, RUNTIME_COLORS.sparkHot.color);
        } else if (e.kind === 'backdraft') {
          this.spawnSparks(x, y, 8, 2.2, 12, false, RUNTIME_COLORS.sparkFlame.color, RUNTIME_COLORS.flameEmberHot.color);
          this.spawnPowerRing('power_step', x, y, 16, 10, RUNTIME_COLORS.flameEmberHot.color);
        }
        break;
      }
      case 'graze':
        this.spawnSparks(x, y, 3, 1.6, 9, true);
        break;
      case 'player_death':
        this.spawnExplosion('large', x, y);
        this.addShake(0.5);
        break;
      case 'pickup_collected':
        if (e.kind === 'medal' && e.value > 0) this.spawnCallout(`+${e.value}`, RUNTIME_COLORS.calloutScore.color, x, y - 8);
        break;
      case 'power_pickup': {
        const surplus = e.kind === 'surplus';
        this.spawnPowerRing('power_step', x, y, POWER_STEP_RING_R, POWER_STEP_RING_TICKS, RUNTIME_COLORS.powerRing.color);
        this.spawnSparks(x, y, surplus ? POWER_SURPLUS_SPARKS : POWER_STEP_SPARKS, 1.9, 14, false, RUNTIME_COLORS.powerRing.color, RUNTIME_COLORS.powerSpark.color);
        const text = surplus ? `MAX +${e.value > 0 ? e.value : 1000}` : 'POWER +1!';
        this.spawnPowerCallout(text, RUNTIME_COLORS.calloutPower.color, x, y, POWER_STEP_CALLOUT_TICKS);
        break;
      }
      case 'weapon_level_up': {
        const level = tierOf(e.value > 0 ? e.value : (world?.players[e.pilot]?.weaponLevel ?? 2));
        const maxLvl = world?.rules.maxWeaponLevel ?? 6;
        const max = e.kind === 'max' || level >= maxLvl;
        if (max) {
          this.spawnPowerRing('power_max', x, y, MAX_POWER_RING_R, MAX_POWER_RING_TICKS, RUNTIME_COLORS.powerRing.color);
          this.spawnPowerRing('power_max', x, y, MAX_POWER_RING_R, MAX_POWER_RING_TICKS, RUNTIME_COLORS.levelRingEmerald.color, 6);
          this.spawnPowerRing('power_aura', x, y, MAX_AURA_RING_R, MAX_AURA_TICKS, RUNTIME_COLORS.maxAura.color, 0, e.pilot);
          this.spawnSparks(x, y, MAX_POWER_SPARKS, 2.6, 20, false, RUNTIME_COLORS.powerRing.color, RUNTIME_COLORS.powerSpark.color);
          this.spawnPowerCallout('MAX POWER!', RUNTIME_COLORS.calloutMax.color, x, y, MAX_POWER_CALLOUT_TICKS);
          this.addShake(MAX_POWER_TRAUMA);
        } else {
          this.spawnPowerRing('power_level', x, y, LEVEL_UP_RING_R, LEVEL_UP_RING_TICKS, RUNTIME_COLORS.levelRingEmerald.color);
          this.spawnPowerRing('power_level', x, y, LEVEL_UP_RING_R - 4, LEVEL_UP_RING_TICKS, RUNTIME_COLORS.powerRing.color, 3);
          this.spawnSparks(x, y, LEVEL_UP_SPARKS, 2.2, 18, false, RUNTIME_COLORS.levelRingEmeraldHi.color, RUNTIME_COLORS.powerSpark.color);
          this.spawnPowerCallout(`LEVEL UP! LV ${level}`, RUNTIME_COLORS.calloutLevel.color, x, y, LEVEL_UP_CALLOUT_TICKS);
          this.addShake(LEVEL_UP_TRAUMA);
        }
        this.pilotFlash[e.pilot] = LEVEL_FLASH_TICKS;
        break;
      }
      case 'weapon_level_down': {
        const level = tierOf(e.value > 0 ? e.value : (world?.players[e.pilot]?.weaponLevel ?? 1));
        this.spawnPowerCallout(`LV ${level}`, RUNTIME_COLORS.calloutDown.color, x, y, LEVEL_DOWN_CALLOUT_TICKS);
        for (let i = 0; i < LEVEL_DOWN_SPARKS; i++) {
          const sp = claimSlot(this.sparks);
          sp.active = true;
          sp.ageTicks = 0;
          sp.x = x + (i - 1) * 4;
          sp.y = y;
          sp.vx = this.srand() * 0.4;
          sp.vy = 0.8 + this.rand() * 0.6;
          sp.maxLife = 14;
          sp.life = sp.maxLife;
          sp.color = RUNTIME_COLORS.powerDownSpark.color;
          sp.size = 1;
        }
        break;
      }
      case 'pom_overcharge':
        this.spawnPowerRing('power_level', x, y, LEVEL_UP_RING_R, LEVEL_UP_RING_TICKS, RUNTIME_COLORS.pomGold.color);
        this.spawnPowerRing('power_level', x, y, LEVEL_UP_RING_R - 6, LEVEL_UP_RING_TICKS, RUNTIME_COLORS.pomLime.color, 3);
        this.spawnSparks(x, y, LEVEL_UP_SPARKS, 2.3, 18, false, RUNTIME_COLORS.pomGold.color, RUNTIME_COLORS.pomLime.color);
        this.spawnPowerCallout('POM OVERCHARGE!', RUNTIME_COLORS.pomGold.color, x, y, LEVEL_UP_CALLOUT_TICKS);
        this.addShake(LEVEL_UP_TRAUMA);
        break;
      case 'boon_picked':
      case 'hammer_picked':
        this.spawnPowerRing(
          'power_level',
          x || PLAYFIELD_W / 2,
          y || PLAYFIELD_H * 0.7,
          LEVEL_UP_RING_R,
          LEVEL_UP_RING_TICKS,
          e.type === 'hammer_picked' ? RUNTIME_COLORS.powerRing.color : RUNTIME_COLORS.aegisCobalt.color,
        );
        this.spawnSparks(
          x || PLAYFIELD_W / 2,
          y || PLAYFIELD_H * 0.7,
          12,
          2.0,
          16,
          false,
          RUNTIME_COLORS.powerRing.color,
          RUNTIME_COLORS.powerSpark.color,
        );
        break;
      case 'victory_flyoff':
        // Per-pilot tail Mach shock ring is owned exclusively by `VictoryDanceController` on `139 → 140`;
        // never spawn a duplicate center-screen shock ring here!
        this.spawnSparks(x || PLAYFIELD_W / 2, y || 248, 12, 2.4, 16, false, RUNTIME_COLORS.machRing.color, RUNTIME_COLORS.victoryGoldHot.color);
        break;
      case 'beam_cancelled':
        this.spawnSparks(x, y, 5, 1.5, 10, false, RUNTIME_COLORS.aegisCobaltHi.color, RUNTIME_COLORS.sparkHot.color);
        break;
      case 'player_chilled':
        this.spawnSparks(x, y, 6, 1.4, 12, false, RUNTIME_COLORS.cryoRing.color, RUNTIME_COLORS.cryoFrost.color);
        break;
      default:
        break;
    }
  }

  /** Advance every cosmetic effect by one sim tick. Never reads or writes `WorldState`. */
  step(): void {
    this.vfxTick++;
    for (const m of this.muzzles) {
      if (!m.active) continue;
      m.ticks--;
      if (m.ticks <= 0) m.active = false;
    }
    if (this.pilotFlash[0] > 0) this.pilotFlash[0]--;
    if (this.pilotFlash[1] > 0) this.pilotFlash[1]--;
    for (const [uid, t] of this.hitFlashMap) {
      if (t <= 1) this.hitFlashMap.delete(uid);
      else this.hitFlashMap.set(uid, t - 1);
    }
    for (const e of this.explosions) {
      if (!e.active) continue;
      if (e.delayTicks > 0) {
        e.delayTicks--;
        continue;
      }
      e.ageTicks++;
      if (e.ageTicks >= e.frames.length * e.ticksPerFrame) e.active = false;
    }
    for (const s of this.sparks) {
      if (!s.active) continue;
      s.x += s.vx;
      s.y += s.vy;
      s.vx *= 0.9;
      s.vy *= 0.9;
      s.life--;
      s.ageTicks++;
      if (s.life <= 0) s.active = false;
    }
    for (const r of this.rings) {
      if (!r.active) continue;
      if (r.delayTicks > 0) {
        r.delayTicks--;
        continue;
      }
      r.ageTicks++;
      if (r.ageTicks >= r.maxTicks) r.active = false;
    }
    for (const c of this.callouts) {
      if (!c.active) continue;
      c.ageTicks++;
      if (!c.banner && (c.ageTicks & 1) === 0) c.y -= 1;
      if (c.ageTicks >= c.maxTicks) c.active = false;
    }
    for (const d of this.decals) {
      if (!d.active) continue;
      d.ageTicks++;
      if (d.ageTicks >= d.maxTicks) d.active = false;
    }
    for (const d of this.debris) {
      if (!d.active) continue;
      d.x += d.vx;
      d.y += d.vy;
      d.vx *= 0.96;
      d.vy = d.vy * 0.96 + 0.04;
      d.rotation += d.vRot;
      d.ageTicks++;
      if (d.ageTicks >= d.maxTicks) d.active = false;
    }
    for (const p of this.smokePuffs) {
      if (!p.active) continue;
      p.x += p.vx;
      p.y += p.vy;
      p.ageTicks++;
      const t = p.ageTicks / p.maxTicks;
      p.radius = p.maxRadius * (0.35 + 0.65 * Math.min(1, t));
      if (p.ageTicks >= p.maxTicks) p.active = false;
    }
    for (const w of this.waterFx) {
      if (!w.active) continue;
      w.ageTicks++;
      const t = Math.min(1, w.ageTicks / w.maxTicks);
      if (w.kind === 'geyser') {
        // Rise briskly to peak height, then collapse back into spray.
        const arc = Math.sin(t * Math.PI);
        w.height = w.maxHeight * arc;
        w.radius = w.maxRadius * (0.4 + 0.6 * t);
      } else {
        const eased = 1 - (1 - t) * (1 - t);
        w.radius = Math.max(2, w.maxRadius * eased);
      }
      if (w.ageTicks >= w.maxTicks) w.active = false;
    }
    for (const c of this.casings) {
      if (!c.active) continue;
      c.x += c.vx;
      c.y += c.vy;
      c.vx *= 0.94;
      c.vy = c.vy * 0.94 + 0.06;
      c.rotation += c.vRot;
      c.ageTicks++;
      if (c.ageTicks >= c.maxTicks) c.active = false;
    }
    for (const a of this.steamArcs) {
      if (!a.active) continue;
      if (a.kind === 'steam_jet') {
        a.x += a.vx * 0.25;
        a.y += a.vy * 0.25;
        a.endX += a.vx;
        a.endY += a.vy;
      }
      a.ageTicks++;
      if (a.ageTicks >= a.maxTicks) a.active = false;
    }
    for (const m of this.enemyMuzzles) {
      if (!m.active) continue;
      m.ageTicks++;
      if (m.ageTicks >= m.maxTicks) m.active = false;
    }
    for (const b of this.arcBolts) {
      if (!b.active) continue;
      b.ageTicks++;
      if (b.ageTicks >= b.maxTicks) b.active = false;
    }
    for (const np of this.napalmPlumes) {
      if (!np.active) continue;
      np.ageTicks++;
      if (np.ageTicks >= np.maxTicks) np.active = false;
    }
    this.living.step();
    this.banners.step();
    if (this.bombFlashAlpha > 0) {
      const max = getBombFlashMaxAlpha(this.settings.reducedFlash);
      this.bombFlashAlpha = Math.max(0, this.bombFlashAlpha - max / BOMB_FLASH_TICKS);
    }
    // Shake: always draw two VFX samples so the stream is independent of the shake setting.
    const jx = this.srand();
    const jy = this.srand();
    const amp = MAX_SHAKE_PX * this.shakeTrauma * this.shakeTrauma * getShakeMultiplier(this.settings.screenShake);
    this.shakeX = Math.round(jx * amp) || 0; // normalize -0
    this.shakeY = Math.round(jy * amp) || 0;
    this.shakeTrauma = Math.max(0, this.shakeTrauma - SHAKE_DECAY_PER_TICK);
  }

  /** Current explosion frame sprite (null while delayed). */
  static explosionFrame(e: Readonly<ExplosionFx>): SpriteId | null {
    if (!e.active || e.delayTicks > 0) return null;
    const i = Math.min(e.frames.length - 1, Math.floor(e.ageTicks / e.ticksPerFrame));
    return e.frames[i] ?? null;
  }

  /**
   * On-screen y of a terrain-locked effect (crater decal / ground explosion) spawned at
   * `y` when the terrain had scrolled `scrollAtSpawnPx`, drawn at interpolated terrain
   * scroll `scrollPx` (the SAME value `L0_Terrain` uses this frame).
   */
  static groundAnchoredY(y: number, scrollAtSpawnPx: number, scrollPx: number): number {
    return y + (scrollPx - scrollAtSpawnPx);
  }

  /** On-screen y of an explosion at interpolated terrain scroll `scrollPx`. */
  static explosionScreenY(e: Readonly<ExplosionFx>, scrollPx: number): number {
    return e.groundAnchored ? VfxSystem.groundAnchoredY(e.y, e.scrollAtSpawnPx, scrollPx) : e.y;
  }

  /** Ring radius / alpha at its current age. */
  static ringState(r: Readonly<RingFx>): { radius: number; alpha: number } {
    const t = Math.min(1, r.ageTicks / r.maxTicks);
    const eased = 1 - (1 - t) * (1 - t);
    return { radius: Math.max(2, Math.round(r.maxRadius * eased)), alpha: 1 - t * t };
  }

  activeCount(): number {
    let n = this.hitFlashMap.size + this.living.activeHuskCount();
    for (const p of [
      this.explosions,
      this.sparks,
      this.rings,
      this.callouts,
      this.decals,
      this.muzzles,
      this.debris,
      this.smokePuffs,
      this.waterFx,
      this.casings,
      this.steamArcs,
      this.enemyMuzzles,
      this.arcBolts,
      this.napalmPlumes,
    ] as { active: boolean }[][]) {
      for (const s of p) if (s.active) n++;
    }
    return n;
  }
}

function sizeToStage(size: SimEventSize): ExplosionStage {
  return size;
}

function nearestEnemyUid(world: Readonly<WorldState>, xFx: number, yFx: number): number {
  const maxD = 24 * FX_SCALE;
  let best = -1;
  let bestD = maxD * maxD;
  for (const en of world.pools.enemies) {
    if (!en.active) continue;
    const dx = en.x - xFx;
    const dy = en.y - yFx;
    const d = dx * dx + dy * dy;
    if (d <= bestD) {
      bestD = d;
      best = en.uid;
    }
  }
  return best;
}
