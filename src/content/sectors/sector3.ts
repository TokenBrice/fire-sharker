// Fire Sharker v0.6 — Sector 3 "Foundry Rail Corridor" stage script (Act II, 0.8x HP).
//
// Elastic-Invariant Surface-Safe X-Corridors (LOCKED CONTRACT):
//   - Dual side 'slag' troughs strictly at x in [0, 34] and [236, 270] px.
//   - 3 vertical steel 'rail' tracks at x = 68, 135, 202 px (xFracBps = 2_519, 5_000, 7_481).
//   - ALL path:'rail' units spawn strictly at x in {68, 135, 202} px.
//   - ALL non-rail 'land' units (crawlers, fuel depots, siege landships, destructible hangars) spawn strictly in
//     x in [44, 226] px (xFracBps 1_700..8_300) with moveSpeedFx: 0 hulls never drifting into the slag.
//   - Fixed total (D-082 Wave 3B): 810 + 810 + 840 + 780 = 3_240t (54.0s).
//   - 1 Elite Mini-Boss on seg 4 (Foundry Siege Locomotive, isMiniBoss: true, <= 12s par TTK, atTick 460).
//   - 4 stage P drops (+ 1 Boss Ph2 Recovery Blimp = 5 P total).
//
// Wave 3A Toaplan Level Engine overhaul:
//   - Foundry interceptors fly built-in piecewise splines (`BUILTIN_FLIGHT_PATHS`) in tight 12..16t trains:
//     wave sweeps, S-curves, dive hooks, pincers, flank entries and rear-climb ambushes.
//   - Slag minelayers skim low sweep arcs (`sweep_right_low` / `sweep_left_low`) and flat carrier-launch
//     patrols, sowing stationary mines along their fire-gated legs.
//   - Squadron-Wipe Bonuses: 6 signature squadrons (formationId 1..6, all `medal_cache` — never `power`),
//     including the Seg 4 split port+starboard mirror dive-hook pincer (#3).
//   - Heavy set pieces: 2 twin-turret heavy landships on the dry foundry banks (Seg 2 convoy & Seg 6 approach),
//     2 destructible hangars (Seg 0 engine shed & Seg 4 forge shed) and 1 super bomber sweeping the Seg 6
//     fortress skyline.
import { SCROLL_BASE_FX, SCROLL_ELASTIC_MAX_FX, TERRAIN_TILE_FX } from '../../sim/constants';
import { BGM_BOSS_SECTOR, type SectorDef } from '../types';

const RAIL_LEFT_BPS = 2_519;   // 68.01 px
const RAIL_CENTER_BPS = 5_000; // 135.00 px
const RAIL_RIGHT_BPS = 7_481;  // 201.98 px
const S3_HP = 8_000;           // 0.8x combat HP (exempt: supply caches, P-carriers, Armored Zeppelin)

/** Rear/front barbette sockets of `enemy_heavy_landship` (v0.8 R1: `V8_UNIT_RIGS` linkedSockets (0,-15) / (0,11) px). */
const LANDSHIP_TURRETS = [
  { offsetXFx: 0, offsetYFx: -3_840 },
  { offsetXFx: 0, offsetYFx: 2_816 },
] as const;

