// `boss_s4_twin_leviathan` damage (v0.8 k4): per-hull cumulative damage overlays (shell holes, scorched armour), the
// dead hull (a dragged, burning wreck: yawed off the line of travel round the broken bridge joint, its outer track
// thrown and stopped, turrets burnt out, the reactor pit open, the fallen bridge root lying across its inboard deck)
// and the final wreck (both hulls dead, the bridge's centre section down on the sand between them).

import { rotZ, type Mesh, type V3 } from '../../mesh.ts';
import type { Frame, RenderSpec } from '../../render.ts';
import { render } from '../../render.ts';
import {
  BRIDGE_SPEC, CITADEL_Z, SOCKETS, TRACKS, TRACK_Y, bridgeMesh, fallenRoot, hullMesh, trackMesh, trackX, type Side,
} from './hull.ts';
import { DK, DK_LT, O, alphaAt, blank, cleanOrphans, disc, hash, rampAt, sbox, setPx } from './lib.ts';
import { coreMesh, turretWreckMesh } from './parts.ts';

/** Damage spots (screen px from the boss origin): [x, y, radius, tier]. The sign of x picks the hull. */
export const DAMAGE_SPOTS: readonly (readonly [number, number, number, 1 | 2 | 3])[] = [
  [-60, -50, 6, 1], [-30, 40, 5, 1], [-66, 2, 6, 2], [-26, 22, 5, 2], [-56, 46, 7, 3], [-64, -32, 6, 3], [-40, -44, 6, 3],
  [62, -46, 5, 1], [28, -26, 5, 1], [66, -6, 6, 2], [58, 42, 6, 2], [32, 44, 7, 3], [64, 30, 6, 3], [48, -56, 6, 3],
];
/** Render-only drag of a dead hull (screen px south: it trails behind the live hull that tows it). */
export const DRAG = 2;
/** Dead-hull yaw (rad, bow swinging outboard) round the broken bridge joint. */
export const DEAD_YAW = 0.05;
export const DEAD_PIVOT = (s: Side): [number, number] => [s * 22, -30];

