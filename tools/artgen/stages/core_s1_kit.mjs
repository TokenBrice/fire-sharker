// Core Sector 1 ("Emerald Foothills", task t1) organic terrain kit builder:
// Cached PixelLab outputs (agents/graphics-review/phase1/p1c/raw/core_s1) -> cleaned, palette-locked 16x16 tiles
// + 3x3 seamless quilted pine & highland-rock macro blocks -> assets/tiles/core_s1/{kit.png,kit.json}.
// Run: `node tools/artgen/stages/core_s1_kit.mjs [--preview <dir>]`
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { readPng, scaleNearest, writePng } from '../../gfx/png.mjs';
import { buildPaletteEntries, cleanImage, hexToRgb, isForbiddenMagenta } from '../clean.mjs';
import { REPO_ROOT } from '../pixellab.mjs';
import { CS1_RAW } from './core_s1_pixellab.mjs';
import { isMain } from '../../gfx/cli.mjs';

const PAL_PATH = 'assets/palettes/core_s1.json';

if (isMain(import.meta.url, { values: ['--preview'] })) { // body not indented, to keep blame on this one-off script
const P = JSON.parse(readFileSync(join(REPO_ROOT, PAL_PATH), 'utf8'));
const K = P.shared.black;
const PINE = P.foliage.slice(0, 6);    // [0..5] deep cool blue-green spruce/pine
const MEADOW = P.foliage.slice(6, 11); // [6..10] sunlit emerald meadow (F[6]=shadow, F[7..10]=sunlit)
const MEADOW_LIT = [MEADOW[1], MEADOW[2], MEADOW[3]]; // F[7], F[8], F[9] for clean calm open meadow!
const DIRT = P.earth.slice(0, 6);      // [0..5] golden dirt & bank gravel
const ROCK = P.earth.slice(6, 13);     // [6..12] highland granite & limestone

const SUBS = {
  meadow: buildPaletteEntries(MEADOW_LIT),
  bank: buildPaletteEntries([DIRT[1], DIRT[2], DIRT[3], DIRT[4], DIRT[5]]),
  dirt: buildPaletteEntries(DIRT),
  pine: buildPaletteEntries([K, ...PINE]),
  rock: buildPaletteEntries([K, ...ROCK]),
  meadow_pine: buildPaletteEntries([K, ...PINE, ...MEADOW_LIT]),
  meadow_rock: buildPaletteEntries([K, ...MEADOW_LIT, ...ROCK]),
  bank_meadow: buildPaletteEntries([DIRT[0], DIRT[1], DIRT[2], DIRT[3], DIRT[4], DIRT[5], ...MEADOW_LIT]),
  meadow_dirt: buildPaletteEntries([...MEADOW_LIT, ...DIRT]),
};

const raw = (rel) => readPng(join(CS1_RAW, rel));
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

/** Hard 45-deg lower-right cast shadow lip inside a Wang transition tile. */
function bakeShadowLip(img, isUpper, isLower, { len = 3, lip, shade, rim = null }) {
  const w = img.width;
  const h = img.height;
  const cl = (v, n) => Math.max(0, Math.min(n - 1, v));
  const src = { ...img, data: img.data.slice() };
  const upSrc = (x, y) => isUpper(hexAt(src, cl(x, w), cl(y, h)));
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const here = hexAt(src, x, y);
      if (isUpper(here)) {
        if (rim && isLower(hexAt(src, cl(x + 1, w), cl(y + 1, h))) && !upSrc(x + 1, y + 1)) {
          put(img, x, y, rim);
        }
        continue;
      }
      if (!isLower(here)) continue;
      if (upSrc(x - 1, y - 1) || (upSrc(x, y - 1) && upSrc(x - 1, y))) {
        put(img, x, y, lip);
        continue;
      }
      for (let k = 2; k <= len; k++) {
        if (upSrc(x - k, y - k)) {
          put(img, x, y, shade);
          break;
        }
      }
    }
  }
  return img;
}

