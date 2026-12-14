// Fire Sharker — Sector 10 "Apex Overlord — Stratosphere Ascent, Flagship Deck & Inner Reactor Trench" stage
// script (Act V Finale, 1.38x HP).
//
// Three-act finale over a 3_720t fixed arc (D-082 pacing compression; seg0 780 + seg2 840 + seg4 1_020 + seg5 840 +
// seg6 240):
//   Act 1  seg0        Stratosphere Climb — telegraphed jetstream crosswinds (<= 80 fx/t, >= 48t warnings, so the
//                      S8 Sky-Reef Trophy rides them), Crimson Royal Guard swoops and the first prism fences.
//   Act 2  seg2 + seg4 Flagship Exterior Deck — catapult silos and dorsal supercannons on the flight line, Aegis
//                      Wardens with flanking shield pods, the Retrofit Zeppelin on the golden bridge, climaxing in
//                      The Crimson Triarchy 3-ace mid-boss.
//   Act 3  seg5        Inner Reactor Trench — the lethal narrowing conduit (240 px -> 120 px) with alternating
//                      plasma exhaust vents, weaving past prism relays and royal guards.
//          seg6        Breather — the trench opens into the Reactor Core, then Boss `boss_s10_crimson_sovereign`.
//
// Elastic-Invariant Surface-Safe X-Corridors (LOCKED CONTRACT — keeps `tests/render/coreStageTiles.test.ts` at 100%):
//   - seg 0..1 = upper-stratosphere twilight cloud sea ('cloud_abyss'): ZERO ground spawns!
//   - seg 2..5 = colossal flying Crimson Sovereign flagship 'deck' spanning x in [28, 242] px.
//     ALL S10 ground enemies spawn with moveSpeedFx: 0 on the seg 2 / seg 4 flight deck inside x in [64, 206] px
//     (xFracBps 2_400..7_600; on seg 2 never before atTick 65 — the first 48 px are the inset prow).
//     The seg 3 deck is the aft catapult bay and seg 5 the reactor trench: both air-only.
//   - seg 6..7 = 'cloud_abyss': ZERO ground spawns!
//   - Elastic transit segments (1, 3) are strictly air-only (1 filler + 1 final each).
//   - Trench flyers stream down the conduit centre: packs span x in [111, 159] px only while the conduit is
//     still wider than 220 px and tighten to [131, 139] px as the walls close, so nothing lures a pilot toward
//     the lethal conduit walls and every unit clears the 120 px end corridor (x in [75, 195]). Rotating prism
//     chords stay up at the 80..136 px line; no fence ever spans the pilot's hold lane inside the trench.
//   - ~230 solo Threat-0 spawns (100% bespoke S10 combat ids): keeps the monotonic spawn-density chain
//     S8 < S9 < S10 of the Wave 2 base while the long-lived deck emplacements carry the pacing.
//   - 2 Elite Mini-Boss events on seg4: the Crimson Triarchy's flagged Lancer + Vesper aces (the Binder flies as
//     their unflagged wingman: same hull, no 1.25x elite body).
//   - Red Blimp P-carriers: seg0, the final sub-wave of each elastic transit and the seg6 breather (4 stage P drops).
//   - Armored Zeppelin on seg 4 drops medal_cache (final stage: no Refit interruption; boss goes straight to Victory).
//   - Bomb Depot on the seg 2 flagship deck (even sector); Fuel Depot on the seg 2 flagship deck.
import { SCROLL_BASE_FX, SCROLL_ELASTIC_MAX_FX, TERRAIN_TILE_FX } from '../../sim/constants';
import type {
  ElasticTransitSegmentDef,
  ElasticVariantDef,
  SectorDef,
  SpawnEventDef,
  SplinePathDef,
  StageHazardEventDef,
} from '../types';

const S10_HP = 13_800; // 1.38x combat HP (plateau-aware Act V finale; exempt: supply/P/Zeppelin)

type SplineStep = SplinePathDef['steps'][number];

/* ---- Royal Guard swoops (base speed 352 fx/t; dash legs 15_000..30_000 bps) ---- */
const GUARD_SPAWN_Y_FX = -3_072;
// -12 px, the library's top-entry row. The spawn lead-in slides each unit in from fully off-screen at its first-leg
// rate, and every path opens with a short doubled-rate entry dash, so that lead-in stays <= 9t (guards) / 14t (pods).

/**
 * Dash-weave run: the port bow to the starboard quarter and back out the port side. Three fast shallow-steep
 * legs out, a 16t drop, three mirrored legs home — one boomerang lance thrown on the way in.
 */
