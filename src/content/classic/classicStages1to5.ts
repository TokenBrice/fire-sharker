// Fire Sharker v0.6 — Classic Campaign Phase B Seat 0: hand-crafted balanced Classic Stages 1–5 (`C2-Stages1to5`).
//
// Pure authored content: 100% deterministic integer-only TypeScript (ZERO `Math.*`, ZERO float literals,
// ZERO PixiJS/DOM) over the 20-column landmark tilemaps of `classicTilemaps.ts`.
//
// Geometry contract (see `classicTilemaps.ts`):
//   - A `scroll_ground` unit authored at `(xFracBps, atScrollPx)` with `entryOffsetFx: 0` enters at the top
//     edge (`worldY = atScrollPx + 360`), so its tile is exactly `classicTileAtScroll(sectorId, xFracBps, atScrollPx)`
//     (members of a spaced wave trail by `spacingTicks` px of scroll and `xStepBps` of lane).
//   - Rows `0..22` are already on-screen at `scrollPx = 0`; row `R >= 23` sits on the spawn line at `16 * R - 352`.
//   - Column `c` spans `[c * 500, (c + 1) * 500)` bps; `colX(c)` is its hull centre (`c * 500 + 250`).
//   - Sea hulls only ever sit on `WATER_DEEP` / `WATER_SHALLOW`, destructible bridges strictly on `BRIDGE`.
//
// Pacing & economy (every stage):
//   - Solo T0 stage enemies ascend `110..122 -> 118..130 -> 125..138 -> 134..148 -> 142..156`.
//   - First solo spawn `<= 48 px`, max inter-spawn gap `<= 120 px`, tail before the boss `<= 140 px`.
//   - 3 Red Blimps (~16% / ~46% / ~76% scroll) carry the Power curve (Lv 2 within ~15-20 s of Stage 1,
//     Lv 3 before Boss 1); Retrofit Zeppelins only on Stage 2 & 5 (~52%), the Bomb Depot only on Stage 3.
//   - 5–7 tracked `formationId` squadrons (`medal_cache`, never `power`), 1 Elite Mini-Boss at ~68% scroll,
//     1–2 turret-linked heavy vehicles with socket-exact `enemy_heavy_turret` pods, 1–2 destructible bridges
//     and at most 2 destructible hangars (`>= 600 px` apart) per stage.
//   - Stage HP scale `6_000 -> 8_500 -> 11_000 -> 14_000 -> 17_500` bps (0.60x crisp Lv 1 popcorn on
//     Stage 1); Zeppelins, P-carriers, depots and supply caches stay exempt at `10_000`.
import { SCROLL_BASE_FX } from '../../sim/constants';
import { CLASSIC_TILEMAPS, classicColCenterBps } from './classicTilemaps';
import { BGM_BOSS_SECTOR } from '../types';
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

/** Hull centre of tile column `c` (`c * 500 + 250` bps), i.e. `classicColCenterBps(c)`. */
function colX(col: number): number {
  return classicColCenterBps(col);
}

/** Socket-exact barbette pods welded onto `enemy_heavy_landship` (rear / front turret rings). */
const LANDSHIP_TURRETS: readonly LinkedTurretMountDef[] = [
  { offsetXFx: 0, offsetYFx: -1_536 },
  { offsetXFx: 0, offsetYFx: 1_280 },
];

/** Socket-exact barbette pods welded onto `enemy_heavy_cruiser` (stern / bow turret rings). */
const CRUISER_TURRETS: readonly LinkedTurretMountDef[] = [
  { offsetXFx: 0, offsetYFx: -3_712 },
  { offsetXFx: 0, offsetYFx: 2_816 },
];

/** Left-edge spline flocks stagger further left (never back onto the playfield). */
const X_STEP_LEFT = -512;
/** Right-edge spline flocks stagger further right. */
const X_STEP_RIGHT = 512;

const H_S1 = 6_000;
const H_S2 = 8_500;
const H_S3 = 11_000;
const H_S4 = 14_000;
const H_S5 = 17_500;
/** Exempt economy / cache scale shared by P-carriers, Zeppelins, depots and supply caches. */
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

/** Single scrolling ground / sea hull on its authored tile column. */
function ground(atScrollPx: number, enemyId: EnemyId, xFracBps: number, hpScaleBps: number, extra: WaveExtras = {}): ScrollSpawnEventDef {
  return baseWave(atScrollPx, enemyId, 1, 0, xFracBps, 0, hpScaleBps, 'scroll_ground', 0, extra);
}

/** Scrolling ground / sea column: `count` hulls trailing by `spacingTicks` px and `xStepBps` of lane. */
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
  return baseWave(atScrollPx, enemyId, count, spacingTicks, -1, xStepBps, hpScaleBps, 'spline', 0, { splineId, ...extra });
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
/* Stage 1 — COASTAL AIRFIELD (`emerald_foothills`, 256 rows)          */
/* ------------------------------------------------------------------ */
/*
 * Corridors used (see `CLASSIC_LANDMARK_CORRIDORS.classic_s1`):
 *   r21..24 tarmac coastal pad c8..11 · r25..95 meadow highway ROAD_V c8..11 (tarmac turnouts r33..40 c4..7,
 *   r68..74 c4..7, r72..80 c12..15) · coastal river r57..62 (water c0..7 / c12..19, BRIDGE c8..11) ·
 *   r96..175 airfield TARMAC aprons c3..7 & c12..16 + RUNWAY c8..11 · r184..229 river valley (water c8..11,
 *   BRIDGE r198..200 & r218..220, tarmac pads r189..195 c3..6, r206..214 c13..16, r222..228 c3..6) ·
 *   r236..255 fortress plaza (FORTRESS_WALL r237..242, TARMAC c3..16, RUNWAY r244..251 c8..11).
 */
