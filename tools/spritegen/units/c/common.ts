// Shared helpers for the Classic roll-out sea + large-air Track L pack (v0.8 task u3, assets/sprites/c-seaair).
// Model space as in mesh.ts: logical px, x right, y down (+y = bow / nose, facing the player), z up.

import { prism, type MatOpts, type Mesh, type P2 } from '../../mesh.ts';
import { OUTLINE_HEX, RAMPS, type Frame } from '../../render.ts';

export const M = (mat: string, bias = 0): MatOpts => ({ mat, bias });

export const scalePoly = (poly: readonly P2[], sx: number, sy = sx): P2[] => poly.map(([x, y]): P2 => [x * sx, y * sy]);

/** Polygon pushed outward from its centroid by `d` px (negative = inward). */
export function offsetPoly(poly: readonly P2[], d: number): P2[] {
  let cx = 0, cy = 0;
  for (const p of poly) { cx += p[0]; cy += p[1]; }
  cx /= poly.length; cy /= poly.length;
  return poly.map(([x, y]): P2 => {
    const dx = x - cx, dy = (y - cy) * 0.35, l = Math.hypot(dx, dy) || 1;
    return [x + (dx / l) * d, y + (dy / l) * d];
  });
}

/**
 * Ship hull that pops on dark water: a red boot stripe ringing the waterline just outside the deck edge, pale
 * slightly tumbled-home sides, then the deck. `deck` is the deck-edge planform.
 */
export function popHull(deck: readonly P2[], height: number, side: MatOpts, boot: MatOpts, deckMat: MatOpts): Mesh {
  const m: Mesh = [];
  m.push(...prism(offsetPoly(deck, 1.3), 0, 1.0, boot));
  m.push(...prism(deck, 1.0, height, { ...side, sideMat: side, topScale: [0.95, 0.985] }));
  m.push(...prism(scalePoly(deck, 0.9, 0.96), height, height + 0.2, deckMat));
  return m;
}

/** Flat foam patch on the water surface (bow moustache, stern churn). */
export function foam(poly: readonly P2[], bias = 1): Mesh {
  return prism(poly, 0, 0.25, { mat: 'glass', bias, topScale: 1 });
}

/**
 * Bow wave hugging the hull: a foam strip on each side from the stem (max y) back to `yEnd`, widening aft to
 * `maxW` px then cut square, sitting outside the boot stripe.
 */
export function bowWave(deck: readonly P2[], yEnd: number, maxW: number): Mesh {
  const m: Mesh = [];
  const yStem = Math.max(...deck.map((p) => p[1]));
  const ring = offsetPoly(deck, 1.1);
  for (const s of [-1, 1]) {
    const pts = ring.filter(([x, y]) => y >= yEnd && x * s >= -0.01).sort((a, b) => b[1] - a[1]);
    const inner = pts.map(([x, y]): P2 => [x, y]);
    const outer = pts.map(([x, y]): P2 => {
      const w = 0.6 + (maxW - 0.6) * Math.min(1, (yStem - y) / (yStem - yEnd));
      return [x + s * w, y - w * 0.4];
    });
    const poly = [...inner, ...outer.reverse()];
    m.push(...foam(s > 0 ? poly : [...poly].reverse(), 2));
  }
  return m;
}

