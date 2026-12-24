// Fire Sharker — Sector 8 "Tempest Trench — Eye of the Hurricane" stage script (Act IV, 1.31x HP).
//
// Three acts over a 3,300t fixed arc (D-082 tempo trim: seg0 840 + seg2 810 + seg4 870 + seg6 780):
//   Act 1  seg0        Oil-Rig Outer Perimeter — the S8 signature opener (Abyssal Sub breach pack + Storm-Buoy pair on
//                      the open channel inside the first 3 s, answered by the first squall gust), then Aegis
//                      shield-relay projectors covering the Arc-Link pylon fences on both rig decks.
//   Act 2  seg2 + seg4 Storm Wall & Abyssal Trench — squall bands, lightning columns, vortex pull zones, Abyssal
//                      Sub breach packs, Storm-Buoy chain-lightning setups, Squall-Vortex pods, Retrofit Zeppelin.
//   Act 3  seg6        The Dead-Calm Eye — no wind, sub wakes and sonar pings, then the Hydro-Carrier mid-boss with its
//                      Storm-Skiff squadrons; the eyewall roars back into Boss `boss_s8_storm_kraken`.
//
// Bespoke share (Council 2 Opus P0 #2): every legacy S2 naval / air wave was folded into the S8 roster — the rig
// batteries became Aegis projectors + Arc-Link fences, the channel gunboats / destroyers became Storm-Buoys and
// Abyssal Subs, and the torpedo / ace waves became Storm-Skiff squadrons (the same spline legs keep their
// medal-cache formations). Only three Torpedo-Bomber formations and one Carrier-Ace formation remain as legacy air
// (<= 10% of solo T0 spawns); the roster-exclusive share runs ~89%.
//
// Elastic-Invariant Surface-Safe X-Corridors (LOCKED CONTRACT):
//   - Open 'water' shipping channel strictly in x in [80, 190] px across ALL segments.
//     ALL surface:'sea' units (subs, buoys, gunboats, destroyers, Hydro-Carrier) spawn in xFracBps 3_400..6_600
//     and drift <= 12 px around that column (x in [91.8, 178.2] px).
//   - Steel sea-fortress rigs ('deck' solid land) on segments 0, 2, 4, 6 from y 24 to S8_RIG_END (1,184 px).
//     A `scroll_ground` unit is pinned at segment y = atTick + 360 px, so EVERY non-sea ground unit spawns on
//     segments 0, 2, 4, 6 at atTick <= 730 in xFracBps 1_400..1_800 or 8_200..8_600.
//   - Elastic transit segments (1, 3, 5) are strictly air-only (1 filler + 1 final each).
//   - 1 Elite Mini-Boss (Hydro-Carrier) on seg 6; Armored Zeppelin on seg 4 drops a Module crate
//     (10-sector Core cadence: S1/S4/S6/S8); Bomb Depot on the seg 2 starboard fortress rig (even sector).
import { SCROLL_BASE_FX, SCROLL_ELASTIC_MAX_FX, TERRAIN_TILE_FX } from '../../sim/constants';
import type { SectorDef } from '../types';

const S8_HP = 13_100; // 1.31x combat HP (exempt: supply caches, P-carriers, Armored Zeppelin, Elite Mini-Boss)

const CRUISER_TURRETS = [
  { offsetXFx: 0, offsetYFx: -12_032 },
  { offsetXFx: 0, offsetYFx: 10_496 },
] as const;

/**
 * Storm-Skiff launch runs from the trench beneath the Hydro-Carrier (x 118 / 152 px). Both start strictly below the
 * bottom edge (zero pop-in), rocket up the carrier's flanks and bank out through the top corners; weapons are live
 * from the first bank on.
 */
const SKIFF_LAUNCH_PATHS = [
  {
    id: 's8_skiff_launch_port',
    startXFx: 30_208,
    startYFx: 96_256,
    steps: [
      { angle1024: 736, durationTicks: 70, speedBps: 15_000 },
      { angle1024: 672, durationTicks: 40, fireActive: true, speedBps: 15_000 },
      { angle1024: 768, durationTicks: 50, fireActive: true, speedBps: 12_500 },
      { angle1024: 832, durationTicks: 60, fireActive: true, speedBps: 12_500 },
    ],
  },
  {
    id: 's8_skiff_launch_starboard',
    startXFx: 38_912,
    startYFx: 96_256,
    steps: [
      { angle1024: 800, durationTicks: 70, speedBps: 15_000 },
      { angle1024: 864, durationTicks: 40, fireActive: true, speedBps: 15_000 },
      { angle1024: 768, durationTicks: 50, fireActive: true, speedBps: 12_500 },
      { angle1024: 704, durationTicks: 60, fireActive: true, speedBps: 12_500 },
    ],
  },
] as const;

