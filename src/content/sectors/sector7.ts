// Fire Sharker — Sector 7 "Volcanic Caldera" stage script (Act IV, 1.32x HP).
//
// Elastic-Invariant Surface-Safe X-Corridors (LOCKED CONTRACT):
//   - Dual side 'slag' magma channels strictly at x in [0, 38] and [232, 270] px across all segments.
//   - Central basalt/geothermal plateau strictly solid across x in [44, 226] px (xFracBps 1_700..8_300).
//   - ALL ground enemies (incl. heavy landships & destructible hangars) spawn strictly inside
//     xFracBps 2_200..7_800 with moveSpeedFx: 0 (or non-drifting crawler/bunker/turret units).
//   - Elastic transit segments (1, 3, 5) are strictly air-only (3 filler + 1 final each).
//   - Fixed total: 1_350 + 1_350 + 1_440 + 1_260 = 5_400t (90.0s).
//   - 1 Elite Mini-Boss on seg 4 (Caldera Siege Gunship, isMiniBoss: true, <= 12s par TTK).
//   - 4 stage P drops (+ 1 Boss Ph2 Recovery Blimp = 5 P total).
import { SCROLL_BASE_FX, SCROLL_ELASTIC_MAX_FX, TERRAIN_TILE_FX } from '../../sim/constants';
import { BGM_BOSS_SECTOR, type SectorDef } from '../types';

const S7_HP = 13_200; // 1.32x combat HP (exempt: supply caches, P-carriers, Armored Zeppelin)

const LANDSHIP_TURRETS = [
  { offsetXFx: 0, offsetYFx: -3_840 },
  { offsetXFx: 0, offsetYFx: 2_816 },
] as const;

