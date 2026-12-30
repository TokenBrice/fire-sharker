// Deterministic cleaner, manifest v1 packer, diorama compositor, and raw-vs-cleaned
// contact sheet generator for Phase 1C (PixelLab trial).
// Outputs:
//   - assets/sprites/pilot-p/sprites.png + sprites.json
//   - assets/sprites/pilot-landmarks/landmarks.png + landmarks.json
//   - agents/graphics-review/phase1/p1c/mock_diorama_1x.png + mock_diorama_3x.png
//   - agents/graphics-review/phase1/p1c/sheet_tiles_raw_vs_clean_{1x,4x}.png
//   - agents/graphics-review/phase1/p1c/sheet_sprites_raw_vs_clean_{1x,4x}.png
//   - agents/graphics-review/phase1/p1c/sheet_multiframe_4x.png
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { readPng, writePng, scaleNearest } from '../gfx/png.mjs';
import {
  cleanImage,
  addHardCastShadow,
  buildPaletteEntries,
  loadPaletteFile,
} from './clean.mjs';
import { DEFAULT_RAW_DIR, REPO_ROOT } from './pixellab.mjs';
import { isMain } from '../gfx/cli.mjs';

if (isMain(import.meta.url, {})) { // body not indented, to keep blame on this one-off script
const unitsPal = loadPaletteFile(join(REPO_ROOT, 'assets/palettes/units.json'));
const s2Pal = loadPaletteFile(join(REPO_ROOT, 'assets/palettes/classic_s2.json'));
const uniq = (a) => [...new Set(a)];

const PALETTES = {
  fighter: buildPaletteEntries(uniq([
    unitsPal.shared.outline, ...unitsPal.livery_red, ...unitsPal.steel, ...unitsPal.glass, ...unitsPal.marking_yellow.slice(0, 2),
  ])),
  tank: buildPaletteEntries(uniq([
    unitsPal.shared.outline, ...unitsPal.olive, ...unitsPal.dark_metal, ...unitsPal.steel.slice(1, 4), unitsPal.marking_yellow[1],
  ])),
  gunboat: buildPaletteEntries(uniq([
    unitsPal.shared.outline, ...unitsPal.navy_hull, ...unitsPal.steel, ...unitsPal.dark_metal, ...unitsPal.glass.slice(1, 4), unitsPal.livery_red[2],
  ])),
  bunker: buildPaletteEntries(uniq([
    s2Pal.shared.black, ...s2Pal.ground.slice(6), ...unitsPal.steel, ...unitsPal.dark_metal, ...unitsPal.olive.slice(0, 3),
  ])),
  hangar: buildPaletteEntries(uniq([
    s2Pal.shared.black, ...s2Pal.ground.slice(6), ...unitsPal.steel, ...unitsPal.dark_metal, ...unitsPal.olive.slice(1, 5), ...unitsPal.marking_yellow, unitsPal.glass[2],
  ])),
  pier: buildPaletteEntries(uniq([
    s2Pal.shared.black, '#7a5a34', '#9a7446', '#8a7a52', '#c9a56a', '#dfc083', ...unitsPal.steel.slice(0, 4), ...unitsPal.dark_metal,
  ])),
  radar: buildPaletteEntries(uniq([
    s2Pal.shared.black, ...s2Pal.ground.slice(6), ...unitsPal.steel, ...unitsPal.dark_metal, ...unitsPal.glass, ...unitsPal.marking_yellow.slice(0, 2),
  ])),
};

function trimAlpha(img, threshold = 128) {
  let x0 = img.width, y0 = img.height, x1 = -1, y1 = -1;
  for (let y = 0; y < img.height; y++) {
    for (let x = 0; x < img.width; x++) {
      if (img.data[(y * img.width + x) * 4 + 3] >= threshold) {
        if (x < x0) x0 = x;
        if (y < y0) y0 = y;
        if (x > x1) x1 = x;
        if (y > y1) y1 = y;
      }
    }
  }
  if (x1 < x0) return img;
  const w = x1 - x0 + 1, h = y1 - y0 + 1;
  const data = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    const sOff = ((y0 + y) * img.width + x0) * 4;
    data.set(img.data.subarray(sOff, sOff + w * 4), y * w * 4);
  }
  return { width: w, height: h, data };
}

