// Fire Sharker v0.6 — 1:1 Fire Shark (1990 Mega Drive) Classic Stages 1–5 (`W2-ClassicStages1to5`).
//
// Pure authored content: 100% deterministic integer-only TypeScript (ZERO `Math.*`, ZERO float literals,
// ZERO raw `/` operators, ZERO PixiJS/DOM) over the 1:1 Mega Drive 20-column tilemaps in `classicTilemaps.ts`.
//
// Geometry contract (see `classicTilemaps.ts`):
//   - A ground/naval unit authored at `(xFracBps, atScrollPx)` with `entryOffsetFx: 0` enters at the top
//     edge (`worldY = atScrollPx + 360`), so its tile is `classicTileAtScroll(sectorId, xFracBps, atScrollPx)`.
//   - `rowPx(R)` calls `classicRowToScrollPx(R)` so every ground/naval/bridge anchor aligns 100% with row `R`.
//   - Column `c` spans `[c * 500, (c + 1) * 500)` bps; `colX(c)` is `classicColCenterBps(c)` (`c * 500 + 250`).
//   - Sea hulls (`surface === 'sea'`) sit strictly on `WATER_DEEP` / `WATER_SHALLOW`, destructible bridges
//     strictly on `BRIDGE` (7), and land units strictly on `isClassicSolidLandTile`. Wide hulls
//     (`enemy_heavy_landship`, `enemy_heavy_cruiser`, `enemy_destructible_hangar`, `enemy_destructible_bridge`,
//     `enemy_classic_heavy_tank`) also clear their `col - 1` and `col + 1` columns on the required surface.
//
// Authentic 1990 Fire Shark Stages 1–5 arc (reverse-engineered from `stages_1_to_10_spawns.json`):
//   1  AIRBASE ASSAULT (`classic_s1`, 256 rows = 4_096 px, NO end-stage boss, takeoff intro):
//      Runway liftoff -> iconic 5-scout V-wave + early Power carrier -> rubble canyon & gun-port fortress ->
//      2× Heavy Olive Super-Tank mini-bosses (`enemy_classic_heavy_tank`, `path: 'rail'` hold @ ~57% & ~85.5%).
//   2  SWAMP & HARBOR BASE (`classic_s2`, 256 rows = 4_096 px, `boss_c2_gantry`):
//      Swamp grassland tank/turret push -> open-ocean gunboat/destroyer/cruiser crossing -> concrete harbor base.
//   3  AZURE ARCHIPELAGO (`classic_s3`, 272 rows = 4_352 px, `boss_c3_battleship`):
//      Open-ocean armada -> diagonal beach/jungle island batteries -> battleship fleet approach.
//   4  CHASM & RAIL YARDS (`classic_s4`, 272 rows = 4_352 px, `boss_c4_rail_dome`):
//      Chasm canyon interceptor gauntlet -> armored rail marshalling yards, locomotives, crawlers & bunkers.
//   5  OLIVE MILITARY COMPLEX (`classic_s5`, 272 rows = 4_352 px, `boss_c5_hover_tank`):
//      Fortified olive tarmac complex, twin destructible moat bridges (tile 7), moat fleet & heavy bomber raids.
import { SCROLL_BASE_FX } from '../../sim/constants';
import {
  CLASSIC_TILEMAPS,
  classicColCenterBps,
  classicRowToScrollPx,
  classicStageTotalScrollPx,
} from './classicTilemaps';
import type {
  LinkedTurretMountDef,
  ScrollMapSegmentDef,
  ScrollSpawnEventDef,
  SectorDef,
  SectorTilemapDef,
} from '../types';

/* ------------------------------------------------------------------ */
/* Authoring helpers (pure integers)                                   */
/* ------------------------------------------------------------------ */

/** Hull centre of tile column `c` (`c * 500 + 250` bps). */
function colX(col: number): number {
  return classicColCenterBps(col);
}

/** Exact scroll px placing metatile row `row` dead-centre on the top-edge spawn line. */
function rowPx(row: number): number {
  return classicRowToScrollPx(row);
}

/** Barbette pods welded onto `enemy_heavy_landship` (rear / front; v0.8 R1: rig sockets (0,-15) / (0,11) px). */
const LANDSHIP_TURRETS: readonly LinkedTurretMountDef[] = [
  { offsetXFx: 0, offsetYFx: -3_840 },
  { offsetXFx: 0, offsetYFx: 2_816 },
];

/** Barbette pods welded onto `enemy_heavy_cruiser` (stern / bow; v0.8 R1: rig sockets (0,-47) / (0,41) px). */
const CRUISER_TURRETS: readonly LinkedTurretMountDef[] = [
  { offsetXFx: 0, offsetYFx: -12_032 },
  { offsetXFx: 0, offsetYFx: 10_496 },
];

/** Left-edge spline flocks stagger further left (never back onto the playfield). */
const X_STEP_LEFT = -512;
/** Right-edge spline flocks stagger further right. */
const X_STEP_RIGHT = 512;

const H_S1 = 5_000;
const H_S2 = 7_000;
const H_S3 = 9_000;
const H_S4 = 11_500;
const H_S5 = 14_000;
/** Exempt economy / cache scale shared by P-carriers, Zeppelins, depots and supply convoys. */
const H_ECONOMY = 10_000;

/** Air entry offsets that keep each hull fully above the top edge (zero pop-in, `hover_then_leave`). */
const ENTRY_BLIMP_FX = 6_144;
const ENTRY_ZEPPELIN_FX = 7_168;
const ENTRY_CORVETTE_FX = 6_144;
const ENTRY_GUNSHIP_FX = 8_192;

interface WaveExtras {
  readonly splineId?: string;
  readonly formationId?: number;
  readonly formationBonusDrop?: ScrollSpawnEventDef['formationBonusDrop'];
  readonly linkedTurrets?: readonly LinkedTurretMountDef[];
  readonly coopOnly?: boolean;
  readonly minThreatRank?: number;
  readonly guaranteedDrop?: ScrollSpawnEventDef['guaranteedDrop'];
  readonly isMiniBoss?: boolean;
}

type EnemyId = ScrollSpawnEventDef['enemyId'];
type SplineId = string;

/** One record = one wave; optional fields are omitted rather than set to `undefined` (exactOptionalPropertyTypes). */
function baseWave(
  atScrollPx: number,
  enemyId: EnemyId,
  count: number,
  spacingTicks: number,
  xFracBps: number,
  xStepBps: number,
  hpScaleBps: number,
  path: ScrollSpawnEventDef['path'],
  entryOffsetFx: number,
  extra: WaveExtras,
): ScrollSpawnEventDef {
  return {
    atScrollPx,
    enemyId,
    count,
    spacingTicks,
    xFracBps,
    xStepBps,
    entryOffsetFx,
    hpScaleBps,
    path,
    ...(extra.splineId === undefined ? {} : { splineId: extra.splineId }),
    ...(extra.formationId === undefined ? {} : { formationId: extra.formationId }),
    ...(extra.formationBonusDrop === undefined ? {} : { formationBonusDrop: extra.formationBonusDrop }),
    ...(extra.linkedTurrets === undefined ? {} : { linkedTurrets: extra.linkedTurrets }),
    ...(extra.coopOnly === undefined ? {} : { coopOnly: extra.coopOnly }),
    ...(extra.minThreatRank === undefined ? {} : { minThreatRank: extra.minThreatRank }),
    ...(extra.guaranteedDrop === undefined ? {} : { guaranteedDrop: extra.guaranteedDrop }),
    ...(extra.isMiniBoss === undefined ? {} : { isMiniBoss: extra.isMiniBoss }),
  };
}

/** Single scrolling ground hull on its authored tile column. */
function ground(
  atScrollPx: number,
  enemyId: EnemyId,
  xFracBps: number,
  hpScaleBps: number,
  extra: WaveExtras = {},
): ScrollSpawnEventDef {
  return baseWave(atScrollPx, enemyId, 1, 0, xFracBps, 0, hpScaleBps, 'scroll_ground', 0, extra);
}

/** Scrolling ground column: `count` hulls trailing by `spacingTicks` px and `xStepBps` of lane. */
function groundColumn(
  atScrollPx: number,
  enemyId: EnemyId,
  count: number,
  spacingTicks: number,
  xFracBps: number,
  xStepBps: number,
  hpScaleBps: number,
  extra: WaveExtras = {},
): ScrollSpawnEventDef {
  return baseWave(atScrollPx, enemyId, count, spacingTicks, xFracBps, xStepBps, hpScaleBps, 'scroll_ground', 0, extra);
}

