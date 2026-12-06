/**
 * PixiJS v8 WebGL2 renderer (ARCHITECTURE §4, CORE_DESIGN §8.1, IMPLEMENTATION_PLAN §5.1).
 *
 * - Strict 9-layer hierarchy (`RENDER_LAYERS`), read-only consumer of `WorldState`.
 * - 270×360 logical backbuffer at `resolution: 1`; the canvas is CSS-scaled by an exact
 *   integer `k` computed from `devicePixelContentBoxSize`, with a device-pixel origin snap,
 *   so every logical pixel is an exact `k×k` block of physical pixels.
 * - `L4_PlayerFire` is group-composited as ONE shared layer: every pilot's shots render at
 *   alpha 1.0 into a single offscreen `RenderTexture`, which is then displayed ONCE at the
 *   group alpha (0.70 solo, 0.40 local 2P). Overlapping P1 + P2 plumes never stack opacity.
 * - Accessibility colour matrices apply to `FILTERED_LAYERS` only; `L6_EnemyBullets` and
 *   `L7_PlayerHitboxes` are never filtered or dimmed.
 * - All cosmetic randomness lives in `VfxSystem` (isolated `vfxRng`).
 */
import { Application, BufferImageSource, Container, Graphics, RenderTexture, Sprite, Texture } from 'pixi.js';
import type { RenderDiagnostics } from '@content/display';
import type { EnemyId } from '@content/types';
import { FX_SCALE } from '@sim/constants';
import type { EnemyBulletSlot, EnemySlot, PickupKind } from '@sim/state/pools';
import { INPUT_BIT, type PlayerState, type WorldState } from '@sim/state/world';
import {
  DEFAULT_RENDER_ACCESSIBILITY,
  createAccessibilityFilterController,
  type AccessibilityFilterController,
  type RenderAccessibilitySettings,
} from './filters';
import { rasterizeText } from './pixelFont';
import {
  NAPALM_MAX_ALPHA,
  PLAYER_FIRE_GROUP_ALPHA,
  PLAYFIELD_H,
  PLAYFIELD_W,
  RENDER_LAYERS,
  TILE_SIZE,
  type RenderLayerId,
} from './palette';
import { createPixiAtlas, type SpriteAtlas } from './sprites/atlas';
import {
  BOSS_S1_CORE_CENTER,
  BOSS_S1_TURRET_SOCKETS,
  bakeProceduralSprites,
  type RawBakedSprite,
  type SpriteId,
} from './sprites/proceduralBakery';
import {
  RUNTIME_COLORS,
  VfxSystem,
  appendMuzzleSamples,
  measurePlayerVfxCoverage,
  samplePlayerShots,
  shotScreenRect,
  type PlayerShotRenderSample,
  type RingFx,
} from './vfx';

// ─────────────────────────────────────────────────────────────────────────────
// Pure helpers (headless-testable)
// ─────────────────────────────────────────────────────────────────────────────

/** Toroidal terrain grid: 9 columns × 13 rows (one spare row for sub-tile scrolling). */
export const TERRAIN_GRID_COLS = PLAYFIELD_W / TILE_SIZE; // 9
export const TERRAIN_GRID_ROWS = PLAYFIELD_H / TILE_SIZE + 1; // 13

/**
 * Group alpha of the SINGLE shared player-fire composite. Both pilots' shots are
 * drawn at 1.0 into one offscreen RenderTexture, which is composited onto
 * L4_PlayerFire exactly once at this alpha (0.40 in local 2P, 0.70 solo).
 */
export function playerFireGroupAlpha(mode: WorldState['mode']): number {
  return mode === 'coop' ? PLAYER_FIRE_GROUP_ALPHA.coop2p : PLAYER_FIRE_GROUP_ALPHA.solo;
}

/**
 * Final on-screen opacity of player fire at a pixel covered by `overlappingShots`
 * opaque shot sprites (any mix of P1 / P2). Because every shot lands in the same
 * RenderTexture at full alpha, the RT pixel saturates at 1.0 and the one group
 * composite caps the result at `playerFireGroupAlpha(mode)` — overlapping P1+P2
 * plumes in 2P stay at 40%, never the 64% of two stacked 40% layers.
 */
export function compositedPlayerFireOpacity(mode: WorldState['mode'], overlappingShots: number): number {
  return overlappingShots > 0 ? playerFireGroupAlpha(mode) : 0;
}

function hash2(a: number, b: number): number {
  let h = Math.imul(a ^ 0x27d4eb2d, 0x165667b1) ^ Math.imul(b ^ 0x9e3779b9, 0x85ebca77);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  h ^= h >>> 12;
  return (h >>> 0) / 0x1_0000_0000;
}

const RIVER_COL = 1;
const ROAD_COL = 6;
const BRIDGE_PERIOD_ROWS = 18;

/** Deterministic Sector 1 terrain tile at grid column / world row (row grows "ahead"). */
export function terrainTileAt(col: number, worldRow: number, animTick = 0): SpriteId {
  if (col === RIVER_COL) {
    if (((worldRow % BRIDGE_PERIOD_ROWS) + BRIDGE_PERIOD_ROWS) % BRIDGE_PERIOD_ROWS === 7) return 'tile_s1_bridge';
    return ((animTick >> 4) & 1) === 0 ? 'tile_s1_river_0' : 'tile_s1_river_1';
  }
  if (col === ROAD_COL) return 'tile_s1_road_v';
  // forest clusters: low-frequency cell noise + per-tile jitter
  const cluster = hash2(col >> 1, Math.floor(worldRow / 3));
  const jitter = hash2(col, worldRow);
  if (cluster > 0.62 && jitter > 0.2) return 'tile_s1_grass_1';
  if (jitter > 0.86) return 'tile_s1_grass_2';
  return 'tile_s1_grass_0';
}

const ENEMY_SPRITES: Readonly<Record<EnemyId, SpriteId>> = {
  enemy_infantry_squad: 'enemy_infantry',
  enemy_light_tank: 'enemy_tank_light',
  enemy_heavy_tank: 'enemy_tank_heavy',
  enemy_shutter_bunker: 'enemy_bunker_closed',
  enemy_aa_turret: 'enemy_aa_turret',
  enemy_fuel_depot: 'enemy_fuel_depot',
  enemy_bomb_depot: 'enemy_bomb_depot',
  enemy_supply_convoy_truck: 'enemy_supply_convoy',
  enemy_scout_fighter: 'enemy_fighter_scout',
  enemy_flank_interceptor: 'enemy_flank_interceptor',
  enemy_missile_corvette: 'enemy_missile_corvette',
  enemy_heavy_gunship: 'enemy_heavy_gunship',
  enemy_red_blimp: 'blimp_red_carrier',
  enemy_retrofit_zeppelin: 'zeppelin_retrofit',
  enemy_boss_drone: 'enemy_boss_drone',
};

/** Enemies whose sprite turns to face its velocity (quantized to 16 directions). */
const ROTATING_ENEMIES: ReadonlySet<EnemyId> = new Set<EnemyId>([
  'enemy_light_tank',
  'enemy_heavy_tank',
  'enemy_supply_convoy_truck',
  'enemy_scout_fighter',
  'enemy_flank_interceptor',
]);

const PICKUP_SPRITES: Readonly<Record<PickupKind, SpriteId>> = {
  power: 'pickup_p',
  medal: 'pickup_medal',
  bomb: 'pickup_bomb',
  salvage: 'pickup_salvage',
  blueprint_fragment: 'pickup_fragment',
  retrofit_crate: 'pickup_blueprint',
};

