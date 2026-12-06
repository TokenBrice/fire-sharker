// Fire Sharker v1.0 — Sector 3 "Foundry Rail Corridor" stage script (Act II, 1.3x Salvage).
//
// Elastic-Invariant Surface-Safe X-Corridors (LOCKED CONTRACT):
//   - Dual side 'slag' troughs strictly at x in [0, 34] and [236, 270] px.
//   - 3 vertical steel 'rail' tracks at x = 68 ([60, 76]), 135 ([127, 143]), 202 ([194, 210]) px
//     across all segments (xFracBps = 2_519, 5_000, 7_481).
//   - ALL path:'rail' units spawn strictly at x in {68, 135, 202} px.
//   - ALL non-rail 'land' units spawn strictly in x in [44, 226] px (xFracBps 1_700..8_300)
//     with moveSpeedFx: 0 so they never drift into the side slag troughs.
import { SCROLL_BASE_FX, SCROLL_ELASTIC_MAX_FX, TERRAIN_TILE_FX } from '../../sim/constants';
import { BGM_BOSS_SECTOR, type SectorDef } from '../types';

const RAIL_LEFT_BPS = 2_519;   // 68.01 px
const RAIL_CENTER_BPS = 5_000; // 135.00 px
const RAIL_RIGHT_BPS = 7_481;  // 201.98 px

