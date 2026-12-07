// Fire Sharker v0.6 — Classic 10-Stage Campaign, Hand-Crafted Balanced Stages 6–10 (`C2-Stages6to10`).
//
// Pure deterministic integer-only TypeScript (ZERO `Math.*`, ZERO floats, ZERO PixiJS/DOM).
//
// Act II -> Act III Toaplan Climax contract (every stage = `[scroll_map, boss]`, 1 px/tick, boss entry 120t):
//   - Solo T0 stage enemies escalate 148..160 (S6) -> 154..166 (S7) -> 160..172 (S8) -> 166..178 (S9) -> 172..186 (S10);
//     combat HP scales 2.15x / 2.55x / 3.00x / 3.45x / 3.90x (10_000 exemptions: Red Blimps, Retrofit Zeppelin,
//     Bomb / Fuel Depots, supply convoys).
//   - Strict tile-surface alignment: every `layer: 'ground'` spawn lands on the authored 20-column landmark
//     tilemap (`classicTilemaps.ts`) — sea units on water (`0 | 1`), destructible bridges on `BRIDGE` (7),
//     everything else on solid land (`>= 2`) with a +/-1 column footprint for landships / cruisers / hangars / bridges.
//     `R(row)` (= `classicRowToScrollPx`) targets a metatile row dead-center at top-edge entry.
//   - Spline choreography only (`BUILTIN_FLIGHT_PATHS`, `xFracBps: -1`): `xStepBps` staggers members in Fx
//     around the authored off-screen entry — negative on left-edge paths, positive on right-edge paths — so
//     ZERO members ever pop in on-screen.
//   - Set pieces per stage: 2 Heavy Multi-Turret Vehicles (socket-exact linked turret pods), 1 Elite Mini-Boss
//     (~65–72% scroll, par TTK <= 12 s at the expected weapon level), 2–3 destructible hangars (>= 500 px apart),
//     1–2 destructible bridges on real `BRIDGE` crossings, 6–7 tracked air squadrons (`medal_cache`, ids 1..7,
//     including left + right mirror pincers), 2–3 Red Blimps (3 on Stage 6), 2–3 Fuel Depots.
//   - Economy arc: Retrofit Zeppelin on Stage 8 only (~52%); Bomb Depots on Stage 6 (harbor pier) & 9 (carrier deck).
//   - Stage 10 opens and closes on the cloud abyss (`r0..32`, `r266..299`): ZERO ground spawns there.
//   - Pacing: first solo spawn `<= 48 px`, max inter-spawn gap `<= 120 px`, tail before the boss `<= 140 px`.
import { SCROLL_BASE_FX } from '../../sim/constants';
import { CLASSIC_TILEMAPS, classicColCenterBps, classicRowToScrollPx } from './classicTilemaps';
import {
  BGM_BOSS_SECTOR,
  type BossId,
  type ClassicSectorId,
  type EnemyId,
  type GuaranteedDropKind,
  type LinkedTurretMountDef,
  type ScrollSpawnEventDef,
  type SectorDef,
} from '../types';

/* ------------------------------------------------------------------ */
/* Authoring helpers                                                   */
/* ------------------------------------------------------------------ */

/** Exact `atScrollPx` that lands a top-edge spawn on metatile row `row`. */
const R = classicRowToScrollPx;
/** Exact horizontal center (bps) of tilemap column `col`. */
const C = classicColCenterBps;

/** Painted bow/stern barbette sockets of the heavy landship hull. */
const LANDSHIP_MOUNTS: readonly LinkedTurretMountDef[] = [
  { offsetXFx: 0, offsetYFx: -1_536 },
  { offsetXFx: 0, offsetYFx: 1_280 },
];
/** Painted bow/stern barbette sockets of the heavy cruiser hull. */
const CRUISER_MOUNTS: readonly LinkedTurretMountDef[] = [
  { offsetXFx: 0, offsetYFx: -3_712 },
  { offsetXFx: 0, offsetYFx: 2_816 },
];

/** Supply / reward carriers and depot caches never scale with stage HP. */
const ECONOMY_HP = 10_000;
/** Air hover units enter 16 px above the top edge and fly onto the playfield. */
const AIR_ENTRY_OFFSET_FX = 4_096;

interface WaveExtras {
  readonly count?: number;
  readonly spacingTicks?: number;
  readonly xStepBps?: number;
  /** Mini-boss HP override (elite set pieces carry their own par-TTK budget). */
  readonly hpScaleBps?: number;
  readonly formationId?: number;
  readonly coopOnly?: true;
  readonly minThreatRank?: number;
  readonly guaranteedDrop?: GuaranteedDropKind;
  readonly isMiniBoss?: true;
  readonly linkedTurrets?: readonly LinkedTurretMountDef[];
}

type WritableScrollEvent = { -readonly [K in keyof ScrollSpawnEventDef]: ScrollSpawnEventDef[K] };

/** Merges optional wave flags; a tracked squadron always awards a `medal_cache` on a full wipe. */
function finalize(base: ScrollSpawnEventDef, x: WaveExtras | undefined): ScrollSpawnEventDef {
  const ev: WritableScrollEvent = { ...base, ...(x ?? {}) };
  if (x?.formationId !== undefined) ev.formationBonusDrop = 'medal_cache';
  return ev;
}

interface StageKit {
  /** Off-screen spline flock (`xFracBps: -1`); `xStepBps` staggers members in Fx around the authored entry. */
  readonly air: (
    atScrollPx: number,
    enemyId: EnemyId,
    count: number,
    spacingTicks: number,
    splineId: string,
    xStepBps: number,
    x?: WaveExtras,
  ) => ScrollSpawnEventDef;
  /** Land unit scrolling with the terrain. */
  readonly ground: (atScrollPx: number, enemyId: EnemyId, xFracBps: number, x?: WaveExtras) => ScrollSpawnEventDef;
  /** Naval unit drifting on a water tile. */
  readonly sea: (atScrollPx: number, enemyId: EnemyId, xFracBps: number, x?: WaveExtras) => ScrollSpawnEventDef;
  /** Hovering air unit (blimps, zeppelins, gunships, mini-boss escorts). */
  readonly hover: (atScrollPx: number, enemyId: EnemyId, xFracBps: number, x?: WaveExtras) => ScrollSpawnEventDef;
  /** Elite that brakes and holds mid-screen (`rail` kill window; ground hulls and holding bombers alike). */
  readonly hold: (atScrollPx: number, enemyId: EnemyId, xFracBps: number, x?: WaveExtras) => ScrollSpawnEventDef;
  readonly fuelDepot: (atScrollPx: number, xFracBps: number) => ScrollSpawnEventDef;
  readonly bombDepot: (atScrollPx: number, xFracBps: number) => ScrollSpawnEventDef;
  readonly redBlimp: (atScrollPx: number, xFracBps: number) => ScrollSpawnEventDef;
  readonly zeppelin: (atScrollPx: number, xFracBps: number) => ScrollSpawnEventDef;
  readonly hangar: (atScrollPx: number, xFracBps: number) => ScrollSpawnEventDef;
  readonly bridge: (atScrollPx: number, xFracBps: number) => ScrollSpawnEventDef;
  readonly landship: (atScrollPx: number, xFracBps: number) => ScrollSpawnEventDef;
  readonly cruiser: (atScrollPx: number, xFracBps: number, x?: WaveExtras) => ScrollSpawnEventDef;
  readonly seaConvoy: (atScrollPx: number, xFracBps: number) => ScrollSpawnEventDef;
  readonly truckConvoy: (atScrollPx: number, xFracBps: number) => ScrollSpawnEventDef;
}

