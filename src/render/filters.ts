/**
 * Render accessibility filters (CORE_DESIGN §8 accessibility contract).
 *
 * - Colour-blind / high-contrast `ColorMatrixFilter` is applied ONLY to `L0_Terrain..L5_ExplosionsPickups`.
 *   `L6_EnemyBullets` and `L7_PlayerHitboxes` (and the HUD) are NEVER filtered, so enemy bullets keep
 *   their reserved magenta band and stay razor-sharp regardless of the player's settings.
 * - Pure helpers (shake multiplier, bomb flash alpha, HC bullets, terrain dim tint) are side-effect free.
 */
import { ColorMatrixFilter, type Container, type Filter } from 'pixi.js';
import type { CrtMode, DisplayScaleMode, GraphicsQuality } from '@content/display';
import { COLOR_BLIND_MATRICES, RENDER_LAYERS, type ColorMatrix, type RenderLayerId } from '@render/palette';

export type ColorBlindMode = 'off' | 'deuteranopia' | 'protanopia' | 'tritanopia' | 'high_contrast';
export type ScreenShakeMode = 'full' | 'reduced' | 'off';

export interface RenderAccessibilitySettings {
  alwaysShowHitbox: boolean;
  screenShake: ScreenShakeMode;
  reducedFlash: boolean;
  playerFireOpacity?: number;
  colorBlindMode: ColorBlindMode;
  audioAlertBanners: boolean;
  graphicsQuality?: GraphicsQuality;
  displayScaleMode?: DisplayScaleMode;
  /** c1: optional CRT / scanline present pass (D12); default `'off'`. */
  crtMode?: CrtMode;
}

export const DEFAULT_RENDER_ACCESSIBILITY: Readonly<RenderAccessibilitySettings> = {
  alwaysShowHitbox: false,
  screenShake: 'full',
  reducedFlash: false,
  playerFireOpacity: 1,
  colorBlindMode: 'off',
  audioAlertBanners: false,
  graphicsQuality: 'auto',
  displayScaleMode: 'auto',
  crtMode: 'off', // c1
};

/** Layers that may receive the accessibility colour matrix (bottom → top). */
export const FILTERED_LAYERS = [
  'L0_Terrain',
  'L1_GroundFX',
  'L2_GroundUnits',
  'L3_AirUnits',
  'L4_PlayerFire',
  'L5_ExplosionsPickups',
] as const satisfies readonly RenderLayerId[];
export type FilteredLayerId = (typeof FILTERED_LAYERS)[number];

/** Layers that must never be touched by accessibility colour filters. */
export const UNFILTERED_LAYERS: readonly RenderLayerId[] = RENDER_LAYERS.filter(
  (id) => !(FILTERED_LAYERS as readonly RenderLayerId[]).includes(id),
);

export function isFilteredLayer(id: RenderLayerId): id is FilteredLayerId {
  return (FILTERED_LAYERS as readonly RenderLayerId[]).includes(id);
}

/** Uniform contrast boost around mid-grey. Affine with equal gain per channel ⇒ hue-preserving (Palette Law safe). */
const HIGH_CONTRAST_GAIN = 1.3;
const HIGH_CONTRAST_OFFSET = (1 - HIGH_CONTRAST_GAIN) / 2;
export const HIGH_CONTRAST_MATRIX: ColorMatrix = [
  HIGH_CONTRAST_GAIN, 0, 0, 0, HIGH_CONTRAST_OFFSET,
  0, HIGH_CONTRAST_GAIN, 0, 0, HIGH_CONTRAST_OFFSET,
  0, 0, HIGH_CONTRAST_GAIN, 0, HIGH_CONTRAST_OFFSET,
  0, 0, 0, 1, 0,
];

/** The 4×5 matrix for a mode, or `null` when no filter should be attached. */
export function getColorMatrixForMode(mode: ColorBlindMode): ColorMatrix | null {
  switch (mode) {
    case 'off':
      return null;
    case 'high_contrast':
      return HIGH_CONTRAST_MATRIX;
    default:
      return COLOR_BLIND_MATRICES[mode];
  }
}

export function getShakeMultiplier(mode: ScreenShakeMode): 1.0 | 0.25 | 0.0 {
  return mode === 'full' ? 1.0 : mode === 'reduced' ? 0.25 : 0.0;
}

export function getBombFlashMaxAlpha(reducedFlash: boolean): 0.15 | 0.55 {
  return reducedFlash ? 0.15 : 0.55;
}

export function useHighContrastBullets(mode: ColorBlindMode): boolean {
  return mode === 'high_contrast';
}

