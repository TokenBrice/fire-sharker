#!/usr/bin/env node
// Clean & palette-lock PixelLab organic scorched-earth / rubble Wang tileset (t10_ts_scorched_rubble)
// into committed assets/tiles/classic_s10/kit.{png,json} (task t10).
//   node tools/artgen/stages/classic_s10_kit.mjs
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { encodePng, readPng } from '../../gfx/png.mjs';
import { buildPaletteEntries, quantiseToPalette, removeOrphanPixels } from '../clean.mjs';
import { DEFAULT_RAW_DIR } from '../pixellab.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const OUT = join(ROOT, 'assets/tiles/classic_s10');
const PAL = JSON.parse(readFileSync(join(ROOT, 'assets/palettes/classic_s10.json'), 'utf8'));

const K = PAL.shared.black;
const [B0, B1, B2, , , , , E0, E1, E2, E3] = PAL.masonry;
const [F0] = PAL.iron;
// Restrict organic scorched earth & rubble strictly to the dark scorched earth + charred brick tones
const SUB = buildPaletteEntries([K, F0, E0, E1, E2, E3, B0, B1, B2]);

const rawDir = join(DEFAULT_RAW_DIR, 't10_ts_scorched_rubble');
const meta = JSON.parse(readFileSync(join(rawDir, 'meta.json'), 'utf8'));

const tiles = [];
const byMask = new Map();
for (const entry of meta.tiles) {
  const c = entry.corners;
  const mask = (c.NW === 'upper' ? 1 : 0) | (c.NE === 'upper' ? 2 : 0) | (c.SW === 'upper' ? 4 : 0) | (c.SE === 'upper' ? 8 : 0);
  const src = readPng(join(rawDir, `tile_${String(entry.index).padStart(2, '0')}.png`));
  let cleaned = quantiseToPalette(src, SUB);
  cleaned = removeOrphanPixels(cleaned, { wrap: mask === 0 || mask === 15, passes: 1 });
  // Gently calm high-frequency dark specks inside the solid base tiles (mask 0 & 15) so large patches read as flat masses
  if (mask === 0 || mask === 15) {
    cleaned = removeOrphanPixels(cleaned, { wrap: true, passes: 2 });
    const [e2r, e2g, e2b] = [0x4b, 0x38, 0x2f];
    const [e1r, e1g, e1b] = [0x33, 0x25, 0x1f];
    for (let i = 0; i < 256; i++) {
      const o = i * 4;
      const r = cleaned.data[o], g = cleaned.data[o + 1], b = cleaned.data[o + 2];
      if (mask === 15 && r < 0x40) {
        // Lift dark specks on rubble_v0 to calm E2 so no 16 px dark blotch repeats across open mounds
        cleaned.data[o] = e2r; cleaned.data[o + 1] = e2g; cleaned.data[o + 2] = e2b;
      } else if (mask === 0 && r < 0x26) {
        // Soften deep black specks on scorched_v0 to calm E1 dark soil
        cleaned.data[o] = e1r; cleaned.data[o + 1] = e1g; cleaned.data[o + 2] = e1b;
      }
    }
  }
  byMask.set(mask, cleaned);
}

// Build a clean 16-tile (4x4 = 64x64) committed kit sheet: mask 0 = scorched_v0, mask 15 = rubble_v0, masks 1..14 = wang_scorched_rubble_mNN
const COLS = 4;
const W = COLS * 16, H = 4 * 16;
const sheet = { width: W, height: H, data: new Uint8Array(W * H * 4) };
const indexTiles = [];

const order = [0, 15, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14];
order.forEach((mask, idx) => {
  const im = byMask.get(mask);
  if (!im) throw new Error(`missing mask ${mask}`);
  const ox = (idx % COLS) * 16, oy = Math.floor(idx / COLS) * 16;
  for (let y = 0; y < 16; y++) {
    sheet.data.set(im.data.subarray(y * 16 * 4, (y + 1) * 16 * 4), ((oy + y) * W + ox) * 4);
  }
  if (mask === 0) {
    indexTiles.push({ id: 'scorched_v0', x: ox, y: oy, w: 16, h: 16, material: 'scorched', variant: 0, kind: 'base' });
  } else if (mask === 15) {
    indexTiles.push({ id: 'rubble_v0', x: ox, y: oy, w: 16, h: 16, material: 'rubble', variant: 0, kind: 'base' });
  } else {
    indexTiles.push({
      id: `wang_scorched_rubble_m${String(mask).padStart(2, '0')}`,
      x: ox, y: oy, w: 16, h: 16,
      material: 'scorched_rubble',
      variant: 0,
      kind: 'transition',
      transitionPair: 'scorched_rubble',
      maskBits: mask,
    });
  }
});

mkdirSync(OUT, { recursive: true });
writeFileSync(join(OUT, 'kit.png'), encodePng(sheet));
writeFileSync(join(OUT, 'kit.json'), `${JSON.stringify({
  version: 1,
  generator: 'tools/artgen/stages/classic_s10_kit.mjs@1',
  source: 'PixelLab create-tileset pro (t10_ts_scorched_rubble), cleaned & palette-locked to classic_s10.json',
  image: 'kit.png',
  tileSize: 16,
  tiles: indexTiles,
}, null, 2)}\n`);
console.log(`classic_s10 kit: ${indexTiles.length} organic tiles (${W}x${H})`);
