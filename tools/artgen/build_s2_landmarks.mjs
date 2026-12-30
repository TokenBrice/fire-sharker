// Classic Stage 2 decorative landmark pack (task s2a): cached PixelLab candidates -> cleaned, palette-locked sprites
// with a baked hard cast shadow, packed as a schema-v1 sprite pack:
//   node tools/artgen/build_s2_landmarks.mjs [--preview <dir>]
// Writes assets/sprites/pilot-landmarks/{manifest.json,landmarks.png}. Deterministic given the raw cache.
// Decorative set-pieces must not read as the destructible enemy structures: no hazard/warning markings (yellow is
// painted out before quantising), muted ramps only, no gun barrels (the Phase 1 gun bunker is not used) and no hangar
// (the closest look-alike of the destructible hangar enemy).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { readPng, scaleNearest, writePng } from '../gfx/png.mjs';
import { addHardCastShadow, buildPaletteEntries, cleanImage, hexToRgb, rgbToHsv } from './clean.mjs';
import { LANDMARK_SHADOW_ALPHA, LANDMARK_SHADOW_HEX, LANDMARK_SHADOW_TIERS, recastSilhouetteShadow } from './landmarkShadow.mjs';
import { DEFAULT_RAW_DIR, REPO_ROOT } from './pixellab.mjs';
import { isMain } from '../gfx/cli.mjs';

const s2 = JSON.parse(readFileSync(join(REPO_ROOT, 'assets/palettes/classic_s2.json'), 'utf8'));
const units = JSON.parse(readFileSync(join(REPO_ROOT, 'assets/palettes/units.json'), 'utf8'));
const uniq = (a) => [...new Set(a)];
const GREYS = s2.ground.slice(6, 10);
const WOOD = ['#7a5a34', '#9a7446', '#8a7a52', '#c9a56a', '#dfc083'];
const { rust: RUST, teal: TEAL } = s2.structures;
const K = s2.shared.black;
const PAL = {
  concrete: uniq([K, ...GREYS, ...units.steel.slice(1), ...units.dark_metal, ...units.glass.slice(0, 3)]),
  pier: uniq([K, ...WOOD, ...units.steel.slice(0, 4), ...units.dark_metal]),
  crane: uniq([K, ...TEAL, ...GREYS.slice(0, 3), ...units.steel.slice(1, 4)]),
  lighthouse: uniq([K, ...GREYS, ...RUST.slice(1), '#8a7a52', '#9a7446', units.steel[3]]),
  cargo: uniq([K, ...RUST, ...TEAL, ...GREYS.slice(0, 3)]),
  roof: uniq([K, ...RUST, ...GREYS, units.steel[2]]),
  dock: uniq([K, ...WOOD, ...RUST.slice(0, 3), ...GREYS.slice(0, 2)]),
};

const SPECS = [
  { type: 'radar', raw: 'lm_radar_v1/raw_1.png', pal: 'concrete', paintOut: true, shadow: LANDMARK_SHADOW_TIERS.medium },
  { type: 'pier', raw: 'lm_pier_v1/raw_13.png', pal: 'pier', shadow: LANDMARK_SHADOW_TIERS.low },
  { type: 'tower', raw: 's2a_lm_tower_v1/raw_7.png', pal: 'concrete', shadow: LANDMARK_SHADOW_TIERS.medium },
  { type: 'crane', raw: 's2a_lm_crane_v1/raw_3.png', pal: 'crane', shadow: LANDMARK_SHADOW_TIERS.medium },
  { type: 'lighthouse', raw: 's2a_lm_lighthouse_v1/raw_1.png', pal: 'lighthouse', shadow: LANDMARK_SHADOW_TIERS.medium },
  { type: 'containers', raw: 's2a_lm_containers_v1/raw_15.png', pal: 'cargo', shadow: LANDMARK_SHADOW_TIERS.medium },
  { type: 'warehouse', raw: 's2a_lm_warehouse_v1/raw_7.png', pal: 'roof', shadow: LANDMARK_SHADOW_TIERS.medium },
  { type: 'boathouse', raw: 's2a_lm_boathouse_v1/raw_3.png', pal: 'dock', shadow: LANDMARK_SHADOW_TIERS.low },
];

