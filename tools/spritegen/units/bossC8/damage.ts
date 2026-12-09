// `boss_c8_carrier` damage (v0.8 b8, adapted from the Stage 3 pass): cumulative flight-deck damage overlays (bomb
// craters with splintered plating, scorch and soot, wrecked burnt-out aircraft from tier 2, tier 3 craters glowing from
// hangar fires and the starboard deck edge awash as she lists) and the final wreck: broken-backed aft of the island,
// the bow section settling and listing, the stern section going under (submerged plating seen through the water),
// with the elevator pits and the centre lift burning open.

import { rotZ, type Mesh, type V3 } from '../../mesh.ts';
import { CASTER, type Frame, type RenderSpec } from '../../render.ts';
import { O, alphaAt, blank, hash, inPoly, rampAt, setPx } from '../bossC3/lib.ts';
import { PLANES, SOCKETS, Z, deckOutline, hullMesh } from './hull.ts';
import { liftWreckMesh } from './parts.ts';

/** Damage spots (screen px from the boss origin): [x, y, radius, tier]. Runtime fires use the same table. */
export const DAMAGE_SPOTS: readonly (readonly [number, number, number, 1 | 2 | 3])[] = [
  [-24, -98, 6, 1], [22, 72, 6, 1], [12, -38, 5, 1],
  [-32, 30, 9, 2], [22, -128, 7, 2], [-14, 110, 8, 2], [44, -10, 7, 2],
  [-26, -22, 9, 3], [20, 40, 9, 3], [-8, -78, 8, 3], [32, 118, 8, 3],
];
/** Parked aircraft burnt out at tier 2 (indices into PLANES). */
export const BURNT_PLANES: readonly number[] = [1, 2, 5, 7];
/** Starboard deck edge awash at tier 3 (screen y range). */
export const AWASH: readonly [number, number] = [-40, 118];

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
      const d = Math.hypot(x - cx, (y - cy) * 1.1) + (hash(x, y, t) - 0.5) * 3.2;
      const holeR = t === 1 ? r * 0.38 : r * 0.64;
      if (d < holeR) {
        // shell hole: black pit, splintered lit planks on the upper-left lip; tier 3 pits glow from fires below
        const lip = Math.hypot(x - cx + 1, (y - cy + 1) * 1.1) + (hash(x, y, t) - 0.5) * 3.2 > holeR - 1.3;
        if (lip && x <= cx + 1 && y <= cy + 1) setPx(work, x, y, 'carrier_deck', 4);
        else if (lip) setPx(work, x, y, 'dark_metal', 1);
        else if (tier >= 3 && hash(x, y, 9) < 0.34) setPx(work, x, y, 'core_amber', hash(x, y, 4) < 0.5 ? 2 : 3);
        else setPx(work, x, y, 'dark_metal', 0);
      } else if (d < r) {
        // scorched: deck plating burnt dark, steel blackened
        if (name === 'carrier_deck' || name === 'navy_grey' || name === 'livery_ivory' || name === 'marking_yellow') setPx(work, x, y, 'carrier_deck', Math.max(0, Math.min(tone, 4) - 3));
        else setPx(work, x, y, name, Math.max(0, tone - 2));
      } else if (d < R && hash(x, y, 7) < 0.5 && (x - cx) + (y - cy) > 0) {
        // soot streaks blown to the lower-right
        if (name === 'livery_ivory' || name === 'marking_yellow') setPx(work, x, y, 'carrier_deck', 2);
        else if (name === 'navy_grey') setPx(work, x, y, 'carrier_deck', 1);
        else setPx(work, x, y, name, Math.max(0, tone - (name === 'carrier_deck' ? 2 : 1)));
      }
    }
    // splintered plank ends thrown up beside tier 2/3 holes (lit top-left edge)
    if (t >= 2) for (let k = 0; k < r; k += 2) setPx(work, Math.round(cx - r + k), Math.round(cy - r * 0.8 - (k % 4 === 0 ? 1 : 0)), 'carrier_deck', 4);
  }
  if (tier >= 2) {
    // burnt-out aircraft: the navy airframes char black, a scorch fan blown to the lower-right
    for (const i of BURNT_PLANES) {
      const [px0, py0] = PLANES[i]!;
      const cx = ax + px0, cy = ay + py0 - 1;
      for (let y = Math.floor(cy - 12); y <= cy + 14; y++) for (let x = Math.floor(cx - 12); x <= cx + 14; x++) {
        const src = rampAt(hull, x, y);
        if (!src) continue;
        const d = Math.hypot(x - cx, y - cy);
        if (src[0] === 'navy_hull' && d < 11) setPx(work, x, y, 'dark_metal', src[1] >= 3 ? 2 : src[1] >= 2 ? 1 : 0);
        else if ((src[0] === 'carrier_deck' || src[0] === 'navy_grey') && d < 9 + (x - cx + y - cy) * 0.3 && hash(x, y, 77) < 0.6) setPx(work, x, y, 'carrier_deck', Math.max(0, src[1] - 2));
      }
    }
  }
  if (tier >= 3) {
    // listing to starboard: the outer deck edge floods (dark water with a broken foam line) along the after half
    const deck = deckOutline('A');
    for (let y = 0; y < hull.h; y++) {
      const sy = y - ay;
      if (sy < AWASH[0] || sy > AWASH[1]) continue;
      let edge = -1;
      for (let x = hull.w - 1; x >= ax; x--) if (inPoly(deck, x - ax + 0.5, sy + 0.5)) { edge = x; break; }
      if (edge < 0) continue;
      const depth = 2 + Math.round(2 * Math.sin(((sy - AWASH[0]) / (AWASH[1] - AWASH[0])) * Math.PI));
      for (let i = 0; i < depth; i++) {
        const x = edge - i;
        if (!alphaAt(hull, x, y)) continue;
        const src = rampAt(hull, x, y);
        if (!src || (src[0] !== 'carrier_deck' && src[0] !== 'navy_grey' && src[0] !== 'livery_ivory')) continue;
        const foam = i === depth - 1 && hash(x, Math.floor(y / 3), 21) < 0.7;
        setPx(work, x, y, foam ? 'livery_ivory' : 'livery_teal', foam ? 4 : 1);
      }
    }
  }
  const out = blank(hull.w, hull.h);
  for (let i = 0; i < hull.w * hull.h; i++) {
    const o = i * 4;
    if (!hull.rgba[o + 3]) continue;
    if (work.rgba[o] !== hull.rgba[o] || work.rgba[o + 1] !== hull.rgba[o + 1] || work.rgba[o + 2] !== hull.rgba[o + 2]) out.rgba.set(work.rgba.subarray(o, o + 4), o);
  }
  return out;
}

