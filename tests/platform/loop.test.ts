import { describe, expect, it, vi } from 'vitest';
import {
  FixedLoop,
  MAX_FRAME_DT_MS,
  MAX_STEPS_PER_FRAME,
  STEP_MS,
  type FrameCallback,
} from '../../src/platform/loop';

/** Deterministic manual frame scheduler: tests flush frames explicitly. */
function createHarness() {
  let queued: FrameCallback | null = null;
  let scheduled = 0;
  const scheduleFrame = (cb: FrameCallback): number => {
    queued = cb;
    return ++scheduled;
  };
  const cancelFrame = vi.fn();
  const flush = (nowMs: number): void => {
    const cb = queued;
    queued = null;
    if (cb) cb(nowMs);
  };
  return { scheduleFrame, cancelFrame, flush, getScheduled: () => scheduled };
}

function createLoop(
  harness: ReturnType<typeof createHarness>,
  overrides: Partial<ConstructorParameters<typeof FixedLoop>[0]> = {},
) {
  const onStep = vi.fn();
  const onRender = vi.fn();
  const loop = new FixedLoop({
    onStep,
    onRender,
    scheduleFrame: harness.scheduleFrame,
    cancelFrame: harness.cancelFrame,
    now: () => 0,
    ...overrides,
  });
  return { loop, onStep, onRender };
}

