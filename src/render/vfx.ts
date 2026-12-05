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
import type { WorldState } from '@sim/state/world';
import { getBombFlashMaxAlpha, getShakeMultiplier, type ScreenShakeMode } from './filters';
import {
  ENEMY,
  FX,
  HUD,
  ORDNANCE,
  PICKUP,
  PLAYER_FIRE_MAX_COVERAGE_PX,
  PLAYFIELD_H,
  PLAYFIELD_W,
  type RenderLayerId,
} from './palette';
import type { RawBakedSprite, SpriteId } from './sprites/proceduralBakery';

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
  coreGlow: { color: FX.fireYellow, layer: 'L3_AirUnits' },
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
   * hard range cap (`SHARK_FIRE_MAX_EDGE_FX`, 151 px) measured from the shot's muzzle
   * origin. `-Infinity` when the shot has no hard range cap.
   */
  readonly minTop: number;
}

type MutableSample = { -readonly [K in keyof PlayerShotRenderSample]: PlayerShotRenderSample[K] };

export interface ScreenRect {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

/**
 * Flame plumes widen as they travel (tapered Shark Fire), reaching 1.5× width at the range cap.
 * The drawn leading edge is still clamped to the sim's hard range cap (see `shotScreenRect`).
 */
export const FLAME_PLUME_GROWTH_X = 0.5;
export const FLAME_PLUME_GROWTH_Y = 0.25;

export function playerShotSpriteId(shot: Readonly<PlayerShotSlot>): SpriteId {
  switch (shot.weaponId) {
    case 'wpn_flame':
      if (shot.evolutionId === 'evol_flame_backdraft') return 'shot_flame_backdraft';
      return shot.weaponLevel === 1 ? 'shot_flame_0' : shot.weaponLevel === 2 ? 'shot_flame_1' : shot.weaponLevel === 3 ? 'shot_flame_2' : 'shot_flame_3';
    case 'wpn_beam':
      if (shot.isArc) return 'shot_beam_arc';
      if (shot.evolutionId === 'evol_beam_pierce') return 'shot_beam_rail';
      return (shot.uid & 1) === 0 ? 'shot_beam_helix_0' : 'shot_beam_helix_1';
    case 'wpn_spread':
      if (shot.isShrapnel) return 'shot_spread_flak';
      return shot.weaponLevel === 1
        ? 'shot_spread_lv1'
        : shot.weaponLevel === 2
          ? 'shot_spread_lv2'
          : shot.weaponLevel === 3
            ? 'shot_spread_lv3'
            : 'shot_spread_lv4';
  }
}

/** Fill `out` with one render sample per active player shot (reuses `out`'s objects). */
export function samplePlayerShots(
  slots: readonly Readonly<PlayerShotSlot>[],
  alpha: number,
  out: PlayerShotRenderSample[] = [],
): PlayerShotRenderSample[] {
  const a = Math.min(1, Math.max(0, alpha));
  let n = 0;
  for (const s of slots) {
    if (!s.active) continue;
    const xFx = s.x - s.vx * (1 - a);
    const yFx = s.y - s.vy * (1 - a);
    let scaleX = 1;
    let scaleY = 1;
    // Leading-edge wall: the sim pins `y - radius` at `originY - hardRangeCapFx`, so the
    // drawn plume may never reach above that row either (ceil = stay on the muzzle side).
    const minTop = s.hardRangeCapFx > 0 ? Math.ceil((s.originY - s.hardRangeCapFx) / FX_SCALE) : -Infinity;
    if (s.weaponId === 'wpn_flame') {
      const range = s.hardRangeCapFx > 0 ? s.hardRangeCapFx : s.rangeFx;
      const t = range > 0 ? Math.min(1, Math.hypot(xFx - s.originX, yFx - s.originY) / range) : 0;
      scaleX = 1 + FLAME_PLUME_GROWTH_X * t;
      scaleY = 1 + FLAME_PLUME_GROWTH_Y * t;
    }
    let sample = out[n] as MutableSample | undefined;
    if (!sample) {
      sample = { spriteId: 'shot_spread_lv1', pilot: 0, x: 0, y: 0, scaleX: 1, scaleY: 1, minTop: -Infinity };
      out[n] = sample;
    }
    sample.spriteId = playerShotSpriteId(s);
    sample.pilot = s.pilot;
    sample.x = xFx / FX_SCALE;
    sample.y = yFx / FX_SCALE;
    sample.scaleX = scaleX;
    sample.scaleY = scaleY;
    sample.minTop = minTop;
    n++;
  }
  out.length = n;
  return out;
}

/**
 * Integer destination rect of a sample. The renderer places each L4 sprite with anchor 0
 * at `(left, top)` and size `width × height`, so this IS the on-screen footprint (also
 * rasterized by `measurePlayerVfxCoverage`).
 *
 * Range-capped plumes are compressed against `sample.minTop` (bottom edge kept), so the
 * drawn leading edge never extends past the sim's hard range cap from the muzzle.
 */
export function shotScreenRect(
  sample: PlayerShotRenderSample,
  spriteW: number,
  spriteH: number,
  anchorX: number,
  anchorY: number,
): ScreenRect {
  const width = Math.max(1, Math.round(spriteW * sample.scaleX));
  let height = Math.max(1, Math.round(spriteH * sample.scaleY));
  let top = Math.round(sample.y - anchorY * height);
  if (top < sample.minTop) {
    height = Math.max(1, top + height - sample.minTop);
    top = sample.minTop;
  }
  return {
    left: Math.round(sample.x - anchorX * width),
    top,
    width,
    height,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Headless Player-Fire Coverage Measurer
// ─────────────────────────────────────────────────────────────────────────────

export const PLAYFIELD_AREA_PX = PLAYFIELD_W * PLAYFIELD_H;

export interface CoverageStats {
  readonly coveredPx: number;
  readonly coverageRatio: number;
  readonly withinBudget: boolean;
}

const coverageMask = new Uint8Array(PLAYFIELD_AREA_PX);

/**
 * Rasterizes every shot's baked sprite (alpha > 0, nearest sampling, exactly as the GPU
 * draws it with `roundPixels`) into a `270 × 360` union mask. Each screen pixel counts at
 * most once (matching group-composited `L4_PlayerFire`, where overlaps never stack), and
 * everything is clipped to `[0..269] × [0..359]`.
 */
export function measurePlayerVfxCoverage(
  shots: readonly PlayerShotRenderSample[],
  bakedSprites: ReadonlyMap<SpriteId, RawBakedSprite>,
): CoverageStats {
  coverageMask.fill(0);
  let covered = 0;
  for (const shot of shots) {
    const sprite = bakedSprites.get(shot.spriteId);
    if (!sprite) continue;
    const r = shotScreenRect(shot, sprite.width, sprite.height, sprite.anchorX, sprite.anchorY);
    const x0 = Math.max(0, r.left);
    const y0 = Math.max(0, r.top);
    const x1 = Math.min(PLAYFIELD_W, r.left + r.width);
    const y1 = Math.min(PLAYFIELD_H, r.top + r.height);
    for (let y = y0; y < y1; y++) {
      const v = Math.min(sprite.height - 1, Math.floor(((y - r.top + 0.5) * sprite.height) / r.height));
      const srcRow = v * sprite.width;
      const dstRow = y * PLAYFIELD_W;
      for (let x = x0; x < x1; x++) {
        const u = Math.min(sprite.width - 1, Math.floor(((x - r.left + 0.5) * sprite.width) / r.width));
        if ((sprite.rgba[(srcRow + u) * 4 + 3] ?? 0) === 0) continue;
        const di = dstRow + x;
        if (coverageMask[di] === 0) {
          coverageMask[di] = 1;
          covered++;
        }
      }
    }
  }
  return {
    coveredPx: covered,
    coverageRatio: covered / PLAYFIELD_AREA_PX,
    withinBudget: covered <= PLAYER_FIRE_MAX_COVERAGE_PX,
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

export type RingKind = 'shatter' | 'bomb';

export interface RingFx {
  active: boolean;
  kind: RingKind;
  x: number;
  y: number;
  ageTicks: number;
  maxTicks: number;
  maxRadius: number;
}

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

const MAX_EXPLOSIONS = 96;
const MAX_SPARKS = 384;
const MAX_RINGS = 16;
const MAX_CALLOUTS = 16;
const MAX_DECALS = 48;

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

export class VfxSystem {
  /** Isolated cosmetic RNG (`VFX_RNG_SALT`); never touches `simRng` / `lootRng`. */
  readonly rng: RngState;
  /** Entity uid → remaining white-flash ticks (cosmetic only). */
  readonly hitFlashMap = new Map<number, number>();
  readonly explosions: ExplosionFx[];
  readonly sparks: SparkFx[];
  readonly rings: RingFx[];
  readonly callouts: CalloutFx[];
  readonly decals: DecalFx[];
  /** Cosmetic tick counter (advances once per `step()`). */
  vfxTick = 0;
  bombFlashAlpha = 0;
  shakeTrauma = 0;
  shakeX = 0;
  shakeY = 0;
  private settings: VfxSettings;

  constructor(runSeed: number, settings: Partial<VfxSettings> = {}) {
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
    this.rings = makePool(MAX_RINGS, () => ({ active: false, kind: 'shatter' as RingKind, x: 0, y: 0, ageTicks: 0, maxTicks: 1, maxRadius: 0 }));
    this.callouts = makePool(MAX_CALLOUTS, () => ({ active: false, text: '', color: 0xffffff, x: 0, y: 0, ageTicks: 0, maxTicks: 1, banner: false }));
    this.decals = makePool(MAX_DECALS, () => ({
      active: false,
      spriteId: 'crater_sm' as SpriteId,
      x: 0,
      y: 0,
      scrollAtSpawnPx: 0,
      ageTicks: 0,
      maxTicks: 1,
    }));
  }

  /** Reset every cosmetic effect and reseed (new sortie / checkpoint restore). */
  reset(runSeed: number): void {
    const fresh = createRng(runSeed, VFX_RNG_SALT);
    this.rng.state = fresh.state;
    this.hitFlashMap.clear();
    for (const p of [this.explosions, this.sparks, this.rings, this.callouts, this.decals] as { active: boolean }[][]) {
      for (const s of p) s.active = false;
    }
    this.vfxTick = 0;
    this.bombFlashAlpha = 0;
    this.shakeTrauma = 0;
    this.shakeX = 0;
    this.shakeY = 0;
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
  spawnExplosion(stage: ExplosionStage, x: number, y: number, delayTicks = 0, groundScrollPx: number | null = null): void {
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
    this.spawnSparks(x, y, SPARK_COUNT[stage], stage === 'large' ? 2.6 : 1.8, stage === 'large' ? 26 : 18, false);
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

  spawnSparks(x: number, y: number, count: number, speed: number, life: number, graze: boolean): void {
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
      s.color = graze ? RUNTIME_COLORS.grazeSpark.color : roll < 0.35 ? RUNTIME_COLORS.sparkHot.color : roll < 0.75 ? RUNTIME_COLORS.spark.color : RUNTIME_COLORS.sparkEmber.color;
      s.size = !graze && roll < 0.25 ? 2 : 1;
    }
  }

  spawnRing(kind: RingKind, x: number, y: number): void {
    const r = claimSlot(this.rings);
    r.active = true;
    r.kind = kind;
    r.x = x;
    r.y = y;
    r.ageTicks = 0;
    r.maxTicks = kind === 'shatter' ? SHATTER_RING_TICKS : BOMB_RING_TICKS;
    r.maxRadius = kind === 'shatter' ? SHATTER_RING_RADIUS_PX : BOMB_RING_RADIUS_PX;
  }

  spawnCallout(text: string, color: number, x: number, y: number, banner = false): void {
    const c = claimSlot(this.callouts);
    c.active = true;
    c.text = text;
    c.color = color;
    c.x = Math.round(x);
    c.y = Math.round(y);
    c.ageTicks = 0;
    c.maxTicks = banner ? BANNER_TICKS : CALLOUT_TICKS;
    c.banner = banner;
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
    switch (e.type) {
      case 'enemy_hit': {
        const uid = e.value > 0 ? e.value : world ? nearestEnemyUid(world, e.xFx, e.yFx) : -1;
        if (uid > 0) this.hitFlashMap.set(uid, HIT_FLASH_TICKS);
        if (this.rand() < 0.5) this.spawnSparks(x, y, 1, 1.4, 8, false);
        break;
      }
      case 'enemy_destroyed': {
        const stage = sizeToStage(e.size);
        const ground = e.kind === 'ground';
        this.spawnExplosion(stage, x, y, 0, ground ? scrollPx : null);
        if (ground) this.spawnDecal(stage === 'small' ? 'crater_sm' : 'crater_lg', x, y, scrollPx);
        if (e.value > 0) this.spawnCallout(`+${e.value}`, RUNTIME_COLORS.calloutScore.color, x, y - 10);
        break;
      }
      case 'boss_hardpoint_destroyed':
        this.spawnExplosion('large', x, y);
        if (e.value > 0) this.spawnCallout(`+${e.value}`, RUNTIME_COLORS.calloutScore.color, x, y - 14);
        break;
      case 'boss_armor_broken':
        this.spawnExplosion('medium', x, y);
        this.addShake(0.3);
        break;
      case 'boss_defeated': {
        for (let k = 0; k < 4; k++) {
          this.spawnExplosion('large', x + Math.round(this.srand() * 30), y + Math.round(this.srand() * 20), k * 6);
        }
        this.addShake(0.6);
        const full = e.kind === 'full_dismantle' || (world?.boss.fullDismantled ?? false);
        if (full) this.spawnCallout('FULL DISMANTLE!', RUNTIME_COLORS.calloutDismantle.color, PLAYFIELD_W / 2, PLAYFIELD_H / 2 - 40, true);
        break;
      }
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
      case 'deathbomb_save':
        this.spawnRing('bomb', x, y);
        this.triggerBombFlash();
        this.addShake(0.55);
        break;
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
      default:
        break;
    }
  }

  /** Advance every cosmetic effect by one sim tick. Never reads or writes `WorldState`. */
  step(): void {
    this.vfxTick++;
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
    let n = this.hitFlashMap.size;
    for (const p of [this.explosions, this.sparks, this.rings, this.callouts, this.decals] as { active: boolean }[][]) {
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
