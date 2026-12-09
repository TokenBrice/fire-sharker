// Fire Sharker v0.6 — Sector 4 "Scorched Dune Bastion" stage script (Act II, 2.9x HP).
//
// Elastic-Invariant Surface-Safe X-Corridors (LOCKED CONTRACT):
//   - Central 'water' oasis corridor (segments 1..4 only) strictly in x in [114, 156] px.
//   - ALL S4 'land' units (incl. heavy landships & destructible hangars) spawn strictly in west x in [28, 98] px
//     (xFracBps 1_100..3_500) OR east x in [172, 242] px (xFracBps 6_500..8_900) with moveSpeedFx: 0.
//   - Fixed total: 1_260 + 1_260 + 1_320 + 1_200 = 5_040t (84.0s).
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

const S4_HP = 29_000; // 2.9x combat HP (exempt: supply caches, P-carriers, Armored Zeppelin)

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
    /* ---- seg0: Dune Perimeter (1_260t, dry bastion) ---- */
    {
      kind: 'fixed_set_piece',
      index: 0,
      durationTicks: 1_260,
      scrollSpeedFx: SCROLL_BASE_FX,
      events: [
        // Dune Bastion hangar (destructible landmark, west bank).
        { atTick: 35, enemyId: 'enemy_destructible_hangar', count: 1, spacingTicks: 0,
          xFracBps: 2_400, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'scroll_ground' },
        { atTick: 80, enemyId: 'enemy_rocket_battery', count: 1, spacingTicks: 0,
          xFracBps: 7_600, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'scroll_ground' },
        // Squadron 1: left-edge sweep flock (Squadron-Wipe -> medal cache).
        { atTick: 130, enemyId: 'enemy_dune_skimmer', count: 4, spacingTicks: 16,
          xFracBps: -1, xStepBps: -2_560, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'spline', splineId: 'sweep_right_wave',
          formationId: 1, formationBonusDrop: 'medal_cache' },
        { atTick: 170, enemyId: 'enemy_dune_skimmer', count: 2, spacingTicks: 35,
          xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'spline', splineId: 'sweep_left_wave',
          coopOnly: true },
        { atTick: 230, enemyId: 'enemy_fuel_depot', count: 1, spacingTicks: 0,
          xFracBps: 2_200, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        // Squadron 2: twin figure-8 patrol aces (Squadron-Wipe -> medal cache).
        { atTick: 290, enemyId: 'enemy_mirage_ace', count: 2, spacingTicks: 40,
          xFracBps: -1, xStepBps: 3_072, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'spline', splineId: 'figure8_patrol_left',
          formationId: 2, formationBonusDrop: 'medal_cache' },
        { atTick: 325, enemyId: 'enemy_dune_skimmer', count: 6, spacingTicks: 12,
          xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'spline', splineId: 's_curve_left' },
        // Red Blimp #1 -> guaranteed Power pickup.
        { atTick: 360, enemyId: 'enemy_red_blimp', count: 1, spacingTicks: 0,
          xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
        { atTick: 430, enemyId: 'enemy_desert_shutter_bunker', count: 1, spacingTicks: 0,
          xFracBps: 7_400, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'scroll_ground' },
        { atTick: 500, enemyId: 'enemy_dune_skimmer', count: 4, spacingTicks: 18,
          xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'spline', splineId: 's_curve_right' },
        { atTick: 600, enemyId: 'enemy_rocket_battery', count: 1, spacingTicks: 0,
          xFracBps: 2_600, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'scroll_ground' },
        { atTick: 660, enemyId: 'enemy_mirage_ace', count: 2, spacingTicks: 40,
          xFracBps: -1, xStepBps: 3_072, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'spline', splineId: 'ace_loop_ccw' },
        { atTick: 760, enemyId: 'enemy_desert_shutter_bunker', count: 1, spacingTicks: 0,
          xFracBps: 7_500, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'scroll_ground' },
        // Squadron 3: dual mirror pincers (one formationId across both flanks -> medal cache).
        { atTick: 830, enemyId: 'enemy_dune_skimmer', count: 2, spacingTicks: 16,
          xFracBps: -1, xStepBps: -3_072, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'spline', splineId: 'pincer_left_to_right',
          formationId: 3, formationBonusDrop: 'medal_cache' },
        { atTick: 830, enemyId: 'enemy_dune_skimmer', count: 2, spacingTicks: 16,
          xFracBps: -1, xStepBps: 3_072, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'spline', splineId: 'pincer_right_to_left',
          formationId: 3, formationBonusDrop: 'medal_cache' },
        { atTick: 885, enemyId: 'enemy_dune_skimmer', count: 6, spacingTicks: 12,
          xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'spline', splineId: 'sweep_left_wave' },
        { atTick: 940, enemyId: 'enemy_rocket_battery', count: 1, spacingTicks: 0,
          xFracBps: 7_600, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'scroll_ground' },
        { atTick: 1_020, enemyId: 'enemy_mirage_ace', count: 2, spacingTicks: 40,
          xFracBps: -1, xStepBps: 3_072, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'spline', splineId: 'uturn_center_right' },
        { atTick: 1_120, enemyId: 'enemy_dune_skimmer', count: 4, spacingTicks: 16,
          xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'spline', splineId: 'dive_hook_right' },
      ],
    },

    /* ---- seg1: elastic transit I — Oasis Canyon (3 filler + 1 final, air only) ---- */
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
                { atTick: 12, enemyId: 'enemy_dune_skimmer', count: 4, spacingTicks: 16,
                  xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'spline', splineId: 's_curve_right' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 13, enemyId: 'enemy_mirage_ace', count: 1, spacingTicks: 0,
                  xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'spline', splineId: 'uturn_left_high' },
                { atTick: 30, enemyId: 'enemy_dune_skimmer', count: 3, spacingTicks: 20,
                  xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'spline', splineId: 'pincer_dive_right' },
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
                { atTick: 9, enemyId: 'enemy_dune_skimmer', count: 5, spacingTicks: 14,
                  xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'spline', splineId: 'sweep_left_wave' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 36, enemyId: 'enemy_missile_corvette', count: 1, spacingTicks: 0,
                  xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: S4_HP, path: 'hover_then_leave' },
                { atTick: 30, enemyId: 'enemy_dune_skimmer', count: 3, spacingTicks: 20,
                  xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'spline', splineId: 'sweep_right_low' },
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
                { atTick: 13, enemyId: 'enemy_mirage_ace', count: 2, spacingTicks: 35,
                  xFracBps: -1, xStepBps: 3_072, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'spline', splineId: 'uturn_center_left' },
                { atTick: 35, enemyId: 'enemy_dune_skimmer', count: 3, spacingTicks: 18,
                  xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'spline', splineId: 's_curve_left' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 35, enemyId: 'enemy_heavy_gunship', count: 1, spacingTicks: 0,
                  xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 6_144, hpScaleBps: S4_HP, path: 'hover_then_leave' },
                { atTick: 30, enemyId: 'enemy_dune_skimmer', count: 3, spacingTicks: 20,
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
              { atTick: 20, enemyId: 'enemy_dune_skimmer', count: 2, spacingTicks: 18,
                xFracBps: -1, xStepBps: -3_072, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'spline', splineId: 'pincer_left_to_right',
                formationId: 4, formationBonusDrop: 'medal_cache' },
              { atTick: 20, enemyId: 'enemy_dune_skimmer', count: 2, spacingTicks: 18,
                xFracBps: -1, xStepBps: 3_072, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'spline', splineId: 'pincer_right_to_left',
                formationId: 4, formationBonusDrop: 'medal_cache' },
              { atTick: 50, enemyId: 'enemy_dune_skimmer', count: 2, spacingTicks: 35,
                xFracBps: -1, xStepBps: 3_072, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'spline', splineId: 'rear_climb_right',
                coopOnly: true },
            ],
          },
          {
            weight: 1,
            events: [
              { atTick: 53, enemyId: 'enemy_red_blimp', count: 1, spacingTicks: 0,
                xFracBps: 7_000, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
              { atTick: 20, enemyId: 'enemy_mirage_ace', count: 1, spacingTicks: 0,
                xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'spline', splineId: 'ace_loop_cw' },
              { atTick: 35, enemyId: 'enemy_dune_skimmer', count: 3, spacingTicks: 20,
                xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'spline', splineId: 'pincer_dive_right' },
              { atTick: 65, enemyId: 'enemy_dune_skimmer', count: 2, spacingTicks: 35,
                xFracBps: -1, xStepBps: -3_072, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'spline', splineId: 'flank_entry_left',
                coopOnly: true },
            ],
          },
        ],
      },
    },

    /* ---- seg2: Oasis Convoy Banks (1_260t, oasis active in [114, 156] px) ---- */
    {
      kind: 'fixed_set_piece',
      index: 2,
      durationTicks: 1_260,
      scrollSpeedFx: SCROLL_BASE_FX,
      events: [
        { atTick: 35, enemyId: 'enemy_desert_shutter_bunker', count: 1, spacingTicks: 0,
          xFracBps: 2_300, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'scroll_ground' },
        { atTick: 75, enemyId: 'enemy_rocket_battery', count: 1, spacingTicks: 0,
          xFracBps: 7_700, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'scroll_ground' },
        // Desert Convoy #1 -> Medal Cache + 5 Medals (supply exempt, west road).
        { atTick: 140, enemyId: 'enemy_desert_convoy', count: 1, spacingTicks: 0,
          xFracBps: 2_600, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 210, enemyId: 'enemy_fuel_depot', count: 1, spacingTicks: 0,
          xFracBps: 7_800, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 270, enemyId: 'enemy_dune_skimmer', count: 4, spacingTicks: 18,
          xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'spline', splineId: 'sweep_left_wave' },
        // Squadron 1: clockwise barrel-loop aces (Squadron-Wipe -> medal cache).
        { atTick: 360, enemyId: 'enemy_mirage_ace', count: 2, spacingTicks: 40,
          xFracBps: -1, xStepBps: 3_072, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'spline', splineId: 'ace_loop_cw',
          formationId: 1, formationBonusDrop: 'medal_cache' },
        { atTick: 400, enemyId: 'enemy_dune_skimmer', count: 6, spacingTicks: 12,
          xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'spline', splineId: 'pincer_dive_right' },
        // Dune Bastion heavy landship (twin linked turrets on the painted sockets, east bank).
        { atTick: 440, enemyId: 'enemy_heavy_landship', count: 1, spacingTicks: 0,
          xFracBps: 7_400, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'scroll_ground',
          linkedTurrets: [{ offsetXFx: 0, offsetYFx: -3_840 }, { offsetXFx: 0, offsetYFx: 2_816 }] },
        // Bomb Depot on west bank (supply exempt).
        { atTick: 500, enemyId: 'enemy_bomb_depot', count: 1, spacingTicks: 0,
          xFracBps: 2_200, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 570, enemyId: 'enemy_rocket_battery', count: 1, spacingTicks: 0,
          xFracBps: 2_800, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'scroll_ground' },
        { atTick: 630, enemyId: 'enemy_dune_skimmer', count: 2, spacingTicks: 25,
          xFracBps: -1, xStepBps: 3_072, entryOffsetFx: 0, hpScaleBps: S4_HP,
          path: 'spline', splineId: 'rear_climb_left', minThreatRank: 1 },
        // Squadron 2: dual mirror pincers (one formationId across both flanks -> medal cache).
        { atTick: 650, enemyId: 'enemy_dune_skimmer', count: 2, spacingTicks: 18,
          xFracBps: -1, xStepBps: -3_072, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'spline', splineId: 'pincer_left_to_right',
          formationId: 2, formationBonusDrop: 'medal_cache' },
        { atTick: 650, enemyId: 'enemy_dune_skimmer', count: 2, spacingTicks: 18,
          xFracBps: -1, xStepBps: 3_072, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'spline', splineId: 'pincer_right_to_left',
          formationId: 2, formationBonusDrop: 'medal_cache' },
        { atTick: 760, enemyId: 'enemy_desert_shutter_bunker', count: 1, spacingTicks: 0,
          xFracBps: 7_600, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'scroll_ground' },
        // Squadron 3: high hairpin U-turn aces (Squadron-Wipe -> medal cache).
        { atTick: 840, enemyId: 'enemy_mirage_ace', count: 2, spacingTicks: 40,
          xFracBps: -1, xStepBps: 3_072, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'spline', splineId: 'uturn_right_high',
          formationId: 3, formationBonusDrop: 'medal_cache' },
        { atTick: 890, enemyId: 'enemy_dune_skimmer', count: 6, spacingTicks: 12,
          xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'spline', splineId: 's_curve_right' },
        { atTick: 940, enemyId: 'enemy_rocket_battery', count: 1, spacingTicks: 0,
          xFracBps: 2_500, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'scroll_ground' },
        { atTick: 1_020, enemyId: 'enemy_dune_skimmer', count: 4, spacingTicks: 18,
          xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'spline', splineId: 'sweep_right_low' },
        // Mirror dive-hook aces breaking off both bottom corners.
        { atTick: 1_130, enemyId: 'enemy_mirage_ace', count: 1, spacingTicks: 0,
          xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'spline', splineId: 'dive_hook_left' },
        { atTick: 1_165, enemyId: 'enemy_mirage_ace', count: 1, spacingTicks: 0,
          xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'spline', splineId: 'dive_hook_right' },
      ],
    },

    /* ---- seg3: elastic transit II — Oasis Canyon (3 filler + 1 final, air only) ---- */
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
                { atTick: 12, enemyId: 'enemy_dune_skimmer', count: 5, spacingTicks: 14,
                  xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'spline', splineId: 's_curve_left' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 13, enemyId: 'enemy_mirage_ace', count: 2, spacingTicks: 35,
                  xFracBps: -1, xStepBps: 3_072, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'spline', splineId: 'uturn_right_high' },
                { atTick: 30, enemyId: 'enemy_dune_skimmer', count: 3, spacingTicks: 18,
                  xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'spline', splineId: 'sweep_left_wave' },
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
                { atTick: 35, enemyId: 'enemy_heavy_gunship', count: 1, spacingTicks: 0,
                  xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 6_144, hpScaleBps: S4_HP, path: 'hover_then_leave' },
                { atTick: 30, enemyId: 'enemy_dune_skimmer', count: 3, spacingTicks: 20,
                  xFracBps: -1, xStepBps: -2_560, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'spline', splineId: 'pincer_dive_left' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 9, enemyId: 'enemy_dune_skimmer', count: 4, spacingTicks: 16,
                  xFracBps: -1, xStepBps: -2_560, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'spline', splineId: 'sweep_right_wave' },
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
                { atTick: 36, enemyId: 'enemy_missile_corvette', count: 2, spacingTicks: 50,
                  xFracBps: 2_800, xStepBps: 4_400, entryOffsetFx: 4_096, hpScaleBps: S4_HP, path: 'hover_then_leave' },
                // Mirror flank ambushes climbing in from both lower corners.
                { atTick: 30, enemyId: 'enemy_mirage_ace', count: 1, spacingTicks: 0,
                  xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'spline', splineId: 'flank_entry_left' },
                { atTick: 30, enemyId: 'enemy_mirage_ace', count: 1, spacingTicks: 0,
                  xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'spline', splineId: 'flank_entry_right' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 12, enemyId: 'enemy_dune_skimmer', count: 5, spacingTicks: 14,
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
              { atTick: 20, enemyId: 'enemy_mirage_ace', count: 1, spacingTicks: 0,
                xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'spline', splineId: 'ace_loop_ccw' },
              { atTick: 35, enemyId: 'enemy_dune_skimmer', count: 3, spacingTicks: 20,
                xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'spline', splineId: 's_curve_left' },
              { atTick: 50, enemyId: 'enemy_mirage_ace', count: 1, spacingTicks: 0,
                xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S4_HP,
                path: 'spline', splineId: 'uturn_center_right', minThreatRank: 1 },
              { atTick: 65, enemyId: 'enemy_dune_skimmer', count: 2, spacingTicks: 35,
                xFracBps: -1, xStepBps: 3_072, entryOffsetFx: 0, hpScaleBps: S4_HP,
                path: 'spline', splineId: 'rear_climb_left', coopOnly: true },
            ],
          },
          {
            weight: 1,
            events: [
              { atTick: 53, enemyId: 'enemy_red_blimp', count: 1, spacingTicks: 0,
                xFracBps: 7_000, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
              { atTick: 20, enemyId: 'enemy_dune_skimmer', count: 4, spacingTicks: 18,
                xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'spline', splineId: 'sweep_right_low' },
              { atTick: 45, enemyId: 'enemy_mirage_ace', count: 1, spacingTicks: 0,
                xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S4_HP,
                path: 'spline', splineId: 'dive_hook_right', minThreatRank: 1 },
              { atTick: 70, enemyId: 'enemy_dune_skimmer', count: 2, spacingTicks: 35,
                xFracBps: -1, xStepBps: 3_072, entryOffsetFx: 0, hpScaleBps: S4_HP,
                path: 'spline', splineId: 'rear_climb_right', coopOnly: true },
            ],
          },
        ],
      },
    },

    /* ---- seg4: Mesa Bastion & Dune Fortress Mini-Boss (1_320t) ---- */
    {
      kind: 'fixed_set_piece',
      index: 4,
      durationTicks: 1_320,
      scrollSpeedFx: SCROLL_BASE_FX,
      events: [
        { atTick: 35, enemyId: 'enemy_rocket_battery', count: 1, spacingTicks: 0,
          xFracBps: 2_400, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'scroll_ground' },
        // Mesa Bastion hangar (destructible landmark, east bank).
        { atTick: 80, enemyId: 'enemy_destructible_hangar', count: 1, spacingTicks: 0,
          xFracBps: 7_600, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'scroll_ground' },
        // Desert Convoy #2 -> 5-medal cache arc + 5 medals (supply exempt, east bank).
        { atTick: 150, enemyId: 'enemy_desert_convoy', count: 1, spacingTicks: 0,
          xFracBps: 7_400, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000,
          path: 'scroll_ground', guaranteedDrop: 'medal_cache' },
        // Armored Zeppelin -> guaranteed module crate (exempt).
        { atTick: 240, enemyId: 'enemy_retrofit_zeppelin', count: 1, spacingTicks: 0,
          xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 6_144, hpScaleBps: 10_000, path: 'hover_then_leave' },
        { atTick: 290, enemyId: 'enemy_dune_skimmer', count: 6, spacingTicks: 12,
          xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'spline', splineId: 'sweep_right_low' },
        { atTick: 340, enemyId: 'enemy_fuel_depot', count: 1, spacingTicks: 0,
          xFracBps: 2_300, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 390, enemyId: 'enemy_rocket_battery', count: 1, spacingTicks: 0,
          xFracBps: 7_500, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'scroll_ground' },
        { atTick: 470, enemyId: 'enemy_dune_skimmer', count: 4, spacingTicks: 18,
          xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'spline', splineId: 's_curve_left' },
        { atTick: 570, enemyId: 'enemy_desert_shutter_bunker', count: 1, spacingTicks: 0,
          xFracBps: 2_600, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'scroll_ground' },
        // S4 Elite Mini-Boss: Dune Fortress Gunship (1,760 HP, <= 12s par TTK).
        { atTick: 650, enemyId: 'enemy_heavy_gunship', count: 1, spacingTicks: 0,
          xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 6_144, hpScaleBps: 55_000,
          path: 'hover_then_leave', isMiniBoss: true, guaranteedDrop: 'medal_cache' },
        // Squadron 1: counter-clockwise barrel-loop aces (Squadron-Wipe -> medal cache).
        { atTick: 720, enemyId: 'enemy_mirage_ace', count: 2, spacingTicks: 40,
          xFracBps: -1, xStepBps: 3_072, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'spline', splineId: 'ace_loop_ccw',
          formationId: 1, formationBonusDrop: 'medal_cache' },
        // Squadron 2: dual mirror pincers (one formationId across both flanks -> medal cache).
        { atTick: 820, enemyId: 'enemy_dune_skimmer', count: 2, spacingTicks: 18,
          xFracBps: -1, xStepBps: -3_072, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'spline', splineId: 'pincer_left_to_right',
          formationId: 2, formationBonusDrop: 'medal_cache' },
        { atTick: 820, enemyId: 'enemy_dune_skimmer', count: 2, spacingTicks: 18,
          xFracBps: -1, xStepBps: 3_072, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'spline', splineId: 'pincer_right_to_left',
          formationId: 2, formationBonusDrop: 'medal_cache' },
        { atTick: 875, enemyId: 'enemy_dune_skimmer', count: 6, spacingTicks: 12,
          xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'spline', splineId: 'sweep_left_wave' },
        { atTick: 930, enemyId: 'enemy_rocket_battery', count: 1, spacingTicks: 0,
          xFracBps: 7_400, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'scroll_ground' },
        { atTick: 1_010, enemyId: 'enemy_desert_shutter_bunker', count: 1, spacingTicks: 0,
          xFracBps: 2_500, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'scroll_ground' },
        { atTick: 1_090, enemyId: 'enemy_mirage_ace', count: 2, spacingTicks: 40,
          xFracBps: -1, xStepBps: 3_072, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'spline', splineId: 'uturn_center_left' },
        { atTick: 1_190, enemyId: 'enemy_dune_skimmer', count: 4, spacingTicks: 16,
          xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'spline', splineId: 'dive_hook_right' },
      ],
    },

    /* ---- seg5: elastic transit III — Sandstorm Corridor (3 filler + 1 final) ---- */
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
                { atTick: 9, enemyId: 'enemy_dune_skimmer', count: 5, spacingTicks: 14,
                  xFracBps: -1, xStepBps: -2_048, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'spline', splineId: 'sweep_right_wave' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 13, enemyId: 'enemy_mirage_ace', count: 2, spacingTicks: 35,
                  xFracBps: -1, xStepBps: 3_072, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'spline', splineId: 'uturn_left_high' },
                { atTick: 30, enemyId: 'enemy_dune_skimmer', count: 3, spacingTicks: 20,
                  xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'spline', splineId: 's_curve_right' },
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
                { atTick: 8, enemyId: 'enemy_dune_skimmer', count: 4, spacingTicks: 15,
                  xFracBps: -1, xStepBps: -2_560, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'spline', splineId: 'pincer_dive_left' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 36, enemyId: 'enemy_missile_corvette', count: 2, spacingTicks: 50,
                  xFracBps: 3_000, xStepBps: 4_000, entryOffsetFx: 4_096, hpScaleBps: S4_HP, path: 'hover_then_leave' },
                { atTick: 30, enemyId: 'enemy_dune_skimmer', count: 3, spacingTicks: 18,
                  xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'spline', splineId: 'sweep_left_wave' },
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
                { atTick: 35, enemyId: 'enemy_heavy_gunship', count: 1, spacingTicks: 0,
                  xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 6_144, hpScaleBps: S4_HP, path: 'hover_then_leave' },
                // Mirror barrel loops: one ace clockwise, one counter-clockwise.
                { atTick: 30, enemyId: 'enemy_mirage_ace', count: 1, spacingTicks: 0,
                  xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'spline', splineId: 'ace_loop_cw' },
                { atTick: 30, enemyId: 'enemy_mirage_ace', count: 1, spacingTicks: 0,
                  xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'spline', splineId: 'ace_loop_ccw' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 12, enemyId: 'enemy_dune_skimmer', count: 5, spacingTicks: 14,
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
              { atTick: 20, enemyId: 'enemy_dune_skimmer', count: 4, spacingTicks: 18,
                xFracBps: -1, xStepBps: -2_560, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'spline', splineId: 'sweep_right_wave' },
              { atTick: 45, enemyId: 'enemy_mirage_ace', count: 1, spacingTicks: 0,
                xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S4_HP,
                path: 'spline', splineId: 'flank_entry_right', minThreatRank: 1 },
              { atTick: 65, enemyId: 'enemy_dune_skimmer', count: 2, spacingTicks: 35,
                xFracBps: -1, xStepBps: 3_072, entryOffsetFx: 0, hpScaleBps: S4_HP,
                path: 'spline', splineId: 'rear_climb_left', coopOnly: true },
            ],
          },
          {
            weight: 1,
            events: [
              { atTick: 53, enemyId: 'enemy_red_blimp', count: 1, spacingTicks: 0,
                xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
              { atTick: 20, enemyId: 'enemy_mirage_ace', count: 1, spacingTicks: 0,
                xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'spline', splineId: 'dive_hook_left' },
              { atTick: 35, enemyId: 'enemy_dune_skimmer', count: 3, spacingTicks: 20,
                xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'spline', splineId: 'pincer_dive_right' },
              { atTick: 70, enemyId: 'enemy_dune_skimmer', count: 2, spacingTicks: 35,
                xFracBps: -1, xStepBps: 3_072, entryOffsetFx: 0, hpScaleBps: S4_HP,
                path: 'spline', splineId: 'rear_climb_right', coopOnly: true },
            ],
          },
        ],
      },
    },

    /* ---- seg6: Dry Bastion Approach (1_200t, breather tail) ---- */
    {
      kind: 'fixed_set_piece',
      index: 6,
      durationTicks: 1_200,
      scrollSpeedFx: SCROLL_BASE_FX,
      isBreatherTail: true,
      events: [
        { atTick: 35, enemyId: 'enemy_desert_shutter_bunker', count: 1, spacingTicks: 0,
          xFracBps: 2_400, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'scroll_ground' },
        { atTick: 75, enemyId: 'enemy_desert_shutter_bunker', count: 1, spacingTicks: 0,
          xFracBps: 7_600, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'scroll_ground' },
        // Aerial Super Bomber gauntlet: top-entry cruise that parks for a 2 s broadside.
        { atTick: 136, enemyId: 'enemy_super_bomber', count: 1, spacingTicks: 0,
          xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'spline', splineId: 'bomber_pause_broadside' },
        { atTick: 150, enemyId: 'enemy_rocket_battery', count: 1, spacingTicks: 0,
          xFracBps: 2_800, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'scroll_ground' },
        { atTick: 210, enemyId: 'enemy_fuel_depot', count: 1, spacingTicks: 0,
          xFracBps: 7_800, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        // Squadron 1: twin figure-8 patrol aces (Squadron-Wipe -> medal cache).
        { atTick: 280, enemyId: 'enemy_mirage_ace', count: 2, spacingTicks: 40,
          xFracBps: -1, xStepBps: 3_072, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'spline', splineId: 'figure8_patrol_right',
          formationId: 1, formationBonusDrop: 'medal_cache' },
        { atTick: 325, enemyId: 'enemy_dune_skimmer', count: 6, spacingTicks: 12,
          xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'spline', splineId: 's_curve_left' },
        // Dune Bastion heavy landship (twin linked turrets on the painted sockets, east bank).
        { atTick: 370, enemyId: 'enemy_heavy_landship', count: 1, spacingTicks: 0,
          xFracBps: 7_400, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'scroll_ground',
          linkedTurrets: [{ offsetXFx: 0, offsetYFx: -3_840 }, { offsetXFx: 0, offsetYFx: 2_816 }] },
        { atTick: 440, enemyId: 'enemy_dune_skimmer', count: 4, spacingTicks: 18,
          xFracBps: -1, xStepBps: -2_560, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'spline', splineId: 'sweep_right_wave' },
        { atTick: 550, enemyId: 'enemy_desert_shutter_bunker', count: 1, spacingTicks: 0,
          xFracBps: 2_400, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'scroll_ground' },
        // Squadron 2: mirror dive-hook aces (one formationId -> medal cache).
        { atTick: 630, enemyId: 'enemy_mirage_ace', count: 1, spacingTicks: 0,
          xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'spline', splineId: 'dive_hook_left',
          formationId: 2, formationBonusDrop: 'medal_cache' },
        { atTick: 665, enemyId: 'enemy_mirage_ace', count: 1, spacingTicks: 0,
          xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'spline', splineId: 'dive_hook_right',
          formationId: 2, formationBonusDrop: 'medal_cache' },
        { atTick: 730, enemyId: 'enemy_rocket_battery', count: 1, spacingTicks: 0,
          xFracBps: 7_500, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'scroll_ground' },
        { atTick: 810, enemyId: 'enemy_dune_skimmer', count: 4, spacingTicks: 18,
          xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'spline', splineId: 'pincer_dive_right' },
        { atTick: 865, enemyId: 'enemy_dune_skimmer', count: 6, spacingTicks: 12,
          xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'spline', splineId: 'sweep_left_wave' },
        { atTick: 920, enemyId: 'enemy_desert_shutter_bunker', count: 1, spacingTicks: 0,
          xFracBps: 7_400, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'scroll_ground' },
        { atTick: 1_000, enemyId: 'enemy_mirage_ace', count: 2, spacingTicks: 40,
          xFracBps: -1, xStepBps: 3_072, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'spline', splineId: 'uturn_left_high' },
        { atTick: 1_090, enemyId: 'enemy_dune_skimmer', count: 3, spacingTicks: 18,
          xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'spline', splineId: 's_curve_right' },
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
