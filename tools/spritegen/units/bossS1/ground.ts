// Evidence backdrop for the Core S1 boss studies and contact sheets: a code-painted stand-in for the Emerald Foothills
// (a green valley: grass in two tones with darker clumps, a dirt road down the middle, a river on the west side) and
// for the grey plated boss arena the stage actually ends on. Only used for studies and sheets (never shipped); the
// in-game captures are the real check.

import { newImg, type Img } from '../bossC3/compose.ts';
import { hash } from './lib.ts';

const hexRgb = (h: string): [number, number, number] => { const n = parseInt(h.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
const GRASS = ['#2a5a24', '#3a7a2c', '#4c9434', '#6cae44'].map(hexRgb);
const ROAD = ['#6e5434', '#8e7046', '#b0915e'].map(hexRgb);
const RIVER = ['#123c5c', '#1c5680', '#2e74a0', '#8ec4dc'].map(hexRgb);
const PLATE = ['#2e3236', '#43484c', '#565b5e', '#6c7174'].map(hexRgb);

export function groundImage(w = 270, h = 360, scrollY = 0, kind: 'valley' | 'plate' = 'valley'): Img {
  const img = newImg(w, h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const wy = y - scrollY;
    let c: [number, number, number];
    if (kind === 'plate') {
      const seam = x % 45 === 0 || ((wy % 40) + 40) % 40 === 0;
      const k = hash(x >> 2, wy >> 2, 5);
      c = seam ? PLATE[0]! : PLATE[k < 0.6 ? 1 : k < 0.95 ? 2 : 3]!;
    } else {
      const roadC = 135 + Math.sin(wy / 70) * 14;
      const riverC = 22 + Math.sin(wy / 55 + 1) * 10;
      const dr = Math.abs(x - roadC), dv = Math.abs(x - riverC);
      if (dv < 16) c = dv > 13 ? RIVER[3]! : RIVER[((x + (wy >> 1)) % 5 === 0 ? 2 : hash(x >> 1, wy >> 1, 4) < 0.5 ? 0 : 1)]!;
      else if (dr < 26) c = ROAD[dr > 23 ? 0 : hash(x >> 1, wy >> 1, 6) < 0.2 ? 0 : hash(x >> 2, wy >> 1, 7) < 0.85 ? 1 : 2]!;
      else {
        const clump = hash(x >> 3, wy >> 3, 9);
        const k = hash(x >> 1, wy >> 1, 3);
        c = GRASS[clump < 0.18 ? 0 : k < 0.25 ? 1 : k < 0.9 ? 2 : 3]!;
      }
    }
    img.data.set([c[0], c[1], c[2], 255], (y * w + x) * 4);
  }
  return img;
}
