// Classic Stage 1 terrain kit assembly (task k1): cached PixelLab create-tileset runs -> palette-locked, flattened
// Wang corner sets and base tiles, plus coded exact-geometry tiles; packed to assets/tiles/classic_s1/{kit.png,kit.json}.
// Entry point: `node tools/artgen/stages/classic_s1.mjs kit [--preview dir]`. Deterministic given the raw cache.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { readPng, writePng, scaleNearest } from '../../gfx/png.mjs';
import { buildPaletteEntries, isForbiddenMagenta, oklabDistSq, rgbToOklab } from '../clean.mjs';
import { DEFAULT_RAW_DIR } from '../pixellab.mjs';
import { C, CODE_OF, HEX, RGB } from './classic_s1_palette.mjs';
import { NE, NW, ROOT, SE, SW, T, at, codesToImage, concrete, hash01, quadUpper, sand, tarmac, tile } from './classic_s1_tiles.mjs';

export const GENERATOR = 'tools/artgen/stages/classic_s1.mjs@1';
const SAND_CODES = new Set([C.S0, C.S1, C.S2]);
const ENTRIES = buildPaletteEntries(HEX.slice(1));
const inT = (x, y) => x >= 0 && y >= 0 && x < T && y < T;
const clampT = (v) => (v < 0 ? 0 : v >= T ? T - 1 : v);
/** Pixel lookup that clamps outside the tile (proxy for the seamless neighbour's edge pixel). */
const px = (t, x, y) => t[clampT(y) * T + clampT(x)];

// The PixelLab runs were locked to the first palette draft; two dark steps were deepened afterwards, so those raw
// colours decode to their role, not to the nearest current colour.
const GEN_LOCK = new Map([['#5c3a30', C.SD2], ['#3e1e1a', C.R0], ['#4e2a20', C.C0], ['#9e5c3a', C.C1], ['#b87448', C.C2]]);

// ── 1. PixelLab tiles -> palette codes ─────────────────────────────────────────────────────────────────────────────
function toCodes(img) {
  const out = tile(0);
  for (let i = 0; i < T * T; i++) {
    const o = i * 4;
    if (img.data[o + 3] < 128) throw new Error('transparent pixel in a terrain tile');
    const hex = `#${[0, 1, 2].map((c) => img.data[o + c].toString(16).padStart(2, '0')).join('')}`;
    let code = GEN_LOCK.get(hex) ?? CODE_OF.get(hex);
    if (code === undefined) {
      const lab = rgbToOklab(img.data[o], img.data[o + 1], img.data[o + 2]);
      let best = 0, bd = Infinity;
      ENTRIES.forEach((e, k) => { const d = oklabDistSq(lab, e.lab, 1.15); if (d < bd) { bd = d; best = k; } });
      code = best + 1;
    }
    out[i] = code;
  }
  return out;
}
const cornerMask = (c) => (c.NW === 'upper' ? NW : 0) | (c.NE === 'upper' ? NE : 0) | (c.SW === 'upper' ? SW : 0) | (c.SE === 'upper' ? SE : 0);
function loadSet(key) {
  const meta = JSON.parse(readFileSync(join(DEFAULT_RAW_DIR, key, 'meta.json'), 'utf8'));
  const byMask = new Map();
  for (const t of meta.tiles) {
    const m = cornerMask(t.corners);
    if (byMask.has(m)) continue;
    byMask.set(m, { codes: toCodes(readPng(join(DEFAULT_RAW_DIR, key, `tile_${String(t.index).padStart(2, '0')}.png`))), corners: t.corners, src: `${key}/tile_${String(t.index).padStart(2, '0')}.png` });
  }
  for (let m = 0; m < 16; m++) if (!byMask.has(m)) throw new Error(`${key}: missing mask ${m}`);
  return byMask;
}

/** Chebyshev distance (capped) from each pixel to the nearest pixel failing `keep`, clamping at tile edges. */
function distTo(t, keep, cap = 4) {
  const d = new Uint8Array(T * T);
  for (let y = 0; y < T; y++) for (let x = 0; x < T; x++) {
    if (!keep(t[y * T + x])) continue;
    let k = 1;
    for (; k < cap; k++) {
      let hit = false;
      for (let dy = -k; dy <= k && !hit; dy++) for (let dx = -k; dx <= k && !hit; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== k) continue;
        const X = x + dx, Y = y + dy;
        if (!inT(X, Y)) continue; // outside: assume the neighbour continues the same material
        if (!keep(t[Y * T + X])) hit = true;
      }
      if (hit) break;
    }
    d[y * T + x] = k;
  }
  return d;
}

