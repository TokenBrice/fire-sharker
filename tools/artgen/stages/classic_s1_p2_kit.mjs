#!/usr/bin/env node
// Wave 7 (p2) Classic Stage 1 terrain kit & spire-stamp builder.
// Integrates the new PixelLab Wang sets (p2_s1_ts_sand_basalt, p2_s1_ts_sand_strata, p2_s1_ts_strata_basalt,
// p2_s1_ts_sand_rubble, p2_s1_ts_sand_gully, p2_s1_ts_sand_scrub) and rock spires (p2_s1_spires_v1) with
// classic_s1's coded hard-surface / runway / sand tiles, strictly locked to assets/palettes/classic_s1.json.
// Usage: node tools/artgen/stages/classic_s1_p2_kit.mjs [--preview dir]
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { encodePng, readPng, scaleNearest, writePng } from '../../gfx/png.mjs';
import { buildPaletteEntries, oklabDistSq, rgbToOklab } from '../clean.mjs';
import { DEFAULT_RAW_DIR } from '../pixellab.mjs';
import { C, CODE_OF, HEX, PALETTE_JSON, RGB } from './classic_s1_palette.mjs';
import { NE, NW, ROOT, SE, SW, T, at, codesToImage, concrete, hash01, quadUpper, sand, tarmac, tile } from './classic_s1_tiles.mjs';
import { isMain } from '../../gfx/cli.mjs';

const SAND_CODES = new Set([C.S0, C.S1, C.S2]);
const SAND_OR_SHADE = new Set([C.S0, C.S1, C.S2, C.SD, C.SD2]);
const inT = (x, y) => x >= 0 && y >= 0 && x < T && y < T;
const clampT = (v) => (v < 0 ? 0 : v >= T ? T - 1 : v);
const px = (t, x, y) => t[clampT(y) * T + clampT(x)];

