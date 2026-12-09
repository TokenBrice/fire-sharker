// Classic Stage 5 terrain kit (wave 8 task q6): PixelLab output -> cleaned, palette-locked 16 x 16 tiles.
//   node tools/artgen/stages/classic_s5_kit.mjs
// Writes assets/tiles/classic_s5/{kit.png,kit.json}. Deterministic given the Q6 raw cache (agents/graphics-review/phase1/p1c/raw/q6).
//
// Kit contents (index format matching assets/tiles/pilot-p/classic_s2.json):
//   base       drygrass x4 (sun-bleached straw with sparse tufts & red-earth scuffs), limestone x4, redearth x3, scrub x3, olive_v0
//   macro      3 irregular 48x48 (3x3) organic Mediterranean olive grove macro blocks:
//              - olive_macro_r{0..2}c{0..2} (irregular varied crowns + deep dark gaps, from q6_patch_olive_irreg_64/raw_5)
//              - olive_gap_r{0..2}c{0..2}   (irregular crowns + dark missing-tree clearings, from q6_patch_olive_irreg_64/raw_0)
//              - olive_earth_r{0..2}c{0..2} (irregular crowns + sunlit soil gaps & SE shadows, from q6_patch_olive_irreg_64/raw_6)
//   transition 5 complete 16-tile Wang corner sets (NW=1 NE=2 SW=4 SE=8 = upper):
//              grass_olive, grass_limestone, grass_redearth, grass_scrub, sea_limestone
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { readPng, writePng, scaleNearest } from '../../gfx/png.mjs';
import { buildPaletteEntries, cleanImage, hexToRgb, isForbiddenMagenta, snapDownscale } from '../clean.mjs';
import { REPO_ROOT } from '../pixellab.mjs';
import { G5_RAW, Q6_RAW } from './classic_s5_pixellab.mjs';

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
  drygrass_scuff: buildPaletteEntries([...DRYGRASS, REDEARTH[1], REDEARTH[2], REDEARTH[3]]),
  olive: buildPaletteEntries([K, ...OLIVE, DRYGRASS[0], DRYGRASS[1]]),
  olive_earth: buildPaletteEntries([K, ...OLIVE, DRYGRASS[0], DRYGRASS[1], REDEARTH[1]]),
  limestone: buildPaletteEntries(LIMESTONE),
  redearth: buildPaletteEntries(REDEARTH),
  scrub: buildPaletteEntries([K, ...OLIVE.slice(0, 4), ...DRYGRASS, LIMESTONE[2]]),
  grass_olive: buildPaletteEntries([K, ...DRYGRASS, ...OLIVE]),
  grass_limestone: buildPaletteEntries([K, ...DRYGRASS, ...LIMESTONE]),
  grass_redearth: buildPaletteEntries([...DRYGRASS, ...REDEARTH]),
  grass_scrub: buildPaletteEntries([K, ...DRYGRASS, ...OLIVE.slice(0, 4), LIMESTONE[2]]),
  sea_limestone: buildPaletteEntries([K, SEA[1], SEA[2], SEA[8], SEA[10], SEA[11], ...LIMESTONE]),
};

const OUT_DIR = join(REPO_ROOT, 'assets/tiles/classic_s5');
const committedKit = existsSync(join(OUT_DIR, 'kit.json')) ? JSON.parse(readFileSync(join(OUT_DIR, 'kit.json'), 'utf8')) : null;
const committedKitImg = committedKit ? readPng(join(OUT_DIR, committedKit.image)) : null;

const rawQ6 = (rel) => readPng(join(Q6_RAW, rel));
function crop(img, x, y, w, h) {
  const data = new Uint8Array(w * h * 4);
  for (let r = 0; r < h; r++) {
    data.set(img.data.subarray(((y + r) * img.width + x) * 4, ((y + r) * img.width + x + w) * 4), r * w * 4);
  }
  return { width: w, height: h, data };
}
function committedTile(id) {
  const t = committedKit?.tiles.find((x) => x.id === id);
  if (!t) throw new Error(`Missing committed kit tile ${id}`);
  return crop(committedKitImg, t.x, t.y, t.w, t.h);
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

/** Bake a crisp lower-right hard cast shadow lip from upper material onto lower sun-bleached straw grass. */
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

function wangTiles(rawDir, key) {
  const meta = JSON.parse(readFileSync(join(rawDir, key, 'meta.json'), 'utf8'));
  const by = new Map();
  for (const t of meta.tiles) by.set(cornerMask(t.corners), t);
  return by;
}

/** Normalize bright straw fill (#dfd09a) to unified warm straw midtone (#ccba7e) on grass tiles & Wang grass halves so all transitions match seamlessly. */
function normalizeStrawBase(img) {
  const w = img.width, h = img.height;
  const hi = DRYGRASS[3].toLowerCase(), mid = DRYGRASS[2].toLowerCase(), sh = DRYGRASS[1].toLowerCase();
  let hiN = 0, midN = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const c = hexAt(img, x, y);
    if (c === hi) hiN++;
    else if (c === mid) midN++;
  }
  // If bright straw (#dfd09a) is the dominant grass fill, step grass tones down one notch (#dfd09a -> #ccba7e, #ccba7e -> #a9965c)
  if (hiN > midN * 1.4 && hiN > 24) {
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const c = hexAt(img, x, y);
      if (c === hi) put(img, x, y, mid);
      else if (c === mid) put(img, x, y, sh);
    }
  }
  return img;
}

