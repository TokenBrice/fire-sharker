// Fire Sharker — Sector 10 "Apex Overlord" stage script (Act V Finale, 1.38x HP).
//
// Elastic-Invariant Surface-Safe X-Corridors (LOCKED CONTRACT):
//   - seg 0..1 = upper-stratosphere twilight cloud sea ('cloud_abyss'): ZERO ground spawns!
//   - seg 2..5 = colossal flying Crimson Sovereign flagship 'deck' spanning x in [28, 242] px.
//     ALL S10 ground enemies (incl. heavy landships & destructible hangars) spawn strictly on seg 2 & seg 4
//     inside x in [48, 222] px (xFracBps 1_800..8_200), with atTick >= 65 on seg 2 and moveSpeedFx: 0.
//     Heavy landships & hangars stay inside the armored deck band xFracBps 2_400..7_600.
//   - seg 6..7 = 'cloud_abyss': ZERO ground spawns!
//   - Distinct rhythmic arc: 1_200 + 1_500 + 1_560 + 1_140 = 5_400t (90.0s).
//   - seg2 deck gauntlet: 3 heavy landships with linked turrets staggered across lanes + citadel flak turrets.
//   - seg4 elite: paired escort Sky Frigate pincer staggered (@ t=620 x=2_600 & t=780 x=7_400, 48_000 bps each).
//   - Armored Zeppelin on seg 4 drops medal_cache (final stage: no Refit interruption; boss goes straight to Victory).
//   - Bomb Depot on seg 2 flagship deck (even sector).
import { SCROLL_BASE_FX, SCROLL_ELASTIC_MAX_FX, TERRAIN_TILE_FX } from '../../sim/constants';
import type { SectorDef } from '../types';

const S10_HP = 13_800; // 1.38x combat HP (plateau-aware Act V finale; exempt: supply/P/Zeppelin)

const LANDSHIP_TURRETS = [
  { offsetXFx: 0, offsetYFx: -3_840 },
  { offsetXFx: 0, offsetYFx: 2_816 },
] as const;

