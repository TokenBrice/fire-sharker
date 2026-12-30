#!/usr/bin/env node
// Wave 7 p3: PixelLab organic ice-cliff, brash-ice, basalt and snow-drift materials + Wang sets for Classic Stage 9,
// cleaned and locked to assets/palettes/classic_s9.json, plus kit.png + nunatak landmark basalt remap.
//
//   node tools/artgen/stages/classic_s9_p3.mjs gen      # Generate cached PixelLab raw assets (budgeted <= 200 gens)
//   node tools/artgen/stages/classic_s9_p3.mjs apply    # Clean, palette-lock, patch kit.png/kit.json & basalt textures + nunatak
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { readPng, scaleNearest, writePng } from '../../gfx/png.mjs';
import { buildPaletteEntries, cleanImage, hexToRgb } from '../clean.mjs';
import { REPO_ROOT, generateCached, getBalance, pngFileToApiImage } from '../pixellab.mjs';
import { isMain } from '../../gfx/cli.mjs';

const RAW_DIR = join(REPO_ROOT, 'agents/graphics-review/captures/w7-p3-raw');
const PAL = JSON.parse(readFileSync(join(REPO_ROOT, 'assets/palettes/classic_s9.json'), 'utf8'));
const K = PAL.shared.black;
const SNOW = PAL.ice.slice(0, 6);
const ICE = PAL.ice.slice(6);
const BASALT = PAL.ground.slice(0, 5);
const [CREST, RIM, V0, V1, V2, V3] = PAL.snowfx;
const EDGE_LIT = PAL.water[9];
const uniq = (a) => [...new Set(a)];
const sha = (buf) => createHash('sha256').update(buf).digest('hex');

const OLD_BROWN_ROCK = ['#141619', '#2e2b2a', '#47403e', '#66594f', '#8a7965'];
const BROWN_TO_BASALT = Object.fromEntries(OLD_BROWN_ROCK.map((h, i) => [h, BASALT[i]]));

const BUDGET = 200;
const STOP_AT = 20;
const REF_SNOW = join(RAW_DIR, 'p3_ref_snow16.png');

const blank = (w, h) => ({ width: w, height: h, data: new Uint8Array(w * h * 4) });
function put(im, x, y, hex, a = 255) {
  if (x < 0 || y < 0 || x >= im.width || y >= im.height) return;
  const [r, g, b] = hexToRgb(hex);
  const o = (y * im.width + x) * 4;
  im.data[o] = r; im.data[o + 1] = g; im.data[o + 2] = b; im.data[o + 3] = a;
}
function hexAt(im, x, y) {
  if (x < 0 || y < 0 || x >= im.width || y >= im.height) return null;
  const o = (y * im.width + x) * 4;
  if (im.data[o + 3] < 128) return null;
  return `#${((1 << 24) | (im.data[o] << 16) | (im.data[o + 1] << 8) | im.data[o + 2]).toString(16).slice(1)}`;
}
function crop(im, x, y, w, h) {
  const out = blank(w, h);
  for (let r = 0; r < h; r++) for (let c = 0; c < w; c++) {
    const sx = x + c, sy = y + r;
    if (sx < 0 || sy < 0 || sx >= im.width || sy >= im.height) continue;
    out.data.set(im.data.subarray((sy * im.width + sx) * 4, (sy * im.width + sx) * 4 + 4), (r * w + c) * 4);
  }
  return out;
}
function blit(dst, src, dx, dy) {
  for (let y = 0; y < src.height; y++) for (let x = 0; x < src.width; x++) {
    const tx = dx + x, ty = dy + y;
    if (tx < 0 || ty < 0 || tx >= dst.width || ty >= dst.height) continue;
    const si = (y * src.width + x) * 4;
    if (src.data[si + 3] === 0) continue;
    dst.data.set(src.data.subarray(si, si + 4), (ty * dst.width + tx) * 4);
  }
}

