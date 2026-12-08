// Classic fortification Track L roster (assets/sprites/c-fort, task u1): every sprite in build order with its
// legacy mapping, plus how the contact sheet assembles each enemy (runtime side: V8_UNIT_RIGS in v8Packs.ts).

import type { RosterItem } from '../../buildS2Ground.ts';
import { rotZ, type Mesh } from '../../mesh.ts';
import type { Decal } from '../../render.ts';
import { rotateDecals } from '../s2/parts.ts';
import { SHUTTER_BUNKER_SPEC, shutterBunker, shutterBunkerWreck } from './shutterBunker.ts';
import { COASTAL_BASE_SPEC, COASTAL_GUN_SPEC, coastalBase, coastalGun, coastalWreck } from './coastalBattery.ts';
import { FLAK_BASE_SPEC, FLAK_GUN_SPEC, flakBase, flakGun, flakWreck } from './citadelFlak.ts';
import { GRID_BASE_SPEC, GRID_GUN_SPEC, gridBase, gridGun, gridWreck } from './turretGridNode.ts';
import { RADAR_SPEC, RADAR_SWEEP_FRAMES, radarAntenna, radarSpire, radarWreck } from './radarSpire.ts';
import { BOMB_DEPOT_SPEC, bombDepot, bombDepotWreck } from './bombDepot.ts';
import { BRIDGE_SPEC, bridge, bridgeWreck } from './bridge.ts';

type Model = { mesh: Mesh; decals?: Decal[] };
const turned = (f: () => Model) => (rad: number): Model => {
  const { mesh, decals } = f();
  return { mesh: rotZ(mesh, rad), decals: rotateDecals(decals ?? [], rad) };
};
const plain = (f: () => Mesh) => (): Model => ({ mesh: f() });
const U = 'L2_GroundUnits' as const, W = 'L1_GroundFX' as const;

/** q1: `overlay` is rendered on its own pass with the same spec and pasted over the body (casts no baked shadow). */
export type FortItem = RosterItem & { readonly overlay?: () => Mesh };

