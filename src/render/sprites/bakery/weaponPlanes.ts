/**
 * Fire Sharker v0.7 — Native 2× Hi-Bit Weapon-Bound Aircraft, Propulsion FX, Wing Pods & Drones
 * (IMPLEMENTATION_PLAN_V0.7 §2.1, §3.2, Phase 1 Seat 1E — dark-launched, unwired until Wave 3.1D).
 *
 * ZERO PixiJS / DOM imports — pure deterministic `Px2x` pixel-art bakery safe for headless Vitest.
 *
 * Bakes `5 planes × 2 pilots (P1 Crimson / P2 Amber) × 5 banks (bm2..bp2) = 50` sprites
 * (`plane_<shortKey>_p{1|2}_<bank>`, explicitly `layer: 'L3_AirUnits'`) straight from the unhashed
 * render/UI geometry SSoT `PLANE_HULLS` (`src/content/planeHulls.ts`):
 *
 *  - **Silhouette = hull.** Every frame's alpha mask is the integer-rasterized `PLANE_HULLS` union
 *    (pixel-centre sampling, identical to `rasterizePlaneMask`), foreshortened per side by
 *    `BANK_TRANSFORMS`. The level `b0` mask therefore equals `rasterizePlaneMask(weaponId)` byte for
 *    byte and is exactly left/right mirror-symmetric. Albedo is painted strictly INSIDE that mask
 *    (inner selective outline), so P1/P2 alpha masks are byte-identical by construction and the 50
 *    sprites deduplicate onto exactly **25** Core Silhouette shapes.
 *  - **Toaplan 16-bit metal.** Per-part zone shading (rounded glossy fuselage, matte cambered wings,
 *    gunmetal nacelles, strobing prop discs) on audited hue-shifted ramps with Bayer dithering, 1 px
 *    recessed panel seams between hull parts, `PLANE_HULLS` spars, rivets, intakes, gunports, wing
 *    recognition stripes, specular canopy gleam, weapon-keyed energy accents and propulsion mounts at
 *    `PLANE_HULLS[weaponId].propulsion.offsets`.
 *  - **Palette Law.** Only audited palette tokens (`PLAYER`, `AIRFRAME`, `ENEMY`, `WEAPON`, `POWER`,
 *    `FX`, `V03_LIVING`) — zero forbidden-band pixels raw + all 4 CVD/HC paths.
 *
 * Also absorbs EVERY retained auxiliary baker & export of the legacy `bakery/airframes.ts`
 * (`fx_prop_blur_0..2`, `fx_afterburner_0..2`, `wing_pod_lv2..4`, `drone_flank`,
 * `drone_micro_missile`, `drone_point_defense`, `BANK_TRANSFORMS`, `bankSideScale`, `BankIdx`,
 * `BankSuffix`, `BankTransform`, `PilotIndex`) byte-for-byte, plus the weapon-keyed
 * `PLANE_PROPULSION` / `PLANE_WING_POD_SOCKETS` derived from `PLANE_HULLS`, so Wave 3.3 can delete
 * `airframes.ts` with zero dangling imports.
 */
import {
  PLANE_HULLS,
  SCHEMATIC_UNITS_PER_LOGICAL_PX,
  pointInHullPolygon,
  type HullPoint,
  type PlaneHullSpec,
  type PlanePropulsionKind,
} from '@content/planeHulls';
import { WEAPON_PLANES, WEAPON_PLANE_ORDER, type WeaponPlaneShortKey } from '@content/weaponPlanes';
import type { WeaponId } from '@content/types';
import {
  AIRFRAME,
  ENEMY,
  FX,
  PLAYER,
  POWER,
  V03_LIVING,
  WEAPON,
  type PilotRamp,
} from '../../palette';
import { Px2x, clamp, type BakeOptions, type BakedSprite2x, type MaterialRamp, type Pt2 } from './px2x';

// ─────────────────────────────────────────────────────────────────────────────
// Bank / pilot vocabulary (absorbed verbatim from `airframes.ts`)
// ─────────────────────────────────────────────────────────────────────────────

export type PilotIndex = 0 | 1;
export type BankIdx = -2 | -1 | 0 | 1 | 2;
export type BankSuffix = 'bm2' | 'bm1' | 'b0' | 'bp1' | 'bp2';

export type PlaneSpriteId = `plane_${WeaponPlaneShortKey}_p${1 | 2}_${BankSuffix}`;

export const BANK_SUFFIX: Readonly<Record<BankIdx, BankSuffix>> = {
  [-2]: 'bm2',
  [-1]: 'bm1',
  [0]: 'b0',
  [1]: 'bp1',
  [2]: 'bp2',
};

export const BANK_INDICES: readonly BankIdx[] = [-2, -1, 0, 1, 2];

export interface BankTransform {
  readonly leftScale: number;
  readonly rightScale: number;
  readonly rollTilt: number;
}

export const BANK_TRANSFORMS: Readonly<Record<BankIdx, BankTransform>> = {
  [-2]: { leftScale: 0.72, rightScale: 0.96, rollTilt: -0.88 },
  [-1]: { leftScale: 0.88, rightScale: 0.98, rollTilt: -0.44 },
  [0]: { leftScale: 1.0, rightScale: 1.0, rollTilt: 0 },
  [1]: { leftScale: 0.98, rightScale: 0.88, rollTilt: 0.44 },
  [2]: { leftScale: 0.96, rightScale: 0.72, rollTilt: 0.88 },
};

/** Foreshortening scale factor for port (`-1`) or starboard (`+1`) wing sockets at a given bank angle. */
export function bankSideScale(side: -1 | 1, bank: BankIdx): number {
  const t = BANK_TRANSFORMS[bank];
  return side < 0 ? t.leftScale : t.rightScale;
}

/** Canonical 2× plane sprite id for a weapon-bound aircraft, pilot (`0 | 1`) and bank step (`-2..+2`). */
export function planeSpriteId(weaponId: WeaponId, pilot: PilotIndex, bankIdx: BankIdx): PlaneSpriteId {
  const shortKey = WEAPON_PLANES[weaponId].shortKey;
  const pNum: 1 | 2 = pilot === 0 ? 1 : 2;
  return `plane_${shortKey}_p${pNum}_${BANK_SUFFIX[bankIdx]}`;
}

