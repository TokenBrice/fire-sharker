// Classic Stage 9 (GLACIER & PIPELINES, "Glacier Pipe"; task w9). A bright calm snow shelf crossed by dark glacier
// gorges, rock outcrops and rust pipelines, built from the k9 kit (assets/tiles/classic_s9/kit.{png,json}: snow, bare
// ice, rock, concrete bases and Wang sets, sastrugi and crevasse blocks) plus coded passes on the stage raster.
//
// The semantic grid (classicTilemaps.ts) of this stage holds no water at all: n = ICE_SHEET (13), i = CLIFF (8),
// u = CHASM (20), y = PIPELINE (24). Every kind is solid ground for the sim (ground units spawn on chasm cells), so
// the visual layer keeps every cell solid (stageTiles.test.ts: 100% water/solid agreement) and reads them as:
//   n  snow shelf: calm snow, sastrugi fields, bare-ice lakes with crevasses (low-frequency noise, away from pipes);
//   u  glacier gorge: deep blue ice floor with crevasses, a shaded north wall face, a long cast shadow under the north
//      rim and a bright lit lip on the south rim (the dark mass of the stage);
//   i  rock outcrops (nunataks) with a lit rim and a hard shadow on the snow (small specks stay snow);
//   y  pipelines: 1-3 cell wide runs become continuous pipe runs (elbows, tees, caps, valves, trestles, flanges, cast
//      shadows) drawn by a height-field painter on the raster; 4 x 4+ cell blocks become concrete pads.
// The sea is bound to the stage's fjord ramp but never painted (no semantic water).
// Build: `node tools/tilegen/stage/build.mjs classic_s9 [--check] [--preview <dir>]`.
import { readFileSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readPng } from '../../../gfx/png.mjs';
import { CODE, distanceField, rolesFromRamp } from '../sea.mjs';
import { hash, readSemanticGrid, valueNoise } from '../lattice.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');

export const stage = 'classic_s9';
export const palette = { file: 'assets/palettes/classic_s9.json', order: ['water', 'ice', 'ground', 'pipeline', 'snowfx', 'pipecap'] }; // f4: + snowfx, pipecap

/** Lattice materials (ids = index). WATER is never used by this stage's grid (no semantic water). */
export const materials = ['WATER', 'SNOW', 'ICE', 'GORGE', 'ROCK', 'CONC'];
const [WATER, SNOW, ICE, GORGE, ROCK, CONC] = materials.map((_, i) => i);

const K_ICE_SHEET = 13, K_CLIFF = 8, K_CHASM = 20, K_PIPE = 24;
const COL_W = 270 / 20;

// ── Semantic analysis (pads, pipe network, spawns) ─────────────────────────────────────────────────────────────────
const SEM = readSemanticGrid(join(ROOT, 'src/content/classic/classicTilemaps.ts'), stage);
const ROWS = SEM.length;
const kindAt = (r, c) => (r < 0 || r >= ROWS || c < 0 || c >= 20 ? -1 : SEM[r][c]);
const isY = (r, c) => kindAt(r, c) === K_PIPE;

/** Size of the 4-connected component of same-kind cells through each cell (chasm specks and lone cliffs are small). */
const COMP = SEM.map((row) => row.map(() => 0));
for (let r0 = 0; r0 < ROWS; r0++) for (let c0 = 0; c0 < 20; c0++) {
  if (COMP[r0][c0]) continue;
  const k = SEM[r0][c0], cells = [[r0, c0]], seen = new Set([r0 * 32 + c0]);
  for (let n = 0; n < cells.length; n++) {
    const [r, c] = cells[n];
    for (const [dr, dc] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const rr = r + dr, cc = c + dc;
      if (kindAt(rr, cc) === k && !seen.has(rr * 32 + cc)) { seen.add(rr * 32 + cc); cells.push([rr, cc]); }
    }
  }
  for (const [r, c] of cells) COMP[r][c] = cells.length;
}
/** Chasm components below this many cells read as bare-ice lakes, cliff components below it stay snow. */
const MIN_GORGE = 5, MIN_ROCK = 5; // p3: bold continuous chasms and basalt ridges without small specks

/** Share of non-ice-sheet cells in a ~1 screen window (r +-8 rows, c +-6 cols): open stretches get more lakes. */
const BUSY = SEM.map((row, r) => row.map((_, c) => {
  let n = 0, t = 0;
  for (let y = r - 8; y <= r + 8; y++) for (let x = c - 6; x <= c + 6; x++) { const k = kindAt(Math.max(0, Math.min(ROWS - 1, y)), Math.max(0, Math.min(19, x))); t++; if (k !== K_ICE_SHEET) n++; }
  return n / t;
}));

/** Pad cells: pipeline cells inside a fully-pipeline window of at least 4 x 4 cells (concrete pads). */
const PAD = SEM.map((row) => row.map(() => false));
for (let r = 0; r + 4 <= ROWS; r++) for (let c = 0; c + 4 <= 20; c++) {
  let full = true;
  for (let y = r; y < r + 4 && full; y++) for (let x = c; x < c + 4 && full; x++) full = isY(y, x);
  if (full) for (let y = r; y < r + 4; y++) for (let x = c; x < c + 4; x++) PAD[y][x] = true;
}
const isPad = (r, c) => r >= 0 && r < ROWS && c >= 0 && c < 20 && PAD[r][c];
const isPipe = (r, c) => isY(r, c) && !isPad(r, c);

/** Run of pipe cells through (r, c) along an axis: { len, start, end }. */
function run(r, c, dr, dc) {
  let a = 0, b = 0;
  while (isPipe(r - (a + 1) * dr, c - (a + 1) * dc)) a++;
  while (isPipe(r + (b + 1) * dr, c + (b + 1) * dc)) b++;
  return { len: a + b + 1, atEnd: a === 0 || b === 0 };
}
/** Interior of a long (>= 3) run across the given axis: such cells never get rungs to a parallel neighbour. */
const interiorAcross = (r, c, horiz) => { const q = horiz ? run(r, c, 1, 0) : run(r, c, 0, 1); return q.len >= 3 && !q.atEnd; };
/** Raster coordinates of a cell centre (raster x = field x + 1, raster row R = worldY + 8). */
const cellXY = (r, c) => [(c + 0.5) * COL_W + 1, r * 16 + 16];

/** Pipe graph: nodes = pipe cells, edges between 4-neighbours that belong to one run (see `interiorAcross`). */
function buildPipeGraph() {
  const nodes = new Map();
  const key = (r, c) => r * 32 + c;
  const node = (r, c) => {
    const k = key(r, c);
    if (!nodes.has(k)) nodes.set(k, { r, c, x: cellXY(r, c)[0], R: cellXY(r, c)[1], nb: [], pad: false });
    return nodes.get(k);
  };
  const edges = [];
  for (let r = 0; r < ROWS; r++) for (let c = 0; c < 20; c++) {
    if (!isPipe(r, c)) continue;
    node(r, c);
    for (const [dr, dc] of [[0, 1], [1, 0]]) {
      const r2 = r + dr, c2 = c + dc, horiz = dc === 1;
      if (isPipe(r2, c2)) {
        const long = (horiz ? run(r, c, 0, 1) : run(r, c, 1, 0)).len >= 5;
        if (!long && interiorAcross(r, c, horiz) && interiorAcross(r2, c2, horiz)) continue;
        edges.push([node(r, c), node(r2, c2)]);
      }
    }
    // pipes run onto adjacent pads (to the pad cell's centre)
    for (const [dr, dc] of [[0, 1], [1, 0], [0, -1], [-1, 0]]) {
      if (!isPad(r + dr, c + dc)) continue;
      const p = node(r + dr, c + dc);
      p.pad = true;
      edges.push([node(r, c), p]);
    }
  }
  for (const [a, b] of edges) { a.nb.push(b); b.nb.push(a); }
  return { nodes: [...nodes.values()], edges };
}
const PIPES = buildPipeGraph();