describe('FixedLoop', () => {
  it('runs exactly 60 Hz: 600 frames of STEP_MS produce 600 steps and 600 renders', () => {
    const harness = createHarness();
    const { loop, onStep, onRender } = createLoop(harness);
    loop.start();
    // Prime lastTimestamp (first frame has dt = 0).
    harness.flush(0);
    for (let i = 1; i <= 600; i++) {
      harness.flush(i * STEP_MS);
    }
    expect(onStep).toHaveBeenCalledTimes(600);
    expect(onRender).toHaveBeenCalledTimes(601);
    expect(onStep).toHaveBeenLastCalledWith(STEP_MS);
    const t = loop.getTelemetry();
    expect(t.totalSteps).toBe(600);
    expect(t.droppedMs).toBe(0);
    expect(t.alpha).toBeCloseTo(0, 10);
    loop.stop();
  });

  it('snaps 59.94 Hz (16.683 ms) frames to exactly 1 step/frame with no jitter over 300 frames', () => {
    const harness = createHarness();
    const { loop, onStep } = createLoop(harness);
    const DT = 16.683;
    let now = 0;
    loop.start();
    harness.flush(now);
    onStep.mockClear();
    for (let i = 1; i <= 300; i++) {
      now += DT;
      const before = onStep.mock.calls.length;
      harness.flush(now);
      expect(onStep.mock.calls.length - before).toBe(1);
    }
    expect(onStep).toHaveBeenCalledTimes(300);
    // Without snapping, 300 * 16.683 = 5004.9 ms -> ~6 double steps & drift.
    const t = loop.getTelemetry();
    expect(t.totalSteps).toBe(300);
    expect(t.droppedMs).toBe(0);
    expect(t.alpha).toBeCloseTo(0, 10);
    loop.stop();
  });

  it('snaps 30 Hz (2 * STEP_MS) frames to exactly 2 steps/frame', () => {
    const harness = createHarness();
    const { loop, onStep } = createLoop(harness);
    loop.start();
    let now = 0;
    harness.flush(now);
    onStep.mockClear();
    for (let i = 1; i <= 30; i++) {
      now += 2 * STEP_MS + 0.3;
      harness.flush(now);
    }
    expect(onStep).toHaveBeenCalledTimes(60);
    expect(loop.getTelemetry().droppedMs).toBe(0);
    loop.stop();
  });

  it('144 Hz (6.944 ms): accumulates fractionally, alpha stays in [0, 1)', () => {
    const harness = createHarness();
    const { loop, onStep, onRender } = createLoop(harness);
    const DT = 6.944;
    let now = 0;
    loop.start();
    harness.flush(now);
    const alphas: number[] = [];
    onRender.mockImplementation((a: number) => alphas.push(a));
    let frames = 0;
    while (frames < 720) {
      now += DT;
      harness.flush(now);
      frames++;
    }
    // 720 frames * 6.944 ms ~= 4999.7 ms -> ~300 steps; never every frame.
    const steps = onStep.mock.calls.length;
    expect(steps).toBeGreaterThan(250);
    expect(steps).toBeLessThan(frames);
    for (const a of alphas) {
      expect(a).toBeGreaterThanOrEqual(0);
      expect(a).toBeLessThan(1);
    }
    // Interpolation must actually vary (not stuck at 0).
    const maxAlpha = Math.max(...alphas);
    expect(maxAlpha).toBeGreaterThan(0.5);
    loop.stop();
  });

  it('clamps a 500 ms lag spike to MAX_FRAME_DT_MS / MAX_STEPS_PER_FRAME (no spiral)', () => {
    const harness = createHarness();
    const { loop, onStep } = createLoop(harness);
    loop.start();
    harness.flush(0);
    harness.flush(STEP_MS);
    onStep.mockClear();
    // 500 ms hitch arrives as a single frame delta.
    harness.flush(STEP_MS + 500);
    // MAX_FRAME_DT_MS = 100 ms allows 6 raw steps, but capped at 5.
    expect(onStep).toHaveBeenCalledTimes(MAX_STEPS_PER_FRAME);
    expect(MAX_STEPS_PER_FRAME).toBeLessThan(MAX_FRAME_DT_MS / STEP_MS);
    const t = loop.getTelemetry();
    // 500 ms delta: 400 ms clamped + remainder above MAX_STEPS_PER_FRAME dropped.
    expect(t.droppedMs).toBeCloseTo(500 - MAX_STEPS_PER_FRAME * STEP_MS, 6);
    // Subsequent normal frames recover without extra steps.
    onStep.mockClear();
    harness.flush(STEP_MS + 500 + STEP_MS);
    expect(onStep.mock.calls.length).toBeLessThanOrEqual(1);
    loop.stop();
  });

  it('keeps the interpolated pose during paused repaints and the first resumed frame', () => {
    const { loop, onStep, onRender } = createLoop(createHarness());
    loop.advanceFrame(0);
    loop.advanceFrame(STEP_MS / 2);
    loop.setPaused(true);
    loop.advanceFrame(100);
    loop.invalidateRender();
    loop.advanceFrame(500);
    loop.setPaused(false);
    loop.advanceFrame(1000);
    expect(onRender.mock.calls.map(([alpha]) => alpha)).toEqual([0, 0.5, 0.5, 0.5, 0.5]);
    expect(onStep).not.toHaveBeenCalled();
  });

  it('pause renders once and coalesces invalidations, resume has no catch-up burst', () => {
    const harness = createHarness();
    const { loop, onStep, onRender } = createLoop(harness);
    loop.start();
    let now = 0;
    harness.flush(now);
    for (let i = 0; i < 10; i++) {
      now += STEP_MS;
      harness.flush(now);
    }
    expect(onStep).toHaveBeenCalledTimes(10);
    expect(loop.isRunning()).toBe(true);

    loop.setPaused(true);
    expect(loop.isPaused()).toBe(true);
    onStep.mockClear();
    onRender.mockClear();
    // Simulate a long pause (2 s) with frames still arriving.
    for (let i = 0; i < 120; i++) {
      now += STEP_MS;
      harness.flush(now);
    }
    expect(onStep).not.toHaveBeenCalled();
    expect(onRender).toHaveBeenCalledTimes(1);
    loop.invalidateRender();
    loop.invalidateRender();
    harness.flush(now += STEP_MS);
    harness.flush(now += STEP_MS);
    expect(onRender).toHaveBeenCalledTimes(2);
    const alphaBefore = loop.getAlpha();

    loop.setPaused(false);
    expect(loop.isPaused()).toBe(false);
    onStep.mockClear();
    harness.flush(now + STEP_MS);
    // No catch-up burst: lastTimestamp reset means dt = 0 on first frame.
    expect(onStep).not.toHaveBeenCalled();
    harness.flush(now + 2 * STEP_MS);
    expect(onStep).toHaveBeenCalledTimes(1);
    expect(alphaBefore).toBeGreaterThanOrEqual(0);
    loop.stop();
  });

  it('blur and visibilitychange(hidden) pause and call onBlurResetInputs', () => {
    const harness = createHarness();
    const onBlurResetInputs = vi.fn();
    const { loop, onStep } = createLoop(harness, { onBlurResetInputs });
    loop.start();
    let now = 0;
    harness.flush(now);
    harness.flush(STEP_MS);
    now = STEP_MS;
    expect(onStep).toHaveBeenCalledTimes(1);

    const target = new EventTarget() as unknown as Window;
    const dispose = loop.attachLifecycleListeners(target, undefined as unknown as Document);
    expect(loop.isPaused()).toBe(false);

    target.dispatchEvent(new Event('blur'));
    expect(onBlurResetInputs).toHaveBeenCalledTimes(1);
    expect(loop.isPaused()).toBe(true);

    // Hidden tab while already paused: still resets inputs, stays paused.
    const doc = { visibilityState: 'hidden' } as unknown as Document;
    const docTarget = new EventTarget() as unknown as Document;
    Object.defineProperty(docTarget, 'visibilityState', { value: 'hidden' });
    const dispose2 = loop.attachLifecycleListeners(undefined as unknown as Window, docTarget);
    docTarget.dispatchEvent(new Event('visibilitychange'));
    expect(onBlurResetInputs).toHaveBeenCalledTimes(2);
    expect(loop.isPaused()).toBe(true);

    // No steps while paused.
    onStep.mockClear();
    harness.flush(now + STEP_MS);
    expect(onStep).not.toHaveBeenCalled();

    dispose();
    dispose2();
    expect(doc).toBeInstanceOf(Object);
    loop.dispose();
    expect(loop.isRunning()).toBe(false);
  });

  it('stop cancels the pending frame and dispose is idempotent', () => {
    const harness = createHarness();
    const { loop } = createLoop(harness);
    loop.start();
    expect(loop.isRunning()).toBe(true);
    expect(harness.getScheduled()).toBe(1);
    loop.stop();
    expect(harness.cancelFrame).toHaveBeenCalledTimes(1);
    expect(loop.isRunning()).toBe(false);
    loop.stop();
    expect(harness.cancelFrame).toHaveBeenCalledTimes(1);
    loop.dispose();
    expect(loop.isRunning()).toBe(false);
  });

  it('advanceFrame drives stepping directly without a scheduler', () => {
    let scheduled = 0;
    const loop = new FixedLoop({
      onStep: () => {},
      onRender: () => {},
      scheduleFrame: () => ++scheduled,
      cancelFrame: () => {},
    });
    loop.start();
    scheduled = 0;
    loop.advanceFrame(0);
    for (let i = 1; i <= 120; i++) {
      loop.advanceFrame(i * STEP_MS);
    }
    expect(scheduled).toBe(0);
    expect(loop.getTelemetry().totalSteps).toBe(120);
    const spikedAt = 120 * STEP_MS + 16.683;
    loop.advanceFrame(spikedAt);
    expect(loop.getTelemetry().totalSteps).toBe(121);
    const t = loop.getTelemetry();
    expect(t.lastStepTimestampMs).toBe(spikedAt);
    expect(t.lastRenderTimestampMs).toBe(spikedAt);
    loop.dispose();
  });

  it('invokes onFrame on every frame including paused and tick-less 144 Hz frames', () => {
    let frames = 0;
    let steps = 0;
    const loop = new FixedLoop({
      onFrame: () => {
        frames++;
      },
      onStep: () => {
        steps++;
      },
      onRender: () => {},
    });
    loop.advanceFrame(0);
    loop.advanceFrame(6.944); // 144 Hz tick-less frame
    expect(frames).toBe(2);
    expect(steps).toBe(0);
    loop.setPaused(true);
    loop.advanceFrame(24);
    loop.advanceFrame(40);
    expect(frames).toBe(4);
    expect(steps).toBe(0);
    loop.dispose();
  });

  it('derives post-step alpha cleanly when setPaused(true) is called synchronously inside onStep', () => {
    const harness = createHarness();
    const alphas: number[] = [];
    let loop!: FixedLoop;
    loop = new FixedLoop({
      onStep: () => {
        loop.setPaused(true);
      },
      onRender: (a) => alphas.push(a),
      scheduleFrame: harness.scheduleFrame,
      cancelFrame: harness.cancelFrame,
      now: () => 0,
    });
    loop.advanceFrame(0);
    // Accumulate 0.75 * STEP_MS (no step yet -> alpha = 0.75).
    loop.advanceFrame(STEP_MS * 0.75);
    expect(alphas[alphas.length - 1]).toBeCloseTo(0.75, 6);
    // Advance +0.5 * STEP_MS -> accumulator = 1.25 * STEP_MS -> step consumes 1.0 -> remainder 0.25 -> pauses inside onStep.
    loop.advanceFrame(STEP_MS * 1.25);
    expect(loop.isPaused()).toBe(true);
    expect(loop.getAlpha()).toBeCloseTo(0.25, 6);
    expect(alphas[alphas.length - 1]).toBeCloseTo(0.25, 6);
    loop.dispose();
  });

  it('disposes prior listeners when attachLifecycleListeners is called again', () => {
    const harness = createHarness();
    const onBlurResetInputs = vi.fn();
    const { loop } = createLoop(harness, { onBlurResetInputs });
    const win1 = new EventTarget() as unknown as Window;
    const win2 = new EventTarget() as unknown as Window;
    loop.attachLifecycleListeners(win1, undefined as unknown as Document);
    loop.attachLifecycleListeners(win2, undefined as unknown as Document);

    win1.dispatchEvent(new Event('blur'));
    expect(onBlurResetInputs).not.toHaveBeenCalled();

    win2.dispatchEvent(new Event('blur'));
    expect(onBlurResetInputs).toHaveBeenCalledTimes(1);
    loop.dispose();
  });

  it('catches exceptions in RAF frame(), pauses, notifies onFatalError, and keeps RAF alive', () => {
    const harness = createHarness();
    const onFatalError = vi.fn();
    let shouldThrow = true;
    const stepSpy = vi.fn(() => {
      if (shouldThrow) {
        shouldThrow = false;
        throw new Error('boom');
      }
    });
    const { loop } = createLoop(harness, {
      onStep: stepSpy,
      onFatalError,
    });
    loop.start();
    harness.flush(0);
    harness.flush(STEP_MS);
    expect(loop.isPaused()).toBe(true);
    expect(loop.isRunning()).toBe(true);
    expect(onFatalError).toHaveBeenCalledTimes(1);
    expect((onFatalError.mock.calls[0]?.[0] as Error).message).toBe('boom');
    // RAF remained scheduled; unpausing resumes stepping cleanly.
    stepSpy.mockClear();
    loop.setPaused(false);
    harness.flush(STEP_MS * 2);
    harness.flush(STEP_MS * 3);
    expect(stepSpy).toHaveBeenCalledTimes(1);
    loop.dispose();
  });

  it('clears needsPaint after setPaused(true) when onRender throws so the next RAF does not re-throw', () => {
    const harness = createHarness();
    const onFatalError = vi.fn();
    const renderSpy = vi.fn(() => {
      throw new Error('broken renderer');
    });
    const { loop } = createLoop(harness, {
      onRender: renderSpy,
      onFatalError,
    });
    loop.start();
    harness.flush(0);
    expect(loop.isPaused()).toBe(true);
    expect(renderSpy).toHaveBeenCalledTimes(1);
    expect(onFatalError).toHaveBeenCalledTimes(1);

    // Subsequent RAF frames stay paused without repainting or re-throwing.
    harness.flush(STEP_MS);
    harness.flush(STEP_MS * 2);
    expect(renderSpy).toHaveBeenCalledTimes(1);
    expect(onFatalError).toHaveBeenCalledTimes(1);
    loop.dispose();
  });

  it('logs via console.error when a RAF frame throws and onFatalError is unset', () => {
    const harness = createHarness();
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    try {
      const err = new Error('unhandled frame error');
      const { loop } = createLoop(harness, {
        onRender: () => {
          throw err;
        },
      });
      loop.start();
      harness.flush(0);
      expect(loop.isPaused()).toBe(true);
      expect(errorSpy).toHaveBeenCalledTimes(1);
      expect(errorSpy).toHaveBeenCalledWith('[FixedLoop] Unhandled frame error:', err);
      // Next RAF does not re-throw or log again.
      harness.flush(STEP_MS);
      expect(errorSpy).toHaveBeenCalledTimes(1);
      loop.dispose();
    } finally {
      errorSpy.mockRestore();
    }
  });
});

