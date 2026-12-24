// Fire Sharker — Sector 7 "Volcanic Caldera — Tectonic Breach" stage script (Act IV, 1.28x HP).
//
// Elastic-Invariant Surface-Safe X-Corridors (LOCKED CONTRACT):
//   - Dual side 'slag' magma channels strictly at x in [0, 38] and [232, 270] px across all segments.
//   - Central basalt/geothermal plateau strictly solid across x in [44, 226] px (xFracBps 1_630..8_370).
//   - EVERY ground spawn lands on solid basalt or a slag gantry: phalanx / burrower / valve / drill columns keep
//     their full sprite box inside xFracBps 2_800..7_200 (76..194 px); `enemy_destructible_bridge` sits exactly on
//     the alternating gantry columns x = 19 / 251 px and never overlaps a live fissure on its own side.
//   - Elastic transit segments (1, 3, 5) are strictly air-only (1 filler + 1 final each).
//   - Rhythmic arc (D-082 tempo trim): 780 + 870 + 930 + 720 = 3_300t (55.0 s) + 3 elastic interludes.
//   - The bespoke S7 roster is the star (phalanx, burrower, kamikaze, cluster pod, slag valve, Ignis Drill);
//     legacy units are only the P blimps, the retrofit zeppelin, the fuel depot and the destructible gantry spans.
//   - 1 elite mid-boss on seg 4 (Ignis Drill head @ t=160 leading 3 segments, <= 12s par TTK).
//   - 4 stage P drops (+ 1 Boss Ph2 Recovery Blimp = 5 P total).
//   - 4 fuel depots on the basalt plateau (one per fixed segment), 0 bomb depots (odd sector).
//
// Signature mechanics:
//   - `slag_jet` fissures (48t telegraph / 90t live) erupt along the magma margins (L [8, 56] / R [214, 262] px)
//     and down a narrow central crack ([148, 172] px, clear of the field-centre regroup line), one lane live at a
//     time — never all three. Every enemy column, gantry span and air wave is scheduled so nothing lures a pilot
//     across a live fissure: no flare wave crosses a margin while it is erupting (the rear-climb arches sweep the
//     whole field top, so they only fly while both margins are cold), the crack only opens once every live target
//     sits in the left lanes, every X_L1 / X_R4 valve column (its Slag Surge spans 96 px) and every left-column
//     heavy arrives >= 16t after the fissure beside it has closed, and no ram fan / magma fan lands while a
//     fissure is live, so no surge, fan or eruption ever pens a slow pilot into the margin.
//   - `enemy_slag_valve` -> Slag Surge: a 120t magma column (30t telegraph + 90t live) that wipes the ground
//     units in its lane, doubling per kill (up to x8). Valves share lanes with phalanx / burrower columns so the
//     chain-kill is discoverable from the opening seconds.
//   - Act 3: the Ignis Drill convoy bores down the plateau on `custom:0`, fanning magma, seeding fissure mines
//     and (T4+) lancing a bore-aligned fissure beam, flanked by two valves.
import { SCROLL_BASE_FX, SCROLL_ELASTIC_MAX_FX, TERRAIN_TILE_FX } from '../../sim/constants';
import { BGM_BOSS_SECTOR, type SectorDef, type SplinePathDef, type StageHazardEventDef } from '../types';

const S7_HP = 12_800; // 1.28x combat HP (exempt: supply caches, P-carriers, Armored Zeppelin)

/* Unit columns (xFracBps; 10_000 = 270 px). Left group 76..108 px, right group 162..194 px: every sprite box stays
 * on the basalt and out of both margin fissures. X_R1 / X_R2 (162 / 176 px) flank the central crack and are never
 * spawned while it is live. */
const X_L1 = 2_800; // 76 px
const X_L2 = 3_400; // 92 px
const X_L3 = 4_000; // 108 px
const X_MID = 5_000; // 135 px (air / hover units only in segments without a central crack)
const X_R1 = 6_000; // 162 px
const X_R2 = 6_500; // 176 px
const X_R3 = 6_800; // 184 px
const X_R4 = 7_200; // 194 px
/** Gantry columns of `Sector7VolcanoField` (`centerX` 19 / 251 px): the destructible spans sit on them. */
const X_GANTRY_L = 703; // 19 px
const X_GANTRY_R = 9_296; // 251 px

/* Slag fissure columns (Q24.8): margin eruptions L [8, 56] / R [214, 262] px, central crack [148, 172] px. */
const JET_L = 8_192; // 32 px
const JET_R = 60_928; // 238 px
const JET_C = 40_960; // 160 px
const JET_MARGIN_HALF_W = 6_144; // 24 px
const JET_CRACK_HALF_W = 3_072; // 12 px
const JET_TELEGRAPH = 48;
const JET_DURATION = 90;