const GUARD_WEAVE_RUN: readonly SplineStep[] = [
  { angle1024: 256, durationTicks: 6, speedBps: 30_000 },
  { angle1024: 32, durationTicks: 26, speedBps: 20_000, fireActive: true },
  { angle1024: 96, durationTicks: 26, speedBps: 20_000, fireActive: true },
  { angle1024: 32, durationTicks: 26, speedBps: 20_000, fireActive: true },
  { angle1024: 256, durationTicks: 16, speedBps: 20_000, fireActive: true },
  { angle1024: 480, durationTicks: 26, speedBps: 20_000, fireActive: true },
  { angle1024: 416, durationTicks: 26, speedBps: 20_000, fireActive: true },
  { angle1024: 480, durationTicks: 40, speedBps: 20_000, fireActive: true },
];
const GUARD_WEAVE_RUN_R: readonly SplineStep[] = [
  { angle1024: 256, durationTicks: 6, speedBps: 30_000 },
  { angle1024: 480, durationTicks: 26, speedBps: 20_000, fireActive: true },
  { angle1024: 416, durationTicks: 26, speedBps: 20_000, fireActive: true },
  { angle1024: 480, durationTicks: 26, speedBps: 20_000, fireActive: true },
  { angle1024: 256, durationTicks: 16, speedBps: 20_000, fireActive: true },
  { angle1024: 32, durationTicks: 26, speedBps: 20_000, fireActive: true },
  { angle1024: 96, durationTicks: 26, speedBps: 20_000, fireActive: true },
  { angle1024: 32, durationTicks: 40, speedBps: 20_000, fireActive: true },
];
/** Trench weave: a +-6 px snake down the conduit centre line (x in [127, 139] px), one lance thrown on the way down. */
const GUARD_TRENCH_WEAVE: readonly SplineStep[] = [
  { angle1024: 256, durationTicks: 9, speedBps: 30_000 },
  { angle1024: 205, durationTicks: 24, speedBps: 12_500, fireActive: true },
  { angle1024: 307, durationTicks: 24, speedBps: 12_500, fireActive: true },
  { angle1024: 205, durationTicks: 24, speedBps: 12_500, fireActive: true },
  { angle1024: 307, durationTicks: 24, speedBps: 12_500, fireActive: true },
  { angle1024: 205, durationTicks: 24, speedBps: 12_500, fireActive: true },
  { angle1024: 307, durationTicks: 24, speedBps: 12_500, fireActive: true },
  { angle1024: 256, durationTicks: 60, speedBps: 25_000, fireActive: true },
];
/** Trench sway: a slow +-8 px zigzag down the conduit centre (x in [127, 142] px) for the centre columns. */
const GUARD_TRENCH_SWAY: readonly SplineStep[] = [
  { angle1024: 256, durationTicks: 10, speedBps: 25_000 },
  { angle1024: 216, durationTicks: 36, speedBps: 12_500, fireActive: true },
  { angle1024: 296, durationTicks: 36, speedBps: 12_500, fireActive: true },
  { angle1024: 216, durationTicks: 36, speedBps: 12_500, fireActive: true },
  { angle1024: 296, durationTicks: 36, speedBps: 12_500, fireActive: true },
  { angle1024: 216, durationTicks: 36, speedBps: 12_500, fireActive: true },
  { angle1024: 296, durationTicks: 36, speedBps: 12_500, fireActive: true },
  { angle1024: 256, durationTicks: 60, speedBps: 25_000, fireActive: true },
];
/** Cold trench drift: the sway geometry with the guns cold — the closing-conduit packs are hull obstacles only. */
const GUARD_TRENCH_DRIFT: readonly SplineStep[] = [
  { angle1024: 256, durationTicks: 10, speedBps: 25_000 },
  { angle1024: 216, durationTicks: 36, speedBps: 12_500 },
  { angle1024: 296, durationTicks: 36, speedBps: 12_500 },
  { angle1024: 216, durationTicks: 36, speedBps: 12_500 },
  { angle1024: 296, durationTicks: 36, speedBps: 12_500 },
  { angle1024: 216, durationTicks: 36, speedBps: 12_500 },
  { angle1024: 296, durationTicks: 36, speedBps: 12_500 },
  { angle1024: 256, durationTicks: 60, speedBps: 25_000 },
];
/** Dive through the pilot's column, low hook, then climb back out the top. */
const GUARD_DIVE_CLIMB: readonly SplineStep[] = [
  { angle1024: 256, durationTicks: 10, speedBps: 25_000, fireActive: true },
  { angle1024: 282, durationTicks: 56, speedBps: 20_000, fireActive: true },
  { angle1024: 302, durationTicks: 24, speedBps: 20_000, fireActive: true },
  { angle1024: 512, durationTicks: 14, speedBps: 15_000, fireActive: true },
  { angle1024: 790, durationTicks: 56, speedBps: 25_000, fireActive: true },
  { angle1024: 768, durationTicks: 60, speedBps: 25_000 },
];

/* ---- Prism Relay (base speed 224 fx/t) ---- */
const RELAY_SPAWN_Y_FX = -3_072; // -12 px, the library's top-entry row (the spawn lead-in slides every crystal in fully off-screen)

/**
 * Crystal orbit: drop to the loop's top, fly one clockwise 16-gon revolution, then dive down the loop axis.
 * A 16-gon leg spans 0.39 x the loop radius: 8t at 25_000 bps is a 45 px radius (69t entry reaches the 68 px line),
 * 10t at 12_500 bps a 28 px radius (85t entry reaches the 80 px line). Two relays in trail on one orbit tie the
 * prism fence into a rotating chord.
 */