const ORDNANCE_SPRITES = {
  missile: 'ordnance_missile',
  mine: 'ordnance_mine',
  heavy_rocket: 'ordnance_heavy_rocket',
} as const satisfies Record<Exclude<EnemyBulletSlot['ordnanceKind'], 'none'>, SpriteId>;

const BULLET_SPRITES = {
  orb: ['bullet_enemy_orb', 'bullet_enemy_orb_hc'],
  diamond: ['bullet_enemy_diamond', 'bullet_enemy_diamond_hc'],
  needle: ['bullet_enemy_needle', 'bullet_enemy_needle_hc'],
} as const satisfies Record<EnemyBulletSlot['shape'], readonly [SpriteId, SpriteId]>;

const TURRET_KEYS = ['fl', 'fr', 'rl', 'rr'] as const;
type TurretKey = (typeof TURRET_KEYS)[number];
const TURRET_SPRITES: Readonly<Record<TurretKey, SpriteId>> = {
  fl: 'boss_s1_turret_fl',
  fr: 'boss_s1_turret_fr',
  rl: 'boss_s1_turret_rl',
  rr: 'boss_s1_turret_rr',
};

// ─────────────────────────────────────────────────────────────────────────────
// Ship wingtip power lights (L3, zero L4 coverage cost)
// ─────────────────────────────────────────────────────────────────────────────

export interface WingtipPip {
  /** Offset from the ship sprite anchor (playfield px, integer). */
  readonly dx: number;
  readonly dy: number;
  /** Pip width in px (Lv 4 gold wing lights are 2 px wide). */
  readonly w: 1 | 2;
  readonly gold: boolean;
}

/** Wingtip columns of the 20×22 plane (centre-anchored), symmetric about x = −0.5. */
const WING_TIP_DX = 9;
const WING_INNER_DX = 6;
const WING_PIP_DY = -4;
/** Banked (low) wing is foreshortened to 0.74× in the procedural plane art. */
const BANK_FORESHORTEN = 0.74;

/**
 * Wingtip energy pips for a weapon level: Lv 1 none, Lv 2 two tip lights, Lv 3 four lights
 * (tips + inner), Lv 4 bright gold wings (four 2 px gold bars). `bank`: −1 left wing low,
 * +1 right wing low (matches `plane_p*_left/right`).
 */
export function wingtipPips(weaponLevel: number, bank: -1 | 0 | 1 = 0): readonly WingtipPip[] {
  if (weaponLevel <= 1) return [];
  const gold = weaponLevel >= 4;
  const w: 1 | 2 = gold ? 2 : 1;
  const span = (dx: number, side: -1 | 1): number => {
    const k = bank !== 0 && side === bank ? BANK_FORESHORTEN : 1;
    // left side spans [-dx, ...], right side mirrors around −0.5
    return side < 0 ? -Math.round(dx * k) : Math.round((dx - 1) * k) - (w - 1);
  };
  const out: WingtipPip[] = [
    { dx: span(WING_TIP_DX, -1), dy: WING_PIP_DY, w, gold },
    { dx: span(WING_TIP_DX, 1), dy: WING_PIP_DY, w, gold },
  ];
  if (weaponLevel >= 3) {
    out.push({ dx: span(WING_INNER_DX, -1), dy: WING_PIP_DY, w, gold });
    out.push({ dx: span(WING_INNER_DX, 1), dy: WING_PIP_DY, w, gold });
  }
  return out;
}

/** Thermal flak ring radii (px). */
export const FLAK_WARNING_RING_R = 38;
export const FLAK_BURN_RING_R = 24;
export const LATENCY_MARKER_SIZE = 16;

const QUARTER_TURN = Math.PI / 2;
const TWO_PI = Math.PI * 2;
const DIR16 = TWO_PI / 16;

function quantize16(rad: number): number {
  return Math.round(rad / DIR16) * DIR16;
}

/** Rotation for a sprite authored facing DOWN (+y) to face the given velocity. */
function faceVelocity(vx: number, vy: number): number {
  return Math.atan2(vy, vx) - QUARTER_TURN;
}

/** Wrap an angle into `(-π, π]`. */
export function wrapAngle(rad: number): number {
  let a = rad % TWO_PI;
  if (a <= -Math.PI) a += TWO_PI;
  else if (a > Math.PI) a -= TWO_PI;
  return a;
}

/**
 * Boss turret barrel rotation toward a target `(dx, dy)` px away. The barrel is authored
 * pointing DOWN (rest = `π/2` world angle), so the aim is taken relative to that rest
 * direction, wrapped into `(-π, π]` FIRST and only then quantized + clamped to the
 * `±π/2` traverse arc. A target above the turret therefore pins the barrel to the nearer
 * side stop instead of snapping it backwards across the arc.
 */
export function turretBarrelRotation(dx: number, dy: number): number {
  const rel = wrapAngle(Math.atan2(dy, dx) - QUARTER_TURN);
  return Math.max(-QUARTER_TURN, Math.min(QUARTER_TURN, quantize16(rel)));
}

function fx(v: number): number {
  return v / FX_SCALE;
}

/**
 * Interpolated terrain scroll (px) for a frame at `alpha` between the previous and the
 * current tick. `L0_Terrain`, `L1_GroundFX` decals and ground-anchored explosions all use
 * this SAME value so nothing slides against the terrain at 120/144 Hz.
 */
export function interpScrollPx(timeline: Readonly<Pick<WorldState['timeline'], 'totalScrollPxFx' | 'scrollSpeedFx'>>, alpha: number): number {
  return fx(timeline.totalScrollPxFx - timeline.scrollSpeedFx * (1 - alpha));
}

/**
 * Interpolated enemy position (px). `scroll_ground` units advance by the timeline's
 * `scrollSpeedFx` every tick on top of their own `vy` (which is 0 for them), so their
 * y interpolation includes the scroll delta and stays locked to the scrolled terrain.
 */
export function interpEnemyX(en: Readonly<Pick<EnemySlot, 'x' | 'vx'>>, alpha: number): number {
  return fx(en.x - en.vx * (1 - alpha));
}

export function interpEnemyY(en: Readonly<Pick<EnemySlot, 'y' | 'vy' | 'path'>>, scrollSpeedFx: number, alpha: number): number {
  const dy = en.path === 'scroll_ground' ? en.vy + scrollSpeedFx : en.vy;
  return fx(en.y - dy * (1 - alpha));
}

/** Interpolated, pixel-snapped boss anchor (shared by the hull, turrets and the thermal flak ring). */
export function interpBossCoord(pos: number, vel: number, alpha: number): number {
  return Math.round(fx(pos - vel * (1 - alpha)));
}

/** Infantry squad trooper offsets (px) around the squad anchor. */
const INFANTRY_OFFSETS: readonly (readonly [number, number])[] = [
  [-5, 2],
  [5, 2],
  [0, -4],
];
const TRANSPARENT_CLEAR: [number, number, number, number] = [0, 0, 0, 0];

function premultiplied(src: Uint8ClampedArray): Uint8ClampedArray {
  const out = new Uint8ClampedArray(src.length);
  for (let i = 0; i < src.length; i += 4) {
    const a = src[i + 3] ?? 0;
    out[i] = ((src[i] ?? 0) * a + 127) / 255;
    out[i + 1] = ((src[i + 1] ?? 0) * a + 127) / 255;
    out[i + 2] = ((src[i + 2] ?? 0) * a + 127) / 255;
    out[i + 3] = a;
  }
  return out;
}

