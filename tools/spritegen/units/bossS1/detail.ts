// Restrained surface detail for `boss_s1_colossus` (v0.8 k1), painted on the rendered frame by ramp and tone so it
// follows the lighting: riveted plate seams on the red-oxide decks (a dark groove with a lit lip below / right of it,
// a bright rivet at each plate corner) and a sparse tread-plate stipple on the gunmetal walkway. Cast-shadow cores
// (tone 0) are left clean so the hard shadows stay hard shapes.

import type { Frame } from '../../render.ts';
import { rampAt, setPx } from './lib.ts';

const PLATE_W = 28, PLATE_H = 17;

export function plating(f: Frame, ax: number, ay: number): void {
  const src: Frame = { ...f, rgba: Uint8Array.from(f.rgba) };
  for (let y = 0; y < f.h; y++) for (let x = 0; x < f.w; x++) {
    const rt = rampAt(src, x, y);
    if (!rt) continue;
    const [name, t] = rt;
    const sx = x - ax + 900, sy = y - ay + 900;
    if (name === 'crane_oxide' && t >= 1) {
      const row = Math.floor(sy / PLATE_H);
      const ox = (row & 1) * 14;
      const gx = (sx + ox) % PLATE_W, gy = sy % PLATE_H;
      // only paint where the neighbourhood is the same deck (no seams across part edges)
      const same = (dx: number, dy: number) => { const q = rampAt(src, x + dx, y + dy); return q !== null && q[0] === 'crane_oxide'; };
      if (!same(-1, 0) || !same(1, 0) || !same(0, -1) || !same(0, 1)) continue;
      if ((gx === 0 || gy === 0) && !(gx === 0 && gy === 0)) setPx(f, x, y, name, t - 1);
      else if (gx === 1 && gy === 1) setPx(f, x, y, name, Math.min(4, t + 1)); // rivet
      else if ((gy === 1 && gx > 1) || (gx === 1 && gy > 1)) { if (t <= 2) setPx(f, x, y, name, t + 1); } // lit lip
    } else if (name === 'crane_gunmetal' && t === 1) {
      // tread-plate stipple on the dark walkway: paired lit dashes on a diagonal lattice
      if ((sx + sy * 2) % 6 === 0 && sy % 3 === 0) setPx(f, x, y, name, 2);
    }
  }
}
