// `boss_s5_cryo_carrier` damage (v0.8 k5): cumulative damage overlays — holed and scorched armour whose burnt patches
// ice over with rime crust, and from tier 2 ruptured coolant tanks (a torn gash in the tank with frost spray round it;
// the overlay adds the venting white jets) — and the wreck: the hull broken in two across the reactor, both halves
// settling into the ice, scorched and rimed.

import { recolor } from '../../mesh.ts';
import { render, type Frame, type RenderSpec } from '../../render.ts';
import { GEO, HULL_SPEC, hullMesh } from './hull.ts';
import { blank, cleanOrphans, hash, rampAt, setPx } from './lib.ts';

/** Damage spots (screen px from the boss origin): [x, y, radius, tier]. Runtime fires and smoke use the same table. */
export const DAMAGE: readonly (readonly [number, number, number, 1 | 2 | 3])[] = [
  [-46, -48, 5, 1], [54, 62, 5, 1], [-24, 30, 4, 1],
  [16, -50, 6, 2], [-50, 36, 6, 2], [6, 56, 5, 2],
  [-24, -40, 7, 3], [44, 40, 6, 3], [-14, 64, 6, 3], [52, -48, 6, 3],
];
/** Ruptured coolant tanks: [side, y of the gash, tier]. The overlay vents a white jet out of each. */
export const TANK_RUPTURES: readonly (readonly [-1 | 1, number, 2 | 3])[] = [[-1, 4, 2], [1, -4, 3]];

/** Overlay holding only the pixels tier `tier` damage changes on the hull frame (cumulative over lower tiers). */
export function paintDamage(hull: Frame, tier: 1 | 2 | 3, ax: number, ay: number): Frame {
  const work: Frame = { ...hull, rgba: Uint8Array.from(hull.rgba) };
  for (const [sx, sy, r, t] of DAMAGE) {
    if (t > tier) continue;
    const cx = ax + sx, cy = ay + sy;
    const RR = r + 4;
    for (let y = Math.floor(cy - RR); y <= cy + RR; y++) for (let x = Math.floor(cx - RR); x <= cx + RR; x++) {
      const src = rampAt(hull, x, y);
      if (!src) continue;
      const [name, tone] = src;
      const d = Math.hypot(x - cx, y - cy) + (hash(x, y, t) - 0.5) * 2.6;
      const holeR = t === 1 ? r * 0.45 : r * 0.65;
      if (d < holeR) {
        const lip = Math.hypot(x - cx + 1, y - cy + 1) + (hash(x, y, t) - 0.5) * 2.6 > holeR - 1.2;
        if (lip && x <= cx && y <= cy) setPx(work, x, y, 'cryo_frost', 4); // rimed torn lip catching the light
        else if (lip) setPx(work, x, y, 'citadel_iron', 2);
        else if (tier >= 3 && t >= 2 && hash(x, y, 9) < 0.4) setPx(work, x, y, 'core_amber', hash(x, y, 4) < 0.5 ? 2 : 3);
        else setPx(work, x, y, 'citadel_iron', 0);
      } else if (d < r + 1) {
        // burnt plating, iced over: blackened with a crust of rime in clumps (never single pixels)
        const rime = hash((x + 1) >> 1, (y + 1) >> 1, t + 30) < 0.32 && x - cx + (y - cy) < 2;
        if (rime) setPx(work, x, y, 'cryo_frost', 3);
        else setPx(work, x, y, 'citadel_iron', Math.min(2, Math.max(1, tone - 1)));
      } else if (d < RR && hash(x, y, 7) < 0.5 && x - cx + (y - cy) > 0) {
        setPx(work, x, y, name, Math.max(0, tone - 1));
      }
    }
  }
  // ruptured coolant tanks: a dark torn gash across the tank, frost sprayed round it
  for (const [side, gy, t] of TANK_RUPTURES) {
    if (t > tier) continue;
    const cx = ax + side * GEO.tankX, cy = ay + gy;
    for (let y = cy - 7; y <= cy + 7; y++) for (let x = cx - 10; x <= cx + 10; x++) {
      const src = rampAt(hull, x, y);
      if (!src) continue;
      const dx = x - cx, dy = y - cy;
      const gash = Math.abs(dy + dx * 0.35) < 1.6 + (hash(x, y, 11) - 0.5) && Math.abs(dx) < GEO.tankR;
      if (gash) setPx(work, x, y, 'citadel_iron', Math.abs(dy + dx * 0.35) < 0.8 ? 0 : 1);
      else if (Math.hypot(dx * 0.8, dy) < 7 && hash((x + 1) >> 1, (y + 1) >> 1, 12 + t) < 0.42) setPx(work, x, y, 'cryo_frost', hash(x >> 1, y >> 1, 3) < 0.5 ? 4 : 3);
    }
  }
  const out = blank(hull.w, hull.h);
  for (let i = 0; i < hull.w * hull.h; i++) {
    const k = i * 4;
    if (!hull.rgba[k + 3]) continue;
    if (work.rgba[k] !== hull.rgba[k] || work.rgba[k + 1] !== hull.rgba[k + 1] || work.rgba[k + 2] !== hull.rgba[k + 2]) {
      out.rgba.set(work.rgba.subarray(k, k + 4), k);
    }
  }
  cleanOrphans(out);
  return out;
}

