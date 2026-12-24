// Fire Sharker — Sector 9 "Iron Bastion — Fortress Infiltration & Trench Siege" stage script (Act V, 1.34x HP).
//
// Elastic-Invariant Surface-Safe X-Corridors (LOCKED CONTRACT — keep `tests/render/coreStageTiles.test.ts` at 100%):
//   - Dual outer 'water' abyssal chasm trenches strictly at x in [0, 34] and [236, 270] px.
//   - 3 continuous vertical steel 'rail' tracks at x = 68, 135, 202 px (xFracBps 2_519, 5_000, 7_481).
//   - Solid armored bastion 'deck' bands at x in (34, 60), (76, 127), (143, 194), (210, 236) px.
//   - ALL path:'rail' units spawn strictly on {RAIL_LEFT_BPS, RAIL_CENTER_BPS, RAIL_RIGHT_BPS}.
//   - ALL non-rail ground units keep `moveSpeedFx: 0` and spawn on a deck-band center (DECK_* / DOOR_* / RELAY_* /
//     PROJ_* below), never on a rail bed or a moat.
//   - The Ironwake train rides `custom:0..6` straight down the center rail column (x = 135 px).
//   - Rail hounds ride `custom:7..13`: they sprint a rail column and hop across to the next one (x in [66, 204]).
//   - Elastic transit segments (1, 3, 5) are strictly air-only (1 filler + 1 final each).
//   - Distinct rhythmic arc (D-082 tempo trim): 810 + 900 + 780 + 810 = 3_300t (55.0s).
//     Act 1 seg0 Outer Searchlight Perimeter · Act 2 seg2 Blast-Door Conduit Trench + seg4 Trench Siege ·
//     Act 3 seg6 Ironwake Convoy mid-boss -> breather -> Boss.
//   - ~207 solo Threat-0 spawns (over 95% bespoke S9 ids): keeps
//     the monotonic spawn-density chain S8 < S9 < S10 of the Wave 2 base while the long-lived deck structures carry
//     the siege pacing.
//   - 1 Elite Mini-Boss on seg6: the 5-car "Ironwake" siege train (loco `isMiniBoss`, 3 couplers, 3 cars).
//   - Red Blimp P-carriers: seg0 + the final sub-wave of each elastic transit (4 stage P drops).
//   - Armored Zeppelin on seg2 drops medal_cache (10-sector Core cadence: S1/S4/S6/S8 crates).
//   - Four fuel depots on the moat-side deck strips outside the seg2 laser gates.
import { SCROLL_BASE_FX, SCROLL_ELASTIC_MAX_FX, TERRAIN_TILE_FX } from '../../sim/constants';
import type { ElasticTransitSegmentDef, ElasticVariantDef, SectorDef, SpawnEventDef, SplinePathDef, StageHazardEventDef } from '../types';

const RAIL_LEFT_BPS = 2_519;    // 68.01 px
const RAIL_CENTER_BPS = 5_000;  // 135.00 px
const RAIL_RIGHT_BPS = 7_481;   // 201.98 px
const DECK_EDGE_L_BPS = 1_815;  // 49 px  (moat-side deck strip)
const DECK_ML_BPS = 3_704;      // 100 px (deck band between the left and center rails)
const DECK_MR_BPS = 6_296;      // 170 px (deck band between the center and right rails)
const DECK_EDGE_R_BPS = 8_185;  // 221 px (moat-side deck strip)
const DOOR_L_BPS = 3_111;       // 84 px  (port blast-door leaf)
const DOOR_R_BPS = 6_889;       // 186 px (starboard blast-door leaf)
const RELAY_DOOR_BPS = 4_259;   // 115 px (door relay: 31 px from the port leaf, 71 px from the starboard leaf)
const RELAY_LANE_A_BPS = 5_407; // 146 px (gate relay inside the laser gates' center lane)
const RELAY_LANE_B_BPS = 5_852; // 158 px (gate relay inside the laser gates' center lane)
const PROJ_L_BPS = 3_852;       // 104 px (aegis projector)
const PROJ_R_BPS = 6_148;       // 166 px (aegis projector)
const S9_HP = 13_400;           // 1.34x combat HP (plateau-aware Act V tuning; exempt: supply/P/Zeppelin)

