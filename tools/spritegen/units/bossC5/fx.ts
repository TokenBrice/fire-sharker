// Boss-only code-painted frames for `boss_c5_hover_tank` (v0.8 b5): spinning lift-fan blades, the dust ring blown out
// from under the skirt (8 looping frames), the detached ground shadow (core + penumbra), rear exhaust flicker, smoke,
// soot, fire, glows, lamps, sparks, scattered debris and scorch marks. Integer hash only (deterministic); colours from
// assets/palettes/units.json ramps.

import type { P2 } from '../../mesh.ts';
import { RAMPS, type Frame } from '../../render.ts';
import { deckOutline } from './hull.ts';
import { blank, hash, inPoly, inflate, setPx } from './lib.ts';

const ramp = (name: string) => RAMPS[name]!;

// ── Lift-fan blades ─────────────────────────────────────────────────────────────────────────────────────────────────

export const FAN_FRAMES = 6;
/** Seven twisted blades; frame k turns them by k/6 of one blade pitch (clockwise). Radius r (duct well radius). */
export function fanFrame(k: number, r: number): Frame {
  const s = Math.ceil(r) * 2 + 3;
  const c = (s - 1) / 2;
  const f = blank(s, s);
  const N = 7, pitch = (Math.PI * 2) / N;
  const rot = (k / FAN_FRAMES) * pitch;
  for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) {
    const dx = x - c, dy = y - c, d = Math.hypot(dx, dy);
    if (d > r) continue;
    if (d < 3.6) { // hub: bone spinner with an orange cap, lit top-left
      const lit = dx + dy < -1.5;
      setPx(f, x, y, d < 1.6 ? 'livery_orange' : 'canvas_cream', d < 1.6 ? 3 : lit ? 3 : 1);
      continue;
    }
    if (d < 4.6) { setPx(f, x, y, 'dark_metal', 1); continue; }
    let a = Math.atan2(dy, dx) - rot;
    a = ((a % pitch) + pitch) % pitch; // 0..pitch, blade leading edge at 0
    const w = pitch * (0.52 - 0.18 * (d / r)); // blades taper toward the tip
    if (a > w) continue;
    // twisted blade: lit leading edge, mid face, dark trailing edge; blades facing the key light read brighter
    const face = Math.cos(Math.atan2(dy, dx) + Math.PI * 0.75); // +1 toward the top-left light
    const u = a / w;
    let t = u < 0.22 ? 4 : u < 0.7 ? 3 : 2;
    if (face < -0.3) t -= 1;
    if (d > r - 1.2) t = Math.min(t, 2);
    setPx(f, x, y, 'steel', t);
  }
  return f;
}

// ── Ground shadow: detached, soft (penumbra ring + dark core) ─────────────────────────────────────────────────────────

/** Filled skirt footprint inflated by `grow` px (any opaque colour: drawn as a black silhouette in the shadow layer). */
export function shadowFrame(grow: number): Frame {
  const outline = inflate(deckOutline('A'), 12 + grow);
  const W = 196 + grow * 2, H = 176 + grow * 2, ax = W >> 1, ay = 86 + grow;
  const f = blank(W, H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (inPoly(outline, x - ax + 0.5, y - ay + 0.5)) setPx(f, x, y, 'dark_metal', 0);
  return f;
}
export const SHADOW_ANCHOR = (grow: number): P2 => [(196 + grow * 2) >> 1, 86 + grow];

// ── Dust ring blown out from under the skirt ────────────────────────────────────────────────────────────────────────

export const DUST = { w: 250, h: 228, ax: 125, ay: 112, frames: 8 } as const;
/** Evenly spaced points along a closed outline with their outward normals (screen y down). */
function perimeter(poly: readonly P2[], step: number): { p: P2; n: P2 }[] {
  const out: { p: P2; n: P2 }[] = [];
  let area = 0;
  for (let i = 0; i < poly.length; i++) { const a = poly[i]!, b = poly[(i + 1) % poly.length]!; area += a[0] * b[1] - b[0] * a[1]; }
  const sg = area > 0 ? 1 : -1;
  let carry = 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i]!, b = poly[(i + 1) % poly.length]!;
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const n: P2 = [((b[1] - a[1]) / L) * sg, (-(b[0] - a[0]) / L) * sg];
    for (let t = carry; t < L; t += step) out.push({ p: [a[0] + ((b[0] - a[0]) * t) / L, a[1] + ((b[1] - a[1]) * t) / L], n });
    carry = (carry - L) % step; if (carry < 0) carry += step;
  }
  return out;
}