function alphaBlit(dst, src, dx, dy) {
  for (let y = 0; y < src.height; y++) {
    const ty = dy + y;
    if (ty < 0 || ty >= dst.height) continue;
    for (let x = 0; x < src.width; x++) {
      const tx = dx + x;
      if (tx < 0 || tx >= dst.width) continue;
      const si = (y * src.width + x) * 4;
      const sa = src.data[si + 3];
      if (sa === 0) continue;
      const di = (ty * dst.width + tx) * 4;
      if (sa >= 250) {
        dst.data[di] = src.data[si];
        dst.data[di + 1] = src.data[si + 1];
        dst.data[di + 2] = src.data[si + 2];
        dst.data[di + 3] = 255;
      } else {
        const a = sa / 255;
        dst.data[di] = Math.round(src.data[si] * a + dst.data[di] * (1 - a));
        dst.data[di + 1] = Math.round(src.data[si + 1] * a + dst.data[di + 1] * (1 - a));
        dst.data[di + 2] = Math.round(src.data[si + 2] * a + dst.data[di + 2] * (1 - a));
        dst.data[di + 3] = 255;
      }
    }
  }
}

function blitAirShadow(dst, src, dx, dy, alpha = 0.62) {
  for (let y = 0; y < src.height; y++) {
    const ty = dy + y;
    if (ty < 0 || ty >= dst.height) continue;
    for (let x = 0; x < src.width; x++) {
      const tx = dx + x;
      if (tx < 0 || tx >= dst.width) continue;
      if (src.data[(y * src.width + x) * 4 + 3] < 128) continue;
      const di = (ty * dst.width + tx) * 4;
      dst.data[di] = Math.round(11 * alpha + dst.data[di] * (1 - alpha));
      dst.data[di + 1] = Math.round(13 * alpha + dst.data[di + 1] * (1 - alpha));
      dst.data[di + 2] = Math.round(26 * alpha + dst.data[di + 2] * (1 - alpha));
      dst.data[di + 3] = 255;
    }
  }
}

function packStrip(items, pad = 2) {
  const totalW = items.reduce((s, it) => s + it.img.width, 0) + pad * (items.length + 1);
  const maxH = Math.max(...items.map((it) => it.img.height)) + pad * 2;
  const data = new Uint8Array(totalW * maxH * 4);
  const entries = [];
  let cursorX = pad;
  for (const it of items) {
    const y = pad;
    for (let r = 0; r < it.img.height; r++) {
      const sOff = r * it.img.width * 4;
      const dOff = ((y + r) * totalW + cursorX) * 4;
      data.set(it.img.data.subarray(sOff, sOff + it.img.width * 4), dOff);
    }
    entries.push({
      id: it.id,
      x: cursorX,
      y,
      w: it.img.width,
      h: it.img.height,
      anchorX: it.anchorX ?? Math.floor(it.img.width / 2),
      anchorY: it.anchorY ?? Math.floor(it.img.height / 2),
      layer: it.layer,
      pixelScale: 1,
      silhouette: it.silhouette,
      tags: it.tags,
      rawSource: it.rawSource,
      metrics: it.metrics,
    });
    cursorX += it.img.width + pad;
  }
  return { sheet: { width: totalW, height: maxH, data }, entries };
}

function loadRaw(rel) {
  return readPng(join(DEFAULT_RAW_DIR, rel));
}

// ── 1. Clean & pack shootout unit sprites (assets/sprites/pilot-p/) ──────────
const unitSpecs = [
  {
    id: 'v8p_player_fighter',
    rawSource: 'sprite_player_fighter_v3/raw_7.png',
    palKey: 'fighter',
    layer: 'L3_AirUnits',
    silhouette: true,
    tags: ['player', 'fighter', 'pilot-p', 'shootout'],
    shadowThreshold: 0.08,
  },
  {
    id: 'v8p_tank_light_hull',
    rawSource: 'sprite_tank_light_hull_v2/raw_22.png',
    palKey: 'tank',
    layer: 'L2_GroundUnits',
    silhouette: true,
    tags: ['enemy', 'tank', 'hull', 'pilot-p', 'shootout'],
    shadowThreshold: 0.28,
  },
  {
    id: 'v8p_tank_light_turret',
    rawSource: 'sprite_tank_light_turret_v1/raw_32.png',
    palKey: 'tank',
    layer: 'L2_GroundUnits',
    silhouette: true,
    tags: ['enemy', 'tank', 'turret', 'pilot-p', 'shootout'],
    anchorYOffset: 3, // pivot sits over turret dome center, below barrel
    shadowThreshold: 0.08,
  },
  {
    id: 'v8p_gunboat_hull',
    rawSource: 'sprite_gunboat_hull_v2/raw_6.png',
    palKey: 'gunboat',
    layer: 'L2_GroundUnits',
    silhouette: true,
    tags: ['enemy', 'gunboat', 'naval', 'pilot-p', 'shootout'],
    shadowThreshold: 0.08,
  },
];