/** Sand region keeps the coded reference sand pixel-for-pixel (world-periodic, so every tile meets seamlessly). */
function resand(t, isSandPx) {
  const s = sand(0);
  for (let i = 0; i < T * T; i++) if (isSandPx(t[i])) t[i] = s[i];
}

/** Hard cast shadow from an upper material onto `lower` pixels: lower pixels with upper `k` px up-left (k <= reach)
 *  take `shade` (`deepShade` for k <= deep). Outside the tile the edge pixel stands in for the seamless neighbour. */
function castShadow(t, isUpper, reach, { isLower = (c) => SAND_CODES.has(c), shade = C.SD, deep = 0, deepShade = C.SD2 } = {}) {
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

// Calm rock-top slabs: R3 base, short angular R2 fractures with an R4 lit lip on their lower-right wall.
const ROCK_CRACKS = [
  [[3, 3], [4, 3], [5, 4], [6, 5]],
  [[11, 10], [12, 10], [13, 11]],
  [[6, 12], [7, 12]],
];
function rockTop(shift = 0) {
  const t = tile(C.R3);
  for (const crack of ROCK_CRACKS) for (const [x, y] of crack) t[at(x + shift * 7, y + shift * 5)] = C.R2;
  for (const crack of ROCK_CRACKS) for (const [x0, y0] of crack) {
    const x = x0 + shift * 7, y = y0 + shift * 5;
    for (const [dx, dy] of [[0, 1]]) if (t[at(x + dx, y + dy)] === C.R3) t[at(x + dx, y + dy)] = C.R4;
  }
  return t;
}

// ── 2. Per-pair clean-up of the PixelLab Wang sets ────────────────────────────────────────────────────────────────
const isRock = (c) => c >= C.R0 && c <= C.R4;
/**
 * Rock outcrop (upper) over `lower`: the PixelLab silhouette is kept; the interior (>= 3 px in) becomes the calm slab
 * texture, north/west rims light up (R4), south faces become a 3 px stepped cliff (R1, R0 foot), east faces R2, and a
 * 5 px hard shadow is cast down-right onto the lower ground. `high` builds the rock -> high-rock terrace set: the
 * lower level is rock top and the shadow falls on it in R1.
 */
/** Sand-coloured pixels reachable (4-connected) from the tile's lower corners; the rest are rock highlights. */
function trueSand(t, mask) {
  const isS = (c) => SAND_CODES.has(c) || c === C.SD || c === C.SD2;
  const seen = new Uint8Array(T * T);
  const stack = [];
  for (const [bit, x, y] of [[NW, 0, 0], [NE, T - 1, 0], [SW, 0, T - 1], [SE, T - 1, T - 1]]) {
    if (mask & bit) continue;
    // seed every sand-coloured pixel within 3 px of a lower corner
    for (let dy = 0; dy < 4; dy++) for (let dx = 0; dx < 4; dx++) {
      const X = x === 0 ? dx : x - dx, Y = y === 0 ? dy : y - dy;
      if (isS(t[Y * T + X]) && !seen[Y * T + X]) { seen[Y * T + X] = 1; stack.push(Y * T + X); }
    }
  }
  while (stack.length) {
    const i = stack.pop(), x = i % T, y = (i / T) | 0;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const X = x + dx, Y = y + dy;
      if (!inT(X, Y)) continue;
      const j = Y * T + X;
      if (!seen[j] && isS(t[j])) { seen[j] = 1; stack.push(j); }
    }
  }
  return seen;
}
function cleanRock(t, mask, high = false) {
  const sandMask = trueSand(t, mask);
  for (let i = 0; i < T * T; i++) {
    if (sandMask[i]) t[i] = C.S1;
    else if (!isRock(t[i])) t[i] = C.R4; // PixelLab used sand tones as rock rim highlights
  }
  resand(t, (c) => SAND_CODES.has(c));
  const d = distTo(t, isRock, 4);
  const top = rockTop();
  const src = t.slice();
  const low = (x, y) => SAND_CODES.has(px(src, x, y));
  for (let y = 0; y < T; y++) for (let x = 0; x < T; x++) {
    const i = y * T + x;
    if (!isRock(src[i])) continue;
    if (low(x, y + 1)) t[i] = C.R0;
    else if (low(x, y + 2) || low(x, y + 3)) t[i] = C.R1;
    else if (low(x + 1, y) || low(x + 1, y + 1)) t[i] = C.R2;
    else if (low(x - 1, y) || low(x, y - 1)) t[i] = C.R4;
    else if (d[i] >= 2) t[i] = top[i];
    else t[i] = C.R3;
  }
  if (high) {
    // lower level: rock top; the cliff shadow falls on it in R1 / R0
    const lowTop = rockTop(1);
    const isLow = (c) => SAND_CODES.has(c);
    if (mask !== 15) castShadow(t, isRock, 5, { isLower: isLow, shade: C.R1, deep: 1, deepShade: C.R0 });
    for (let i = 0; i < T * T; i++) if (isLow(t[i])) t[i] = lowTop[i];
    return t;
  }
  if (mask !== 15) castShadow(t, isRock, 5, { shade: C.SD2 });
  return t;
}
const cleanHighRock = (t, mask) => cleanRock(t, mask, true);
function cleanClay(t) {
  // PixelLab painted the plates with the sand-shadow colours: remap by role inside the clay region
  const map = { [C.SD]: C.C1, [C.SD2]: C.C0, [C.C1]: C.C2, [C.C0]: C.C0, [C.C2]: C.C2 };
  for (let i = 0; i < T * T; i++) if (map[t[i]] !== undefined) t[i] = map[t[i]];
  resand(t, (c) => SAND_CODES.has(c));
  return t;
}
function cleanDirt(t) {
  const map = { [C.SD2]: C.D1, [C.SD]: C.D0, [C.D1]: C.D1, [C.D0]: C.D0, [C.D2]: C.D2 };
  for (let i = 0; i < T * T; i++) if (map[t[i]] !== undefined) t[i] = map[t[i]];
  resand(t, (c) => SAND_CODES.has(c));
  // flatten: isolated D0 specks inside the track become base
  for (let y = 0; y < T; y++) for (let x = 0; x < T; x++) {
    const i = y * T + x;
    if (t[i] !== C.D0) continue;
    let n = 0;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (inT(x + dx, y + dy) && t[(y + dy) * T + x + dx] === C.D0) n++;
    if (n === 0 && hash01(x, y, 5) < 0.6) t[i] = C.D1;
  }
  return t;
}
const isBush = (c) => (c >= C.V0 && c <= C.V3) || c === C.K;
function cleanScrub(t) {
  // selective outline: black on a bush's lit (north/west) side lifts to the darkest green
  const src = t.slice();
  for (let y = 0; y < T; y++) for (let x = 0; x < T; x++) {
    const i = y * T + x;
    if (src[i] !== C.K) continue;
    const litOpen = !isBush(px(src, x - 1, y)) || !isBush(px(src, x, y - 1));
    const shadeOpen = !isBush(px(src, x + 1, y)) || !isBush(px(src, x, y + 1));
    if (litOpen && !shadeOpen) t[i] = C.V1;
  }
  resand(t, (c) => SAND_CODES.has(c));
  return t;
}

