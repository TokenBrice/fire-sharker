// Evidence backdrops for the Core S2 boss studies and contact sheets (not used by the runtime): two woven seas at
// playfield size. 'legacy' matches the saturated blue Core Sector 2 ocean after the Phase 0 colour pass (colours
// sampled from an in-game capture); 'woven' is the new dark woven sea (#0f2e4e .. #1a4a6a). Integer hash only.

import { newImg, type Img } from '../bossC3/compose.ts';
import { hash } from './lib.ts';

export type SeaKind = 'legacy' | 'woven';

const PAL: Record<SeaKind, { tones: number[]; foam: number[] }> = {
  legacy: { tones: [0x0f3b86, 0x113f8c, 0x154491, 0x184791, 0x1c59a5], foam: [0x6aa4d8, 0xbfe3ee] },
  woven: { tones: [0x0f2e4e, 0x12344f, 0x153c5c, 0x174262, 0x1a4a6a], foam: [0x2f6a8e, 0x7fb4cc] },
};

/** Woven sea: per-2px-column dashes in the close dark tones, sparse light crests, large deep patches. */
export function seaImage(kind: SeaKind = 'legacy', w = 270, h = 360, scrollY = 0): Img {
  const p = PAL[kind];
  const img = newImg(w, h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const wy = y - scrollY;
    const col = x >> 1;
    const per = 11 + Math.floor(hash(col, 1, 5) * 7);
    const ph = Math.floor(hash(col, 2, 5) * per);
    const band = Math.floor((wy + ph) / per);
    const u = (((wy + ph) % per) + per) % per;
    const deep = Math.sin(x * 0.021 + wy * 0.013) + Math.sin(x * 0.007 - wy * 0.019) > 0.9 ? 1 : 0;
    let t = 1 + Math.floor(hash(col, band, 7) * 3) - deep;
    if (u < 2 && hash(col, band, 9) < 0.5) t = Math.min(4, t + 2);
    let c = p.tones[Math.max(0, Math.min(4, t))]!;
    if (u === 0 && hash(col >> 1, band, 11) < 0.08) c = p.foam[hash(col, band, 13) < 0.7 ? 0 : 1]!;
    img.data.set([(c >> 16) & 255, (c >> 8) & 255, c & 255, 255], (y * w + x) * 4);
  }
  return img;
}
