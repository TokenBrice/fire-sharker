// `boss_c9_hovercraft_trio` damage (v0.8 b9): cumulative per-craft damage overlays (holed and scorched deck plating;
// from tier 2 the rubber skirt is torn open in ragged flaps), and the crash wrecks: a craft that has spun out and
// slammed into the ice, skirt deflated and splayed, deck buckled, one fan shroud torn off and lying beside it.

import { recolor, rotZ, translate, type Mesh } from '../../mesh.ts';
import { render, type Frame, type RenderSpec } from '../../render.ts';
import { CMD, CMD_SPEC, ESC, ESC_SPEC, commandMesh, escortMesh } from './craft.ts';
import { fanMesh } from './parts.ts';
import { O, alphaAt, blank, cleanOrphans, hash, rampAt, setPx, type Signal } from './lib.ts';

/** Damage spots (screen px from a craft's origin): [x, y, radius, tier]. Runtime fires and smoke use the same tables. */
export const CMD_DAMAGE: readonly (readonly [number, number, number, 1 | 2 | 3])[] = [
  [-30, -12, 5, 1], [14, -44, 4, 1], [30, 20, 5, 1],
  [-12, 26, 7, 2], [33, -8, 6, 2], [-34, 32, 6, 2],
  [10, -14, 7, 3], [-24, -36, 6, 3], [26, 40, 6, 3],
];
export const ESC_DAMAGE: readonly (readonly [number, number, number, 1 | 2 | 3])[] = [
  [-16, -4, 4, 1], [12, 12, 4, 1],
  [8, -26, 5, 2], [-14, 18, 5, 2],
  [16, -8, 6, 3], [-6, 4, 5, 3],
];
/** Torn skirt arcs (angle from north, clockwise, radians: [start, end, tier]). */
export const CMD_TEARS: readonly (readonly [number, number, 2 | 3])[] = [[1.9, 2.5, 2], [4.3, 4.8, 3], [0.6, 0.9, 3]];
export const ESC_TEARS: readonly (readonly [number, number, 2 | 3])[] = [[2.1, 2.8, 2], [4.0, 4.5, 3]];

interface Geo { rx: number; ry: number; cy: number }

