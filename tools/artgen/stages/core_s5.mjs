#!/usr/bin/env node
// Core Sector 5 ("Frozen Sea", task q2) cleaned PixelLab kit + 64x64 materials + iceberg landmarks builder.
// Reads cached PixelLab raw outputs from `agents/graphics-review/captures/w8-q2-raw/`, OKLab palette-locks
// strictly to `assets/palettes/core_s5.json` via `tools/artgen/clean.mjs`, and writes:
//   - assets/tiles/core_s5/kit.{png,json}
//   - assets/tiles/core_s5/q2_materials.png  (6 x 64x64 cleaned Frozen Sea patches)
//   - assets/sprites/core_s5-landmarks/{landmarks.png,manifest.json} (existing 6 + 2 new PixelLab icebergs)
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { encodePng, readPng, scaleNearest, writePng } from '../../gfx/png.mjs';
import { buildPaletteEntries, cleanImage, hexToRgb } from '../clean.mjs';
import { LANDMARK_SHADOW_TIERS, recastSilhouetteShadow } from '../landmarkShadow.mjs';
import { REPO_ROOT } from '../pixellab.mjs';
import { isMain } from '../../gfx/cli.mjs';

const RAW = join(REPO_ROOT, 'agents/graphics-review/captures/w8-q2-raw');
const PAL = JSON.parse(readFileSync(join(REPO_ROOT, 'assets/palettes/core_s5.json'), 'utf8'));
const K = PAL.shared.black;
const SEA = PAL.sea;              // 12: SH, D0-D3, D4, D5, H0-H2, F0, F1
const SN = PAL.ice.slice(0, 7);   // SN0..SN6
const BI = PAL.ice.slice(7, 15);  // BI0..BI7
const DK = PAL.fort.slice(0, 5);  // DK0..DK4 (non-waterCodes dark arctic sea match)
const BN = PAL.fort.slice(5, 11); // BN0..BN5 (dark arctic steel deck)
const uniq = (a) => [...new Set(a)];
const T = 16;

const blank = (w, h) => ({ width: w, height: h, data: new Uint8Array(w * h * 4) });
const cornerMask = (c) => (c.NW === 'upper' ? 1 : 0) | (c.NE === 'upper' ? 2 : 0) | (c.SW === 'upper' ? 4 : 0) | (c.SE === 'upper' ? 8 : 0);

function crop(im, x, y, w, h) {
  const out = blank(w, h);
  for (let r = 0; r < h; r++) for (let c = 0; c < w; c++) {
    const sx = x + c, sy = y + r;
    if (sx < 0 || sy < 0 || sx >= im.width || sy >= im.height) continue;
    out.data.set(im.data.subarray((sy * im.width + sx) * 4, (sy * im.width + sx) * 4 + 4), (r * w + c) * 4);
  }
  return out;
}

function hsvOf(r, g, b) {
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
  let h = 0;
  if (d) h = mx === r ? 60 * (((g - b) / d) % 6) : mx === g ? 60 * ((b - r) / d + 2) : 60 * ((r - g) / d + 4);
  return [(h + 360) % 360, mx ? d / mx : 0, mx / 255];
}

function lockImg(im, allowedHexes, opts = {}) {
  const res = cleanImage(im, {
    paletteEntries: buildPaletteEntries(uniq(allowedHexes)),
    autoUnscale: false,
    maxColors: opts.maxColors ?? 16,
    orphanPasses: opts.orphanPasses ?? 1,
    removeStraySpecks: opts.removeStraySpecks ?? false,
    selectiveOutline: opts.selectiveOutline ?? false,
    outlineHex: K,
  }).image;
  if (opts.opaque) {
    for (let i = 0; i < res.data.length; i += 4) res.data[i + 3] = 255;
  }
  return res;
}

function wangRaw(key) {
  const dir = join(RAW, `q2_cs5_wang_${key}`);
  const meta = JSON.parse(readFileSync(join(dir, 'meta.json'), 'utf8'));
  const out = new Array(16);
  for (const t of meta.tiles) {
    out[cornerMask(t.corners)] = readPng(join(dir, `tile_${String(t.index).padStart(2, '0')}.png`));
  }
  for (let m = 0; m < 16; m++) if (!out[m]) throw new Error(`q2_cs5_wang_${key}: mask ${m} missing`);
  return out;
}

