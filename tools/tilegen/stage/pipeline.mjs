// Stage-build steps shared by the Classic (`assemble.mjs`) and Core (`core.mjs`) front ends: the tile library, the
// deduplicated output tileset, its v3 encoding and the review previews. Map geometry, pinning and seams stay in the front ends.
import { encodePng, scaleNearest } from '../../gfx/png.mjs';
import { MAP_COLS, SEA_FRAMES, SPECIAL_BASE, SPECIAL_COUNT, forEachGlint, resolveSea } from '../../../src/render/terrain/stageTiles/geometry.ts';
import { FIELD_W, allowedPairs, hash, pairKey } from './lattice.mjs';
import { CODE, PAT, VARIANTS } from './sea.mjs';
import { at, inT } from './tileops.mjs';

const SHEET_COLS = 16;

export const b64 = (u8) => Buffer.from(u8.buffer, u8.byteOffset, u8.byteLength).toString('base64');

/**
 * Tile library of one stage: base tiles, named extras and Wang sets from its config, plus the tiles composed and notched
 * during the build. `isWaterCode` is the sea's water test; `cfg.water.beach.fill` is the land a notch falls back to.
 */
export function buildTileLibrary(mod, cfg, kit, isWaterCode) {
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
  const pickBase = cfg.pickBase ?? ((m, ids, i, j) => ids[Math.floor(hash(i, j, 40 + m) * ids.length)]);

  /**
   * Tile id for map cell (i, j) from its four vertex materials. Core passes `chunk` (forwarded to the config hooks) and
   * `jPick`, the row used for variant picks (wrapped in loop chunks so both ends match).
   */
  function selectTile(mats, i, j, { chunk, jPick = j } = {}) {
    const fail = (why) => new Error(`${chunk ? `chunk ${chunk.id} ` : ''}tile ${i},${j}: ${why}`);
    const nw = mats.get(i, j + 1), ne = mats.get(i + 1, j + 1), sw = mats.get(i, j), se = mats.get(i + 1, j);
    const set = [...new Set([nw, ne, sw, se])];
    if (set.length === 1) {
      const ids = base.get(set[0]);
      if (!ids) throw new Error(`material ${mod.materials[set[0]]} has no base tiles`);
      const id = pickBase(set[0], ids, i, jPick, chunk);
      return cfg.tileAt ? cfg.tileAt(i, jPick, set[0], id, byName, chunk) : id;
    }
    if (set.length > 2) {
      // w1 (classic_s1): optional config hook for a three-material tile (sand over a tarmac/concrete Wang tile)
      const codes = cfg.composeTile?.({ nw, ne, sw, se }, kit);
      if (!codes) throw fail(`materials ${set}`);
      const key = `compose:${Buffer.from(codes).toString('latin1')}`;
      if (!named.has(key)) named.set(key, add(`compose_${set.join('_')}_${named.size}`, codes));
      return named.get(key);
    }
    const pair = cfg.transitions.find((t) => set.includes(t.lo) && set.includes(t.up));
    if (!pair) throw fail(`no transition set for ${set.map((m) => mod.materials[m])}`);
    const up = pair.up;
    const mask = (nw === up ? 1 : 0) | (ne === up ? 2 : 0) | (sw === up ? 4 : 0) | (se === up ? 8 : 0);
    return wang.get(pairKey(pair.lo, up))[mask];
  }

  const patchedIds = new Map();
  /** Copy of tile `id` with the 3 x 2 pixels around each `{ lx, ly, water }` recoloured to the wanted water/land class. */
  function patchTile(id, list) {
    const key = `${id}:${JSON.stringify(list)}`;
    if (patchedIds.has(key)) return patchedIds.get(key);
    const t = tiles[id].slice();
    for (const { lx, ly, water } of list) {
      // the nearest pixel of the right class; a tile with none (two opposite centres fighting over one vertex) takes
      // plain water or new sand
      let src = water ? CODE.DEEP : cfg.water.beach.fill, bestD = 99;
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

  return { tiles, tileNames, allowed: allowedPairs(mod.materials.length, cfg.transitions), selectTile, patchTile };
}

/** The output tileset: 16 x 16 tiles cut from painted rasters (south row first), deduplicated in first-seen order. */
export function createOutputTiles(library) {
  const tiles = [];
  const names = [];
  const ids = new Map();
  /** Id of the raster tile at (row, col); a tile the painting passes changed is named `<source>~<id>`. */
  const cut = (raster, rasterW, row, col, sourceId) => {
    const t = new Uint8Array(256);
    for (let ly = 0; ly < 16; ly++) for (let lx = 0; lx < 16; lx++) t[(ly << 4) | lx] = raster[(row * 16 + 15 - ly) * rasterW + col * 16 + lx];
    const key = Buffer.from(t).toString('latin1');
    let id = ids.get(key);
    if (id === undefined) {
      id = tiles.length;
      ids.set(key, id);
      tiles.push(t);
      const src = library.tileNames[sourceId];
      names.push(Buffer.from(library.tiles[sourceId]).equals(Buffer.from(t)) ? src : `${src}~${id}`);
    }
    return id;
  };
  return { tiles, names, cut };
}

/**
 * Encode the v3 tileset (`assets/tiles/<stage>/tileset.{png,json}`). `generator` and `sources` come from the front end.
 * Returns the two files, the tileset path, the RGBA sheet and the sea animation record the previews need.
 */
export function encodeTilesetV3({ stage, paletteFile, P, W8, sea, weave, generator, sources, out: { tiles, names } }) {
  const RGB = P.rgb;
  const patterns = sea.patterns(weave);
  const lut = sea.lut();
  const seaFx = { size: PAT, variants: VARIANTS, patterns, lut, glint: sea.glint, glintCell: W8.glintCell, glintChance: W8.glintChance };
  const tileBytes = new Uint8Array(tiles.length * 256);
  tiles.forEach((t, id) => tileBytes.set(t, id * 256));
  const usesSea = tileBytes.some((c) => c >= SPECIAL_BASE); // a dry stage never reads the weave, so it ships none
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
    generator,
    stage,
    image: 'tileset.png',
    palette: paletteFile,
    sources,
    tileSize: 16,
    sheetCols: SHEET_COLS,
    tileCount: tiles.length,
    colors: P.hex.slice(1).map((h) => h.toLowerCase()),
    waterCodes: sea.waterCodes,
    seaSpecial: [SPECIAL_BASE, SPECIAL_BASE + SPECIAL_COUNT - 1],
    sea: { size: PAT, variants: VARIANTS, frames: SEA_FRAMES, glint: seaFx.glint, lut: Array.from(lut), patterns: usesSea ? b64(patterns) : '' },
    names,
    tiles: b64(tileBytes),
  };
  const files = {
    [`assets/tiles/${stage}/tileset.png`]: encodePng(sheet),
    [tilesetPath]: Buffer.from(`${JSON.stringify(tileset)}\n`),
  };
  return { files, tilesetPath, sheet, seaFx };
}

/** Review preview: a map strip composited like the runtime (sea frame, glints on) with its landmarks on top. */
export function renderPreview({ height: Hp, worldOriginY = 0, cells, locate, tiles, RGB, seaFx, frame, landmarks, pack, packImg, spritePrefix }) {
  const Wp = FIELD_W;
  const img = { width: Wp, height: Hp, data: new Uint8Array(Wp * Hp * 4) };
  const codeAtPx = (x, localWy) => { const { row, col, lx, ly } = locate(x, localWy); return tiles[cells[row * MAP_COLS + col]][(ly << 4) | lx]; };
  for (let y = 0; y < Hp; y++) for (let x = 0; x < Wp; x++) {
    const localWy = Hp - 1 - y;
    const c = codeAtPx(x, localWy);
    img.data.set([...RGB[c >= SPECIAL_BASE ? resolveSea(seaFx, c, x + 1, worldOriginY + localWy, frame & 3) : c], 255], (y * Wp + x) * 4);
  }
  forEachGlint(seaFx, 0, Wp, worldOriginY, worldOriginY + Hp, frame, (px, wy, code) => {
    const x = px - 1, localWy = wy - worldOriginY;
    if (x < 0 || x >= Wp || localWy < 0 || localWy >= Hp) return;
    const c = codeAtPx(x, localWy);
    if (c === CODE.DEEP || c === CODE.SHELF || c === CODE.DARK) img.data.set([...RGB[code], 255], ((Hp - 1 - localWy) * Wp + x) * 4);
  });
  for (const l of packImg ? landmarks : []) {
    const s = pack.sprites.find((e) => e.id === `${spritePrefix}${l.id.slice(12)}`);
    if (!s) continue;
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
  return encodePng(img);
}

export const tilesetPreview = (sheet) => encodePng(scaleNearest(sheet, 4));
