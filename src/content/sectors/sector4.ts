// Fire Sharker v0.6 — Sector 4 "Scorched Dune Bastion" stage script (Act II, 0.95x HP).
//
// Elastic-Invariant Surface-Safe X-Corridors (LOCKED CONTRACT):
//   - Central 'water' oasis corridor (segments 1..4 only) strictly in x in [114, 156] px.
//   - ALL S4 'land' units (incl. heavy landships & destructible hangars) spawn strictly in west x in [28, 98] px
//     (xFracBps 1_100..3_500) OR east x in [172, 242] px (xFracBps 6_500..8_900) with moveSpeedFx: 0.
//   - Fixed total (D-082 Wave 3F Contract #2): 750 + 750 + 780 + 720 = 3_000t (50.0s); elastic fillers /
//     finals fly short exit paths with the Red Blimp arriving early (air-only, ~4-6s faster per sector).
//   - 1 Elite Mini-Boss on seg 4 (Dune Fortress Gunship, isMiniBoss: true, <= 12s par TTK).
//   - 4 stage P drops (+ 1 Boss Ph2 Recovery Blimp = 5 P total).
//
// Wave 3B Toaplan Level Engine choreography:
//   - Every air wave flies a built-in piecewise spline (`path: 'spline'`, `xFracBps: -1` -> authored entry).
//   - Squadron-Wipe Bonuses: per-segment formationId 1..3 (mirror pincers share one id) -> medal_cache.
//   - Heavy set pieces: 2 destructible hangars (seg 0 / seg 4), 2 twin-turret landships (seg 2 / seg 6),
//     1 super bomber broadside (seg 6).
import { SCROLL_BASE_FX, SCROLL_ELASTIC_MAX_FX, TERRAIN_TILE_FX } from '../../sim/constants';
import type { SectorDef } from '../types';

const S4_HP = 9_500; // 0.95x combat HP (exempt: supply caches, P-carriers, Armored Zeppelin)

