// Fire Sharker v0.6 — 1:1 Fire Shark (1990 Mega Drive) Classic Stages 6–10 (`W2-ClassicStages6to10`).
//
// Pure deterministic integer-only TypeScript (ZERO `Math.*`, ZERO float literals, ZERO raw `/`, ZERO PixiJS/DOM).
//
// Rebuilt 1:1 from the reverse-engineered 1990 *Fire Shark* Stage 6–10 spawn timelines (`stages_1_to_10_spawns.json`)
// over the stitched Mega Drive plane-B tilemaps (`CLASSIC_TILEMAPS.classic_s6..classic_s10`):
//   - Stage 6 (`classic_s6`): `DUNES & TRENCH MAZE`  · Act II  · `bgm_classic_s1` · `boss_c6_super_bomber`
//   - Stage 7 (`classic_s7`): `METROPOLIS & CANAL`   · Act II  · `bgm_classic_s2` · `boss_c7_bomber_trio`
//   - Stage 8 (`classic_s8`): `REEF ARMADA`          · Act III · `bgm_classic_s3` · `boss_c8_carrier`
//   - Stage 9 (`classic_s9`): `GLACIER & PIPELINES`  · Act III · `bgm_classic_s4` · `boss_c9_hovercraft_trio`
//   - Stage 10 (`classic_s10`): `CITADEL STRONGHOLD` · Act III · `bgm_classic_s5` · `boss_c10_mega_fortress`
//
// Gameplay & geometry contracts:
//   - `totalScrollPx === classicStageTotalScrollPx(sectorId)` on all 5 stages (4_608 / 4_608 / 4_608 / 4_800 / 4_800 px).
//   - Strict tile-surface alignment: every ground unit spawns on `isClassicSolidLandTile(tile)` (with `col-1..col+1`
//     solid land for wide `enemy_heavy_landship` / `enemy_destructible_hangar`), every naval unit spawns on
//     `isClassicWaterTile(tile)` (with `col-1..col+1` water for wide `enemy_heavy_cruiser`).
//   - Every `enemy_heavy_landship` / `enemy_heavy_cruiser` carries its 2 welded `linkedTurrets` (`enemy_heavy_turret`).
//   - Brisk, arcade-snappy `hpScaleBps` escalation (`13_500 -> 15_000 -> 16_500 -> 18_000 -> 19_500` bps; `10_000`
//     exemptions on Red Blimps, Armored Zeppelins, Fuel/Bomb Depots, and supply convoys) so even a Lv 3–5 Starter
//     weapon cuts cleanly through late waves with zero bullet-sponge drag.
//   - Pacing: first solo spawn `<= 48 px`, max inter-spawn gap `<= 120 px`, tail before boss `<= 140 px`;
//     6–7 tracked air squadrons (`medal_cache`), 1 mid-stage Elite Mini-Boss (~66–70% scroll), 2–3 co-op flanks,
//     1–2 Threat-Rank-1 air waves, and 1 `retrofit_crate` Zeppelin on Stage 6 & Stage 8 (~52% scroll).
import { SCROLL_BASE_FX } from '../../sim/constants';
import {
  CLASSIC_TILEMAPS,
  classicColCenterBps,
  classicRowToScrollPx,
  classicStageTotalScrollPx,
} from './classicTilemaps';
import type {
  BossId,
  ClassicSectorId,
  EnemyId,
  GuaranteedDropKind,
  LinkedTurretMountDef,
  ScrollSpawnEventDef,
  SectorDef,
} from '../types';

/* ------------------------------------------------------------------ */
/* Authoring helpers (pure integers)                                   */
/* ------------------------------------------------------------------ */

/** Exact `atScrollPx` that lands a top-edge spawn dead-center on metatile row `row`. */
const R = classicRowToScrollPx;
/** Exact horizontal center (bps) of tilemap column `col`. */
const C = classicColCenterBps;

/** Barbette mounts welded onto `enemy_heavy_landship` (v0.8 R1: rig sockets (0,-15) / (0,11) px). */
const LANDSHIP_MOUNTS: readonly LinkedTurretMountDef[] = [
  { offsetXFx: 0, offsetYFx: -3_840 },
  { offsetXFx: 0, offsetYFx: 2_816 },
];
/** Barbette mounts welded onto `enemy_heavy_cruiser` (v0.8 R1: rig sockets (0,-47) / (0,41) px). */
const CRUISER_MOUNTS: readonly LinkedTurretMountDef[] = [
  { offsetXFx: 0, offsetYFx: -12_032 },
  { offsetXFx: 0, offsetYFx: 10_496 },
];

/** Supply / reward carriers and depots never scale with stage HP. */
const ECONOMY_HP = 10_000;
/** Air hover units enter 16 px above the top edge and fly onto the playfield. */
const AIR_ENTRY_OFFSET_FX = 4_096;

interface WaveExtras {
  readonly count?: number;
  readonly spacingTicks?: number;
  readonly xStepBps?: number;
  /** Elite mini-boss HP override (par-TTK tuned so every mini-boss clears cleanly inside its kill window). */
  readonly hpScaleBps?: number;
  readonly formationId?: number;
  readonly coopOnly?: true;
  readonly minThreatRank?: number;
  readonly guaranteedDrop?: GuaranteedDropKind;
  readonly isMiniBoss?: true;
  readonly linkedTurrets?: readonly LinkedTurretMountDef[];
}

type WritableScrollEvent = { -readonly [K in keyof ScrollSpawnEventDef]: ScrollSpawnEventDef[K] };

/** Merges optional wave flags; tracked air squadrons always award a `medal_cache` on full wipe. */
function finalize(base: ScrollSpawnEventDef, x: WaveExtras | undefined): ScrollSpawnEventDef {
  const ev: WritableScrollEvent = { ...base, ...(x ?? {}) };
  if (x?.formationId !== undefined) ev.formationBonusDrop = 'medal_cache';
  return ev;
}

