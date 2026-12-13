import { BOSS_S8_VISUAL_SPEC, S8_BEACONS, S8_DAMAGE, S8_RADAR } from '../../../../src/render/bossVisualsCore/s8StormKraken.ts';
import { box, rotZ } from '../../mesh.ts';
import { render } from '../../render.ts';
import { blank, setPx } from '../bossS6/lib.ts';
import { armor, bearing, flank, gold, hash, ice, iron, line, mat, panel, patch, sbox, sides, spec, vent, type Decal, type Mesh, type Side } from '../bossS7/metalwork.ts';
import type { Machine } from '../bossS7/pack.ts';

const navy = 'navy_hull', slate = 'gunship_slate';

function catapult(s: Side) {
  const m = panel(0, 0, 18, 28, 0, 5, navy, -2, 2, gold);
  for (const k of sides) {
    m.push(...sbox(k * 5 - 1.5, -11, k * 5 + 1.5, 11, 5, 7, mat('naval_steel', 1)));
    m.push(...sbox(k * 8 - 1, -5, k * 8 + 1, 6, 5, 6, mat(gold)));
  }
  m.push(...sbox(-2, -10, 2, 10, 5, 6, mat(ice)));
  m.push(...panel(0, s * 4, 10, 6, 6, 9, gold, 0, 1));
  return m;
}

// A curved bow wave that breaks into two strings of froth streaming aft.
// Advance the crests by a quarter wavelength per frame and break up the outer edges.
function wake(k: number) {
  const f = blank(91, 82);
  for (let j = 0; j < f.h; j++) for (let i = 0; i < f.w; i++) {
    const x = i - 45, y = 76 - j;
    const phase = Math.PI * (y / 7 - k / 2);
    const width = Math.sqrt(Math.max(0, y + 4)) * 3 + y * 0.17;
    const noise = hash(i >> 1, (j + k * 3) >> 1);
    const d = Math.abs(x) - width + 1.4 * Math.sin(phase + x / 6) + noise * 4;
    if (y < -4 || d < -11 || d > 5 + 3 * noise || (y > 44 && noise < (y - 44) / 36)) continue;
    const crest = Math.sin(phase + d / 2) + noise;
    const tone = d < -6 ? 0 : d < 3 ? (crest > 0.8 ? 3 : 2) : 1;
    setPx(f, i, j, 'ship_foam', tone);
  }
  return f;
}

function antenna(k: number) {
  const m = [
    ...box(-12, -2, 12, 2, 0, 3, mat(slate, 1)),
    ...box(-11, -1, 11, 1, 3, 4, mat(ice, 1)),
    ...box(-3, -3, 3, 3, 4, 6, mat(gold)),
    ...box(9, -3, 12, 3, 3, 5, mat(gold, 1)),
  ];
  return render(rotZ(m, k * Math.PI / 8), spec(30, 32));
}