const S1_EVENTS: readonly ScrollSpawnEventDef[] = [
  // Opening: coastal staging-pad infantry, a two-flock biplane cross-sweep and the first highway tanks.
  groundColumn(0, 'enemy_infantry_squad', 3, 12, colX(9), 500, H_S1),
  flock(8, 'enemy_scout_fighter', 'sweep_right_wave', 4, 16, X_STEP_LEFT, H_S1, { formationId: 1, ...SQUADRON }),
  ground(24, 'enemy_light_tank', colX(5), H_S1),
  ground(40, 'enemy_aa_turret', colX(13), H_S1),
  flock(64, 'enemy_scout_fighter', 'sweep_left_wave', 4, 14, X_STEP_RIGHT, H_S1, { formationId: 2, ...SQUADRON }),
  groundColumn(96, 'enemy_infantry_squad', 2, 14, colX(5), 500, H_S1),
  groundColumn(128, 'enemy_light_tank', 2, 24, colX(6), 2_000, H_S1),
  ground(176, 'enemy_aa_turret', colX(4), H_S1),
  ground(208, 'enemy_heavy_tank', colX(5), H_S1),
  ground(304, 'enemy_fuel_depot', colX(6), H_ECONOMY),
  flock(352, 'enemy_flank_interceptor', 'pincer_left_to_right', 2, 40, -2_560, H_S1, { coopOnly: true }),
  flock(416, 'enemy_scout_fighter', 'pincer_dive_right', 2, 16, X_STEP_RIGHT, H_S1),
  groundColumn(480, 'enemy_infantry_squad', 2, 16, colX(14), -500, H_S1),
  ground(544, 'enemy_heavy_tank', colX(3), H_S1),
  // Coastal river inlet: riveted steel BRIDGE (r57..62) flanked by two river gunboats.
  ground(584, 'enemy_destructible_bridge', colX(9), H_S1),
  groundColumn(608, 'enemy_gunboat', 2, 24, colX(3), 0, H_S1),
  hover(656, 'enemy_red_blimp', colX(5), H_ECONOMY, ENTRY_BLIMP_FX),
  flock(736, 'enemy_scout_fighter', 'sweep_right_low', 2, 16, X_STEP_RIGHT, H_S1),
  ground(784, 'enemy_aa_turret', colX(5), H_S1),
  ground(824, 'enemy_fuel_depot', colX(6), H_ECONOMY),
  groundColumn(872, 'enemy_infantry_squad', 2, 14, colX(15), 0, H_S1),
  ground(976, 'enemy_heavy_tank', colX(14), H_S1),
  flock(1024, 'enemy_flank_interceptor', 'pincer_right_to_left', 3, 14, X_STEP_RIGHT, H_S1, { minThreatRank: 1 }),
  ground(1072, 'enemy_aa_turret', colX(4), H_S1),
  // Airfield Complex: west-apron hangar, twin-turret siege landship on the apron edge, runway convoys.
  ground(1168, 'enemy_destructible_hangar', colX(5), H_S1),
  ground(1248, 'enemy_heavy_landship', colX(5), H_S1, { linkedTurrets: LANDSHIP_TURRETS }),
  groundColumn(1296, 'enemy_aa_turret', 2, 20, colX(3), 4_000, H_S1),
  flock(1408, 'enemy_scout_fighter', 'dive_hook_left', 2, 14, X_STEP_RIGHT, H_S1),
  ground(1456, 'enemy_supply_convoy_truck', colX(9), H_ECONOMY),
  flock(1504, 'enemy_scout_fighter', 'rear_climb_left', 2, 20, 0, H_S1, { coopOnly: true }),
  flock(1552, 'enemy_scout_fighter', 'sweep_right_wave', 4, 16, X_STEP_LEFT, H_S1, { formationId: 3, ...SQUADRON }),
  ground(1656, 'enemy_fuel_depot', colX(6), H_ECONOMY),
  groundColumn(1760, 'enemy_light_tank', 2, 24, colX(13), -2_000, H_S1),
  flock(1808, 'enemy_flank_interceptor', 'pincer_dive_left', 2, 16, X_STEP_LEFT, H_S1),
  ground(1856, 'enemy_heavy_tank', colX(15), H_S1),
  hover(1888, 'enemy_red_blimp', colX(8), H_ECONOMY, ENTRY_BLIMP_FX),
  flock(1920, 'enemy_scout_fighter', 's_curve_left', 2, 18, X_STEP_RIGHT, H_S1),
  flock(2032, 'enemy_flank_interceptor', 'uturn_right_high', 2, 16, X_STEP_LEFT, H_S1),
  flock(2128, 'enemy_scout_fighter', 'sweep_left_wave', 4, 14, X_STEP_RIGHT, H_S1, { formationId: 4, ...SQUADRON }),
  groundColumn(2176, 'enemy_infantry_squad', 2, 14, colX(14), -500, H_S1),
  groundColumn(2224, 'enemy_light_tank', 2, 20, colX(4), 5_000, H_S1),
  ground(2280, 'enemy_destructible_hangar', colX(14), H_S1),
  flock(2320, 'enemy_scout_fighter', 'ace_loop_ccw', 3, 16, X_STEP_LEFT, H_S1, { minThreatRank: 1 }),
  ground(2368, 'enemy_aa_turret', colX(5), H_S1),
  flock(2416, 'enemy_flank_interceptor', 'pincer_dive_right', 2, 40, X_STEP_RIGHT, H_S1, { coopOnly: true }),
  ground(2464, 'enemy_heavy_tank', colX(5), H_S1),
  flock(2504, 'enemy_scout_fighter', 'dive_hook_right', 2, 14, X_STEP_LEFT, H_S1),
  // River valley: gunboats on the water c8..11, tarmac artillery pads on both solid banks.
  groundColumn(2608, 'enemy_gunboat', 2, 24, colX(9), 0, H_S1),
  ground(2688, 'enemy_heavy_tank', colX(5), H_S1),
  ground(2720, 'enemy_aa_turret', colX(15), H_S1),
  // S1 Elite Mini-Boss: Iron Vanguard Gunship (800 HP, <= 12 s par TTK at Lv 2-3 Spread), 67.6% scroll.
  hover(2768, 'enemy_heavy_gunship', colX(5), 25_000, ENTRY_GUNSHIP_FX, { isMiniBoss: true, guaranteedDrop: 'medal_cache' }),
  flock(2800, 'enemy_scout_fighter', 'pincer_right_to_left', 2, 16, X_STEP_RIGHT, H_S1),
  ground(2848, 'enemy_destructible_bridge', colX(10), H_S1),
  groundColumn(2880, 'enemy_light_tank', 2, 20, colX(4), 4_000, H_S1),
  ground(2928, 'enemy_heavy_tank', colX(14), H_S1),
  flock(2976, 'enemy_scout_fighter', 'sweep_right_wave', 4, 16, X_STEP_LEFT, H_S1, { formationId: 5, ...SQUADRON }),
  ground(3024, 'enemy_gunboat', colX(10), H_S1),
  ground(3064, 'enemy_aa_turret', colX(14), H_S1),
  hover(3113, 'enemy_red_blimp', colX(7), H_ECONOMY, ENTRY_BLIMP_FX),
  flock(3144, 'enemy_flank_interceptor', 'flank_entry_left', 2, 16, X_STEP_LEFT, H_S1),
  ground(3256, 'enemy_aa_turret', colX(15), H_S1),
  groundColumn(3336, 'enemy_infantry_squad', 2, 14, colX(9), 500, H_S1),
  ground(3376, 'enemy_heavy_tank', colX(14), H_S1),
  // Mirror left + right pincer pair sharing one tracked squadron (Squadron-Wipe Bonus #6).
  flock(3408, 'enemy_flank_interceptor', 'pincer_left_to_right', 2, 16, -1_024, H_S1, { formationId: 6, ...SQUADRON }),
  flock(3408, 'enemy_flank_interceptor', 'pincer_right_to_left', 2, 16, 1_024, H_S1, { formationId: 6, ...SQUADRON }),
  // Fortress plaza: second siege landship on the rampart wall, then the runway rearguard.
  ground(3488, 'enemy_heavy_landship', colX(5), H_S1, { linkedTurrets: LANDSHIP_TURRETS }),
  hover(3504, 'enemy_missile_corvette', colX(8), H_S1, ENTRY_CORVETTE_FX),
  groundColumn(3552, 'enemy_light_tank', 2, 24, colX(6), 4_000, H_S1),
  flock(3648, 'enemy_scout_fighter', 's_curve_right', 2, 18, X_STEP_LEFT, H_S1),
  flock(3696, 'enemy_flank_interceptor', 'pincer_left_to_right', 2, 18, X_STEP_LEFT, H_S1),
  ground(3792, 'enemy_heavy_tank', colX(10), H_S1),
  flock(3840, 'enemy_scout_fighter', 'dive_hook_left', 2, 14, X_STEP_RIGHT, H_S1),
  groundColumn(3936, 'enemy_infantry_squad', 2, 12, colX(8), 500, H_S1),
  flock(3980, 'enemy_scout_fighter', 'sweep_right_wave', 4, 16, X_STEP_LEFT, H_S1, { formationId: 7, ...SQUADRON }),
];

export const CLASSIC_STAGE_1: SectorDef<'classic_s1'> = {
  id: 'classic_s1',
  index: 0,
  actIndex: 1,
  actSalvageBps: 10_000,
  trackId: 'bgm_sector1',
  bossTrackId: BGM_BOSS_SECTOR,
  techTier: 1,
  bossId: 'boss_s1_colossus',
  clearNoHitBonusSalvage: 10,
  clearXpReward: 120,
  segments: [scrollMap(4_096, S1_EVENTS), { kind: 'boss', index: 1, bossId: 'boss_s1_colossus', entryTicks: 120 }],
  tilemap: CLASSIC_TILEMAPS.classic_s1 as SectorTilemapDef,
  displayName: 'COASTAL AIRFIELD',
  actLabel: 'CLASSIC // STAGE 01',
};

/* ------------------------------------------------------------------ */
/* Stage 2 — SCORCHED CANYON (`sun_canyon`, 256 rows)                  */
/* ------------------------------------------------------------------ */
/*
 * Corridors used: canyon highway ROAD_V c8..11 throughout · tarmac depots r22..31 c4..7 & r45..54 c12..15 ·
 * oasis troughs r71..78 & r99..106 (water c2..17, BRIDGE c8..11) · mid-oasis pads r83..93 c3..7 & c12..16 ·
 * desert airbase r122..183 TARMAC c3..7 & c12..16 + RUNWAY c8..11 · spillway r207..212 (water, BRIDGE) ·
 * mesa gun decks r216..226 c4..7 & c12..15 · canyon bastion TARMAC r241..255 c3..16.
 */
