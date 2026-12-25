// Boss-only code-painted frames for `boss_c10_mega_fortress` (v0.8 b10): stack smoke, soot, fire, sparks, glows, lamps,
// falling masonry and dust, gun-gallery shutters (the entrance), and the searchlight cones and light pool.
// Integer hash only (deterministic); colours from assets/palettes/units.json ramps. Glows and beams are drawn additive.

import { RAMPS, type Frame } from '../../render.ts';
import { blank, hash, setPx } from './lib.ts';

const ramp = (name: string) => RAMPS[name]!;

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

/** Radial glow disc for additive blending (steps of one ramp, brightest in the centre). */
function glowFrame(name: string, r: number, ry = r): Frame {
  const w = r * 2 + 1, h = ry * 2 + 1;
  const f = blank(w, h);
  const n = ramp(name).length;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const d = Math.hypot((x - r) / r, (y - ry) / ry);
    if (d > 1) continue;
    setPx(f, x, y, name, d < 0.3 ? n - 1 : d < 0.62 ? n - 2 : 1);
  }
  return f;
}

/** Falling masonry chunk (v 0..3): a brick or an iron plate fragment, lit top-left. */
function masonryFrame(v: number): Frame {
  const f = blank(7, 7);
  const shapes: [number, number, number, number][] = [[1, 2, 5, 3], [2, 1, 3, 5], [1, 1, 4, 4], [2, 2, 4, 3]];
  const [x0, y0, w, h] = shapes[v]!;
  const name = v === 2 ? 'citadel_iron' : 'citadel_brick';
  for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) {
    const lit = x === x0 || y === y0, dark = x === x0 + w - 1 || y === y0 + h - 1;
    setPx(f, x, y, name, lit ? 4 : dark ? 1 : 3);
  }
  return f;
}

/** Brick dust kicked up by falling masonry (k 0..3 growing and thinning). */
function dustFrame(k: number): Frame {
  const f = blank(16, 16);
  const r = 2.5 + k * 1.4;
  puff(f, 8, 8, r, 'citadel_brick', k < 2 ? 3 : 2, k >= 2 ? 60 + k : 0);
  return f;
}

/** Gun-gallery shutter plate (closed): a riveted iron leaf over a slot. */
function shutterPlate(): Frame {
  const f = blank(7, 5);
  for (let y = 0; y < 5; y++) for (let x = 0; x < 7; x++) setPx(f, x, y, 'citadel_iron', y === 0 || x === 0 ? 4 : y === 4 || x === 6 ? 1 : 2);
  setPx(f, 3, 2, 'citadel_iron', 4);
  return f;
}

// ── Searchlights ───────────────────────────────────────────────────────────────────────────────────────────────────

/** Beam set: `BEAM.frames` cones from -BEAM.maxDeg to +BEAM.maxDeg (0 = straight down, + toward screen east). */
export const BEAM = { frames: 13, maxDeg: 48, len: 250, halfDeg: 5.5, r0: 2 } as const;
export const beamDeg = (k: number): number => -BEAM.maxDeg + (k * 2 * BEAM.maxDeg) / (BEAM.frames - 1);

/** Standard 2x2 ordered Bayer matrix yielding 4 evenly spaced thresholds strictly in (0, 1). */
const BAYER2X2 = [[0, 2], [3, 1]] as const;

/** Searchlight cone `k`, anchored at the lamp. Cool white in length bands (bright near the lamp, fading out). */
function beamFrame(k: number): { f: Frame; ax: number; ay: number } {
  const a = (beamDeg(k) * Math.PI) / 180;
  const dx = Math.sin(a), dy = Math.cos(a);
  const half = Math.tan((BEAM.halfDeg * Math.PI) / 180);
  const L = BEAM.len, wEnd = BEAM.r0 + L * half;
  const xs = [0, dx * L - wEnd, dx * L + wEnd, -BEAM.r0, BEAM.r0];
  const ys = [0, dy * L - Math.abs(dx) * wEnd, dy * L + Math.abs(dx) * wEnd];
  const x0 = Math.floor(Math.min(...xs)) - 1, x1 = Math.ceil(Math.max(...xs)) + 1;
  const y0 = -2, y1 = Math.ceil(Math.max(...ys)) + 2;
  const f = blank(x1 - x0 + 1, y1 - y0 + 1);
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    const along = x * dx + y * dy, across = Math.abs(-x * dy + y * dx);
    if (along < 0 || along > L) continue;
    const w = BEAM.r0 + along * half;
    if (across > w) continue;
    const u = along / L, e = across / w;
    // Smooth banded falloff: bright near the lamp, fading cleanly toward the tail with no shoulder chop past u = 0.70.
    const uEff = u + 0.08 * e * e;
    let tone = uEff < 0.14 ? 4 : uEff < 0.38 ? 3 : uEff < 0.68 ? 2 : uEff < 0.88 ? 1 : 0;
    if (e > 0.72) tone = Math.max(0, tone - 1);
    // Smooth rounded tail fade (ordered 2x2 Bayer dither only on the very last 10% tip, no noisy random static).
    if (u > 0.88) {
      const t = (u - 0.88) / 0.12;
      if (e * e + t * t > 1.05) continue;
      if (u > 0.91) {
        const bayer = (BAYER2X2[y & 1]![x & 1]! + 0.5) / 4;
        if ((u - 0.91) / 0.09 > bayer) continue;
      }
    }
    setPx(f, x - x0, y - y0, 'livery_ivory', tone);
  }
  return { f, ax: -x0, ay: -y0 };
}