export const SECTOR_3: SectorDef = {
  id: 'sec_3_foundry_rail',
  index: 2,
  actIndex: 2,
  trackId: 'bgm_sector3',
  bossTrackId: BGM_BOSS_SECTOR,
  techTier: 2,
  bossId: 'boss_s3_rail_fortress',
  /** v0.7 §2.4 locked stage boss HP multiplier → 13,104 HP effective Refit boss HP (monotonic S1 → S6). */
  bossHpMultBps: 9_100,
  clearNoHitBonusScore: 10,
  clearXpReward: 180,
  segments: [
    /* ---- seg0: Foundry Yard Entry (810t) ---- */
    {
      kind: 'fixed_set_piece',
      index: 0,
      durationTicks: 810,
      scrollSpeedFx: SCROLL_BASE_FX,
      events: [
        { atTick: 45, enemyId: 'enemy_rail_locomotive', count: 1, spacingTicks: 0,
          xFracBps: RAIL_LEFT_BPS, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S3_HP, path: 'rail' },
        { atTick: 90, enemyId: 'enemy_rail_flak_car', count: 1, spacingTicks: 0,
          xFracBps: RAIL_LEFT_BPS, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S3_HP, path: 'rail' },
        { atTick: 135, enemyId: 'enemy_rail_cannon_car', count: 1, spacingTicks: 0,
          xFracBps: RAIL_LEFT_BPS, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S3_HP, path: 'rail' },
        // Yard Patrol: left-edge wave sweep in a 14t train (Squadron-Wipe #1).
        { atTick: 140, enemyId: 'enemy_foundry_interceptor', count: 4, spacingTicks: 14,
          xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S3_HP,
          path: 'spline', splineId: 'sweep_right_wave', formationId: 1, formationBonusDrop: 'medal_cache' },
        { atTick: 180, enemyId: 'enemy_foundry_interceptor', count: 2, spacingTicks: 30,
          xFracBps: -1, xStepBps: -2_560, entryOffsetFx: 0, hpScaleBps: S3_HP,
          path: 'spline', splineId: 'pincer_dive_left', coopOnly: true },
        { atTick: 240, enemyId: 'enemy_heavy_crawler', count: 1, spacingTicks: 0,
          xFracBps: 6_400, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S3_HP, path: 'scroll_ground' },
        { atTick: 280, enemyId: 'enemy_fuel_depot', count: 1, spacingTicks: 0,
          xFracBps: 3_700, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        // Foundry engine shed: destructible hangar on the dry west bank (hull centre x = 59.4 px).
        { atTick: 330, enemyId: 'enemy_destructible_hangar', count: 1, spacingTicks: 0,
          xFracBps: 2_200, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S3_HP, path: 'scroll_ground' },
        // Red Blimp #1 -> guaranteed Power pickup.
        { atTick: 340, enemyId: 'enemy_red_blimp', count: 1, spacingTicks: 0,
          xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
        // Slag Skimmers: minelayers drop into a low sweep, sowing mines along the fire-gated legs.
        { atTick: 400, enemyId: 'enemy_slag_minelayer', count: 2, spacingTicks: 18,
          xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S3_HP, path: 'spline', splineId: 'sweep_right_low' },
        { atTick: 440, enemyId: 'enemy_foundry_interceptor', count: 5, spacingTicks: 12,
          xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S3_HP, path: 'spline', splineId: 'pincer_dive_right' },
        { atTick: 500, enemyId: 'enemy_rail_flak_car', count: 1, spacingTicks: 0,
          xFracBps: RAIL_RIGHT_BPS, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S3_HP, path: 'rail' },
        { atTick: 545, enemyId: 'enemy_rail_cannon_car', count: 1, spacingTicks: 0,
          xFracBps: RAIL_RIGHT_BPS, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S3_HP, path: 'rail' },
        { atTick: 590, enemyId: 'enemy_foundry_interceptor', count: 4, spacingTicks: 16,
          xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S3_HP, path: 'spline', splineId: 's_curve_left' },
        { atTick: 640, enemyId: 'enemy_foundry_interceptor', count: 4, spacingTicks: 12,
          xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S3_HP, path: 'spline', splineId: 'dive_hook_left' },
        { atTick: 660, enemyId: 'enemy_heavy_crawler', count: 2, spacingTicks: 75,
          xFracBps: 3_700, xStepBps: 2_600, entryOffsetFx: 0, hpScaleBps: S3_HP, path: 'scroll_ground' },
        // Slag Skimmers: minelayers run a flat carrier-style patrol across the troughs.
        { atTick: 700, enemyId: 'enemy_slag_minelayer', count: 2, spacingTicks: 50,
          xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S3_HP, path: 'spline', splineId: 'carrier_launch_left' },
        { atTick: 760, enemyId: 'enemy_rail_locomotive', count: 1, spacingTicks: 0,
          xFracBps: RAIL_CENTER_BPS, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S3_HP, path: 'rail' },
        { atTick: 790, enemyId: 'enemy_rail_flak_car', count: 1, spacingTicks: 0,
          xFracBps: RAIL_CENTER_BPS, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S3_HP, path: 'rail' },
      ],
    },

    /* ---- seg1: elastic transit I (1 filler + 1 final, air only) ---- */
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
                { atTick: 10, enemyId: 'enemy_foundry_interceptor', count: 4, spacingTicks: 14,
                  xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S3_HP, path: 'spline', splineId: 'sweep_right_wave' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 24, enemyId: 'enemy_slag_minelayer', count: 1, spacingTicks: 0,
                  xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S3_HP, path: 'spline', splineId: 'sweep_left_low' },
                { atTick: 10, enemyId: 'enemy_foundry_interceptor', count: 3, spacingTicks: 14,
                  xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S3_HP, path: 'spline', splineId: 'pincer_dive_right' },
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
              { atTick: 10, enemyId: 'enemy_foundry_interceptor', count: 3, spacingTicks: 16,
                xFracBps: -1, xStepBps: -2_048, entryOffsetFx: 0, hpScaleBps: S3_HP, path: 'spline', splineId: 'flank_entry_left' },
              { atTick: 50, enemyId: 'enemy_foundry_interceptor', count: 2, spacingTicks: 35,
                xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S3_HP,
                path: 'spline', splineId: 'rear_climb_right', coopOnly: true },
            ],
          },
          {
            weight: 1,
            events: [
              { atTick: 53, enemyId: 'enemy_red_blimp', count: 1, spacingTicks: 0,
                xFracBps: 7_000, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
              { atTick: 24, enemyId: 'enemy_slag_minelayer', count: 1, spacingTicks: 0,
                xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S3_HP, path: 'spline', splineId: 'sweep_right_low' },
              { atTick: 10, enemyId: 'enemy_foundry_interceptor', count: 3, spacingTicks: 14,
                xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S3_HP, path: 'spline', splineId: 'sweep_right_wave' },
              { atTick: 45, enemyId: 'enemy_slag_minelayer', count: 1, spacingTicks: 0,
                xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S3_HP,
                path: 'spline', splineId: 'sweep_left_low', minThreatRank: 1 },
              { atTick: 65, enemyId: 'enemy_foundry_interceptor', count: 2, spacingTicks: 35,
                xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S3_HP,
                path: 'spline', splineId: 'flank_entry_right', coopOnly: true },
            ],
          },
        ],
      },
    },

    /* ---- seg2: Triple-Track Rail Convoy (810t) ---- */
    {
      kind: 'fixed_set_piece',
      index: 2,
      durationTicks: 810,
      scrollSpeedFx: SCROLL_BASE_FX,
      events: [
        // Armored Supply Locomotive on center track -> Medal Cache (exempt from HP scale).
        { atTick: 45, enemyId: 'enemy_rail_locomotive', count: 1, spacingTicks: 0,
          xFracBps: RAIL_CENTER_BPS, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000,
          path: 'rail', guaranteedDrop: 'medal_cache' },
        { atTick: 90, enemyId: 'enemy_rail_flak_car', count: 1, spacingTicks: 0,
          xFracBps: RAIL_CENTER_BPS, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S3_HP, path: 'rail' },
        { atTick: 135, enemyId: 'enemy_rail_cannon_car', count: 1, spacingTicks: 0,
          xFracBps: RAIL_CENTER_BPS, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S3_HP, path: 'rail' },
        // Crawlers & depots strictly in [44, 226] px (1_700..8_300).
        { atTick: 170, enemyId: 'enemy_heavy_crawler', count: 1, spacingTicks: 0,
          xFracBps: 3_700, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S3_HP, path: 'scroll_ground' },
        { atTick: 220, enemyId: 'enemy_fuel_depot', count: 2, spacingTicks: 60,
          xFracBps: 2_000, xStepBps: 6_000, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        // Convoy escort set piece: twin-tread siege landship with two socket-exact barbette turrets on the
        // dry west bank (hull centre x = 59.4 px, clear of the west slag trough).
        { atTick: 290, enemyId: 'enemy_heavy_landship', count: 1, spacingTicks: 0,
          xFracBps: 2_200, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S3_HP, path: 'scroll_ground',
          linkedTurrets: LANDSHIP_TURRETS },
        { atTick: 300, enemyId: 'enemy_slag_minelayer', count: 2, spacingTicks: 50,
          xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S3_HP, path: 'spline', splineId: 'sweep_right_low' },
        // Convoy Raiders: port-entry curling dive in a 12t train (Squadron-Wipe #2).
        { atTick: 340, enemyId: 'enemy_foundry_interceptor', count: 5, spacingTicks: 12,
          xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S3_HP,
          path: 'spline', splineId: 'pincer_dive_left', formationId: 2, formationBonusDrop: 'medal_cache' },
        { atTick: 390, enemyId: 'enemy_heavy_crawler', count: 1, spacingTicks: 0,
          xFracBps: 6_300, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S3_HP, path: 'scroll_ground' },
        // Fuel Depot (supply exempt; v0.6: Bomb Depots only in Sectors 2, 4, 6).
        { atTick: 440, enemyId: 'enemy_fuel_depot', count: 1, spacingTicks: 0,
          xFracBps: 3_700, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 490, enemyId: 'enemy_rail_locomotive', count: 1, spacingTicks: 0,
          xFracBps: RAIL_LEFT_BPS, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S3_HP, path: 'rail' },
        { atTick: 530, enemyId: 'enemy_rail_cannon_car', count: 1, spacingTicks: 0,
          xFracBps: RAIL_RIGHT_BPS, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S3_HP, path: 'rail' },
        { atTick: 580, enemyId: 'enemy_foundry_interceptor', count: 4, spacingTicks: 14,
          xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S3_HP, path: 'spline', splineId: 'sweep_left_wave' },
        { atTick: 640, enemyId: 'enemy_foundry_interceptor', count: 2, spacingTicks: 25,
          xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S3_HP,
          path: 'spline', splineId: 'uturn_center_left', minThreatRank: 1 },
        { atTick: 650, enemyId: 'enemy_heavy_crawler', count: 2, spacingTicks: 75,
          xFracBps: 3_700, xStepBps: 2_600, entryOffsetFx: 0, hpScaleBps: S3_HP, path: 'scroll_ground' },
        { atTick: 690, enemyId: 'enemy_rail_flak_car', count: 2, spacingTicks: 50,
          xFracBps: RAIL_LEFT_BPS, xStepBps: 4_962, entryOffsetFx: 0, hpScaleBps: S3_HP, path: 'rail' },
      ],
    },

    /* ---- seg3: elastic transit II (1 filler + 1 final, air only) ---- */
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
                // Forge Rearguard: rear-climb ambush in a 14t train (Squadron-Wipe #4).
                { atTick: 13, enemyId: 'enemy_foundry_interceptor', count: 5, spacingTicks: 14,
                  xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S3_HP,
                  path: 'spline', splineId: 'rear_climb_right', formationId: 4, formationBonusDrop: 'medal_cache' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 24, enemyId: 'enemy_slag_minelayer', count: 2, spacingTicks: 40,
                  xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S3_HP, path: 'spline', splineId: 'sweep_right_low' },
                { atTick: 10, enemyId: 'enemy_foundry_interceptor', count: 2, spacingTicks: 16,
                  xFracBps: -1, xStepBps: -2_560, entryOffsetFx: 0, hpScaleBps: S3_HP, path: 'spline', splineId: 'pincer_dive_left' },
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
                xFracBps: 3_000, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
              { atTick: 24, enemyId: 'enemy_slag_minelayer', count: 1, spacingTicks: 0,
                xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S3_HP, path: 'spline', splineId: 'sweep_right_low' },
              { atTick: 13, enemyId: 'enemy_foundry_interceptor', count: 3, spacingTicks: 14,
                xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S3_HP, path: 'spline', splineId: 's_curve_left' },
              { atTick: 50, enemyId: 'enemy_foundry_interceptor', count: 2, spacingTicks: 25,
                xFracBps: -1, xStepBps: -2_560, entryOffsetFx: 0, hpScaleBps: S3_HP,
                path: 'spline', splineId: 'flank_entry_left', minThreatRank: 1 },
              { atTick: 65, enemyId: 'enemy_foundry_interceptor', count: 2, spacingTicks: 35,
                xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S3_HP,
                path: 'spline', splineId: 'rear_climb_left', coopOnly: true },
            ],
          },
          {
            weight: 1,
            events: [
              { atTick: 53, enemyId: 'enemy_red_blimp', count: 1, spacingTicks: 0,
                xFracBps: 7_000, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
              { atTick: 10, enemyId: 'enemy_foundry_interceptor', count: 4, spacingTicks: 14,
                xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S3_HP, path: 'spline', splineId: 'sweep_right_wave' },
              { atTick: 45, enemyId: 'enemy_slag_minelayer', count: 1, spacingTicks: 0,
                xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S3_HP,
                path: 'spline', splineId: 'sweep_left_low', minThreatRank: 1 },
              { atTick: 70, enemyId: 'enemy_foundry_interceptor', count: 2, spacingTicks: 35,
                xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S3_HP,
                path: 'spline', splineId: 'flank_entry_right', coopOnly: true },
            ],
          },
        ],
      },
    },

    /* ---- seg4: Slag-Forge Depot & Siege Locomotive Mini-Boss (840t) ---- */
    {
      kind: 'fixed_set_piece',
      index: 4,
      durationTicks: 840,
      scrollSpeedFx: SCROLL_BASE_FX,
      events: [
        { atTick: 45, enemyId: 'enemy_rail_locomotive', count: 1, spacingTicks: 0,
          xFracBps: RAIL_RIGHT_BPS, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S3_HP,
          path: 'rail', guaranteedDrop: 'medal_cache' },
        { atTick: 90, enemyId: 'enemy_rail_flak_car', count: 1, spacingTicks: 0,
          xFracBps: RAIL_RIGHT_BPS, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S3_HP, path: 'rail' },
        { atTick: 130, enemyId: 'enemy_heavy_crawler', count: 2, spacingTicks: 80,
          xFracBps: 3_700, xStepBps: 2_600, entryOffsetFx: 0, hpScaleBps: S3_HP, path: 'scroll_ground' },
        // Forge shed: destructible hangar on the dry east bank (hull centre x = 202.5 px).
        { atTick: 200, enemyId: 'enemy_destructible_hangar', count: 1, spacingTicks: 0,
          xFracBps: 7_500, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S3_HP, path: 'scroll_ground' },
        // Armored Zeppelin -> medal cache (v0.9 g1: Module crates fly in S2 / S4 / S6 only; exempt from HP scale).
        { atTick: 200, enemyId: 'enemy_retrofit_zeppelin', count: 1, spacingTicks: 0,
          xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 6_144, hpScaleBps: 10_000, path: 'hover_then_leave',
          guaranteedDrop: 'medal_cache' },
        // Forge Raiders: starboard-entry curling dive in a 12t train (Squadron-Wipe #5).
        { atTick: 240, enemyId: 'enemy_foundry_interceptor', count: 5, spacingTicks: 12,
          xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S3_HP,
          path: 'spline', splineId: 'pincer_dive_right', formationId: 5, formationBonusDrop: 'medal_cache' },
        { atTick: 300, enemyId: 'enemy_rail_locomotive', count: 1, spacingTicks: 0,
          xFracBps: RAIL_LEFT_BPS, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S3_HP, path: 'rail' },
        { atTick: 340, enemyId: 'enemy_rail_cannon_car', count: 1, spacingTicks: 0,
          xFracBps: RAIL_LEFT_BPS, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S3_HP, path: 'rail' },
        { atTick: 375, enemyId: 'enemy_fuel_depot', count: 1, spacingTicks: 0,
          xFracBps: 6_300, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 405, enemyId: 'enemy_foundry_interceptor', count: 4, spacingTicks: 14,
          xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S3_HP, path: 'spline', splineId: 'sweep_left_wave' },
        // S3 Elite Mini-Boss: Foundry Siege Locomotive (1,350 HP, <= 12s par TTK, center track).
        { atTick: 460, enemyId: 'enemy_rail_locomotive', count: 1, spacingTicks: 0,
          xFracBps: RAIL_CENTER_BPS, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 45_000,
          path: 'rail', isMiniBoss: true, guaranteedDrop: 'medal_cache' },
        { atTick: 520, enemyId: 'enemy_slag_minelayer', count: 2, spacingTicks: 45,
          xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S3_HP, path: 'spline', splineId: 'sweep_right_low' },
        { atTick: 600, enemyId: 'enemy_heavy_crawler', count: 2, spacingTicks: 75,
          xFracBps: 3_700, xStepBps: 2_600, entryOffsetFx: 0, hpScaleBps: S3_HP, path: 'scroll_ground' },
        { atTick: 600, enemyId: 'enemy_foundry_interceptor', count: 4, spacingTicks: 14,
          xFracBps: -1, xStepBps: -2_048, entryOffsetFx: 0, hpScaleBps: S3_HP, path: 'spline', splineId: 's_curve_right' },
        // Split mirror pincer: port & starboard dive hooks share one squadron (Squadron-Wipe #3).
        { atTick: 690, enemyId: 'enemy_foundry_interceptor', count: 3, spacingTicks: 12,
          xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S3_HP,
          path: 'spline', splineId: 'dive_hook_left', formationId: 3, formationBonusDrop: 'medal_cache' },
        { atTick: 690, enemyId: 'enemy_foundry_interceptor', count: 2, spacingTicks: 12,
          xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S3_HP,
          path: 'spline', splineId: 'dive_hook_right', formationId: 3, formationBonusDrop: 'medal_cache' },
        { atTick: 745, enemyId: 'enemy_rail_flak_car', count: 1, spacingTicks: 0,
          xFracBps: RAIL_LEFT_BPS, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S3_HP, path: 'rail' },
        { atTick: 785, enemyId: 'enemy_rail_cannon_car', count: 1, spacingTicks: 0,
          xFracBps: RAIL_RIGHT_BPS, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S3_HP, path: 'rail' },
      ],
    },

    /* ---- seg5: elastic transit III (1 filler + 1 final, air only) ---- */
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
                { atTick: 10, enemyId: 'enemy_foundry_interceptor', count: 4, spacingTicks: 14,
                  xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S3_HP, path: 'spline', splineId: 'sweep_right_wave' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 24, enemyId: 'enemy_slag_minelayer', count: 1, spacingTicks: 0,
                  xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S3_HP, path: 'spline', splineId: 'sweep_right_low' },
                { atTick: 10, enemyId: 'enemy_foundry_interceptor', count: 3, spacingTicks: 14,
                  xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S3_HP, path: 'spline', splineId: 'pincer_dive_right' },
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
              { atTick: 53, enemyId: 'enemy_red_blimp', count: 1, spacingTicks: 0,
                xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
              { atTick: 24, enemyId: 'enemy_slag_minelayer', count: 1, spacingTicks: 0,
                xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S3_HP, path: 'spline', splineId: 'sweep_right_low' },
              { atTick: 10, enemyId: 'enemy_foundry_interceptor', count: 3, spacingTicks: 14,
                xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S3_HP, path: 'spline', splineId: 'sweep_left_wave' },
              { atTick: 45, enemyId: 'enemy_slag_minelayer', count: 1, spacingTicks: 0,
                xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S3_HP,
                path: 'spline', splineId: 'sweep_left_low', minThreatRank: 1 },
              { atTick: 65, enemyId: 'enemy_foundry_interceptor', count: 2, spacingTicks: 35,
                xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S3_HP,
                path: 'spline', splineId: 'rear_climb_right', coopOnly: true },
            ],
          },
          {
            weight: 1,
            events: [
              { atTick: 53, enemyId: 'enemy_red_blimp', count: 1, spacingTicks: 0,
                xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
              { atTick: 24, enemyId: 'enemy_slag_minelayer', count: 1, spacingTicks: 0,
                xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S3_HP, path: 'spline', splineId: 'sweep_right_low' },
              { atTick: 10, enemyId: 'enemy_foundry_interceptor', count: 3, spacingTicks: 14,
                xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S3_HP, path: 'spline', splineId: 'flank_entry_right' },
              { atTick: 70, enemyId: 'enemy_foundry_interceptor', count: 2, spacingTicks: 35,
                xFracBps: -1, xStepBps: -2_560, entryOffsetFx: 0, hpScaleBps: S3_HP,
                path: 'spline', splineId: 'flank_entry_left', coopOnly: true },
            ],
          },
        ],
      },
    },

    /* ---- seg6: Rail-Fortress Approach (780t, breather tail) ---- */
    {
      kind: 'fixed_set_piece',
      index: 6,
      durationTicks: 780,
      scrollSpeedFx: SCROLL_BASE_FX,
      isBreatherTail: true,
      events: [
        { atTick: 45, enemyId: 'enemy_rail_locomotive', count: 1, spacingTicks: 0,
          xFracBps: RAIL_CENTER_BPS, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S3_HP, path: 'rail' },
        { atTick: 75, enemyId: 'enemy_rail_cannon_car', count: 1, spacingTicks: 0,
          xFracBps: RAIL_LEFT_BPS, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S3_HP, path: 'rail' },
        { atTick: 120, enemyId: 'enemy_rail_cannon_car', count: 1, spacingTicks: 0,
          xFracBps: RAIL_RIGHT_BPS, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S3_HP, path: 'rail' },
        { atTick: 180, enemyId: 'enemy_heavy_crawler', count: 2, spacingTicks: 80,
          xFracBps: 3_700, xStepBps: 2_600, entryOffsetFx: 0, hpScaleBps: S3_HP, path: 'scroll_ground' },
        // Fortress Raiders: port-entry curling dive in a 12t train (Squadron-Wipe #6).
        { atTick: 235, enemyId: 'enemy_foundry_interceptor', count: 5, spacingTicks: 12,
          xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S3_HP,
          path: 'spline', splineId: 'pincer_dive_left', formationId: 6, formationBonusDrop: 'medal_cache' },
        { atTick: 290, enemyId: 'enemy_fuel_depot', count: 1, spacingTicks: 0,
          xFracBps: 2_000, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 340, enemyId: 'enemy_rail_flak_car', count: 1, spacingTicks: 0,
          xFracBps: RAIL_CENTER_BPS, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S3_HP, path: 'rail' },
        { atTick: 380, enemyId: 'enemy_slag_minelayer', count: 2, spacingTicks: 50,
          xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S3_HP, path: 'spline', splineId: 'sweep_right_low' },
        // Fortress escort set piece: twin-tread siege landship with two socket-exact barbette turrets on the
        // dry west bank (hull centre x = 59.4 px, clear of the west slag trough).
        { atTick: 390, enemyId: 'enemy_heavy_landship', count: 1, spacingTicks: 0,
          xFracBps: 2_200, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S3_HP, path: 'scroll_ground',
          linkedTurrets: LANDSHIP_TURRETS },
        { atTick: 450, enemyId: 'enemy_super_bomber', count: 1, spacingTicks: 0,
          xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S3_HP, path: 'spline', splineId: 'bomber_cruise_sweep' },
        { atTick: 460, enemyId: 'enemy_foundry_interceptor', count: 4, spacingTicks: 14,
          xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S3_HP, path: 'spline', splineId: 'sweep_right_wave' },
        { atTick: 540, enemyId: 'enemy_heavy_crawler', count: 2, spacingTicks: 75,
          xFracBps: 3_700, xStepBps: 2_600, entryOffsetFx: 0, hpScaleBps: S3_HP, path: 'scroll_ground' },
        { atTick: 640, enemyId: 'enemy_foundry_interceptor', count: 5, spacingTicks: 12,
          xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S3_HP, path: 'spline', splineId: 'dive_hook_right' },
        { atTick: 700, enemyId: 'enemy_rail_locomotive', count: 1, spacingTicks: 0,
          xFracBps: RAIL_LEFT_BPS, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S3_HP, path: 'rail' },
        { atTick: 740, enemyId: 'enemy_rail_cannon_car', count: 1, spacingTicks: 0,
          xFracBps: RAIL_RIGHT_BPS, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S3_HP, path: 'rail' },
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
