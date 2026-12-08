// `boss_c9_hovercraft_trio` code-painted FX (v0.8 b9): detached hover shadows, the air-cushion snow ring, blown-snow
// plume puffs, fire, smoke and soot, crash bursts, the scorched crash scar on the ice, lamps, glows and sparks.
// All colours come from units.json ramps; every pixel is opaque (soft edges are dithered, translucency is the
// overlay's alpha). Deterministic: a fixed integer hash only.

import type { Frame } from '../../render.ts';
import { alphaAt, blank, cleanOrphans, hash, rampAt, setPx } from './lib.ts';

const ICE = 'cryo_ice'; // #25365a #5a7ca6 #a9c8e0 #eef6fc
const IVORY = 'livery_ivory';

/** Detached ground shadow from a craft frame: solid core, a dithered 2 px soft edge (pixel-crisp). */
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

/** Air-cushion ring: snow blown out from under the skirt edge, `k` of `n` frames (craft-sized, drawn under it). */
export function cushionFrame(f: Frame, k: number, n: number): Frame {
  const PAD = 6;
  const out = blank(f.w + PAD * 2, f.h + PAD * 2);
  const inside = (x: number, y: number) => alphaAt(f, x - PAD, y - PAD);
  const cx = out.w / 2, cy = out.h / 2;
  for (let y = 0; y < out.h; y++) for (let x = 0; x < out.w; x++) {
    if (inside(x, y)) continue;
    let d = 99;
    for (let r = 1; r <= 5 && d === 99; r++) {
      if (inside(x - r, y) || inside(x + r, y) || inside(x, y - r) || inside(x, y + r)) d = r;
    }
    if (d > 5) continue;
    const ang = Math.atan2(y - cy, x - cx);
    // puffs travel outward over the frames; denser along the stern and flanks, thin at the bow
    const band = (ang * 7 + (k / n) * Math.PI * 2 + hash(Math.round(ang * 9), 0, 5) * 2) % (Math.PI * 2);
    const rear = 0.55 + 0.45 * Math.sin(ang);
    const dens = (1 - d / 6) * rear * (0.6 + 0.4 * Math.cos(band));
    const h = hash(x, y, k);
    if (h > dens) continue;
    const lit = x - cx + (y - cy) < 0;
    setPx(out, x, y, ICE, d <= 2 ? (lit ? 3 : 2) : lit ? 2 : 1);
  }
  cleanOrphans(out);
  return out;
}

/** A blown-snow plume puff, frame `k` of 6: grows, then breaks up. Lit ivory top-left, ice-blue shade lower-right. */
export function snowPuff(k: number, seed = 0): Frame {
  const S = 22, out = blank(S, S), c = S / 2;
  const r = 2.8 + k * 1.45;
  const blobs = [[0, 0, 1], [-0.45, 0.25, 0.72], [0.4, 0.3, 0.68], [0.1, -0.35, 0.6]] as const;
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    let best = 9, bx = 0, by = 0;
    for (const [ox, oy, rr] of blobs) {
      const d = Math.hypot(x + 0.5 - c - ox * r, y + 0.5 - c - oy * r) / (r * rr);
      if (d < best) { best = d; bx = ox * r; by = oy * r; }
    }
    if (best > 1) continue;
    if (k >= 3 && hash(x, y, seed + k) < (k - 2) * 0.2 + (best > 0.7 ? 0.25 : 0)) continue;
    if (best > 0.8 && (x + y) % 2 === 1) continue; // dithered soft rim
    const nx = (x + 0.5 - c - bx), ny = (y + 0.5 - c - by);
    const lit = -(nx + ny) / (r + 0.01);
    setPx(out, x, y, lit > 0.5 ? IVORY : ICE, lit > 0.5 ? 4 : lit > 0.1 ? 3 : lit > -0.35 ? 2 : 1);
  }
  cleanOrphans(out);
  return out;
}

