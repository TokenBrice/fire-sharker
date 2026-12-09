// `boss_s2_dreadnought` damage (v0.8 k2): cumulative hull damage overlays (shell holes punched through the armour deck,
// scorched plating and soot; tier 3 pits burn and the fortress floods: the stern quarterdeck and the port pontoon go
// awash) and the final wreck: the raft broken across behind the citadel, the bow half afloat and listing, the stern
// half and the torn-off port pontoon going under (submerged plating seen through the water).

import { rotZ, type Mesh, type V3 } from '../../mesh.ts';
import { CASTER, type Frame, type RenderSpec } from '../../render.ts';
import { BARBETTE_Z, PONTOON, SOCKETS, deckOutline, hullMesh, pontoonOutline } from './hull.ts';
import { O, alphaAt, blank, hash, inPoly, rampAt, setPx } from './lib.ts';
import { turretWreckMesh } from './parts.ts';

/** Damage spots (screen px from the boss origin): [x, y, radius, tier]. Runtime fires and smoke use the same table. */
export const DAMAGE_SPOTS: readonly (readonly [number, number, number, 1 | 2 | 3])[] = [
  [-50, -30, 6, 1], [44, 36, 6, 1], [10, -44, 5, 1], [-76, 6, 4, 1],
  [-52, 30, 8, 2], [48, -36, 7, 2], [-8, 38, 6, 2], [76, -28, 4, 2],
  [24, -40, 8, 3], [-24, 44, 7, 3], [52, 6, 8, 3], [-44, -42, 6, 3],
];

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
      const holeR = t === 1 ? r * 0.4 : r * 0.66;
      if (d < holeR) {
        // shell hole: black pit, torn plate lip lit on the upper-left; tier-3 pits glow from fires below
        const lip = Math.hypot(x - cx + 1, (y - cy + 1) * 1.1) + (hash(x, y, t) - 0.5) * 3.2 > holeR - 1.3;
        if (lip && x <= cx + 1 && y <= cy + 1) setPx(work, x, y, 'heavy_slate', 4);
        else if (lip) setPx(work, x, y, 'dark_metal', 1);
        else if (tier >= 3 && hash(x, y, 9) < 0.36) setPx(work, x, y, 'core_amber', hash(x, y, 4) < 0.5 ? 2 : 3);
        else setPx(work, x, y, 'dark_metal', 0);
      } else if (d < r) {
        setPx(work, x, y, name === 'ship_upper_pale' ? 'navy_hull' : name, Math.max(0, tone - 2)); // scorched
      } else if (d < R && hash(x, y, 7) < 0.5 && (x - cx) + (y - cy) > 0) {
        setPx(work, x, y, name, Math.max(0, tone - 1)); // soot streaks blown to the lower-right
      }
    }
    // torn plate edges thrown up beside tier 2/3 holes (lit top-left)
    if (t >= 2) for (let k = 0; k < r; k += 2) setPx(work, Math.round(cx - r + k), Math.round(cy - r * 0.8 - (k % 4 === 0 ? 1 : 0)), 'heavy_slate', 4);
  }
  if (tier >= 3) flood(hull, work, ax, ay);
  const out = blank(hull.w, hull.h);
  for (let i = 0; i < hull.w * hull.h; i++) {
    const o = i * 4;
    if (!hull.rgba[o + 3]) continue;
    if (work.rgba[o] !== hull.rgba[o] || work.rgba[o + 1] !== hull.rgba[o + 1] || work.rgba[o + 2] !== hull.rgba[o + 2]) out.rgba.set(work.rgba.subarray(o, o + 4), o);
  }
  return out;
}

/** Tier 3 flooding: sea water over the stern quarterdeck edge (deepest to port) and along the port pontoon deck. */
function flood(hull: Frame, work: Frame, ax: number, ay: number): void {
  const deck = deckOutline('A');
  const pont = pontoonOutline().map(([x, y]) => [-x, y] as [number, number]).reverse();
  for (let y = 0; y < hull.h; y++) for (let x = 0; x < hull.w; x++) {
    if (!alphaAt(hull, x, y)) continue;
    const sx = x - ax + 0.5, sy = y - ay + 0.5;
    const src = rampAt(hull, x, y);
    if (!src) continue;
    let wet = false;
    let edge = false;
    if (inPoly(deck, sx, sy)) {
      // the stern settles by the port quarter: water line rises diagonally across the after deck
      const line = 40 + (sx + 60) * 0.11 + Math.sin(sx * 0.4) * 1.2;
      wet = sy > line && src[0] === 'heavy_slate';
      edge = wet && sy < line + 1.2;
    } else if (inPoly(pont, sx, sy) && sy > PONTOON.bow + 30) {
      wet = src[0] === 'ship_upper_pale' || src[0] === 'ship_boot_red';
      edge = wet && !inPoly(pont, sx, sy - 2);
    }
    if (!wet) continue;
    // shallow water over plating: dark steel-blue with short horizontal ripple dashes and a foam line at the edge
    const ripple = ((x + (y % 2) * 3 + Math.floor(hash(y, 0, 23) * 7)) % 7) < 3 && (y % 2 === 0);
    setPx(work, x, y, edge ? 'ship_upper_pale' : ripple ? 'ship_foam' : 'navy_hull', edge ? 4 : ripple ? 1 : 1);
  }
}

/** Screen y of the break (just aft of the citadel, through the reactor rooms). */
export const BREAK_Y = 10;

