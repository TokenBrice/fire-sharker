// Core Stage 6 final boss `boss_s6_otakebi`, v0.8 k6 rebuild: a colossal sky dreadnought seen from far above, bow
// down-screen toward the player. Track L geometry with oblique lift `O`: every roof is placed by its SCREEN position, so
// the sim sockets land exactly where the sim puts them; walls hang south of their roofs and show as faces.
//
// Sim sockets (screen px from the boss origin; READ-ONLY sim data in src/content/bosses.ts):
//   core (0,0) r16 · front wing batteries (±52,16) r11 · rear wing batteries (±50,-18) r11 · phase-2 pylons (±26,6) r11.
//   Hull contact box 36x22 px. Core attacks leave the origin.
// The ship is drawn as the HULL (keel, armoured glove carrying the four batteries, the twin engine booms and the
// towering citadel: everything that never moves) plus, per side, the OUTER WING, rendered at every sweep angle of the
// jet-mode transformation and drawn by the overlay under the hull. Variants A and C exist only for the studies.

import { lathe, type Mesh, type P2 } from '../../mesh.ts';
import type { Decal, RenderSpec } from '../../render.ts';
import { CASTER } from '../../render.ts';
import {
  AM, BR, BR_DK, BR_LT, GL, GL_LT, IR, IR_DK, IR_LT, NV, NV_DK, NV_LT, NV_XD, O, RD, RD_DK, RD_LT,
  at, mirrorOutline, mirrorX, patch, place, ring, turnPt, ublock, uslab,
  type Comp, type Mat, type Turn,
} from './lib.ts';

export type Variant = 'A' | 'B' | 'C';

/** Sim sockets (screen px). Tests pin these against the sim definition. */
export const SOCKETS = {
  core: [0, 0],
  front: [[-52, 16], [52, 16]],
  rear: [[-50, -18], [50, -18]],
  pylon: [[-26, 6], [26, 6]],
} as const;

/** Heights (model px): wing plates, glove, hull deck, citadel tiers, boom (nacelle) top. */
export const Z = { wing: 10, glove: 13, deck: 20, t1: 34, t2: 47, t3: 59, t4: 68, crown: 74, boom: 28 } as const;

/** Engine booms (screen px, right side; mirrored): nacelle axis x, intake y, nozzle y, radius. */
export const BOOM = { x: 84, intake: 64, nozzle: -36, r: 14 } as const;
/** Outer wing pivot on the boom's outer flank (right side; mirrored) and the jet-mode sweep (radians, aft). */
export const PIVOT = [96, 20] as const;
export const SWEEP_FRAMES = 4;
export const JET_SWEEP = 0.6;
/** While it sweeps, the wing also slides aft and inboard along its track (screen px at full sweep, right side). */
export const JET_SLIDE = [0, -10] as const;
export const sweepOf = (k: number): number => (JET_SWEEP * k) / (SWEEP_FRAMES - 1);
const wingTurn = (s: 1 | -1, pivot: readonly [number, number], a: number): Turn => {
  const f = a / JET_SWEEP;
  return { cx: s * pivot[0], cy: pivot[1], a: -s * a, dx: s * JET_SLIDE[0] * f, dy: JET_SLIDE[1] * f };
};

/** Render-only machinery positions (screen px from the origin); the overlay and the tests use the same numbers. */
export const MACHINE = {
  /** nozzle centres where the boom thruster flames start */
  booms: [[-84, -39], [84, -39]],
  /** missile cells on the forward deck: [x, y] of each launcher block (2 x 3 cells) */
  missiles: [[-14, 34], [14, 34]],
  /** bow lamp and the citadel crown beacon */
  bow: [0, 76],
  beacon: [0, -52],
} as const;

/** Both sides of a feature: `f(+1)` builds the right one, `f(-1)` the left one. */
const both = (f: (s: 1 | -1) => Comp[]): Comp[] => [...f(-1), ...f(1)];
const side = (poly: readonly P2[], s: 1 | -1): P2[] => (s > 0 ? [...poly] : mirrorX(poly));
const nose = (cx: number, cz: number) => ({ cx, cz, rz: 1, halfTop: true });

/** Chamfered rectangle outline (screen). */
export function octo(x0: number, y0: number, x1: number, y1: number, c: number): P2[] {
  return [[x0 + c, y0], [x1 - c, y0], [x1, y0 + c], [x1, y1 - c], [x1 - c, y1], [x0 + c, y1], [x0, y1 - c], [x0, y0 + c]];
}

// ── Engines ────────────────────────────────────────────────────────────────────────────────────────────────────────