export const SECTOR_4: SectorDef = {
  id: 'sec_4_scorched_dune',
  index: 3,
  actIndex: 2,
  trackId: 'bgm_sector4',
  bossTrackId: 'bgm_boss_act',
  techTier: 2,
  bossId: 'boss_s4_twin_leviathan',
  /** v0.7 §2.4 locked stage boss HP multiplier → 14,256 HP effective Refit boss HP (monotonic S1 → S6). */
  bossHpMultBps: 8_800,
  clearNoHitBonusScore: 10,
  clearXpReward: 200,
  segments: [
    /* ---- seg0: Dune Perimeter (750t, dry bastion) ---- */
    {
      kind: 'fixed_set_piece',
      index: 0,
      durationTicks: 750,
      scrollSpeedFx: SCROLL_BASE_FX,
      events: [
        // Dune Bastion hangar (destructible landmark, west bank).
        { atTick: 34, enemyId: 'enemy_destructible_hangar', count: 1, spacingTicks: 0,
          xFracBps: 2_400, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'scroll_ground' },
        { atTick: 46, enemyId: 'enemy_rocket_battery', count: 1, spacingTicks: 0,
          xFracBps: 7_600, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'scroll_ground' },
        // Squadron 1: left-edge sweep flock (Squadron-Wipe -> medal cache).
        { atTick: 79, enemyId: 'enemy_dune_skimmer', count: 4, spacingTicks: 16,
          xFracBps: -1, xStepBps: -2_560, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'spline', splineId: 'sweep_right_wave',
          formationId: 1, formationBonusDrop: 'medal_cache' },
        { atTick: 102, enemyId: 'enemy_dune_skimmer', count: 2, spacingTicks: 35,
          xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'spline', splineId: 'sweep_left_wave',
          coopOnly: true },
        { atTick: 139, enemyId: 'enemy_fuel_depot', count: 1, spacingTicks: 0,
          xFracBps: 2_200, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        // Squadron 2: twin figure-8 patrol aces (Squadron-Wipe -> medal cache).
        { atTick: 171, enemyId: 'enemy_mirage_ace', count: 2, spacingTicks: 40,
          xFracBps: -1, xStepBps: 3_072, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'spline', splineId: 'figure8_patrol_left',
          formationId: 2, formationBonusDrop: 'medal_cache' },
        // Red Blimp #1 -> guaranteed Power pickup.
        { atTick: 213, enemyId: 'enemy_red_blimp', count: 1, spacingTicks: 0,
          xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
        { atTick: 255, enemyId: 'enemy_desert_shutter_bunker', count: 1, spacingTicks: 0,
          xFracBps: 7_400, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'scroll_ground' },
        { atTick: 296, enemyId: 'enemy_dune_skimmer', count: 4, spacingTicks: 18,
          xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'spline', splineId: 's_curve_right' },
        { atTick: 356, enemyId: 'enemy_rocket_battery', count: 1, spacingTicks: 0,
          xFracBps: 2_600, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'scroll_ground' },
        { atTick: 394, enemyId: 'enemy_mirage_ace', count: 2, spacingTicks: 40,
          xFracBps: -1, xStepBps: 3_072, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'spline', splineId: 'ace_loop_ccw' },
        { atTick: 454, enemyId: 'enemy_desert_shutter_bunker', count: 1, spacingTicks: 0,
          xFracBps: 7_500, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'scroll_ground' },
        // Squadron 3: dual mirror pincers (one formationId across both flanks -> medal cache).
        { atTick: 495, enemyId: 'enemy_dune_skimmer', count: 2, spacingTicks: 16,
          xFracBps: -1, xStepBps: -3_072, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'spline', splineId: 'pincer_left_to_right',
          formationId: 3, formationBonusDrop: 'medal_cache' },
        { atTick: 495, enemyId: 'enemy_dune_skimmer', count: 2, spacingTicks: 16,
          xFracBps: -1, xStepBps: 3_072, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'spline', splineId: 'pincer_right_to_left',
          formationId: 3, formationBonusDrop: 'medal_cache' },
        { atTick: 560, enemyId: 'enemy_rocket_battery', count: 1, spacingTicks: 0,
          xFracBps: 7_600, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'scroll_ground' },
        { atTick: 606, enemyId: 'enemy_mirage_ace', count: 2, spacingTicks: 40,
          xFracBps: -1, xStepBps: 3_072, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'spline', splineId: 'uturn_center_right' },
        { atTick: 667, enemyId: 'enemy_dune_skimmer', count: 4, spacingTicks: 16,
          xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'spline', splineId: 'uturn_right_high' },
      ],
    },

    /* ---- seg1: elastic transit I — Oasis Canyon (1 filler + 1 final, air only) ---- */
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
                { atTick: 12, enemyId: 'enemy_dune_skimmer', count: 5, spacingTicks: 12,
                  xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'spline', splineId: 'sweep_left_wave' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 36, enemyId: 'enemy_missile_corvette', count: 1, spacingTicks: 0,
                  xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: S4_HP, path: 'hover_then_leave' },
                { atTick: 12, enemyId: 'enemy_dune_skimmer', count: 3, spacingTicks: 16,
                  xFracBps: -1, xStepBps: -2_560, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'spline', splineId: 'sweep_right_wave' },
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
              // Squadron 4: dual mirror pincers (one formationId -> medal cache).
              { atTick: 12, enemyId: 'enemy_dune_skimmer', count: 2, spacingTicks: 15,
                xFracBps: -1, xStepBps: -3_072, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'spline', splineId: 'pincer_left_to_right',
                formationId: 4, formationBonusDrop: 'medal_cache' },
              { atTick: 12, enemyId: 'enemy_dune_skimmer', count: 2, spacingTicks: 15,
                xFracBps: -1, xStepBps: 3_072, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'spline', splineId: 'pincer_right_to_left',
                formationId: 4, formationBonusDrop: 'medal_cache' },
              { atTick: 48, enemyId: 'enemy_dune_skimmer', count: 2, spacingTicks: 25,
                xFracBps: -1, xStepBps: 3_072, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'spline', splineId: 'uturn_center_right',
                coopOnly: true },
            ],
          },
          {
            weight: 1,
            events: [
              { atTick: 53, enemyId: 'enemy_red_blimp', count: 1, spacingTicks: 0,
                xFracBps: 7_000, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
              { atTick: 13, enemyId: 'enemy_mirage_ace', count: 1, spacingTicks: 0,
                xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'spline', splineId: 'pincer_left_to_right' },
              { atTick: 30, enemyId: 'enemy_dune_skimmer', count: 3, spacingTicks: 16,
                xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'spline', splineId: 'pincer_right_to_left' },
              { atTick: 55, enemyId: 'enemy_dune_skimmer', count: 2, spacingTicks: 25,
                xFracBps: -1, xStepBps: 3_072, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'spline', splineId: 'sweep_left_wave',
                coopOnly: true },
            ],
          },
        ],
      },
    },

    /* ---- seg2: Oasis Convoy Banks (750t, oasis active in [114, 156] px) ---- */
    {
      kind: 'fixed_set_piece',
      index: 2,
      durationTicks: 750,
      scrollSpeedFx: SCROLL_BASE_FX,
      events: [
        { atTick: 30, enemyId: 'enemy_desert_shutter_bunker', count: 1, spacingTicks: 0,
          xFracBps: 2_300, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'scroll_ground' },
        { atTick: 46, enemyId: 'enemy_rocket_battery', count: 1, spacingTicks: 0,
          xFracBps: 7_700, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'scroll_ground' },
        // Desert Convoy #1 -> Medal Cache + 5 Medals (supply exempt, west road).
        { atTick: 83, enemyId: 'enemy_desert_convoy', count: 1, spacingTicks: 0,
          xFracBps: 2_600, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 125, enemyId: 'enemy_fuel_depot', count: 1, spacingTicks: 0,
          xFracBps: 7_800, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 162, enemyId: 'enemy_dune_skimmer', count: 4, spacingTicks: 18,
          xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'spline', splineId: 'sweep_left_wave' },
        // Squadron 1: clockwise barrel-loop aces (Squadron-Wipe -> medal cache).
        { atTick: 213, enemyId: 'enemy_mirage_ace', count: 2, spacingTicks: 40,
          xFracBps: -1, xStepBps: 3_072, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'spline', splineId: 'ace_loop_cw',
          formationId: 1, formationBonusDrop: 'medal_cache' },
        // Dune Bastion heavy landship (twin linked turrets on the painted sockets, east bank).
        { atTick: 264, enemyId: 'enemy_heavy_landship', count: 1, spacingTicks: 0,
          xFracBps: 7_400, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'scroll_ground',
          linkedTurrets: [{ offsetXFx: 0, offsetYFx: -3_840 }, { offsetXFx: 0, offsetYFx: 2_816 }] },
        // Bomb Depot on west bank (supply exempt).
        { atTick: 296, enemyId: 'enemy_bomb_depot', count: 1, spacingTicks: 0,
          xFracBps: 2_200, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 338, enemyId: 'enemy_rocket_battery', count: 1, spacingTicks: 0,
          xFracBps: 2_800, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'scroll_ground' },
        { atTick: 375, enemyId: 'enemy_dune_skimmer', count: 2, spacingTicks: 25,
          xFracBps: -1, xStepBps: 3_072, entryOffsetFx: 0, hpScaleBps: S4_HP,
          path: 'spline', splineId: 'rear_climb_left', minThreatRank: 1 },
        // Squadron 2: dual mirror pincers (one formationId across both flanks -> medal cache).
        { atTick: 389, enemyId: 'enemy_dune_skimmer', count: 2, spacingTicks: 18,
          xFracBps: -1, xStepBps: -3_072, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'spline', splineId: 'pincer_left_to_right',
          formationId: 2, formationBonusDrop: 'medal_cache' },
        { atTick: 389, enemyId: 'enemy_dune_skimmer', count: 2, spacingTicks: 18,
          xFracBps: -1, xStepBps: 3_072, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'spline', splineId: 'pincer_right_to_left',
          formationId: 2, formationBonusDrop: 'medal_cache' },
        { atTick: 454, enemyId: 'enemy_desert_shutter_bunker', count: 1, spacingTicks: 0,
          xFracBps: 7_600, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'scroll_ground' },
        // Squadron 3: high hairpin U-turn aces (Squadron-Wipe -> medal cache).
        { atTick: 500, enemyId: 'enemy_mirage_ace', count: 2, spacingTicks: 40,
          xFracBps: -1, xStepBps: 3_072, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'spline', splineId: 'uturn_right_high',
          formationId: 3, formationBonusDrop: 'medal_cache' },
        { atTick: 528, enemyId: 'enemy_dune_skimmer', count: 6, spacingTicks: 12,
          xFracBps: -1, xStepBps: -2_048, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'spline', splineId: 's_curve_left' },
        { atTick: 560, enemyId: 'enemy_rocket_battery', count: 1, spacingTicks: 0,
          xFracBps: 2_500, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'scroll_ground' },
        // Mirror dive-hook aces breaking off both bottom corners.
        { atTick: 662, enemyId: 'enemy_mirage_ace', count: 1, spacingTicks: 0,
          xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'spline', splineId: 'dive_hook_left' },
        { atTick: 685, enemyId: 'enemy_mirage_ace', count: 1, spacingTicks: 0,
          xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'spline', splineId: 'dive_hook_right' },
      ],
    },

    /* ---- seg3: elastic transit II — Oasis Canyon (1 filler + 1 final, air only) ---- */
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
                { atTick: 36, enemyId: 'enemy_missile_corvette', count: 2, spacingTicks: 40,
                  xFracBps: 2_800, xStepBps: 4_400, entryOffsetFx: 4_096, hpScaleBps: S4_HP, path: 'hover_then_leave' },
                // Mirror flank ambushes breaking in from both flanks.
                { atTick: 13, enemyId: 'enemy_mirage_ace', count: 1, spacingTicks: 0,
                  xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'spline', splineId: 'pincer_left_to_right' },
                { atTick: 13, enemyId: 'enemy_mirage_ace', count: 1, spacingTicks: 0,
                  xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'spline', splineId: 'pincer_right_to_left' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 12, enemyId: 'enemy_dune_skimmer', count: 5, spacingTicks: 12,
                  xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'spline', splineId: 's_curve_right' },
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
              { atTick: 13, enemyId: 'enemy_mirage_ace', count: 1, spacingTicks: 0,
                xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'spline', splineId: 'uturn_left_high' },
              { atTick: 30, enemyId: 'enemy_dune_skimmer', count: 3, spacingTicks: 16,
                xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'spline', splineId: 'sweep_left_wave' },
              { atTick: 45, enemyId: 'enemy_mirage_ace', count: 1, spacingTicks: 0,
                xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S4_HP,
                path: 'spline', splineId: 'uturn_right_high', minThreatRank: 1 },
              { atTick: 55, enemyId: 'enemy_dune_skimmer', count: 2, spacingTicks: 25,
                xFracBps: -1, xStepBps: 3_072, entryOffsetFx: 0, hpScaleBps: S4_HP,
                path: 'spline', splineId: 'uturn_center_left', coopOnly: true },
            ],
          },
          {
            weight: 1,
            events: [
              { atTick: 53, enemyId: 'enemy_red_blimp', count: 1, spacingTicks: 0,
                xFracBps: 7_000, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
              { atTick: 12, enemyId: 'enemy_dune_skimmer', count: 4, spacingTicks: 14,
                xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'spline', splineId: 'sweep_right_low' },
              { atTick: 40, enemyId: 'enemy_mirage_ace', count: 1, spacingTicks: 0,
                xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S4_HP,
                path: 'spline', splineId: 'pincer_right_to_left', minThreatRank: 1 },
              { atTick: 55, enemyId: 'enemy_dune_skimmer', count: 2, spacingTicks: 25,
                xFracBps: -1, xStepBps: -3_072, entryOffsetFx: 0, hpScaleBps: S4_HP,
                path: 'spline', splineId: 'sweep_right_wave', coopOnly: true },
            ],
          },
        ],
      },
    },

    /* ---- seg4: Mesa Bastion & Dune Fortress Mini-Boss (780t) ---- */
    {
      kind: 'fixed_set_piece',
      index: 4,
      durationTicks: 780,
      scrollSpeedFx: SCROLL_BASE_FX,
      events: [
        { atTick: 30, enemyId: 'enemy_rocket_battery', count: 1, spacingTicks: 0,
          xFracBps: 2_400, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'scroll_ground' },
        // Mesa Bastion hangar (destructible landmark, east bank).
        { atTick: 46, enemyId: 'enemy_destructible_hangar', count: 1, spacingTicks: 0,
          xFracBps: 7_600, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'scroll_ground' },
        // Desert Convoy #2 -> 5-medal cache arc + 5 medals (supply exempt, east bank).
        { atTick: 88, enemyId: 'enemy_desert_convoy', count: 1, spacingTicks: 0,
          xFracBps: 7_400, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000,
          path: 'scroll_ground', guaranteedDrop: 'medal_cache' },
        // Armored Zeppelin -> guaranteed module crate (exempt).
        { atTick: 144, enemyId: 'enemy_retrofit_zeppelin', count: 1, spacingTicks: 0,
          xFracBps: 7_200, xStepBps: 0, entryOffsetFx: 6_144, hpScaleBps: 10_000, path: 'hover_then_leave' },
        { atTick: 172, enemyId: 'enemy_dune_skimmer', count: 6, spacingTicks: 12,
          xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'spline', splineId: 'sweep_right_low' },
        { atTick: 200, enemyId: 'enemy_fuel_depot', count: 1, spacingTicks: 0,
          xFracBps: 2_300, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 232, enemyId: 'enemy_rocket_battery', count: 1, spacingTicks: 0,
          xFracBps: 7_500, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'scroll_ground' },
        { atTick: 279, enemyId: 'enemy_dune_skimmer', count: 4, spacingTicks: 18,
          xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'spline', splineId: 's_curve_left' },
        { atTick: 339, enemyId: 'enemy_desert_shutter_bunker', count: 1, spacingTicks: 0,
          xFracBps: 2_600, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'scroll_ground' },
        // S4 Elite Mini-Boss: Dune Fortress Gunship (1,760 HP, <= 12s par TTK).
        { atTick: 385, enemyId: 'enemy_heavy_gunship', count: 1, spacingTicks: 0,
          xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 6_144, hpScaleBps: 55_000,
          path: 'hover_then_leave', isMiniBoss: true, guaranteedDrop: 'medal_cache' },
        // Squadron 1: counter-clockwise barrel-loop aces (Squadron-Wipe -> medal cache).
        { atTick: 427, enemyId: 'enemy_mirage_ace', count: 2, spacingTicks: 40,
          xFracBps: -1, xStepBps: 3_072, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'spline', splineId: 'ace_loop_ccw',
          formationId: 1, formationBonusDrop: 'medal_cache' },
        // Squadron 2: dual mirror pincers (one formationId across both flanks -> medal cache).
        { atTick: 483, enemyId: 'enemy_dune_skimmer', count: 2, spacingTicks: 18,
          xFracBps: -1, xStepBps: -3_072, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'spline', splineId: 'pincer_left_to_right',
          formationId: 2, formationBonusDrop: 'medal_cache' },
        { atTick: 483, enemyId: 'enemy_dune_skimmer', count: 2, spacingTicks: 18,
          xFracBps: -1, xStepBps: 3_072, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'spline', splineId: 'pincer_right_to_left',
          formationId: 2, formationBonusDrop: 'medal_cache' },
        { atTick: 548, enemyId: 'enemy_rocket_battery', count: 1, spacingTicks: 0,
          xFracBps: 7_400, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'scroll_ground' },
        { atTick: 599, enemyId: 'enemy_desert_shutter_bunker', count: 1, spacingTicks: 0,
          xFracBps: 2_500, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'scroll_ground' },
        { atTick: 645, enemyId: 'enemy_mirage_ace', count: 2, spacingTicks: 40,
          xFracBps: -1, xStepBps: 3_072, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'spline', splineId: 'uturn_center_left' },
        { atTick: 701, enemyId: 'enemy_dune_skimmer', count: 4, spacingTicks: 16,
          xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'spline', splineId: 'pincer_right_to_left' },
      ],
    },

    /* ---- seg5: elastic transit III — Sandstorm Corridor (1 filler + 1 final, air only) ---- */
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
                { atTick: 35, enemyId: 'enemy_heavy_gunship', count: 1, spacingTicks: 0,
                  xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 6_144, hpScaleBps: S4_HP, path: 'hover_then_leave' },
                // Mirror breakaway pincers: one ace from each flank.
                { atTick: 13, enemyId: 'enemy_mirage_ace', count: 1, spacingTicks: 0,
                  xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'spline', splineId: 'pincer_left_to_right' },
                { atTick: 13, enemyId: 'enemy_mirage_ace', count: 1, spacingTicks: 0,
                  xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'spline', splineId: 'pincer_right_to_left' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 12, enemyId: 'enemy_dune_skimmer', count: 5, spacingTicks: 12,
                  xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'spline', splineId: 's_curve_left' },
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
              // Red Blimp #4 -> guaranteed Power pickup before Twin-Hull Leviathan.
              { atTick: 53, enemyId: 'enemy_red_blimp', count: 1, spacingTicks: 0,
                xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
              { atTick: 12, enemyId: 'enemy_dune_skimmer', count: 4, spacingTicks: 12,
                xFracBps: -1, xStepBps: -2_560, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'spline', splineId: 'sweep_right_wave' },
              { atTick: 40, enemyId: 'enemy_mirage_ace', count: 1, spacingTicks: 0,
                xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S4_HP,
                path: 'spline', splineId: 'uturn_right_high', minThreatRank: 1 },
              { atTick: 55, enemyId: 'enemy_dune_skimmer', count: 2, spacingTicks: 25,
                xFracBps: -1, xStepBps: 3_072, entryOffsetFx: 0, hpScaleBps: S4_HP,
                path: 'spline', splineId: 'uturn_center_left', coopOnly: true },
            ],
          },
          {
            weight: 1,
            events: [
              { atTick: 53, enemyId: 'enemy_red_blimp', count: 1, spacingTicks: 0,
                xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
              { atTick: 13, enemyId: 'enemy_mirage_ace', count: 1, spacingTicks: 0,
                xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'spline', splineId: 'pincer_left_to_right' },
              { atTick: 30, enemyId: 'enemy_dune_skimmer', count: 3, spacingTicks: 16,
                xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'spline', splineId: 'pincer_right_to_left' },
              { atTick: 55, enemyId: 'enemy_dune_skimmer', count: 2, spacingTicks: 25,
                xFracBps: -1, xStepBps: 3_072, entryOffsetFx: 0, hpScaleBps: S4_HP,
                path: 'spline', splineId: 'sweep_left_wave', coopOnly: true },
            ],
          },
        ],
      },
    },

    /* ---- seg6: Dry Bastion Approach (720t, breather tail) ---- */
    {
      kind: 'fixed_set_piece',
      index: 6,
      durationTicks: 720,
      scrollSpeedFx: SCROLL_BASE_FX,
      isBreatherTail: true,
      events: [
        { atTick: 30, enemyId: 'enemy_desert_shutter_bunker', count: 1, spacingTicks: 0,
          xFracBps: 2_400, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'scroll_ground' },
        { atTick: 46, enemyId: 'enemy_desert_shutter_bunker', count: 1, spacingTicks: 0,
          xFracBps: 7_600, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'scroll_ground' },
        // Aerial Super Bomber gauntlet: top-entry cruise that parks for a 2 s broadside.
        { atTick: 178, enemyId: 'enemy_super_bomber', count: 1, spacingTicks: 0,
          xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'spline', splineId: 'bomber_pause_broadside' },
        { atTick: 92, enemyId: 'enemy_rocket_battery', count: 1, spacingTicks: 0,
          xFracBps: 2_800, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'scroll_ground' },
        { atTick: 125, enemyId: 'enemy_fuel_depot', count: 1, spacingTicks: 0,
          xFracBps: 7_800, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        // Squadron 1: twin figure-8 patrol aces (Squadron-Wipe -> medal cache).
        { atTick: 166, enemyId: 'enemy_mirage_ace', count: 2, spacingTicks: 40,
          xFracBps: -1, xStepBps: 3_072, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'spline', splineId: 'figure8_patrol_right',
          formationId: 1, formationBonusDrop: 'medal_cache' },
        { atTick: 194, enemyId: 'enemy_dune_skimmer', count: 6, spacingTicks: 12,
          xFracBps: -1, xStepBps: -2_560, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'spline', splineId: 's_curve_left' },
        // Dune Bastion heavy landship (twin linked turrets on the painted sockets, east bank).
        { atTick: 222, enemyId: 'enemy_heavy_landship', count: 1, spacingTicks: 0,
          xFracBps: 7_400, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'scroll_ground',
          linkedTurrets: [{ offsetXFx: 0, offsetYFx: -3_840 }, { offsetXFx: 0, offsetYFx: 2_816 }] },
        { atTick: 263, enemyId: 'enemy_dune_skimmer', count: 4, spacingTicks: 18,
          xFracBps: -1, xStepBps: -2_560, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'spline', splineId: 'sweep_right_wave' },
        { atTick: 332, enemyId: 'enemy_desert_shutter_bunker', count: 1, spacingTicks: 0,
          xFracBps: 2_400, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'scroll_ground' },
        // Squadron 2: mirror dive-hook aces (one formationId -> medal cache).
        { atTick: 378, enemyId: 'enemy_mirage_ace', count: 1, spacingTicks: 0,
          xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'spline', splineId: 'dive_hook_left',
          formationId: 2, formationBonusDrop: 'medal_cache' },
        { atTick: 397, enemyId: 'enemy_mirage_ace', count: 1, spacingTicks: 0,
          xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'spline', splineId: 'dive_hook_right',
          formationId: 2, formationBonusDrop: 'medal_cache' },
        { atTick: 438, enemyId: 'enemy_rocket_battery', count: 1, spacingTicks: 0,
          xFracBps: 7_500, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'scroll_ground' },
        { atTick: 485, enemyId: 'enemy_dune_skimmer', count: 4, spacingTicks: 18,
          xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'spline', splineId: 'pincer_dive_right' },
        { atTick: 517, enemyId: 'enemy_dune_skimmer', count: 6, spacingTicks: 12,
          xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'spline', splineId: 'sweep_left_wave' },
        { atTick: 554, enemyId: 'enemy_desert_shutter_bunker', count: 1, spacingTicks: 0,
          xFracBps: 7_400, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'scroll_ground' },
        { atTick: 600, enemyId: 'enemy_mirage_ace', count: 2, spacingTicks: 40,
          xFracBps: -1, xStepBps: 3_072, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'spline', splineId: 'uturn_left_high' },
        { atTick: 655, enemyId: 'enemy_dune_skimmer', count: 3, spacingTicks: 18,
          xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'spline', splineId: 'pincer_right_to_left' },
      ],
    },

    /* ---- seg7: Boss Warning -> Twin-Hull Desert Leviathan ---- */
    {
      kind: 'boss',
      index: 7,
      bossId: 'boss_s4_twin_leviathan',
      entryTicks: 120,
    },
  ],
};