function makeCalmSnowTile(v) {
  const out = blank(T, T);
  const fill = hexToRgb(SN[5]);
  for (let i = 0; i < 256; i++) out.data.set([...fill, 255], i * 4);
  const strokes = [
    [[2, 4, 4], [10, 11, 3]],
    [[5, 3, 4], [2, 12, 3]],
    [[3, 8, 4], [9, 5, 3]],
    [[6, 10, 4]],
  ][v] ?? [];
  const hi = hexToRgb(SN[6]), lo = hexToRgb(SN[4]);
  for (const [x0, y0, len] of strokes) {
    for (let k = 0; k < len; k++) {
      const x = (x0 + k) & 15;
      out.data.set([...hi, 255], (y0 * T + x) * 4);
      if (y0 + 1 < T && k > 0) out.data.set([...lo, 255], ((y0 + 1) * T + x) * 4);
    }
  }
  return out;
}

function buildKitAndMaterials(previewDir) {
  const entries = [];
  const addTile = (meta, im) => entries.push({ ...meta, im });

  const SN_CALM = SN.slice(0, 6);
  const WANG_DEFS = [
    { key: 'sea_floe', pair: 'sea_floe', lower: 'sea', upper: 'floe', sub: [K, ...SEA.slice(0, 6), ...SN, BI[3], BI[4], BI[5], BI[6]] },
    { key: 'floe_ridge', pair: 'floe_ridge', lower: 'floe', upper: 'ridge', sub: [K, ...SN_CALM, ...BI] },
    { key: 'sea_berg', pair: 'sea_berg', lower: 'sea', upper: 'berg', sub: [K, ...SEA.slice(0, 6), ...SN, ...BI] },
    { key: 'bunker_snow', pair: 'bunker_snow', lower: 'bunker', upper: 'floe', sub: [K, ...BN, ...SN_CALM] },
  ];

  const cleanedWang = {};
  for (const w of WANG_DEFS) {
    cleanedWang[w.key] = wangRaw(w.key).map((im) => lockImg(im, w.sub, { orphanPasses: 1, opaque: true }));
  }

  // Calm snow base variants (v0..v3)
  for (let v = 0; v < 4; v++) {
    addTile({ id: `snow_v${v}`, material: 'floe', kind: 'base', variant: v }, makeCalmSnowTile(v));
  }
  addTile({ id: 'ridge_v0', material: 'ridge', kind: 'base', variant: 0 }, cleanedWang.floe_ridge[15]);
  addTile({ id: 'berg_v0', material: 'berg', kind: 'base', variant: 0 }, cleanedWang.sea_berg[15]);
  addTile({ id: 'bunker_v0', material: 'bunker', kind: 'base', variant: 0 }, cleanedWang.bunker_snow[0]);

  for (const w of WANG_DEFS) {
    cleanedWang[w.key].forEach((im, mask) => {
      addTile({
        id: `wang_${w.pair}_m${String(mask).padStart(2, '0')}`,
        material: `${w.lower}_${w.upper}`,
        kind: 'transition',
        transitionPair: w.pair,
        maskBits: mask,
      }, im);
    });
  }

  // Pack kit.png (16 cols)
  const COLS = 16;
  const rows = Math.ceil(entries.length / COLS);
  const sheet = blank(COLS * T, rows * T);
  const indexTiles = entries.map((e, idx) => {
    const x = (idx % COLS) * T, y = Math.floor(idx / COLS) * T;
    for (let ly = 0; ly < T; ly++) {
      sheet.data.set(e.im.data.subarray(ly * T * 4, (ly + 1) * T * 4), ((y + ly) * sheet.width + x) * 4);
    }
    const { im: _im, ...rest } = e;
    return { ...rest, x, y, w: T, h: T };
  });

  const outDir = join(REPO_ROOT, 'assets/tiles/core_s5');
  mkdirSync(outDir, { recursive: true });
  writeFileSync(join(outDir, 'kit.png'), encodePng(sheet));
  writeFileSync(join(outDir, 'kit.json'), `${JSON.stringify({
    version: 2,
    generator: 'tools/artgen/stages/core_s5.mjs (q2 PixelLab Frozen Sea pro + clean.mjs)',
    stage: 'core_s5',
    image: 'kit.png',
    palette: 'assets/palettes/core_s5.json',
    tileSize: T,
    sheetCols: COLS,
    tileCount: indexTiles.length,
    tiles: indexTiles,
  }, null, 2)}\n`);
  console.log(`Built assets/tiles/core_s5/kit.{png,json} (${indexTiles.length} tiles, ${sheet.width}x${sheet.height})`);

  // Pack 6 x 64x64 cleaned PixelLab Frozen Sea organic material patches into `assets/tiles/core_s5/q2_materials.png`
  // Strictly locked to NON-waterCodes palette entries (DK0..DK4 + SN + BI + K) so stamping on solid flanks is 100% solid!
  const PATCHES = [
    { name: 'floes_a', file: 'q2_cs5_patch_floes_64/raw_0.png', pal: [K, ...DK, ...SN.slice(2), BI[2], BI[4], BI[5], BI[6]] },
    { name: 'floes_b', file: 'q2_cs5_patch_floes_64/raw_13.png', pal: [K, ...DK, ...SN.slice(2), BI[2], BI[4], BI[5], BI[6]] },
    { name: 'pressure_ew', file: 'q2_cs5_patch_pressure_64/raw_3.png', pal: [K, ...SN, BI[1], BI[2], BI[3], BI[4], BI[5], BI[6]] },
    { name: 'pressure_diag', file: 'q2_cs5_patch_pressure_64/raw_0.png', pal: [K, ...SN, BI[1], BI[2], BI[3], BI[4], BI[5], BI[6]] },
    { name: 'snow_calm', file: 'q2_cs5_patch_snow_64/raw_5.png', pal: [SN[3], SN[4], SN[5], SN[6], BI[6]] },
    { name: 'iceberg_strata', file: 'q2_cs5_patch_iceberg_64/raw_0.png', pal: [K, ...SN.slice(1), ...BI] },
  ];
  const matSheet = blank(PATCHES.length * 64, 64);
  PATCHES.forEach((p, idx) => {
    const raw = readPng(join(RAW, p.file));
    const cl = lockImg(raw, p.pal, { orphanPasses: 1, opaque: true });
    for (let y = 0; y < 64; y++) {
      matSheet.data.set(cl.data.subarray(y * 64 * 4, (y + 1) * 64 * 4), (y * matSheet.width + idx * 64) * 4);
    }
  });
  writeFileSync(join(outDir, 'q2_materials.png'), encodePng(matSheet));
  console.log(`Built assets/tiles/core_s5/q2_materials.png (${matSheet.width}x${matSheet.height})`);

  if (previewDir) {
    mkdirSync(previewDir, { recursive: true });
    writePng(join(previewDir, 'core_s5-kit-3x.png'), scaleNearest(sheet, 3));
    writePng(join(previewDir, 'core_s5-materials-3x.png'), scaleNearest(matSheet, 3));
  }
}