/** All 50 plane sprite ids (`WEAPON_PLANE_ORDER` × P1/P2 × `bm2..bp2`). */
export const PLANE_SPRITE_IDS: readonly PlaneSpriteId[] = WEAPON_PLANE_ORDER.flatMap((weaponId) =>
  ([0, 1] as const).flatMap((pilot) => BANK_INDICES.map((bank) => planeSpriteId(weaponId, pilot, bank))),
);

/** The 12 absorbed auxiliary sprite ids (propulsion FX, wing pods, wingman drones). */
export const PLANE_AUX_SPRITE_IDS = [
  'fx_prop_blur_0',
  'fx_prop_blur_1',
  'fx_prop_blur_2',
  'fx_afterburner_0',
  'fx_afterburner_1',
  'fx_afterburner_2',
  'wing_pod_lv2',
  'wing_pod_lv3',
  'wing_pod_lv4',
  'drone_flank',
  'drone_micro_missile',
  'drone_point_defense',
] as const;
export type PlaneAuxSpriteId = (typeof PLANE_AUX_SPRITE_IDS)[number];

// ─────────────────────────────────────────────────────────────────────────────
// Weapon-keyed sockets (logical px from the hitbox centre, derived from `PLANE_HULLS`)
// ─────────────────────────────────────────────────────────────────────────────

export interface PlanePropulsionSocketSpec {
  readonly kind: PlanePropulsionKind;
  /** Exhaust / prop-disc centres in logical `270×360` px relative to the ship centre anchor. */
  readonly offsets: readonly (readonly [number, number])[];
}

function unitsToLogical(p: HullPoint): readonly [number, number] {
  return [p[0] / SCHEMATIC_UNITS_PER_LOGICAL_PX, p[1] / SCHEMATIC_UNITS_PER_LOGICAL_PX];
}

function mapWeaponIds<T>(fn: (hull: PlaneHullSpec) => T): Readonly<Record<WeaponId, T>> {
  const out = {} as Record<WeaponId, T>;
  for (const weaponId of WEAPON_PLANE_ORDER) out[weaponId] = fn(PLANE_HULLS[weaponId]);
  return out;
}

/** Per-plane propulsion style & nozzle/spinner attachment points (logical px from centre). */
export const PLANE_PROPULSION: Readonly<Record<WeaponId, PlanePropulsionSocketSpec>> = mapWeaponIds((hull) => ({
  kind: hull.propulsion.kind,
  offsets: hull.propulsion.offsets.map(unitsToLogical),
}));

/** Wing pod mount sockets `[left, right]` per plane (logical px from centre). */
export const PLANE_WING_POD_SOCKETS: Readonly<
  Record<WeaponId, readonly [readonly [number, number], readonly [number, number]]>
> = mapWeaponIds((hull) => [unitsToLogical(hull.wingPods[0]), unitsToLogical(hull.wingPods[1])] as const);

// ─────────────────────────────────────────────────────────────────────────────
// Shared material ramps (100% audited palette tokens)
// ─────────────────────────────────────────────────────────────────────────────

const COWL_RAMP: MaterialRamp = [AIRFRAME.strut, AIRFRAME.cowl, AIRFRAME.cowlLight, AIRFRAME.cowlHi];
const CANOPY_RAMP: MaterialRamp = [AIRFRAME.canopy, ENEMY.glass, ENEMY.glassHi, AIRFRAME.canopyHi, AIRFRAME.glint];
const STEEL_RAMP: MaterialRamp = [ENEMY.steelDeep, ENEMY.steelDark, ENEMY.steel, ENEMY.steelLight, ENEMY.steelHi];
const GOLD_RAMP: MaterialRamp = [POWER.goldDeep, PLAYER.p2.main, POWER.gold, POWER.goldHi];
/** Gunmetal nacelle / pod / fin ramp. */
const GUNMETAL_RAMP: MaterialRamp = [ENEMY.steelDeep, AIRFRAME.strut, AIRFRAME.cowl, AIRFRAME.cowlLight, AIRFRAME.cowlHi];

/** Weapon-keyed energy accent ramp (`[deep, dark, bright, core]`) + emissive core. */
interface AccentSpec {
  readonly ramp: MaterialRamp;
  readonly glow: number;
}

const WEAPON_ACCENT: Readonly<Record<WeaponId, AccentSpec>> = {
  wpn_seeker: { ramp: [WEAPON.seeker.deep, WEAPON.seeker.dark, WEAPON.seeker.bright, WEAPON.seeker.core], glow: WEAPON.seeker.core },
  wpn_beam: { ramp: [WEAPON.beam.edge, WEAPON.beam.dark, WEAPON.beam.mid, WEAPON.beam.core], glow: WEAPON.beam.core },
  wpn_spread: { ramp: [WEAPON.spread.deep, WEAPON.spread.dark, WEAPON.spread.bright, WEAPON.spread.core], glow: WEAPON.spread.core },
  wpn_flamer: { ramp: [WEAPON.flamer.deep, WEAPON.flamer.outer, WEAPON.flamer.mid, WEAPON.flamer.core], glow: WEAPON.flamer.hot },
  wpn_flame: { ramp: [WEAPON.flame.deep, WEAPON.flame.outer, WEAPON.flame.mid, WEAPON.flame.bright], glow: WEAPON.flame.core },
};

function pilotRamp(pilot: PilotIndex): PilotRamp {
  return pilot === 0 ? PLAYER.p1 : PLAYER.p2;
}

// ─────────────────────────────────────────────────────────────────────────────
// Per-plane art direction (schematic units, RIGHT half; mirrored across x = 0)
// ─────────────────────────────────────────────────────────────────────────────

/** Material zone of a `PLANE_HULLS` part. */
type PartMaterial = 'body' | 'wing' | 'metal' | 'prop';

interface PlaneArtSpec {
  /** Material per `PLANE_HULLS[weaponId].parts` index. */
  readonly materials: readonly PartMaterial[];
  /** Paint order of part indices (last wins where parts overlap). */
  readonly order: readonly number[];
  /** Wing recognition stripe polygons (clipped to `wing` zones). */
  readonly stripes: readonly (readonly HullPoint[])[];
  /** Weapon energy accent polygons (dorsal capacitor / cell / vents). */
  readonly accents: readonly (readonly HullPoint[])[];
  /** Dark intake / scoop polygons. */
  readonly intakes: readonly (readonly HullPoint[])[];
  /** Extra gunports besides the muzzle socket. */
  readonly gunports: readonly HullPoint[];
  readonly rivets: readonly HullPoint[];
}