/** Enormous boom nacelle: black armoured barrel swelling amidships, brass intake lip around a black mouth with a brass
 *  spinner (it faces the player), a crimson band aft and a petal nozzle with a dark throat at the stern. */
export function nacelle(x: number, intake: number, nozzle: number, r: number, zc: number): Comp[] {
  const top = zc + r;
  const len = intake - nozzle;
  const prof: P2[] = [
    [nozzle, r * 0.64], [nozzle + 4, r * 0.74], [nozzle + 14, r * 0.8], [nozzle + len * 0.5, r * 0.88], [intake - 30, r * 0.92], [intake - 26, r],
    [intake - 9, r], [intake, r * 0.94],
  ];
  return [
    { z: top, mesh: lathe(prof, 22, { ...IR_DK, ...nose(x, zc) }) },
    // crimson band aft, brass collar forward
    { z: top + 0.3, mesh: lathe([[nozzle + 15, r * 0.8 + 0.3], [nozzle + 21, r * 0.82 + 0.3]], 22, { ...RD, ...nose(x, zc) }) },
    { z: top + 0.3, mesh: lathe([[intake - 27, r + 0.3], [intake - 24, r + 0.3]], 22, { ...BR_LT, ...nose(x, zc) }) },
    // brass intake lip (bow end, toward the player), the black mouth and a brass spinner
    { z: top + 0.2, mesh: lathe([[intake - 3, r * 0.94], [intake + 1, r * 0.92], [intake + 3, r * 0.8]], 22, { ...BR, ...nose(x, zc) }) },
    { z: top + 0.2, mesh: lathe([[intake + 3, r * 0.8], [intake + 3.05, 0.5]], 22, { ...IR_DK, ...nose(x, zc) }) },
    { z: top + 0.2, mesh: lathe([[intake + 0.5, r * 0.36], [intake + 4, r * 0.22], [intake + 6, 0.4]], 14, { ...BR_LT, ...nose(x, zc) }) },
    // petal nozzle (stern end, aft = up-screen): brass ring around the throat
    { z: top, mesh: lathe([[nozzle - 3, r * 0.56], [nozzle - 0.5, r * 0.72], [nozzle + 0.5, r * 0.7]], 22, { ...BR_DK, ...nose(x, zc) }) },
  ];
}

/** Wingtip booster pod (stays aligned with the flight path whatever the sweep): ignites in jet mode. */
export const POD = { r: 5, fore: 12, aft: -11, z: Z.wing + 1 } as const;
function boosterPod(x: number, y: number): Comp[] {
  const zc = POD.z, r = POD.r;
  return [
    { z: zc + r, mesh: lathe([[y + POD.aft, r * 0.7], [y + POD.aft + 3, r], [y + POD.fore - 4, r], [y + POD.fore, r * 0.55]], 14, { ...IR, ...nose(x, zc) }) },
    { z: zc + r + 0.2, mesh: lathe([[y + POD.fore - 6, r + 0.2], [y + POD.fore - 3.5, r + 0.2]], 14, { ...RD_LT, ...nose(x, zc) }) },
    { z: zc + r + 0.2, mesh: lathe([[y + POD.aft - 1.5, r * 0.6], [y + POD.aft + 0.5, r * 0.78]], 14, { ...BR, ...nose(x, zc) }) },
  ];
}

// ── The citadel (shared by every variant) ─────────────────────────────────────────────────────────────────────────

/** Citadel tiers [x0, y0, x1, y1, chamfer, z0, z1]: a stepped sky castle north of the core gate. */
export const CITADEL = [
  [-26, -68, 26, -24, 8, Z.deck - 2, Z.t1],
  [-19, -64, 19, -32, 6, Z.t1, Z.t2],
  [-13, -60, 13, -40, 4, Z.t2, Z.t3],
] as const;

