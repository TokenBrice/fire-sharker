// Stage tileset + visual map assembler (plan §5.3, owner decision G1), driven by one stage config module
// (tools/tilegen/stage/configs/<stage>.mjs; format and recipe in tools/tilegen/README.md). Deterministic.
// Inputs (all committed): the stage palette, the stage kit (cleaned PixelLab bases + Wang corner sets), the coded
// exact-geometry tiles the config asks for, the stage's landmark pack and its semantic grid.
// Outputs (returned as bytes; build.mjs writes or checks them): assets/tiles/<stage>/tileset.{png,json},
// assets/maps/<stage>.json, plus optional review previews.
import { join } from 'node:path';
import { encodePng, scaleNearest } from '../../gfx/png.mjs';
import { LATTICE_COLS, MAP_COLS, ORIGIN_X, ORIGIN_Y, SEA_FRAMES, SPECIAL_BASE, SPECIAL_COUNT, TILE, forEachGlint, locatePixel, resolveSea } from '../../../src/render/terrain/stageTiles/geometry.ts';
import { loadStagePalette } from '../palette.mjs';
import { loadKit } from './kit.mjs';
import { FIELD_W, allowedPairs, deriveMaterials, hash, pairKey, readSemanticGrid, semAt, semIsWater, semanticCentres, smoothKinds } from './lattice.mjs';
import { placeLandmarks } from './landmarks.mjs';
import { CODE, PAT, VARIANTS, createSea } from './sea.mjs';
import { at, inT } from './tileops.mjs';

const SHEET_COLS = 16;

/**
 * Build one stage. `mod`: the config module ({ stage, palette, materials, define }). Options: `weave` (override the
 * sea weave, review only), `preview` ({ frame } to also render the whole-stage preview and a 4x tileset sheet).
 * Returns { files: { <repo path>: Buffer }, stats, previews: { <name>: png Buffer } }.
 */
