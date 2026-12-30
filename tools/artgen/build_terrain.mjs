// Deterministic Classic Stage 2 tileset cleaner, atlas packer, and 270x360 mock screen builder.
// Pass 2 refined after visual inspection:
// - Preserves crisp 1px sea glints and pier plank seams (no blur/orphan wipe on fine linear motifs)
// - Cleans inner tarmac border frame from grass<->tarmac Wang tiles
// - Enforces strict 2-material adjacency on the vertex grid (zero 3-material corner glitches)
// - Centers runway markings cleanly in a 3-tile-wide runway with concrete curb borders
// - Balances meadow grass variants to eliminate wallpaper tuft repetition and raise macro/micro ratio
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { readPng, writePng, scaleNearest } from '../gfx/png.mjs';
import { cleanImage, buildPaletteEntries, loadPaletteFile, hexToRgb } from './clean.mjs';
import { DEFAULT_RAW_DIR, REPO_ROOT } from './pixellab.mjs';
import { isMain } from '../gfx/cli.mjs';

if (isMain(import.meta.url, {})) { // body not indented, to keep blame on this one-off script
const pal = loadPaletteFile(join(REPO_ROOT, 'assets/palettes/classic_s2.json'));

// Strict sub-palette definitions derived exclusively from assets/palettes/classic_s2.json
const SUBS = {
  deep_sea: buildPaletteEntries(pal.sea.slice(0, 6)), // #0a1a4a .. #3f7ad8 (no white foam specks in open ocean)
  sea_full: buildPaletteEntries(pal.sea),
  sand: buildPaletteEntries(['#7a5a34', '#9a7446', '#8a7a52', '#c9a56a', '#dfc083', '#f0d9a0']),
  sea_sand: buildPaletteEntries([pal.shared.black, ...pal.sea, '#7a5a34', '#9a7446', '#8a7a52', '#c9a56a', '#dfc083', '#f0d9a0']),
  grass: buildPaletteEntries(['#1a5a2a', '#267a33', '#3c9a3e', '#4f9a3a', '#6cb646', '#8fd05a']),
  forest: buildPaletteEntries([pal.shared.black, '#0c2a16', '#12401f', '#1a5a2a', '#267a33', '#3c9a3e', '#62b84a']),
  grass_forest: buildPaletteEntries([pal.shared.black, ...pal.vegetation]),
  dirt: buildPaletteEntries(['#7a5a34', '#9a7446', '#8a7a52', '#c9a56a', '#dfc083']),
  grass_dirt: buildPaletteEntries(['#1a5a2a', '#267a33', '#3c9a3e', '#4f9a3a', '#6cb646', '#8fd05a', '#7a5a34', '#9a7446', '#8a7a52', '#c9a56a', '#dfc083']),
  sand_grass: buildPaletteEntries(['#7a5a34', '#9a7446', '#8a7a52', '#c9a56a', '#dfc083', '#f0d9a0', '#1a5a2a', '#267a33', '#3c9a3e', '#4f9a3a', '#6cb646', '#8fd05a']),
  tarmac: buildPaletteEntries([pal.shared.black, '#3a3f48', '#525964', '#6e7682', '#c8ccd2', '#dfc083']),
  grass_tarmac: buildPaletteEntries([pal.shared.black, '#1a5a2a', '#267a33', '#3c9a3e', '#4f9a3a', '#6cb646', '#8fd05a', '#3a3f48', '#525964', '#6e7682', '#c8ccd2']),
  pier_wood: buildPaletteEntries([pal.shared.black, '#7a5a34', '#9a7446', '#8a7a52', '#c9a56a', '#dfc083']),
  concrete: buildPaletteEntries([pal.shared.black, '#3a3f48', '#525964', '#6e7682', '#c8ccd2']),
};

function crop(img, x, y, w, h) {
  const data = new Uint8Array(w * h * 4);
  for (let r = 0; r < h; r++) {
    const sOff = ((y + r) * img.width + x) * 4;
    data.set(img.data.subarray(sOff, sOff + w * 4), r * w * 4);
  }
  return { width: w, height: h, data };
}

/** Trim 1px outer dark AI box-frame from a 16x16 tile by extruding inner 14x14 border cleanly. */
function deframe1px(img) {
  const { width: w, height: h, data } = img;
  const out = new Uint8Array(data);
  for (let x = 1; x < w - 1; x++) {
    out.set(data.subarray((1 * w + x) * 4, (1 * w + x) * 4 + 4), (0 * w + x) * 4);
    out.set(data.subarray(((h - 2) * w + x) * 4, ((h - 2) * w + x) * 4 + 4), ((h - 1) * w + x) * 4);
  }
  for (let y = 0; y < h; y++) {
    const sy = Math.max(1, Math.min(h - 2, y));
    out.set(out.subarray((sy * w + 1) * 4, (sy * w + 1) * 4 + 4), (y * w + 0) * 4);
    out.set(out.subarray((sy * w + w - 2) * 4, (sy * w + w - 2) * 4 + 4), (y * w + w - 1) * 4);
  }
  // Ensure 4 corners copy clean interior (1,1), (w-2,1), (1,h-2), (w-2,h-2)
  out.set(data.subarray((1 * w + 1) * 4, (1 * w + 1) * 4 + 4), 0);
  out.set(data.subarray((1 * w + w - 2) * 4, (1 * w + w - 2) * 4 + 4), (w - 1) * 4);
  out.set(data.subarray(((h - 2) * w + 1) * 4, ((h - 2) * w + 1) * 4 + 4), ((h - 1) * w) * 4);
  out.set(data.subarray(((h - 2) * w + w - 2) * 4, ((h - 2) * w + w - 2) * 4 + 4), ((h - 1) * w + w - 1) * 4);
  return { width: w, height: h, data: out };
}

/** Remove inner 1px dark tarmac seam frame on outer tile edges of grass<->tarmac Wang tiles. */
function cleanTarmacOuterFrame(img) {
  const { width: w, height: h, data } = img;
  const out = new Uint8Array(data);
  const [dr, dg, db] = hexToRgb('#3a3f48');
  const [mr, mg, mb] = hexToRgb('#525964');
  const isDarkTarmac = (off) => Math.abs(data[off] - dr) < 12 && Math.abs(data[off + 1] - dg) < 12 && Math.abs(data[off + 2] - db) < 12;
  const isMidTarmac = (off) => Math.abs(data[off] - mr) < 12 && Math.abs(data[off + 1] - mg) < 12 && Math.abs(data[off + 2] - mb) < 12;

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (x !== 0 && x !== w - 1 && y !== 0 && y !== h - 1) continue;
      const off = (y * w + x) * 4;
      if (!isDarkTarmac(off)) continue;
      const ix = x === 0 ? 1 : x === w - 1 ? w - 2 : x;
      const iy = y === 0 ? 1 : y === h - 1 ? h - 2 : y;
      if (isMidTarmac((iy * w + ix) * 4) || isDarkTarmac((iy * w + ix) * 4)) {
        out[off] = mr;
        out[off + 1] = mg;
        out[off + 2] = mb;
      }
    }
  }
  return { width: w, height: h, data: out };
}