function stageKit(hpScaleBps: number): StageKit {
  const base = (atScrollPx: number, enemyId: EnemyId, xFracBps: number, path: ScrollSpawnEventDef['path']): ScrollSpawnEventDef => ({
    atScrollPx,
    enemyId,
    count: 1,
    spacingTicks: 0,
    xFracBps,
    xStepBps: 0,
    entryOffsetFx: 0,
    hpScaleBps,
    path,
  });
  const economy = (atScrollPx: number, enemyId: EnemyId, xFracBps: number): ScrollSpawnEventDef => ({
    ...base(atScrollPx, enemyId, xFracBps, 'scroll_ground'),
    hpScaleBps: ECONOMY_HP,
  });
  const airBase = (atScrollPx: number, enemyId: EnemyId, count: number, spacingTicks: number, splineId: string, xStepBps: number): ScrollSpawnEventDef => ({
    ...base(atScrollPx, enemyId, -1, 'spline'),
    count,
    spacingTicks,
    xStepBps,
    splineId,
  });
  return {
    air: (s, id, count, spacing, splineId, step, x) => finalize(airBase(s, id, count, spacing, splineId, step), x),
    ground: (s, id, xFrac, x) => finalize(base(s, id, xFrac, 'scroll_ground'), x),
    sea: (s, id, xFrac, x) => finalize(base(s, id, xFrac, 'sea_drift'), x),
    hover: (s, id, xFrac, x) => finalize({ ...base(s, id, xFrac, 'hover_then_leave'), entryOffsetFx: AIR_ENTRY_OFFSET_FX }, x),
    hold: (s, id, xFrac, x) => finalize(base(s, id, xFrac, 'rail'), x),
    fuelDepot: (s, xFrac) => economy(s, 'enemy_fuel_depot', xFrac),
    bombDepot: (s, xFrac) => economy(s, 'enemy_bomb_depot', xFrac),
    redBlimp: (s, xFrac) =>
      finalize(
        { ...base(s, 'enemy_red_blimp', xFrac, 'hover_then_leave'), entryOffsetFx: AIR_ENTRY_OFFSET_FX, hpScaleBps: ECONOMY_HP },
        { guaranteedDrop: 'power' },
      ),
    zeppelin: (s, xFrac) =>
      finalize(
        { ...base(s, 'enemy_retrofit_zeppelin', xFrac, 'hover_then_leave'), entryOffsetFx: AIR_ENTRY_OFFSET_FX, hpScaleBps: ECONOMY_HP },
        { guaranteedDrop: 'retrofit_crate' },
      ),
    hangar: (s, xFrac) => base(s, 'enemy_destructible_hangar', xFrac, 'scroll_ground'),
    bridge: (s, xFrac) => base(s, 'enemy_destructible_bridge', xFrac, 'scroll_ground'),
    landship: (s, xFrac) => finalize(base(s, 'enemy_heavy_landship', xFrac, 'scroll_ground'), { linkedTurrets: LANDSHIP_MOUNTS }),
    cruiser: (s, xFrac, x) => finalize(base(s, 'enemy_heavy_cruiser', xFrac, 'sea_drift'), { linkedTurrets: CRUISER_MOUNTS, ...x }),
    seaConvoy: (s, xFrac) => ({ ...economy(s, 'enemy_sea_convoy', xFrac), path: 'sea_drift' }),
    truckConvoy: (s, xFrac) => economy(s, 'enemy_supply_convoy_truck', xFrac),
  };
}

/* ------------------------------------------------------------------ */
/* Shared choreography vocabulary                                      */
/* ------------------------------------------------------------------ */

/** `spacingTicks` for a tight squadron train (members trail by this many scroll px). */
const TIGHT = 16;
const LOOSE = 30;

/*
 * Anchor grid (every stage): a ground / set-piece anchor at `16 + 128p` and an air anchor at `80 + 128p`.
 * Consecutive solo spawns are therefore never more than 64 px apart (law: <= 120 px), the first solo
 * spawn sits at 16 px (law: <= 48 px) and the last air anchor trails the boss by 48 px / 104 px (law: <= 140 px).
 */

/* ------------------------------------------------------------------ */
/* Stage 6 — IRON HARBOR (`classic_s6`, 288r / 4_608px, ocean_fleet)   */
/* ------------------------------------------------------------------ */

const S6_HP = 21_500; // 2.15x

function buildStage6Events(): ScrollSpawnEventDef[] {
  const k = stageKit(S6_HP);
  return [
    // Harbor mouth (r22..42): twin armored breakwaters (TARMAC c1..4 / c15..18) frame the deep channel c6..13.
    k.ground(R(23), 'enemy_light_tank', C(2)),
    // Squadron 1: mirror opening sweeps, left -> right and right -> left (Squadron-Wipe -> medal cache).
    k.air(80, 'enemy_carrier_ace', 3, TIGHT, 'sweep_right_wave', -2_560, { formationId: 1 }),
    k.air(80, 'enemy_carrier_ace', 3, TIGHT, 'sweep_left_wave', 2_560, { formationId: 1 }),
    k.ground(R(31), 'enemy_shutter_bunker', C(16)),
    k.air(208, 'enemy_carrier_ace', 3, 14, 'sweep_right_wave', -2_560),
    k.ground(R(39), 'enemy_aa_turret', C(2)),
    k.air(336, 'enemy_torpedo_bomber', 3, 18, 'pincer_right_to_left', 3_072),
    // Outer concrete quay (r43..61, c0..2 / c17..19) around the open turning basin.
    k.fuelDepot(R(47), C(1)),
    k.air(464, 'enemy_scout_fighter', 4, 12, 's_curve_left', 2_048),
    k.ground(R(55), 'enemy_heavy_tank', C(18)),
    // Red Blimp #1 -> guaranteed Power pickup (finishing the Lv 6 climb).
    k.redBlimp(592, 3_000),
    k.air(592, 'enemy_flank_interceptor', 2, 35, 'rear_climb_right', -2_048, { coopOnly: true }),
    // West Cargo Pier (r62..94, c0..9) overlooks the deep channel c10..19.
    k.hangar(R(63), C(4)),
    // Squadron 2: mirror dive hooks breaking off both bottom corners.
    k.air(720, 'enemy_flank_interceptor', 2, 18, 'dive_hook_left', -2_048, { formationId: 2 }),
    k.air(720, 'enemy_flank_interceptor', 2, 18, 'dive_hook_right', 2_048, { formationId: 2 }),
    k.ground(R(71), 'enemy_heavy_tank', C(3)),
    // Harbor Heavy #1: armored cruiser in the channel beside the pier (twin barbette pods on the painted sockets).
    k.cruiser(R(74), C(13)),
    k.air(848, 'enemy_scout_fighter', 4, 10, 'sweep_left_low', -2_560),
    // Harbor Bomb Depot on the West Cargo Pier tarmac (TARMAC c2..6).
    k.bombDepot(R(79), C(6)),
    k.air(976, 'enemy_carrier_ace', 3, 20, 'uturn_left_high', -2_048),
    k.ground(R(87), 'enemy_light_tank', C(5), { count: 2, spacingTicks: LOOSE }),
    k.air(1104, 'enemy_torpedo_bomber', 2, 20, 'carrier_launch_left', 0),
    k.ground(R(95), 'enemy_aa_turret', C(17)),
    k.air(1232, 'enemy_heavy_gunship', 1, 0, 'bomber_pause_broadside', 0),
    k.seaConvoy(R(100), C(9)),
    k.sea(R(103), 'enemy_destroyer', C(9)),
    k.air(1360, 'enemy_flank_interceptor', 2, 35, 'flank_entry_left', -3_072, { coopOnly: true }),
    k.air(1360, 'enemy_scout_fighter', 3, 12, 's_curve_right', -2_048),
    // East Naval Pier (r108..140, c10..19); the west channel c0..9 stays open water.
    k.hangar(R(111), C(15)),
    k.air(1488, 'enemy_carrier_ace', 3, 14, 'pincer_left_to_right', -2_560),
    k.ground(R(119), 'enemy_heavy_tank', C(14)),
    k.sea(R(127), 'enemy_gunboat', C(5), { count: 2, spacingTicks: LOOSE, xStepBps: 1_500 }),
    k.air(1616, 'enemy_scout_fighter', 4, 12, 's_curve_right', -2_048),
    // Harbor Heavy #2: landship on the naval pier apron.
    k.landship(R(135), C(13)),
    k.air(1744, 'enemy_carrier_ace', 3, 18, 'pincer_dive_left', -2_560, { minThreatRank: 1 }),
    k.air(1744, 'enemy_torpedo_bomber', 2, 20, 'carrier_launch_left', 0),
    k.ground(R(143), 'enemy_aa_turret', C(1)),
    // Twin Drydocks (r146..215): STEEL / TARMAC c0..6 & c13..19 flank the canal c7..12.
    k.air(1872, 'enemy_carrier_ace', 3, 14, 'figure8_patrol_right', -2_048, { formationId: 3 }),
    k.ground(R(151), 'enemy_shutter_bunker', C(4)),
    k.air(2000, 'enemy_torpedo_bomber', 2, 20, 'carrier_launch_right', 0),
    k.ground(R(159), 'enemy_heavy_tank', C(16)),
    k.air(2128, 'enemy_carrier_ace', 3, 12, 'uturn_center_right', 2_048),
    k.fuelDepot(R(167), C(15)),
    // Drydock Gantry Bridge #1 (r168..171, BRIDGE c7..12).
    k.bridge(R(170), C(9)),
    // Red Blimp #2 -> guaranteed Power pickup.
    k.redBlimp(2256, 7_000),
    k.ground(R(175), 'enemy_light_tank', C(3), { count: 2, spacingTicks: LOOSE }),
    // Squadron 4: mirror dive hooks over the drydock.
    k.air(2384, 'enemy_flank_interceptor', 2, 18, 'dive_hook_left', -2_048, { formationId: 4 }),
    k.air(2384, 'enemy_flank_interceptor', 2, 18, 'dive_hook_right', 2_048, { formationId: 4 }),
    k.ground(R(183), 'enemy_heavy_tank', C(16)),
    k.air(2512, 'enemy_scout_fighter', 3, 10, 'sweep_right_wave', -2_560),
    k.ground(R(191), 'enemy_shutter_bunker', C(4)),
    k.air(2640, 'enemy_torpedo_bomber', 3, 18, 'pincer_left_to_right', -2_560),
    k.ground(R(199), 'enemy_aa_turret', C(15)),
    // Drydock Gantry Bridge #2 (r206..209).
    k.bridge(R(208), C(10)),
    // Squadron 5: mirror barrel loops, clockwise + counter-clockwise.
    k.air(2768, 'enemy_carrier_ace', 3, 18, 'ace_loop_cw', 2_560, { formationId: 5 }),
    k.air(2768, 'enemy_carrier_ace', 3, 18, 'ace_loop_ccw', -2_560, { formationId: 5 }),
    k.ground(R(207), 'enemy_heavy_tank', C(3)),
    k.air(2896, 'enemy_scout_fighter', 4, 12, 's_curve_left', 2_048),
    k.air(2960, 'enemy_carrier_ace', 3, 18, 'ace_loop_cw', 2_560),
    k.ground(R(215), 'enemy_light_tank', C(16)),
    // S6 Elite Mini-Boss: Harbor Command Destroyer holding the open basin (r216..221) mid-screen (~68%).
    // Only ground units trail it until the island quay: a clean duel window for the elite.
    k.sea(R(218), 'enemy_destroyer', C(10), { hpScaleBps: 42_000, isMiniBoss: true, guaranteedDrop: 'medal_cache' }),
    k.ground(R(223), 'enemy_aa_turret', C(6)),
    k.ground(3_264, 'enemy_light_tank', C(14)),
    // Central Island Quay (r222..255): FORTRESS_WALL gatehouse, TARMAC c5..14, RUNWAY c8..11.
    k.hangar(R(231), C(7)),
    k.air(3408, 'enemy_torpedo_bomber', 2, 20, 'carrier_launch_left', 0),
    // Red Blimp #3 -> guaranteed Power pickup before the Rail Fortress.
    k.redBlimp(3472, 4_500),
    k.ground(R(239), 'enemy_heavy_tank', C(13)),
    k.air(3536, 'enemy_heavy_gunship', 1, 0, 'bomber_pause_broadside', 0),
    // Squadron 6: mirror cross-screen pincers over the inner harbor.
    k.air(3536, 'enemy_carrier_ace', 3, 18, 'pincer_left_to_right', -2_560, { formationId: 6 }),
    k.air(3536, 'enemy_carrier_ace', 3, 18, 'pincer_right_to_left', 2_560, { formationId: 6 }),
    k.fuelDepot(R(247), C(6)),
    k.air(3664, 'enemy_scout_fighter', 4, 10, 'sweep_left_low', -2_560),
    k.ground(R(255), 'enemy_shutter_bunker', C(13)),
    k.air(3792, 'enemy_carrier_ace', 3, 16, 'pincer_dive_right', 2_560),
    k.sea(R(263), 'enemy_gunboat', C(9)),
    k.air(3920, 'enemy_torpedo_bomber', 3, 18, 'pincer_right_to_left', 3_072),
    // Inner Harbor Boss Basin (r264..287): FORTRESS_WALL piers c0..5 / c14..19 around the basin c6..13.
    k.sea(R(271), 'enemy_destroyer', C(10)),
    k.air(4048, 'enemy_scout_fighter', 4, 12, 's_curve_right', -2_048),
    k.ground(R(279), 'enemy_heavy_tank', C(17)),
    k.air(4176, 'enemy_flank_interceptor', 2, 35, 'rear_climb_left', 2_048, { coopOnly: true }),
    k.air(4176, 'enemy_carrier_ace', 3, 14, 'dive_hook_right', 2_048),
    k.ground(R(287), 'enemy_light_tank', C(3), { count: 2, spacingTicks: LOOSE }),
    k.air(4304, 'enemy_carrier_ace', 3, 20, 'uturn_right_high', 2_048),
    k.sea(4_368, 'enemy_gunboat', C(11)),
    // Squadron 7: left-edge sweep flock rolling into the boss basin.
    k.air(4432, 'enemy_scout_fighter', 4, 10, 'sweep_right_wave', -2_560, { formationId: 7 }),
    k.ground(4_496, 'enemy_aa_turret', C(16)),
    k.air(4560, 'enemy_carrier_ace', 3, 20, 'uturn_left_high', -2_048),
  ];
}

