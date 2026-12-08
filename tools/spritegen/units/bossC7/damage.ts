// `boss_c7_bomber_trio` per-ship damage (v0.8 b7): baked into whole bank frames, cumulative by tier.
//   tier 1: scattered bullet strikes and a scorched panel;
//   tier 2: one engine burnt out (charred cowl, embers), a hole torn clean through a wing (transparent);
//   tier 3: a second engine dead, a big ragged hole, the tail shot up.
// The runtime overlay puts fires and smoke trails on the same engines (`DEAD_ENGINES`).

import { OUTLINE_HEX, type Frame } from '../../render.ts';
import { BANK_ROLL, ENGINES, ROLL_Z, shipScale, specOf, type Ship } from './airframe.ts';
import { cleanOrphans, clearPx, hash, rampAt, setHex, setPx } from '../bossC3/lib.ts';

export type Tier = 0 | 1 | 2 | 3;
interface Spot { readonly x: number; readonly y: number; readonly z: number; readonly r: number; readonly tier: 1 | 2 | 3; readonly kind: 'scorch' | 'hole' | 'engine' | 'strikes' }

const eng = (side: -1 | 1, i: 0 | 1): readonly [number, number] => [side * ENGINES[i]![0], ENGINES[i]![1] - 9];
/** Engines that burn out at tier 2 and tier 3: [x, y] in lead units (the engine body, behind the cowl). */
export const DEAD_ENGINES: Readonly<Record<Ship, readonly [readonly [number, number], readonly [number, number]]>> = {
  lead: [eng(-1, 1), eng(1, 0)],
  wl: [eng(-1, 0), eng(1, 1)],
  wr: [eng(1, 1), eng(-1, 0)],
};

function spotsOf(ship: Ship): Spot[] {
  const [e2, e3] = DEAD_ENGINES[ship];
  const s = ship === 'wl' ? -1 : 1; // mirror the wing damage between the wingmen so they differ
  const base: Spot[] = [
    { x: s * 18, y: 22, z: 6, r: 9, tier: 1, kind: 'strikes' },
    { x: -s * 44, y: 24, z: 5, r: 8, tier: 1, kind: 'strikes' },
    { x: -s * 6, y: -14, z: 11, r: 4, tier: 1, kind: 'scorch' },
    { x: e2[0], y: e2[1], z: 8, r: 5.5, tier: 2, kind: 'engine' },
    { x: -s * 44, y: 22, z: 5, r: 5.2, tier: 2, kind: 'hole' },
    { x: s * 8, y: -30, z: 9, r: 4.5, tier: 2, kind: 'scorch' },
    { x: e3[0], y: e3[1], z: 8, r: 5.5, tier: 3, kind: 'engine' },
    { x: s * 26, y: 21, z: 5, r: 7.4, tier: 3, kind: 'hole' },
    { x: -s * 15, y: -44, z: 6, r: 5, tier: 3, kind: 'hole' },
    { x: s * 2, y: 40, z: 9, r: 5, tier: 3, kind: 'scorch' },
  ];
  return base;
}

/** Project a lead-unit point onto a ship's bank frame (pixel coordinates). */
export function projectSpot(ship: Ship, bank: -1 | 0 | 1, x: number, y: number, z: number): [number, number] {
  const k = shipScale(ship), r = bank * BANK_ROLL[ship], sp = specOf(ship);
  const xx = x * k, zz = z * k, oz = ROLL_Z * k;
  const xr = xx * Math.cos(r) - (zz - oz) * Math.sin(r);
  const zr = oz + xx * Math.sin(r) + (zz - oz) * Math.cos(r);
  const p = 1 + zr * (sp.persp ?? 0);
  return [sp.ax + xr * p, sp.ay + y * k * p];
}

/** Charred tone for a pixel of any material. */
function char(f: Frame, x: number, y: number, deep: boolean): void {
  const src = rampAt(f, x, y);
  if (!src) return;
  const [name, tone] = src;
  if (name === 'glass') setPx(f, x, y, 'dark_metal', deep ? 1 : 2);
  else if (name === 'c7_maroon' || name === 'crane_gunmetal') setPx(f, x, y, name, Math.max(0, tone - (deep ? 3 : 2)));
  else setPx(f, x, y, 'dark_metal', deep ? 0 : 1);
}

