// Fire Sharker v0.7 — Weapon-bound aircraft hull geometry (IMPLEMENTATION_PLAN_V0.7 §2.1).
//
// UNHASHED render/UI single source of truth — NEVER imported by `src/sim/**` (and never part of
// `BASE_CONTENT` / `CONTENT_HASH`). Shared by `src/render/sprites/bakery/weaponPlanes.ts` (2× Hi-Bit
// in-flight sprites), `src/ui/viz/ShipSchematic.tsx` (`viewBox="-92 -92 184 184"`) and
// `src/ui/viz/ShotPatternPreview.tsx` (scanline `fillRect` mini-silhouette).
//
// Coordinates: signed schematic units centred on the HITBOX `(0, 0)`, `+y` = aft (screen down),
// `SCHEMATIC_UNITS_PER_2X_PX = 2` (so 4 units = 1 logical px). Silhouettes are authored as RIGHT-HALF
// parts (`x ≥ 0`) mirrored across `x = 0`, which makes the `b0` (level) pose exactly left/right
// symmetric by construction. Pure integer tuples + integer rasterizer — zero floats, zero `Math.*`.
import type { WeaponId } from './types';
import { WEAPON_PLANES, type WeaponPlaneShortKey } from './weaponPlanes';

export type HullPoint = readonly [number, number];

/** 2 schematic units per native 2× atlas pixel. */
export const SCHEMATIC_UNITS_PER_2X_PX = 2;
/** 4 schematic units per logical pixel. */
export const SCHEMATIC_UNITS_PER_LOGICAL_PX = 4;
/**
 * Native 2× atlas ceiling for procedural `PLANE_HULLS` sprites (v0.7 §2.1: largest hull is 56×52).
 * v0.8 1× plane art comes from sprite packs (`replaces`), not `PLANE_HULLS`. Render-only, never hashed.
 */
export const PLANE_MAX_SIZE_2X = 56;
/** Half wingspan ceiling for `PLANE_HULLS` (logical px; largest hull is 14 px). */
export const PLANE_MAX_HALF_SPAN_PX = 14;

export type PlanePropulsionKind = 'jet' | 'prop';

export interface PlanePropulsionSpec {
  readonly kind: PlanePropulsionKind;
  /** Exhaust / prop-disc centres in schematic units (full list, both sides). */
  readonly offsets: readonly HullPoint[];
}

export interface PlaneHullSpec {
  readonly weaponId: WeaponId;
  readonly shortKey: WeaponPlaneShortKey;
  /** Native 2× sprite size `[w, h]` (`= logical × 2`, `≤ [PLANE_MAX_SIZE_2X, PLANE_MAX_SIZE_2X]`). */
  readonly size2x: readonly [number, number];
  readonly halfSpanPx: number;
  /** Right-half silhouette parts (closed polygons with `x ≥ 0`); silhouette = union of parts ∪ mirror. */
  readonly parts: readonly (readonly HullPoint[])[];
  /** Right-half canopy polygon (albedo detail, inside the silhouette). */
  readonly canopy: readonly HullPoint[];
  /** Panel / spar lines on the right half (mirrored by consumers). */
  readonly spars: readonly (readonly [HullPoint, HullPoint])[];
  readonly propulsion: PlanePropulsionSpec;
  /** Wing-pod sockets `[left, right]` in schematic units. */
  readonly wingPods: readonly [HullPoint, HullPoint];
  /** Muzzle socket (`[0, -noseOffsetPx * 4]`). */
  readonly muzzle: HullPoint;
}

/* ------------------------------------------------------------------ */
/* Silhouettes (schematic units; 4 = 1 logical px)                      */
/* ------------------------------------------------------------------ */

