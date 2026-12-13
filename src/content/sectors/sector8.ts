// Fire Sharker — Sector 8 "Tempest Trench" stage script (Act IV, 1.31x HP).
//
// Elastic-Invariant Surface-Safe X-Corridors (LOCKED CONTRACT):
//   - Open 'water' shipping channel strictly in x in [80, 190] px across ALL segments.
//     ALL surface:'sea' units (gunboats, destroyers, sea convoys, heavy cruisers) spawn in
//     xFracBps 3_400..6_600 (x in [91.8, 178.2] px).
//   - Transition-anchored steel sea-fortress rigs ('deck' solid land) on segments 0, 2, 4, 6 at
//     left x in [16, 70] px & right x in [200, 254] px.
//     ALL surface:'land' units (coastal batteries, radar spires, depots, hangars) spawn strictly on
//     segments 0, 2, 4, 6 at atTick in [60, 560] in xFracBps 1_200..2_000 or 8_000..8_800!
//   - Elastic transit segments (1, 3, 5) are strictly air-only (3 filler + 1 final each).
//   - Distinct rhythmic arc: 1_440 + 1_260 + 1_380 + 1_320 = 5_400t (90.0s).
//   - 1 Elite Mini-Boss on seg 4 (moving Heavy Cruiser w/ 2 linked turrets @ t=620, 100_000 bps, <= 12s par TTK).
//   - Armored Zeppelin on seg 4 drops a Module crate (10-sector Core cadence: S1/S4/S6/S8).
//   - Bomb Depot on seg 2 east fortress rig (even sector).
import { SCROLL_BASE_FX, SCROLL_ELASTIC_MAX_FX, TERRAIN_TILE_FX } from '../../sim/constants';
import type { SectorDef } from '../types';