const grassOlive = wangTiles(Q6_RAW, 'q6_ts_grass_olive_v2');
const grassLimestone = wangTiles(Q6_RAW, 'q6_ts_grass_limestone');
const grassRedearth = wangTiles(Q6_RAW, 'q6_ts_grass_redearth');
const grassScrub = wangTiles(Q6_RAW, 'q6_ts_grass_scrub');
const hasG5SeaLs = existsSync(join(G5_RAW, 'g5_ts_sea_limestone/meta.json'));
const seaLimestoneG5 = hasG5SeaLs ? wangTiles(G5_RAW, 'g5_ts_sea_limestone') : null;
const relQ6 = (t) => t.file.slice(t.file.indexOf('/q6/') + 4);

// ── 1. Sun-bleached straw grass base tiles (4 calm variants: wispy straw, sparse tufts, red-earth scuffs!) ───────
[
  ['raw_10.png', 24, 24, 0, 'drygrass'],       // calm sun-bleached straw with tiny wispy blades
  ['raw_5.png', 16, 16, 1, 'drygrass'],        // warm straw with sparse delicate grass tufts
  ['raw_13.png', 16, 16, 2, 'drygrass_scuff'], // sun-bleached straw with subtle tuft + terracotta red-earth scuff
  ['raw_12.png', 20, 20, 3, 'drygrass_scuff'], // warm straw with sparse terracotta scuff flecks
].forEach(([f, x, y, v, sub]) => {
  pushClean({
    id: `drygrass_v${v}`, material: 'drygrass', variant: v,
    img: crop(rawQ6(`q6_patch_straw_64/${f}`), x, y, 16, 16),
    src: `q6_patch_straw_64/${f}@(${x},${y})`,
    sub, blend: 1, orphans: 0,
    post: normalizeStrawBase,
  });
});

// ── 2. Irregular organic Mediterranean olive groves: THREE varied 48x48 (3x3) macro blocks (NO lollipop grid!) ──
const OLIVE_BLOCKS = [
  { prefix: 'olive_macro', blockName: 'olive_orchard', file: 'q6_patch_olive_irreg_64/raw_5.png', sub: 'olive', varBase: 0 },
  { prefix: 'olive_gap', blockName: 'olive_gap', file: 'q6_patch_olive_irreg_64/raw_0.png', sub: 'olive', varBase: 10 },
  { prefix: 'olive_earth', blockName: 'olive_earth', file: 'q6_patch_olive_irreg_64/raw_6.png', sub: 'olive_earth', varBase: 20 },
];
for (const ob of OLIVE_BLOCKS) {
  // Crop inner 60x60 to strip the 2 px PixelLab frame around 64x64 patches before downscaling to 48x48!
  const src0 = crop(rawQ6(ob.file), 2, 2, 60, 60);
  const snapped = snapDownscale(src0, 48, 48);
  const res = cleanImage(snapped, { targetW: 48, targetH: 48, paletteEntries: SUBS[ob.sub], seamless: true, seamBlendPx: 1, orphanPasses: 1 });
  const block = res.image;
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) {
    const t = crop(block, c * 16, r * 16, 16, 16);
    entries.push({
      id: `${ob.prefix}_r${r}c${c}`,
      material: 'olive',
      variant: ob.varBase + r * 3 + c,
      kind: 'macro',
      transitionPair: null,
      maskBits: null,
      corners: null,
      rawSource: `${ob.file} snap48 r${r}c${c}`,
      img: t,
      report: { ...res.report, macro: { block: ob.blockName, size: 3, row: r, col: c } },
    });
  }
}
// Extra dense irregular olive canopy fill from Wang mask 15 for single-tile copses
pushClean({
  id: 'olive_v0', material: 'olive', variant: 9,
  img: readPng(grassOlive.get(15).file), src: relQ6(grassOlive.get(15)),
  sub: 'olive', blend: 1, orphans: 1,
});

// ── 3. Pale Mediterranean limestone terraces (4 calm sunlit variants, remapped to updated warm limestone ramp) ──
for (let v = 0; v < 4; v++) {
  pushClean({
    id: `limestone_v${v}`, material: 'limestone', variant: v,
    img: committedTile(`limestone_v${v}`),
    src: `committed:limestone_v${v}`,
    sub: 'limestone', blend: 1, orphans: 1,
  });
}

/** Calm overly-harsh vertical dark bark-like streaks in red-earth tiles so tracks read as smooth dusty terracotta soil. */
function calmRedEarthStreaks(img) {
  const e0 = REDEARTH[0].toLowerCase(), e1 = REDEARTH[1].toLowerCase(), e2 = REDEARTH[2].toLowerCase();
  for (let y = 0; y < img.height; y++) for (let x = 0; x < img.width; x++) {
    const c = hexAt(img, x, y);
    if (c === e0) put(img, x, y, ((x + y) % 3 === 0) ? e1 : e2);
    else if (c === e1 && (x % 2 === 0)) put(img, x, y, e2);
  }
  return img;
}

