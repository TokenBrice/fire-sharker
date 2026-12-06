/**
 * Lookahead pattern sequencer ("A Tale of Two Clocks"): a coarse 25 ms timer schedules
 * every note falling inside a 100 ms AudioContext lookahead window as sample-accurate,
 * timestamped worklet messages.
 *
 * - `pause()` (tab blur) / `stop()` halt the timer AND cancel everything already queued
 *   in the worklet, so nothing bursts out on resume.
 * - `resume()` re-anchors the song position to "now" — missed steps are never caught up.
 * - Per-`TrackId` `.ogg` URL overrides route playback to a streaming sink instead.
 *
 * Pure TypeScript with injectable clock/timers so it runs headless in Vitest.
 */
import type {
  OggTrackOverride,
  TrackChannel,
  TrackData,
  TrackId,
  TrackLoopMode,
  TrackStepsPerBar,
} from './types';

export const SCHEDULER_INTERVAL_MS = 25;
export const SCHEDULER_LOOKAHEAD_S = 0.1;
export const STEPS_PER_BAR = 16;
export const MIN_TEMPO_SCALE = 0.75;
export const MAX_TEMPO_SCALE = 1.25;
/** Small gap before the next note so retriggers articulate. */
const NOTE_GATE_S = 0.012;
const START_DELAY_S = 0.05;

// ---------------------------------------------------------------------------
// Note names
// ---------------------------------------------------------------------------

const PITCH_CLASS: Readonly<Record<string, number>> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'Bb', 'B'] as const;

