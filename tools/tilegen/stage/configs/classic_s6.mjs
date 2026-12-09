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
import { readGroundSpawns } from '../landmarks.mjs';
import { loadStamps, placeStamps } from '../stamps.mjs';
import { CODE, distanceField, weaveA } from '../sea.mjs';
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
const OASES = [{ i: 13, j: 97, rx: 3.9, ry: 3.2, pr: 1.9 }, { i: 4.5, j: 255, rx: 3.6, ry: 3.1, pr: 1.8 }]; // f4: bigger pools (woven water reads)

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

  /**
   * f4: oasis pools get the pipeline's woven water at small scale and calm (weave A without crest ticks, static, in the
   * pool ramp: P0 troughs, P1/P2 strands, P3 lit dashes), a 2 px bank shadow on the north-west inner edge, a sunlit
   * lap line on the south-east inner edge, a dark wet-bank ring outside; the grass ring gets a lit north-west rim and a
   * short shade on the south-east. All codes stay land (solid): the pool is decorative water on desert cells.
   */
  /** Blur the clamped signed distance of mask `m` (box radius R0), re-threshold, flip pixels near the outline. */
  function smoothMask(r, W, H, m, R0, flipIn, flipOut) {
    const N = W * H;
    const dOut = distanceField(m, W, H), dInM = distanceField(m.map((v) => v ^ 1), W, H);
    const sd = new Float32Array(N);
    for (let p = 0; p < N; p++) sd[p] = m[p] ? Math.min(dInM[p], 6) : -Math.min(dOut[p], 6);
    const tmp = new Float32Array(N), bl = new Float32Array(N);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { let a = 0, n = 0; for (let k = -R0; k <= R0; k++) { const xx = x + k; if (xx >= 0 && xx < W) { a += sd[y * W + xx]; n++; } } tmp[y * W + x] = a / n; }
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { let a = 0, n = 0; for (let k = -R0; k <= R0; k++) { const yy = y + k; if (yy >= 0 && yy < H) { a += tmp[yy * W + x]; n++; } } bl[y * W + x] = a / n; }
    for (let p = 0; p < N; p++) {
      if (Math.abs(sd[p]) > 5) continue;
      const want = bl[p] > 0 ? 1 : 0;
      if (want === m[p]) continue;
      const c = want ? flipIn(r[p]) : flipOut(r[p]);
      if (c < 0) continue;
      r[p] = c; m[p] = want;
    }
  }

  /**
   * a5 (#9): Hardpan alkali flats had a repeating 16 px '+' diamond crosshatch grid.
   * 64 px periodic Voronoi desiccation plates (zero 16 px repeat, tight tile dedupe),
   * sunlit NW plate edges, and wind-blown sand wisps on the NW rim.
   */
  function hardpanPass(r, W, H) {
    const N = W * H;
    const isHp = (c) => c === H0 || c === H1 || c === H2 || c === H3;
    const m = new Uint8Array(N);
    for (let p = 0; p < N; p++) m[p] = isHp(r[p]) ? 1 : 0;
    smoothMask(r, W, H, m, 4, (c) => (sandSet.has(c) ? H2 : -1), (c) => (isHp(c) ? D4 : -1));
    const at = (x, R) => (x < 0 || x >= W || R < 0 || R >= H ? 0 : m[R * W + x]);
    const PER = 32, G = 3, CS = PER / G; // Round 3: 32 px period (10.7 px Voronoi plates, zero 16 px repeat, tight tile budget!)
    const seeds = [];
    for (let gy = 0; gy < G; gy++) for (let gx = 0; gx < G; gx++) {
      seeds.push([
        (gx + 0.16 + 0.68 * hash(gx, gy, 641)) * CS,
        (gy + 0.16 + 0.68 * hash(gx, gy, 642)) * CS,
        hash(gx, gy, 643),
      ]);
    }
    let n = 0;
    for (let R = 0; R < H; R++) for (let x = 0; x < W; x++) {
      const p = R * W + x;
      if (!m[p]) continue;
      const px = ((x % PER) + PER) % PER + 0.5, py = ((R % PER) + PER) % PER + 0.5;
      let d1 = 1e9, d2 = 1e9, v1 = 0, dx1 = 0, dy1 = 0;
      for (const [sx, sy, sv] of seeds) {
        let dx = px - sx; if (dx > PER / 2) dx -= PER; else if (dx < -PER / 2) dx += PER;
        let dy = py - sy; if (dy > PER / 2) dy -= PER; else if (dy < -PER / 2) dy += PER;
        const d = Math.hypot(dx, dy);
        if (d < d1) { d2 = d1; d1 = d; v1 = sv; dx1 = dx; dy1 = dy; }
        else if (d < d2) d2 = d;
      }
      const edge = d2 - d1;
      const borderSE = !at(x + 1, R) || !at(x, R - 1);
      let c;
      if (borderSE) c = H0;
      else if (edge < 0.85) c = H0;
      else if (edge < 1.7 && dx1 - dy1 < 0 && v1 > 0.35) c = H3;
      else c = v1 < 0.38 ? H1 : H2;
      r[p] = c;
      n++;
    }
    return n;
  }

  /**
   * f4/a5: rocky reg shelves read as flat brown pillows with '+' dots. Close into a low weathered bedrock shelf
   * with 64 px periodic strata ridges (tight tile dedupe), lit NW lip, shaded SE lip + 2 px drop.
   */
  function regPass(r, W, H) {
    const N = W * H;
    const isReg = (c) => c === R1 || c === R2 || c === R3;
    const m = new Uint8Array(N);
    for (let p = 0; p < N; p++) m[p] = isReg(r[p]) ? 1 : 0;
    const grown = distanceField(m, W, H).map((d) => (d <= 2 ? 1 : 0));
    const back = distanceField(grown.map((v) => v ^ 1), W, H);
    for (let p = 0; p < N; p++) if (!m[p] && back[p] > 2 && (sandSet.has(r[p]) || r[p] === H1)) { r[p] = R2; m[p] = 1; }
    smoothMask(r, W, H, m, 3, (c) => (sandSet.has(c) || c === H1 ? R2 : -1), (c) => (isReg(c) ? D4 : -1));
    const at = (x, R) => (x < 0 || x >= W || R < 0 || R >= H ? 0 : m[R * W + x]);
    const pNoise = (x, y, cell, salt) => {
      const xm = ((x % 32) + 32) % 32, ym = ((y % 32) + 32) % 32, g = 32 / cell;
      const fx = xm / cell, fy = ym / cell, x0 = Math.floor(fx) % g, y0 = Math.floor(fy) % g;
      const x1 = (x0 + 1) % g, y1 = (y0 + 1) % g, u = fx - Math.floor(fx), v = fy - Math.floor(fy);
      const su = u * u * (3 - 2 * u), sv = v * v * (3 - 2 * v);
      return (hash(x0, y0, salt) + (hash(x1, y0, salt) - hash(x0, y0, salt)) * su) * (1 - sv)
        + (hash(x0, y1, salt) + (hash(x1, y1, salt) - hash(x0, y1, salt)) * su) * sv;
    };
    const out = r.slice();
    let n = 0;
    for (let R = 0; R < H; R++) for (let x = 0; x < W; x++) {
      const p = R * W + x;
      if (m[p]) {
        const inner = at(x - 2, R) && at(x + 2, R) && at(x, R - 2) && at(x, R + 2);
        let c = R2;
        if (inner) {
          const n1 = pNoise(x, R, 16, 661);
          const n2 = pNoise(x + (R >> 1), R - (x >> 2), 8, 662);
          c = n1 > 0.62 ? R3 : n1 < 0.3 ? R1 : R2;
          if (Math.abs(n2 - 0.5) < 0.048 && n1 > 0.38) c = R1;
          else if (n2 > 0.72 && n1 > 0.55) c = H1;
        }
        if (!at(x - 1, R) || !at(x, R + 1)) c = H1;
        else if (!at(x - 1, R + 1) || !at(x - 2, R) || !at(x, R + 2)) c = R3;
        else if (!at(x + 1, R) || !at(x, R - 1)) c = R0;
        out[p] = c; n++;
      } else if (sandSet.has(r[p]) && (at(x - 1, R + 1) || at(x - 2, R + 2) || at(x - 1, R) || at(x, R + 1))) out[p] = sandShade.get(r[p]) ?? r[p];
    }
    r.set(out);
    return n;
  }

  function oasisPass(r, RW, RH) {
    const N = RW * RH;
    const poolSet = new Set([P0, P1, P2, P3, PG, M0]);
    const grassSet = new Set([G0, G1, G2, G3, G4]);
    // round the Wang stair-steps out of the oasis (grass + pool) and the pool outlines first
    const isO = (c) => grassSet.has(c) || poolSet.has(c);
    const oas = new Uint8Array(N);
    for (let p = 0; p < N; p++) oas[p] = isO(r[p]) ? 1 : 0;
    smoothMask(r, RW, RH, oas, 4, (c) => (sandSet.has(c) ? G2 : -1), (c) => (isO(c) ? D4 : -1));
    const pool = new Uint8Array(N);
    for (let p = 0; p < N; p++) if (poolSet.has(r[p]) && r[p] !== M0) pool[p] = 1;
    smoothMask(r, RW, RH, pool, 3, (c) => (grassSet.has(c) || c === M0 ? P1 : -1), (c) => (poolSet.has(c) ? G2 : -1));
    const dOut = distanceField(pool, RW, RH); // distance from a non-pool pixel to the pool
    const at = (x, R) => (x < 0 || x >= RW || R < 0 || R >= RH ? 0 : pool[R * RW + x]);
    const ROLE = { D0: P0, D1: P1, D2: P1, D3: P2, D4: P3, D5: P3 };
    const out = r.slice();
    let n = 0;
    for (let R = 0; R < RH; R++) for (let x = 0; x < RW; x++) {
      const p = R * RW + x;
      if (pool[p]) {
        // weave in top-down coordinates (y down); edge distances: north = R + k, west = x - k
        let c = ROLE[weaveA(((x % 48) + 48) % 48, ((RH - 1 - R) % 48 + 48) % 48, 0, -1)];
        const nN = !at(x, R + 1) ? 1 : !at(x, R + 2) ? 2 : 0, nW = !at(x - 1, R) ? 1 : !at(x - 2, R) ? 2 : 0;
        const nS = !at(x, R - 1), nE = !at(x + 1, R);
        if (nN || nW) c = P0; // bank shadow
        else if (nS || nE) c = hash(x >> 1, R >> 1, 611) < 0.7 ? PG : P3; // sunlit lap line
        else if (!at(x, R - 2) || !at(x + 2, R)) c = c === P0 ? P1 : P3;
        out[p] = c; n++;
        continue;
      }
      const d = dOut[p];
      if (d <= 1.5 && (grassSet.has(r[p]) || sandSet.has(r[p]) || r[p] === M0)) { out[p] = M0; continue; } // wet bank
      if (grassSet.has(r[p])) {
        const g = (xx, RR) => xx >= 0 && xx < RW && RR >= 0 && RR < RH && (grassSet.has(r[RR * RW + xx]) || poolSet.has(r[RR * RW + xx]));
        if (!g(x - 1, R) || !g(x, R + 1)) out[p] = G4; // lit rim facing the light
        else if (!g(x + 1, R) || !g(x, R - 1)) out[p] = G0; // shaded rim
      } else if (sandSet.has(r[p])) {
        const g = (xx, RR) => xx >= 0 && xx < RW && RR >= 0 && RR < RH && grassSet.has(r[RR * RW + xx]);
        if (g(x - 1, R + 1) || g(x - 2, R + 2) || g(x - 1, R) || g(x, R + 1)) out[p] = sandShade.get(r[p]) ?? r[p]; // 2 px shade of the scrub
      }
    }
    r.set(out);
    return n;
  }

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
      const oasis = oasisPass(r, RW, RH);
      const hardpan = hardpanPass(r, RW, RH);
      const reg = regPass(r, RW, RH);
      // a5 (#20): find wall-mounted turrets so ramparts form a clean recessed stone emplacement under them
      const spawns = readGroundSpawns(ROOT, { file: 'src/content/classic/classicStages6to10.ts', from: 'function buildStage6Events', to: 'function buildStage7Events' });
      const turretPads = spawns
        .filter((s) => /turret/.test(s.id))
        .map((s) => ({ x: Math.round(s.x) + 1, y: RH - 1 - (Math.round(s.y) + 8) }))
        .filter((p) => p.x >= 0 && p.x < RW && p.y >= 0 && p.y < RH && foot[p.y * RW + p.x]);
      // walls on the top-down canvas
      const c = new Uint8Array(N);
      for (let y = 0; y < RH; y++) c.set(r.subarray((RH - 1 - y) * RW, (RH - y) * RW), y * RW);
      const ws = paintWalls(c, RW, RH, foot, {
        style: WALL_STYLE, K, turretPads,
        T: { WK, F1, F2, F3, J, T0, T1, T2: L0, L0, L1, B, I0, I1, OX },
        floor: { R0, R1, R2, R3, W0, W1, W2, W3, paint: OX, mark: D6, shade: (v) => floorShade.get(v) ?? v },
        sand: { D3, D4, D5, D6 },
        isFree: (x, y) => { const v = c[y * RW + x]; return sandSet.has(v) || (v >= H0 && v <= H3) || (v >= R0 && v <= S1); },
        shade: (v) => sandShade.get(v) ?? v,
        wallShade: (v) => wallShade.get(v) ?? v,
      });
      for (let y = 0; y < RH; y++) r.set(c.subarray(y * RW, (y + 1) * RW), (RH - 1 - y) * RW);
      return { stamps: placed.length, oasis, hardpan, reg, walls: ws };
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