export const PLANE_HULLS: Readonly<Record<WeaponId, PlaneHullSpec>> = {
  // VX-5 Volt Wasp (16×16) — compact forward-swept needle delta-wasp: mandible canards, forward-swept
  // wings, pinched wasp waist and a bulbous jet abdomen with a ventral stinger.
  wpn_seeker: {
    weaponId: 'wpn_seeker',
    shortKey: 'seeker',
    size2x: [32, 32],
    halfSpanPx: 8,
    parts: [
      [
        [0, -32],
        [3, -26],
        [5, -16],
        [6, -4],
        [7, 6],
        [5, 14],
        [10, 20],
        [10, 28],
        [6, 32],
        [0, 32],
      ],
      [
        [3, -24],
        [9, -29],
        [10, -26],
        [4, -19],
      ],
      [
        [5, 6],
        [29, -14],
        [32, -14],
        [32, -7],
        [6, 14],
      ],
      [
        [9, 24],
        [14, 31],
        [13, 32],
        [8, 30],
      ],
    ],
    canopy: [
      [0, -18],
      [3, -14],
      [3, -8],
      [0, -6],
    ],
    spars: [
      [
        [6, 6],
        [28, -10],
      ],
      [
        [0, 16],
        [8, 22],
      ],
    ],
    propulsion: {
      kind: 'jet',
      offsets: [
        [-6, 24],
        [6, 24],
      ],
    },
    wingPods: [
      [-20, -2],
      [20, -2],
    ],
    muzzle: [0, -24],
  },
  // PL-7 Prism Lancer (16×28) — elongated twin-canard prism needle-sniper: needle nose, swept canards,
  // aft delta and twin long jet nacelles.
  wpn_beam: {
    weaponId: 'wpn_beam',
    shortKey: 'beam',
    size2x: [32, 56],
    halfSpanPx: 8,
    parts: [
      [
        [0, -56],
        [2, -48],
        [4, -34],
        [7, -16],
        [9, 0],
        [10, 16],
        [10, 40],
        [8, 46],
        [0, 44],
      ],
      [
        [4, -32],
        [16, -25],
        [16, -21],
        [6, -20],
      ],
      [
        [8, 0],
        [32, 34],
        [32, 40],
        [10, 40],
      ],
      [
        [5, 36],
        [12, 36],
        [12, 53],
        [10, 56],
        [6, 56],
        [5, 52],
      ],
    ],
    canopy: [
      [0, -30],
      [3, -24],
      [4, -12],
      [0, -8],
    ],
    spars: [
      [
        [0, -40],
        [6, -4],
      ],
      [
        [10, 8],
        [28, 36],
      ],
    ],
    propulsion: {
      kind: 'jet',
      offsets: [
        [-8, 48],
        [8, 48],
      ],
    },
    wingPods: [
      [-20, 26],
      [20, 26],
    ],
    muzzle: [0, -52],
  },
  // FS-2 Cyan Shrike (26×16) — razor-wide swept-wing striker: short dart nose, huge swept razor wings
  // with a serrated W trailing edge and twin buried jets.
  wpn_spread: {
    weaponId: 'wpn_spread',
    shortKey: 'spread',
    size2x: [52, 32],
    halfSpanPx: 13,
    parts: [
      [
        [0, -32],
        [3, -26],
        [6, -16],
        [8, -4],
        [8, 20],
        [5, 26],
        [0, 26],
      ],
      [
        [7, -12],
        [52, 16],
        [52, 20],
        [38, 15],
        [30, 20],
        [20, 15],
        [8, 18],
      ],
      [
        [9, 10],
        [20, 10],
        [20, 28],
        [17, 32],
        [11, 32],
        [9, 28],
      ],
    ],
    canopy: [
      [0, -20],
      [3, -16],
      [3, -8],
      [0, -6],
    ],
    spars: [
      [
        [8, -6],
        [48, 16],
      ],
      [
        [30, 8],
        [30, 18],
      ],
    ],
    propulsion: {
      kind: 'jet',
      offsets: [
        [-14, 24],
        [14, 24],
      ],
    },
    wingPods: [
      [-34, 6],
      [34, 6],
    ],
    muzzle: [0, -20],
  },
  // MK-I Fire Shark (20×22) — classic heroic nose-prop twin-boom fighter: nose propeller, straight
  // wings, twin tail booms joined by a tailplane (open gaps between booms and fuselage pod).
  wpn_flamer: {
    weaponId: 'wpn_flamer',
    shortKey: 'flamer',
    size2x: [40, 44],
    halfSpanPx: 10,
    parts: [
      [
        [0, -44],
        [15, -39],
        [15, -35],
        [0, -34],
      ],
      [
        [0, -42],
        [4, -40],
        [8, -32],
        [9, -20],
        [9, 16],
        [6, 30],
        [3, 36],
        [0, 36],
      ],
      [
        [0, -10],
        [37, -10],
        [40, -6],
        [40, 7],
        [37, 11],
        [0, 11],
      ],
      [
        [18, -20],
        [23, -20],
        [24, -12],
        [24, 34],
        [18, 34],
      ],
      [
        [0, 35],
        [27, 35],
        [27, 41],
        [0, 41],
      ],
      [
        [19, 32],
        [25, 32],
        [26, 44],
        [19, 44],
      ],
    ],
    canopy: [
      [0, -26],
      [4, -22],
      [4, -12],
      [0, -10],
    ],
    spars: [
      [
        [9, 0],
        [36, 0],
      ],
      [
        [21, -18],
        [21, 32],
      ],
    ],
    propulsion: {
      kind: 'prop',
      offsets: [[0, -36]],
    },
    wingPods: [
      [-24, 8],
      [24, 8],
    ],
    muzzle: [0, -32],
  },
  // HG-9 Torch Bulwark (28×26) — wide heavy twin-prop armored gunship: blunt armored fuselage, slab
  // wing, twin engine nacelles with props, twin tail fins on a broad stabilizer.
  wpn_flame: {
    weaponId: 'wpn_flame',
    shortKey: 'flame',
    size2x: [56, 52],
    halfSpanPx: 14,
    parts: [
      [
        [0, -48],
        [7, -46],
        [11, -38],
        [12, -16],
        [12, 32],
        [9, 48],
        [0, 50],
      ],
      [
        [0, -16],
        [50, -12],
        [56, -8],
        [56, 12],
        [50, 16],
        [0, 20],
      ],
      [
        [20, -38],
        [23, -42],
        [29, -42],
        [32, -38],
        [32, 20],
        [30, 32],
        [22, 32],
        [20, 20],
      ],
      [
        [14, -34],
        [38, -34],
        [38, -30],
        [14, -30],
      ],
      [
        [0, 36],
        [34, 40],
        [36, 50],
        [0, 48],
      ],
      [
        [28, 36],
        [34, 36],
        [35, 52],
        [29, 52],
      ],
    ],
    canopy: [
      [0, -38],
      [5, -34],
      [6, -24],
      [0, -22],
    ],
    spars: [
      [
        [12, 0],
        [54, 2],
      ],
      [
        [40, -12],
        [40, 16],
      ],
    ],
    propulsion: {
      kind: 'prop',
      offsets: [
        [-26, -32],
        [26, -32],
      ],
    },
    wingPods: [
      [-38, 4],
      [38, 4],
    ],
    muzzle: [0, -40],
  },
  // KX-6 Cobalt Glaive (22×20) — forked twin-prong catamaran crescent wing: slim central chakram rail,
  // deep U-shaped forward bay, twin outer catamaran prongs, swept crescent mid-wings and notched tail.
  wpn_chakram: {
    weaponId: 'wpn_chakram',
    shortKey: 'chakram',
    size2x: [44, 40],
    halfSpanPx: 11,
    parts: [
      [
        [0, -38],
        [3, -38],
        [3, -16],
        [9, -12],
        [10, 6],
        [8, 22],
        [4, 24],
        [0, 18],
      ],
      [
        [13, -40],
        [19, -36],
        [21, -20],
        [21, 24],
        [17, 38],
        [13, 40],
        [11, 32],
        [11, -24],
      ],
      [
        [20, -10],
        [38, -2],
        [44, 8],
        [44, 15],
        [34, 12],
        [20, 14],
      ],
    ],
    canopy: [
      [0, -12],
      [4, -8],
      [4, 2],
      [0, 4],
    ],
    spars: [
      [
        [16, -34],
        [16, 32],
      ],
      [
        [21, 0],
        [40, 10],
      ],
    ],
    propulsion: {
      kind: 'jet',
      offsets: [
        [-16, 30],
        [16, 30],
      ],
    },
    wingPods: [
      [-30, 6],
      [30, 6],
    ],
    muzzle: [0, -36],
  },
};