/** Rank-based tone normalisation so PixelLab canopy/rock crops share one crisp value distribution. */
function rankRemap(img, select, ramp, shares) {
  const lum = (o) => 0.3 * img.data[o] + 0.59 * img.data[o + 1] + 0.11 * img.data[o + 2];
  const px = [];
  for (let p = 0; p < img.width * img.height; p++) {
    if (select(hexAt(img, p % img.width, Math.floor(p / img.width)))) px.push(p);
  }
  if (px.length < 12) return img;
  px.sort((a, b) => lum(a * 4) - lum(b * 4) || a - b);
  let k = 0;
  let acc = shares[0];
  px.forEach((p, i) => {
    while (k < shares.length - 1 && i >= acc * px.length) {
      k++;
      acc += shares[k];
    }
    put(img, p % img.width, Math.floor(p / img.width), ramp[k]);
  });
  return img;
}

// Dark spruce-heavy pine distribution (deep cool blue-green shadow anchors for V p05 <= 0.14 + crisp sunlit needle apexes!)
const PINE_RAMP = [PINE[0], PINE[1], PINE[2], PINE[3], PINE[4], PINE[5]];
const PINE_SHARES = [0.25, 0.25, 0.21, 0.15, 0.09, 0.05];
const pineTone = (im) => rankRemap(im, (h) => PINE.includes(h) || h === K, PINE_RAMP, PINE_SHARES);

// Highland granite rock distribution (bold flat mid-stone ledges + crisp bright NW bevels + dark crevices)
const ROCK_RAMP = [ROCK[0], ROCK[1], ROCK[2], ROCK[3], ROCK[4], ROCK[5], ROCK[6]];
const ROCK_SHARES = [0.06, 0.12, 0.20, 0.28, 0.20, 0.10, 0.04];
const rockTone = (im) => rankRemap(im, (h) => ROCK.includes(h) || h === K, ROCK_RAMP, ROCK_SHARES);

/** Luminance min-cut quilt of a 60x60 interior patch into an exact 48x48 seamless 3x3 macro block. */
function quilt48(img, ox = 2, oy = 2, n = 60) {
  const OV = n - 48;
  const at = (x, y) => (oy + y) * img.width + ox + x;
  const lumI = (i) => 0.3 * img.data[i * 4] + 0.59 * img.data[i * 4 + 1] + 0.11 * img.data[i * 4 + 2];
  const cut = (get, len) => {
    const cost = (x, y) => Math.abs(lumI(get(x, y, 0)) - lumI(get(x, y, 1)));
    const E = Array.from({ length: len }, () => new Float64Array(OV));
    const B = Array.from({ length: len }, () => new Int8Array(OV));
    for (let x = 0; x < OV; x++) E[0][x] = cost(x, 0);
    for (let y = 1; y < len; y++) {
      for (let x = 0; x < OV; x++) {
        let best = Infinity;
        let bd = 0;
        for (const d of [-1, 0, 1]) {
          const xx = x + d;
          if (xx >= 0 && xx < OV && E[y - 1][xx] < best) { best = E[y - 1][xx]; bd = d; }
        }
        E[y][x] = best + cost(x, y);
        B[y][x] = bd;
      }
    }
    const path = new Int16Array(len);
    let x = 0;
    for (let k = 1; k < OV; k++) if (E[len - 1][k] < E[len - 1][x]) x = k;
    for (let y = len - 1; y >= 0; y--) { path[y] = x; x += B[y][x]; }
    return path;
  };
  const colCut = cut((x, y, k) => at(k ? x + 48 : x, y), n);
  const mid = new Int32Array(48 * n);
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < 48; x++) mid[y * 48 + x] = x < colCut[y] ? at(x + 48, y) : at(x, y);
  }
  const rowCut = cut((x, y, k) => mid[(k ? x + 48 : x) * 48 + y], 48);
  const out = { width: 48, height: 48, data: new Uint8Array(48 * 48 * 4) };
  for (let x = 0; x < 48; x++) {
    for (let y = 0; y < 48; y++) {
      const i = y < rowCut[x] ? mid[(y + 48) * 48 + x] : mid[y * 48 + x];
      out.data.set(img.data.subarray(i * 4, i * 4 + 4), (y * 48 + x) * 4);
    }
  }
  return out;
}