function cornerMask(c) {
  return (c.NW === 'upper' ? 1 : 0) | (c.NE === 'upper' ? 2 : 0) | (c.SW === 'upper' ? 4 : 0) | (c.SE === 'upper' ? 8 : 0);
}

function loadRaw(rel) {
  return readPng(join(DEFAULT_RAW_DIR, rel));
}

function collectTiles() {
  const entries = [];

  const pushClean = ({ id, material, variant = 0, kind = 'base', transitionPair = null, maskBits = null, corners = null, rawImg, rawSource, subKey, seamless = true, seamBlendPx = 1, orphanPasses = 1 }) => {
    const cleaned = cleanImage(rawImg, {
      targetW: 16,
      targetH: 16,
      paletteEntries: SUBS[subKey],
      seamless,
      seamBlendPx: seamless ? seamBlendPx : 0,
      orphanPasses,
    });
    entries.push({
      id,
      material,
      variant,
      kind,
      transitionPair,
      maskBits,
      corners,
      rawSource,
      rawImg,
      img: cleaned.image,
      report: cleaned.report,
    });
  };

  // ── 1. Deep sea: 4 variants + 4-frame API animation (orphanPasses: 0 keeps crisp 1px wave glints) ──
  const seaBaseRaw = loadRaw('probe_tileset_pro_sea_sand/tile_06.png');
  const seaAnim0 = crop(loadRaw('anim_sea_waves_v1/raw_0.png'), 0, 0, 16, 16);
  const seaAnim1 = crop(loadRaw('anim_sea_waves_v1/raw_1.png'), 0, 0, 16, 16);
  const seaAnim2 = crop(loadRaw('anim_sea_waves_v1/raw_2.png'), 0, 0, 16, 16);
  const seaAnim3 = crop(loadRaw('anim_sea_waves_v1/raw_3.png'), 0, 0, 16, 16);
  const seaVar1 = crop(loadRaw('anim_sea_waves_v1/raw_1.png'), 16, 0, 16, 16);
  const seaVar2 = crop(loadRaw('anim_sea_waves_v1/raw_2.png'), 0, 16, 16, 16);
  const seaVar3 = crop(loadRaw('anim_sea_waves_v1/raw_3.png'), 16, 16, 16, 16);

  [
    [seaBaseRaw, 'probe_tileset_pro_sea_sand/tile_06.png', 0],
    [seaVar1, 'anim_sea_waves_v1/raw_1.png@(16,0)', 1],
    [seaVar2, 'anim_sea_waves_v1/raw_2.png@(0,16)', 2],
    [seaVar3, 'anim_sea_waves_v1/raw_3.png@(16,16)', 3],
  ].forEach(([im, src, v]) => {
    pushClean({ id: `deep_sea_v${v}`, material: 'deep_sea', variant: v, rawImg: im, rawSource: src, subKey: 'deep_sea', seamless: true, seamBlendPx: v === 0 ? 0 : 1, orphanPasses: 1 });
  });

  [seaAnim0, seaAnim1, seaAnim2, seaAnim3].forEach((im, f) => {
    pushClean({ id: `deep_sea_anim_f${f}`, material: 'deep_sea', variant: f, kind: 'animation', rawImg: im, rawSource: `anim_sea_waves_v1/raw_${f}.png@(0,0)`, subKey: 'deep_sea', seamless: true, seamBlendPx: 1, orphanPasses: 1 });
  });

  // ── 2. Shallow / surf (deframed from 16x16 standalone candidates) ──────────
  [
    ['base_shallow_surf_16_v1/raw_9.png', 0],
    ['base_shallow_surf_16_v1/raw_15.png', 1],
  ].forEach(([src, v]) => {
    pushClean({ id: `shallow_surf_v${v}`, material: 'shallow_surf', variant: v, rawImg: deframe1px(loadRaw(src)), rawSource: src, subKey: 'sea_full', seamless: true, seamBlendPx: 2, orphanPasses: 0 });
  });

  // ── 3. Sand beach ──────────────────────────────────────────────────────────
  pushClean({ id: 'sand_beach_v0', material: 'sand', variant: 0, rawImg: loadRaw('probe_tileset_pro_sea_sand/tile_12.png'), rawSource: 'probe_tileset_pro_sea_sand/tile_12.png', subKey: 'sand', seamless: true, seamBlendPx: 0, orphanPasses: 0 });
  pushClean({ id: 'sand_beach_v1', material: 'sand', variant: 1, rawImg: loadRaw('tileset_sand_grass_v1/tile_06.png'), rawSource: 'tileset_sand_grass_v1/tile_06.png', subKey: 'sand', seamless: true, seamBlendPx: 0, orphanPasses: 0 });

  // ── 4. Grass (3 variants matching the tileset #6cb646 base tone) ───────────
  [
    ['tileset_grass_forest_v1/tile_06.png', 0, 1],
    ['base_grass_16_v1/raw_4.png', 1, 0],
    ['base_grass_16_v1/raw_45.png', 2, 0],
  ].forEach(([src, v, op]) => {
    pushClean({ id: `grass_v${v}`, material: 'grass', variant: v, rawImg: loadRaw(src), rawSource: src, subKey: 'grass', seamless: true, seamBlendPx: 0, orphanPasses: op });
  });

  // ── 5. Dense forest canopy (4 variants with lumpy leaf clusters) ───────────
  pushClean({ id: 'forest_v0', material: 'forest', variant: 0, rawImg: loadRaw('tileset_grass_forest_v1/tile_12.png'), rawSource: 'tileset_grass_forest_v1/tile_12.png', subKey: 'forest', seamless: true, seamBlendPx: 0, orphanPasses: 1 });
  [
    ['patch_forest_64_v1/raw_3.png', 1],
    ['patch_forest_64_v1/raw_6.png', 2],
    ['patch_forest_64_v1/raw_14.png', 3],
  ].forEach(([src, v]) => {
    const patch = crop(loadRaw(src), 24, 24, 16, 16);
    pushClean({ id: `forest_v${v}`, material: 'forest', variant: v, rawImg: patch, rawSource: `${src}@(24,24)`, subKey: 'forest', seamless: true, seamBlendPx: 2, orphanPasses: 1 });
  });

  // ── 6. Dirt ────────────────────────────────────────────────────────────────
  pushClean({ id: 'dirt_v0', material: 'dirt', variant: 0, rawImg: loadRaw('tileset_grass_dirt_v1/tile_12.png'), rawSource: 'tileset_grass_dirt_v1/tile_12.png', subKey: 'dirt', seamless: true, seamBlendPx: 0, orphanPasses: 0 });

  // ── 7. Tarmac / runway with markings ───────────────────────────────────────
  pushClean({ id: 'tarmac_solid_v0', material: 'tarmac', variant: 0, rawImg: deframe1px(loadRaw('base_tarmac_16_v1/raw_58.png')), rawSource: 'base_tarmac_16_v1/raw_58.png', subKey: 'tarmac', seamless: true, seamBlendPx: 0, orphanPasses: 0 });
  pushClean({ id: 'tarmac_centerline_v1', material: 'tarmac', variant: 1, rawImg: deframe1px(loadRaw('base_tarmac_16_v1/raw_0.png')), rawSource: 'base_tarmac_16_v1/raw_0.png', subKey: 'tarmac', seamless: true, seamBlendPx: 0, orphanPasses: 0 });
  pushClean({ id: 'tarmac_runway_edge_v2', material: 'tarmac', variant: 2, rawImg: deframe1px(loadRaw('base_tarmac_16_v1/raw_24.png')), rawSource: 'base_tarmac_16_v1/raw_24.png', subKey: 'tarmac', seamless: true, seamBlendPx: 0, orphanPasses: 0 });
  pushClean({ id: 'tarmac_threshold_v3', material: 'tarmac', variant: 3, rawImg: deframe1px(loadRaw('base_tarmac_16_v1/raw_28.png')), rawSource: 'base_tarmac_16_v1/raw_28.png', subKey: 'tarmac', seamless: false, orphanPasses: 0 });

  // ── 8. Harbour concrete & wooden pier planks (keep crisp plank seams!) ────
  pushClean({ id: 'harbour_concrete_v0', material: 'harbour_concrete', variant: 0, rawImg: loadRaw('base_harbour_pier_16_v1/raw_24.png'), rawSource: 'base_harbour_pier_16_v1/raw_24.png', subKey: 'concrete', seamless: false, orphanPasses: 0 });
  pushClean({ id: 'harbour_quay_edge_v1', material: 'harbour_concrete', variant: 1, rawImg: loadRaw('base_harbour_pier_16_v1/raw_60.png'), rawSource: 'base_harbour_pier_16_v1/raw_60.png', subKey: 'concrete', seamless: false, orphanPasses: 0 });
  // raw_19 (horizontal crisp planks) & raw_11 (vertical crisp planks) — no seam blur so plank lines stay sharp!
  pushClean({ id: 'pier_planks_h_v0', material: 'pier_planks', variant: 0, rawImg: loadRaw('base_harbour_pier_16_v1/raw_19.png'), rawSource: 'base_harbour_pier_16_v1/raw_19.png', subKey: 'pier_wood', seamless: false, orphanPasses: 0 });
  pushClean({ id: 'pier_planks_v_v1', material: 'pier_planks', variant: 1, rawImg: loadRaw('base_harbour_pier_16_v1/raw_11.png'), rawSource: 'base_harbour_pier_16_v1/raw_11.png', subKey: 'pier_wood', seamless: false, orphanPasses: 0 });

  // ── 9. Wang transition sets (16 corner-mask tiles each, ordered mask 0..15) ─
  const wangSets = [
    { key: 'probe_tileset_pro_sea_sand', pair: 'sea_sand', subKey: 'sea_sand', orphanPasses: 0 },
    { key: 'tileset_sand_grass_v1', pair: 'sand_grass', subKey: 'sand_grass', orphanPasses: 0 },
    { key: 'tileset_grass_forest_v1', pair: 'grass_forest', subKey: 'grass_forest', orphanPasses: 1 },
    { key: 'tileset_grass_dirt_v1', pair: 'grass_dirt', subKey: 'grass_dirt', orphanPasses: 0 },
    { key: 'tileset_grass_tarmac_v1', pair: 'grass_tarmac', subKey: 'grass_tarmac', orphanPasses: 0 },
  ];

  for (const ws of wangSets) {
    const meta = JSON.parse(readFileSync(join(DEFAULT_RAW_DIR, ws.key, 'meta.json'), 'utf8'));
    const byMask = new Map();
    for (const t of meta.tiles) {
      byMask.set(cornerMask(t.corners), t);
    }
    for (let m = 0; m < 16; m++) {
      const t = byMask.get(m);
      if (!t) throw new Error(`Missing mask ${m} in ${ws.key}`);
      let rawImg = readPng(t.file);
      if (ws.pair === 'grass_tarmac') {
        rawImg = m === 15 ? deframe1px(loadRaw('base_tarmac_16_v1/raw_58.png')) : cleanTarmacOuterFrame(rawImg);
      }
      pushClean({
        id: `wang_${ws.pair}_m${String(m).padStart(2, '0')}`,
        material: ws.pair,
        variant: m,
        kind: 'transition',
        transitionPair: ws.pair,
        maskBits: m,
        corners: t.corners,
        rawImg,
        rawSource: `${ws.key}/tile_${String(t.index).padStart(2, '0')}.png`,
        subKey: ws.subKey,
        seamless: false,
        orphanPasses: ws.orphanPasses,
      });
    }
  }

  return entries;
}

