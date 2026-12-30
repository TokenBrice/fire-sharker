/**
 * Fixed-timestep 60 Hz simulation loop with vsync snapping, pause, lifecycle
 * handling, and deterministic clock injection for headless tests.
 *
 * Pause state lives here (platform layer), strictly outside `src/sim/`.
 */

export const STEP_MS = 1000 / 60;
export const MAX_FRAME_DT_MS = 100;
export const MAX_STEPS_PER_FRAME = 5;
const VSYNC_SNAP_TOLERANCE_MS = 0.4;

export interface FixedLoopOptions {
  onStep: (dtMs: number) => void;
  onRender: (alpha: number) => void;
  /** Runs once at the start of every frame, even while paused (e.g. 144 Hz gamepad polling). */
  onFrame?: () => void;
  /** Called on blur / hidden, after the loop pauses, so held keys never stick. The host may resume the loop here. */
  onBlurResetInputs?: () => void;
  /** Called if a RAF frame throws; the loop pauses and keeps RAF alive instead of dying silently. */
  onFatalError?: (error: unknown) => void;
  /** Clock source; defaults to `performance.now()`. */
  now?: () => number;
  /** Frame scheduler; defaults to `requestAnimationFrame`. */
  scheduleFrame?: (cb: FrameCallback) => number;
  cancelFrame?: (id: number) => void;
}

export type FrameCallback = (timestampMs: number) => void;

export interface LoopTelemetry {
  lastStepTimestampMs: number | null;
  lastRenderTimestampMs: number | null;
  totalSteps: number;
  droppedMs: number;
  alpha: number;
}

const defaultNow = (): number =>
  typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now();

const defaultScheduleFrame = (cb: FrameCallback): number => {
  const raf =
    typeof requestAnimationFrame === 'function'
      ? requestAnimationFrame.bind(globalThis)
      : (fn: FrameCallback) => setTimeout(() => fn(defaultNow()), STEP_MS);
  return raf(cb) as number;
};

const defaultCancelFrame = (id: number): void => {
  if (typeof cancelAnimationFrame === 'function') {
    cancelAnimationFrame(id);
  } else {
    clearTimeout(id);
  }
};

export class FixedLoop {
  private readonly onStep: (dtMs: number) => void;
  private readonly onRender: (alpha: number) => void;
  private readonly onFrame: (() => void) | undefined;
  private readonly onBlurResetInputs: (() => void) | undefined;
  private readonly onFatalError: ((error: unknown) => void) | undefined;
  private readonly now: () => number;
  private readonly scheduleFrame: (cb: FrameCallback) => number;
  private readonly cancelFrame: (id: number) => void;

  private accumulator = 0;
  private lastTimestamp: number | null = null;
  private frameId: number | null = null;
  private running = false;
  private paused = false;
  private inStep = false;
  private needsPaint = true;

  private lastStepTimestampMs: number | null = null;
  private lastRenderTimestampMs: number | null = null;
  private totalSteps = 0;
  private droppedMs = 0;
  private alpha = 0;

  private cleanupLifecycle: (() => void) | null = null;

  constructor(options: FixedLoopOptions) {
    this.onStep = options.onStep;
    this.onRender = options.onRender;
    this.onFrame = options.onFrame;
    this.onBlurResetInputs = options.onBlurResetInputs;
    this.onFatalError = options.onFatalError;
    this.now = options.now ?? defaultNow;
    this.scheduleFrame = options.scheduleFrame ?? defaultScheduleFrame;
    this.cancelFrame = options.cancelFrame ?? defaultCancelFrame;
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    this.invalidateRender();
    this.lastTimestamp = null;
    this.accumulator = 0;
    this.frameId = this.scheduleFrame((t) => this.frame(t));
  }

  stop(): void {
    if (!this.running) return;
    this.running = false;
    this.cancelPendingFrame();
    this.lastTimestamp = null;
  }

  dispose(): void {
    this.stop();
    if (this.cleanupLifecycle) {
      this.cleanupLifecycle();
      this.cleanupLifecycle = null;
    }
  }

  isRunning(): boolean {
    return this.running;
  }

  isPaused(): boolean {
    return this.paused;
  }

  /** Coalesce presentation changes into the next frame even when simulation is paused. */
  invalidateRender(): void {
    this.needsPaint = true;
  }

  /** Keep polling input while paused, but only redraw on entry or explicit invalidation. */
  setPaused(paused: boolean): void {
    if (this.paused === paused) return;
    this.paused = paused;
    this.invalidateRender();
    // Discard elapsed wall time and any whole-step backlog, retaining the last painted pose.
    this.lastTimestamp = null;
    if (paused) {
      if (this.inStep) {
        const remainder = this.accumulator >= STEP_MS ? 0 : Math.max(0, this.accumulator);
        this.alpha = Math.min(1, remainder / STEP_MS);
      }
      this.accumulator = this.alpha * STEP_MS;
    }
  }

