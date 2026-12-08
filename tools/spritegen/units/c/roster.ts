// Classic rail + vehicle Track L roster (task u2): every sprite of assets/sprites/c-rail in build order, plus how each
// enemy is assembled for the contact sheet (runtime side: ENEMY_SPLIT_TURRETS + V8_UNIT_RIGS u2 entries).

import { rotZ, type Mesh } from '../../mesh.ts';
import type { Decal, RenderSpec } from '../../render.ts';
import { rotateDecals } from '../s2/parts.ts';
import { LOCO_SHIFT, LOCO_SPEC, locomotive, locomotiveDecals, locomotiveWreck } from './locomotive.ts';
import { FLAK_CAR_SPEC, FLAK_MOUNT_SPEC, flakCar, flakCarWreck, flakMount, railCarHusk } from './flakCar.ts';
import { CANNON_CAR_SPEC, CANNON_MOUNT_SPEC, CANNON_SHIFT, cannonCar, cannonCarWreck, cannonMount } from './cannonCar.ts';
import { shiftAlong } from './railParts.ts';
import { RAIL_DRONE_SPEC, RAIL_DRONE_SPIN_FRAMES, railDrone, railDroneDecals } from './railDrone.ts';
import { CRAWLER_HULL_SPEC, CRAWLER_RING, CRAWLER_TURRET_SPEC, CRAWLER_WRECK_SPEC, crawlerHull, crawlerTurret, crawlerWreck } from './heavyCrawler.ts';
import { SUPPLY_TRUCK_SPEC, SUPPLY_TRUCK_WRECK_SPEC, supplyTruck, supplyTruckWreck } from './supplyTruck.ts';

type Model = { mesh: Mesh; decals?: Decal[] };
type Layer = 'L1_GroundFX' | 'L2_GroundUnits' | 'L3_AirUnits';

export interface CStatic {
  readonly id: string;
  readonly spec: RenderSpec;
  readonly model: () => Model;
  readonly layer: Layer;
  readonly tags: readonly string[];
  readonly replaces?: string;
  readonly wreckOf?: string;
}
export interface CDir {
  readonly base: string;
  readonly count: 9 | 16;
  readonly spec: RenderSpec;
  readonly model: (rad: number) => Model;
  readonly tags: readonly string[];
  readonly replaces: string;
}
export type CItem = CStatic | CDir;

const turned = (f: () => Model) => (rad: number): Model => {
  const { mesh, decals } = f();
  return { mesh: rotZ(mesh, rad), decals: rotateDecals(decals ?? [], rad) };
};
const plain = (f: () => Mesh) => (): Model => ({ mesh: f() });
const U = 'L2_GroundUnits' as const, W = 'L1_GroundFX' as const;