function packTileset(entries) {
  const cols = 16;
  const ts = 16;
  const rows = Math.ceil(entries.length / cols);
  const W = cols * ts, H = rows * ts;
  const data = new Uint8Array(W * H * 4);
  const index = [];

  entries.forEach((e, i) => {
    const col = i % cols;
    const row = Math.floor(i / cols);
    const ox = col * ts, oy = row * ts;
    for (let y = 0; y < ts; y++) {
      const sOff = y * ts * 4;
      const dOff = ((oy + y) * W + ox) * 4;
      data.set(e.img.data.subarray(sOff, sOff + ts * 4), dOff);
    }
    index.push({
      index: i,
      id: e.id,
      x: ox,
      y: oy,
      w: ts,
      h: ts,
      material: e.material,
      variant: e.variant,
      kind: e.kind,
      transitionPair: e.transitionPair,
      maskBits: e.maskBits,
      corners: e.corners,
      rawSource: e.rawSource,
      metrics: {
        uniqueColors: e.report.uniqueColors,
        orphansBefore: e.report.orphansBefore,
        orphansAfter: e.report.orphansAfter,
        forbiddenMagenta: e.report.forbiddenMagentaPixels,
        seamBefore: e.report.seamBefore,
        seamAfter: e.report.seamAfter,
      },
    });
  });

  return { sheet: { width: W, height: H, data }, index };
}

