// Fire Sharker — Sector 9 "Iron Bastion" stage script (Act V, 1.44x HP).
//
// Elastic-Invariant Surface-Safe X-Corridors (LOCKED CONTRACT):
//   - Dual outer 'water' abyssal chasm trenches strictly at x in [0, 34] and [236, 270] px.
//   - 3 continuous vertical steel 'rail' tracks at x = 68, 135, 202 px (xFracBps 2_519, 5_000, 7_481).
//   - Solid armored bastion 'deck' across x in [40, 230] px (xFracBps 1_700..8_300).
//   - ALL path:'rail' units spawn strictly on {RAIL_LEFT_BPS, RAIL_CENTER_BPS, RAIL_RIGHT_BPS}.
//   - ALL non-rail ground units spawn strictly inside xFracBps 2_200..7_800 with moveSpeedFx: 0.
//   - Elastic transit segments (1, 3, 5) are strictly air-only (3 filler + 1 final each).
//   - Fixed total: 1_350 + 1_350 + 1_440 + 1_260 = 5_400t (90.0s).
//   - 1 Elite Mini-Boss on seg 4 (Bastion Command Frigate, isMiniBoss: true, <= 12s par TTK).
//   - Armored Zeppelin on seg 4 drops medal_cache (10-sector Core cadence: S1/S4/S6/S8 crates).
import { SCROLL_BASE_FX, SCROLL_ELASTIC_MAX_FX, TERRAIN_TILE_FX } from '../../sim/constants';
import type { SectorDef } from '../types';