// ── 3. Coded Wang sets for hard surfaces ──────────────────────────────────────────────────────────────────────────
/** Distance (Chebyshev, capped) from an upper pixel to the nearest lower pixel and the side it lies on. */
function edgeInfo(mask, x, y, max, r) {
  let best = 99, sx = 0, sy = 0;
  for (let dy = -max; dy <= max; dy++) for (let dx = -max; dx <= max; dx++) {
    if (quadUpper(mask, x + dx, y + dy, r)) continue;
    const dd = Math.max(Math.abs(dx), Math.abs(dy));
    if (dd < best || (dd === best && dx + dy > sx + sy)) { best = dd; sx = dx; sy = dy; }
  }
  return { d: best, sx, sy };
}
// Drift tongues: [along-edge start, length along edge, depth into the hard surface]. They never touch a tile edge, so
// every tile stays seamless with its neighbours.
const DRIFTS = [[2, 4, 2], [9, 3, 1], [12, 2, 2]];
/** Sand (lower) / hard surface (upper). `kind`: 'tarmac' (flush, dust band, drift tongues) or 'concrete' (raised
 *  slab: lit kerb north/west, dark kerb south/east, 1 px shadow on the sand, drift tongues). */
function sandHard(mask, kind) {
  const t = sand(0);
  const surf = kind === 'tarmac' ? tarmac(0) : concrete(0, false, false);
  const r = kind === 'tarmac' ? 2 : 3;
  for (let y = 0; y < T; y++) for (let x = 0; x < T; x++) {
    const i = y * T + x;
    if (quadUpper(mask, x, y, r)) {
      const { d, sx, sy } = edgeInfo(mask, x, y, 2, r);
      if (kind === 'tarmac') t[i] = d === 1 ? C.T3 : surf[i];
      else t[i] = d === 1 ? (sx + sy > 0 ? C.K0 : C.K2) : surf[i];
    } else if (kind === 'concrete' && (quadUpper(mask, x - 1, y - 1, r) || quadUpper(mask, x - 2, y - 2, r))) {
      t[i] = C.SD;
    }
  }
  // drift tongues of sand reaching over the edge, along each straight boundary segment
  const up = (x, y) => quadUpper(mask, x, y, r);
  for (const [a, len, depth] of DRIFTS) {
    for (let k = 0; k < len; k++) {
      const u = a + k;
      const dep = k === 0 || k === len - 1 ? Math.max(1, depth - 1) : depth;
      // horizontal boundaries (sand above or below the surface)
      for (let y = 1; y < T - 1; y++) {
        if (up(u, y) && !up(u, y - 1)) for (let j = 0; j < dep; j++) if (up(u, y + j)) t[at(u, y + j)] = j === dep - 1 ? C.S0 : C.S1;
        if (up(u, y) && !up(u, y + 1)) for (let j = 0; j < dep; j++) if (up(u, y - j)) t[at(u, y - j)] = j === dep - 1 ? C.S0 : C.S1;
      }
      // vertical boundaries
      for (let x = 1; x < T - 1; x++) {
        if (up(x, u) && !up(x - 1, u)) for (let j = 0; j < dep; j++) if (up(x + j, u)) t[at(x + j, u)] = j === dep - 1 ? C.S0 : C.S1;
        if (up(x, u) && !up(x + 1, u)) for (let j = 0; j < dep; j++) if (up(x - j, u)) t[at(x - j, u)] = j === dep - 1 ? C.S0 : C.S1;
      }
    }
  }
  return t;
}
/** Tarmac (lower) / concrete apron (upper), flush: concrete edge joint K0, tarmac edge T1. */
function tarmacConcrete(mask) {
  const t = tarmac(0);
  const slab = concrete(0, false, false);
  for (let y = 0; y < T; y++) for (let x = 0; x < T; x++) {
    const i = y * T + x;
    if (quadUpper(mask, x, y, 1)) t[i] = edgeInfo(mask, x, y, 1, 1).d === 1 ? C.K0 : slab[i];
    else if (quadUpper(mask, x - 1, y, 1) || quadUpper(mask, x + 1, y, 1) || quadUpper(mask, x, y - 1, 1) || quadUpper(mask, x, y + 1, 1)) t[i] = C.T1;
  }
  return t;
}