function blitTile(dst, tile, dx, dy) {
  for (let y = 0; y < tile.height; y++) {
    const ty = dy + y;
    if (ty < 0 || ty >= dst.height) continue;
    for (let x = 0; x < tile.width; x++) {
      const tx = dx + x;
      if (tx < 0 || tx >= dst.width) continue;
      const si = (y * tile.width + x) * 4;
      if (tile.data[si + 3] < 128) continue;
      dst.data.set(tile.data.subarray(si, si + 4), (ty * dst.width + tx) * 4);
    }
  }
}

/**
 * Build a 270x360 Classic Stage 2 mock composition using strict 2-material vertex-grid Wang autotiling!
 * Zero 3-material corner glitches: sand forms a >=2-vertex coastal belt between sea and grass;
 * forest, tarmac runway, and dirt road each sit inside grass with >=1-vertex grass separation.
 */
function buildMockTerrain(entries) {
  const byId = new Map(entries.map((e) => [e.id, e.img]));
  const COLS = 17, ROWS = 23; // 272x368 -> cropped to exact 270x360
  const VW = COLS + 1, VH = ROWS + 1;
  // 0=sea, 1=sand, 2=grass, 3=forest, 4=dirt, 5=tarmac
  const v = Array.from({ length: VH }, () => new Array(VW).fill(0));

  // Smooth curving coastline (ensuring >= 2 vertex belt of sand before inland grass)
  const coastCol = [
    4, 4, 5, 5, 6, 6, 6, 5, 5, 4, 4, 4, 5, 5, 6, 6, 7, 8, 9, 10, 11, 12, 13, 14,
  ];
  for (let y = 0; y < VH; y++) {
    const cx = coastCol[y];
    for (let x = 0; x < VW; x++) {
      if (x >= cx) v[y][x] = 1; // sand beach
      if (x >= cx + 2) v[y][x] = 2; // inland grass plateau
    }
  }

  const fillOnlyGrass = (x0, y0, x1, y1, mat) => {
    for (let y = Math.max(0, y0); y <= Math.min(VH - 1, y1); y++) {
      for (let x = Math.max(0, x0); x <= Math.min(VW - 1, x1); x++) {
        if (v[y][x] !== 2) continue;
        // Guarantee all 4-neighbors are grass or same mat (no 3-material cell corners)
        let safe = true;
        for (let dy = -1; dy <= 1 && safe; dy++) {
          for (let dx = -1; dx <= 1 && safe; dx++) {
            const ny = y + dy, nx = x + dx;
            if (ny < 0 || ny >= VH || nx < 0 || nx >= VW) continue;
            if (v[ny][nx] !== 2 && v[ny][nx] !== mat) safe = false;
          }
        }
        if (safe) v[y][x] = mat;
      }
    }
  };

  // Large lush forest canopies (northeast headland + east-central woods + southeast ridge)
  fillOnlyGrass(14, 0, 17, 7, 3);
  fillOnlyGrass(15, 11, 17, 17, 3);
  fillOnlyGrass(14, 13, 17, 16, 3);
  fillOnlyGrass(7, 0, 10, 1, 3);

  // Clean symmetric 3-tile-wide military airfield runway (vertices x=9..12, y=3..11 -> tiles tx=9,10,11)
  fillOnlyGrass(9, 3, 12, 11, 5);

  // Dirt supply track (vertices x=9..12, y=14..16)
  fillOnlyGrass(9, 14, 12, 16, 4);

  const rawW = COLS * 16, rawH = ROWS * 16;
  const canvas = { width: rawW, height: rawH, data: new Uint8Array(rawW * rawH * 4) };
  const hash = (x, y) => ((x * 73856093) ^ (y * 19349663)) >>> 0;

  for (let ty = 0; ty < ROWS; ty++) {
    for (let tx = 0; tx < COLS; tx++) {
      const cNW = v[ty][tx], cNE = v[ty][tx + 1], cSW = v[ty + 1][tx], cSE = v[ty + 1][tx + 1];
      const set = new Set([cNW, cNE, cSW, cSE]);
      let tileImg = null;

      const wang = (pair, upperVal) => {
        const mask =
          (cNW === upperVal ? 1 : 0) |
          (cNE === upperVal ? 2 : 0) |
          (cSW === upperVal ? 4 : 0) |
          (cSE === upperVal ? 8 : 0);
        return byId.get(`wang_${pair}_m${String(mask).padStart(2, '0')}`);
      };

      if (set.size === 1) {
        const m = cNW;
        if (m === 0) {
          // Use deep_sea_v0..v3 naturally across open cobalt ocean
          tileImg = byId.get(`deep_sea_v${hash(tx, ty) % 4}`);
        } else if (m === 1) {
          tileImg = byId.get(`sand_beach_v${hash(tx, ty) % 2}`);
        } else if (m === 2) {
          // Prefer subtle grass_v1 / grass_v2 so open meadow doesn't repeat heavy tufts
          const h = hash(tx, ty) % 5;
          tileImg = byId.get(h === 0 ? 'grass_v0' : h <= 2 ? 'grass_v1' : 'grass_v2');
        } else if (m === 3) {
          // Weight forest_v0 (seamless canopy) with patch variants for rich non-grid canopy
          const h = hash(tx, ty) % 5;
          tileImg = byId.get(h <= 1 ? 'forest_v0' : `forest_v${(h - 1)}`);
        } else if (m === 4) {
          tileImg = byId.get('dirt_v0');
        } else if (m === 5) {
          // Centered runway markings down tx=10 (middle of 3-tile-wide runway tx=9,10,11)
          if (tx === 10 && ty === 10) tileImg = byId.get('tarmac_threshold_v3');
          else if (tx === 10 && ty === 3) {
            // Vertically flip threshold piano keys at northern end of runway
            const src = byId.get('tarmac_threshold_v3');
            const flipped = new Uint8Array(src.data.length);
            for (let fy = 0; fy < 16; fy++) {
              flipped.set(src.data.subarray((15 - fy) * 16 * 4, (16 - fy) * 16 * 4), fy * 16 * 4);
            }
            tileImg = { width: 16, height: 16, data: flipped };
          } else if (tx === 10) tileImg = byId.get('tarmac_centerline_v1');
          else tileImg = byId.get('tarmac_solid_v0');
        }
      } else if (set.has(0) && set.has(1)) {
        tileImg = wang('sea_sand', 1);
      } else if (set.has(1) && set.has(2)) {
        tileImg = wang('sand_grass', 2);
      } else if (set.has(2) && set.has(3)) {
        tileImg = wang('grass_forest', 3);
      } else if (set.has(2) && set.has(5)) {
        tileImg = wang('grass_tarmac', 5);
      } else if (set.has(2) && set.has(4)) {
        tileImg = wang('grass_dirt', 4);
      } else {
        tileImg = byId.get('grass_v1');
      }

      blitTile(canvas, tileImg, tx * 16, ty * 16);
    }
  }

  // Harbour concrete quay apron on the coastal bay edge + crisp wooden pier planks jutting into sea
  for (let tx = 5; tx <= 7; tx++) {
    blitTile(canvas, byId.get('harbour_concrete_v0'), tx * 16, 13 * 16);
    blitTile(canvas, byId.get('harbour_quay_edge_v1'), tx * 16, 14 * 16);
  }
  for (let tx = 2; tx <= 4; tx++) {
    blitTile(canvas, byId.get('pier_planks_h_v0'), tx * 16, 13 * 16);
  }

  return crop(canvas, 1, 4, 270, 360);
}

