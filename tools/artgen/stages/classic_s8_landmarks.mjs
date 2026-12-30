#!/usr/bin/env node
// Classic Stage 8 (Reef Armada) PixelLab decorative landmark pack builder (task p4):
//   node tools/artgen/stages/classic_s8_landmarks.mjs [--preview <dir>]
// Reads cached PixelLab raw candidates from agents/graphics-review/phase1/p1c/raw/p4,
// cleans and locks every sprite to <= 16 colours on assets/palettes/classic_s8.json,
// applies unified 45-deg lower-right hard cast shadows (#0b0d1a @ alpha 150 via landmarkShadow.mjs),
// and writes committed assets/sprites/classic_s8-landmarks/{landmarks.png,manifest.json}.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { encodePng, readPng, scaleNearest, writePng } from '../../gfx/png.mjs';
import { buildPaletteEntries, cleanImage, hexToRgb, isForbiddenMagenta } from '../clean.mjs';
import { LANDMARK_SHADOW_ALPHA, LANDMARK_SHADOW_HEX, LANDMARK_SHADOW_TIERS, recastSilhouetteShadow, trimAlpha } from '../landmarkShadow.mjs';
import { P4_RAW } from './classic_s8_pixellab.mjs';
import { isMain } from '../../gfx/cli.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const OUT = join(ROOT, 'assets/sprites/classic_s8-landmarks');
const P = JSON.parse(readFileSync(join(ROOT, 'assets/palettes/classic_s8.json'), 'utf8'));

const K = P.shared.black;
const FOAM = P.sea.slice(18, 20);
const ATOLL = P.sea.slice(23, 27);
const STEEL = P.ground.slice(6, 12);
const WOOD = P.ground.slice(12, 15);
const { red: RED, rust: RUST, teal: TEAL } = P.structures;

const LANDMARK_OK = new Set([
  K,
  ...P.sea,
  ...P.ground,
  ...Object.values(P.structures).flat(),
].map((h) => h.toLowerCase()));

const uniq = (a) => [...new Set(a)];

const SPECS = [
  {
    type: 'wreck_hulk',
    src: 'p4_s8_lm_wreck_hulk/raw_2.png',
    palette: uniq([K, ...RUST, RED[1], RED[2], STEEL[0], STEEL[1], P.sea[8], FOAM[0], FOAM[1]]),
    shadow: LANDMARK_SHADOW_TIERS.low,
    orphans: 1,
  },
  {
    type: 'wreck_funnel',
    src: 'p4_s8_lm_wreck_hulk/raw_6.png',
    palette: uniq([K, ...RUST, RED[1], RED[2], STEEL[0], STEEL[1], P.sea[8], FOAM[0], FOAM[1]]),
    shadow: LANDMARK_SHADOW_TIERS.low,
    orphans: 1,
  },
  {
    type: 'wreck_bow',
    src: 'p4_s8_lm_wreck_bow/raw_13.png',
    palette: uniq([K, ...RUST, RED[1], RED[2], STEEL[0], STEEL[1], STEEL[3], ATOLL[2], FOAM[0], FOAM[1]]),
    shadow: LANDMARK_SHADOW_TIERS.low,
    orphans: 1,
  },
  {
    type: 'fishing_nets',
    src: 'p4_s8_lm_fishing_nets/raw_1.png',
    palette: uniq([K, ...WOOD, ...RED, STEEL[0], STEEL[4], STEEL[5], TEAL[1], TEAL[2]]),
    shadow: LANDMARK_SHADOW_TIERS.minimal,
    orphans: 0,
  },
  {
    type: 'net_pens',
    src: 'p4_s8_lm_fishing_nets/raw_14.png',
    palette: uniq([K, ...WOOD, ...RED, STEEL[0], STEEL[4], STEEL[5], TEAL[1], TEAL[2]]),
    shadow: LANDMARK_SHADOW_TIERS.minimal,
    orphans: 0,
  },
  {
    type: 'floating_dock',
    src: 'p4_s8_lm_floating_dock/raw_0.png',
    palette: uniq([K, ...WOOD, STEEL[0], STEEL[1], STEEL[3], STEEL[4], STEEL[5], RED[1], RED[2]]),
    shadow: LANDMARK_SHADOW_TIERS.lowMed,
    orphans: 1,
  },
  {
    type: 'pontoon_slip',
    src: 'p4_s8_lm_floating_dock/raw_13.png',
    palette: uniq([K, ...WOOD, STEEL[0], STEEL[1], STEEL[3], STEEL[4], STEEL[5], RED[1], RED[2]]),
    shadow: LANDMARK_SHADOW_TIERS.lowMed,
    orphans: 1,
  },
  {
    type: 'sea_fort_crane',
    src: 'p4_s8_lm_sea_fort_crane/raw_5.png',
    palette: uniq([K, ...STEEL, ...WOOD, RED[1], RED[2], FOAM[1]]),
    shadow: LANDMARK_SHADOW_TIERS.medium,
    orphans: 1,
  },
  {
    type: 'sea_fort_oct',
    src: 'p4_s8_lm_sea_fort_crane/raw_7.png',
    palette: uniq([K, ...STEEL, ...WOOD, RED[1], RED[2], FOAM[1]]),
    shadow: LANDMARK_SHADOW_TIERS.medium,
    orphans: 1,
  },
  {
    type: 'buoy_beacon',
    src: 'p4_s8_lm_buoy_beacon/raw_5.png',
    palette: uniq([K, ...RED, STEEL[0], STEEL[1], STEEL[3], STEEL[4], STEEL[5], FOAM[0], FOAM[1], ATOLL[3]]),
    shadow: LANDMARK_SHADOW_TIERS.low,
    orphans: 0,
  },
];

