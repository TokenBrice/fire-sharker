// `boss_s5_cryo_carrier` part sprites (v0.8 k5): the aft heavy twin cannons (sim turrets fl/fr, aimed 3-way diamonds)
// and the bow cryo-mortars (sim turrets rl/rr, 4-orb curtains), 16 direction frames each (d00 = north, clockwise,
// d08 = south); the two cryo pylons (static frost-crystal emitters); the cryo-reactor core (locked / bay / exposed) and
// its sliding armoured leaves; turret and pylon wrecks.
// Every mesh is built around its own socket: model origin (0,0,0) = sprite anchor = the socket roof on screen.

import { box, ngon, prism, rotZ, type Mesh, type P2 } from '../../mesh.ts';
import type { Frame, RenderSpec } from '../../render.ts';
import { AMB, FROST, GL, GL_HI, HULL, HULL_DK, HULL_LT, IRON, IRON_DK, IRON_LT, O, ORG, ORG_LT, setHex, setPx } from './lib.ts';

/** Rotation for direction frame `d` of a 16 set (meshes are authored pointing south). */
export const dir16 = (d: number): number => ((d - 8) * Math.PI) / 8;

/** Aft heavy cannon: an armoured wedge house on a turntable, twin long barrels, orange cheek flashes, rimed roof edge. */
export function gunMesh(rot: number): Mesh {
  const m: Mesh = [];
  m.push(...prism(ngon(0, 0, 10.5, 10.5, 18, Math.PI / 18), 0, 1.6, { ...IRON })); // turntable ring
  const house: P2[] = [[-8, -9], [8, -9], [10.5, -4], [10.5, 3], [7, 8.5], [-7, 8.5], [-10.5, 3], [-10.5, -4]];
  m.push(...prism(house, 1.6, 7, { ...HULL, topScale: [0.82, 0.78], topShift: [0, -1.2], sideMat: HULL_DK }));
  m.push(...box(-6.8, -8.2, 6.8, -1.5, 7, 7.8, { ...FROST, topScale: [0.92, 0.85] })); // ice-white armoured turret crown
  m.push(...box(-10, -2, -7.6, 3, 5.6, 6.6, ORG_LT)); // signal cheek flashes
  m.push(...box(7.6, -2, 10, 3, 5.6, 6.6, ORG_LT));
  for (const bx of [-3, 3]) {
    m.push(...box(bx - 1.6, 6.5, bx + 1.6, 10, 2.6, 5.4, HULL_DK)); // mantlet
    m.push(...box(bx - 1, 9, bx + 1, 22, 3.4, 5, IRON_LT));
    m.push(...box(bx - 1.4, 20, bx + 1.4, 23, 3.2, 5.3, IRON)); // muzzle brake
  }
  m.push(...box(-3, -6, 3, -1.5, 7.8, 8.8, HULL_DK)); // dark commander's cupola on pale roof
  return rotZ(m, rot);
}
export const GUN_SPEC: RenderSpec = { w: 52, h: 52, ax: 26, ay: 26, coverage: 6, edgeStep: 0.7, oblique: O, contrast: 'punchy', shadowReach: 40, maxColours: 16, noCrease: ['cryo_frost'] };

/** Bow cryo-mortar: a squat box launcher on a turntable, 2×2 fat tubes with orange muzzle rings. */
export function mortarMesh(rot: number): Mesh {
  const m: Mesh = [];
  m.push(...prism(ngon(0, 0, 10.5, 10.5, 18, Math.PI / 18), 0, 1.6, { ...IRON }));
  const house: P2[] = [[-9.5, -8], [9.5, -8], [9.5, 5], [6.5, 8], [-6.5, 8], [-9.5, 5]];
  m.push(...prism(house, 1.6, 6.4, { ...HULL, topScale: [0.86, 0.84], sideMat: HULL_DK }));
  m.push(...box(-8.5, -7.5, 8.5, -5, 6.4, 7, { ...FROST, topScale: [0.95, 0.7] }));
  // two fat cryo-mortar tubes, raised toward the muzzle, with solid signal-orange muzzle caps
  for (const tx of [-4.2, 4.2]) {
    m.push(...box(tx - 3, -3, tx + 3, 9, 4, 8.6, { ...IRON_LT, topScale: [0.86, 0.96] }));
    m.push(...box(tx - 3.1, 8, tx + 3.1, 11, 4, 9, ORG));
  }
  m.push(...box(-1.2, -6, 1.2, 4, 6.4, 8.2, HULL_LT)); // sight rail between the tubes
  return rotZ(m, rot);
}
export const MORTAR_SPEC: RenderSpec = { w: 40, h: 40, ax: 20, ay: 20, coverage: 6, edgeStep: 0.7, oblique: O, contrast: 'punchy', shadowReach: 36, maxColours: 16, noCrease: ['cryo_frost'] };

