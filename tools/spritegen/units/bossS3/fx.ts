// Boss-only code-painted frames for `boss_s3_rail_fortress` (v0.8 k3). Smoke, soot, fire, glows, lamps, sparks and
// steam reuse the Stage 3 / Stage 4 painters under this pack's prefix; the foundry's own frames are painted here:
// furnace-vent and furnace-eye glows, rising embers, molten slag pouring off the chutes, slag droplets cooling on the
// track behind the engine, and the molten pool the wreck lies in. Deterministic; ramps from units.json.

import type { Frame } from '../../render.ts';
import { fxFrames as c4Fx } from '../bossC4/fx.ts';
import { blank, hash, setPx } from './lib.ts';

/** Hull ground shadow offset (screen px): crisp 45° lower-right cast shadow. The rig draws it with this offset. */
export const HULL_SHADOW = [15, 15] as const;
/** The tall works (stacks, crucibles, smelter roof) throw a longer 45° shadow. */
export const TALL_SHADOW = [26, 26] as const;

const KEEP = /^v8b_c4_(smoke|soot|bigsmoke|bigsoot|fire|bigfire|spark|lamp|glow|steam)/;

function glow(name: string, r: number, steps: readonly number[]): Frame {
  const s = r * 2 + 1;
  const f = blank(s, s);
  for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) {
    const d = Math.hypot(x - r, y - r) / r;
    if (d > 1) continue;
    setPx(f, x, y, name, d < 0.3 ? steps[0]! : d < 0.62 ? steps[1]! : steps[2]!);
  }
  return f;
}

/** Rising ember: k 0..2 (bright speck, cooling, dim). */
function emberFrame(k: number): Frame {
  const f = blank(3, 3);
  if (k === 0) { setPx(f, 1, 1, 'core_amber', 4); setPx(f, 1, 0, 'core_amber', 3); setPx(f, 0, 1, 'core_amber', 3); }
  else if (k === 1) { setPx(f, 1, 1, 'core_amber', 3); setPx(f, 1, 2, 'core_amber', 2); }
  else setPx(f, 1, 1, 'core_amber', 2);
  return f;
}

/** Molten stream pouring off a chute mouth, frame k of 4: a smooth tapering stream (bright core, red edges, a hot
 *  pulse running down it) landing in a flat splash with a cooling crust rim. */
function pourFrame(k: number): Frame {
  const W = 12, H = 14, fall = 10;
  const f = blank(W, H);
  for (let y = 0; y < fall; y++) {
    const cx = 6 + (y > 5 && (k & 1) ? 1 : 0) - (y > 7 && k === 2 ? 1 : 0);
    const half = y < 4 ? 1.5 : 1;
    for (let x = Math.floor(cx - half); x <= Math.ceil(cx + half - 1); x++) {
      const edge = x === Math.floor(cx - half) || (half > 1 && x === Math.ceil(cx + half - 1));
      const hot = ((y - k * 3) % 8 + 8) % 8 < 3;
      setPx(f, x, y, 'core_amber', edge ? 2 : hot ? 4 : 3);
    }
  }
  for (let y = fall - 1; y < H; y++) for (let x = 0; x < W; x++) {
    const d = Math.hypot((x - 6.2) / 4.8, (y - 11.4) / 1.9);
    if (d > 1) continue;
    if (d > 0.72) { if (hash(x, y, 30 + k) < 0.55) setPx(f, x, y, 'core_amber', 1); continue; }
    setPx(f, x, y, 'core_amber', d < 0.38 ? 4 : 3);
  }
  // one spatter flung clear of the splash, alternating sides
  setPx(f, k & 1 ? 1 : 10, 9 + (k >> 1), 'core_amber', 2);
  return f;
}

/** Slag droplet on the track, frame k of 4: white-hot, orange, red crust, dark crust with a glowing core. */
function dropFrame(k: number): Frame {
  const f = blank(7, 6);
  for (let y = 0; y < 6; y++) for (let x = 0; x < 7; x++) {
    const d = Math.hypot((x - 3) / 3.2, (y - 2.6) / 2.4);
    if (d > 1) continue;
    const tone = k === 0 ? (d < 0.5 ? 4 : 3) : k === 1 ? (d < 0.4 ? 4 : d < 0.8 ? 3 : 2) : k === 2 ? (d < 0.4 ? 3 : d < 0.8 ? 2 : 1) : (d < 0.35 ? 2 : 0);
    setPx(f, x, y, 'core_amber', tone);
  }
  return f;
}

/** Molten pool the wreck lies in: an irregular lobed blob, crusting at the rim. */
function poolFrame(): Frame {
  const W = 110, H = 64;
  const f = blank(W, H);
  const lobes: [number, number, number][] = [[55, 32, 26], [30, 36, 16], [80, 28, 18], [44, 20, 14], [70, 44, 14], [18, 30, 9]];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let v = 0;
    for (const [cx, cy, r] of lobes) v = Math.max(v, 1 - Math.hypot((x - cx) / r, (y - cy) / (r * 0.75)));
    v += (hash(x >> 1, y >> 1, 7) - 0.5) * 0.12;
    if (v <= 0) continue;
    const vein = Math.abs(Math.sin(x * 0.21 + y * 0.33) + Math.sin(y * 0.17 - x * 0.11)) < 0.25;
    setPx(f, x, y, 'core_amber', v < 0.1 ? 0 : v < 0.22 ? 1 : vein ? 4 : v > 0.55 ? 3 : 2);
  }
  return f;
}

/** [id (without the pack prefix), frame, anchorX, anchorY]. */
export function fxFrames(): [string, Frame, number, number][] {
  const out: [string, Frame, number, number][] = [];
  for (const [id, f, ax, ay] of c4Fx()) if (KEEP.test(id)) out.push([id.replace('v8b_c4_', ''), f, ax, ay]);
  out.push(['glow_vent', glow('core_amber', 6, [4, 3, 2]), 6, 6]);
  out.push(['glow_eye', glow('core_amber', 8, [4, 3, 2]), 8, 8]);
  out.push(['glow_furnace', glow('core_amber', 22, [3, 2, 1]), 22, 22]);
  for (let k = 0; k < 3; k++) out.push([`ember_${k}`, emberFrame(k), 1, 1]);
  for (let k = 0; k < 4; k++) out.push([`pour_${k}`, pourFrame(k), 6, 0]);
  for (let k = 0; k < 4; k++) out.push([`drop_${k}`, dropFrame(k), 3, 3]);
  out.push(['slagpool', poolFrame(), 55, 32]);
  return out;
}
