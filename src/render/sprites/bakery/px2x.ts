/**
 * Fire Sharker v0.3 — Native 2× Hi-Bit Triple-Buffer Pixel-Art Bakery Toolkit (`Px2x`).
 *
 * ZERO PixiJS / DOM imports — pure deterministic typed-array canvas safe for headless Vitest.
 *
 * Every v0.3 2× sprite is painted into three synchronized buffers:
 *  1. `rgba`         — straight-alpha RGBA8 albedo (Palette-Law audited raw & post-CVD)
 *  2. `normalRgba`   — tangent-space normal map RGBA8 compiled from analytical primitive normals
 *                      + 3×3 Sobel height gradients
 *  3. `emissiveRgba` — optional straight-alpha emissive mask for cockpits, engines, reactors, cores
 *
 * **Bake-Time Normal-to-Ramp Shading (Anti-Flatness Core):**
 * Instead of flat color fills, geometric primitives (`bevelPlate`, `dome`, `cylinder`, `wingFoil`,
 * `shadePoly`) record both height and exact surface normals and map directional top-left key light
 * + cool rim fill + subtle Bayer ordered dithering onto **audited hue-shifted material ramps**
 * (`MaterialRamp`), giving crisp 32-bit arcade volume even in `'retro'` mode with zero forbidden-band drift!
 */
import type { RenderLayerId } from '../../palette';

export type Pt2 = readonly [number, number];

/** Ordered material colour ramp: index 0 = deepest shadow → last index = specular highlight. */
export type MaterialRamp = readonly number[];

/** Pure baked output buffer returned by modular Wave 2 sub-bakers (matches `RawBakedSprite`). */
/** Options controlling optional CPU normal generation & sprite subset filtering during baking. */
export interface BakeOptions {
  /** Generate CPU tangent-space `normalRgba` (default `true` for direct sub-baker calls & unit audits; `false` at runtime). */
  readonly includeNormals?: boolean;
  /** Include legacy `tile_s1_*` fallback tiles in `bakeTerrainAndFxSprites2x` (default `true`; `false` at runtime). */
  readonly includeFallbackTiles?: boolean;
  /** Optional allowlist of sprite IDs to bake (skips painting excluded sprites for fast cold-boot / lazy packs). */
  readonly onlyIds?: ReadonlySet<string>;
  /** Optional denylist of sprite IDs to skip baking. */
  readonly excludeIds?: ReadonlySet<string>;
}

/** Resolve whether a sprite on `layer` should generate tangent-space `normalRgba`. */
export function shouldBakeNormals(layer: RenderLayerId, includeNormals = true): boolean {
  if (!includeNormals) return false;
  return layer === 'L0_Terrain' || layer === 'L1_GroundFX' || layer === 'L2_GroundUnits' || layer === 'L3_AirUnits';
}

export interface BakedSprite2x {
  readonly id: string;
  readonly width: number;
  readonly height: number;
  readonly pixelScale: 1 | 2;
  readonly anchorX: number;
  readonly anchorY: number;
  readonly layer: RenderLayerId;
  readonly rgba: Uint8ClampedArray;
  readonly normalRgba?: Uint8ClampedArray;
  readonly emissiveRgba?: Uint8ClampedArray;
}

/** Top-left directional key light vector (normalized). */
const KEY_X = -0.56;
const KEY_Y = -0.68;
const KEY_Z = 0.4737;

/** Subtle bottom-right rim fill for military steel separation. */
const RIM_X = 0.52;
const RIM_Y = 0.62;
const RIM_Z = 0.5875;

/** Precomputed normalized half-vector between view (0,0,1) and key light. */
const HALF_LEN = Math.sqrt(KEY_X * KEY_X + KEY_Y * KEY_Y + (KEY_Z + 1) * (KEY_Z + 1));
const HALF_X = KEY_X / HALF_LEN;
const HALF_Y = KEY_Y / HALF_LEN;
const HALF_Z = (KEY_Z + 1) / HALF_LEN;