/** Cryo pylon: an iron emitter mast on its barbette, orange collar, a tall faceted frost crystal head. */
export function pylonMesh(): Mesh {
  const m: Mesh = [];
  m.push(...prism(ngon(0, 0, 7.5, 7.5, 16, Math.PI / 16), 0, 2, { ...IRON }));
  for (let k = 0; k < 3; k++) { // tripod fins
    const a = (k / 3) * Math.PI * 2 + Math.PI / 6;
    m.push(...prism([[Math.cos(a) * 2, Math.sin(a) * 2], [Math.cos(a) * 7.2, Math.sin(a) * 7.2], [Math.cos(a + 0.35) * 6.5, Math.sin(a + 0.35) * 6.5], [Math.cos(a + 0.4) * 2, Math.sin(a + 0.4) * 2]], 2, 5, { ...HULL_DK, topScale: 0.7 }));
  }
  m.push(...prism(ngon(0, 0, 3.2, 3.2, 12, 0), 2, 10, { ...IRON_LT, sideMat: IRON }));
  m.push(...prism(ngon(0, 0, 4.4, 4.4, 14, 0), 8, 9.6, ORG)); // collar
  return m;
}
/**
 * The pylon's frost crystal, stamped by hand onto the rendered mast (a tall faceted spike reads better drawn than
 * rasterised at this size): lit west facet frost-white, shade east facet ice-blue, dark outline on the shadow side.
 */
export function paintCrystal(f: Frame, ax: number, ay: number): void {
  const H = 13, top = ay - 4 - H; // tip row; the base sits on the collar
  for (let j = 0; j <= H; j++) {
    const half = j < 8 ? Math.floor((j + 1) / 2.4) : Math.max(1, Math.round((H - j) * 0.9));
    const y = top + j;
    for (let dx = -half; dx <= half; dx++) {
      const x = ax + dx;
      const tone = dx < 0 ? 4 : dx === 0 ? (j < 6 ? 4 : 3) : j < 4 ? 3 : 2;
      setPx(f, x, y, 'cryo_frost', tone);
    }
    setHex(f, ax + half + 1, y, '#0b0d1a');
  }
  setHex(f, ax, top - 1, '#0b0d1a');
  for (let dx = -2; dx <= 2; dx++) setHex(f, ax + dx, top + H + 1, '#0b0d1a');
}
export const PYLON_SPEC: RenderSpec = { w: 28, h: 40, ax: 14, ay: 28, coverage: 6, edgeStep: 0.7, oblique: O, contrast: 'punchy', shadowReach: 40, maxColours: 16, noCrease: ['cryo_frost'] };

/** Cryo-reactor drum in its well: iron ring with coolant clamps, a cold cyan-white glowing core. */
function reactor(m: Mesh, hot: boolean): void {
  m.push(...prism(ngon(0, 0, 16.5, 16.5, 24, Math.PI / 24), 0, 1.2, { ...IRON_DK }));
  m.push(...prism(ngon(0, 0, 14.5, 14.5, 22, Math.PI / 22), 1.2, 2.6, { ...IRON }));
  for (let k = 0; k < 8; k++) { // coolant clamps
    const a = (k / 8) * Math.PI * 2 + Math.PI / 8;
    const c = Math.cos(a), s = Math.sin(a);
    m.push(...prism([[c * 11, s * 11], [c * 15, s * 15], [Math.cos(a + 0.22) * 15, Math.sin(a + 0.22) * 15], [Math.cos(a + 0.22) * 11, Math.sin(a + 0.22) * 11]], 2.6, 3.6, k % 2 ? ORG : IRON_LT));
  }
  m.push(...prism(ngon(0, 0, 10.5, 10.5, 20, 0), 2.6, 3.2, { mat: 'glass', bias: hot ? 0 : -1 }));
  // rings of the cold core: cyan to ice-white at the heart
  m.push(...prism(ngon(0, 0, 8, 8, 18, 0), 3.2, 4, { mat: 'glass', bias: hot ? 1 : 0 }));
  m.push(...prism(ngon(0, 0, 5, 5, 14, 0), 4, 4.8, hot ? GL_HI : GL));
  m.push(...prism(ngon(-0.5, -0.5, 2.4, 2.4, 10, 0), 4.8, 5.4, hot ? { mat: 'livery_ivory', bias: 4 } : GL_HI));
}

