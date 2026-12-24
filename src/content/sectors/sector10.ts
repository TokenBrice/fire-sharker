// Fire Sharker — Sector 10 "Apex Overlord — Stratosphere Ascent, Flagship Deck & Inner Reactor Trench" stage
// script (Act V Finale, 1.38x HP).
//
// Three-act finale over a 3_420t fixed arc (D-082 tempo trim; seg0 720 + seg2 780 + seg4 930 + seg5 780 +
// seg6 210):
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
//   - Trench flyers stream down the conduit centre across separated authored lanes (`TRENCH_L/C/R` and late
//     `TRENCH_LATE_L/R`; including stagger and sway/orbit sweeps, flight stays inside x in [98, 173] px) so
//     nothing lures a pilot toward the lethal conduit walls and every unit keeps >= 8 px shot-hull clearance
//     (measured >= 12.8 px in `tests/sim/spawnSeparation.test.ts`) from the narrowing 120 px end corridor
//     (x in [75, 195]). Rotating prism chords stay up at the 80..136 px line; no fence ever spans the pilot's
//     hold lane inside the trench.
//   - ~208 solo Threat-0 spawns (100% bespoke S10 combat ids): keeps the monotonic spawn-density chain
//     S8 < S9 < S10 of the Wave 2 base while the long-lived deck emplacements carry the pacing.
//   - 2 Elite Mini-Boss events on seg4: the Crimson Triarchy's flagged Lancer + Vesper aces (the Binder flies as
//     their unflagged wingman: same hull, no 1.25x elite body).
//   - Red Blimp P-carriers: seg0, the final sub-wave of each elastic transit and the seg6 breather (4 stage P drops).
//   - Armored Zeppelin on seg 4 drops medal_cache (final stage: no Refit interruption; boss goes straight to Victory).
//   - Bomb Depot on the seg 2 flagship deck (even sector); two fuel depots on each Act 2 deck.
import { SCROLL_BASE_FX } from '../../sim/constants';
import type {
  SectorDef,
  SpawnEventDef,
  SplinePathDef,
  StageHazardEventDef,
} from '../types';
import { either, elasticTransit } from './sector9';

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
/** Cold trench weave: the weave geometry with guns cold — keeps the closing trench exit & breather shot-free. */
const GUARD_TRENCH_WEAVE_COLD: readonly SplineStep[] = [
  { angle1024: 256, durationTicks: 9, speedBps: 30_000 },
  { angle1024: 205, durationTicks: 24, speedBps: 12_500 },
  { angle1024: 307, durationTicks: 24, speedBps: 12_500 },
  { angle1024: 205, durationTicks: 24, speedBps: 12_500 },
  { angle1024: 307, durationTicks: 24, speedBps: 12_500 },
  { angle1024: 205, durationTicks: 24, speedBps: 12_500 },
  { angle1024: 307, durationTicks: 24, speedBps: 12_500 },
  { angle1024: 256, durationTicks: 60, speedBps: 25_000 },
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
  revolutions = 1,
  ccw = false,
): SplinePathDef => {
  const steps: SplineStep[] = [{ angle1024: 256, durationTicks: entryTicks, speedBps: 12_500 }];
  for (let i = 0; i < 16 * revolutions; i += 1) {
    const angle1024 = ccw ? (480 - 64 * i) & 1_023 : (32 + 64 * i) & 1_023;
    steps.push({ angle1024, durationTicks: legTicks, speedBps: legBps, fireActive: true });
  }
  return { id, startXFx: centerXPx * 256, startYFx: RELAY_SPAWN_Y_FX, steps: [...steps, ...tail] };
};
/** Open-sky orbits dive back down the loop axis once the revolution ends. */
const ORBIT_DIVE_EXIT: readonly SplineStep[] = [{ angle1024: 256, durationTicks: 60, speedBps: 25_000, fireActive: true }];
/** Trench orbit: climb straight back out the top after two revolutions — never pauses in place or drifts into the pilot's lane. */
const ORBIT_CLIMB_EXIT: readonly SplineStep[] = [{ angle1024: 768, durationTicks: 80, speedBps: 25_000 }];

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
 * t=260 has flown its full cycle and started its dive out by t=915, inside the 930t segment.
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
  crystalOrbit('relay_orbit_trench', 126, 85, 10, 12_500, ORBIT_CLIMB_EXIT, 2),                          // custom:7
  { id: 'relay_trench_weave', startXFx: 31_744, startYFx: RELAY_SPAWN_Y_FX, steps: RELAY_TRENCH_WEAVE },  // custom:8
  acePath('triarchy_lancer', 165, TRIARCHY_LANCER_PATH),                                                   // custom:9
  acePath('triarchy_vesper', 138, TRIARCHY_VESPER_PATH),                                                   // custom:10
  acePath('triarchy_binder', 135, TRIARCHY_BINDER_PATH),                                                   // custom:11
  { id: 'guard_trench_sway', startXFx: 32_512, startYFx: GUARD_SPAWN_Y_FX, steps: GUARD_TRENCH_SWAY },    // custom:12
  { id: 'guard_trench_drift', startXFx: 32_512, startYFx: GUARD_SPAWN_Y_FX, steps: GUARD_TRENCH_DRIFT },  // custom:13
  { id: 'relay_fence_drop', startXFx: 34_560, startYFx: RELAY_SPAWN_Y_FX, steps: RELAY_FENCE_DROP },      // custom:14
  crystalOrbit('relay_orbit_trench_ccw', 150, 85, 8, 12_500, ORBIT_CLIMB_EXIT, 1, true),                // custom:15
  { id: 'guard_trench_weave_cold', startXFx: 32_512, startYFx: GUARD_SPAWN_Y_FX, steps: GUARD_TRENCH_WEAVE_COLD }, // custom:16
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
 * Authored trench corridor centers (`centerBps` before pack stagger and +12..15 px rightward spline sway).
 * Full flight bounds across early/late packs and relay orbits remain inside x in [98, 173] px, enforcing
 * >= 8 px shot-hull clearance (measured >= 12.8 px) from the narrowing 120 px end walls (x in [75, 195]).
 */