interface StageKit {
  /** Off-screen spline flock (`xFracBps: -1`); `xStepBps` staggers members away from the entry edge. */
  readonly air: (
    atScrollPx: number,
    enemyId: EnemyId,
    count: number,
    spacingTicks: number,
    splineId: string,
    xStepBps: number,
    x?: WaveExtras,
  ) => ScrollSpawnEventDef;
  /** Solid-land ground unit scrolling with the terrain. */
  readonly ground: (atScrollPx: number, enemyId: EnemyId, xFracBps: number, x?: WaveExtras) => ScrollSpawnEventDef;
  /** Naval unit drifting on a verified water tile. */
  readonly sea: (atScrollPx: number, enemyId: EnemyId, xFracBps: number, x?: WaveExtras) => ScrollSpawnEventDef;
  /** Hovering air unit (blimps, zeppelins, gunships, mini-bosses). */
  readonly hover: (atScrollPx: number, enemyId: EnemyId, xFracBps: number, x?: WaveExtras) => ScrollSpawnEventDef;
  /** Braking elite or track-locked rail car (`rail` path, zero horizontal drift). */
  readonly hold: (atScrollPx: number, enemyId: EnemyId, xFracBps: number, x?: WaveExtras) => ScrollSpawnEventDef;
  /** Rail car locked to its track column (`path: 'rail'`). */
  readonly rail: (atScrollPx: number, enemyId: EnemyId, xFracBps: number, x?: WaveExtras) => ScrollSpawnEventDef;
  readonly fuelDepot: (atScrollPx: number, xFracBps: number) => ScrollSpawnEventDef;
  readonly bombDepot: (atScrollPx: number, xFracBps: number) => ScrollSpawnEventDef;
  readonly redBlimp: (atScrollPx: number, xFracBps: number) => ScrollSpawnEventDef;
  readonly zeppelin: (atScrollPx: number, xFracBps: number) => ScrollSpawnEventDef;
  readonly hangar: (atScrollPx: number, xFracBps: number) => ScrollSpawnEventDef;
  readonly landship: (atScrollPx: number, xFracBps: number) => ScrollSpawnEventDef;
  readonly cruiser: (atScrollPx: number, xFracBps: number, x?: WaveExtras) => ScrollSpawnEventDef;
  readonly seaConvoy: (atScrollPx: number, xFracBps: number) => ScrollSpawnEventDef;
  readonly truckConvoy: (atScrollPx: number, xFracBps: number) => ScrollSpawnEventDef;
  readonly desertConvoy: (atScrollPx: number, xFracBps: number) => ScrollSpawnEventDef;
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
  const airBase = (
    atScrollPx: number,
    enemyId: EnemyId,
    count: number,
    spacingTicks: number,
    splineId: string,
    xStepBps: number,
  ): ScrollSpawnEventDef => ({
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
    rail: (s, id, xFrac, x) => finalize(base(s, id, xFrac, 'rail'), x),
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
    landship: (s, xFrac) => finalize(base(s, 'enemy_heavy_landship', xFrac, 'scroll_ground'), { linkedTurrets: LANDSHIP_MOUNTS }),
    cruiser: (s, xFrac, x) => finalize(base(s, 'enemy_heavy_cruiser', xFrac, 'sea_drift'), { linkedTurrets: CRUISER_MOUNTS, ...x }),
    seaConvoy: (s, xFrac) => ({ ...economy(s, 'enemy_sea_convoy', xFrac), path: 'sea_drift' }),
    truckConvoy: (s, xFrac) => economy(s, 'enemy_supply_convoy_truck', xFrac),
    desertConvoy: (s, xFrac) => economy(s, 'enemy_desert_convoy', xFrac),
  };
}

/** `spacingTicks` constants for tight squadron trains and spaced armor columns. */
const TIGHT = 16;
const LOOSE = 28;

/* ------------------------------------------------------------------ */
/* Stage 6 — DUNES & TRENCH MAZE (`classic_s6`, 288r / 4_608px)        */
/* 1990 Fire Shark Stage 6: yellow desert dunes -> trench wall maze    */
/* -> camo flying-wing Super-Bomber (`boss_c6_super_bomber`).          */
/* ------------------------------------------------------------------ */

const S6_HP = 11_500; // 1.15x — brisk desert arcade pacing

function buildStage6Events(): ScrollSpawnEventDef[] {
  const k = stageKit(S6_HP);
  return [
    // Olive desert outcrops & opening dune ridge (r23..47, 100% solid desert land).
    k.ground(R(24), 'enemy_light_tank', C(5)),
    // Squadron 1: mirror opening desert interceptor sweeps (ROM 0x3B opening flocks).
    k.air(80, 'enemy_dune_skimmer', 3, TIGHT, 'sweep_right_wave', -2_560, { formationId: 1 }),
    k.air(80, 'enemy_dune_skimmer', 3, TIGHT, 'sweep_left_wave', 2_560, { formationId: 1 }),
    k.ground(R(31), 'enemy_rocket_battery', C(14)),
    k.air(208, 'enemy_scout_fighter', 4, 14, 'sweep_right_wave', -2_560),
    k.ground(R(39), 'enemy_desert_shutter_bunker', C(4)),
    k.air(336, 'enemy_dune_skimmer', 3, 16, 'pincer_right_to_left', 3_072),
    // Rippled yellow desert dune bands (r40..117): dune tank columns, rocket batteries & 3 destructible desert hangars (ROM 0x43).
    k.fuelDepot(R(47), C(3)),
    k.air(464, 'enemy_scout_fighter', 4, 12, 's_curve_left', 2_048),
    k.ground(R(55), 'enemy_heavy_tank', C(15)),
    // Red Blimp #1 -> guaranteed Power pickup (climbing toward Lv 6).
    k.redBlimp(592, 3_000),
    k.air(592, 'enemy_flank_interceptor', 2, 35, 'rear_climb_right', -2_048, { coopOnly: true }),
    // Desert Hangar #1 (ROM 0x43 landmark).
    k.hangar(R(63), C(4)),
    // Squadron 2: mirror dive hooks over the open dunes.
    k.air(720, 'enemy_flank_interceptor', 2, 18, 'dive_hook_left', -2_048, { formationId: 2 }),
    k.air(720, 'enemy_flank_interceptor', 2, 18, 'dive_hook_right', 2_048, { formationId: 2 }),
    k.ground(R(71), 'enemy_light_tank', C(3), { count: 2, spacingTicks: LOOSE }),
    // Desert Heavy #1: armored desert landship (twin welded barbette pods).
    k.landship(R(74), C(13)),
    k.air(848, 'enemy_dune_skimmer', 4, 12, 'sweep_left_low', -2_560),
    // Desert Bomb Depot on the dune supply pad.
    k.bombDepot(R(79), C(6)),
    k.air(976, 'enemy_mirage_ace', 3, 18, 'uturn_left_high', -2_048),
    k.ground(R(87), 'enemy_rocket_battery', C(16)),
    k.air(1_104, 'enemy_torpedo_bomber', 2, 56, 'carrier_launch_left', 0),
    k.ground(R(95), 'enemy_desert_shutter_bunker', C(5)),
    k.air(1_232, 'enemy_heavy_gunship', 1, 0, 'bomber_pause_broadside', 0),
    k.desertConvoy(R(101), C(10)),
    k.ground(R(105), 'enemy_heavy_tank', C(14)),
    k.air(1_360, 'enemy_flank_interceptor', 2, 35, 'flank_entry_left', -3_072, { coopOnly: true }),
    k.air(1_360, 'enemy_scout_fighter', 4, 12, 's_curve_right', -2_048),
    k.ground(R(111), 'enemy_aa_turret', C(4)),
    k.air(1_488, 'enemy_dune_skimmer', 3, 14, 'pincer_left_to_right', -2_560),
    // Desert Trench Maze (r118..227): entrenched rampart walls (`q`), gun-port turrets (ROM 0x47), rail-gun cars (ROM 0x1A).
    k.ground(R(119), 'enemy_heavy_turret', C(15)),
    k.air(1_616, 'enemy_scout_fighter', 4, 12, 's_curve_right', -2_048),
    // Desert Hangar #2 inside the outer trench apron.
    k.hangar(R(127), C(14)),
    k.air(1_744, 'enemy_mirage_ace', 3, 18, 'pincer_dive_left', -2_560, { minThreatRank: 1 }),
    k.air(1_744, 'enemy_dune_skimmer', 3, 14, 'sweep_right_wave', -2_560),
    k.rail(R(135), 'enemy_rail_flak_car', C(5), { count: 2, spacingTicks: LOOSE }),
    // Squadron 3: figure-8 patrol weaving over the trench ramparts.
    k.air(1_872, 'enemy_mirage_ace', 3, 14, 'figure8_patrol_right', -2_048, { formationId: 3 }),
    k.ground(R(143), 'enemy_desert_shutter_bunker', C(3)),
    k.air(2_000, 'enemy_torpedo_bomber', 2, 56, 'carrier_launch_right', 0),
    k.rail(R(151), 'enemy_rail_cannon_car', C(14)),
    // Desert Heavy #2: trench siege landship (twin welded barbette pods).
    k.landship(R(155), C(6)),
    k.air(2_128, 'enemy_dune_skimmer', 3, 12, 'uturn_center_right', 2_048),
    k.ground(R(159), 'enemy_heavy_turret', C(16)),
    // Red Blimp #2 -> guaranteed Power pickup.
    k.redBlimp(2_256, 7_000),
    k.fuelDepot(R(167), C(15)),
    // Squadron 4: mirror dive hooks through the trench crossfire.
    k.air(2_384, 'enemy_flank_interceptor', 2, 18, 'dive_hook_left', -2_048, { formationId: 4 }),
    k.air(2_384, 'enemy_flank_interceptor', 2, 18, 'dive_hook_right', 2_048, { formationId: 4 }),
    // Stage 6 Armored Zeppelin -> guaranteed `retrofit_crate` (~52.1% scroll).
    k.zeppelin(2_400, 5_000),
    k.ground(R(175), 'enemy_infantry_squad', C(5), { count: 2, spacingTicks: LOOSE }),
    k.air(2_512, 'enemy_scout_fighter', 4, 12, 'sweep_right_wave', -2_560),
    k.rail(R(183), 'enemy_rail_flak_car', C(15)),
    k.air(2_640, 'enemy_dune_skimmer', 3, 16, 'pincer_left_to_right', -2_560),
    k.ground(R(191), 'enemy_desert_shutter_bunker', C(4)),
    // Squadron 5: mirror barrel loops over the inner trench bastion.
    k.air(2_768, 'enemy_mirage_ace', 3, 18, 'ace_loop_cw', 2_560, { formationId: 5 }),
    k.air(2_768, 'enemy_mirage_ace', 3, 18, 'ace_loop_ccw', -2_560, { formationId: 5 }),
    k.ground(R(199), 'enemy_rocket_battery', C(15)),
    k.air(2_896, 'enemy_scout_fighter', 4, 12, 's_curve_left', 2_048),
    k.ground(R(207), 'enemy_heavy_tank', C(4)),
    k.air(3_024, 'enemy_mirage_ace', 3, 16, 'uturn_left_high', -2_048),
    // S6 Elite Mini-Boss (~68.1% scroll): Desert Trench Command Heavy Tank braking in the inner maze.
    k.hold(R(218), 'enemy_classic_heavy_tank', C(10), { hpScaleBps: 45_000, isMiniBoss: true, guaranteedDrop: 'medal_cache' }),
    k.ground(R(223), 'enemy_aa_turret', C(4)),
    k.ground(3_264, 'enemy_light_tank', C(15)),
    // Desert Hangar #3 exiting the trench maze onto the boss flats (r228..287).
    k.hangar(R(231), C(14)),
    k.air(3_408, 'enemy_torpedo_bomber', 2, 56, 'carrier_launch_left', 0),
    // Red Blimp #3 -> guaranteed Power pickup before the Super-Bomber.
    k.redBlimp(3_472, 4_500),
    k.ground(R(239), 'enemy_heavy_tank', C(5)),
    // Squadron 6: mirror cross-screen pincers over the open dunes.
    k.air(3_536, 'enemy_dune_skimmer', 3, 18, 'pincer_left_to_right', -2_560, { formationId: 6 }),
    k.air(3_536, 'enemy_dune_skimmer', 3, 18, 'pincer_right_to_left', 2_560, { formationId: 6 }),
    k.fuelDepot(R(247), C(6)),
    k.air(3_664, 'enemy_scout_fighter', 4, 16, 'sweep_left_low', 0),
    k.ground(R(255), 'enemy_desert_shutter_bunker', C(14)),
    k.air(3_792, 'enemy_mirage_ace', 3, 16, 'pincer_dive_right', 2_560),
    k.ground(R(263), 'enemy_rocket_battery', C(5)),
    k.air(3_920, 'enemy_torpedo_bomber', 2, 18, 'pincer_right_to_left', 3_072),
    k.rail(R(271), 'enemy_rail_flak_car', C(14)),
    k.air(4_048, 'enemy_scout_fighter', 4, 12, 's_curve_right', -2_048),
    k.ground(R(279), 'enemy_heavy_turret', C(4)),
    k.air(4_176, 'enemy_flank_interceptor', 2, 35, 'rear_climb_left', 2_048, { coopOnly: true }),
    k.air(4_176, 'enemy_dune_skimmer', 3, 14, 'dive_hook_right', 2_048),
    k.ground(R(287), 'enemy_light_tank', C(6), { count: 2, spacingTicks: LOOSE }),
    k.air(4_304, 'enemy_mirage_ace', 3, 18, 'uturn_right_high', 2_048),
    k.ground(4_368, 'enemy_heavy_turret', C(13)),
    // Squadron 7: final desert interceptor sweep ahead of `boss_c6_super_bomber`.
    k.air(4_432, 'enemy_dune_skimmer', 4, 12, 'sweep_right_wave', -2_560, { formationId: 7 }),
    k.ground(4_496, 'enemy_aa_turret', C(15)),
    k.air(4_560, 'enemy_mirage_ace', 3, 18, 'uturn_left_high', -2_048),
  ];
}

/* ------------------------------------------------------------------ */
/* Stage 7 — METROPOLIS & CANAL (`classic_s7`, 288r / 4_608px)         */
/* 1990 Fire Shark Stage 7: lavender city blocks & diagonal highways   */
/* -> deep-blue canal & concrete piers -> `boss_c7_bomber_trio`.       */
/* ------------------------------------------------------------------ */

const S7_HP = 12_500; // 1.25x

function buildStage7Events(): ScrollSpawnEventDef[] {
  const k = stageKit(S7_HP);
  return [
    // Metropolis outer avenues (r23..70, solid city blocks & diagonal highways).
    k.ground(R(23), 'enemy_infantry_squad', C(6), { count: 2, spacingTicks: LOOSE }),
    // Squadron 1: mirror opening urban interceptor sweeps (ROM 0x3B + 0x0F opening bombers).
    k.air(80, 'enemy_scout_fighter', 3, TIGHT, 'sweep_right_wave', -2_560, { formationId: 1 }),
    k.air(80, 'enemy_scout_fighter', 3, TIGHT, 'sweep_left_wave', 2_560, { formationId: 1 }),
    k.ground(R(31), 'enemy_light_tank', C(14)),
    k.air(208, 'enemy_torpedo_bomber', 2, 56, 'carrier_launch_left', 0),
    // r39: east city blocks c12..18 are solid land (avoid west water pocket c0..6).
    k.ground(R(39), 'enemy_aa_turret', C(14)),
    k.air(336, 'enemy_torpedo_bomber', 2, 56, 'carrier_launch_right', 0),
    // r47: central city blocks c4..14 are solid land.
    k.fuelDepot(R(47), C(6)),
    k.air(464, 'enemy_scout_fighter', 4, 12, 's_curve_right', -2_048),
    k.ground(R(55), 'enemy_heavy_tank', C(13)),
    // Red Blimp #1 -> guaranteed Power pickup.
    k.redBlimp(592, 3_500),
    k.air(592, 'enemy_flank_interceptor', 2, 35, 'rear_climb_right', -2_048, { coopOnly: true }),
    // City Apron Hangar #1 (r63 is 100% solid city blocks c0..19).
    k.hangar(R(63), C(5)),
    // Squadron 2: mirror dive hooks between the skyscrapers.
    k.air(720, 'enemy_flank_interceptor', 2, 18, 'dive_hook_left', -2_048, { formationId: 2 }),
    k.air(720, 'enemy_flank_interceptor', 2, 18, 'dive_hook_right', 2_048, { formationId: 2 }),
    // r71: west block c3..6 solid (avoid water fountain c8..11).
    k.ground(R(71), 'enemy_shutter_bunker', C(4)),
    k.air(848, 'enemy_carrier_ace', 3, 14, 'sweep_left_low', -2_560),
    // Downtown diagonal highway push (r73..138, 100% solid land c0..19): massive urban tank push (ROM 0x3D & 0x11).
    k.ground(R(79), 'enemy_light_tank', C(14), { count: 2, spacingTicks: LOOSE }),
    k.air(976, 'enemy_scout_fighter', 4, 12, 'uturn_left_high', -2_048),
    k.ground(R(87), 'enemy_heavy_tank', C(6)),
    k.air(1_104, 'enemy_torpedo_bomber', 2, 56, 'carrier_launch_left', 0),
    k.ground(R(95), 'enemy_aa_turret', C(15)),
    k.air(1_232, 'enemy_scout_fighter', 4, 12, 'sweep_right_low', 2_048),
    k.truckConvoy(R(103), C(10)),
    k.air(1_360, 'enemy_flank_interceptor', 2, 35, 'flank_entry_left', -3_072, { coopOnly: true }),
    k.air(1_360, 'enemy_scout_fighter', 4, 12, 's_curve_left', 2_048),
    k.ground(R(111), 'enemy_light_tank', C(5), { count: 2, spacingTicks: LOOSE }),
    // Metropolis Heavy #1: armored highway landship (r115 is 100% solid land c0..19, twin welded barbette pods).
    k.landship(R(115), C(9)),
    k.air(1_488, 'enemy_carrier_ace', 3, 14, 'pincer_left_to_right', -2_560),
    k.ground(R(119), 'enemy_heavy_tank', C(15)),
    k.air(1_616, 'enemy_flank_interceptor', 3, 14, 'uturn_right_high', 2_048),
    k.ground(R(127), 'enemy_shutter_bunker', C(6)),
    k.air(1_744, 'enemy_carrier_ace', 3, 16, 'pincer_dive_right', 2_560, { minThreatRank: 1 }),
    k.air(1_744, 'enemy_heavy_gunship', 1, 0, 'bomber_pause_broadside', 0),
    // West Harbor Canal Basin edge (r135..153): solid highway east c14..18, water pocket west c0..7 at r152.
    k.ground(R(135), 'enemy_light_tank', C(14)),
    // Squadron 3: mirror barrel loops over the metropolitan interchange.
    k.air(1_872, 'enemy_carrier_ace', 3, 18, 'ace_loop_cw', 2_560, { formationId: 3 }),
    k.air(1_872, 'enemy_carrier_ace', 3, 18, 'ace_loop_ccw', -2_560, { formationId: 3 }),
    k.ground(R(143), 'enemy_aa_turret', C(16)),
    k.sea(R(152), 'enemy_gunboat', C(4)),
    k.air(2_000, 'enemy_torpedo_bomber', 2, 56, 'carrier_launch_right', 0),
    // Inner Metropolis avenues (r154..214, solid land c5..19 every row).
    k.ground(R(159), 'enemy_heavy_tank', C(14)),
    k.air(2_128, 'enemy_scout_fighter', 4, 14, 'sweep_left_wave', 2_560),
    // City Apron Hangar #2 (r167 c13..15 solid land).
    k.hangar(R(167), C(14)),
    // Red Blimp #2 -> guaranteed Power pickup.
    k.redBlimp(2_256, 6_500),
    k.ground(R(175), 'enemy_light_tank', C(12), { count: 2, spacingTicks: LOOSE }),
    // Squadron 4: mirror dive hooks over the canal boulevard.
    k.air(2_384, 'enemy_flank_interceptor', 2, 18, 'dive_hook_left', -2_048, { formationId: 4 }),
    k.air(2_384, 'enemy_flank_interceptor', 2, 18, 'dive_hook_right', 2_048, { formationId: 4 }),
    k.fuelDepot(R(183), C(14)),
    k.air(2_512, 'enemy_scout_fighter', 4, 12, 'sweep_right_wave', -2_560),
    k.ground(R(191), 'enemy_shutter_bunker', C(10)),
    k.air(2_640, 'enemy_torpedo_bomber', 2, 56, 'carrier_launch_left', 0),
    k.ground(R(199), 'enemy_heavy_tank', C(13)),
    // Squadron 5: mirror cross-screen pincers approaching the canal basin.
    k.air(2_768, 'enemy_carrier_ace', 3, 18, 'pincer_left_to_right', -2_560, { formationId: 5 }),
    k.air(2_768, 'enemy_carrier_ace', 3, 18, 'pincer_right_to_left', 2_560, { formationId: 5 }),
    k.ground(R(207), 'enemy_aa_turret', C(8)),
    k.air(2_896, 'enemy_carrier_ace', 3, 14, 'uturn_center_left', -2_048),
    k.ground(R(213), 'enemy_infantry_squad', C(13), { count: 2, spacingTicks: LOOSE }),
    // Deep-Blue Canal Basin & Concrete Piers (r215..287): central water c4..10, east pier solid land c12..14, outer canal c17..19.
    // S7 Elite Mini-Boss (~67.5% scroll): Heavy Canal Interdictor Gunship (ROM 0x42 mid-boss bomber).
    k.hover(3_112, 'enemy_heavy_gunship', C(10), { hpScaleBps: 50_000, isMiniBoss: true, guaranteedDrop: 'medal_cache' }),
    // Canal gunboats strictly on deep-blue water (c4..10) & pier AA strictly on east pier (c12..14).
    k.sea(R(218), 'enemy_gunboat', C(7)),
    k.ground(R(223), 'enemy_aa_turret', C(13)),
    // Squadron 6: figure-8 air wing over the canal locks.
    k.air(3_280, 'enemy_carrier_ace', 4, 14, 'figure8_patrol_left', 2_048, { formationId: 6 }),
    // Metropolis Heavy #2: canal armored cruiser strictly in c4..10 deep water (twin welded barbette pods).
    k.cruiser(R(234), C(7)),
    k.air(3_408, 'enemy_torpedo_bomber', 2, 56, 'carrier_launch_right', 0),
    k.ground(R(239), 'enemy_shutter_bunker', C(13)),
    k.air(3_536, 'enemy_flank_interceptor', 2, 35, 'flank_entry_right', 3_072, { minThreatRank: 1 }),
    k.air(3_536, 'enemy_carrier_ace', 3, 14, 'pincer_dive_left', -2_560),
    k.sea(R(247), 'enemy_destroyer', C(7)),
    k.air(3_664, 'enemy_scout_fighter', 4, 12, 's_curve_right', -2_048),
    // East Pier Hangar #3 (r255 c12..14 solid concrete quay).
    k.hangar(R(255), C(13)),
    k.air(3_792, 'enemy_super_bomber', 1, 0, 'bomber_pause_broadside', 0),
    k.seaConvoy(R(263), C(7)),
    k.air(3_920, 'enemy_torpedo_bomber', 2, 56, 'carrier_launch_left', 0),
    k.fuelDepot(R(267), C(13)),
    k.sea(R(271), 'enemy_gunboat', C(6), { count: 2, spacingTicks: LOOSE, xStepBps: 1_000 }),
    k.air(4_048, 'enemy_carrier_ace', 4, 14, 'uturn_right_high', 2_048),
    k.ground(R(279), 'enemy_heavy_turret', C(13)),
    k.air(4_176, 'enemy_flank_interceptor', 2, 35, 'rear_climb_left', 2_048, { coopOnly: true }),
    k.air(4_176, 'enemy_scout_fighter', 4, 12, 's_curve_right', -2_048),
    k.sea(R(287), 'enemy_destroyer', C(7)),
    k.air(4_304, 'enemy_heavy_gunship', 1, 0, 'bomber_pause_broadside', 0),
    k.sea(4_368, 'enemy_gunboat', C(18)),
    // Squadron 7: mirror pincer intercept ahead of the Heavy Bomber Wing (`boss_c7_bomber_trio`).
    k.air(4_432, 'enemy_carrier_ace', 3, 18, 'pincer_left_to_right', -2_560, { formationId: 7 }),
    k.air(4_432, 'enemy_carrier_ace', 3, 18, 'pincer_right_to_left', 2_560, { formationId: 7 }),
    k.ground(4_496, 'enemy_aa_turret', C(13)),
    k.air(4_560, 'enemy_carrier_ace', 3, 14, 'uturn_left_high', -2_048),
  ];
}

/* ------------------------------------------------------------------ */
/* Stage 8 — REEF ARMADA (`classic_s8`, 288r / 4_608px)                */
/* 1990 Fire Shark Stage 8: deep ocean, turquoise reef shoals &        */
/* twin-row armored gun platforms -> Supercarrier (`boss_c8_carrier`). */
/* ------------------------------------------------------------------ */

const S8_HP = 13_500; // 1.35x

function buildStage8Events(): ScrollSpawnEventDef[] {
  const k = stageKit(S8_HP);
  return [
    // High-seas approach (r23..65, 100% open deep ocean c0..19): massive opening air & gunboat waves (ROM 0x3B + 0x1E).
    k.sea(R(24), 'enemy_gunboat', C(6), { count: 2, spacingTicks: LOOSE, xStepBps: 2_000 }),
    // Squadron 1: mirror carrier-wing opening sweeps.
    k.air(80, 'enemy_carrier_ace', 3, TIGHT, 'sweep_right_wave', -2_560, { formationId: 1 }),
    k.air(80, 'enemy_carrier_ace', 3, TIGHT, 'sweep_left_wave', 2_560, { formationId: 1 }),
    k.sea(R(31), 'enemy_destroyer', C(13)),
    k.air(208, 'enemy_scout_fighter', 5, 12, 's_curve_left', 2_048),
    k.sea(R(39), 'enemy_gunboat', C(4), { count: 2, spacingTicks: LOOSE, xStepBps: 1_500 }),
    k.air(336, 'enemy_torpedo_bomber', 3, 18, 'pincer_right_to_left', 3_072),
    k.sea(R(47), 'enemy_destroyer', C(10)),
    k.air(464, 'enemy_carrier_ace', 4, 12, 'sweep_left_wave', 2_560),
    k.sea(R(55), 'enemy_gunboat', C(14), { count: 2, spacingTicks: LOOSE }),
    // Red Blimp #1 -> guaranteed Power pickup.
    k.redBlimp(592, 3_200),
    // Squadron 2: mirror dive hooks over the outer reef line.
    k.air(592, 'enemy_flank_interceptor', 2, 18, 'dive_hook_left', -2_048, { formationId: 2 }),
    k.air(592, 'enemy_flank_interceptor', 2, 18, 'dive_hook_right', 2_048, { formationId: 2 }),
    // Reef Outcrop Bunker (r66 c0..4 solid bunker tiles): coastal flak battery strictly on land!
    k.ground(R(66), 'enemy_coastal_battery', C(2)),
    k.air(720, 'enemy_heavy_gunship', 1, 0, 'bomber_pause_broadside', 0),
    k.air(720, 'enemy_flank_interceptor', 2, 35, 'rear_climb_left', 2_048, { coopOnly: true }),
    // Turquoise Reef Shoals & Deep Fleet Channel (r70..152, 100% open water c0..19).
    k.sea(R(73), 'enemy_destroyer', C(14)),
    k.air(848, 'enemy_scout_fighter', 5, 12, 's_curve_right', -2_048),
    k.seaConvoy(R(81), C(6)),
    k.air(976, 'enemy_carrier_ace', 4, 14, 'pincer_left_to_right', -2_560),
    k.sea(R(89), 'enemy_gunboat', C(12), { count: 2, spacingTicks: LOOSE, xStepBps: -1_500 }),
    k.air(1_104, 'enemy_torpedo_bomber', 2, 56, 'carrier_launch_left', 0),
    // Reef Heavy #1: heavy fleet cruiser on open reef water (r98 c0..19 water, twin welded barbette pods).
    k.cruiser(R(98), C(10)),
    k.air(1_232, 'enemy_carrier_ace', 4, 12, 'sweep_right_low', 2_048),
    k.sea(R(105), 'enemy_destroyer', C(5)),
    k.air(1_360, 'enemy_flank_interceptor', 2, 35, 'flank_entry_left', -3_072, { coopOnly: true }),
    k.air(1_360, 'enemy_scout_fighter', 4, 12, 's_curve_left', 2_048),
    k.sea(R(113), 'enemy_gunboat', C(14), { count: 2, spacingTicks: LOOSE }),
    // Squadron 3: figure-8 patrol over the central reef fleet.
    k.air(1_488, 'enemy_carrier_ace', 4, 14, 'figure8_patrol_right', -2_048, { formationId: 3 }),
    k.sea(R(121), 'enemy_destroyer', C(8)),
    k.air(1_616, 'enemy_carrier_ace', 4, 14, 'uturn_left_high', -2_048),
    k.sea(R(129), 'enemy_gunboat', C(4), { count: 2, spacingTicks: LOOSE, xStepBps: 1_500 }),
    k.air(1_744, 'enemy_carrier_ace', 3, 18, 'pincer_dive_left', -2_560, { minThreatRank: 1 }),
    k.air(1_744, 'enemy_torpedo_bomber', 2, 56, 'carrier_launch_right', 0),
    k.sea(R(137), 'enemy_destroyer', C(13)),
    // Squadron 4: mirror dive hooks approaching the mid-sea gun platforms.
    k.air(1_872, 'enemy_flank_interceptor', 2, 18, 'dive_hook_left', -2_048, { formationId: 4 }),
    k.air(1_872, 'enemy_flank_interceptor', 2, 18, 'dive_hook_right', 2_048, { formationId: 4 }),
    k.sea(R(145), 'enemy_gunboat', C(12), { count: 2, spacingTicks: LOOSE }),
    k.air(2_000, 'enemy_torpedo_bomber', 2, 56, 'carrier_launch_right', 0),
    // Mid-Sea Armored Gun Platforms (r153..161, solid steel c5..9): hangar + flak + fuel depot strictly on solid steel!
    k.hangar(R(154), C(7)),
    // Squadron 5: mirror barrel loops over the mid-sea platform.
    k.air(2_128, 'enemy_carrier_ace', 4, 18, 'ace_loop_cw', 2_560, { formationId: 5 }),
    k.air(2_128, 'enemy_carrier_ace', 4, 18, 'ace_loop_ccw', -2_560, { formationId: 5 }),
    k.ground(R(159), 'enemy_heavy_turret', C(7)),
    k.fuelDepot(R(160), C(6)),
    k.air(2_256, 'enemy_torpedo_bomber', 2, 56, 'carrier_launch_left', 0),
    // South Shoal Reef channel (r167..195, open deep water east c11..19 & full water r171..195).
    k.sea(R(167), 'enemy_gunboat', C(14)),
    k.air(2_384, 'enemy_scout_fighter', 5, 14, 'sweep_left_wave', 2_560),
    k.sea(R(173), 'enemy_gunboat', C(6), { count: 2, spacingTicks: LOOSE }),
    // Stage 8 Armored Zeppelin -> guaranteed `retrofit_crate` (~52.1% scroll).
    k.zeppelin(2_400, 5_000),
    // Reef Heavy #2: heavy fleet cruiser on open shoal water (r183 c0..19 water, twin welded barbette pods).
    k.cruiser(R(183), C(11)),
    k.air(2_512, 'enemy_carrier_ace', 4, 14, 'pincer_left_to_right', -2_560),
    k.sea(R(191), 'enemy_destroyer', C(6)),
    // Squadron 6: mirror dive hooks into the twin-row gun platform gauntlet.
    k.air(2_640, 'enemy_flank_interceptor', 2, 18, 'dive_hook_left', -2_048, { formationId: 6 }),
    k.air(2_640, 'enemy_flank_interceptor', 2, 18, 'dive_hook_right', 2_048, { formationId: 6 }),
    // 5 West Armored Steel Gun Platforms (r196..220, solid steel c2..6; deep open water c7..19).
    k.ground(R(198), 'enemy_coastal_battery', C(4)),
    k.air(2_768, 'enemy_scout_fighter', 4, 12, 'sweep_right_wave', -2_560),
    k.ground(R(203), 'enemy_aa_turret', C(4)),
    k.air(2_896, 'enemy_torpedo_bomber', 2, 56, 'carrier_launch_right', 0),
    // Platform Hangar #2 (r208 c2..6 solid steel; 848 px from Hangar #1).
    k.hangar(R(208), C(4)),
    k.air(3_024, 'enemy_flank_interceptor', 2, 35, 'flank_entry_right', 3_072, { minThreatRank: 1 }),
    k.air(3_024, 'enemy_carrier_ace', 3, 14, 'pincer_dive_right', 2_560),
    // S8 Elite Mini-Boss (~66.7% scroll): Reef Armada Flagship Destroyer holding the deep east channel (r214 c12 water).
    k.sea(R(214), 'enemy_destroyer', C(12), { hpScaleBps: 56_000, isMiniBoss: true, guaranteedDrop: 'medal_cache' }),
    k.ground(R(213), 'enemy_heavy_turret', C(4)),
    k.fuelDepot(R(218), C(4)),
    // Open Deep Ocean Boss Approach (r221..287, 100% deep water c0..19).
    k.sea(R(223), 'enemy_gunboat', C(10)),
    k.air(3_280, 'enemy_torpedo_bomber', 2, 56, 'carrier_launch_left', 0),
    k.sea(R(231), 'enemy_destroyer', C(14)),
    k.air(3_408, 'enemy_heavy_gunship', 1, 0, 'bomber_pause_broadside', 0),
    // Squadron 7: mirror cross-screen pincers into the carrier battle group.
    k.air(3_536, 'enemy_carrier_ace', 3, 18, 'pincer_left_to_right', -2_560, { formationId: 7 }),
    k.air(3_536, 'enemy_carrier_ace', 3, 18, 'pincer_right_to_left', 2_560, { formationId: 7 }),
    k.seaConvoy(R(239), C(8)),
    // Red Blimp #2 -> guaranteed Power pickup before `boss_c8_carrier`.
    k.redBlimp(3_664, 2_800),
    k.sea(R(247), 'enemy_gunboat', C(5), { count: 2, spacingTicks: LOOSE, xStepBps: 2_000 }),
    k.air(3_792, 'enemy_carrier_ace', 4, 14, 'uturn_center_left', -2_048),
    k.sea(R(255), 'enemy_destroyer', C(12)),
    k.air(3_920, 'enemy_torpedo_bomber', 2, 56, 'carrier_launch_left', 0),
    k.sea(R(263), 'enemy_gunboat', C(7), { count: 2, spacingTicks: LOOSE }),
    k.air(4_048, 'enemy_heavy_gunship', 1, 0, 'bomber_pause_broadside', 0),
    k.sea(R(271), 'enemy_destroyer', C(10)),
    k.air(4_176, 'enemy_flank_interceptor', 2, 35, 'rear_climb_right', -2_048, { coopOnly: true }),
    k.air(4_176, 'enemy_scout_fighter', 4, 12, 's_curve_right', -2_048),
    k.sea(R(279), 'enemy_gunboat', C(14)),
    k.air(4_304, 'enemy_carrier_ace', 4, 14, 'uturn_right_high', 2_048),
    k.sea(R(287), 'enemy_destroyer', C(8)),
    k.sea(4_368, 'enemy_gunboat', C(5), { count: 2, spacingTicks: LOOSE, xStepBps: 2_000 }),
    k.air(4_432, 'enemy_scout_fighter', 4, 12, 'sweep_right_wave', -2_560),
    k.sea(4_496, 'enemy_gunboat', C(13)),
    k.air(4_560, 'enemy_carrier_ace', 3, 14, 'uturn_left_high', -2_048),
  ];
}

/* ------------------------------------------------------------------ */
/* Stage 9 — GLACIER & PIPELINES (`classic_s9`, 300r / 4_800px)        */
/* 1990 Fire Shark Stage 9: glacial ice ridges, crevasses & rust       */
/* pipelines -> Ice-Hovercraft Trio (`boss_c9_hovercraft_trio`).       */
/* ------------------------------------------------------------------ */

const S9_HP = 14_500; // 1.45x

function buildStage9Events(): ScrollSpawnEventDef[] {
  const k = stageKit(S9_HP);
  return [
    // Glacial ice shelf & ridge entry (r23..104, 100% solid arctic land).
    k.ground(R(25), 'enemy_radar_spire', C(5)),
    // Squadron 1: mirror cryo interceptor sweeps over the frozen ridges.
    k.air(80, 'enemy_cryo_interceptor', 3, TIGHT, 'sweep_right_wave', -2_560, { formationId: 1 }),
    k.air(80, 'enemy_cryo_interceptor', 3, TIGHT, 'sweep_left_wave', 2_560, { formationId: 1 }),
    k.ground(R(31), 'enemy_shutter_bunker', C(14)),
    k.air(208, 'enemy_torpedo_bomber', 2, 56, 'carrier_launch_left', 0),
    k.ground(R(39), 'enemy_heavy_tank', C(6)),
    k.air(336, 'enemy_cryo_interceptor', 4, 14, 'pincer_right_to_left', 3_072),
    k.fuelDepot(R(47), C(5)),
    k.air(464, 'enemy_scout_fighter', 4, 12, 's_curve_left', 2_048),
    k.ground(R(55), 'enemy_turret_grid_node', C(13)),
    // Red Blimp #1 -> guaranteed Power pickup.
    k.redBlimp(592, 3_500),
    k.air(592, 'enemy_flank_interceptor', 2, 35, 'rear_climb_left', 2_048, { coopOnly: true }),
    // Glacier Hangar #1 near the south pipeline outpost (r63).
    k.hangar(R(63), C(5)),
    // Squadron 2: mirror dive hooks over the glacier crevasse.
    k.air(720, 'enemy_cryo_interceptor', 2, 18, 'dive_hook_left', -2_048, { formationId: 2 }),
    k.air(720, 'enemy_cryo_interceptor', 2, 18, 'dive_hook_right', 2_048, { formationId: 2 }),
    k.ground(R(71), 'enemy_light_tank', C(14), { count: 2, spacingTicks: LOOSE }),
    k.air(848, 'enemy_cryo_mine_drone', 2, 36, 'sweep_left_low', -2_560),
    k.ground(R(79), 'enemy_heavy_crawler', C(6)),
    k.air(976, 'enemy_cryo_interceptor', 4, 14, 'uturn_left_high', -2_048),
    k.ground(R(87), 'enemy_radar_spire', C(15)),
    k.air(1_104, 'enemy_torpedo_bomber', 2, 56, 'carrier_launch_left', 0),
    k.ground(R(95), 'enemy_shutter_bunker', C(5)),
    k.air(1_232, 'enemy_glacier_gunship', 1, 0, 'bomber_pause_broadside', 0),
    // Wide Ice Plains & Pipeline Complex (r105..188): radar nodes, crawlers, landship #1, bomb depot.
    k.ground(R(103), 'enemy_turret_grid_node', C(13)),
    k.air(1_360, 'enemy_flank_interceptor', 2, 35, 'flank_entry_left', -3_072, { coopOnly: true }),
    k.air(1_360, 'enemy_scout_fighter', 4, 12, 's_curve_right', -2_048),
    k.truckConvoy(R(111), C(9)),
    // Squadron 3: figure-8 patrol over the ice plain.
    k.air(1_488, 'enemy_cryo_interceptor', 4, 14, 'figure8_patrol_right', -2_048, { formationId: 3 }),
    // Glacier Heavy #1: armored arctic landship on the wide ice plain (twin welded barbette pods).
    k.landship(R(119), C(8)),
    k.air(1_616, 'enemy_torpedo_bomber', 2, 56, 'carrier_launch_right', 0),
    k.ground(R(127), 'enemy_heavy_crawler', C(14)),
    k.air(1_744, 'enemy_cryo_interceptor', 3, 18, 'pincer_dive_right', 2_560, { minThreatRank: 1 }),
    k.air(1_744, 'enemy_cryo_mine_drone', 2, 36, 'sweep_right_low', 2_048),
    k.fuelDepot(R(135), C(12)),
    // Squadron 4: mirror barrel loops over the rust pipeline complex.
    k.air(1_872, 'enemy_cryo_interceptor', 3, 18, 'ace_loop_cw', 2_560, { formationId: 4 }),
    k.air(1_872, 'enemy_cryo_interceptor', 3, 18, 'ace_loop_ccw', -2_560, { formationId: 4 }),
    // Glacier Bomb Depot on the rust pipeline depot pad (r143).
    k.bombDepot(R(143), C(8)),
    k.air(2_000, 'enemy_torpedo_bomber', 2, 56, 'carrier_launch_right', 0),
    // Glacier Hangar #2 beside the pumping station (r151, 1_408 px from Hangar #1).
    k.hangar(R(151), C(6)),
    k.air(2_128, 'enemy_cryo_interceptor', 4, 12, 'uturn_center_right', 2_048),
    k.ground(R(159), 'enemy_radar_spire', C(14)),
    k.air(2_256, 'enemy_scout_fighter', 4, 12, 's_curve_right', -2_048),
    k.ground(R(167), 'enemy_turret_grid_node', C(5)),
    // Squadron 5: mirror dive hooks over the pipeline crevasse bridge.
    k.air(2_384, 'enemy_flank_interceptor', 2, 18, 'dive_hook_left', -2_048, { formationId: 5 }),
    k.air(2_384, 'enemy_flank_interceptor', 2, 18, 'dive_hook_right', 2_048, { formationId: 5 }),
    k.ground(R(175), 'enemy_shutter_bunker', C(13)),
    k.air(2_512, 'enemy_cryo_interceptor', 4, 14, 'pincer_left_to_right', -2_560),
    k.ground(R(183), 'enemy_heavy_crawler', C(6)),
    k.air(2_640, 'enemy_torpedo_bomber', 3, 18, 'pincer_left_to_right', -2_560),
    // Snow-vehicle & pipeline bunker corridor (r189..265): ROM 0x30 snow-vehicle push + pipeline bunkers.
    k.ground(R(191), 'enemy_light_tank', C(5), { count: 2, spacingTicks: LOOSE }),
    // Squadron 6: mirror cross-screen pincers down the twin pipeline corridor.
    k.air(2_768, 'enemy_cryo_interceptor', 3, 18, 'pincer_left_to_right', -2_560, { formationId: 6 }),
    k.air(2_768, 'enemy_cryo_interceptor', 3, 18, 'pincer_right_to_left', 2_560, { formationId: 6 }),
    k.ground(R(199), 'enemy_heavy_tank', C(15)),
    k.air(2_896, 'enemy_scout_fighter', 4, 12, 's_curve_left', 2_048),
    k.ground(R(207), 'enemy_shutter_bunker', C(4)),
    k.air(3_024, 'enemy_cryo_mine_drone', 2, 36, 'uturn_left_high', -2_048),
    k.ground(R(215), 'enemy_aa_turret', C(14)),
    k.ground(R(221), 'enemy_turret_grid_node', C(5)),
    // S9 Elite Mini-Boss (~67.0% scroll): Cryo Command Gunship holding over the pipeline corridor (ROM 0x59).
    k.hover(3_216, 'enemy_glacier_gunship', C(10), { hpScaleBps: 56_000, isMiniBoss: true, guaranteedDrop: 'medal_cache' }),
    k.ground(R(227), 'enemy_light_tank', C(15), { count: 2, spacingTicks: LOOSE }),
    k.ground(R(233), 'enemy_radar_spire', C(4)),
    k.air(3_408, 'enemy_scout_fighter', 4, 16, 'sweep_left_low', 0),
    // Glacier Heavy #2: armored snow landship rolling down the twin pipeline corridor (twin welded barbette pods).
    k.landship(R(239), C(9)),
    k.air(3_536, 'enemy_flank_interceptor', 2, 35, 'flank_entry_right', 3_072, { minThreatRank: 1 }),
    k.air(3_536, 'enemy_cryo_interceptor', 3, 16, 'pincer_dive_left', -2_560),
    k.fuelDepot(R(247), C(10)),
    // Red Blimp #2 -> guaranteed Power pickup before `boss_c9_hovercraft_trio`.
    k.redBlimp(3_664, 6_500),
    // Glacier Hangar #3 on the north pipeline terminus (r255, 1_728 px from Hangar #2).
    k.hangar(R(255), C(8)),
    k.air(3_792, 'enemy_torpedo_bomber', 2, 56, 'carrier_launch_left', 0),
    k.ground(R(263), 'enemy_heavy_crawler', C(14)),
    // Broad Open Glacial Plain (r266..299): final snow armor & cryo wings into `boss_c9_hovercraft_trio`.
    k.air(3_920, 'enemy_cryo_interceptor', 4, 16, 'ace_loop_cw', 2_560),
    k.ground(R(271), 'enemy_aa_turret', C(5)),
    k.air(4_048, 'enemy_scout_fighter', 4, 12, 's_curve_left', 2_048),
    k.ground(R(279), 'enemy_turret_grid_node', C(13)),
    k.air(4_176, 'enemy_flank_interceptor', 2, 35, 'rear_climb_right', -2_048, { coopOnly: true }),
    k.air(4_176, 'enemy_cryo_interceptor', 3, 14, 'dive_hook_left', -2_048),
    k.ground(R(287), 'enemy_heavy_tank', C(6)),
    k.air(4_304, 'enemy_cryo_interceptor', 4, 12, 'uturn_center_right', 2_048),
    k.ground(R(295), 'enemy_light_tank', C(13), { count: 2, spacingTicks: LOOSE }),
    // Squadron 7: mirror pincers across the boss glacier plain.
    k.air(4_432, 'enemy_cryo_interceptor', 3, 18, 'pincer_left_to_right', -2_560, { formationId: 7 }),
    k.air(4_432, 'enemy_cryo_interceptor', 3, 18, 'pincer_right_to_left', 2_560, { formationId: 7 }),
    k.ground(4_496, 'enemy_shutter_bunker', C(5)),
    k.air(4_560, 'enemy_torpedo_bomber', 2, 56, 'carrier_launch_right', 0),
    k.ground(4_624, 'enemy_heavy_crawler', C(12)),
    k.air(4_696, 'enemy_cryo_interceptor', 4, 12, 's_curve_right', -2_048),
  ];
}

/* ------------------------------------------------------------------ */
/* Stage 10 — CITADEL STRONGHOLD (`classic_s10`, 300r / 4_800px)       */
/* 1990 Fire Shark Stage 10: outer harbor & bridge breach -> brick &   */
/* steel fortress interior + canal locks -> `boss_c10_mega_fortress`.  */
/* ------------------------------------------------------------------ */

const S10_HP = 15_500; // 1.55x — crisp climax without bullet-sponge drag

function buildStage10Events(): ScrollSpawnEventDef[] {
  const k = stageKit(S10_HP);
  return [
    // Fortress Gatehouse Breach (r23..107, 100% solid brick & armor deck c0..19; outer harbor & bridge r0..19 scroll below).
    // Squadron 1: mirror elite opening sweeps over the citadel ramparts (ROM 0x3B massive opening wave).
    k.air(16, 'enemy_aegis_ace', 3, TIGHT, 'sweep_right_wave', -2_560, { formationId: 1 }),
    k.air(16, 'enemy_aegis_ace', 3, TIGHT, 'sweep_left_wave', 2_560, { formationId: 1 }),
    k.ground(R(25), 'enemy_citadel_flak_turret', C(5)),
    k.air(144, 'enemy_citadel_rail_drone', 2, 36, 'rear_climb_left', 2_048),
    k.ground(R(31), 'enemy_heavy_tank', C(14)),
    k.air(208, 'enemy_sky_frigate', 1, 0, 'bomber_cruise_sweep', 0),
    // Squadron 2: mirror dive hooks over the forward fortress hall.
    k.air(336, 'enemy_aegis_ace', 3, 18, 'dive_hook_left', -2_048, { formationId: 2 }),
    k.air(336, 'enemy_aegis_ace', 3, 18, 'dive_hook_right', 2_048, { formationId: 2 }),
    k.ground(R(39), 'enemy_heavy_tank', C(6)),
    k.air(464, 'enemy_aegis_ace', 4, 14, 'pincer_left_to_right', -2_560),
    k.fuelDepot(R(47), C(6)),
    k.air(592, 'enemy_sky_frigate', 1, 0, 'bomber_pause_broadside', 0),
    k.air(592, 'enemy_flank_interceptor', 2, 35, 'rear_climb_right', -2_048, { coopOnly: true }),
    k.ground(R(55), 'enemy_citadel_flak_turret', C(14)),
    k.air(720, 'enemy_citadel_rail_drone', 2, 36, 'sweep_left_wave', 2_560),
    // Citadel Hangar #1 (ROM 0x43 fortress landmark).
    k.hangar(R(63), C(5)),
    k.air(848, 'enemy_aegis_ace', 4, 12, 's_curve_left', 2_048),
    k.ground(R(71), 'enemy_heavy_turret', C(4)),
    // Citadel Heavy #1: fortress siege landship on the armor deck (r79 is 100% solid, twin welded barbette pods).
    k.landship(R(79), C(12)),
    k.air(976, 'enemy_torpedo_bomber', 2, 56, 'carrier_launch_right', 0),
    k.ground(R(87), 'enemy_shutter_bunker', C(5)),
    // Red Blimp #1 -> guaranteed Power pickup.
    k.redBlimp(1_104, 3_200),
    k.air(1_104, 'enemy_flank_interceptor', 2, 35, 'flank_entry_left', -3_072, { coopOnly: true }),
    k.truckConvoy(R(95), C(10)),
    k.air(1_232, 'enemy_aegis_ace', 4, 14, 'uturn_left_high', -2_048),
    k.ground(R(103), 'enemy_light_tank', C(14), { count: 2, spacingTicks: LOOSE }),
    k.air(1_360, 'enemy_heavy_gunship', 1, 0, 'bomber_pause_broadside', 0),
    k.air(1_360, 'enemy_aegis_ace', 3, 18, 'pincer_dive_right', 2_560, { minThreatRank: 1 }),
    // Fortress Interior Canal Locks (r108..174): solid armor deck c5..14, east canal water c16..19 on r124..139 & r147..165.
    k.ground(R(111), 'enemy_citadel_flak_turret', C(12)),
    k.air(1_488, 'enemy_aegis_ace', 4, 14, 'pincer_right_to_left', 2_560),
    k.ground(R(119), 'enemy_heavy_tank', C(6)),
    k.air(1_616, 'enemy_citadel_rail_drone', 2, 36, 'flank_entry_left', -3_072),
    k.fuelDepot(R(127), C(10)),
    // East interior canal gunboat patrol strictly on water (`c17`, r128)!
    k.sea(R(128), 'enemy_gunboat', C(17)),
    k.air(1_744, 'enemy_torpedo_bomber', 2, 56, 'carrier_launch_left', 0),
    k.ground(R(135), 'enemy_heavy_turret', C(12)),
    // Squadron 3: mirror barrel loops over the canal locks.
    k.air(1_872, 'enemy_aegis_ace', 4, 18, 'ace_loop_cw', 2_560, { formationId: 3 }),
    k.air(1_872, 'enemy_aegis_ace', 4, 18, 'ace_loop_ccw', -2_560, { formationId: 3 }),
    k.ground(R(143), 'enemy_citadel_flak_turret', C(10)),
    k.air(2_000, 'enemy_torpedo_bomber', 2, 56, 'carrier_launch_right', 0),
    // Citadel Hangar #2 on the central lock island (r151 c7..9 solid deck; 1_408 px from Hangar #1).
    k.hangar(R(151), C(8)),
    // East interior canal gunboat patrol strictly on water (`c18`, r152 & r160)!
    k.sea(R(152), 'enemy_gunboat', C(18)),
    k.air(2_128, 'enemy_aegis_ace', 4, 14, 'pincer_right_to_left', 2_560),
    k.sea(R(160), 'enemy_gunboat', C(17)),
    k.air(2_176, 'enemy_super_bomber', 1, 0, 'bomber_cruise_sweep', 0),
    k.ground(R(167), 'enemy_shutter_bunker', C(6)),
    k.air(2_256, 'enemy_sky_frigate', 1, 0, 'bomber_pause_broadside', 0),
    k.air(2_256, 'enemy_flank_interceptor', 2, 35, 'rear_climb_right', -2_048, { coopOnly: true }),
    // Inner Citadel Stronghold (r175..299, 100% solid brick & steel decks c0..19).
    k.ground(R(175), 'enemy_citadel_flak_turret', C(14)),
    // Squadron 4: mirror dive hooks over the steel reactor halls.
    k.air(2_384, 'enemy_aegis_ace', 3, 18, 'dive_hook_left', -2_048, { formationId: 4 }),
    k.air(2_384, 'enemy_aegis_ace', 3, 18, 'dive_hook_right', 2_048, { formationId: 4 }),
    k.ground(R(183), 'enemy_heavy_crawler', C(6)),
    k.air(2_512, 'enemy_aegis_ace', 4, 12, 's_curve_left', 2_048),
    k.ground(R(191), 'enemy_heavy_turret', C(13)),
    k.air(2_640, 'enemy_citadel_rail_drone', 2, 36, 'sweep_right_low', 2_048),
    // Squadron 5: mirror cross-screen pincers over the inner stronghold.
    k.air(2_768, 'enemy_aegis_ace', 4, 18, 'pincer_left_to_right', -2_560, { formationId: 5 }),
    k.air(2_768, 'enemy_aegis_ace', 4, 18, 'pincer_right_to_left', 2_560, { formationId: 5 }),
    // Citadel Heavy #2: inner stronghold landship (r199 is 100% solid, twin welded barbette pods).
    k.landship(R(199), C(9)),
    k.air(2_896, 'enemy_heavy_gunship', 1, 0, 'bomber_pause_broadside', 0),
    k.air(2_896, 'enemy_aegis_ace', 3, 18, 'pincer_dive_left', -2_560, { minThreatRank: 1 }),
    k.ground(R(207), 'enemy_light_tank', C(14), { count: 2, spacingTicks: LOOSE }),
    k.air(3_024, 'enemy_aegis_ace', 4, 14, 'uturn_center_right', 2_048),
    k.ground(R(215), 'enemy_citadel_flak_turret', C(5)),
    // S10 Penultimate Elite Mini-Boss (~66.7% scroll): Citadel Dread-Frigate holding over the steel deck (ROM 0x59).
    k.hover(3_200, 'enemy_sky_frigate', C(10), { hpScaleBps: 65_000, isMiniBoss: true, guaranteedDrop: 'medal_cache' }),
    k.ground(R(226), 'enemy_heavy_tank', C(14)),
    // Citadel Hangar #3 on the inner armor bay (r231; 1_280 px from Hangar #2).
    k.hangar(R(231), C(14)),
    k.air(3_408, 'enemy_aegis_ace', 4, 12, 's_curve_right', -2_048),
    k.air(3_408, 'enemy_torpedo_bomber', 2, 56, 'carrier_launch_left', 0),
    k.fuelDepot(R(239), C(5)),
    k.air(3_536, 'enemy_citadel_rail_drone', 2, 36, 'sweep_left_low', -2_560),
    k.ground(R(247), 'enemy_heavy_turret', C(6)),
    // Squadron 6 + Red Blimp #2: mirror barrel loops and final Power pickup before the Mega-Fortress.
    k.redBlimp(3_664, 6_800),
    k.air(3_664, 'enemy_aegis_ace', 4, 18, 'ace_loop_cw', 2_560, { formationId: 6 }),
    k.air(3_664, 'enemy_aegis_ace', 4, 18, 'ace_loop_ccw', -2_560, { formationId: 6 }),
    k.ground(R(255), 'enemy_citadel_flak_turret', C(14)),
    k.air(3_792, 'enemy_sky_frigate', 1, 0, 'bomber_pause_broadside', 0),
    k.ground(R(263), 'enemy_shutter_bunker', C(9)),
    k.air(3_920, 'enemy_torpedo_bomber', 2, 56, 'carrier_launch_right', 0),
    // Final Fortress Courtyard (r266..299, 100% solid brick & steel decks): elite escort into `boss_c10_mega_fortress`.
    k.ground(R(271), 'enemy_heavy_crawler', C(5)),
    k.air(4_048, 'enemy_citadel_rail_drone', 2, 36, 'rear_climb_left', 2_048),
    k.ground(R(279), 'enemy_citadel_flak_turret', C(14)),
    // Squadron 7: mirror cross-screen pincers over the Mega-Fortress courtyard.
    k.air(4_176, 'enemy_aegis_ace', 4, 18, 'pincer_left_to_right', -2_560, { formationId: 7 }),
    k.air(4_176, 'enemy_aegis_ace', 4, 18, 'pincer_right_to_left', 2_560, { formationId: 7 }),
    k.ground(R(287), 'enemy_heavy_tank', C(6)),
    k.air(4_304, 'enemy_sky_frigate', 1, 0, 'bomber_cruise_sweep', 0),
    k.ground(R(295), 'enemy_heavy_turret', C(13)),
    k.air(4_432, 'enemy_scout_fighter', 4, 12, 's_curve_right', -2_048),
    k.ground(4_496, 'enemy_aa_turret', C(7)),
    k.air(4_560, 'enemy_citadel_rail_drone', 2, 36, 'sweep_right_wave', -2_560),
    k.ground(4_624, 'enemy_citadel_flak_turret', C(12)),
    k.air(4_696, 'enemy_aegis_ace', 3, 14, 'uturn_left_high', -2_048),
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
  trackId: 'bgm_classic_s1',
  bossTrackId: 'bgm_classic_s1',
  techTier: 2,
  bossId: 'boss_c6_super_bomber',
  /** v0.9 c1 (was 11_400 on main; 19_400 at the v0.9 b1 interim): effective Refit boss HP `20_972.8`, monotonic C2 → C10; `average` human-bot Fire Shark fights ~44 s. */
  bossHpMultBps: 22_600,
  clearNoHitBonusScore: 10,
  clearXpReward: 220,
  displayName: 'DUNES & TRENCH MAZE',
  actLabel: 'CLASSIC // STAGE 06',
  segments: [scrollMap(buildStage6Events(), classicStageTotalScrollPx('classic_s6')), bossSegment('boss_c6_super_bomber')],
  tilemap: CLASSIC_TILEMAPS.classic_s6,
};

export const CLASSIC_STAGE_7: SectorDef<'classic_s7'> = {
  id: 'classic_s7',
  index: 6,
  actIndex: 2,
  trackId: 'bgm_classic_s2',
  bossTrackId: 'bgm_classic_s2',
  techTier: 2,
  bossId: 'boss_c7_bomber_trio',
  /** v0.9 c1 (was 11_700 on main; 20_500 at the v0.9 b1 interim): effective Refit boss HP `21_120`, monotonic C2 → C10; `average` human-bot Fire Shark fights ~40 s. */
  bossHpMultBps: 22_000,
  clearNoHitBonusScore: 10,
  clearXpReward: 240,
  displayName: 'METROPOLIS & CANAL',
  actLabel: 'CLASSIC // STAGE 07',
  segments: [scrollMap(buildStage7Events(), classicStageTotalScrollPx('classic_s7')), bossSegment('boss_c7_bomber_trio')],
  tilemap: CLASSIC_TILEMAPS.classic_s7,
};

export const CLASSIC_STAGE_8: SectorDef<'classic_s8'> = {
  id: 'classic_s8',
  index: 7,
  actIndex: 3,
  trackId: 'bgm_classic_s3',
  bossTrackId: 'bgm_classic_s3',
  techTier: 3,
  bossId: 'boss_c8_carrier',
  /** v0.9 c1 (was 14_500 on main; 24_200 at the v0.9 b1 interim): effective Refit boss HP `21_216`, monotonic C2 → C10; `average` human-bot Fire Shark fights ~46 s. */
  bossHpMultBps: 26_000,
  clearNoHitBonusScore: 10,
  clearXpReward: 260,
  displayName: 'REEF ARMADA',
  actLabel: 'CLASSIC // STAGE 08',
  segments: [scrollMap(buildStage8Events(), classicStageTotalScrollPx('classic_s8')), bossSegment('boss_c8_carrier')],
  tilemap: CLASSIC_TILEMAPS.classic_s8,
};

export const CLASSIC_STAGE_9: SectorDef<'classic_s9'> = {
  id: 'classic_s9',
  index: 8,
  actIndex: 3,
  trackId: 'bgm_classic_s4',
  bossTrackId: 'bgm_classic_s4',
  techTier: 3,
  bossId: 'boss_c9_hovercraft_trio',
  /** v0.9 c1 (was 7_500 on main; 12_400 at the v0.9 b1 interim): effective Refit boss HP `21_299.2`, monotonic C2 → C10; `average` human-bot Fire Shark fights ~45 s. */
  bossHpMultBps: 12_800,
  clearNoHitBonusScore: 10,
  clearXpReward: 280,
  displayName: 'GLACIER & PIPELINES',
  actLabel: 'CLASSIC // STAGE 09',
  segments: [scrollMap(buildStage9Events(), classicStageTotalScrollPx('classic_s9')), bossSegment('boss_c9_hovercraft_trio')],
  tilemap: CLASSIC_TILEMAPS.classic_s9,
};

export const CLASSIC_STAGE_10: SectorDef<'classic_s10'> = {
  id: 'classic_s10',
  index: 9,
  actIndex: 3,
  trackId: 'bgm_classic_s5',
  bossTrackId: 'bgm_classic_s5',
  techTier: 3,
  bossId: 'boss_c10_mega_fortress',
  /**
   * v0.9 g1 (was 22_300 in c1, 10_700 on main): effective Refit boss HP `32_680.8`, sized by fight length (owner call):
   * with the quad turret off the core's column, `average` human-bot Fire Shark fights 65.1 s (96 seeds; 54.3 s at 22_300).
   * 3-phase finale; exempt from the C2–C9 HP ladder and the 70 s analytic band.
   */
  bossHpMultBps: 26_700,
  clearNoHitBonusScore: 10,
  clearXpReward: 320,
  displayName: 'CITADEL STRONGHOLD',
  actLabel: 'CLASSIC // STAGE 10',
  segments: [scrollMap(buildStage10Events(), classicStageTotalScrollPx('classic_s10')), bossSegment('boss_c10_mega_fortress')],
  tilemap: CLASSIC_TILEMAPS.classic_s10,
};

export const CLASSIC_STAGES_6_TO_10 = {
  classic_s6: CLASSIC_STAGE_6,
  classic_s7: CLASSIC_STAGE_7,
  classic_s8: CLASSIC_STAGE_8,
  classic_s9: CLASSIC_STAGE_9,
  classic_s10: CLASSIC_STAGE_10,
} as const;