function fitRaw(im, maxW, maxH) {
  let x0 = im.width, y0 = im.height, x1 = -1, y1 = -1;
  for (let y = 0; y < im.height; y++) for (let x = 0; x < im.width; x++) {
    if (im.data[(y * im.width + x) * 4 + 3] >= 128) {
      if (x < x0) x0 = x; if (x > x1) x1 = x;
      if (y < y0) y0 = y; if (y > y1) y1 = y;
    }
  }
  if (x1 < x0) return im;
  const bw = x1 - x0 + 1, bh = y1 - y0 + 1;
  const s = Math.min(1, maxW / bw, maxH / bh);
  const nw = Math.max(1, Math.round(bw * s)), nh = Math.max(1, Math.round(bh * s));
  const out = blank(nw, nh);
  for (let y = 0; y < nh; y++) for (let x = 0; x < nw; x++) {
    const sx = Math.min(x1, x0 + Math.floor((x + 0.5) / s));
    const sy = Math.min(y1, y0 + Math.floor((y + 0.5) / s));
    const si = (sy * im.width + sx) * 4, di = (y * nw + x) * 4;
    out.data[di] = im.data[si]; out.data[di + 1] = im.data[si + 1];
    out.data[di + 2] = im.data[si + 2]; out.data[di + 3] = im.data[si + 3];
  }
  return out;
}

