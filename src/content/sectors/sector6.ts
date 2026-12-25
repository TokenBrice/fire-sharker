// Fire Sharker v0.6 — Sector 6 "Sky Citadel Otakebi" stage script (Act III, 1.25x HP).
//
// Elastic-Invariant Surface-Safe X-Corridors (LOCKED CONTRACT):
//   - seg 0..1 = parting clouds ('cloud_abyss'): ZERO ground spawns!
//   - seg 2..5 = Sky Citadel Fortress 'deck' spanning x in [28, 242] px.
//     ALL S6 ground enemies (incl. heavy landships & destructible hangars) spawn strictly on seg 2 & seg 4 inside
//     x in [48, 222] px (xFracBps 1_800..8_200), with atTick >= 60 on seg 2 and moveSpeedFx: 0.
//     Heavy landships & hangars stay inside the armored deck band x in [65, 205] px (xFracBps 2_400..7_600).
//   - seg 6..7 = 'cloud_abyss': ZERO ground spawns!
//   - Fixed total (D-082 Wave 3F Contract #2): 810 + 810 + 870 + 750 = 3_240t (54.0s).
//   - 1 Elite Mini-Boss on seg 4 (Otakebi Dread-Frigate, isMiniBoss: true, <= 12s par TTK).
//   - 4 stage P drops (+ 1 Boss Ph2 Recovery Blimp = 5 P total).
//
// Wave 3B Toaplan Level Engine choreography:
//   - Every air wave flies a piecewise spline (`path: 'spline'`, `xFracBps: -1` -> authored entry).
//   - Squadron-Wipe Bonuses: per-segment formationId 1..3 (mirror pincers / loops share one id) -> medal_cache.
//   - Heavy set pieces: 5 destructible hangars + 2 twin-turret landships (seg 2 / seg 4 deck), 2 super bombers
//     (parting-clouds cruise sweep seg 0, pause broadside seg 6 final gauntlet), Sky Citadel frigate squadrons
//     cruising the cloud breaks (seg 0 / seg 6) and deck fuel caches along the aft armor bands.
//
// Wave 3F needle-attrition audit (Checkpoint Council 3 P0 — 65 average deaths, 55/65 from needles):
//   - Aegis Ace trains are capped at 5 ships on 15t spacing (never 7-wide needle walls) and no more than ~8 aces
//     ever fire together: a mirror pincer, a rail-drone pair and an ace train never open fire in the same beat.
//   - Needle squads fly the high arcs (sweeps, hairpins, side pincers); low flank / rear-climb / dive-hook
//     ambushes are reserved for one deck pincer at a time. Rail drones patrol on hairpins above the flight line.
//   - Slow capital ships (super bombers, sky frigates) launch in the first half of each fixed act so their long
//     cruise arcs are done before the next elastic transit; every elastic filler / final flies a short 240..330t
//     exit path with its Red Blimp arriving early, so transits clear ~4-6s faster without cutting density.
import { SCROLL_BASE_FX, SCROLL_ELASTIC_MAX_FX, TERRAIN_TILE_FX } from '../../sim/constants';
import type { SectorDef } from '../types';

const S6_HP = 12_500; // 1.25x combat HP (exempt: supply caches, P-carriers, Armored Zeppelin)

