#!/usr/bin/env node
// Classic Stage 2 final tileset + visual map (plan §5.3, owner decision G1). Deterministic; run with
//   node tools/tilegen/s2/assemble.mjs [--preview <dir>]
// Inputs (all committed): the cleaned PixelLab tiles (assets/tiles/pilot-p/classic_s2.{png,json}: organic bases, Wang
// corner sets, sea loop), the decorative landmark pack (assets/sprites/pilot-landmarks/manifest.json), the stage palette
// and the semantic grid. PixelLab art supplies deep sea, surf, sand, grass, forest canopy, dirt and their transitions;
// coded tiles (coded.mjs) supply runway asphalt and markings, kerbs, apron/harbour concrete and quay walls.
// Outputs: assets/tiles/classic_s2/tileset.{png,json}, assets/maps/classic_s2.json; --preview writes review images.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readPng, writePng, scaleNearest } from '../../gfx/png.mjs';
import { LATTICE_COLS, MAP_COLS, MAT, ORIGIN_X, ORIGIN_Y, TILE, locatePixel } from '../../../src/render/terrain/pilotS2/geometry.ts';
import { G, K, S, V, loadPalette, rgbOf } from '../palette.mjs';
import { asphalt, concreteSlab, grassConcrete, grassTarmac, seaQuay } from './coded.mjs';
import { FIELD_W, RUNWAY, deriveMaterials, hash, readSemanticGrid, semIsWater, semanticCentres, smoothKinds } from './lattice.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const GENERATOR = 'tools/tilegen/s2@1';
const SHEET_COLS = 16;
const args = process.argv.slice(2);
const previewDir = args.includes('--preview') ? resolve(args[args.indexOf('--preview') + 1]) : null;

const palette = loadPalette(join(ROOT, 'assets/palettes/classic_s2.json'));
const RGB = palette.map((h, i) => (i === 0 ? [0, 0, 0] : rgbOf(h)));
const isWaterCode = (c) => c >= S[0] && c <= S[8];

// ── 1. PixelLab sources → palette codes ─────────────────────────────────────────────────────────────────────────
// pilot-p was locked to the Phase 1 palette; codes are matched against that (vegetation re-tuned since, by index).
const PILOT_P_LOCK = ['#00000000', '#0b0d1a',
  '#0a1a4a', '#10286b', '#17388c', '#1f4aa8', '#2a5fc4', '#3f7ad8', '#63a0e8', '#bfe3f5', '#ffffff',
  '#0c2a16', '#12401f', '#1a5a2a', '#267a33', '#3c9a3e', '#62b84a', '#4f9a3a', '#6cb646', '#8fd05a',
  '#7a5a34', '#9a7446', '#8a7a52', '#c9a56a', '#dfc083', '#f0d9a0', '#3a3f48', '#525964', '#6e7682', '#c8ccd2'];
const lockIndex = new Map(PILOT_P_LOCK.map((h, i) => [h.slice(0, 7), i]));
const pSheet = readPng(join(ROOT, 'assets/tiles/pilot-p/classic_s2.png'));
const pIndex = JSON.parse(readFileSync(join(ROOT, 'assets/tiles/pilot-p/classic_s2.json'), 'utf8'));
const PL = new Map();
for (const t of pIndex.tiles) {
  const codes = new Uint8Array(256);
  for (let p = 0; p < 256; p++) {
    const o = ((t.y + (p >> 4)) * pSheet.width + t.x + (p & 15)) * 4;
    const hex = `#${[0, 1, 2].map((c) => pSheet.data[o + c].toString(16).padStart(2, '0')).join('')}`;
    const code = lockIndex.get(hex);
    if (code === undefined || code === 0) throw new Error(`${t.id}: colour ${hex} not in the pilot-p lock`);
    codes[p] = code;
  }
  PL.set(t.id, codes);
}
const pl = (id) => PL.get(id).slice();