/** Ground spawns of Stage 9 (`k.<kind>(R(row), ['enemy_id',] C(col))`), worldY = row * 16 + 8 (landmarks keep clear). */
function stage9Spawns() {
  const src = readFileSync(join(ROOT, 'src/content/classic/classicStages6to10.ts'), 'utf8');
  const s = src.slice(src.indexOf('function buildStage9Events'), src.indexOf('function buildStage10Events'));
  return [...s.matchAll(/k\.(\w+)\(R\((\d+)\),\s*(?:'([a-z_]+)',\s*)?C\((\d+)\)/g)]
    .map((m) => ({ id: m[3] ?? m[1], x: (Number(m[4]) + 0.5) * COL_W, y: Number(m[2]) * 16 + 8 }));
}

// ── Vertex materials ───────────────────────────────────────────────────────────────────────────────────────────────
/** Semantic cell under lattice vertex (i, j) (vertex at field x = 16i - 1, worldY = 16j + 8). */
const cellOfVertex = (i, j) => [Math.max(0, Math.min(ROWS - 1, Math.floor((16 * j + 8) / 16))), Math.max(0, Math.min(19, Math.floor((16 * i - 1) / COL_W)))];
/** True when a pipeline or pad cell lies within `d` cells of the vertex's cell (lakes and blocks keep clear). */
function nearPipe(i, j, d = 1) {
  const [r, c] = cellOfVertex(i, j);
  for (let y = r - d; y <= r + d; y++) for (let x = c - d; x <= c + d; x++) if (isY(y, x)) return true;
  return false;
}

export function define({ P }) {
  const { K } = P;
  const Wr = P.ramps.water, I = P.ramps.ice, G = P.ramps.ground, PL = P.ramps.pipeline;
  const S = I.slice(0, 6); // snow S0 (cast shadow) .. S5 (lit crest)
  const B = I.slice(6); // bare ice B0 (sapphire crevasse) .. B5 (blue-white)
  const R = G.slice(0, 5); // rock R0 .. R4
  const C = G.slice(5); // concrete C0 .. C4
  const PIPE = [...PL.slice(0, 4), ...P.ramps.pipecap], STEEL = PL.slice(6); // f4: top tones capped at V <= 0.90
  const EDGE_LIT = Wr[9]; // #f4f8f4 ice-edge line (outside the water codes: they stop at the weave D5)
  // f4: drift crest, cornice rim and the crevasse void ramp V0 (hard shadow) .. V3
  const [CREST, RIM, V0, V1, V2, V3] = P.ramps.snowfx;
  const isSnow = (c) => c >= S[0] && c <= S[5];
  const isIce = (c) => c >= B[0] && c <= B[5];
  const isRock = (c) => c >= R[0] && c <= R[4];
  const isConc = (c) => c >= C[0] && c <= C[4];
  let KIT = null; // captured by bases(kit) for the raster passes (blocks)

  // p3: load committed cleaned PixelLab organic materials (basalt 64x64, brash 64x64, snowdrift 64x64, chasm Wang 16x16x16)
  const hexToCode = new Map();
  for (let i = 1; i < P.hex.length; i++) hexToCode.set(P.hex[i].toLowerCase(), i);
  const p3Img = readPng(join(ROOT, 'assets/tiles/classic_s9/p3_materials.png'));
  const readRectCodes = (ox, oy, w, h, fallback) => {
    const out = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const o = ((oy + y) * p3Img.width + ox + x) * 4;
      const hx = `#${((1 << 24) | (p3Img.data[o] << 16) | (p3Img.data[o + 1] << 8) | p3Img.data[o + 2]).toString(16).slice(1)}`;
      out[y * w + x] = hexToCode.get(hx) ?? fallback;
    }
    return out;
  };
  const BASALT_TEX = readRectCodes(0, 0, 64, 64, R[2]);
  const BRASH_TEX = readRectCodes(64, 0, 64, 64, V1);
  const DRIFT_TEX = readRectCodes(128, 0, 64, 64, S[4]);
  const CHASM_WANG = Array.from({ length: 16 }, (_, m) => readRectCodes(m * 16, 64, 16, 16, V1));
  const isChasmCode = (c) => isIce(c) || (c >= V0 && c <= V3) || c === RIM;
  // end p3

  /** Ground code under a cast shadow. */
  const shadowOf = (c) => (isSnow(c) ? (c >= S[3] ? S[0] : c === S[0] ? S[0] : S[0]) : isIce(c) ? (c <= B[1] ? B[0] : B[1]) : isRock(c) ? R[0] : isConc(c) ? C[0] : c);

  return {
    water: {
      material: WATER,
      // the fjord ramp (SH, D0-D5) carries every sea role; it is never painted on this stage (no semantic water)
      roles: rolesFromRamp([Wr[0], Wr[1], Wr[2], Wr[3], Wr[4], Wr[5], Wr[6], Wr[3], Wr[4], Wr[5], Wr[6], Wr[6]]),
      weave: 'A',
      beach: { isSand: () => false, fill: S[4], wet: [S[3], S[3]] },
    },
    semantic: {
      classOf: (k) => (k === K_CHASM ? K_CHASM : k === K_CLIFF ? K_CLIFF : k === K_PIPE ? K_PIPE : K_ICE_SHEET),
      defaultClass: K_ICE_SHEET,
      // p3 R3: disc smoothing + domain warp bends 1-cell cliff/chasm bars into organic diagonal ridges while locking pipes
      smoothRadius: 16,
      warp: { amp: 12, cell: 56, salt: 917 },
      noWarpKind: K_PIPE,
    },
    material(ctx) {
      const { i, j, k } = ctx;
      const [r, c] = cellOfVertex(i, j);
      if (k === K_CHASM || k === K_CLIFF) {
        let big = 0;
        for (let y = r - 1; y <= r + 1; y++) for (let x = c - 1; x <= c + 1; x++) if (kindAt(y, x) === k) big = Math.max(big, COMP[y][x]);
        if (k === K_CHASM) return big >= MIN_GORGE ? GORGE : ICE;
        return big >= MIN_ROCK ? ROCK : SNOW;
      }
      if (k === K_PIPE) return isPad(r, c) ? CONC : SNOW;
      // p3 R2: fewer, bolder dark anchors in open stretches (clear of pipes) -> strong dark mass per screen & clean tile count
      if (!nearPipe(i, j, 1)) {
        const nGorge = valueNoise(i * 0.95 + j * 0.4, j * 0.8 - i * 0.3, 6.0, 97);
        const nBasalt = valueNoise(i * 0.85 - j * 0.35, j * 0.95 + i * 0.3, 4.5, 93);
        const nLake = valueNoise(i + j * 0.25, j - i * 0.2, 5.5, 91);
        if (BUSY[r][c] < 0.14 && nGorge > 0.77) return GORGE;
        if (BUSY[r][c] < 0.22 && nBasalt > 0.76) return ROCK;
        const thr = 0.74 + 0.12 * Math.min(1, BUSY[r][c] / 0.25);
        if (nLake > thr) return ICE;
      }
      return SNOW;
    },
    repair(a, b) {
      if (a === ROCK) return SNOW; // rock never touches ice, gorge or concrete
      if (a === ICE && b !== SNOW) return SNOW; // ice lake retreats to snow next to gorge/conc/rock (no oscillation)
      if (a === GORGE && b === CONC) return SNOW;
      return undefined;
    },
    bases: (kit) => {
      KIT = kit;
      const ice = kit.bases('bare_ice');
      return {
        [WATER]: [['sea', new Uint8Array(256).fill(CODE.DEEP)]],
        [SNOW]: kit.bases('snow').map((id) => [id, kit.tile(id)]),
        [ICE]: ice.map((id) => [id, kit.tile(id)]),
        [GORGE]: ice.map((id) => [id.replace('bare_ice', 'gorge'), kit.tile(id)]),
        [ROCK]: kit.bases('rock').map((id) => [id, kit.tile(id)]),
        [CONC]: [0, 1, 2, 3].map((v) => [`concrete_v${v}`, kit.tile(`concrete_v${v}`)]),
      };
    },
    transitions: [
      { lo: ICE, up: SNOW, name: 'ice_snow', make: (m, kit) => kit.wang('ice_snow', m) },
      { lo: GORGE, up: SNOW, name: 'gorge_snow', make: (m) => CHASM_WANG[m] }, // p3: dedicated PixelLab chasm-cliff Wang set
      { lo: SNOW, up: ROCK, name: 'snow_rock', make: (m, kit) => kit.wang('snow_rock', m) },
      { lo: CONC, up: SNOW, name: 'concrete_snow', make: (m, kit) => kit.wang('concrete_snow', m) },
    ],
    pickBase(m, ids, i, j) {
      if (m === SNOW) {
        // calm snow (v4, v5) in broad fields; the wind-streaked variants only in low-frequency clusters
        if (valueNoise(i, j, 4, 9) < 0.72) return ids[4 + Math.floor(hash(i, j, 6) * 2)];
        return ids[Math.floor(hash(i, j, 5) * 4)];
      }
      if (m === CONC) { const q = hash(i, j, 5); return ids[q < 0.64 ? 0 : q < 0.76 ? 1 : q < 0.9 ? 2 : 3]; }
      return ids[Math.floor(hash(i, j, 40 + m) * ids.length)];
    },
    landPass(r, W, H, { mats, landmarks }) {
      const stats = {};
      stats.blocks = 0; // p3 R2: replaced legacy square sastrugi/crevasse blocks with seamless PixelLab textures
      stats.gorge = gorgePass(r, W, H, mats, { B, S, K, EDGE_LIT, isIce });
      stats.rock = rockPass(r, W, H, { isSnow, isRock, R, S, K });
      stats.drifts = driftPass(r, W, H, mats, landmarks);
      stats.radarPads = radarPadPass(r, W, H, { C, S, K, isSnow });
      stats.pipes = paintPipes(r, W, H, { PIPE, STEEL, K, shadowOf, isIce });
      return stats;
    },
    landmarks: {
      pack: 'assets/sprites/classic_s9-landmarks',
      spritePrefix: 'v8p_lm_s9_',
      clear: [28, 30], // a5 (#20): extra breathing room around ground spawns
      rules: {
        silo_a: { on: [CONC, SNOW] },
        silo_b: { on: [CONC, SNOW] },
        pump_station: { on: [CONC, SNOW] },
        derrick: { on: [SNOW, CONC] },
        mast: { on: [SNOW] },
        supply_huts: { on: [SNOW, CONC] },
        snowcat_wreck: { on: [SNOW, ICE] },
        nunatak: { on: [SNOW, ROCK] },
      },
      spawns: stage9Spawns(),
    },
  };

  // ── Raster passes (row R = worldY + 8, south first: screen down is R - 1; light from the top-left) ───────────────
  /** Material of the tile under raster pixel (x, R) when its four corners agree, else -1. */
  function tileMat(mats, x, Rr) {
    const i = Math.floor(x / 16), j = Math.floor(Rr / 16) - 1;
    const a = mats.get(i, j), b = mats.get(i + 1, j), c = mats.get(i, j + 1), d = mats.get(i + 1, j + 1);
    return a === b && b === c && c === d ? a : -1;
  }
  /** Any corner of the tile under (x, R) is material m. */
  function tileHas(mats, x, Rr, m) {
    const i = Math.floor(x / 16), j = Math.floor(Rr / 16) - 1;
    return mats.get(i, j) === m || mats.get(i + 1, j) === m || mats.get(i, j + 1) === m || mats.get(i + 1, j + 1) === m;
  }

  /** Sastrugi blocks on open snow, crevasse blocks on lakes and gorge floors (tile-aligned, whole blocks only). */
  function stampBlocks(r, W, H, mats, kit) {
    const parts = new Map();
    for (const t of kit.index.tiles) if (t.block && t.material !== 'fjord_water') {
      if (!parts.has(t.block.id)) parts.set(t.block.id, { ...t.block, material: t.material, tiles: [] });
      parts.get(t.block.id).tiles.push(t);
    }
    const snowBlocks = [...parts.values()].filter((b) => b.material === 'snow' && b.id !== 'sastrugi_a'); // f4: sastrugi_a's S4 wash reads as a grey rectangle on the retoned snow
    const iceBlocks = [...parts.values()].filter((b) => b.material === 'bare_ice');
    const rowsT = H / 16, colsT = W / 16;
    const used = new Uint8Array(rowsT * colsT);
    let n = 0;
    for (let r0 = rowsT - 1; r0 >= 2; r0--) for (let i0 = 0; i0 < colsT; i0++) {
      const h = hash(i0, r0, 301);
      const mat = tileMat(mats, i0 * 16, r0 * 16);
      let pool = null;
      if (mat === SNOW && h < 0.07 && valueNoise(i0, r0, 6, 302) > 0.4) pool = snowBlocks;
      else if ((mat === ICE || mat === GORGE) && h < (mat === GORGE ? 0.3 : 0.4)) pool = iceBlocks;
      if (!pool) continue;
      const b = pool[Math.floor(hash(i0, r0, 303) * pool.length)];
      if (i0 + b.cols > colsT || r0 - b.rows + 1 < 0) continue;
      let ok = true;
      for (let dy = 0; dy < b.rows && ok; dy++) for (let dx = 0; dx < b.cols && ok; dx++) {
        const rr = r0 - dy, ii = i0 + dx;
        if (used[rr * colsT + ii] || tileMat(mats, ii * 16, rr * 16) !== mat) ok = false;
        // sastrugi keep clear of pipelines (calm snow under the pipes)
        else if (mat === SNOW && nearPipe(ii, rr - 1, 1)) ok = false;
      }
      if (!ok) continue;
      for (const t of b.tiles) {
        const rr = r0 - t.block.by, ii = i0 + t.block.bx;
        used[rr * colsT + ii] = 1;
        const codes = kit.tile(t.id);
        for (let ly = 0; ly < 16; ly++) for (let lx = 0; lx < 16; lx++) r[(rr * 16 + 15 - ly) * W + ii * 16 + lx] = codes[(ly << 4) | lx];
      }
      n++;
    }
    return n;
  }

  /** Remove small isolated components (< minPx) from binary mask `m` so no button specks remain. */
  function dropTiny(m, W, H, minPx, fillFn) {
    const N = W * H, seen = new Uint8Array(N), st = [];
    for (let p0 = 0; p0 < N; p0++) {
      if (!m[p0] || seen[p0]) continue;
      const comp = [];
      st.push(p0); seen[p0] = 1;
      while (st.length) {
        const q = st.pop(); comp.push(q);
        const x = q % W;
        for (const nb of [q - W, q + W, x > 0 ? q - 1 : -1, x < W - 1 ? q + 1 : -1]) {
          if (nb >= 0 && nb < N && m[nb] && !seen[nb]) { seen[nb] = 1; st.push(nb); }
        }
      }
      if (comp.length < minPx) {
        for (const q of comp) { m[q] = 0; if (fillFn) fillFn(q); }
      }
    }
  }

  /**
   * p3 R2: Periodic 64 px smooth value noise (tile-dedupe friendly!) + two-pass SDF chamfer smoother.
   * Melts 90-degree Wang stair-steps into sweeping 22/45-degree organic curves and bevels while keeping identical
   * lattice shapes deduplicable under the 2 MB RAM cap.
   */
  function pNoise64(x, y, cell, salt) {
    const xm = ((x % 64) + 64) % 64, ym = ((y % 64) + 64) % 64, g = 64 / cell;
    const fx = xm / cell, fy = ym / cell, x0 = Math.floor(fx) % g, y0 = Math.floor(fy) % g;
    const x1 = (x0 + 1) % g, y1 = (y0 + 1) % g, u = fx - Math.floor(fx), v = fy - Math.floor(fy);
    const su = u * u * (3 - 2 * u), sv = v * v * (3 - 2 * v);
    return (hash(x0, y0, salt) + (hash(x1, y0, salt) - hash(x0, y0, salt)) * su) * (1 - sv)
      + (hash(x0, y1, salt) + (hash(x1, y1, salt) - hash(x0, y1, salt)) * su) * sv;
  }

  function chamferSmoothMask(r, W, H, m, R1, R2, wobbleAmp, salt, flipIn, flipOut) {
    const N = W * H;
    const dOut = distanceField(m, W, H), dInM = distanceField(m.map((v) => v ^ 1), W, H);
    const sd = new Float32Array(N);
    const sdCap = Math.max(6, R1 + 2);
    for (let p = 0; p < N; p++) sd[p] = m[p] ? Math.min(dInM[p], sdCap) : -Math.min(dOut[p], sdCap);
    const boxBlur = (src, rad) => {
      const tmp = new Float32Array(N), dst = new Float32Array(N);
      for (let y = 0; y < H; y++) {
        let a = 0, n = 0;
        for (let k = 0; k <= rad && k < W; k++) { a += src[y * W + k]; n++; }
        for (let x = 0; x < W; x++) {
          tmp[y * W + x] = a / n;
          if (x + rad + 1 < W) { a += src[y * W + x + rad + 1]; n++; }
          if (x - rad >= 0) { a -= src[y * W + x - rad]; n--; }
        }
      }
      for (let x = 0; x < W; x++) {
        let a = 0, n = 0;
        for (let k = 0; k <= rad && k < H; k++) { a += tmp[k * W + x]; n++; }
        for (let y = 0; y < H; y++) {
          dst[y * W + x] = a / n;
          if (y + rad + 1 < H) { a += tmp[(y + rad + 1) * W + x]; n++; }
          if (y - rad >= 0) { a -= tmp[(y - rad) * W + x]; n--; }
        }
      }
      return dst;
    };
    const bl1 = boxBlur(sd, R1);
    const bl = R2 > 0 ? boxBlur(bl1, R2) : bl1;
    let flips = 0;
    const flipCap = sdCap - 0.5;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const p = y * W + x;
      if (Math.abs(sd[p]) > flipCap) continue;
      const wob = wobbleAmp > 0 ? wobbleAmp * (pNoise64(x, y, 16, salt) - 0.5) * 2 : 0;
      const val = bl[p] + wob;
      bl[p] = val;
      const want = val > 0 ? 1 : 0;
      if (want === m[p]) continue;
      const c = want ? flipIn(r[p]) : flipOut(r[p]);
      if (c < 0) continue;
      r[p] = c; m[p] = want; flips++;
    }
    return { flips, bl };
  }

  /** Periodic 32 px smooth noise (only 4 tile phases -> super tight tile deduplication!). */
  function pNoise32(x, y, cell, salt) {
    const xm = x & 31, ym = y & 31, g = 32 / cell;
    const fx = xm / cell, fy = ym / cell, x0 = Math.floor(fx) % g, y0 = Math.floor(fy) % g;
    const x1 = (x0 + 1) % g, y1 = (y0 + 1) % g, u = fx - Math.floor(fx), v = fy - Math.floor(fy);
    const su = u * u * (3 - 2 * u), sv = v * v * (3 - 2 * v);
    return (hash(x0, y0, salt) + (hash(x1, y0, salt) - hash(x0, y0, salt)) * su) * (1 - sv)
      + (hash(x0, y1, salt) + (hash(x1, y1, salt) - hash(x0, y1, salt)) * su) * sv;
  }

  /**
   * p3 R4 Glacier gorges & frozen ice lakes:
   * - Organic chamfered/curved chasm rims via lattice warp + SDF chamfer (zero 90-degree staircases, <= 1650 tiles).
   * - Lit bevelled glacial ice-cliff face smoothly following N AND W rims + thin frost/foam rim + brash-ice drift apron.
   * - Hard blue-black shadow along S and E rims.
   * - Smooth depth-graded glacier sapphire lakes with thin frost rim & crisp fractures (zero polka-dots!).
   */
  function gorgePass(r, W, H, mats, { B, S, K, EDGE_LIT, isIce }) {
    const N = W * H;
    const gorge = new Uint8Array(N), lake = new Uint8Array(N);
    for (let Rr = 0; Rr < H; Rr++) for (let x = 0; x < W; x++) {
      const p = Rr * W + x;
      const tm = tileMat(mats, x, Rr);
      if (tm === GORGE) { gorge[p] = 1; continue; }
      if (tm === ICE) { lake[p] = 1; continue; }
      if (!isChasmCode(r[p]) && r[p] !== K) continue;
      if (tileHas(mats, x, Rr, GORGE)) gorge[p] = 1;
      else if (tileHas(mats, x, Rr, ICE) && isIce(r[p])) lake[p] = 1;
    }
    for (const m of [gorge, lake]) {
      // p3 R6: close up to 5 px holes left by transition-tile snow flecks so ice lakes never have ragged cutouts
      const rad = m === lake ? 5.0 : 2.5;
      const g = distanceField(m, W, H).map((d) => (d <= rad ? 1 : 0));
      const b = distanceField(g.map((v) => v ^ 1), W, H);
      for (let p = 0; p < N; p++) if (!m[p] && b[p] > rad) m[p] = 1;
    }
    const isSn = (c) => (c >= S[0] && c <= S[5]) || c === CREST || c === RIM;
    const gRes = chamferSmoothMask(r, W, H, gorge, 7, 4, 0, 541, (c) => (isSn(c) || isIce(c) ? V2 : -1), (c) => (isChasmCode(c) || c === K || isSn(c) ? S[4] : -1));
    const lRes = chamferSmoothMask(r, W, H, lake, 7, 4, 0, 547, (c) => (isSn(c) ? B[3] : -1), (c) => (isIce(c) || c === RIM ? S[4] : -1));
    dropTiny(gorge, W, H, 360, (p) => { r[p] = S[4]; });
    dropTiny(lake, W, H, 520, (p) => { r[p] = S[4]; });
    for (let p = 0; p < N; p++) if (gorge[p]) lake[p] = 0;
    // Clear any stray ice/chasm or shadow-rim snow pixels left outside cleaned masks, retoning base snow to V 0.80 (S4)
    for (let p = 0; p < N; p++) {
      if (!gorge[p] && !lake[p] && (isChasmCode(r[p]) || r[p] === CREST || r[p] === EDGE_LIT || (r[p] >= S[0] && r[p] <= S[5]))) r[p] = S[4];
    }

    const dGorgeIn = distanceField(gorge.map((v) => v ^ 1), W, H);
    const dLakeIn = distanceField(lake.map((v) => v ^ 1), W, H);
    const at = (m, x, Rr) => (x < 0 || x >= W || Rr < 0 || Rr >= H ? 0 : m[Rr * W + x]);
    const out = r.slice();
    let face = 0, shadow = 0, lip = 0;
    for (let Rr = 0; Rr < H; Rr++) for (let x = 0; x < W; x++) {
      const p = Rr * W + x;
      if (gorge[p]) {
        const dIn = dGorgeIn[p];
        const ray = (dx, dR, max) => { for (let k = 1; k <= max; k++) if (!at(gorge, x + dx * k, Rr + dR * k)) return k; return 0; };
        const up = ray(0, 1, 12), nw = ray(-1, 1, 9), left = ray(-1, 0, 6);
        const down = ray(0, -1, 5), se = ray(1, -1, 5), right = ray(1, 0, 4);
        // 32 px periodic cliff facets & brash ice (4 tile phases -> huge tile dedupe win!)
        const x32 = x & 31, y32 = Rr & 31;
        const fhN = 7.0 + 1.8 * pNoise32(x32, 0, 16, 515);
        const fhW = 4.4 + 1.0 * pNoise32(0, y32, 16, 519);
        const tN = up ? up / fhN : 99;
        const tNW = nw ? (nw * 1.25) / (fhN * 0.85) : 99;
        const tW = left ? left / fhW : 99;
        const tCliff = Math.min(tN, tNW, tW);
        const facet = pNoise32((x + Math.round(dIn * 0.7)) & 31, y32, 8, 522);
        const brashCode = BRASH_TEX[(((y32 + 16) & 63) << 6) | ((x32 + 16) & 63)];
        const brashCluster = pNoise32(x32, y32, 8, 535);
        let c;
        if (tCliff <= 1.0 && !(down && down <= 2)) {
          if (tCliff <= 0.17) c = RIM;
          else if (tCliff <= 0.35) c = facet > 0.40 ? B[5] : B[4];
          else if (tCliff <= 0.58) c = facet > 0.62 ? B[4] : facet < 0.30 ? B[2] : B[3];
          else if (tCliff <= 0.80) c = facet > 0.52 ? B[3] : B[2];
          else c = facet > 0.62 ? B[2] : B[1];
          face++;
        } else if (tCliff <= 1.28 && !(down && down <= 2)) {
          const foam = pNoise32(x32, y32, 8, 529);
          if (tCliff <= 1.13 && foam > 0.30) c = foam > 0.64 ? CREST : B[4];
          else if (foam > 0.48) c = B[3];
          else c = V1;
        } else if ((down && down <= 5) || (right && right <= 4) || (se && se <= 4)) {
          const dSE = Math.min(down || 99, right || 99, se ? se * 1.2 : 99);
          if (dSE <= 1.2) c = K;
          else if (dSE <= 3.3) c = V0;
          else c = V1;
          shadow++;
        } else {
          // p3 R5: Deep blue-black chasm abyss — smooth diagonal glacial current bands (NO 32 px polka dots!) +
          // angular brash-ice floes concentrated along cliff bases & narrow fjord bays
          const diag = Math.sin(((x32 + y32 * 0.5) / 32) * Math.PI * 2 + 0.6 * Math.sin((y32 / 32) * Math.PI * 2));
          c = diag > 0.35 ? V2 : V1;
          if (dIn <= 14) {
            if (brashCode >= B[3] || brashCode === CREST) c = dIn <= 10 ? B[5] : B[4];
            else if (brashCluster > 0.76 && dIn <= 11) c = brashCluster > 0.86 ? CREST : B[4];
            else if (brashCluster > 0.70 && dIn <= 11 && pNoise32((x - 1) & 31, (Rr + 1) & 31, 8, 535) > 0.76) c = V0;
          } else {
            // Subtle dark blue ice-shelf glint deep in the abyss
            if (brashCode >= B[4] || brashCode === CREST) c = V3;
          }
        }
        out[p] = c;
        continue;
      }
      if (lake[p]) {
        const d = dLakeIn[p];
        const x32 = x & 31, y32 = Rr & 31;
        const shNW = !at(lake, x, Rr + 1) || !at(lake, x - 1, Rr) || !at(lake, x - 1, Rr + 1) || !at(lake, x, Rr + 2);
        const litSE = !at(lake, x, Rr - 1) || !at(lake, x + 1, Rr);
        const nShelf = pNoise32(x32, y32, 16, 531);
        let c;
        if (d <= 1.15) c = shNW ? B[1] : CREST;
        else if (shNW && d <= 2.8) c = B[1];
        else if (litSE) c = B[5];
        else if (d <= 2.5) c = nShelf > 0.45 ? B[4] : B[3];
        else if (d <= 6.5) c = B[3];
        else if (d <= 12.5) c = B[2];
        else c = B[1];
        if (!shNW && !litSE && d > 2.6) {
          const w1 = ((x * 0.8 + Rr * 0.55 + 2.0 * Math.sin((y32 / 32) * Math.PI * 2)) % 32 + 32) % 32;
          if (Math.abs(w1 - 14) < 0.52 && nShelf > 0.36) c = d > 7 ? B[4] : B[5];
          else if (Math.abs(w1 - 14.9) < 0.45 && nShelf > 0.36) c = B[0];
        }
        out[p] = c;
        continue;
      }
      if (r[p] >= S[2] && r[p] <= S[5]) {
        if (at(gorge, x, Rr - 1) || at(gorge, x + 1, Rr) || at(gorge, x, Rr - 2) || at(gorge, x + 1, Rr - 1)) {
          out[p] = at(gorge, x, Rr - 1) || at(gorge, x + 1, Rr) ? EDGE_LIT : CREST; lip++;
        } else if (at(gorge, x, Rr + 1) || at(gorge, x - 1, Rr)) {
          out[p] = S[2];
        } else if (at(lake, x, Rr + 1) || at(lake, x - 1, Rr)) {
          out[p] = CREST;
        } else if (at(lake, x, Rr - 1) || at(lake, x + 1, Rr)) {
          out[p] = S[3];
        }
      }
    }
    r.set(out);
    return { flips: gRes.flips + lRes.flips, face, shadow, lip };
  }

  /**
   * w11-f2: Retone open snow to calm V ~0.80 (S4) with sweeping 64x64 wind-carved shadowed drifts (S3/S2/S1)
   * and frequent sculpted snowbanks (S5 lit crest, S2/S1/S0 lee-side shadow) so snow is cooler and deeper in value
   * while keeping zero 16x16 seam artifacts and tight tile dedupe.
   */
  function driftPass(r, W, H, mats, landmarks) {
    const body = (c) => c === S[5] || c === S[4] || c === S[3] || c === S[2];
    const rowsT = H / 16, colsT = W / 16;
    for (let rt = 0; rt < rowsT; rt++) for (let ct = 0; ct < colsT; ct++) {
      if (tileMat(mats, ct * 16, rt * 16) !== SNOW) continue;
      let clean = true;
      for (let ly = 0; ly < 16 && clean; ly++) for (let lx = 0; lx < 16 && clean; lx++) {
        const px = r[(rt * 16 + ly) * W + ct * 16 + lx];
        if (px !== S[4] && px !== S[5]) clean = false;
      }
      if (!clean) continue;
      for (let ly = 0; ly < 16; ly++) for (let lx = 0; lx < 16; lx++) {
        const x = ct * 16 + lx, Rr = rt * 16 + ly;
        const x64 = x & 63, y64 = Rr & 63;
        const dc = DRIFT_TEX[(y64 << 6) | x64];
        // 64 px sine envelope feathers drifts smoothly to S4 at every 64 px boundary (only 16 base tiles, zero seams!)
        const env = Math.sin((x64 / 64) * Math.PI) * Math.sin((y64 / 64) * Math.PI);
        if (dc <= S[1] && env > 0.42) r[Rr * W + x] = S[1];
        else if (dc <= S[2] && env > 0.28) r[Rr * W + x] = S[2];
        else if (dc <= S[3] && env > 0.16) r[Rr * W + x] = S[3];
        else r[Rr * W + x] = S[4];
      }
    }
    const boxes = landmarks.map((l) => ({ x0: l.x + 1 - 6, x1: l.x + 1 + l.w + 10, R0: l.y - l.h + 8 - 12, R1: l.y + 8 + 6 }));
    const CW = 96, CH = 80;
    let n = 0;
    for (let gy = 0; gy * CH < H; gy++) for (let gx = 0; gx * CW < W + CW; gx++) {
      if (hash(gx, gy, 701) < 0.42) continue;
      // 32-px-aligned centres & canonical drift dimensions so sculpted snowbanks share tiles tightly (<= 1700)!
      const cx = (gx * CW + Math.round(hash(gx, gy, 702) * 2) * 32) & ~31;
      const cR = (gy * CH + Math.round(hash(gx, gy, 703) * 2) * 32) & ~31;
      const L = 52;
      const w = 8;
      const ang = -0.34;
      const ax = Math.cos(ang), ay = Math.sin(ang);
      const px = [];
      const rx = Math.ceil(L / 2 + w + 2);
      let ok = true;
      for (let dy = -rx; dy <= rx && ok; dy++) for (let dx = -rx; dx <= rx && ok; dx++) {
        const x = cx + dx, Rr = cR - dy;
        const u = dx * ax + dy * ay, v0 = -dx * ay + dy * ax;
        const t = (2 * u) / L;
        if (Math.abs(t) > 1) continue;
        const v = v0 - 0.1 * L * (1 - t * t);
        const hw = w * Math.sqrt(1 - t * t);
        if (Math.abs(v) > hw + 1) continue;
        if (x < 0 || x >= W || Rr < 0 || Rr >= H) { ok = false; break; }
        if (tileMat(mats, x, Rr) !== SNOW || !body(r[Rr * W + x])) { ok = false; break; }
        if (boxes.some((b) => x >= b.x0 && x <= b.x1 && Rr >= b.R0 && Rr <= b.R1)) { ok = false; break; }
        const cr = Math.floor((Rr - 8) / 16), cc = Math.floor((x - 1) / COL_W);
        if (kindAt(cr, cc) === K_PIPE || kindAt(cr, cc) === K_CHASM) { ok = false; break; }
        if (Math.abs(v) <= hw) px.push([Rr * W + x, v / Math.max(hw, 0.01), hw]);
      }
      if (!ok || px.length < 55) continue;
      for (const [p, f, hw] of px) {
        if (hw < 1.3) continue;
        if (f < -0.25) r[p] = S[4];
        else if (f < -0.04 && hw > 3.2) r[p] = S[5];
        else if (f < 0.22 && hw > 4.2) r[p] = S[0];
        else if (f < 0.45) r[p] = S[1];
        else if (f < 0.72) r[p] = S[2];
        else r[p] = S[3];
      }
      n++;
    }
    return n;
  }

  /**
   * a5 (#4): Paint a dark-kerbed concrete mounting pad on the terrain directly under every Stage 9
   * `enemy_radar_spire` spawn so the pale radar dish separates cleanly from V 0.80-0.84 snow (terrain side only).
   */
  function radarPadPass(r, W, H, { C, S, K, isSnow }) {
    const radars = stage9Spawns().filter((s) => s.id === 'enemy_radar_spire');
    let n = 0;
    for (const sp of radars) {
      const cx = Math.round(sp.x) + 1;
      const cR = Math.round(sp.y) + 8;
      const RAD = 17;
      const inOct = (dx, dR) => Math.abs(dx) <= RAD && Math.abs(dR) <= RAD && Math.abs(dx) + Math.abs(dR) <= RAD + 8;
      // 45-degree lower-right shadow onto surrounding snow (R grows north -> down-right is +dx, -dR)
      for (let dR = -RAD - 5; dR <= RAD; dR++) for (let dx = -RAD; dx <= RAD + 5; dx++) {
        if (inOct(dx, dR)) continue;
        const x = cx + dx, Rr = cR + dR;
        if (x < 0 || x >= W || Rr < 0 || Rr >= H) continue;
        let hit = 0;
        for (let k = 1; k <= 5 && !hit; k++) if (inOct(dx - k, dR + k)) hit = k;
        if (hit && isSnow(r[Rr * W + x])) r[Rr * W + x] = hit <= 3 ? S[0] : S[1];
      }
      // octagonal plinth: bold dark charcoal kerb (K + C[0]) framing a medium-dark slate deck (C[1]/C[2])
      for (let dR = -RAD; dR <= RAD; dR++) for (let dx = -RAD; dx <= RAD; dx++) {
        if (!inOct(dx, dR)) continue;
        const x = cx + dx, Rr = cR + dR;
        if (x < 0 || x >= W || Rr < 0 || Rr >= H) continue;
        const outer = !inOct(dx - 1, dR) || !inOct(dx + 1, dR) || !inOct(dx, dR - 1) || !inOct(dx, dR + 1);
        const kerb2 = !inOct(dx - 2, dR) || !inOct(dx + 2, dR) || !inOct(dx, dR - 2) || !inOct(dx, dR + 2);
        const kerb3 = !inOct(dx - 3, dR) || !inOct(dx + 3, dR) || !inOct(dx, dR - 3) || !inOct(dx, dR + 3);
        const litEdge = (!inOct(dx - 1, dR) || !inOct(dx, dR + 1)) && (inOct(dx + 1, dR) && inOct(dx, dR - 1));
        let c;
        if (outer) c = K; // 1 px crisp dark outer kerb
        else if (kerb2) c = litEdge ? C[2] : C[0]; // dark charcoal bevelled kerb
        else if (kerb3) c = C[0]; // inner dark kerb ring for strong contrast against pale dish
        else {
          // recessed dark concrete pad deck with subtle joint crosshairs
          const joint = dx === 0 || dR === 0 || Math.abs(dx) === 8 || Math.abs(dR) === 8;
          c = joint ? C[0] : C[1];
        }
        r[Rr * W + x] = c;
        n++;
      }
    }
    return n;
  }

  /**
   * p3 Dark blue-black arctic basalt outcrops:
   * - Organic chamfered silhouettes via two-pass SDF smoothing + wobble (eliminates rectangular brown L-bars).
   * - Textured with PixelLab BASALT_TEX (64x64 periodic diagonal volcanic plates) + medial-axis ridge lighting,
   *   frost-dusted top-left bevels, snow-cap accents on wide tops, and bold 8 px hard lower-right cast shadow!
   */
  function rockPass(r, W, H, { isSnow, isRock, R, S, K }) {
    const N = W * H, rock = new Uint8Array(N);
    for (let p = 0; p < N; p++) rock[p] = isRock(r[p]) ? 1 : 0;
    const dRock = distanceField(rock, W, H);
    const grown = dRock.map((d) => (d <= 3.2 ? 1 : 0));
    const dOut = distanceField(grown.map((v) => v ^ 1), W, H);
    for (let p = 0; p < N; p++) if (!rock[p] && dOut[p] > 3.2 && (isSnow(r[p]) || r[p] === K)) { r[p] = R[2]; rock[p] = 1; }
    chamferSmoothMask(r, W, H, rock, 7, 4, 0, 563, (c) => (isSnow(c) ? R[2] : -1), (c) => (isRock(c) || c === K ? S[4] : -1));
    dropTiny(rock, W, H, 280, (p) => { r[p] = S[4]; });
    // p3 R5: clear stray rock pixels AND orphan black (K) Wang pixels outside rock (unless adjacent to chasm void) -> kills floating black specks & whiskers!
    const nearVoid = (p) => {
      const x = p % W, Rr = (p / W) | 0;
      for (let dR = -1; dR <= 1; dR++) for (let dx = -1; dx <= 1; dx++) {
        const xx = x + dx, yy = Rr + dR;
        if (xx >= 0 && xx < W && yy >= 0 && yy < H) { const q = r[yy * W + xx]; if (q >= V0 && q <= V3) return true; }
      }
      return false;
    };
    for (let p = 0; p < N; p++) if (!rock[p] && (isRock(r[p]) || (r[p] === K && !nearVoid(p)))) r[p] = S[4];

    const hgt = distanceField(rock.map((v) => v ^ 1), W, H);
    const hAt = (x, Rr) => (x < 0 || x >= W || Rr < 0 || Rr >= H ? 0 : Math.min(10, hgt[Rr * W + x]));
    const rAt = (x, Rr) => (x < 0 || x >= W || Rr < 0 || Rr >= H ? 0 : rock[Rr * W + x]);
    const out = r.slice();
    let shadow = 0;
    for (let Rr = 0; Rr < H; Rr++) for (let x = 0; x < W; x++) {
      const p = Rr * W + x, c = r[p];
      if (!rock[p]) {
        // Bold 6 px 45-degree lower-right hard cast shadow onto surrounding snow (plan §3.1 >= 6 px)
        if (isSnow(c)) {
          let hit = 0;
          for (let k = 1; k <= 6 && !hit; k++) {
            if (rAt(x - k, Rr + k) || (k <= 3 && (rAt(x - k, Rr) || rAt(x, Rr + k)))) hit = k;
          }
          if (hit) {
            out[p] = hit <= 4 ? S[0] : S[1];
            shadow++;
          }
        }
        continue;
      }
      // Inside dark basalt outcrop: sample 32x32 periodic crop of PixelLab BASALT_TEX (4 phases -> tight tile dedupe!)
      const bx = BASALT_TEX[((((Rr & 31) + 16) & 63) << 6) | (((x & 31) + 16) & 63)];
      const baseIdx = bx === K ? 0 : Math.max(0, Math.min(4, bx - R[0]));
      const h = hAt(x, Rr);
      const g = (hAt(x + 1, Rr) - hAt(x - 1, Rr)) + (hAt(x, Rr - 1) - hAt(x, Rr + 1)); // > 0 faces top-left light
      const ul = !rAt(x - 1, Rr) || !rAt(x, Rr + 1);
      const ul2 = !rAt(x - 2, Rr) || !rAt(x, Rr + 2) || !rAt(x - 1, Rr + 1);
      const dr = !rAt(x + 1, Rr) || !rAt(x, Rr - 1);
      const dr2 = !rAt(x + 2, Rr) || !rAt(x, Rr - 2) || !rAt(x + 1, Rr - 1);
      if (dr) out[p] = K; // selective crisp dark shadow-side outline
      else if (dr2) out[p] = R[0]; // deep basalt shadow bevel
      else if (ul) out[p] = baseIdx >= 2 ? R[4] : R[3]; // frosty lit top-left cliff rim
      else if (ul2) out[p] = baseIdx >= 3 ? R[4] : R[3];
      else {
        // Interior faceted basalt plateau with occasional wind-drifted snow caps on high ridges
        let idx = baseIdx + (g > 0.7 ? 1 : g < -0.7 ? -1 : 0);
        idx = Math.max(0, Math.min(4, idx));
        if (h >= 7.5 && g > 0.45 && baseIdx >= 3) out[p] = S[3]; // crisp frost-dusted snow cap on high basalt ridge
        else out[p] = idx === 0 && bx === K ? K : R[idx];
      }
    }
    r.set(out);
    return shadow;
  }

  /**
   * Pipelines from the semantic pipe graph: tubes along every edge (union of segments, so elbows and tees are exact),
   * steel flanges every 16 px, trestle beams under straight runs, valves (housing + handwheel) on some straights and
   * tees, end caps; one key light at the top-left, hard cast shadows to the lower-right, a selective dark outline.
   */
  function paintPipes(r, W, H, { PIPE, STEEL, K, shadowOf }) {
    const N = W * H;
    const col = new Int16Array(N).fill(-1), ht = new Float32Array(N), noLine = new Uint8Array(N);
    const set = (x, Rr, c, h, line = true) => {
      x = Math.round(x); Rr = Math.round(Rr);
      if (x < 0 || x >= W || Rr < 0 || Rr >= H) return;
      const p = Rr * W + x;
      col[p] = c; ht[p] = h; noLine[p] = line ? 0 : 1;
    };
    const L = (() => { const v = [-0.55, -0.55, 0.63]; const n = Math.hypot(...v); return v.map((c) => c / n); })();
    const lam = (nx, ny, nz) => nx * L[0] + ny * L[1] + nz * L[2];
    const pick = (ramp, l) => {
      const t = l > 0.81 ? 1 : l > 0.66 ? 0.8 : l > 0.42 ? 0.6 : l > 0.12 ? 0.4 : l > -0.2 ? 0.2 : 0;
      return ramp[Math.min(ramp.length - 1, Math.max(0, Math.round(t * (ramp.length - 1))))];
    };
    const PR = 3.5, PH = 4;
    const segs = PIPES.edges.map(([a, b]) => [a.x, a.R, b.x, b.R]);
    // nearest segment per pixel (screen-space normal: y down = -R)
    const best = new Float32Array(N).fill(1e9), nX = new Float32Array(N), nY = new Float32Array(N), segOf = new Int32Array(N).fill(-1);
    segs.forEach(([x0, R0, x1, R1], s) => {
      const xa = Math.max(0, Math.floor(Math.min(x0, x1) - PR - 2)), xb = Math.min(W - 1, Math.ceil(Math.max(x0, x1) + PR + 2));
      const ya = Math.max(0, Math.floor(Math.min(R0, R1) - PR - 2)), yb = Math.min(H - 1, Math.ceil(Math.max(R0, R1) + PR + 2));
      const dx = x1 - x0, dy = R1 - R0, l2 = dx * dx + dy * dy;
      for (let Rr = ya; Rr <= yb; Rr++) for (let x = xa; x <= xb; x++) {
        const px = x + 0.5, py = Rr + 0.5;
        const t = l2 ? Math.max(0, Math.min(1, ((px - x0) * dx + (py - R0) * dy) / l2)) : 0;
        const vx = px - (x0 + t * dx), vy = py - (R0 + t * dy);
        const d2 = vx * vx + vy * vy, p = Rr * W + x;
        if (d2 < best[p]) { best[p] = d2; nX[p] = vx; nY[p] = -vy; segOf[p] = s; }
      }
    });
    const nodes = PIPES.nodes;
    const nearNode = (x, Rr, rad) => nodes.some((n) => Math.abs(n.x - x - 0.5) < rad && Math.abs(n.R - Rr - 0.5) < rad && Math.hypot(n.x - x - 0.5, n.R - Rr - 0.5) < rad);
    const straight = (n) => n.nb.length === 2 && (n.nb[0].r === n.nb[1].r || n.nb[0].c === n.nb[1].c);
    let trestles = 0, valves = 0, caps = 0;
    // trestle beams under every other straight node (drawn first: the pipe paints over them)
    for (const n of nodes) {
      if (!straight(n) || n.pad || (n.r + n.c) % 2) continue;
      const horiz = n.nb[0].r === n.nb[1].r;
      const [bw, bh] = horiz ? [4, 15] : [15, 4];
      const x0 = Math.round(n.x - bw / 2), y0 = Math.round(n.R - bh / 2);
      for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) {
        const lit = x === 0 || y === bh - 1, dark = x === bw - 1 || y === 0;
        set(x0 + x, y0 + y, lit ? STEEL[3] : dark ? STEEL[0] : STEEL[1], 2);
      }
      trestles++;
    }
    for (let p = 0; p < N; p++) {
      const d = Math.sqrt(best[p]);
      if (d >= PR + 1) continue;
      const x = p % W, Rr = (p / W) | 0;
      const nx = nX[p] / PR, ny = nY[p] / PR, nz = Math.sqrt(Math.max(0, 1 - (d * d) / (PR * PR)));
      if (d < PR) set(x, Rr, pick(PIPE, lam(nx, ny, nz)), PH);
      // flanges: 2 px steel collars, 1 px proud, every 16 px along the run (away from joints)
      const [x0, R0, x1, R1] = segs[segOf[p]];
      const along = Math.abs(x1 - x0) > Math.abs(R1 - R0) ? x : Rr;
      if ((along & 15) === 7 || (along & 15) === 8) {
        if (!nearNode(x, Rr, PR + 2.5)) set(x, Rr, pick(STEEL, lam(nx, ny, Math.sqrt(Math.max(0, 1 - (d * d) / ((PR + 1) * (PR + 1))))) + 0.05), PH + 1);
      }
    }
    const disc = (cx, cy, rad, h, ramp) => {
      for (let y = Math.floor(cy - rad - 1); y <= cy + rad + 1; y++) for (let x = Math.floor(cx - rad - 1); x <= cx + rad + 1; x++) {
        const vx = x + 0.5 - cx, vy = y + 0.5 - cy, d = Math.hypot(vx, vy);
        if (d < rad) set(x, y, pick(ramp, lam(vx / rad, -vy / rad, Math.sqrt(Math.max(0, 1 - (d * d) / (rad * rad))))), h);
      }
    };
    for (const n of nodes) {
      if (n.pad) continue;
      const edge = n.x < 10 || n.x > W - 10;
      if (n.nb.length === 1 && !edge) { disc(n.x, n.R, PR + 1, PH + 1, STEEL); caps++; continue; }
      const tee = n.nb.length >= 3;
      if ((straight(n) && (n.r + n.c) % 2 === 1 && hash(n.r, n.c, 601) < 0.22) || (tee && hash(n.r, n.c, 602) < 0.5)) {
        // valve: steel housing across the pipe, handwheel ring with four spokes on top
        for (let y = -5; y <= 5; y++) for (let x = -4; x <= 4; x++) {
          const lit = x === -4 || y === 5, dark = x === 4 || y === -5;
          set(n.x - 0.5 + x, n.R - 0.5 + y, lit ? STEEL[4] : dark ? STEEL[1] : STEEL[2], 6);
        }
        for (let y = -5; y <= 5; y++) for (let x = -5; x <= 5; x++) {
          const d = Math.hypot(x, y);
          if (d < 3.4 || d >= 4.6) continue;
          set(n.x - 0.5 + x, n.R - 0.5 + y, x - y < -2 ? PIPE[5] : x - y > 3 ? PIPE[2] : PIPE[4], 7);
        }
        for (let k = -3; k <= 3; k++) { set(n.x - 0.5 + k, n.R - 0.5, PIPE[3], 7); set(n.x - 0.5, n.R - 0.5 + k, PIPE[3], 7); }
        set(n.x - 0.5, n.R - 0.5, PIPE[5], 8);
        valves++;
      }
    }
    // cast shadows (45 degrees to the lower-right, length = height), then outline and composite
    const shadow = new Uint8Array(N);
    for (let p = 0; p < N; p++) {
      if (col[p] < 0) continue;
      const x = p % W, Rr = (p / W) | 0, h = Math.round(ht[p]);
      for (let t = 1; t <= h; t++) {
        const tx = x + t, tR = Rr - t;
        if (tx >= W || tR < 0) break;
        const q = tR * W + tx;
        if (col[q] >= 0 && ht[q] >= h - t) continue;
        shadow[q] = 1;
      }
    }
    const obj = (x, Rr) => x >= 0 && x < W && Rr >= 0 && Rr < H && col[Rr * W + x] >= 0;
    let px = 0;
    for (let p = 0; p < N; p++) {
      const x = p % W, Rr = (p / W) | 0;
      if (col[p] >= 0) {
        let c = col[p];
        if (!noLine[p]) {
          const lowerRightOpen = !obj(x + 1, Rr) || !obj(x, Rr - 1) || !obj(x + 1, Rr - 1);
          const upperLeftOpen = !obj(x - 1, Rr) || !obj(x, Rr + 1);
          if (lowerRightOpen && !upperLeftOpen) c = K;
        }
        r[p] = c;
        px++;
      } else if (shadow[p]) r[p] = shadowOf(r[p]);
    }
    return { px, nodes: nodes.length, edges: PIPES.edges.length, trestles, valves, caps };
  }
}