export const FORT_ROSTER: readonly FortItem[] = [
  { id: 'fort_bunker_closed', spec: SHUTTER_BUNKER_SPEC, model: plain(() => shutterBunker(0)), layer: U, tags: ['shutter_bunker', 'closed'], replaces: 'enemy_bunker_closed' },
  { id: 'fort_bunker_half', spec: SHUTTER_BUNKER_SPEC, model: plain(() => shutterBunker(0.5)), layer: U, tags: ['shutter_bunker', 'half'], replaces: 'enemy_bunker_half' },
  { id: 'fort_bunker_open', spec: SHUTTER_BUNKER_SPEC, model: plain(() => shutterBunker(1)), layer: U, tags: ['shutter_bunker', 'open'], replaces: 'enemy_bunker_open' },
  { id: 'fort_bunker_wreck', spec: SHUTTER_BUNKER_SPEC, model: shutterBunkerWreck, layer: W, tags: ['shutter_bunker', 'wreck'], wreckOf: 'enemy_shutter_bunker' },

  { id: 'coastal_battery_base', spec: COASTAL_BASE_SPEC, model: plain(coastalBase), layer: U, tags: ['coastal_battery', 'base'], replaces: 'enemy_coastal_battery' },
  { base: 'coastal_battery_gun', count: 16, spec: COASTAL_GUN_SPEC, model: turned(plain(coastalGun)), tags: ['coastal_battery', 'turret'], replaces: 'enemy_coastal_battery_gun' },
  { id: 'coastal_battery_wreck', spec: COASTAL_BASE_SPEC, model: coastalWreck, layer: W, tags: ['coastal_battery', 'wreck'], wreckOf: 'husk_coastal_battery' },

  { id: 'citadel_flak_base', spec: FLAK_BASE_SPEC, model: plain(flakBase), layer: U, tags: ['citadel_flak', 'base'], replaces: 'enemy_citadel_flak_turret' },
  { base: 'citadel_flak_gun', count: 16, spec: FLAK_GUN_SPEC, model: turned(plain(flakGun)), tags: ['citadel_flak', 'turret'], replaces: 'enemy_citadel_flak_turret_gun' },
  { id: 'citadel_flak_wreck', spec: FLAK_BASE_SPEC, model: flakWreck, layer: W, tags: ['citadel_flak', 'wreck'], wreckOf: 'husk_citadel_flak' },

  { id: 'grid_node_base', spec: GRID_BASE_SPEC, model: plain(gridBase), layer: U, tags: ['turret_grid_node', 'base'], replaces: 'enemy_turret_grid_node' },
  { base: 'grid_node_gun', count: 16, spec: GRID_GUN_SPEC, model: turned(plain(gridGun)), tags: ['turret_grid_node', 'turret'], replaces: 'enemy_turret_grid_node_gun' },
  { id: 'grid_node_wreck', spec: GRID_BASE_SPEC, model: gridWreck, layer: W, tags: ['turret_grid_node', 'wreck'], wreckOf: 'husk_turret_grid' },

  { id: 'radar_spire', spec: RADAR_SPEC, model: plain(radarSpire), overlay: () => radarAntenna(0), layer: U, tags: ['radar_spire'], replaces: 'enemy_radar_spire' },
  // q1: antenna sweep loop, stepped by the V8_UNIT_RIGS `pulse` entry (frame a0 = the static sprite above)
  ...Array.from({ length: RADAR_SWEEP_FRAMES }, (_, k): FortItem => (
    { id: `radar_spire_a${k}`, spec: RADAR_SPEC, model: plain(radarSpire), overlay: () => radarAntenna(k), layer: U, tags: ['radar_spire', 'sweep'] })),
  { id: 'radar_spire_wreck', spec: RADAR_SPEC, model: radarWreck, layer: W, tags: ['radar_spire', 'wreck'], wreckOf: 'husk_radar_spire' },

  { id: 'bomb_depot', spec: BOMB_DEPOT_SPEC, model: plain(bombDepot), layer: U, tags: ['bomb_depot'], replaces: 'enemy_bomb_depot' },
  { id: 'bomb_depot_wreck', spec: BOMB_DEPOT_SPEC, model: bombDepotWreck, layer: W, tags: ['bomb_depot', 'wreck'], wreckOf: 'enemy_bomb_depot' },

  { id: 'bridge', spec: BRIDGE_SPEC, model: plain(bridge), layer: U, tags: ['destructible_bridge'], replaces: 'enemy_destructible_bridge' },
  { id: 'bridge_wreck', spec: BRIDGE_SPEC, model: bridgeWreck, layer: W, tags: ['destructible_bridge', 'wreck'], wreckOf: 'husk_destructible_bridge' },
];

export interface FortPreview {
  readonly name: string;
  readonly hull: string;
  readonly turret?: string;
  readonly states?: readonly string[];
  readonly wreck: string;
  /** Contact shadow offset, as V8_UNIT_RIGS. */
  readonly shadow: readonly [number, number];
}

export const FORT_PREVIEW: readonly FortPreview[] = [
  { name: 'shutter bunker', hull: 'fort_bunker_closed', states: ['fort_bunker_half', 'fort_bunker_open'], wreck: 'fort_bunker_wreck', shadow: [7, 8] },
  { name: 'coastal battery', hull: 'coastal_battery_base', turret: 'coastal_battery_gun', wreck: 'coastal_battery_wreck', shadow: [5, 6] },
  { name: 'citadel flak', hull: 'citadel_flak_base', turret: 'citadel_flak_gun', wreck: 'citadel_flak_wreck', shadow: [4, 5] },
  { name: 'grid node', hull: 'grid_node_base', turret: 'grid_node_gun', wreck: 'grid_node_wreck', shadow: [4, 5] },
  { name: 'radar spire', hull: 'radar_spire', wreck: 'radar_spire_wreck', shadow: [4, 5] },
  { name: 'bomb depot', hull: 'bomb_depot', wreck: 'bomb_depot_wreck', shadow: [7, 8] },
  { name: 'bridge', hull: 'bridge', wreck: 'bridge_wreck', shadow: [4, 5] },
];
