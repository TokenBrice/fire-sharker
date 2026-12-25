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
import {
  FM_MUSIC_CHANNELS,
  MUSIC_VOICE_COUNT,
  sn76489IsWhiteNoise,
  sn76489NoiseDivider,
} from './fmCore';
import { refitScore } from './refitScore';
import {
  isStreamTrack,
  type FmStreamTrackDef,
  type FmTrackDef,
  type OggTrackOverride,
  type TrackChannel,
  type TrackData,
  type TrackId,
  type TrackLoopMode,
  type TrackStepsPerBar,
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

export type CompiledStreamEvent =
  | {
      readonly kind: 'noteOff';
      readonly tick: number;
      readonly channel: number;
      /** True when this key-off belongs to a note wrapping across `loopEndTick -> loopStartTick` (skipped on pass 0). */
      readonly wrapOnly?: boolean;
    }
  | {
      readonly kind: 'noteOn';
      readonly tick: number;
      readonly channel: number;
      readonly patch: string;
      readonly note: number;
      readonly vel: number;
      readonly pan: number;
      readonly durTicks: number;
    }
  | {
      readonly kind: 'pitch';
      readonly tick: number;
      readonly channel: number;
      readonly note: number;
    }
  | {
      readonly kind: 'psgNoise';
      readonly tick: number;
      readonly att: number;
      /** SN76489 noise divider in `/32` PSG-clock units (`16` = /512, `32` = /1024, `64` = /2048). */
      readonly divider: number;
      /** True for SN76489 periodic LFSR, false for white LFSR. */
      readonly periodic: boolean;
      /** True when this step belongs to a PSG envelope wrapping across `loopEndTick -> loopStartTick` (skipped on pass 0). */
      readonly wrapOnly?: boolean;
    };

export interface CompiledStreamTrack {
  readonly kind: 'stream';
  readonly id: TrackId;
  readonly tickRateHz: number;
  /** Seconds per tick at tempoScale = 1 (`1 / tickRateHz`). */
  readonly tickDur: number;
  readonly loopStartTick: number;
  readonly loopEndTick: number;
  readonly loopMode: TrackLoopMode;
  readonly thenTrack?: TrackId;
  /** Default SN76489 noise divider (`/32` units) decoded from `psgNoiseControl`. */
  readonly defaultPsgDivider: number;
  /** Default SN76489 periodic mode decoded from `psgNoiseControl`. */
  readonly defaultPsgPeriodic: boolean;
  /** True when this stream track contains any PSG3 noise events. */
  readonly hasPsg: boolean;
  /** Events sorted ascending by `tick` (`noteOff` strictly before `noteOn` on identical ticks). */
  readonly events: readonly CompiledStreamEvent[];
  /** First index in `events` with `tick >= loopStartTick`. */
  readonly loopStartIdx: number;
  /** True when a `'once'` track carries boundary key-offs at `tick === loopEndTick`. */
  readonly hasEndTickEvents: boolean;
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

const STREAM_EVENT_ORDER: Readonly<Record<CompiledStreamEvent['kind'], number>> = {
  noteOff: 0,
  noteOn: 1,
  pitch: 2,
  psgNoise: 3,
};

interface PsgControlState {
  readonly att: number;
  readonly divider: number;
  readonly periodic: boolean;
}

interface ActiveFmVoiceState {
  readonly patch: string;
  note: number;
  readonly vel: number;
  readonly pan: number;
}

/** Compile a tick-accurate `FmStreamTrackDef` into a sorted event stream. Throws on malformed data. */
export function compileStreamTrack(track: FmStreamTrackDef): CompiledStreamTrack {
  if (!Number.isFinite(track.tickRateHz) || track.tickRateHz <= 0) {
    throw new Error(`${track.id}: invalid tickRateHz ${track.tickRateHz}`);
  }
  if (track.loopStartTick < 0 || track.loopStartTick >= track.loopEndTick) {
    throw new Error(`${track.id}: invalid loop range [${track.loopStartTick}, ${track.loopEndTick})`);
  }
  if (track.fmNotes.length % 6 !== 0) {
    throw new Error(`${track.id}: fmNotes length (${track.fmNotes.length}) must be a multiple of 6`);
  }
  if (track.fmBends && track.fmBends.length % 3 !== 0) {
    throw new Error(`${track.id}: fmBends length (${track.fmBends.length}) must be a multiple of 3`);
  }
  if (track.psgNoise && track.psgNoise.length % 2 !== 0) {
    throw new Error(`${track.id}: psgNoise length (${track.psgNoise.length}) must be a multiple of 2`);
  }
  if (track.psgNoiseControls && track.psgNoiseControls.length % 2 !== 0) {
    throw new Error(`${track.id}: psgNoiseControls length (${track.psgNoiseControls.length}) must be a multiple of 2`);
  }

  const events: CompiledStreamEvent[] = [];
  const end = track.loopEndTick;
  const loopMode: TrackLoopMode = track.loopMode ?? 'loop';
  const loopLen = end - track.loopStartTick;
  let hasEndTickEvents = false;

  // Group FM notes per channel so monophonic durations never emit a stale key-off past a successor note,
  // and compile every key-off directly into the tick-indexed event table (tempo-scale safe).
  interface RawFmNote {
    readonly tick: number;
    readonly rawDur: number;
    readonly channel: number;
    readonly patch: string;
    readonly note: number;
    readonly pan: number;
  }
  const byChannel = new Map<number, RawFmNote[]>();
  const fm = track.fmNotes;
  for (let i = 0; i < fm.length; i += 6) {
    const tick = fm[i] as number;
    const rawDur = fm[i + 1] as number;
    const channel = fm[i + 2] as number;
    const patchIdx = fm[i + 3] as number;
    const midiCents = fm[i + 4] as number;
    const panQ = fm[i + 5] as number;
    if (tick < 0 || tick >= end) continue;
    const patch = track.patchTable[patchIdx];
    if (!patch) {
      throw new Error(`${track.id}: patchIdx ${patchIdx} out of range (${track.patchTable.length})`);
    }
    let list = byChannel.get(channel);
    if (!list) {
      list = [];
      byChannel.set(channel, list);
    }
    list.push({
      tick,
      rawDur: Math.max(1, rawDur),
      channel,
      patch,
      note: midiCents / 100,
      pan: panQ / 100,
    });
  }

  for (const [channel, chNotes] of byChannel.entries()) {
    chNotes.sort((a, b) => a.tick - b.tick);
    const firstInLoop = chNotes.find((n) => n.tick >= track.loopStartTick);
    for (let i = 0; i < chNotes.length; i++) {
      const n = chNotes[i] as RawFmNote;
      const next = chNotes[i + 1];
      let durTicks = n.rawDur;
      if (next && next.tick > n.tick && n.tick + durTicks > next.tick) {
        durTicks = next.tick - n.tick;
      }
      events.push({
        kind: 'noteOn',
        tick: n.tick,
        channel,
        patch: n.patch,
        note: n.note,
        vel: 1,
        pan: n.pan,
        durTicks,
      });

      const offTick = n.tick + durTicks;
      if (offTick < end) {
        events.push({ kind: 'noteOff', tick: offTick, channel });
      } else if (loopMode === 'once') {
        events.push({ kind: 'noteOff', tick: end, channel });
        hasEndTickEvents = true;
      } else {
        // Note key-off lands at or spans past `loopEndTick -> loopStartTick`: place wrapped key-off
        // (skipped on pass 0 via `wrapOnly: true`, clamped to `firstInLoop` so retriggers are never cut).
        let wrappedOff: number;
        if (offTick === end) {
          wrappedOff = track.loopStartTick;
        } else {
          const overshoot = offTick - end;
          wrappedOff = overshoot >= loopLen ? track.loopStartTick : track.loopStartTick + overshoot;
          if (firstInLoop && (overshoot >= loopLen || firstInLoop.tick < wrappedOff)) {
            wrappedOff = firstInLoop.tick;
          }
        }
        events.push({ kind: 'noteOff', tick: wrappedOff, channel, wrapOnly: true });
      }
    }
  }

  if (track.fmBends) {
    const bends = track.fmBends;
    for (let i = 0; i < bends.length; i += 3) {
      const tick = bends[i] as number;
      const channel = bends[i + 1] as number;
      const midiCents = bends[i + 2] as number;
      if (tick < 0 || tick >= end) continue;
      events.push({ kind: 'pitch', tick, channel, note: midiCents / 100 });
    }
  }

  const defaultCtrl = track.psgNoiseControl ?? 0xe7;
  const defaultPsgDivider = sn76489NoiseDivider(defaultCtrl);
  const defaultPsgPeriodic = !sn76489IsWhiteNoise(defaultCtrl);

  const psgCtrls: { tick: number; divider: number; periodic: boolean }[] = [];
  if (track.psgNoiseControls) {
    const ctrls = track.psgNoiseControls;
    for (let i = 0; i < ctrls.length; i += 2) {
      const tick = ctrls[i] as number;
      const ctrl = ctrls[i + 1] as number;
      if (tick < 0 || tick >= end) continue;
      psgCtrls.push({
        tick,
        divider: sn76489NoiseDivider(ctrl),
        periodic: !sn76489IsWhiteNoise(ctrl),
      });
    }
    psgCtrls.sort((a, b) => a.tick - b.tick);
  }
  const psgCtrlAt = (tick: number): { divider: number; periodic: boolean } => {
    let divider = defaultPsgDivider;
    let periodic = defaultPsgPeriodic;
    for (const c of psgCtrls) {
      if (c.tick > tick) break;
      divider = c.divider;
      periodic = c.periodic;
    }
    return { divider, periodic };
  };

  let hasPsg = false;
  if (track.psgNoise && track.psgEnvelopes) {
    const psg = track.psgNoise;
    const envs = track.psgEnvelopes;
    let firstInLoopPsgTick = Infinity;
    for (let i = 0; i < psg.length; i += 2) {
      const st = psg[i] as number;
      if (st >= track.loopStartTick && st < end && st < firstInLoopPsgTick) {
        firstInLoopPsgTick = st;
      }
    }
    const psgEvents: {
      tick: number;
      att: number;
      divider: number;
      periodic: boolean;
      wrapOnly?: boolean;
    }[] = [];
    for (let i = 0; i < psg.length; i += 2) {
      const startTick = psg[i] as number;
      const envIdx = psg[i + 1] as number;
      const env = envs[envIdx];
      if (!env) {
        throw new Error(`${track.id}: psg envelope index ${envIdx} out of range (${envs.length})`);
      }
      if (startTick < 0 || startTick >= end) continue;
      let terminated = false;
      for (let j = 0; j < env.length; j += 2) {
        const t = startTick + (env[j] as number);
        const att = env[j + 1] as number;
        if (t < 0) continue;
        if (t < end) {
          const c = psgCtrlAt(t);
          psgEvents.push({ tick: t, att, divider: c.divider, periodic: c.periodic });
          if (att >= 15) terminated = true;
        } else if (loopMode === 'loop' && !terminated) {
          const overshoot = t - end;
          if (overshoot < loopLen) {
            const wrappedTick = track.loopStartTick + overshoot;
            if (wrappedTick < firstInLoopPsgTick) {
              const c = psgCtrlAt(wrappedTick);
              psgEvents.push({ tick: wrappedTick, att, divider: c.divider, periodic: c.periodic, wrapOnly: true });
              if (att >= 15) terminated = true;
            } else {
              // A fresh PSG hit at or before `wrappedTick` supersedes the wrapped tail.
              terminated = true;
            }
          }
        }
      }
      if (!terminated) {
        if (loopMode === 'once') {
          const c = psgCtrlAt(end - 1);
          psgEvents.push({ tick: end, att: 15, divider: c.divider, periodic: c.periodic });
          hasEndTickEvents = true;
        } else if (track.loopStartTick < firstInLoopPsgTick) {
          const c = psgCtrlAt(track.loopStartTick);
          psgEvents.push({ tick: track.loopStartTick, att: 15, divider: c.divider, periodic: c.periodic, wrapOnly: true });
        }
      }
    }
    psgEvents.sort((a, b) => a.tick - b.tick || (a.wrapOnly ? 0 : 1) - (b.wrapOnly ? 0 : 1));
    if (psgCtrls.length > 0 && psgEvents.length > 0) {
      // If a mid-track SN76489 control write lands while PSG3 is non-silent, emit an explicit rate/mode update.
      let pIdx = 0;
      let curAtt = 15;
      for (const c of psgCtrls) {
        while (pIdx < psgEvents.length && (psgEvents[pIdx] as (typeof psgEvents)[number]).tick < c.tick) {
          const pe = psgEvents[pIdx] as (typeof psgEvents)[number];
          if (!pe.wrapOnly) curAtt = pe.att;
          pIdx++;
        }
        const hasEventAtTick =
          pIdx < psgEvents.length && (psgEvents[pIdx] as (typeof psgEvents)[number]).tick === c.tick;
        if (!hasEventAtTick && curAtt < 15) {
          psgEvents.push({ tick: c.tick, att: curAtt, divider: c.divider, periodic: c.periodic });
        }
      }
    }
    for (const pe of psgEvents) {
      events.push(
        pe.wrapOnly
          ? { kind: 'psgNoise', tick: pe.tick, att: pe.att, divider: pe.divider, periodic: pe.periodic, wrapOnly: true }
          : { kind: 'psgNoise', tick: pe.tick, att: pe.att, divider: pe.divider, periodic: pe.periodic },
      );
    }
    hasPsg = psgEvents.length > 0;
  }

  events.sort((a, b) => a.tick - b.tick || STREAM_EVENT_ORDER[a.kind] - STREAM_EVENT_ORDER[b.kind]);
  let loopStartIdx = events.length;
  for (let i = 0; i < events.length; i++) {
    if ((events[i] as CompiledStreamEvent).tick >= track.loopStartTick) {
      loopStartIdx = i;
      break;
    }
  }

  const base: CompiledStreamTrack = {
    kind: 'stream',
    id: track.id,
    tickRateHz: track.tickRateHz,
    tickDur: 1 / track.tickRateHz,
    loopStartTick: track.loopStartTick,
    loopEndTick: track.loopEndTick,
    loopMode,
    defaultPsgDivider,
    defaultPsgPeriodic,
    hasPsg,
    events,
    loopStartIdx,
    hasEndTickEvents,
  };
  return track.thenTrack !== undefined ? { ...base, thenTrack: track.thenTrack } : base;
}

function findStreamEventIndex(events: readonly CompiledStreamEvent[], tick: number): number {
  let lo = 0;
  let hi = events.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if ((events[mid] as CompiledStreamEvent).tick < tick) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

// ---------------------------------------------------------------------------
// Sequencer
// ---------------------------------------------------------------------------

export interface SequencerSink {
  noteOn(channel: number, patch: string, note: number, velocity: number, pan: number, time: number, generation?: number): void;
  noteOff(channel: number, time: number, generation?: number): void;
  /** Optional live pitch update on an active voice without retriggering envelopes. */
  pitch?(channel: number, note: number, time: number): void;
  /** Optional SN76489 PSG3 noise attenuation update on music voice 6. */
  psgNoise?(att: number, time: number, divider?: number, periodic?: boolean): void;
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
export type Arrangement = 'full' | 'refit';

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
  private readonly streamTracks = new Map<TrackId, CompiledStreamTrack>();
  private readonly oggOverrides = new Map<TrackId, OggTrackOverride>();
  private timer: unknown = null;
  private track: CompiledTrack | null = null;
  private streamTrack: CompiledStreamTrack | null = null;
  private streamEventIdx = 0;
  private streamLoopCount = 0;
  /** Unplayed lookahead positions, as linear stream ticks or Core pattern steps, with actual scheduled times. */
  private queuedTicks: { linearTick: number; time: number }[] = [];
  private pausedStreamLinearTick: number | null = null;
  private trackId: TrackId | null = null;
  private arrangement: Arrangement = 'full';
  private streaming = false;
  private readonly generations = new Float64Array(MUSIC_VOICE_COUNT);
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

  /** Set playback tempo multiplier (clamped to `[0.75, 1.25]`), scaling future step `dur` and `off` times. */
  setTempoScale(scale: number): number {
    const clamped = Number.isFinite(scale)
      ? Math.max(MIN_TEMPO_SCALE, Math.min(MAX_TEMPO_SCALE, scale))
      : 1;
    this._tempoScale = clamped;
    return clamped;
  }

  register(track: TrackData): CompiledTrack;
  register(track: FmStreamTrackDef): CompiledStreamTrack;
  register(track: FmTrackDef): CompiledTrack | CompiledStreamTrack;
  register(track: FmTrackDef): CompiledTrack | CompiledStreamTrack {
    if (isStreamTrack(track)) {
      const compiled = compileStreamTrack(track);
      this.streamTracks.set(track.id, compiled);
      this.tracks.delete(track.id);
      return compiled;
    }
    const compiled = compileTrack(track);
    this.tracks.set(track.id, compiled);
    this.streamTracks.delete(track.id);
    return compiled;
  }

  getTrack(id: TrackId): CompiledTrack | undefined {
    return this.tracks.get(id);
  }

  getStreamTrack(id: TrackId): CompiledStreamTrack | undefined {
    return this.streamTracks.get(id);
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

  matches(id: TrackId | null, arrangement: Arrangement): boolean {
    return this.trackId === id && this.arrangement === arrangement;
  }

  play(id: TrackId, arrangement: Arrangement = 'full'): void {
    if (this.matches(id, arrangement) && this._state === 'playing') return;
    // Resolve and validate the target track / refit arrangement BEFORE stopping or mutating
    // `trackId` / `arrangement`, so any throw leaves the previous playing state intact.
    const override = arrangement === 'full' ? this.oggOverrides.get(id) : undefined;
    const useStreamOverride = Boolean(override && this.sink.playStream);
    let nextTrack: CompiledTrack | null = null;
    let nextStreamTrack: CompiledStreamTrack | null = null;
    if (!useStreamOverride) {
      const registered = this.tracks.get(id);
      if (registered) {
        nextTrack = arrangement === 'refit' ? refitScore(registered) : registered;
      } else {
        const st = this.streamTracks.get(id);
        if (!st) {
          throw new Error(`Sequencer: track '${id}' not registered`);
        }
        nextStreamTrack = st;
      }
    }
    // Changing arrangements releases the old voices and cancels their entire
    // lookahead, even when both use the same canonical sector track.
    this.stop();
    this.trackId = id;
    this.arrangement = arrangement;
    if (useStreamOverride && override && this.sink.playStream) {
      this.streaming = true;
      this._state = 'playing';
      this.sink.playStream(id, override.url, this.clock(), override);
      return;
    }
    if (nextTrack) {
      this.track = nextTrack;
      this.streamTrack = null;
      this.streamEventIdx = 0;
      this.step = 0;
      this.nextTime = this.clock() + START_DELAY_S;
      this.lastNoteOffTime = -1;
      this.finishedScheduling = nextTrack.loopMode === 'once' && nextTrack.totalSteps === 0;
      this._state = 'playing';
      this.startTimer();
      this.tick();
      return;
    }
    const st = nextStreamTrack!;
    this.track = null;
    this.streamTrack = st;
    this.streamEventIdx = 0;
    this.streamLoopCount = 0;
    this.step = 0;
    this.nextTime = this.clock() + START_DELAY_S;
    this.queuedTicks.length = 0;
    this.pausedStreamLinearTick = null;
    this.lastNoteOffTime = -1;
    this.finishedScheduling = st.loopMode === 'once' && st.loopEndTick === 0;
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
    this.streamTrack = null;
    this.streamEventIdx = 0;
    this.streamLoopCount = 0;
    this.queuedTicks.length = 0;
    this.pausedStreamLinearTick = null;
    this.trackId = null;
    this.step = 0;
    this.lastNoteOffTime = -1;
    this.finishedScheduling = false;
    this._state = 'stopped';
  }

  /** Blur/hidden: halt scheduling and cancel queued notes; keeps the audible song position. */
  pause(): void {
    if (this._state !== 'playing') return;
    this.stopTimer();
    if (!this.streaming) {
      if (this.streamTrack) {
        const st = this.streamTrack;
        const now = this.clock();
        const { linearTick: resumeLinear, hasUnplayed } = this.resolveStreamPauseLinearTick(st, now);
        const pos = this.streamFromLinearTick(st, resumeLinear);
        this.pausedStreamLinearTick = resumeLinear;
        this.step = pos.tick;
        this.streamLoopCount = pos.loopCount;
        this.streamEventIdx = findStreamEventIndex(st.events, pos.tick);
        this.queuedTicks.length = 0;
        if (
          st.loopMode === 'once' &&
          hasUnplayed &&
          (pos.tick < st.loopEndTick || (pos.tick === st.loopEndTick && st.hasEndTickEvents))
        ) {
          this.finishedScheduling = false;
        }
      } else {
        // The worklet will discard every lookahead step that has not sounded yet.
        const now = this.clock();
        const pending = this.queuedTicks.find(entry => entry.time > now);
        if (pending) {
          this.step = pending.linearTick;
          this.finishedScheduling = false;
        }
        this.queuedTicks.length = 0;
        this.lastNoteOffTime = -1;
      }
      this.sink.cancelAll();
      this.sink.flush?.();
    }
    this._state = 'paused';
  }

  /** Focus: re-anchor to the audible tick (no catch-up burst), restore sustaining stream state, and continue. */
  resume(): void {
    if (this._state !== 'paused') return;
    this._state = 'playing';
    if (this.streaming) return;
    const now = this.clock();
    if (this.streamTrack) {
      const st = this.streamTrack;
      if (this.finishedScheduling) {
        this.lastNoteOffTime = now;
        this.nextTime = now;
        this.pausedStreamLinearTick = null;
      } else {
        const resumeLinear =
          this.pausedStreamLinearTick ?? this.streamLinearTick(st, this.streamLoopCount, this.step);
        const pos = this.streamFromLinearTick(st, resumeLinear);
        this.step = pos.tick;
        this.streamLoopCount = pos.loopCount;
        this.streamEventIdx = findStreamEventIndex(st.events, pos.tick);
        this.nextTime = now + START_DELAY_S;
        this.queuedTicks.length = 0;
        this.lastNoteOffTime = -1;
        this.pausedStreamLinearTick = null;
        if (this.restoreStreamStateAt(st, pos.tick, pos.loopCount, this.nextTime)) {
          this.sink.flush?.();
        }
      }
      this.startTimer();
      this.tick();
      return;
    }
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
    if (this._state !== 'playing' || this.streaming) return;
    if (this.streamTrack) {
      this.tickStream(this.streamTrack);
      return;
    }
    const track = this.track;
    if (!track) return;
    const now = this.clock();
    const dur = track.stepDur / this._tempoScale;
    // A throttled timer must not advance through unheard measures or dump a backlog.
    if (!this.finishedScheduling && this.nextTime < now) {
      // If only holds remain, a one-shot's final release is already on the worklet clock.
      if (
        track.loopMode === 'once' && this.lastNoteOffTime >= 0 &&
        !track.byStep.some((notes, step) => step >= this.step && notes.length > 0)
      ) {
        this.finishedScheduling = true;
      } else {
        this.nextTime = now + Math.min(START_DELAY_S, this.lookahead / 2);
      }
    }
    const horizon = now + this.lookahead;
    let any = false;
    while (!this.finishedScheduling && this.nextTime < horizon) {
      this.queuedTicks.push({ linearTick: this.step, time: this.nextTime });
      const notes = track.byStep[this.step];
      if (notes) {
        for (const n of notes) {
          const t = this.nextTime;
          // A tempo increase can put the next attack before this note's original key-off.
          const generation = ++this.generations[n.channel]!;
          this.sink.noteOn(n.channel, n.patch, n.note, n.vel, n.pan, t, generation);
          const off = t + Math.max(0.02, n.steps * dur - NOTE_GATE_S);
          this.sink.noteOff(n.channel, off, generation);
          if (off > this.lastNoteOffTime) this.lastNoteOffTime = off;
          any = true;
        }
      }
      this.advance(track);
      this.nextTime += dur;
    }
    this.pruneQueuedTicks(now);
    if (any) this.sink.flush?.();
    if (track.loopMode === 'once' && this.finishedScheduling) {
      const endTime = this.lastNoteOffTime >= 0 ? this.lastNoteOffTime : this.nextTime;
      if (now >= endTime) {
        this.completeOnceTrack(track.id, track.thenTrack, now);
      }
    }
  }

  private tickStream(st: CompiledStreamTrack): void {
    const now = this.clock();
    const dur = st.tickDur / this._tempoScale;
    let any = false;
    // Timer starvation (throttled background tab, debugger…): skip missed ticks silently
    // while releasing FM voices whose key-offs were skipped and reconciling destination PSG3 state.
    if (!this.finishedScheduling && this.nextTime < now - dur) {
      const fromTick = this.step;
      const fromLoopCount = this.streamLoopCount;
      const missed = Math.ceil((now - this.nextTime) / dur);
      const rawNext = fromTick + missed;
      let wraps = 0;
      if (rawNext >= st.loopEndTick) {
        if (st.loopMode === 'once') {
          this.step = st.loopEndTick;
          this.finishedScheduling = true;
          this.streamEventIdx = st.events.length;
        } else {
          const loopLen = st.loopEndTick - st.loopStartTick;
          const pastStart = rawNext - st.loopStartTick;
          wraps = Math.floor(pastStart / loopLen);
          this.streamLoopCount += wraps;
          this.step = st.loopStartTick + (pastStart % loopLen);
          this.streamEventIdx = findStreamEventIndex(st.events, this.step);
        }
      } else {
        this.step = rawNext;
        this.streamEventIdx = findStreamEventIndex(st.events, this.step);
      }
      this.nextTime = this.finishedScheduling
        ? Math.min(this.nextTime + missed * dur, now)
        : this.nextTime + missed * dur;
      this.queuedTicks.length = 0;

      const releaseFm = this.collectSkippedFmReleases(
        st,
        fromTick,
        fromLoopCount,
        this.step,
        wraps,
        this.finishedScheduling,
      );
      for (let ch = 0; ch < FM_MUSIC_CHANNELS; ch++) {
        if (releaseFm[ch]) {
          this.sink.noteOff(ch, now);
          any = true;
        }
      }

      if (st.hasPsg) {
        const destPsg = this.finishedScheduling
          ? { att: 15, divider: st.defaultPsgDivider, periodic: st.defaultPsgPeriodic }
          : this.computeDestinationPsgState(st, this.step, this.streamLoopCount);
        this.sink.psgNoise?.(destPsg.att, now, destPsg.divider, destPsg.periodic);
        any = true;
      }
    }

    const horizon = now + this.lookahead;
    const events = st.events;
    while (!this.finishedScheduling && this.nextTime < horizon) {
      const curLinear = this.streamLinearTick(st, this.streamLoopCount, this.step);
      this.queuedTicks.push({ linearTick: curLinear, time: this.nextTime });
      while (this.streamEventIdx < events.length && (events[this.streamEventIdx] as CompiledStreamEvent).tick < this.step) {
        this.streamEventIdx++;
      }
      while (this.streamEventIdx < events.length && (events[this.streamEventIdx] as CompiledStreamEvent).tick === this.step) {
        const ev = events[this.streamEventIdx] as CompiledStreamEvent;
        const t = this.nextTime;
        if (ev.kind === 'noteOff') {
          if (!ev.wrapOnly || this.streamLoopCount > 0) {
            this.sink.noteOff(ev.channel, t);
            if (t > this.lastNoteOffTime) this.lastNoteOffTime = t;
            any = true;
          }
        } else if (ev.kind === 'noteOn') {
          this.sink.noteOn(ev.channel, ev.patch, ev.note, ev.vel, ev.pan, t);
          any = true;
        } else if (ev.kind === 'pitch') {
          this.sink.pitch?.(ev.channel, ev.note, t);
          any = true;
        } else {
          if (!ev.wrapOnly || this.streamLoopCount > 0) {
            this.sink.psgNoise?.(ev.att, t, ev.divider, ev.periodic);
            if (ev.att >= 15 && t > this.lastNoteOffTime) this.lastNoteOffTime = t;
            any = true;
          }
        }
        this.streamEventIdx++;
      }
      if (st.loopMode === 'once' && this.step >= st.loopEndTick) {
        this.finishedScheduling = true;
        break;
      }
      this.step++;
      this.nextTime += dur;
      if (this.step >= st.loopEndTick) {
        if (st.loopMode === 'once') {
          this.step = st.loopEndTick;
          if (!st.hasEndTickEvents) {
            this.finishedScheduling = true;
          }
        } else {
          this.step = st.loopStartTick;
          this.streamLoopCount++;
          this.streamEventIdx = st.loopStartIdx;
        }
      }
    }
    this.pruneQueuedTicks(now);
    if (any) this.sink.flush?.();
    if (st.loopMode === 'once' && this.finishedScheduling) {
      const endTime = this.lastNoteOffTime >= 0 ? this.lastNoteOffTime : this.nextTime;
      if (now >= endTime) {
        this.completeOnceTrack(st.id, st.thenTrack, now);
      }
    }
  }

  private pruneQueuedTicks(now: number): void {
    // Keep at most one already-sounded tick (`<= now`) plus all future queued ticks (`> now`).
    let dropCount = 0;
    while (
      dropCount + 1 < this.queuedTicks.length &&
      this.queuedTicks[dropCount + 1]!.time <= now
    ) {
      dropCount++;
    }
    if (dropCount > 0) this.queuedTicks.splice(0, dropCount);
  }

  private resolveStreamPauseLinearTick(
    st: CompiledStreamTrack,
    now: number,
  ): { readonly linearTick: number; readonly hasUnplayed: boolean } {
    const scheduledLinear = this.streamLinearTick(st, this.streamLoopCount, this.step);
    for (let i = 0; i < this.queuedTicks.length; i++) {
      const entry = this.queuedTicks[i]!;
      if (entry.time > now) return { linearTick: entry.linearTick, hasUnplayed: true };
    }
    return { linearTick: scheduledLinear, hasUnplayed: false };
  }

  private streamLinearTick(st: CompiledStreamTrack, loopCount: number, tick: number): number {
    if (loopCount <= 0) return tick;
    const loopLen = st.loopEndTick - st.loopStartTick;
    return st.loopEndTick + (loopCount - 1) * loopLen + (tick - st.loopStartTick);
  }

  private streamFromLinearTick(st: CompiledStreamTrack, linearTick: number): { loopCount: number; tick: number } {
    const clamped = Math.max(0, linearTick);
    if (clamped < st.loopEndTick) return { loopCount: 0, tick: clamped };
    if (st.loopMode === 'once') return { loopCount: 0, tick: st.loopEndTick };
    const loopLen = st.loopEndTick - st.loopStartTick;
    const pastStart = clamped - st.loopStartTick;
    return {
      loopCount: Math.floor(pastStart / loopLen),
      tick: st.loopStartTick + (pastStart % loopLen),
    };
  }

  private collectSkippedFmReleases(
    st: CompiledStreamTrack,
    fromTick: number,
    fromLoopCount: number,
    toTick: number,
    wraps: number,
    finishedOnce: boolean,
  ): boolean[] {
    const release = Array<boolean>(FM_MUSIC_CHANNELS).fill(false);
    const events = st.events;
    const scanRange = (loTick: number, hiTickExclusive: number, includeWrapOnly: boolean): void => {
      if (loTick >= hiTickExclusive) return;
      let idx = findStreamEventIndex(events, loTick);
      while (idx < events.length) {
        const ev = events[idx] as CompiledStreamEvent;
        if (ev.tick >= hiTickExclusive) break;
        if (
          ((ev.kind === 'noteOff' && (!ev.wrapOnly || includeWrapOnly)) || ev.kind === 'noteOn') &&
          ev.channel >= 0 &&
          ev.channel < FM_MUSIC_CHANNELS
        ) {
          release[ev.channel] = true;
        }
        idx++;
      }
    };
    if (finishedOnce) {
      scanRange(fromTick, st.loopEndTick + 1, false);
    } else if (wraps === 0) {
      scanRange(fromTick, toTick, fromLoopCount > 0);
    } else if (wraps === 1) {
      scanRange(fromTick, st.loopEndTick, fromLoopCount > 0);
      scanRange(st.loopStartTick, toTick, true);
    } else {
      scanRange(fromTick, st.loopEndTick, fromLoopCount > 0);
      scanRange(st.loopStartTick, st.loopEndTick, true);
    }
    return release;
  }

  private computeDestinationPsgState(
    st: CompiledStreamTrack,
    toTick: number,
    loopCount: number,
  ): PsgControlState {
    const events = st.events;
    const findLastPsgIn = (
      loTick: number,
      hiTickInclusive: number,
      includeWrapOnly: boolean,
    ): PsgControlState | null => {
      if (hiTickInclusive < loTick) return null;
      let idx = findStreamEventIndex(events, hiTickInclusive + 1) - 1;
      while (idx >= 0) {
        const ev = events[idx] as CompiledStreamEvent;
        if (ev.tick < loTick) break;
        if (ev.kind === 'psgNoise' && (!ev.wrapOnly || includeWrapOnly)) {
          return { att: ev.att, divider: ev.divider, periodic: ev.periodic };
        }
        idx--;
      }
      return null;
    };

    if (loopCount <= 0) {
      return (
        findLastPsgIn(0, toTick, false) ?? {
          att: 15,
          divider: st.defaultPsgDivider,
          periodic: st.defaultPsgPeriodic,
        }
      );
    }
    return (
      findLastPsgIn(st.loopStartTick, toTick, true) ??
      findLastPsgIn(st.loopStartTick, st.loopEndTick - 1, true) ??
      findLastPsgIn(0, st.loopStartTick - 1, false) ?? {
        att: 15,
        divider: st.defaultPsgDivider,
        periodic: st.defaultPsgPeriodic,
      }
    );
  }

  /**
   * Re-key FM voices (with current bent pitch) and restore non-silent SN76489 PSG3 attenuation
   * for any notes actively sustaining across `resumeTick` after `pause()` -> `resume()`.
   */
  private restoreStreamStateAt(
    st: CompiledStreamTrack,
    resumeTick: number,
    resumeLoopCount: number,
    resumeTime: number,
  ): boolean {
    const activeFm: (ActiveFmVoiceState | null)[] = Array<ActiveFmVoiceState | null>(FM_MUSIC_CHANNELS).fill(null);
    let activePsg: PsgControlState = {
      att: 15,
      divider: st.defaultPsgDivider,
      periodic: st.defaultPsgPeriodic,
    };
    const events = st.events;

    const replayRange = (loTick: number, hiTickExclusive: number, includeWrapOnly: boolean): void => {
      if (loTick >= hiTickExclusive) return;
      let idx = findStreamEventIndex(events, loTick);
      while (idx < events.length) {
        const ev = events[idx] as CompiledStreamEvent;
        if (ev.tick >= hiTickExclusive) break;
        if (ev.kind === 'noteOff') {
          if ((!ev.wrapOnly || includeWrapOnly) && ev.channel >= 0 && ev.channel < FM_MUSIC_CHANNELS) {
            activeFm[ev.channel] = null;
          }
        } else if (ev.kind === 'noteOn') {
          if (ev.channel >= 0 && ev.channel < FM_MUSIC_CHANNELS) {
            activeFm[ev.channel] = { patch: ev.patch, note: ev.note, vel: ev.vel, pan: ev.pan };
          }
        } else if (ev.kind === 'pitch') {
          const cur = ev.channel >= 0 && ev.channel < FM_MUSIC_CHANNELS ? activeFm[ev.channel] : null;
          if (cur) cur.note = ev.note;
        } else {
          if (!ev.wrapOnly || includeWrapOnly) {
            activePsg = { att: ev.att, divider: ev.divider, periodic: ev.periodic };
          }
        }
        idx++;
      }
    };

    if (resumeLoopCount <= 0) {
      replayRange(0, resumeTick, false);
    } else {
      replayRange(0, st.loopEndTick, false);
      if (resumeLoopCount >= 2) {
        replayRange(st.loopStartTick, st.loopEndTick, true);
      }
      replayRange(st.loopStartTick, resumeTick, true);
    }

    // Do not restore a voice whose exact key-off or fresh retrigger already falls on `resumeTick`.
    const replacedFm = Array<boolean>(FM_MUSIC_CHANNELS).fill(false);
    let replacedPsg = false;
    let idx = findStreamEventIndex(events, resumeTick);
    while (idx < events.length) {
      const ev = events[idx] as CompiledStreamEvent;
      if (ev.tick !== resumeTick) break;
      if (ev.kind === 'noteOff') {
        if ((!ev.wrapOnly || resumeLoopCount > 0) && ev.channel >= 0 && ev.channel < FM_MUSIC_CHANNELS) {
          replacedFm[ev.channel] = true;
        }
      } else if (ev.kind === 'noteOn') {
        if (ev.channel >= 0 && ev.channel < FM_MUSIC_CHANNELS) {
          replacedFm[ev.channel] = true;
        }
      } else if (ev.kind === 'psgNoise') {
        if (!ev.wrapOnly || resumeLoopCount > 0) replacedPsg = true;
      }
      idx++;
    }

    let emitted = false;
    for (let ch = 0; ch < FM_MUSIC_CHANNELS; ch++) {
      const voice = activeFm[ch];
      if (voice && !replacedFm[ch]) {
        this.sink.noteOn(ch, voice.patch, voice.note, voice.vel, voice.pan, resumeTime);
        emitted = true;
      }
    }
    if (activePsg.att < 15 && !replacedPsg) {
      this.sink.psgNoise?.(activePsg.att, resumeTime, activePsg.divider, activePsg.periodic);
      emitted = true;
    }
    return emitted;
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

  private completeOnceTrack(endedId: TrackId, nextTrack: TrackId | undefined, handoffTime: number): void {
    this.stopTimer();
    // Explicitly release outgoing FM voices 0..5 and mute PSG voice 6 at the handoff timestamp
    // before transitioning to 'stopped' / starting `thenTrack`.
    for (let ch = 0; ch < FM_MUSIC_CHANNELS; ch++) {
      this.sink.noteOff(ch, handoffTime);
    }
    this.sink.psgNoise?.(15, handoffTime);
    this.sink.flush?.();
    this.track = null;
    this.streamTrack = null;
    this.streamEventIdx = 0;
    this.streamLoopCount = 0;
    this.queuedTicks.length = 0;
    this.pausedStreamLinearTick = null;
    this.trackId = null;
    this.step = 0;
    this.lastNoteOffTime = -1;
    this.finishedScheduling = false;
    this._state = 'stopped';
    this.onTrackEnd?.(endedId);
    if (
      nextTrack &&
      this._state === 'stopped' &&
      (this.tracks.has(nextTrack) || this.streamTracks.has(nextTrack) || this.oggOverrides.has(nextTrack))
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