/** Merge our 2 new sculpted PixelLab iceberg landmarks with the 6 existing Core S5 landmarks. */
function buildLandmarks(previewDir) {
  const lmDir = join(REPO_ROOT, 'assets/sprites/core_s5-landmarks');
  const existingManifest = JSON.parse(readFileSync(join(lmDir, 'manifest.json'), 'utf8'));
  const existingSheet = readPng(join(lmDir, existingManifest.image));

  const KEEP = new Set([
    'v8p_lm_cs5_beacon_mast',
    'v8p_lm_cs5_weather_station',
    'v8p_lm_cs5_buried_ruin',
    'v8p_lm_cs5_ice_wreck',
    'v8p_lm_cs5_supply_sledge',
    'v8p_lm_cs5_radar_hut',
  ]);
  const finalSprites = [];
  for (const s of existingManifest.sprites) {
    if (!KEEP.has(s.id)) continue;
    finalSprites.push({ id: s.id, type: s.id.slice('v8p_lm_cs5_'.length), img: crop(existingSheet, s.x, s.y, s.w, s.h) });
  }

  const NEW_BERGS = [
    {
      type: 'iceberg_tabular',
      file: 'q2_cs5_lm_iceberg_tabular/raw_9.png',
      maxDims: [44, 38],
      pal: [K, ...SN, BI[0], BI[1], BI[2], BI[3], BI[4], BI[5], BI[6]],
      shadow: LANDMARK_SHADOW_TIERS.tall,
    },
    {
      type: 'iceberg_spire',
      file: 'q2_cs5_lm_iceberg_spire/raw_14.png',
      maxDims: [34, 34],
      pal: [K, ...SN, BI[0], BI[1], BI[2], BI[3], BI[4], BI[5], BI[6]],
      shadow: LANDMARK_SHADOW_TIERS.medium,
    },
  ];

  for (const sp of NEW_BERGS) {
    let raw = fitRaw(readPng(join(RAW, sp.file)), sp.maxDims[0], sp.maxDims[1]);
    // Drop tiny disconnected outer noise specks < 12 px
    const W0 = raw.width, H0 = raw.height, seen = new Uint8Array(W0 * H0);
    for (let y = 0; y < H0; y++) for (let x = 0; x < W0; x++) {
      const p0 = y * W0 + x;
      if (seen[p0] || raw.data[p0 * 4 + 3] < 128) continue;
      const comp = [p0]; seen[p0] = 1;
      for (let k = 0; k < comp.length; k++) {
        const q = comp[k], qx = q % W0, qy = (q / W0) | 0;
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const nx = qx + dx, ny = qy + dy;
          if (nx < 0 || ny < 0 || nx >= W0 || ny >= H0) continue;
          const np = ny * W0 + nx;
          if (!seen[np] && raw.data[np * 4 + 3] >= 128) { seen[np] = 1; comp.push(np); }
        }
      }
      if (comp.length < 12) for (const q of comp) raw.data[q * 4 + 3] = 0;
    }
    const cl = lockImg(raw, sp.pal, { maxColors: 15, orphanPasses: 1, removeStraySpecks: true, selectiveOutline: true });
    const sh = recastSilhouetteShadow(cl, sp.shadow);
    const cols = new Set();
    for (let i = 0; i < sh.data.length; i += 4) {
      if (sh.data[i + 3] < 255) continue;
      const [r, g, b] = [sh.data[i], sh.data[i + 1], sh.data[i + 2]];
      const [H, S, V] = hsvOf(r, g, b);
      if (H >= 280 && H <= 340 && S > 0.55 && V > 0.55) throw new Error(`${sp.type}: bullet band`);
      if (H >= 40 && H <= 62 && S > 0.6 && V > 0.7) throw new Error(`${sp.type}: hazard yellow`);
      cols.add((r << 16) | (g << 8) | b);
    }
    if (cols.size > 16) throw new Error(`${sp.type}: ${cols.size} colours > 16`);
    finalSprites.push({ id: `v8p_lm_cs5_${sp.type}`, type: sp.type, img: sh });
  }

  const ORDER = ['beacon_mast', 'weather_station', 'buried_ruin', 'ice_wreck', 'supply_sledge', 'radar_hut', 'iceberg_tabular', 'iceberg_spire'];
  finalSprites.sort((a, b) => ORDER.indexOf(a.type) - ORDER.indexOf(b.type));

  const GAP = 2, MAX_W = 300;
  let cx = GAP, cy = GAP, rowH = 0;
  const placed = finalSprites.map((s) => {
    const w = s.img.width, h = s.img.height;
    if (cx + w + GAP > MAX_W) { cx = GAP; cy += rowH + GAP; rowH = 0; }
    const p = { ...s, x: cx, y: cy, w, h };
    cx += w + GAP;
    rowH = Math.max(rowH, h);
    return p;
  });
  const sheetW = Math.max(...placed.map((p) => p.x + p.w)) + GAP;
  const sheetH = cy + rowH + GAP;
  const sheet = blank(sheetW, sheetH);
  for (const p of placed) {
    for (let y = 0; y < p.h; y++) {
      sheet.data.set(p.img.data.subarray(y * p.w * 4, (y + 1) * p.w * 4), ((p.y + y) * sheetW + p.x) * 4);
    }
  }
  const pngBuf = encodePng(sheet);
  const manifest = {
    version: 1,
    generator: 'tools/artgen/stages/core_s5.mjs (q2 Frozen Sea landmarks + Track L structures)',
    image: 'landmarks.png',
    imageSha256: createHash('sha256').update(pngBuf).digest('hex'),
    note: 'Core Sector 5 (Frozen Sea) decorative landmarks: tabular & spire icebergs, frozen trawler wreck, ice-base structures (placed strictly on fortified segments). Unified hard cast shadow baked (#0b0d1a, alpha 150).',
    sprites: placed.map((p) => {
      const cols = new Set();
      for (let i = 0; i < p.img.data.length; i += 4) if (p.img.data[i + 3] === 255) cols.add((p.img.data[i] << 16) | (p.img.data[i + 1] << 8) | p.img.data[i + 2]);
      return {
        id: p.id, x: p.x, y: p.y, w: p.w, h: p.h,
        anchorX: 0, anchorY: 0, layer: 'L0_Terrain', pixelScale: 1, silhouette: false,
        tags: ['landmark', 'decorative', 'core_s5', p.type], colors: cols.size,
      };
    }),
  };
  writeFileSync(join(lmDir, 'landmarks.png'), pngBuf);
  writeFileSync(join(lmDir, 'manifest.json'), `${JSON.stringify(manifest, null, 1)}\n`);
  console.log(`Built ${placed.length} Core S5 landmarks -> ${lmDir}/landmarks.png (${sheetW}x${sheetH})`);
  for (const s of manifest.sprites) console.log(`  ${s.id}: ${s.w}x${s.h}, ${s.colors} colours`);
  if (previewDir) {
    mkdirSync(previewDir, { recursive: true });
    writePng(join(previewDir, 'core_s5-landmarks-3x.png'), scaleNearest(sheet, 3));
  }
}

if (isMain(import.meta.url, { flags: ['--kit-only'], values: ['--preview'] })) {
  const pvIdx = process.argv.indexOf('--preview');
  const pvDir = pvIdx >= 0 ? resolve(process.argv[pvIdx + 1]) : null;
  buildKitAndMaterials(pvDir);
  if (!process.argv.includes('--kit-only')) buildLandmarks(pvDir);
}
