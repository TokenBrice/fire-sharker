// Shared helpers for the Classic Stage 10 final boss `boss_c10_mega_fortress` (v0.8 b10, Track L): oblique-lift slabs
// whose ROOFS land on given screen coordinates (so the sim sockets stay exact), decal stamps and 2D pixel helpers.
// Model space = logical px: x right, y down (screen south), z up toward the camera. Ramps from assets/palettes/units.json.

import { ngon, prism, rect, type Mesh, type MatOpts, type P2, type V3 } from '../../mesh.ts';
import { RAMPS, type Decal, type Frame } from '../../render.ts';

/** Oblique lift: screen px per model px of height (a touch more than the Stage 2/3 bosses: this one is tall). */
export const O = 0.45;
/** Model y for a point that must land on screen y `sy` at height `z`. */
export const yo = (sy: number, z: number): number => sy + z * O;
/** Model-space anchor for a screen point at height z. */
export const at = (sx: number, sy: number, z: number): V3 => [sx, yo(sy, z), z];

// Materials (ramp names in units.json).
export const IRON = { mat: 'citadel_iron' } as const; // near-black riveted gunmetal, bright bevels
export const IRON_LT = { mat: 'citadel_iron', bias: 1 } as const;
export const IRON_DK = { mat: 'citadel_iron', bias: -1 } as const;
export const DECK = { mat: 'citadel_iron', bias: -2 } as const; // the darkest recesses and low decks
export const BRICK = { mat: 'citadel_brick' } as const; // warm terracotta brick (walls and paved decks)
export const BRICK_LT = { mat: 'citadel_brick', bias: 1 } as const;
export const BRICK_DK = { mat: 'citadel_brick', bias: -1 } as const;
export const BRASS = { mat: 'brass_bronze' } as const;
export const BRASS_LT = { mat: 'brass_bronze', bias: 1 } as const;
export const BRASS_DK = { mat: 'brass_bronze', bias: -1 } as const;
export const FURN = { mat: 'core_amber' } as const; // furnace glow (emissive-looking)
export const FURN_LT = { mat: 'core_amber', bias: 1 } as const;
export const HAZ = { mat: 'marking_yellow' } as const;
export const PAVE = { mat: 'citadel_brick' } as const; // lit paved deck (cast shadows read on it)
export const PAVE_LT = { mat: 'citadel_brick', bias: 1 } as const; // the highest terrace (value ladder: higher = lighter)
export const PAVE_DK = { mat: 'citadel_brick', bias: -1 } as const; // the low outworks

type Mat = MatOpts;

/** Screen footprint of a mass (roof outline at z1, walls hanging south to z0), recorded for the masonry pass. */
export interface Foot { readonly poly: readonly P2[]; readonly z0: number; readonly z1: number; readonly bev: number; readonly wall: Mat; readonly roof: Mat }
let FEET: Foot[] | null = null;
/** Run `fn` (a mesh builder) and return its result with the footprints of every `block` / `slab` it made. */
export function collectFeet<T>(fn: () => T): [T, Foot[]] {
  const prev = FEET;
  FEET = [];
  try { const r = fn(); return [r, FEET]; } finally { FEET = prev; }
}

export interface SlabOpts { readonly ts?: number | P2; readonly shift?: P2; readonly side?: Mat }