// ── 2. Flattening (plan G1: PixelLab sea and sand carry too much 1-2 px micro-contrast) ─────────────────────────
const at = (x, y) => (y << 4) | x;
const inT = (x, y) => x >= 0 && y >= 0 && x < 16 && y < 16;
/** Chebyshev distance (capped) from each pixel to the nearest pixel failing `keep`. */
function distTo(t, keep, cap = 4) {
  const d = new Uint8Array(256);
  for (let p = 0; p < 256; p++) {
    let best = cap;
    const x = p & 15, y = p >> 4;
    for (let r = 0; r < best; r++) {
      let hit = false;
      for (let dy = -r; dy <= r && !hit; dy++) for (let dx = -r; dx <= r && !hit; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r || !inT(x + dx, y + dy)) continue;
        if (!keep(t[at(x + dx, y + dy)])) hit = true;
      }
      if (hit) { best = r; break; }
    }
    d[p] = best;
  }
  return d;
}
/** 8-connected components of pixels matching `is`; returns arrays of pixel indices. */
function components(t, is) {
  const seen = new Uint8Array(256);
  const out = [];
  for (let p = 0; p < 256; p++) {
    if (seen[p] || !is(t[p])) continue;
    const comp = [];
    const stack = [p];
    seen[p] = 1;
    while (stack.length) {
      const q = stack.pop();
      comp.push(q);
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const x = (q & 15) + dx, y = (q >> 4) + dy;
        if (!inT(x, y)) continue;
        const n = at(x, y);
        if (!seen[n] && is(t[n])) { seen[n] = 1; stack.push(n); }
      }
    }
    out.push(comp);
  }
  return out;
}
const isOpenSea = (c) => c >= S[0] && c <= S[6];
/**
 * Calm water: merge the two mid steps into the base (S3, S4 -> S2); wave strokes are S5. Strokes shorter than 2 px and
 * every stroke whose anchor falls off a regular 4-row rhythm are removed. Pixels within `keep` px of foam/land stay.
 */
function flattenSea(t, keep = 3) {
  const d = distTo(t, isOpenSea);
  const out = t.slice();
  for (let p = 0; p < 256; p++) if (d[p] >= keep && (t[p] === S[3] || t[p] === S[4] || t[p] === S[6])) out[p] = t[p] === S[6] ? S[5] : S[2];
  for (const comp of components(out, (c) => c === S[5])) {
    if (comp.some((p) => d[p] < keep)) continue;
    const anchorY = Math.min(...comp.map((p) => p >> 4));
    if (comp.length < 2 || (anchorY & 3) === 3) for (const p of comp) out[p] = S[2];
  }
  return out;
}
const isSandBody = (c) => c === G[3] || c === G[4] || c === G[5];
/** Calm sand: merge the two light steps (G5 -> G4) and drop single-pixel ripples/specks away from the wet edge. */
function flattenSand(t, keep = 2) {
  const d = distTo(t, (c) => isSandBody(c) || c === G[0] || c === G[1] || c === G[2]);
  const out = t.slice();
  for (let p = 0; p < 256; p++) if (d[p] >= keep && t[p] === G[5]) out[p] = G[4];
  for (const comp of components(out, (c) => c !== G[4] && (isSandBody(c) || c === G[0] || c === G[1] || c === G[2]))) {
    if (comp.length > 2 || comp.some((p) => d[p] < keep)) continue;
    for (const p of comp) out[p] = G[4];
  }
  return out;
}
const flattenCoast = (t) => flattenSand(flattenSea(t));
/** Calm, deep canopy: 7 tones -> 4 (gaps and V1 -> V0, V2/V3 -> V1, V4 -> V2, V5 highlights -> V3), so the crowns sit
 *  well below the meadow in value and the forest reads as one dark mass. Grass codes untouched. */
