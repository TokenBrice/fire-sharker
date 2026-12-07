/**
 * Wave 2A-Pre — Built-in Toaplan spline flight-path library invariants.
 *
 * Structural: >= 24 unique named paths, integer Angle1024 in [0, 1023], integer durationTicks in [1, 360],
 * optional integer speedBps in [2_500, 25_000], a live fire window, and a finish within 720 total ticks.
 * Simulation: every path is replayed with the pure integer runner (fxCos / fxSin / fxMul / scaleBps) and must
 * spawn off-screen, enter the visible playfield promptly, stay present, and leave the playfield moving outward.
 */
import { describe, expect, it } from 'vitest';
import {
  BUILTIN_FLIGHT_PATHS,
  FLIGHT_PATH_IDS,
  FLIGHT_PATH_REF_SPEED_FX,
  FLIGHT_PATH_SPEED_BPS_MAX,
  FLIGHT_PATH_SPEED_BPS_MIN,
  FLIGHT_PATH_STEP_TICKS_MAX,
  FLIGHT_PATH_STEP_TICKS_MIN,
  FLIGHT_PATH_TOTAL_TICKS_MAX,
  getBuiltinFlightPath,
  resolveFlightPath,
  type SplinePathDef,
  type SplineStepDef,
} from '@content/flightPaths';
import { PLAYFIELD_H_PX, PLAYFIELD_W_PX } from '@sim/constants';
import { fxCos, fxFromInt, fxMul, fxSin, scaleBps } from '@sim/math/fixed';

const PLAYFIELD_W_FX = fxFromInt(PLAYFIELD_W_PX);
const PLAYFIELD_H_FX = fxFromInt(PLAYFIELD_H_PX);
const VISIBLE_MIN_X_FX = fxFromInt(10);
const VISIBLE_MAX_X_FX = fxFromInt(260);
const VISIBLE_MIN_Y_FX = fxFromInt(10);
const VISIBLE_MAX_Y_FX = fxFromInt(320);
const SPAWN_MARGIN_FX = fxFromInt(8);
const EXIT_MARGIN_FX = fxFromInt(4);
const ENTRY_DEADLINE_TICKS = 120;
const MIN_VISIBLE_TICKS = 60;
const MAX_TRAILING_OFFSCREEN_TICKS = 150;

const CHOREOGRAPHY_FAMILIES: readonly string[] = [
  'sweep_',
  's_curve_',
  'pincer_',
  'uturn_',
  'ace_loop_',
  'figure8_',
  'flank_',
  'rear_',
  'bomber_',
  'carrier_',
  'dive_hook_',
];

interface PathSample {
  readonly xFx: number;
  readonly yFx: number;
  readonly stepIdx: number;
  readonly firing: boolean;
}

interface PathTrace {
  readonly samples: readonly PathSample[];
  readonly totalTicks: number;
  readonly lastStep: SplineStepDef;
}

function isVisible(xFx: number, yFx: number): boolean {
  return xFx >= VISIBLE_MIN_X_FX && xFx <= VISIBLE_MAX_X_FX && yFx >= VISIBLE_MIN_Y_FX && yFx <= VISIBLE_MAX_Y_FX;
}

function outsidePlayfield(xFx: number, yFx: number, marginFx: number): boolean {
  return xFx < -marginFx || xFx > PLAYFIELD_W_FX + marginFx || yFx < -marginFx || yFx > PLAYFIELD_H_FX + marginFx;
}

/** L1 distance from a point to the playfield rectangle (0 inside). */
function exitDistanceFx(xFx: number, yFx: number): number {
  const dx = xFx < 0 ? -xFx : xFx > PLAYFIELD_W_FX ? xFx - PLAYFIELD_W_FX : 0;
  const dy = yFx < 0 ? -yFx : yFx > PLAYFIELD_H_FX ? yFx - PLAYFIELD_H_FX : 0;
  return dx + dy;
}

function stepVelocity(step: SplineStepDef): { vxFx: number; vyFx: number } {
  const speedFx =
    step.speedBps === undefined ? FLIGHT_PATH_REF_SPEED_FX : scaleBps(FLIGHT_PATH_REF_SPEED_FX, step.speedBps);
  return { vxFx: fxMul(fxCos(step.angle1024), speedFx), vyFx: fxMul(fxSin(step.angle1024), speedFx) };
}

