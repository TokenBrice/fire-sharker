// `boss_c4_rail_dome` part sprites (v0.8 b4): the dome crown (8 armour petals, 5 opening frames), the reactor core
// (locked / bay / exposed), the two louvred radiator banks (sim "armor", static), the twin rail cannons (9 direction
// frames, d04 = south), the gun-train car and its derailed wreck, wheel trucks, the fortress bogies (8 rolling frames:
// spoked wheels and coupling rods on the sunlit-side faces), the east-west trestle, and wrecks.
// Hull-anchored parts (crown, core, banks) are modelled in hull coordinates and re-anchored on their socket.

import { box, ngon, prism, quad, rotZ, type Mesh, type P2, type V3 } from '../../mesh.ts';
import type { RenderSpec } from '../../render.ts';
import { turretWreckMesh } from '../bossC3/parts.ts';
import { BANK_Z, CROWN_R, DOME, SOCKETS } from './hull.ts';
import {
  AM, BR, BR_DK, BR_LT, DK, DK_LT, GM, GM_DK, GM_LT, HZ, O, OX, OX_DK, OX_LT, PL, PL_LT,
  domeBand, shift,
} from './lib.ts';

const COMMON = { coverage: 6, edgeStep: 0.8, oblique: O, contrast: 'punchy' } as const;

// ── Crown: the opening top cap of the dome ─────────────────────────────────────────────────────────────────────────

/** Petal opening angle per frame (radians about each petal's outer hinge). */
export const CROWN_OPEN = [0, 0.3, 0.65, 1.0, 1.4] as const;
export function crownMesh(k: number): Mesh {
  const open = CROWN_OPEN[k]!;
  const m: Mesh = [];
  m.push(...domeBand(DOME, 0, CROWN_R, PL, { gap: 0.08, rings: 5, segs: 4, open }));
  // hinge collar: a brass ring at the petal roots
  if (k === 0) m.push(...domeBand({ ...DOME, petals: 1 }, CROWN_R - 1.4, CROWN_R, BR, { gap: 0, rings: 1, segs: 40 }));
  return shift(m, -SOCKETS.core[0], -SOCKETS.core[1]);
}
export const CROWN_SPEC: RenderSpec = { ...COMMON, w: 50, h: 56, ax: 25, ay: 32, shadowReach: 60, maxColours: 16 };

// ── Core: the reactor rising out of its well ────────────────────────────────────────────────────────────────────────

export function coreMesh(state: 'locked' | 'bay' | 'exposed'): Mesh {
  const m: Mesh = [];
  const { cx, cy } = DOME;
  const z = DOME.z0 + DOME.H * 0.78;
  const n = (r: number, k = 16) => ngon(cx, cy, r, r, k, Math.PI / k);
  if (state === 'locked') {
    // sealed iron cap, four amber slits
    m.push(...prism(n(12), z - 1, z + 2.5, { ...DK_LT, topScale: 0.86 }));
    for (const dy of [-5, -1.5, 2, 5.5]) m.push(...box(cx - 7, cy + dy - 0.6, cx + 7, cy + dy + 0.6, z + 2.4, z + 2.8, { ...AM, bias: 1 }));
  } else {
    const hot = state === 'exposed';
    // the reactor rises out of the well: a glowing drum with a white-hot heart and a ring of brass clamps
    m.push(...prism(n(12.5, 20), z - 1, z + (hot ? 6 : 3), { ...DK, topScale: 0.92 }));
    m.push(...prism(n(10, 20), z + (hot ? 6 : 3), z + (hot ? 7.5 : 4), { ...AM, bias: hot ? 0 : -1 }));
    m.push(...prism(n(6.5, 14), z + (hot ? 7.5 : 4), z + (hot ? 9 : 5), { ...AM, bias: hot ? 2 : 1 }));
    m.push(...prism(n(3, 10), z + (hot ? 9 : 5), z + (hot ? 10 : 5.5), { ...AM, bias: hot ? 3 : 1 }));
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + 0.3;
      const px = cx + Math.cos(a) * 11.2, py = cy + Math.sin(a) * 11.2;
      m.push(...box(px - 1.3, py - 1.3, px + 1.3, py + 1.3, z, z + (hot ? 7 : 4), { ...BR }));
    }
  }
  return shift(m, -SOCKETS.core[0], -SOCKETS.core[1]);
}
export const CORE_SPEC: RenderSpec = { ...COMMON, w: 34, h: 38, ax: 17, ay: 19, noCrease: ['core_amber'], maxColours: 14 };