export function kraken(): Machine {
  const hull: Mesh = [], decals: Decal[] = [];
  // Flooded centre slot remains open both fore and aft of the bridge.
  for (const s of sides) {
    hull.push(...armor(flank(s, [[27, -64], [79, -66], [94, -49], [89, 9], [72, 44], [53, 68], [47, 64], [27, 28]]), 0, 11, navy, -2, 3, slate));
    hull.push(...armor(flank(s, [[31, -56], [70, -56], [72, 18], [53, 61], [31, 26]]), 10, 16, slate, -2, 3));
    // Brass cutwater and two lines of armour following the pointed prow.
    hull.push(...armor(flank(s, [[41, 38], [52, 46], [67, 28], [54, 61], [50, 58]]), 15, 18, navy, -1, 1.5, gold));
    hull.push(...vent(s * 47, -47, 20, 5, 17, slate));
    // Flight strip with a broken centreline, arrester cables, touchdown bars and deck number 08.
    hull.push(...armor(flank(s, [[62, -71], [89, -71], [98, -60], [98, 15], [85, 37], [65, 37], [62, 32]]), 7, 20, navy, -2, 2, gold));
    const x = s * 79;
    for (const d of [-12, 12]) decals.push(line(x + d, -60, x + d, 21, 20, slate, 2));
    for (let y = -45; y < 22; y += 10) decals.push(patch(x - 1, y, 2, 6, 20, slate, 3));
    for (let y = 17; y <= 29; y += 4) decals.push(line(x - 10, y, x + 10, y, 20, slate, 2));
    for (let j = 0; j < 5; j++) decals.push(patch(x - 8 + j * 4, -66, 2, 5, 20, slate, 4));
    for (const dx of [-5, 4]) {
      for (const d of [-3, 2]) decals.push(patch(x + dx + d, -57, 2, 10, 20, slate, 3));
      for (const d of dx < 0 ? [0, 8] : [0, 4, 8]) decals.push(patch(x + dx - 2, -57 + d, 5, 2, 20, slate, 3));
    }
    for (let j = 0; j < 14; j++) {
      const px = Math.floor(hash(j, s) * 16) - 9, py = Math.floor(hash(s, j) * 57) - 43;
      if (Math.abs(px) > 3) decals.push(line(x + px, py, x + px, py + 3, 20, navy, j % 2 ? 0 : 2));
    }
    for (const py of [-33, -8, 17]) hull.push(...panel(s * 63, py, 6, 15, 15, 22, slate, -1, 1));
    for (const y of [-8, 3, 14]) decals.push(patch(s * 37 - 4, y, 8, 2, 18, gold, 2));
    for (const y of [-61, -58]) decals.push(patch(s * 46 - 9, y, 18, 1, 17, slate, 2));
    // Flush deck lifts and guide chevrons at the end of the runway.
    for (const y of [-35, -7]) {
      decals.push(patch(x - 10, y, 6, 11, 20, navy, 0), patch(x - 9, y + 1, 4, 8, 20, navy, 2));
      decals.push(patch(x + 5, y, 5, 11, 20, navy, 0), patch(x + 6, y + 1, 3, 8, 20, navy, 2));
    }
    for (const d of [-1, 1]) {
      for (const y of [10, 13]) decals.push(line(x + d * 7, y, x, y + 3, 20, gold, 4));
    }
  }
  // Armoured truss and navigating island. Each step's glazed south face is visible at 1×.
  hull.push(...panel(0, -8, 80, 65, 5, 16, navy, -2, 3, slate));
  hull.push(...panel(0, -10, 64, 57, 16, 21, slate, -2, 2));
  hull.push(...panel(0, -28, 29, 33, 18, 31, navy, -1, 2, gold));
  hull.push(...panel(0, -37, 24, 22, 30, 42, slate, -1, 2));
  hull.push(...bearing(...S8_RADAR, 47, 10, navy, gold));
  for (const [y, w] of [[-25, 10], [-16, 13]] as const) {
    decals.push(patch(-w, y, w * 2, 4, 40, iron, 0));
    for (let x = -w + 1; x < w - 1; x += 4) decals.push(patch(x, y + 1, 3, 2, 40, ice, 2));
  }
  for (const [x, y] of S8_BEACONS) hull.push(...sbox(x - 2, y - 2, x + 2, y + 2, 14, 23, mat(gold)));
  return {
    stage: 8, rig: BOSS_S8_VISUAL_SPEC, damage: S8_DAMAGE, hull, decals,
    width: 210, height: 156, mountZ: 24, coreZ: 30, fracture: 0.16,
    colors: { paint: navy, trim: gold, signal: ice, facets: 16 },
    batteries: [['tfl', 'broadside'], ['tfr', 'broadside'], ['trl', 'lance'], ['trr', 'lance']], fixedPart: catapult,
    extras(add) {
      for (let k = 0; k < 4; k++) add('wake_' + k, wake(k), 'fx', 45, 76);
      for (let k = 0; k < 16; k++) add('radar_' + k, antenna(k), 'secondary');
      const f = blank(5, 5);
      for (let y = 0; y < 5; y++) for (let x = 0; x < 5; x++) {
        if (Math.hypot(x - 2, y - 2) <= 2.25) setPx(f, x, y, ice, y < 2 ? 3 : 2);
      }
      add('beacon', f, 'fx');
    },
  };
}
