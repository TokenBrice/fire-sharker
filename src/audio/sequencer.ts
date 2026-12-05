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
import type { TrackChannel, TrackData, TrackId } from './types';

export const SCHEDULER_INTERVAL_MS = 25;
export const SCHEDULER_LOOKAHEAD_S = 0.1;
export const STEPS_PER_BAR = 16;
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
  /** Seconds per 16th-note step. */
  readonly stepDur: number;
  readonly totalSteps: number;
  readonly loopStart: number;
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
  const sections = [...track.intro, ...track.loop];
  const introSteps = track.intro.reduce((a, s) => a + s.bars * STEPS_PER_BAR, 0);
  const totalSteps = sections.reduce((a, s) => a + s.bars * STEPS_PER_BAR, 0);
  const byStep: CompiledNote[][] = Array.from({ length: totalSteps }, () => []);
  const channels = new Map<number, TrackChannel>();
  for (const ch of track.channels) channels.set(ch.channel, ch);

  let offset = 0;
  for (const section of sections) {
    const len = section.bars * STEPS_PER_BAR;
    for (const [key, pattern] of Object.entries(section.patterns)) {
      if (pattern === undefined) continue;
      const chNum = Number(key);
      const ch = channels.get(chNum);
      if (!ch) throw new Error(`${track.id}/${section.name}: unknown channel ${key}`);
      const tokens = tokenize(pattern);
      if (tokens.length !== len) {
        throw new Error(`${track.id}/${section.name} ch${key}: expected ${len} steps, got ${tokens.length}`);
      }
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
        open = { at, patch: ch.patch, note: midi, vel: ch.volume * (accent ? 1 : 0.86) };
      });
      close(offset + len);
    }
    offset += len;
  }
  return {
    id: track.id,
    bpm: track.bpm,
    stepDur: 60 / track.bpm / 4,
    totalSteps,
    loopStart: introSteps,
    byStep,
  };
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
  playStream?(trackId: TrackId, url: string, when: number): void;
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
}

export type SequencerState = 'stopped' | 'playing' | 'paused';

const defaultTimers: SequencerTimers = {
  setInterval: (fn, ms) => globalThis.setInterval(fn, ms),
  clearInterval: (h) => globalThis.clearInterval(h as ReturnType<typeof globalThis.setInterval>),
};

export class Sequencer {
  readonly lookahead: number;
  readonly intervalMs: number;
  private readonly sink: SequencerSink;
  private readonly clock: () => number;
  private readonly timers: SequencerTimers | null;
  private readonly tracks = new Map<TrackId, CompiledTrack>();
  private readonly oggOverrides = new Map<TrackId, string>();
  private timer: unknown = null;
  private track: CompiledTrack | null = null;
  private trackId: TrackId | null = null;
  private streaming = false;
  private step = 0;
  private nextTime = 0;
  private _state: SequencerState = 'stopped';

  constructor(sink: SequencerSink, clock: () => number, options: SequencerOptions = {}) {
    this.sink = sink;
    this.clock = clock;
    this.timers = options.timers === undefined ? defaultTimers : options.timers;
    this.lookahead = options.lookahead ?? SCHEDULER_LOOKAHEAD_S;
    this.intervalMs = options.intervalMs ?? SCHEDULER_INTERVAL_MS;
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

  register(track: TrackData): CompiledTrack {
    const compiled = compileTrack(track);
    this.tracks.set(track.id, compiled);
    return compiled;
  }

  setOggOverride(id: TrackId, url: string | null): void {
    if (url) this.oggOverrides.set(id, url);
    else this.oggOverrides.delete(id);
  }

  getOggOverride(id: TrackId): string | null {
    return this.oggOverrides.get(id) ?? null;
  }

  play(id: TrackId): void {
    if (this.trackId === id && this._state === 'playing') return;
    this.stop();
    const url = this.oggOverrides.get(id);
    this.trackId = id;
    if (url && this.sink.playStream) {
      this.streaming = true;
      this._state = 'playing';
      this.sink.playStream(id, url, this.clock());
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
    this.nextTime = this.clock() + START_DELAY_S;
    this.startTimer();
    this.tick();
  }

  /** One scheduling pass (called by the 25 ms timer; public for tests). */
  tick(): void {
    const track = this.track;
    if (this._state !== 'playing' || !track || this.streaming) return;
    const now = this.clock();
    const dur = track.stepDur;
    // Timer starvation (throttled background tab, debugger…): skip missed steps silently.
    if (this.nextTime < now - dur) {
      const missed = Math.ceil((now - this.nextTime) / dur);
      for (let k = 0; k < missed; k++) this.advance(track);
      this.nextTime += missed * dur;
    }
    const horizon = now + this.lookahead;
    let any = false;
    while (this.nextTime < horizon) {
      const notes = track.byStep[this.step];
      if (notes) {
        for (const n of notes) {
          const t = this.nextTime;
          this.sink.noteOn(n.channel, n.patch, n.note, n.vel, n.pan, t);
          const off = t + Math.max(0.02, n.steps * dur - NOTE_GATE_S);
          this.sink.noteOff(n.channel, off);
          any = true;
        }
      }
      this.advance(track);
      this.nextTime += dur;
    }
    if (any) this.sink.flush?.();
  }

  private advance(track: CompiledTrack): void {
    this.step++;
    if (this.step >= track.totalSteps) this.step = track.loopStart;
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