function ensureRefSnow() {
  mkdirSync(RAW_DIR, { recursive: true });
  const kitImg = readPng(join(REPO_ROOT, 'assets/tiles/classic_s9/kit.png'));
  const kitIdx = JSON.parse(readFileSync(join(REPO_ROOT, 'assets/tiles/classic_s9/kit.json'), 'utf8'));
  const t = kitIdx.tiles.find((e) => e.id === 'snow_v4') ?? kitIdx.tiles.find((e) => e.material === 'snow' && e.kind === 'base');
  writePng(REF_SNOW, crop(kitImg, t.x, t.y, 16, 16));
}

const SNOW_DESC = 'top-down 16-bit arcade pixel art wind-packed cool grey-white glacier snowfield, smooth calm flat colour masses with subtle pale blue-grey wind contours';

const wangJob = (key, lower, upper, transition, colors, seed, ref) => ({
  cacheKey: `p3_wang_${key}`,
  endpoint: '/create-tileset',
  mode: 'tileset',
  cost: 15,
  body: () => ({
    lower_description: lower,
    upper_description: upper,
    transition_description: transition,
    tile_size: { width: 16, height: 16 },
    mode: 'pro',
    view: 'high top-down',
    transition_size: 0.25,
    roundness: 1.25,
    boundary_amplitude: 0.26,
    boundary_seed: seed % 97,
    ...(ref === 'lower' ? { lower_reference_image: pngFileToApiImage(REF_SNOW) } : {}),
    ...(ref === 'upper' ? { upper_reference_image: pngFileToApiImage(REF_SNOW) } : {}),
    target_palette: { colors: uniq(colors) },
    seed,
  }),
});

const patchJob = (key, description, w, h, colors, seed) => ({
  cacheKey: `p3_${key}`,
  endpoint: '/generate-image-v2',
  mode: 'async-image',
  cost: 10,
  body: () => ({
    description,
    image_size: { width: w, height: h },
    no_background: false,
    target_palette: { colors: uniq(colors), max_colors: 16 },
    seed,
  }),
});

const JOBS = [
  wangJob(
    'chasm_snow',
    'top-down 16-bit arcade pixel art deep blue-black arctic glacial chasm water with scattered angular pale blue brash ice chunks, dark abyssal shadow depth, clean pixel clusters',
    SNOW_DESC,
    'organic curved chamfered glacier ice-cliff edge dropping into dark chasm: bright sunlit blue-white faceted ice cliff wall facing top-left light, thin crisp frost foam rim, deep dark shadow along bottom-right edge',
    [K, V0, V1, V2, V3, ...ICE, ...SNOW, CREST, RIM],
    7901,
    'upper',
  ),
  wangJob(
    'ice_snow',
    'top-down 16-bit arcade pixel art frozen sapphire glacier ice pond with smooth depth tones, delicate angular fracture lines and frosty brash ice edges, clean flat pixel clusters',
    SNOW_DESC,
    'organic curved snowy bank meeting frozen blue glacier ice: thin crisp frost rim line and soft cool blue bevel shadow',
    [K, ...ICE, ...SNOW, CREST, RIM],
    7902,
    'upper',
  ),
  wangJob(
    'snow_basalt',
    SNOW_DESC,
    'top-down 16-bit arcade pixel art dark blue-black volcanic arctic basalt rock outcrop, bold angular craggy facets with cold slate-blue lit top-left bevels and deep black crevices, flat colour masses',
    'chamfered organic basalt cliff edge rising out of snow with frost-dusted top-left ridge and a hard dark shadow cast lower-right onto the snow',
    [K, ...BASALT, ...SNOW],
    7903,
    'lower',
  ),
  patchJob(
    'patch_basalt_64',
    'seamless tileable pure top-down 16-bit arcade pixel art dark blue-black arctic basalt rock plateau surface, angular faceted slate crags lit from upper-left with cold pale blue-grey ridges and deep black cleft shadows, bold flat colour masses, no border, no text',
    64, 64,
    [K, ...BASALT, SNOW[1]],
    7911,
  ),
  patchJob(
    'patch_brash_64',
    'seamless tileable pure top-down 16-bit arcade pixel art very dark blue-black glacial chasm fjord water filled with sparse floating angular pale blue-white brash ice shards and cracked mini floes, mostly deep dark abyssal navy-black water with crisp lit ice chips, no border, no text',
    64, 64,
    [K, V0, V1, V2, V3, ICE[1], ICE[2], ICE[3], ICE[4], ICE[5], CREST],
    7912,
  ),
  patchJob(
    'patch_snowdrift_64',
    'seamless tileable pure top-down 16-bit arcade pixel art arctic glacier snowfield sculpted by wind into broad smooth diagonal snowdrifts running upper-left to lower-right, gentle pale cool grey-white sunlit slopes and soft cool blue-grey lee shadows, broad calm flat areas between drifts, clean pixel clusters, no border, no text',
    64, 64,
    [...SNOW, CREST],
    7913,
  ),
];