/* ------------------------------------------------------------------ */
/* Stage 7 — FROZEN AIRBASE (`classic_s7`, 288r / 4_608px, arctic)     */
/* ------------------------------------------------------------------ */

const S7_HP = 25_500; // 2.55x

function buildStage7Events(): ScrollSpawnEventDef[] {
  const k = stageKit(S7_HP);
  return [
    // Glacial fjord (r0..84): fractured ICE_SHEET shelves c2..5 / c14..17 flank the icy channel c6..13.
    k.fuelDepot(R(23), C(3)),
    // Squadron 1: mirror opening sweeps over the fjord.
    k.air(80, 'enemy_cryo_interceptor', 3, TIGHT, 'sweep_right_wave', -2_560, { formationId: 1 }),
    k.air(80, 'enemy_carrier_ace', 3, TIGHT, 'sweep_left_wave', 2_560, { formationId: 1 }),
    k.ground(R(31), 'enemy_radar_spire', C(4)),
    k.air(208, 'enemy_cryo_interceptor', 3, 12, 's_curve_left', 2_048),
    // Fjord Truss Bridge #1 (r38..41, BRIDGE c6..13).
    k.bridge(R(39), C(9)),
    k.air(336, 'enemy_torpedo_bomber', 3, 18, 'pincer_right_to_left', 3_072),
    k.ground(R(47), 'enemy_turret_grid_node', C(3)),
    k.air(464, 'enemy_scout_fighter', 4, 12, 's_curve_right', -2_048),
    k.ground(R(55), 'enemy_heavy_tank', C(16)),
    // Red Blimp #1 -> guaranteed Power pickup.
    k.redBlimp(592, 3_500),
    k.air(592, 'enemy_flank_interceptor', 2, 35, 'rear_climb_right', -2_048, { coopOnly: true }),
    k.fuelDepot(R(63), C(4)),
    // Squadron 2: mirror dive hooks off both bottom corners.
    k.air(720, 'enemy_flank_interceptor', 2, 18, 'dive_hook_left', -2_048, { formationId: 2 }),
    k.air(720, 'enemy_flank_interceptor', 2, 18, 'dive_hook_right', 2_048, { formationId: 2 }),
    // Armored column rolling across Fjord Truss Bridge #2 (r70..73).
    k.ground(R(71), 'enemy_light_tank', C(9), { count: 2, spacingTicks: LOOSE }),
    k.air(848, 'enemy_cryo_mine_drone', 2, 40, 'sweep_left_wave', 2_560),
    k.ground(R(79), 'enemy_aa_turret', C(10)),
    k.air(976, 'enemy_cryo_interceptor', 3, 14, 'uturn_left_high', -2_048),
    k.ground(R(87), 'enemy_shutter_bunker', C(5)),
    k.air(1104, 'enemy_torpedo_bomber', 2, 20, 'carrier_launch_left', 0),
    // Frozen Airbase South Strip (r86..129): TARMAC aprons c3..7 / c12..16 flank RUNWAY c8..11.
    k.hangar(R(95), C(4)),
    k.air(1232, 'enemy_scout_fighter', 5, 10, 'sweep_right_low', 2_048),
    k.ground(R(103), 'enemy_heavy_tank', C(14)),
    k.air(1360, 'enemy_flank_interceptor', 2, 35, 'flank_entry_left', -3_072, { coopOnly: true }),
    k.air(1360, 'enemy_scout_fighter', 3, 12, 's_curve_left', 2_048),
    k.ground(R(111), 'enemy_light_tank', C(4), { count: 2, spacingTicks: LOOSE }),
    k.air(1488, 'enemy_carrier_ace', 3, 14, 'pincer_left_to_right', -2_560),
    k.ground(R(119), 'enemy_turret_grid_node', C(16)),
    k.air(1616, 'enemy_cryo_interceptor', 3, 16, 'uturn_right_high', 2_048),
    // Airbase Heavy: landship parked on the south apron (twin barbette pods on the painted sockets).
    k.landship(R(127), C(5)),
    // Arctic Super Bomber holding a broadside over the glacial crevasse.
    k.air(1744, 'enemy_super_bomber', 1, 0, 'bomber_pause_broadside', 0),
    k.air(1744, 'enemy_cryo_interceptor', 3, 18, 'pincer_dive_right', 2_560, { minThreatRank: 1 }),
    // Glacial Crevasse Bridge (r131..138, BRIDGE c8..11).
    k.bridge(R(135), C(9)),
    // Squadron 3: mirror barrel loops over the airbase threshold.
    k.air(1872, 'enemy_carrier_ace', 3, 18, 'ace_loop_cw', 2_560, { formationId: 3 }),
    k.air(1872, 'enemy_carrier_ace', 3, 18, 'ace_loop_ccw', -2_560, { formationId: 3 }),
    k.ground(R(143), 'enemy_aa_turret', C(4)),
    k.air(2000, 'enemy_torpedo_bomber', 2, 20, 'carrier_launch_right', 0),
    k.ground(R(151), 'enemy_radar_spire', C(16)),
    // Frozen Airbase North Strip (r140..184).
    k.air(2128, 'enemy_cryo_interceptor', 4, 12, 's_curve_right', -2_048),
    k.ground(R(159), 'enemy_shutter_bunker', C(5)),
    // Red Blimp #2 -> guaranteed Power pickup.
    k.redBlimp(2256, 6_500),
    k.air(2256, 'enemy_torpedo_bomber', 2, 20, 'carrier_launch_left', 0),
    k.ground(R(167), 'enemy_heavy_tank', C(3)),
    // Squadron 4: mirror dive hooks over the north apron.
    k.air(2384, 'enemy_cryo_interceptor', 2, 18, 'dive_hook_left', -2_048, { formationId: 4 }),
    k.air(2384, 'enemy_cryo_interceptor', 2, 18, 'dive_hook_right', 2_048, { formationId: 4 }),
    k.hangar(R(175), C(3)),
    k.air(2512, 'enemy_scout_fighter', 4, 12, 'sweep_right_wave', -2_560),
    k.ground(R(183), 'enemy_light_tank', C(5), { count: 2, spacingTicks: LOOSE }),
    k.air(2640, 'enemy_cryo_mine_drone', 2, 40, 'sweep_right_low', 2_048),
    k.sea(R(186), 'enemy_gunboat', C(10)),
    k.ground(R(191), 'enemy_turret_grid_node', C(3)),
    // Squadron 5: mirror cross-screen pincers down the glacier canyon.
    k.air(2768, 'enemy_carrier_ace', 3, 18, 'pincer_left_to_right', -2_560, { formationId: 5 }),
    k.air(2768, 'enemy_carrier_ace', 3, 18, 'pincer_right_to_left', 2_560, { formationId: 5 }),
    k.fuelDepot(R(199), C(3)),
    k.air(2896, 'enemy_carrier_ace', 4, 14, 'uturn_center_left', -2_048),
    k.ground(R(207), 'enemy_heavy_tank', C(4)),
    // S7 Elite Mini-Boss: Glacier Command Gunship hovering over the glacier canyon bridge (r210..213, ~66%).
    k.hover(3024, 'enemy_glacier_gunship', C(13), { hpScaleBps: 40_000, isMiniBoss: true, guaranteedDrop: 'medal_cache' }),
    // Only snowbound ground batteries trail the elite: a clean duel window over the canyon.
    k.ground(R(215), 'enemy_aa_turret', C(15)),
    k.ground(3_152, 'enemy_radar_spire', C(15)),
    k.ground(R(223), 'enemy_shutter_bunker', C(16)),
    k.air(3264, 'enemy_cryo_interceptor', 4, 14, 'figure8_patrol_left', 2_048, { formationId: 6 }),
    k.air(3280, 'enemy_torpedo_bomber', 2, 20, 'carrier_launch_right', 0),
    k.ground(R(231), 'enemy_heavy_tank', C(3)),
    k.air(3408, 'enemy_scout_fighter', 4, 12, 's_curve_left', 2_048),
    // Arctic causeway (r236..253): ICE_SHEET c2..17 with the citadel ROAD_V c8..11.
    k.hangar(R(239), C(5)),
    k.air(3536, 'enemy_flank_interceptor', 2, 35, 'flank_entry_right', 3_072, { minThreatRank: 1 }),
    k.air(3536, 'enemy_cryo_interceptor', 3, 14, 'pincer_dive_left', -2_560),
    k.ground(R(247), 'enemy_radar_spire', C(13)),
    // Arctic Citadel (r254..287): FORTRESS_WALL ramparts, STEEL_DECK c8..11, TARMAC boss pad c4..15.
    k.air(3664, 'enemy_carrier_ace', 3, 12, 's_curve_right', -2_048),
    k.ground(R(255), 'enemy_heavy_tank', C(5)),
    k.air(3792, 'enemy_cryo_mine_drone', 2, 40, 'sweep_left_low', -2_560),
    k.ground(R(263), 'enemy_turret_grid_node', C(9)),
    k.air(3920, 'enemy_torpedo_bomber', 2, 20, 'carrier_launch_left', 0),
    k.ground(R(271), 'enemy_light_tank', C(10), { count: 2, spacingTicks: LOOSE }),
    k.air(4048, 'enemy_cryo_interceptor', 4, 14, 'uturn_right_high', 2_048),
    k.ground(R(279), 'enemy_aa_turret', C(14)),
    k.air(4176, 'enemy_flank_interceptor', 2, 35, 'rear_climb_left', 2_048, { coopOnly: true }),
    k.air(4176, 'enemy_scout_fighter', 3, 12, 's_curve_right', -2_048),
    k.ground(R(287), 'enemy_shutter_bunker', C(5)),
    k.air(4304, 'enemy_carrier_ace', 4, 18, 'ace_loop_cw', 2_560),
    k.ground(4_368, 'enemy_heavy_tank', C(13)),
    // Squadron 7: mirror cross-screen pincers into the citadel.
    k.air(4432, 'enemy_cryo_interceptor', 3, 18, 'pincer_left_to_right', -2_560, { formationId: 7 }),
    k.air(4432, 'enemy_cryo_interceptor', 3, 18, 'pincer_right_to_left', 2_560, { formationId: 7 }),
    k.ground(4_496, 'enemy_light_tank', C(6)),
    k.air(4560, 'enemy_cryo_interceptor', 3, 14, 'uturn_left_high', -2_048),
  ];
}

