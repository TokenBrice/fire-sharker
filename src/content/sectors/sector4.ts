// Fire Sharker v1.0 — Sector 4 "Scorched Dune Bastion" stage script (Act II, 1.3x Salvage).
//
// Elastic-Invariant Surface-Safe X-Corridors (LOCKED CONTRACT):
//   - Central 'water' oasis corridor (segments 1..4 only; null on dry bastion segments 0, 5, 6, 7)
//     strictly in x in [114, 156] px.
//   - ALL S4 'land' units spawn strictly in west x in [28, 98] px (xFracBps 1_100..3_500)
//     OR east x in [172, 242] px (xFracBps 6_500..8_900) with moveSpeedFx: 0 so they
//     never drift into the central oasis corridor.
import { SCROLL_BASE_FX, SCROLL_ELASTIC_MAX_FX, TERRAIN_TILE_FX } from '../../sim/constants';
import type { SectorDef } from '../types';

export const SECTOR_4: SectorDef = {
  id: 'sec_4_scorched_dune',
  index: 3,
  actIndex: 2,
  actSalvageBps: 13_000,
  trackId: 'bgm_sector4',
  bossTrackId: 'bgm_boss_act',
  techTier: 2,
  bossId: 'boss_s4_twin_leviathan',
  clearNoHitBonusSalvage: 100,
  clearXpReward: 200,
  segments: [
    /* ---- seg0: Dune Perimeter (540t, dry bastion) ---- */
    {
      kind: 'fixed_set_piece',
      index: 0,
      durationTicks: 915,
      scrollSpeedFx: SCROLL_BASE_FX,
      events: [
        // Land units strictly in west [1_100..3_500] or east [6_500..8_900].
        { atTick: 40, enemyId: 'enemy_desert_shutter_bunker', count: 1, spacingTicks: 0,
          xFracBps: 2_400, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 80, enemyId: 'enemy_rocket_battery', count: 1, spacingTicks: 0,
          xFracBps: 7_600, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 120, enemyId: 'enemy_dune_skimmer', count: 3, spacingTicks: 22,
          xFracBps: 2_000, xStepBps: 3_000, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'strafe_h' },
        { atTick: 160, enemyId: 'enemy_dune_skimmer', count: 2, spacingTicks: 35,
          xFracBps: 1_500, xStepBps: 7_000, entryOffsetFx: 2_560, hpScaleBps: 10_000,
          path: 'strafe_h', coopOnly: true },
        { atTick: 210, enemyId: 'enemy_fuel_depot', count: 1, spacingTicks: 0,
          xFracBps: 2_200, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        // Mirage Ace #1 -> drops Power ('P').
        { atTick: 270, enemyId: 'enemy_mirage_ace', count: 1, spacingTicks: 0,
          xFracBps: 3_000, xStepBps: 0, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'ace_ambush' },
        // Red Blimp #1 -> guaranteed Power pickup.
        { atTick: 320, enemyId: 'enemy_red_blimp', count: 1, spacingTicks: 0,
          xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
        { atTick: 380, enemyId: 'enemy_desert_shutter_bunker', count: 1, spacingTicks: 0,
          xFracBps: 7_400, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 440, enemyId: 'enemy_dune_skimmer', count: 3, spacingTicks: 20,
          xFracBps: 2_500, xStepBps: 2_500, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'strafe_h' },
      ],
    },

    /* ---- seg1: elastic transit I — Oasis Canyon (air only, ZERO ground) ---- */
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
                { atTick: 0, enemyId: 'enemy_dune_skimmer', count: 3, spacingTicks: 18,
                  xFracBps: 2_000, xStepBps: 3_000, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'strafe_h' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 0, enemyId: 'enemy_mirage_ace', count: 1, spacingTicks: 0,
                  xFracBps: 7_500, xStepBps: 0, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'ace_ambush' },
                { atTick: 30, enemyId: 'enemy_dune_skimmer', count: 2, spacingTicks: 25,
                  xFracBps: 2_000, xStepBps: 6_000, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'strafe_h' },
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
                { atTick: 0, enemyId: 'enemy_dune_skimmer', count: 4, spacingTicks: 15,
                  xFracBps: 1_800, xStepBps: 2_100, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'strafe_h' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 0, enemyId: 'enemy_missile_corvette', count: 1, spacingTicks: 0,
                  xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
                { atTick: 30, enemyId: 'enemy_dune_skimmer', count: 2, spacingTicks: 25,
                  xFracBps: 2_500, xStepBps: 5_000, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'strafe_h' },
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
              { atTick: 20, enemyId: 'enemy_dune_skimmer', count: 3, spacingTicks: 20,
                xFracBps: 2_000, xStepBps: 3_000, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'strafe_h' },
              { atTick: 50, enemyId: 'enemy_dune_skimmer', count: 2, spacingTicks: 35,
                xFracBps: 1_500, xStepBps: 7_000, entryOffsetFx: 2_560, hpScaleBps: 10_000,
                path: 'strafe_h', coopOnly: true },
            ],
          },
          {
            weight: 1,
            events: [
              { atTick: 0, enemyId: 'enemy_red_blimp', count: 1, spacingTicks: 0,
                xFracBps: 7_000, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
              { atTick: 20, enemyId: 'enemy_mirage_ace', count: 1, spacingTicks: 0,
                xFracBps: 2_500, xStepBps: 0, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'ace_ambush' },
              { atTick: 35, enemyId: 'enemy_dune_skimmer', count: 2, spacingTicks: 25,
                xFracBps: 2_000, xStepBps: 6_000, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'strafe_h' },
              { atTick: 65, enemyId: 'enemy_dune_skimmer', count: 2, spacingTicks: 35,
                xFracBps: 1_500, xStepBps: 7_000, entryOffsetFx: 2_560, hpScaleBps: 10_000,
                path: 'strafe_h', coopOnly: true },
            ],
          },
        ],
      },
    },

    /* ---- seg2: Oasis Convoy Banks (600t, oasis active in [114, 156] px) ---- */
    {
      kind: 'fixed_set_piece',
      index: 2,
      durationTicks: 915,
      scrollSpeedFx: SCROLL_BASE_FX,
      events: [
        // All land spawns strictly in west [1_100..3_500] or east [6_500..8_900].
        { atTick: 40, enemyId: 'enemy_desert_shutter_bunker', count: 1, spacingTicks: 0,
          xFracBps: 2_300, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 70, enemyId: 'enemy_rocket_battery', count: 1, spacingTicks: 0,
          xFracBps: 7_700, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        // Desert Convoy #1 -> Blueprint Fragment + 5 Medals (west canyon road).
        { atTick: 140, enemyId: 'enemy_desert_convoy', count: 1, spacingTicks: 0,
          xFracBps: 2_600, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 200, enemyId: 'enemy_fuel_depot', count: 1, spacingTicks: 0,
          xFracBps: 7_800, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        // Red Blimp #3 -> guaranteed Power pickup.
        { atTick: 270, enemyId: 'enemy_red_blimp', count: 1, spacingTicks: 0,
          xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
        { atTick: 320, enemyId: 'enemy_mirage_ace', count: 1, spacingTicks: 0,
          xFracBps: 7_400, xStepBps: 0, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'ace_ambush' },
        { atTick: 360, enemyId: 'enemy_desert_shutter_bunker', count: 1, spacingTicks: 0,
          xFracBps: 7_200, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        // Bomb Depot on west bank -> guaranteed Bomb pickup.
        { atTick: 420, enemyId: 'enemy_bomb_depot', count: 1, spacingTicks: 0,
          xFracBps: 2_200, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 470, enemyId: 'enemy_rocket_battery', count: 1, spacingTicks: 0,
          xFracBps: 2_800, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 500, enemyId: 'enemy_dune_skimmer', count: 2, spacingTicks: 25,
          xFracBps: 2_500, xStepBps: 5_000, entryOffsetFx: 2_560, hpScaleBps: 10_000,
          path: 'strafe_h', minThreatRank: 1 },
      ],
    },

    /* ---- seg3: elastic transit II — Oasis Canyon (air only, ZERO ground) ---- */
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
                { atTick: 0, enemyId: 'enemy_dune_skimmer', count: 4, spacingTicks: 16,
                  xFracBps: 1_800, xStepBps: 2_100, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'strafe_h' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 0, enemyId: 'enemy_mirage_ace', count: 2, spacingTicks: 40,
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
                { atTick: 0, enemyId: 'enemy_heavy_gunship', count: 1, spacingTicks: 0,
                  xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 6_144, hpScaleBps: 10_000, path: 'hover_then_leave' },
                { atTick: 30, enemyId: 'enemy_dune_skimmer', count: 2, spacingTicks: 25,
                  xFracBps: 2_000, xStepBps: 6_000, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'strafe_h' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 0, enemyId: 'enemy_dune_skimmer', count: 3, spacingTicks: 18,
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
              { atTick: 20, enemyId: 'enemy_mirage_ace', count: 1, spacingTicks: 0,
                xFracBps: 7_200, xStepBps: 0, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'ace_ambush' },
              { atTick: 35, enemyId: 'enemy_dune_skimmer', count: 2, spacingTicks: 25,
                xFracBps: 2_500, xStepBps: 5_000, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'strafe_h' },
              { atTick: 50, enemyId: 'enemy_mirage_ace', count: 1, spacingTicks: 0,
                xFracBps: 2_500, xStepBps: 0, entryOffsetFx: 2_560, hpScaleBps: 10_000,
                path: 'ace_ambush', minThreatRank: 1 },
              { atTick: 65, enemyId: 'enemy_dune_skimmer', count: 2, spacingTicks: 35,
                xFracBps: 1_500, xStepBps: 7_000, entryOffsetFx: 2_560, hpScaleBps: 10_000,
                path: 'strafe_h', coopOnly: true },
            ],
          },
          {
            weight: 1,
            events: [
              { atTick: 0, enemyId: 'enemy_red_blimp', count: 1, spacingTicks: 0,
                xFracBps: 7_000, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
              { atTick: 20, enemyId: 'enemy_dune_skimmer', count: 3, spacingTicks: 20,
                xFracBps: 2_000, xStepBps: 3_000, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'strafe_h' },
              { atTick: 45, enemyId: 'enemy_mirage_ace', count: 1, spacingTicks: 0,
                xFracBps: 7_200, xStepBps: 0, entryOffsetFx: 2_560, hpScaleBps: 10_000,
                path: 'ace_ambush', minThreatRank: 1 },
              { atTick: 70, enemyId: 'enemy_dune_skimmer', count: 2, spacingTicks: 35,
                xFracBps: 1_500, xStepBps: 7_000, entryOffsetFx: 2_560, hpScaleBps: 10_000,
                path: 'strafe_h', coopOnly: true },
            ],
          },
        ],
      },
    },

    /* ---- seg4: Mesa Bastion (600t, oasis active in [114, 156] px) ---- */
    {
      kind: 'fixed_set_piece',
      index: 4,
      durationTicks: 915,
      scrollSpeedFx: SCROLL_BASE_FX,
      events: [
        { atTick: 40, enemyId: 'enemy_rocket_battery', count: 1, spacingTicks: 0,
          xFracBps: 2_400, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 80, enemyId: 'enemy_desert_shutter_bunker', count: 1, spacingTicks: 0,
          xFracBps: 7_600, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        // Desert Convoy #2 -> 5-medal cache arc + 5 medals (east bank).
        { atTick: 150, enemyId: 'enemy_desert_convoy', count: 1, spacingTicks: 0,
          xFracBps: 7_400, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000,
          path: 'scroll_ground', guaranteedDrop: 'medal_cache' },
        // Armored Retrofit Zeppelin -> guaranteed Retrofit Crate.
        { atTick: 230, enemyId: 'enemy_retrofit_zeppelin', count: 1, spacingTicks: 0,
          xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 6_144, hpScaleBps: 10_000, path: 'hover_then_leave' },
        { atTick: 340, enemyId: 'enemy_fuel_depot', count: 1, spacingTicks: 0,
          xFracBps: 2_300, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 380, enemyId: 'enemy_rocket_battery', count: 1, spacingTicks: 0,
          xFracBps: 7_500, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        // Red Blimp #5 -> guaranteed Power pickup.
        { atTick: 430, enemyId: 'enemy_red_blimp', count: 1, spacingTicks: 0,
          xFracBps: 7_000, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
        { atTick: 480, enemyId: 'enemy_dune_skimmer', count: 3, spacingTicks: 20,
          xFracBps: 2_000, xStepBps: 3_000, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'strafe_h' },
      ],
    },

    /* ---- seg5: elastic transit III — Sandstorm Corridor (air only) ---- */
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
                { atTick: 0, enemyId: 'enemy_dune_skimmer', count: 3, spacingTicks: 18,
                  xFracBps: 2_000, xStepBps: 3_000, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'strafe_h' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 0, enemyId: 'enemy_mirage_ace', count: 1, spacingTicks: 0,
                  xFracBps: 3_000, xStepBps: 0, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'ace_ambush' },
                { atTick: 30, enemyId: 'enemy_dune_skimmer', count: 2, spacingTicks: 25,
                  xFracBps: 2_000, xStepBps: 6_000, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'strafe_h' },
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
                { atTick: 0, enemyId: 'enemy_dune_skimmer', count: 4, spacingTicks: 15,
                  xFracBps: 1_800, xStepBps: 2_100, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'strafe_h' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 0, enemyId: 'enemy_missile_corvette', count: 1, spacingTicks: 0,
                  xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
                { atTick: 30, enemyId: 'enemy_dune_skimmer', count: 2, spacingTicks: 25,
                  xFracBps: 2_000, xStepBps: 6_000, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'strafe_h' },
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
              { atTick: 20, enemyId: 'enemy_dune_skimmer', count: 3, spacingTicks: 20,
                xFracBps: 2_000, xStepBps: 3_000, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'strafe_h' },
              { atTick: 45, enemyId: 'enemy_mirage_ace', count: 1, spacingTicks: 0,
                xFracBps: 7_500, xStepBps: 0, entryOffsetFx: 2_560, hpScaleBps: 10_000,
                path: 'ace_ambush', minThreatRank: 1 },
              { atTick: 65, enemyId: 'enemy_dune_skimmer', count: 2, spacingTicks: 35,
                xFracBps: 1_500, xStepBps: 7_000, entryOffsetFx: 2_560, hpScaleBps: 10_000,
                path: 'strafe_h', coopOnly: true },
            ],
          },
          {
            weight: 1,
            events: [
              { atTick: 0, enemyId: 'enemy_red_blimp', count: 1, spacingTicks: 0,
                xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
              { atTick: 20, enemyId: 'enemy_mirage_ace', count: 1, spacingTicks: 0,
                xFracBps: 2_800, xStepBps: 0, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'ace_ambush' },
              { atTick: 35, enemyId: 'enemy_dune_skimmer', count: 2, spacingTicks: 25,
                xFracBps: 2_000, xStepBps: 6_000, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'strafe_h' },
              { atTick: 70, enemyId: 'enemy_dune_skimmer', count: 2, spacingTicks: 35,
                xFracBps: 1_500, xStepBps: 7_000, entryOffsetFx: 2_560, hpScaleBps: 10_000,
                path: 'strafe_h', coopOnly: true },
            ],
          },
        ],
      },
    },

    /* ---- seg6: Dry Bastion Approach (540t) ---- */
    {
      kind: 'fixed_set_piece',
      index: 6,
      durationTicks: 825,
      scrollSpeedFx: SCROLL_BASE_FX,
      events: [
        { atTick: 35, enemyId: 'enemy_desert_shutter_bunker', count: 1, spacingTicks: 0,
          xFracBps: 2_400, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 65, enemyId: 'enemy_desert_shutter_bunker', count: 1, spacingTicks: 0,
          xFracBps: 7_600, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 140, enemyId: 'enemy_rocket_battery', count: 1, spacingTicks: 0,
          xFracBps: 2_800, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 180, enemyId: 'enemy_fuel_depot', count: 1, spacingTicks: 0,
          xFracBps: 7_800, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        // Red Blimp #7 -> safety net / MAX Overcharge before Twin-Hull Leviathan.
        { atTick: 240, enemyId: 'enemy_red_blimp', count: 1, spacingTicks: 0,
          xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
        { atTick: 300, enemyId: 'enemy_mirage_ace', count: 1, spacingTicks: 0,
          xFracBps: 7_200, xStepBps: 0, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'ace_ambush' },
        { atTick: 360, enemyId: 'enemy_rocket_battery', count: 1, spacingTicks: 0,
          xFracBps: 7_200, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 420, enemyId: 'enemy_dune_skimmer', count: 3, spacingTicks: 20,
          xFracBps: 2_000, xStepBps: 3_000, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'strafe_h' },
      ],
    },

    /* ---- seg7: Boss Warning -> S-4 Twin-Hull Desert Leviathan ---- */
    {
      kind: 'boss',
      index: 7,
      bossId: 'boss_s4_twin_leviathan',
      entryTicks: 120,
    },
  ],
};