const BAYER4: readonly number[] = [
  0 / 16, 8 / 16, 2 / 16, 10 / 16,
  12 / 16, 4 / 16, 14 / 16, 6 / 16,
  3 / 16, 11 / 16, 1 / 16, 9 / 16,
  15 / 16, 7 / 16, 13 / 16, 5 / 16,
];

export function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

export function hash2d(x: number, y: number, seed = 0): number {
  let h = Math.imul((x | 0) ^ 0x27d4eb2d ^ seed, 0x165667b1) ^ Math.imul((y | 0) ^ 0x9e3779b9, 0x85ebca77);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  h ^= h >>> 12;
  return (h >>> 0) / 0x1_0000_0000;
}

export function bayer4(x: number, y: number): number {
  return BAYER4[(((y & 3) << 2) | (x & 3)) & 15]!;
}

/** Evaluate directional key + rim normal intensity in `[0, 1]`. */
export function shadeNormal(nx: number, ny: number, nz: number, specPower = 0): number {
  const len = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1;
  const inv = 1 / len;
  const ux = nx * inv;
  const uy = ny * inv;
  const uz = nz * inv;
  const ndl = ux * KEY_X + uy * KEY_Y + uz * KEY_Z;
  const rim = ux * RIM_X + uy * RIM_Y + uz * RIM_Z;
  let lum = 0.1 + (ndl > 0 ? ndl * 0.8 : 0) + (rim > 0 ? rim * 0.14 : 0);
  if (specPower > 0) {
    const ndh = ux * HALF_X + uy * HALF_Y + uz * HALF_Z;
    if (ndh > 0) lum += Math.pow(ndh, specPower) * 0.32;
  }
  return lum < 0 ? 0 : lum > 1 ? 1 : lum;
}

/** Map normalized shade `[0, 1]` onto an audited `MaterialRamp` using subtle Bayer dithering. */
export function pickRampHex(ramp: MaterialRamp, shade01: number, x: number, y: number, dither = 0.25): number {
  const last = ramp.length - 1;
  if (last <= 0) return ramp[0] ?? 0;
  const scaled = clamp(shade01, 0, 1) * last;
  const lo = Math.floor(scaled);
  const hi = Math.min(last, lo + 1);
  const frac = scaled - lo;
  const threshold = 0.5 + (bayer4(x, y) - 0.5) * dither;
  return ramp[frac > threshold ? hi : lo]!;
}

const EMPTY_F32 = new Float32Array(0);
const EMPTY_U8 = new Uint8Array(0);

function sortScanlineXs(xs: number[]): void {
  const len = xs.length;
  if (len <= 1) return;
  if (len === 2) {
    if (xs[0]! > xs[1]!) {
      const t = xs[0]!;
      xs[0] = xs[1]!;
      xs[1] = t;
    }
    return;
  }
  for (let i = 1; i < len; i++) {
    const v = xs[i]!;
    let j = i - 1;
    while (j >= 0 && xs[j]! > v) {
      xs[j + 1] = xs[j]!;
      j--;
    }
    xs[j + 1] = v;
  }
}

export class Px2x {
  readonly rgba: Uint8ClampedArray;
  readonly height: Float32Array;
  readonly nx: Float32Array;
  readonly ny: Float32Array;
  readonly nz: Float32Array;
  /** Bitmask: 1 = analytical normal explicitly written (don't overwrite with Sobel). */
  private readonly hasAnalyticNormal: Uint8Array;
  private readonly trackNormals: boolean;
  private _emissiveRgba: Uint8ClampedArray | null = null;
  private emissiveDirty = false;

  constructor(
    readonly w: number,
    readonly h: number,
    trackNormals = true,
  ) {
    const n = w * h;
    this.rgba = new Uint8ClampedArray(n * 4);
    this.trackNormals = trackNormals;
    if (trackNormals) {
      this.height = new Float32Array(n);
      this.nx = new Float32Array(n);
      this.ny = new Float32Array(n);
      this.nz = new Float32Array(n);
      this.hasAnalyticNormal = new Uint8Array(n);
      this.nz.fill(1);
    } else {
      this.height = EMPTY_F32;
      this.nx = EMPTY_F32;
      this.ny = EMPTY_F32;
      this.nz = EMPTY_F32;
      this.hasAnalyticNormal = EMPTY_U8;
    }
  }

