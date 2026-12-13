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
//   - Rail hounds ride `custom:7..11`: they sprint a rail column and hop across to the next one (x in [66, 204]).
//   - Elastic transit segments (1, 3, 5) are strictly air-only (3 filler + 1 final each).
//   - Distinct rhythmic arc: 1_320 + 1_500 + 1_260 + 1_320 = 5_400t (90.0s).
//     Act 1 seg0 Outer Searchlight Perimeter · Act 2 seg2 Blast-Door Conduit Trench + seg4 Trench Siege ·
//     Act 3 seg6 Ironwake Convoy mid-boss -> breather -> Boss.
//   - 252 solo Threat-0 spawns (98% bespoke S9 ids): keeps the monotonic spawn-density chain
//     S8 247 < S9 252 < S10 253 of the Wave 2 base while the long-lived deck structures carry the siege pacing.
//   - 1 Elite Mini-Boss on seg6: the 5-car "Ironwake" siege train (loco `isMiniBoss`, 3 couplers, 3 cars).
//   - Red Blimp P-carriers: seg0 + the final sub-wave of each elastic transit (4 stage P drops).
//   - Armored Zeppelin on seg2 drops medal_cache (10-sector Core cadence: S1/S4/S6/S8 crates).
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
const TRAIN_HOLD_TICKS = 360;     // 6.0 s stand-up fight before the convoy rolls through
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
    { angle1024: 256, durationTicks: 360, speedBps: 8_000, fireActive: true },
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
/** Sector 3 yard shunters still run the bastion rails — a touch of legacy texture beside the bespoke roster. */
const shunter = (atTick: number, enemyId: 'enemy_rail_flak_car' | 'enemy_rail_cannon_car', railBps: number): SpawnEventDef =>
  spawn(atTick, enemyId, 1, 0, railBps, 'rail');
const coopMirrors = (atTick: number, splineId: string): SpawnEventDef =>
  spawn(atTick, 'enemy_mirror_escort', 2, 24, -1, 'spline', { splineId, coopOnly: true });

