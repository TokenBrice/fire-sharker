// `boss_s5_cryo_carrier` code-painted FX (v0.8 k5). Shared puffs, flames, glows and lamps come from the Stage 9 boss kit
// (read-only reuse); this file adds the carrier's own: track top-run frames cut from the hull render, launch-bay doors,
// the snow spray thrown off the tracks, the white coolant-vent jet, and the wreck's breaking ice (cracks, an open
// water hole with slab rim, and the water line creeping over the sinking hulk). Every pixel is opaque (soft edges are
// dithered; translucency is the overlay's alpha). Deterministic: a fixed integer hash only.

import type { Frame } from '../../render.ts';
import { alphaAt, blank, cleanOrphans, hash, rampAt, setPx } from './lib.ts';

export { crashBurst, flame, glow, lamp, smokePuff, snowPuff, sparks } from '../bossC9/fx.ts';

const ICE = 'cryo_frost'; // #1a2848 #3d5a86 #6f93bd #b4d0e8 #eef6fc
const IVORY = 'livery_ivory';

/**
 * Detached ground shadow from a hull frame: solid core, a dithered 2 px soft edge (pixel-crisp). S5 keeps this local
 * copy because the committed sheet has the dithered edge, while C9 moved to a solid silhouette.
 */
export function shadowFrom(f: Frame, grow = 2): Frame {
  const P = grow + 1;
  const out = blank(f.w + P * 2, f.h + P * 2);
  const inside = (x: number, y: number) => alphaAt(f, x - P, y - P);
  for (let y = 0; y < out.h; y++) for (let x = 0; x < out.w; x++) {
    let d = 99;
    if (inside(x, y)) {
      // distance to the outside (0 = edge pixel)
      d = 0;
      for (let r = 1; r <= 2; r++) if (inside(x - r, y) && inside(x + r, y) && inside(x, y - r) && inside(x, y + r)) d = r;
      if (d >= 2) setPx(out, x, y, 'navy_hull', 0);
      else if (d === 1 || (x + y) % 2 === 0) setPx(out, x, y, 'navy_hull', 0);
      continue;
    }
    let near = false;
    for (let oy = -grow; oy <= grow && !near; oy++) for (let ox = -grow; ox <= grow; ox++) if (Math.abs(ox) + Math.abs(oy) <= grow && inside(x + ox, y + oy)) { near = true; break; }
    if (near && (x + y) % 2 === 0 && (x % 2 === 0 || inside(x - 1, y) || inside(x, y - 1))) setPx(out, x, y, 'navy_hull', 0);
  }
  return out;
}

/** Crop a full hull frame to a screen rect (relative to the hull anchor), keeping its pixels exactly. */
export function cropFrame(f: Frame, ax: number, ay: number, r: readonly [number, number, number, number]): { frame: Frame; ax: number; ay: number } {
  const [x0, y0, x1, y1] = r;
  const w = x1 - x0 + 1, h = y1 - y0 + 1;
  const out = blank(w, h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const sx = ax + x0 + x, sy = ay + y0 + y;
    if (sx < 0 || sy < 0 || sx >= f.w || sy >= f.h) continue;
    const i = (sy * f.w + sx) * 4;
    if (!f.rgba[i + 3]) continue;
    out.rgba.set(f.rgba.subarray(i, i + 4), (y * w + x) * 4);
  }
  return { frame: out, ax: -x0, ay: -y0 };
}

/** Launch-bay doors, opening frame `k` of `n` (0 = shut): two iron leaves slide apart over an amber-lit lift well. */
export function bayFrame(k: number, n: number): Frame {
  const W = 16, H = 12, out = blank(W, H);
  const open = Math.round((k / (n - 1)) * 7);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const edge = x === 0 || y === 0 || x === W - 1 || y === H - 1;
    if (edge) { setPx(out, x, y, 'citadel_iron', x === 0 || y === 0 ? 3 : 1); continue; }
    const L = 7 - open; // leaf width from the outer frame
    const leftLeaf = x <= L, rightLeaf = x >= W - 1 - L;
    if (L > 0 && (leftLeaf || rightLeaf)) {
      // leaf: gunmetal plate with a lit top lip and an orange stripe on its leading edge
      const lead = x === L || x === W - 1 - L;
      setPx(out, x, y, lead ? 'livery_orange' : 'crane_gunmetal', lead ? 3 : y === 1 ? 2 : 1);
    } else {
      // lift well: dark with amber deck lamps and the lift deck rising (a lit band)
      const lamp = (y === 2 || y === H - 3) && (x % 4 === 1);
      setPx(out, x, y, lamp ? 'core_amber' : 'citadel_iron', lamp ? 4 : y > H / 2 ? 0 : 1);
    }
  }
  return out;
}