if (isMain(import.meta.url, { values: ['--preview'] })) { // body not indented, to keep blame on this one-off script
// Write updated palette JSON first
writeFileSync(join(ROOT, 'assets/palettes/classic_s1.json'), `${JSON.stringify(PALETTE_JSON, null, 2)}\n`);

function quantiseToSubset(img, allowedCodes) {
  const entries = allowedCodes.map((code) => ({ code, lab: rgbToOklab(...RGB[code]) }));
  const allowedHex = new Map(allowedCodes.map((code) => [HEX[code].toLowerCase(), code]));
  const out = tile(0);
  for (let i = 0; i < T * T; i++) {
    const o = i * 4;
    if (img.data[o + 3] < 128) throw new Error('transparent pixel in terrain tile');
    const hex = `#${[0, 1, 2].map((c) => img.data[o + c].toString(16).padStart(2, '0')).join('')}`;
    let code = allowedHex.get(hex);
    if (code === undefined) {
      const lab = rgbToOklab(img.data[o], img.data[o + 1], img.data[o + 2]);
      let best = entries[0].code, bd = Infinity;
      for (const e of entries) {
        const d = oklabDistSq(lab, e.lab, 1.15);
        if (d < bd) { bd = d; best = e.code; }
      }
      code = best;
    }
    out[i] = code;
  }
  return out;
}

const cornerMask = (c) => (c.NW === 'upper' ? NW : 0) | (c.NE === 'upper' ? NE : 0) | (c.SW === 'upper' ? SW : 0) | (c.SE === 'upper' ? SE : 0);

function loadRawSet(key, allowedCodes) {
  const meta = JSON.parse(readFileSync(join(DEFAULT_RAW_DIR, key, 'meta.json'), 'utf8'));
  const byMask = new Map();
  for (const t of meta.tiles) {
    const m = cornerMask(t.corners);
    if (byMask.has(m)) continue;
    const img = readPng(join(DEFAULT_RAW_DIR, key, `tile_${String(t.index).padStart(2, '0')}.png`));
    byMask.set(m, { codes: quantiseToSubset(img, allowedCodes), corners: t.corners, src: `${key}/tile_${String(t.index).padStart(2, '0')}.png` });
  }
  for (let m = 0; m < 16; m++) if (!byMask.has(m)) throw new Error(`${key}: missing mask ${m}`);
  return byMask;
}

/** Smooth out any checkerboard dither cells so every tile sits comfortably <= 10% dither. */
function dedither(t) {
  const src = t.slice();
  for (let y = 1; y < T - 1; y++) for (let x = 1; x < T - 1; x++) {
    const p = src[y * T + x], n = src[y * T + x - 1];
    if (n === p || src[y * T + x + 1] !== n || src[(y - 1) * T + x] !== n || src[(y + 1) * T + x] !== n) continue;
    if (src[(y - 1) * T + x - 1] === p && src[(y + 1) * T + x + 1] === p && src[(y - 1) * T + x + 1] === p && src[(y + 1) * T + x - 1] === p) {
      t[y * T + x] = n;
    }
  }
  return t;
}

/** Find lower-corner-connected sand pixels so highlights inside upper material stay upper. */
function trueSand(t, mask, isSandLike = (c) => SAND_OR_SHADE.has(c)) {
  const seen = new Uint8Array(T * T);
  const stack = [];
  for (const [bit, x, y] of [[NW, 0, 0], [NE, T - 1, 0], [SW, 0, T - 1], [SE, T - 1, T - 1]]) {
    if (mask & bit) continue;
    for (let dy = 0; dy < 4; dy++) for (let dx = 0; dx < 4; dx++) {
      const X = x === 0 ? dx : x - dx, Y = y === 0 ? dy : y - dy;
      if (isSandLike(t[Y * T + X]) && !seen[Y * T + X]) { seen[Y * T + X] = 1; stack.push(Y * T + X); }
    }
  }
  while (stack.length) {
    const i = stack.pop(), x = i % T, y = (i / T) | 0;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const X = x + dx, Y = y + dy;
      if (!inT(X, Y)) continue;
      const j = Y * T + X;
      if (!seen[j] && isSandLike(t[j])) { seen[j] = 1; stack.push(j); }
    }
  }
  return seen;
}

function resand(t, mask) {
  const s = sand(0);
  const sm = trueSand(t, mask);
  for (let i = 0; i < T * T; i++) if (sm[i]) t[i] = s[i];
  return sm;
}

function castShadow(t, isUpper, reach, { isLower = (c) => SAND_CODES.has(c), shade = C.SD, deep = 3, deepShade = C.SD2 } = {}) {
  const src = t.slice();
  for (let y = 0; y < T; y++) for (let x = 0; x < T; x++) {
    const i = y * T + x;
    if (!isLower(src[i])) continue;
    for (let k = 1; k <= reach; k++) {
      if (isUpper(px(src, x - k, y - k)) || (k < reach && isUpper(px(src, x - k, y)) && isUpper(px(src, x, y - k))) || (k <= 2 && (isUpper(px(src, x, y - k)) || isUpper(px(src, x - k, y))))) {
        t[i] = k <= deep ? deepShade : shade;
        break;
      }
    }
  }
}

function cleanCliffSet(t, mask, upperCodes, fallbackHi) {
  const isUp = (c) => upperCodes.has(c);
  const sm = resand(t, mask);
  for (let i = 0; i < T * T; i++) {
    if (!sm[i] && !isUp(t[i])) t[i] = fallbackHi;
  }
  dedither(t);
  if (mask !== 15 && mask !== 0) castShadow(t, isUp, 5, { shade: C.SD, deep: 3, deepShade: C.SD2 });
  return t;
}

