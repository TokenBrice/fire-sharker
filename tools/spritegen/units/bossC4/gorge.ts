// Evidence backdrop for the Stage 4 boss studies and contact sheets: a rust-brown gorge (stepped rock shelves, a deep
// near-black chasm meandering through), painted from the shared ramps. Not used by the runtime.

import { RAMPS } from '../../render.ts';
import { newImg, type Img } from '../bossC3/compose.ts';
import { hash } from './lib.ts';

const rgb = (h: string): [number, number, number] => { const n = parseInt(h.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };

export function gorgeImage(w = 270, h = 360): Img {
  const img = newImg(w, h);
  const rust = RAMPS.rust!, dk = RAMPS.dark_metal!;
  for (let y = 0; y < h; y++) {
    // chasm centre meanders; its width breathes
    const c = 135 + 46 * Math.sin(y / 70) + 18 * Math.sin(y / 23 + 1);
    const half = 44 + 14 * Math.sin(y / 41 + 2);
    for (let x = 0; x < w; x++) {
      const d = Math.abs(x - c) - half;
      let col: string;
      if (d < -6) col = (Math.floor(x / 3) + Math.floor(y / 5)) % 7 === 0 && hash(x >> 2, y >> 2, 5) < 0.5 ? dk[1]! : dk[0]!;
      else if (d < 0) col = x < c ? rust[1]! : dk[1]!; // lit far wall on the right, shaded near wall
      else {
        // rock shelves: stepped bands with lit upper-left lips
        const band = Math.floor((y + x * 0.35 + 6 * Math.sin(x / 17)) / 22);
        const within = (y + x * 0.35 + 6 * Math.sin(x / 17)) - band * 22;
        const tone = within < 2 ? 3 : within > 18 ? 0 : 1 + (hash(band, Math.floor(x / 13), 3) < 0.35 ? 1 : 0);
        col = rust[Math.min(4, tone)]!;
        if (d < 3) col = rust[0]!;
      }
      img.data.set([...rgb(col), 255], (y * w + x) * 4);
    }
  }
  return img;
}