/** One equal-weight elastic variant from its spawn list. */
const either = (...events: SpawnEventDef[]): ElasticVariantDef => ({ weight: 1, events });
/** Elastic transit: exactly 3 optional filler sub-waves + 1 required final, every member air-only. */
const elasticTransit = (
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
  { atTick: 230, kind: 'solid_wall', forceFx: 0, telegraphTicks: 24, durationTicks: 450, xFx: 19_456, yFx: GATE_Y_FX, radiusFx: 7_168, halfWFx: GATE_HALF_H_FX },
  { atTick: 230, kind: 'solid_wall', forceFx: 0, telegraphTicks: 24, durationTicks: 450, xFx: 49_664, yFx: GATE_Y_FX, radiusFx: 7_168, halfWFx: GATE_HALF_H_FX },
];
// Portcullis: one 100 px slab sliding between x = 98 and 172 px — the flank lanes widen and narrow with it.
const PORTCULLIS: StageHazardEventDef = {
  atTick: 950, kind: 'solid_wall', forceFx: -140, telegraphTicks: 24, durationTicks: 420,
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
    /* ---- seg0: Act 1 — Outer Searchlight Perimeter (1_320t) ---- */
    {
      kind: 'fixed_set_piece',
      index: 0,
      durationTicks: 1_320,
      scrollSpeedFx: SCROLL_BASE_FX,
      events: [
        // The perimeter opens on a sweeping lens: dodge the cone or pop the tower.
        tower(30, DECK_ML_BPS),
        hounds(52, 2, 'custom:7'),
        mirrorWave(100, 3, 'sweep_right_wave', 1),
        tower(136, DECK_MR_BPS),
        mortar(170, RAIL_LEFT_BPS),
        shunter(196, 'enemy_rail_flak_car', RAIL_RIGHT_BPS),
        droneWave(224, 1, 0, 's_curve_left'),
        hounds(256, 2, 'custom:9'),
        tower(290, DECK_EDGE_L_BPS),
        // Red Blimp #1 -> guaranteed Power pickup.
        blimp(320, 5_000),
        mortar(350, RAIL_RIGHT_BPS),
        hounds(382, 2, 'custom:8'),
        tower(414, DECK_ML_BPS),
        mirrorWave(448, 2, 'uturn_right_high'),
        droneWave(480, 2, 26, 'pincer_dive_right'),
        mortar(512, RAIL_CENTER_BPS),
        shunter(534, 'enemy_rail_cannon_car', RAIL_LEFT_BPS),
        tower(556, DECK_EDGE_R_BPS),
        mirrorWave(588, 2, 'dive_hook_left'),
        hounds(620, 2, 'custom:10'),
        tower(652, DECK_MR_BPS),
        mortar(684, RAIL_LEFT_BPS),
        mirrorWave(748, 3, 'sweep_right_wave', 2),
        hounds(780, 2, 'custom:9'),
        tower(812, DECK_ML_BPS),
        mortar(844, RAIL_RIGHT_BPS),
        droneWave(876, 2, 30, 's_curve_right'),
        mirrorWave(908, 3, 'pincer_left_to_right', 3),
        hounds(940, 2, 'custom:11'),
        mortar(1_004, RAIL_CENTER_BPS),
        mirrorWave(1_036, 2, 'dive_hook_right'),
        tower(1_100, DECK_ML_BPS),
        hounds(1_132, 2, 'custom:7'),
        mirrorWave(1_164, 2, 'uturn_center_right'),
        mortar(1_196, RAIL_LEFT_BPS),
        droneWave(1_228, 2, 26, 'pincer_dive_left'),
        mirrorWave(1_260, 3, 'sweep_left_wave', 4),
        // Pressure-only escorts (co-op) and Threat-gated reinforcements (never part of the solo T0 count).
        coopMirrors(150, 'pincer_right_to_left'),
        hounds(600, 2, 'custom:9', { spacingTicks: 24, minThreatRank: 2 }),
        tower(1_000, DECK_EDGE_R_BPS, { minThreatRank: 4 }),
      ],
    },

    /* ---- seg1: elastic transit I — Inner Trench Perimeter (3 filler + 1 final, air only) ---- */
    elasticTransit(
      1,
      [
        [
          either(escortPack(16, 3, 's_curve_right'), coopMirrors(40, 'pincer_right_to_left')),
          either(droneWave(20, 1, 0, 'sweep_right_low'), escortPack(32, 2, 'dive_hook_left')),
        ],
        [
          either(escortPack(16, 3, 'uturn_center_left'), droneWave(30, 1, 0, 's_curve_left', { minThreatRank: 2 })),
          either(escortPack(16, 2, 'pincer_left_to_right'), droneWave(32, 1, 0, 'uturn_left_high')),
        ],
        [
          either(droneWave(20, 2, 12, 'pincer_dive_left')),
          either(escortPack(16, 3, 'sweep_left_wave')),
        ],
      ],
      [
        // Red Blimp #2 -> guaranteed Power pickup.
        either(blimp(54, 3_000), escortPack(32, 2, 'uturn_center_right'), droneWave(30, 1, 0, 's_curve_right')),
        either(blimp(54, 7_000), escortPack(32, 2, 's_curve_left'), droneWave(30, 1, 0, 'uturn_left_high')),
      ],
    ),
    /* ---- seg2: Act 2 — Blast-Door Conduit Trench (1_500t) ---- */
    {
      kind: 'fixed_set_piece',
      index: 2,
      durationTicks: 1_500,
      scrollSpeedFx: SCROLL_BASE_FX,
      // Laser gates at t=230 (shot cover + three lanes) and the sliding portcullis at t=950. Each carries a relay:
      // blow it to shatter the gates and scoop the hidden Medal Caches.
      hazardEvents: [...LASER_GATES, PORTCULLIS],
      events: [
        // A hound sprint (zero spawn lead-in) meets the seam the moment the transit hands over.
        hounds(2, 2, 'custom:10'),
        mortar(30, RAIL_LEFT_BPS),
        tower(98, DECK_ML_BPS),
        mirrorWave(134, 2, 's_curve_right'),
        mortar(170, RAIL_RIGHT_BPS),
        droneWave(206, 1, 0, 'pincer_dive_left'),
        // Lane relays: both sit in the laser gates' center lane (x in [104, 166]) — thread it to reach them.
        spawn(234, 'enemy_conduit_relay', 1, 0, RELAY_LANE_A_BPS, 'scroll_ground'),
        tower(240, DECK_MR_BPS),
        spawn(266, 'enemy_conduit_relay', 1, 0, RELAY_LANE_B_BPS, 'scroll_ground'),
        hounds(310, 3, 'custom:9'),
        tower(350, DECK_EDGE_L_BPS),
        mirrorWave(390, 3, 'dive_hook_right', 1),
        mortar(430, RAIL_CENTER_BPS),
        droneWave(470, 2, 28, 's_curve_left'),
        hounds(510, 2, 'custom:11'),
        mortar(550, RAIL_RIGHT_BPS),
        // Blast doors: laser fences below each leaf, powered by the relay between them — snap it (both leaves
        // stagger and lose their relay plate) or brute-force a leaf; either trip also shatters the live gates.
        ...at(BLAST_DOOR_PAIR, 606),
        spawn(606, 'enemy_conduit_relay', 1, 0, RELAY_DOOR_BPS, 'scroll_ground'),
        mirrorWave(650, 2, 'flank_entry_right'),
        shunter(690, 'enemy_rail_flak_car', RAIL_LEFT_BPS),
        droneWave(730, 2, 30, 'uturn_left_high'),
        // Armored Zeppelin -> medal cache (10-sector Core cadence: S1/S4/S6/S8 crates; exempt).
        spawn(810, 'enemy_retrofit_zeppelin', 1, 0, 5_000, 'hover_then_leave', {
          entryOffsetFx: 6_144, hpScaleBps: 10_000, guaranteedDrop: 'medal_cache',
        }),
        tower(846, DECK_ML_BPS),
        mirrorWave(882, 3, 'pincer_left_to_right', 2),
        hounds(918, 2, 'custom:9'),
        // Portcullis relay: it sits in the starboard flank lane (x = 221 px), which the sliding slab narrows.
        spawn(958, 'enemy_conduit_relay', 1, 0, DECK_EDGE_R_BPS, 'scroll_ground'),
        tower(994, DECK_MR_BPS),
        mortar(1_030, RAIL_CENTER_BPS),
        mirrorWave(1_066, 2, 'sweep_left_wave'),
        hounds(1_102, 2, 'custom:8'),
        droneWave(1_138, 2, 26, 'pincer_dive_right'),
        mortar(1_174, RAIL_LEFT_BPS),
        mirrorWave(1_210, 3, 'uturn_center_left', 3),
        shunter(1_246, 'enemy_rail_cannon_car', RAIL_RIGHT_BPS),
        tower(1_282, DECK_MR_BPS),
        mortar(1_318, RAIL_RIGHT_BPS),
        mirrorWave(1_354, 2, 'dive_hook_left'),
        droneWave(1_390, 2, 30, 's_curve_right'),
        tower(1_414, DECK_ML_BPS),
        mortar(1_466, RAIL_LEFT_BPS),
        // Pressure-only escorts (co-op) and a Threat 3+ second gate pair.
        coopMirrors(520, 'pincer_right_to_left'),
        ...at(BLAST_DOOR_PAIR, 670, { minThreatRank: 3 }),
        spawn(670, 'enemy_conduit_relay', 1, 0, RELAY_DOOR_BPS, 'scroll_ground', { minThreatRank: 3 }),
        tower(1_450, DECK_EDGE_L_BPS, { minThreatRank: 4 }),
      ],
    },

    /* ---- seg3: elastic transit II — Bastion Ramparts (3 filler + 1 final, air only) ---- */
    elasticTransit(
      3,
      [
        [
          either(escortPack(16, 3, 's_curve_left'), coopMirrors(40, 'pincer_left_to_right')),
          either(droneWave(20, 1, 0, 'sweep_right_low'), escortPack(32, 2, 'sweep_right_wave')),
        ],
        [
          either(escortPack(16, 3, 'uturn_center_right'), droneWave(30, 1, 0, 's_curve_right', { minThreatRank: 2 })),
          either(escortPack(16, 2, 'sweep_left_wave'), droneWave(32, 1, 0, 'pincer_dive_right')),
        ],
        [
          either(droneWave(20, 2, 12, 'pincer_dive_left')),
          either(escortPack(16, 3, 'sweep_right_low')),
        ],
      ],
      [
        // Red Blimp #3 -> guaranteed Power pickup.
        either(blimp(54, 3_000), escortPack(32, 2, 'uturn_center_left'), droneWave(30, 1, 0, 's_curve_left')),
        either(blimp(54, 7_000), droneWave(20, 1, 0, 'sweep_right_low'), escortPack(32, 2, 's_curve_left')),
      ],
    ),
    /* ---- seg4: Act 2 — Trench Siege (1_260t) ---- */
    {
      kind: 'fixed_set_piece',
      index: 4,
      durationTicks: 1_260,
      scrollSpeedFx: SCROLL_BASE_FX,
      events: [
        // A hound sprint meets the seam, then twin rail artillery opens the siege.
        hounds(2, 2, 'custom:9'),
        mortar(30, RAIL_LEFT_BPS),
        mortar(30, RAIL_RIGHT_BPS),
        tower(46, DECK_ML_BPS),
        // Aegis projector: 65% DR on its 2 nearest defenders — break the dish first.
        spawn(98, 'enemy_bastion_aegis_projector', 1, 0, PROJ_L_BPS, 'scroll_ground'),
        mirrorWave(136, 3, 's_curve_right'),
        tower(174, DECK_MR_BPS),
        hounds(222, 2, 'custom:8'),
        droneWave(250, 2, 26, 'pincer_dive_left'),
        mortar(288, RAIL_CENTER_BPS),
        mirrorWave(326, 3, 'dive_hook_left', 1),
        spawn(364, 'enemy_bastion_aegis_projector', 1, 0, PROJ_R_BPS, 'scroll_ground'),
        // Second blast-door pair, powered by the relay riding between the leaves.
        ...at(BLAST_DOOR_PAIR, 414),
        spawn(414, 'enemy_conduit_relay', 1, 0, RELAY_DOOR_BPS, 'scroll_ground'),
        mirrorWave(452, 2, 'uturn_right_high'),
        droneWave(490, 2, 30, 's_curve_right'),
        hounds(528, 2, 'custom:8'),
        mortar(566, RAIL_RIGHT_BPS),
        mirrorWave(604, 3, 'flank_entry_left', 2),
        tower(642, DECK_MR_BPS),
        spawn(678, 'enemy_bastion_aegis_projector', 1, 0, PROJ_L_BPS, 'scroll_ground'),
        shunter(704, 'enemy_rail_flak_car', RAIL_LEFT_BPS),
        mortar(748, RAIL_CENTER_BPS),
        tower(812, DECK_EDGE_R_BPS),
        mortar(912, RAIL_LEFT_BPS),
        mirrorWave(950, 3, 'sweep_left_wave', 3),
        tower(984, DECK_ML_BPS),
        mirrorWave(1_018, 2, 'pincer_right_to_left'),
        mortar(1_052, RAIL_CENTER_BPS),
        mortar(1_092, RAIL_LEFT_BPS),
        mirrorWave(1_212, 2, 'sweep_right_low', undefined, 20),
        // Pressure-only escorts (co-op) and Threat-gated reinforcements.
        droneWave(560, 1, 0, 'uturn_right_high', { coopOnly: true }),
        ...at(BLAST_DOOR_PAIR, 900, { minThreatRank: 3 }),
        spawn(900, 'enemy_conduit_relay', 1, 0, RELAY_DOOR_BPS, 'scroll_ground', { minThreatRank: 3 }),
        tower(1_190, DECK_EDGE_L_BPS, { minThreatRank: 4 }),
      ],
    },

    /* ---- seg5: elastic transit III — Citadel Keep Ascent (3 filler + 1 final, air only) ---- */
    elasticTransit(
      5,
      [
        [
          either(escortPack(16, 3, 's_curve_right'), coopMirrors(40, 'pincer_right_to_left')),
          either(droneWave(20, 1, 0, 'sweep_left_low'), escortPack(32, 2, 'sweep_left_wave')),
        ],
        [
          either(escortPack(16, 3, 'uturn_center_right'), droneWave(30, 1, 0, 's_curve_left', { minThreatRank: 2 })),
          either(escortPack(16, 2, 'dive_hook_right'), droneWave(32, 1, 0, 'sweep_right_low')),
        ],
        [
          either(droneWave(20, 2, 12, 'pincer_dive_right')),
          either(escortPack(16, 3, 'sweep_right_low')),
        ],
      ],
      [
        // Red Blimp #4 -> guaranteed Power pickup before the Ironwake convoy.
        either(blimp(54, 5_000), escortPack(32, 2, 'uturn_center_right'), droneWave(30, 1, 0, 's_curve_right')),
        either(blimp(54, 5_000), droneWave(20, 1, 0, 'sweep_right_low'), escortPack(32, 2, 's_curve_left')),
      ],
    ),
    /* ---- seg6: Act 3 — Ironwake Convoy & Monolith Fortress Approach (1_320t, breather tail) ---- */
    {
      kind: 'fixed_set_piece',
      index: 6,
      durationTicks: 1_320,
      scrollSpeedFx: SCROLL_BASE_FX,
      isBreatherTail: true,
      events: [
        hounds(2, 3, 'custom:9', { spacingTicks: 12 }),
        tower(46, DECK_ML_BPS),
        // S9 Elite Mini-Boss: the 5-car "Ironwake" siege train rolls down the center rail and halts in formation.
        spawn(60, 'enemy_ironwake_loco', 1, 0, -1, 'spline', {
          splineId: 'custom:0', hpScaleBps: 10_000, isMiniBoss: true, guaranteedDrop: 'medal_cache',
        }),
        spawn(82, 'enemy_ironwake_coupler', 1, 0, -1, 'spline', { splineId: 'custom:1' }),
        spawn(101, 'enemy_ironwake_armor', 1, 0, -1, 'spline', { splineId: 'custom:2' }),
        spawn(123, 'enemy_ironwake_coupler', 1, 0, -1, 'spline', { splineId: 'custom:3' }),
        spawn(142, 'enemy_ironwake_flak', 1, 0, -1, 'spline', { splineId: 'custom:4' }),
        spawn(164, 'enemy_ironwake_coupler', 1, 0, -1, 'spline', { splineId: 'custom:5' }),
        spawn(184, 'enemy_ironwake_cannon', 1, 0, -1, 'spline', { splineId: 'custom:6' }),
        // The fortress answers: rail artillery rides beside the convoy while deck lenses sweep its flanks.
        mortar(124, RAIL_LEFT_BPS),
        tower(182, DECK_MR_BPS),
        mortar(218, RAIL_RIGHT_BPS),
        mirrorWave(254, 2, 's_curve_right'),
        droneWave(290, 2, 26, 'pincer_dive_left'),
        tower(362, DECK_EDGE_L_BPS),
        mirrorWave(398, 2, 'dive_hook_right'),
        mirrorWave(442, 2, 'uturn_right_high'),
        mortar(542, RAIL_RIGHT_BPS),
        mirrorWave(598, 2, 'flank_entry_right'),
        mortar(650, RAIL_CENTER_BPS),
        mirrorWave(758, 3, 'uturn_center_left', 1),
        hounds(826, 2, 'custom:9'),
        mortar(888, RAIL_LEFT_BPS),
        // Brief breather before the Aegis Monolith: its last blast gate, then light escort sweeps only.
        ...at(BLAST_DOOR_PAIR, 950),
        spawn(950, 'enemy_conduit_relay', 1, 0, RELAY_DOOR_BPS, 'scroll_ground'),
        hounds(1_070, 3, 'custom:9', { spacingTicks: 20 }),
        mirrorWave(1_130, 2, 'uturn_center_right'),
        mirrorWave(1_190, 2, 'sweep_left_wave'),
        mirrorWave(1_244, 2, 'uturn_center_right', undefined, 16),
        // Pressure-only escorts (co-op) and Threat-gated reinforcements.
        coopMirrors(400, 'pincer_left_to_right'),
        droneWave(760, 1, 0, 'uturn_right_high', { minThreatRank: 2 }),
        tower(1_000, DECK_MR_BPS, { minThreatRank: 4 }),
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