function cleanStrataBasalt(t, mask) {
  // Lower = terracotta strata (R0..R4), upper = dark basalt cap (B0..B4 + K)
  const isB = (c) => (c >= C.B0 && c <= C.B4) || c === C.K;
  dedither(t);
  if (mask !== 15 && mask !== 0) {
    castShadow(t, isB, 4, { isLower: (c) => c >= C.R2 && c <= C.R4, shade: C.R1, deep: 2, deepShade: C.R0 });
  }
  return t;
}

function cleanRubble(t, mask) {
  const sm = resand(t, mask);
  for (let i = 0; i < T * T; i++) {
    if (!sm[i] && SAND_CODES.has(t[i])) t[i] = C.C2;
    else if (!sm[i] && t[i] === C.K) t[i] = C.G0; // soften harsh black speck noise inside rubble to warm umber crevice
  }
  dedither(t);
  return t;
}

function cleanGully(t, mask) {
  const sm = resand(t, mask);
  for (let i = 0; i < T * T; i++) if (!sm[i] && SAND_CODES.has(t[i])) t[i] = C.G3;
  dedither(t);
  return t;
}

function cleanScrub(t, mask) {
  const sm = resand(t, mask);
  const isBush = (c) => (c >= C.V0 && c <= C.V4) || c === C.K;
  for (let i = 0; i < T * T; i++) if (!sm[i] && !isBush(t[i])) t[i] = C.V2;
  // Selective outline: lift lit NW K pixels to V1
  const src = t.slice();
  for (let y = 0; y < T; y++) for (let x = 0; x < T; x++) {
    const i = y * T + x;
    if (src[i] !== C.K) continue;
    const litOpen = !isBush(px(src, x - 1, y)) || !isBush(px(src, x, y - 1));
    const shadeOpen = !isBush(px(src, x + 1, y)) || !isBush(px(src, x, y + 1));
    if (litOpen && !shadeOpen) t[i] = C.V1;
  }
  dedither(t);
  if (mask !== 15 && mask !== 0) {
    castShadow(t, isBush, 2, { shade: C.SD, deep: 0, deepShade: C.SD2 });
  }
  return t;
}

// ── Load preserved sand_dirt & coded hard-surface tiles from existing committed kit (so we don't need old k1 raw cache) ──
const OLD_KIT_JSON = JSON.parse(readFileSync(join(ROOT, 'assets/tiles/classic_s1/kit.json'), 'utf8'));
const OLD_KIT_PNG = readPng(join(ROOT, 'assets/tiles/classic_s1/kit.png'));
const OLD_REMAP = new Map([
  ['#22161b', C.SD2], ['#5a3b2c', C.SD], ['#bf8e52', C.S0], ['#d6a764', C.S1], ['#e8c282', C.S2],
  ['#6e4a2e', C.D0], ['#93653c', C.D1], ['#ad7e4c', C.D2],
  ['#4a3428', C.C0], ['#9c8466', C.C1], ['#b49c7a', C.C2],
  ['#1e1216', C.R0], ['#562a20', C.R1], ['#8c4a2e', C.R2], ['#a3603a', C.R3], ['#c4804e', C.R4],
  ['#1c2614', C.V0], ['#34461c', C.V1], ['#53682a', C.V2], ['#7a8c3a', C.V3], ['#b49a4a', C.V4],
  ['#24232a', C.T0], ['#45434a', C.T1], ['#5a5760', C.T2], ['#7d7870', C.T3],
  ['#847c6e', C.K0], ['#a39a88', C.K1], ['#c4bca6', C.K2], ['#ebe6d6', C.PW], ['#e0a82a', C.PY], ['#a83a2a', C.PR],
  ['#0b0d1a', C.K],
]);
function extractOldTile(id) {
  const entry = OLD_KIT_JSON.tiles.find((t) => t.id === id);
  if (!entry) throw new Error(`missing old kit tile ${id}`);
  const out = tile(0);
  for (let y = 0; y < T; y++) for (let x = 0; x < T; x++) {
    const o = ((entry.y + y) * OLD_KIT_PNG.width + entry.x + x) * 4;
    const h = `#${[0, 1, 2].map((c) => OLD_KIT_PNG.data[o + c].toString(16).padStart(2, '0')).join('')}`;
    const code = CODE_OF.get(h) ?? OLD_REMAP.get(h);
    if (!code) throw new Error(`unmapped hex ${h} in old tile ${id}`);
    out[y * T + x] = code;
  }
  return { codes: out, entry };
}

