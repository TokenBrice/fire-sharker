import { BOSS_S7_VISUAL_SPEC, S7_DAMAGE, S7_GRATES, S7_TRACKS } from '../../../../src/render/bossVisualsCore/s7MagmaBehemoth.ts';
import { render } from '../../render.ts';
import { blank, setPx } from '../bossS6/lib.ts';
import { armor, bearing, disc, flank, heat, iron, line, mat, mirrorOutline, panel, patch, ring, sbox, sides, spec, vent, type Decal, type Mesh, type Side } from './metalwork.ts';
import type { Machine } from './pack.ts';

const oxide = 'crane_oxide', ash = 'foundry_iron', slate = 'aegis_obsidian';

// Four independent tread units, staggered steel shoes over an iron web.
function belt(k: number) {
  const m = panel(0, 0, 28, 54, 0, 5, ash, -1, 1.8, iron);
  for (let y = -25 + k; y < 25; y += 4) {
    const w = Math.abs(y) > 21 ? 10 : 13;
    m.push(...sbox(-w, y, w, y + 2, 5, 6, mat(iron)));
    for (const s of sides) m.push(...sbox(s * 8 - 1, y, s * 8 + 1, y + 2, 6, 6.4, mat(ash, 1)));
  }
  return render(m, spec(32, 62));
}

function kiln(s: Side) {
  const m = bearing(0, 0, 5, 12, ash, oxide, 8);
  m.push(...disc(0, 0, 8.8, 7, 8, mat(heat, 2), {}, 10));
  for (let x = -6; x <= 6; x += 4) m.push(...sbox(x - 1, -7, x + 1, 7, 8, 10, mat(iron)));
  m.push(...sbox(s * 10 - 1, -4, s * 10 + 1, 4, 6, 9, mat(oxide, 1)));
  return m;
}

export function behemoth(): Machine {
  const hull: Mesh = [], decals: Decal[] = [];
  // Articulated outriggers on toothed rotary joints. The outer guards straddle the belts.
  for (const [x, y] of S7_TRACKS) {
    const sx = Math.sign(x) as Side, sy = Math.sign(y);
    const arm = [[35, 6], [56, 5], [88, 30], [88, 48], [69, 53], [36, 33]] as [number, number][];
    hull.push(...armor(flank(sx, arm.map(([u, v]) => [u, sy * v])), 1, 13, slate, -1, 3, iron));
    hull.push(...panel(sx * 77, y, 22, 44, 8, 17, oxide, -1, 3));
    hull.push(...bearing(sx * 70, y, 22, 11, ash, iron, 8), ...disc(sx * 70, y, 5, 23, 24, mat(oxide), { ts: 0.7 }, 8));
    for (const j of [-16, 16]) {
      decals.push(patch(sx * 77 - 4, y + j, 8, 2, 17, ash, 1));
      decals.push(patch(sx * 77 - 4, y + j + 2, 8, 1, 17, oxide, 3));
    }
    for (const j of [-9, -4, 1, 6]) decals.push(patch(sx * 83 - 2, y + j, 4, 2, 17, oxide, 1));
    decals.push(patch(sx * 70 - 2, y - 1, 4, 2, 24, ash, 1));
    for (const j of [-1, 1]) {
      decals.push(line(sx * 56, sy * 18 + j, sx * 65, sy * 25 + j, 13, slate, j < 0 ? 3 : 0));
    }
  }
  // Broad hexagonal converter, dark stepped lower deck and an ingot crusher at the bow.
  hull.push(...armor(mirrorOutline([[0, -67], [31, -61], [57, -29], [58, 22], [32, 55], [0, 60]]), 0, 16, ash, -1, 4, iron));
  hull.push(...armor(mirrorOutline([[0, -60], [26, -56], [54, -24], [53, 20], [30, 49], [0, 54]]), 13, 22, oxide, -2, 3));
  hull.push(...panel(0, 53, 64, 16, 5, 16, ash, -1, 2, iron));
  for (let x = -24; x <= 24; x += 8) hull.push(...panel(x, 58, 6, 12, 7, 18, slate, -1, 1, iron));
  for (const s of sides) {
    // Two short stabilizer legs between the four powered ones.
    hull.push(...panel(s * 65, -1, 27, 16, 0, 10, iron, -1), ...panel(s * 75, -1, 11, 22, 6, 17, oxide, -2, 2));
    hull.push(...vent(s * 75, -1, 9, 4, 17, ash));
    hull.push(...armor(flank(s, [[17, -38], [30, -41], [61, -22], [59, -5], [44, 8], [22, -5]]), 19, 26, oxide, -1, 3));
    hull.push(...armor(flank(s, [[14, 10], [39, 4], [53, 16], [46, 36], [28, 44], [14, 37]]), 17, 26, slate, -2, 3, oxide));
    // Lagged manifold pipes and gold-hot conduit seams.
    for (const dx of [0, 5]) {
      const x = s * (7 + dx);
      hull.push(...panel(x, -41, 4, 36, 22, 27, ash, 0, 1));
      decals.push(line(x, -56, x, -27, 27, heat, 2));
    }
    for (let j = 0; j < 4; j++) {
      const u = s * (31 + j * 5);
      decals.push(line(u, -37 + j * 3, u - s * 3, -32 + j * 3, 26, oxide, 4));
    }
  }
  hull.push(...vent(0, -46, 13, 7, 25, ash));
  for (const s of sides) {
    for (let j = 0; j < 3; j++) {
      const x = s * (24 + j * 4);
      decals.push(line(x, -28 + j * 2, x - s * 3, -22 + j * 2, 27, oxide, 1));
      decals.push(line(x + s, -28 + j * 2, x - s * 2, -22 + j * 2, 27, oxide, 3));
    }
    for (const y of [-20, 20]) decals.push(patch(15 * s - 1, y - 1, 3, 2, 34, ash, 4));
  }
  hull.push(...armor(ring(0, 0, 32, 8), 20, 30, slate, -2, 4, iron));
  hull.push(...armor(ring(0, 0, 27, 8), 29, 34, oxide, -1, 2));
  for (const [x, y] of S7_GRATES) {
    hull.push(...vent(x, y, 18, 5, 26, ash, true));
    for (let j = -6; j <= 6; j += 3) decals.push(patch(x - 6, y + j, 12, 1, 29, heat, j ? 3 : 4));
  }
  const cover = panel(0, 0, 24, 23, 0, 6, slate, -1, 3, iron);
  for (const y of [-5, 0, 5]) cover.push(...sbox(-8, y - 1, 8, y + 1, 6, 7, mat(oxide)));
  return {
    stage: 7, rig: BOSS_S7_VISUAL_SPEC, damage: S7_DAMAGE, hull, decals,
    width: 208, height: 152, mountZ: 31, coreZ: 38, fracture: -0.55,
    colors: { paint: oxide, trim: ash, signal: heat, facets: 8 },
    batteries: [['tfl', 'mortar'], ['tfr', 'mortar']], fixedPart: kiln,
    extras(add) {
      for (let k = 0; k < 4; k++) add('tread_' + k, belt(k), 'track');
      add('cover', render(cover, spec(28, 30)), 'shutter');
      const ember = blank(3, 5);
      for (let y = 0; y < 5; y++) setPx(ember, 1, y, heat, y < 3 ? 3 : 4);
      add('ember', ember, 'fx');
    },
  };
}