export function getPlaneHull(weaponId: WeaponId): PlaneHullSpec {
  return PLANE_HULLS[weaponId];
}

/** Muzzle nose lift above the ship centre in logical px (`noseOffsetFx >> 8`; VFX only). */
export function muzzleNoseDyPx(weaponId: WeaponId): number {
  return WEAPON_PLANES[weaponId].noseOffsetFx >> 8;
}

/* ------------------------------------------------------------------ */
/* Integer rasterizer                                                  */
/* ------------------------------------------------------------------ */

/** Even-odd integer point-in-polygon (exact; no division). */
export function pointInHullPolygon(poly: readonly HullPoint[], x: number, y: number): boolean {
  let inside = false;
  const n = poly.length;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const a = poly[i] as HullPoint;
    const b = poly[j] as HullPoint;
    const ay = a[1];
    const by = b[1];
    if (ay > y !== by > y) {
      // x < ax + (y - ay) * (bx - ax) / (by - ay)  ⇔  (x - ax) * (by - ay) <> (y - ay) * (bx - ax)
      const lhs = (x - a[0]) * (by - ay);
      const rhs = (y - ay) * (b[0] - a[0]);
      if (by > ay ? lhs < rhs : lhs > rhs) inside = !inside;
    }
  }
  return inside;
}

