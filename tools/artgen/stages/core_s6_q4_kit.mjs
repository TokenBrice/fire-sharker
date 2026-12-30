#!/usr/bin/env node
// Wave 8 (task q4): Remap committed assets/tiles/core_s6/kit.png to the updated cool silver-mist cloud palette
// in assets/palettes/core_s6.json so kit.png stays 100% exact-match with the palette.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { encodePng, readPng } from '../../gfx/png.mjs';
import { hexToRgb } from '../clean.mjs';
import { REPO_ROOT } from '../pixellab.mjs';
import { isMain } from '../../gfx/cli.mjs';

const REMAP_HEX = {
  '#5c789c': '#55749c',
  '#8ea0b2': '#7e96b2',
  '#bfb9a6': '#aab6c6',
  '#e2dac0': '#cfd7e0',
};

const kitPath = join(REPO_ROOT, 'assets/tiles/core_s6/kit.png');

if (isMain(import.meta.url, {})) {
  const img = readPng(kitPath);
  const remapRgb = new Map(
    Object.entries(REMAP_HEX).map(([from, to]) => {
      const [r, g, b] = hexToRgb(from);
      return [(r << 16) | (g << 8) | b, hexToRgb(to)];
    }),
  );

  let changed = 0;
  for (let i = 0; i < img.data.length; i += 4) {
    const key = (img.data[i] << 16) | (img.data[i + 1] << 8) | img.data[i + 2];
    const dst = remapRgb.get(key);
    if (dst) {
      img.data[i] = dst[0];
      img.data[i + 1] = dst[1];
      img.data[i + 2] = dst[2];
      changed++;
    }
  }

  writeFileSync(kitPath, encodePng(img));
  console.log(`Remapped ${changed} pixels in assets/tiles/core_s6/kit.png to cool silver-mist cloud palette`);
}