// ── 4. Sun-baked terracotta red-earth tracks (3 clean variants from q6_patch_redearth_64, no bark stripes!) ──
[
  ['raw_11.png', 4, 24, 0],
  ['raw_14.png', 24, 24, 1],
  ['raw_15.png', 16, 16, 2],
].forEach(([f, x, y, v]) => {
  pushClean({
    id: `redearth_v${v}`, material: 'redearth', variant: v,
    img: crop(rawQ6(`q6_patch_redearth_64/${f}`), x, y, 16, 16),
    src: `q6_patch_redearth_64/${f}@(${x},${y})`,
    sub: 'redearth', blend: 1, orphans: 1,
    post: calmRedEarthStreaks,
  });
});

// ── 5. Dry Mediterranean maquis scrub over sun-bleached straw (3 variants from q6_ts_grass_scrub + straw patch) ──
[
  [15, 0],
  [14, 1],
  [11, 2],
].forEach(([m, v]) => {
  const t = grassScrub.get(m);
  pushClean({
    id: `scrub_v${v}`, material: 'scrub', variant: v,
    img: readPng(t.file), src: relQ6(t),
    sub: 'scrub', blend: 1, orphans: 1,
    post: normalizeStrawBase,
  });
});

// ── 6. Five complete 16-tile Wang corner sets ───────────────────────────────────────────────────────────────────
const isOlive = (h) => OLIVE.includes(h) || h === K;
const isLimestone = (h) => LIMESTONE.includes(h);

for (let m = 0; m < 16; m++) {
  const t = grassOlive.get(m);
  pushClean({
    id: `wang_grass_olive_m${String(m).padStart(2, '0')}`,
    material: 'grass_olive', variant: m, kind: 'transition', pair: 'grass_olive', mask: m,
    img: readPng(t.file), src: relQ6(t), sub: 'grass_olive', seamless: false, orphans: 1,
    post: (im) => bakeShadowLip(normalizeStrawBase(im), isOlive, { len: 3, rim: OLIVE[0] }),
  });
}
for (let m = 0; m < 16; m++) {
  const t = grassLimestone.get(m);
  pushClean({
    id: `wang_grass_limestone_m${String(m).padStart(2, '0')}`,
    material: 'grass_limestone', variant: m, kind: 'transition', pair: 'grass_limestone', mask: m,
    img: readPng(t.file), src: relQ6(t), sub: 'grass_limestone', seamless: false, orphans: 1,
    post: (im) => bakeShadowLip(normalizeStrawBase(im), isLimestone, { len: 2, rim: LIMESTONE[0] }),
  });
}
for (let m = 0; m < 16; m++) {
  const t = grassRedearth.get(m);
  pushClean({
    id: `wang_grass_redearth_m${String(m).padStart(2, '0')}`,
    material: 'grass_redearth', variant: m, kind: 'transition', pair: 'grass_redearth', mask: m,
    img: readPng(t.file), src: relQ6(t), sub: 'grass_redearth', seamless: false, orphans: 1,
    post: (im) => calmRedEarthStreaks(normalizeStrawBase(im)),
  });
}
for (let m = 0; m < 16; m++) {
  const t = grassScrub.get(m);
  pushClean({
    id: `wang_grass_scrub_m${String(m).padStart(2, '0')}`,
    material: 'grass_scrub', variant: m, kind: 'transition', pair: 'grass_scrub', mask: m,
    img: readPng(t.file), src: relQ6(t), sub: 'grass_scrub', seamless: false, orphans: 0,
    post: normalizeStrawBase,
  });
}
for (let m = 0; m < 16; m++) {
  const id = `wang_sea_limestone_m${String(m).padStart(2, '0')}`;
  const img = seaLimestoneG5 ? readPng(seaLimestoneG5.get(m).file) : committedTile(id);
  const src = seaLimestoneG5 ? seaLimestoneG5.get(m).file.slice(seaLimestoneG5.get(m).file.indexOf('/g5/') + 4) : `committed:${id}`;
  pushClean({
    id, material: 'sea_limestone', variant: m, kind: 'transition', pair: 'sea_limestone', mask: m,
    img, src, sub: 'sea_limestone', seamless: false, orphans: 0,
  });
}

// ── 7. Pack kit PNG & JSON ──────────────────────────────────────────────────────────────────────────────────────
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

const SCRATCH = '/home/ahirice/.local/share/hobotnica/userdata/providers/antigravity/ac0a3dfd6dddb20962cecff6ee5fe65e19d3923be20e52c5ab52ff877f7e4c32/antigravity-acp/brain/59882ef3-d034-4a85-826a-dfc662c1d999/scratch/q6_sheets';
mkdirSync(SCRATCH, { recursive: true });
writePng(join(SCRATCH, 'kit_clean_3x.png'), scaleNearest(sheet, 3));
console.log(`Built assets/tiles/classic_s5/kit.{png,json}: ${indexTiles.length} tiles (${sheet.width}x${sheet.height})`);
