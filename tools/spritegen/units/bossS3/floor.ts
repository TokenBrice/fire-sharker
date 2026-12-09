// Evidence backdrop for the Core Sector 3 boss studies and contact sheets: the foundry rail floor (dark gunmetal deck
// plates, three north-south rail tracks at x 68 / 135 / 202, molten slag troughs along both edges), painted from the
// shared ramps, scrolled by `scroll` px. Not used by the runtime.

import { RAMPS } from '../../render.ts';
import { newImg, type Img } from '../bossC3/compose.ts';
import { hash } from './lib.ts';

const rgb = (h: string): [number, number, number] => { const n = parseInt(h.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
const TRACKS = [68, 135, 202] as const;

export function floorImage(w = 270, h = 360, scroll = 0): Img {
  const img = newImg(w, h);
  const gm = RAMPS.crane_gunmetal!, amb = RAMPS.core_amber!, rust = RAMPS.rust!, pl = RAMPS.crane_plate!;
  for (let y = 0; y < h; y++) {
    const Y = y - scroll;
    for (let x = 0; x < w; x++) {
      let col: string;
      const edge = Math.min(x, w - 1 - x);
      if (edge < 30) {
        // slag trough: crusted dark rust with molten veins
        const v = Math.sin(x * 0.31 + Y * 0.07) + Math.sin(Y * 0.13 - x * 0.2) * 0.8;
        col = edge > 27 ? gm[0]! : Math.abs(v) < 0.18 ? amb[2]! : Math.abs(v) < 0.4 ? rust[1]! : rust[0]!;
      } else if (edge < 34) col = edge === 30 || edge === 31 ? gm[3]! : gm[0]!;
      else {
        // deck plates 32 x 24, lit top-left seams, a few darker plates
        const px = Math.floor((x - 34) / 32), py = Math.floor(Y / 24);
        const lx = (x - 34) % 32, ly = ((Y % 24) + 24) % 24;
        const dark = hash(px, py, 11) < 0.3;
        col = lx === 0 || ly === 0 ? gm[0]! : lx === 1 || ly === 1 ? gm[2]! : dark ? gm[1]! : gm[2]!;
        if (!dark && (lx + ly) % 11 === 5 && lx > 3 && ly > 3 && hash(x, Y, 3) < 0.3) col = gm[1]!;
      }
      for (const t of TRACKS) {
        const d = x - t;
        if (Math.abs(d) <= 7) {
          // sleepers every 6 px, two rails 10 px apart
          if (((Y % 6) + 6) % 6 < 3 && Math.abs(d) <= 7) col = gm[0]!;
          if (Math.abs(d) === 5 || Math.abs(d) === 6) col = d < 0 ? pl[3]! : pl[1]!;
        }
      }
      img.data.set([...rgb(col), 255], (y * w + x) * 4);
    }
  }
  return img;
}
