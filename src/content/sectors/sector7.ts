// Fire Sharker — Sector 7 "Volcanic Caldera" stage script (Act IV, 1.28x HP).
//
// Elastic-Invariant Surface-Safe X-Corridors (LOCKED CONTRACT):
//   - Dual side 'slag' magma channels strictly at x in [0, 38] and [232, 270] px across all segments.
//   - Central basalt/geothermal plateau strictly solid across x in [44, 226] px (xFracBps 1_700..8_300).
//   - ALL ground enemies (incl. heavy landships & destructible hangars) spawn strictly inside
//     xFracBps 2_200..7_800 with moveSpeedFx: 0.
//   - Elastic transit segments (1, 3, 5) are strictly air-only (3 filler + 1 final each).
//   - Distinct rhythmic arc: 1_260 + 1_440 + 1_500 + 1_200 = 5_400t (90.0s).
//   - 1 Elite Mini-Boss on seg 4 (Caldera Siege Gunship @ t=540 crossing twin heavy landships, <= 12s par TTK).
//   - 4 stage P drops (+ 1 Boss Ph2 Recovery Blimp = 5 P total).
import { SCROLL_BASE_FX, SCROLL_ELASTIC_MAX_FX, TERRAIN_TILE_FX } from '../../sim/constants';
import { BGM_BOSS_SECTOR, type SectorDef } from '../types';

