// Stage tileset + visual map assembler (plan §5.3, owner decision G1), driven by one stage config module
// (tools/tilegen/stage/configs/<stage>.mjs; format and recipe in tools/tilegen/README.md). Deterministic.
// Inputs (all committed): the stage palette, the stage kit (cleaned PixelLab bases + Wang corner sets), the coded
// exact-geometry tiles the config asks for, the stage's landmark pack and its semantic grid.
// Outputs (returned as bytes; build.mjs writes or checks them): assets/tiles/<stage>/tileset.{png,json},
// assets/maps/<stage>.json, plus optional review previews.
import { join } from 'node:path';
import { LATTICE_COLS, MAP_COLS, ORIGIN_X, ORIGIN_Y, TILE, locatePixel } from '../../../src/render/terrain/stageTiles/geometry.ts';
import { loadStagePalette } from '../palette.mjs';
import { loadKit } from './kit.mjs';
import { FIELD_W, deriveMaterials, readSemanticGrid, semAt, semIsWater, semanticCentres, smoothKinds } from './lattice.mjs';
import { placeLandmarks } from './landmarks.mjs';
import { b64, buildTileLibrary, createOutputTiles, encodeTilesetV3, renderPreview, tilesetPreview } from './pipeline.mjs';
import { CODE, createSea } from './sea.mjs';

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

  // ── 1. Tile library ─────────────────────────────────────────────────────────────────────────────────────────────
  const library = buildTileLibrary(mod, cfg, kit, isWaterCode);
  const { tiles, tileNames, patchTile } = library;

  // ── 2. Visual map ───────────────────────────────────────────────────────────────────────────────────────────────
  const sem = readSemanticGrid(join(root, 'src/content/classic/classicTilemaps.ts'), stage);
  const ROWS = sem.length + 1; // map rows: tile rows j = -1 .. sem.length - 1

  function selectTiles(mats) {
    const cells = new Uint16Array(ROWS * MAP_COLS);
    for (let r = 0; r < ROWS; r++) for (let i = 0; i < MAP_COLS; i++) cells[r * MAP_COLS + i] = library.selectTile(mats, i, r - 1);
    return cells;
  }

  const codeAt = (set, cells, x, worldY) => {
    const { row, col, lx, ly } = locatePixel(x, worldY);
    return set[cells[Math.max(0, Math.min(ROWS - 1, row)) * MAP_COLS + Math.max(0, Math.min(MAP_COLS - 1, col))]][(ly << 4) | lx];
  };

  const kinds = smoothKinds(sem, cfg.semantic);
  const waterKind = cfg.semantic.waterKind ?? 0;
  const deriveOpts = { waterMaterial: W8.material, material: cfg.material, repair: cfg.repair, allowed: library.allowed, materialCount: mod.materials.length };
  /**
   * Pin semantic centres: set the nearest vertex (then both bracketing vertices) to the semantic class. A centre whose
   * neighbours demand the opposite class within one 16 px edge cannot be pinned by vertices; after three tries it
   * gets a notch instead: a copy of its tile with the 3 x 2 pixels around the centre recoloured from the nearest pixel
   * of the right class (only where the Wang edge art puts the shoreline 1-2 px off).
   */
  const patches = new Map(); // "row,col" -> [{ lx, ly, water }]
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
      if (isWaterCode(codeAt(tiles, cells, ce.x, ce.y)) === semIsWater(ce.kind)) continue;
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
  const out = createOutputTiles(library);
  for (let r = 0; r < ROWS; r++) for (let i = 0; i < MAP_COLS; i++) cells[r * MAP_COLS + i] = out.cut(raster, RW, r, i, cells[r * MAP_COLS + i]);

  function agreement() {
    const centres = semanticCentres(sem);
    let ok = 0;
    for (const ce of centres) if (isWaterCode(codeAt(out.tiles, cells, ce.x, ce.y)) === semIsWater(ce.kind)) ok++;
    let area = 0, total = 0;
    for (let y = 0; y < sem.length * 16; y += 2) for (let x = 0; x < FIELD_W; x += 2) {
      total++;
      if (isWaterCode(codeAt(out.tiles, cells, x, y)) === semIsWater(sem[y >> 4][Math.min(19, Math.floor(x / 13.5))])) area++;
    }
    return { centres: centres.length, centreWaterSolid: ok / centres.length, area: Number((area / total).toFixed(4)) };
  }
  const finalStats = agreement();
  if (finalStats.centreWaterSolid !== 1) throw new Error('coast pass changed the water/solid class of a semantic centre');

  // ── 5. Encode ───────────────────────────────────────────────────────────────────────────────────────────────────
  const generator = cfg.meta?.generator ?? 'tools/tilegen/stage@1';
  const { files, tilesetPath, sheet, seaFx } = encodeTilesetV3({
    stage, paletteFile: mod.palette.file, P, W8, sea, weave, generator, out,
    sources: cfg.meta?.sources ? cfg.meta.sources(weave) : [`${cfg.kit?.index ?? `assets/tiles/${stage}/kit.json`} (PixelLab, cleaned)`, 'tools/tilegen/stage/coded.mjs (exact geometry)', `tools/tilegen/stage/sea.mjs (sea weave ${weave}, coast pass)`],
  });
  const map = {
    version: 3,
    generator,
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
  files[`assets/maps/${stage}.json`] = Buffer.from(`${JSON.stringify(map)}\n`);
  const stats = {
    tiles: out.tiles.length, pinPasses, notches: [...patches.keys()], agreement: finalStats, sea: seaStats, land: landStats,
    landmarks: landmarks.map((l) => `${l.id.slice(12)}@${l.x},${l.y}`), vertexMaterials: mats.count,
  };

  // ── 6. Preview: whole stage composited like the runtime (frame, glints on), landmarks on top ─────────────────────
  const previews = {};
  if (opts.preview) {
    const frame = opts.preview.frame ?? 0;
    previews[`stage-full${frame ? `-f${frame}` : ''}.png`] = renderPreview({
      height: STAGE_H, cells, locate: locatePixel, tiles: out.tiles, RGB: P.rgb, seaFx, frame, landmarks, pack, packImg, spritePrefix: cfg.landmarks?.spritePrefix,
    });
    previews['tileset-4x.png'] = tilesetPreview(sheet);
  }
  return { files, stats, previews };
}