function textureFromRgba(rgba: Uint8ClampedArray, width: number, height: number, label: string): Texture {
  const source = new BufferImageSource({
    resource: premultiplied(rgba),
    width,
    height,
    format: 'rgba8unorm',
    alphaMode: 'premultiplied-alpha',
    scaleMode: 'nearest',
    antialias: false,
    autoGenerateMipmaps: false,
    label,
  });
  return new Texture({ source, label });
}

/** White silhouette (alpha > 0 → opaque white) for cosmetic hit flashes. */
function silhouetteOf(raw: RawBakedSprite): Uint8ClampedArray {
  const out = new Uint8ClampedArray(raw.rgba.length);
  for (let i = 0; i < raw.rgba.length; i += 4) {
    if ((raw.rgba[i + 3] ?? 0) === 0) continue;
    out[i] = 255;
    out[i + 1] = 255;
    out[i + 2] = 255;
    out[i + 3] = 255;
  }
  return out;
}

// ─────────────────────────────────────────────────────────────────────────────
// Sprite pooling
// ─────────────────────────────────────────────────────────────────────────────

class SpritePool {
  private readonly sprites: Sprite[] = [];
  private used = 0;

  constructor(readonly parent: Container) {}

  begin(): void {
    this.used = 0;
  }

  next(texture: Texture): Sprite {
    let s = this.sprites[this.used];
    if (!s) {
      s = new Sprite(texture);
      s.roundPixels = true;
      this.parent.addChild(s);
      this.sprites.push(s);
    } else {
      s.texture = texture;
    }
    this.used++;
    s.visible = true;
    s.alpha = 1;
    s.tint = 0xffffff;
    s.rotation = 0;
    s.scale.set(1, 1);
    s.anchor.set(0.5, 0.5);
    s.blendMode = 'normal';
    return s;
  }

  end(): void {
    for (let i = this.used; i < this.sprites.length; i++) {
      const s = this.sprites[i];
      if (s) s.visible = false;
    }
  }

  /** Detach every pooled sprite from its texture (before a texture cache flush). */
  clearTextures(): void {
    for (const s of this.sprites) s.texture = Texture.EMPTY;
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Renderer
// ─────────────────────────────────────────────────────────────────────────────

export interface PixiRendererOptions {
  /** Element the canvas is mounted into (sized by the app; the canvas centers inside it). */
  readonly host?: HTMLElement | null;
  /** Pre-baked sprites (default: bake the procedural set). */
  readonly baked?: ReadonlyMap<SpriteId, RawBakedSprite>;
  readonly accessibility?: Readonly<RenderAccessibilitySettings>;
  /** `?latencyMarker=1`: flash a 16×16 white square top-left on input frames. */
  readonly latencyMarker?: boolean;
  readonly runSeed?: number;
}

export interface RenderFrameInput {
  readonly world: Readonly<WorldState>;
  /** Interpolation factor `[0, 1]` between the previous and current sim tick. */
  readonly alpha: number;
  /** True on the first frame presenting a tick that consumed a new input edge. */
  readonly inputFrame?: boolean;
}

export interface CoverageReadout {
  readonly coveredPx: number;
  readonly coverageRatio: number;
}

type LayerMap = Record<RenderLayerId, Container>;

function readLatencyMarkerFlag(): boolean {
  try {
    return typeof location !== 'undefined' && new URLSearchParams(location.search).get('latencyMarker') === '1';
  } catch {
    return false;
  }
}

export class PixiRenderer {
  readonly vfx: VfxSystem;

  private app: Application | null = null;
  private disposed = false;
  private initPromise: Promise<boolean> | null = null;
  private resizeObserver: ResizeObserver | null = null;
  private atlas: SpriteAtlas | null = null;
  private readonly baked: ReadonlyMap<SpriteId, RawBakedSprite>;
  private readonly host: HTMLElement | null;
  private settings: RenderAccessibilitySettings;
  private readonly a11y: AccessibilityFilterController;
  private readonly latencyMarkerEnabled: boolean;

  /** Shaken playfield (L0..L7) + steady HUD layer (L8), in strict order. */
  private readonly root = new Container({ label: 'playfield' });
  private readonly layers: LayerMap;

  // L0
  private readonly terrainPool: SpritePool;
  private readonly cloudPool: SpritePool;
  // L1
  private readonly groundFxPool: SpritePool;
  // L2
  private readonly groundUnitPool: SpritePool;
  private readonly groundFlashPool: SpritePool;
  // L3
  private readonly bossPool: SpritePool;
  private readonly airUnitPool: SpritePool;
  private readonly airFlashPool: SpritePool;
  private readonly playerPool: SpritePool;
  // L4 (group-composited)
  // Both pilots share ONE offscreen container / RT / composite sprite so overlapping
  // P1 + P2 plumes are composited in a single pass (≤ 40% in 2P, never 64%).
  private readonly playerFireContainer = new Container({ label: 'playerFire' });
  private readonly playerShotPool: SpritePool;
  private playerFireRT: RenderTexture | null = null;
  private readonly playerFireSprite = new Sprite(Texture.EMPTY);
  // L5
  private readonly flakGraphics = new Graphics({ label: 'L5_flak' });
  private readonly fxPool: SpritePool;
  private readonly fxGraphics = new Graphics({ label: 'L5_rings' });
  private readonly bombFlash = new Sprite(Texture.WHITE);
  // L6
  private readonly bulletPool: SpritePool;
  // L7
  private readonly hitboxGraphics = new Graphics({ label: 'L7_halo' });
  private readonly hitboxPool: SpritePool;
  // L8
  private readonly hudGraphics = new Graphics({ label: 'L8_rings' });
  private readonly hudPool: SpritePool;
  private readonly latencyMarker = new Sprite(Texture.WHITE);

  private readonly flashTextures = new Map<SpriteId, Texture>();
  private readonly textTextures = new Map<string, Texture>();
  private readonly shotSamples: PlayerShotRenderSample[] = [];
  private coverageOverlay = false;
  private lastCoverage: CoverageReadout = { coveredPx: 0, coverageRatio: 0 };
  private coverageDirty = true;
  /** Per-frame scratch (zero allocation in the hot path). */
  private readonly bossPartsScratch = new Map<string, Readonly<EnemySlot>>();
  private scrollPxScratch = 0;
  private aimX = 0;
  private aimY = 0;
  /** Per-pilot interpolated ship centre of the current frame (power aura rings follow it). */
  private readonly shipX: [number, number] = [0, 0];
  private readonly shipY: [number, number] = [0, 0];
  private readonly shipDrawn: [boolean, boolean] = [false, false];

  constructor(options: PixiRendererOptions = {}) {
    this.host = options.host ?? null;
    this.baked = options.baked ?? bakeProceduralSprites();
    this.settings = { ...(options.accessibility ?? DEFAULT_RENDER_ACCESSIBILITY) };
    this.latencyMarkerEnabled = options.latencyMarker ?? readLatencyMarkerFlag();
    this.vfx = new VfxSystem(options.runSeed ?? 0, {
      screenShake: this.settings.screenShake,
      reducedFlash: this.settings.reducedFlash,
    });
    this.a11y = createAccessibilityFilterController({ ...this.settings, colorBlindMode: 'off' });

    const layers = {} as LayerMap;
    for (const id of RENDER_LAYERS) {
      const c = new Container({ label: id });
      layers[id] = c;
      this.root.addChild(c);
    }
    this.layers = layers;

    const sub = (layer: RenderLayerId, label: string): SpritePool => {
      const c = new Container({ label });
      layers[layer].addChild(c);
      return new SpritePool(c);
    };
    this.terrainPool = sub('L0_Terrain', 'tiles');
    this.cloudPool = sub('L0_Terrain', 'clouds');
    this.groundFxPool = sub('L1_GroundFX', 'decals');
    this.groundUnitPool = sub('L2_GroundUnits', 'ground');
    this.groundFlashPool = sub('L2_GroundUnits', 'groundFlash');
    this.bossPool = sub('L3_AirUnits', 'boss');
    this.airUnitPool = sub('L3_AirUnits', 'air');
    this.airFlashPool = sub('L3_AirUnits', 'airFlash');
    this.playerPool = sub('L3_AirUnits', 'players');

    this.playerShotPool = new SpritePool(this.playerFireContainer);
    this.playerFireSprite.label = 'playerFireComposite';
    this.playerFireSprite.roundPixels = true;
    this.playerFireSprite.blendMode = 'normal';
    layers.L4_PlayerFire.addChild(this.playerFireSprite);

    // Thermal flak ring: shaken with the boss (L0..L7 share the shake offset), drawn
    // under explosions/pickups and well under L6 enemy bullets / L7 hitboxes.
    layers.L5_ExplosionsPickups.addChild(this.flakGraphics);
    this.fxPool = sub('L5_ExplosionsPickups', 'fx');
    layers.L5_ExplosionsPickups.addChild(this.fxGraphics);
    this.bombFlash.label = 'bombFlash';
    this.bombFlash.width = PLAYFIELD_W;
    this.bombFlash.height = PLAYFIELD_H;
    this.bombFlash.visible = false;
    // Above explosions/pickups, below enemy bullets and hitboxes: never washes out L6/L7.
    layers.L5_ExplosionsPickups.addChild(this.bombFlash);

    this.bulletPool = sub('L6_EnemyBullets', 'bullets');

    layers.L7_PlayerHitboxes.addChild(this.hitboxGraphics);
    this.hitboxPool = sub('L7_PlayerHitboxes', 'hitboxes');

    layers.L8_InWorldHUD.addChild(this.hudGraphics);
    this.hudPool = sub('L8_InWorldHUD', 'callouts');
    this.latencyMarker.label = 'latencyMarker';
    this.latencyMarker.width = LATENCY_MARKER_SIZE;
    this.latencyMarker.height = LATENCY_MARKER_SIZE;
    this.latencyMarker.visible = false;
    layers.L8_InWorldHUD.addChild(this.latencyMarker);
  }

  /** Layer labels in actual draw order (bottom → top), read from the live container tree. */
  getLayerNames(): readonly RenderLayerId[] {
    return this.root.children.map((c) => c.label as RenderLayerId);
  }

  getLayer(id: RenderLayerId): Container {
    return this.layers[id];
  }

  get ready(): boolean {
    return this.app !== null && !this.disposed;
  }

  get canvas(): HTMLCanvasElement | null {
    return this.app?.canvas ?? null;
  }

  /**
   * Async WebGL2 init. Safe under React StrictMode double-mount: if `dispose()` ran while
   * `app.init()` was pending, the freshly created app is destroyed immediately and `false`
   * is returned.
   */
  init(): Promise<boolean> {
    this.initPromise ??= this.doInit();
    return this.initPromise;
  }

  private async doInit(): Promise<boolean> {
    if (this.disposed) return false;
    const app = new Application();
    await app.init({
      preference: 'webgl',
      width: PLAYFIELD_W,
      height: PLAYFIELD_H,
      resolution: 1,
      autoDensity: false,
      antialias: false,
      roundPixels: true,
      background: 0x000000,
      backgroundAlpha: 1,
      autoStart: false,
      sharedTicker: false,
      powerPreference: 'high-performance',
    });
    if (this.disposed) {
      app.destroy({ removeView: true }, { children: true });
      return false;
    }
    this.app = app;
    this.atlas = createPixiAtlas(this.baked);

    const rtOptions = { width: PLAYFIELD_W, height: PLAYFIELD_H, resolution: 1, scaleMode: 'nearest', antialias: false } as const;
    this.playerFireRT = RenderTexture.create({ ...rtOptions, label: 'playerFireRT' });
    this.playerFireSprite.texture = this.playerFireRT;

    app.stage.addChild(this.root);
    this.a11y.attach(this.layers);
    this.applyAccessibility();
    this.mountCanvas(app.canvas);
    return true;
  }

  private mountCanvas(canvas: HTMLCanvasElement): void {
    const host = this.host;
    canvas.style.imageRendering = 'pixelated';
    canvas.style.display = 'block';
    if (!host) return;
    if (getComputedStyle(host).position === 'static') host.style.position = 'relative';
    canvas.style.position = 'absolute';
    host.appendChild(canvas);
    const ro = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      const dpr = window.devicePixelRatio || 1;
      const box = entry.devicePixelContentBoxSize?.[0];
      const devW = box ? box.inlineSize : Math.round(entry.contentRect.width * dpr);
      const devH = box ? box.blockSize : Math.round(entry.contentRect.height * dpr);
      this.applyIntegerScale(canvas, devW, devH, dpr);
    });
    try {
      ro.observe(host, { box: 'device-pixel-content-box' });
    } catch {
      ro.observe(host);
    }
    this.resizeObserver = ro;
  }

