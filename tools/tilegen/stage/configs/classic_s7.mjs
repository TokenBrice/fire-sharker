// Classic Stage 7 (METROPOLIS & CANAL, task t7 + q5 overhaul):
//   - Bold district-scale value masses per screen (macro/micro >= 1.1): wide sunlit limestone/concrete civic plazas
//     and bright superblock crowns contrasted against whole shadowed commercial districts, large dark-emerald urban
//     parks (PixelLab v2 Pro dark canopy kit), sunken dark rail freight yards, monumental towers casting 24-32 px
//     hard shadows, and the turquoise woven Grand Canal.
//   - Smooth SDF-chamfered NW->SE elevated Diagonal Expressway with ~80% less diagonal hatch & civilian vehicles.
//   - 100% of ground-unit spawns AND full eastward scroll_ground paths carved as streets/plazas/quays (zero tanks on roofs).
//   - Replaces the jet-like cathedral landmark with clearly civilian landmarks (civic_library, art_deco_tower,
//     waterfront_shed, moored cargo_barge & cargo_barge_timber) and breaks up the Grand Canal pier comb.
// Build: `node tools/tilegen/stage/build.mjs classic_s7 [--preview <dir>] [--check]`.
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { concreteSlab, quadUpper, seaQuay } from '../coded.mjs';
import { readGroundSpawns } from '../landmarks.mjs';
import { hash, readSemanticGrid } from '../lattice.mjs';
import { loadNb3BiomeTiles32, loadNb3BiomeTiles48, pickNb3Base32, pickNb3Base48 } from '../nb3_classic_biomes_build.mjs';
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

// Exact eastward drift (px) over a full 384-tick on-screen scroll_ground lifetime: 384 * moveSpeedFx / 256 (+ lead-in).
const MOVE_DRIFT_PX = {
  enemy_light_tank: 104,
  enemy_heavy_tank: 80,
  enemy_supply_convoy_truck: 80,
  truckConvoy: 80,
  enemy_infantry_squad: 56,
};

const SPACING_PX = { TIGHT: 16, LOOSE: 28 };