const PLANE_ART: Readonly<Record<WeaponId, PlaneArtSpec>> = {
  // VX-5 Volt Wasp — needle delta-wasp, lime volt cell in the abdomen.
  wpn_seeker: {
    materials: ['body', 'metal', 'wing', 'metal'],
    order: [2, 1, 3, 0],
    stripes: [
      [
        [17, -8],
        [22, -12],
        [24, 4],
        [19, 6],
      ],
    ],
    accents: [
      [
        [0, 17],
        [4, 19],
        [4, 25],
        [0, 27],
      ],
    ],
    intakes: [
      [
        [3, -4],
        [6, -4],
        [6, 2],
        [4, 2],
      ],
    ],
    gunports: [],
    rivets: [[12, 4]],
  },
  // PL-7 Prism Lancer — needle sniper, emerald prism capacitor along the spine.
  wpn_beam: {
    materials: ['body', 'wing', 'wing', 'metal'],
    order: [2, 1, 3, 0],
    stripes: [
      [
        [18, 14],
        [23, 14],
        [23, 41],
        [18, 41],
      ],
      [
        [11, -30],
        [17, -30],
        [17, -18],
        [11, -18],
      ],
    ],
    accents: [
      [
        [0, -2],
        [3, 0],
        [3, 22],
        [0, 26],
      ],
    ],
    intakes: [
      [
        [4, -18],
        [7, -18],
        [8, -8],
        [5, -8],
      ],
    ],
    gunports: [[0, -44]],
    rivets: [
      [8, 8],
      [14, 30],
      [26, 37],
    ],
  },
  // FS-2 Cyan Shrike — razor striker, cyan intake vents at the wing roots.
  wpn_spread: {
    materials: ['body', 'wing', 'metal'],
    order: [1, 2, 0],
    stripes: [
      [
        [38, 0],
        [44, 4],
        [44, 22],
        [38, 22],
      ],
    ],
    accents: [
      [
        [0, 2],
        [3, 4],
        [3, 16],
        [0, 18],
      ],
    ],
    intakes: [
      [
        [4, -12],
        [7, -12],
        [8, -4],
        [5, -4],
      ],
    ],
    gunports: [[14, -6]],
    rivets: [
      [12, 2],
      [24, 10],
      [46, 15],
    ],
  },
  // MK-I Fire Shark — heroic twin-boom prop fighter, ivory wing bands, flame-orange tail heat.
  wpn_flamer: {
    materials: ['prop', 'body', 'wing', 'body', 'wing', 'metal'],
    order: [2, 4, 3, 5, 1, 0],
    stripes: [
      [
        [28, -12],
        [34, -12],
        [34, 12],
        [28, 12],
      ],
    ],
    accents: [
      [
        [0, 14],
        [3, 16],
        [3, 24],
        [0, 26],
      ],
    ],
    intakes: [
      [
        [19, -19],
        [23, -19],
        [23, -14],
        [19, -14],
      ],
    ],
    gunports: [[13, -8]],
    rivets: [
      [12, -6],
      [30, 6],
      [21, 22],
    ],
  },
  // HG-9 Torch Bulwark — armored twin-prop gunship, cobalt reactor core, chin & wing cannons.
  wpn_flame: {
    materials: ['body', 'wing', 'metal', 'prop', 'wing', 'body'],
    order: [1, 4, 5, 0, 2, 3],
    stripes: [
      [
        [42, -16],
        [48, -16],
        [48, 18],
        [42, 18],
      ],
    ],
    accents: [
      [
        [0, 4],
        [4, 6],
        [4, 22],
        [0, 26],
      ],
    ],
    intakes: [
      [
        [8, -30],
        [11, -30],
        [11, -20],
        [8, -20],
      ],
    ],
    gunports: [
      [6, -42],
      [46, -10],
    ],
    rivets: [
      [8, 10],
      [8, 30],
      [16, -10],
      [46, 6],
      [20, 42],
    ],
  },
};

// ─────────────────────────────────────────────────────────────────────────────
// Bank-projected hull raster (pixel-centre sampling, identical to `rasterizePlaneMask` at b0)
// ─────────────────────────────────────────────────────────────────────────────

/** Bank-projected plane silhouette mask (row-major `w * h`, `1` = hull). */
export interface PlaneSpriteMask {
  readonly w: number;
  readonly h: number;
  readonly data: Uint8Array;
}

/** Schematic x of pixel column `i` centre, un-projected through the bank's per-side foreshortening. */
function unprojectX(i: number, w: number, bank: BankTransform): number {
  const ux = 2 * i + 1 - w;
  if (ux < 0) return -ux / bank.leftScale;
  return ux / bank.rightScale;
}

/**
 * Rasterize a plane silhouette for a bank frame: pixel `(i, j)` is hull iff its centre, un-projected
 * through `BANK_TRANSFORMS[bank]`, lies in the mirrored `PLANE_HULLS` part union. At `b0` this is
 * exactly `rasterizePlaneMask(weaponId)` (exact left/right mirror symmetry).
 */
export function planeBankMask(weaponId: WeaponId, bankIdx: BankIdx): PlaneSpriteMask {
  const hull = PLANE_HULLS[weaponId];
  const bank = BANK_TRANSFORMS[bankIdx];
  const w = hull.size2x[0];
  const h = hull.size2x[1];
  const data = new Uint8Array(w * h);
  for (let j = 0; j < h; j++) {
    const uy = 2 * j + 1 - h;
    for (let i = 0; i < w; i++) {
      const ax = unprojectX(i, w, bank);
      for (const part of hull.parts) {
        if (pointInHullPolygon(part, ax, uy)) {
          data[j * w + i] = 1;
          break;
        }
      }
    }
  }
  return { w, h, data };
}

/** Pixel-index-space centre of a schematic point under a bank projection (`side` picks the copy). */
function projectIdx(u: number, v: number, w: number, h: number, bank: BankTransform): Pt2 {
  const s = u < 0 ? bank.leftScale : bank.rightScale;
  return [(u * s + w) * 0.5 - 0.5, (v + h) * 0.5 - 0.5];
}

/** Pixel column holding schematic `u` on its own side (mirror-exact for `±u` at `b0`). */
function unitToCol(u: number, w: number, bank: BankTransform): number {
  if (u < 0) return Math.ceil((u * bank.leftScale + w) * 0.5) - 1;
  return Math.floor((u * bank.rightScale + w) * 0.5);
}

