// Fire Sharker v0.6 — Sector 1 "Emerald Foothills" stage script (Act I, 0.5x HP).
//
// Pacing proof (60 Hz):
//   - Fixed set pieces: 1_080 + 1_080 + 1_140 + 900 = 4_200t (70.0s).
//   - 3 elastic transits (3 fillerSubWaves + 1 finalSubWave each), air-only.
//   - Solo T0 inter-spawn gaps <= 120t, zero empty tails, post-elastic start <= 45t.
//   - 5 stage P drops (+ 1 Boss Ph2 Recovery Blimp = 6 P total -> Lv 4 on arrival at Sector 2).
//   - 1 Elite Mini-Boss on seg 4 (Iron Vanguard Gunship, isMiniBoss: true, <= 12s par TTK, atTick 590).
//   - Fixed set-piece raw bonus score >= 260 (budgets.test.ts gate).
//
// Wave 3A Toaplan Level Engine overhaul:
//   - Air fighter / interceptor waves fly built-in piecewise splines (`BUILTIN_FLIGHT_PATHS`) in tight
//     12..18t trains: cross-screen sweeps, S-curves, dive hooks, pincers, flank & rear-climb ambushes.
//   - Squadron-Wipe Bonuses: 6 signature squadrons (formationId 1..6, all `medal_cache` — never `power`).
//   - Heavy set pieces: 2 destructible hangars (Seg 2 airfield ridge & Seg 6 fortress approach), 1 twin-turret
//     heavy landship on the Seg 4 depot approach and 1 super bomber sweeping the Seg 6 fortress skyline.
//   - Terrain law: every pre-apron ground spawn keeps its hull centre east of the meandering west river
//     (x >= 40.5 px); Seg 6's low-column spawns only sit on the Fortress Apron, past the river curve-out.
import { SCROLL_BASE_FX, SCROLL_ELASTIC_MAX_FX, TERRAIN_TILE_FX } from '../../sim/constants';
import { BGM_BOSS_SECTOR, type SectorDef } from '../types';

const S1_HP = 5_000; // 0.5x combat HP (exempt: supply caches, P-carriers, Armored Zeppelin)