/** Unused by the v0.8 rig (the crown replaces the sliding shutters) but kept as the `replaces` target: one petal leaf. */
export function shutterMesh(side: -1 | 1): Mesh {
  return shift(domeBand(DOME, 0, CROWN_R, PL, { gap: 0.08, rings: 4, segs: 4, only: (i) => i === (side < 0 ? 4 : 0) }), 0, 8);
}
export const SHUTTER_SPEC: RenderSpec = { ...COMMON, w: 24, h: 26, ax: 12, ay: 13 };

// ── Radiator banks (sim "armor" hardpoints): louvred armoured casemates with three needle guns ──────────────────────

/** Built for the left bank (side -1) in hull coordinates, mirrored for the right. */
export function bankMesh(side: -1 | 1, wrecked = false): Mesh {
  const [sx, sy] = SOCKETS.banks[side < 0 ? 0 : 1];
  const z0 = BANK_Z;
  const m: Mesh = [];
  const X = (x: number) => sx + side * x; // x measured outward from the dome
  const P = (pts: readonly P2[]): P2[] => (side < 0 ? pts.map(([x, y]) => [X(x), y] as P2).reverse() : pts.map(([x, y]) => [X(x), y] as P2));
  const lift = (pts: P2[], z: number) => pts.map(([x, y]) => [x, y + z * O] as P2);
  // casemate: sloped outboard face, flat inboard face against the dome
  const body: P2[] = P([[-9, -12], [7, -12], [11, -6], [11, 9], [6, 13], [-9, 13]]);
  const top = wrecked ? 6 : 10;
  m.push(...prism(lift(body, z0 + top), z0, z0 + top, { ...GM, topScale: [0.84, 0.88], sideMat: GM_DK }));
  if (!wrecked) {
    // louvre slats (bold brass bars across the roof), the big lit read of the part
    for (let i = 0; i < 4; i++) {
      const y = -8 + i * 4.4;
      m.push(...prism(lift(P([[-6, y], [7, y], [7, y + 2.2], [-6, y + 2.2]]), z0 + top + 1.2), z0 + top, z0 + top + 1.2, { ...BR_LT }));
    }
    // three needle guns out of the south face, a red-oxide muzzle plate
    m.push(...prism(lift(P([[-6, 11], [8, 11], [8, 14], [-6, 14]]), z0 + 6), z0 + 2, z0 + 6, { ...OX }));
    for (const gx of [-3, 1, 5]) m.push(...prism(lift(P([[gx - 0.7, 13], [gx + 0.7, 13], [gx + 0.7, 19], [gx - 0.7, 19]]), z0 + 4.6), z0 + 3.4, z0 + 4.6, { ...PL_LT }));
  } else {
    // torn open: glowing radiator core, bent slats
    m.push(...prism(lift(P([[-5, -7], [6, -7], [7, 6], [-4, 8]]), z0 + top + 0.4), z0 + top, z0 + top + 0.4, { ...AM, bias: -1 }));
    m.push(...rotZ(prism(lift(P([[-8, -4], [6, -4], [6, -2], [-8, -2]]), z0 + top + 3), z0 + top + 1, z0 + top + 3, { ...BR_DK }), side * 0.5, sx, sy));
    m.push(...rotZ(prism(lift(P([[-4, 4], [9, 4], [9, 6], [-4, 6]]), z0 + top + 2), z0 + top, z0 + top + 2, { ...BR_DK }), -side * 0.35, sx, sy));
  }
  return shift(m, -sx, -sy);
}
export const BANK_SPEC: RenderSpec = { ...COMMON, w: 34, h: 44, ax: 17, ay: 24, shadowReach: 60, maxColours: 16 };

