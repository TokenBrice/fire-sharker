#!/usr/bin/env node
// Core Sector 5 ("Frostbound Perimeter") PixelLab organic terrain kit + landmark pack builder (task t5).
//
//   node tools/artgen/stages/core_s5.mjs gen [cacheKey ...]   PixelLab jobs (cached, <= 195 gens, never touches USD)
//   node tools/artgen/stages/core_s5.mjs inspect              Write contact sheets of raw candidates to /tmp/core_s5_pl
//   node tools/artgen/stages/core_s5.mjs build [--preview d]  Clean + palette-lock -> assets/tiles/core_s5/kit.{png,json}
//                                                             + clean PixelLab organic landmarks into core_s5-landmarks
//
// Zero third-party references; plain physical arctic descriptions only; every committed pixel is cleaned
// and locked to assets/palettes/core_s5.json via tools/artgen/clean.mjs.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { encodePng, readPng, scaleNearest, writePng } from '../../gfx/png.mjs';
import { buildPaletteEntries, cleanImage, hexToRgb } from '../clean.mjs';
import { LANDMARK_SHADOW_ALPHA, LANDMARK_SHADOW_RGB, LANDMARK_SHADOW_TIERS, recastSilhouetteShadow } from '../landmarkShadow.mjs';
import { DEFAULT_RAW_DIR, REPO_ROOT, generateCached, getBalance, pngFileToApiImage } from '../pixellab.mjs';

export const PAL = JSON.parse(readFileSync(join(REPO_ROOT, 'assets/palettes/core_s5.json'), 'utf8'));
export const K = PAL.shared.black;
export const SEA = PAL.sea;                  // 12: SH, D0..D3, D4, D5, H0..H2, F0, F1
export const SNOW = PAL.ice.slice(0, 7);     // SN0..SN6
export const ICE = PAL.ice.slice(7, 14);     // BI0..BI6
export const ROCK = PAL.fort.slice(0, 5);    // RK0..RK4 dark arctic slate
export const BUNKER = PAL.fort.slice(5, 10); // BN0..BN4 dark slate bunker concrete
export const AMBER = PAL.fort.slice(10, 15); // AM0..AM4 warm amber accents

const uniq = (a) => [...new Set(a)];
const BUDGET = 195;
const STOP_AT = 50;
const T = 16;
const REF_SNOW = join(DEFAULT_RAW_DIR, 'cs5_ref_snow16.png');

const TOP = 'pure orthographic top-down 90-degree overhead view, 16-bit arcade pixel art,';
const LM_TAIL = 'single key light from top-left, bold flat colour masses, bright top-left bevels, clean crisp pixel clusters, no dither, no text, transparent background';
const SNOW_D = 'top-down 16-bit arcade pixel art calm wind-packed arctic cool-ivory snow field, broad smooth pale cool blue-white snow surface with subtle long soft wind ridges, clean flat colour masses';

const wang = (key, lower, upper, transition, colors, seed, ref) => ({
  cacheKey: `cs5_wang_${key}`,
  endpoint: '/create-tileset',
  mode: 'tileset',
  cost: 15,
  needsRef: Boolean(ref),
  body: () => ({
    lower_description: lower,
    upper_description: upper,
    transition_description: transition,
    tile_size: { width: 16, height: 16 },
    mode: 'pro',
    view: 'high top-down',
    transition_size: 0.25,
    roundness: 1.05,
    boundary_amplitude: 0.24,
    boundary_seed: seed % 97,
    ...(ref === 'lower' ? { lower_reference_image: pngFileToApiImage(REF_SNOW) } : {}),
    ...(ref === 'upper' ? { upper_reference_image: pngFileToApiImage(REF_SNOW) } : {}),
    target_palette: { colors: uniq(colors) },
    seed,
  }),
});

const image = (key, description, w, h, colors, seed, noBg) => ({
  cacheKey: `cs5_${key}`,
  endpoint: '/generate-image-v2',
  mode: 'async-image',
  cost: 10,
  body: () => ({
    description,
    image_size: { width: w, height: h },
    no_background: noBg,
    target_palette: { colors: uniq(colors), max_colors: 16 },
    seed,
  }),
});