const TRENCH_L_BPS = 4_000;      // authored center ~108 px (early port lane)
const TRENCH_LATE_L_BPS = 4_100; // authored center ~111 px (late port lane)
const TRENCH_C_BPS = 4_750;      // authored center ~128 px (centre lane)
const TRENCH_LATE_R_BPS = 5_100; // authored center ~138 px (late starboard lane)
const TRENCH_R_BPS = 5_350;      // authored center ~144 px (early starboard lane)

/**
 * Trench pack: `count` flyers in trail on a conduit-centre spline, mirrored `staggerBps` apart around `centerBps`.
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
  centerBps = TRENCH_C_BPS,
): SpawnEventDef =>
  spawn(atTick, enemyId, count, spacingTicks, centerBps - ((count - 1) * staggerBps >> 1), 'spline', {
    splineId, xStepBps: staggerBps, entryOffsetFx: 3_072, ...extra,
  });
const trenchGuards = (
  atTick: number,
  count: number,
  splineId: string,
  staggerBps: number,
  extra: SpawnExtra = {},
  centerBps = TRENCH_C_BPS,
): SpawnEventDef =>
  trenchPack(atTick, 'enemy_sovereign_royal_guard', count, 12, splineId, staggerBps, extra, centerBps);
const trenchPods = (
  atTick: number,
  count: number,
  splineId: string,
  staggerBps: number,
  extra: SpawnExtra = {},
  centerBps = TRENCH_C_BPS,
): SpawnEventDef =>
  trenchPack(atTick, 'enemy_sovereign_warden_shield', count, 20, splineId, staggerBps, extra, centerBps);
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

/** Red Blimp P-carrier (strict 10_000 exemption): drops a guaranteed Power pickup. */
const blimp = (atTick: number, xFracBps: number): SpawnEventDef => ({
  atTick, enemyId: 'enemy_red_blimp', count: 1, spacingTicks: 0, xFracBps, xStepBps: 0, entryOffsetFx: 4_096,
  hpScaleBps: 10_000, path: 'hover_then_leave',
});