export const SECTOR_1: SectorDef = {
  id: 'sec_1_emerald_foothills',
  index: 0,
  actIndex: 1,
  trackId: 'bgm_sector1',
  bossTrackId: BGM_BOSS_SECTOR,
  techTier: 1,
  bossId: 'boss_s1_colossus',
  /** 10-sector tuned stage boss HP multiplier → 6,256 HP effective Refit boss HP (faster S1 gatekeeper < S2, >= 15.5s mastered). */
  bossHpMultBps: 9_200,
  clearNoHitBonusScore: 10,
  clearXpReward: 120,
  // Deterministic Emerald Foothills airbase runway takeoff rollout (180t, scroll starts @ t70, climb t78..128).
  takeoffIntro: {
    totalTicks: 180,
    scrollStartTick: 70,
    liftoffStartTick: 78,
    liftoffEndTick: 128,
    startYFx: 356 * 256,
    endYFx: 288 * 256,
  },
  segments: [
    /* ---- seg0: Opening Emerald Foothills Outpost (1_080t, inward ground lanes 2_500..7_500) ---- */
    {
      kind: 'fixed_set_piece',
      index: 0,
      durationTicks: 1_080,
      scrollSpeedFx: SCROLL_BASE_FX,
      events: [
        // 48t (~0.8 s) post-takeoff cruise breather before the first foothills outpost ground column enters.
        { atTick: 48, enemyId: 'enemy_infantry_squad', count: 3, spacingTicks: 18,
          xFracBps: 2_500, xStepBps: 1_800, entryOffsetFx: 0, hpScaleBps: S1_HP, path: 'scroll_ground' },
        { atTick: 84, enemyId: 'enemy_light_tank', count: 1, spacingTicks: 0,
          xFracBps: 7_500, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S1_HP, path: 'scroll_ground' },
        // Emerald Vanguard: left-edge wave sweep in a 14t train (Squadron-Wipe Bonus #1).
        { atTick: 110, enemyId: 'enemy_scout_fighter', count: 4, spacingTicks: 14,
          xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S1_HP,
          path: 'spline', splineId: 'sweep_right_wave', formationId: 1, formationBonusDrop: 'medal_cache' },
        { atTick: 120, enemyId: 'enemy_flank_interceptor', count: 2, spacingTicks: 40,
          xFracBps: -1, xStepBps: -2_560, entryOffsetFx: 0, hpScaleBps: S1_HP,
          path: 'spline', splineId: 'pincer_dive_left', coopOnly: true },
        { atTick: 190, enemyId: 'enemy_infantry_squad', count: 3, spacingTicks: 16,
          xFracBps: 2_500, xStepBps: 1_500, entryOffsetFx: 0, hpScaleBps: S1_HP, path: 'scroll_ground' },
        { atTick: 255, enemyId: 'enemy_light_tank', count: 2, spacingTicks: 20,
          xFracBps: 2_500, xStepBps: 5_000, entryOffsetFx: 0, hpScaleBps: S1_HP, path: 'scroll_ground' },
        // Red Blimp #1 -> guaranteed Power pickup.
        { atTick: 330, enemyId: 'enemy_red_blimp', count: 1, spacingTicks: 0,
          xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
        { atTick: 345, enemyId: 'enemy_infantry_squad', count: 1, spacingTicks: 0,
          xFracBps: 7_500, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S1_HP, path: 'scroll_ground' },
        // Rear ambush: scouts climb from behind the flight line in a 16t train and arch back out the bottom.
        { atTick: 352, enemyId: 'enemy_scout_fighter', count: 3, spacingTicks: 16,
          xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S1_HP, path: 'spline', splineId: 'rear_climb_right' },
        { atTick: 420, enemyId: 'enemy_scout_fighter', count: 3, spacingTicks: 18,
          xFracBps: -1, xStepBps: -2_048, entryOffsetFx: 0, hpScaleBps: S1_HP, path: 'spline', splineId: 's_curve_right' },
        { atTick: 480, enemyId: 'enemy_aa_turret', count: 1, spacingTicks: 0,
          xFracBps: 7_500, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S1_HP, path: 'scroll_ground' },
        { atTick: 535, enemyId: 'enemy_infantry_squad', count: 2, spacingTicks: 16,
          xFracBps: 2_500, xStepBps: 1_800, entryOffsetFx: 0, hpScaleBps: S1_HP, path: 'scroll_ground' },
        { atTick: 590, enemyId: 'enemy_light_tank', count: 2, spacingTicks: 30,
          xFracBps: 2_500, xStepBps: 5_000, entryOffsetFx: 0, hpScaleBps: S1_HP, path: 'scroll_ground' },
        { atTick: 670, enemyId: 'enemy_missile_corvette', count: 1, spacingTicks: 0,
          xFracBps: 4_000, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: S1_HP, path: 'hover_then_leave' },
        // Foothills Reapers: right-edge wave sweep in a 14t train (Squadron-Wipe Bonus #5).
        { atTick: 760, enemyId: 'enemy_scout_fighter', count: 4, spacingTicks: 14,
          xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S1_HP,
          path: 'spline', splineId: 'sweep_left_wave', formationId: 5, formationBonusDrop: 'medal_cache' },
        { atTick: 840, enemyId: 'enemy_scout_fighter', count: 2, spacingTicks: 18,
          xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S1_HP, path: 'spline', splineId: 'uturn_center_left' },
        { atTick: 880, enemyId: 'enemy_fuel_depot', count: 2, spacingTicks: 24,
          xFracBps: 2_500, xStepBps: 5_000, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 960, enemyId: 'enemy_flank_interceptor', count: 3, spacingTicks: 16,
          xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S1_HP, path: 'spline', splineId: 'pincer_left_to_right' },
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
                // River Reapers: right-edge wave sweep (Squadron-Wipe Bonus #2).
                { atTick: 11, enemyId: 'enemy_scout_fighter', count: 4, spacingTicks: 14,
                  xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S1_HP,
                  path: 'spline', splineId: 'sweep_left_wave', formationId: 2, formationBonusDrop: 'medal_cache' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 15, enemyId: 'enemy_scout_fighter', count: 3, spacingTicks: 18,
                  xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S1_HP, path: 'spline', splineId: 's_curve_right' },
                { atTick: 45, enemyId: 'enemy_missile_corvette', count: 1, spacingTicks: 0,
                  xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: S1_HP, path: 'hover_then_leave' },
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
                { atTick: 15, enemyId: 'enemy_scout_fighter', count: 3, spacingTicks: 18,
                  xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S1_HP, path: 'spline', splineId: 'carrier_launch_left' },
                { atTick: 40, enemyId: 'enemy_missile_corvette', count: 1, spacingTicks: 0,
                  xFracBps: 3_000, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: S1_HP, path: 'hover_then_leave' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 13, enemyId: 'enemy_scout_fighter', count: 4, spacingTicks: 14,
                  xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S1_HP, path: 'spline', splineId: 'dive_hook_left' },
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
                { atTick: 9, enemyId: 'enemy_flank_interceptor', count: 4, spacingTicks: 14,
                  xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S1_HP, path: 'spline', splineId: 'pincer_right_to_left' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 36, enemyId: 'enemy_missile_corvette', count: 2, spacingTicks: 50,
                  xFracBps: 3_000, xStepBps: 4_000, entryOffsetFx: 4_096, hpScaleBps: S1_HP, path: 'hover_then_leave' },
                { atTick: 11, enemyId: 'enemy_scout_fighter', count: 2, spacingTicks: 18,
                  xFracBps: -1, xStepBps: -2_560, entryOffsetFx: 0, hpScaleBps: S1_HP, path: 'spline', splineId: 'pincer_dive_left' },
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
              { atTick: 12, enemyId: 'enemy_flank_interceptor', count: 3, spacingTicks: 16,
                xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S1_HP, path: 'spline', splineId: 's_curve_left' },
              { atTick: 60, enemyId: 'enemy_missile_corvette', count: 1, spacingTicks: 0,
                xFracBps: 6_500, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: S1_HP, path: 'hover_then_leave' },
              { atTick: 65, enemyId: 'enemy_flank_interceptor', count: 2, spacingTicks: 40,
                xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S1_HP,
                path: 'spline', splineId: 'rear_climb_right', coopOnly: true },
            ],
          },
          {
            weight: 1,
            events: [
              { atTick: 53, enemyId: 'enemy_red_blimp', count: 1, spacingTicks: 0,
                xFracBps: 7_000, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
              { atTick: 36, enemyId: 'enemy_missile_corvette', count: 2, spacingTicks: 65,
                xFracBps: 2_500, xStepBps: 5_000, entryOffsetFx: 4_096, hpScaleBps: S1_HP, path: 'hover_then_leave' },
              { atTick: 9, enemyId: 'enemy_flank_interceptor', count: 2, spacingTicks: 18,
                xFracBps: -1, xStepBps: -2_560, entryOffsetFx: 0, hpScaleBps: S1_HP, path: 'spline', splineId: 'pincer_left_to_right' },
              { atTick: 75, enemyId: 'enemy_flank_interceptor', count: 2, spacingTicks: 40,
                xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S1_HP,
                path: 'spline', splineId: 'pincer_dive_right', coopOnly: true },
            ],
          },
        ],
      },
    },

    /* ---- seg2: Bunker, Airfield Ridge & Convoy (1_080t) ---- */
    {
      kind: 'fixed_set_piece',
      index: 2,
      durationTicks: 1_080,
      scrollSpeedFx: SCROLL_BASE_FX,
      events: [
        { atTick: 30, enemyId: 'enemy_shutter_bunker', count: 1, spacingTicks: 0,
          xFracBps: 1_500, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S1_HP, path: 'scroll_ground' },
        { atTick: 60, enemyId: 'enemy_aa_turret', count: 1, spacingTicks: 0,
          xFracBps: 8_500, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S1_HP, path: 'scroll_ground' },
        // Foothills airfield: destructible hangar on the east bank (hull centre x = 205.2 px, dry turf).
        { atTick: 100, enemyId: 'enemy_destructible_hangar', count: 1, spacingTicks: 0,
          xFracBps: 7_600, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S1_HP, path: 'scroll_ground' },
        { atTick: 125, enemyId: 'enemy_infantry_squad', count: 2, spacingTicks: 18,
          xFracBps: 1_500, xStepBps: 2_500, entryOffsetFx: 0, hpScaleBps: S1_HP, path: 'scroll_ground' },
        { atTick: 180, enemyId: 'enemy_light_tank', count: 1, spacingTicks: 0,
          xFracBps: 8_000, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S1_HP, path: 'scroll_ground' },
        // Supply Convoy Truck -> Medal Cache + 3 Medals.
        { atTick: 215, enemyId: 'enemy_supply_convoy_truck', count: 1, spacingTicks: 0,
          xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 265, enemyId: 'enemy_shutter_bunker', count: 1, spacingTicks: 0,
          xFracBps: 6_500, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S1_HP, path: 'scroll_ground' },
        { atTick: 310, enemyId: 'enemy_aa_turret', count: 1, spacingTicks: 0,
          xFracBps: 2_000, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S1_HP, path: 'scroll_ground' },
        // Red Blimp (mid-sector) -> guaranteed Power pickup (v0.9 e3: 6th S1 P icon so the Lv 4 S2 par is reachable).
        { atTick: 330, enemyId: 'enemy_red_blimp', count: 1, spacingTicks: 0,
          xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
        { atTick: 345, enemyId: 'enemy_fuel_depot', count: 2, spacingTicks: 40,
          xFracBps: 1_500, xStepBps: 6_950, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        // Airfield Patrol: left-edge wave sweep in a 14t train (Squadron-Wipe Bonus #3).
        { atTick: 385, enemyId: 'enemy_scout_fighter', count: 4, spacingTicks: 14,
          xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S1_HP,
          path: 'spline', splineId: 'sweep_right_wave', formationId: 3, formationBonusDrop: 'medal_cache' },
        { atTick: 430, enemyId: 'enemy_flank_interceptor', count: 2, spacingTicks: 30,
          xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S1_HP,
          path: 'spline', splineId: 'pincer_dive_right', coopOnly: true },
        { atTick: 450, enemyId: 'enemy_light_tank', count: 2, spacingTicks: 30,
          xFracBps: 3_000, xStepBps: 5_500, entryOffsetFx: 0, hpScaleBps: S1_HP, path: 'scroll_ground' },
        // Fuel Depot (v0.6: Bomb Depots only in Sectors 2, 4, 6).
        { atTick: 500, enemyId: 'enemy_fuel_depot', count: 1, spacingTicks: 0,
          xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 525, enemyId: 'enemy_infantry_squad', count: 1, spacingTicks: 0,
          xFracBps: 8_500, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S1_HP, path: 'scroll_ground' },
        { atTick: 545, enemyId: 'enemy_heavy_tank', count: 1, spacingTicks: 0,
          xFracBps: 7_500, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S1_HP, path: 'scroll_ground' },
        { atTick: 590, enemyId: 'enemy_missile_corvette', count: 2, spacingTicks: 40,
          xFracBps: 2_000, xStepBps: 5_500, entryOffsetFx: 4_096, hpScaleBps: S1_HP, path: 'hover_then_leave' },
        { atTick: 650, enemyId: 'enemy_scout_fighter', count: 3, spacingTicks: 18,
          xFracBps: -1, xStepBps: -2_048, entryOffsetFx: 0, hpScaleBps: S1_HP, path: 'spline', splineId: 's_curve_right' },
        { atTick: 720, enemyId: 'enemy_shutter_bunker', count: 1, spacingTicks: 0,
          xFracBps: 2_000, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S1_HP, path: 'scroll_ground' },
        { atTick: 745, enemyId: 'enemy_infantry_squad', count: 2, spacingTicks: 16,
          xFracBps: 1_500, xStepBps: 1_500, entryOffsetFx: 0, hpScaleBps: S1_HP, path: 'scroll_ground' },
        { atTick: 850, enemyId: 'enemy_aa_turret', count: 1, spacingTicks: 0,
          xFracBps: 8_500, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S1_HP, path: 'scroll_ground' },
        { atTick: 900, enemyId: 'enemy_infantry_squad', count: 1, spacingTicks: 0,
          xFracBps: 8_500, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S1_HP, path: 'scroll_ground' },
        // Ridge rearguard: dive-hook train, then a rear-climb ambush trailing the airfield.
        { atTick: 930, enemyId: 'enemy_scout_fighter', count: 2, spacingTicks: 16,
          xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S1_HP, path: 'spline', splineId: 'dive_hook_left' },
        { atTick: 995, enemyId: 'enemy_flank_interceptor', count: 1, spacingTicks: 0,
          xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S1_HP, path: 'spline', splineId: 'rear_climb_left' },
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
                { atTick: 15, enemyId: 'enemy_scout_fighter', count: 4, spacingTicks: 14,
                  xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S1_HP, path: 'spline', splineId: 's_curve_right' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 15, enemyId: 'enemy_scout_fighter', count: 3, spacingTicks: 18,
                  xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S1_HP, path: 'spline', splineId: 's_curve_left' },
                { atTick: 45, enemyId: 'enemy_missile_corvette', count: 1, spacingTicks: 0,
                  xFracBps: 7_000, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: S1_HP, path: 'hover_then_leave' },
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
                { atTick: 9, enemyId: 'enemy_flank_interceptor', count: 4, spacingTicks: 14,
                  xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S1_HP, path: 'spline', splineId: 'pincer_left_to_right' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 15, enemyId: 'enemy_scout_fighter', count: 3, spacingTicks: 18,
                  xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S1_HP, path: 'spline', splineId: 'carrier_launch_right' },
                { atTick: 45, enemyId: 'enemy_missile_corvette', count: 1, spacingTicks: 0,
                  xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: S1_HP, path: 'hover_then_leave' },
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
                { atTick: 15, enemyId: 'enemy_scout_fighter', count: 3, spacingTicks: 18,
                  xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S1_HP, path: 'spline', splineId: 'uturn_right_high' },
                { atTick: 45, enemyId: 'enemy_heavy_gunship', count: 1, spacingTicks: 0,
                  xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 6_144, hpScaleBps: S1_HP, path: 'hover_then_leave' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 9, enemyId: 'enemy_flank_interceptor', count: 2, spacingTicks: 18,
                  xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S1_HP, path: 'spline', splineId: 'pincer_dive_right' },
                { atTick: 45, enemyId: 'enemy_missile_corvette', count: 2, spacingTicks: 25,
                  xFracBps: 2_800, xStepBps: 4_400, entryOffsetFx: 4_096, hpScaleBps: S1_HP, path: 'hover_then_leave' },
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
              { atTick: 12, enemyId: 'enemy_flank_interceptor', count: 3, spacingTicks: 16,
                xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S1_HP, path: 'spline', splineId: 'uturn_center_left' },
              { atTick: 60, enemyId: 'enemy_heavy_gunship', count: 1, spacingTicks: 0,
                xFracBps: 7_000, xStepBps: 0, entryOffsetFx: 6_144, hpScaleBps: S1_HP, path: 'hover_then_leave' },
              { atTick: 75, enemyId: 'enemy_flank_interceptor', count: 2, spacingTicks: 40,
                xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S1_HP,
                path: 'spline', splineId: 'rear_climb_right', coopOnly: true },
            ],
          },
          {
            weight: 1,
            events: [
              { atTick: 53, enemyId: 'enemy_red_blimp', count: 1, spacingTicks: 0,
                xFracBps: 7_000, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
              { atTick: 9, enemyId: 'enemy_flank_interceptor', count: 2, spacingTicks: 18,
                xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S1_HP, path: 'spline', splineId: 'pincer_dive_right' },
              { atTick: 55, enemyId: 'enemy_missile_corvette', count: 2, spacingTicks: 25,
                xFracBps: 2_500, xStepBps: 5_000, entryOffsetFx: 4_096, hpScaleBps: S1_HP, path: 'hover_then_leave' },
              { atTick: 85, enemyId: 'enemy_flank_interceptor', count: 2, spacingTicks: 40,
                xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S1_HP,
                path: 'spline', splineId: 'flank_entry_right', coopOnly: true },
            ],
          },
        ],
      },
    },

    /* ---- seg4: Armored Depot, Landship Set Piece & Iron Vanguard Mini-Boss (1_140t) ---- */
    {
      kind: 'fixed_set_piece',
      index: 4,
      durationTicks: 1_140,
      scrollSpeedFx: SCROLL_BASE_FX,
      events: [
        { atTick: 38, enemyId: 'enemy_heavy_tank', count: 1, spacingTicks: 0,
          xFracBps: 1_500, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S1_HP, path: 'scroll_ground' },
        { atTick: 45, enemyId: 'enemy_fuel_depot', count: 1, spacingTicks: 0,
          xFracBps: 8_500, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 85, enemyId: 'enemy_infantry_squad', count: 1, spacingTicks: 0,
          xFracBps: 1_500, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S1_HP, path: 'scroll_ground' },
        { atTick: 120, enemyId: 'enemy_heavy_tank', count: 2, spacingTicks: 60,
          xFracBps: 6_500, xStepBps: -3_500, entryOffsetFx: 0, hpScaleBps: S1_HP, path: 'scroll_ground' },
        { atTick: 150, enemyId: 'enemy_infantry_squad', count: 2, spacingTicks: 18,
          xFracBps: 2_000, xStepBps: 2_500, entryOffsetFx: 0, hpScaleBps: S1_HP, path: 'scroll_ground' },
        // Depot approach set piece: twin-tread siege landship with two socket-exact barbette turrets,
        // on the dry west bank (hull centre x = 59.4 px, east of the river's 37.5 px right edge).
        { atTick: 210, enemyId: 'enemy_heavy_landship', count: 1, spacingTicks: 0,
          xFracBps: 2_200, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S1_HP, path: 'scroll_ground',
          linkedTurrets: [{ offsetXFx: 0, offsetYFx: -3_840 }, { offsetXFx: 0, offsetYFx: 2_816 }] },
        // Armored Zeppelin -> Module crate (10-sector Core cadence: crates fly in S1 / S4 / S6 / S8; exempt from HP scale).
        { atTick: 240, enemyId: 'enemy_retrofit_zeppelin', count: 1, spacingTicks: 0,
          xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 6_144, hpScaleBps: 10_000, path: 'hover_then_leave',
          guaranteedDrop: 'retrofit_crate' },
        // Depot escort: top-entry dive hooks in a 14t train.
        { atTick: 275, enemyId: 'enemy_scout_fighter', count: 3, spacingTicks: 14,
          xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S1_HP, path: 'spline', splineId: 'dive_hook_left' },
        { atTick: 305, enemyId: 'enemy_missile_corvette', count: 1, spacingTicks: 0,
          xFracBps: 1_500, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: S1_HP, path: 'hover_then_leave' },
        // Depot-screen S-curve escort.
        { atTick: 390, enemyId: 'enemy_scout_fighter', count: 3, spacingTicks: 14,
          xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S1_HP, path: 'spline', splineId: 's_curve_right' },
        { atTick: 420, enemyId: 'enemy_flank_interceptor', count: 2, spacingTicks: 30,
          xFracBps: -1, xStepBps: -2_560, entryOffsetFx: 0, hpScaleBps: S1_HP,
          path: 'spline', splineId: 'pincer_dive_left', coopOnly: true },
        { atTick: 455, enemyId: 'enemy_aa_turret', count: 2, spacingTicks: 30,
          xFracBps: 1_500, xStepBps: 5_500, entryOffsetFx: 0, hpScaleBps: S1_HP, path: 'scroll_ground' },
        // S1 Elite Mini-Boss: Iron Vanguard Gunship (800 HP, <= 12s par TTK, overlapping escorts).
        { atTick: 590, enemyId: 'enemy_heavy_gunship', count: 1, spacingTicks: 0,
          xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 6_144, hpScaleBps: 25_000,
          path: 'hover_then_leave', isMiniBoss: true, guaranteedDrop: 'medal_cache' },
        // Mini-boss escort: right-to-left pincer in a 16t train (Squadron-Wipe Bonus #4).
        { atTick: 660, enemyId: 'enemy_flank_interceptor', count: 3, spacingTicks: 16,
          xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S1_HP,
          path: 'spline', splineId: 'pincer_right_to_left', formationId: 4, formationBonusDrop: 'medal_cache' },
        { atTick: 715, enemyId: 'enemy_light_tank', count: 2, spacingTicks: 26,
          xFracBps: 1_500, xStepBps: 5_500, entryOffsetFx: 0, hpScaleBps: S1_HP, path: 'scroll_ground' },
        // Post-mini-boss rearguard: scouts climb from behind in a 14t train and arch back out the bottom.
        { atTick: 790, enemyId: 'enemy_scout_fighter', count: 4, spacingTicks: 14,
          xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S1_HP, path: 'spline', splineId: 'rear_climb_left' },
        { atTick: 900, enemyId: 'enemy_heavy_tank', count: 1, spacingTicks: 0,
          xFracBps: 8_500, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S1_HP, path: 'scroll_ground' },
        { atTick: 985, enemyId: 'enemy_aa_turret', count: 1, spacingTicks: 0,
          xFracBps: 1_500, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S1_HP, path: 'scroll_ground' },
        { atTick: 1_050, enemyId: 'enemy_scout_fighter', count: 3, spacingTicks: 14,
          xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S1_HP, path: 'spline', splineId: 'sweep_left_wave' },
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
                { atTick: 9, enemyId: 'enemy_flank_interceptor', count: 4, spacingTicks: 14,
                  xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S1_HP, path: 'spline', splineId: 'pincer_dive_right' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 15, enemyId: 'enemy_scout_fighter', count: 4, spacingTicks: 14,
                  xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S1_HP, path: 'spline', splineId: 'uturn_left_high' },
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
                { atTick: 9, enemyId: 'enemy_flank_interceptor', count: 3, spacingTicks: 16,
                  xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S1_HP, path: 'spline', splineId: 'pincer_left_to_right' },
                { atTick: 45, enemyId: 'enemy_missile_corvette', count: 1, spacingTicks: 0,
                  xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: S1_HP, path: 'hover_then_leave' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 13, enemyId: 'enemy_flank_interceptor', count: 4, spacingTicks: 12,
                  xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S1_HP, path: 'spline', splineId: 'carrier_launch_left' },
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
                { atTick: 36, enemyId: 'enemy_missile_corvette', count: 1, spacingTicks: 0,
                  xFracBps: 2_800, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: S1_HP, path: 'hover_then_leave' },
                { atTick: 15, enemyId: 'enemy_scout_fighter', count: 2, spacingTicks: 18,
                  xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S1_HP, path: 'spline', splineId: 's_curve_left' },
                { atTick: 60, enemyId: 'enemy_missile_corvette', count: 1, spacingTicks: 0,
                  xFracBps: 3_500, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: S1_HP, path: 'hover_then_leave' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 12, enemyId: 'enemy_flank_interceptor', count: 3, spacingTicks: 16,
                  xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S1_HP, path: 'spline', splineId: 's_curve_right' },
                { atTick: 45, enemyId: 'enemy_heavy_gunship', count: 1, spacingTicks: 0,
                  xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 6_144, hpScaleBps: S1_HP, path: 'hover_then_leave' },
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
              // Red Blimp #4 -> guaranteed Power pickup (Lv 3 pre-Boss-1 on clean run).
              { atTick: 53, enemyId: 'enemy_red_blimp', count: 1, spacingTicks: 0,
                xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
              { atTick: 12, enemyId: 'enemy_flank_interceptor', count: 3, spacingTicks: 16,
                xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S1_HP, path: 'spline', splineId: 'rear_climb_right' },
              { atTick: 60, enemyId: 'enemy_missile_corvette', count: 1, spacingTicks: 0,
                xFracBps: 3_000, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: S1_HP, path: 'hover_then_leave' },
              { atTick: 65, enemyId: 'enemy_flank_interceptor', count: 2, spacingTicks: 40,
                xFracBps: -1, xStepBps: -2_560, entryOffsetFx: 0, hpScaleBps: S1_HP,
                path: 'spline', splineId: 'pincer_dive_left', coopOnly: true },
            ],
          },
          {
            weight: 1,
            events: [
              { atTick: 53, enemyId: 'enemy_red_blimp', count: 1, spacingTicks: 0,
                xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
              { atTick: 12, enemyId: 'enemy_flank_interceptor', count: 2, spacingTicks: 18,
                xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S1_HP, path: 'spline', splineId: 'uturn_center_right' },
              { atTick: 55, enemyId: 'enemy_missile_corvette', count: 2, spacingTicks: 25,
                xFracBps: 2_500, xStepBps: 5_000, entryOffsetFx: 4_096, hpScaleBps: S1_HP, path: 'hover_then_leave' },
              { atTick: 85, enemyId: 'enemy_flank_interceptor', count: 2, spacingTicks: 40,
                xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S1_HP,
                path: 'spline', splineId: 'rear_climb_left', coopOnly: true },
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
        { atTick: 38, enemyId: 'enemy_heavy_tank', count: 2, spacingTicks: 30,
          xFracBps: 1_500, xStepBps: 5_500, entryOffsetFx: 0, hpScaleBps: S1_HP, path: 'scroll_ground' },
        { atTick: 50, enemyId: 'enemy_aa_turret', count: 1, spacingTicks: 0,
          xFracBps: 8_500, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S1_HP, path: 'scroll_ground' },
        { atTick: 80, enemyId: 'enemy_infantry_squad', count: 1, spacingTicks: 0,
          xFracBps: 1_500, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S1_HP, path: 'scroll_ground' },
        // Fortress forward airfield: destructible hangar on the west bank (hull centre x = 64.8 px, dry turf).
        { atTick: 96, enemyId: 'enemy_destructible_hangar', count: 1, spacingTicks: 0,
          xFracBps: 2_400, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S1_HP, path: 'scroll_ground' },
        { atTick: 105, enemyId: 'enemy_scout_fighter', count: 2, spacingTicks: 12,
          xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S1_HP, path: 'spline', splineId: 'sweep_right_wave' },
        { atTick: 150, enemyId: 'enemy_fuel_depot', count: 2, spacingTicks: 21,
          xFracBps: 1_000, xStepBps: 7_500, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 170, enemyId: 'enemy_heavy_tank', count: 1, spacingTicks: 0,
          xFracBps: 8_500, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S1_HP, path: 'scroll_ground' },
        // Fortress Fly-off: right-edge wave sweep in a 12t train (Squadron-Wipe Bonus #6).
        { atTick: 220, enemyId: 'enemy_scout_fighter', count: 4, spacingTicks: 12,
          xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S1_HP,
          path: 'spline', splineId: 'sweep_left_wave', formationId: 6, formationBonusDrop: 'medal_cache' },
        { atTick: 290, enemyId: 'enemy_aa_turret', count: 2, spacingTicks: 30,
          xFracBps: 8_500, xStepBps: -5_500, entryOffsetFx: 0, hpScaleBps: S1_HP, path: 'scroll_ground' },
        { atTick: 340, enemyId: 'enemy_heavy_tank', count: 2, spacingTicks: 30,
          xFracBps: 1_500, xStepBps: 5_500, entryOffsetFx: 0, hpScaleBps: S1_HP, path: 'scroll_ground' },
        // Aerial Super Bomber: left-edge cruise sweep across the fortress skyline (authored off-screen entry).
        { atTick: 350, enemyId: 'enemy_super_bomber', count: 1, spacingTicks: 0,
          xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S1_HP, path: 'spline', splineId: 'bomber_cruise_sweep' },
        { atTick: 400, enemyId: 'enemy_flank_interceptor', count: 2, spacingTicks: 30,
          xFracBps: -1, xStepBps: -2_560, entryOffsetFx: 0, hpScaleBps: S1_HP,
          path: 'spline', splineId: 'pincer_dive_left', coopOnly: true },
        { atTick: 430, enemyId: 'enemy_infantry_squad', count: 1, spacingTicks: 0,
          xFracBps: 8_500, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S1_HP, path: 'scroll_ground' },
        { atTick: 480, enemyId: 'enemy_missile_corvette', count: 2, spacingTicks: 30,
          xFracBps: 1_500, xStepBps: 5_500, entryOffsetFx: 4_096, hpScaleBps: S1_HP, path: 'hover_then_leave' },
        { atTick: 540, enemyId: 'enemy_scout_fighter', count: 3, spacingTicks: 12,
          xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S1_HP, path: 'spline', splineId: 'dive_hook_right' },
        { atTick: 580, enemyId: 'enemy_shutter_bunker', count: 1, spacingTicks: 0,
          xFracBps: 1_500, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S1_HP, path: 'scroll_ground' },
        { atTick: 640, enemyId: 'enemy_heavy_tank', count: 1, spacingTicks: 0,
          xFracBps: 8_500, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S1_HP, path: 'scroll_ground' },
        { atTick: 700, enemyId: 'enemy_infantry_squad', count: 3, spacingTicks: 12,
          xFracBps: 1_000, xStepBps: 1_200, entryOffsetFx: 0, hpScaleBps: S1_HP, path: 'scroll_ground' },
        { atTick: 800, enemyId: 'enemy_scout_fighter', count: 3, spacingTicks: 14,
          xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S1_HP, path: 'spline', splineId: 'pincer_dive_left' },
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
