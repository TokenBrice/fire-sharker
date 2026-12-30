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
import { PLANE_HULLS, muzzleNoseDyPx } from '@content/planeHulls';
import type { WeaponId } from '@content/types';
import { SHOT_BEHAVIOR } from '@content/v07SimTypes';
import { FX_SCALE, INPUT_BIT, MAX_PLAYER_SHOTS, RESCUE_BEACON_FULL_TICKS, SHATTER_PULSE_R_FX, SYS_FLAG, SYSTEM_MODULE_PARAMS } from '@sim/constants';
import { VFX_RNG_SALT, createRng, nextU32, type RngState } from '@sim/math/rng';
import type { SimEvent, SimEventRing, SimEventSize } from '@sim/state/events';
import type { PlayerShotSlot } from '@sim/state/pools';
import type { PilotStatus, PlayerState, WorldState } from '@sim/state/world';
import { ArcadeBannerSystem, BOSS_WARNING_TICKS } from './arcadeBanners';
import { locateArmorBreak } from './combatReadability';
import { OVERHAUL_BITS, isCompactDroneShot, isOrbiter, isPlantedAnchor, isSupernovaCrownShot } from './overhaulVisuals';
import { getBombFlashMaxAlpha, getShakeMultiplier, type ScreenShakeMode } from './filters';
import { VictoryDanceController } from './victoryDance';
import {
  ENEMY,
  FX,
  HUD,
  ORDNANCE,
  PICKUP,
  PLAYER,
  PLAYER_FIRE_CORE_MIN_ALPHA,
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
import {
  V8_CRATER_IDS,
  V8_DEBRIS_CAP_IDS,
  V8_DEBRIS_GIRDER_IDS,
  V8_DEBRIS_PLATE_IDS,
  V8_DEBRIS_SHARD_IDS,
  V8_EXP_LG_IDS,
  V8_EXP_MD_IDS,
  V8_EXP_SM_IDS,
  V8_FLAMER_BULB_IDS,
  V8_FLAMER_CROWN_HI_IDS,
  V8_FLAMER_CROWN_LO_IDS,
  V8_FLAMER_CROWN_SUPER_IDS,
  V8_FLAMER_MAX_IDS,
  V8_FLAMER_MED_IDS,
  V8_FLAMER_MUZZLE_T1_IDS,
  V8_FLAMER_MUZZLE_T2_IDS,
  V8_FLAMER_MUZZLE_T3_IDS,
  V8_FLAMER_WIDE_IDS,
  V8_HIT_FLASH_IDS,
  V8_SPREAD_CENTER_IDS,
  V8_SPREAD_CRESCENT_HI_IDS,
  V8_SPREAD_CRESCENT_LO_IDS,
  V8_SPREAD_FLAK_IDS,
  V8_SPREAD_HOT_IDS,
  V8_SPREAD_MUZZLE_T1_IDS,
  V8_SPREAD_MUZZLE_T2_IDS,
  V8_SPREAD_MUZZLE_T3_IDS,
  V8_SPREAD_SIDE_IDS,
  V8_WATER_SLICK_IDS,
  V8_BEAM_SHARD_IDS, // p1
  V8_WINGMAN_SHOT_IDS, // p1
  V8_CHAKRAM_CATCH_IDS,
  V8_CHAKRAM_SAW_IDS,
} from './sprites/bakery/v8Fx';
import type { TerrainSurfaceSampler } from './terrain/types';
import { isNonSolidSurface } from './terrain/types'; // x2
import { V7_JET_EXHAUST } from './sprites/v7PlanesJets';
import type { BankIdx } from './sprites/bakery/weaponPlanes';
import { v8PlaneRig } from './sprites/v8PlaneRigs'; // p2: v0.8 plane muzzle / nozzle lifts
// x1: v0.8 PL-7 beam / VX-5 seeker routing
import {
  V8_BEAM_HIT_FRAMES,
  V8_SEEKER_HIT_FRAMES,
  WASP_MUZZLE_DY,
  isV8DirectionalSprite,
  v8BeamArcId,
  v8BeamSeekerMuzzleId,
  v8BeamShotSpriteId,
  v8SeekerShotSpriteId,
  v8SeekerWaspSpriteId,
} from './v8BeamSeeker'; // end x1
import { X2_V8_SPREAD_BURST_FRAMES, v8ChakramShotSpriteId, x2V8MuzzleSpriteId, x2V8RotatesAlongVelocity, x2V8ShotSpriteId, x2V8TorchScorchId } from './v8OverhaulFx'; // x2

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
  /** 1 px dark silhouette contour drawn behind every destructible ordnance round (pale terrain, foam, decks). */
  ordnanceOutline: { color: ORDNANCE.outline, layer: 'L5_ExplosionsPickups' },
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
  // v0.2/v0.5 weapon-tinted hit sparks, fire embers, Iron Bastion brass-tungsten flak & power escalation payoff
  sparkSpread: { color: WEAPON.spread.bright, layer: 'L5_ExplosionsPickups' },
  sparkFlame: { color: WEAPON.flamer.core, layer: 'L5_ExplosionsPickups' },
  sparkTorch: { color: WEAPON.flame.bright, layer: 'L5_ExplosionsPickups' },
  sparkTorchCrest: { color: WEAPON.flame.crest, layer: 'L5_ExplosionsPickups' },
  torchRing: { color: WEAPON.flame.ring, layer: 'L5_ExplosionsPickups' },
  sparkBeam: { color: WEAPON.beam.core, layer: 'L5_ExplosionsPickups' },
  sparkBeamHot: { color: WEAPON.beam.hot, layer: 'L5_ExplosionsPickups' },
  flameEmber: { color: WEAPON.flamer.mid, layer: 'L5_ExplosionsPickups' },
  flameEmberHot: { color: WEAPON.flamer.hot, layer: 'L5_ExplosionsPickups' },
  torchEmber: { color: WEAPON.flame.ring, layer: 'L5_ExplosionsPickups' },
  torchEmberHot: { color: WEAPON.flame.crest, layer: 'L5_ExplosionsPickups' },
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
  // v0.4/v0.5 5-weapon hit sparks, Flamer & Seeker trails, Wildfire/Burn/Resonance/Lock FX, arcade banners & victory choreography
  sparkSeeker: { color: WEAPON.seeker.bright, layer: 'L5_ExplosionsPickups' },
  sparkSeekerHot: { color: WEAPON.seeker.hot, layer: 'L5_ExplosionsPickups' },
  sparkChakram: { color: WEAPON.chakram.bright, layer: 'L5_ExplosionsPickups' },
  sparkChakramHot: { color: WEAPON.chakram.hot, layer: 'L5_ExplosionsPickups' },
  chakramDeep: { color: WEAPON.chakram.dark, layer: 'L5_ExplosionsPickups' },
  sparkFlamer: { color: WEAPON.flamer.mid, layer: 'L5_ExplosionsPickups' },
  sparkFlamerHot: { color: WEAPON.flamer.hot, layer: 'L5_ExplosionsPickups' },
  flamerRing: { color: WEAPON.flamer.ring, layer: 'L5_ExplosionsPickups' },
  seekerVapor: { color: V03_LIVING.contrail, layer: 'L5_ExplosionsPickups' },
  seekerVaporLime: { color: WEAPON.seeker.core, layer: 'L5_ExplosionsPickups' },
  wildfireOuter: { color: WEAPON.flamer.mid, layer: 'L5_ExplosionsPickups' },
  wildfireCore: { color: WEAPON.flamer.hot, layer: 'L5_ExplosionsPickups' },
  burnEmber: { color: WEAPON.flamer.core, layer: 'L5_ExplosionsPickups' },
  burnEmberHot: { color: WEAPON.flamer.hot, layer: 'L5_ExplosionsPickups' },
  resonanceEmerald: { color: WEAPON.beam.mid, layer: 'L5_ExplosionsPickups' },
  resonanceGold: { color: POWER.gold, layer: 'L5_ExplosionsPickups' },
  lockBracket: { color: WEAPON.seeker.bright, layer: 'L5_ExplosionsPickups' },
  lockBracketGold: { color: POWER.gold, layer: 'L5_ExplosionsPickups' },
  // Refit v2 shared status cues (JAM sparks, MARK reticle, slowed-bullet underlay).
  jamSpark: { color: WEAPON.seeker.bright, layer: 'L5_ExplosionsPickups' },
  jamSparkHot: { color: FX.flashCream, layer: 'L5_ExplosionsPickups' },
  markReticle: { color: WEAPON.seeker.core, layer: 'L5_ExplosionsPickups' },
  slowedBulletUnderlay: { color: V04_PRESENTATION.cryoRing, layer: 'L5_ExplosionsPickups' },
  // Refit v2 Active / Tactical Module cues (`moduleFx.ts`).
  echoHologram: { color: V04_PRESENTATION.cryoRing, layer: 'L3_AirUnits' },
  echoTether: { color: HUD.graze, layer: 'L5_ExplosionsPickups' },
  stasisRing: { color: V04_PRESENTATION.cryoRing, layer: 'L5_ExplosionsPickups' },
  hijackTether: { color: HUD.graze, layer: 'L5_ExplosionsPickups' },
  wingmanLiveryP1: { color: PLAYER.p1.hi, layer: 'L3_AirUnits' },
  wingmanLiveryP2: { color: PLAYER.p2.hi, layer: 'L3_AirUnits' },
  salvageCell: { color: PICKUP.fragmentLight, layer: 'L5_ExplosionsPickups' },
  focusBracket: { color: HUD.graze, layer: 'L7_PlayerHitboxes' },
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

/**
 * Destructible ordnance outline pass: the ordnance sprite is drawn once per offset (logical px), tinted
 * `RUNTIME_COLORS.ordnanceOutline` at this alpha (opaque, so overlapping copies stay one even tone), before the
 * sprite itself, giving a 1 px dark contour that follows the silhouette (horns and fins included). Pinned by
 * `tests/render/ordnanceContrast.test.ts`.
 */
export const ORDNANCE_OUTLINE_OFFSETS: readonly (readonly [number, number])[] = [
  [-1, 0],
  [1, 0],
  [0, -1],
  [0, 1],
];
export const ORDNANCE_OUTLINE_ALPHA = 1;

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
   * hard range cap (`SHARK_FIRE_MAX_EDGE_FX`, 260 px) measured from the shot's muzzle
   * origin. `-Infinity` when the shot has no hard range cap.
   */
  readonly minTop: number;
  /**
   * Lowest on-screen row (playfield px, integer, exclusive bottom edge) the drawn sprite may
   * reach. Emerald Beam segments are clipped at the muzzle nose (`floor(originY) -
   * muzzleNoseDyPx(weaponId)`) so no beam pixel ever draws through the fuselage or behind the tail,
   * at any interpolation alpha. `null` when the shot is not nose-anchored.
   */
  readonly maxBottom: number | null;
  /** Optional rotation in radians (0 for axis-aligned shots; used by oriented L4 `fx_arc_bolt` chains). */
  readonly rotation?: number;
  // p1: optional per-sample opacity (default 1) for flamer side/tail/outer-arc fade, spread far-field fade & beam rails
  readonly alpha?: number;
  // end p1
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

type Tier = 1 | 2 | 3 | 4 | 5 | 6;

function tierOf(level: number): Tier {
  if (level >= 6) return 6;
  if (level === 5) return 5;
  if (level === 4) return 4;
  if (level === 3) return 3;
  if (level === 2) return 2;
  return 1;
}

/** Duration of the L7 hitbox calibration pulse (ticks). */
export const HITBOX_CALIBRATION_PULSE_TICKS = 45;

/** Emerald Beam outer wing emitter threshold (`radiusFx <= 768` at Lv 1–3; legacy fallback when `shotClass === 0`). */
export const BEAM_WING_MAX_RADIUS_FX = 768;
/** Lv 4–6 core lane threshold (`radiusFx >= 1024`; legacy fallback when `shotClass === 0`). */
export const BEAM_LV4_CORE_MIN_RADIUS_FX = 1024;

/** Minimal per-pilot render hint (weapon Focus, falling back to physical FOCUS) — Overhauls read from `shot.upgradeMask`. */
export type PilotRenderHint = {
  readonly prevInputMask?: number;
  readonly echoTicks?: number;
  /** Weapon Focus this tick (includes Flywheel coast); preferred over `prevInputMask` when present. */
  readonly focused?: boolean;
  // p1 / w11-f2: optional pilot coordinates for flamer ±80 px outer-arc attenuation & >= 8 px nose clearance
  readonly x?: number;
  readonly prevX?: number;
  readonly y?: number;
  readonly prevY?: number;
  readonly active?: boolean;
  /** True during Victory Dance ascent/departure (`pose.hideHitboxAndRings`) to hide orbiters cleanly. */
  readonly hideHitboxAndRings?: boolean;
  // end p1
};

/** Enemies whose sprite turns to face its velocity (mirrors `renderer.ts` so death silhouette flashes match). */
export const ROTATING_ENEMIES: ReadonlySet<string> = new Set<string>([
  'enemy_cinder_kamikaze',
  'enemy_light_tank',
  'enemy_heavy_tank',
  'enemy_supply_convoy_truck',
  'enemy_scout_fighter',
  'enemy_flank_interceptor',
  // Sector 2–6 mobile & air craft
  'enemy_gunboat',
  'enemy_torpedo_bomber',
  'enemy_carrier_ace',
  'enemy_heavy_crawler',
  'enemy_foundry_interceptor',
  'enemy_desert_convoy',
  'enemy_dune_skimmer',
  'enemy_mirage_ace',
  'enemy_cryo_interceptor',
  'enemy_aegis_ace',
]);

function pilotFocusHeld(pilots: readonly PilotRenderHint[] | undefined, pilot: 0 | 1): boolean {
  const hint = pilots?.[pilot];
  if (hint?.focused !== undefined) return hint.focused;
  return ((hint?.prevInputMask ?? 0) & INPUT_BIT.FOCUS) !== 0;
}

/**
 * Sprite drawn for a player shot: Point-Defense drone interceptors route FIRST to compact `<= 10×12`
 * escort sprites, N3 `ORBIT` satellites to per-weapon orbiter sprites, then v0.7 Overhaul card variants
 * (read from the shot's own `upgradeMask`) & Lv 1–6 tier.
 */
export function playerShotSpriteId(
  shot: Readonly<PlayerShotSlot>,
  pilots?: readonly PilotRenderHint[],
  _v8Art = true,
): SpriteId {
  if (isCompactDroneShot(shot)) {
    return shot.homingTargetUid >= 0 || shot.retargetTimerTicks > 0 ? V8_WINGMAN_SHOT_IDS[1] : V8_WINGMAN_SHOT_IDS[0];
  }
  const tier = tierOf(shot.weaponLevel);
  if (isOrbiter(shot) && shot.weaponId === 'wpn_seeker') return v8SeekerWaspSpriteId(shot);
  if (isOrbiter(shot) && shot.weaponId === 'wpn_beam') return V8_BEAM_SHARD_IDS[(shot.uid + (shot.ageTicks >> 1)) & 1]!;
  const x2Id = x2V8ShotSpriteId(shot);
  if (x2Id !== null) return x2Id;
  const mask = shot.upgradeMask;
  switch (shot.weaponId) {
    case 'wpn_flame':
      // All `wpn_flame` shots are routed by `x2V8ShotSpriteId` above; fallback to gout 0.
      return V8_FLAMER_CROWN_LO_IDS[0]!;
    case 'wpn_beam':
      return v8BeamShotSpriteId(shot);
    case 'wpn_spread': {
      const p3 = (shot.uid + (shot.ageTicks >> 1)) % 3;
      if (shot.isShrapnel) return V8_SPREAD_FLAK_IDS[(shot.uid + (shot.ageTicks >> 1)) & 1]!;
      if (shot.shotClass === 3) {
        return tier >= 5 ? V8_SPREAD_CRESCENT_HI_IDS[p3]! : V8_SPREAD_CRESCENT_LO_IDS[p3]!;
      }
      if (shot.shotClass === 2) return V8_SPREAD_SIDE_IDS[tier][p3]!;
      const isOverpressure = (mask & OVERHAUL_BITS.spreadOverpressure) !== 0;
      if (shot.shotClass === 1) return isOverpressure ? V8_SPREAD_HOT_IDS[p3]! : V8_SPREAD_CENTER_IDS[tier][p3]!;
      return shot.vx === 0
        ? isOverpressure
          ? V8_SPREAD_HOT_IDS[p3]!
          : V8_SPREAD_CENTER_IDS[tier][p3]!
        : V8_SPREAD_SIDE_IDS[tier][p3]!;
    }
    case 'wpn_seeker':
      return v8SeekerShotSpriteId(shot);
    case 'wpn_chakram':
      return v8ChakramShotSpriteId(shot);
    case 'wpn_flamer': {
      const isCore = shot.shotClass === 1;
      const dragonFocus = isCore && (mask & OVERHAUL_BITS.flamerDragonCore) !== 0 && pilotFocusHeld(pilots, shot.pilot);
      if (isSupernovaCrownShot(shot)) return V8_FLAMER_CROWN_SUPER_IDS[(shot.uid + (shot.ageTicks >> 1)) & 3]!;
      // Spatially coherent scroll phase along each tendril so overlapping segments merge into ONE unbroken stream!
      const tendrilPhase = shot.tendrilIdx >= 0 ? shot.tendrilIdx * 2 : 0;
      const boil8 = ((shot.ageTicks >> 1) + tendrilPhase) & 7;
      // v0.9 f1: side streams use the 'max' ribbon scaled to their own hit diameter (`flamerFlankWidthScale`);
      // center scales med→wide→max.
      if (!isCore) return V8_FLAMER_MAX_IDS[boil8]!;
      if (dragonFocus || tier >= 6) return V8_FLAMER_MAX_IDS[boil8]!;
      if (tier >= 3) return V8_FLAMER_WIDE_IDS[boil8]!;
      return V8_FLAMER_MED_IDS[boil8]!;
    }
  }
}

/** Zero-GC fixed 12-entry typed scratch arrays for tracking the oldest active Flamer tip per `(pilot * 6 + tendrilIdx)`. */
const flamerTipAge = new Int32Array(12);
const flamerTipSlotIdx = new Int32Array(12);
const flamerTipSampleIdx = new Int32Array(12);
const p1SlotToSample = new Int32Array(MAX_PLAYER_SHOTS);
/** Extra vertical nose clearance (px) added above `v8PlaneRig('wpn_flamer').nozzleDy` (12) so flames start >= 8 px above the -16 px nose in every bank frame. */
export const V8_FLAMER_NOSE_CLEAR_EXTRA_PX = 12;

/**
 * Pure render-only placement for in-field score / squadron-clear popups so they never overlap an active
 * pickup cluster or a live pilot's forward shot column.
 * Places the label to the open side away from the player's shot column (or above the kill/pickup cluster
 * when a wide banner cannot sit solely on one side), clamped cleanly inside the 270×360 playfield.
 */
export function placeScoreCallout(
  x: number,
  y: number,
  text: string,
  world?: Readonly<Pick<WorldState, 'players' | 'pools'>>,
  existingCallouts?: readonly Readonly<Pick<CalloutFx, 'active' | 'x' | 'y' | 'text' | 'banner'>>[],
  baseDy = 12,
  scale = 1,
): { readonly x: number; readonly y: number } {
  const margin = 4;
  const halfW = Math.ceil(((text.length * 6 + 1) * scale) / 2) + 2;
  const minX = halfW + margin;
  const maxX = PLAYFIELD_W - halfW - margin;
  const clampX = (v: number) => Math.min(maxX, Math.max(minX, Math.round(v)));
  const clampY = (v: number) => Math.min(PLAYFIELD_H - 18, Math.max(20, Math.round(v)));

  // Collect active player shot-column anchors (logical px).
  let nearestPilotX = PLAYFIELD_W * 0.5;
  let nearestPilotY = PLAYFIELD_H;
  let nearestPilotDist = Infinity;
  const pilotCols: { px: number; py: number }[] = [];
  if (world) {
    for (const p of world.players) {
      if (!p || !p.active || (p.status !== 'Alive' && p.status !== 'PendingDeathbomb')) continue;
      const px = p.x / FX_SCALE;
      const py = p.y / FX_SCALE;
      pilotCols.push({ px, py });
      const d = Math.abs(px - x);
      if (d < nearestPilotDist) {
        nearestPilotDist = d;
        nearestPilotX = px;
        nearestPilotY = py;
      }
    }
  }

  const colHalfW = 24;
  const pickupPadX = 18;
  const pickupPadY = 16;

  // Check overlap penalty for a candidate (cx, cy).
  const scoreCandidate = (cx: number, cy: number): number => {
    let pen = 0;
    const left = cx - halfW;
    const right = cx + halfW;
    // Penalty for overlapping any pilot's forward shot column.
    for (const col of pilotCols) {
      if (cy < col.py + 8) {
        const cL = col.px - colHalfW;
        const cR = col.px + colHalfW;
        const ov = Math.min(right, cR) - Math.max(left, cL);
        if (ov > 0) pen += 100 + ov * 4;
      }
    }
    // Penalty for overlapping any active pickup cluster.
    if (world) {
      for (const pk of world.pools.pickups) {
        if (!pk.active) continue;
        const pkx = pk.x / FX_SCALE;
        const pky = pk.y / FX_SCALE;
        const dx = Math.max(0, Math.max(left - pkx, pkx - right));
        const dy = Math.abs(cy - pky);
        if (dx < pickupPadX && dy < pickupPadY) {
          pen += 140 + (pickupPadX - dx) * 3 + (pickupPadY - dy) * 3;
        }
      }
    }
    // Penalty for overlapping another active non-banner callout.
    if (existingCallouts) {
      for (const c of existingCallouts) {
        if (!c.active || c.banner) continue;
        const chW = Math.ceil((c.text.length * 6 + 1) / 2) + 2;
        const ovX = Math.min(right, c.x + chW) - Math.max(left, c.x - chW);
        const dy = Math.abs(cy - c.y);
        if (ovX > 0 && dy < 11) pen += 80 + (11 - dy) * 5;
      }
    }
    // Slight preference for staying reasonably near the kill/event y.
    pen += Math.abs(cy - (y - baseDy)) * 0.15 + Math.abs(cx - x) * 0.05;
    return pen;
  };

  // Prefer the side with more horizontal room away from the nearest pilot's shot column.
  const rightX = clampX(Math.max(x + halfW + 14, nearestPilotX + colHalfW + halfW + 4));
  const leftX = clampX(Math.min(x - halfW - 14, nearestPilotX - colHalfW - halfW - 4));
  const sideY = clampY(y - baseDy);
  const aboveY = clampY(Math.min(y - baseDy - 18, nearestPilotY - 40));
  const highY = clampY(y - baseDy - 36);
  const belowY = clampY(y + 22);

  const candidates: readonly (readonly [number, number])[] = [
    [rightX, sideY],
    [leftX, sideY],
    [rightX, aboveY],
    [leftX, aboveY],
    [clampX(x), aboveY],
    [rightX, highY],
    [leftX, highY],
    [clampX(x), highY],
    [rightX, belowY],
    [leftX, belowY],
  ];

  let bestX = candidates[0]![0];
  let bestY = candidates[0]![1];
  let bestPen = Infinity;
  for (const [cx, cy] of candidates) {
    const p = scoreCandidate(cx, cy);
    if (p < bestPen) {
      bestPen = p;
      bestX = cx;
      bestY = cy;
    }
  }
  return { x: bestX, y: bestY };
}

/** Fire Shark flank stream (v0.9 `w50s` / c1): opacity across its sim reach. */
export const FLAMER_FLANK_ALPHA = 0.88;
/** Baked width (px) of the 'max' flamer ribbon that flank streams draw (`V8_FLAMER_MAX_IDS`). */
export const FLAMER_FLANK_SPRITE_WIDTH_PX = 13;

/**
 * v0.9 f1: horizontal scale that draws a flank ribbon exactly as wide as it hits: the shot's own hit diameter
 * (`2 × radiusFx`, 16 px at Lv 1-3, 18 px at Lv 4-6) over the 13 px 'max' ribbon. Read per shot, like `rangeFx`.
 */
export function flamerFlankWidthScale(radiusFx: number): number {
  return (2 * radiusFx) / FX_SCALE / FLAMER_FLANK_SPRITE_WIDTH_PX;
}

/**
 * p1/w11 + v0.9: render-only Flamer width scale & opacity. Core: full width, tail fade over the far third. Flanks
 * (v0.9 `w50s`, c1 reach): full flame over their whole sim reach (210 / 220 / 230 px at Lv 1-2 / 3-4 / 5-6, read
 * per shot from `rangeFx`) and at their hit diameter (f1, read per shot from `radiusFx`), so the drawn flame is
 * exactly where flank damage lands; no lateral fade; tail fade only over the last 20% of reach.
 */
function p1FlamerSegmentStyle(
  slot: Readonly<PlayerShotSlot>,
  sampleX: number,
  sampleY: number,
  outStyle: { scaleX: number; alpha: number },
): void {
  const isSide = slot.shotClass !== 1;
  let sx = isSide ? flamerFlankWidthScale(slot.radiusFx) : 1;
  let alpha = isSide ? FLAMER_FLANK_ALPHA : 1;
  const ageT = slot.maxAgeTicks > 0 ? slot.ageTicks / slot.maxAgeTicks : 0;
  const distT =
    slot.rangeFx > 0
      ? Math.hypot(sampleX - slot.originX / FX_SCALE, sampleY - slot.originY / FX_SCALE) / (slot.rangeFx / FX_SCALE)
      : 0;
  const progress = Math.min(1, Math.max(ageT, distT));
  const tailStart = isSide ? 0.8 : 0.66;
  if (progress > tailStart) {
    const tailT = (progress - tailStart) / (1 - tailStart);
    sx *= 1 - 0.56 * tailT;
    alpha *= 1 - 0.66 * tailT;
  }
  outStyle.scaleX = Math.max(0.42, sx);
  outStyle.alpha = alpha;
}
const p1FlamerStyleScratch = { scaleX: 1, alpha: 1 };
// end p1

// Keep high-water storage separate from the visible range. Tail samples (stitches,
// crowns and muzzle flashes) survive frames where their output shrinks to zero.
const samplePools = new WeakMap<PlayerShotRenderSample[], MutableSample[]>();

/** Defer trimming until all passes have populated a frame, so each pass can reuse the next one's tail. */
interface SampleCursor { count: number }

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
  alpha = 1,
): MutableSample {
  let sample = out[n] as MutableSample | undefined;
  if (!sample) {
    let pool = samplePools.get(out);
    if (!pool) {
      pool = [];
      samplePools.set(out, pool);
    }
    sample = pool[n] ??= { spriteId, pilot, x, y, scaleX, scaleY, minTop, maxBottom, rotation, alpha };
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
  sample.alpha = alpha;
  return sample;
}

/** Predicate matching `PixiRenderer`'s pack-alias check: true only when the v0.8 plane frame actually loaded. */
export type V8PlaneDrawnCheck = (weaponId: WeaponId, pilot: 0 | 1) => boolean;

/** Fill `out` with render samples for all active player shots + Flamer 3-orb boiling tip crowns (reuses `out`'s objects). */
export function samplePlayerShots(
  slots: readonly Readonly<PlayerShotSlot>[],
  alpha: number,
  out: PlayerShotRenderSample[] = [],
  pilots?: readonly PilotRenderHint[],
  _v8Art = true,
  v8PlaneDrawn?: V8PlaneDrawnCheck,
  poses?: readonly Readonly<{ hideHitboxAndRings?: boolean }>[],
  cursor?: SampleCursor,
): PlayerShotRenderSample[] {
  const a = Math.min(1, Math.max(0, alpha));
  flamerTipAge.fill(-1);
  flamerTipSlotIdx.fill(-1);
  flamerTipSampleIdx.fill(-1);
  p1SlotToSample.fill(-1, 0, Math.min(slots.length, p1SlotToSample.length)); // p1
  let n = 0;
  for (let i = 0; i < slots.length; i++) {
    const s = slots[i]!;
    if (!s.active) continue;
    // N2 `ANCHOR` hazards render on L5 at `<= 40%` alpha (`drawOverhaulPrimitives`), never into L4.
    if (isPlantedAnchor(s)) continue;
    const orbiter = isOrbiter(s);
    if (orbiter && (poses?.[s.pilot]?.hideHitboxAndRings || pilots?.[s.pilot]?.hideHitboxAndRings)) continue;
    // Orbiters (vx/vy stay 0) and Kinetic Chakram discs (which flip velocity on apex/deflect) interpolate
    // linearly from prevX/prevY to x/y so sub-tick sampling never jumps backward on a direction reversal.
    const interpFromPrev = orbiter || s.weaponId === 'wpn_chakram';
    const xFx = interpFromPrev ? s.prevX + (s.x - s.prevX) * a : s.x - s.vx * (1 - a);
    const yFx = interpFromPrev ? s.prevY + (s.y - s.prevY) * a : s.y - s.vy * (1 - a);
    let scaleX = 1;
    let scaleY = 1;
    let sampleAlpha = 1; // p1
    // Escort-drone, orbiter & shrapnel shots are strictly exempt from FLAME_PLUME_GROWTH, flame tip-swap,
    // range-cap clamp, and beam nose-clip.
    const isWingman = isCompactDroneShot(s) || orbiter;
    const isShrapnel = s.isShrapnel || s.genDepth > 0;
    const isSuperCrown = isSupernovaCrownShot(s);
    const spriteId = playerShotSpriteId(s, pilots);
    // Leading-edge wall: the sim pins `y - radius` at `originY - hardRangeCapFx`, so the
    // drawn plume may never reach above that row either (ceil = stay on the muzzle side).
    const minTop = !isWingman && !isShrapnel && s.hardRangeCapFx > 0 ? Math.ceil((s.originY - s.hardRangeCapFx) / FX_SCALE) : -Infinity;
    // Nose anchor: vertical Emerald Beam (and Fire Shark Flamer) segments never draw below the muzzle nose
    // they were fired from (symmetric to the Shark Fire `minTop` wall), so the aircraft hull stays crisp.
    // Radial `isShrapnel` shards (Prism Nova) & N1 children are exempt from nose-clip. The clip row is
    // the plane's own muzzle socket (`muzzleNoseDyPx(weaponId)`).
    const planeV8 = v8PlaneDrawn ? v8PlaneDrawn(s.weaponId, s.pilot) : true;
    // w11: guarantee v0.8 Fire Shark flamer streams (both center & angled flanks, both pilots, every bank frame)
    // start at least 8 px above the -16 px nose tip (`nozzleDy 12 + 12 = 24` px above hull center, clamped against
    // the higher of `originY` and the live pilot's `y` so upward movement never pulls the hull into the flame root).
    const phNose = pilots?.[s.pilot];
    const livePilotY =
      phNose && phNose.active !== false && phNose.y !== undefined
        ? (phNose.prevY !== undefined ? phNose.prevY + (phNose.y - phNose.prevY) * a : phNose.y) / FX_SCALE
        : null;
    const flamerNoseLift =
      planeV8 && s.weaponId === 'wpn_flamer'
        ? ((v8PlaneRig(s.weaponId)?.nozzleDy ?? muzzleNoseDyPx(s.weaponId)) + V8_FLAMER_NOSE_CLEAR_EXTRA_PX)
        : (planeV8 ? v8PlaneRig(s.weaponId)?.nozzleDy : undefined) ?? muzzleNoseDyPx(s.weaponId);
    const flamerClipAnchorY =
      planeV8 && s.weaponId === 'wpn_flamer' && livePilotY !== null && (phNose?.echoTicks ?? 0) <= 0
        ? Math.min(Math.floor(s.originY / FX_SCALE), Math.floor(livePilotY))
        : Math.floor(s.originY / FX_SCALE);
    const maxBottom =
      !isWingman &&
      !isShrapnel &&
      ((s.vx === 0 && s.weaponId === 'wpn_beam' && s.shotBehavior === SHOT_BEHAVIOR.STANDARD) ||
        (planeV8 && s.weaponId === 'wpn_flamer' && !isSuperCrown))
        ? flamerClipAnchorY - flamerNoseLift
        : null;
    // end p1
    // Rotate angled Spread chevrons/crescents, Jet Lance, angled Beam refraction, Volt-Seekers,
    // Fire Shark Flamer ribbons/sparks, Flame/Beam radial shrapnel, homing wingman missiles, and ricochet rounds along velocity.
    let rotation = 0;
    const isHomingMissile = isCompactDroneShot(s) && (s.homingTargetUid >= 0 || s.retargetTimerTicks > 0);
    const isSeeker = !isWingman && s.weaponId === 'wpn_seeker';
    const isAngledSpread = !isWingman && s.weaponId === 'wpn_spread' && (s.vx !== 0 || isShrapnel);
    const isAngledFlamer = !isWingman && s.weaponId === 'wpn_flamer' && (s.vx !== 0 || isShrapnel);
    const isFlameShrapnel = !isWingman && s.weaponId === 'wpn_flame' && isShrapnel;
    const isAngledJetLance = false;
    const isAngledBeam = !isWingman && s.weaponId === 'wpn_beam' && (s.vx !== 0 || isShrapnel);
    const isRicochet = !isWingman && s.ricochetRemaining > 0 && s.vx !== 0;
    if (orbiter) {
      // Tangent heading around the owner (Angle1024 → radians), so blades / drones fly nose-first.
      rotation = (s.orbitAngleAng / 1024) * Math.PI * 2 + (s.orbitAngVelAng >= 0 ? Math.PI : 0);
    } else if (
      (isSeeker ||
        isAngledSpread ||
        isAngledFlamer ||
        isFlameShrapnel ||
        isAngledJetLance ||
        isAngledBeam ||
        isHomingMissile ||
        isRicochet) &&
      (s.vx !== 0 || s.vy !== 0)
    ) {
      const r = Math.atan2(s.vy, s.vx) + Math.PI / 2;
      rotation = Math.abs(r) < 1e-4 ? 0 : r;
    }
    if (isV8DirectionalSprite(spriteId)) rotation = 0; // heading is baked into the sprite (16 directions)
    // Jet Lance gouts and directional Torch teardrop gouts fly nose-first on angled lanes.
    if (rotation === 0 && (s.vx !== 0 || s.vy !== 0) && x2V8RotatesAlongVelocity(spriteId)) {
      const r = Math.atan2(s.vy, s.vx) + Math.PI / 2;
      rotation = Math.abs(r) < 1e-4 ? 0 : r;
    }
    let sampleX = xFx / FX_SCALE;
    let sampleY = yFx / FX_SCALE;
    // Under v0.8, freshly emitted angled flank Flamer segments shift forward from the larger 34×32 plane's
    // nose/gun barrels so newly fired ribbons never overlap the red wings. Only a plane drawn with v0.8 art
    // that has a rig (p2: `v8PlaneRig`) gets the push; v0.7 hulls and jets keep their sockets.
    const v8Hull = planeV8 && v8PlaneRig(s.weaponId) !== undefined; // p2 / h1
    if (v8Hull && !isWingman && !isShrapnel && !isSuperCrown && s.weaponId === 'wpn_flamer' && s.vx !== 0 && s.ageTicks <= 3) {
      const spd = Math.hypot(s.vx, s.vy);
      if (spd > 1) {
        // p1: stronger forward clearance so flank streams start cleanly ahead of the nose/wings
        const push = (4 - s.ageTicks) * 5.5;
        sampleX += (s.vx / spd) * push;
        sampleY += (s.vy / spd) * push;
        scaleY = Math.min(scaleY, 0.64);
      }
    }
    // render-only per-weapon visual taming (Flamer side/tail, Spread LV6 far-field fade, Beam LV6 side rails)
    if (!isWingman && !isShrapnel) {
      if (s.weaponId === 'wpn_flamer' && !isSuperCrown) {
        p1FlamerSegmentStyle(s, sampleX, sampleY, p1FlamerStyleScratch);
        scaleX *= p1FlamerStyleScratch.scaleX;
        sampleAlpha = p1FlamerStyleScratch.alpha;
      } else if (s.weaponId === 'wpn_spread' && s.weaponLevel >= 5) {
        const travelPx = Math.hypot(xFx - s.originX, yFx - s.originY) / FX_SCALE;
        if (travelPx > 120) {
          const fadeT = Math.min(1, (travelPx - 120) / 105);
          // p1 R2: smooth calm far field at Lv6 (0.44 center/mid, 0.38 outer crescents past ~225 px)
          const maxDrop = s.weaponLevel >= 6 ? (s.shotClass === 3 ? 0.62 : 0.56) : 0.36;
          sampleAlpha = 1 - maxDrop * fadeT;
        }
      } else if (s.weaponId === 'wpn_beam' && s.weaponLevel >= 6 && (s.shotClass === 2 || s.shotClass === 3)) {
        if (sampleY < 72) {
          const topT = Math.max(0, Math.min(1, (sampleY - 8) / 64));
          sampleAlpha = 0.35 + 0.65 * topT;
        }
      }
    }
    // end p1
    writeSample(
      out,
      n,
      spriteId,
      s.pilot,
      sampleX,
      sampleY,
      scaleX,
      scaleY,
      minTop,
      maxBottom,
      rotation,
      sampleAlpha,
    );
    if (i < p1SlotToSample.length) p1SlotToSample[i] = n;
    // Track oldest active Flamer ribbon segment (`ageTicks >= 4`) per `(pilot * 6 + tendrilIdx)` for 3-orb boiling crowns.
    if (!isWingman && s.weaponId === 'wpn_flamer' && !s.isShrapnel && s.tendrilIdx >= 0 && s.tendrilIdx < 6 && s.ageTicks >= 4) {
      const k = s.pilot * 6 + s.tendrilIdx;
      if (s.ageTicks > flamerTipAge[k]!) {
        flamerTipAge[k] = s.ageTicks;
        flamerTipSlotIdx[k] = i;
        flamerTipSampleIdx[k] = n;
      }
    }
    n++;
  }
  // Emit 3-sphere boiling fireball tip crowns on each active Fire Shark Flamer tendril.
  for (let k = 0; k < 12; k++) {
    const slotIdx = flamerTipSlotIdx[k]!;
    if (slotIdx < 0) continue;
    const tipSlot = slots[slotIdx]!;
    // Supernova Crown already renders `v8_shot_flamer_crown_super_*` directly as its shot sprite.
    if (isSupernovaCrownShot(tipSlot)) continue;
    const tipSampleIdx = flamerTipSampleIdx[k]!;
    if (tipSampleIdx < 0) continue;
    const tipSample = out[tipSampleIdx]!;
    const speed = Math.hypot(tipSlot.vx, tipSlot.vy);
    const dirX = speed > 1 ? tipSlot.vx / speed : 0;
    const dirY = speed > 1 ? tipSlot.vy / speed : -1;
    const tipX = tipSample.x + dirX * 11;
    const tipY = tipSample.y + dirY * 11;
    const isHi = tipSlot.weaponLevel >= 4 || (tipSlot.weaponLevel === 3 && tipSlot.shotClass === 1);
    const cFrame4 = (tipSlot.uid + (tipSlot.ageTicks >> 1)) & 3;
    // keep side-stream crowns slim and translucent
    const isSide = tipSlot.shotClass !== 1;
    const crownId: SpriteId = !isSide && isHi ? V8_FLAMER_CROWN_HI_IDS[cFrame4]! : V8_FLAMER_CROWN_LO_IDS[cFrame4]!;
    const ph = pilots?.[tipSlot.pilot];
    p1FlamerSegmentStyle(tipSlot, tipX, tipY, p1FlamerStyleScratch);
    const crownScale = isSide ? Math.min(0.68, p1FlamerStyleScratch.scaleX * 0.78) : Math.max(0.55, p1FlamerStyleScratch.scaleX);
    const crownAlpha = isSide ? Math.min(0.55, p1FlamerStyleScratch.alpha) : Math.max(0.45, p1FlamerStyleScratch.alpha);
    const tipPilotY =
      ph && ph.active !== false && ph.y !== undefined
        ? (ph.prevY !== undefined ? ph.prevY + (ph.y - ph.prevY) * a : ph.y) / FX_SCALE
        : tipSlot.originY / FX_SCALE;
    const crownMaxBottom = Math.floor(Math.min(tipSlot.originY / FX_SCALE, tipPilotY)) - 24;
    writeSample(out, n, crownId, tipSlot.pilot, tipX, tipY, crownScale, crownScale, -Infinity, crownMaxBottom, tipSample.rotation ?? 0, crownAlpha);
    n++;
  }
  if (cursor) cursor.count = n;
  else out.length = n;
  return out;
}

/** Zero-GC scratch buffers for v0.8 renderer-side continuous flamethrower ribbon stitching (12 tendrils: 2 pilots × 6). */
const V8_STITCH_MAX_PER_TENDRIL = 32;
const v8StitchCount = new Int32Array(12);
const v8StitchSlotIdx = new Int32Array(12 * V8_STITCH_MAX_PER_TENDRIL);
const v8StitchSampleIdx = new Int32Array(12 * V8_STITCH_MAX_PER_TENDRIL);
const v8StitchAge = new Int32Array(12 * V8_STITCH_MAX_PER_TENDRIL);
const v8StitchX = new Float32Array(12 * V8_STITCH_MAX_PER_TENDRIL);
const v8StitchY = new Float32Array(12 * V8_STITCH_MAX_PER_TENDRIL);

/**
 * Renderer-side stitching for `wpn_flamer`:
 *  - Aligns every curved sweeping flank segment to the local curve tangent (`next - prev`) instead of
 *    its radial launch velocity so curved sweeps flow smoothly with zero stair-stepped corners!
 *  - Bridges consecutive segments along a tendril and connects the aircraft wingtip/nose to the newest
 *    fresh segment so every tendril renders as one unbroken, roaring ribbon of fire.
 * Reads sim shot positions only (zero sim mutation).
 */
export function appendV8FlamerRibbonStitches(
  slots: readonly Readonly<PlayerShotSlot>[],
  players: readonly Readonly<Pick<PlayerState, 'active' | 'status' | 'x' | 'y' | 'prevX' | 'prevY' | 'prevInputMask'> & Partial<Pick<PlayerState, 'echoTicks' | 'echoX' | 'echoY'>>>[],
  alpha: number,
  out: PlayerShotRenderSample[],
  cursor?: SampleCursor,
): PlayerShotRenderSample[] {
  const a = Math.min(1, Math.max(0, alpha));
  v8StitchCount.fill(0);

  // p1: look up each active flamer slot's exact sample index from `p1SlotToSample` (stays aligned even after seeker clustering)
  for (let i = 0; i < slots.length; i++) {
    const s = slots[i]!;
    if (!s.active || isPlantedAnchor(s)) continue;
    const sampleIdx = i < p1SlotToSample.length ? p1SlotToSample[i]! : -1;
    if (sampleIdx < 0 || sampleIdx >= (cursor?.count ?? out.length)) continue;
    if (isCompactDroneShot(s) || isOrbiter(s) || s.isShrapnel || s.genDepth > 0 || isSupernovaCrownShot(s) || s.weaponId !== 'wpn_flamer') {
      continue;
    }
    if (s.tendrilIdx < 0 || s.tendrilIdx >= 6) continue;
    const k = s.pilot * 6 + s.tendrilIdx;
    const count = v8StitchCount[k]!;
    if (count >= V8_STITCH_MAX_PER_TENDRIL) continue;
    const base = k * V8_STITCH_MAX_PER_TENDRIL;
    const sm = out[sampleIdx]!;
    const sx = sm.x;
    const sy = sm.y;
    // end p1
    // Insertion-sort by ageTicks ascending (newest near aircraft -> oldest near tip)
    let pos = count;
    while (pos > 0 && v8StitchAge[base + pos - 1]! > s.ageTicks) {
      v8StitchAge[base + pos] = v8StitchAge[base + pos - 1]!;
      v8StitchSlotIdx[base + pos] = v8StitchSlotIdx[base + pos - 1]!;
      v8StitchSampleIdx[base + pos] = v8StitchSampleIdx[base + pos - 1]!;
      v8StitchX[base + pos] = v8StitchX[base + pos - 1]!;
      v8StitchY[base + pos] = v8StitchY[base + pos - 1]!;
      pos--;
    }
    v8StitchAge[base + pos] = s.ageTicks;
    v8StitchSlotIdx[base + pos] = i;
    v8StitchSampleIdx[base + pos] = sampleIdx;
    v8StitchX[base + pos] = sx;
    v8StitchY[base + pos] = sy;
    v8StitchCount[k] = count + 1;
  }

  let n = cursor?.count ?? out.length;
  const segH = 44; // logical height of v8_shot_flamer_*_0..7

  for (let k = 0; k < 12; k++) {
    const count = v8StitchCount[k]!;
    if (count === 0) continue;
    const base = k * V8_STITCH_MAX_PER_TENDRIL;
    const pilotIdx = (k >= 6 ? 1 : 0) as 0 | 1;
    const tendrilIdx = k % 6;
    const firstSlot = slots[v8StitchSlotIdx[base]!]!;
    const isFlank = firstSlot.shotClass !== 1;
    const p = players[pilotIdx];
    const hasShip = Boolean(p && p.active && (p.status === 'Alive' || p.status === 'PendingDeathbomb'));
    const echo = (p?.echoTicks ?? 0) > 0;
    const shipX = echo ? (p?.echoX ?? firstSlot.originX) / FX_SCALE : hasShip ? (p!.prevX + (p!.x - p!.prevX) * a) / FX_SCALE : v8StitchX[base]!;
    const shipY = echo ? (p?.echoY ?? firstSlot.originY) / FX_SCALE : hasShip ? (p!.prevY + (p!.y - p!.prevY) * a) / FX_SCALE : v8StitchY[base]!;
    const offX =
      firstSlot.shotClass === 1
        ? firstSlot.weaponLevel <= 1
          ? 0
          : tendrilIdx === 0
            ? -5
            : 5
        : (tendrilIdx & 1) === 0
          ? -12
          : 12;
    // w11: guarantee flame bridges start >= 8 px above the MK-I Fire Shark -16 px nose (`shipY - 24` center & flank)
    // in every bank frame and both players, and clip all bridges against `Math.floor(nozY)`.
    const nozX = shipX + offX;
    const nozY = shipY - 24;
    const stitchMaxBottom = hasShip ? Math.floor(nozY) : null;
    // end p1

    // 1. Re-orient sweeping flank samples cleanly along the true local curve tangent (`older - newer`)
    //    so curved tendrils form one unbroken liquid-fire serpent with zero protruding square corners!
    if (isFlank) {
      for (let j = 0; j < count; j++) {
        const sm = out[v8StitchSampleIdx[base + j]!] as MutableSample | undefined;
        if (!sm) continue;
        const prevX = j === 0 && hasShip && firstSlot.ageTicks <= 4 ? nozX : j > 0 ? v8StitchX[base + j - 1]! : v8StitchX[base + j]!;
        const prevY = j === 0 && hasShip && firstSlot.ageTicks <= 4 ? nozY : j > 0 ? v8StitchY[base + j - 1]! : v8StitchY[base + j]!;
        const nextX = j + 1 < count ? v8StitchX[base + j + 1]! : v8StitchX[base + j]!;
        const nextY = j + 1 < count ? v8StitchY[base + j + 1]! : v8StitchY[base + j]!;
        const tdx = nextX - prevX;
        const tdy = nextY - prevY;
        if (Math.hypot(tdx, tdy) > 2) {
          const rot = Math.atan2(tdy, tdx) + Math.PI * 0.5;
          sm.rotation = Math.abs(rot) < 1e-4 ? 0 : rot;
          // Fit each curved segment tightly to local chord span (+10 px overlap) so bends never stick out
          const spanPrev = j > 0 ? Math.hypot(v8StitchX[base + j]! - v8StitchX[base + j - 1]!, v8StitchY[base + j]! - v8StitchY[base + j - 1]!) : 24;
          const spanNext = j + 1 < count ? Math.hypot(v8StitchX[base + j + 1]! - v8StitchX[base + j]!, v8StitchY[base + j + 1]! - v8StitchY[base + j]!) : 24;
          const avgSpan = (spanPrev + spanNext) * 0.5;
          sm.scaleY = Math.min(1.05, Math.max(0.68, (avgSpan + 10) / segH));
        }
      }
    }

    // 2. Bridge from aircraft nozzle clearance point to the newest fresh segment (`ageTicks <= 4`)
    if (hasShip && firstSlot.ageTicks <= 4) {
      const nx = v8StitchX[base]!;
      const ny = v8StitchY[base]!;
      const dx = nx - nozX;
      const dy = ny - nozY;
      const dist = Math.hypot(dx, dy);
      // p1: only bridge forward of the nose clearance row (`ny < nozY - 4`) and apply side/tail style
      if (ny < nozY - 4 && dist > 14 && dist < 64) {
        const rot = Math.atan2(dy, dx) + Math.PI * 0.5;
        const spriteId = playerShotSpriteId(firstSlot, players, true);
        const mx = (nozX + nx) * 0.5;
        const my = (nozY + ny) * 0.5;
        p1FlamerSegmentStyle(firstSlot, mx, my, p1FlamerStyleScratch);
        writeSample(
          out,
          n,
          spriteId,
          pilotIdx,
          mx,
          my,
          p1FlamerStyleScratch.scaleX,
          Math.max(0.55, (dist + 4) / segH),
          -Infinity,
          stitchMaxBottom,
          Math.abs(rot) < 1e-4 ? 0 : rot,
          p1FlamerStyleScratch.alpha,
        );
        n++;
      }
      // end p1
    }

    // 3. Stitch consecutive segments along the tendril across curved sweeping flanks or rapid movement gaps
    for (let j = 0; j < count - 1; j++) {
      const ax = v8StitchX[base + j]!;
      const ay = v8StitchY[base + j]!;
      const bx = v8StitchX[base + j + 1]!;
      const by = v8StitchY[base + j + 1]!;
      const dx = bx - ax;
      const dy = by - ay;
      const dist = Math.hypot(dx, dy);
      if (dist <= 14 || dist >= 84) continue;
      // Straight center tendrils already overlap by 17 px; only bridge when stretched > 29 px or curving smoothly
      if (!isFlank && dist <= 29) continue;
      const olderSlot = slots[v8StitchSlotIdx[base + j + 1]!]!;
      const rot = Math.atan2(dy, dx) + Math.PI * 0.5;
      const spriteId = playerShotSpriteId(olderSlot, players, true);
      // p1: match segment width taper & opacity (flank alpha/width, tail fade)
      const mx = (ax + bx) * 0.5;
      const my = (ay + by) * 0.5;
      p1FlamerSegmentStyle(olderSlot, mx, my, p1FlamerStyleScratch);
      writeSample(
        out,
        n,
        spriteId,
        pilotIdx,
        mx,
        my,
        p1FlamerStyleScratch.scaleX,
        Math.max(0.65, (dist + 6) / segH),
        -Infinity,
        stitchMaxBottom,
        Math.abs(rot) < 1e-4 ? 0 : rot,
        p1FlamerStyleScratch.alpha,
      );
      // end p1
      n++;
    }
  }
  if (cursor) cursor.count = n;
  else out.length = n;
  return out;
}

/** Weapon family tag for pooled muzzle flares. */
export type MuzzleKind = 'spread' | 'flame' | 'beam' | 'seeker' | 'flamer' | 'chakram';

/** Flare lifetime (ticks): Spread/Seeker/Chakram 2, Shark Torch / Beam / Fire Shark Flamer 3. */
export const MUZZLE_TICKS: Readonly<Record<MuzzleKind, number>> = { spread: 2, flame: 3, beam: 3, seeker: 2, flamer: 3, chakram: 2 };
/**
 * Legacy fixed v0.6 nose lift (px). v0.7 flares & beam nose-clips use the per-plane muzzle socket
 * `muzzleNoseDyPx(weaponId)` from `@content/planeHulls` instead.
 */
export const MUZZLE_NOSE_DY = 8;

type NozzlePx = readonly [number, number];
type ExhaustPair = readonly [NozzlePx, NozzlePx];
const dashAnchors = new Map<WeaponId, Partial<Record<BankIdx, ExhaustPair>>>();

/** Bank-specific jet sockets, or a paired trail at the tail of a prop aircraft. */
export function dashTrailNozzles(weaponId: WeaponId, bank: BankIdx = 0): ExhaustPair {
  let banks = dashAnchors.get(weaponId);
  if (!banks) {
    banks = {};
    dashAnchors.set(weaponId, banks);
  }
  const cached = banks[bank];
  if (cached) return cached;
  const nozzles = V7_JET_EXHAUST[weaponId]?.nozzles[bank];
  const x = nozzles?.[0]?.[0] ?? 0;
  const y = nozzles?.[0]?.[1] ?? ((PLANE_HULLS[weaponId].size2x[1] >> 2) - 1);
  const pair: ExhaustPair = nozzles && nozzles.length >= 2
    ? [nozzles[0]!, nozzles[1]!]
    : [[x - 1.5, y], [x + 1.5, y]];
  banks[bank] = pair;
  return pair;
}

/**
 * Append one tiered muzzle-flare sample per pilot with a live flare (plus Lv 4–6 `wpn_flamer`
 * twin wingtip ignition bulbs `fx_flamer_bulb_0..1` at `p.x ± 9, p.y - 4`), anchored to the pilot's
 * interpolated position, after the shot samples already in `out`. Flares & bulbs live in the SAME
 * `L4_PlayerFire` RenderTexture as the shots, so they count toward coverage.
 */
export function appendMuzzleSamples(
  vfx: Readonly<Pick<VfxSystem, 'muzzles'>> & {
    readonly vfxTick?: number;
    readonly living?: Readonly<Pick<LivingWorldSystem, 'pilotBankIndex'>>;
  },
  world: Readonly<Pick<WorldState, 'players'>>,
  alpha: number,
  out: PlayerShotRenderSample[],
  _v8Art = true,
  v8PlaneDrawn?: V8PlaneDrawnCheck,
  cursor?: SampleCursor,
): PlayerShotRenderSample[] {
  const a = Math.min(1, Math.max(0, alpha));
  let n = cursor?.count ?? out.length;
  for (const m of vfx.muzzles) {
    if (!m.active) continue;
    const p = world.players[m.pilot];
    if (!p || !p.active || (p.status !== 'Alive' && p.status !== 'PendingDeathbomb')) continue;
    const shipX = Math.round((p.prevX + (p.x - p.prevX) * a) / FX_SCALE);
    const shipY = Math.round((p.prevY + (p.y - p.prevY) * a) / FX_SCALE);
    const pipSwell = 1 + 0.06 * Math.max(0, Math.min(4, m.pProgress));
    let muzzleId: SpriteId;
    if (m.kind === 'flamer') {
      const f3 = ((vfx.vfxTick ?? m.ticks) >> 1) % 3;
      muzzleId =
        m.weaponLevel >= 5
          ? V8_FLAMER_MUZZLE_T3_IDS[f3]!
          : m.weaponLevel >= 3
            ? V8_FLAMER_MUZZLE_T2_IDS[f3]!
            : V8_FLAMER_MUZZLE_T1_IDS[f3]!;
    } else if (m.kind === 'spread') {
      const f3 = ((vfx.vfxTick ?? m.ticks) >> 1) % 3;
      muzzleId =
        m.weaponLevel >= 5
          ? V8_SPREAD_MUZZLE_T3_IDS[f3]!
          : m.weaponLevel >= 3
            ? V8_SPREAD_MUZZLE_T2_IDS[f3]!
            : V8_SPREAD_MUZZLE_T1_IDS[f3]!;
    } else if (m.kind === 'beam' || m.kind === 'seeker') {
      muzzleId = v8BeamSeekerMuzzleId(m.kind, m.weaponLevel, vfx.vfxTick ?? m.ticks);
    } else {
      muzzleId = x2V8MuzzleSpriteId(m.kind, m.weaponLevel, vfx.vfxTick ?? m.ticks)!;
    }
    const muzzleRig = (v8PlaneDrawn ? v8PlaneDrawn(p.weaponId, m.pilot) : true) ? v8PlaneRig(p.weaponId) : undefined;
    const bank: BankIdx = vfx.living ? vfx.living.pilotBankIndex(m.pilot) : 0;
    const propNoseDx = muzzleRig && 'noseX' in muzzleRig ? muzzleRig.noseX[bank] : 0;
    const noseDyBase = muzzleRig ? muzzleRig.muzzleDy : muzzleNoseDyPx(p.weaponId);
    const noseDy =
      muzzleRig && m.kind === 'flamer'
        ? noseDyBase + 11 // bottom sits at shipY - 24 (>= 8 px above the -16 px nose in every bank frame)
        : muzzleRig && m.kind === 'flame'
          ? noseDyBase + 2
          : muzzleRig && m.kind === 'seeker' ? WASP_MUZZLE_DY : noseDyBase;
    const mScale = m.kind === 'spread' || m.kind === 'flame' || m.kind === 'flamer' || m.kind === 'chakram' ? 1 : pipSwell;
    writeSample(
      out,
      n,
      muzzleId,
      m.pilot,
      shipX + propNoseDx,
      shipY - noseDy,
      mScale,
      mScale,
      -Infinity,
    );
    n++;
    if (m.kind === 'flamer' && m.weaponLevel >= 4) {
      const bulbId: SpriteId = V8_FLAMER_BULB_IDS[((vfx.vfxTick ?? m.ticks) >> 1) % 3]!;
      const bxOff = muzzleRig ? 12 : 9;
      const byOff = muzzleRig ? 27 : 4; // 6 px sprite centered at -27 -> bottom at -24 (>= 8 px above nose)
      writeSample(out, n, bulbId, m.pilot, shipX - bxOff, shipY - byOff, 1, 1, -Infinity, null, 0, 0.68);
      n++;
      writeSample(out, n, bulbId, m.pilot, shipX + bxOff, shipY - byOff, 1, 1, -Infinity, null, 0, 0.68);
      n++;
    }
  }
  if (cursor) cursor.count = n;
  else out.length = n;
  return out;
}

/**
 * Pure geometry for v0.8 player shield wingtip arcs, sized strictly from the player sprite's actual
 * logical bounds (never hard-coded to a 16 px hull).
 */
export interface PlayerRingGeometry {
  readonly shieldRadius: number;
  readonly shieldOuterRadius: number;
  /** Half-angle (radians) of each left/right wingtip shield arc. */
  readonly shieldArcHalfAngle: number;
  readonly shieldOuterArcHalfAngle: number;
}

export function computePlayerRingGeometry(logicalW: number, _logicalH = logicalW): PlayerRingGeometry {
  const halfW = Math.max(8, logicalW * 0.5);
  const shieldRadius = Math.ceil(halfW) + 4;
  return {
    shieldRadius,
    shieldOuterRadius: shieldRadius + 3,
    shieldArcHalfAngle: 0.42,
    shieldOuterArcHalfAngle: 0.28,
  };
}

/**
 * Append oriented `fx_arc_bolt` samples (`<= 6` active/pilot, `4t` TTL) into the SAME
 * `L4_PlayerFire` RenderTexture and coverage measurer as primary shots & muzzle flares.
 */
export function appendArcBoltSamples(
  vfx: Readonly<Pick<VfxSystem, 'arcBolts'>>,
  out: PlayerShotRenderSample[],
  _v8Art = true,
  start = out.length,
): PlayerShotRenderSample[] {
  let n = start;
  const arcRefId: SpriteId = v8BeamArcId(0, false);
  const logicalH = coreSpriteSize(arcRefId).height / coreSpritePixelScale(arcRefId);
  for (const b of vfx.arcBolts) {
    if (!b.active) continue;
    const dx = b.toX - b.fromX;
    const dy = b.toY - b.fromY;
    const len = Math.max(8, Math.hypot(dx, dy));
    const mx = (b.fromX + b.toX) * 0.5;
    const my = (b.fromY + b.toY) * 0.5;
    const rot = Math.atan2(dy, dx) - Math.PI / 2;
    const scaleY = len / Math.max(1, logicalH);
    writeSample(out, n, v8BeamArcId(b.ageTicks, b.flip), b.pilot, mx, my, 1, scaleY, -Infinity, null, rot);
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
      const sampleAlpha = shot.alpha ?? 1; // p1
      if (sampleAlpha < 0.3) continue; // p1: exclude faint light-heat shimmer beyond ±80 px / wispy tail tip; 0.70 side streams still count 100%
      const logicalW = sprite.width / ps;
      const logicalH = sprite.height / ps;
      let width = Math.max(1, Math.round(logicalW * shot.scaleX)) * scaleMul;
      let height = Math.max(1, Math.round(logicalH * shot.scaleY)) * scaleMul;
      const cx = shot.x * scaleMul;
      let cy = shot.y * scaleMul;
      const cos = Math.cos(rot);
      const sin = Math.sin(rot);
      const absCos = Math.abs(cos);
      const absSin = Math.abs(sin);
      let hw = width * 0.5;
      let hh = height * 0.5;
      let boundY = absSin * hw + absCos * hh;
      let minTopPx = -Infinity;
      if (Number.isFinite(shot.minTop)) {
        minTopPx = shot.minTop * scaleMul;
        if (cy - boundY < minTopPx) {
          const bottom = cy + boundY;
          const availH = bottom - minTopPx;
          if (availH <= 0) continue;
          const k = Math.min(1, availH / Math.max(1e-6, boundY * 2));
          width = Math.max(1, width * k);
          height = Math.max(1, height * k);
          hw = width * 0.5;
          hh = height * 0.5;
          boundY = absSin * hw + absCos * hh;
          cy = Math.ceil(minTopPx + boundY);
        }
      }
      const boundX = absCos * hw + absSin * hh;
      const x0 = Math.max(0, Math.floor(cx - boundX));
      const y0 = Math.max(0, Number.isFinite(minTopPx) ? Math.ceil(minTopPx) : 0, Math.floor(cy - boundY));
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
          if ((sprite.rgba[(v * sprite.width + u) * 4 + 3] ?? 0) < PLAYER_FIRE_CORE_MIN_ALPHA) continue;
          const di = dstRow + x;
          if (mask[di] === 0) {
            mask[di] = 1;
            covered++;
          }
        }
      }
      continue;
    }
    const sampleAlpha = shot.alpha ?? 1; // p1
    if (sampleAlpha < 0.3) continue; // p1: exclude faint light-heat shimmer; 0.70 side streams still count 100%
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
        if ((sprite.rgba[(srcRow + u) * 4 + 3] ?? 0) < PLAYER_FIRE_CORE_MIN_ALPHA) continue;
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
  /** Render scale (1 or 2 for explosions; tier-scaled `0.68 + 0.08 * tier` for L5 impact coronas). */
  scale: number;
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
 * `power_step` (gold, P sub-step / surplus), `power_level` (weapon-tinted shockwave),
 * `power_max` (staggered MAX POWER rings), `power_aura` (90-tick pulsing gold ring that
 * follows its pilot), and `aoe_pulse` (crisp 8-tick non-boss blast ring) are all drawn on
 * shaken `L5`, strictly under `L6` enemy bullets.
 */
