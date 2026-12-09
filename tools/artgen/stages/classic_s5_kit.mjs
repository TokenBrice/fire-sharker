// Classic Stage 5 terrain kit (task g5): cached PixelLab output -> cleaned, palette-locked 16 x 16 tiles.
//   node tools/artgen/stages/classic_s5_kit.mjs
// Writes assets/tiles/classic_s5/{kit.png,kit.json}. Deterministic given the raw cache (agents/graphics-review/phase1/p1c/raw/g5).
//
// Kit contents (index format matching assets/tiles/pilot-p/classic_s2.json):
//   base       drygrass x4 (calm sunlit dry Mediterranean grass), limestone x4, redearth x3, scrub x3, olive_v0
//   macro      olive_macro_r{0..2}c{0..2}: 48x48 periodic 3x3 regular-row Mediterranean olive orchard grid
//   transition 5 complete 16-tile Wang corner sets (NW=1 NE=2 SW=4 SE=8 = upper):
//              grass_olive, grass_limestone, grass_redearth, grass_scrub, sea_limestone
// Exact hard-surface base geometry (concrete hardstands, airstrip asphalt, quay walls, bridges, barracks/bunker roofs,
// sandbag revetments, trenches, wire, radar/antenna fields) is coded in tools/tilegen/stage/configs/classic_s5.mjs
// and tools/artgen/stages/classic_s5_base.mjs.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { readPng, writePng, scaleNearest } from '../../gfx/png.mjs';
import { buildPaletteEntries, cleanImage, hexToRgb, isForbiddenMagenta, snapDownscale } from '../clean.mjs';
import { REPO_ROOT } from '../pixellab.mjs';
import { G5_RAW } from './classic_s5_pixellab.mjs';

const PAL_PATH = 'assets/palettes/classic_s5.json';
const P = JSON.parse(readFileSync(join(REPO_ROOT, PAL_PATH), 'utf8'));
const K = P.shared.black;
const SEA = P.sea;
const OLIVE = P.olive.slice(0, 5);
const DRYGRASS = P.olive.slice(5, 9);
const REDEARTH = P.earth.slice(0, 4);
const LIMESTONE = P.earth.slice(4, 8);

const SUBS = {
  drygrass: buildPaletteEntries(DRYGRASS),
  olive: buildPaletteEntries([K, ...OLIVE, DRYGRASS[0], DRYGRASS[1]]),
  limestone: buildPaletteEntries(LIMESTONE),
  redearth: buildPaletteEntries(REDEARTH),
  scrub: buildPaletteEntries([K, ...OLIVE.slice(0, 4), ...DRYGRASS, LIMESTONE[2]]),
  grass_olive: buildPaletteEntries([K, ...DRYGRASS, ...OLIVE]),
  grass_limestone: buildPaletteEntries([K, ...DRYGRASS, ...LIMESTONE]),
  grass_redearth: buildPaletteEntries([...DRYGRASS, ...REDEARTH]),
  grass_scrub: buildPaletteEntries([K, ...DRYGRASS, ...OLIVE.slice(0, 4), LIMESTONE[2]]),
  sea_limestone: buildPaletteEntries([K, SEA[1], SEA[2], SEA[8], SEA[10], SEA[11], ...LIMESTONE]),
};