export const JOBS = [
  wang(
    'ice_snow',
    'top-down 16-bit arcade pixel art wind-scoured glacier-blue ice field, smooth deep cobalt-blue arctic ice with crisp pale frost streaks and deep sapphire cracks, clean flat colour masses',
    SNOW_D,
    'windswept snowbank edge over blue glacier ice: crisp bright cool-ivory snow cornice lip casting a cool cobalt-blue shadow onto the ice to the lower-right',
    [K, ...SNOW, ...ICE],
    5101,
    null,
  ),
  wang(
    'snow_rock',
    SNOW_D,
    'top-down 16-bit arcade pixel art jagged dark arctic slate rock ridge, angular cold blue-black basalt crags with frosted pale top-left ledges and deep black shadow clefts, clean flat colour masses',
    'sharp dark slate rock emerging from wind-packed snow, casting a hard deep cobalt-blue shadow onto the snow to the lower-right',
    [K, ...SNOW, ...ROCK],
    5102,
    'lower',
  ),
  wang(
    'sea_snow',
    'top-down 16-bit arcade pixel art very dark deep arctic slate-navy ocean water, dense subtle diagonal dark ripples, calm deep cold water',
    SNOW_D,
    'fractured arctic pack-ice shelf edge over dark ocean water: crisp bright pale-ice shelf lip with a dark deep-navy shadow band directly under the ice edge',
    [K, ...SEA.slice(0, 7), SEA[10], SEA[11], ...SNOW],
    5103,
    'upper',
  ),
  wang(
    'bunker_snow',
    'top-down 16-bit arcade pixel art heavy dark-slate armored concrete bunker deck made of dark grey-blue slab plates with thin dark seams and frosted rivets, clean flat colour masses',
    SNOW_D,
    'thick wind-carved cool-ivory snowdrifts piled over the edge of dark slate concrete slabs, casting a cool blue shadow onto the concrete',
    [K, ...BUNKER, ...SNOW],
    5104,
    'upper',
  ),
  image(
    'patch_dunes_64',
    'seamless tileable top-down 16-bit arcade pixel art arctic snowfield sculpted by wind into long diagonal snow dunes running upper-left to lower-right, smooth calm cool-ivory snow with crisp sunlit crest lines and bold cobalt-blue shadowed lee faces, clean flat pixel clusters, no border, no objects',
    64,
    64,
    [...SNOW, ICE[5]],
    5201,
    false,
  ),
  image(
    'patch_crevasse_64',
    'seamless tileable top-down 16-bit arcade pixel art wind-scoured blue glacier ice split by long bold diagonal sapphire crevasses, deep dark navy-black abyss rifts with bright pale-blue lit lips and smooth cobalt ice sheets between them, bold clean pixel clusters, no border, no objects',
    64,
    64,
    [K, ...ICE, SNOW[5], SNOW[6]],
    5202,
    false,
  ),
  image(
    'patch_pressure_64',
    'seamless tileable top-down 16-bit arcade pixel art frozen arctic sea pack-ice pressure ridges, jagged upturned pale blue-white ice blocks and fractured pressure slabs casting crisp dark cobalt shadows across smooth frozen snow-ice plates, clean flat colour clusters, no border, no objects',
    64,
    64,
    [K, ...SNOW, ICE[2], ICE[3], ICE[4], ICE[5]],
    5203,
    false,
  ),
  image(
    'lm_ice_wreck',
    `${TOP} a small rusted dark-navy and rust-red arctic expedition trawler ship wreck frozen and listing sideways inside jagged blue pack-ice pressure ridges, frosted bridge cabin, broken stub mast, snow patches on deck, completely unarmed civilian wreck with no guns or turrets, ${LM_TAIL}`,
    48,
    64,
    [K, ...ROCK, ...BUNKER, ...SNOW.slice(1), ICE[3], ICE[4], ...AMBER.slice(0, 3)],
    5301,
    true,
  ),
  image(
    'lm_buried_ruin',
    `${TOP} a collapsed abandoned dark-slate concrete arctic bunker ruin half-buried under a thick wind-carved cool-ivory snowdrift spilling over its northwest corner, cracked dark armored roof slabs, broken parapet wall, one small warm glowing amber beacon light on the exposed corner, clearly passive ruined structure with no guns, ${LM_TAIL}`,
    52,
    48,
    [K, ...BUNKER, ...SNOW.slice(0, 6), ...AMBER],
    5302,
    true,
  ),
  image(
    'lm_supply_sledge',
    `${TOP} two small parked polar expedition steel cargo sledges on ski runners resting in snow, loaded with tarped dark slate-grey crates and warm orange-amber fuel drums, non-military passive supply cargo with no weapons, ${LM_TAIL}`,
    48,
    44,
    [K, ...BUNKER, ...ROCK.slice(1), ...SNOW.slice(1, 6), ...AMBER],
    5303,
    true,
  ),
];

function spentSoFar() {
  const p = join(DEFAULT_RAW_DIR, 'usage-ledger.jsonl');
  if (!existsSync(p)) return 0;
  let n = 0;
  for (const line of readFileSync(p, 'utf8').split('\n')) {
    if (!line.trim()) continue;
    const e = JSON.parse(line);
    if (!String(e.cacheKey).startsWith('cs5_')) continue;
    if (e.usage?.type !== 'generations') throw new Error(`non-generation usage recorded for ${e.cacheKey}: stopping`);
    n += e.usage.generations ?? 0;
  }
  return n;
}