function spentSoFar() {
  const p = join(RAW_DIR, 'usage-ledger.jsonl');
  if (!existsSync(p)) return 0;
  let n = 0;
  for (const line of readFileSync(p, 'utf8').split('\n')) {
    if (!line.trim()) continue;
    const e = JSON.parse(line);
    if (e.usage?.type !== 'generations') throw new Error(`non-generation usage recorded for ${e.cacheKey}`);
    n += e.usage.generations ?? 0;
  }
  return n;
}

async function runGen(only) {
  ensureRefSnow();
  const jobs = JOBS.filter((j) => (!only.length || only.includes(j.cacheKey)) && !existsSync(join(RAW_DIR, j.cacheKey, 'meta.json')));
  if (!jobs.length) { console.log(`nothing to generate; p3 spent ${spentSoFar()} / ${BUDGET}`); return; }
  const cost = jobs.reduce((a, j) => a + j.cost, 0);
  const spent = spentSoFar();
  if (spent + cost > BUDGET) throw new Error(`budget exceeded: ${spent} + ${cost} > ${BUDGET}`);
  const bal = await getBalance();
  const left = bal.subscription?.generations ?? 0;
  console.log(`PixelLab balance: ${left} gens; p3 spent ${spent}; batch ${cost} gens`);
  if (left - cost <= STOP_AT) throw new Error('subscription balance too low');
  const res = await Promise.allSettled(jobs.map(async (j) => {
    const meta = await generateCached({ cacheKey: j.cacheKey, endpoint: j.endpoint, body: j.body(), mode: j.mode, rawDir: RAW_DIR });
    return `${j.cacheKey}: ${meta.files.length} files`;
  }));
  for (const r of res) console.log(r.status === 'fulfilled' ? r.value : `FAILED: ${r.reason?.message}`);
  console.log(`p3 spent total: ${spentSoFar()} / ${BUDGET}`);
}

/** Make a 64x64 patch cleanly tileable (strip 2 px PixelLab frame, then quilt/mirror-blend border 6 px) and lock to palette. */
function cleanPatch64(rawPath, paletteHexes, orphanPasses = 1) {
  const raw = readPng(rawPath);
  // Strip 2px frame PixelLab sometimes puts around 64x64 images -> 60x60 interior, tile smoothly to 64x64 via toroidal wrap
  const inner = crop(raw, 2, 2, raw.width - 4, raw.height - 4);
  const W = 64, H = 64;
  const out = blank(W, H);
  // 4-pixel toroidal seam blend using simple periodic sample
  const iw = inner.width, ih = inner.height;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const sx = x % iw, sy = y % ih;
    const so = (sy * iw + sx) * 4;
    out.data.set(inner.data.subarray(so, so + 4), (y * W + x) * 4);
  }
  const entries = buildPaletteEntries(uniq(paletteHexes));
  const cleaned = cleanImage(out, { paletteEntries: entries, autoUnscale: false, seamless: true, seamBlendPx: 3, orphanPasses });
  return cleaned.image;
}

const cornerMask = (c) => (c.NW === 'upper' ? 1 : 0) | (c.NE === 'upper' ? 2 : 0) | (c.SW === 'upper' ? 4 : 0) | (c.SE === 'upper' ? 8 : 0);