const cleanedUnits = unitSpecs.map((spec) => {
  const raw = trimAlpha(loadRaw(spec.rawSource));
  const res = cleanImage(raw, {
    paletteEntries: PALETTES[spec.palKey],
    maxColors: 16,
    orphanPasses: 2,
    removeStraySpecks: true,
    selectiveOutline: true,
    outlineHex: '#0b0d1a',
    shadowThreshold: spec.shadowThreshold,
  });
  return {
    ...spec,
    rawImg: raw,
    img: res.image,
    anchorX: Math.floor(res.image.width / 2),
    anchorY: Math.floor(res.image.height / 2) + (spec.anchorYOffset || 0),
    metrics: {
      uniqueColors: res.report.uniqueColors,
      orphansBefore: res.report.orphansBefore,
      orphansAfter: res.report.orphansAfter,
      darkEdgeFraction: res.report.darkEdgeFraction,
      forbiddenMagenta: res.report.forbiddenMagentaPixels,
    },
  };
});

const unitPack = packStrip(cleanedUnits, 2);
const unitDir = join(REPO_ROOT, 'assets/sprites/pilot-p');

mkdirSync(unitDir, { recursive: true });
writePng(join(unitDir, 'sprites.png'), unitPack.sheet);
writeFileSync(
  join(unitDir, 'sprites.json'),
  JSON.stringify(
    {
      version: 1,
      generator: 'pixellab-v2+clean-v1',
      image: 'sprites.png',
      sprites: unitPack.entries,
    },
    null,
    2,
  ),
);

// ── 2. Clean & pack landmarks with baked lower-right cast shadows ────────────
const landmarkSpecs = [
  {
    id: 'v8p_lm_bunker',
    rawSource: 'lm_bunker_v1/raw_0.png',
    palKey: 'bunker',
    layer: 'L2_GroundUnits',
    silhouette: false,
    shadowDx: 6,
    shadowDy: 6,
    shadowThreshold: -0.08,
    tags: ['landmark', 'bunker', 'classic_s2', 'pilot-p'],
  },
  {
    id: 'v8p_lm_hangar',
    rawSource: 'lm_hangar_v2/raw_0.png',
    palKey: 'hangar',
    layer: 'L2_GroundUnits',
    silhouette: false,
    shadowDx: 7,
    shadowDy: 6,
    minRowRatio: 0.65, // cast shadow primarily from hangar roof structure, not flat ground apron
    tags: ['landmark', 'hangar', 'classic_s2', 'pilot-p'],
  },
  {
    id: 'v8p_lm_pier',
    rawSource: 'lm_pier_v1/raw_13.png',
    palKey: 'pier',
    layer: 'L2_GroundUnits',
    silhouette: false,
    shadowDx: 5,
    shadowDy: 4,
    tags: ['landmark', 'pier', 'classic_s2', 'pilot-p'],
  },
  {
    id: 'v8p_lm_radar',
    rawSource: 'lm_radar_v1/raw_1.png',
    palKey: 'radar',
    layer: 'L2_GroundUnits',
    silhouette: false,
    shadowDx: 6,
    shadowDy: 6,
    tags: ['landmark', 'radar', 'classic_s2', 'pilot-p'],
  },
];

const cleanedLandmarks = landmarkSpecs.map((spec) => {
  const raw = trimAlpha(loadRaw(spec.rawSource));
  const res = cleanImage(raw, {
    paletteEntries: PALETTES[spec.palKey],
    maxColors: 16,
    orphanPasses: 2,
    removeStraySpecks: true,
    selectiveOutline: true,
    outlineHex: '#0b0d1a',
    shadowThreshold: spec.shadowThreshold ?? 0.1,
  });
  const withShadow = addHardCastShadow(res.image, {
    dx: spec.shadowDx,
    dy: spec.shadowDy,
    shadowHex: '#0b0d1a',
    shadowAlpha: 168,
    minRowRatio: spec.minRowRatio ?? 0,
  });
  return {
    ...spec,
    rawImg: raw,
    img: withShadow,
    anchorX: Math.floor(res.image.width / 2),
    anchorY: Math.floor(res.image.height / 2),
    metrics: {
      baseSize: `${res.image.width}x${res.image.height}`,
      withShadowSize: `${withShadow.width}x${withShadow.height}`,
      uniqueColors: res.report.uniqueColors,
      orphansBefore: res.report.orphansBefore,
      orphansAfter: res.report.orphansAfter,
      darkEdgeFraction: res.report.darkEdgeFraction,
      forbiddenMagenta: res.report.forbiddenMagentaPixels,
    },
  };
});