const cornerMask = (c) => (c.NW === 'upper' ? 1 : 0) | (c.NE === 'upper' ? 2 : 0) | (c.SW === 'upper' ? 4 : 0) | (c.SE === 'upper' ? 8 : 0);

function ensureRefSnow() {
  const metaPath = join(DEFAULT_RAW_DIR, 'cs5_wang_ice_snow', 'meta.json');
  if (!existsSync(metaPath)) return false;
  const meta = JSON.parse(readFileSync(metaPath, 'utf8'));
  const t15 = meta.tiles.find((t) => cornerMask(t.corners) === 15);
  if (!t15) throw new Error('cs5_wang_ice_snow: mask 15 tile missing');
  const src = join(DEFAULT_RAW_DIR, 'cs5_wang_ice_snow', `tile_${String(t15.index).padStart(2, '0')}.png`);
  writeFileSync(REF_SNOW, readFileSync(src));
  return true;
}

async function gen(only) {
  const pending = JOBS.filter((j) => (!only.length || only.includes(j.cacheKey)) && !existsSync(join(DEFAULT_RAW_DIR, j.cacheKey, 'meta.json')));
  if (!pending.length) {
    ensureRefSnow();
    console.log(`nothing to generate; cs5 spent ${spentSoFar()} of ${BUDGET}`);
    return;
  }
  const batch1 = pending.filter((j) => !j.needsRef);
  const batch2 = pending.filter((j) => j.needsRef);

  const runBatch = async (batch, label) => {
    if (!batch.length) return;
    const cost = batch.reduce((a, j) => a + j.cost, 0);
    const spent = spentSoFar();
    if (spent + cost > BUDGET) throw new Error(`budget: ${spent} spent, ${label} (${cost}) would exceed ${BUDGET}`);
    const bal = await getBalance();
    const left = bal.subscription?.generations ?? 0;
    console.log(`[${label}] subscription left ${left}; cs5 spent ${spent}; batch cost ${cost}`);
    if (left - cost <= STOP_AT) throw new Error(`subscription balance (${left}) too low for batch (${cost}); stopping before USD credit`);
    const res = await Promise.allSettled(batch.map(async (j) => {
      const meta = await generateCached({ cacheKey: j.cacheKey, endpoint: j.endpoint, body: j.body(), mode: j.mode });
      for (const u of meta.usage ?? []) if (u.type !== 'generations') throw new Error(`unexpected billing type ${u.type}`);
      return `${j.cacheKey}: ${meta.files.length} files`;
    }));
    for (const r of res) console.log(r.status === 'fulfilled' ? `  OK ${r.value}` : `  FAIL ${r.reason?.message}`);
  };

  await runBatch(batch1, 'batch1');
  if (batch2.length) {
    if (!ensureRefSnow()) throw new Error(`cannot run ref-linked Wang sets: ${REF_SNOW} missing`);
    await runBatch(batch2, 'batch2');
  }
  console.log(`cs5 total spent: ${spentSoFar()} of ${BUDGET} generations`);
}

// ── Image helpers ───────────────────────────────────────────────────────────────────────────────────────────────

const blank = (w, h) => ({ width: w, height: h, data: new Uint8Array(w * h * 4) });
const RGB = new Map();
const rgbOf = (hex) => { let v = RGB.get(hex); if (!v) { v = hexToRgb(hex); RGB.set(hex, v); } return v; };
function put(im, x, y, hex, a = 255) {
  if (x < 0 || y < 0 || x >= im.width || y >= im.height) return;
  const o = (y * im.width + x) * 4, [r, g, b] = rgbOf(hex);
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
function hash(i, j, salt = 0) {
  let h = (i * 374761393 + j * 668265263 + salt * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
function hsvOf(r, g, b) {
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
  let h = 0;
  if (d) h = mx === r ? 60 * (((g - b) / d) % 6) : mx === g ? 60 * ((b - r) / d + 2) : 60 * ((r - g) / d + 4);
  return [(h + 360) % 360, mx ? d / mx : 0, mx / 255];
}

/** Remove isolated 1-2 px stray specks on a snow field (e.g. PixelLab ref-snow blue dots). */
function stripSnowSpecks(im) {
  const out = { ...im, data: im.data.slice() };
  const calm = new Set([SNOW[4], SNOW[5], SNOW[6]]);
  for (let y = 0; y < im.height; y++) for (let x = 0; x < im.width; x++) {
    const h = hexAt(im, x, y);
    if (!h || calm.has(h)) continue;
    let calmN = 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      if (!dx && !dy) continue;
      const nh = hexAt(im, Math.min(im.width - 1, Math.max(0, x + dx)), Math.min(im.height - 1, Math.max(0, y + dy)));
      if (calm.has(nh)) calmN++;
    }
    if (calmN >= 6) put(out, x, y, SNOW[5]);
  }
  return out;
}

/** Feather a multi-tile organic patch's features smoothly into `bodyHex` near its outer border so it stamps seamlessly. */
function featherBlock(im, isBody, bodyHex, margin = 6, oval = false) {
  const W = im.width, H = im.height, feat = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) feat[y * W + x] = isBody(hexAt(im, x, y)) ? 0 : 1;
  const depth = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (!feat[y * W + x]) continue;
    let d = 0;
    for (let r = 1; r <= 3; r++) {
      let all = true;
      for (let dy = -r; dy <= r && all; dy++) for (let dx = -r; dx <= r; dx++) {
        const xx = x + dx, yy = y + dy;
        if (xx < 0 || yy < 0 || xx >= W || yy >= H || !feat[yy * W + xx]) { all = false; break; }
      }
      if (!all) break;
      d = r;
    }
    depth[y * W + x] = d;
  }
  const out = { ...im, data: im.data.slice() };
  const cx = (W - 1) / 2, cy = (H - 1) / 2;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (!feat[y * W + x]) continue;
    let d = Math.min(x, y, W - 1 - x, H - 1 - y);
    if (oval) {
      const ed = Math.round((W * 0.48) - Math.hypot(x - cx, y - cy));
      d = Math.min(d, ed);
    }
    if (d < margin - 2 * depth[y * W + x] || d < 2) put(out, x, y, bodyHex);
  }
  return out;
}