const crystalOrbit = (
  id: string,
  centerXPx: number,
  entryTicks: number,
  legTicks: number,
  legBps: number,
  tail: readonly SplineStep[],
): SplinePathDef => {
  const steps: SplineStep[] = [{ angle1024: 256, durationTicks: entryTicks, speedBps: 12_500 }];
  for (let i = 0; i < 16; i += 1) {
    steps.push({ angle1024: (32 + 64 * i) & 1_023, durationTicks: legTicks, speedBps: legBps, fireActive: true });
  }
  return { id, startXFx: centerXPx * 256, startYFx: RELAY_SPAWN_Y_FX, steps: [...steps, ...tail] };
};
/** Open-sky orbits dive back down the loop axis once the revolution ends. */
const ORBIT_DIVE_EXIT: readonly SplineStep[] = [{ angle1024: 256, durationTicks: 60, speedBps: 25_000, fireActive: true }];
/** Trench orbit: hold 150 t at the loop top, then climb out the top — it never drifts down through the pilot's lane. */
const ORBIT_HOLD_EXIT: readonly SplineStep[] = [
  { angle1024: 256, durationTicks: 150, pause: true, fireActive: true },
  { angle1024: 768, durationTicks: 80, speedBps: 25_000 },
];

/**
 * Fence drop: a straight 1.75 px/t descent of the whole 360 px field in 213t. Pairs on this column drop as a linked
 * gate and never linger (a relay the pilot lets through is off the field inside 4 s).
 */
const RELAY_FENCE_DROP: readonly SplineStep[] = [{ angle1024: 256, durationTicks: 240, speedBps: 20_000, fireActive: true }];

/** Trench relay snake: a +-6 px weave down the conduit centre (x in [124, 136] px) slow enough to fence in trail. */
const RELAY_TRENCH_WEAVE: readonly SplineStep[] = [
  { angle1024: 256, durationTicks: 23, speedBps: 12_500 },
  { angle1024: 205, durationTicks: 36, speedBps: 12_500, fireActive: true },
  { angle1024: 307, durationTicks: 36, speedBps: 12_500, fireActive: true },
  { angle1024: 205, durationTicks: 36, speedBps: 12_500, fireActive: true },
  { angle1024: 307, durationTicks: 36, speedBps: 12_500, fireActive: true },
  { angle1024: 205, durationTicks: 36, speedBps: 12_500, fireActive: true },
  { angle1024: 307, durationTicks: 36, speedBps: 12_500, fireActive: true },
  { angle1024: 256, durationTicks: 60, speedBps: 25_000, fireActive: true },
];

/* ---- The Crimson Triarchy (base speed 384 fx/t): three role splines, each ace cycles Lancer -> Vesper -> Binder ---- */
const ACE_SPAWN_Y_FX = -3_072; // -12 px, the library's top-entry row (the spawn lead-in slides each ace in fully off-screen)
/** Shared entry: drop to the 61 px line. */
const ACE_ENTRY: SplineStep = { angle1024: 256, durationTicks: 39, speedBps: 12_500, fireActive: true };
/** Lancer dive: a two-leg dive to the 231 px line, a low hook, and the climb back to the entry line. */
const ACE_DIVE: readonly SplineStep[] = [
  { angle1024: 280, durationTicks: 50, speedBps: 20_000, fireActive: true },
  { angle1024: 304, durationTicks: 8, speedBps: 20_000, fireActive: true },
  { angle1024: 512, durationTicks: 12, speedBps: 15_000, fireActive: true },
  { angle1024: 816, durationTicks: 8, speedBps: 20_000, fireActive: true },
  { angle1024: 792, durationTicks: 50, speedBps: 20_000, fireActive: true },
];
/** Vesper spiral: two clockwise 16-gon revolutions (9t legs at 12_500 bps = 43 px radius), opening on heading `h0`. */
const aceSpiral = (h0: number): SplineStep[] => {
  const steps: SplineStep[] = [];
  for (let i = 0; i < 32; i += 1) {
    steps.push({ angle1024: (h0 + 64 * i) & 1_023, durationTicks: 9, speedBps: 12_500, fireActive: true });
  }
  return steps;
};
/** Binder crossfire: east 90 px, west 180 px, east 90 px along the line, a shallow V keeping the lane on one level. */
const ACE_CROSSFIRE: readonly SplineStep[] = [
  { angle1024: 20, durationTicks: 30, speedBps: 20_000, fireActive: true },
  { angle1024: 532, durationTicks: 60, speedBps: 20_000, fireActive: true },
  { angle1024: 20, durationTicks: 30, speedBps: 20_000, fireActive: true },
];
/** Roll-out: 80t down the line, then the base-speed dive carries every ace off the field. */
const ACE_EXIT: SplineStep = { angle1024: 256, durationTicks: 80, speedBps: 25_000, fireActive: true };
const acePath = (id: string, startXPx: number, steps: readonly SplineStep[]): SplinePathDef => ({
  id, startXFx: startXPx * 256, startYFx: ACE_SPAWN_Y_FX, steps,
});
/**
 * Every block hands the next its entry line (61 px) and a closed position loop, so each role order stays on the
 * field: the Lancer dives first, the Vesper spirals first, the Binder strafes the crossfire lane first.
 * One role cycle is 655t (entry 39 + dive 128 + spiral 288 + crossfire 120 + roll-out 80), so an ace launched at
 * t=356 has flown its full cycle and started its dive out by t=1011, inside the 1_020t segment.
 */