/** Reference integer runner: per-tick velocity from the leg heading, held in place while paused. */
function tracePath(def: SplinePathDef): PathTrace {
  const lastStep = def.steps[def.steps.length - 1];
  if (lastStep === undefined) throw new Error(`${def.id} has no steps`);
  let xFx = def.startXFx ?? 0;
  let yFx = def.startYFx ?? 0;
  const samples: PathSample[] = [{ xFx, yFx, stepIdx: -1, firing: false }];
  let totalTicks = 0;
  for (const [stepIdx, step] of def.steps.entries()) {
    const { vxFx, vyFx } = stepVelocity(step);
    for (let t = 0; t < step.durationTicks; t++) {
      if (!step.pause) {
        xFx += vxFx;
        yFx += vyFx;
      }
      samples.push({ xFx, yFx, stepIdx, firing: step.fireActive === true });
    }
    totalTicks += step.durationTicks;
  }
  return { samples, totalTicks, lastStep };
}

function lastVisibleIndex(samples: readonly PathSample[]): number {
  for (let i = samples.length - 1; i >= 0; i--) {
    const s = samples[i];
    if (s !== undefined && isVisible(s.xFx, s.yFx)) return i;
  }
  return -1;
}

describe('flight-path library shape', () => {
  it('exposes >= 24 unique named paths whose keys, order, and ids match FLIGHT_PATH_IDS', () => {
    expect(FLIGHT_PATH_IDS.length).toBeGreaterThanOrEqual(24);
    expect(new Set(FLIGHT_PATH_IDS).size).toBe(FLIGHT_PATH_IDS.length);
    expect(Object.keys(BUILTIN_FLIGHT_PATHS)).toEqual([...FLIGHT_PATH_IDS]);
    for (const id of FLIGHT_PATH_IDS) {
      expect(BUILTIN_FLIGHT_PATHS[id].id).toBe(id);
    }
  });

  it('every built-in path is self-contained (explicit integer spawn, >= 1 leg)', () => {
    for (const id of FLIGHT_PATH_IDS) {
      const def = BUILTIN_FLIGHT_PATHS[id];
      expect(Number.isInteger(def.startXFx), `${id}.startXFx`).toBe(true);
      expect(Number.isInteger(def.startYFx), `${id}.startYFx`).toBe(true);
      expect(def.steps.length, `${id}.steps`).toBeGreaterThanOrEqual(1);
    }
  });

  it('covers every Toaplan choreography family with at least two variants', () => {
    for (const family of CHOREOGRAPHY_FAMILIES) {
      const members = FLIGHT_PATH_IDS.filter((id) => id.startsWith(family));
      expect(members.length, family).toBeGreaterThanOrEqual(2);
    }
  });
});

describe('step invariants', () => {
  for (const id of FLIGHT_PATH_IDS) {
    it(`${id}: integer angles, bounded leg lengths and speeds, live fire, <= 720 ticks`, () => {
      const def = BUILTIN_FLIGHT_PATHS[id];
      let totalTicks = 0;
      let fireLegs = 0;
      for (const [stepIdx, step] of def.steps.entries()) {
        const at = `${id}.steps[${stepIdx}]`;
        expect(Number.isInteger(step.angle1024), `${at}.angle1024`).toBe(true);
        expect(step.angle1024, `${at}.angle1024`).toBeGreaterThanOrEqual(0);
        expect(step.angle1024, `${at}.angle1024`).toBeLessThanOrEqual(1023);
        expect(Number.isInteger(step.durationTicks), `${at}.durationTicks`).toBe(true);
        expect(step.durationTicks, `${at}.durationTicks`).toBeGreaterThanOrEqual(FLIGHT_PATH_STEP_TICKS_MIN);
        expect(step.durationTicks, `${at}.durationTicks`).toBeLessThanOrEqual(FLIGHT_PATH_STEP_TICKS_MAX);
        if (step.speedBps !== undefined) {
          expect(Number.isInteger(step.speedBps), `${at}.speedBps`).toBe(true);
          expect(step.speedBps, `${at}.speedBps`).toBeGreaterThanOrEqual(FLIGHT_PATH_SPEED_BPS_MIN);
          expect(step.speedBps, `${at}.speedBps`).toBeLessThanOrEqual(FLIGHT_PATH_SPEED_BPS_MAX);
        }
        if (step.fireActive === true) fireLegs += 1;
        totalTicks += step.durationTicks;
      }
      expect(fireLegs, `${id} fireActive legs`).toBeGreaterThanOrEqual(1);
      expect(totalTicks, `${id} total ticks`).toBeLessThanOrEqual(FLIGHT_PATH_TOTAL_TICKS_MAX);
    });
  }
});