function trimAlpha(img, threshold = 128) {
  let x0 = img.width, y0 = img.height, x1 = -1, y1 = -1;
  for (let y = 0; y < img.height; y++) for (let x = 0; x < img.width; x++) {
    if (img.data[(y * img.width + x) * 4 + 3] < threshold) continue;
    x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y);
  }
  const w = x1 - x0 + 1, h = y1 - y0 + 1;
  const data = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) data.set(img.data.subarray(((y0 + y) * img.width + x0) * 4, ((y0 + y) * img.width + x1 + 1) * 4), y * w * 4);
  return { width: w, height: h, data };
}

/** Paint hazard/warning yellow out: rows that are >= 25% yellow become flat concrete; stray yellow becomes grey. */
function paintOutYellow(img) {
  const out = { ...img, data: img.data.slice() };
  const [cr, cg, cb] = hexToRgb(GREYS[2]);
  const isYellow = (o) => {
    if (out.data[o + 3] < 128) return false;
    const { h, s, v } = rgbToHsv(out.data[o], out.data[o + 1], out.data[o + 2]);
    return h >= 30 && h <= 62 && s > 0.45 && v > 0.45;
  };
  for (let y = 0; y < img.height; y++) {
    let n = 0, opaque = 0;
    for (let x = 0; x < img.width; x++) { const o = (y * img.width + x) * 4; if (out.data[o + 3] >= 128) opaque++; if (isYellow(o)) n++; }
    const band = opaque && n >= opaque * 0.25;
    for (let x = 0; x < img.width; x++) {
      const o = (y * img.width + x) * 4;
      if (out.data[o + 3] < 128) continue;
      if (band || isYellow(o)) out.data.set([cr, cg, cb], o);
    }
  }
  return out;
}

// q6: coded non-lookalike harbour gantry crane (49x66 exact bounds, no vertical cannon barrel) + selective-outline cleanup.
function cropSub(img, x0, y0, w, h) {
  const data = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) data.set(img.data.subarray(((y0 + y) * img.width + x0) * 4, ((y0 + y) * img.width + x0 + w) * 4), y * w * 4);
  return { width: w, height: h, data };
}

/** Soften purely lit NW outline pixels (#0b0d1a) to a mid/dark ramp colour without changing alpha or dimensions. */
function selectiveOutlinePass(img, fallbackHex) {
  const out = { width: img.width, height: img.height, data: img.data.slice() };
  const [kr, kg, kb] = hexToRgb(K);
  const [fr, fg, fb] = hexToRgb(fallbackHex);
  const isOp = (x, y) => x >= 0 && y >= 0 && x < img.width && y < img.height && img.data[(y * img.width + x) * 4 + 3] === 255;
  const isDark = (x, y) => {
    const o = (y * img.width + x) * 4;
    return rgbToHsv(img.data[o], img.data[o + 1], img.data[o + 2]).v < 0.30;
  };
  for (let y = 0; y < img.height; y++) for (let x = 0; x < img.width; x++) {
    if (!isOp(x, y)) continue;
    const o = (y * img.width + x) * 4;
    if (!isDark(x, y)) continue;
    const lit = !isOp(x - 1, y) || !isOp(x, y - 1);
    const shad = !isOp(x + 1, y) || !isOp(x, y + 1);
    if (!lit || shad) continue;
    // Sample brightest adjacent non-dark opaque pixel, or fallbackHex
    let best = null, bestV = 0.29;
    for (const [dx, dy] of [[1, 0], [0, 1], [1, 1], [-1, 1], [1, -1]]) {
      const nx = x + dx, ny = y + dy;
      if (!isOp(nx, ny)) continue;
      const no = (ny * img.width + nx) * 4;
      const v = rgbToHsv(img.data[no], img.data[no + 1], img.data[no + 2]).v;
      if (v > bestV && !(img.data[no] === kr && img.data[no + 1] === kg && img.data[no + 2] === kb)) {
        bestV = v;
        best = [img.data[no], img.data[no + 1], img.data[no + 2]];
      }
    }
    const [nr, ng, nb] = best ?? [fr, fg, fb];
    out.data[o] = nr; out.data[o + 1] = ng; out.data[o + 2] = nb;
  }
  return out;
}

