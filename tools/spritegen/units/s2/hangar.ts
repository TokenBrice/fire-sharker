// enemy_destructible_hangar, Track L: arched corrugated rust-red hangar (~58x48) on a concrete apron with an open
// bay and a parked fighter's nose; wreck = caved-in roof, bare ribs, burning bay.

import { box, lathe, prism, recolor, type Mesh } from '../../mesh.ts';
import type { Decal, RenderSpec } from '../../render.ts';
import { M, burnt, fire, scorch } from './parts.ts';

const CON = M('concrete');

export function hangar(): Mesh {
  const m: Mesh = [];
  // concrete apron with taxi stripes in front of the bay
  m.push(...box(-27, 8, 27, 23, 0, 0.6, CON));
  for (let x = -25; x < 25; x += 6) m.push(...box(x, 21, x + 3, 22, 0.6, 0.8, M('marking_yellow', 1)));
  // arched corrugated roof stopping short of the door line: lit left flank, ridge highlight, ribs every 6 px
  m.push(...recolor(roof(-22, 6, 21, 0), (t) => {
    const x = (t.p[0][0] + t.p[1][0] + t.p[2][0]) / 3;
    return { mat: 'rust', bias: x < -9 ? 1 : x < -2 ? 2 : x > 12 ? -1 : 0 };
  }));
  for (let y = -18; y <= 2; y += 6) m.push(...roof(y, y + 1, 21.3, -1));
  // ridge vents
  for (const y of [-15, -5]) m.push(...box(-3, y, 1, y + 3, 11.6, 13, M('dark_metal', 1)));
  // open bay: door posts, dark interior under the eave, parked fighter nosing out onto the apron
  for (const x of [-21, 19]) m.push(...box(x, 5, x + 2, 9, 0, 9, { ...CON, bias: 1 }));
  m.push(...box(-19, 5, 19, 9, 0, 0.7, M('dark_metal', -1)));
  m.push(...prism([[-1.6, 2], [1.6, 2], [1.4, 16], [0, 18], [-1.4, 16]], 0.7, 3.2, M('olive', 1)));
  m.push(...prism([[-9, 9], [9, 9], [8, 11.5], [-8, 11.5]], 0.7, 2.2, M('olive', 1)));
  m.push(...box(-0.8, 11, 0.8, 13, 3.2, 3.8, M('glass', 1)));
  m.push(...box(-1, 17.5, 1, 18.5, 1.2, 2.6, M('livery_red', 1)));
  // side lean-to office with a window
  m.push(...box(21, -16, 27, 2, 0, 6, { ...CON, topScale: [0.9, 0.94] }));
  m.push(...box(22, 1.5, 26, 2.5, 3, 5, M('glass', 1)));
  return m;
}

function roof(y0: number, y1: number, r: number, bias: number): Mesh {
  return lathe([[y0, r], [y1, r]], 14, { ...M('rust', bias), cz: 0, rz: 0.55, halfTop: true });
}

export const HANGAR_SPEC: RenderSpec = { w: 60, h: 50, ax: 30, ay: 25, coverage: 7, noCrease: ['glass'], contrast: 'punchy', maxColours: 16 };

export function hangarWreck(): { mesh: Mesh; decals: Decal[] } {
  // roof caved in: skin gone, bare rust ribs over a burnt concrete floor, end wall stumps
  const m: Mesh = [];
  m.push(...box(-20, -22, 20, 6, 0, 0.5, M('concrete')));
  for (let y = -18; y <= 2; y += 6) m.push(...roof(y, y + 1.5, 21.3, -1).map((t) => ({ ...t, p: t.p.map((p) => [p[0], p[1], p[2] * (y % 12 === 0 ? 0.35 : 0.65)]) as typeof t.p })));
  m.push(...burnt(hangar().filter((t) => t.mat === 'concrete' || t.mat === 'marking_yellow'), ['concrete'], 3).map((t) => (t.mat === 'concrete' ? { ...t, bias: t.bias + 1 } : t)));
  const decals: Decal[] = [
    scorch([-8, -6, 0.5], 'dark_metal', 3), scorch([7, 4, 0.5], 'dark_metal', 2),
    fire([-6, -4, 1], true), fire([8, 6, 1], true), fire([2, -14, 1]),
  ];
  return { mesh: m, decals };
}