describe('getBuiltinFlightPath / resolveFlightPath', () => {
  const customPaths: readonly SplinePathDef[] = [
    { id: 'rom_move_0001', startXFx: 0, startYFx: 0, steps: [{ angle1024: 256, durationTicks: 60 }] },
    { id: 'rom_move_0002', steps: [{ angle1024: 128, durationTicks: 30, fireActive: true }] },
  ];

  it('resolves every built-in id to its definition', () => {
    for (const id of FLIGHT_PATH_IDS) {
      expect(getBuiltinFlightPath(id)).toBe(BUILTIN_FLIGHT_PATHS[id]);
      expect(resolveFlightPath(id)).toBe(BUILTIN_FLIGHT_PATHS[id]);
      expect(resolveFlightPath(id, customPaths)).toBe(BUILTIN_FLIGHT_PATHS[id]);
    }
  });

  it('returns undefined for unknown, prototype, and non-string ids', () => {
    for (const bad of ['', 'nope', 'sweep_right_wave ', 'SWEEP_RIGHT_WAVE', 'toString', '__proto__', 'constructor', 'hasOwnProperty']) {
      expect(getBuiltinFlightPath(bad), bad).toBeUndefined();
      expect(resolveFlightPath(bad), bad).toBeUndefined();
    }
    expect(getBuiltinFlightPath(42 as unknown as string)).toBeUndefined();
    expect(getBuiltinFlightPath(undefined as unknown as string)).toBeUndefined();
  });

  it("indexes 'custom:N' against the supplied campaign paths", () => {
    expect(resolveFlightPath('custom:0', customPaths)).toBe(customPaths[0]);
    expect(resolveFlightPath('custom:1', customPaths)).toBe(customPaths[1]);
    expect(resolveFlightPath('custom:00', customPaths)).toBe(customPaths[0]);
    expect(resolveFlightPath('custom:2', customPaths)).toBeUndefined();
    expect(resolveFlightPath('custom:0')).toBeUndefined();
    expect(resolveFlightPath('custom:0', [])).toBeUndefined();
    expect(resolveFlightPath('custom:007', customPaths)).toBeUndefined();
  });

  it("rejects malformed 'custom:' references", () => {
    for (const bad of ['custom:', 'custom:x', 'custom:-1', 'custom:1.5', 'custom: 1', 'custom:1a', 'custom:0x0', 'custom:99999999999999999999']) {
      expect(resolveFlightPath(bad, customPaths), bad).toBeUndefined();
    }
  });
});

describe('built-in flight simulation (pure integer runner)', () => {
  for (const id of FLIGHT_PATH_IDS) {
    const def: SplinePathDef = BUILTIN_FLIGHT_PATHS[id];
    it(`${id} spawns off-screen, enters, fights on-screen, and exits outward`, () => {
      const trace = tracePath(def);
      expect(tracePath(def)).toEqual(trace);

      const { samples, totalTicks, lastStep } = trace;
      expect(samples).toHaveLength(totalTicks + 1);

      const spawn = samples[0];
      if (spawn === undefined) throw new Error('missing spawn sample');
      expect(outsidePlayfield(spawn.xFx, spawn.yFx, SPAWN_MARGIN_FX)).toBe(true);

      const firstVisible = samples.findIndex((s) => isVisible(s.xFx, s.yFx));
      expect(firstVisible).toBeGreaterThan(0);
      expect(firstVisible).toBeLessThanOrEqual(ENTRY_DEADLINE_TICKS);

      const lastVisible = lastVisibleIndex(samples);
      expect(lastVisible).toBeGreaterThan(firstVisible);
      const visibleTicks = samples.filter((s) => isVisible(s.xFx, s.yFx)).length;
      expect(visibleTicks).toBeGreaterThanOrEqual(MIN_VISIBLE_TICKS);
      expect(samples.length - 1 - lastVisible).toBeLessThanOrEqual(MAX_TRAILING_OFFSCREEN_TICKS);

      const last = samples[samples.length - 1];
      if (last === undefined) throw new Error('missing final sample');
      expect(last.stepIdx).toBe(def.steps.length - 1);
      expect(lastStep.pause).not.toBe(true);
      expect(outsidePlayfield(last.xFx, last.yFx, EXIT_MARGIN_FX)).toBe(true);
      const { vxFx, vyFx } = stepVelocity(lastStep);
      expect(exitDistanceFx(last.xFx + vxFx, last.yFx + vyFx)).toBeGreaterThan(exitDistanceFx(last.xFx, last.yFx));

      const firingLegs = new Set(samples.filter((s) => s.firing && isVisible(s.xFx, s.yFx)).map((s) => s.stepIdx));
      for (const [stepIdx, step] of def.steps.entries()) {
        if (step.fireActive === true) expect(firingLegs.has(stepIdx), `${id}.steps[${stepIdx}] fires off-screen`).toBe(true);
      }
    });
  }
});
