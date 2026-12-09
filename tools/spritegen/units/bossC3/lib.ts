// Shared helpers for the Classic Stage 3 boss `boss_c3_battleship` (v0.8 b3, Track L): oblique-lift slabs whose ROOFS
// land on given screen coordinates (so sim sockets stay exact), decal stamps and 2D pixel helpers.
// Model space = logical px: x right, y down (screen south), z up toward the camera. Ramps from assets/palettes/units.json.

import { ngon, prism, rect, type Mesh, type MatOpts, type P2, type V3 } from '../../mesh.ts';
import { RAMPS, type Decal, type Frame } from '../../render.ts';

/** Oblique lift: screen px per model px of height (same as the Stage 2 boss). */
export const O = 0.4;
/** Model y for a point that must land on screen y `sy` at height `z`. */
export const yo = (sy: number, z: number): number => sy + z * O;
/** Model-space anchor for a screen point at height z. */
export const at = (sx: number, sy: number, z: number): V3 => [sx, yo(sy, z), z];

// Materials (ramp names in units.json).
// f5: warm teak planking (the f1 warships' ship_deck_warm ramp, mid #d2a66e) instead of the blinding pale naval_deck.
export const DECK = { mat: 'ship_deck_warm' } as const;
export const DECK_DK = { mat: 'ship_deck_warm', bias: -1 } as const;
export const GM = { mat: 'crane_gunmetal' } as const; // dark gunmetal superstructure
export const GM_LT = { mat: 'crane_gunmetal', bias: 1 } as const;
export const GM_DK = { mat: 'crane_gunmetal', bias: -1 } as const;
export const ST = { mat: 'naval_steel' } as const; // light hull grey
export const ST_LT = { mat: 'naval_steel', bias: 1 } as const;
export const ST_DK = { mat: 'naval_steel', bias: -1 } as const;
export const OX = { mat: 'crane_oxide' } as const; // red-oxide accents and boot topping
export const OX_LT = { mat: 'crane_oxide', bias: 1 } as const;
export const OX_DK = { mat: 'crane_oxide', bias: -1 } as const;
export const DK = { mat: 'dark_metal' } as const;
export const DK_LT = { mat: 'dark_metal', bias: 1 } as const;
export const IV = { mat: 'livery_ivory' } as const;
export const IV_LT = { mat: 'livery_ivory', bias: 1 } as const;
export const TK = { mat: 'teak' } as const;
export const AM = { mat: 'core_amber' } as const;

type Mat = MatOpts;
export interface SlabOpts { readonly ts?: number | P2; readonly shift?: P2; readonly side?: Mat }

/** Extrude a polygon whose ROOF lands on the given screen coordinates at height z1. */
export function slab(poly: readonly P2[], z0: number, z1: number, m: Mat, o: SlabOpts = {}): Mesh {
  return prism(poly.map(([x, y]) => [x, yo(y, z1)] as P2), z0, z1, {
    ...m,
    ...(o.ts !== undefined ? { topScale: o.ts } : {}),
    ...(o.shift ? { topShift: o.shift } : {}),
    ...(o.side ? { sideMat: o.side } : {}),
  });
}
export const sbox = (x0: number, y0: number, x1: number, y1: number, z0: number, z1: number, m: Mat, o: SlabOpts = {}): Mesh =>
  slab(rect(x0, y0, x1, y1), z0, z1, m, o);
export const disc = (cx: number, cy: number, r: number, z0: number, z1: number, m: Mat, o: SlabOpts = {}, n = 20): Mesh =>
  slab(ngon(cx, cy, r, r, n, Math.PI / n), z0, z1, m, o);
export const oval = (cx: number, cy: number, rx: number, ry: number, z0: number, z1: number, m: Mat, o: SlabOpts = {}, n = 16): Mesh =>
  slab(ngon(cx, cy, rx, ry, n, Math.PI / n), z0, z1, m, o);

