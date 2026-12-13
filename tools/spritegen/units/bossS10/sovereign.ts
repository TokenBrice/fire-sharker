import { BOSS_S10_VISUAL_SPEC, S10_BOOMS, S10_DAMAGE, S10_PIVOT } from '../../../../src/render/bossVisualsCore/s10CrimsonSovereign.ts';
import { lathe, rotZ } from '../../mesh.ts';
import { render, silhouette } from '../../render.ts';
import { alphaAt, blank, clearPx, setPx } from '../bossS6/lib.ts';
import { armor, bearing, disc, flank, gold, heat, ice, iron, line, mat, mirrorOutline, panel, patch, sides, slab, spec, vent, type Decal, type Mesh, type Side } from '../bossS7/metalwork.ts';
import type { Machine } from '../bossS7/pack.ts';

const black = 'aegis_obsidian', red = 'livery_red';

function pylon(s: Side) {
  const m = bearing(0, 0, 4, 10, black, gold, 6);
  m.push(...armor(flank(s, [[-4, 8], [-6, -3], [3, -16], [7, -12], [5, 7]]), 4, 10, red, -1, 1.6, gold));
  m.push(...disc(0, 0, 5.5, 10, 13, mat(heat, 1), { ts: 0.62 }, 8));
  m.push(...panel(s * 2, 10, 6, 9, 5, 10, gold, 0, 1));
  return m;
}

// A fan of armoured flight feathers. Turn the complete assembly in model space about its root.
function wing(s: Side, k: number) {
  const m = armor(flank(s, [[-13, -11], [37, -27], [39, -17], [15, 13], [-12, 28]]), 0, 6, black, -1, 2, gold);
  for (let i = 0; i < 3; i++) {
    const u = 8 + i * 11, v = 20 - i * 12;
    m.push(...armor(flank(s, [[u - 12, v - 11], [u + 7, v - 19], [u + 7, v - 11], [u - 12, v + 5]]), 4, 9,
      i === 1 ? black : red, -1, 1.6, gold));
  }
  m.push(...slab(flank(s, [[-7, -3], [35, -23], [32, -17], [-7, 3]]), 7, 10, mat(gold)));
  return render(rotZ(m, -s * k * 0.29), spec(104, 100, 52, 56));
}

function plume(k: number, jet: boolean) {
  const h = jet ? 48 : 25;
  const f = blank(23, h);
  for (let y = 0; y < h; y++) {
    const u = (h - 1 - y) / h;
    const shock = Math.cos(0.46 * y + k * Math.PI / 2);
    const radius = (1 - u) * (8.2 + shock * 1.6);
    for (let x = 0; x < f.w; x++) {
      const d = Math.abs(x - 11 + u * Math.sin(y + k));
      if (d > radius) continue;
      const v = (1 - u) * (1 - d / 11) + shock * 0.13;
      setPx(f, x, y, jet ? heat : ice, v > 0.58 ? 4 : v > 0.24 ? 3 : 2);
    }
  }
  return f;
}

function trail(k: number) {
  const f = blank(7, 64);
  for (let i = 0; i < 64; i++) {
    const x = Math.round(3 + Math.sin(i / 9 + k * Math.PI / 2));
    const phase = (i + k * 3) % 12;
    if (i < 28 && phase < 3) continue;
    for (let j = -1; j <= (i < 32 ? 0 : 1); j++) setPx(f, x + j, i, 'ship_foam', phase < 5 ? 1 : 3);
  }
  return f;
}

