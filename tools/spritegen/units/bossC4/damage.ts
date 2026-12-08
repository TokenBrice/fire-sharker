// `boss_c4_rail_dome` damage (v0.8 b4): cumulative hull damage overlays (shell holes with lit torn lips, scorching,
// soot blown lower-right, and cracks running across the dome petals that glow from inside at tier 3) and the final
// wreck: a broken machine — the dome caved in and split, the chassis broken across behind the gun deck with its front
// section slewed and dropped off the south trestle (the left front bogie derailed), the stack toppled, everything
// scorched, fires burning in the break.

import { rotZ, type Mesh, type V3 } from '../../mesh.ts';
import { CASTER, type Frame, type RenderSpec } from '../../render.ts';
import { DOME, SOCKETS, hullMesh } from './hull.ts';
import { O, alphaAt, blank, hash, rampAt, setPx, shift } from './lib.ts';
import { bankMesh, bogieMesh, crownMesh, gunCarWreckMesh, pitMesh } from './parts.ts';
import { BARBETTE_Z, BOGIES } from './hull.ts';

/** Damage spots (screen px from the boss origin): [x, y, radius, tier]. Runtime fires use the same table. */
export const DAMAGE_SPOTS: readonly (readonly [number, number, number, 1 | 2 | 3])[] = [
  [-40, 14, 6, 1], [-18, -52, 6, 1], [17, 16, 6, 1],
  [-17, 14, 8, 2], [38, 50, 7, 2], [6, -46, 7, 2], [72, -30, 6, 2],
  [24, -2, 9, 3], [-32, 42, 7, 3], [-40, -44, 7, 3], [42, 22, 7, 3], [-3, 24, 7, 3],
];

/** Is screen point (x, y) on the dome (plan disc of the dome base, lifted)? */
const onDome = (sx: number, sy: number) => Math.hypot(sx - DOME.cx, sy - (DOME.cy - DOME.z0 * O - 6)) < DOME.R + 2;

