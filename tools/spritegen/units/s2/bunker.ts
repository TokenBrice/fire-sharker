// enemy_desert_shutter_bunker, Track L: concrete pillbox (~38x38) with sandbag skirt and a front embrasure whose
// steel shutter is closed / half / open (gun run out), matching the legacy 3-pose sprites; plus a wreck.

import { box, lathe, ngon, prism, type Mesh } from '../../mesh.ts';
import type { Decal, RenderSpec } from '../../render.ts';
import { M, burnt, cylinder, fire, scorch } from './parts.ts';

const CON = M('concrete');
const DARK = M('dark_metal');

const PILLBOX = ngon(0, 0, 15, 14, 10, Math.PI / 10);

/**
 * `open` 0 = shutters closed, 0.5 = half open, 1 = open with the gun run out. The gun port is a sloped steel hatch on
 * the front of the roof, so every state reads from above: two leaves slide apart over a dark pit.
 */
export function bunker(open: number): Mesh {
  const m: Mesh = [];
  // f2 (wave 4): dark earth footing under a darker sandbag skirt, so the bunker keeps its edge on the bright desert
  // sand of Classic Stages 1 / 6 (the tan skirt melted into the ground)
  m.push(...prism(ngon(0, 0, 19.6, 18.6, 18, Math.PI / 18), 0, 0.8, M('teak', -1)));
  for (let i = 0; i < 18; i++) {
    const a = (i / 18) * Math.PI * 2;
    m.push(...cylinder(Math.cos(a) * 16.5, Math.sin(a) * 15.5, 2.4, 0, 2.6, M('desert_tan', -1), 8, 1.8));
  }
  // stepped concrete casemate with a rear periscope and vent
  m.push(...prism(PILLBOX, 0, 6, { ...CON, topScale: [0.86, 0.86], topShift: [0, -0.6] }));
  m.push(...prism(ngon(0, -1, 10.5, 9.5, 10, Math.PI / 10), 6, 9, { ...CON, bias: 1, topScale: [0.8, 0.78] }));
  m.push(...cylinder(-4, -6, 1.8, 9, 9.6, M('concrete', -1), 10));
  m.push(...box(3.5, -7, 5, -5.5, 9, 11, DARK));
  // gun port: dark pit in the front roof, framed in hazard yellow
  m.push(...box(-6.5, 0, 6.5, 9, 8.6, 9.2, M('marking_yellow', 1)));
  m.push(...box(-5.5, 1, 5.5, 8, 9.2, 9.4, M('dark_metal', -1)));
  // two steel leaves sliding sideways
  const gap = open * 5.5;
  m.push(...box(-5.5 - gap, 1, -gap, 8, 9.4, 10.2, { ...M('steel', 1), topScale: [0.9, 0.9] }));
  m.push(...box(gap, 1, 5.5 + gap, 8, 9.4, 10.2, { ...M('steel', 0), topScale: [0.9, 0.9] }));
  if (open > 0.25) m.push(...box(-1, 2, 1, 4, 9.4, 9.9, M('dark_metal', 1)));
  if (open > 0.75) {
    // gun run out over the front slope
    m.push(...box(-2, 2, 2, 6, 9.4, 11, { ...M('dark_metal', 1), topScale: [0.8, 0.8] }));
    m.push(...lathe([[5, 1.2], [19, 1.2]], 8, { ...DARK, cz: 10 }));
    m.push(...lathe([[19, 1.7], [21, 1.7]], 8, { ...M('dark_metal', 1), cz: 10 }));
  }
  return m;
}

export const BUNKER_SPEC: RenderSpec = { w: 42, h: 46, ax: 21, ay: 21, coverage: 7, contrast: 'punchy', maxColours: 16 };

export function bunkerWreck(): { mesh: Mesh; decals: Decal[] } {
  const m = burnt(bunker(0), ['concrete', 'desert_tan'], 4, (t) => t.p[0][2] > 6 && t.p[0][0] > -2 && t.p[0][1] < 4);
  const decals: Decal[] = [scorch([3, -2, 6], 'dark_metal', 3), fire([3, -3, 6], true), fire([-5, 9, 5])];
  return { mesh: m, decals };
}