function wangRaw(key) {
  const meta = JSON.parse(readFileSync(join(DEFAULT_RAW_DIR, `cs5_wang_${key}`, 'meta.json'), 'utf8'));
  const out = new Array(16);
  for (const t of meta.tiles) {
    const file = join(DEFAULT_RAW_DIR, `cs5_wang_${key}`, `tile_${String(t.index).padStart(2, '0')}.png`);
    out[cornerMask(t.corners)] = { corners: t.corners, img: readPng(file) };
  }
  for (let m = 0; m < 16; m++) if (!out[m]) throw new Error(`cs5_wang_${key}: mask ${m} missing`);
  return out;
}

function lockImg(im, allowedHexes, opts = {}) {
  return cleanImage(im, {
    paletteEntries: buildPaletteEntries(uniq(allowedHexes)),
    autoUnscale: false,
    orphanPasses: opts.orphanPasses ?? 1,
    selectiveOutline: opts.selectiveOutline ?? false,
    outlineHex: K,
  }).image;
}

/** Build `assets/tiles/core_s5/kit.{png,json}` from our bespoke cleaned PixelLab Wang sets & 64x64 arctic patches. */
function buildKit(previewDir) {
  const entries = [];
  const addTile = (meta, im) => entries.push({ ...meta, im });

  // 1. Clean all 4 bespoke PixelLab Wang sets onto Core S5 sub-palettes (snow capped at SN5 V=0.85; SN6 reserved for 1px rims!)
  const SNOW_CALM = SNOW.slice(0, 6);
  const WANG_DEFS = [
    { key: 'ice_snow', pair: 'ice_snow', lower: 'bare_ice', upper: 'snow', sub: [K, ...SNOW_CALM, ...ICE] },
    { key: 'snow_rock', pair: 'snow_rock', lower: 'snow', upper: 'rock', sub: [K, ...SNOW_CALM, ...ROCK] },
    { key: 'sea_snow', pair: 'sea_snow', lower: 'arctic_sea', upper: 'snow', sub: [K, ...SEA.slice(0, 7), ...SNOW_CALM] },
    { key: 'bunker_snow', pair: 'bunker_snow', lower: 'bunker', upper: 'snow', sub: [K, ...BUNKER, ...SNOW_CALM] },
  ];
  const cleanedWang = {};
  for (const w of WANG_DEFS) {
    const raw = wangRaw(w.key);
    cleanedWang[w.key] = raw.map((slot, mask) => {
      let im = lockImg(slot.img, w.sub, { orphanPasses: 1 });
      im = stripSnowSpecks(im);
      return im;
    });
  }

  // 2. Calm snow base variants (v0..v5): locked strictly to SN1..SN5 (calm body V=0.82-0.85, zero SN6 glare!)
  const dunes5 = lockImg(readPng(join(DEFAULT_RAW_DIR, 'cs5_patch_dunes_64', 'raw_5.png')), SNOW.slice(1, 6), { orphanPasses: 1 });
  const dunes11 = lockImg(readPng(join(DEFAULT_RAW_DIR, 'cs5_patch_dunes_64', 'raw_11.png')), SNOW.slice(1, 6), { orphanPasses: 1 });
  const snowBases = [
    cleanedWang.ice_snow[15],
    crop(dunes5, 16, 16, T, T),
    crop(dunes5, 32, 32, T, T),
    crop(dunes11, 16, 16, T, T),
    stripSnowSpecks(crop(dunes5, 16, 32, T, T)),
    stripSnowSpecks(crop(dunes11, 32, 16, T, T)),
  ];
  snowBases.forEach((im, v) => addTile({ id: `snow_v${v}`, material: 'snow', kind: 'base', variant: v }, im));

  // 3. Wind-scoured bare_ice base variants (v0..v2): from cs5_wang_ice_snow mask 0 + calm crops of patch_crevasse_64 raw_5 & raw_9
  const crevCalmA = lockImg(readPng(join(DEFAULT_RAW_DIR, 'cs5_patch_crevasse_64', 'raw_10.png')), [K, ...ICE], { orphanPasses: 1 });
  const iceBases = [
    cleanedWang.ice_snow[0],
    crop(crevCalmA, 0, 16, T, T),
    crop(crevCalmA, 32, 0, T, T),
  ];
  iceBases.forEach((im, v) => addTile({ id: `bare_ice_v${v}`, material: 'bare_ice', kind: 'base', variant: v }, im));

  // 4. Dark arctic slate rock base (v0) & dark-slate bunker concrete base (v0)
  addTile({ id: 'rock_v0', material: 'rock', kind: 'base', variant: 0 }, cleanedWang.snow_rock[15]);
  addTile({ id: 'bunker_v0', material: 'bunker', kind: 'base', variant: 0 }, cleanedWang.bunker_snow[0]);

  // 5. All 4 Wang sets (masks 0..15)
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

  // 6. Multi-tile organic feature blocks cut from cherry-picked 64x64 PixelLab patches & feathered seamlessly:
  //    - Snow dunes: patch_dunes_64 raw_4 (bold sculpted dunes) & raw_2 (sweeping diagonal lee shadow)
  //    - Pressure ridges (unique frozen-SEA identity!): patch_pressure_64 raw_0 (diagonal ridge), raw_3 (crest ridge), raw_2 (ice rubble)
  //    - Diagonal sapphire crevasses: patch_crevasse_64 raw_1, raw_3, raw_6, raw_8, raw_11
  const SNOW_BODY = new Set([SNOW[4], SNOW[5]]);
  const ICE_BODY = new Set([ICE[3], ICE[4], ICE[5]]);
  const BLOCK_SPECS = [
    { id: 'dune_a', material: 'snow_dune', file: 'cs5_patch_dunes_64/raw_4.png', at: [8, 8], size: 48, sub: SNOW_CALM, body: SNOW_BODY, bodyHex: SNOW[5] },
    { id: 'dune_c', material: 'snow_dune', file: 'cs5_patch_dunes_64/raw_1.png', at: [8, 8], size: 48, sub: SNOW_CALM, body: SNOW_BODY, bodyHex: SNOW[5] },
    { id: 'pressure_diag', material: 'pressure_ridge', file: 'cs5_patch_pressure_64/raw_0.png', at: [8, 8], size: 48, sub: [K, ...SNOW_CALM, ICE[2], ICE[3], ICE[4], ICE[5]], body: SNOW_BODY, bodyHex: SNOW[5] },
    { id: 'pressure_crest', material: 'pressure_ridge', file: 'cs5_patch_pressure_64/raw_3.png', at: [8, 8], size: 48, sub: [K, ...SNOW_CALM, ICE[2], ICE[3], ICE[4], ICE[5]], body: SNOW_BODY, bodyHex: SNOW[5] },
    { id: 'crev_slash_a', material: 'bare_ice', file: 'cs5_patch_crevasse_64/raw_1.png', at: [8, 8], size: 48, sub: [K, ...ICE], body: ICE_BODY, bodyHex: ICE[4] },
    { id: 'crev_icicle', material: 'bare_ice', file: 'cs5_patch_crevasse_64/raw_6.png', at: [8, 8], size: 48, sub: [K, ...ICE], body: ICE_BODY, bodyHex: ICE[4] },
    { id: 'crev_twin', material: 'bare_ice', file: 'cs5_patch_crevasse_64/raw_8.png', at: [8, 8], size: 48, sub: [K, ...ICE], body: ICE_BODY, bodyHex: ICE[4] },
    { id: 'crev_fork', material: 'bare_ice', file: 'cs5_patch_crevasse_64/raw_11.png', at: [8, 8], size: 48, sub: [K, ...ICE], body: ICE_BODY, bodyHex: ICE[4] },
  ];

  for (const b of BLOCK_SPECS) {
    const raw = readPng(join(DEFAULT_RAW_DIR, b.file));
    let sub = lockImg(crop(raw, b.at[0], b.at[1], b.size, b.size), b.sub, { orphanPasses: 1 });
    const isSnowFeat = b.material === 'pressure_ridge' || b.material === 'snow_dune';
    sub = featherBlock(sub, (h) => b.body.has(h), b.bodyHex, isSnowFeat ? 7 : 5, isSnowFeat);
    const cols = b.size / T, rows = b.size / T;
    for (let by = 0; by < rows; by++) for (let bx = 0; bx < cols; bx++) {
      addTile({
        id: `blk_${b.id}_${bx}_${by}`,
        material: b.material,
        kind: 'block',
        block: { id: b.id, bx, by, cols, rows },
      }, crop(sub, bx * T, by * T, T, T));
    }
  }

  // Pack kit PNG sheet (16 cols)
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
  const pngBuf = encodePng(sheet);
  writeFileSync(join(outDir, 'kit.png'), pngBuf);
  const kitJson = {
    version: 1,
    generator: 'tools/artgen/stages/core_s5.mjs (PixelLab pro + clean.mjs)',
    stage: 'core_s5',
    image: 'kit.png',
    palette: 'assets/palettes/core_s5.json',
    tileSize: T,
    sheetCols: COLS,
    tileCount: indexTiles.length,
    tiles: indexTiles,
  };
  writeFileSync(join(outDir, 'kit.json'), `${JSON.stringify(kitJson, null, 2)}\n`);
  if (previewDir) {
    mkdirSync(previewDir, { recursive: true });
    writePng(join(previewDir, 'core_s5-kit-4x.png'), scaleNearest(sheet, 4));
  }
  console.log(`Built assets/tiles/core_s5/kit.{png,json} (${indexTiles.length} tiles, ${sheet.width}x${sheet.height})`);
}