/** One full-height tectonic fissure: 48t crack telegraph, then 90t of live magma. */
const fissure = (atTick: number, xFx: number, halfWFx: number): StageHazardEventDef => ({
  atTick, kind: 'slag_jet', forceFx: 0, telegraphTicks: JET_TELEGRAPH, durationTicks: JET_DURATION, xFx, halfWFx,
});
const marginFissureL = (atTick: number): StageHazardEventDef => fissure(atTick, JET_L, JET_MARGIN_HALF_W);
const marginFissureR = (atTick: number): StageHazardEventDef => fissure(atTick, JET_R, JET_MARGIN_HALF_W);
const crackFissure = (atTick: number): StageHazardEventDef => fissure(atTick, JET_C, JET_CRACK_HALF_W);

/** Mid-boss "Ignis Drill" convoy bore line: enters top-left of the plateau, bores to y=104 px, sweeps right
 * across the basalt while firing, sweeps back left, then drives out the bottom at 1 px/tick. */
const IGNIS_CONVOY_PATH: SplinePathDef = {
  id: 'ignis_convoy',
  startXFx: 21_504, // 84 px
  startYFx: -9_216, // -36 px
  steps: [
    { angle1024: 256, durationTicks: 280, speedBps: 10_000 },
    { angle1024: 64, durationTicks: 240, fireActive: true, speedBps: 10_000 },
    { angle1024: 448, durationTicks: 240, fireActive: true, speedBps: 10_000 },
    { angle1024: 256, durationTicks: 360, speedBps: 20_000 },
  ],
};

/** Cinder kamikaze flare crosses: a shallow firing pass from one edge at y=120 px to the other at y~238 px. */
const FLARE_CROSS_L2R: SplinePathDef = {
  id: 'flare_cross_l2r',
  startXFx: -4_096, // -16 px
  startYFx: 30_720, // 120 px
  steps: [
    { angle1024: 48, durationTicks: 50, speedBps: 10_000 },
    { angle1024: 64, durationTicks: 50, fireActive: true, speedBps: 10_000 },
    { angle1024: 64, durationTicks: 50, fireActive: true, speedBps: 10_000 },
    { angle1024: 80, durationTicks: 50, fireActive: true, speedBps: 10_000 },
  ],
};

const FLARE_CROSS_R2L: SplinePathDef = {
  id: 'flare_cross_r2l',
  startXFx: 73_216, // 286 px
  startYFx: 30_720, // 120 px
  steps: [
    { angle1024: 448, durationTicks: 50, speedBps: 10_000 },
    { angle1024: 448, durationTicks: 50, fireActive: true, speedBps: 10_000 },
    { angle1024: 448, durationTicks: 50, fireActive: true, speedBps: 10_000 },
    { angle1024: 432, durationTicks: 50, fireActive: true, speedBps: 10_000 },
  ],
};