/** Single naval hull on `path: 'sea_drift'` (gentle ±12 px ocean swell; never drifts sideways onto land). */
function sea(
  atScrollPx: number,
  enemyId: EnemyId,
  xFracBps: number,
  hpScaleBps: number,
  extra: WaveExtras = {},
): ScrollSpawnEventDef {
  return baseWave(atScrollPx, enemyId, 1, 0, xFracBps, 0, hpScaleBps, 'sea_drift', 0, extra);
}

/** Naval column on `path: 'sea_drift'`: `count` hulls trailing by `spacingTicks` px and `xStepBps` of lane. */
function seaColumn(
  atScrollPx: number,
  enemyId: EnemyId,
  count: number,
  spacingTicks: number,
  xFracBps: number,
  xStepBps: number,
  hpScaleBps: number,
  extra: WaveExtras = {},
): ScrollSpawnEventDef {
  return baseWave(atScrollPx, enemyId, count, spacingTicks, xFracBps, xStepBps, hpScaleBps, 'sea_drift', 0, extra);
}

/** Single rail car locked to its track column on `path: 'rail'` (zero horizontal drift). */
function rail(
  atScrollPx: number,
  enemyId: EnemyId,
  xFracBps: number,
  hpScaleBps: number,
  extra: WaveExtras = {},
): ScrollSpawnEventDef {
  return baseWave(atScrollPx, enemyId, 1, 0, xFracBps, 0, hpScaleBps, 'rail', 0, extra);
}

/** Rail car consist locked to its track column on `path: 'rail'`. */
function railColumn(
  atScrollPx: number,
  enemyId: EnemyId,
  count: number,
  spacingTicks: number,
  xFracBps: number,
  xStepBps: number,
  hpScaleBps: number,
  extra: WaveExtras = {},
): ScrollSpawnEventDef {
  return baseWave(atScrollPx, enemyId, count, spacingTicks, xFracBps, xStepBps, hpScaleBps, 'rail', 0, extra);
}

/**
 * Ground mini-boss anchored on `path: 'rail'` (locked strictly to its solid-land lane with ZERO horizontal
 * drift; rolls in smoothly from the top and brakes into `MINIBOSS_HOLD` at `y = 96..136 px` for 390 ticks).
 */
function railMiniBoss(
  atScrollPx: number,
  enemyId: EnemyId,
  xFracBps: number,
  hpScaleBps: number,
  extra: WaveExtras = {},
): ScrollSpawnEventDef {
  return baseWave(atScrollPx, enemyId, 1, 0, xFracBps, 0, hpScaleBps, 'rail', 0, { isMiniBoss: true, ...extra });
}

/** Spline flock entering off-screen (`xFracBps: -1` hands the start to the path; staggered away from its edge). */
function flock(
  atScrollPx: number,
  enemyId: EnemyId,
  splineId: SplineId,
  count: number,
  spacingTicks: number,
  xStepBps: number,
  hpScaleBps: number,
  extra: WaveExtras = {},
): ScrollSpawnEventDef {
  return baseWave(atScrollPx, enemyId, count, spacingTicks, -1, xStepBps, hpScaleBps, 'spline', 0, {
    splineId,
    ...extra,
  });
}

/** Hovering supply carrier / heavy anchor entering fully above the top edge. */
function hover(
  atScrollPx: number,
  enemyId: EnemyId,
  xFracBps: number,
  hpScaleBps: number,
  entryOffsetFx: number,
  extra: WaveExtras = {},
): ScrollSpawnEventDef {
  return baseWave(atScrollPx, enemyId, 1, 0, xFracBps, 0, hpScaleBps, 'hover_then_leave', entryOffsetFx, extra);
}

function scrollMap(totalScrollPx: number, events: readonly ScrollSpawnEventDef[]): ScrollMapSegmentDef {
  return { kind: 'scroll_map', index: 0, scrollSpeedFx: SCROLL_BASE_FX, totalScrollPx, events };
}

/** Squadron-Wipe Bonus tag for a tracked air formation. */
const SQUADRON = { formationBonusDrop: 'medal_cache' } as const;

/* ------------------------------------------------------------------ */
/* Stage 1 — AIRBASE ASSAULT (`classic_s1`, 256 rows = 4_096 px)       */
/* ------------------------------------------------------------------ */
/*
 * 1:1 Fire Shark Stage 1 (NO end-stage boss; 2× Heavy Olive Super-Tank mini-bosses):
 *   - Takeoff rollout under the blast overpass (`takeoffIntro`: 180t, scroll starts @ t70).
 *   - Rows 22..255 are 100% solid land:
 *       r22..37  Airfield runway & bombed gap (Dirt Flats 1/2 + Runway)
 *       r38..85  Airbase perimeter & scrub flats (Dirt Flats 3, fortress pads r73/r84..85)
 *       r86..121 Grey rubble canyon & gun-port fortress walls (pads r89, r100, r108, r118..119)
 *       r122..193 Desert scrub & bunkers (Dirt Flats 4/5, pads r192..193) — Mini-Boss #1 @ r168 (57.0%)
 *       r194..255 Cracked brown desert (Dirt Flats 6) — Mini-Boss #2 @ r241 (85.5%)
 */