export const SECTOR_7: SectorDef = {
  id: 'sec_7_volcanic_caldera',
  index: 6,
  actIndex: 4,
  trackId: 'bgm_sector7',
  bossTrackId: BGM_BOSS_SECTOR,
  techTier: 4,
  bossId: 'boss_s7_magma_behemoth',
  /** 10-sector locked stage boss HP multiplier -> 19,536 HP effective Refit boss HP (monotonic S1 -> S10). */
  bossHpMultBps: 7_400,
  clearNoHitBonusScore: 10,
  clearXpReward: 320,
  segments: [
    /* ---- seg0: Basalt Ridge Outpost (1_350t) ---- */
    {
      kind: 'fixed_set_piece',
      index: 0,
      durationTicks: 1_350,
      scrollSpeedFx: SCROLL_BASE_FX,
      events: [
        { atTick: 40, enemyId: 'enemy_rocket_battery', count: 1, spacingTicks: 0,
          xFracBps: 2_600, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'scroll_ground' },
        { atTick: 48, enemyId: 'enemy_foundry_interceptor', count: 3, spacingTicks: 15,
          xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'flank_entry_right' },
        { atTick: 85, enemyId: 'enemy_destructible_hangar', count: 1, spacingTicks: 0,
          xFracBps: 7_400, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'scroll_ground' },
        // Squadron 1: left-edge wave sweep (Squadron-Wipe -> medal cache).
        { atTick: 130, enemyId: 'enemy_foundry_interceptor', count: 5, spacingTicks: 14,
          xFracBps: -1, xStepBps: -2_048, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'sweep_right_wave',
          formationId: 1, formationBonusDrop: 'medal_cache' },
        { atTick: 170, enemyId: 'enemy_foundry_interceptor', count: 2, spacingTicks: 30,
          xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'sweep_left_wave',
          coopOnly: true },
        { atTick: 225, enemyId: 'enemy_fuel_depot', count: 1, spacingTicks: 0,
          xFracBps: 2_400, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 280, enemyId: 'enemy_slag_minelayer', count: 2, spacingTicks: 40,
          xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'sweep_right_low' },
        { atTick: 325, enemyId: 'enemy_foundry_interceptor', count: 7, spacingTicks: 10,
          xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 's_curve_left' },
        // Red Blimp #1 -> guaranteed Power pickup.
        { atTick: 365, enemyId: 'enemy_red_blimp', count: 1, spacingTicks: 0,
          xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
        { atTick: 430, enemyId: 'enemy_heavy_crawler', count: 1, spacingTicks: 0,
          xFracBps: 7_200, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'scroll_ground' },
        { atTick: 500, enemyId: 'enemy_foundry_interceptor', count: 5, spacingTicks: 16,
          xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'pincer_dive_right' },
        { atTick: 550, enemyId: 'enemy_mirage_ace', count: 2, spacingTicks: 20,
          xFracBps: -1, xStepBps: -2_560, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'flank_entry_left' },
        { atTick: 590, enemyId: 'enemy_desert_shutter_bunker', count: 1, spacingTicks: 0,
          xFracBps: 2_800, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'scroll_ground' },
        // Squadron 2: mirror barrel loops (Squadron-Wipe -> medal cache).
        { atTick: 670, enemyId: 'enemy_mirage_ace', count: 2, spacingTicks: 20,
          xFracBps: -1, xStepBps: 3_072, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'ace_loop_cw',
          formationId: 2, formationBonusDrop: 'medal_cache' },
        { atTick: 670, enemyId: 'enemy_mirage_ace', count: 2, spacingTicks: 20,
          xFracBps: -1, xStepBps: -3_072, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'ace_loop_ccw',
          formationId: 2, formationBonusDrop: 'medal_cache' },
        { atTick: 750, enemyId: 'enemy_rocket_battery', count: 1, spacingTicks: 0,
          xFracBps: 7_400, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'scroll_ground' },
        { atTick: 820, enemyId: 'enemy_foundry_interceptor', count: 7, spacingTicks: 10,
          xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'sweep_left_wave' },
        { atTick: 890, enemyId: 'enemy_heavy_crawler', count: 1, spacingTicks: 0,
          xFracBps: 3_200, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'scroll_ground' },
        { atTick: 960, enemyId: 'enemy_slag_minelayer', count: 2, spacingTicks: 40,
          xFracBps: -1, xStepBps: -2_560, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'carrier_launch_left' },
        // Squadron 3: deep hairpin U-turn (Squadron-Wipe -> medal cache).
        { atTick: 1_050, enemyId: 'enemy_foundry_interceptor', count: 5, spacingTicks: 14,
          xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'uturn_center_right',
          formationId: 3, formationBonusDrop: 'medal_cache' },
        { atTick: 1_150, enemyId: 'enemy_desert_shutter_bunker', count: 1, spacingTicks: 0,
          xFracBps: 7_200, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'scroll_ground' },
        { atTick: 1_195, enemyId: 'enemy_foundry_interceptor', count: 3, spacingTicks: 15,
          xFracBps: -1, xStepBps: -2_048, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'sweep_left_wave' },
        { atTick: 1_240, enemyId: 'enemy_foundry_interceptor', count: 4, spacingTicks: 16,
          xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'dive_hook_left' },
      ],
    },

    /* ---- seg1: elastic transit I — Magma Gorge Crossing (3 filler + 1 final, air only) ---- */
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
                { atTick: 14, enemyId: 'enemy_foundry_interceptor', count: 6, spacingTicks: 14,
                  xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 's_curve_right' },
                { atTick: 48, enemyId: 'enemy_mirage_ace', count: 2, spacingTicks: 22,
                  xFracBps: -1, xStepBps: -2_560, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'flank_entry_left' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 28, enemyId: 'enemy_slag_minelayer', count: 2, spacingTicks: 40,
                  xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'sweep_right_low' },
                { atTick: 14, enemyId: 'enemy_foundry_interceptor', count: 5, spacingTicks: 15,
                  xFracBps: -1, xStepBps: -2_048, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'dive_hook_left' },
                { atTick: 52, enemyId: 'enemy_foundry_interceptor', count: 3, spacingTicks: 14,
                  xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'sweep_left_wave' },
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
                { atTick: 14, enemyId: 'enemy_foundry_interceptor', count: 6, spacingTicks: 14,
                  xFracBps: -1, xStepBps: -2_048, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'pincer_left_to_right' },
                { atTick: 48, enemyId: 'enemy_mirage_ace', count: 2, spacingTicks: 24,
                  xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'ace_loop_cw' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 20, enemyId: 'enemy_mirage_ace', count: 2, spacingTicks: 35,
                  xFracBps: -1, xStepBps: 3_072, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'ace_loop_ccw' },
                { atTick: 14, enemyId: 'enemy_foundry_interceptor', count: 4, spacingTicks: 16,
                  xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'sweep_left_wave' },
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
                  xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 6_144, hpScaleBps: S7_HP, path: 'hover_then_leave' },
                { atTick: 14, enemyId: 'enemy_foundry_interceptor', count: 5, spacingTicks: 16,
                  xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'uturn_left_high' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 28, enemyId: 'enemy_slag_minelayer', count: 2, spacingTicks: 40,
                  xFracBps: -1, xStepBps: -2_560, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'sweep_left_low' },
                { atTick: 14, enemyId: 'enemy_foundry_interceptor', count: 4, spacingTicks: 16,
                  xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'rear_climb_right' },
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
                xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 's_curve_left' },
              { atTick: 40, enemyId: 'enemy_mirage_ace', count: 1, spacingTicks: 0,
                xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'flank_entry_right' },
              { atTick: 70, enemyId: 'enemy_foundry_interceptor', count: 2, spacingTicks: 35,
                xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'rear_climb_left', coopOnly: true },
            ],
          },
          {
            weight: 1,
            events: [
              { atTick: 53, enemyId: 'enemy_red_blimp', count: 1, spacingTicks: 0,
                xFracBps: 7_000, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
              { atTick: 14, enemyId: 'enemy_foundry_interceptor', count: 4, spacingTicks: 16,
                xFracBps: -1, xStepBps: -2_048, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'sweep_right_wave' },
              { atTick: 54, enemyId: 'enemy_slag_minelayer', count: 1, spacingTicks: 0,
                xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'carrier_launch_left' },
              { atTick: 70, enemyId: 'enemy_foundry_interceptor', count: 2, spacingTicks: 35,
                xFracBps: -1, xStepBps: -2_560, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'flank_entry_left', coopOnly: true },
            ],
          },
        ],
      },
    },

    /* ---- seg2: Geothermal Kiln Bastion (1_350t) ---- */
    {
      kind: 'fixed_set_piece',
      index: 2,
      durationTicks: 1_350,
      scrollSpeedFx: SCROLL_BASE_FX,
      events: [
        { atTick: 35, enemyId: 'enemy_foundry_interceptor', count: 4, spacingTicks: 16,
          xFracBps: -1, xStepBps: -2_048, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'sweep_right_wave' },
        { atTick: 75, enemyId: 'enemy_heavy_crawler', count: 1, spacingTicks: 0,
          xFracBps: 2_600, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'scroll_ground' },
        { atTick: 130, enemyId: 'enemy_desert_shutter_bunker', count: 1, spacingTicks: 0,
          xFracBps: 7_400, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'scroll_ground' },
        { atTick: 190, enemyId: 'enemy_heavy_gunship', count: 1, spacingTicks: 0,
          xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 6_144, hpScaleBps: 10_000,
          path: 'hover_then_leave', guaranteedDrop: 'medal_cache' },
        { atTick: 245, enemyId: 'enemy_fuel_depot', count: 1, spacingTicks: 0,
          xFracBps: 3_000, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 310, enemyId: 'enemy_slag_minelayer', count: 2, spacingTicks: 40,
          xFracBps: -1, xStepBps: -2_560, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'flank_entry_left' },
        // Squadron 1: S-curve sweep (Squadron-Wipe -> medal cache).
        { atTick: 355, enemyId: 'enemy_foundry_interceptor', count: 7, spacingTicks: 10,
          xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 's_curve_right',
          formationId: 1, formationBonusDrop: 'medal_cache' },
        { atTick: 410, enemyId: 'enemy_rocket_battery', count: 1, spacingTicks: 0,
          xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'scroll_ground' },
        { atTick: 480, enemyId: 'enemy_fuel_depot', count: 1, spacingTicks: 0,
          xFracBps: 7_200, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        // Caldera heavy landship (twin welded turrets on dry basalt band).
        { atTick: 540, enemyId: 'enemy_heavy_landship', count: 1, spacingTicks: 0,
          xFracBps: 3_000, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'scroll_ground',
          linkedTurrets: LANDSHIP_TURRETS },
        { atTick: 575, enemyId: 'enemy_foundry_interceptor', count: 2, spacingTicks: 25,
          xFracBps: -1, xStepBps: 3_072, entryOffsetFx: 0, hpScaleBps: S7_HP,
          path: 'spline', splineId: 'rear_climb_right', minThreatRank: 1 },
        { atTick: 605, enemyId: 'enemy_foundry_interceptor', count: 5, spacingTicks: 15,
          xFracBps: -1, xStepBps: -2_048, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'pincer_dive_left' },
        { atTick: 655, enemyId: 'enemy_mirage_ace', count: 2, spacingTicks: 22,
          xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'flank_entry_right' },
        { atTick: 700, enemyId: 'enemy_rocket_battery', count: 2, spacingTicks: 48,
          xFracBps: 2_400, xStepBps: 5_200, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'scroll_ground' },
        { atTick: 800, enemyId: 'enemy_glacier_gunship', count: 1, spacingTicks: 0,
          xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'bomber_cruise_sweep' },
        { atTick: 880, enemyId: 'enemy_slag_minelayer', count: 2, spacingTicks: 40,
          xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'rear_climb_right' },
        { atTick: 935, enemyId: 'enemy_foundry_interceptor', count: 7, spacingTicks: 10,
          xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'sweep_right_low' },
        { atTick: 1_000, enemyId: 'enemy_heavy_crawler', count: 1, spacingTicks: 0,
          xFracBps: 7_200, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'scroll_ground' },
        // Squadron 2: high U-turn aces (Squadron-Wipe -> medal cache).
        { atTick: 1_070, enemyId: 'enemy_mirage_ace', count: 4, spacingTicks: 18,
          xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'uturn_left_high',
          formationId: 2, formationBonusDrop: 'medal_cache' },
        { atTick: 1_170, enemyId: 'enemy_destructible_hangar', count: 1, spacingTicks: 0,
          xFracBps: 2_800, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'scroll_ground' },
        { atTick: 1_205, enemyId: 'enemy_foundry_interceptor', count: 3, spacingTicks: 15,
          xFracBps: -1, xStepBps: -2_048, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'sweep_right_wave' },
        { atTick: 1_240, enemyId: 'enemy_foundry_interceptor', count: 4, spacingTicks: 16,
          xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'sweep_left_low' },
      ],
    },

    /* ---- seg3: elastic transit II — Ash Plume Corridor (3 filler + 1 final, air only) ---- */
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
                { atTick: 14, enemyId: 'enemy_foundry_interceptor', count: 6, spacingTicks: 14,
                  xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 's_curve_left' },
                { atTick: 50, enemyId: 'enemy_mirage_ace', count: 2, spacingTicks: 22,
                  xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'flank_entry_right' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 28, enemyId: 'enemy_slag_minelayer', count: 2, spacingTicks: 40,
                  xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'rear_climb_right' },
                { atTick: 14, enemyId: 'enemy_foundry_interceptor', count: 5, spacingTicks: 15,
                  xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'uturn_right_high' },
                { atTick: 52, enemyId: 'enemy_foundry_interceptor', count: 3, spacingTicks: 14,
                  xFracBps: -1, xStepBps: -2_048, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'sweep_right_wave' },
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
                { atTick: 90, enemyId: 'enemy_glacier_gunship', count: 1, spacingTicks: 0,
                  xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'bomber_cruise_sweep' },
                { atTick: 14, enemyId: 'enemy_foundry_interceptor', count: 5, spacingTicks: 16,
                  xFracBps: -1, xStepBps: -2_048, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'sweep_right_wave' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 14, enemyId: 'enemy_foundry_interceptor', count: 6, spacingTicks: 14,
                  xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'sweep_left_wave' },
                { atTick: 48, enemyId: 'enemy_mirage_ace', count: 2, spacingTicks: 24,
                  xFracBps: -1, xStepBps: -2_560, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'ace_loop_ccw' },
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
                { atTick: 20, enemyId: 'enemy_mirage_ace', count: 2, spacingTicks: 38,
                  xFracBps: -1, xStepBps: 3_072, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'flank_entry_right' },
                { atTick: 14, enemyId: 'enemy_foundry_interceptor', count: 4, spacingTicks: 16,
                  xFracBps: -1, xStepBps: -2_048, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'pincer_dive_left' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 50, enemyId: 'enemy_heavy_gunship', count: 1, spacingTicks: 0,
                  xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 6_144, hpScaleBps: S7_HP, path: 'hover_then_leave' },
                { atTick: 14, enemyId: 'enemy_foundry_interceptor', count: 5, spacingTicks: 15,
                  xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 's_curve_right' },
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
              { atTick: 20, enemyId: 'enemy_mirage_ace', count: 1, spacingTicks: 0,
                xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'flank_entry_right' },
              { atTick: 14, enemyId: 'enemy_foundry_interceptor', count: 4, spacingTicks: 16,
                xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'sweep_right_low' },
              { atTick: 50, enemyId: 'enemy_mirage_ace', count: 1, spacingTicks: 0,
                xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S7_HP,
                path: 'spline', splineId: 'uturn_center_left', minThreatRank: 2 },
              { atTick: 65, enemyId: 'enemy_foundry_interceptor', count: 2, spacingTicks: 35,
                xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S7_HP,
                path: 'spline', splineId: 'rear_climb_left', coopOnly: true },
            ],
          },
          {
            weight: 1,
            events: [
              { atTick: 53, enemyId: 'enemy_red_blimp', count: 1, spacingTicks: 0,
                xFracBps: 7_000, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
              { atTick: 14, enemyId: 'enemy_foundry_interceptor', count: 4, spacingTicks: 16,
                xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 's_curve_right' },
              { atTick: 45, enemyId: 'enemy_slag_minelayer', count: 1, spacingTicks: 0,
                xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S7_HP,
                path: 'spline', splineId: 'rear_climb_left', minThreatRank: 2 },
              { atTick: 70, enemyId: 'enemy_foundry_interceptor', count: 2, spacingTicks: 35,
                xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S7_HP,
                path: 'spline', splineId: 'flank_entry_right', coopOnly: true },
            ],
          },
        ],
      },
    },

    /* ---- seg4: Magma Foundry Core & Caldera Siege Gunship Mini-Boss (1_440t) ---- */
    {
      kind: 'fixed_set_piece',
      index: 4,
      durationTicks: 1_440,
      scrollSpeedFx: SCROLL_BASE_FX,
      events: [
        { atTick: 35, enemyId: 'enemy_desert_shutter_bunker', count: 1, spacingTicks: 0,
          xFracBps: 2_600, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'scroll_ground' },
        { atTick: 85, enemyId: 'enemy_destructible_hangar', count: 1, spacingTicks: 0,
          xFracBps: 7_400, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'scroll_ground' },
        { atTick: 155, enemyId: 'enemy_fuel_depot', count: 1, spacingTicks: 0,
          xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000,
          path: 'scroll_ground', guaranteedDrop: 'medal_cache' },
        // Armored Zeppelin -> medal cache (10-sector Core cadence: crates fly in S1 / S4 / S6 / S8; exempt).
        { atTick: 240, enemyId: 'enemy_retrofit_zeppelin', count: 1, spacingTicks: 0,
          xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 6_144, hpScaleBps: 10_000, path: 'hover_then_leave',
          guaranteedDrop: 'medal_cache' },
        { atTick: 290, enemyId: 'enemy_foundry_interceptor', count: 7, spacingTicks: 10,
          xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'sweep_left_wave' },
        { atTick: 345, enemyId: 'enemy_fuel_depot', count: 1, spacingTicks: 0,
          xFracBps: 2_800, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 405, enemyId: 'enemy_rocket_battery', count: 1, spacingTicks: 0,
          xFracBps: 7_200, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'scroll_ground' },
        // Squadron 1: S-curve sweep (Squadron-Wipe -> medal cache).
        { atTick: 480, enemyId: 'enemy_foundry_interceptor', count: 5, spacingTicks: 16,
          xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 's_curve_right',
          formationId: 1, formationBonusDrop: 'medal_cache' },
        { atTick: 590, enemyId: 'enemy_heavy_landship', count: 1, spacingTicks: 0,
          xFracBps: 2_800, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'scroll_ground',
          linkedTurrets: LANDSHIP_TURRETS },
        // S7 Elite Mini-Boss: Caldera Siege Gunship (2,400 HP, <= 12s par TTK).
        { atTick: 700, enemyId: 'enemy_heavy_gunship', count: 1, spacingTicks: 0,
          xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 6_144, hpScaleBps: 75_000,
          path: 'hover_then_leave', isMiniBoss: true, guaranteedDrop: 'medal_cache' },
        { atTick: 775, enemyId: 'enemy_slag_minelayer', count: 2, spacingTicks: 40,
          xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'flank_entry_right' },
        // Squadron 2: mirror dive-hooks (Squadron-Wipe -> medal cache).
        { atTick: 870, enemyId: 'enemy_foundry_interceptor', count: 3, spacingTicks: 16,
          xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'dive_hook_left',
          formationId: 2, formationBonusDrop: 'medal_cache' },
        { atTick: 870, enemyId: 'enemy_foundry_interceptor', count: 3, spacingTicks: 16,
          xFracBps: -1, xStepBps: -2_560, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'dive_hook_right',
          formationId: 2, formationBonusDrop: 'medal_cache' },
        // Squadron 3: sweep wave (Squadron-Wipe -> medal cache).
        { atTick: 930, enemyId: 'enemy_foundry_interceptor', count: 7, spacingTicks: 10,
          xFracBps: -1, xStepBps: -2_048, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'sweep_right_wave',
          formationId: 3, formationBonusDrop: 'medal_cache' },
        { atTick: 990, enemyId: 'enemy_desert_shutter_bunker', count: 2, spacingTicks: 48,
          xFracBps: 2_600, xStepBps: 4_800, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'scroll_ground' },
        { atTick: 1_090, enemyId: 'enemy_slag_minelayer', count: 2, spacingTicks: 40,
          xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'rear_climb_left' },
        { atTick: 1_200, enemyId: 'enemy_mirage_ace', count: 2, spacingTicks: 18,
          xFracBps: -1, xStepBps: 3_072, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'ace_loop_cw' },
        { atTick: 1_200, enemyId: 'enemy_mirage_ace', count: 2, spacingTicks: 18,
          xFracBps: -1, xStepBps: -3_072, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'ace_loop_ccw' },
        { atTick: 1_265, enemyId: 'enemy_foundry_interceptor', count: 3, spacingTicks: 15,
          xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'sweep_left_low' },
        { atTick: 1_325, enemyId: 'enemy_heavy_crawler', count: 1, spacingTicks: 0,
          xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'scroll_ground' },
      ],
    },

    /* ---- seg5: elastic transit III — Caldera Rim Ascent (3 filler + 1 final, air only) ---- */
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
                { atTick: 14, enemyId: 'enemy_foundry_interceptor', count: 6, spacingTicks: 14,
                  xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 's_curve_left' },
                { atTick: 48, enemyId: 'enemy_mirage_ace', count: 2, spacingTicks: 22,
                  xFracBps: -1, xStepBps: -2_560, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'flank_entry_left' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 28, enemyId: 'enemy_slag_minelayer', count: 2, spacingTicks: 40,
                  xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'rear_climb_right' },
                { atTick: 14, enemyId: 'enemy_foundry_interceptor', count: 4, spacingTicks: 16,
                  xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'uturn_center_left' },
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
                { atTick: 14, enemyId: 'enemy_foundry_interceptor', count: 6, spacingTicks: 14,
                  xFracBps: -1, xStepBps: -2_048, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'sweep_right_wave' },
                { atTick: 48, enemyId: 'enemy_mirage_ace', count: 2, spacingTicks: 22,
                  xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'flank_entry_right' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 90, enemyId: 'enemy_glacier_gunship', count: 1, spacingTicks: 0,
                  xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'bomber_cruise_sweep' },
                { atTick: 14, enemyId: 'enemy_foundry_interceptor', count: 5, spacingTicks: 16,
                  xFracBps: -1, xStepBps: -2_048, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'pincer_dive_left' },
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
                  xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 6_144, hpScaleBps: S7_HP, path: 'hover_then_leave' },
                { atTick: 28, enemyId: 'enemy_slag_minelayer', count: 2, spacingTicks: 40,
                  xFracBps: -1, xStepBps: -2_560, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'flank_entry_left' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 14, enemyId: 'enemy_foundry_interceptor', count: 6, spacingTicks: 14,
                  xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 's_curve_right' },
                { atTick: 48, enemyId: 'enemy_mirage_ace', count: 2, spacingTicks: 22,
                  xFracBps: -1, xStepBps: -2_560, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'ace_loop_ccw' },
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
              // Red Blimp #4 -> guaranteed Power pickup before Caldera Behemoth.
              { atTick: 53, enemyId: 'enemy_red_blimp', count: 1, spacingTicks: 0,
                xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
              { atTick: 14, enemyId: 'enemy_foundry_interceptor', count: 4, spacingTicks: 16,
                xFracBps: -1, xStepBps: -2_048, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'sweep_right_wave' },
              { atTick: 45, enemyId: 'enemy_mirage_ace', count: 1, spacingTicks: 0,
                xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S7_HP,
                path: 'spline', splineId: 'flank_entry_right', minThreatRank: 1 },
              { atTick: 65, enemyId: 'enemy_foundry_interceptor', count: 2, spacingTicks: 35,
                xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S7_HP,
                path: 'spline', splineId: 'rear_climb_left', coopOnly: true },
            ],
          },
          {
            weight: 1,
            events: [
              { atTick: 53, enemyId: 'enemy_red_blimp', count: 1, spacingTicks: 0,
                xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
              { atTick: 28, enemyId: 'enemy_slag_minelayer', count: 1, spacingTicks: 0,
                xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'figure8_patrol_left' },
              { atTick: 14, enemyId: 'enemy_foundry_interceptor', count: 4, spacingTicks: 16,
                xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 's_curve_left' },
              { atTick: 70, enemyId: 'enemy_foundry_interceptor', count: 2, spacingTicks: 35,
                xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S7_HP,
                path: 'spline', splineId: 'rear_climb_right', coopOnly: true },
            ],
          },
        ],
      },
    },

    /* ---- seg6: Caldera Kiln Approach (1_260t, breather tail) ---- */
    {
      kind: 'fixed_set_piece',
      index: 6,
      durationTicks: 1_260,
      scrollSpeedFx: SCROLL_BASE_FX,
      isBreatherTail: true,
      events: [
        { atTick: 40, enemyId: 'enemy_slag_minelayer', count: 2, spacingTicks: 35,
          xFracBps: -1, xStepBps: -2_560, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'flank_entry_left' },
        { atTick: 95, enemyId: 'enemy_heavy_crawler', count: 2, spacingTicks: 40,
          xFracBps: 2_800, xStepBps: 4_400, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'scroll_ground' },
        { atTick: 150, enemyId: 'enemy_foundry_interceptor', count: 3, spacingTicks: 14,
          xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'flank_entry_right' },
        // Squadron 1: sweep wave (Squadron-Wipe -> medal cache).
        { atTick: 205, enemyId: 'enemy_foundry_interceptor', count: 5, spacingTicks: 14,
          xFracBps: -1, xStepBps: -2_048, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'sweep_right_wave',
          formationId: 1, formationBonusDrop: 'medal_cache' },
        { atTick: 265, enemyId: 'enemy_super_bomber', count: 1, spacingTicks: 0,
          xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'bomber_pause_broadside' },
        { atTick: 340, enemyId: 'enemy_rocket_battery', count: 2, spacingTicks: 40,
          xFracBps: 2_600, xStepBps: 4_800, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'scroll_ground' },
        { atTick: 390, enemyId: 'enemy_foundry_interceptor', count: 7, spacingTicks: 10,
          xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 's_curve_left' },
        // Squadron 2: dual mirror pincers (Squadron-Wipe -> medal cache).
        { atTick: 445, enemyId: 'enemy_foundry_interceptor', count: 3, spacingTicks: 16,
          xFracBps: -1, xStepBps: -2_560, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'pincer_left_to_right',
          formationId: 2, formationBonusDrop: 'medal_cache' },
        { atTick: 445, enemyId: 'enemy_foundry_interceptor', count: 3, spacingTicks: 16,
          xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'pincer_right_to_left',
          formationId: 2, formationBonusDrop: 'medal_cache' },
        { atTick: 545, enemyId: 'enemy_desert_shutter_bunker', count: 1, spacingTicks: 0,
          xFracBps: 7_200, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'scroll_ground' },
        { atTick: 635, enemyId: 'enemy_glacier_gunship', count: 1, spacingTicks: 0,
          xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'bomber_cruise_sweep' },
        // Squadron 3: mirror barrel loops (Squadron-Wipe -> medal cache).
        { atTick: 740, enemyId: 'enemy_mirage_ace', count: 2, spacingTicks: 18,
          xFracBps: -1, xStepBps: 3_072, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'ace_loop_cw',
          formationId: 3, formationBonusDrop: 'medal_cache' },
        { atTick: 740, enemyId: 'enemy_mirage_ace', count: 2, spacingTicks: 18,
          xFracBps: -1, xStepBps: -3_072, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'ace_loop_ccw',
          formationId: 3, formationBonusDrop: 'medal_cache' },
        { atTick: 845, enemyId: 'enemy_heavy_landship', count: 1, spacingTicks: 0,
          xFracBps: 7_000, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'scroll_ground',
          linkedTurrets: LANDSHIP_TURRETS },
        { atTick: 910, enemyId: 'enemy_foundry_interceptor', count: 7, spacingTicks: 10,
          xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'sweep_left_wave' },
        { atTick: 985, enemyId: 'enemy_rocket_battery', count: 1, spacingTicks: 0,
          xFracBps: 2_600, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'scroll_ground' },
        { atTick: 1_065, enemyId: 'enemy_foundry_interceptor', count: 4, spacingTicks: 16,
          xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'uturn_center_right' },
        { atTick: 1_150, enemyId: 'enemy_slag_minelayer', count: 2, spacingTicks: 35,
          xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'rear_climb_left' },
      ],
    },

    /* ---- seg7: Boss Warning -> Caldera Behemoth ---- */
    {
      kind: 'boss',
      index: 7,
      bossId: 'boss_s7_magma_behemoth',
      entryTicks: 120,
    },
  ],
};