/** Flame tongue, frame `k` of 4 (big = 14×18, small = 9×12). */
export function flame(k: number, big: boolean): Frame {
  const W = big ? 14 : 9, H = big ? 18 : 12, out = blank(W, H);
  const cx = W / 2, base = H - 2;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const t = (base - y) / (H - 3); // 0 base .. 1 tip
    if (t < -0.12 || t > 1) continue;
    const sway = Math.sin(t * 3.2 + k * 1.7) * t * (big ? 2.2 : 1.4);
    const half = (big ? 6 : 4) * (1 - t * 0.85) * (0.85 + 0.3 * hash(k, Math.round(t * 6), 3));
    const d = Math.abs(x + 0.5 - cx - sway) / Math.max(0.6, half);
    if (d > 1 || (t > 0.6 && hash(x, y, k + 9) < (t - 0.6) * 1.4)) continue;
    if (d < 0.35 && t < 0.55) setPx(out, x, y, 'marking_yellow', 2);
    else if (d < 0.7 && t < 0.8) setPx(out, x, y, 'core_amber', 3);
    else setPx(out, x, y, 'core_amber', t > 0.7 ? 1 : 2);
  }
  cleanOrphans(out);
  return out;
}

/** Smoke (grey) or soot (black) puff, frame `k` of 6. */
export function smokePuff(k: number, soot: boolean, big: boolean): Frame {
  const S = big ? 26 : 18, out = blank(S, S), c = S / 2;
  const r = (big ? 3.4 : 2.4) + k * (big ? 1.6 : 1.05);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const nx = x + 0.5 - c, ny = y + 0.5 - c;
    const d = Math.hypot(nx, ny * 1.08) / r + (hash(x >> 1, y >> 1, k + (soot ? 40 : 0)) - 0.5) * 0.3;
    if (d > 1) continue;
    if (k >= 3 && hash(x, y, k + 3) < (k - 2) * 0.18) continue;
    if (d > 0.74 && (x + y) % 2 === 1) continue; // dithered soft rim (pixel-crisp)
    const lit = -(nx + ny) / r;
    if (soot) setPx(out, x, y, 'dark_metal', lit > 0.45 ? 2 : lit > -0.25 ? 1 : 0);
    else setPx(out, x, y, IVORY, lit > 0.45 ? 3 : lit > -0.25 ? 2 : 1);
  }
  cleanOrphans(out);
  return out;
}

/** Crash burst on the ice, frame `k` of 6: a white-hot flash, then an expanding ring of snow and ice chunks. */
export function crashBurst(k: number): Frame {
  const S = 72, out = blank(S, S), c = S / 2;
  const r = 8 + k * 5;
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const nx = x + 0.5 - c, ny = (y + 0.5 - c) * 1.25;
    const d = Math.hypot(nx, ny);
    if (k <= 1 && d < 10 - k * 3) { setPx(out, x, y, d < 5 ? 'marking_yellow' : 'core_amber', d < 5 ? 2 : 3); continue; }
    const band = Math.abs(d - r);
    const w = 3.2 - k * 0.35;
    if (band > w) continue;
    if (hash(x >> 1, y >> 1, k + 20) < 0.35 + k * 0.09) continue;
    const lit = -(nx + ny) / (d + 0.01);
    setPx(out, x, y, lit > 0.2 ? IVORY : ICE, lit > 0.2 ? 4 : band < w * 0.5 ? 2 : 1);
  }
  // flung chunks
  for (let i = 0; i < 10; i++) {
    const a = hash(i, 1, 7) * Math.PI * 2, d = r * (0.8 + hash(i, 2, 7) * 0.5);
    const x = Math.round(c + Math.cos(a) * d), y = Math.round(c + Math.sin(a) * d * 0.8);
    setPx(out, x, y, 'dark_metal', 1); setPx(out, x + 1, y, 'dark_metal', 2); setPx(out, x, y + 1, 'dark_metal', 0);
  }
  cleanOrphans(out);
  return out;
}