  get emissiveRgba(): Uint8ClampedArray {
    if (!this._emissiveRgba) {
      this._emissiveRgba = new Uint8ClampedArray(this.w * this.h * 4);
    }
    return this._emissiveRgba;
  }

  inBounds(x: number, y: number): boolean {
    return x >= 0 && y >= 0 && x < this.w && y < this.h;
  }

  /** Set raw pixel colour + optional height & analytical normal. */
  set(
    x: number,
    y: number,
    hex: number,
    alpha = 255,
    hVal?: number,
    nx?: number,
    ny?: number,
    nz?: number,
  ): void {
    const ix = Math.round(x);
    const iy = Math.round(y);
    if (!this.inBounds(ix, iy)) return;
    const p = iy * this.w + ix;
    const o = p * 4;
    this.rgba[o] = (hex >>> 16) & 255;
    this.rgba[o + 1] = (hex >>> 8) & 255;
    this.rgba[o + 2] = hex & 255;
    this.rgba[o + 3] = alpha <= 0 ? 0 : alpha >= 255 ? 255 : Math.round(alpha);
    if (!this.trackNormals) return;
    if (hVal !== undefined) this.height[p] = clamp(hVal, 0, 1);
    if (nx !== undefined && ny !== undefined && nz !== undefined) {
      const inv = 1 / (Math.sqrt(nx * nx + ny * ny + nz * nz) || 1);
      this.nx[p] = nx * inv;
      this.ny[p] = ny * inv;
      this.nz[p] = nz * inv;
      this.hasAnalyticNormal[p] = 1;
    } else {
      // Clear stale analytic normals when flat/height-only primitives (`rect`, `panelSeam`, `line`) overwrite a plate
      this.hasAnalyticNormal[p] = 0;
    }
  }

  /** Set a pixel by evaluating bake-time normal-to-ramp shading directly! */
  setShaded(
    x: number,
    y: number,
    ramp: MaterialRamp,
    nx: number,
    ny: number,
    nz: number,
    hVal = 0.5,
    specPower = 0,
    dither = 0.28,
    alpha = 255,
  ): void {
    const ix = Math.round(x);
    const iy = Math.round(y);
    if (ix < 0 || iy < 0 || ix >= this.w || iy >= this.h) return;
    const inv = 1 / (Math.sqrt(nx * nx + ny * ny + nz * nz) || 1);
    const ux = nx * inv;
    const uy = ny * inv;
    const uz = nz * inv;
    const ndl = ux * KEY_X + uy * KEY_Y + uz * KEY_Z;
    const rim = ux * RIM_X + uy * RIM_Y + uz * RIM_Z;
    let lum = 0.1 + (ndl > 0 ? ndl * 0.8 : 0) + (rim > 0 ? rim * 0.14 : 0);
    if (specPower > 0) {
      const ndh = ux * HALF_X + uy * HALF_Y + uz * HALF_Z;
      if (ndh > 0) lum += Math.pow(ndh, specPower) * 0.32;
    }
    const hex = pickRampHex(ramp, lum < 0 ? 0 : lum > 1 ? 1 : lum, ix, iy, dither);
    const p = iy * this.w + ix;
    const o = p * 4;
    this.rgba[o] = (hex >>> 16) & 255;
    this.rgba[o + 1] = (hex >>> 8) & 255;
    this.rgba[o + 2] = hex & 255;
    this.rgba[o + 3] = alpha <= 0 ? 0 : alpha >= 255 ? 255 : Math.round(alpha);
    if (!this.trackNormals) return;
    this.height[p] = hVal < 0 ? 0 : hVal > 1 ? 1 : hVal;
    this.nx[p] = ux;
    this.ny[p] = uy;
    this.nz[p] = uz;
    this.hasAnalyticNormal[p] = 1;
  }