/**
 * Act 1 stratosphere jetstream: telegraphed crosswind gusts (<= 80 fx/t, >= 48t warning). Each gust telegraphs and
 * expires before the next begins (the stage wind is a single pending/active channel); the live windows are scaled
 * with the 720t act so all four gusts keep full telegraph + active room inside the segment.
 */
const JETSTREAM_GUSTS: readonly StageHazardEventDef[] = [
  { atTick: 46, kind: 'wind', forceFx: 72, telegraphTicks: 54, durationTicks: 108, xFx: 0 },
  { atTick: 222, kind: 'wind', forceFx: -72, telegraphTicks: 54, durationTicks: 108, xFx: 0 },
  { atTick: 388, kind: 'wind', forceFx: 80, telegraphTicks: 48, durationTicks: 130, xFx: 0 },
  { atTick: 572, kind: 'wind', forceFx: -64, telegraphTicks: 48, durationTicks: 86, xFx: 0 },
];

/**
 * Flagship deck crosswinds (Act 2): the same telegraphed jetstream gusts keep a clean rhythm over the open flight
 * deck, alternating port / starboard every ~240 t (54 t warning, 105 t live, never two live at once).
 */
const DECK_GUSTS_SEG2: readonly StageHazardEventDef[] = [
  { atTick: 84, kind: 'wind', forceFx: 64, telegraphTicks: 54, durationTicks: 105, xFx: 0 },
  { atTick: 306, kind: 'wind', forceFx: -64, telegraphTicks: 54, durationTicks: 105, xFx: 0 },
  { atTick: 529, kind: 'wind', forceFx: 64, telegraphTicks: 54, durationTicks: 105, xFx: 0 },
];

/** Golden Bridge: a gust before the Triarchy boarding run and one as the aces peel off into the reactor breach. */
const DECK_GUSTS_SEG4: readonly StageHazardEventDef[] = [
  { atTick: 182, kind: 'wind', forceFx: -64, telegraphTicks: 54, durationTicks: 105, xFx: 0 },
  { atTick: 729, kind: 'wind', forceFx: 64, telegraphTicks: 54, durationTicks: 105, xFx: 0 },
];

/**
 * Reactor Trench plasma exhaust vents: alternating port (x = 69 px) / starboard (x = 201 px) columns on the drawn
 * conduit lips that flush the wall lanes every 360t (54t telegraph, 54t live; never two live at once). Each vent
 * reaches only 5 px in from its lip, so the lane x in [80, 190] px that every trench flyer keeps to stays
 * vent-free — hug a conduit wall and it vents on you.
 */