const S1_EVENTS: readonly ScrollSpawnEventDef[] = [
  // Iconic Opening Wave: 5 green scouts swooping in from top-right cleanly AFTER runway liftoff & control handoff
  // (takeoff scrolls 110 px over ticks 70..180; 162 px gives ~0.85 s of clean airborne flight before first attack).
  flock(162, 'enemy_scout_fighter', 'dive_hook_left', 5, 16, X_STEP_LEFT, H_S1, { formationId: 1, ...SQUADRON }),
  groundColumn(rowPx(34), 'enemy_infantry_squad', 2, 16, colX(14), -500, H_S1),
  groundColumn(rowPx(38), 'enemy_light_tank', 2, 24, colX(6), 1_000, H_S1),
  // Early Power Carrier #1 right after opening wave so the player powers up immediately.
  hover(300, 'enemy_red_blimp', colX(9), H_ECONOMY, ENTRY_BLIMP_FX, { guaranteedDrop: 'power' }),
  ground(rowPx(42), 'enemy_aa_turret', colX(13), H_S1),
  flock(368, 'enemy_scout_fighter', 'sweep_right_wave', 4, 16, X_STEP_LEFT, H_S1, { formationId: 2, ...SQUADRON }),
  groundColumn(rowPx(48), 'enemy_light_tank', 2, 24, colX(4), 1_500, H_S1),
  ground(rowPx(53), 'enemy_fuel_depot', colX(14), H_ECONOMY),
  ground(rowPx(57), 'enemy_desert_shutter_bunker', colX(6), H_S1),
  flock(624, 'enemy_flank_interceptor', 'pincer_left_to_right', 2, 40, -2_560, H_S1, { coopOnly: true }),
  groundColumn(rowPx(63), 'enemy_light_tank', 2, 24, colX(14), -1_500, H_S1),
  flock(704, 'enemy_scout_fighter', 'sweep_left_wave', 4, 14, X_STEP_RIGHT, H_S1, { formationId: 3, ...SQUADRON }),
  ground(rowPx(70), 'enemy_aa_turret', colX(5), H_S1),
  ground(rowPx(75), 'enemy_heavy_tank', colX(13), H_S1),
  flock(880, 'enemy_dune_skimmer', 's_curve_right', 2, 18, X_STEP_LEFT, H_S1),
  groundColumn(rowPx(82), 'enemy_infantry_squad', 2, 16, colX(8), 500, H_S1),
  ground(rowPx(87), 'enemy_rocket_battery', colX(15), H_S1),
  // Rubble canyon & gun-port fortress walls: hangar on fortress pad (r100), twin-turret siege landship (r108).
  flock(1_088, 'enemy_flank_interceptor', 'pincer_right_to_left', 3, 14, X_STEP_RIGHT, H_S1, { minThreatRank: 1 }),
  groundColumn(rowPx(93), 'enemy_light_tank', 2, 24, colX(5), 2_000, H_S1),
  flock(1_184, 'enemy_scout_fighter', 'dive_hook_right', 2, 14, X_STEP_LEFT, H_S1),
  ground(rowPx(100), 'enemy_destructible_hangar', colX(5), H_S1),
  ground(rowPx(104), 'enemy_aa_turret', colX(15), H_S1),
  ground(rowPx(108), 'enemy_heavy_landship', colX(13), H_S1, { linkedTurrets: LANDSHIP_TURRETS }),
  flock(1_424, 'enemy_scout_fighter', 'sweep_right_low', 2, 16, X_STEP_RIGHT, H_S1),
  ground(rowPx(114), 'enemy_supply_convoy_truck', colX(9), H_ECONOMY),
  flock(1_520, 'enemy_scout_fighter', 'rear_climb_left', 2, 20, 0, H_S1, { coopOnly: true }),
  // Fortress rearguard Bomb Depot (guaranteed bomb) & Power Carrier #2.
  ground(rowPx(120), 'enemy_bomb_depot', colX(6), H_ECONOMY),
  ground(rowPx(123), 'enemy_desert_shutter_bunker', colX(14), H_S1),
  hover(1_680, 'enemy_red_blimp', colX(10), H_ECONOMY, ENTRY_BLIMP_FX, { guaranteedDrop: 'power' }),
  flock(1_728, 'enemy_scout_fighter', 'sweep_right_wave', 4, 16, X_STEP_LEFT, H_S1, { formationId: 4, ...SQUADRON }),
  groundColumn(rowPx(133), 'enemy_light_tank', 2, 24, colX(4), 2_000, H_S1),
  ground(rowPx(138), 'enemy_aa_turret', colX(14), H_S1),
  ground(rowPx(143), 'enemy_heavy_tank', colX(6), H_S1),
  flock(1_968, 'enemy_mirage_ace', 'uturn_center_left', 2, 16, X_STEP_LEFT, H_S1),
  // Mid-stage module crate carrier (~50% scroll) over the desert scrublands.
  hover(2_048, 'enemy_retrofit_zeppelin', colX(10), H_ECONOMY, ENTRY_ZEPPELIN_FX, { guaranteedDrop: 'retrofit_crate' }),
  ground(rowPx(154), 'enemy_fuel_depot', colX(5), H_ECONOMY),
  groundColumn(rowPx(158), 'enemy_light_tank', 2, 24, colX(14), -2_000, H_S1),
  flock(2_240, 'enemy_scout_fighter', 's_curve_left', 2, 18, X_STEP_RIGHT, H_S1),
  // Stage 1 Mini-Boss #1: Heavy Olive Super-Tank (ROM `$40` @ 7000 bps, 57.0% scroll) — drops guaranteed Power.
  railMiniBoss(rowPx(168), 'enemy_classic_heavy_tank', colX(13), 10_000, { guaranteedDrop: 'power' }),
  ground(rowPx(174), 'enemy_aa_turret', colX(4), H_S1),
  flock(2_480, 'enemy_scout_fighter', 'sweep_left_wave', 4, 14, X_STEP_RIGHT, H_S1, { formationId: 5, ...SQUADRON }),
  ground(rowPx(181), 'enemy_desert_shutter_bunker', colX(14), H_S1),
  groundColumn(rowPx(186), 'enemy_light_tank', 2, 24, colX(4), 1_000, H_S1),
  // Desert outpost hangar #2 on fortress pad (r192, cols 2..4 all pad 16; 1_472 px after hangar #1).
  ground(rowPx(192), 'enemy_destructible_hangar', colX(3), H_S1),
  flock(2_768, 'enemy_flank_interceptor', 'pincer_dive_right', 2, 40, X_STEP_RIGHT, H_S1, { coopOnly: true }),
  ground(rowPx(198), 'enemy_heavy_tank', colX(14), H_S1),
  flock(2_864, 'enemy_dune_skimmer', 'uturn_right_high', 2, 16, X_STEP_LEFT, H_S1),
  ground(rowPx(204), 'enemy_aa_turret', colX(6), H_S1),
  ground(rowPx(209), 'enemy_fuel_depot', colX(15), H_ECONOMY),
  // Power Carrier #3 (~75% scroll) + mirror pincer squadron #6.
  hover(3_072, 'enemy_red_blimp', colX(8), H_ECONOMY, ENTRY_BLIMP_FX, { guaranteedDrop: 'power' }),
  groundColumn(rowPx(217), 'enemy_infantry_squad', 2, 16, colX(9), 500, H_S1),
  flock(3_184, 'enemy_flank_interceptor', 'pincer_left_to_right', 2, 16, -1_024, H_S1, { formationId: 6, ...SQUADRON }),
  flock(3_184, 'enemy_flank_interceptor', 'pincer_right_to_left', 2, 16, 1_024, H_S1, { formationId: 6, ...SQUADRON }),
  ground(rowPx(225), 'enemy_rocket_battery', colX(14), H_S1),
  hover(3_312, 'enemy_missile_corvette', colX(10), H_S1, ENTRY_CORVETTE_FX),
  groundColumn(rowPx(233), 'enemy_light_tank', 2, 24, colX(13), -2_000, H_S1),
  // Stage 1 Mini-Boss #2: Heavy Olive Super-Tank (ROM `$40` @ 2333 bps, 85.5% scroll) — wide desert flats, ~10 s to clear.
  railMiniBoss(rowPx(241), 'enemy_classic_heavy_tank', colX(5), 11_000, { guaranteedDrop: 'medal_cache' }),
  ground(rowPx(247), 'enemy_aa_turret', colX(15), H_S1),
  flock(3_648, 'enemy_scout_fighter', 'ace_loop_ccw', 3, 16, X_STEP_LEFT, H_S1, { minThreatRank: 1 }),
  ground(rowPx(252), 'enemy_heavy_tank', colX(12), H_S1),
  flock(3_760, 'enemy_scout_fighter', 'sweep_right_wave', 4, 16, X_STEP_LEFT, H_S1, { formationId: 7, ...SQUADRON }),
  groundColumn(3_872, 'enemy_light_tank', 2, 20, colX(6), 3_000, H_S1),
  flock(3_968, 'enemy_scout_fighter', 'dive_hook_left', 2, 14, X_STEP_RIGHT, H_S1),
];

export const CLASSIC_STAGE_1: SectorDef<'classic_s1'> = {
  id: 'classic_s1',
  index: 0,
  actIndex: 1,
  trackId: 'bgm_classic_s1',
  bossTrackId: 'bgm_classic_s1',
  techTier: 1,
  bossId: null,
  clearNoHitBonusScore: 10,
  clearXpReward: 120,
  takeoffIntro: {
    totalTicks: 180,
    scrollStartTick: 70,
    liftoffStartTick: 78,
    liftoffEndTick: 128,
    startYFx: 356 * 256,
    endYFx: 272 * 256,
  },
  segments: [scrollMap(classicStageTotalScrollPx('classic_s1'), S1_EVENTS)],
  tilemap: CLASSIC_TILEMAPS.classic_s1 as SectorTilemapDef,
  displayName: 'AIRBASE ASSAULT',
  actLabel: 'CLASSIC // STAGE 01',
};

/* ------------------------------------------------------------------ */
/* Stage 2 — SWAMP & HARBOR BASE (`classic_s2`, 256 rows = 4_096 px)   */
/* ------------------------------------------------------------------ */
/*
 * Corridors (see `CLASSIC_LANDMARK_CORRIDORS.classic_s2`):
 *   r22..95   Swamp grassland & diagonal forest belts (100% solid land; tarmac pad r24..29 c13..18)
 *   r100..162 Open ocean crossing (strictly water; avoids tiny rock islets r120 c19, r125 c13..14, r127..128 c11, r160 c0)
 *   r168..219 Grassland & concrete harbor base (100% solid land; apron pads r198..219)
 *   r220..232 Concrete harbor pier (solid concrete c4..14, water edges c0 & c15..19)
 *   r234..247 Concrete harbor staging plaza (100% solid land)
 *   r251..252 Harbor basin canal (100% water) · r253..255 Final harbor quay (solid land c4..17)
 */