  /** Exact integer `k×k` device-pixel scaling, centered and snapped to the device-pixel grid. */
  private applyIntegerScale(canvas: HTMLCanvasElement, devW: number, devH: number, dpr: number): void {
    const k = Math.max(1, Math.floor(Math.min(devW / PLAYFIELD_W, devH / PLAYFIELD_H)));
    const outW = PLAYFIELD_W * k;
    const outH = PLAYFIELD_H * k;
    const host = this.host;
    let fracX = 0;
    let fracY = 0;
    if (host) {
      const r = host.getBoundingClientRect();
      const ox = (r.left + host.clientLeft) * dpr;
      const oy = (r.top + host.clientTop) * dpr;
      fracX = ox - Math.floor(ox);
      fracY = oy - Math.floor(oy);
    }
    const offX = Math.floor((devW - outW) / 2) - fracX;
    const offY = Math.floor((devH - outH) / 2) - fracY;
    canvas.style.width = `${outW / dpr}px`;
    canvas.style.height = `${outH / dpr}px`;
    canvas.style.left = `${offX / dpr}px`;
    canvas.style.top = `${offY / dpr}px`;
  }

  // ───────────────────────────── settings ─────────────────────────────

  setAccessibility(next: Readonly<RenderAccessibilitySettings>): void {
    this.settings = { ...next };
    this.vfx.setSettings({ screenShake: next.screenShake, reducedFlash: next.reducedFlash });
    this.applyAccessibility();
  }

  private applyAccessibility(): void {
    if (!this.app) return;
    this.a11y.apply(this.settings);
    this.layers.L0_Terrain.tint = this.a11y.getTerrainDimTint();
  }

  /** F3 live coverage readout. */
  setCoverageOverlay(enabled: boolean): void {
    this.coverageOverlay = enabled;
    this.coverageDirty = true;
  }

  /** Last measured L4 coverage (recomputed on demand when the F3 overlay is off). */
  getLastCoverageStats(): CoverageReadout {
    if (this.coverageDirty) {
      const s = measurePlayerVfxCoverage(this.shotSamples, this.baked);
      this.lastCoverage = { coveredPx: s.coveredPx, coverageRatio: s.coverageRatio };
      this.coverageDirty = false;
    }
    return this.lastCoverage;
  }