function wangTiles(key) {
  const meta = JSON.parse(readFileSync(join(CS1_RAW, key, 'meta.json'), 'utf8'));
  const by = new Map();
  for (const t of meta.tiles) by.set(cornerMask(t.corners), t);
  return by;
}

/** Pick best raw candidate from a 64x64 patch directory (defaults to raw_0.png, configurable via CLI/env). */
function pickPatchRaw(dirKey, idx = 0) {
  const meta = JSON.parse(readFileSync(join(CS1_RAW, dirKey, 'meta.json'), 'utf8'));
  const file = meta.files?.[idx] ?? join(CS1_RAW, dirKey, `raw_${idx}.png`);
  return { file, img: readPng(file) };
}

const entries = [];
function pushClean({ id, material, variant = 0, kind = 'base', pair = null, mask = null, img, src, sub, seamless = true, blend = 1, orphans = 1, post = null }) {
  const res = cleanImage(img, { targetW: 16, targetH: 16, paletteEntries: SUBS[sub], seamless, seamBlendPx: seamless ? blend : 0, orphanPasses: orphans });
  let out = res.image;
  if (post) out = post(out);
  entries.push({ id, material, variant, kind, transitionPair: pair, maskBits: mask, corners: mask === null ? null : maskCorners(mask), rawSource: src, img: out, report: res.report });
}

const meadowPine = wangTiles('cs1_ts_meadow_pine');
const meadowRock = wangTiles('cs1_ts_meadow_rock');
const bankMeadow = wangTiles('cs1_ts_bank_meadow');
const meadowDirt = wangTiles('cs1_ts_meadow_dirt');
const rel = (t) => t.file.slice(t.file.indexOf('/core_s1/') + 9);

// ── 1. Base tiles (meadow x3, bank x2, dirt x2, pine base + 3x3 macro, rock base + 3x3 macro) ───────────────────
[
  [meadowPine.get(0), 0],
  [meadowRock.get(0), 1],
  [meadowDirt.get(0), 2],
].forEach(([t, v]) => {
  pushClean({ id: `meadow_v${v}`, material: 'meadow', variant: v, img: readPng(t.file), src: rel(t), sub: 'meadow', blend: 0, orphans: 0 });
});

pushClean({ id: 'bank_v0', material: 'bank', variant: 0, img: readPng(bankMeadow.get(0).file), src: rel(bankMeadow.get(0)), sub: 'bank', blend: 0, orphans: 0 });
pushClean({ id: 'dirt_v0', material: 'dirt', variant: 0, img: readPng(meadowDirt.get(15).file), src: rel(meadowDirt.get(15)), sub: 'dirt', blend: 0, orphans: 0 });
pushClean({ id: 'pine_v0', material: 'pine', variant: 0, img: readPng(meadowPine.get(15).file), src: rel(meadowPine.get(15)), sub: 'pine', blend: 1, orphans: 1, post: pineTone });
pushClean({ id: 'rock_v0', material: 'rock', variant: 0, img: readPng(meadowRock.get(15).file), src: rel(meadowRock.get(15)), sub: 'rock', blend: 1, orphans: 1, post: rockTone });