/**
 * Dust frame `k`: clumps of grit blown out from under the skirt, each travelling outward along the skirt normal
 * (2 px per frame on a 24 px cycle), shrinking and darkening as it spreads; heavier at the rear corners and flanks
 * (where the lift fans blow), lighter at the bow. A light tan that reads over olive grass and grey concrete alike.
 */
export function dustFrames(): Frame[] {
  const { w, h, ax, ay } = DUST;
  const skirt = inflate(deckOutline('A'), 12.6);
  const pts = perimeter(skirt, 6);
  const band = inflate(skirt, 4.5), bandIn = inflate(skirt, 2.2);
  const frames: Frame[] = [];
  const CYCLE = 24;
  for (let k = 0; k < DUST.frames; k++) {
    const f = blank(w, h);
    // haze band hugging the skirt: broken billows rolling out from under the bag (they shift with the frame)
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const X = x - ax + 0.5, Y = y - ay + 0.5;
      if (inPoly(skirt, X, Y) || !inPoly(band, X, Y)) continue;
      const a = Math.atan2(Y, X);
      const b = Math.floor(((a + Math.PI) / (Math.PI * 2)) * 48 + k * 0.5);
      if (hash(b, 0, 21) < 0.35) continue; // gaps between billows
      const outer = inPoly(bandIn, X, Y) ? 0 : 1;
      if (outer && hash(x >> 1, y >> 1, 22 + k) < 0.5) continue;
      setPx(f, x, y, 'desert_tan', outer ? 2 : (X + Y < 0 ? 3 : 2));
    }
    pts.forEach(({ p, n }, i) => {
      const rear = p[1] < -20 ? 1 : p[1] > 40 ? 0.5 : 0.8;
      for (let j = 0; j < 3; j++) {
        const ph = Math.floor(hash(i, j, 7) * CYCLE);
        const g = (ph + k * 3 + j * 8) % CYCLE; // 0..23 px out from the skirt edge
        const reach = (14 + 10 * hash(i, j, 8)) * rear;
        if (g < 3 || g > reach || hash(i, j, 9) > 0.25 + 0.55 * rear) continue;
        const fade = g / reach;
        const r = 2.4 - fade * 1.5;
        const sw = (hash(i, j, 10) - 0.5) * 0.8; // slight swirl off the normal
        const cx = ax + p[0] + (n[0] - n[1] * sw) * (g + 1), cy = ay + p[1] + (n[1] + n[0] * sw) * (g + 1);
        for (let y = Math.floor(cy - r); y <= cy + r; y++) for (let x = Math.floor(cx - r); x <= cx + r; x++) {
          const d = Math.hypot(x - cx, y - cy);
          if (d > r || x < 0 || y < 0 || x >= w || y >= h) continue;
          const lit = (cx - x) + (cy - y) > r * 0.4;
          setPx(f, x, y, 'desert_tan', fade < 0.4 ? (lit ? 4 : 3) : fade < 0.75 ? (lit ? 3 : 2) : 2);
        }
      }
    });
    frames.push(f);
  }
  return frames;
}

// ── Exhaust, smoke, soot, fire, glows, lamps, sparks, debris, scorch ─────────────────────────────────────────────────

/** Rear jet heat flicker pointing north (up-screen), 3 frames. */
function exhaustFrame(k: number): Frame {
  const f = blank(10, 14);
  const L = [9, 12, 7][k]!;
  for (let y = 0; y < L; y++) {
    const t = y / L; // 0 at the nozzle (bottom) .. 1 at the tip
    const half = Math.max(0, Math.round(3.6 * (1 - t) + 0.4));
    const yy = 13 - y;
    for (let x = 5 - half; x <= 4 + half; x++) {
      const e = Math.abs(x - 4.5) / Math.max(1, half);
      if (t > 0.6 && hash(x, yy, k) < 0.4) continue;
      if (e < 0.4 && t < 0.45) setPx(f, x, yy, 'marking_yellow', 2);
      else if (e < 0.75 && t < 0.75) setPx(f, x, yy, 'core_amber', 3);
      else setPx(f, x, yy, 'core_amber', 2);
    }
  }
  return f;
}