/** Snow spray thrown up behind a track, frame `k` of `n`: a broken fan of lit snow clumps trailing south. */
export function sprayFrame(k: number, n: number): Frame {
  const W = 30, H = 34, out = blank(W, H);
  for (let i = 0; i < 26; i++) {
    const life = ((i * 7 + k * (26 / n)) % 26) / 26; // 0 new .. 1 old
    const x = Math.round(W / 2 + (hash(i, 1, 3) - 0.5) * (6 + life * 24));
    const y = Math.round(1 + life * (H - 6) + hash(i, 2, 3) * 3);
    const r = life < 0.3 ? 1 : life < 0.75 ? 2 : 1;
    for (let oy = -r; oy <= r; oy++) for (let ox = -r; ox <= r; ox++) {
      if (Math.abs(ox) + Math.abs(oy) > r) continue;
      if (life > 0.75 && (x + ox + y + oy) % 2) continue;
      const lit = ox + oy < 0;
      setPx(out, x + ox, y + oy, lit ? IVORY : ICE, lit ? 4 : life > 0.5 ? 2 : 3);
    }
  }
  cleanOrphans(out);
  return out;
}

/** A white coolant jet blasting sideways from a ruptured tank (east-facing; the rig mirrors via a second id), frame k. */
export function ventJet(k: number, dir: -1 | 1): Frame {
  const W = 30, H = 18, out = blank(W, H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const t = x / (W - 1); // 0 at the rupture .. 1 at the tip
    const cy = H / 2 + Math.sin(t * 4 + k * 1.6) * t * 2;
    const half = 1.2 + t * 6.5 * (0.8 + 0.3 * hash(Math.round(t * 8), k, 5));
    const d = Math.abs(y + 0.5 - cy) / half;
    if (d > 1) continue;
    if (t > 0.55 && hash(x, y, k + 9) < (t - 0.55) * 1.3) continue;
    if (d > 0.7 && (x + y) % 2) continue;
    const lit = y + 0.5 < cy;
    const px = dir > 0 ? x : W - 1 - x;
    setPx(out, px, y, d < 0.45 && t < 0.6 ? IVORY : lit ? IVORY : ICE, d < 0.45 && t < 0.6 ? 4 : lit ? 3 : 3);
  }
  cleanOrphans(out);
  return out;
}

/** Wreck ground: the ice broken open round the hulk — dark crevasse water in a ragged hole, a rim of tilted slabs. */
export function iceHole(rx: number, ry: number, seed: number): Frame {
  const W = Math.ceil(rx * 2 + 20), H = Math.ceil(ry * 2 + 20), out = blank(W, H), cx = W / 2, cy = H / 2;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const nx = (x + 0.5 - cx) / rx, ny = (y + 0.5 - cy) / ry;
    const a = Math.atan2(ny, nx);
    const rag = 1 + (hash(Math.round(a * 10), 0, seed) - 0.5) * 0.16;
    const d = Math.hypot(nx, ny) / rag;
    if (d < 0.9) {
      // dark water with a few floating shards
      const shard = hash(x >> 2, y >> 2, seed + 1) < 0.08 && d < 0.84;
      setPx(out, x, y, shard ? ICE : 'citadel_iron', shard ? (hash(x, y, 2) < 0.5 ? 3 : 2) : d > 0.82 ? 1 : 0);
    } else if (d < 1.08) {
      // a rim of broken slabs: big cells, lit top faces (upper-left), ice-blue broken faces
      const cell = hash(Math.round(a * 9), 1, seed);
      const lit = Math.cos(a + Math.PI * 0.75) > -0.3;
      if (cell < 0.18) continue;
      setPx(out, x, y, d < 0.95 ? ICE : lit ? IVORY : ICE, d < 0.95 ? 1 : lit ? 3 : 2);
    }
  }
  // radial cracks running out into the snow
  for (let i = 0; i < 12; i++) {
    let a = (i / 12) * Math.PI * 2 + hash(i, 0, seed + 4) * 0.4;
    let x = cx + Math.cos(a) * rx * 1.02, y = cy + Math.sin(a) * ry * 1.02;
    const len = 5 + hash(i, 1, seed + 4) * 8;
    for (let s = 0; s < len; s++) {
      setPx(out, Math.round(x), Math.round(y), ICE, 1);
      a += (hash(i, s, seed + 5) - 0.5) * 0.5;
      x += Math.cos(a); y += Math.sin(a);
    }
  }
  return out;
}