/* ---- Ironwake train geometry (center rail column, base speed 400 fx/t, travel legs at 8_000 bps = 320 fx/t) ---- */
const TRAIN_X_FX = 34_560;        // 135 px
const TRAIN_SPAWN_Y_FX = -10_240; // -40 px (every car enters fully off-screen)
const TRAIN_TRAVEL_TICKS = 163;   // 163 x 320 fx = 52_480 fx: the loco halts with its centre at y = 164 px
const TRAIN_HOLD_TICKS = 400;     // 6.7 s stand-up fight before the convoy rolls through
const TRAIN_EXIT_TICKS = 200;     // 200 x 480 fx = 96_000 fx: every car clears the 360 px field inside seg6
// Column spacing behind the loco centre (px): coupler 27.5 / armor 51.25 / coupler 78.75 / flak 102.5 / coupler 130 /
// cannon 155. Every car runs `TRAIN_TRAVEL_TICKS - spawnDelay` travel ticks from the same spawn row, so all seven
// halt on the same tick in formation (spawn delays 22 / 41 / 63 / 82 / 104 / 124 ticks behind the loco).
const trainPath = (id: string, travelTicks: number): SplinePathDef => ({
  id,
  startXFx: TRAIN_X_FX,
  startYFx: TRAIN_SPAWN_Y_FX,
  steps: [
    { angle1024: 256, durationTicks: travelTicks, speedBps: 8_000, fireActive: true },
    { angle1024: 256, durationTicks: TRAIN_HOLD_TICKS, pause: true, fireActive: true },
    { angle1024: 256, durationTicks: TRAIN_EXIT_TICKS, speedBps: 12_000, fireActive: true },
  ],
});

/* ---- Rail hound lanes (base speed 384 fx/t; a hop is 19t at 25_000 bps = 960 fx/t, landing on the next rail) ---- */
const HOUND_SPAWN_Y_FX = -6_144; // -24 px
const houndPath = (id: string, startXFx: number, hopAngle: number, runTicks: number, hops: number): SplinePathDef => {
  const steps: SplinePathDef['steps'][number][] = [];
  for (let hop = 0; hop < hops; hop += 1) {
    steps.push({ angle1024: 256, durationTicks: runTicks, fireActive: true });
    steps.push({ angle1024: hopAngle, durationTicks: 19, speedBps: 25_000 });
  }
  steps.push({ angle1024: 256, durationTicks: 360, fireActive: true });
  return { id, startXFx, startYFx: HOUND_SPAWN_Y_FX, steps };
};

const S9_FLIGHT_PATHS: readonly SplinePathDef[] = [
  trainPath('ironwake_loco', TRAIN_TRAVEL_TICKS),            // custom:0
  trainPath('ironwake_coupler_1', TRAIN_TRAVEL_TICKS - 22),  // custom:1
  trainPath('ironwake_armor', TRAIN_TRAVEL_TICKS - 41),      // custom:2
  trainPath('ironwake_coupler_2', TRAIN_TRAVEL_TICKS - 63),  // custom:3
  trainPath('ironwake_flak', TRAIN_TRAVEL_TICKS - 82),       // custom:4
  trainPath('ironwake_coupler_3', TRAIN_TRAVEL_TICKS - 104), // custom:5
  trainPath('ironwake_cannon', TRAIN_TRAVEL_TICKS - 124),    // custom:6
  houndPath('hound_lcr', 16_896, 42, 48, 2),                  // custom:7   left -> center -> right
  houndPath('hound_rcl', 52_224, 470, 48, 2),                 // custom:8   right -> center -> left
  // custom:9: the one lane that never hops — a flat-out 576 fx/t sprint straight down the center rail.
  { id: 'hound_dash', startXFx: 34_560, startYFx: HOUND_SPAWN_Y_FX, steps: [{ angle1024: 256, durationTicks: 180, speedBps: 15_000, fireActive: true }] },
  houndPath('hound_lc', 16_896, 42, 96, 1),                   // custom:10  left -> center
  houndPath('hound_rc', 52_224, 470, 96, 1),                  // custom:11  right -> center
  { id: 'hound_dash_l', startXFx: 17_408, startYFx: HOUND_SPAWN_Y_FX, steps: [{ angle1024: 256, durationTicks: 180, speedBps: 15_000, fireActive: true }] }, // custom:12  left rail sprint
  { id: 'hound_dash_r', startXFx: 51_712, startYFx: HOUND_SPAWN_Y_FX, steps: [{ angle1024: 256, durationTicks: 180, speedBps: 15_000, fireActive: true }] }, // custom:13  right rail sprint
];