export const SECTOR_7: SectorDef = {
  id: 'sec_7_volcanic_caldera',
  index: 6,
  actIndex: 4,
  trackId: 'bgm_sector7',
  bossTrackId: BGM_BOSS_SECTOR,
  techTier: 4,
  bossId: 'boss_s7_magma_behemoth',
  /** 10-sector locked stage boss HP multiplier -> 19,536 HP effective Refit boss HP (monotonic S1 -> S10). */
  bossHpMultBps: 7_400,
  clearNoHitBonusScore: 10,
  clearXpReward: 320,
  customFlightPaths: [IGNIS_CONVOY_PATH, FLARE_CROSS_L2R, FLARE_CROSS_R2L],
  segments: [
    /* ---- seg0: Caldera Rim Breach (Act 1, 780t) ---- */
    {
      kind: 'fixed_set_piece',
      index: 0,
      durationTicks: 780,
      scrollSpeedFx: SCROLL_BASE_FX,
      // Opening margin eruption inside the first second; the left margin erupts once mid-act, 16t after the port
      // gantry span has scrolled off so the span never overlaps its own side's live fissure.
      hazardEvents: [marginFissureR(33), marginFissureL(480)],
      events: [
        // Opening flare dart climbs in from the rear left before the first valve surfaces.
        { atTick: 13, enemyId: 'enemy_cinder_kamikaze', count: 3, spacingTicks: 14,
          xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'rear_climb_left' },
        // Opening 8 s: a valve sharing its lane with a phalanx and a burrower -> Slag Surge chain-kill discovery.
        { atTick: 26, enemyId: 'enemy_slag_valve', count: 1, spacingTicks: 0,
          xFracBps: X_L3, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'scroll_ground' },
        { atTick: 46, enemyId: 'enemy_caldera_phalanx', count: 1, spacingTicks: 0,
          xFracBps: X_L2, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'scroll_ground' },
        { atTick: 65, enemyId: 'enemy_slag_burrower', count: 1, spacingTicks: 0,
          xFracBps: X_L3, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'scroll_ground' },
        { atTick: 72, enemyId: 'enemy_cinder_kamikaze', count: 3, spacingTicks: 14,
          xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'rear_climb_left' },
        { atTick: 85, enemyId: 'enemy_caldera_phalanx', count: 1, spacingTicks: 0,
          xFracBps: X_R1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'scroll_ground' },
        { atTick: 108, enemyId: 'enemy_slag_burrower', count: 2, spacingTicks: 40,
          xFracBps: X_L1, xStepBps: 4_400, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'scroll_ground' },
        { atTick: 124, enemyId: 'enemy_destructible_bridge', count: 1, spacingTicks: 0,
          xFracBps: X_GANTRY_L, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'scroll_ground' },
        { atTick: 130, enemyId: 'enemy_pyro_cluster_pod', count: 1, spacingTicks: 0,
          xFracBps: X_R3, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'hover_then_leave' },
        { atTick: 150, enemyId: 'enemy_slag_burrower', count: 1, spacingTicks: 0,
          xFracBps: X_R1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'scroll_ground' },
        { atTick: 156, enemyId: 'enemy_caldera_phalanx', count: 1, spacingTicks: 0,
          xFracBps: X_L3, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'scroll_ground' },
        { atTick: 182, enemyId: 'enemy_slag_valve', count: 2, spacingTicks: 30,
          xFracBps: X_L1, xStepBps: 4_400, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'scroll_ground' },
        { atTick: 215, enemyId: 'enemy_slag_burrower', count: 2, spacingTicks: 50,
          xFracBps: X_L1, xStepBps: 1_400, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'scroll_ground' },
        // Red Blimp #1 -> guaranteed Power pickup.
        { atTick: 238, enemyId: 'enemy_red_blimp', count: 1, spacingTicks: 0,
          xFracBps: X_MID, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
        // Fuel depot on the solid basalt plateau (10-sector fuel-depot cadence; supply cache, HP-exempt).
        { atTick: 279, enemyId: 'enemy_fuel_depot', count: 1, spacingTicks: 0,
          xFracBps: X_L2, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        // Squadron 1: pincer dive (Squadron-Wipe -> medal cache).
        { atTick: 312, enemyId: 'enemy_cinder_kamikaze', count: 4, spacingTicks: 12,
          xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'pincer_dive_left',
          formationId: 1, formationBonusDrop: 'medal_cache' },
        { atTick: 364, enemyId: 'enemy_pyro_cluster_pod', count: 1, spacingTicks: 0,
          xFracBps: X_L2, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'hover_then_leave' },
        { atTick: 403, enemyId: 'enemy_slag_valve', count: 1, spacingTicks: 0,
          xFracBps: X_R4, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'scroll_ground' },
        { atTick: 494, enemyId: 'enemy_cinder_kamikaze', count: 3, spacingTicks: 14,
          xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 's_curve_right' },
        // T4+ wrinkle: a mirrored flare cross folds in behind the S-curve.
        { atTick: 514, enemyId: 'enemy_cinder_kamikaze', count: 3, spacingTicks: 14,
          xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'custom:2',
          minThreatRank: 4 },
        { atTick: 520, enemyId: 'enemy_destructible_bridge', count: 1, spacingTicks: 0,
          xFracBps: X_GANTRY_R, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'scroll_ground' },
        // Attrition stagger: the X_L1 burrower pair arrives 18t after the left margin has closed.
        { atTick: 636, enemyId: 'enemy_slag_burrower', count: 2, spacingTicks: 50,
          xFracBps: X_L1, xStepBps: 1_500, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'scroll_ground' },
        { atTick: 566, enemyId: 'enemy_pyro_cluster_pod', count: 1, spacingTicks: 0,
          xFracBps: X_R2, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'hover_then_leave' },
        { atTick: 657, enemyId: 'enemy_slag_valve', count: 1, spacingTicks: 0,
          xFracBps: X_L3, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'scroll_ground' },
        { atTick: 676, enemyId: 'enemy_caldera_phalanx', count: 2, spacingTicks: 50,
          xFracBps: X_L1, xStepBps: 1_400, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'scroll_ground' },
        // Squadron 2: barrel-loop flare dives (Squadron-Wipe -> medal cache).
        { atTick: 735, enemyId: 'enemy_cinder_kamikaze', count: 4, spacingTicks: 12,
          xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'ace_loop_cw',
          formationId: 2, formationBonusDrop: 'medal_cache' },
      ],
    },

    /* ---- seg1: elastic transit I — Ash Flare Corridor (1 filler + 1 final, air only) ---- */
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
                { atTick: 12, enemyId: 'enemy_cinder_kamikaze', count: 3, spacingTicks: 10,
                  xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'rear_climb_left' },
                { atTick: 24, enemyId: 'enemy_cinder_kamikaze', count: 3, spacingTicks: 10,
                  xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'custom:2' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 12, enemyId: 'enemy_cinder_kamikaze', count: 3, spacingTicks: 10,
                  xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'rear_climb_right' },
                { atTick: 24, enemyId: 'enemy_cinder_kamikaze', count: 3, spacingTicks: 10,
                  xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'custom:1' },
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
                xFracBps: X_MID, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
              { atTick: 12, enemyId: 'enemy_cinder_kamikaze', count: 3, spacingTicks: 10,
                xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'rear_climb_left' },
              { atTick: 22, enemyId: 'enemy_cinder_kamikaze', count: 3, spacingTicks: 10,
                xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'custom:1' },
              { atTick: 44, enemyId: 'enemy_cinder_kamikaze', count: 2, spacingTicks: 30,
                xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'pincer_dive_right',
                coopOnly: true },
            ],
          },
          {
            weight: 1,
            events: [
              { atTick: 53, enemyId: 'enemy_red_blimp', count: 1, spacingTicks: 0,
                xFracBps: X_R2, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
              { atTick: 12, enemyId: 'enemy_cinder_kamikaze', count: 3, spacingTicks: 10,
                xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'custom:2' },
              { atTick: 22, enemyId: 'enemy_cinder_kamikaze', count: 3, spacingTicks: 10,
                xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'uturn_right_high' },
              { atTick: 40, enemyId: 'enemy_cinder_kamikaze', count: 2, spacingTicks: 30,
                xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'rear_climb_right',
                coopOnly: true },
            ],
          },
        ],
      },
    },

    /* ---- seg2: Thermal Vent Gauntlet (Act 2, 870t) ---- */
    {
      kind: 'fixed_set_piece',
      index: 2,
      durationTicks: 870,
      scrollSpeedFx: SCROLL_BASE_FX,
      // Alternating left margin / right margin / central crack, one lane live at a time. The crack opens once every
      // target has moved to the left lanes (the Armored Zeppelin and the left columns hold them there); the X_L1
      // valve behind it arrives 16t after the left margin has closed, so its Slag Surge never pens a pilot into
      // the live margin.
      hazardEvents: [
        marginFissureL(18),
        marginFissureR(152),
        marginFissureL(272),
        crackFissure(372),
        marginFissureR(517),
      ],
      events: [
        // Both opening flare waves sweep the centre columns: a rear-climb dart arches over the whole field and
        // would lure a pilot through the live left margin.
        { atTick: 13, enemyId: 'enemy_cinder_kamikaze', count: 3, spacingTicks: 14,
          xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 's_curve_right' },
        { atTick: 27, enemyId: 'enemy_caldera_phalanx', count: 1, spacingTicks: 0,
          xFracBps: X_L1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'scroll_ground' },
        { atTick: 54, enemyId: 'enemy_pyro_cluster_pod', count: 1, spacingTicks: 0,
          xFracBps: X_L1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'hover_then_leave' },
        { atTick: 79, enemyId: 'enemy_cinder_kamikaze', count: 4, spacingTicks: 12,
          xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'pincer_dive_right' },
        { atTick: 121, enemyId: 'enemy_slag_valve', count: 1, spacingTicks: 0,
          xFracBps: X_L1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'scroll_ground' },
        // Second flare wave sweeps the centre columns between the two margin eruptions.
        { atTick: 140, enemyId: 'enemy_cinder_kamikaze', count: 3, spacingTicks: 14,
          xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 's_curve_left' },
        // Inner-column burrower: shares X_L3 with the valve behind it (Slag Surge chain-kill) and stays 52 px off
        // the live left margin.
        { atTick: 157, enemyId: 'enemy_slag_burrower', count: 1, spacingTicks: 0,
          xFracBps: X_L3, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'scroll_ground' },
        { atTick: 211, enemyId: 'enemy_slag_valve', count: 1, spacingTicks: 0,
          xFracBps: X_L3, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'scroll_ground' },
        // Squadron 1: dive hooks, hooking out through the starboard side so no wave herds a pilot into the
        // live left margin (Squadron-Wipe -> medal cache).
        { atTick: 242, enemyId: 'enemy_cinder_kamikaze', count: 4, spacingTicks: 12,
          xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'dive_hook_right',
          formationId: 1, formationBonusDrop: 'medal_cache' },
        { atTick: 310, enemyId: 'enemy_fuel_depot', count: 1, spacingTicks: 0,
          xFracBps: X_L3, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        // From here every target sits in the left lanes until the central crack has closed (the inner columns,
        // clear of the live left margin).
        { atTick: 326, enemyId: 'enemy_pyro_cluster_pod', count: 1, spacingTicks: 0,
          xFracBps: X_L1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'hover_then_leave' },
        // Armored Zeppelin -> medal cache (10-sector Core cadence: crates fly in S1 / S4 / S6 / S8; exempt).
        { atTick: 351, enemyId: 'enemy_retrofit_zeppelin', count: 1, spacingTicks: 0,
          xFracBps: X_L3, xStepBps: 0, entryOffsetFx: 6_144, hpScaleBps: 10_000, path: 'hover_then_leave',
          guaranteedDrop: 'medal_cache' },
        // Attrition stagger: this phalanx's ram fans land only after the crack has closed.
        { atTick: 372, enemyId: 'enemy_caldera_phalanx', count: 1, spacingTicks: 0,
          xFracBps: X_L3, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'scroll_ground' },
        { atTick: 423, enemyId: 'enemy_slag_burrower', count: 1, spacingTicks: 0,
          xFracBps: X_L3, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'scroll_ground' },
        { atTick: 426, enemyId: 'enemy_slag_valve', count: 1, spacingTicks: 0,
          xFracBps: X_L1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'scroll_ground' },
        // Destructible gantry span over the left slag channel (clear of both left-margin eruptions).
        { atTick: 449, enemyId: 'enemy_destructible_bridge', count: 1, spacingTicks: 0,
          xFracBps: X_GANTRY_L, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'scroll_ground' },
        { atTick: 459, enemyId: 'enemy_caldera_phalanx', count: 1, spacingTicks: 0,
          xFracBps: X_L1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'scroll_ground' },
        { atTick: 544, enemyId: 'enemy_caldera_phalanx', count: 2, spacingTicks: 50,
          xFracBps: X_L1, xStepBps: 1_400, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'scroll_ground' },
        { atTick: 568, enemyId: 'enemy_slag_valve', count: 1, spacingTicks: 0,
          xFracBps: X_L1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'scroll_ground' },
        // Squadron 2: barrel-loop flare dives (Squadron-Wipe -> medal cache).
        { atTick: 628, enemyId: 'enemy_cinder_kamikaze', count: 4, spacingTicks: 12,
          xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'ace_loop_ccw',
          formationId: 2, formationBonusDrop: 'medal_cache' },
        { atTick: 693, enemyId: 'enemy_destructible_bridge', count: 1, spacingTicks: 0,
          xFracBps: X_GANTRY_R, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'scroll_ground' },
        { atTick: 716, enemyId: 'enemy_pyro_cluster_pod', count: 1, spacingTicks: 0,
          xFracBps: X_L2, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'hover_then_leave' },
        { atTick: 739, enemyId: 'enemy_slag_valve', count: 1, spacingTicks: 0,
          xFracBps: X_R4, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'scroll_ground' },
        { atTick: 752, enemyId: 'enemy_slag_burrower', count: 2, spacingTicks: 40,
          xFracBps: X_L1, xStepBps: 4_400, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'scroll_ground' },
        { atTick: 798, enemyId: 'enemy_slag_burrower', count: 2, spacingTicks: 40,
          xFracBps: X_L1, xStepBps: 4_400, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'scroll_ground' },
        // T4+ wrinkle: a mirrored dive folds in under the vents.
        { atTick: 804, enemyId: 'enemy_cinder_kamikaze', count: 3, spacingTicks: 12,
          xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'dive_hook_right',
          minThreatRank: 4 },
        { atTick: 834, enemyId: 'enemy_caldera_phalanx', count: 1, spacingTicks: 0,
          xFracBps: X_R1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'scroll_ground' },
      ],
    },

    /* ---- seg3: elastic transit II — Ember Plume Corridor (1 filler + 1 final, air only) ---- */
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
                { atTick: 12, enemyId: 'enemy_cinder_kamikaze', count: 3, spacingTicks: 10,
                  xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'rear_climb_right' },
                { atTick: 24, enemyId: 'enemy_cinder_kamikaze', count: 3, spacingTicks: 10,
                  xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'custom:1' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 12, enemyId: 'enemy_cinder_kamikaze', count: 3, spacingTicks: 10,
                  xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'custom:2' },
                { atTick: 24, enemyId: 'enemy_cinder_kamikaze', count: 2, spacingTicks: 30,
                  xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'rear_climb_right' },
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
                xFracBps: X_L2, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
              { atTick: 12, enemyId: 'enemy_cinder_kamikaze', count: 3, spacingTicks: 10,
                xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'rear_climb_right' },
              { atTick: 22, enemyId: 'enemy_cinder_kamikaze', count: 3, spacingTicks: 10,
                xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'custom:2' },
              { atTick: 44, enemyId: 'enemy_cinder_kamikaze', count: 2, spacingTicks: 30,
                xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'rear_climb_left',
                coopOnly: true },
            ],
          },
          {
            weight: 1,
            events: [
              { atTick: 53, enemyId: 'enemy_red_blimp', count: 1, spacingTicks: 0,
                xFracBps: X_R3, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
              { atTick: 12, enemyId: 'enemy_cinder_kamikaze', count: 4, spacingTicks: 14,
                xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'pincer_left_to_right' },
              { atTick: 30, enemyId: 'enemy_cinder_kamikaze', count: 3, spacingTicks: 14,
                xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'rear_climb_left' },
              { atTick: 52, enemyId: 'enemy_cinder_kamikaze', count: 2, spacingTicks: 30,
                xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'rear_climb_right',
                coopOnly: true },
            ],
          },
        ],
      },
    },

    /* ---- seg4: Tectonic Breach — Ignis Drill Mid-Boss (Act 3, 930t) ---- */
    {
      kind: 'fixed_set_piece',
      index: 4,
      durationTicks: 930,
      scrollSpeedFx: SCROLL_BASE_FX,
      // The three early fissures all close before the convoy's first magma fan reaches the hold line, and the
      // central crack opens while the convoy is still boring down the left lane with every target left of its
      // centre-line sweep. Attrition stagger: the opening flare wave curls in from the starboard edge, the
      // phalanx's ram fans land only after a fissure has closed, the X_L1 valve pair (with the burrower it
      // chain-kills) and the late X_L1 burrower pair each arrive 16t+ after the left eruption before them has
      // closed, and no wave crosses the left margin while it is live.
      hazardEvents: [
        marginFissureL(108),
        crackFissure(202),
        marginFissureR(334),
        marginFissureL(693),
      ],
      events: [
        // Opening flare dart curls in from the starboard edge: the left margin stays clear for the first eruption.
        { atTick: 13, enemyId: 'enemy_cinder_kamikaze', count: 3, spacingTicks: 14,
          xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'pincer_dive_right' },
        { atTick: 100, enemyId: 'enemy_pyro_cluster_pod', count: 1, spacingTicks: 0,
          xFracBps: X_L3, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'hover_then_leave' },
        { atTick: 110, enemyId: 'enemy_fuel_depot', count: 1, spacingTicks: 0,
          xFracBps: X_L2, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        // S7 Elite Mid-Boss: the Ignis Drill head (6,144 HP at 1.28x, 5.4 s par TTK) bores down `custom:0` once the
        // three early fissures have closed, so its magma fans never shove a dodging pilot into a live margin.
        { atTick: 160, enemyId: 'enemy_ignis_drill_head', count: 1, spacingTicks: 0,
          xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'custom:0',
          isMiniBoss: true, guaranteedDrop: 'medal_cache' },
        // Attrition stagger: the phalanx's first ram fan (and every later one) lands after a fissure has closed —
        // its 3-slug spread reaches 39 px past the pilot, so a volley landing inside a live margin window herded
        // dodging pilots into the magma.
        { atTick: 200, enemyId: 'enemy_caldera_phalanx', count: 1, spacingTicks: 0,
          xFracBps: X_L2, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'scroll_ground' },
        // Three trailing segments ride the same bore line 44 px behind each other.
        { atTick: 248, enemyId: 'enemy_ignis_drill_seg', count: 3, spacingTicks: 88,
          xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'custom:0' },
        // Flanking valves: burst one while the convoy bores through its lane to slag the drill. Attrition stagger:
        // the pair (and the burrower it chain-kills) arrives 16t+ after the first left eruption has closed, offset
        // to X_L3 so they clear the drill's x=84 px bore line while staying inside its Slag Surge reach.
        { atTick: 262, enemyId: 'enemy_slag_burrower', count: 1, spacingTicks: 0,
          xFracBps: X_L3, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'scroll_ground' },
        { atTick: 290, enemyId: 'enemy_slag_valve', count: 2, spacingTicks: 40,
          xFracBps: X_L3, xStepBps: 3_200, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'scroll_ground' },
        { atTick: 286, enemyId: 'enemy_cinder_kamikaze', count: 4, spacingTicks: 12,
          xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'dive_hook_right' },
        { atTick: 340, enemyId: 'enemy_caldera_phalanx', count: 1, spacingTicks: 0,
          xFracBps: X_L3, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'scroll_ground' },
        // An inner-column pod holds the left lanes through the central crack.
        { atTick: 418, enemyId: 'enemy_pyro_cluster_pod', count: 1, spacingTicks: 0,
          xFracBps: X_L2, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'hover_then_leave' },
        { atTick: 470, enemyId: 'enemy_slag_valve', count: 1, spacingTicks: 0,
          xFracBps: X_L3, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'scroll_ground' },
        { atTick: 484, enemyId: 'enemy_cinder_kamikaze', count: 3, spacingTicks: 14,
          xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'flank_entry_right' },
        { atTick: 501, enemyId: 'enemy_slag_valve', count: 1, spacingTicks: 0,
          xFracBps: X_L3, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'scroll_ground' },
        { atTick: 519, enemyId: 'enemy_slag_burrower', count: 1, spacingTicks: 0,
          xFracBps: X_L3, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'scroll_ground' },
        // Squadron 1: dive hooks under the convoy, hooking out through the starboard side (Squadron-Wipe -> medal cache).
        { atTick: 573, enemyId: 'enemy_cinder_kamikaze', count: 4, spacingTicks: 12,
          xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'dive_hook_right',
          formationId: 1, formationBonusDrop: 'medal_cache' },
        { atTick: 644, enemyId: 'enemy_caldera_phalanx', count: 1, spacingTicks: 0,
          xFracBps: X_R4, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'scroll_ground' },
        { atTick: 656, enemyId: 'enemy_slag_burrower', count: 2, spacingTicks: 40,
          xFracBps: X_L3, xStepBps: 3_200, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'scroll_ground' },
        { atTick: 775, enemyId: 'enemy_slag_burrower', count: 1, spacingTicks: 0,
          xFracBps: X_R1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'scroll_ground' },
        // Squadron 2: pincer dives (Squadron-Wipe -> medal cache).
        { atTick: 834, enemyId: 'enemy_cinder_kamikaze', count: 4, spacingTicks: 12,
          xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'pincer_dive_right',
          formationId: 2, formationBonusDrop: 'medal_cache' },
        // Attrition stagger: the X_L1 pair arrives 16t after the late left eruption has closed.
        { atTick: 847, enemyId: 'enemy_slag_burrower', count: 2, spacingTicks: 40,
          xFracBps: X_L1, xStepBps: 3_200, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'scroll_ground' },
        // T4+ wrinkle: a mirrored pincer closes the bracket (its left-edge entry clears the margin after the eruption).
        { atTick: 853, enemyId: 'enemy_cinder_kamikaze', count: 3, spacingTicks: 12,
          xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'pincer_dive_left',
          minThreatRank: 4 },
        { atTick: 894, enemyId: 'enemy_slag_valve', count: 1, spacingTicks: 0,
          xFracBps: X_R4, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'scroll_ground' },
      ],
    },

    /* ---- seg5: elastic transit III — Caldera Rim Ascent (1 filler + 1 final, air only) ---- */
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
                { atTick: 12, enemyId: 'enemy_cinder_kamikaze', count: 3, spacingTicks: 10,
                  xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'rear_climb_left' },
              ],
            },
            {
              weight: 1,
              events: [
                { atTick: 12, enemyId: 'enemy_cinder_kamikaze', count: 3, spacingTicks: 10,
                  xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'custom:2' },
                { atTick: 36, enemyId: 'enemy_cinder_kamikaze', count: 2, spacingTicks: 30,
                  xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'custom:1' },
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
              // Red Blimp #4 -> guaranteed Power pickup before the Caldera Behemoth.
              { atTick: 53, enemyId: 'enemy_red_blimp', count: 1, spacingTicks: 0,
                xFracBps: X_MID, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
              { atTick: 12, enemyId: 'enemy_cinder_kamikaze', count: 3, spacingTicks: 10,
                xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'rear_climb_left' },
              { atTick: 22, enemyId: 'enemy_cinder_kamikaze', count: 3, spacingTicks: 10,
                xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'sweep_right_wave' },
              { atTick: 34, enemyId: 'enemy_cinder_kamikaze', count: 3, spacingTicks: 10,
                xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'custom:1' },
              { atTick: 48, enemyId: 'enemy_cinder_kamikaze', count: 2, spacingTicks: 30,
                xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'rear_climb_right',
                coopOnly: true },
            ],
          },
          {
            weight: 1,
            events: [
              { atTick: 53, enemyId: 'enemy_red_blimp', count: 1, spacingTicks: 0,
                xFracBps: X_MID, xStepBps: 0, entryOffsetFx: 4_096, hpScaleBps: 10_000, path: 'hover_then_leave' },
              { atTick: 12, enemyId: 'enemy_cinder_kamikaze', count: 4, spacingTicks: 14,
                xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'pincer_left_to_right' },
              { atTick: 30, enemyId: 'enemy_cinder_kamikaze', count: 3, spacingTicks: 14,
                xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'custom:2' },
              { atTick: 48, enemyId: 'enemy_cinder_kamikaze', count: 2, spacingTicks: 30,
                xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'rear_climb_left',
                coopOnly: true },
            ],
          },
        ],
      },
    },

    /* ---- seg6: Caldera Kiln Approach (720t, breather tail) ---- */
    {
      kind: 'fixed_set_piece',
      index: 6,
      durationTicks: 720,
      scrollSpeedFx: SCROLL_BASE_FX,
      isBreatherTail: true,
      // The opening left eruption plays over the flare waves only: the X_L1 burrower columns and their shared
      // valve arrive 16t+ after it has closed, so the breather never stacks a live margin on a heavy column.
      hazardEvents: [marginFissureL(65), marginFissureR(270)],
      events: [
        { atTick: 13, enemyId: 'enemy_cinder_kamikaze', count: 3, spacingTicks: 14,
          xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'pincer_dive_right' },
        { atTick: 24, enemyId: 'enemy_cinder_kamikaze', count: 4, spacingTicks: 14,
          xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 's_curve_right' },
        { atTick: 100, enemyId: 'enemy_pyro_cluster_pod', count: 1, spacingTicks: 0,
          xFracBps: X_MID, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'hover_then_leave' },
        { atTick: 210, enemyId: 'enemy_slag_burrower', count: 1, spacingTicks: 0,
          xFracBps: X_L3, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'scroll_ground' },
        { atTick: 222, enemyId: 'enemy_slag_burrower', count: 2, spacingTicks: 40,
          xFracBps: X_L1, xStepBps: 3_200, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'scroll_ground' },
        { atTick: 244, enemyId: 'enemy_slag_valve', count: 1, spacingTicks: 0,
          xFracBps: X_L1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'scroll_ground' },
        // Squadron 1: rear-climb flare ambush (Squadron-Wipe -> medal cache).
        { atTick: 300, enemyId: 'enemy_cinder_kamikaze', count: 4, spacingTicks: 14,
          xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'rear_climb_left',
          formationId: 1, formationBonusDrop: 'medal_cache' },
        { atTick: 320, enemyId: 'enemy_fuel_depot', count: 1, spacingTicks: 0,
          xFracBps: X_L3, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 390, enemyId: 'enemy_slag_burrower', count: 2, spacingTicks: 40,
          xFracBps: X_L1, xStepBps: 3_200, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'scroll_ground' },
        // Squadron 2: dive hooks (Squadron-Wipe -> medal cache).
        { atTick: 500, enemyId: 'enemy_cinder_kamikaze', count: 4, spacingTicks: 14,
          xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'dive_hook_left',
          formationId: 2, formationBonusDrop: 'medal_cache' },
        { atTick: 560, enemyId: 'enemy_slag_valve', count: 1, spacingTicks: 0,
          xFracBps: X_L2, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'scroll_ground' },
        { atTick: 586, enemyId: 'enemy_caldera_phalanx', count: 1, spacingTicks: 0,
          xFracBps: X_R1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'scroll_ground' },
        { atTick: 604, enemyId: 'enemy_slag_burrower', count: 1, spacingTicks: 0,
          xFracBps: X_R1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'scroll_ground' },
        { atTick: 612, enemyId: 'enemy_cinder_kamikaze', count: 3, spacingTicks: 14,
          xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 'rear_climb_right' },
        // Squadron 3: S-curve sweep (Squadron-Wipe -> medal cache).
        { atTick: 648, enemyId: 'enemy_cinder_kamikaze', count: 4, spacingTicks: 14,
          xFracBps: -1, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S7_HP, path: 'spline', splineId: 's_curve_left',
          formationId: 3, formationBonusDrop: 'medal_cache' },
      ],
    },

    /* ---- seg7: Boss Warning -> Caldera Behemoth ---- */
    {
      kind: 'boss',
      index: 7,
      bossId: 'boss_s7_magma_behemoth',
      entryTicks: 120,
    },
  ],
};
