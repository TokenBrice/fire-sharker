// Classic Stage 2 Track L roster: every sprite of assets/sprites/s2-ground in build order, plus how each enemy is
// assembled at runtime (for the contact sheet; the runtime side lives in V8_UNIT_RIGS, src/render/sprites/v8Packs.ts).

import type { RosterItem } from '../../buildS2Ground.ts';
import { rotZ, type Mesh } from '../../mesh.ts';
import type { Decal } from '../../render.ts';
import { rotateDecals } from './parts.ts';
import { HEAVY_TANK_HULL_SPEC, HEAVY_TANK_RING, HEAVY_TANK_TURRET_SPEC, HEAVY_TANK_WRECK_SPEC, heavyTankHull, heavyTankTurret, heavyTankWreck } from './heavyTank.ts';
import { LIGHT_TANK_HULL_SPEC, LIGHT_TANK_RING, LIGHT_TANK_TURRET_SPEC, LIGHT_TANK_WRECK_SPEC, lightTankHull, lightTankTurret, lightTankWreck } from './lightTank.ts';
import { GUNBOAT_RING, GUNBOAT_SPEC, GUNBOAT_TURRET_SPEC2, gunboatHull, gunboatTurret, gunboatWreck2 } from './patrolGunboat.ts';
import { AA_BASE_SPEC, AA_MOUNT_SPEC, aaBase, aaMount, aaWreck } from './aaTurret.ts';
import { ROCKET_BASE_SPEC, ROCKET_LAUNCHER_SPEC, rocketBase, rocketLauncher, rocketWreck } from './rocketBattery.ts';
import { DESTROYER_RINGS, DESTROYER_SPEC, DESTROYER_TURRET_SPEC, destroyerHull, destroyerTurret, destroyerWreck } from './destroyer.ts';
import { CRUISER_SOCKETS, CRUISER_SPEC, CRUISER_TURRET_SPEC, cruiserHull, cruiserTurret, cruiserWreck } from './cruiser.ts';
import { LANDSHIP_SOCKETS, LANDSHIP_SPEC, LANDSHIP_TURRET_SPEC, landshipHull, landshipTurret, landshipWreck } from './landship.ts';
import { CONVOY_SPEC, CONVOY_WRECK_SPEC, convoyWreck, truck } from './convoy.ts';
import { FUEL_DEPOT_SPEC, fuelDepot, fuelDepotWreck } from './fuelDepot.ts';
import { BUNKER_SPEC, bunker, bunkerWreck } from './bunker.ts';
import { HANGAR_SPEC, hangar, hangarWreck } from './hangar.ts';

type Model = { mesh: Mesh; decals?: Decal[] };
const turned = (f: () => Model) => (rad: number): Model => {
  const { mesh, decals } = f();
  return { mesh: rotZ(mesh, rad), decals: rotateDecals(decals ?? [], rad) };
};
const plain = (f: () => Mesh) => (): Model => ({ mesh: f() });
const U = 'L2_GroundUnits' as const, W = 'L1_GroundFX' as const;