const S2_EVENTS: readonly ScrollSpawnEventDef[] = [
  // Opening swamp grassland tank push + cross-screen scout squadrons (v0.8 R2: row 24 clears light-tank lead-in).
  flock(24, 'enemy_scout_fighter', 'sweep_left_wave', 4, 14, X_STEP_RIGHT, H_S2, { formationId: 1, ...SQUADRON }),
  groundColumn(rowPx(24), 'enemy_light_tank', 2, 24, colX(5), 2_000, H_S2),
  // Swamp tarmac outpost hangar #1 (r27, cols 15..17 all TARMAC 9).
  ground(rowPx(27), 'enemy_destructible_hangar', colX(16), H_S2),
  groundColumn(rowPx(32), 'enemy_infantry_squad', 2, 16, colX(6), 500, H_S2),
  flock(192, 'enemy_scout_fighter', 'sweep_right_wave', 4, 16, X_STEP_LEFT, H_S2, { formationId: 2, ...SQUADRON }),
  ground(rowPx(38), 'enemy_aa_turret', colX(14), H_S2),
  groundColumn(rowPx(43), 'enemy_light_tank', 2, 24, colX(4), 2_000, H_S2),
  ground(rowPx(49), 'enemy_desert_shutter_bunker', colX(14), H_S2),
  flock(480, 'enemy_flank_interceptor', 'pincer_left_to_right', 2, 40, -2_560, H_S2, { coopOnly: true }),
  ground(rowPx(54), 'enemy_fuel_depot', colX(5), H_ECONOMY),
  ground(rowPx(59), 'enemy_heavy_tank', colX(13), H_S2),
  hover(656, 'enemy_red_blimp', colX(6), H_ECONOMY, ENTRY_BLIMP_FX, { guaranteedDrop: 'power' }),
  flock(688, 'enemy_dune_skimmer', 's_curve_right', 2, 18, X_STEP_LEFT, H_S2),
  ground(rowPx(68), 'enemy_rocket_battery', colX(5), H_S2),
  ground(rowPx(73), 'enemy_desert_convoy', colX(10), H_ECONOMY),
  flock(848, 'enemy_scout_fighter', 'sweep_right_wave', 4, 16, X_STEP_LEFT, H_S2, { formationId: 3, ...SQUADRON }),
  groundColumn(rowPx(79), 'enemy_light_tank', 2, 24, colX(14), -2_000, H_S2),
  ground(rowPx(85), 'enemy_aa_turret', colX(5), H_S2),
  ground(rowPx(90), 'enemy_heavy_tank', colX(12), H_S2),
  flock(1_136, 'enemy_mirage_ace', 'uturn_center_left', 2, 16, X_STEP_LEFT, H_S2),
  // Open Ocean Crossing (rows 101..159): gunboats, destroyers & twin-turret heavy cruiser STRICTLY on water!
  seaColumn(rowPx(103), 'enemy_gunboat', 2, 24, colX(5), 2_000, H_S2),
  flock(1_360, 'enemy_dune_skimmer', 'uturn_right_high', 3, 16, X_STEP_LEFT, H_S2, { minThreatRank: 1 }),
  sea(rowPx(110), 'enemy_destroyer', colX(13), H_S2),
  seaColumn(rowPx(115), 'enemy_gunboat', 2, 24, colX(6), 0, H_S2),
  flock(1_552, 'enemy_scout_fighter', 'sweep_left_wave', 4, 14, X_STEP_RIGHT, H_S2, { formationId: 4, ...SQUADRON }),
  seaColumn(rowPx(123), 'enemy_gunboat', 2, 24, colX(4), 1_000, H_S2),
  flock(1_680, 'enemy_scout_fighter', 'dive_hook_right', 2, 14, X_STEP_LEFT, H_S2),
  sea(rowPx(131), 'enemy_destroyer', colX(6), H_S2),
  // Twin-turret Heavy Cruiser patrolling the ocean lane (r136, cols 8..10 all deep water).
  sea(rowPx(136), 'enemy_heavy_cruiser', colX(9), H_S2, { linkedTurrets: CRUISER_TURRETS }),
  hover(1_888, 'enemy_red_blimp', colX(14), H_ECONOMY, ENTRY_BLIMP_FX, { guaranteedDrop: 'power' }),
  flock(1_920, 'enemy_flank_interceptor', 'pincer_dive_left', 2, 16, X_STEP_LEFT, H_S2),
  seaColumn(rowPx(145), 'enemy_gunboat', 2, 24, colX(14), -1_000, H_S2),
  sea(rowPx(151), 'enemy_destroyer', colX(5), H_S2),
  // Mid-stage Armored Zeppelin (~52% scroll) crossing the harbor sea wall. v0.9 g1: drops a medal cache, not a
  // Module crate (Classic crate Modules: C1 / C5 / C6 / C8 → 8 Modules per run).
  hover(2_128, 'enemy_retrofit_zeppelin', colX(10), H_ECONOMY, ENTRY_ZEPPELIN_FX, { guaranteedDrop: 'medal_cache' }),
  seaColumn(rowPx(156), 'enemy_gunboat', 2, 24, colX(12), -1_000, H_S2),
  flock(2_240, 'enemy_scout_fighter', 'rear_climb_right', 2, 20, 0, H_S2, { coopOnly: true }),
  flock(2_256, 'enemy_dune_skimmer', 's_curve_left', 2, 18, X_STEP_RIGHT, H_S2),
  // Grassland & Concrete Harbor Base (rows 168..250): landships, hangars, bunkers, tanks.
  ground(rowPx(170), 'enemy_aa_turret', colX(5), H_S2),
  flock(2_416, 'enemy_scout_fighter', 'sweep_right_wave', 4, 16, X_STEP_LEFT, H_S2, { formationId: 5, ...SQUADRON }),
  groundColumn(rowPx(176), 'enemy_light_tank', 2, 24, colX(14), -2_000, H_S2),
  ground(rowPx(182), 'enemy_desert_shutter_bunker', colX(5), H_S2),
  ground(rowPx(188), 'enemy_fuel_depot', colX(14), H_ECONOMY),
  ground(rowPx(193), 'enemy_heavy_tank', colX(6), H_S2),
  // S2 Elite Mini-Boss: Harbor Command Gunship (67.6% scroll, par TTK <= 12 s at Lv 3 Spread).
  hover(2_768, 'enemy_heavy_gunship', colX(9), 30_000, ENTRY_GUNSHIP_FX, { isMiniBoss: true, guaranteedDrop: 'medal_cache' }),
  // Twin-turret Siege Landship holding the concrete harbor apron (r198, cols 8..10 all TARMAC 9).
  ground(rowPx(198), 'enemy_heavy_landship', colX(9), H_S2, { linkedTurrets: LANDSHIP_TURRETS }),
  flock(2_864, 'enemy_super_bomber', 'bomber_cruise_sweep', 1, 0, 0, H_S2),
  // Harbor base hangar #2 (r204, cols 6..8 all TARMAC 9; 2_832 px after hangar #1).
  ground(rowPx(204), 'enemy_destructible_hangar', colX(7), H_S2),
  flock(2_976, 'enemy_flank_interceptor', 'pincer_left_to_right', 2, 16, -1_024, H_S2, { formationId: 6, ...SQUADRON }),
  flock(2_976, 'enemy_flank_interceptor', 'pincer_right_to_left', 2, 16, 1_024, H_S2, { formationId: 6, ...SQUADRON }),
  ground(rowPx(212), 'enemy_rocket_battery', colX(14), H_S2),
  hover(3_112, 'enemy_red_blimp', colX(7), H_ECONOMY, ENTRY_BLIMP_FX, { guaranteedDrop: 'power' }),
  // Pier section (r220..232): stay strictly on central concrete pier cols 4..14 across full rightward tank roll!
  ground(rowPx(220), 'enemy_aa_turret', colX(7), H_S2),
  groundColumn(rowPx(225), 'enemy_light_tank', 2, 20, colX(4), 1_000, H_S2),
  ground(rowPx(230), 'enemy_heavy_tank', colX(8), H_S2),
  // Concrete harbor plaza (r234..247) & final approach into Iron Gantry Crawler (`boss_c2_gantry`).
  ground(rowPx(236), 'enemy_desert_shutter_bunker', colX(14), H_S2),
  flock(3_472, 'enemy_mirage_ace', 'uturn_center_right', 3, 16, X_STEP_RIGHT, H_S2, { minThreatRank: 1 }),
  ground(rowPx(242), 'enemy_fuel_depot', colX(5), H_ECONOMY),
  groundColumn(rowPx(245), 'enemy_infantry_squad', 2, 14, colX(10), 500, H_S2),
  flock(3_600, 'enemy_scout_fighter', 'sweep_left_wave', 4, 14, X_STEP_RIGHT, H_S2, { formationId: 7, ...SQUADRON }),
  // East-West canal water (r251..252, full-width open water cols 0..19) guarded by a gunboat pair sailing east along the canal (`scroll_ground` keeps zero N-S drift inside the 2-tile canal), then final concrete quay rearguard.
  ground(rowPx(251), 'enemy_gunboat', colX(6), H_S2),
  ground(rowPx(252), 'enemy_gunboat', colX(14), H_S2),
  ground(rowPx(255), 'enemy_aa_turret', colX(9), H_S2),
  flock(3_824, 'enemy_flank_interceptor', 'pincer_left_to_right', 2, 18, X_STEP_LEFT, H_S2),
  groundColumn(3_920, 'enemy_light_tank', 2, 16, colX(6), 2_000, H_S2),
  flock(3_984, 'enemy_scout_fighter', 'dive_hook_left', 2, 14, X_STEP_RIGHT, H_S2),
];

export const CLASSIC_STAGE_2: SectorDef<'classic_s2'> = {
  id: 'classic_s2',
  index: 1,
  actIndex: 1,
  trackId: 'bgm_classic_s2',
  bossTrackId: 'bgm_classic_s2',
  techTier: 1,
  bossId: 'boss_c2_gantry',
  /** v0.7 Phase 4B (post-rebuilt Classic bosses): effective Refit boss HP `7_902.72` (monotonic C2 → C10; 540-cell `(15, 70) s` envelope). */
  bossHpMultBps: 7_840,
  clearNoHitBonusScore: 10,
  clearXpReward: 140,
  segments: [
    scrollMap(classicStageTotalScrollPx('classic_s2'), S2_EVENTS),
    { kind: 'boss', index: 1, bossId: 'boss_c2_gantry', entryTicks: 120 },
  ],
  tilemap: CLASSIC_TILEMAPS.classic_s2 as SectorTilemapDef,
  displayName: 'SWAMP & HARBOR BASE',
  actLabel: 'CLASSIC // STAGE 02',
};

