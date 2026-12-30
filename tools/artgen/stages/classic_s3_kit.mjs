// Classic Stage 3 terrain kit (task k3): cached PixelLab output -> cleaned, palette-locked 16 x 16 tiles + coded tiles,
// plus the coded water pattern sheet.
//   node tools/artgen/stages/classic_s3_kit.mjs
// Writes assets/tiles/classic_s3/{kit.png,kit.json,water.png,water.json}. Deterministic given the raw cache
// (agents/graphics-review/phase1/p1c/raw/k3, gitignored; see classic_s3_pixellab.mjs).
//
// Kit contents (kit.json `tiles`, index format of assets/tiles/pilot-p/classic_s2.json):
//   base       sand x3 + scrub x2, wet sand, jungle Wang fill, rock, coral x2 (PixelLab)
//   macro      jungle canopy 3 x 3 seamless block (PixelLab patch quilted to 48 px; big lumpy lit clusters)
//   transition Wang corner sets (mask bit 1 NW, 2 NE, 4 SW, 8 SE = upper): lagoon_sand (lower lagoon, upper sand; its
//              water pixels are lagoon-ramp colours that the runtime replaces with the coded water of
//              classic_s3_water.mjs), sand_jungle (upper jungle, baked hard shadow lip), sand_rock (upper rock, baked
//              shadow). deep <-> lagoon is not a tile set: classic_s3_water.mjs paints it per pixel.
//   coded      pier/jetty planks (vertical, horizontal, piling end) and a small concrete gun-platform material
//              (slab, lit north-west edge, shaded south-east edge, gun ring).
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { readPng, writePng } from '../../gfx/png.mjs';
import { buildPaletteEntries, cleanImage, hexToRgb, isForbiddenMagenta } from '../clean.mjs';
import { REPO_ROOT } from '../pixellab.mjs';
import { K3_RAW } from './classic_s3_pixellab.mjs';
import { buildWaterSheet, S3_WATER_STYLE } from './classic_s3_water.mjs';
import { isMain } from '../../gfx/cli.mjs';

const PAL_PATH = 'assets/palettes/classic_s3.json';