/** Optional spawn overrides (`formationId`, `splineId`, `isMiniBoss`, an exempt `hpScaleBps`, ...). */
type SpawnExtra = Partial<SpawnEventDef>;

/** Combat spawn at the Act V HP scale (xStep 0, no entry offset) — the bulk of every wave. */
const spawn = (
  atTick: number,
  enemyId: SpawnEventDef['enemyId'],
  count: number,
  spacingTicks: number,
  xFracBps: number,
  path: SpawnEventDef['path'],
  extra: SpawnExtra = {},
): SpawnEventDef => ({ atTick, enemyId, count, spacingTicks, xFracBps, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S9_HP, path, ...extra });

const tower = (atTick: number, xFracBps: number, extra: SpawnExtra = {}): SpawnEventDef =>
  spawn(atTick, 'enemy_searchlight_tower', 1, 0, xFracBps, 'scroll_ground', extra);
const mortar = (atTick: number, railBps: number): SpawnEventDef =>
  spawn(atTick, 'enemy_rail_mortar_wagon', 1, 0, railBps, 'rail');
const hounds = (atTick: number, count: number, splineId: string, extra: SpawnExtra = {}): SpawnEventDef =>
  spawn(atTick, 'enemy_rail_hound', count, 22, -1, 'spline', { splineId, ...extra });
const mirrorWave = (atTick: number, count: number, splineId: string, formationId?: number, spacingTicks = 28): SpawnEventDef =>
  spawn(atTick, 'enemy_mirror_escort', count, spacingTicks, -1, 'spline', {
    splineId,
    ...(formationId === undefined ? {} : { formationId, formationBonusDrop: 'medal_cache' as const }),
  });
const droneWave = (atTick: number, count: number, spacingTicks: number, splineId: string, extra: SpawnExtra = {}): SpawnEventDef =>
  spawn(atTick, 'enemy_bastille_drone', count, spacingTicks, -1, 'spline', { splineId, ...extra });
const coopMirrors = (atTick: number, splineId: string): SpawnEventDef =>
  spawn(atTick, 'enemy_mirror_escort', 2, 24, -1, 'spline', { splineId, coopOnly: true });

/** Act V (S9–10) shares the same equal-weight variants and transit pacing. */
export const either = (...events: SpawnEventDef[]): ElasticVariantDef => ({ weight: 1, events });
/** Elastic transit: exactly 1 optional filler sub-wave + 1 required final (D-082), every member air-only. */
export const elasticTransit = (
  index: number,
  fillers: readonly (readonly ElasticVariantDef[])[],
  final: readonly ElasticVariantDef[],
): ElasticTransitSegmentDef => ({
  kind: 'elastic_transit',
  index,
  baseScrollSpeedFx: SCROLL_BASE_FX,
  maxScrollSpeedFx: SCROLL_ELASTIC_MAX_FX,
  scrollRampFxPerTick: 16,
  seamTileHeightFx: TERRAIN_TILE_FX,
  fillerSubWaves: fillers.map((variants) => ({ required: false, variants })),
  finalSubWave: { required: true, variants: final },
});