const PLASMA_VENTS: readonly StageHazardEventDef[] = [
  { atTick: 222, kind: 'slag_jet', forceFx: 0, telegraphTicks: 54, durationTicks: 54, intervalTicks: 360,
    xFx: 17_664, halfWFx: 1_280, damageSub: 150 },
  { atTick: 306, kind: 'slag_jet', forceFx: 0, telegraphTicks: 54, durationTicks: 54, intervalTicks: 360,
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
    /* ---- seg0: Act 1 — Stratosphere Climb (720t, 'cloud_abyss', ZERO ground spawns) ---- */
    {
      kind: 'fixed_set_piece',
      index: 0,
      durationTicks: 720,
      scrollSpeedFx: SCROLL_BASE_FX,
      hazardEvents: JETSTREAM_GUSTS,
      events: [
        // Vanguard swoop meets the first gust telegraph (Squadron-Wipe -> medal cache).
        guards(7, 5, 'custom:0', { formationId: 1, formationBonusDrop: 'medal_cache' }),
        relayPair(74, 2_600, 4_800),
        guards(116, 5, 'custom:1', { formationId: 2, formationBonusDrop: 'medal_cache' }),
        relayTrail(170, 'custom:4', 64),
        guards(212, 5, 'dive_hook_right'),
        // Red Blimp #1 -> guaranteed Power pickup.
        blimp(319, 5_000),
        pods(349, 3, 'dive_hook_left'),
        guards(377, 5, 's_curve_left', { formationId: 3, formationBonusDrop: 'medal_cache' }),
        relayTrail(434, 'custom:6', 64),
        pods(480, 3, 's_curve_left'),
        guards(513, 5, 'custom:0'),
        guards(596, 5, 'custom:1'),
        relayTrail(620, 'custom:5', 64),
        // Pressure-only escorts (co-op) and Threat-gated reinforcements.
        guards(92, 2, 'dive_hook_left', { coopOnly: true }),
        relayPair(277, 2_600, 4_800, { minThreatRank: 2 }),
        guards(388, 2, 'uturn_right_high', { coopOnly: true }),
        pods(554, 2, 'pincer_dive_right', { minThreatRank: 2 }),
        guards(600, 2, 'pincer_dive_left', { coopOnly: true }),
        ...wardenWing(563, 2_400, { minThreatRank: 4 }),
      ],
    },

    /* ---- seg1: elastic transit I — Sovereign Cloud Break (1 filler + 1 final, air only) ---- */
    elasticTransit(
      1,
      [
        [
          either(guards(8, 4, 'custom:0', { xStepBps: 2_048 }), pods(36, 2, 'custom:1')),
          either(guards(8, 4, 'custom:1', { xStepBps: -2_048 }), relayGate(15, 2_600, 4_800), pods(36, 2, 'custom:1')),
        ],
      ],
      [
        // Red Blimp #2 -> guaranteed Power pickup.
        either(blimp(53, 3_000), guards(8, 4, 'custom:3', { xStepBps: 2_048 }), relayGate(24, 2_600, 4_800)),
        either(blimp(53, 7_000), pods(11, 2, 'custom:1'), relayGate(36, 2_600, 4_800), guards(50, 3, 'custom:0')),
      ],
    ),

    /* ---- seg2: Act 2 — Sovereign Flight Line (780t; ground >= 65t inside x in [64, 206] px) ---- */
    {
      kind: 'fixed_set_piece',
      index: 2,
      durationTicks: 780,
      scrollSpeedFx: SCROLL_BASE_FX,
      hazardEvents: DECK_GUSTS_SEG2,
      events: [
        guards(7, 5, 'custom:0', { formationId: 1, formationBonusDrop: 'medal_cache' }),
        // The first catapult silo clears the inset prow before its bay opens.
        silo(67, 3_200),
        relayTrail(104, 'custom:5', 64),
        spawn(130, 'enemy_fuel_depot', 1, 0, 3_200, 'scroll_ground', { hpScaleBps: 10_000 }),
        supercannon(149, 6_800),
        // Bomb Depot on the flagship deck (even sector).
        spawn(232, 'enemy_bomb_depot', 1, 0, 7_400, 'scroll_ground', { hpScaleBps: 10_000 }),
        guards(267, 5, 'custom:1', { formationId: 2, formationBonusDrop: 'medal_cache' }),
        ...wardenWing(306, 5_000),
        silo(368, 6_600),
        relayPair(399, 2_600, 4_800),
        guards(436, 4, 'dive_hook_right'),
        spawn(474, 'enemy_fuel_depot', 1, 0, 2_400, 'scroll_ground', { hpScaleBps: 10_000 }),
        supercannon(509, 3_400),
        guards(628, 5, 's_curve_left', { formationId: 3, formationBonusDrop: 'medal_cache' }),
        silo(734, 5_000),
        // Pressure-only escorts (co-op) and Threat-gated reinforcements.
        guards(130, 2, 'dive_hook_right', { coopOnly: true }),
        pods(390, 2, 'flank_entry_left', { minThreatRank: 2 }),
        guards(501, 2, 'dive_hook_left', { coopOnly: true }),
        // T4 second dorsal turret: staggered past the 636t Aegis Warden wing so the two never stack one shutter window.
        supercannon(706, 6_600, { minThreatRank: 4 }),
      ],
    },

    /* ---- seg3: elastic transit II — Aft Catapult Bay Overflight (1 filler + 1 final, air only) ---- */
    elasticTransit(
      3,
      [
        [
          either(pods(11, 2, 'custom:0'), relayGate(30, 2_600, 4_800)),
          either(guards(8, 4, 'custom:1', { xStepBps: -2_048 }), relayGate(40, 2_600, 4_800), pods(60, 2, 'custom:1')),
        ],
      ],
      [
        // Red Blimp #3 -> guaranteed Power pickup.
        either(blimp(53, 3_000), guards(8, 4, 'custom:1', { xStepBps: -2_048 }), relayGate(40, 2_600, 4_800)),
        either(blimp(53, 7_000), pods(11, 2, 'custom:1'), ...wardenWing(40, 5_000), relayGate(60, 2_600, 4_800)),
      ],
    ),

    /* ---- seg4: Act 2 — Golden Bridge & The Crimson Triarchy (930t) ---- */
    {
      kind: 'fixed_set_piece',
      index: 4,
      durationTicks: 930,
      scrollSpeedFx: SCROLL_BASE_FX,
      hazardEvents: DECK_GUSTS_SEG4,
      events: [
        guards(8, 3, 'custom:3'),
        spawn(48, 'enemy_fuel_depot', 1, 0, 6_600, 'scroll_ground', { hpScaleBps: 10_000 }),
        guards(77, 5, 'custom:1', { formationId: 1, formationBonusDrop: 'medal_cache' }),
        supercannon(113, 2_600),
        relayTrail(150, 'custom:4', 64),
        // Armored Zeppelin -> medal cache (final stage: no Refit interruption; exempt; atTick>=82 clears lead-in, x=213 px keeps 52 px hull on-screen).
        spawn(84, 'enemy_retrofit_zeppelin', 1, 0, 7_900, 'hover_then_leave', {
          entryOffsetFx: 6_144, hpScaleBps: 10_000, guaranteedDrop: 'medal_cache',
        }),
        silo(212, 7_200),
        // S10 Elite Mid-Boss: The Crimson Triarchy. The Lancer dives first, the Vesper spirals in 18t later,
        // and the Binder strafes the crossfire lane on their wing (one shared hull, three role splines).
        ace(224, 'custom:9', { isMiniBoss: true, guaranteedDrop: 'medal_cache' }),
        ace(242, 'custom:10', { isMiniBoss: true, guaranteedDrop: 'medal_cache' }),
        ace(260, 'custom:11', { guaranteedDrop: 'medal_cache' }),
        relayTrail(320, 'custom:5', 64),
        pods(395, 3, 'flank_entry_right'),
        relayPair(410, 3_600, 2_400),
        guards(460, 3, 'sweep_right_wave'),
        ...wardenWing(520, 3_800),
        // The flight departs into the reactor breach: a last prism fence, the aft dorsal turret and a final escort weave.
        relayTrail(580, 'custom:5', 64),
        spawn(612, 'enemy_fuel_depot', 1, 0, 2_800, 'scroll_ground', { hpScaleBps: 10_000 }),
        supercannon(660, 5_000),
        guards(720, 3, 'custom:0'),
        supercannon(830, 6_600),
        // Pressure-only escorts (co-op) and Threat-gated reinforcements.
        guards(137, 2, 'dive_hook_right', { coopOnly: true }),
        relayPair(429, 3_700, 2_600, { minThreatRank: 2 }),
        pods(638, 2, 'pincer_dive_left', { coopOnly: true }),
        silo(766, 3_400, { minThreatRank: 4 }),
      ],
    },

    /* ---- seg5: Act 3 — Inner Reactor Trench (780t; lethal narrowing conduit) ---- */
    {
      kind: 'fixed_set_piece',
      index: 5,
      durationTicks: 780,
      scrollSpeedFx: SCROLL_BASE_FX,
      // Two lethal `trench_wall` conduits (D-083): 240 px wide at the breach, lethal once the 240t breach-entry
      // grace (the `reactor_breach` seam scrolling in) has elapsed, narrowing to 120 px across the full 780t.
      trench: { startHalfWFx: 30_720, endHalfWFx: 15_360, rampTicks: 780, telegraphTicks: 240 },
      hazardEvents: PLASMA_VENTS,
      // Packs stream down the conduit centre and their x-stagger tightens with the walls, so nothing lures a
      // pilot outward: rotating prism chords stay up at the 80..136 px line, lone crystals replace the paired
      // fences once the conduit is closing, and the last 120 px is a cold hull drift — weave between the guards.
      // T5 fairness: no Threat-gated reinforcement inside the lethal 240 -> 120 px conduit (D-082) and the exhaust
      // vents flush on a 360 t clock, so a Spread or Seeker pilot at Threat 5 keeps a real lane through the trench.
      events: [
        trenchGuards(8, 5, 'custom:12', 444, {}, TRENCH_C_BPS),
        relayTrail(56, 'custom:7', 40),
        trenchGuards(104, 4, 'custom:2', 296, {}, TRENCH_R_BPS),
        trenchPods(152, 3, 'custom:12', 296, {}, TRENCH_L_BPS),
        trenchGuards(201, 4, 'custom:12', 148, {}, TRENCH_R_BPS),
        relayTrail(249, 'custom:15', 64),
        relaySolo(293, 'custom:8', { xFracBps: TRENCH_L_BPS, entryOffsetFx: 3_072 }),
        trenchPods(331, 3, 'custom:2', 148, {}, TRENCH_L_BPS),
        trenchGuards(371, 4, 'custom:12', 148, {}, TRENCH_R_BPS),
        trenchGuards(420, 4, 'custom:12', 74, {}, TRENCH_LATE_R_BPS),
        relaySolo(464, 'custom:8', { xFracBps: TRENCH_LATE_L_BPS, entryOffsetFx: 3_072 }),
        trenchGuards(509, 4, 'custom:13', 74, {}, TRENCH_LATE_R_BPS),
        relayTrail(535, 'custom:15', 48),
        trenchPods(598, 3, 'custom:13', 74, {}, TRENCH_LATE_L_BPS),
        relaySolo(655, 'custom:8', { xFracBps: 5_450, entryOffsetFx: 3_072 }),
        trenchGuards(700, 3, 'custom:13', 74, {}, 4_850),
        trenchPods(724, 2, 'custom:16', 74, {}, TRENCH_LATE_L_BPS),
        // Pressure-only escort (co-op): no Threat-gated reinforcement inside the lethal conduit.
        trenchPods(45, 2, 'custom:13', 74, { coopOnly: true }, TRENCH_L_BPS),
      ],
    },

    /* ---- seg6: Breather — Reactor Core Approach (210t, 'cloud_abyss', ZERO ground spawns) ---- */
    {
      kind: 'fixed_set_piece',
      index: 6,
      durationTicks: 210,
      scrollSpeedFx: SCROLL_BASE_FX,
      isBreatherTail: true,
      events: [
        guards(8, 4, 'custom:0', { xStepBps: 2_048 }),
        relayTrail(48, 'custom:6', 64),
        // Red Blimp #4 -> guaranteed Power pickup before the Crimson Sovereign.
        blimp(56, 2_600),
        // The last escorts clear the field before the boss warning ends, so no stray lance or shard rain falls
        // through the Sovereign's entry (a last-life pilot at Threat 5 gets a clean board for the finale).
        pods(78, 3, 'custom:2', { xFracBps: 1_200, entryOffsetFx: 3_072 }),
        guards(96, 4, 'custom:1', { xStepBps: -2_048 }),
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