const S2_EVENTS: readonly ScrollSpawnEventDef[] = [
  groundColumn(0, 'enemy_infantry_squad', 3, 12, colX(9), 500, H_S2),
  flock(8, 'enemy_scout_fighter', 'sweep_left_wave', 4, 14, X_STEP_RIGHT, H_S2, { formationId: 1, ...SQUADRON }),
  ground(24, 'enemy_light_tank', colX(5), H_S2),
  ground(40, 'enemy_rocket_battery', colX(14), H_S2),
  flock(64, 'enemy_scout_fighter', 'sweep_right_wave', 4, 16, X_STEP_LEFT, H_S2, { formationId: 2, ...SQUADRON }),
  flock(96, 'enemy_dune_skimmer', 's_curve_right', 2, 18, X_STEP_LEFT, H_S2),
  groundColumn(128, 'enemy_light_tank', 2, 24, colX(5), 2_000, H_S2),
  ground(176, 'enemy_desert_shutter_bunker', colX(14), H_S2),
  groundColumn(224, 'enemy_infantry_squad', 2, 14, colX(6), 500, H_S2),
  ground(256, 'enemy_aa_turret', colX(5), H_S2),
  flock(304, 'enemy_scout_fighter', 'pincer_dive_right', 2, 16, X_STEP_RIGHT, H_S2),
  flock(352, 'enemy_flank_interceptor', 'pincer_left_to_right', 2, 40, -2_560, H_S2, { coopOnly: true }),
  ground(368, 'enemy_heavy_tank', colX(14), H_S2),
  flock(416, 'enemy_mirage_ace', 'uturn_center_left', 2, 16, X_STEP_LEFT, H_S2),
  groundColumn(464, 'enemy_fuel_depot', 2, 20, colX(13), 500, H_ECONOMY),
  flock(512, 'enemy_scout_fighter', 'dive_hook_left', 2, 14, X_STEP_RIGHT, H_S2),
  groundColumn(560, 'enemy_light_tank', 2, 20, colX(5), -1_000, H_S2),
  ground(608, 'enemy_desert_convoy', colX(9), H_ECONOMY),
  hover(656, 'enemy_red_blimp', colX(5), H_ECONOMY, ENTRY_BLIMP_FX),
  flock(688, 'enemy_dune_skimmer', 'sweep_right_low', 2, 16, X_STEP_RIGHT, H_S2),
  ground(736, 'enemy_aa_turret', colX(14), H_S2),
  // Oasis Trough 1: canyon steel BRIDGE (r71..78) with a biplane flock sweeping over it.
  ground(800, 'enemy_destructible_bridge', colX(9), H_S2),
  flock(824, 'enemy_scout_fighter', 'sweep_right_wave', 4, 16, X_STEP_LEFT, H_S2, { formationId: 3, ...SQUADRON }),
  flock(880, 'enemy_flank_interceptor', 'pincer_dive_left', 2, 16, X_STEP_LEFT, H_S2),
  ground(928, 'enemy_desert_shutter_bunker', colX(14), H_S2),
  ground(976, 'enemy_fuel_depot', colX(5), H_ECONOMY),
  flock(1024, 'enemy_dune_skimmer', 'uturn_right_high', 3, 16, X_STEP_LEFT, H_S2, { minThreatRank: 1 }),
  ground(1072, 'enemy_aa_turret', colX(4), H_S2),
  groundColumn(1168, 'enemy_light_tank', 2, 20, colX(13), -500, H_S2),
  flock(1256, 'enemy_scout_fighter', 's_curve_left', 2, 18, X_STEP_RIGHT, H_S2),
  ground(1360, 'enemy_heavy_tank', colX(14), H_S2),
  flock(1408, 'enemy_dune_skimmer', 'pincer_right_to_left', 2, 16, X_STEP_RIGHT, H_S2),
  ground(1456, 'enemy_desert_shutter_bunker', colX(5), H_S2),
  flock(1504, 'enemy_scout_fighter', 'rear_climb_right', 2, 20, 0, H_S2, { coopOnly: true }),
  flock(1552, 'enemy_scout_fighter', 'sweep_right_wave', 4, 16, X_STEP_LEFT, H_S2, { formationId: 4, ...SQUADRON }),
  // Desert Forward Airbase: rocket battery on the perimeter wall, apron hangar, runway tanks.
  ground(1600, 'enemy_rocket_battery', colX(15), H_S2),
  ground(1656, 'enemy_destructible_hangar', colX(5), H_S2),
  groundColumn(1712, 'enemy_light_tank', 2, 20, colX(14), -500, H_S2),
  flock(1760, 'enemy_scout_fighter', 'dive_hook_right', 2, 14, X_STEP_LEFT, H_S2),
  flock(1808, 'enemy_mirage_ace', 'uturn_center_right', 2, 16, X_STEP_RIGHT, H_S2),
  ground(1856, 'enemy_heavy_tank', colX(6), H_S2),
  hover(1888, 'enemy_red_blimp', colX(8), H_ECONOMY, ENTRY_BLIMP_FX),
  flock(1920, 'enemy_scout_fighter', 's_curve_right', 2, 18, X_STEP_LEFT, H_S2),
  ground(1976, 'enemy_aa_turret', colX(5), H_S2),
  flock(2032, 'enemy_flank_interceptor', 'pincer_left_to_right', 2, 18, X_STEP_LEFT, H_S2),
  ground(2088, 'enemy_desert_convoy', colX(9), H_ECONOMY),
  // Armored Retrofit Zeppelin drifting over the airbase (Stage 2 only, ~52% scroll).
  hover(2129, 'enemy_retrofit_zeppelin', colX(5), H_ECONOMY, ENTRY_ZEPPELIN_FX),
  flock(2160, 'enemy_scout_fighter', 'sweep_left_wave', 4, 14, X_STEP_RIGHT, H_S2, { formationId: 5, ...SQUADRON }),
  groundColumn(2256, 'enemy_aa_turret', 2, 20, colX(5), 3_000, H_S2),
  ground(2304, 'enemy_destructible_hangar', colX(13), H_S2),
  flock(2352, 'enemy_dune_skimmer', 'pincer_dive_left', 3, 16, X_STEP_LEFT, H_S2, { minThreatRank: 1 }),
  flock(2400, 'enemy_scout_fighter', 'pincer_dive_left', 2, 16, X_STEP_LEFT, H_S2),
  ground(2456, 'enemy_desert_shutter_bunker', colX(5), H_S2),
  ground(2504, 'enemy_heavy_tank', colX(15), H_S2),
  groundColumn(2600, 'enemy_infantry_squad', 2, 14, colX(9), 500, H_S2),
  // Red Rock Gauntlet: twin-turret siege landship rolling up the canyon highway.
  ground(2648, 'enemy_heavy_landship', colX(5), H_S2, { linkedTurrets: LANDSHIP_TURRETS }),
  ground(2696, 'enemy_aa_turret', colX(14), H_S2),
  // S2 Elite Mini-Boss: Mirage Vanguard Gunship (960 HP, <= 12 s par TTK at Lv 3 Spread), 68.2% scroll.
  hover(2792, 'enemy_heavy_gunship', colX(5), 30_000, ENTRY_GUNSHIP_FX, { isMiniBoss: true, guaranteedDrop: 'medal_cache' }),
  flock(2832, 'enemy_flank_interceptor', 'pincer_right_to_left', 2, 16, X_STEP_RIGHT, H_S2),
  // Aerial Super Bomber sweeping the canyon skyline.
  flock(2880, 'enemy_super_bomber', 'bomber_cruise_sweep', 1, 0, 0, H_S2),
  groundColumn(2928, 'enemy_light_tank', 2, 20, colX(4), 4_000, H_S2),
  // Mirror left + right pincer pair sharing one tracked squadron (Squadron-Wipe Bonus #6).
  flock(2976, 'enemy_flank_interceptor', 'pincer_left_to_right', 2, 16, -1_024, H_S2, { formationId: 6, ...SQUADRON }),
  flock(2976, 'enemy_flank_interceptor', 'pincer_right_to_left', 2, 16, 1_024, H_S2, { formationId: 6, ...SQUADRON }),
  // Oasis spillway BRIDGE (r207..212).
  ground(3000, 'enemy_destructible_bridge', colX(10), H_S2),
  groundColumn(3072, 'enemy_rocket_battery', 2, 20, colX(4), 3_000, H_S2),
  hover(3113, 'enemy_red_blimp', colX(7), H_ECONOMY, ENTRY_BLIMP_FX),
  ground(3192, 'enemy_desert_shutter_bunker', colX(5), H_S2),
  ground(3240, 'enemy_heavy_tank', colX(14), H_S2),
  ground(3336, 'enemy_aa_turret', colX(14), H_S2),
  groundColumn(3384, 'enemy_infantry_squad', 2, 14, colX(9), 500, H_S2),
  groundColumn(3432, 'enemy_light_tank', 2, 20, colX(5), 2_000, H_S2),
  ground(3488, 'enemy_heavy_tank', colX(14), H_S2),
  flock(3536, 'enemy_scout_fighter', 'sweep_right_wave', 4, 16, X_STEP_LEFT, H_S2, { formationId: 7, ...SQUADRON }),
  ground(3632, 'enemy_rocket_battery', colX(5), H_S2),
  ground(3696, 'enemy_aa_turret', colX(9), H_S2),
  flock(3792, 'enemy_scout_fighter', 'dive_hook_right', 2, 14, X_STEP_LEFT, H_S2),
  flock(3840, 'enemy_flank_interceptor', 'pincer_left_to_right', 2, 18, X_STEP_LEFT, H_S2),
  groundColumn(3936, 'enemy_infantry_squad', 2, 12, colX(9), 500, H_S2),
  flock(3984, 'enemy_scout_fighter', 'sweep_left_wave', 2, 14, X_STEP_RIGHT, H_S2),
];