/** Overlay holding only the pixels that tier `tier` damage changes on hull `s` (cumulative over lower tiers). */
export function paintDamage(hull: Frame, s: Side, tier: 1 | 2 | 3, ax: number, ay: number): Frame {
  const work: Frame = { ...hull, rgba: Uint8Array.from(hull.rgba) };
  for (const [sx, sy, r, t] of DAMAGE_SPOTS) {
    if (t > tier || Math.sign(sx) !== s) continue;
    const cx = ax + sx, cy = ay + sy;
    const R = r + 3;
    for (let y = Math.floor(cy - R); y <= cy + R; y++) for (let x = Math.floor(cx - R); x <= cx + R; x++) {
      const src = rampAt(hull, x, y);
      if (!src) continue;
      const [name, tone] = src;
      const d = Math.hypot(x - cx, (y - cy) * 1.1) + (hash(x, y, t) - 0.5) * 3.2;
      const holeR = t === 1 ? r * 0.45 : r * 0.68;
      if (d < holeR) {
        // shell hole: black pit, buckled lit plate on the upper-left lip; tier 3 pits glow from fires below
        const lip = Math.hypot(x - cx + 1, (y - cy + 1) * 1.1) + (hash(x, y, t) - 0.5) * 3.2 > holeR - 1.3;
        if (lip && x <= cx + 1 && y <= cy + 1) setPx(work, x, y, 'livery_ivory', 3);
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
  const out = blank(hull.w, hull.h);
  for (let i = 0; i < hull.w * hull.h; i++) {
    const o = i * 4;
    if (!hull.rgba[o + 3]) continue;
    if (work.rgba[o] !== hull.rgba[o] || work.rgba[o + 1] !== hull.rgba[o + 1] || work.rgba[o + 2] !== hull.rgba[o + 2]) out.rgba.set(work.rgba.subarray(o, o + 4), o);
  }
  return out;
}

const shiftMesh = (mesh: Mesh, sx: number, sy: number, z: number): Mesh =>
  mesh.map((t) => ({ ...t, p: t.p.map(([x, y, zz]) => [x + sx, y + sy + z * O, zz + z]) as [V3, V3, V3] }));

/** Scorch: bone-white and steel go two steps darker, the rest one; reactor amber is kept (embers). */
const scorch = (t: Mesh[number]): Mesh[number] => {
  const k = t.mat === 'core_amber' ? 0 : t.mat === 'livery_ivory' || t.mat === 'steel' ? -2 : t.mat === 'livery_orange' ? -1 : -1;
  return { ...t, bias: k + Math.min(0, t.bias) };
};

/** The dead hull: dragged, yawed, tracks stopped (the outer one thrown off at the bow), burnt out. */
export function deadHullMesh(s: Side): Mesh {
  const m: Mesh = [];
  m.push(...hullMesh(s).filter((t) => {
    // the radar dish and AA mount are shot away
    const zmax = Math.max(t.p[0][2], t.p[1][2], t.p[2][2]);
    const cx = (t.p[0][0] + t.p[1][0] + t.p[2][0]) / 3;
    return !(zmax > 24 && Math.abs(cx - s * 62) < 9);
  }));
  // tracks: the inner run intact but stopped; the outer run snapped at the bow — the loose end lies off-line
  m.push(...shiftMesh(trackMesh(s, 'i', 0), trackX(s, 'i'), 0, 0));
  const outer = shiftMesh(trackMesh(s, 'o', 1), trackX(s, 'o'), 0, 0);
  const SNAP = 22;
  m.push(...outer.filter((t) => (t.p[0][1] + t.p[1][1] + t.p[2][1]) / 3 < SNAP));
  m.push(...rotZ(outer.filter((t) => (t.p[0][1] + t.p[1][1] + t.p[2][1]) / 3 >= SNAP + 3).map((t) => ({ ...t, p: t.p.map(([x, y, z]) => [x, y, Math.max(0, z - 4)]) as [V3, V3, V3] })), s * 0.22, trackX(s, 'o'), SNAP));
  // bare road wheels where the outer run came off
  const [u0, u1] = TRACKS.o;
  for (let y = SNAP + 4; y < TRACK_Y[1] - 4; y += 9) m.push(...disc(s * (u0 + u1) / 2, y, 3.6, 0, 5, DK_LT, {}, 10));
  // burnt-out turrets on their barbettes, the reactor pit open
  for (const [x, y] of s < 0 ? [SOCKETS.turrets.fl, SOCKETS.turrets.rl] : [SOCKETS.turrets.fr, SOCKETS.turrets.rr]) {
    m.push(...shiftMesh(turretWreckMesh(y > 0 ? 0 : 1), x, y, CITADEL_Z + 1.5));
  }
  const [cx, cy] = s < 0 ? SOCKETS.cores.l : SOCKETS.cores.r;
  m.push(...shiftMesh(coreMesh('bay'), cx, cy, CITADEL_Z + 3).map((t) => (t.mat === 'core_amber' ? { ...t, bias: t.bias - 2 } : t)));
  // the fallen bridge root across the inboard deck, torn plates on the deck where it struck
  m.push(...fallenRoot(s));
  m.push(...sbox(s * 24, -12, s * 30, -9, 12, 13.5, DK));
  const yawed = rotZ(m.map(scorch), s * DEAD_YAW, ...DEAD_PIVOT(s));
  return yawed;
}

/** Burnt-out reactor pit (covers the exposed core sprite the wreck pass draws at each socket). */
export function coreDeadMesh(): Mesh {
  const m: Mesh = [];
  m.push(...disc(0, 0, 12, 0, 1.2, DK, {}, 22));
  m.push(...coreMesh('bay').map((t) => (t.mat === 'core_amber' ? { ...t, bias: t.bias - 2 } : scorch(t))).map((t) => ({ ...t, p: t.p.map(([x, y, z]) => [x, y + 1.2 * O, z + 1.2]) as [V3, V3, V3] })));
  return m;
}

export const WRECK_SPEC = (s: Side): RenderSpec => ({
  w: 108, h: 148, ax: s < 0 ? 102 : 6, ay: 72, coverage: 7, edgeStep: 0.8, oblique: O, shadowReach: 160, contrast: 'punchy', maxColours: 24,
  noCrease: ['core_amber'],
});

/** Post pass on a dead hull: soot blotches where fires swept the deck, embers in the reactor pit. */
export function finishDeadHull(f: Frame, s: Side, ax: number, ay: number): void {
  const src: Frame = { ...f, rgba: Uint8Array.from(f.rgba) };
  for (const [sx, sy, r] of DAMAGE_SPOTS.filter(([x]) => Math.sign(x) === s)) {
    const R = r + 3;
    for (let y = -R; y <= R; y++) for (let x = -R; x <= R; x++) {
      const X = ax + sx + x, Y = ay + sy + y;
      if (Math.hypot(x, y * 1.2) + (hash(X, Y, 8) - 0.5) * 5 > R || !alphaAt(src, X, Y)) continue;
      const rp = rampAt(src, X, Y);
      if (!rp || rp[0] === 'core_amber') continue;
      const inner = Math.hypot(x, y) < r * 0.5;
      if (inner && hash(X, Y, 2) < 0.3) setPx(f, X, Y, 'core_amber', hash(X, Y, 5) < 0.5 ? 2 : 3);
      else setPx(f, X, Y, rp[0], Math.max(0, rp[1] - 1));
    }
  }
}

/** The final wreck: the bridge centre down on the sand, both dead hulls (drawn whole as the hulk). */
export function wreckFrame(): { frame: Frame; ax: number; ay: number } {
  const W = 204, H = 156, ax = 102, ay = 74;
  const out = blank(W, H);
  const put = (f: Frame, fax: number, fay: number, dy: number) => {
    for (let y = 0; y < f.h; y++) for (let x = 0; x < f.w; x++) {
      const i = (y * f.w + x) * 4;
      if (!f.rgba[i + 3]) continue;
      const X = ax - fax + x, Y = ay - fay + y + dy;
      if (X < 0 || Y < 0 || X >= W || Y >= H) continue;
      out.rgba.set(f.rgba.subarray(i, i + 4), (Y * W + X) * 4);
    }
  };
  const bw = render(bridgeMesh('wreck').map(scorch), BRIDGE_SPEC);
  put(bw, BRIDGE_SPEC.ax, BRIDGE_SPEC.ay, 0);
  for (const s of [-1, 1] as const) {
    const sp = WRECK_SPEC(s);
    const d = render(deadHullMesh(s), sp);
    finishDeadHull(d, s, sp.ax, sp.ay);
    put(d, sp.ax, sp.ay, DRAG);
  }
  cleanOrphans(out);
  return { frame: out, ax, ay };
}
export { DK };
