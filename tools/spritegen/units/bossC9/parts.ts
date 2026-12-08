// `boss_c9_hovercraft_trio` part sprites (v0.8 b9): command deck guns and escort turrets (16 direction frames each,
// d00 = north, clockwise, d08 = south), fan rotors (the shroud re-rendered with spinning blades, so the overlay sits
// pixel-exact over the hull's shroud), the armoured core (locked / bay / exposed + sliding leaves) and gun wrecks.
// Every mesh is built around its own socket: model origin (0,0,0) = sprite anchor = the socket roof on screen.

import { box, ngon, prism, rotZ, type Mesh, type P2 } from '../../mesh.ts';
import type { RenderSpec } from '../../render.ts';
import { AMB, HULL, HULL_DK, HULL_LT, O, RIM, RIM_HI, RUB, RUB_LT, STL, STL_DK, ring, se, sig, slab, type Signal } from './lib.ts';

/** Rotation for direction frame `d` of a 16 set (meshes are authored pointing south). */
export const dir16 = (d: number): number => ((d - 8) * Math.PI) / 8;

/** Command deck gun: a domed twin-needle turret (the sim fires aimed twin needles from it). */
export function gunMesh(rot: number, s: Signal = 'red'): Mesh {
  const m: Mesh = [];
  const house: P2[] = [[-7, -8], [7, -8], [9.5, -3], [9.5, 4], [6, 8], [-6, 8], [-9.5, 4], [-9.5, -3]];
  m.push(...prism(house, 0, 5, { ...HULL, topScale: [0.84, 0.8], topShift: [0, -1], sideMat: HULL_DK }));
  m.push(...box(-6, -7, 6, -3, 5, 6, { ...RIM, topScale: [0.95, 0.7] })); // lit rear plate
  m.push(...box(-8.8, -1.5, -6.6, 3, 4.6, 5.4, sig(s, 1))); // signal cheek flashes
  m.push(...box(6.6, -1.5, 8.8, 3, 4.6, 5.4, sig(s, 1)));
  for (const bx of [-2.6, 2.6]) {
    m.push(...box(bx - 1.3, 6, bx + 1.3, 9, 2.2, 4.4, HULL_DK)); // mantlet
    m.push(...box(bx - 0.8, 8, bx + 0.8, 19, 2.8, 4.2, { ...RIM }));
    m.push(...box(bx - 1.1, 17, bx + 1.1, 19.5, 2.6, 4.5, STL_DK)); // muzzle
  }
  m.push(...box(-2.5, -5, 2.5, -1, 5.8, 7, HULL_LT)); // sight hood
  return rotZ(m, rot);
}
export const GUN_SPEC: RenderSpec = { w: 48, h: 48, ax: 24, ay: 24, coverage: 6, edgeStep: 0.7, oblique: O, contrast: 'punchy', shadowReach: 40, maxColours: 16 };

/** Escort forward turret (render-only traverse): a squat twin-cannon mount. */
export function escTurretMesh(rot: number, s: Signal): Mesh {
  const m: Mesh = [];
  const house: P2[] = [[-5, -6], [5, -6], [7, -2], [7, 3], [4.5, 6], [-4.5, 6], [-7, 3], [-7, -2]];
  m.push(...prism(house, 0, 4, { ...HULL, topScale: [0.82, 0.78], topShift: [0, -0.8], sideMat: HULL_DK }));
  m.push(...box(-4.5, -5.5, 4.5, -1.5, 4, 4.8, { ...RIM, topScale: [0.95, 0.7] }));
  m.push(...box(-6.6, -1, -4.8, 2, 3.6, 4.3, sig(s, 1)));
  m.push(...box(4.8, -1, 6.6, 2, 3.6, 4.3, sig(s, 1)));
  for (const bx of [-2, 2]) {
    m.push(...box(bx - 0.75, 5, bx + 0.75, 13, 2, 3.2, RIM));
    m.push(...box(bx - 1, 11.5, bx + 1, 13.5, 1.8, 3.4, STL_DK));
  }
  return rotZ(m, rot);
}
export const ESC_TURRET_SPEC: RenderSpec = { w: 34, h: 34, ax: 17, ay: 17, coverage: 6, edgeStep: 0.6, oblique: O, contrast: 'punchy', shadowReach: 30, maxColours: 16 };

/** Fan rotor sprite: shroud identical to the hull's plus blades at `angle` (or stopped, bent and scorched). */
export function fanMesh(r: number, h: number, angle: number, state: 'spin' | 'dead' = 'spin'): Mesh {
  const m: Mesh = [];
  m.push(...slab(se(0, 0, r - 1.5, r - 1.5, 2, 20), 0, 1, RUB));
  m.push(...ring(0, 0, r - 2.6, r, 0, h, RIM, 24, STL_DK));
  m.push(...ring(0, 0, r - 2.6, r - 1.6, h, h + 0.6, RIM_HI, 24));
  const zb = h * 0.55;
  const blades = 4;
  const R = r - 3;
  for (let k = 0; k < blades; k++) {
    const a = angle + (k / blades) * Math.PI * 2 + (state === 'dead' && k === 1 ? 0.5 : 0);
    const len = state === 'dead' && k === 2 ? R * 0.45 : R;
    const c = Math.cos(a), s = Math.sin(a), cl = Math.cos(a + 0.42), sl = Math.sin(a + 0.42);
    const blade: P2[] = [[c * 2, s * 2], [c * len, s * len], [cl * len * 0.92, sl * len * 0.92], [cl * 2.4, sl * 2.4]];
    m.push(...slab(blade.map(([x, y]) => [x, y] as P2), zb, zb + 0.8, state === 'dead' ? RUB_LT : STL));
  }
  m.push(...slab(se(0, 0, 3, 3, 2, 10), zb, zb + 2, state === 'dead' ? RUB : HULL_LT)); // hub
  return m;
}
export const fanSpec = (r: number): RenderSpec => {
  const w = Math.ceil(r * 2 + 6);
  return { w, h: w + 6, ax: w >> 1, ay: w >> 1, coverage: 7, edgeStep: 0.6, oblique: O, contrast: 'punchy', shadowReach: 40, maxColours: 16 };
};