/** Break line across the hull (screen y from the origin, plus a jag): the hull snaps through the reactor well. */
export const BREAK_Y = -4;
export const breakAt = (x: number): number => BREAK_Y + Math.round(Math.sin(x * 0.29) * 2.2 + Math.sin(x * 0.11) * 2);
/** How the two halves settle: the bow half slews up-left and drops deeper, the stern half sags back. */
export const WRECK_SHIFT = { bow: [-3, -5], stern: [2, 3] } as const;
export const WRECK_HULL_SPEC: RenderSpec = { ...HULL_SPEC, w: 234, h: 196, ax: 117, ay: 94 };

/** Char a rendered hull: one tone darker overall, big burnt blotches round the damage spots, rime on the burnt lit side. */
function scorch(f: Frame, ax: number, ay: number, seed: number): void {
  for (let y = 0; y < f.h; y++) for (let x = 0; x < f.w; x++) {
    const src = rampAt(f, x, y);
    if (!src) continue;
    const [name, tone] = src;
    let burn = 0;
    for (const [sx, sy, r] of DAMAGE) {
      const d = Math.hypot(x - ax - sx, y - ay - sy) / (r * 2.1) + (hash(x >> 1, y >> 1, seed) - 0.5) * 0.25;
      burn = Math.max(burn, 1 - d);
    }
    if (burn > 0.5) setPx(f, x, y, 'citadel_iron', burn > 0.78 ? 0 : 1);
    else if (burn > 0.28) setPx(f, x, y, name === 'cryo_frost' ? 'citadel_iron' : name, name === 'cryo_frost' ? 2 : Math.max(0, tone - 2));
    else if (name !== 'citadel_iron' && name !== 'cryo_frost') setPx(f, x, y, name, Math.max(0, tone - 1));
  }
}

/** The wreck: the scorched hull snapped in two across the reactor, the halves pulled apart (the gap shows the water). */
export function renderWreck(seed = 5): Frame {
  const hull = render(recolor(hullMesh('A', 1), (t) => ({ mat: t.mat, bias: t.bias - (t.mat === 'livery_orange' ? 1 : 0) })), HULL_SPEC);
  scorch(hull, HULL_SPEC.ax, HULL_SPEC.ay, seed);
  const W = WRECK_HULL_SPEC;
  const out = blank(W.w, W.h);
  for (let y = 0; y < hull.h; y++) for (let x = 0; x < hull.w; x++) {
    const i = (y * hull.w + x) * 4;
    if (!hull.rgba[i + 3]) continue;
    const rx = x - HULL_SPEC.ax, ry = y - HULL_SPEC.ay;
    const by = breakAt(rx);
    if (Math.abs(ry - by) <= 1) continue; // the torn gap itself
    const [dx, dy] = ry < by ? WRECK_SHIFT.bow : WRECK_SHIFT.stern;
    const ox = W.ax + rx + dx, oy = W.ay + ry + dy;
    if (ox < 0 || oy < 0 || ox >= W.w || oy >= W.h) continue;
    out.rgba.set(hull.rgba.subarray(i, i + 4), (oy * W.w + ox) * 4);
    // glowing torn edges along the break
    if (Math.abs(ry - by) === 2 && hash(x, y, seed + 7) < 0.55) setPx(out, ox, oy, 'core_amber', hash(x, y, 2) < 0.5 ? 2 : 3);
    else if (Math.abs(ry - by) === 3 && hash(x, y, seed + 8) < 0.4) setPx(out, ox, oy, 'citadel_iron', 0);
  }
  cleanOrphans(out);
  return out;
}