const RAIL_LEFT_BPS = 2_519;   // 68.01 px
const RAIL_CENTER_BPS = 5_000; // 135.00 px
const RAIL_RIGHT_BPS = 7_481;  // 201.98 px
const S9_HP = 14_400;          // 1.44x combat HP (exempt: supply caches, P-carriers, Armored Zeppelin)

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
    /* ---- seg0: Outer Bastion Rail Yards (1_350t) ---- */
    {
      kind: 'fixed_set_piece',
      index: 0,
      durationTicks: 1_350,
      scrollSpeedFx: SCROLL_BASE_FX,
      events: [
        { atTick: 45, enemyId: 'enemy_rail_locomotive', count: 1, spacingTicks: 0,
          xFracBps: RAIL_LEFT_BPS, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'rail' },
        { atTick: 90, enemyId: 'enemy_rail_flak_car', count: 1, spacingTicks: 0,
          xFracBps: RAIL_LEFT_BPS, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'rail' },
        { atTick: 135, enemyId: 'enemy_rail_cannon_car', count: 1, spacingTicks: 0,
          xFracBps: RAIL_LEFT_BPS, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'rail' },
        // Squadron 1: left-edge sweep (Squadron-Wipe -> medal cache).
        { atTick: 150, enemyId: 'enemy_aegis_ace', count: 5, spacingTicks: 14,
          xFracBps: -1, xStepBps: -2_048, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'spline', splineId: 'sweep_right_wave',
          formationId: 1, formationBonusDrop: 'medal_cache' },
        { atTick: 185, enemyId: 'enemy_aegis_ace', count: 2, spacingTicks: 30,
          xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'spline', splineId: 'sweep_left_wave',
          coopOnly: true },
        { atTick: 235, enemyId: 'enemy_destructible_hangar', count: 1, spacingTicks: 0,
          xFracBps: 7_400, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'scroll_ground' },
        { atTick: 285, enemyId: 'enemy_citadel_rail_drone', count: 2, spacingTicks: 40,
          xFracBps: -1, xStepBps: 3_072, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'spline', splineId: 'rear_climb_left' },
        { atTick: 330, enemyId: 'enemy_aegis_ace', count: 10, spacingTicks: 9,
          xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'spline', splineId: 's_curve_left' },
        // Red Blimp #1 -> guaranteed Power pickup.
        { atTick: 370, enemyId: 'enemy_red_blimp', count: 1, spacingTicks: 0,
          xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
        { atTick: 430, enemyId: 'enemy_rail_flak_car', count: 1, spacingTicks: 0,
          xFracBps: RAIL_RIGHT_BPS, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'rail' },
        { atTick: 475, enemyId: 'enemy_rail_cannon_car', count: 1, spacingTicks: 0,
          xFracBps: RAIL_RIGHT_BPS, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'rail' },
        { atTick: 520, enemyId: 'enemy_aegis_ace', count: 10, spacingTicks: 10,
          xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'spline', splineId: 'pincer_dive_right' },
        { atTick: 605, enemyId: 'enemy_turret_grid_node', count: 1, spacingTicks: 0,
          xFracBps: 3_600, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'scroll_ground' },
        // Squadron 2: mirror barrel loops (Squadron-Wipe -> medal cache).
        { atTick: 675, enemyId: 'enemy_aegis_ace', count: 3, spacingTicks: 16,
          xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'spline', splineId: 'ace_loop_cw',
          formationId: 2, formationBonusDrop: 'medal_cache' },
        { atTick: 675, enemyId: 'enemy_aegis_ace', count: 3, spacingTicks: 16,
          xFracBps: -1, xStepBps: -2_560, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'spline', splineId: 'ace_loop_ccw',
          formationId: 2, formationBonusDrop: 'medal_cache' },
        { atTick: 760, enemyId: 'enemy_radar_spire', count: 1, spacingTicks: 0,
          xFracBps: 6_400, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'scroll_ground' },
        { atTick: 825, enemyId: 'enemy_aegis_ace', count: 12, spacingTicks: 9,
          xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'spline', splineId: 'sweep_left_wave' },
        { atTick: 900, enemyId: 'enemy_rail_locomotive', count: 1, spacingTicks: 0,
          xFracBps: RAIL_CENTER_BPS, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000,
          path: 'rail', guaranteedDrop: 'medal_cache' },
        { atTick: 970, enemyId: 'enemy_citadel_rail_drone', count: 2, spacingTicks: 40,
          xFracBps: -1, xStepBps: -3_072, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'spline', splineId: 'flank_entry_left' },
        // Squadron 3: deep hairpin U-turn (Squadron-Wipe -> medal cache).
        { atTick: 1_055, enemyId: 'enemy_aegis_ace', count: 5, spacingTicks: 14,
          xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'spline', splineId: 'uturn_center_right',
          formationId: 3, formationBonusDrop: 'medal_cache' },
        { atTick: 1_155, enemyId: 'enemy_citadel_flak_turret', count: 1, spacingTicks: 0,
          xFracBps: 3_600, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'scroll_ground' },
        { atTick: 1_240, enemyId: 'enemy_aegis_ace', count: 11, spacingTicks: 10,
          xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'spline', splineId: 'dive_hook_left' },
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
                { atTick: 12, enemyId: 'enemy_aegis_ace', count: 8, spacingTicks: 12,
                  xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'spline', splineId: 's_curve_right' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 27, enemyId: 'enemy_citadel_rail_drone', count: 2, spacingTicks: 38,
                  xFracBps: -1, xStepBps: 3_072, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'spline', splineId: 'rear_climb_left' },
                { atTick: 12, enemyId: 'enemy_aegis_ace', count: 6, spacingTicks: 14,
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
                { atTick: 12, enemyId: 'enemy_aegis_ace', count: 8, spacingTicks: 12,
                  xFracBps: -1, xStepBps: -2_048, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'spline', splineId: 'pincer_left_to_right' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 18, enemyId: 'enemy_citadel_rail_drone', count: 2, spacingTicks: 38,
                  xFracBps: -1, xStepBps: 3_072, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'spline', splineId: 'flank_entry_right' },
                { atTick: 12, enemyId: 'enemy_aegis_ace', count: 7, spacingTicks: 13,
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
                { atTick: 12, enemyId: 'enemy_aegis_ace', count: 5, spacingTicks: 15,
                  xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'spline', splineId: 'uturn_left_high' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 27, enemyId: 'enemy_citadel_rail_drone', count: 2, spacingTicks: 38,
                  xFracBps: -1, xStepBps: -3_072, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'spline', splineId: 'flank_entry_left' },
                { atTick: 12, enemyId: 'enemy_aegis_ace', count: 4, spacingTicks: 16,
                  xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'spline', splineId: 'rear_climb_right' },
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
              { atTick: 12, enemyId: 'enemy_aegis_ace', count: 5, spacingTicks: 15,
                xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'spline', splineId: 's_curve_left' },
              { atTick: 20, enemyId: 'enemy_citadel_rail_drone', count: 1, spacingTicks: 0,
                xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'spline', splineId: 'flank_entry_right' },
              { atTick: 70, enemyId: 'enemy_aegis_ace', count: 2, spacingTicks: 35,
                xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'spline', splineId: 'rear_climb_left', coopOnly: true },
            ],
          },
          {
            weight: 1,
            events: [
              { atTick: 53, enemyId: 'enemy_red_blimp', count: 1, spacingTicks: 0,
                xFracBps: 7_000, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
              { atTick: 12, enemyId: 'enemy_aegis_ace', count: 5, spacingTicks: 15,
                xFracBps: -1, xStepBps: -2_048, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'spline', splineId: 'sweep_right_wave' },
              { atTick: 27, enemyId: 'enemy_citadel_rail_drone', count: 1, spacingTicks: 0,
                xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'spline', splineId: 'rear_climb_left' },
              { atTick: 70, enemyId: 'enemy_aegis_ace', count: 2, spacingTicks: 35,
                xFracBps: -1, xStepBps: -2_560, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'spline', splineId: 'flank_entry_left', coopOnly: true },
            ],
          },
        ],
      },
    },

    /* ---- seg2: Armored Rail Conduit Grid (1_350t) ---- */
    {
      kind: 'fixed_set_piece',
      index: 2,
      durationTicks: 1_350,
      scrollSpeedFx: SCROLL_BASE_FX,
      events: [
        { atTick: 35, enemyId: 'enemy_aegis_ace', count: 4, spacingTicks: 16,
          xFracBps: -1, xStepBps: -2_048, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'spline', splineId: 'sweep_right_wave' },
        { atTick: 75, enemyId: 'enemy_citadel_flak_turret', count: 1, spacingTicks: 0,
          xFracBps: 3_600, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'scroll_ground' },
        { atTick: 115, enemyId: 'enemy_turret_grid_node', count: 1, spacingTicks: 0,
          xFracBps: 6_400, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'scroll_ground' },
        { atTick: 175, enemyId: 'enemy_sky_frigate', count: 1, spacingTicks: 0,
          xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 6_144, hpScaleBps: 10_000,
          path: 'hover_then_leave', guaranteedDrop: 'medal_cache' },
        { atTick: 235, enemyId: 'enemy_fuel_depot', count: 1, spacingTicks: 0,
          xFracBps: 3_600, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 295, enemyId: 'enemy_citadel_rail_drone', count: 2, spacingTicks: 40,
          xFracBps: -1, xStepBps: -3_072, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'spline', splineId: 'flank_entry_left' },
        // Squadron 1: S-curve sweep (Squadron-Wipe -> medal cache).
        { atTick: 345, enemyId: 'enemy_aegis_ace', count: 7, spacingTicks: 10,
          xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'spline', splineId: 's_curve_right',
          formationId: 1, formationBonusDrop: 'medal_cache' },
        { atTick: 400, enemyId: 'enemy_rail_locomotive', count: 1, spacingTicks: 0,
          xFracBps: RAIL_LEFT_BPS, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'rail' },
        { atTick: 445, enemyId: 'enemy_rail_cannon_car', count: 1, spacingTicks: 0,
          xFracBps: RAIL_LEFT_BPS, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'rail' },
        { atTick: 495, enemyId: 'enemy_fuel_depot', count: 1, spacingTicks: 0,
          xFracBps: 6_400, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 545, enemyId: 'enemy_heavy_landship', count: 1, spacingTicks: 0,
          xFracBps: 3_600, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'scroll_ground',
          linkedTurrets: LANDSHIP_TURRETS },
        { atTick: 580, enemyId: 'enemy_aegis_ace', count: 2, spacingTicks: 25,
          xFracBps: -1, xStepBps: 3_072, entryOffsetFx: 0, hpScaleBps: S9_HP,
          path: 'spline', splineId: 'rear_climb_right', minThreatRank: 1 },
        { atTick: 610, enemyId: 'enemy_aegis_ace', count: 5, spacingTicks: 15,
          xFracBps: -1, xStepBps: -2_048, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'spline', splineId: 'pincer_dive_left' },
        { atTick: 705, enemyId: 'enemy_citadel_flak_turret', count: 2, spacingTicks: 48,
          xFracBps: 3_400, xStepBps: 3_200, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'scroll_ground' },
        { atTick: 800, enemyId: 'enemy_sky_frigate', count: 1, spacingTicks: 0,
          xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'spline', splineId: 'bomber_cruise_sweep' },
        { atTick: 880, enemyId: 'enemy_citadel_rail_drone', count: 2, spacingTicks: 40,
          xFracBps: -1, xStepBps: 3_072, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'spline', splineId: 'rear_climb_right' },
        { atTick: 935, enemyId: 'enemy_aegis_ace', count: 7, spacingTicks: 10,
          xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'spline', splineId: 'sweep_right_low' },
        { atTick: 1_000, enemyId: 'enemy_rail_flak_car', count: 1, spacingTicks: 0,
          xFracBps: RAIL_RIGHT_BPS, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'rail' },
        // Squadron 2: high U-turn aces (Squadron-Wipe -> medal cache).
        { atTick: 1_065, enemyId: 'enemy_aegis_ace', count: 5, spacingTicks: 15,
          xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'spline', splineId: 'uturn_left_high',
          formationId: 2, formationBonusDrop: 'medal_cache' },
        { atTick: 1_170, enemyId: 'enemy_destructible_hangar', count: 1, spacingTicks: 0,
          xFracBps: 3_400, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'scroll_ground' },
        { atTick: 1_240, enemyId: 'enemy_aegis_ace', count: 4, spacingTicks: 16,
          xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'spline', splineId: 'sweep_left_low' },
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
                { atTick: 12, enemyId: 'enemy_aegis_ace', count: 6, spacingTicks: 14,
                  xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'spline', splineId: 's_curve_left' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 27, enemyId: 'enemy_citadel_rail_drone', count: 2, spacingTicks: 38,
                  xFracBps: -1, xStepBps: 3_072, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'spline', splineId: 'rear_climb_right' },
                { atTick: 12, enemyId: 'enemy_aegis_ace', count: 4, spacingTicks: 16,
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
                { atTick: 12, enemyId: 'enemy_aegis_ace', count: 5, spacingTicks: 15,
                  xFracBps: -1, xStepBps: -2_048, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'spline', splineId: 'sweep_right_wave' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 12, enemyId: 'enemy_aegis_ace', count: 6, spacingTicks: 14,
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
                { atTick: 18, enemyId: 'enemy_citadel_rail_drone', count: 2, spacingTicks: 38,
                  xFracBps: -1, xStepBps: 3_072, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'spline', splineId: 'flank_entry_right' },
                { atTick: 12, enemyId: 'enemy_aegis_ace', count: 4, spacingTicks: 16,
                  xFracBps: -1, xStepBps: -2_048, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'spline', splineId: 'pincer_dive_left' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 88, enemyId: 'enemy_sky_frigate', count: 1, spacingTicks: 0,
                  xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'spline', splineId: 'bomber_cruise_sweep' },
                { atTick: 12, enemyId: 'enemy_aegis_ace', count: 5, spacingTicks: 15,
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
              { atTick: 20, enemyId: 'enemy_citadel_rail_drone', count: 1, spacingTicks: 0,
                xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'spline', splineId: 'flank_entry_right' },
              { atTick: 12, enemyId: 'enemy_aegis_ace', count: 5, spacingTicks: 15,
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
              { atTick: 12, enemyId: 'enemy_aegis_ace', count: 5, spacingTicks: 15,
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

    /* ---- seg4: Monolith Junction & Bastion Command Frigate Mini-Boss (1_440t) ---- */
    {
      kind: 'fixed_set_piece',
      index: 4,
      durationTicks: 1_440,
      scrollSpeedFx: SCROLL_BASE_FX,
      events: [
        { atTick: 35, enemyId: 'enemy_citadel_flak_turret', count: 1, spacingTicks: 0,
          xFracBps: 3_600, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'scroll_ground' },
        { atTick: 85, enemyId: 'enemy_destructible_hangar', count: 1, spacingTicks: 0,
          xFracBps: 6_600, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'scroll_ground' },
        { atTick: 155, enemyId: 'enemy_fuel_depot', count: 1, spacingTicks: 0,
          xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000,
          path: 'scroll_ground', guaranteedDrop: 'medal_cache' },
        // Armored Zeppelin -> medal cache (10-sector Core cadence: S1/S4/S6/S8 crates; exempt).
        { atTick: 240, enemyId: 'enemy_retrofit_zeppelin', count: 1, spacingTicks: 0,
          xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 6_144, hpScaleBps: 10_000, path: 'hover_then_leave',
          guaranteedDrop: 'medal_cache' },
        { atTick: 290, enemyId: 'enemy_aegis_ace', count: 7, spacingTicks: 10,
          xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'spline', splineId: 'sweep_left_wave' },
        { atTick: 345, enemyId: 'enemy_fuel_depot', count: 1, spacingTicks: 0,
          xFracBps: 3_600, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 405, enemyId: 'enemy_rail_locomotive', count: 1, spacingTicks: 0,
          xFracBps: RAIL_RIGHT_BPS, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'rail' },
        { atTick: 450, enemyId: 'enemy_rail_cannon_car', count: 1, spacingTicks: 0,
          xFracBps: RAIL_RIGHT_BPS, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'rail' },
        // Squadron 1: S-curve sweep (Squadron-Wipe -> medal cache).
        { atTick: 495, enemyId: 'enemy_aegis_ace', count: 5, spacingTicks: 15,
          xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'spline', splineId: 's_curve_right',
          formationId: 1, formationBonusDrop: 'medal_cache' },
        { atTick: 590, enemyId: 'enemy_heavy_landship', count: 1, spacingTicks: 0,
          xFracBps: 3_400, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'scroll_ground',
          linkedTurrets: LANDSHIP_TURRETS },
        // S9 Elite Mini-Boss: Bastion Command Frigate (2,380 HP, <= 12s par TTK).
        { atTick: 700, enemyId: 'enemy_sky_frigate', count: 1, spacingTicks: 0,
          xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 6_144, hpScaleBps: 85_000,
          path: 'hover_then_leave', isMiniBoss: true, guaranteedDrop: 'medal_cache' },
        { atTick: 775, enemyId: 'enemy_citadel_rail_drone', count: 2, spacingTicks: 40,
          xFracBps: -1, xStepBps: 3_072, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'spline', splineId: 'flank_entry_right' },
        // Squadron 2: mirror dive-hooks (Squadron-Wipe -> medal cache).
        { atTick: 870, enemyId: 'enemy_aegis_ace', count: 3, spacingTicks: 15,
          xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'spline', splineId: 'dive_hook_left',
          formationId: 2, formationBonusDrop: 'medal_cache' },
        { atTick: 870, enemyId: 'enemy_aegis_ace', count: 3, spacingTicks: 15,
          xFracBps: -1, xStepBps: -2_560, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'spline', splineId: 'dive_hook_right',
          formationId: 2, formationBonusDrop: 'medal_cache' },
        // Squadron 3: sweep wave (Squadron-Wipe -> medal cache).
        { atTick: 930, enemyId: 'enemy_aegis_ace', count: 7, spacingTicks: 10,
          xFracBps: -1, xStepBps: -2_048, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'spline', splineId: 'sweep_right_wave',
          formationId: 3, formationBonusDrop: 'medal_cache' },
        { atTick: 995, enemyId: 'enemy_turret_grid_node', count: 2, spacingTicks: 48,
          xFracBps: 3_400, xStepBps: 3_200, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'scroll_ground' },
        { atTick: 1_090, enemyId: 'enemy_citadel_rail_drone', count: 2, spacingTicks: 40,
          xFracBps: -1, xStepBps: 3_072, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'spline', splineId: 'rear_climb_left' },
        { atTick: 1_200, enemyId: 'enemy_aegis_ace', count: 3, spacingTicks: 16,
          xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'spline', splineId: 'ace_loop_cw' },
        { atTick: 1_200, enemyId: 'enemy_aegis_ace', count: 3, spacingTicks: 16,
          xFracBps: -1, xStepBps: -2_560, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'spline', splineId: 'ace_loop_ccw' },
        { atTick: 1_325, enemyId: 'enemy_rail_flak_car', count: 1, spacingTicks: 0,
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
                { atTick: 12, enemyId: 'enemy_aegis_ace', count: 6, spacingTicks: 14,
                  xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'spline', splineId: 's_curve_left' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 27, enemyId: 'enemy_citadel_rail_drone', count: 2, spacingTicks: 38,
                  xFracBps: -1, xStepBps: 3_072, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'spline', splineId: 'rear_climb_right' },
                { atTick: 12, enemyId: 'enemy_aegis_ace', count: 4, spacingTicks: 16,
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
                { atTick: 12, enemyId: 'enemy_aegis_ace', count: 6, spacingTicks: 14,
                  xFracBps: -1, xStepBps: -2_048, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'spline', splineId: 'sweep_right_wave' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 88, enemyId: 'enemy_sky_frigate', count: 1, spacingTicks: 0,
                  xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'spline', splineId: 'bomber_cruise_sweep' },
                { atTick: 12, enemyId: 'enemy_aegis_ace', count: 5, spacingTicks: 15,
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
                { atTick: 18, enemyId: 'enemy_citadel_rail_drone', count: 2, spacingTicks: 38,
                  xFracBps: -1, xStepBps: -3_072, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'spline', splineId: 'flank_entry_left' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 12, enemyId: 'enemy_aegis_ace', count: 8, spacingTicks: 12,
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
              // Red Blimp #4 -> guaranteed Power pickup before Aegis Monolith.
              { atTick: 53, enemyId: 'enemy_red_blimp', count: 1, spacingTicks: 0,
                xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
              { atTick: 12, enemyId: 'enemy_aegis_ace', count: 5, spacingTicks: 15,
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
              { atTick: 27, enemyId: 'enemy_citadel_rail_drone', count: 1, spacingTicks: 0,
                xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'spline', splineId: 'figure8_patrol_left' },
              { atTick: 12, enemyId: 'enemy_aegis_ace', count: 4, spacingTicks: 16,
                xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'spline', splineId: 's_curve_left' },
              { atTick: 70, enemyId: 'enemy_aegis_ace', count: 2, spacingTicks: 35,
                xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S9_HP,
                path: 'spline', splineId: 'rear_climb_right', coopOnly: true },
            ],
          },
        ],
      },
    },

    /* ---- seg6: Monolith Fortress Approach (1_260t, breather tail) ---- */
    {
      kind: 'fixed_set_piece',
      index: 6,
      durationTicks: 1_260,
      scrollSpeedFx: SCROLL_BASE_FX,
      isBreatherTail: true,
      events: [
        { atTick: 40, enemyId: 'enemy_citadel_rail_drone', count: 2, spacingTicks: 35,
          xFracBps: -1, xStepBps: -3_072, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'spline', splineId: 'flank_entry_left' },
        { atTick: 95, enemyId: 'enemy_rail_locomotive', count: 1, spacingTicks: 0,
          xFracBps: RAIL_LEFT_BPS, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'rail' },
        { atTick: 140, enemyId: 'enemy_rail_cannon_car', count: 1, spacingTicks: 0,
          xFracBps: RAIL_LEFT_BPS, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'rail' },
        // Squadron 1: sweep wave (Squadron-Wipe -> medal cache).
        { atTick: 210, enemyId: 'enemy_aegis_ace', count: 5, spacingTicks: 14,
          xFracBps: -1, xStepBps: -2_048, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'spline', splineId: 'sweep_right_wave',
          formationId: 1, formationBonusDrop: 'medal_cache' },
        { atTick: 265, enemyId: 'enemy_super_bomber', count: 1, spacingTicks: 0,
          xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'spline', splineId: 'bomber_pause_broadside' },
        { atTick: 335, enemyId: 'enemy_citadel_flak_turret', count: 2, spacingTicks: 40,
          xFracBps: 3_600, xStepBps: 2_800, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'scroll_ground' },
        { atTick: 390, enemyId: 'enemy_aegis_ace', count: 7, spacingTicks: 10,
          xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'spline', splineId: 's_curve_left' },
        // Squadron 2: dual mirror pincers (Squadron-Wipe -> medal cache).
        { atTick: 450, enemyId: 'enemy_aegis_ace', count: 3, spacingTicks: 16,
          xFracBps: -1, xStepBps: -2_560, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'spline', splineId: 'pincer_left_to_right',
          formationId: 2, formationBonusDrop: 'medal_cache' },
        { atTick: 450, enemyId: 'enemy_aegis_ace', count: 3, spacingTicks: 16,
          xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'spline', splineId: 'pincer_right_to_left',
          formationId: 2, formationBonusDrop: 'medal_cache' },
        { atTick: 545, enemyId: 'enemy_rail_flak_car', count: 1, spacingTicks: 0,
          xFracBps: RAIL_RIGHT_BPS, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'rail' },
        { atTick: 635, enemyId: 'enemy_sky_frigate', count: 1, spacingTicks: 0,
          xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'spline', splineId: 'bomber_cruise_sweep' },
        // Squadron 3: mirror barrel loops (Squadron-Wipe -> medal cache).
        { atTick: 740, enemyId: 'enemy_aegis_ace', count: 3, spacingTicks: 16,
          xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'spline', splineId: 'ace_loop_cw',
          formationId: 3, formationBonusDrop: 'medal_cache' },
        { atTick: 740, enemyId: 'enemy_aegis_ace', count: 3, spacingTicks: 16,
          xFracBps: -1, xStepBps: -2_560, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'spline', splineId: 'ace_loop_ccw',
          formationId: 3, formationBonusDrop: 'medal_cache' },
        { atTick: 845, enemyId: 'enemy_heavy_landship', count: 1, spacingTicks: 0,
          xFracBps: 6_600, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'scroll_ground',
          linkedTurrets: LANDSHIP_TURRETS },
        { atTick: 910, enemyId: 'enemy_aegis_ace', count: 7, spacingTicks: 10,
          xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'spline', splineId: 'sweep_left_wave' },
        { atTick: 985, enemyId: 'enemy_turret_grid_node', count: 1, spacingTicks: 0,
          xFracBps: 3_600, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'scroll_ground' },
        { atTick: 1_065, enemyId: 'enemy_aegis_ace', count: 5, spacingTicks: 15,
          xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'spline', splineId: 'uturn_center_right' },
        { atTick: 1_150, enemyId: 'enemy_citadel_rail_drone', count: 2, spacingTicks: 35,
          xFracBps: -1, xStepBps: 3_072, entryOffsetFx: 0, hpScaleBps: S9_HP, path: 'spline', splineId: 'rear_climb_left' },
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
