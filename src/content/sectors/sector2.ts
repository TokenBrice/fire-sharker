// Fire Sharker v0.4 — Sector 2 "Azure Armada" stage script (Act I, 1.0x Salvage, 1.5x HP).
//
// Elastic-Invariant Surface-Safe X-Corridors (LOCKED CONTRACT):
//   - Open 'water' everywhere except transitionWorldY-anchored coastal islands on
//     segments 1, 3, 5 at left x in [18, 72] px & right x in [198, 252] px
//     (+30..+240 px past segment transitionWorldY).
//   - ALL surface:'sea' units spawn in x in [88, 182] px (xFracBps 3_300..6_700).
//   - ALL surface:'land' units spawn strictly on segments 1, 3, 5 at atTick in [30, 230]
//     in x in [30, 58] px (xFracBps 1_200..2_100) or [212, 240] px (xFracBps 7_900..8_800).
//   - Segments 2, 4, 6 are elastic_transit (3 filler + 1 final, air only, ZERO ground/sea/land).
//   - Fixed total: 1_260 + 1_260 + 1_320 + 1_200 = 5_040t (84.0s).
//   - 1 Elite Mini-Boss on seg 3 (Armada Command Destroyer, isMiniBoss: true, <= 12s par TTK).
//   - 4 stage P drops (+ 1 Boss Ph2 Recovery Blimp = 5 P total).
import { SCROLL_BASE_FX, SCROLL_ELASTIC_MAX_FX, TERRAIN_TILE_FX } from '../../sim/constants';
import type { SectorDef } from '../types';

const S2_HP = 15_000; // 1.5x combat HP (exempt: supply caches, P-carriers, Retrofit Zeppelin)

