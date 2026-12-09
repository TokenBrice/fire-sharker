// `boss_s6_otakebi` code-painted FX frames (v0.8 k6): engine flames for both thruster configurations (cruise: short
// blue-white cones; jet mode: long white-hot afterburners with shock diamonds, plus the wingtip boosters), sputtering
// flames of failing engines, smoke / soot / fire / sparks / debris, wingtip contrails, lamps and glows, and the cream
// cloud puffs the ship breaks through on its entrance and falls through at the end.
// All colours are units.json ramp steps; every frame is opaque pixels only (translucency comes from overlay alpha).

import { RAMPS, type Frame } from '../../render.ts';
import { blank, hash, setPx } from './lib.ts';

const n = (name: string) => RAMPS[name]!.length;

/** Ground (cloud-deck) shadow offset while flying (screen px): far to the lower-right, it flies high above the clouds. */
export const FLY_SHADOW = [26, 58] as const;
/** Flame frame boxes [w, h]; the anchor is the nozzle (bottom centre): flames trail aft, up-screen. */
export const FLAME = { cruise: [15, 26], jet: [21, 52], pod: [11, 30], sick: [15, 26] } as const;
/** Contrail frames (scrolling up-screen `step` px per frame). */
export const TRAIL = { w: 5, h: 70, frames: 4, step: 3 } as const;
export const CLOUD_R = [7, 10, 13, 16] as const;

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

/** Flame licking aft (up-screen): the airflow drags hull fires back over the deck. */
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

/**
 * Engine flame, nozzle at the bottom centre, trailing up-screen. `kind`:
 *   cruise — short blue-white cone (glass ramp) with a white core;
 *   jet    — long white-hot afterburner: white core, gold and orange body, three shock diamonds, ragged red tip;
 *   pod    — the wingtip booster's narrow amber-white jet;
 *   sick   — a failing engine coughing short ragged red-orange tongues.
 */