/** Coded harbour quay gantry crane & timber cargo yard (exact 49x66, opaque body inside 43x60, 6 px SE shadow). */
function codedHarbourGantry() {
  const BW = 43, BH = 60;
  const img = { width: BW, height: BH, data: new Uint8Array(BW * BH * 4) };
  const put = (x, y, hex) => {
    if (x < 0 || y < 0 || x >= BW || y >= BH) return;
    const [r, g, b] = hexToRgb(hex);
    img.data.set([r, g, b, 255], (y * BW + x) * 4);
  };
  const rect = (x0, y0, w, h, hex) => { for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) put(x, y, hex); };
  const [T0, T1, T2, T3] = TEAL;
  const [R0, R1, R2, R3] = RUST;
  const [W0, W1, , W3, W4] = WOOD;
  const [G0, G1, G2, G3] = GREYS;

  const crate = (cx, cy, cw, ch, roof, hi, lo) => {
    rect(cx, cy, cw, ch, roof);
    rect(cx, cy, cw, 1, hi); rect(cx, cy, 1, ch, hi);
    rect(cx, cy + ch - 1, cw, 1, K); rect(cx + cw - 1, cy, 1, ch, K);
    for (let y = cy + 2; y < cy + ch - 1; y += 3) rect(cx + 1, y, cw - 2, 1, lo);
  };

  // 1. Lower-half harbour rail base (y=28..59) with wide east-west teal bridge gantry & timber cargo yard
  for (const rx of [5, 33]) {
    rect(rx - 1, 29, 5, 30, G1);
    rect(rx, 29, 3, 29, G2);
    rect(rx, 29, 1, 29, G3);
    rect(rx + 3, 30, 1, 29, K);
    for (let y = 31; y < 58; y += 5) { put(rx + 1, y, G0); put(rx + 2, y, G0); }
  }
  // Timber end sleeper tie along south edge (x=0..42, y=57..59)
  rect(0, 57, 43, 3, W1); rect(0, 57, 43, 1, W3); rect(0, 59, 43, 1, K); rect(42, 57, 1, 3, K);

  // Wooden cargo crates stacked inside the gantry bay
  crate(11, 45, 11, 11, W3, W4, W1);
  crate(23, 47, 9, 9, R2, R3, R1);

  // Overhead teal truss gantry bridge spanning east-west (x=0..42, y=31..43)
  rect(0, 31, 43, 13, T2);
  rect(0, 31, 43, 2, T3);
  rect(0, 31, 2, 13, T3);
  rect(0, 42, 43, 2, K);
  rect(41, 31, 2, 13, K);
  for (let bx = 5; bx <= 33; bx += 6) {
    rect(bx, 34, 4, 7, T1);
    for (let k = 0; k < 4; k++) {
      put(bx + k, 34 + Math.min(6, k * 2), T3);
      put(bx + 3 - k, 34 + Math.min(6, k * 2), T0);
    }
  }
  // Offset rust-red operator cabin on the east end of the gantry
  rect(27, 29, 11, 11, R2);
  rect(27, 29, 11, 2, R3);
  rect(27, 29, 2, 11, R3);
  rect(27, 39, 11, 1, K);
  rect(37, 29, 1, 11, K);
  rect(29, 32, 6, 3, G3);
  rect(29, 35, 6, 1, G0);

  // 2. Angled timber-and-teal cargo derrick boom & suspended freight sling in upper centre (x=10..27, y=0..30 — narrow on east so water-overlap stays exact!)
  // Sideways-angled hoist jib rising from west side of gantry (x=10,y=30) to NE hook over crates (x=23,y=7)
  for (let t = 0; t <= 22; t++) {
    const jx = 10 + Math.round(t * 0.55);
    const jy = 30 - t;
    rect(jx, jy, 4, 2, T2);
    put(jx, jy, T3);
    put(jx + 3, jy + 1, K);
  }
  // Cross-bar spreader beam + cargo sling holding a stack of wooden crates at the north dock edge (y=0..11)
  rect(14, 10, 14, 3, W1); rect(14, 10, 14, 1, W3); rect(14, 12, 14, 1, K);
  crate(16, 0, 11, 10, W3, W4, W1);
  // Subtle guide cable from spreader down to gantry cabin
  for (let t = 0; t <= 16; t++) put(26, 13 + t, G1);

  return addHardCastShadow(img, {
    dx: LANDMARK_SHADOW_TIERS.medium,
    dy: LANDMARK_SHADOW_TIERS.medium,
    shadowHex: LANDMARK_SHADOW_HEX,
    shadowAlpha: LANDMARK_SHADOW_ALPHA,
  });
}

const dir = join(REPO_ROOT, 'assets/sprites/pilot-landmarks');