function unitToRow(v: number, h: number): number {
  return Math.floor((v + h) * 0.5);
}

interface ZoneBox {
  readonly cx: number;
  readonly rx: number;
}

interface ZoneGeom {
  /** Left (mirror) copy box, right copy box — identical when the part straddles the centreline. */
  readonly left: ZoneBox;
  readonly right: ZoneBox;
  readonly cy: number;
  readonly ry: number;
}

function zoneGeom(part: readonly HullPoint[], w: number, h: number, bank: BankTransform): ZoneGeom {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const [x, y] of part) {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  const toPx = (u: number): number => (u + w) * 0.5 - 0.5;
  const rMin = toPx(minX * bank.rightScale);
  const rMax = toPx(maxX * bank.rightScale);
  const lMin = toPx(-maxX * bank.leftScale);
  const lMax = toPx(-minX * bank.leftScale);
  const cy = (minY + maxY + 2 * h) * 0.25 - 0.5;
  const ry = Math.max(1, (maxY - minY) * 0.25);
  if (minX <= 0) {
    const box: ZoneBox = { cx: (lMin + rMax) * 0.5, rx: Math.max(1, (rMax - lMin) * 0.5) };
    return { left: box, right: box, cy, ry };
  }
  return {
    left: { cx: (lMin + lMax) * 0.5, rx: Math.max(1, (lMax - lMin) * 0.5) },
    right: { cx: (rMin + rMax) * 0.5, rx: Math.max(1, (rMax - rMin) * 0.5) },
    cy,
    ry,
  };
}

interface MaterialShade {
  readonly camberX: number;
  readonly camberY: number;
  readonly baseHeight: number;
  readonly specPower: number;
}

const MATERIAL_SHADE: Readonly<Record<PartMaterial, MaterialShade>> = {
  body: { camberX: 0.66, camberY: 0.34, baseHeight: 0.7, specPower: 20 },
  wing: { camberX: 0.4, camberY: 0.52, baseHeight: 0.6, specPower: 12 },
  metal: { camberX: 0.74, camberY: 0.3, baseHeight: 0.76, specPower: 24 },
  prop: { camberX: 0.2, camberY: 0.2, baseHeight: 0.5, specPower: 0 },
};

// ─────────────────────────────────────────────────────────────────────────────
// Weapon-bound aircraft painter
// ─────────────────────────────────────────────────────────────────────────────

/** Iterate every canvas pixel whose bank-unprojected centre lies inside a mirrored right-half polygon. */
function forEachInMirrored(
  poly: readonly HullPoint[],
  w: number,
  h: number,
  bank: BankTransform,
  fn: (i: number, j: number, side: -1 | 1) => void,
): void {
  for (let j = 0; j < h; j++) {
    const uy = 2 * j + 1 - h;
    for (let i = 0; i < w; i++) {
      const ux = 2 * i + 1 - w;
      if (pointInHullPolygon(poly, unprojectX(i, w, bank), uy)) fn(i, j, ux < 0 ? -1 : 1);
    }
  }
}

/**
 * Paint one weapon-bound aircraft frame into `px` (`px.w × px.h` MUST equal `PLANE_HULLS[weaponId].size2x`).
 * The resulting alpha mask is exactly `planeBankMask(weaponId, bankIdx)` regardless of `ramp`.
 */