export type RingKind =
  | 'shatter'
  | 'bomb'
  | 'emp'
  | 'power_step'
  | 'power_level'
  | 'power_max'
  | 'power_aura'
  | 'boss_shockwave'
  | 'aoe_pulse';

export interface RingFx {
  active: boolean;
  kind: RingKind;
  x: number;
  y: number;
  ageTicks: number;
  maxTicks: number;
  /** Optional starting radius (px) for expanding shockwaves (`0` = expand from 0). */
  startRadius: number;
  maxRadius: number;
  /** Stagger before the ring starts expanding (not drawn while > 0). */
  delayTicks: number;
  color: number;
  /** Pilot the ring follows (`power_aura` / `power_step`), `-1` = world-fixed. */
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
  /** Visual scale (`1` normal, `1.25` OVERCHARGE, `1.5` LV n!, `2` MAX POWER!). */
  scale: number;
}

export interface MuzzleFx {
  active: boolean;
  pilot: 0 | 1;
  kind: MuzzleKind;
  ticks: number;
  weaponLevel: number;
  pProgress: number;
}

/** Pooled L5 Macross vapor contrail pip for Volt-Seeker missiles (zero L4 coverage cost, zero GC). */
export interface SeekerTrailFx {
  active: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  ageTicks: number;
  maxTicks: number;
  color: number;
}