/* ------------------------------------------------------------------ */
/* Stage 3 — AZURE ARCHIPELAGO (`classic_s3`, 272 rows = 4_352 px)     */
/* ------------------------------------------------------------------ */
/*
 * Corridors (see `CLASSIC_LANDMARK_CORRIDORS.classic_s3`):
 *   r22..126  Open ocean armada (100% water across all 20 cols)
 *   r136..156 Diagonal Beach & Jungle Island 1 (solid land; r136..137, r139, r147, r151, r153..156 are 100% land)
 *   r157..162 Inter-island strait (100% water across all 20 cols)
 *   r169..181 Diagonal Beach & Jungle Island 2 (solid land; r169, r172, r174..175, r178, r180..181 are 100% land)
 *   r182..271 Open-ocean battleship engagement (100% water across all 20 cols)
 */
const S3_EVENTS: readonly ScrollSpawnEventDef[] = [
  // Open Ocean Armada 1 (r22..126): gunboats, destroyers, sea convoy, heavy cruiser #1 & carrier aces (v0.8 R2: row 25 clears gunboat lead-in).
  flock(24, 'enemy_scout_fighter', 'sweep_right_wave', 4, 16, X_STEP_LEFT, H_S3, { formationId: 1, ...SQUADRON }),
  seaColumn(rowPx(25), 'enemy_gunboat', 2, 24, colX(6), 2_000, H_S3),
  seaColumn(rowPx(30), 'enemy_gunboat', 2, 24, colX(13), -1_500, H_S3),
  flock(176, 'enemy_scout_fighter', 'sweep_left_wave', 4, 14, X_STEP_RIGHT, H_S3, { formationId: 2, ...SQUADRON }),
  sea(rowPx(37), 'enemy_destroyer', colX(10), H_S3),
  flock(288, 'enemy_torpedo_bomber', 'bomber_cruise_sweep', 1, 0, 0, H_S3),
  seaColumn(rowPx(44), 'enemy_gunboat', 2, 24, colX(5), 1_500, H_S3),
  flock(416, 'enemy_flank_interceptor', 'pincer_left_to_right', 2, 40, -2_560, H_S3, { coopOnly: true }),
  sea(rowPx(51), 'enemy_destroyer', colX(14), H_S3),
  flock(512, 'enemy_carrier_ace', 'uturn_center_left', 2, 16, X_STEP_LEFT, H_S3),
  seaColumn(rowPx(58), 'enemy_gunboat', 2, 24, colX(8), 2_000, H_S3),
  sea(rowPx(63), 'enemy_sea_convoy', colX(10), H_ECONOMY),
  hover(696, 'enemy_red_blimp', colX(6), H_ECONOMY, ENTRY_BLIMP_FX, { guaranteedDrop: 'power' }),
  flock(752, 'enemy_scout_fighter', 's_curve_right', 2, 18, X_STEP_LEFT, H_S3),
  seaColumn(rowPx(73), 'enemy_gunboat', 2, 24, colX(14), -2_000, H_S3),
  sea(rowPx(80), 'enemy_destroyer', colX(6), H_S3),
  flock(992, 'enemy_flank_interceptor', 'pincer_right_to_left', 3, 14, X_STEP_RIGHT, H_S3, { minThreatRank: 1 }),
  // Twin-turret Heavy Cruiser #1 leading the northern flotilla (r90, cols 8..10 all deep water).
  sea(rowPx(90), 'enemy_heavy_cruiser', colX(9), H_S3, { linkedTurrets: CRUISER_TURRETS }),
  flock(1_152, 'enemy_carrier_ace', 'uturn_center_right', 2, 16, X_STEP_RIGHT, H_S3),
  seaColumn(rowPx(98), 'enemy_gunboat', 2, 24, colX(4), 2_000, H_S3),
  sea(rowPx(105), 'enemy_destroyer', colX(14), H_S3),
  flock(1_392, 'enemy_scout_fighter', 'pincer_left_to_right', 2, 16, -1_024, H_S3, { formationId: 3, ...SQUADRON }),
  flock(1_392, 'enemy_scout_fighter', 'pincer_right_to_left', 2, 16, 1_024, H_S3, { formationId: 3, ...SQUADRON }),
  seaColumn(rowPx(113), 'enemy_gunboat', 2, 24, colX(10), 1_500, H_S3),
  flock(1_552, 'enemy_torpedo_bomber', 'bomber_pause_broadside', 1, 0, 0, H_S3),
  sea(rowPx(122), 'enemy_destroyer', colX(7), H_S3),
  flock(1_712, 'enemy_carrier_ace', 's_curve_left', 2, 18, X_STEP_RIGHT, H_S3),
  // Diagonal Beach & Jungle Island 1 (r136..156): coastal batteries, bunkers, turrets, fuel & Bomb Depot on solid land!
  ground(rowPx(136), 'enemy_coastal_battery', colX(5), H_S3),
  ground(rowPx(137), 'enemy_aa_turret', colX(14), H_S3),
  ground(rowPx(139), 'enemy_bomb_depot', colX(7), H_ECONOMY),
  flock(1_904, 'enemy_scout_fighter', 'sweep_right_wave', 4, 16, X_STEP_LEFT, H_S3, { formationId: 4, ...SQUADRON }),
  ground(rowPx(147), 'enemy_shutter_bunker', colX(13), H_S3),
  hover(2_002, 'enemy_red_blimp', colX(10), H_ECONOMY, ENTRY_BLIMP_FX, { guaranteedDrop: 'power' }),
  ground(rowPx(151), 'enemy_fuel_depot', colX(4), H_ECONOMY),
  ground(rowPx(153), 'enemy_coastal_battery', colX(15), H_S3),
  ground(rowPx(155), 'enemy_heavy_tank', colX(8), H_S3),
  // Inter-island strait (r157..162): strictly water gunboat & destroyer ambush (r159 keeps `sea_drift` clear of r156 shore).
  sea(rowPx(159), 'enemy_gunboat', colX(5), H_S3),
  sea(rowPx(160), 'enemy_destroyer', colX(13), H_S3),
  flock(2_256, 'enemy_scout_fighter', 'sweep_left_wave', 4, 14, X_STEP_RIGHT, H_S3, { formationId: 5, ...SQUADRON }),
  // Diagonal Beach & Jungle Island 2 (r169..181): fortified coastal batteries, AA turrets & fuel depot on solid land.
  ground(rowPx(169), 'enemy_coastal_battery', colX(6), H_S3),
  ground(rowPx(172), 'enemy_aa_turret', colX(14), H_S3),
  ground(rowPx(174), 'enemy_fuel_depot', colX(15), H_ECONOMY),
  ground(rowPx(175), 'enemy_heavy_tank', colX(5), H_S3),
  ground(rowPx(178), 'enemy_shutter_bunker', colX(11), H_S3),
  ground(rowPx(180), 'enemy_coastal_battery', colX(16), H_S3),
  // Open-Ocean Battleship Engagement (r182..271, 100% water): cruiser #2, destroyers, gunboats & Mini-Boss.
  seaColumn(rowPx(185), 'enemy_gunboat', 2, 24, colX(6), 2_000, H_S3),
  flock(2_688, 'enemy_scout_fighter', 'rear_climb_left', 2, 20, 0, H_S3, { coopOnly: true }),
  sea(rowPx(192), 'enemy_sea_convoy', colX(11), H_ECONOMY),
  sea(rowPx(198), 'enemy_destroyer', colX(5), H_S3),
  flock(2_896, 'enemy_torpedo_bomber', 'bomber_pause_broadside', 1, 0, 0, H_S3),
  // S3 Elite Mini-Boss: Azure Fleet Gunship (68.8% scroll, par TTK <= 12 s at Lv 3 Spread).
  hover(2_992, 'enemy_heavy_gunship', colX(9), 38_000, ENTRY_GUNSHIP_FX, { isMiniBoss: true, guaranteedDrop: 'medal_cache' }),
  flock(3_088, 'enemy_flank_interceptor', 'pincer_left_to_right', 2, 16, -1_024, H_S3, { formationId: 6, ...SQUADRON }),
  flock(3_088, 'enemy_flank_interceptor', 'pincer_right_to_left', 2, 16, 1_024, H_S3, { formationId: 6, ...SQUADRON }),
  seaColumn(rowPx(218), 'enemy_gunboat', 2, 24, colX(14), -2_000, H_S3),
  // Twin-turret Heavy Cruiser #2 escorting the dreadnought approach (r225, cols 9..11 all deep water).
  sea(rowPx(225), 'enemy_heavy_cruiser', colX(10), H_S3, { linkedTurrets: CRUISER_TURRETS }),
  hover(3_308, 'enemy_red_blimp', colX(7), H_ECONOMY, ENTRY_BLIMP_FX, { guaranteedDrop: 'power' }),
  flock(3_360, 'enemy_scout_fighter', 'dive_hook_left', 2, 14, X_STEP_RIGHT, H_S3),
  seaColumn(rowPx(236), 'enemy_gunboat', 2, 24, colX(5), 2_000, H_S3),
  sea(rowPx(243), 'enemy_destroyer', colX(13), H_S3),
  flock(3_600, 'enemy_scout_fighter', 'sweep_right_wave', 4, 16, X_STEP_LEFT, H_S3, { formationId: 7, ...SQUADRON }),
  seaColumn(rowPx(251), 'enemy_gunboat', 2, 24, colX(8), 2_000, H_S3),
  flock(3_760, 'enemy_carrier_ace', 'uturn_center_left', 3, 16, X_STEP_LEFT, H_S3, { minThreatRank: 1 }),
  sea(rowPx(260), 'enemy_destroyer', colX(6), H_S3),
  seaColumn(rowPx(267), 'enemy_gunboat', 2, 24, colX(13), -2_000, H_S3),
  flock(4_016, 'enemy_flank_interceptor', 'pincer_right_to_left', 2, 18, X_STEP_RIGHT, H_S3),
  sea(4_112, 'enemy_destroyer', colX(10), H_S3),
  seaColumn(4_192, 'enemy_gunboat', 2, 24, colX(5), 3_000, H_S3),
  flock(4_240, 'enemy_scout_fighter', 'sweep_left_low', 2, 16, X_STEP_LEFT, H_S3),
];