if (isMain(import.meta.url, {})) { // body not indented, to keep blame on this one-off script
const P = JSON.parse(readFileSync(join(REPO_ROOT, PAL_PATH), 'utf8'));
const K = P.shared.black;
const SEA = Object.fromEntries(['SH', 'D0', 'D1', 'D2', 'D3', 'D4', 'D5', 'L0', 'L1', 'L2', 'L3', 'L4', 'R0', 'R1', 'R2', 'R3', 'B0', 'B1', 'F0', 'F1'].map((r, i) => [r, P.sea[i]]));
const [S0, S1, S2, S3, S4, K0, K1, K2, K3, C0, C1, C2, W0, W1, W2] = P.ground;
const V = P.vegetation;
const SAND = [S2, S3, S4];
const SUBS = {
  sand: buildPaletteEntries(SAND),
  wet: buildPaletteEntries([S0, S1, S2]),
  jungle: buildPaletteEntries([K, ...V]),
  rock: buildPaletteEntries([K, K0, K1, K2, K3, ...SAND]),
  coral: buildPaletteEntries([SEA.SH, SEA.L0, SEA.L1, SEA.L2, SEA.L3, SEA.R0, SEA.R1, SEA.R2, SEA.R3, SEA.B0, SEA.B1]),
  lagoon_sand: buildPaletteEntries([SEA.L0, SEA.L1, SEA.L2, SEA.L3, SEA.F0, SEA.F1, S0, S1, S2, S3, S4]),
  sand_jungle: buildPaletteEntries([K, S0, S1, ...SAND, ...V]),
  sand_rock: buildPaletteEntries([K, S0, S1, ...SAND, K0, K1, K2, K3]),
};

const raw = (rel) => readPng(join(K3_RAW, rel));
function crop(img, x, y, w, h) {
  const data = new Uint8Array(w * h * 4);
  for (let r = 0; r < h; r++) data.set(img.data.subarray(((y + r) * img.width + x) * 4, ((y + r) * img.width + x + w) * 4), r * w * 4);
  return { width: w, height: h, data };
}
const cornerMask = (c) => (c.NW === 'upper' ? 1 : 0) | (c.NE === 'upper' ? 2 : 0) | (c.SW === 'upper' ? 4 : 0) | (c.SE === 'upper' ? 8 : 0);
const maskCorners = (m) => ({ NW: m & 1 ? 'upper' : 'lower', NE: m & 2 ? 'upper' : 'lower', SW: m & 4 ? 'upper' : 'lower', SE: m & 8 ? 'upper' : 'lower' });

const hexAt = (img, x, y) => {
  const o = (y * img.width + x) * 4;
  return `#${[img.data[o], img.data[o + 1], img.data[o + 2]].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
};
const put = (img, x, y, hex) => { const [r, g, b] = hexToRgb(hex); img.data.set([r, g, b, 255], (y * img.width + x) * 4); };

/**
 * Hard cast shadow inside a Wang tile: sand pixels with an `upper` pixel 1..len px up-left (clamped to the tile, i.e.
 * assuming the edge continues) become shadow sand; the first px under the mass is the dark lip; upper pixels whose
 * down-right neighbour is sand get the material's dark rim.
 */
function bakeShadowLip(img, isUpper, { len = 3, lip = S0, shade = S1, rim = null } = {}) {
  const w = img.width, h = img.height;
  const cl = (v, n) => Math.max(0, Math.min(n - 1, v));
  const src = { ...img, data: img.data.slice() };
  const upSrc = (x, y) => isUpper(hexAt(src, cl(x, w), cl(y, h)));
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const here = hexAt(src, x, y);
    if (isUpper(here)) {
      if (rim && SAND.includes(hexAt(src, cl(x + 1, w), cl(y + 1, h))) && !upSrc(x + 1, y + 1)) put(img, x, y, rim);
      continue;
    }
    if (!SAND.includes(here)) continue;
    if (upSrc(x - 1, y - 1) || (upSrc(x, y - 1) && upSrc(x - 1, y))) { put(img, x, y, lip); continue; }
    for (let k = 2; k <= len; k++) if (upSrc(x - k, y - k)) { put(img, x, y, shade); break; }
  }
  return img;
}

/**
 * Tone normalisation: remap the luminance ranks of the selected pixels onto a fixed share of ramp roles, so canopy
 * crops from different PixelLab candidates share one value distribution (no brightness patchwork between tiles) and
 * the jungle stays dark emerald with lit tops only on the brightest few percent.
 */
const JUNGLE_SHARES = [0.11, 0.17, 0.23, 0.21, 0.14, 0.09, 0.05];
function rankRemap(img, select, ramp, shares) {
  const lum = (o) => 0.3 * img.data[o] + 0.59 * img.data[o + 1] + 0.11 * img.data[o + 2];
  const px = [];
  for (let p = 0; p < img.width * img.height; p++) if (select(hexAt(img, p % img.width, Math.floor(p / img.width)))) px.push(p);
  px.sort((a, b) => lum(a * 4) - lum(b * 4) || a - b);
  let k = 0, acc = shares[0];
  px.forEach((p, i) => {
    while (k < shares.length - 1 && i >= acc * px.length) { k++; acc += shares[k]; }
    put(img, p % img.width, Math.floor(p / img.width), ramp[k]);
  });
  return img;
}
const jungleTone = (im) => rankRemap(im, (h) => V.includes(h), V, JUNGLE_SHARES);

const entries = [];
function pushClean({ id, material, variant = 0, kind = 'base', pair = null, mask = null, img, src, sub, seamless = true, blend = 1, orphans = 1, post = null }) {
  const res = cleanImage(img, { targetW: 16, targetH: 16, paletteEntries: SUBS[sub], seamless, seamBlendPx: seamless ? blend : 0, orphanPasses: orphans });
  let out = res.image;
  if (post) out = post(out);
  entries.push({ id, material, variant, kind, transitionPair: pair, maskBits: mask, corners: mask === null ? null : maskCorners(mask), rawSource: src, img: out, report: res.report });
}
function pushCoded({ id, material, variant = 0, img }) {
  entries.push({ id, material, variant, kind: 'coded', transitionPair: null, maskBits: null, corners: null, rawSource: 'coded:tools/artgen/stages/classic_s3_kit.mjs', img, report: null });
}

function wangTiles(key) {
  const meta = JSON.parse(readFileSync(join(K3_RAW, key, 'meta.json'), 'utf8'));
  const by = new Map();
  for (const t of meta.tiles) by.set(cornerMask(t.corners), t);
  return by;
}

// ── 1. PixelLab base tiles ─────────────────────────────────────────────────────────────────────────────────────────
const lagoonSand = wangTiles('k3_ts_lagoon_sand');
const sandJungle = wangTiles('k3_ts_sand_jungle');
const sandRock = wangTiles('k3_ts_sand_rock');
const rel = (t) => t.file.slice(t.file.indexOf('/k3/') + 4);
[[lagoonSand.get(15), 0], [sandJungle.get(0), 1], [sandRock.get(0), 2]].forEach(([t, v]) => {
  pushClean({ id: `sand_v${v}`, material: 'sand', variant: v, img: readPng(t.file), src: rel(t), sub: 'sand', blend: 0, orphans: 0 });
});
// wet sand: the PixelLab sand texture one ramp step darker (S2 -> S0, S3 -> S1, S4 -> S2)
{
  const t = lagoonSand.get(15);
  pushClean({
    id: 'wet_sand_v0', material: 'wet_sand', img: readPng(t.file), src: `${rel(t)} (ramp -1)`, sub: 'sand', blend: 0, orphans: 0,
    post: (im) => { for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) put(im, x, y, { [S2]: S0, [S3]: S1, [S4]: S2 }[hexAt(im, x, y)] ?? S1); return im; },
  });
}
// beach scrub: the PixelLab sand with two or three small coded tufts (lit top-left, hard shadow down-right)
for (const [v, tufts] of [[0, [[4, 5, 2.2], [11, 10, 1.8]]], [1, [[9, 4, 1.6], [5, 11, 2.4], [12, 13, 1.4]]]]) {
  const t = lagoonSand.get(15);
  pushClean({
    id: `sand_scrub_v${v}`, material: 'sand', variant: 3 + v, img: readPng(t.file), src: `${rel(t)} + coded tufts`, sub: 'sand', blend: 0, orphans: 0,
    post: (im) => {
      for (const [cx, cy, r] of tufts) for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
        const dx = x + 0.5 - cx, dy = y + 0.5 - cy, d = Math.hypot(dx, dy * 1.2);
        const lobe = d < r + 0.6 * Math.cos(Math.atan2(dy, dx) * 5);
        if (lobe) put(im, x, y, dx + dy < -r * 0.6 ? V[5] : dx + dy > r * 0.5 ? V[2] : V[4]);
        else if (Math.hypot(dx - 1.5, (dy - 1.5) * 1.2) < r && dx + dy > 0) put(im, x, y, S1);
      }
      return im;
    },
  });
}
// jungle canopy macro block: a 60 x 60 PixelLab canopy patch made exactly 48-periodic by min-cut quilting (big
// lumpy clusters survive intact, unlike 16 px crops), tone-normalised, then cut into 3 x 3 tiles placed by
// (column mod 3, row mod 3). Quilting re-implements the luminance min-cut of tools/tilegen/s2/sea.mjs (not exported)
// on whole pixels.
function quilt48(img, ox, oy, n = 60) {
  const OV = n - 48;
  const at = (x, y) => (oy + y) * img.width + ox + x; // pixel index in img
  const lumI = (i) => 0.3 * img.data[i * 4] + 0.59 * img.data[i * 4 + 1] + 0.11 * img.data[i * 4 + 2];
  const cut = (get, len) => {
    const cost = (x, y) => Math.abs(lumI(get(x, y, 0)) - lumI(get(x, y, 1)));
    const E = Array.from({ length: len }, () => new Float64Array(OV));
    const B = Array.from({ length: len }, () => new Int8Array(OV));
    for (let x = 0; x < OV; x++) E[0][x] = cost(x, 0);
    for (let y = 1; y < len; y++) for (let x = 0; x < OV; x++) {
      let best = Infinity, bd = 0;
      for (const d of [-1, 0, 1]) { const xx = x + d; if (xx >= 0 && xx < OV && E[y - 1][xx] < best) { best = E[y - 1][xx]; bd = d; } }
      E[y][x] = best + cost(x, y); B[y][x] = bd;
    }
    const path = new Int16Array(len);
    let x = 0;
    for (let k = 1; k < OV; k++) if (E[len - 1][k] < E[len - 1][x]) x = k;
    for (let y = len - 1; y >= 0; y--) { path[y] = x; x += B[y][x]; }
    return path;
  };
  const colCut = cut((x, y, k) => at(k ? x + 48 : x, y), n);
  const mid = new Int32Array(48 * n);
  for (let y = 0; y < n; y++) for (let x = 0; x < 48; x++) mid[y * 48 + x] = x < colCut[y] ? at(x + 48, y) : at(x, y);
  const rowCut = cut((x, y, k) => mid[(k ? x + 48 : x) * 48 + y], 48);
  const out = { width: 48, height: 48, data: new Uint8Array(48 * 48 * 4) };
  for (let x = 0; x < 48; x++) for (let y = 0; y < 48; y++) {
    const i = y < rowCut[x] ? mid[(y + 48) * 48 + x] : mid[y * 48 + x];
    out.data.set(img.data.subarray(i * 4, i * 4 + 4), (y * 48 + x) * 4);
  }
  return out;
}
{
  const src = raw('k3_patch_jungle_64/raw_1.png');
  const q = quilt48(src, 2, 2);
  const res = cleanImage(q, { targetW: 48, targetH: 48, paletteEntries: SUBS.jungle, seamless: true, seamBlendPx: 1, orphanPasses: 1 });
  const block = jungleTone(res.image);
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) {
    const t = crop(block, c * 16, r * 16, 16, 16);
    entries.push({ id: `jungle_macro_r${r}c${c}`, material: 'jungle', variant: r * 3 + c, kind: 'macro', transitionPair: null, maskBits: null, corners: null,
      rawSource: `k3_patch_jungle_64/raw_1.png@(2,2) quilt48 r${r}c${c}`, img: t, report: { ...res.report, orphansBefore: res.report.orphansBefore, macro: { block: 'jungle_a', size: 3, row: r, col: c } } });
  }
}
pushClean({ id: 'jungle_v4', material: 'jungle', variant: 4, img: readPng(sandJungle.get(15).file), src: rel(sandJungle.get(15)), sub: 'jungle', blend: 1, orphans: 1, post: jungleTone });
pushClean({ id: 'rock_v0', material: 'rock', img: readPng(sandRock.get(15).file), src: rel(sandRock.get(15)), sub: 'rock', blend: 1, orphans: 1 });
[['raw_1.png', 14, 14], ['raw_0.png', 20, 18]].forEach(([f, x, y], v) => {
  pushClean({ id: `coral_v${v}`, material: 'coral', variant: v, img: crop(raw(`k3_patch_coral_64/${f}`), x, y, 16, 16), src: `k3_patch_coral_64/${f}@(${x},${y})`, sub: 'coral', blend: 2, orphans: 1 });
});

// ── 2. Wang corner sets ───────────────────────────────────────────────────────────────────────────────────────────
const isJungle = (h) => V.includes(h) || h === K;
const isRock = (h) => [K0, K1, K2, K3, K].includes(h);
for (let m = 0; m < 16; m++) {
  const t = lagoonSand.get(m);
  pushClean({ id: `wang_lagoon_sand_m${String(m).padStart(2, '0')}`, material: 'lagoon_sand', variant: m, kind: 'transition', pair: 'lagoon_sand', mask: m, img: readPng(t.file), src: rel(t), sub: 'lagoon_sand', seamless: false, orphans: 0 });
}
for (let m = 0; m < 16; m++) {
  const t = sandJungle.get(m);
  pushClean({ id: `wang_sand_jungle_m${String(m).padStart(2, '0')}`, material: 'sand_jungle', variant: m, kind: 'transition', pair: 'sand_jungle', mask: m, img: readPng(t.file), src: rel(t), sub: 'sand_jungle', seamless: false, orphans: 1, post: (im) => bakeShadowLip(m === 15 ? jungleTone(im) : rankRemap(im, (h) => V.includes(h), V, JUNGLE_SHARES), isJungle, { len: 3, rim: V[0] }) });
}
for (let m = 0; m < 16; m++) {
  const t = sandRock.get(m);
  pushClean({ id: `wang_sand_rock_m${String(m).padStart(2, '0')}`, material: 'sand_rock', variant: m, kind: 'transition', pair: 'sand_rock', mask: m, img: readPng(t.file), src: rel(t), sub: 'sand_rock', seamless: false, orphans: 1, post: (im) => bakeShadowLip(im, isRock, { len: 2, rim: K0 }) });
}

// ── 3. Coded tiles: pier planks and concrete gun platform ─────────────────────────────────────────────────────────
const blank = () => ({ width: 16, height: 16, data: new Uint8Array(16 * 16 * 4) });
function planks(vertical, piling = false) {
  const im = blank();
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
    const a = vertical ? x : y, b = vertical ? y : x; // a: across the planks, b: along
    const plank = Math.floor(a / 4), u = a % 4;
    const joint = (b + plank * 7) % 16 === 0; // staggered butt joints
    let c = u === 3 ? W0 : u === 0 ? W2 : W1; // dark seam on the shadow side, lit edge on the light side
    if (joint) c = W0;
    if (!joint && u === 1 && (b * 5 + plank * 3) % 11 === 0) c = W0; // nail heads / knots, sparse
    put(im, x, y, c);
  }
  if (piling) {
    // two round piling heads on the end beam: lit top-left, dark lower-right
    for (const [cx, cy] of [[3.5, 3.5], [12.5, 3.5]]) {
      for (let y = 0; y < 8; y++) for (let x = 0; x < 16; x++) {
        const d = Math.hypot(x + 0.5 - cx, y + 0.5 - cy);
        if (d < 2.6) put(im, x, y, (x + 0.5 - cx) + (y + 0.5 - cy) < -1 ? W2 : (x + 0.5 - cx) + (y + 0.5 - cy) > 1.2 ? K : W1);
      }
    }
  }
  return im;
}
function platform(part) {
  const im = blank();
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
    let c = C1;
    if ((x === 7 || y === 7) && part === 'slab') c = C0; // expansion joints
    if ((x * 7 + y * 13) % 29 === 0) c = C0; // sparse pitting
    if (part === 'edge_nw' && (x <= 1 || y <= 1)) c = C2;
    if (part === 'edge_se' && (x >= 14 || y >= 14)) c = x >= 15 || y >= 15 ? K : C0;
    if (part === 'ring') {
      const d = Math.hypot(x - 7.5, y - 7.5);
      if (d < 6.6 && d >= 5.4) c = (x - 7.5) + (y - 7.5) < 0 ? C0 : C2; // recessed ring: shadow on the lit side's inner wall
      else if (d < 5.4) c = d < 2 ? C0 : C1;
      if (d < 6.6 && d >= 5.4 && Math.abs(x - 7.5) < 1 && y < 7.5) c = C2;
    }
    put(im, x, y, c);
  }
  return im;
}
pushCoded({ id: 'pier_planks_v_v0', material: 'pier_planks', variant: 0, img: planks(true) });
pushCoded({ id: 'pier_planks_h_v1', material: 'pier_planks', variant: 1, img: planks(false) });
pushCoded({ id: 'pier_piling_end_v2', material: 'pier_planks', variant: 2, img: planks(false, true) });
pushCoded({ id: 'gun_platform_slab_v0', material: 'gun_platform', variant: 0, img: platform('slab') });
pushCoded({ id: 'gun_platform_edge_nw_v1', material: 'gun_platform', variant: 1, img: platform('edge_nw') });
pushCoded({ id: 'gun_platform_edge_se_v2', material: 'gun_platform', variant: 2, img: platform('edge_se') });
pushCoded({ id: 'gun_platform_ring_v3', material: 'gun_platform', variant: 3, img: platform('ring') });

// ── 4. Pack ───────────────────────────────────────────────────────────────────────────────────────────────────────
const allowed = new Set([K, ...P.sea, ...P.vegetation, ...P.ground]);
const COLS = 16, TS = 16;
const rows = Math.ceil(entries.length / COLS);
const sheet = { width: COLS * TS, height: rows * TS, data: new Uint8Array(COLS * TS * rows * TS * 4) };
const index = entries.map((e, i) => {
  const ox = (i % COLS) * TS, oy = Math.floor(i / COLS) * TS;
  const colours = new Set();
  let magenta = 0;
  for (let y = 0; y < TS; y++) for (let x = 0; x < TS; x++) {
    const h = hexAt(e.img, x, y);
    if (!allowed.has(h)) throw new Error(`${e.id}: off-palette ${h}`);
    colours.add(h);
    if (isForbiddenMagenta(...hexToRgb(h))) magenta++;
    sheet.data.set(e.img.data.subarray((y * TS + x) * 4, (y * TS + x) * 4 + 4), ((oy + y) * sheet.width + ox + x) * 4);
  }
  return {
    index: i, id: e.id, x: ox, y: oy, w: TS, h: TS, material: e.material, variant: e.variant, kind: e.kind,
    transitionPair: e.transitionPair, maskBits: e.maskBits, corners: e.corners, rawSource: e.rawSource,
    ...(e.report?.macro && { macro: e.report.macro }),
    forbiddenMagentaPixels: magenta,
    metrics: e.report
      ? { uniqueColors: colours.size, orphansBefore: e.report.orphansBefore, orphansAfter: e.report.orphansAfter, forbiddenMagenta: e.report.forbiddenMagentaPixels, seamBefore: e.report.seamBefore, seamAfter: e.report.seamAfter }
      : { uniqueColors: colours.size, orphansBefore: 0, orphansAfter: 0, forbiddenMagenta: 0, seamBefore: null, seamAfter: null },
  };
});
const outDir = join(REPO_ROOT, 'assets/tiles/classic_s3');
mkdirSync(outDir, { recursive: true });
writePng(join(outDir, 'kit.png'), sheet);
writeFileSync(join(outDir, 'kit.json'), `${JSON.stringify({
  version: 1, stage: 'classic_s3', generator: 'pixellab-v2+clean-v1+coded (tools/artgen/stages/classic_s3_kit.mjs)', palette: PAL_PATH,
  image: 'kit.png', tileSize: TS, pixelScale: 1, tileCount: index.length,
  note: 'macro tiles (kind macro) form one seamless 48 px block: place macro.row/col at (tileRow mod size, tileCol mod size). Wang maskBits: 1 NW, 2 NE, 4 SW, 8 SE set = upper material. lagoon_sand water pixels (lagoon/foam ramp) are placeholders for the coded water (water.json). deep<->lagoon is painted per pixel by tools/artgen/stages/classic_s3_water.mjs.',
  tiles: index,
}, null, 1)}\n`);

const water = buildWaterSheet();
writePng(join(outDir, 'water.png'), water.image);
writeFileSync(join(outDir, 'water.json'), `${JSON.stringify({
  version: 1, stage: 'classic_s3', generator: 'coded (tools/artgen/stages/classic_s3_water.mjs)', palette: PAL_PATH, image: 'water.png',
  pattern: S3_WATER_STYLE.pat, variants: S3_WATER_STYLE.variants, frames: S3_WATER_STYLE.frames, frameTicks: S3_WATER_STYLE.frameTicks,
  zones: S3_WATER_STYLE.zones, pixelScale: 1,
  note: 'World-space pattern blocks: pick variant per 48 px block by hash, sample (x mod 48, worldY mod 48). Coast pass (shelf, lips, surf, wet sand, shoals) is paintWater() in the generator.',
  blocks: water.index,
}, null, 1)}\n`);
console.log(`kit: ${index.length} tiles (${sheet.width}x${sheet.height}); water: ${water.index.length} blocks`);
}