function flameFrame(kind: keyof typeof FLAME, k: number): Frame {
  const [W, H] = FLAME[kind];
  const f = blank(W, H);
  const cx = (W - 1) / 2;
  const len = kind === 'sick' ? [0.55, 0.9, 0.4, 0.75][k]! : [1, 0.92, 0.97, 0.88][k]!;
  const R = kind === 'jet' ? 9.6 : kind === 'cruise' ? 6.8 : kind === 'pod' ? 4.8 : 6.4;
  for (let y = 0; y < H; y++) {
    const u = (H - 1 - y) / (H - 1); // 0 at the nozzle, 1 at the far tip
    if (u > len) continue;
    const v = u / len;
    // body radius: full at the nozzle, tapering, with a slight flicker per frame
    let r = R * (1 - v) ** (kind === 'jet' ? 0.42 : kind === 'pod' ? 0.5 : 0.6) * (0.92 + 0.08 * Math.sin((y + k * 3) * 1.3));
    if (kind === 'sick') r *= 0.75 + 0.45 * hash(Math.floor(y / 3), k, 21);
    for (let x = 0; x < W; x++) {
      const e = Math.abs(x - cx) / Math.max(0.6, r);
      if (e > 1) continue;
      if (v > 0.7 && hash(x, y, k + 40) < (v - 0.7) * 2.2) continue; // ragged tip
      if (kind === 'cruise') {
        if (e < 0.4 && v < 0.55) setPx(f, x, y, 'livery_ivory', 4);
        else if (e < 0.75 && v < 0.85) setPx(f, x, y, 'glass', 3);
        else setPx(f, x, y, 'glass', 2);
      } else if (kind === 'jet') {
        const diamond = [0.14, 0.3, 0.46].some((d) => Math.abs(v - d - k * 0.012) < 0.03);
        if ((e < 0.3 && v < 0.2) || (diamond && e < 0.5)) setPx(f, x, y, 'livery_ivory', 4);
        else if (e < 0.5 && v < 0.6) setPx(f, x, y, 'marking_yellow', 1);
        else if (e < 0.8 && v < 0.82) setPx(f, x, y, 'core_amber', 3);
        else setPx(f, x, y, 'livery_red', v > 0.85 ? 2 : 3);
      } else if (kind === 'pod') {
        if (e < 0.45 && v < 0.55) setPx(f, x, y, 'livery_ivory', 4);
        else if (v < 0.7) setPx(f, x, y, 'marking_yellow', 2);
        else setPx(f, x, y, 'core_amber', 3);
      } else {
        if (e < 0.35 && v < 0.3) setPx(f, x, y, 'marking_yellow', 2);
        else if (e < 0.7 && v < 0.65) setPx(f, x, y, 'core_amber', 3);
        else setPx(f, x, y, 'livery_red', v > 0.8 ? 2 : 3);
      }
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

/** Wingtip contrail: a broken pale streak, densest at the tip (bottom) and fraying aft (up-screen). */
function trailFrame(k: number): Frame {
  const f = blank(TRAIL.w, TRAIL.h);
  for (let y = 0; y < TRAIL.h; y++) {
    const age = (TRAIL.h - 1 - y) / (TRAIL.h - 1); // 0 at the tip, 1 far aft
    const wy = y + k * TRAIL.step;
    const half = age < 0.12 ? 0 : 1;
    for (let x = 2 - half; x <= 2 + half; x++) {
      if (hash(x, Math.floor(wy / 2), 7) < age * 0.7) continue;
      setPx(f, x, y, 'livery_ivory', x === 2 && age < 0.5 ? 4 : 3);
    }
  }
  return f;
}

/** Cream cumulus puff (the cloud deck the ship breaks through and falls into): lit top-left, cool shade lower-right. */
function cloudFrame(i: number): Frame {
  const r = CLOUD_R[i]!;
  const S = r * 2 + 6;
  const f = blank(S, S);
  const c = S / 2;
  const blobs: [number, number, number][] = [[0, 0, 1], [-0.5, 0.25, 0.62], [0.5, 0.2, 0.66], [0.1, -0.45, 0.55]];
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    let inside = false, lit = 0;
    for (const [bx, by, br] of blobs) {
      const d = Math.hypot(x - (c + bx * r), y - (c + by * r)) / (br * r);
      if (d <= 1) { inside = true; lit = Math.max(lit, -((x - (c + bx * r)) + (y - (c + by * r))) / (br * r)); }
    }
    if (!inside) continue;
    if (lit > 0.45) setPx(f, x, y, 'livery_ivory', 4);
    else if (lit > -0.35) setPx(f, x, y, 'canvas_cream', 3);
    else if (lit > -0.85) setPx(f, x, y, 'livery_ivory', 3);
    else setPx(f, x, y, 'livery_ivory', 2);
  }
  return f;
}

/** Scattered debris chips (navy armour, brass trim, bare iron) for the death throes. */
function debrisFrame(v: number): Frame {
  const f = blank(9, 9);
  const P: Record<number, [number, number, string, number][]> = {
    0: [[1, 4, 'citadel_iron', 4], [2, 4, 'citadel_iron', 3], [3, 3, 'navy_hull', 2], [4, 3, 'navy_hull', 2], [5, 3, 'navy_hull', 1], [4, 4, 'citadel_iron', 0]],
    1: [[3, 3, 'navy_hull', 3], [4, 3, 'navy_hull', 2], [3, 4, 'navy_hull', 2], [4, 4, 'navy_hull', 1], [5, 4, 'citadel_iron', 0], [5, 5, 'citadel_iron', 0]],
    2: [[2, 2, 'brass_bronze', 4], [3, 3, 'brass_bronze', 3], [4, 4, 'brass_bronze', 2], [5, 5, 'citadel_iron', 0]],
    3: [[3, 2, 'livery_red', 3], [4, 2, 'livery_red', 2], [3, 3, 'navy_hull', 2], [4, 3, 'navy_hull', 1], [5, 3, 'citadel_iron', 0]],
  };
  for (const [x, y, r, t] of P[v]!) setPx(f, x, y, r, t);
  return f;
}

/** [id suffix, frame, anchorX, anchorY]. */
export function fxFrames(P: string): [string, Frame, number, number][] {
  const out: [string, Frame, number, number][] = [];
  for (const kind of ['cruise', 'jet', 'pod', 'sick'] as const) {
    const [w, h] = FLAME[kind];
    for (let k = 0; k < 4; k++) out.push([`${P}_flame_${kind}_${k}`, flameFrame(kind, k), (w - 1) >> 1, h - 1]);
  }
  for (let k = 0; k < 6; k++) out.push([`${P}_smoke_${k}`, smokeFrame(k, 'crane_gunmetal', k < 2 ? 4 : 3), 10, 10]);
  for (let k = 0; k < 6; k++) out.push([`${P}_soot_${k}`, smokeFrame(k, 'dark_metal', 2), 10, 10]);
  for (let k = 0; k < 6; k++) out.push([`${P}_bigsoot_${k}`, smokeFrame(k + 1, 'dark_metal', 2, 28), 14, 14]);
  for (let k = 0; k < 4; k++) out.push([`${P}_fire_${k}`, fireFrame(k, false), 5, 14]);
  for (let k = 0; k < 4; k++) out.push([`${P}_bigfire_${k}`, fireFrame(k, true), 7, 21]);
  for (let k = 0; k < 3; k++) out.push([`${P}_spark_${k}`, sparkFrame(k), 5, 5]);
  for (let k = 0; k < TRAIL.frames; k++) out.push([`${P}_trail_${k}`, trailFrame(k), 2, TRAIL.h - 1]);
  for (let i = 0; i < CLOUD_R.length; i++) { const f = cloudFrame(i); out.push([`${P}_cloud_${i}`, f, f.w >> 1, f.h >> 1]); }
  for (let v = 0; v < 4; v++) out.push([`${P}_debris_${v}`, debrisFrame(v), 4, 4]);
  out.push([`${P}_lamp_red_on`, lampFrame('livery_red', true), 1, 1]);
  out.push([`${P}_lamp_green_on`, lampFrame('pickup_emerald', true), 1, 1]);
  out.push([`${P}_lamp_white_on`, lampFrame('livery_ivory', true), 1, 1]);
  out.push([`${P}_lamp_off`, lampFrame('livery_red', false), 1, 1]);
  out.push([`${P}_glow_red`, glowFrame('livery_red', 6), 6, 6]);
  out.push([`${P}_glow_green`, glowFrame('pickup_emerald', 5), 5, 5]);
  out.push([`${P}_glow_lamp`, glowFrame('livery_ivory', 5), 5, 5]);
  out.push([`${P}_glow_blue`, glowFrame('glass', 8), 8, 8]);
  out.push([`${P}_glow_amber`, glowFrame('core_amber', 10), 10, 10]);
  out.push([`${P}_glow_core`, glowFrame('core_amber', 16), 16, 16]);
  return out;
}