/** Overlay holding only the pixels tier `tier` damage changes on `hull` (cumulative over lower tiers). */
export function paintDamage(
  hull: Frame, tier: 1 | 2 | 3, ax: number, ay: number,
  spots: readonly (readonly [number, number, number, number])[], tears: readonly (readonly [number, number, number])[], geo: Geo, rot = 0,
): Frame {
  const work: Frame = { ...hull, rgba: Uint8Array.from(hull.rgba) };
  const c = Math.cos(rot), s = Math.sin(rot);
  const R = (x: number, y: number): [number, number] => [x * c - y * s, x * s + y * c];
  for (const [sx0, sy0, r, t] of spots) {
    if (t > tier) continue;
    const [sx, sy] = R(sx0, sy0);
    const cx = ax + sx, cy = ay + sy;
    const RR = r + 3;
    for (let y = Math.floor(cy - RR); y <= cy + RR; y++) for (let x = Math.floor(cx - RR); x <= cx + RR; x++) {
      const src = rampAt(hull, x, y);
      if (!src) continue;
      const [name, tone] = src;
      const d = Math.hypot(x - cx, y - cy) + (hash(x, y, t) - 0.5) * 2.6;
      const holeR = t === 1 ? r * 0.42 : r * 0.62;
      if (d < holeR) {
        const lip = Math.hypot(x - cx + 1, y - cy + 1) + (hash(x, y, t) - 0.5) * 2.6 > holeR - 1.2;
        if (lip && x <= cx && y <= cy) setPx(work, x, y, 'naval_steel', 3);
        else if (lip) setPx(work, x, y, 'dark_metal', 1);
        else if (tier >= 3 && t >= 2 && hash(x, y, 9) < 0.4) setPx(work, x, y, 'core_amber', hash(x, y, 4) < 0.5 ? 2 : 3);
        else setPx(work, x, y, 'dark_metal', 0);
      } else if (d < r) {
        setPx(work, x, y, name === 'naval_steel' ? 'navy_hull' : name, Math.max(0, tone - 2));
      } else if (d < RR && hash(x, y, 7) < 0.5 && x - cx + (y - cy) > 0) {
        setPx(work, x, y, name, Math.max(0, tone - 1));
      }
    }
  }
  // torn skirt: ragged dark gaps through the rubber with lit flaps hanging off the upper-left lip
  for (const [a0, a1, t] of tears) {
    if (t > tier) continue;
    for (let k = 0; k <= 40; k++) {
      const a = a0 + ((a1 - a0) * k) / 40 + rot;
      // march in from outside along the ray to the first opaque pixel (the skirt's outer edge)
      let ex = ax + Math.sin(a) * geo.rx * 1.4, ey = ay + geo.cy - Math.cos(a) * geo.ry * 1.4;
      for (let g = 0; g < 40 && !alphaAt(hull, Math.round(ex), Math.round(ey)); g++) { ex -= Math.sin(a); ey += Math.cos(a); }
      ex += Math.sin(a); ey -= Math.cos(a);
      const depth = 2 + Math.floor(hash(k, t, 3) * 3);
      for (let j = 0; j < depth; j++) {
        const x = Math.round(ex - Math.sin(a) * j), y = Math.round(ey + Math.cos(a) * j);
        const src = rampAt(hull, x, y);
        if (!src || src[0] === 'navy_hull') continue;
        if (src[0] === 'dark_metal' || src[0] === 'naval_steel') setPx(work, x, y, 'dark_metal', j === depth - 1 && k % 5 === 0 ? 2 : 0);
      }
      if (k % 7 === 3) setPx(work, Math.round(ex + Math.sin(a)), Math.round(ey - Math.cos(a)), 'dark_metal', 3);
    }
  }
  // keep only changed pixels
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

/** Char a rendered wreck: blacken signal paint and plating in patches, glowing seams near the break. */
function scorch(f: Frame, seed: number): void {
  for (let y = 0; y < f.h; y++) for (let x = 0; x < f.w; x++) {
    const src = rampAt(f, x, y);
    if (!src) continue;
    const [name, tone] = src;
    // big soot patches (8 px cells, softened by a 2 px jitter), never a per-pixel rash
    const n = hash((x + Math.round(hash(x >> 1, y >> 1, seed) * 2)) >> 3, (y + Math.round(hash(y >> 1, x >> 1, seed) * 2)) >> 3, seed);
    if (n < 0.3) setPx(f, x, y, 'dark_metal', Math.min(2, Math.max(0, tone - 1)));
    else if (n < 0.55 && name !== 'dark_metal') setPx(f, x, y, name, Math.max(0, tone - 1));
  }
}

/** Crash wreck of the command craft: sat down hard, skirt splayed, deck buckled, the port fan shroud torn off. */
export function commandWreckMesh(s: Signal = 'red'): Mesh {
  const flat = commandMesh(s).map((t) => ({ ...t, p: t.p.map(([x, y, z]) => [x * (z < CMD.deckZ * 0.5 ? 1.12 : 1), y * (z < CMD.deckZ * 0.5 ? 1.05 : 1) + z * O * 0.45, z * 0.55]) as typeof t.p }));
  const kept = flat.filter((t) => {
    const [x, y] = t.p[0];
    return !(Math.hypot(x - CMD.fans[0][0], y - (CMD.fans[0][1] + 5)) < CMD.fanR + 1.5 && t.p[0][2] > CMD.deckZ * 0.55 - 0.5);
  });
  const dropped = translate(rotZ(fanMesh(CMD.fanR, 10, 0.4, 'dead'), 1.2), [-40, 62, 0]);
  return rotZ([...kept, ...dropped], 0.12);
}
export const CMD_WRECK_SPEC: RenderSpec = { ...CMD_SPEC, w: 130, h: 160, ax: 64, ay: 78 };

/** Crash wreck of an escort: it spun out, so it lies slewed round, deflated, both fans dead. */
export function escortWreckMesh(s: Signal, slew: number): Mesh {
  const flat = escortMesh(s).map((t) => ({ ...t, p: t.p.map(([x, y, z]) => [x * (z < ESC.deckZ * 0.5 ? 1.14 : 1), y * (z < ESC.deckZ * 0.5 ? 1.06 : 1) + z * O * 0.45, z * 0.5]) as typeof t.p }));
  const kept = flat.filter((t) => !(Math.hypot(t.p[0][0] - ESC.fans[1][0], t.p[0][1] - (ESC.fans[1][1] + 4)) < ESC.fanR + 1 && t.p[0][2] > ESC.deckZ * 0.5 - 0.5));
  return rotZ(kept, slew);
}
export const ESC_WRECK_SPEC: RenderSpec = { ...ESC_SPEC, w: 104, h: 104, ax: 52, ay: 52 };

export function renderWreck(mesh: Mesh, spec: RenderSpec, seed: number): Frame {
  const f = render(recolor(mesh, (t) => ({ mat: t.mat, bias: t.bias - (t.mat === 'naval_steel' ? 1 : 0) })), spec);
  scorch(f, seed);
  cleanOrphans(f);
  return f;
}

export { alphaAt };