export const SECTOR_2: SectorDef = {
  id: 'sec_2_azure_armada',
  index: 1,
  actIndex: 1,
  actSalvageBps: 10_000,
  trackId: 'bgm_sector2',
  bossTrackId: 'bgm_boss_act',
  techTier: 1,
  bossId: 'boss_s2_dreadnought',
  clearNoHitBonusSalvage: 20,
  clearXpReward: 150,
  segments: [
    /* ---- seg0: Open-Sea Vanguard (1_260t, sea + air only, ZERO land) ---- */
    {
      kind: 'fixed_set_piece',
      index: 0,
      durationTicks: 1_260,
      scrollSpeedFx: SCROLL_BASE_FX,
      events: [
        { atTick: 30, enemyId: 'enemy_gunboat', count: 3, spacingTicks: 40,
          xFracBps: 3_800, xStepBps: 1_200, entryOffsetFx: 0, hpScaleBps: S2_HP, path: 'sea_drift' },
        { atTick: 110, enemyId: 'enemy_torpedo_bomber', count: 3, spacingTicks: 24,
          xFracBps: 2_200, xStepBps: 2_800, entryOffsetFx: 2_560, hpScaleBps: S2_HP, path: 'dive' },
        { atTick: 140, enemyId: 'enemy_carrier_ace', count: 2, spacingTicks: 40,
          xFracBps: 1_500, xStepBps: 7_000, entryOffsetFx: 2_560, hpScaleBps: S2_HP,
          path: 'ace_loop', coopOnly: true },
        { atTick: 210, enemyId: 'enemy_destroyer', count: 1, spacingTicks: 0,
          xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S2_HP, path: 'sea_drift' },
        { atTick: 280, enemyId: 'enemy_carrier_ace', count: 4, spacingTicks: 18,
          xFracBps: 2_000, xStepBps: 2_000, entryOffsetFx: 2_560, hpScaleBps: S2_HP, path: 'ace_loop' },
        // Red Blimp #1 -> guaranteed Power pickup (exempt from HP scale).
        { atTick: 370, enemyId: 'enemy_red_blimp', count: 1, spacingTicks: 0,
          xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
        { atTick: 440, enemyId: 'enemy_gunboat', count: 3, spacingTicks: 40,
          xFracBps: 3_800, xStepBps: 1_200, entryOffsetFx: 0, hpScaleBps: S2_HP, path: 'sea_drift' },
        { atTick: 490, enemyId: 'enemy_carrier_ace', count: 4, spacingTicks: 16,
          xFracBps: 1_800, xStepBps: 2_100, entryOffsetFx: 2_560, hpScaleBps: S2_HP, path: 'ace_loop' },
        { atTick: 540, enemyId: 'enemy_torpedo_bomber', count: 3, spacingTicks: 22,
          xFracBps: 2_000, xStepBps: 3_000, entryOffsetFx: 2_560, hpScaleBps: S2_HP, path: 'dive' },
        { atTick: 640, enemyId: 'enemy_destroyer', count: 2, spacingTicks: 80,
          xFracBps: 3_800, xStepBps: 2_400, entryOffsetFx: 0, hpScaleBps: S2_HP, path: 'sea_drift' },
        { atTick: 760, enemyId: 'enemy_carrier_ace', count: 4, spacingTicks: 18,
          xFracBps: 1_800, xStepBps: 2_100, entryOffsetFx: 2_560, hpScaleBps: S2_HP, path: 'ace_loop' },
        { atTick: 860, enemyId: 'enemy_missile_corvette', count: 2, spacingTicks: 60,
          xFracBps: 3_000, xStepBps: 4_000, entryOffsetFx: 4_096, hpScaleBps: S2_HP, path: 'hover_then_leave' },
        { atTick: 960, enemyId: 'enemy_gunboat', count: 3, spacingTicks: 38,
          xFracBps: 3_800, xStepBps: 1_200, entryOffsetFx: 0, hpScaleBps: S2_HP, path: 'sea_drift' },
        { atTick: 1_070, enemyId: 'enemy_torpedo_bomber', count: 3, spacingTicks: 22,
          xFracBps: 2_200, xStepBps: 2_800, entryOffsetFx: 2_560, hpScaleBps: S2_HP, path: 'dive' },
        { atTick: 1_160, enemyId: 'enemy_carrier_ace', count: 3, spacingTicks: 20,
          xFracBps: 2_000, xStepBps: 3_000, entryOffsetFx: 2_560, hpScaleBps: S2_HP, path: 'ace_loop' },
      ],
    },

    /* ---- seg1: Coastal Islands I (1_260t, land strictly atTick 30..230 on islands) ---- */
    {
      kind: 'fixed_set_piece',
      index: 1,
      durationTicks: 1_260,
      scrollSpeedFx: SCROLL_BASE_FX,
      events: [
        // Island land units strictly atTick 30..230 in left [1_200..2_100] or right [7_900..8_800].
        { atTick: 45, enemyId: 'enemy_coastal_battery', count: 1, spacingTicks: 0,
          xFracBps: 1_600, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S2_HP, path: 'scroll_ground' },
        { atTick: 85, enemyId: 'enemy_coastal_battery', count: 1, spacingTicks: 0,
          xFracBps: 8_400, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S2_HP, path: 'scroll_ground' },
        { atTick: 140, enemyId: 'enemy_fuel_depot', count: 1, spacingTicks: 0,
          xFracBps: 1_700, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 185, enemyId: 'enemy_fuel_depot', count: 1, spacingTicks: 0,
          xFracBps: 8_300, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        // Open-channel naval fleet & air wings (sea strictly in 3_300..6_700).
        { atTick: 120, enemyId: 'enemy_gunboat', count: 2, spacingTicks: 50,
          xFracBps: 4_000, xStepBps: 2_000, entryOffsetFx: 0, hpScaleBps: S2_HP, path: 'sea_drift' },
        { atTick: 250, enemyId: 'enemy_destroyer', count: 1, spacingTicks: 0,
          xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S2_HP, path: 'sea_drift' },
        { atTick: 320, enemyId: 'enemy_carrier_ace', count: 4, spacingTicks: 18,
          xFracBps: 1_800, xStepBps: 2_100, entryOffsetFx: 2_560, hpScaleBps: S2_HP, path: 'ace_loop' },
        { atTick: 360, enemyId: 'enemy_carrier_ace', count: 2, spacingTicks: 30,
          xFracBps: 2_000, xStepBps: 6_000, entryOffsetFx: 2_560, hpScaleBps: S2_HP,
          path: 'ace_loop', minThreatRank: 1 },
        { atTick: 430, enemyId: 'enemy_gunboat', count: 3, spacingTicks: 40,
          xFracBps: 3_800, xStepBps: 1_200, entryOffsetFx: 0, hpScaleBps: S2_HP, path: 'sea_drift' },
        { atTick: 530, enemyId: 'enemy_torpedo_bomber', count: 3, spacingTicks: 24,
          xFracBps: 2_200, xStepBps: 2_800, entryOffsetFx: 2_560, hpScaleBps: S2_HP, path: 'dive' },
        { atTick: 630, enemyId: 'enemy_destroyer', count: 2, spacingTicks: 75,
          xFracBps: 3_800, xStepBps: 2_400, entryOffsetFx: 0, hpScaleBps: S2_HP, path: 'sea_drift' },
        { atTick: 750, enemyId: 'enemy_carrier_ace', count: 4, spacingTicks: 18,
          xFracBps: 2_000, xStepBps: 2_000, entryOffsetFx: 2_560, hpScaleBps: S2_HP, path: 'ace_loop' },
        { atTick: 860, enemyId: 'enemy_gunboat', count: 3, spacingTicks: 40,
          xFracBps: 3_800, xStepBps: 1_200, entryOffsetFx: 0, hpScaleBps: S2_HP, path: 'sea_drift' },
        { atTick: 910, enemyId: 'enemy_carrier_ace', count: 4, spacingTicks: 16,
          xFracBps: 2_000, xStepBps: 2_000, entryOffsetFx: 2_560, hpScaleBps: S2_HP, path: 'ace_loop' },
        { atTick: 960, enemyId: 'enemy_missile_corvette', count: 2, spacingTicks: 60,
          xFracBps: 3_000, xStepBps: 4_000, entryOffsetFx: 4_096, hpScaleBps: S2_HP, path: 'hover_then_leave' },
        { atTick: 1_060, enemyId: 'enemy_torpedo_bomber', count: 3, spacingTicks: 24,
          xFracBps: 2_000, xStepBps: 3_000, entryOffsetFx: 2_560, hpScaleBps: S2_HP, path: 'dive' },
        { atTick: 1_160, enemyId: 'enemy_carrier_ace', count: 3, spacingTicks: 20,
          xFracBps: 2_200, xStepBps: 2_800, entryOffsetFx: 2_560, hpScaleBps: S2_HP, path: 'ace_loop' },
      ],
    },

    /* ---- seg2: elastic transit I (3 filler + 1 final, air only) ---- */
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
                { atTick: 0, enemyId: 'enemy_carrier_ace', count: 4, spacingTicks: 16,
                  xFracBps: 1_800, xStepBps: 2_100, entryOffsetFx: 2_560, hpScaleBps: S2_HP, path: 'ace_loop' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 0, enemyId: 'enemy_torpedo_bomber', count: 4, spacingTicks: 18,
                  xFracBps: 1_800, xStepBps: 2_100, entryOffsetFx: 2_560, hpScaleBps: S2_HP, path: 'dive' },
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
                  xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: S2_HP, path: 'hover_then_leave' },
                { atTick: 30, enemyId: 'enemy_carrier_ace', count: 3, spacingTicks: 20,
                  xFracBps: 2_000, xStepBps: 3_000, entryOffsetFx: 2_560, hpScaleBps: S2_HP, path: 'ace_loop' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 0, enemyId: 'enemy_scout_fighter', count: 4, spacingTicks: 14,
                  xFracBps: 1_500, xStepBps: 2_300, entryOffsetFx: 2_560, hpScaleBps: S2_HP, path: 'sine' },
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
                { atTick: 0, enemyId: 'enemy_torpedo_bomber', count: 3, spacingTicks: 22,
                  xFracBps: 2_200, xStepBps: 2_800, entryOffsetFx: 2_560, hpScaleBps: S2_HP, path: 'dive' },
                { atTick: 40, enemyId: 'enemy_carrier_ace', count: 2, spacingTicks: 24,
                  xFracBps: 2_500, xStepBps: 5_000, entryOffsetFx: 2_560, hpScaleBps: S2_HP, path: 'ace_loop' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 0, enemyId: 'enemy_heavy_gunship', count: 1, spacingTicks: 0,
                  xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 6_144, hpScaleBps: S2_HP, path: 'hover_then_leave' },
                { atTick: 30, enemyId: 'enemy_carrier_ace', count: 3, spacingTicks: 20,
                  xFracBps: 2_000, xStepBps: 3_000, entryOffsetFx: 2_560, hpScaleBps: S2_HP, path: 'ace_loop' },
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
              { atTick: 15, enemyId: 'enemy_torpedo_bomber', count: 3, spacingTicks: 22,
                xFracBps: 2_000, xStepBps: 3_000, entryOffsetFx: 2_560, hpScaleBps: S2_HP, path: 'dive' },
              { atTick: 45, enemyId: 'enemy_carrier_ace', count: 2, spacingTicks: 35,
                xFracBps: 1_500, xStepBps: 7_000, entryOffsetFx: 2_560, hpScaleBps: S2_HP,
                path: 'ace_loop', coopOnly: true },
            ],
          },
          {
            weight: 1,
            events: [
              { atTick: 0, enemyId: 'enemy_red_blimp', count: 1, spacingTicks: 0,
                xFracBps: 7_000, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
              { atTick: 15, enemyId: 'enemy_carrier_ace', count: 3, spacingTicks: 20,
                xFracBps: 2_000, xStepBps: 3_000, entryOffsetFx: 2_560, hpScaleBps: S2_HP, path: 'ace_loop' },
              { atTick: 50, enemyId: 'enemy_torpedo_bomber', count: 2, spacingTicks: 35,
                xFracBps: 1_500, xStepBps: 7_000, entryOffsetFx: 2_560, hpScaleBps: S2_HP,
                path: 'dive', coopOnly: true },
            ],
          },
        ],
      },
    },

    /* ---- seg3: Coastal Islands II, Sea Convoy & Mini-Boss (1_320t) ---- */
    {
      kind: 'fixed_set_piece',
      index: 3,
      durationTicks: 1_320,
      scrollSpeedFx: SCROLL_BASE_FX,
      events: [
        // Island land units strictly atTick 30..230 in left [1_200..2_100] or right [7_900..8_800].
        { atTick: 40, enemyId: 'enemy_coastal_battery', count: 1, spacingTicks: 0,
          xFracBps: 1_700, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S2_HP, path: 'scroll_ground' },
        { atTick: 95, enemyId: 'enemy_coastal_battery', count: 1, spacingTicks: 0,
          xFracBps: 8_300, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S2_HP, path: 'scroll_ground' },
        // Bomb Depot on left island (supply exempt).
        { atTick: 165, enemyId: 'enemy_bomb_depot', count: 1, spacingTicks: 0,
          xFracBps: 1_500, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 195, enemyId: 'enemy_fuel_depot', count: 1, spacingTicks: 0,
          xFracBps: 8_400, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        // Sea Supply Convoy -> Blueprint Fragment + 5 Medals (supply exempt, open sea corridor).
        { atTick: 150, enemyId: 'enemy_sea_convoy', count: 1, spacingTicks: 0,
          xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'sea_drift' },
        // Armored Retrofit Zeppelin -> guaranteed Retrofit Crate (exempt).
        { atTick: 270, enemyId: 'enemy_retrofit_zeppelin', count: 1, spacingTicks: 0,
          xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 6_144, hpScaleBps: 10_000, path: 'hover_then_leave' },
        { atTick: 350, enemyId: 'enemy_destroyer', count: 2, spacingTicks: 80,
          xFracBps: 3_800, xStepBps: 2_400, entryOffsetFx: 0, hpScaleBps: S2_HP, path: 'sea_drift' },
        { atTick: 450, enemyId: 'enemy_torpedo_bomber', count: 3, spacingTicks: 22,
          xFracBps: 2_000, xStepBps: 3_000, entryOffsetFx: 2_560, hpScaleBps: S2_HP, path: 'dive' },
        { atTick: 540, enemyId: 'enemy_gunboat', count: 2, spacingTicks: 45,
          xFracBps: 4_000, xStepBps: 2_000, entryOffsetFx: 0, hpScaleBps: S2_HP, path: 'sea_drift' },
        { atTick: 595, enemyId: 'enemy_carrier_ace', count: 4, spacingTicks: 16,
          xFracBps: 1_800, xStepBps: 2_100, entryOffsetFx: 2_560, hpScaleBps: S2_HP, path: 'ace_loop' },
        // S2 Elite Mini-Boss: Armada Command Destroyer (988 HP, <= 12s par TTK, open sea corridor).
        { atTick: 650, enemyId: 'enemy_destroyer', count: 1, spacingTicks: 0,
          xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 38_000,
          path: 'sea_drift', isMiniBoss: true, guaranteedDrop: 'medal_cache' },
        { atTick: 720, enemyId: 'enemy_carrier_ace', count: 4, spacingTicks: 18,
          xFracBps: 1_800, xStepBps: 2_100, entryOffsetFx: 2_560, hpScaleBps: S2_HP, path: 'ace_loop' },
        { atTick: 820, enemyId: 'enemy_gunboat', count: 3, spacingTicks: 40,
          xFracBps: 3_800, xStepBps: 1_200, entryOffsetFx: 0, hpScaleBps: S2_HP, path: 'sea_drift' },
        { atTick: 920, enemyId: 'enemy_torpedo_bomber', count: 3, spacingTicks: 22,
          xFracBps: 2_200, xStepBps: 2_800, entryOffsetFx: 2_560, hpScaleBps: S2_HP, path: 'dive' },
        { atTick: 1_020, enemyId: 'enemy_destroyer', count: 1, spacingTicks: 0,
          xFracBps: 4_400, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S2_HP, path: 'sea_drift' },
        { atTick: 1_110, enemyId: 'enemy_missile_corvette', count: 2, spacingTicks: 50,
          xFracBps: 2_800, xStepBps: 4_400, entryOffsetFx: 4_096, hpScaleBps: S2_HP, path: 'hover_then_leave' },
        { atTick: 1_210, enemyId: 'enemy_carrier_ace', count: 3, spacingTicks: 20,
          xFracBps: 2_000, xStepBps: 3_000, entryOffsetFx: 2_560, hpScaleBps: S2_HP, path: 'ace_loop' },
      ],
    },

    /* ---- seg4: elastic transit II (3 filler + 1 final, air only) ---- */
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
                  xFracBps: 1_800, xStepBps: 2_100, entryOffsetFx: 2_560, hpScaleBps: S2_HP, path: 'ace_loop' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 0, enemyId: 'enemy_torpedo_bomber', count: 2, spacingTicks: 30,
                  xFracBps: 3_000, xStepBps: 4_000, entryOffsetFx: 2_560, hpScaleBps: S2_HP, path: 'dive' },
                { atTick: 35, enemyId: 'enemy_carrier_ace', count: 2, spacingTicks: 24,
                  xFracBps: 2_000, xStepBps: 6_000, entryOffsetFx: 2_560, hpScaleBps: S2_HP, path: 'ace_loop' },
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
                  xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 6_144, hpScaleBps: S2_HP, path: 'hover_then_leave' },
                { atTick: 30, enemyId: 'enemy_carrier_ace', count: 3, spacingTicks: 20,
                  xFracBps: 2_000, xStepBps: 3_000, entryOffsetFx: 2_560, hpScaleBps: S2_HP, path: 'ace_loop' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 0, enemyId: 'enemy_torpedo_bomber', count: 4, spacingTicks: 16,
                  xFracBps: 1_800, xStepBps: 2_100, entryOffsetFx: 2_560, hpScaleBps: S2_HP, path: 'dive' },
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
                  xFracBps: 2_800, xStepBps: 4_400, entryOffsetFx: 4_096, hpScaleBps: S2_HP, path: 'hover_then_leave' },
                { atTick: 30, enemyId: 'enemy_torpedo_bomber', count: 2, spacingTicks: 24,
                  xFracBps: 2_000, xStepBps: 6_000, entryOffsetFx: 2_560, hpScaleBps: S2_HP, path: 'dive' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 0, enemyId: 'enemy_carrier_ace', count: 4, spacingTicks: 15,
                  xFracBps: 1_800, xStepBps: 2_100, entryOffsetFx: 2_560, hpScaleBps: S2_HP, path: 'ace_loop' },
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
                xFracBps: 3_500, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
              { atTick: 20, enemyId: 'enemy_carrier_ace', count: 3, spacingTicks: 20,
                xFracBps: 2_000, xStepBps: 3_000, entryOffsetFx: 2_560, hpScaleBps: S2_HP, path: 'ace_loop' },
              { atTick: 40, enemyId: 'enemy_carrier_ace', count: 2, spacingTicks: 25,
                xFracBps: 2_500, xStepBps: 5_000, entryOffsetFx: 2_560, hpScaleBps: S2_HP,
                path: 'ace_loop', minThreatRank: 1 },
              { atTick: 60, enemyId: 'enemy_flank_interceptor', count: 2, spacingTicks: 35,
                xFracBps: 1_000, xStepBps: 8_000, entryOffsetFx: 2_560, hpScaleBps: S2_HP,
                path: 'straight', coopOnly: true },
            ],
          },
          {
            weight: 1,
            events: [
              { atTick: 0, enemyId: 'enemy_red_blimp', count: 1, spacingTicks: 0,
                xFracBps: 6_500, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
              { atTick: 20, enemyId: 'enemy_torpedo_bomber', count: 3, spacingTicks: 22,
                xFracBps: 2_000, xStepBps: 3_000, entryOffsetFx: 2_560, hpScaleBps: S2_HP, path: 'dive' },
              { atTick: 45, enemyId: 'enemy_carrier_ace', count: 2, spacingTicks: 25,
                xFracBps: 2_000, xStepBps: 6_000, entryOffsetFx: 2_560, hpScaleBps: S2_HP,
                path: 'ace_loop', minThreatRank: 1 },
              { atTick: 70, enemyId: 'enemy_flank_interceptor', count: 2, spacingTicks: 35,
                xFracBps: 1_000, xStepBps: 8_000, entryOffsetFx: 2_560, hpScaleBps: S2_HP,
                path: 'straight', coopOnly: true },
            ],
          },
        ],
      },
    },

    /* ---- seg5: Coastal Islands III & Armada Channel (1_200t, breather tail) ---- */
    {
      kind: 'fixed_set_piece',
      index: 5,
      durationTicks: 1_200,
      scrollSpeedFx: SCROLL_BASE_FX,
      isBreatherTail: true,
      events: [
        // Island batteries strictly atTick 30..230 in [1_200..2_100] or [7_900..8_800].
        { atTick: 40, enemyId: 'enemy_coastal_battery', count: 1, spacingTicks: 0,
          xFracBps: 1_600, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S2_HP, path: 'scroll_ground' },
        { atTick: 90, enemyId: 'enemy_coastal_battery', count: 1, spacingTicks: 0,
          xFracBps: 8_400, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S2_HP, path: 'scroll_ground' },
        { atTick: 155, enemyId: 'enemy_fuel_depot', count: 1, spacingTicks: 0,
          xFracBps: 1_800, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        // Second Sea Supply Convoy -> 5-medal cache arc + 5 medals (supply exempt).
        { atTick: 170, enemyId: 'enemy_sea_convoy', count: 1, spacingTicks: 0,
          xFracBps: 4_800, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000,
          path: 'sea_drift', guaranteedDrop: 'medal_cache' },
        { atTick: 250, enemyId: 'enemy_destroyer', count: 2, spacingTicks: 85,
          xFracBps: 3_800, xStepBps: 2_400, entryOffsetFx: 0, hpScaleBps: S2_HP, path: 'sea_drift' },
        { atTick: 360, enemyId: 'enemy_carrier_ace', count: 4, spacingTicks: 18,
          xFracBps: 1_800, xStepBps: 2_100, entryOffsetFx: 2_560, hpScaleBps: S2_HP, path: 'ace_loop' },
        { atTick: 460, enemyId: 'enemy_gunboat', count: 3, spacingTicks: 40,
          xFracBps: 3_800, xStepBps: 1_200, entryOffsetFx: 0, hpScaleBps: S2_HP, path: 'sea_drift' },
        { atTick: 560, enemyId: 'enemy_torpedo_bomber', count: 3, spacingTicks: 24,
          xFracBps: 2_200, xStepBps: 2_800, entryOffsetFx: 2_560, hpScaleBps: S2_HP, path: 'dive' },
        { atTick: 660, enemyId: 'enemy_destroyer', count: 2, spacingTicks: 80,
          xFracBps: 3_800, xStepBps: 2_400, entryOffsetFx: 0, hpScaleBps: S2_HP, path: 'sea_drift' },
        { atTick: 725, enemyId: 'enemy_carrier_ace', count: 4, spacingTicks: 16,
          xFracBps: 2_000, xStepBps: 2_000, entryOffsetFx: 2_560, hpScaleBps: S2_HP, path: 'ace_loop' },
        { atTick: 780, enemyId: 'enemy_missile_corvette', count: 2, spacingTicks: 55,
          xFracBps: 2_800, xStepBps: 4_400, entryOffsetFx: 4_096, hpScaleBps: S2_HP, path: 'hover_then_leave' },
        { atTick: 880, enemyId: 'enemy_gunboat', count: 3, spacingTicks: 38,
          xFracBps: 3_800, xStepBps: 1_200, entryOffsetFx: 0, hpScaleBps: S2_HP, path: 'sea_drift' },
        { atTick: 990, enemyId: 'enemy_torpedo_bomber', count: 3, spacingTicks: 22,
          xFracBps: 2_000, xStepBps: 3_000, entryOffsetFx: 2_560, hpScaleBps: S2_HP, path: 'dive' },
        { atTick: 1_080, enemyId: 'enemy_carrier_ace', count: 3, spacingTicks: 20,
          xFracBps: 2_200, xStepBps: 2_800, entryOffsetFx: 2_560, hpScaleBps: S2_HP, path: 'ace_loop' },
      ],
    },

    /* ---- seg6: elastic transit III — Dreadnought Approach (3 filler + 1 final) ---- */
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
                { atTick: 0, enemyId: 'enemy_carrier_ace', count: 4, spacingTicks: 16,
                  xFracBps: 1_800, xStepBps: 2_100, entryOffsetFx: 2_560, hpScaleBps: S2_HP, path: 'ace_loop' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 0, enemyId: 'enemy_torpedo_bomber', count: 4, spacingTicks: 18,
                  xFracBps: 1_800, xStepBps: 2_100, entryOffsetFx: 2_560, hpScaleBps: S2_HP, path: 'dive' },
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
                  xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: S2_HP, path: 'hover_then_leave' },
                { atTick: 30, enemyId: 'enemy_carrier_ace', count: 3, spacingTicks: 20,
                  xFracBps: 2_000, xStepBps: 3_000, entryOffsetFx: 2_560, hpScaleBps: S2_HP, path: 'ace_loop' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 0, enemyId: 'enemy_flank_interceptor', count: 4, spacingTicks: 14,
                  xFracBps: 1_500, xStepBps: 2_300, entryOffsetFx: 2_560, hpScaleBps: S2_HP, path: 'straight' },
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
                  xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 6_144, hpScaleBps: S2_HP, path: 'hover_then_leave' },
                { atTick: 30, enemyId: 'enemy_torpedo_bomber', count: 3, spacingTicks: 20,
                  xFracBps: 2_000, xStepBps: 3_000, entryOffsetFx: 2_560, hpScaleBps: S2_HP, path: 'dive' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 0, enemyId: 'enemy_carrier_ace', count: 4, spacingTicks: 15,
                  xFracBps: 1_800, xStepBps: 2_100, entryOffsetFx: 2_560, hpScaleBps: S2_HP, path: 'ace_loop' },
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
              // Red Blimp #4 -> guaranteed Power pickup before Dreadnought.
              { atTick: 0, enemyId: 'enemy_red_blimp', count: 1, spacingTicks: 0,
                xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
              { atTick: 20, enemyId: 'enemy_carrier_ace', count: 3, spacingTicks: 20,
                xFracBps: 2_000, xStepBps: 3_000, entryOffsetFx: 2_560, hpScaleBps: S2_HP, path: 'ace_loop' },
              { atTick: 45, enemyId: 'enemy_torpedo_bomber', count: 2, spacingTicks: 25,
                xFracBps: 2_500, xStepBps: 5_000, entryOffsetFx: 2_560, hpScaleBps: S2_HP,
                path: 'dive', minThreatRank: 1 },
              { atTick: 65, enemyId: 'enemy_carrier_ace', count: 2, spacingTicks: 35,
                xFracBps: 1_500, xStepBps: 7_000, entryOffsetFx: 2_560, hpScaleBps: S2_HP,
                path: 'ace_loop', coopOnly: true },
            ],
          },
          {
            weight: 1,
            events: [
              { atTick: 0, enemyId: 'enemy_red_blimp', count: 1, spacingTicks: 0,
                xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
              { atTick: 20, enemyId: 'enemy_torpedo_bomber', count: 3, spacingTicks: 22,
                xFracBps: 2_000, xStepBps: 3_000, entryOffsetFx: 2_560, hpScaleBps: S2_HP, path: 'dive' },
              { atTick: 45, enemyId: 'enemy_carrier_ace', count: 2, spacingTicks: 25,
                xFracBps: 2_000, xStepBps: 6_000, entryOffsetFx: 2_560, hpScaleBps: S2_HP,
                path: 'ace_loop', minThreatRank: 1 },
              { atTick: 70, enemyId: 'enemy_carrier_ace', count: 2, spacingTicks: 35,
                xFracBps: 1_500, xStepBps: 7_000, entryOffsetFx: 2_560, hpScaleBps: S2_HP,
                path: 'ace_loop', coopOnly: true },
            ],
          },
        ],
      },
    },

    /* ---- seg7: Boss Warning -> Azure Dreadnought ---- */
    {
      kind: 'boss',
      index: 7,
      bossId: 'boss_s2_dreadnought',
      entryTicks: 120,
    },
  ],
};
