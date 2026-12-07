// Fire Sharker v0.4 — Sector 3 "Foundry Rail Corridor" stage script (Act II, 1.3x Salvage, 2.2x HP).
//
// Elastic-Invariant Surface-Safe X-Corridors (LOCKED CONTRACT):
//   - Dual side 'slag' troughs strictly at x in [0, 34] and [236, 270] px.
//   - 3 vertical steel 'rail' tracks at x = 68, 135, 202 px (xFracBps = 2_519, 5_000, 7_481).
//   - ALL path:'rail' units spawn strictly at x in {68, 135, 202} px.
//   - ALL non-rail 'land' units spawn strictly in x in [44, 226] px (xFracBps 1_700..8_300) with moveSpeedFx: 0.
//   - Fixed total: 1_260 + 1_260 + 1_320 + 1_200 = 5_040t (84.0s).
//   - 1 Elite Mini-Boss on seg 4 (Foundry Siege Locomotive, isMiniBoss: true, <= 12s par TTK).
//   - 4 stage P drops (+ 1 Boss Ph2 Recovery Blimp = 5 P total).
import { SCROLL_BASE_FX, SCROLL_ELASTIC_MAX_FX, TERRAIN_TILE_FX } from '../../sim/constants';
import { BGM_BOSS_SECTOR, type SectorDef } from '../types';

const RAIL_LEFT_BPS = 2_519;   // 68.01 px
const RAIL_CENTER_BPS = 5_000; // 135.00 px
const RAIL_RIGHT_BPS = 7_481;  // 201.98 px
const S3_HP = 22_000;          // 2.2x combat HP (exempt: supply caches, P-carriers, Retrofit Zeppelin)