export function paintWeaponPlane(px: Px2x, weaponId: WeaponId, ramp: PilotRamp, bankIdx: BankIdx = 0): void {
  const hull = PLANE_HULLS[weaponId];
  const art = PLANE_ART[weaponId];
  const accent = WEAPON_ACCENT[weaponId];
  const bank = BANK_TRANSFORMS[bankIdx];
  const w = hull.size2x[0];
  const h = hull.size2x[1];
  if (px.w !== w || px.h !== h) {
    throw new Error(`weaponPlanes: canvas ${px.w}x${px.h} != hull ${w}x${h} for ${weaponId}`);
  }
  const mask = planeBankMask(weaponId, bankIdx).data;
  const inMask = (i: number, j: number): boolean => i >= 0 && j >= 0 && i < w && j < h && mask[j * w + i] === 1;

  // ── 1. Zone map: last part in paint order wins ──────────────────────────────────────────────
  const zone = new Int8Array(w * h).fill(-1);
  for (const partIdx of art.order) {
    forEachInMirrored(hull.parts[partIdx]!, w, h, bank, (i, j) => {
      zone[j * w + i] = partIdx;
    });
  }

  // ── 2. Base hull: per-zone normal-to-ramp shading ──────────────────────────────────────────
  const bodyRamp: MaterialRamp = [ramp.deep, ramp.dark, ramp.main, ramp.light, ramp.hi];
  const wingRamp: MaterialRamp = [ramp.deep, ramp.dark, ramp.main, ramp.light];
  const geoms = hull.parts.map((part) => zoneGeom(part, w, h, bank));
  for (let j = 0; j < h; j++) {
    for (let i = 0; i < w; i++) {
      const z = zone[j * w + i]!;
      if (z < 0) continue;
      const mat = art.materials[z] ?? 'body';
      const g = geoms[z]!;
      const box = 2 * i + 1 - w < 0 ? g.left : g.right;
      if (mat === 'prop') {
        // Opaque strobing prop disc: alternating blurred blade bands + bright tip glints
        const band = (i + j * 2) & 3;
        const hex = band === 0 ? AIRFRAME.cowlHi : band === 1 ? AIRFRAME.prop : band === 2 ? AIRFRAME.cowlLight : AIRFRAME.cowl;
        px.set(i, j, hex, 255, 0.55);
        continue;
      }
      const shade = MATERIAL_SHADE[mat];
      const matRamp = mat === 'metal' ? GUNMETAL_RAMP : mat === 'wing' ? wingRamp : bodyRamp;
      const ux = clamp((i - box.cx) / box.rx, -1, 1);
      const uy = clamp((j - g.cy) / g.ry, -1, 1);
      const nx = clamp(ux * shade.camberX + bank.rollTilt * 0.42, -0.92, 0.92);
      const ny = clamp(uy * shade.camberY - 0.12, -0.92, 0.92);
      const nz = Math.sqrt(Math.max(0.14, 1 - Math.min(0.86, nx * nx + ny * ny)));
      px.setShaded(i, j, matRamp, nx, ny, nz, clamp(shade.baseHeight * (0.45 + 0.55 * nz), 0, 1), shade.specPower);
    }
  }

  // ── 3. Wing recognition stripes (clipped to wing zones) ────────────────────────────────────
  const stripeRamp: MaterialRamp = [ENEMY.steelDark, ramp.stripe, ramp.stripe, ramp.stripe];
  for (const stripe of art.stripes) {
    forEachInMirrored(stripe, w, h, bank, (i, j) => {
      const z = zone[j * w + i]!;
      if (z < 0 || art.materials[z] !== 'wing') return;
      const nx = clamp(bank.rollTilt * 0.42 - 0.1, -0.92, 0.92);
      px.setShaded(i, j, stripeRamp, nx, -0.2, 0.9, 0.72, 10);
    });
  }

  // ── 4. Recessed panel seams between hull parts (Toaplan plate breaks) ──────────────────────
  for (let j = 0; j < h; j++) {
    for (let i = 0; i < w; i++) {
      const z = zone[j * w + i]!;
      if (z < 0) continue;
      const mat = art.materials[z];
      if (mat === 'prop') continue;
      const up = j > 0 ? zone[(j - 1) * w + i]! : -1;
      const sideIdx = 2 * i + 1 - w < 0 ? i + 1 : i - 1; // seam on the outboard side of the inner part
      const side = sideIdx >= 0 && sideIdx < w ? zone[j * w + sideIdx]! : -1;
      const seamUp = up >= 0 && up !== z && art.materials[up] !== 'prop';
      const seamSide = side >= 0 && side !== z && art.materials[side] !== 'prop' && art.order.indexOf(side) > art.order.indexOf(z);
      if (seamUp || seamSide) px.set(i, j, ramp.deep, 255, 0.3);
    }
  }

  // ── 5. `PLANE_HULLS` spars (mirrored engraved panel lines) ────────────────────────────────
  for (const [p0, p1] of hull.spars) {
    for (const side of [1, -1] as const) {
      if (side < 0 && p0[0] === 0 && p1[0] === 0) continue;
      const a = projectIdx(p0[0] * side, p0[1], w, h, bank);
      const b = projectIdx(p1[0] * side, p1[1], w, h, bank);
      px.panelSeam(Math.round(a[0]), Math.round(a[1]), Math.round(b[0]), Math.round(b[1]), ramp.deep, ramp.light);
    }
  }

  // ── 6. Intakes / scoops (dark recessed slots with lit lip) ────────────────────────────────
  for (const intake of art.intakes) {
    forEachInMirrored(intake, w, h, bank, (i, j) => {
      const lip = !inMask(i, j - 1) || !intakeContains(intake, i, j - 1, w, h, bank);
      px.set(i, j, lip ? AIRFRAME.cowlLight : ENEMY.steelDeep, 255, lip ? 0.6 : 0.2);
    });
  }

  // ── 7. Weapon energy accent (dorsal cell / capacitor / vents) + emissive core ─────────────
  for (const acc of art.accents) {
    const g = zoneGeom(acc, w, h, bank);
    forEachInMirrored(acc, w, h, bank, (i, j) => {
      const ux = clamp((i - g.right.cx) / g.right.rx, -1, 1);
      const uy = clamp((j - g.cy) / g.ry, -1, 1);
      px.setShaded(i, j, accent.ramp, ux * 0.6 + bank.rollTilt * 0.3, uy * 0.4 - 0.1, 0.85, 0.8, 26);
      if (Math.abs(ux) < 0.75 && Math.abs(uy) < 0.7) px.setEmissive(i, j, accent.glow, 210);
    });
  }

  // ── 8. Rivets (lit dot + shadow dot) ───────────────────────────────────────────────────────
  for (const r of art.rivets) {
    for (const side of [1, -1] as const) {
      const p = projectIdx(r[0] * side, r[1], w, h, bank);
      px.rivet(Math.round(p[0]), Math.round(p[1]), ramp.hi, ramp.deep);
    }
  }

  // ── 9. Wing-pod hardpoints at `PLANE_HULLS.wingPods` sockets ───────────────────────────────
  for (const socket of hull.wingPods) {
    const col = unitToCol(socket[0], w, bank);
    const row = unitToRow(socket[1], h);
    px.set(col, row, ENEMY.steelDeep, 255, 0.3);
    px.set(col, row + 1, AIRFRAME.cowl, 255, 0.5);
    px.set(col, row - 1, AIRFRAME.cowlHi, 255, 0.7);
  }

  // ── 10. Gunports (muzzle socket + art gunports): dark twin barrel slot + lit muzzle lip ─────
  const ports: HullPoint[] = [[0, hull.muzzle[1]], ...art.gunports];
  for (const port of ports) {
    for (const side of [1, -1] as const) {
      const col = unitToCol(port[0] === 0 ? side : port[0] * side, w, bank);
      const row = unitToRow(port[1], h);
      px.set(col, row, ENEMY.steelHi, 255, 0.8);
      px.set(col, row + 1, ENEMY.barrel, 255, 0.4);
      px.set(col, row + 2, ENEMY.barrel, 255, 0.4);
    }
  }

  // ── 11. Propulsion mounts at `PLANE_HULLS.propulsion.offsets` ─────────────────────────────
  const prop = hull.propulsion;
  for (const off of prop.offsets) {
    const c = projectIdx(off[0], off[1], w, h, bank);
    const r0 = prop.kind === 'jet' ? 1.6 : 1.9;
    for (let j = Math.floor(c[1] - 3); j <= Math.ceil(c[1] + 3); j++) {
      for (let i = Math.floor(c[0] - 3); i <= Math.ceil(c[0] + 3); i++) {
        const dx = i - c[0];
        const dy = j - c[1];
        const d2 = dx * dx + dy * dy;
        if (prop.kind === 'jet') {
          // Gunmetal nozzle ring + weapon-keyed afterburner glow core
          if (d2 <= 0.75) {
            px.set(i, j, accent.glow, 255, 0.5);
            px.setEmissive(i, j, accent.glow, 240);
          } else if (d2 <= r0 * r0) {
            px.setShaded(i, j, STEEL_RAMP, dx * 0.6, dy * 0.6, 0.7, 0.6, 16);
          }
        } else if (d2 <= r0 * r0) {
          // Polished propeller spinner dome
          const nz = Math.sqrt(Math.max(0.05, 1 - d2 / (r0 * r0)));
          px.setShaded(i, j, COWL_RAMP, dx / r0, dy / r0, nz, 0.9, 28);
        }
      }
    }
    if (prop.kind === 'prop') {
      const gx = Math.round(c[0] - 0.6);
      const gy = Math.round(c[1] - 0.6);
      px.set(gx, gy, AIRFRAME.glint, 255, 0.98);
      px.setEmissive(gx, gy, AIRFRAME.glint, 200);
    }
  }

  // ── 12. Canopy: framed specular glass dome + sky gleam ─────────────────────────────────────
  const canopyPx: number[] = [];
  forEachInMirrored(hull.canopy, w, h, bank, (i, j) => {
    canopyPx.push(j * w + i);
  });
  if (canopyPx.length > 0) {
    const cg = zoneGeom(hull.canopy, w, h, bank);
    const inCanopy = new Uint8Array(w * h);
    for (const p of canopyPx) inCanopy[p] = 1;
    const wide = cg.right.rx >= 1.9;
    let glint = -1;
    for (const p of canopyPx) {
      const i = p % w;
      const j = (p - i) / w;
      const dx = (i - cg.right.cx) / cg.right.rx;
      const dy = (j - cg.cy) / cg.ry;
      const frame =
        inCanopy[p - w] !== 1 ||
        inCanopy[p + w] !== 1 ||
        (wide && (i === 0 || i === w - 1 || inCanopy[p - 1] !== 1 || inCanopy[p + 1] !== 1));
      if (frame) {
        px.set(i, j, j < cg.cy ? AIRFRAME.strut : ramp.outline, 255, 0.7);
        continue;
      }
      const r2 = Math.min(1, dx * dx + dy * dy);
      px.setShaded(i, j, CANOPY_RAMP, dx * 0.9 + bank.rollTilt * 0.3, dy * 0.9, Math.sqrt(Math.max(0.05, 1 - r2)), 0.9, 28);
      // Sky gleam on the sunlit upper-left glass pixel
      if (glint < 0 || i + j < (glint % w) + (glint - (glint % w)) / w) glint = p;
    }
    if (glint >= 0) {
      const gi = glint % w;
      const gj = (glint - gi) / w;
      px.set(gi, gj, AIRFRAME.glint, 255, 0.98, -0.5, -0.6, 0.62);
      px.setEmissive(gi, gj, AIRFRAME.glint, 220);
      if (inCanopy[glint + w] === 1) {
        px.set(gi, gj + 1, AIRFRAME.canopyHi, 255, 0.95, -0.4, -0.4, 0.82);
        px.setEmissive(gi, gj + 1, AIRFRAME.canopyHi, 160);
      }
    }
  }

  // ── 13. Inner selective arcade outline (sel-out: lit top/left edges deep, shadow edges black) ─
  const edgeHex = new Int32Array(w * h).fill(-1);
  for (let j = 0; j < h; j++) {
    for (let i = 0; i < w; i++) {
      if (!inMask(i, j)) continue;
      const openUp = !inMask(i, j - 1);
      const openLeft = !inMask(i - 1, j);
      const openDown = !inMask(i, j + 1);
      const openRight = !inMask(i + 1, j);
      if (!openUp && !openLeft && !openDown && !openRight) continue;
      edgeHex[j * w + i] = openDown || openRight ? ramp.outline : ramp.deep;
    }
  }
  for (let p = 0; p < w * h; p++) {
    const hex = edgeHex[p]!;
    if (hex < 0) continue;
    const i = p % w;
    px.set(i, (p - i) / w, hex, 255, 0.12);
  }

  // ── 14. Enforce exact hull alpha mask (identical for every pilot paint) ─────────────────────────
  for (let p = 0; p < w * h; p++) {
    const i = p % w;
    const j = (p - i) / w;
    if (mask[p] === 1) {
      if (px.rgba[p * 4 + 3] === 0) px.set(i, j, ramp.main, 255, 0.5);
      px.rgba[p * 4 + 3] = 255;
    } else {
      px.clear(i, j);
    }
  }
}