const FOREST_MAP = new Map('K0,10,21,31,42,53'.split(',').map((e) => [e[0] === 'K' ? K : V[+e[0]], V[+e[1]]]));
const isCanopy = (c) => c === K || (c >= V[0] && c <= V[5]);
/** Then a 3 x 3 majority pass over canopy pixels (wrapping for full tiles) so 1 px specks join their clump. */
function flattenForest(t0, wrap = false) {
  const t = t0.map((c) => FOREST_MAP.get(c) ?? c);
  const out = t.slice();
  const px = (x, y) => (wrap ? t[at((x + 16) & 15, (y + 16) & 15)] : t[at(Math.max(0, Math.min(15, x)), Math.max(0, Math.min(15, y)))]);
  for (let p = 0; p < 256; p++) {
    if (!isCanopy(t[p])) continue;
    const x = p & 15, y = p >> 4;
    const n = new Map();
    let grass = false;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const c = px(x + dx, y + dy); grass ||= !isCanopy(c); n.set(c, (n.get(c) ?? 0) + 1); }
    if (grass || n.get(t[p]) > 2) continue;
    let best = t[p], bn = 0;
    for (const [c, k] of [...n].sort((a, b) => a[0] - b[0])) if (k > bn) { bn = k; best = c; }
    out[p] = best;
  }
  return out;
}

// ── 3. Tile library ─────────────────────────────────────────────────────────────────────────────────────────────
const tiles = [];
const tileNames = [];
const animFirst = new Map(); // base tile id -> first of 4 frame tiles
function add(name, codes) { tiles.push(codes); tileNames.push(name); return tiles.length - 1; }
function addAnimated(name, frames) {
  const base = add(name, frames[0]);
  const first = tiles.length;
  frames.forEach((f, k) => add(`${name}@${k}`, f));
  animFirst.set(base, first);
  return base;
}

/** Sea glint cycle: stroke pixels (S5) brighten to S6 in a diagonal travelling phase; geometry never moves. */
function seaFrames(t) {
  return [0, 1, 2, 3].map((f) => t.map((c, p) => (c === S[5] && ((((p & 15) + (p >> 4)) >> 1) & 3) === f ? S[6] : c)));
}
/** Surf breathing: 0 as drawn, 1 foam softens, 2 foam spreads 1 px into open water, 3 softens again. */
function surfFrames(t) {
  const px = (x, y) => t[at(Math.max(0, Math.min(15, x)), Math.max(0, Math.min(15, y)))];
  const soft = t.map((c, p) => (c === S[8] ? S[7] : c));
  const spread = t.map((c, p) => {
    if (!isOpenSea(c)) return c;
    const x = p & 15, y = p >> 4;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (px(x + dx, y + dy) === S[8]) return S[7];
    return c;
  });
  return [t, soft, spread, soft];
}

const grassShadow = (c) => (c === V[7] ? V[6] : c === V[8] ? V[7] : c === V[6] ? V[3] : c);

const lib = { base: new Map(), wang: new Map() };
const setBase = (m, ids) => lib.base.set(m, ids);
const deepIds = [0, 1, 2, 3].map((v) => addAnimated(`deep_v${v}`, seaFrames(flattenSea(pl(`deep_sea_v${v}`)))));
setBase(MAT.DEEP, deepIds);
setBase(MAT.SAND, [0, 1].map((v) => add(`sand_v${v}`, flattenSand(pl(`sand_beach_v${v}`)))));
const grassTiles = [0, 1, 2].map((v) => pl(`grass_v${v}`));
setBase(MAT.GRASS, grassTiles.map((t, v) => add(`grass_v${v}`, t)));
setBase(MAT.FOREST, [0, 1, 2, 3].map((v) => add(`forest_v${v}`, flattenForest(pl(`forest_v${v}`), true))));
setBase(MAT.DIRT, [add('dirt_v0', pl('dirt_v0'))]);
// 32 px panels: variant index = stain * 4 + (west joint) * 2 + (north joint)
setBase(MAT.CONCRETE, [0, 1, 2].flatMap((v) => [0, 1, 2, 3].map((k) => add(`concrete_v${v}_${k}`, concreteSlab(v, (k & 2) !== 0, (k & 1) !== 0)))));
const ASPHALT = { plain: add('asphalt', asphalt()), dash: add('asphalt_dash', asphalt('dash')), keys: add('asphalt_keys', asphalt('keys')) };
setBase(MAT.TARMAC, [ASPHALT.plain]);