/** Extrude a polygon whose ROOF lands on the given screen coordinates at height z1. */
export function slab(poly: readonly P2[], z0: number, z1: number, m: Mat, o: SlabOpts = {}): Mesh {
  FEET?.push({ poly: [...poly], z0, z1, bev: 0, wall: m, roof: m });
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
/** Octagon with chamfer `c` (screen rect x0..x1, y0..y1). */
export function octo(x0: number, y0: number, x1: number, y1: number, c: number): P2[] {
  return [[x0 + c, y0], [x1 - c, y0], [x1, y0 + c], [x1, y1 - c], [x1 - c, y1], [x0 + c, y1], [x0, y1 - c], [x0, y0 + c]];
}
/** Translate a polygon. */
export const move = (poly: readonly P2[], dx: number, dy: number): P2[] => poly.map(([x, y]) => [x + dx, y + dy] as P2);
/** Mirror a polygon across x = 0 (keeps winding consistent by reversing). */
export const flipX = (poly: readonly P2[]): P2[] => [...poly].reverse().map(([x, y]) => [-x, y] as P2);

/** Mirror a right-side polygon (x >= 0, listed north to south) into a closed symmetric outline. */
export function mirrorOutline(right: readonly P2[]): P2[] {
  const left = [...right].reverse().filter(([x]) => x !== 0).map(([x, y]) => [-x, y] as P2);
  return [...right, ...left];
}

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
/** Filled rectangle of decal pixels (screen offsets from an anchor at height z). */
export function patch(x: number, y: number, w: number, h: number, z: number, mat: string, tone: number, on?: string): Decal {
  const px: [number, number, string, number][] = [];
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) px.push([i, j, mat, tone]);
  return on ? { at: at(x, y, z + 0.01), on, px } : { at: at(x, y, z + 0.01), px };
}
/** Rivet row: lit-top 1 px studs every `step` px along a line. */
export function rivets(x0: number, y0: number, x1: number, y1: number, z: number, step: number, mat = 'citadel_iron', on?: string): Decal {
  const px: [number, number, string, number][] = [];
  const n = Math.max(1, Math.round(Math.hypot(x1 - x0, y1 - y0) / step));
  for (let i = 0; i <= n; i++) {
    const x = Math.round(((x1 - x0) * i) / n), y = Math.round(((y1 - y0) * i) / n);
    px.push([x, y, mat, 4]);
  }
  return on ? { at: at(x0, y0, z + 0.01), on, px } : { at: at(x0, y0, z + 0.01), px };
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
export const cloneFrame = (f: Frame): Frame => ({ w: f.w, h: f.h, rgba: Uint8Array.from(f.rgba), mat: Int16Array.from(f.mat), tone: Int8Array.from(f.tone) });
export const OUTLINE_RGB = [0x0b, 0x0d, 0x1a] as const;
export const isOutline = (f: Frame, x: number, y: number): boolean => {
  if (!alphaAt(f, x, y)) return false;
  const i = (y * f.w + x) * 4;
  return f.rgba[i] === OUTLINE_RGB[0] && f.rgba[i + 1] === OUTLINE_RGB[1] && f.rgba[i + 2] === OUTLINE_RGB[2];
};
export const setOutline = (f: Frame, x: number, y: number): void => {
  if (x < 0 || y < 0 || x >= f.w || y >= f.h) return;
  f.rgba.set([OUTLINE_RGB[0], OUTLINE_RGB[1], OUTLINE_RGB[2], 255], (y * f.w + x) * 4);
};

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
      if (same) continue;
      if (!counts.size) { f.rgba.fill(0, i, i + 4); changed++; continue; }
      let best = -1, bestN = 0;
      for (const [c, n] of counts) if (n > bestN || (n === bestN && c < best)) { best = c; bestN = n; }
      f.rgba[i] = (best >> 16) & 255; f.rgba[i + 1] = (best >> 8) & 255; f.rgba[i + 2] = best & 255;
      changed++;
    }
    if (!changed) break;
  }
}

/** Loft between two closed outlines with the same vertex count (bottom at z0, top at z1): sloped glacis / batter. */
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
/** Sloped (battered) wall: footprint `base` at z0 rising to roof outline `roof` (both SCREEN coords of their own z). */
export function batter(base: readonly P2[], roof: readonly P2[], z0: number, z1: number, m: Mat, top: Mat = m): Mesh {
  const b = base.map(([x, y]) => [x, yo(y, z0)] as P2), r = roof.map(([x, y]) => [x, yo(y, z1)] as P2);
  return [...loft(b, r, z0, z1, m), ...prism(r, z1 - 0.01, z1, top)];
}

/** Offset a convex-ish closed outline by `d` (positive = outward) along the averaged edge normals (y-down space). */
export function inflate(poly: readonly P2[], d: number): P2[] {
  let area = 0;
  for (let i = 0; i < poly.length; i++) { const a = poly[i]!, b = poly[(i + 1) % poly.length]!; area += a[0] * b[1] - b[0] * a[1]; }
  const s = area > 0 ? 1 : -1;
  const norm = (v: P2): P2 => { const l = Math.hypot(v[0], v[1]) || 1; return [v[0] / l, v[1] / l]; };
  return poly.map((p, i) => {
    const a = poly[(i + poly.length - 1) % poly.length]!, b = poly[(i + 1) % poly.length]!;
    const n1 = norm([(p[1] - a[1]) * s, -(p[0] - a[0]) * s]), n2 = norm([(b[1] - p[1]) * s, -(b[0] - p[0]) * s]);
    const n = norm([n1[0] + n2[0], n1[1] + n2[1]]);
    const k = d / Math.max(0.5, n[0] * n1[0] + n[1] * n1[1]);
    return [p[0] + n[0] * k, p[1] + n[1] * k] as P2;
  });
}