/** Mirror a right-side polygon (x >= 0, listed bow to stern) into a closed symmetric outline. */
export function mirrorOutline(right: readonly P2[]): P2[] {
  const left = [...right].reverse().filter(([x]) => x !== 0).map(([x, y]) => [-x, y] as P2);
  return [...right, ...left];
}

/** Offset a convex-ish closed outline outward by `d` along the averaged edge normals (y-down screen space). */
export function inflate(poly: readonly P2[], d: number): P2[] {
  let area = 0;
  for (let i = 0; i < poly.length; i++) { const a = poly[i]!, b = poly[(i + 1) % poly.length]!; area += a[0] * b[1] - b[0] * a[1]; }
  const s = area > 0 ? 1 : -1;
  return poly.map((p, i) => {
    const a = poly[(i + poly.length - 1) % poly.length]!, b = poly[(i + 1) % poly.length]!;
    const n1 = norm([(p[1] - a[1]) * s, -(p[0] - a[0]) * s]), n2 = norm([(b[1] - p[1]) * s, -(b[0] - p[0]) * s]);
    const n = norm([n1[0] + n2[0], n1[1] + n2[1]]);
    const k = d / Math.max(0.5, n[0] * n1[0] + n[1] * n1[1]);
    return [p[0] + n[0] * k, p[1] + n[1] * k] as P2;
  });
}
const norm = (v: P2): P2 => { const l = Math.hypot(v[0], v[1]) || 1; return [v[0] / l, v[1] / l]; };

/** Point-in-polygon (even-odd). */
export function inPoly(poly: readonly P2[], x: number, y: number): boolean {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i]!, b = poly[j]!;
    if ((a[1] > y) !== (b[1] > y) && x < ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]) + a[0]) c = !c;
  }
  return c;
}

// ── Decals ────────────────────────────────────────────────────────────────────────────────────────────────────────

/** Straight 1 px line of decal pixels between two screen points at height z (only over `on` if given). */
export function line(x0: number, y0: number, x1: number, y1: number, z: number, mat: string, tone: number, on?: string): Decal {
  const px: [number, number, string, number][] = [];
  const n = Math.max(1, Math.round(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0))));
  for (let i = 0; i <= n; i++) px.push([Math.round(((x1 - x0) * i) / n), Math.round(((y1 - y0) * i) / n), mat, tone]);
  return on ? { at: at(x0, y0, z + 0.01), on, px } : { at: at(x0, y0, z + 0.01), px };
}

/** Anchor chain: alternating lit/dark links along a line. */
export function chain(x0: number, y0: number, x1: number, y1: number, z: number): Decal {
  const px: [number, number, string, number][] = [];
  const n = Math.max(1, Math.round(Math.hypot(x1 - x0, y1 - y0)));
  for (let i = 0; i <= n; i++) {
    const x = Math.round(((x1 - x0) * i) / n), y = Math.round(((y1 - y0) * i) / n);
    px.push([x, y, 'dark_metal', i % 2 ? 0 : 3]);
    if (i % 2 === 0) px.push([x + 1, y, 'dark_metal', 1]);
  }
  return { at: at(x0, y0, z + 0.01), px };
}

// ── 2D pixel helpers on rendered frames ─────────────────────────────────────────────────────────────────────────────

