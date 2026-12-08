// Deterministic software rasteriser + pixel-art finishing for tools/spritegen (plan §5.2 Track L, steps 2–5).
//
//   mesh ──► 4× ortho raster (material id, normal, height) ──► per-pixel key light + hard cast shadow
//        ──► box-downsample to 1× (majority material, mean light) ──► quantise to the material's ramp BY ID
//        ──► part-edge rims/creases ──► selective outline ──► orphan + jaggy cleanup ──► 2D decals ──► RGBA
//
// Colours come only from assets/palettes/units.json; nothing is ever matched by nearest RGB.

import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Mesh, V3 } from './mesh.ts';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const UNITS = JSON.parse(readFileSync(resolve(ROOT, 'assets/palettes/units.json'), 'utf8')) as Record<string, unknown>;
export const OUTLINE_HEX = (UNITS.shared as { outline: string }).outline;
export const RAMPS: Readonly<Record<string, readonly string[]>> = Object.fromEntries(
  Object.entries(UNITS).filter(([, v]) => Array.isArray(v)) as [string, string[]][],
);
/** Pseudo-material for the shared outline colour. */
export const OUTLINE = '#outline';

/** Key light: top-left at ~45° elevation, identical for every sprite and frame. Points toward the light. */
const LIGHT: V3 = (() => {
  const v: V3 = [-1, -1, 1.25];
  const l = Math.hypot(...v);
  return [v[0] / l, v[1] / l, v[2] / l];
})();
const LIGHT_XY = Math.hypot(LIGHT[0], LIGHT[1]);
const TAN_ELEV = LIGHT[2] / LIGHT_XY;

export interface RenderSpec {
  readonly w: number;
  readonly h: number;
  /** Model origin inside the 1× frame (integer px). */
  readonly ax: number;
  readonly ay: number;
  /** Weak perspective: screen scale grows by `persp` per unit of height (sells roll on the player). */
  readonly persp?: number;
  /** Sub-pixel coverage (of 16) needed for a 1× pixel to be opaque. */
  readonly coverage?: number;
  /** Cast shadows from raised parts onto lower ones. */
  readonly castShadow?: boolean;
  /** Height step (model px) that counts as a part edge for rims and creases. */
  readonly edgeStep?: number;
  /** Lit-side boundary treatment: 'none' keeps the lit colour; 'dark' darkens it one step. */
  readonly litEdge?: 'none' | 'dark';
  /** Materials that never receive the dark crease line (e.g. glass). */
  readonly noCrease?: readonly string[];
  /** Colour cap per frame: the rarest tones merge into the nearest used tone of the same ramp (else nearest luma). */
  readonly maxColours?: number;
  /** Opt-in high-contrast arcade shading: deeper cast shadows, brighter sunlit top-left bevels & silhouette rims. */
  readonly contrast?: 'punchy';
  /**
   * Oblique (cabinet-style) lift: screen y moves up by `oblique` px per unit of height, so south-facing walls show
   * below their roofs (default 0 = pure orthographic, unchanged output).
   */
  readonly oblique?: number;
  /** Cast-shadow march length in 4× sub-pixels (default 80 = 20 px). Tall multi-level structures need more. */
  readonly shadowReach?: number;
}

/** Pseudo-material for invisible shadow casters: geometry that only throws cast shadows (e.g. a boom drawn as its own layer). */
export const CASTER = '#caster';

export interface Decal {
  /** Model-space anchor; projected with the same transform as the mesh. */
  readonly at: V3;
  /** Only stamp when the anchor pixel shows this material (keeps decals on the right surface). */
  readonly on?: string;
  /** Pixels relative to the projected anchor: [dx, dy, material, tone]. */
  readonly px: readonly (readonly [number, number, string, number])[];
}

export interface Frame {
  readonly w: number;
  readonly h: number;
  /** Straight RGBA8. */
  readonly rgba: Uint8Array;
  /** Material per pixel (-1 transparent) and tone, for QA and debugging. */
  readonly mat: Int16Array;
  readonly tone: Int8Array;
}

const SS = 4;

function hexRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** Lambert term → ramp step. The darkest step is reserved for creases and cast-shadow cores. */
function toneFor(l: number, n: number, punchy = false): number {
  if (punchy) {
    if (n >= 5) return l < 0.34 ? 1 : l < 0.65 ? 2 : l < 0.80 ? 3 : 4;
    if (n === 4) return l < 0.38 ? 1 : l < 0.78 ? 2 : 3;
    return l < 0.38 ? 0 : l < 0.82 ? 1 : 2;
  }
  if (n >= 5) return l < 0.3 ? 1 : l < 0.74 ? 2 : l < 0.93 ? 3 : 4;
  if (n === 4) return l < 0.4 ? 1 : l < 0.88 ? 2 : 3;
  return l < 0.4 ? 0 : l < 0.9 ? 1 : 2;
}

export function render(mesh: Mesh, spec: RenderSpec, decals: readonly Decal[] = []): Frame {
  const W = spec.w * SS, H = spec.h * SS, persp = spec.persp ?? 0, obl = spec.oblique ?? 0;
  const mats: string[] = [];
  const matIndex = new Map<string, number>();
  const mi = (m: string) => {
    let i = matIndex.get(m);
    if (i === undefined) { i = mats.length; mats.push(m); matIndex.set(m, i); }
    return i;
  };
  const zb = new Float32Array(W * H).fill(-1e9);
  const mb = new Int16Array(W * H).fill(-1);
  const bb = new Int8Array(W * H);
  const lb = new Float32Array(W * H);
  // True model height per sub-pixel (equals the depth buffer when `oblique` is 0) and invisible caster heights.
  const hb = obl ? new Float32Array(W * H).fill(-1e9) : zb;
  let cb: Float32Array | null = null;
  const proj = (p: V3): [number, number] => {
    const k = 1 + p[2] * persp;
    return [(spec.ax + p[0] * k) * SS, (spec.ay + p[1] * k - p[2] * obl) * SS];
  };

  for (const t of mesh) {
    const [a, b, c] = t.p;
    const A = proj(a), B = proj(b), C = proj(c);
    const area = (B[0] - A[0]) * (C[1] - A[1]) - (B[1] - A[1]) * (C[0] - A[0]);
    if (Math.abs(area) < 1e-6) continue;
    let fn: V3 | null = null;
    if (!t.n) {
      const u: V3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v: V3 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
      const n: V3 = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
      const l = Math.hypot(...n) || 1;
      const s = n[2] < 0 ? -1 : 1; // anything seen from above faces the camera
      fn = [(n[0] / l) * s, (n[1] / l) * s, (n[2] / l) * s];
    }
    const x0 = Math.max(0, Math.floor(Math.min(A[0], B[0], C[0]))), x1 = Math.min(W - 1, Math.ceil(Math.max(A[0], B[0], C[0])));
    const y0 = Math.max(0, Math.floor(Math.min(A[1], B[1], C[1]))), y1 = Math.min(H - 1, Math.ceil(Math.max(A[1], B[1], C[1])));
    const caster = t.mat === CASTER;
    if (caster && !cb) cb = new Float32Array(W * H).fill(-1e9);
    const m = caster ? -1 : mi(t.mat);
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const px = x + 0.5, py = y + 0.5;
        const w0 = ((B[0] - px) * (C[1] - py) - (B[1] - py) * (C[0] - px)) / area;
        const w1 = ((C[0] - px) * (A[1] - py) - (C[1] - py) * (A[0] - px)) / area;
        const w2 = 1 - w0 - w1;
        if (w0 < -1e-7 || w1 < -1e-7 || w2 < -1e-7) continue;
        const zt = w0 * a[2] + w1 * b[2] + w2 * c[2];
        const i = y * W + x;
        if (caster) { if (zt > cb![i]!) cb![i] = zt; continue; }
        const z = obl ? zt + (w0 * a[1] + w1 * b[1] + w2 * c[1]) * obl : zt;
        if (z <= zb[i]!) continue;
        let n = fn;
        if (!n) {
          const N = t.n!;
          const v: V3 = [
            w0 * N[0][0] + w1 * N[1][0] + w2 * N[2][0],
            w0 * N[0][1] + w1 * N[1][1] + w2 * N[2][1],
            w0 * N[0][2] + w1 * N[1][2] + w2 * N[2][2],
          ];
          const l = Math.hypot(...v) || 1;
          n = [v[0] / l, v[1] / l, v[2] / l];
        }
        zb[i] = z;
        if (obl) hb[i] = zt;
        mb[i] = m;
        bb[i] = t.bias;
        lb[i] = n[0] * LIGHT[0] + n[1] * LIGHT[1] + n[2] * LIGHT[2];
      }
    }
  }

  // Hard cast shadow: march toward the light in screen space; anything rising above the ray occludes.
  const sh = new Uint8Array(W * H);
  if (spec.castShadow !== false) {
    const dx = LIGHT[0] / LIGHT_XY, dy = LIGHT[1] / LIGHT_XY - TAN_ELEV * obl;
    const reach = spec.shadowReach ?? 80;
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const i = y * W + x;
        if (mb[i]! < 0) continue;
        const z = hb[i]!;
        for (let k = 2; k < reach; k++) {
          const sx = Math.round(x + dx * k), sy = Math.round(y + dy * k);
          if (sx < 0 || sy < 0) break;
          const j = sy * W + sx;
          const ray = z + (k / SS) * TAN_ELEV + 0.35;
          if ((mb[j]! >= 0 && hb[j]! > ray) || (cb !== null && cb[j]! > ray)) { sh[i] = 1; break; }
        }
      }
    }
  }

  // Box-downsample 4× → 1×: majority material, mean light, majority shadow, top height.
  const w = spec.w, h = spec.h, cov = spec.coverage ?? 7;
  const mat = new Int16Array(w * h).fill(-1);
  const tone = new Int8Array(w * h);
  const hgt = new Float32Array(w * h);
  const counts = new Int32Array(mats.length);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      counts.fill(0);
      let opaque = 0;
      for (let sy = 0; sy < SS; sy++) for (let sx = 0; sx < SS; sx++) {
        const m = mb[(y * SS + sy) * W + x * SS + sx]!;
        if (m >= 0) { counts[m]!++; opaque++; }
      }
      if (opaque < cov) continue;
      let best = 0;
      for (let m = 1; m < mats.length; m++) if (counts[m]! > counts[best]!) best = m;
      let l = 0, s = 0, n = 0, zt = -1e9, bias = 0;
      for (let sy = 0; sy < SS; sy++) for (let sx = 0; sx < SS; sx++) {
        const i = (y * SS + sy) * W + x * SS + sx;
        if (mb[i] !== best) continue;
        l += lb[i]!; s += sh[i]!; n++; zt = Math.max(zt, hb[i]!); bias = bb[i]!;
      }
      const ramp = RAMPS[mats[best]!]!;
      const punchy = spec.contrast === 'punchy';
      let t = toneFor(l / n, ramp.length, punchy) + bias;
      if (s * 2 >= n) t = punchy ? Math.max(0, Math.min(t - 2, ramp.length >= 5 ? 1 : 0)) : Math.min(t - 1, ramp.length >= 4 ? 1 : 0);
      mat[y * w + x] = best;
      tone[y * w + x] = Math.max(0, Math.min(ramp.length - 1, t));
      hgt[y * w + x] = zt;
    }
  }
  const at = (x: number, y: number) => (x < 0 || y < 0 || x >= w || y >= h ? -1 : mat[y * w + x]!);

  // Jaggy cleanup on the silhouette: drop pixels with no 4-neighbour, fill single-pixel notches.
  for (let pass = 0; pass < 2; pass++) {
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const nb = [at(x - 1, y), at(x + 1, y), at(x, y - 1), at(x, y + 1)];
      const on = nb.filter((v) => v >= 0).length;
      if (mat[i]! >= 0 && on === 0) mat[i] = -1;
      else if (mat[i]! < 0 && on >= 3) {
        const src = nb.find((v) => v >= 0)!;
        const j = [i - 1, i + 1, i - w, i + w].find((k) => k >= 0 && k < w * h && mat[k] === src)!;
        mat[i] = src; tone[i] = tone[j]!; hgt[i] = hgt[j]!;
      }
    }
  }

  // Part edges: lit rim where a part rises above its up/left neighbour, dark crease where it drops toward down/right.
  const step = spec.edgeStep ?? 1.1;
  const punchy = spec.contrast === 'punchy';
  const noCrease = new Set((spec.noCrease ?? []).map((m) => matIndex.get(m) ?? -2));
  const tone2 = Int8Array.from(tone);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x, m = mat[i]!;
    if (m < 0) continue;
    const n = RAMPS[mats[m]!]!.length;
    const hz = hgt[i]!;
    const drop = (xx: number, yy: number) => at(xx, yy) >= 0 && hz - hgt[yy * w + xx]! > step;
    const rise = (xx: number, yy: number) => at(xx, yy) >= 0 && hgt[yy * w + xx]! - hz > step;
    const openLit = punchy && (at(x - 1, y) < 0 || at(x, y - 1) < 0) && at(x + 1, y) >= 0 && at(x, y + 1) >= 0;
    if ((drop(x + 1, y) || drop(x, y + 1)) && !noCrease.has(m)) tone2[i] = 0;
    else if ((openLit || drop(x - 1, y) || drop(x, y - 1)) && !rise(x + 1, y) && !rise(x, y + 1)) {
      tone2[i] = Math.min(n - 1, tone[i]! + 1);
    }
  }
  tone.set(tone2);

  // Tone clean-up inside each material: lone tone pixels adopt the dominant neighbour tone (kills speckle / pillowing).
  for (let pass = 0; pass < 2; pass++) {
    const src = Int8Array.from(tone);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = y * w + x, m = mat[i]!;
      if (m < 0) continue;
      let same = 0;
      const votes = new Map<number, number>();
      for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) {
        if (!ox && !oy) continue;
        if (at(x + ox, y + oy) !== m) continue;
        const t = src[(y + oy) * w + x + ox]!;
        if (t === src[i]) same++;
        else votes.set(t, (votes.get(t) ?? 0) + 1);
      }
      if (same > 0) continue;
      let bt = -1, bv = 0;
      for (const [t, v] of votes) if (v > bv || (v === bv && t > bt)) { bt = t; bv = v; }
      if (bt >= 0) tone[i] = bt;
    }
  }

  // Selective outline: shadow side gets the shared outline as an outer ring; the lit side keeps its lit colour.
  const OUT = mi(OUTLINE);
  const outMask = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    if (mat[i]! >= 0) continue;
    const l = at(x - 1, y) >= 0 && at(x - 1, y) !== OUT, u = at(x, y - 1) >= 0 && at(x, y - 1) !== OUT;
    const ul = at(x - 1, y - 1) >= 0 && at(x - 1, y - 1) !== OUT;
    if (l || u || (ul && (at(x - 1, y) >= 0 || at(x, y - 1) >= 0))) outMask[i] = 1;
  }
  for (let i = 0; i < w * h; i++) if (outMask[i]) { mat[i] = OUT; tone[i] = 0; }
  if (spec.litEdge === 'dark') {
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (mat[i]! < 0 || mat[i] === OUT) continue;
      if (at(x - 1, y) < 0 || at(x, y - 1) < 0) tone[i] = Math.max(0, tone[i]! - 1);
    }
  }

  // 2D decals (cockpit glints, markings): projected anchors, small pixel lists.
  for (const d of decals) {
    const [px, py] = proj(d.at);
    const cx = Math.floor(px / SS), cy = Math.floor(py / SS);
    if (d.on !== undefined && mats[at(cx, cy)] !== d.on) continue;
    for (const [dx, dy, m, t] of d.px) {
      const x = cx + dx, y = cy + dy;
      if (at(x, y) < 0) continue;
      mat[y * w + x] = mi(m); tone[y * w + x] = t;
    }
  }

  if (spec.maxColours !== undefined) capColours(mat, tone, mats, spec.maxColours);

  // Orphan removal: a pixel whose colour matches none of its 8 neighbours takes the most common neighbour colour.
  for (let pass = 0; pass < 3; pass++) {
    const m0 = Int16Array.from(mat), t0 = Int8Array.from(tone);
    let changed = 0;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (m0[i]! < 0) continue;
      const key = m0[i]! * 16 + t0[i]!;
      const votes = new Map<number, number>();
      let same = false, empty = 0;
      for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) {
        if (!ox && !oy) continue;
        const xx = x + ox, yy = y + oy;
        if (xx < 0 || yy < 0 || xx >= w || yy >= h || m0[yy * w + xx]! < 0) { empty++; continue; }
        const k = m0[yy * w + xx]! * 16 + t0[yy * w + xx]!;
        if (k === key) { same = true; break; }
        votes.set(k, (votes.get(k) ?? 0) + (ox && oy ? 1 : 2));
      }
      if (same) continue;
      if (empty >= 6) { mat[i] = -1; changed++; continue; }
      let bk = -1, bv = -1;
      for (const [k, v] of votes) if (v > bv || (v === bv && k < bk)) { bk = k; bv = v; }
      mat[i] = bk >> 4; tone[i] = bk & 15; changed++;
    }
    if (!changed) break;
  }

  const rgba = new Uint8Array(w * h * 4);
  const outRgb = hexRgb(OUTLINE_HEX);
  for (let i = 0; i < w * h; i++) {
    const m = mat[i]!;
    if (m < 0) continue;
    const rgb = mats[m] === OUTLINE ? outRgb : hexRgb(RAMPS[mats[m]!]![tone[i]!]!);
    rgba.set([rgb[0], rgb[1], rgb[2], 255], i * 4);
  }
  return { w, h, rgba, mat, tone };
}