/** Silhouette membership at schematic point `(x, y)` (mirrored right-half union). */
export function hullContains(hull: PlaneHullSpec, x: number, y: number): boolean {
  const ax = x < 0 ? -x : x;
  for (const part of hull.parts) if (pointInHullPolygon(part, ax, y)) return true;
  return false;
}

export interface PlaneMask {
  /** Width in native 2× px. */
  readonly w: number;
  /** Height in native 2× px. */
  readonly h: number;
  /** Row-major `w * h` coverage (1 = hull). */
  readonly data: Uint8Array;
}

/**
 * Rasterize the level (`b0`) silhouette at native 2× resolution, sampling each pixel centre.
 * Pixel `(i, j)` centre = `(2i + 1 - w, 2j + 1 - h)` units (hitbox at the sprite centre).
 */
export function rasterizePlaneMask(weaponId: WeaponId): PlaneMask {
  const hull = PLANE_HULLS[weaponId];
  const w = hull.size2x[0];
  const h = hull.size2x[1];
  const data = new Uint8Array(w * h);
  for (let j = 0; j < h; j++) {
    const uy = 2 * j + 1 - h;
    for (let i = 0; i < w; i++) {
      if (hullContains(hull, 2 * i + 1 - w, uy)) data[j * w + i] = 1;
    }
  }
  return { w, h, data };
}

/**
 * Even-odd scanline spans of the level silhouette at native 2× (for `fillRect` previews):
 * `[row, x0, x1)` triples in 2× px.
 */
export function planeMaskSpans(weaponId: WeaponId): readonly (readonly [number, number, number])[] {
  const mask = rasterizePlaneMask(weaponId);
  const spans: (readonly [number, number, number])[] = [];
  for (let j = 0; j < mask.h; j++) {
    let start = -1;
    for (let i = 0; i <= mask.w; i++) {
      const on = i < mask.w && mask.data[j * mask.w + i] === 1;
      if (on && start < 0) start = i;
      else if (!on && start >= 0) {
        spans.push([j, start, i]);
        start = -1;
      }
    }
  }
  return spans;
}

/** Full (mirrored) SVG path of the silhouette in schematic units (for `ShipSchematic.tsx`). */
export function planeHullSvgPath(weaponId: WeaponId): string {
  const hull = PLANE_HULLS[weaponId];
  let d = '';
  for (const part of hull.parts) {
    d += polyPath(part, 1) + polyPath(part, -1);
  }
  return d;
}

function polyPath(poly: readonly HullPoint[], sx: 1 | -1): string {
  let d = '';
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i] as HullPoint;
    d += `${i === 0 ? 'M' : 'L'}${p[0] * sx} ${p[1]}`;
  }
  return d + 'Z';
}