const lmPack = packStrip(cleanedLandmarks, 2);
const lmDir = join(REPO_ROOT, 'assets/sprites/pilot-landmarks');
mkdirSync(lmDir, { recursive: true });
writePng(join(lmDir, 'landmarks.png'), lmPack.sheet);
writeFileSync(
  join(lmDir, 'landmarks.json'),
  JSON.stringify(
    {
      version: 1,
      generator: 'pixellab-v2+clean-v1',
      image: 'landmarks.png',
      sprites: lmPack.entries,
    },
    null,
    2,
  ),
);

// ── 3. Full 270x360 Diorama Mock Screen (terrain + landmarks + units) ────────
const evDir = join(REPO_ROOT, 'agents/graphics-review/phase1/p1c');
mkdirSync(evDir, { recursive: true });

const terrainBase = readPng(join(evDir, 'mock_terrain_1x.png'));
const diorama = { width: terrainBase.width, height: terrainBase.height, data: new Uint8Array(terrainBase.data) };

const lmById = new Map(cleanedLandmarks.map((x) => [x.id, x.img]));
const uById = new Map(cleanedUnits.map((x) => [x.id, x.img]));

// Place landmarks naturally on Classic S2 mock map
// Hangar on the grass apron beside the airfield runway (cleanly clear of runway curb)
alphaBlit(diorama, lmById.get('v8p_lm_hangar'), 204, 118);
// Concrete bunker defending the coastal headland above the harbour
alphaBlit(diorama, lmById.get('v8p_lm_bunker'), 94, 126);
// Radar station overlooking the south-east meadow
alphaBlit(diorama, lmById.get('v8p_lm_radar'), 200, 290);
// Wooden pier jutting south into the cobalt bay from the harbour concrete quay
alphaBlit(diorama, lmById.get('v8p_lm_pier'), 68, 224);

// Place ground & naval shootout units
// Gunboat cruising the deep cobalt bay
alphaBlit(diorama, uById.get('v8p_gunboat_hull'), 24, 272);
// Light tank hull + turret on the dirt road clearing
const tankX = 156, tankY = 230;
alphaBlit(diorama, uById.get('v8p_tank_light_hull'), tankX, tankY);
alphaBlit(diorama, uById.get('v8p_tank_light_turret'), tankX + 4, tankY - 2);

// Player fighter airborne over the coastline with offset shadow (+18, +18) per art bible §3.1
const playerX = 88, playerY = 286;
blitAirShadow(diorama, uById.get('v8p_player_fighter'), playerX + 18, playerY + 18, 0.62);
alphaBlit(diorama, uById.get('v8p_player_fighter'), playerX, playerY);

writePng(join(evDir, 'mock_diorama_1x.png'), diorama);
writePng(join(evDir, 'mock_diorama_3x.png'), scaleNearest(diorama, 3));