/** Light pool where a beam lands (an oval on the ground). */
function poolFrame(): Frame {
  const rx = 17, ry = 10;
  const f = blank(rx * 2 + 1, ry * 2 + 1);
  for (let y = 0; y <= ry * 2; y++) for (let x = 0; x <= rx * 2; x++) {
    const d = Math.hypot((x - rx) / rx, (y - ry) / ry);
    if (d > 1) continue;
    setPx(f, x, y, 'livery_ivory', d < 0.45 ? 3 : d < 0.8 ? 2 : 1);
  }
  return f;
}

/** [id, frame, anchorX, anchorY]. */
export function fxFrames(): [string, Frame, number, number][] {
  const out: [string, Frame, number, number][] = [];
  for (let k = 0; k < 6; k++) out.push([`v8b_c10_smoke_${k}`, smokeFrame(k, 'citadel_iron', k < 2 ? 4 : 3), 10, 10]);
  for (let k = 0; k < 6; k++) out.push([`v8b_c10_soot_${k}`, smokeFrame(k, 'citadel_iron', 2), 10, 10]);
  for (let k = 0; k < 6; k++) out.push([`v8b_c10_bigsoot_${k}`, smokeFrame(k + 1, 'citadel_iron', 2, 26), 13, 13]);
  for (let k = 0; k < 4; k++) out.push([`v8b_c10_fire_${k}`, fireFrame(k, false), 6, 14]);
  for (let k = 0; k < 4; k++) out.push([`v8b_c10_bigfire_${k}`, fireFrame(k, true), 8, 19]);
  for (let k = 0; k < 3; k++) out.push([`v8b_c10_spark_${k}`, sparkFrame(k), 5, 5]);
  for (let v = 0; v < 4; v++) out.push([`v8b_c10_masonry_${v}`, masonryFrame(v), 3, 3]);
  for (let k = 0; k < 4; k++) out.push([`v8b_c10_dust_${k}`, dustFrame(k), 8, 8]);
  out.push(['v8b_c10_gallery_shut', shutterPlate(), 3, 2]);
  out.push(['v8b_c10_lamp_red_on', lampFrame('livery_red', true), 1, 1]);
  out.push(['v8b_c10_lamp_amber_on', lampFrame('core_amber', true), 1, 1]);
  out.push(['v8b_c10_lamp_off', lampFrame('livery_red', false), 1, 1]);
  // crown vents (two frames of a heat pulse; they stand in for the legacy quad halo frames)
  out.push(['v8b_c10_vent_0', glowFrame('core_amber', 4, 2), 4, 2], ['v8b_c10_vent_1', glowFrame('core_amber', 3, 2), 3, 2]);
  out.push(['v8b_c10_glow_red', glowFrame('livery_red', 6), 6, 6]);
  out.push(['v8b_c10_glow_amber', glowFrame('core_amber', 10), 10, 10]);
  out.push(['v8b_c10_glow_slot', glowFrame('core_amber', 5, 3), 5, 3]);
  out.push(['v8b_c10_glow_trench', glowFrame('core_amber', 44, 6), 44, 6]);
  out.push(['v8b_c10_glow_lamp', glowFrame('livery_ivory', 6), 6, 6]);
  out.push(['v8b_c10_glow_core', glowFrame('core_amber', 18), 18, 18]);
  out.push(['v8b_c10_glow_fissure', glowFrame('core_amber', 9, 20), 9, 20]);
  for (let k = 0; k < BEAM.frames; k++) { const b = beamFrame(k); out.push([`v8b_c10_beam_${String(k).padStart(2, '0')}`, b.f, b.ax, b.ay]); }
  const p = poolFrame();
  out.push(['v8b_c10_pool', p, p.w >> 1, p.h >> 1]);
  return out;
}
