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
const MIN_GORGE = 6, MIN_ROCK = 6;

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
    },
    material(ctx) {
      const { i, j, k } = ctx;
      if (k === K_CHASM || k === K_CLIFF) {
        // the largest component of the vertex's kind within one cell (smoothing moves edges by up to a cell)
        const [r, c] = cellOfVertex(i, j);
        let big = 0;
        for (let y = r - 1; y <= r + 1; y++) for (let x = c - 1; x <= c + 1; x++) if (kindAt(y, x) === k) big = Math.max(big, COMP[y][x]);
        if (k === K_CHASM) return big >= MIN_GORGE ? GORGE : ICE;
        return big >= MIN_ROCK ? ROCK : SNOW;
      }
      if (k === K_PIPE) {
        const [r, c] = cellOfVertex(i, j);
        return isPad(r, c) ? CONC : SNOW;
      }
      // bare-ice lakes: low-frequency blobs in open snow, clear of pipelines
      const [r, c] = cellOfVertex(i, j);
      const thr = 0.6 + 0.12 * Math.min(1, BUSY[r][c] / 0.25);
      if (!nearPipe(i, j, 1) && valueNoise(i, j, 5, 91) * 0.8 + valueNoise(i, j, 2, 92) * 0.2 > thr) return ICE;
      // rock nunataks break up the most open stretches (the semantic cliffs carry the rest)
      if (BUSY[r][c] < 0.15 && !nearPipe(i, j, 1) && valueNoise(i, j, 3, 93) > 0.8) return ROCK;
      return SNOW;
    },
    repair(a, b) {
      if (a === ROCK) return SNOW; // rock never touches ice, gorge or concrete
      if ((a === ICE || a === GORGE) && b !== SNOW) return a === ICE && b === GORGE ? GORGE : SNOW;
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
      { lo: GORGE, up: SNOW, name: 'gorge_snow', make: (m, kit) => kit.wang('ice_snow', m) },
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
      stats.blocks = stampBlocks(r, W, H, mats, KIT);
      stats.gorge = gorgePass(r, W, H, mats, { B, S, K, EDGE_LIT, isIce });
      stats.rock = rockPass(r, W, H, { isSnow, isRock, R, S, K });
      stats.drifts = driftPass(r, W, H, landmarks); // f4
      stats.pipes = paintPipes(r, W, H, { PIPE, STEEL, K, shadowOf, isIce });
      return stats;
    },
    landmarks: {
      pack: 'assets/sprites/classic_s9-landmarks',
      spritePrefix: 'v8p_lm_s9_',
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

  /**
   * Smooth the Wang stair-steps out of a mask's outline: blur the clamped signed distance (box radius `R0`), re-threshold,
   * and flip pixels near the outline: `flipIn(code)` / `flipOut(code)` give the new code or -1 (keep). Updates `m`.
   */
  function smoothMask(r, W, H, m, R0, flipIn, flipOut) {
    const N = W * H;
    const dOut = distanceField(m, W, H), dInM = distanceField(m.map((v) => v ^ 1), W, H);
    const sd = new Float32Array(N);
    for (let p = 0; p < N; p++) sd[p] = m[p] ? Math.min(dInM[p], 6) : -Math.min(dOut[p], 6);
    const tmp = new Float32Array(N), bl = new Float32Array(N);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { let a = 0, n = 0; for (let k = -R0; k <= R0; k++) { const xx = x + k; if (xx >= 0 && xx < W) { a += sd[y * W + xx]; n++; } } tmp[y * W + x] = a / n; }
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { let a = 0, n = 0; for (let k = -R0; k <= R0; k++) { const yy = y + k; if (yy >= 0 && yy < H) { a += tmp[yy * W + x]; n++; } } bl[y * W + x] = a / n; }
    let flips = 0;
    for (let p = 0; p < N; p++) {
      if (Math.abs(sd[p]) > 5) continue;
      const want = bl[p] > 0 ? 1 : 0;
      if (want === m[p]) continue;
      const c = want ? flipIn(r[p]) : flipOut(r[p]);
      if (c < 0) continue;
      r[p] = c; m[p] = want; flips++;
    }
    return flips;
  }

  /**
   * Glacier gorges (GORGE tiles): the floor drops one or two ramp steps (deeper toward the middle), the north wall face
   * shows under the north rim (dark, with vertical streaks), the rim casts a long hard shadow to the lower-right, and the
   * south rim gets a bright lit lip on the snow. Bare-ice lakes get a short shadow under their rim and a lit far edge.
   */
  function gorgePass(r, W, H, mats, { B, S, K, EDGE_LIT, isIce }) {
    const N = W * H;
    const gorge = new Uint8Array(N), lake = new Uint8Array(N);
    for (let Rr = 0; Rr < H; Rr++) for (let x = 0; x < W; x++) {
      const p = Rr * W + x;
      // f4: whole gorge tiles count as gorge whatever their colour (crevasse blocks hold snow-tone specks that made
      // false rims inside the void)
      if (tileMat(mats, x, Rr) === GORGE) { gorge[p] = 1; continue; }
      if (!isIce(r[p])) continue;
      if (tileHas(mats, x, Rr, GORGE)) gorge[p] = 1; else lake[p] = 1;
    }
    // smooth the Wang stair-steps out of both outlines: blur the clamped signed distance, re-threshold, flip only
    // between snow and ice (new ice takes the ice body, new snow the calm snow body)
    const isSn = (c) => c >= S[2] && c <= S[5];
    const flips = smoothMask(r, W, H, gorge, 5, (c) => (isSn(c) ? B[4] : -1), (c) => (isIce(c) || isSn(c) ? S[5] : -1)) // f4: radius 5 (no scalloped Wang edges)
      + smoothMask(r, W, H, lake, 3, (c) => (isSn(c) ? B[4] : -1), (c) => (isIce(c) ? S[5] : -1));
    const at = (m, x, Rr) => (x < 0 || x >= W || Rr < 0 || Rr >= H ? 0 : m[Rr * W + x]);
    const out = r.slice();
    let face = 0, shadow = 0, lip = 0;
    for (let Rr = 0; Rr < H; Rr++) for (let x = 0; x < W; x++) {
      const p = Rr * W + x;
      if (gorge[p]) {
        // f4: crevasse void. North/west: a lit, bevelled ice-cliff face (rim bevel, ice bands, a ledge line, icicles
        // hanging into the void); the void floor is deep blue-black with darker cracks; south/east: hard shadow and a
        // crisp dark edge under the far rim.
        const run = (dx, dR, max) => { for (let k = 1; k <= max; k++) if (!at(gorge, x + dx * k, Rr + dR * k)) return k; return 0; };
        const up = run(0, 1, 16), left = run(-1, 0, 4), down = run(0, -1, 5), right = run(1, 0, 4);
        // face height: 8-11 px, varying slowly along the rim; icicles hang 1-4 px below it
        const fh = 7 + Math.round(2 * valueNoise(x & 63, 0, 9, 515)); // 64 px periodic: rim tiles deduplicate
        const ice = hash(x & 31, 0, 512) < 0.22 ? 1 + Math.floor(hash(x & 31, 0, 516) * 3) : 0;
        const ledge = valueNoise(x & 63, 0, 6, 513) > 0.55;
        const stri = hash(x & 31, 0, 514) < 0.28; // vertical striation in the ice face
        let c;
        if (up && up <= fh + ice) {
          if (up > fh) c = up === fh + ice ? B[3] : B[4]; // icicle (lit against the void)
          else if (up === 1) c = RIM;
          else if (up === 2) c = B[5];
          else if (up <= 4) c = stri ? B[3] : B[4];
          else if (up === 5 && ledge) c = B[5]; // ledge line
          else if (up === 6 && ledge) c = B[2]; // its shadow
          else if (up <= fh - 2) c = stri ? B[2] : B[3];
          else c = up === fh ? B[1] : B[2];
          face++;
        } else if (left && left <= 3) {
          c = left === 1 ? B[4] : left === 2 ? B[3] : B[2]; // bevelled west face
          face++;
        } else {
          const crack = r[p] <= B[1];
          c = crack ? V0 : V2;
          // sparse ice debris shelves on the void floor: a short lit sliver with its shadow below
          const sx = (x >> 3) & 3, sy = (Rr >> 3) & 3, lx = x & 7, ly = Rr & 7; // 32 px periodic slivers
          if (!crack && hash(sx, sy, 517) < 0.25 && ly === 3 && lx < 5) c = V3;
          else if (!crack && hash(sx, sy, 517) < 0.25 && ly === 2 && lx > 0 && lx < 6) c = V1;
          if (up && up <= fh + ice + 3) c = V1; // the face's foot stays in deep shade
          if ((down && down <= 3) || (right && right <= 2)) { c = V0; shadow++; } // hard shadow under the far rim
          if (down === 1 || right === 1) c = K;
        }
        out[p] = c;
        continue;
      }
      if (lake[p]) {
        // lake: snow rim casts a 2 px shadow onto the ice (upper-left inner edge)
        let sh = false;
        for (let k = 1; k <= 2 && !sh; k++) sh = isSnowAt(x - k, Rr + k) || isSnowAt(x, Rr + k);
        if (sh && r[p] >= B[3]) out[p] = B[2];
        continue;
      }
      // snow: lit lip along the south rim of a gorge (gorge directly above) and the lower-right rim of a lake
      if (r[p] >= S[2] && r[p] <= S[5]) {
        if (at(gorge, x, Rr - 1) || at(gorge, x + 1, Rr)) { out[p] = CREST; lip++; } // f4: cornice over the lit N/W cliff
        else if (at(gorge, x, Rr + 1) || at(gorge, x - 1, Rr)) out[p] = S[3]; // far (S/E) rim: a cool lip
        else if (at(lake, x, Rr + 1) || at(lake, x - 1, Rr)) out[p] = S[5];
      }
    }
    function isSnowAt(x, Rr) { return x >= 0 && x < W && Rr >= 0 && Rr < H && r[Rr * W + x] >= S[0] && r[Rr * W + x] <= S[5]; }
    r.set(out);
    return { flips, face, shadow, lip };
  }

  /**
   * f4: wind drifts on the open snow: long low lenses along the wind (WNW -> ESE), a lit crest band on the windward
   * (north) slope and a cool lee band with a crisp toe on the south side, so the calm snow shows visible drifts. Only
   * on uninterrupted snow body, clear of pipelines, gorges, rock and landmarks.
   */
  function driftPass(r, W, H, landmarks) {
    const body = (c) => c === S[5] || c === S[4];
    const boxes = landmarks.map((l) => ({ x0: l.x + 1 - 6, x1: l.x + 1 + l.w + 10, R0: l.y - l.h + 8 - 12, R1: l.y + 8 + 6 }));
    const CW = 52, CH = 40;
    let n = 0;
    for (let gy = 0; gy * CH < H; gy++) for (let gx = 0; gx * CW < W + CW; gx++) {
      if (hash(gx, gy, 701) < 0.2) continue;
      const cx = gx * CW + hash(gx, gy, 702) * CW - 10, cR = gy * CH + hash(gx, gy, 703) * CH;
      const L = 34 + hash(gx, gy, 704) * 44, w = 5.5 + hash(gx, gy, 705) * 3.5;
      const ang = -0.3 - hash(gx, gy, 706) * 0.25; // long axis tilted down to the east (screen space)
      const ax = Math.cos(ang), ay = Math.sin(ang); // screen y down
      const bend = (hash(gx, gy, 707) - 0.5) * 0.5;
      const px = [];
      const rx = Math.ceil(L / 2 + w + 2);
      let ok = true;
      for (let dy = -rx; dy <= rx && ok; dy++) for (let dx = -rx; dx <= rx && ok; dx++) {
        const x = Math.round(cx) + dx, Rr = Math.round(cR) - dy; // dy: screen down = R - 1
        const u = dx * ax + dy * ay, v0 = -dx * ay + dy * ax; // v > 0: screen south of the axis
        const t = (2 * u) / L;
        if (Math.abs(t) > 1) continue;
        const v = v0 - bend * L * 0.5 * (1 - t * t); // bow the drift downwind
        const hw = w * Math.sqrt(1 - t * t);
        if (Math.abs(v) > hw + 2) continue;
        if (x < 0 || x >= W || Rr < 0 || Rr >= H) { ok = false; break; }
        const c = r[Rr * W + x];
        if (!body(c) && c !== S[3]) { ok = false; break; }
        if (boxes.some((b) => x >= b.x0 && x <= b.x1 && Rr >= b.R0 && Rr <= b.R1)) { ok = false; break; }
        const cr = Math.floor((Rr - 8) / 16), cc = Math.floor((x - 1) / COL_W);
        if (kindAt(cr, cc) === K_PIPE || kindAt(cr, cc) === K_CHASM) ok = false;
        if (Math.abs(v) <= hw) px.push([Rr * W + x, v / Math.max(hw, 0.01), hw, v]);
      }
      if (!ok || px.length < 40) continue;
      for (const [p, f, hw, v] of px) {
        if (hw < 1.2) continue;
        // windward feather: wind ripple lines (1 px CREST every 3 px) fade the lit slope into the snow body
        if (f < -0.5) { if (f > -0.92 && Math.round(v + hw) % 3 === 0) r[p] = CREST; continue; }
        // f in [-1, 1]: -1 = north (windward) edge, +1 = south (lee) toe
        r[p] = f < 0.08 ? CREST : f < 0.4 ? S[3] : f < 0.78 ? S[4] : S[5]; // lit slope, crisp lee face, fading toe
      }
      n++;
    }
    return n;
  }

  /** Rock outcrops: lit rim (R4) facing the light, dark rim (#0b0d1a) facing away, hard 5 px shadow on the snow. */
  function rockPass(r, W, H, { isSnow, isRock, R, S, K }) {
    // close the scree into solid outcrops: snow gaps within 3 px of rock on both sides become rock body
    const N = W * H, rock = new Uint8Array(N);
    for (let p = 0; p < N; p++) rock[p] = isRock(r[p]) ? 1 : 0;
    const dRock = distanceField(rock, W, H);
    const grown = dRock.map((d) => (d <= 3 ? 1 : 0));
    const dOut = distanceField(grown.map((v) => v ^ 1), W, H);
    for (let p = 0; p < N; p++) if (!rock[p] && dOut[p] > 3 && (isSnow(r[p]) || r[p] === K)) { r[p] = R[2]; rock[p] = 1; }
    smoothMask(r, W, H, rock, 4, (c) => (isSnow(c) ? R[2] : -1), (c) => (isRock(c) || c === K ? S[5] : -1));
    // facets: height = distance to the outline (ridges on the medial axis); slopes facing the top-left light step one
    // tone up, slopes facing away one tone down
    const hgt = distanceField(rock.map((v) => v ^ 1), W, H);
    const hAt = (x, Rr) => (x < 0 || x >= W || Rr < 0 || Rr >= H ? 0 : Math.min(7, hgt[Rr * W + x]));
    const tone = (c) => (c === R[3] || c === R[4] ? 3 : c === R[2] || c === R[1] ? 2 : 1);
    const facet = r.slice();
    for (let Rr = 0; Rr < H; Rr++) for (let x = 0; x < W; x++) {
      const p = Rr * W + x;
      if (!rock[p] || !(isRock(r[p]) || r[p] === K)) continue;
      const g = (hAt(x + 1, Rr) - hAt(x - 1, Rr)) + (hAt(x, Rr - 1) - hAt(x, Rr + 1)); // > 0: slope faces up-left
      const t = Math.max(0, Math.min(4, (r[p] === K ? 1 : tone(r[p])) + (g > 0.6 ? 1 : g < -0.6 ? -2 : 0)));
      facet[p] = R[t];
    }
    r.set(facet);
    const at = (x, Rr) => (x < 0 || x >= W || Rr < 0 || Rr >= H ? 0 : r[Rr * W + x]);
    const out = r.slice();
    let shadow = 0;
    for (let Rr = 0; Rr < H; Rr++) for (let x = 0; x < W; x++) {
      const p = Rr * W + x, c = r[p];
      if (isSnow(c)) {
        let sh = false;
        for (let k = 1; k <= 5 && !sh; k++) sh = isRock(at(x - k, Rr + k)) || (k <= 3 && (isRock(at(x - k, Rr)) || isRock(at(x, Rr + k))));
        if (sh) { out[p] = c >= S[3] ? S[1] : S[0]; shadow++; }
        continue;
      }
      if (isRock(c) || (c === K && (isRock(at(x - 1, Rr)) || isRock(at(x + 1, Rr))))) {
        // consolidate the boulder scree into one bold mass (gaps and deep shade -> R1, R3 -> R2, highlights -> R3)
        out[p] = c === K || c === R[0] || c === R[1] ? R[1] : c === R[2] || c === R[3] ? R[2] : R[3];
        if (isSnow(at(x - 1, Rr)) || isSnow(at(x, Rr + 1))) out[p] = R[4];
        else if (isSnow(at(x - 1, Rr + 1)) || isSnow(at(x - 2, Rr)) || isSnow(at(x, Rr + 2))) out[p] = R[3];
        else if (isSnow(at(x + 1, Rr)) || isSnow(at(x, Rr - 1))) out[p] = K;
        else if (isSnow(at(x + 1, Rr - 1))) out[p] = R[0];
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