export interface DecalFx {
  active: boolean;
  spriteId: SpriteId;
  x: number;
  y: number;
  scrollAtSpawnPx: number;
  ageTicks: number;
  maxTicks: number;
  /** Remaining burning-fire duration on fresh v0.8 craters/slicks (`0` = no active fire). */
  burnTicks: number;
  /** True for persistent water-kill oil slicks + floating debris (no ground crater fire smoke). */
  isWater: boolean;
}

/** 10-tick sprite-based ground/heavy-kill shockwave ring (`v8_fx_shockwave_0..4`, 2 ticks/frame). */
export interface ShockwaveFx {
  active: boolean;
  x: number;
  y: number;
  ageTicks: number;
  maxTicks: number;
  groundAnchored: boolean;
  scrollAtSpawnPx: number;
}

/** 1–2 tick white death-silhouette flash rendered before medium/large explosions. */
export interface DeathFlashFx {
  active: boolean;
  enemyId: string;
  x: number;
  y: number;
  rotation: number;
  groundAnchored: boolean;
  scrollAtSpawnPx: number;
  ageTicks: number;
  maxTicks: number;
}

export interface V8KillChainBlast {
  readonly stage: ExplosionStage;
  readonly dx: number;
  readonly dy: number;
  readonly delay: number;
}