// ── Build new kit ──────────────────────────────────────────────────────────────────────────────────────────────────
const STRATA_CODES = new Set([C.K, C.R0, C.R1, C.R2, C.R3, C.R4, C.G0, C.G1]);
const BASALT_CODES = new Set([C.K, C.B0, C.B1, C.B2, C.B3, C.B4]);

const rawStrata = loadRawSet('p2_s1_ts_sand_strata', [C.K, C.SD2, C.SD, C.S0, C.S1, C.S2, C.R0, C.R1, C.R2, C.R3, C.R4, C.G0, C.G1]);
const rawBasalt = loadRawSet('p2_s1_ts_sand_basalt', [C.K, C.SD2, C.SD, C.S0, C.S1, C.S2, C.B0, C.B1, C.B2, C.B3, C.B4]);
const rawHigh = loadRawSet('p2_s1_ts_strata_basalt', [C.K, C.R0, C.R1, C.R2, C.R3, C.R4, C.B0, C.B1, C.B2, C.B3, C.B4]);
const rawRubble = loadRawSet('p2_s1_ts_sand_rubble', [C.K, C.SD2, C.SD, C.S0, C.S1, C.S2, C.C0, C.C1, C.C2, C.G0, C.G1, C.G2, C.G3, C.B1, C.B2]);
const rawGully = loadRawSet('p2_s1_ts_sand_gully', [C.K, C.SD2, C.SD, C.S0, C.S1, C.S2, C.G0, C.G1, C.G2, C.G3, C.D0, C.D1]);
const rawScrub = loadRawSet('p2_s1_ts_sand_scrub', [C.K, C.SD2, C.SD, C.S0, C.S1, C.S2, C.V0, C.V1, C.V2, C.V3, C.V4]);

const strataSet = new Map([...rawStrata].map(([m, e]) => [m, { ...e, codes: cleanCliffSet(e.codes.slice(), m, STRATA_CODES, C.R4) }]));
const basaltSet = new Map([...rawBasalt].map(([m, e]) => [m, { ...e, codes: cleanCliffSet(e.codes.slice(), m, BASALT_CODES, C.B4) }]));
const highSet = new Map([...rawHigh].map(([m, e]) => [m, { ...e, codes: cleanStrataBasalt(e.codes.slice(), m) }]));
const rubbleSet = new Map([...rawRubble].map(([m, e]) => [m, { ...e, codes: cleanRubble(e.codes.slice(), m) }]));
const gullySet = new Map([...rawGully].map(([m, e]) => [m, { ...e, codes: cleanGully(e.codes.slice(), m) }]));
const scrubSet = new Map([...rawScrub].map(([m, e]) => [m, { ...e, codes: cleanScrub(e.codes.slice(), m) }]));

const tiles = [];
const push = (t) => tiles.push(t);
const cornersOf = (m) => ({ NW: m & NW ? 'upper' : 'lower', NE: m & NE ? 'upper' : 'lower', SW: m & SW ? 'upper' : 'lower', SE: m & SE ? 'upper' : 'lower' });