  /** Paint emissive glow pixel (for cockpits, engines, reactors, energy cores). */
  setEmissive(x: number, y: number, hex: number, alpha = 255): void {
    const ix = Math.round(x);
    const iy = Math.round(y);
    if (!this.inBounds(ix, iy)) return;
    const em = this.emissiveRgba;
    const o = (iy * this.w + ix) * 4;
    const clampedAlpha = Math.max(0, Math.min(255, Math.round(alpha)));
    em[o] = (hex >>> 16) & 255;
    em[o + 1] = (hex >>> 8) & 255;
    em[o + 2] = hex & 255;
    em[o + 3] = clampedAlpha;
    if (clampedAlpha > 0) this.emissiveDirty = true;
  }

  alphaAt(x: number, y: number): number {
    if (!this.inBounds(x, y)) return 0;
    return this.rgba[(y * this.w + x) * 4 + 3] ?? 0;
  }

  clear(x: number, y: number): void {
    const ix = Math.round(x);
    const iy = Math.round(y);
    if (!this.inBounds(ix, iy)) return;
    const p = iy * this.w + ix;
    const o = p * 4;
    this.rgba[o] = 0;
    this.rgba[o + 1] = 0;
    this.rgba[o + 2] = 0;
    this.rgba[o + 3] = 0;
    if (this.trackNormals) {
      this.height[p] = 0;
      this.hasAnalyticNormal[p] = 0;
    }
    if (this._emissiveRgba) this._emissiveRgba[o + 3] = 0;
  }

  /** Solid flat rectangle (with optional height). */
  rect(x: number, y: number, w: number, h: number, hex: number, alpha = 255, hVal = 0.5): void {
    const x0 = Math.max(0, Math.round(x));
    const y0 = Math.max(0, Math.round(y));
    const x1 = Math.min(this.w, Math.round(x + w));
    const y1 = Math.min(this.h, Math.round(y + h));
    if (x0 >= x1 || y0 >= y1) return;
    const r = (hex >>> 16) & 255;
    const g = (hex >>> 8) & 255;
    const b = hex & 255;
    const a = alpha <= 0 ? 0 : alpha >= 255 ? 255 : Math.round(alpha);
    const rgba = this.rgba;
    const stride = this.w;
    if (!this.trackNormals) {
      for (let yy = y0; yy < y1; yy++) {
        let o = (yy * stride + x0) * 4;
        for (let xx = x0; xx < x1; xx++) {
          rgba[o] = r;
          rgba[o + 1] = g;
          rgba[o + 2] = b;
          rgba[o + 3] = a;
          o += 4;
        }
      }
      return;
    }
    const ch = clamp(hVal, 0, 1);
    const height = this.height;
    const hasAnalytic = this.hasAnalyticNormal;
    for (let yy = y0; yy < y1; yy++) {
      let p = yy * stride + x0;
      let o = p * 4;
      for (let xx = x0; xx < x1; xx++) {
        rgba[o] = r;
        rgba[o + 1] = g;
        rgba[o + 2] = b;
        rgba[o + 3] = a;
        height[p] = ch;
        hasAnalytic[p] = 0;
        p++;
        o += 4;
      }
    }
  }