const pairKey = (lo, up) => lo * 8 + up;
function addWang(lo, up, name, make, animate) {
  const ids = new Array(16);
  for (let mask = 1; mask < 15; mask++) {
    const t = make(mask);
    ids[mask] = animate ? addAnimated(`${name}_m${mask}`, animate(t, mask)) : add(`${name}_m${mask}`, t);
  }
  lib.wang.set(pairKey(lo, up), ids);
}
const plMask = (pair, mask) => pl(`wang_${pair}_m${String(mask).padStart(2, '0')}`);
addWang(MAT.DEEP, MAT.SAND, 'sea_sand', (m) => flattenCoast(plMask('sea_sand', m)), (t) => surfFrames(t));
addWang(MAT.SAND, MAT.GRASS, 'sand_grass', (m) => flattenSand(plMask('sand_grass', m)));
/** The grass<->forest set paints its meadow in V5 (the canopy highlight index): large V5 regions become grass V7. */
function meadowToGrass(t) {
  const out = t.slice();
  for (const comp of components(t, (c) => c === V[5])) if (comp.length >= 24) for (const p of comp) out[p] = V[7];
  return out;
}
addWang(MAT.GRASS, MAT.FOREST, 'grass_forest', (m) => flattenForest(meadowToGrass(plMask('grass_forest', m))));
addWang(MAT.GRASS, MAT.DIRT, 'grass_dirt', (m) => plMask('grass_dirt', m));
addWang(MAT.GRASS, MAT.TARMAC, 'grass_tarmac', (m) => grassTarmac(m, grassTiles[2]));
addWang(MAT.GRASS, MAT.CONCRETE, 'grass_concrete', (m) => grassConcrete(m, grassTiles[2], grassShadow));
const quayWater = flattenSea(pl('deep_sea_v0'));
addWang(MAT.DEEP, MAT.CONCRETE, 'sea_quay', (m) => seaQuay(m, quayWater, 0), (_t, m) => [0, 1, 2, 3].map((f) => seaQuay(m, quayWater, f)));

// ── 4. Visual map ───────────────────────────────────────────────────────────────────────────────────────────────
const sem = readSemanticGrid(join(ROOT, 'src/content/classic/classicTilemaps.ts'), 'classic_s2');
const ROWS = sem.length + 1; // map rows: tile rows j = -1 .. sem.length - 1
const PAIRS = [[MAT.DEEP, MAT.SAND], [MAT.SAND, MAT.GRASS], [MAT.GRASS, MAT.FOREST], [MAT.GRASS, MAT.DIRT],
  [MAT.GRASS, MAT.TARMAC], [MAT.GRASS, MAT.CONCRETE], [MAT.DEEP, MAT.CONCRETE]];

function baseVariant(m, i, j) {
  const ids = lib.base.get(m);
  if (m === MAT.GRASS) {
    // mostly the calm variants; the tufted one in loose clumps
    const clump = hash(i >> 1, j >> 1, 41) < 0.25;
    return ids[clump && hash(i, j, 42) < 0.6 ? 0 : 1 + Math.floor(hash(i, j, 43) * 2)];
  }
  if (m === MAT.CONCRETE) {
    const stain = hash(i, j, 44) < 0.7 ? 0 : 1 + Math.floor(hash(i, j, 45) * 2);
    return ids[stain * 4 + ((i & 1) === 0 ? 2 : 0) + ((j & 1) === 1 ? 1 : 0)];
  }
  return ids[Math.floor(hash(i, j, 40 + m) * ids.length)];
}

