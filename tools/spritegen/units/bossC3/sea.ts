// Evidence backdrop: the approved Stage 2 dark teal-navy sea weave (tools/tilegen/s2/sea.mjs, candidate A), tiled into
// a playfield-sized image with a couple of darker deep patches. Only used for studies and contact sheets.

import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
// @ts-expect-error untyped .mjs tile generator
import { buildPatterns, PAT, VARIANTS } from '../../../tilegen/s2/sea.mjs';
import { SEA_FRAMES } from '../../../../src/render/terrain/pilotS2/geometry.ts';
import { newImg, type Img } from './compose.ts';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');

export function seaImage(w = 270, h = 360, frame = 0, scrollY = 0): Img {
  const ts = JSON.parse(readFileSync(resolve(ROOT, 'assets/tiles/classic_s2/tileset.json'), 'utf8')) as { colors: string[] };
  const pats = buildPatterns('A') as Uint8Array;
  const P = PAT as number, V = VARIANTS as number;
  const img = newImg(w, h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const wy = y - scrollY;
    const bx = Math.floor(x / P), by = Math.floor(wy / P);
    const v = (((bx * 7 + by * 13) % V) + V) % V;
    const deep = Math.hypot((x - 40) / 1.3, wy - 300) < 48 || Math.hypot(x - 236, (wy - 60) / 1.6) < 34;
    const code = pats[(((deep ? 1 : 0) * V + v) * SEA_FRAMES + frame) * P * P + (((wy % P) + P) % P) * P + (x % P)]!;
    const n = parseInt(ts.colors[code]!.slice(1), 16);
    img.data.set([(n >> 16) & 255, (n >> 8) & 255, n & 255, 255], (y * w + x) * 4);
  }
  return img;
}