// 1. Base tiles
for (let v = 0; v < 4; v++) push({ id: `sand_v${v}`, material: 'sand', variant: v, kind: 'base', transitionPair: null, maskBits: null, corners: null, rawSource: 'coded:sand', codes: sand(v) });
push({ id: 'rock_v0', material: 'rock', variant: 0, kind: 'base', transitionPair: null, maskBits: null, corners: null, rawSource: strataSet.get(15).src, codes: strataSet.get(15).codes });
push({ id: 'rock_v1', material: 'rock', variant: 1, kind: 'base', transitionPair: null, maskBits: null, corners: null, rawSource: highSet.get(0).src, codes: highSet.get(0).codes });
push({ id: 'basalt_v0', material: 'basalt', variant: 0, kind: 'base', transitionPair: null, maskBits: null, corners: null, rawSource: basaltSet.get(15).src, codes: basaltSet.get(15).codes });
push({ id: 'basalt_v1', material: 'basalt', variant: 1, kind: 'base', transitionPair: null, maskBits: null, corners: null, rawSource: highSet.get(15).src, codes: highSet.get(15).codes });
push({ id: 'cracked_earth_v0', material: 'cracked_earth', variant: 0, kind: 'base', transitionPair: null, maskBits: null, corners: null, rawSource: rubbleSet.get(15).src, codes: rubbleSet.get(15).codes });
push({ id: 'gully_v0', material: 'gully', variant: 0, kind: 'base', transitionPair: null, maskBits: null, corners: null, rawSource: gullySet.get(15).src, codes: gullySet.get(15).codes });
push({ id: 'scrub_v0', material: 'scrub', variant: 0, kind: 'base', transitionPair: null, maskBits: null, corners: null, rawSource: scrubSet.get(15).src, codes: scrubSet.get(15).codes });
{
  const d = extractOldTile('dirt_v0');
  push({ id: 'dirt_v0', material: 'dirt', variant: 0, kind: 'base', transitionPair: null, maskBits: null, corners: null, rawSource: d.entry.rawSource, codes: d.codes });
}
for (let v = 0; v < 3; v++) push({ id: `tarmac_v${v}`, material: 'tarmac', variant: v, kind: 'base', transitionPair: null, maskBits: null, corners: null, rawSource: 'coded:tarmac', codes: tarmac(v) });
for (let v = 0; v < 4; v++) push({ id: `concrete_v${v}`, material: 'concrete', variant: v, kind: 'base', transitionPair: null, maskBits: null, corners: null, rawSource: 'coded:concrete', codes: concrete(v, (v & 1) === 0, v < 2) });

// 2. Wang transition sets
const addWang = (pair, set) => {
  for (let m = 0; m < 16; m++) {
    const e = set.get(m);
    push({
      id: `wang_${pair}_m${String(m).padStart(2, '0')}`,
      material: pair,
      variant: m,
      kind: 'transition',
      transitionPair: pair,
      maskBits: m,
      corners: cornersOf(m),
      rawSource: e.src,
      codes: e.codes,
    });
  }
};
addWang('sand_rock', strataSet);
addWang('rock_highrock', highSet);
addWang('sand_basalt', basaltSet);
addWang('sand_cracked_earth', rubbleSet);
addWang('sand_gully', gullySet);
addWang('sand_scrub', scrubSet);

// Preserve sand_dirt, sand_tarmac, sand_concrete, tarmac_concrete + all runway markings from old kit (remapped to new palette)
for (const pair of ['sand_dirt', 'sand_tarmac', 'sand_concrete', 'tarmac_concrete']) {
  for (let m = 0; m < 16; m++) {
    const id = `wang_${pair}_m${String(m).padStart(2, '0')}`;
    const old = extractOldTile(id);
    push({ ...old.entry, codes: old.codes });
  }
}
for (const entry of OLD_KIT_JSON.tiles) {
  if (entry.kind === 'marking') {
    const old = extractOldTile(entry.id);
    push({ ...old.entry, codes: old.codes });
  }
}

