// Fire Sharker — Sector 9 "Iron Bastion" stage script (Act V, 1.34x HP).
//
// Elastic-Invariant Surface-Safe X-Corridors (LOCKED CONTRACT):
//   - Dual outer 'water' abyssal chasm trenches strictly at x in [0, 34] and [236, 270] px.
//   - 3 continuous vertical steel 'rail' tracks at x = 68, 135, 202 px (xFracBps 2_519, 5_000, 7_481).
//   - Solid armored bastion 'deck' across x in [40, 230] px (xFracBps 1_700..8_300).
//   - ALL path:'rail' units spawn strictly on {RAIL_LEFT_BPS, RAIL_CENTER_BPS, RAIL_RIGHT_BPS}.
//   - ALL non-rail ground units spawn strictly inside xFracBps 2_200..7_800 with moveSpeedFx: 0.
//   - Elastic transit segments (1, 3, 5) are strictly air-only (3 filler + 1 final each).
//   - Distinct rhythmic arc: 1_320 + 1_440 + 1_500 + 1_140 = 5_400t (90.0s).
//   - 1 Elite Mini-Boss on seg 4: 3-car Armored Rail Train on center track x=5_000 @ t=560/620/680.
//   - Armored Zeppelin on seg 4 drops medal_cache (10-sector Core cadence: S1/S4/S6/S8 crates).
import { SCROLL_BASE_FX, SCROLL_ELASTIC_MAX_FX, TERRAIN_TILE_FX } from '../../sim/constants';
import type { SectorDef } from '../types';

const RAIL_LEFT_BPS = 2_519;   // 68.01 px
const RAIL_CENTER_BPS = 5_000; // 135.00 px
const RAIL_RIGHT_BPS = 7_481;  // 201.98 px
const S9_HP = 13_400;          // 1.34x combat HP (plateau-aware Act V tuning; exempt: supply/P/Zeppelin)

const LANDSHIP_TURRETS = [
  { offsetXFx: 0, offsetYFx: -3_840 },
  { offsetXFx: 0, offsetYFx: 2_816 },
] as const;