/** Elastic mirror pack: opens at tick 16 (>= its 15t spawn lead-in), 12t spacing so the gate opens once it is down. */
const escortPack = (atTick: number, count: number, splineId: string): SpawnEventDef =>
  mirrorWave(atTick, count, splineId, undefined, 12);

/** Red Blimp P-carrier (strict 10_000 exemption): drops a guaranteed Power pickup. */
const blimp = (atTick: number, xFracBps: number): SpawnEventDef => ({
  atTick, enemyId: 'enemy_red_blimp', count: 1, spacingTicks: 0, xFracBps, xStepBps: 0, entryOffsetFx: 4_096,
  hpScaleBps: 10_000, path: 'hover_then_leave',
});

/** Port + starboard blast-door leaves rolling down the trench on the same tick. */
const BLAST_DOOR_PAIR: readonly SpawnEventDef[] = [
  spawn(0, 'enemy_blast_door_l', 1, 0, DOOR_L_BPS, 'scroll_ground'),
  spawn(0, 'enemy_blast_door_r', 1, 0, DOOR_R_BPS, 'scroll_ground'),
];
const at = (events: readonly SpawnEventDef[], atTick: number, extra: SpawnExtra = {}): SpawnEventDef[] =>
  events.map((ev) => ({ ...ev, atTick, ...extra }));

/**
 * Laser gates (stage `solid_wall` slabs at y = 128 px, floating above the pilot's hold line): real shot cover for
 * the trench and non-lethal push for the pilot, always leaving >= 48 px lanes. A conduit relay overload
 * (`onDeathTrigger: 'shatter_door'`) shatters every live gate and drops its hidden Medal Cache.
 */
const GATE_Y_FX = 32_768;       // 128 px
const GATE_HALF_H_FX = 7_680;   // 30 px half-height
// Gate pair: a port leaf parked at its 48 px edge corridor (x = 76 px) and a starboard leaf at x = 194 px, so the
// center lane spans x in [104, 166] — both lane relays (146 / 158 px) sit inside it. Thread the lane to pop them.
const LASER_GATES: readonly StageHazardEventDef[] = [
  { atTick: 138, kind: 'solid_wall', forceFx: 0, telegraphTicks: 24, durationTicks: 450, xFx: 19_456, yFx: GATE_Y_FX, radiusFx: 7_168, halfWFx: GATE_HALF_H_FX },
  { atTick: 138, kind: 'solid_wall', forceFx: 0, telegraphTicks: 24, durationTicks: 450, xFx: 49_664, yFx: GATE_Y_FX, radiusFx: 7_168, halfWFx: GATE_HALF_H_FX },
];
// Portcullis: one 100 px slab sliding between x = 98 and 172 px — the flank lanes widen and narrow with it.
const PORTCULLIS: StageHazardEventDef = {
  atTick: 624, kind: 'solid_wall', forceFx: -140, telegraphTicks: 24, durationTicks: 246,
  xFx: 34_560, yFx: GATE_Y_FX, radiusFx: 12_800, halfWFx: GATE_HALF_H_FX,
};