const raw = (rel) => readPng(join(G5_RAW, rel));
function crop(img, x, y, w, h) {
  const data = new Uint8Array(w * h * 4);
  for (let r = 0; r < h; r++) {
    data.set(img.data.subarray(((y + r) * img.width + x) * 4, ((y + r) * img.width + x + w) * 4), r * w * 4);
  }
  return { width: w, height: h, data };
}
const cornerMask = (c) => (c.NW === 'upper' ? 1 : 0) | (c.NE === 'upper' ? 2 : 0) | (c.SW === 'upper' ? 4 : 0) | (c.SE === 'upper' ? 8 : 0);
const maskCorners = (m) => ({ NW: m & 1 ? 'upper' : 'lower', NE: m & 2 ? 'upper' : 'lower', SW: m & 4 ? 'upper' : 'lower', SE: m & 8 ? 'upper' : 'lower' });
const hexAt = (img, x, y) => {
  const o = (y * img.width + x) * 4;
  return `#${[img.data[o], img.data[o + 1], img.data[o + 2]].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
};
const put = (img, x, y, hex) => {
  const [r, g, b] = hexToRgb(hex);
  img.data.set([r, g, b, 255], (y * img.width + x) * 4);
};

/** Remove the tiny repeating right-edge tuft inherited from ref_drygrass16 on grass half of Wang transitions. */
function calmGrassTuft(img, isLowerGrass) {
  const w = img.width, h = img.height;
  // In ref_drygrass16, the stray tuft sits at x=12..15, y=6..11; replace lower-grass dark/bright specks there with mid drygrass DRYGRASS[2]
  for (let y = 5; y <= 12; y++) {
    for (let x = 11; x < w; x++) {
      const c = hexAt(img, x, y);
      if (isLowerGrass(c) && (c === DRYGRASS[0] || c === DRYGRASS[1] || c === DRYGRASS[3])) {
        // Only flatten if surrounded mostly by dry grass (don't touch shadow lips next to upper material!)
        let upNear = false;
        for (let dy = -2; dy <= 1; dy++) for (let dx = -2; dx <= 1; dx++) {
          const xx = x + dx, yy = y + dy;
          if (xx >= 0 && xx < w && yy >= 0 && yy < h && !isLowerGrass(hexAt(img, xx, yy))) upNear = true;
        }
        if (!upNear) put(img, x, y, DRYGRASS[2]);
      }
    }
  }
  return img;
}

/** Bake a crisp lower-right hard cast shadow lip from upper material onto lower dry grass. */
function bakeShadowLip(img, isUpper, { len = 2, lip = DRYGRASS[0], shade = DRYGRASS[1], rim = null } = {}) {
  const w = img.width, h = img.height;
  const cl = (v, n) => Math.max(0, Math.min(n - 1, v));
  const src = { ...img, data: img.data.slice() };
  const upSrc = (x, y) => isUpper(hexAt(src, cl(x, w), cl(y, h)));
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const here = hexAt(src, x, y);
    if (isUpper(here)) {
      if (rim && DRYGRASS.includes(hexAt(src, cl(x + 1, w), cl(y + 1, h))) && !upSrc(x + 1, y + 1)) put(img, x, y, rim);
      continue;
    }
    if (!DRYGRASS.includes(here)) continue;
    if (upSrc(x - 1, y - 1) || (upSrc(x, y - 1) && upSrc(x - 1, y))) { put(img, x, y, lip); continue; }
    for (let k = 2; k <= len; k++) if (upSrc(x - k, y - k)) { put(img, x, y, shade); break; }
  }
  return img;
}

const entries = [];
function pushClean({ id, material, variant = 0, kind = 'base', pair = null, mask = null, img, src, sub, seamless = true, blend = 1, orphans = 1, post = null }) {
  const res = cleanImage(img, { targetW: 16, targetH: 16, paletteEntries: SUBS[sub], seamless, seamBlendPx: seamless ? blend : 0, orphanPasses: orphans });
  let out = res.image;
  if (post) out = post(out);
  entries.push({
    id, material, variant, kind,
    transitionPair: pair,
    maskBits: mask,
    corners: mask === null ? null : maskCorners(mask),
    rawSource: src,
    img: out,
    report: res.report,
  });
}

function wangTiles(key) {
  const meta = JSON.parse(readFileSync(join(G5_RAW, key, 'meta.json'), 'utf8'));
  const by = new Map();
  for (const t of meta.tiles) by.set(cornerMask(t.corners), t);
  return by;
}

const grassOlive = wangTiles('g5_ts_grass_olive');
const grassLimestone = wangTiles('g5_ts_grass_limestone');
const grassRedearth = wangTiles('g5_ts_grass_redearth');
const grassScrub = wangTiles('g5_ts_grass_scrub');
const seaLimestone = wangTiles('g5_ts_sea_limestone');
const rel = (t) => t.file.slice(t.file.indexOf('/g5/') + 4);

// ── 1. Organic base tiles (cut from 64x64 patches, never standalone framed 16x16) ───────────────────────────────
// Dry grass: 4 calm variants from drygrass_v2 (raw_4 ultra-calm, raw_1 subtle, raw_6 sunlit drifts, raw_12 tufted)
[
  ['raw_4.png', 20, 20, 0],
  ['raw_1.png', 16, 16, 1],
  ['raw_6.png', 24, 24, 2],
  ['raw_12.png', 12, 12, 3],
].forEach(([f, x, y, v]) => {
  pushClean({
    id: `drygrass_v${v}`, material: 'drygrass', variant: v,
    img: crop(raw(`g5_patch_drygrass_v2_64/${f}`), x, y, 16, 16),
    src: `g5_patch_drygrass_v2_64/${f}@(${x},${y})`,
    sub: 'drygrass', blend: 1, orphans: 0,
  });
});

// Olive grove 48x48 periodic regular-row orchard macro block:
// raw_0.png is a clean 3x3 regular grid of round pale silver-olive canopies with deep dark orchard gaps & shadows!
// Downscale 64x64 -> 48x48 via medoid snapDownscale so the 3x3 regular orchard rows land cleanly on 3x3 16px tiles!
{
  const src0 = raw('g5_patch_olivegrove_64/raw_0.png');
  const snapped = snapDownscale(src0, 48, 48);
  const res = cleanImage(snapped, { targetW: 48, targetH: 48, paletteEntries: SUBS.olive, seamless: true, seamBlendPx: 1, orphanPasses: 1 });
  const block = res.image;
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) {
    const t = crop(block, c * 16, r * 16, 16, 16);
    entries.push({
      id: `olive_macro_r${r}c${c}`,
      material: 'olive',
      variant: r * 3 + c,
      kind: 'macro',
      transitionPair: null,
      maskBits: null,
      corners: null,
      rawSource: `g5_patch_olivegrove_64/raw_0.png snap48 r${r}c${c}`,
      img: t,
      report: { ...res.report, macro: { block: 'olive_orchard', size: 3, row: r, col: c } },
    });
  }
}
// Extra dense olive canopy fill from Wang mask 15 for single-tile copses
pushClean({
  id: 'olive_v0', material: 'olive', variant: 9,
  img: readPng(grassOlive.get(15).file), src: rel(grassOlive.get(15)),
  sub: 'olive', blend: 1, orphans: 1,
});

// Pale Mediterranean limestone terraces: 4 calm sunlit variants (no repeating diagonal crack dots)
[
  ['raw_3.png', 20, 20, 0],
  ['raw_10.png', 20, 20, 1],
  ['raw_3.png', 8, 24, 2],
  ['raw_10.png', 28, 28, 3],
].forEach(([f, x, y, v]) => {
  pushClean({
    id: `limestone_v${v}`, material: 'limestone', variant: v,
    img: crop(raw(`g5_patch_limestone_64/${f}`), x, y, 16, 16),
    src: `g5_patch_limestone_64/${f}@(${x},${y})`,
    sub: 'limestone', blend: 1, orphans: 1,
  });
});

// Churned terracotta red-earth tracks: 3 variants
[
  ['raw_5.png', 24, 24, 0],
  ['raw_6.png', 16, 16, 1],
  ['raw_1.png', 24, 20, 2],
].forEach(([f, x, y, v]) => {
  pushClean({
    id: `redearth_v${v}`, material: 'redearth', variant: v,
    img: crop(raw(`g5_patch_redearth_64/${f}`), x, y, 16, 16),
    src: `g5_patch_redearth_64/${f}@(${x},${y})`,
    sub: 'redearth', blend: 1, orphans: 1,
  });
});

// Dry Mediterranean maquis scrub: 3 variants (2 from patch_scrub + Wang mask 15)
[
  ['raw_13.png', 24, 24, 0],
  ['raw_13.png', 4, 4, 1],
].forEach(([f, x, y, v]) => {
  pushClean({
    id: `scrub_v${v}`, material: 'scrub', variant: v,
    img: crop(raw(`g5_patch_scrub_64/${f}`), x, y, 16, 16),
    src: `g5_patch_scrub_64/${f}@(${x},${y})`,
    sub: 'scrub', blend: 1, orphans: 1,
  });
});
pushClean({
  id: 'scrub_v2', material: 'scrub', variant: 2,
  img: readPng(grassScrub.get(15).file), src: rel(grassScrub.get(15)),
  sub: 'scrub', blend: 1, orphans: 1,
});

// ── 2. Five complete 16-tile Wang corner sets ───────────────────────────────────────────────────────────────────
const isLowerGrass = (h) => DRYGRASS.includes(h);
const isOlive = (h) => OLIVE.includes(h) || h === K;
const isLimestone = (h) => LIMESTONE.includes(h);

for (let m = 0; m < 16; m++) {
  const t = grassOlive.get(m);
  pushClean({
    id: `wang_grass_olive_m${String(m).padStart(2, '0')}`,
    material: 'grass_olive', variant: m, kind: 'transition', pair: 'grass_olive', mask: m,
    img: readPng(t.file), src: rel(t), sub: 'grass_olive', seamless: false, orphans: 1,
    post: (im) => bakeShadowLip(calmGrassTuft(im, isLowerGrass), isOlive, { len: 3, rim: OLIVE[0] }),
  });
}
for (let m = 0; m < 16; m++) {
  const t = grassLimestone.get(m);
  pushClean({
    id: `wang_grass_limestone_m${String(m).padStart(2, '0')}`,
    material: 'grass_limestone', variant: m, kind: 'transition', pair: 'grass_limestone', mask: m,
    img: readPng(t.file), src: rel(t), sub: 'grass_limestone', seamless: false, orphans: 1,
    post: (im) => bakeShadowLip(calmGrassTuft(im, isLowerGrass), isLimestone, { len: 2, rim: LIMESTONE[0] }),
  });
}
for (let m = 0; m < 16; m++) {
  const t = grassRedearth.get(m);
  pushClean({
    id: `wang_grass_redearth_m${String(m).padStart(2, '0')}`,
    material: 'grass_redearth', variant: m, kind: 'transition', pair: 'grass_redearth', mask: m,
    img: readPng(t.file), src: rel(t), sub: 'grass_redearth', seamless: false, orphans: 1,
    post: (im) => calmGrassTuft(im, isLowerGrass),
  });
}
for (let m = 0; m < 16; m++) {
  const t = grassScrub.get(m);
  pushClean({
    id: `wang_grass_scrub_m${String(m).padStart(2, '0')}`,
    material: 'grass_scrub', variant: m, kind: 'transition', pair: 'grass_scrub', mask: m,
    img: readPng(t.file), src: rel(t), sub: 'grass_scrub', seamless: false, orphans: 0,
    post: (im) => calmGrassTuft(im, isLowerGrass),
  });
}
for (let m = 0; m < 16; m++) {
  const t = seaLimestone.get(m);
  pushClean({
    id: `wang_sea_limestone_m${String(m).padStart(2, '0')}`,
    material: 'sea_limestone', variant: m, kind: 'transition', pair: 'sea_limestone', mask: m,
    img: readPng(t.file), src: rel(t), sub: 'sea_limestone', seamless: false, orphans: 0,
  });
}

// ── 3. Pack kit PNG & JSON ──────────────────────────────────────────────────────────────────────────────────────
const COLS = 16;
const ROWS = Math.ceil(entries.length / COLS);
const sheet = { width: COLS * 16, height: ROWS * 16, data: new Uint8Array(COLS * 16 * ROWS * 16 * 4) };
const allowedHex = new Set([K, ...P.sea, ...P.olive, ...P.earth, ...P.base].map((h) => h.toLowerCase()));

const indexTiles = entries.map((e, idx) => {
  const ox = (idx % COLS) * 16;
  const oy = Math.floor(idx / COLS) * 16;
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
    const so = (y * 16 + x) * 4;
    const [r, g, b] = [e.img.data[so], e.img.data[so + 1], e.img.data[so + 2]];
    const hex = `#${[r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
    if (!allowedHex.has(hex)) throw new Error(`${e.id}: off-palette colour ${hex}`);
    if (isForbiddenMagenta(r, g, b)) throw new Error(`${e.id}: forbidden magenta ${hex}`);
    sheet.data.set([r, g, b, 255], ((oy + y) * sheet.width + ox + x) * 4);
  }
  return {
    index: idx,
    id: e.id,
    x: ox,
    y: oy,
    w: 16,
    h: 16,
    material: e.material,
    variant: e.variant,
    kind: e.kind,
    transitionPair: e.transitionPair,
    maskBits: e.maskBits,
    corners: e.corners,
    rawSource: e.rawSource,
    ...(e.report?.macro ? { macro: e.report.macro } : {}),
  };
});

const OUT_DIR = join(REPO_ROOT, 'assets/tiles/classic_s5');
mkdirSync(OUT_DIR, { recursive: true });
writePng(join(OUT_DIR, 'kit.png'), sheet);
const kitJson = {
  version: 1,
  stage: 'classic_s5',
  palette: PAL_PATH,
  image: 'kit.png',
  tileSize: 16,
  pixelScale: 1,
  tileCount: indexTiles.length,
  tiles: indexTiles,
};
writeFileSync(join(OUT_DIR, 'kit.json'), `${JSON.stringify(kitJson, null, 2)}\n`);

const SCRATCH = '/home/ahirice/.local/share/hobotnica/userdata/providers/antigravity/ac0a3dfd6dddb20962cecff6ee5fe65e19d3923be20e52c5ab52ff877f7e4c32/antigravity-acp/brain/310e220b-f0b7-4fa1-89f0-4a4bea652753/scratch/g5_sheets';
mkdirSync(SCRATCH, { recursive: true });
writePng(join(SCRATCH, 'kit_clean_3x.png'), scaleNearest(sheet, 3));
console.log(`Built assets/tiles/classic_s5/kit.{png,json}: ${indexTiles.length} tiles (${sheet.width}x${sheet.height})`);
