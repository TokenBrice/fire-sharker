// Fire Sharker v0.6 — Sector 2 "Azure Armada" stage script (Act I, 0.65x HP).
//
// Elastic-Invariant Surface-Safe X-Corridors (LOCKED CONTRACT):
//   - Open 'water' everywhere except transitionWorldY-anchored coastal islands on
//     segments 1, 3, 5 at left x in [18, 72] px & right x in [198, 252] px
//     (+30..+240 px past segment transitionWorldY).
//   - ALL surface:'sea' units (gunboats, destroyers, convoys, twin-turret heavy cruisers) spawn in
//     x in [88, 182] px (xFracBps 3_300..6_700).
//   - ALL surface:'land' units (coastal batteries, fuel depots, destructible hangars) spawn strictly on
//     segments 1, 3, 5 at atTick in [30, 230] in x in [30, 58] px (xFracBps 1_200..2_100) or
//     [212, 240] px (xFracBps 7_900..8_800).
//   - Segments 2, 4, 6 are elastic_transit (1 filler + 1 final, air only, ZERO ground/sea/land).
//   - Fixed total (D-082 Wave 3B): 810 + 810 + 840 + 780 = 3_240t (54.0s).
//   - 1 Elite Mini-Boss on seg 3 (Armada Command Destroyer, isMiniBoss: true, <= 12s par TTK, atTick 440).
//   - 5 stage P drops (+ 1 Boss Ph2 Recovery Blimp = 6 P total -> Lv 5 on arrival at Sector 3).
//
// Wave 3A Toaplan Level Engine overhaul:
//   - Carrier aces fly authentic barrel loops (`ace_loop_cw` / `ace_loop_ccw`), wave sweeps, pincers and
//     flank entries; torpedo bombers run dive hooks, pincers, flank entries and flat `carrier_launch`
//     deck patrols, all in tight 14..18t trains.
//   - Squadron-Wipe Bonuses: 6 signature squadrons (formationId 1..6, all `medal_cache` — never `power`),
//     including the Seg 0 split port+starboard mirror dive-hook pincer (#3).
//   - Heavy set pieces: 2 twin-turret heavy cruisers on the open shipping lane (Seg 0 vanguard & Seg 5
//     channel), 2 destructible coastal hangars (Seg 1 & Seg 5 islands) and 1 super bomber holding a
//     broadside over the Seg 5 channel.
import { SCROLL_BASE_FX, SCROLL_ELASTIC_MAX_FX, TERRAIN_TILE_FX } from '../../sim/constants';
import type { SectorDef } from '../types';

const S2_HP = 6_500; // 0.65x combat HP (exempt: supply caches, P-carriers, Armored Zeppelin)

/** Stern/bow barbette sockets of `enemy_heavy_cruiser` (v0.8 R1: `V8_UNIT_RIGS` linkedSockets (0,-47) / (0,41) px). */
const CRUISER_TURRETS = [
  { offsetXFx: 0, offsetYFx: -12_032 },
  { offsetXFx: 0, offsetYFx: 10_496 },
] as const;