export const SECTOR_9: SectorDef = {
  id: 'sec_9_iron_bastion',
  index: 8,
  actIndex: 5,
  trackId: 'bgm_sector9',
  bossTrackId: 'bgm_boss_otakebi',
  techTier: 5,
  bossId: 'boss_s9_aegis_monolith',
  /** 10-sector locked stage boss HP multiplier -> 20,720 HP effective Refit boss HP (monotonic S1 -> S10). */
  bossHpMultBps: 7_000,
  clearNoHitBonusScore: 10,
  clearXpReward: 360,
  customFlightPaths: S9_FLIGHT_PATHS,
  segments: [
    /* ---- seg0: Act 1 — Outer Searchlight Perimeter (810t) ---- */
    {
      kind: 'fixed_set_piece',
      index: 0,
      durationTicks: 810,
      scrollSpeedFx: SCROLL_BASE_FX,
      events: [
        // The perimeter opens on a sweeping lens: dodge the cone or pop the tower.
        tower(26, DECK_ML_BPS),
        hounds(32, 2, 'custom:7'),
        mirrorWave(61, 3, 'sweep_right_wave', 1),
        tower(85, DECK_MR_BPS),
        mortar(104, RAIL_LEFT_BPS),
        mortar(121, RAIL_RIGHT_BPS),
        droneWave(139, 1, 0, 's_curve_left'),
        spawn(142, 'enemy_fuel_depot', 1, 0, DECK_EDGE_R_BPS, 'scroll_ground', { hpScaleBps: 10_000 }),
        hounds(158, 2, 'custom:9'),
        tower(178, DECK_EDGE_L_BPS),
        // Red Blimp #1 -> guaranteed Power pickup.
        blimp(196, 5_000),
        hounds(234, 2, 'custom:8'),
        tower(254, DECK_ML_BPS),
        mirrorWave(275, 2, 'uturn_right_high'),
        droneWave(295, 2, 26, 'pincer_dive_right'),
        tower(342, DECK_EDGE_R_BPS),
        mirrorWave(362, 2, 'flank_entry_left'),
        hounds(382, 2, 'custom:11'),
        mortar(419, RAIL_LEFT_BPS),
        mirrorWave(459, 3, 'sweep_right_wave', 2),
        hounds(479, 2, 'custom:13'),
        tower(499, DECK_ML_BPS),
        droneWave(537, 2, 26, 's_curve_right'),
        spawn(540, 'enemy_fuel_depot', 1, 0, DECK_EDGE_L_BPS, 'scroll_ground', { hpScaleBps: 10_000 }),
        mirrorWave(557, 3, 'pincer_left_to_right', 3),
        hounds(577, 2, 'custom:11'),
        mortar(617, RAIL_CENTER_BPS),
        mirrorWave(636, 2, 'dive_hook_right'),
        tower(675, DECK_ML_BPS),
        hounds(695, 2, 'custom:7'),
        mirrorWave(715, 2, 'uturn_center_right'),
        droneWave(753, 2, 26, 'pincer_dive_left'),
        mirrorWave(756, 3, 'sweep_left_wave', 4, 20),
        // Pressure-only escorts (co-op) and Threat-gated reinforcements (never part of the solo T0 count).
        coopMirrors(92, 'pincer_right_to_left'),
        hounds(368, 2, 'custom:9', { spacingTicks: 24, minThreatRank: 2 }),
        tower(614, DECK_EDGE_R_BPS, { minThreatRank: 4 }),
      ],
    },

    /* ---- seg1: elastic transit I — Inner Trench Perimeter (1 filler + 1 final, air only) ---- */
    elasticTransit(
      1,
      [
        [
          either(escortPack(15, 3, 's_curve_right'), coopMirrors(30, 'pincer_right_to_left')),
          either(droneWave(19, 1, 0, 'sweep_right_low'), escortPack(22, 2, 'uturn_left_high')),
        ],
      ],
      [
        // Red Blimp #2 -> guaranteed Power pickup.
        either(blimp(53, 3_000), escortPack(15, 2, 'uturn_right_high'), droneWave(22, 1, 0, 's_curve_right')),
        either(blimp(53, 7_000), escortPack(15, 2, 'uturn_left_high'), droneWave(22, 1, 0, 's_curve_left')),
      ],
    ),
    /* ---- seg2: Act 2 — Blast-Door Conduit Trench (900t) ---- */
    {
      kind: 'fixed_set_piece',
      index: 2,
      durationTicks: 900,
      scrollSpeedFx: SCROLL_BASE_FX,
      // Laser gates at t=138 (shot cover + three lanes) and the sliding portcullis at t=624, after both gates expire at t=612. Each carries a relay:
      // blow it to shatter the gates and scoop the hidden Medal Caches.
      hazardEvents: [...LASER_GATES, PORTCULLIS],
      events: [
        // A hound sprint (zero spawn lead-in) meets the seam the moment the transit hands over.
        hounds(2, 2, 'custom:10'),
        mortar(29, RAIL_RIGHT_BPS),
        tower(59, DECK_ML_BPS),
        mirrorWave(81, 2, 's_curve_right'),
        droneWave(124, 1, 0, 'pincer_dive_left'),
        // Lane relays: both sit in the laser gates' center lane (x in [104, 166]) — thread it to reach them.
        spawn(141, 'enemy_conduit_relay', 1, 0, RELAY_LANE_A_BPS, 'scroll_ground'),
        tower(144, DECK_MR_BPS),
        spawn(159, 'enemy_conduit_relay', 1, 0, RELAY_LANE_B_BPS, 'scroll_ground'),
        hounds(186, 3, 'custom:9'),
        mirrorWave(234, 3, 'dive_hook_right', 1),
        hounds(306, 2, 'custom:11'),
        // Blast doors: laser fences below each leaf, powered by the relay between them — snap it (both leaves
        // stagger and lose their relay plate) or brute-force a leaf; either trip also shatters the live gates.
        ...at(BLAST_DOOR_PAIR, 388),
        spawn(364, 'enemy_conduit_relay', 1, 0, RELAY_DOOR_BPS, 'scroll_ground'),
        mirrorWave(390, 2, 'flank_entry_right'),
        droneWave(438, 2, 30, 'uturn_left_high'),
        // Armored Zeppelin -> medal cache (10-sector Core cadence: S1/S4/S6/S8 crates; exempt).
        spawn(486, 'enemy_retrofit_zeppelin', 1, 0, 5_000, 'hover_then_leave', {
          entryOffsetFx: 6_144, hpScaleBps: 10_000, guaranteedDrop: 'medal_cache',
        }),
        mirrorWave(529, 3, 'pincer_left_to_right', 2),
        hounds(551, 2, 'custom:9'),
        mirrorWave(639, 2, 'sweep_left_wave'),
        // Portcullis relay: it sits in the starboard flank lane (x = 221 px), which the sliding slab narrows.
        spawn(650, 'enemy_conduit_relay', 1, 0, DECK_EDGE_R_BPS, 'scroll_ground'),
        hounds(661, 2, 'custom:8'),
        droneWave(683, 2, 26, 'pincer_dive_right'),
        mirrorWave(726, 3, 'uturn_center_left', 3),
        tower(769, DECK_MR_BPS),
        mirrorWave(813, 2, 'dive_hook_left'),
        droneWave(834, 2, 30, 's_curve_right'),
        tower(848, DECK_ML_BPS),
        // Pressure-only escorts (co-op) and a Threat 3+ second gate pair.
        coopMirrors(312, 'pincer_right_to_left'),
        ...at(BLAST_DOOR_PAIR, 429, { minThreatRank: 3 }),
        spawn(402, 'enemy_conduit_relay', 1, 0, RELAY_DOOR_BPS, 'scroll_ground', { minThreatRank: 3 }),
        tower(870, DECK_EDGE_L_BPS, { minThreatRank: 4 }),
      ],
    },

    /* ---- seg3: elastic transit II — Bastion Ramparts (1 filler + 1 final, air only) ---- */
    elasticTransit(
      3,
      [
        [
          either(escortPack(15, 3, 'uturn_right_high'), droneWave(24, 1, 0, 's_curve_right', { minThreatRank: 2 })),
          either(escortPack(15, 2, 'sweep_left_wave'), droneWave(22, 1, 0, 'pincer_dive_right')),
        ],
      ],
      [
        // Red Blimp #3 -> guaranteed Power pickup.
        either(blimp(53, 3_000), escortPack(15, 2, 'uturn_left_high'), droneWave(22, 1, 0, 's_curve_left')),
        either(blimp(53, 7_000), droneWave(19, 1, 0, 'sweep_right_low'), escortPack(20, 2, 's_curve_left')),
      ],
    ),
    /* ---- seg4: Act 2 — Trench Siege (780t) ---- */
    {
      kind: 'fixed_set_piece',
      index: 4,
      durationTicks: 780,
      scrollSpeedFx: SCROLL_BASE_FX,
      events: [
        // A hound sprint meets the seam, then twin rail artillery opens the siege.
        hounds(2, 2, 'custom:9'),
        mortar(29, RAIL_LEFT_BPS),
        mortar(29, RAIL_RIGHT_BPS),
        tower(29, DECK_ML_BPS),
        // Aegis projector: 65% DR on its 2 nearest defenders — break the dish first.
        spawn(60, 'enemy_bastion_aegis_projector', 1, 0, PROJ_L_BPS, 'scroll_ground'),
        mirrorWave(85, 3, 's_curve_right'),
        // Fortress fuel reserve on the moat-side deck strip: seg4 schedules no solid-wall hazard, so no laser gate
        // or sliding portcullis corridor ever crosses this band.
        spawn(130, 'enemy_fuel_depot', 1, 0, DECK_EDGE_L_BPS, 'scroll_ground', { hpScaleBps: 10_000 }),
        hounds(137, 2, 'custom:8'),
        droneWave(155, 2, 26, 'pincer_dive_left'),
        mirrorWave(202, 3, 'dive_hook_left', 1),
        spawn(226, 'enemy_bastion_aegis_projector', 1, 0, PROJ_R_BPS, 'scroll_ground'),
        // Second blast-door pair, powered by the relay riding between the leaves.
        ...at(BLAST_DOOR_PAIR, 276),
        spawn(256, 'enemy_conduit_relay', 1, 0, RELAY_DOOR_BPS, 'scroll_ground'),
        mirrorWave(280, 2, 'uturn_right_high'),
        hounds(327, 2, 'custom:8'),
        mirrorWave(374, 3, 'flank_entry_left', 2),
        tower(397, DECK_MR_BPS),
        spawn(420, 'enemy_bastion_aegis_projector', 1, 0, PROJ_L_BPS, 'scroll_ground'),
        mortar(436, RAIL_LEFT_BPS),
        mortar(463, RAIL_CENTER_BPS),
        tower(503, DECK_EDGE_R_BPS),
        mortar(565, RAIL_LEFT_BPS),
        mirrorWave(589, 3, 'sweep_left_wave', 3),
        tower(632, DECK_ML_BPS),
        mirrorWave(631, 2, 'pincer_right_to_left'),
        mortar(652, RAIL_CENTER_BPS),
        mortar(676, RAIL_LEFT_BPS),
        mirrorWave(751, 2, 'sweep_right_low', undefined, 20),
        // Pressure-only escorts (co-op) and Threat-gated reinforcements.
        droneWave(346, 1, 0, 'uturn_right_high', { coopOnly: true }),
        ...at(BLAST_DOOR_PAIR, 600, { minThreatRank: 3 }),
        spawn(557, 'enemy_conduit_relay', 1, 0, RELAY_DOOR_BPS, 'scroll_ground', { minThreatRank: 3 }),
        tower(737, DECK_EDGE_L_BPS, { minThreatRank: 4 }),
      ],
    },

    /* ---- seg5: elastic transit III — Citadel Keep Ascent (1 filler + 1 final, air only) ---- */
    elasticTransit(
      5,
      [
        [
          either(droneWave(20, 2, 26, 'pincer_dive_right')),
          either(escortPack(15, 3, 'sweep_right_low')),
        ],
      ],
      [
        // Red Blimp #4 -> guaranteed Power pickup before the Ironwake convoy.
        either(blimp(53, 5_000), escortPack(15, 2, 'uturn_right_high'), droneWave(22, 1, 0, 's_curve_right')),
        either(blimp(53, 5_000), droneWave(19, 1, 0, 'sweep_right_low'), escortPack(20, 2, 's_curve_left')),
      ],
    ),
    /* ---- seg6: Act 3 — Ironwake Convoy & Monolith Fortress Approach (810t, breather tail) ---- */
    {
      kind: 'fixed_set_piece',
      index: 6,
      durationTicks: 810,
      scrollSpeedFx: SCROLL_BASE_FX,
      isBreatherTail: true,
      events: [
        hounds(2, 3, 'custom:9', { spacingTicks: 12 }),
        // S9 Elite Mini-Boss: the 5-car "Ironwake" siege train rolls down the center rail and halts in formation
        // (t=187), stands for 6.7 s and rolls out fully inside the segment (last car off the field at t=796).
        spawn(24, 'enemy_ironwake_loco', 1, 0, -1, 'spline', {
          splineId: 'custom:0', hpScaleBps: 10_000, isMiniBoss: true, guaranteedDrop: 'medal_cache',
        }),
        spawn(46, 'enemy_ironwake_coupler', 1, 0, -1, 'spline', { splineId: 'custom:1' }),
        spawn(65, 'enemy_ironwake_armor', 1, 0, -1, 'spline', { splineId: 'custom:2' }),
        spawn(87, 'enemy_ironwake_coupler', 1, 0, -1, 'spline', { splineId: 'custom:3' }),
        spawn(106, 'enemy_ironwake_flak', 1, 0, -1, 'spline', { splineId: 'custom:4' }),
        spawn(128, 'enemy_ironwake_coupler', 1, 0, -1, 'spline', { splineId: 'custom:5' }),
        spawn(148, 'enemy_ironwake_cannon', 1, 0, -1, 'spline', { splineId: 'custom:6' }),
        // The fortress answers: deck lenses sweep the convoy's flanks while it holds.
        tower(112, DECK_MR_BPS),
        mirrorWave(156, 2, 's_curve_right'),
        droneWave(178, 2, 26, 'pincer_dive_left'),
        tower(222, DECK_EDGE_L_BPS),
        spawn(236, 'enemy_fuel_depot', 1, 0, DECK_EDGE_R_BPS, 'scroll_ground', { hpScaleBps: 10_000 }),
        mirrorWave(244, 2, 'flank_entry_left'),
        mirrorWave(272, 2, 'uturn_right_high'),
        mortar(333, RAIL_RIGHT_BPS),
        mirrorWave(367, 2, 'flank_entry_right'),
        mortar(399, RAIL_LEFT_BPS),
        mirrorWave(465, 3, 'uturn_center_left', 1),
        hounds(507, 2, 'custom:13'),
        // Brief breather before the Aegis Monolith: its last blast gate, then light escort sweeps only.
        ...at(BLAST_DOOR_PAIR, 648),
        spawn(583, 'enemy_conduit_relay', 1, 0, RELAY_DOOR_BPS, 'scroll_ground'),
        hounds(657, 3, 'custom:12', { spacingTicks: 20 }),
        mirrorWave(694, 2, 'uturn_center_right'),
        mirrorWave(731, 2, 'sweep_left_wave'),
        // Pressure-only escorts (co-op) and Threat-gated reinforcements.
        coopMirrors(246, 'pincer_left_to_right'),
        droneWave(466, 1, 0, 'uturn_right_high', { minThreatRank: 2 }),
        tower(614, DECK_MR_BPS, { minThreatRank: 4 }),
      ],
    },

    /* ---- seg7: Boss Warning -> Aegis Monolith ---- */
    {
      kind: 'boss',
      index: 7,
      bossId: 'boss_s9_aegis_monolith',
      entryTicks: 120,
    },
  ],
};
