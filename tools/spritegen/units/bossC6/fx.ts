// `boss_c6_super_bomber` code-painted FX frames (v0.8 b6): engine smoke (grey) and soot (black), fire, sparks, wingtip
// vapour trails, glows and lamps, and the sand-and-fire impact burst where falling sections hit the dunes.
// All colours are units.json ramp steps; every frame is opaque pixels only (translucency comes from overlay alpha).

import { RAMPS, type Frame } from '../../render.ts';
import { blank, hash, setPx } from './lib.ts';

const n = (name: string) => RAMPS[name]!.length;

/** Hull ground-shadow offset while flying (screen px, true 45° lower-right). */
export const FLY_SHADOW = [34, 36] as const;
/** Vapour trail frames (scrolling up-screen 3 px per frame). */
export const TRAIL = { w: 5, h: 64, frames: 4, step: 3 } as const;

/** Soft blob with a lit upper-left rim and a dark lower-right crescent. */
function puff(f: Frame, cx: number, cy: number, r: number, name: string, base: number, holeK = 0): void {
  for (let y = Math.floor(cy - r - 1); y <= cy + r + 1; y++) for (let x = Math.floor(cx - r - 1); x <= cx + r + 1; x++) {
    const d = Math.hypot(x - cx, y - cy);
    if (d > r) continue;
    if (holeK && hash(x, y, holeK) < 0.22 && d > r * 0.55) continue;
    const lit = (cx - x) + (cy - y) > r * 0.55;
    const shade = (x - cx) + (y - cy) > r * 0.6;
    setPx(f, x, y, name, Math.max(0, Math.min(n(name) - 1, base + (lit ? 1 : shade ? -1 : 0))));
  }
}

function smokeFrame(k: number, name: string, base: number, size = 20): Frame {
  const f = blank(size, size);
  const c = size / 2;
  const r = 2.4 + k * (size > 20 ? 1.6 : 1.2);
  if (k < 4) puff(f, c, c, r, name, base, k >= 2 ? 31 + k : 0);
  else {
    puff(f, c - 3, c - 2, r * 0.55, name, base - 1, 40 + k);
    puff(f, c + 2.5, c + 1.5, r * 0.5, name, base - 1, 50 + k);
    if (k === 4) puff(f, c + 1, c - 4, r * 0.35, name, base - 1);
  }
  return f;
}

