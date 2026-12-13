// Fire Sharker — Sector 8 "Tempest Trench" stage script (Act IV, 1.38x HP).
//
// Elastic-Invariant Surface-Safe X-Corridors (LOCKED CONTRACT):
//   - Open 'water' shipping channel strictly in x in [80, 190] px across ALL segments.
//     ALL surface:'sea' units (gunboats, destroyers, sea convoys, heavy cruisers) spawn in
//     xFracBps 3_400..6_600 (x in [91.8, 178.2] px).
//   - Transition-anchored steel sea-fortress rigs ('deck' solid land) on segments 0, 2, 4, 6 at
//     left x in [16, 70] px & right x in [200, 254] px for localY in [24, 960] px.
//     ALL surface:'land' units (coastal batteries, fuel/bomb depots, hangars) spawn strictly on
//     segments 0, 2, 4, 6 at atTick in [60, 860] in xFracBps 1_200..2_000 or 8_000..8_800!
//   - Elastic transit segments (1, 3, 5) are strictly air-only (3 filler + 1 final each).
//   - Fixed total: 1_350 + 1_350 + 1_440 + 1_260 = 5_400t (90.0s).
//   - 1 Elite Mini-Boss on seg 4 (Tempest Storm Gunship, isMiniBoss: true, <= 12s par TTK).
//   - Armored Zeppelin on seg 4 drops a Module crate (10-sector Core cadence: S1/S4/S6/S8).
//   - Bomb Depot on seg 2 east fortress rig (even sector).
import { SCROLL_BASE_FX, SCROLL_ELASTIC_MAX_FX, TERRAIN_TILE_FX } from '../../sim/constants';
import type { SectorDef } from '../types';

const S8_HP = 13_800; // 1.38x combat HP (exempt: supply caches, P-carriers, Armored Zeppelin)

const CRUISER_TURRETS = [
  { offsetXFx: 0, offsetYFx: -12_032 },
  { offsetXFx: 0, offsetYFx: 10_496 },
] as const;

