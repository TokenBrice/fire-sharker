// enemy_light_tank, Track L: mature military olive-drab light tank for the Stage 2 pack
// (shared 16-dir convention, d00 = facing up, clockwise). Preserves the exact outer geometry of
// tools/spritegen/units/tank.ts so hit-geometry bounds stay invariant while upgrading the palette
// and armor detailing away from the Phase 1 pilot lime khaki.

import { box, lathe, ngon, prism, type Mesh, type P2 } from '../../mesh.ts';
import type { Decal, RenderSpec } from '../../render.ts';
import { TANK_TURRET_RING, tankWreck } from '../tank.ts';
import { M } from './parts.ts';

const ARMOR = M('gantry_olive');
const METAL = M('crane_gunmetal');
const DARK = M('dark_metal');
const OXIDE = M('crane_oxide');
const BRASS = M('brass_bronze');

export const LIGHT_TANK_RING = TANK_TURRET_RING;
export const LIGHT_TANK_HULL_SPEC: RenderSpec = { w: 42, h: 42, ax: 21, ay: 21, coverage: 7, contrast: 'punchy' };
export const LIGHT_TANK_TURRET_SPEC: RenderSpec = { w: 30, h: 30, ax: 15, ay: 15, coverage: 7, contrast: 'punchy' };
export const LIGHT_TANK_WRECK_SPEC: RenderSpec = { w: 28, h: 32, ax: 14, ay: 16, coverage: 7, contrast: 'punchy' };

function treadRun(x0: number, x1: number): Mesh {
  const out: Mesh = [];
  // alternating 2 px dark gunmetal tread plates (lit left tread slightly brighter than shadowed right tread)
  const isRight = x0 > 0;
  for (let y = -15; y < 15; y += 2) {
    const alt = ((y + 15) / 2) % 2 === 0;
    out.push(...box(x0, y, x1, y + 2, 0, 3.4, { ...DARK, bias: isRight ? (alt ? 0 : -1) : (alt ? 1 : 0), topScale: [0.84, 1] }));
  }
  return out;
}

export function lightTankHull(): Mesh {
  const m: Mesh = [];
  m.push(...treadRun(-13, -8.5), ...treadRun(8.5, 13));
  // hull body: exact outer footprint with chamfered glacis and deeper olive-drab side shadows
  const body: P2[] = [[-9, -13.5], [9, -13.5], [9, 9.5], [6, 13.5], [-6, 13.5], [-9, 9.5]];
  m.push(...prism(body, 0, 6.2, { ...ARMOR, bias: 0, sideMat: { ...ARMOR, bias: -1 }, topScale: [0.8, 0.78], topShift: [0, -1.5] }));
  // subtle tactical oxide trim band along the upper glacis step
  m.push(...box(-5.5, 6.6, 5.5, 8.2, 6.2, 6.5, { ...OXIDE, bias: 0 }));
  // armored driver vision slit on front glacis
  m.push(...box(-3.2, 9.2, 3.2, 10.6, 4.8, 5.8, DARK));
  // raised engine deck with gunmetal frame and recessed dark grille slats
  m.push(...box(-6, -13, 6, -5, 6.2, 6.8, { ...ARMOR, bias: -1 }));
  for (const y of [-12, -10, -8]) m.push(...box(-5, y, 5, y + 1, 6.8, 7.1, DARK));
  // rear exhaust boxes
  m.push(...box(-6, -15, -3, -13, 1.5, 3.8, DARK));
  m.push(...box(3, -15, 6, -13, 1.5, 3.8, DARK));
  // stowage box on the left flank (brass/bronze clasp trim) and armored brass-lensed headlights
  m.push(...box(-8, 2, -6, 8, 5, 6.6, { ...BRASS, bias: -1, topScale: [0.82, 0.9] }));
  m.push(...box(-6, 11, -4, 13, 3.6, 4.8, { ...BRASS, bias: 1 }));
  m.push(...box(4, 11, 6, 13, 3.6, 4.8, { ...BRASS, bias: 1 }));
  return m;
}

export function lightTankTurret(): Mesh {
  const m: Mesh = [];
  // cast angular turret: olive drab with crisp beveled roof so sunlit NW face catches highlight
  const body: P2[] = [[-4, 5], [4, 5], [7, 1.5], [7.2, -3.5], [5, -7.5], [-5, -7.5], [-7.2, -3.5], [-7, 1.5]];
  m.push(...prism(body, 6.2, 11.0, { ...ARMOR, bias: 0, sideMat: { ...ARMOR, bias: -1 }, topScale: [0.74, 0.74], topShift: [0, -0.4] }));
  // rear bustle tactical oxide identification stripe
  m.push(...box(-3.8, -6.5, 3.8, -5.0, 11.0, 11.3, { ...OXIDE, bias: 0 }));
  // armored gunmetal mantlet, gun barrel, and dark muzzle brake
  m.push(...box(-3.2, 4, 3.2, 6.8, 7.0, 9.8, { ...METAL, bias: 0, topScale: [0.8, 0.7] }));
  m.push(...lathe([[6.5, 1.5], [11.2, 1.5]], 12, { ...METAL, bias: 0, cz: 8.4 }));
  m.push(...lathe([[11.2, 2.2], [13.2, 2.2]], 12, { ...DARK, cz: 8.4 }));
  // commander cupola with brass optics rim and dark hatch, plus dark loader hatch
  m.push(...prism(ngon(-2.8, -3, 2.4, 2.4, 10), 11.0, 12.6, { ...BRASS, bias: 0, topScale: 0.8 }));
  m.push(...prism(ngon(-2.8, -3, 1.3, 1.3, 8), 12.6, 12.8, DARK));
  m.push(...box(2, -5, 4, -3, 11.0, 11.4, DARK));
  return m;
}

export const lightTankWreck = (): { mesh: Mesh; decals: Decal[] } => tankWreck();