/* ------------------------------------------------------------------ */
/* Stage 8 — FOUNDRY CITADEL (`classic_s8`, 288r / 4_608px, iron_rail) */
/* ------------------------------------------------------------------ */

const S8_HP = 30_000; // 3.00x

function buildStage8Events(): ScrollSpawnEventDef[] {
  const k = stageKit(S8_HP);
  return [
    // Ironworks Entry Platform (r0..48, FOUNDRY / STEEL c4..15) between molten slag trenches c0..3 / c16..19.
    k.ground(R(23), 'enemy_light_tank', C(5)),
    // Squadron 1: mirror opening sweeps through the furnace haze.
    k.air(80, 'enemy_foundry_interceptor', 3, TIGHT, 'sweep_right_wave', -2_560, { formationId: 1 }),
    k.air(80, 'enemy_foundry_interceptor', 3, TIGHT, 'sweep_left_wave', 2_560, { formationId: 1 }),
    // Foundry Heavy #1: landship rolling off the entry platform.
    k.landship(R(31), C(6)),
    k.air(208, 'enemy_foundry_interceptor', 5, 12, 's_curve_left', 2_048),
    k.hangar(R(39), C(13)),
    k.air(336, 'enemy_torpedo_bomber', 3, 18, 'pincer_right_to_left', 3_072),
    k.fuelDepot(R(47), C(12)),
    k.air(464, 'enemy_slag_minelayer', 2, 40, 'sweep_left_wave', 2_560),
    // Cross-Slag Gantry Bridge #1 (r49..56, twin BRIDGE c4..6 / c13..15).
    k.bridge(R(55), C(5)),
    // Squadron 2: mirror dive hooks into the siege yards.
    k.air(592, 'enemy_foundry_interceptor', 2, 18, 'dive_hook_left', -2_048, { formationId: 2 }),
    k.air(592, 'enemy_foundry_interceptor', 2, 18, 'dive_hook_right', 2_048, { formationId: 2 }),
    k.ground(R(63), 'enemy_heavy_crawler', C(5)),
    k.air(720, 'enemy_heavy_gunship', 1, 0, 'bomber_pause_broadside', 0),
    k.air(720, 'enemy_flank_interceptor', 2, 35, 'rear_climb_left', 2_048, { coopOnly: true }),
    k.ground(R(71), 'enemy_aa_turret', C(13)),
    k.air(848, 'enemy_scout_fighter', 5, 12, 's_curve_right', -2_048),
    // Twin Siege Yards (r72..159): FOUNDRY c1..4 / STEEL c5..6 west, STEEL c13..14 / FOUNDRY c15..18 east, slag river c7..12.
    k.ground(R(79), 'enemy_shutter_bunker', C(3)),
    k.air(976, 'enemy_foundry_interceptor', 4, 14, 'pincer_left_to_right', -2_560),
    k.hangar(R(87), C(3)),
    k.air(1104, 'enemy_torpedo_bomber', 2, 20, 'carrier_launch_left', 0),
    // Slag Gantry Bridge #2 (r92..95, BRIDGE c7..12).
    k.bridge(R(93), C(9)),
    k.air(1232, 'enemy_slag_minelayer', 2, 40, 'sweep_right_low', 2_048),
    k.ground(R(103), 'enemy_heavy_tank', C(16)),
    k.air(1360, 'enemy_flank_interceptor', 2, 35, 'flank_entry_left', -3_072, { coopOnly: true }),
    k.air(1360, 'enemy_scout_fighter', 3, 12, 's_curve_left', 2_048),
    k.ground(R(111), 'enemy_light_tank', C(16), { count: 2, spacingTicks: LOOSE }),
    // Squadron 3: figure-8 patrol weaving between the siege yards.
    k.air(1488, 'enemy_foundry_interceptor', 4, 14, 'figure8_patrol_right', -2_048, { formationId: 3 }),
    k.truckConvoy(R(119), C(3)),
    k.air(1616, 'enemy_foundry_interceptor', 5, 16, 'uturn_left_high', -2_048),
    k.ground(R(127), 'enemy_heavy_crawler', C(3)),
    k.air(1744, 'enemy_slag_minelayer', 2, 40, 'sweep_right_low', 2_048),
    k.air(1744, 'enemy_foundry_interceptor', 3, 18, 'pincer_dive_left', -2_560, { minThreatRank: 1 }),
    k.ground(R(135), 'enemy_heavy_tank', C(3), { count: 2, spacingTicks: LOOSE }),
    // Squadron 4: mirror dive hooks over the east yard.
    k.air(1872, 'enemy_foundry_interceptor', 2, 18, 'dive_hook_left', -2_048, { formationId: 4 }),
    k.air(1872, 'enemy_foundry_interceptor', 2, 18, 'dive_hook_right', 2_048, { formationId: 4 }),
    k.ground(R(143), 'enemy_light_tank', C(15), { count: 2, spacingTicks: LOOSE }),
    k.air(2000, 'enemy_torpedo_bomber', 2, 20, 'carrier_launch_right', 0),
    k.ground(R(151), 'enemy_aa_turret', C(4)),
    // Squadron 5: mirror barrel loops over the gantry bridges.
    k.air(2128, 'enemy_foundry_interceptor', 4, 18, 'ace_loop_cw', 2_560, { formationId: 5 }),
    k.air(2128, 'enemy_foundry_interceptor', 4, 18, 'ace_loop_ccw', -2_560, { formationId: 5 }),
    k.ground(R(159), 'enemy_shutter_bunker', C(16)),
    // Crucible Foundry Deck (r160..215, c3..16).
    k.fuelDepot(R(167), C(4)),
    k.air(2256, 'enemy_slag_minelayer', 2, 40, 'sweep_left_low', -2_560),
    k.air(2256, 'enemy_torpedo_bomber', 2, 20, 'carrier_launch_left', 0),
    k.ground(R(175), 'enemy_aa_turret', C(14)),
    k.air(2384, 'enemy_scout_fighter', 5, 12, 's_curve_right', -2_048),
    // Foundry Heavy #2: landship on the crucible deck apron.
    k.landship(R(183), C(14)),
    k.air(2512, 'enemy_foundry_interceptor', 5, 14, 'pincer_left_to_right', -2_560),
    k.ground(R(191), 'enemy_heavy_tank', C(15), { count: 2, spacingTicks: LOOSE }),
    // Squadron 6: mirror dive hooks over the blast dividers.
    k.air(2640, 'enemy_foundry_interceptor', 2, 18, 'dive_hook_left', -2_048, { formationId: 6 }),
    k.air(2640, 'enemy_foundry_interceptor', 2, 18, 'dive_hook_right', 2_048, { formationId: 6 }),
    k.ground(R(199), 'enemy_turret_grid_node', C(5)),
    // Retrofit Zeppelin -> guaranteed Retrofit Crate (~52% scroll), the only one in Stages 6-10.
    k.zeppelin(2_400, 5_000),
    k.air(2768, 'enemy_scout_fighter', 4, 12, 'sweep_right_wave', -2_560),
    k.ground(R(207), 'enemy_light_tank', C(14), { count: 2, spacingTicks: LOOSE }),
    k.air(2896, 'enemy_torpedo_bomber', 2, 20, 'carrier_launch_right', 0),
    k.ground(R(215), 'enemy_aa_turret', C(5)),
    k.air(3024, 'enemy_flank_interceptor', 2, 35, 'flank_entry_right', 3_072, { minThreatRank: 1 }),
    k.air(3024, 'enemy_foundry_interceptor', 3, 14, 'pincer_dive_right', 2_560),
    // S8 Elite Mini-Boss: Siege Crawler braking and holding on the crucible deck (r212, ~67%).
    k.hold(R(212), 'enemy_heavy_crawler', C(5), { hpScaleBps: 89_000, isMiniBoss: true, guaranteedDrop: 'medal_cache' }),
    k.ground(3_152, 'enemy_light_tank', C(11)),
    // Red Blimp #1 -> guaranteed Power pickup.
    k.redBlimp(3280, 3_200),
    k.air(3280, 'enemy_torpedo_bomber', 2, 20, 'carrier_launch_left', 0),
    // Armored gauntlet rolling across the Fortress Slag Moat Bridge (r217..224, BRIDGE c7..12).
    k.ground(R(223), 'enemy_light_tank', C(10)),
    k.air(3344, 'enemy_heavy_gunship', 1, 0, 'bomber_pause_broadside', 0),
    k.air(3408, 'enemy_foundry_interceptor', 4, 12, 's_curve_left', 2_048),
    // Citadel Siege Bastion (r236..287): riveted TARMAC / STEEL / FORTRESS_WALL yard c3..16.
    k.hangar(R(231), C(5)),
    // Squadron 7: mirror cross-screen pincers into the bastion.
    k.air(3536, 'enemy_foundry_interceptor', 3, 18, 'pincer_left_to_right', -2_560, { formationId: 7 }),
    k.air(3536, 'enemy_foundry_interceptor', 3, 18, 'pincer_right_to_left', 2_560, { formationId: 7 }),
    k.ground(R(239), 'enemy_heavy_crawler', C(14)),
    k.air(3664, 'enemy_slag_minelayer', 2, 40, 'sweep_left_wave', 2_560),
    k.ground(R(247), 'enemy_heavy_tank', C(4), { count: 2, spacingTicks: LOOSE }),
    k.air(3792, 'enemy_foundry_interceptor', 4, 14, 'uturn_center_left', -2_048),
    k.fuelDepot(R(255), C(14)),
    k.air(3920, 'enemy_torpedo_bomber', 2, 20, 'carrier_launch_right', 0),
    k.ground(R(263), 'enemy_shutter_bunker', C(5)),
    k.air(4048, 'enemy_heavy_gunship', 1, 0, 'bomber_pause_broadside', 0),
    k.ground(R(271), 'enemy_turret_grid_node', C(9)),
    k.air(4176, 'enemy_flank_interceptor', 2, 35, 'rear_climb_right', -2_048, { coopOnly: true }),
    k.air(4176, 'enemy_scout_fighter', 3, 12, 's_curve_right', -2_048),
    k.ground(R(279), 'enemy_heavy_crawler', C(5)),
    k.air(4304, 'enemy_foundry_interceptor', 4, 14, 'uturn_right_high', 2_048),
    k.ground(R(287), 'enemy_heavy_tank', C(13)),
    // Red Blimp #2 -> guaranteed Power pickup before the Twin Leviathan.
    k.redBlimp(4432, 6_800),
    k.ground(4_368, 'enemy_light_tank', C(6), { count: 2, spacingTicks: LOOSE }),
    k.air(4560, 'enemy_foundry_interceptor', 3, 14, 'uturn_left_high', -2_048),
    k.ground(4_496, 'enemy_aa_turret', C(12)),
  ];
}