const RAMP_OF = new Map<string, [string, number]>();
for (const [name, ramp] of Object.entries(RAMPS)) ramp.forEach((h, i) => { if (!RAMP_OF.has(h.toLowerCase())) RAMP_OF.set(h.toLowerCase(), [name, i]); });
const hexAt = (d: Uint8Array, i: number) => `#${((1 << 24) | (d[i]! << 16) | (d[i + 1]! << 8) | d[i + 2]!).toString(16).slice(1)}`;
const rgbOf = (h: string) => { const n = parseInt(h.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };

/**
 * Bright lit-side silhouette rim: every opaque pixel open to the top-left takes the brightest tone of its own ramp
 * already used in the frame (one step up at least). Keeps ramps, the colour cap and the no-orphan rule.
 * `skip` ramps are left alone (glass, emissives).
 */
export function litRim(f: Frame, skip: readonly string[] = [], maxColours = 16): Frame {
  const { w, h } = f;
  const rgba = Uint8Array.from(f.rgba);
  const used = new Set<string>();
  for (let i = 0; i < w * h; i++) if (rgba[i * 4 + 3]) used.add(hexAt(rgba, i * 4));
  const op = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && rgba[(y * w + x) * 4 + 3]! > 0;
  const out = OUTLINE_HEX.toLowerCase();
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4;
    if (!rgba[i + 3]) continue;
    if (op(x - 1, y) && op(x, y - 1)) continue;
    if (!op(x + 1, y) || !op(x, y + 1)) continue;
    const c = hexAt(f.rgba, i);
    if (c === out) continue;
    const r = RAMP_OF.get(c);
    if (!r || skip.includes(r[0])) continue;
    const ramp = RAMPS[r[0]]!;
    let t = -1;
    for (let k = ramp.length - 1; k > r[1]; k--) {
      const hk = ramp[k]!.toLowerCase();
      if (used.has(hk) || used.size < maxColours) { t = k; break; }
    }
    if (t < 0) continue;
    const hk = ramp[t]!.toLowerCase();
    used.add(hk);
    rgba.set(rgbOf(hk), i);
  }
  // Orphans introduced by the rim fall back to their original colour.
  for (let pass = 0; pass < 4; pass++) {
    let changed = 0;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      if (!rgba[i + 3] || hexAt(rgba, i) === hexAt(f.rgba, i)) continue;
      let same = false;
      for (let oy = -1; oy <= 1 && !same; oy++) for (let ox = -1; ox <= 1; ox++) {
        if ((!ox && !oy) || !op(x + ox, y + oy)) continue;
        const j = ((y + oy) * w + x + ox) * 4;
        if (rgba[j] === rgba[i] && rgba[j + 1] === rgba[i + 1] && rgba[j + 2] === rgba[i + 2]) { same = true; break; }
      }
      if (!same) { rgba.set(f.rgba.subarray(i, i + 3), i); changed++; }
    }
    if (!changed) break;
  }
  return { ...f, rgba };
}

/**
 * Final orphan pass in RGBA (the art-bible rule: every pixel shares its colour with an 8-neighbour). An orphan
 * takes the most common neighbouring colour (edge neighbours weigh double); one with almost no neighbours is cleared.
 */
export function deorphan(f: Frame): Frame {
  const { w, h } = f;
  const rgba = Uint8Array.from(f.rgba);
  for (let pass = 0; pass < 6; pass++) {
    const src = Uint8Array.from(rgba);
    let changed = 0;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      if (!src[i + 3]) continue;
      const key = (src[i]! << 16) | (src[i + 1]! << 8) | src[i + 2]!;
      const votes = new Map<number, number>();
      let same = false, empty = 0;
      for (let oy = -1; oy <= 1 && !same; oy++) for (let ox = -1; ox <= 1; ox++) {
        if (!ox && !oy) continue;
        const xx = x + ox, yy = y + oy;
        if (xx < 0 || yy < 0 || xx >= w || yy >= h || !src[(yy * w + xx) * 4 + 3]) { empty++; continue; }
        const j = (yy * w + xx) * 4;
        const k = (src[j]! << 16) | (src[j + 1]! << 8) | src[j + 2]!;
        if (k === key) { same = true; break; }
        votes.set(k, (votes.get(k) ?? 0) + (ox && oy ? 1 : 2));
      }
      if (same) continue;
      changed++;
      if (empty >= 6) { rgba[i + 3] = 0; rgba[i] = rgba[i + 1] = rgba[i + 2] = 0; continue; }
      let bk = -1, bv = -1;
      for (const [k, v] of votes) if (v > bv || (v === bv && k < bk)) { bk = k; bv = v; }
      rgba.set([(bk >> 16) & 255, (bk >> 8) & 255, bk & 255], i);
    }
    if (!changed) break;
  }
  return { ...f, rgba };
}