const hexOf = (mats: readonly string[], m: number, t: number): string => (mats[m] === OUTLINE ? OUTLINE_HEX : RAMPS[mats[m]!]![t]!).toLowerCase();
const luma = (hex: string): number => { const [r, g, b] = hexRgb(hex); return 0.299 * r + 0.587 * g + 0.114 * b; };

/** Merge the rarest output colours until at most `max` remain (deterministic). */
function capColours(mat: Int16Array, tone: Int8Array, mats: readonly string[], max: number): void {
  for (;;) {
    const count = new Map<string, number>();
    for (let i = 0; i < mat.length; i++) if (mat[i]! >= 0) { const h = hexOf(mats, mat[i]!, tone[i]!); count.set(h, (count.get(h) ?? 0) + 1); }
    if (count.size <= max) return;
    let rare = '', rn = Infinity;
    for (const [h, n] of count) if (h !== OUTLINE_HEX.toLowerCase() && (n < rn || (n === rn && h < rare))) { rare = h; rn = n; }
    const target = new Map<number, [number, number]>();
    for (let i = 0; i < mat.length; i++) {
      const m = mat[i]!;
      if (m < 0 || hexOf(mats, m, tone[i]!) !== rare || target.has(m * 16 + tone[i]!)) continue;
      const t = tone[i]!;
      let best: [number, number] | null = null, bd = Infinity;
      const ramp = mats[m] === OUTLINE ? [] : RAMPS[mats[m]!]!;
      for (let k = 0; k < ramp.length; k++) {
        const h = hexOf(mats, m, k);
        if (h !== rare && count.has(h) && Math.abs(k - t) < bd) { bd = Math.abs(k - t); best = [m, k]; }
      }
      if (!best) {
        // no other tone of this ramp in use: the used colour of nearest luma (any material)
        let bl = Infinity;
        for (let j = 0; j < mat.length; j++) {
          if (mat[j]! < 0) continue;
          const h = hexOf(mats, mat[j]!, tone[j]!);
          const d = Math.abs(luma(h) - luma(rare));
          if (h !== rare && d < bl) { bl = d; best = [mat[j]!, tone[j]!]; }
        }
      }
      target.set(m * 16 + t, best!);
    }
    for (let i = 0; i < mat.length; i++) {
      const r = mat[i]! >= 0 ? target.get(mat[i]! * 16 + tone[i]!) : undefined;
      if (r && hexOf(mats, mat[i]!, tone[i]!) === rare) { mat[i] = r[0]; tone[i] = r[1]; }
    }
  }
}

/** Solid silhouette (for previews; the runtime derives shadows from the atlas silhouette). */
export function silhouette(f: Frame, hex = OUTLINE_HEX): Frame {
  const rgb = hexRgb(hex);
  const rgba = new Uint8Array(f.rgba.length);
  for (let i = 0; i < f.w * f.h; i++) if (f.rgba[i * 4 + 3]) rgba.set([rgb[0], rgb[1], rgb[2], 255], i * 4);
  return { ...f, rgba };
}