// ── 4. Raw vs Cleaned Contact Sheets (1x & 4x) ──────────────────────────────
// A. Sprites & Landmarks Raw vs Cleaned over real terrain background
function buildSpriteCompareSheet() {
  const all = [...cleanedUnits, ...cleanedLandmarks];
  const cellW = 68, cellH = 72, pad = 4;
  const cols = all.length;
  const W = cols * (cellW + pad) + pad;
  const H = 2 * (cellH + pad) + pad; // row 0 = raw, row 1 = cleaned
  const out = { width: W, height: H, data: new Uint8Array(W * H * 4) };

  // Fill background with tiled swatches of our actual Classic S2 terrain (sea on left, sand mid, grass right)
  const tileAtlas = readPng(join(REPO_ROOT, 'assets/tiles/pilot-p/classic_s2.png'));
  const tileJson = JSON.parse(readFileSync(join(REPO_ROOT, 'assets/tiles/pilot-p/classic_s2.json'), 'utf8'));
  const getTile = (id) => {
    const t = tileJson.tiles.find((x) => x.id === id);
    const d = new Uint8Array(16 * 16 * 4);
    for (let y = 0; y < 16; y++) {
      d.set(tileAtlas.data.subarray(((t.y + y) * tileAtlas.width + t.x) * 4, ((t.y + y) * tileAtlas.width + t.x + 16) * 4), y * 16 * 4);
    }
    return { width: 16, height: 16, data: d };
  };
  const bgTiles = {
    sea: getTile('deep_sea_v0'),
    sand: getTile('sand_beach_v0'),
    grass: getTile('grass_v1'),
  };
  const colBg = ['sea', 'sand', 'sand', 'sea', 'sand', 'grass', 'sea', 'grass'];

  // Dark frame background
  for (let i = 0; i < W * H; i++) { out.data[i * 4] = 18; out.data[i * 4 + 1] = 20; out.data[i * 4 + 2] = 28; out.data[i * 4 + 3] = 255; }

  for (let c = 0; c < cols; c++) {
    const bgT = bgTiles[colBg[c] || 'grass'];
    for (let r = 0; r < 2; r++) {
      const bx = pad + c * (cellW + pad);
      const by = pad + r * (cellH + pad);
      for (let py = 0; py < cellH; py++) {
        for (let px = 0; px < cellW; px++) {
          const ti = ((py % 16) * 16 + (px % 16)) * 4;
          out.data.set(bgT.data.subarray(ti, ti + 4), ((by + py) * W + (bx + px)) * 4);
        }
      }
      const im = r === 0 ? all[c].rawImg : all[c].img;
      const ox = bx + Math.floor((cellW - im.width) / 2);
      const oy = by + Math.floor((cellH - im.height) / 2);
      alphaBlit(out, im, ox, oy);
    }
  }
  return out;
}

const spSheet1x = buildSpriteCompareSheet();
writePng(join(evDir, 'sheet_sprites_raw_vs_clean_1x.png'), spSheet1x);
writePng(join(evDir, 'sheet_sprites_raw_vs_clean_4x.png'), scaleNearest(spSheet1x, 4));

// B. Representative Terrain Tiles Raw vs Cleaned (base motifs + sea animation + key Wang transitions)
function buildTileCompareSheet() {
  const tileAtlas = readPng(join(REPO_ROOT, 'assets/tiles/pilot-p/classic_s2.png'));
  const tileJson = JSON.parse(readFileSync(join(REPO_ROOT, 'assets/tiles/pilot-p/classic_s2.json'), 'utf8'));
  const pickIds = [
    'deep_sea_v0', 'deep_sea_v1', 'deep_sea_anim_f1', 'deep_sea_anim_f2',
    'shallow_surf_v0', 'sand_beach_v0', 'grass_v0', 'grass_v1',
    'forest_v0', 'forest_v1', 'dirt_v0', 'tarmac_solid_v0',
    'tarmac_centerline_v1', 'tarmac_threshold_v3', 'harbour_concrete_v0', 'pier_planks_h_v0',
    'wang_sea_sand_m03', 'wang_sea_sand_m05', 'wang_sand_grass_m03', 'wang_grass_forest_m03',
    'wang_grass_forest_m05', 'wang_grass_dirt_m03', 'wang_grass_tarmac_m03', 'wang_grass_tarmac_m05',
  ];

  const cols = 12, rowsPairs = 2, ts = 16, pad = 2;
  const W = cols * (ts + pad) + pad;
  const H = rowsPairs * 2 * (ts + pad) + pad + 4; // 2 pairs of (raw row, clean row)
  const out = { width: W, height: H, data: new Uint8Array(W * H * 4) };
  for (let i = 0; i < W * H; i++) { out.data[i * 4] = 20; out.data[i * 4 + 1] = 22; out.data[i * 4 + 2] = 30; out.data[i * 4 + 3] = 255; }

  const readRawTile = (rawSource) => {
    const [rel, at] = rawSource.split('@');
    const im = loadRaw(rel);
    if (!at) return im;
    const m = at.match(/\((\d+),(\d+)\)/);
    const sx = Number(m[1]), sy = Number(m[2]);
    const d = new Uint8Array(16 * 16 * 4);
    for (let y = 0; y < 16; y++) d.set(im.data.subarray(((sy + y) * im.width + sx) * 4, ((sy + y) * im.width + sx + 16) * 4), y * 16 * 4);
    return { width: 16, height: 16, data: d };
  };

  pickIds.forEach((id, idx) => {
    const t = tileJson.tiles.find((x) => x.id === id);
    const pairRow = Math.floor(idx / cols);
    const col = idx % cols;
    const bx = pad + col * (ts + pad);
    const byRaw = pad + pairRow * (2 * (ts + pad) + 4);
    const byClean = byRaw + ts + pad;
    const rawIm = readRawTile(t.rawSource);
    const cleanIm = { width: 16, height: 16, data: new Uint8Array(16 * 16 * 4) };
    for (let y = 0; y < 16; y++) {
      cleanIm.data.set(tileAtlas.data.subarray(((t.y + y) * tileAtlas.width + t.x) * 4, ((t.y + y) * tileAtlas.width + t.x + 16) * 4), y * 16 * 4);
    }
    alphaBlit(out, rawIm, bx, byRaw);
    alphaBlit(out, cleanIm, bx, byClean);
  });
  return out;
}

