// `boss_s1_colossus` damage (v0.8 k1): cumulative hull damage overlays (shell holes with buckled lit lips, scorched
// plate, soot streaks blown lower-right; tier 3 adds glowing pits, a torn-off port casemate plate and a cracked engine
// block) and the final wreck: a broken machine. The hull is split by a jagged crack from the port bow to the starboard
// quarter, the bow section knocked askew and nose-down, the port-front track unit thrown off its arm and the starboard
// rear belt snapped and unrolled, the turrets blown off their barbettes (one lies upside-down across the stern deck),
// the bridge toppled, the citadel burst open, every plate scorched.

import { rotZ, type Mesh, type V3 } from '../../mesh.ts';
import type { Frame, RenderSpec } from '../../render.ts';
import { SOCKETS, TRACKS, Z, hullMesh, trackMesh } from './hull.ts';
import { O, alphaAt, blank, hash, rampAt, setPx } from './lib.ts';
import { looseTurretMesh, turretWreckMesh } from './parts.ts';

/** Damage spots (screen px from the boss origin): [x, y, radius, tier]. Runtime fires use the same table. */
export const DAMAGE_SPOTS: readonly (readonly [number, number, number, 1 | 2 | 3])[] = [
  [-52, 34, 6, 1], [50, -24, 5, 1], [-26, -52, 5, 1],
  [38, 44, 7, 2], [-62, -30, 6, 2], [8, -58, 6, 2], [-30, 56, 6, 2],
  [56, 18, 8, 3], [-44, 2, 7, 3], [30, -44, 7, 3], [-6, 70, 6, 3], [-66, 46, 6, 3],
];