const TRIARCHY_LANCER_PATH: readonly SplineStep[] = [ACE_ENTRY, ...ACE_DIVE, ...aceSpiral(824), ...ACE_CROSSFIRE, ACE_EXIT];
const TRIARCHY_VESPER_PATH: readonly SplineStep[] = [ACE_ENTRY, ...aceSpiral(288), ...ACE_CROSSFIRE, ...ACE_DIVE, ACE_EXIT];
const TRIARCHY_BINDER_PATH: readonly SplineStep[] = [ACE_ENTRY, ...ACE_CROSSFIRE, ...ACE_DIVE, ...aceSpiral(824), ACE_EXIT];

const S10_FLIGHT_PATHS: readonly SplinePathDef[] = [
  { id: 'guard_weave_run', startXFx: 3_072, startYFx: GUARD_SPAWN_Y_FX, steps: GUARD_WEAVE_RUN },          // custom:0
  { id: 'guard_weave_run_r', startXFx: 66_048, startYFx: GUARD_SPAWN_Y_FX, steps: GUARD_WEAVE_RUN_R },     // custom:1
  { id: 'guard_trench_weave', startXFx: 32_512, startYFx: GUARD_SPAWN_Y_FX, steps: GUARD_TRENCH_WEAVE },  // custom:2
  { id: 'guard_dive_climb', startXFx: 38_400, startYFx: GUARD_SPAWN_Y_FX, steps: GUARD_DIVE_CLIMB },      // custom:3
  crystalOrbit('relay_orbit_port', 96, 69, 8, 25_000, ORBIT_DIVE_EXIT),                                  // custom:4
  crystalOrbit('relay_orbit_center', 135, 69, 8, 25_000, ORBIT_DIVE_EXIT),                               // custom:5
  crystalOrbit('relay_orbit_starboard', 174, 69, 8, 25_000, ORBIT_DIVE_EXIT),                            // custom:6
  crystalOrbit('relay_orbit_trench', 135, 85, 10, 12_500, ORBIT_HOLD_EXIT),                              // custom:7
  { id: 'relay_trench_weave', startXFx: 31_744, startYFx: RELAY_SPAWN_Y_FX, steps: RELAY_TRENCH_WEAVE },  // custom:8
  acePath('triarchy_lancer', 165, TRIARCHY_LANCER_PATH),                                                   // custom:9
  acePath('triarchy_vesper', 138, TRIARCHY_VESPER_PATH),                                                   // custom:10
  acePath('triarchy_binder', 135, TRIARCHY_BINDER_PATH),                                                   // custom:11
  { id: 'guard_trench_sway', startXFx: 32_512, startYFx: GUARD_SPAWN_Y_FX, steps: GUARD_TRENCH_SWAY },    // custom:12
  { id: 'guard_trench_drift', startXFx: 32_512, startYFx: GUARD_SPAWN_Y_FX, steps: GUARD_TRENCH_DRIFT },  // custom:13
  { id: 'relay_fence_drop', startXFx: 34_560, startYFx: RELAY_SPAWN_Y_FX, steps: RELAY_FENCE_DROP },      // custom:14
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
): SpawnEventDef => ({ atTick, enemyId, count, spacingTicks, xFracBps, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: S10_HP, path, ...extra });

/** Royal Guard swoop: `count` lancers in trail on one spline (14t spacing). */
const guards = (atTick: number, count: number, splineId: string, extra: SpawnExtra = {}): SpawnEventDef =>
  spawn(atTick, 'enemy_sovereign_royal_guard', count, 14, -1, 'spline', { splineId, ...extra });
/** Shield-pod picket: `count` pods in trail on one spline (18t spacing). */
const pods = (atTick: number, count: number, splineId: string, extra: SpawnExtra = {}): SpawnEventDef =>
  spawn(atTick, 'enemy_sovereign_warden_shield', count, 18, -1, 'spline', { splineId, ...extra });
/** Prism fence: two relays on one `sine` leg, `xFracBps + xStepBps` apart (the fence spans them). */
const relayPair = (atTick: number, xFracBps: number, xStepBps: number, extra: SpawnExtra = {}): SpawnEventDef =>
  spawn(atTick, 'enemy_sovereign_prism_relay', 2, 0, xFracBps, 'sine', { xStepBps, ...extra });
/**
 * Transit prism gate: the fence pair `xStepBps` apart around `xFracBps` on the fence-drop column (a positive
 * `xFracBps` re-authors the column, so both open on the entry row). Only for elastic transits: a sine pair outlives
 * its sub-wave by ~7 s and a relay that slipped past would hold the sub-wave open.
 */