const tileSheet1x = buildTileCompareSheet();
writePng(join(evDir, 'sheet_tiles_raw_vs_clean_1x.png'), tileSheet1x);
writePng(join(evDir, 'sheet_tiles_raw_vs_clean_4x.png'), scaleNearest(tileSheet1x, 4));

// C. Multi-frame consistency evidence sheet (4 rows: turret 8dir, turret /rotate, fighter anim bank, fighter /rotate)
function buildMultiframeSheet() {
  const dirs = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];
  const t8 = JSON.parse(readFileSync(join(DEFAULT_RAW_DIR, 'mf_turret_8dir_v1/meta.json'), 'utf8'));
  const row1 = dirs.map((d) => readPng(t8.rotations[d]));
  const row2 = [
    loadRaw('turret_ref_32.png'),
    ...dirs.slice(1).map((d) => loadRaw(`mf_turret_rotate_${d}/raw.png`)),
  ];
  const bL = JSON.parse(readFileSync(join(DEFAULT_RAW_DIR, 'mf_fighter_bank_left_v1/meta.json'), 'utf8'));
  const bR = JSON.parse(readFileSync(join(DEFAULT_RAW_DIR, 'mf_fighter_bank_right_v1/meta.json'), 'utf8'));
  const row3 = [...bL.files.slice().reverse(), ...bR.files.slice(1)].map((f) => trimAlpha(readPng(f)));
  const row4 = [
    loadRaw('mf_fighter_rotate_m35/raw.png'),
    loadRaw('mf_fighter_rotate_m18/raw.png'),
    loadRaw('fighter_ref_64.png'),
    loadRaw('mf_fighter_rotate_p18/raw.png'),
    loadRaw('mf_fighter_rotate_p35/raw.png'),
  ].map((im) => trimAlpha(im));

  const rows = [
    { imgs: row1, bg: [195, 165, 112], cellW: 36, cellH: 36 },
    { imgs: row2, bg: [195, 165, 112], cellW: 36, cellH: 36 },
    { imgs: row3, bg: [23, 56, 140], cellW: 40, cellH: 40 },
    { imgs: row4, bg: [23, 56, 140], cellW: 44, cellH: 44 },
  ];
  const pad = 3;
  const W = Math.max(...rows.map((r) => r.imgs.length * (r.cellW + pad) + pad));
  const H = rows.reduce((s, r) => s + r.cellH + pad, pad);
  const out = { width: W, height: H, data: new Uint8Array(W * H * 4) };
  for (let i = 0; i < W * H; i++) { out.data[i * 4] = 18; out.data[i * 4 + 1] = 20; out.data[i * 4 + 2] = 28; out.data[i * 4 + 3] = 255; }

  let cy = pad;
  for (const r of rows) {
    for (let i = 0; i < r.imgs.length; i++) {
      const bx = pad + i * (r.cellW + pad);
      for (let py = 0; py < r.cellH; py++) {
        for (let px = 0; px < r.cellW; px++) {
          const di = ((cy + py) * W + (bx + px)) * 4;
          out.data[di] = r.bg[0]; out.data[di + 1] = r.bg[1]; out.data[di + 2] = r.bg[2]; out.data[di + 3] = 255;
        }
      }
      const im = r.imgs[i];
      alphaBlit(out, im, bx + Math.floor((r.cellW - im.width) / 2), cy + Math.floor((r.cellH - im.height) / 2));
    }
    cy += r.cellH + pad;
  }
  return out;
}

const mf1x = buildMultiframeSheet();
writePng(join(evDir, 'sheet_multiframe_4x.png'), scaleNearest(mf1x, 3));

console.log('=== UNITS ===');
for (const u of unitPack.entries) console.log(u.id.padEnd(24), `${u.w}x${u.h}`, u.layer, u.metrics);
console.log('=== LANDMARKS ===');
for (const l of lmPack.entries) console.log(l.id.padEnd(24), `${l.w}x${l.h}`, l.layer, l.metrics);
}