/** Overlay holding only the pixels that tier `tier` damage changes on `hull` (cumulative over lower tiers). */
export function paintDamage(hull: Frame, tier: 1 | 2 | 3, ax: number, ay: number): Frame {
  const work: Frame = { ...hull, rgba: Uint8Array.from(hull.rgba) };
  for (const [sx, sy, r, t] of DAMAGE_SPOTS) {
    if (t > tier) continue;
    const cx = ax + sx, cy = ay + sy;
    const R = r + 4;
    for (let y = Math.floor(cy - R); y <= cy + R; y++) for (let x = Math.floor(cx - R); x <= cx + R; x++) {
      const src = rampAt(hull, x, y);
      if (!src) continue;
      const [name, tone] = src;
      const d = Math.hypot(x - cx, (y - cy) * 1.1) + (hash(x, y, t) - 0.5) * 3.2;
      const holeR = t === 1 ? r * 0.42 : r * 0.66;
      if (d < holeR) {
        // shell hole: black pit, buckled lit plate on the upper-left lip; tier 3 pits glow from fires below
        const lip = Math.hypot(x - cx + 1, (y - cy + 1) * 1.1) + (hash(x, y, t) - 0.5) * 3.2 > holeR - 1.3;
        if (lip && x <= cx + 1 && y <= cy + 1) setPx(work, x, y, 'crane_plate', 4);
        else if (lip) setPx(work, x, y, 'dark_metal', 1);
        else if (tier >= 3 && hash(x, y, 9) < 0.34) setPx(work, x, y, 'core_amber', hash(x, y, 4) < 0.5 ? 2 : 3);
        else setPx(work, x, y, 'dark_metal', 0);
      } else if (d < r) {
        setPx(work, x, y, name === 'crane_oxide' ? 'crane_oxide' : 'crane_gunmetal', Math.max(0, tone - 2)); // scorched
      } else if (d < R && hash(x, y, 7) < 0.5 && (x - cx) + (y - cy) > 0) {
        setPx(work, x, y, name, Math.max(0, tone - 1)); // soot streaks blown to the lower-right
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
export const crackY = (x: number): number => 14 - x * 0.36 + Math.sin(x * 0.37) * 3;

const shift = (m: Mesh, dx: number, dy: number, dz = 0): Mesh =>
  m.map((t) => ({ ...t, p: t.p.map(([x, y, z]) => [x + dx, y + dy + dz * O, z + dz]) as [V3, V3, V3] }));

/** The broken hulk (tracks included: the hulk pass draws it alone). */
export function wreckMesh(): Mesh {
  const base = hullMesh('A').filter((t) => {
    const zmax = Math.max(t.p[0][2], t.p[1][2], t.p[2][2]);
    const cx = (t.p[0][0] + t.p[1][0] + t.p[2][0]) / 3;
    const cy = (t.p[0][1] + t.p[1][1] + t.p[2][1]) / 3 - zmax * O;
    // the bridge cab and mast are thrown off, the stacks are gone, the core housing roof is blown in
    if (zmax > Z.bridge + 0.5 && cx > 36) return false;
    if (zmax > Z.engine + 0.5 && cy < -56) return false;
    if (zmax > Z.citadel + 3 && Math.abs(cx) < 16 && Math.abs(cy) < 16) return false;
    return true;
  });
  const extra: Mesh = [];
  // burnt-out barbettes on every socket, a turret lying upside-down across the stern deck
  const sockets = SOCKETS.turrets;
  for (const [i, k] of (['fl', 'fr', 'rl', 'rr'] as const).entries()) {
    const [x, y] = sockets[k];
    extra.push(...shift(turretWreckMesh((i & 1) as 0 | 1), x, y, k[0] === 'f' ? Z.barbF : Z.barbR));
  }
  extra.push(...shift(looseTurretMesh(), -30, -50, Z.super + 1));
  // tracks: the port-front unit thrown off its arm and slewed, the starboard-rear belt snapped (shortened, dropped)
  TRACKS.forEach(([x, y], i) => {
    let tm = shift(trackMesh(0), x, y);
    if (i === 0) tm = rotZ(shift(trackMesh(1), x - 10, y + 8), 0.32, x - 10, y + 8);
    if (i === 3) tm = shift(trackMesh(2), x + 3, y + 6).filter((t) => (t.p[0][1] + t.p[1][1] + t.p[2][1]) / 3 < y + 18);
    extra.push(...tm);
  });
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
  const scorch = (t: Mesh[number]): Mesh[number] => {
    const k = t.mat === 'core_amber' ? 0 : t.mat === 'crane_plate' || t.mat === 'marking_yellow' ? -1 : t.mat === 'crane_oxide' ? 0 : -1;
    return { ...t, bias: k + Math.min(0, t.bias) };
  };
  const aft: Mesh = [], bow: Mesh = [];
  for (const t of all) {
    const cx = (t.p[0][0] + t.p[1][0] + t.p[2][0]) / 3;
    const cy = (t.p[0][1] + t.p[1][1] + t.p[2][1]) / 3 - ((t.p[0][2] + t.p[1][2] + t.p[2][2]) / 3) * O;
    (cy < crackY(cx) ? aft : bow).push(scorch(t));
  }
  // the bow section is knocked askew: slewed to port, nose-down, pushed forward
  const nose = (m: Mesh): Mesh => m.map((t) => ({
    ...t,
    p: t.p.map(([x, y, z]) => { const sy = y - z * O; const zz = Math.max(0, z - 2 - Math.max(0, sy - 20) * 0.06); return [x, sy + zz * O, zz] as V3; }) as [V3, V3, V3],
  }));
  const bowT = shift(rotZ(nose(bow), -0.07, 0, 30), 3, 7);
  return [...aft, ...bowT];
}

/** Centred on the boss origin (the hulk is drawn whole, see `hulkWhole` in the visual spec). */
export const WRECK_SPEC: RenderSpec = {
  w: 232, h: 212, ax: 116, ay: 104, castShadow: true, coverage: 7, edgeStep: 1.2, oblique: O, shadowReach: 160,
  contrast: 'punchy', maxColours: 30, noCrease: ['core_amber'],
};

/** Post pass on the rendered wreck: glowing embers on both lips of the crack, soot blotches over the decks. */
export function finishWreck(f: Frame, ax: number, ay: number): void {
  const src: Frame = { ...f, rgba: Uint8Array.from(f.rgba) };
  const solid = (x: number, y: number) => alphaAt(src, x, y);
  for (let x = -100; x <= 100; x++) {
    const X = ax + x, c = Math.round(crackY(x));
    for (let y = c - 4; y <= c + 16; y++) {
      const Y = ay + y;
      if (!solid(X, Y)) continue;
      const lip = !solid(X, Y + 1) || !solid(X, Y - 1);
      if (!lip) continue;
      const e = hash(X, Y, 3);
      setPx(f, X, Y, e < 0.45 ? 'core_amber' : 'dark_metal', e < 0.45 ? (e < 0.2 ? 3 : 2) : 0);
    }
  }
  for (const [sx, sy, r] of [[-30, -40, 11], [40, -4, 10], [-50, 24, 9], [10, 44, 9], [36, -60, 8], [0, 0, 12]] as const) {
    for (let y = -r; y <= r; y++) for (let x = -r; x <= r; x++) {
      const X = ax + sx + x, Y = ay + sy + y;
      if (Math.hypot(x, y * 1.2) + (hash(X, Y, 8) - 0.5) * 5 > r || !solid(X, Y)) continue;
      const rp = rampAt(src, X, Y);
      if (!rp || rp[0] === 'core_amber') continue;
      setPx(f, X, Y, rp[0], Math.max(0, rp[1] - 1));
    }
  }
}