// 3x3 seamless quilted pine macro block (from cs1_patch_pine_64)
{
  const pineIdx = Number(process.env.PINE_CAND ?? 11);
  const { file, img } = pickPatchRaw('cs1_patch_pine_64', pineIdx);
  const q = quilt48(img, 2, 2);
  const res = cleanImage(q, { targetW: 48, targetH: 48, paletteEntries: SUBS.pine, seamless: true, seamBlendPx: 1, orphanPasses: 1 });
  const block = pineTone(res.image);
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 3; c++) {
      entries.push({
        id: `pine_macro_r${r}c${c}`,
        material: 'pine',
        variant: 1 + r * 3 + c,
        kind: 'macro',
        transitionPair: null,
        maskBits: null,
        corners: null,
        rawSource: `${file.slice(file.indexOf('/core_s1/') + 9)} quilt48 r${r}c${c}`,
        img: crop(block, c * 16, r * 16, 16, 16),
        report: res.report,
      });
    }
  }
}

// 3x3 seamless quilted foothill granite rock macro block (from cs1_patch_rock_64)
{
  const rockIdx = Number(process.env.ROCK_CAND ?? 5);
  const { file, img } = pickPatchRaw('cs1_patch_rock_64', rockIdx);
  const q = quilt48(img, 2, 2);
  const res = cleanImage(q, { targetW: 48, targetH: 48, paletteEntries: SUBS.rock, seamless: true, seamBlendPx: 1, orphanPasses: 1 });
  const block = rockTone(res.image);
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 3; c++) {
      entries.push({
        id: `rock_macro_r${r}c${c}`,
        material: 'rock',
        variant: 1 + r * 3 + c,
        kind: 'macro',
        transitionPair: null,
        maskBits: null,
        corners: null,
        rawSource: `${file.slice(file.indexOf('/core_s1/') + 9)} quilt48 r${r}c${c}`,
        img: crop(block, c * 16, r * 16, 16, 16),
        report: res.report,
      });
    }
  }
}

// ── 2. Wang 16-tile corner transition sets (cleaned, palette-locked & hard 45-deg shadow lips baked!) ────────────
const isPineHex = (h) => PINE.includes(h) || h === K;
const isRockHex = (h) => ROCK.includes(h) || h === K;
const isMeadowHex = (h) => MEADOW.includes(h);
const isDirtHex = (h) => DIRT.includes(h);

for (let m = 0; m < 16; m++) {
  const t = meadowPine.get(m);
  pushClean({
    id: `wang_meadow_pine_m${String(m).padStart(2, '0')}`,
    material: 'meadow_pine',
    variant: m,
    kind: 'transition',
    pair: 'meadow_pine',
    mask: m,
    img: readPng(t.file),
    src: rel(t),
    sub: 'meadow_pine',
    seamless: false,
    orphans: 1,
    post: (im) => bakeShadowLip(pineTone(im), isPineHex, isMeadowHex, { len: 3, lip: MEADOW[0], shade: MEADOW[1], rim: PINE[0] }),
  });
}

for (let m = 0; m < 16; m++) {
  const t = meadowRock.get(m);
  pushClean({
    id: `wang_meadow_rock_m${String(m).padStart(2, '0')}`,
    material: 'meadow_rock',
    variant: m,
    kind: 'transition',
    pair: 'meadow_rock',
    mask: m,
    img: readPng(t.file),
    src: rel(t),
    sub: 'meadow_rock',
    seamless: false,
    orphans: 1,
    post: (im) => bakeShadowLip(rockTone(im), isRockHex, isMeadowHex, { len: 4, lip: PINE[1], shade: MEADOW[0], rim: K }),
  });
}

for (let m = 0; m < 16; m++) {
  const t = bankMeadow.get(m);
  pushClean({
    id: `wang_bank_meadow_m${String(m).padStart(2, '0')}`,
    material: 'bank_meadow',
    variant: m,
    kind: 'transition',
    pair: 'bank_meadow',
    mask: m,
    img: readPng(t.file),
    src: rel(t),
    sub: 'bank_meadow',
    seamless: false,
    orphans: 0,
    post: (im) => bakeShadowLip(im, isMeadowHex, isDirtHex, { len: 2, lip: DIRT[0], shade: DIRT[1], rim: MEADOW[0] }),
  });
}