const relayGate = (atTick: number, xFracBps: number, xStepBps: number, extra: SpawnExtra = {}): SpawnEventDef =>
  spawn(atTick, 'enemy_sovereign_prism_relay', 2, 0, xFracBps, 'spline', { splineId: 'custom:14', xStepBps, entryOffsetFx: 3_072, ...extra });
/**
 * Trench pack: `count` flyers in trail on a conduit-centre spline, mirrored `staggerBps` apart around x = 135 px.
 * A positive `xFracBps` hands the pack its own column, so the spline's start row is re-authored here (entry row).
 */
const trenchPack = (
  atTick: number,
  enemyId: SpawnEventDef['enemyId'],
  count: number,
  spacingTicks: number,
  splineId: string,
  staggerBps: number,
  extra: SpawnExtra = {},
): SpawnEventDef =>
  spawn(atTick, enemyId, count, spacingTicks, 5_000 - ((count - 1) * staggerBps >> 1), 'spline', {
    splineId, xStepBps: staggerBps, entryOffsetFx: 3_072, ...extra,
  });
const trenchGuards = (atTick: number, count: number, splineId: string, staggerBps: number, extra: SpawnExtra = {}): SpawnEventDef =>
  trenchPack(atTick, 'enemy_sovereign_royal_guard', count, 12, splineId, staggerBps, extra);
const trenchPods = (atTick: number, count: number, splineId: string, staggerBps: number, extra: SpawnExtra = {}): SpawnEventDef =>
  trenchPack(atTick, 'enemy_sovereign_warden_shield', count, 12, splineId, staggerBps, extra);
/** Prism relays in trail on one spline (`spacingTicks` apart): on an orbit the fence is a rotating chord. */
const relayTrail = (atTick: number, splineId: string, spacingTicks: number, extra: SpawnExtra = {}): SpawnEventDef =>
  spawn(atTick, 'enemy_sovereign_prism_relay', 2, spacingTicks, -1, 'spline', { splineId, ...extra });
/** A lone crystal relay (no partner in range: the fence clock parks and it only spits prism shards). */
const relaySolo = (atTick: number, splineId: string, extra: SpawnExtra = {}): SpawnEventDef =>
  spawn(atTick, 'enemy_sovereign_prism_relay', 1, 0, -1, 'spline', { splineId, ...extra });
/** One Crimson Triarchy ace on its role spline. */
const ace = (atTick: number, splineId: string, extra: SpawnExtra = {}): SpawnEventDef =>
  spawn(atTick, 'enemy_triarchy_ace', 1, 0, -1, 'spline', { splineId, ...extra });
/** Flagship deck emplacements (moveSpeedFx 0: they ride the deck scroll). */
const silo = (atTick: number, xFracBps: number, extra: SpawnExtra = {}): SpawnEventDef =>
  spawn(atTick, 'enemy_sovereign_catapult_silo', 1, 0, xFracBps, 'scroll_ground', extra);
const supercannon = (atTick: number, xFracBps: number, extra: SpawnExtra = {}): SpawnEventDef =>
  spawn(atTick, 'enemy_deck_supercannon', 1, 0, xFracBps, 'scroll_ground', extra);
/** Aegis Warden at the hold line with one shield pod on each wing (both inside the relay's 100 px reach). */
const wardenWing = (atTick: number, xFracBps: number, extra: SpawnExtra = {}): readonly SpawnEventDef[] => [
  spawn(atTick, 'enemy_sovereign_aegis_warden', 1, 0, xFracBps, 'hover_then_leave', { entryOffsetFx: 6_144, ...extra }),
  spawn(atTick, 'enemy_sovereign_warden_shield', 2, 0, xFracBps - 1_100, 'hover_then_leave', {
    xStepBps: 2_200, entryOffsetFx: 6_144, ...extra,
  }),
];

/** One equal-weight elastic variant from its spawn list. */
const either = (...events: SpawnEventDef[]): ElasticVariantDef => ({ weight: 1, events });
/** Elastic transit: exactly 1 optional filler sub-wave + 1 required final (D-082), every member air-only. */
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

/** Red Blimp P-carrier (strict 10_000 exemption): drops a guaranteed Power pickup. */
const blimp = (atTick: number, xFracBps: number): SpawnEventDef => ({
  atTick, enemyId: 'enemy_red_blimp', count: 1, spacingTicks: 0, xFracBps, xStepBps: 0, entryOffsetFx: 4_096,
  hpScaleBps: 10_000, path: 'hover_then_leave',
});

/**
 * Act 1 stratosphere jetstream: telegraphed crosswind gusts (<= 80 fx/t, >= 48t warning). Each gust telegraphs and
 * expires before the next begins (the stage wind is a single pending/active channel); the live windows are scaled
 * with the 780t act so all four gusts keep full telegraph + active room inside the segment.
 */