// ── Rail cannons: armoured turret with a long twin-rail barrel wound with brass coils (aims, 9 directions) ──────────

export function cannonMesh(rot: number): Mesh {
  const m: Mesh = [];
  // armoured gun-house: a broad faceted drum with a bright sloped roof, a red-oxide capacitor block at the breech
  const house = ngon(0, -1, 13, 12, 16, Math.PI / 16);
  m.push(...prism(house, 0, 7, { ...GM, topScale: 0.8, topShift: [0, -1.4], sideMat: GM_DK }));
  m.push(...box(-7, -10, 7, -4, 7, 8.4, { ...PL, topScale: [0.9, 0.7] })); // lit rear roof plate
  m.push(...box(-4.5, -3, 4.5, 4, 7, 10, { ...OX_LT, topScale: [0.84, 0.8] }));
  // one heavy barrel housing (bright lit top) with a dark rail slot, two brass coil collars, a red-oxide muzzle yoke
  m.push(...box(-5.2, 3, 5.2, 33, 3.4, 7.4, { ...PL_LT, topScale: [0.82, 1] }));
  m.push(...box(-1, 7, 1, 33.2, 6.8, 7.8, DK));
  for (const cy of [12, 22]) m.push(...box(-6.8, cy, 6.8, cy + 3.4, 3.2, 8.2, { ...BR, topScale: [0.92, 0.8] }));
  m.push(...box(-7, 30.5, 7, 34.5, 3.2, 8.2, { ...OX, topScale: [0.9, 0.8] }));
  return rotZ(m, rot);
}
export const CANNON_SPEC: RenderSpec = { ...COMMON, w: 80, h: 80, ax: 40, ay: 40, edgeStep: 0.9, shadowReach: 60, maxColours: 16 };

/** Burning open barbette (the cannon blown off): reuses the Stage 3 pit geometry in this pack's spec. */
export const pitMesh = (v: 0 | 1): Mesh => turretWreckMesh(v);
export const PIT_SPEC: RenderSpec = { ...COMMON, w: 40, h: 40, ax: 20, ay: 20, coverage: 7, noCrease: ['core_amber'] };

// ── Gun-train car (sim part, slides along its spur) ─────────────────────────────────────────────────────────────────

export function gunCarMesh(): Mesh {
  const m: Mesh = [];
  m.push(...box(-12, -26, 12, 26, 0, 4, { ...OX_DK })); // underframe
  const hull: P2[] = [[-13, -22], [-9, -26], [9, -26], [13, -22], [13, 22], [9, 26], [-9, 26], [-13, 22]];
  m.push(...prism(hull, 3, 12, { ...GM, topScale: [0.8, 0.94], sideMat: GM_DK }));
  m.push(...box(-8, -22, 8, -8, 12, 13.2, { ...GM_LT, topScale: [0.9, 0.86] })); // lit roof plate fore
  // hazard-striped end plates
  for (const s of [-1, 1]) m.push(...box(-10, s < 0 ? -28 : 25, 10, s < 0 ? -25 : 28, 1, 8, { ...HZ }));
  // twin-gun turret, guns trained south-west (broadside toward the player's side of the screen)
  const t = rotZ([
    ...prism(ngon(0, 0, 10, 10, 14, Math.PI / 14), 12, 18, { ...PL, topScale: 0.8, sideMat: GM }),
    ...box(-4, -2, 4, 3.5, 18, 19.4, { ...PL_LT }),
    ...box(-4.2, 6, -1.8, 23, 14, 16, { ...PL_LT }),
    ...box(1.8, 6, 4.2, 23, 14, 16, { ...PL_LT }),
  ], 0.35);
  m.push(...shift(t, 0, 6));
  // needle-curtain launcher: four tubes across the rear deck
  m.push(...box(-8, -21, 8, -15, 12, 15, { ...OX, topScale: [0.94, 0.8] }));
  for (const x of [-5.5, -2, 2, 5.5]) m.push(...prism(ngon(x, -18, 1.3, 1.3, 6), 15, 15.3, { ...DK }));
  return m;
}
export const GUN_CAR_SPEC: RenderSpec = { ...COMMON, w: 44, h: 74, ax: 22, ay: 40, shadowReach: 60, maxColours: 16 };

