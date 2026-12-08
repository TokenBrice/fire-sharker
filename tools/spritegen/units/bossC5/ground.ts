// Evidence backdrop for the C5 boss studies and contact sheets: a code-painted stand-in for the olive military
// complex (grey concrete aprons with panel seams, olive grass verges and patches). Only used for studies and sheets;
// the in-game captures are the real check. Colours from the `concrete` and `olive` ramps of units.json.

import { RAMPS } from '../../render.ts';
import { newImg, type Img } from '../bossC3/compose.ts';
import { hash } from './lib.ts';

const rgb = (ramp: string, t: number): [number, number, number] => {
  const n = parseInt(RAMPS[ramp]![t]!.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};

export function groundImage(w = 270, h = 360, scrollY = 0): Img {
  const img = newImg(w, h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const wy = y - scrollY;
    // grass verges and patches (olive), concrete apron elsewhere
    const verge = x > 196 && x < 236;
    const patch = Math.hypot(x - 46, (wy % 300) - 90) < 30 || (x > 120 && x < 160 && ((wy % 240) + 240) % 240 > 200);
    let c: [number, number, number];
    if (verge || patch) {
      const k = hash(x >> 1, wy >> 1, 3);
      c = rgb('olive', k < 0.2 ? 1 : k < 0.85 ? 2 : 3);
    } else {
      const seam = ((x % 24) === 0) || ((((wy % 16) + 16) % 16) === 0 && ((x / 24) | 0) % 2 === 0) || ((((wy + 8) % 16) + 16) % 16 === 0 && ((x / 24) | 0) % 2 === 1);
      const k = hash(x >> 2, wy >> 2, 5);
      c = seam ? rgb('concrete', 0) : rgb('concrete', k < 0.7 ? 1 : 2);
    }
    img.data.set([c[0], c[1], c[2], 255], (y * w + x) * 4);
  }
  return img;
}
