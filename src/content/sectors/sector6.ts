// Fire Sharker v0.4 — Sector 6 "Sky Citadel Otakebi" stage script (Act III, 1.6x Salvage, 4.0x HP).
//
// Elastic-Invariant Surface-Safe X-Corridors (LOCKED CONTRACT):
//   - seg 0..1 = parting clouds ('cloud_abyss'): ZERO ground spawns!
//   - seg 2..5 = Sky Citadel Fortress 'deck' spanning x in [28, 242] px.
//     ALL S6 ground enemies spawn strictly on seg 2 & seg 4 inside x in [48, 222] px
//     (xFracBps 1_800..8_200), with atTick >= 60 on seg 2 and moveSpeedFx: 0.
//   - seg 6..7 = 'cloud_abyss': ZERO ground spawns!
//   - Fixed total: 1_350 + 1_350 + 1_440 + 1_260 = 5_400t (90.0s).
//   - 1 Elite Mini-Boss on seg 4 (Otakebi Dread-Frigate, isMiniBoss: true, <= 12s par TTK).
//   - 4 stage P drops (+ 1 Boss Ph2 Recovery Blimp = 5 P total).
import { SCROLL_BASE_FX, SCROLL_ELASTIC_MAX_FX, TERRAIN_TILE_FX } from '../../sim/constants';
import type { SectorDef } from '../types';

const S6_HP = 40_000; // 4.0x combat HP (exempt: supply caches, P-carriers, Retrofit Zeppelin)