// q6: coded non-lookalike timber & painted-white reef channel marker raft (exact 51x53 with 4 px shadow; no red target ring/mine!)
function codedChannelMarker() {
  const BW = 47, BH = 49;
  const img = { width: BW, height: BH, data: new Uint8Array(BW * BH * 4) };
  const put = (x, y, hex) => {
    if (x < 0 || y < 0 || x >= BW || y >= BH) return;
    const [r, g, b] = hexToRgb(hex);
    img.data.set([r, g, b, 255], (y * BW + x) * 4);
  };
  const rect = (x0, y0, w, h, hex) => { for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) put(x, y, hex); };
  const [W0, W1, W2] = WOOD;
  const [S0, S1, S2, S3, S4, S5] = STEEL;
  const [F0, F1] = FOAM;
  const SAND = ATOLL[2], SAND_HI = ATOLL[3];

  // 1. Subtle crescent foam wake on the NW wave-facing side of the timber float (natural maritime read)
  for (let y = 16; y <= 38; y++) for (let x = 10; x <= 38; x++) {
    const dx = (x - 24) / 14, dy = (y - 27) / 12;
    const d2 = dx * dx + dy * dy;
    if (d2 >= 0.72 && d2 <= 1.0 && (x < 28 || y < 28) && !(x <= 16 && y <= 16)) {
      if ((x + y * 2) % 3 !== 0) put(x, y, d2 > 0.88 ? F0 : F1);
    }
  }
  // 2. Asymmetric weathered timber floating pontoon raft (no radial mine arms, no bright red target ring!)
  rect(13, 16, 22, 21, W1);
  rect(13, 16, 22, 2, W2);
  rect(13, 16, 2, 21, W2);
  rect(13, 36, 22, 1, K);
  rect(34, 16, 1, 21, K);
  // Horizontal timber planks + weathered iron corner cleats
  for (let y = 19; y < 36; y += 3) rect(14, y, 20, 1, W0);
  rect(14, 17, 3, 3, S3); rect(31, 17, 3, 3, S1);
  rect(14, 33, 3, 3, S1); rect(31, 33, 3, 3, S0);
  // 3. White-and-slate slatted navigation daymark tower offset on the deck (square wooden pylon, pale cream lantern)
  rect(18, 19, 12, 12, S4);
  rect(18, 19, 12, 2, S5);
  rect(18, 19, 2, 12, S5);
  rect(18, 30, 12, 1, K);
  rect(29, 19, 1, 12, K);
  // Calm maritime slate-teal band (no enemy red!) + white lantern top
  rect(20, 22, 8, 6, TEAL[2]);
  rect(21, 23, 6, 4, SAND_HI);
  rect(22, 24, 3, 2, F1);
  // Wooden mooring lines & corner timber floats matching original 47x49 footprint (top y=0, right x=46 y=3..7, left x=0 y=34..38, bottom y=48 x=31..37)
  for (let t = 0; t <= 16; t++) { put(22, 16 - t, W2); put(23, 16 - t, W0); }
  rect(19, 0, 8, 5, W1); rect(19, 0, 8, 1, W2); rect(19, 4, 8, 1, K); rect(26, 0, 1, 5, K);
  // NE white/timber channel marker float (anchors x=46, y=3..7)
  for (let t = 0; t <= 14; t++) { put(34 + Math.round(t * 0.8), 18 - Math.round(t * 0.9), W2); put(34 + Math.round(t * 0.8), 19 - Math.round(t * 0.9), W0); }
  rect(40, 2, 7, 6, S4); rect(40, 2, 7, 1, F1); rect(40, 7, 7, 1, K); rect(46, 2, 1, 6, K);
  rect(42, 4, 3, 2, TEAL[2]);
  // SW timber fender float (anchors x=0, y=34..39)
  for (let t = 0; t <= 12; t++) { put(13 - t, 31 + Math.round(t * 0.5), W2); put(13 - t, 32 + Math.round(t * 0.5), W0); }
  rect(0, 34, 8, 5, W1); rect(0, 34, 8, 1, SAND); rect(0, 38, 8, 1, K); rect(7, 34, 1, 5, K);
  // SE small mooring float (anchors y=48, x=31..37) + east timber log float (anchors x=40..46, y=34..39)
  for (let t = 0; t <= 10; t++) { put(29 + Math.round(t * 0.5), 35 + t, W2); put(30 + Math.round(t * 0.5), 35 + t, W0); }
  rect(31, 44, 7, 5, S4); rect(31, 44, 7, 1, F1); rect(31, 48, 7, 1, K); rect(37, 44, 1, 5, K);
  for (let t = 0; t <= 9; t++) put(35 + t, 31 + Math.round(t * 0.5), W0);
  rect(40, 34, 7, 5, W1); rect(40, 34, 7, 1, W2); rect(40, 38, 7, 1, K); rect(46, 34, 1, 5, K);

  return recastSilhouetteShadow(img, LANDMARK_SHADOW_TIERS.low);
}