export interface V8KillProfile {
  readonly mainStage: ExplosionStage;
  readonly deathFlashTicks: number;
  readonly chainBlasts: readonly V8KillChainBlast[];
  readonly extraTrauma: number;
  readonly debrisCount: number;
  readonly shockwave: boolean;
  readonly structureEruption: boolean;
}

const V8_KILL_PROFILES: Readonly<Partial<Record<string, V8KillProfile>>> = {
  // Medium ground/sea units (30–46 px bounds): 2-tick white death flash + medium 44 px blast + secondary puff
  enemy_light_tank: {
    mainStage: 'medium',
    deathFlashTicks: 2,
    chainBlasts: [{ stage: 'small', dx: 6, dy: -4, delay: 5 }],
    extraTrauma: 0.04,
    debrisCount: 3,
    shockwave: false,
    structureEruption: false,
  },
  enemy_heavy_tank: {
    mainStage: 'medium',
    deathFlashTicks: 2,
    chainBlasts: [
      { stage: 'medium', dx: -8, dy: 6, delay: 5 },
      { stage: 'small', dx: 9, dy: -8, delay: 9 },
    ],
    extraTrauma: 0.12,
    debrisCount: 5,
    shockwave: true,
    structureEruption: false,
  },
  enemy_aa_turret: {
    mainStage: 'medium',
    deathFlashTicks: 2,
    chainBlasts: [{ stage: 'small', dx: -6, dy: 5, delay: 5 }],
    extraTrauma: 0.05,
    debrisCount: 4,
    shockwave: false,
    structureEruption: false,
  },
  enemy_rocket_battery: {
    mainStage: 'medium',
    deathFlashTicks: 2,
    chainBlasts: [
      { stage: 'small', dx: -7, dy: -5, delay: 4 },
      { stage: 'small', dx: 7, dy: 6, delay: 8 },
    ],
    extraTrauma: 0.08,
    debrisCount: 4,
    shockwave: false,
    structureEruption: false,
  },
  enemy_desert_convoy: {
    mainStage: 'medium',
    deathFlashTicks: 2,
    chainBlasts: [{ stage: 'small', dx: 0, dy: -10, delay: 5 }],
    extraTrauma: 0.05,
    debrisCount: 4,
    shockwave: false,
    structureEruption: false,
  },
  enemy_gunboat: {
    mainStage: 'medium',
    deathFlashTicks: 2,
    chainBlasts: [
      { stage: 'small', dx: -5, dy: -10, delay: 5 },
      { stage: 'small', dx: 5, dy: 10, delay: 9 },
    ],
    extraTrauma: 0.08,
    debrisCount: 4,
    shockwave: false,
    structureEruption: false,
  },
  // Destructible structures: dramatic multi-stage eruptions + shockwave + fiery debris!
  enemy_fuel_depot: {
    mainStage: 'large',
    deathFlashTicks: 2,
    chainBlasts: [
      { stage: 'medium', dx: -11, dy: -8, delay: 4 },
      { stage: 'medium', dx: 11, dy: 9, delay: 8 },
      { stage: 'small', dx: 8, dy: -10, delay: 12 },
    ],
    extraTrauma: 0.16,
    debrisCount: 7,
    shockwave: true,
    structureEruption: true,
  },
  enemy_desert_shutter_bunker: {
    mainStage: 'large',
    deathFlashTicks: 2,
    chainBlasts: [
      { stage: 'medium', dx: -9, dy: 7, delay: 5 },
      { stage: 'medium', dx: 10, dy: -6, delay: 10 },
    ],
    extraTrauma: 0.14,
    debrisCount: 6,
    shockwave: true,
    structureEruption: true,
  },
  enemy_destructible_hangar: {
    mainStage: 'large',
    deathFlashTicks: 2,
    chainBlasts: [
      { stage: 'medium', dx: -16, dy: -6, delay: 4 },
      { stage: 'medium', dx: 16, dy: 6, delay: 8 },
      { stage: 'small', dx: 0, dy: -12, delay: 12 },
    ],
    extraTrauma: 0.18,
    debrisCount: 7,
    shockwave: true,
    structureEruption: true,
  },
  // Large air & ground command units (48–66 px bounds): 72 px main + 2–3 staggered chain blasts
  enemy_red_blimp: {
    mainStage: 'large',
    deathFlashTicks: 2,
    chainBlasts: [
      { stage: 'medium', dx: -8, dy: -14, delay: 5 },
      { stage: 'medium', dx: 8, dy: 14, delay: 9 },
    ],
    extraTrauma: 0.10,
    debrisCount: 5,
    shockwave: true,
    structureEruption: false,
  },
  enemy_heavy_gunship: {
    mainStage: 'large',
    deathFlashTicks: 2,
    chainBlasts: [
      { stage: 'medium', dx: -15, dy: 4, delay: 4 },
      { stage: 'medium', dx: 15, dy: -4, delay: 8 },
      { stage: 'small', dx: 0, dy: -14, delay: 12 },
    ],
    extraTrauma: 0.18,
    debrisCount: 6,
    shockwave: true,
    structureEruption: false,
  },
  enemy_heavy_landship: {
    mainStage: 'large',
    deathFlashTicks: 2,
    chainBlasts: [
      { stage: 'medium', dx: -12, dy: -16, delay: 4 },
      { stage: 'medium', dx: 12, dy: 14, delay: 8 },
      { stage: 'medium', dx: 0, dy: -2, delay: 13 },
    ],
    extraTrauma: 0.20,
    debrisCount: 7,
    shockwave: true,
    structureEruption: false,
  },
  // Huge units (96–144 px bounds): 72 px main + 4 staggered blasts walking across the full wingspan/hull!
  enemy_super_bomber: {
    mainStage: 'large',
    deathFlashTicks: 2,
    chainBlasts: [
      { stage: 'large', dx: -26, dy: 4, delay: 4 },
      { stage: 'large', dx: 26, dy: -4, delay: 8 },
      { stage: 'medium', dx: -12, dy: -18, delay: 12 },
      { stage: 'medium', dx: 14, dy: 16, delay: 16 },
    ],
    extraTrauma: 0.24,
    debrisCount: 8,
    shockwave: true,
    structureEruption: false,
  },
  enemy_destroyer: {
    mainStage: 'large',
    deathFlashTicks: 2,
    chainBlasts: [
      { stage: 'medium', dx: -4, dy: -28, delay: 4 },
      { stage: 'medium', dx: 5, dy: 26, delay: 8 },
      { stage: 'medium', dx: -6, dy: 8, delay: 12 },
      { stage: 'small', dx: 6, dy: -14, delay: 15 },
    ],
    extraTrauma: 0.20,
    debrisCount: 7,
    shockwave: true,
    structureEruption: false,
  },
  enemy_retrofit_zeppelin: {
    mainStage: 'large',
    deathFlashTicks: 2,
    chainBlasts: [
      { stage: 'large', dx: 0, dy: -28, delay: 4 },
      { stage: 'large', dx: 0, dy: 28, delay: 8 },
      { stage: 'medium', dx: -14, dy: 0, delay: 12 },
      { stage: 'medium', dx: 14, dy: 4, delay: 16 },
    ],
    extraTrauma: 0.22,
    debrisCount: 8,
    shockwave: true,
    structureEruption: false,
  },
  enemy_heavy_cruiser: {
    mainStage: 'large',
    deathFlashTicks: 2,
    chainBlasts: [
      { stage: 'large', dx: 0, dy: -42, delay: 4 },
      { stage: 'large', dx: 0, dy: 40, delay: 8 },
      { stage: 'medium', dx: -12, dy: -14, delay: 12 },
      { stage: 'medium', dx: 12, dy: 16, delay: 16 },
    ],
    extraTrauma: 0.26,
    debrisCount: 8,
    shockwave: true,
    structureEruption: false,
  },
};