function selectTiles(mats) {
  const cells = new Uint16Array(ROWS * MAP_COLS);
  for (let r = 0; r < ROWS; r++) {
    const j = r - 1;
    for (let i = 0; i < MAP_COLS; i++) {
      const nw = mats.get(i, j + 1), ne = mats.get(i + 1, j + 1), sw = mats.get(i, j), se = mats.get(i + 1, j);
      const set = [...new Set([nw, ne, sw, se])];
      let id;
      if (set.length === 1) {
        id = baseVariant(set[0], i, j);
        if (set[0] === MAT.TARMAC) {
          const endRow = j === RUNWAY.j0 || j === RUNWAY.j1 - 1;
          if (endRow && i >= RUNWAY.i0 && i < RUNWAY.i1) id = ASPHALT.keys;
          else if (i === RUNWAY.i0 + 1 && (j & 1) === 0) id = ASPHALT.dash;
        }
      } else {
        if (set.length > 2) throw new Error(`tile ${i},${j}: materials ${set}`);
        const pair = PAIRS.find(([a, b]) => set.includes(a) && set.includes(b));
        if (!pair) throw new Error(`tile ${i},${j}: no transition set for ${set}`);
        const up = pair[1];
        const mask = (nw === up ? 1 : 0) | (ne === up ? 2 : 0) | (sw === up ? 4 : 0) | (se === up ? 8 : 0);
        id = lib.wang.get(pairKey(pair[0], up))[mask];
      }
      cells[r * MAP_COLS + i] = id;
    }
  }
  return cells;
}

const codeAt = (cells, x, worldY) => {
  const { row, col, lx, ly } = locatePixel(x, worldY);
  return tiles[cells[Math.max(0, Math.min(ROWS - 1, row)) * MAP_COLS + Math.max(0, Math.min(MAP_COLS - 1, col))]][(ly << 4) | lx];
};

const kinds = smoothKinds(sem);
/**
 * Pin semantic centres: set the nearest vertex (then both bracketing vertices) to the semantic class. A centre whose
 * neighbours demand the opposite class within one 16 px edge cannot be pinned by vertices; after three tries it gets a
 * notch instead: a copy of its tile with the 3 x 2 pixels around the centre recoloured from the nearest pixel of the
 * right class (only where the Wang edge art puts the shoreline 1-2 px off).
 */
const patches = new Map(); // "row,col" -> [{ lx, ly, water }]
const patchedIds = new Map();
function patchTile(id, list) {
  const key = `${id}:${JSON.stringify(list)}`;
  if (patchedIds.has(key)) return patchedIds.get(key);
  const notch = (src0) => {
  const t = src0.slice();
  for (const { lx, ly, water } of list) {
    let src = -1, bestD = 99;
    for (let p = 0; p < 256; p++) {
      if (isWaterCode(t[p]) !== water) continue;
      const d = Math.hypot((p & 15) - lx, (p >> 4) - ly);
      if (d < bestD) { bestD = d; src = t[p]; }
    }
    for (let y = ly - 1; y <= ly; y++) for (let x = lx - 1; x <= lx + 1; x++) if (inT(x, y) && isWaterCode(t[at(x, y)]) !== water) t[at(x, y)] = src;
  }
  return t;
  };
  const f0 = animFirst.get(id);
  const nid = f0 === undefined ? add(`${tileNames[id]}+notch`, notch(tiles[id])) : addAnimated(`${tileNames[id]}+notch`, [0, 1, 2, 3].map((f) => notch(tiles[f0 + f])));
  patchedIds.set(key, nid);
  return nid;
}
let mats;
let cells;
let pinPasses = 0;
const pinned = new Map();
for (;; pinPasses++) {
  mats = deriveMaterials(kinds);
  cells = selectTiles(mats);
  for (const [key, list] of patches) { const [row, col] = key.split(',').map(Number); cells[row * MAP_COLS + col] = patchTile(cells[row * MAP_COLS + col], list); }
  let fixes = 0;
  for (const ce of semanticCentres(sem)) {
    if (isWaterCode(codeAt(cells, ce.x, ce.y)) === semIsWater(ce.kind)) continue;
    const key = `${ce.r},${ce.c}`;
    const n = (pinned.get(key) ?? 0) + 1;
    pinned.set(key, n);
    fixes++;
    if (n > 3) {
      const l = locatePixel(ce.x, ce.y);
      const pk = `${l.row},${l.col}`;
      patches.set(pk, [...(patches.get(pk) ?? []), { lx: l.lx, ly: l.ly, water: semIsWater(ce.kind) }]);
      continue;
    }
    const kind = semIsWater(ce.kind) ? 0 : ce.kind;
    kinds.set(Math.round((ce.x - ORIGIN_X) / TILE), ce.r, kind);
    if (n > 1) { const lo = Math.floor((ce.x - ORIGIN_X) / TILE); kinds.set(lo, ce.r, kind); kinds.set(lo + 1, ce.r, kind); }
  }
  if (!fixes) break;
  if (pinPasses > 40) throw new Error(`pinning did not converge (${fixes} centres still wrong)`);
}