export function sovereign(): Machine {
  const hull: Mesh = [], decals: Decal[] = [];
  for (const [x, y] of S10_BOOMS) {
    const s = Math.sign(x) as Side;
    // Cranked wing glove with a red diagonal sash. Bright leading edge traces the entire delta.
    hull.push(...armor(flank(s, [[8, -29], [54, -33], [84, -41], [108, -32], [99, 0], [74, 27], [13, 56]]), 0, 10, black, -2, 3, gold));
    hull.push(...armor(flank(s, [[20, -23], [66, -29], [101, -30], [82, -6], [28, 23]]), 9, 14, red, -2, 2.4));
    hull.push(...armor(flank(s, [[27, 12], [80, -9], [97, -9], [68, 21], [23, 44]]), 8, 15, iron, -1, 2, black));
    for (let i = 0; i < 3; i++) {
      const u = 65 + 11 * i, v = 24 - 11 * i;
      hull.push(...armor(flank(s, [[u, v - 12], [u + 13, v - 24], [u + 13, v - 15], [u, v - 1]]), 11, 17, red, -1, 1.4, gold));
    }
    hull.push(...bearing(s * 87, -20, 17, 9, black, gold, 10));
    hull.push(...vent(s * 87, -20, 10, 3, 18, gold));
    // Twin main engine nacelles, ringed throats and a tapered leading fairing.
    hull.push(...lathe([[y, 8], [-41, 12], [3, 15], [29, 11], [41, 3], [42, 0.5]], 22,
      { cx: x, cz: 12, mat: black, rz: 0.8, bias: -1 }));
    for (const j of [-49, -43, -3, 28]) {
      hull.push(...lathe([[j, j < -30 ? 11 : 14], [j + 3, j < -30 ? 11.5 : 14]], 18,
        { cx: x, cz: 12, mat: gold, rz: 0.95 }));
    }
    hull.push(...panel(x, -39, 14, 12, 15, 23, red, -1, 1.5));
    hull.push(...panel(s * 29, 2, 23, 48, 11, 20, red, -2, 3, gold));
    // Gold-edged pylon hatch seals, nacelle vents and a rank stripe on each fin.
    const px = 28 * s;
    for (const j of [-3, 0, 3]) decals.push(patch(x - 4, -39 + j, 8, 2, 23, red, 0));
    decals.push(patch(px - 6, 5, 12, 2, 28, black, 0));
    for (const j of [-4, 4]) decals.push(patch(px + j - 1, 2, 2, 8, 28, gold, 3));
    for (const j of [0, 4]) decals.push(line(s * 28, -53 + j, s * 36, -57 + j, 21, gold, 3));
    for (const j of [0, 3]) decals.push(line(s * 68, 2 + j, s * 80, -5 + j, 15, black, j ? 0 : 3));
    // Swept vertical fins frame the three-spired command crown.
    hull.push(...armor(flank(s, [[14, -30], [33, -69], [38, -66], [34, -26], [23, -6]]), 9, 21, red, -1, 2, gold));
    hull.push(...slab(flank(s, [[22, -28], [33, -58], [31, -31], [24, -20]]), 21, 22, mat(black, -2)));
    for (let i = 0; i < 3; i++) decals.push(line(s * 66, -28 + i * 4, s * 74, -30 + i * 4, 14, gold, i === 1 ? 2 : 4));
  }
  // Tall vaulted spine. Nested chevrons taper into a gold ram below the core.
  hull.push(...armor(mirrorOutline([[0, -78], [7, -68], [12, -48], [24, -30], [23, 26], [9, 63], [0, 73]]), 0, 22, black, -1, 3, gold));
  hull.push(...armor(mirrorOutline([[0, -66], [8, -42], [18, -22], [18, 27], [0, 65]]), 20, 27, red, -2, 3));
  for (const s of sides) {
    hull.push(...armor(flank(s, [[6, -32], [16, -60], [21, -46], [16, -23], [9, -18]]), 18, 33, black, -1, 1.7, gold));
    hull.push(...vent(s * 13, -39, 8, 4, 33, red, true));
    for (let i = 0; i < 3; i++) {
      const y = 19 + i * 10, w = 18 - i * 3;
      hull.push(...armor(flank(s, [[0, y + 7], [w, y - 3], [w - 2, y + 5], [0, y + 16]]), 25, 31, i % 2 ? black : red, -1, 1.5, gold));
    }
  }
  hull.push(...armor(mirrorOutline([[0, -62], [7, -45], [8, -26], [0, -14]]), 24, 37, black, -1, 1.7, gold));
  hull.push(...armor(mirrorOutline([[0, -49], [4, -37], [0, -25]]), 36, 39, red, 0, 1));
  hull.push(...slab(mirrorOutline([[0, 48], [6, 55], [0, 71]]), 23, 33, mat(gold), { ts: 0.67 }));
  decals.push(patch(-1, -42, 2, 12, 39, heat, 4));
  return {
    stage: 10, rig: BOSS_S10_VISUAL_SPEC, damage: S10_DAMAGE, hull, decals,
    width: 226, height: 166, mountZ: 28, coreZ: 36, fracture: 0.37,
    colors: { paint: red, trim: gold, signal: heat, facets: 10 },
    batteries: [['wfl', 'trident'], ['wfr', 'trident'], ['wrl', 'sceptre'], ['wrr', 'sceptre']], fixedPart: pylon,
    extras(add, deck) {
      for (let k = 0; k < 4; k++) {
        for (const s of sides) {
          const name = `wing_${s < 0 ? 'l' : 'r'}_${k}`;
          const panel = wing(s, k);
          add(name, panel, 'wing', 52, 56);
          // Knock out the overlap at the pivot: the cloud deck must never receive
          // the same shadow twice. Detached wings use their full alpha instead.
          const mask = silhouette(panel);
          const originX = deck.w / 2 + s * S10_PIVOT[0] - 52;
          const originY = deck.h / 2 + S10_PIVOT[1] - 56;
          for (let j = 0; j < mask.h; j++) for (let i = 0; i < mask.w; i++) {
            if (alphaAt(deck, originX + i, originY + j)) clearPx(mask, i, j);
          }
          add(name + '_shadow', mask, 'shadow', 52, 56);
        }
        add('thruster_' + k, plume(k, false), 'fx', 11, 24);
        add('afterburner_' + k, plume(k, true), 'fx', 11, 47);
        add('trail_' + k, trail(k), 'fx', 3, 63);
      }
    },
  };
}
