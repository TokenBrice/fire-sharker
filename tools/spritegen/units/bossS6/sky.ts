// Evidence backdrop for the Core Stage 6 boss studies and contact sheets: a playfield-sized patch of bright sky seen
// between banks of cream cumulus tops far below (a stand-in for the Sky Citadel stage while its v0.8 terrain is built
// elsewhere). Studies and contact sheets only; nothing here is committed as game art.

import { hash } from '../bossC3/lib.ts';
import { newImg, type Img } from '../bossC3/compose.ts';

const rgb = (h: string): [number, number, number] => { const n = parseInt(h.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
// bright sky between the banks, and cloud tops from the cool shaded underside to the sunlit cream crown
const SKY = ['#3a7cc0', '#4b92d2', '#5ea8e0'].map(rgb);
const CLOUD = ['#94a8c4', '#b8c4d4', '#dcd8c8', '#f2ead0', '#fff8e6'].map(rgb);

interface Puff { x: number; y: number; r: number }
/** Cumulus banks: clusters of billows, deterministic. */
function puffs(w: number, h: number): Puff[] {
  const out: Puff[] = [];
  const banks: [number, number, number][] = [[30, 40, 1.1], [210, 20, 1.2], [120, 150, 1.4], [-10, 250, 1.2], [230, 230, 1.0], [140, 340, 1.3], [60, 120, 0.7]];
  for (const [bx, by, k] of banks) {
    for (let i = 0; i < 14; i++) {
      const a = hash(i, Math.round(bx), 3) * Math.PI * 2, d = hash(i, Math.round(by), 5) * 46 * k;
      out.push({ x: bx + Math.cos(a) * d * 1.3, y: by + Math.sin(a) * d * 0.8, r: (14 + hash(i, 7, Math.round(bx + by)) * 16) * k });
    }
  }
  void w; void h;
  return out;
}

export function skyImage(w = 270, h = 360, scrollY = 0): Img {
  const img = newImg(w, h, SKY[1]!);
  const P = puffs(w, h);
  const fieldAt = (x: number, y: number): number => {
    let f = 0;
    for (const p of P) {
      const d2 = ((x - p.x) ** 2 + (y - p.y) ** 2) / (p.r * p.r);
      if (d2 < 2.2) f += (1 - d2 / 2.2) ** 2;
    }
    return f;
  };
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const wy = y - scrollY;
    const f = fieldAt(x, wy);
    let c: readonly number[];
    if (f > 0.42) {
      // lit toward the top-left: compare with the field a few px toward the light
      const up = fieldAt(x - 3, wy - 3);
      const k = f > 0.9 ? (up < f - 0.05 ? 4 : 3) : up < f ? 3 : up < f + 0.12 ? 2 : 1;
      c = CLOUD[f < 0.5 ? Math.min(k, 1) : k]!;
    } else {
      c = SKY[f > 0.3 ? 0 : f > 0.12 ? 1 : 2]!;
    }
    img.data.set([c[0]!, c[1]!, c[2]!, 255], (y * w + x) * 4);
  }
  return img;
}