  /** Beveled armored plate with 45° chamfered normal rims and bake-time directional shading. */
  bevelPlate(
    x: number,
    y: number,
    w: number,
    h: number,
    ramp: MaterialRamp,
    bevel = 3,
    baseHeight = 0.6,
    specPower = 12,
  ): void {
    const x0 = Math.round(x);
    const y0 = Math.round(y);
    const x1 = Math.round(x + w);
    const y1 = Math.round(y + h);
    const b = Math.max(1, bevel);
    for (let yy = y0; yy < y1; yy++) {
      for (let xx = x0; xx < x1; xx++) {
        if (!this.inBounds(xx, yy)) continue;
        const dl = xx - x0;
        const dr = x1 - 1 - xx;
        const dt = yy - y0;
        const db = y1 - 1 - yy;
        let nx = 0;
        let ny = 0;
        if (dl < b) nx -= (b - dl) / b;
        if (dr < b) nx += (b - dr) / b;
        if (dt < b) ny -= (b - dt) / b;
        if (db < b) ny += (b - db) / b;
        // Gentle crowned armor camber across plate interior
        const cx = (xx - (x0 + x1 - 1) * 0.5) / Math.max(1, w * 0.5);
        const cy = (yy - (y0 + y1 - 1) * 0.5) / Math.max(1, h * 0.5);
        nx = nx * 0.78 + cx * 0.16;
        ny = ny * 0.78 + cy * 0.16;
        const edgeDist = Math.min(dl, dr, dt, db);
        const hVal = clamp(baseHeight * (0.65 + 0.35 * Math.min(1, edgeDist / b)), 0, 1);
        this.setShaded(xx, yy, ramp, nx, ny, 0.72, hVal, specPower);
      }
    }
  }

  /** Analytical hemisphere dome (turret cupolas, canopies, engine spinners, boss reactor rings). */
  dome(
    cx: number,
    cy: number,
    rx: number,
    ry: number,
    ramp: MaterialRamp,
    baseHeight = 0.75,
    specPower = 18,
    emissiveHex?: number,
  ): void {
    const x0 = Math.max(0, Math.floor(cx - rx - 1));
    const y0 = Math.max(0, Math.floor(cy - ry - 1));
    const x1 = Math.min(this.w - 1, Math.ceil(cx + rx + 1));
    const y1 = Math.min(this.h - 1, Math.ceil(cy + ry + 1));
    for (let yy = y0; yy <= y1; yy++) {
      const dy = (yy - cy) / Math.max(0.5, ry);
      for (let xx = x0; xx <= x1; xx++) {
        const dx = (xx - cx) / Math.max(0.5, rx);
        const r2 = dx * dx + dy * dy;
        if (r2 > 1) continue;
        const nz = Math.sqrt(Math.max(0.02, 1 - r2));
        this.setShaded(xx, yy, ramp, dx * 0.9, dy * 0.9, nz, clamp(baseHeight * nz + 0.15, 0, 1), specPower);
        if (emissiveHex !== undefined && r2 < 0.75) {
          this.setEmissive(xx, yy, emissiveHex, Math.round((1 - r2) * 240));
        }
      }
    }
  }

  /** Analytical vertical or horizontal cylinder (gun barrels, fuselages, fuel tanks, blimp hulls). */
  cylinder(
    x: number,
    y: number,
    w: number,
    h: number,
    axis: 'vertical' | 'horizontal',
    ramp: MaterialRamp,
    baseHeight = 0.7,
    specPower = 16,
  ): void {
    const x0 = Math.round(x);
    const y0 = Math.round(y);
    const x1 = Math.round(x + w);
    const y1 = Math.round(y + h);
    for (let yy = y0; yy < y1; yy++) {
      for (let xx = x0; xx < x1; xx++) {
        if (!this.inBounds(xx, yy)) continue;
        let nx = 0;
        let ny = 0;
        let nz = 1;
        if (axis === 'vertical') {
          const u = ((xx - x0 + 0.5) / Math.max(1, w)) * 2 - 1;
          nx = clamp(u * 0.92, -0.95, 0.95);
          const v = ((yy - y0 + 0.5) / Math.max(1, h)) * 2 - 1;
          ny = Math.abs(v) > 0.8 ? Math.sign(v) * 0.35 : 0;
          nz = Math.sqrt(Math.max(0.08, 1 - nx * nx));
        } else {
          const v = ((yy - y0 + 0.5) / Math.max(1, h)) * 2 - 1;
          ny = clamp(v * 0.92, -0.95, 0.95);
          const u = ((xx - x0 + 0.5) / Math.max(1, w)) * 2 - 1;
          nx = Math.abs(u) > 0.8 ? Math.sign(u) * 0.35 : 0;
          nz = Math.sqrt(Math.max(0.08, 1 - ny * ny));
        }
        this.setShaded(xx, yy, ramp, nx, ny, nz, clamp(baseHeight * nz + 0.15, 0, 1), specPower);
      }
    }
  }

