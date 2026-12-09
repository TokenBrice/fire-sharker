#!/usr/bin/env node
// Classic Stage 8 (Reef Armada) PixelLab decorative landmark pack builder (task p4):
//   node tools/artgen/stages/classic_s8_landmarks.mjs [--preview <dir>]
// Reads cached PixelLab raw candidates from agents/graphics-review/phase1/p1c/raw/p4,
// cleans and locks every sprite to <= 16 colours on assets/palettes/classic_s8.json,
// applies unified 45-deg lower-right hard cast shadows (#0b0d1a @ alpha 150 via landmarkShadow.mjs),
// and writes committed assets/sprites/classic_s8-landmarks/{landmarks.png,manifest.json}.
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { encodePng, readPng, scaleNearest, writePng } from '../../gfx/png.mjs';
import { buildPaletteEntries, cleanImage, isForbiddenMagenta } from '../clean.mjs';
import { LANDMARK_SHADOW_ALPHA, LANDMARK_SHADOW_HEX, LANDMARK_SHADOW_TIERS, recastSilhouetteShadow, trimAlpha } from '../landmarkShadow.mjs';
import { P4_RAW } from './classic_s8_pixellab.mjs';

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

function cleanLandmark(spec) {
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
  const shadowed = recastSilhouetteShadow(res.image, spec.shadow);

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