// Pack kit sheet (16 cols)
const COLS = 16;
const ROWS = Math.ceil(tiles.length / COLS);
const sheet = { width: COLS * T, height: ROWS * T, data: new Uint8Array(COLS * T * ROWS * T * 4) };
const indexTiles = tiles.map((t, idx) => {
  const x = (idx % COLS) * T, y = Math.floor(idx / COLS) * T;
  const img = codesToImage(t.codes, T, T);
  for (let r = 0; r < T; r++) sheet.data.set(img.data.subarray(r * T * 4, (r + 1) * T * 4), ((y + r) * sheet.width + x) * 4);
  return {
    index: idx,
    id: t.id,
    x,
    y,
    w: T,
    h: T,
    material: t.material,
    variant: t.variant,
    kind: t.kind,
    transitionPair: t.transitionPair,
    maskBits: t.maskBits,
    corners: t.corners,
    rawSource: t.rawSource,
  };
});

const kitDir = join(ROOT, 'assets/tiles/classic_s1');
mkdirSync(kitDir, { recursive: true });
writePng(join(kitDir, 'kit.png'), sheet);
writeFileSync(join(kitDir, 'kit.json'), `${JSON.stringify({
  version: 1,
  stage: 'classic_s1',
  generator: 'tools/artgen/stages/classic_s1_p2_kit.mjs@1',
  palette: 'assets/palettes/classic_s1.json',
  image: 'kit.png',
  tileSize: T,
  pixelScale: 1,
  tileCount: indexTiles.length,
  tiles: indexTiles,
}, null, 2)}\n`);
console.log(`wrote classic_s1 kit: ${indexTiles.length} tiles (${sheet.width}x${sheet.height})`);

// ── Build curated rock spire stamps (assets/tiles/classic_s1/spires.{png,json}) ───────────────────────────────────
const SPIRE_PICKS = [
  ['spire_basalt_peak', 'raw_1.png', 11],
  ['spire_mesa_butte', 'raw_4.png', 10],
  ['spire_stepped_crag', 'raw_11.png', 11],
  ['spire_twin_monolith', 'raw_16.png', 11],
  ['spire_boulder_cairn', 'raw_24.png', 7],
];
const SPIRE_ALLOWED = [C.K, C.B0, C.B1, C.B2, C.B3, C.B4, C.R0, C.R1, C.R2, C.R3, C.R4, C.G0, C.G1, C.G2, C.G3];
const spireEntries = SPIRE_ALLOWED.map((code) => ({ code, lab: rgbToOklab(...RGB[code]) }));