function puff(f: Frame, cx: number, cy: number, r: number, name: string, base: number, holeK = 0): void {
  const n = ramp(name).length;
  for (let y = Math.floor(cy - r - 1); y <= cy + r + 1; y++) for (let x = Math.floor(cx - r - 1); x <= cx + r + 1; x++) {
    const d = Math.hypot(x - cx, y - cy);
    if (d > r) continue;
    if (holeK && hash(x, y, holeK) < 0.22 && d > r * 0.55) continue;
    const lit = (cx - x) + (cy - y) > r * 0.55;
    const shade = (x - cx) + (y - cy) > r * 0.6;
    setPx(f, x, y, name, Math.max(0, Math.min(n - 1, base + (lit ? 1 : shade ? -1 : 0))));
  }
}

function smokeFrame(k: number, name: string, base: number, size = 20): Frame {
  const f = blank(size, size);
  const c = size / 2;
  const r = 2.6 + k * 1.25;
  if (k < 4) puff(f, c, c, Math.min(r, c - 1), name, base, k >= 2 ? 31 + k : 0);
  else {
    puff(f, c - 3, c - 2, r * 0.55, name, base - 1, 40 + k);
    puff(f, c + 2.5, c + 1.5, r * 0.5, name, base - 1, 50 + k);
    if (k === 4) puff(f, c + 1, c - 4, r * 0.35, name, base - 1);
  }
  return f;
}

function fireFrame(k: number, big: boolean): Frame {
  const W = big ? 16 : 12, H = big ? 22 : 16;
  const f = blank(W, H);
  const sway = [0, 1, 0, -1][k]!;
  for (let y = 0; y < H; y++) {
    const t = y / (H - 1);
    const half = Math.max(0, Math.round(((big ? 1.6 : 1.2) + (big ? 5.6 : 4.2) * Math.sin(t * Math.PI * 0.85)) * (0.85 + 0.15 * ((k + y) % 2))));
    const cx = W / 2 + Math.round(sway * (1 - t));
    for (let x = cx - half; x <= cx + half; x++) {
      const e = Math.abs(x - cx) / Math.max(1, half);
      if (y < 3 && hash(x, y, k + 3) < 0.4) continue;
      if (e > 0.72) setPx(f, x, y, 'livery_red', t > 0.6 ? 1 : 2);
      else if (e > 0.36 || t < 0.25) setPx(f, x, y, 'core_amber', 3);
      else setPx(f, x, y, 'marking_yellow', t > 0.55 ? 2 : 1);
    }
  }
  return f;
}

function sparkFrame(k: number): Frame {
  const f = blank(11, 11);
  const pts: [number, number][] = k === 0 ? [[5, 5], [4, 5], [6, 5], [5, 4], [5, 6]] : k === 1 ? [[3, 3], [7, 7], [7, 3], [3, 7], [5, 5]] : [[1, 2], [9, 3], [2, 9], [8, 8]];
  for (const [x, y] of pts) setPx(f, x, y, 'marking_yellow', k === 2 ? 1 : 2);
  return f;
}

function lampFrame(name: string, on: boolean): Frame {
  const f = blank(3, 3);
  const n = ramp(name).length;
  for (const [x, y] of [[1, 0], [0, 1], [1, 1], [2, 1], [1, 2]] as const) setPx(f, x, y, name, on ? (x === 1 && y === 1 ? n - 1 : n - 2) : 1);
  return f;
}

function glowFrame(name: string, r: number): Frame {
  const s = r * 2 + 1;
  const f = blank(s, s);
  const n = ramp(name).length;
  for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) {
    const d = Math.hypot(x - r, y - r) / r;
    if (d > 1) continue;
    setPx(f, x, y, name, d < 0.3 ? n - 1 : d < 0.62 ? n - 2 : 1);
  }
  return f;
}