export const CLASSIC_STAGE_2: SectorDef<'classic_s2'> = {
  id: 'classic_s2',
  index: 1,
  actIndex: 1,
  actSalvageBps: 10_000,
  trackId: 'bgm_sector4',
  bossTrackId: BGM_BOSS_SECTOR,
  techTier: 1,
  bossId: 'boss_s1_colossus',
  clearNoHitBonusSalvage: 10,
  clearXpReward: 140,
  segments: [scrollMap(4_096, S2_EVENTS), { kind: 'boss', index: 1, bossId: 'boss_s1_colossus', entryTicks: 120 }],
  tilemap: CLASSIC_TILEMAPS.classic_s2 as SectorTilemapDef,
  displayName: 'SCORCHED CANYON',
  actLabel: 'CLASSIC // STAGE 02',
};

/* ------------------------------------------------------------------ */
/* Stage 3 — AZURE ARMADA (`ocean_fleet`, 272 rows)                    */
/* ------------------------------------------------------------------ */
/*
 * Corridors used: open sea lane c5..14 · coral atoll gun pads (west r26..42 c1..2, east r54..72 c17..18,
 * mid r95..107 c1 / c17..18, north r164..180 c1..2 & r174..190 c17..18) · Island Fortress Causeway
 * r120..144 TARMAC c0..6 & c13..19 with naval BRIDGE c7..12 r130..133 · armored breakwaters r212..228
 * c1..2 & c17..18 · forward floating STEEL_DECK platform r245..271 c5..14 (TARMAC c6..7 / c12..13, RUNWAY).
 */