/** Paint cumulative damage up to `tier` onto a rendered bank frame (in place). */
export function paintShipDamage(f: Frame, ship: Ship, bank: -1 | 0 | 1, tier: Tier): void {
  if (!tier) return;
  const k = shipScale(ship);
  for (const [si, s] of spotsOf(ship).entries()) {
    if (s.tier > tier) continue;
    const [cx, cy] = projectSpot(ship, bank, s.x, s.y, s.z);
    const R = s.r * k;
    const seed = si * 13 + (ship === 'lead' ? 0 : ship === 'wl' ? 100 : 200);
    if (s.kind === 'strikes') {
      // a stitch of bullet strikes: dark pits with a lit upper-left burr
      for (let i = 0; i < 6; i++) {
        const px = Math.round(cx + (hash(i, seed, 1) - 0.5) * R * 2), py = Math.round(cy + (hash(i, seed, 2) - 0.5) * R);
        if (!rampAt(f, px, py) || !rampAt(f, px + 1, py) || !rampAt(f, px - 1, py - 1) || !rampAt(f, px + 2, py + 1)) continue;
        // a 2 px pit with its burr: the pit black, the skin torn up and lit on its upper-left
        setHex(f, px, py, OUTLINE_HEX);
        setHex(f, px + 1, py, OUTLINE_HEX);
        const up = rampAt(f, px - 1, py - 1)!;
        setPx(f, px - 1, py - 1, up[0], Math.min(4, up[1] + 1));
        setPx(f, px, py - 1, up[0], Math.min(4, up[1] + 1));
      }
      continue;
    }
    for (let y = Math.floor(cy - R * 2.6); y <= cy + R * 1.6; y++) for (let x = Math.floor(cx - R - 2); x <= cx + R + 2; x++) {
      if (!rampAt(f, x, y)) continue;
      const d = Math.hypot(x - cx, (y - cy) * 1.15) + (hash(x, y, seed) - 0.5) * 2.4;
      if (s.kind === 'hole') {
        if (d < R * 0.62) clearPx(f, x, y);
        else if (d < R * 0.62 + 1.1) {
          // torn skin: lit lip on the upper-left of the hole, black on the lower-right
          if (x - cx + (y - cy) > 0) setHex(f, x, y, OUTLINE_HEX);
          else { const src = rampAt(f, x, y)!; setPx(f, x, y, src[0], Math.min(4, src[1] + 2)); }
        } else if (d < R) char(f, x, y, false);
        else if (y < cy && Math.abs(x - cx) < R * 0.5 && d < R * 2.4 && hash(x, Math.floor(y / 2), seed + 3) < 0.55) char(f, x, y, false); // soot blown aft
      } else if (s.kind === 'engine') {
        if (d < R) {
          char(f, x, y, d < R * 0.6);
          if (d < R * 0.5 && hash(x, y, seed + 5) < 0.18) setPx(f, x, y, 'core_amber', 3);
        } else if (y < cy && Math.abs(x - cx) < R * 0.6 && d < R * 2.6 && hash(x, Math.floor(y / 2), seed + 7) < 0.6) char(f, x, y, false); // soot streaks aft
      } else if (d < R) char(f, x, y, d < R * 0.5);
      else if (y < cy && Math.abs(x - cx) < R * 0.5 && d < R * 2 && hash(x, Math.floor(y / 2), seed + 9) < 0.5) char(f, x, y, false);
    }
  }
  // remove stray single pixels the holes leave behind (opaque pixels with no opaque 4-neighbour)
  for (let y = 0; y < f.h; y++) for (let x = 0; x < f.w; x++) {
    if (!f.rgba[(y * f.w + x) * 4 + 3]) continue;
    let n = 0;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const X = x + dx, Y = y + dy;
      if (X >= 0 && Y >= 0 && X < f.w && Y < f.h && f.rgba[(Y * f.w + X) * 4 + 3]) n++;
    }
    if (n === 0) clearPx(f, x, y);
  }
  cleanOrphans(f);
}

/** Char a wreck frame all over (blotchy burnt paint, black streaks) — used on the falling break-up pieces. */
export function charWreck(f: Frame, seed: number): void {
  for (let y = 0; y < f.h; y++) for (let x = 0; x < f.w; x++) {
    const src = rampAt(f, x, y);
    if (!src) continue;
    // fine burnt patches (2-3 px) over a paint job one step darker; long soot streaks; a few live embers
    const blob = hash(Math.floor(x / 2), Math.floor(y / 2), seed) * 0.7 + hash(Math.floor((x + 1) / 3), Math.floor(y / 3), seed + 1) * 0.3;
    const streak = hash(x, Math.floor(y / 5), seed + 3) < 0.12;
    if (blob > 0.8 || streak) char(f, x, y, blob > 0.9);
    else if (src[1] > 0 && (src[0] === 'c7_maroon' || src[0] === 'crane_gunmetal')) setPx(f, x, y, src[0], src[1] - 1);
    if (hash(x, y, seed + 2) < 0.012) setPx(f, x, y, 'core_amber', 3);
  }
}