export const ROSTER: readonly CItem[] = [
  { id: 'rail_locomotive', spec: LOCO_SPEC, model: () => shiftAlong({ mesh: locomotive(), decals: locomotiveDecals() }, LOCO_SHIFT), layer: U, tags: ['rail', 'locomotive'], replaces: 'enemy_rail_locomotive' },
  { id: 'rail_locomotive_wreck', spec: LOCO_SPEC, model: () => shiftAlong(locomotiveWreck(), LOCO_SHIFT), layer: W, tags: ['rail', 'locomotive', 'wreck'], wreckOf: 'enemy_rail_locomotive' },

  { id: 'rail_flak_car', spec: FLAK_CAR_SPEC, model: plain(flakCar), layer: U, tags: ['rail', 'flak_car', 'hull'], replaces: 'enemy_rail_flak_car' },
  { base: 'rail_flak_mount', count: 16, spec: FLAK_MOUNT_SPEC, model: turned(plain(flakMount)), tags: ['rail', 'flak_car', 'turret'], replaces: 'enemy_rail_flak_turret' },
  { id: 'rail_flak_car_wreck', spec: FLAK_CAR_SPEC, model: flakCarWreck, layer: W, tags: ['rail', 'flak_car', 'wreck'], wreckOf: 'enemy_rail_flak_car' },

  { id: 'rail_cannon_car', spec: CANNON_CAR_SPEC, model: () => shiftAlong({ mesh: cannonCar() }, CANNON_SHIFT), layer: U, tags: ['rail', 'cannon_car', 'hull'], replaces: 'enemy_rail_cannon_car' },
  { base: 'rail_cannon_mount', count: 16, spec: CANNON_MOUNT_SPEC, model: turned(plain(cannonMount)), tags: ['rail', 'cannon_car', 'turret'], replaces: 'enemy_rail_cannon_turret' },
  { id: 'rail_cannon_car_wreck', spec: CANNON_CAR_SPEC, model: () => shiftAlong(cannonCarWreck(), CANNON_SHIFT), layer: W, tags: ['rail', 'cannon_car', 'wreck'], wreckOf: 'enemy_rail_cannon_car' },
  { id: 'rail_car_husk', spec: FLAK_CAR_SPEC, model: railCarHusk, layer: W, tags: ['rail', 'wreck'], wreckOf: 'husk_rail_car' },

  { id: 'citadel_rail_drone', spec: RAIL_DRONE_SPEC, model: () => ({ mesh: railDrone(0), decals: railDroneDecals() }), layer: 'L3_AirUnits', tags: ['air', 'rail_drone'], replaces: 'enemy_citadel_rail_drone' },
  // q1: rotor spin loop, stepped by the V8_UNIT_RIGS `pulse` entry (frame r0 = the static sprite above)
  ...Array.from({ length: RAIL_DRONE_SPIN_FRAMES }, (_, k): CStatic => (
    { id: `citadel_rail_drone_r${k}`, spec: RAIL_DRONE_SPEC, model: () => ({ mesh: railDrone(k), decals: railDroneDecals() }), layer: 'L3_AirUnits', tags: ['air', 'rail_drone', 'spin'] })),

  { base: 'heavy_crawler_hull', count: 16, spec: CRAWLER_HULL_SPEC, model: turned(plain(crawlerHull)), tags: ['heavy_crawler', 'hull'], replaces: 'enemy_heavy_crawler' },
  { base: 'heavy_crawler_turret', count: 16, spec: CRAWLER_TURRET_SPEC, model: turned(plain(crawlerTurret)), tags: ['heavy_crawler', 'turret'], replaces: 'enemy_heavy_crawler_turret' },
  { id: 'heavy_crawler_wreck', spec: CRAWLER_WRECK_SPEC, model: crawlerWreck, layer: W, tags: ['heavy_crawler', 'wreck'], wreckOf: 'husk_heavy_crawler' },


  { base: 'supply_truck', count: 16, spec: SUPPLY_TRUCK_SPEC, model: turned(plain(supplyTruck)), tags: ['supply_convoy', 'hull'], replaces: 'enemy_supply_convoy' },
  { id: 'supply_truck_wreck', spec: SUPPLY_TRUCK_WRECK_SPEC, model: supplyTruckWreck, layer: W, tags: ['supply_convoy', 'wreck'], wreckOf: 'husk_convoy' },
];

/** Contact-sheet assembly (logical px, hull facing down). */
export interface PreviewUnit {
  readonly name: string;
  readonly hull: string;
  readonly hullDirs?: 16;
  readonly turrets?: readonly { readonly base: string; readonly ring: readonly [number, number] }[];
  readonly wreck?: string;
  readonly air?: boolean;
  readonly shadow?: readonly [number, number];
}

export const RAIL_SHADOW = [4, 5] as const;

export const PREVIEW: readonly PreviewUnit[] = [
  { name: 'locomotive', hull: 'rail_locomotive', wreck: 'rail_locomotive_wreck', shadow: RAIL_SHADOW },
  { name: 'flak car', hull: 'rail_flak_car', turrets: [{ base: 'rail_flak_mount', ring: [0, 0] }], wreck: 'rail_flak_car_wreck', shadow: RAIL_SHADOW },
  { name: 'cannon car', hull: 'rail_cannon_car', turrets: [{ base: 'rail_cannon_mount', ring: [0, CANNON_SHIFT] }], wreck: 'rail_cannon_car_wreck', shadow: RAIL_SHADOW },
  { name: 'heavy crawler', hull: 'heavy_crawler_hull', hullDirs: 16, turrets: [{ base: 'heavy_crawler_turret', ring: CRAWLER_RING }], wreck: 'heavy_crawler_wreck', shadow: [4, 5] },
  { name: 'supply truck', hull: 'supply_truck', hullDirs: 16, wreck: 'supply_truck_wreck' },
  { name: 'rail drone', hull: 'citadel_rail_drone', air: true },
];