/** Torn skirt flap / armour shard thrown off (v 0..3), lit top-left edge. */
function debrisFrame(v: number): Frame {
  const f = blank(9, 9);
  const P: Record<number, [number, number, string, number][]> = {
    0: [[1, 4, 'dark_metal', 2], [2, 4, 'dark_metal', 3], [3, 3, 'dark_metal', 3], [4, 3, 'dark_metal', 2], [5, 4, 'dark_metal', 1], [6, 5, 'dark_metal', 1], [3, 4, 'dark_metal', 1], [4, 4, 'dark_metal', 1]],
    1: [[3, 3, 'canvas_cream', 3], [4, 3, 'canvas_cream', 2], [5, 3, 'canvas_cream', 2], [3, 4, 'canvas_cream', 2], [4, 4, 'canvas_cream', 1], [5, 4, 'canvas_cream', 1], [6, 4, 'dark_metal', 0], [5, 5, 'dark_metal', 0]],
    2: [[2, 2, 'steel', 3], [3, 3, 'steel', 2], [4, 4, 'steel', 2], [5, 5, 'steel', 1], [6, 6, 'dark_metal', 0], [3, 2, 'steel', 3]],
    3: [[3, 2, 'livery_orange', 3], [4, 2, 'livery_orange', 2], [2, 3, 'livery_orange', 2], [3, 3, 'livery_orange', 2], [4, 3, 'livery_orange', 1], [5, 3, 'dark_metal', 0], [3, 4, 'dark_metal', 0]],
  };
  for (const [x, y, r, t] of P[v]!) setPx(f, x, y, r, t);
  return f;
}

/** Scorch mark burnt into the ground where the wreck came down (v 0..1). */
function scorchFrame(v: number): Frame {
  const W = v ? 40 : 30, H = v ? 26 : 20;
  const f = blank(W, H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const a = Math.atan2(y - H / 2, x - W / 2);
    const rr = 1 + 0.18 * Math.sin(a * 5 + v) + 0.1 * Math.sin(a * 9 + v * 2);
    const d = Math.hypot((x - W / 2) / (W / 2 - 1), (y - H / 2) / (H / 2 - 1)) / rr;
    if (d > 1 || (d > 0.75 && hash(x, y, 90 + v) < 0.45)) continue;
    setPx(f, x, y, 'dark_metal', d < 0.5 ? 0 : 1);
  }
  return f;
}

/** [id, frame, anchorX, anchorY]. */
export function fxFrames(): [string, Frame, number, number][] {
  const out: [string, Frame, number, number][] = [];
  for (let k = 0; k < 3; k++) out.push([`v8b_c5_exhaust_${k}`, exhaustFrame(k), 5, 13]);
  for (let k = 0; k < 6; k++) out.push([`v8b_c5_smoke_${k}`, smokeFrame(k, 'steel', k < 2 ? 3 : 2), 10, 10]);
  for (let k = 0; k < 6; k++) out.push([`v8b_c5_soot_${k}`, smokeFrame(k, 'dark_metal', 2), 10, 10]);
  for (let k = 0; k < 6; k++) out.push([`v8b_c5_bigsoot_${k}`, smokeFrame(k + 1, 'dark_metal', 2, 26), 13, 13]);
  for (let k = 0; k < 6; k++) out.push([`v8b_c5_bigdust_${k}`, smokeFrame(k + 1, 'desert_tan', k < 3 ? 3 : 2, 26), 13, 13]);
  for (let k = 0; k < 4; k++) out.push([`v8b_c5_fire_${k}`, fireFrame(k, false), 6, 14]);
  for (let k = 0; k < 4; k++) out.push([`v8b_c5_bigfire_${k}`, fireFrame(k, true), 8, 19]);
  for (let k = 0; k < 3; k++) out.push([`v8b_c5_spark_${k}`, sparkFrame(k), 5, 5]);
  for (let v = 0; v < 4; v++) out.push([`v8b_c5_debris_${v}`, debrisFrame(v), 4, 4]);
  for (let v = 0; v < 2; v++) { const s = scorchFrame(v); out.push([`v8b_c5_scorch_${v}`, s, s.w >> 1, s.h >> 1]); }
  out.push(['v8b_c5_lamp_red_on', lampFrame('livery_red', true), 1, 1]);
  out.push(['v8b_c5_lamp_off', lampFrame('livery_red', false), 1, 1]);
  out.push(['v8b_c5_lamp_white_on', lampFrame('livery_ivory', true), 1, 1]);
  out.push(['v8b_c5_lamp_amber_on', lampFrame('core_amber', true), 1, 1]);
  out.push(['v8b_c5_glow_red', glowFrame('livery_red', 6), 6, 6]);
  out.push(['v8b_c5_glow_amber', glowFrame('core_amber', 10), 10, 10]);
  out.push(['v8b_c5_glow_lamp', glowFrame('livery_ivory', 5), 5, 5]);
  out.push(['v8b_c5_glow_core', glowFrame('core_amber', 12), 12, 12]);
  return out;
}
