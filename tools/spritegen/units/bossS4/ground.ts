// Evidence backdrop for the S4 boss studies and contact sheets: the real Scorched Dune Bastion boss arena (sand
// flanking a dark tarmac runway) taken from an in-game capture of our own build, downsampled to logical px with the
// boss area patched from terrain further down the frame. Only used for studies and sheets; never shipped.
// `--ground <png>`: a 540x720 playfield capture (own art only). Without it a flat sand/tarmac stand-in is painted.

import { readFileSync } from 'node:fs';
import { decodePng } from '../../../gfx/png.mjs';
import { RAMPS } from '../../render.ts';
import { newImg, type Img } from '../bossC3/compose.ts';
import { hash } from './lib.ts';

const rgb = (ramp: string, t: number): [number, number, number] => {
  const n = parseInt(RAMPS[ramp]![t]!.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};

export function groundImage(path?: string, w = 270, h = 360): Img {
  const img = newImg(w, h);
  if (path) {
    const src = decodePng(readFileSync(path));
    const k = src.width / w;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      // boss area (rows 18..150) patched from 130 rows further down; the HUD strip (rows 0..18) likewise
      const sy = y < 150 ? y + 130 : y;
      const i = (Math.floor(sy * k) * src.width + Math.floor(x * k)) * 4;
      img.data.set([src.data[i]!, src.data[i + 1]!, src.data[i + 2]!, 255], (y * w + x) * 4);
    }
    return img;
  }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const runway = x > 80 && x < 210;
    const c = runway ? rgb('concrete', hash(x >> 2, y >> 2, 3) < 0.8 ? 0 : 1) : rgb('desert_tan', hash(x >> 1, y >> 1, 5) < 0.7 ? 2 : 1);
    img.data.set([c[0], c[1], c[2], 255], (y * w + x) * 4);
  }
  return img;
}