/** Screen y of the break (aft of the island, through the after elevators). */
export const BREAK_Y = 46;

/** The broken dreadnought: bow section afloat and listing, stern section going under. */
export function wreckMesh(): Mesh {
  const m: Mesh = [];
  const hull = hullMesh('A', { planes: false }).filter((t) => t.mat !== CASTER);
  // collapsed elevator pits on their sockets (the parts sprites are not drawn once the hulk shows)
  const pits: Mesh = [];
  SOCKETS.lifts.forEach(([sx, sy], i) => {
    for (const t of liftWreckMesh((i & 1) as 0 | 1)) pits.push({ ...t, p: t.p.map(([x, y, z]) => [x + sx, y + sy + (Z + 0.05) * O, z + Z + 0.05]) as [V3, V3, V3] });
  });
  // subdivide long triangles (the deck is one big polygon) so the break and the waterline cut cleanly
  const all: Mesh = [];
  const split = (t: Mesh[number], depth: number): void => {
    const [a, b, c] = t.p;
    const e = (p: V3, q: V3) => Math.hypot(p[0] - q[0], p[1] - q[1]);
    if (depth > 7 || Math.max(e(a, b), e(b, c), e(c, a)) < 5) { all.push(t); return; }
    const mid = (p: V3, q: V3): V3 => [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2, (p[2] + q[2]) / 2];
    const ab = mid(a, b), bc = mid(b, c), ca = mid(c, a);
    for (const p of [[a, ab, ca], [ab, b, bc], [ca, bc, c], [ab, bc, ca]] as [V3, V3, V3][]) split({ mat: t.mat, bias: t.bias, p }, depth + 1);
  };
  for (const t of [...hull, ...pits]) split(t.n ? { mat: t.mat, bias: t.bias, p: t.p } : t, 0);
  const screenY = (t: Mesh[number]) => (t.p[0][1] + t.p[1][1] + t.p[2][1]) / 3 - ((t.p[0][2] + t.p[1][2] + t.p[2][2]) / 3) * O;
  // jagged break line
  const cut = (x: number) => BREAK_Y + Math.sin(x * 0.27) * 4 + (x > 0 ? 4 : -3);
  const bow: Mesh = [], stern: Mesh = [];
  for (const t of all) {
    const cx = (t.p[0][0] + t.p[1][0] + t.p[2][0]) / 3;
    (screenY(t) < cut(cx) ? bow : stern).push(t);
  }
  // bow section: scorched, settling by the head-down break, swung to port
  const scorch = (t: Mesh[number]): Mesh[number] => {
    const mat = t.mat === 'glass' ? 'dark_metal' : t.mat;
    // the flight deck keeps its pale paint (char is painted on afterwards); steel is smoke-blackened one step
    return { ...t, mat, bias: (t.mat === 'core_amber' || t.mat === 'carrier_deck' ? 0 : -1) + Math.min(0, t.bias) };
  };
  /** Submerged plating: within 5 px of the surface it shows as dark teal through the water, deeper it is gone. */
  const drown = (t: Mesh[number], p: V3[]): Mesh[number] | null => {
    const top = Math.max(p[0]![2], p[1]![2], p[2]![2]);
    if (top < -5) return null;
    const under = top < 0.2;
    const s = scorch(t);
    return { mat: under ? 'livery_teal' : s.mat, bias: under ? (top < -2.5 ? -3 : -2) : s.bias, p: p.map(([x, sy, zz]) => { const z2 = Math.max(0, zz); return [x, sy + z2 * O, z2]; }) as [V3, V3, V3] };
  };
  // broken-backed: both sections dip toward the break (a V), the bow afloat and listing to port
  const bowSettled: Mesh = [];
  for (const t of bow) {
    const p = t.p.map(([x, y, z]) => {
      const sy = y - z * O;
      const dz = Math.max(0, (sy - (BREAK_Y - 100)) * 0.13) + Math.max(0, -x) * 0.03;
      return [x, sy, z - dz] as V3;
    });
    const d = drown(t, p);
    if (d) bowSettled.push(d);
  }
  for (const t of rotZ(bowSettled, -0.08, 0, BREAK_Y).map((t) => ({ ...t, p: t.p.map(([x, y, z]) => [x - 5, y - 8, z]) as [V3, V3, V3] }))) m.push(t);
  // stern section: going down by the bow end of the break; anything below the surface is drawn as dark submerged
  // plating (teal), the rest scorched; swung to starboard and dropped back
  const sunk: Mesh = [];
  for (const t of stern) {
    const p = t.p.map(([x, y, z]) => {
      const sy = y - z * O;
      // drowned at the break, the stern end lifting back out of the water, heeling to starboard
      const sink = 15 - Math.max(0, sy - BREAK_Y) * 0.115 + Math.max(0, x) * 0.05;
      return [x, sy, z - sink] as V3;
    });
    const d = drown(t, p);
    if (d) sunk.push(d);
  }
  for (const t of rotZ(sunk, 0.2, 0, BREAK_Y).map((t) => ({ ...t, p: t.p.map(([x, y, z]) => [x + 9, y + 12, z]) as [V3, V3, V3] }))) m.push(t);
  return m;
}
/** Centred on the boss origin (the hulk is drawn whole, see `hulkWhole` in the visual spec). */
export const WRECK_SPEC: RenderSpec = {
  w: 204, h: 340, ax: 102, ay: 190, coverage: 7, edgeStep: 0.8, oblique: O, shadowReach: 200, contrast: 'punchy', maxColours: 32,
  noCrease: ['core_amber', 'livery_teal'],
};