/** Crash scar on the ice (drawn under a wreck): radial cracks through bare ice and a scorched, melted ring. */
export function crashScar(rx: number, ry: number, seed: number): Frame {
  const W = Math.ceil(rx * 2 + 16), H = Math.ceil(ry * 2 + 16), out = blank(W, H), cx = W / 2, cy = H / 2;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const nx = (x + 0.5 - cx) / rx, ny = (y + 0.5 - cy) / ry;
    const d = Math.hypot(nx, ny) + (hash(x >> 1, y >> 1, seed) - 0.5) * 0.22;
    if (d < 0.78) setPx(out, x, y, hash(x >> 2, y >> 2, seed + 1) < 0.5 ? 'dark_metal' : ICE, hash(x, y, seed + 2) < 0.3 ? 1 : 0);
    else if (d < 1) { if (hash(x, y, seed + 3) < 0.6) setPx(out, x, y, ICE, d < 0.9 ? 1 : 2); }
  }
  for (let i = 0; i < 9; i++) {
    let a = hash(i, 0, seed + 4) * Math.PI * 2;
    let x = cx + Math.cos(a) * rx * 0.85, y = cy + Math.sin(a) * ry * 0.85;
    const len = 6 + hash(i, 1, seed + 4) * 12;
    for (let s = 0; s < len; s++) {
      setPx(out, Math.round(x), Math.round(y), ICE, 0);
      if (s % 3 === 0) setPx(out, Math.round(x) - 1, Math.round(y) - 1, ICE, 3);
      a += (hash(i, s, seed + 5) - 0.5) * 0.6;
      x += Math.cos(a); y += Math.sin(a);
    }
  }
  return out;
}

/** Dithered disc glow (drawn additively at low alpha). */
export function glow(r: number, ramp: string, tone: number): Frame {
  const S = r * 2 + 2, out = blank(S, S), c = S / 2;
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const d = Math.hypot(x + 0.5 - c, y + 0.5 - c) / r;
    if (d > 1) continue;
    if (d < 0.55 || (d < 0.8 && (x + y) % 2 === 0) || (x % 2 === 0 && y % 2 === 0)) setPx(out, x, y, ramp, d < 0.4 ? tone : Math.max(0, tone - 1));
  }
  return out;
}

export function lamp(ramp: string | null): Frame {
  const out = blank(3, 3);
  for (const [x, y] of [[1, 0], [0, 1], [1, 1], [2, 1], [1, 2]] as const) {
    if (!ramp) setPx(out, x, y, 'dark_metal', x === 1 && y === 1 ? 2 : 1);
    else setPx(out, x, y, ramp, x === 1 && y === 1 ? 9 : 3);
  }
  return out;
}

export function sparks(k: number): Frame {
  const out = blank(16, 16);
  for (let i = 0; i < 6; i++) {
    const a = hash(i, k, 11) * Math.PI * 2, d = 2 + hash(i, k, 12) * 6;
    const x = Math.round(8 + Math.cos(a) * d), y = Math.round(8 + Math.sin(a) * d);
    setPx(out, x, y, 'marking_yellow', 2); setPx(out, x + 1, y, 'core_amber', 3);
  }
  return out;
}

/** Skirt ripple: lit rubber wrinkles running round the skirt band (only the changed pixels), frame `k` of `n`. */
export function rippleFrame(f: Frame, ax: number, ay: number, k: number, n: number, waves: number): Frame {
  const out = blank(f.w, f.h);
  for (let y = 0; y < f.h; y++) for (let x = 0; x < f.w; x++) {
    const src = rampAt(f, x, y);
    if (!src || src[0] !== 'dark_metal') continue;
    // only the outer skirt band (an opaque-to-transparent step within 4 px outward)
    const ang = Math.atan2(y - ay, x - ax);
    let edge = false;
    for (let r = 1; r <= 4 && !edge; r++) if (!alphaAt(f, Math.round(x + Math.cos(ang) * r), Math.round(y + Math.sin(ang) * r))) edge = true;
    if (!edge) continue;
    const ph = (((ang / (Math.PI * 2)) * waves + k / n) % 1 + 1) % 1;
    if (ph > 0.16) continue;
    const lit = Math.cos(ang + Math.PI * 0.75) > 0;
    setPx(out, x, y, 'dark_metal', lit ? 3 : 2);
  }
  return out;
}
