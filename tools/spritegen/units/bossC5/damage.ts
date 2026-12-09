// `boss_c5_hover_tank` damage (v0.8 b5): cumulative hull damage overlays (shell holes, scorched armour; tier 3 tears
// the skirt open at the port bow and starboard quarter and the starboard skirt sags as the cushion bleeds out, so the
// hull lists) and the final wreck: dropped flat onto its deflated skirt, broken across the middle by a jagged crack,
// the bow section knocked askew, the bridge toppled, every armour plate scorched.

import { rotZ, type Mesh, type V3 } from '../../mesh.ts';
import type { Frame, RenderSpec } from '../../render.ts';
import { BRIDGE, SOCKETS, deckOutline, hullMesh } from './hull.ts';
import { O, alphaAt, blank, hash, inPoly, inflate, rampAt, setPx } from './lib.ts';
import { CORE_ROOF_Z, coreMesh, podWreckMesh } from './parts.ts';

/** Damage spots (screen px from the boss origin): [x, y, radius, tier]. Runtime fires use the same table. */
export const DAMAGE_SPOTS: readonly (readonly [number, number, number, 1 | 2 | 3])[] = [
  [-62, 32, 6, 1], [28, -54, 5, 1], [64, -14, 5, 1],
  [-30, 44, 7, 2], [62, 40, 7, 2], [-8, -58, 6, 2],
  [44, 52, 8, 3], [-70, -20, 6, 3], [14, -40, 7, 3], [-44, 58, 6, 3],
];
/** Skirt tears at tier 3: [angle centre (rad, screen), half-width (rad)]. */
export const SKIRT_TEARS: readonly (readonly [number, number])[] = [[2.3, 0.22], [-0.55, 0.2], [0.95, 0.12]];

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
      const holeR = t === 1 ? r * 0.42 : r * 0.66;
      if (d < holeR) {
        // shell hole: black pit, buckled lit plate on the upper-left lip; tier 3 pits glow from fires below
        const lip = Math.hypot(x - cx + 1, (y - cy + 1) * 1.1) + (hash(x, y, t) - 0.5) * 3.2 > holeR - 1.3;
        if (lip && x <= cx + 1 && y <= cy + 1) setPx(work, x, y, 'canvas_cream', 3);
        else if (lip) setPx(work, x, y, 'dark_metal', 1);
        else if (tier >= 3 && hash(x, y, 9) < 0.34) setPx(work, x, y, 'core_amber', hash(x, y, 4) < 0.5 ? 2 : 3);
        else setPx(work, x, y, 'dark_metal', 0);
      } else if (d < r) {
        setPx(work, x, y, name, Math.max(0, tone - 2)); // scorched
      } else if (d < R && hash(x, y, 7) < 0.5 && (x - cx) + (y - cy) > 0) {
        setPx(work, x, y, name, Math.max(0, tone - 1)); // soot streaks blown to the lower-right
      }
    }
  }
  if (tier >= 3) {
    const deck = deckOutline('A');
    const inner = inflate(deck, 4.5);
    for (let y = 0; y < hull.h; y++) for (let x = 0; x < hull.w; x++) {
      if (!alphaAt(hull, x, y)) continue;
      const X = x - ax + 0.5, Y = y - ay + 0.5;
      if (inPoly(inner, X, Y + 2)) continue; // only the skirt bag and fender
      const src = rampAt(hull, x, y);
      if (!src) continue;
      const a = Math.atan2(Y, X);
      let torn = false;
      for (const [c, w] of SKIRT_TEARS) {
        let da = Math.abs(a - c);
        if (da > Math.PI) da = Math.PI * 2 - da;
        if (da < w) torn = true;
      }
      if (torn) {
        // shredded bag: black gaps between hanging flaps, lit tear edges on the flaps
        const flap = (Math.floor((a * 60) / Math.PI) + Math.floor(hash(Math.floor(a * 40), 0, 5) * 3)) % 3;
        if (flap === 0) setPx(work, x, y, 'dark_metal', 0);
        else if (flap === 1 && hash(x, y, 12) < 0.55) setPx(work, x, y, 'dark_metal', 3);
        else setPx(work, x, y, 'dark_metal', 1);
      } else if (X > 30 && src[0] === 'dark_metal') {
        // the starboard cushion bleeds out: the bag sags and darkens (the hull lists to starboard)
        setPx(work, x, y, 'dark_metal', Math.max(0, src[1] - 1));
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

/** The crack (screen): from the port bow to the starboard quarter. */
export const crackY = (x: number): number => 6 - x * 0.32 + Math.sin(x * 0.37) * 3;

/** The dropped, broken hulk. */
export function wreckMesh(): Mesh {
  const base = hullMesh('A').filter((t) => {
    const zmax = Math.max(t.p[0][2], t.p[1][2], t.p[2][2]);
    // the toppled bridge cab and mast are gone (thrown off), as are the duct lips (fans smashed)
    const cx = (t.p[0][0] + t.p[1][0] + t.p[2][0]) / 3;
    return !(zmax > 21.5 && Math.abs(cx - BRIDGE[0]) < 20);
  });
  // the dead heavy turret (open hatch) and burnt-out pods ride along on their sockets
  const extra: Mesh = [];
  const put = (mesh: Mesh, sx: number, sy: number, z: number) => {
    for (const t of mesh) extra.push({ ...t, p: t.p.map(([x, y, zz]) => [x + sx, y + sy + z * O, zz + z]) as [V3, V3, V3] });
  };
  put(coreMesh('bay'), SOCKETS.core[0], SOCKETS.core[1], 14 - 0 * CORE_ROOF_Z);
  SOCKETS.pods.forEach(([sx, sy], i) => put(podWreckMesh(i as 0 | 1), sx, sy, 7));
  // subdivide so the crack cuts cleanly
  const all: Mesh = [];
  const split = (t: Mesh[number], depth: number): void => {
    const [a, b, c] = t.p;
    const e = (p: V3, q: V3) => Math.hypot(p[0] - q[0], p[1] - q[1]);
    if (depth > 7 || Math.max(e(a, b), e(b, c), e(c, a)) < 5) { all.push(t); return; }
    const mid = (p: V3, q: V3): V3 => [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2, (p[2] + q[2]) / 2];
    const ab = mid(a, b), bc = mid(b, c), ca = mid(c, a);
    for (const p of [[a, ab, ca], [ab, b, bc], [ca, bc, c], [ab, bc, ca]] as [V3, V3, V3][]) split({ mat: t.mat, bias: t.bias, p }, depth + 1);
  };
  for (const t of [...base, ...extra]) split(t.n ? { mat: t.mat, bias: t.bias, p: t.p } : t, 0);
  // drop: the skirt flattens under the hull, everything above it comes down by the skirt height
  const drop = (p: V3): V3 => {
    const sy = p[1] - p[2] * O;
    const z = p[2] <= 6.2 ? p[2] * 0.22 : p[2] - 4.8;
    return [p[0], sy, z];
  };
  const scorch = (t: Mesh[number]): Mesh[number] => {
    const k = t.mat === 'core_amber' ? 0 : t.mat === 'canvas_cream' || t.mat === 'steel' ? -2 : -1;
    return { ...t, bias: k + Math.min(0, t.bias) };
  };
  const aft: Mesh = [], bow: Mesh = [];
  for (const t of all) {
    const q = t.p.map(drop) as [V3, V3, V3];
    const cx = (q[0][0] + q[1][0] + q[2][0]) / 3, cy = (q[0][1] + q[1][1] + q[2][1]) / 3;
    (cy < crackY(cx) ? aft : bow).push(scorch({ ...t, p: q }));
  }
  const back = (m: Mesh, dz: number, tilt: number): Mesh => m.map((t) => ({
    ...t,
    p: t.p.map(([x, sy, z]) => { const zz = Math.max(0, z + dz + x * tilt); return [x, sy + zz * O, zz] as V3; }) as [V3, V3, V3],
  }));
  // aft section settles level; the bow section is knocked askew, nose-down and listing to port
  const bowT = rotZ(back(bow, -1.5, 0.04), 0.1, 0, 20).map((t) => ({ ...t, p: t.p.map(([x, y, z]) => [x + 5, y + 9, z]) as [V3, V3, V3] }));
  return [...back(aft, 0, 0), ...bowT];
}

/** Centred on the boss origin (the hulk is drawn whole, see `hulkWhole` in the visual spec). */
export const WRECK_SPEC: RenderSpec = {
  w: 196, h: 180, ax: 98, ay: 86, coverage: 7, edgeStep: 0.8, oblique: O, shadowReach: 160, contrast: 'punchy', maxColours: 32,
  noCrease: ['core_amber'],
};

/** Post pass on the rendered wreck: glowing embers on both lips of the crack, soot blotches over the deck. */
export function finishWreck(f: Frame, ax: number, ay: number): void {
  const src: Frame = { ...f, rgba: Uint8Array.from(f.rgba) };
  const solid = (x: number, y: number) => alphaAt(src, x, y);
  for (let x = -90; x <= 90; x++) {
    const X = ax + x, c = Math.round(crackY(x));
    for (let y = c - 3; y <= c + 18; y++) {
      const Y = ay + y;
      if (!solid(X, Y)) continue;
      const lip = !solid(X, Y + 1) || !solid(X, Y - 1);
      if (!lip) continue;
      const e = hash(X, Y, 3);
      setPx(f, X, Y, e < 0.45 ? 'core_amber' : 'dark_metal', e < 0.45 ? (e < 0.2 ? 3 : 2) : 0);
    }
  }
  // subtle steel plate seams & rubber skirt folds so the cracked wreck keeps the live hull's armored surface
  for (let y = 0; y < f.h; y++) for (let x = 0; x < f.w; x++) {
    const rp = rampAt(src, x, y);
    if (!rp) continue;
    const sx = x - ax, sy = y - ay;
    if (rp[0] === 'steel' && rp[1] >= 2) {
      if ((((sy + 72) % 16) + 16) % 16 === 0 || (((sx + 88 + ((Math.floor((sy + 72) / 16) & 1) * 11)) % 22) + 22) % 22 === 0) {
        setPx(f, x, y, 'steel', rp[1] - 1);
      }
    }
  }
  // soot blotches (dark, irregular) where fires swept the deck
  for (const [sx, sy, r] of [[-20, -40, 10], [36, -8, 9], [-56, 22, 8], [12, 40, 9], [58, -40, 7]] as const) {
    for (let y = -r; y <= r; y++) for (let x = -r; x <= r; x++) {
      const X = ax + sx + x, Y = ay + sy + y;
      if (Math.hypot(x, y * 1.2) + (hash(X, Y, 8) - 0.5) * 5 > r || !solid(X, Y)) continue;
      const rp = rampAt(src, X, Y);
      if (!rp || rp[0] === 'core_amber') continue;
      setPx(f, X, Y, rp[0], Math.max(0, rp[1] - 1));
    }
  }
}
