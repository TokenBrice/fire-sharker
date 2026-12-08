// Boss-only code-painted frames for `boss_c2_gantry` (v0.8 r1b): hull damage overlays, exhaust smoke, steam, fire,
// track dust, sparks, signal lamps and the hoist cable. Integer hash only (deterministic); ramps from units.json.

import { RAMPS, type Frame } from '../render.ts';
import { rampAt, setPx } from './bossC2Crane.ts';

/** Damage spots (screen px from the boss origin) per tier: [x, y, radius, kind]. Runtime fires use the same table. */
export const DAMAGE_SPOTS: readonly (readonly [number, number, number, 1 | 2 | 3])[] = [
  [-62, 4, 9, 1], [16, -2, 6, 1], [56, -50, 7, 1],
  [62, 8, 11, 2], [-30, -54, 8, 2], [-46, 10, 7, 2],
  [-16, -34, 9, 3], [70, -26, 9, 3], [-72, -24, 8, 3], [36, 32, 7, 3],
];

const hash = (x: number, y: number, k = 0): number => {
  let h = (x * 374761393 + y * 668265263 + k * 1442695041) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};

const blank = (w: number, h: number): Frame => ({ w, h, rgba: new Uint8Array(w * h * 4), mat: new Int16Array(w * h).fill(-1), tone: new Int8Array(w * h) });
const ramp = (name: string) => RAMPS[name]!;

/** Overlay holding only the pixels that tier `tier` damage changes on `hull` (cumulative over lower tiers). */
export function paintDamage(hull: Frame, tier: 1 | 2 | 3, ax: number, ay: number): Frame {
  const work: Frame = { ...hull, rgba: Uint8Array.from(hull.rgba) };
  for (const [sx, sy, r, t] of DAMAGE_SPOTS) {
    if (t > tier) continue;
    const cx = ax + sx, cy = ay + sy;
    const R = r + 3;
    for (let y = Math.floor(cy - R); y <= cy + R; y++) for (let x = Math.floor(cx - R); x <= cx + R; x++) {
      const src = rampAt(hull, x, y);
      if (!src) continue;
      const [name, tone] = src;
      const d = Math.hypot(x - cx, (y - cy) * 1.15) + (hash(x, y, t) - 0.5) * 3.2;
      const holeR = t === 1 ? r * 0.35 : r * 0.62;
      if (d < holeR) {
        // torn hole: near-black pit with lit, ragged upper-left lips; tier 3 pits glow from fires below
        const lip = Math.hypot(x - cx + 1, (y - cy + 1) * 1.15) + (hash(x, y, t) - 0.5) * 3.2 > holeR - 1.3;
        if (lip && x <= cx + 1 && y <= cy + 1) setPx(work, x, y, 'crane_oxide', 3);
        else if (lip) setPx(work, x, y, 'dark_metal', 1);
        else if (tier >= 3 && hash(x, y, 9) < 0.28) setPx(work, x, y, 'core_amber', hash(x, y, 4) < 0.5 ? 2 : 3);
        else setPx(work, x, y, 'dark_metal', 0);
      } else if (d < r) {
        // scorched plating: two steps darker, soot streaks running to the lower-right
        setPx(work, x, y, name, Math.max(0, tone - 2));
      } else if (d < R && hash(x, y, 7) < 0.5 && (x - cx) + (y - cy) > 0) {
        setPx(work, x, y, name, Math.max(0, tone - 1));
      }
    }
    // a bent plate flap thrown up beside tier 2/3 holes (lit top-left edge)
    if (t >= 2) {
      for (let k = 0; k < r; k++) setPx(work, Math.round(cx - r + k), Math.round(cy - r * 0.7 - (k % 3 === 0 ? 1 : 0)), 'crane_gunmetal', 4);
    }
  }
  // keep only changed pixels
  const out = blank(hull.w, hull.h);
  for (let i = 0; i < hull.w * hull.h; i++) {
    const o = i * 4;
    if (!hull.rgba[o + 3]) continue;
    if (work.rgba[o] !== hull.rgba[o] || work.rgba[o + 1] !== hull.rgba[o + 1] || work.rgba[o + 2] !== hull.rgba[o + 2]) {
      out.rgba.set(work.rgba.subarray(o, o + 4), o);
    }
  }
  return out;
}