  /**
   * Scanline-filled polygon with bake-time airfoil/hull normal shading (supports banking roll tilt!).
   * `rollTilt` in `[-1, +1]` tilts surface normals left/right so banked warbird wings catch sun cleanly.
   */
  shadePoly(
    pts: readonly Pt2[],
    ramp: MaterialRamp,
    opts?: {
      readonly rollTilt?: number;
      readonly baseHeight?: number;
      readonly specPower?: number;
      readonly camberX?: number;
      readonly camberY?: number;
    },
  ): void {
    if (pts.length < 3) return;
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const [px, py] of pts) {
      if (px < minX) minX = px;
      if (px > maxX) maxX = px;
      if (py < minY) minY = py;
      if (py > maxY) maxY = py;
    }
    const y0 = Math.max(0, Math.floor(minY));
    const y1 = Math.min(this.h - 1, Math.ceil(maxY));
    const cx = (minX + maxX) * 0.5;
    const cy = (minY + maxY) * 0.5;
    const rx = Math.max(1, (maxX - minX) * 0.5);
    const ry = Math.max(1, (maxY - minY) * 0.5);
    const roll = opts?.rollTilt ?? 0;
    const camberX = opts?.camberX ?? 0.55;
    const camberY = opts?.camberY ?? 0.38;
    const baseH = opts?.baseHeight ?? 0.65;
    const spec = opts?.specPower ?? 14;