/** Wheel truck under each end of the gun car, wheels showing past the end plates; frame f moves the tread glint. */
export function truckMesh(f: number): Mesh {
  const m: Mesh = [];
  for (const s of [-1, 1]) {
    const y = s * 24;
    m.push(...box(-9, y - 5, 9, y + 5, 0, 3.4, { ...DK_LT }));
    for (const wx of [-7, 7]) for (const dy of [-3, 3]) {
      m.push(...box(wx - 1.2, y + dy - 2.2, wx + 1.2, y + dy + 2.2, 0, 4.4, { ...DK }));
      const g = ((f + (dy > 0 ? 1 : 0)) & 1) ? -1 : 1;
      m.push(...box(wx - 1, y + dy + g - 0.5, wx + 1, y + dy + g + 0.5, 4.4, 4.6, { ...PL }));
    }
  }
  return m;
}
export const TRUCK_SPEC: RenderSpec = { ...COMMON, w: 26, h: 68, ax: 13, ay: 34, edgeStep: 0.6 };

/** The car knocked off its spur: slewed, its west side down in the cradle, scorched, the turret torn off. */
export function gunCarWreckMesh(): Mesh {
  const src = gunCarMesh().filter((t) => {
    const zMax = Math.max(t.p[0][2], t.p[1][2], t.p[2][2]);
    return zMax <= 13.3; // turret and launcher gone
  });
  const m: Mesh = src.map((t) => ({
    ...t,
    bias: t.mat === 'marking_yellow' ? -1 : Math.min(0, t.bias) - 1,
    p: t.p.map(([x, y, z]) => [x, y, Math.max(0, z - Math.max(0, (-x + 4) * 0.28) - Math.max(0, y - 6) * 0.08)]) as [V3, V3, V3],
  }));
  m.push(...prism(ngon(0, 6, 6.5, 6.5, 10), 9, 9.4, { ...AM, bias: -1 })); // turret ring, burning
  m.push(...rotZ(box(-1, 0, 1, 14, 6, 8, { ...GM_DK }), 1.1, 0, 6)); // a gun barrel lying across the deck
  return rotZ(m, 0.38, 0, 26);
}
export const GUN_CAR_WRECK_SPEC: RenderSpec = { ...COMMON, w: 56, h: 74, ax: 28, ay: 38, noCrease: ['core_amber'], maxColours: 16 };

// ── Fortress bogie: three-axle truck riding an east-west track; the south faces show spoked wheels and the rod ───