const entries = collectTiles();
const { sheet, index } = packTileset(entries);

const outDir = join(REPO_ROOT, 'assets/tiles/pilot-p');

mkdirSync(outDir, { recursive: true });
writePng(join(outDir, 'classic_s2.png'), sheet);
writeFileSync(
  join(outDir, 'classic_s2.json'),
  JSON.stringify(
    {
      version: 1,
      stage: 'classic_s2',
      generator: 'pixellab-v2+clean-v1',
      palette: 'assets/palettes/classic_s2.json',
      image: 'classic_s2.png',
      tileSize: 16,
      pixelScale: 1,
      tileCount: index.length,
      tiles: index,
    },
    null,
    2,
  ),
);

const evDir = join(REPO_ROOT, 'agents/graphics-review/phase1/p1c');
mkdirSync(evDir, { recursive: true });
const mock1x = buildMockTerrain(entries);
writePng(join(evDir, 'mock_terrain_1x.png'), mock1x);
writePng(join(evDir, 'mock_terrain_3x.png'), scaleNearest(mock1x, 3));

const seamlessTiles = index.filter((t) => t.metrics.seamAfter);
const avgSeamBefore = seamlessTiles.reduce((s, t) => s + t.metrics.seamBefore.maxRatio, 0) / seamlessTiles.length;
const avgSeamAfter = seamlessTiles.reduce((s, t) => s + t.metrics.seamAfter.maxRatio, 0) / seamlessTiles.length;
const totalOrphansBefore = index.reduce((s, t) => s + t.metrics.orphansBefore, 0);
const totalOrphansAfter = index.reduce((s, t) => s + t.metrics.orphansAfter, 0);
const totalMagenta = index.reduce((s, t) => s + t.metrics.forbiddenMagenta, 0);
console.log(
  JSON.stringify(
    {
      tilesPacked: index.length,
      atlasSize: `${sheet.width}x${sheet.height}`,
      seamlessTileCount: seamlessTiles.length,
      avgSeamRatioBefore: Number(avgSeamBefore.toFixed(2)),
      avgSeamRatioAfter: Number(avgSeamAfter.toFixed(2)),
      totalOrphansBefore,
      totalOrphansAfter,
      totalForbiddenMagenta: totalMagenta,
    },
    null,
    2,
  ),
);
}