function loadCleanedWang(cacheKey, paletteHexes) {
  const meta = JSON.parse(readFileSync(join(RAW_DIR, cacheKey, 'meta.json'), 'utf8'));
  const entries = buildPaletteEntries(uniq(paletteHexes));
  const tiles = new Array(16);
  for (const t of meta.tiles) {
    const img = readPng(t.file);
    const cleaned = cleanImage(img, { paletteEntries: entries, autoUnscale: false, orphanPasses: 1 });
    tiles[cornerMask(t.corners)] = cleaned.image;
  }
  return tiles;
}

function inspectRaw() {
  const outDir = join(REPO_ROOT, 'agents/graphics-review/captures/w7-p3-inspect');
  mkdirSync(outDir, { recursive: true });
  // Contact sheet of the 3 Wang sets + 3 64x64 patches (cleaned)
  const basaltP = cleanPatch64(join(RAW_DIR, 'p3_patch_basalt_64/raw_11.png'), [K, ...BASALT], 1);
  const brashP = cleanPatch64(join(RAW_DIR, 'p3_patch_brash_64/raw_1.png'), [K, V0, V1, V2, V3, ICE[2], ICE[3], ICE[4], ICE[5], CREST], 0);
  const driftP = cleanPatch64(join(RAW_DIR, 'p3_patch_snowdrift_64/raw_6.png'), [SNOW[2], SNOW[3], SNOW[4], SNOW[5]], 1);
  const wChasm = loadCleanedWang('p3_wang_chasm_snow', [K, V0, V1, V2, V3, ...ICE, ...SNOW, CREST, RIM]);
  const wIce = loadCleanedWang('p3_wang_ice_snow', [K, ...ICE, ...SNOW, CREST, RIM]);
  const wBasalt = loadCleanedWang('p3_wang_snow_basalt', [K, ...BASALT, ...SNOW]);

  const sheet = blank(16 * 18 + 8, 64 + 16 * 4 + 32);
  for (let i = 0; i < sheet.data.length; i += 4) sheet.data.set([24, 28, 36, 255], i);
  [wChasm, wIce, wBasalt].forEach((set, row) => {
    for (let m = 0; m < 16; m++) if (set[m]) blit(sheet, set[m], 4 + m * 18, 4 + row * 20);
  });
  blit(sheet, basaltP, 4, 72);
  blit(sheet, brashP, 76, 72);
  blit(sheet, driftP, 148, 72);
  writePng(join(outDir, 'p3-s9-pixellab-cleaned-3x.png'), scaleNearest(sheet, 3));
  console.log('wrote', join(outDir, 'p3-s9-pixellab-cleaned-3x.png'));
}