/** Read ALL ground AND sea spawns (with count/spacingTicks expansion & eastward drift) so zero units ever sit on roofs. */
function readAllStage7Spawns() {
  const out = [];
  const src = readFileSync(join(ROOT, SPAWNS_CFG.file), 'utf8');
  const s = src.slice(src.indexOf(SPAWNS_CFG.from), src.indexOf(SPAWNS_CFG.to));
  const COL_W = 270 / 20;
  for (const sp of readGroundSpawns(ROOT, SPAWNS_CFG)) {
    out.push({ ...sp, isGround: true, driftPx: MOVE_DRIFT_PX[sp.id] ?? 0 });
  }
  // Expand multi-unit ground formations `{ count: N, spacingTicks: LOOSE|TIGHT|num }` (SCROLL_BASE_FX = 256 -> 1 px/tick).
  for (const m of s.matchAll(/\.ground\(R\((\d+)\),\s*'([a-z_]+)',\s*C\((\d+)\),\s*\{([^}]+)\}\)/g)) {
    const baseY = Number(m[1]) * 16 + 8;
    const id = m[2];
    const baseX = (Number(m[3]) + 0.5) * COL_W;
    const opts = m[4];
    const cntM = opts.match(/count:\s*(\d+)/);
    const spM = opts.match(/spacingTicks:\s*(LOOSE|TIGHT|\d+)/);
    const stepM = opts.match(/xStepBps:\s*(-?[\d_]+)/);
    const count = cntM ? Number(cntM[1]) : 1;
    const spacing = spM ? (SPACING_PX[spM[1]] ?? Number(spM[1])) : 0;
    const xStepPx = stepM ? (Number(stepM[1].replace(/_/g, '')) / 10_000) * 270 : 0;
    for (let k = 1; k < count; k++) {
      out.push({
        id,
        x: Math.max(8, Math.min(262, baseX + k * xStepPx)),
        y: baseY + k * spacing,
        isGround: true,
        driftPx: MOVE_DRIFT_PX[id] ?? 0,
      });
    }
  }
  for (const m of s.matchAll(/\.sea\(R\((\d+)\), '([a-z_]+)', C\((\d+)\)/g)) {
    out.push({ id: m[2], x: (Number(m[3]) + 0.5) * COL_W, y: Number(m[1]) * 16 + 8, isGround: false, driftPx: 0 });
  }
  for (const m of s.matchAll(/\.(cruiser|seaConvoy|truckConvoy)\(R\((\d+)\), C\((\d+)\)/g)) {
    const isGround = m[1] === 'truckConvoy';
    out.push({ id: m[1], x: (Number(m[3]) + 0.5) * COL_W, y: Number(m[2]) * 16 + 8, isGround, driftPx: MOVE_DRIFT_PX[m[1]] ?? 0 });
  }
  for (const m of s.matchAll(/\.(ground|sea)\(([\d_]+), '([a-z_]+)', C\((\d+)\)/g)) {
    const isGround = m[1] === 'ground';
    out.push({
      id: m[3],
      x: (Number(m[4]) + 0.5) * COL_W,
      y: Number(m[2].replace(/_/g, '')) + 360,
      isGround,
      driftPx: isGround ? (MOVE_DRIFT_PX[m[3]] ?? 0) : 0,
    });
  }
  return out;
}
const ALL_SPAWNS = readAllStage7Spawns();

// Landmark keep-out points: every spawn plus points sampled along every moving ground unit's eastward travel path!
const LANDMARK_OBSTACLES = [];
for (const sp of ALL_SPAWNS) {
  LANDMARK_OBSTACLES.push(sp);
  if (sp.isGround && sp.driftPx > 0) {
    for (let dx = 20; dx <= sp.driftPx; dx += 24) {
      LANDMARK_OBSTACLES.push({ id: `${sp.id}_path`, x: Math.min(266, sp.x + dx), y: sp.y });
    }
  }
}

// Large dark lush urban park masses (deep emerald PixelLab tree canopies) placed cleanly away from canals & tank lanes.
// Vertex coordinates: i in [0..17], j in [0..288].
const PARKS = [
  { i0: 1, i1: 7, j0: 17, j1: 23 },    // Opening Civic Park (start screen dark green mass!)
  { i0: 10, i1: 16, j0: 59, j1: 67 },  // Midtown North Arboretum
  { i0: 1, i1: 7, j0: 81, j1: 88 },    // West Boulevard Woodland Park
  { i0: 10, i1: 16, j0: 128, j1: 134 }, // Downtown Botanical Gardens
  { i0: 2, i1: 8, j0: 164, j1: 172 },  // Inner City Grove Park
  { i0: 2, i1: 9, j0: 204, j1: 211 },  // Canal Approach Esplanade Park
];

const inPark = (i, j) => PARKS.some((p) => i >= p.i0 && i <= p.i1 && j >= p.j0 && j <= p.j1);
const inParkCore = (i, j) => PARKS.some((p) => i >= p.i0 + 1 && i <= p.i1 - 1 && j >= p.j0 + 1 && j <= p.j1 - 1);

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

  const blendLand = (loTile, upTile, mask) => {
    const out = loTile.slice();
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
      if (quadUpper(mask, x, y, 1)) out[y * 16 + x] = upTile[y * 16 + x];
    }
    return out;
  };

  const solid = (code) => new Uint8Array(256).fill(code);

  // NB3 seamless urban metropolis textures: 48x48 park meadow & dark-emerald canopy + 32x32 twilight slate tarmac/plaza
  const nb3ParkGrass = loadNb3BiomeTiles48(ROOT, 'nb3_classic_alpine_grass.png', [GR1, GR2, GR3, GR4], { prefix: 'nb3_s7_park_grass', toneMap: [0, 1, 2, 2] });
  const nb3ParkTree = loadNb3BiomeTiles48(ROOT, 'nb3_classic_pine_canopy.png', [GR0, GR1, GR2, GR3, GR4], { prefix: 'nb3_s7_park_tree', toneMap: [0, 1, 2, 3, 4] });
  const nb3RoadSlate = loadNb3BiomeTiles32(ROOT, 'nb3_classic_urban_slate.png', [ST0, ST1], { prefix: 'nb3_s7_road', toneMap: [0, 0, 1, 1, 1] });
  const nb3PlazaSlate = loadNb3BiomeTiles32(ROOT, 'nb3_classic_urban_slate.png', [PL0, PL1], { prefix: 'nb3_s7_plaza', toneMap: [0, 1, 1, 1, 1] });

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
      generator: 'tools/tilegen/stage@1 (classic_s7 metropolis, q5)',
      sources: (weave) => [
        'assets/tiles/classic_s7/kit.png (PixelLab v2 Pro dark urban park grass & tree canopy Wang set, cleaned)',
        'tools/tilegen/stage/coded.mjs (quay & rectilinear exact geometry)',
        'tools/artgen/stages/classic_s7_city.mjs (district-scale metropolis value masses, chamfered viaduct, varied pier)',
        `tools/tilegen/stage/sea.mjs (turquoise canal weave ${weave})`,
      ],
    },
    kit: {
      index: 'assets/tiles/classic_s7/kit.json',
    },
    water: {
      material: CANAL,
      roles: rolesFromRamp(S),
      weave: 'nb3_ocean',
      beach: { isSand: () => false, fill: CN2, wet: [CN0, CN1] },
      hardEdgeTiles: /^(canal_quay|canal_bridge|quay|bridge|road|plaza|park|block|compose_)/,
      coast: { darkT: 0.72, reefT: 0.99 },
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
      if (wd === 1) return QUAY;
      if (k === K_ROAD_V || k === K_ROAD_H) return ROAD;
      if (k === K_BLOCK) return BLOCK;
      if (j < 214 && wd >= 2 && inPark(i, j)) {
        // Dense lush tree canopy clusters filling ~75% of park interiors for bold dark-green masses!
        if (inParkCore(i, j) && hash(i, j, 719) < 0.76) return PARK_TREE;
        return PARK;
      }
      return j >= 214 ? QUAY : PLAZA;
    },
    repair(a, b) {
      if (b === CANAL && a !== QUAY && a !== BRIDGE) return QUAY;
      if (a === PARK_TREE && b !== PARK && b !== PARK_TREE) return PARK;
      return undefined;
    },
    bases: (kit) => ({
      [CANAL]: [['canal', solid(CODE.DEEP)]],
      [QUAY]: [['quay_v0', concreteSlab(paving, 0, true, true)]],
      [ROAD]: nb3RoadSlate.tiles,
      [PLAZA]: nb3PlazaSlate.tiles,
      [PARK]: nb3ParkGrass.tiles,
      [PARK_TREE]: nb3ParkTree.tiles,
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
    composeTile({ nw, ne, sw, se }, kit) {
      const mats4 = [nw, ne, sw, se];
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
      if (m === PARK || m === PARK_TREE) return pickNb3Base48(ids, i, j);
      if (m === ROAD || m === PLAZA) return pickNb3Base32(ids, i, j);
      return ids[0];
    },
    landPass(r, RW, RH, { landmarks, mats, sea }) {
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
      // Apply NB3 twilight slate tarmac & dressed stone patina onto bare interior road/plaza pixels:
      // 32x32 toroidal on pure road/plaza tiles (4 phases) and 16x16 NB3 slice on mixed edge/shadow tiles (1 phase)
      // so every road & plaza shows weathered NB3 brushwork while staying strictly under the 2 MB stage RAM cap!
      const snap = c.slice();
      const road16 = nb3RoadSlate.tiles[0][1];
      const plaza16 = nb3PlazaSlate.tiles[0][1];
      const rowsT = RH / 16;
      const colsT = RW / 16;
      for (let tr = 0; tr < rowsT; tr++) {
        const y0 = tr * 16;
        for (let tc = 0; tc < colsT; tc++) {
          const x0 = tc * 16;
          let pureRoad = true;
          let purePlaza = true;
          for (let ly = 0; ly < 16 && (pureRoad || purePlaza); ly++) {
            const off = (y0 + ly) * RW + x0;
            for (let lx = 0; lx < 16; lx++) {
              const v = snap[off + lx];
              if (v !== ST1) pureRoad = false;
              if (v !== PL1) purePlaza = false;
            }
          }
          for (let ly = 0; ly < 16; ly++) {
            const y = y0 + ly;
            if (y <= 0 || y >= RH - 1) continue;
            for (let lx = 0; lx < 16; lx++) {
              const x = x0 + lx;
              if (x <= 0 || x >= RW - 1) continue;
              const p = y * RW + x;
              const v = snap[p];
              if (v === ST1) {
                if (snap[p - 1] === ST1 && snap[p + 1] === ST1 && snap[p - RW] === ST1 && snap[p + RW] === ST1) {
                  c[p] = pureRoad ? nb3RoadSlate.sampleCanvas(x, y, RH) : road16[(ly << 4) | lx];
                }
              } else if (v === PL1) {
                if (snap[p - 1] === PL1 && snap[p + 1] === PL1 && snap[p - RW] === PL1 && snap[p + RW] === PL1) {
                  c[p] = purePlaza ? nb3PlazaSlate.sampleCanvas(x, y, RH) : plaza16[(ly << 4) | lx];
                }
              }
            }
          }
        }
      }
      for (let y = 0; y < RH; y++) r.set(c.subarray(y * RW, (y + 1) * RW), (RH - 1 - y) * RW);
      return stats;
    },
    landmarks: {
      pack: 'assets/sprites/classic_s7-landmarks',
      spritePrefix: 'v8p_lm_s7_',
      window: 340,
      start: 56,
      clear: [22, 24],
      xScore: (centreX, type, windowY) => {
        if (type === 'harbour_crane') return 0.9 * Math.abs(centreX - 38);
        if (type === 'cargo_barge') return 0.95 * Math.abs(centreX - 62);
        if (type === 'cargo_barge_timber') return 0.95 * Math.abs(centreX - 134);
        if (type === 'waterfront_shed') return 0.8 * Math.abs(centreX - 196);
        const slot = Math.floor(windowY / 340) % 3;
        const target = [74, 194, 134][slot];
        return 0.45 * Math.abs(centreX - target);
      },
      rules: {
        clock_tower: { on: [BLOCK, PLAZA, QUAY], y: [80, 3450] },
        civic_library: { on: [BLOCK, PLAZA, QUAY], y: [180, 3450] },
        art_deco_tower: { on: [BLOCK, PLAZA, QUAY], y: [260, 3450] },
        domed_hall: { on: [BLOCK, PLAZA, QUAY], y: [240, 3450] },
        stadium: { on: [BLOCK, PLAZA, QUAY], y: [300, 3450] },
        rail_terminus: { on: [BLOCK, PLAZA, QUAY], y: [300, 3450] },
        power_station: { on: [BLOCK, PLAZA, QUAY], y: [300, 3450] },
        waterfront_shed: { on: [BLOCK, PLAZA, QUAY], y: [2400, 4520] },
        harbour_crane: { on: [QUAY, CANAL, BLOCK, PLAZA, ROAD], landRows: 'centre', y: [2200, 4560] },
        cargo_barge: { on: [CANAL], sea: true, seaClear: 2, y: [3550, 4560] },
        cargo_barge_timber: { on: [CANAL], sea: true, seaClear: 2, y: [3800, 4560] },
      },
      spawns: LANDMARK_OBSTACLES,
    },
  };
}