/**
 * Clean the 3 cherry-picked PixelLab organic landmarks (`ice_wreck`, `buried_ruin`, `supply_sledge`), lock to <= 15
 * Core S5 colours, trim & apply the unified 45-deg lower-right hard cast shadow (#0b0d1a alpha 150), and merge them
 * cleanly with the 3 crisp Track L architectural landmarks (`beacon_mast`, `weather_station`, `radar_hut`) in
 * `assets/sprites/core_s5-landmarks/{landmarks.png,manifest.json}`.
 */
function mergePixelLabLandmarks(previewDir) {
  const lmDir = join(REPO_ROOT, 'assets/sprites/core_s5-landmarks');
  const existingManifest = JSON.parse(readFileSync(join(lmDir, 'manifest.json'), 'utf8'));
  const existingSheet = readPng(join(lmDir, existingManifest.image));

  // Keep our 3 crisp Track L hard-surface structures (beacon_mast, weather_station, radar_hut)
  const KEEP_TRACK_L = new Set(['v8p_lm_cs5_beacon_mast', 'v8p_lm_cs5_weather_station', 'v8p_lm_cs5_radar_hut']);
  const finalSprites = [];
  for (const s of existingManifest.sprites) {
    if (!KEEP_TRACK_L.has(s.id)) continue;
    finalSprites.push({ id: s.id, type: s.id.slice('v8p_lm_cs5_'.length), img: crop(existingSheet, s.x, s.y, s.w, s.h), source: 'Track L' });
  }

  // Helper: trim transparent border & cleanly downscale oversized raw landmark to target max dims before cleaning.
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

  // Clean our 3 cherry-picked PixelLab organic landmarks!
  const PL_SPECS = [
    {
      type: 'ice_wreck',
      file: 'cs5_lm_ice_wreck/raw_1.png',
      // Trim outer rectangular edge of ice-crack background smoothly into an oval ship+pressure-ice silhouette!
      ovalTrim: [0.94, 0.94],
      maxDims: [34, 44],
      palette: [K, ROCK[1], ROCK[2], ROCK[3], BN_H(1), BN_H(2), BN_H(3), SNOW[2], SNOW[4], SNOW[5], ICE[2], ICE[4], AMBER[0], AMBER[1], AMBER[2]],
      shadowLen: LANDMARK_SHADOW_TIERS.low, // 4 px
    },
    {
      type: 'buried_ruin',
      file: 'cs5_lm_buried_ruin/raw_2.png',
      maxDims: [34, 34],
      palette: [K, BN_H(0), BN_H(1), BN_H(2), BN_H(3), BN_H(4), SNOW[1], SNOW[2], SNOW[4], SNOW[5], SNOW[6], AMBER[1], AMBER[2], AMBER[3], AMBER[4]],
      shadowLen: LANDMARK_SHADOW_TIERS.lowMed, // 5 px
    },
    {
      type: 'supply_sledge',
      file: 'cs5_lm_supply_sledge/raw_8.png',
      maxDims: [36, 32],
      palette: [K, BN_H(0), BN_H(1), BN_H(2), BN_H(3), BN_H(4), ROCK[2], SNOW[2], SNOW[4], SNOW[5], AMBER[0], AMBER[1], AMBER[2], AMBER[3], AMBER[4]],
      shadowLen: LANDMARK_SHADOW_TIERS.low, // 4 px
    },
  ];
  function BN_H(i) { return BUNKER[i]; }

  for (const sp of PL_SPECS) {
    let raw = readPng(join(DEFAULT_RAW_DIR, sp.file));
    // For ice_wreck: trim canvas corners & drop tiny detached outer splinter flecks (< 14 px) so the silhouette is crisp!
    if (sp.ovalTrim) {
      const cx = (raw.width - 1) / 2, cy = (raw.height - 1) / 2;
      const rx = raw.width * 0.5 * sp.ovalTrim[0], ry = raw.height * 0.5 * sp.ovalTrim[1];
      raw = { ...raw, data: raw.data.slice() };
      for (let y = 0; y < raw.height; y++) for (let x = 0; x < raw.width; x++) {
        const d = Math.hypot((x - cx) / rx, (y - cy) / ry);
        if (d > 0.96) raw.data[(y * raw.width + x) * 4 + 3] = 0;
      }
      // Keep only connected opaque components >= 14 px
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
        if (comp.length < 14) for (const q of comp) raw.data[q * 4 + 3] = 0;
      }
    }
    if (sp.maxDims) raw = fitRaw(raw, sp.maxDims[0], sp.maxDims[1]);
    const cleaned = cleanImage(raw, {
      paletteEntries: buildPaletteEntries(uniq(sp.palette)),
      autoUnscale: false,
      orphanPasses: 1,
      selectiveOutline: true,
      outlineHex: K,
    }).image;
    const shadowed = recastSilhouetteShadow(cleaned, sp.shadowLen);

    // Audit colour count (<= 16), bullet band, hazard yellow
    const cols = new Set();
    for (let i = 0; i < shadowed.data.length; i += 4) {
      if (shadowed.data[i + 3] < 255) continue;
      const r = shadowed.data[i], g = shadowed.data[i + 1], b = shadowed.data[i + 2];
      const [H, S, V] = hsvOf(r, g, b);
      if (H >= 280 && H <= 340 && S > 0.55 && V > 0.55) throw new Error(`${sp.type}: forbidden bullet colour`);
      if (H >= 40 && H <= 62 && S > 0.6 && V > 0.7) throw new Error(`${sp.type}: forbidden hazard yellow`);
      cols.add((r << 16) | (g << 8) | b);
    }
    if (cols.size > 16) throw new Error(`${sp.type}: ${cols.size} colours > 16`);
    finalSprites.push({ id: `v8p_lm_cs5_${sp.type}`, type: sp.type, img: shadowed, colors: cols.size, source: 'PixelLab' });
  }

  // Stable order: beacon_mast, weather_station, buried_ruin, ice_wreck, supply_sledge, radar_hut
  const ORDER = ['beacon_mast', 'weather_station', 'buried_ruin', 'ice_wreck', 'supply_sledge', 'radar_hut'];
  finalSprites.sort((a, b) => ORDER.indexOf(a.type) - ORDER.indexOf(b.type));

  // Repack sheet cleanly with 2 px gutter
  const GAP = 2, MAX_W = 280;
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
    generator: 'tools/spritegen/buildCoreS5Landmarks.ts (Track L) + tools/artgen/stages/core_s5.mjs (PixelLab + clean.mjs)',
    image: 'landmarks.png',
    imageSha256: createHash('sha256').update(pngBuf).digest('hex'),
    note: 'Decorative Core Sector 5 (Frostbound Perimeter) set-pieces: Track L hard-surface structures (beacon_mast, weather_station, radar_hut) + PixelLab cleaned organic set-pieces (buried_ruin, ice_wreck, supply_sledge). Unified hard cast shadow baked (#0b0d1a, alpha 150).',
    sprites: placed.map((p) => {
      const cols = new Set();
      for (let i = 0; i < p.img.data.length; i += 4) if (p.img.data[i + 3] === 255) cols.add((p.img.data[i] << 16) | (p.img.data[i + 1] << 8) | p.img.data[i + 2]);
      return {
        id: p.id,
        x: p.x,
        y: p.y,
        w: p.w,
        h: p.h,
        anchorX: 0,
        anchorY: 0,
        layer: 'L0_Terrain',
        pixelScale: 1,
        silhouette: false,
        tags: ['landmark', 'decorative', 'core_s5', p.type],
        colors: cols.size,
      };
    }),
  };
  writeFileSync(join(lmDir, 'landmarks.png'), pngBuf);
  writeFileSync(join(lmDir, 'manifest.json'), `${JSON.stringify(manifest, null, 1)}\n`);

  if (previewDir) {
    mkdirSync(previewDir, { recursive: true });
    // Composite final 6 landmarks onto Core S5 snow, blue ice, and slate concrete at 3x
    const bgs = [[0xc0, 0xcc, 0xd8], [0x44, 0x80, 0xc2], [0x46, 0x53, 0x68]];
    const W = sheetW, H = sheetH * 3;
    const out = new Uint8Array(W * H * 4);
    for (let bi = 0; bi < 3; bi++) {
      const [br, bg, bb] = bgs[bi];
      for (let y = 0; y < sheetH; y++) for (let x = 0; x < W; x++) {
        const si = (y * W + x) * 4, di = ((bi * sheetH + y) * W + x) * 4;
        const a = sheet.data[si + 3] / 255;
        out[di] = Math.round(br * (1 - a) + sheet.data[si] * a);
        out[di + 1] = Math.round(bg * (1 - a) + sheet.data[si + 1] * a);
        out[di + 2] = Math.round(bb * (1 - a) + sheet.data[si + 2] * a);
        out[di + 3] = 255;
      }
    }
    writePng(join(previewDir, 'core_s5-landmarks-hybrid-3x.png'), scaleNearest({ width: W, height: H, data: out }, 3));
  }
  console.log(`Merged 6 Core S5 landmarks (3 Track L + 3 PixelLab) -> ${lmDir}/landmarks.png (${sheetW}x${sheetH})`);
  for (const s of manifest.sprites) console.log(`  ${s.id}: ${s.w}x${s.h}, ${s.colors} colours`);
}