const hexRgb = (h: string): [number, number, number] => { const n = parseInt(h.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
const keyOf = (r: number, g: number, b: number) => (r << 16) | (g << 8) | b;
const RAMP_OF = new Map<number, [string, number]>();
for (const [name, ramp] of Object.entries(RAMPS)) ramp.forEach((h, t) => { const [r, g, b] = hexRgb(h); if (!RAMP_OF.has(keyOf(r, g, b))) RAMP_OF.set(keyOf(r, g, b), [name, t]); });

/** Ramp + tone of a frame pixel (or null for transparent / outline). */
export function rampAt(f: Frame, x: number, y: number): [string, number] | null {
  if (x < 0 || y < 0 || x >= f.w || y >= f.h) return null;
  const i = (y * f.w + x) * 4;
  if (!f.rgba[i + 3]) return null;
  return RAMP_OF.get(keyOf(f.rgba[i]!, f.rgba[i + 1]!, f.rgba[i + 2]!)) ?? null;
}
export function setPx(f: Frame, x: number, y: number, ramp: string, tone: number): void {
  if (x < 0 || y < 0 || x >= f.w || y >= f.h) return;
  const r = RAMPS[ramp]!;
  const [cr, cg, cb] = hexRgb(r[Math.max(0, Math.min(r.length - 1, tone))]!);
  f.rgba.set([cr, cg, cb, 255], (y * f.w + x) * 4);
}
export function setHex(f: Frame, x: number, y: number, hex: string): void {
  if (x < 0 || y < 0 || x >= f.w || y >= f.h) return;
  const [cr, cg, cb] = hexRgb(hex);
  f.rgba.set([cr, cg, cb, 255], (y * f.w + x) * 4);
}
export const clearPx = (f: Frame, x: number, y: number): void => {
  if (x < 0 || y < 0 || x >= f.w || y >= f.h) return;
  f.rgba.fill(0, (y * f.w + x) * 4, (y * f.w + x) * 4 + 4);
};
export const alphaAt = (f: Frame, x: number, y: number): boolean => x >= 0 && y >= 0 && x < f.w && y < f.h && f.rgba[(y * f.w + x) * 4 + 3]! > 0;
export const blank = (w: number, h: number): Frame => ({ w, h, rgba: new Uint8Array(w * h * 4), mat: new Int16Array(w * h).fill(-1), tone: new Int8Array(w * h) });

/** Deterministic integer hash in [0, 1). */
export const hash = (x: number, y: number, k = 0): number => {
  let h = (x * 374761393 + y * 668265263 + k * 1442695041) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};

/** Replace each pixel that shares its colour with none of its 8 neighbours by its most common neighbour colour. */
export function cleanOrphans(f: Frame): void {
  for (let pass = 0; pass < 3; pass++) {
    let changed = 0;
    for (let y = 0; y < f.h; y++) for (let x = 0; x < f.w; x++) {
      const i = (y * f.w + x) * 4;
      if (!f.rgba[i + 3]) continue;
      const me = (f.rgba[i]! << 16) | (f.rgba[i + 1]! << 8) | f.rgba[i + 2]!;
      const counts = new Map<number, number>();
      let same = false;
      for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) {
        if (!ox && !oy) continue;
        const nx = x + ox, ny = y + oy;
        if (nx < 0 || ny < 0 || nx >= f.w || ny >= f.h) continue;
        const j = (ny * f.w + nx) * 4;
        if (!f.rgba[j + 3]) continue;
        const c = (f.rgba[j]! << 16) | (f.rgba[j + 1]! << 8) | f.rgba[j + 2]!;
        if (c === me) same = true;
        counts.set(c, (counts.get(c) ?? 0) + 1);
      }
      if (same || !counts.size) continue;
      let best = -1, bestN = 0;
      for (const [c, n] of counts) if (n > bestN) { best = c; bestN = n; }
      f.rgba[i] = (best >> 16) & 255; f.rgba[i + 1] = (best >> 8) & 255; f.rgba[i + 2] = best & 255;
      changed++;
    }
    if (!changed) break;
  }
}

/** Loft between two closed outlines with the same vertex count (bottom at z0, top at z1): sloped hull flare. */
export function loft(bottom: readonly P2[], top: readonly P2[], z0: number, z1: number, m: Mat): Mesh {
  const out: Mesh = [];
  const n = bottom.length;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const a: V3 = [bottom[i]![0], bottom[i]![1], z0], b: V3 = [bottom[j]![0], bottom[j]![1], z0];
    const c: V3 = [top[j]![0], top[j]![1], z1], d: V3 = [top[i]![0], top[i]![1], z1];
    out.push({ p: [a, b, c], mat: m.mat, bias: m.bias ?? 0 }, { p: [a, c, d], mat: m.mat, bias: m.bias ?? 0 });
  }
  return out;
}