export const SECTOR_8: SectorDef = {
  id: 'sec_8_tempest_trench',
  index: 7,
  actIndex: 4,
  trackId: 'bgm_sector8',
  bossTrackId: 'bgm_boss_act',
  techTier: 4,
  bossId: 'boss_s8_storm_kraken',
  /** 10-sector locked stage boss HP multiplier -> 20,160 HP effective Refit boss HP (monotonic S1 -> S10). */
  bossHpMultBps: 7_200,
  clearNoHitBonusScore: 10,
  clearXpReward: 340,
  segments: [
    /* ---- seg0: Storm Breakwater Entry (1_350t) ---- */
    {
      kind: 'fixed_set_piece',
      index: 0,
      durationTicks: 1_350,
      scrollSpeedFx: SCROLL_BASE_FX,
      events: [
        { atTick: 24, enemyId: 'enemy_torpedo_bomber', count: 4, spacingTicks: 16,
          xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S8_HP,
          path: 'spline', splineId: 'flank_entry_right', formationId: 1, formationBonusDrop: 'medal_cache' },
        { atTick: 80, enemyId: 'enemy_coastal_battery', count: 1, spacingTicks: 0,
          xFracBps: 1_600, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'scroll_ground' },
        { atTick: 120, enemyId: 'enemy_gunboat', count: 3, spacingTicks: 40,
          xFracBps: 3_800, xStepBps: 1_200, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'sea_drift' },
        { atTick: 165, enemyId: 'enemy_carrier_ace', count: 2, spacingTicks: 30,
          xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S8_HP,
          path: 'spline', splineId: 'pincer_dive_right', coopOnly: true },
        { atTick: 220, enemyId: 'enemy_coastal_battery', count: 1, spacingTicks: 0,
          xFracBps: 8_400, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'scroll_ground' },
        { atTick: 265, enemyId: 'enemy_carrier_ace', count: 6, spacingTicks: 12,
          xFracBps: -1, xStepBps: -2_048, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 'pincer_left_to_right',
          formationId: 2, formationBonusDrop: 'medal_cache' },
        // Red Blimp #1 -> guaranteed Power pickup.
        { atTick: 360, enemyId: 'enemy_red_blimp', count: 1, spacingTicks: 0,
          xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
        { atTick: 410, enemyId: 'enemy_heavy_cruiser', count: 1, spacingTicks: 0,
          xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'sea_drift',
          linkedTurrets: CRUISER_TURRETS },
        { atTick: 455, enemyId: 'enemy_fuel_depot', count: 1, spacingTicks: 0,
          xFracBps: 1_600, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 515, enemyId: 'enemy_carrier_ace', count: 6, spacingTicks: 12,
          xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 'sweep_left_wave' },
        // Squadron 3: split mirror dive-hook torpedo bombers (Squadron-Wipe -> medal cache).
        { atTick: 590, enemyId: 'enemy_torpedo_bomber', count: 3, spacingTicks: 16,
          xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 'dive_hook_left',
          formationId: 3, formationBonusDrop: 'medal_cache' },
        { atTick: 590, enemyId: 'enemy_torpedo_bomber', count: 3, spacingTicks: 16,
          xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 'dive_hook_right',
          formationId: 3, formationBonusDrop: 'medal_cache' },
        { atTick: 680, enemyId: 'enemy_destroyer', count: 2, spacingTicks: 75,
          xFracBps: 3_800, xStepBps: 2_400, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'sea_drift' },
        { atTick: 770, enemyId: 'enemy_coastal_battery', count: 1, spacingTicks: 0,
          xFracBps: 8_400, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'scroll_ground' },
        { atTick: 830, enemyId: 'enemy_carrier_ace', count: 7, spacingTicks: 10,
          xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 's_curve_right' },
        { atTick: 920, enemyId: 'enemy_gunboat', count: 3, spacingTicks: 38,
          xFracBps: 3_600, xStepBps: 1_400, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'sea_drift' },
        { atTick: 970, enemyId: 'enemy_carrier_ace', count: 3, spacingTicks: 15,
          xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 'sweep_right_low' },
        { atTick: 1_020, enemyId: 'enemy_carrier_ace', count: 5, spacingTicks: 14,
          xFracBps: -1, xStepBps: -2_048, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 'ace_loop_cw' },
        { atTick: 1_120, enemyId: 'enemy_sea_convoy', count: 1, spacingTicks: 0,
          xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'sea_drift' },
        { atTick: 1_175, enemyId: 'enemy_carrier_ace', count: 3, spacingTicks: 14,
          xFracBps: -1, xStepBps: -2_048, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 'pincer_dive_right' },
        { atTick: 1_230, enemyId: 'enemy_torpedo_bomber', count: 4, spacingTicks: 16,
          xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 'flank_entry_left' },
      ],
    },

    /* ---- seg1: elastic transit I — Gale Squall Line (3 filler + 1 final, air only) ---- */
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
                { atTick: 14, enemyId: 'enemy_carrier_ace', count: 6, spacingTicks: 14,
                  xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 's_curve_left' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 22, enemyId: 'enemy_torpedo_bomber', count: 3, spacingTicks: 24,
                  xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 'dive_hook_left' },
                { atTick: 14, enemyId: 'enemy_carrier_ace', count: 4, spacingTicks: 16,
                  xFracBps: -1, xStepBps: -2_048, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 'sweep_right_wave' },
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
                { atTick: 14, enemyId: 'enemy_carrier_ace', count: 6, spacingTicks: 14,
                  xFracBps: -1, xStepBps: -2_048, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 'pincer_right_to_left' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 20, enemyId: 'enemy_carrier_ace', count: 3, spacingTicks: 24,
                  xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 'ace_loop_ccw' },
                { atTick: 24, enemyId: 'enemy_torpedo_bomber', count: 3, spacingTicks: 24,
                  xFracBps: -1, xStepBps: -2_048, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 'flank_entry_right' },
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
                { atTick: 50, enemyId: 'enemy_heavy_gunship', count: 1, spacingTicks: 0,
                  xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 6_144, hpScaleBps: S8_HP, path: 'hover_then_leave' },
                { atTick: 14, enemyId: 'enemy_carrier_ace', count: 5, spacingTicks: 15,
                  xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 'uturn_right_high' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 36, enemyId: 'enemy_torpedo_bomber', count: 3, spacingTicks: 26,
                  xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 'carrier_launch_left' },
                { atTick: 14, enemyId: 'enemy_carrier_ace', count: 4, spacingTicks: 16,
                  xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 'rear_climb_right' },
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
              { atTick: 14, enemyId: 'enemy_carrier_ace', count: 5, spacingTicks: 15,
                xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 's_curve_right' },
              { atTick: 40, enemyId: 'enemy_torpedo_bomber', count: 1, spacingTicks: 0,
                xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 'flank_entry_left' },
              { atTick: 70, enemyId: 'enemy_carrier_ace', count: 2, spacingTicks: 35,
                xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 'rear_climb_left', coopOnly: true },
            ],
          },
          {
            weight: 1,
            events: [
              { atTick: 53, enemyId: 'enemy_red_blimp', count: 1, spacingTicks: 0,
                xFracBps: 7_000, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
              { atTick: 14, enemyId: 'enemy_carrier_ace', count: 5, spacingTicks: 15,
                xFracBps: -1, xStepBps: -2_048, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 'sweep_left_wave' },
              { atTick: 40, enemyId: 'enemy_torpedo_bomber', count: 1, spacingTicks: 0,
                xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 'carrier_launch_right' },
              { atTick: 70, enemyId: 'enemy_carrier_ace', count: 2, spacingTicks: 35,
                xFracBps: -1, xStepBps: -2_560, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 'flank_entry_right', coopOnly: true },
            ],
          },
        ],
      },
    },

    /* ---- seg2: Offshore Fortress Rigs & Cruiser Gauntlet (1_350t) ---- */
    {
      kind: 'fixed_set_piece',
      index: 2,
      durationTicks: 1_350,
      scrollSpeedFx: SCROLL_BASE_FX,
      events: [
        { atTick: 35, enemyId: 'enemy_carrier_ace', count: 4, spacingTicks: 16,
          xFracBps: -1, xStepBps: -2_048, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 'sweep_right_wave' },
        { atTick: 80, enemyId: 'enemy_coastal_battery', count: 1, spacingTicks: 0,
          xFracBps: 1_600, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'scroll_ground' },
        { atTick: 120, enemyId: 'enemy_coastal_battery', count: 1, spacingTicks: 0,
          xFracBps: 8_400, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'scroll_ground' },
        { atTick: 180, enemyId: 'enemy_heavy_gunship', count: 1, spacingTicks: 0,
          xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 6_144, hpScaleBps: 10_000,
          path: 'hover_then_leave', guaranteedDrop: 'medal_cache' },
        { atTick: 240, enemyId: 'enemy_fuel_depot', count: 1, spacingTicks: 0,
          xFracBps: 1_600, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 300, enemyId: 'enemy_gunboat', count: 3, spacingTicks: 38,
          xFracBps: 3_600, xStepBps: 1_400, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'sea_drift' },
        // Squadron 1: S-curve sweep (Squadron-Wipe -> medal cache).
        { atTick: 350, enemyId: 'enemy_carrier_ace', count: 7, spacingTicks: 10,
          xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 's_curve_right',
          formationId: 1, formationBonusDrop: 'medal_cache' },
        { atTick: 425, enemyId: 'enemy_bomb_depot', count: 1, spacingTicks: 0,
          xFracBps: 8_400, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 490, enemyId: 'enemy_fuel_depot', count: 1, spacingTicks: 0,
          xFracBps: 1_600, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 540, enemyId: 'enemy_heavy_cruiser', count: 1, spacingTicks: 0,
          xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'sea_drift',
          linkedTurrets: CRUISER_TURRETS },
        { atTick: 580, enemyId: 'enemy_carrier_ace', count: 2, spacingTicks: 25,
          xFracBps: -1, xStepBps: 3_072, entryOffsetFx: 0, hpScaleBps: S8_HP,
          path: 'spline', splineId: 'rear_climb_right', minThreatRank: 1 },
        { atTick: 610, enemyId: 'enemy_torpedo_bomber', count: 5, spacingTicks: 14,
          xFracBps: -1, xStepBps: -2_048, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 'pincer_dive_left' },
        { atTick: 710, enemyId: 'enemy_coastal_battery', count: 1, spacingTicks: 0,
          xFracBps: 1_600, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'scroll_ground' },
        { atTick: 775, enemyId: 'enemy_destructible_hangar', count: 1, spacingTicks: 0,
          xFracBps: 8_400, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'scroll_ground' },
        { atTick: 820, enemyId: 'enemy_carrier_ace', count: 3, spacingTicks: 15,
          xFracBps: -1, xStepBps: -2_048, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 'flank_entry_right' },
        { atTick: 860, enemyId: 'enemy_destroyer', count: 2, spacingTicks: 65,
          xFracBps: 3_800, xStepBps: 2_400, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'sea_drift' },
        { atTick: 935, enemyId: 'enemy_carrier_ace', count: 7, spacingTicks: 10,
          xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 'sweep_right_low' },
        { atTick: 1_000, enemyId: 'enemy_torpedo_bomber', count: 2, spacingTicks: 20,
          xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 'dive_hook_right' },
        // Squadron 2: high hairpin U-turn aces (Squadron-Wipe -> medal cache).
        { atTick: 1_055, enemyId: 'enemy_carrier_ace', count: 5, spacingTicks: 15,
          xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 'uturn_left_high',
          formationId: 2, formationBonusDrop: 'medal_cache' },
        { atTick: 1_150, enemyId: 'enemy_gunboat', count: 2, spacingTicks: 40,
          xFracBps: 4_000, xStepBps: 2_000, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'sea_drift' },
        { atTick: 1_195, enemyId: 'enemy_carrier_ace', count: 3, spacingTicks: 14,
          xFracBps: -1, xStepBps: -2_048, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 'sweep_right_wave' },
        { atTick: 1_240, enemyId: 'enemy_torpedo_bomber', count: 4, spacingTicks: 16,
          xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 'sweep_left_low' },
      ],
    },

    /* ---- seg3: elastic transit II — Eye of the Storm (3 filler + 1 final, air only) ---- */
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
                { atTick: 14, enemyId: 'enemy_carrier_ace', count: 6, spacingTicks: 14,
                  xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 's_curve_left' },
                { atTick: 48, enemyId: 'enemy_torpedo_bomber', count: 2, spacingTicks: 22,
                  xFracBps: -1, xStepBps: -2_560, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 'flank_entry_right' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 24, enemyId: 'enemy_torpedo_bomber', count: 3, spacingTicks: 24,
                  xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 'rear_climb_right' },
                { atTick: 14, enemyId: 'enemy_carrier_ace', count: 4, spacingTicks: 16,
                  xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 'uturn_right_high' },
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
                  xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 'bomber_cruise_sweep' },
                { atTick: 14, enemyId: 'enemy_carrier_ace', count: 5, spacingTicks: 15,
                  xFracBps: -1, xStepBps: -2_048, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 'sweep_right_wave' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 14, enemyId: 'enemy_carrier_ace', count: 6, spacingTicks: 14,
                  xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 'sweep_left_wave' },
                { atTick: 48, enemyId: 'enemy_carrier_ace', count: 2, spacingTicks: 22,
                  xFracBps: -1, xStepBps: -2_560, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 'ace_loop_ccw' },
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
                { atTick: 24, enemyId: 'enemy_torpedo_bomber', count: 3, spacingTicks: 26,
                  xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 'flank_entry_right' },
                { atTick: 14, enemyId: 'enemy_carrier_ace', count: 4, spacingTicks: 16,
                  xFracBps: -1, xStepBps: -2_048, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 'pincer_dive_left' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 50, enemyId: 'enemy_heavy_gunship', count: 1, spacingTicks: 0,
                  xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 6_144, hpScaleBps: S8_HP, path: 'hover_then_leave' },
                { atTick: 14, enemyId: 'enemy_carrier_ace', count: 5, spacingTicks: 15,
                  xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 's_curve_right' },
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
              { atTick: 24, enemyId: 'enemy_torpedo_bomber', count: 1, spacingTicks: 0,
                xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 'flank_entry_right' },
              { atTick: 14, enemyId: 'enemy_carrier_ace', count: 5, spacingTicks: 15,
                xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 'sweep_right_low' },
              { atTick: 50, enemyId: 'enemy_carrier_ace', count: 1, spacingTicks: 0,
                xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S8_HP,
                path: 'spline', splineId: 'uturn_center_left', minThreatRank: 2 },
              { atTick: 65, enemyId: 'enemy_carrier_ace', count: 2, spacingTicks: 35,
                xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S8_HP,
                path: 'spline', splineId: 'rear_climb_left', coopOnly: true },
            ],
          },
          {
            weight: 1,
            events: [
              { atTick: 53, enemyId: 'enemy_red_blimp', count: 1, spacingTicks: 0,
                xFracBps: 7_000, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
              { atTick: 14, enemyId: 'enemy_carrier_ace', count: 5, spacingTicks: 15,
                xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 's_curve_right' },
              { atTick: 45, enemyId: 'enemy_torpedo_bomber', count: 1, spacingTicks: 0,
                xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S8_HP,
                path: 'spline', splineId: 'rear_climb_left', minThreatRank: 2 },
              { atTick: 70, enemyId: 'enemy_carrier_ace', count: 2, spacingTicks: 35,
                xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S8_HP,
                path: 'spline', splineId: 'flank_entry_right', coopOnly: true },
            ],
          },
        ],
      },
    },

    /* ---- seg4: Trench Sea-Fortress & Storm Gunship Mini-Boss (1_440t) ---- */
    {
      kind: 'fixed_set_piece',
      index: 4,
      durationTicks: 1_440,
      scrollSpeedFx: SCROLL_BASE_FX,
      events: [
        { atTick: 35, enemyId: 'enemy_carrier_ace', count: 4, spacingTicks: 16,
          xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 'sweep_left_wave' },
        { atTick: 85, enemyId: 'enemy_destructible_hangar', count: 1, spacingTicks: 0,
          xFracBps: 1_600, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'scroll_ground' },
        { atTick: 155, enemyId: 'enemy_sea_convoy', count: 1, spacingTicks: 0,
          xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000,
          path: 'sea_drift', guaranteedDrop: 'medal_cache' },
        // Armored Zeppelin -> guaranteed Module crate (10-sector Core cadence: S1/S4/S6/S8; exempt).
        { atTick: 240, enemyId: 'enemy_retrofit_zeppelin', count: 1, spacingTicks: 0,
          xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 6_144, hpScaleBps: 10_000, path: 'hover_then_leave',
          guaranteedDrop: 'retrofit_crate' },
        { atTick: 295, enemyId: 'enemy_carrier_ace', count: 7, spacingTicks: 10,
          xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 'sweep_right_wave' },
        { atTick: 350, enemyId: 'enemy_fuel_depot', count: 1, spacingTicks: 0,
          xFracBps: 8_400, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 410, enemyId: 'enemy_coastal_battery', count: 1, spacingTicks: 0,
          xFracBps: 1_600, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'scroll_ground' },
        // Squadron 1: S-curve sweep (Squadron-Wipe -> medal cache).
        { atTick: 480, enemyId: 'enemy_torpedo_bomber', count: 5, spacingTicks: 15,
          xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 's_curve_right',
          formationId: 1, formationBonusDrop: 'medal_cache' },
        { atTick: 585, enemyId: 'enemy_heavy_cruiser', count: 1, spacingTicks: 0,
          xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'sea_drift',
          linkedTurrets: CRUISER_TURRETS },
        // S8 Elite Mini-Boss: Tempest Storm Gunship (2,400 HP, <= 12s par TTK).
        { atTick: 700, enemyId: 'enemy_heavy_gunship', count: 1, spacingTicks: 0,
          xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 6_144, hpScaleBps: 75_000,
          path: 'hover_then_leave', isMiniBoss: true, guaranteedDrop: 'medal_cache' },
        { atTick: 780, enemyId: 'enemy_coastal_battery', count: 1, spacingTicks: 0,
          xFracBps: 8_400, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'scroll_ground' },
        // Squadron 2: mirror dive-hooks (Squadron-Wipe -> medal cache).
        { atTick: 870, enemyId: 'enemy_carrier_ace', count: 3, spacingTicks: 15,
          xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 'dive_hook_left',
          formationId: 2, formationBonusDrop: 'medal_cache' },
        { atTick: 870, enemyId: 'enemy_carrier_ace', count: 3, spacingTicks: 15,
          xFracBps: -1, xStepBps: -2_560, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 'dive_hook_right',
          formationId: 2, formationBonusDrop: 'medal_cache' },
        // Squadron 3: sweep wave (Squadron-Wipe -> medal cache).
        { atTick: 930, enemyId: 'enemy_carrier_ace', count: 7, spacingTicks: 10,
          xFracBps: -1, xStepBps: -2_048, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 'sweep_left_wave',
          formationId: 3, formationBonusDrop: 'medal_cache' },
        { atTick: 1_000, enemyId: 'enemy_destroyer', count: 2, spacingTicks: 55,
          xFracBps: 3_800, xStepBps: 2_400, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'sea_drift' },
        { atTick: 1_100, enemyId: 'enemy_torpedo_bomber', count: 3, spacingTicks: 24,
          xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 'rear_climb_left' },
        { atTick: 1_205, enemyId: 'enemy_carrier_ace', count: 2, spacingTicks: 18,
          xFracBps: -1, xStepBps: 3_072, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 'ace_loop_cw' },
        { atTick: 1_205, enemyId: 'enemy_carrier_ace', count: 2, spacingTicks: 18,
          xFracBps: -1, xStepBps: -3_072, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 'ace_loop_ccw' },
        { atTick: 1_325, enemyId: 'enemy_gunboat', count: 2, spacingTicks: 30,
          xFracBps: 4_000, xStepBps: 2_000, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'sea_drift' },
      ],
    },

    /* ---- seg5: elastic transit III — Storm Surge Approach (3 filler + 1 final, air only) ---- */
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
                { atTick: 14, enemyId: 'enemy_carrier_ace', count: 6, spacingTicks: 14,
                  xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 's_curve_left' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 24, enemyId: 'enemy_torpedo_bomber', count: 3, spacingTicks: 24,
                  xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 'rear_climb_right' },
                { atTick: 14, enemyId: 'enemy_carrier_ace', count: 4, spacingTicks: 16,
                  xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 'uturn_center_left' },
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
                { atTick: 14, enemyId: 'enemy_carrier_ace', count: 6, spacingTicks: 14,
                  xFracBps: -1, xStepBps: -2_048, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 'sweep_right_wave' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 88, enemyId: 'enemy_sky_frigate', count: 1, spacingTicks: 0,
                  xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 'bomber_cruise_sweep' },
                { atTick: 14, enemyId: 'enemy_carrier_ace', count: 5, spacingTicks: 16,
                  xFracBps: -1, xStepBps: -2_048, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 'pincer_dive_left' },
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
                { atTick: 50, enemyId: 'enemy_heavy_gunship', count: 1, spacingTicks: 0,
                  xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 6_144, hpScaleBps: S8_HP, path: 'hover_then_leave' },
                { atTick: 24, enemyId: 'enemy_torpedo_bomber', count: 3, spacingTicks: 24,
                  xFracBps: -1, xStepBps: -2_048, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 'flank_entry_left' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 14, enemyId: 'enemy_carrier_ace', count: 6, spacingTicks: 14,
                  xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 's_curve_right' },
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
              // Red Blimp #4 -> guaranteed Power pickup before Tempest Supercarrier.
              { atTick: 53, enemyId: 'enemy_red_blimp', count: 1, spacingTicks: 0,
                xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
              { atTick: 14, enemyId: 'enemy_carrier_ace', count: 5, spacingTicks: 15,
                xFracBps: -1, xStepBps: -2_048, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 'sweep_right_wave' },
              { atTick: 45, enemyId: 'enemy_torpedo_bomber', count: 1, spacingTicks: 0,
                xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S8_HP,
                path: 'spline', splineId: 'flank_entry_right', minThreatRank: 1 },
              { atTick: 65, enemyId: 'enemy_carrier_ace', count: 2, spacingTicks: 35,
                xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S8_HP,
                path: 'spline', splineId: 'rear_climb_left', coopOnly: true },
            ],
          },
          {
            weight: 1,
            events: [
              { atTick: 53, enemyId: 'enemy_red_blimp', count: 1, spacingTicks: 0,
                xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
              { atTick: 36, enemyId: 'enemy_torpedo_bomber', count: 2, spacingTicks: 24,
                xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 'carrier_launch_left' },
              { atTick: 14, enemyId: 'enemy_carrier_ace', count: 4, spacingTicks: 16,
                xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 's_curve_left' },
              { atTick: 70, enemyId: 'enemy_carrier_ace', count: 2, spacingTicks: 35,
                xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S8_HP,
                path: 'spline', splineId: 'rear_climb_right', coopOnly: true },
            ],
          },
        ],
      },
    },

    /* ---- seg6: Tempest Fleet Approach (1_260t, breather tail) ---- */
    {
      kind: 'fixed_set_piece',
      index: 6,
      durationTicks: 1_260,
      scrollSpeedFx: SCROLL_BASE_FX,
      isBreatherTail: true,
      events: [
        { atTick: 40, enemyId: 'enemy_torpedo_bomber', count: 3, spacingTicks: 24,
          xFracBps: -1, xStepBps: -2_048, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 'flank_entry_left' },
        { atTick: 100, enemyId: 'enemy_coastal_battery', count: 1, spacingTicks: 0,
          xFracBps: 1_600, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'scroll_ground' },
        { atTick: 145, enemyId: 'enemy_destroyer', count: 2, spacingTicks: 50,
          xFracBps: 3_800, xStepBps: 2_400, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'sea_drift' },
        // Squadron 1: sweep wave (Squadron-Wipe -> medal cache).
        { atTick: 215, enemyId: 'enemy_carrier_ace', count: 5, spacingTicks: 14,
          xFracBps: -1, xStepBps: -2_048, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 'sweep_right_wave',
          formationId: 1, formationBonusDrop: 'medal_cache' },
        { atTick: 265, enemyId: 'enemy_super_bomber', count: 1, spacingTicks: 0,
          xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 'bomber_pause_broadside' },
        { atTick: 345, enemyId: 'enemy_coastal_battery', count: 1, spacingTicks: 0,
          xFracBps: 8_400, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'scroll_ground' },
        { atTick: 390, enemyId: 'enemy_carrier_ace', count: 7, spacingTicks: 10,
          xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 's_curve_left' },
        // Squadron 2: dual mirror pincers (Squadron-Wipe -> medal cache).
        { atTick: 455, enemyId: 'enemy_carrier_ace', count: 3, spacingTicks: 16,
          xFracBps: -1, xStepBps: -2_560, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 'pincer_left_to_right',
          formationId: 2, formationBonusDrop: 'medal_cache' },
        { atTick: 455, enemyId: 'enemy_carrier_ace', count: 3, spacingTicks: 16,
          xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 'pincer_right_to_left',
          formationId: 2, formationBonusDrop: 'medal_cache' },
        { atTick: 560, enemyId: 'enemy_gunboat', count: 3, spacingTicks: 34,
          xFracBps: 3_600, xStepBps: 1_400, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'sea_drift' },
        { atTick: 650, enemyId: 'enemy_sky_frigate', count: 1, spacingTicks: 0,
          xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 'bomber_cruise_sweep' },
        // Squadron 3: mirror barrel loops (Squadron-Wipe -> medal cache).
        { atTick: 745, enemyId: 'enemy_carrier_ace', count: 3, spacingTicks: 16,
          xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 'ace_loop_cw',
          formationId: 3, formationBonusDrop: 'medal_cache' },
        { atTick: 745, enemyId: 'enemy_carrier_ace', count: 3, spacingTicks: 16,
          xFracBps: -1, xStepBps: -2_560, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 'ace_loop_ccw',
          formationId: 3, formationBonusDrop: 'medal_cache' },
        { atTick: 850, enemyId: 'enemy_heavy_cruiser', count: 1, spacingTicks: 0,
          xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'sea_drift',
          linkedTurrets: CRUISER_TURRETS },
        { atTick: 915, enemyId: 'enemy_carrier_ace', count: 7, spacingTicks: 10,
          xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 'sweep_left_wave' },
        { atTick: 1_000, enemyId: 'enemy_destroyer', count: 1, spacingTicks: 0,
          xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'sea_drift' },
        { atTick: 1_070, enemyId: 'enemy_carrier_ace', count: 4, spacingTicks: 16,
          xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 'uturn_center_right' },
        { atTick: 1_150, enemyId: 'enemy_torpedo_bomber', count: 3, spacingTicks: 24,
          xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 'rear_climb_left' },
      ],
    },

    /* ---- seg7: Boss Warning -> Tempest Supercarrier ---- */
    {
      kind: 'boss',
      index: 7,
      bossId: 'boss_s8_storm_kraken',
      entryTicks: 120,
    },
  ],
};