/** Post pass on the rendered wreck: foam where the stern meets the surface, glowing fire pits along the break. */
export function finishWreck(f: Frame, ax: number, ay: number): void {
  const w = f.w, h = f.h;
  const src = Uint8Array.from(f.rgba);
  const isTeal = (x: number, y: number) => {
    const r = rampAt({ ...f, rgba: src }, x, y);
    return r !== null && r[0] === 'livery_teal';
  };
  const solid = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && src[(y * w + x) * 4 + 3]! > 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (!solid(x, y)) continue;
    const teal = isTeal(x, y);
    // waterline: submerged pixel touching dry plating -> foam
    if (teal) {
      let dry = false;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) if (solid(x + dx, y + dy) && !isTeal(x + dx, y + dy)) dry = true;
      if (dry && hash(x, y, 31) < 0.8) setPx(f, x, y, 'livery_ivory', hash(x, y, 32) < 0.5 ? 4 : 3);
      // the drowned plating is one flat dark teal under the surface, broken only by sparse woven ripple dashes
      else setPx(f, x, y, 'livery_teal', ((Math.floor((x - Math.floor(y / 2)) / 6) * 7 + y) % 12 < 3 && hash(Math.floor(x / 6), Math.floor(y / 12), 33) < 0.5) ? 2 : 1);
      continue;
    }
  }
  // subtle deck plate seams across the broken flight deck so the wreck matches the live plated carrier
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const c = rampAt({ ...f, rgba: src }, x, y);
    if (!c || c[0] !== 'carrier_deck' || c[1] < 2) continue;
    const sy = y - ay, sx = x - ax;
    if (((sy + 144) % 24 + 24) % 24 === 0 || (((sx + 72 + ((Math.floor((sy + 144) / 24) & 1) * 14)) % 28 + 28) % 28 === 0 && c[1] >= 3)) {
      setPx(f, x, y, 'carrier_deck', Math.max(1, c[1] - 1));
    }
  }
  // char on the flight deck: scorched blotches and blackened craters (bomb hits), soot blown to the lower-right
  const spots = [[-30, -120, 9], [20, -96, 7], [-10, -60, 11], [34, -30, 8], [-36, -10, 10], [8, 12, 12], [-22, 30, 8], [30, 20, 7], [12, 100, 9], [-30, 112, 8], [36, 126, 7]];
  for (const [sx, sy, r] of spots) {
    const cx = ax + sx!, cy = ay + sy!;
    for (let y = Math.floor(cy - r! - 4); y <= cy + r! + 4; y++) for (let x = Math.floor(cx - r! - 4); x <= cx + r! + 4; x++) {
      const c = rampAt({ ...f, rgba: src }, x, y);
      if (!c || c[0] !== 'carrier_deck') continue;
      const d = Math.hypot(x - cx, y - cy) + (hash(x, y, 51) - 0.5) * 3;
      if (d < r! * 0.35) setPx(f, x, y, 'dark_metal', 0);
      else if (d < r!) setPx(f, x, y, 'carrier_deck', Math.max(0, c[1] - 2));
      else if (d < r! + 4 && (x - cx) + (y - cy) > 0 && hash(x, y, 52) < 0.5) setPx(f, x, y, 'carrier_deck', Math.max(0, c[1] - 1));
    }
  }
  // fires in the break
  for (let i = 0; i < 26; i++) {
    const x = Math.round(ax - 50 + hash(i, 1, 41) * 100), y = Math.round(ay + BREAK_Y - 14 + hash(i, 2, 41) * 12);
    if (!solid(x, y) || isTeal(x, y)) continue;
    setPx(f, x, y, 'core_amber', hash(i, 3, 41) < 0.5 ? 3 : 2);
    if (solid(x + 1, y)) setPx(f, x + 1, y, 'core_amber', 2);
  }
}