  /** Runtime render & shader diagnostics (extended with live WebGL2/shader telemetry in Wave 1/3). */
  getRenderDiagnostics(fps = 0): RenderDiagnostics {
    const req = this.settings.graphicsQuality ?? 'auto';
    const eff = req === 'auto' ? 'high' : req;
    return {
      canvasW: this.app?.canvas.width ?? PLAYFIELD_W,
      canvasH: this.app?.canvas.height ?? PLAYFIELD_H,
      requestedQuality: req,
      effectiveQuality: eff,
      displayScaleMode: this.settings.displayScaleMode ?? 'sharp_fit',
      isSoftwareWebGL: false,
      shaderFallback: false,
      activeLights: 0,
      presentPassActive: false,
      fps,
    };
  }

  // ───────────────────────────── sim hooks ─────────────────────────────

  /** Call once after every sim tick: consumes the tick's events and advances VFX by one tick. */
  onSimTick(world: Readonly<WorldState>): void {
    this.vfx.ingestEvents(world.events, world);
    this.vfx.observeWorld(world);
    this.vfx.step();
  }

  resetVfx(runSeed: number): void {
    this.vfx.reset(runSeed);
  }

  // ───────────────────────────── frame ─────────────────────────────

  render(frame: RenderFrameInput): void {
    const app = this.app;
    const atlas = this.atlas;
    if (!app || !atlas || this.disposed) return;
    const { world } = frame;
    const alpha = Math.min(1, Math.max(0, frame.alpha));
    if (this.textTextures.size > 96) this.flushTextTextures();

    // Shake: L0..L7 move together; L8 HUD stays steady.
    for (const id of RENDER_LAYERS) {
      const c = this.layers[id];
      if (id === 'L8_InWorldHUD') c.position.set(0, 0);
      else c.position.set(this.vfx.shakeX, this.vfx.shakeY);
    }

    this.scrollPxScratch = interpScrollPx(world.timeline, alpha);
    this.drawTerrain(world, atlas);
    this.drawGroundFx(world, atlas);
    this.drawEnemies(world, alpha, atlas);
    this.drawBoss(world, alpha, atlas);
    this.drawPlayers(world, alpha, atlas);
    this.drawPlayerFire(world, alpha, atlas, app);
    this.drawFxAndPickups(world, alpha, atlas);
    this.drawEnemyBullets(world, alpha, atlas);
    this.drawHitboxes(world, alpha, atlas);
    this.drawHud(frame);

    app.render();
  }

  private place(pool: SpritePool, atlas: SpriteAtlas, id: SpriteId, x: number, y: number): Sprite {
    const e = atlas.entry(id);
    const s = pool.next(e.texture);
    s.anchor.set(e.anchorX, e.anchorY);
    s.position.set(Math.round(x), Math.round(y));
    return s;
  }

  private flashTexture(id: SpriteId): Texture | null {
    let t = this.flashTextures.get(id);
    if (!t) {
      const raw = this.baked.get(id);
      if (!raw) return null;
      t = textureFromRgba(silhouetteOf(raw), raw.width, raw.height, `flash:${id}`);
      this.flashTextures.set(id, t);
    }
    return t;
  }

  /** Overlay a white silhouette matching `base` (same transform) when the uid is flashing. */
  private overlayFlash(pool: SpritePool, id: SpriteId, base: Sprite, uid: number): void {
    const a = this.vfx.hitFlashAlpha(uid);
    if (a <= 0) return;
    const t = this.flashTexture(id);
    if (!t) return;
    const s = pool.next(t);
    s.anchor.copyFrom(base.anchor);
    s.position.copyFrom(base.position);
    s.rotation = base.rotation;
    s.scale.copyFrom(base.scale);
    s.alpha = a;
  }

  private textTexture(text: string, color: number): Texture {
    const key = `${text}|${color}`;
    let t = this.textTextures.get(key);
    if (!t) {
      const r = rasterizeText(text, color, RUNTIME_COLORS.calloutOutline.color);
      t = textureFromRgba(r.rgba, r.width, r.height, `text:${text}`);
      this.textTextures.set(key, t);
    }
    return t;
  }

  private flushTextTextures(): void {
    this.hudPool.clearTextures();
    this.fxPool.clearTextures();
    for (const t of this.textTextures.values()) t.destroy(true);
    this.textTextures.clear();
  }

  // L0 ───────────────────────────────────────────────────────────────
  private drawTerrain(world: Readonly<WorldState>, atlas: SpriteAtlas): void {
    const scrollPx = this.scrollPxScratch;
    const baseRow = Math.floor(scrollPx / TILE_SIZE);
    const offset = Math.floor(scrollPx - baseRow * TILE_SIZE);
    const pool = this.terrainPool;
    pool.begin();
    for (let j = 0; j < TERRAIN_GRID_ROWS; j++) {
      const worldRow = baseRow + (TERRAIN_GRID_ROWS - 1 - j);
      const y = (j - 1) * TILE_SIZE + offset;
      for (let col = 0; col < TERRAIN_GRID_COLS; col++) {
        this.place(pool, atlas, terrainTileAt(col, worldRow, world.tick), col * TILE_SIZE, y);
      }
    }
    pool.end();

    // Parallax cloud shadows (faster than the ground) + one high wisp.
    const clouds = this.cloudPool;
    clouds.begin();
    const span = PLAYFIELD_H + 96;
    for (let i = 0; i < 2; i++) {
      const cy = ((scrollPx * 1.5 + i * 230) % span) - 48;
      const s = this.place(clouds, atlas, 'cloud_shadow_0', 50 + i * 150, cy);
      s.alpha = 0.32;
    }
    const wy = ((scrollPx * 2.2 + 120) % span) - 48;
    const wisp = this.place(clouds, atlas, 'cloud_wisp_0', 200, wy);
    wisp.alpha = 0.22;
    clouds.end();
  }

  // L1 ───────────────────────────────────────────────────────────────
  private drawGroundFx(world: Readonly<WorldState>, atlas: SpriteAtlas): void {
    const pool = this.groundFxPool;
    pool.begin();
    // Same interpolated scroll as L0_Terrain: craters stay glued to the ground.
    const scrollPx = this.scrollPxScratch;
    for (const d of this.vfx.decals) {
      if (!d.active) continue;
      const y = VfxSystem.groundAnchoredY(d.y, d.scrollAtSpawnPx, scrollPx);
      if (y > PLAYFIELD_H + 32) continue;
      const s = this.place(pool, atlas, d.spriteId, d.x, y);
      s.alpha = 0.9;
    }
    for (const h of world.pools.hazards) {
      if (!h.active) continue;
      if (h.kind !== 'napalm' && h.kind !== 'bomb_blast') continue;
      const id: SpriteId = (h.uid & 1) === 0 ? 'napalm_scorch_0' : 'napalm_scorch_1';
      const s = this.place(pool, atlas, id, fx(h.x), fx(h.y));
      const life = h.maxTicks > 0 ? Math.min(1, (h.remainingTicks / h.maxTicks) * 1.5) : 1;
      s.alpha = NAPALM_MAX_ALPHA * life;
      if (fx(h.radiusFx) >= 20) s.scale.set(2, 2);
    }
    pool.end();
  }

  // L2 / L3 enemies ──────────────────────────────────────────────────
  private drawEnemies(world: Readonly<WorldState>, alpha: number, atlas: SpriteAtlas): void {
    const gp = this.groundUnitPool;
    const gf = this.groundFlashPool;
    const ap = this.airUnitPool;
    const af = this.airFlashPool;
    gp.begin();
    gf.begin();
    ap.begin();
    af.begin();
    for (const en of world.pools.enemies) {
      if (!en.active || en.bossPartId !== null || en.enemyId === null) continue;
      const ground = en.layer === 'ground';
      this.drawEnemy(en, alpha, world.timeline.scrollSpeedFx, atlas, ground ? gp : ap, ground ? gf : af);
    }
    gp.end();
    gf.end();
    ap.end();
    af.end();
  }