/** One armoured leaf (closed position) of the reactor well: navy plate, a rimed rib, an orange stripe on its leading edge. */
function leaf(side: -1 | 1, m: Mesh, ox = 0): void {
  const x0 = side < 0 ? -16 + ox : ox, x1 = x0 + 16;
  m.push(...box(x0, -15, x1, 15, 3, 6, { ...HULL, topScale: [0.92, 0.95] }));
  const outer = side < 0 ? x0 + 1 : x1 - 3.4;
  for (const y of [-13, -5, 3, 11]) m.push(...box(outer, y - 1.2, outer + 2.4, y + 1.2, 6, 6.4, ORG_LT)); // hazard ticks
  const rib = side < 0 ? x0 + 6 : x1 - 9;
  m.push(...box(rib, -13, rib + 3, 13, 6, 7.2, { ...FROST, topScale: [0.75, 0.96] }));
}

export function coreMesh(state: 'locked' | 'bay' | 'exposed'): Mesh {
  const m: Mesh = [];
  reactor(m, state === 'exposed');
  if (state === 'locked') {
    leaf(-1, m); leaf(1, m);
    m.push(...box(-1, -14, 1, 14, 6.2, 6.5, GL_HI)); // cold light leaking through the seam
  }
  return m;
}
export const CORE_SPEC: RenderSpec = { w: 38, h: 38, ax: 19, ay: 19, coverage: 6, edgeStep: 0.8, oblique: 0, contrast: 'punchy', noCrease: ['glass', 'livery_ivory'], maxColours: 16 };

export function shutterMesh(side: -1 | 1): Mesh {
  const m: Mesh = [];
  leaf(side, m, side < 0 ? 8 : -8);
  return m;
}
export const SHUTTER_SPEC: RenderSpec = { w: 18, h: 32, ax: 9, ay: 16, coverage: 6, edgeStep: 0.8, oblique: 0, contrast: 'punchy' };

/** Turret wreck: the house blown off its turntable, a glowing frost-burnt pit and bent barrel stubs. */
export function turretWreckMesh(v: 0 | 1): Mesh {
  const m: Mesh = [];
  const torn: P2[] = v === 0 ? [[-9, -7], [5, -10], [10, -2], [8, 8], [-3, 10], [-10, 3]] : [[-6, -10], [9, -6], [10, 3], [3, 10], [-9, 7], [-10, -2]];
  m.push(...prism(torn, 0, 2.6, { ...IRON, topScale: 0.84 }));
  m.push(...prism(torn.map(([x, y]) => [x * 0.5, y * 0.5] as P2), 2.6, 2.9, { ...AMB, bias: -1 }));
  m.push(...prism(torn.map(([x, y]) => [x * 0.22 + 2, y * 0.22 - 2] as P2), 2.9, 3.1, FROST)); // rime crust on the lip
  m.push(...rotZ(box(-1, 2, 1, 14, 1, 2.6, IRON_LT), v === 0 ? 0.9 : -1.0));
  m.push(...rotZ(box(-1, 2, 1, 9, 1, 2.4, IRON_LT), v === 0 ? -0.4 : 0.55));
  return m;
}
export const WRECK_SPEC: RenderSpec = { w: 34, h: 34, ax: 17, ay: 17, coverage: 7, edgeStep: 0.8, oblique: O, contrast: 'punchy', noCrease: ['core_amber', 'cryo_frost'] };

/** Pylon wreck: the crystal shattered, a stump with its collar and ice shards scattered round. */
export function pylonWreckMesh(): Mesh {
  const m: Mesh = [];
  m.push(...prism(ngon(0, 0, 7.5, 7.5, 16, Math.PI / 16), 0, 2, { ...IRON }));
  m.push(...prism([[-3, -2], [2, -3.5], [3.4, 1], [0, 3], [-3, 1.6]], 2, 5, { ...IRON_LT, sideMat: IRON }));
  m.push(...prism(ngon(0, 0, 4.4, 4.4, 12, 0), 4, 5, { mat: 'livery_orange', bias: -1 }));
  for (const [x, y, a] of [[-7, 5, 0.3], [6, -6, 1.2], [8, 4, 2.4], [-5, -7, 4]] as const) {
    m.push(...rotZ(prism([[-1.5, -0.8], [1.8, 0], [-1.5, 0.8]], 0, 1.4, FROST), a).map((t) => ({ ...t, p: t.p.map(([px, py, pz]) => [px + x, py + y, pz]) as typeof t.p })));
  }
  return m;
}
