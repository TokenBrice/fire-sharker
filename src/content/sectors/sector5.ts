// Fire Sharker v0.6 — Sector 5 "Frostbound Perimeter" stage script (Act III, 1.1x HP).
//
// Elastic-Invariant Surface-Safe X-Corridors (LOCKED CONTRACT):
//   - Central dark-cobalt glacial crevasse corridor ('water') strictly in x in [112, 158] px.
//   - ALL S5 ground enemies (incl. heavy landships & destructible hangars) spawn strictly in west x in [32, 96] px
//     (xFracBps 1_200..3_500) OR east x in [174, 238] px (xFracBps 6_500..8_800) with moveSpeedFx: 0.
//   - Elastic transit segments (1, 3, 5) are strictly air-only (ZERO ground spawns).
//   - Fixed total (D-082 Wave 3F Contract #2): 780 + 780 + 840 + 720 = 3_120t (52.0s); elastic fillers /
//     finals fly short exit paths with the Red Blimp arriving early (air-only, ~4-6s faster per sector).
//   - 1 Elite Mini-Boss on seg 4 (Glacier Command Gunship, isMiniBoss: true, <= 12s par TTK).
//   - 4 stage P drops (+ 1 Boss Ph2 Recovery Blimp = 5 P total).
//
// Wave 3B Toaplan Level Engine choreography:
//   - Every air wave flies a built-in piecewise spline (`path: 'spline'`, `xFracBps: -1` -> authored entry).
//   - Squadron-Wipe Bonuses: per-segment formationId 1..3 (mirror pincers / loops share one id) -> medal_cache.
//   - Heavy set pieces: 2 destructible hangars (seg 0 / seg 4), 2 twin-turret landships (seg 2 / seg 6),
//     2 super bombers (cruise sweep seg 4, pause broadside seg 6). ZERO bomb depots (S5 uses fuel depots).
import { SCROLL_BASE_FX, SCROLL_ELASTIC_MAX_FX, TERRAIN_TILE_FX } from '../../sim/constants';
import { BGM_BOSS_SECTOR, type SectorDef } from '../types';

const S5_HP = 11_000; // 1.1x combat HP (exempt: supply caches, P-carriers, Armored Zeppelin)