export function getTerrainDimTint(mode: ColorBlindMode): 0xcccccc | 0xffffff {
  return mode === 'high_contrast' ? 0xcccccc : 0xffffff;
}

/** Minimal structural view of a Pixi v8 container's filter slot (lets tests pass plain objects). */
export interface FilterSlot {
  get filters(): readonly Filter[] | null | undefined;
  set filters(value: Filter | Filter[] | null | undefined);
}

export type AccessibilityLayerMap = Partial<Record<RenderLayerId, Container | FilterSlot>>;

export interface AccessibilityFilterController {
  /** Bind the stage layers. Unfiltered layers (L6+) in the map are recorded but never modified. */
  attach(layers: AccessibilityLayerMap): void;
  /** Apply (or update) the full settings block. Idempotent. */
  apply(settings: Readonly<RenderAccessibilitySettings>): void;
  /** Switch only the colour mode. */
  setColorBlindMode(mode: ColorBlindMode): void;
  /** Remove our filter from every attached layer and forget them. Foreign filters are preserved. */
  detach(): void;
  /** Release the GPU filter. */
  destroy(): void;
  readonly colorBlindMode: ColorBlindMode;
  /** The shared filter instance (null until a non-`off` mode is first applied). */
  readonly filter: ColorMatrixFilter | null;
  getShakeMultiplier(mode?: ScreenShakeMode): 1.0 | 0.25 | 0.0;
  getBombFlashMaxAlpha(reducedFlash?: boolean): 0.15 | 0.55;
  useHighContrastBullets(mode?: ColorBlindMode): boolean;
  getTerrainDimTint(mode?: ColorBlindMode): 0xcccccc | 0xffffff;
}

export function createAccessibilityFilterController(
  initial: Readonly<RenderAccessibilitySettings> = DEFAULT_RENDER_ACCESSIBILITY,
): AccessibilityFilterController {
  let settings: RenderAccessibilitySettings = { ...initial };
  let filter: ColorMatrixFilter | null = null;
  let layers: Partial<Record<FilteredLayerId, FilterSlot>> = {};

  const ensureFilter = (): ColorMatrixFilter => {
    filter ??= new ColorMatrixFilter({ resolution: 1, antialias: false, padding: 0 });
    filter.resolution = 1;
    filter.antialias = 'off';
    filter.padding = 0;
    return filter;
  };

  const stripOurs = (slot: FilterSlot): void => {
    if (!filter) return;
    const current = slot.filters ?? [];
    if (!current.includes(filter)) return;
    const rest = current.filter((f) => f !== filter);
    slot.filters = rest.length > 0 ? rest : null;
  };

  const addOurs = (slot: FilterSlot, f: ColorMatrixFilter): void => {
    const current = slot.filters ?? [];
    if (current.includes(f)) return;
    slot.filters = [...current, f];
  };

  const sync = (): void => {
    const matrix = getColorMatrixForMode(settings.colorBlindMode);
    if (matrix === null) {
      for (const id of FILTERED_LAYERS) {
        const slot = layers[id];
        if (slot) stripOurs(slot);
      }
      return;
    }
    const f = ensureFilter();
    f.matrix = [...matrix] as ColorMatrixFilter['matrix'];
    for (const id of FILTERED_LAYERS) {
      const slot = layers[id];
      if (slot) addOurs(slot, f);
    }
  };

  const detach = (): void => {
    for (const id of FILTERED_LAYERS) {
      const slot = layers[id];
      if (slot) stripOurs(slot);
    }
    layers = {};
  };

  return {
    attach(map) {
      detach();
      const next: Partial<Record<FilteredLayerId, FilterSlot>> = {};
      for (const id of FILTERED_LAYERS) {
        const slot = map[id];
        if (slot) next[id] = slot as FilterSlot;
      }
      layers = next;
      sync();
    },
    apply(next) {
      settings = { ...next };
      sync();
    },
    setColorBlindMode(mode) {
      settings = { ...settings, colorBlindMode: mode };
      sync();
    },
    detach,
    destroy() {
      detach();
      filter?.destroy();
      filter = null;
    },
    get colorBlindMode() {
      return settings.colorBlindMode;
    },
    get filter() {
      return filter;
    },
    getShakeMultiplier: (mode = settings.screenShake) => getShakeMultiplier(mode),
    getBombFlashMaxAlpha: (reducedFlash = settings.reducedFlash) => getBombFlashMaxAlpha(reducedFlash),
    useHighContrastBullets: (mode = settings.colorBlindMode) => useHighContrastBullets(mode),
    getTerrainDimTint: (mode = settings.colorBlindMode) => getTerrainDimTint(mode),
  };
}