/* ------------------------------------------------------------------ */
/* Stage 9 — DREADNOUGHT FLEET (`classic_s9`, 300r / 4_800px, ocean)   */
/* ------------------------------------------------------------------ */

const S9_HP = 34_500; // 3.45x

function buildStage9Events(): ScrollSpawnEventDef[] {
  const k = stageKit(S9_HP);
  return [
    // Open ocean entry (r0..19) between the Port Super-Battleship (c1..6) and the Starboard Escort Carrier (c13..18).
    k.ground(R(23), 'enemy_heavy_tank', C(3)),
    // Squadron 1: mirror opening sweeps down the escort channel.
    k.air(80, 'enemy_carrier_ace', 3, TIGHT, 'sweep_right_wave', -2_560, { formationId: 1 }),
    k.air(80, 'enemy_carrier_ace', 3, TIGHT, 'sweep_left_wave', 2_560, { formationId: 1 }),
    k.fuelDepot(R(31), C(4)),
    k.air(208, 'enemy_carrier_ace', 4, 14, 'sweep_right_wave', -2_560),
    k.ground(R(39), 'enemy_aa_turret', C(2)),
    k.air(336, 'enemy_torpedo_bomber', 3, 18, 'pincer_right_to_left', 3_072),
    k.ground(R(47), 'enemy_shutter_bunker', C(4)),
    k.air(464, 'enemy_scout_fighter', 4, 12, 's_curve_left', 2_048),
    // Fleet Heavy #1: armored cruiser holding the escort sea lane (twin barbette pods on the painted sockets).
    k.cruiser(R(54), C(10)),
    k.ground(R(55), 'enemy_heavy_tank', C(3)),
    k.air(592, 'enemy_missile_corvette', 1, 0, 'bomber_pause_broadside', 0),
    k.air(592, 'enemy_flank_interceptor', 2, 35, 'rear_climb_left', 2_048, { coopOnly: true }),
    k.ground(R(63), 'enemy_light_tank', C(4), { count: 2, spacingTicks: LOOSE }),
    // Squadron 2: mirror dive hooks over the port hull.
    k.air(720, 'enemy_flank_interceptor', 2, 18, 'dive_hook_left', -2_048, { formationId: 2 }),
    k.air(720, 'enemy_flank_interceptor', 2, 18, 'dive_hook_right', 2_048, { formationId: 2 }),
    k.sea(R(71), 'enemy_gunboat', C(3)),
    k.air(848, 'enemy_scout_fighter', 4, 10, 'sweep_left_low', -2_560),
    // Starboard Escort Carrier deck (c13..18): hangar on the steel deck beside RUNWAY c15..16.
    k.hangar(R(60), C(14)),
    k.sea(R(79), 'enemy_gunboat', C(15)),
    k.air(976, 'enemy_carrier_ace', 4, 16, 'uturn_left_high', -2_048),
    k.sea(R(87), 'enemy_destroyer', C(9)),
    k.air(1104, 'enemy_torpedo_bomber', 2, 20, 'carrier_launch_left', 0),
    k.seaConvoy(R(95), C(9)),
    k.air(1232, 'enemy_heavy_gunship', 1, 0, 'bomber_pause_broadside', 0),
    // Colossal Central Super-Carrier (r98..162, c4..15): RUNWAY c8..11 with TARMAC / CITY_BLOCK / FORTRESS_WALL islands.
    k.ground(R(103), 'enemy_heavy_turret', C(5)),
    k.air(1360, 'enemy_flank_interceptor', 2, 35, 'flank_entry_left', -3_072, { coopOnly: true }),
    k.air(1360, 'enemy_scout_fighter', 3, 12, 's_curve_right', -2_048),
    k.fuelDepot(R(111), C(6)),
    // Squadron 3: figure-8 patrol over the flagship runway.
    k.air(1488, 'enemy_carrier_ace', 4, 14, 'figure8_patrol_right', -2_048, { formationId: 3 }),
    k.hangar(R(119), C(5)),
    k.air(1616, 'enemy_torpedo_bomber', 2, 20, 'carrier_launch_right', 0),
    k.ground(R(127), 'enemy_heavy_tank', C(14)),
    k.air(1744, 'enemy_carrier_ace', 3, 18, 'pincer_dive_right', 2_560, { minThreatRank: 1 }),
    k.air(1744, 'enemy_torpedo_bomber', 2, 20, 'carrier_launch_left', 0),
    // Fleet Bomb Depot on the super-carrier steel deck (STEEL_DECK c7, r135).
    k.bombDepot(R(135), C(7)),
    // Squadron 4: mirror barrel loops over the flagship.
    k.air(1872, 'enemy_carrier_ace', 3, 18, 'ace_loop_cw', 2_560, { formationId: 4 }),
    k.air(1872, 'enemy_carrier_ace', 3, 18, 'ace_loop_ccw', -2_560, { formationId: 4 }),
    k.ground(R(143), 'enemy_aa_turret', C(5)),
    k.air(2000, 'enemy_torpedo_bomber', 2, 20, 'carrier_launch_right', 0),
    // Fleet Heavy #2: landship on the flagship port apron (TARMAC c5..6).
    k.landship(R(151), C(6)),
    k.air(2128, 'enemy_carrier_ace', 4, 12, 'uturn_center_right', 2_048),
    k.ground(R(159), 'enemy_heavy_turret', C(12)),
    // Red Blimp #1 -> guaranteed Power pickup.
    k.redBlimp(2256, 3_500),
    k.air(2256, 'enemy_scout_fighter', 4, 12, 's_curve_right', -2_048),
    k.sea(R(167), 'enemy_gunboat', C(9)),
    // Squadron 5: mirror dive hooks over the mid-ocean basin.
    k.air(2384, 'enemy_flank_interceptor', 2, 18, 'dive_hook_left', -2_048, { formationId: 5 }),
    k.air(2384, 'enemy_flank_interceptor', 2, 18, 'dive_hook_right', 2_048, { formationId: 5 }),
    k.sea(R(175), 'enemy_destroyer', C(10)),
    k.air(2512, 'enemy_carrier_ace', 4, 14, 'pincer_left_to_right', -2_560),
    k.sea(R(183), 'enemy_gunboat', C(8), { count: 2, spacingTicks: 0 }),
    // Twin Parallel Super-Dreadnoughts (r190..252, c1..7 / c12..18) with the boarding channel c8..11 between.
    k.air(2640, 'enemy_torpedo_bomber', 3, 18, 'pincer_left_to_right', -2_560),
    k.ground(R(191), 'enemy_light_tank', C(4), { count: 2, spacingTicks: LOOSE }),
    // Squadron 6: mirror cross-screen pincers over the battleline.
    k.air(2768, 'enemy_carrier_ace', 3, 18, 'pincer_left_to_right', -2_560, { formationId: 6 }),
    k.air(2768, 'enemy_carrier_ace', 3, 18, 'pincer_right_to_left', 2_560, { formationId: 6 }),
    k.ground(R(199), 'enemy_heavy_tank', C(15)),
    k.air(2896, 'enemy_scout_fighter', 4, 12, 's_curve_left', 2_048),
    k.ground(R(207), 'enemy_shutter_bunker', C(4)),
    k.air(3024, 'enemy_carrier_ace', 3, 16, 'uturn_left_high', -2_048),
    k.ground(R(215), 'enemy_aa_turret', C(3)),
    // Fleet Boarding Gantry Bridge (r220..222, BRIDGE c8..11).
    k.bridge(R(221), C(9)),
    k.ground(R(223), 'enemy_heavy_tank', C(5)),
    // S9 Elite Mini-Boss: Fleet Escort Super Bomber holding station over the dreadnoughts (~67%).
    k.hold(3_216, 'enemy_super_bomber', C(11), { hpScaleBps: 35_000, isMiniBoss: true, guaranteedDrop: 'medal_cache' }),
    // Only deck armor trails the elite: a clean duel window over the battleline.
    k.ground(R(227), 'enemy_heavy_tank', C(15)),
    k.ground(R(231), 'enemy_light_tank', C(16), { count: 2, spacingTicks: LOOSE }),
    k.air(3408, 'enemy_scout_fighter', 4, 10, 'sweep_left_low', -2_560),
    k.air(3408, 'enemy_torpedo_bomber', 2, 20, 'carrier_launch_right', 0),
    k.fuelDepot(R(239), C(14)),
    k.air(3472, 'enemy_heavy_gunship', 1, 0, 'bomber_pause_broadside', 0),
    k.air(3536, 'enemy_flank_interceptor', 2, 35, 'flank_entry_right', 3_072, { minThreatRank: 1 }),
    k.air(3536, 'enemy_carrier_ace', 3, 18, 'pincer_dive_left', -2_560),
    k.hangar(R(247), C(4)),
    k.air(3664, 'enemy_carrier_ace', 4, 12, 's_curve_right', -2_048),
    k.sea(R(255), 'enemy_gunboat', C(15)),
    k.air(3792, 'enemy_torpedo_bomber', 2, 20, 'carrier_launch_left', 0),
    k.sea(R(263), 'enemy_destroyer', C(10)),
    // Forward Escort Cruiser (r266..283, c5..14) parting to open deep ocean.
    k.air(3920, 'enemy_carrier_ace', 3, 18, 'ace_loop_cw', 2_560),
    k.ground(R(271), 'enemy_aa_turret', C(6)),
    k.air(4048, 'enemy_scout_fighter', 4, 12, 's_curve_left', 2_048),
    k.ground(R(279), 'enemy_heavy_turret', C(12)),
    k.air(4176, 'enemy_flank_interceptor', 2, 35, 'rear_climb_right', -2_048, { coopOnly: true }),
    k.air(4176, 'enemy_carrier_ace', 3, 14, 'dive_hook_left', -2_048),
    k.sea(R(287), 'enemy_gunboat', C(9)),
    k.air(4304, 'enemy_carrier_ace', 4, 12, 'uturn_center_right', 2_048),
    k.sea(4_368, 'enemy_destroyer', C(11)),
    // Squadron 7 + Red Blimp #2: mirror pincers and a Power pickup before the Cryo Carrier.
    k.air(4432, 'enemy_carrier_ace', 3, 18, 'pincer_left_to_right', -2_560, { formationId: 7 }),
    k.air(4432, 'enemy_carrier_ace', 3, 18, 'pincer_right_to_left', 2_560, { formationId: 7 }),
    k.redBlimp(4432, 6_500),
    k.sea(4_496, 'enemy_gunboat', C(7)),
    k.air(4560, 'enemy_torpedo_bomber', 2, 20, 'carrier_launch_right', 0),
    k.sea(4_624, 'enemy_gunboat', C(12), { count: 2, spacingTicks: 0 }),
    k.air(4696, 'enemy_scout_fighter', 4, 12, 's_curve_right', -2_048),
  ];
}