    const xs: number[] = [];
    for (let y = y0; y <= y1; y++) {
      xs.length = 0;
      const sy = y + 0.5;
      for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
        const [x1, yA] = pts[i]!;
        const [x2, yB] = pts[j]!;
        if ((yA <= sy && yB > sy) || (yB <= sy && yA > sy)) {
          xs.push(x1 + ((sy - yA) * (x2 - x1)) / (yB - yA));
        }
      }
      sortScanlineXs(xs);
      for (let k = 0; k + 1 < xs.length; k += 2) {
        const lx = Math.max(0, Math.ceil(xs[k]! - 0.5));
        const rxEnd = Math.min(this.w - 1, Math.floor(xs[k + 1]! - 0.5));
        for (let x = lx; x <= rxEnd; x++) {
          const ux = clamp((x - cx) / rx, -1, 1);
          const uy = clamp((y - cy) / ry, -1, 1);
          // Airfoil camber + banking roll normal shift
          const nx = clamp(ux * camberX + roll * 0.42, -0.92, 0.92);
          const ny = clamp(uy * camberY - 0.12, -0.92, 0.92);
          const nz = Math.sqrt(Math.max(0.14, 1 - Math.min(0.86, nx * nx + ny * ny)));
          const hVal = clamp(baseH * (0.45 + 0.55 * nz), 0, 1);
          this.setShaded(x, y, ramp, nx, ny, nz, hVal, spec);
        }
      }
    }
  }

  /** Flat-filled polygon (for decals, stripes, chevrons, energy shapes). */
  fillPoly(pts: readonly Pt2[], hex: number, alpha = 255, hVal?: number): void {
    if (pts.length < 3) return;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const [, py] of pts) {
      if (py < minY) minY = py;
      if (py > maxY) maxY = py;
    }
    const y0 = Math.max(0, Math.floor(minY));
    const y1 = Math.min(this.h - 1, Math.ceil(maxY));
    const r = (hex >>> 16) & 255;
    const g = (hex >>> 8) & 255;
    const b = hex & 255;
    const a = alpha <= 0 ? 0 : alpha >= 255 ? 255 : Math.round(alpha);
    const rgba = this.rgba;
    const stride = this.w;
    const track = this.trackNormals;
    const hasH = hVal !== undefined;
    const ch = hasH ? clamp(hVal, 0, 1) : 0;
    const height = this.height;
    const hasAnalytic = this.hasAnalyticNormal;
    const xs: number[] = [];
    for (let y = y0; y <= y1; y++) {
      xs.length = 0;
      const sy = y + 0.5;
      for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
        const [x1, yA] = pts[i]!;
        const [x2, yB] = pts[j]!;
        if ((yA <= sy && yB > sy) || (yB <= sy && yA > sy)) {
          xs.push(x1 + ((sy - yA) * (x2 - x1)) / (yB - yA));
        }
      }
      sortScanlineXs(xs);
      const rowBase = y * stride;
      for (let k = 0; k + 1 < xs.length; k += 2) {
        const lx = Math.max(0, Math.ceil(xs[k]! - 0.5));
        const rxEnd = Math.min(stride - 1, Math.floor(xs[k + 1]! - 0.5));
        if (lx > rxEnd) continue;
        let p = rowBase + lx;
        let o = p * 4;
        for (let x = lx; x <= rxEnd; x++) {
          rgba[o] = r;
          rgba[o + 1] = g;
          rgba[o + 2] = b;
          rgba[o + 3] = a;
          if (track) {
            if (hasH) height[p] = ch;
            hasAnalytic[p] = 0;
          }
          p++;
          o += 4;
        }
      }
    }
  }

  /** Bresenham line with optional thickness and height value. */
  line(x0: number, y0: number, x1: number, y1: number, hex: number, alpha = 255, thickness = 1, hVal?: number): void {
    let ax = Math.round(x0);
    let ay = Math.round(y0);
    const bx = Math.round(x1);
    const by = Math.round(y1);
    const dx = Math.abs(bx - ax);
    const dy = Math.abs(by - ay);
    const sx = ax < bx ? 1 : -1;
    const sy = ay < by ? 1 : -1;
    let err = dx - dy;
    const t = Math.max(1, Math.round(thickness));
    const rLo = -Math.floor((t - 1) / 2);
    const rHi = Math.ceil((t - 1) / 2);
    for (;;) {
      if (rLo === 0 && rHi === 0) {
        this.set(ax, ay, hex, alpha, hVal);
      } else {
        for (let oy = rLo; oy <= rHi; oy++) {
          for (let ox = rLo; ox <= rHi; ox++) {
            this.set(ax + ox, ay + oy, hex, alpha, hVal);
          }
        }
      }
      if (ax === bx && ay === by) break;
      const e2 = err * 2;
      if (e2 > -dy) {
        err -= dy;
        ax += sx;
      }
      if (e2 < dx) {
        err += dx;
        ay += sy;
      }
    }
  }

  /** Stamp a crisp 2× military armor rivet (top-left lit dot + bottom-right shadow dot). */
  rivet(x: number, y: number, hiHex: number, shadowHex: number): void {
    const ix = Math.round(x);
    const iy = Math.round(y);
    this.set(ix, iy, hiHex, 255, 0.88, -0.5, -0.5, 0.7);
    this.set(ix + 1, iy + 1, shadowHex, 255, 0.35, 0.5, 0.5, 0.7);
  }

  /** Engraved 2× recessed panel seam (dark crease + crisp sunlit bottom-right catch-edge). */
  panelSeam(x0: number, y0: number, x1: number, y1: number, darkHex: number, hiHex?: number): void {
    this.line(x0, y0, x1, y1, darkHex, 255, 1, 0.25);
    if (hiHex !== undefined) {
      const horiz = Math.abs(x1 - x0) >= Math.abs(y1 - y0);
      this.line(
        x0 + (horiz ? 0 : 1),
        y0 + (horiz ? 1 : 0),
        x1 + (horiz ? 0 : 1),
        y1 + (horiz ? 1 : 0),
        hiHex,
        255,
        1,
        0.82,
      );
    }
  }

  /**
   * 4-connected (or 8-connected) selective crisp dark arcade outline around opaque pixels.
   * Writes into transparent neighbors so silhouette edges stay razor-sharp at 2×.
   */
  outline(hex: number, thickness = 1, diagonal = false): void {
    for (let pass = 0; pass < thickness; pass++) {
      const snap = new Uint8Array(this.w * this.h);
      for (let i = 0; i < snap.length; i++) snap[i] = this.rgba[i * 4 + 3] ?? 0;
      for (let y = 0; y < this.h; y++) {
        for (let x = 0; x < this.w; x++) {
          if (snap[y * this.w + x]! > 0) continue;
          const hit =
            (x > 0 && snap[y * this.w + x - 1]! > 0) ||
            (x + 1 < this.w && snap[y * this.w + x + 1]! > 0) ||
            (y > 0 && snap[(y - 1) * this.w + x]! > 0) ||
            (y + 1 < this.h && snap[(y + 1) * this.w + x]! > 0) ||
            (diagonal &&
              ((x > 0 && y > 0 && snap[(y - 1) * this.w + x - 1]! > 0) ||
                (x + 1 < this.w && y > 0 && snap[(y - 1) * this.w + x + 1]! > 0) ||
                (x > 0 && y + 1 < this.h && snap[(y + 1) * this.w + x - 1]! > 0) ||
                (x + 1 < this.w && y + 1 < this.h && snap[(y + 1) * this.w + x + 1]! > 0)));
          if (hit) this.set(x, y, hex, 255, 0.12);
        }
      }
    }
  }

  /**
   * Compile tangent-space `normalRgba` (combining analytical normals with 3×3 Sobel height
   * gradients for non-analytical pixels) and return the finalized `BakedSprite2x`.
   */
  finalize(
    id: string,
    layer: RenderLayerId,
    anchorX = 0.5,
    anchorY = 0.5,
    pixelScale: 1 | 2 = 2,
    includeNormals = layer === 'L0_Terrain' || layer === 'L1_GroundFX' || layer === 'L2_GroundUnits' || layer === 'L3_AirUnits',
  ): BakedSprite2x {
    let normalRgba: Uint8ClampedArray | undefined;
    if (includeNormals && this.trackNormals) {
      normalRgba = new Uint8ClampedArray(this.w * this.h * 4);
      for (let y = 0; y < this.h; y++) {
        for (let x = 0; x < this.w; x++) {
          const p = y * this.w + x;
          const a = this.rgba[p * 4 + 3] ?? 0;
          if (a === 0) continue;
          let ux = this.nx[p]!;
          let uy = this.ny[p]!;
          let uz = this.nz[p]!;
          if (this.hasAnalyticNormal[p] === 0) {
            const hAt = (sx: number, sy: number) =>
              this.height[clamp(sy, 0, this.h - 1) * this.w + clamp(sx, 0, this.w - 1)]!;
            const gx =
              hAt(x + 1, y - 1) + 2 * hAt(x + 1, y) + hAt(x + 1, y + 1) -
              (hAt(x - 1, y - 1) + 2 * hAt(x - 1, y) + hAt(x - 1, y + 1));
            const gy =
              hAt(x - 1, y + 1) + 2 * hAt(x, y + 1) + hAt(x + 1, y + 1) -
              (hAt(x - 1, y - 1) + 2 * hAt(x, y - 1) + hAt(x + 1, y - 1));
            const gsx = -gx * 1.4;
            const gsy = -gy * 1.4;
            const inv = 1 / (Math.sqrt(gsx * gsx + gsy * gsy + 1) || 1);
            ux = gsx * inv;
            uy = gsy * inv;
            uz = inv;
          }
          const o = p * 4;
          normalRgba[o] = Math.round(clamp(ux * 0.5 + 0.5, 0, 1) * 255);
          normalRgba[o + 1] = Math.round(clamp(uy * 0.5 + 0.5, 0, 1) * 255);
          normalRgba[o + 2] = Math.round(clamp(uz * 0.5 + 0.5, 0, 1) * 255);
          normalRgba[o + 3] = a;
        }
      }
    }
    return {
      id,
      width: this.w,
      height: this.h,
      pixelScale,
      anchorX,
      anchorY,
      layer,
      rgba: this.rgba,
      ...(normalRgba ? { normalRgba } : {}),
      ...(this.emissiveDirty && this._emissiveRgba ? { emissiveRgba: this._emissiveRgba } : {}),
    };
  }
}