const S3_EVENTS: readonly ScrollSpawnEventDef[] = [
  groundColumn(0, 'enemy_gunboat', 2, 24, colX(7), 0, H_S3),
  flock(8, 'enemy_scout_fighter', 'sweep_right_wave', 4, 16, X_STEP_LEFT, H_S3, { formationId: 1, ...SQUADRON }),
  ground(64, 'enemy_aa_turret', colX(1), H_S3),
  flock(96, 'enemy_scout_fighter', 'sweep_left_wave', 4, 14, X_STEP_RIGHT, H_S3, { formationId: 2, ...SQUADRON }),
  ground(128, 'enemy_destroyer', colX(12), H_S3),
  groundColumn(176, 'enemy_gunboat', 2, 24, colX(8), 2_000, H_S3),
  ground(208, 'enemy_aa_turret', colX(1), H_S3),
  flock(256, 'enemy_scout_fighter', 's_curve_right', 2, 18, X_STEP_LEFT, H_S3),
  ground(304, 'enemy_coastal_battery', colX(2), H_S3),
  flock(352, 'enemy_flank_interceptor', 'pincer_left_to_right', 2, 40, -2_560, H_S3, { coopOnly: true }),
  flock(368, 'enemy_torpedo_bomber', 'bomber_cruise_sweep', 1, 0, 0, H_S3),
  flock(416, 'enemy_scout_fighter', 'pincer_dive_right', 2, 16, X_STEP_RIGHT, H_S3),
  groundColumn(464, 'enemy_gunboat', 2, 24, colX(6), 1_000, H_S3),
  ground(512, 'enemy_aa_turret', colX(18), H_S3),
  groundColumn(560, 'enemy_infantry_squad', 3, 16, colX(18), 0, H_S3),
  ground(656, 'enemy_sea_convoy', colX(10), H_ECONOMY),
  hover(696, 'enemy_red_blimp', colX(5), H_ECONOMY, ENTRY_BLIMP_FX),
  flock(736, 'enemy_scout_fighter', 'sweep_right_low', 2, 16, X_STEP_RIGHT, H_S3),
  ground(784, 'enemy_gunboat', colX(7), H_S3),
  flock(832, 'enemy_carrier_ace', 'uturn_center_left', 2, 16, X_STEP_LEFT, H_S3),
  ground(880, 'enemy_destroyer', colX(9), H_S3),
  flock(928, 'enemy_scout_fighter', 'sweep_left_low', 2, 16, X_STEP_LEFT, H_S3),
  ground(1000, 'enemy_gunboat', colX(9), H_S3),
  flock(1024, 'enemy_flank_interceptor', 'pincer_right_to_left', 3, 14, X_STEP_RIGHT, H_S3, { minThreatRank: 1 }),
  groundColumn(1072, 'enemy_gunboat', 2, 24, colX(6), 0, H_S3),
  ground(1168, 'enemy_coastal_battery', colX(1), H_S3),
  flock(1216, 'enemy_carrier_ace', 'uturn_center_right', 2, 16, X_STEP_RIGHT, H_S3),
  flock(1256, 'enemy_scout_fighter', 's_curve_left', 2, 18, X_STEP_RIGHT, H_S3),
  ground(1296, 'enemy_fuel_depot', colX(2), H_ECONOMY),
  ground(1392, 'enemy_aa_turret', colX(1), H_S3),
  // Mirror left + right pincer pair sharing one tracked squadron (Squadron-Wipe Bonus #3).
  flock(1440, 'enemy_scout_fighter', 'pincer_left_to_right', 2, 16, -1_024, H_S3, { formationId: 3, ...SQUADRON }),
  flock(1440, 'enemy_scout_fighter', 'pincer_right_to_left', 2, 16, 1_024, H_S3, { formationId: 3, ...SQUADRON }),
  groundColumn(1488, 'enemy_gunboat', 2, 24, colX(13), 0, H_S3),
  flock(1536, 'enemy_flank_interceptor', 'pincer_right_to_left', 2, 16, X_STEP_RIGHT, H_S3),
  // Island Fortress Causeway: fuel depot on the rampart, apron hangar, Bomb Depot on the island pad.
  ground(1576, 'enemy_fuel_depot', colX(2), H_ECONOMY),
  ground(1600, 'enemy_destructible_hangar', colX(3), H_S3),
  groundColumn(1648, 'enemy_light_tank', 2, 20, colX(4), 1_000, H_S3),
  ground(1690, 'enemy_bomb_depot', colX(4), H_ECONOMY),
  ground(1704, 'enemy_heavy_tank', colX(16), H_S3),
  ground(1752, 'enemy_destructible_bridge', colX(9), H_S3),
  groundColumn(1800, 'enemy_coastal_battery', 2, 20, colX(1), 1_000, H_S3),
  flock(1848, 'enemy_scout_fighter', 'sweep_right_wave', 4, 16, X_STEP_LEFT, H_S3, { formationId: 4, ...SQUADRON }),
  ground(1896, 'enemy_aa_turret', colX(17), H_S3),
  flock(1944, 'enemy_flank_interceptor', 'uturn_right_high', 2, 16, X_STEP_LEFT, H_S3),
  hover(2002, 'enemy_red_blimp', colX(8), H_ECONOMY, ENTRY_BLIMP_FX),
  flock(2040, 'enemy_scout_fighter', 'dive_hook_left', 2, 14, X_STEP_RIGHT, H_S3),
  ground(2088, 'enemy_destroyer', colX(11), H_S3),
  flock(2136, 'enemy_scout_fighter', 'sweep_left_wave', 4, 14, X_STEP_RIGHT, H_S3, { formationId: 5, ...SQUADRON }),
  ground(2184, 'enemy_coastal_battery', colX(1), H_S3),
  groundColumn(2232, 'enemy_gunboat', 2, 24, colX(8), 0, H_S3),
  // Twin-turret heavy cruiser leading the flotilla out of the causeway channel.
  ground(2288, 'enemy_heavy_cruiser', colX(9), H_S3, { linkedTurrets: CRUISER_TURRETS }),
  flock(2328, 'enemy_scout_fighter', 'pincer_dive_left', 2, 16, X_STEP_LEFT, H_S3),
  ground(2376, 'enemy_aa_turret', colX(1), H_S3),
  ground(2472, 'enemy_heavy_tank', colX(18), H_S3),
  ground(2568, 'enemy_sea_convoy', colX(10), H_ECONOMY),
  groundColumn(2616, 'enemy_gunboat', 2, 24, colX(6), 0, H_S3),
  ground(2712, 'enemy_aa_turret', colX(18), H_S3),
  flock(2760, 'enemy_scout_fighter', 'rear_climb_left', 2, 20, 0, H_S3, { coopOnly: true }),
  flock(2808, 'enemy_scout_fighter', 'sweep_right_low', 2, 16, X_STEP_RIGHT, H_S3),
  ground(2856, 'enemy_destroyer', colX(8), H_S3),
  flock(2952, 'enemy_torpedo_bomber', 'bomber_pause_broadside', 1, 0, 0, H_S3),
  // S3 Elite Mini-Boss: Azure Vanguard Gunship (1_280 HP, <= 12 s par TTK at Lv 3-4 Spread), 68.9% scroll.
  hover(3000, 'enemy_heavy_gunship', colX(5), 40_000, ENTRY_GUNSHIP_FX, { isMiniBoss: true, guaranteedDrop: 'medal_cache' }),
  // Mirror left + right pincer pair sharing one tracked squadron (Squadron-Wipe Bonus #6).
  flock(3096, 'enemy_flank_interceptor', 'pincer_left_to_right', 2, 16, -1_024, H_S3, { formationId: 6, ...SQUADRON }),
  flock(3096, 'enemy_flank_interceptor', 'pincer_right_to_left', 2, 16, 1_024, H_S3, { formationId: 6, ...SQUADRON }),
  groundColumn(3144, 'enemy_aa_turret', 2, 20, colX(2), 0, H_S3),
  ground(3192, 'enemy_fuel_depot', colX(17), H_ECONOMY),
  flock(3240, 'enemy_flank_interceptor', 'pincer_left_to_right', 2, 18, X_STEP_LEFT, H_S3),
  ground(3288, 'enemy_heavy_tank', colX(1), H_S3),
  hover(3308, 'enemy_red_blimp', colX(7), H_ECONOMY, ENTRY_BLIMP_FX),
  flock(3344, 'enemy_scout_fighter', 'dive_hook_left', 2, 14, X_STEP_RIGHT, H_S3),
  ground(3392, 'enemy_gunboat', colX(6), H_S3),
  flock(3488, 'enemy_torpedo_bomber', 'bomber_pause_broadside', 1, 0, 0, H_S3),
  // Second twin-turret heavy cruiser escorting the flotilla into the breakwater approach.
  ground(3536, 'enemy_heavy_cruiser', colX(9), H_S3, { linkedTurrets: CRUISER_TURRETS }),
  flock(3584, 'enemy_scout_fighter', 'sweep_right_wave', 4, 16, X_STEP_LEFT, H_S3, { formationId: 7, ...SQUADRON }),
  ground(3648, 'enemy_destroyer', colX(2), H_S3),
  ground(3696, 'enemy_aa_turret', colX(12), H_S3),
  // Forward floating naval platform: apron hangar beside the runway.
  ground(3720, 'enemy_destructible_hangar', colX(6), H_S3),
  ground(3744, 'enemy_heavy_tank', colX(12), H_S3),
  flock(3840, 'enemy_flank_interceptor', 'pincer_right_to_left', 2, 18, X_STEP_RIGHT, H_S3),
  flock(3888, 'enemy_carrier_ace', 'uturn_center_left', 3, 16, X_STEP_LEFT, H_S3, { minThreatRank: 1 }),
  groundColumn(3936, 'enemy_gunboat', 2, 24, colX(3), 0, H_S3),
  flock(3984, 'enemy_scout_fighter', 'sweep_left_low', 2, 16, X_STEP_LEFT, H_S3),
  groundColumn(4032, 'enemy_light_tank', 2, 20, colX(6), 2_000, H_S3),
  ground(4080, 'enemy_coastal_battery', colX(13), H_S3),
  ground(4176, 'enemy_heavy_tank', colX(11), H_S3),
  groundColumn(4232, 'enemy_infantry_squad', 3, 12, colX(7), 500, H_S3),
];

export const CLASSIC_STAGE_3: SectorDef<'classic_s3'> = {
  id: 'classic_s3',
  index: 2,
  actIndex: 1,
  actSalvageBps: 10_000,
  trackId: 'bgm_sector2',
  bossTrackId: 'bgm_boss_act',
  techTier: 1,
  bossId: 'boss_s2_dreadnought',
  clearNoHitBonusSalvage: 10,
  clearXpReward: 160,
  segments: [scrollMap(4_352, S3_EVENTS), { kind: 'boss', index: 1, bossId: 'boss_s2_dreadnought', entryTicks: 120 }],
  tilemap: CLASSIC_TILEMAPS.classic_s3 as SectorTilemapDef,
  displayName: 'AZURE ARMADA',
  actLabel: 'CLASSIC // STAGE 03',
};

/* ------------------------------------------------------------------ */
/* Stage 4 — ARMORED HIGHWAY (`iron_rail`, 272 rows)                   */
/* ------------------------------------------------------------------ */
/*
 * Corridors used: urban expressway ROAD_V c7..12 with TARMAC turnouts (r16..24 c2..6, r42..50 c13..17) ·
 * foundry yards r66..135 (FOUNDRY c0..19, TARMAC r92..101 c3..6 & r108..117 c13..16) · slag canals
 * r75..82 & r121..128 (water, armored BRIDGE c7..12) · downtown TARMAC plaza r136..165 c3..16 ·
 * urban canyon r166..203 (TARMAC r168..175 c13..16, r182..190 c3..6) · slag moat r223..230 (BRIDGE c7..12) ·
 * armored fortress yard r231..271 (FORTRESS_WALL, STEEL_DECK pads, TARMAC c3..16).
 */