const JETSTREAM_GUSTS: readonly StageHazardEventDef[] = [
  { atTick: 50, kind: 'wind', forceFx: 72, telegraphTicks: 54, durationTicks: 108, xFx: 0 },
  { atTick: 240, kind: 'wind', forceFx: -72, telegraphTicks: 54, durationTicks: 108, xFx: 0 },
  { atTick: 420, kind: 'wind', forceFx: 80, telegraphTicks: 48, durationTicks: 130, xFx: 0 },
  { atTick: 620, kind: 'wind', forceFx: -64, telegraphTicks: 48, durationTicks: 86, xFx: 0 },
];

/**
 * Flagship deck crosswinds (Act 2): the same telegraphed jetstream gusts keep a clean rhythm over the open flight
 * deck, alternating port / starboard every ~240 t (54 t warning, 105 t live, never two live at once).
 */
const DECK_GUSTS_SEG2: readonly StageHazardEventDef[] = [
  { atTick: 90, kind: 'wind', forceFx: 64, telegraphTicks: 54, durationTicks: 105, xFx: 0 },
  { atTick: 330, kind: 'wind', forceFx: -64, telegraphTicks: 54, durationTicks: 105, xFx: 0 },
  { atTick: 570, kind: 'wind', forceFx: 64, telegraphTicks: 54, durationTicks: 105, xFx: 0 },
];

/** Golden Bridge: a gust before the Triarchy boarding run and one as the aces peel off into the reactor breach. */
const DECK_GUSTS_SEG4: readonly StageHazardEventDef[] = [
  { atTick: 200, kind: 'wind', forceFx: -64, telegraphTicks: 54, durationTicks: 105, xFx: 0 },
  { atTick: 800, kind: 'wind', forceFx: 64, telegraphTicks: 54, durationTicks: 105, xFx: 0 },
];

/**
 * Reactor Trench plasma exhaust vents: alternating port (x = 69 px) / starboard (x = 201 px) columns on the drawn
 * conduit lips that flush the wall lanes every 360t (54t telegraph, 54t live; never two live at once). Each vent
 * reaches only 5 px in from its lip, so the lane x in [80, 190] px that every trench flyer keeps to stays
 * vent-free — hug a conduit wall and it vents on you.
 */
const PLASMA_VENTS: readonly StageHazardEventDef[] = [
  { atTick: 240, kind: 'slag_jet', forceFx: 0, telegraphTicks: 54, durationTicks: 54, intervalTicks: 360,
    xFx: 17_664, halfWFx: 1_280, damageSub: 150 },
  { atTick: 360, kind: 'slag_jet', forceFx: 0, telegraphTicks: 54, durationTicks: 54, intervalTicks: 360,
    xFx: 51_456, halfWFx: 1_280, damageSub: 150 },
];

