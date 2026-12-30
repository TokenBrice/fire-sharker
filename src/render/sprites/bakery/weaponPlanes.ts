/**
 * Fire Sharker — Player Plane Geometry/Socket Contracts & Code-Painted Wingman Drones.
 *
 * ZERO PixiJS / DOM imports — pure deterministic `Px2x` pixel-art bakery safe for headless Vitest.
 *
 * The 50 player plane hulls and propeller blur discs are served by the committed v0.8 sprite packs
 * (`v7-planes-jets`, `v7-planes-props`). This module retains:
 *  - Bank/pilot naming & foreshortening helpers (`planeSpriteId`, `BANK_SUFFIX`, `BANK_TRANSFORMS`,
 *    `bankSideScale`, `PLANE_SPRITE_IDS`) used by `renderer.ts`, `livingWorld.ts`, and `victoryDance.ts`.
 *  - Weapon-keyed propulsion & wing-pod socket tables derived from `PLANE_HULLS`.
 *  - The 3 code-painted 2× wingman drone sprites (`drone_flank`, `drone_micro_missile`, `drone_point_defense`).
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
import { AIRFRAME, ENEMY, FX, PLAYER, POWER, V03_LIVING, WEAPON } from '../../palette';
import { Px2x, type BakedSprite2x, type MaterialRamp, type Pt2 } from './px2x';

// ─────────────────────────────────────────────────────────────────────────────
// Bank / pilot vocabulary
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

/** Canonical plane sprite alias id for a weapon-bound aircraft, pilot (`0 | 1`) and bank step (`-2..+2`). */
export function planeSpriteId(weaponId: WeaponId, pilot: PilotIndex, bankIdx: BankIdx): PlaneSpriteId {
  const shortKey = WEAPON_PLANES[weaponId].shortKey;
  const pNum: 1 | 2 = pilot === 0 ? 1 : 2;
  return `plane_${shortKey}_p${pNum}_${BANK_SUFFIX[bankIdx]}`;
}

/** All 60 plane sprite alias ids (`WEAPON_PLANE_ORDER` × P1/P2 × `bm2..bp2`). */
export const PLANE_SPRITE_IDS: readonly PlaneSpriteId[] = WEAPON_PLANE_ORDER.flatMap((weaponId) =>
  ([0, 1] as const).flatMap((pilot) => BANK_INDICES.map((bank) => planeSpriteId(weaponId, pilot, bank))),
);

/** The 3 code-painted wingman drone sprite ids. */
export const DRONE_SPRITE_IDS = [
  'drone_flank',
  'drone_micro_missile',
  'drone_point_defense',
] as const;
export type DroneSpriteId = (typeof DRONE_SPRITE_IDS)[number];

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

export interface PlaneSpriteMask {
  readonly w: number;
  readonly h: number;
  readonly data: Uint8Array;
}

function unprojectX(i: number, w: number, bank: BankTransform): number {
  const ux = 2 * i + 1 - w;
  if (ux < 0) return -ux / bank.leftScale;
  return ux / bank.rightScale;
}

/** Rasterize a plane silhouette for a bank frame from `PLANE_HULLS` (used for wingtip pip placement). */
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

// ─────────────────────────────────────────────────────────────────────────────
// Code-painted 2× Wingman Drones (`drone_flank`, `drone_micro_missile`, `drone_point_defense`)
// ─────────────────────────────────────────────────────────────────────────────

const COWL_RAMP: MaterialRamp = [AIRFRAME.strut, AIRFRAME.cowl, AIRFRAME.cowlLight, AIRFRAME.cowlHi];
const CANOPY_RAMP: MaterialRamp = [AIRFRAME.canopy, ENEMY.glass, ENEMY.glassHi, AIRFRAME.canopyHi, AIRFRAME.glint];
const STEEL_RAMP: MaterialRamp = [ENEMY.steelDeep, ENEMY.steelDark, ENEMY.steel, ENEMY.steelLight, ENEMY.steelHi];
const GOLD_RAMP: MaterialRamp = [POWER.goldDeep, PLAYER.p2.main, POWER.gold, POWER.goldHi];

