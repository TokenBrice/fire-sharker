#!/usr/bin/env node
// Classic Stage 7 (task t7) organic park grass <-> tree-canopy tile kit builder.
// Cleans & OKLab-palette-locks PixelLab `t7_ts_park_trees` (16-tile Wang corner set) strictly to
// `assets/palettes/classic_s7.json` park ramp (`GR0..GR4` + `#0b0d1a`) via `tools/artgen/clean.mjs`.
// Writes `assets/tiles/classic_s7/kit.{png,json}`. Deterministic.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { encodePng, readPng, scaleNearest, writePng } from '../../gfx/png.mjs';
import {
  analyzeImage,
  buildPaletteEntries,
  quantiseToPalette,
  removeOrphanPixels,
} from '../clean.mjs';
import { DEFAULT_RAW_DIR } from '../pixellab.mjs';
import { isMain } from '../../gfx/cli.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const PAL = JSON.parse(readFileSync(join(ROOT, 'assets/palettes/classic_s7.json'), 'utf8'));
const RAW = join(DEFAULT_RAW_DIR, 'q5/q5_s7_ts_park_canopy');
const OUT = join(ROOT, 'assets/tiles/classic_s7');

// Park turf + tree-canopy ramp from classic_s7.json (strictly on-palette!)
const GR = PAL.accents.slice(0, 5); // GR0..GR4
const K = PAL.shared.black;
// Deep lush park lawn uses GR0..GR3 (dark mass!); tree canopies use K + GR0..GR4
const GRASS_PAL = buildPaletteEntries([GR[0], GR[1], GR[2], GR[3]]);
const CANOPY_PAL = buildPaletteEntries([K, ...GR]);

if (isMain(import.meta.url, { values: ['--preview'] })) { // body not indented, to keep blame on this one-off script
const meta = JSON.parse(readFileSync(join(RAW, 'meta.json'), 'utf8'));
const bit = (v) => (v === 'upper' ? 1 : 0);

// Order all 16 tiles by Wang corner maskBits (NW=1 NE=2 SW=4 SE=8, 0..15)
const byMask = new Map();
for (const t of meta.tiles) {
  const c = t.corners;
  const mask = bit(c.NW) | (bit(c.NE) << 1) | (bit(c.SW) << 2) | (bit(c.SE) << 3);
  byMask.set(mask, t);
}
if (byMask.size !== 16) throw new Error(`expected 16 Wang tiles, got ${byMask.size}`);

const tiles = [];
const imgs = [];
for (let mask = 0; mask < 16; mask++) {
  const src = byMask.get(mask);
  const raw = readPng(src.file);
  const pal = mask === 0 ? GRASS_PAL : CANOPY_PAL;
  let img = quantiseToPalette(raw, pal, { lWeight: 1.25 });
  // Ensure 100% opaque
  for (let i = 3; i < img.data.length; i += 4) img.data[i] = 255;
  img = removeOrphanPixels(img, { wrap: mask === 0 || mask === 15, passes: 1 });
  const metrics = analyzeImage(img, pal, { wrap: mask === 0 || mask === 15 });
  const isBase = mask === 0 || mask === 15;
  const id = mask === 0
    ? 'park_grass_v0'
    : mask === 15
      ? 'park_trees_v0'
      : `wang_park_grass_park_trees_m${String(mask).padStart(2, '0')}`;
  imgs.push(img);
  tiles.push({
    index: mask,
    id,
    x: (mask % 8) * 16,
    y: Math.floor(mask / 8) * 16,
    w: 16,
    h: 16,
    material: mask === 0 ? 'park_grass' : mask === 15 ? 'park_trees' : null,
    variant: isBase ? 0 : null,
    kind: isBase ? 'base' : 'transition',
    transitionPair: isBase ? null : 'park_grass_park_trees',
    maskBits: isBase ? null : mask,
    corners: src.corners,
    rawSource: `t7_ts_park_trees/${src.name}`,
    metrics,
  });
}

// Pack 8x2 sheet (128x32)
const W = 8 * 16, H = 2 * 16;
const sheet = { width: W, height: H, data: new Uint8Array(W * H * 4) };
for (let i = 0; i < 16; i++) {
  const ox = (i % 8) * 16, oy = Math.floor(i / 8) * 16;
  const im = imgs[i];
  for (let y = 0; y < 16; y++) {
    sheet.data.set(im.data.subarray(y * 16 * 4, (y + 1) * 16 * 4), ((oy + y) * W + ox) * 4);
  }
}

mkdirSync(OUT, { recursive: true });
writePng(join(OUT, 'kit.png'), sheet);
writeFileSync(
  join(OUT, 'kit.json'),
  `${JSON.stringify({
    version: 1,
    stage: 'classic_s7',
    generator: 'pixellab-v2+clean-v1 (tools/artgen/stages/classic_s7_kit.mjs)',
    palette: 'assets/palettes/classic_s7.json',
    image: 'kit.png',
    tileSize: 16,
    pixelScale: 1,
    tileCount: tiles.length,
    tiles,
  }, null, 2)}\n`,
);
console.log(`classic_s7/kit.png (${W}x${H}, ${tiles.length} tiles) written`);

const prevIdx = process.argv.indexOf('--preview');
if (prevIdx !== -1 && process.argv[prevIdx + 1]) {
  const dir = resolve(process.argv[prevIdx + 1]);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'kit-4x.png'), encodePng(scaleNearest(sheet, 4)));
}
}
