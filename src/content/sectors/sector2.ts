// Fire Sharker v1.0 — Sector 2 "Azure Armada" stage script (Act I, 1.0x Salvage).
//
// Elastic-Invariant Surface-Safe X-Corridors (LOCKED CONTRACT):
//   - Open 'water' everywhere except transitionWorldY-anchored coastal islands on
//     segments 1, 3, 5 at left x in [18, 72] px & right x in [198, 252] px
//     (+30..+240 px past segment transitionWorldY).
//   - ALL surface:'sea' units spawn in x in [88, 182] px (xFracBps 3_300..6_700).
//   - ALL surface:'land' units spawn strictly on segments 1, 3, 5 at atTick in [60, 195]
//     in x in [30, 58] px (xFracBps 1_200..2_100) or [212, 240] px (xFracBps 7_900..8_800).
//   - Segments 2, 4, 6 are elastic_transit (air only, ZERO ground/sea/land units).
import { SCROLL_BASE_FX, SCROLL_ELASTIC_MAX_FX, TERRAIN_TILE_FX } from '../../sim/constants';
import type { SectorDef } from '../types';

export const SECTOR_2: SectorDef = {
  id: 'sec_2_azure_armada',
  index: 1,
  actIndex: 1,
  actSalvageBps: 10_000,
  trackId: 'bgm_sector2',
  bossTrackId: 'bgm_boss_act',
  techTier: 1,
  bossId: 'boss_s2_dreadnought',
  clearNoHitBonusSalvage: 75,
  clearXpReward: 150,
  segments: [
    /* ---- seg0: Open-Sea Vanguard (540t, sea + air only, ZERO land) ---- */
    {
      kind: 'fixed_set_piece',
      index: 0,
      durationTicks: 1_140,
      scrollSpeedFx: SCROLL_BASE_FX,
      events: [
        { atTick: 30, enemyId: 'enemy_gunboat', count: 3, spacingTicks: 40,
          xFracBps: 3_600, xStepBps: 1_400, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'sea_drift' },
        { atTick: 90, enemyId: 'enemy_torpedo_bomber', count: 2, spacingTicks: 30,
          xFracBps: 2_500, xStepBps: 5_000, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'dive' },
        { atTick: 120, enemyId: 'enemy_carrier_ace', count: 2, spacingTicks: 40,
          xFracBps: 1_500, xStepBps: 7_000, entryOffsetFx: 2_560, hpScaleBps: 10_000,
          path: 'ace_loop', coopOnly: true },
        { atTick: 180, enemyId: 'enemy_destroyer', count: 1, spacingTicks: 0,
          xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'sea_drift' },
        { atTick: 240, enemyId: 'enemy_carrier_ace', count: 3, spacingTicks: 20,
          xFracBps: 2_500, xStepBps: 2_500, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'ace_loop' },
        // Red Blimp #1 -> guaranteed Power pickup.
        { atTick: 300, enemyId: 'enemy_red_blimp', count: 1, spacingTicks: 0,
          xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
        { atTick: 360, enemyId: 'enemy_gunboat', count: 2, spacingTicks: 50,
          xFracBps: 3_800, xStepBps: 2_400, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'sea_drift' },
        { atTick: 420, enemyId: 'enemy_torpedo_bomber', count: 3, spacingTicks: 25,
          xFracBps: 2_000, xStepBps: 3_000, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'dive' },
      ],
    },

    /* ---- seg1: Coastal Islands I (600t, islands on seg 1 at +30..+240 px) ---- */
    {
      kind: 'fixed_set_piece',
      index: 1,
      durationTicks: 1_140,
      scrollSpeedFx: SCROLL_BASE_FX,
      events: [
        // Island batteries strictly in [30, 58] px (1_200..2_100) and [212, 240] px (7_900..8_800), atTick 60..195.
        { atTick: 70, enemyId: 'enemy_coastal_battery', count: 1, spacingTicks: 0,
          xFracBps: 1_600, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 95, enemyId: 'enemy_coastal_battery', count: 1, spacingTicks: 0,
          xFracBps: 8_400, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 145, enemyId: 'enemy_fuel_depot', count: 1, spacingTicks: 0,
          xFracBps: 1_700, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 175, enemyId: 'enemy_fuel_depot', count: 1, spacingTicks: 0,
          xFracBps: 8_300, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        // Open-channel ships strictly in [88, 182] px (3_300..6_700).
        { atTick: 120, enemyId: 'enemy_gunboat', count: 2, spacingTicks: 50,
          xFracBps: 4_000, xStepBps: 2_000, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'sea_drift' },
        { atTick: 240, enemyId: 'enemy_destroyer', count: 1, spacingTicks: 0,
          xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'sea_drift' },
        // Red Blimp #2 -> guaranteed Power pickup.
        { atTick: 300, enemyId: 'enemy_red_blimp', count: 1, spacingTicks: 0,
          xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
        { atTick: 330, enemyId: 'enemy_carrier_ace', count: 3, spacingTicks: 20,
          xFracBps: 2_000, xStepBps: 3_000, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'ace_loop' },
        { atTick: 360, enemyId: 'enemy_carrier_ace', count: 2, spacingTicks: 30,
          xFracBps: 2_000, xStepBps: 6_000, entryOffsetFx: 2_560, hpScaleBps: 10_000,
          path: 'ace_loop', minThreatRank: 1 },
        { atTick: 420, enemyId: 'enemy_gunboat', count: 2, spacingTicks: 45,
          xFracBps: 3_600, xStepBps: 2_800, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'sea_drift' },
        { atTick: 480, enemyId: 'enemy_torpedo_bomber', count: 2, spacingTicks: 35,
          xFracBps: 3_000, xStepBps: 4_000, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'dive' },
      ],
    },

    /* ---- seg2: elastic transit I (air only, ZERO ground/sea/land) ---- */
    {
      kind: 'elastic_transit',
      index: 2,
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
                { atTick: 0, enemyId: 'enemy_carrier_ace', count: 3, spacingTicks: 18,
                  xFracBps: 2_000, xStepBps: 3_000, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'ace_loop' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 0, enemyId: 'enemy_torpedo_bomber', count: 3, spacingTicks: 20,
                  xFracBps: 2_000, xStepBps: 3_000, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'dive' },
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
                { atTick: 0, enemyId: 'enemy_missile_corvette', count: 1, spacingTicks: 0,
                  xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
                { atTick: 30, enemyId: 'enemy_carrier_ace', count: 2, spacingTicks: 25,
                  xFracBps: 2_500, xStepBps: 5_000, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'ace_loop' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 0, enemyId: 'enemy_scout_fighter', count: 4, spacingTicks: 15,
                  xFracBps: 1_500, xStepBps: 2_300, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'sine' },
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
              { atTick: 0, enemyId: 'enemy_red_blimp', count: 1, spacingTicks: 0,
                xFracBps: 3_000, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
              { atTick: 15, enemyId: 'enemy_torpedo_bomber', count: 2, spacingTicks: 30,
                xFracBps: 2_500, xStepBps: 5_000, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'dive' },
              { atTick: 45, enemyId: 'enemy_carrier_ace', count: 2, spacingTicks: 35,
                xFracBps: 1_500, xStepBps: 7_000, entryOffsetFx: 2_560, hpScaleBps: 10_000,
                path: 'ace_loop', coopOnly: true },
            ],
          },
          {
            weight: 1,
            events: [
              { atTick: 0, enemyId: 'enemy_red_blimp', count: 1, spacingTicks: 0,
                xFracBps: 7_000, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
              { atTick: 15, enemyId: 'enemy_carrier_ace', count: 3, spacingTicks: 20,
                xFracBps: 2_000, xStepBps: 3_000, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'ace_loop' },
              { atTick: 50, enemyId: 'enemy_torpedo_bomber', count: 2, spacingTicks: 35,
                xFracBps: 1_500, xStepBps: 7_000, entryOffsetFx: 2_560, hpScaleBps: 10_000,
                path: 'dive', coopOnly: true },
            ],
          },
        ],
      },
    },

    /* ---- seg3: Coastal Islands II & Sea Convoy (660t, islands at +30..+240 px) ---- */
    {
      kind: 'fixed_set_piece',
      index: 3,
      durationTicks: 1_200,
      scrollSpeedFx: SCROLL_BASE_FX,
      events: [
        // Island land units strictly at atTick 60..195 in left [1_200..2_100] or right [7_900..8_800].
        { atTick: 75, enemyId: 'enemy_coastal_battery', count: 1, spacingTicks: 0,
          xFracBps: 1_700, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 105, enemyId: 'enemy_coastal_battery', count: 1, spacingTicks: 0,
          xFracBps: 8_300, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        // Bomb Depot on left island -> guaranteed Bomb pickup.
        { atTick: 165, enemyId: 'enemy_bomb_depot', count: 1, spacingTicks: 0,
          xFracBps: 1_500, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 185, enemyId: 'enemy_fuel_depot', count: 1, spacingTicks: 0,
          xFracBps: 8_400, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        // Sea Supply Convoy -> Blueprint Fragment + 5 Medals (in open sea corridor [88, 182] px).
        { atTick: 150, enemyId: 'enemy_sea_convoy', count: 1, spacingTicks: 0,
          xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'sea_drift' },
        // Armored Retrofit Zeppelin -> guaranteed Retrofit Crate.
        { atTick: 270, enemyId: 'enemy_retrofit_zeppelin', count: 1, spacingTicks: 0,
          xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 6_144, hpScaleBps: 10_000, path: 'hover_then_leave' },
        { atTick: 340, enemyId: 'enemy_destroyer', count: 2, spacingTicks: 90,
          xFracBps: 3_600, xStepBps: 2_800, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'sea_drift' },
        { atTick: 420, enemyId: 'enemy_torpedo_bomber', count: 3, spacingTicks: 25,
          xFracBps: 2_000, xStepBps: 3_000, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'dive' },
        // Red Blimp #4 -> guaranteed Power pickup.
        { atTick: 480, enemyId: 'enemy_red_blimp', count: 1, spacingTicks: 0,
          xFracBps: 7_200, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
        { atTick: 540, enemyId: 'enemy_gunboat', count: 2, spacingTicks: 40,
          xFracBps: 4_000, xStepBps: 2_000, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'sea_drift' },
      ],
    },

    /* ---- seg4: elastic transit II (air only, ZERO ground/sea/land) ---- */
    {
      kind: 'elastic_transit',
      index: 4,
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
                { atTick: 0, enemyId: 'enemy_carrier_ace', count: 4, spacingTicks: 16,
                  xFracBps: 1_800, xStepBps: 2_100, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'ace_loop' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 0, enemyId: 'enemy_torpedo_bomber', count: 2, spacingTicks: 30,
                  xFracBps: 3_000, xStepBps: 4_000, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'dive' },
                { atTick: 35, enemyId: 'enemy_carrier_ace', count: 2, spacingTicks: 25,
                  xFracBps: 2_000, xStepBps: 6_000, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'ace_loop' },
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
                { atTick: 30, enemyId: 'enemy_carrier_ace', count: 2, spacingTicks: 25,
                  xFracBps: 2_000, xStepBps: 6_000, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'ace_loop' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 0, enemyId: 'enemy_torpedo_bomber', count: 4, spacingTicks: 18,
                  xFracBps: 1_800, xStepBps: 2_100, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'dive' },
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
              // Red Blimp #5 -> guaranteed Power pickup.
              { atTick: 0, enemyId: 'enemy_red_blimp', count: 1, spacingTicks: 0,
                xFracBps: 3_500, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
              { atTick: 20, enemyId: 'enemy_carrier_ace', count: 3, spacingTicks: 20,
                xFracBps: 2_000, xStepBps: 3_000, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'ace_loop' },
              { atTick: 40, enemyId: 'enemy_carrier_ace', count: 2, spacingTicks: 25,
                xFracBps: 2_500, xStepBps: 5_000, entryOffsetFx: 2_560, hpScaleBps: 10_000,
                path: 'ace_loop', minThreatRank: 1 },
              { atTick: 60, enemyId: 'enemy_flank_interceptor', count: 2, spacingTicks: 35,
                xFracBps: 1_000, xStepBps: 8_000, entryOffsetFx: 2_560, hpScaleBps: 10_000,
                path: 'straight', coopOnly: true },
            ],
          },
          {
            weight: 1,
            events: [
              { atTick: 0, enemyId: 'enemy_red_blimp', count: 1, spacingTicks: 0,
                xFracBps: 6_500, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
              { atTick: 20, enemyId: 'enemy_torpedo_bomber', count: 3, spacingTicks: 25,
                xFracBps: 2_000, xStepBps: 3_000, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'dive' },
              { atTick: 45, enemyId: 'enemy_carrier_ace', count: 2, spacingTicks: 25,
                xFracBps: 2_000, xStepBps: 6_000, entryOffsetFx: 2_560, hpScaleBps: 10_000,
                path: 'ace_loop', minThreatRank: 1 },
              { atTick: 70, enemyId: 'enemy_flank_interceptor', count: 2, spacingTicks: 35,
                xFracBps: 1_000, xStepBps: 8_000, entryOffsetFx: 2_560, hpScaleBps: 10_000,
                path: 'straight', coopOnly: true },
            ],
          },
        ],
      },
    },

    /* ---- seg5: Coastal Islands III & Armada Channel (600t, islands at +30..+240 px) ---- */
    {
      kind: 'fixed_set_piece',
      index: 5,
      durationTicks: 1_140,
      scrollSpeedFx: SCROLL_BASE_FX,
      events: [
        // Island batteries strictly at atTick 60..195 in [1_200..2_100] or [7_900..8_800].
        { atTick: 70, enemyId: 'enemy_coastal_battery', count: 1, spacingTicks: 0,
          xFracBps: 1_600, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 95, enemyId: 'enemy_coastal_battery', count: 1, spacingTicks: 0,
          xFracBps: 8_400, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 155, enemyId: 'enemy_fuel_depot', count: 1, spacingTicks: 0,
          xFracBps: 1_800, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        // Second Sea Supply Convoy -> 5-medal cache arc + 5 medals!
        { atTick: 160, enemyId: 'enemy_sea_convoy', count: 1, spacingTicks: 0,
          xFracBps: 4_800, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000,
          path: 'sea_drift', guaranteedDrop: 'medal_cache' },
        { atTick: 240, enemyId: 'enemy_destroyer', count: 2, spacingTicks: 90,
          xFracBps: 3_600, xStepBps: 2_800, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'sea_drift' },
        // Red Blimp #6 -> guaranteed Power pickup (Lv 4 MAX POWER on clean run).
        { atTick: 300, enemyId: 'enemy_red_blimp', count: 1, spacingTicks: 0,
          xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
        { atTick: 360, enemyId: 'enemy_carrier_ace', count: 3, spacingTicks: 20,
          xFracBps: 2_000, xStepBps: 3_000, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'ace_loop' },
        { atTick: 420, enemyId: 'enemy_gunboat', count: 3, spacingTicks: 40,
          xFracBps: 3_500, xStepBps: 1_500, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'sea_drift' },
        { atTick: 480, enemyId: 'enemy_torpedo_bomber', count: 2, spacingTicks: 30,
          xFracBps: 2_500, xStepBps: 5_000, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'dive' },
      ],
    },

    /* ---- seg6: elastic transit III — Dreadnought Approach (air only) ---- */
    {
      kind: 'elastic_transit',
      index: 6,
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
                { atTick: 0, enemyId: 'enemy_carrier_ace', count: 3, spacingTicks: 18,
                  xFracBps: 2_000, xStepBps: 3_000, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'ace_loop' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 0, enemyId: 'enemy_torpedo_bomber', count: 3, spacingTicks: 20,
                  xFracBps: 2_000, xStepBps: 3_000, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'dive' },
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
                { atTick: 0, enemyId: 'enemy_missile_corvette', count: 1, spacingTicks: 0,
                  xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
                { atTick: 30, enemyId: 'enemy_carrier_ace', count: 2, spacingTicks: 25,
                  xFracBps: 2_000, xStepBps: 6_000, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'ace_loop' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 0, enemyId: 'enemy_flank_interceptor', count: 4, spacingTicks: 14,
                  xFracBps: 1_500, xStepBps: 2_300, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'straight' },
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
              // Red Blimp #7 -> safety net / MAX Overcharge before Dreadnought.
              { atTick: 0, enemyId: 'enemy_red_blimp', count: 1, spacingTicks: 0,
                xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
              { atTick: 20, enemyId: 'enemy_carrier_ace', count: 3, spacingTicks: 20,
                xFracBps: 2_000, xStepBps: 3_000, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'ace_loop' },
              { atTick: 45, enemyId: 'enemy_torpedo_bomber', count: 2, spacingTicks: 25,
                xFracBps: 2_500, xStepBps: 5_000, entryOffsetFx: 2_560, hpScaleBps: 10_000,
                path: 'dive', minThreatRank: 1 },
              { atTick: 65, enemyId: 'enemy_carrier_ace', count: 2, spacingTicks: 35,
                xFracBps: 1_500, xStepBps: 7_000, entryOffsetFx: 2_560, hpScaleBps: 10_000,
                path: 'ace_loop', coopOnly: true },
            ],
          },
          {
            weight: 1,
            events: [
              { atTick: 0, enemyId: 'enemy_red_blimp', count: 1, spacingTicks: 0,
                xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
              { atTick: 20, enemyId: 'enemy_torpedo_bomber', count: 3, spacingTicks: 22,
                xFracBps: 2_000, xStepBps: 3_000, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'dive' },
              { atTick: 45, enemyId: 'enemy_carrier_ace', count: 2, spacingTicks: 25,
                xFracBps: 2_000, xStepBps: 6_000, entryOffsetFx: 2_560, hpScaleBps: 10_000,
                path: 'ace_loop', minThreatRank: 1 },
              { atTick: 70, enemyId: 'enemy_carrier_ace', count: 2, spacingTicks: 35,
                xFracBps: 1_500, xStepBps: 7_000, entryOffsetFx: 2_560, hpScaleBps: 10_000,
                path: 'ace_loop', coopOnly: true },
            ],
          },
        ],
      },
    },

    /* ---- seg7: Boss Warning -> S-2 Dreadnought Battleship ---- */
    {
      kind: 'boss',
      index: 7,
      bossId: 'boss_s2_dreadnought',
      entryTicks: 120,
    },
  ],
};