export const ROSTER: readonly RosterItem[] = [
  { base: 'light_tank_hull', count: 16, spec: LIGHT_TANK_HULL_SPEC, model: turned(plain(lightTankHull)), tags: ['light_tank', 'hull'], replaces: 'enemy_tank_light' },
  { base: 'light_tank_turret', count: 16, spec: LIGHT_TANK_TURRET_SPEC, model: turned(plain(lightTankTurret)), tags: ['light_tank', 'turret'], replaces: 'enemy_tank_light_turret' },
  { id: 'light_tank_wreck', spec: LIGHT_TANK_WRECK_SPEC, model: lightTankWreck, layer: W, tags: ['light_tank', 'wreck'], wreckOf: 'husk_tank_light' },

  { base: 'heavy_tank_hull', count: 16, spec: HEAVY_TANK_HULL_SPEC, model: turned(plain(heavyTankHull)), tags: ['heavy_tank', 'hull'], replaces: 'enemy_tank_heavy' },
  { base: 'heavy_tank_turret', count: 16, spec: HEAVY_TANK_TURRET_SPEC, model: turned(plain(heavyTankTurret)), tags: ['heavy_tank', 'turret'], replaces: 'enemy_tank_heavy_turret' },
  { id: 'heavy_tank_wreck', spec: HEAVY_TANK_WRECK_SPEC, model: heavyTankWreck, layer: W, tags: ['heavy_tank', 'wreck'], wreckOf: 'husk_tank_heavy' },

  { id: 'aa_base', spec: AA_BASE_SPEC, model: plain(aaBase), layer: U, tags: ['aa_turret', 'base'], replaces: 'enemy_aa_turret' },
  { base: 'aa_mount', count: 16, spec: AA_MOUNT_SPEC, model: turned(plain(aaMount)), tags: ['aa_turret', 'turret'], replaces: 'enemy_aa_turret_gun' },
  { id: 'aa_wreck', spec: AA_BASE_SPEC, model: aaWreck, layer: W, tags: ['aa_turret', 'wreck'], wreckOf: 'enemy_aa_turret' },

  { id: 'rocket_battery_base', spec: ROCKET_BASE_SPEC, model: plain(rocketBase), layer: U, tags: ['rocket_battery', 'base'], replaces: 'enemy_rocket_battery' },
  { base: 'rocket_battery_launcher', count: 16, spec: ROCKET_LAUNCHER_SPEC, model: turned(plain(rocketLauncher)), tags: ['rocket_battery', 'turret'], replaces: 'enemy_rocket_battery_pod' },
  { id: 'rocket_battery_wreck', spec: ROCKET_BASE_SPEC, model: rocketWreck, layer: W, tags: ['rocket_battery', 'wreck'], wreckOf: 'enemy_rocket_battery' },

  { id: 'patrol_gunboat_hull', spec: GUNBOAT_SPEC, model: plain(gunboatHull), layer: U, tags: ['gunboat', 'hull'], replaces: 'enemy_gunboat' },
  { base: 'patrol_gunboat_turret', count: 9, spec: GUNBOAT_TURRET_SPEC2, model: turned(plain(gunboatTurret)), tags: ['gunboat', 'turret'], replaces: 'v8_gunboat_turret' },
  { id: 'patrol_gunboat_wreck', spec: GUNBOAT_SPEC, model: gunboatWreck2, layer: W, tags: ['gunboat', 'wreck'], wreckOf: 'enemy_gunboat' },

  { id: 'destroyer_hull', spec: DESTROYER_SPEC, model: plain(destroyerHull), layer: U, tags: ['destroyer', 'hull'], replaces: 'enemy_destroyer' },
  { base: 'destroyer_turret', count: 16, spec: DESTROYER_TURRET_SPEC, model: turned(plain(destroyerTurret)), tags: ['destroyer', 'turret'], replaces: 'enemy_destroyer_turret' },
  { id: 'destroyer_wreck', spec: DESTROYER_SPEC, model: destroyerWreck, layer: W, tags: ['destroyer', 'wreck'], wreckOf: 'enemy_destroyer' },

  { id: 'heavy_cruiser_hull', spec: CRUISER_SPEC, model: plain(cruiserHull), layer: U, tags: ['heavy_cruiser', 'hull'], replaces: 'enemy_heavy_cruiser' },
  { base: 'heavy_cruiser_turret', count: 16, spec: CRUISER_TURRET_SPEC, model: turned(plain(() => cruiserTurret())), tags: ['heavy_cruiser', 'turret'], replaces: 'v8_heavy_cruiser_turret' },
  { id: 'heavy_cruiser_wreck', spec: CRUISER_SPEC, model: cruiserWreck, layer: W, tags: ['heavy_cruiser', 'wreck'], wreckOf: 'enemy_heavy_cruiser' },

  { id: 'heavy_landship_hull', spec: LANDSHIP_SPEC, model: plain(landshipHull), layer: U, tags: ['heavy_landship', 'hull'], replaces: 'enemy_heavy_landship' },
  { base: 'heavy_landship_turret', count: 16, spec: LANDSHIP_TURRET_SPEC, model: turned(plain(landshipTurret)), tags: ['heavy_landship', 'turret'], replaces: 'enemy_heavy_turret' },
  { id: 'heavy_landship_wreck', spec: LANDSHIP_SPEC, model: landshipWreck, layer: W, tags: ['heavy_landship', 'wreck'], wreckOf: 'husk_heavy_landship' },

  { base: 'convoy_truck', count: 16, spec: CONVOY_SPEC, model: turned(plain(truck)), tags: ['desert_convoy', 'hull'], replaces: 'enemy_desert_convoy' },
  { id: 'convoy_truck_wreck', spec: CONVOY_WRECK_SPEC, model: convoyWreck, layer: W, tags: ['desert_convoy', 'wreck'], wreckOf: 'enemy_desert_convoy' },

  { id: 'fuel_depot', spec: FUEL_DEPOT_SPEC, model: plain(fuelDepot), layer: U, tags: ['fuel_depot'], replaces: 'enemy_fuel_depot' },
  { id: 'fuel_depot_wreck', spec: FUEL_DEPOT_SPEC, model: fuelDepotWreck, layer: W, tags: ['fuel_depot', 'wreck'], wreckOf: 'enemy_fuel_depot' },

  { id: 'shutter_bunker_closed', spec: BUNKER_SPEC, model: plain(() => bunker(0)), layer: U, tags: ['shutter_bunker', 'closed'], replaces: 'enemy_desert_bunker_closed' },
  { id: 'shutter_bunker_half', spec: BUNKER_SPEC, model: plain(() => bunker(0.5)), layer: U, tags: ['shutter_bunker', 'half'], replaces: 'enemy_desert_bunker_half' },
  { id: 'shutter_bunker_open', spec: BUNKER_SPEC, model: plain(() => bunker(1)), layer: U, tags: ['shutter_bunker', 'open'], replaces: 'enemy_desert_bunker_open' },
  { id: 'shutter_bunker_wreck', spec: BUNKER_SPEC, model: bunkerWreck, layer: W, tags: ['shutter_bunker', 'wreck'], wreckOf: 'enemy_desert_shutter_bunker' },

  { id: 'hangar', spec: HANGAR_SPEC, model: plain(hangar), layer: U, tags: ['hangar'], replaces: 'enemy_destructible_hangar' },
  { id: 'hangar_wreck', spec: HANGAR_SPEC, model: hangarWreck, layer: W, tags: ['hangar', 'wreck'], wreckOf: 'husk_destructible_hangar' },
];