function applyAssets() {
  const kitDir = join(REPO_ROOT, 'assets/tiles/classic_s9');
  const kitImg = readPng(join(kitDir, 'kit.png'));
  const kitIdx = JSON.parse(readFileSync(join(kitDir, 'kit.json'), 'utf8'));

  // 1. Remap any remaining brown rock colours in kit.png to new basalt ramp
  let remapped = 0;
  for (let y = 0; y < kitImg.height; y++) for (let x = 0; x < kitImg.width; x++) {
    const h = hexAt(kitImg, x, y);
    if (h && BROWN_TO_BASALT[h]) { put(kitImg, x, y, BROWN_TO_BASALT[h]); remapped++; }
  }

  // 2. Clean and write new PixelLab Wang sets into kit.png slots (ice_snow and snow_rock)
  const wIce = loadCleanedWang('p3_wang_ice_snow', [K, ...ICE, ...SNOW]);
  const wBasalt = loadCleanedWang('p3_wang_snow_basalt', [K, ...BASALT, ...SNOW]);
  const basaltP = cleanPatch64(join(RAW_DIR, 'p3_patch_basalt_64/raw_11.png'), [K, ...BASALT], 1);
  const brashP = cleanPatch64(join(RAW_DIR, 'p3_patch_brash_64/raw_1.png'), [K, V0, V1, V2, V3, ICE[2], ICE[3], ICE[4], ICE[5], CREST], 0);
  const driftP = cleanPatch64(join(RAW_DIR, 'p3_patch_snowdrift_64/raw_6.png'), [SNOW[2], SNOW[3], SNOW[4], SNOW[5]], 1);
  const wChasm = loadCleanedWang('p3_wang_chasm_snow', [K, V0, V1, V2, V3, ...ICE, ...SNOW, CREST, RIM]);

  for (const t of kitIdx.tiles) {
    if (t.kind === 'transition' && t.transitionPair === 'ice_snow' && wIce[t.maskBits]) {
      blit(kitImg, wIce[t.maskBits], t.x, t.y);
    }
    if (t.kind === 'transition' && t.transitionPair === 'snow_rock' && wBasalt[t.maskBits]) {
      blit(kitImg, wBasalt[t.maskBits], t.x, t.y);
    }
    if (t.kind === 'base' && t.material === 'rock') {
      blit(kitImg, crop(basaltP, 16, 16, 16, 16), t.x, t.y);
    }
  }

  writePng(join(kitDir, 'kit.png'), kitImg);
  kitIdx.imageSha256 = sha(readFileSync(join(kitDir, 'kit.png')));
  writeFileSync(join(kitDir, 'kit.json'), `${JSON.stringify(kitIdx, null, 2)}\n`);
  console.log(`kit.png updated (remapped ${remapped} brown px, updated ice_snow + snow_rock Wang sets & basalt base)`);

  // 3. Save committed cleaned PixelLab p3 texture atlas (basalt 64x64, brash 64x64, snowdrift 64x64, chasm_snow Wang 16x16x16)
  // so classic_s9.mjs config is 100% deterministic without needing the gitignored raw cache!
  const p3Atlas = blank(256, 80); // row 0..63: basalt(0..63), brash(64..127), snowdrift(128..191); row 64..79: chasm_snow Wang m0..m15
  blit(p3Atlas, basaltP, 0, 0);
  blit(p3Atlas, brashP, 64, 0);
  blit(p3Atlas, driftP, 128, 0);
  for (let m = 0; m < 16; m++) if (wChasm[m]) blit(p3Atlas, wChasm[m], m * 16, 64);
  writePng(join(kitDir, 'p3_materials.png'), p3Atlas);
  console.log(`wrote assets/tiles/classic_s9/p3_materials.png (${p3Atlas.width}x${p3Atlas.height})`);

  // 4. Remap brown rock in classic_s9-landmarks (nunatak) to dark blue-black basalt!
  const lmDir = join(REPO_ROOT, 'assets/sprites/classic_s9-landmarks');
  const lmImg = readPng(join(lmDir, 'landmarks.png'));
  const lmMan = JSON.parse(readFileSync(join(lmDir, 'manifest.json'), 'utf8'));
  let lmRemapped = 0;
  for (let y = 0; y < lmImg.height; y++) for (let x = 0; x < lmImg.width; x++) {
    const o = (y * lmImg.width + x) * 4;
    if (lmImg.data[o + 3] < 255) continue;
    const h = hexAt(lmImg, x, y);
    if (h && BROWN_TO_BASALT[h]) { put(lmImg, x, y, BROWN_TO_BASALT[h]); lmRemapped++; }
  }
  writePng(join(lmDir, 'landmarks.png'), lmImg);
  lmMan.imageSha256 = sha(readFileSync(join(lmDir, 'landmarks.png')));
  writeFileSync(join(lmDir, 'manifest.json'), `${JSON.stringify(lmMan, null, 1)}\n`);
  console.log(`classic_s9-landmarks updated (remapped ${lmRemapped} brown rock px in nunatak to basalt)`);
}

if (isMain(import.meta.url)) {
  const cmd = process.argv[2] ?? 'gen';
  if (cmd === 'gen') await runGen(process.argv.slice(3));
  else if (cmd === 'inspect') inspectRaw();
  else if (cmd === 'apply') applyAssets();
  else { console.error('usage: classic_s9_p3.mjs gen|inspect|apply'); process.exit(2); }
}