const S8_HP = 13_100; // 1.31x combat HP (exempt: supply caches, P-carriers, Armored Zeppelin)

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
    /* ---- seg0: Storm Breakwater Assault (1_440t) ---- */
    {
      kind: 'fixed_set_piece',
      index: 0,
      durationTicks: 1_440,
      scrollSpeedFx: SCROLL_BASE_FX,
      events: [
        { atTick: 18, enemyId: 'enemy_torpedo_bomber', count: 4, spacingTicks: 20,
          xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S8_HP,
          path: 'spline', splineId: 'flank_entry_right', formationId: 1, formationBonusDrop: 'medal_cache' },
        { atTick: 75, enemyId: 'enemy_coastal_battery', count: 1, spacingTicks: 0,
          xFracBps: 1_600, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'scroll_ground' },
        { atTick: 125, enemyId: 'enemy_gunboat', count: 3, spacingTicks: 42,
          xFracBps: 3_800, xStepBps: 1_200, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'sea_drift' },
        { atTick: 170, enemyId: 'enemy_carrier_ace', count: 2, spacingTicks: 30,
          xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S8_HP,
          path: 'spline', splineId: 'pincer_dive_right', coopOnly: true },
        { atTick: 220, enemyId: 'enemy_radar_spire', count: 1, spacingTicks: 0,
          xFracBps: 8_400, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'scroll_ground' },
        { atTick: 265, enemyId: 'enemy_carrier_ace', count: 5, spacingTicks: 22,
          xFracBps: -1, xStepBps: -2_048, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 'pincer_left_to_right',
          formationId: 2, formationBonusDrop: 'medal_cache' },
        // Red Blimp #1 -> guaranteed Power pickup.
        { atTick: 360, enemyId: 'enemy_red_blimp', count: 1, spacingTicks: 0,
          xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
        { atTick: 410, enemyId: 'enemy_heavy_cruiser', count: 1, spacingTicks: 0,
          xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'sea_drift',
          linkedTurrets: CRUISER_TURRETS },
        { atTick: 460, enemyId: 'enemy_fuel_depot', count: 1, spacingTicks: 0,
          xFracBps: 1_600, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 525, enemyId: 'enemy_coastal_battery', count: 1, spacingTicks: 0,
          xFracBps: 8_400, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'scroll_ground' },
        // Squadron 3: split mirror dive-hook torpedo bombers (Squadron-Wipe -> medal cache).
        { atTick: 585, enemyId: 'enemy_torpedo_bomber', count: 3, spacingTicks: 24,
          xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 'dive_hook_left',
          formationId: 3, formationBonusDrop: 'medal_cache' },
        { atTick: 585, enemyId: 'enemy_torpedo_bomber', count: 3, spacingTicks: 24,
          xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 'dive_hook_right',
          formationId: 3, formationBonusDrop: 'medal_cache' },
        { atTick: 690, enemyId: 'enemy_destroyer', count: 2, spacingTicks: 65,
          xFracBps: 3_800, xStepBps: 2_400, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'sea_drift' },
        { atTick: 790, enemyId: 'enemy_heavy_gunship', count: 1, spacingTicks: 0,
          xFracBps: 3_400, xStepBps: 0, entryOffsetFx: 6_144, hpScaleBps: S8_HP, path: 'hover_then_leave' },
        { atTick: 855, enemyId: 'enemy_carrier_ace', count: 5, spacingTicks: 22,
          xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 's_curve_right' },
        { atTick: 950, enemyId: 'enemy_gunboat', count: 3, spacingTicks: 42,
          xFracBps: 3_600, xStepBps: 1_400, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'sea_drift' },
        { atTick: 1_030, enemyId: 'enemy_torpedo_bomber', count: 4, spacingTicks: 24,
          xFracBps: -1, xStepBps: -2_048, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 'carrier_launch_right' },
        { atTick: 1_130, enemyId: 'enemy_sea_convoy', count: 1, spacingTicks: 0,
          xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'sea_drift' },
        { atTick: 1_215, enemyId: 'enemy_destroyer', count: 2, spacingTicks: 60,
          xFracBps: 3_800, xStepBps: 2_400, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'sea_drift' },
        { atTick: 1_315, enemyId: 'enemy_torpedo_bomber', count: 4, spacingTicks: 22,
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
                { atTick: 14, enemyId: 'enemy_carrier_ace', count: 4, spacingTicks: 22,
                  xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 's_curve_left' },
                { atTick: 60, enemyId: 'enemy_torpedo_bomber', count: 3, spacingTicks: 26,
                  xFracBps: -1, xStepBps: -2_048, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 'flank_entry_right' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 52, enemyId: 'enemy_torpedo_bomber', count: 3, spacingTicks: 26,
                  xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 'dive_hook_left' },
                { atTick: 14, enemyId: 'enemy_carrier_ace', count: 4, spacingTicks: 22,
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
                { atTick: 14, enemyId: 'enemy_carrier_ace', count: 4, spacingTicks: 22,
                  xFracBps: -1, xStepBps: -2_048, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 'pincer_right_to_left' },
                { atTick: 64, enemyId: 'enemy_missile_corvette', count: 2, spacingTicks: 42,
                  xFracBps: 3_000, xStepBps: 4_000, entryOffsetFx: 4_096, hpScaleBps: S8_HP, path: 'hover_then_leave' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 20, enemyId: 'enemy_carrier_ace', count: 3, spacingTicks: 24,
                  xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 'ace_loop_ccw' },
                { atTick: 56, enemyId: 'enemy_torpedo_bomber', count: 3, spacingTicks: 26,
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
                { atTick: 60, enemyId: 'enemy_heavy_gunship', count: 1, spacingTicks: 0,
                  xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 6_144, hpScaleBps: S8_HP, path: 'hover_then_leave' },
                { atTick: 24, enemyId: 'enemy_torpedo_bomber', count: 4, spacingTicks: 24,
                  xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 'uturn_right_high' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 56, enemyId: 'enemy_torpedo_bomber', count: 3, spacingTicks: 26,
                  xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 'carrier_launch_left' },
                { atTick: 14, enemyId: 'enemy_carrier_ace', count: 4, spacingTicks: 22,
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
              { atTick: 14, enemyId: 'enemy_carrier_ace', count: 4, spacingTicks: 22,
                xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 's_curve_right' },
              { atTick: 58, enemyId: 'enemy_torpedo_bomber', count: 2, spacingTicks: 28,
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
              { atTick: 14, enemyId: 'enemy_carrier_ace', count: 4, spacingTicks: 22,
                xFracBps: -1, xStepBps: -2_048, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 'sweep_left_wave' },
              { atTick: 58, enemyId: 'enemy_torpedo_bomber', count: 2, spacingTicks: 28,
                xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 'carrier_launch_right' },
              { atTick: 70, enemyId: 'enemy_carrier_ace', count: 2, spacingTicks: 35,
                xFracBps: -1, xStepBps: -2_560, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 'flank_entry_right', coopOnly: true },
            ],
          },
        ],
      },
    },

    /* ---- seg2: Offshore Fortress Rigs & Cruiser Sprint (1_260t) ---- */
    {
      kind: 'fixed_set_piece',
      index: 2,
      durationTicks: 1_260,
      scrollSpeedFx: SCROLL_BASE_FX,
      events: [
        { atTick: 35, enemyId: 'enemy_carrier_ace', count: 4, spacingTicks: 16,
          xFracBps: -1, xStepBps: -2_048, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 'sweep_right_wave' },
        { atTick: 75, enemyId: 'enemy_coastal_battery', count: 1, spacingTicks: 0,
          xFracBps: 1_600, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'scroll_ground' },
        { atTick: 115, enemyId: 'enemy_coastal_battery', count: 1, spacingTicks: 0,
          xFracBps: 8_400, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'scroll_ground' },
        { atTick: 175, enemyId: 'enemy_heavy_gunship', count: 1, spacingTicks: 0,
          xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 6_144, hpScaleBps: 10_000,
          path: 'hover_then_leave', guaranteedDrop: 'medal_cache' },
        { atTick: 215, enemyId: 'enemy_fuel_depot', count: 1, spacingTicks: 0,
          xFracBps: 1_600, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 245, enemyId: 'enemy_gunboat', count: 3, spacingTicks: 42,
          xFracBps: 3_600, xStepBps: 1_400, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'sea_drift' },
        // Squadron 1: S-curve sweep (Squadron-Wipe -> medal cache).
        { atTick: 345, enemyId: 'enemy_carrier_ace', count: 5, spacingTicks: 20,
          xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 's_curve_right',
          formationId: 1, formationBonusDrop: 'medal_cache' },
        { atTick: 425, enemyId: 'enemy_bomb_depot', count: 1, spacingTicks: 0,
          xFracBps: 8_400, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 485, enemyId: 'enemy_fuel_depot', count: 1, spacingTicks: 0,
          xFracBps: 1_600, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 530, enemyId: 'enemy_destructible_hangar', count: 1, spacingTicks: 0,
          xFracBps: 8_400, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'scroll_ground' },
        { atTick: 560, enemyId: 'enemy_heavy_cruiser', count: 1, spacingTicks: 0,
          xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'sea_drift',
          linkedTurrets: CRUISER_TURRETS },
        { atTick: 605, enemyId: 'enemy_carrier_ace', count: 2, spacingTicks: 25,
          xFracBps: -1, xStepBps: 3_072, entryOffsetFx: 0, hpScaleBps: S8_HP,
          path: 'spline', splineId: 'rear_climb_right', minThreatRank: 1 },
        { atTick: 645, enemyId: 'enemy_torpedo_bomber', count: 5, spacingTicks: 22,
          xFracBps: -1, xStepBps: -2_048, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 'pincer_dive_left' },
        { atTick: 745, enemyId: 'enemy_destroyer', count: 2, spacingTicks: 60,
          xFracBps: 3_800, xStepBps: 2_400, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'sea_drift' },
        { atTick: 840, enemyId: 'enemy_heavy_gunship', count: 1, spacingTicks: 0,
          xFracBps: 6_400, xStepBps: 0, entryOffsetFx: 6_144, hpScaleBps: S8_HP, path: 'hover_then_leave' },
        { atTick: 905, enemyId: 'enemy_torpedo_bomber', count: 4, spacingTicks: 22,
          xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 'dive_hook_right' },
        // Squadron 2: high hairpin U-turn aces (Squadron-Wipe -> medal cache).
        { atTick: 1_000, enemyId: 'enemy_carrier_ace', count: 5, spacingTicks: 22,
          xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 'uturn_left_high',
          formationId: 2, formationBonusDrop: 'medal_cache' },
        { atTick: 1_110, enemyId: 'enemy_gunboat', count: 3, spacingTicks: 42,
          xFracBps: 3_600, xStepBps: 1_400, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'sea_drift' },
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
                { atTick: 14, enemyId: 'enemy_carrier_ace', count: 4, spacingTicks: 16,
                  xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 's_curve_left' },
                { atTick: 34, enemyId: 'enemy_torpedo_bomber', count: 3, spacingTicks: 20,
                  xFracBps: -1, xStepBps: -2_560, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 'flank_entry_right' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 32, enemyId: 'enemy_torpedo_bomber', count: 3, spacingTicks: 20,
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
                { atTick: 48, enemyId: 'enemy_heavy_gunship', count: 1, spacingTicks: 0,
                  xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 6_144, hpScaleBps: S8_HP, path: 'hover_then_leave' },
                { atTick: 20, enemyId: 'enemy_torpedo_bomber', count: 4, spacingTicks: 18,
                  xFracBps: -1, xStepBps: -2_048, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 'sweep_right_wave' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 14, enemyId: 'enemy_carrier_ace', count: 4, spacingTicks: 16,
                  xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 'sweep_left_wave' },
                { atTick: 36, enemyId: 'enemy_missile_corvette', count: 2, spacingTicks: 34,
                  xFracBps: 2_800, xStepBps: 4_400, entryOffsetFx: 4_096, hpScaleBps: S8_HP, path: 'hover_then_leave' },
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
                { atTick: 34, enemyId: 'enemy_torpedo_bomber', count: 3, spacingTicks: 20,
                  xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 'flank_entry_right' },
                { atTick: 14, enemyId: 'enemy_carrier_ace', count: 4, spacingTicks: 16,
                  xFracBps: -1, xStepBps: -2_048, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 'pincer_dive_left' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 48, enemyId: 'enemy_heavy_gunship', count: 1, spacingTicks: 0,
                  xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 6_144, hpScaleBps: S8_HP, path: 'hover_then_leave' },
                { atTick: 14, enemyId: 'enemy_carrier_ace', count: 4, spacingTicks: 16,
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
              { atTick: 58, enemyId: 'enemy_torpedo_bomber', count: 2, spacingTicks: 28,
                xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 'flank_entry_right' },
              { atTick: 14, enemyId: 'enemy_carrier_ace', count: 4, spacingTicks: 22,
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
              { atTick: 14, enemyId: 'enemy_carrier_ace', count: 4, spacingTicks: 24,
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

    /* ---- seg4: Trench Sea-Fortress & Flagship Cruiser Elite (1_380t) ---- */
    {
      kind: 'fixed_set_piece',
      index: 4,
      durationTicks: 1_380,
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
        { atTick: 300, enemyId: 'enemy_torpedo_bomber', count: 4, spacingTicks: 18,
          xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 'sweep_right_wave' },
        { atTick: 350, enemyId: 'enemy_fuel_depot', count: 1, spacingTicks: 0,
          xFracBps: 8_400, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 410, enemyId: 'enemy_coastal_battery', count: 1, spacingTicks: 0,
          xFracBps: 1_600, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'scroll_ground' },
        { atTick: 465, enemyId: 'enemy_radar_spire', count: 1, spacingTicks: 0,
          xFracBps: 8_400, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'scroll_ground' },
        // Squadron 1: S-curve torpedo sweep (Squadron-Wipe -> medal cache).
        { atTick: 515, enemyId: 'enemy_torpedo_bomber', count: 5, spacingTicks: 16,
          xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 's_curve_right',
          formationId: 1, formationBonusDrop: 'medal_cache' },
        // S8 Elite Mini-Boss: Moving Flagship Heavy Cruiser w/ 2 linked turrets @ t=620 (5,400 HP, <= 12s par TTK).
        { atTick: 620, enemyId: 'enemy_heavy_cruiser', count: 1, spacingTicks: 0,
          xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 100_000,
          path: 'sea_drift', linkedTurrets: CRUISER_TURRETS, isMiniBoss: true, guaranteedDrop: 'medal_cache' },
        { atTick: 705, enemyId: 'enemy_gunboat', count: 3, spacingTicks: 34,
          xFracBps: 3_600, xStepBps: 1_400, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'sea_drift' },
        // Squadron 2: mirror dive-hooks (Squadron-Wipe -> medal cache).
        { atTick: 810, enemyId: 'enemy_carrier_ace', count: 3, spacingTicks: 18,
          xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 'dive_hook_left',
          formationId: 2, formationBonusDrop: 'medal_cache' },
        { atTick: 810, enemyId: 'enemy_carrier_ace', count: 3, spacingTicks: 18,
          xFracBps: -1, xStepBps: -2_560, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 'dive_hook_right',
          formationId: 2, formationBonusDrop: 'medal_cache' },
        { atTick: 915, enemyId: 'enemy_destroyer', count: 2, spacingTicks: 55,
          xFracBps: 3_800, xStepBps: 2_400, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'sea_drift' },
        // Squadron 3: sweep wave (Squadron-Wipe -> medal cache).
        { atTick: 1_015, enemyId: 'enemy_carrier_ace', count: 5, spacingTicks: 16,
          xFracBps: -1, xStepBps: -2_048, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 'sweep_left_wave',
          formationId: 3, formationBonusDrop: 'medal_cache' },
        { atTick: 1_120, enemyId: 'enemy_torpedo_bomber', count: 3, spacingTicks: 24,
          xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 'rear_climb_left' },
        { atTick: 1_215, enemyId: 'enemy_heavy_gunship', count: 1, spacingTicks: 0,
          xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 6_144, hpScaleBps: S8_HP, path: 'hover_then_leave' },
        { atTick: 1_275, enemyId: 'enemy_gunboat', count: 2, spacingTicks: 34,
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
                { atTick: 14, enemyId: 'enemy_carrier_ace', count: 4, spacingTicks: 16,
                  xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 's_curve_left' },
                { atTick: 34, enemyId: 'enemy_torpedo_bomber', count: 3, spacingTicks: 20,
                  xFracBps: -1, xStepBps: -2_048, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 'flank_entry_right' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 34, enemyId: 'enemy_torpedo_bomber', count: 3, spacingTicks: 20,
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
                { atTick: 14, enemyId: 'enemy_carrier_ace', count: 4, spacingTicks: 16,
                  xFracBps: -1, xStepBps: -2_048, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 'sweep_right_wave' },
                { atTick: 36, enemyId: 'enemy_missile_corvette', count: 2, spacingTicks: 34,
                  xFracBps: 3_000, xStepBps: 4_000, entryOffsetFx: 4_096, hpScaleBps: S8_HP, path: 'hover_then_leave' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 48, enemyId: 'enemy_heavy_gunship', count: 1, spacingTicks: 0,
                  xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 6_144, hpScaleBps: S8_HP, path: 'hover_then_leave' },
                { atTick: 14, enemyId: 'enemy_carrier_ace', count: 4, spacingTicks: 16,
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
                { atTick: 48, enemyId: 'enemy_heavy_gunship', count: 1, spacingTicks: 0,
                  xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 6_144, hpScaleBps: S8_HP, path: 'hover_then_leave' },
                { atTick: 24, enemyId: 'enemy_torpedo_bomber', count: 3, spacingTicks: 20,
                  xFracBps: -1, xStepBps: -2_048, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 'flank_entry_left' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 14, enemyId: 'enemy_carrier_ace', count: 4, spacingTicks: 16,
                  xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 's_curve_right' },
                { atTick: 34, enemyId: 'enemy_torpedo_bomber', count: 3, spacingTicks: 20,
                  xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 'carrier_launch_left' },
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
              { atTick: 14, enemyId: 'enemy_carrier_ace', count: 4, spacingTicks: 24,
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
              { atTick: 58, enemyId: 'enemy_torpedo_bomber', count: 2, spacingTicks: 28,
                xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 'carrier_launch_left' },
              { atTick: 14, enemyId: 'enemy_carrier_ace', count: 4, spacingTicks: 22,
                xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 's_curve_left' },
              { atTick: 70, enemyId: 'enemy_carrier_ace', count: 2, spacingTicks: 35,
                xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S8_HP,
                path: 'spline', splineId: 'rear_climb_right', coopOnly: true },
            ],
          },
        ],
      },
    },

    /* ---- seg6: Tempest Fleet Approach (1_320t, breather tail) ---- */
    {
      kind: 'fixed_set_piece',
      index: 6,
      durationTicks: 1_320,
      scrollSpeedFx: SCROLL_BASE_FX,
      isBreatherTail: true,
      events: [
        { atTick: 38, enemyId: 'enemy_torpedo_bomber', count: 3, spacingTicks: 24,
          xFracBps: -1, xStepBps: -2_048, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 'flank_entry_left' },
        { atTick: 95, enemyId: 'enemy_coastal_battery', count: 2, spacingTicks: 32,
          xFracBps: 1_600, xStepBps: 6_800, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'scroll_ground' },
        { atTick: 145, enemyId: 'enemy_destroyer', count: 2, spacingTicks: 50,
          xFracBps: 3_800, xStepBps: 2_400, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'sea_drift' },
        // Squadron 1: sweep wave (Squadron-Wipe -> medal cache).
        { atTick: 225, enemyId: 'enemy_carrier_ace', count: 5, spacingTicks: 16,
          xFracBps: -1, xStepBps: -2_048, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 'sweep_right_wave',
          formationId: 1, formationBonusDrop: 'medal_cache' },
        { atTick: 290, enemyId: 'enemy_super_bomber', count: 1, spacingTicks: 0,
          xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 'bomber_pause_broadside' },
        { atTick: 355, enemyId: 'enemy_coastal_battery', count: 1, spacingTicks: 0,
          xFracBps: 8_400, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'scroll_ground' },
        { atTick: 425, enemyId: 'enemy_radar_spire', count: 1, spacingTicks: 0,
          xFracBps: 1_600, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'scroll_ground' },
        // Squadron 2: dual mirror pincers (Squadron-Wipe -> medal cache).
        { atTick: 485, enemyId: 'enemy_carrier_ace', count: 3, spacingTicks: 18,
          xFracBps: -1, xStepBps: -2_560, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 'pincer_left_to_right',
          formationId: 2, formationBonusDrop: 'medal_cache' },
        { atTick: 485, enemyId: 'enemy_carrier_ace', count: 3, spacingTicks: 18,
          xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 'pincer_right_to_left',
          formationId: 2, formationBonusDrop: 'medal_cache' },
        { atTick: 590, enemyId: 'enemy_gunboat', count: 3, spacingTicks: 34,
          xFracBps: 3_600, xStepBps: 1_400, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'sea_drift' },
        { atTick: 690, enemyId: 'enemy_heavy_gunship', count: 2, spacingTicks: 46,
          xFracBps: 3_200, xStepBps: 3_600, entryOffsetFx: 6_144, hpScaleBps: S8_HP, path: 'hover_then_leave' },
        // Squadron 3: mirror barrel loops (Squadron-Wipe -> medal cache).
        { atTick: 765, enemyId: 'enemy_torpedo_bomber', count: 3, spacingTicks: 22,
          xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 'ace_loop_cw',
          formationId: 3, formationBonusDrop: 'medal_cache' },
        { atTick: 765, enemyId: 'enemy_torpedo_bomber', count: 3, spacingTicks: 22,
          xFracBps: -1, xStepBps: -2_560, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 'ace_loop_ccw',
          formationId: 3, formationBonusDrop: 'medal_cache' },
        { atTick: 880, enemyId: 'enemy_heavy_cruiser', count: 1, spacingTicks: 0,
          xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'sea_drift',
          linkedTurrets: CRUISER_TURRETS },
        { atTick: 965, enemyId: 'enemy_carrier_ace', count: 5, spacingTicks: 22,
          xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 'sweep_left_wave' },
        { atTick: 1_065, enemyId: 'enemy_destroyer', count: 2, spacingTicks: 54,
          xFracBps: 3_800, xStepBps: 2_400, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'sea_drift' },
        { atTick: 1_165, enemyId: 'enemy_torpedo_bomber', count: 3, spacingTicks: 28,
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