/** Frame f of 8: wheel rotation f * 45°. */
export function bogieMesh(f: number): Mesh {
  const m: Mesh = [];
  const th = (f / 8) * Math.PI * 2;
  m.push(...box(-14, -7, 14, 7, 3.6, 7.5, { ...OX, topScale: [0.96, 0.84] })); // red-oxide frame
  m.push(...box(-4, -4, 4, 4, 7.5, 9, { ...GM_LT })); // bolster
  const R = 4.2, cz = 4.2;
  for (const wx of [-9.5, 0, 9.5]) {
    for (const wy of [-6.2, 6.2]) {
      // wheel: a disc in the XZ plane (south face) with a tread band
      const ring = ngon(0, 0, R, R, 14, 0);
      const face = wy > 0 ? wy + 1.4 : wy - 1.4;
      for (let i = 0; i < ring.length; i++) {
        const a = ring[i]!, b = ring[(i + 1) % ring.length]!;
        const A: V3 = [wx + a[0], face, cz + a[1]], B: V3 = [wx + b[0], face, cz + b[1]];
        const A2: V3 = [wx + a[0], wy - 1.4 * Math.sign(wy), cz + a[1]], B2: V3 = [wx + b[0], wy - 1.4 * Math.sign(wy), cz + b[1]];
        m.push(...quad(A, B, B2, A2, { ...DK }));
        m.push({ p: [[wx, face, cz], A, B], mat: 'dark_metal', bias: 0 });
      }
      if (wy > 0) {
        // spokes (two bright bars) and the crank pin, rotated by the frame angle, on the visible south face
        for (const k of [0, 1]) {
          const a = th + (k * Math.PI) / 2;
          const c = Math.cos(a) * (R - 0.6), s = Math.sin(a) * (R - 0.6);
          m.push(...quad([wx - c, face + 0.15, cz - s], [wx + c, face + 0.15, cz + s], [wx + c, face + 0.15, cz + s + 0.9], [wx - c, face + 0.15, cz - s + 0.9], { ...GM_LT }));
        }
        m.push(...box(wx - 0.7, face, wx + 0.7, face + 0.9, cz - 0.7, cz + 0.7, { ...BR_LT }));
      }
    }
  }
  // coupling rod joining the crank pins (bright steel), moving through its circle
  const px = Math.cos(th) * 2.4, pz = Math.sin(th) * 2.4;
  const yR = 6.2 + 1.4 + 0.5;
  m.push(...quad([-9.5 + px, yR, cz + pz - 0.7], [9.5 + px, yR, cz + pz - 0.7], [9.5 + px, yR, cz + pz + 0.7], [-9.5 + px, yR, cz + pz + 0.7], { ...PL_LT }));
  return m;
}
export const BOGIE_SPEC: RenderSpec = { ...COMMON, w: 36, h: 28, ax: 18, ay: 14, edgeStep: 0.6, maxColours: 16 };
export const BOGIE_FRAMES = 8;
/** Screen px of fortress travel per bogie frame (wheel circumference / frames). */
export const BOGIE_PX_PER_FRAME = (2 * Math.PI * 4.2) / BOGIE_FRAMES;

// ── East-west trestle: timber deck on steel stringers, one track, bents dropping into the chasm ────────────────────

export const TRESTLE = { w: 300, half: 150 } as const;
export function trestleMesh(): Mesh {
  const m: Mesh = [];
  const L = TRESTLE.half;
  m.push(...box(-L, -9, L, 9, -6, -2.2, { mat: 'crane_gunmetal', bias: -1 })); // stringers (dark under the ties)
  for (let x = -L; x < L; x += 4) m.push(...box(x, -10, x + 2.8, 10, -2.2, -0.6, { mat: 'teak', bias: -1 }));
  for (const y of [-6.2, 6.2]) m.push(...box(-L, y - 0.8, L, y + 0.8, -0.6, 0.8, { mat: 'naval_steel' }));
  // lattice parapet girders along both edges (lit top chord)
  for (const y of [-11, 11]) m.push(...box(-L, y - 1, L, y + 1, -6, 0.4, { mat: 'crane_gunmetal' }));
  // bents: legs and cross-bracing dropping into the chasm on the south side (seen under the oblique lift)
  for (let x = -L + 8; x < L; x += 26) {
    for (const lx of [x, x + 22]) m.push(...box(lx - 1, 9.5, lx + 1, 11.5, -44, -6, { mat: 'crane_gunmetal', bias: -1 }));
    const brace = (x0: number, z0: number, x1: number, z1: number) =>
      m.push(...quad([x0, 11.6, z0], [x1, 11.6, z1], [x1, 11.6, z1 + 1.4], [x0, 11.6, z0 + 1.4], { mat: 'crane_gunmetal', bias: -1 }));
    brace(x, -42, x + 22, -8);
    brace(x + 22, -42, x, -8);
  }
  return m;
}
export const TRESTLE_SPEC: RenderSpec = { ...COMMON, w: 304, h: 48, ax: 152, ay: 14, edgeStep: 1.2, shadowReach: 40, contrast: 'punchy' };
