// `boss_c3_battleship` damage (v0.8 b3): cumulative hull damage overlays (holed, scorched planking; tier 3 pits burn and
// the starboard deck edge is awash as she lists) and the final wreck: the hull broken in two at the boiler rooms, the
// bow section afloat and listing, the stern section going under (submerged plating seen through the water).

import { rotZ, type Mesh, type V3 } from '../../mesh.ts';
import { CASTER, type Frame, type RenderSpec } from '../../render.ts';
import { BARBETTE_Z, DECK_Z, SOCKETS, deckOutline, hullMesh } from './hull.ts';
import { O, alphaAt, blank, hash, inPoly, rampAt, setPx } from './lib.ts';
import { turretWreckMesh } from './parts.ts';

/** Damage spots (screen px from the boss origin): [x, y, radius, tier]. Runtime fires use the same table. */
export const DAMAGE_SPOTS: readonly (readonly [number, number, number, 1 | 2 | 3])[] = [
  [-36, -34, 7, 1], [30, 84, 6, 1], [42, 6, 6, 1],
  [-40, 22, 9, 2], [20, -88, 7, 2], [-24, 96, 8, 2],
  [36, -22, 9, 3], [-26, 74, 7, 3], [-44, -10, 8, 3], [12, 108, 8, 3],
];
/** Starboard deck edge awash at tier 3 (screen y range). */
export const AWASH: readonly [number, number] = [-34, 96];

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
        if (lip && x <= cx + 1 && y <= cy + 1) setPx(work, x, y, 'naval_deck', 4);
        else if (lip) setPx(work, x, y, 'dark_metal', 1);
        else if (tier >= 3 && hash(x, y, 9) < 0.34) setPx(work, x, y, 'core_amber', hash(x, y, 4) < 0.5 ? 2 : 3);
        else setPx(work, x, y, 'dark_metal', 0);
      } else if (d < r) {
        // scorched: deck planking burnt dark brown, steel blackened
        if (name === 'naval_deck') setPx(work, x, y, 'naval_deck', Math.max(0, Math.min(tone, 4) - 3));
        else setPx(work, x, y, name, Math.max(0, tone - 2));
      } else if (d < R && hash(x, y, 7) < 0.5 && (x - cx) + (y - cy) > 0) {
        // soot streaks blown to the lower-right
        setPx(work, x, y, name, Math.max(0, tone - (name === 'naval_deck' ? 2 : 1)));
      }
    }
    // splintered plank ends thrown up beside tier 2/3 holes (lit top-left edge)
    if (t >= 2) for (let k = 0; k < r; k += 2) setPx(work, Math.round(cx - r + k), Math.round(cy - r * 0.8 - (k % 4 === 0 ? 1 : 0)), 'naval_deck', 4);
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
        if (!src || src[0] !== 'naval_deck') continue;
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

/** Screen y of the break (through the boiler rooms, just aft of the bridge). */
export const BREAK_Y = 6;

/** The broken dreadnought: bow section afloat and listing, stern section going under. */
export function wreckMesh(): Mesh {
  const m: Mesh = [];
  const hull = hullMesh('A').filter((t) => t.mat !== CASTER);
  // turret pits on their sockets (the parts sprites are not drawn once the hulk shows)
  const pits: Mesh = [];
  SOCKETS.turrets.forEach(([sx, sy], i) => {
    for (const t of turretWreckMesh((i & 1) as 0 | 1)) pits.push({ ...t, p: t.p.map(([x, y, z]) => [x + sx, y + sy + BARBETTE_Z * O, z + BARBETTE_Z]) as [V3, V3, V3] });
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
  const cut = (x: number) => BREAK_Y + Math.sin(x * 0.31) * 3 + (x > 0 ? 3 : -2);
  const bow: Mesh = [], stern: Mesh = [];
  for (const t of all) {
    const cx = (t.p[0][0] + t.p[1][0] + t.p[2][0]) / 3;
    (screenY(t) < cut(cx) ? bow : stern).push(t);
  }
  // bow section: scorched, settling by the head-down break, swung to port
  const scorch = (t: Mesh[number]): Mesh[number] => {
    const mat = t.mat === 'glass' ? 'dark_metal' : t.mat;
    return { ...t, mat, bias: (t.mat === 'core_amber' ? 0 : -1) + Math.min(0, t.bias) };
  };
  const bowSettled = bow.map((t) => {
    const s = scorch(t);
    return { ...s, p: s.p.map(([x, y, z]) => {
      const sy = y - z * O;
      const dz = Math.max(0, (sy - (BREAK_Y - 40)) * 0.12); // the broken end sags toward the water
      const zz = Math.max(0, z - dz);
      return [x, sy + zz * O, zz] as V3;
    }) as [V3, V3, V3] };
  });
  m.push(...rotZ(bowSettled, -0.12, 0, BREAK_Y).map((t) => ({ ...t, p: t.p.map(([x, y, z]) => [x - 6, y - 9, z]) as [V3, V3, V3] })));
  // stern section: going down by the bow end of the break; anything below the surface is drawn as dark submerged
  // plating (teal), the rest scorched; swung to starboard and dropped back
  const sunk: Mesh = [];
  for (const t of stern) {
    const p = t.p.map(([x, y, z]) => {
      const sy = y - z * O;
      const sink = 6 + Math.max(0, sy - BREAK_Y) * 0.075; // going down by the stern
      const zz = z - sink;
      return [x, sy, zz] as V3;
    });
    const top = Math.max(p[0]![2], p[1]![2], p[2]![2]);
    const under = top < 0.2;
    const mat = under ? 'livery_teal' : t.mat === 'glass' ? 'dark_metal' : t.mat;
    const bias = under ? (top < -4 ? -3 : -2) : (t.mat === 'core_amber' ? 0 : -1) + Math.min(0, t.bias);
    sunk.push({ mat, bias, p: p.map(([x, sy, zz]) => { const z2 = Math.max(0, zz); return [x, sy + z2 * O, z2]; }) as [V3, V3, V3] });
  }
  m.push(...rotZ(sunk, 0.16, 0, BREAK_Y).map((t) => ({ ...t, p: t.p.map(([x, y, z]) => [x + 8, y + 11, z]) as [V3, V3, V3] })));
  void DECK_Z;
  return m;
}
/** Centred on the boss origin (the hulk is drawn whole, see `hulkWhole` in the visual spec). */
export const WRECK_SPEC: RenderSpec = {
  w: 180, h: 280, ax: 90, ay: 144, coverage: 7, edgeStep: 0.8, oblique: O, shadowReach: 200, contrast: 'punchy', maxColours: 32,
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
      continue;
    }
  }
  // fires in the break
  for (let i = 0; i < 26; i++) {
    const x = Math.round(ax - 40 + hash(i, 1, 41) * 80), y = Math.round(ay + BREAK_Y - 6 + hash(i, 2, 41) * 10);
    if (!solid(x, y) || isTeal(x, y)) continue;
    setPx(f, x, y, 'core_amber', hash(i, 3, 41) < 0.5 ? 3 : 2);
    if (solid(x + 1, y)) setPx(f, x + 1, y, 'core_amber', 2);
  }
}