/** The broken fortress: bow half afloat and listing, stern half and the port pontoon going under. */
export function wreckMesh(): Mesh {
  const m: Mesh = [];
  const hull = hullMesh('A').filter((t) => t.mat !== CASTER);
  const pits: Mesh = [];
  SOCKETS.turrets.forEach(([sx, sy], i) => {
    for (const t of turretWreckMesh((i & 1) as 0 | 1)) pits.push({ ...t, p: t.p.map(([x, y, z]) => [x + sx, y + sy + BARBETTE_Z * O, z + BARBETTE_Z]) as [V3, V3, V3] });
  });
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
  const cx = (t: Mesh[number]) => (t.p[0][0] + t.p[1][0] + t.p[2][0]) / 3;
  const cut = (x: number) => BREAK_Y + Math.sin(x * 0.27) * 3 + x * 0.12;
  const bow: Mesh = [], stern: Mesh = [], port: Mesh = [];
  for (const t of all) {
    if (cx(t) < -65) port.push(t);
    else (screenY(t) < cut(cx(t)) ? bow : stern).push(t);
  }
  const scorch = (t: Mesh[number]): Mesh[number] => {
    const mat = t.mat === 'glass' ? 'dark_metal' : t.mat;
    return { ...t, mat, bias: (t.mat === 'core_amber' ? 0 : -1) + Math.min(0, t.bias) };
  };
  /** Sink a section: `sink(sx, sy)` model px down; anything below the surface becomes dark submerged plating. */
  const sinkSection = (sec: Mesh, sink: (x: number, sy: number) => number): Mesh => sec.map((t) => {
    const p = t.p.map(([x, y, z]) => { const sy = y - z * O; return [x, sy, z - sink(x, sy)] as V3; });
    const top = Math.max(p[0]![2], p[1]![2], p[2]![2]);
    const under = top < 0.2;
    const s = scorch(t);
    const mat = under ? 'ace_navy' : s.mat;
    const bias = under ? (top < -4 ? -3 : -2) : s.bias;
    return { mat, bias, p: p.map(([x, sy, zz]) => { const z2 = Math.max(0, zz); return [x, sy + z2 * O, z2]; }) as [V3, V3, V3] };
  });
  // bow half: settles toward the break and lists to starboard, swung a little to port
  const bowS = sinkSection(bow, (x, sy) => Math.max(0, (sy - (BREAK_Y - 50)) * 0.07) + Math.max(0, x) * 0.03);
  m.push(...rotZ(bowS, -0.08, 0, BREAK_Y).map((t) => ({ ...t, p: t.p.map(([x, y, z]) => [x - 3, y - 12, z]) as [V3, V3, V3] })));
  // stern half: going down by the break, swung to starboard and dropped back
  const sternS = sinkSection(stern, (x, sy) => 5 + Math.max(0, sy - BREAK_Y) * 0.1 + Math.max(0, -x) * 0.02);
  m.push(...rotZ(sternS, 0.14, 0, BREAK_Y).map((t) => ({ ...t, p: t.p.map(([x, y, z]) => [x + 7, y + 16, z]) as [V3, V3, V3] })));
  // port pontoon torn off its arms, drifting away and capsizing (mostly under)
  const portS = sinkSection(port, (x) => 3 + Math.max(0, -x - 75) * 0.6);
  m.push(...rotZ(portS, 0.22, -PONTOON.x, 0).map((t) => ({ ...t, p: t.p.map(([x, y, z]) => [x - 8, y + 6, z]) as [V3, V3, V3] })));
  return m;
}
/** Centred on the boss origin (the hulk is drawn whole, see `hulkWhole` in the visual spec). */
export const WRECK_SPEC: RenderSpec = {
  w: 224, h: 176, ax: 112, ay: 90, coverage: 7, edgeStep: 0.8, oblique: O, shadowReach: 140, contrast: 'punchy', maxColours: 32,
  noCrease: ['core_amber', 'ace_navy'],
};

/** Post pass on the rendered wreck: foam where plating meets the surface, glowing fire pits along the break. */
export function finishWreck(f: Frame, ax: number, ay: number): void {
  const w = f.w, h = f.h;
  const src = Uint8Array.from(f.rgba);
  const snap: Frame = { ...f, rgba: src };
  const isSub = (x: number, y: number) => { const r = rampAt(snap, x, y); return r !== null && r[0] === 'ace_navy'; };
  const solid = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && src[(y * w + x) * 4 + 3]! > 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (!solid(x, y) || !isSub(x, y)) continue;
    let dry = false;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) if (solid(x + dx, y + dy) && !isSub(x + dx, y + dy)) dry = true;
    if (dry && hash(x, y, 31) < 0.8) setPx(f, x, y, 'ship_foam', hash(x, y, 32) < 0.5 ? 4 : 3);
  }
  for (let i = 0; i < 30; i++) {
    const x = Math.round(ax - 60 + hash(i, 1, 41) * 120), y = Math.round(ay + BREAK_Y - 8 + (x - ax) * 0.12 + hash(i, 2, 41) * 10);
    if (!solid(x, y) || isSub(x, y)) continue;
    setPx(f, x, y, 'core_amber', hash(i, 3, 41) < 0.5 ? 3 : 2);
    if (solid(x + 1, y) && !isSub(x + 1, y)) setPx(f, x + 1, y, 'core_amber', 2);
  }
}