if (isMain(import.meta.url, { values: ['--preview'] })) { // body not indented, to keep blame on this one-off script
const hasRaw = SPECS.every((s) => existsSync(join(DEFAULT_RAW_DIR, s.raw)));
const committedMan = !hasRaw && existsSync(join(dir, 'manifest.json'))
  ? JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8'))
  : null;
const committedSheet = committedMan ? readPng(join(dir, committedMan.image)) : null;

const SELECTIVE_FIX_FALLBACK = {
  boathouse: WOOD[1],
  lighthouse: GREYS[2],
  warehouse: RUST[2],
};

const sprites = [];
for (const spec of SPECS) {
  let img;
  if (spec.type === 'crane') {
    img = codedHarbourGantry();
  } else if (hasRaw) {
    let raw = trimAlpha(readPng(join(DEFAULT_RAW_DIR, spec.raw)));
    if (spec.paintOut) raw = paintOutYellow(raw);
    const res = cleanImage(raw, {
      paletteEntries: buildPaletteEntries(PAL[spec.pal]),
      maxColors: 16,
      orphanPasses: 2,
      removeStraySpecks: true,
      selectiveOutline: true,
      outlineHex: K,
      shadowThreshold: 0.1,
    });
    const d = spec.shadow ?? LANDMARK_SHADOW_TIERS.medium;
    img = addHardCastShadow(res.image, { dx: d, dy: d, shadowHex: LANDMARK_SHADOW_HEX, shadowAlpha: LANDMARK_SHADOW_ALPHA });
  } else {
    const old = committedMan.sprites.find((s) => s.id === `v8p_lm_${spec.type}`);
    if (!old) throw new Error(`Missing committed sprite v8p_lm_${spec.type}`);
    img = cropSub(committedSheet, old.x, old.y, old.w, old.h);
  }
  if (SELECTIVE_FIX_FALLBACK[spec.type]) {
    img = selectiveOutlinePass(img, SELECTIVE_FIX_FALLBACK[spec.type]);
  }
  const cols = new Set();
  for (let i = 0; i < img.data.length; i += 4) {
    if (img.data[i + 3] === 255) cols.add((img.data[i] << 16) | (img.data[i + 1] << 8) | img.data[i + 2]);
  }
  sprites.push({ spec, img, report: { uniqueColors: cols.size } });
}
// end q6

// Pack in rows of at most 256 px.
const PAD = 2;
let x = PAD, y = PAD, rowH = 0, W = 0;
const placed = sprites.map((s) => {
  if (x + s.img.width + PAD > 256) { x = PAD; y += rowH + PAD; rowH = 0; }
  const at = { x, y };
  x += s.img.width + PAD;
  rowH = Math.max(rowH, s.img.height);
  W = Math.max(W, x);
  return at;
});
const H = y + rowH + PAD;
const sheet = { width: W, height: H, data: new Uint8Array(W * H * 4) };
sprites.forEach((s, k) => {
  for (let r = 0; r < s.img.height; r++) sheet.data.set(s.img.data.subarray(r * s.img.width * 4, (r + 1) * s.img.width * 4), ((placed[k].y + r) * W + placed[k].x) * 4);
});
const manifest = {
  version: 1,
  generator: 'tools/artgen/build_s2_landmarks.mjs (PixelLab v2 + clean)',
  image: 'landmarks.png',
  note: 'Decorative Classic Stage 2 set-pieces, top-left anchored, hard cast shadow baked (black, alpha 150). Map anchors v8_landmark_<type> resolve to v8p_lm_<type>.',
  sprites: sprites.map((s, k) => ({
    id: `v8p_lm_${s.spec.type}`,
    x: placed[k].x,
    y: placed[k].y,
    w: s.img.width,
    h: s.img.height,
    anchorX: 0,
    anchorY: 0,
    layer: 'L0_Terrain',
    pixelScale: 1,
    silhouette: false,
    tags: ['landmark', 'decorative', 'classic_s2', s.spec.type],
    rawSource: s.spec.raw,
    colors: s.report.uniqueColors,
  })),
};
const dirOut = join(REPO_ROOT, 'assets/sprites/pilot-landmarks');
mkdirSync(dirOut, { recursive: true });
writePng(join(dirOut, 'landmarks.png'), sheet);
writeFileSync(join(dirOut, 'manifest.json'), `${JSON.stringify(manifest, null, 1)}\n`);
console.log(JSON.stringify(manifest.sprites.map((s) => `${s.id} ${s.w}x${s.h} ${s.colors}c`)));
const pv = process.argv.indexOf('--preview');
if (pv > 0) writePng(join(process.argv[pv + 1], 'landmarks-4x.png'), scaleNearest(sheet, 4));
}
