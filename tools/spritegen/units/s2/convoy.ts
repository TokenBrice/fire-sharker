// enemy_desert_convoy, Track L: one six-wheel supply truck (~22x40), facing DOWN: olive cab with windscreen, tan
// canvas tilt over the cargo bed with dark hoop ribs, spare wheel, jerry cans. 16-direction hull set (it turns to its
// velocity today).

import { box, lathe, type Mesh } from '../../mesh.ts';
import type { Decal, RenderSpec } from '../../render.ts';
import { M, burnt, fire, scorch } from './parts.ts';

const CAB = M('armor_khaki');
const TILT = M('desert_tan');
const DARK = M('dark_metal');

export function truck(): Mesh {
  const m: Mesh = [];
  // wheels (three axles), chassis
  for (const y of [-14, -8, 12]) for (const s of [-1, 1]) m.push(...box(s * 10.5 - 2, y - 2.5, s * 10.5 + 2, y + 2.5, 0, 3.6, { ...DARK, topScale: [0.8, 0.8] }));
  m.push(...box(-8, -20, 8, 18, 1.5, 4, DARK));
  // cab: bonnet and cabin, windscreen facing down
  m.push(...box(-8.5, 9, 8.5, 20, 3, 7.5, { ...CAB, topScale: [0.9, 0.84], topShift: [0, 0.6] }));
  m.push(...box(-8.5, 5, 8.5, 12, 3, 11, { ...CAB, bias: 1, topScale: [0.92, 0.86] }));
  m.push(...box(-7, 11.5, 7, 12.5, 7.5, 10, M('glass', 1)));
  m.push(...box(-5, 15, 5, 16, 7.5, 7.8, M('olive', -1)));
  for (const s of [-1, 1]) m.push(...box(s * 6.5 - 1, 19.5, s * 6.5 + 1, 21, 4, 6, M('marking_yellow', 2)));
  // cargo bed with canvas tilt: rounded top (half lathe along y), hoop ribs
  m.push(...box(-10, -21, 10, 4, 3, 5, M('teak')));
  m.push(...lathe([[-20.5, 9], [3.5, 9]], 10, { ...TILT, cz: 5, rz: 0.75, halfTop: true }));
  for (const y of [-16, -10, -4, 2]) m.push(...lathe([[y, 9.3], [y + 1, 9.3]], 10, { ...M('desert_tan', -1), cz: 5, rz: 0.75, halfTop: true }));
  // spare wheel and jerry cans on the cab back wall
  m.push(...box(-8, 3.5, -3, 5, 6, 9, DARK));
  m.push(...box(3.5, 3.5, 7.5, 5, 6, 9, M('livery_red', 1)));
  return m;
}

export const CONVOY_SPEC: RenderSpec = { w: 48, h: 48, ax: 24, ay: 24, coverage: 7, noCrease: ['glass'], contrast: 'punchy', maxColours: 16 };
export const CONVOY_WRECK_SPEC: RenderSpec = { w: 28, h: 46, ax: 14, ay: 23, coverage: 7, contrast: 'punchy', maxColours: 16 };

export function convoyWreck(): { mesh: Mesh; decals: Decal[] } {
  // canvas burnt away: keep the hoops as dark ribs, cab charred
  const mesh = burnt(truck(), ['teak'], 5, (t) => t.mat === 'desert_tan' && t.bias === 0);
  const decals: Decal[] = [scorch([0, -8, 5], 'teak', 2), fire([0, -10, 5], true), fire([2, 8, 10])];
  return { mesh, decals };
}