export const CLASSIC_STAGE_3: SectorDef<'classic_s3'> = {
  id: 'classic_s3',
  index: 2,
  actIndex: 1,
  trackId: 'bgm_classic_s3',
  bossTrackId: 'bgm_classic_s3',
  techTier: 1,
  bossId: 'boss_c3_battleship',
  /** v0.9 c1 (was 14_500 on main): effective Refit boss HP `8_892.48`, monotonic C2 → C10; `average` human-bot Fire Shark fights ~39 s. */
  bossHpMultBps: 15_700,
  clearNoHitBonusScore: 10,
  clearXpReward: 160,
  segments: [
    scrollMap(classicStageTotalScrollPx('classic_s3'), S3_EVENTS),
    { kind: 'boss', index: 1, bossId: 'boss_c3_battleship', entryTicks: 120 },
  ],
  tilemap: CLASSIC_TILEMAPS.classic_s3 as SectorTilemapDef,
  displayName: 'AZURE ARCHIPELAGO',
  actLabel: 'CLASSIC // STAGE 03',
};

/* ------------------------------------------------------------------ */
/* Stage 4 — CHASM & RAIL YARDS (`classic_s4`, 272 rows = 4_352 px)    */
/* ------------------------------------------------------------------ */
/*
 * Corridors (see `CLASSIC_LANDMARK_CORRIDORS.classic_s4`):
 *   r22..73   Chasm canyon over sand & scrub (100% solid land; authentic dense air-interceptor gauntlet)
 *   r74..191  Countryside & outer rail yards (100% solid land; fortress pads r74..84 & r131..159)
 *   r192..265 Armored railway marshalling yards & bunkers (100% solid land; pads r204..220 & r264..265)
 *   r266..271 Rail Yard 2 (solid land cols 0..9; shallow water edge cols 10..19 — keep all ground spawns in cols 2..8!)
 */
const S4_EVENTS: readonly ScrollSpawnEventDef[] = [
  // Chasm Canyon Air Gauntlet (r22..73): authentic Stage 4 cross-canyon interceptors, minelayers & canyon rim guns.
  flock(16, 'enemy_scout_fighter', 'pincer_left_to_right', 2, 16, -1_024, H_S4, { formationId: 1, ...SQUADRON }),
  flock(16, 'enemy_scout_fighter', 'pincer_right_to_left', 2, 16, 1_024, H_S4, { formationId: 1, ...SQUADRON }),
  ground(rowPx(26), 'enemy_aa_turret', colX(5), H_S4),
  flock(112, 'enemy_foundry_interceptor', 'sweep_left_wave', 4, 14, X_STEP_RIGHT, H_S4, { formationId: 2, ...SQUADRON }),
  groundColumn(rowPx(32), 'enemy_light_tank', 2, 24, colX(14), -2_000, H_S4),
  flock(224, 'enemy_slag_minelayer', 'bomber_cruise_sweep', 1, 0, 0, H_S4),
  ground(rowPx(40), 'enemy_aa_turret', colX(15), H_S4),
  flock(336, 'enemy_foundry_interceptor', 's_curve_right', 2, 18, X_STEP_LEFT, H_S4),
  flock(400, 'enemy_flank_interceptor', 'pincer_left_to_right', 2, 40, -2_560, H_S4, { coopOnly: true }),
  ground(rowPx(49), 'enemy_shutter_bunker', colX(6), H_S4),
  flock(496, 'enemy_scout_fighter', 'dive_hook_right', 2, 14, X_STEP_LEFT, H_S4),
  groundColumn(rowPx(57), 'enemy_light_tank', 2, 24, colX(4), 2_000, H_S4),
  flock(624, 'enemy_slag_minelayer', 'bomber_pause_broadside', 1, 0, 0, H_S4),
  hover(696, 'enemy_red_blimp', colX(6), H_ECONOMY, ENTRY_BLIMP_FX, { guaranteedDrop: 'power' }),
  ground(rowPx(70), 'enemy_aa_turret', colX(14), H_S4),
  // Outer Rail Yards (r74..191): rail locomotives, flak cars, cannon cars, heavy crawlers, bunkers & hangar #1.
  ground(rowPx(78), 'enemy_destructible_hangar', colX(10), H_S4),
  railColumn(rowPx(84), 'enemy_rail_flak_car', 2, 20, colX(8), 1_000, H_S4),
  flock(1_040, 'enemy_foundry_interceptor', 'pincer_right_to_left', 3, 14, X_STEP_RIGHT, H_S4, { minThreatRank: 1 }),
  rail(rowPx(91), 'enemy_rail_cannon_car', colX(10), H_S4),
  ground(rowPx(97), 'enemy_heavy_crawler', colX(4), H_S4),
  flock(1_248, 'enemy_scout_fighter', 'sweep_right_wave', 4, 16, X_STEP_LEFT, H_S4, { formationId: 3, ...SQUADRON }),
  ground(rowPx(104), 'enemy_fuel_depot', colX(15), H_ECONOMY),
  rail(rowPx(110), 'enemy_rail_locomotive', colX(9), H_S4),
  flock(1_456, 'enemy_slag_minelayer', 'bomber_cruise_sweep', 1, 0, 0, H_S4),
  ground(rowPx(117), 'enemy_shutter_bunker', colX(5), H_S4),
  railColumn(rowPx(123), 'enemy_rail_flak_car', 2, 20, colX(13), -1_000, H_S4),
  // Twin-turret Siege Landship holding the central fortress pad (r132, cols 5..7 all fortress pad 16).
  ground(rowPx(132), 'enemy_heavy_landship', colX(6), H_S4, { linkedTurrets: LANDSHIP_TURRETS }),
  flock(1_808, 'enemy_scout_fighter', 'dive_hook_left', 2, 14, X_STEP_RIGHT, H_S4),
  rail(rowPx(140), 'enemy_rail_cannon_car', colX(10), H_S4),
  ground(rowPx(146), 'enemy_heavy_tank', colX(14), H_S4),
  hover(2_002, 'enemy_red_blimp', colX(9), H_ECONOMY, ENTRY_BLIMP_FX, { guaranteedDrop: 'power' }),
  flock(2_048, 'enemy_foundry_interceptor', 'sweep_left_wave', 4, 14, X_STEP_RIGHT, H_S4, { formationId: 4, ...SQUADRON }),
  ground(rowPx(156), 'enemy_fuel_depot', colX(4), H_ECONOMY),
  rail(rowPx(162), 'enemy_rail_locomotive', colX(10), H_S4),
  flock(2_288, 'enemy_flank_interceptor', 'uturn_right_high', 2, 16, X_STEP_LEFT, H_S4),
  ground(rowPx(169), 'enemy_heavy_crawler', colX(15), H_S4),
  groundColumn(rowPx(175), 'enemy_light_tank', 2, 24, colX(5), 2_000, H_S4),
  flock(2_512, 'enemy_super_bomber', 'bomber_cruise_sweep', 1, 0, 0, H_S4),
  ground(rowPx(184), 'enemy_shutter_bunker', colX(14), H_S4),
  // Armored Rail Marshalling Yards (r192..271): hangar #2, Mini-Boss, heavy rail assault -> Rail Dome Boss!
  railColumn(rowPx(192), 'enemy_rail_flak_car', 2, 20, colX(8), 1_000, H_S4),
  flock(2_768, 'enemy_scout_fighter', 'rear_climb_right', 2, 20, 0, H_S4, { coopOnly: true }),
  ground(rowPx(199), 'enemy_aa_turret', colX(15), H_S4),
  // Rail yard hangar #2 on fortress pad (r204, cols 4..6 all pad 16; 2_016 px after hangar #1).
  ground(rowPx(204), 'enemy_destructible_hangar', colX(5), H_S4),
  // S4 Elite Mini-Boss: Iron Yard Gunship (68.0% scroll, par TTK <= 12 s at Lv 4 Spread).
  hover(2_960, 'enemy_heavy_gunship', colX(10), 38_000, ENTRY_GUNSHIP_FX, { isMiniBoss: true, guaranteedDrop: 'medal_cache' }),
  rail(rowPx(211), 'enemy_rail_locomotive', colX(10), H_S4),
  flock(3_056, 'enemy_scout_fighter', 'sweep_right_wave', 4, 16, X_STEP_LEFT, H_S4, { formationId: 5, ...SQUADRON }),
  ground(rowPx(218), 'enemy_heavy_crawler', colX(4), H_S4),
  ground(rowPx(224), 'enemy_shutter_bunker', colX(14), H_S4),
  hover(3_308, 'enemy_red_blimp', colX(7), H_ECONOMY, ENTRY_BLIMP_FX, { guaranteedDrop: 'power' }),
  ground(rowPx(232), 'enemy_fuel_depot', colX(15), H_ECONOMY),
  rail(rowPx(238), 'enemy_rail_cannon_car', colX(9), H_S4),
  flock(3_536, 'enemy_flank_interceptor', 'pincer_left_to_right', 2, 16, -1_024, H_S4, { formationId: 6, ...SQUADRON }),
  flock(3_536, 'enemy_flank_interceptor', 'pincer_right_to_left', 2, 16, 1_024, H_S4, { formationId: 6, ...SQUADRON }),
  groundColumn(rowPx(246), 'enemy_light_tank', 2, 24, colX(5), 2_000, H_S4),
  ground(rowPx(253), 'enemy_heavy_crawler', colX(14), H_S4),
  flock(3_792, 'enemy_foundry_interceptor', 'uturn_center_right', 2, 16, X_STEP_RIGHT, H_S4),
  rail(rowPx(260), 'enemy_rail_flak_car', colX(8), H_S4),
  flock(3_904, 'enemy_scout_fighter', 'ace_loop_cw', 3, 16, X_STEP_RIGHT, H_S4, { minThreatRank: 1 }),
  // Rows 266..271: keep all ground spawns strictly on Rail Yard 2 solid land across full rightward tank roll!
  ground(rowPx(266), 'enemy_heavy_tank', colX(3), H_S4),
  ground(rowPx(270), 'enemy_aa_turret', colX(4), H_S4),
  flock(4_064, 'enemy_scout_fighter', 'pincer_dive_right', 2, 16, X_STEP_RIGHT, H_S4),
  groundColumn(4_144, 'enemy_light_tank', 2, 18, colX(2), 1_000, H_S4),
  flock(4_224, 'enemy_scout_fighter', 'dive_hook_right', 4, 14, X_STEP_LEFT, H_S4, { formationId: 7, ...SQUADRON }),
];