for (let m = 0; m < 16; m++) {
  const t = meadowDirt.get(m);
  pushClean({
    id: `wang_meadow_dirt_m${String(m).padStart(2, '0')}`,
    material: 'meadow_dirt',
    variant: m,
    kind: 'transition',
    pair: 'meadow_dirt',
    mask: m,
    img: readPng(t.file),
    src: rel(t),
    sub: 'meadow_dirt',
    seamless: false,
    orphans: 0,
  });
}

// ── 3. Pack kit PNG & JSON (exact assets/tiles/pilot-p/classic_s2.json schema!) ─────────────────────────────────
const COLS = 16;
const ROWS = Math.ceil(entries.length / COLS);
const sheet = { width: COLS * 16, height: ROWS * 16, data: new Uint8Array(COLS * 16 * ROWS * 16 * 4) };
const allowed = new Set([K, ...P.sea, ...P.foliage, ...P.earth].map((c) => c.toLowerCase()));

const tilesMeta = entries.map((e, idx) => {
  const ox = (idx % COLS) * 16;
  const oy = Math.floor(idx / COLS) * 16;
  for (let y = 0; y < 16; y++) {
    for (let x = 0; x < 16; x++) {
      const so = (y * 16 + x) * 4;
      const r = e.img.data[so];
      const g = e.img.data[so + 1];
      const b = e.img.data[so + 2];
      const hex = `#${[r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
      if (!allowed.has(hex)) throw new Error(`${e.id}: colour ${hex} not in core_s1 palette!`);
      if (isForbiddenMagenta(r, g, b)) throw new Error(`${e.id}: forbidden magenta pixel ${hex}!`);
      sheet.data.set([r, g, b, 255], ((oy + y) * sheet.width + ox + x) * 4);
    }
  }
  return {
    id: e.id,
    x: ox,
    y: oy,
    w: 16,
    h: 16,
    material: e.material,
    variant: e.variant,
    kind: e.kind,
    ...(e.transitionPair ? { transitionPair: e.transitionPair, maskBits: e.maskBits, corners: e.corners } : {}),
    rawSource: e.rawSource,
  };
});

const OUT_DIR = join(REPO_ROOT, 'assets/tiles/core_s1');
mkdirSync(OUT_DIR, { recursive: true });
writePng(join(OUT_DIR, 'kit.png'), sheet);
writeFileSync(
  join(OUT_DIR, 'kit.json'),
  `${JSON.stringify({
    version: 1,
    stage: 'core_s1',
    palette: PAL_PATH,
    image: 'kit.png',
    tileWidth: 16,
    tileHeight: 16,
    tileCount: tilesMeta.length,
    tiles: tilesMeta,
  }, null, 2)}\n`,
);
console.log(`assets/tiles/core_s1/kit.{png,json}: ${tilesMeta.length} tiles (${sheet.width}x${sheet.height})`);

const previewIdx = process.argv.indexOf('--preview');
if (previewIdx >= 0 && process.argv[previewIdx + 1]) {
  const dir = process.argv[previewIdx + 1];
  mkdirSync(dir, { recursive: true });
  writePng(join(dir, 'core_s1-kit-4x.png'), scaleNearest(sheet, 4));
  // Also save raw patch candidate sheets so we can pick the best pine & rock candidates!
  for (const key of ['cs1_patch_pine_64', 'cs1_patch_rock_64']) {
    const meta = JSON.parse(readFileSync(join(CS1_RAW, key, 'meta.json'), 'utf8'));
    const imgs = meta.files.map((f) => readPng(f));
    const n = imgs.length;
    const strip = { width: n * 64, height: 64, data: new Uint8Array(n * 64 * 64 * 4) };
    imgs.forEach((im, i) => {
      for (let y = 0; y < 64; y++) {
        strip.data.set(im.data.subarray(y * 64 * 4, (y + 1) * 64 * 4), (y * strip.width + i * 64) * 4);
      }
    });
    writePng(join(dir, `${key}-raw-2x.png`), scaleNearest(strip, 2));
  }
}
}