function agreement() {
  const centres = semanticCentres(sem);
  let ok = 0;
  for (const ce of centres) if (isWaterCode(codeAt(cells, ce.x, ce.y)) === semIsWater(ce.kind)) ok++;
  let area = 0, total = 0;
  for (let y = 0; y < sem.length * 16; y += 2) for (let x = 0; x < FIELD_W; x += 2) {
    total++;
    if (isWaterCode(codeAt(cells, x, y)) === semIsWater(sem[y >> 4][Math.min(19, Math.floor(x / 13.5))])) area++;
  }
  return { centres: centres.length, centreWaterSolid: ok / centres.length, area: Number((area / total).toFixed(4)) };
}
const stats = agreement();

// ── 5. Landmarks (decorative, from the pilot-landmarks pack) ────────────────────────────────────────────────────
const matAtPx = (x, y) => mats.get(Math.round((x - ORIGIN_X) / TILE), Math.round((y - ORIGIN_Y) / TILE));
const PACK = join(ROOT, 'assets/sprites/pilot-landmarks/manifest.json');
const pack = existsSync(PACK) ? JSON.parse(readFileSync(PACK, 'utf8')) : { image: null, sprites: [] };
const packImg = pack.image ? readPng(join(ROOT, 'assets/sprites/pilot-landmarks', pack.image)) : null;
const LAND = [MAT.SAND, MAT.GRASS, MAT.DIRT, MAT.CONCRETE, MAT.TARMAC];
/** Per type: materials the opaque body may stand on, and which part must be on land. */
const RULES = {
  pier: { on: [MAT.DEEP, MAT.SAND, MAT.CONCRETE], landRows: 'bottom' },
  lighthouse: { on: [MAT.DEEP, MAT.SAND, MAT.CONCRETE], landRows: 'centre' },
  boathouse: { on: [MAT.DEEP, MAT.SAND, MAT.GRASS], landRows: 'centre' },
  crane: { on: [MAT.CONCRETE, MAT.DEEP], landRows: 'centre' },
  radar: { on: [MAT.GRASS, MAT.SAND, MAT.DIRT, MAT.CONCRETE] },
  tower: { on: [MAT.GRASS, MAT.CONCRETE, MAT.TARMAC] },
  containers: { on: [MAT.CONCRETE] },
  warehouse: { on: [MAT.CONCRETE, MAT.GRASS] },
};
// Ground spawns of the stage (worldY = scroll + 360): decorations keep clear of every one of them.
const stageSrc = readFileSync(join(ROOT, 'src/content/classic/classicStages1to5.ts'), 'utf8');
const s2Src = stageSrc.slice(stageSrc.indexOf('const S2_EVENTS'), stageSrc.indexOf('export const CLASSIC_STAGE_2'));
const spawns = [...s2Src.matchAll(/ground(?:Column)?\(rowPx\((\d+)\), '([a-z_]+)',(?: \d+, [\d_]+,)? colX\((\d+)\)/g)]
  .map((m) => ({ id: m[2], x: (Number(m[3]) + 0.5) * 13.5, y: Number(m[1]) * 16 + 8 }));

const lmTypes = pack.sprites.filter((s) => s.id.startsWith('v8p_lm_')).map((s) => ({ ...s, type: s.id.slice('v8p_lm_'.length) })).filter((s) => RULES[s.type]);
function fits(s, x0, yTop) {
  const rule = RULES[s.type];
  let body = 0, land = 0, water = 0;
  for (let y = 0; y < s.h; y++) for (let x = 0; x < s.w; x++) {
    if (packImg.data[((s.y + y) * packImg.width + s.x + x) * 4 + 3] < 255) continue;
    const m = matAtPx(x0 + x, yTop - y);
    if (!rule.on.includes(m)) return false;
    body++;
    if (m === MAT.DEEP) water++;
    else land++;
    if (rule.landRows === 'bottom' && y >= s.h - 4 && m === MAT.DEEP) return false;
  }
  if (rule.landRows === 'bottom' && water < body * 0.5) return false;
  if (rule.landRows === 'centre' && (m0(s, x0, yTop) === MAT.DEEP || water < body * 0.08)) return false;
  if (!rule.landRows && water) return false;
  for (const sp of spawns) if (Math.abs(sp.x - (x0 + s.w / 2)) < s.w / 2 + 22 && Math.abs(sp.y - (yTop - s.h / 2)) < s.h / 2 + 26) return false;
  return land > 0;
}
const m0 = (s, x0, yTop) => matAtPx(x0 + Math.floor(s.w / 2), yTop - Math.floor(s.h / 2));

const STAGE_H = sem.length * 16;
const landmarks = [];
const used = new Map();
const WINDOW = 360;
for (let w0 = 40; w0 + 120 < STAGE_H; w0 += WINDOW) {
  const centreY = w0 + WINDOW / 2;
  let best = null;
  for (const s of lmTypes) {
    for (let yTop = w0 + s.h; yTop < Math.min(STAGE_H - 8, w0 + WINDOW); yTop += 2) {
      for (let x0 = 2; x0 + s.w <= FIELD_W - 2; x0 += 2) {
        const score = Math.abs(yTop - s.h / 2 - centreY) * 0.6 + 0.1 * Math.abs(x0 + s.w / 2 - FIELD_W / 2) + 160 * (used.get(s.type) ?? 0);
        if (best && score >= best.score) continue;
        if (!fits(s, x0, yTop)) continue;
        best = { s, x: x0, y: yTop, score };
      }
    }
  }
  if (!best) continue;
  used.set(best.s.type, (used.get(best.s.type) ?? 0) + 1);
  landmarks.push({ id: `v8_landmark_${best.s.type}`, x: best.x, y: best.y, w: best.s.w, h: best.s.h });
}

// ── 6. Write ────────────────────────────────────────────────────────────────────────────────────────────────────
const b64 = (u8) => Buffer.from(u8.buffer, u8.byteOffset, u8.byteLength).toString('base64');
const tileBytes = new Uint8Array(tiles.length * 256);
tiles.forEach((t, id) => tileBytes.set(t, id * 256));
const sheetRows = Math.ceil(tiles.length / SHEET_COLS);
const sheet = { width: SHEET_COLS * 16, height: sheetRows * 16, data: new Uint8Array(SHEET_COLS * 16 * sheetRows * 16 * 4) };
tiles.forEach((t, id) => {
  const ox = (id % SHEET_COLS) * 16, oy = Math.floor(id / SHEET_COLS) * 16;
  for (let p = 0; p < 256; p++) sheet.data.set([...RGB[t[p]], 255], ((oy + (p >> 4)) * sheet.width + ox + (p & 15)) * 4);
});
const anim = [...animFirst].sort((a, b) => a[0] - b[0]);
const tileset = {
  version: 2,
  generator: GENERATOR,
  stage: 'classic_s2',
  image: 'tileset.png',
  palette: 'assets/palettes/classic_s2.json',
  sources: ['assets/tiles/pilot-p/classic_s2.png (PixelLab, cleaned)', 'tools/tilegen/s2/coded.mjs (exact geometry)'],
  tileSize: 16,
  sheetCols: SHEET_COLS,
  tileCount: tiles.length,
  colors: palette.slice(1).map((h) => h.toLowerCase()),
  waterCodes: [S[0], S[8]],
  animFrames: 4,
  anim: anim.flat(),
  names: tileNames,
  tiles: b64(tileBytes),
};
const map = {
  version: 2,
  generator: GENERATOR,
  stage: 'classic_s2',
  tileset: 'assets/tiles/classic_s2/tileset.json',
  cols: MAP_COLS,
  rows: ROWS,
  originX: ORIGIN_X,
  originY: ORIGIN_Y,
  tileSize: TILE,
  cells: b64(cells),
  lattice: b64(mats.m),
  latticeCols: LATTICE_COLS,
  landmarks,
  agreement: stats,
};
mkdirSync(join(ROOT, 'assets/tiles/classic_s2'), { recursive: true });
writePng(join(ROOT, 'assets/tiles/classic_s2/tileset.png'), sheet);
writeFileSync(join(ROOT, 'assets/tiles/classic_s2/tileset.json'), `${JSON.stringify(tileset)}\n`);
writeFileSync(join(ROOT, 'assets/maps/classic_s2.json'), `${JSON.stringify(map)}\n`);
const matCount = new Array(7).fill(0);
for (const v of mats.m) matCount[v]++;
console.log(JSON.stringify({ tiles: tiles.length, animated: anim.length, pinPasses, notches: [...patches.keys()], agreement: stats, landmarks: landmarks.map((l) => `${l.id.slice(12)}@${l.x},${l.y}`), vertexMaterials: matCount }));

// ── 7. Preview: whole stage composited like the runtime (static frame), landmarks on top ─────────────────────────
if (previewDir) {
  mkdirSync(previewDir, { recursive: true });
  const frame = Number(args[args.indexOf('--frame') + 1] ?? 0) || 0;
  const W = FIELD_W, H = STAGE_H;
  const img = { width: W, height: H, data: new Uint8Array(W * H * 4) };
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const wy = H - 1 - y;
    const { row, col, lx, ly } = locatePixel(x, wy);
    let id = cells[row * MAP_COLS + col];
    if (frame && animFirst.has(id)) id = animFirst.get(id) + (frame & 3);
    img.data.set([...RGB[tiles[id][(ly << 4) | lx]], 255], (y * W + x) * 4);
  }
  for (const l of landmarks) {
    const s = pack.sprites.find((e) => e.id === `v8p_lm_${l.id.slice(12)}`);
    const top = H - 1 - l.y;
    for (let y = 0; y < s.h; y++) for (let x = 0; x < s.w; x++) {
      const so = ((s.y + y) * packImg.width + s.x + x) * 4;
      const a = packImg.data[so + 3] / 255;
      const tx = l.x + x, ty = top + y;
      if (!a || tx < 0 || tx >= W || ty < 0 || ty >= H) continue;
      const o = (ty * W + tx) * 4;
      for (let c = 0; c < 3; c++) img.data[o + c] = Math.round(img.data[o + c] * (1 - a) + packImg.data[so + c] * a);
    }
  }
  writePng(join(previewDir, 'stage-full.png'), img);
  writePng(join(previewDir, 'tileset-4x.png'), scaleNearest(sheet, 4));
  console.log('preview', join(previewDir, 'stage-full.png'), W, H);
}