  private drawEnemy(en: Readonly<EnemySlot>, alpha: number, scrollSpeedFx: number, atlas: SpriteAtlas, pool: SpritePool, flashPool: SpritePool): void {
    const enemyId = en.enemyId;
    if (enemyId === null) return;
    let id = ENEMY_SPRITES[enemyId];
    if (enemyId === 'enemy_shutter_bunker' && en.stateParam !== 0) id = 'enemy_bunker_open';
    const x = interpEnemyX(en, alpha);
    const y = interpEnemyY(en, scrollSpeedFx, alpha);
    const rotation = ROTATING_ENEMIES.has(enemyId) && (en.vx !== 0 || en.vy !== 0) ? quantize16(faceVelocity(en.vx, en.vy)) : 0;
    if (enemyId === 'enemy_infantry_squad') {
      for (const [ox, oy] of INFANTRY_OFFSETS) {
        const s = this.place(pool, atlas, id, x + ox, y + oy);
        this.overlayFlash(flashPool, id, s, en.uid);
      }
      return;
    }
    const s = this.place(pool, atlas, id, x, y);
    s.rotation = rotation;
    this.overlayFlash(flashPool, id, s, en.uid);
  }

  // L3 boss ──────────────────────────────────────────────────────────
  private drawBoss(world: Readonly<WorldState>, alpha: number, atlas: SpriteAtlas): void {
    const pool = this.bossPool;
    pool.begin();
    const boss = world.boss;
    if (boss.active && boss.bossId === 'boss_s1_colossus') {
      const bx = interpBossCoord(boss.x, boss.vx, alpha);
      const by = interpBossCoord(boss.y, boss.vy, alpha);
      const [cx, cy] = BOSS_S1_CORE_CENTER;
      const left = bx - cx;
      const top = by - cy;
      this.place(pool, atlas, 'boss_s1_hull', bx, by);
      const treadFrame: SpriteId = ((world.tick >> 2) & 1) === 0 ? 'boss_s1_treads_0' : 'boss_s1_treads_1';
      this.place(pool, atlas, treadFrame, bx, by);

      const parts = this.bossPartsScratch;
      parts.clear();
      for (const en of world.pools.enemies) {
        if (en.active && en.bossPartId !== null) parts.set(en.bossPartId, en);
      }
      let turretsAlive = 0;
      const hasTarget = this.nearestPlayer(world, bx, by);
      for (const key of TURRET_KEYS) {
        const [sx, sy] = BOSS_S1_TURRET_SOCKETS[key];
        const part = parts.get(`boss_s1_colossus_turret_${key}`);
        const tx = left + sx;
        const ty = top + sy;
        if (part) {
          turretsAlive++;
          const id = TURRET_SPRITES[key];
          const s = this.place(pool, atlas, id, tx, ty);
          if (hasTarget) s.rotation = turretBarrelRotation(this.aimX - tx, this.aimY - ty);
          this.overlayFlash(pool, id, s, part.uid);
        } else {
          this.place(pool, atlas, 'boss_s1_turret_wreck', tx, ty);
        }
      }
      const exposed = boss.totalHardpoints > 0 ? boss.destroyedHardpoints >= boss.totalHardpoints : turretsAlive === 0;
      const coreId: SpriteId = exposed ? 'boss_s1_core_exposed' : 'boss_s1_core_locked';
      const core = this.place(pool, atlas, coreId, left + cx, top + cy);
      if (exposed) {
        const glow = this.place(pool, atlas, 'boss_s1_core_exposed', left + cx, top + cy);
        glow.blendMode = 'add';
        glow.alpha = 0.25 + 0.35 * (0.5 + 0.5 * Math.sin((this.vfx.vfxTick * 2 * Math.PI) / 24));
      }
      if (boss.coreUid > 0) this.overlayFlash(pool, coreId, core, boss.coreUid);
      parts.clear();
    }
    pool.end();
    this.drawThermalFlak(world, alpha);
  }

  /**
   * Boss thermal flak warning / burn ring, centred on the SAME interpolated, pixel-snapped
   * boss anchor as the hull (the sim keeps `hazardOriginX/Y` synced to the boss), and drawn
   * on shaken `L5` so screen shake can never decouple the ring from the boss.
   */
  private drawThermalFlak(world: Readonly<WorldState>, alpha: number): void {
    const g = this.flakGraphics;
    g.clear();
    const boss = world.boss;
    if (!boss.active || (boss.hazardState !== 'warning' && boss.hazardState !== 'burning')) return;
    const hx = interpBossCoord(boss.x, boss.vx, alpha);
    const hy = interpBossCoord(boss.y, boss.vy, alpha);
    if (boss.hazardState === 'warning') {
      const hot = ((world.tick >> 2) & 1) === 0;
      g.circle(hx, hy, FLAK_WARNING_RING_R).stroke({
        width: 2,
        color: hot ? RUNTIME_COLORS.flakWarningHi.color : RUNTIME_COLORS.flakWarning.color,
        alpha: 0.9,
      });
    } else {
      g.circle(hx, hy, FLAK_BURN_RING_R).fill({ color: RUNTIME_COLORS.flakBurn.color, alpha: 0.16 });
      g.circle(hx, hy, FLAK_BURN_RING_R).stroke({ width: 2, color: RUNTIME_COLORS.flakBurn.color, alpha: 0.85 });
    }
  }

  /** Nearest drawn pilot to `(x, y)` → `aimX/aimY` scratch (no allocation). */
  private nearestPlayer(world: Readonly<WorldState>, x: number, y: number): boolean {
    let found = false;
    let bestD = Infinity;
    for (const p of world.players) {
      if (!isDrawnPilot(p)) continue;
      const px = fx(p.x);
      const py = fx(p.y);
      const d = (px - x) ** 2 + (py - y) ** 2;
      if (d < bestD) {
        bestD = d;
        this.aimX = px;
        this.aimY = py;
        found = true;
      }
    }
    return found;
  }

  // L3 players ───────────────────────────────────────────────────────
  private drawPlayers(world: Readonly<WorldState>, alpha: number, atlas: SpriteAtlas): void {
    const pool = this.playerPool;
    pool.begin();
    this.shipDrawn[0] = false;
    this.shipDrawn[1] = false;
    for (const p of world.players) {
      if (!isDrawnPilot(p)) continue;
      const x = fx(p.prevX + (p.x - p.prevX) * alpha);
      const y = fx(p.prevY + (p.y - p.prevY) * alpha);
      this.shipX[p.pilot] = x;
      this.shipY[p.pilot] = y;
      this.shipDrawn[p.pilot] = true;
      const dx = p.x - p.prevX;
      const bank = dx > 64 ? 'right' : dx < -64 ? 'left' : 'center';
      const id = `plane_p${p.pilot + 1}_${bank}` as SpriteId;
      const blink = p.iFrames > 0 && ((world.tick >> 2) & 1) === 1;
      if (p.loadout.wingman) {
        const pod: SpriteId = p.loadout.wingman.moduleId.includes('point_defense') ? 'drone_point_defense' : 'drone_flank';
        const bob = Math.round(Math.sin(((world.tick + p.pilot * 20) * 2 * Math.PI) / 60));
        const d = this.place(pool, atlas, pod, x - 15, y + 8 + bob);
        if (blink) d.alpha = 0.35;
      }
      const s = this.place(pool, atlas, id, x, y);
      if (blink) s.alpha = 0.35;
      this.drawWingtipPips(pool, p.weaponLevel, bank === 'left' ? -1 : bank === 'right' ? 1 : 0, s.position.x, s.position.y, blink);
      // Level-up white silhouette flash (6 ticks, reduced-flash aware).
      const fa = this.vfx.pilotFlashAlpha(p.pilot);
      if (fa > 0) {
        const t = this.flashTexture(id);
        if (t) {
          const f = pool.next(t);
          f.anchor.copyFrom(s.anchor);
          f.position.copyFrom(s.position);
          f.alpha = fa;
        }
      }
    }
    pool.end();
  }

