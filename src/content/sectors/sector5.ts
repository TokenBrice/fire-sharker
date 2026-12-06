// Fire Sharker v1.0 — Sector 5 "Frostbound Perimeter" stage script (Act III, 1.6x Salvage).
//
// Elastic-Invariant Surface-Safe X-Corridors (LOCKED CONTRACT):
//   - Central dark-cobalt glacial crevasse corridor ('water') strictly in x in [112, 158] px.
//   - Twilight snow/ice shelves ('ice'/'concrete') on west [20, 102] and east [168, 250] px.
//   - ALL S5 ground enemies (`enemy_radar_spire`, `enemy_turret_grid_node`, `enemy_fuel_depot`,
//     `enemy_bomb_depot`) spawn strictly in x in [32, 96] px (xFracBps 1_200..3_500) OR
//     x in [174, 238] px (xFracBps 6_500..8_800) with moveSpeedFx: 0.
//   - Elastic transit segments (1, 3, 5) are strictly air-only (ZERO ground spawns).
import { SCROLL_BASE_FX, SCROLL_ELASTIC_MAX_FX, TERRAIN_TILE_FX } from '../../sim/constants';
import { BGM_BOSS_SECTOR, type SectorDef } from '../types';

export const SECTOR_5: SectorDef = {
  id: 'sec_5_frostbound_perimeter',
  index: 4,
  actIndex: 3,
  actSalvageBps: 16_000,
  trackId: 'bgm_sector5',
  bossTrackId: BGM_BOSS_SECTOR,
  techTier: 3,
  bossId: 'boss_s5_cryo_carrier',
  clearNoHitBonusSalvage: 120,
  clearXpReward: 240,
  segments: [
    /* ---- seg0: Frostbound Perimeter Outpost ---- */
    {
      kind: 'fixed_set_piece',
      index: 0,
      durationTicks: 1_020,
      scrollSpeedFx: SCROLL_BASE_FX,
      events: [
        // Radar Spire on west ice shelf [1_200..3_500]; destroys escort fire-rate boost when knocked out.
        { atTick: 40, enemyId: 'enemy_radar_spire', count: 1, spacingTicks: 0,
          xFracBps: 2_300, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 80, enemyId: 'enemy_turret_grid_node', count: 1, spacingTicks: 0,
          xFracBps: 7_700, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 120, enemyId: 'enemy_cryo_interceptor', count: 3, spacingTicks: 22,
          xFracBps: 2_000, xStepBps: 3_000, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'ace_loop' },
        { atTick: 160, enemyId: 'enemy_cryo_interceptor', count: 2, spacingTicks: 35,
          xFracBps: 1_500, xStepBps: 7_000, entryOffsetFx: 2_560, hpScaleBps: 10_000,
          path: 'ace_loop', coopOnly: true },
        { atTick: 210, enemyId: 'enemy_fuel_depot', count: 1, spacingTicks: 0,
          xFracBps: 2_200, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 260, enemyId: 'enemy_cryo_mine_drone', count: 1, spacingTicks: 0,
          xFracBps: 7_000, xStepBps: 0, entryOffsetFx: 3_072, hpScaleBps: 10_000, path: 'strafe_h' },
        // Red Blimp #1 -> guaranteed Power pickup.
        { atTick: 320, enemyId: 'enemy_red_blimp', count: 1, spacingTicks: 0,
          xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
        { atTick: 380, enemyId: 'enemy_turret_grid_node', count: 1, spacingTicks: 0,
          xFracBps: 7_400, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 440, enemyId: 'enemy_cryo_interceptor', count: 3, spacingTicks: 20,
          xFracBps: 2_500, xStepBps: 2_500, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'ace_loop' },
      ],
    },

    /* ---- seg1: elastic transit I — Glacial Ridge (air only, ZERO ground) ---- */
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
                { atTick: 0, enemyId: 'enemy_cryo_interceptor', count: 3, spacingTicks: 18,
                  xFracBps: 2_000, xStepBps: 3_000, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'ace_loop' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 0, enemyId: 'enemy_cryo_mine_drone', count: 1, spacingTicks: 0,
                  xFracBps: 3_000, xStepBps: 0, entryOffsetFx: 3_072, hpScaleBps: 10_000, path: 'strafe_h' },
                { atTick: 30, enemyId: 'enemy_cryo_interceptor', count: 2, spacingTicks: 25,
                  xFracBps: 2_500, xStepBps: 5_000, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'ace_loop' },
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
                { atTick: 0, enemyId: 'enemy_glacier_gunship', count: 1, spacingTicks: 0,
                  xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 6_144, hpScaleBps: 10_000, path: 'hover_then_leave' },
                { atTick: 30, enemyId: 'enemy_cryo_interceptor', count: 2, spacingTicks: 25,
                  xFracBps: 2_000, xStepBps: 6_000, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'ace_loop' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 0, enemyId: 'enemy_cryo_interceptor', count: 4, spacingTicks: 16,
                  xFracBps: 1_800, xStepBps: 2_100, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'ace_loop' },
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
              { atTick: 20, enemyId: 'enemy_cryo_interceptor', count: 3, spacingTicks: 20,
                xFracBps: 2_000, xStepBps: 3_000, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'ace_loop' },
              { atTick: 50, enemyId: 'enemy_cryo_interceptor', count: 2, spacingTicks: 35,
                xFracBps: 1_500, xStepBps: 7_000, entryOffsetFx: 2_560, hpScaleBps: 10_000,
                path: 'ace_loop', coopOnly: true },
            ],
          },
          {
            weight: 1,
            events: [
              { atTick: 0, enemyId: 'enemy_red_blimp', count: 1, spacingTicks: 0,
                xFracBps: 7_000, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
              { atTick: 20, enemyId: 'enemy_cryo_mine_drone', count: 1, spacingTicks: 0,
                xFracBps: 3_200, xStepBps: 0, entryOffsetFx: 3_072, hpScaleBps: 10_000, path: 'strafe_h' },
              { atTick: 40, enemyId: 'enemy_cryo_interceptor', count: 2, spacingTicks: 25,
                xFracBps: 2_000, xStepBps: 6_000, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'ace_loop' },
              { atTick: 65, enemyId: 'enemy_cryo_interceptor', count: 2, spacingTicks: 35,
                xFracBps: 1_500, xStepBps: 7_000, entryOffsetFx: 2_560, hpScaleBps: 10_000,
                path: 'ace_loop', coopOnly: true },
            ],
          },
        ],
      },
    },

    /* ---- seg2: Radar Spire Crevasse Bridge ---- */
    {
      kind: 'fixed_set_piece',
      index: 2,
      durationTicks: 1_020,
      scrollSpeedFx: SCROLL_BASE_FX,
      events: [
        // All ground spawns strictly in west [1_200..3_500] or east [6_500..8_800].
        { atTick: 40, enemyId: 'enemy_radar_spire', count: 1, spacingTicks: 0,
          xFracBps: 7_600, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 80, enemyId: 'enemy_turret_grid_node', count: 1, spacingTicks: 0,
          xFracBps: 2_400, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        // Glacier Heavy Gunship carrying Blueprint Fragment.
        { atTick: 140, enemyId: 'enemy_glacier_gunship', count: 1, spacingTicks: 0,
          xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 6_144, hpScaleBps: 10_000,
          path: 'hover_then_leave', guaranteedDrop: 'blueprint_fragment' },
        { atTick: 200, enemyId: 'enemy_fuel_depot', count: 1, spacingTicks: 0,
          xFracBps: 7_800, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        // Red Blimp #3 -> guaranteed Power pickup.
        { atTick: 270, enemyId: 'enemy_red_blimp', count: 1, spacingTicks: 0,
          xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
        { atTick: 320, enemyId: 'enemy_cryo_mine_drone', count: 1, spacingTicks: 0,
          xFracBps: 2_800, xStepBps: 0, entryOffsetFx: 3_072, hpScaleBps: 10_000,
          path: 'strafe_h', guaranteedDrop: 'medal_cache' },
        { atTick: 370, enemyId: 'enemy_turret_grid_node', count: 1, spacingTicks: 0,
          xFracBps: 7_200, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        // Bomb Depot on west ice shelf -> guaranteed Bomb pickup.
        { atTick: 420, enemyId: 'enemy_bomb_depot', count: 1, spacingTicks: 0,
          xFracBps: 2_200, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 470, enemyId: 'enemy_fuel_depot', count: 1, spacingTicks: 0,
          xFracBps: 2_800, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 500, enemyId: 'enemy_cryo_interceptor', count: 2, spacingTicks: 25,
          xFracBps: 2_500, xStepBps: 5_000, entryOffsetFx: 2_560, hpScaleBps: 10_000,
          path: 'ace_loop', minThreatRank: 1 },
      ],
    },

    /* ---- seg3: elastic transit II — Crevasse Gauntlet (air only, ZERO ground) ---- */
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
                { atTick: 0, enemyId: 'enemy_cryo_interceptor', count: 4, spacingTicks: 16,
                  xFracBps: 1_800, xStepBps: 2_100, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'ace_loop' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 0, enemyId: 'enemy_cryo_mine_drone', count: 2, spacingTicks: 40,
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
                { atTick: 0, enemyId: 'enemy_glacier_gunship', count: 1, spacingTicks: 0,
                  xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 6_144, hpScaleBps: 10_000, path: 'hover_then_leave' },
                { atTick: 30, enemyId: 'enemy_cryo_interceptor', count: 2, spacingTicks: 25,
                  xFracBps: 2_000, xStepBps: 6_000, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'ace_loop' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 0, enemyId: 'enemy_cryo_interceptor', count: 3, spacingTicks: 18,
                  xFracBps: 2_000, xStepBps: 3_000, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'ace_loop' },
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
              { atTick: 20, enemyId: 'enemy_cryo_mine_drone', count: 1, spacingTicks: 0,
                xFracBps: 7_200, xStepBps: 0, entryOffsetFx: 3_072, hpScaleBps: 10_000, path: 'strafe_h' },
              { atTick: 35, enemyId: 'enemy_cryo_interceptor', count: 2, spacingTicks: 25,
                xFracBps: 2_500, xStepBps: 5_000, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'ace_loop' },
              { atTick: 50, enemyId: 'enemy_cryo_interceptor', count: 1, spacingTicks: 0,
                xFracBps: 2_500, xStepBps: 0, entryOffsetFx: 2_560, hpScaleBps: 10_000,
                path: 'ace_loop', minThreatRank: 2 },
              { atTick: 65, enemyId: 'enemy_cryo_interceptor', count: 2, spacingTicks: 35,
                xFracBps: 1_500, xStepBps: 7_000, entryOffsetFx: 2_560, hpScaleBps: 10_000,
                path: 'ace_loop', coopOnly: true },
            ],
          },
          {
            weight: 1,
            events: [
              { atTick: 0, enemyId: 'enemy_red_blimp', count: 1, spacingTicks: 0,
                xFracBps: 7_000, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
              { atTick: 20, enemyId: 'enemy_cryo_interceptor', count: 3, spacingTicks: 20,
                xFracBps: 2_000, xStepBps: 3_000, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'ace_loop' },
              { atTick: 45, enemyId: 'enemy_cryo_mine_drone', count: 1, spacingTicks: 0,
                xFracBps: 7_200, xStepBps: 0, entryOffsetFx: 3_072, hpScaleBps: 10_000,
                path: 'strafe_h', minThreatRank: 2 },
              { atTick: 70, enemyId: 'enemy_cryo_interceptor', count: 2, spacingTicks: 35,
                xFracBps: 1_500, xStepBps: 7_000, entryOffsetFx: 2_560, hpScaleBps: 10_000,
                path: 'ace_loop', coopOnly: true },
            ],
          },
        ],
      },
    },

    /* ---- seg4: Arctic Citadel Grid ---- */
    {
      kind: 'fixed_set_piece',
      index: 4,
      durationTicks: 1_020,
      scrollSpeedFx: SCROLL_BASE_FX,
      events: [
        { atTick: 40, enemyId: 'enemy_radar_spire', count: 1, spacingTicks: 0,
          xFracBps: 2_400, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 80, enemyId: 'enemy_turret_grid_node', count: 1, spacingTicks: 0,
          xFracBps: 7_600, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 150, enemyId: 'enemy_fuel_depot', count: 1, spacingTicks: 0,
          xFracBps: 7_400, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000,
          path: 'scroll_ground', guaranteedDrop: 'medal_cache' },
        // Armored Retrofit Zeppelin -> guaranteed Retrofit Crate.
        { atTick: 230, enemyId: 'enemy_retrofit_zeppelin', count: 1, spacingTicks: 0,
          xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 6_144, hpScaleBps: 10_000, path: 'hover_then_leave' },
        { atTick: 340, enemyId: 'enemy_fuel_depot', count: 1, spacingTicks: 0,
          xFracBps: 2_300, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 380, enemyId: 'enemy_turret_grid_node', count: 1, spacingTicks: 0,
          xFracBps: 7_500, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        // Red Blimp #5 -> guaranteed Power pickup.
        { atTick: 430, enemyId: 'enemy_red_blimp', count: 1, spacingTicks: 0,
          xFracBps: 7_000, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
        { atTick: 480, enemyId: 'enemy_cryo_interceptor', count: 3, spacingTicks: 20,
          xFracBps: 2_000, xStepBps: 3_000, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'ace_loop' },
      ],
    },

    /* ---- seg5: elastic transit III — Frozen Approach (air only, ZERO ground) ---- */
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
                { atTick: 0, enemyId: 'enemy_cryo_interceptor', count: 3, spacingTicks: 18,
                  xFracBps: 2_000, xStepBps: 3_000, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'ace_loop' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 0, enemyId: 'enemy_cryo_mine_drone', count: 1, spacingTicks: 0,
                  xFracBps: 3_000, xStepBps: 0, entryOffsetFx: 3_072, hpScaleBps: 10_000, path: 'strafe_h' },
                { atTick: 30, enemyId: 'enemy_cryo_interceptor', count: 2, spacingTicks: 25,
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
                { atTick: 0, enemyId: 'enemy_cryo_interceptor', count: 4, spacingTicks: 15,
                  xFracBps: 1_800, xStepBps: 2_100, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'ace_loop' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 0, enemyId: 'enemy_glacier_gunship', count: 1, spacingTicks: 0,
                  xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 6_144, hpScaleBps: 10_000, path: 'hover_then_leave' },
                { atTick: 30, enemyId: 'enemy_cryo_interceptor', count: 2, spacingTicks: 25,
                  xFracBps: 2_000, xStepBps: 6_000, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'ace_loop' },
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
              { atTick: 20, enemyId: 'enemy_cryo_interceptor', count: 3, spacingTicks: 20,
                xFracBps: 2_000, xStepBps: 3_000, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'ace_loop' },
              { atTick: 45, enemyId: 'enemy_cryo_mine_drone', count: 1, spacingTicks: 0,
                xFracBps: 7_500, xStepBps: 0, entryOffsetFx: 3_072, hpScaleBps: 10_000,
                path: 'strafe_h', minThreatRank: 1 },
              { atTick: 65, enemyId: 'enemy_cryo_interceptor', count: 2, spacingTicks: 35,
                xFracBps: 1_500, xStepBps: 7_000, entryOffsetFx: 2_560, hpScaleBps: 10_000,
                path: 'ace_loop', coopOnly: true },
            ],
          },
          {
            weight: 1,
            events: [
              { atTick: 0, enemyId: 'enemy_red_blimp', count: 1, spacingTicks: 0,
                xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
              { atTick: 20, enemyId: 'enemy_cryo_mine_drone', count: 1, spacingTicks: 0,
                xFracBps: 2_800, xStepBps: 0, entryOffsetFx: 3_072, hpScaleBps: 10_000, path: 'strafe_h' },
              { atTick: 35, enemyId: 'enemy_cryo_interceptor', count: 2, spacingTicks: 25,
                xFracBps: 2_000, xStepBps: 6_000, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'ace_loop' },
              { atTick: 70, enemyId: 'enemy_cryo_interceptor', count: 2, spacingTicks: 35,
                xFracBps: 1_500, xStepBps: 7_000, entryOffsetFx: 2_560, hpScaleBps: 10_000,
                path: 'ace_loop', coopOnly: true },
            ],
          },
        ],
      },
    },

    /* ---- seg6: Cryo-Carrier Staging Shelf ---- */
    {
      kind: 'fixed_set_piece',
      index: 6,
      durationTicks: 960,
      scrollSpeedFx: SCROLL_BASE_FX,
      events: [
        { atTick: 35, enemyId: 'enemy_radar_spire', count: 1, spacingTicks: 0,
          xFracBps: 2_400, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 65, enemyId: 'enemy_turret_grid_node', count: 1, spacingTicks: 0,
          xFracBps: 7_600, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 140, enemyId: 'enemy_turret_grid_node', count: 1, spacingTicks: 0,
          xFracBps: 2_800, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 180, enemyId: 'enemy_fuel_depot', count: 1, spacingTicks: 0,
          xFracBps: 7_800, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        // Red Blimp #7 -> safety net / MAX Overcharge before S-5 Cryo-Carrier.
        { atTick: 240, enemyId: 'enemy_red_blimp', count: 1, spacingTicks: 0,
          xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
        { atTick: 300, enemyId: 'enemy_glacier_gunship', count: 1, spacingTicks: 0,
          xFracBps: 7_000, xStepBps: 0, entryOffsetFx: 6_144, hpScaleBps: 10_000, path: 'hover_then_leave' },
        { atTick: 360, enemyId: 'enemy_turret_grid_node', count: 1, spacingTicks: 0,
          xFracBps: 7_200, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 420, enemyId: 'enemy_cryo_interceptor', count: 3, spacingTicks: 20,
          xFracBps: 2_000, xStepBps: 3_000, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'ace_loop' },
      ],
    },

    /* ---- seg7: Boss Warning -> S-5 Cryo-Carrier Vanguard ---- */
    {
      kind: 'boss',
      index: 7,
      bossId: 'boss_s5_cryo_carrier',
      entryTicks: 120,
    },
  ],
};