export const CLASSIC_STAGE_4: SectorDef<'classic_s4'> = {
  id: 'classic_s4',
  index: 3,
  actIndex: 1,
  trackId: 'bgm_classic_s4',
  bossTrackId: 'bgm_classic_s4',
  techTier: 1,
  bossId: 'boss_c4_rail_dome',
  /** v0.9 c1 (was 6_800 on main; 8_000 at the v0.9 b1 interim): effective Refit boss HP `13_843.2`, monotonic C2 → C10; `average` human-bot Fire Shark fights ~39 s. */
  bossHpMultBps: 10_300,
  clearNoHitBonusScore: 10,
  clearXpReward: 180,
  segments: [
    scrollMap(classicStageTotalScrollPx('classic_s4'), S4_EVENTS),
    { kind: 'boss', index: 1, bossId: 'boss_c4_rail_dome', entryTicks: 120 },
  ],
  tilemap: CLASSIC_TILEMAPS.classic_s4 as SectorTilemapDef,
  displayName: 'CHASM & RAIL YARDS',
  actLabel: 'CLASSIC // STAGE 04',
};

/* ------------------------------------------------------------------ */
/* Stage 5 — OLIVE MILITARY COMPLEX (`classic_s5`, 272 rows = 4_352)   */
/* ------------------------------------------------------------------ */
/*
 * Corridors (see `CLASSIC_LANDMARK_CORRIDORS.classic_s5`):
 *   r22..74   Outer concrete tarmac complex & grassland (100% solid land)
 *   r75..77   Moat Crossing #1: BRIDGE (7) cols 8..11 · moat water cols 0..7 & 12..19
 *   r78..85   Concrete island pad 1 (100% solid land) · r86..88 Moat canal (100% water)
 *   r89..95   Concrete island pad 2 (100% solid land) · r96..99 Moat canal (100% water)
 *   r100..105 Concrete embankment (100% solid land)
 *   r106..144 West moat harbor (WATER cols 0..9) + East concrete apron (SOLID LAND cols 10..19)
 *   r145..147 Moat Crossing #2: BRIDGE (7) cols 10..13 · moat water cols 0..9 & 14..19
 *   r148..271 Inner olive tarmac complex, chevron airstrip & girder gantry (100% solid land)
 */