/** How the contact sheet assembles each enemy (logical px, hull facing down). */
export interface PreviewUnit {
  readonly name: string;
  /** Hull sprite id (no prefix) or a 16-frame hull set base. */
  readonly hull: string;
  readonly hullDirs?: 16;
  readonly turrets?: readonly { readonly base: string; readonly count: 9 | 16; readonly ring: readonly [number, number] }[];
  readonly wreck?: string;
  readonly states?: readonly string[];
  readonly shadow?: readonly [number, number];
  /** Terrain behind it on the sheet: land | forest | grass | sea | base. */
  readonly bg?: string;
}

const SHIP_SHADOW = [5, 6] as const;
const STRUCT_SHADOW = [6, 6] as const;

export const PREVIEW: readonly PreviewUnit[] = [
  { name: 'light tank', hull: 'light_tank_hull', hullDirs: 16, turrets: [{ base: 'light_tank_turret', count: 16, ring: LIGHT_TANK_RING }], wreck: 'light_tank_wreck', bg: 'grass' },
  { name: 'heavy tank', hull: 'heavy_tank_hull', hullDirs: 16, turrets: [{ base: 'heavy_tank_turret', count: 16, ring: HEAVY_TANK_RING }], wreck: 'heavy_tank_wreck' },
  { name: 'aa turret', hull: 'aa_base', turrets: [{ base: 'aa_mount', count: 16, ring: [0, 0] }], wreck: 'aa_wreck', bg: 'grass' },
  { name: 'rocket battery', hull: 'rocket_battery_base', turrets: [{ base: 'rocket_battery_launcher', count: 16, ring: [0, 0] }], wreck: 'rocket_battery_wreck' },
  { name: 'convoy', hull: 'convoy_truck', hullDirs: 16, wreck: 'convoy_truck_wreck', bg: 'grass' },
  { name: 'gunboat', hull: 'patrol_gunboat_hull', turrets: [{ base: 'patrol_gunboat_turret', count: 9, ring: GUNBOAT_RING }], wreck: 'patrol_gunboat_wreck', bg: 'sea', shadow: SHIP_SHADOW },
  { name: 'destroyer', hull: 'destroyer_hull', turrets: DESTROYER_RINGS.map((ring) => ({ base: 'destroyer_turret', count: 16 as const, ring })), wreck: 'destroyer_wreck', bg: 'sea', shadow: SHIP_SHADOW },
  { name: 'heavy cruiser', hull: 'heavy_cruiser_hull', turrets: CRUISER_SOCKETS.map((ring) => ({ base: 'heavy_cruiser_turret', count: 16 as const, ring })), wreck: 'heavy_cruiser_wreck', bg: 'sea', shadow: SHIP_SHADOW },
  { name: 'heavy landship', hull: 'heavy_landship_hull', turrets: LANDSHIP_SOCKETS.map((ring) => ({ base: 'heavy_landship_turret', count: 16 as const, ring })), wreck: 'heavy_landship_wreck', bg: 'base', shadow: STRUCT_SHADOW },
  { name: 'fuel depot', hull: 'fuel_depot', wreck: 'fuel_depot_wreck', bg: 'grass', shadow: STRUCT_SHADOW },
  { name: 'shutter bunker', hull: 'shutter_bunker_closed', states: ['shutter_bunker_half', 'shutter_bunker_open'], wreck: 'shutter_bunker_wreck', bg: 'grass', shadow: STRUCT_SHADOW },
  { name: 'hangar', hull: 'hangar', wreck: 'hangar_wreck', bg: 'base', shadow: STRUCT_SHADOW },
];
