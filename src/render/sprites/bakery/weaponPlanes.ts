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
import { Px2x, type BakeOptions, type BakedSprite2x, type MaterialRamp, type Pt2 } from './px2x';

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

/** Procedural fallback 2× plane bank ids for `wpn_chakram` (replaced by `v7-planes-jets` manifest when present). */
export const CHAKRAM_PLANE_SPRITE_IDS: readonly PlaneSpriteId[] = ([0, 1] as const).flatMap((pilot) =>
  BANK_INDICES.map((bank) => planeSpriteId('wpn_chakram', pilot, bank)),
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

function bakeDroneFlank(includeNormals: boolean): BakedSprite2x {
  const px = new Px2x(20, 20);
  px.bevelPlate(1, 7, 5, 6, STEEL_RAMP, 1, 0.55, 14);
  px.bevelPlate(14, 7, 5, 6, STEEL_RAMP, 1, 0.55, 14);
  px.cylinder(8, 1, 4, 5, 'vertical', COWL_RAMP, 0.78, 18);
  px.dome(9.5, 10.5, 6.2, 6.8, STEEL_RAMP, 0.82, 22);
  px.panelSeam(5, 10, 14, 10, ENEMY.steelDeep, ENEMY.steelLight);
  px.rivet(6, 7, ENEMY.rivet, ENEMY.steelDeep);
  px.rivet(12, 7, ENEMY.rivet, ENEMY.steelDeep);
  px.dome(9.5, 12.0, 2.4, 2.4, CANOPY_RAMP, 0.92, 28, WEAPON.spread.bright);
  px.set(9, 11, AIRFRAME.glint, 255, 0.98);
  px.setEmissive(9, 11, AIRFRAME.glint, 240);
  px.rect(8, 17, 4, 2, V03_LIVING.arcOuter, 255, 0.5);
  px.setEmissive(9, 18, V03_LIVING.arcCore, 200);
  px.outline(ENEMY.outline, 1, false);
  return px.finalize('drone_flank', 'L3_AirUnits', 0.5, 0.5, 2, includeNormals);
}

function bakeDronePointDefense(includeNormals: boolean): BakedSprite2x {
  const px = new Px2x(20, 20);
  const hexPts: Pt2[] = [
    [9.5, 1.5],
    [17.5, 5.5],
    [17.5, 14.0],
    [9.5, 18.0],
    [1.5, 14.0],
    [1.5, 5.5],
  ];
  px.shadePoly(hexPts, STEEL_RAMP, { baseHeight: 0.72, specPower: 18, camberX: 0.52, camberY: 0.45 });
  px.panelSeam(4, 9, 15, 9, ENEMY.steelDeep, ENEMY.steelHi);
  px.rivet(5, 5, ENEMY.rivet, ENEMY.steelDeep);
  px.rivet(13, 5, ENEMY.rivet, ENEMY.steelDeep);
  px.rivet(5, 13, ENEMY.rivet, ENEMY.steelDeep);
  px.rivet(13, 13, ENEMY.rivet, ENEMY.steelDeep);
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
  px.bevelPlate(1, 9, 4, 7, COWL_RAMP, 1, 0.58, 12);
  px.bevelPlate(15, 9, 4, 7, COWL_RAMP, 1, 0.58, 12);
  px.cylinder(4, 3, 5, 13, 'vertical', STEEL_RAMP, 0.78, 18);
  px.cylinder(11, 3, 5, 13, 'vertical', STEEL_RAMP, 0.78, 18);
  px.bevelPlate(7, 4, 6, 12, COWL_RAMP, 1, 0.84, 20);
  px.rect(5, 2, 3, 2, POWER.gold, 255, 0.9);
  px.rect(12, 2, 3, 2, POWER.gold, 255, 0.9);
  px.set(6, 2, FX.flashWhite, 255, 0.96);
  px.set(13, 2, FX.flashWhite, 255, 0.96);
  px.setEmissive(6, 2, FX.flashWhite, 230);
  px.setEmissive(13, 2, FX.flashWhite, 230);
  px.dome(9.5, 10.5, 2.4, 2.6, GOLD_RAMP, 0.92, 26, POWER.goldHi);
  px.set(9, 10, POWER.goldHi, 255, 0.98);
  px.setEmissive(9, 10, POWER.goldHi, 240);
  px.rivet(5, 8, ENEMY.rivet, ENEMY.steelDeep);
  px.rivet(13, 8, ENEMY.rivet, ENEMY.steelDeep);
  px.rect(8, 16, 4, 2, WEAPON.flamer.mid, 255, 0.5);
  px.setEmissive(9, 17, WEAPON.flamer.hot, 210);
  px.setEmissive(10, 17, WEAPON.flamer.hot, 210);
  px.outline(ENEMY.outline, 1, false);
  return px.finalize('drone_micro_missile', 'L3_AirUnits', 0.5, 0.5, 2, includeNormals);
}

function wants(id: string, opts?: BakeOptions): boolean {
  if (opts?.onlyIds && !opts.onlyIds.has(id)) return false;
  if (opts?.excludeIds?.has(id)) return false;
  return true;
}

/** Bake the 3 code-painted 2× wingman drones (`drone_flank`, `drone_micro_missile`, `drone_point_defense`). */
export function bakeDroneSprites2x(opts?: BakeOptions): Map<DroneSpriteId, BakedSprite2x> {
  const includeNormals = opts?.includeNormals !== false;
  const out = new Map<DroneSpriteId, BakedSprite2x>();
  const put = (id: DroneSpriteId, bake: () => BakedSprite2x): void => {
    if (wants(id, opts)) out.set(id, bake());
  };
  put('drone_flank', () => bakeDroneFlank(includeNormals));
  put('drone_micro_missile', () => bakeDroneMicroMissile(includeNormals));
  put('drone_point_defense', () => bakeDronePointDefense(includeNormals));
  return out;
}

// ─────────────────────────────────────────────────────────────────────────────
// Procedural 2× Fallback — KX-6 Cobalt Glaive (`plane_chakram_p{1,2}_{bm2..bp2}`, 56×22 = 28×11 logical)
// ─────────────────────────────────────────────────────────────────────────────

function bakeChakramPlaneBank2x(pilot: PilotIndex, bankIdx: BankIdx, includeNormals: boolean): BakedSprite2x {
  const hull = PLANE_HULLS.wpn_chakram;
  const bank = BANK_TRANSFORMS[bankIdx];
  const w = hull.size2x[0]; // 56
  const h = hull.size2x[1]; // 22
  const id = planeSpriteId('wpn_chakram', pilot, bankIdx);
  const px = new Px2x(w, h, includeNormals);
  const mask = planeBankMask('wpn_chakram', bankIdx);
  const isP2 = pilot === 1;

  // D-100: P1 KX-6 Cobalt Glaive flies Royal Cobalt + Ice-Silver; P2 flies Pearl-White + Cyan-Cobalt (0-px alpha parity).
  const bodyDeep = isP2 ? ENEMY.steel : WEAPON.chakram.deep;
  const bodyMid = isP2 ? ENEMY.steelLight : WEAPON.chakram.dark;
  const bodyHi = isP2 ? ENEMY.steelHi : WEAPON.chakram.bright;
  const trimMain = isP2 ? WEAPON.spread.dark : WEAPON.chakram.bright;
  const trimHi = isP2 ? WEAPON.spread.bright : WEAPON.chakram.hot;
  const edgeGlow = isP2 ? WEAPON.spread.bright : WEAPON.chakram.hot;
  const edgeHot = WEAPON.chakram.hot;

  for (let j = 0; j < h; j++) {
    const uy = 2 * j + 1 - h;
    for (let i = 0; i < w; i++) {
      if (mask.data[j * w + i] === 0) continue;
      const uxSigned = 2 * i + 1 - w;
      const ax = unprojectX(i, w, bank);

      // Determine hull part membership: 0 = central disc hub, 1 = crescent wing, 2 = rear nacelle.
      const inCanopy = pointInHullPolygon(hull.canopy, ax, uy);
      const inHub = pointInHullPolygon(hull.parts[0]!, ax, uy);
      const inNacelle = pointInHullPolygon(hull.parts[2]!, ax, uy);

      // Top-left directional key light shifted subtly by bank roll tilt.
      const light = (-uxSigned / w) * 0.55 + (-uy / h) * 0.55 - bank.rollTilt * 0.18;

      let col: number;
      if (inCanopy) {
        col = light > 0.25 ? AIRFRAME.glint : light > 0.0 ? AIRFRAME.canopyHi : AIRFRAME.canopy;
      } else if (inNacelle) {
        col = uy > 14 ? ENEMY.steelDeep : light > 0.1 ? ENEMY.steelLight : ENEMY.steelDark;
      } else if (inHub) {
        // Central hub with pilot recognition stripe along nose & spine.
        if (ax <= 3 && uy <= -12) {
          col = trimHi;
        } else if (ax >= 4 && ax <= 8 && uy >= 4 && uy <= 14) {
          col = trimMain;
        } else {
          col = light > 0.16 ? bodyHi : light > -0.14 ? bodyMid : bodyDeep;
        }
      } else {
        // Razor crescent boomerang wings: bright electric-cobalt leading edge + pilot trim chevron.
        const isLeadingEdge = j === 0 || mask.data[(j - 1) * w + i] === 0 || (j > 1 && mask.data[(j - 2) * w + i] === 0 && uy < -8);
        const isTrimBand = ax >= 22 && ax <= 36 && Math.abs(uy + ax * 0.26) < 4.5;
        if (isLeadingEdge && ax >= 18) {
          col = ax >= 44 ? edgeHot : edgeGlow;
        } else if (isTrimBand) {
          col = light > 0.05 ? trimHi : trimMain;
        } else {
          col = light > 0.18 ? bodyHi : light > -0.15 ? bodyMid : bodyDeep;
        }
      }
      px.set(i, j, col, 255, inHub ? 0.82 : 0.65);
    }
  }

  // Inner selective dark outline (strictly INSIDE `mask.data` so P1/P2 keep exact 0-px alpha parity).
  for (let j = 0; j < h; j++) {
    for (let i = 0; i < w; i++) {
      if (mask.data[j * w + i] === 0) continue;
      const nUp = j > 0 && mask.data[(j - 1) * w + i] === 1;
      const nDn = j + 1 < h && mask.data[(j + 1) * w + i] === 1;
      const nLt = i > 0 && mask.data[j * w + (i - 1)] === 1;
      const nRt = i + 1 < w && mask.data[j * w + (i + 1)] === 1;
      if (nUp && nDn && nLt && nRt) continue;
      px.set(i, j, !nDn || !nRt ? ENEMY.outline : bodyDeep, 255, 0.35);
    }
  }

  return px.finalize(id, 'L3_AirUnits', 0.5, 0.5, 2, includeNormals);
}

/** Bake procedural 2× fallback sprites for `wpn_chakram` (`plane_chakram_p{1,2}_{bm2..bp2}`, 56×22 = 28×11 logical). */
export function bakeChakramPlaneSprites2x(opts?: BakeOptions): Map<PlaneSpriteId, BakedSprite2x> {
  const includeNormals = opts?.includeNormals !== false;
  const out = new Map<PlaneSpriteId, BakedSprite2x>();
  for (const pilot of [0, 1] as const) {
    for (const bank of BANK_INDICES) {
      const id = planeSpriteId('wpn_chakram', pilot, bank);
      if (wants(id, opts)) out.set(id, bakeChakramPlaneBank2x(pilot, bank, includeNormals));
    }
  }
  return out;
}