function cleanSpire(rawPath, shadowLen) {
  const src = readPng(rawPath);
  const W = src.width, H = src.height;
  // Quantise opaque pixels to S1 palette
  const body = new Uint8Array(W * H);
  for (let i = 0; i < W * H; i++) {
    const o = i * 4;
    if (src.data[o + 3] < 128) continue;
    const lab = rgbToOklab(src.data[o], src.data[o + 1], src.data[o + 2]);
    let best = spireEntries[0].code, bd = Infinity;
    for (const e of spireEntries) {
      const d = oklabDistSq(lab, e.lab, 1.15);
      if (d < bd) { bd = d; best = e.code; }
    }
    body[i] = best;
  }
  // Selective outline: lift K on lit NW outer edges to B2
  const out = body.slice();
  const atB = (x, y) => (x >= 0 && y >= 0 && x < W && y < H ? body[y * W + x] : 0);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const p = y * W + x;
    if (body[p] !== C.K) continue;
    const nwOpen = !atB(x - 1, y) || !atB(x, y - 1);
    const seOpen = !atB(x + 1, y) || !atB(x, y + 1);
    if (nwOpen && !seOpen) out[p] = C.B2;
  }
  // Find the main spire body (largest 4-connected component) so tiny loose pebbles cast 2 px shadows, not 11 px combs
  const comp = new Int32Array(W * H).fill(-1);
  let bestComp = 0, bestSize = 0, nextId = 0;
  for (let i = 0; i < W * H; i++) {
    if (!out[i] || comp[i] >= 0) continue;
    const id = nextId++;
    const stack = [i];
    comp[i] = id;
    let sz = 0;
    while (stack.length) {
      const p = stack.pop();
      sz++;
      const x = p % W, y = (p / W) | 0;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + dx, ny = y + dy;
        if (nx >= 0 && ny >= 0 && nx < W && ny < H && out[ny * W + nx] && comp[ny * W + nx] < 0) {
          comp[ny * W + nx] = id;
          stack.push(ny * W + nx);
        }
      }
    }
    if (sz > bestSize) { bestSize = sz; bestComp = id; }
  }
  // Add hard cast shadow down-right in SD2 / SD (opaque palette codes on sand!)
  const PW = W + shadowLen, PH = H + shadowLen;
  const full = new Uint8Array(PW * PH);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const p = y * W + x;
    if (!out[p]) continue;
    const len = comp[p] === bestComp ? shadowLen : 2;
    for (let k = 1; k <= len; k++) {
      const sx = x + k, sy = y + k;
      if (sx < PW && sy < PH && !full[sy * PW + sx]) full[sy * PW + sx] = k <= Math.round(len * 0.65) ? C.SD2 : C.SD;
    }
  }
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (out[y * W + x]) full[y * PW + x] = out[y * W + x];
  // Trim bounding box
  let x0 = PW, y0 = PH, x1 = -1, y1 = -1;
  for (let y = 0; y < PH; y++) for (let x = 0; x < PW; x++) if (full[y * PW + x]) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  const tw = x1 - x0 + 1, th = y1 - y0 + 1;
  const trimmed = new Uint8Array(tw * th);
  for (let y = 0; y < th; y++) for (let x = 0; x < tw; x++) trimmed[y * tw + x] = full[(y0 + y) * PW + x0 + x];
  return { w: tw, h: th, img: codesToImage(trimmed, tw, th) };
}

const spires = SPIRE_PICKS.map(([id, file, sh]) => ({ id, ...cleanSpire(join(DEFAULT_RAW_DIR, 'p2_s1_spires_v1', file), sh) }));
let sx = 2, sy = 2, rowH = 0, sheetW = 0;
const pos = spires.map((s) => {
  if (sx + s.w + 2 > 256) { sx = 2; sy += rowH + 2; rowH = 0; }
  const p = { x: sx, y: sy };
  sx += s.w + 2; rowH = Math.max(rowH, s.h); sheetW = Math.max(sheetW, sx);
  return p;
});
const spireSheet = { width: sheetW, height: sy + rowH + 2, data: new Uint8Array(sheetW * (sy + rowH + 2) * 4) };
spires.forEach((s, k) => {
  for (let r = 0; r < s.h; r++) spireSheet.data.set(s.img.data.subarray(r * s.w * 4, (r + 1) * s.w * 4), ((pos[k].y + r) * sheetW + pos[k].x) * 4);
});
writePng(join(kitDir, 'spires.png'), spireSheet);
writeFileSync(join(kitDir, 'spires.json'), `${JSON.stringify({
  version: 1,
  stage: 'classic_s1',
  generator: 'tools/artgen/stages/classic_s1_p2_kit.mjs@1',
  palette: 'assets/palettes/classic_s1.json',
  image: 'spires.png',
  pixelScale: 1,
  stamps: spires.map((s, k) => ({ id: s.id, kind: 'spire', x: pos[k].x, y: pos[k].y, w: s.w, h: s.h })),
}, null, 2)}\n`);
console.log(`wrote classic_s1 spires: ${spires.length} stamps (${spireSheet.width}x${spireSheet.height})`);

const pi = process.argv.indexOf('--preview');
if (pi > 0) {
  const dir = resolve(process.argv[pi + 1]);
  mkdirSync(dir, { recursive: true });
  writePng(join(dir, 'kit-3x.png'), scaleNearest(sheet, 3));
  writePng(join(dir, 'spires-3x.png'), scaleNearest(spireSheet, 3));
}
}
