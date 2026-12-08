// Classic Stage 6 (DUNES & TRENCH MAZE, v0.8 wave 3 task w6). The semantic grid has two land kinds only: desert
// ('m', kind 12) and fortress wall ('q', kind 16), and no water. Everything else is derived here:
// - desert: kit sand bases with hard-pan flats, rocky reg shelves, two dry wadi channels and two rare oases (grass
//   ring + pool) from the k6 PixelLab Wang sets; big crescent dune stamps (assets/tiles/classic_s6/dunes.*, wind from
//   the north-west) placed by the stamp layer (../stamps.mjs) on open sand;
// - walls: WALL vertices are a sand placeholder in the tile pass; `landPass` paints the coded rampart system
//   (tools/artgen/stages/classic_s6_walls.mjs) over their footprint on the whole-stage raster: lit glacis, deep
//   shadow faces, crenellated parapets, towers, buttresses, gatehouses, sunken courts, 9-13 px cast shadows, drifts.
// Regenerate: `node tools/tilegen/stage/build.mjs classic_s6` (`--check` asserts byte-identical output).
import { readSemanticGrid, smoothKinds, valueNoise, hash } from '../lattice.mjs';
import { loadStamps, placeStamps } from '../stamps.mjs';
import { CODE } from '../sea.mjs';
import { ORIGIN_X, ORIGIN_Y, TILE } from '../../../../src/render/terrain/stageTiles/geometry.ts';
import { paintWalls } from '../../../artgen/stages/classic_s6_walls.mjs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');

export const stage = 'classic_s6';
export const palette = { file: 'assets/palettes/classic_s6.json', order: ['sand', 'ground', 'oasis', 'walls', 'well'] };

/** Lattice materials (ids = index). WELL is the (unused) water material; NEAR is sand next to a wall (no set-pieces). */
export const materials = ['WELL', 'SAND', 'NEAR', 'HARDPAN', 'REG', 'WADI', 'GRASS', 'POOL', 'WALL'];
const [WELL, SAND, NEAR, HARDPAN, REG, WADI, GRASS, POOL, WALL] = materials.map((_, i) => i);

const K_DESERT = 12;
const K_WALL = 16;
const SEMANTIC = { classOf: (k) => (k === K_WALL ? K_WALL : K_DESERT), defaultClass: K_DESERT };
/** Wall style candidate (w6 review): A battered glacis, B elevated 3/4 south face. */
const WALL_STYLE = process.env.S6_WALL_STYLE ?? 'B';

// Vertex-space features (i: 0..17 columns, j: stage rows). Wadis: sinuous dry channels across the open dunes.
const WADIS = [
  { j0: 42, j1: 80, at: (j) => 3 + (j - 42) * 0.26 + 2.2 * Math.sin(j / 5.5) },
  { j0: 236, j1: 266, at: (j) => 14 - (j - 236) * 0.3 + 1.8 * Math.sin(j / 4.5) },
];
/** Oases: grass ring (rx, ry) round a pool (pr). */
const OASES = [{ i: 13, j: 97, rx: 3.3, ry: 2.7, pr: 1.25 }, { i: 4.5, j: 255, rx: 3, ry: 2.6, pr: 1.15 }];