  /** Crisp 1–2 px glowing wingtip power lights on L3 (Lv 2: 2, Lv 3: 4, Lv 4: gold wings). */
  private drawWingtipPips(pool: SpritePool, weaponLevel: number, bank: -1 | 0 | 1, x: number, y: number, blink: boolean): void {
    const pips = wingtipPips(weaponLevel, bank);
    if (pips.length === 0) return;
    const pulse = 0.5 + 0.5 * Math.sin((this.vfx.vfxTick * 2 * Math.PI) / 24);
    const hot = pulse > 0.7;
    for (const pip of pips) {
      const s = pool.next(Texture.WHITE);
      s.anchor.set(0, 0);
      s.position.set(x + pip.dx, y + pip.dy);
      s.width = pip.w;
      s.height = 1;
      s.tint = pip.gold
        ? hot
          ? RUNTIME_COLORS.wingGoldHi.color
          : RUNTIME_COLORS.wingGold.color
        : hot
          ? RUNTIME_COLORS.wingPipHi.color
          : RUNTIME_COLORS.wingPip.color;
      s.alpha = blink ? 0.35 : 0.75 + 0.25 * pulse;
    }
  }

  // L4 group-composited player fire ─────────────────────────────────
  private drawPlayerFire(world: Readonly<WorldState>, alpha: number, atlas: SpriteAtlas, app: Application): void {
    // Hit-stop freezes the sim (no shot motion), so sample at alpha 1: frozen shots never wobble.
    const shotAlpha = world.hitStopTicks > 0 ? 1 : alpha;
    const samples = samplePlayerShots(world.pools.playerShots, shotAlpha, this.shotSamples);
    // Muzzle flares share the same L4 RenderTexture (and coverage budget) as the shots.
    appendMuzzleSamples(this.vfx, world, shotAlpha, samples);
    this.coverageDirty = true;
    const pool = this.playerShotPool;
    pool.begin();
    for (const sample of samples) {
      const e = atlas.entry(sample.spriteId);
      const r = shotScreenRect(sample, e.width, e.height, e.anchorX, e.anchorY);
      if (r.width <= 0 || r.height <= 0) continue; // fully clipped behind the nose
      const s = pool.next(e.texture);
      s.anchor.set(0, 0);
      s.position.set(r.left, r.top);
      s.scale.set(r.width / e.width, r.height / e.height);
    }
    pool.end();

    // P1 + P2 shots live in the same 1.0-alpha RT; one composite at the group alpha.
    if (this.playerFireRT) {
      app.renderer.render({ container: this.playerFireContainer, target: this.playerFireRT, clear: true, clearColor: TRANSPARENT_CLEAR });
    }
    this.playerFireSprite.alpha = playerFireGroupAlpha(world.mode);

    if (this.coverageOverlay) this.getLastCoverageStats();
  }

  // L5 ───────────────────────────────────────────────────────────────
  private drawFxAndPickups(world: Readonly<WorldState>, alpha: number, atlas: SpriteAtlas): void {
    const pool = this.fxPool;
    const g = this.fxGraphics;
    pool.begin();
    g.clear();

    const scrollPx = this.scrollPxScratch;
    for (const e of this.vfx.explosions) {
      const frame = VfxSystem.explosionFrame(e);
      if (!frame) continue;
      const s = this.place(pool, atlas, frame, e.x, VfxSystem.explosionScreenY(e, scrollPx));
      s.scale.set(e.scale, e.scale);
    }
    for (const sp of this.vfx.sparks) {
      if (!sp.active) continue;
      const s = pool.next(Texture.WHITE);
      s.anchor.set(0, 0);
      s.position.set(Math.round(sp.x), Math.round(sp.y));
      s.width = sp.size;
      s.height = sp.size;
      s.tint = sp.color;
      s.alpha = Math.min(1, (sp.life / sp.maxLife) * 1.6);
    }

    for (const pk of world.pools.pickups) {
      if (!pk.active) continue;
      const px = fx(pk.x - pk.vx * (1 - alpha));
      const py = fx(pk.y - pk.vy * (1 - alpha));
      if (pk.kind === 'power') {
        // Subtle ±1 px bob + 2-frame gold glint so the `P` calls out to the player.
        const id: SpriteId = this.vfx.powerPickupGlint(pk.uid) ? 'pickup_p_glint' : 'pickup_p';
        this.place(pool, atlas, id, px, py + this.vfx.powerPickupBob(pk.uid));
        continue;
      }
      this.place(pool, atlas, PICKUP_SPRITES[pk.kind], px, py);
    }

    // Rescue Beacons: pulsing aura + countdown ring.
    for (const p of world.players) {
      const b = p.beacon;
      if (!b.active) continue;
      const bx = Math.round(fx(b.x));
      const by = Math.round(fx(b.y));
      const pulse = this.vfx.beaconPulse();
      g.circle(bx, by, 11 + Math.round(pulse * 3)).stroke({ width: 1, color: RUNTIME_COLORS.beaconRingDark.color, alpha: 0.35 + 0.35 * pulse });
      const frac = VfxSystem.beaconFraction(b.remainingTicks);
      if (frac > 0) {
        const start = -QUARTER_TURN;
        g.arc(bx, by, 14, start, start + frac * Math.PI * 2).stroke({ width: 2, color: RUNTIME_COLORS.beaconRing.color, alpha: 0.9 });
      }
      this.place(pool, atlas, ((this.vfx.vfxTick >> 3) & 1) === 0 ? 'rescue_beacon_0' : 'rescue_beacon_1', bx, by);
    }

    // Destructible Ordnance (above player fire, ice-white warhead, never magenta/amber).
    for (const b of world.pools.enemyBullets) {
      if (!b.active || b.ordnanceKind === 'none') continue;
      const id = ORDNANCE_SPRITES[b.ordnanceKind];
      const x = fx(b.x - b.vx * (1 - alpha));
      const y = fx(b.y - b.vy * (1 - alpha));
      const s = this.place(pool, atlas, id, x, y);
      const moving = b.vx !== 0 || b.vy !== 0;
      if (b.ordnanceKind !== 'mine' && moving) s.rotation = quantize16(faceVelocity(b.vx, b.vy));
      // Pulsing warhead highlight at the nose (forward = sprite +y rotated).
      const e = atlas.entry(id);
      const nose = b.ordnanceKind === 'mine' ? 0 : e.height / 2 - 3;
      const fwd = s.rotation + QUARTER_TURN;
      const pulse = this.vfx.warheadPulse(b.uid);
      const w = pool.next(Texture.WHITE);
      w.anchor.set(0.5, 0.5);
      w.position.set(Math.round(x + Math.cos(fwd) * nose), Math.round(y + Math.sin(fwd) * nose));
      w.width = 2;
      w.height = 2;
      w.tint = pulse > 0.75 ? RUNTIME_COLORS.warheadFlash.color : RUNTIME_COLORS.warheadPulse.color;
      w.alpha = 0.35 + 0.65 * pulse;
    }

    for (const r of this.vfx.rings) {
      if (!r.active) continue;
      if (r.kind === 'bomb') {
        const { radius, alpha: ra } = VfxSystem.ringState(r);
        g.circle(Math.round(r.x), Math.round(r.y), radius).stroke({ width: 3, color: RUNTIME_COLORS.bombRingWarm.color, alpha: ra * 0.6 });
        g.circle(Math.round(r.x), Math.round(r.y), Math.max(1, radius - 3)).stroke({ width: 1, color: RUNTIME_COLORS.bombRing.color, alpha: ra });
      } else if (r.kind !== 'shatter') {
        this.drawPowerRing(r);
      }
    }

    // Power callouts (POWER +1!, LEVEL UP!, MAX POWER!) live on L5: crisp outline, never above L6 bullets.
    for (const c of this.vfx.callouts) {
      if (!c.active || c.layer !== 'L5_ExplosionsPickups') continue;
      const s = pool.next(this.textTexture(c.text, c.color));
      s.position.set(Math.round(c.x), Math.round(c.y));
      s.alpha = Math.min(1, ((c.maxTicks - c.ageTicks) / c.maxTicks) * 3);
    }
    pool.end();

    this.bombFlash.visible = this.vfx.bombFlashAlpha > 0;
    this.bombFlash.alpha = this.vfx.bombFlashAlpha;
  }