if (isMain(import.meta.url, { values: ['--preview'] })) { // body not indented, to keep blame on this one-off script
const hasRaw = SPECS.every((s) => existsSync(join(P4_RAW, s.src)));
const committedMan = !hasRaw && existsSync(join(OUT, 'manifest.json'))
  ? JSON.parse(readFileSync(join(OUT, 'manifest.json'), 'utf8'))
  : null;
const committedSheet = committedMan ? readPng(join(OUT, committedMan.image)) : null;

function cropSub(img, x0, y0, w, h) {
  const data = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) data.set(img.data.subarray(((y0 + y) * img.width + x0) * 4, ((y0 + y) * img.width + x0 + w) * 4), y * w * 4);
  return { width: w, height: h, data };
}

function cleanLandmark(spec) {
  let shadowed;
  if (spec.type === 'buoy_beacon') {
    shadowed = codedChannelMarker();
  } else if (hasRaw) {
    const rawImg = readPng(join(P4_RAW, spec.src));
    const trimmed = trimAlpha(rawImg);
    const palEntries = buildPaletteEntries(spec.palette);
    const res = cleanImage(trimmed, {
      targetW: trimmed.width,
      targetH: trimmed.height,
      paletteEntries: palEntries,
      seamless: false,
      seamBlendPx: 0,
      orphanPasses: spec.orphans,
      selectiveOutline: false,
    });
    shadowed = recastSilhouetteShadow(res.image, spec.shadow);
  } else {
    const old = committedMan.sprites.find((s) => s.id === `v8p_lm_s8_${spec.type}`);
    if (!old) throw new Error(`Missing committed sprite v8p_lm_s8_${spec.type}`);
    shadowed = cropSub(committedSheet, old.x, old.y, old.w, old.h);
  }
// end q6

  // Strict art-bible validation: <= 16 opaque colours, all on LANDMARK_OK, zero forbidden magenta,
  // shadow pixels strictly #0b0d1a @ alpha 150.
  const cols = new Set();
  let shadowPx = 0;
  for (let i = 0; i < shadowed.data.length; i += 4) {
    const a = shadowed.data[i + 3];
    if (a === 0) continue;
    const r = shadowed.data[i], g = shadowed.data[i + 1], b = shadowed.data[i + 2];
    const hex = `#${[r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
    if (a < 255) {
      if (hex !== LANDMARK_SHADOW_HEX || a !== LANDMARK_SHADOW_ALPHA) {
        throw new Error(`${spec.type}: unexpected shadow pixel ${hex}@${a}`);
      }
      shadowPx++;
      continue;
    }
    if (!LANDMARK_OK.has(hex)) throw new Error(`${spec.type}: off-palette colour ${hex}`);
    if (isForbiddenMagenta(r, g, b)) throw new Error(`${spec.type}: forbidden magenta ${hex}`);
    cols.add(hex);
  }
  if (cols.size > 16) throw new Error(`${spec.type}: ${cols.size} opaque colours > 16`);
  if (shadowPx <= 20) throw new Error(`${spec.type}: too few shadow pixels (${shadowPx})`);
  return { type: spec.type, img: shadowed, colors: cols.size, shadowPx };
}

const built = SPECS.map(cleanLandmark);

// Pack neatly with 2 px gutter
const GAP = 2;
const MAX_W = 360;
let cx = GAP, cy = GAP, rowH = 0;
const placed = built.map((b) => {
  if (cx + b.img.width + GAP > MAX_W) { cx = GAP; cy += rowH + GAP; rowH = 0; }
  const p = { ...b, x: cx, y: cy, w: b.img.width, h: b.img.height };
  cx += b.img.width + GAP;
  rowH = Math.max(rowH, b.img.height);
  return p;
});
const sheetW = Math.max(...placed.map((p) => p.x + p.w)) + GAP;
const sheetH = cy + rowH + GAP;
const sheet = { width: sheetW, height: sheetH, data: new Uint8Array(sheetW * sheetH * 4) };
for (const p of placed) {
  for (let y = 0; y < p.h; y++) {
    sheet.data.set(p.img.data.subarray(y * p.w * 4, (y + 1) * p.w * 4), ((p.y + y) * sheetW + p.x) * 4);
  }
}

mkdirSync(OUT, { recursive: true });
const pngBuf = encodePng(sheet);
writeFileSync(join(OUT, 'landmarks.png'), pngBuf);
const manifest = {
  version: 1,
  generator: 'tools/artgen/stages/classic_s8_landmarks.mjs (p4 PixelLab)',
  image: 'landmarks.png',
  imageSha256: createHash('sha256').update(pngBuf).digest('hex'),
  note: 'Decorative Classic Stage 8 (Reef Armada) PixelLab maritime set-pieces: half-submerged shipwrecks, fishing-net buoy fields, floating pontoon docks, crane sea-forts, reef channel beacons. Top-left anchored, hard cast shadow #0b0d1a @ 150.',
  sprites: placed.map((p) => ({
    id: `v8p_lm_s8_${p.type}`,
    x: p.x,
    y: p.y,
    w: p.w,
    h: p.h,
    anchorX: 0,
    anchorY: 0,
    layer: 'L0_Terrain',
    pixelScale: 1,
    silhouette: false,
    tags: ['landmark', 'decorative', 'classic_s8', p.type],
    colors: p.colors,
  })),
};
writeFileSync(join(OUT, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);

const args = process.argv.slice(2);
if (args.includes('--preview')) {
  const dir = resolve(args[args.indexOf('--preview') + 1]);
  mkdirSync(dir, { recursive: true });
  writePng(join(dir, 'classic_s8-landmarks-2x.png'), scaleNearest(sheet, 2));
}
console.log(`${manifest.sprites.length} Classic S8 landmarks -> ${OUT}/landmarks.png (${sheetW}x${sheetH})`);
for (const p of placed) console.log(`  v8p_lm_s8_${p.type}: ${p.w}x${p.h}, ${p.colors} cols, ${p.shadowPx} sh px`);
}
