// Fire Sharker v0.4 — Sector 1 "Emerald Foothills" stage script (Act I, 1.0x Salvage, 1.0x HP).
//
// Pacing proof (60 Hz):
//   - Fixed set pieces: 1_080 + 1_080 + 1_140 + 900 = 4_200t (70.0s).
//   - 3 elastic transits (3 fillerSubWaves + 1 finalSubWave each), air-only.
//   - Solo T0 inter-spawn gaps <= 120t, zero empty tails, post-elastic start <= 45t.
//   - 4 stage P drops (+ 1 Boss Ph2 Recovery Blimp = 5 P total -> Lv 2/3 pre-Boss-1).
//   - 1 Elite Mini-Boss on seg 4 (Iron Vanguard Gunship, isMiniBoss: true, <= 12s par TTK).
//   - Fixed set-piece raw salvage >= 260 (budgets.test.ts gate).
import { SCROLL_BASE_FX, SCROLL_ELASTIC_MAX_FX, TERRAIN_TILE_FX } from '../../sim/constants';
import { BGM_BOSS_SECTOR, type SectorDef } from '../types';

export const SECTOR_1: SectorDef = {
  id: 'sec_1_emerald_foothills',
  index: 0,
  actIndex: 1,
  actSalvageBps: 10_000,
  trackId: 'bgm_sector1',
  bossTrackId: BGM_BOSS_SECTOR,
  techTier: 1,
  bossId: 'boss_s1_colossus',
  clearNoHitBonusSalvage: 10,
  clearXpReward: 120,
  segments: [
    /* ---- seg0: Opening Emerald Foothills Outpost (1_080t) ---- */
    {
      kind: 'fixed_set_piece',
      index: 0,
      durationTicks: 1_080,
      scrollSpeedFx: SCROLL_BASE_FX,
      events: [
        { atTick: 5, enemyId: 'enemy_infantry_squad', count: 3, spacingTicks: 18,
          xFracBps: 1_000, xStepBps: 1_800, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 55, enemyId: 'enemy_light_tank', count: 1, spacingTicks: 0,
          xFracBps: 8_500, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 110, enemyId: 'enemy_scout_fighter', count: 4, spacingTicks: 20,
          xFracBps: 9_000, xStepBps: -2_200, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'sine' },
        { atTick: 120, enemyId: 'enemy_flank_interceptor', count: 2, spacingTicks: 40,
          xFracBps: 1_000, xStepBps: 8_000, entryOffsetFx: 2_560, hpScaleBps: 10_000,
          path: 'straight', coopOnly: true },
        { atTick: 190, enemyId: 'enemy_infantry_squad', count: 4, spacingTicks: 16,
          xFracBps: 1_000, xStepBps: 1_500, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 255, enemyId: 'enemy_light_tank', count: 2, spacingTicks: 20,
          xFracBps: 3_000, xStepBps: 5_000, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        // Red Blimp #1 -> guaranteed Power pickup.
        { atTick: 330, enemyId: 'enemy_red_blimp', count: 1, spacingTicks: 0,
          xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
        { atTick: 345, enemyId: 'enemy_infantry_squad', count: 1, spacingTicks: 0,
          xFracBps: 8_500, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 352, enemyId: 'enemy_scout_fighter', count: 3, spacingTicks: 16,
          xFracBps: 8_500, xStepBps: -2_500, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'dive' },
        { atTick: 420, enemyId: 'enemy_scout_fighter', count: 3, spacingTicks: 20,
          xFracBps: 1_000, xStepBps: 2_500, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'sine' },
        { atTick: 480, enemyId: 'enemy_aa_turret', count: 1, spacingTicks: 0,
          xFracBps: 7_500, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 535, enemyId: 'enemy_infantry_squad', count: 3, spacingTicks: 16,
          xFracBps: 1_000, xStepBps: 1_800, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 615, enemyId: 'enemy_light_tank', count: 2, spacingTicks: 30,
          xFracBps: 2_500, xStepBps: 6_000, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 700, enemyId: 'enemy_missile_corvette', count: 1, spacingTicks: 0,
          xFracBps: 4_000, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
        { atTick: 760, enemyId: 'enemy_scout_fighter', count: 4, spacingTicks: 20,
          xFracBps: 9_000, xStepBps: -2_200, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'sine' },
        { atTick: 840, enemyId: 'enemy_scout_fighter', count: 2, spacingTicks: 20,
          xFracBps: 1_000, xStepBps: 6_000, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'dive' },
        { atTick: 880, enemyId: 'enemy_fuel_depot', count: 2, spacingTicks: 24,
          xFracBps: 1_500, xStepBps: 7_000, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 960, enemyId: 'enemy_flank_interceptor', count: 3, spacingTicks: 24,
          xFracBps: 1_500, xStepBps: 3_500, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'straight' },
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
                { atTick: 0, enemyId: 'enemy_scout_fighter', count: 4, spacingTicks: 15,
                  xFracBps: 1_500, xStepBps: 2_300, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'sine' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 0, enemyId: 'enemy_scout_fighter', count: 3, spacingTicks: 20,
                  xFracBps: 2_000, xStepBps: 3_000, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'straight' },
                { atTick: 45, enemyId: 'enemy_missile_corvette', count: 1, spacingTicks: 0,
                  xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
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
                { atTick: 0, enemyId: 'enemy_scout_fighter', count: 3, spacingTicks: 18,
                  xFracBps: 5_000, xStepBps: 1_500, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'sine' },
                { atTick: 40, enemyId: 'enemy_missile_corvette', count: 1, spacingTicks: 0,
                  xFracBps: 3_000, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 0, enemyId: 'enemy_scout_fighter', count: 4, spacingTicks: 14,
                  xFracBps: 1_800, xStepBps: 2_100, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'dive' },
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
                { atTick: 0, enemyId: 'enemy_flank_interceptor', count: 4, spacingTicks: 16,
                  xFracBps: 1_800, xStepBps: 2_100, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'straight' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 0, enemyId: 'enemy_missile_corvette', count: 2, spacingTicks: 50,
                  xFracBps: 3_000, xStepBps: 4_000, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
                { atTick: 25, enemyId: 'enemy_scout_fighter', count: 2, spacingTicks: 25,
                  xFracBps: 2_500, xStepBps: 5_000, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'dive' },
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
              { atTick: 10, enemyId: 'enemy_flank_interceptor', count: 3, spacingTicks: 18,
                xFracBps: 2_000, xStepBps: 3_000, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'straight' },
              { atTick: 65, enemyId: 'enemy_missile_corvette', count: 1, spacingTicks: 0,
                xFracBps: 6_500, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
              { atTick: 60, enemyId: 'enemy_flank_interceptor', count: 2, spacingTicks: 40,
                xFracBps: 1_000, xStepBps: 8_000, entryOffsetFx: 3_584, hpScaleBps: 10_000,
                path: 'straight', coopOnly: true },
            ],
          },
          {
            weight: 1,
            events: [
              { atTick: 0, enemyId: 'enemy_red_blimp', count: 1, spacingTicks: 0,
                xFracBps: 7_000, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
              { atTick: 15, enemyId: 'enemy_missile_corvette', count: 2, spacingTicks: 65,
                xFracBps: 2_500, xStepBps: 5_000, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
              { atTick: 35, enemyId: 'enemy_flank_interceptor', count: 2, spacingTicks: 25,
                xFracBps: 2_000, xStepBps: 6_000, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'straight' },
              { atTick: 75, enemyId: 'enemy_flank_interceptor', count: 2, spacingTicks: 40,
                xFracBps: 1_000, xStepBps: 8_000, entryOffsetFx: 3_584, hpScaleBps: 10_000,
                path: 'straight', coopOnly: true },
            ],
          },
        ],
      },
    },

    /* ---- seg2: Bunker & Convoy Ridge (1_080t) ---- */
    {
      kind: 'fixed_set_piece',
      index: 2,
      durationTicks: 1_080,
      scrollSpeedFx: SCROLL_BASE_FX,
      events: [
        { atTick: 5, enemyId: 'enemy_shutter_bunker', count: 1, spacingTicks: 0,
          xFracBps: 1_500, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 60, enemyId: 'enemy_aa_turret', count: 1, spacingTicks: 0,
          xFracBps: 8_500, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 125, enemyId: 'enemy_infantry_squad', count: 3, spacingTicks: 18,
          xFracBps: 1_000, xStepBps: 2_500, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 180, enemyId: 'enemy_light_tank', count: 1, spacingTicks: 0,
          xFracBps: 8_000, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        // Supply Convoy Truck -> Blueprint Fragment + 3 Medals.
        { atTick: 215, enemyId: 'enemy_supply_convoy_truck', count: 1, spacingTicks: 0,
          xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 265, enemyId: 'enemy_shutter_bunker', count: 1, spacingTicks: 0,
          xFracBps: 6_500, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 310, enemyId: 'enemy_aa_turret', count: 1, spacingTicks: 0,
          xFracBps: 2_000, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 345, enemyId: 'enemy_fuel_depot', count: 2, spacingTicks: 40,
          xFracBps: 1_000, xStepBps: 7_500, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 385, enemyId: 'enemy_scout_fighter', count: 4, spacingTicks: 20,
          xFracBps: 8_500, xStepBps: -2_200, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'sine' },
        { atTick: 430, enemyId: 'enemy_flank_interceptor', count: 2, spacingTicks: 40,
          xFracBps: 1_000, xStepBps: 8_000, entryOffsetFx: 2_560, hpScaleBps: 10_000,
          path: 'straight', coopOnly: true },
        { atTick: 450, enemyId: 'enemy_light_tank', count: 2, spacingTicks: 30,
          xFracBps: 3_000, xStepBps: 5_500, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        // Fuel Depot (v0.6: Bomb Depots only in Sectors 2, 4, 6).
        { atTick: 500, enemyId: 'enemy_fuel_depot', count: 1, spacingTicks: 0,
          xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 525, enemyId: 'enemy_infantry_squad', count: 1, spacingTicks: 0,
          xFracBps: 8_500, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 545, enemyId: 'enemy_heavy_tank', count: 1, spacingTicks: 0,
          xFracBps: 7_500, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 590, enemyId: 'enemy_missile_corvette', count: 2, spacingTicks: 40,
          xFracBps: 2_000, xStepBps: 5_500, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
        { atTick: 650, enemyId: 'enemy_scout_fighter', count: 3, spacingTicks: 20,
          xFracBps: 8_500, xStepBps: -2_500, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'sine' },
        { atTick: 720, enemyId: 'enemy_shutter_bunker', count: 1, spacingTicks: 0,
          xFracBps: 2_000, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 745, enemyId: 'enemy_infantry_squad', count: 4, spacingTicks: 16,
          xFracBps: 1_000, xStepBps: 1_500, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 850, enemyId: 'enemy_aa_turret', count: 1, spacingTicks: 0,
          xFracBps: 8_500, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 900, enemyId: 'enemy_infantry_squad', count: 1, spacingTicks: 0,
          xFracBps: 8_500, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 960, enemyId: 'enemy_scout_fighter', count: 3, spacingTicks: 40,
          xFracBps: 1_000, xStepBps: 2_500, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'dive' },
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
                { atTick: 0, enemyId: 'enemy_scout_fighter', count: 4, spacingTicks: 14,
                  xFracBps: 1_800, xStepBps: 2_100, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'dive' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 0, enemyId: 'enemy_scout_fighter', count: 3, spacingTicks: 20,
                  xFracBps: 2_000, xStepBps: 2_500, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'sine' },
                { atTick: 45, enemyId: 'enemy_missile_corvette', count: 1, spacingTicks: 0,
                  xFracBps: 7_000, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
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
                { atTick: 0, enemyId: 'enemy_flank_interceptor', count: 4, spacingTicks: 15,
                  xFracBps: 1_600, xStepBps: 2_200, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'straight' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 0, enemyId: 'enemy_scout_fighter', count: 3, spacingTicks: 16,
                  xFracBps: 2_000, xStepBps: 3_000, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'sine' },
                { atTick: 45, enemyId: 'enemy_missile_corvette', count: 1, spacingTicks: 0,
                  xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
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
                { atTick: 0, enemyId: 'enemy_scout_fighter', count: 3, spacingTicks: 20,
                  xFracBps: 2_000, xStepBps: 3_000, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'dive' },
                { atTick: 45, enemyId: 'enemy_heavy_gunship', count: 1, spacingTicks: 0,
                  xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 6_144, hpScaleBps: 10_000, path: 'hover_then_leave' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 0, enemyId: 'enemy_flank_interceptor', count: 2, spacingTicks: 25,
                  xFracBps: 2_000, xStepBps: 6_000, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'straight' },
                { atTick: 45, enemyId: 'enemy_missile_corvette', count: 2, spacingTicks: 25,
                  xFracBps: 2_800, xStepBps: 4_400, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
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
              { atTick: 15, enemyId: 'enemy_flank_interceptor', count: 3, spacingTicks: 18,
                xFracBps: 2_000, xStepBps: 3_000, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'straight' },
              { atTick: 60, enemyId: 'enemy_heavy_gunship', count: 1, spacingTicks: 0,
                xFracBps: 7_000, xStepBps: 0, entryOffsetFx: 6_144, hpScaleBps: 10_000, path: 'hover_then_leave' },
              { atTick: 75, enemyId: 'enemy_flank_interceptor', count: 2, spacingTicks: 40,
                xFracBps: 1_000, xStepBps: 8_000, entryOffsetFx: 3_584, hpScaleBps: 10_000,
                path: 'straight', coopOnly: true },
            ],
          },
          {
            weight: 1,
            events: [
              { atTick: 0, enemyId: 'enemy_red_blimp', count: 1, spacingTicks: 0,
                xFracBps: 7_000, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
              { atTick: 20, enemyId: 'enemy_flank_interceptor', count: 2, spacingTicks: 25,
                xFracBps: 1_800, xStepBps: 6_400, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'straight' },
              { atTick: 55, enemyId: 'enemy_missile_corvette', count: 2, spacingTicks: 25,
                xFracBps: 2_500, xStepBps: 5_000, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
              { atTick: 85, enemyId: 'enemy_flank_interceptor', count: 2, spacingTicks: 40,
                xFracBps: 1_000, xStepBps: 8_000, entryOffsetFx: 3_584, hpScaleBps: 10_000,
                path: 'straight', coopOnly: true },
            ],
          },
        ],
      },
    },

    /* ---- seg4: Armored Depot & Iron Vanguard Mini-Boss (1_140t) ---- */
    {
      kind: 'fixed_set_piece',
      index: 4,
      durationTicks: 1_140,
      scrollSpeedFx: SCROLL_BASE_FX,
      events: [
        { atTick: 5, enemyId: 'enemy_heavy_tank', count: 1, spacingTicks: 0,
          xFracBps: 1_500, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 45, enemyId: 'enemy_fuel_depot', count: 1, spacingTicks: 0,
          xFracBps: 8_500, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 85, enemyId: 'enemy_infantry_squad', count: 1, spacingTicks: 0,
          xFracBps: 1_500, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 120, enemyId: 'enemy_heavy_tank', count: 2, spacingTicks: 60,
          xFracBps: 6_500, xStepBps: -3_500, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 150, enemyId: 'enemy_infantry_squad', count: 3, spacingTicks: 18,
          xFracBps: 2_000, xStepBps: 2_500, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        // Armored Retrofit Zeppelin -> guaranteed Retrofit Crate (exempt from HP scale).
        { atTick: 240, enemyId: 'enemy_retrofit_zeppelin', count: 1, spacingTicks: 0,
          xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 6_144, hpScaleBps: 10_000, path: 'hover_then_leave' },
        { atTick: 275, enemyId: 'enemy_scout_fighter', count: 3, spacingTicks: 12,
          xFracBps: 8_500, xStepBps: -1_500, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'dive' },
        { atTick: 305, enemyId: 'enemy_missile_corvette', count: 1, spacingTicks: 0,
          xFracBps: 1_500, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
        { atTick: 390, enemyId: 'enemy_scout_fighter', count: 3, spacingTicks: 12,
          xFracBps: 8_500, xStepBps: -1_500, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'sine' },
        { atTick: 420, enemyId: 'enemy_flank_interceptor', count: 2, spacingTicks: 40,
          xFracBps: 1_000, xStepBps: 8_000, entryOffsetFx: 2_560, hpScaleBps: 10_000,
          path: 'straight', coopOnly: true },
        { atTick: 455, enemyId: 'enemy_aa_turret', count: 2, spacingTicks: 30,
          xFracBps: 1_500, xStepBps: 5_500, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        // S1 Elite Mini-Boss: Iron Vanguard Gunship (800 HP, <= 12s par TTK, overlapping escorts).
        { atTick: 560, enemyId: 'enemy_heavy_gunship', count: 1, spacingTicks: 0,
          xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 6_144, hpScaleBps: 25_000,
          path: 'hover_then_leave', isMiniBoss: true, guaranteedDrop: 'medal_cache' },
        { atTick: 660, enemyId: 'enemy_flank_interceptor', count: 3, spacingTicks: 20,
          xFracBps: 8_500, xStepBps: -1_500, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'straight' },
        { atTick: 715, enemyId: 'enemy_light_tank', count: 2, spacingTicks: 26,
          xFracBps: 1_500, xStepBps: 5_500, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 815, enemyId: 'enemy_scout_fighter', count: 4, spacingTicks: 12,
          xFracBps: 1_000, xStepBps: 1_500, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'dive' },
        { atTick: 900, enemyId: 'enemy_heavy_tank', count: 1, spacingTicks: 0,
          xFracBps: 8_500, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 985, enemyId: 'enemy_aa_turret', count: 1, spacingTicks: 0,
          xFracBps: 1_500, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 1_050, enemyId: 'enemy_scout_fighter', count: 3, spacingTicks: 16,
          xFracBps: 8_500, xStepBps: -2_500, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'sine' },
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
                { atTick: 0, enemyId: 'enemy_flank_interceptor', count: 4, spacingTicks: 14,
                  xFracBps: 1_600, xStepBps: 2_200, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'straight' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 0, enemyId: 'enemy_scout_fighter', count: 4, spacingTicks: 15,
                  xFracBps: 1_500, xStepBps: 2_300, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'dive' },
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
                { atTick: 0, enemyId: 'enemy_flank_interceptor', count: 3, spacingTicks: 20,
                  xFracBps: 2_000, xStepBps: 3_000, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'straight' },
                { atTick: 45, enemyId: 'enemy_missile_corvette', count: 1, spacingTicks: 0,
                  xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 0, enemyId: 'enemy_flank_interceptor', count: 4, spacingTicks: 12,
                  xFracBps: 1_500, xStepBps: 2_300, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'straight' },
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
                  xFracBps: 2_800, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
                { atTick: 20, enemyId: 'enemy_scout_fighter', count: 2, spacingTicks: 25,
                  xFracBps: 2_500, xStepBps: 5_000, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'sine' },
                { atTick: 60, enemyId: 'enemy_missile_corvette', count: 1, spacingTicks: 0,
                  xFracBps: 3_500, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 0, enemyId: 'enemy_flank_interceptor', count: 3, spacingTicks: 20,
                  xFracBps: 2_000, xStepBps: 3_000, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'straight' },
                { atTick: 45, enemyId: 'enemy_heavy_gunship', count: 1, spacingTicks: 0,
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
              // Red Blimp #4 -> guaranteed Power pickup (Lv 2/3 pre-Boss-1 on clean run).
              { atTick: 0, enemyId: 'enemy_red_blimp', count: 1, spacingTicks: 0,
                xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
              { atTick: 10, enemyId: 'enemy_flank_interceptor', count: 3, spacingTicks: 18,
                xFracBps: 2_000, xStepBps: 3_000, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'straight' },
              { atTick: 60, enemyId: 'enemy_missile_corvette', count: 1, spacingTicks: 0,
                xFracBps: 3_000, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
              { atTick: 65, enemyId: 'enemy_flank_interceptor', count: 2, spacingTicks: 40,
                xFracBps: 1_000, xStepBps: 8_000, entryOffsetFx: 3_584, hpScaleBps: 10_000,
                path: 'straight', coopOnly: true },
            ],
          },
          {
            weight: 1,
            events: [
              { atTick: 0, enemyId: 'enemy_red_blimp', count: 1, spacingTicks: 0,
                xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
              { atTick: 15, enemyId: 'enemy_flank_interceptor', count: 2, spacingTicks: 25,
                xFracBps: 1_800, xStepBps: 6_400, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'straight' },
              { atTick: 55, enemyId: 'enemy_missile_corvette', count: 2, spacingTicks: 25,
                xFracBps: 2_500, xStepBps: 5_000, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
              { atTick: 85, enemyId: 'enemy_flank_interceptor', count: 2, spacingTicks: 40,
                xFracBps: 1_000, xStepBps: 8_000, entryOffsetFx: 3_584, hpScaleBps: 10_000,
                path: 'straight', coopOnly: true },
            ],
          },
        ],
      },
    },

    /* ---- seg6: Fortress Approach (900t, breather tail into Colossus) ---- */
    {
      kind: 'fixed_set_piece',
      index: 6,
      durationTicks: 900,
      scrollSpeedFx: SCROLL_BASE_FX,
      isBreatherTail: true,
      events: [
        { atTick: 5, enemyId: 'enemy_heavy_tank', count: 2, spacingTicks: 30,
          xFracBps: 1_500, xStepBps: 5_500, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 50, enemyId: 'enemy_aa_turret', count: 1, spacingTicks: 0,
          xFracBps: 8_500, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 80, enemyId: 'enemy_infantry_squad', count: 1, spacingTicks: 0,
          xFracBps: 1_500, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 105, enemyId: 'enemy_scout_fighter', count: 2, spacingTicks: 12,
          xFracBps: 8_500, xStepBps: -1_500, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'sine' },
        { atTick: 150, enemyId: 'enemy_fuel_depot', count: 2, spacingTicks: 21,
          xFracBps: 1_000, xStepBps: 7_500, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 170, enemyId: 'enemy_heavy_tank', count: 1, spacingTicks: 0,
          xFracBps: 8_500, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 220, enemyId: 'enemy_scout_fighter', count: 4, spacingTicks: 12,
          xFracBps: 1_000, xStepBps: 1_200, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'sine' },
        { atTick: 290, enemyId: 'enemy_aa_turret', count: 2, spacingTicks: 30,
          xFracBps: 8_500, xStepBps: -5_500, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 340, enemyId: 'enemy_heavy_tank', count: 2, spacingTicks: 30,
          xFracBps: 1_500, xStepBps: 5_500, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 400, enemyId: 'enemy_flank_interceptor', count: 2, spacingTicks: 40,
          xFracBps: 1_000, xStepBps: 8_000, entryOffsetFx: 2_560, hpScaleBps: 10_000,
          path: 'straight', coopOnly: true },
        { atTick: 430, enemyId: 'enemy_infantry_squad', count: 2, spacingTicks: 21,
          xFracBps: 8_500, xStepBps: -7_000, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 480, enemyId: 'enemy_missile_corvette', count: 2, spacingTicks: 30,
          xFracBps: 1_500, xStepBps: 5_500, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
        { atTick: 540, enemyId: 'enemy_scout_fighter', count: 3, spacingTicks: 12,
          xFracBps: 8_500, xStepBps: -1_500, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'sine' },
        { atTick: 580, enemyId: 'enemy_shutter_bunker', count: 1, spacingTicks: 0,
          xFracBps: 1_500, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 640, enemyId: 'enemy_heavy_tank', count: 1, spacingTicks: 0,
          xFracBps: 8_500, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 700, enemyId: 'enemy_infantry_squad', count: 4, spacingTicks: 12,
          xFracBps: 1_000, xStepBps: 1_200, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 800, enemyId: 'enemy_scout_fighter', count: 3, spacingTicks: 14,
          xFracBps: 8_500, xStepBps: -2_500, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'dive' },
      ],
    },

    /* ---- seg7: Boss Warning -> Iron Colossus ---- */
    {
      kind: 'boss',
      index: 7,
      bossId: 'boss_s1_colossus',
      entryTicks: 120,
    },
  ],
};