export const SECTOR_2: SectorDef = {
  id: 'sec_2_azure_armada',
  index: 1,
  actIndex: 1,
  trackId: 'bgm_sector2',
  bossTrackId: 'bgm_boss_act',
  techTier: 1,
  bossId: 'boss_s2_dreadnought',
  /** v0.7 §2.4 locked stage boss HP multiplier → 9,776 HP effective Refit boss HP (monotonic S1 → S6). */
  bossHpMultBps: 9_400,
  clearNoHitBonusScore: 10,
  clearXpReward: 150,
  segments: [
    /* ---- seg0: Open-Sea Vanguard (810t, sea + air only, ZERO land) ---- */
    {
      kind: 'fixed_set_piece',
      index: 0,
      durationTicks: 810,
      scrollSpeedFx: SCROLL_BASE_FX,
      events: [
        // Vanguard Flank Run: torpedo bombers climb in from the starboard wave tops in an 18t train
        // (Squadron-Wipe #1).
        { atTick: 17, enemyId: 'enemy_torpedo_bomber', count: 3, spacingTicks: 18,
          xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S2_HP,
          path: 'spline', splineId: 'flank_entry_right', formationId: 1, formationBonusDrop: 'medal_cache' },
        { atTick: 70, enemyId: 'enemy_gunboat', count: 3, spacingTicks: 45,
          xFracBps: 3_800, xStepBps: 1_200, entryOffsetFx: 0, hpScaleBps: S2_HP, path: 'sea_drift' },
        { atTick: 95, enemyId: 'enemy_carrier_ace', count: 2, spacingTicks: 30,
          xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S2_HP,
          path: 'spline', splineId: 'pincer_dive_right', coopOnly: true },
        { atTick: 135, enemyId: 'enemy_destroyer', count: 1, spacingTicks: 0,
          xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S2_HP, path: 'sea_drift' },
        // Ace Pincer: port-to-starboard shallow dive in a 14t train (Squadron-Wipe #2).
        { atTick: 165, enemyId: 'enemy_carrier_ace', count: 4, spacingTicks: 14,
          xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S2_HP,
          path: 'spline', splineId: 'pincer_left_to_right', formationId: 2, formationBonusDrop: 'medal_cache' },
        // Red Blimp #1 -> guaranteed Power pickup (exempt from HP scale).
        { atTick: 245, enemyId: 'enemy_red_blimp', count: 1, spacingTicks: 0,
          xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
        // Vanguard heavy cruiser: twin barbette turrets, rolling down the open shipping lane.
        { atTick: 270, enemyId: 'enemy_heavy_cruiser', count: 1, spacingTicks: 0,
          xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S2_HP, path: 'sea_drift',
          linkedTurrets: CRUISER_TURRETS },
        { atTick: 290, enemyId: 'enemy_gunboat', count: 2, spacingTicks: 40,
          xFracBps: 3_800, xStepBps: 1_200, entryOffsetFx: 0, hpScaleBps: S2_HP, path: 'sea_drift' },
        // Split mirror pincer: port & starboard dive hooks share one squadron (Squadron-Wipe #3).
        { atTick: 355, enemyId: 'enemy_torpedo_bomber', count: 2, spacingTicks: 18,
          xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S2_HP,
          path: 'spline', splineId: 'dive_hook_left', formationId: 3, formationBonusDrop: 'medal_cache' },
        { atTick: 355, enemyId: 'enemy_torpedo_bomber', count: 2, spacingTicks: 18,
          xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S2_HP,
          path: 'spline', splineId: 'dive_hook_right', formationId: 3, formationBonusDrop: 'medal_cache' },
        // Port flankers: torpedo bombers climb in from the channel edge.
        { atTick: 400, enemyId: 'enemy_torpedo_bomber', count: 2, spacingTicks: 18,
          xFracBps: -1, xStepBps: -2_048, entryOffsetFx: 0, hpScaleBps: S2_HP, path: 'spline', splineId: 'flank_entry_left' },
        { atTick: 430, enemyId: 'enemy_destroyer', count: 2, spacingTicks: 80,
          xFracBps: 3_800, xStepBps: 2_400, entryOffsetFx: 0, hpScaleBps: S2_HP, path: 'sea_drift' },
        // Ace Pincer: port-entry curling dive in a 14t train (Squadron-Wipe #4).
        { atTick: 500, enemyId: 'enemy_carrier_ace', count: 4, spacingTicks: 14,
          xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S2_HP,
          path: 'spline', splineId: 'pincer_dive_left', formationId: 4, formationBonusDrop: 'medal_cache' },
        { atTick: 560, enemyId: 'enemy_missile_corvette', count: 1, spacingTicks: 0,
          xFracBps: 3_000, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: S2_HP, path: 'hover_then_leave' },
        { atTick: 610, enemyId: 'enemy_gunboat', count: 2, spacingTicks: 38,
          xFracBps: 3_800, xStepBps: 1_200, entryOffsetFx: 0, hpScaleBps: S2_HP, path: 'sea_drift' },
        { atTick: 745, enemyId: 'enemy_carrier_ace', count: 3, spacingTicks: 14,
          xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S2_HP, path: 'spline', splineId: 'flank_entry_right' },
      ],
    },

    /* ---- seg1: Coastal Islands I (810t, land strictly atTick 30..230 on islands) ---- */
    {
      kind: 'fixed_set_piece',
      index: 1,
      durationTicks: 810,
      scrollSpeedFx: SCROLL_BASE_FX,
      events: [
        // Open-channel picket boats lead the island approach (sea strictly in 3_300..6_700).
        { atTick: 30, enemyId: 'enemy_gunboat', count: 2, spacingTicks: 50,
          xFracBps: 4_000, xStepBps: 2_000, entryOffsetFx: 0, hpScaleBps: S2_HP, path: 'sea_drift' },
        // Island land units strictly atTick 30..230 in left [1_200..2_100] or right [7_900..8_800].
        { atTick: 45, enemyId: 'enemy_coastal_battery', count: 1, spacingTicks: 0,
          xFracBps: 1_600, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S2_HP, path: 'scroll_ground' },
        { atTick: 85, enemyId: 'enemy_coastal_battery', count: 1, spacingTicks: 0,
          xFracBps: 8_400, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S2_HP, path: 'scroll_ground' },
        // Coastal seaplane hangar on the starboard island apron (hull centre x = 218.7 px).
        { atTick: 120, enemyId: 'enemy_destructible_hangar', count: 1, spacingTicks: 0,
          xFracBps: 8_100, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S2_HP, path: 'scroll_ground' },
        { atTick: 140, enemyId: 'enemy_fuel_depot', count: 1, spacingTicks: 0,
          xFracBps: 1_700, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 185, enemyId: 'enemy_fuel_depot', count: 1, spacingTicks: 0,
          xFracBps: 8_300, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 250, enemyId: 'enemy_destroyer', count: 1, spacingTicks: 0,
          xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S2_HP, path: 'sea_drift' },
        // Island Fly-off: left-edge wave sweep in a 14t train (Squadron-Wipe #5).
        { atTick: 300, enemyId: 'enemy_carrier_ace', count: 4, spacingTicks: 14,
          xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S2_HP,
          path: 'spline', splineId: 'sweep_right_wave', formationId: 5, formationBonusDrop: 'medal_cache' },
        { atTick: 340, enemyId: 'enemy_carrier_ace', count: 2, spacingTicks: 30,
          xFracBps: -1, xStepBps: -2_560, entryOffsetFx: 0, hpScaleBps: S2_HP,
          path: 'spline', splineId: 'pincer_left_to_right', minThreatRank: 1 },
        // Starboard flankers: torpedo bombers climb in from the channel edge in an 18t train.
        { atTick: 380, enemyId: 'enemy_torpedo_bomber', count: 3, spacingTicks: 18,
          xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S2_HP, path: 'spline', splineId: 'flank_entry_right' },
        { atTick: 440, enemyId: 'enemy_gunboat', count: 2, spacingTicks: 60,
          xFracBps: 3_800, xStepBps: 1_200, entryOffsetFx: 0, hpScaleBps: S2_HP, path: 'sea_drift' },
        { atTick: 530, enemyId: 'enemy_destroyer', count: 2, spacingTicks: 75,
          xFracBps: 3_800, xStepBps: 2_400, entryOffsetFx: 0, hpScaleBps: S2_HP, path: 'sea_drift' },
        // Ace Pincer: starboard-to-port shallow dive in a 14t train.
        { atTick: 640, enemyId: 'enemy_carrier_ace', count: 4, spacingTicks: 14,
          xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S2_HP, path: 'spline', splineId: 'pincer_right_to_left' },
        // Port rearguard: torpedo bombers climb in from the channel edge.
        { atTick: 700, enemyId: 'enemy_torpedo_bomber', count: 2, spacingTicks: 18,
          xFracBps: -1, xStepBps: -2_560, entryOffsetFx: 0, hpScaleBps: S2_HP, path: 'spline', splineId: 'flank_entry_left' },
        { atTick: 765, enemyId: 'enemy_missile_corvette', count: 1, spacingTicks: 0,
          xFracBps: 3_000, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: S2_HP, path: 'hover_then_leave' },
      ],
    },

    /* ---- seg2: elastic transit I (1 filler + 1 final, air only) ---- */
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
                // Counter-clockwise ace barrels in a 14t train (Squadron-Wipe #6).
                { atTick: 13, enemyId: 'enemy_carrier_ace', count: 4, spacingTicks: 14,
                  xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S2_HP,
                  path: 'spline', splineId: 'ace_loop_ccw', formationId: 6, formationBonusDrop: 'medal_cache' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 17, enemyId: 'enemy_torpedo_bomber', count: 4, spacingTicks: 18,
                  xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S2_HP, path: 'spline', splineId: 'flank_entry_right' },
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
              { atTick: 53, enemyId: 'enemy_red_blimp', count: 1, spacingTicks: 0,
                xFracBps: 3_000, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
              { atTick: 17, enemyId: 'enemy_torpedo_bomber', count: 2, spacingTicks: 18,
                xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S2_HP, path: 'spline', splineId: 'flank_entry_left' },
              { atTick: 45, enemyId: 'enemy_carrier_ace', count: 2, spacingTicks: 30,
                xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S2_HP,
                path: 'spline', splineId: 'flank_entry_right', coopOnly: true },
              { atTick: 60, enemyId: 'enemy_missile_corvette', count: 1, spacingTicks: 0,
                xFracBps: 6_500, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: S2_HP, path: 'hover_then_leave' },
            ],
          },
          {
            weight: 1,
            events: [
              { atTick: 53, enemyId: 'enemy_red_blimp', count: 1, spacingTicks: 0,
                xFracBps: 7_000, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
              { atTick: 10, enemyId: 'enemy_carrier_ace', count: 2, spacingTicks: 14,
                xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S2_HP, path: 'spline', splineId: 'sweep_right_wave' },
              { atTick: 36, enemyId: 'enemy_missile_corvette', count: 1, spacingTicks: 0,
                xFracBps: 2_500, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: S2_HP, path: 'hover_then_leave' },
              { atTick: 50, enemyId: 'enemy_torpedo_bomber', count: 2, spacingTicks: 30,
                xFracBps: -1, xStepBps: -2_560, entryOffsetFx: 0, hpScaleBps: S2_HP,
                path: 'spline', splineId: 'pincer_dive_left', coopOnly: true },
            ],
          },
        ],
      },
    },

    /* ---- seg3: Coastal Islands II, Sea Convoy & Mini-Boss (840t) ---- */
    {
      kind: 'fixed_set_piece',
      index: 3,
      durationTicks: 840,
      scrollSpeedFx: SCROLL_BASE_FX,
      events: [
        // Torpedo flankers climb in from the starboard quarter in an 18t train.
        { atTick: 17, enemyId: 'enemy_torpedo_bomber', count: 3, spacingTicks: 18,
          xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S2_HP, path: 'spline', splineId: 'flank_entry_right' },
        // Island land units strictly atTick 30..230 in left [1_200..2_100] or right [7_900..8_800].
        { atTick: 40, enemyId: 'enemy_coastal_battery', count: 1, spacingTicks: 0,
          xFracBps: 1_700, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S2_HP, path: 'scroll_ground' },
        { atTick: 95, enemyId: 'enemy_coastal_battery', count: 1, spacingTicks: 0,
          xFracBps: 8_300, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S2_HP, path: 'scroll_ground' },
        // Sea Supply Convoy -> Medal Cache + 5 Medals (supply exempt, open sea corridor).
        { atTick: 150, enemyId: 'enemy_sea_convoy', count: 1, spacingTicks: 0,
          xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'sea_drift' },
        // Bomb Depot on left island (supply exempt).
        { atTick: 165, enemyId: 'enemy_bomb_depot', count: 1, spacingTicks: 0,
          xFracBps: 1_500, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 195, enemyId: 'enemy_fuel_depot', count: 1, spacingTicks: 0,
          xFracBps: 8_400, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        // Armored Zeppelin -> medal cache (10-sector Core cadence: crates fly in S1 / S4 / S6 / S8; exempt from HP scale).
        { atTick: 240, enemyId: 'enemy_retrofit_zeppelin', count: 1, spacingTicks: 0,
          xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 6_144, hpScaleBps: 10_000, path: 'hover_then_leave',
          guaranteedDrop: 'medal_cache' },
        { atTick: 280, enemyId: 'enemy_destroyer', count: 2, spacingTicks: 80,
          xFracBps: 3_800, xStepBps: 2_400, entryOffsetFx: 0, hpScaleBps: S2_HP, path: 'sea_drift' },
        { atTick: 360, enemyId: 'enemy_torpedo_bomber', count: 3, spacingTicks: 18,
          xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S2_HP, path: 'spline', splineId: 'pincer_dive_left' },
        // Red Blimp (mid-sector) -> guaranteed Power pickup (v0.9 e3: 6th S2 P icon, exempt from HP scale).
        { atTick: 400, enemyId: 'enemy_red_blimp', count: 1, spacingTicks: 0,
          xFracBps: 7_000, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
        // S2 Elite Mini-Boss: Armada Command Destroyer (988 HP, <= 12s par TTK, open sea corridor).
        { atTick: 440, enemyId: 'enemy_destroyer', count: 1, spacingTicks: 0,
          xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 38_000,
          path: 'sea_drift', isMiniBoss: true, guaranteedDrop: 'medal_cache' },
        { atTick: 500, enemyId: 'enemy_carrier_ace', count: 4, spacingTicks: 14,
          xFracBps: -1, xStepBps: -2_560, entryOffsetFx: 0, hpScaleBps: S2_HP, path: 'spline', splineId: 'flank_entry_left' },
        { atTick: 560, enemyId: 'enemy_gunboat', count: 2, spacingTicks: 45,
          xFracBps: 4_000, xStepBps: 2_000, entryOffsetFx: 0, hpScaleBps: S2_HP, path: 'sea_drift' },
        { atTick: 630, enemyId: 'enemy_gunboat', count: 3, spacingTicks: 40,
          xFracBps: 3_800, xStepBps: 1_200, entryOffsetFx: 0, hpScaleBps: S2_HP, path: 'sea_drift' },
        // Convoy rearguard: Deck Launch torpedo bombers peel off into a flat port cruise.
        { atTick: 750, enemyId: 'enemy_torpedo_bomber', count: 2, spacingTicks: 18,
          xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S2_HP, path: 'spline', splineId: 'carrier_launch_left' },
      ],
    },

    /* ---- seg4: elastic transit II (1 filler + 1 final, air only) ---- */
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
                { atTick: 10, enemyId: 'enemy_carrier_ace', count: 4, spacingTicks: 14,
                  xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S2_HP, path: 'spline', splineId: 'pincer_dive_left' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 17, enemyId: 'enemy_torpedo_bomber', count: 2, spacingTicks: 30,
                  xFracBps: -1, xStepBps: -2_560, entryOffsetFx: 0, hpScaleBps: S2_HP, path: 'spline', splineId: 'pincer_dive_left' },
                { atTick: 10, enemyId: 'enemy_carrier_ace', count: 2, spacingTicks: 18,
                  xFracBps: -1, xStepBps: -2_560, entryOffsetFx: 0, hpScaleBps: S2_HP, path: 'spline', splineId: 'flank_entry_left' },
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
              { atTick: 53, enemyId: 'enemy_red_blimp', count: 1, spacingTicks: 0,
                xFracBps: 3_500, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
              { atTick: 10, enemyId: 'enemy_carrier_ace', count: 2, spacingTicks: 14,
                xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S2_HP, path: 'spline', splineId: 'sweep_left_wave' },
              { atTick: 36, enemyId: 'enemy_missile_corvette', count: 1, spacingTicks: 0,
                xFracBps: 6_000, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: S2_HP, path: 'hover_then_leave' },
              { atTick: 40, enemyId: 'enemy_carrier_ace', count: 2, spacingTicks: 18,
                xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S2_HP,
                path: 'spline', splineId: 'pincer_right_to_left', minThreatRank: 1 },
              { atTick: 60, enemyId: 'enemy_flank_interceptor', count: 2, spacingTicks: 30,
                xFracBps: -1, xStepBps: -2_560, entryOffsetFx: 0, hpScaleBps: S2_HP,
                path: 'spline', splineId: 'pincer_dive_left', coopOnly: true },
            ],
          },
          {
            weight: 1,
            events: [
              { atTick: 53, enemyId: 'enemy_red_blimp', count: 1, spacingTicks: 0,
                xFracBps: 6_500, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
              { atTick: 17, enemyId: 'enemy_torpedo_bomber', count: 2, spacingTicks: 18,
                xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S2_HP, path: 'spline', splineId: 'flank_entry_right' },
              { atTick: 36, enemyId: 'enemy_missile_corvette', count: 1, spacingTicks: 0,
                xFracBps: 3_000, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: S2_HP, path: 'hover_then_leave' },
              { atTick: 45, enemyId: 'enemy_carrier_ace', count: 2, spacingTicks: 18,
                xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S2_HP,
                path: 'spline', splineId: 'uturn_center_right', minThreatRank: 1 },
              { atTick: 70, enemyId: 'enemy_flank_interceptor', count: 2, spacingTicks: 30,
                xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S2_HP,
                path: 'spline', splineId: 'flank_entry_right', coopOnly: true },
            ],
          },
        ],
      },
    },

    /* ---- seg5: Coastal Islands III & Armada Channel (780t, breather tail) ---- */
    {
      kind: 'fixed_set_piece',
      index: 5,
      durationTicks: 780,
      scrollSpeedFx: SCROLL_BASE_FX,
      isBreatherTail: true,
      events: [
        // Channel fly-off: torpedo bombers sweep in from the starboard wave tops.
        { atTick: 20, enemyId: 'enemy_torpedo_bomber', count: 3, spacingTicks: 18,
          xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S2_HP, path: 'spline', splineId: 'sweep_left_wave' },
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
        // Coastal seaplane hangar on the starboard island apron (hull centre x = 221.4 px).
        { atTick: 200, enemyId: 'enemy_destructible_hangar', count: 1, spacingTicks: 0,
          xFracBps: 8_200, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S2_HP, path: 'scroll_ground' },
        { atTick: 240, enemyId: 'enemy_destroyer', count: 2, spacingTicks: 85,
          xFracBps: 3_800, xStepBps: 2_400, entryOffsetFx: 0, hpScaleBps: S2_HP, path: 'sea_drift' },
        { atTick: 340, enemyId: 'enemy_carrier_ace', count: 4, spacingTicks: 14,
          xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S2_HP, path: 'spline', splineId: 'sweep_right_wave' },
        // Aerial Super Bomber: top-entry cruise that holds a 2 s broadside over the channel (authored entry).
        { atTick: 360, enemyId: 'enemy_super_bomber', count: 1, spacingTicks: 0,
          xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S2_HP, path: 'spline', splineId: 'bomber_pause_broadside' },
        { atTick: 410, enemyId: 'enemy_gunboat', count: 3, spacingTicks: 40,
          xFracBps: 3_800, xStepBps: 1_200, entryOffsetFx: 0, hpScaleBps: S2_HP, path: 'sea_drift' },
        // Port flankers: torpedo bombers climb in from the channel edge.
        { atTick: 500, enemyId: 'enemy_torpedo_bomber', count: 2, spacingTicks: 18,
          xFracBps: -1, xStepBps: -2_560, entryOffsetFx: 0, hpScaleBps: S2_HP, path: 'spline', splineId: 'flank_entry_left' },
        // Channel heavy cruiser: twin barbette turrets screening the Dreadnought approach.
        { atTick: 540, enemyId: 'enemy_heavy_cruiser', count: 1, spacingTicks: 0,
          xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S2_HP, path: 'sea_drift',
          linkedTurrets: CRUISER_TURRETS },
        { atTick: 600, enemyId: 'enemy_destroyer', count: 2, spacingTicks: 80,
          xFracBps: 3_800, xStepBps: 2_400, entryOffsetFx: 0, hpScaleBps: S2_HP, path: 'sea_drift' },
        { atTick: 660, enemyId: 'enemy_carrier_ace', count: 4, spacingTicks: 14,
          xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S2_HP, path: 'spline', splineId: 'pincer_dive_right' },
        // Channel rearguard: torpedo flankers climb in from the starboard quarter.
        { atTick: 710, enemyId: 'enemy_torpedo_bomber', count: 3, spacingTicks: 18,
          xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S2_HP, path: 'spline', splineId: 'flank_entry_right' },
      ],
    },

    /* ---- seg6: elastic transit III — Dreadnought Approach (1 filler + 1 final) ---- */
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
                { atTick: 10, enemyId: 'enemy_carrier_ace', count: 4, spacingTicks: 14,
                  xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S2_HP, path: 'spline', splineId: 'pincer_dive_right' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 17, enemyId: 'enemy_torpedo_bomber', count: 4, spacingTicks: 18,
                  xFracBps: -1, xStepBps: -2_048, entryOffsetFx: 0, hpScaleBps: S2_HP, path: 'spline', splineId: 'flank_entry_left' },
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
              { atTick: 53, enemyId: 'enemy_red_blimp', count: 1, spacingTicks: 0,
                xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
              { atTick: 10, enemyId: 'enemy_carrier_ace', count: 2, spacingTicks: 14,
                xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S2_HP, path: 'spline', splineId: 'sweep_left_wave' },
              { atTick: 36, enemyId: 'enemy_missile_corvette', count: 1, spacingTicks: 0,
                xFracBps: 6_000, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: S2_HP, path: 'hover_then_leave' },
              { atTick: 45, enemyId: 'enemy_torpedo_bomber', count: 2, spacingTicks: 18,
                xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S2_HP,
                path: 'spline', splineId: 'pincer_dive_right', minThreatRank: 1 },
              { atTick: 65, enemyId: 'enemy_carrier_ace', count: 2, spacingTicks: 30,
                xFracBps: -1, xStepBps: -2_560, entryOffsetFx: 0, hpScaleBps: S2_HP,
                path: 'spline', splineId: 'flank_entry_left', coopOnly: true },
            ],
          },
          {
            weight: 1,
            events: [
              { atTick: 53, enemyId: 'enemy_red_blimp', count: 1, spacingTicks: 0,
                xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
              { atTick: 17, enemyId: 'enemy_torpedo_bomber', count: 2, spacingTicks: 18,
                xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S2_HP, path: 'spline', splineId: 'flank_entry_right' },
              { atTick: 36, enemyId: 'enemy_missile_corvette', count: 1, spacingTicks: 0,
                xFracBps: 3_000, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: S2_HP, path: 'hover_then_leave' },
              { atTick: 45, enemyId: 'enemy_carrier_ace', count: 2, spacingTicks: 18,
                xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S2_HP,
                path: 'spline', splineId: 'uturn_center_left', minThreatRank: 1 },
              { atTick: 70, enemyId: 'enemy_carrier_ace', count: 2, spacingTicks: 30,
                xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S2_HP,
                path: 'spline', splineId: 'pincer_right_to_left', coopOnly: true },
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