function citadel(): Comp[] {
  const c: Comp[] = [];
  // value ladder: every tier up is one step lighter on its roof, so the stack reads as height, never as a pit
  const roofs = [IR, NV, NV_LT] as const;
  const bevs = [BR, BR, BR_LT] as const;
  CITADEL.forEach(([x0, y0, x1, y1, ch, z0, z1], i) => {
    c.push(ublock(octo(x0, y0, x1, y1, ch), z0, z1, IR, roofs[i]!, bevs[i]!, i ? 2.2 : 2.6));
    // gilded eave horns on the four chamfered corners (an upturned castle roof seen from above)
    const k = ch * 0.5 + 1.6;
    for (const [sx, sy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) {
      const cx = sx < 0 ? x0 + ch * 0.5 : x1 - ch * 0.5, cy = sy < 0 ? y0 + ch * 0.5 : y1 - ch * 0.5;
      c.push(ublock([[cx + sx * k, cy + sy * k], [cx + sx * 1.6 - sy * 1.4, cy + sy * 1.6 + sx * 1.4], [cx - sx * 0.6, cy - sy * 0.6], [cx + sx * 1.6 + sy * 1.4, cy + sy * 1.6 - sx * 1.4]], z1 - 2, z1 + 1.2, BR, BR_LT, BR_LT, 0.6));
    }
  });
  // the keep (bridge deck, glazed on its south face) and the gilded crown with the beacon spire
  c.push(ublock(octo(-8, -57, 8, -46, 3), Z.t3, Z.t4, IR, BR, BR_LT, 1.6));
  c.push(ublock(octo(-3.5, -55, 3.5, -49, 1.5), Z.t4, Z.crown, IR, BR_LT, BR_LT, 1));
  c.push(uslab(ring(0, -52, 1.4, 8), Z.crown, Z.crown + 6, BR_LT));
  // flanking gun-houses on tier 1 either side of tier 2
  for (const s of [-1, 1] as const) c.push(ublock(octo(s * 22 - 3.5, -62, s * 22 + 3.5, -50, 2), Z.t1, Z.t1 + 5, IR, NV, BR, 1.5));
  return c;
}

// ── Variant hulls ──────────────────────────────────────────────────────────────────────────────────────────────────

interface Design {
  readonly keel: readonly P2[];
  readonly glove: readonly P2[];
  readonly outer: readonly P2[];
  readonly boom: { readonly x: number; readonly intake: number; readonly nozzle: number; readonly r: number } | null;
  readonly pivot: readonly [number, number];
  readonly extra?: (c: Comp[]) => void;
}

const DESIGNS: Record<Variant, Design> = {
  // B: sky battleship. A long armoured keel with a ram bow, a glove sponson carrying the four batteries, twin enormous
  // engine booms, and swept outer wings that fold back in jet mode.
  B: {
    keel: [[0, 82], [7, 74], [14, 62], [20, 46], [25, 28], [27, 8], [27, -40], [24, -56], [18, -66], [8, -71], [0, -72]],
    glove: [[25, 36], [46, 34], [74, 28], [74, -32], [46, -38], [25, -42]],
    outer: [[92, 30], [108, 25], [120, 17], [124, 8], [123, -4], [110, -14], [92, -26]],
    boom: BOOM,
    pivot: PIVOT,
  },
  // A: manta. One broad swept flying-wing mass with a raised spine, engines buried in the trailing edge.
  A: {
    keel: [[0, 72], [9, 62], [16, 46], [21, 24], [22, -40], [16, -56], [8, -63], [0, -62]],
    glove: [[14, 70], [30, 50], [58, 32], [98, 16], [127, 2], [129, -7], [112, -14], [100, -28], [84, -22], [72, -38], [56, -32], [40, -48], [24, -60], [12, -64]],
    outer: [],
    boom: null,
    pivot: [70, -2],
    extra: (c) => {
      for (const s of [-1, 1] as const) {
        for (const x of [66, 94]) c.push(...nacelle(s * x, 26, -30, 8, Z.glove - 4));
      }
    },
  },
  // C: claw. A short heavy hull, forward-swept wings reaching toward the player with engine pods at the tips, canards.
  C: {
    keel: [[0, 66], [14, 56], [24, 38], [29, 14], [29, -40], [22, -60], [10, -68], [0, -70]],
    glove: [[26, 30], [58, 44], [98, 64], [106, 64], [106, 36], [62, -26], [26, -44]],
    outer: [],
    boom: { x: 110, intake: 84, nozzle: -14, r: 12 },
    pivot: [70, 0],
    extra: (c) => {
      for (const s of [-1, 1] as const) c.push(ublock(side([[24, -50], [56, -64], [60, -72], [52, -74], [22, -64]], s), 8, Z.glove + 2, NV_DK, NV, NV_LT, 2));
    },
  },
};

export const designOf = (v: Variant): Design => DESIGNS[v];

export function hullComps(v: Variant): Comp[] {
  const d = DESIGNS[v];
  const c: Comp[] = [];
  // glove: one bold armoured mass per side carrying the batteries (navy plating, bright NW chamfer)
  c.push(...both((s) => [ublock(side(d.glove, s), 5, Z.glove, NV_DK, NV_XD, NV_LT, 3)]));
  if (v === 'B') {
    c.push(...both((s) => [ublock(side([[28, 35.2], [46, 33.2], [72, 27.6], [72, 24.4], [46, 30], [28, 32]], s), Z.glove - 2, Z.glove + 0.8, BR_DK, BR, BR_LT, 0.6)]));
    c.push(...both((s) => [ublock(side([[66, 29], [72, 27.8], [72, -30], [66, -32]], s), Z.glove - 2, Z.glove + 0.6, RD_DK, RD, RD_LT, 0.6)]));
    // two big raised armour plates break the glove into masses: a spar between the batteries, an aft plate
    c.push(...both((s) => [ublock(side([[30, -4], [64, -6], [64, 2], [30, 3]], s), Z.glove - 1, Z.glove + 1.6, NV_DK, NV_DK, NV_LT, 1.2)]));
    c.push(...both((s) => [ublock(side([[27, -41], [46, -37], [64, -32], [62, -30], [44, -33], [27, -36]], s), Z.glove - 1, Z.glove + 1.4, NV_DK, NV_DK, NV_LT, 1)]));
  }
  d.extra?.(c);
  // booms: enormous nacelles, faired into the glove by a strut
  if (d.boom) {
    const b = d.boom;
    for (const s of [-1, 1] as const) {
      const zc = Z.boom - b.r;
      c.push(ublock(octo(s * b.x - 8, b.nozzle + 24, s * b.x + 8, b.intake - 32, 3), 4, zc + 2, NV_DK, NV_XD, NV, 1.5));
      c.push(...nacelle(s * b.x, b.intake, b.nozzle, b.r, zc));
    }
  }
  // keel: the long armoured hull, standing proud of the glove
  c.push(ublock(mirrorOutline(d.keel), 6, Z.deck, NV_DK, NV_DK, NV_LT, 3.2));
  // forward glacis plate (one step lighter) with a brass ram beak
  const ky = d.keel[0]![1];
  c.push(ublock(mirrorOutline([[0, ky - 10], [7, ky - 18], [14, ky - 32], [18, ky - 46], [20, 16], [0, 16]]), Z.deck - 1, Z.deck + 2.5, NV, NV, NV_LT, 2));
  c.push(ublock(mirrorOutline([[0, ky - 4], [5, ky - 10], [8, ky - 15], [0, ky - 15]]), Z.deck - 2, Z.deck + 3, BR, BR, BR_LT, 1.2));
  // missile launcher blocks on the glacis
  for (const [mx, my] of MACHINE.missiles) c.push(ublock(octo(mx - 6, my - 8, mx + 6, my + 8, 2), Z.deck + 2, Z.deck + 5, IR, IR, IR_LT, 1.4));
  // pylon hatches (the phase-2 pylons unfold from under these): armoured plates, brass bevel
  for (const [px, py] of SOCKETS.pylon) c.push(ublock(octo(px - 8, py - 8, px + 8, py + 8, 3), Z.deck - 1, Z.deck + 1.5, IR, IR_DK, BR, 1.6));
  // the core gate: brass collar at the foot of the citadel
  c.push(ublock(ring(0, 0, 19, 24), Z.deck - 1, Z.deck + 2, BR_DK, IR_DK, BR_LT, 2.2));
  // battery barbettes: raised armoured rings on the glove
  for (const [bx, by] of [...SOCKETS.front, ...SOCKETS.rear]) c.push(ublock(ring(bx, by, 12.5, 20), Z.glove - 2, Z.glove + 2, IR, IR_DK, IR_LT, 1.8));
  c.push(...citadel());
  return c;
}

export function hullMesh(v: Variant = 'B'): Mesh {
  return place(hullComps(v));
}

/** Decals: bridge windows, crimson chevron, missile cells, citadel banners. Restrained. */
export function hullDecals(v: Variant = 'B'): Decal[] {
  const d: Decal[] = [];
  void v;
  for (let x = -6; x <= 6; x++) d.push({ at: at(x, -44.5, Z.t4 - 3), px: [[0, 0, 'glass', x < -2 ? 3 : 2], [0, 1, 'glass', 1]] });
  for (let i = 0; i <= 11; i++) for (const s of [-1, 1]) d.push({ at: at(s * (11 - i), 42 + i, Z.deck + 2.5), on: 'navy_hull', px: [[0, 0, 'livery_red', 2], [0, 1, 'livery_red', 3]] });
  for (const [mx, my] of MACHINE.missiles) for (const cx of [-3, 1]) for (const cy of [-6, -1, 4]) {
    d.push({ at: at(mx + cx, my + cy, Z.deck + 5), px: [[0, 0, 'livery_red', 3], [1, 0, 'livery_red', 3], [0, 1, 'livery_red', 2], [1, 1, 'livery_red', 2], [0, 2, 'citadel_iron', 0], [1, 2, 'citadel_iron', 0]] });
  }
  for (const s of [-1, 1]) for (let k = 0; k < 4; k++) d.push(patch(s * 16 - 1, -23 + k, 3, 1, Z.t1 - 6 - k * 1.2, 'livery_red', k === 0 ? 3 : 2));
  // pylon hatches: two leaves meeting on a brass-lipped seam (the leaves that slide apart when the pylons rise)
  for (const [px, py] of SOCKETS.pylon) {
    const seam: [number, number, string, number][] = [];
    for (let j = -6; j <= 5; j++) seam.push([-1, j, 'brass_bronze', 3], [0, j, 'citadel_iron', 0]);
    d.push({ at: at(px, py, Z.deck + 1.51), on: 'citadel_iron', px: seam });
  }
  return d;
}

// ── Outer wings (rest pose and every jet-mode sweep frame) ───────────────────────────────────────────────────────

/** Outer wing panel (one side) at sweep angle `a` (radians, aft): a plate with a crimson tip band and a tip fin. */
export function outerComps(v: Variant, s: 1 | -1, a: number): { comps: Comp[]; turn: Turn } {
  const d = DESIGNS[v];
  const turn = wingTurn(s, d.pivot, a);
  if (!d.outer.length) return { comps: [], turn };
  const c: Comp[] = [];
  c.push(ublock(side(d.outer, s), 3, Z.wing, NV_DK, NV_DK, NV_LT, 2.6));
  const tx = d.outer.reduce((m, p) => Math.max(m, p[0]), 0);
  c.push(ublock(side([[tx - 17, 16], [tx - 7, 11], [tx - 7, -10], [tx - 17, -14]], s), Z.wing - 1, Z.wing + 0.8, RD, RD, RD_LT, 1));
  return { comps: c, turn };
}

/** Booster pod at the wingtip for side s at sweep a (screen centre of the pod). */
export function podAt(v: Variant, s: 1 | -1, a: number): P2 {
  const d = DESIGNS[v];
  const tx = d.outer.reduce((m, p) => Math.max(m, p[0]), 0);
  const [x, y] = turnPt(wingTurn(s, d.pivot, a), s * (tx - 2), 2);
  return [Math.round(x), Math.round(y)];
}
export function podComps(v: Variant, s: 1 | -1, a: number): Comp[] {
  if (v !== 'B') return [];
  const [x, y] = podAt(v, s, a);
  return boosterPod(x, y);
}

export function outerMesh(v: Variant, s: 1 | -1, a: number, caster = true): Mesh {
  const { comps, turn } = outerComps(v, s, a);
  const m = [...place(comps, turn), ...place(podComps(v, s, a))];
  if (caster) for (const t of hullMesh(v)) m.push({ ...t, mat: CASTER });
  return m;
}

/** Wingtip lamp position (screen): the pod's nose. */
export function tipLamp(v: Variant, s: 1 | -1, a: number): P2 {
  const [x, y] = podAt(v, s, a);
  return [x, y + POD.fore - 1];
}

// ── Render specs ───────────────────────────────────────────────────────────────────────────────────────────────────

export const HULL_SPEC: RenderSpec = {
  w: 204, h: 172, ax: 102, ay: 80, castShadow: true, oblique: O, coverage: 7, edgeStep: 1.4,
  contrast: 'punchy', shadowReach: 200, maxColours: 30, noCrease: ['core_amber', 'glass', 'livery_red'],
};
/** One outer wing frame (side s): its own box, anchored on the pivot (render origin = boss origin). */
export const WING_BOX = { w: 68, h: 72, px: 36, py: 56 } as const;
export const WING_SPEC = (s: 1 | -1): RenderSpec => ({
  w: WING_BOX.w, h: WING_BOX.h, ax: s > 0 ? WING_BOX.px - PIVOT[0] : WING_BOX.w - 1 - WING_BOX.px + PIVOT[0], ay: WING_BOX.py - PIVOT[1],
  castShadow: true, oblique: O, coverage: 7, edgeStep: 1.4, contrast: 'punchy', shadowReach: 120, maxColours: 16, noCrease: ['livery_red'],
});
/** Full ship in one frame (studies / evidence only). */
export const FULL_SPEC: RenderSpec = { ...HULL_SPEC, w: 260, ax: 130, maxColours: 32 };

export function fullMesh(v: Variant, a = 0): Mesh {
  const l = outerComps(v, -1, a), r = outerComps(v, 1, a);
  return [...hullMesh(v), ...place(l.comps, l.turn), ...place(r.comps, r.turn), ...place(podComps(v, -1, a)), ...place(podComps(v, 1, a))];
}

export { AM, GL, GL_LT, RD_DK, type Mat };