/** Crack network spreading through the ice under the dying carrier, frame `k` of `n` (only the crack pixels). */
export function iceCracks(rx: number, ry: number, k: number, n: number, seed: number): Frame {
  const W = Math.ceil(rx * 2 + 30), H = Math.ceil(ry * 2 + 30), out = blank(W, H), cx = W / 2, cy = H / 2;
  const reach = 0.45 + (k / (n - 1)) * 0.75;
  for (let i = 0; i < 16; i++) {
    let a = (i / 16) * Math.PI * 2 + hash(i, 0, seed) * 0.3;
    let x = cx + Math.cos(a) * rx * 0.5, y = cy + Math.sin(a) * ry * 0.5;
    const len = (rx * 0.9 + hash(i, 1, seed) * rx * 0.5) * reach;
    for (let s = 0; s < len; s++) {
      setPx(out, Math.round(x), Math.round(y), ICE, 0);
      if (s % 4 === 1) setPx(out, Math.round(x) - 1, Math.round(y) - 1, IVORY, 4);
      a += (hash(i, s, seed + 1) - 0.5) * 0.55;
      x += Math.cos(a); y += Math.sin(a) * (ry / rx);
    }
  }
  return out;
}

/** The water line creeping over a sinking hulk, stage `k` of `n`: hulk pixels within a depth of its edge turn to slush. */
export function sinkFrame(hulk: Frame, k: number, n: number, seed: number): Frame {
  const out = blank(hulk.w, hulk.h);
  const depth = 2 + Math.round((k / (n - 1)) * 9);
  for (let y = 0; y < hulk.h; y++) for (let x = 0; x < hulk.w; x++) {
    if (!alphaAt(hulk, x, y)) continue;
    let d = 99;
    for (let r = 1; r <= depth + 2 && d === 99; r++) {
      if (!alphaAt(hulk, x - r, y) || !alphaAt(hulk, x + r, y) || !alphaAt(hulk, x, y - r) || !alphaAt(hulk, x, y + r)) d = r;
    }
    const jitter = Math.round((hash(x >> 2, y >> 2, seed + k) - 0.5) * 4);
    if (d > depth + jitter) continue;
    const src = rampAt(hulk, x, y);
    // raised parts (lit tones) stay proud a little longer
    if (src && src[1] >= 3 && d > depth - 2) continue;
    const foam = d === depth + jitter || d === depth + jitter - 1;
    setPx(out, x, y, foam ? ICE : 'citadel_iron', foam ? 1 : d <= 2 ? 0 : 1);
  }
  cleanOrphans(out);
  return out;
}

/** A dense white vapour puff, frame `k` of 6: a solid ivory billow with ice-blue shade lower-right, breaking up late. */
export function vapourPuff(k: number): Frame {
  const S = 24, out = blank(S, S), c = S / 2;
  const r = 3.2 + k * 1.5;
  const blobs = [[0, 0, 1], [-0.5, 0.2, 0.7], [0.45, 0.35, 0.66], [0.15, -0.4, 0.62]] as const;
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    let best = 9, bx = 0, by = 0;
    for (const [ox, oy, rr] of blobs) {
      const d = Math.hypot(x + 0.5 - c - ox * r, y + 0.5 - c - oy * r) / (r * rr);
      if (d < best) { best = d; bx = ox * r; by = oy * r; }
    }
    if (best > 1) continue;
    if (k >= 4 && hash(x >> 1, y >> 1, k) < (k - 3) * 0.22) continue;
    if (best > 0.86 && (x + y) % 2 === 1) continue; // dithered soft rim only
    const lit = -((x + 0.5 - c - bx) + (y + 0.5 - c - by)) / (r + 0.01);
    setPx(out, x, y, lit > -0.2 ? IVORY : ICE, lit > 0.35 ? 4 : lit > -0.2 ? 3 : lit > -0.6 ? 3 : 2);
  }
  cleanOrphans(out);
  return out;
}