const S5_EVENTS: readonly ScrollSpawnEventDef[] = [
  // Opening bomber & fighter raid over the outer olive concrete complex (authentic RE Stage 5 opening!; v0.8 R2: 31 clears bomber lead-in).
  flock(31, 'enemy_torpedo_bomber', 'bomber_cruise_sweep', 1, 0, 0, H_S5),
  flock(32, 'enemy_scout_fighter', 'sweep_right_wave', 4, 16, X_STEP_LEFT, H_S5, { formationId: 1, ...SQUADRON }),
  groundColumn(rowPx(28), 'enemy_light_tank', 2, 24, colX(4), 1_500, H_S5),
  ground(rowPx(34), 'enemy_aa_turret', colX(15), H_S5),
  flock(224, 'enemy_scout_fighter', 'sweep_left_wave', 4, 14, X_STEP_RIGHT, H_S5, { formationId: 2, ...SQUADRON }),
  groundColumn(rowPx(40), 'enemy_infantry_squad', 2, 16, colX(14), 500, H_S5),
  // Outer complex hangar #1 on olive tarmac apron (r44, cols 4..6 all TARMAC 9).
  ground(rowPx(44), 'enemy_destructible_hangar', colX(5), H_S5),
  flock(416, 'enemy_flank_interceptor', 'pincer_left_to_right', 2, 40, -2_560, H_S5, { coopOnly: true }),
  ground(rowPx(51), 'enemy_heavy_tank', colX(7), H_S5),
  ground(rowPx(57), 'enemy_fuel_depot', colX(15), H_ECONOMY),
  flock(608, 'enemy_carrier_ace', 'uturn_center_left', 2, 16, X_STEP_LEFT, H_S5),
  groundColumn(rowPx(64), 'enemy_light_tank', 2, 24, colX(4), 1_500, H_S5),
  hover(696, 'enemy_red_blimp', colX(9), H_ECONOMY, ENTRY_BLIMP_FX, { guaranteedDrop: 'power' }),
  ground(rowPx(71), 'enemy_coastal_battery', colX(15), H_S5),
  // Moat Crossing #1 (r75..77): destructible BRIDGE strictly on tile 7 (r76, cols 8..10 all BRIDGE)!
  ground(rowPx(76), 'enemy_destructible_bridge', colX(9), H_S5),
  ground(rowPx(80), 'enemy_aa_turret', colX(5), H_S5),
  ground(rowPx(83), 'enemy_heavy_tank', colX(14), H_S5),
  // Moat canal #1 (r86..88, 100% water): gunboat holding the moat (r88 keeps `sea_drift` clear of r85 land).
  sea(rowPx(88), 'enemy_gunboat', colX(6), H_S5),
  ground(rowPx(91), 'enemy_shutter_bunker', colX(13), H_S5),
  flock(1_136, 'enemy_flank_interceptor', 'pincer_right_to_left', 3, 14, X_STEP_RIGHT, H_S5, { minThreatRank: 1 }),
  // Moat canal #2 (r96..99, 100% water): destroyer guarding the inner lock.
  sea(rowPx(97), 'enemy_destroyer', colX(8), H_S5),
  ground(rowPx(102), 'enemy_aa_turret', colX(15), H_S5),
  // West Moat Harbor (r106..144, cols 0..9 WATER) + East Concrete Apron (cols 10..19 SOLID LAND)!
  seaColumn(rowPx(108), 'enemy_gunboat', 2, 24, colX(4), 0, H_S5),
  ground(rowPx(111), 'enemy_coastal_battery', colX(15), H_S5),
  flock(1_472, 'enemy_scout_fighter', 'pincer_left_to_right', 2, 16, -1_024, H_S5, { formationId: 3, ...SQUADRON }),
  flock(1_472, 'enemy_scout_fighter', 'pincer_right_to_left', 2, 16, 1_024, H_S5, { formationId: 3, ...SQUADRON }),
  ground(rowPx(116), 'enemy_supply_convoy_truck', colX(14), H_ECONOMY),
  // Twin-turret Heavy Cruiser patrolling the west moat channel (r122, cols 3..5 all WATER_DEEP).
  sea(rowPx(122), 'enemy_heavy_cruiser', colX(4), H_S5, { linkedTurrets: CRUISER_TURRETS }),
  ground(rowPx(126), 'enemy_heavy_tank', colX(14), H_S5),
  flock(1_712, 'enemy_torpedo_bomber', 'bomber_pause_broadside', 1, 0, 0, H_S5),
  seaColumn(rowPx(131), 'enemy_gunboat', 2, 24, colX(6), -1_000, H_S5),
  ground(rowPx(136), 'enemy_aa_turret', colX(15), H_S5),
  sea(rowPx(140), 'enemy_destroyer', colX(5), H_S5),
  ground(rowPx(142), 'enemy_fuel_depot', colX(16), H_ECONOMY),
  // Moat Crossing #2 (r145..147): destructible BRIDGE strictly on tile 7 (r146, cols 10..12 all BRIDGE)!
  ground(rowPx(146), 'enemy_destructible_bridge', colX(11), H_S5),
  hover(2_002, 'enemy_red_blimp', colX(8), H_ECONOMY, ENTRY_BLIMP_FX, { guaranteedDrop: 'power' }),
  // Inner Olive Complex & Chevron Airstrip (r148..271, 100% solid land): heavy bombers, landship & Mini-Boss!
  flock(2_064, 'enemy_scout_fighter', 'sweep_right_wave', 4, 16, X_STEP_LEFT, H_S5, { formationId: 4, ...SQUADRON }),
  groundColumn(rowPx(154), 'enemy_light_tank', 2, 24, colX(5), 2_000, H_S5),
  ground(rowPx(160), 'enemy_coastal_battery', colX(15), H_S5),
  // Mid-stage Armored Zeppelin (~52% scroll) drifting across the olive airstrip.
  hover(2_264, 'enemy_retrofit_zeppelin', colX(10), H_ECONOMY, ENTRY_ZEPPELIN_FX, { guaranteedDrop: 'retrofit_crate' }),
  // Inner complex hangar #2 on olive tarmac apron (r166, cols 11..13 all TARMAC 9; 1_952 px after hangar #1).
  ground(rowPx(166), 'enemy_destructible_hangar', colX(12), H_S5),
  flock(2_368, 'enemy_scout_fighter', 'sweep_left_wave', 4, 14, X_STEP_RIGHT, H_S5, { formationId: 5, ...SQUADRON }),
  // Twin-turret Siege Landship defending the inner tarmac (r174, cols 6..8 all TARMAC 9).
  ground(rowPx(174), 'enemy_heavy_landship', colX(7), H_S5, { linkedTurrets: LANDSHIP_TURRETS }),
  ground(rowPx(180), 'enemy_aa_turret', colX(15), H_S5),
  flock(2_608, 'enemy_scout_fighter', 'rear_climb_left', 2, 20, 0, H_S5, { coopOnly: true }),
  ground(rowPx(186), 'enemy_shutter_bunker', colX(5), H_S5),
  groundColumn(rowPx(192), 'enemy_light_tank', 2, 24, colX(14), -2_000, H_S5),
  flock(2_800, 'enemy_super_bomber', 'bomber_cruise_sweep', 1, 0, 0, H_S5),
  ground(rowPx(200), 'enemy_heavy_tank', colX(6), H_S5),
  // S5 Elite Mini-Boss: Complex Command Gunship (68.0% scroll, par TTK <= 12 s at Lv 4-5 Spread).
  hover(2_960, 'enemy_heavy_gunship', colX(10), 45_000, ENTRY_GUNSHIP_FX, { isMiniBoss: true, guaranteedDrop: 'medal_cache' }),
  flock(3_056, 'enemy_flank_interceptor', 'pincer_left_to_right', 2, 16, -1_024, H_S5, { formationId: 6, ...SQUADRON }),
  flock(3_056, 'enemy_flank_interceptor', 'pincer_right_to_left', 2, 16, 1_024, H_S5, { formationId: 6, ...SQUADRON }),
  ground(rowPx(216), 'enemy_coastal_battery', colX(15), H_S5),
  ground(rowPx(222), 'enemy_fuel_depot', colX(4), H_ECONOMY),
  hover(3_308, 'enemy_red_blimp', colX(7), H_ECONOMY, ENTRY_BLIMP_FX, { guaranteedDrop: 'power' }),
  groundColumn(rowPx(232), 'enemy_aa_turret', 2, 20, colX(5), 3_000, H_S5),
  flock(3_424, 'enemy_carrier_ace', 'uturn_center_right', 2, 16, X_STEP_RIGHT, H_S5),
  ground(rowPx(240), 'enemy_heavy_tank', colX(14), H_S5),
  flock(3_552, 'enemy_scout_fighter', 'sweep_right_wave', 4, 16, X_STEP_LEFT, H_S5, { formationId: 7, ...SQUADRON }),
  ground(rowPx(248), 'enemy_shutter_bunker', colX(6), H_S5),
  groundColumn(rowPx(255), 'enemy_light_tank', 2, 24, colX(14), -2_000, H_S5),
  flock(3_824, 'enemy_torpedo_bomber', 'bomber_cruise_sweep', 1, 0, 0, H_S5),
  flock(3_888, 'enemy_scout_fighter', 'ace_loop_ccw', 3, 16, X_STEP_LEFT, H_S5, { minThreatRank: 1 }),
  ground(rowPx(265), 'enemy_heavy_tank', colX(11), H_S5),
  ground(rowPx(270), 'enemy_coastal_battery', colX(5), H_S5),
  flock(4_064, 'enemy_flank_interceptor', 'pincer_left_to_right', 2, 18, X_STEP_LEFT, H_S5),
  groundColumn(4_144, 'enemy_infantry_squad', 3, 14, colX(12), -500, H_S5),
  flock(4_224, 'enemy_scout_fighter', 'dive_hook_right', 2, 14, X_STEP_LEFT, H_S5),
];

export const CLASSIC_STAGE_5: SectorDef<'classic_s5'> = {
  id: 'classic_s5',
  index: 4,
  actIndex: 2,
  trackId: 'bgm_classic_s5',
  bossTrackId: 'bgm_classic_s5',
  techTier: 2,
  bossId: 'boss_c5_hover_tank',
  /** v0.9 c1 (was 14_200 on main; 15_500 at the v0.9 b1 interim): effective Refit boss HP `14_080`, monotonic C2 → C10; `average` human-bot Fire Shark fights ~50 s. */
  bossHpMultBps: 20_000,
  clearNoHitBonusScore: 10,
  clearXpReward: 200,
  segments: [
    scrollMap(classicStageTotalScrollPx('classic_s5'), S5_EVENTS),
    { kind: 'boss', index: 1, bossId: 'boss_c5_hover_tank', entryTicks: 120 },
  ],
  tilemap: CLASSIC_TILEMAPS.classic_s5 as SectorTilemapDef,
  displayName: 'OLIVE MILITARY COMPLEX',
  actLabel: 'CLASSIC // STAGE 05',
};

/* ------------------------------------------------------------------ */
/* Built-in Classic Stages 1–5 library                                 */
/* ------------------------------------------------------------------ */

export const CLASSIC_STAGES_1_TO_5 = {
  classic_s1: CLASSIC_STAGE_1,
  classic_s2: CLASSIC_STAGE_2,
  classic_s3: CLASSIC_STAGE_3,
  classic_s4: CLASSIC_STAGE_4,
  classic_s5: CLASSIC_STAGE_5,
} as const;