/** Soft blob with a lit upper-left rim and a dark lower-right crescent. */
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

function smokeFrame(k: number, name: string, base: number): Frame {
  const f = blank(18, 18);
  const r = 2.5 + k * 1.1;
  if (k < 4) puff(f, 9, 9, r, name, base, k >= 2 ? 31 + k : 0);
  else {
    // breaking up into wisps
    puff(f, 6, 7, r * 0.55, name, base - 1, 40 + k);
    puff(f, 11.5, 10.5, r * 0.5, name, base - 1, 50 + k);
    if (k === 4) puff(f, 10, 5, r * 0.35, name, base - 1);
  }
  return f;
}

function fireFrame(k: number): Frame {
  const f = blank(12, 16);
  const sway = [0, 1, 0, -1][k]!;
  for (let y = 0; y < 16; y++) {
    const t = y / 15; // 0 top .. 1 base
    const half = Math.max(0, Math.round((1.2 + 4.2 * Math.sin(t * Math.PI * 0.85)) * (0.85 + 0.15 * ((k + y) % 2))));
    const cx = 6 + Math.round(sway * (1 - t));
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

function dustFrame(k: number): Frame {
  const f = blank(20, 14);
  const r = 2.5 + k * 1.2;
  puff(f, 8 - k * 0.3, 7, r * 0.8, 'desert_tan', k < 3 ? 3 : 2, 60 + k);
  puff(f, 12 + k * 0.4, 8, r * 0.62, 'desert_tan', 3, 70 + k);
  return f;
}

function sparkFrame(k: number): Frame {
  const f = blank(11, 11);
  const pts: [number, number][] = k === 0 ? [[5, 5], [4, 5], [6, 5], [5, 4], [5, 6]] : k === 1 ? [[3, 3], [7, 7], [7, 3], [3, 7], [5, 5]] : [[1, 2], [9, 3], [2, 9], [8, 8]];
  for (const [x, y] of pts) setPx(f, x, y, 'marking_yellow', k === 2 ? 1 : 2);
  if (k < 2) setPx(f, 5, 5, 'marking_yellow', 2);
  return f;
}

function lampFrame(name: string, on: boolean): Frame {
  const f = blank(3, 3);
  const n = ramp(name).length;
  for (const [x, y] of [[1, 0], [0, 1], [1, 1], [2, 1], [1, 2]] as const) setPx(f, x, y, name, on ? (x === 1 && y === 1 ? n - 1 : n - 2) : 1);
  return f;
}

/** Radial glow disc for additive blending (steps of one ramp, brightest in the centre). */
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

function cableFrame(len: number): Frame {
  const f = blank(1, len);
  for (let y = 0; y < len; y++) setPx(f, 0, y, 'dark_metal', y % 4 === 0 ? 2 : 1);
  return f;
}

/** [id, frame, anchorX, anchorY]. */
export function fxFrames(): [string, Frame, number, number][] {
  const out: [string, Frame, number, number][] = [];
  for (let k = 0; k < 6; k++) out.push([`v8b_c2_smoke_${k}`, smokeFrame(k, 'crane_gunmetal', k < 2 ? 2 : 3), 9, 9]);
  for (let k = 0; k < 6; k++) out.push([`v8b_c2_soot_${k}`, smokeFrame(k, 'dark_metal', 2), 9, 9]);
  for (let k = 0; k < 4; k++) out.push([`v8b_c2_steam_${k}`, smokeFrame(k + 1, 'livery_ivory', 3), 9, 9]);
  for (let k = 0; k < 4; k++) out.push([`v8b_c2_fire_${k}`, fireFrame(k), 6, 14]);
  for (let k = 0; k < 5; k++) out.push([`v8b_c2_dust_${k}`, dustFrame(k), 10, 7]);
  for (let k = 0; k < 3; k++) out.push([`v8b_c2_spark_${k}`, sparkFrame(k), 5, 5]);
  out.push(['v8b_c2_lamp_red_on', lampFrame('livery_red', true), 1, 1]);
  out.push(['v8b_c2_lamp_red_off', lampFrame('livery_red', false), 1, 1]);
  out.push(['v8b_c2_lamp_amber_on', lampFrame('core_amber', true), 1, 1]);
  out.push(['v8b_c2_glow_red', glowFrame('livery_red', 6), 6, 6]);
  out.push(['v8b_c2_glow_amber', glowFrame('core_amber', 9), 9, 9]);
  out.push(['v8b_c2_glow_lamp', glowFrame('core_amber', 5), 5, 5]);
  out.push(['v8b_c2_cable', cableFrame(20), 0, 0]);
  return out;
}

/** f5: smooth value noise in [0,1] (bilinear over an integer-hash lattice of cell size `k`). */
function vnoise(x: number, y: number, k: number, seed: number): number {
  const gx = Math.floor(x / k), gy = Math.floor(y / k), fx = x / k - gx, fy = y / k - gy;
  const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
  const a = hash(gx, gy, seed), b = hash(gx + 1, gy, seed), c = hash(gx, gy + 1, seed), d = hash(gx + 1, gy + 1, seed);
  return (a + (b - a) * sx) * (1 - sy) + (c + (d - c) * sx) * sy;
}

/**
 * f5: burn out the wreck's centre slab (the crushed core housing): a blown crater clear of the fallen boom, its torn
 * plating curled back with lit north-west lips, a soot field charring the pale slab to near-black, heat-scorched rust in
 * blotches, embers in the pit and soot dragged to the lower-right. Only gunmetal / plate pixels are touched, so the
 * fallen boom (oxide) still reads on top. In place on the rendered wreck frame.
 */
export function charWreckCentre(f: Frame, ax: number, ay: number): void {
  const cx = ax + 13, cy = ay - 17; // crater centre: upper-right of the slab, north-east of the fallen boom
  const CHARRED = new Set(['crane_plate', 'crane_gunmetal', 'dark_metal']);
  const src = { ...f, rgba: Uint8Array.from(f.rgba) };
  for (let y = ay - 44; y <= ay + 30; y++) for (let x = ax - 42; x <= ax + 42; x++) {
    const s = rampAt(src, x, y);
    if (!s || !CHARRED.has(s[0])) continue;
    const [name, tone] = s;
    const dx = x - cx, dy = (y - cy) * 1.15;
    const n1 = vnoise(x, y, 5, 41), n2 = vnoise(x, y, 3, 42);
    const d = Math.hypot(dx, dy) + (n1 - 0.5) * 4;
    // housing footprint in the wreck (soft edge) and soot blown to the lower-right
    const inSlab = Math.abs(x - ax) < 31 + (n2 - 0.5) * 6 && y > ay - 40 && y < ay + 22 + (n1 - 0.5) * 6;
    const burn = (inSlab ? 0.35 : 0) + Math.max(0, 1 - d / 30) + (dx + dy > 0 ? 0.12 : 0) + (n1 - 0.5) * 0.7;
    if (d < 10.5) {
      // the crater: black pit, a twisted spar across it, embers banked in the lower-right (the fire is still in there)
      const e = hash(x >> 1, y >> 1, 43); // 2 px clusters survive the orphan clean-up
      if (d > 9 && dx + dy > 0) setPx(f, x, y, 'dark_metal', 1);
      else if (Math.abs(dx + dy * 0.6 + 1) < 0.8 && d < 8.5) setPx(f, x, y, 'crane_gunmetal', 3);
      else if (dx + dy > -1 && d > 2 && d < 8.5 && e < 0.5) setPx(f, x, y, 'core_amber', e < 0.18 ? 3 : e < 0.36 ? 2 : 1);
      else setPx(f, x, y, 'dark_metal', 0);
    } else if (d < 13.5 && dx + dy < -2) {
      // plating peeled back round the crater: lit flaps on the sunward side, a dark gap under each
      setPx(f, x, y, d < 12 ? 'crane_plate' : 'dark_metal', d < 12 ? 3 : 0);
    } else if (burn > 0.95) setPx(f, x, y, 'dark_metal', n2 < 0.5 ? 0 : 1);
    else if (burn > 0.7) setPx(f, x, y, n2 > 0.72 ? 'crane_oxide' : 'dark_metal', 1);
    else if (burn > 0.45) setPx(f, x, y, n2 > 0.8 ? 'crane_oxide' : 'crane_gunmetal', 1);
    else if (burn > 0.25) setPx(f, x, y, name, Math.max(0, tone - 1));
  }
}
