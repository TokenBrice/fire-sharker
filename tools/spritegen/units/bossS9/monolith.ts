import { BOSS_S9_VISUAL_SPEC, S9_DAMAGE } from '../../../../src/render/bossVisualsCore/s9AegisMonolith.ts';
import { blank, setPx } from '../bossS6/lib.ts';
import { armor, flank, gold, hash, heat, ice, iron, line, mat, panel, patch, sbox, sides, vent, type Decal, type Mesh } from '../bossS7/metalwork.ts';
import type { Machine } from '../bossS7/pack.ts';

const steel = 'crane_gunmetal', ochre = 'livery_ochre';

function conduit(k: number) {
  const f = blank(69, 15);
  let prev = 7;
  for (let x = 0; x <= 68; x++) {
    const a = Math.floor(x / 6);
    const v = hash(a, k) * (1 - x % 6 / 6) + hash(a + 1, k) * (x % 6 / 6);
    const y = 7 + Math.round((v - 0.5) * 10 * Math.sin(x * Math.PI / 68));
    for (let j = Math.min(prev, y) - 2; j <= Math.max(prev, y) + 2; j++) {
      setPx(f, x, j, x < 34 ? heat : ice, Math.abs(j - y) < 1 ? 3 : Math.abs(j - y) < 2 ? 2 : 1);
    }
    prev = y;
  }
  return f;
}

function sparks(k: number) {
  const f = blank(23, 19);
  for (let j = 0; j < 6; j++) {
    const a = j * Math.PI / 3 + 0.36 * k;
    for (let r = 1 + k; r <= 6 + k; r++) {
      const x = 11 + Math.round(r * Math.cos(a)), y = 9 + Math.round(r * Math.sin(a));
      setPx(f, x, y, heat, r < 4 + k ? 4 : 3);
    }
  }
  return f;
}

export function monolith(): Machine {
  const hull: Mesh = [], decals: Decal[] = [];
  // The horizontal trusses cradle an open vertical transformer trench between the two keeps.
  hull.push(...panel(0, 0, 112, 72, 0, 10, steel, -2, 3));
  for (const y of [-32, 30]) {
    hull.push(...panel(0, y, 96, 14, 6, 15, iron, -1, 2, gold));
    for (let x = -18; x <= 18; x += 6) hull.push(...sbox(x - 1, y - 5, x + 1, y + 5, 15, 17, mat(steel)));
  }
  hull.push(...panel(0, 0, 73, 16, 14, 19, iron, -3, 2, steel));
  for (const s of sides) {
    const x = 41 * s;
    // Locked bulkheads, sloping front glacis, back-to-back rail bogies.
    hull.push(...panel(x, -1, 60, 124, 0, 16, iron, -1, 4, steel));
    hull.push(...panel(x, 45, 50, 34, 7, 23, steel, -1, 3, ochre));
    hull.push(...vent(x, 48, 26, 5, 23, steel));
    for (const dx of [-18, 18]) hull.push(...panel(x + dx, 47, 7, 32, 17, 25, iron, -1, 1.4, gold));
    hull.push(...panel(s * 70, -23, 24, 54, 2, 19, steel, -1, 3));
    hull.push(...vent(s * 73, -26, 12, 8, 19, iron));
    for (const y of [-44, -10]) decals.push(patch(s * 71 - 4, y, 8, 2, 20, ochre, 3));
    for (const dx of [-16, 16]) {
      decals.push(patch(x + dx - 2, -62, 4, 15, 49, iron, 1));
      for (let j = 0; j < 3; j++) decals.push(patch(x + dx - 2, -60 + j * 5, 4, 2, 49, steel, 3));
    }
    for (const y of [40, 52]) for (const dx of [-18, 18]) {
      decals.push(patch(x + dx - 1, y, 3, 3, 25, iron, 0), patch(x + dx - 1, y, 3, 1, 25, ochre, 3));
    }
    hull.push(...panel(s * 72, 15, 44, 45, 1, 14, iron, -2, 3, steel));
    // Sliding contacts run horizontally along both bright rails.
    for (const y of [6, 22]) {
      hull.push(...panel(s * 64, y, 56, 7, 13, 21, steel, 0, 1.5, gold));
      decals.push(line(s * 47, y - 1, s * 90, y - 1, 21, steel, 4));
    }
    for (let j = 0; j < 6; j++) {
      const u = s * (55 + 6 * j);
      hull.push(...sbox(u - 1, 10, u + 1, 18, 14, 16, mat(steel)));
      for (const y of [-4, 28]) for (let w = 0; w < 3; w++) decals.push(line(u + w, y, u + w - 3, y + 5, 14, ochre, 4));
    }
    // Terraced bastion, crenellated head, three embrasures across the high south wall.
    hull.push(...armor(flank(s, [[16, -55], [27, -68], [56, -68], [65, -55], [65, -8], [48, 8], [22, 8], [16, -6]]), 14, 32, iron, -1, 3, steel));
    hull.push(...panel(x, -48, 44, 31, 28, 43, steel, -1, 3, ochre));
    hull.push(...vent(x, -51, 22, 4, 43, gold));
    for (const dx of [-16, 16]) hull.push(...panel(x + dx, -54, 9, 28, 32, 49, iron, 0, 1.5, steel));
    for (const dx of [-10, 0, 10]) {
      decals.push(patch(x + dx - 4, -41, 8, 5, 43, iron, 0));
      decals.push(patch(x + dx - 3, -40, 6, 2, 43, s < 0 ? heat : ice, 2));
    }
    hull.push(...panel(s * 30, -1, 31, 72, 21, 34, iron, -1, 2.5, steel));
    hull.push(...panel(s * 18, -12, 8, 46, 27, 38, steel, -1, 1.5, gold));
    for (const y of [-29, -22, -15, -8, -1, 6]) decals.push(patch(s * 18 - 2, y, 4, 3, 38, s < 0 ? heat : ice, 2));
    hull.push(...vent(s * 29, 23, 16, 4, 34, steel));
    hull.push(...panel(s * 10, 0, 5, 46, 14, 22, steel, -1, 1, ochre));
    for (const y of [-21, -16, -11, 10, 15, 20]) decals.push(patch(s * 6 - 1, y, 3, 3, 17, s < 0 ? heat : ice, 1));
  }
  return {
    stage: 9, rig: BOSS_S9_VISUAL_SPEC, damage: S9_DAMAGE, hull, decals,
    width: 202, height: 154, mountZ: 38, coreZ: 43, fracture: -0.06,
    colors: { paint: steel, trim: ochre, signal: ice, facets: 12 },
    batteries: [['pl', 'shield'], ['pr', 'shield'], ['trl', 'twin'], ['trr', 'twin']],
    extras(add) {
      for (let k = 0; k < 4; k++) {
        add('arc_' + k, conduit(k), 'fx');
        add('spark_' + k, sparks(k), 'fx');
      }
    },
  };
}