  /**
   * Pauses on window `blur` and `visibilitychange` (hidden), invoking
   * `onBlurResetInputs` so held keys never stick. Returns a disposer.
   */
  attachLifecycleListeners(
    targetWindow?: Window,
    targetDocument?: Document,
  ): () => void {
    if (this.cleanupLifecycle) {
      this.cleanupLifecycle();
      this.cleanupLifecycle = null;
    }

    const win = targetWindow ?? (typeof window !== 'undefined' ? window : undefined);
    const doc = targetDocument ?? (typeof document !== 'undefined' ? document : undefined);

    const onBlur = (): void => this.handleBlur();
    const onVisibility = (): void => {
      if (doc?.visibilityState === 'hidden') this.handleBlur();
    };

    win?.addEventListener('blur', onBlur);
    doc?.addEventListener('visibilitychange', onVisibility);

    const dispose = (): void => {
      win?.removeEventListener('blur', onBlur);
      doc?.removeEventListener('visibilitychange', onVisibility);
      if (this.cleanupLifecycle === dispose) this.cleanupLifecycle = null;
    };
    this.cleanupLifecycle = dispose;
    return dispose;
  }

  getTelemetry(): LoopTelemetry {
    return {
      lastStepTimestampMs: this.lastStepTimestampMs,
      lastRenderTimestampMs: this.lastRenderTimestampMs,
      totalSteps: this.totalSteps,
      droppedMs: this.droppedMs,
      alpha: this.alpha,
    };
  }

  /** Current interpolation factor in [0, 1). */
  getAlpha(): number {
    return this.alpha;
  }

  /**
   * Drive one frame at an explicit timestamp. Core loop body shared by the
   * scheduled RAF callback and deterministic tests / Playwright probes.
   */
  advanceFrame(nowMs: number = this.now()): void {
    if (!Number.isFinite(nowMs)) return;
    this.onFrame?.();
    if (this.paused) {
      if (this.needsPaint) this.render(nowMs);
      return;
    }

    let dt: number;
    if (this.lastTimestamp === null) {
      dt = 0;
    } else {
      dt = nowMs - this.lastTimestamp;
    }
    this.lastTimestamp = nowMs;

    if (!Number.isFinite(dt) || dt < 0) dt = 0;

    // Vsync snapping: 59.94 Hz monitors deliver ~16.683 ms deltas that would
    // otherwise alternate 1/2/0 steps. Snap near STEP_MS and near 30 Hz.
    if (Math.abs(dt - STEP_MS) <= VSYNC_SNAP_TOLERANCE_MS) {
      dt = STEP_MS;
    } else if (Math.abs(dt - 2 * STEP_MS) <= VSYNC_SNAP_TOLERANCE_MS) {
      dt = 2 * STEP_MS;
    }

    const clamped = Math.min(dt, MAX_FRAME_DT_MS);
    if (clamped < dt) this.droppedMs += dt - clamped;

    this.accumulator += clamped;

    let steps = 0;
    while (!this.paused && this.accumulator >= STEP_MS && steps < MAX_STEPS_PER_FRAME) {
      // A step can open Refit Bay and synchronously reset the accumulator.
      this.accumulator -= STEP_MS;
      this.inStep = true;
      try {
        this.onStep(STEP_MS);
      } finally {
        this.inStep = false;
      }
      this.totalSteps++;
      this.lastStepTimestampMs = nowMs;
      steps++;
    }

    // Hit the step cap with a backlog remaining: drop it so the next frame
    // never inherits a catch-up backlog (spiral-of-death guard).
    if (steps === MAX_STEPS_PER_FRAME && this.accumulator >= STEP_MS - 1e-6) {
      this.droppedMs += this.accumulator;
      this.accumulator = 0;
    }

    this.render(nowMs);
  }

  private render(nowMs: number): void {
    if (!this.paused) this.alpha = Math.min(1, Math.max(0, this.accumulator / STEP_MS));
    this.lastRenderTimestampMs = nowMs;
    this.needsPaint = false;
    this.onRender(this.alpha);
  }

  private frame(timestampMs: number): void {
    this.frameId = null;
    if (!this.running) return;
    try {
      this.advanceFrame(timestampMs);
    } catch (error) {
      this.setPaused(true);
      this.needsPaint = false;
      if (this.onFatalError) {
        this.onFatalError(error);
      } else {
        console.error('[FixedLoop] Unhandled frame error:', error);
      }
    } finally {
      if (this.running && this.frameId === null) {
        this.frameId = this.scheduleFrame((t) => this.frame(t));
      }
    }
  }

  private handleBlur(): void {
    this.setPaused(true);
    this.onBlurResetInputs?.();
  }

  private cancelPendingFrame(): void {
    if (this.frameId !== null) {
      this.cancelFrame(this.frameId);
      this.frameId = null;
    }
  }
}