function bakeDroneFlank(): BakedSprite2x {
  const px = new Px2x(20, 20);
  px.bevelPlate(1, 7, 5, 6, STEEL_RAMP, 1, 14);
  px.bevelPlate(14, 7, 5, 6, STEEL_RAMP, 1, 14);
  px.cylinder(8, 1, 4, 5, COWL_RAMP, 18);
  px.dome(9.5, 10.5, 6.2, 6.8, STEEL_RAMP, 22);
  px.panelSeam(5, 10, 14, 10, ENEMY.steelDeep, ENEMY.steelLight);
  px.rivet(6, 7, ENEMY.rivet, ENEMY.steelDeep);
  px.rivet(12, 7, ENEMY.rivet, ENEMY.steelDeep);
  px.dome(9.5, 12.0, 2.4, 2.4, CANOPY_RAMP, 28);
  px.set(9, 11, AIRFRAME.glint);
  px.rect(8, 17, 4, 2, V03_LIVING.arcOuter);
  px.outline(ENEMY.outline, 1, false);
  return px.finalize('drone_flank', 'L3_AirUnits');
}

function bakeDronePointDefense(): BakedSprite2x {
  const px = new Px2x(20, 20);
  const hexPts: Pt2[] = [
    [9.5, 1.5],
    [17.5, 5.5],
    [17.5, 14.0],
    [9.5, 18.0],
    [1.5, 14.0],
    [1.5, 5.5],
  ];
  px.shadePoly(hexPts, STEEL_RAMP, { specPower: 18, camberX: 0.52, camberY: 0.45 });
  px.panelSeam(4, 9, 15, 9, ENEMY.steelDeep, ENEMY.steelHi);
  px.rivet(5, 5, ENEMY.rivet, ENEMY.steelDeep);
  px.rivet(13, 5, ENEMY.rivet, ENEMY.steelDeep);
  px.rivet(5, 13, ENEMY.rivet, ENEMY.steelDeep);
  px.rivet(13, 13, ENEMY.rivet, ENEMY.steelDeep);
  px.dome(9.5, 9.5, 4.4, 4.4, [ENEMY.glass, AIRFRAME.canopyHi, POWER.pip, AIRFRAME.glint], 28);
  px.set(8, 8, AIRFRAME.glint);
  px.outline(ENEMY.outline, 1, false);
  return px.finalize('drone_point_defense', 'L3_AirUnits');
}

/** 2× Armored twin-bay micro-missile wingman pod (`20×20`, `L3_AirUnits`). */
function bakeDroneMicroMissile(): BakedSprite2x {
  const px = new Px2x(20, 20);
  px.bevelPlate(1, 9, 4, 7, COWL_RAMP, 1, 12);
  px.bevelPlate(15, 9, 4, 7, COWL_RAMP, 1, 12);
  px.cylinder(4, 3, 5, 13, STEEL_RAMP, 18);
  px.cylinder(11, 3, 5, 13, STEEL_RAMP, 18);
  px.bevelPlate(7, 4, 6, 12, COWL_RAMP, 1, 20);
  px.rect(5, 2, 3, 2, POWER.gold);
  px.rect(12, 2, 3, 2, POWER.gold);
  px.set(6, 2, FX.flashWhite);
  px.set(13, 2, FX.flashWhite);
  px.dome(9.5, 10.5, 2.4, 2.6, GOLD_RAMP, 26);
  px.set(9, 10, POWER.goldHi);
  px.rivet(5, 8, ENEMY.rivet, ENEMY.steelDeep);
  px.rivet(13, 8, ENEMY.rivet, ENEMY.steelDeep);
  px.rect(8, 16, 4, 2, WEAPON.flamer.mid);
  px.outline(ENEMY.outline, 1, false);
  return px.finalize('drone_micro_missile', 'L3_AirUnits');
}

/** Bake the 3 code-painted 2× wingman drones (`drone_flank`, `drone_micro_missile`, `drone_point_defense`). */
export function bakeDroneSprites2x(): Map<DroneSpriteId, BakedSprite2x> {
  return new Map<DroneSpriteId, BakedSprite2x>([
    ['drone_flank', bakeDroneFlank()],
    ['drone_micro_missile', bakeDroneMicroMissile()],
    ['drone_point_defense', bakeDronePointDefense()],
  ]);
}