// ── 4. Coded markings and details (exact geometry) ────────────────────────────────────────────────────────────────
function paint(t, x0, y0, x1, y1, c) { for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if (inT(x, y)) t[y * T + x] = c; }
/** Worn paint: a few deterministic pixels of a painted area show the surface through. */
function wear(t, under, salt, rate = 0.08) {
  for (let i = 0; i < T * T; i++) if ((t[i] === C.PW || t[i] === C.PY) && hash01(i, salt, 9) < rate) t[i] = under;
  return t;
}
function markings() {
  const out = [];
  const add = (id, material, t, note) => out.push({ id, material, t, note });
  let t;
  // runway (tarmac): centreline dash (16 on / 16 off), edge lines, threshold piano keys, aiming blocks, chevrons, crater
  t = tarmac(1); paint(t, 7, 2, 8, 13, C.PW); add('rwy_centre_dash', 'runway', wear(t, C.T3, 1), 'centreline dash, alternate with plain tarmac');
  t = tarmac(2); paint(t, 2, 0, 3, 15, C.PW); add('rwy_edge_w', 'runway', wear(t, C.T3, 2, 0.05), 'west edge line (2 px, 2 px in)');
  t = tarmac(0); paint(t, 12, 0, 13, 15, C.PW); add('rwy_edge_e', 'runway', wear(t, C.T3, 3, 0.05), 'east edge line');
  t = tarmac(1); paint(t, 1, 1, 3, 14, C.PW); paint(t, 9, 1, 11, 14, C.PW); add('rwy_threshold', 'runway', wear(t, C.T3, 4), 'threshold piano keys, 8 px period');
  t = tarmac(2); paint(t, 2, 0, 13, 15, C.PW); add('rwy_aim', 'runway', wear(t, C.T3, 5, 0.06), 'aiming-point block (2 tiles tall)');
  t = tarmac(0);
  for (let y = 0; y < T; y++) for (let x = 0; x < T; x++) { const v = (y - Math.abs(x - 7.5) + 64) % 8; if (v < 2.5) t[y * T + x] = C.PY; }
  add('rwy_chevron', 'runway', wear(t, C.T2, 6, 0.06), 'blast-pad chevrons pointing down-runway');
  t = tarmac(1); paint(t, 0, 0, 15, 1, C.PW); paint(t, 0, 3, 15, 4, C.PW); add('rwy_bar', 'runway', wear(t, C.T3, 7), 'runway end bars');
  // taxiway: yellow centreline (1 px with a dark border for crispness), edge pair, hold-short
  t = tarmac(0); paint(t, 7, 0, 8, 15, C.PY); add('twy_centre_v', 'taxiway', t, 'taxiway centreline N-S');
  t = tarmac(1); paint(t, 0, 7, 15, 8, C.PY); add('twy_centre_h', 'taxiway', t, 'taxiway centreline E-W');
  t = tarmac(2);
  for (let y = 0; y < T; y++) for (let x = 0; x < T; x++) { const d = Math.hypot(x + 0.5, y + 0.5 - 16); if (d >= 7.2 && d < 9.2) t[y * T + x] = C.PY; }
  add('twy_centre_ne', 'taxiway', t, 'centreline curve joining north and east tile-edge midpoints (rotate/flip for others)');
  t = tarmac(0); paint(t, 1, 0, 1, 15, C.PY); paint(t, 3, 0, 3, 15, C.PY); add('twy_edge_w', 'taxiway', t, 'taxiway double edge line, west');
  t = tarmac(1); paint(t, 0, 2, 15, 3, C.PY); paint(t, 0, 5, 15, 6, C.PY);
  for (let x = 0; x < T; x++) if (x % 4 < 2) { t[9 * T + x] = C.PY; t[12 * T + x] = C.PY; }
  add('twy_hold_short', 'taxiway', t, 'hold-short bars (2 solid, 2 dashed)');
  // crater on the bombed runway gap: 2 x 2 tiles
  const crater = new Uint8Array(32 * 32);
  for (let y = 0; y < 32; y++) for (let x = 0; x < 32; x++) {
    const base = tarmac((x >> 4) + (y >> 4))[(y & 15) * T + (x & 15)];
    const d = Math.hypot(x - 15.5, (y - 15.5) * 1.1) + (hash01(Math.round(Math.atan2(y - 15.5, x - 15.5) * 4), 0, 11) - 0.5) * 2.2;
    const lit = (x - 15.5) + (y - 15.5) > 0; // inner wall facing the top-left light is the lower-right wall
    let c = base;
    if (d < 8.5) c = d < 4.5 ? C.R0 : lit ? C.D1 : C.D0;
    else if (d < 10.5) c = lit ? C.D2 : C.T0;
    else if (d < 13) c = hash01(x, y, 12) < 0.5 ? (hash01(x, y, 13) < 0.55 ? C.D1 : C.T1) : base;
    else if (d < 15.5 && hash01(x, y, 14) < 0.14) c = C.T1;
    crater[y * 32 + x] = c;
  }
  for (const [qx, qy, q] of [[0, 0, 'nw'], [1, 0, 'ne'], [0, 1, 'sw'], [1, 1, 'se']]) {
    t = tile(0);
    for (let y = 0; y < T; y++) for (let x = 0; x < T; x++) t[y * T + x] = crater[(qy * 16 + y) * 32 + qx * 16 + x];
    add(`rwy_crater_${q}`, 'runway', t, 'bomb crater with ejecta, 2 x 2 tiles');
  }
  t = tarmac(2); paint(t, 3, 4, 11, 10, C.T1); for (let x = 3; x <= 11; x++) t[11 * T + x] = C.T0; for (let y = 4; y <= 10; y++) t[y * T + 12] = C.T0;
  add('tarmac_patch', 'tarmac', t, 'square repair patch');
  // apron (concrete): stand lead-in line + stop bar, slab variants, red/white kerb
  t = concrete(1, true, false); paint(t, 7, 0, 8, 11, C.PY); paint(t, 3, 12, 12, 13, C.PY); add('apron_stand', 'concrete', t, 'parking stand: lead-in line and stop bar');
  t = concrete(2, true, false); paint(t, 7, 0, 8, 15, C.PY); add('apron_lead', 'concrete', t, 'apron lead-in line');
  t = concrete(0, false, false);
  for (let x = 0; x < T; x++) for (let y = 0; y < 3; y++) t[y * T + x] = y === 2 ? C.K0 : (x >> 2) % 2 === 0 ? C.PR : C.PW;
  add('kerb_n', 'concrete', t, 'red/white kerb on the north edge (flip for south)');
  t = concrete(0, false, false);
  for (let y = 0; y < T; y++) for (let x = 0; x < 3; x++) t[y * T + x] = x === 2 ? C.K0 : (y >> 2) % 2 === 0 ? C.PR : C.PW;
  add('kerb_w', 'concrete', t, 'red/white kerb on the west edge (flip for east)');
  return out;
}

