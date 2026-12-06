// Fire Sharker v1.0 — Sector 6 "Sky Citadel Otakebi" stage script (Act III, 1.6x Salvage).
//
// Elastic-Invariant Surface-Safe X-Corridors (LOCKED CONTRACT):
//   - seg 0..1 = parting clouds ('cloud_abyss'): ZERO ground spawns!
//   - seg 2..5 = transitionWorldY-anchored Sky Citadel Fortress 'deck' spanning x in [28, 242] px
//     from seg 2 transitionWorldY + 40 px through seg 5 until seg 6 transitionWorldY.
//     ALL S6 ground enemies (`enemy_citadel_flak_turret`, `enemy_fuel_depot`, `enemy_bomb_depot`)
//     spawn strictly on seg 2..5 (fixed segments 2 & 4) inside x in [48, 222] px
//     (xFracBps 1_800..8_200), with atTick >= 60 on seg 2 and moveSpeedFx: 0.
//   - seg 6..7 = 'cloud_abyss': ZERO ground spawns!
import { SCROLL_BASE_FX, SCROLL_ELASTIC_MAX_FX, TERRAIN_TILE_FX } from '../../sim/constants';
import type { SectorDef } from '../types';

export const SECTOR_6: SectorDef = {
  id: 'sec_6_sky_citadel',
  index: 5,
  actIndex: 3,
  actSalvageBps: 16_000,
  trackId: 'bgm_sector6',
  bossTrackId: 'bgm_boss_otakebi',
  techTier: 3,
  bossId: 'boss_s6_otakebi',
  clearNoHitBonusSalvage: 150,
  clearXpReward: 300,
  segments: [
    /* ---- seg0: Parting Clouds Ascent ('cloud_abyss', ZERO ground spawns) ---- */
    {
      kind: 'fixed_set_piece',
      index: 0,
      durationTicks: 1_050,
      scrollSpeedFx: SCROLL_BASE_FX,
      events: [
        { atTick: 45, enemyId: 'enemy_aegis_ace', count: 2, spacingTicks: 30,
          xFracBps: 2_500, xStepBps: 5_000, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'ace_ambush' },
        { atTick: 120, enemyId: 'enemy_citadel_rail_drone', count: 2, spacingTicks: 40,
          xFracBps: 3_000, xStepBps: 4_000, entryOffsetFx: 3_072, hpScaleBps: 10_000, path: 'strafe_h' },
        { atTick: 160, enemyId: 'enemy_aegis_ace', count: 2, spacingTicks: 35,
          xFracBps: 1_500, xStepBps: 7_000, entryOffsetFx: 2_560, hpScaleBps: 10_000,
          path: 'ace_ambush', coopOnly: true },
        { atTick: 220, enemyId: 'enemy_sky_frigate', count: 1, spacingTicks: 0,
          xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 6_144, hpScaleBps: 10_000, path: 'hover_then_leave' },
        // Red Blimp #1 -> guaranteed Power pickup (clear left flank away from hovering Frigate).
        { atTick: 320, enemyId: 'enemy_red_blimp', count: 1, spacingTicks: 0,
          xFracBps: 3_200, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
        { atTick: 400, enemyId: 'enemy_aegis_ace', count: 3, spacingTicks: 22,
          xFracBps: 2_000, xStepBps: 3_000, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'ace_ambush' },
      ],
    },

    /* ---- seg1: elastic transit I — Cloud Sea Break ('cloud_abyss', air only) ---- */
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
                { atTick: 0, enemyId: 'enemy_aegis_ace', count: 3, spacingTicks: 20,
                  xFracBps: 2_000, xStepBps: 3_000, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'strafe_h' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 0, enemyId: 'enemy_citadel_rail_drone', count: 1, spacingTicks: 0,
                  xFracBps: 3_000, xStepBps: 0, entryOffsetFx: 3_072, hpScaleBps: 10_000, path: 'strafe_h' },
                { atTick: 30, enemyId: 'enemy_aegis_ace', count: 2, spacingTicks: 25,
                  xFracBps: 2_500, xStepBps: 5_000, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'ace_ambush' },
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
                { atTick: 0, enemyId: 'enemy_sky_frigate', count: 1, spacingTicks: 0,
                  xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 6_144, hpScaleBps: 10_000, path: 'hover_then_leave' },
                { atTick: 30, enemyId: 'enemy_aegis_ace', count: 2, spacingTicks: 25,
                  xFracBps: 2_000, xStepBps: 6_000, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'ace_ambush' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 0, enemyId: 'enemy_aegis_ace', count: 3, spacingTicks: 18,
                  xFracBps: 2_200, xStepBps: 2_800, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'ace_ambush' },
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
              { atTick: 0, enemyId: 'enemy_red_blimp', count: 1, spacingTicks: 0,
                xFracBps: 3_000, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
              { atTick: 20, enemyId: 'enemy_aegis_ace', count: 2, spacingTicks: 25,
                xFracBps: 2_500, xStepBps: 5_000, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'ace_ambush' },
              { atTick: 50, enemyId: 'enemy_aegis_ace', count: 2, spacingTicks: 35,
                xFracBps: 1_500, xStepBps: 7_000, entryOffsetFx: 2_560, hpScaleBps: 10_000,
                path: 'ace_ambush', coopOnly: true },
            ],
          },
          {
            weight: 1,
            events: [
              { atTick: 0, enemyId: 'enemy_red_blimp', count: 1, spacingTicks: 0,
                xFracBps: 7_000, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
              { atTick: 20, enemyId: 'enemy_citadel_rail_drone', count: 1, spacingTicks: 0,
                xFracBps: 3_200, xStepBps: 0, entryOffsetFx: 3_072, hpScaleBps: 10_000, path: 'strafe_h' },
              { atTick: 40, enemyId: 'enemy_aegis_ace', count: 2, spacingTicks: 25,
                xFracBps: 2_000, xStepBps: 6_000, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'ace_ambush' },
              { atTick: 65, enemyId: 'enemy_aegis_ace', count: 2, spacingTicks: 35,
                xFracBps: 1_500, xStepBps: 7_000, entryOffsetFx: 2_560, hpScaleBps: 10_000,
                path: 'ace_ambush', coopOnly: true },
            ],
          },
        ],
      },
    },

    /* ---- seg2: Sky Citadel Outer Deck ('deck', all ground spawns atTick >= 60 & x in [48, 222] px) ---- */
    {
      kind: 'fixed_set_piece',
      index: 2,
      durationTicks: 1_050,
      scrollSpeedFx: SCROLL_BASE_FX,
      events: [
        // All deck turrets & depots strictly atTick >= 60 and xFracBps in [1_800..8_200].
        { atTick: 65, enemyId: 'enemy_citadel_flak_turret', count: 1, spacingTicks: 0,
          xFracBps: 2_500, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 95, enemyId: 'enemy_citadel_flak_turret', count: 1, spacingTicks: 0,
          xFracBps: 7_500, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 150, enemyId: 'enemy_sky_frigate', count: 1, spacingTicks: 0,
          xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 6_144, hpScaleBps: 10_000,
          path: 'hover_then_leave', guaranteedDrop: 'blueprint_fragment' },
        { atTick: 210, enemyId: 'enemy_fuel_depot', count: 1, spacingTicks: 0,
          xFracBps: 3_000, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        // Red Blimp #3 -> guaranteed Power pickup (clear right flank away from hovering Frigate).
        { atTick: 270, enemyId: 'enemy_red_blimp', count: 1, spacingTicks: 0,
          xFracBps: 6_800, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
        { atTick: 320, enemyId: 'enemy_citadel_rail_drone', count: 1, spacingTicks: 0,
          xFracBps: 7_200, xStepBps: 0, entryOffsetFx: 3_072, hpScaleBps: 10_000, path: 'strafe_h' },
        { atTick: 370, enemyId: 'enemy_citadel_flak_turret', count: 1, spacingTicks: 0,
          xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 420, enemyId: 'enemy_bomb_depot', count: 1, spacingTicks: 0,
          xFracBps: 7_400, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 470, enemyId: 'enemy_fuel_depot', count: 1, spacingTicks: 0,
          xFracBps: 2_600, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 500, enemyId: 'enemy_aegis_ace', count: 2, spacingTicks: 25,
          xFracBps: 2_500, xStepBps: 5_000, entryOffsetFx: 2_560, hpScaleBps: 10_000,
          path: 'ace_ambush', minThreatRank: 1 },
      ],
    },

    /* ---- seg3: elastic transit II — Citadel Superstructure ('deck', air only) ---- */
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
                { atTick: 0, enemyId: 'enemy_aegis_ace', count: 3, spacingTicks: 18,
                  xFracBps: 2_000, xStepBps: 3_000, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'strafe_h' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 0, enemyId: 'enemy_citadel_rail_drone', count: 2, spacingTicks: 40,
                  xFracBps: 2_500, xStepBps: 5_000, entryOffsetFx: 3_072, hpScaleBps: 10_000, path: 'strafe_h' },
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
                { atTick: 0, enemyId: 'enemy_sky_frigate', count: 1, spacingTicks: 0,
                  xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 6_144, hpScaleBps: 10_000, path: 'hover_then_leave' },
                { atTick: 30, enemyId: 'enemy_aegis_ace', count: 2, spacingTicks: 25,
                  xFracBps: 2_000, xStepBps: 6_000, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'ace_ambush' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 0, enemyId: 'enemy_aegis_ace', count: 3, spacingTicks: 18,
                  xFracBps: 2_000, xStepBps: 3_000, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'strafe_h' },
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
              // Red Blimp #4 -> guaranteed Power pickup.
              { atTick: 0, enemyId: 'enemy_red_blimp', count: 1, spacingTicks: 0,
                xFracBps: 3_000, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
              { atTick: 20, enemyId: 'enemy_citadel_rail_drone', count: 1, spacingTicks: 0,
                xFracBps: 7_200, xStepBps: 0, entryOffsetFx: 3_072, hpScaleBps: 10_000, path: 'strafe_h' },
              { atTick: 35, enemyId: 'enemy_aegis_ace', count: 2, spacingTicks: 25,
                xFracBps: 2_500, xStepBps: 5_000, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'ace_ambush' },
              { atTick: 50, enemyId: 'enemy_aegis_ace', count: 1, spacingTicks: 0,
                xFracBps: 2_500, xStepBps: 0, entryOffsetFx: 2_560, hpScaleBps: 10_000,
                path: 'ace_ambush', minThreatRank: 2 },
              { atTick: 65, enemyId: 'enemy_aegis_ace', count: 2, spacingTicks: 35,
                xFracBps: 1_500, xStepBps: 7_000, entryOffsetFx: 2_560, hpScaleBps: 10_000,
                path: 'ace_ambush', coopOnly: true },
            ],
          },
          {
            weight: 1,
            events: [
              { atTick: 0, enemyId: 'enemy_red_blimp', count: 1, spacingTicks: 0,
                xFracBps: 7_000, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
              { atTick: 20, enemyId: 'enemy_aegis_ace', count: 3, spacingTicks: 20,
                xFracBps: 2_000, xStepBps: 3_000, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'ace_ambush' },
              { atTick: 45, enemyId: 'enemy_citadel_rail_drone', count: 1, spacingTicks: 0,
                xFracBps: 7_200, xStepBps: 0, entryOffsetFx: 3_072, hpScaleBps: 10_000,
                path: 'strafe_h', minThreatRank: 2 },
              { atTick: 70, enemyId: 'enemy_aegis_ace', count: 2, spacingTicks: 35,
                xFracBps: 1_500, xStepBps: 7_000, entryOffsetFx: 2_560, hpScaleBps: 10_000,
                path: 'ace_ambush', coopOnly: true },
            ],
          },
        ],
      },
    },

    /* ---- seg4: Citadel Command Deck ('deck', all ground spawns x in [48, 222] px) ---- */
    {
      kind: 'fixed_set_piece',
      index: 4,
      durationTicks: 1_050,
      scrollSpeedFx: SCROLL_BASE_FX,
      events: [
        { atTick: 40, enemyId: 'enemy_citadel_flak_turret', count: 1, spacingTicks: 0,
          xFracBps: 2_600, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 80, enemyId: 'enemy_citadel_flak_turret', count: 1, spacingTicks: 0,
          xFracBps: 7_400, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 150, enemyId: 'enemy_fuel_depot', count: 1, spacingTicks: 0,
          xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000,
          path: 'scroll_ground', guaranteedDrop: 'medal_cache' },
        // High-Altitude Retrofit Zeppelin -> guaranteed Retrofit Crate.
        { atTick: 230, enemyId: 'enemy_retrofit_zeppelin', count: 1, spacingTicks: 0,
          xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 6_144, hpScaleBps: 10_000, path: 'hover_then_leave' },
        { atTick: 340, enemyId: 'enemy_fuel_depot', count: 1, spacingTicks: 0,
          xFracBps: 2_800, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 380, enemyId: 'enemy_citadel_flak_turret', count: 1, spacingTicks: 0,
          xFracBps: 7_200, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        // Red Blimp #5 -> guaranteed Power pickup.
        { atTick: 430, enemyId: 'enemy_red_blimp', count: 1, spacingTicks: 0,
          xFracBps: 7_000, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
        { atTick: 480, enemyId: 'enemy_aegis_ace', count: 3, spacingTicks: 20,
          xFracBps: 2_000, xStepBps: 3_000, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'ace_ambush' },
      ],
    },

    /* ---- seg5: elastic transit III — Aft Deck Breakaway ('deck', air only) ---- */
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
                { atTick: 0, enemyId: 'enemy_aegis_ace', count: 3, spacingTicks: 18,
                  xFracBps: 2_000, xStepBps: 3_000, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'strafe_h' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 0, enemyId: 'enemy_citadel_rail_drone', count: 1, spacingTicks: 0,
                  xFracBps: 3_000, xStepBps: 0, entryOffsetFx: 3_072, hpScaleBps: 10_000, path: 'strafe_h' },
                { atTick: 30, enemyId: 'enemy_aegis_ace', count: 2, spacingTicks: 25,
                  xFracBps: 2_000, xStepBps: 6_000, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'ace_ambush' },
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
                { atTick: 0, enemyId: 'enemy_aegis_ace', count: 3, spacingTicks: 16,
                  xFracBps: 2_200, xStepBps: 2_800, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'ace_ambush' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 0, enemyId: 'enemy_sky_frigate', count: 1, spacingTicks: 0,
                  xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 6_144, hpScaleBps: 10_000, path: 'hover_then_leave' },
                { atTick: 30, enemyId: 'enemy_aegis_ace', count: 2, spacingTicks: 25,
                  xFracBps: 2_000, xStepBps: 6_000, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'ace_ambush' },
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
              // Red Blimp #6 -> guaranteed Power pickup (Lv 4 MAX POWER on clean run).
              { atTick: 0, enemyId: 'enemy_red_blimp', count: 1, spacingTicks: 0,
                xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
              { atTick: 20, enemyId: 'enemy_aegis_ace', count: 3, spacingTicks: 20,
                xFracBps: 2_000, xStepBps: 3_000, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'ace_ambush' },
              { atTick: 45, enemyId: 'enemy_citadel_rail_drone', count: 1, spacingTicks: 0,
                xFracBps: 7_500, xStepBps: 0, entryOffsetFx: 3_072, hpScaleBps: 10_000,
                path: 'strafe_h', minThreatRank: 1 },
              { atTick: 65, enemyId: 'enemy_aegis_ace', count: 2, spacingTicks: 35,
                xFracBps: 1_500, xStepBps: 7_000, entryOffsetFx: 2_560, hpScaleBps: 10_000,
                path: 'ace_ambush', coopOnly: true },
            ],
          },
          {
            weight: 1,
            events: [
              { atTick: 0, enemyId: 'enemy_red_blimp', count: 1, spacingTicks: 0,
                xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
              { atTick: 20, enemyId: 'enemy_citadel_rail_drone', count: 1, spacingTicks: 0,
                xFracBps: 2_800, xStepBps: 0, entryOffsetFx: 3_072, hpScaleBps: 10_000, path: 'strafe_h' },
              { atTick: 35, enemyId: 'enemy_aegis_ace', count: 2, spacingTicks: 25,
                xFracBps: 2_000, xStepBps: 6_000, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'ace_ambush' },
              { atTick: 70, enemyId: 'enemy_aegis_ace', count: 2, spacingTicks: 35,
                xFracBps: 1_500, xStepBps: 7_000, entryOffsetFx: 2_560, hpScaleBps: 10_000,
                path: 'ace_ambush', coopOnly: true },
            ],
          },
        ],
      },
    },

    /* ---- seg6: Open Cloud Abyss Approach ('cloud_abyss', ZERO ground spawns) ---- */
    {
      kind: 'fixed_set_piece',
      index: 6,
      durationTicks: 990,
      scrollSpeedFx: SCROLL_BASE_FX,
      events: [
        { atTick: 45, enemyId: 'enemy_sky_frigate', count: 1, spacingTicks: 0,
          xFracBps: 3_000, xStepBps: 0, entryOffsetFx: 6_144, hpScaleBps: 10_000, path: 'hover_then_leave' },
        { atTick: 110, enemyId: 'enemy_citadel_rail_drone', count: 2, spacingTicks: 35,
          xFracBps: 2_500, xStepBps: 5_000, entryOffsetFx: 3_072, hpScaleBps: 10_000, path: 'strafe_h' },
        // Red Blimp #7 -> safety net / MAX Overcharge before Airborne Otakebi.
        { atTick: 220, enemyId: 'enemy_red_blimp', count: 1, spacingTicks: 0,
          xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
        { atTick: 290, enemyId: 'enemy_sky_frigate', count: 1, spacingTicks: 0,
          xFracBps: 7_000, xStepBps: 0, entryOffsetFx: 6_144, hpScaleBps: 10_000,
          path: 'hover_then_leave', guaranteedDrop: 'medal_cache' },
        { atTick: 340, enemyId: 'enemy_red_blimp', count: 1, spacingTicks: 0,
          xFracBps: 3_000, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
        { atTick: 380, enemyId: 'enemy_aegis_ace', count: 3, spacingTicks: 22,
          xFracBps: 2_000, xStepBps: 3_000, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'ace_ambush' },
      ],
    },

    /* ---- seg7: Boss Warning -> S-6 Airborne Otakebi Command Core ('cloud_abyss') ---- */
    {
      kind: 'boss',
      index: 7,
      bossId: 'boss_s6_otakebi',
      entryTicks: 120,
    },
  ],
};
