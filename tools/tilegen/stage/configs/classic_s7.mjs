// Classic Stage 7 (METROPOLIS & CANAL, task t7): coded top-down steel-blue metropolis with turquoise woven canals,
// terraced roofs with long hard lower-right shadows, avenues with lane markings/crossings/tram rails/parked cars,
// a steel-truss canal bridge, green/cream urban parks using cleaned PixelLab grass (pilot-p re-locked to classic_s7),
// and a grand canal + concrete pier boss approach.
// Build: `node tools/tilegen/stage/build.mjs classic_s7 [--preview <dir>] [--check]`.
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { concreteSlab, quadUpper, seaQuay } from '../coded.mjs';
import { readGroundSpawns } from '../landmarks.mjs';
import { hash, readSemanticGrid } from '../lattice.mjs';
import { CODE, rolesFromRamp } from '../sea.mjs';
import { paintMetropolis } from '../../../artgen/stages/classic_s7_city.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');

export const stage = 'classic_s7';
export const palette = { file: 'assets/palettes/classic_s7.json', order: ['sea', 'city', 'accents'] };

/** Lattice materials (ids = index; written to the map's `lattice`). */
export const materials = ['CANAL', 'QUAY', 'ROAD', 'PLAZA', 'PARK', 'PARK_TREE', 'BLOCK', 'BRIDGE'];
const [CANAL, QUAY, ROAD, PLAZA, PARK, PARK_TREE, BLOCK, BRIDGE] = materials.map((_, i) => i);
const MAT = { CANAL, QUAY, ROAD, PLAZA, PARK, PARK_TREE, BLOCK, BRIDGE };

// Semantic kinds of classic_s7: 0 water, 5 road_v, 6 road_h, 7 bridge, 9 tarmac, 11 city_block.
const K_ROAD_V = 5;
const K_ROAD_H = 6;
const K_BRIDGE = 7;
const K_TARMAC = 9;
const K_BLOCK = 11;

const SPAWNS_CFG = { file: 'src/content/classic/classicStages6to10.ts', from: 'function buildStage7Events', to: '/* Stage 8' };