/** Flame licking aft (up-screen): the airflow drags engine fires back over the wing. */
function fireFrame(k: number, big: boolean): Frame {
  const W = big ? 14 : 10, H = big ? 24 : 16;
  const f = blank(W, H);
  const sway = [0, 1, 0, -1][k]!;
  for (let y = 0; y < H; y++) {
    const t = 1 - y / (H - 1); // 1 at the root (bottom), 0 at the tip (top)
    const half = Math.max(0, Math.round(((big ? 1.4 : 1) + (big ? 4.6 : 3.4) * Math.sin(t * Math.PI * 0.8)) * (0.85 + 0.15 * ((k + y) % 2))));
    const cx = Math.floor(W / 2) + Math.round(sway * (1 - t));
    for (let x = cx - half; x <= cx + half; x++) {
      const e = Math.abs(x - cx) / Math.max(1, half);
      if (y < 3 && hash(x, y, k + 3) < 0.4) continue;
      if (e > 0.72) setPx(f, x, y, 'livery_red', t < 0.4 ? 1 : 2);
      else if (e > 0.36 || t < 0.3) setPx(f, x, y, 'core_amber', 3);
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
  for (const [x, y] of [[1, 0], [0, 1], [1, 1], [2, 1], [1, 2]] as const) setPx(f, x, y, name, on ? (x === 1 && y === 1 ? n(name) - 1 : n(name) - 2) : 1);
  return f;
}

function glowFrame(name: string, r: number): Frame {
  const s = r * 2 + 1;
  const f = blank(s, s);
  for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) {
    const d = Math.hypot(x - r, y - r) / r;
    if (d > 1) continue;
    setPx(f, x, y, name, d < 0.3 ? n(name) - 1 : d < 0.62 ? n(name) - 2 : 1);
  }
  return f;
}

/** Wingtip vapour trail: a broken pale streak, densest at the tip (bottom) and fraying aft (up-screen). */
function trailFrame(k: number): Frame {
  const f = blank(TRAIL.w, TRAIL.h);
  for (let y = 0; y < TRAIL.h; y++) {
    const age = (TRAIL.h - 1 - y) / (TRAIL.h - 1); // 0 at the tip, 1 far aft
    const wy = y + k * TRAIL.step;
    const half = age < 0.15 ? 0 : 1;
    for (let x = 2 - half; x <= 2 + half; x++) {
      if (hash(x, Math.floor(wy / 2), 7) < age * 0.75) continue;
      setPx(f, x, y, 'livery_ivory', x === 2 && age < 0.5 ? 4 : 3);
    }
  }
  return f;
}

/** Impact burst where a falling section hits the dunes: k 0..5 (flash, fireball, sand plume, settling dust). */
function impactFrame(k: number): Frame {
  const S = 40;
  const f = blank(S, S);
  const c = S / 2;
  if (k === 0) { puff(f, c, c, 6, 'marking_yellow', 1); puff(f, c - 1, c - 1, 3, 'livery_ivory', 4); }
  else if (k === 1) { puff(f, c, c, 10, 'core_amber', 3, 81); puff(f, c - 2, c - 2, 5, 'marking_yellow', 1); }
  else if (k === 2) { puff(f, c, c, 13, 'scout_amber', 3, 82); puff(f, c + 1, c - 2, 7, 'core_amber', 3); puff(f, c - 4, c + 3, 4, 'dark_metal', 2); }
  else {
    // sand thrown up: warm ochre dust rings drifting with the scroll, blackened core
    const r = 11 + (k - 3) * 3;
    puff(f, c, c, r, 'scout_amber', k === 3 ? 3 : 2, 83 + k);
    puff(f, c + 1, c + 1, r * 0.45, 'dark_metal', 2, 90 + k);
  }
  return f;
}

/** Scattered debris chips (bare metal and navy skin) for the defeat sequence. */
function debrisFrame(v: number): Frame {
  const f = blank(9, 9);
  const P: Record<number, [number, number, string, number][]> = {
    0: [[1, 4, 'naval_steel', 4], [2, 4, 'naval_steel', 3], [3, 3, 'gantry_olive', 2], [4, 3, 'gantry_olive', 2], [5, 3, 'gantry_olive', 1], [4, 4, 'dark_metal', 0]],
    1: [[3, 3, 'gantry_olive', 3], [4, 3, 'gantry_olive', 2], [3, 4, 'gantry_olive', 2], [4, 4, 'gantry_olive', 1], [5, 4, 'dark_metal', 0], [5, 5, 'dark_metal', 0]],
    2: [[2, 2, 'livery_ivory', 4], [3, 3, 'livery_ivory', 3], [4, 4, 'livery_red', 2], [5, 5, 'dark_metal', 0]],
    3: [[3, 2, 'naval_steel', 4], [4, 2, 'naval_steel', 3], [3, 3, 'naval_steel', 2], [4, 3, 'foundry_iron', 1], [5, 3, 'dark_metal', 0]],
  };
  for (const [x, y, r, t] of P[v]!) setPx(f, x, y, r, t);
  return f;
}

/** [id suffix, frame, anchorX, anchorY]. */
export function fxFrames(P: string): [string, Frame, number, number][] {
  const out: [string, Frame, number, number][] = [];
  for (let k = 0; k < 6; k++) out.push([`${P}_smoke_${k}`, smokeFrame(k, 'crane_gunmetal', k < 2 ? 4 : 3), 10, 10]);
  for (let k = 0; k < 6; k++) out.push([`${P}_soot_${k}`, smokeFrame(k, 'dark_metal', 2), 10, 10]);
  for (let k = 0; k < 6; k++) out.push([`${P}_bigsoot_${k}`, smokeFrame(k + 1, 'dark_metal', 2, 28), 14, 14]);
  for (let k = 0; k < 4; k++) out.push([`${P}_fire_${k}`, fireFrame(k, false), 5, 14]);
  for (let k = 0; k < 4; k++) out.push([`${P}_bigfire_${k}`, fireFrame(k, true), 7, 21]);
  for (let k = 0; k < 3; k++) out.push([`${P}_spark_${k}`, sparkFrame(k), 5, 5]);
  for (let k = 0; k < TRAIL.frames; k++) out.push([`${P}_trail_${k}`, trailFrame(k), 2, TRAIL.h - 1]);
  for (let k = 0; k < 6; k++) out.push([`${P}_impact_${k}`, impactFrame(k), 20, 20]);
  for (let v = 0; v < 4; v++) out.push([`${P}_debris_${v}`, debrisFrame(v), 4, 4]);
  out.push([`${P}_lamp_red_on`, lampFrame('livery_red', true), 1, 1]);
  out.push([`${P}_lamp_green_on`, lampFrame('pickup_emerald', true), 1, 1]);
  out.push([`${P}_lamp_white_on`, lampFrame('livery_ivory', true), 1, 1]);
  out.push([`${P}_lamp_off`, lampFrame('livery_red', false), 1, 1]);
  out.push([`${P}_glow_red`, glowFrame('livery_red', 6), 6, 6]);
  out.push([`${P}_glow_green`, glowFrame('pickup_emerald', 5), 5, 5]);
  out.push([`${P}_glow_lamp`, glowFrame('livery_ivory', 5), 5, 5]);
  out.push([`${P}_glow_amber`, glowFrame('core_amber', 10), 10, 10]);
  out.push([`${P}_glow_core`, glowFrame('core_amber', 14), 14, 14]);
  return out;
}