export function define({ P }) {
  const { K } = P;
  const D = P.ramps.sand, G = P.ramps.ground, O = P.ramps.oasis, Wc = P.ramps.walls;
  const [D0, D1, D2, D3, D4, D5, D6, D7, H0, H1, H2, H3] = D;
  const [R0, R1, R2, R3, W0, W1, W2, W3, S0, S1] = G;
  const [G0, G1, G2, G3, G4, M0, P0, P1, P2, P3, PG] = O;
  const [WK, F1, F2, F3, J, T0, T1, L0, L1, B, I0, I1, OX] = Wc;
  const WELLC = P.ramps.well[0];

  // kind lattice (same smoothing the assembler uses) -> Chebyshev vertex distance to the nearest wall vertex
  const sem = readSemanticGrid(join(ROOT, 'src/content/classic/classicTilemaps.ts'), stage);
  const kinds = smoothKinds(sem, SEMANTIC);
  const wallDist = (i, j) => {
    let best = 9;
    for (let dj = -4; dj <= 4; dj++) for (let di = -4; di <= 4; di++) if (kinds.get(i + di, j + dj) === K_WALL) best = Math.min(best, Math.max(Math.abs(di), Math.abs(dj)));
    return best;
  };

  const sandShade = new Map([[D7, D1], [D6, D1], [D5, D1], [D4, D1], [D3, D1], [D2, D0], [D1, D0], [D0, D0],
    [H3, H0], [H2, H0], [H1, H0], [H0, R1], [R3, R1], [R2, R0], [R1, R0], [R0, R0], [W3, W0], [W2, W0], [W1, W0], [W0, W0],
    [S1, S0], [S0, R0], [G4, G1], [G3, G0], [G2, G0], [G1, G0], [G0, G0], [M0, M0], [P3, P0], [P2, P0], [P1, P0], [P0, P0], [PG, P1]]);
  const floorShade = new Map([[W1, W0], [W2, W0], [R2, R1], [R1, R0], [R0, R0], [OX, W0], [D6, W2]]);
  const wallShade = new Map([[L1, T1], [L0, T0], [T1, J], [T0, J], [J, F3], [B, F3], [F3, F2]]);
  const sandSet = new Set([D0, D1, D2, D3, D4, D5, D6, D7]);
  const stampable = new Set([D3, D4, D5]);
  // the k6 reg is near-black rubble: lift it one step so it reads as a warm rocky shelf, not a hole
  const REG_LIFT = new Map([[R0, R1], [R1, R2], [R2, R3], [R3, H1]]);
  const liftReg = (t) => t.map((c) => REG_LIFT.get(c) ?? c);

  return {
    water: {
      material: WELL,
      // no open water on this stage: every sea role is the reserved well code, which no land tile uses
      roles: Object.fromEntries(['SH', 'D0', 'D1', 'D2', 'D3', 'D4', 'D5', 'H0', 'H1', 'H2', 'F0', 'F1'].map((r) => [r, WELLC])),
      weave: 'A',
      beach: { isSand: (c) => sandSet.has(c), fill: D4, wet: [D2, D3] },
    },
    semantic: SEMANTIC,
    kit: { index: 'assets/tiles/classic_s6/kit.json', nearest: true },
    material(ctx) {
      const { i, j, k } = ctx;
      if (k === K_WALL) return WALL;
      const wd = wallDist(i, j);
      if (wd === 1) return NEAR;
      for (const o of OASES) {
        const e = ((i - o.i) / o.rx) ** 2 + ((j - o.j) / o.ry) ** 2 + 0.12 * Math.sin(i * 1.7 + j * 1.3);
        if (Math.hypot((i - o.i) / o.pr, (j - o.j) / (o.pr * 0.85)) <= 1) return POOL;
        if (e <= 1) return GRASS;
      }
      if (wd >= 2 && WADIS.some((w) => j >= w.j0 && j <= w.j1 && Math.abs(i - w.at(j)) < 1.05)) return WADI;
      if (wd >= 3 && valueNoise(i, j, 7, 21) < 0.16) return HARDPAN;
      if (wd >= 2 && valueNoise(i + 40, j, 5, 22) > 0.84) return REG;
      return SAND;
    },
    repair(a, b) {
      if (a === POOL && b !== GRASS) return GRASS;
      if (a === GRASS && b !== POOL && b !== SAND) return SAND;
      if ((a === HARDPAN || a === REG || a === WADI) && b !== SAND) return SAND;
      return undefined;
    },
    bases: (kit) => {
      const ids = (m) => kit.bases(m).map((id) => [id, kit.tile(id)]);
      const sand = ids('sand');
      return {
        [WELL]: [['well', new Uint8Array(256).fill(CODE.DEEP)]],
        [SAND]: sand,
        [NEAR]: sand,
        [WALL]: [sand[0]],
        [HARDPAN]: ids('hardpan'),
        [REG]: ids('reg').map(([n, t]) => [n, liftReg(t)]),
        [WADI]: ids('wadi'),
        [GRASS]: ids('grass'),
        [POOL]: ids('pool').map(([n, t]) => [n, t.map((c) => (c === PG ? P3 : c))]),
      };
    },
    transitions: [
      { lo: SAND, up: NEAR, name: 'sand_near', make: (m, kit) => kit.tile('sand_v0') },
      { lo: NEAR, up: WALL, name: 'near_wall', make: (m, kit) => kit.tile('sand_v0') },
      { lo: SAND, up: WALL, name: 'sand_wall', make: (m, kit) => kit.tile('sand_v0') },
      { lo: SAND, up: HARDPAN, name: 'sand_hardpan', make: (m, kit) => kit.wang('sand_hardpan', m) },
      { lo: SAND, up: REG, name: 'sand_reg', make: (m, kit) => liftReg(kit.wang('sand_reg', m)) },
      { lo: WADI, up: SAND, name: 'wadi_sand', make: (m, kit) => kit.wang('wadi_sand', m) },
      { lo: SAND, up: GRASS, name: 'sand_grass', make: (m, kit) => kit.wang('sand_grass', m) },
      { lo: POOL, up: GRASS, name: 'pool_grass', make: (m, kit) => kit.wang('pool_grass', m).map((c) => (c === PG ? P3 : c)) },
    ],
    pickBase(m, ids, i, j) {
      if (m === SAND || m === NEAR || m === WALL) return ids[hash(i >> 1, j >> 1, 46) < 0.7 ? 0 : Math.floor(hash(i, j, 47) * ids.length)];
      return ids[Math.floor(hash(i, j, 40 + m) * ids.length)];
    },
    landPass(r, RW, RH, { landmarks, mats }) {
      // top-down canvas (y = RH - 1 - R); raster px x is logical x + 1
      const N = RW * RH;
      const foot = new Uint8Array(N);
      for (let y = 0; y < RH; y++) {
        const R = RH - 1 - y, wy = R - 8;
        const j = Math.round((wy - ORIGIN_Y) / TILE);
        for (let x = 0; x < RW; x++) if (mats.get(Math.round((x - 1 - ORIGIN_X) / TILE), j) === WALL) foot[y * RW + x] = 1;
      }
      // keep-out for stamps: wall footprint grown by 18 px (towers, shadows, drifts), landmarks + their shadows
      const near = new Uint8Array(N);
      {
        const d = new Uint16Array(N).fill(999);
        for (let p = 0; p < N; p++) if (foot[p]) d[p] = 0;
        for (let y = 0; y < RH; y++) for (let x = 0; x < RW; x++) { const p = y * RW + x; if (x) d[p] = Math.min(d[p], d[p - 1] + 1); if (y) d[p] = Math.min(d[p], d[p - RW] + 1); }
        for (let y = RH - 1; y >= 0; y--) for (let x = RW - 1; x >= 0; x--) { const p = y * RW + x; if (x < RW - 1) d[p] = Math.min(d[p], d[p + 1] + 1); if (y < RH - 1) d[p] = Math.min(d[p], d[p + RW] + 1); }
        for (let p = 0; p < N; p++) near[p] = d[p] <= 18 ? 1 : 0;
      }
      const lmBoxes = landmarks.map((l) => ({ x0: l.x + 1 - 6, x1: l.x + 1 + l.w + 10, y0: l.y - l.h + 8 - 12, y1: l.y + 8 + 6 }));
      const stamps = loadStamps(ROOT, 'assets/tiles/classic_s6/dunes.json', P);
      const byId = Object.fromEntries(stamps.map((s) => [s.id, s]));
      const choice = ['dune_barchan_m', 'dune_ridge_l', 'dune_barchan_s', 'dune_ridge_m', 'dune_barchan_l', 'dune_ridge_s', 'dune_ridge_flat', 'dune_barchan_xl'];
      const placed = placeStamps(r, RW, RH, {
        cell: [90, 96], jitter: 34, tries: 8, margin: 4, salt: 600, avoid: lmBoxes,
        pick: (i, j) => (hash(i, j, 601) < 0.3 ? null : byId[choice[Math.floor(hash(i, j, 602) * choice.length)]]),
        canStamp: (code, x, R) => stampable.has(code) && !near[(RH - 1 - R) * RW + x],
      });
      // walls on the top-down canvas
      const c = new Uint8Array(N);
      for (let y = 0; y < RH; y++) c.set(r.subarray((RH - 1 - y) * RW, (RH - y) * RW), y * RW);
      const ws = paintWalls(c, RW, RH, foot, {
        style: WALL_STYLE, K,
        T: { WK, F1, F2, F3, J, T0, T1, T2: L0, L0, L1, B, I0, I1, OX },
        floor: { R0, R1, R2, R3, W0, W1, W2, W3, paint: OX, mark: D6, shade: (v) => floorShade.get(v) ?? v },
        sand: { D3, D4, D5, D6 },
        isFree: (x, y) => { const v = c[y * RW + x]; return sandSet.has(v) || (v >= H0 && v <= H3) || (v >= R0 && v <= S1); },
        shade: (v) => sandShade.get(v) ?? v,
        wallShade: (v) => wallShade.get(v) ?? v,
      });
      for (let y = 0; y < RH; y++) r.set(c.subarray(y * RW, (y + 1) * RW), (RH - 1 - y) * RW);
      return { stamps: placed.length, walls: ws };
    },
    landmarks: {
      pack: 'assets/sprites/classic_s6-landmarks',
      spritePrefix: 'v8p_lm_',
      rules: {
        s6_radar_bastion: { on: [SAND, HARDPAN, REG] },
        s6_watchtower: { on: [SAND, HARDPAN, REG] },
        s6_obelisk: { on: [SAND, HARDPAN] },
        s6_supply_dump: { on: [SAND, HARDPAN] },
        s6_wreck: { on: [SAND, HARDPAN] },
        s6_tents: { on: [SAND, GRASS, HARDPAN] },
        s6_well: { on: [SAND, GRASS] },
      },
      spawns: { file: 'src/content/classic/classicStages6to10.ts', from: 'function buildStage6Events', to: 'function buildStage7Events' },
    },
  };
}
