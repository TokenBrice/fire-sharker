// Core sector stage-pipeline front end (plan §5.3, report G P1-3, task b1).
// Instead of a Classic semantic grid (classicTilemaps.ts), rasterises a Core sector's analytic `BiomeTerrainField`
// (`sampleSurfaceAtWorld` and friends) onto the same 16 px dual-grid vertex lattice per chunk (segment body chunks,
// loopable filler chunks, and transition seam chunks), then reuses the exact same tile library, Wang sets, woven sea,
// coast pass, landmark placement, deduplication, and encoding as `assemble.mjs`.
//
// Chunk coordinate convention (local wy in [0, rows * 16), zero half-tile shift so loop/seam boundaries align cleanly):
//   Tile row r in [0, rows) spans local wy in [16r, 16r + 16), bounded by vertex rows j = r (south) and j = r + 1 (north).
//   Inside tile (i, r), local pixel (lx, ly) with ly = 0 north..15 south sits at x = 16i - 1 + lx, local wy = 16r + 15 - ly.
//   Every chunk is padded by PAD_ROWS tile rows south and north during smoothing, coast pass, and land pass (cyclically
//   for `loop: true`, or from `southSeam` / `northSeam` for non-loop chunks), then cropped back to [0, rows) and
//   deduplicated into one shared tileset (`tileset.{png,json}`) + Core chunk map (`assets/maps/<stage>.json`, v4).
import { existsSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { join, resolve as pathResolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { encodePng, scaleNearest } from '../../gfx/png.mjs';
import {
  LATTICE_COLS, MAP_COLS, ORIGIN_X, SEA_FRAMES, SPECIAL_BASE, SPECIAL_COUNT, TILE,
  forEachGlint, resolveSea,
} from '../../../src/render/terrain/stageTiles/geometry.ts';
import { loadStagePalette } from '../palette.mjs';
import { loadKit } from './kit.mjs';
import { FIELD_W, SEM_COLS, SEM_ROW_H, allowedPairs, hash, pairKey, semIsWater } from './lattice.mjs';
import { placeLandmarks } from './landmarks.mjs';
import { CODE, PAT, VARIANTS, createSea } from './sea.mjs';
import { at, inT } from './tileops.mjs';

const SHEET_COLS = 16;
const DEFAULT_PAD_ROWS = 4;
const COL_W = FIELD_W / SEM_COLS;

let tsHooksInstalled = false;
/**
 * Install lightweight Node ESM resolve hooks mapping `@content/*`, `@sim/*`, `@render/*` and extensionless TS imports
 * so Core stage configs can directly import `src/render/terrain/sector*.ts` and call `sampleSurfaceAtWorld`.
 */
export function installTsHooks(root) {
  if (tsHooksInstalled) return;
  tsHooksInstalled = true;
  const ALIASES = { '@content/': 'src/content/', '@sim/': 'src/sim/', '@render/': 'src/render/' };
  registerHooks({
    resolve(specifier, context, next) {
      for (const [prefix, target] of Object.entries(ALIASES)) {
        if (specifier.startsWith(prefix)) {
          const base = pathResolve(root, target + specifier.slice(prefix.length));
          const file = existsSync(`${base}.ts`) ? `${base}.ts` : existsSync(`${base}/index.ts`) ? `${base}/index.ts` : base;
          return { url: pathToFileURL(file).href, shortCircuit: true };
        }
      }
      if ((specifier.startsWith('./') || specifier.startsWith('../')) && !/\.\w+$/.test(specifier) && context.parentURL?.startsWith('file:')) {
        const base = pathResolve(fileURLToPath(context.parentURL), '..', specifier);
        if (existsSync(`${base}.ts`)) return { url: pathToFileURL(`${base}.ts`).href, shortCircuit: true };
        if (existsSync(`${base}/index.ts`)) return { url: pathToFileURL(`${base}/index.ts`).href, shortCircuit: true };
      }
      return next(specifier, context);
    },
  });
}

const mod = (a, n) => ((a % n) + n) % n;

/** Locate pixel (x, localWy) inside a chunk of `rows` tile rows (local wy in [0, rows * 16)). */
export function locateChunkPixel(x, localWy, rows) {
  const xi = Math.floor(x) - ORIGIN_X;
  const wyi = Math.floor(localWy);
  const col = Math.max(0, Math.min(MAP_COLS - 1, Math.floor(xi / TILE)));
  const row = Math.max(0, Math.min(rows - 1, Math.floor(wyi / TILE)));
  const lx = Math.max(0, Math.min(TILE - 1, xi - col * TILE));
  const ly = Math.max(0, Math.min(TILE - 1, TILE - 1 - (wyi - row * TILE)));
  return { row, col, lx, ly };
}

/** Padded kind lattice covering vertex rows j in [-pad .. rows + pad]. */
class PaddedKindLattice {
  constructor(rows, pad, loop) {
    this.rows = rows;
    this.pad = pad;
    this.loop = loop;
    this.jMin = -pad;
    this.jMax = rows + pad;
    this.span = this.jMax - this.jMin + 1;
    this.k = new Uint8Array(LATTICE_COLS * this.span);
  }
  idx(i, j) {
    const ci = Math.max(0, Math.min(LATTICE_COLS - 1, i));
    const cj = Math.max(this.jMin, Math.min(this.jMax, j));
    return (cj - this.jMin) * LATTICE_COLS + ci;
  }
  get(i, j) { return this.k[this.idx(i, j)]; }
  set(i, j, v) {
    if (this.loop) {
      const jm = mod(j, this.rows);
      for (let jj = this.jMin; jj <= this.jMax; jj++) {
        if (mod(jj, this.rows) === jm) this.k[this.idx(i, jj)] = v;
      }
    } else {
      this.k[this.idx(i, j)] = v;
    }
  }
}

/** Rasterise a chunk's analytic sampler onto the padded vertex lattice (disc-weighted mode like `smoothKinds`). */
function rasteriseChunkKinds(chunk, semantic, pad) {
  const { rows, loop = false, worldOriginY = 0, sample } = chunk;
  const waterKind = semantic.waterKind ?? 0;
  const bonus = semantic.waterBonus ?? 1.12;
  const isWater = chunk.isWaterKind ?? semIsWater;
  const R = chunk.smoothR ?? semantic.smoothR ?? 6;
  const southSeam = chunk.southSeam ?? (() => waterKind);
  const northSeam = chunk.northSeam ?? (() => waterKind);
  const lat = new PaddedKindLattice(rows, pad, loop);
  const chunkH = rows * TILE;

  const evalKind = (x, localWy) => {
    const cx = Math.max(0, Math.min(FIELD_W - 1, x));
    if (loop) return sample(cx, worldOriginY + mod(localWy, chunkH));
    if (localWy < 0) return southSeam(cx);
    if (localWy >= chunkH) return northSeam(cx);
    return sample(cx, worldOriginY + localWy);
  };

  const samples = [];
  if (R > 0) {
    for (let dy = -R; dy <= R; dy += 2) {
      for (let dx = -R; dx <= R; dx += 2) {
        const d = Math.hypot(dx, dy);
        if (d <= R) samples.push([dx, dy, 1 - (0.5 * d) / R]);
      }
    }
  }

  const jStart = loop ? 0 : -pad;
  const jEnd = loop ? rows - 1 : rows + pad;
  for (let j = jStart; j <= jEnd; j++) {
    for (let i = 0; i < LATTICE_COLS; i++) {
      const x = TILE * i + ORIGIN_X;
      const y = TILE * j;
      if (!loop && (j <= 0 || j >= rows)) {
        const k = j <= 0 ? southSeam(Math.max(0, Math.min(FIELD_W - 1, x))) : northSeam(Math.max(0, Math.min(FIELD_W - 1, x)));
        lat.set(i, j, isWater(k) ? waterKind : semantic.classOf(k));
        continue;
      }
      if (R <= 0) {
        const k = evalKind(x, y);
        lat.set(i, j, isWater(k) ? waterKind : semantic.classOf(k));
        continue;
      }
      const w = new Map();
      for (const [dx, dy, s] of samples) {
        const k = evalKind(x + dx, y + dy);
        const key = isWater(k) ? waterKind : semantic.classOf(k);
        w.set(key, (w.get(key) ?? 0) + s * (key === waterKind ? bonus : 1));
      }
      let best = semantic.defaultClass;
      let bw = -1;
      for (const [key, v] of [...w].sort((a, b) => a[0] - b[0])) {
        if (v > bw) { bw = v; best = key; }
      }
      lat.set(i, j, best);
    }
  }
  return lat;
}

/** Derive visual materials on the padded chunk lattice and repair disallowed adjacent pairs (never crossing water/land). */
function deriveChunkMaterials(kinds, chunk, { waterMaterial, waterMaterialFn, material, repair, allowed, materialCount }) { // g6
  const { rows, pad, loop, jMin, jMax, span } = kinds;
  const isWater = chunk.isWaterKind ?? semIsWater;
  const m = new Uint8Array(LATTICE_COLS * span);
  const atV = (i, j) => (Math.max(jMin, Math.min(jMax, j)) - jMin) * LATTICE_COLS + Math.max(0, Math.min(LATTICE_COLS - 1, i));
  const water = (i, j) => isWater(kinds.get(i, j));
  const wdist = (i, j) => {
    let best = 9;
    for (let dj = -2; dj <= 2; dj++) {
      for (let di = -2; di <= 2; di++) {
        if (water(i + di, j + dj)) best = Math.min(best, Math.max(Math.abs(di), Math.abs(dj)));
      }
    }
    return best;
  };
  const jStart = loop ? 0 : jMin;
  const jEnd = loop ? rows - 1 : jMax;
  for (let j = jStart; j <= jEnd; j++) {
    for (let i = 0; i < LATTICE_COLS; i++) {
      const k = kinds.get(i, j);
      const x = TILE * i + ORIGIN_X;
      const wy = TILE * j;
      const mat = isWater(k)
        ? (waterMaterialFn ? waterMaterialFn({ i, j, k, wd: wdist(i, j), chunk, x, wy, worldY: (chunk.worldOriginY ?? 0) + wy }) : waterMaterial) // g6
        : material({ i, j, k, wd: wdist(i, j), chunk, x, wy, worldY: (chunk.worldOriginY ?? 0) + wy });
      // end g6
      if (loop) {
        for (let jj = jMin; jj <= jMax; jj++) if (mod(jj, rows) === j) m[atV(i, jj)] = mat;
      } else {
        m[atV(i, j)] = mat;
      }
    }
  }
  for (let pass = 0; pass < 20; pass++) {
    let changed = 0;
    for (let j = jStart; j <= jEnd; j++) {
      for (let i = 0; i < LATTICE_COLS; i++) {
        const a = m[atV(i, j)];
        for (let dj = -1; dj <= 1; dj++) {
          for (let di = -1; di <= 1; di++) {
            const ii = i + di;
            const jj = j + dj;
            if (ii < 0 || ii >= LATTICE_COLS || jj < jMin || jj > jMax) continue;
            const b = m[atV(ii, jj)];
            if (allowed.has(pairKey(a, b))) continue;
            const to = repair(a, b, { i, j, chunk });
            if (to !== undefined && to !== a) {
              if (loop) {
                for (let j2 = jMin; j2 <= jMax; j2++) if (mod(j2, rows) === j) m[atV(i, j2)] = to;
              } else {
                m[atV(i, j)] = to;
              }
              changed++;
            }
          }
        }
      }
    }
    if (!changed) break;
  }
  const count = new Array(materialCount).fill(0);
  for (let j = 0; j <= rows; j++) for (let i = 0; i < LATTICE_COLS; i++) count[m[atV(i, j)]]++;
  return {
    rows,
    pad,
    m,
    count,
    get: (i, j) => m[atV(i, loop ? mod(j, rows) : j)],
  };
}

/** Build the default check points for a chunk: 20-column × rows grid (like Classic semanticCentres) + custom points. */
function buildCheckPoints(chunk) {
  const { rows, worldOriginY = 0, sample } = chunk;
  const isWater = chunk.isWaterKind ?? semIsWater;
  const out = [];
  for (let r = 0; r < rows; r++) {
    const y = r * SEM_ROW_H + SEM_ROW_H / 2;
    for (let c = 0; c < SEM_COLS; c++) {
      const x = (c + 0.5) * COL_W;
      const k = sample(x, worldOriginY + y);
      out.push({ x, y, kind: k, water: isWater(k) });
    }
  }
  if (chunk.checkPoints) {
    for (const pt of chunk.checkPoints) {
      const k = pt.kind ?? sample(pt.x, worldOriginY + pt.y);
      out.push({ x: pt.x, y: pt.y, kind: k, water: pt.water ?? isWater(k) });
    }
  }
  return out;
}

/**
 * Assemble one Core sector stage into a shared tileset (`assets/tiles/<stage>/tileset.{png,json}`) and a Core v4
 * chunk map (`assets/maps/<stage>.json`). Reuses the exact same palette, kit, Wang, sea, landmark, dedupe and encode
 * passes as Classic `assembleStage`.
 */
export function assembleCoreStage(root, modObj, opts = {}) {
  installTsHooks(root);
  const { stage, sectorId } = modObj;
  const P = loadStagePalette(join(root, modObj.palette.file), modObj.palette.order);
  const cfg = modObj.define({ P, root });
  const W8 = cfg.water;
  const sea = createSea(W8);
  const isWaterCode = sea.isSeaCode;
  const weave = opts.weave ?? W8.weave ?? 'A';
  const [wlo, whi] = sea.waterCodes;
  const kitRemap = cfg.kit?.keepWaterCodes ? (c) => c : (c) => (c >= wlo && c <= whi ? CODE.DEEP : c); // g6
  const kit = cfg.kit === null
    ? null
    : loadKit(root, cfg.kit ?? { index: `assets/tiles/${stage}/kit.json` }, P, kitRemap);
  // end g6
  const matCount = modObj.materials.length;

  // ── 1. Tile library (identical to Classic assemble.mjs) ──────────────────────────────────────────────────────────
  const tiles = [];
  const tileNames = [];
  const add = (name, codes) => { tiles.push(codes); tileNames.push(name); return tiles.length - 1; };
  const base = new Map();
  for (const [m, list] of Object.entries(cfg.bases(kit))) base.set(Number(m), list.map(([name, codes]) => add(name, codes)));
  const named = new Map();
  for (const [name, codes] of cfg.extras?.(kit) ?? []) named.set(name, add(name, codes));
  const byName = (name) => {
    if (!named.has(name)) throw new Error(`no extra tile ${name}`);
    return named.get(name);
  };
  const wang = new Map();
  for (const t of cfg.transitions) {
    const ids = new Array(16);
    for (let mask = 1; mask < 15; mask++) ids[mask] = add(`${t.name}_m${mask}`, t.make(mask, kit));
    wang.set(pairKey(t.lo, t.up), ids);
  }
  const allowed = allowedPairs(matCount, cfg.transitions);
  const pickBase = cfg.pickBase ?? ((m, ids, i, j) => ids[Math.floor(hash(i, j, 40 + m) * ids.length)]);
  const waterKind = cfg.semantic.waterKind ?? 0;
  const deriveOpts = { waterMaterial: W8.material, waterMaterialFn: cfg.waterMaterial ?? null, material: cfg.material, repair: cfg.repair, allowed, materialCount: matCount }; // g6

  const patchedIds = new Map();
  function patchTile(id, list) {
    const key = `${id}:${JSON.stringify(list)}`;
    if (patchedIds.has(key)) return patchedIds.get(key);
    const t = tiles[id].slice();
    for (const { lx, ly, water } of list) {
      let src = water ? CODE.DEEP : W8.beach.fill;
      let bestD = 99;
      for (let p = 0; p < 256; p++) {
        if (isWaterCode(t[p]) !== water) continue;
        const d = Math.hypot((p & 15) - lx, (p >> 4) - ly);
        if (d < bestD) { bestD = d; src = t[p]; }
      }
      for (let y = ly - 1; y <= ly; y++) {
        for (let x = lx - 1; x <= lx + 1; x++) {
          if (inT(x, y) && isWaterCode(t[at(x, y)]) !== water) t[at(x, y)] = src;
        }
      }
    }
    const nid = add(`${tileNames[id]}+notch`, t);
    patchedIds.set(key, nid);
    return nid;
  }

  // ── 2. Assemble each Core chunk, sharing one deduplicated output tileset ─────────────────────────────────────────
  const outTiles = [];
  const outNames = [];
  const tileKey = new Map();
  const outChunks = {};
  const chunkStats = {};
  const previewChunks = {};
  let totalCentres = 0;
  let totalOk = 0;
  let totalAreaAgree = 0;
  let totalAreaSamples = 0;
  let landmarkPack = { sprites: [] };
  let landmarkPackImg = null;

  for (const chunk of cfg.core.chunks) {
    const { id: chunkId, rows, loop = false, worldOriginY = 0 } = chunk;
    const pad = chunk.padRows ?? DEFAULT_PAD_ROWS;
    const pRows = rows + 2 * pad;
    const kinds = rasteriseChunkKinds(chunk, cfg.semantic, pad);
    const checkPts = buildCheckPoints(chunk);
    const isWater = chunk.isWaterKind ?? semIsWater;

    const selectPaddedTiles = (mats) => {
      const cells = new Uint16Array(pRows * MAP_COLS);
      for (let pr = 0; pr < pRows; pr++) {
        const j = pr - pad;
        const jPick = loop ? mod(j, rows) : j;
        for (let i = 0; i < MAP_COLS; i++) {
          const nw = mats.get(i, j + 1);
          const ne = mats.get(i + 1, j + 1);
          const sw = mats.get(i, j);
          const se = mats.get(i + 1, j);
          const set = [...new Set([nw, ne, sw, se])];
          let tid;
          if (set.length === 1) {
            const ids = base.get(set[0]);
            if (!ids) throw new Error(`material ${modObj.materials[set[0]]} has no base tiles`);
            tid = pickBase(set[0], ids, i, jPick, chunk);
            if (cfg.tileAt) tid = cfg.tileAt(i, jPick, set[0], tid, byName, chunk);
          } else if (set.length > 2 && cfg.composeTile) {
            const codes = cfg.composeTile({ nw, ne, sw, se }, kit);
            if (!codes) throw new Error(`chunk ${chunkId} tile ${i},${j}: materials ${set}`);
            const key = `compose:${Buffer.from(codes).toString('latin1')}`;
            if (!named.has(key)) named.set(key, add(`compose_${set.join('_')}_${named.size}`, codes));
            tid = named.get(key);
          } else {
            if (set.length > 2) throw new Error(`chunk ${chunkId} tile ${i},${j}: materials ${set}`);
            const pair = cfg.transitions.find((t) => set.includes(t.lo) && set.includes(t.up));
            if (!pair) throw new Error(`chunk ${chunkId} tile ${i},${j}: no transition for ${set.map((m) => modObj.materials[m])}`);
            const up = pair.up;
            const mask = (nw === up ? 1 : 0) | (ne === up ? 2 : 0) | (sw === up ? 4 : 0) | (se === up ? 8 : 0);
            tid = wang.get(pairKey(pair.lo, up))[mask];
          }
          cells[pr * MAP_COLS + i] = tid;
        }
      }
      return cells;
    };

    const codeAtPadded = (cells, x, localWy) => {
      const { row, col, lx, ly } = locateChunkPixel(x, localWy, rows);
      const tid = cells[(row + pad) * MAP_COLS + col];
      return tiles[tid][(ly << 4) | lx];
    };

    // Pinning pass (identical strategy to assemble.mjs)
    const patches = new Map();
    const pinned = new Map();
    let mats;
    let paddedCells;
    let pinPasses = 0;
    for (; ; pinPasses++) {
      mats = deriveChunkMaterials(kinds, chunk, deriveOpts);
      paddedCells = selectPaddedTiles(mats);
      for (const [key, list] of patches) {
        const [r, c] = key.split(',').map(Number);
        paddedCells[(r + pad) * MAP_COLS + c] = patchTile(paddedCells[(r + pad) * MAP_COLS + c], list);
      }
      let fixes = 0;
      const wrong = [];
      for (let idx = 0; idx < checkPts.length; idx++) {
        const pt = checkPts[idx];
        if (isWaterCode(codeAtPadded(paddedCells, pt.x, pt.y)) === pt.water) continue;
        const l0 = locateChunkPixel(pt.x, pt.y, rows);
        wrong.push(`(${pt.x.toFixed(1)},${pt.y.toFixed(1)}) want=${pt.water ? 'water' : 'land'} in ${tileNames[paddedCells[(l0.row + pad) * MAP_COLS + l0.col]]}`);
        const n = (pinned.get(idx) ?? 0) + 1;
        pinned.set(idx, n);
        fixes++;
        const vi = Math.round((pt.x - ORIGIN_X) / TILE);
        const vj = Math.round(pt.y / TILE);
        const canPinVertex = loop || (vj > 0 && vj < rows);
        if (n > 3 || !canPinVertex) {
          const pk = `${l0.row},${l0.col}`;
          patches.set(pk, [...(patches.get(pk) ?? []), { lx: l0.lx, ly: l0.ly, water: pt.water }]);
          continue;
        }
        const kind = pt.water ? waterKind : pt.kind;
        kinds.set(vi, vj, kind);
        if (n > 1) {
          const loI = Math.floor((pt.x - ORIGIN_X) / TILE);
          const loJ = Math.floor(pt.y / TILE);
          for (const jj of [loJ, loJ + 1]) {
            if (loop || (jj > 0 && jj < rows)) {
              kinds.set(loI, jj, kind);
              kinds.set(loI + 1, jj, kind);
            }
          }
        }
      }
      if (!fixes) break;
      if (pinPasses > 40) throw new Error(`chunk ${chunkId}: pinning did not converge: ${wrong.slice(0, 6).join('; ')}`);
    }

    // Landmarks for this chunk (reusing placeLandmarks from landmarks.mjs!)
    const lmSpec = chunk.landmarks === null ? null : chunk.landmarks ? { ...cfg.landmarks, ...chunk.landmarks } : cfg.landmarks;
    // Wrap mats so placeLandmarks's `(y - ORIGIN_Y) / TILE` aligns with chunk vertex row `y / TILE`
    const lmMats = {
      get: (i, j) => mats.get(i, j),
    };
    const { landmarks, pack, packImg } = lmSpec
      ? placeLandmarks(root, lmSpec, lmMats, rows * TILE, W8.material)
      : { landmarks: [], pack: { sprites: [] }, packImg: null };
    if (packImg) { landmarkPack = pack; landmarkPackImg = packImg; }

    // Expand padded raster, run woven sea + coast pass + landPass, then crop [pad .. pad + rows)
    const RW = MAP_COLS * TILE;
    const pRH = pRows * TILE;
    const raster = new Uint8Array(RW * pRH);
    const quay = new Uint8Array(RW * pRH);
    for (let pr = 0; pr < pRows; pr++) {
      for (let i = 0; i < MAP_COLS; i++) {
        const tid = paddedCells[pr * MAP_COLS + i];
        const isQuay = W8.hardEdgeTiles ? W8.hardEdgeTiles.test(tileNames[tid]) : false;
        for (let ly = 0; ly < 16; ly++) {
          for (let lx = 0; lx < 16; lx++) {
            const p = (pr * 16 + 15 - ly) * RW + i * 16 + lx;
            raster[p] = tiles[tid][(ly << 4) | lx];
            quay[p] = isQuay ? 1 : 0;
          }
        }
      }
    }

    const locked = new Uint8Array(RW * pRH);
    for (const pt of checkPts) {
      const px = Math.floor(pt.x) - ORIGIN_X;
      const R = pad * TILE + Math.floor(pt.y);
      for (let dy = -2; dy <= 2; dy++) {
        for (let dx = -2; dx <= 2; dx++) {
          if (R + dy >= 0 && R + dy < pRH && px + dx >= 0 && px + dx < RW) locked[(R + dy) * RW + px + dx] = 1;
        }
      }
    }
    if (chunk.lockPixel) {
      for (let R = 0; R < pRH; R++) {
        const localWy = R - pad * TILE;
        for (let px = 0; px < RW; px++) {
          if (chunk.lockPixel(px + ORIGIN_X, localWy)) locked[R * RW + px] = 1;
        }
      }
    }
    // Lock chunk join seam strips so smoothCoast never breaks join symmetry
    if (!loop) {
      for (let R = 0; R < pad * TILE + 2; R++) locked.fill(1, R * RW, (R + 1) * RW);
      for (let R = (pad + rows) * TILE - 2; R < pRH; R++) locked.fill(1, R * RW, (R + 1) * RW);
    }

    const semKindAt = (px, R) => {
      const x = Math.max(0, Math.min(FIELD_W - 1, px + ORIGIN_X));
      const localWy = R - pad * TILE;
      return chunk.sample(x, worldOriginY + (loop ? mod(localWy, rows * TILE) : localWy));
    };
    const seamMargin = chunk.seamMargin ?? (pad * TILE + 16);
    const seaStats = sea.paint(raster, quay, RW, pRH, { locked, landmarks, seamMargin, semKindAt });
    const landCtx = {
      chunk,
      landmarks,
      mats,
      sea,
      padRows: pad,
      wyOfR: (R) => R - pad * TILE,
      worldYOfR: (R) => worldOriginY + (R - pad * TILE),
      rOfWy: (localWy) => pad * TILE + localWy,
      locked,
    };
    const landStats = cfg.landPass ? cfg.landPass(raster, RW, pRH, landCtx) : {};

    // Crop [pad .. pad + rows) into deduplicated 16x16 tiles
    const chunkCells = new Uint16Array(rows * MAP_COLS);
    for (let r = 0; r < rows; r++) {
      const pr = r + pad;
      for (let i = 0; i < MAP_COLS; i++) {
        const t = new Uint8Array(256);
        for (let ly = 0; ly < 16; ly++) {
          for (let lx = 0; lx < 16; lx++) t[(ly << 4) | lx] = raster[(pr * 16 + 15 - ly) * RW + i * 16 + lx];
        }
        const key = Buffer.from(t).toString('latin1');
        let tid = tileKey.get(key);
        if (tid === undefined) {
          tid = outTiles.length;
          tileKey.set(key, tid);
          outTiles.push(t);
          const srcTid = paddedCells[pr * MAP_COLS + i];
          const src = tileNames[srcTid];
          outNames.push(Buffer.from(tiles[srcTid]).equals(Buffer.from(t)) ? src : `${src}~${tid}`);
        }
        chunkCells[r * MAP_COLS + i] = tid;
      }
    }

    // Final verification: 100% checkPoint water/solid agreement AFTER coast & land passes
    const finalCodeAt = (x, localWy) => {
      const { row, col, lx, ly } = locateChunkPixel(x, localWy, rows);
      return outTiles[chunkCells[row * MAP_COLS + col]][(ly << 4) | lx];
    };
    let ok = 0;
    const finalBad = [];
    for (const pt of checkPts) {
      if (isWaterCode(finalCodeAt(pt.x, pt.y)) === pt.water) ok++;
      else if (finalBad.length < 6) finalBad.push(`(${pt.x.toFixed(1)},${pt.y.toFixed(1)}) want=${pt.water ? 'water' : 'land'}`);
    }
    if (ok !== checkPts.length) {
      throw new Error(`chunk ${chunkId}: coast/land pass broke water/solid agreement on ${checkPts.length - ok} check points: ${finalBad.join('; ')}`);
    }
    let areaOk = 0;
    let areaTot = 0;
    for (let y = 0; y < rows * TILE; y += 2) {
      for (let x = 0; x < FIELD_W; x += 2) {
        areaTot++;
        if (isWaterCode(finalCodeAt(x, y)) === isWater(chunk.sample(x, worldOriginY + y))) areaOk++;
      }
    }
    totalCentres += checkPts.length;
    totalOk += ok;
    totalAreaAgree += areaOk;
    totalAreaSamples += areaTot;

    outChunks[chunkId] = {
      rows,
      loop,
      worldOriginY,
      cells: Buffer.from(chunkCells.buffer, chunkCells.byteOffset, chunkCells.byteLength).toString('base64'),
      landmarks,
    };
    previewChunks[chunkId] = { rows, loop, worldOriginY, cells: chunkCells, landmarks };
    chunkStats[chunkId] = {
      rows,
      loop,
      pinPasses,
      notches: [...patches.keys()],
      checkPoints: checkPts.length,
      area: Number((areaOk / areaTot).toFixed(4)),
      sea: seaStats,
      land: landStats,
      landmarks: landmarks.map((l) => `${l.id.slice(12)}@${l.x},${l.y}`),
    };
  }

  // ── 3. Encode shared tileset (v3 schema — identical to Classic!) + Core map (v4) ─────────────────────────────────
  const RGB = P.rgb;
  const patterns = sea.patterns(weave);
  const lut = sea.lut();
  const seaFx = { size: PAT, variants: VARIANTS, patterns, lut, glint: sea.glint, glintCell: W8.glintCell, glintChance: W8.glintChance };
  const b64 = (u8) => Buffer.from(u8.buffer, u8.byteOffset, u8.byteLength).toString('base64');
  const tileBytes = new Uint8Array(outTiles.length * 256);
  outTiles.forEach((t, id) => tileBytes.set(t, id * 256));
  const sheetRows = Math.ceil(outTiles.length / SHEET_COLS);
  const sheet = { width: SHEET_COLS * 16, height: sheetRows * 16, data: new Uint8Array(SHEET_COLS * 16 * sheetRows * 16 * 4) };
  const sheetRgb = (c, px, wy) => RGB[c >= SPECIAL_BASE ? resolveSea(seaFx, c, px, wy, 0) : c];
  outTiles.forEach((t, id) => {
    const ox = (id % SHEET_COLS) * 16;
    const oy = Math.floor(id / SHEET_COLS) * 16;
    for (let p = 0; p < 256; p++) {
      sheet.data.set([...sheetRgb(t[p], ox + (p & 15), -(oy + (p >> 4))), 255], ((oy + (p >> 4)) * sheet.width + ox + (p & 15)) * 4);
    }
  });
  const tilesetPath = `assets/tiles/${stage}/tileset.json`;
  const tileset = {
    version: 3,
    generator: cfg.meta?.generator ?? 'tools/tilegen/stage/core@1',
    stage,
    image: 'tileset.png',
    palette: modObj.palette.file,
    sources: cfg.meta?.sources
      ? cfg.meta.sources(weave)
      : [`src/render/terrain (${sectorId} analytic field)`, `tools/tilegen/stage/configs/${stage}.mjs (coded tiles)`, `tools/tilegen/stage/sea.mjs (sea weave ${weave}, coast pass)`],
    tileSize: 16,
    sheetCols: SHEET_COLS,
    tileCount: outTiles.length,
    colors: P.hex.slice(1).map((h) => h.toLowerCase()),
    waterCodes: sea.waterCodes,
    seaSpecial: [SPECIAL_BASE, SPECIAL_BASE + SPECIAL_COUNT - 1],
    sea: { size: PAT, variants: VARIANTS, frames: SEA_FRAMES, glint: seaFx.glint, lut: Array.from(lut), patterns: b64(patterns) },
    names: outNames,
    tiles: b64(tileBytes),
  };
  const agreement = {
    centres: totalCentres,
    centreWaterSolid: totalCentres > 0 ? totalOk / totalCentres : 1,
    area: totalAreaSamples > 0 ? Number((totalAreaAgree / totalAreaSamples).toFixed(4)) : 1,
  };
  const map = {
    version: 4,
    mode: 'core',
    generator: tileset.generator,
    stage,
    sectorId,
    tileset: tilesetPath,
    cols: MAP_COLS,
    tileSize: TILE,
    originX: ORIGIN_X,
    chunks: outChunks,
    segments: cfg.core.segments,
    ...(cfg.core.overlayShadow ? { overlayShadow: cfg.core.overlayShadow } : {}), // g6
    agreement,
  };
  const files = {
    [`assets/tiles/${stage}/tileset.png`]: encodePng(sheet),
    [tilesetPath]: Buffer.from(`${JSON.stringify(tileset)}\n`),
    [`assets/maps/${stage}.json`]: Buffer.from(`${JSON.stringify(map)}\n`),
  };
  const stats = {
    tiles: outTiles.length,
    chunks: chunkStats,
    agreement,
  };

  // ── 4. Optional review previews (per chunk + tileset-4x) ─────────────────────────────────────────────────────────
  const previews = {};
  if (opts.preview) {
    const frame = opts.preview.frame ?? 0;
    for (const [cid, ch] of Object.entries(previewChunks)) {
      const Wp = FIELD_W;
      const Hp = ch.rows * TILE;
      const img = { width: Wp, height: Hp, data: new Uint8Array(Wp * Hp * 4) };
      const codeAtPx = (x, localWy) => {
        const { row, col, lx, ly } = locateChunkPixel(x, localWy, ch.rows);
        return outTiles[ch.cells[row * MAP_COLS + col]][(ly << 4) | lx];
      };
      for (let y = 0; y < Hp; y++) {
        const localWy = Hp - 1 - y;
        const wy = ch.worldOriginY + localWy;
        for (let x = 0; x < Wp; x++) {
          const c = codeAtPx(x, localWy);
          img.data.set([...RGB[c >= SPECIAL_BASE ? resolveSea(seaFx, c, x + 1, wy, frame & 3) : c], 255], (y * Wp + x) * 4);
        }
      }
      forEachGlint(seaFx, 0, Wp, ch.worldOriginY, ch.worldOriginY + Hp, frame, (px, wy, code) => {
        const x = px - 1;
        const localWy = wy - ch.worldOriginY;
        if (x < 0 || x >= Wp || localWy < 0 || localWy >= Hp) return;
        const c = codeAtPx(x, localWy);
        if (c === CODE.DEEP || c === CODE.SHELF || c === CODE.DARK) img.data.set([...RGB[code], 255], ((Hp - 1 - localWy) * Wp + x) * 4);
      });
      if (landmarkPackImg && cfg.landmarks) {
        for (const l of ch.landmarks) {
          const s = landmarkPack.sprites.find((e) => e.id === `${cfg.landmarks.spritePrefix}${l.id.slice(12)}`);
          if (!s) continue;
          const top = Hp - 1 - l.y;
          for (let y = 0; y < s.h; y++) {
            for (let x = 0; x < s.w; x++) {
              const so = ((s.y + y) * landmarkPackImg.width + s.x + x) * 4;
              const a = landmarkPackImg.data[so + 3] / 255;
              const tx = l.x + x;
              const ty = top + y;
              if (!a || tx < 0 || tx >= Wp || ty < 0 || ty >= Hp) continue;
              const o = (ty * Wp + tx) * 4;
              for (let c = 0; c < 3; c++) img.data[o + c] = Math.round(img.data[o + c] * (1 - a) + landmarkPackImg.data[so + c] * a);
            }
          }
        }
      }
      previews[`chunk-${cid}${frame ? `-f${frame}` : ''}.png`] = encodePng(img);
    }
    previews['tileset-4x.png'] = encodePng(scaleNearest(sheet, 4));
  }
  return { files, stats, previews };
}