  /** Gold `power_step`, emerald+gold `power_level`, staggered `power_max` and the pilot-following MAX aura. */
  private drawPowerRing(r: Readonly<RingFx>): void {
    if (r.delayTicks > 0) return;
    const g = this.fxGraphics;
    if (r.kind === 'power_aura') {
      if (r.pilot === -1) return;
      const p: 0 | 1 = r.pilot;
      if (!this.shipDrawn[p]) return;
      const x = Math.round(this.shipX[p]);
      const y = Math.round(this.shipY[p]);
      const pulse = this.vfx.auraPulse();
      const fade = Math.min(1, (r.maxTicks - r.ageTicks) / 15);
      g.circle(x, y, r.maxRadius + (pulse > 0.75 ? 1 : 0)).stroke({ width: 1, color: r.color, alpha: (0.3 + 0.4 * pulse) * fade });
      return;
    }
    const { radius, alpha: ra } = VfxSystem.ringState(r);
    const x = Math.round(r.x);
    const y = Math.round(r.y);
    const width = r.kind === 'power_step' ? 1 : 2;
    g.circle(x, y, radius).stroke({ width, color: r.color, alpha: ra * 0.85 });
    if (r.kind !== 'power_step') {
      g.circle(x, y, Math.max(1, radius - 3)).stroke({ width: 1, color: RUNTIME_COLORS.powerRingHi.color, alpha: ra * 0.5 });
    }
  }

  // L6 ───────────────────────────────────────────────────────────────
  private drawEnemyBullets(world: Readonly<WorldState>, alpha: number, atlas: SpriteAtlas): void {
    const pool = this.bulletPool;
    pool.begin();
    const hc = this.a11y.useHighContrastBullets(this.settings.colorBlindMode) ? 1 : 0;
    for (const b of world.pools.enemyBullets) {
      if (!b.active || b.ordnanceKind !== 'none') continue;
      const id = BULLET_SPRITES[b.shape][hc];
      const s = this.place(pool, atlas, id, fx(b.x - b.vx * (1 - alpha)), fx(b.y - b.vy * (1 - alpha)));
      if (b.shape === 'needle') {
        s.rotation = b.vx !== 0 || b.vy !== 0 ? faceVelocity(b.vx, b.vy) : (b.angleAng / 1024) * Math.PI * 2 - QUARTER_TURN;
      }
      if (b.telegraphTicks > 0) s.alpha = ((world.tick >> 1) & 1) === 0 ? 0.55 : 0.3;
    }
    pool.end();
  }

  // L7 ───────────────────────────────────────────────────────────────
  private drawHitboxes(world: Readonly<WorldState>, alpha: number, atlas: SpriteAtlas): void {
    const pool = this.hitboxPool;
    const g = this.hitboxGraphics;
    pool.begin();
    g.clear();
    for (const p of world.players) {
      if (!isDrawnPilot(p)) continue;
      const x = Math.round(fx(p.prevX + (p.x - p.prevX) * alpha));
      const y = Math.round(fx(p.prevY + (p.y - p.prevY) * alpha));
      const focus = (p.prevInputMask & INPUT_BIT.FOCUS) !== 0;
      if (p.shieldCharges > 0) {
        g.circle(x, y, 13).stroke({ width: 1, color: RUNTIME_COLORS.shieldHalo.color, alpha: 0.55 });
        if (p.shieldCharges > 1) g.circle(x, y, 15).stroke({ width: 1, color: RUNTIME_COLORS.shieldHalo.color, alpha: 0.3 });
      }
      if (focus) {
        const ring = this.place(pool, atlas, 'graze_ring', x, y);
        ring.alpha = 0.35;
      }
      if (focus || this.settings.alwaysShowHitbox) {
        this.place(pool, atlas, p.pilot === 0 ? 'hitbox_p1' : 'hitbox_p2', x, y);
      }
    }
    pool.end();
  }

  // L8 ───────────────────────────────────────────────────────────────
  private drawHud(frame: RenderFrameInput): void {
    const pool = this.hudPool;
    const g = this.hudGraphics;
    pool.begin();
    g.clear();
    for (const r of this.vfx.rings) {
      if (!r.active || r.kind !== 'shatter') continue;
      const { radius, alpha: ra } = VfxSystem.ringState(r);
      g.circle(Math.round(r.x), Math.round(r.y), radius).stroke({ width: 2, color: RUNTIME_COLORS.shatterRing.color, alpha: ra * 0.8 });
      g.circle(Math.round(r.x), Math.round(r.y), Math.max(1, radius - 2)).stroke({ width: 1, color: RUNTIME_COLORS.shatterCore.color, alpha: ra });
    }
    for (const c of this.vfx.callouts) {
      if (!c.active || c.layer !== 'L8_InWorldHUD') continue;
      if (c.banner && ((c.ageTicks >> 3) & 1) === 1) continue;
      const s = pool.next(this.textTexture(c.text, c.color));
      s.position.set(Math.round(c.x), Math.round(c.y));
      const fade = c.banner ? 1 : Math.min(1, ((c.maxTicks - c.ageTicks) / c.maxTicks) * 3);
      s.alpha = fade;
    }
    if (this.coverageOverlay) {
      const cov = this.lastCoverage;
      const text = `COV ${(cov.coverageRatio * 100).toFixed(1)}% ${cov.coveredPx}`;
      const s = pool.next(this.textTexture(text, RUNTIME_COLORS.debugReadout.color));
      s.anchor.set(1, 0);
      s.position.set(PLAYFIELD_W - 2, 2);
    }
    this.latencyMarker.visible = this.latencyMarkerEnabled && frame.inputFrame === true;
    pool.end();
  }

  // ───────────────────────────── teardown ─────────────────────────────

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
    this.a11y.destroy();
    const app = this.app;
    this.app = null;
    if (app) {
      app.stage.removeChild(this.root);
    }
    this.playerFireSprite.texture = Texture.EMPTY;
    this.playerFireRT?.destroy(true);
    this.playerFireRT = null;
    this.root.destroy({ children: true });
    this.playerFireContainer.destroy({ children: true });
    for (const t of this.flashTextures.values()) t.destroy(true);
    this.flashTextures.clear();
    for (const t of this.textTextures.values()) t.destroy(true);
    this.textTextures.clear();
    this.atlas?.destroy();
    this.atlas = null;
    app?.destroy({ removeView: true }, { children: true });
  }
}

function isDrawnPilot(p: Readonly<PlayerState>): boolean {
  return p.active && (p.status === 'Alive' || p.status === 'PendingDeathbomb');
}