/* ------------------------------------------------------------------ */
/* Stage 10 — SKY FORTRESS (`classic_s10`, 300r / 4_800px, sky_armada) */
/* ------------------------------------------------------------------ */

const S10_HP = 39_000; // 3.90x

function buildStage10Events(): ScrollSpawnEventDef[] {
  const k = stageKit(S10_HP);
  return [
    // Cloud-abyss ascent (r0..32): ZERO ground spawns — pure air choreography into the citadel prow.
    // Squadron 1: mirror opening sweeps through the parting clouds.
    k.air(16, 'enemy_aegis_ace', 4, TIGHT, 'sweep_right_wave', -2_560, { formationId: 1 }),
    k.air(16, 'enemy_aegis_ace', 4, TIGHT, 'sweep_left_wave', 2_560, { formationId: 1 }),
    k.air(80, 'enemy_citadel_rail_drone', 2, 40, 'rear_climb_left', 2_048),
    k.air(144, 'enemy_torpedo_bomber', 2, 20, 'carrier_launch_left', 0),
    k.air(208, 'enemy_sky_frigate', 1, 0, 'bomber_cruise_sweep', 0),
    // Squadron 2: mirror dive hooks onto the fortress prow (r33..38, STEEL_DECK c8..11).
    k.air(336, 'enemy_aegis_ace', 3, 18, 'dive_hook_left', -2_048, { formationId: 2 }),
    k.air(336, 'enemy_aegis_ace', 3, 18, 'dive_hook_right', 2_048, { formationId: 2 }),
    // Sky Fortress Prow & Forward Flight Deck (r33..105): FORTRESS_WALL gate, RUNWAY c8..11, TARMAC wings c4..7 / c12..15.
    k.ground(R(39), 'enemy_heavy_tank', C(5)),
    k.air(464, 'enemy_aegis_ace', 5, 14, 'pincer_left_to_right', -2_560),
    k.fuelDepot(R(47), C(6)),
    k.air(592, 'enemy_sky_frigate', 1, 0, 'bomber_pause_broadside', 0),
    k.air(592, 'enemy_flank_interceptor', 2, 35, 'rear_climb_right', -2_048, { coopOnly: true }),
    k.ground(R(55), 'enemy_citadel_flak_turret', C(14)),
    k.air(720, 'enemy_citadel_rail_drone', 2, 40, 'sweep_left_wave', 2_560),
    k.hangar(R(63), C(5)),
    k.air(848, 'enemy_aegis_ace', 5, 12, 's_curve_left', 2_048),
    k.ground(R(71), 'enemy_heavy_turret', C(3)),
    // Citadel Heavy #1: landship on the forward flight deck apron (twin barbette pods on the painted sockets).
    k.landship(R(79), C(13)),
    k.air(976, 'enemy_torpedo_bomber', 2, 20, 'carrier_launch_right', 0),
    k.ground(R(87), 'enemy_shutter_bunker', C(5)),
    // Red Blimp #1 -> guaranteed Power pickup.
    k.redBlimp(1104, 3_200),
    k.air(1104, 'enemy_flank_interceptor', 2, 35, 'flank_entry_left', -3_072, { coopOnly: true }),
    // Cloud Chasm 1 (r95..104): Twin Armored Sky-Bridges c4..6 / c13..15.
    k.bridge(R(95), C(5)),
    k.air(1232, 'enemy_aegis_ace', 5, 16, 'uturn_left_high', -2_048),
    k.ground(R(103), 'enemy_light_tank', C(14)),
    k.air(1360, 'enemy_heavy_gunship', 1, 0, 'bomber_pause_broadside', 0),
    k.air(1360, 'enemy_aegis_ace', 3, 18, 'pincer_dive_right', 2_560, { minThreatRank: 1 }),
    // Mid-Ship Reactor Spine (r105..156): STEEL_DECK c2..17, TARMAC c2..3 / c16..17, FOUNDRY c4..5 / c14..15.
    k.ground(R(111), 'enemy_aa_turret', C(16)),
    k.air(1488, 'enemy_aegis_ace', 5, 14, 'pincer_right_to_left', 2_560),
    k.ground(R(119), 'enemy_heavy_tank', C(3)),
    k.air(1616, 'enemy_citadel_rail_drone', 2, 40, 'flank_entry_left', -3_072),
    k.fuelDepot(R(127), C(16)),
    k.air(1744, 'enemy_torpedo_bomber', 2, 20, 'carrier_launch_left', 0),
    k.ground(R(135), 'enemy_heavy_turret', C(16)),
    // Squadron 3: mirror barrel loops over the reactor spine.
    k.air(1872, 'enemy_aegis_ace', 4, 18, 'ace_loop_cw', 2_560, { formationId: 3 }),
    k.air(1872, 'enemy_aegis_ace', 4, 18, 'ace_loop_ccw', -2_560, { formationId: 3 }),
    k.ground(R(143), 'enemy_citadel_flak_turret', C(15)),
    k.air(2000, 'enemy_torpedo_bomber', 2, 20, 'carrier_launch_right', 0),
    k.ground(R(151), 'enemy_shutter_bunker', C(16)),
    // Cloud Chasm 2 (r157..168): Central Armored Sky-Bridge c7..12.
    k.bridge(R(159), C(9)),
    k.air(2128, 'enemy_aegis_ace', 5, 12, 's_curve_right', -2_048),
    k.ground(R(167), 'enemy_light_tank', C(10)),
    // Citadel Heavy #2: Super Bomber holding a broadside over Cloud Chasm 2.
    k.air(2176, 'enemy_super_bomber', 1, 0, 'bomber_pause_broadside', 0),
    // Aft Citadel Command Deck (r169..194, TARMAC c4..15).
    k.hangar(R(175), C(5)),
    k.air(2256, 'enemy_sky_frigate', 1, 0, 'bomber_pause_broadside', 0),
    k.air(2256, 'enemy_flank_interceptor', 2, 35, 'rear_climb_right', -2_048, { coopOnly: true }),
    k.ground(R(183), 'enemy_citadel_flak_turret', C(14)),
    // Squadron 4: mirror dive hooks over the command deck.
    k.air(2384, 'enemy_aegis_ace', 3, 18, 'dive_hook_left', -2_048, { formationId: 4 }),
    k.air(2384, 'enemy_aegis_ace', 3, 18, 'dive_hook_right', 2_048, { formationId: 4 }),
    k.ground(R(191), 'enemy_aa_turret', C(13)),
    k.air(2512, 'enemy_aegis_ace', 5, 12, 's_curve_left', 2_048),
    // Cloud Chasm 3 (r195..202): Catapult Sky-Bridge c7..12 with a flak battery on it.
    k.ground(R(198), 'enemy_heavy_turret', C(10)),
    k.air(2640, 'enemy_citadel_rail_drone', 2, 40, 'sweep_right_low', 2_048),
    // Squadron 5: mirror cross-screen pincers over the catapult.
    k.air(2768, 'enemy_aegis_ace', 4, 18, 'pincer_left_to_right', -2_560, { formationId: 5 }),
    k.air(2768, 'enemy_aegis_ace', 4, 18, 'pincer_right_to_left', 2_560, { formationId: 5 }),
    // Final Launch Catapult (r203..265): RUNWAY c8..11, TARMAC c4..7 / c12..15.
    k.ground(R(207), 'enemy_light_tank', C(9), { count: 2, spacingTicks: LOOSE }),
    k.air(2896, 'enemy_heavy_gunship', 1, 0, 'bomber_pause_broadside', 0),
    k.air(2896, 'enemy_aegis_ace', 3, 18, 'pincer_dive_left', -2_560, { minThreatRank: 1 }),
    k.air(3024, 'enemy_aegis_ace', 5, 14, 'uturn_center_right', 2_048),
    // S10 Elite Mini-Boss: Otakebi Dread-Frigate escort hovering over the launch catapult (~66%).
    k.hover(3_152, 'enemy_sky_frigate', C(13), { hpScaleBps: 52_000, isMiniBoss: true, guaranteedDrop: 'medal_cache' }),
    k.ground(R(215), 'enemy_citadel_flak_turret', C(5)),
    k.ground(R(223), 'enemy_heavy_tank', C(14)),
    k.ground(3_264, 'enemy_citadel_flak_turret', C(14)),
    k.hangar(R(231), C(14)),
    k.air(3408, 'enemy_aegis_ace', 5, 12, 's_curve_right', -2_048),
    k.air(3408, 'enemy_torpedo_bomber', 2, 20, 'carrier_launch_left', 0),
    k.fuelDepot(R(239), C(5)),
    k.air(3536, 'enemy_citadel_rail_drone', 2, 40, 'sweep_left_low', -2_560),
    k.ground(R(247), 'enemy_heavy_turret', C(6)),
    // Squadron 6 + Red Blimp #2: mirror barrel loops and a Power pickup before Airborne Otakebi.
    k.redBlimp(3664, 6_800),
    k.air(3664, 'enemy_aegis_ace', 4, 18, 'ace_loop_cw', 2_560, { formationId: 6 }),
    k.air(3664, 'enemy_aegis_ace', 4, 18, 'ace_loop_ccw', -2_560, { formationId: 6 }),
    k.ground(R(255), 'enemy_aa_turret', C(6)),
    k.air(3792, 'enemy_sky_frigate', 1, 0, 'bomber_cruise_sweep', 0),
    k.ground(R(263), 'enemy_shutter_bunker', C(9)),
    k.air(3920, 'enemy_torpedo_bomber', 2, 20, 'carrier_launch_right', 0),
    // Open cloud-sea finale (r266..299): ZERO ground spawns — straight into Airborne Otakebi.
    k.air(3984, 'enemy_aegis_ace', 3, 18, 'dive_hook_left', -2_048),
    k.air(4048, 'enemy_citadel_rail_drone', 2, 40, 'rear_climb_left', 2_048),
    k.air(4112, 'enemy_aegis_ace', 3, 14, 's_curve_left', 2_048),
    // Squadron 7: mirror cross-screen pincers through the parting clouds.
    k.air(4176, 'enemy_aegis_ace', 4, 18, 'pincer_left_to_right', -2_560, { formationId: 7 }),
    k.air(4176, 'enemy_aegis_ace', 4, 18, 'pincer_right_to_left', 2_560, { formationId: 7 }),
    k.air(4240, 'enemy_sky_frigate', 1, 0, 'bomber_cruise_sweep', 0),
    k.air(4304, 'enemy_torpedo_bomber', 2, 20, 'carrier_launch_right', 0),
    k.air(4368, 'enemy_aegis_ace', 3, 18, 'uturn_center_left', -2_048),
    k.air(4432, 'enemy_scout_fighter', 4, 12, 's_curve_right', -2_048),
    k.air(4496, 'enemy_aegis_ace', 3, 14, 'uturn_right_high', 2_048),
    k.air(4560, 'enemy_citadel_rail_drone', 2, 40, 'sweep_right_wave', -2_560),
    k.air(4624, 'enemy_torpedo_bomber', 2, 20, 'carrier_launch_left', 0),
    k.air(4696, 'enemy_aegis_ace', 3, 14, 'uturn_left_high', -2_048),
  ];
}

