/**
 * Procedural hi-bit pixel-art bakery (v0.1a + v0.1b + v0.2 level-distinct weapon set).
 *
 * ZERO PixiJS / DOM imports: every sprite is painted into a straight-alpha RGBA
 * `Uint8ClampedArray`, so headless Vitest can audit the Toaplan Palette Law directly.
 * `atlas.ts` wraps these buffers into PixiJS textures in browser builds; later an
 * Aseprite sheet can override any id with zero renderer changes.
 *
 * Conventions:
 *  - Light comes from the top-left; bevels are lit on top/left, shaded bottom/right.
 *  - Enemies and ordnance face DOWN (toward the player); players face UP.
 *  - Terrain tiles are 30×30 and seamlessly toroidal (9×12 tiles = 270×360 playfield).
 *  - Fully deterministic: no RNG state, only coordinate hashes.
 */

import {
  AIRFRAME,
  BOSS_S1,
  ENEMY,
  ENEMY_BULLET,
  FX,
  GROUND_FX,
  HUD,
  NAPALM_MAX_ALPHA,
  ORDNANCE,
  PICKUP,
  PLAYER,
  POWER,
  TERRAIN_S1,
  TILE_SIZE,
  WEAPON,
  type PilotRamp,
  type RenderLayerId,
} from '../palette';

// ─────────────────────────────────────────────────────────────────────────────
// Public types
// ─────────────────────────────────────────────────────────────────────────────

export interface RawBakedSprite {
  readonly id: SpriteId;
  readonly width: number;
  readonly height: number;
  /** Native pixel multiplier (1 for legacy 270×360 sprites, 2 for v0.3 540×720 Hi-Bit sprites). */
  readonly pixelScale?: 1 | 2;
  /** Normalized anchor (0–1), PixiJS `Sprite.anchor` convention. */
  readonly anchorX: number;
  readonly anchorY: number;
  /** Draw layer this sprite is authored for (Palette Law auditing). */
  readonly layer: RenderLayerId;
  /** Straight (non-premultiplied) RGBA8, row-major, `width * height * 4` bytes. */
  readonly rgba: Uint8ClampedArray;
  /** Optional tangent-space normal map RGBA8 (`width * height * 4` bytes) for v0.3 2× sprites. */
  readonly normalRgba?: Uint8ClampedArray;
  /** Optional emissive mask RGBA8 (`width * height * 4` bytes) for cockpits/reactors/engines. */
  readonly emissiveRgba?: Uint8ClampedArray;
}

// ─────────────────────────────────────────────────────────────────────────────
// Pixel canvas toolkit
// ─────────────────────────────────────────────────────────────────────────────

type Pt = readonly [number, number];
type Legend = Readonly<Record<string, number | readonly [number, number]>>;
type Ramp = readonly number[];

class Px {
  readonly rgba: Uint8ClampedArray;

  constructor(
    readonly w: number,
    readonly h: number,
  ) {
    this.rgba = new Uint8ClampedArray(w * h * 4);
  }

  inside(x: number, y: number): boolean {
    return x >= 0 && y >= 0 && x < this.w && y < this.h;
  }

  set(x: number, y: number, c: number, a = 255): void {
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    if (!this.inside(xi, yi)) return;
    const i = (yi * this.w + xi) * 4;
    this.rgba[i] = (c >>> 16) & 0xff;
    this.rgba[i + 1] = (c >>> 8) & 0xff;
    this.rgba[i + 2] = c & 0xff;
    this.rgba[i + 3] = a;
  }

  /** Toroidal set (seamless tiles). */
  setWrap(x: number, y: number, c: number, a = 255): void {
    this.set(mod(Math.floor(x), this.w), mod(Math.floor(y), this.h), c, a);
  }

  clear(x: number, y: number): void {
    if (!this.inside(x, y)) return;
    this.rgba.fill(0, (y * this.w + x) * 4, (y * this.w + x) * 4 + 4);
  }

  alpha(x: number, y: number): number {
    if (!this.inside(x, y)) return 0;
    return this.rgba[(y * this.w + x) * 4 + 3] ?? 0;
  }

  color(x: number, y: number): number {
    if (!this.inside(x, y)) return -1;
    const i = (y * this.w + x) * 4;
    return ((this.rgba[i] ?? 0) << 16) | ((this.rgba[i + 1] ?? 0) << 8) | (this.rgba[i + 2] ?? 0);
  }

  solid(x: number, y: number): boolean {
    return this.alpha(x, y) > 0;
  }

  rect(x0: number, y0: number, w: number, h: number, c: number, a = 255): void {
    for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) this.set(x, y, c, a);
  }

  /** Per-pixel painter; return `null` to leave the pixel untouched. */
  paint(fn: (x: number, y: number) => number | null, a = 255): void {
    for (let y = 0; y < this.h; y++) {
      for (let x = 0; x < this.w; x++) {
        const c = fn(x, y);
        if (c !== null) this.set(x, y, c, a);
      }
    }
  }

  /** Per-pixel painter with alpha. */
  paintA(fn: (x: number, y: number) => readonly [number, number] | null): void {
    for (let y = 0; y < this.h; y++) {
      for (let x = 0; x < this.w; x++) {
        const r = fn(x, y);
        if (r !== null) this.set(x, y, r[0], r[1]);
      }
    }
  }

  /** Recolor only already-solid pixels. */
  shadeSolid(fn: (x: number, y: number, c: number) => number | null): void {
    for (let y = 0; y < this.h; y++) {
      for (let x = 0; x < this.w; x++) {
        if (!this.solid(x, y)) continue;
        const c = fn(x, y, this.color(x, y));
        if (c !== null) this.set(x, y, c, this.alpha(x, y));
      }
    }
  }

  ellipse(cx: number, cy: number, rx: number, ry: number, c: number, a = 255): void {
    for (let y = Math.floor(cy - ry - 1); y <= Math.ceil(cy + ry + 1); y++) {
      for (let x = Math.floor(cx - rx - 1); x <= Math.ceil(cx + rx + 1); x++) {
        const nx = (x + 0.5 - cx) / rx;
        const ny = (y + 0.5 - cy) / ry;
        if (nx * nx + ny * ny <= 1) this.set(x, y, c, a);
      }
    }
  }

  disc(cx: number, cy: number, r: number, c: number, a = 255): void {
    this.ellipse(cx, cy, r, r, c, a);
  }

  ring(cx: number, cy: number, r0: number, r1: number, c: number, a = 255): void {
    for (let y = Math.floor(cy - r1 - 1); y <= Math.ceil(cy + r1 + 1); y++) {
      for (let x = Math.floor(cx - r1 - 1); x <= Math.ceil(cx + r1 + 1); x++) {
        const d = Math.hypot(x + 0.5 - cx, y + 0.5 - cy);
        if (d >= r0 && d <= r1) this.set(x, y, c, a);
      }
    }
  }

  line(x0: number, y0: number, x1: number, y1: number, c: number, a = 255): void {
    let x = Math.round(x0);
    let y = Math.round(y0);
    const xe = Math.round(x1);
    const ye = Math.round(y1);
    const dx = Math.abs(xe - x);
    const dy = -Math.abs(ye - y);
    const sx = x < xe ? 1 : -1;
    const sy = y < ye ? 1 : -1;
    let err = dx + dy;
    for (;;) {
      this.set(x, y, c, a);
      if (x === xe && y === ye) break;
      const e2 = 2 * err;
      if (e2 >= dy) {
        err += dy;
        x += sx;
      }
      if (e2 <= dx) {
        err += dx;
        y += sy;
      }
    }
  }

  /** Even-odd polygon fill sampled at pixel centres. */
  poly(pts: readonly Pt[], c: number, a = 255): void {
    let minY = Infinity;
    let maxY = -Infinity;
    for (const p of pts) {
      minY = Math.min(minY, p[1]);
      maxY = Math.max(maxY, p[1]);
    }
    for (let y = Math.max(0, Math.floor(minY)); y <= Math.min(this.h - 1, Math.ceil(maxY)); y++) {
      const sy = y + 0.5;
      for (let x = 0; x < this.w; x++) {
        const sx = x + 0.5;
        let inside = false;
        for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
          const pi = pts[i]!;
          const pj = pts[j]!;
          if (pi[1] > sy !== pj[1] > sy && sx < ((pj[0] - pi[0]) * (sy - pi[1])) / (pj[1] - pi[1]) + pi[0]) {
            inside = !inside;
          }
        }
        if (inside) this.set(x, y, c, a);
      }
    }
  }

  ascii(rows: readonly string[], legend: Legend, ox = 0, oy = 0): void {
    rows.forEach((row, y) => {
      for (let x = 0; x < row.length; x++) {
        const entry = legend[row[x]!];
        if (entry === undefined) continue;
        if (typeof entry === 'number') this.set(ox + x, oy + y, entry);
        else this.set(ox + x, oy + y, entry[0], entry[1]);
      }
    });
  }

  /** 1px outline around solid pixels (4-neighbour, optionally 8-neighbour). */
  outline(c: number, diag = false, a = 255): void {
    const add: number[] = [];
    for (let y = 0; y < this.h; y++) {
      for (let x = 0; x < this.w; x++) {
        if (this.solid(x, y)) continue;
        let hit =
          this.alpha(x - 1, y) >= 128 ||
          this.alpha(x + 1, y) >= 128 ||
          this.alpha(x, y - 1) >= 128 ||
          this.alpha(x, y + 1) >= 128;
        if (!hit && diag) {
          hit =
            this.alpha(x - 1, y - 1) >= 128 ||
            this.alpha(x + 1, y - 1) >= 128 ||
            this.alpha(x - 1, y + 1) >= 128 ||
            this.alpha(x + 1, y + 1) >= 128;
        }
        if (hit) add.push(x, y);
      }
    }
    for (let i = 0; i < add.length; i += 2) this.set(add[i]!, add[i + 1]!, c, a);
  }

  /** Lit top/left edge + shaded bottom/right edge on every solid silhouette pixel. */
  bevel(light: number, dark: number, only?: (c: number) => boolean): void {
    const lit: number[] = [];
    const shade: number[] = [];
    for (let y = 0; y < this.h; y++) {
      for (let x = 0; x < this.w; x++) {
        if (!this.solid(x, y)) continue;
        if (only && !only(this.color(x, y))) continue;
        if (!this.solid(x, y + 1) || !this.solid(x + 1, y)) shade.push(x, y);
        else if (!this.solid(x, y - 1) || !this.solid(x - 1, y)) lit.push(x, y);
      }
    }
    for (let i = 0; i < lit.length; i += 2) this.set(lit[i]!, lit[i + 1]!, light);
    for (let i = 0; i < shade.length; i += 2) this.set(shade[i]!, shade[i + 1]!, dark);
  }

  blit(src: Px, ox = 0, oy = 0): void {
    for (let y = 0; y < src.h; y++) {
      for (let x = 0; x < src.w; x++) {
        const a = src.alpha(x, y);
        if (a > 0) this.set(ox + x, oy + y, src.color(x, y), a);
      }
    }
  }

  flipX(): Px {
    const out = new Px(this.w, this.h);
    for (let y = 0; y < this.h; y++) {
      for (let x = 0; x < this.w; x++) {
        const a = this.alpha(x, y);
        if (a > 0) out.set(this.w - 1 - x, y, this.color(x, y), a);
      }
    }
    return out;
  }

  /** Mirror the left half onto the right half (symmetric hulls). */
  mirrorLeft(): void {
    const half = Math.floor(this.w / 2);
    for (let y = 0; y < this.h; y++) {
      for (let x = 0; x < half; x++) {
        const tx = this.w - 1 - x;
        const a = this.alpha(x, y);
        if (a > 0) this.set(tx, y, this.color(x, y), a);
        else this.clear(tx, y);
      }
    }
  }
}

function mod(a: number, n: number): number {
  return ((a % n) + n) % n;
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

const BAYER4 = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5] as const;

/** Ordered-dither threshold in `[0, 1)`. */
function bayer(x: number, y: number): number {
  return ((BAYER4[(mod(y, 4) << 2) | mod(x, 4)] ?? 0) + 0.5) / 16;
}