function intakeContains(
  poly: readonly HullPoint[],
  i: number,
  j: number,
  w: number,
  h: number,
  bank: BankTransform,
): boolean {
  if (j < 0) return false;
  return pointInHullPolygon(poly, unprojectX(i, w, bank), 2 * j + 1 - h);
}

/** Bake one weapon-bound aircraft frame (`layer: 'L3_AirUnits'`, `pixelScale: 2`, centre anchor). */
export function bakeWeaponPlaneSprite2x(
  weaponId: WeaponId,
  pilot: PilotIndex,
  bankIdx: BankIdx,
  includeNormals = false,
): BakedSprite2x {
  const hull = PLANE_HULLS[weaponId];
  const px = new Px2x(hull.size2x[0], hull.size2x[1], includeNormals);
  paintWeaponPlane(px, weaponId, pilotRamp(pilot), bankIdx);
  return px.finalize(planeSpriteId(weaponId, pilot, bankIdx), 'L3_AirUnits', 0.5, 0.5, 2, includeNormals);
}

// ─────────────────────────────────────────────────────────────────────────────
// Absorbed auxiliary bakers (byte-identical to legacy `airframes.ts`)
// ─────────────────────────────────────────────────────────────────────────────

function bakePropBlur(frame: 0 | 1 | 2): BakedSprite2x {
  const px = new Px2x(16, 4);
  // Crisp 16×4 (8 logical px wide) translucent spinning 2× propeller blur disc with strobing blade tips & hub spinner
  const tipOffset = frame * 2;
  for (let x = 0; x < 16; x++) {
    const dist = Math.abs(x - 7.5) / 7.5;
    const baseAlpha = Math.round((1 - dist * 0.5) * 175);
    const bladeBand = ((x + tipOffset) % 4) < 2;
    const topHex = bladeBand ? AIRFRAME.cowlHi : AIRFRAME.prop;
    const botHex = bladeBand ? AIRFRAME.prop : AIRFRAME.cowlLight;
    px.set(x, 1, topHex, Math.min(240, baseAlpha + 35), 0.7);
    px.set(x, 2, botHex, baseAlpha, 0.5);
    if (dist < 0.55) {
      px.set(x, 0, AIRFRAME.cowlLight, Math.round(baseAlpha * 0.45), 0.4);
      px.set(x, 3, AIRFRAME.cowl, Math.round(baseAlpha * 0.45), 0.4);
    }
  }
  // Strobing bright blade tips (shifted per frame for crisp 60Hz spin)
  const lx = 1 + frame;
  const rx = 14 - frame;
  px.set(lx, 1, AIRFRAME.glint, 235, 0.9);
  px.set(rx, 1, AIRFRAME.glint, 235, 0.9);
  // Central spinner nut
  px.dome(7.5, 1.5, 1.8, 1.4, COWL_RAMP, 0.85, 24);
  return px.finalize(`fx_prop_blur_${frame}`, 'L3_AirUnits', 0.5, 0.5, 2, false);
}