/* ------------------------------------------------------------------ */
/* Sector definitions                                                  */
/* ------------------------------------------------------------------ */

function scrollMap(events: readonly ScrollSpawnEventDef[], totalScrollPx: number): SectorDef<ClassicSectorId>['segments'][number] {
  return {
    kind: 'scroll_map',
    index: 0,
    totalScrollPx,
    scrollSpeedFx: SCROLL_BASE_FX,
    events: [...events].sort((a, b) => a.atScrollPx - b.atScrollPx),
  };
}

function bossSegment(bossId: BossId): SectorDef<ClassicSectorId>['segments'][number] {
  return { kind: 'boss', index: 1, bossId, entryTicks: 120 };
}

export const CLASSIC_STAGE_6: SectorDef<'classic_s6'> = {
  id: 'classic_s6',
  index: 5,
  actIndex: 2,
  actSalvageBps: 13_000,
  trackId: 'bgm_sector2',
  bossTrackId: BGM_BOSS_SECTOR,
  techTier: 2,
  bossId: 'boss_s3_rail_fortress',
  clearNoHitBonusSalvage: 10,
  clearXpReward: 220,
  displayName: 'IRON HARBOR',
  actLabel: 'CLASSIC // STAGE 06',
  segments: [scrollMap(buildStage6Events(), 4_608), bossSegment('boss_s3_rail_fortress')],
  tilemap: CLASSIC_TILEMAPS.classic_s6,
};