export const SECTOR_6: SectorDef = {
  id: 'sec_6_sky_citadel',
  index: 5,
  actIndex: 3,
  actSalvageBps: 16_000,
  trackId: 'bgm_sector6',
  bossTrackId: 'bgm_boss_otakebi',
  techTier: 3,
  bossId: 'boss_s6_otakebi',
  clearNoHitBonusSalvage: 10,
  clearXpReward: 300,
  segments: [
    /* ---- seg0: Parting Clouds Ascent (1_350t, 'cloud_abyss', ZERO ground spawns) ---- */
    {
      kind: 'fixed_set_piece',
      index: 0,
      durationTicks: 1_350,
      scrollSpeedFx: SCROLL_BASE_FX,
      events: [
        { atTick: 35, enemyId: 'enemy_aegis_ace', count: 3, spacingTicks: 24,
          xFracBps: 2_200, xStepBps: 2_800, entryOffsetFx: 2_560, hpScaleBps: S6_HP, path: 'ace_ambush' },
        { atTick: 120, enemyId: 'enemy_citadel_rail_drone', count: 2, spacingTicks: 40,
          xFracBps: 3_000, xStepBps: 4_000, entryOffsetFx: 3_072, hpScaleBps: S6_HP, path: 'strafe_h' },
        { atTick: 160, enemyId: 'enemy_aegis_ace', count: 2, spacingTicks: 35,
          xFracBps: 1_500, xStepBps: 7_000, entryOffsetFx: 2_560, hpScaleBps: S6_HP,
          path: 'ace_ambush', coopOnly: true },
        { atTick: 220, enemyId: 'enemy_sky_frigate', count: 1, spacingTicks: 0,
          xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 6_144, hpScaleBps: S6_HP, path: 'hover_then_leave' },
        { atTick: 270, enemyId: 'enemy_aegis_ace', count: 7, spacingTicks: 10,
          xFracBps: 1_400, xStepBps: 1_200, entryOffsetFx: 2_560, hpScaleBps: S6_HP, path: 'strafe_h' },
        // Red Blimp #1 -> guaranteed Power pickup (clear left flank away from Frigate).
        { atTick: 320, enemyId: 'enemy_red_blimp', count: 1, spacingTicks: 0,
          xFracBps: 3_200, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
        { atTick: 400, enemyId: 'enemy_aegis_ace', count: 4, spacingTicks: 18,
          xFracBps: 1_800, xStepBps: 2_100, entryOffsetFx: 2_560, hpScaleBps: S6_HP, path: 'ace_ambush' },
        { atTick: 510, enemyId: 'enemy_citadel_rail_drone', count: 2, spacingTicks: 40,
          xFracBps: 2_600, xStepBps: 4_800, entryOffsetFx: 3_072, hpScaleBps: S6_HP, path: 'strafe_h' },
        { atTick: 610, enemyId: 'enemy_sky_frigate', count: 1, spacingTicks: 0,
          xFracBps: 6_800, xStepBps: 0, entryOffsetFx: 6_144, hpScaleBps: S6_HP, path: 'hover_then_leave' },
        { atTick: 700, enemyId: 'enemy_aegis_ace', count: 4, spacingTicks: 18,
          xFracBps: 2_000, xStepBps: 2_000, entryOffsetFx: 2_560, hpScaleBps: S6_HP, path: 'strafe_h' },
        { atTick: 810, enemyId: 'enemy_citadel_rail_drone', count: 2, spacingTicks: 40,
          xFracBps: 2_800, xStepBps: 4_400, entryOffsetFx: 3_072, hpScaleBps: S6_HP, path: 'strafe_h' },
        { atTick: 860, enemyId: 'enemy_aegis_ace', count: 7, spacingTicks: 10,
          xFracBps: 1_400, xStepBps: 1_200, entryOffsetFx: 2_560, hpScaleBps: S6_HP, path: 'ace_ambush' },
        { atTick: 910, enemyId: 'enemy_sky_frigate', count: 1, spacingTicks: 0,
          xFracBps: 3_200, xStepBps: 0, entryOffsetFx: 6_144, hpScaleBps: S6_HP, path: 'hover_then_leave' },
        { atTick: 1_010, enemyId: 'enemy_aegis_ace', count: 4, spacingTicks: 18,
          xFracBps: 1_800, xStepBps: 2_100, entryOffsetFx: 2_560, hpScaleBps: S6_HP, path: 'ace_ambush' },
        { atTick: 1_120, enemyId: 'enemy_citadel_rail_drone', count: 2, spacingTicks: 40,
          xFracBps: 2_500, xStepBps: 5_000, entryOffsetFx: 3_072, hpScaleBps: S6_HP, path: 'strafe_h' },
        { atTick: 1_230, enemyId: 'enemy_aegis_ace', count: 4, spacingTicks: 16,
          xFracBps: 2_000, xStepBps: 2_000, entryOffsetFx: 2_560, hpScaleBps: S6_HP, path: 'ace_ambush' },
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
                { atTick: 0, enemyId: 'enemy_aegis_ace', count: 5, spacingTicks: 15,
                  xFracBps: 1_600, xStepBps: 1_700, entryOffsetFx: 2_560, hpScaleBps: S6_HP, path: 'strafe_h' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 0, enemyId: 'enemy_citadel_rail_drone', count: 2, spacingTicks: 38,
                  xFracBps: 2_800, xStepBps: 4_400, entryOffsetFx: 3_072, hpScaleBps: S6_HP, path: 'strafe_h' },
                { atTick: 30, enemyId: 'enemy_aegis_ace', count: 3, spacingTicks: 20,
                  xFracBps: 2_000, xStepBps: 3_000, entryOffsetFx: 2_560, hpScaleBps: S6_HP, path: 'ace_ambush' },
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
                  xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 6_144, hpScaleBps: S6_HP, path: 'hover_then_leave' },
                { atTick: 30, enemyId: 'enemy_aegis_ace', count: 4, spacingTicks: 18,
                  xFracBps: 1_800, xStepBps: 2_100, entryOffsetFx: 2_560, hpScaleBps: S6_HP, path: 'ace_ambush' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 0, enemyId: 'enemy_aegis_ace', count: 5, spacingTicks: 15,
                  xFracBps: 1_600, xStepBps: 1_700, entryOffsetFx: 2_560, hpScaleBps: S6_HP, path: 'ace_ambush' },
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
                { atTick: 0, enemyId: 'enemy_citadel_rail_drone', count: 2, spacingTicks: 40,
                  xFracBps: 2_500, xStepBps: 5_000, entryOffsetFx: 3_072, hpScaleBps: S6_HP, path: 'strafe_h' },
                { atTick: 35, enemyId: 'enemy_aegis_ace', count: 3, spacingTicks: 18,
                  xFracBps: 2_000, xStepBps: 3_000, entryOffsetFx: 2_560, hpScaleBps: S6_HP, path: 'ace_ambush' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 0, enemyId: 'enemy_sky_frigate', count: 1, spacingTicks: 0,
                  xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 6_144, hpScaleBps: S6_HP, path: 'hover_then_leave' },
                { atTick: 30, enemyId: 'enemy_citadel_rail_drone', count: 2, spacingTicks: 38,
                  xFracBps: 2_800, xStepBps: 4_400, entryOffsetFx: 3_072, hpScaleBps: S6_HP, path: 'strafe_h' },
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
              { atTick: 20, enemyId: 'enemy_aegis_ace', count: 4, spacingTicks: 18,
                xFracBps: 1_800, xStepBps: 2_100, entryOffsetFx: 2_560, hpScaleBps: S6_HP, path: 'ace_ambush' },
              { atTick: 50, enemyId: 'enemy_aegis_ace', count: 2, spacingTicks: 35,
                xFracBps: 1_500, xStepBps: 7_000, entryOffsetFx: 2_560, hpScaleBps: S6_HP,
                path: 'ace_ambush', coopOnly: true },
            ],
          },
          {
            weight: 1,
            events: [
              { atTick: 0, enemyId: 'enemy_red_blimp', count: 1, spacingTicks: 0,
                xFracBps: 7_000, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
              { atTick: 20, enemyId: 'enemy_citadel_rail_drone', count: 1, spacingTicks: 0,
                xFracBps: 3_200, xStepBps: 0, entryOffsetFx: 3_072, hpScaleBps: S6_HP, path: 'strafe_h' },
              { atTick: 35, enemyId: 'enemy_aegis_ace', count: 3, spacingTicks: 20,
                xFracBps: 2_000, xStepBps: 3_000, entryOffsetFx: 2_560, hpScaleBps: S6_HP, path: 'ace_ambush' },
              { atTick: 65, enemyId: 'enemy_aegis_ace', count: 2, spacingTicks: 35,
                xFracBps: 1_500, xStepBps: 7_000, entryOffsetFx: 2_560, hpScaleBps: S6_HP,
                path: 'ace_ambush', coopOnly: true },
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
          xFracBps: 2_200, xStepBps: 2_800, entryOffsetFx: 2_560, hpScaleBps: S6_HP, path: 'ace_ambush' },
        { atTick: 65, enemyId: 'enemy_citadel_flak_turret', count: 1, spacingTicks: 0,
          xFracBps: 2_500, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'scroll_ground' },
        { atTick: 100, enemyId: 'enemy_citadel_flak_turret', count: 1, spacingTicks: 0,
          xFracBps: 7_500, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'scroll_ground' },
        { atTick: 155, enemyId: 'enemy_sky_frigate', count: 1, spacingTicks: 0,
          xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 6_144, hpScaleBps: 10_000,
          path: 'hover_then_leave', guaranteedDrop: 'blueprint_fragment' },
        { atTick: 220, enemyId: 'enemy_fuel_depot', count: 1, spacingTicks: 0,
          xFracBps: 3_000, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 290, enemyId: 'enemy_citadel_rail_drone', count: 2, spacingTicks: 40,
          xFracBps: 2_800, xStepBps: 4_400, entryOffsetFx: 3_072, hpScaleBps: S6_HP, path: 'strafe_h' },
        { atTick: 335, enemyId: 'enemy_aegis_ace', count: 7, spacingTicks: 10,
          xFracBps: 1_400, xStepBps: 1_200, entryOffsetFx: 2_560, hpScaleBps: S6_HP, path: 'strafe_h' },
        { atTick: 380, enemyId: 'enemy_citadel_flak_turret', count: 1, spacingTicks: 0,
          xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'scroll_ground' },
        { atTick: 440, enemyId: 'enemy_bomb_depot', count: 1, spacingTicks: 0,
          xFracBps: 7_400, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 500, enemyId: 'enemy_fuel_depot', count: 1, spacingTicks: 0,
          xFracBps: 2_600, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 560, enemyId: 'enemy_aegis_ace', count: 2, spacingTicks: 25,
          xFracBps: 2_500, xStepBps: 5_000, entryOffsetFx: 2_560, hpScaleBps: S6_HP,
          path: 'ace_ambush', minThreatRank: 1 },
        { atTick: 580, enemyId: 'enemy_aegis_ace', count: 4, spacingTicks: 18,
          xFracBps: 1_800, xStepBps: 2_100, entryOffsetFx: 2_560, hpScaleBps: S6_HP, path: 'ace_ambush' },
        { atTick: 690, enemyId: 'enemy_citadel_flak_turret', count: 2, spacingTicks: 50,
          xFracBps: 2_400, xStepBps: 5_200, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'scroll_ground' },
        { atTick: 790, enemyId: 'enemy_sky_frigate', count: 1, spacingTicks: 0,
          xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 6_144, hpScaleBps: S6_HP, path: 'hover_then_leave' },
        { atTick: 880, enemyId: 'enemy_citadel_rail_drone', count: 2, spacingTicks: 40,
          xFracBps: 2_500, xStepBps: 5_000, entryOffsetFx: 3_072, hpScaleBps: S6_HP, path: 'strafe_h' },
        { atTick: 930, enemyId: 'enemy_aegis_ace', count: 7, spacingTicks: 10,
          xFracBps: 1_400, xStepBps: 1_200, entryOffsetFx: 2_560, hpScaleBps: S6_HP, path: 'ace_ambush' },
        { atTick: 980, enemyId: 'enemy_citadel_flak_turret', count: 1, spacingTicks: 0,
          xFracBps: 7_200, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'scroll_ground' },
        { atTick: 1_060, enemyId: 'enemy_aegis_ace', count: 4, spacingTicks: 18,
          xFracBps: 2_000, xStepBps: 2_000, entryOffsetFx: 2_560, hpScaleBps: S6_HP, path: 'strafe_h' },
        { atTick: 1_170, enemyId: 'enemy_citadel_flak_turret', count: 1, spacingTicks: 0,
          xFracBps: 2_800, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'scroll_ground' },
        { atTick: 1_240, enemyId: 'enemy_aegis_ace', count: 3, spacingTicks: 18,
          xFracBps: 2_200, xStepBps: 2_800, entryOffsetFx: 2_560, hpScaleBps: S6_HP, path: 'ace_ambush' },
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
                { atTick: 0, enemyId: 'enemy_aegis_ace', count: 5, spacingTicks: 15,
                  xFracBps: 1_600, xStepBps: 1_700, entryOffsetFx: 2_560, hpScaleBps: S6_HP, path: 'strafe_h' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 0, enemyId: 'enemy_citadel_rail_drone', count: 2, spacingTicks: 40,
                  xFracBps: 2_500, xStepBps: 5_000, entryOffsetFx: 3_072, hpScaleBps: S6_HP, path: 'strafe_h' },
                { atTick: 30, enemyId: 'enemy_aegis_ace', count: 3, spacingTicks: 18,
                  xFracBps: 2_000, xStepBps: 3_000, entryOffsetFx: 2_560, hpScaleBps: S6_HP, path: 'ace_ambush' },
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
                  xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 6_144, hpScaleBps: S6_HP, path: 'hover_then_leave' },
                { atTick: 30, enemyId: 'enemy_aegis_ace', count: 4, spacingTicks: 18,
                  xFracBps: 1_800, xStepBps: 2_100, entryOffsetFx: 2_560, hpScaleBps: S6_HP, path: 'ace_ambush' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 0, enemyId: 'enemy_aegis_ace', count: 5, spacingTicks: 14,
                  xFracBps: 1_600, xStepBps: 1_700, entryOffsetFx: 2_560, hpScaleBps: S6_HP, path: 'strafe_h' },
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
                { atTick: 0, enemyId: 'enemy_citadel_rail_drone', count: 2, spacingTicks: 40,
                  xFracBps: 2_800, xStepBps: 4_400, entryOffsetFx: 3_072, hpScaleBps: S6_HP, path: 'strafe_h' },
                { atTick: 35, enemyId: 'enemy_aegis_ace', count: 3, spacingTicks: 18,
                  xFracBps: 2_000, xStepBps: 3_000, entryOffsetFx: 2_560, hpScaleBps: S6_HP, path: 'ace_ambush' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 0, enemyId: 'enemy_sky_frigate', count: 1, spacingTicks: 0,
                  xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 6_144, hpScaleBps: S6_HP, path: 'hover_then_leave' },
                { atTick: 30, enemyId: 'enemy_aegis_ace', count: 4, spacingTicks: 16,
                  xFracBps: 1_800, xStepBps: 2_100, entryOffsetFx: 2_560, hpScaleBps: S6_HP, path: 'ace_ambush' },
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
              { atTick: 20, enemyId: 'enemy_citadel_rail_drone', count: 1, spacingTicks: 0,
                xFracBps: 7_200, xStepBps: 0, entryOffsetFx: 3_072, hpScaleBps: S6_HP, path: 'strafe_h' },
              { atTick: 35, enemyId: 'enemy_aegis_ace', count: 4, spacingTicks: 18,
                xFracBps: 1_800, xStepBps: 2_100, entryOffsetFx: 2_560, hpScaleBps: S6_HP, path: 'ace_ambush' },
              { atTick: 50, enemyId: 'enemy_aegis_ace', count: 1, spacingTicks: 0,
                xFracBps: 2_500, xStepBps: 0, entryOffsetFx: 2_560, hpScaleBps: S6_HP,
                path: 'ace_ambush', minThreatRank: 2 },
              { atTick: 65, enemyId: 'enemy_aegis_ace', count: 2, spacingTicks: 35,
                xFracBps: 1_500, xStepBps: 7_000, entryOffsetFx: 2_560, hpScaleBps: S6_HP,
                path: 'ace_ambush', coopOnly: true },
            ],
          },
          {
            weight: 1,
            events: [
              { atTick: 0, enemyId: 'enemy_red_blimp', count: 1, spacingTicks: 0,
                xFracBps: 7_000, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
              { atTick: 20, enemyId: 'enemy_aegis_ace', count: 4, spacingTicks: 18,
                xFracBps: 1_800, xStepBps: 2_100, entryOffsetFx: 2_560, hpScaleBps: S6_HP, path: 'ace_ambush' },
              { atTick: 45, enemyId: 'enemy_citadel_rail_drone', count: 1, spacingTicks: 0,
                xFracBps: 7_200, xStepBps: 0, entryOffsetFx: 3_072, hpScaleBps: S6_HP,
                path: 'strafe_h', minThreatRank: 2 },
              { atTick: 70, enemyId: 'enemy_aegis_ace', count: 2, spacingTicks: 35,
                xFracBps: 1_500, xStepBps: 7_000, entryOffsetFx: 2_560, hpScaleBps: S6_HP,
                path: 'ace_ambush', coopOnly: true },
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
        { atTick: 80, enemyId: 'enemy_citadel_flak_turret', count: 1, spacingTicks: 0,
          xFracBps: 7_400, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'scroll_ground' },
        { atTick: 150, enemyId: 'enemy_fuel_depot', count: 1, spacingTicks: 0,
          xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000,
          path: 'scroll_ground', guaranteedDrop: 'medal_cache' },
        // High-Altitude Retrofit Zeppelin -> guaranteed Retrofit Crate (exempt).
        { atTick: 240, enemyId: 'enemy_retrofit_zeppelin', count: 1, spacingTicks: 0,
          xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 6_144, hpScaleBps: 10_000, path: 'hover_then_leave' },
        { atTick: 290, enemyId: 'enemy_aegis_ace', count: 7, spacingTicks: 10,
          xFracBps: 1_400, xStepBps: 1_200, entryOffsetFx: 2_560, hpScaleBps: S6_HP, path: 'strafe_h' },
        { atTick: 340, enemyId: 'enemy_fuel_depot', count: 1, spacingTicks: 0,
          xFracBps: 2_800, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 400, enemyId: 'enemy_citadel_flak_turret', count: 1, spacingTicks: 0,
          xFracBps: 7_200, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'scroll_ground' },
        { atTick: 480, enemyId: 'enemy_aegis_ace', count: 4, spacingTicks: 18,
          xFracBps: 1_800, xStepBps: 2_100, entryOffsetFx: 2_560, hpScaleBps: S6_HP, path: 'ace_ambush' },
        { atTick: 590, enemyId: 'enemy_citadel_flak_turret', count: 1, spacingTicks: 0,
          xFracBps: 2_600, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'scroll_ground' },
        // S6 Elite Mini-Boss: Otakebi Dread-Frigate (2,380 HP, <= 12s par TTK).
        { atTick: 700, enemyId: 'enemy_sky_frigate', count: 1, spacingTicks: 0,
          xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 6_144, hpScaleBps: 85_000,
          path: 'hover_then_leave', isMiniBoss: true, guaranteedDrop: 'medal_cache' },
        { atTick: 770, enemyId: 'enemy_citadel_rail_drone', count: 2, spacingTicks: 40,
          xFracBps: 2_500, xStepBps: 5_000, entryOffsetFx: 3_072, hpScaleBps: S6_HP, path: 'strafe_h' },
        { atTick: 870, enemyId: 'enemy_aegis_ace', count: 4, spacingTicks: 18,
          xFracBps: 2_000, xStepBps: 2_000, entryOffsetFx: 2_560, hpScaleBps: S6_HP, path: 'ace_ambush' },
        { atTick: 925, enemyId: 'enemy_aegis_ace', count: 7, spacingTicks: 10,
          xFracBps: 1_400, xStepBps: 1_200, entryOffsetFx: 2_560, hpScaleBps: S6_HP, path: 'ace_ambush' },
        { atTick: 980, enemyId: 'enemy_citadel_flak_turret', count: 2, spacingTicks: 50,
          xFracBps: 2_400, xStepBps: 5_200, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'scroll_ground' },
        { atTick: 1_090, enemyId: 'enemy_citadel_rail_drone', count: 2, spacingTicks: 40,
          xFracBps: 2_800, xStepBps: 4_400, entryOffsetFx: 3_072, hpScaleBps: S6_HP, path: 'strafe_h' },
        { atTick: 1_200, enemyId: 'enemy_aegis_ace', count: 4, spacingTicks: 18,
          xFracBps: 1_800, xStepBps: 2_100, entryOffsetFx: 2_560, hpScaleBps: S6_HP, path: 'ace_ambush' },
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
                { atTick: 0, enemyId: 'enemy_aegis_ace', count: 5, spacingTicks: 15,
                  xFracBps: 1_600, xStepBps: 1_700, entryOffsetFx: 2_560, hpScaleBps: S6_HP, path: 'strafe_h' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 0, enemyId: 'enemy_citadel_rail_drone', count: 2, spacingTicks: 40,
                  xFracBps: 2_800, xStepBps: 4_400, entryOffsetFx: 3_072, hpScaleBps: S6_HP, path: 'strafe_h' },
                { atTick: 30, enemyId: 'enemy_aegis_ace', count: 3, spacingTicks: 20,
                  xFracBps: 2_000, xStepBps: 3_000, entryOffsetFx: 2_560, hpScaleBps: S6_HP, path: 'ace_ambush' },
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
                { atTick: 0, enemyId: 'enemy_aegis_ace', count: 5, spacingTicks: 15,
                  xFracBps: 1_600, xStepBps: 1_700, entryOffsetFx: 2_560, hpScaleBps: S6_HP, path: 'ace_ambush' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 0, enemyId: 'enemy_sky_frigate', count: 1, spacingTicks: 0,
                  xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 6_144, hpScaleBps: S6_HP, path: 'hover_then_leave' },
                { atTick: 30, enemyId: 'enemy_aegis_ace', count: 4, spacingTicks: 18,
                  xFracBps: 1_800, xStepBps: 2_100, entryOffsetFx: 2_560, hpScaleBps: S6_HP, path: 'ace_ambush' },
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
                  xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 6_144, hpScaleBps: S6_HP, path: 'hover_then_leave' },
                { atTick: 30, enemyId: 'enemy_citadel_rail_drone', count: 2, spacingTicks: 40,
                  xFracBps: 2_500, xStepBps: 5_000, entryOffsetFx: 3_072, hpScaleBps: S6_HP, path: 'strafe_h' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 0, enemyId: 'enemy_aegis_ace', count: 5, spacingTicks: 14,
                  xFracBps: 1_600, xStepBps: 1_700, entryOffsetFx: 2_560, hpScaleBps: S6_HP, path: 'ace_ambush' },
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
              { atTick: 0, enemyId: 'enemy_red_blimp', count: 1, spacingTicks: 0,
                xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
              { atTick: 20, enemyId: 'enemy_aegis_ace', count: 4, spacingTicks: 18,
                xFracBps: 1_800, xStepBps: 2_100, entryOffsetFx: 2_560, hpScaleBps: S6_HP, path: 'ace_ambush' },
              { atTick: 45, enemyId: 'enemy_citadel_rail_drone', count: 1, spacingTicks: 0,
                xFracBps: 7_500, xStepBps: 0, entryOffsetFx: 3_072, hpScaleBps: S6_HP,
                path: 'strafe_h', minThreatRank: 1 },
              { atTick: 65, enemyId: 'enemy_aegis_ace', count: 2, spacingTicks: 35,
                xFracBps: 1_500, xStepBps: 7_000, entryOffsetFx: 2_560, hpScaleBps: S6_HP,
                path: 'ace_ambush', coopOnly: true },
            ],
          },
          {
            weight: 1,
            events: [
              { atTick: 0, enemyId: 'enemy_red_blimp', count: 1, spacingTicks: 0,
                xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
              { atTick: 20, enemyId: 'enemy_citadel_rail_drone', count: 1, spacingTicks: 0,
                xFracBps: 2_800, xStepBps: 0, entryOffsetFx: 3_072, hpScaleBps: S6_HP, path: 'strafe_h' },
              { atTick: 35, enemyId: 'enemy_aegis_ace', count: 3, spacingTicks: 20,
                xFracBps: 2_000, xStepBps: 3_000, entryOffsetFx: 2_560, hpScaleBps: S6_HP, path: 'ace_ambush' },
              { atTick: 70, enemyId: 'enemy_aegis_ace', count: 2, spacingTicks: 35,
                xFracBps: 1_500, xStepBps: 7_000, entryOffsetFx: 2_560, hpScaleBps: S6_HP,
                path: 'ace_ambush', coopOnly: true },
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
        { atTick: 35, enemyId: 'enemy_sky_frigate', count: 1, spacingTicks: 0,
          xFracBps: 3_000, xStepBps: 0, entryOffsetFx: 6_144, hpScaleBps: S6_HP, path: 'hover_then_leave' },
        { atTick: 110, enemyId: 'enemy_citadel_rail_drone', count: 2, spacingTicks: 35,
          xFracBps: 2_500, xStepBps: 5_000, entryOffsetFx: 3_072, hpScaleBps: S6_HP, path: 'strafe_h' },
        { atTick: 210, enemyId: 'enemy_aegis_ace', count: 4, spacingTicks: 18,
          xFracBps: 1_800, xStepBps: 2_100, entryOffsetFx: 2_560, hpScaleBps: S6_HP, path: 'ace_ambush' },
        { atTick: 320, enemyId: 'enemy_sky_frigate', count: 1, spacingTicks: 0,
          xFracBps: 7_000, xStepBps: 0, entryOffsetFx: 6_144, hpScaleBps: S6_HP,
          path: 'hover_then_leave', guaranteedDrop: 'medal_cache' },
        { atTick: 370, enemyId: 'enemy_aegis_ace', count: 7, spacingTicks: 10,
          xFracBps: 1_400, xStepBps: 1_200, entryOffsetFx: 2_560, hpScaleBps: S6_HP, path: 'strafe_h' },
        { atTick: 420, enemyId: 'enemy_aegis_ace', count: 4, spacingTicks: 18,
          xFracBps: 2_000, xStepBps: 2_000, entryOffsetFx: 2_560, hpScaleBps: S6_HP, path: 'strafe_h' },
        { atTick: 530, enemyId: 'enemy_citadel_rail_drone', count: 2, spacingTicks: 40,
          xFracBps: 2_800, xStepBps: 4_400, entryOffsetFx: 3_072, hpScaleBps: S6_HP, path: 'strafe_h' },
        { atTick: 640, enemyId: 'enemy_sky_frigate', count: 1, spacingTicks: 0,
          xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 6_144, hpScaleBps: S6_HP, path: 'hover_then_leave' },
        { atTick: 740, enemyId: 'enemy_aegis_ace', count: 4, spacingTicks: 18,
          xFracBps: 1_800, xStepBps: 2_100, entryOffsetFx: 2_560, hpScaleBps: S6_HP, path: 'ace_ambush' },
        { atTick: 850, enemyId: 'enemy_citadel_rail_drone', count: 2, spacingTicks: 40,
          xFracBps: 2_500, xStepBps: 5_000, entryOffsetFx: 3_072, hpScaleBps: S6_HP, path: 'strafe_h' },
        { atTick: 905, enemyId: 'enemy_aegis_ace', count: 7, spacingTicks: 10,
          xFracBps: 1_400, xStepBps: 1_200, entryOffsetFx: 2_560, hpScaleBps: S6_HP, path: 'ace_ambush' },
        { atTick: 960, enemyId: 'enemy_sky_frigate', count: 1, spacingTicks: 0,
          xFracBps: 3_200, xStepBps: 0, entryOffsetFx: 6_144, hpScaleBps: S6_HP, path: 'hover_then_leave' },
        { atTick: 1_060, enemyId: 'enemy_aegis_ace', count: 4, spacingTicks: 18,
          xFracBps: 2_000, xStepBps: 2_000, entryOffsetFx: 2_560, hpScaleBps: S6_HP, path: 'ace_ambush' },
        { atTick: 1_150, enemyId: 'enemy_citadel_rail_drone', count: 2, spacingTicks: 35,
          xFracBps: 3_000, xStepBps: 4_000, entryOffsetFx: 3_072, hpScaleBps: S6_HP, path: 'strafe_h' },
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
