// Light tank, Track L: hull (tracks, chamfered body, engine grille) and a separate turret.
// Facing DOWN (+y = front). Turret pivot is the model origin; it sits at TURRET_RING on the hull.

import { box, lathe, ngon, prism, recolor, rotZ, translate, type Mesh, type P2 } from '../mesh.ts';
import type { Decal, RenderSpec } from '../render.ts';

const OLIVE = { mat: 'armor_khaki' };
const DARK = { mat: 'dark_metal' };
const YEL = { mat: 'marking_yellow' };

/** Turret ring centre relative to the hull origin (hull facing down). */
export const TANK_TURRET_RING: P2 = [0, -2];

function track(x0: number, x1: number): Mesh {
  const out: Mesh = [];
  // links: alternating 2 px dark tread plates (lit left tread slightly brighter than shadowed right tread)
  const isRight = x0 > 0;
  for (let y = -15; y < 15; y += 2) {
    const alt = ((y + 15) / 2) % 2 === 0;
    out.push(...box(x0, y, x1, y + 2, 0, 3.4, { ...DARK, bias: isRight ? (alt ? 0 : -1) : (alt ? 1 : 0), topScale: [0.84, 1] }));
  }
  return out;
}

export function tankHullMesh(): Mesh {
  const m: Mesh = [];
  m.push(...track(-13, -8.5), ...track(8.5, 13));
  // hull body with long front glacis, chamfered nose, driver viewport slit, and crisp sloped flanks
  const body: P2[] = [[-9, -13.5], [9, -13.5], [9, 9.5], [6, 13.5], [-6, 13.5], [-9, 9.5]];
  m.push(...prism(body, 0, 6.2, { ...OLIVE, bias: 0, sideMat: { ...OLIVE, bias: -1 }, topScale: [0.8, 0.78], topShift: [0, -1.5] }));
  // armored driver vision slit on front glacis
  m.push(...box(-3.2, 9.2, 3.2, 10.6, 4.8, 5.8, DARK));
  // raised engine deck with 1 px grille slats (on the pixel grid)
  m.push(...box(-6, -13, 6, -5, 6.2, 6.8, OLIVE));
  for (const y of [-12, -10, -8]) m.push(...box(-5, y, 5, y + 1, 6.8, 7.1, DARK));
  m.push(...box(-6, -15, -3, -13, 1.5, 3.8, DARK));
  m.push(...box(3, -15, 6, -13, 1.5, 3.8, DARK));
  // tool box on the left flank, headlights on the glacis corners
  m.push(...box(-8, 2, -6, 8, 5, 6.6, { ...OLIVE, bias: 1 }));
  m.push(...box(-6, 11, -4, 13, 3.6, 4.8, YEL));
  m.push(...box(4, 11, 6, 13, 3.6, 4.8, YEL));
  return m;
}

export function tankTurretMesh(): Mesh {
  const m: Mesh = [];
  // angular cast turret: wide cheeks, narrower front, rear bustle (rich mid-khaki roof so sunlit bevel gleams)
  const body: P2[] = [[-4, 5], [4, 5], [7, 1.5], [7.2, -3.5], [5, -7.5], [-5, -7.5], [-7.2, -3.5], [-7, 1.5]];
  m.push(...prism(body, 6.2, 11.0, { ...OLIVE, bias: 0, sideMat: { ...OLIVE, bias: -1 }, topScale: [0.74, 0.74], topShift: [0, -0.4] }));
  // mantlet + thick barrel + prominent dark muzzle brake
  m.push(...box(-3.2, 4, 3.2, 6.8, 7.0, 9.8, { ...OLIVE, topScale: [0.8, 0.7] }));
  m.push(...lathe([[6.5, 1.5], [11.2, 1.5]], 12, { ...OLIVE, cz: 8.4 }));
  m.push(...lathe([[11.2, 2.2], [13.2, 2.2]], 12, { ...DARK, cz: 8.4 }));
  // commander cupola (raised, lit rim) with dark hatch, and a loader hatch
  m.push(...prism(ngon(-2.8, -3, 2.4, 2.4, 10), 11.0, 12.6, { ...OLIVE, bias: 1, topScale: 0.8 }));
  m.push(...prism(ngon(-2.8, -3, 1.3, 1.3, 8), 12.6, 12.8, DARK));
  m.push(...box(2, -5, 4, -3, 11.0, 11.4, DARK));
  return m;
}

export const TANK_HULL_SPEC: RenderSpec = { w: 28, h: 32, ax: 14, ay: 16, coverage: 7, contrast: 'punchy' };
export const TANK_HULL_DIR_SPEC: RenderSpec = { w: 42, h: 42, ax: 21, ay: 21, coverage: 7, contrast: 'punchy' };
export const TANK_TURRET_SPEC: RenderSpec = { w: 30, h: 30, ax: 15, ay: 15, coverage: 7, contrast: 'punchy' };

export function tankTurretFrame(dir: number): Mesh {
  return rotZ(tankTurretMesh(), (dir * Math.PI) / 8);
}

export function tankHullFrame(dir: number): Mesh {
  return rotZ(tankHullMesh(), (dir * Math.PI) / 8);
}

/** Burnt-out wreck: scorched hull, turret blown off onto the ground beside it, a thrown track, embers inside. */
export function tankWreck(): { mesh: Mesh; decals: Decal[] } {
  const hull = recolor(
    // thrown right track: drop its front half
    tankHullMesh().filter((t) => !(t.p[0][0] >= 8.4 && t.p[0][1] > -1)),
    (t) => (t.mat === 'armor_khaki' ? { mat: 'olive', bias: t.bias - 1 } : t.mat === 'marking_yellow' ? null : { mat: 'dark_metal', bias: t.bias - 1 }),
  );
  const turret = recolor(translate(rotZ(tankTurretMesh(), 2.5), [-3, 7, -2.6]), (t) =>
    t.mat === 'armor_khaki' ? { mat: 'olive', bias: t.bias - 1 } : { mat: 'dark_metal', bias: 0 },
  );
  // blown-open turret ring: a dark hole in the hull roof
  const ring = prism(ngon(TANK_TURRET_RING[0], TANK_TURRET_RING[1], 4.2, 4.2, 10), 6, 6.2, { mat: 'dark_metal', bias: -2 });
  const decals: Decal[] = [
    // scorch on the glacis and engine deck
    { at: [3, 7, 4], px: [[0, 0, 'dark_metal', 0], [1, 0, 'dark_metal', 0], [0, 1, 'dark_metal', 0], [1, 1, 'dark_metal', 1], [2, 1, 'dark_metal', 1]] },
    { at: [-1, -3, 6.2], px: [[0, 0, 'livery_red', 4], [1, 0, 'livery_red', 3], [0, 1, 'livery_red', 3], [1, 1, 'livery_red', 2], [-1, 1, 'livery_red', 2]] },
    { at: [-4, -11, 6.8], px: [[0, 0, 'livery_red', 2], [1, 0, 'livery_red', 2]] },
  ];
  return { mesh: [...hull, ...turret, ...ring], decals };
}
