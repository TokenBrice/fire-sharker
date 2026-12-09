// Fire Sharker v0.6 — Sector 6 "Sky Citadel Otakebi" stage script (Act III, 4.0x HP).
//
// Elastic-Invariant Surface-Safe X-Corridors (LOCKED CONTRACT):
//   - seg 0..1 = parting clouds ('cloud_abyss'): ZERO ground spawns!
//   - seg 2..5 = Sky Citadel Fortress 'deck' spanning x in [28, 242] px.
//     ALL S6 ground enemies (incl. heavy landships & destructible hangars) spawn strictly on seg 2 & seg 4 inside
//     x in [48, 222] px (xFracBps 1_800..8_200), with atTick >= 60 on seg 2 and moveSpeedFx: 0.
//     Heavy landships & hangars stay inside the armored deck band x in [65, 205] px (xFracBps 2_400..7_600).
//   - seg 6..7 = 'cloud_abyss': ZERO ground spawns!
//   - Fixed total: 1_350 + 1_350 + 1_440 + 1_260 = 5_400t (90.0s).
//   - 1 Elite Mini-Boss on seg 4 (Otakebi Dread-Frigate, isMiniBoss: true, <= 12s par TTK).
//   - 4 stage P drops (+ 1 Boss Ph2 Recovery Blimp = 5 P total).
//
// Wave 3B Toaplan Level Engine choreography:
//   - Every air wave flies a built-in piecewise spline (`path: 'spline'`, `xFracBps: -1` -> authored entry).
//   - Squadron-Wipe Bonuses: per-segment formationId 1..3 (mirror pincers / loops share one id) -> medal_cache.
//   - Heavy set pieces: 2 destructible hangars (seg 2 / seg 4 deck), 2 twin-turret landships (seg 2 / seg 4 deck),
//     2 super bombers (parting-clouds cruise sweep seg 0, pause broadside seg 6 final gauntlet).
import { SCROLL_BASE_FX, SCROLL_ELASTIC_MAX_FX, TERRAIN_TILE_FX } from '../../sim/constants';
import type { SectorDef } from '../types';

const S6_HP = 40_000; // 4.0x combat HP (exempt: supply caches, P-carriers, Armored Zeppelin)