export const SECTOR_9: SectorDef = {
  id: 'sec_9_iron_bastion',
  index: 8,
  actIndex: 5,
  trackId: 'bgm_sector9',
  bossTrackId: 'bgm_boss_otakebi',
  techTier: 5,
  bossId: 'boss_s9_aegis_monolith',
  /** 10-sector locked stage boss HP multiplier -> 20,720 HP effective Refit boss HP (monotonic S1 -> S10). */
  bossHpMultBps: 7_000,
  clearNoHitBonusScore: 10,
  clearXpReward: 360,
  segments: [
    /* ---- seg0: Outer Bastion Rail Yards (1_320t) ---- */
    {
      kind: 'fixed_set_piece',
      index: 0,
      durationTicks: 1_320,
      scrollSpeedFx: SCROLL_BASE_FX,
      events: [
        { atTick: 45, enemyId: 'enemy_rail_locomotive', count: 1, spacingTicks: 0,
          xFracBps: RAIL_LEFT_BPS, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'rail' },
        { atTick: 95, enemyId: 'enemy_rail_flak_car', count: 1, spacingTicks: 0,
          xFracBps: RAIL_LEFT_BPS, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'rail' },
        { atTick: 145, enemyId: 'enemy_rail_cannon_car', count: 1, spacingTicks: 0,
          xFracBps: RAIL_LEFT_BPS, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'rail' },
        // Squadron 1: left-edge iron vanguard sweep (Squadron-Wipe -> medal cache).
        { atTick: 168, enemyId: 'enemy_foundry_interceptor', count: 6, spacingTicks: 16,
          xFracBps: -1, xStepBps: -2_048, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'spline', splineId: 'sweep_right_wave',
          formationId: 1, formationBonusDrop: 'medal_cache' },
        { atTick: 195, enemyId: 'enemy_aegis_ace', count: 2, spacingTicks: 30,
          xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'spline', splineId: 'sweep_left_wave',
          coopOnly: true },
        { atTick: 255, enemyId: 'enemy_destructible_hangar', count: 3, spacingTicks: 40,
          xFracBps: 2_600, xStepBps: 2_400, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'scroll_ground' },
        { atTick: 315, enemyId: 'enemy_missile_corvette', count: 2, spacingTicks: 40,
          xFracBps: 3_000, xStepBps: 4_000, entryOffsetFx: 4_096, hpScaleBps: S9_HP, path: 'hover_then_leave' },
        // Red Blimp #1 -> guaranteed Power pickup.
        { atTick: 375, enemyId: 'enemy_red_blimp', count: 1, spacingTicks: 0,
          xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
        { atTick: 425, enemyId: 'enemy_rail_flak_car', count: 2, spacingTicks: 44,
          xFracBps: RAIL_RIGHT_BPS, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'rail' },
        { atTick: 500, enemyId: 'enemy_shutter_bunker', count: 3, spacingTicks: 40,
          xFracBps: 2_600, xStepBps: 2_400, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'scroll_ground' },
        { atTick: 575, enemyId: 'enemy_heavy_crawler', count: 2, spacingTicks: 50,
          xFracBps: 3_400, xStepBps: 3_200, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'scroll_ground' },
        { atTick: 650, enemyId: 'enemy_rocket_battery', count: 2, spacingTicks: 48,
          xFracBps: 3_200, xStepBps: 3_600, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'scroll_ground' },
        // Squadron 2: mirror barrel loops (Squadron-Wipe -> medal cache).
        { atTick: 720, enemyId: 'enemy_aegis_ace', count: 3, spacingTicks: 18,
          xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'spline', splineId: 'ace_loop_cw',
          formationId: 2, formationBonusDrop: 'medal_cache' },
        { atTick: 720, enemyId: 'enemy_aegis_ace', count: 3, spacingTicks: 18,
          xFracBps: -1, xStepBps: -2_560, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'spline', splineId: 'ace_loop_ccw',
          formationId: 2, formationBonusDrop: 'medal_cache' },
        { atTick: 810, enemyId: 'enemy_shutter_bunker', count: 3, spacingTicks: 40,
          xFracBps: 2_600, xStepBps: 2_400, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'scroll_ground' },
        { atTick: 880, enemyId: 'enemy_super_bomber', count: 1, spacingTicks: 0,
          xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'spline', splineId: 'bomber_cruise_sweep' },
        { atTick: 945, enemyId: 'enemy_rail_locomotive', count: 1, spacingTicks: 0,
          xFracBps: RAIL_CENTER_BPS, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000,
          path: 'rail', guaranteedDrop: 'medal_cache' },
        { atTick: 1_005, enemyId: 'enemy_citadel_rail_drone', count: 1, spacingTicks: 0,
          xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'spline', splineId: 'flank_entry_left' },
        // Squadron 3: deep hairpin U-turn (Squadron-Wipe -> medal cache).
        { atTick: 1_075, enemyId: 'enemy_foundry_interceptor', count: 6, spacingTicks: 16,
          xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'spline', splineId: 'uturn_center_right',
          formationId: 3, formationBonusDrop: 'medal_cache' },
        { atTick: 1_175, enemyId: 'enemy_turret_grid_node', count: 2, spacingTicks: 46,
          xFracBps: 3_400, xStepBps: 3_200, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'scroll_ground' },
      ],
    },

    /* ---- seg1: elastic transit I — Inner Trench Perimeter (3 filler + 1 final, air only) ---- */
    {
      kind: 'elastic_transit',
      index: 1,
      baseScrollSpeedFx: SCROLL_BASE_FX,
      maxScrollSpeedFx: SCROLL_ELASTIC_MAX_FX,
      scrollRampFxPerTick: 16,
      seamTileHeightFx: TERRAIN_TILE_FX,
      fillerSubWaves: [
        {
          required: false,
          variants: [
            {
              weight: 1,
              events: [
                { atTick: 14, enemyId: 'enemy_foundry_interceptor', count: 5, spacingTicks: 16,
                  xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'spline', splineId: 's_curve_right' },
                { atTick: 48, enemyId: 'enemy_missile_corvette', count: 2, spacingTicks: 38,
                  xFracBps: 3_000, xStepBps: 4_000, entryOffsetFx: 4_096, hpScaleBps: S9_HP, path: 'hover_then_leave' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 28, enemyId: 'enemy_slag_minelayer', count: 2, spacingTicks: 40,
                  xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'spline', splineId: 'rear_climb_left' },
                { atTick: 14, enemyId: 'enemy_aegis_ace', count: 4, spacingTicks: 18,
                  xFracBps: -1, xStepBps: -2_048, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'spline', splineId: 'dive_hook_left' },
              ],
            },
          ],
        },
        {
          required: false,
          variants: [
            {
              weight: 1,
              events: [
                { atTick: 14, enemyId: 'enemy_foundry_interceptor', count: 5, spacingTicks: 16,
                  xFracBps: -1, xStepBps: -2_048, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'spline', splineId: 'pincer_left_to_right' },
                { atTick: 50, enemyId: 'enemy_heavy_gunship', count: 1, spacingTicks: 0,
                  xFracBps: 6_200, xStepBps: 0, entryOffsetFx: 6_144, hpScaleBps: S9_HP, path: 'hover_then_leave' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 28, enemyId: 'enemy_citadel_rail_drone', count: 1, spacingTicks: 0,
                  xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'spline', splineId: 'flank_entry_right' },
                { atTick: 14, enemyId: 'enemy_foundry_interceptor', count: 5, spacingTicks: 16,
                  xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'spline', splineId: 'sweep_left_wave' },
              ],
            },
          ],
        },
        {
          required: false,
          variants: [
            {
              weight: 1,
              events: [
                { atTick: 88, enemyId: 'enemy_sky_frigate', count: 1, spacingTicks: 0,
                  xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'spline', splineId: 'bomber_cruise_sweep' },
                { atTick: 14, enemyId: 'enemy_foundry_interceptor', count: 5, spacingTicks: 16,
                  xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'spline', splineId: 'uturn_left_high' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 28, enemyId: 'enemy_slag_minelayer', count: 2, spacingTicks: 40,
                  xFracBps: -1, xStepBps: -2_560, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'spline', splineId: 'flank_entry_left' },
                { atTick: 48, enemyId: 'enemy_missile_corvette', count: 2, spacingTicks: 38,
                  xFracBps: 2_800, xStepBps: 4_400, entryOffsetFx: 4_096, hpScaleBps: S9_HP, path: 'hover_then_leave' },
              ],
            },
          ],
        },
      ],
      finalSubWave: {
        required: true,
        variants: [
          {
            weight: 1,
            events: [
              // Red Blimp #2 -> guaranteed Power pickup.
              { atTick: 53, enemyId: 'enemy_red_blimp', count: 1, spacingTicks: 0,
                xFracBps: 3_000, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
              { atTick: 14, enemyId: 'enemy_foundry_interceptor', count: 4, spacingTicks: 16,
                xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'spline', splineId: 's_curve_left' },
              { atTick: 36, enemyId: 'enemy_missile_corvette', count: 2, spacingTicks: 38,
                xFracBps: 5_800, xStepBps: 1_800, entryOffsetFx: 4_096, hpScaleBps: S9_HP, path: 'hover_then_leave' },
              { atTick: 70, enemyId: 'enemy_aegis_ace', count: 2, spacingTicks: 35,
                xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'spline', splineId: 'rear_climb_left', coopOnly: true },
            ],
          },
          {
            weight: 1,
            events: [
              { atTick: 53, enemyId: 'enemy_red_blimp', count: 1, spacingTicks: 0,
                xFracBps: 7_000, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
              { atTick: 14, enemyId: 'enemy_foundry_interceptor', count: 4, spacingTicks: 16,
                xFracBps: -1, xStepBps: -2_048, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'spline', splineId: 'sweep_right_wave' },
              { atTick: 28, enemyId: 'enemy_slag_minelayer', count: 2, spacingTicks: 38,
                xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'spline', splineId: 'rear_climb_left' },
              { atTick: 70, enemyId: 'enemy_aegis_ace', count: 2, spacingTicks: 35,
                xFracBps: -1, xStepBps: -2_560, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'spline', splineId: 'flank_entry_left', coopOnly: true },
            ],
          },
        ],
      },
    },

    /* ---- seg2: Armored Rail Conduit Grid (1_440t) ---- */
    {
      kind: 'fixed_set_piece',
      index: 2,
      durationTicks: 1_440,
      scrollSpeedFx: SCROLL_BASE_FX,
      events: [
        { atTick: 35, enemyId: 'enemy_foundry_interceptor', count: 6, spacingTicks: 16,
          xFracBps: -1, xStepBps: -2_048, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'spline', splineId: 'sweep_right_wave' },
        { atTick: 85, enemyId: 'enemy_shutter_bunker', count: 3, spacingTicks: 40,
          xFracBps: 2_600, xStepBps: 2_400, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'scroll_ground' },
        { atTick: 145, enemyId: 'enemy_turret_grid_node', count: 2, spacingTicks: 46,
          xFracBps: 3_400, xStepBps: 3_200, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'scroll_ground' },
        { atTick: 205, enemyId: 'enemy_sky_frigate', count: 1, spacingTicks: 0,
          xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 6_144, hpScaleBps: 10_000,
          path: 'hover_then_leave', guaranteedDrop: 'medal_cache' },
        { atTick: 265, enemyId: 'enemy_fuel_depot', count: 1, spacingTicks: 0,
          xFracBps: 3_600, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 315, enemyId: 'enemy_slag_minelayer', count: 2, spacingTicks: 42,
          xFracBps: -1, xStepBps: -2_560, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'spline', splineId: 'flank_entry_left' },
        // Squadron 1: S-curve sweep (Squadron-Wipe -> medal cache).
        { atTick: 380, enemyId: 'enemy_aegis_ace', count: 4, spacingTicks: 18,
          xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'spline', splineId: 's_curve_right',
          formationId: 1, formationBonusDrop: 'medal_cache' },
        { atTick: 455, enemyId: 'enemy_rail_locomotive', count: 1, spacingTicks: 0,
          xFracBps: RAIL_LEFT_BPS, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'rail' },
        { atTick: 505, enemyId: 'enemy_rail_flak_car', count: 1, spacingTicks: 0,
          xFracBps: RAIL_LEFT_BPS, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'rail' },
        { atTick: 560, enemyId: 'enemy_fuel_depot', count: 1, spacingTicks: 0,
          xFracBps: 6_400, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 605, enemyId: 'enemy_heavy_landship', count: 1, spacingTicks: 0,
          xFracBps: 3_600, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'scroll_ground',
          linkedTurrets: LANDSHIP_TURRETS },
        { atTick: 645, enemyId: 'enemy_aegis_ace', count: 2, spacingTicks: 25,
          xFracBps: -1, xStepBps: 3_072, entryOffsetFx: 0, hpScaleBps: S9_HP,
          path: 'spline', splineId: 'rear_climb_right', minThreatRank: 1 },
        { atTick: 675, enemyId: 'enemy_foundry_interceptor', count: 6, spacingTicks: 16,
          xFracBps: -1, xStepBps: -2_048, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'spline', splineId: 'pincer_dive_left' },
        { atTick: 765, enemyId: 'enemy_rocket_battery', count: 3, spacingTicks: 40,
          xFracBps: 3_000, xStepBps: 2_000, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'scroll_ground' },
        { atTick: 865, enemyId: 'enemy_super_bomber', count: 1, spacingTicks: 0,
          xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'spline', splineId: 'bomber_pause_broadside' },
        { atTick: 945, enemyId: 'enemy_citadel_rail_drone', count: 1, spacingTicks: 0,
          xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'spline', splineId: 'rear_climb_right' },
        { atTick: 1_015, enemyId: 'enemy_rail_flak_car', count: 1, spacingTicks: 0,
          xFracBps: RAIL_RIGHT_BPS, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'rail' },
        { atTick: 1_085, enemyId: 'enemy_rail_cannon_car', count: 1, spacingTicks: 0,
          xFracBps: RAIL_RIGHT_BPS, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'rail' },
        // Squadron 2: high U-turn vanguard (Squadron-Wipe -> medal cache).
        { atTick: 1_145, enemyId: 'enemy_foundry_interceptor', count: 4, spacingTicks: 18,
          xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'spline', splineId: 'uturn_left_high',
          formationId: 2, formationBonusDrop: 'medal_cache' },
        { atTick: 1_240, enemyId: 'enemy_destructible_hangar', count: 3, spacingTicks: 40,
          xFracBps: 2_600, xStepBps: 2_400, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'scroll_ground' },
        { atTick: 1_315, enemyId: 'enemy_heavy_crawler', count: 3, spacingTicks: 38,
          xFracBps: 3_000, xStepBps: 2_000, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'scroll_ground' },
      ],
    },

    /* ---- seg3: elastic transit II — Bastion Ramparts (3 filler + 1 final, air only) ---- */
    {
      kind: 'elastic_transit',
      index: 3,
      baseScrollSpeedFx: SCROLL_BASE_FX,
      maxScrollSpeedFx: SCROLL_ELASTIC_MAX_FX,
      scrollRampFxPerTick: 16,
      seamTileHeightFx: TERRAIN_TILE_FX,
      fillerSubWaves: [
        {
          required: false,
          variants: [
            {
              weight: 1,
              events: [
                { atTick: 14, enemyId: 'enemy_foundry_interceptor', count: 5, spacingTicks: 16,
                  xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'spline', splineId: 's_curve_left' },
                { atTick: 48, enemyId: 'enemy_slag_minelayer', count: 2, spacingTicks: 40,
                  xFracBps: -1, xStepBps: -2_560, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'spline', splineId: 'flank_entry_left' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 28, enemyId: 'enemy_citadel_rail_drone', count: 1, spacingTicks: 0,
                  xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'spline', splineId: 'rear_climb_right' },
                { atTick: 14, enemyId: 'enemy_aegis_ace', count: 4, spacingTicks: 18,
                  xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'spline', splineId: 'uturn_right_high' },
              ],
            },
          ],
        },
        {
          required: false,
          variants: [
            {
              weight: 1,
              events: [
                { atTick: 88, enemyId: 'enemy_sky_frigate', count: 1, spacingTicks: 0,
                  xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'spline', splineId: 'bomber_cruise_sweep' },
                { atTick: 14, enemyId: 'enemy_foundry_interceptor', count: 5, spacingTicks: 16,
                  xFracBps: -1, xStepBps: -2_048, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'spline', splineId: 'sweep_right_wave' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 14, enemyId: 'enemy_foundry_interceptor', count: 5, spacingTicks: 16,
                  xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'spline', splineId: 'sweep_left_wave' },
                { atTick: 48, enemyId: 'enemy_missile_corvette', count: 2, spacingTicks: 38,
                  xFracBps: 3_000, xStepBps: 4_000, entryOffsetFx: 4_096, hpScaleBps: S9_HP, path: 'hover_then_leave' },
              ],
            },
          ],
        },
        {
          required: false,
          variants: [
            {
              weight: 1,
              events: [
                { atTick: 28, enemyId: 'enemy_slag_minelayer', count: 2, spacingTicks: 40,
                  xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'spline', splineId: 'flank_entry_right' },
                { atTick: 14, enemyId: 'enemy_aegis_ace', count: 4, spacingTicks: 18,
                  xFracBps: -1, xStepBps: -2_048, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'spline', splineId: 'pincer_dive_left' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 48, enemyId: 'enemy_heavy_gunship', count: 1, spacingTicks: 0,
                  xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 6_144, hpScaleBps: S9_HP, path: 'hover_then_leave' },
                { atTick: 14, enemyId: 'enemy_foundry_interceptor', count: 5, spacingTicks: 16,
                  xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'spline', splineId: 's_curve_right' },
              ],
            },
          ],
        },
      ],
      finalSubWave: {
        required: true,
        variants: [
          {
            weight: 1,
            events: [
              // Red Blimp #3 -> guaranteed Power pickup.
              { atTick: 53, enemyId: 'enemy_red_blimp', count: 1, spacingTicks: 0,
                xFracBps: 3_000, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
              { atTick: 28, enemyId: 'enemy_slag_minelayer', count: 2, spacingTicks: 38,
                xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'spline', splineId: 'flank_entry_right' },
              { atTick: 14, enemyId: 'enemy_foundry_interceptor', count: 4, spacingTicks: 16,
                xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'spline', splineId: 'sweep_right_low' },
              { atTick: 50, enemyId: 'enemy_aegis_ace', count: 1, spacingTicks: 0,
                xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S9_HP,
                path: 'spline', splineId: 'uturn_center_left', minThreatRank: 2 },
              { atTick: 65, enemyId: 'enemy_aegis_ace', count: 2, spacingTicks: 35,
                xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S9_HP,
                path: 'spline', splineId: 'rear_climb_left', coopOnly: true },
            ],
          },
          {
            weight: 1,
            events: [
              { atTick: 53, enemyId: 'enemy_red_blimp', count: 1, spacingTicks: 0,
                xFracBps: 7_000, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
              { atTick: 14, enemyId: 'enemy_foundry_interceptor', count: 4, spacingTicks: 16,
                xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'spline', splineId: 's_curve_right' },
              { atTick: 45, enemyId: 'enemy_citadel_rail_drone', count: 1, spacingTicks: 0,
                xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S9_HP,
                path: 'spline', splineId: 'rear_climb_left', minThreatRank: 2 },
              { atTick: 70, enemyId: 'enemy_aegis_ace', count: 2, spacingTicks: 35,
                xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S9_HP,
                path: 'spline', splineId: 'flank_entry_right', coopOnly: true },
            ],
          },
        ],
      },
    },

    /* ---- seg4: Monolith Junction & 3-Car Armored Rail Train Elite (1_500t) ---- */
    {
      kind: 'fixed_set_piece',
      index: 4,
      durationTicks: 1_500,
      scrollSpeedFx: SCROLL_BASE_FX,
      events: [
        { atTick: 35, enemyId: 'enemy_shutter_bunker', count: 3, spacingTicks: 40,
          xFracBps: 2_600, xStepBps: 2_400, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'scroll_ground' },
        { atTick: 95, enemyId: 'enemy_destructible_hangar', count: 4, spacingTicks: 34,
          xFracBps: 2_200, xStepBps: 1_800, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'scroll_ground' },
        { atTick: 165, enemyId: 'enemy_fuel_depot', count: 1, spacingTicks: 0,
          xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000,
          path: 'scroll_ground', guaranteedDrop: 'medal_cache' },
        // Armored Zeppelin -> medal cache (10-sector Core cadence: S1/S4/S6/S8 crates; exempt).
        { atTick: 235, enemyId: 'enemy_retrofit_zeppelin', count: 1, spacingTicks: 0,
          xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 6_144, hpScaleBps: 10_000, path: 'hover_then_leave',
          guaranteedDrop: 'medal_cache' },
        { atTick: 295, enemyId: 'enemy_foundry_interceptor', count: 6, spacingTicks: 16,
          xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'spline', splineId: 'sweep_left_wave' },
        { atTick: 360, enemyId: 'enemy_fuel_depot', count: 1, spacingTicks: 0,
          xFracBps: 3_600, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 410, enemyId: 'enemy_rail_locomotive', count: 1, spacingTicks: 0,
          xFracBps: RAIL_RIGHT_BPS, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'rail' },
        { atTick: 465, enemyId: 'enemy_rail_flak_car', count: 2, spacingTicks: 42,
          xFracBps: RAIL_RIGHT_BPS, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'rail' },
        { atTick: 515, enemyId: 'enemy_turret_grid_node', count: 2, spacingTicks: 44,
          xFracBps: 3_400, xStepBps: 3_200, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'scroll_ground' },
        // S9 Elite Mini-Boss: 3-Car Armored Rail Train on center track x=5_000 @ t=560/620/680 (3,300 HP loco, <= 12s par TTK).
        { atTick: 560, enemyId: 'enemy_rail_locomotive', count: 1, spacingTicks: 0,
          xFracBps: RAIL_CENTER_BPS, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 110_000,
          path: 'rail', isMiniBoss: true, guaranteedDrop: 'medal_cache' },
        { atTick: 620, enemyId: 'enemy_rail_flak_car', count: 1, spacingTicks: 0,
          xFracBps: RAIL_CENTER_BPS, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'rail' },
        { atTick: 680, enemyId: 'enemy_rail_cannon_car', count: 1, spacingTicks: 0,
          xFracBps: RAIL_CENTER_BPS, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'rail' },
        { atTick: 760, enemyId: 'enemy_slag_minelayer', count: 2, spacingTicks: 42,
          xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'spline', splineId: 'flank_entry_right' },
        // Squadron 1: S-curve sweep (Squadron-Wipe -> medal cache).
        { atTick: 835, enemyId: 'enemy_aegis_ace', count: 4, spacingTicks: 18,
          xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'spline', splineId: 's_curve_right',
          formationId: 1, formationBonusDrop: 'medal_cache' },
        { atTick: 925, enemyId: 'enemy_heavy_landship', count: 1, spacingTicks: 0,
          xFracBps: 3_600, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'scroll_ground',
          linkedTurrets: LANDSHIP_TURRETS },
        // Squadron 2: mirror dive-hooks (Squadron-Wipe -> medal cache).
        { atTick: 995, enemyId: 'enemy_foundry_interceptor', count: 3, spacingTicks: 18,
          xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'spline', splineId: 'dive_hook_left',
          formationId: 2, formationBonusDrop: 'medal_cache' },
        { atTick: 995, enemyId: 'enemy_foundry_interceptor', count: 3, spacingTicks: 18,
          xFracBps: -1, xStepBps: -2_560, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'spline', splineId: 'dive_hook_right',
          formationId: 2, formationBonusDrop: 'medal_cache' },
        { atTick: 1_090, enemyId: 'enemy_rocket_battery', count: 3, spacingTicks: 40,
          xFracBps: 3_000, xStepBps: 2_000, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'scroll_ground' },
        { atTick: 1_195, enemyId: 'enemy_citadel_rail_drone', count: 1, spacingTicks: 0,
          xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'spline', splineId: 'rear_climb_left' },
        { atTick: 1_265, enemyId: 'enemy_super_bomber', count: 1, spacingTicks: 0,
          xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'spline', splineId: 'bomber_cruise_sweep' },
        // Squadron 3: sweep wave (Squadron-Wipe -> medal cache).
        { atTick: 1_325, enemyId: 'enemy_aegis_ace', count: 4, spacingTicks: 18,
          xFracBps: -1, xStepBps: -2_048, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'spline', splineId: 'sweep_right_wave',
          formationId: 3, formationBonusDrop: 'medal_cache' },
        { atTick: 1_410, enemyId: 'enemy_rail_flak_car', count: 2, spacingTicks: 40,
          xFracBps: RAIL_LEFT_BPS, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'rail' },
      ],
    },

    /* ---- seg5: elastic transit III — Citadel Keep Ascent (3 filler + 1 final, air only) ---- */
    {
      kind: 'elastic_transit',
      index: 5,
      baseScrollSpeedFx: SCROLL_BASE_FX,
      maxScrollSpeedFx: SCROLL_ELASTIC_MAX_FX,
      scrollRampFxPerTick: 16,
      seamTileHeightFx: TERRAIN_TILE_FX,
      fillerSubWaves: [
        {
          required: false,
          variants: [
            {
              weight: 1,
              events: [
                { atTick: 14, enemyId: 'enemy_foundry_interceptor', count: 5, spacingTicks: 16,
                  xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'spline', splineId: 's_curve_left' },
                { atTick: 48, enemyId: 'enemy_missile_corvette', count: 2, spacingTicks: 38,
                  xFracBps: 2_800, xStepBps: 4_400, entryOffsetFx: 4_096, hpScaleBps: S9_HP, path: 'hover_then_leave' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 28, enemyId: 'enemy_slag_minelayer', count: 2, spacingTicks: 40,
                  xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'spline', splineId: 'rear_climb_right' },
                { atTick: 14, enemyId: 'enemy_aegis_ace', count: 4, spacingTicks: 18,
                  xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'spline', splineId: 'uturn_center_left' },
              ],
            },
          ],
        },
        {
          required: false,
          variants: [
            {
              weight: 1,
              events: [
                { atTick: 14, enemyId: 'enemy_foundry_interceptor', count: 5, spacingTicks: 16,
                  xFracBps: -1, xStepBps: -2_048, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'spline', splineId: 'sweep_right_wave' },
                { atTick: 48, enemyId: 'enemy_heavy_gunship', count: 1, spacingTicks: 0,
                  xFracBps: 6_200, xStepBps: 0, entryOffsetFx: 6_144, hpScaleBps: S9_HP, path: 'hover_then_leave' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 88, enemyId: 'enemy_sky_frigate', count: 1, spacingTicks: 0,
                  xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'spline', splineId: 'bomber_cruise_sweep' },
                { atTick: 14, enemyId: 'enemy_foundry_interceptor', count: 5, spacingTicks: 16,
                  xFracBps: -1, xStepBps: -2_048, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'spline', splineId: 'pincer_dive_left' },
              ],
            },
          ],
        },
        {
          required: false,
          variants: [
            {
              weight: 1,
              events: [
                { atTick: 88, enemyId: 'enemy_sky_frigate', count: 1, spacingTicks: 0,
                  xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'spline', splineId: 'bomber_cruise_sweep' },
                { atTick: 28, enemyId: 'enemy_slag_minelayer', count: 2, spacingTicks: 40,
                  xFracBps: -1, xStepBps: -2_560, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'spline', splineId: 'flank_entry_left' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 14, enemyId: 'enemy_aegis_ace', count: 4, spacingTicks: 18,
                  xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'spline', splineId: 's_curve_right' },
                { atTick: 48, enemyId: 'enemy_heavy_gunship', count: 1, spacingTicks: 0,
                  xFracBps: 3_600, xStepBps: 0, entryOffsetFx: 6_144, hpScaleBps: S9_HP, path: 'hover_then_leave' },
              ],
            },
          ],
        },
      ],
      finalSubWave: {
        required: true,
        variants: [
          {
            weight: 1,
            events: [
              // Red Blimp #4 -> guaranteed Power pickup before Aegis Monolith.
              { atTick: 53, enemyId: 'enemy_red_blimp', count: 1, spacingTicks: 0,
                xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
              { atTick: 14, enemyId: 'enemy_foundry_interceptor', count: 4, spacingTicks: 16,
                xFracBps: -1, xStepBps: -2_048, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'spline', splineId: 'sweep_right_wave' },
              { atTick: 45, enemyId: 'enemy_citadel_rail_drone', count: 1, spacingTicks: 0,
                xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S9_HP,
                path: 'spline', splineId: 'flank_entry_right', minThreatRank: 1 },
              { atTick: 65, enemyId: 'enemy_aegis_ace', count: 2, spacingTicks: 35,
                xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S9_HP,
                path: 'spline', splineId: 'rear_climb_left', coopOnly: true },
            ],
          },
          {
            weight: 1,
            events: [
              { atTick: 53, enemyId: 'enemy_red_blimp', count: 1, spacingTicks: 0,
                xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
              { atTick: 28, enemyId: 'enemy_slag_minelayer', count: 1, spacingTicks: 0,
                xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'spline', splineId: 'figure8_patrol_left' },
              { atTick: 14, enemyId: 'enemy_foundry_interceptor', count: 4, spacingTicks: 16,
                xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'spline', splineId: 's_curve_left' },
              { atTick: 70, enemyId: 'enemy_aegis_ace', count: 2, spacingTicks: 35,
                xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S9_HP,
                path: 'spline', splineId: 'rear_climb_right', coopOnly: true },
            ],
          },
        ],
      },
    },

    /* ---- seg6: Monolith Fortress Approach (1_140t, breather tail) ---- */
    {
      kind: 'fixed_set_piece',
      index: 6,
      durationTicks: 1_140,
      scrollSpeedFx: SCROLL_BASE_FX,
      isBreatherTail: true,
      events: [
        { atTick: 38, enemyId: 'enemy_slag_minelayer', count: 2, spacingTicks: 38,
          xFracBps: -1, xStepBps: -2_560, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'spline', splineId: 'flank_entry_left' },
        { atTick: 95, enemyId: 'enemy_rail_locomotive', count: 1, spacingTicks: 0,
          xFracBps: RAIL_LEFT_BPS, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'rail' },
        { atTick: 145, enemyId: 'enemy_rail_flak_car', count: 2, spacingTicks: 42,
          xFracBps: RAIL_LEFT_BPS, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'rail' },
        // Squadron 1: sweep wave (Squadron-Wipe -> medal cache).
        { atTick: 220, enemyId: 'enemy_foundry_interceptor', count: 6, spacingTicks: 16,
          xFracBps: -1, xStepBps: -2_048, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'spline', splineId: 'sweep_right_wave',
          formationId: 1, formationBonusDrop: 'medal_cache' },
        { atTick: 300, enemyId: 'enemy_super_bomber', count: 1, spacingTicks: 0,
          xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'spline', splineId: 'bomber_pause_broadside' },
        { atTick: 370, enemyId: 'enemy_shutter_bunker', count: 4, spacingTicks: 32,
          xFracBps: 2_200, xStepBps: 1_800, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'scroll_ground' },
        // Squadron 2: dual mirror pincers (Squadron-Wipe -> medal cache).
        { atTick: 460, enemyId: 'enemy_foundry_interceptor', count: 3, spacingTicks: 18,
          xFracBps: -1, xStepBps: -2_560, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'spline', splineId: 'pincer_left_to_right',
          formationId: 2, formationBonusDrop: 'medal_cache' },
        { atTick: 460, enemyId: 'enemy_foundry_interceptor', count: 3, spacingTicks: 18,
          xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'spline', splineId: 'pincer_right_to_left',
          formationId: 2, formationBonusDrop: 'medal_cache' },
        { atTick: 560, enemyId: 'enemy_rail_flak_car', count: 2, spacingTicks: 42,
          xFracBps: RAIL_RIGHT_BPS, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'rail' },
        { atTick: 640, enemyId: 'enemy_sky_frigate', count: 1, spacingTicks: 0,
          xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'spline', splineId: 'bomber_cruise_sweep' },
        { atTick: 700, enemyId: 'enemy_rocket_battery', count: 2, spacingTicks: 42,
          xFracBps: 3_400, xStepBps: 3_200, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'scroll_ground' },
        // Squadron 3: high U-turn sweep (Squadron-Wipe -> medal cache).
        { atTick: 760, enemyId: 'enemy_foundry_interceptor', count: 6, spacingTicks: 16,
          xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'spline', splineId: 'uturn_center_right',
          formationId: 3, formationBonusDrop: 'medal_cache' },
        { atTick: 855, enemyId: 'enemy_heavy_landship', count: 1, spacingTicks: 0,
          xFracBps: 6_600, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'scroll_ground',
          linkedTurrets: LANDSHIP_TURRETS },
        { atTick: 940, enemyId: 'enemy_turret_grid_node', count: 2, spacingTicks: 46,
          xFracBps: 3_400, xStepBps: 3_200, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'scroll_ground' },
        { atTick: 1_015, enemyId: 'enemy_slag_minelayer', count: 2, spacingTicks: 38,
          xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'spline', splineId: 'rear_climb_left' },
      ],
    },

    /* ---- seg7: Boss Warning -> Aegis Monolith ---- */
    {
      kind: 'boss',
      index: 7,
      bossId: 'boss_s9_aegis_monolith',
      entryTicks: 120,
    },
  ],
};