export const SECTOR_3: SectorDef = {
  id: 'sec_3_foundry_rail',
  index: 2,
  actIndex: 2,
  actSalvageBps: 13_000,
  trackId: 'bgm_sector3',
  bossTrackId: BGM_BOSS_SECTOR,
  techTier: 2,
  bossId: 'boss_s3_rail_fortress',
  clearNoHitBonusSalvage: 10,
  clearXpReward: 180,
  segments: [
    /* ---- seg0: Foundry Yard Entry (1_260t) ---- */
    {
      kind: 'fixed_set_piece',
      index: 0,
      durationTicks: 1_260,
      scrollSpeedFx: SCROLL_BASE_FX,
      events: [
        { atTick: 30, enemyId: 'enemy_rail_locomotive', count: 1, spacingTicks: 0,
          xFracBps: RAIL_LEFT_BPS, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S3_HP, path: 'rail' },
        { atTick: 75, enemyId: 'enemy_rail_flak_car', count: 1, spacingTicks: 0,
          xFracBps: RAIL_LEFT_BPS, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S3_HP, path: 'rail' },
        { atTick: 120, enemyId: 'enemy_rail_cannon_car', count: 1, spacingTicks: 0,
          xFracBps: RAIL_LEFT_BPS, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S3_HP, path: 'rail' },
        { atTick: 140, enemyId: 'enemy_foundry_interceptor', count: 4, spacingTicks: 20,
          xFracBps: 1_800, xStepBps: 2_100, entryOffsetFx: 2_560, hpScaleBps: S3_HP, path: 'strafe_h' },
        { atTick: 180, enemyId: 'enemy_foundry_interceptor', count: 2, spacingTicks: 35,
          xFracBps: 1_500, xStepBps: 7_000, entryOffsetFx: 2_560, hpScaleBps: S3_HP,
          path: 'strafe_h', coopOnly: true },
        { atTick: 240, enemyId: 'enemy_heavy_crawler', count: 1, spacingTicks: 0,
          xFracBps: 6_400, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S3_HP, path: 'scroll_ground' },
        { atTick: 280, enemyId: 'enemy_fuel_depot', count: 1, spacingTicks: 0,
          xFracBps: 3_700, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        // Red Blimp #1 -> guaranteed Power pickup.
        { atTick: 340, enemyId: 'enemy_red_blimp', count: 1, spacingTicks: 0,
          xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
        { atTick: 410, enemyId: 'enemy_slag_minelayer', count: 2, spacingTicks: 50,
          xFracBps: 2_500, xStepBps: 5_000, entryOffsetFx: 3_072, hpScaleBps: S3_HP, path: 'strafe_h' },
        { atTick: 455, enemyId: 'enemy_foundry_interceptor', count: 6, spacingTicks: 12,
          xFracBps: 1_500, xStepBps: 1_400, entryOffsetFx: 2_560, hpScaleBps: S3_HP, path: 'strafe_h' },
        { atTick: 500, enemyId: 'enemy_rail_flak_car', count: 1, spacingTicks: 0,
          xFracBps: RAIL_RIGHT_BPS, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S3_HP, path: 'rail' },
        { atTick: 545, enemyId: 'enemy_rail_cannon_car', count: 1, spacingTicks: 0,
          xFracBps: RAIL_RIGHT_BPS, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S3_HP, path: 'rail' },
        { atTick: 610, enemyId: 'enemy_foundry_interceptor', count: 4, spacingTicks: 18,
          xFracBps: 2_000, xStepBps: 2_000, entryOffsetFx: 2_560, hpScaleBps: S3_HP, path: 'strafe_h' },
        { atTick: 720, enemyId: 'enemy_heavy_crawler', count: 2, spacingTicks: 75,
          xFracBps: 3_700, xStepBps: 2_600, entryOffsetFx: 0, hpScaleBps: S3_HP, path: 'scroll_ground' },
        { atTick: 830, enemyId: 'enemy_slag_minelayer', count: 2, spacingTicks: 50,
          xFracBps: 3_000, xStepBps: 4_000, entryOffsetFx: 3_072, hpScaleBps: S3_HP, path: 'strafe_h' },
        { atTick: 880, enemyId: 'enemy_foundry_interceptor', count: 5, spacingTicks: 14,
          xFracBps: 1_600, xStepBps: 1_700, entryOffsetFx: 2_560, hpScaleBps: S3_HP, path: 'strafe_h' },
        { atTick: 930, enemyId: 'enemy_rail_locomotive', count: 1, spacingTicks: 0,
          xFracBps: RAIL_CENTER_BPS, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S3_HP, path: 'rail' },
        { atTick: 975, enemyId: 'enemy_rail_flak_car', count: 1, spacingTicks: 0,
          xFracBps: RAIL_CENTER_BPS, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S3_HP, path: 'rail' },
        { atTick: 1_050, enemyId: 'enemy_foundry_interceptor', count: 4, spacingTicks: 18,
          xFracBps: 1_800, xStepBps: 2_100, entryOffsetFx: 2_560, hpScaleBps: S3_HP, path: 'strafe_h' },
        { atTick: 1_160, enemyId: 'enemy_rail_cannon_car', count: 1, spacingTicks: 0,
          xFracBps: RAIL_LEFT_BPS, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S3_HP, path: 'rail' },
      ],
    },

    /* ---- seg1: elastic transit I (3 filler + 1 final, air only) ---- */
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
                { atTick: 0, enemyId: 'enemy_foundry_interceptor', count: 4, spacingTicks: 16,
                  xFracBps: 1_800, xStepBps: 2_100, entryOffsetFx: 2_560, hpScaleBps: S3_HP, path: 'strafe_h' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 0, enemyId: 'enemy_slag_minelayer', count: 1, spacingTicks: 0,
                  xFracBps: 3_000, xStepBps: 0, entryOffsetFx: 3_072, hpScaleBps: S3_HP, path: 'strafe_h' },
                { atTick: 30, enemyId: 'enemy_foundry_interceptor', count: 3, spacingTicks: 20,
                  xFracBps: 2_000, xStepBps: 3_000, entryOffsetFx: 2_560, hpScaleBps: S3_HP, path: 'strafe_h' },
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
                  xFracBps: 7_000, xStepBps: 0, entryOffsetFx: 3_072, hpScaleBps: S3_HP, path: 'strafe_h' },
                { atTick: 25, enemyId: 'enemy_foundry_interceptor', count: 3, spacingTicks: 18,
                  xFracBps: 2_000, xStepBps: 3_000, entryOffsetFx: 2_560, hpScaleBps: S3_HP, path: 'strafe_h' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 0, enemyId: 'enemy_foundry_interceptor', count: 4, spacingTicks: 14,
                  xFracBps: 1_800, xStepBps: 2_100, entryOffsetFx: 2_560, hpScaleBps: S3_HP, path: 'strafe_h' },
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
                { atTick: 0, enemyId: 'enemy_missile_corvette', count: 2, spacingTicks: 60,
                  xFracBps: 3_000, xStepBps: 4_000, entryOffsetFx: 4_096, hpScaleBps: S3_HP, path: 'hover_then_leave' },
                { atTick: 30, enemyId: 'enemy_foundry_interceptor', count: 3, spacingTicks: 18,
                  xFracBps: 2_000, xStepBps: 3_000, entryOffsetFx: 2_560, hpScaleBps: S3_HP, path: 'strafe_h' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 0, enemyId: 'enemy_heavy_gunship', count: 1, spacingTicks: 0,
                  xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 6_144, hpScaleBps: S3_HP, path: 'hover_then_leave' },
                { atTick: 30, enemyId: 'enemy_foundry_interceptor', count: 3, spacingTicks: 20,
                  xFracBps: 2_000, xStepBps: 3_000, entryOffsetFx: 2_560, hpScaleBps: S3_HP, path: 'strafe_h' },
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
                xFracBps: 2_000, xStepBps: 3_000, entryOffsetFx: 2_560, hpScaleBps: S3_HP, path: 'strafe_h' },
              { atTick: 50, enemyId: 'enemy_foundry_interceptor', count: 2, spacingTicks: 35,
                xFracBps: 1_500, xStepBps: 7_000, entryOffsetFx: 2_560, hpScaleBps: S3_HP,
                path: 'strafe_h', coopOnly: true },
            ],
          },
          {
            weight: 1,
            events: [
              { atTick: 0, enemyId: 'enemy_red_blimp', count: 1, spacingTicks: 0,
                xFracBps: 7_000, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
              { atTick: 20, enemyId: 'enemy_slag_minelayer', count: 1, spacingTicks: 0,
                xFracBps: 2_500, xStepBps: 0, entryOffsetFx: 3_072, hpScaleBps: S3_HP, path: 'strafe_h' },
              { atTick: 35, enemyId: 'enemy_foundry_interceptor', count: 3, spacingTicks: 20,
                xFracBps: 2_000, xStepBps: 3_000, entryOffsetFx: 2_560, hpScaleBps: S3_HP, path: 'strafe_h' },
              { atTick: 65, enemyId: 'enemy_foundry_interceptor', count: 2, spacingTicks: 35,
                xFracBps: 1_500, xStepBps: 7_000, entryOffsetFx: 2_560, hpScaleBps: S3_HP,
                path: 'strafe_h', coopOnly: true },
            ],
          },
        ],
      },
    },

    /* ---- seg2: Triple-Track Rail Convoy (1_260t) ---- */
    {
      kind: 'fixed_set_piece',
      index: 2,
      durationTicks: 1_260,
      scrollSpeedFx: SCROLL_BASE_FX,
      events: [
        // Armored Supply Locomotive on center track -> Blueprint Fragment + 2 Medals (exempt from HP scale).
        { atTick: 35, enemyId: 'enemy_rail_locomotive', count: 1, spacingTicks: 0,
          xFracBps: RAIL_CENTER_BPS, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000,
          path: 'rail', guaranteedDrop: 'blueprint_fragment' },
        { atTick: 80, enemyId: 'enemy_rail_flak_car', count: 1, spacingTicks: 0,
          xFracBps: RAIL_CENTER_BPS, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S3_HP, path: 'rail' },
        { atTick: 125, enemyId: 'enemy_rail_cannon_car', count: 1, spacingTicks: 0,
          xFracBps: RAIL_CENTER_BPS, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S3_HP, path: 'rail' },
        // Crawlers & depots strictly in [44, 226] px (1_700..8_300).
        { atTick: 170, enemyId: 'enemy_heavy_crawler', count: 1, spacingTicks: 0,
          xFracBps: 3_700, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S3_HP, path: 'scroll_ground' },
        { atTick: 220, enemyId: 'enemy_fuel_depot', count: 2, spacingTicks: 60,
          xFracBps: 2_000, xStepBps: 6_000, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 310, enemyId: 'enemy_slag_minelayer', count: 2, spacingTicks: 50,
          xFracBps: 2_500, xStepBps: 5_000, entryOffsetFx: 3_072, hpScaleBps: S3_HP, path: 'strafe_h' },
        { atTick: 350, enemyId: 'enemy_foundry_interceptor', count: 6, spacingTicks: 12,
          xFracBps: 1_500, xStepBps: 1_400, entryOffsetFx: 2_560, hpScaleBps: S3_HP, path: 'strafe_h' },
        { atTick: 390, enemyId: 'enemy_heavy_crawler', count: 1, spacingTicks: 0,
          xFracBps: 6_300, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S3_HP, path: 'scroll_ground' },
        // Fuel Depot (supply exempt; v0.6: Bomb Depots only in Sectors 2, 4, 6).
        { atTick: 450, enemyId: 'enemy_fuel_depot', count: 1, spacingTicks: 0,
          xFracBps: 3_700, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 500, enemyId: 'enemy_rail_locomotive', count: 1, spacingTicks: 0,
          xFracBps: RAIL_LEFT_BPS, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S3_HP, path: 'rail' },
        { atTick: 545, enemyId: 'enemy_rail_cannon_car', count: 1, spacingTicks: 0,
          xFracBps: RAIL_RIGHT_BPS, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S3_HP, path: 'rail' },
        { atTick: 610, enemyId: 'enemy_foundry_interceptor', count: 4, spacingTicks: 18,
          xFracBps: 1_800, xStepBps: 2_100, entryOffsetFx: 2_560, hpScaleBps: S3_HP, path: 'strafe_h' },
        { atTick: 710, enemyId: 'enemy_foundry_interceptor', count: 2, spacingTicks: 25,
          xFracBps: 2_500, xStepBps: 5_000, entryOffsetFx: 2_560, hpScaleBps: S3_HP,
          path: 'strafe_h', minThreatRank: 1 },
        { atTick: 720, enemyId: 'enemy_heavy_crawler', count: 2, spacingTicks: 75,
          xFracBps: 3_700, xStepBps: 2_600, entryOffsetFx: 0, hpScaleBps: S3_HP, path: 'scroll_ground' },
        { atTick: 830, enemyId: 'enemy_rail_flak_car', count: 2, spacingTicks: 50,
          xFracBps: RAIL_LEFT_BPS, xStepBps: 4_962, entryOffsetFx: 0, hpScaleBps: S3_HP, path: 'rail' },
        { atTick: 930, enemyId: 'enemy_slag_minelayer', count: 2, spacingTicks: 50,
          xFracBps: 2_800, xStepBps: 4_400, entryOffsetFx: 3_072, hpScaleBps: S3_HP, path: 'strafe_h' },
        { atTick: 985, enemyId: 'enemy_foundry_interceptor', count: 5, spacingTicks: 14,
          xFracBps: 1_600, xStepBps: 1_700, entryOffsetFx: 2_560, hpScaleBps: S3_HP, path: 'strafe_h' },
        { atTick: 1_040, enemyId: 'enemy_foundry_interceptor', count: 4, spacingTicks: 18,
          xFracBps: 2_000, xStepBps: 2_000, entryOffsetFx: 2_560, hpScaleBps: S3_HP, path: 'strafe_h' },
        { atTick: 1_150, enemyId: 'enemy_rail_cannon_car', count: 1, spacingTicks: 0,
          xFracBps: RAIL_CENTER_BPS, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S3_HP, path: 'rail' },
      ],
    },

    /* ---- seg3: elastic transit II (3 filler + 1 final, air only) ---- */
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
                  xFracBps: 1_800, xStepBps: 2_100, entryOffsetFx: 2_560, hpScaleBps: S3_HP, path: 'strafe_h' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 0, enemyId: 'enemy_slag_minelayer', count: 2, spacingTicks: 45,
                  xFracBps: 2_500, xStepBps: 5_000, entryOffsetFx: 3_072, hpScaleBps: S3_HP, path: 'strafe_h' },
                { atTick: 30, enemyId: 'enemy_foundry_interceptor', count: 2, spacingTicks: 22,
                  xFracBps: 2_200, xStepBps: 5_600, entryOffsetFx: 2_560, hpScaleBps: S3_HP, path: 'strafe_h' },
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
                  xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 6_144, hpScaleBps: S3_HP, path: 'hover_then_leave' },
                { atTick: 30, enemyId: 'enemy_foundry_interceptor', count: 3, spacingTicks: 20,
                  xFracBps: 2_000, xStepBps: 3_000, entryOffsetFx: 2_560, hpScaleBps: S3_HP, path: 'strafe_h' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 0, enemyId: 'enemy_missile_corvette', count: 2, spacingTicks: 60,
                  xFracBps: 3_000, xStepBps: 4_000, entryOffsetFx: 4_096, hpScaleBps: S3_HP, path: 'hover_then_leave' },
                { atTick: 30, enemyId: 'enemy_foundry_interceptor', count: 2, spacingTicks: 22,
                  xFracBps: 2_000, xStepBps: 6_000, entryOffsetFx: 2_560, hpScaleBps: S3_HP, path: 'strafe_h' },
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
                { atTick: 0, enemyId: 'enemy_foundry_interceptor', count: 5, spacingTicks: 14,
                  xFracBps: 1_600, xStepBps: 1_700, entryOffsetFx: 2_560, hpScaleBps: S3_HP, path: 'strafe_h' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 0, enemyId: 'enemy_heavy_gunship', count: 1, spacingTicks: 0,
                  xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 6_144, hpScaleBps: S3_HP, path: 'hover_then_leave' },
                { atTick: 30, enemyId: 'enemy_slag_minelayer', count: 2, spacingTicks: 40,
                  xFracBps: 2_500, xStepBps: 5_000, entryOffsetFx: 3_072, hpScaleBps: S3_HP, path: 'strafe_h' },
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
              { atTick: 20, enemyId: 'enemy_slag_minelayer', count: 1, spacingTicks: 0,
                xFracBps: 7_000, xStepBps: 0, entryOffsetFx: 3_072, hpScaleBps: S3_HP, path: 'strafe_h' },
              { atTick: 35, enemyId: 'enemy_foundry_interceptor', count: 3, spacingTicks: 20,
                xFracBps: 2_000, xStepBps: 3_000, entryOffsetFx: 2_560, hpScaleBps: S3_HP, path: 'strafe_h' },
              { atTick: 50, enemyId: 'enemy_foundry_interceptor', count: 2, spacingTicks: 25,
                xFracBps: 2_000, xStepBps: 6_000, entryOffsetFx: 2_560, hpScaleBps: S3_HP,
                path: 'strafe_h', minThreatRank: 1 },
              { atTick: 65, enemyId: 'enemy_foundry_interceptor', count: 2, spacingTicks: 35,
                xFracBps: 1_500, xStepBps: 7_000, entryOffsetFx: 2_560, hpScaleBps: S3_HP,
                path: 'strafe_h', coopOnly: true },
            ],
          },
          {
            weight: 1,
            events: [
              { atTick: 0, enemyId: 'enemy_red_blimp', count: 1, spacingTicks: 0,
                xFracBps: 7_000, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
              { atTick: 20, enemyId: 'enemy_foundry_interceptor', count: 4, spacingTicks: 18,
                xFracBps: 1_800, xStepBps: 2_100, entryOffsetFx: 2_560, hpScaleBps: S3_HP, path: 'strafe_h' },
              { atTick: 45, enemyId: 'enemy_slag_minelayer', count: 1, spacingTicks: 0,
                xFracBps: 3_000, xStepBps: 0, entryOffsetFx: 3_072, hpScaleBps: S3_HP,
                path: 'strafe_h', minThreatRank: 1 },
              { atTick: 70, enemyId: 'enemy_foundry_interceptor', count: 2, spacingTicks: 35,
                xFracBps: 1_500, xStepBps: 7_000, entryOffsetFx: 2_560, hpScaleBps: S3_HP,
                path: 'strafe_h', coopOnly: true },
            ],
          },
        ],
      },
    },

    /* ---- seg4: Slag-Forge Depot & Siege Locomotive Mini-Boss (1_320t) ---- */
    {
      kind: 'fixed_set_piece',
      index: 4,
      durationTicks: 1_320,
      scrollSpeedFx: SCROLL_BASE_FX,
      events: [
        { atTick: 35, enemyId: 'enemy_rail_locomotive', count: 1, spacingTicks: 0,
          xFracBps: RAIL_RIGHT_BPS, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S3_HP,
          path: 'rail', guaranteedDrop: 'medal_cache' },
        { atTick: 80, enemyId: 'enemy_rail_flak_car', count: 1, spacingTicks: 0,
          xFracBps: RAIL_RIGHT_BPS, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S3_HP, path: 'rail' },
        { atTick: 130, enemyId: 'enemy_heavy_crawler', count: 2, spacingTicks: 80,
          xFracBps: 3_700, xStepBps: 2_600, entryOffsetFx: 0, hpScaleBps: S3_HP, path: 'scroll_ground' },
        // Armored Retrofit Zeppelin -> guaranteed Retrofit Crate (exempt).
        { atTick: 240, enemyId: 'enemy_retrofit_zeppelin', count: 1, spacingTicks: 0,
          xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 6_144, hpScaleBps: 10_000, path: 'hover_then_leave' },
        { atTick: 285, enemyId: 'enemy_foundry_interceptor', count: 6, spacingTicks: 12,
          xFracBps: 1_500, xStepBps: 1_400, entryOffsetFx: 2_560, hpScaleBps: S3_HP, path: 'strafe_h' },
        { atTick: 330, enemyId: 'enemy_rail_locomotive', count: 1, spacingTicks: 0,
          xFracBps: RAIL_LEFT_BPS, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S3_HP, path: 'rail' },
        { atTick: 375, enemyId: 'enemy_rail_cannon_car', count: 1, spacingTicks: 0,
          xFracBps: RAIL_LEFT_BPS, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S3_HP, path: 'rail' },
        { atTick: 450, enemyId: 'enemy_fuel_depot', count: 1, spacingTicks: 0,
          xFracBps: 6_300, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 510, enemyId: 'enemy_foundry_interceptor', count: 4, spacingTicks: 18,
          xFracBps: 1_800, xStepBps: 2_100, entryOffsetFx: 2_560, hpScaleBps: S3_HP, path: 'strafe_h' },
        // S3 Elite Mini-Boss: Foundry Siege Locomotive (1,350 HP, <= 12s par TTK, center track).
        { atTick: 640, enemyId: 'enemy_rail_locomotive', count: 1, spacingTicks: 0,
          xFracBps: RAIL_CENTER_BPS, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 45_000,
          path: 'rail', isMiniBoss: true, guaranteedDrop: 'medal_cache' },
        { atTick: 710, enemyId: 'enemy_slag_minelayer', count: 2, spacingTicks: 45,
          xFracBps: 2_500, xStepBps: 5_000, entryOffsetFx: 3_072, hpScaleBps: S3_HP, path: 'strafe_h' },
        { atTick: 810, enemyId: 'enemy_heavy_crawler', count: 2, spacingTicks: 75,
          xFracBps: 3_700, xStepBps: 2_600, entryOffsetFx: 0, hpScaleBps: S3_HP, path: 'scroll_ground' },
        { atTick: 865, enemyId: 'enemy_foundry_interceptor', count: 5, spacingTicks: 14,
          xFracBps: 1_600, xStepBps: 1_700, entryOffsetFx: 2_560, hpScaleBps: S3_HP, path: 'strafe_h' },
        { atTick: 920, enemyId: 'enemy_rail_flak_car', count: 1, spacingTicks: 0,
          xFracBps: RAIL_LEFT_BPS, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S3_HP, path: 'rail' },
        { atTick: 965, enemyId: 'enemy_rail_cannon_car', count: 1, spacingTicks: 0,
          xFracBps: RAIL_RIGHT_BPS, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S3_HP, path: 'rail' },
        { atTick: 1_050, enemyId: 'enemy_foundry_interceptor', count: 4, spacingTicks: 18,
          xFracBps: 2_000, xStepBps: 2_000, entryOffsetFx: 2_560, hpScaleBps: S3_HP, path: 'strafe_h' },
        { atTick: 1_160, enemyId: 'enemy_slag_minelayer', count: 2, spacingTicks: 45,
          xFracBps: 3_000, xStepBps: 4_000, entryOffsetFx: 3_072, hpScaleBps: S3_HP, path: 'strafe_h' },
      ],
    },

    /* ---- seg5: elastic transit III (3 filler + 1 final, air only) ---- */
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
                { atTick: 0, enemyId: 'enemy_foundry_interceptor', count: 4, spacingTicks: 16,
                  xFracBps: 1_800, xStepBps: 2_100, entryOffsetFx: 2_560, hpScaleBps: S3_HP, path: 'strafe_h' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 0, enemyId: 'enemy_slag_minelayer', count: 1, spacingTicks: 0,
                  xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 3_072, hpScaleBps: S3_HP, path: 'strafe_h' },
                { atTick: 30, enemyId: 'enemy_foundry_interceptor', count: 3, spacingTicks: 20,
                  xFracBps: 2_000, xStepBps: 3_000, entryOffsetFx: 2_560, hpScaleBps: S3_HP, path: 'strafe_h' },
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
                  xFracBps: 1_800, xStepBps: 2_100, entryOffsetFx: 2_560, hpScaleBps: S3_HP, path: 'strafe_h' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 0, enemyId: 'enemy_missile_corvette', count: 1, spacingTicks: 0,
                  xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: S3_HP, path: 'hover_then_leave' },
                { atTick: 30, enemyId: 'enemy_foundry_interceptor', count: 3, spacingTicks: 20,
                  xFracBps: 2_000, xStepBps: 3_000, entryOffsetFx: 2_560, hpScaleBps: S3_HP, path: 'strafe_h' },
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
                { atTick: 0, enemyId: 'enemy_missile_corvette', count: 2, spacingTicks: 55,
                  xFracBps: 3_000, xStepBps: 4_000, entryOffsetFx: 4_096, hpScaleBps: S3_HP, path: 'hover_then_leave' },
                { atTick: 30, enemyId: 'enemy_foundry_interceptor', count: 3, spacingTicks: 18,
                  xFracBps: 2_000, xStepBps: 3_000, entryOffsetFx: 2_560, hpScaleBps: S3_HP, path: 'strafe_h' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 0, enemyId: 'enemy_heavy_gunship', count: 1, spacingTicks: 0,
                  xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 6_144, hpScaleBps: S3_HP, path: 'hover_then_leave' },
                { atTick: 30, enemyId: 'enemy_slag_minelayer', count: 2, spacingTicks: 40,
                  xFracBps: 2_500, xStepBps: 5_000, entryOffsetFx: 3_072, hpScaleBps: S3_HP, path: 'strafe_h' },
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
              // Red Blimp #4 -> guaranteed Power pickup before Rail-Fortress.
              { atTick: 0, enemyId: 'enemy_red_blimp', count: 1, spacingTicks: 0,
                xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
              { atTick: 20, enemyId: 'enemy_foundry_interceptor', count: 3, spacingTicks: 20,
                xFracBps: 2_000, xStepBps: 3_000, entryOffsetFx: 2_560, hpScaleBps: S3_HP, path: 'strafe_h' },
              { atTick: 45, enemyId: 'enemy_slag_minelayer', count: 1, spacingTicks: 0,
                xFracBps: 7_000, xStepBps: 0, entryOffsetFx: 3_072, hpScaleBps: S3_HP,
                path: 'strafe_h', minThreatRank: 1 },
              { atTick: 65, enemyId: 'enemy_foundry_interceptor', count: 2, spacingTicks: 35,
                xFracBps: 1_500, xStepBps: 7_000, entryOffsetFx: 2_560, hpScaleBps: S3_HP,
                path: 'strafe_h', coopOnly: true },
            ],
          },
          {
            weight: 1,
            events: [
              { atTick: 0, enemyId: 'enemy_red_blimp', count: 1, spacingTicks: 0,
                xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
              { atTick: 20, enemyId: 'enemy_slag_minelayer', count: 1, spacingTicks: 0,
                xFracBps: 3_000, xStepBps: 0, entryOffsetFx: 3_072, hpScaleBps: S3_HP, path: 'strafe_h' },
              { atTick: 35, enemyId: 'enemy_foundry_interceptor', count: 3, spacingTicks: 20,
                xFracBps: 2_000, xStepBps: 3_000, entryOffsetFx: 2_560, hpScaleBps: S3_HP, path: 'strafe_h' },
              { atTick: 70, enemyId: 'enemy_foundry_interceptor', count: 2, spacingTicks: 35,
                xFracBps: 1_500, xStepBps: 7_000, entryOffsetFx: 2_560, hpScaleBps: S3_HP,
                path: 'strafe_h', coopOnly: true },
            ],
          },
        ],
      },
    },

    /* ---- seg6: Rail-Fortress Approach (1_200t, breather tail) ---- */
    {
      kind: 'fixed_set_piece',
      index: 6,
      durationTicks: 1_200,
      scrollSpeedFx: SCROLL_BASE_FX,
      isBreatherTail: true,
      events: [
        { atTick: 30, enemyId: 'enemy_rail_locomotive', count: 1, spacingTicks: 0,
          xFracBps: RAIL_CENTER_BPS, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S3_HP, path: 'rail' },
        { atTick: 75, enemyId: 'enemy_rail_cannon_car', count: 1, spacingTicks: 0,
          xFracBps: RAIL_LEFT_BPS, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S3_HP, path: 'rail' },
        { atTick: 120, enemyId: 'enemy_rail_cannon_car', count: 1, spacingTicks: 0,
          xFracBps: RAIL_RIGHT_BPS, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S3_HP, path: 'rail' },
        { atTick: 180, enemyId: 'enemy_heavy_crawler', count: 2, spacingTicks: 80,
          xFracBps: 3_700, xStepBps: 2_600, entryOffsetFx: 0, hpScaleBps: S3_HP, path: 'scroll_ground' },
        { atTick: 235, enemyId: 'enemy_foundry_interceptor', count: 6, spacingTicks: 12,
          xFracBps: 1_500, xStepBps: 1_400, entryOffsetFx: 2_560, hpScaleBps: S3_HP, path: 'strafe_h' },
        { atTick: 290, enemyId: 'enemy_fuel_depot', count: 1, spacingTicks: 0,
          xFracBps: 2_000, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 340, enemyId: 'enemy_rail_flak_car', count: 1, spacingTicks: 0,
          xFracBps: RAIL_CENTER_BPS, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S3_HP, path: 'rail' },
        { atTick: 410, enemyId: 'enemy_slag_minelayer', count: 2, spacingTicks: 50,
          xFracBps: 2_500, xStepBps: 5_000, entryOffsetFx: 3_072, hpScaleBps: S3_HP, path: 'strafe_h' },
        { atTick: 510, enemyId: 'enemy_foundry_interceptor', count: 4, spacingTicks: 18,
          xFracBps: 1_800, xStepBps: 2_100, entryOffsetFx: 2_560, hpScaleBps: S3_HP, path: 'strafe_h' },
        { atTick: 620, enemyId: 'enemy_heavy_crawler', count: 2, spacingTicks: 75,
          xFracBps: 3_700, xStepBps: 2_600, entryOffsetFx: 0, hpScaleBps: S3_HP, path: 'scroll_ground' },
        { atTick: 675, enemyId: 'enemy_foundry_interceptor', count: 5, spacingTicks: 14,
          xFracBps: 1_600, xStepBps: 1_700, entryOffsetFx: 2_560, hpScaleBps: S3_HP, path: 'strafe_h' },
        { atTick: 730, enemyId: 'enemy_rail_locomotive', count: 1, spacingTicks: 0,
          xFracBps: RAIL_LEFT_BPS, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S3_HP, path: 'rail' },
        { atTick: 775, enemyId: 'enemy_rail_cannon_car', count: 1, spacingTicks: 0,
          xFracBps: RAIL_RIGHT_BPS, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S3_HP, path: 'rail' },
        { atTick: 860, enemyId: 'enemy_foundry_interceptor', count: 4, spacingTicks: 18,
          xFracBps: 2_000, xStepBps: 2_000, entryOffsetFx: 2_560, hpScaleBps: S3_HP, path: 'strafe_h' },
        { atTick: 970, enemyId: 'enemy_slag_minelayer', count: 2, spacingTicks: 50,
          xFracBps: 2_800, xStepBps: 4_400, entryOffsetFx: 3_072, hpScaleBps: S3_HP, path: 'strafe_h' },
        { atTick: 1_080, enemyId: 'enemy_rail_flak_car', count: 1, spacingTicks: 0,
          xFracBps: RAIL_CENTER_BPS, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S3_HP, path: 'rail' },
      ],
    },

    /* ---- seg7: Boss Warning -> Rail-Fortress ---- */
    {
      kind: 'boss',
      index: 7,
      bossId: 'boss_s3_rail_fortress',
      entryTicks: 120,
    },
  ],
};