/** Resolve v0.8 bounds-matched kill profile for an enemy id (pure helper; falls back cleanly by event size). */
export function resolveV8KillProfile(enemyId: string | undefined, fallbackStage: ExplosionStage): V8KillProfile {
  if (enemyId !== undefined) {
    const p = V8_KILL_PROFILES[enemyId];
    if (p) return p;
  }
  if (fallbackStage === 'large') {
    return {
      mainStage: 'large',
      deathFlashTicks: 2,
      chainBlasts: [
        { stage: 'medium', dx: -12, dy: -8, delay: 5 },
        { stage: 'medium', dx: 12, dy: 8, delay: 9 },
      ],
      extraTrauma: 0.14,
      debrisCount: 5,
      shockwave: true,
      structureEruption: false,
    };
  }
  if (fallbackStage === 'medium') {
    return {
      mainStage: 'medium',
      deathFlashTicks: 2,
      chainBlasts: [{ stage: 'small', dx: 6, dy: -5, delay: 5 }],
      extraTrauma: 0.05,
      debrisCount: 3,
      shockwave: false,
      structureEruption: false,
    };
  }
  return {
    mainStage: 'small',
    deathFlashTicks: 0,
    chainBlasts: [],
    extraTrauma: 0,
    debrisCount: 0,
    shockwave: false,
    structureEruption: false,
  };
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

// v0.2/v0.5 power escalation payoff (all cosmetic, all `vfxRng`).
/** Callouts rise from 28 px above the pilot. */
export const POWER_CALLOUT_DY = 28;
export const POWER_STEP_RING_R = 14;
export const POWER_STEP_RING_TICKS = 10;
export const POWER_STEP_CALLOUT_TICKS = 36;
export const POWER_STEP_SPARKS = 8;
export const POWER_SURPLUS_SPARKS = 10;
export const LEVEL_UP_RING_START_R = 10;
export const LEVEL_UP_RING_R = 44;
export const LEVEL_UP_RING_STEP_R = 6;
export const LEVEL_UP_RING_TICKS = 24;
export const LEVEL_UP_SPARKS = 14;
export const LEVEL_UP_CALLOUT_TICKS = 48;
export const LEVEL_UP_TRAUMA = 0.12;
export const MAX_POWER_RING_R = 64;
export const MAX_POWER_RING_TICKS = 26;
export const MAX_POWER_SPARKS = 28;
export const MAX_POWER_CALLOUT_TICKS = 54;
export const MAX_POWER_TRAUMA = 0.2;
/** Pulsing MAX aura: r = 18 px, clear of the r = 13/15 shield halo. */
export const MAX_AURA_RING_R = 18;
export const MAX_AURA_TICKS = 90;
export const LEVEL_DOWN_CALLOUT_TICKS = 36;
export const LEVEL_DOWN_SPARKS = 3;
/** Ship white-silhouette flash on level up (peak 0.9, 0.4 under reduced flash). */
export const LEVEL_FLASH_TICKS = 6;
/** Crisp L5 shock-ring duration for non-boss `aoe_pulse` detonations. */
export const AOE_PULSE_RING_TICKS = 8;
/** Hit sparks per weapon tier (Lv 1..6), capped at one burst per enemy per tick. */
export const HIT_SPARKS_BY_TIER: readonly [number, number, number, number, number, number] = [1, 2, 2, 3, 4, 5];
/** v0.8 directional streak sparks per hit (3–6 per hit across Lv 1..6). */
export const V8_HIT_SPARKS_BY_TIER: readonly [number, number, number, number, number, number] = [3, 4, 4, 5, 5, 6];
/** Duration of v0.8 heavy-kill ground shockwave sprite (5 frames × 2 ticks = 10 ticks). */
export const V8_SHOCKWAVE_TICKS = 10;
/** Default v0.8 burning duration (ticks) on fresh ground craters & wrecks (3–4.5 s @ 60 Hz). */
export const V8_WRECK_BURN_TICKS = 270;

/**
 * Pick one of the 4 opaque v0.8 crater sizes (`12, 20, 28, 40` px) by explosion stage & husk presence; an odd
 * `variant` selects that size's W3C `_b` PixelLab variant.
 */
export function resolveV8CraterId(stage: ExplosionStage, hasHusk: boolean, roll = 0.5, variant = 0): SpriteId {
  const size = stage === 'large' ? 3 : stage === 'medium' ? (hasHusk || roll >= 0.45 ? 2 : 1) : hasHusk || roll >= 0.5 ? 1 : 0;
  return V8_CRATER_IDS[(variant & 1) === 1 ? size + 4 : size]!; // 12 / 20 / 28 / 40 px
}

/** True for the 28 / 40 px craters (either variant) that puff larger smoke. */
export function isV8LargeCraterId(id: SpriteId): boolean {
  return id === 'v8_crater_40' || id === 'v8_crater_28' || id === 'v8_crater_40_b' || id === 'v8_crater_28_b';
}

/** Pick persistent v0.8 water aftermath oil slick + floating debris size by explosion stage. */
export function resolveV8WaterSlickId(stage: ExplosionStage): SpriteId {
  if (stage === 'large') return V8_WATER_SLICK_IDS[2]; // 40 px
  if (stage === 'medium') return V8_WATER_SLICK_IDS[1]; // 28 px
  return V8_WATER_SLICK_IDS[0]; // 20 px
}

/**
 * Pure damage-state classifier from sim HP snapshot:
 *  - `0`: healthy (`>= 50%` HP or full/dead)
 *  - `1`: damaged (`< 50%` HP -> smoke trail)
 *  - `2`: critical (`< 25%` HP -> dense smoke + small flames)
 */
export function enemyDamageTier(hpSub: number, maxHpSub: number): 0 | 1 | 2 {
  if (maxHpSub <= 0 || hpSub <= 0 || hpSub >= maxHpSub) return 0;
  const ratio = hpSub / maxHpSub;
  if (ratio < 0.25) return 2;
  if (ratio < 0.5) return 1;
  return 0;
}

/** Resolve one of 4 tumbling frames across the 4 v0.8 debris shard types (`plate`, `girder`, `shard`, `cap`). */
export function v8DebrisSpriteId(kind: DebrisKind, ageTicks: number, slotSeed = 0): SpriteId {
  const f = (((ageTicks >> 2) + slotSeed) & 3) as 0 | 1 | 2 | 3;
  switch (kind) {
    case 'girder':
      return V8_DEBRIS_GIRDER_IDS[f];
    case 'hull_shard':
      return V8_DEBRIS_SHARD_IDS[f];
    case 'turret_cap':
      return V8_DEBRIS_CAP_IDS[f];
    case 'armor_plate':
    default:
      return V8_DEBRIS_PLATE_IDS[f];
  }
}

/**
 * Compute burning-fire anchor offsets inside ANY wreck sprite's logical dimensions
 * (works automatically for legacy husks AND every unit-pack wreck sprite).
 */
export function v8WreckFireOffsets(logicalW: number, logicalH: number): readonly (readonly [number, number])[] {
  const span = Math.max(logicalW, logicalH);
  if (span >= 30) {
    const ox = Math.max(4, Math.round(logicalW * 0.18));
    const oy = Math.max(2, Math.round(logicalH * 0.14));
    return [
      [-ox, -oy],
      [ox, oy],
    ];
  }
  return [[0, -Math.max(1, Math.round(logicalH * 0.08))]];
}
/** Kill burst spark multiplier per weapon tier (Lv 1..6); `reducedFlash` clamps `<= 1.15`. */
export const KILL_SPARK_SCALE_BY_TIER: readonly [number, number, number, number, number, number] = [
  1.0, 1.1, 1.25, 1.45, 1.65, 1.85,
];
/** Shark Plasma Torch plumes at the range wall shed a spark roughly every 4 ticks. */
export const FLAME_EMBER_PERIOD = 4;
/** Throttle interval (ticks) per enemy uid for boiling Fire Shark Flamer boss-hull burn caps. */
export const FLAMER_BURN_CORONA_THROTTLE_TICKS = 4;

const MAX_EXPLOSIONS = 96;
const MAX_CORONAS = 64;
const MAX_SPARKS = 384;
const MAX_RINGS = 24;
const MAX_CALLOUTS = 16;
const MAX_DECALS = 48;
/** x2: one Torch range-wall scorch per pilot every 30 ticks, each lasting 240 ticks (<= 8 of the 48 decal slots per pilot). */
const X2_TORCH_SCORCH_PERIOD_TICKS = 30;
const X2_TORCH_SCORCH_TICKS = 240; // end x2
const MAX_SHOCKWAVES = 16;
const MAX_DEATH_FLASHES = 16;
const MAX_DEBRIS = 64;
const MAX_SMOKE_PUFFS = 64;
const MAX_WATER_FX = 32;
const MAX_CASINGS = 96;
const MAX_STEAM_ARCS = 32;
const MAX_ENEMY_MUZZLES = 32;
const MAX_NAPALM_PLUMES = 24;
const MAX_SEEKER_TRAILS = 256;

/** Resolve explosion frame sheet, scale, and cadence for v0.8 native 1× sheets (`24/44/72`, never 2×-upscaled). */
export function resolveExplosionSpec(
  stage: ExplosionStage,
  _v8Art = true,
): { readonly frames: readonly SpriteId[]; readonly scale: number; readonly ticksPerFrame: number } {
  if (stage === 'small') return { frames: V8_EXP_SM_IDS, scale: 1, ticksPerFrame: 2 };
  if (stage === 'medium') return { frames: V8_EXP_MD_IDS, scale: 1, ticksPerFrame: 2.4 };
  return { frames: V8_EXP_LG_IDS, scale: 1, ticksPerFrame: 3 };
}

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
  /** Dedicated zero-GC pool for L5 weapon impact/burn coronas (isolated from `explosions` & dynamic explosion lights). */
  readonly coronas: ExplosionFx[];
  readonly sparks: SparkFx[];
  readonly rings: RingFx[];
  readonly callouts: CalloutFx[];
  readonly decals: DecalFx[];
  readonly shockwaves: ShockwaveFx[];
  readonly deathFlashes: DeathFlashFx[];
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
  /** L5 curved Macross vapor contrail pips for Volt-Seeker missiles (zero L4 coverage cost, zero GC). */
  readonly seekerTrails: SeekerTrailFx[];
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
  /** Remaining ticks of each pilot's 45-tick L7 hitbox calibration pulse (`status → 'Alive'` edge / `sector_start`). */
  private readonly hitboxPulse: [number, number] = [0, 0];
  /** Pilot status observed on the previous tick (`null` = inactive / not yet observed). */
  private readonly prevPilotStatus: [PilotStatus | null, PilotStatus | null] = [null, null];
  /** Sim tick of the event batch being ingested (per-tick caps reset when it changes). */
  private eventTick = -1;
  /** Last observed sim tick for automatic full VFX reset on tick rewind. */
  private lastObservedTick = -1;
  /** Current cosmetic RNG seed (used when auto-resetting on tick rewind). */
  private runSeed: number;
  /** Enemy uids that already produced a hit burst this tick. */
  private readonly hitBurstUids = new Set<number>();
  /** Per-enemy-uid throttle map (`uid -> last sim tick`) for boiling `fx_flamer_burn_0..2` caps (~4t). */
  private readonly flamerBurnLastTick = new Map<number, number>();
  /** Highest weapon tier that landed a hit this tick (kill bursts inherit it). */
  private tickHitTier = 0;
  /** Last observed terrain scroll (logical px) for offscreen decal pruning. */
  private lastScrollPx = 0;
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
      scale: 1,
      delayTicks: 0,
      ageTicks: 0,
      ticksPerFrame: 3,
      frames: V8_EXP_SM_IDS,
      groundAnchored: false,
      scrollAtSpawnPx: 0,
    }));
    this.coronas = makePool(MAX_CORONAS, () => ({
      active: false,
      x: 0,
      y: 0,
      stage: 'small' as ExplosionStage,
      scale: 1,
      delayTicks: 0,
      ageTicks: 0,
      ticksPerFrame: 2,
      frames: V8_BEAM_HIT_FRAMES,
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
      startRadius: 0,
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
      scale: 1,
    }));
    this.muzzles = [
      { active: false, pilot: 0, kind: 'spread', ticks: 0, weaponLevel: 1, pProgress: 0 },
      { active: false, pilot: 1, kind: 'spread', ticks: 0, weaponLevel: 1, pProgress: 0 },
    ];
    this.decals = makePool(MAX_DECALS, () => ({
      active: false,
      spriteId: V8_CRATER_IDS[0],
      x: 0,
      y: 0,
      scrollAtSpawnPx: 0,
      ageTicks: 0,
      maxTicks: 1,
      burnTicks: 0,
      isWater: false,
    }));
    this.shockwaves = makePool(MAX_SHOCKWAVES, () => ({
      active: false,
      x: 0,
      y: 0,
      ageTicks: 0,
      maxTicks: V8_SHOCKWAVE_TICKS,
      groundAnchored: false,
      scrollAtSpawnPx: 0,
    }));
    this.deathFlashes = makePool(MAX_DEATH_FLASHES, () => ({
      active: false,
      enemyId: '',
      x: 0,
      y: 0,
      rotation: 0,
      groundAnchored: false,
      scrollAtSpawnPx: 0,
      ageTicks: 0,
      maxTicks: 2,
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
    this.seekerTrails = makePool(MAX_SEEKER_TRAILS, () => ({
      active: false,
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      radius: 1.5,
      ageTicks: 0,
      maxTicks: 9,
      color: RUNTIME_COLORS.seekerVapor.color,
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
      this.coronas,
      this.sparks,
      this.rings,
      this.callouts,
      this.decals,
      this.shockwaves,
      this.deathFlashes,
      this.muzzles,
      this.debris,
      this.smokePuffs,
      this.waterFx,
      this.casings,
      this.steamArcs,
      this.enemyMuzzles,
      this.arcBolts,
      this.napalmPlumes,
      this.seekerTrails,
    ] as { active: boolean }[][]) {
      for (const s of p) s.active = false;
    }
    this.pilotFlash[0] = 0;
    this.pilotFlash[1] = 0;
    this.hitboxPulse[0] = 0;
    this.hitboxPulse[1] = 0;
    this.prevPilotStatus[0] = null;
    this.prevPilotStatus[1] = null;
    this.eventTick = -1;
    this.lastObservedTick = -1;
    this.hitBurstUids.clear();
    this.flamerBurnLastTick.clear();
    this.x2ScorchTick.fill(-9999);
    this.tickHitTier = 0;
    this.vfxTick = 0;
    this.lastScrollPx = 0;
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
      this.coronas,
      this.decals,
      this.shockwaves,
      this.deathFlashes,
      this.debris,
      this.smokePuffs,
      this.waterFx,
      this.casings,
      this.steamArcs,
      this.enemyMuzzles,
      this.arcBolts,
      this.napalmPlumes,
      this.seekerTrails,
    ] as { active: boolean }[][]) {
      for (const s of p) s.active = false;
    }
    this.flamerBurnLastTick.clear();
    this.x2ScorchTick.fill(-9999);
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

  /**
   * L7 hitbox calibration pulse strength `[0, 1]` (1 on the trigger tick, linearly fading over
   * `HITBOX_CALIBRATION_PULSE_TICKS`). Triggered strictly on a pilot's `status → 'Alive'` edge (respawn /
   * launch, excluding a deathbomb save) or `sector_start` — never by `iFrames`, so bombs never misfire it.
   */
  hitboxCalibrationPulse(pilot: 0 | 1): number {
    const t = this.hitboxPulse[pilot];
    return t > 0 ? t / HITBOX_CALIBRATION_PULSE_TICKS : 0;
  }

  /** Start (or restart) a pilot's 45-tick hitbox calibration pulse. */
  triggerHitboxCalibration(pilot: 0 | 1): void {
    this.hitboxPulse[pilot] = HITBOX_CALIBRATION_PULSE_TICKS;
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
    const spec = resolveExplosionSpec(stage);
    const groundAnchored = groundScrollPx !== null;
    const scrollAtSpawnPx = groundScrollPx ?? 0;
    const e = claimSlot(this.explosions);
    e.active = true;
    e.x = x;
    e.y = y;
    e.stage = stage;
    e.delayTicks = delayTicks;
    e.ageTicks = 0;
    e.frames = spec.frames;
    e.scale = spec.scale;
    e.ticksPerFrame = spec.ticksPerFrame;
    e.groundAnchored = groundAnchored;
    e.scrollAtSpawnPx = scrollAtSpawnPx;
    this.spawnSparks(x, y, Math.round(SPARK_COUNT[stage] * sparkScale), stage === 'large' ? 2.6 : 1.8, stage === 'large' ? 26 : 18, false);
    if (stage === 'large') {
      const satSpec = resolveExplosionSpec('small');
      const spreadX = 20;
      const spreadY = 16;
      for (let i = 0; i < 3; i++) {
        const sat = claimSlot(this.explosions);
        sat.active = true;
        sat.x = x + Math.round(this.srand() * spreadX);
        sat.y = y + Math.round(this.srand() * spreadY);
        sat.stage = 'small';
        sat.delayTicks = delayTicks + 4 + i * 4;
        sat.ageTicks = 0;
        sat.frames = satSpec.frames;
        sat.scale = satSpec.scale;
        sat.ticksPerFrame = satSpec.ticksPerFrame;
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

  /** Crisp brass-white flak airburst sparks & mini shock puff at the 115–180 px hard flak wall. */
  spawnFlakAirburst(x: number, y: number): void {
    this.spawnSparks(x, y, 3, 1.8, 8, false, RUNTIME_COLORS.sparkTorch.color, RUNTIME_COLORS.sparkTorchCrest.color);
    this.spawnPowerRing('power_step', x, y, 7, 6, RUNTIME_COLORS.torchRing.color, 0, -1, 2);
  }

  /** One rising ember at the range wall (`brass = true` for Iron Bastion brass-tungsten sparks; default warm fire). */
  spawnEmber(x: number, y: number, brass = false): void {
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
    s.color = brass
      ? roll < 0.4
        ? RUNTIME_COLORS.torchEmberHot.color
        : RUNTIME_COLORS.torchEmber.color
      : roll < 0.4
        ? RUNTIME_COLORS.flameEmberHot.color
        : RUNTIME_COLORS.flameEmber.color;
    s.size = 1;
  }

  /** Short sprite-frame effect (weapon impact/burn coronas) on L5, isolated in `this.coronas` (no explosion lights / sparks / shake). */
  spawnFrames(frames: readonly SpriteId[], x: number, y: number, ticksPerFrame: number, scale = 1): void {
    const e = claimSlot(this.coronas);
    e.active = true;
    e.x = Math.round(x);
    e.y = Math.round(y);
    e.stage = 'small';
    e.delayTicks = 0;
    e.ageTicks = 0;
    e.frames = frames;
    e.scale = scale;
    e.ticksPerFrame = ticksPerFrame;
    e.groundAnchored = false;
    e.scrollAtSpawnPx = 0;
  }

  /** Power escalation ring (`power_*` kinds); `pilot` makes it follow that ship. */
  spawnPowerRing(
    kind: Exclude<RingKind, 'shatter' | 'bomb' | 'emp' | 'boss_shockwave' | 'aoe_pulse'>,
    x: number,
    y: number,
    radius: number,
    ticks: number,
    color: number,
    delayTicks = 0,
    pilot: -1 | 0 | 1 = -1,
    startRadius = 0,
  ): void {
    const r = claimSlot(this.rings);
    r.active = true;
    r.kind = kind;
    r.x = x;
    r.y = y;
    r.ageTicks = 0;
    r.maxTicks = ticks;
    r.startRadius = startRadius;
    r.maxRadius = radius;
    r.delayTicks = delayTicks;
    r.color = color;
    r.pilot = pilot;
  }

  /** Crisp 8-tick L5 shock-ring for non-boss `aoe_pulse` detonations. */
  spawnAoePulseRing(x: number, y: number, radiusPx: number, color: number): void {
    const r = claimSlot(this.rings);
    r.active = true;
    r.kind = 'aoe_pulse';
    r.x = x;
    r.y = y;
    r.ageTicks = 0;
    r.maxTicks = AOE_PULSE_RING_TICKS;
    r.startRadius = 4;
    r.maxRadius = Math.max(10, radiusPx);
    r.delayTicks = 0;
    r.color = color;
    r.pilot = -1;
  }

  /** Pooled L5 vapor contrail pip for Volt-Seeker missiles (zero L4 coverage cost, zero GC). */
  spawnSeekerTrail(x: number, y: number, vx: number, vy: number, radius: number, color: number, maxTicks = 9): void {
    const p = claimSlot(this.seekerTrails);
    p.active = true;
    p.x = x;
    p.y = y;
    p.vx = vx;
    p.vy = vy;
    p.radius = radius;
    p.ageTicks = 0;
    p.maxTicks = maxTicks;
    p.color = color;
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
    r.startRadius = 0;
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

  spawnEnemyMuzzle(x: number, y: number, dirX: number, dirY: number, maxTicks = ENEMY_MUZZLE_MAX_TICKS, large = false): void {
    const m = claimSlot(this.enemyMuzzles);
    m.active = true;
    m.x = x;
    m.y = y;
    m.dirX = dirX;
    m.dirY = dirY;
    m.ageTicks = 0;
    m.maxTicks = Math.min(4, Math.max(1, maxTicks));
    m.large = large;
  }

  /** Spawn a 10-tick v0.8 heavy-kill ground/blast shockwave ring sprite. */
  spawnShockwave(x: number, y: number, groundScrollPx: number | null = null): void {
    const sw = claimSlot(this.shockwaves);
    sw.active = true;
    sw.x = Math.round(x);
    sw.y = Math.round(y);
    sw.ageTicks = 0;
    sw.maxTicks = V8_SHOCKWAVE_TICKS;
    sw.groundAnchored = groundScrollPx !== null;
    sw.scrollAtSpawnPx = groundScrollPx ?? 0;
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

  /** Spawn an L5 Score EMP expanding ring (`fx_emp_ring`). */
  spawnEmpRing(x: number, y: number): void {
    const r = claimSlot(this.rings);
    r.active = true;
    r.kind = 'emp';
    r.x = x;
    r.y = y;
    r.ageTicks = 0;
    r.maxTicks = EMP_RING_TICKS;
    r.startRadius = 0;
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

  /** Refresh a pilot's tiered muzzle flare (L4, all 5 weapons; persists `weaponLevel` & `pProgress`). */
  triggerMuzzle(pilot: 0 | 1, weapon: string, weaponLevel = 1, pProgress = 0): void {
    const kind = weaponToMuzzleKind(weapon);
    const m = this.muzzles[pilot];
    m.active = true;
    m.kind = kind;
    m.ticks = MUZZLE_TICKS[kind];
    m.weaponLevel = weaponLevel >= 1 ? weaponLevel : 1;
    m.pProgress = pProgress >= 0 ? pProgress : 0;
  }

  private lastVictoryContrailAge = -1;

  /**
   * Per-tick pilot edge tracking: fires the L7 calibration pulse on the `status → 'Alive'` edge (respawn /
   * launch; a `PendingDeathbomb → Alive` deathbomb save is a bomb and never pulses), and sheds the
   * Afterburner dash trail while `dashTicksRemaining > 0`.
   */
  private observePilotEdges(world: Readonly<WorldState>): void {
    for (let i = 0; i < 2; i++) {
      const pilot = i as 0 | 1;
      const p = world.players[i];
      const status: PilotStatus | null = p && p.active ? p.status : null;
      const prev = this.prevPilotStatus[pilot];
      if (status === 'Alive' && prev !== 'Alive' && prev !== 'PendingDeathbomb') this.triggerHitboxCalibration(pilot);
      this.prevPilotStatus[pilot] = status;
      if (p && status === 'Alive' && p.dashTicksRemaining > 0 && world.hitStopTicks === 0) {
        const px = p.x / FX_SCALE;
        const py = p.y / FX_SCALE;
        const speed = Math.hypot(p.dashVx, p.dashVy);
        const dirX = speed > 1 ? p.dashVx / speed : 0;
        const dirY = speed > 1 ? p.dashVy / speed : -1;
        // Twin hot-cyan streak puffs anchored on the plane's real exhaust (jet nozzles, or the tail socket
        // just aft of a prop plane), trailing the dash vector (L5, zero L4 coverage cost).
        const [n0, n1] = dashTrailNozzles(p.weaponId, this.living.pilotBankIndex(pilot));
        for (let side = 0; side < 2; side++) {
          const [nx, ny] = side === 0 ? n0 : n1;
          this.spawnSeekerTrail(
            px + nx - dirX * 2,
            py + ny - dirY * 2,
            -dirX * 0.35,
            -dirY * 0.35,
            2.4,
            side === 0 ? RUNTIME_COLORS.aegisCobaltHi.color : RUNTIME_COLORS.sparkHot.color,
            12,
          );
        }
      }
    }
  }

  /** Weapon-tinted burst for a v0.7 Overhaul primitive proc (`evolution_proc` kinds emitted by the sim). */
  private spawnOverhaulProc(e: Readonly<SimEvent>, x: number, y: number): void {
    const weapon = OVERHAUL_PROC_WEAPON[e.kind] ?? e.weapon;
    const [hue, hot] = weaponAccentColors(weapon);
    // v0.8 fireball pop for the Plasma Bolt ring burst and the Supernova split.
    if (e.kind === 'plasma_burst' || e.kind === 'supernova_split') this.spawnFrames(V8_EXP_SM_IDS, x, y, 1, 1);
    // v0.8 slag / solar anchors are drawn as sprites; a (re)plant only spits 2 sparks instead of a ring.
    if (e.kind === 'slag_anchor' || e.kind === 'solar_flare') {
      this.spawnSparks(x, y, 2, 1.4, 10, false, hue, hot);
      return;
    }
    switch (e.kind) {
      // N1 FUSE detonations (cluster / MIRV / splitting orbs / plasma plumes / kill shard rings)
      case 'mirv_split':
      case 'supernova_split':
      case 'plasma_burst':
      case 'cinder_burst':
      case 'crown_nova':
      case 'prism_nova':
      case 'swarm_echo':
        this.spawnAoePulseRing(x, y, 14, hue);
        this.spawnSparks(x, y, 6, 2.1, 11, false, hue, hot);
        break;
      // N2 ANCHOR plants (Napalm Slag pools, Solar Flare anchors, Tesla Pylons, Breach Beacons)
      case 'tesla_node':
      case 'tesla_pylon':
      case 'breach_beacon':
        this.spawnPowerRing('power_step', x, y, 18, 12, hue);
        this.spawnSparks(x, y, 5, 1.6, 12, false, hue, hot);
        break;
      // N3 orbiter / interceptor ordnance cuts
      case 'ordnance_cut':
        this.spawnSparks(x, y, 4, 1.8, 9, false, RUNTIME_COLORS.aegisCobaltHi.color, RUNTIME_COLORS.sparkHot.color);
        break;
      case 'prism_refract':
      case 'rail_slug':
      case 'shock_wake':
      case 'harmonic_pulse':
      case 'overhaul_splash':
      case 'pod_cutter':
        this.spawnSparks(x, y, 3, 1.5, 9, false, hue, hot);
        break;
      // Roster v2 VX-5 Volt Wasp (Volt Wing-Pods) procs
      case 'focus_array':
        this.spawnPowerRing('power_step', x, y, 20, 12, hue, 0, e.pilot);
        this.spawnSparks(x, y, 6, 1.9, 11, false, hue, hot);
        break;
      case 'brake_snap':
        this.spawnAoePulseRing(x, y, 22, hue);
        this.spawnSparks(x, y, 7, 2.2, 11, false, hue, hot);
        break;
      case 'volt_overdrive':
        this.spawnPowerRing('power_step', x, y, 18, 12, hue, 0, e.pilot);
        this.spawnSparks(x, y, 5, 1.8, 10, false, hue, hot);
        break;
      // Roster v2 KX-6 Cobalt Glaive (Kinetic Chakram) procs
      case 'glaive_guillotine':
        this.spawnPowerRing('power_step', x, y, 18, 10, hue);
        this.spawnSparks(x, y, 6, 2.1, 11, false, hue, hot);
        break;
      case 'apex_saw':
        this.spawnFrames(V8_CHAKRAM_SAW_IDS, x, y, 2, 1);
        this.spawnSparks(x, y, 4, 1.9, 9, false, hue, hot);
        break;
      case 'chakram_catch':
        this.spawnFrames(V8_CHAKRAM_CATCH_IDS, x, y, 2, 1);
        this.spawnSparks(x, y, 5, 1.7, 9, false, hue, hot);
        break;
      case 'chakram_relay':
        this.spawnFrames(V8_CHAKRAM_CATCH_IDS, x, y, 2, 1);
        this.spawnPowerRing('power_step', x, y, 16, 10, hue);
        this.spawnSparks(x, y, 6, 1.9, 10, false, hue, hot);
        break;
      case 'chakram_miss':
        this.spawnSparks(x, y, 3, 1.2, 8, false, hue, hue);
        break;
      default:
        break;
    }
  }

  /**
   * Per-tick read-only world observation (after `ingestEvents`):
   *  - Shark Plasma Torch plumes at their hard range wall shed cobalt+gold sparks every ~4 ticks.
   *  - Volt-Seeker missiles leave curved Macross vapor contrail pips on L5 (`0` L4 coverage cost).
   */
  observeWorld(world: Readonly<WorldState>, _v8PlaneDrawn?: V8PlaneDrawnCheck): void {
    this.checkTickRewind(world);
    this.lastScrollPx = world.timeline.totalScrollPxFx / FX_SCALE;
    this.observePilotEdges(world);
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
    {
      const scrollPx = this.lastScrollPx;
      // 1. Damaged-enemy smoke trail (<50% HP steady smoke, <25% HP denser dark smoke)
      for (const en of world.pools.enemies) {
        if (!en.active || en.hpSub <= 0) continue;
        const dmgTier = enemyDamageTier(en.hpSub, en.maxHpSub);
        if (dmgTier === 0) continue;
        const period = dmgTier === 2 ? 5 : 9;
        if ((this.vfxTick + en.uid * 3) % period !== 0) continue;
        const ex = en.x / FX_SCALE;
        const ey = en.y / FX_SCALE;
        if (ex < -16 || ex > PLAYFIELD_W + 16 || ey < -16 || ey > PLAYFIELD_H + 16) continue;
        const isGround = en.layer === 'ground';
        this.spawnSmokePuff(
          ex + this.srand() * 3,
          ey + this.srand() * 2,
          this.srand() * 0.16,
          isGround ? -0.35 - this.rand() * 0.2 : 0.25 + this.rand() * 0.2,
          dmgTier === 2 ? 9 : 6,
          dmgTier === 2 ? 0.62 : 0.48,
          dmgTier === 2 ? V03_LIVING.smokeDeep : V03_LIVING.smokeMid,
          dmgTier === 2 ? 26 : 20,
          isGround ? scrollPx : null,
        );
      }
      // 2. Fresh burning craters emit rising pixel-art smoke puffs for a few seconds
      for (const d of this.decals) {
        if (!d.active) continue;
        const sy = VfxSystem.groundAnchoredY(d.y, d.scrollAtSpawnPx, scrollPx);
        if (sy > PLAYFIELD_H + 48) {
          d.active = false;
          continue;
        }
        if (!d.isWater && d.burnTicks > 0 && d.ageTicks < d.burnTicks && sy >= -20) {
          if ((this.vfxTick + d.x * 3 + d.y) % 16 === 0) {
            const isLg = isV8LargeCraterId(d.spriteId);
            this.spawnSmokePuff(
              d.x + this.srand() * (isLg ? 5 : 2),
              d.y - 2,
              0.1 + this.srand() * 0.15,
              -0.32 - this.rand() * 0.2,
              isLg ? 11 : 7,
              0.56,
              this.rand() < 0.5 ? V03_LIVING.smokeDeep : V03_LIVING.smokeMid,
              28,
              d.scrollAtSpawnPx,
            );
          }
        }
      }
    }
    for (const s of world.pools.playerShots) {
      if (!s.active || isCompactDroneShot(s) || isOrbiter(s) || isPlantedAnchor(s)) continue;
      if (s.weaponId === 'wpn_flame' && !s.isShrapnel && s.hardRangeCapFx > 0) {
        const reachFx = s.originY - s.y + s.radiusFx;
        const speedFx = Math.abs(s.vy) + Math.abs(s.vx);
        if (reachFx >= s.hardRangeCapFx - speedFx * 2 && (this.vfxTick + s.uid) % FLAME_EMBER_PERIOD === 0) {
          this.spawnFlakAirburst(s.x / FX_SCALE, (s.originY - s.hardRangeCapFx) / FX_SCALE);
          this.x2TorchWallScorch(s);
        }
      } else if (s.weaponId === 'wpn_chakram') {
        const sx = s.x / FX_SCALE;
        const sy = s.y / FX_SCALE;
        if (s.returnPhase === 1) {
          // High-RPM apex hover grind sparks on L5 (zero L4 coverage cost).
          if ((this.vfxTick + s.uid) % 3 === 0) {
            this.spawnSparks(sx, sy, 2, 1.7, 7, false, RUNTIME_COLORS.sparkChakram.color, RUNTIME_COLORS.sparkChakramHot.color);
          }
          if ((this.vfxTick + s.uid) % 6 === 0) {
            this.spawnFrames(V8_CHAKRAM_SAW_IDS, sx, sy, 1, 1);
          }
        } else if (s.returnPhase === 2) {
          // Bright returning cyan-white trail pips every tick on L5 for crisp, tightly spaced streaks (zero L4 coverage cost).
          const speed = Math.hypot(s.vx, s.vy);
          const dirX = speed > 1 ? s.vx / speed : 0;
          const dirY = speed > 1 ? s.vy / speed : 1;
          this.spawnSeekerTrail(
            sx - dirX * 3,
            sy - dirY * 3,
            -dirX * 0.2,
            -dirY * 0.2,
            1.6,
            RUNTIME_COLORS.sparkChakramHot.color,
            5,
          );
        }
      }
    }
  }

  spawnRing(kind: 'shatter' | 'bomb', x: number, y: number, radiusPx?: number): void {
    const r = claimSlot(this.rings);
    r.active = true;
    r.kind = kind;
    r.x = x;
    r.y = y;
    r.ageTicks = 0;
    r.maxTicks = kind === 'shatter' ? SHATTER_RING_TICKS : BOMB_RING_TICKS;
    r.startRadius = 0;
    r.maxRadius = radiusPx ?? (kind === 'shatter' ? SHATTER_RING_RADIUS_PX : BOMB_RING_RADIUS_PX);
    r.delayTicks = 0;
    r.color = kind === 'shatter' ? RUNTIME_COLORS.shatterRing.color : RUNTIME_COLORS.bombRing.color;
    r.pilot = -1;
  }

  spawnCallout(
    text: string,
    color: number,
    x: number,
    y: number,
    banner = false,
    ticks = 0,
    layer: CalloutLayer = 'L8_InWorldHUD',
    scale = 1,
  ): void {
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
    c.scale = scale;
  }

  /** Crisp outlined L5 power callout, clamped so the whole scaled word stays on the playfield. */
  private spawnPowerCallout(text: string, color: number, x: number, y: number, ticks: number, scale = 1): void {
    const halfW = Math.ceil(((text.length * 6 + 1) * scale) / 2) + 1;
    const cx = Math.min(PLAYFIELD_W - halfW, Math.max(halfW, x));
    const cy = Math.max(Math.ceil(8 * scale), y - POWER_CALLOUT_DY);
    this.spawnCallout(text, color, cx, cy, false, ticks, 'L5_ExplosionsPickups', scale);
  }

  /** Weapon tier of an event: `chain` (sim v0.2 payload) or the pilot's live level. */
  private eventTier(e: Readonly<SimEvent>, world?: Readonly<WorldState>): Tier {
    if (e.chain >= 1) return tierOf(e.chain);
    return tierOf(world?.players[e.pilot]?.weaponLevel ?? 1);
  }

  /** Spawn a 1–2 frame incandescent white death-silhouette flash for a dying medium/large enemy. */
  spawnDeathFlash(
    enemyId: string,
    x: number,
    y: number,
    rotation: number,
    groundScrollPx: number | null,
    maxTicks = 2,
  ): void {
    if (maxTicks <= 0 || !enemyId) return;
    const f = claimSlot(this.deathFlashes);
    f.active = true;
    f.enemyId = enemyId;
    f.x = x;
    f.y = y;
    f.rotation = rotation;
    f.groundAnchored = groundScrollPx !== null;
    f.scrollAtSpawnPx = groundScrollPx ?? 0;
    f.ageTicks = 0;
    f.maxTicks = maxTicks;
  }

  // x2 BEGIN: opaque napalm scorch where a v0.8 Torch gout bursts at its range wall over solid ground
  private readonly x2ScorchTick: [number, number] = [-9999, -9999];
  private x2TorchWallScorch(s: Readonly<PlayerShotSlot>): void {
    const k = s.pilot === 1 ? 1 : 0;
    if (this.vfxTick - this.x2ScorchTick[k]! < X2_TORCH_SCORCH_PERIOD_TICKS) return;
    const x = s.x / FX_SCALE;
    const y = (s.originY - s.hardRangeCapFx) / FX_SCALE + 4;
    if (x < 4 || x > PLAYFIELD_W - 4 || y < 4) return;
    if (isNonSolidSurface(this.living.sampleSurface(x, y, this.lastScrollPx))) return;
    this.x2ScorchTick[k] = this.vfxTick;
    this.spawnDecal(x2V8TorchScorchId(s.uid), x, y, this.lastScrollPx, 0, false, X2_TORCH_SCORCH_TICKS);
  }
  // x2 END

  spawnDecal(
    spriteId: SpriteId,
    x: number,
    y: number,
    scrollPx: number,
    burnTicks = 0,
    isWater = false,
    maxTicks = 900,
  ): void {
    const d = claimSlot(this.decals);
    d.active = true;
    d.spriteId = spriteId;
    d.x = Math.round(x);
    d.y = Math.round(y);
    d.scrollAtSpawnPx = scrollPx;
    d.ageTicks = 0;
    d.maxTicks = maxTicks;
    d.burnTicks = burnTicks;
    d.isWater = isWater;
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
    if (world && e.type === 'boss_armor_broken') e = locateArmorBreak(e, world);
    const x = e.xFx / FX_SCALE;
    const y = e.yFx / FX_SCALE;
    const scrollPx = world ? world.timeline.totalScrollPxFx / FX_SCALE : 0;
    if (e.tick !== this.eventTick) {
      this.eventTick = e.tick;
      if (this.flamerBurnLastTick.size >= 64) {
        for (const [uid, tick] of this.flamerBurnLastTick) {
          if (e.tick - tick >= FLAMER_BURN_CORONA_THROTTLE_TICKS) this.flamerBurnLastTick.delete(uid);
        }
      }
      this.hitBurstUids.clear();
      this.tickHitTier = 0;
    }
    this.banners.ingestEvent(e, world);
    switch (e.type) {
      case 'player_shot_fired': {
        // Phantom Echo volleys leave from the hologram, so the plane's nozzles stay dark.
        if (e.kind === 'echo') break;
        const level = e.value > 0 ? e.value : (world?.players[e.pilot]?.weaponLevel ?? 1);
        const pProgress = world?.players[e.pilot]?.pIconsInTier ?? 0;
        this.triggerMuzzle(e.pilot, e.weapon, level, pProgress);
        break;
      }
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
        const isFlamer = e.weapon.includes('flamer');
        const isBeam = !isFlamer && e.weapon.includes('beam');
        const isFlame = !isFlamer && e.weapon.includes('flame');
        const isSeeker = e.weapon.includes('seeker');
        const isChakram = e.weapon.includes('chakram');
        const isSpread = e.weapon.includes('spread');
        const [color, hot] = isFlamer
          ? [RUNTIME_COLORS.sparkFlamer.color, RUNTIME_COLORS.sparkFlamerHot.color]
          : isBeam
            ? [RUNTIME_COLORS.sparkBeam.color, RUNTIME_COLORS.sparkBeamHot.color]
            : isFlame
              ? [RUNTIME_COLORS.sparkTorch.color, RUNTIME_COLORS.sparkTorchCrest.color]
              : isSeeker
                ? [RUNTIME_COLORS.sparkSeeker.color, RUNTIME_COLORS.sparkSeekerHot.color]
                : isChakram
                  ? [RUNTIME_COLORS.sparkChakram.color, RUNTIME_COLORS.sparkChakramHot.color]
                  : isSpread
                    ? [RUNTIME_COLORS.sparkSpread.color, RUNTIME_COLORS.spark.color]
                    : [-1, -1];
        const hitSparkCount = V8_HIT_SPARKS_BY_TIER[tier - 1] ?? 3;
        this.spawnSparks(x, y, hitSparkCount, 1.6 + 0.2 * tier, 8, false, color, hot);
        if (e.kind === 'ground' && this.living.sampleSurface(x, y, scrollPx) === 'water' && (e.tick + Math.round(x)) % 3 === 0) {
          this.spawnWaterFx('splash_sm', x + this.srand() * 4, y + this.srand() * 3, 6, 8, 12, scrollPx);
        }
        // Weapon-specific L5 impact/burn corona scaled by tier (zero L4 cost); compact hit-sparks never compete with L6 bullets.
        const tierScale = 0.68 + 0.08 * tier;
        if (isFlamer) {
          const lastTick = uid > 0 ? this.flamerBurnLastTick.get(uid) : undefined;
          if (lastTick === undefined || e.tick - lastTick >= FLAMER_BURN_CORONA_THROTTLE_TICKS) {
            if (uid > 0) {
              this.flamerBurnLastTick.set(uid, e.tick);
            }
            this.spawnFrames(V8_FLAMER_CROWN_LO_IDS, x, y, 2, Math.min(1, tierScale));
          }
        } else if (isBeam) {
          this.spawnFrames(V8_BEAM_HIT_FRAMES, x, y, 2, 1);
        } else if (isFlame) {
          this.spawnFrames(V8_HIT_FLASH_IDS, x, y, 2, 1);
        } else if (isSpread) {
          this.spawnFrames(V8_HIT_FLASH_IDS, x, y, 2, 1);
        } else if (isSeeker) {
          this.spawnFrames(V8_SEEKER_HIT_FRAMES, x, y, 2, 1);
        } else if (isChakram) {
          this.spawnFrames(V8_CHAKRAM_SAW_IDS, x, y, 2, 1);
        }
        break;
      }
      case 'enemy_destroyed': {
        const fallbackStage = sizeToStage(e.size);
        const ground = e.kind === 'ground';
        const killTier = Math.max(e.chain, this.tickHitTier);
        const rawScale = killTier >= 1 ? (KILL_SPARK_SCALE_BY_TIER[tierOf(killTier) - 1] ?? 1) : 1;
        const sparkScale = this.settings.reducedFlash ? Math.min(1.15, rawScale) : rawScale;
        const groundScroll = ground ? scrollPx : null;
        const dead = this.living.resolveDeadEnemy(e, world);
        const profile = resolveV8KillProfile(dead?.enemyId, fallbackStage);
        const stage = profile.mainStage;
        const blastDelay = profile.deathFlashTicks;
        if (blastDelay > 0 && dead) {
          const rot =
            ROTATING_ENEMIES.has(dead.enemyId) && (dead.vx !== 0 || dead.vy !== 0)
              ? Math.atan2(dead.vy, dead.vx) - Math.PI * 0.5
              : 0;
          this.spawnDeathFlash(dead.enemyId, x, y, rot, groundScroll, blastDelay);
        }
        // Primary bounds-matched explosion (starts right after the 1–2 tick death silhouette flash)
        this.spawnExplosion(stage, x, y, blastDelay, groundScroll, sparkScale);
        // Staggered chain blasts across medium/large/huge unit bounds & destructible structures
        for (const cb of profile.chainBlasts) {
          const cSpec = resolveExplosionSpec(cb.stage);
          const ce = claimSlot(this.explosions);
          ce.active = true;
          ce.x = x + cb.dx + Math.round(this.srand() * 3);
          ce.y = y + cb.dy + Math.round(this.srand() * 3);
          ce.stage = cb.stage;
          ce.delayTicks = blastDelay + cb.delay;
          ce.ageTicks = 0;
          ce.frames = cSpec.frames;
          ce.scale = cSpec.scale;
          ce.ticksPerFrame = cSpec.ticksPerFrame;
          ce.groundAnchored = ground;
          ce.scrollAtSpawnPx = scrollPx;
        }
        if (profile.extraTrauma > 0) {
          this.addShake(profile.extraTrauma);
        }
        if (ground) {
          const res = this.living.handleGroundDestroyed(e, world, x, y, scrollPx, dead);
          if (res.spawnCrater) {
            // Deterministic variant by kill position parity (no extra RNG draw, so later VFX rolls stay unchanged).
            const craterId = resolveV8CraterId(stage, res.huskKind !== 'none', this.rand(), Math.round(x) + Math.round(y));
            const burn = profile.structureEruption ? 300 : stage === 'large' ? 240 : stage === 'medium' ? 200 : 140;
            this.spawnDecal(craterId, x, y, scrollPx, burn, false, 3600);
          } else if (res.surface === 'water') {
            const slickId = resolveV8WaterSlickId(stage);
            this.spawnDecal(slickId, x, y, scrollPx, stage === 'large' ? 120 : 0, true, 3600);
          }
        } else if (e.kind !== '') {
          this.living.charCanopiesNear(x, y, scrollPx);
        }
        if (profile.debrisCount > 0) {
          const shardKinds: readonly DebrisKind[] = ['armor_plate', 'girder', 'hull_shard', 'turret_cap'];
          for (let i = 0; i < profile.debrisCount; i++) {
            const ang = (i / profile.debrisCount) * Math.PI * 2 + this.srand() * 0.45;
            const spd = (stage === 'large' ? 1.65 : 1.15) + this.rand() * 1.4;
            this.spawnDebris(
              shardKinds[i % shardKinds.length]!,
              x + this.srand() * (profile.structureEruption ? 8 : 4),
              y + this.srand() * (profile.structureEruption ? 8 : 4),
              Math.cos(ang) * spd,
              Math.sin(ang) * spd - (profile.structureEruption ? 0.55 : 0.35),
              this.srand() * 0.25,
              28 + Math.round(this.rand() * 16),
              V03_LIVING.huskRim,
              groundScroll,
              1,
            );
          }
        }
        if (profile.shockwave) {
          this.spawnShockwave(x, y, groundScroll);
        }
        if (profile.structureEruption) {
          // Extra fiery plume smoke & hot embers erupting from destroyed fuel depots, bunkers, and hangars
          this.spawnSparks(x, y, Math.round(14 * sparkScale), 2.8, 28, false);
          for (let si = 0; si < 3; si++) {
            this.spawnSmokePuff(
              x + this.srand() * 10,
              y + this.srand() * 8,
              this.srand() * 0.22,
              -0.45 - this.rand() * 0.25,
              12,
              0.65,
              si === 0 ? V03_LIVING.smokeDeep : V03_LIVING.smokeMid,
              34,
              scrollPx,
            );
          }
        }
        if (e.value > 0) {
          const label = `+${e.value}`;
          const pos = placeScoreCallout(x, y, label, world, this.callouts, 10, 1);
          this.spawnCallout(label, RUNTIME_COLORS.calloutScore.color, pos.x, pos.y);
        }
        break;
      }
      case 'boss_hardpoint_destroyed': {
        this.spawnExplosion('large', x, y);
        this.living.charCanopiesNear(x, y, scrollPx);
        const shardKinds: readonly DebrisKind[] = ['armor_plate', 'girder', 'hull_shard', 'turret_cap'];
        for (let i = 0; i < 6; i++) {
          const ang = (i / 6) * Math.PI * 2 + this.srand() * 0.35;
          const spd = 1.6 + this.rand() * 1.4;
          this.spawnDebris(
            shardKinds[i % shardKinds.length]!,
            x,
            y,
            Math.cos(ang) * spd,
            Math.sin(ang) * spd - 0.3,
            this.srand() * 0.3,
            32 + Math.round(this.rand() * 14),
            V03_LIVING.huskRim,
            null,
            1,
          );
        }
        this.spawnShockwave(x, y, null);
        if (e.value > 0) {
          const label = `+${e.value}`;
          const pos = placeScoreCallout(x, y, label, world, this.callouts, 14, 1);
          this.spawnCallout(label, RUNTIME_COLORS.calloutScore.color, pos.x, pos.y);
        }
        break;
      }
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
        // Live entry timing is owned solely by ArcadeBannerSystem. Bound the event-only fallback too.
        if (!world?.boss.active) {
          this.spawnCallout('BOSS WARNING', RUNTIME_COLORS.calloutWarning.color, PLAYFIELD_W / 2, PLAYFIELD_H / 2 - 20, true, BOSS_WARNING_TICKS);
        }
        break;
      case 'shield_shatter':
        this.spawnRing('shatter', x, y, ((world?.players[e.pilot]?.combatStats.systemFlags ?? 0) & SYS_FLAG.REACTIVE_ARMOR)
          ? SYSTEM_MODULE_PARAMS.reactiveArmorRadiusFx / FX_SCALE : SHATTER_RING_RADIUS_PX);
        this.spawnSparks(x, y, 10, 2.4, 14, true);
        this.addShake(0.22);
        break;
      case 'shield_ready':
        this.spawnCallout('SHIELD READY', RUNTIME_COLORS.calloutShield.color, x, y - 18);
        break;
      case 'extend_awarded':
        this.spawnCallout('EXTEND!', RUNTIME_COLORS.calloutExtend.color, x || PLAYFIELD_W / 2, (y || PLAYFIELD_H / 2) - 20);
        break;
      // A deathbomb also emits bomb_detonated with the actual charge type and position.
      case 'bomb_detonated': {
        // Legacy v0.7 bomb kinds (`score_emp` / `napalm_barrage`) retired in Refit v2; the sim emits `standard`, `split`
        // (a half-charge) or `carpet` (a Carpet Run, whose blasts arrive as `aoe_pulse` `carpet_blast`).
        const isEmp = e.kind === 'score_emp';
        const isNapalmBarrage = e.kind === 'napalm_barrage';
        if (isEmp) {
          this.spawnEmpRing(x, y);
        } else if (e.kind !== 'carpet') {
          this.spawnRing('bomb', x, y, e.kind === 'split' ? SYSTEM_MODULE_PARAMS.splitBlastRadiusFx / FX_SCALE : BOMB_RING_RADIUS_PX);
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
        } else if (e.kind === 'wildfire_arc') {
          const hasFrom = e.fromXFx !== 0 || e.fromYFx !== 0;
          const fromX = hasFrom ? e.fromXFx / FX_SCALE : x;
          const fromY = hasFrom ? e.fromYFx / FX_SCALE : Math.max(0, y - 16);
          this.spawnSteamArc(
            'electric_arc',
            fromX,
            fromY,
            x,
            y,
            0,
            0,
            2.2,
            RUNTIME_COLORS.wildfireOuter.color,
            RUNTIME_COLORS.wildfireCore.color,
            10,
          );
          this.spawnSparks(x, y, 4, 1.6, 10, false, RUNTIME_COLORS.sparkFlame.color, RUNTIME_COLORS.flameEmberHot.color);
        } else if (e.kind === 'napalm_ignite') {
          this.spawnNapalmPlume(x, y, scrollPx, 0.9, NAPALM_PLUME_TTL_TICKS);
          this.spawnSparks(x, y, 4, 1.5, 12, false, RUNTIME_COLORS.sparkFlame.color, RUNTIME_COLORS.flameEmberHot.color);
        } else if (e.kind === 'flak_burst') {
          this.spawnFrames(X2_V8_SPREAD_BURST_FRAMES, x, y, 2, 1);
          this.spawnSparks(x, y, 2, 2.0, 10, false, RUNTIME_COLORS.sparkSpread.color, RUNTIME_COLORS.sparkHot.color);
        } else if (e.kind === 'backdraft') {
          this.spawnSparks(x, y, 8, 2.2, 12, false, RUNTIME_COLORS.sparkTorch.color, RUNTIME_COLORS.sparkTorchCrest.color);
          this.spawnPowerRing('power_step', x, y, 16, 10, RUNTIME_COLORS.torchRing.color);
        } else {
          this.spawnOverhaulProc(e, x, y);
        }
        break;
      }
      case 'sector_start':
        this.triggerHitboxCalibration(0);
        this.triggerHitboxCalibration(1);
        break;
      case 'avionics_activated': {
        const reduced = this.settings.reducedFlash;
        if (e.kind === 'afterburner') {
          this.spawnPowerRing('power_step', x, y, 14, 8, RUNTIME_COLORS.aegisCobaltHi.color, 0, e.pilot);
          this.spawnSparks(x, y + 8, reduced ? 3 : 6, 2.2, 10, false, RUNTIME_COLORS.aegisCobaltHi.color, RUNTIME_COLORS.sparkHot.color);
        } else if (e.kind === 'stasis') {
          const r = SYSTEM_MODULE_PARAMS.stasisRadiusFx / FX_SCALE;
          this.spawnPowerRing('power_step', x, y, r, 12, RUNTIME_COLORS.stasisRing.color, 0, e.pilot, 6);
          this.spawnSparks(x, y, reduced ? 4 : 8, 2.0, 12, false, RUNTIME_COLORS.stasisRing.color, RUNTIME_COLORS.sparkHot.color);
        } else if (e.kind === 'echo') {
          this.spawnPowerRing('power_step', x, y, 18, 10, RUNTIME_COLORS.echoHologram.color, 0, -1, 4);
          this.spawnSparks(x, y, reduced ? 3 : 6, 1.8, 10, false, RUNTIME_COLORS.echoHologram.color, RUNTIME_COLORS.sparkHot.color);
        } else if (e.kind === 'hijack') {
          this.spawnPowerRing('power_step', x, y, 16, 10, RUNTIME_COLORS.hijackTether.color, 0, -1, 4);
          this.spawnSparks(x, y, reduced ? 4 : 7, 2.0, 11, false, RUNTIME_COLORS.hijackTether.color, RUNTIME_COLORS.sparkHot.color);
        } else if (e.kind === 'hijack_ram') {
          this.spawnPowerRing('power_step', x, y, 22, 10, RUNTIME_COLORS.hijackTether.color, 0, -1, 5);
          this.spawnSparks(x, y, reduced ? 4 : 8, 2.4, 12, false, RUNTIME_COLORS.hijackTether.color, RUNTIME_COLORS.sparkHot.color);
        }
        break;
      }
      case 'wingman_fired':
        if (e.kind === 'point_defense') {
          this.spawnSparks(x, y + 16, 2, 1.2, 6, false, RUNTIME_COLORS.droneFocusGlow.color, RUNTIME_COLORS.sparkHot.color);
        }
        break;
      case 'aoe_pulse': {
        const radiusPx = e.kind === 'carpet_blast' ? SYSTEM_MODULE_PARAMS.carpetRadiusFx / FX_SCALE : e.value > 0 ? e.value : 24;
        let ringColor: number = RUNTIME_COLORS.flamerRing.color;
        let sparkColor: number = RUNTIME_COLORS.sparkFlamer.color;
        let sparkHot: number = RUNTIME_COLORS.sparkFlamerHot.color;
        let sparkCount = 5;
        if (e.kind === 'volt_blast') {
          ringColor = RUNTIME_COLORS.sparkSpread.color;
          sparkColor = RUNTIME_COLORS.sparkSpread.color;
          sparkHot = RUNTIME_COLORS.sparkHot.color;
          sparkCount = 5;
        } else if (e.kind === 'breach_blast') {
          ringColor = RUNTIME_COLORS.sparkSeeker.color;
          sparkColor = RUNTIME_COLORS.sparkSeeker.color;
          sparkHot = RUNTIME_COLORS.powerRing.color;
          sparkCount = 6;
        } else if (e.kind === 'buckshot_blast') {
          ringColor = RUNTIME_COLORS.sparkSpread.color;
          sparkColor = RUNTIME_COLORS.sparkSpread.color;
          sparkHot = RUNTIME_COLORS.spark.color;
          sparkCount = 4;
        } else if (e.kind === 'carpet_blast') {
          // Carpet Run blast: one ring per step, including the first blast.
          ringColor = RUNTIME_COLORS.bombRing.color;
          sparkColor = RUNTIME_COLORS.bombRingWarm.color;
          sparkHot = RUNTIME_COLORS.sparkHot.color;
          sparkCount = 6;
          this.addShake(0.12);
        }
        this.spawnAoePulseRing(x, y, radiusPx, ringColor);
        this.spawnSparks(x, y, sparkCount, 2.0, 10, false, sparkColor, sparkHot);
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
        if (e.kind === 'medal' && e.value > 0) {
          const label = `+${e.value}`;
          const pos = placeScoreCallout(x, y, label, world, this.callouts, 8, 1);
          this.spawnCallout(label, RUNTIME_COLORS.calloutScore.color, pos.x, pos.y);
        }
        break;
      case 'power_pickup': {
        const surplus = e.kind === 'surplus';
        if (surplus) {
          this.spawnPowerRing('power_step', x, y, 18, 12, RUNTIME_COLORS.powerRing.color, 0, e.pilot);
          this.spawnSparks(x, y, POWER_SURPLUS_SPARKS, 2.0, 14, false, RUNTIME_COLORS.powerRing.color, RUNTIME_COLORS.powerSpark.color);
          const pts = e.value > 0 ? e.value : 1000;
          this.spawnPowerCallout(`OVERCHARGE +${pts}!`, RUNTIME_COLORS.calloutPower.color, x, y, POWER_STEP_CALLOUT_TICKS, 1.25);
        } else {
          const ringColor = e.kind === 'substep_near' ? RUNTIME_COLORS.powerRingHi.color : RUNTIME_COLORS.powerRing.color;
          this.spawnPowerRing('power_step', x, y, POWER_STEP_RING_R, POWER_STEP_RING_TICKS, ringColor, 0, e.pilot);
          this.spawnSparks(x, y, POWER_STEP_SPARKS, 1.8, 12, false, RUNTIME_COLORS.powerRing.color, RUNTIME_COLORS.powerSpark.color);
          this.spawnPowerCallout('POWER +1!', RUNTIME_COLORS.calloutPower.color, x, y, POWER_STEP_CALLOUT_TICKS, 1);
        }
        break;
      }
      case 'weapon_level_up': {
        const level = tierOf(e.value > 0 ? e.value : (world?.players[e.pilot]?.weaponLevel ?? 2));
        const maxLvl = world?.rules.maxWeaponLevel ?? 6;
        const max = e.kind === 'max' || level >= maxLvl;
        const weaponStr = e.weapon || world?.players[e.pilot]?.weaponId || '';
        const [weaponHue, weaponHot] = weaponAccentColors(weaponStr);
        if (max) {
          this.spawnPowerRing('power_max', x, y, MAX_POWER_RING_R, MAX_POWER_RING_TICKS, weaponHue, 0, -1, LEVEL_UP_RING_START_R);
          this.spawnPowerRing(
            'power_max',
            x,
            y,
            MAX_POWER_RING_R + 6,
            MAX_POWER_RING_TICKS,
            RUNTIME_COLORS.powerRing.color,
            6,
            -1,
            LEVEL_UP_RING_START_R,
          );
          this.spawnPowerRing('power_aura', x, y, MAX_AURA_RING_R, MAX_AURA_TICKS, RUNTIME_COLORS.maxAura.color, 0, e.pilot);
          const halfSparks = MAX_POWER_SPARKS >> 1;
          this.spawnSparks(x, y, halfSparks, 2.7, 22, false, weaponHue, weaponHot);
          this.spawnSparks(
            x,
            y,
            MAX_POWER_SPARKS - halfSparks,
            2.4,
            20,
            false,
            RUNTIME_COLORS.powerRing.color,
            RUNTIME_COLORS.powerSpark.color,
          );
          this.spawnPowerCallout('MAX POWER!', RUNTIME_COLORS.calloutMax.color, x, y, MAX_POWER_CALLOUT_TICKS, 2);
          this.addShake(MAX_POWER_TRAUMA);
        } else {
          const lvIdx = Math.max(0, level - 2);
          const ringR = LEVEL_UP_RING_R + LEVEL_UP_RING_STEP_R * lvIdx;
          const sparkCount = LEVEL_UP_SPARKS + 4 * lvIdx;
          this.spawnPowerRing('power_level', x, y, ringR, LEVEL_UP_RING_TICKS, weaponHue, 0, -1, LEVEL_UP_RING_START_R);
          this.spawnPowerRing(
            'power_level',
            x,
            y,
            ringR - 6,
            LEVEL_UP_RING_TICKS,
            RUNTIME_COLORS.powerRing.color,
            3,
            -1,
            LEVEL_UP_RING_START_R,
          );
          this.spawnSparks(x, y, sparkCount, 2.2 + 0.12 * lvIdx, 18, false, weaponHue, weaponHot);
          this.spawnPowerCallout(`LV ${level}!`, RUNTIME_COLORS.calloutLevel.color, x, y, LEVEL_UP_CALLOUT_TICKS, 1.5);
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
    const muzzles = this.muzzles;
    for (let i = 0; i < muzzles.length; i++) {
      const m = muzzles[i]!;
      if (!m.active) continue;
      m.ticks--;
      if (m.ticks <= 0) m.active = false;
    }
    if (this.pilotFlash[0] > 0) this.pilotFlash[0]--;
    if (this.pilotFlash[1] > 0) this.pilotFlash[1]--;
    if (this.hitboxPulse[0] > 0) this.hitboxPulse[0]--;
    if (this.hitboxPulse[1] > 0) this.hitboxPulse[1]--;
    if (this.hitFlashMap.size > 0) {
      for (const [uid, t] of this.hitFlashMap) {
        if (t <= 1) this.hitFlashMap.delete(uid);
        else this.hitFlashMap.set(uid, t - 1);
      }
    }
    const explosions = this.explosions;
    for (let i = 0; i < explosions.length; i++) {
      const e = explosions[i]!;
      if (!e.active) continue;
      if (e.delayTicks > 0) {
        e.delayTicks--;
        continue;
      }
      e.ageTicks++;
      if (e.ageTicks >= e.frames.length * e.ticksPerFrame) e.active = false;
    }
    const coronas = this.coronas;
    for (let i = 0; i < coronas.length; i++) {
      const c = coronas[i]!;
      if (!c.active) continue;
      if (c.delayTicks > 0) {
        c.delayTicks--;
        continue;
      }
      c.ageTicks++;
      if (c.ageTicks >= c.frames.length * c.ticksPerFrame) c.active = false;
    }
    const sparks = this.sparks;
    for (let i = 0; i < sparks.length; i++) {
      const s = sparks[i]!;
      if (!s.active) continue;
      s.x += s.vx;
      s.y += s.vy;
      s.vx *= 0.9;
      s.vy *= 0.9;
      s.life--;
      s.ageTicks++;
      if (s.life <= 0) s.active = false;
    }
    const rings = this.rings;
    for (let i = 0; i < rings.length; i++) {
      const r = rings[i]!;
      if (!r.active) continue;
      if (r.delayTicks > 0) {
        r.delayTicks--;
        continue;
      }
      r.ageTicks++;
      if (r.ageTicks >= r.maxTicks) r.active = false;
    }
    const callouts = this.callouts;
    for (let i = 0; i < callouts.length; i++) {
      const c = callouts[i]!;
      if (!c.active) continue;
      c.ageTicks++;
      if (!c.banner && (c.ageTicks & 1) === 0) c.y -= 1;
      if (c.ageTicks >= c.maxTicks) c.active = false;
    }
    const decals = this.decals;
    for (let i = 0; i < decals.length; i++) {
      const d = decals[i]!;
      if (!d.active) continue;
      d.ageTicks++;
      if (d.ageTicks >= d.maxTicks) d.active = false;
    }
    const shockwaves = this.shockwaves;
    for (let i = 0; i < shockwaves.length; i++) {
      const sw = shockwaves[i]!;
      if (!sw.active) continue;
      sw.ageTicks++;
      if (sw.ageTicks >= sw.maxTicks) sw.active = false;
    }
    const deathFlashes = this.deathFlashes;
    for (let i = 0; i < deathFlashes.length; i++) {
      const df = deathFlashes[i]!;
      if (!df.active) continue;
      df.ageTicks++;
      if (df.ageTicks >= df.maxTicks) df.active = false;
    }
    const debris = this.debris;
    for (let i = 0; i < debris.length; i++) {
      const d = debris[i]!;
      if (!d.active) continue;
      d.x += d.vx;
      d.y += d.vy;
      d.vx *= 0.96;
      d.vy = d.vy * 0.96 + 0.04;
      d.rotation += d.vRot;
      d.ageTicks++;
      if (d.ageTicks >= d.maxTicks) d.active = false;
    }
    const smokePuffs = this.smokePuffs;
    for (let i = 0; i < smokePuffs.length; i++) {
      const p = smokePuffs[i]!;
      if (!p.active) continue;
      p.x += p.vx;
      p.y += p.vy;
      p.ageTicks++;
      const t = p.ageTicks / p.maxTicks;
      p.radius = p.maxRadius * (0.35 + 0.65 * Math.min(1, t));
      if (p.ageTicks >= p.maxTicks) p.active = false;
    }
    const waterFx = this.waterFx;
    for (let i = 0; i < waterFx.length; i++) {
      const w = waterFx[i]!;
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
    const casings = this.casings;
    for (let i = 0; i < casings.length; i++) {
      const c = casings[i]!;
      if (!c.active) continue;
      c.x += c.vx;
      c.y += c.vy;
      c.vx *= 0.94;
      c.vy = c.vy * 0.94 + 0.06;
      c.rotation += c.vRot;
      c.ageTicks++;
      if (c.ageTicks >= c.maxTicks) c.active = false;
    }
    const steamArcs = this.steamArcs;
    for (let i = 0; i < steamArcs.length; i++) {
      const a = steamArcs[i]!;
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
    const enemyMuzzles = this.enemyMuzzles;
    for (let i = 0; i < enemyMuzzles.length; i++) {
      const m = enemyMuzzles[i]!;
      if (!m.active) continue;
      m.ageTicks++;
      if (m.ageTicks >= m.maxTicks) m.active = false;
    }
    const arcBolts = this.arcBolts;
    for (let i = 0; i < arcBolts.length; i++) {
      const b = arcBolts[i]!;
      if (!b.active) continue;
      b.ageTicks++;
      if (b.ageTicks >= b.maxTicks) b.active = false;
    }
    const napalmPlumes = this.napalmPlumes;
    for (let i = 0; i < napalmPlumes.length; i++) {
      const np = napalmPlumes[i]!;
      if (!np.active) continue;
      np.ageTicks++;
      if (np.ageTicks >= np.maxTicks) np.active = false;
    }
    const seekerTrails = this.seekerTrails;
    for (let i = 0; i < seekerTrails.length; i++) {
      const st = seekerTrails[i]!;
      if (!st.active) continue;
      st.x += st.vx;
      st.y += st.vy;
      st.ageTicks++;
      if (st.ageTicks >= st.maxTicks) st.active = false;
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
    const startR = r.startRadius > 0 ? r.startRadius : 0;
    return { radius: Math.max(2, Math.round(startR + (r.maxRadius - startR) * eased)), alpha: 1 - t * t };
  }

  activeCount(): number {
    let n = this.hitFlashMap.size + this.living.activeHuskCount();
    for (const p of [
      this.explosions,
      this.coronas,
      this.sparks,
      this.rings,
      this.callouts,
      this.decals,
      this.shockwaves,
      this.deathFlashes,
      this.muzzles,
      this.debris,
      this.smokePuffs,
      this.waterFx,
      this.casings,
      this.steamArcs,
      this.enemyMuzzles,
      this.arcBolts,
      this.napalmPlumes,
      this.seekerTrails,
    ] as { active: boolean }[][]) {
      for (const s of p) if (s.active) n++;
    }
    return n;
  }
}

function weaponToMuzzleKind(weapon: string): MuzzleKind {
  if (weapon.includes('flamer')) return 'flamer';
  if (weapon.includes('beam')) return 'beam';
  if (weapon.includes('flame')) return 'flame';
  if (weapon.includes('seeker')) return 'seeker';
  if (weapon.includes('chakram')) return 'chakram';
  return 'spread';
}

/** Owning weapon of each v0.7/Roster v2 `evolution_proc` kind (tints the burst when `e.weapon` is empty). */
const OVERHAUL_PROC_WEAPON: Readonly<Record<string, string>> = {
  flak_burst: 'wpn_spread',
  cinder_burst: 'wpn_flame',
  slag_anchor: 'wpn_flame',
  plasma_burst: 'wpn_flame',
  rail_slug: 'wpn_beam',
  harmonic_pulse: 'wpn_beam',
  shock_wake: 'wpn_beam',
  tesla_pylon: 'wpn_beam',
  tesla_node: 'wpn_beam',
  prism_refract: 'wpn_beam',
  prism_nova: 'wpn_beam',
  crown_nova: 'wpn_flamer',
  supernova_split: 'wpn_flamer',
  solar_flare: 'wpn_flamer',
  swarm_echo: 'wpn_seeker',
  breach_beacon: 'wpn_seeker',
  mirv_split: 'wpn_seeker',
  focus_array: 'wpn_seeker',
  brake_snap: 'wpn_seeker',
  volt_overdrive: 'wpn_seeker',
  pod_cutter: 'wpn_seeker',
  glaive_guillotine: 'wpn_chakram',
  apex_saw: 'wpn_chakram',
  chakram_catch: 'wpn_chakram',
  chakram_relay: 'wpn_chakram',
  chakram_miss: 'wpn_chakram',
};

function weaponAccentColors(weapon: string): readonly [number, number] {
  if (weapon.includes('flamer')) return [RUNTIME_COLORS.flamerRing.color, RUNTIME_COLORS.sparkFlamerHot.color];
  if (weapon.includes('beam')) return [RUNTIME_COLORS.sparkBeam.color, RUNTIME_COLORS.sparkBeamHot.color];
  if (weapon.includes('flame')) return [RUNTIME_COLORS.torchRing.color, RUNTIME_COLORS.sparkTorchCrest.color];
  if (weapon.includes('seeker')) return [RUNTIME_COLORS.sparkSeeker.color, RUNTIME_COLORS.sparkSeekerHot.color];
  if (weapon.includes('chakram')) return [RUNTIME_COLORS.sparkChakram.color, RUNTIME_COLORS.sparkChakramHot.color];
  if (weapon.includes('spread')) return [RUNTIME_COLORS.sparkSpread.color, RUNTIME_COLORS.sparkHot.color];
  return [RUNTIME_COLORS.levelRingEmerald.color, RUNTIME_COLORS.powerSpark.color];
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