export const CLASSIC_STAGE_7: SectorDef<'classic_s7'> = {
  id: 'classic_s7',
  index: 6,
  actIndex: 2,
  actSalvageBps: 13_000,
  trackId: 'bgm_sector5',
  bossTrackId: 'bgm_boss_act',
  techTier: 2,
  bossId: 'boss_s4_twin_leviathan',
  clearNoHitBonusSalvage: 10,
  clearXpReward: 240,
  displayName: 'FROZEN AIRBASE',
  actLabel: 'CLASSIC // STAGE 07',
  segments: [scrollMap(buildStage7Events(), 4_608), bossSegment('boss_s4_twin_leviathan')],
  tilemap: CLASSIC_TILEMAPS.classic_s7,
};

export const CLASSIC_STAGE_8: SectorDef<'classic_s8'> = {
  id: 'classic_s8',
  index: 7,
  actIndex: 3,
  actSalvageBps: 16_000,
  trackId: 'bgm_sector3',
  bossTrackId: BGM_BOSS_SECTOR,
  techTier: 3,
  bossId: 'boss_s4_twin_leviathan',
  clearNoHitBonusSalvage: 10,
  clearXpReward: 260,
  displayName: 'FOUNDRY CITADEL',
  actLabel: 'CLASSIC // STAGE 08',
  segments: [scrollMap(buildStage8Events(), 4_608), bossSegment('boss_s4_twin_leviathan')],
  tilemap: CLASSIC_TILEMAPS.classic_s8,
};

export const CLASSIC_STAGE_9: SectorDef<'classic_s9'> = {
  id: 'classic_s9',
  index: 8,
  actIndex: 3,
  actSalvageBps: 16_000,
  trackId: 'bgm_sector2',
  bossTrackId: BGM_BOSS_SECTOR,
  techTier: 3,
  bossId: 'boss_s5_cryo_carrier',
  clearNoHitBonusSalvage: 10,
  clearXpReward: 280,
  displayName: 'DREADNOUGHT FLEET',
  actLabel: 'CLASSIC // STAGE 09',
  segments: [scrollMap(buildStage9Events(), 4_800), bossSegment('boss_s5_cryo_carrier')],
  tilemap: CLASSIC_TILEMAPS.classic_s9,
};

export const CLASSIC_STAGE_10: SectorDef<'classic_s10'> = {
  id: 'classic_s10',
  index: 9,
  actIndex: 3,
  actSalvageBps: 16_000,
  trackId: 'bgm_sector6',
  bossTrackId: 'bgm_boss_otakebi',
  techTier: 3,
  bossId: 'boss_s6_otakebi',
  clearNoHitBonusSalvage: 10,
  clearXpReward: 320,
  displayName: 'SKY FORTRESS',
  actLabel: 'CLASSIC // STAGE 10',
  segments: [scrollMap(buildStage10Events(), 4_800), bossSegment('boss_s6_otakebi')],
  tilemap: CLASSIC_TILEMAPS.classic_s10,
};

export const CLASSIC_STAGES_6_TO_10 = {
  classic_s6: CLASSIC_STAGE_6,
  classic_s7: CLASSIC_STAGE_7,
  classic_s8: CLASSIC_STAGE_8,
  classic_s9: CLASSIC_STAGE_9,
  classic_s10: CLASSIC_STAGE_10,
} as const;