function inspect() {
  const outDir = '/tmp/core_s5_pl';
  mkdirSync(outDir, { recursive: true });
  const wangKeys = ['ice_snow', 'snow_rock', 'sea_snow', 'bunker_snow'];
  const wW = 16 * 17 + 1, wH = wangKeys.length * 17 + 1;
  const wData = new Uint8Array(wW * wH * 4).fill(255);
  wangKeys.forEach((key, row) => {
    const metaPath = join(DEFAULT_RAW_DIR, `cs5_wang_${key}`, 'meta.json');
    if (!existsSync(metaPath)) return;
    const meta = JSON.parse(readFileSync(metaPath, 'utf8'));
    for (const t of meta.tiles) {
      const m = cornerMask(t.corners);
      const im = readPng(join(DEFAULT_RAW_DIR, `cs5_wang_${key}`, `tile_${String(t.index).padStart(2, '0')}.png`));
      const ox = 1 + m * 17, oy = 1 + row * 17;
      for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
        wData.set(im.data.subarray((y * 16 + x) * 4, (y * 16 + x) * 4 + 4), ((oy + y) * wW + ox + x) * 4);
      }
    }
  });
  writePng(join(outDir, 'wang-raw-4x.png'), scaleNearest({ width: wW, height: wH, data: wData }, 4));

  for (const key of ['patch_dunes_64', 'patch_crevasse_64', 'patch_pressure_64', 'lm_ice_wreck', 'lm_buried_ruin', 'lm_supply_sledge']) {
    const metaPath = join(DEFAULT_RAW_DIR, `cs5_${key}`, 'meta.json');
    if (!existsSync(metaPath)) continue;
    const meta = JSON.parse(readFileSync(metaPath, 'utf8'));
    const imgs = meta.files.map((f) => readPng(f.startsWith('/') ? f : join(DEFAULT_RAW_DIR, `cs5_${key}`, f)));
    if (!imgs.length) continue;
    const cols = Math.min(4, imgs.length);
    const rows = Math.ceil(imgs.length / cols);
    const cw = imgs[0].width, ch = imgs[0].height;
    const W = cols * (cw + 2) + 2, H = rows * (ch + 2) + 2;
    const bg = key.startsWith('lm_') ? [0xc0, 0xcc, 0xd8, 255] : [0x20, 0x20, 0x20, 255];
    const data = new Uint8Array(W * H * 4);
    for (let i = 0; i < W * H; i++) data.set(bg, i * 4);
    imgs.forEach((im, idx) => {
      const cx = idx % cols, cy = Math.floor(idx / cols);
      const ox = 2 + cx * (cw + 2), oy = 2 + cy * (ch + 2);
      for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) {
        const si = (y * cw + x) * 4, di = ((oy + y) * W + ox + x) * 4;
        const a = im.data[si + 3] / 255;
        for (let k = 0; k < 3; k++) data[di + k] = Math.round(data[di + k] * (1 - a) + im.data[si + k] * a);
        data[di + 3] = 255;
      }
    });
    const sc = key.startsWith('lm_') ? 3 : 2;
    writePng(join(outDir, `${key}-candidates.png`), scaleNearest({ width: W, height: H, data }, sc));
  }
}

const cmd = process.argv[2];
const args = process.argv.slice(3);
const previewIdx = args.indexOf('--preview');
const previewDir = previewIdx >= 0 ? args[previewIdx + 1] : null;
if (cmd === 'gen') {
  await gen(args);
} else if (cmd === 'inspect') {
  inspect();
} else if (cmd === 'build') {
  buildKit(previewDir);
  mergePixelLabLandmarks(previewDir);
} else {
  console.log('Usage: node tools/artgen/stages/core_s5.mjs gen|inspect|build [--preview <dir>]');
}