const S4_EVENTS: readonly ScrollSpawnEventDef[] = [
  groundColumn(0, 'enemy_infantry_squad', 3, 12, colX(9), 500, H_S4),
  flock(8, 'enemy_scout_fighter', 'sweep_right_wave', 4, 16, X_STEP_LEFT, H_S4, { formationId: 1, ...SQUADRON }),
  groundColumn(32, 'enemy_light_tank', 2, 24, colX(4), 2_000, H_S4),
  groundColumn(64, 'enemy_rail_flak_car', 2, 20, colX(9), -500, H_S4),
  ground(96, 'enemy_heavy_tank', colX(4), H_S4),
  ground(128, 'enemy_aa_turret', colX(6), H_S4),
  flock(176, 'enemy_scout_fighter', 'sweep_left_wave', 4, 14, X_STEP_RIGHT, H_S4, { formationId: 2, ...SQUADRON }),
  ground(224, 'enemy_rail_cannon_car', colX(10), H_S4),
  groundColumn(272, 'enemy_infantry_squad', 2, 14, colX(8), 500, H_S4),
  ground(320, 'enemy_heavy_crawler', colX(15), H_S4),
  flock(368, 'enemy_scout_fighter', 's_curve_right', 2, 18, X_STEP_LEFT, H_S4),
  flock(416, 'enemy_flank_interceptor', 'pincer_left_to_right', 2, 40, -2_560, H_S4, { coopOnly: true }),
  groundColumn(448, 'enemy_light_tank', 2, 20, colX(14), 500, H_S4),
  ground(496, 'enemy_rail_locomotive', colX(9), H_S4),
  ground(544, 'enemy_aa_turret', colX(6), H_S4),
  flock(592, 'enemy_scout_fighter', 'pincer_dive_right', 2, 16, X_STEP_RIGHT, H_S4),
  groundColumn(688, 'enemy_rail_flak_car', 2, 20, colX(10), -500, H_S4),
  hover(696, 'enemy_red_blimp', colX(5), H_ECONOMY, ENTRY_BLIMP_FX),
  flock(736, 'enemy_scout_fighter', 'dive_hook_left', 2, 14, X_STEP_RIGHT, H_S4),
  ground(784, 'enemy_heavy_tank', colX(4), H_S4),
  flock(832, 'enemy_foundry_interceptor', 'uturn_center_left', 2, 16, X_STEP_LEFT, H_S4),
  // Slag Canal 1 overpass: rail cannon car and infantry holding the armored BRIDGE (r75..82).
  ground(880, 'enemy_rail_cannon_car', colX(9), H_S4),
  groundColumn(928, 'enemy_infantry_squad', 3, 14, colX(8), 500, H_S4),
  ground(976, 'enemy_aa_turret', colX(4), H_S4),
  flock(1024, 'enemy_foundry_interceptor', 'pincer_right_to_left', 3, 14, X_STEP_RIGHT, H_S4, { minThreatRank: 1 }),
  flock(1072, 'enemy_scout_fighter', 'sweep_right_low', 2, 16, X_STEP_RIGHT, H_S4),
  ground(1120, 'enemy_rail_flak_car', colX(4), H_S4),
  ground(1168, 'enemy_heavy_crawler', colX(14), H_S4),
  flock(1216, 'enemy_scout_fighter', 'dive_hook_right', 2, 14, X_STEP_LEFT, H_S4),
  ground(1256, 'enemy_fuel_depot', colX(5), H_ECONOMY),
  ground(1344, 'enemy_rail_locomotive', colX(10), H_S4),
  ground(1392, 'enemy_light_tank', colX(14), H_S4),
  flock(1440, 'enemy_scout_fighter', 's_curve_left', 2, 18, X_STEP_RIGHT, H_S4),
  ground(1488, 'enemy_heavy_crawler', colX(4), H_S4),
  ground(1536, 'enemy_aa_turret', colX(15), H_S4),
  // Slag Canal 2 overpass (r121..128): rail cannon car on the BRIDGE, infantry trailing it.
  ground(1584, 'enemy_rail_cannon_car', colX(10), H_S4),
  flock(1632, 'enemy_scout_fighter', 'sweep_left_wave', 4, 14, X_STEP_RIGHT, H_S4, { formationId: 3, ...SQUADRON }),
  groundColumn(1680, 'enemy_infantry_squad', 2, 16, colX(9), -500, H_S4),
  ground(1728, 'enemy_heavy_tank', colX(5), H_S4),
  flock(1776, 'enemy_scout_fighter', 'pincer_left_to_right', 2, 18, X_STEP_LEFT, H_S4),
  groundColumn(1824, 'enemy_rail_flak_car', 2, 20, colX(5), 2_000, H_S4),
  ground(1872, 'enemy_fuel_depot', colX(14), H_ECONOMY),
  flock(1920, 'enemy_flank_interceptor', 'pincer_dive_left', 2, 16, X_STEP_LEFT, H_S4),
  // Downtown staging plaza: twin-turret siege landship parked on the TARMAC apron.
  ground(1968, 'enemy_heavy_landship', colX(6), H_S4, { linkedTurrets: LANDSHIP_TURRETS }),
  hover(2002, 'enemy_red_blimp', colX(8), H_ECONOMY, ENTRY_BLIMP_FX),
  flock(2040, 'enemy_scout_fighter', 'dive_hook_left', 2, 14, X_STEP_RIGHT, H_S4),
  ground(2088, 'enemy_rail_locomotive', colX(10), H_S4),
  flock(2136, 'enemy_scout_fighter', 'sweep_right_wave', 4, 16, X_STEP_LEFT, H_S4, { formationId: 4, ...SQUADRON }),
  ground(2184, 'enemy_aa_turret', colX(4), H_S4),
  groundColumn(2232, 'enemy_light_tank', 2, 20, colX(15), 0, H_S4),
  flock(2280, 'enemy_flank_interceptor', 'uturn_right_high', 2, 16, X_STEP_LEFT, H_S4),
  ground(2328, 'enemy_heavy_tank', colX(5), H_S4),
  flock(2376, 'enemy_scout_fighter', 's_curve_right', 2, 18, X_STEP_LEFT, H_S4),
  ground(2424, 'enemy_rail_cannon_car', colX(9), H_S4),
  ground(2472, 'enemy_fuel_depot', colX(15), H_ECONOMY),
  // Aerial Super Bomber sweeping the expressway skyline.
  flock(2520, 'enemy_super_bomber', 'bomber_cruise_sweep', 1, 0, 0, H_S4),
  ground(2568, 'enemy_light_tank', colX(4), H_S4),
  ground(2616, 'enemy_heavy_crawler', colX(4), H_S4),
  ground(2712, 'enemy_aa_turret', colX(15), H_S4),
  flock(2760, 'enemy_scout_fighter', 'rear_climb_right', 2, 20, 0, H_S4, { coopOnly: true }),
  flock(2808, 'enemy_scout_fighter', 'pincer_right_to_left', 2, 16, X_STEP_RIGHT, H_S4),
  ground(2856, 'enemy_heavy_tank', colX(4), H_S4),
  groundColumn(2904, 'enemy_rail_flak_car', 2, 20, colX(9), -500, H_S4),
  // S4 Elite Mini-Boss: Iron Highway Gunship (1_120 HP, <= 12 s par TTK at Lv 4 Spread), 68.0% scroll.
  hover(2959, 'enemy_heavy_gunship', colX(5), 35_000, ENTRY_GUNSHIP_FX, { isMiniBoss: true, guaranteedDrop: 'medal_cache' }),
  ground(3008, 'enemy_rail_locomotive', colX(10), H_S4),
  flock(3056, 'enemy_scout_fighter', 'sweep_left_wave', 4, 14, X_STEP_RIGHT, H_S4, { formationId: 5, ...SQUADRON }),
  ground(3104, 'enemy_heavy_crawler', colX(4), H_S4),
  flock(3152, 'enemy_flank_interceptor', 'pincer_dive_right', 2, 16, X_STEP_RIGHT, H_S4),
  groundColumn(3200, 'enemy_light_tank', 2, 20, colX(10), -500, H_S4),
  ground(3248, 'enemy_heavy_tank', colX(9), H_S4),
  // Fortress slag moat overpass (r223..230): destructible armored BRIDGE on the fortress approach.
  ground(3272, 'enemy_destructible_bridge', colX(10), H_S4),
  hover(3308, 'enemy_red_blimp', colX(7), H_ECONOMY, ENTRY_BLIMP_FX),
  flock(3344, 'enemy_scout_fighter', 'dive_hook_left', 2, 14, X_STEP_RIGHT, H_S4),
  groundColumn(3392, 'enemy_aa_turret', 2, 20, colX(5), 3_000, H_S4),
  ground(3440, 'enemy_destructible_hangar', colX(4), H_S4),
  ground(3488, 'enemy_rail_flak_car', colX(9), H_S4),
  // Mirror left + right pincer pair sharing one tracked squadron (Squadron-Wipe Bonus #6).
  flock(3536, 'enemy_flank_interceptor', 'pincer_left_to_right', 2, 16, -1_024, H_S4, { formationId: 6, ...SQUADRON }),
  flock(3536, 'enemy_flank_interceptor', 'pincer_right_to_left', 2, 16, 1_024, H_S4, { formationId: 6, ...SQUADRON }),
  flock(3632, 'enemy_flank_interceptor', 'pincer_left_to_right', 2, 18, X_STEP_LEFT, H_S4),
  groundColumn(3680, 'enemy_light_tank', 2, 20, colX(5), 3_000, H_S4),
  ground(3728, 'enemy_heavy_crawler', colX(14), H_S4),
  ground(3824, 'enemy_rail_cannon_car', colX(10), H_S4),
  flock(3872, 'enemy_foundry_interceptor', 'uturn_center_right', 2, 16, X_STEP_RIGHT, H_S4),
  flock(3920, 'enemy_scout_fighter', 'ace_loop_cw', 3, 16, X_STEP_RIGHT, H_S4, { minThreatRank: 1 }),
  groundColumn(3968, 'enemy_infantry_squad', 2, 14, colX(9), -500, H_S4),
  ground(4064, 'enemy_heavy_tank', colX(11), H_S4),
  flock(4112, 'enemy_scout_fighter', 'pincer_dive_right', 2, 16, X_STEP_RIGHT, H_S4),
  ground(4160, 'enemy_aa_turret', colX(7), H_S4),
  flock(4216, 'enemy_scout_fighter', 'dive_hook_right', 4, 14, X_STEP_LEFT, H_S4, { formationId: 7, ...SQUADRON }),
];