export const SECTOR_3: SectorDef = {
  id: 'sec_3_foundry_rail',
  index: 2,
  actIndex: 2,
  actSalvageBps: 13_000,
  trackId: 'bgm_sector3',
  bossTrackId: BGM_BOSS_SECTOR,
  techTier: 2,
  bossId: 'boss_s3_rail_fortress',
  clearNoHitBonusSalvage: 90,
  clearXpReward: 180,
  segments: [
    /* ---- seg0: Foundry Yard Entry (600t) ---- */
    {
      kind: 'fixed_set_piece',
      index: 0,
      durationTicks: 900,
      scrollSpeedFx: SCROLL_BASE_FX,
      events: [
        // Armored 3-car train on left track (x = 68 px).
        { atTick: 30, enemyId: 'enemy_rail_locomotive', count: 1, spacingTicks: 0,
          xFracBps: RAIL_LEFT_BPS, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'rail' },
        { atTick: 75, enemyId: 'enemy_rail_flak_car', count: 1, spacingTicks: 0,
          xFracBps: RAIL_LEFT_BPS, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'rail' },
        { atTick: 120, enemyId: 'enemy_rail_cannon_car', count: 1, spacingTicks: 0,
          xFracBps: RAIL_LEFT_BPS, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'rail' },
        { atTick: 120, enemyId: 'enemy_foundry_interceptor', count: 3, spacingTicks: 25,
          xFracBps: 2_000, xStepBps: 3_000, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'strafe_h' },
        { atTick: 150, enemyId: 'enemy_foundry_interceptor', count: 2, spacingTicks: 35,
          xFracBps: 1_500, xStepBps: 7_000, entryOffsetFx: 2_560, hpScaleBps: 10_000,
          path: 'strafe_h', coopOnly: true },
        { atTick: 210, enemyId: 'enemy_heavy_crawler', count: 1, spacingTicks: 0,
          xFracBps: 6_400, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 240, enemyId: 'enemy_fuel_depot', count: 1, spacingTicks: 0,
          xFracBps: 3_700, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        // Red Blimp #1 -> guaranteed Power pickup.
        { atTick: 300, enemyId: 'enemy_red_blimp', count: 1, spacingTicks: 0,
          xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
        { atTick: 360, enemyId: 'enemy_slag_minelayer', count: 1, spacingTicks: 0,
          xFracBps: 2_500, xStepBps: 0, entryOffsetFx: 3_072, hpScaleBps: 10_000, path: 'strafe_h' },
        { atTick: 420, enemyId: 'enemy_rail_flak_car', count: 1, spacingTicks: 0,
          xFracBps: RAIL_RIGHT_BPS, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'rail' },
        { atTick: 465, enemyId: 'enemy_rail_cannon_car', count: 1, spacingTicks: 0,
          xFracBps: RAIL_RIGHT_BPS, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'rail' },
        { atTick: 500, enemyId: 'enemy_foundry_interceptor', count: 3, spacingTicks: 20,
          xFracBps: 2_500, xStepBps: 2_500, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'strafe_h' },
      ],
    },

    /* ---- seg1: elastic transit I (air only, ZERO ground units) ---- */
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
                { atTick: 0, enemyId: 'enemy_foundry_interceptor', count: 3, spacingTicks: 18,
                  xFracBps: 2_000, xStepBps: 3_000, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'strafe_h' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 0, enemyId: 'enemy_slag_minelayer', count: 1, spacingTicks: 0,
                  xFracBps: 3_000, xStepBps: 0, entryOffsetFx: 3_072, hpScaleBps: 10_000, path: 'strafe_h' },
                { atTick: 30, enemyId: 'enemy_foundry_interceptor', count: 2, spacingTicks: 25,
                  xFracBps: 2_500, xStepBps: 5_000, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'strafe_h' },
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
                { atTick: 0, enemyId: 'enemy_slag_minelayer', count: 1, spacingTicks: 0,
                  xFracBps: 7_000, xStepBps: 0, entryOffsetFx: 3_072, hpScaleBps: 10_000, path: 'strafe_h' },
                { atTick: 25, enemyId: 'enemy_scout_fighter', count: 3, spacingTicks: 18,
                  xFracBps: 2_000, xStepBps: 3_000, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'dive' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 0, enemyId: 'enemy_foundry_interceptor', count: 4, spacingTicks: 14,
                  xFracBps: 1_800, xStepBps: 2_100, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'strafe_h' },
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
                { atTick: 0, enemyId: 'enemy_missile_corvette', count: 2, spacingTicks: 75,
                  xFracBps: 3_000, xStepBps: 4_000, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 0, enemyId: 'enemy_heavy_gunship', count: 1, spacingTicks: 0,
                  xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 6_144, hpScaleBps: 10_000, path: 'hover_then_leave' },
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
              { atTick: 20, enemyId: 'enemy_foundry_interceptor', count: 3, spacingTicks: 20,
                xFracBps: 2_000, xStepBps: 3_000, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'strafe_h' },
              { atTick: 50, enemyId: 'enemy_foundry_interceptor', count: 2, spacingTicks: 35,
                xFracBps: 1_500, xStepBps: 7_000, entryOffsetFx: 2_560, hpScaleBps: 10_000,
                path: 'strafe_h', coopOnly: true },
            ],
          },
          {
            weight: 1,
            events: [
              { atTick: 0, enemyId: 'enemy_red_blimp', count: 1, spacingTicks: 0,
                xFracBps: 7_000, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
              { atTick: 20, enemyId: 'enemy_slag_minelayer', count: 1, spacingTicks: 0,
                xFracBps: 2_500, xStepBps: 0, entryOffsetFx: 3_072, hpScaleBps: 10_000, path: 'strafe_h' },
              { atTick: 35, enemyId: 'enemy_foundry_interceptor', count: 2, spacingTicks: 25,
                xFracBps: 2_000, xStepBps: 6_000, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'strafe_h' },
              { atTick: 65, enemyId: 'enemy_foundry_interceptor', count: 2, spacingTicks: 35,
                xFracBps: 1_500, xStepBps: 7_000, entryOffsetFx: 2_560, hpScaleBps: 10_000,
                path: 'strafe_h', coopOnly: true },
            ],
          },
        ],
      },
    },

    /* ---- seg2: Triple-Track Rail Convoy (600t) ---- */
    {
      kind: 'fixed_set_piece',
      index: 2,
      durationTicks: 900,
      scrollSpeedFx: SCROLL_BASE_FX,
      events: [
        // Armored Supply Locomotive on center track -> Blueprint Fragment + 2 Medals.
        { atTick: 40, enemyId: 'enemy_rail_locomotive', count: 1, spacingTicks: 0,
          xFracBps: RAIL_CENTER_BPS, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000,
          path: 'rail', guaranteedDrop: 'blueprint_fragment' },
        { atTick: 85, enemyId: 'enemy_rail_flak_car', count: 1, spacingTicks: 0,
          xFracBps: RAIL_CENTER_BPS, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'rail' },
        { atTick: 130, enemyId: 'enemy_rail_cannon_car', count: 1, spacingTicks: 0,
          xFracBps: RAIL_CENTER_BPS, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'rail' },
        // Crawlers & depots strictly in [44, 226] px (1_700..8_300).
        { atTick: 150, enemyId: 'enemy_heavy_crawler', count: 1, spacingTicks: 0,
          xFracBps: 3_700, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 190, enemyId: 'enemy_fuel_depot', count: 2, spacingTicks: 70,
          xFracBps: 2_000, xStepBps: 6_000, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        // Red Blimp #3 -> guaranteed Power pickup.
        { atTick: 280, enemyId: 'enemy_red_blimp', count: 1, spacingTicks: 0,
          xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
        { atTick: 320, enemyId: 'enemy_slag_minelayer', count: 1, spacingTicks: 0,
          xFracBps: 7_500, xStepBps: 0, entryOffsetFx: 3_072, hpScaleBps: 10_000, path: 'strafe_h' },
        { atTick: 360, enemyId: 'enemy_heavy_crawler', count: 1, spacingTicks: 0,
          xFracBps: 6_300, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        // Bomb Depot -> guaranteed Bomb pickup.
        { atTick: 420, enemyId: 'enemy_bomb_depot', count: 1, spacingTicks: 0,
          xFracBps: 3_700, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 450, enemyId: 'enemy_rail_locomotive', count: 1, spacingTicks: 0,
          xFracBps: RAIL_LEFT_BPS, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'rail' },
        { atTick: 495, enemyId: 'enemy_rail_cannon_car', count: 1, spacingTicks: 0,
          xFracBps: RAIL_RIGHT_BPS, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'rail' },
        { atTick: 510, enemyId: 'enemy_foundry_interceptor', count: 2, spacingTicks: 25,
          xFracBps: 2_500, xStepBps: 5_000, entryOffsetFx: 2_560, hpScaleBps: 10_000,
          path: 'strafe_h', minThreatRank: 1 },
      ],
    },

    /* ---- seg3: elastic transit II (air only, ZERO ground units) ---- */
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
                { atTick: 0, enemyId: 'enemy_foundry_interceptor', count: 4, spacingTicks: 15,
                  xFracBps: 1_800, xStepBps: 2_100, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'strafe_h' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 0, enemyId: 'enemy_slag_minelayer', count: 2, spacingTicks: 50,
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
                { atTick: 0, enemyId: 'enemy_heavy_gunship', count: 1, spacingTicks: 0,
                  xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 6_144, hpScaleBps: 10_000, path: 'hover_then_leave' },
                { atTick: 30, enemyId: 'enemy_foundry_interceptor', count: 2, spacingTicks: 25,
                  xFracBps: 2_000, xStepBps: 6_000, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'strafe_h' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 0, enemyId: 'enemy_missile_corvette', count: 2, spacingTicks: 70,
                  xFracBps: 3_000, xStepBps: 4_000, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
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
                { atTick: 0, enemyId: 'enemy_missile_corvette', count: 2, spacingTicks: 75,
                  xFracBps: 3_000, xStepBps: 4_000, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 0, enemyId: 'enemy_heavy_gunship', count: 1, spacingTicks: 0,
                  xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 6_144, hpScaleBps: 10_000, path: 'hover_then_leave' },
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
              { atTick: 20, enemyId: 'enemy_slag_minelayer', count: 1, spacingTicks: 0,
                xFracBps: 7_000, xStepBps: 0, entryOffsetFx: 3_072, hpScaleBps: 10_000, path: 'strafe_h' },
              { atTick: 35, enemyId: 'enemy_foundry_interceptor', count: 2, spacingTicks: 25,
                xFracBps: 2_500, xStepBps: 5_000, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'strafe_h' },
              { atTick: 50, enemyId: 'enemy_foundry_interceptor', count: 2, spacingTicks: 25,
                xFracBps: 2_000, xStepBps: 6_000, entryOffsetFx: 2_560, hpScaleBps: 10_000,
                path: 'strafe_h', minThreatRank: 1 },
              { atTick: 65, enemyId: 'enemy_foundry_interceptor', count: 2, spacingTicks: 35,
                xFracBps: 1_500, xStepBps: 7_000, entryOffsetFx: 2_560, hpScaleBps: 10_000,
                path: 'strafe_h', coopOnly: true },
            ],
          },
          {
            weight: 1,
            events: [
              { atTick: 0, enemyId: 'enemy_red_blimp', count: 1, spacingTicks: 0,
                xFracBps: 7_000, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
              { atTick: 20, enemyId: 'enemy_foundry_interceptor', count: 3, spacingTicks: 20,
                xFracBps: 2_000, xStepBps: 3_000, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'strafe_h' },
              { atTick: 45, enemyId: 'enemy_slag_minelayer', count: 1, spacingTicks: 0,
                xFracBps: 3_000, xStepBps: 0, entryOffsetFx: 3_072, hpScaleBps: 10_000,
                path: 'strafe_h', minThreatRank: 1 },
              { atTick: 70, enemyId: 'enemy_foundry_interceptor', count: 2, spacingTicks: 35,
                xFracBps: 1_500, xStepBps: 7_000, entryOffsetFx: 2_560, hpScaleBps: 10_000,
                path: 'strafe_h', coopOnly: true },
            ],
          },
        ],
      },
    },

    /* ---- seg4: Slag-Forge Depot (600t) ---- */
    {
      kind: 'fixed_set_piece',
      index: 4,
      durationTicks: 900,
      scrollSpeedFx: SCROLL_BASE_FX,
      events: [
        // Medal-Cache Armored Locomotive on right track -> 5-medal arc + 2 medals.
        { atTick: 40, enemyId: 'enemy_rail_locomotive', count: 1, spacingTicks: 0,
          xFracBps: RAIL_RIGHT_BPS, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000,
          path: 'rail', guaranteedDrop: 'medal_cache' },
        { atTick: 85, enemyId: 'enemy_rail_flak_car', count: 1, spacingTicks: 0,
          xFracBps: RAIL_RIGHT_BPS, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'rail' },
        { atTick: 120, enemyId: 'enemy_heavy_crawler', count: 2, spacingTicks: 90,
          xFracBps: 3_700, xStepBps: 2_600, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        // Armored Retrofit Zeppelin -> guaranteed Retrofit Crate.
        { atTick: 220, enemyId: 'enemy_retrofit_zeppelin', count: 1, spacingTicks: 0,
          xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 6_144, hpScaleBps: 10_000, path: 'hover_then_leave' },
        { atTick: 320, enemyId: 'enemy_rail_locomotive', count: 1, spacingTicks: 0,
          xFracBps: RAIL_LEFT_BPS, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'rail' },
        { atTick: 365, enemyId: 'enemy_rail_cannon_car', count: 1, spacingTicks: 0,
          xFracBps: RAIL_LEFT_BPS, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'rail' },
        // Red Blimp #5 -> guaranteed Power pickup.
        { atTick: 420, enemyId: 'enemy_red_blimp', count: 1, spacingTicks: 0,
          xFracBps: 7_200, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
        { atTick: 460, enemyId: 'enemy_fuel_depot', count: 1, spacingTicks: 0,
          xFracBps: 6_300, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 500, enemyId: 'enemy_foundry_interceptor', count: 3, spacingTicks: 20,
          xFracBps: 2_000, xStepBps: 3_000, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'strafe_h' },
      ],
    },

    /* ---- seg5: elastic transit III (air only, ZERO ground units) ---- */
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
                { atTick: 0, enemyId: 'enemy_foundry_interceptor', count: 3, spacingTicks: 18,
                  xFracBps: 2_000, xStepBps: 3_000, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'strafe_h' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 0, enemyId: 'enemy_slag_minelayer', count: 1, spacingTicks: 0,
                  xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 3_072, hpScaleBps: 10_000, path: 'strafe_h' },
                { atTick: 30, enemyId: 'enemy_flank_interceptor', count: 2, spacingTicks: 25,
                  xFracBps: 2_000, xStepBps: 6_000, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'straight' },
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
                { atTick: 0, enemyId: 'enemy_foundry_interceptor', count: 4, spacingTicks: 15,
                  xFracBps: 1_800, xStepBps: 2_100, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'strafe_h' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 0, enemyId: 'enemy_missile_corvette', count: 1, spacingTicks: 0,
                  xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
                { atTick: 30, enemyId: 'enemy_foundry_interceptor', count: 2, spacingTicks: 25,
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
                { atTick: 0, enemyId: 'enemy_missile_corvette', count: 2, spacingTicks: 75,
                  xFracBps: 3_000, xStepBps: 4_000, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 0, enemyId: 'enemy_heavy_gunship', count: 1, spacingTicks: 0,
                  xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 6_144, hpScaleBps: 10_000, path: 'hover_then_leave' },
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
              { atTick: 20, enemyId: 'enemy_foundry_interceptor', count: 3, spacingTicks: 20,
                xFracBps: 2_000, xStepBps: 3_000, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'strafe_h' },
              { atTick: 45, enemyId: 'enemy_slag_minelayer', count: 1, spacingTicks: 0,
                xFracBps: 7_000, xStepBps: 0, entryOffsetFx: 3_072, hpScaleBps: 10_000,
                path: 'strafe_h', minThreatRank: 1 },
              { atTick: 65, enemyId: 'enemy_foundry_interceptor', count: 2, spacingTicks: 35,
                xFracBps: 1_500, xStepBps: 7_000, entryOffsetFx: 2_560, hpScaleBps: 10_000,
                path: 'strafe_h', coopOnly: true },
            ],
          },
          {
            weight: 1,
            events: [
              { atTick: 0, enemyId: 'enemy_red_blimp', count: 1, spacingTicks: 0,
                xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
              { atTick: 20, enemyId: 'enemy_slag_minelayer', count: 1, spacingTicks: 0,
                xFracBps: 3_000, xStepBps: 0, entryOffsetFx: 3_072, hpScaleBps: 10_000, path: 'strafe_h' },
              { atTick: 35, enemyId: 'enemy_foundry_interceptor', count: 2, spacingTicks: 25,
                xFracBps: 2_000, xStepBps: 6_000, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'strafe_h' },
              { atTick: 70, enemyId: 'enemy_foundry_interceptor', count: 2, spacingTicks: 35,
                xFracBps: 1_500, xStepBps: 7_000, entryOffsetFx: 2_560, hpScaleBps: 10_000,
                path: 'strafe_h', coopOnly: true },
            ],
          },
        ],
      },
    },

    /* ---- seg6: Rail-Fortress Approach (540t) ---- */
    {
      kind: 'fixed_set_piece',
      index: 6,
      durationTicks: 840,
      scrollSpeedFx: SCROLL_BASE_FX,
      events: [
        { atTick: 30, enemyId: 'enemy_rail_locomotive', count: 1, spacingTicks: 0,
          xFracBps: RAIL_CENTER_BPS, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'rail' },
        { atTick: 75, enemyId: 'enemy_rail_cannon_car', count: 1, spacingTicks: 0,
          xFracBps: RAIL_LEFT_BPS, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'rail' },
        { atTick: 120, enemyId: 'enemy_rail_cannon_car', count: 1, spacingTicks: 0,
          xFracBps: RAIL_RIGHT_BPS, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'rail' },
        { atTick: 160, enemyId: 'enemy_heavy_crawler', count: 2, spacingTicks: 90,
          xFracBps: 3_700, xStepBps: 2_600, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        // Red Blimp #7 -> safety net / MAX Overcharge before Rail-Fortress.
        { atTick: 240, enemyId: 'enemy_red_blimp', count: 1, spacingTicks: 0,
          xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
        { atTick: 300, enemyId: 'enemy_fuel_depot', count: 1, spacingTicks: 0,
          xFracBps: 2_000, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 340, enemyId: 'enemy_rail_flak_car', count: 1, spacingTicks: 0,
          xFracBps: RAIL_CENTER_BPS, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'rail' },
        { atTick: 380, enemyId: 'enemy_slag_minelayer', count: 1, spacingTicks: 0,
          xFracBps: 2_500, xStepBps: 0, entryOffsetFx: 3_072, hpScaleBps: 10_000, path: 'strafe_h' },
        { atTick: 430, enemyId: 'enemy_foundry_interceptor', count: 3, spacingTicks: 20,
          xFracBps: 2_000, xStepBps: 3_000, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'strafe_h' },
      ],
    },

    /* ---- seg7: Boss Warning -> S-3 Armored Rail-Fortress ---- */
    {
      kind: 'boss',
      index: 7,
      bossId: 'boss_s3_rail_fortress',
      entryTicks: 120,
    },
  ],
};