export const SECTOR_6: SectorDef = {
  id: 'sec_6_sky_citadel',
  index: 5,
  actIndex: 3,
  trackId: 'bgm_sector6',
  bossTrackId: 'bgm_boss_otakebi',
  techTier: 3,
  bossId: 'boss_s6_otakebi',
  /** v0.7 §2.4 locked stage boss HP multiplier → 21,080 HP effective Refit boss HP (monotonic S1 → S6). */
  bossHpMultBps: 8_500,
  clearNoHitBonusScore: 10,
  clearXpReward: 300,
  segments: [
    /* ---- seg0: Parting Clouds Ascent (1_350t, 'cloud_abyss', ZERO ground spawns) ---- */
    {
      kind: 'fixed_set_piece',
      index: 0,
      durationTicks: 1_350,
      scrollSpeedFx: SCROLL_BASE_FX,
      events: [
        // Squadron 1: left-edge sweep flock (Squadron-Wipe -> medal cache).
        { atTick: 35, enemyId: 'enemy_aegis_ace', count: 3, spacingTicks: 20,
          xFracBps: -1, xStepBps: -2_560, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'spline', splineId: 'sweep_right_wave',
          formationId: 1, formationBonusDrop: 'medal_cache' },
        // Rear-ambush rail drones climbing in from behind the player.
        { atTick: 120, enemyId: 'enemy_citadel_rail_drone', count: 2, spacingTicks: 40,
          xFracBps: -1, xStepBps: 3_072, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'spline', splineId: 'rear_climb_left' },
        { atTick: 160, enemyId: 'enemy_aegis_ace', count: 2, spacingTicks: 35,
          xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'spline', splineId: 'sweep_left_wave',
          coopOnly: true },
        // Citadel carrier launch through the parting clouds (flat left-edge cruise).
        { atTick: 220, enemyId: 'enemy_sky_frigate', count: 1, spacingTicks: 0,
          xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'spline', splineId: 'carrier_launch_left' },
        { atTick: 270, enemyId: 'enemy_aegis_ace', count: 7, spacingTicks: 10,
          xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'spline', splineId: 's_curve_left' },
        // Red Blimp #1 -> guaranteed Power pickup (clear left flank away from Frigate).
        { atTick: 320, enemyId: 'enemy_red_blimp', count: 1, spacingTicks: 0,
          xFracBps: 3_200, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
        // Squadron 2: counter-clockwise barrel-loop aces (Squadron-Wipe -> medal cache).
        { atTick: 400, enemyId: 'enemy_aegis_ace', count: 4, spacingTicks: 18,
          xFracBps: -1, xStepBps: 3_072, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'spline', splineId: 'ace_loop_ccw',
          formationId: 2, formationBonusDrop: 'medal_cache' },
        { atTick: 510, enemyId: 'enemy_citadel_rail_drone', count: 2, spacingTicks: 40,
          xFracBps: -1, xStepBps: 3_072, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'spline', splineId: 'flank_entry_right' },
        // Aerial Super Bomber gauntlet: left-edge five-leg cruise sweep through the cloud break.
        { atTick: 560, enemyId: 'enemy_super_bomber', count: 1, spacingTicks: 0,
          xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'spline', splineId: 'bomber_cruise_sweep' },
        { atTick: 610, enemyId: 'enemy_sky_frigate', count: 1, spacingTicks: 0,
          xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'spline', splineId: 'bomber_cruise_sweep' },
        { atTick: 700, enemyId: 'enemy_aegis_ace', count: 4, spacingTicks: 18,
          xFracBps: -1, xStepBps: -2_560, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'spline', splineId: 'pincer_dive_left' },
        { atTick: 810, enemyId: 'enemy_citadel_rail_drone', count: 2, spacingTicks: 40,
          xFracBps: -1, xStepBps: 3_072, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'spline', splineId: 'rear_climb_right' },
        { atTick: 860, enemyId: 'enemy_aegis_ace', count: 7, spacingTicks: 10,
          xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'spline', splineId: 'sweep_left_wave' },
        { atTick: 910, enemyId: 'enemy_sky_frigate', count: 1, spacingTicks: 0,
          xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'spline', splineId: 'carrier_launch_right' },
        // Squadron 3: deep hairpin U-turn aces (Squadron-Wipe -> medal cache).
        { atTick: 1_010, enemyId: 'enemy_aegis_ace', count: 4, spacingTicks: 18,
          xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'spline', splineId: 'uturn_center_right',
          formationId: 3, formationBonusDrop: 'medal_cache' },
        { atTick: 1_120, enemyId: 'enemy_citadel_rail_drone', count: 2, spacingTicks: 40,
          xFracBps: -1, xStepBps: -3_072, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'spline', splineId: 'flank_entry_left' },
        // Mirror dive-hook aces breaking off both bottom corners.
        { atTick: 1_230, enemyId: 'enemy_aegis_ace', count: 1, spacingTicks: 0,
          xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'spline', splineId: 'dive_hook_left' },
        { atTick: 1_262, enemyId: 'enemy_aegis_ace', count: 1, spacingTicks: 0,
          xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'spline', splineId: 'dive_hook_right' },
      ],
    },

    /* ---- seg1: elastic transit I — Cloud Sea Break (3 filler + 1 final, air only) ---- */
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
                { atTick: 12, enemyId: 'enemy_aegis_ace', count: 5, spacingTicks: 15,
                  xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'spline', splineId: 's_curve_right' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 18, enemyId: 'enemy_citadel_rail_drone', count: 2, spacingTicks: 38,
                  xFracBps: -1, xStepBps: -3_072, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'spline', splineId: 'flank_entry_left' },
                { atTick: 30, enemyId: 'enemy_aegis_ace', count: 3, spacingTicks: 20,
                  xFracBps: -1, xStepBps: -2_560, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'spline', splineId: 'sweep_right_wave' },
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
                  xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'spline', splineId: 'bomber_cruise_sweep' },
                { atTick: 30, enemyId: 'enemy_aegis_ace', count: 4, spacingTicks: 18,
                  xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'spline', splineId: 'pincer_dive_right' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 10, enemyId: 'enemy_aegis_ace', count: 5, spacingTicks: 15,
                  xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'spline', splineId: 'sweep_left_wave' },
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
                { atTick: 27, enemyId: 'enemy_citadel_rail_drone', count: 2, spacingTicks: 40,
                  xFracBps: -1, xStepBps: 3_072, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'spline', splineId: 'rear_climb_left' },
                { atTick: 35, enemyId: 'enemy_aegis_ace', count: 3, spacingTicks: 18,
                  xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'spline', splineId: 'uturn_left_high' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 88, enemyId: 'enemy_sky_frigate', count: 1, spacingTicks: 0,
                  xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'spline', splineId: 'bomber_cruise_sweep' },
                { atTick: 30, enemyId: 'enemy_citadel_rail_drone', count: 2, spacingTicks: 38,
                  xFracBps: -1, xStepBps: 3_072, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'spline', splineId: 'rear_climb_right' },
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
              { atTick: 20, enemyId: 'enemy_aegis_ace', count: 4, spacingTicks: 18,
                xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'spline', splineId: 's_curve_left' },
              { atTick: 50, enemyId: 'enemy_aegis_ace', count: 2, spacingTicks: 35,
                xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S6_HP,
                path: 'spline', splineId: 'rear_climb_right', coopOnly: true },
            ],
          },
          {
            weight: 1,
            events: [
              { atTick: 53, enemyId: 'enemy_red_blimp', count: 1, spacingTicks: 0,
                xFracBps: 7_000, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
              // Rail drone on a figure-8 patrol (rail beams sweep both lobes).
              { atTick: 27, enemyId: 'enemy_citadel_rail_drone', count: 1, spacingTicks: 0,
                xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'spline', splineId: 'figure8_patrol_right' },
              { atTick: 35, enemyId: 'enemy_aegis_ace', count: 3, spacingTicks: 20,
                xFracBps: -1, xStepBps: -2_560, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'spline', splineId: 'pincer_dive_left' },
              { atTick: 65, enemyId: 'enemy_aegis_ace', count: 2, spacingTicks: 35,
                xFracBps: -1, xStepBps: -2_560, entryOffsetFx: 0, hpScaleBps: S6_HP,
                path: 'spline', splineId: 'flank_entry_left', coopOnly: true },
            ],
          },
        ],
      },
    },

    /* ---- seg2: Sky Citadel Outer Deck (1_350t, air <= 45t, ground >= 60t & x in [48, 222] px) ---- */
    {
      kind: 'fixed_set_piece',
      index: 2,
      durationTicks: 1_350,
      scrollSpeedFx: SCROLL_BASE_FX,
      events: [
        // Air vanguard atTick 30 satisfies post-elastic <= 45t while all ground deck turrets start >= 60t!
        { atTick: 30, enemyId: 'enemy_aegis_ace', count: 3, spacingTicks: 20,
          xFracBps: -1, xStepBps: -2_560, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'spline', splineId: 'sweep_right_wave' },
        { atTick: 65, enemyId: 'enemy_citadel_flak_turret', count: 1, spacingTicks: 0,
          xFracBps: 2_500, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'scroll_ground' },
        { atTick: 100, enemyId: 'enemy_citadel_flak_turret', count: 1, spacingTicks: 0,
          xFracBps: 7_500, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'scroll_ground' },
        { atTick: 155, enemyId: 'enemy_sky_frigate', count: 1, spacingTicks: 0,
          xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 6_144, hpScaleBps: 10_000,
          path: 'hover_then_leave', guaranteedDrop: 'medal_cache' },
        { atTick: 220, enemyId: 'enemy_fuel_depot', count: 1, spacingTicks: 0,
          xFracBps: 3_000, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 290, enemyId: 'enemy_citadel_rail_drone', count: 2, spacingTicks: 40,
          xFracBps: -1, xStepBps: -3_072, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'spline', splineId: 'flank_entry_left' },
        // Squadron 1: sine-wave S-curve flock (Squadron-Wipe -> medal cache).
        { atTick: 335, enemyId: 'enemy_aegis_ace', count: 7, spacingTicks: 10,
          xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'spline', splineId: 's_curve_right',
          formationId: 1, formationBonusDrop: 'medal_cache' },
        { atTick: 380, enemyId: 'enemy_citadel_flak_turret', count: 1, spacingTicks: 0,
          xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'scroll_ground' },
        { atTick: 440, enemyId: 'enemy_bomb_depot', count: 1, spacingTicks: 0,
          xFracBps: 7_400, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 500, enemyId: 'enemy_fuel_depot', count: 1, spacingTicks: 0,
          xFracBps: 2_600, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        // Citadel Deck heavy landship (twin linked turrets on the painted sockets, port armor band).
        { atTick: 540, enemyId: 'enemy_heavy_landship', count: 1, spacingTicks: 0,
          xFracBps: 3_000, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'scroll_ground',
          linkedTurrets: [{ offsetXFx: 0, offsetYFx: -3_840 }, { offsetXFx: 0, offsetYFx: 2_816 }] },
        { atTick: 560, enemyId: 'enemy_aegis_ace', count: 2, spacingTicks: 25,
          xFracBps: -1, xStepBps: 3_072, entryOffsetFx: 0, hpScaleBps: S6_HP,
          path: 'spline', splineId: 'rear_climb_right', minThreatRank: 1 },
        { atTick: 580, enemyId: 'enemy_aegis_ace', count: 4, spacingTicks: 18,
          xFracBps: -1, xStepBps: -2_560, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'spline', splineId: 'pincer_dive_left' },
        { atTick: 690, enemyId: 'enemy_citadel_flak_turret', count: 2, spacingTicks: 50,
          xFracBps: 2_400, xStepBps: 5_200, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'scroll_ground' },
        { atTick: 790, enemyId: 'enemy_sky_frigate', count: 1, spacingTicks: 0,
          xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'spline', splineId: 'bomber_cruise_sweep' },
        { atTick: 880, enemyId: 'enemy_citadel_rail_drone', count: 2, spacingTicks: 40,
          xFracBps: -1, xStepBps: 3_072, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'spline', splineId: 'rear_climb_right' },
        { atTick: 930, enemyId: 'enemy_aegis_ace', count: 7, spacingTicks: 10,
          xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'spline', splineId: 'sweep_right_low' },
        { atTick: 980, enemyId: 'enemy_citadel_flak_turret', count: 1, spacingTicks: 0,
          xFracBps: 7_200, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'scroll_ground' },
        // Squadron 2: high hairpin U-turn aces (Squadron-Wipe -> medal cache).
        { atTick: 1_060, enemyId: 'enemy_aegis_ace', count: 4, spacingTicks: 18,
          xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'spline', splineId: 'uturn_left_high',
          formationId: 2, formationBonusDrop: 'medal_cache' },
        // Citadel Deck destructible hangar (port armor band).
        { atTick: 1_170, enemyId: 'enemy_destructible_hangar', count: 1, spacingTicks: 0,
          xFracBps: 2_800, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'scroll_ground' },
        { atTick: 1_240, enemyId: 'enemy_aegis_ace', count: 3, spacingTicks: 18,
          xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'spline', splineId: 'sweep_left_low' },
      ],
    },

    /* ---- seg3: elastic transit II — Citadel Superstructure (3 filler + 1 final) ---- */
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
                { atTick: 12, enemyId: 'enemy_aegis_ace', count: 5, spacingTicks: 15,
                  xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'spline', splineId: 's_curve_left' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 27, enemyId: 'enemy_citadel_rail_drone', count: 2, spacingTicks: 40,
                  xFracBps: -1, xStepBps: 3_072, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'spline', splineId: 'rear_climb_right' },
                { atTick: 30, enemyId: 'enemy_aegis_ace', count: 3, spacingTicks: 18,
                  xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'spline', splineId: 'uturn_right_high' },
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
                  xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'spline', splineId: 'bomber_cruise_sweep' },
                { atTick: 30, enemyId: 'enemy_aegis_ace', count: 4, spacingTicks: 18,
                  xFracBps: -1, xStepBps: -2_560, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'spline', splineId: 'sweep_right_wave' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 10, enemyId: 'enemy_aegis_ace', count: 5, spacingTicks: 14,
                  xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'spline', splineId: 'sweep_left_wave' },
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
                { atTick: 18, enemyId: 'enemy_citadel_rail_drone', count: 2, spacingTicks: 40,
                  xFracBps: -1, xStepBps: 3_072, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'spline', splineId: 'flank_entry_right' },
                { atTick: 35, enemyId: 'enemy_aegis_ace', count: 3, spacingTicks: 18,
                  xFracBps: -1, xStepBps: -2_560, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'spline', splineId: 'pincer_dive_left' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 88, enemyId: 'enemy_sky_frigate', count: 1, spacingTicks: 0,
                  xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'spline', splineId: 'bomber_cruise_sweep' },
                { atTick: 30, enemyId: 'enemy_aegis_ace', count: 4, spacingTicks: 16,
                  xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'spline', splineId: 's_curve_right' },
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
                xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'spline', splineId: 'flank_entry_right' },
              { atTick: 35, enemyId: 'enemy_aegis_ace', count: 4, spacingTicks: 18,
                xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'spline', splineId: 'sweep_right_low' },
              { atTick: 50, enemyId: 'enemy_aegis_ace', count: 1, spacingTicks: 0,
                xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S6_HP,
                path: 'spline', splineId: 'uturn_center_left', minThreatRank: 2 },
              { atTick: 65, enemyId: 'enemy_aegis_ace', count: 2, spacingTicks: 35,
                xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S6_HP,
                path: 'spline', splineId: 'rear_climb_left', coopOnly: true },
            ],
          },
          {
            weight: 1,
            events: [
              { atTick: 53, enemyId: 'enemy_red_blimp', count: 1, spacingTicks: 0,
                xFracBps: 7_000, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
              { atTick: 20, enemyId: 'enemy_aegis_ace', count: 4, spacingTicks: 18,
                xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'spline', splineId: 's_curve_right' },
              { atTick: 45, enemyId: 'enemy_citadel_rail_drone', count: 1, spacingTicks: 0,
                xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S6_HP,
                path: 'spline', splineId: 'rear_climb_left', minThreatRank: 2 },
              { atTick: 70, enemyId: 'enemy_aegis_ace', count: 2, spacingTicks: 35,
                xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S6_HP,
                path: 'spline', splineId: 'flank_entry_right', coopOnly: true },
            ],
          },
        ],
      },
    },

    /* ---- seg4: Citadel Command Deck & Otakebi Dread-Frigate Mini-Boss (1_440t) ---- */
    {
      kind: 'fixed_set_piece',
      index: 4,
      durationTicks: 1_440,
      scrollSpeedFx: SCROLL_BASE_FX,
      events: [
        { atTick: 35, enemyId: 'enemy_citadel_flak_turret', count: 1, spacingTicks: 0,
          xFracBps: 2_600, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'scroll_ground' },
        // Citadel Deck destructible hangar (starboard armor band).
        { atTick: 80, enemyId: 'enemy_destructible_hangar', count: 1, spacingTicks: 0,
          xFracBps: 7_400, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'scroll_ground' },
        { atTick: 150, enemyId: 'enemy_fuel_depot', count: 1, spacingTicks: 0,
          xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000,
          path: 'scroll_ground', guaranteedDrop: 'medal_cache' },
        // High-Altitude Armored Zeppelin -> guaranteed module crate (exempt).
        { atTick: 240, enemyId: 'enemy_retrofit_zeppelin', count: 1, spacingTicks: 0,
          xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 6_144, hpScaleBps: 10_000, path: 'hover_then_leave' },
        { atTick: 290, enemyId: 'enemy_aegis_ace', count: 7, spacingTicks: 10,
          xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'spline', splineId: 'sweep_left_wave' },
        { atTick: 340, enemyId: 'enemy_fuel_depot', count: 1, spacingTicks: 0,
          xFracBps: 2_800, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 400, enemyId: 'enemy_citadel_flak_turret', count: 1, spacingTicks: 0,
          xFracBps: 7_200, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'scroll_ground' },
        // Squadron 1: sine-wave S-curve flock (Squadron-Wipe -> medal cache).
        { atTick: 480, enemyId: 'enemy_aegis_ace', count: 4, spacingTicks: 18,
          xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'spline', splineId: 's_curve_right',
          formationId: 1, formationBonusDrop: 'medal_cache' },
        // Citadel Deck heavy landship (twin linked turrets on the painted sockets, port armor band).
        { atTick: 590, enemyId: 'enemy_heavy_landship', count: 1, spacingTicks: 0,
          xFracBps: 2_600, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'scroll_ground',
          linkedTurrets: [{ offsetXFx: 0, offsetYFx: -3_840 }, { offsetXFx: 0, offsetYFx: 2_816 }] },
        // S6 Elite Mini-Boss: Otakebi Dread-Frigate (2,380 HP, <= 12s par TTK).
        { atTick: 700, enemyId: 'enemy_sky_frigate', count: 1, spacingTicks: 0,
          xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 6_144, hpScaleBps: 85_000,
          path: 'hover_then_leave', isMiniBoss: true, guaranteedDrop: 'medal_cache' },
        { atTick: 770, enemyId: 'enemy_citadel_rail_drone', count: 2, spacingTicks: 40,
          xFracBps: -1, xStepBps: 3_072, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'spline', splineId: 'flank_entry_right' },
        // Squadron 2: mirror dive-hook aces (one formationId -> medal cache).
        { atTick: 870, enemyId: 'enemy_aegis_ace', count: 2, spacingTicks: 18,
          xFracBps: -1, xStepBps: 3_072, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'spline', splineId: 'dive_hook_left',
          formationId: 2, formationBonusDrop: 'medal_cache' },
        { atTick: 870, enemyId: 'enemy_aegis_ace', count: 2, spacingTicks: 18,
          xFracBps: -1, xStepBps: -3_072, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'spline', splineId: 'dive_hook_right',
          formationId: 2, formationBonusDrop: 'medal_cache' },
        // Squadron 3: left-edge sweep flock (Squadron-Wipe -> medal cache).
        { atTick: 925, enemyId: 'enemy_aegis_ace', count: 7, spacingTicks: 10,
          xFracBps: -1, xStepBps: -2_048, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'spline', splineId: 'sweep_right_wave',
          formationId: 3, formationBonusDrop: 'medal_cache' },
        { atTick: 980, enemyId: 'enemy_citadel_flak_turret', count: 2, spacingTicks: 50,
          xFracBps: 2_400, xStepBps: 5_200, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'scroll_ground' },
        { atTick: 1_090, enemyId: 'enemy_citadel_rail_drone', count: 2, spacingTicks: 40,
          xFracBps: -1, xStepBps: 3_072, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'spline', splineId: 'rear_climb_left' },
        // Mirror barrel loops: one pair clockwise, one pair counter-clockwise.
        { atTick: 1_200, enemyId: 'enemy_aegis_ace', count: 2, spacingTicks: 18,
          xFracBps: -1, xStepBps: 3_072, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'spline', splineId: 'ace_loop_cw' },
        { atTick: 1_200, enemyId: 'enemy_aegis_ace', count: 2, spacingTicks: 18,
          xFracBps: -1, xStepBps: -3_072, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'spline', splineId: 'ace_loop_ccw' },
        { atTick: 1_320, enemyId: 'enemy_citadel_flak_turret', count: 1, spacingTicks: 0,
          xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'scroll_ground' },
      ],
    },

    /* ---- seg5: elastic transit III — Aft Deck Breakaway (3 filler + 1 final) ---- */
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
                { atTick: 12, enemyId: 'enemy_aegis_ace', count: 5, spacingTicks: 15,
                  xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'spline', splineId: 's_curve_left' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 27, enemyId: 'enemy_citadel_rail_drone', count: 2, spacingTicks: 40,
                  xFracBps: -1, xStepBps: 3_072, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'spline', splineId: 'rear_climb_right' },
                { atTick: 30, enemyId: 'enemy_aegis_ace', count: 3, spacingTicks: 20,
                  xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'spline', splineId: 'uturn_center_left' },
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
                { atTick: 10, enemyId: 'enemy_aegis_ace', count: 5, spacingTicks: 15,
                  xFracBps: -1, xStepBps: -2_048, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'spline', splineId: 'sweep_right_wave' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 88, enemyId: 'enemy_sky_frigate', count: 1, spacingTicks: 0,
                  xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'spline', splineId: 'bomber_cruise_sweep' },
                { atTick: 30, enemyId: 'enemy_aegis_ace', count: 4, spacingTicks: 18,
                  xFracBps: -1, xStepBps: -2_560, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'spline', splineId: 'pincer_dive_left' },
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
                  xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'spline', splineId: 'bomber_cruise_sweep' },
                { atTick: 30, enemyId: 'enemy_citadel_rail_drone', count: 2, spacingTicks: 40,
                  xFracBps: -1, xStepBps: -3_072, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'spline', splineId: 'flank_entry_left' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 12, enemyId: 'enemy_aegis_ace', count: 5, spacingTicks: 14,
                  xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'spline', splineId: 's_curve_right' },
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
              // Red Blimp #4 -> guaranteed Power pickup before Airborne Otakebi.
              { atTick: 53, enemyId: 'enemy_red_blimp', count: 1, spacingTicks: 0,
                xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
              { atTick: 20, enemyId: 'enemy_aegis_ace', count: 4, spacingTicks: 18,
                xFracBps: -1, xStepBps: -2_560, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'spline', splineId: 'sweep_right_wave' },
              { atTick: 45, enemyId: 'enemy_citadel_rail_drone', count: 1, spacingTicks: 0,
                xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S6_HP,
                path: 'spline', splineId: 'flank_entry_right', minThreatRank: 1 },
              { atTick: 65, enemyId: 'enemy_aegis_ace', count: 2, spacingTicks: 35,
                xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S6_HP,
                path: 'spline', splineId: 'rear_climb_left', coopOnly: true },
            ],
          },
          {
            weight: 1,
            events: [
              { atTick: 53, enemyId: 'enemy_red_blimp', count: 1, spacingTicks: 0,
                xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
              // Rail drone on a figure-8 patrol (rail beams sweep both lobes).
              { atTick: 27, enemyId: 'enemy_citadel_rail_drone', count: 1, spacingTicks: 0,
                xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'spline', splineId: 'figure8_patrol_left' },
              { atTick: 35, enemyId: 'enemy_aegis_ace', count: 3, spacingTicks: 20,
                xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'spline', splineId: 's_curve_left' },
              { atTick: 70, enemyId: 'enemy_aegis_ace', count: 2, spacingTicks: 35,
                xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S6_HP,
                path: 'spline', splineId: 'rear_climb_right', coopOnly: true },
            ],
          },
        ],
      },
    },

    /* ---- seg6: Open Cloud Abyss Approach (1_260t, 'cloud_abyss', ZERO ground spawns, breather tail) ---- */
    {
      kind: 'fixed_set_piece',
      index: 6,
      durationTicks: 1_260,
      scrollSpeedFx: SCROLL_BASE_FX,
      isBreatherTail: true,
      events: [
        // v0.8 R2: rail drones open at tick 40 (<= 45t post-elastic gate), sky frigate follows at 100 (>= 88t lead-in).
        { atTick: 40, enemyId: 'enemy_citadel_rail_drone', count: 2, spacingTicks: 35,
          xFracBps: -1, xStepBps: -3_072, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'spline', splineId: 'flank_entry_left' },
        { atTick: 100, enemyId: 'enemy_sky_frigate', count: 1, spacingTicks: 0,
          xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'spline', splineId: 'bomber_cruise_sweep' },
        // Squadron 1: left-edge sweep flock (Squadron-Wipe -> medal cache).
        { atTick: 210, enemyId: 'enemy_aegis_ace', count: 4, spacingTicks: 18,
          xFracBps: -1, xStepBps: -2_560, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'spline', splineId: 'sweep_right_wave',
          formationId: 1, formationBonusDrop: 'medal_cache' },
        // Aerial Super Bomber gauntlet: top-entry cruise that parks for a 2 s broadside before Otakebi.
        { atTick: 260, enemyId: 'enemy_super_bomber', count: 1, spacingTicks: 0,
          xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'spline', splineId: 'bomber_pause_broadside' },
        { atTick: 320, enemyId: 'enemy_sky_frigate', count: 1, spacingTicks: 0,
          xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S6_HP,
          path: 'spline', splineId: 'bomber_cruise_sweep', guaranteedDrop: 'medal_cache' },
        { atTick: 370, enemyId: 'enemy_aegis_ace', count: 7, spacingTicks: 10,
          xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'spline', splineId: 's_curve_left' },
        // Squadron 2: dual mirror pincers (one formationId across both flanks -> medal cache).
        { atTick: 420, enemyId: 'enemy_aegis_ace', count: 2, spacingTicks: 18,
          xFracBps: -1, xStepBps: -3_072, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'spline', splineId: 'pincer_left_to_right',
          formationId: 2, formationBonusDrop: 'medal_cache' },
        { atTick: 420, enemyId: 'enemy_aegis_ace', count: 2, spacingTicks: 18,
          xFracBps: -1, xStepBps: 3_072, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'spline', splineId: 'pincer_right_to_left',
          formationId: 2, formationBonusDrop: 'medal_cache' },
        { atTick: 530, enemyId: 'enemy_citadel_rail_drone', count: 2, spacingTicks: 40,
          xFracBps: -1, xStepBps: 3_072, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'spline', splineId: 'rear_climb_right' },
        { atTick: 640, enemyId: 'enemy_sky_frigate', count: 1, spacingTicks: 0,
          xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'spline', splineId: 'bomber_cruise_sweep' },
        // Squadron 3: mirror barrel loops, cw + ccw (one formationId -> medal cache).
        { atTick: 740, enemyId: 'enemy_aegis_ace', count: 2, spacingTicks: 18,
          xFracBps: -1, xStepBps: 3_072, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'spline', splineId: 'ace_loop_cw',
          formationId: 3, formationBonusDrop: 'medal_cache' },
        { atTick: 740, enemyId: 'enemy_aegis_ace', count: 2, spacingTicks: 18,
          xFracBps: -1, xStepBps: -3_072, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'spline', splineId: 'ace_loop_ccw',
          formationId: 3, formationBonusDrop: 'medal_cache' },
        { atTick: 850, enemyId: 'enemy_citadel_rail_drone', count: 2, spacingTicks: 40,
          xFracBps: -1, xStepBps: 3_072, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'spline', splineId: 'flank_entry_right' },
        { atTick: 905, enemyId: 'enemy_aegis_ace', count: 7, spacingTicks: 10,
          xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'spline', splineId: 'sweep_left_wave' },
        { atTick: 960, enemyId: 'enemy_sky_frigate', count: 1, spacingTicks: 0,
          xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'spline', splineId: 'bomber_cruise_sweep' },
        { atTick: 1_060, enemyId: 'enemy_aegis_ace', count: 4, spacingTicks: 18,
          xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'spline', splineId: 'uturn_center_right' },
        { atTick: 1_150, enemyId: 'enemy_citadel_rail_drone', count: 2, spacingTicks: 35,
          xFracBps: -1, xStepBps: 3_072, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'spline', splineId: 'rear_climb_left' },
      ],
    },

    /* ---- seg7: Boss Warning -> Airborne Otakebi Command Core ('cloud_abyss') ---- */
    {
      kind: 'boss',
      index: 7,
      bossId: 'boss_s6_otakebi',
      entryTicks: 120,
    },
  ],
};