export const CLASSIC_STAGE_4: SectorDef<'classic_s4'> = {
  id: 'classic_s4',
  index: 3,
  actIndex: 1,
  actSalvageBps: 10_000,
  trackId: 'bgm_sector3',
  bossTrackId: BGM_BOSS_SECTOR,
  techTier: 2,
  bossId: 'boss_s3_rail_fortress',
  clearNoHitBonusSalvage: 10,
  clearXpReward: 180,
  segments: [scrollMap(4_352, S4_EVENTS), { kind: 'boss', index: 1, bossId: 'boss_s3_rail_fortress', entryTicks: 120 }],
  tilemap: CLASSIC_TILEMAPS.classic_s4 as SectorTilemapDef,
  displayName: 'ARMORED HIGHWAY',
  actLabel: 'CLASSIC // STAGE 04',
};

/* ------------------------------------------------------------------ */
/* Stage 5 — JUNGLE RIVERFRONT (`emerald_foothills`, 272 rows)         */
/* ------------------------------------------------------------------ */
/*
 * Corridors used: navigable jungle river channel c8..11 (WATER_DEEP c7..12) · riverbank TARMAC outposts
 * r20..34 c1..4, r58..72 & r88..100 c15..18, r124..136 c1..4, r142..155 c15..18, fortified narrows
 * r172..184 c1..4 & c15..18, delta batteries r222..232 c0..2 & c17..19 · ROAD_H + BRIDGE crossings
 * r49..50 & r197..198 (BRIDGE c6..13) · wide river-delta harbor mouth r240..271 (WATER_DEEP c3..16).
 */