/** Armoured core in its collar (sim core at (0,6), r16). Amber, never aqua: it must not read as a player shot. */
export function coreMesh(state: 'locked' | 'bay' | 'exposed'): Mesh {
  const m: Mesh = [];
  m.push(...prism(ngon(0, 0, 15.5, 15.5, 20, Math.PI / 20), 0, 1.4, { ...HULL_DK }));
  if (state === 'locked') {
    // glowing furnace floor seen through the gaps of six closed iris leaves, and a hot hub
    m.push(...prism(ngon(0, 0, 13.6, 13.6, 18, Math.PI / 18), 1.4, 2, { ...AMB, bias: 1 }));
    for (let k = 0; k < 6; k++) {
      const a0 = (k / 6) * Math.PI * 2 + 0.17, a1 = ((k + 1) / 6) * Math.PI * 2 - 0.17;
      const leaf: P2[] = [[Math.cos(a0) * 4, Math.sin(a0) * 4], [Math.cos(a0) * 13.5, Math.sin(a0) * 13.5], [Math.cos((a0 + a1) / 2) * 14, Math.sin((a0 + a1) / 2) * 14], [Math.cos(a1) * 13.5, Math.sin(a1) * 13.5]];
      m.push(...prism(leaf, 2, 4.2, { ...HULL_DK, topScale: 0.92 }));
    }
    m.push(...prism(ngon(0, 0, 3.6, 3.6, 10, Math.PI / 10), 2, 4.8, { ...AMB, bias: 2 }));
  } else {
    m.push(...prism(ngon(0, 0, 13, 13, 18, Math.PI / 18), 0.5, 2, { ...RUB }));
    // turbine intake: a ring of hot stator vanes round a white-hot hub
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2;
      m.push(...prism([[Math.cos(a) * 4, Math.sin(a) * 4], [Math.cos(a + 0.5) * 11, Math.sin(a + 0.5) * 11], [Math.cos(a + 0.72) * 10, Math.sin(a + 0.72) * 10], [Math.cos(a + 0.2) * 4, Math.sin(a + 0.2) * 4]], 2, 3, { ...AMB, bias: state === 'exposed' ? 1 : 0 }));
    }
    m.push(...prism(ngon(0, 0, 4.4, 4.4, 10, Math.PI / 10), 2, 4.4, { ...AMB, bias: state === 'exposed' ? 3 : 1 }));
  }
  return m;
}
export const CORE_SPEC: RenderSpec = { w: 36, h: 36, ax: 18, ay: 18, coverage: 6, edgeStep: 0.8, oblique: 0, contrast: 'punchy', noCrease: ['core_amber'], maxColours: 14 };

export function shutterMesh(side: -1 | 1, s: Signal = 'red'): Mesh {
  const m: Mesh = [];
  m.push(...box(-7, -13, 7, 13, 0, 3, { ...HULL, topScale: [0.86, 0.92] }));
  m.push(...box(side < 0 ? 4 : -7, -13, side < 0 ? 7 : -4, 13, 3, 3.5, sig(s, 1)));
  return m;
}
export const SHUTTER_SPEC: RenderSpec = { w: 16, h: 28, ax: 8, ay: 14, coverage: 6, edgeStep: 0.8, oblique: 0, contrast: 'punchy' };

/** Gun wreck: the dome blown off its barbette, a glowing ring pit and bent barrel stubs. */
export function gunWreckMesh(v: 0 | 1): Mesh {
  const m: Mesh = [];
  const torn: P2[] = v === 0 ? [[-8, -7], [5, -9], [9, -2], [7, 7], [-3, 9], [-9, 3]] : [[-6, -9], [8, -6], [9, 3], [3, 9], [-8, 7], [-9, -2]];
  m.push(...prism(torn, 0, 2.6, { ...RUB, topScale: 0.84 }));
  m.push(...prism(torn.map(([x, y]) => [x * 0.5, y * 0.5] as P2), 2.6, 2.9, { ...AMB, bias: -1 }));
  m.push(...rotZ(box(-0.9, 2, 0.9, 13, 1, 2.6, STL_DK), v === 0 ? 0.9 : -1.0));
  m.push(...rotZ(box(-0.9, 2, 0.9, 9, 1, 2.4, STL_DK), v === 0 ? -0.4 : 0.55));
  return m;
}
export const GUN_WRECK_SPEC: RenderSpec = { w: 32, h: 32, ax: 16, ay: 16, coverage: 7, edgeStep: 0.8, oblique: O, contrast: 'punchy', noCrease: ['core_amber'] };
