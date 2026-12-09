// Boss-only code-painted frames for `boss_s1_colossus` (v0.8 k1): exhaust heat, smoke, soot, fire, glows, lamps, sparks,
// debris, scorch marks and track dust. The frame painters follow the Stage 5 boss kit (same look across the bosses);
// integer hash only (deterministic); colours from assets/palettes/units.json ramps.

import { RAMPS, type Frame } from '../../render.ts';
import { blank, hash, setPx } from './lib.ts';

const ramp = (name: string) => RAMPS[name]!;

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
    1: [[3, 3, 'crane_plate', 3], [4, 3, 'crane_plate', 2], [5, 3, 'crane_plate', 2], [3, 4, 'crane_plate', 2], [4, 4, 'crane_plate', 1], [5, 4, 'crane_plate', 1], [6, 4, 'dark_metal', 0], [5, 5, 'dark_metal', 0]],
    2: [[2, 2, 'crane_gunmetal', 3], [3, 3, 'crane_gunmetal', 2], [4, 4, 'crane_gunmetal', 2], [5, 5, 'crane_gunmetal', 1], [6, 6, 'dark_metal', 0], [3, 2, 'crane_gunmetal', 3]],
    3: [[3, 2, 'crane_oxide', 3], [4, 2, 'crane_oxide', 2], [2, 3, 'crane_oxide', 2], [3, 3, 'crane_oxide', 2], [4, 3, 'crane_oxide', 1], [5, 3, 'dark_metal', 0], [3, 4, 'dark_metal', 0]],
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
  for (let k = 0; k < 3; k++) out.push([`v8b_s1_exhaust_${k}`, exhaustFrame(k), 5, 13]);
  for (let k = 0; k < 6; k++) out.push([`v8b_s1_smoke_${k}`, smokeFrame(k, 'steel', k < 2 ? 3 : 2), 10, 10]);
  for (let k = 0; k < 6; k++) out.push([`v8b_s1_soot_${k}`, smokeFrame(k, 'dark_metal', 2), 10, 10]);
  for (let k = 0; k < 6; k++) out.push([`v8b_s1_bigsoot_${k}`, smokeFrame(k + 1, 'dark_metal', 2, 26), 13, 13]);
  for (let k = 0; k < 6; k++) out.push([`v8b_s1_bigdust_${k}`, smokeFrame(k + 1, 'desert_tan', k < 3 ? 3 : 2, 26), 13, 13]);
  for (let k = 0; k < 4; k++) out.push([`v8b_s1_fire_${k}`, fireFrame(k, false), 6, 14]);
  for (let k = 0; k < 4; k++) out.push([`v8b_s1_bigfire_${k}`, fireFrame(k, true), 8, 19]);
  for (let k = 0; k < 3; k++) out.push([`v8b_s1_spark_${k}`, sparkFrame(k), 5, 5]);
  for (let v = 0; v < 4; v++) out.push([`v8b_s1_debris_${v}`, debrisFrame(v), 4, 4]);
  for (let v = 0; v < 2; v++) { const s = scorchFrame(v); out.push([`v8b_s1_scorch_${v}`, s, s.w >> 1, s.h >> 1]); }
  out.push(['v8b_s1_lamp_red_on', lampFrame('livery_red', true), 1, 1]);
  out.push(['v8b_s1_lamp_off', lampFrame('livery_red', false), 1, 1]);
  out.push(['v8b_s1_lamp_white_on', lampFrame('livery_ivory', true), 1, 1]);
  out.push(['v8b_s1_lamp_amber_on', lampFrame('core_amber', true), 1, 1]);
  out.push(['v8b_s1_glow_red', glowFrame('livery_red', 6), 6, 6]);
  out.push(['v8b_s1_glow_amber', glowFrame('core_amber', 10), 10, 10]);
  out.push(['v8b_s1_glow_lamp', glowFrame('livery_ivory', 5), 5, 5]);
  out.push(['v8b_s1_glow_core', glowFrame('core_amber', 12), 12, 12]);
  out.push(['v8b_s1_glow_head', glowFrame('livery_ivory', 8), 8, 8]);
  for (let k = 0; k < 6; k++) out.push([`v8b_s1_dust_${k}`, smokeFrame(k, 'concrete', k < 3 ? 4 : 3), 10, 10]);
  return out;
}