/** Overlay holding only the pixels that tier `tier` damage changes on `hull` (cumulative over lower tiers). */
export function paintDamage(hull: Frame, tier: 1 | 2 | 3, ax: number, ay: number): Frame {
  const work: Frame = { ...hull, rgba: Uint8Array.from(hull.rgba) };
  for (const [i, [sx, sy, r, t]] of DAMAGE_SPOTS.entries()) {
    if (t > tier) continue;
    const cx = ax + sx, cy = ay + sy;
    const R = r + 3;
    const dome = onDome(sx, sy);
    for (let y = Math.floor(cy - R); y <= cy + R; y++) for (let x = Math.floor(cx - R); x <= cx + R; x++) {
      const src = rampAt(hull, x, y);
      if (!src) continue;
      const [name, tone] = src;
      const d = Math.hypot(x - cx, (y - cy) * 1.1) + (hash(x, y, t) - 0.5) * 3.2;
      const holeR = t === 1 ? r * 0.36 : r * 0.62;
      if (d < holeR) {
        const lip = Math.hypot(x - cx + 1, (y - cy + 1) * 1.1) + (hash(x, y, t) - 0.5) * 3.2 > holeR - 1.3;
        if (lip && x <= cx + 1 && y <= cy + 1) setPx(work, x, y, name, 4);
        else if (lip) setPx(work, x, y, 'dark_metal', 1);
        else if (tier >= 3 && hash(x, y, 9) < 0.36) setPx(work, x, y, 'core_amber', hash(x, y, 4) < 0.5 ? 2 : 3);
        else setPx(work, x, y, 'dark_metal', 0);
      } else if (d < r) {
        setPx(work, x, y, name, Math.max(0, tone - 2));
      } else if (d < R && hash(x, y, 7) < 0.5 && (x - cx) + (y - cy) > 0) {
        setPx(work, x, y, name, Math.max(0, tone - 1));
      }
    }
    // cracks across the dome petals: 3-4 jagged runs out of the hole, glowing from inside at tier 3
    if (dome && t >= 2) {
      const n = t === 3 ? 4 : 3;
      for (let k = 0; k < n; k++) {
        let a = hash(i, k, 61) * Math.PI * 2, x = cx, y = cy;
        const len = r * (1.3 + hash(i, k, 62));
        for (let s = 0; s < len; s++) {
          a += (hash(i * 7 + k, s, 63) - 0.5) * 0.9;
          x += Math.cos(a); y += Math.sin(a);
          const px = Math.round(x), py = Math.round(y);
          const here = rampAt(hull, px, py);
          if (!here || here[0] !== 'crane_plate') continue;
          const glow = tier >= 3 && s < len * 0.6 && hash(px, py, 64) < 0.6;
          setPx(work, px, py, glow ? 'core_amber' : 'dark_metal', glow ? 2 : 0);
          // lit lower lip of the crack (a raised broken edge)
          const lip = rampAt(hull, px + 1, py + 1);
          if (lip && lip[0] === 'crane_plate' && hash(px, py, 65) < 0.5) setPx(work, px + 1, py + 1, 'crane_plate', 4);
        }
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

/** Screen y of the chassis break (behind the gun deck). */
export const BREAK_Y = 30;

export function wreckMesh(): Mesh {
  const parts: Mesh = [];
  parts.push(...crownMesh(3).filter((_, i) => i % 7 !== 3).map((t) => ({ ...t })).flatMap((t) => shift([t], SOCKETS.core[0], SOCKETS.core[1])));
  for (const s of [-1, 1] as const) {
    const [sx, sy] = SOCKETS.banks[s < 0 ? 0 : 1];
    parts.push(...shift(bankMesh(s, true), sx, sy));
  }
  SOCKETS.cannons.forEach(([sx, sy], i) => parts.push(...shift(pitMesh((i & 1) as 0 | 1), sx, sy + BARBETTE_Z * O, BARBETTE_Z)));
  // stack: drop it from the hull and lay it across the engine house, broken off at the base
  const isStack = (t: Mesh[number]) => t.p.every(([x, y, z]) => Math.hypot(x + 24, y - z * O + 50) < 8.5 && z > 25.5);
  const hull = hullMesh('A').filter((t) => t.mat !== CASTER && !isStack(t));
  const stack: Mesh = [];
  for (const t of hullMesh('A').filter(isStack)) {
    stack.push({ ...t, p: t.p.map(([x, y, z]) => {
      // pivot the stack about its foot (z 26) to lie toward the west, resting on the roof
      const sy = y - z * O;
      const h = z - 26;
      return [x - h * 0.95, sy + h * 0.3 + (23 + (x + 24) * 0.0) * O, 23 + (x + 24 > 0 ? 3 : 0) + (z - 26) * 0.12] as V3;
    }) as [V3, V3, V3] });
  }
  // subdivide so the break and the cave-in deform cleanly
  const all: Mesh = [];
  const split = (t: Mesh[number], depth: number): void => {
    const [a, b, c] = t.p;
    const e = (p: V3, q: V3) => Math.hypot(p[0] - q[0], p[1] - q[1]);
    if (depth > 7 || Math.max(e(a, b), e(b, c), e(c, a)) < 5) { all.push(t); return; }
    const mid = (p: V3, q: V3): V3 => [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2, (p[2] + q[2]) / 2];
    const ab = mid(a, b), bc = mid(b, c), ca = mid(c, a);
    for (const p of [[a, ab, ca], [ab, b, bc], [ca, bc, c], [ab, bc, ca]] as [V3, V3, V3][]) split({ mat: t.mat, bias: t.bias, p }, depth + 1);
  };
  for (const t of [...hull, ...parts]) split({ mat: t.mat, bias: t.bias, p: t.p }, 0);
  const cut = (x: number) => BREAK_Y + Math.sin(x * 0.4) * 2.5 + (x > 0 ? 2 : -1);
  const out: Mesh = [];
  for (const t of all) {
    const sy = (t.p[0][1] + t.p[1][1] + t.p[2][1]) / 3 - ((t.p[0][2] + t.p[1][2] + t.p[2][2]) / 3) * O;
    const cx = (t.p[0][0] + t.p[1][0] + t.p[2][0]) / 3;
    const front = sy > cut(cx);
    const amber = t.mat === 'core_amber';
    const p = t.p.map(([x, y, z]) => {
      let s = y - z * O, zz = z;
      // dome caved in, sagging east, its crown split
      const rd = Math.hypot(x - DOME.cx, y - DOME.cy);
      if (!front && rd < DOME.R + 1 && z > DOME.z0 + 2) {
        zz = DOME.z0 + (z - DOME.z0) * 0.7 - Math.max(0, x - 2) * 0.28;
        if (rd < 12) zz -= 4;
      }
      if (front) {
        // front section: dropped and slewed off the south trestle, left corner lowest (derailed)
        zz = Math.max(0, zz - 3 - Math.max(0, s - BREAK_Y) * 0.06 - Math.max(0, -x) * 0.05);
        const [rx, ry] = rot(x, s, -0.07, 0, BREAK_Y);
        return [rx - 3, ry + 5 + Math.max(0, zz) * O, Math.max(0, zz)] as V3;
      }
      return [x, s + Math.max(0, zz) * O, Math.max(0, zz)] as V3;
    }) as [V3, V3, V3];
    out.push({ mat: t.mat === 'glass' ? 'dark_metal' : t.mat, bias: amber ? 0 : Math.min(0, t.bias) - 1, p });
  }
  out.push(...stack.map((t) => ({ ...t, bias: -1 })));
  // bogies: three still on the rails, the left front one derailed and slewed
  BOGIES.forEach(([bx, by], i) => {
    const b = bogieMesh(i * 3).map((t) => ({ ...t, bias: Math.min(0, t.bias) - 1 }));
    out.push(...(i === 1 ? shift(rotZ(b, 0.55), bx - 4, by + 9, -2) : shift(b, bx, by)));
  });
  // the derailed gun car lying in its cradle
  out.push(...shift(gunCarWreckMesh(), SOCKETS.gunCar[0], SOCKETS.gunCar[1] + 6 + 7.5 * O, 7.5));
  return out;
}
const rot = (x: number, y: number, a: number, ox: number, oy: number): [number, number] => {
  const c = Math.cos(a), s = Math.sin(a);
  return [ox + (x - ox) * c - (y - oy) * s, oy + (x - ox) * s + (y - oy) * c];
};

/** Centred on the boss origin (the hulk is drawn whole, see `hulkWhole` in the visual spec). */
export const WRECK_SPEC: RenderSpec = {
  w: 184, h: 180, ax: 84, ay: 90, coverage: 7, edgeStep: 0.8, oblique: O, shadowReach: 200, contrast: 'punchy', maxColours: 32,
  noCrease: ['core_amber', 'marking_yellow'],
};

/** Post pass on the rendered wreck: fire pits glowing along the chassis break and inside the split dome. */
export function finishWreck(f: Frame, ax: number, ay: number): void {
  const solid = (x: number, y: number) => alphaAt(f, x, y);
  for (let i = 0; i < 34; i++) {
    const x = Math.round(ax - 46 + hash(i, 1, 41) * 92), y = Math.round(ay + BREAK_Y - 2 + hash(i, 2, 41) * 6);
    if (!solid(x, y)) continue;
    setPx(f, x, y, 'core_amber', hash(i, 3, 41) < 0.5 ? 3 : 2);
    if (solid(x + 1, y)) setPx(f, x + 1, y, 'core_amber', 2);
  }
  for (let i = 0; i < 16; i++) {
    const a = hash(i, 4, 42) * Math.PI * 2, r = 3 + hash(i, 5, 42) * 8;
    const x = Math.round(ax + Math.cos(a) * r + 2), y = Math.round(ay - 4 + Math.sin(a) * r * 0.8);
    if (!solid(x, y)) continue;
    setPx(f, x, y, 'core_amber', hash(i, 6, 42) < 0.4 ? 3 : 1);
  }
}
