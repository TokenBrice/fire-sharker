// Evidence backdrop for the Stage 3 boss build: the in-game Classic Stage 3 tropical woven sea
// (assets/tiles/classic_s3/water.png, deep zone) tiled into a playfield-sized image with a turquoise lagoon patch and a
// darker deep patch, so contact sheets judge the boss against the water it actually fights on.
// f5: was the old Stage 2 generator (tools/tilegen/s2/sea.mjs), which has moved; only used for studies and sheets.

import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readFileSync } from 'node:fs';
// @ts-expect-error untyped .mjs PNG codec
import { readPng } from '../../../gfx/png.mjs';
import { newImg, type Img } from './compose.ts';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');

interface Block { readonly zone: string; readonly variant: number; readonly frame: number; readonly x: number; readonly y: number }
let cache: { img: { width: number; data: Uint8Array }; blocks: Block[]; P: number; V: number; F: number } | null = null;

export function seaImage(w = 270, h = 360, frame = 0, scrollY = 0): Img {
  if (!cache) {
    const meta = JSON.parse(readFileSync(resolve(ROOT, 'assets/tiles/classic_s3/water.json'), 'utf8')) as {
      pattern: number; variants: number; frames: number; blocks: Block[];
    };
    cache = { img: readPng(resolve(ROOT, 'assets/tiles/classic_s3/water.png')), blocks: meta.blocks, P: meta.pattern, V: meta.variants, F: meta.frames };
  }
  const { img: src, blocks, P, V, F } = cache;
  const find = (zone: string, v: number, f: number) => blocks.find((b) => b.zone === zone && b.variant === v && b.frame === f) ?? blocks[0]!;
  const out = newImg(w, h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const wy = y - scrollY;
    const bx = Math.floor(x / P), by = Math.floor(wy / P);
    const v = (((bx * 7 + by * 13) % V) + V) % V;
    const lagoon = Math.hypot((x - 30) / 1.2, wy - 250) < 46;
    const dark = Math.hypot(x - 236, (wy - 60) / 1.6) < 34;
    const b = find(lagoon ? 'lagoon' : dark ? 'dark' : 'deep', v, frame % F);
    const si = ((b.y + (((wy % P) + P) % P)) * src.width + b.x + (x % P)) * 4;
    out.data.set([src.data[si]!, src.data[si + 1]!, src.data[si + 2]!, 255], (y * w + x) * 4);
  }
  return out;
}
