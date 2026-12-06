// Fire Sharker v0.1 — Sector 1 "Emerald Foothills" stage script.
//
// Timing proof (60 Hz): fixed set pieces 720 + 600 + 720 + 540 = 2,580t (43.0s).
// Elastic transit runs ~1,300t baseline / ~480t mastered per transit:
//   baseline 2,580 + 3 x 1,300 = 6,480t; mastered 2,580 + 3 x 480 = 4,020t.
// Fixed set-piece salvage (full kill) = 754: seg1 141 / seg3 199 / seg5 198 / seg7 216,
// so partial kills + the 180 boss core easily pay >= 260 Salvage on Run 1.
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
  clearNoHitBonusSalvage: 60,
  clearXpReward: 120,
  segments: [
    /* ---- seg1: Opening Emerald Foothills outpost (720t) ---- */
    {
      kind: 'fixed_set_piece',
      index: 0,
      durationTicks: 720,
      scrollSpeedFx: SCROLL_BASE_FX,
      events: [
        { atTick: 30, enemyId: 'enemy_infantry_squad', count: 3, spacingTicks: 30,
          xFracBps: 2_000, xStepBps: 1_500, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 90, enemyId: 'enemy_light_tank', count: 1, spacingTicks: 0,
          xFracBps: 6_500, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 120, enemyId: 'enemy_flank_interceptor', count: 2, spacingTicks: 40,
          xFracBps: 1_000, xStepBps: 8_000, entryOffsetFx: 2_560, hpScaleBps: 10_000,
          path: 'straight', coopOnly: true },
        { atTick: 150, enemyId: 'enemy_scout_fighter', count: 3, spacingTicks: 20,
          xFracBps: 5_000, xStepBps: 1_000, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'sine' },
        { atTick: 210, enemyId: 'enemy_infantry_squad', count: 4, spacingTicks: 25,
          xFracBps: 8_000, xStepBps: -1_500, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 270, enemyId: 'enemy_light_tank', count: 2, spacingTicks: 60,
          xFracBps: 3_500, xStepBps: 4_000, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        // Red Blimp #1 -> guaranteed Power pickup.
        { atTick: 360, enemyId: 'enemy_red_blimp', count: 1, spacingTicks: 0,
          xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
        { atTick: 450, enemyId: 'enemy_infantry_squad', count: 3, spacingTicks: 30,
          xFracBps: 2_500, xStepBps: 2_500, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 470, enemyId: 'enemy_light_tank', count: 1, spacingTicks: 0,
          xFracBps: 7_500, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 500, enemyId: 'enemy_scout_fighter', count: 2, spacingTicks: 30,
          xFracBps: 3_000, xStepBps: 4_000, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'sine' },
        { atTick: 560, enemyId: 'enemy_scout_fighter', count: 4, spacingTicks: 15,
          xFracBps: 2_000, xStepBps: 2_000, entryOffsetFx: 1_536, hpScaleBps: 10_000, path: 'dive' },
      ],
    },

    /* ---- seg2: elastic transit (air only, ZERO ground units) ---- */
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
                { atTick: 0, enemyId: 'enemy_missile_corvette', count: 1, spacingTicks: 0,
                  xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
                { atTick: 40, enemyId: 'enemy_scout_fighter', count: 2, spacingTicks: 30,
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
                { atTick: 0, enemyId: 'enemy_missile_corvette', count: 1, spacingTicks: 0,
                  xFracBps: 3_000, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
                { atTick: 30, enemyId: 'enemy_scout_fighter', count: 3, spacingTicks: 20,
                  xFracBps: 5_000, xStepBps: 1_500, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'sine' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 0, enemyId: 'enemy_scout_fighter', count: 5, spacingTicks: 12,
                  xFracBps: 1_500, xStepBps: 1_750, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'dive' },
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
              { atTick: 0, enemyId: 'enemy_flank_interceptor', count: 2, spacingTicks: 30,
                xFracBps: 1_000, xStepBps: 8_000, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'straight' },
              { atTick: 20, enemyId: 'enemy_missile_corvette', count: 1, spacingTicks: 0,
                xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
              { atTick: 60, enemyId: 'enemy_flank_interceptor', count: 2, spacingTicks: 40,
                xFracBps: 1_000, xStepBps: 8_000, entryOffsetFx: 3_584, hpScaleBps: 10_000,
                path: 'straight', coopOnly: true },
            ],
          },
          {
            weight: 1,
            events: [
              // Red Blimp #2 -> guaranteed Power pickup.
              { atTick: 0, enemyId: 'enemy_red_blimp', count: 1, spacingTicks: 0,
                xFracBps: 7_000, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
              { atTick: 0, enemyId: 'enemy_missile_corvette', count: 2, spacingTicks: 90,
                xFracBps: 2_500, xStepBps: 5_000, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
              { atTick: 30, enemyId: 'enemy_flank_interceptor', count: 4, spacingTicks: 15,
                xFracBps: 2_000, xStepBps: 2_000, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'straight' },
              { atTick: 90, enemyId: 'enemy_flank_interceptor', count: 2, spacingTicks: 40,
                xFracBps: 1_000, xStepBps: 8_000, entryOffsetFx: 3_584, hpScaleBps: 10_000,
                path: 'straight', coopOnly: true },
            ],
          },
        ],
      },
    },

    /* ---- seg3: Bunker & Convoy Ridge (600t) ---- */
    {
      kind: 'fixed_set_piece',
      index: 2,
      durationTicks: 600,
      scrollSpeedFx: SCROLL_BASE_FX,
      events: [
        { atTick: 30, enemyId: 'enemy_shutter_bunker', count: 1, spacingTicks: 0,
          xFracBps: 3_000, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 60, enemyId: 'enemy_aa_turret', count: 1, spacingTicks: 0,
          xFracBps: 7_500, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 120, enemyId: 'enemy_infantry_squad', count: 3, spacingTicks: 30,
          xFracBps: 2_500, xStepBps: 1_500, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 120, enemyId: 'enemy_light_tank', count: 1, spacingTicks: 0,
          xFracBps: 6_500, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        // Supply Convoy Truck -> Blueprint Fragment + 3 Medals.
        { atTick: 180, enemyId: 'enemy_supply_convoy_truck', count: 1, spacingTicks: 0,
          xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 240, enemyId: 'enemy_shutter_bunker', count: 1, spacingTicks: 0,
          xFracBps: 6_500, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 240, enemyId: 'enemy_aa_turret', count: 1, spacingTicks: 0,
          xFracBps: 2_000, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 300, enemyId: 'enemy_fuel_depot', count: 2, spacingTicks: 90,
          xFracBps: 1_500, xStepBps: 7_000, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        // Red Blimp #3 -> guaranteed Power pickup.
        { atTick: 300, enemyId: 'enemy_red_blimp', count: 1, spacingTicks: 0,
          xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
        { atTick: 300, enemyId: 'enemy_scout_fighter', count: 3, spacingTicks: 20,
          xFracBps: 2_500, xStepBps: 2_500, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'sine' },
        { atTick: 330, enemyId: 'enemy_flank_interceptor', count: 2, spacingTicks: 40,
          xFracBps: 1_000, xStepBps: 8_000, entryOffsetFx: 2_560, hpScaleBps: 10_000,
          path: 'straight', coopOnly: true },
        { atTick: 360, enemyId: 'enemy_light_tank', count: 2, spacingTicks: 60,
          xFracBps: 3_500, xStepBps: 4_000, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        // Bomb Depot -> guaranteed Bomb pickup.
        { atTick: 420, enemyId: 'enemy_bomb_depot', count: 1, spacingTicks: 0,
          xFracBps: 4_000, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 480, enemyId: 'enemy_infantry_squad', count: 4, spacingTicks: 25,
          xFracBps: 2_000, xStepBps: 2_000, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 480, enemyId: 'enemy_scout_fighter', count: 2, spacingTicks: 30,
          xFracBps: 6_000, xStepBps: 3_000, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'dive' },
        { atTick: 540, enemyId: 'enemy_aa_turret', count: 1, spacingTicks: 0,
          xFracBps: 5_500, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
      ],
    },

    /* ---- seg4: elastic transit (air only, ZERO ground units) ---- */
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
                { atTick: 0, enemyId: 'enemy_scout_fighter', count: 5, spacingTicks: 12,
                  xFracBps: 1_500, xStepBps: 1_750, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'dive' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 0, enemyId: 'enemy_missile_corvette', count: 1, spacingTicks: 0,
                  xFracBps: 7_000, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
                { atTick: 30, enemyId: 'enemy_scout_fighter', count: 2, spacingTicks: 30,
                  xFracBps: 2_000, xStepBps: 3_000, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'sine' },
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
                { atTick: 0, enemyId: 'enemy_flank_interceptor', count: 3, spacingTicks: 15,
                  xFracBps: 1_500, xStepBps: 3_500, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'straight' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 0, enemyId: 'enemy_scout_fighter', count: 4, spacingTicks: 15,
                  xFracBps: 1_500, xStepBps: 2_300, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'sine' },
                { atTick: 60, enemyId: 'enemy_missile_corvette', count: 1, spacingTicks: 0,
                  xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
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
              { atTick: 0, enemyId: 'enemy_heavy_gunship', count: 1, spacingTicks: 0,
                xFracBps: 7_000, xStepBps: 0, entryOffsetFx: 6_144, hpScaleBps: 10_000, path: 'hover_then_leave' },
              { atTick: 40, enemyId: 'enemy_missile_corvette', count: 1, spacingTicks: 0,
                xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
              { atTick: 80, enemyId: 'enemy_flank_interceptor', count: 2, spacingTicks: 40,
                xFracBps: 1_000, xStepBps: 8_000, entryOffsetFx: 3_584, hpScaleBps: 10_000,
                path: 'straight', coopOnly: true },
            ],
          },
          {
            weight: 1,
            events: [
              { atTick: 0, enemyId: 'enemy_red_blimp', count: 1, spacingTicks: 0,
                xFracBps: 7_000, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
              { atTick: 20, enemyId: 'enemy_missile_corvette', count: 2, spacingTicks: 90,
                xFracBps: 2_000, xStepBps: 3_000, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
              { atTick: 60, enemyId: 'enemy_flank_interceptor', count: 2, spacingTicks: 30,
                xFracBps: 1_500, xStepBps: 7_000, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'straight' },
              { atTick: 90, enemyId: 'enemy_flank_interceptor', count: 2, spacingTicks: 40,
                xFracBps: 1_000, xStepBps: 8_000, entryOffsetFx: 3_584, hpScaleBps: 10_000,
                path: 'straight', coopOnly: true },
            ],
          },
        ],
      },
    },

    /* ---- seg5: Armored Depot (720t) ---- */
    {
      kind: 'fixed_set_piece',
      index: 4,
      durationTicks: 720,
      scrollSpeedFx: SCROLL_BASE_FX,
      events: [
        { atTick: 30, enemyId: 'enemy_heavy_tank', count: 1, spacingTicks: 0,
          xFracBps: 3_000, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 30, enemyId: 'enemy_fuel_depot', count: 1, spacingTicks: 0,
          xFracBps: 7_500, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 120, enemyId: 'enemy_heavy_tank', count: 2, spacingTicks: 120,
          xFracBps: 6_500, xStepBps: -4_000, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 120, enemyId: 'enemy_infantry_squad', count: 3, spacingTicks: 30,
          xFracBps: 2_000, xStepBps: 1_500, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        // Armored Retrofit Zeppelin -> guaranteed Retrofit Crate.
        { atTick: 240, enemyId: 'enemy_retrofit_zeppelin', count: 1, spacingTicks: 0,
          xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 6_144, hpScaleBps: 10_000, path: 'hover_then_leave' },
        { atTick: 360, enemyId: 'enemy_missile_corvette', count: 1, spacingTicks: 0,
          xFracBps: 2_500, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
        { atTick: 360, enemyId: 'enemy_scout_fighter', count: 3, spacingTicks: 20,
          xFracBps: 5_500, xStepBps: 1_500, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'sine' },
        { atTick: 420, enemyId: 'enemy_flank_interceptor', count: 2, spacingTicks: 40,
          xFracBps: 1_000, xStepBps: 8_000, entryOffsetFx: 2_560, hpScaleBps: 10_000,
          path: 'straight', coopOnly: true },
        // Red Blimp #5 -> guaranteed Power pickup.
        { atTick: 480, enemyId: 'enemy_red_blimp', count: 1, spacingTicks: 0,
          xFracBps: 7_500, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
        { atTick: 540, enemyId: 'enemy_scout_fighter', count: 2, spacingTicks: 30,
          xFracBps: 2_500, xStepBps: 5_000, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'dive' },
        { atTick: 600, enemyId: 'enemy_heavy_tank', count: 1, spacingTicks: 0,
          xFracBps: 4_000, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 600, enemyId: 'enemy_aa_turret', count: 1, spacingTicks: 0,
          xFracBps: 8_000, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 600, enemyId: 'enemy_scout_fighter', count: 2, spacingTicks: 30,
          xFracBps: 3_000, xStepBps: 4_000, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'sine' },
      ],
    },

    /* ---- seg6: elastic transit (air only, ZERO ground units) ---- */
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
                { atTick: 0, enemyId: 'enemy_flank_interceptor', count: 3, spacingTicks: 15,
                  xFracBps: 1_500, xStepBps: 3_500, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'straight' },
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
                { atTick: 0, enemyId: 'enemy_missile_corvette', count: 1, spacingTicks: 0,
                  xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
                { atTick: 30, enemyId: 'enemy_flank_interceptor', count: 2, spacingTicks: 30,
                  xFracBps: 2_000, xStepBps: 6_000, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'straight' },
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
              { atTick: 0, enemyId: 'enemy_flank_interceptor', count: 4, spacingTicks: 12,
                xFracBps: 1_500, xStepBps: 2_300, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'straight' },
              { atTick: 30, enemyId: 'enemy_missile_corvette', count: 2, spacingTicks: 90,
                xFracBps: 2_500, xStepBps: 5_000, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
              { atTick: 60, enemyId: 'enemy_flank_interceptor', count: 2, spacingTicks: 40,
                xFracBps: 1_000, xStepBps: 8_000, entryOffsetFx: 3_584, hpScaleBps: 10_000,
                path: 'straight', coopOnly: true },
            ],
          },
          {
            weight: 1,
            events: [
              // Red Blimp #6 -> guaranteed Power pickup (Lv 4 MAX POWER on clean run).
              { atTick: 0, enemyId: 'enemy_red_blimp', count: 1, spacingTicks: 0,
                xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
              { atTick: 0, enemyId: 'enemy_missile_corvette', count: 3, spacingTicks: 60,
                xFracBps: 2_000, xStepBps: 3_000, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
              { atTick: 30, enemyId: 'enemy_flank_interceptor', count: 2, spacingTicks: 30,
                xFracBps: 1_500, xStepBps: 7_000, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'straight' },
              { atTick: 90, enemyId: 'enemy_flank_interceptor', count: 2, spacingTicks: 40,
                xFracBps: 1_000, xStepBps: 8_000, entryOffsetFx: 3_584, hpScaleBps: 10_000,
                path: 'straight', coopOnly: true },
            ],
          },
        ],
      },
    },

    /* ---- seg7: Fortress Approach (540t) ---- */
    {
      kind: 'fixed_set_piece',
      index: 6,
      durationTicks: 540,
      scrollSpeedFx: SCROLL_BASE_FX,
      events: [
        { atTick: 30, enemyId: 'enemy_heavy_tank', count: 2, spacingTicks: 90,
          xFracBps: 2_500, xStepBps: 5_000, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 30, enemyId: 'enemy_aa_turret', count: 1, spacingTicks: 0,
          xFracBps: 7_500, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 150, enemyId: 'enemy_fuel_depot', count: 2, spacingTicks: 60,
          xFracBps: 1_000, xStepBps: 8_000, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 150, enemyId: 'enemy_heavy_tank', count: 1, spacingTicks: 0,
          xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 150, enemyId: 'enemy_scout_fighter', count: 3, spacingTicks: 20,
          xFracBps: 3_000, xStepBps: 2_000, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'sine' },
        // Red Blimp #7 -> guaranteed Power pickup (safety net / MAX Overcharge before Colossus).
        { atTick: 240, enemyId: 'enemy_red_blimp', count: 1, spacingTicks: 0,
          xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
        { atTick: 270, enemyId: 'enemy_aa_turret', count: 2, spacingTicks: 120,
          xFracBps: 2_000, xStepBps: 6_000, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 270, enemyId: 'enemy_heavy_tank', count: 2, spacingTicks: 90,
          xFracBps: 4_500, xStepBps: 3_000, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 300, enemyId: 'enemy_flank_interceptor', count: 2, spacingTicks: 40,
          xFracBps: 1_000, xStepBps: 8_000, entryOffsetFx: 2_560, hpScaleBps: 10_000,
          path: 'straight', coopOnly: true },
        { atTick: 390, enemyId: 'enemy_fuel_depot', count: 1, spacingTicks: 0,
          xFracBps: 3_000, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 390, enemyId: 'enemy_heavy_tank', count: 1, spacingTicks: 0,
          xFracBps: 7_000, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 390, enemyId: 'enemy_infantry_squad', count: 4, spacingTicks: 25,
          xFracBps: 2_000, xStepBps: 2_000, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 480, enemyId: 'enemy_scout_fighter', count: 3, spacingTicks: 20,
          xFracBps: 2_500, xStepBps: 2_500, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'dive' },
      ],
    },

    /* ---- seg8: Boss Warning -> Siege-Tank Colossus ---- */
    {
      kind: 'boss',
      index: 7,
      bossId: 'boss_s1_colossus',
      entryTicks: 120,
    },
  ],
};
