// Study ground for the C7 boss evidence (never shipped): a steel-blue metropolis seen from altitude — city blocks of
// flat roofs with lit top-left parapets and hard lower-right shadows, dark streets and a canal. Deterministic.

import { RAMPS } from '../../render.ts';
import { newImg, type Img } from '../bossC3/compose.ts';
import { hash } from '../bossC3/lib.ts';

const rgb = (ramp: string, t: number): [number, number, number] => {
  const h = RAMPS[ramp]![t]!;
  const n = parseInt(h.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};

export function cityImage(w = 270, h = 360, seed = 0, scroll = 0): Img {
  const img = newImg(w, h, rgb('navy_grey', 0));
  const set = (x: number, y: number, c: readonly [number, number, number]) => {
    if (x < 0 || y < 0 || x >= w || y >= h) return;
    img.data.set([c[0], c[1], c[2], 255], (y * w + x) * 4);
  };
  const street = rgb('navy_grey', 0);
  const roofs: [string, number][] = [['heavy_slate', 1], ['navy_grey', 1], ['heavy_slate', 2], ['steel', 1], ['navy_grey', 2]];
  const canalX0 = 168, canalX1 = 196;
  // blocks on a 30 px grid with 5 px streets, each split into 1-3 buildings
  for (let by = -1; by < h / 30 + 1; by++) for (let bx = 0; bx < w / 30 + 1; bx++) {
    const gy = by - Math.floor(scroll / 30);
    const x0 = bx * 30 + 3, y0 = by * 30 + (scroll % 30) + 3;
    const n = 1 + Math.floor(hash(bx, gy, seed) * 3);
    for (let k = 0; k < n; k++) {
      const bw = Math.floor(25 / n);
      const X0 = x0 + k * bw, X1 = X0 + bw - (k < n - 1 ? 1 : 0), Y0 = y0, Y1 = y0 + 25;
      const [rn, rt] = roofs[Math.floor(hash(bx * 7 + k, gy, seed + 1) * roofs.length)]!;
      const hgt = 2 + Math.floor(hash(bx, gy * 3 + k, seed + 2) * 4);
      for (let y = Y0; y < Y1; y++) for (let x = X0; x < X1; x++) {
        if (x >= canalX0 - 3 && x < canalX1 + 3) continue;
        const edgeLit = x === X0 || y === Y0;
        const edgeDk = x === X1 - 1 || y === Y1 - 1;
        set(x, y, edgeLit ? rgb(rn, rt + 1) : edgeDk ? rgb(rn, Math.max(0, rt - 1)) : rgb(rn, rt));
      }
      // rooftop detail: one vent block
      const vx = X0 + 3 + Math.floor(hash(bx, gy, seed + 5 + k) * Math.max(1, bw - 8)), vy = Y0 + 4 + Math.floor(hash(gy, bx, seed + 6 + k) * 14);
      for (let y = vy; y < vy + 3; y++) for (let x = vx; x < vx + 3; x++) if (x < canalX0 - 3 || x >= canalX1 + 3) set(x, y, rgb(rn, Math.min(4, rt + 1)));
      // hard shadow cast to the lower-right onto the street
      for (let y = Y0 + hgt; y < Y1 + hgt; y++) for (let x = X1; x < X1 + hgt; x++) if ((x < canalX0 - 3 || x >= canalX1 + 3) && y >= 0 && y < h) set(x, y, [6, 8, 14]);
      for (let x = X0 + hgt; x < X1 + hgt; x++) for (let y = Y1; y < Y1 + hgt; y++) if (x < canalX0 - 3 || x >= canalX1 + 3) set(x, y, [6, 8, 14]);
    }
    void street;
  }
  // canal: dark saturated water weave with stone quays
  for (let y = 0; y < h; y++) for (let x = canalX0 - 3; x < canalX1 + 3; x++) {
    if (x < canalX0 || x >= canalX1) { set(x, y, rgb('concrete', x < canalX0 ? 2 : 1)); continue; }
    const wv = Math.floor((y + scroll + Math.floor(hash(Math.floor(x / 2), 0, 9) * 12)) / 3) % 4;
    set(x, y, wv === 0 ? rgb('livery_teal', 1) : x < canalX0 + 3 ? [8, 20, 34] : rgb('livery_teal', 0));
  }
  return img;
}