export const SECTOR_8: SectorDef = {
  id: 'sec_8_tempest_trench',
  index: 7,
  actIndex: 4,
  trackId: 'bgm_sector8',
  bossTrackId: 'bgm_boss_act',
  techTier: 4,
  bossId: 'boss_s8_storm_kraken',
  /** 10-sector locked stage boss HP multiplier -> 20,160 HP effective Refit boss HP (monotonic S1 -> S10). */
  bossHpMultBps: 7_200,
  clearNoHitBonusScore: 10,
  clearXpReward: 340,
  customFlightPaths: SKIFF_LAUNCH_PATHS,
  segments: [
    /* ---- seg0: Act 1 — Oil-Rig Outer Perimeter (840t) ---- */
    {
      kind: 'fixed_set_piece',
      index: 0,
      durationTicks: 840,
      scrollSpeedFx: SCROLL_BASE_FX,
      events: [
        // S8 signature opener (first 3 s): an Abyssal Sub breach pack crosses the open channel as wakes and sonar
        // pings (phase-offset submerged, breaching at ~t168), bracketed by a Storm-Buoy pair — pop one to arc the pack.
        { atTick: 27, enemyId: 'enemy_abyssal_sub', count: 3, spacingTicks: 20,
          xFracBps: 3_600, xStepBps: 1_400, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'sea_drift' },
        { atTick: 65, enemyId: 'enemy_storm_buoy', count: 2, spacingTicks: 24,
          xFracBps: 4_200, xStepBps: 1_600, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'sea_drift' },
        // Port rig: two Aegis projectors cover each other and the Arc-Link fence spanning their deck (65% DR).
        // Break a projector to stagger its relay partners 45t; snap the fence by killing either pylon.
        { atTick: 38, enemyId: 'enemy_aegis_rig_projector', count: 1, spacingTicks: 0,
          xFracBps: 1_400, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'scroll_ground' },
        { atTick: 61, enemyId: 'enemy_aegis_rig_projector', count: 1, spacingTicks: 0,
          xFracBps: 1_800, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'scroll_ground' },
        // First Arc-Link pair: a 76 px electric fence straddling the port rig on a slow `sine` descent.
        { atTick: 80, enemyId: 'enemy_arc_link_pylon', count: 2, spacingTicks: 0,
          xFracBps: 1_200, xStepBps: 2_800, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'sine' },
        { atTick: 111, enemyId: 'enemy_storm_skiff', count: 3, spacingTicks: 14,
          xFracBps: -1, xStepBps: -2_560, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 'pincer_left_to_right' },
        { atTick: 159, enemyId: 'enemy_fuel_depot', count: 1, spacingTicks: 0,
          xFracBps: 1_400, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 167, enemyId: 'enemy_storm_skiff', count: 3, spacingTicks: 14,
          xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 'dive_hook_left' },
        { atTick: 203, enemyId: 'enemy_squall_vortex_pod', count: 2, spacingTicks: 30,
          xFracBps: -1, xStepBps: -2_560, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 'sweep_right_wave' },
        { atTick: 214, enemyId: 'enemy_storm_skiff', count: 3, spacingTicks: 14,
          xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 'dive_hook_right' },
        { atTick: 283, enemyId: 'enemy_storm_skiff', count: 3, spacingTicks: 14,
          xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 'pincer_right_to_left' },
        // Storm-Buoy pair adrift in the channel ahead of the second gust.
        { atTick: 330, enemyId: 'enemy_storm_buoy', count: 2, spacingTicks: 42,
          xFracBps: 3_800, xStepBps: 2_800, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'sea_drift' },
        // Second Arc-Link pair while the squall gust pushes the lane starboard.
        { atTick: 375, enemyId: 'enemy_arc_link_pylon', count: 2, spacingTicks: 0,
          xFracBps: 2_600, xStepBps: 4_800, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'sine' },
        // Starboard rig: the same relay lesson, mirrored.
        { atTick: 388, enemyId: 'enemy_aegis_rig_projector', count: 1, spacingTicks: 0,
          xFracBps: 8_600, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'scroll_ground' },
        { atTick: 407, enemyId: 'enemy_aegis_rig_projector', count: 1, spacingTicks: 0,
          xFracBps: 8_200, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'scroll_ground' },
        { atTick: 427, enemyId: 'enemy_arc_link_pylon', count: 2, spacingTicks: 0,
          xFracBps: 6_000, xStepBps: 2_800, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'sine' },
        // Squadron 2: sweep wave (Squadron-Wipe -> medal cache).
        { atTick: 458, enemyId: 'enemy_storm_skiff', count: 3, spacingTicks: 14,
          xFracBps: -1, xStepBps: -2_048, entryOffsetFx: 0, hpScaleBps: S8_HP,
          path: 'spline', splineId: 'sweep_right_wave', formationId: 2, formationBonusDrop: 'medal_cache' },
        { atTick: 497, enemyId: 'enemy_storm_skiff', count: 3, spacingTicks: 14,
          xFracBps: -1, xStepBps: -2_560, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 'dive_hook_left' },
        { atTick: 535, enemyId: 'enemy_squall_vortex_pod', count: 2, spacingTicks: 30,
          xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 'sweep_left_wave' },
        { atTick: 556, enemyId: 'enemy_storm_skiff', count: 3, spacingTicks: 14,
          xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 's_curve_right' },
        { atTick: 605, enemyId: 'enemy_storm_skiff', count: 3, spacingTicks: 14,
          xFracBps: -1, xStepBps: -2_560, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 'pincer_left_to_right' },
        // Squadron 3: port sweep wave (Squadron-Wipe -> medal cache) — the act's one legacy Torpedo-Bomber formation.
        { atTick: 665, enemyId: 'enemy_torpedo_bomber', count: 3, spacingTicks: 22,
          xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S8_HP,
          path: 'spline', splineId: 'sweep_left_wave', formationId: 3, formationBonusDrop: 'medal_cache' },
        // Vortex pod on a top hairpin: a slow sine descent here would still be alive under the next transit's filler.
        { atTick: 732, enemyId: 'enemy_squall_vortex_pod', count: 1, spacingTicks: 0,
          xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 'uturn_right_high' },
        // Final skiff pass rides the short port gust into the trench and clears before the Squall Line filler.
        { atTick: 773, enemyId: 'enemy_storm_skiff', count: 3, spacingTicks: 14,
          xFracBps: -1, xStepBps: 1_024, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 'pincer_right_to_left' },
      ],
      hazardEvents: [
        // Opening squall (t = 1.4 s): the signature S8 gust lands on the sub breach — one second of warning, then
        // 2.5 s of starboard drift (<= 80 fx/t) while the pack's torpedo fans walk the channel.
        { atTick: 84, kind: 'wind', forceFx: 56, telegraphTicks: 54, durationTicks: 150, xFx: 0 },
        // Second telegraphed squall gust: one second of warning, three seconds of starboard drift (<= 80 fx/t).
        { atTick: 357, kind: 'wind', forceFx: 64, telegraphTicks: 60, durationTicks: 180, xFx: 0 },
      ],
    },

    /* ---- seg1: elastic transit I — Squall Line (1 filler + 1 final, air only) ---- */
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
                { atTick: 11, enemyId: 'enemy_storm_skiff', count: 3, spacingTicks: 10,
                  xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 'custom:0' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 11, enemyId: 'enemy_storm_skiff', count: 3, spacingTicks: 10,
                  xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 'custom:1' },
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
              // Trench launch pair (port): off the field inside ~220t, so the sub-wave never waits on a slow hull.
              { atTick: 11, enemyId: 'enemy_storm_skiff', count: 2, spacingTicks: 10,
                xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 'custom:0' },
              { atTick: 15, enemyId: 'enemy_storm_skiff', count: 4, spacingTicks: 10,
                xFracBps: -1, xStepBps: -2_560, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 'sweep_right_wave', formationId: 1, formationBonusDrop: 'medal_cache' },
              // Red Blimp #1 -> guaranteed Power pickup.
              { atTick: 53, enemyId: 'enemy_red_blimp', count: 1, spacingTicks: 0,
                xFracBps: 3_000, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
              { atTick: 50, enemyId: 'enemy_storm_skiff', count: 2, spacingTicks: 18,
                xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 'rear_climb_left', coopOnly: true },
            ],
          },
          {
            weight: 1,
            events: [
              // Trench launch pair (starboard).
              { atTick: 11, enemyId: 'enemy_storm_skiff', count: 2, spacingTicks: 10,
                xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 'custom:1' },
              { atTick: 15, enemyId: 'enemy_storm_skiff', count: 4, spacingTicks: 10,
                xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 'sweep_left_wave', formationId: 1, formationBonusDrop: 'medal_cache' },
              // Red Blimp #1 -> guaranteed Power pickup.
              { atTick: 53, enemyId: 'enemy_red_blimp', count: 1, spacingTicks: 0,
                xFracBps: 7_000, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
              { atTick: 50, enemyId: 'enemy_storm_skiff', count: 2, spacingTicks: 18,
                xFracBps: -1, xStepBps: -2_560, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 'rear_climb_right', coopOnly: true },
            ],
          },
        ],
      },
    },

    /* ---- seg2: Act 2a — The Storm Wall (810t) ---- */
    {
      kind: 'fixed_set_piece',
      index: 2,
      durationTicks: 810,
      scrollSpeedFx: SCROLL_BASE_FX,
      events: [
        { atTick: 15, enemyId: 'enemy_storm_skiff', count: 4, spacingTicks: 14,
          xFracBps: -1, xStepBps: 1_024, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 'rear_climb_left' },
        // Storm Wall Abyssal Sub breach pack: wakes and sonar pings on arrival, then a triple breach.
        { atTick: 43, enemyId: 'enemy_abyssal_sub', count: 3, spacingTicks: 26,
          xFracBps: 3_600, xStepBps: 1_400, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'sea_drift' },
        // Storm-Buoy pair adrift in the channel behind the sub breach pack.
        { atTick: 84, enemyId: 'enemy_storm_buoy', count: 2, spacingTicks: 32,
          xFracBps: 4_200, xStepBps: 1_600, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'sea_drift' },
        { atTick: 122, enemyId: 'enemy_bomb_depot', count: 1, spacingTicks: 0,
          xFracBps: 8_600, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 153, enemyId: 'enemy_squall_vortex_pod', count: 2, spacingTicks: 30,
          xFracBps: -1, xStepBps: -2_560, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 'sweep_right_wave' },
        { atTick: 163, enemyId: 'enemy_storm_skiff', count: 4, spacingTicks: 14,
          xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 'dive_hook_left' },
        { atTick: 233, enemyId: 'enemy_arc_link_pylon', count: 2, spacingTicks: 0,
          xFracBps: 2_600, xStepBps: 4_800, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'sine' },
        // Red Blimp #2 -> guaranteed Power pickup.
        { atTick: 301, enemyId: 'enemy_red_blimp', count: 1, spacingTicks: 0,
          xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
        // Chain-lightning setup: a buoy pair trailing the Abyssal Sub pack so slower buoys never get overtaken.
        { atTick: 331, enemyId: 'enemy_abyssal_sub', count: 2, spacingTicks: 30,
          xFracBps: 3_600, xStepBps: 2_800, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'sea_drift' },
        { atTick: 356, enemyId: 'enemy_storm_buoy', count: 2, spacingTicks: 24,
          xFracBps: 4_400, xStepBps: 1_200, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'sea_drift' },
        { atTick: 375, enemyId: 'enemy_fuel_depot', count: 1, spacingTicks: 0,
          xFracBps: 1_600, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 455, enemyId: 'enemy_squall_vortex_pod', count: 2, spacingTicks: 30,
          xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 'sweep_left_wave' },
        { atTick: 464, enemyId: 'enemy_storm_skiff', count: 4, spacingTicks: 14,
          xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 'pincer_right_to_left' },
        { atTick: 554, enemyId: 'enemy_sea_convoy', count: 1, spacingTicks: 0,
          xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'sea_drift' },
        // Squadron 1: dive-hook interceptor sweep (Squadron-Wipe -> medal cache).
        { atTick: 589, enemyId: 'enemy_storm_skiff', count: 3, spacingTicks: 14,
          xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S8_HP,
          path: 'spline', splineId: 'dive_hook_right', formationId: 1, formationBonusDrop: 'medal_cache' },
        // Second chain-lightning setup: buoys trailing a sub pair so slower buoys stay clear while in hop range.
        { atTick: 638, enemyId: 'enemy_abyssal_sub', count: 2, spacingTicks: 30,
          xFracBps: 3_600, xStepBps: 2_800, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'sea_drift' },
        { atTick: 663, enemyId: 'enemy_storm_buoy', count: 2, spacingTicks: 24,
          xFracBps: 4_400, xStepBps: 1_200, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'sea_drift' },
        // Final skiff climb rides the short port gust into the trench.
        { atTick: 699, enemyId: 'enemy_storm_skiff', count: 3, spacingTicks: 18,
          xFracBps: -1, xStepBps: 1_024, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 'rear_climb_left' },
      ],
      hazardEvents: [
        // Squall band: port drift, then starboard, then a short port gust before the trench.
        { atTick: 24, kind: 'wind', forceFx: -64, telegraphTicks: 60, durationTicks: 240, xFx: 0 },
        { atTick: 330, kind: 'wind', forceFx: 64, telegraphTicks: 60, durationTicks: 240, xFx: 0 },
        { atTick: 636, kind: 'wind', forceFx: -56, telegraphTicks: 48, durationTicks: 120, xFx: 0 },
        // Lightning columns (24 px lanes, 1 s warning, 15 t live) walk the screen edge each gust shoves you toward.
        { atTick: 233, kind: 'lightning_column', forceFx: 0, telegraphTicks: 60, durationTicks: 15,
          xFx: 3_584, halfWFx: 3_072, damageSub: 150 },
        { atTick: 466, kind: 'lightning_column', forceFx: 0, telegraphTicks: 60, durationTicks: 15,
          xFx: 65_536, halfWFx: 3_072, damageSub: 150 },
        { atTick: 550, kind: 'lightning_column', forceFx: 0, telegraphTicks: 60, durationTicks: 15,
          xFx: 65_536, halfWFx: 3_072, damageSub: 150 },
        { atTick: 711, kind: 'lightning_column', forceFx: 0, telegraphTicks: 60, durationTicks: 15,
          xFx: 3_584, halfWFx: 3_072, damageSub: 150 },
        // Vortex pull zones: starboard field under the first pod sweep, port field under the second.
        { atTick: 257, kind: 'vortex_field', forceFx: 48, telegraphTicks: 45, durationTicks: 300,
          xFx: 51_200, yFx: 51_200, radiusFx: 30_720 },
        { atTick: 450, kind: 'vortex_field', forceFx: 48, telegraphTicks: 45, durationTicks: 300,
          xFx: 17_920, yFx: 48_640, radiusFx: 30_720 },
      ],
    },

    /* ---- seg3: elastic transit II — Abyssal Trench Approach (1 filler + 1 final, air only) ---- */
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
                { atTick: 11, enemyId: 'enemy_storm_skiff', count: 3, spacingTicks: 10,
                  xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 'custom:0' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 11, enemyId: 'enemy_storm_skiff', count: 3, spacingTicks: 10,
                  xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 'custom:1' },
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
              // Trench launch pair (port).
              { atTick: 11, enemyId: 'enemy_storm_skiff', count: 2, spacingTicks: 10,
                xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 'custom:0' },
              { atTick: 15, enemyId: 'enemy_storm_skiff', count: 4, spacingTicks: 10,
                xFracBps: -1, xStepBps: -2_560, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 'pincer_left_to_right', formationId: 1, formationBonusDrop: 'medal_cache' },
              // Red Blimp #3 -> guaranteed Power pickup.
              { atTick: 53, enemyId: 'enemy_red_blimp', count: 1, spacingTicks: 0,
                xFracBps: 3_000, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
              { atTick: 50, enemyId: 'enemy_storm_skiff', count: 2, spacingTicks: 18,
                xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 'flank_entry_right', coopOnly: true },
            ],
          },
          {
            weight: 1,
            events: [
              // Trench launch pair (starboard).
              { atTick: 11, enemyId: 'enemy_storm_skiff', count: 2, spacingTicks: 10,
                xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 'custom:1' },
              { atTick: 15, enemyId: 'enemy_storm_skiff', count: 4, spacingTicks: 10,
                xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 'pincer_right_to_left', formationId: 1, formationBonusDrop: 'medal_cache' },
              // Red Blimp #3 -> guaranteed Power pickup.
              { atTick: 53, enemyId: 'enemy_red_blimp', count: 1, spacingTicks: 0,
                xFracBps: 7_000, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
              { atTick: 50, enemyId: 'enemy_storm_skiff', count: 2, spacingTicks: 18,
                xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 'flank_entry_left', coopOnly: true },
            ],
          },
        ],
      },
    },

    /* ---- seg4: Act 2b — The Abyssal Trench / Storm Wall Core (870t) ---- */
    {
      kind: 'fixed_set_piece',
      index: 4,
      durationTicks: 870,
      scrollSpeedFx: SCROLL_BASE_FX,
      events: [
        { atTick: 15, enemyId: 'enemy_storm_skiff', count: 3, spacingTicks: 14,
          xFracBps: -1, xStepBps: 1_024, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 'rear_climb_right' },
        { atTick: 48, enemyId: 'enemy_abyssal_sub', count: 3, spacingTicks: 26,
          xFracBps: 3_600, xStepBps: 1_400, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'sea_drift' },
        { atTick: 79, enemyId: 'enemy_storm_buoy', count: 2, spacingTicks: 30,
          xFracBps: 4_000, xStepBps: 2_000, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'sea_drift' },
        { atTick: 109, enemyId: 'enemy_squall_vortex_pod', count: 2, spacingTicks: 30,
          xFracBps: -1, xStepBps: -2_560, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 'sweep_right_wave' },
        { atTick: 139, enemyId: 'enemy_destructible_hangar', count: 1, spacingTicks: 0,
          xFracBps: 8_600, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'scroll_ground' },
        // Armored Zeppelin -> guaranteed Module crate (10-sector Core cadence: S1/S4/S6/S8; exempt).
        { atTick: 145, enemyId: 'enemy_retrofit_zeppelin', count: 1, spacingTicks: 0,
          xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 6_144, hpScaleBps: 10_000, path: 'hover_then_leave',
          guaranteedDrop: 'retrofit_crate' },
        { atTick: 211, enemyId: 'enemy_storm_skiff', count: 3, spacingTicks: 14,
          xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 'dive_hook_left' },
        { atTick: 247, enemyId: 'enemy_arc_link_pylon', count: 2, spacingTicks: 0,
          xFracBps: 2_600, xStepBps: 4_800, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'sine' },
        // Trench flagship: Heavy Cruiser with 2 linked turrets under the first vortex.
        { atTick: 284, enemyId: 'enemy_heavy_cruiser', count: 1, spacingTicks: 0,
          xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'sea_drift',
          linkedTurrets: CRUISER_TURRETS },
        // Chain-lightning setup: a buoy pair beside the flagship. Pop one to arc 9,600 into the hull.
        { atTick: 320, enemyId: 'enemy_storm_buoy', count: 2, spacingTicks: 24,
          xFracBps: 4_000, xStepBps: 2_000, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'sea_drift' },
        // Squadron 1: S-curve fighter sweep (Squadron-Wipe -> medal cache) — the stage's one legacy Carrier-Ace formation.
        { atTick: 356, enemyId: 'enemy_carrier_ace', count: 4, spacingTicks: 20,
          xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S8_HP,
          path: 'spline', splineId: 's_curve_right', formationId: 1, formationBonusDrop: 'medal_cache' },
        { atTick: 406, enemyId: 'enemy_fuel_depot', count: 1, spacingTicks: 0,
          xFracBps: 8_400, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 444, enemyId: 'enemy_storm_skiff', count: 3, spacingTicks: 14,
          xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 'pincer_dive_right' },
        // Second chain-lightning setup: a buoy pair trailing a sub pair so slower buoys stay clear while in hop range.
        { atTick: 501, enemyId: 'enemy_abyssal_sub', count: 2, spacingTicks: 30,
          xFracBps: 3_600, xStepBps: 2_800, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'sea_drift' },
        { atTick: 526, enemyId: 'enemy_storm_buoy', count: 2, spacingTicks: 24,
          xFracBps: 4_400, xStepBps: 1_200, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'sea_drift' },
        { atTick: 568, enemyId: 'enemy_squall_vortex_pod', count: 2, spacingTicks: 30,
          xFracBps: -1, xStepBps: -2_560, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 'sweep_right_wave' },
        { atTick: 577, enemyId: 'enemy_storm_skiff', count: 3, spacingTicks: 14,
          xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 'uturn_center_left' },
        // Squadron 2: dive-hook interceptors (Squadron-Wipe -> medal cache).
        { atTick: 641, enemyId: 'enemy_storm_skiff', count: 3, spacingTicks: 14,
          xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S8_HP,
          path: 'spline', splineId: 'dive_hook_right', formationId: 2, formationBonusDrop: 'medal_cache' },
        { atTick: 713, enemyId: 'enemy_arc_link_pylon', count: 2, spacingTicks: 0,
          xFracBps: 2_600, xStepBps: 4_800, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'sine' },
        { atTick: 725, enemyId: 'enemy_torpedo_bomber', count: 3, spacingTicks: 24,
          xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 'flank_entry_left' },
        { atTick: 786, enemyId: 'enemy_storm_skiff', count: 3, spacingTicks: 16,
          xFracBps: -1, xStepBps: 1_024, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 'carrier_launch_right' },
      ],
      hazardEvents: [
        // Storm Wall core: the widest swings of the sector, ending in a gust that runs straight off the segment.
        { atTick: 28, kind: 'wind', forceFx: 80, telegraphTicks: 60, durationTicks: 240, xFx: 0 },
        { atTick: 328, kind: 'wind', forceFx: -80, telegraphTicks: 60, durationTicks: 240, xFx: 0 },
        { atTick: 628, kind: 'wind', forceFx: 72, telegraphTicks: 60, durationTicks: 180, xFx: 0 },
        // Lightning columns strike the edge each gust is shoving the lane toward (1 s warning, 15 t live).
        { atTick: 169, kind: 'lightning_column', forceFx: 0, telegraphTicks: 60, durationTicks: 15,
          xFx: 65_536, halfWFx: 3_072, damageSub: 150 },
        { atTick: 423, kind: 'lightning_column', forceFx: 0, telegraphTicks: 60, durationTicks: 15,
          xFx: 3_584, halfWFx: 3_072, damageSub: 150 },
        { atTick: 483, kind: 'lightning_column', forceFx: 0, telegraphTicks: 60, durationTicks: 15,
          xFx: 3_584, halfWFx: 3_072, damageSub: 150 },
        { atTick: 716, kind: 'lightning_column', forceFx: 0, telegraphTicks: 60, durationTicks: 15,
          xFx: 65_536, halfWFx: 3_072, damageSub: 150 },
        // Vortex pull zones under the flagship and the pod sweeps.
        { atTick: 229, kind: 'vortex_field', forceFx: 56, telegraphTicks: 45, durationTicks: 360,
          xFx: 34_560, yFx: 53_760, radiusFx: 38_400 },
        { atTick: 510, kind: 'vortex_field', forceFx: 56, telegraphTicks: 45, durationTicks: 300,
          xFx: 34_560, yFx: 46_080, radiusFx: 38_400 },
        { atTick: 640, kind: 'vortex_field', forceFx: 48, telegraphTicks: 45, durationTicks: 180,
          xFx: 51_200, yFx: 56_320, radiusFx: 30_720 },
      ],
    },

    /* ---- seg5: elastic transit III — Eyewall Crossing into the Calm (1 filler + 1 final, air only) ---- */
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
                { atTick: 11, enemyId: 'enemy_storm_skiff', count: 3, spacingTicks: 10,
                  xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 'custom:0' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 11, enemyId: 'enemy_storm_skiff', count: 3, spacingTicks: 10,
                  xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 'custom:1' },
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
              // Trench launch pair (port).
              { atTick: 11, enemyId: 'enemy_storm_skiff', count: 2, spacingTicks: 10,
                xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 'custom:0' },
              { atTick: 15, enemyId: 'enemy_storm_skiff', count: 4, spacingTicks: 10,
                xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 'uturn_left_high', formationId: 1, formationBonusDrop: 'medal_cache' },
              // Red Blimp #4 -> guaranteed Power pickup before the Eye.
              { atTick: 53, enemyId: 'enemy_red_blimp', count: 1, spacingTicks: 0,
                xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
              { atTick: 50, enemyId: 'enemy_storm_skiff', count: 2, spacingTicks: 18,
                xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 'dive_hook_right', coopOnly: true },
            ],
          },
          {
            weight: 1,
            events: [
              // Trench launch pair (starboard).
              { atTick: 11, enemyId: 'enemy_storm_skiff', count: 2, spacingTicks: 10,
                xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 'custom:1' },
              { atTick: 15, enemyId: 'enemy_storm_skiff', count: 4, spacingTicks: 10,
                xFracBps: -1, xStepBps: -2_560, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 'uturn_right_high', formationId: 1, formationBonusDrop: 'medal_cache' },
              // Red Blimp #4 -> guaranteed Power pickup before the Eye.
              { atTick: 53, enemyId: 'enemy_red_blimp', count: 1, spacingTicks: 0,
                xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
              { atTick: 50, enemyId: 'enemy_storm_skiff', count: 2, spacingTicks: 18,
                xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 'dive_hook_left', coopOnly: true },
            ],
          },
        ],
      },
    },

    /* ---- seg6: Act 3 — The Dead-Calm Eye & Hydro-Carrier (780t, breather tail) ---- */
    {
      kind: 'fixed_set_piece',
      index: 6,
      durationTicks: 780,
      scrollSpeedFx: SCROLL_BASE_FX,
      isBreatherTail: true,
      events: [
        // Dead calm: nothing flies. Abyssal Subs stalk the glassy channel as wakes and sonar pings, breaching
        // one by one ahead of the carrier.
        { atTick: 27, enemyId: 'enemy_abyssal_sub', count: 1, spacingTicks: 0,
          xFracBps: 4_400, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'sea_drift' },
        { atTick: 48, enemyId: 'enemy_abyssal_sub', count: 1, spacingTicks: 0,
          xFracBps: 5_600, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'sea_drift' },
        { atTick: 82, enemyId: 'enemy_abyssal_sub', count: 1, spacingTicks: 0,
          xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'sea_drift' },
        { atTick: 115, enemyId: 'enemy_abyssal_sub', count: 1, spacingTicks: 0,
          xFracBps: 3_800, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'sea_drift' },
        { atTick: 140, enemyId: 'enemy_fuel_depot', count: 1, spacingTicks: 0,
          xFracBps: 8_400, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        // S8 Elite Mini-Boss: the Hydro-Carrier breaches at t=158 (330,000 HP, ~2.9s analytic par TTK), brakes
        // mid-screen for 390t and dives at age 150 / re-surfaces at age 360 (60t ripple / 90t submerged / 60t sonar)
        // — sturdy enough for a mid-skill pilot to see that first full dive lap and the age-360 re-surface squadron.
        { atTick: 158, enemyId: 'enemy_hydro_carrier', count: 1, spacingTicks: 0,
          xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000,
          path: 'sea_drift', isMiniBoss: true, guaranteedDrop: 'medal_cache' },
        // Squadron 1 launches from the trench off both carrier flanks while it is surfaced (carrier age 30 / 44).
        { atTick: 188, enemyId: 'enemy_storm_skiff', count: 3, spacingTicks: 14,
          xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 'custom:0',
          formationId: 1, formationBonusDrop: 'medal_cache' },
        { atTick: 202, enemyId: 'enemy_storm_skiff', count: 3, spacingTicks: 14,
          xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 'custom:1',
          formationId: 1, formationBonusDrop: 'medal_cache' },
        // The carrier dives (age 150): charged buoys and a lone sub surface in its wake (lure the arc into the hull).
        { atTick: 308, enemyId: 'enemy_storm_buoy', count: 2, spacingTicks: 0,
          xFracBps: 3_800, xStepBps: 2_800, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'sea_drift' },
        { atTick: 378, enemyId: 'enemy_abyssal_sub', count: 1, spacingTicks: 0,
          xFracBps: 6_600, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'sea_drift' },
        { atTick: 448, enemyId: 'enemy_storm_buoy', count: 1, spacingTicks: 0,
          xFracBps: 3_800, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'sea_drift' },
        // Squadron 2 launches on the re-surface (carrier age 360 / 374) as the eyewall starts to telegraph.
        { atTick: 518, enemyId: 'enemy_storm_skiff', count: 3, spacingTicks: 14,
          xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 'custom:0',
          formationId: 2, formationBonusDrop: 'medal_cache' },
        { atTick: 532, enemyId: 'enemy_storm_skiff', count: 3, spacingTicks: 14,
          xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 'custom:1',
          formationId: 2, formationBonusDrop: 'medal_cache' },
        { atTick: 557, enemyId: 'enemy_storm_buoy', count: 2, spacingTicks: 30,
          xFracBps: 4_000, xStepBps: 2_000, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'sea_drift' },
        { atTick: 585, enemyId: 'enemy_squall_vortex_pod', count: 1, spacingTicks: 0,
          xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 'sweep_left_wave' },
        // The outer eyewall roars back: pincer skiffs and a fresh Arc-Link pair lead the storm fleet in.
        { atTick: 594, enemyId: 'enemy_storm_skiff', count: 3, spacingTicks: 14,
          xFracBps: -1, xStepBps: -2_560, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'spline', splineId: 'pincer_left_to_right' },
        { atTick: 631, enemyId: 'enemy_arc_link_pylon', count: 2, spacingTicks: 0,
          xFracBps: 2_600, xStepBps: 4_800, entryOffsetFx: 0, hpScaleBps: S8_HP, path: 'sine' },
        // Squadron 3: dive-hook bombers (Squadron-Wipe -> medal cache).
        { atTick: 669, enemyId: 'enemy_torpedo_bomber', count: 3, spacingTicks: 18,
          xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S8_HP,
          path: 'spline', splineId: 'dive_hook_left', formationId: 3, formationBonusDrop: 'medal_cache' },
      ],
      hazardEvents: [
        // Dead calm until the eyewall returns: no wind for the first 487t, then two hard gusts — each answered by
        // a lightning strike on the edge it shoves the lane toward — roaring into the boss.
        { atTick: 487, kind: 'wind', forceFx: -80, telegraphTicks: 48, durationTicks: 130, xFx: 0 },
        { atTick: 557, kind: 'lightning_column', forceFx: 0, telegraphTicks: 60, durationTicks: 15,
          xFx: 3_584, halfWFx: 3_072, damageSub: 150 },
        { atTick: 665, kind: 'wind', forceFx: 80, telegraphTicks: 48, durationTicks: 65, xFx: 0 },
        { atTick: 701, kind: 'lightning_column', forceFx: 0, telegraphTicks: 60, durationTicks: 15,
          xFx: 65_536, halfWFx: 3_072, damageSub: 150 },
      ],
    },

    /* ---- seg7: Boss Warning -> Tempest Maw ---- */
    {
      kind: 'boss',
      index: 7,
      bossId: 'boss_s8_storm_kraken',
      entryTicks: 120,
    },
  ],
};