describe('FixedLoop — invalid timestamps and reentrant scheduling', () => {
  it('ignores non-finite timestamps without losing the fractional step', () => {
    const { loop, onStep, onRender } = createLoop(createHarness());
    loop.advanceFrame(0);
    loop.advanceFrame(STEP_MS / 2);
    for (const bad of [NaN, Infinity, -Infinity]) loop.advanceFrame(bad);
    expect(onRender).toHaveBeenCalledTimes(2);
    loop.advanceFrame(STEP_MS);
    expect(onStep).toHaveBeenCalledTimes(1);
    expect(loop.getTelemetry()).toMatchObject({ alpha: 0, droppedMs: 0 });
  });

  it('treats a delta overflowing from finite timestamps as zero', () => {
    const { loop } = createLoop(createHarness());
    loop.advanceFrame(-Number.MAX_VALUE);
    loop.advanceFrame(Number.MAX_VALUE);
    expect(loop.getTelemetry()).toMatchObject({ totalSteps: 0, droppedMs: 0, alpha: 0 });
  });

  it('keeps exactly one frame scheduled when render stops and restarts the loop', () => {
    const harness = createHarness();
    const { loop, onRender } = createLoop(harness);
    onRender.mockImplementationOnce(() => {
      loop.stop();
      loop.start();
    });
    loop.start();
    harness.flush(0);
    expect(harness.cancelFrame).not.toHaveBeenCalled();
    expect(harness.getScheduled()).toBe(2);
    harness.flush(STEP_MS);
    expect(harness.getScheduled()).toBe(3);
    loop.stop();
    expect(harness.cancelFrame).toHaveBeenCalledWith(3);
  });
});