export const SECTOR_10: SectorDef = {
  id: 'sec_10_apex_overlord',
  index: 9,
  actIndex: 5,
  trackId: 'bgm_sector10',
  bossTrackId: 'bgm_boss_sovereign',
  techTier: 5,
  bossId: 'boss_s10_crimson_sovereign',
  /** 10-sector locked stage boss HP multiplier -> 21,216 HP effective Refit boss HP (monotonic S1 -> S10). */
  bossHpMultBps: 6_800,
  clearNoHitBonusScore: 15,
  clearXpReward: 400,
  customFlightPaths: S10_FLIGHT_PATHS,
  segments: [
    /* ---- seg0: Act 1 — Stratosphere Climb (780t, 'cloud_abyss', ZERO ground spawns) ---- */
    {
      kind: 'fixed_set_piece',
      index: 0,
      durationTicks: 780,
      scrollSpeedFx: SCROLL_BASE_FX,
      hazardEvents: JETSTREAM_GUSTS,
      events: [
        // Vanguard swoop meets the first gust telegraph (Squadron-Wipe -> medal cache).
        guards(8, 5, 'custom:0', { formationId: 1, formationBonusDrop: 'medal_cache' }),
        relayPair(80, 2_600, 4_800),
        guards(126, 5, 'custom:1', { formationId: 2, formationBonusDrop: 'medal_cache' }),
        relayTrail(184, 'custom:4', 64),
        guards(230, 5, 'dive_hook_right'),
        // Red Blimp #1 -> guaranteed Power pickup.
        blimp(346, 5_000),
        pods(378, 3, 'dive_hook_left'),
        guards(408, 5, 's_curve_left', { formationId: 3, formationBonusDrop: 'medal_cache' }),
        relayTrail(470, 'custom:6', 64),
        pods(520, 3, 's_curve_right'),
        guards(556, 5, 'custom:0'),
        guards(646, 5, 'dive_hook_left'),
        relayTrail(700, 'custom:5', 64),
        // Pressure-only escorts (co-op) and Threat-gated reinforcements.
        guards(100, 2, 'dive_hook_left', { coopOnly: true }),
        relayPair(300, 2_600, 4_800, { minThreatRank: 2 }),
        guards(420, 2, 'dive_hook_right', { coopOnly: true }),
        pods(600, 2, 'pincer_dive_right', { minThreatRank: 2 }),
        guards(650, 2, 'pincer_dive_right', { coopOnly: true }),
        ...wardenWing(610, 5_000, { minThreatRank: 4 }),
      ],
    },

    /* ---- seg1: elastic transit I — Sovereign Cloud Break (1 filler + 1 final, air only) ---- */
    elasticTransit(
      1,
      [
        [
          either(guards(10, 4, 'custom:0', { xStepBps: 2_048 }), relayTrail(50, 'custom:4', 64), pods(86, 2, 's_curve_left')),
          either(guards(10, 4, 'custom:1', { xStepBps: -2_048 }), relayGate(58, 2_600, 4_800), pods(86, 2, 's_curve_right')),
        ],
      ],
      [
        // Red Blimp #2 -> guaranteed Power pickup.
        either(blimp(54, 3_000), guards(10, 4, 'custom:3', { xStepBps: 2_048 }), relayTrail(54, 'custom:4', 64)),
        either(blimp(54, 7_000), pods(16, 2, 'custom:12'), relayTrail(36, 'custom:5', 64), guards(60, 3, 'custom:0')),
      ],
    ),

    /* ---- seg2: Act 2 — Sovereign Flight Line (840t; ground >= 65t inside x in [64, 206] px) ---- */
    {
      kind: 'fixed_set_piece',
      index: 2,
      durationTicks: 840,
      scrollSpeedFx: SCROLL_BASE_FX,
      hazardEvents: DECK_GUSTS_SEG2,
      events: [
        guards(8, 5, 'custom:0', { formationId: 1, formationBonusDrop: 'medal_cache' }),
        // The first catapult silo clears the inset prow before its bay opens.
        silo(72, 3_200),
        relayTrail(112, 'custom:5', 64),
        supercannon(160, 6_800),
        pods(205, 3, 'dive_hook_left'),
        // Bomb Depot on the flagship deck (even sector).
        spawn(250, 'enemy_bomb_depot', 1, 0, 7_400, 'scroll_ground', { hpScaleBps: 10_000 }),
        guards(288, 5, 'custom:1', { formationId: 2, formationBonusDrop: 'medal_cache' }),
        ...wardenWing(330, 5_000),
        guards(372, 3, 'custom:3'),
        silo(396, 6_600),
        relayPair(430, 2_600, 4_800),
        guards(470, 5, 'dive_hook_right'),
        spawn(510, 'enemy_fuel_depot', 1, 0, 2_400, 'scroll_ground', { hpScaleBps: 10_000 }),
        supercannon(548, 3_400),
        ...wardenWing(636, 3_400),
        guards(676, 5, 's_curve_left', { formationId: 3, formationBonusDrop: 'medal_cache' }),
        silo(790, 5_000),
        // Pressure-only escorts (co-op) and Threat-gated reinforcements.
        guards(140, 2, 'dive_hook_right', { coopOnly: true }),
        pods(420, 2, 'pincer_dive_left', { minThreatRank: 2 }),
        guards(540, 2, 'dive_hook_left', { coopOnly: true }),
        // T4 second dorsal turret: staggered past the 636t Aegis Warden wing so the two never stack one shutter window.
        supercannon(760, 6_600, { minThreatRank: 4 }),
      ],
    },

    /* ---- seg3: elastic transit II — Aft Catapult Bay Overflight (1 filler + 1 final, air only) ---- */
    elasticTransit(
      3,
      [
        [
          either(pods(14, 2, 'custom:0'), ...wardenWing(46, 5_000), relayGate(82, 2_600, 4_800)),
          either(guards(10, 4, 'custom:1', { xStepBps: -2_048 }), relayTrail(54, 'custom:6', 64), pods(86, 2, 's_curve_right')),
        ],
      ],
      [
        // Red Blimp #3 -> guaranteed Power pickup.
        either(blimp(54, 3_000), guards(10, 4, 'custom:1', { xStepBps: -2_048 }), relayTrail(58, 'custom:5', 64)),
        either(blimp(54, 7_000), pods(16, 2, 'custom:12'), ...wardenWing(48, 5_000), relayTrail(112, 'custom:4', 64)),
      ],
    ),

    /* ---- seg4: Act 2 — Golden Bridge & The Crimson Triarchy (1_020t) ---- */
    {
      kind: 'fixed_set_piece',
      index: 4,
      durationTicks: 1_020,
      scrollSpeedFx: SCROLL_BASE_FX,
      hazardEvents: DECK_GUSTS_SEG4,
      events: [
        guards(8, 3, 'custom:3'),
        ...wardenWing(44, 6_200),
        guards(84, 5, 'custom:1', { formationId: 1, formationBonusDrop: 'medal_cache' }),
        supercannon(124, 2_600),
        relayTrail(164, 'custom:6', 64),
        // Armored Zeppelin -> medal cache (final stage: no Refit interruption; exempt).
        spawn(200, 'enemy_retrofit_zeppelin', 1, 0, 5_000, 'hover_then_leave', {
          entryOffsetFx: 6_144, hpScaleBps: 10_000, guaranteedDrop: 'medal_cache',
        }),
        guards(236, 3, 'custom:3'),
        silo(250, 7_200),
        supercannon(280, 7_400),
        pods(300, 3, 'dive_hook_right'),
        // S10 Elite Mid-Boss: The Crimson Triarchy. The Lancer dives first, the Vesper spirals in 18t later,
        // and the Binder strafes the crossfire lane on their wing (one shared hull, three role splines).
        ace(320, 'custom:9', { isMiniBoss: true, guaranteedDrop: 'medal_cache' }),
        ace(338, 'custom:10', { isMiniBoss: true, guaranteedDrop: 'medal_cache' }),
        ace(356, 'custom:11', { guaranteedDrop: 'medal_cache' }),
        relayTrail(400, 'custom:5', 64),
        guards(440, 3, 's_curve_left'),
        pods(490, 3, 'custom:2'),
        relayPair(540, 2_600, 4_800),
        guards(600, 3, 'dive_hook_right'),
        ...wardenWing(650, 3_800),
        // The flight departs into the reactor breach: a last prism fence, the aft dorsal turret and a final escort weave.
        relayTrail(690, 'custom:5', 64),
        supercannon(770, 5_000),
        guards(790, 3, 'custom:0'),
        supercannon(910, 6_600),
        // Pressure-only escorts (co-op) and Threat-gated reinforcements.
        guards(150, 2, 'dive_hook_right', { coopOnly: true }),
        relayPair(470, 3_400, 4_200, { minThreatRank: 2 }),
        pods(700, 2, 'pincer_dive_left', { coopOnly: true }),
        silo(840, 3_400, { minThreatRank: 4 }),
      ],
    },

    /* ---- seg5: Act 3 — Inner Reactor Trench (840t; lethal narrowing conduit) ---- */
    {
      kind: 'fixed_set_piece',
      index: 5,
      durationTicks: 840,
      scrollSpeedFx: SCROLL_BASE_FX,
      // Two lethal `trench_wall` conduits (D-083): 240 px wide at the breach, lethal once the 240t breach-entry
      // grace (the `reactor_breach` seam scrolling in) has elapsed, narrowing to 120 px across the full 840t.
      trench: { startHalfWFx: 30_720, endHalfWFx: 15_360, rampTicks: 840, telegraphTicks: 240 },
      hazardEvents: PLASMA_VENTS,
      // Packs stream down the conduit centre and their x-stagger tightens with the walls, so nothing lures a
      // pilot outward: rotating prism chords stay up at the 80..136 px line, lone crystals replace the paired
      // fences once the conduit is closing, and the last 120 px is a cold hull drift — weave between the guards.
      // T5 fairness: no Threat-gated reinforcement inside the lethal 240 -> 120 px conduit (D-082) and the exhaust
      // vents flush on a 360 t clock, so a Spread or Seeker pilot at Threat 5 keeps a real lane through the trench.
      events: [
        trenchGuards(8, 5, 'custom:12', 444),
        relayTrail(60, 'custom:7', 40),
        trenchGuards(112, 4, 'custom:2', 296),
        trenchPods(164, 3, 'custom:12', 296),
        trenchGuards(216, 4, 'custom:12', 148),
        relayTrail(268, 'custom:7', 30),
        relaySolo(316, 'custom:8'),
        trenchPods(356, 3, 'custom:2', 148),
        trenchGuards(400, 4, 'custom:12', 148),
        trenchGuards(452, 4, 'custom:2', 74),
        relaySolo(500, 'custom:8'),
        trenchGuards(548, 4, 'custom:13', 74),
        relayTrail(596, 'custom:7', 30),
        trenchPods(644, 3, 'custom:13', 74),
        relaySolo(692, 'custom:8'),
        trenchGuards(736, 3, 'custom:13', 74),
        trenchPods(780, 2, 'custom:13', 74),
        // Pressure-only escort (co-op): no Threat-gated reinforcement inside the lethal conduit.
        trenchPods(300, 2, 'custom:13', 74, { coopOnly: true }),
      ],
    },

    /* ---- seg6: Breather — Reactor Core Approach (240t, 'cloud_abyss', ZERO ground spawns) ---- */
    {
      kind: 'fixed_set_piece',
      index: 6,
      durationTicks: 240,
      scrollSpeedFx: SCROLL_BASE_FX,
      isBreatherTail: true,
      events: [
        guards(8, 4, 'custom:0', { xStepBps: 2_048 }),
        relayTrail(36, 'custom:5', 64),
        // Red Blimp #4 -> guaranteed Power pickup before the Crimson Sovereign.
        blimp(92, 5_000),
        // The last escorts clear the field before the boss warning ends, so no stray lance or shard rain falls
        // through the Sovereign's entry (a last-life pilot at Threat 5 gets a clean board for the finale).
        guards(124, 4, 'custom:1', { xStepBps: -2_048 }),
        pods(136, 3, 'custom:2'),
      ],
    },

    /* ---- seg7: Boss Warning -> Crimson Sovereign ---- */
    {
      kind: 'boss',
      index: 7,
      bossId: 'boss_s10_crimson_sovereign',
      entryTicks: 120,
    },
  ],
};