export function assembleStage(root, mod, opts = {}) {
  const { stage } = mod;
  const P = loadStagePalette(join(root, mod.palette.file), mod.palette.order);
  const cfg = mod.define({ P });
  const W8 = cfg.water;
  const sea = createSea(W8);
  const isWaterCode = sea.isSeaCode;
  const weave = opts.weave ?? W8.weave ?? 'A';
  // kit sea pixels (any sea-ramp colour) become plain water: the woven sea pass repaints all water
  const [wlo, whi] = sea.waterCodes;
  const kit = loadKit(root, cfg.kit ?? { index: `assets/tiles/${stage}/kit.json` }, P, (c) => (c >= wlo && c <= whi ? CODE.DEEP : c));
  const matCount = mod.materials.length;

  // ── 1. Tile library ─────────────────────────────────────────────────────────────────────────────────────────────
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

  // ── 2. Visual map ───────────────────────────────────────────────────────────────────────────────────────────────
  const sem = readSemanticGrid(join(root, 'src/content/classic/classicTilemaps.ts'), stage);
  const ROWS = sem.length + 1; // map rows: tile rows j = -1 .. sem.length - 1
  const pickBase = cfg.pickBase ?? ((m, ids, i, j) => ids[Math.floor(hash(i, j, 40 + m) * ids.length)]);

  function selectTiles(mats) {
    const cells = new Uint16Array(ROWS * MAP_COLS);
    for (let r = 0; r < ROWS; r++) {
      const j = r - 1;
      for (let i = 0; i < MAP_COLS; i++) {
        const nw = mats.get(i, j + 1), ne = mats.get(i + 1, j + 1), sw = mats.get(i, j), se = mats.get(i + 1, j);
        const set = [...new Set([nw, ne, sw, se])];
        let id;
        if (set.length === 1) {
          const ids = base.get(set[0]);
          if (!ids) throw new Error(`material ${mod.materials[set[0]]} has no base tiles`);
          id = pickBase(set[0], ids, i, j);
          if (cfg.tileAt) id = cfg.tileAt(i, j, set[0], id, byName);
        } else if (set.length > 2 && cfg.composeTile) {
          // w1 (classic_s1): optional config hook for a three-material tile (sand over a tarmac/concrete Wang tile)
          const codes = cfg.composeTile({ nw, ne, sw, se }, kit);
          if (!codes) throw new Error(`tile ${i},${j}: materials ${set}`);
          const key = `compose:${Buffer.from(codes).toString('latin1')}`;
          if (!named.has(key)) named.set(key, add(`compose_${set.join('_')}_${named.size}`, codes));
          id = named.get(key);
        } else {
          if (set.length > 2) throw new Error(`tile ${i},${j}: materials ${set}`);
          const pair = cfg.transitions.find((t) => set.includes(t.lo) && set.includes(t.up));
          if (!pair) throw new Error(`tile ${i},${j}: no transition set for ${set.map((m) => mod.materials[m])}`);
          const up = pair.up;
          const mask = (nw === up ? 1 : 0) | (ne === up ? 2 : 0) | (sw === up ? 4 : 0) | (se === up ? 8 : 0);
          id = wang.get(pairKey(pair.lo, up))[mask];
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

  const kinds = smoothKinds(sem, cfg.semantic);
  const waterKind = cfg.semantic.waterKind ?? 0;
  const deriveOpts = { waterMaterial: W8.material, material: cfg.material, repair: cfg.repair, allowed, materialCount: matCount };
  /**
   * Pin semantic centres: set the nearest vertex (then both bracketing vertices) to the semantic class. A centre whose
   * neighbours demand the opposite class within one 16 px edge cannot be pinned by vertices; after three tries it
   * gets a notch instead: a copy of its tile with the 3 x 2 pixels around the centre recoloured from the nearest pixel
   * of the right class (only where the Wang edge art puts the shoreline 1-2 px off).
   */
  const patches = new Map(); // "row,col" -> [{ lx, ly, water }]
  const patchedIds = new Map();
  function patchTile(id, list) {
    const key = `${id}:${JSON.stringify(list)}`;
    if (patchedIds.has(key)) return patchedIds.get(key);
    const t = tiles[id].slice();
    for (const { lx, ly, water } of list) {
      // the nearest pixel of the right class; a tile with none (two opposite centres fighting over one vertex) takes
      // plain water or new sand
      let src = water ? CODE.DEEP : W8.beach.fill, bestD = 99;
      for (let p = 0; p < 256; p++) {
        if (isWaterCode(t[p]) !== water) continue;
        const d = Math.hypot((p & 15) - lx, (p >> 4) - ly);
        if (d < bestD) { bestD = d; src = t[p]; }
      }
      for (let y = ly - 1; y <= ly; y++) for (let x = lx - 1; x <= lx + 1; x++) if (inT(x, y) && isWaterCode(t[at(x, y)]) !== water) t[at(x, y)] = src;
    }
    const nid = add(`${tileNames[id]}+notch`, t);
    patchedIds.set(key, nid);
    return nid;
  }
  let mats;
  let cells;
  let pinPasses = 0;
  const pinned = new Map();
  for (;; pinPasses++) {
    mats = deriveMaterials(kinds, deriveOpts);
    cells = selectTiles(mats);
    for (const [key, list] of patches) { const [row, col] = key.split(',').map(Number); cells[row * MAP_COLS + col] = patchTile(cells[row * MAP_COLS + col], list); }
    let fixes = 0;
    const wrong = [];
    for (const ce of semanticCentres(sem)) {
      if (isWaterCode(codeAt(cells, ce.x, ce.y)) === semIsWater(ce.kind)) continue;
      const key = `${ce.r},${ce.c}`;
      const l0 = locatePixel(ce.x, ce.y);
      wrong.push(`row ${ce.r} col ${ce.c} (${semIsWater(ce.kind) ? 'water' : 'land'}) in ${tileNames[cells[l0.row * MAP_COLS + l0.col]]}`);
      const n = (pinned.get(key) ?? 0) + 1;
      pinned.set(key, n);
      fixes++;
      if (n > 3) {
        const l = locatePixel(ce.x, ce.y);
        const pk = `${l.row},${l.col}`;
        patches.set(pk, [...(patches.get(pk) ?? []), { lx: l.lx, ly: l.ly, water: semIsWater(ce.kind) }]);
        continue;
      }
      const kind = semIsWater(ce.kind) ? waterKind : ce.kind;
      kinds.set(Math.round((ce.x - ORIGIN_X) / TILE), ce.r, kind);
      if (n > 1) { const lo = Math.floor((ce.x - ORIGIN_X) / TILE); kinds.set(lo, ce.r, kind); kinds.set(lo + 1, ce.r, kind); }
    }
    if (!fixes) break;
    if (pinPasses > 40) throw new Error(`pinning did not converge: ${wrong.join('; ')} (check the stage's Wang sets: a tile with no pixel of the needed class cannot be notched)`);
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

  // ── 3. Landmarks (decorative, from the stage's landmark pack) ───────────────────────────────────────────────────
  const STAGE_H = sem.length * 16;
  const { landmarks, pack, packImg } = cfg.landmarks
    ? placeLandmarks(root, cfg.landmarks, mats, STAGE_H, W8.material)
    : { landmarks: [], pack: { sprites: [] }, packImg: null };

  // ── 4. Sea, coast and land passes on the whole-stage raster, then cut back into deduplicated 16 x 16 tiles ──────
  const RW = MAP_COLS * TILE;
  const RH = ROWS * TILE; // raster row R = worldY + 8 (south first): map row r, local ly -> R = 16r + 15 - ly
  const raster = new Uint8Array(RW * RH);
  const quay = new Uint8Array(RW * RH);
  for (let r = 0; r < ROWS; r++) for (let i = 0; i < MAP_COLS; i++) {
    const id = cells[r * MAP_COLS + i];
    const isQuay = W8.hardEdgeTiles ? W8.hardEdgeTiles.test(tileNames[id]) : false;
    for (let ly = 0; ly < 16; ly++) for (let lx = 0; lx < 16; lx++) {
      const p = (r * 16 + 15 - ly) * RW + i * 16 + lx;
      raster[p] = tiles[id][(ly << 4) | lx];
      quay[p] = isQuay ? 1 : 0;
    }
  }
  const locked = new Uint8Array(RW * RH);
  for (const ce of semanticCentres(sem)) {
    const px = Math.floor(ce.x) - ORIGIN_X, R = Math.floor(ce.y) + 8;
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) if (R + dy >= 0 && R + dy < RH && px + dx >= 0 && px + dx < RW) locked[(R + dy) * RW + px + dx] = 1;
  }
  // stage sea layers may read the semantic grid (shallow kind 1) and the placed set-pieces; Stage 2's pass ignores both
  const semKindAt = (px, R) => semAt(sem, Math.max(0, Math.min(FIELD_W - 1, px - 1)), R - 8);
  const seaStats = sea.paint(raster, quay, RW, RH, { locked, landmarks, semKindAt });
  const landStats = cfg.landPass ? cfg.landPass(raster, RW, RH, { landmarks, mats, sea }) : {};
  const outTiles = [];
  const outNames = [];
  const tileKey = new Map();
  for (let r = 0; r < ROWS; r++) for (let i = 0; i < MAP_COLS; i++) {
    const t = new Uint8Array(256);
    for (let ly = 0; ly < 16; ly++) for (let lx = 0; lx < 16; lx++) t[(ly << 4) | lx] = raster[(r * 16 + 15 - ly) * RW + i * 16 + lx];
    const key = Buffer.from(t).toString('latin1');
    let id = tileKey.get(key);
    if (id === undefined) {
      id = outTiles.length;
      tileKey.set(key, id);
      outTiles.push(t);
      const src = tileNames[cells[r * MAP_COLS + i]];
      outNames.push(Buffer.from(tiles[cells[r * MAP_COLS + i]]).equals(Buffer.from(t)) ? src : `${src}~${id}`);
    }
    cells[r * MAP_COLS + i] = id;
  }
  tiles.length = 0;
  tiles.push(...outTiles);
  tileNames.length = 0;
  tileNames.push(...outNames);
  const finalStats = agreement();
  if (finalStats.centreWaterSolid !== 1) throw new Error('coast pass changed the water/solid class of a semantic centre');

  // ── 5. Encode ───────────────────────────────────────────────────────────────────────────────────────────────────
  const RGB = P.rgb;
  const patterns = sea.patterns(weave);
  const lut = sea.lut();
  const seaFx = { size: PAT, variants: VARIANTS, patterns, lut, glint: sea.glint, glintCell: W8.glintCell, glintChance: W8.glintChance };
  const b64 = (u8) => Buffer.from(u8.buffer, u8.byteOffset, u8.byteLength).toString('base64');
  const tileBytes = new Uint8Array(tiles.length * 256);
  tiles.forEach((t, id) => tileBytes.set(t, id * 256));
  const sheetRows = Math.ceil(tiles.length / SHEET_COLS);
  const sheet = { width: SHEET_COLS * 16, height: sheetRows * 16, data: new Uint8Array(SHEET_COLS * 16 * sheetRows * 16 * 4) };
  /** Static sheet colour of a code: specials show their frame-0 colour at the sheet position (for review only). */
  const sheetRgb = (c, px, wy) => RGB[c >= SPECIAL_BASE ? resolveSea(seaFx, c, px, wy, 0) : c];
  tiles.forEach((t, id) => {
    const ox = (id % SHEET_COLS) * 16, oy = Math.floor(id / SHEET_COLS) * 16;
    for (let p = 0; p < 256; p++) sheet.data.set([...sheetRgb(t[p], ox + (p & 15), -(oy + (p >> 4))), 255], ((oy + (p >> 4)) * sheet.width + ox + (p & 15)) * 4);
  });
  const tilesetPath = `assets/tiles/${stage}/tileset.json`;
  const tileset = {
    version: 3,
    generator: cfg.meta?.generator ?? 'tools/tilegen/stage@1',
    stage,
    image: 'tileset.png',
    palette: mod.palette.file,
    sources: cfg.meta?.sources ? cfg.meta.sources(weave) : [`${cfg.kit?.index ?? `assets/tiles/${stage}/kit.json`} (PixelLab, cleaned)`, 'tools/tilegen/stage/coded.mjs (exact geometry)', `tools/tilegen/stage/sea.mjs (sea weave ${weave}, coast pass)`],
    tileSize: 16,
    sheetCols: SHEET_COLS,
    tileCount: tiles.length,
    colors: P.hex.slice(1).map((h) => h.toLowerCase()),
    waterCodes: sea.waterCodes,
    seaSpecial: [SPECIAL_BASE, SPECIAL_BASE + SPECIAL_COUNT - 1],
    sea: { size: PAT, variants: VARIANTS, frames: SEA_FRAMES, glint: seaFx.glint, lut: Array.from(lut), patterns: b64(patterns) },
    names: tileNames,
    tiles: b64(tileBytes),
  };
  const map = {
    version: 3,
    generator: tileset.generator,
    stage,
    tileset: tilesetPath,
    cols: MAP_COLS,
    rows: ROWS,
    originX: ORIGIN_X,
    originY: ORIGIN_Y,
    tileSize: TILE,
    cells: b64(cells),
    lattice: b64(mats.m),
    latticeCols: LATTICE_COLS,
    landmarks,
    agreement: finalStats,
  };
  const files = {
    [`assets/tiles/${stage}/tileset.png`]: encodePng(sheet),
    [tilesetPath]: Buffer.from(`${JSON.stringify(tileset)}\n`),
    [`assets/maps/${stage}.json`]: Buffer.from(`${JSON.stringify(map)}\n`),
  };
  const stats = {
    tiles: tiles.length, pinPasses, notches: [...patches.keys()], agreement: finalStats, sea: seaStats, land: landStats,
    landmarks: landmarks.map((l) => `${l.id.slice(12)}@${l.x},${l.y}`), vertexMaterials: mats.count,
  };

  // ── 6. Preview: whole stage composited like the runtime (frame, glints on), landmarks on top ─────────────────────
  const previews = {};
  if (opts.preview) {
    const frame = opts.preview.frame ?? 0;
    const Wp = FIELD_W, Hp = STAGE_H;
    const img = { width: Wp, height: Hp, data: new Uint8Array(Wp * Hp * 4) };
    const codeAtPx = (x, wy) => { const { row, col, lx, ly } = locatePixel(x, wy); return tiles[cells[row * MAP_COLS + col]][(ly << 4) | lx]; };
    for (let y = 0; y < Hp; y++) for (let x = 0; x < Wp; x++) {
      const wy = Hp - 1 - y;
      const c = codeAtPx(x, wy);
      img.data.set([...RGB[c >= SPECIAL_BASE ? resolveSea(seaFx, c, x + 1, wy, frame & 3) : c], 255], (y * Wp + x) * 4);
    }
    forEachGlint(seaFx, 0, Wp, 0, Hp, frame, (px, wy, code) => {
      const x = px - 1;
      if (x < 0 || x >= Wp || wy < 0 || wy >= Hp) return;
      const c = codeAtPx(x, wy);
      if (c === CODE.DEEP || c === CODE.SHELF || c === CODE.DARK) img.data.set([...RGB[code], 255], ((Hp - 1 - wy) * Wp + x) * 4);
    });
    for (const l of landmarks) {
      const s = pack.sprites.find((e) => e.id === `${cfg.landmarks.spritePrefix}${l.id.slice(12)}`);
      const top = Hp - 1 - l.y;
      for (let y = 0; y < s.h; y++) for (let x = 0; x < s.w; x++) {
        const so = ((s.y + y) * packImg.width + s.x + x) * 4;
        const a = packImg.data[so + 3] / 255;
        const tx = l.x + x, ty = top + y;
        if (!a || tx < 0 || tx >= Wp || ty < 0 || ty >= Hp) continue;
        const o = (ty * Wp + tx) * 4;
        for (let c = 0; c < 3; c++) img.data[o + c] = Math.round(img.data[o + c] * (1 - a) + packImg.data[so + c] * a);
      }
    }
    previews[`stage-full${frame ? `-f${frame}` : ''}.png`] = encodePng(img);
    previews['tileset-4x.png'] = encodePng(scaleNearest(sheet, 4));
  }
  return { files, stats, previews };
}