function bakeAfterburner(frame: 0 | 1 | 2): BakedSprite2x {
  const px = new Px2x(12, 16);
  const cx = 5.5;
  const maxLen = frame === 0 ? 12.5 : frame === 1 ? 15.0 : 13.5;
  const maxWidth = frame === 0 ? 3.8 : frame === 1 ? 4.4 : 4.0;
  for (let y = 0; y < 16; y++) {
    const t = y / maxLen;
    if (t > 1) continue;
    const wobble = Math.sin(y * 1.1 + frame * 2.1) * 0.35;
    const hw = maxWidth * (1 - t * 0.78) * (0.85 + 0.15 * Math.cos(y * 1.5 + frame));
    for (let x = 0; x < 12; x++) {
      const dx = Math.abs(x - cx - wobble);
      if (dx > hw) continue;
      const u = dx / Math.max(0.4, hw);
      const heat = (1 - t * 0.7) * (1 - u * 0.65);
      let hex: number;
      let alpha = 255;
      if (heat > 0.72) hex = FX.flashWhite;
      else if (heat > 0.52) hex = WEAPON.spread.core;
      else if (heat > 0.34) hex = WEAPON.spread.bright;
      else if (heat > 0.18) {
        hex = WEAPON.flame.cobaltHi;
        alpha = 220;
      } else {
        hex = WEAPON.flame.cobalt;
        alpha = 165;
      }
      px.set(x, y, hex, alpha, 0.7);
      if (heat > 0.28) {
        px.setEmissive(x, y, hex, Math.min(255, Math.round(heat * 280)));
      }
    }
  }
  return px.finalize(`fx_afterburner_${frame}`, 'L3_AirUnits', 0.5, 0.0, 2, false);
}

function bakeWingPod(level: 2 | 3 | 4, includeNormals: boolean): BakedSprite2x {
  const px = new Px2x(6, 10);
  const bodyRamp = level === 4 ? GOLD_RAMP : STEEL_RAMP;
  // Tapered armored weapon pod body
  px.cylinder(1, 2, 4, 7, 'vertical', bodyRamp, 0.75, 20);
  // Gun barrel tip (top)
  px.rect(2, 0, 2, 2, ENEMY.barrel, 255, 0.8);
  px.set(2, 0, level === 4 ? POWER.goldHi : ENEMY.steelHi, 255, 0.9);
  // Power-level energy core pip + emissive glow
  const glowHex = level === 4 ? POWER.goldHi : level === 3 ? POWER.emeraldHi : POWER.pip;
  const glowMid = level === 4 ? POWER.gold : level === 3 ? POWER.emerald : POWER.pip;
  px.set(2, 5, glowHex, 255, 0.92);
  px.set(3, 5, glowMid, 255, 0.88);
  px.setEmissive(2, 5, glowHex, 240);
  px.setEmissive(3, 5, glowMid, 210);
  if (level >= 3) {
    px.set(2, 6, glowMid, 255, 0.85);
    px.setEmissive(2, 6, glowMid, 180);
  }
  px.outline(ENEMY.outline, 1, false);
  return px.finalize(`wing_pod_lv${level}`, 'L3_AirUnits', 0.5, 0.5, 2, includeNormals);
}

function bakeDroneFlank(includeNormals: boolean): BakedSprite2x {
  const px = new Px2x(20, 20);
  // Twin stub stabilizer winglets
  px.bevelPlate(1, 7, 5, 6, STEEL_RAMP, 1, 0.55, 14);
  px.bevelPlate(14, 7, 5, 6, STEEL_RAMP, 1, 0.55, 14);
  // Forward laser barrel
  px.cylinder(8, 1, 4, 5, 'vertical', COWL_RAMP, 0.78, 18);
  // Spherical armored fuselage dome
  px.dome(9.5, 10.5, 6.2, 6.8, STEEL_RAMP, 0.82, 22);
  // Rivets & recessed seam
  px.panelSeam(5, 10, 14, 10, ENEMY.steelDeep, ENEMY.steelLight);
  px.rivet(6, 7, ENEMY.rivet, ENEMY.steelDeep);
  px.rivet(12, 7, ENEMY.rivet, ENEMY.steelDeep);
  // Cyan optical sensor eye + emissive core
  px.dome(9.5, 12.0, 2.4, 2.4, CANOPY_RAMP, 0.92, 28, WEAPON.spread.bright);
  px.set(9, 11, AIRFRAME.glint, 255, 0.98);
  px.setEmissive(9, 11, AIRFRAME.glint, 240);
  // Exhaust vent at rear
  px.rect(8, 17, 4, 2, V03_LIVING.arcOuter, 255, 0.5);
  px.setEmissive(9, 18, V03_LIVING.arcCore, 200);
  px.outline(ENEMY.outline, 1, false);
  return px.finalize('drone_flank', 'L3_AirUnits', 0.5, 0.5, 2, includeNormals);
}

function bakeDronePointDefense(includeNormals: boolean): BakedSprite2x {
  const px = new Px2x(20, 20);
  // Hexagonal armored intercept chassis
  const hexPts: Pt2[] = [
    [9.5, 1.5],
    [17.5, 5.5],
    [17.5, 14.0],
    [9.5, 18.0],
    [1.5, 14.0],
    [1.5, 5.5],
  ];
  px.shadePoly(hexPts, STEEL_RAMP, { baseHeight: 0.72, specPower: 18, camberX: 0.52, camberY: 0.45 });
  // Panel bevel seams & corner rivets
  px.panelSeam(4, 9, 15, 9, ENEMY.steelDeep, ENEMY.steelHi);
  px.rivet(5, 5, ENEMY.rivet, ENEMY.steelDeep);
  px.rivet(13, 5, ENEMY.rivet, ENEMY.steelDeep);
  px.rivet(5, 13, ENEMY.rivet, ENEMY.steelDeep);
  px.rivet(13, 13, ENEMY.rivet, ENEMY.steelDeep);
  // Emerald/cyan point-defense emitter dome + bright emissive core
  px.dome(9.5, 9.5, 4.4, 4.4, [ENEMY.glass, AIRFRAME.canopyHi, POWER.pip, AIRFRAME.glint], 0.9, 28, POWER.pip);
  px.set(8, 8, AIRFRAME.glint, 255, 0.98);
  px.setEmissive(8, 8, AIRFRAME.glint, 250);
  px.setEmissive(9, 9, POWER.pip, 220);
  px.outline(ENEMY.outline, 1, false);
  return px.finalize('drone_point_defense', 'L3_AirUnits', 0.5, 0.5, 2, includeNormals);
}