export const SECTOR_6: SectorDef = {
  id: 'sec_6_sky_citadel',
  index: 5,
  actIndex: 3,
  trackId: 'bgm_sector6',
  bossTrackId: 'bgm_boss_otakebi',
  techTier: 3,
  bossId: 'boss_s6_otakebi',
  /** 10-sector locked stage boss HP multiplier → 18,600 HP effective Refit boss HP (monotonic S1 → S10). */
  bossHpMultBps: 7_500,
  clearNoHitBonusScore: 10,
  clearXpReward: 300,
  // Last approach only. The heavy ships leave under power after their opening volleys.
  // The final ace flybys have cold guns and cross the field before the boss warning.
  customFlightPaths: [
    {
      id: 'frigate_breakaway', startXFx: -4_096, startYFx: 15_360,
      steps: [
        { angle1024: 48, durationTicks: 180, speedBps: 15_000, fireActive: true },
        { angle1024: 0, durationTicks: 160, speedBps: 20_000 },
      ],
    },
    {
      id: 'bomber_breakaway', startXFx: 34_560, startYFx: -3_072,
      steps: [
        { angle1024: 256, durationTicks: 90, speedBps: 15_000 },
        { angle1024: 128, durationTicks: 120, pause: true, fireActive: true },
        { angle1024: 0, durationTicks: 180, speedBps: 20_000 },
      ],
    },
    { id: 'ace_flyby_right', startXFx: -3_072, startYFx: 20_480, steps: [{ angle1024: 32, durationTicks: 120, speedBps: 16_000 }] },
    { id: 'ace_flyby_left', startXFx: 72_192, startYFx: 30_720, steps: [{ angle1024: 480, durationTicks: 90, speedBps: 23_000 }] },
    // Starboard lower cloud-break sweep (mirror of `bomber_cruise_sweep` on a lower Y band so port & starboard capital ships stay clear).
    {
      id: 'bomber_cruise_sweep_right', startXFx: 73_216, startYFx: 48_128,
      steps: [
        { angle1024: 512, durationTicks: 90, fireActive: true, speedBps: 10_000 },
        { angle1024: 512, durationTicks: 90, fireActive: true, speedBps: 10_000 },
        { angle1024: 496, durationTicks: 90, fireActive: true, speedBps: 10_000 },
        { angle1024: 480, durationTicks: 90, fireActive: true, speedBps: 10_000 },
        { angle1024: 464, durationTicks: 90, fireActive: true, speedBps: 10_000 },
      ],
    },
  ],
  segments: [
    /* ---- seg0: Parting Clouds Ascent (810t, 'cloud_abyss', ZERO ground spawns) ---- */
    {
      kind: 'fixed_set_piece',
      index: 0,
      durationTicks: 810,
      scrollSpeedFx: SCROLL_BASE_FX,
      events: [
        // Squadron 1: left-edge sweep flock (Squadron-Wipe -> medal cache).
        { atTick: 23, enemyId: 'enemy_aegis_ace', count: 4, spacingTicks: 20,
          xFracBps: -1, xStepBps: -2_560, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'spline', splineId: 'sweep_right_wave',
          formationId: 1, formationBonusDrop: 'medal_cache' },
        // Citadel carrier launch through the parting clouds: three frigates spaced cleanly in a left-edge cruise.
        { atTick: 97, enemyId: 'enemy_sky_frigate', count: 3, spacingTicks: 75,
          xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'spline', splineId: 'bomber_cruise_sweep' },
        // Rail drone pair on a high hairpin patrol above the cloud break.
        { atTick: 70, enemyId: 'enemy_citadel_rail_drone', count: 2, spacingTicks: 40,
          xFracBps: -1, xStepBps: 3_072, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'spline', splineId: 'uturn_center_left' },
        { atTick: 98, enemyId: 'enemy_aegis_ace', count: 2, spacingTicks: 35,
          xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'spline', splineId: 'sweep_left_wave',
          coopOnly: true },
        // Starboard frigate leading the lower right-edge cloud-break sweep ahead of the slower Super Bomber.
        { atTick: 113, enemyId: 'enemy_sky_frigate', count: 1, spacingTicks: 0,
          xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'spline', splineId: 'custom:4' },
        // Red Blimp #1 -> guaranteed Power pickup (clear starboard upper lane away from both cruise sweeps).
        { atTick: 190, enemyId: 'enemy_red_blimp', count: 1, spacingTicks: 0,
          xFracBps: 7_800, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
        // Aerial Super Bomber gauntlet: starboard five-leg cruise sweep trailing the lead frigate (launched early
        // so its long arc has left the field before the Cloud Sea Break transit).
        { atTick: 215, enemyId: 'enemy_super_bomber', count: 1, spacingTicks: 0,
          xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'spline', splineId: 'custom:4' },
        // Squadron 2: counter-clockwise barrel-loop aces (Squadron-Wipe -> medal cache).
        { atTick: 242, enemyId: 'enemy_aegis_ace', count: 4, spacingTicks: 18,
          xFracBps: -1, xStepBps: 3_072, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'spline', splineId: 'ace_loop_ccw',
          formationId: 2, formationBonusDrop: 'medal_cache' },
        { atTick: 307, enemyId: 'enemy_citadel_rail_drone', count: 2, spacingTicks: 40,
          xFracBps: -1, xStepBps: 3_072, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'spline', splineId: 'uturn_right_high' },
        { atTick: 450, enemyId: 'enemy_aegis_ace', count: 3, spacingTicks: 18,
          xFracBps: -1, xStepBps: -2_560, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'spline', splineId: 'pincer_dive_left' },
        // Squadron 3: high hairpin U-turn aces (Squadron-Wipe -> medal cache), with a rail pair on the opposite hairpin.
        { atTick: 560, enemyId: 'enemy_aegis_ace', count: 5, spacingTicks: 18,
          xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'spline', splineId: 'uturn_right_high',
          formationId: 3, formationBonusDrop: 'medal_cache' },
        { atTick: 560, enemyId: 'enemy_citadel_rail_drone', count: 2, spacingTicks: 30,
          xFracBps: -1, xStepBps: -3_072, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'spline', splineId: 'uturn_center_left' },
        // Mirror breakaway pincers peeling off both flanks.
        { atTick: 750, enemyId: 'enemy_aegis_ace', count: 1, spacingTicks: 0,
          xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'spline', splineId: 'pincer_left_to_right' },
        { atTick: 750, enemyId: 'enemy_aegis_ace', count: 1, spacingTicks: 0,
          xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'spline', splineId: 'pincer_right_to_left' },
      ],
    },

    /* ---- seg1: elastic transit I — Cloud Sea Break (1 filler + 1 final, air only) ---- */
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
                // Citadel ace pincer off the starboard wave tops, with a high hairpin rail drone trailing.
                { atTick: 10, enemyId: 'enemy_aegis_ace', count: 4, spacingTicks: 12,
                  xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'spline', splineId: 'pincer_right_to_left' },
                { atTick: 30, enemyId: 'enemy_citadel_rail_drone', count: 1, spacingTicks: 0,
                  xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'spline', splineId: 'uturn_right_high' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 10, enemyId: 'enemy_aegis_ace', count: 4, spacingTicks: 12,
                  xFracBps: -1, xStepBps: -2_048, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'spline', splineId: 'pincer_left_to_right' },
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
              { atTick: 10, enemyId: 'enemy_aegis_ace', count: 4, spacingTicks: 12,
                xFracBps: -1, xStepBps: -2_560, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'spline', splineId: 'pincer_left_to_right' },
              { atTick: 45, enemyId: 'enemy_aegis_ace', count: 2, spacingTicks: 25,
                xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S6_HP,
                path: 'spline', splineId: 'uturn_center_right', coopOnly: true },
            ],
          },
          {
            weight: 1,
            events: [
              { atTick: 53, enemyId: 'enemy_red_blimp', count: 1, spacingTicks: 0,
                xFracBps: 7_000, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
              // Rail drone on a high hairpin patrol above the starboard lobe.
              { atTick: 27, enemyId: 'enemy_citadel_rail_drone', count: 1, spacingTicks: 0,
                xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'spline', splineId: 'uturn_right_high' },
              { atTick: 10, enemyId: 'enemy_aegis_ace', count: 3, spacingTicks: 15,
                xFracBps: -1, xStepBps: -2_560, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'spline', splineId: 'sweep_right_wave' },
              { atTick: 55, enemyId: 'enemy_aegis_ace', count: 2, spacingTicks: 25,
                xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S6_HP,
                path: 'spline', splineId: 'sweep_left_wave', coopOnly: true },
            ],
          },
        ],
      },
    },

    /* ---- seg2: Sky Citadel Outer Deck (810t, air <= 45t, ground >= 60t & x in [48, 222] px) ---- */
    {
      kind: 'fixed_set_piece',
      index: 2,
      durationTicks: 810,
      scrollSpeedFx: SCROLL_BASE_FX,
      events: [
        // Air vanguard atTick 19 satisfies post-elastic <= 45t while all ground deck turrets start >= 60t!
        { atTick: 19, enemyId: 'enemy_aegis_ace', count: 3, spacingTicks: 20,
          xFracBps: -1, xStepBps: -2_560, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'spline', splineId: 'sweep_right_wave' },
        { atTick: 60, enemyId: 'enemy_citadel_flak_turret', count: 1, spacingTicks: 0,
          xFracBps: 2_500, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'scroll_ground' },
        { atTick: 74, enemyId: 'enemy_citadel_flak_turret', count: 1, spacingTicks: 0,
          xFracBps: 7_500, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'scroll_ground' },
        { atTick: 93, enemyId: 'enemy_sky_frigate', count: 1, spacingTicks: 0,
          xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 6_144, hpScaleBps: 10_000,
          path: 'hover_then_leave', guaranteedDrop: 'medal_cache' },
        // Citadel frigate cruising the outer deck early, so its long arc clears before the Superstructure transit.
        { atTick: 110, enemyId: 'enemy_sky_frigate', count: 1, spacingTicks: 0,
          xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'spline', splineId: 'bomber_cruise_sweep' },
        { atTick: 130, enemyId: 'enemy_fuel_depot', count: 1, spacingTicks: 0,
          xFracBps: 3_000, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 172, enemyId: 'enemy_citadel_rail_drone', count: 2, spacingTicks: 40,
          xFracBps: -1, xStepBps: -3_072, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'spline', splineId: 'uturn_center_left' },
        // Squadron 1: left-edge sweep flock in a 5-ship / 15t train (Squadron-Wipe -> medal cache).
        { atTick: 200, enemyId: 'enemy_aegis_ace', count: 5, spacingTicks: 15,
          xFracBps: -1, xStepBps: -2_048, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'spline', splineId: 'sweep_right_wave',
          formationId: 1, formationBonusDrop: 'medal_cache' },
        { atTick: 228, enemyId: 'enemy_citadel_flak_turret', count: 1, spacingTicks: 0,
          xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'scroll_ground' },
        { atTick: 265, enemyId: 'enemy_bomb_depot', count: 1, spacingTicks: 0,
          xFracBps: 7_400, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 298, enemyId: 'enemy_fuel_depot', count: 1, spacingTicks: 0,
          xFracBps: 2_600, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        // Citadel Deck heavy landship (twin linked turrets on the painted sockets, port armor band).
        { atTick: 326, enemyId: 'enemy_heavy_landship', count: 1, spacingTicks: 0,
          xFracBps: 3_000, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'scroll_ground',
          linkedTurrets: [{ offsetXFx: 0, offsetYFx: -3_840 }, { offsetXFx: 0, offsetYFx: 2_816 }] },
        { atTick: 335, enemyId: 'enemy_aegis_ace', count: 2, spacingTicks: 25,
          xFracBps: -1, xStepBps: 3_072, entryOffsetFx: 0, hpScaleBps: S6_HP,
          path: 'spline', splineId: 'uturn_center_right', minThreatRank: 1 },
        { atTick: 360, enemyId: 'enemy_fuel_depot', count: 2, spacingTicks: 60,
          xFracBps: 6_800, xStepBps: -2_200, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 414, enemyId: 'enemy_citadel_flak_turret', count: 2, spacingTicks: 50,
          xFracBps: 2_400, xStepBps: 5_200, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'scroll_ground' },
        // Citadel Deck destructible hangar (starboard armor band, spaced clear of the t=464 flak turret).
        { atTick: 494, enemyId: 'enemy_destructible_hangar', count: 1, spacingTicks: 0,
          xFracBps: 7_600, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'scroll_ground' },
        // Deck pincer dive after the sweep flock has left (never two ace squads firing together).
        { atTick: 520, enemyId: 'enemy_aegis_ace', count: 3, spacingTicks: 18,
          xFracBps: -1, xStepBps: -2_560, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'spline', splineId: 'pincer_dive_left' },
        { atTick: 540, enemyId: 'enemy_citadel_flak_turret', count: 1, spacingTicks: 0,
          xFracBps: 2_600, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'scroll_ground' },
        { atTick: 587, enemyId: 'enemy_citadel_flak_turret', count: 1, spacingTicks: 0,
          xFracBps: 7_200, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'scroll_ground' },
        // Starboard deck fuel depot pair (supply caches on the aft deck).
        { atTick: 610, enemyId: 'enemy_fuel_depot', count: 2, spacingTicks: 60,
          xFracBps: 7_200, xStepBps: -4_000, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        // Squadron 2: high hairpin U-turn aces (Squadron-Wipe -> medal cache).
        { atTick: 638, enemyId: 'enemy_aegis_ace', count: 4, spacingTicks: 18,
          xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'spline', splineId: 'uturn_left_high',
          formationId: 2, formationBonusDrop: 'medal_cache' },
        // Citadel Deck destructible hangar (port armor band).
        { atTick: 703, enemyId: 'enemy_destructible_hangar', count: 1, spacingTicks: 0,
          xFracBps: 2_800, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'scroll_ground' },
        { atTick: 745, enemyId: 'enemy_aegis_ace', count: 4, spacingTicks: 15,
          xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'spline', splineId: 'uturn_right_high' },
      ],
    },

    /* ---- seg3: elastic transit II — Citadel Superstructure (1 filler + 1 final, air only) ---- */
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
                { atTick: 27, enemyId: 'enemy_citadel_rail_drone', count: 1, spacingTicks: 0,
                  xFracBps: -1, xStepBps: 3_072, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'spline', splineId: 'uturn_right_high' },
                { atTick: 10, enemyId: 'enemy_aegis_ace', count: 4, spacingTicks: 12,
                  xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'spline', splineId: 'pincer_right_to_left' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 10, enemyId: 'enemy_aegis_ace', count: 4, spacingTicks: 12,
                  xFracBps: -1, xStepBps: -2_560, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'spline', splineId: 'pincer_left_to_right' },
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
              { atTick: 27, enemyId: 'enemy_citadel_rail_drone', count: 1, spacingTicks: 0,
                xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'spline', splineId: 'uturn_right_high' },
              { atTick: 10, enemyId: 'enemy_aegis_ace', count: 4, spacingTicks: 12,
                xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'spline', splineId: 'pincer_right_to_left' },
              { atTick: 45, enemyId: 'enemy_aegis_ace', count: 1, spacingTicks: 0,
                xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S6_HP,
                path: 'spline', splineId: 'uturn_center_left', minThreatRank: 2 },
              { atTick: 55, enemyId: 'enemy_aegis_ace', count: 2, spacingTicks: 25,
                xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S6_HP,
                path: 'spline', splineId: 'uturn_center_left', coopOnly: true },
            ],
          },
          {
            weight: 1,
            events: [
              { atTick: 53, enemyId: 'enemy_red_blimp', count: 1, spacingTicks: 0,
                xFracBps: 7_000, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
              { atTick: 10, enemyId: 'enemy_aegis_ace', count: 4, spacingTicks: 12,
                xFracBps: -1, xStepBps: -2_560, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'spline', splineId: 'pincer_left_to_right' },
              { atTick: 40, enemyId: 'enemy_citadel_rail_drone', count: 1, spacingTicks: 0,
                xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S6_HP,
                path: 'spline', splineId: 'uturn_center_left', minThreatRank: 2 },
              { atTick: 55, enemyId: 'enemy_aegis_ace', count: 2, spacingTicks: 25,
                xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S6_HP,
                path: 'spline', splineId: 'sweep_left_wave', coopOnly: true },
            ],
          },
        ],
      },
    },

    /* ---- seg4: Citadel Command Deck & Otakebi Dread-Frigate Mini-Boss (870t) ---- */
    {
      kind: 'fixed_set_piece',
      index: 4,
      durationTicks: 870,
      scrollSpeedFx: SCROLL_BASE_FX,
      events: [
        { atTick: 29, enemyId: 'enemy_citadel_flak_turret', count: 1, spacingTicks: 0,
          xFracBps: 2_600, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'scroll_ground' },
        // Citadel Deck destructible hangar (starboard armor band).
        { atTick: 47, enemyId: 'enemy_destructible_hangar', count: 1, spacingTicks: 0,
          xFracBps: 7_400, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'scroll_ground' },
        { atTick: 89, enemyId: 'enemy_fuel_depot', count: 1, spacingTicks: 0,
          xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000,
          path: 'scroll_ground', guaranteedDrop: 'medal_cache' },
        // High-Altitude Armored Zeppelin -> guaranteed module crate (exempt, clear of starboard mini-boss hover lane).
        { atTick: 120, enemyId: 'enemy_retrofit_zeppelin', count: 1, spacingTicks: 0,
          xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 6_144, hpScaleBps: 10_000, path: 'hover_then_leave' },
        // Squadron 1: left-edge sweep flock (Squadron-Wipe -> medal cache).
        { atTick: 190, enemyId: 'enemy_aegis_ace', count: 4, spacingTicks: 18,
          xFracBps: -1, xStepBps: -2_560, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'spline', splineId: 'sweep_right_wave',
          formationId: 1, formationBonusDrop: 'medal_cache' },
        { atTick: 206, enemyId: 'enemy_fuel_depot', count: 1, spacingTicks: 0,
          xFracBps: 2_800, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 243, enemyId: 'enemy_citadel_flak_turret', count: 1, spacingTicks: 0,
          xFracBps: 7_200, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'scroll_ground' },
        { atTick: 260, enemyId: 'enemy_citadel_rail_drone', count: 2, spacingTicks: 40,
          xFracBps: -1, xStepBps: 3_072, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'spline', splineId: 'uturn_center_right' },
        { atTick: 330, enemyId: 'enemy_fuel_depot', count: 1, spacingTicks: 0,
          xFracBps: 6_800, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        // Citadel Deck flak battery pair screening the command deck approach.
        { atTick: 330, enemyId: 'enemy_citadel_flak_turret', count: 2, spacingTicks: 50,
          xFracBps: 2_400, xStepBps: 5_200, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'scroll_ground' },
        // Mirror hairpin loops ahead of the mini-boss: one pair left, one pair right (short 100t firing pass).
        { atTick: 350, enemyId: 'enemy_aegis_ace', count: 2, spacingTicks: 18,
          xFracBps: -1, xStepBps: 3_072, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'spline', splineId: 'uturn_center_left' },
        { atTick: 350, enemyId: 'enemy_aegis_ace', count: 2, spacingTicks: 18,
          xFracBps: -1, xStepBps: -3_072, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'spline', splineId: 'uturn_center_right' },
        // Citadel Deck heavy landship (twin linked turrets on the painted sockets, port armor band).
        { atTick: 355, enemyId: 'enemy_heavy_landship', count: 1, spacingTicks: 0,
          xFracBps: 2_600, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'scroll_ground',
          linkedTurrets: [{ offsetXFx: 0, offsetYFx: -3_840 }, { offsetXFx: 0, offsetYFx: 2_816 }] },
        // S6 Elite Mini-Boss: Otakebi Dread-Frigate (2,380 HP, <= 12s par TTK, starboard hover lane clear of Zeppelin).
        { atTick: 421, enemyId: 'enemy_sky_frigate', count: 1, spacingTicks: 0,
          xFracBps: 7_200, xStepBps: 0, entryOffsetFx: 6_144, hpScaleBps: 85_000,
          path: 'hover_then_leave', isMiniBoss: true, guaranteedDrop: 'medal_cache' },
        { atTick: 470, enemyId: 'enemy_fuel_depot', count: 1, spacingTicks: 0,
          xFracBps: 6_500, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        // Squadron 2: mirror breakaway pincers off both flanks (one formationId -> medal cache).
        { atTick: 470, enemyId: 'enemy_aegis_ace', count: 1, spacingTicks: 0,
          xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'spline', splineId: 'pincer_left_to_right',
          formationId: 2, formationBonusDrop: 'medal_cache' },
        { atTick: 470, enemyId: 'enemy_aegis_ace', count: 1, spacingTicks: 0,
          xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'spline', splineId: 'pincer_right_to_left',
          formationId: 2, formationBonusDrop: 'medal_cache' },
        { atTick: 540, enemyId: 'enemy_citadel_flak_turret', count: 1, spacingTicks: 0,
          xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'scroll_ground' },
        { atTick: 560, enemyId: 'enemy_citadel_flak_turret', count: 1, spacingTicks: 0,
          xFracBps: 7_000, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'scroll_ground' },
        // Squadron 3: left-edge pincer run in a 5-ship / 15t train (Squadron-Wipe -> medal cache).
        { atTick: 580, enemyId: 'enemy_aegis_ace', count: 5, spacingTicks: 15,
          xFracBps: -1, xStepBps: -2_048, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'spline', splineId: 'pincer_left_to_right',
          formationId: 3, formationBonusDrop: 'medal_cache' },
        // Citadel Deck destructible hangar (port armor band, aft bay).
        { atTick: 610, enemyId: 'enemy_destructible_hangar', count: 1, spacingTicks: 0,
          xFracBps: 2_600, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'scroll_ground' },
        { atTick: 620, enemyId: 'enemy_fuel_depot', count: 1, spacingTicks: 0,
          xFracBps: 3_400, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        // Citadel Deck destructible hangar (starboard armor band, aft bay).
        { atTick: 650, enemyId: 'enemy_destructible_hangar', count: 1, spacingTicks: 0,
          xFracBps: 7_600, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'scroll_ground' },
        // Starboard deck fuel depot (supply cache on the aft command deck).
        { atTick: 700, enemyId: 'enemy_fuel_depot', count: 1, spacingTicks: 0,
          xFracBps: 7_400, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 780, enemyId: 'enemy_aegis_ace', count: 3, spacingTicks: 18,
          xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'spline', splineId: 'uturn_left_high' },
      ],
    },

    /* ---- seg5: elastic transit III — Aft Deck Breakaway (1 filler + 1 final, air only) ---- */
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
                { atTick: 27, enemyId: 'enemy_citadel_rail_drone', count: 1, spacingTicks: 0,
                  xFracBps: -1, xStepBps: -3_072, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'spline', splineId: 'uturn_left_high' },
                { atTick: 10, enemyId: 'enemy_aegis_ace', count: 4, spacingTicks: 12,
                  xFracBps: -1, xStepBps: -2_560, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'spline', splineId: 'pincer_left_to_right' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 10, enemyId: 'enemy_aegis_ace', count: 4, spacingTicks: 12,
                  xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'spline', splineId: 'pincer_right_to_left' },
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
              { atTick: 53, enemyId: 'enemy_red_blimp', count: 1, spacingTicks: 0,
                xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
              { atTick: 10, enemyId: 'enemy_aegis_ace', count: 4, spacingTicks: 12,
                xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'spline', splineId: 'pincer_right_to_left' },
              { atTick: 40, enemyId: 'enemy_citadel_rail_drone', count: 1, spacingTicks: 0,
                xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S6_HP,
                path: 'spline', splineId: 'uturn_right_high', minThreatRank: 1 },
              { atTick: 55, enemyId: 'enemy_aegis_ace', count: 2, spacingTicks: 25,
                xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S6_HP,
                path: 'spline', splineId: 'uturn_center_right', coopOnly: true },
            ],
          },
          {
            weight: 1,
            events: [
              { atTick: 53, enemyId: 'enemy_red_blimp', count: 1, spacingTicks: 0,
                xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
              // Rail drone on a high hairpin patrol above the port lobe.
              { atTick: 27, enemyId: 'enemy_citadel_rail_drone', count: 1, spacingTicks: 0,
                xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'spline', splineId: 'uturn_left_high' },
              { atTick: 10, enemyId: 'enemy_aegis_ace', count: 3, spacingTicks: 12,
                xFracBps: -1, xStepBps: -2_560, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'spline', splineId: 'pincer_left_to_right' },
              { atTick: 55, enemyId: 'enemy_aegis_ace', count: 2, spacingTicks: 25,
                xFracBps: -1, xStepBps: 2_560, entryOffsetFx: 0, hpScaleBps: S6_HP,
                path: 'spline', splineId: 'uturn_center_left', coopOnly: true },
            ],
          },
        ],
      },
    },

    /* ---- seg6: Open Cloud Abyss Approach (750t, 'cloud_abyss', ZERO ground spawns, breather tail) ---- */
    {
      kind: 'fixed_set_piece',
      index: 6,
      durationTicks: 750,
      scrollSpeedFx: SCROLL_BASE_FX,
      isBreatherTail: true,
      events: [
        // Rail drones open at tick 27 (<= 45t post-elastic gate) on a high hairpin, the lead frigate follows at 88.
        { atTick: 27, enemyId: 'enemy_citadel_rail_drone', count: 2, spacingTicks: 35,
          xFracBps: -1, xStepBps: -3_072, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'spline', splineId: 'uturn_center_left' },
        { atTick: 68, enemyId: 'enemy_aegis_ace', count: 2, spacingTicks: 15,
          xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'spline', splineId: 'pincer_right_to_left' },
        { atTick: 88, enemyId: 'enemy_sky_frigate', count: 1, spacingTicks: 0,
          xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'spline', splineId: 'custom:0' },
        // Squadron 1: left-edge sweep flock (Squadron-Wipe -> medal cache).
        { atTick: 110, enemyId: 'enemy_aegis_ace', count: 4, spacingTicks: 18,
          xFracBps: -1, xStepBps: -2_560, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'spline', splineId: 'sweep_right_wave',
          formationId: 1, formationBonusDrop: 'medal_cache' },
        // Aerial Super Bomber gauntlet: top-entry cruise that parks for a 2 s broadside before Otakebi.
        { atTick: 153, enemyId: 'enemy_super_bomber', count: 1, spacingTicks: 0,
          xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'spline', splineId: 'custom:1' },
        { atTick: 230, enemyId: 'enemy_sky_frigate', count: 1, spacingTicks: 0,
          xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'spline', splineId: 'custom:0' },
        // Left-edge sweep ace train in a 5-ship / 15t train, breaking after the first flock has left.
        { atTick: 310, enemyId: 'enemy_aegis_ace', count: 5, spacingTicks: 15,
          xFracBps: -1, xStepBps: 2_048, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'spline', splineId: 'sweep_left_wave' },
        { atTick: 330, enemyId: 'enemy_citadel_rail_drone', count: 2, spacingTicks: 40,
          xFracBps: -1, xStepBps: 3_072, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'spline', splineId: 'uturn_center_right' },
        // Squadron 2: dual mirror pincers (one formationId across both flanks -> medal cache).
        { atTick: 410, enemyId: 'enemy_aegis_ace', count: 2, spacingTicks: 18,
          xFracBps: -1, xStepBps: -3_072, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'spline', splineId: 'pincer_left_to_right',
          formationId: 2, formationBonusDrop: 'medal_cache' },
        { atTick: 410, enemyId: 'enemy_aegis_ace', count: 2, spacingTicks: 18,
          xFracBps: -1, xStepBps: 3_072, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'spline', splineId: 'pincer_right_to_left',
          formationId: 2, formationBonusDrop: 'medal_cache' },
        // Squadron 3: two staggered flybys peel away before Otakebi enters.
        { atTick: 510, enemyId: 'enemy_aegis_ace', count: 5, spacingTicks: 16,
          xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'spline', splineId: 'custom:2',
          formationId: 3, formationBonusDrop: 'medal_cache' },
        { atTick: 596, enemyId: 'enemy_aegis_ace', count: 5, spacingTicks: 16,
          xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S6_HP, path: 'spline', splineId: 'custom:3',
          formationId: 3, formationBonusDrop: 'medal_cache' },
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