const S5_EVENTS: readonly ScrollSpawnEventDef[] = [
  groundColumn(0, 'enemy_gunboat', 2, 24, colX(9), 0, H_S5),
  flock(8, 'enemy_scout_fighter', 'sweep_right_wave', 4, 16, X_STEP_LEFT, H_S5, { formationId: 1, ...SQUADRON }),
  ground(48, 'enemy_light_tank', colX(2), H_S5),
  flock(96, 'enemy_scout_fighter', 'sweep_left_wave', 4, 14, X_STEP_RIGHT, H_S5, { formationId: 2, ...SQUADRON }),
  groundColumn(128, 'enemy_infantry_squad', 3, 14, colX(3), 500, H_S5),
  ground(176, 'enemy_destroyer', colX(10), H_S5),
  ground(224, 'enemy_aa_turret', colX(2), H_S5),
  flock(272, 'enemy_scout_fighter', 's_curve_right', 2, 18, X_STEP_LEFT, H_S5),
  groundColumn(320, 'enemy_gunboat', 2, 24, colX(10), 0, H_S5),
  flock(368, 'enemy_flank_interceptor', 'pincer_left_to_right', 2, 40, -2_560, H_S5, { coopOnly: true }),
  flock(416, 'enemy_scout_fighter', 'pincer_dive_right', 2, 16, X_STEP_RIGHT, H_S5),
  // Jungle River Crossing South (r49..50): river BRIDGE with the riverbank outpost behind it.
  ground(440, 'enemy_destructible_bridge', colX(9), H_S5),
  ground(488, 'enemy_heavy_tank', colX(16), H_S5),
  flock(536, 'enemy_scout_fighter', 'dive_hook_left', 2, 14, X_STEP_RIGHT, H_S5),
  ground(584, 'enemy_fuel_depot', colX(16), H_ECONOMY),
  groundColumn(632, 'enemy_light_tank', 2, 20, colX(17), 0, H_S5),
  hover(696, 'enemy_red_blimp', colX(5), H_ECONOMY, ENTRY_BLIMP_FX),
  flock(736, 'enemy_scout_fighter', 'sweep_right_low', 2, 16, X_STEP_RIGHT, H_S5),
  groundColumn(784, 'enemy_gunboat', 2, 24, colX(9), 0, H_S5),
  ground(832, 'enemy_aa_turret', colX(17), H_S5),
  flock(880, 'enemy_scout_fighter', 'uturn_center_left', 2, 16, X_STEP_LEFT, H_S5),
  ground(928, 'enemy_destroyer', colX(10), H_S5),
  ground(976, 'enemy_coastal_battery', colX(16), H_S5),
  flock(1024, 'enemy_flank_interceptor', 'pincer_right_to_left', 3, 14, X_STEP_RIGHT, H_S5, { minThreatRank: 1 }),
  flock(1072, 'enemy_scout_fighter', 'sweep_left_low', 2, 16, X_STEP_LEFT, H_S5),
  // East riverbank outpost: destructible hangar on the TARMAC pad.
  ground(1100, 'enemy_destructible_hangar', colX(16), H_S5),
  groundColumn(1120, 'enemy_infantry_squad', 3, 14, colX(16), 0, H_S5),
  groundColumn(1168, 'enemy_gunboat', 2, 24, colX(8), 0, H_S5),
  flock(1216, 'enemy_scout_fighter', 'dive_hook_right', 2, 14, X_STEP_LEFT, H_S5),
  ground(1264, 'enemy_fuel_depot', colX(17), H_ECONOMY),
  ground(1312, 'enemy_sea_convoy', colX(9), H_ECONOMY),
  flock(1360, 'enemy_scout_fighter', 's_curve_left', 2, 18, X_STEP_RIGHT, H_S5),
  ground(1408, 'enemy_aa_turret', colX(3), H_S5),
  // Jungle River Crossing Mid (r111..112): river gunboats hold the narrows below the crossing.
  groundColumn(1456, 'enemy_gunboat', 2, 24, colX(9), 0, H_S5),
  ground(1480, 'enemy_heavy_tank', colX(3), H_S5),
  // Mirror left + right pincer pair sharing one tracked squadron (Squadron-Wipe Bonus #3).
  flock(1528, 'enemy_scout_fighter', 'pincer_left_to_right', 2, 16, -1_024, H_S5, { formationId: 3, ...SQUADRON }),
  flock(1528, 'enemy_scout_fighter', 'pincer_right_to_left', 2, 16, 1_024, H_S5, { formationId: 3, ...SQUADRON }),
  groundColumn(1576, 'enemy_light_tank', 2, 20, colX(3), 500, H_S5),
  groundColumn(1624, 'enemy_gunboat', 2, 24, colX(9), 0, H_S5),
  flock(1672, 'enemy_flank_interceptor', 'pincer_dive_left', 2, 16, X_STEP_LEFT, H_S5),
  ground(1720, 'enemy_aa_turret', colX(3), H_S5),
  // Twin-turret heavy cruiser creeping up the navigable channel (water c8..11).
  ground(1768, 'enemy_heavy_cruiser', colX(9), H_S5, { linkedTurrets: CRUISER_TURRETS }),
  flock(1816, 'enemy_scout_fighter', 'sweep_right_wave', 4, 16, X_STEP_LEFT, H_S5, { formationId: 4, ...SQUADRON }),
  ground(1864, 'enemy_heavy_tank', colX(3), H_S5),
  flock(1912, 'enemy_torpedo_bomber', 'bomber_cruise_sweep', 1, 0, 0, H_S5),
  ground(1960, 'enemy_fuel_depot', colX(2), H_ECONOMY),
  hover(2002, 'enemy_red_blimp', colX(8), H_ECONOMY, ENTRY_BLIMP_FX),
  flock(2040, 'enemy_scout_fighter', 'dive_hook_left', 2, 14, X_STEP_RIGHT, H_S5),
  groundColumn(2088, 'enemy_light_tank', 2, 20, colX(17), 0, H_S5),
  flock(2136, 'enemy_scout_fighter', 'sweep_left_wave', 4, 14, X_STEP_RIGHT, H_S5, { formationId: 5, ...SQUADRON }),
  ground(2184, 'enemy_coastal_battery', colX(16), H_S5),
  flock(2232, 'enemy_flank_interceptor', 'uturn_right_high', 2, 16, X_STEP_LEFT, H_S5),
  // Armored Retrofit Zeppelin drifting over the jungle canopy (Stage 5 only, ~52% scroll).
  hover(2263, 'enemy_retrofit_zeppelin', colX(5), H_ECONOMY, ENTRY_ZEPPELIN_FX),
  groundColumn(2352, 'enemy_gunboat', 2, 24, colX(10), 0, H_S5),
  ground(2400, 'enemy_heavy_tank', colX(2), H_S5),
  flock(2448, 'enemy_scout_fighter', 'dive_hook_right', 2, 14, X_STEP_LEFT, H_S5),
  ground(2496, 'enemy_aa_turret', colX(16), H_S5),
  groundColumn(2544, 'enemy_light_tank', 2, 20, colX(2), 0, H_S5),
  flock(2592, 'enemy_scout_fighter', 'pincer_right_to_left', 2, 16, X_STEP_RIGHT, H_S5),
  flock(2640, 'enemy_scout_fighter', 'rear_climb_left', 2, 20, 0, H_S5, { coopOnly: true }),
  ground(2688, 'enemy_destroyer', colX(9), H_S5),
  flock(2736, 'enemy_scout_fighter', 'sweep_right_low', 2, 16, X_STEP_RIGHT, H_S5),
  ground(2784, 'enemy_heavy_tank', colX(3), H_S5),
  // Jungle River Crossing North (r197..198): second river BRIDGE, then the Super Bomber and the Mini-Boss.
  ground(2808, 'enemy_destructible_bridge', colX(9), H_S5),
  flock(2856, 'enemy_super_bomber', 'bomber_cruise_sweep', 1, 0, 0, H_S5),
  flock(2904, 'enemy_scout_fighter', 's_curve_left', 2, 18, X_STEP_RIGHT, H_S5),
  // S5 Elite Mini-Boss: Jungle Vanguard Gunship (1_600 HP, <= 12 s par TTK at Lv 4-5 Spread), 68.0% scroll.
  hover(2959, 'enemy_heavy_gunship', colX(5), 50_000, ENTRY_GUNSHIP_FX, { isMiniBoss: true, guaranteedDrop: 'medal_cache' }),
  groundColumn(3008, 'enemy_gunboat', 2, 24, colX(9), 0, H_S5),
  // Mirror left + right pincer pair sharing one tracked squadron (Squadron-Wipe Bonus #6).
  flock(3056, 'enemy_flank_interceptor', 'pincer_left_to_right', 2, 16, -1_024, H_S5, { formationId: 6, ...SQUADRON }),
  flock(3056, 'enemy_flank_interceptor', 'pincer_right_to_left', 2, 16, 1_024, H_S5, { formationId: 6, ...SQUADRON }),
  groundColumn(3104, 'enemy_coastal_battery', 2, 20, colX(1), 1_000, H_S5),
  flock(3152, 'enemy_flank_interceptor', 'pincer_dive_left', 2, 16, X_STEP_LEFT, H_S5),
  ground(3200, 'enemy_destroyer', colX(10), H_S5),
  flock(3248, 'enemy_scout_fighter', 'dive_hook_right', 2, 14, X_STEP_LEFT, H_S5),
  hover(3308, 'enemy_red_blimp', colX(7), H_ECONOMY, ENTRY_BLIMP_FX),
  // Delta headland batteries: destructible hangar on the east battery pad.
  ground(3320, 'enemy_destructible_hangar', colX(18), H_S5),
  groundColumn(3344, 'enemy_aa_turret', 2, 20, colX(1), 0, H_S5),
  flock(3392, 'enemy_scout_fighter', 'uturn_center_right', 2, 16, X_STEP_RIGHT, H_S5),
  ground(3440, 'enemy_heavy_tank', colX(18), H_S5),
  groundColumn(3488, 'enemy_gunboat', 2, 24, colX(6), 2_000, H_S5),
  flock(3536, 'enemy_scout_fighter', 'sweep_right_wave', 4, 16, X_STEP_LEFT, H_S5, { formationId: 7, ...SQUADRON }),
  ground(3584, 'enemy_coastal_battery', colX(18), H_S5),
  groundColumn(3632, 'enemy_light_tank', 2, 20, colX(18), 0, H_S5),
  ground(3728, 'enemy_destroyer', colX(8), H_S5),
  flock(3776, 'enemy_flank_interceptor', 'pincer_left_to_right', 2, 18, X_STEP_LEFT, H_S5),
  flock(3824, 'enemy_scout_fighter', 'dive_hook_left', 2, 14, X_STEP_RIGHT, H_S5),
  flock(3872, 'enemy_scout_fighter', 'ace_loop_ccw', 3, 16, X_STEP_LEFT, H_S5, { minThreatRank: 1 }),
  ground(3920, 'enemy_heavy_tank', colX(19), H_S5),
  flock(3968, 'enemy_scout_fighter', 'sweep_left_low', 2, 16, X_STEP_LEFT, H_S5),
  groundColumn(4016, 'enemy_gunboat', 2, 24, colX(5), 2_000, H_S5),
  groundColumn(4064, 'enemy_light_tank', 2, 20, colX(19), 0, H_S5),
  flock(4112, 'enemy_scout_fighter', 'pincer_dive_right', 2, 16, X_STEP_RIGHT, H_S5),
  ground(4160, 'enemy_coastal_battery', colX(19), H_S5),
  flock(4216, 'enemy_scout_fighter', 'dive_hook_right', 2, 14, X_STEP_LEFT, H_S5),
];

export const CLASSIC_STAGE_5: SectorDef<'classic_s5'> = {
  id: 'classic_s5',
  index: 4,
  actIndex: 2,
  actSalvageBps: 13_000,
  trackId: 'bgm_sector1',
  bossTrackId: 'bgm_boss_act',
  techTier: 2,
  bossId: 'boss_s2_dreadnought',
  clearNoHitBonusSalvage: 10,
  clearXpReward: 200,
  segments: [scrollMap(4_352, S5_EVENTS), { kind: 'boss', index: 1, bossId: 'boss_s2_dreadnought', entryTicks: 120 }],
  tilemap: CLASSIC_TILEMAPS.classic_s5 as SectorTilemapDef,
  displayName: 'JUNGLE RIVERFRONT',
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