export const SECTOR_5: SectorDef = {
  id: 'sec_5_frostbound_perimeter',
  index: 4,
  actIndex: 3,
  trackId: 'bgm_sector5',
  bossTrackId: BGM_BOSS_SECTOR,
  techTier: 3,
  bossId: 'boss_s5_cryo_carrier',
  /** 10-sector locked stage boss HP multiplier → 16,932 HP effective Refit boss HP (monotonic S1 → S10). */
  bossHpMultBps: 8_300,
  clearNoHitBonusScore: 10,
  clearXpReward: 240,
  segments: [
    /* ---- seg0: Frostbound Perimeter Outpost (780t) ---- */
    {
      kind: 'fixed_set_piece',
      index: 0,
      durationTicks: 780,
      scrollSpeedFx: SCROLL_BASE_FX,
      events: [
        { atTick: 37, enemyId: 'enemy_radar_spire', count: 1, spacingTicks: 0,
          xFracBps: 2_300, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S5_HP, path: 'scroll_ground' },
        // Frozen airbase hangar (destructible landmark, east shelf).
        { atTick: 46, enemyId: 'enemy_destructible_hangar', count: 1, spacingTicks: 0,
          xFracBps: 7_700, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S5_HP, path: 'scroll_ground' },
        // Squadron 1: left-edge sweep flock (Squadron-Wipe -> medal cache).
        { atTick: 79, enemyId: 'enemy_cryo_interceptor', count: 4, spacingTicks: 16,
          xFracBps: -1, xStepBps: -2_560, entryOffsetFx: 0, hpScaleBps: S5_HP, path: 'spline', splineId: 'sweep_right_wave',
          formationId: 1, formationBonusDrop: 'medal_cache' },
        { atTick: 102, enemyId: 'enemy_cryo_interceptor', count: 2, spacingTicks: 35,
          xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S5_HP, path: 'spline', splineId: 'sweep_left_wave',
          coopOnly: true },
        { atTick: 135, enemyId: 'enemy_fuel_depot', count: 1, spacingTicks: 0,
          xFracBps: 2_200, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        // Rear-ambush mine drones climbing in from behind the player.
        { atTick: 172, enemyId: 'enemy_cryo_mine_drone', count: 2, spacingTicks: 45,
          xFracBps: -1, xStepBps: 3_072, entryOffsetFx: 0, hpScaleBps: S5_HP, path: 'spline', splineId: 'rear_climb_left' },
        // Red Blimp #1 -> guaranteed Power pickup.
        { atTick: 214, enemyId: 'enemy_red_blimp', count: 1, spacingTicks: 0,
          xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
        // Glacier gunship on a low bomber-style cruise sweep (launched early so its long arc clears before the ridge transit).
        { atTick: 230, enemyId: 'enemy_glacier_gunship', count: 1, spacingTicks: 0,
          xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S5_HP, path: 'spline', splineId: 'bomber_cruise_sweep' },
        { atTick: 255, enemyId: 'enemy_turret_grid_node', count: 1, spacingTicks: 0,
          xFracBps: 7_400, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S5_HP, path: 'scroll_ground' },
        { atTick: 297, enemyId: 'enemy_cryo_interceptor', count: 4, spacingTicks: 18,
          xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S5_HP, path: 'spline', splineId: 'pincer_dive_right' },
        { atTick: 409, enemyId: 'enemy_radar_spire', count: 1, spacingTicks: 0,
          xFracBps: 7_600, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S5_HP, path: 'scroll_ground' },
        { atTick: 455, enemyId: 'enemy_cryo_mine_drone', count: 2, spacingTicks: 45,
          xFracBps: -1, xStepBps: 3_072, entryOffsetFx: 0, hpScaleBps: S5_HP, path: 'spline', splineId: 'flank_entry_right' },
        { atTick: 515, enemyId: 'enemy_turret_grid_node', count: 1, spacingTicks: 0,
          xFracBps: 2_500, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S5_HP, path: 'scroll_ground' },
        // Squadron 2: dual mirror diving pincers (one formationId across both flanks -> medal cache).
        { atTick: 562, enemyId: 'enemy_cryo_interceptor', count: 2, spacingTicks: 18,
          xFracBps: -1, xStepBps: -3_072, entryOffsetFx: 0, hpScaleBps: S5_HP, path: 'spline', splineId: 'pincer_dive_left',
          formationId: 2, formationBonusDrop: 'medal_cache' },
        { atTick: 562, enemyId: 'enemy_cryo_interceptor', count: 2, spacingTicks: 18,
          xFracBps: -1, xStepBps: 3_072, entryOffsetFx: 0, hpScaleBps: S5_HP, path: 'spline', splineId: 'pincer_dive_right',
          formationId: 2, formationBonusDrop: 'medal_cache' },
        { atTick: 627, enemyId: 'enemy_turret_grid_node', count: 1, spacingTicks: 0,
          xFracBps: 7_400, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S5_HP, path: 'scroll_ground' },
        { atTick: 673, enemyId: 'enemy_cryo_interceptor', count: 4, spacingTicks: 18,
          xFracBps: -1, xStepBps: -2_560, entryOffsetFx: 0, hpScaleBps: S5_HP, path: 'spline', splineId: 'sweep_right_wave' },
        { atTick: 729, enemyId: 'enemy_cryo_mine_drone', count: 1, spacingTicks: 0,
          xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S5_HP, path: 'spline', splineId: 'uturn_left_high' },
      ],
    },

    /* ---- seg1: elastic transit I — Glacial Ridge (1 filler + 1 final, air only) ---- */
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
                { atTick: 19, enemyId: 'enemy_cryo_mine_drone', count: 2, spacingTicks: 30,
                  xFracBps: -1, xStepBps: -3_072, entryOffsetFx: 0, hpScaleBps: S5_HP, path: 'spline', splineId: 'pincer_left_to_right' },
                { atTick: 10, enemyId: 'enemy_cryo_interceptor', count: 3, spacingTicks: 15,
                  xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S5_HP, path: 'spline', splineId: 'pincer_right_to_left' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 37, enemyId: 'enemy_glacier_gunship', count: 1, spacingTicks: 0,
                  xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S5_HP, path: 'spline', splineId: 'pincer_left_to_right' },
                { atTick: 19, enemyId: 'enemy_cryo_mine_drone', count: 2, spacingTicks: 30,
                  xFracBps: -1, xStepBps: 3_072, entryOffsetFx: 0, hpScaleBps: S5_HP, path: 'spline', splineId: 'pincer_right_to_left' },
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
              // Squadron 4: dual mirror pincers (one formationId -> medal cache).
              { atTick: 10, enemyId: 'enemy_cryo_interceptor', count: 2, spacingTicks: 15,
                xFracBps: -1, xStepBps: -3_072, entryOffsetFx: 0, hpScaleBps: S5_HP, path: 'spline', splineId: 'pincer_left_to_right',
                formationId: 4, formationBonusDrop: 'medal_cache' },
              { atTick: 10, enemyId: 'enemy_cryo_interceptor', count: 2, spacingTicks: 15,
                xFracBps: -1, xStepBps: 3_072, entryOffsetFx: 0, hpScaleBps: S5_HP, path: 'spline', splineId: 'pincer_right_to_left',
                formationId: 4, formationBonusDrop: 'medal_cache' },
              { atTick: 48, enemyId: 'enemy_cryo_interceptor', count: 2, spacingTicks: 25,
                xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S5_HP,
                path: 'spline', splineId: 'uturn_center_left', coopOnly: true },
            ],
          },
          {
            weight: 1,
            events: [
              { atTick: 53, enemyId: 'enemy_red_blimp', count: 1, spacingTicks: 0,
                xFracBps: 7_000, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
              // Mine drone on a high hairpin seeding pass.
              { atTick: 19, enemyId: 'enemy_cryo_mine_drone', count: 1, spacingTicks: 0,
                xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S5_HP, path: 'spline', splineId: 'uturn_left_high' },
              { atTick: 10, enemyId: 'enemy_cryo_interceptor', count: 3, spacingTicks: 15,
                xFracBps: -1, xStepBps: -2_560, entryOffsetFx: 0, hpScaleBps: S5_HP, path: 'spline', splineId: 'pincer_left_to_right' },
              { atTick: 55, enemyId: 'enemy_cryo_interceptor', count: 2, spacingTicks: 25,
                xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S5_HP,
                path: 'spline', splineId: 'uturn_center_right', coopOnly: true },
            ],
          },
        ],
      },
    },

    /* ---- seg2: Radar Spire Crevasse Bridge (780t) ---- */
    {
      kind: 'fixed_set_piece',
      index: 2,
      durationTicks: 780,
      scrollSpeedFx: SCROLL_BASE_FX,
      events: [
        { atTick: 37, enemyId: 'enemy_radar_spire', count: 1, spacingTicks: 0,
          xFracBps: 7_600, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S5_HP, path: 'scroll_ground' },
        // Frostbound heavy landship (twin linked turrets on the painted sockets, west ice shelf).
        { atTick: 46, enemyId: 'enemy_heavy_landship', count: 1, spacingTicks: 0,
          xFracBps: 2_400, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S5_HP, path: 'scroll_ground',
          linkedTurrets: [{ offsetXFx: 0, offsetYFx: -3_840 }, { offsetXFx: 0, offsetYFx: 2_816 }] },
        // Glacier Heavy Gunship carrying a Medal Cache (supply-drop exempt).
        { atTick: 84, enemyId: 'enemy_glacier_gunship', count: 1, spacingTicks: 0,
          xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 6_144, hpScaleBps: 10_000,
          path: 'hover_then_leave', guaranteedDrop: 'medal_cache' },
        { atTick: 130, enemyId: 'enemy_fuel_depot', count: 1, spacingTicks: 0,
          xFracBps: 7_800, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        // Squadron 1: right-edge sweep flock (Squadron-Wipe -> medal cache).
        { atTick: 167, enemyId: 'enemy_cryo_interceptor', count: 4, spacingTicks: 18,
          xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S5_HP, path: 'spline', splineId: 'sweep_left_wave',
          formationId: 1, formationBonusDrop: 'medal_cache' },
        // Medal-cache mine drone on a low quarter-turn pass.
        { atTick: 218, enemyId: 'enemy_cryo_mine_drone', count: 1, spacingTicks: 0,
          xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S5_HP,
          path: 'spline', splineId: 'sweep_right_low', guaranteedDrop: 'medal_cache' },
        { atTick: 260, enemyId: 'enemy_turret_grid_node', count: 1, spacingTicks: 0,
          xFracBps: 7_200, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S5_HP, path: 'scroll_ground' },
        // Fuel Depot on west ice shelf (supply exempt; v0.6: Bomb Depots only in Sectors 2, 4, 6).
        { atTick: 297, enemyId: 'enemy_fuel_depot', count: 1, spacingTicks: 0,
          xFracBps: 2_200, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 330, enemyId: 'enemy_fuel_depot', count: 1, spacingTicks: 0,
          xFracBps: 2_800, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 371, enemyId: 'enemy_cryo_interceptor', count: 2, spacingTicks: 25,
          xFracBps: -1, xStepBps: -3_072, entryOffsetFx: 0, hpScaleBps: S5_HP,
          path: 'spline', splineId: 'flank_entry_left', minThreatRank: 1 },
        // Squadron 2: dual mirror dive hooks (one formationId across both flanks -> medal cache).
        { atTick: 385, enemyId: 'enemy_cryo_interceptor', count: 2, spacingTicks: 18,
          xFracBps: -1, xStepBps: 3_072, entryOffsetFx: 0, hpScaleBps: S5_HP, path: 'spline', splineId: 'dive_hook_left',
          formationId: 2, formationBonusDrop: 'medal_cache' },
        { atTick: 385, enemyId: 'enemy_cryo_interceptor', count: 2, spacingTicks: 18,
          xFracBps: -1, xStepBps: -3_072, entryOffsetFx: 0, hpScaleBps: S5_HP, path: 'spline', splineId: 'dive_hook_right',
          formationId: 2, formationBonusDrop: 'medal_cache' },
        { atTick: 450, enemyId: 'enemy_radar_spire', count: 1, spacingTicks: 0,
          xFracBps: 2_500, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S5_HP, path: 'scroll_ground' },
        // Glacier gunship on a low pincer run across the bridge (short arc, done before the crevasse transit).
        { atTick: 470, enemyId: 'enemy_glacier_gunship', count: 1, spacingTicks: 0,
          xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S5_HP, path: 'spline', splineId: 'pincer_left_to_right' },
        { atTick: 497, enemyId: 'enemy_cryo_mine_drone', count: 2, spacingTicks: 35,
          xFracBps: -1, xStepBps: 3_072, entryOffsetFx: 0, hpScaleBps: S5_HP, path: 'spline', splineId: 'uturn_right_high' },
        // Squadron 3: left-edge sweep flock (Squadron-Wipe -> medal cache).
        { atTick: 525, enemyId: 'enemy_cryo_interceptor', count: 7, spacingTicks: 10,
          xFracBps: -1, xStepBps: -2_048, entryOffsetFx: 0, hpScaleBps: S5_HP, path: 'spline', splineId: 'sweep_right_wave',
          formationId: 3, formationBonusDrop: 'medal_cache' },
        { atTick: 557, enemyId: 'enemy_turret_grid_node', count: 1, spacingTicks: 0,
          xFracBps: 7_500, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S5_HP, path: 'scroll_ground' },
        { atTick: 664, enemyId: 'enemy_cryo_interceptor', count: 4, spacingTicks: 18,
          xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S5_HP, path: 'spline', splineId: 'uturn_left_high' },
        { atTick: 729, enemyId: 'enemy_turret_grid_node', count: 1, spacingTicks: 0,
          xFracBps: 2_400, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S5_HP, path: 'scroll_ground' },
      ],
    },

    /* ---- seg3: elastic transit II — Crevasse Gauntlet (1 filler + 1 final, air only) ---- */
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
                { atTick: 37, enemyId: 'enemy_glacier_gunship', count: 1, spacingTicks: 0,
                  xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S5_HP, path: 'spline', splineId: 'pincer_left_to_right' },
                { atTick: 10, enemyId: 'enemy_cryo_interceptor', count: 3, spacingTicks: 15,
                  xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S5_HP, path: 'spline', splineId: 'pincer_right_to_left' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 10, enemyId: 'enemy_cryo_interceptor', count: 5, spacingTicks: 12,
                  xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S5_HP, path: 'spline', splineId: 'sweep_left_wave' },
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
              { atTick: 19, enemyId: 'enemy_cryo_mine_drone', count: 1, spacingTicks: 0,
                xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S5_HP, path: 'spline', splineId: 'pincer_right_to_left' },
              { atTick: 10, enemyId: 'enemy_cryo_interceptor', count: 3, spacingTicks: 14,
                xFracBps: -1, xStepBps: -2_560, entryOffsetFx: 0, hpScaleBps: S5_HP, path: 'spline', splineId: 'sweep_right_wave' },
              { atTick: 45, enemyId: 'enemy_cryo_interceptor', count: 1, spacingTicks: 0,
                xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S5_HP,
                path: 'spline', splineId: 'uturn_left_high', minThreatRank: 2 },
              { atTick: 55, enemyId: 'enemy_cryo_interceptor', count: 2, spacingTicks: 25,
                xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S5_HP,
                path: 'spline', splineId: 'uturn_center_left', coopOnly: true },
            ],
          },
          {
            weight: 1,
            events: [
              { atTick: 53, enemyId: 'enemy_red_blimp', count: 1, spacingTicks: 0,
                xFracBps: 7_000, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
              { atTick: 10, enemyId: 'enemy_cryo_interceptor', count: 4, spacingTicks: 14,
                xFracBps: -1, xStepBps: -2_560, entryOffsetFx: 0, hpScaleBps: S5_HP, path: 'spline', splineId: 'sweep_right_wave' },
              { atTick: 40, enemyId: 'enemy_cryo_mine_drone', count: 1, spacingTicks: 0,
                xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S5_HP,
                path: 'spline', splineId: 'pincer_right_to_left', minThreatRank: 2 },
              { atTick: 55, enemyId: 'enemy_cryo_interceptor', count: 2, spacingTicks: 25,
                xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S5_HP,
                path: 'spline', splineId: 'sweep_left_wave', coopOnly: true },
            ],
          },
        ],
      },
    },

    /* ---- seg4: Arctic Citadel Grid & Glacier Command Mini-Boss (840t) ---- */
    {
      kind: 'fixed_set_piece',
      index: 4,
      durationTicks: 840,
      scrollSpeedFx: SCROLL_BASE_FX,
      events: [
        { atTick: 37, enemyId: 'enemy_radar_spire', count: 1, spacingTicks: 0,
          xFracBps: 2_400, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S5_HP, path: 'scroll_ground' },
        // Frozen airbase hangar (destructible landmark, east shelf).
        { atTick: 47, enemyId: 'enemy_destructible_hangar', count: 1, spacingTicks: 0,
          xFracBps: 7_600, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S5_HP, path: 'scroll_ground' },
        { atTick: 93, enemyId: 'enemy_fuel_depot', count: 1, spacingTicks: 0,
          xFracBps: 7_400, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000,
          path: 'scroll_ground', guaranteedDrop: 'medal_cache' },
        // Armored Zeppelin -> medal cache (v0.9 g1: Module crates fly in S2 / S4 / S6 only; exempt from HP scale).
        { atTick: 145, enemyId: 'enemy_retrofit_zeppelin', count: 1, spacingTicks: 0,
          xFracBps: 7_200, xStepBps: 0, entryOffsetFx: 6_144, hpScaleBps: 10_000, path: 'hover_then_leave',
          guaranteedDrop: 'medal_cache' },
        // Aerial Super Bomber gauntlet: left-edge five-leg cruise sweep (launched early so its long arc clears
        // before the Frozen Approach transit).
        { atTick: 160, enemyId: 'enemy_super_bomber', count: 1, spacingTicks: 0,
          xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S5_HP, path: 'spline', splineId: 'bomber_cruise_sweep' },
        { atTick: 205, enemyId: 'enemy_fuel_depot', count: 1, spacingTicks: 0,
          xFracBps: 2_300, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 243, enemyId: 'enemy_turret_grid_node', count: 1, spacingTicks: 0,
          xFracBps: 7_500, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S5_HP, path: 'scroll_ground' },
        // Squadron 1: sine-wave S-curve flock (Squadron-Wipe -> medal cache).
        { atTick: 294, enemyId: 'enemy_cryo_interceptor', count: 4, spacingTicks: 18,
          xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S5_HP, path: 'spline', splineId: 's_curve_left',
          formationId: 1, formationBonusDrop: 'medal_cache' },
        { atTick: 359, enemyId: 'enemy_radar_spire', count: 1, spacingTicks: 0,
          xFracBps: 2_600, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S5_HP, path: 'scroll_ground' },
        // S5 Elite Mini-Boss: Glacier Command Gunship (2,080 HP, <= 12s par TTK).
        { atTick: 420, enemyId: 'enemy_glacier_gunship', count: 1, spacingTicks: 0,
          xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 6_144, hpScaleBps: 65_000,
          path: 'hover_then_leave', isMiniBoss: true, guaranteedDrop: 'medal_cache' },
        { atTick: 462, enemyId: 'enemy_cryo_mine_drone', count: 2, spacingTicks: 45,
          xFracBps: -1, xStepBps: 3_072, entryOffsetFx: 0, hpScaleBps: S5_HP, path: 'spline', splineId: 'flank_entry_right' },
        // Squadron 2: mirror barrel loops, cw + ccw (one formationId -> medal cache).
        { atTick: 523, enemyId: 'enemy_cryo_interceptor', count: 2, spacingTicks: 18,
          xFracBps: -1, xStepBps: 3_072, entryOffsetFx: 0, hpScaleBps: S5_HP, path: 'spline', splineId: 'ace_loop_cw',
          formationId: 2, formationBonusDrop: 'medal_cache' },
        { atTick: 523, enemyId: 'enemy_cryo_interceptor', count: 2, spacingTicks: 18,
          xFracBps: -1, xStepBps: -3_072, entryOffsetFx: 0, hpScaleBps: S5_HP, path: 'spline', splineId: 'ace_loop_ccw',
          formationId: 2, formationBonusDrop: 'medal_cache' },
        // Squadron 3: right-edge sweep flock (Squadron-Wipe -> medal cache).
        { atTick: 555, enemyId: 'enemy_cryo_interceptor', count: 7, spacingTicks: 10,
          xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S5_HP, path: 'spline', splineId: 'sweep_left_wave',
          formationId: 3, formationBonusDrop: 'medal_cache' },
        { atTick: 593, enemyId: 'enemy_turret_grid_node', count: 1, spacingTicks: 0,
          xFracBps: 7_400, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S5_HP, path: 'scroll_ground' },
        { atTick: 639, enemyId: 'enemy_radar_spire', count: 1, spacingTicks: 0,
          xFracBps: 2_500, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S5_HP, path: 'scroll_ground' },
        { atTick: 695, enemyId: 'enemy_cryo_mine_drone', count: 2, spacingTicks: 35,
          xFracBps: -1, xStepBps: 3_072, entryOffsetFx: 0, hpScaleBps: S5_HP, path: 'spline', splineId: 'uturn_left_high' },
        { atTick: 756, enemyId: 'enemy_cryo_interceptor', count: 4, spacingTicks: 16,
          xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S5_HP, path: 'spline', splineId: 'sweep_left_wave' },
      ],
    },

    /* ---- seg5: elastic transit III — Frozen Approach (1 filler + 1 final, air only) ---- */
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
                { atTick: 10, enemyId: 'enemy_cryo_interceptor', count: 5, spacingTicks: 12,
                  xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S5_HP, path: 'spline', splineId: 'sweep_left_wave' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 37, enemyId: 'enemy_glacier_gunship', count: 1, spacingTicks: 0,
                  xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S5_HP, path: 'spline', splineId: 'pincer_left_to_right' },
                { atTick: 10, enemyId: 'enemy_cryo_interceptor', count: 4, spacingTicks: 15,
                  xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S5_HP, path: 'spline', splineId: 'pincer_right_to_left' },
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
              // Red Blimp #4 -> guaranteed Power pickup before S-5 Cryo-Carrier.
              { atTick: 53, enemyId: 'enemy_red_blimp', count: 1, spacingTicks: 0,
                xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
              { atTick: 10, enemyId: 'enemy_cryo_interceptor', count: 4, spacingTicks: 14,
                xFracBps: -1, xStepBps: -2_560, entryOffsetFx: 0, hpScaleBps: S5_HP, path: 'spline', splineId: 'sweep_right_wave' },
              { atTick: 40, enemyId: 'enemy_cryo_mine_drone', count: 1, spacingTicks: 0,
                xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S5_HP,
                path: 'spline', splineId: 'uturn_right_high', minThreatRank: 1 },
              { atTick: 55, enemyId: 'enemy_cryo_interceptor', count: 2, spacingTicks: 25,
                xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S5_HP,
                path: 'spline', splineId: 'uturn_center_left', coopOnly: true },
            ],
          },
          {
            weight: 1,
            events: [
              { atTick: 53, enemyId: 'enemy_red_blimp', count: 1, spacingTicks: 0,
                xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
              // Mine drone on a high hairpin seeding pass.
              { atTick: 19, enemyId: 'enemy_cryo_mine_drone', count: 1, spacingTicks: 0,
                xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S5_HP, path: 'spline', splineId: 'uturn_right_high' },
              { atTick: 10, enemyId: 'enemy_cryo_interceptor', count: 3, spacingTicks: 16,
                xFracBps: -1, xStepBps: -2_560, entryOffsetFx: 0, hpScaleBps: S5_HP, path: 'spline', splineId: 'sweep_right_wave' },
              { atTick: 55, enemyId: 'enemy_cryo_interceptor', count: 2, spacingTicks: 25,
                xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S5_HP,
                path: 'spline', splineId: 'sweep_left_wave', coopOnly: true },
            ],
          },
        ],
      },
    },

    /* ---- seg6: Cryo-Carrier Staging Shelf (720t, breather tail) ---- */
    {
      kind: 'fixed_set_piece',
      index: 6,
      durationTicks: 720,
      scrollSpeedFx: SCROLL_BASE_FX,
      isBreatherTail: true,
      events: [
        { atTick: 37, enemyId: 'enemy_radar_spire', count: 1, spacingTicks: 0,
          xFracBps: 2_400, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S5_HP, path: 'scroll_ground' },
        // Frostbound heavy landship (twin linked turrets on the painted sockets, east shelf).
        { atTick: 42, enemyId: 'enemy_heavy_landship', count: 1, spacingTicks: 0,
          xFracBps: 7_600, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S5_HP, path: 'scroll_ground',
          linkedTurrets: [{ offsetXFx: 0, offsetYFx: -3_840 }, { offsetXFx: 0, offsetYFx: 2_816 }] },
        // Aerial Super Bomber gauntlet: top-entry cruise that parks for a 2 s broadside.
        { atTick: 178, enemyId: 'enemy_super_bomber', count: 1, spacingTicks: 0,
          xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S5_HP, path: 'spline', splineId: 'bomber_pause_broadside' },
        { atTick: 88, enemyId: 'enemy_turret_grid_node', count: 1, spacingTicks: 0,
          xFracBps: 2_800, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S5_HP, path: 'scroll_ground' },
        { atTick: 120, enemyId: 'enemy_fuel_depot', count: 1, spacingTicks: 0,
          xFracBps: 7_800, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 162, enemyId: 'enemy_glacier_gunship', count: 1, spacingTicks: 0,
          xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S5_HP, path: 'spline', splineId: 'bomber_cruise_sweep' },
        { atTick: 185, enemyId: 'enemy_cryo_interceptor', count: 7, spacingTicks: 10,
          xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S5_HP, path: 'spline', splineId: 's_curve_right' },
        { atTick: 212, enemyId: 'enemy_turret_grid_node', count: 1, spacingTicks: 0,
          xFracBps: 7_200, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S5_HP, path: 'scroll_ground' },
        // Squadron 1: right-edge sweep flock (Squadron-Wipe -> medal cache).
        { atTick: 258, enemyId: 'enemy_cryo_interceptor', count: 4, spacingTicks: 18,
          xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S5_HP, path: 'spline', splineId: 'sweep_left_wave',
          formationId: 1, formationBonusDrop: 'medal_cache' },
        { atTick: 318, enemyId: 'enemy_cryo_mine_drone', count: 2, spacingTicks: 45,
          xFracBps: -1, xStepBps: 3_072, entryOffsetFx: 0, hpScaleBps: S5_HP, path: 'spline', splineId: 'rear_climb_left' },
        { atTick: 378, enemyId: 'enemy_radar_spire', count: 1, spacingTicks: 0,
          xFracBps: 2_400, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S5_HP, path: 'scroll_ground' },
        // Squadron 2: dual mirror pincers (one formationId across both flanks -> medal cache).
        { atTick: 425, enemyId: 'enemy_cryo_interceptor', count: 2, spacingTicks: 18,
          xFracBps: -1, xStepBps: -3_072, entryOffsetFx: 0, hpScaleBps: S5_HP, path: 'spline', splineId: 'pincer_left_to_right',
          formationId: 2, formationBonusDrop: 'medal_cache' },
        { atTick: 425, enemyId: 'enemy_cryo_interceptor', count: 2, spacingTicks: 18,
          xFracBps: -1, xStepBps: 3_072, entryOffsetFx: 0, hpScaleBps: S5_HP, path: 'spline', splineId: 'pincer_right_to_left',
          formationId: 2, formationBonusDrop: 'medal_cache' },
        { atTick: 485, enemyId: 'enemy_glacier_gunship', count: 1, spacingTicks: 0,
          xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S5_HP, path: 'spline', splineId: 'bomber_cruise_sweep' },
        // Squadron 3: left-edge sweep flock (Squadron-Wipe -> medal cache).
        { atTick: 512, enemyId: 'enemy_cryo_interceptor', count: 7, spacingTicks: 10,
          xFracBps: -1, xStepBps: -2_048, entryOffsetFx: 0, hpScaleBps: S5_HP, path: 'spline', splineId: 'sweep_right_wave',
          formationId: 3, formationBonusDrop: 'medal_cache' },
        { atTick: 545, enemyId: 'enemy_turret_grid_node', count: 1, spacingTicks: 0,
          xFracBps: 7_400, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S5_HP, path: 'scroll_ground' },
        { atTick: 595, enemyId: 'enemy_cryo_mine_drone', count: 2, spacingTicks: 45,
          xFracBps: -1, xStepBps: 3_072, entryOffsetFx: 0, hpScaleBps: S5_HP, path: 'spline', splineId: 'flank_entry_right' },
        { atTick: 651, enemyId: 'enemy_cryo_interceptor', count: 4, spacingTicks: 16,
          xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S5_HP, path: 'spline', splineId: 'uturn_center_right' },
      ],
    },

    /* ---- seg7: Boss Warning -> Cryo-Carrier Vanguard ---- */
    {
      kind: 'boss',
      index: 7,
      bossId: 'boss_s5_cryo_carrier',
      entryTicks: 120,
    },
  ],
};