// ── 5. Assemble ───────────────────────────────────────────────────────────────────────────────────────────────────
const PIXELLAB_SETS = [
  { key: 'k1_ts_sand_rock', pair: 'sand_rock', upper: 'rock', clean: cleanRock, base: 'rock' },
  { key: 'k1_ts_sand_rock', pair: 'rock_highrock', upper: 'highrock', clean: cleanHighRock, base: null, note: 'terrace step: rock (lower) -> higher rock (upper), PixelLab sand_rock silhouettes re-based on rock' },
  { key: 'k1_ts_sand_clay', pair: 'sand_cracked_earth', upper: 'cracked_earth', clean: cleanClay, base: 'cracked_earth' },
  { key: 'k1_ts_sand_scrub', pair: 'sand_scrub', upper: 'scrub', clean: cleanScrub, base: 'scrub' },
  { key: 'k1_ts_sand_dirt', pair: 'sand_dirt', upper: 'dirt', clean: cleanDirt, base: 'dirt' },
];

function metricsOf(t) {
  const uniq = new Set(t);
  let magenta = 0;
  for (const c of t) if (c && isForbiddenMagenta(...RGB[c])) magenta++;
  return { uniqueColors: uniq.size, forbiddenMagenta: magenta };
}

export function collectKit() {
  const entries = [];
  const push = (e) => entries.push({ ...e, metrics: metricsOf(e.t) });
  // bases: sand x4 (v0 = the PixelLab sand, identical to the reference tile it was linked by), organic uppers
  for (let v = 0; v < 4; v++) push({ id: `sand_v${v}`, material: 'sand', variant: v, kind: 'base', t: sand(v), rawSource: v === 0 ? 'k1_ts_sand_rock/tile (mask 0) == coded:sand(0)' : `coded:sand(${v})` });
  const sets = PIXELLAB_SETS.map((s) => ({ ...s, tiles: loadSet(s.key) }));
  for (const s of sets) {
    if (!s.base) continue;
    const full = s.tiles.get(15);
    push({ id: `${s.base}_v0`, material: s.base, variant: 0, kind: 'base', t: s.clean(full.codes.slice(), 15), rawSource: full.src });
  }
  // second rock variant: the flat calm slab texture alone
  push({ id: 'rock_v1', material: 'rock', variant: 1, kind: 'base', t: rockTop(), rawSource: 'coded:rockTop' });
  for (let v = 0; v < 3; v++) push({ id: `tarmac_v${v}`, material: 'tarmac', variant: v, kind: 'base', t: tarmac(v), rawSource: `coded:tarmac(${v})` });
  for (let v = 0; v < 4; v++) push({ id: `concrete_v${v}`, material: 'concrete', variant: v, kind: 'base', t: concrete(v, v % 2 === 0, v < 2), rawSource: `coded:concrete(${v})`, note: 'joint on west edge when variant is even, north edge when variant < 2 (32 px panels)' });
  // Wang corner sets (mask order 0..15)
  const corners = (m) => ({ NW: m & NW ? 'upper' : 'lower', NE: m & NE ? 'upper' : 'lower', SW: m & SW ? 'upper' : 'lower', SE: m & SE ? 'upper' : 'lower' });
  for (const s of sets) {
    for (let m = 0; m < 16; m++) {
      const src = s.tiles.get(m);
      push({ id: `wang_${s.pair}_m${String(m).padStart(2, '0')}`, material: s.pair, variant: m, kind: 'transition', transitionPair: s.pair, maskBits: m, corners: src.corners, t: s.clean(src.codes.slice(), m), rawSource: src.src });
    }
  }
  for (const [pair, fn] of [['sand_tarmac', (m) => sandHard(m, 'tarmac')], ['sand_concrete', (m) => sandHard(m, 'concrete')], ['tarmac_concrete', tarmacConcrete]]) {
    for (let m = 0; m < 16; m++) push({ id: `wang_${pair}_m${String(m).padStart(2, '0')}`, material: pair, variant: m, kind: 'transition', transitionPair: pair, maskBits: m, corners: corners(m), t: fn(m), rawSource: `coded:${pair}` });
  }
  for (const mk of markings()) push({ id: mk.id, material: mk.material, variant: 0, kind: 'marking', t: mk.t, rawSource: 'coded:markings', note: mk.note });
  return entries;
}