/** Deterministic coordinate hash in `[0, 1)`. */
function hash(x: number, y: number, seed: number): number {
  let h = (Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(seed | 0, 1442695041)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/** Smooth value noise; `period > 0` wraps the lattice for seamless tiles. */
function vnoise(x: number, y: number, cell: number, period: number, seed: number): number {
  const n = period > 0 ? Math.max(1, Math.round(period / cell)) : 0;
  const gx = x / cell;
  const gy = y / cell;
  const x0 = Math.floor(gx);
  const y0 = Math.floor(gy);
  const fx = gx - x0;
  const fy = gy - y0;
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);
  const s = seed + cell * 131;
  const lat = (i: number, j: number): number => (n > 0 ? hash(mod(i, n), mod(j, n), s) : hash(i, j, s));
  const a = lat(x0, y0);
  const b = lat(x0 + 1, y0);
  const c = lat(x0, y0 + 1);
  const d = lat(x0 + 1, y0 + 1);
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}

/** Tile-friendly fBm in `[0, 1]` (cells 10/5/3 all divide the 30 px tile). */
function fbm(x: number, y: number, period: number, seed: number): number {
  return 0.5 * vnoise(x, y, 10, period, seed) + 0.32 * vnoise(x, y, 5, period, seed) + 0.18 * vnoise(x, y, 3, period, seed);
}

/** Pick from a colour ramp with ordered dithering between neighbouring entries. */
function ramp(colors: Ramp, t: number, x: number, y: number): number {
  const n = colors.length;
  const pos = clamp01(t) * (n - 1);
  const i = Math.floor(pos);
  const f = pos - i;
  return (f > bayer(x, y) ? colors[Math.min(i + 1, n - 1)] : colors[i]) ?? colors[0] ?? 0;
}

/** Light vector (top-left, slightly toward viewer). */
const LX = -0.5;
const LY = -0.62;
const LZ = 0.6;

/** Lambert-shaded ellipsoid (pillboxes, turrets, envelopes, orbs). */
function sphere(px: Px, cx: number, cy: number, rx: number, ry: number, colors: Ramp, bias = 0): void {
  const inv = 1 / Math.hypot(LX, LY, LZ);
  for (let y = Math.floor(cy - ry - 1); y <= Math.ceil(cy + ry + 1); y++) {
    for (let x = Math.floor(cx - rx - 1); x <= Math.ceil(cx + rx + 1); x++) {
      const nx = (x + 0.5 - cx) / rx;
      const ny = (y + 0.5 - cy) / ry;
      const r2 = nx * nx + ny * ny;
      if (r2 > 1) continue;
      const nz = Math.sqrt(1 - r2);
      const l = (nx * LX + ny * LY + nz * LZ) * inv;
      px.set(x, y, ramp(colors, 0.08 + 0.92 * clamp01(l) + bias, x, y));
    }
  }
}

/** Beveled armour plate. */
function plate(px: Px, x: number, y: number, w: number, h: number, hi: number, main: number, dark: number, seam?: number): void {
  px.rect(x, y, w, h, main);
  px.rect(x, y, w, 1, hi);
  px.rect(x, y, 1, h, hi);
  px.rect(x, y + h - 1, w, 1, dark);
  px.rect(x + w - 1, y, 1, h, dark);
  if (seam !== undefined) {
    px.rect(x, y + h, w, 1, seam);
    px.rect(x + w, y, 1, h + 1, seam);
  }
}

function rivet(px: Px, x: number, y: number, hi: number = ENEMY.rivet, shadow: number = ENEMY.steelDeep): void {
  px.set(x, y, hi);
  px.set(x + 1, y + 1, shadow);
}

function mirrorPts(pts: readonly Pt[], w: number): Pt[] {
  return pts.map(([x, y]) => [w - x, y] as const);
}

function polySym(px: Px, pts: readonly Pt[], c: number): void {
  px.poly(pts, c);
  px.poly(mirrorPts(pts, px.w), c);
}

// ─────────────────────────────────────────────────────────────────────────────
// L0 — Sector 1 terrain (30×30 seamless tiles)
// ─────────────────────────────────────────────────────────────────────────────

const T = TERRAIN_S1;
const TS = TILE_SIZE;

function turf(px: Px, seed: number): void {
  const colors = [T.grassDeep, T.grassDark, T.grassMid, T.grassLight, T.grassHi];
  px.paint((x, y) => {
    const n = fbm(x, y, TS, seed);
    const grain = (hash(x, y, seed + 7) - 0.5) * 0.18;
    return ramp(colors, 0.12 + n * 0.72 + grain, x, y);
  });
  // grass tufts: lit blade + shadow foot
  for (let k = 0; k < 16; k++) {
    const tx = Math.floor(hash(k, 1, seed) * TS);
    const ty = Math.floor(hash(k, 2, seed) * TS);
    px.setWrap(tx, ty, T.grassHi);
    px.setWrap(tx + 1, ty + 1, T.grassLight);
    px.setWrap(tx - 1, ty + 1, T.grassLight);
    px.setWrap(tx, ty + 1, T.grassDeep);
  }
  // dark soil specks
  for (let k = 0; k < 10; k++) {
    px.setWrap(Math.floor(hash(k, 5, seed) * TS), Math.floor(hash(k, 6, seed) * TS), T.dirtDark);
  }
}

function forest(px: Px, seed: number): void {
  px.paint((x, y) => ramp([T.forestFloor, T.forestDeep, T.forestMid], fbm(x, y, TS, seed) * 0.9, x, y));
  const crowns: { cx: number; cy: number; r: number; s: number }[] = [];
  for (let k = 0; k < 13; k++) {
    crowns.push({
      cx: hash(k, 11, seed) * TS,
      cy: hash(k, 12, seed) * TS,
      r: 3.6 + hash(k, 13, seed) * 2.6,
      s: k,
    });
  }
  crowns.sort((a, b) => a.cy - b.cy);
  const wrapD = (d: number): number => d - TS * Math.round(d / TS);
  const colors = [T.forestDeep, T.forestMid, T.forestCanopy, T.forestHi, T.forestTip];
  // cast shadows first (down-right)
  px.paint((x, y) => {
    for (const c of crowns) {
      const dx = wrapD(x + 0.5 - c.cx - 1.5);
      const dy = wrapD(y + 0.5 - c.cy - 2);
      if (dx * dx + dy * dy <= c.r * c.r) return T.forestFloor;
    }
    return null;
  });
  // leafy crowns, lower crowns overlap upper ones
  px.paint((x, y) => {
    let out: number | null = null;
    for (const c of crowns) {
      const dx = wrapD(x + 0.5 - c.cx);
      const dy = wrapD(y + 0.5 - c.cy);
      const leaf = (vnoise(x, y, 3, TS, seed + c.s) - 0.5) * 1.4;
      const r = c.r + leaf;
      const d2 = dx * dx + dy * dy;
      if (d2 > r * r) continue;
      const nx = dx / c.r;
      const ny = dy / c.r;
      const nz = Math.sqrt(Math.max(0, 1 - nx * nx - ny * ny));
      const l = (nx * LX + ny * LY + nz * LZ) / Math.hypot(LX, LY, LZ);
      const clump = (hash(x, y, seed + 99) - 0.5) * 0.22;
      out = ramp(colors, 0.05 + 0.9 * clamp01(l) + clump, x, y);
    }
    return out;
  });
}

function ridge(px: Px, seed: number): void {
  turf(px, seed);
  // Hillshaded rolling ridges: periodic height field, lit from the top-left.
  const height = (x: number, y: number): number =>
    0.65 * vnoise(x, y, 15, TS, seed + 5) + 0.35 * vnoise(x, y, 6, TS, seed + 6);
  px.paint((x, y) => {
    const dx = height(x + 1, y) - height(x - 1, y);
    const dy = height(x, y + 1) - height(x, y - 1);
    const shade = -(dx * LX + dy * LY) * 9;
    const h = height(x, y);
    if (h > 0.72 && hash(x, y, seed + 2) < (h - 0.72) * 5) {
      return ramp([T.rockDark, T.rock, T.rockLight, T.rockHi], 0.5 + shade * 0.6, x, y);
    }
    if (Math.abs(shade) < 0.12) return null;
    return shade > 0
      ? ramp([T.grassMid, T.grassLight, T.grassHi], shade + (hash(x, y, seed + 1) - 0.5) * 0.3, x, y)
      : ramp([T.grassDark, T.grassDeep, T.forestFloor], -shade + (hash(x, y, seed + 1) - 0.5) * 0.3, x, y);
  });
}

function tarmacAt(x: number, y: number, seed: number): number {
  const n = fbm(x, y, TS, seed + 40) * 0.5 + (hash(x, y, seed + 41) - 0.5) * 0.35;
  if (hash(x, y, seed + 42) < 0.025) return T.tarmacCrack;
  return ramp([T.tarmacDark, T.tarmac, T.tarmacLight], 0.25 + n, x, y);
}

function dirtAt(x: number, y: number, seed: number): number {
  return ramp([T.dirtDark, T.mud, T.dirt, T.dirtLight], fbm(x, y, TS, seed + 50) + (hash(x, y, seed + 51) - 0.5) * 0.3, x, y);
}

/** `u` = signed lateral distance from road centre, `along` = distance along the road. */
function roadPixel(x: number, y: number, u: number, along: number, seed: number): number | null {
  const au = Math.abs(u);
  const wobble = (vnoise(x, y, 5, TS, seed + 60) - 0.5) * 1.6;
  if (au < 6) {
    if (au > 5.1) return T.tarmacDark; // curb shadow
    if (au > 4 && au < 4.9 && hash(x, y, seed + 61) < 0.75) return T.laneMark;
    if (au < 0.9 && mod(along, 10) < 5 && hash(x, y, seed + 62) < 0.85) return T.laneMark;
    if (au > 2.2 && au < 3.3) return hash(x, y, seed + 63) < 0.5 ? T.tarmacDark : tarmacAt(x, y, seed); // tyre wear
    return tarmacAt(x, y, seed);
  }
  if (au < 8.4 + wobble) return dirtAt(x, y, seed);
  return null;
}

function roadV(px: Px, seed: number): void {
  turf(px, seed);
  px.paint((x, y) => roadPixel(x, y, x + 0.5 - 15, y + 0.5, seed));
}

function roadBend(px: Px, seed: number): void {
  turf(px, seed);
  px.paint((x, y) => {
    const dx = TS - (x + 0.5);
    const dy = TS - (y + 0.5);
    const r = Math.hypot(dx, dy);
    const along = Math.atan2(dy, dx) * 15;
    return roadPixel(x, y, r - 15, along, seed);
  });
}

function riverCentre(y: number): number {
  return 15 + 1.6 * Math.sin(((y + 0.5) * 2 * Math.PI) / TS);
}

function river(px: Px, seed: number, phase: number): void {
  turf(px, seed);
  px.paint((x, y) => {
    const u = x + 0.5 - riverCentre(y);
    const au = Math.abs(u);
    const bank = (vnoise(x, y, 5, TS, seed + 70) - 0.5) * 1.4;
    const half = 6.4 + bank * 0.5;
    if (au <= half) {
      const depth = 1 - au / half;
      let c = ramp([T.waterLight, T.waterMid, T.water, T.waterDeep], depth * 1.05, x, y);
      const streak = mod(2 * y + x + phase, 10);
      if (streak < 1 && hash(x, y, seed + 71 + phase) < 0.7) c = depth > 0.5 ? T.waterMid : T.waterLight;
      if (au > half - 1.2 && bayer(x + phase, y) < 0.55) c = T.waterFoam;
      return c;
    }
    if (au <= half + 2.2 + bank) return ramp([T.mud, T.dirtDark, T.dirt], (au - half) / 2.6, x, y);
    return null;
  });
}

function bridge(px: Px, seed: number): void {
  river(px, seed, 0);
  const top = 10;
  const bot = 19;
  const x0 = 4;
  const x1 = 26;
  // shadow cast on the water / banks below the deck
  px.paint((x, y) => (x >= x0 && x < x1 && (y === bot + 1 || (y === bot + 2 && bayer(x, y) < 0.5)) ? T.deckShadow : null));
  // concrete abutments on each bank
  for (const ax of [x0 - 3, x1]) {
    px.rect(ax, top - 1, 3, bot - top + 3, T.rock);
    px.rect(ax, top - 1, 3, 1, T.rockHi);
    px.rect(ax, top - 1, 1, bot - top + 3, T.rockLight);
    px.rect(ax, bot + 1, 3, 1, T.rockDark);
  }
  for (let x = x0; x < x1; x++) {
    px.set(x, top, T.girderDark);
    px.set(x, top + 1, T.girder);
    px.set(x, bot - 1, T.girder);
    px.set(x, bot, T.girderDark);
    for (let y = top + 2; y <= bot - 2; y++) {
      const plateEdge = mod(x - x0, 7) === 0;
      let c: number = ramp([T.girder, T.deck, T.deckLight], 0.9 - (y - top - 2) / 7 + (hash(x, y, seed + 80) - 0.5) * 0.25, x, y);
      if (plateEdge || y === 15) c = T.girderDark;
      else if (mod(x - x0, 7) === 1 || y === 16) c = T.deckLight;
      if (hash(x >> 2, y, seed + 81) < 0.08 && !plateEdge) c = T.rust;
      px.set(x, y, c);
    }
    if (mod(x - x0, 3) === 1) {
      px.set(x, top + 1, T.rivet);
      px.set(x, bot - 1, T.rivet);
    }
  }
  for (let x = x0; x < x1; x += 7) {
    for (const y of [top + 3, bot - 3]) {
      px.set(x + 2, y, T.rivet);
      px.set(x + 5, y, T.rivet);
    }
  }
}

function cloudBlob(seed: number, lobes: readonly (readonly [number, number, number, number])[]): (x: number, y: number) => number {
  return (x, y) => {
    let f = 0;
    for (const [cx, cy, rx, ry] of lobes) {
      const nx = (x + 0.5 - cx) / rx;
      const ny = (y + 0.5 - cy) / ry;
      f = Math.max(f, 1 - (nx * nx + ny * ny));
    }
    return f + (vnoise(x, y, 6, 0, seed) - 0.5) * 0.45 + (vnoise(x, y, 3, 0, seed + 1) - 0.5) * 0.15;
  };
}

function cloudShadow(px: Px): void {
  const f = cloudBlob(900, [
    [22, 24, 18, 13],
    [38, 20, 16, 12],
    [44, 30, 14, 10],
    [28, 32, 15, 9],
  ]);
  px.paintA((x, y) => {
    const v = f(x, y);
    if (v > 0.5) return [T.cloudShadow, 84];
    if (v > 0.18 && bayer(x, y) < (v - 0.18) / 0.32) return [T.cloudShadow, 84];
    return null;
  });
}

function cloudWisp(px: Px): void {
  const f = cloudBlob(1200, [
    [18, 26, 14, 9],
    [32, 22, 16, 10],
    [46, 26, 13, 8],
    [30, 30, 18, 7],
  ]);
  px.paintA((x, y) => {
    const v = f(x, y);
    if (v < 0.15) return null;
    const shaded = f(x - 2, y - 3) < 0.3;
    const c = shaded ? T.cloudWispShade : T.cloudWisp;
    if (v > 0.55) return [c, 120];
    if (bayer(x, y) < (v - 0.15) / 0.4) return [c, 72];
    return null;
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// L1 — Ground FX
// ─────────────────────────────────────────────────────────────────────────────

const G = GROUND_FX;

function crater(px: Px, seed: number): void {
  const c = px.w / 2;
  const R = px.w / 2 - 1.6;
  px.paint((x, y) => {
    const dx = x + 0.5 - c;
    const dy = y + 0.5 - c;
    const d = Math.hypot(dx, dy) || 0.001;
    const rr = d / (R * (0.88 + 0.24 * vnoise(x, y, 3, 0, seed)));
    const toLight = (dx * LX + dy * LY) / d / Math.hypot(LX, LY); // +1 facing light
    if (rr <= 0.4) return ramp([G.craterPit, G.craterDeep], rr / 0.4 + (hash(x, y, seed) - 0.5) * 0.4, x, y);
    if (rr <= 0.75) return ramp([G.craterDeep, G.craterWall, G.craterWallLit], 0.5 - 0.5 * toLight, x, y);
    if (rr <= 1.0) return ramp([G.craterWall, G.craterRim, G.craterRimLit], 0.5 + 0.5 * toLight, x, y);
    if (rr <= 1.35 && hash(x, y, seed + 3) < (1.35 - rr) * 1.7) return hash(x, y, seed + 4) < 0.5 ? G.craterDebris : G.craterRim;
    return null;
  });
}

function napalmScorch(px: Px, seed: number): void {
  const maxA = Math.floor(NAPALM_MAX_ALPHA * 255);
  const c = px.w / 2;
  px.paintA((x, y) => {
    const d = Math.hypot(x + 0.5 - c, y + 0.5 - c) / (c - 0.5);
    const field = 1 - d + (fbm(x, y, 0, seed) - 0.5) * 0.8;
    if (field > 0.42 && hash(x, y, seed + 9) < 0.05) return [G.scorchEmber, maxA];
    if (field > 0.5) return [G.scorchCore, maxA];
    if (field > 0.3) return [G.scorch, maxA - 12];
    if (field > 0.12 && bayer(x, y) < (field - 0.12) / 0.18) return [G.scorchAsh, maxA - 34];
    return null;
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// L3 — Players: Fire-Shark-style biplanes (18×20 art + 1px outline = 20×22)
// ─────────────────────────────────────────────────────────────────────────────

const PLANE_ART = [
  '........hh........',
  '..pppppphhpppppp..',
  '.......kMMk.......',
  '......kmMMmk......',
  '.HLLLLLkmmkLLLLLL.',
  'LRRRRRRRRRRRRRRRRD',
  'LRwwRRRRRRRRRRwwRD',
  'LRwwRRRDgcDRRRwwRD',
  '.DDDDDDLccDDDDDDD.',
  '..sDDDDLccDDDDDs..',
  '...EEEELRRDEEEE...',
  '.......LRRD.......',
  '.......LRRD.......',
  '.......LwwD.......',
  '........LD........',
  '........LD........',
  '....LLLLLDLLLL....',
  '....DRRRLDRRRD....',
  '.....EEELDEEE.....',
  '........EE........',
] as const;

const SHADE_DOWN: Readonly<Record<string, string>> = { H: 'L', L: 'R', R: 'D', D: 'E', w: 'v' };
const SHADE_UP: Readonly<Record<string, string>> = { E: 'D' };

/** Bank = −1 (left wing dips), 0, +1 (right wing dips): foreshorten + darken the low wing. */
function bankPlane(bank: -1 | 0 | 1): string[] {
  if (bank === 0) return [...PLANE_ART];
  const W = 18;
  const centre = W / 2;
  return PLANE_ART.map((row) => {
    let out = '';
    for (let x = 0; x < W; x++) {
      const xc = x + 0.5;
      const low = bank < 0 ? xc < centre : xc > centre;
      const off = xc - centre;
      const srcC = low ? centre + off / 0.74 : centre + off * 0.97;
      const sx = Math.floor(srcC);
      let ch = sx >= 0 && sx < W ? row[sx]! : '.';
      if (ch !== '.' && ch !== 'p' && ch !== 'h') ch = (low ? SHADE_DOWN[ch] : SHADE_UP[ch]) ?? ch;
      out += ch;
    }
    return out;
  });
}

function plane(px: Px, ramp_: PilotRamp, bank: -1 | 0 | 1): void {
  const legend: Legend = {
    h: AIRFRAME.cowlHi,
    p: [AIRFRAME.prop, 150],
    k: AIRFRAME.cowl,
    m: AIRFRAME.cowlLight,
    M: AIRFRAME.cowlHi,
    H: ramp_.hi,
    L: ramp_.light,
    R: ramp_.main,
    D: ramp_.dark,
    E: ramp_.deep,
    w: ramp_.stripe,
    v: ramp_.deep,
    c: AIRFRAME.canopy,
    g: AIRFRAME.glint,
    s: AIRFRAME.strut,
  };
  const art = new Px(px.w, px.h);
  art.ascii(bankPlane(bank), legend, 1, 1);
  // crisp dark outline (prop blur stays soft / un-outlined)
  const body = new Px(px.w, px.h);
  for (let y = 0; y < px.h; y++) {
    for (let x = 0; x < px.w; x++) {
      if (art.alpha(x, y) === 255) body.set(x, y, art.color(x, y));
    }
  }
  body.outline(ramp_.outline);
  px.blit(art);
  px.paint((x, y) => (body.solid(x, y) && !art.solid(x, y) ? ramp_.outline : null));
}

function droneFlank(px: Px): void {
  px.rect(0, 4, 2, 2, ENEMY.steelDark);
  px.rect(8, 4, 2, 2, ENEMY.steelDark);
  px.set(0, 4, ENEMY.steelLight);
  px.set(8, 4, ENEMY.steelLight);
  sphere(px, 5, 5, 3.4, 3.8, [ENEMY.steelDeep, ENEMY.steelDark, ENEMY.steel, ENEMY.steelLight, ENEMY.steelHi]);
  px.rect(4, 6, 2, 2, AIRFRAME.canopy);
  px.set(4, 6, AIRFRAME.canopyHi);
  px.rect(4, 0, 2, 2, ENEMY.barrel);
  px.outline(0x0d1014);
}

function dronePointDefense(px: Px): void {
  px.poly(
    [
      [5, 0.6],
      [9.4, 3],
      [9.4, 7],
      [5, 9.4],
      [0.6, 7],
      [0.6, 3],
    ],
    ENEMY.steel,
  );
  px.bevel(ENEMY.steelHi, ENEMY.steelDark);
  px.disc(5, 5, 2.4, AIRFRAME.canopy);
  px.disc(5, 5, 1.2, AIRFRAME.canopyHi);
  px.set(4, 4, AIRFRAME.glint);
  px.outline(0x0d1014);
}

// ─────────────────────────────────────────────────────────────────────────────
// L4 — Weapon Trinity (v0.2 level-distinct sprites + muzzle flares)
// ─────────────────────────────────────────────────────────────────────────────

const SP = WEAPON.spread;
type Tier = 1 | 2 | 3 | 4;

/** Heavy centre chevrons (`shot.vx === 0`): 7×8 → 7×9 → 9×11 → 11×12 super-lance. */
const SPREAD_CENTER: Readonly<Record<Tier, readonly string[]>> = {
  1: ['...W...', '..WCW..', '.WCWCW.', 'WCd.dCW', 'Cd...dC', 'd..C..d', '...C...', '...d...'],
  2: ['...W...', '..WCW..', '.WCWCW.', 'WCdWdCW', 'Cd.W.dC', 'd.WCW.d', '.WCdCW.', 'WCd.dCW', 'd.....d'],
  3: [
    '....W....',
    '...WWW...',
    '..WCWCW..',
    '.WCCWCCW.',
    'WCCdWdCCW',
    'CCd.W.dCC',
    'Cd.WCW.dC',
    'd.WCWCW.d',
    '..CdWdC..',
    '...dCd...',
    '....d....',
  ],
  4: [
    '.....W.....',
    '....WWW....',
    '...WWCWW...',
    '..WCWWWCW..',
    '.WCCWCWCCW.',
    'WCCdoWodCCW',
    'CCdo.W.odCC',
    'Cdo.WWW.odC',
    'do.WCWCW.od',
    '..CCdWdCC..',
    '...dCWCd...',
    '....dCd....',
  ],
};

/** Sleeker angled side pellets: 5×5 → 5×7 → 6×8 → 7×9 darts. */
const SPREAD_SIDE: Readonly<Record<Tier, readonly string[]>> = {
  1: ['..W..', '.WCW.', 'WCdCW', 'Cd.dC', 'd...d'],
  2: ['..W..', '.WCW.', 'WCWCW', 'Cd.dC', 'd.W.d', '.CdC.', '.d.d.'],
  3: ['..WW..', '.WCCW.', 'WCWWCW', 'Cd..dC', 'd.WW.d', '.WCCW.', '.Cd.dC', '.d..d.'],
  4: ['...W...', '..WWW..', '.WCWCW.', 'WCdWdCW', 'Cd.W.dC', 'd.WCW.d', '.WCdCW.', '.Cd.dC.', '.d...d.'],
};

function spread(px: Px, level: Tier, side: boolean): void {
  const rows = side ? SPREAD_SIDE[level] : SPREAD_CENTER[level];
  px.ascii(rows, { W: SP.core, C: SP.bright, d: SP.dark, o: SP.deep });
}

function spreadFlak(px: Px): void {
  px.ascii(['..C..', '.CWC.', 'CWWWC', '.CWC.', '..d..'], { W: SP.core, C: SP.bright, d: SP.dark });
  px.set(0, 4, SP.dark);
  px.set(4, 4, SP.dark);
  px.set(0, 0, SP.dark);
  px.set(4, 0, SP.dark);
}

/** Teardrop plume: rounded head on top, tapering tongue below (~55–60% interior fill). */
function plumeMask(w: number, h: number, seed: number, head = 0.3, wobble = 0.07): (x: number, y: number) => number {
  return (x, y) => {
    const t = (y + 0.5) / h;
    let f: number;
    if (t < head) {
      const k = (head - t) / head;
      f = Math.sqrt(Math.max(0, 1 - k * k));
    } else {
      f = Math.pow((1 - t) / (1 - head), 0.82);
    }
    const tongue = Math.sin(t * 9 + seed * 1.7) * wobble * t;
    const hw = (w / 2) * f;
    const u = (x + 0.5 - w / 2 - tongue * w) / Math.max(0.001, hw);
    return Math.abs(u) <= 1 ? Math.abs(u) : -1; // −1 = outside, else lateral distance 0..1
  };
}

const FL = WEAPON.flame;

/**
 * Shark Fire temperature ramp per tier: Lv 1 compact amber tongue → Lv 2 hot cream core →
 * Lv 3 bright wide (2-frame flickering) ribbon → Lv 4 white-hot gold core.
 */
const FLAME_RAMP: Readonly<Record<Tier, Ramp>> = {
  1: [FL.deep, FL.outer, FL.mid, FL.core],
  2: [FL.outer, FL.mid, FL.core, FL.hot],
  3: [FL.outer, FL.mid, FL.core, FL.hot, FL.gold],
  4: [FL.mid, FL.core, FL.gold, FL.hot, FL.white],
};
const FLAME_HEAT: Readonly<Record<Tier, number>> = { 1: 1.05, 2: 1.2, 3: 1.32, 4: 1.45 };

/**
 * v0.2 continuous-stream polish: every Shark Fire plume is baked 4 px taller than its head
 * needs, and the extra rows go to the tapering tail (head height kept), so consecutive
 * plumes overlap into one roaring flame stream instead of separated rows of puffs.
 */
const FLAME_TAIL_EXTRA_PX = 4;
const flameHead = (h: number): number => (0.3 * (h - FLAME_TAIL_EXTRA_PX)) / h;

function flame(px: Px, level: Tier, seed: number): void {
  const mask = plumeMask(px.w, px.h, seed, flameHead(px.h));
  const colors = FLAME_RAMP[level];
  const boost = FLAME_HEAT[level];
  px.paint((x, y) => {
    const u = mask(x, y);
    if (u < 0) return null;
    const t = (y + 0.5) / px.h;
    const heat = (1 - u) * (1.15 - t * 0.95) + (hash(x, y, seed) - 0.5) * 0.18;
    return ramp(colors, heat * boost - 0.08, x, y);
  });
  if (level === 4) cobaltLick(px);
}

/** Lv 4: 1 px cobalt lick on the far (top) rim only — well away from the ship's shield halo. */
function cobaltLick(px: Px): void {
  const lick: number[] = [];
  for (let y = 0; y < Math.ceil(px.h * 0.22); y++) {
    for (let x = 0; x < px.w; x++) {
      if (px.solid(x, y) && !px.solid(x, y - 1)) lick.push(x, y);
    }
  }
  for (let i = 0; i < lick.length; i += 2) px.set(lick[i]!, lick[i + 1]!, i % 4 === 0 ? FL.cobaltHi : FL.cobalt);
}

/** Backdraft keeps the per-tier body temperature, wrapped in its superheated golden rim. */
function backdraft(px: Px, level: Tier): void {
  const B = WEAPON.backdraft;
  const mask = plumeMask(px.w, px.h, 5, flameHead(px.h));
  const colors: Ramp = level === 1 ? [B.outer, B.core] : level === 2 ? [B.outer, B.core, FL.hot] : level === 3 ? [B.outer, B.core, FL.hot, B.white] : [B.core, FL.gold, FL.hot, B.white];
  const boost = FLAME_HEAT[level];
  px.paint((x, y) => {
    const u = mask(x, y);
    if (u < 0) return null;
    const t = (y + 0.5) / px.h;
    const heat = (1 - u) * (1.25 - t * 0.9);
    return ramp(colors, heat * boost - 0.1, x, y);
  });
  const rim: number[] = [];
  for (let y = 0; y < px.h; y++) {
    for (let x = 0; x < px.w; x++) {
      if (!px.solid(x, y)) continue;
      if (!px.solid(x - 1, y) || !px.solid(x + 1, y) || !px.solid(x, y - 1) || !px.solid(x, y + 1)) rim.push(x, y);
    }
  }
  const darkFrom = px.h * (level >= 3 ? 0.72 : 0.6);
  for (let i = 0; i < rim.length; i += 2) {
    const ry = rim[i + 1]!;
    px.set(rim[i]!, ry, ry > darkFrom ? B.rimDark : B.rim);
  }
}

/**
 * Range-cap burst-out: a flared, splayed crown of flame tongues so a plume pinned at the
 * 250 px Shark Fire cap reads as fiery and intentional instead of a squashed teardrop.
 */
function flameTip(px: Px, frame: 0 | 1): void {
  const w = px.w;
  const h = px.h;
  const cx = w / 2;
  px.paint((x, y) => {
    const t = (y + 0.5) / h; // 0 = crown (far end), 1 = tail
    const dx = x + 0.5 - cx;
    // crown: wide jagged fan; body: tapering
    const halfW = t < 0.45 ? (w / 2) * (0.55 + 0.45 * Math.sin((t / 0.45) * Math.PI * 0.5)) : (w / 2) * Math.pow((1 - t) / 0.55, 0.9);
    if (Math.abs(dx) > halfW) return null;
    // flame tongues licking up out of the crown
    if (t < 0.3) {
      const lobe = Math.abs(Math.sin((x + 0.5) * 1.25 + frame * 1.6));
      if (t < 0.3 * (1 - lobe * 0.95)) return null;
    }
    const u = Math.abs(dx) / Math.max(0.001, halfW);
    const heat = (1 - u) * (1.2 - Math.abs(t - 0.4) * 1.1) + (hash(x, y, 77 + frame) - 0.5) * 0.25;
    return ramp([FL.outer, FL.mid, FL.core, FL.hot, FL.white], heat * 1.35, x, y);
  });
}

const BM = WEAPON.beam;

/**
 * Tileable Emerald Prism Beam segment (46 px tall = 36 px shot pitch + 10 px overlap, so
 * consecutive segments weld into one unbroken column, even when the pilot flies straight
 * down and the pitch stretches to 43.5 px). Every vertical pattern has a period
 * dividing 36, so the overlap rows always repeat the rows they cover.
 *
 * Columns (outside → in): crisp 1 px dark-emerald `edge` rim, `dark`, `mid`, `core`, `hot`.
 */
function beamSegment(px: Px, level: Tier | 'wing'): void {
  const w = px.w;
  const profile: readonly number[] =
    level === 'wing'
      ? [BM.edge, BM.core, BM.core, BM.edge]
      : level === 1
        ? [BM.edge, BM.mid, BM.hot, BM.hot, BM.mid, BM.edge]
        : level === 2
          ? [BM.edge, BM.mid, BM.core, BM.hot, BM.core, BM.mid, BM.edge]
          : level === 3
            ? [BM.edge, BM.dark, BM.mid, BM.core, BM.hot, BM.core, BM.mid, BM.dark, BM.edge]
            : [BM.edge, BM.dark, BM.mid, BM.core, BM.hot, BM.hot, BM.hot, BM.core, BM.mid, BM.dark, BM.edge];
  const lift = (c: number): number => (c === BM.dark ? BM.mid : c === BM.mid ? BM.core : c === BM.core ? BM.hot : c);
  for (let y = 0; y < px.h; y++) {
    const band = mod(y, 12);
    // Lv 3: one shimmer band per 12 px; Lv 4: a bright 3-row shimmer ring.
    const shimmer = (level === 3 && band === 6) || (level === 4 && band >= 5 && band <= 7);
    // Subtle flowing energy: inner rim flickers every 6 px (period divides 36 → seamless).
    const flicker = level !== 'wing' && mod(y, 6) === 2;
    for (let x = 0; x < w; x++) {
      let c = profile[x] ?? BM.edge;
      if (shimmer && x > 0 && x < w - 1) c = level === 4 && band === 6 ? lift(lift(c)) : lift(c);
      else if (flicker && (x === 1 || x === w - 2)) c = lift(c);
      px.set(x, y, c);
    }
  }
}

/** Pierce-evolution rail: tileable 46 px ringed rail (rings every 12 px). */
function beamRail(px: Px): void {
  const w = px.w;
  for (let y = 0; y < px.h; y++) {
    const ringBand = mod(y, 12) === 6;
    for (let x = 0; x < w; x++) {
      const d = Math.abs(x + 0.5 - w / 2);
      let c: number;
      if (d >= w / 2 - 1) c = ringBand ? BM.mid : BM.edge;
      else if (d < 1) c = BM.hot;
      else if (d < 2) c = ringBand ? BM.hot : BM.core;
      else c = ringBand ? BM.core : BM.dark;
      px.set(x, y, c);
    }
  }
}

function beamArc(px: Px): void {
  const pts: Pt[] = [
    [3, 0],
    [1, 3],
    [4, 6],
    [1, 9],
    [4, 12],
    [2, 15],
  ];
  const glow = new Px(px.w, px.h);
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i]!;
    const b = pts[i + 1]!;
    glow.line(a[0], a[1], b[0], b[1], BM.core);
  }
  glow.outline(BM.mid);
  glow.outline(BM.dark, false, 200);
  px.blit(glow);
}

// Muzzle flares (L4, inside the shared player-fire RenderTexture; anchored bottom-centre on the nose).

function muzzleSpread(px: Px): void {
  px.ascii(['C.......C', 'WC.....CW', '.WC.W.CW.', '..WWCWW..', '...dWd...'], { W: SP.core, C: SP.bright, d: SP.dark });
}

function muzzleFlame(px: Px): void {
  const mask = plumeMask(px.w, px.h, 3, 0.55, 0.04);
  px.paint((x, y) => {
    const u = mask(x, px.h - 1 - y); // head at the bottom (nose), flaring upward
    if (u < 0) return null;
    const t = 1 - (y + 0.5) / px.h;
    return ramp([FL.outer, FL.mid, FL.core, FL.hot], (1 - u) * (1.2 - t * 0.6) * 1.2, x, y);
  });
}

function muzzleBeam(px: Px): void {
  // Bright emerald cone feeding the beam column: closes the gap between nose and first segment.
  const w = px.w;
  for (let y = 0; y < px.h; y++) {
    const t = (y + 0.5) / px.h; // 0 top … 1 nose
    const hw = 1.5 + (w / 2 - 1.5) * Math.pow(t, 1.6);
    for (let x = 0; x < w; x++) {
      const d = Math.abs(x + 0.5 - w / 2);
      if (d > hw) continue;
      const u = d / hw;
      px.set(x, y, u > 0.8 ? BM.edge : u > 0.55 ? BM.mid : u > 0.3 ? BM.core : BM.hot);
    }
  }
}

/** 5×5 emerald-white burn point where a beam lane terminates on a target (L5). */
function beamSplash(px: Px, frame: 0 | 1): void {
  if (frame === 0) px.ascii(['.cWc.', 'cWWWc', 'WWWWW', 'cWWWc', '.cWc.'], { W: BM.hot, c: BM.mid });
  else px.ascii(['m.c.m', '.cWc.', 'cW.Wc', '.cWc.', 'm.c.m'], { W: BM.hot, c: BM.core, m: BM.mid });
}

// ─────────────────────────────────────────────────────────────────────────────
// L2/L3 — Enemies
// ─────────────────────────────────────────────────────────────────────────────

const E = ENEMY;
const OLIVE: Ramp = [E.oliveDeep, E.oliveDark, E.olive, E.oliveLight, E.oliveHi];
const STEEL: Ramp = [E.steelDeep, E.steelDark, E.steel, E.steelLight, E.steelHi];

function treadStrip(px: Px, x: number, y: number, w: number, h: number, phase = 0): void {
  px.rect(x, y, w, h, E.tread);
  for (let yy = y; yy < y + h; yy++) {
    if (mod(yy + phase, 3) === 0) {
      for (let xx = x + 1; xx < x + w - 1; xx++) px.set(xx, yy, E.treadLight);
    }
  }
  px.rect(x, y, 1, h, E.steelDark);
}

function tankLight(px: Px): void {
  treadStrip(px, 0, 1, 4, 18);
  treadStrip(px, 14, 1, 4, 18);
  plate(px, 3, 2, 12, 16, E.oliveLight, E.olive, E.oliveDark);
  // engine deck grille (rear = top)
  for (let x = 5; x < 13; x += 2) px.rect(x, 3, 1, 3, E.oliveDeep);
  // sloped glacis (front = bottom)
  px.rect(4, 15, 10, 2, E.oliveDark);
  px.rect(4, 15, 10, 1, E.olive);
  rivet(px, 4, 3, E.oliveHi, E.oliveDeep);
  rivet(px, 12, 3, E.oliveHi, E.oliveDeep);
  // barrel
  px.rect(8, 11, 2, 8, E.barrel);
  px.rect(8, 11, 1, 8, E.steel);
  px.rect(7, 18, 4, 2, E.steelDark);
  px.rect(7, 18, 4, 1, E.steel);
  // turret
  sphere(px, 9, 9, 4.6, 4.4, OLIVE);
  px.set(7, 7, E.oliveDeep);
  px.set(8, 7, E.oliveDeep);
  px.set(7, 6, E.oliveHi);
  px.outline(E.outline);
}

function tankHeavy(px: Px): void {
  treadStrip(px, 0, 1, 5, 26);
  treadStrip(px, 19, 1, 5, 26);
  // riveted side skirts
  for (const sx of [4, 18]) {
    px.rect(sx, 2, 2, 24, E.oliveDark);
    for (let y = 4; y < 25; y += 4) rivet(px, sx, y, E.oliveHi, E.oliveDeep);
  }
  plate(px, 6, 2, 12, 24, E.oliveLight, E.olive, E.oliveDark);
  for (let x = 7; x < 17; x += 2) px.rect(x, 3, 1, 4, E.oliveDeep);
  px.rect(7, 22, 10, 3, E.oliveDark);
  px.rect(7, 22, 10, 1, E.olive);
  // long gun with muzzle brake
  px.rect(11, 14, 2, 13, E.barrel);
  px.rect(11, 14, 1, 13, E.steel);
  px.rect(10, 25, 4, 3, E.steelDark);
  px.rect(10, 25, 4, 1, E.steelLight);
  px.set(11, 27, E.muzzle);
  px.set(12, 27, E.muzzle);
  // angular turret + cupola
  const turret = new Px(px.w, px.h);
  turret.poly(
    [
      [6.5, 9],
      [9, 6.5],
      [15, 6.5],
      [17.5, 9],
      [17.5, 16],
      [15, 18.5],
      [9, 18.5],
      [6.5, 16],
    ],
    E.olive,
  );
  turret.bevel(E.oliveHi, E.oliveDeep);
  px.blit(turret);
  sphere(px, 10, 10, 2.2, 2.2, OLIVE);
  px.rect(14, 9, 2, 1, E.oliveDeep);
  px.line(16, 15, 20, 3, E.steelDark); // antenna
  px.outline(E.outline);
}

function bunker(px: Px, open: boolean): void {
  const c = 11;
  // sandbag ring
  px.paint((x, y) => {
    const dx = x + 0.5 - c;
    const dy = y + 0.5 - c;
    const d = Math.hypot(dx, dy);
    if (d > 10.6) return null;
    const ang = Math.atan2(dy, dx);
    const bag = Math.abs(Math.sin(ang * 7)) ;
    if (d > 8.2) {
      const edge = d > 10.6 - bag * 0.9;
      if (edge) return null;
      const lit = (dx * LX + dy * LY) / (d || 1);
      return ramp([E.tanDark, E.tan, E.tanLight, E.tanHi], 0.45 + lit * 0.45 + (bag - 0.5) * 0.3, x, y);
    }
    return null;
  });
  // concrete octagon pillbox
  const oct: Pt[] = [
    [7, 3.2],
    [15, 3.2],
    [18.8, 7],
    [18.8, 15],
    [15, 18.8],
    [7, 18.8],
    [3.2, 15],
    [3.2, 7],
  ];
  const box = new Px(px.w, px.h);
  box.poly(oct, E.concrete);
  box.shadeSolid((x, y) => (hash(x, y, 77) < 0.12 ? E.concreteDark : null));
  box.bevel(E.concreteLight, E.concreteDark);
  px.blit(box);
  // gun slit facing down
  px.rect(8, 17, 6, 1, E.muzzle);
  if (!open) {
    sphere(px, c, c, 4.6, 4.6, STEEL);
    px.line(c - 4, c, c + 3, c, E.steelDeep);
    px.line(c, c - 4, c, c + 3, E.steelDeep);
    for (const [bx, by] of [
      [8, 8],
      [13, 8],
      [8, 13],
      [13, 13],
    ] as const) {
      px.set(bx, by, E.rivet);
    }
  } else {
    px.disc(c, c, 4.6, E.steelDeep);
    px.disc(c, c + 0.5, 3.6, E.muzzle);
    // hatch lid flipped open (top)
    px.ellipse(c, 4.5, 4.2, 2, E.steelLight);
    px.ellipse(c, 4, 3.2, 1.1, E.steelHi);
    // gun barrel poking out
    px.rect(10, 11, 2, 10, E.barrel);
    px.rect(10, 11, 1, 10, E.steel);
    px.rect(9, 20, 4, 2, E.steelDark);
    px.set(9, 20, E.steelLight);
  }
  px.outline(E.outline);
}

function aaTurret(px: Px): void {
  const base = new Px(px.w, px.h);
  base.poly(
    [
      [5, 1],
      [11, 1],
      [15, 5],
      [15, 11],
      [11, 15],
      [5, 15],
      [1, 11],
      [1, 5],
    ],
    E.concrete,
  );
  base.bevel(E.concreteLight, E.concreteDark);
  px.blit(base);
  for (const [x, y] of [
    [3, 5],
    [12, 5],
    [3, 10],
    [12, 10],
  ] as const) {
    rivet(px, x, y, E.concreteLight, E.concreteDark);
  }
  // twin barrels (pointing down)
  for (const bx of [5, 10]) {
    px.rect(bx, 8, 1, 8, E.barrel);
    px.set(bx, 15, E.steelLight);
  }
  sphere(px, 8, 7, 4.2, 4, OLIVE);
  px.rect(6, 6, 4, 1, E.oliveDeep);
  px.set(7, 4, E.oliveHi);
  px.outline(E.outline);
}

function fuelDepot(px: Px): void {
  px.ring(9, 9, 7.6, 8.9, E.steelDark);
  for (let a = 0; a < 16; a++) {
    const ang = (a / 16) * Math.PI * 2;
    px.set(9 + Math.cos(ang) * 8.2, 9 + Math.sin(ang) * 8.2, E.steelLight);
  }
  sphere(px, 9, 9, 7.2, 7.2, [E.oliveDeep, E.oliveDark, E.olive, E.oliveLight, E.oliveHi]);
  // roof seams
  for (let a = 0; a < 6; a++) {
    const ang = (a / 6) * Math.PI * 2 + 0.3;
    px.line(9 + Math.cos(ang) * 2.5, 9 + Math.sin(ang) * 2.5, 9 + Math.cos(ang) * 6.5, 9 + Math.sin(ang) * 6.5, E.oliveDeep);
  }
  px.disc(9, 9, 2.2, E.steel);
  px.disc(8.6, 8.6, 1.1, E.steelHi);
  // hazard stencil arc
  for (let a = 0; a < 5; a++) {
    const ang = Math.PI * 0.6 + a * 0.22;
    px.set(9 + Math.cos(ang) * 5, 9 + Math.sin(ang) * 5, a % 2 ? E.hazard : E.outline);
  }
  px.outline(E.outline);
}

function bombDepot(px: Px): void {
  const shell = new Px(px.w, px.h);
  shell.rect(1, 1, 18, 18, E.concrete);
  shell.bevel(E.concreteLight, E.concreteDark);
  px.blit(shell);
  // camo roof (rear half)
  px.paint((x, y) =>
    x > 1 && x < 18 && y > 1 && y < 9 ? ramp([E.oliveDark, E.olive, E.oliveLight], vnoise(x, y, 4, 0, 31), x, y) : null,
  );
  px.rect(2, 9, 16, 1, E.oliveDeep);
  // open bay with racked bombs (front)
  px.rect(3, 10, 14, 8, E.muzzle);
  for (const bx of [4, 8, 12]) {
    px.rect(bx, 11, 3, 6, E.oliveDark);
    px.rect(bx, 11, 1, 6, E.oliveLight);
    px.rect(bx + 1, 11, 1, 1, E.oliveHi);
    px.rect(bx, 16, 3, 1, E.steel);
  }
  px.rect(3, 17, 14, 1, E.hazard);
  for (let x = 3; x < 17; x += 2) px.set(x, 17, E.outline);
  px.outline(E.outline);
}

function supplyConvoy(px: Px): void {
  // wheels
  for (const wy of [4, 11, 18, 27]) {
    px.rect(0, wy, 3, 4, E.tread);
    px.rect(17, wy, 3, 4, E.tread);
    px.set(1, wy + 1, E.treadLight);
    px.set(18, wy + 1, E.treadLight);
  }
  // cargo bed with tarp
  const bed = new Px(px.w, px.h);
  bed.rect(2, 1, 16, 22, E.tan);
  bed.bevel(E.tanHi, E.tanDark);
  px.blit(bed);
  for (let y = 4; y < 22; y += 4) {
    px.rect(3, y, 14, 1, E.tanDark);
    px.rect(3, y + 1, 14, 1, E.tanLight);
  }
  for (const rx of [6, 13]) for (let y = 2; y < 22; y += 2) px.set(rx, y, E.tanDark);
  // cab (front = bottom)
  const cab = new Px(px.w, px.h);
  cab.rect(3, 24, 14, 9, E.olive);
  cab.bevel(E.oliveHi, E.oliveDeep);
  px.blit(cab);
  px.rect(5, 29, 10, 2, E.glass);
  px.rect(5, 29, 3, 1, E.glassHi);
  px.rect(4, 32, 2, 1, E.tanHi);
  px.rect(14, 32, 2, 1, E.tanHi);
  px.outline(E.outline);
}

function fighterScout(px: Px): void {
  const body = new Px(px.w, px.h);
  polySym(
    body,
    [
      [8, 7],
      [0.5, 4],
      [0.5, 6.5],
      [8, 11],
    ],
    E.steel,
  );
  polySym(
    body,
    [
      [8, 1],
      [4, 0],
      [4, 1.8],
      [8, 3.5],
    ],
    E.steel,
  );
  body.rect(6, 0, 4, 14, E.steel);
  body.rect(7, 14, 2, 2, E.steel);
  body.bevel(E.steelHi, E.steelDark);
  px.blit(body);
  // olive wing camo + roundel-free enemy markings
  px.paint((x, y) => (body.solid(x, y) && (x < 3 || x > 12) && y >= 4 && y <= 8 ? E.oliveDark : null));
  px.rect(7, 9, 2, 3, E.glass);
  px.set(7, 9, E.glassHi);
  px.rect(7, 1, 2, 2, E.steelDeep);
  px.outline(E.outline);
}

function flankInterceptor(px: Px): void {
  const body = new Px(px.w, px.h);
  polySym(
    body,
    [
      [9, 2],
      [1, 10],
      [1, 13],
      [9, 12],
    ],
    E.steel,
  );
  polySym(
    body,
    [
      [9, 0.5],
      [6, 0.5],
      [6, 3],
      [9, 4],
    ],
    E.steelDark,
  );
  body.rect(7, 0, 4, 17, E.steel);
  body.rect(8, 17, 2, 1, E.steel);
  body.bevel(E.steelHi, E.steelDark);
  px.blit(body);
  // hazard chevrons on wing roots
  for (let i = 0; i < 3; i++) {
    px.set(4 + i, 10 + i, E.warnRed);
    px.set(13 - i, 10 + i, E.warnRed);
  }
  px.rect(8, 11, 2, 3, E.glass);
  px.set(8, 11, E.glassHi);
  px.rect(7, 0, 1, 2, E.muzzle);
  px.rect(10, 0, 1, 2, E.muzzle);
  px.outline(E.outline);
}

function missileCorvette(px: Px): void {
  const hull = new Px(px.w, px.h);
  hull.poly(
    [
      [6, 1],
      [18, 1],
      [20, 4],
      [20, 15],
      [12, 21.5],
      [4, 15],
      [4, 4],
    ],
    E.steel,
  );
  hull.bevel(E.steelHi, E.steelDark);
  px.blit(hull);
  // deck plates
  px.rect(8, 4, 8, 9, E.steelDark);
  plate(px, 8, 4, 8, 4, E.steelLight, E.steel, E.steelDark);
  plate(px, 8, 8, 8, 5, E.steelLight, E.steel, E.steelDark);
  // missile racks: steel tubes with dark mouths
  for (const rx of [0, 20]) {
    px.rect(rx, 6, 4, 10, E.oliveDark);
    px.rect(rx, 6, 4, 1, E.oliveLight);
    for (let i = 0; i < 3; i++) {
      px.set(rx + 1, 8 + i * 3, E.muzzle);
      px.set(rx + 2, 8 + i * 3, E.muzzle);
      px.set(rx + 1, 9 + i * 3, E.steelLight);
    }
  }
  // bridge + glass
  px.rect(10, 14, 4, 3, E.glass);
  px.rect(10, 14, 2, 1, E.glassHi);
  // engine pods
  px.rect(7, 0, 3, 2, E.steelDeep);
  px.rect(14, 0, 3, 2, E.steelDeep);
  px.outline(E.outline);
}

function heavyGunship(px: Px): void {
  const body = new Px(px.w, px.h);
  // straight heavy wing
  body.rect(0, 9, 30, 6, E.olive);
  body.rect(1, 8, 28, 1, E.olive);
  // fuselage
  body.rect(12, 0, 6, 26, E.olive);
  body.rect(13, 25, 4, 1, E.olive);
  // tailplane
  body.rect(8, 1, 14, 3, E.olive);
  body.bevel(E.oliveHi, E.oliveDeep);
  px.blit(body);
  // wing panel lines + rivets
  for (let x = 2; x < 28; x += 4) px.set(x, 12, E.oliveDark);
  px.rect(1, 14, 28, 1, E.oliveDark);
  // engine nacelles with prop discs
  for (const nx of [5, 22]) {
    const n = new Px(px.w, px.h);
    n.rect(nx, 6, 3, 12, E.steel);
    n.bevel(E.steelHi, E.steelDark);
    px.blit(n);
    px.rect(nx - 2, 18, 7, 1, AIRFRAME.prop, 150);
    px.set(nx + 1, 18, E.steelHi);
  }
  // dorsal turret + glazed nose
  sphere(px, 15, 6, 2.6, 2.6, STEEL);
  px.rect(14, 2, 2, 2, E.barrel);
  px.rect(13, 21, 4, 3, E.glass);
  px.rect(13, 21, 2, 1, E.glassHi);
  px.set(15, 24, E.glassHi);
  px.outline(E.outline);
}

function bossDrone(px: Px): void {
  for (const [x, y] of [
    [0, 5],
    [10, 5],
  ] as const) {
    px.rect(x, y, 2, 2, E.steelDark);
  }
  px.rect(5, 0, 2, 2, E.steelDark);
  sphere(px, 6, 6, 4.4, 4.4, STEEL);
  px.disc(6, 7, 1.8, BOSS_S1.coreDark);
  px.disc(6, 7, 1, BOSS_S1.coreLight);
  px.set(5, 6, BOSS_S1.coreHot);
  px.outline(E.outline);
}

function blimpRedCarrier(px: Px): void {
  const cx = px.w / 2;
  // tail fins (top)
  const fins = new Px(px.w, px.h);
  polySym(
    fins,
    [
      [9, 2],
      [1.5, 0.5],
      [1.5, 6],
      [9, 9],
    ],
    E.blimpRedDark,
  );
  fins.rect(12, 0, 2, 6, E.blimpRedDark);
  fins.bevel(E.blimpRed, E.blimpRedDeep);
  px.blit(fins);
  sphere(px, cx, 23, 10.6, 20.6, [E.blimpRedDeep, E.blimpRedDark, E.blimpRed, E.blimpRedLight, E.blimpRedHi]);
  // gore seams
  px.shadeSolid((x, y) => {
    const dx = x + 0.5 - cx;
    if (y < 4 || y > 42) return null;
    const k = Math.round(dx / 4.5);
    if (k !== 0 && Math.abs(dx - k * 4.5) < 0.5 && hash(x, y, 5) < 0.85) return E.blimpRedDeep;
    return null;
  });
  // steel girth bands + carrier emblem
  for (const by of [14, 32]) {
    px.paint((x, y) => {
      if (y !== by || !px.solid(x, y)) return null;
      return x < cx - 4 ? E.steelLight : E.steel;
    });
  }
  px.disc(cx, 23, 4, E.tanHi);
  px.disc(cx, 23, 3, E.blimpRedDark);
  px.ascii(['.#.', '###', '.#.'], { '#': E.tanHi }, 12, 22);
  px.outline(E.outline);
}

function zeppelinRetrofit(px: Px): void {
  const cx = px.w / 2;
  // brass tail fins
  const fins = new Px(px.w, px.h);
  polySym(
    fins,
    [
      [13, 3],
      [3, 0.5],
      [3, 8],
      [13, 12],
    ],
    E.brass,
  );
  fins.rect(17, 0, 2, 8, E.brass);
  fins.bevel(E.brassLight, E.brassDeep);
  px.blit(fins);
  // engine pods
  for (const ex of [0, 31]) {
    const pod = new Px(px.w, px.h);
    pod.rect(ex, 20, 5, 12, E.slate);
    pod.bevel(E.slateHi, E.slateDeep);
    px.blit(pod);
    px.rect(ex - 1, 32, 7, 1, AIRFRAME.prop, 150);
    px.rect(ex + 1, 22, 3, 1, E.slateDeep);
  }
  sphere(px, cx, 28, 13.6, 25.4, [E.slateDeep, E.slateDark, E.slate, E.slateLight, E.slateHi]);
  // brass armour bands with rivets
  for (const by of [10, 19, 28, 37, 46]) {
    for (let x = 0; x < px.w; x++) {
      if (!px.solid(x, by) || x < 4 || x > 31) continue;
      const lit = x < cx - 3;
      px.set(x, by, lit ? E.brassLight : E.brass);
      px.set(x, by + 1, lit ? E.brass : E.brassDark);
      if (mod(x, 3) === 0) px.set(x, by, E.brassHi);
    }
  }
  // armoured brass nose cone (front = bottom)
  px.paint((x, y) => {
    if (y < 48 || !px.solid(x, y)) return null;
    return ramp([E.brassDeep, E.brassDark, E.brass, E.brassLight], 1 - (x + 0.5 - (cx - 5)) / 14, x, y);
  });
  px.outline(E.outline);
}

// ─────────────────────────────────────────────────────────────────────────────
// L5 — Destructible Ordnance (charcoal steel + ice-white/silver warhead ONLY)
// ─────────────────────────────────────────────────────────────────────────────

const O = ORDNANCE;

function ordnanceMissile(px: Px): void {
  const body = new Px(px.w, px.h);
  polySym(
    body,
    [
      [4, 0],
      [0.5, 0],
      [0.5, 3],
      [4, 5],
    ],
    O.steelDark,
  );
  body.rect(2, 1, 4, 11, O.steel);
  body.bevel(O.steelLight, O.steelDeep);
  px.blit(body);
  px.rect(2, 6, 4, 1, O.steelDeep);
  // ice-white warhead
  px.rect(2, 12, 4, 2, O.warhead);
  px.rect(3, 14, 2, 1, O.warhead);
  px.set(2, 12, O.warheadFlash);
  px.set(3, 12, O.warheadFlash);
  px.set(5, 13, O.warheadShade);
  px.set(3, 15, O.warheadShade);
  px.outline(O.outline);
}

function ordnanceMine(px: Px): void {
  const c = 7;
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * Math.PI * 2;
    px.line(c + Math.cos(a) * 4, c + Math.sin(a) * 4, c - 0.5 + Math.cos(a) * 6.2, c - 0.5 + Math.sin(a) * 6.2, O.steel);
  }
  sphere(px, c, c, 4.8, 4.8, [O.steelDeep, O.steelDark, O.steel, O.steelLight]);
  px.disc(c, c, 2, O.warheadShade);
  px.disc(c - 0.4, c - 0.4, 1.3, O.warhead);
  px.set(c - 1, c - 1, O.warheadFlash);
  px.outline(O.outline);
}

function ordnanceHeavyRocket(px: Px): void {
  const body = new Px(px.w, px.h);
  polySym(
    body,
    [
      [6, 0],
      [0.5, 0],
      [0.5, 4],
      [6, 7],
    ],
    O.steelDark,
  );
  body.rect(3, 1, 6, 14, O.steel);
  body.bevel(O.steelLight, O.steelDeep);
  px.blit(body);
  for (const by of [4, 8, 12]) px.rect(3, by, 6, 1, O.steelDeep);
  px.rect(5, 0, 2, 1, O.exhaust);
  // warhead cone
  px.poly(
    [
      [3, 15],
      [9, 15],
      [7, 19.5],
      [5, 19.5],
    ],
    O.warhead,
  );
  px.rect(4, 15, 2, 2, O.warheadFlash);
  px.set(8, 16, O.warheadShade);
  px.set(7, 18, O.warheadShade);
  px.outline(O.outline);
}

// ─────────────────────────────────────────────────────────────────────────────
// L3 — Sector 1 Boss: Siege-Tank Colossus
// ─────────────────────────────────────────────────────────────────────────────

const B = BOSS_S1;
const ARMOR: Ramp = [B.armorDeep, B.armorDark, B.armor, B.armorLight, B.armorHi];
const BOSS_TURRET_SOCKETS = {
  fl: [34, 52],
  fr: [81, 52],
  rl: [34, 22],
  rr: [81, 22],
} as const;

function bossHull(px: Px): void {
  // tread wells (scrolling treads overlay these)
  px.rect(0, 2, 20, 72, E.tread);
  px.rect(96, 2, 20, 72, E.tread);
  for (const wx of [2, 98]) for (let y = 6; y < 72; y += 11) px.disc(wx + 8, y + 4, 4.2, E.treadLight);
  // armoured sponsons with rivet rows
  for (const [sx, lit] of [
    [16, true],
    [92, false],
  ] as const) {
    plate(px, sx, 4, 8, 68, lit ? B.armorHi : B.armorLight, B.armor, B.armorDeep);
    for (let y = 7; y < 70; y += 5) rivet(px, sx + 2, y, E.rivet, B.armorDeep);
    for (let y = 9; y < 70; y += 5) rivet(px, sx + 5, y, E.rivet, B.armorDeep);
  }
  // main deck with weathered plates
  px.paint((x, y) =>
    x >= 24 && x < 92 && y >= 6 && y < 70
      ? ramp(ARMOR, 0.45 + (vnoise(x, y, 6, 0, 404) - 0.5) * 0.35 + (hash(x, y, 405) - 0.5) * 0.12, x, y)
      : null,
  );
  const plates: readonly (readonly [number, number, number, number])[] = [
    [24, 6, 34, 16],
    [58, 6, 34, 16],
    [24, 22, 18, 46],
    [74, 22, 18, 46],
    [42, 54, 32, 14],
  ];
  for (const [x, y, w, h] of plates) {
    px.rect(x, y, w, 1, B.armorHi);
    px.rect(x, y, 1, h, B.armorLight);
    px.rect(x, y + h - 1, w, 1, B.plateSeam);
    px.rect(x + w - 1, y, 1, h, B.plateSeam);
    rivet(px, x + 2, y + 2, E.rivet, B.armorDeep);
    rivet(px, x + w - 4, y + 2, E.rivet, B.armorDeep);
    rivet(px, x + 2, y + h - 4, E.rivet, B.armorDeep);
    rivet(px, x + w - 4, y + h - 4, E.rivet, B.armorDeep);
  }
  // rear engine deck: radiator grilles + twin exhaust stacks
  for (let x = 28; x < 88; x += 3) {
    if (x > 52 && x < 64) continue;
    px.rect(x, 9, 1, 9, B.armorDeep);
    px.rect(x + 1, 9, 1, 9, B.armorLight);
  }
  for (const ex of [55, 61]) {
    px.disc(ex, 13, 3.4, B.charDeep);
    px.ring(ex, 13, 2.6, 3.4, E.steel);
    px.disc(ex - 0.6, 12.4, 1.2, B.char);
  }
  // front glacis + dozer blade (front = bottom)
  px.paint((x, y) => (x >= 22 && x < 94 && y >= 68 && y < 72 ? ramp(ARMOR, 0.35 - (y - 68) * 0.08, x, y) : null));
  const blade = new Px(px.w, px.h);
  blade.rect(18, 71, 80, 5, E.steel);
  blade.bevel(E.steelHi, E.steelDeep);
  px.blit(blade);
  for (let x = 20; x < 96; x += 6) px.rect(x, 72, 1, 3, E.steelDark);
  // hazard corners
  for (let i = 0; i < 6; i++) {
    px.set(24 + i, 66 - i, E.hazard);
    px.set(91 - i, 66 - i, E.hazard);
  }
  // headlights
  for (const hx of [30, 85]) {
    px.rect(hx, 69, 3, 2, E.steelDeep);
    px.set(hx, 69, FX.flashCream);
  }
  // turret sockets
  for (const [sx, sy] of Object.values(BOSS_TURRET_SOCKETS)) {
    px.disc(sx, sy, 11, B.plateSeam);
    px.ring(sx, sy, 9.2, 11, E.steelDark);
    px.disc(sx, sy, 9.2, B.armorDeep);
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2;
      px.set(sx + Math.cos(a) * 10.1, sy + Math.sin(a) * 10.1, E.rivet);
    }
  }
  // core bay frame (32×28 core sits centred at 58,38)
  px.rect(41, 23, 34, 30, B.plateSeam);
  px.rect(42, 24, 32, 28, B.coreFrame);
  for (const [bx, by] of [
    [43, 25],
    [71, 25],
    [43, 49],
    [71, 49],
  ] as const) {
    rivet(px, bx, by);
  }
  px.outline(E.outline);
}

function bossTreads(px: Px, phase: number): void {
  for (const tx of [0, 96]) {
    for (let y = 2; y < 74; y++) {
      const link = mod(y + phase, 4);
      for (let x = tx; x < tx + 20; x++) {
        const edge = x === tx || x === tx + 19;
        let c: number = link === 0 ? E.treadLight : link === 1 ? E.steelDark : E.tread;
        if (edge) c = E.steelDeep;
        if (link === 0 && (x === tx + 6 || x === tx + 13)) c = E.steel; // cleat guides
        if (link === 2 && x > tx + 2 && x < tx + 17 && mod(x, 4) === 0) c = E.steelDark;
        px.set(x, y, c);
      }
    }
  }
  px.outline(E.outline);
}

function coreFrame(px: Px): void {
  px.rect(0, 0, 32, 28, B.coreFrame);
  px.rect(0, 0, 32, 1, E.steelLight);
  px.rect(0, 0, 1, 28, E.steelLight);
  px.rect(0, 27, 32, 1, E.steelDeep);
  px.rect(31, 0, 1, 28, E.steelDeep);
  for (const [x, y] of [
    [1, 1],
    [29, 1],
    [1, 25],
    [29, 25],
  ] as const) {
    rivet(px, x, y);
  }
}

function bossCoreLocked(px: Px): void {
  coreFrame(px);
  for (const [sx, w] of [
    [3, 13],
    [16, 13],
  ] as const) {
    const sh = new Px(px.w, px.h);
    sh.rect(sx, 3, w, 22, B.shutter);
    sh.bevel(B.shutterHi, E.steelDeep);
    px.blit(sh);
    // diagonal reinforcement ribs
    for (let i = 0; i < 18; i += 6) px.line(sx + 1, 5 + i, sx + w - 2, 9 + i, B.shutterLight);
    rivet(px, sx + 2, 5);
    rivet(px, sx + w - 3, 5);
    rivet(px, sx + 2, 21);
    rivet(px, sx + w - 3, 21);
  }
  px.rect(15, 3, 2, 22, E.steelDeep);
  // locking bar + hazard teeth across the seam
  px.rect(12, 12, 8, 4, E.steelDark);
  px.rect(12, 12, 8, 1, E.steelLight);
  for (let x = 12; x < 20; x += 2) px.set(x, 14, E.hazard);
}

function bossCoreExposed(px: Px): void {
  coreFrame(px);
  // shutters retracted to the frame edges
  for (const sx of [2, 26]) {
    px.rect(sx, 3, 4, 22, B.shutter);
    px.rect(sx, 3, 1, 22, B.shutterHi);
    px.rect(sx + 3, 3, 1, 22, E.steelDeep);
  }
  px.rect(6, 3, 20, 22, B.charDeep);
  // containment ring + conduits
  for (const [x0, y0, x1, y1] of [
    [7, 5, 11, 9],
    [24, 5, 20, 9],
    [7, 22, 11, 18],
    [24, 22, 20, 18],
  ] as const) {
    px.line(x0, y0, x1, y1, E.steelLight);
  }
  px.ring(16, 14, 8.2, 9.4, E.steel);
  // glowing orange-gold reactor
  px.paint((x, y) => {
    const d = Math.hypot((x + 0.5 - 16) / 8.2, (y + 0.5 - 14) / 8.2);
    if (d > 1) return null;
    const flick = (hash(x, y, 606) - 0.5) * 0.12;
    return ramp([B.coreDeep, B.coreDark, B.core, B.coreLight, B.coreHot, B.coreWhite], 1 - d + flick, x, y);
  });
  px.set(13, 11, B.coreWhite);
  px.set(14, 11, B.coreWhite);
}

function bossTurretTwin(px: Px, mirror: boolean): void {
  const c = px.w / 2;
  for (const bx of [6, 10]) {
    px.rect(bx, 9, 2, 9, E.barrel);
    px.rect(bx, 9, 1, 9, E.steel);
    px.rect(bx, 16, 2, 2, E.steelLight);
    px.set(bx, 17, E.muzzle);
  }
  sphere(px, c, c - 1, 7, 6.8, ARMOR);
  px.rect(5, 10, 8, 2, B.armorDark);
  px.rect(5, 10, 8, 1, B.armorLight);
  // commander hatch (mirrored per side)
  const hx = mirror ? 11 : 6;
  px.disc(hx, 5.5, 1.6, B.armorDeep);
  px.set(hx - 1, 4, B.armorHi);
  for (let k = 0; k < 6; k++) {
    const a = (k / 6) * Math.PI * 2 + 0.4;
    px.set(c + Math.cos(a) * 5.4, c - 1 + Math.sin(a) * 5.4, E.rivet);
  }
  px.outline(E.outline);
}

function bossTurretRocket(px: Px): void {
  const box = new Px(px.w, px.h);
  box.rect(2, 2, 16, 16, B.armor);
  box.bevel(B.armorHi, B.armorDeep);
  px.blit(box);
  for (let j = 0; j < 3; j++) {
    for (let i = 0; i < 3; i++) {
      const x = 4 + i * 4;
      const y = 4 + j * 4;
      px.rect(x, y, 3, 3, E.steelDark);
      px.set(x + 1, y + 1, E.muzzle);
      px.set(x, y, E.steelLight);
    }
  }
  px.rect(4, 17, 12, 2, E.steelDark);
  px.outline(E.outline);
}

function bossTurretGatling(px: Px): void {
  // rotary barrel cluster pointing down
  for (const bx of [7, 9, 11]) {
    px.rect(bx, 10, 2, 10, E.barrel);
    px.set(bx, 10, E.steel);
  }
  px.rect(6, 17, 8, 2, E.steelDark);
  px.rect(6, 17, 8, 1, E.steelLight);
  sphere(px, 10, 9, 7.6, 7.6, ARMOR);
  px.ring(10, 9, 3.4, 4.4, B.armorDeep);
  px.disc(10, 9, 3.4, E.steel);
  px.disc(9.4, 8.4, 1.4, E.steelHi);
  px.outline(E.outline);
}

function bossTurretWreck(px: Px): void {
  const c = px.w / 2;
  px.paint((x, y) => {
    const d = Math.hypot(x + 0.5 - c, y + 0.5 - c) / (7.6 * (0.85 + 0.3 * vnoise(x, y, 3, 0, 707)));
    if (d > 1) return null;
    if (d < 0.45) return ramp([B.charDeep, B.char], d / 0.45, x, y);
    return ramp([B.char, B.charLight, B.armorDark], (d - 0.45) / 0.55 + (hash(x, y, 708) - 0.5) * 0.4, x, y);
  });
  // snapped barrel stub + embers
  px.rect(7, 11, 2, 4, E.barrel);
  px.set(7, 14, B.charDeep);
  for (const [x, y] of [
    [8, 8],
    [10, 9],
    [6, 7],
  ] as const) {
    px.set(x, y, B.emberDim);
  }
  px.outline(B.charDeep);
}

// ─────────────────────────────────────────────────────────────────────────────
// L5 — Explosions & Pickups
// ─────────────────────────────────────────────────────────────────────────────

const FIRE: Ramp = [FX.smokeDark, FX.smoke, FX.fireDeep, FX.fireRed, FX.fireOrange, FX.fireYellow, FX.flashCream, FX.flashWhite];

function explosion(px: Px, frame: number, frames: number, seed: number): void {
  const size = px.w;
  const c = size / 2;
  const p = frame / (frames - 1);
  const grow = 1 - (1 - p) * (1 - p);
  const R = (size / 2 - 0.5) * (0.32 + 0.68 * grow);
  const cell = size > 20 ? 5 : 3;
  px.paint((x, y) => {
    const d = Math.hypot(x + 0.5 - c, y + 0.5 - c);
    const n = vnoise(x, y, cell, 0, seed + frame * 17);
    const rr = d / (R * (0.78 + 0.44 * n));
    if (rr > 1) return null;
    if (p > 0.45 && hash(x, y, seed + frame * 7) < (p - 0.45) * 1.6 * (0.3 + rr)) return null;
    const heat = (1 - rr) * (1.3 - p * 1.15) + (n - 0.5) * 0.35 + (frame === 0 ? 0.4 : 0);
    return ramp(FIRE, heat * 1.05, x, y);
  });
  if (frame === 0) {
    const arm = Math.round(size / 5);
    for (let k = -arm; k <= arm; k++) {
      const c2 = Math.abs(k) > arm - 1 ? FX.flashCream : FX.flashWhite;
      px.set(c + k, c - 0.5, c2);
      px.set(c - 0.5, c + k, c2);
    }
  }
  if (frame >= 1 && frame <= frames - 2) {
    for (let k = 0; k < (size > 20 ? 10 : 4); k++) {
      const a = hash(k, frame, seed + 3) * Math.PI * 2;
      const r = R * (0.95 + hash(k, frame, seed + 4) * 0.5);
      px.set(c + Math.cos(a) * r, c + Math.sin(a) * r, FX.spark);
    }
  }
}

function bombRing(px: Px): void {
  const c = px.w / 2;
  px.paintA((x, y) => {
    const d = Math.hypot(x + 0.5 - c, y + 0.5 - c);
    const u = d - 28.5;
    if (Math.abs(u) < 0.9) return [FX.ring, 255];
    if (Math.abs(u) < 2.4) return [u > 0 ? FX.ringWarm : FX.flashCream, 230];
    if (u < 0 && u > -9 && bayer(x, y) < (1 + u / 9) * 0.45) return [FX.flashCream, 110];
    return null;
  });
}

function badge(px: Px, fill: Ramp, rim: number, rimDark: number): void {
  const s = px.w;
  const shape = new Px(s, s);
  shape.poly(
    [
      [2, 0],
      [s - 2, 0],
      [s, 2],
      [s, s - 2],
      [s - 2, s],
      [2, s],
      [0, s - 2],
      [0, 2],
    ],
    rim,
  );
  shape.bevel(rim, rimDark);
  px.blit(shape);
  px.paint((x, y) => (x >= 1 && y >= 1 && x < s - 1 && y < s - 1 && shape.solid(x - 1, y) && shape.solid(x + 1, y) && shape.solid(x, y - 1) && shape.solid(x, y + 1)
    ? ramp(fill, 1 - (x + y) / (2 * s), x, y)
    : null));
}

function pickupP(px: Px): void {
  badge(px, [PICKUP.badgeDeep, PICKUP.badge, PICKUP.badgeLight], PICKUP.rimGold, PICKUP.rimGoldDark);
  const glyph = ['####.', '##.##', '##.##', '####.', '##...', '##...', '##...'];
  px.ascii(glyph, { '#': PICKUP.badgeDeep }, 4, 3);
  px.ascii(glyph, { '#': PICKUP.letter }, 3, 2);
}

/** Glint frame of the `P` badge: a gold-white diagonal sweep across the rim + a star sparkle. */
function pickupPGlint(px: Px): void {
  pickupP(px);
  for (let y = 0; y < px.h; y++) {
    for (let x = 0; x < px.w; x++) {
      if (!px.solid(x, y)) continue;
      const diag = x + y;
      if (diag === 4 || diag === 5) px.set(x, y, diag === 4 ? POWER.goldHi : POWER.gold);
    }
  }
  px.set(px.w - 3, 1, POWER.goldHi);
  px.set(px.w - 2, 2, PICKUP.letter);
  px.set(px.w - 3, 3, POWER.goldHi);
  px.set(px.w - 4, 2, POWER.goldHi);
}

function pickupMedal(px: Px): void {
  sphere(px, 6, 6, 5.8, 5.8, [PICKUP.medalDeep, PICKUP.medalDark, PICKUP.medal, PICKUP.medalLight, PICKUP.medalHi]);
  px.ring(6, 6, 4.3, 5.0, PICKUP.medalDark);
  const bolt: Pt[] = [
    [7.4, 1.6],
    [3.2, 6.6],
    [5.6, 6.6],
    [4.4, 10.6],
    [8.8, 5.2],
    [6.4, 5.2],
    [7.8, 1.6],
  ];
  px.poly(bolt, PICKUP.bolt);
  px.set(6, 3, PICKUP.medalHi);
  px.set(5, 4, PICKUP.medalHi);
  px.outline(PICKUP.outline);
}

function pickupBomb(px: Px): void {
  badge(px, [PICKUP.bombBadge, PICKUP.bombBadgeLight], PICKUP.rimGold, PICKUP.rimGoldDark);
  sphere(px, 5.5, 7, 3.2, 3.2, [PICKUP.bombBody, PICKUP.bombBody, PICKUP.bombHi]);
  px.rect(7, 3, 2, 2, PICKUP.bombBody);
  px.set(9, 2, PICKUP.fuse);
  px.set(10, 1, FX.spark);
}

function pickupSalvage(px: Px): void {
  const c = 5;
  for (let k = 0; k < 6; k++) {
    const a = (k / 6) * Math.PI * 2;
    px.rect(Math.round(c - 1 + Math.cos(a) * 3.6), Math.round(c - 1 + Math.sin(a) * 3.6), 2, 2, PICKUP.salvage);
  }
  sphere(px, c, c, 3.4, 3.4, [PICKUP.salvageDark, PICKUP.salvage, PICKUP.salvageHi]);
  px.disc(c, c, 1.2, PICKUP.outline);
  px.set(3, 3, PICKUP.medalLight);
  px.outline(PICKUP.outline);
}

function pickupFragment(px: Px): void {
  px.poly(
    [
      [2, 1],
      [9, 0.5],
      [11.5, 5],
      [8, 7],
      [10, 11.5],
      [3, 10],
      [0.5, 6],
    ],
    PICKUP.fragment,
  );
  px.bevel(PICKUP.fragmentLight, PICKUP.blueprintDark);
  px.shadeSolid((x, y) => ((mod(x, 3) === 0 || mod(y, 3) === 0) && x > 1 && y > 1 && x < 10 && y < 10 ? PICKUP.blueprintLine : null));
  px.outline(PICKUP.outline);
}

function pickupBlueprint(px: Px): void {
  const sheet = new Px(px.w, px.h);
  sheet.rect(1, 2, 10, 8, PICKUP.blueprint);
  sheet.bevel(PICKUP.fragmentLight, PICKUP.blueprintDark);
  px.blit(sheet);
  for (let x = 3; x < 10; x += 2) px.rect(x, 4, 1, 5, PICKUP.blueprintDark);
  px.rect(3, 5, 6, 1, PICKUP.blueprintLine);
  px.rect(3, 7, 4, 1, PICKUP.blueprintLine);
  px.rect(7, 6, 2, 2, PICKUP.blueprintLine);
  // rolled ends
  px.rect(0, 1, 2, 10, PICKUP.blueprintDark);
  px.rect(10, 1, 2, 10, PICKUP.blueprintDark);
  px.rect(0, 1, 1, 10, PICKUP.fragmentLight);
  px.rect(5, 1, 2, 10, PICKUP.rimGold);
  px.outline(PICKUP.outline);
}

function rescueBeacon(px: Px, pulse: 0 | 1): void {
  const c = 8;
  const r = pulse ? 7.4 : 6.2;
  px.ring(c, c, r - (pulse ? 1.6 : 1.2), r, pulse ? PICKUP.beaconRing : PICKUP.beaconRingDark);
  px.ring(c, c, r - 0.6, r, PICKUP.beaconRing);
  px.disc(c, c, 3.4, PICKUP.beaconRingDark);
  px.rect(7, 4, 2, 8, PICKUP.beaconCore);
  px.rect(4, 7, 8, 2, PICKUP.beaconCore);
  if (pulse) px.disc(c, c, 1.3, PICKUP.beaconRing);
  px.outline(PICKUP.outline);
}

// ─────────────────────────────────────────────────────────────────────────────
// L6 — Enemy bullets (EXCLUSIVE magenta body + white core + dark outline)
// ─────────────────────────────────────────────────────────────────────────────

type BulletShape = 'orb' | 'diamond' | 'needle';

function bullet(px: Px, shape: BulletShape, outlinePx: 1 | 2): void {
  const cx = px.w / 2;
  const cy = px.h / 2;
  const rx = cx - outlinePx;
  const ry = cy - outlinePx;
  const field = (x: number, y: number): number => {
    const dx = Math.abs(x + 0.5 - cx) / rx;
    const dy = Math.abs(y + 0.5 - cy) / ry;
    if (shape === 'orb') return Math.hypot(dx, dy);
    if (shape === 'diamond') return dx + dy;
    return dx + dy * dy; // needle: lens tapering at both tips
  };
  const core = shape === 'orb' ? 0.36 : shape === 'diamond' ? 0.42 : 0.4;
  px.paint((x, y) => {
    const d = field(x, y);
    if (d > 1.02) return null;
    if (d <= core) return ENEMY_BULLET.core;
    if (d <= 0.74) return ENEMY_BULLET.body;
    return ENEMY_BULLET.outerGlow;
  });
  for (let i = 0; i < outlinePx; i++) px.outline(ENEMY_BULLET.outline, i > 0 || shape === 'orb');
}

// ─────────────────────────────────────────────────────────────────────────────
// L7/L8 — Hitboxes & in-world HUD
// ─────────────────────────────────────────────────────────────────────────────

function hitbox(px: Px, rim: number): void {
  px.rect(1, 1, 4, 4, HUD.hitboxCore);
  px.outline(rim);
}

function grazeRing(px: Px): void {
  const c = px.w / 2;
  px.paintA((x, y) => {
    const d = Math.hypot(x + 0.5 - c, y + 0.5 - c);
    if (Math.abs(d - 15.6) > 0.6) return null;
    return [HUD.graze, bayer(x, y) < 0.5 ? 200 : 130];
  });
}

function shatterRing(px: Px): void {
  const c = px.w / 2;
  px.paintA((x, y) => {
    const dx = x + 0.5 - c;
    const dy = y + 0.5 - c;
    const d = Math.hypot(dx, dy);
    const ang = Math.atan2(dy, dx);
    const crack = Math.floor(((ang + Math.PI) / (Math.PI * 2)) * 14);
    const gap = hash(crack, 0, 808) < 0.35 && Math.abs(Math.sin(ang * 7)) < 0.18;
    const u = d - 34.5;
    if (gap) return null;
    if (Math.abs(u) < 0.8) return [HUD.shatterCore, 255];
    if (Math.abs(u) < 2) return [HUD.shatter, 220];
    if (u < 0 && u > -6 && bayer(x, y) < (1 + u / 6) * 0.35) return [HUD.shatter, 120];
    return null;
  });
  // flung shards
  for (let k = 0; k < 10; k++) {
    const a = hash(k, 1, 809) * Math.PI * 2;
    const r = 30 + hash(k, 2, 809) * 5;
    px.set(c + Math.cos(a) * r, c + Math.sin(a) * r, HUD.shatterCore);
  }
}

function bossPip(px: Px, alive: boolean): void {
  if (alive) {
    px.disc(3, 3, 2.6, HUD.pipAlive);
    px.set(2, 2, HUD.pipAliveHi);
  } else {
    px.disc(3, 3, 2.6, HUD.pipDead);
    px.line(1, 1, 4, 4, HUD.pipDeadX);
    px.line(4, 1, 1, 4, HUD.pipDeadX);
  }
  px.outline(HUD.pipOutline);
}

// ─────────────────────────────────────────────────────────────────────────────
// Sprite manifest (single source of truth for ids, sizes, layers, anchors)
// ─────────────────────────────────────────────────────────────────────────────

interface SpriteSpec {
  readonly w: number;
  readonly h: number;
  readonly layer: RenderLayerId;
  readonly anchor?: readonly [number, number];
  readonly paint: (px: Px) => void;
}

const TILE_ANCHOR = [0, 0] as const;
const tile = (paint: (px: Px) => void): SpriteSpec => ({ w: TS, h: TS, layer: 'L0_Terrain', anchor: TILE_ANCHOR, paint });
const at = (w: number, h: number, layer: RenderLayerId, paint: (px: Px) => void): SpriteSpec => ({ w, h, layer, paint });
const MUZZLE_ANCHOR = [0.5, 1] as const;

const SPRITES = {
  // L0 terrain
  tile_s1_grass_0: tile((px) => turf(px, 101)),
  tile_s1_grass_1: tile((px) => forest(px, 202)),
  tile_s1_grass_2: tile((px) => ridge(px, 303)),
  tile_s1_road_v: tile((px) => roadV(px, 404)),
  tile_s1_road_bend: tile((px) => roadBend(px, 404)),
  tile_s1_river_0: tile((px) => river(px, 505, 0)),
  tile_s1_river_1: tile((px) => river(px, 505, 5)),
  tile_s1_bridge: tile((px) => bridge(px, 505)),
  cloud_shadow_0: at(64, 48, 'L0_Terrain', cloudShadow),
  cloud_wisp_0: at(64, 48, 'L0_Terrain', cloudWisp),
  // L1 ground FX
  crater_sm: at(16, 16, 'L1_GroundFX', (px) => crater(px, 11)),
  crater_lg: at(28, 28, 'L1_GroundFX', (px) => crater(px, 12)),
  napalm_scorch_0: at(24, 24, 'L1_GroundFX', (px) => napalmScorch(px, 21)),
  napalm_scorch_1: at(24, 24, 'L1_GroundFX', (px) => napalmScorch(px, 22)),
  // L3 players
  plane_p1_center: at(20, 22, 'L3_AirUnits', (px) => plane(px, PLAYER.p1, 0)),
  plane_p1_left: at(20, 22, 'L3_AirUnits', (px) => plane(px, PLAYER.p1, -1)),
  plane_p1_right: at(20, 22, 'L3_AirUnits', (px) => plane(px, PLAYER.p1, 1)),
  plane_p2_center: at(20, 22, 'L3_AirUnits', (px) => plane(px, PLAYER.p2, 0)),
  plane_p2_left: at(20, 22, 'L3_AirUnits', (px) => plane(px, PLAYER.p2, -1)),
  plane_p2_right: at(20, 22, 'L3_AirUnits', (px) => plane(px, PLAYER.p2, 1)),
  drone_flank: at(10, 10, 'L3_AirUnits', droneFlank),
  drone_point_defense: at(10, 10, 'L3_AirUnits', dronePointDefense),
  // L4 weapons — Spread: heavy centre chevron (vx === 0) + sleeker angled side pellets
  shot_spread_lv1: at(7, 8, 'L4_PlayerFire', (px) => spread(px, 1, false)),
  shot_spread_lv2: at(7, 9, 'L4_PlayerFire', (px) => spread(px, 2, false)),
  shot_spread_lv3: at(9, 11, 'L4_PlayerFire', (px) => spread(px, 3, false)),
  shot_spread_lv4: at(11, 12, 'L4_PlayerFire', (px) => spread(px, 4, false)),
  shot_spread_lv1_side: at(5, 5, 'L4_PlayerFire', (px) => spread(px, 1, true)),
  shot_spread_lv2_side: at(5, 7, 'L4_PlayerFire', (px) => spread(px, 2, true)),
  shot_spread_lv3_side: at(6, 8, 'L4_PlayerFire', (px) => spread(px, 3, true)),
  shot_spread_lv4_side: at(7, 9, 'L4_PlayerFire', (px) => spread(px, 4, true)),
  shot_spread_flak: at(5, 5, 'L4_PlayerFire', spreadFlak),
  // L4 weapons — Shark Fire temperature ramp (≤ 16×26, +4 px streaming tail), Backdraft per-tier rim, 250 px cap burst-out
  shot_flame_lv1: at(11, 20, 'L4_PlayerFire', (px) => flame(px, 1, 0)),
  shot_flame_lv2: at(13, 22, 'L4_PlayerFire', (px) => flame(px, 2, 1)),
  shot_flame_lv3: at(15, 24, 'L4_PlayerFire', (px) => flame(px, 3, 2)),
  shot_flame_lv3_alt: at(15, 24, 'L4_PlayerFire', (px) => flame(px, 3, 6)),
  shot_flame_lv4: at(16, 26, 'L4_PlayerFire', (px) => flame(px, 4, 3)),
  shot_flame_backdraft_lv1: at(11, 20, 'L4_PlayerFire', (px) => backdraft(px, 1)),
  shot_flame_backdraft_lv2: at(13, 22, 'L4_PlayerFire', (px) => backdraft(px, 2)),
  shot_flame_backdraft_lv3: at(15, 24, 'L4_PlayerFire', (px) => backdraft(px, 3)),
  shot_flame_backdraft_lv4: at(16, 26, 'L4_PlayerFire', (px) => backdraft(px, 4)),
  shot_flame_tip_0: at(16, 16, 'L4_PlayerFire', (px) => flameTip(px, 0)),
  shot_flame_tip_1: at(16, 16, 'L4_PlayerFire', (px) => flameTip(px, 1)),
  // L4 weapons — Emerald Prism Beam: tileable 46 px segments (36 px pitch + 10 px weld overlap,
  // so the column stays welded even at a 43.5 px pitch while the pilot flies straight down)
  shot_beam_lv1: at(6, 46, 'L4_PlayerFire', (px) => beamSegment(px, 1)),
  shot_beam_lv2: at(7, 46, 'L4_PlayerFire', (px) => beamSegment(px, 2)),
  shot_beam_lv3: at(9, 46, 'L4_PlayerFire', (px) => beamSegment(px, 3)),
  shot_beam_lv4: at(11, 46, 'L4_PlayerFire', (px) => beamSegment(px, 4)),
  shot_beam_wing: at(4, 46, 'L4_PlayerFire', (px) => beamSegment(px, 'wing')),
  shot_beam_rail: at(9, 46, 'L4_PlayerFire', beamRail),
  shot_beam_arc: at(6, 16, 'L4_PlayerFire', beamArc),
  // L4 muzzle flares (bottom-centre anchored on the ship nose)
  fx_muzzle_spread: { w: 9, h: 5, layer: 'L4_PlayerFire', anchor: MUZZLE_ANCHOR, paint: muzzleSpread },
  fx_muzzle_flame: { w: 9, h: 8, layer: 'L4_PlayerFire', anchor: MUZZLE_ANCHOR, paint: muzzleFlame },
  fx_muzzle_beam: { w: 9, h: 12, layer: 'L4_PlayerFire', anchor: MUZZLE_ANCHOR, paint: muzzleBeam },
  // L2 ground enemies
  enemy_infantry: at(8, 8, 'L2_GroundUnits', infantry),
  enemy_tank_light: at(18, 20, 'L2_GroundUnits', tankLight),
  enemy_tank_heavy: at(24, 28, 'L2_GroundUnits', tankHeavy),
  enemy_bunker_closed: at(22, 22, 'L2_GroundUnits', (px) => bunker(px, false)),
  enemy_bunker_open: at(22, 22, 'L2_GroundUnits', (px) => bunker(px, true)),
  enemy_aa_turret: at(16, 16, 'L2_GroundUnits', aaTurret),
  enemy_fuel_depot: at(18, 18, 'L2_GroundUnits', fuelDepot),
  enemy_bomb_depot: at(20, 20, 'L2_GroundUnits', bombDepot),
  enemy_supply_convoy: at(20, 34, 'L2_GroundUnits', supplyConvoy),
  // L3 air enemies
  enemy_fighter_scout: at(16, 16, 'L3_AirUnits', fighterScout),
  enemy_flank_interceptor: at(18, 18, 'L3_AirUnits', flankInterceptor),
  enemy_missile_corvette: at(24, 22, 'L3_AirUnits', missileCorvette),
  enemy_heavy_gunship: at(30, 26, 'L3_AirUnits', heavyGunship),
  enemy_boss_drone: at(12, 12, 'L3_AirUnits', bossDrone),
  blimp_red_carrier: at(26, 44, 'L3_AirUnits', blimpRedCarrier),
  zeppelin_retrofit: at(36, 54, 'L3_AirUnits', zeppelinRetrofit),
  // L5 destructible ordnance
  ordnance_missile: at(8, 16, 'L5_ExplosionsPickups', ordnanceMissile),
  ordnance_mine: at(14, 14, 'L5_ExplosionsPickups', ordnanceMine),
  ordnance_heavy_rocket: at(12, 20, 'L5_ExplosionsPickups', ordnanceHeavyRocket),
  // L3 Sector 1 boss
  boss_s1_hull: at(116, 76, 'L3_AirUnits', bossHull),
  boss_s1_treads_0: at(116, 76, 'L3_AirUnits', (px) => bossTreads(px, 0)),
  boss_s1_treads_1: at(116, 76, 'L3_AirUnits', (px) => bossTreads(px, 2)),
  boss_s1_core_locked: at(32, 28, 'L3_AirUnits', bossCoreLocked),
  boss_s1_core_exposed: at(32, 28, 'L3_AirUnits', bossCoreExposed),
  boss_s1_turret_fl: at(18, 18, 'L3_AirUnits', (px) => bossTurretTwin(px, false)),
  boss_s1_turret_fr: at(18, 18, 'L3_AirUnits', (px) => bossTurretTwin(px, true)),
  boss_s1_turret_rl: at(20, 20, 'L3_AirUnits', bossTurretRocket),
  boss_s1_turret_rr: at(20, 20, 'L3_AirUnits', bossTurretGatling),
  boss_s1_turret_wreck: at(18, 18, 'L3_AirUnits', bossTurretWreck),
  // L5 explosions & pickups
  fx_explosion_sm_0: at(16, 16, 'L5_ExplosionsPickups', (px) => explosion(px, 0, 5, 31)),
  fx_explosion_sm_1: at(16, 16, 'L5_ExplosionsPickups', (px) => explosion(px, 1, 5, 31)),
  fx_explosion_sm_2: at(16, 16, 'L5_ExplosionsPickups', (px) => explosion(px, 2, 5, 31)),
  fx_explosion_sm_3: at(16, 16, 'L5_ExplosionsPickups', (px) => explosion(px, 3, 5, 31)),
  fx_explosion_sm_4: at(16, 16, 'L5_ExplosionsPickups', (px) => explosion(px, 4, 5, 31)),
  fx_explosion_lg_0: at(32, 32, 'L5_ExplosionsPickups', (px) => explosion(px, 0, 6, 47)),
  fx_explosion_lg_1: at(32, 32, 'L5_ExplosionsPickups', (px) => explosion(px, 1, 6, 47)),
  fx_explosion_lg_2: at(32, 32, 'L5_ExplosionsPickups', (px) => explosion(px, 2, 6, 47)),
  fx_explosion_lg_3: at(32, 32, 'L5_ExplosionsPickups', (px) => explosion(px, 3, 6, 47)),
  fx_explosion_lg_4: at(32, 32, 'L5_ExplosionsPickups', (px) => explosion(px, 4, 6, 47)),
  fx_explosion_lg_5: at(32, 32, 'L5_ExplosionsPickups', (px) => explosion(px, 5, 6, 47)),
  fx_bomb_ring: at(64, 64, 'L5_ExplosionsPickups', bombRing),
  pickup_p: at(12, 12, 'L5_ExplosionsPickups', pickupP),
  pickup_p_glint: at(12, 12, 'L5_ExplosionsPickups', pickupPGlint),
  fx_beam_splash_0: at(5, 5, 'L5_ExplosionsPickups', (px) => beamSplash(px, 0)),
  fx_beam_splash_1: at(5, 5, 'L5_ExplosionsPickups', (px) => beamSplash(px, 1)),
  pickup_medal: at(12, 12, 'L5_ExplosionsPickups', pickupMedal),
  pickup_bomb: at(12, 12, 'L5_ExplosionsPickups', pickupBomb),
  pickup_salvage: at(10, 10, 'L5_ExplosionsPickups', pickupSalvage),
  pickup_fragment: at(12, 12, 'L5_ExplosionsPickups', pickupFragment),
  pickup_blueprint: at(12, 12, 'L5_ExplosionsPickups', pickupBlueprint),
  rescue_beacon_0: at(16, 16, 'L5_ExplosionsPickups', (px) => rescueBeacon(px, 0)),
  rescue_beacon_1: at(16, 16, 'L5_ExplosionsPickups', (px) => rescueBeacon(px, 1)),
  // L6 enemy bullets
  bullet_enemy_orb: at(8, 8, 'L6_EnemyBullets', (px) => bullet(px, 'orb', 1)),
  bullet_enemy_diamond: at(10, 10, 'L6_EnemyBullets', (px) => bullet(px, 'diamond', 1)),
  bullet_enemy_needle: at(6, 12, 'L6_EnemyBullets', (px) => bullet(px, 'needle', 1)),
  bullet_enemy_orb_hc: at(10, 10, 'L6_EnemyBullets', (px) => bullet(px, 'orb', 2)),
  bullet_enemy_diamond_hc: at(12, 12, 'L6_EnemyBullets', (px) => bullet(px, 'diamond', 2)),
  bullet_enemy_needle_hc: at(8, 14, 'L6_EnemyBullets', (px) => bullet(px, 'needle', 2)),
  // L7/L8 hitboxes & HUD
  hitbox_p1: at(6, 6, 'L7_PlayerHitboxes', (px) => hitbox(px, HUD.hitboxP1Rim)),
  hitbox_p2: at(6, 6, 'L7_PlayerHitboxes', (px) => hitbox(px, HUD.hitboxP2Rim)),
  graze_ring: at(34, 34, 'L7_PlayerHitboxes', grazeRing),
  shatter_ring: at(74, 74, 'L8_InWorldHUD', shatterRing),
  boss_pip_alive: at(6, 6, 'L8_InWorldHUD', (px) => bossPip(px, true)),
  boss_pip_dead: at(6, 6, 'L8_InWorldHUD', (px) => bossPip(px, false)),
} satisfies Record<string, SpriteSpec>;

function infantry(px: Px): void {
  px.ascii(['..bb....', '.oOOo...', 'oOhhOo..', 'oOhHOob.', '.oOOo.b.', '..oo..b.', '.o..o...', '........'], {
    o: E.oliveDark,
    O: E.olive,
    h: E.oliveLight,
    H: E.oliveHi,
    b: E.barrel,
  });
  px.outline(E.outline);
}

export type SpriteId = keyof typeof SPRITES;
export const SPRITE_IDS = Object.keys(SPRITES) as readonly SpriteId[];

/** Boss turret socket centres in `boss_s1_hull` local pixel space (for renderer/hitbox alignment). */
export const BOSS_S1_TURRET_SOCKETS: Readonly<Record<'fl' | 'fr' | 'rl' | 'rr', readonly [number, number]>> = BOSS_TURRET_SOCKETS;
/** Core bay centre in `boss_s1_hull` local pixel space. */
export const BOSS_S1_CORE_CENTER = [58, 38] as const;

export function spriteSize(id: SpriteId): { readonly width: number; readonly height: number } {
  const spec: SpriteSpec = SPRITES[id];
  return { width: spec.w, height: spec.h };
}

export function spritePixelScale(_id: SpriteId): 1 | 2 {
  return 1;
}

export function spriteLayer(id: SpriteId): RenderLayerId {
  const spec: SpriteSpec = SPRITES[id];
  return spec.layer;
}

/** Bake a single sprite (deterministic). */
export function bakeSprite(id: SpriteId): RawBakedSprite {
  const spec: SpriteSpec = SPRITES[id];
  const px = new Px(spec.w, spec.h);
  spec.paint(px);
  const [anchorX, anchorY] = spec.anchor ?? [0.5, 0.5];
  return { id, width: spec.w, height: spec.h, anchorX, anchorY, layer: spec.layer, rgba: px.rgba };
}

/** Bake every v0.1a + v0.1b sprite into straight-alpha RGBA buffers. */
export function bakeProceduralSprites(): Map<SpriteId, RawBakedSprite> {
  const out = new Map<SpriteId, RawBakedSprite>();
  for (const id of SPRITE_IDS) out.set(id, bakeSprite(id));
  return out;
}