/** Read ALL ground AND sea spawns so landmarks & skyscrapers keep clear of every enemy spawn on the stage. */
function readAllStage7Spawns() {
  const out = [...readGroundSpawns(ROOT, SPAWNS_CFG)];
  const src = readFileSync(join(ROOT, SPAWNS_CFG.file), 'utf8');
  const s = src.slice(src.indexOf(SPAWNS_CFG.from), src.indexOf(SPAWNS_CFG.to));
  const COL_W = 270 / 20;
  for (const m of s.matchAll(/\.sea\(R\((\d+)\), '([a-z_]+)', C\((\d+)\)/g)) {
    out.push({ id: m[2], x: (Number(m[3]) + 0.5) * COL_W, y: Number(m[1]) * 16 + 8 });
  }
  for (const m of s.matchAll(/\.(cruiser|seaConvoy|truckConvoy)\(R\((\d+)\), C\((\d+)\)/g)) {
    out.push({ id: m[1], x: (Number(m[3]) + 0.5) * COL_W, y: Number(m[2]) * 16 + 8 });
  }
  for (const m of s.matchAll(/\.(ground|sea)\(([\d_]+), '([a-z_]+)', C\((\d+)\)/g)) {
    out.push({ id: m[3], x: (Number(m[4]) + 0.5) * COL_W, y: Number(m[2].replace(/_/g, '')) + 360 });
  }
  return out;
}
const ALL_SPAWNS = readAllStage7Spawns();

// Deliberate metropolitan parks (green/cream breathing spaces) placed on broad civic plaza (`j`) zones away from canals.
// Vertex coordinates: i in [0..17], j in [0..288].
const PARKS = [
  { i0: 4, i1: 9, j0: 20, j1: 23 },    // Opening Civic Park (start screen breathing space!)
  { i0: 10, i1: 15, j0: 60, j1: 66 },  // Midtown North Square Park
  { i0: 1, i1: 6, j0: 82, j1: 88 },    // West Boulevard Park
  { i0: 11, i1: 16, j0: 129, j1: 134 }, // Downtown Civic Gardens
  { i0: 5, i1: 11, j0: 166, j1: 170 }, // Inner City Promenade Park
  { i0: 2, i1: 8, j0: 207, j1: 211 },  // Canal Approach Esplanade Park
];

const inPark = (i, j) => PARKS.some((p) => i >= p.i0 && i <= p.i1 && j >= p.j0 && j <= p.j1);
const inParkCore = (i, j) => PARKS.some((p) => i > p.i0 && i < p.i1 && j > p.j0 && j < p.j1);

export function define({ P }) {
  const { K } = P;
  const S = P.ramps.sea;
  const C = P.ramps.city;
  const A = P.ramps.accents;

  const [ST0, ST1, ST2, ST3, SB0, SB1, SB2, SB3, SB4, CN0, CN1, CN2, CN3, CN4, SK0] = C;
  const [GR0, GR1, GR2, GR3, GR4, TC0, TC1, TC2, TC3, VG0, VG1, VG2, PL0, PL1, PL2] = A;
  const T = { K, ST0, ST1, ST2, ST3, SB0, SB1, SB2, SB3, SB4, CN0, CN1, CN2, CN3, CN4, SK0, GR0, GR1, GR2, GR3, GR4, TC0, TC1, TC2, TC3, VG0, VG1, VG2, PL0, PL1, PL2 };

  const sem = readSemanticGrid(join(ROOT, 'src/content/classic/classicTilemaps.ts'), stage);
  const paving = {
    slab: CN2, joint: CN1, asphalt: ST1, patch: ST0, paint: PL2,
    shoulder: ST0, kerbLit: CN4, kerbDark: CN0, lip: CN4, face: CN0, wall: K,
  };

  /** Clean crisp rectilinear Wang blend between any two land tiles (`lo` -> `up`) using quadUpper(r = 1). */
  const blendLand = (loTile, upTile, mask) => {
    const out = loTile.slice();
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
      if (quadUpper(mask, x, y, 1)) out[y * 16 + x] = upTile[y * 16 + x];
    }
    return out;
  };

  const solid = (code) => new Uint8Array(256).fill(code);

  const baseTileFor = (m, kit) => {
    if (m === CANAL) return solid(CODE.DEEP);
    if (m === QUAY) return concreteSlab(paving, 0, false, false);
    if (m === ROAD) return solid(ST1);
    if (m === PLAZA) return solid(PL1);
    if (m === PARK) return kit.tile('park_grass_v0');
    if (m === PARK_TREE) return kit.tile('park_trees_v0');
    if (m === BLOCK) return solid(CN2);
    if (m === BRIDGE) return solid(ST1);
    return solid(CN2);
  };

  return {
    meta: {
      generator: 'tools/tilegen/stage@1 (classic_s7 metropolis, t7)',
      sources: (weave) => [
        'assets/tiles/classic_s7/kit.png (PixelLab v2 Pro park grass & tree canopy Wang set, cleaned)',
        'tools/tilegen/stage/coded.mjs (quay & rectilinear exact geometry)',
        'tools/artgen/stages/classic_s7_city.mjs (procedural metropolis blocks, streets, bridge & shadows)',
        `tools/tilegen/stage/sea.mjs (turquoise canal weave ${weave})`,
      ],
    },
    kit: {
      index: 'assets/tiles/classic_s7/kit.json',
    },
    water: {
      material: CANAL,
      roles: rolesFromRamp(S), // turquoise-teal metropolitan canal weave
      weave: 'A',
      beach: { isSand: () => false, fill: CN2, wet: [CN0, CN1] },
      // ALL urban waterfronts are hard-edged concrete quays or bridges: zero sandy beaches or surf foam blobs!
      hardEdgeTiles: /^(canal_quay|canal_bridge|quay|bridge|road|plaza|park|block|compose_)/,
      coast: { darkT: 0.72, reefT: 0.99 }, // subtle deep currents in wide canal basin; no reef shoals in urban canals
    },
    semantic: {
      classOf: (k) => (
        k === K_BRIDGE ? K_BRIDGE
          : k === K_ROAD_V ? K_ROAD_V
          : k === K_ROAD_H ? K_ROAD_H
          : k === K_BLOCK ? K_BLOCK
          : K_TARMAC
      ),
      defaultClass: K_TARMAC,
    },
    material(ctx) {
      const { i, j, k, wd } = ctx;
      if (k === K_BRIDGE) return BRIDGE;
      if (wd === 1) return QUAY; // every land vertex touching canal water becomes concrete quay promenade
      if (k === K_ROAD_V || k === K_ROAD_H) return ROAD;
      if (k === K_BLOCK) return BLOCK;
      if (j < 214 && wd >= 2 && inPark(i, j)) {
        // Place organic PixelLab park-tree groves inside park cores (lush leafy clusters with open lawn clearings!)
        if (inParkCore(i, j) && hash(i, j, 719) < 0.62) return PARK_TREE;
        return PARK;
      }
      return j >= 214 ? QUAY : PLAZA;
    },
    repair(a, b) {
      // Never allow non-quay/non-bridge land directly against canal water; park trees stay inside park lawn
      if (b === CANAL && a !== QUAY && a !== BRIDGE) return QUAY;
      if (a === PARK_TREE && b !== PARK && b !== PARK_TREE) return PARK;
      return undefined;
    },
    bases: (kit) => ({
      [CANAL]: [['canal', solid(CODE.DEEP)]],
      [QUAY]: [['quay_v0', concreteSlab(paving, 0, true, true)]],
      [ROAD]: [['road_v0', solid(ST1)]],
      [PLAZA]: [['plaza_v0', solid(PL1)]],
      [PARK]: [['park_grass_v0', kit.tile('park_grass_v0')]],
      [PARK_TREE]: [['park_trees_v0', kit.tile('park_trees_v0')]],
      [BLOCK]: [['block_v0', solid(CN2)]],
      [BRIDGE]: [['bridge_v0', solid(ST1)]],
    }),
    transitions: [
      { lo: CANAL, up: QUAY, name: 'canal_quay', make: (m) => seaQuay(paving, m, CODE) },
      { lo: CANAL, up: BRIDGE, name: 'canal_bridge', make: (m) => seaQuay(paving, m, CODE) },
      { lo: PARK, up: PARK_TREE, name: 'park_trees', make: (m, kit) => kit.wang('park_grass_park_trees', m) },
      { lo: QUAY, up: ROAD, name: 'quay_road', make: (m, kit) => blendLand(baseTileFor(QUAY, kit), baseTileFor(ROAD, kit), m) },
      { lo: QUAY, up: PLAZA, name: 'quay_plaza', make: (m, kit) => blendLand(baseTileFor(QUAY, kit), baseTileFor(PLAZA, kit), m) },
      { lo: QUAY, up: PARK, name: 'quay_park', make: (m, kit) => blendLand(baseTileFor(QUAY, kit), baseTileFor(PARK, kit), m) },
      { lo: QUAY, up: BLOCK, name: 'quay_block', make: (m, kit) => blendLand(baseTileFor(QUAY, kit), baseTileFor(BLOCK, kit), m) },
      { lo: QUAY, up: BRIDGE, name: 'quay_bridge', make: (m, kit) => blendLand(baseTileFor(QUAY, kit), baseTileFor(BRIDGE, kit), m) },
      { lo: ROAD, up: PLAZA, name: 'road_plaza', make: (m, kit) => blendLand(baseTileFor(ROAD, kit), baseTileFor(PLAZA, kit), m) },
      { lo: ROAD, up: PARK, name: 'road_park', make: (m, kit) => blendLand(baseTileFor(ROAD, kit), baseTileFor(PARK, kit), m) },
      { lo: ROAD, up: BLOCK, name: 'road_block', make: (m, kit) => blendLand(baseTileFor(ROAD, kit), baseTileFor(BLOCK, kit), m) },
      { lo: ROAD, up: BRIDGE, name: 'road_bridge', make: (m, kit) => blendLand(baseTileFor(ROAD, kit), baseTileFor(BRIDGE, kit), m) },
      { lo: PLAZA, up: PARK, name: 'plaza_park', make: (m, kit) => blendLand(baseTileFor(PLAZA, kit), baseTileFor(PARK, kit), m) },
      { lo: PLAZA, up: BLOCK, name: 'plaza_block', make: (m, kit) => blendLand(baseTileFor(PLAZA, kit), baseTileFor(BLOCK, kit), m) },
      { lo: PLAZA, up: BRIDGE, name: 'plaza_bridge', make: (m, kit) => blendLand(baseTileFor(PLAZA, kit), baseTileFor(BRIDGE, kit), m) },
      { lo: PARK, up: BLOCK, name: 'park_block', make: (m, kit) => blendLand(baseTileFor(PARK, kit), baseTileFor(BLOCK, kit), m) },
      { lo: BLOCK, up: BRIDGE, name: 'block_bridge', make: (m, kit) => blendLand(baseTileFor(BLOCK, kit), baseTileFor(BRIDGE, kit), m) },
    ],
    /** Clean 3/4-material corner composer (streets, blocks, plazas, quays, bridges meeting at one urban vertex). */
    composeTile({ nw, ne, sw, se }, kit) {
      const mats4 = [nw, ne, sw, se];
      // If any corner is CANAL, paint quay-water split cleanly using seaQuay mask so water/solid stays crisp
      if (mats4.includes(CANAL)) {
        const landMask = (nw !== CANAL ? 1 : 0) | (ne !== CANAL ? 2 : 0) | (sw !== CANAL ? 4 : 0) | (se !== CANAL ? 8 : 0);
        return seaQuay(paving, landMask, CODE);
      }
      const tiles4 = mats4.map((m) => baseTileFor(m, kit));
      const out = new Uint8Array(256);
      for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
        const q = (y < 8 ? 0 : 2) + (x < 8 ? 0 : 1);
        out[y * 16 + x] = tiles4[q][y * 16 + x];
      }
      return out;
    },
    pickBase(m, ids, i, j) {
      if (m === PARK) return ids[Math.floor(hash(i, j, 709) * ids.length)];
      return ids[0];
    },
    landPass(r, RW, RH, { landmarks, mats, sea }) {
      // Flip south-first raster `r` to top-down canvas `c` (y grows south), paint the metropolis, flip back.
      const N = RW * RH;
      const c = new Uint8Array(N);
      for (let y = 0; y < RH; y++) c.set(r.subarray((RH - 1 - y) * RW, (RH - y) * RW), y * RW);
      const stats = paintMetropolis(c, RW, RH, {
        sem,
        isWater: sea.isSeaCode,
        T,
        CODE,
        landmarks,
        spawns: ALL_SPAWNS,
        mats,
        MAT,
      });
      for (let y = 0; y < RH; y++) r.set(c.subarray(y * RW, (y + 1) * RW), (RH - 1 - y) * RW);
      return stats;
    },
    landmarks: {
      pack: 'assets/sprites/classic_s7-landmarks',
      spritePrefix: 'v8p_lm_s7_',
      window: 340,
      start: 56,
      clear: [24, 26],
      // Weave hero landmarks across left / right / centre so the skyline feels organic, and anchor harbour cranes on the west quay!
      xScore: (centreX, type, windowY) => {
        if (type === 'harbour_crane') return 0.8 * Math.abs(centreX - 38);
        const slot = Math.floor(windowY / 340) % 3;
        const target = [74, 196, 134][slot];
        return 0.45 * Math.abs(centreX - target);
      },
      rules: {
        domed_hall: { on: [BLOCK, PLAZA, QUAY], y: [220, 3550] },
        stadium: { on: [BLOCK, PLAZA, QUAY], y: [300, 3550] },
        clock_tower: { on: [BLOCK, PLAZA, QUAY], y: [80, 3550] },
        rail_terminus: { on: [BLOCK, PLAZA, QUAY], y: [300, 3550] },
        power_station: { on: [BLOCK, PLAZA, QUAY], y: [300, 3550] },
        cathedral_spire: { on: [BLOCK, PLAZA, QUAY], y: [200, 3550] },
        // Harbour crane straddles the west canal quay with its jib boom reaching out over the turquoise canal!
        harbour_crane: { on: [QUAY, CANAL, BLOCK, PLAZA, ROAD], landRows: 'centre', y: [2200, 4560] },
      },
      spawns: ALL_SPAWNS,
    },
  };
}