const S7_HP = 12_800; // 1.28x combat HP (exempt: supply caches, P-carriers, Armored Zeppelin)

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
    /* ---- seg0: Basalt Ridge Breach (1_260t) ---- */
    {
      kind: 'fixed_set_piece',
      index: 0,
      durationTicks: 1_260,
      scrollSpeedFx: SCROLL_BASE_FX,
      events: [
        { atTick: 36, enemyId: 'enemy_rocket_battery', count: 2, spacingTicks: 38,
          xFracBps: 2_600, xStepBps: 4_800, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'scroll_ground' },
        { atTick: 52, enemyId: 'enemy_foundry_interceptor', count: 2, spacingTicks: 18,
          xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'flank_entry_right' },
        { atTick: 105, enemyId: 'enemy_destructible_hangar', count: 1, spacingTicks: 0,
          xFracBps: 7_400, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'scroll_ground' },
        // Squadron 1: basalt canyon sweep (Squadron-Wipe -> medal cache).
        { atTick: 155, enemyId: 'enemy_foundry_interceptor', count: 5, spacingTicks: 16,
          xFracBps: -1, xStepBps: -2_048, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'sweep_right_wave',
          formationId: 1, formationBonusDrop: 'medal_cache' },
        { atTick: 190, enemyId: 'enemy_foundry_interceptor', count: 2, spacingTicks: 30,
          xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'sweep_left_wave',
          coopOnly: true },
        { atTick: 230, enemyId: 'enemy_heavy_turret', count: 3, spacingTicks: 34,
          xFracBps: 2_600, xStepBps: 2_400, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'scroll_ground' },
        { atTick: 280, enemyId: 'enemy_fuel_depot', count: 1, spacingTicks: 0,
          xFracBps: 2_400, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 310, enemyId: 'enemy_slag_minelayer', count: 3, spacingTicks: 36,
          xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'sweep_right_low' },
        // Red Blimp #1 -> guaranteed Power pickup.
        { atTick: 365, enemyId: 'enemy_red_blimp', count: 1, spacingTicks: 0,
          xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
        { atTick: 410, enemyId: 'enemy_heavy_crawler', count: 2, spacingTicks: 50,
          xFracBps: 3_000, xStepBps: 4_000, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'scroll_ground' },
        { atTick: 485, enemyId: 'enemy_foundry_interceptor', count: 5, spacingTicks: 16,
          xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'pincer_dive_right' },
        { atTick: 565, enemyId: 'enemy_missile_corvette', count: 2, spacingTicks: 46,
          xFracBps: 2_600, xStepBps: 4_800, entryOffsetFx: 4_096, hpScaleBps: S7_HP, path: 'hover_then_leave' },
        { atTick: 635, enemyId: 'enemy_shutter_bunker', count: 2, spacingTicks: 38,
          xFracBps: 2_800, xStepBps: 4_400, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'scroll_ground' },
        // Squadron 2: caldera twin loops (Squadron-Wipe -> medal cache).
        { atTick: 695, enemyId: 'enemy_foundry_interceptor', count: 3, spacingTicks: 18,
          xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'ace_loop_cw',
          formationId: 2, formationBonusDrop: 'medal_cache' },
        { atTick: 695, enemyId: 'enemy_foundry_interceptor', count: 3, spacingTicks: 18,
          xFracBps: -1, xStepBps: -2_560, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'ace_loop_ccw',
          formationId: 2, formationBonusDrop: 'medal_cache' },
        { atTick: 775, enemyId: 'enemy_rocket_battery', count: 2, spacingTicks: 42,
          xFracBps: 2_600, xStepBps: 4_800, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'scroll_ground' },
        { atTick: 835, enemyId: 'enemy_super_bomber', count: 1, spacingTicks: 0,
          xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'bomber_cruise_sweep' },
        { atTick: 910, enemyId: 'enemy_heavy_crawler', count: 2, spacingTicks: 42,
          xFracBps: 3_400, xStepBps: 3_200, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'scroll_ground' },
        { atTick: 965, enemyId: 'enemy_slag_minelayer', count: 3, spacingTicks: 36,
          xFracBps: -1, xStepBps: -2_560, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'carrier_launch_left' },
        // Squadron 3: deep hairpin U-turn (Squadron-Wipe -> medal cache).
        { atTick: 1_045, enemyId: 'enemy_foundry_interceptor', count: 5, spacingTicks: 16,
          xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'uturn_center_right',
          formationId: 3, formationBonusDrop: 'medal_cache' },
        { atTick: 1_130, enemyId: 'enemy_rocket_battery', count: 3, spacingTicks: 32,
          xFracBps: 2_600, xStepBps: 2_400, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'scroll_ground' },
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
                { atTick: 14, enemyId: 'enemy_foundry_interceptor', count: 4, spacingTicks: 16,
                  xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 's_curve_right' },
                { atTick: 44, enemyId: 'enemy_missile_corvette', count: 2, spacingTicks: 36,
                  xFracBps: 3_000, xStepBps: 4_000, entryOffsetFx: 4_096, hpScaleBps: S7_HP, path: 'hover_then_leave' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 24, enemyId: 'enemy_slag_minelayer', count: 2, spacingTicks: 40,
                  xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'sweep_right_low' },
                { atTick: 14, enemyId: 'enemy_foundry_interceptor', count: 4, spacingTicks: 16,
                  xFracBps: -1, xStepBps: -2_048, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'dive_hook_left' },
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
                { atTick: 14, enemyId: 'enemy_foundry_interceptor', count: 4, spacingTicks: 16,
                  xFracBps: -1, xStepBps: -2_048, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'pincer_left_to_right' },
                { atTick: 50, enemyId: 'enemy_heavy_gunship', count: 1, spacingTicks: 0,
                  xFracBps: 6_500, xStepBps: 0, entryOffsetFx: 6_144, hpScaleBps: S7_HP, path: 'hover_then_leave' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 26, enemyId: 'enemy_slag_minelayer', count: 2, spacingTicks: 40,
                  xFracBps: -1, xStepBps: -2_560, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'flank_entry_left' },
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
                { atTick: 48, enemyId: 'enemy_heavy_gunship', count: 1, spacingTicks: 0,
                  xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 6_144, hpScaleBps: S7_HP, path: 'hover_then_leave' },
                { atTick: 14, enemyId: 'enemy_foundry_interceptor', count: 4, spacingTicks: 16,
                  xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'uturn_left_high' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 28, enemyId: 'enemy_slag_minelayer', count: 2, spacingTicks: 40,
                  xFracBps: -1, xStepBps: -2_560, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'sweep_left_low' },
                { atTick: 50, enemyId: 'enemy_missile_corvette', count: 2, spacingTicks: 34,
                  xFracBps: 2_800, xStepBps: 4_400, entryOffsetFx: 4_096, hpScaleBps: S7_HP, path: 'hover_then_leave' },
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
              { atTick: 44, enemyId: 'enemy_missile_corvette', count: 1, spacingTicks: 0,
                xFracBps: 6_800, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: S7_HP, path: 'hover_then_leave' },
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

    /* ---- seg2: Geothermal Kiln Bastion (1_440t) ---- */
    {
      kind: 'fixed_set_piece',
      index: 2,
      durationTicks: 1_440,
      scrollSpeedFx: SCROLL_BASE_FX,
      events: [
        { atTick: 35, enemyId: 'enemy_foundry_interceptor', count: 4, spacingTicks: 16,
          xFracBps: -1, xStepBps: -2_048, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'sweep_right_wave' },
        { atTick: 85, enemyId: 'enemy_heavy_crawler', count: 2, spacingTicks: 46,
          xFracBps: 2_600, xStepBps: 4_800, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'scroll_ground' },
        { atTick: 150, enemyId: 'enemy_shutter_bunker', count: 1, spacingTicks: 0,
          xFracBps: 7_400, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'scroll_ground' },
        { atTick: 205, enemyId: 'enemy_heavy_gunship', count: 1, spacingTicks: 0,
          xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 6_144, hpScaleBps: 10_000,
          path: 'hover_then_leave', guaranteedDrop: 'medal_cache' },
        { atTick: 265, enemyId: 'enemy_fuel_depot', count: 1, spacingTicks: 0,
          xFracBps: 3_000, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 315, enemyId: 'enemy_slag_minelayer', count: 2, spacingTicks: 42,
          xFracBps: -1, xStepBps: -2_560, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'flank_entry_left' },
        // Squadron 1: S-curve foundry sweep (Squadron-Wipe -> medal cache).
        { atTick: 375, enemyId: 'enemy_foundry_interceptor', count: 5, spacingTicks: 16,
          xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 's_curve_right',
          formationId: 1, formationBonusDrop: 'medal_cache' },
        { atTick: 455, enemyId: 'enemy_rocket_battery', count: 2, spacingTicks: 44,
          xFracBps: 3_000, xStepBps: 4_000, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'scroll_ground' },
        { atTick: 525, enemyId: 'enemy_fuel_depot', count: 1, spacingTicks: 0,
          xFracBps: 7_200, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        // Caldera heavy landship (twin welded turrets on dry basalt band).
        { atTick: 575, enemyId: 'enemy_heavy_landship', count: 1, spacingTicks: 0,
          xFracBps: 3_000, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'scroll_ground',
          linkedTurrets: LANDSHIP_TURRETS },
        { atTick: 615, enemyId: 'enemy_foundry_interceptor', count: 2, spacingTicks: 25,
          xFracBps: -1, xStepBps: 3_072, entryOffsetFx: 0, hpScaleBps: S7_HP,
          path: 'spline', splineId: 'rear_climb_right', minThreatRank: 1 },
        { atTick: 645, enemyId: 'enemy_foundry_interceptor', count: 5, spacingTicks: 16,
          xFracBps: -1, xStepBps: -2_048, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'pincer_dive_left' },
        { atTick: 735, enemyId: 'enemy_heavy_turret', count: 3, spacingTicks: 36,
          xFracBps: 2_400, xStepBps: 2_600, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'scroll_ground' },
        { atTick: 825, enemyId: 'enemy_super_bomber', count: 1, spacingTicks: 0,
          xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'bomber_pause_broadside' },
        { atTick: 910, enemyId: 'enemy_slag_minelayer', count: 3, spacingTicks: 36,
          xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'rear_climb_right' },
        { atTick: 990, enemyId: 'enemy_heavy_landship', count: 1, spacingTicks: 0,
          xFracBps: 7_000, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'scroll_ground',
          linkedTurrets: LANDSHIP_TURRETS },
        { atTick: 1_055, enemyId: 'enemy_heavy_crawler', count: 2, spacingTicks: 48,
          xFracBps: 2_800, xStepBps: 4_400, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'scroll_ground' },
        // Squadron 2: high U-turn interceptors (Squadron-Wipe -> medal cache).
        { atTick: 1_145, enemyId: 'enemy_foundry_interceptor', count: 5, spacingTicks: 16,
          xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'uturn_left_high',
          formationId: 2, formationBonusDrop: 'medal_cache' },
        { atTick: 1_240, enemyId: 'enemy_destructible_hangar', count: 1, spacingTicks: 0,
          xFracBps: 2_800, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'scroll_ground' },
        { atTick: 1_305, enemyId: 'enemy_missile_corvette', count: 3, spacingTicks: 34,
          xFracBps: 2_600, xStepBps: 2_400, entryOffsetFx: 4_096, hpScaleBps: S7_HP, path: 'hover_then_leave' },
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
                { atTick: 14, enemyId: 'enemy_foundry_interceptor', count: 4, spacingTicks: 16,
                  xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 's_curve_left' },
                { atTick: 50, enemyId: 'enemy_missile_corvette', count: 2, spacingTicks: 34,
                  xFracBps: 2_800, xStepBps: 4_400, entryOffsetFx: 4_096, hpScaleBps: S7_HP, path: 'hover_then_leave' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 28, enemyId: 'enemy_slag_minelayer', count: 2, spacingTicks: 40,
                  xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'rear_climb_right' },
                { atTick: 14, enemyId: 'enemy_foundry_interceptor', count: 4, spacingTicks: 16,
                  xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'uturn_right_high' },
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
                { atTick: 114, enemyId: 'enemy_super_bomber', count: 1, spacingTicks: 0,
                  xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'bomber_cruise_sweep' },
                { atTick: 14, enemyId: 'enemy_foundry_interceptor', count: 4, spacingTicks: 16,
                  xFracBps: -1, xStepBps: -2_048, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'sweep_right_wave' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 14, enemyId: 'enemy_foundry_interceptor', count: 4, spacingTicks: 16,
                  xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'sweep_left_wave' },
                { atTick: 48, enemyId: 'enemy_heavy_gunship', count: 1, spacingTicks: 0,
                  xFracBps: 3_500, xStepBps: 0, entryOffsetFx: 6_144, hpScaleBps: S7_HP, path: 'hover_then_leave' },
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
                { atTick: 24, enemyId: 'enemy_slag_minelayer', count: 2, spacingTicks: 38,
                  xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'flank_entry_right' },
                { atTick: 14, enemyId: 'enemy_foundry_interceptor', count: 4, spacingTicks: 16,
                  xFracBps: -1, xStepBps: -2_048, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'pincer_dive_left' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 48, enemyId: 'enemy_heavy_gunship', count: 1, spacingTicks: 0,
                  xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 6_144, hpScaleBps: S7_HP, path: 'hover_then_leave' },
                { atTick: 14, enemyId: 'enemy_foundry_interceptor', count: 4, spacingTicks: 16,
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
              { atTick: 28, enemyId: 'enemy_slag_minelayer', count: 1, spacingTicks: 0,
                xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'flank_entry_right' },
              { atTick: 14, enemyId: 'enemy_foundry_interceptor', count: 4, spacingTicks: 16,
                xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'sweep_right_low' },
              { atTick: 50, enemyId: 'enemy_foundry_interceptor', count: 1, spacingTicks: 0,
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

    /* ---- seg4: Magma Foundry Core & Twin-Landship / Siege Gunship Crossing (1_500t) ---- */
    {
      kind: 'fixed_set_piece',
      index: 4,
      durationTicks: 1_500,
      scrollSpeedFx: SCROLL_BASE_FX,
      events: [
        { atTick: 35, enemyId: 'enemy_shutter_bunker', count: 1, spacingTicks: 0,
          xFracBps: 2_600, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'scroll_ground' },
        { atTick: 85, enemyId: 'enemy_destructible_hangar', count: 1, spacingTicks: 0,
          xFracBps: 7_400, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'scroll_ground' },
        { atTick: 155, enemyId: 'enemy_fuel_depot', count: 1, spacingTicks: 0,
          xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000,
          path: 'scroll_ground', guaranteedDrop: 'medal_cache' },
        // Armored Zeppelin -> medal cache (10-sector Core cadence: crates fly in S1 / S4 / S6 / S8; exempt).
        { atTick: 235, enemyId: 'enemy_retrofit_zeppelin', count: 1, spacingTicks: 0,
          xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 6_144, hpScaleBps: 10_000, path: 'hover_then_leave',
          guaranteedDrop: 'medal_cache' },
        { atTick: 290, enemyId: 'enemy_foundry_interceptor', count: 4, spacingTicks: 16,
          xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'sweep_left_wave' },
        { atTick: 355, enemyId: 'enemy_fuel_depot', count: 1, spacingTicks: 0,
          xFracBps: 2_800, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 410, enemyId: 'enemy_rocket_battery', count: 3, spacingTicks: 34,
          xFracBps: 2_600, xStepBps: 2_400, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'scroll_ground' },
        // Signature S7 seg4 set piece: twin-landship crossing under the Caldera Siege Gunship elite (@ t=540)!
        { atTick: 505, enemyId: 'enemy_heavy_landship', count: 1, spacingTicks: 0,
          xFracBps: 2_600, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'scroll_ground',
          linkedTurrets: LANDSHIP_TURRETS },
        // S7 Elite Mini-Boss: Caldera Siege Gunship (3,040 HP, <= 12s par TTK).
        { atTick: 540, enemyId: 'enemy_heavy_gunship', count: 1, spacingTicks: 0,
          xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 6_144, hpScaleBps: 95_000,
          path: 'hover_then_leave', isMiniBoss: true, guaranteedDrop: 'medal_cache' },
        { atTick: 615, enemyId: 'enemy_heavy_landship', count: 1, spacingTicks: 0,
          xFracBps: 7_400, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'scroll_ground',
          linkedTurrets: LANDSHIP_TURRETS },
        { atTick: 700, enemyId: 'enemy_slag_minelayer', count: 2, spacingTicks: 42,
          xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'flank_entry_right' },
        // Squadron 1: S-curve sweep (Squadron-Wipe -> medal cache).
        { atTick: 790, enemyId: 'enemy_foundry_interceptor', count: 5, spacingTicks: 16,
          xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 's_curve_right',
          formationId: 1, formationBonusDrop: 'medal_cache' },
        { atTick: 880, enemyId: 'enemy_heavy_turret', count: 3, spacingTicks: 36,
          xFracBps: 2_600, xStepBps: 2_400, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'scroll_ground' },
        // Squadron 2: mirror dive-hooks (Squadron-Wipe -> medal cache).
        { atTick: 960, enemyId: 'enemy_foundry_interceptor', count: 3, spacingTicks: 18,
          xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'dive_hook_left',
          formationId: 2, formationBonusDrop: 'medal_cache' },
        { atTick: 960, enemyId: 'enemy_foundry_interceptor', count: 3, spacingTicks: 18,
          xFracBps: -1, xStepBps: -2_560, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'dive_hook_right',
          formationId: 2, formationBonusDrop: 'medal_cache' },
        { atTick: 1_055, enemyId: 'enemy_shutter_bunker', count: 2, spacingTicks: 48,
          xFracBps: 2_800, xStepBps: 4_400, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'scroll_ground' },
        { atTick: 1_155, enemyId: 'enemy_slag_minelayer', count: 3, spacingTicks: 36,
          xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'rear_climb_left' },
        { atTick: 1_240, enemyId: 'enemy_super_bomber', count: 1, spacingTicks: 0,
          xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'bomber_cruise_sweep' },
        // Squadron 3: sweep wave (Squadron-Wipe -> medal cache).
        { atTick: 1_315, enemyId: 'enemy_foundry_interceptor', count: 5, spacingTicks: 16,
          xFracBps: -1, xStepBps: -2_048, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'sweep_right_wave',
          formationId: 3, formationBonusDrop: 'medal_cache' },
        { atTick: 1_405, enemyId: 'enemy_heavy_crawler', count: 2, spacingTicks: 38,
          xFracBps: 3_600, xStepBps: 2_800, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'scroll_ground' },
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
                { atTick: 14, enemyId: 'enemy_foundry_interceptor', count: 4, spacingTicks: 16,
                  xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 's_curve_left' },
                { atTick: 48, enemyId: 'enemy_missile_corvette', count: 2, spacingTicks: 34,
                  xFracBps: 3_000, xStepBps: 4_000, entryOffsetFx: 4_096, hpScaleBps: S7_HP, path: 'hover_then_leave' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 26, enemyId: 'enemy_slag_minelayer', count: 2, spacingTicks: 40,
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
                { atTick: 14, enemyId: 'enemy_foundry_interceptor', count: 4, spacingTicks: 16,
                  xFracBps: -1, xStepBps: -2_048, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'sweep_right_wave' },
                { atTick: 48, enemyId: 'enemy_heavy_gunship', count: 1, spacingTicks: 0,
                  xFracBps: 6_500, xStepBps: 0, entryOffsetFx: 6_144, hpScaleBps: S7_HP, path: 'hover_then_leave' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 114, enemyId: 'enemy_super_bomber', count: 1, spacingTicks: 0,
                  xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'bomber_cruise_sweep' },
                { atTick: 14, enemyId: 'enemy_foundry_interceptor', count: 4, spacingTicks: 16,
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
                { atTick: 48, enemyId: 'enemy_heavy_gunship', count: 1, spacingTicks: 0,
                  xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 6_144, hpScaleBps: S7_HP, path: 'hover_then_leave' },
                { atTick: 26, enemyId: 'enemy_slag_minelayer', count: 2, spacingTicks: 40,
                  xFracBps: -1, xStepBps: -2_560, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'flank_entry_left' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 14, enemyId: 'enemy_foundry_interceptor', count: 4, spacingTicks: 16,
                  xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 's_curve_right' },
                { atTick: 50, enemyId: 'enemy_missile_corvette', count: 2, spacingTicks: 34,
                  xFracBps: 2_800, xStepBps: 4_400, entryOffsetFx: 4_096, hpScaleBps: S7_HP, path: 'hover_then_leave' },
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
              { atTick: 45, enemyId: 'enemy_slag_minelayer', count: 1, spacingTicks: 0,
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

    /* ---- seg6: Caldera Kiln Approach (1_200t, breather tail) ---- */
    {
      kind: 'fixed_set_piece',
      index: 6,
      durationTicks: 1_200,
      scrollSpeedFx: SCROLL_BASE_FX,
      isBreatherTail: true,
      events: [
        { atTick: 38, enemyId: 'enemy_slag_minelayer', count: 2, spacingTicks: 38,
          xFracBps: -1, xStepBps: -2_560, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'flank_entry_left' },
        { atTick: 95, enemyId: 'enemy_heavy_crawler', count: 2, spacingTicks: 44,
          xFracBps: 2_800, xStepBps: 4_400, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'scroll_ground' },
        // Squadron 1: sweep wave (Squadron-Wipe -> medal cache).
        { atTick: 175, enemyId: 'enemy_foundry_interceptor', count: 5, spacingTicks: 16,
          xFracBps: -1, xStepBps: -2_048, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'sweep_right_wave',
          formationId: 1, formationBonusDrop: 'medal_cache' },
        { atTick: 265, enemyId: 'enemy_super_bomber', count: 1, spacingTicks: 0,
          xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'bomber_pause_broadside' },
        { atTick: 345, enemyId: 'enemy_rocket_battery', count: 2, spacingTicks: 44,
          xFracBps: 2_600, xStepBps: 4_800, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'scroll_ground' },
        // Squadron 2: dual mirror pincers (Squadron-Wipe -> medal cache).
        { atTick: 430, enemyId: 'enemy_foundry_interceptor', count: 3, spacingTicks: 18,
          xFracBps: -1, xStepBps: -2_560, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'pincer_left_to_right',
          formationId: 2, formationBonusDrop: 'medal_cache' },
        { atTick: 430, enemyId: 'enemy_foundry_interceptor', count: 3, spacingTicks: 18,
          xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'pincer_right_to_left',
          formationId: 2, formationBonusDrop: 'medal_cache' },
        { atTick: 530, enemyId: 'enemy_shutter_bunker', count: 1, spacingTicks: 0,
          xFracBps: 7_200, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'scroll_ground' },
        { atTick: 610, enemyId: 'enemy_heavy_gunship', count: 1, spacingTicks: 0,
          xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 6_144, hpScaleBps: S7_HP, path: 'hover_then_leave' },
        { atTick: 690, enemyId: 'enemy_heavy_turret', count: 3, spacingTicks: 34,
          xFracBps: 2_600, xStepBps: 2_400, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'scroll_ground' },
        { atTick: 785, enemyId: 'enemy_heavy_landship', count: 1, spacingTicks: 0,
          xFracBps: 7_000, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'scroll_ground',
          linkedTurrets: LANDSHIP_TURRETS },
        // Squadron 3: high U-turn sweep (Squadron-Wipe -> medal cache).
        { atTick: 870, enemyId: 'enemy_foundry_interceptor', count: 5, spacingTicks: 16,
          xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'uturn_center_right',
          formationId: 3, formationBonusDrop: 'medal_cache' },
        { atTick: 980, enemyId: 'enemy_rocket_battery', count: 2, spacingTicks: 38,
          xFracBps: 2_600, xStepBps: 4_800, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'scroll_ground' },
        { atTick: 1_065, enemyId: 'enemy_slag_minelayer', count: 3, spacingTicks: 34,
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