/** 2× Armored twin-bay micro-missile wingman pod (`20×20`, `L3_AirUnits`). */
function bakeDroneMicroMissile(includeNormals: boolean): BakedSprite2x {
  const px = new Px2x(20, 20);
  // Swept lateral stabilizer stub fins
  px.bevelPlate(1, 9, 4, 7, COWL_RAMP, 1, 0.58, 12);
  px.bevelPlate(15, 9, 4, 7, COWL_RAMP, 1, 0.58, 12);
  // Twin vertical armored missile launch tubes
  px.cylinder(4, 3, 5, 13, 'vertical', STEEL_RAMP, 0.78, 18);
  px.cylinder(11, 3, 5, 13, 'vertical', STEEL_RAMP, 0.78, 18);
  // Central targeting avionics spine
  px.bevelPlate(7, 4, 6, 12, COWL_RAMP, 1, 0.84, 20);
  // Exposed micro-missile nose cones peeking out of twin forward bays
  px.rect(5, 2, 3, 2, POWER.gold, 255, 0.9);
  px.rect(12, 2, 3, 2, POWER.gold, 255, 0.9);
  px.set(6, 2, FX.flashWhite, 255, 0.96);
  px.set(13, 2, FX.flashWhite, 255, 0.96);
  px.setEmissive(6, 2, FX.flashWhite, 230);
  px.setEmissive(13, 2, FX.flashWhite, 230);
  // Amber-gold target-acquisition optics dome + emissive glint
  px.dome(9.5, 10.5, 2.4, 2.6, GOLD_RAMP, 0.92, 26, POWER.goldHi);
  px.set(9, 10, POWER.goldHi, 255, 0.98);
  px.setEmissive(9, 10, POWER.goldHi, 240);
  // Panel rivets & rear thruster glow
  px.rivet(5, 8, ENEMY.rivet, ENEMY.steelDeep);
  px.rivet(13, 8, ENEMY.rivet, ENEMY.steelDeep);
  px.rect(8, 16, 4, 2, WEAPON.flamer.mid, 255, 0.5);
  px.setEmissive(9, 17, WEAPON.flamer.hot, 210);
  px.setEmissive(10, 17, WEAPON.flamer.hot, 210);
  px.outline(ENEMY.outline, 1, false);
  return px.finalize('drone_micro_missile', 'L3_AirUnits', 0.5, 0.5, 2, includeNormals);
}

// ─────────────────────────────────────────────────────────────────────────────
// Public entry points (ready for `proceduralBakery.ts` in Wave 3.1D)
// ─────────────────────────────────────────────────────────────────────────────

function wants(id: string, opts?: BakeOptions): boolean {
  if (opts?.onlyIds && !opts.onlyIds.has(id)) return false;
  if (opts?.excludeIds?.has(id)) return false;
  return true;
}

/**
 * Bake the 50 weapon-bound Core aircraft sprites (`5 planes × P1/P2 × bm2..bp2`, native 2×,
 * `L3_AirUnits`, centre anchor). `includeNormals` defaults to `true` (unit audits), `false` at runtime.
 */
export function bakeWeaponPlanes(opts?: BakeOptions): Map<PlaneSpriteId, BakedSprite2x> {
  const includeNormals = opts?.includeNormals !== false;
  const out = new Map<PlaneSpriteId, BakedSprite2x>();
  for (const weaponId of WEAPON_PLANE_ORDER) {
    for (const pilot of [0, 1] as const) {
      for (const bankIdx of BANK_INDICES) {
        const id = planeSpriteId(weaponId, pilot, bankIdx);
        if (!wants(id, opts)) continue;
        out.set(id, bakeWeaponPlaneSprite2x(weaponId, pilot, bankIdx, includeNormals));
      }
    }
  }
  return out;
}

/**
 * Bake the 12 absorbed auxiliary sprites: 3 prop-blur frames, 3 jet-afterburner frames,
 * 3 wing pods (`lv2..4`) and 3 wingman drones — byte-identical to the legacy `airframes.ts` output.
 */
export function bakePlaneAuxiliaries(opts?: BakeOptions): Map<PlaneAuxSpriteId, BakedSprite2x> {
  const includeNormals = opts?.includeNormals !== false;
  const out = new Map<PlaneAuxSpriteId, BakedSprite2x>();
  const put = (id: PlaneAuxSpriteId, bake: () => BakedSprite2x): void => {
    if (wants(id, opts)) out.set(id, bake());
  };
  for (const f of [0, 1, 2] as const) {
    put(`fx_prop_blur_${f}`, () => bakePropBlur(f));
    put(`fx_afterburner_${f}`, () => bakeAfterburner(f));
  }
  for (const lv of [2, 3, 4] as const) put(`wing_pod_lv${lv}`, () => bakeWingPod(lv, includeNormals));
  put('drone_flank', () => bakeDroneFlank(includeNormals));
  put('drone_micro_missile', () => bakeDroneMicroMissile(includeNormals));
  put('drone_point_defense', () => bakeDronePointDefense(includeNormals));
  return out;
}

/** Combined Core bake: 50 planes + 12 auxiliaries (`62` sprites) — drop-in for `bakeAirframeSprites2x`. */
export function bakeWeaponPlaneSprites2x(opts?: BakeOptions): Map<string, BakedSprite2x> {
  const out = new Map<string, BakedSprite2x>();
  for (const [k, v] of bakeWeaponPlanes(opts)) out.set(k, v);
  for (const [k, v] of bakePlaneAuxiliaries(opts)) out.set(k, v);
  return out;
}