export async function buildKit({ previewDir = null } = {}) {
  const entries = collectKit();
  const cols = 16;
  const rows = Math.ceil(entries.length / cols);
  const W = cols * T, H = rows * T;
  const codes = new Uint8Array(W * H);
  const tiles = entries.map((e, index) => {
    const x = (index % cols) * T, y = Math.floor(index / cols) * T;
    for (let r = 0; r < T; r++) codes.set(e.t.subarray(r * T, r * T + T), (y + r) * W + x);
    return {
      index, id: e.id, x, y, w: T, h: T,
      material: e.material, variant: e.variant, kind: e.kind,
      transitionPair: e.transitionPair ?? null, maskBits: e.maskBits ?? null, corners: e.corners ?? null,
      rawSource: e.rawSource, ...(e.note ? { note: e.note } : {}), metrics: e.metrics,
    };
  });
  const dir = join(ROOT, 'assets/tiles/classic_s1');
  mkdirSync(dir, { recursive: true });
  const img = codesToImage(codes, W, H);
  writePng(join(dir, 'kit.png'), img);
  const json = {
    version: 1,
    stage: 'classic_s1',
    generator: GENERATOR,
    palette: 'assets/palettes/classic_s1.json',
    image: 'kit.png',
    tileSize: T,
    pixelScale: 1,
    sheetCols: cols,
    tileCount: tiles.length,
    wangBits: { NW, NE, SW, SE, note: 'a set bit = that corner holds the pair upper material; sand is the lower material of every sand_* pair, tarmac the lower of tarmac_concrete' },
    rules: [
      'Dual grid: one material per lattice vertex; a tile takes the Wang tile of the pair formed by its corner materials (pairs: sand_rock, rock_highrock, sand_cracked_earth, sand_scrub, sand_dirt, sand_tarmac, sand_concrete, tarmac_concrete). Uniform tiles use a base tile of that material (highrock uses the rock bases); pick sand/rock/tarmac variants by position hash, concrete variant = (col & 1) + 2 * (row & 1) so 32 px panel joints line up.',
      'Keep at most two materials per tile, except sand + tarmac + concrete: draw wang_tarmac_concrete (concrete corners set, sand corners treated as tarmac), then overlay the sand pixels (desert S0..S2) of wang_sand_tarmac (every non-sand corner set).',
      'highrock vertices must be surrounded by rock (a terrace sits on a plateau). Cliff shadows are baked into the Wang tiles (5 px, lower-right).',
      'Markings (kind "marking") are overlays drawn in place of the tarmac/concrete tile at that position; rwy_crater_* is a 2 x 2 block; twy_centre_ne turns north->east (mirror for the other turns).',
    ],
    sources: ['PixelLab create-tileset pro (k1_ts_*: sand_rock, sand_clay, sand_scrub, sand_dirt), linked by the coded sand reference tile, palette-locked and flattened', 'coded exact geometry (tools/artgen/stages/classic_s1.mjs): sand variants, tarmac, concrete, hard-surface Wang sets, markings'],
    tiles,
  };
  writeFileSync(join(dir, 'kit.json'), `${JSON.stringify(json, null, 1)}\n`);
  console.log(`kit: ${tiles.length} tiles, ${W}x${H}`);
  if (previewDir) { mkdirSync(previewDir, { recursive: true }); writePng(join(previewDir, 'kit-4x.png'), scaleNearest(img, 4)); }
  return { entries, img };
}
export { existsSync };
