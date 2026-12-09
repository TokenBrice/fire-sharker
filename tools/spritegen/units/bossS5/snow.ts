// Evidence backdrop for the Core Sector 5 boss (k5): the arctic snowfield from the `classic_s9` glacier kit (the new
// v0.8 arctic palette) with the Sector 5 central crevasse (x 112..158 px) cut down the middle in dark sapphire ice.
// Only used for studies and contact sheets (never shipped).

import { snowImage } from '../bossC9/snow.ts';
import type { Img } from '../bossC3/compose.ts';

const ICE = ['#0e1d42', '#1b3768', '#2c5791', '#4a7fb8', '#7eaad0', '#b6d1e5'].map((h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)] as const);

export function arcticImage(w = 270, h = 360, scrollY = 0): Img {
  const img = snowImage(w, h, scrollY);
  for (let y = 0; y < h; y++) {
    const wob = Math.round(Math.sin((y + scrollY) / 23) * 2 + Math.sin((y + scrollY) / 7) * 0.8);
    const x0 = 112 + wob, x1 = 158 + wob;
    for (let x = x0; x <= x1; x++) {
      const d = Math.min(x - x0, x1 - x);
      const c = d === 0 ? ICE[5]! : d === 1 ? ICE[4]! : d < 4 ? ICE[2]! : d < 8 ? ICE[1]! : ICE[0]!;
      img.data.set([c[0], c[1], c[2], 255], (y * w + x) * 4);
    }
  }
  return img;
}
