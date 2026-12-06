// Fire Sharker v0.4 — Sector 4 "Scorched Dune Bastion" stage script (Act II, 1.3x Salvage, 2.9x HP).
//
// Elastic-Invariant Surface-Safe X-Corridors (LOCKED CONTRACT):
//   - Central 'water' oasis corridor (segments 1..4 only) strictly in x in [114, 156] px.
//   - ALL S4 'land' units spawn strictly in west x in [28, 98] px (xFracBps 1_100..3_500)
//     OR east x in [172, 242] px (xFracBps 6_500..8_900) with moveSpeedFx: 0.
//   - Fixed total: 1_260 + 1_260 + 1_320 + 1_200 = 5_040t (84.0s).
//   - 1 Elite Mini-Boss on seg 4 (Dune Fortress Gunship, isMiniBoss: true, <= 12s par TTK).
//   - 4 stage P drops (+ 1 Boss Ph2 Recovery Blimp = 5 P total).
import { SCROLL_BASE_FX, SCROLL_ELASTIC_MAX_FX, TERRAIN_TILE_FX } from '../../sim/constants';
import type { SectorDef } from '../types';

const S4_HP = 29_000; // 2.9x combat HP (exempt: supply caches, P-carriers, Retrofit Zeppelin)

export const SECTOR_4: SectorDef = {
  id: 'sec_4_scorched_dune',
  index: 3,
  actIndex: 2,
  actSalvageBps: 13_000,
  trackId: 'bgm_sector4',
  bossTrackId: 'bgm_boss_act',
  techTier: 2,
  bossId: 'boss_s4_twin_leviathan',
  clearNoHitBonusSalvage: 10,
  clearXpReward: 200,
  segments: [
    /* ---- seg0: Dune Perimeter (1_260t, dry bastion) ---- */
    {
      kind: 'fixed_set_piece',
      index: 0,
      durationTicks: 1_260,
      scrollSpeedFx: SCROLL_BASE_FX,
      events: [
        { atTick: 35, enemyId: 'enemy_desert_shutter_bunker', count: 1, spacingTicks: 0,
          xFracBps: 2_400, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'scroll_ground' },
        { atTick: 80, enemyId: 'enemy_rocket_battery', count: 1, spacingTicks: 0,
          xFracBps: 7_600, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'scroll_ground' },
        { atTick: 130, enemyId: 'enemy_dune_skimmer', count: 4, spacingTicks: 20,
          xFracBps: 1_800, xStepBps: 2_100, entryOffsetFx: 2_560, hpScaleBps: S4_HP, path: 'strafe_h' },
        { atTick: 170, enemyId: 'enemy_dune_skimmer', count: 2, spacingTicks: 35,
          xFracBps: 1_500, xStepBps: 7_000, entryOffsetFx: 2_560, hpScaleBps: S4_HP,
          path: 'strafe_h', coopOnly: true },
        { atTick: 230, enemyId: 'enemy_fuel_depot', count: 1, spacingTicks: 0,
          xFracBps: 2_200, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 290, enemyId: 'enemy_mirage_ace', count: 2, spacingTicks: 40,
          xFracBps: 2_800, xStepBps: 4_400, entryOffsetFx: 2_560, hpScaleBps: S4_HP, path: 'ace_ambush' },
        { atTick: 325, enemyId: 'enemy_dune_skimmer', count: 6, spacingTicks: 12,
          xFracBps: 1_500, xStepBps: 1_400, entryOffsetFx: 2_560, hpScaleBps: S4_HP, path: 'strafe_h' },
        // Red Blimp #1 -> guaranteed Power pickup.
        { atTick: 360, enemyId: 'enemy_red_blimp', count: 1, spacingTicks: 0,
          xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
        { atTick: 430, enemyId: 'enemy_desert_shutter_bunker', count: 1, spacingTicks: 0,
          xFracBps: 7_400, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'scroll_ground' },
        { atTick: 500, enemyId: 'enemy_dune_skimmer', count: 4, spacingTicks: 18,
          xFracBps: 2_000, xStepBps: 2_000, entryOffsetFx: 2_560, hpScaleBps: S4_HP, path: 'strafe_h' },
        { atTick: 600, enemyId: 'enemy_rocket_battery', count: 1, spacingTicks: 0,
          xFracBps: 2_600, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'scroll_ground' },
        { atTick: 660, enemyId: 'enemy_mirage_ace', count: 2, spacingTicks: 40,
          xFracBps: 2_400, xStepBps: 5_200, entryOffsetFx: 2_560, hpScaleBps: S4_HP, path: 'ace_ambush' },
        { atTick: 760, enemyId: 'enemy_desert_shutter_bunker', count: 1, spacingTicks: 0,
          xFracBps: 7_500, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'scroll_ground' },
        { atTick: 830, enemyId: 'enemy_dune_skimmer', count: 4, spacingTicks: 18,
          xFracBps: 1_800, xStepBps: 2_100, entryOffsetFx: 2_560, hpScaleBps: S4_HP, path: 'strafe_h' },
        { atTick: 885, enemyId: 'enemy_dune_skimmer', count: 6, spacingTicks: 12,
          xFracBps: 1_500, xStepBps: 1_400, entryOffsetFx: 2_560, hpScaleBps: S4_HP, path: 'strafe_h' },
        { atTick: 940, enemyId: 'enemy_rocket_battery', count: 1, spacingTicks: 0,
          xFracBps: 7_600, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'scroll_ground' },
        { atTick: 1_020, enemyId: 'enemy_mirage_ace', count: 2, spacingTicks: 40,
          xFracBps: 3_000, xStepBps: 4_000, entryOffsetFx: 2_560, hpScaleBps: S4_HP, path: 'ace_ambush' },
        { atTick: 1_120, enemyId: 'enemy_dune_skimmer', count: 4, spacingTicks: 16,
          xFracBps: 2_000, xStepBps: 2_000, entryOffsetFx: 2_560, hpScaleBps: S4_HP, path: 'strafe_h' },
      ],
    },

    /* ---- seg1: elastic transit I — Oasis Canyon (3 filler + 1 final, air only) ---- */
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
                { atTick: 0, enemyId: 'enemy_dune_skimmer', count: 4, spacingTicks: 16,
                  xFracBps: 1_800, xStepBps: 2_100, entryOffsetFx: 2_560, hpScaleBps: S4_HP, path: 'strafe_h' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 0, enemyId: 'enemy_mirage_ace', count: 1, spacingTicks: 0,
                  xFracBps: 7_500, xStepBps: 0, entryOffsetFx: 2_560, hpScaleBps: S4_HP, path: 'ace_ambush' },
                { atTick: 30, enemyId: 'enemy_dune_skimmer', count: 3, spacingTicks: 20,
                  xFracBps: 2_000, xStepBps: 3_000, entryOffsetFx: 2_560, hpScaleBps: S4_HP, path: 'strafe_h' },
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
                { atTick: 0, enemyId: 'enemy_dune_skimmer', count: 5, spacingTicks: 14,
                  xFracBps: 1_600, xStepBps: 1_700, entryOffsetFx: 2_560, hpScaleBps: S4_HP, path: 'strafe_h' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 0, enemyId: 'enemy_missile_corvette', count: 1, spacingTicks: 0,
                  xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: S4_HP, path: 'hover_then_leave' },
                { atTick: 30, enemyId: 'enemy_dune_skimmer', count: 3, spacingTicks: 20,
                  xFracBps: 2_000, xStepBps: 3_000, entryOffsetFx: 2_560, hpScaleBps: S4_HP, path: 'strafe_h' },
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
                { atTick: 0, enemyId: 'enemy_mirage_ace', count: 2, spacingTicks: 35,
                  xFracBps: 2_500, xStepBps: 5_000, entryOffsetFx: 2_560, hpScaleBps: S4_HP, path: 'ace_ambush' },
                { atTick: 35, enemyId: 'enemy_dune_skimmer', count: 3, spacingTicks: 18,
                  xFracBps: 2_000, xStepBps: 3_000, entryOffsetFx: 2_560, hpScaleBps: S4_HP, path: 'strafe_h' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 0, enemyId: 'enemy_heavy_gunship', count: 1, spacingTicks: 0,
                  xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 6_144, hpScaleBps: S4_HP, path: 'hover_then_leave' },
                { atTick: 30, enemyId: 'enemy_dune_skimmer', count: 3, spacingTicks: 20,
                  xFracBps: 2_000, xStepBps: 3_000, entryOffsetFx: 2_560, hpScaleBps: S4_HP, path: 'strafe_h' },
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
              { atTick: 20, enemyId: 'enemy_dune_skimmer', count: 4, spacingTicks: 18,
                xFracBps: 1_800, xStepBps: 2_100, entryOffsetFx: 2_560, hpScaleBps: S4_HP, path: 'strafe_h' },
              { atTick: 50, enemyId: 'enemy_dune_skimmer', count: 2, spacingTicks: 35,
                xFracBps: 1_500, xStepBps: 7_000, entryOffsetFx: 2_560, hpScaleBps: S4_HP,
                path: 'strafe_h', coopOnly: true },
            ],
          },
          {
            weight: 1,
            events: [
              { atTick: 0, enemyId: 'enemy_red_blimp', count: 1, spacingTicks: 0,
                xFracBps: 7_000, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
              { atTick: 20, enemyId: 'enemy_mirage_ace', count: 1, spacingTicks: 0,
                xFracBps: 2_500, xStepBps: 0, entryOffsetFx: 2_560, hpScaleBps: S4_HP, path: 'ace_ambush' },
              { atTick: 35, enemyId: 'enemy_dune_skimmer', count: 3, spacingTicks: 20,
                xFracBps: 2_000, xStepBps: 3_000, entryOffsetFx: 2_560, hpScaleBps: S4_HP, path: 'strafe_h' },
              { atTick: 65, enemyId: 'enemy_dune_skimmer', count: 2, spacingTicks: 35,
                xFracBps: 1_500, xStepBps: 7_000, entryOffsetFx: 2_560, hpScaleBps: S4_HP,
                path: 'strafe_h', coopOnly: true },
            ],
          },
        ],
      },
    },

    /* ---- seg2: Oasis Convoy Banks (1_260t, oasis active in [114, 156] px) ---- */
    {
      kind: 'fixed_set_piece',
      index: 2,
      durationTicks: 1_260,
      scrollSpeedFx: SCROLL_BASE_FX,
      events: [
        { atTick: 35, enemyId: 'enemy_desert_shutter_bunker', count: 1, spacingTicks: 0,
          xFracBps: 2_300, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'scroll_ground' },
        { atTick: 75, enemyId: 'enemy_rocket_battery', count: 1, spacingTicks: 0,
          xFracBps: 7_700, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'scroll_ground' },
        // Desert Convoy #1 -> Blueprint Fragment + 5 Medals (supply exempt, west road).
        { atTick: 140, enemyId: 'enemy_desert_convoy', count: 1, spacingTicks: 0,
          xFracBps: 2_600, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 210, enemyId: 'enemy_fuel_depot', count: 1, spacingTicks: 0,
          xFracBps: 7_800, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 270, enemyId: 'enemy_dune_skimmer', count: 4, spacingTicks: 18,
          xFracBps: 1_800, xStepBps: 2_100, entryOffsetFx: 2_560, hpScaleBps: S4_HP, path: 'strafe_h' },
        { atTick: 360, enemyId: 'enemy_mirage_ace', count: 2, spacingTicks: 40,
          xFracBps: 2_600, xStepBps: 4_800, entryOffsetFx: 2_560, hpScaleBps: S4_HP, path: 'ace_ambush' },
        { atTick: 400, enemyId: 'enemy_dune_skimmer', count: 6, spacingTicks: 12,
          xFracBps: 1_500, xStepBps: 1_400, entryOffsetFx: 2_560, hpScaleBps: S4_HP, path: 'strafe_h' },
        { atTick: 440, enemyId: 'enemy_desert_shutter_bunker', count: 1, spacingTicks: 0,
          xFracBps: 7_200, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'scroll_ground' },
        // Bomb Depot on west bank (supply exempt).
        { atTick: 500, enemyId: 'enemy_bomb_depot', count: 1, spacingTicks: 0,
          xFracBps: 2_200, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 570, enemyId: 'enemy_rocket_battery', count: 1, spacingTicks: 0,
          xFracBps: 2_800, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'scroll_ground' },
        { atTick: 630, enemyId: 'enemy_dune_skimmer', count: 2, spacingTicks: 25,
          xFracBps: 2_500, xStepBps: 5_000, entryOffsetFx: 2_560, hpScaleBps: S4_HP,
          path: 'strafe_h', minThreatRank: 1 },
        { atTick: 650, enemyId: 'enemy_dune_skimmer', count: 4, spacingTicks: 18,
          xFracBps: 2_000, xStepBps: 2_000, entryOffsetFx: 2_560, hpScaleBps: S4_HP, path: 'strafe_h' },
        { atTick: 760, enemyId: 'enemy_desert_shutter_bunker', count: 1, spacingTicks: 0,
          xFracBps: 7_600, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'scroll_ground' },
        { atTick: 840, enemyId: 'enemy_mirage_ace', count: 2, spacingTicks: 40,
          xFracBps: 2_400, xStepBps: 5_200, entryOffsetFx: 2_560, hpScaleBps: S4_HP, path: 'ace_ambush' },
        { atTick: 890, enemyId: 'enemy_dune_skimmer', count: 6, spacingTicks: 12,
          xFracBps: 1_500, xStepBps: 1_400, entryOffsetFx: 2_560, hpScaleBps: S4_HP, path: 'strafe_h' },
        { atTick: 940, enemyId: 'enemy_rocket_battery', count: 1, spacingTicks: 0,
          xFracBps: 2_500, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'scroll_ground' },
        { atTick: 1_020, enemyId: 'enemy_dune_skimmer', count: 4, spacingTicks: 18,
          xFracBps: 1_800, xStepBps: 2_100, entryOffsetFx: 2_560, hpScaleBps: S4_HP, path: 'strafe_h' },
        { atTick: 1_130, enemyId: 'enemy_mirage_ace', count: 2, spacingTicks: 35,
          xFracBps: 2_800, xStepBps: 4_400, entryOffsetFx: 2_560, hpScaleBps: S4_HP, path: 'ace_ambush' },
      ],
    },

    /* ---- seg3: elastic transit II — Oasis Canyon (3 filler + 1 final, air only) ---- */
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
                { atTick: 0, enemyId: 'enemy_dune_skimmer', count: 5, spacingTicks: 14,
                  xFracBps: 1_600, xStepBps: 1_700, entryOffsetFx: 2_560, hpScaleBps: S4_HP, path: 'strafe_h' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 0, enemyId: 'enemy_mirage_ace', count: 2, spacingTicks: 35,
                  xFracBps: 2_500, xStepBps: 5_000, entryOffsetFx: 2_560, hpScaleBps: S4_HP, path: 'ace_ambush' },
                { atTick: 30, enemyId: 'enemy_dune_skimmer', count: 3, spacingTicks: 18,
                  xFracBps: 2_000, xStepBps: 3_000, entryOffsetFx: 2_560, hpScaleBps: S4_HP, path: 'strafe_h' },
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
                  xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 6_144, hpScaleBps: S4_HP, path: 'hover_then_leave' },
                { atTick: 30, enemyId: 'enemy_dune_skimmer', count: 3, spacingTicks: 20,
                  xFracBps: 2_000, xStepBps: 3_000, entryOffsetFx: 2_560, hpScaleBps: S4_HP, path: 'strafe_h' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 0, enemyId: 'enemy_dune_skimmer', count: 4, spacingTicks: 16,
                  xFracBps: 1_800, xStepBps: 2_100, entryOffsetFx: 2_560, hpScaleBps: S4_HP, path: 'strafe_h' },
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
                { atTick: 0, enemyId: 'enemy_missile_corvette', count: 2, spacingTicks: 50,
                  xFracBps: 2_800, xStepBps: 4_400, entryOffsetFx: 4_096, hpScaleBps: S4_HP, path: 'hover_then_leave' },
                { atTick: 30, enemyId: 'enemy_mirage_ace', count: 2, spacingTicks: 35,
                  xFracBps: 2_500, xStepBps: 5_000, entryOffsetFx: 2_560, hpScaleBps: S4_HP, path: 'ace_ambush' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 0, enemyId: 'enemy_dune_skimmer', count: 5, spacingTicks: 14,
                  xFracBps: 1_600, xStepBps: 1_700, entryOffsetFx: 2_560, hpScaleBps: S4_HP, path: 'strafe_h' },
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
              { atTick: 20, enemyId: 'enemy_mirage_ace', count: 1, spacingTicks: 0,
                xFracBps: 7_200, xStepBps: 0, entryOffsetFx: 2_560, hpScaleBps: S4_HP, path: 'ace_ambush' },
              { atTick: 35, enemyId: 'enemy_dune_skimmer', count: 3, spacingTicks: 20,
                xFracBps: 2_000, xStepBps: 3_000, entryOffsetFx: 2_560, hpScaleBps: S4_HP, path: 'strafe_h' },
              { atTick: 50, enemyId: 'enemy_mirage_ace', count: 1, spacingTicks: 0,
                xFracBps: 2_500, xStepBps: 0, entryOffsetFx: 2_560, hpScaleBps: S4_HP,
                path: 'ace_ambush', minThreatRank: 1 },
              { atTick: 65, enemyId: 'enemy_dune_skimmer', count: 2, spacingTicks: 35,
                xFracBps: 1_500, xStepBps: 7_000, entryOffsetFx: 2_560, hpScaleBps: S4_HP,
                path: 'strafe_h', coopOnly: true },
            ],
          },
          {
            weight: 1,
            events: [
              { atTick: 0, enemyId: 'enemy_red_blimp', count: 1, spacingTicks: 0,
                xFracBps: 7_000, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
              { atTick: 20, enemyId: 'enemy_dune_skimmer', count: 4, spacingTicks: 18,
                xFracBps: 1_800, xStepBps: 2_100, entryOffsetFx: 2_560, hpScaleBps: S4_HP, path: 'strafe_h' },
              { atTick: 45, enemyId: 'enemy_mirage_ace', count: 1, spacingTicks: 0,
                xFracBps: 7_200, xStepBps: 0, entryOffsetFx: 2_560, hpScaleBps: S4_HP,
                path: 'ace_ambush', minThreatRank: 1 },
              { atTick: 70, enemyId: 'enemy_dune_skimmer', count: 2, spacingTicks: 35,
                xFracBps: 1_500, xStepBps: 7_000, entryOffsetFx: 2_560, hpScaleBps: S4_HP,
                path: 'strafe_h', coopOnly: true },
            ],
          },
        ],
      },
    },

    /* ---- seg4: Mesa Bastion & Dune Fortress Mini-Boss (1_320t) ---- */
    {
      kind: 'fixed_set_piece',
      index: 4,
      durationTicks: 1_320,
      scrollSpeedFx: SCROLL_BASE_FX,
      events: [
        { atTick: 35, enemyId: 'enemy_rocket_battery', count: 1, spacingTicks: 0,
          xFracBps: 2_400, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'scroll_ground' },
        { atTick: 80, enemyId: 'enemy_desert_shutter_bunker', count: 1, spacingTicks: 0,
          xFracBps: 7_600, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'scroll_ground' },
        // Desert Convoy #2 -> 5-medal cache arc + 5 medals (supply exempt, east bank).
        { atTick: 150, enemyId: 'enemy_desert_convoy', count: 1, spacingTicks: 0,
          xFracBps: 7_400, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000,
          path: 'scroll_ground', guaranteedDrop: 'medal_cache' },
        // Armored Retrofit Zeppelin -> guaranteed Retrofit Crate (exempt).
        { atTick: 240, enemyId: 'enemy_retrofit_zeppelin', count: 1, spacingTicks: 0,
          xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 6_144, hpScaleBps: 10_000, path: 'hover_then_leave' },
        { atTick: 290, enemyId: 'enemy_dune_skimmer', count: 6, spacingTicks: 12,
          xFracBps: 1_500, xStepBps: 1_400, entryOffsetFx: 2_560, hpScaleBps: S4_HP, path: 'strafe_h' },
        { atTick: 340, enemyId: 'enemy_fuel_depot', count: 1, spacingTicks: 0,
          xFracBps: 2_300, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 390, enemyId: 'enemy_rocket_battery', count: 1, spacingTicks: 0,
          xFracBps: 7_500, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'scroll_ground' },
        { atTick: 470, enemyId: 'enemy_dune_skimmer', count: 4, spacingTicks: 18,
          xFracBps: 1_800, xStepBps: 2_100, entryOffsetFx: 2_560, hpScaleBps: S4_HP, path: 'strafe_h' },
        { atTick: 570, enemyId: 'enemy_desert_shutter_bunker', count: 1, spacingTicks: 0,
          xFracBps: 2_600, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'scroll_ground' },
        // S4 Elite Mini-Boss: Dune Fortress Gunship (1,760 HP, <= 12s par TTK).
        { atTick: 650, enemyId: 'enemy_heavy_gunship', count: 1, spacingTicks: 0,
          xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 6_144, hpScaleBps: 55_000,
          path: 'hover_then_leave', isMiniBoss: true, guaranteedDrop: 'medal_cache' },
        { atTick: 720, enemyId: 'enemy_mirage_ace', count: 2, spacingTicks: 40,
          xFracBps: 2_500, xStepBps: 5_000, entryOffsetFx: 2_560, hpScaleBps: S4_HP, path: 'ace_ambush' },
        { atTick: 820, enemyId: 'enemy_dune_skimmer', count: 4, spacingTicks: 18,
          xFracBps: 2_000, xStepBps: 2_000, entryOffsetFx: 2_560, hpScaleBps: S4_HP, path: 'strafe_h' },
        { atTick: 875, enemyId: 'enemy_dune_skimmer', count: 6, spacingTicks: 12,
          xFracBps: 1_500, xStepBps: 1_400, entryOffsetFx: 2_560, hpScaleBps: S4_HP, path: 'strafe_h' },
        { atTick: 930, enemyId: 'enemy_rocket_battery', count: 1, spacingTicks: 0,
          xFracBps: 7_400, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'scroll_ground' },
        { atTick: 1_010, enemyId: 'enemy_desert_shutter_bunker', count: 1, spacingTicks: 0,
          xFracBps: 2_500, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'scroll_ground' },
        { atTick: 1_090, enemyId: 'enemy_mirage_ace', count: 2, spacingTicks: 40,
          xFracBps: 2_800, xStepBps: 4_400, entryOffsetFx: 2_560, hpScaleBps: S4_HP, path: 'ace_ambush' },
        { atTick: 1_190, enemyId: 'enemy_dune_skimmer', count: 4, spacingTicks: 16,
          xFracBps: 1_800, xStepBps: 2_100, entryOffsetFx: 2_560, hpScaleBps: S4_HP, path: 'strafe_h' },
      ],
    },

    /* ---- seg5: elastic transit III — Sandstorm Corridor (3 filler + 1 final) ---- */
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
                { atTick: 0, enemyId: 'enemy_dune_skimmer', count: 5, spacingTicks: 14,
                  xFracBps: 1_600, xStepBps: 1_700, entryOffsetFx: 2_560, hpScaleBps: S4_HP, path: 'strafe_h' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 0, enemyId: 'enemy_mirage_ace', count: 2, spacingTicks: 35,
                  xFracBps: 2_800, xStepBps: 4_400, entryOffsetFx: 2_560, hpScaleBps: S4_HP, path: 'ace_ambush' },
                { atTick: 30, enemyId: 'enemy_dune_skimmer', count: 3, spacingTicks: 20,
                  xFracBps: 2_000, xStepBps: 3_000, entryOffsetFx: 2_560, hpScaleBps: S4_HP, path: 'strafe_h' },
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
                  xFracBps: 1_800, xStepBps: 2_100, entryOffsetFx: 2_560, hpScaleBps: S4_HP, path: 'strafe_h' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 0, enemyId: 'enemy_missile_corvette', count: 2, spacingTicks: 50,
                  xFracBps: 3_000, xStepBps: 4_000, entryOffsetFx: 4_096, hpScaleBps: S4_HP, path: 'hover_then_leave' },
                { atTick: 30, enemyId: 'enemy_dune_skimmer', count: 3, spacingTicks: 18,
                  xFracBps: 2_000, xStepBps: 3_000, entryOffsetFx: 2_560, hpScaleBps: S4_HP, path: 'strafe_h' },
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
                  xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 6_144, hpScaleBps: S4_HP, path: 'hover_then_leave' },
                { atTick: 30, enemyId: 'enemy_mirage_ace', count: 2, spacingTicks: 35,
                  xFracBps: 2_500, xStepBps: 5_000, entryOffsetFx: 2_560, hpScaleBps: S4_HP, path: 'ace_ambush' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 0, enemyId: 'enemy_dune_skimmer', count: 5, spacingTicks: 14,
                  xFracBps: 1_600, xStepBps: 1_700, entryOffsetFx: 2_560, hpScaleBps: S4_HP, path: 'strafe_h' },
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
              // Red Blimp #4 -> guaranteed Power pickup before Twin-Hull Leviathan.
              { atTick: 0, enemyId: 'enemy_red_blimp', count: 1, spacingTicks: 0,
                xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
              { atTick: 20, enemyId: 'enemy_dune_skimmer', count: 4, spacingTicks: 18,
                xFracBps: 1_800, xStepBps: 2_100, entryOffsetFx: 2_560, hpScaleBps: S4_HP, path: 'strafe_h' },
              { atTick: 45, enemyId: 'enemy_mirage_ace', count: 1, spacingTicks: 0,
                xFracBps: 7_500, xStepBps: 0, entryOffsetFx: 2_560, hpScaleBps: S4_HP,
                path: 'ace_ambush', minThreatRank: 1 },
              { atTick: 65, enemyId: 'enemy_dune_skimmer', count: 2, spacingTicks: 35,
                xFracBps: 1_500, xStepBps: 7_000, entryOffsetFx: 2_560, hpScaleBps: S4_HP,
                path: 'strafe_h', coopOnly: true },
            ],
          },
          {
            weight: 1,
            events: [
              { atTick: 0, enemyId: 'enemy_red_blimp', count: 1, spacingTicks: 0,
                xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
              { atTick: 20, enemyId: 'enemy_mirage_ace', count: 1, spacingTicks: 0,
                xFracBps: 2_800, xStepBps: 0, entryOffsetFx: 2_560, hpScaleBps: S4_HP, path: 'ace_ambush' },
              { atTick: 35, enemyId: 'enemy_dune_skimmer', count: 3, spacingTicks: 20,
                xFracBps: 2_000, xStepBps: 3_000, entryOffsetFx: 2_560, hpScaleBps: S4_HP, path: 'strafe_h' },
              { atTick: 70, enemyId: 'enemy_dune_skimmer', count: 2, spacingTicks: 35,
                xFracBps: 1_500, xStepBps: 7_000, entryOffsetFx: 2_560, hpScaleBps: S4_HP,
                path: 'strafe_h', coopOnly: true },
            ],
          },
        ],
      },
    },

    /* ---- seg6: Dry Bastion Approach (1_200t, breather tail) ---- */
    {
      kind: 'fixed_set_piece',
      index: 6,
      durationTicks: 1_200,
      scrollSpeedFx: SCROLL_BASE_FX,
      isBreatherTail: true,
      events: [
        { atTick: 35, enemyId: 'enemy_desert_shutter_bunker', count: 1, spacingTicks: 0,
          xFracBps: 2_400, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'scroll_ground' },
        { atTick: 75, enemyId: 'enemy_desert_shutter_bunker', count: 1, spacingTicks: 0,
          xFracBps: 7_600, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'scroll_ground' },
        { atTick: 150, enemyId: 'enemy_rocket_battery', count: 1, spacingTicks: 0,
          xFracBps: 2_800, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'scroll_ground' },
        { atTick: 210, enemyId: 'enemy_fuel_depot', count: 1, spacingTicks: 0,
          xFracBps: 7_800, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 280, enemyId: 'enemy_mirage_ace', count: 2, spacingTicks: 40,
          xFracBps: 2_600, xStepBps: 4_800, entryOffsetFx: 2_560, hpScaleBps: S4_HP, path: 'ace_ambush' },
        { atTick: 325, enemyId: 'enemy_dune_skimmer', count: 6, spacingTicks: 12,
          xFracBps: 1_500, xStepBps: 1_400, entryOffsetFx: 2_560, hpScaleBps: S4_HP, path: 'strafe_h' },
        { atTick: 370, enemyId: 'enemy_rocket_battery', count: 1, spacingTicks: 0,
          xFracBps: 7_200, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'scroll_ground' },
        { atTick: 440, enemyId: 'enemy_dune_skimmer', count: 4, spacingTicks: 18,
          xFracBps: 1_800, xStepBps: 2_100, entryOffsetFx: 2_560, hpScaleBps: S4_HP, path: 'strafe_h' },
        { atTick: 550, enemyId: 'enemy_desert_shutter_bunker', count: 1, spacingTicks: 0,
          xFracBps: 2_400, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'scroll_ground' },
        { atTick: 630, enemyId: 'enemy_mirage_ace', count: 2, spacingTicks: 40,
          xFracBps: 2_400, xStepBps: 5_200, entryOffsetFx: 2_560, hpScaleBps: S4_HP, path: 'ace_ambush' },
        { atTick: 730, enemyId: 'enemy_rocket_battery', count: 1, spacingTicks: 0,
          xFracBps: 7_500, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'scroll_ground' },
        { atTick: 810, enemyId: 'enemy_dune_skimmer', count: 4, spacingTicks: 18,
          xFracBps: 2_000, xStepBps: 2_000, entryOffsetFx: 2_560, hpScaleBps: S4_HP, path: 'strafe_h' },
        { atTick: 865, enemyId: 'enemy_dune_skimmer', count: 6, spacingTicks: 12,
          xFracBps: 1_500, xStepBps: 1_400, entryOffsetFx: 2_560, hpScaleBps: S4_HP, path: 'strafe_h' },
        { atTick: 920, enemyId: 'enemy_desert_shutter_bunker', count: 1, spacingTicks: 0,
          xFracBps: 7_400, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S4_HP, path: 'scroll_ground' },
        { atTick: 1_000, enemyId: 'enemy_mirage_ace', count: 2, spacingTicks: 40,
          xFracBps: 2_800, xStepBps: 4_400, entryOffsetFx: 2_560, hpScaleBps: S4_HP, path: 'ace_ambush' },
        { atTick: 1_090, enemyId: 'enemy_dune_skimmer', count: 3, spacingTicks: 18,
          xFracBps: 2_200, xStepBps: 2_800, entryOffsetFx: 2_560, hpScaleBps: S4_HP, path: 'strafe_h' },
      ],
    },

    /* ---- seg7: Boss Warning -> Twin-Hull Desert Leviathan ---- */
    {
      kind: 'boss',
      index: 7,
      bossId: 'boss_s4_twin_leviathan',
      entryTicks: 120,
    },
  ],
};