/** `C4` = 60, `F#3`, `Bb2`, … → MIDI number, or null if not a note. */
export function parseNoteName(token: string): number | null {
  const m = /^([A-G])(#|b)?(-?\d)$/.exec(token);
  if (!m) return null;
  const pc = PITCH_CLASS[m[1] as string];
  if (pc === undefined) return null;
  const acc = m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0;
  return (Number(m[3]) + 1) * 12 + pc + acc;
}

export function midiToName(midi: number): string {
  const pc = ((midi % 12) + 12) % 12;
  return `${NAMES[pc] as string}${Math.floor(midi / 12) - 1}`;
}

/** MIDI number of pitch class `name` (`D`, `Bb`, `F#`) placed in the octave window `[low, low + 11]`. */
export function pitchIn(name: string, low: number): number {
  const base = parseNoteName(`${name}0`);
  if (base === null) throw new Error(`bad pitch class '${name}'`);
  const pc = base % 12;
  return low + ((pc - (low % 12) + 12) % 12);
}

// ---------------------------------------------------------------------------
// Compilation
// ---------------------------------------------------------------------------

export interface CompiledNote {
  readonly channel: number;
  readonly patch: string;
  readonly note: number;
  readonly vel: number;
  /** Length in steps. */
  readonly steps: number;
  readonly pan: number;
}

export interface CompiledTrack {
  readonly id: TrackId;
  readonly bpm: number;
  readonly stepsPerBar: TrackStepsPerBar;
  /** Seconds per step at tempoScale = 1 (`60 / bpm / (stepsPerBar / 4)`). */
  readonly stepDur: number;
  readonly totalSteps: number;
  readonly loopStart: number;
  readonly loopMode: TrackLoopMode;
  readonly thenTrack?: TrackId;
  /** Notes starting at each step. */
  readonly byStep: readonly (readonly CompiledNote[])[];
}

function tokenize(pattern: string): string[] {
  return pattern
    .split(/\s+/)
    .filter((t) => t.length > 0 && t !== '|');
}

/** Compile a `TrackData` into a step-indexed note table. Throws on malformed patterns. */
export function compileTrack(track: TrackData): CompiledTrack {
  const stepsPerBar: TrackStepsPerBar = track.stepsPerBar ?? STEPS_PER_BAR;
  const loopMode: TrackLoopMode = track.loopMode ?? 'loop';
  const sections = [...track.intro, ...track.loop];
  const introSteps = track.intro.reduce((a, s) => a + s.bars * stepsPerBar, 0);
  const totalSteps = sections.reduce((a, s) => a + s.bars * stepsPerBar, 0);
  const byStep: CompiledNote[][] = Array.from({ length: totalSteps }, () => []);
  const channels = new Map<number, TrackChannel>();
  for (const ch of track.channels) channels.set(ch.channel, ch);

  let offset = 0;
  for (const section of sections) {
    const len = section.bars * stepsPerBar;
    for (const [key, pattern] of Object.entries(section.patterns)) {
      if (pattern === undefined) continue;
      const chNum = Number(key);
      const ch = channels.get(chNum);
      if (!ch) throw new Error(`${track.id}/${section.name}: unknown channel ${key}`);
      const tokens = tokenize(pattern);
      if (tokens.length !== len) {
        throw new Error(`${track.id}/${section.name} ch${key}: expected ${len} steps, got ${tokens.length}`);
      }
      const sectionPatch = section.channelPatches?.[chNum] ?? ch.patch;
      let open: { at: number; patch: string; note: number; vel: number } | null = null;
      const close = (end: number): void => {
        if (!open) return;
        (byStep[open.at] as CompiledNote[]).push({
          channel: chNum,
          patch: open.patch,
          note: open.note,
          vel: open.vel,
          steps: end - open.at,
          pan: ch.pan,
        });
        open = null;
      };
      tokens.forEach((raw, i) => {
        const at = offset + i;
        // Drum hits ring until the next hit ('.' acts like '-' on percussion channels).
        if (raw === '-' || (raw === '.' && ch.drums)) return;
        close(at);
        if (raw === '.') return;
        const accent = raw.endsWith('!');
        const tok = accent ? raw.slice(0, -1) : raw;
        const drum = ch.drums?.[tok];
        if (drum) {
          open = { at, patch: drum.patch, note: drum.note, vel: drum.vel * ch.volume * (accent ? 1.15 : 1) };
          return;
        }
        const midi = parseNoteName(tok);
        if (midi === null) throw new Error(`${track.id}/${section.name} ch${key}: bad token '${raw}'`);
        open = { at, patch: sectionPatch, note: midi, vel: ch.volume * (accent ? 1 : 0.86) };
      });
      close(offset + len);
    }
    offset += len;
  }
  const base: CompiledTrack = {
    id: track.id,
    bpm: track.bpm,
    stepsPerBar,
    stepDur: 60 / track.bpm / (stepsPerBar / 4),
    totalSteps,
    loopStart: introSteps,
    loopMode,
    byStep,
  };
  return track.thenTrack !== undefined ? { ...base, thenTrack: track.thenTrack } : base;
}

// ---------------------------------------------------------------------------
// Sequencer
// ---------------------------------------------------------------------------

export interface SequencerSink {
  noteOn(channel: number, patch: string, note: number, velocity: number, pan: number, time: number): void;
  noteOff(channel: number, time: number): void;
  /** Silence music voices and drop every queued-but-unplayed music event. */
  cancelAll(): void;
  /** Called once at the end of each scheduling pass (batch flush). */
  flush?(): void;
  playStream?(trackId: TrackId, url: string, when: number, override?: OggTrackOverride): void;
  stopStream?(): void;
}

export interface SequencerTimers {
  setInterval(fn: () => void, ms: number): unknown;
  clearInterval(handle: unknown): void;
}

export interface SequencerOptions {
  /** `null` = manual `tick()` only (tests). Defaults to global timers. */
  readonly timers?: SequencerTimers | null;
  readonly lookahead?: number;
  readonly intervalMs?: number;
  /** Fired once when a `loopMode: 'once'` track finishes after its last scheduled `noteOff` passes. */
  readonly onTrackEnd?: (trackId: TrackId) => void;
}

export type SequencerState = 'stopped' | 'playing' | 'paused';

const defaultTimers: SequencerTimers = {
  setInterval: (fn, ms) => globalThis.setInterval(fn, ms),
  clearInterval: (h) => globalThis.clearInterval(h as ReturnType<typeof globalThis.setInterval>),
};

export class Sequencer {
  readonly lookahead: number;
  readonly intervalMs: number;
  onTrackEnd: ((trackId: TrackId) => void) | undefined;

  private readonly sink: SequencerSink;
  private readonly clock: () => number;
  private readonly timers: SequencerTimers | null;
  private readonly tracks = new Map<TrackId, CompiledTrack>();
  private readonly oggOverrides = new Map<TrackId, OggTrackOverride>();
  private timer: unknown = null;
  private track: CompiledTrack | null = null;
  private trackId: TrackId | null = null;
  private streaming = false;
  private step = 0;
  private nextTime = 0;
  private lastNoteOffTime = -1;
  private finishedScheduling = false;
  private _tempoScale = 1;
  private _state: SequencerState = 'stopped';

  constructor(sink: SequencerSink, clock: () => number, options: SequencerOptions = {}) {
    this.sink = sink;
    this.clock = clock;
    this.timers = options.timers === undefined ? defaultTimers : options.timers;
    this.lookahead = options.lookahead ?? SCHEDULER_LOOKAHEAD_S;
    this.intervalMs = options.intervalMs ?? SCHEDULER_INTERVAL_MS;
    this.onTrackEnd = options.onTrackEnd;
  }

  get state(): SequencerState {
    return this._state;
  }
  get currentTrack(): TrackId | null {
    return this.trackId;
  }
  /** Song position (step index) of the next step to schedule. */
  get position(): number {
    return this.step;
  }
  get isStreaming(): boolean {
    return this.streaming;
  }
  get tempoScale(): number {
    return this._tempoScale;
  }

  /** Set playback tempo multiplier (clamped to `[0.75, 1.25]`), scaling both step `dur` and `off` times. */
  setTempoScale(scale: number): number {
    const clamped = Number.isFinite(scale)
      ? Math.max(MIN_TEMPO_SCALE, Math.min(MAX_TEMPO_SCALE, scale))
      : 1;
    this._tempoScale = clamped;
    return clamped;
  }

  register(track: TrackData): CompiledTrack {
    const compiled = compileTrack(track);
    this.tracks.set(track.id, compiled);
    return compiled;
  }

  getTrack(id: TrackId): CompiledTrack | undefined {
    return this.tracks.get(id);
  }

  setOggOverride(id: TrackId, override: string | OggTrackOverride | null): void {
    if (typeof override === 'string') {
      if (override.length > 0) this.oggOverrides.set(id, { url: override });
      else this.oggOverrides.delete(id);
    } else if (override) {
      this.oggOverrides.set(id, override);
    } else {
      this.oggOverrides.delete(id);
    }
  }

  getOggOverride(id: TrackId): OggTrackOverride | null {
    return this.oggOverrides.get(id) ?? null;
  }

  play(id: TrackId): void {
    if (this.trackId === id && this._state === 'playing') return;
    this.stop();
    const override = this.oggOverrides.get(id);
    this.trackId = id;
    if (override && this.sink.playStream) {
      this.streaming = true;
      this._state = 'playing';
      this.sink.playStream(id, override.url, this.clock(), override);
      return;
    }
    const track = this.tracks.get(id);
    if (!track) {
      this.trackId = null;
      throw new Error(`Sequencer: track '${id}' not registered`);
    }
    this.track = track;
    this.step = 0;
    this.nextTime = this.clock() + START_DELAY_S;
    this.lastNoteOffTime = -1;
    this.finishedScheduling = track.loopMode === 'once' && track.totalSteps === 0;
    this._state = 'playing';
    this.startTimer();
    this.tick();
  }

  stop(): void {
    this.stopTimer();
    if (this._state !== 'stopped') {
      this.sink.cancelAll();
      if (this.streaming) this.sink.stopStream?.();
      this.sink.flush?.();
    }
    this.streaming = false;
    this.track = null;
    this.trackId = null;
    this.step = 0;
    this.lastNoteOffTime = -1;
    this.finishedScheduling = false;
    this._state = 'stopped';
  }

  /** Blur/hidden: halt scheduling and cancel queued notes; keeps the song position. */
  pause(): void {
    if (this._state !== 'playing') return;
    this.stopTimer();
    if (!this.streaming) {
      this.sink.cancelAll();
      this.sink.flush?.();
    }
    this._state = 'paused';
  }

  /** Focus: re-anchor to the current clock (no catch-up burst) and continue. */
  resume(): void {
    if (this._state !== 'paused') return;
    this._state = 'playing';
    if (this.streaming) return;
    const now = this.clock();
    if (this.finishedScheduling) {
      // Queued tail notes were cancelled during pause; complete immediately on next tick.
      this.lastNoteOffTime = now;
      this.nextTime = now;
    } else {
      this.nextTime = now + START_DELAY_S;
    }
    this.startTimer();
    this.tick();
  }

  /** One scheduling pass (called by the 25 ms timer; public for tests). */
  tick(): void {
    const track = this.track;
    if (this._state !== 'playing' || !track || this.streaming) return;
    const now = this.clock();
    const dur = track.stepDur / this._tempoScale;
    // Timer starvation (throttled background tab, debugger…): skip missed steps silently.
    if (!this.finishedScheduling && this.nextTime < now - dur) {
      const missed = Math.ceil((now - this.nextTime) / dur);
      for (let k = 0; k < missed; k++) {
        this.advance(track);
        if (this.finishedScheduling) break;
      }
      this.nextTime = this.finishedScheduling ? Math.min(this.nextTime + missed * dur, now) : this.nextTime + missed * dur;
    }
    const horizon = now + this.lookahead;
    let any = false;
    while (!this.finishedScheduling && this.nextTime < horizon) {
      const notes = track.byStep[this.step];
      if (notes) {
        for (const n of notes) {
          const t = this.nextTime;
          this.sink.noteOn(n.channel, n.patch, n.note, n.vel, n.pan, t);
          const off = t + Math.max(0.02, n.steps * dur - NOTE_GATE_S);
          this.sink.noteOff(n.channel, off);
          if (off > this.lastNoteOffTime) this.lastNoteOffTime = off;
          any = true;
        }
      }
      this.advance(track);
      this.nextTime += dur;
    }
    if (any) this.sink.flush?.();
    if (track.loopMode === 'once' && this.finishedScheduling) {
      const endTime = this.lastNoteOffTime >= 0 ? this.lastNoteOffTime : this.nextTime;
      if (now >= endTime) {
        this.completeOnceTrack(track);
      }
    }
  }

  private advance(track: CompiledTrack): void {
    this.step++;
    if (this.step >= track.totalSteps) {
      if (track.loopMode === 'once') {
        this.step = track.totalSteps;
        this.finishedScheduling = true;
      } else {
        this.step = track.loopStart;
      }
    }
  }

  private completeOnceTrack(track: CompiledTrack): void {
    const endedId = track.id;
    const nextTrack = track.thenTrack;
    this.stopTimer();
    this.track = null;
    this.trackId = null;
    this.step = 0;
    this.lastNoteOffTime = -1;
    this.finishedScheduling = false;
    this._state = 'stopped';
    this.onTrackEnd?.(endedId);
    if (
      nextTrack &&
      this._state === 'stopped' &&
      (this.tracks.has(nextTrack) || this.oggOverrides.has(nextTrack))
    ) {
      this.play(nextTrack);
    }
  }

  private startTimer(): void {
    this.stopTimer();
    if (this.timers) this.timer = this.timers.setInterval(() => this.tick(), this.intervalMs);
  }

  private stopTimer(): void {
    if (this.timer !== null && this.timers) this.timers.clearInterval(this.timer);
    this.timer = null;
  }
}