/**
 * A bold mass: vertical walls (`wall`) from z0 up to z1 - bev, a 45-degree chamfer all round (`bevel`: bright on the
 * north and west, dark on the south and east under the key light), and a flat roof (`roof`). `poly` is the screen
 * outline of the wall top at height z1, so roofs stay on their sockets.
 */
export function block(poly: readonly P2[], z0: number, z1: number, wall: Mat, roof: Mat, bevel: Mat = wall, bev = 2.5): Mesh {
  FEET?.push({ poly: [...poly], z0, z1, bev, wall, roof });
  const lift = z1 * O;
  const outer = poly.map(([x, y]) => [x, y + lift] as P2);
  const inner = inflate(poly, -bev).map(([x, y]) => [x, y + lift] as P2);
  return [
    ...prism(outer, z0, z1 - bev, wall),
    ...loft(outer, inner, z1 - bev, z1, bevel),
    ...prism(inner, z1 - 0.02, z1, roof),
  ];
}
/** Regular n-gon outline (screen). */
export const ring = (cx: number, cy: number, r: number, n = 16, ry = r): P2[] => ngon(cx, cy, r, ry, n, Math.PI / n);

/**
 * Masonry pass on a rendered hull: ashlar flagstone joints on the lit brick decks (one tone darker; never inside cast
 * shadows, which stay clean hard shapes) and brick courses on the brick wall faces (a lighter mortar line every third
 * row, staggered head joints). Ownership of each pixel comes from the recorded footprints, highest roof last.
 */
export function masonry(f: Frame, feet: readonly Foot[], ax: number, ay: number): void {
  const own = new Int16Array(f.w * f.h).fill(-1);
  const reg = new Int8Array(f.w * f.h); // 0 roof, 1 bevel, 2 wall
  const order = feet.map((_, i) => i).sort((a, b) => feet[a]!.z1 - feet[b]!.z1 || a - b);
  for (const k of order) {
    const r = feet[k]!;
    const inner = r.bev > 0 ? inflate(r.poly, -r.bev) : r.poly;
    const H = Math.ceil((r.z1 - r.z0) * O);
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const [x, y] of r.poly) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    for (let Y = Math.max(0, Math.floor(y0 + ay)); Y <= Math.min(f.h - 1, Math.ceil(y1 + H + ay)); Y++) {
      for (let X = Math.max(0, Math.floor(x0 + ax)); X <= Math.min(f.w - 1, Math.ceil(x1 + ax)); X++) {
        const sx = X - ax + 0.5, sy = Y - ay + 0.5;
        let g = -1;
        if (inPoly(inner, sx, sy)) g = 0;
        else if (inPoly(r.poly, sx, sy)) g = 1;
        else for (let d = 1; d <= H; d++) if (inPoly(r.poly, sx, sy - d)) { g = 2; break; }
        if (g < 0) continue;
        own[Y * f.w + X] = k; reg[Y * f.w + X] = g;
      }
    }
  }
  for (let Y = 0; Y < f.h; Y++) for (let X = 0; X < f.w; X++) {
    const i = Y * f.w + X;
    const k = own[i]!;
    if (k < 0) continue;
    const rt = rampAt(f, X, Y);
    if (!rt || rt[0] !== 'citadel_brick') continue;
    const r = feet[k]!, t = rt[1];
    const sx = X - ax + 512, sy = Y - ay + 512;
    if (reg[i] === 0 && r.roof.mat === 'citadel_brick' && r.bev > 0 && t >= 2) {
      // ashlar: 7-row courses, 14 px blocks in running bond, a rare cracked block
      const row = Math.floor(sy / 7);
      const joint = sy % 7 === 0 || (sx + (row & 1) * 7) % 14 === 0;
      const crack = !joint && hash(Math.floor((sx + (row & 1) * 7) / 14), row, 5) < 0.08 && (sx + sy) % 9 === 0;
      if (joint || crack) setPx(f, X, Y, 'citadel_brick', t - 1);
    } else if (reg[i] === 2 && r.wall.mat === 'citadel_brick' && t <= 2) {
      const row = Math.floor(sy / 3);
      if (sy % 3 === 0 || (sx + (row & 1) * 3) % 7 === 0) setPx(f, X, Y, 'citadel_brick', t + 1);
    }
  }
}