export const SECTOR_10: SectorDef = {
  id: 'sec_10_apex_overlord',
  index: 9,
  actIndex: 5,
  trackId: 'bgm_sector10',
  bossTrackId: 'bgm_boss_sovereign',
  techTier: 5,
  bossId: 'boss_s10_crimson_sovereign',
  /** 10-sector locked stage boss HP multiplier -> 21,216 HP effective Refit boss HP (monotonic S1 -> S10). */
  bossHpMultBps: 6_800,
  clearNoHitBonusScore: 15,
  clearXpReward: 400,
  segments: [
    /* ---- seg0: Stratosphere Interception (1_200t, 'cloud_abyss', ZERO ground spawns) ---- */
    {
      kind: 'fixed_set_piece',
      index: 0,
      durationTicks: 1_200,
      scrollSpeedFx: SCROLL_BASE_FX,
      events: [
        { atTick: 36, enemyId: 'enemy_missile_corvette', count: 3, spacingTicks: 34,
          xFracBps: 2_400, xStepBps: 2_600, entryOffsetFx: 4_096, hpScaleBps: S10_HP, path: 'hover_then_leave' },
        // Squadron 1: high U-turn vanguard (Squadron-Wipe -> medal cache).
        { atTick: 102, enemyId: 'enemy_flank_interceptor', count: 6, spacingTicks: 16,
          xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S10_HP, path: 'spline', splineId: 'uturn_left_high',
          formationId: 1, formationBonusDrop: 'medal_cache' },
        { atTick: 148, enemyId: 'enemy_aegis_ace', count: 2, spacingTicks: 34,
          xFracBps: -1, xStepBps: -2_560, entryOffsetFx: 0, hpScaleBps: S10_HP, path: 'spline', splineId: 'pincer_dive_right',
          coopOnly: true },
        { atTick: 196, enemyId: 'enemy_super_bomber', count: 1, spacingTicks: 0,
          xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S10_HP, path: 'spline', splineId: 'bomber_pause_broadside' },
        { atTick: 230, enemyId: 'enemy_missile_corvette', count: 2, spacingTicks: 38,
          xFracBps: 3_000, xStepBps: 4_000, entryOffsetFx: 4_096, hpScaleBps: S10_HP, path: 'hover_then_leave' },
        { atTick: 274, enemyId: 'enemy_citadel_rail_drone', count: 1, spacingTicks: 0,
          xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S10_HP, path: 'spline', splineId: 'flank_entry_left' },
        // Red Blimp #1 -> guaranteed Power pickup.
        { atTick: 342, enemyId: 'enemy_red_blimp', count: 1, spacingTicks: 0,
          xFracBps: 6_800, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
        { atTick: 392, enemyId: 'enemy_heavy_gunship', count: 2, spacingTicks: 54,
          xFracBps: 2_800, xStepBps: 4_400, entryOffsetFx: 6_144, hpScaleBps: S10_HP, path: 'hover_then_leave' },
        // Squadron 2: counter-crossing pincer sweep (Squadron-Wipe -> medal cache).
        { atTick: 486, enemyId: 'enemy_aegis_ace', count: 3, spacingTicks: 18,
          xFracBps: -1, xStepBps: -2_560, entryOffsetFx: 0, hpScaleBps: S10_HP, path: 'spline', splineId: 'pincer_left_to_right',
          formationId: 2, formationBonusDrop: 'medal_cache' },
        { atTick: 486, enemyId: 'enemy_aegis_ace', count: 3, spacingTicks: 18,
          xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S10_HP, path: 'spline', splineId: 'pincer_right_to_left',
          formationId: 2, formationBonusDrop: 'medal_cache' },
        { atTick: 584, enemyId: 'enemy_slag_minelayer', count: 3, spacingTicks: 36,
          xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S10_HP, path: 'spline', splineId: 'figure8_patrol_left' },
        { atTick: 668, enemyId: 'enemy_missile_corvette', count: 3, spacingTicks: 34,
          xFracBps: 2_400, xStepBps: 2_600, entryOffsetFx: 4_096, hpScaleBps: S10_HP, path: 'hover_then_leave' },
        { atTick: 768, enemyId: 'enemy_flank_interceptor', count: 6, spacingTicks: 16,
          xFracBps: -1, xStepBps: -2_048, entryOffsetFx: 0, hpScaleBps: S10_HP, path: 'spline', splineId: 'sweep_right_low' },
        { atTick: 874, enemyId: 'enemy_super_bomber', count: 1, spacingTicks: 0,
          xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S10_HP, path: 'spline', splineId: 'bomber_cruise_sweep' },
        { atTick: 944, enemyId: 'enemy_heavy_gunship', count: 2, spacingTicks: 48,
          xFracBps: 3_000, xStepBps: 4_000, entryOffsetFx: 6_144, hpScaleBps: S10_HP, path: 'hover_then_leave' },
        // Squadron 3: clockwise barrel loops (Squadron-Wipe -> medal cache).
        { atTick: 1_016, enemyId: 'enemy_aegis_ace', count: 4, spacingTicks: 18,
          xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S10_HP, path: 'spline', splineId: 'ace_loop_cw',
          formationId: 3, formationBonusDrop: 'medal_cache' },
        { atTick: 1_108, enemyId: 'enemy_slag_minelayer', count: 3, spacingTicks: 32,
          xFracBps: -1, xStepBps: -2_048, entryOffsetFx: 0, hpScaleBps: S10_HP, path: 'spline', splineId: 'rear_climb_right' },
      ],
    },

    /* ---- seg1: elastic transit I — Sovereign Cloud Break (3 filler + 1 final, air only) ---- */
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
                { atTick: 36, enemyId: 'enemy_missile_corvette', count: 2, spacingTicks: 36,
                  xFracBps: 2_800, xStepBps: 4_400, entryOffsetFx: 4_096, hpScaleBps: S10_HP, path: 'hover_then_leave' },
                { atTick: 16, enemyId: 'enemy_flank_interceptor', count: 5, spacingTicks: 16,
                  xFracBps: -1, xStepBps: -2_048, entryOffsetFx: 0, hpScaleBps: S10_HP, path: 'spline', splineId: 'sweep_left_low' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 28, enemyId: 'enemy_slag_minelayer', count: 2, spacingTicks: 40,
                  xFracBps: -1, xStepBps: -2_560, entryOffsetFx: 0, hpScaleBps: S10_HP, path: 'spline', splineId: 'flank_entry_left' },
                { atTick: 48, enemyId: 'enemy_heavy_gunship', count: 2, spacingTicks: 42,
                  xFracBps: 3_200, xStepBps: 3_600, entryOffsetFx: 6_144, hpScaleBps: S10_HP, path: 'hover_then_leave' },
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
                  xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S10_HP, path: 'spline', splineId: 'bomber_cruise_sweep' },
                { atTick: 16, enemyId: 'enemy_flank_interceptor', count: 5, spacingTicks: 16,
                  xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S10_HP, path: 'spline', splineId: 'dive_hook_right' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 16, enemyId: 'enemy_aegis_ace', count: 4, spacingTicks: 18,
                  xFracBps: -1, xStepBps: -2_048, entryOffsetFx: 0, hpScaleBps: S10_HP, path: 'spline', splineId: 'carrier_launch_right' },
                { atTick: 44, enemyId: 'enemy_missile_corvette', count: 2, spacingTicks: 34,
                  xFracBps: 3_200, xStepBps: 3_600, entryOffsetFx: 4_096, hpScaleBps: S10_HP, path: 'hover_then_leave' },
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
                { atTick: 28, enemyId: 'enemy_citadel_rail_drone', count: 1, spacingTicks: 0,
                  xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S10_HP, path: 'spline', splineId: 'figure8_patrol_right' },
                { atTick: 16, enemyId: 'enemy_flank_interceptor', count: 5, spacingTicks: 16,
                  xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S10_HP, path: 'spline', splineId: 'uturn_center_left' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 42, enemyId: 'enemy_heavy_gunship', count: 2, spacingTicks: 46,
                  xFracBps: 3_000, xStepBps: 4_000, entryOffsetFx: 6_144, hpScaleBps: S10_HP, path: 'hover_then_leave' },
                { atTick: 16, enemyId: 'enemy_aegis_ace', count: 4, spacingTicks: 18,
                  xFracBps: -1, xStepBps: -2_048, entryOffsetFx: 0, hpScaleBps: S10_HP, path: 'spline', splineId: 's_curve_right' },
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
                xFracBps: 3_200, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
              { atTick: 16, enemyId: 'enemy_flank_interceptor', count: 4, spacingTicks: 16,
                xFracBps: -1, xStepBps: -2_048, entryOffsetFx: 0, hpScaleBps: S10_HP, path: 'spline', splineId: 'pincer_right_to_left' },
              { atTick: 46, enemyId: 'enemy_missile_corvette', count: 2, spacingTicks: 34,
                xFracBps: 5_800, xStepBps: 1_800, entryOffsetFx: 4_096, hpScaleBps: S10_HP, path: 'hover_then_leave' },
              { atTick: 68, enemyId: 'enemy_aegis_ace', count: 2, spacingTicks: 34,
                xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S10_HP, path: 'spline', splineId: 'rear_climb_left', coopOnly: true },
            ],
          },
          {
            weight: 1,
            events: [
              { atTick: 53, enemyId: 'enemy_red_blimp', count: 1, spacingTicks: 0,
                xFracBps: 6_800, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
              { atTick: 16, enemyId: 'enemy_flank_interceptor', count: 4, spacingTicks: 16,
                xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S10_HP, path: 'spline', splineId: 's_curve_right' },
              { atTick: 28, enemyId: 'enemy_slag_minelayer', count: 2, spacingTicks: 38,
                xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S10_HP, path: 'spline', splineId: 'flank_entry_left' },
              { atTick: 68, enemyId: 'enemy_aegis_ace', count: 2, spacingTicks: 34,
                xFracBps: -1, xStepBps: -2_560, entryOffsetFx: 0, hpScaleBps: S10_HP, path: 'spline', splineId: 'flank_entry_right', coopOnly: true },
            ],
          },
        ],
      },
    },

    /* ---- seg2: Sovereign Fore Deck — 3-Landship Gauntlet (1_500t, air <= 45t, ground >= 65t & x in [48, 222] px) ---- */
    {
      kind: 'fixed_set_piece',
      index: 2,
      durationTicks: 1_500,
      scrollSpeedFx: SCROLL_BASE_FX,
      events: [
        { atTick: 36, enemyId: 'enemy_missile_corvette', count: 3, spacingTicks: 34,
          xFracBps: 2_600, xStepBps: 2_400, entryOffsetFx: 4_096, hpScaleBps: S10_HP, path: 'hover_then_leave' },
        { atTick: 82, enemyId: 'enemy_citadel_flak_turret', count: 2, spacingTicks: 46,
          xFracBps: 2_400, xStepBps: 5_200, entryOffsetFx: 0, hpScaleBps: S10_HP, path: 'scroll_ground' },
        { atTick: 158, enemyId: 'enemy_heavy_gunship', count: 1, spacingTicks: 0,
          xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 6_144, hpScaleBps: 10_000,
          path: 'hover_then_leave', guaranteedDrop: 'medal_cache' },
        // Deck Gauntlet Landship #1 (west lane, twin linked turrets).
        { atTick: 224, enemyId: 'enemy_heavy_landship', count: 1, spacingTicks: 0,
          xFracBps: 2_800, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S10_HP, path: 'scroll_ground',
          linkedTurrets: LANDSHIP_TURRETS },
        { atTick: 274, enemyId: 'enemy_fuel_depot', count: 1, spacingTicks: 0,
          xFracBps: 7_400, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        // Squadron 1: dive-hook interception (Squadron-Wipe -> medal cache).
        { atTick: 326, enemyId: 'enemy_flank_interceptor', count: 6, spacingTicks: 16,
          xFracBps: -1, xStepBps: -2_048, entryOffsetFx: 0, hpScaleBps: S10_HP, path: 'spline', splineId: 'dive_hook_left',
          formationId: 1, formationBonusDrop: 'medal_cache' },
        { atTick: 424, enemyId: 'enemy_shutter_bunker', count: 3, spacingTicks: 38,
          xFracBps: 2_400, xStepBps: 2_600, entryOffsetFx: 0, hpScaleBps: S10_HP, path: 'scroll_ground' },
        { atTick: 492, enemyId: 'enemy_bomb_depot', count: 1, spacingTicks: 0,
          xFracBps: 7_600, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 544, enemyId: 'enemy_slag_minelayer', count: 2, spacingTicks: 42,
          xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S10_HP, path: 'spline', splineId: 'rear_climb_left' },
        { atTick: 604, enemyId: 'enemy_fuel_depot', count: 1, spacingTicks: 0,
          xFracBps: 2_400, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        // Deck Gauntlet Landship #2 (east lane, twin linked turrets).
        { atTick: 658, enemyId: 'enemy_heavy_landship', count: 1, spacingTicks: 0,
          xFracBps: 7_200, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S10_HP, path: 'scroll_ground',
          linkedTurrets: LANDSHIP_TURRETS },
        { atTick: 696, enemyId: 'enemy_aegis_ace', count: 2, spacingTicks: 26,
          xFracBps: -1, xStepBps: -3_072, entryOffsetFx: 0, hpScaleBps: S10_HP,
          path: 'spline', splineId: 'rear_climb_left', minThreatRank: 1 },
        { atTick: 734, enemyId: 'enemy_rocket_battery', count: 3, spacingTicks: 38,
          xFracBps: 2_400, xStepBps: 2_600, entryOffsetFx: 0, hpScaleBps: S10_HP, path: 'scroll_ground' },
        { atTick: 828, enemyId: 'enemy_super_bomber', count: 1, spacingTicks: 0,
          xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S10_HP, path: 'spline', splineId: 'bomber_pause_broadside' },
        { atTick: 860, enemyId: 'enemy_destructible_hangar', count: 3, spacingTicks: 38,
          xFracBps: 2_600, xStepBps: 2_400, entryOffsetFx: 0, hpScaleBps: S10_HP, path: 'scroll_ground' },
        // Squadron 2: carrier launch strike (Squadron-Wipe -> medal cache).
        { atTick: 912, enemyId: 'enemy_aegis_ace', count: 4, spacingTicks: 18,
          xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S10_HP, path: 'spline', splineId: 'carrier_launch_right',
          formationId: 2, formationBonusDrop: 'medal_cache' },
        { atTick: 1_002, enemyId: 'enemy_citadel_flak_turret', count: 2, spacingTicks: 44,
          xFracBps: 2_400, xStepBps: 5_200, entryOffsetFx: 0, hpScaleBps: S10_HP, path: 'scroll_ground' },
        // Deck Gauntlet Landship #3 (center spine, twin linked turrets).
        { atTick: 1_088, enemyId: 'enemy_heavy_landship', count: 1, spacingTicks: 0,
          xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S10_HP, path: 'scroll_ground',
          linkedTurrets: LANDSHIP_TURRETS },
        { atTick: 1_168, enemyId: 'enemy_destructible_hangar', count: 3, spacingTicks: 38,
          xFracBps: 2_600, xStepBps: 2_400, entryOffsetFx: 0, hpScaleBps: S10_HP, path: 'scroll_ground' },
        { atTick: 1_232, enemyId: 'enemy_missile_corvette', count: 3, spacingTicks: 34,
          xFracBps: 2_400, xStepBps: 2_600, entryOffsetFx: 4_096, hpScaleBps: S10_HP, path: 'hover_then_leave' },
        { atTick: 1_316, enemyId: 'enemy_flank_interceptor', count: 6, spacingTicks: 16,
          xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S10_HP, path: 'spline', splineId: 's_curve_left' },
        { atTick: 1_412, enemyId: 'enemy_shutter_bunker', count: 3, spacingTicks: 34,
          xFracBps: 2_400, xStepBps: 2_600, entryOffsetFx: 0, hpScaleBps: S10_HP, path: 'scroll_ground' },
      ],
    },

    /* ---- seg3: elastic transit II — Flagship Superstructure (3 filler + 1 final, air only) ---- */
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
                { atTick: 16, enemyId: 'enemy_flank_interceptor', count: 5, spacingTicks: 16,
                  xFracBps: -1, xStepBps: -2_048, entryOffsetFx: 0, hpScaleBps: S10_HP, path: 'spline', splineId: 'sweep_right_low' },
                { atTick: 48, enemyId: 'enemy_missile_corvette', count: 2, spacingTicks: 34,
                  xFracBps: 2_800, xStepBps: 4_400, entryOffsetFx: 4_096, hpScaleBps: S10_HP, path: 'hover_then_leave' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 28, enemyId: 'enemy_slag_minelayer', count: 2, spacingTicks: 38,
                  xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S10_HP, path: 'spline', splineId: 'rear_climb_left' },
                { atTick: 16, enemyId: 'enemy_aegis_ace', count: 4, spacingTicks: 18,
                  xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S10_HP, path: 'spline', splineId: 'uturn_left_high' },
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
                { atTick: 52, enemyId: 'enemy_heavy_gunship', count: 2, spacingTicks: 44,
                  xFracBps: 3_200, xStepBps: 3_600, entryOffsetFx: 6_144, hpScaleBps: S10_HP, path: 'hover_then_leave' },
                { atTick: 16, enemyId: 'enemy_flank_interceptor', count: 5, spacingTicks: 16,
                  xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S10_HP, path: 'spline', splineId: 'pincer_dive_right' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 114, enemyId: 'enemy_super_bomber', count: 1, spacingTicks: 0,
                  xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S10_HP, path: 'spline', splineId: 'bomber_cruise_sweep' },
                { atTick: 16, enemyId: 'enemy_flank_interceptor', count: 5, spacingTicks: 16,
                  xFracBps: -1, xStepBps: -2_048, entryOffsetFx: 0, hpScaleBps: S10_HP, path: 'spline', splineId: 's_curve_left' },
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
                { atTick: 28, enemyId: 'enemy_slag_minelayer', count: 2, spacingTicks: 38,
                  xFracBps: -1, xStepBps: -2_560, entryOffsetFx: 0, hpScaleBps: S10_HP, path: 'spline', splineId: 'flank_entry_left' },
                { atTick: 48, enemyId: 'enemy_missile_corvette', count: 2, spacingTicks: 34,
                  xFracBps: 3_000, xStepBps: 4_000, entryOffsetFx: 4_096, hpScaleBps: S10_HP, path: 'hover_then_leave' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 118, enemyId: 'enemy_sky_frigate', count: 1, spacingTicks: 0,
                  xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S10_HP, path: 'spline', splineId: 'carrier_launch_left' },
                { atTick: 16, enemyId: 'enemy_aegis_ace', count: 4, spacingTicks: 18,
                  xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S10_HP, path: 'spline', splineId: 'ace_loop_ccw' },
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
                xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S10_HP, path: 'spline', splineId: 'flank_entry_right' },
              { atTick: 16, enemyId: 'enemy_flank_interceptor', count: 4, spacingTicks: 16,
                xFracBps: -1, xStepBps: -2_048, entryOffsetFx: 0, hpScaleBps: S10_HP, path: 'spline', splineId: 'sweep_left_wave' },
              { atTick: 52, enemyId: 'enemy_aegis_ace', count: 1, spacingTicks: 0,
                xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S10_HP,
                path: 'spline', splineId: 'uturn_center_right', minThreatRank: 2 },
              { atTick: 68, enemyId: 'enemy_aegis_ace', count: 2, spacingTicks: 34,
                xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S10_HP,
                path: 'spline', splineId: 'rear_climb_right', coopOnly: true },
            ],
          },
          {
            weight: 1,
            events: [
              { atTick: 53, enemyId: 'enemy_red_blimp', count: 1, spacingTicks: 0,
                xFracBps: 7_000, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
              { atTick: 16, enemyId: 'enemy_flank_interceptor', count: 4, spacingTicks: 16,
                xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S10_HP, path: 'spline', splineId: 'dive_hook_left' },
              { atTick: 46, enemyId: 'enemy_citadel_rail_drone', count: 1, spacingTicks: 0,
                xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S10_HP,
                path: 'spline', splineId: 'rear_climb_left', minThreatRank: 2 },
              { atTick: 68, enemyId: 'enemy_aegis_ace', count: 2, spacingTicks: 34,
                xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S10_HP,
                path: 'spline', splineId: 'flank_entry_left', coopOnly: true },
            ],
          },
        ],
      },
    },

    /* ---- seg4: Sovereign Command Deck & Paired Escort Frigate Pincer (1_560t) ---- */
    {
      kind: 'fixed_set_piece',
      index: 4,
      durationTicks: 1_560,
      scrollSpeedFx: SCROLL_BASE_FX,
      events: [
        { atTick: 32, enemyId: 'enemy_shutter_bunker', count: 3, spacingTicks: 36,
          xFracBps: 2_400, xStepBps: 2_600, entryOffsetFx: 0, hpScaleBps: S10_HP, path: 'scroll_ground' },
        { atTick: 104, enemyId: 'enemy_destructible_hangar', count: 3, spacingTicks: 38,
          xFracBps: 2_600, xStepBps: 2_400, entryOffsetFx: 0, hpScaleBps: S10_HP, path: 'scroll_ground' },
        { atTick: 168, enemyId: 'enemy_fuel_depot', count: 1, spacingTicks: 0,
          xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000,
          path: 'scroll_ground', guaranteedDrop: 'medal_cache' },
        // Armored Zeppelin -> medal cache (final stage: no Refit interruption; exempt).
        { atTick: 238, enemyId: 'enemy_retrofit_zeppelin', count: 1, spacingTicks: 0,
          xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 6_144, hpScaleBps: 10_000, path: 'hover_then_leave',
          guaranteedDrop: 'medal_cache' },
        { atTick: 298, enemyId: 'enemy_missile_corvette', count: 3, spacingTicks: 34,
          xFracBps: 2_400, xStepBps: 2_600, entryOffsetFx: 4_096, hpScaleBps: S10_HP, path: 'hover_then_leave' },
        { atTick: 378, enemyId: 'enemy_fuel_depot', count: 1, spacingTicks: 0,
          xFracBps: 7_200, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 428, enemyId: 'enemy_rocket_battery', count: 3, spacingTicks: 38,
          xFracBps: 2_400, xStepBps: 2_600, entryOffsetFx: 0, hpScaleBps: S10_HP, path: 'scroll_ground' },
        // Squadron 1: high U-turn strike (Squadron-Wipe -> medal cache).
        { atTick: 512, enemyId: 'enemy_flank_interceptor', count: 6, spacingTicks: 16,
          xFracBps: -1, xStepBps: -2_048, entryOffsetFx: 0, hpScaleBps: S10_HP, path: 'spline', splineId: 'uturn_right_high',
          formationId: 1, formationBonusDrop: 'medal_cache' },
        // S10 Elite Mini-Boss Pair: staggered Escort Sky Frigate pincer (@ t=620 x=2_600 & t=780 x=7_400, 48_000 bps each).
        { atTick: 620, enemyId: 'enemy_sky_frigate', count: 1, spacingTicks: 0,
          xFracBps: 2_600, xStepBps: 0, entryOffsetFx: 6_144, hpScaleBps: 48_000,
          path: 'hover_then_leave', isMiniBoss: true, guaranteedDrop: 'medal_cache' },
        { atTick: 700, enemyId: 'enemy_shutter_bunker', count: 2, spacingTicks: 40,
          xFracBps: 3_600, xStepBps: 2_800, entryOffsetFx: 0, hpScaleBps: S10_HP, path: 'scroll_ground' },
        { atTick: 780, enemyId: 'enemy_sky_frigate', count: 1, spacingTicks: 0,
          xFracBps: 7_400, xStepBps: 0, entryOffsetFx: 6_144, hpScaleBps: 48_000,
          path: 'hover_then_leave', isMiniBoss: true, guaranteedDrop: 'medal_cache' },
        { atTick: 868, enemyId: 'enemy_slag_minelayer', count: 2, spacingTicks: 42,
          xFracBps: -1, xStepBps: -2_560, entryOffsetFx: 0, hpScaleBps: S10_HP, path: 'spline', splineId: 'flank_entry_left' },
        // Squadron 2: mirror barrel loops (Squadron-Wipe -> medal cache).
        { atTick: 946, enemyId: 'enemy_aegis_ace', count: 3, spacingTicks: 18,
          xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S10_HP, path: 'spline', splineId: 'ace_loop_cw',
          formationId: 2, formationBonusDrop: 'medal_cache' },
        { atTick: 946, enemyId: 'enemy_aegis_ace', count: 3, spacingTicks: 18,
          xFracBps: -1, xStepBps: -2_560, entryOffsetFx: 0, hpScaleBps: S10_HP, path: 'spline', splineId: 'ace_loop_ccw',
          formationId: 2, formationBonusDrop: 'medal_cache' },
        { atTick: 1_046, enemyId: 'enemy_heavy_landship', count: 1, spacingTicks: 0,
          xFracBps: 7_000, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S10_HP, path: 'scroll_ground',
          linkedTurrets: LANDSHIP_TURRETS },
        { atTick: 1_088, enemyId: 'enemy_rocket_battery', count: 3, spacingTicks: 38,
          xFracBps: 2_400, xStepBps: 2_600, entryOffsetFx: 0, hpScaleBps: S10_HP, path: 'scroll_ground' },
        { atTick: 1_168, enemyId: 'enemy_heavy_crawler', count: 3, spacingTicks: 38,
          xFracBps: 2_400, xStepBps: 2_600, entryOffsetFx: 0, hpScaleBps: S10_HP, path: 'scroll_ground' },
        { atTick: 1_244, enemyId: 'enemy_super_bomber', count: 1, spacingTicks: 0,
          xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S10_HP, path: 'spline', splineId: 'bomber_cruise_sweep' },
        // Squadron 3: low right sweep (Squadron-Wipe -> medal cache).
        { atTick: 1_306, enemyId: 'enemy_flank_interceptor', count: 6, spacingTicks: 16,
          xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S10_HP, path: 'spline', splineId: 'sweep_left_low',
          formationId: 3, formationBonusDrop: 'medal_cache' },
        { atTick: 1_396, enemyId: 'enemy_heavy_gunship', count: 2, spacingTicks: 46,
          xFracBps: 3_000, xStepBps: 4_000, entryOffsetFx: 6_144, hpScaleBps: S10_HP, path: 'hover_then_leave' },
        { atTick: 1_468, enemyId: 'enemy_citadel_flak_turret', count: 2, spacingTicks: 44,
          xFracBps: 2_800, xStepBps: 4_400, entryOffsetFx: 0, hpScaleBps: S10_HP, path: 'scroll_ground' },
      ],
    },

    /* ---- seg5: elastic transit III — Aft Flagship Breakaway (3 filler + 1 final, air only) ---- */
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
                { atTick: 16, enemyId: 'enemy_flank_interceptor', count: 5, spacingTicks: 16,
                  xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S10_HP, path: 'spline', splineId: 's_curve_right' },
                { atTick: 48, enemyId: 'enemy_missile_corvette', count: 2, spacingTicks: 34,
                  xFracBps: 3_000, xStepBps: 4_000, entryOffsetFx: 4_096, hpScaleBps: S10_HP, path: 'hover_then_leave' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 28, enemyId: 'enemy_slag_minelayer', count: 2, spacingTicks: 38,
                  xFracBps: -1, xStepBps: -2_560, entryOffsetFx: 0, hpScaleBps: S10_HP, path: 'spline', splineId: 'rear_climb_left' },
                { atTick: 16, enemyId: 'enemy_aegis_ace', count: 4, spacingTicks: 18,
                  xFracBps: -1, xStepBps: -2_048, entryOffsetFx: 0, hpScaleBps: S10_HP, path: 'spline', splineId: 'uturn_center_right' },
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
                  xFracBps: 6_400, xStepBps: 0, entryOffsetFx: 6_144, hpScaleBps: S10_HP, path: 'hover_then_leave' },
                { atTick: 16, enemyId: 'enemy_flank_interceptor', count: 5, spacingTicks: 16,
                  xFracBps: -1, xStepBps: -2_048, entryOffsetFx: 0, hpScaleBps: S10_HP, path: 'spline', splineId: 'sweep_left_wave' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 136, enemyId: 'enemy_super_bomber', count: 1, spacingTicks: 0,
                  xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S10_HP, path: 'spline', splineId: 'bomber_pause_broadside' },
                { atTick: 16, enemyId: 'enemy_flank_interceptor', count: 5, spacingTicks: 16,
                  xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S10_HP, path: 'spline', splineId: 'pincer_dive_right' },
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
                { atTick: 52, enemyId: 'enemy_heavy_gunship', count: 2, spacingTicks: 42,
                  xFracBps: 2_800, xStepBps: 4_400, entryOffsetFx: 6_144, hpScaleBps: S10_HP, path: 'hover_then_leave' },
                { atTick: 28, enemyId: 'enemy_slag_minelayer', count: 2, spacingTicks: 38,
                  xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S10_HP, path: 'spline', splineId: 'flank_entry_right' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 16, enemyId: 'enemy_aegis_ace', count: 4, spacingTicks: 18,
                  xFracBps: -1, xStepBps: -2_048, entryOffsetFx: 0, hpScaleBps: S10_HP, path: 'spline', splineId: 'sweep_right_low' },
                { atTick: 48, enemyId: 'enemy_missile_corvette', count: 2, spacingTicks: 34,
                  xFracBps: 3_200, xStepBps: 3_600, entryOffsetFx: 4_096, hpScaleBps: S10_HP, path: 'hover_then_leave' },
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
              // Red Blimp #4 -> guaranteed Power pickup before Crimson Sovereign.
              { atTick: 53, enemyId: 'enemy_red_blimp', count: 1, spacingTicks: 0,
                xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
              { atTick: 16, enemyId: 'enemy_flank_interceptor', count: 4, spacingTicks: 16,
                xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S10_HP, path: 'spline', splineId: 'sweep_left_wave' },
              { atTick: 46, enemyId: 'enemy_citadel_rail_drone', count: 1, spacingTicks: 0,
                xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S10_HP,
                path: 'spline', splineId: 'flank_entry_left', minThreatRank: 1 },
              { atTick: 68, enemyId: 'enemy_aegis_ace', count: 2, spacingTicks: 34,
                xFracBps: -1, xStepBps: -2_560, entryOffsetFx: 0, hpScaleBps: S10_HP,
                path: 'spline', splineId: 'rear_climb_right', coopOnly: true },
            ],
          },
          {
            weight: 1,
            events: [
              { atTick: 53, enemyId: 'enemy_red_blimp', count: 1, spacingTicks: 0,
                xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
              { atTick: 28, enemyId: 'enemy_slag_minelayer', count: 1, spacingTicks: 0,
                xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S10_HP, path: 'spline', splineId: 'figure8_patrol_right' },
              { atTick: 16, enemyId: 'enemy_flank_interceptor', count: 4, spacingTicks: 16,
                xFracBps: -1, xStepBps: -2_048, entryOffsetFx: 0, hpScaleBps: S10_HP, path: 'spline', splineId: 's_curve_right' },
              { atTick: 68, enemyId: 'enemy_aegis_ace', count: 2, spacingTicks: 34,
                xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S10_HP,
                path: 'spline', splineId: 'rear_climb_left', coopOnly: true },
            ],
          },
        ],
      },
    },

    /* ---- seg6: Stratosphere Zenith Approach (1_140t, 'cloud_abyss', ZERO ground spawns, breather tail) ---- */
    {
      kind: 'fixed_set_piece',
      index: 6,
      durationTicks: 1_140,
      scrollSpeedFx: SCROLL_BASE_FX,
      isBreatherTail: true,
      events: [
        { atTick: 36, enemyId: 'enemy_heavy_gunship', count: 2, spacingTicks: 48,
          xFracBps: 2_800, xStepBps: 4_400, entryOffsetFx: 6_144, hpScaleBps: S10_HP, path: 'hover_then_leave' },
        { atTick: 128, enemyId: 'enemy_slag_minelayer', count: 2, spacingTicks: 40,
          xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S10_HP, path: 'spline', splineId: 'flank_entry_right' },
        { atTick: 172, enemyId: 'enemy_missile_corvette', count: 3, spacingTicks: 34,
          xFracBps: 2_400, xStepBps: 2_600, entryOffsetFx: 4_096, hpScaleBps: S10_HP, path: 'hover_then_leave' },
        // Squadron 1: high U-turn vanguard (Squadron-Wipe -> medal cache).
        { atTick: 236, enemyId: 'enemy_flank_interceptor', count: 6, spacingTicks: 16,
          xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S10_HP, path: 'spline', splineId: 'uturn_left_high',
          formationId: 1, formationBonusDrop: 'medal_cache' },
        { atTick: 326, enemyId: 'enemy_super_bomber', count: 1, spacingTicks: 0,
          xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S10_HP, path: 'spline', splineId: 'bomber_cruise_sweep' },
        // Genuine mid-gauntlet breather: single supply escort frigate instead of a dense double-pincer spike.
        { atTick: 420, enemyId: 'enemy_sky_frigate', count: 1, spacingTicks: 0,
          xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 6_144, hpScaleBps: 10_000,
          path: 'hover_then_leave', guaranteedDrop: 'medal_cache' },
        { atTick: 518, enemyId: 'enemy_missile_corvette', count: 3, spacingTicks: 34,
          xFracBps: 2_400, xStepBps: 2_600, entryOffsetFx: 4_096, hpScaleBps: S10_HP, path: 'hover_then_leave' },
        // Squadron 2: carrier launch strike (Squadron-Wipe -> medal cache).
        { atTick: 632, enemyId: 'enemy_aegis_ace', count: 4, spacingTicks: 18,
          xFracBps: -1, xStepBps: -2_048, entryOffsetFx: 0, hpScaleBps: S10_HP, path: 'spline', splineId: 'carrier_launch_left',
          formationId: 2, formationBonusDrop: 'medal_cache' },
        { atTick: 736, enemyId: 'enemy_slag_minelayer', count: 2, spacingTicks: 40,
          xFracBps: -1, xStepBps: -2_560, entryOffsetFx: 0, hpScaleBps: S10_HP, path: 'spline', splineId: 'figure8_patrol_left' },
        { atTick: 832, enemyId: 'enemy_super_bomber', count: 1, spacingTicks: 0,
          xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S10_HP, path: 'spline', splineId: 'bomber_pause_broadside' },
        // Squadron 3: final honor guard dive-hooks (Squadron-Wipe -> medal cache).
        { atTick: 912, enemyId: 'enemy_flank_interceptor', count: 3, spacingTicks: 18,
          xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S10_HP, path: 'spline', splineId: 'dive_hook_left',
          formationId: 3, formationBonusDrop: 'medal_cache' },
        { atTick: 912, enemyId: 'enemy_flank_interceptor', count: 3, spacingTicks: 18,
          xFracBps: -1, xStepBps: -2_560, entryOffsetFx: 0, hpScaleBps: S10_HP, path: 'spline', splineId: 'dive_hook_right',
          formationId: 3, formationBonusDrop: 'medal_cache' },
        { atTick: 1_016, enemyId: 'enemy_heavy_gunship', count: 2, spacingTicks: 44,
          xFracBps: 3_000, xStepBps: 4_000, entryOffsetFx: 6_144, hpScaleBps: S10_HP, path: 'hover_then_leave' },
      ],
    },

    /* ---- seg7: Final Boss Warning -> Crimson Sovereign ('cloud_abyss') ---- */
    {
      kind: 'boss',
      index: 7,
      bossId: 'boss_s10_crimson_sovereign',
      entryTicks: 120,
    },
  ],
};
