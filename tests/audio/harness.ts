// Shared audio test harness: offline FM rendering, Sequencer rendering and one recording Web Audio context.
import { expect, vi } from 'vitest';
import { AudioEngine } from '@audio/engine';
import { FmSynthCore } from '@audio/fmCore';
import { PATCH_BANK } from '@audio/patches';
import { Sequencer, compileTrack, parseNoteName, type SequencerSink } from '@audio/sequencer';
import { SFX_BANK } from '@audio/sfx';
import { CLASSIC_FM_PATCHES } from '@audio/tracks/classic';
import { ALL_TRACK_IDS, getTrackDef } from '@audio/tracks/registry';
import {
  isStreamTrack,
  type AudioSimEvent,
  type FmTrackDef,
  type SynthPatch,
  type TrackData,
  type WorkletInMessage,
} from '@audio/types';

export const SR = 48_000;

export function makeCore(extra: Record<string, SynthPatch> = {}): FmSynthCore {
  return new FmSynthCore(SR, { patches: { ...PATCH_BANK, ...extra }, sfx: SFX_BANK });
}

/** Render `frames` and return the left music + sfx channels concatenated per block. */
export function renderFrames(core: FmSynthCore, frames: number, bus: 'music' | 'sfx' = 'music'): Float32Array {
  const out = new Float32Array(frames);
  let pos = 0;
  while (pos < frames) {
    const n = Math.min(128, frames - pos);
    core.render(n);
    out.set((bus === 'music' ? core.musicL : core.sfxL).subarray(0, n), pos);
    pos += n;
  }
  return out;
}

export function stats(buf: Float32Array): { rms: number; peak: number; finite: boolean; zeroCrossings: number } {
  let sum = 0;
  let peak = 0;
  let finite = true;
  let zc = 0;
  for (let i = 0; i < buf.length; i++) {
    const x = buf[i] as number;
    if (!Number.isFinite(x)) finite = false;
    sum += x * x;
    peak = Math.max(peak, Math.abs(x));
    if (i > 0 && (buf[i - 1] as number) < 0 !== x < 0) zc++;
  }
  return { rms: Math.sqrt(sum / buf.length), peak, finite, zeroCrossings: zc };
}

export function renderStereo(core: FmSynthCore, frames: number): { L: Float32Array; R: Float32Array } {
  const L = new Float32Array(frames);
  const R = new Float32Array(frames);
  let pos = 0;
  while (pos < frames) {
    const n = Math.min(128, frames - pos);
    core.render(n);
    L.set(core.sfxL.subarray(0, n), pos);
    R.set(core.sfxR.subarray(0, n), pos);
    pos += n;
  }
  return { L, R };
}

export const ev = (type: AudioSimEvent['type'], extra: Partial<AudioSimEvent> = {}): AudioSimEvent => ({ type, ...extra });

/** Pitch classes used by the melodic channels (drum patches are unpitched and skipped). */
export function pitchClasses(track: TrackData): Set<number> {
  const out = new Set<number>();
  const c = compileTrack(track);
  const drumPatches = new Set(
    track.channels.flatMap((ch) => (ch.drums ? Object.values(ch.drums).map((d) => d.patch) : [])),
  );
  for (const notes of c.byStep) {
    for (const n of notes) {
      if (drumPatches.has(n.patch)) continue;
      out.add(((n.note % 12) + 12) % 12);
    }
  }
  return out;
}

export const scale = (...names: string[]): Set<number> => new Set(names.map((n) => (parseNoteName(`${n}4`) as number) % 12));

/** The 9 new multi-biome YM2612 patches (melodic + percussive). */
export const BIOME_PATCHES = [
  'horn_naval',
  'anvil_clang',
  'reed_phrygian',
  'bass_overdrive',
  'bell_arctic',
  'brass_fanfare',
  'timpani_sub',
  'lead_shred',
  'pad_shimmer',
] as const;

export interface TrackRender {
  readonly L: Float32Array;
  readonly R: Float32Array;
  readonly ons: number;
  readonly position: number;
  /** Bass-channel (ch0) note-on / note-off times, for tempo-scaling measurements. */
  readonly onTimes: number[];
  readonly offTimes: number[];
}

/** Drive the real 25 ms lookahead `Sequencer` into `FmSynthCore` and render `seconds` of music. */
export function renderThroughSequencer(track: FmTrackDef, seconds: number, tempoScale = 1): TrackRender {
  const core = makeCore(CLASSIC_FM_PATCHES);
  let now = 0;
  let ons = 0;
  const onTimes: number[] = [];
  const offTimes: number[] = [];
  const sink: SequencerSink = {
    noteOn: (channel, patch, note, velocity, pan, time) => {
      ons++;
      if (channel === 0) onTimes.push(time);
      core.handleMessage({ type: 'noteOn', time, channel, patch, note, velocity, pan });
    },
    noteOff: (channel, time) => {
      if (channel === 0) offTimes.push(time);
      core.handleMessage({ type: 'noteOff', time, channel });
    },
    pitch: (channel, note, time) => {
      core.handleMessage({ type: 'pitch', time, channel, note });
    },
    psgNoise: (att, time, divider) => {
      core.handleMessage(
        divider === undefined ? { type: 'psgNoise', time, att } : { type: 'psgNoise', time, att, divider },
      );
    },
    cancelAll: () => undefined,
  };
  const seq = new Sequencer(sink, () => now, { timers: null });
  seq.setTempoScale(tempoScale);
  seq.register(track);
  seq.play(track.id);
  const total = Math.round(seconds * SR);
  const L = new Float32Array(total);
  const R = new Float32Array(total);
  const block = Math.round(0.025 * SR);
  let pos = 0;
  while (pos < total) {
    seq.tick();
    const n = Math.min(block, total - pos);
    core.render(n);
    L.set(core.musicL.subarray(0, n), pos);
    R.set(core.musicR.subarray(0, n), pos);
    pos += n;
    now += n / SR;
  }
  return { L, R, ons, position: seq.position, onTimes, offTimes };
}

/** Full structural signature (every note: channel, patch, pitch, length, velocity) ignoring the id. */
export function trackSignature(track: FmTrackDef): string {
  if (isStreamTrack(track)) {
    return JSON.stringify([
      'stream',
      track.tickRateHz,
      track.loopStartTick,
      track.loopEndTick,
      track.patchTable,
      track.fmNotes.slice(0, 180),
      track.psgNoise?.slice(0, 60) ?? [],
    ]);
  }
  const c = compileTrack(track);
  return JSON.stringify([
    c.stepsPerBar,
    c.bpm,
    c.byStep.map((step) => step.map((n) => [n.channel, n.patch, n.note, n.steps, Math.round(n.vel * 100)])),
  ]);
}

export interface SectionRender {
  readonly name: string;
  readonly rms: number;
  readonly peak: number;
  /** Absolute mean sample across both channels. */
  readonly dc: number;
  readonly notes: number;
}

/** Render every section back-to-back (direct step scheduling) and measure each section's PCM. */
export function renderFullTrack(track: TrackData): SectionRender[] {
  const c = compileTrack(track);
  const core = makeCore();
  const spb = Math.round(c.stepDur * SR);
  const out: SectionRender[] = [];
  let offset = 0;
  for (const section of [...track.intro, ...track.loop]) {
    const steps = section.bars * c.stepsPerBar;
    let sumSq = 0;
    let sum = 0;
    let peak = 0;
    let n = 0;
    let notes = 0;
    let finite = true;
    for (let st = 0; st < steps; st++) {
      for (const note of c.byStep[offset + st] ?? []) {
        notes++;
        core.handleMessage({
          type: 'noteOn',
          time: 0,
          channel: note.channel,
          patch: note.patch,
          note: note.note,
          velocity: note.vel,
          pan: note.pan,
          duration: note.steps * c.stepDur,
        });
      }
      core.render(spb);
      for (let i = 0; i < spb; i++) {
        const l = core.musicL[i] as number;
        const r = core.musicR[i] as number;
        if (!Number.isFinite(l) || !Number.isFinite(r)) finite = false;
        sumSq += l * l + r * r;
        sum += l + r;
        peak = Math.max(peak, Math.abs(l), Math.abs(r));
        n += 2;
      }
    }
    offset += steps;
    expect(finite, `${track.id}/${section.name} finite`).toBe(true);
    out.push({ name: section.name, rms: Math.sqrt(sumSq / n), dc: Math.abs(sum / n), peak, notes });
  }
  return out;
}

export interface RecordedGainParam {
  value: number;
  setValueAtTimeCalls: [number, number][];
  linearRampCalls: [number, number][];
  setTargetAtTimeCalls: [number, number, number][];
  cancelCalls: number[];
  setValueAtTime(v: number, t: number): void;
  linearRampToValueAtTime(v: number, t: number): void;
  setTargetAtTime(v: number, t: number, tc: number): void;
  cancelScheduledValues(t: number): void;
}

export interface RecordedGainNode {
  gain: RecordedGainParam;
  disconnected: boolean;
  connect(): void;
  disconnect(): void;
}

export interface RecordedBufferSource {
  buffer: AudioBuffer | null;
  loop: boolean;
  loopStart: number;
  loopEnd: number;
  playbackRate: { value: number };
  onended: (() => void) | null;
  startArgs: [number | undefined, number | undefined][];
  stopped: boolean;
  stoppedAt: number | undefined;
  disconnected: boolean;
  connect(): void;
  disconnect(): void;
  start(when?: number, offset?: number): void;
  stop(when?: number): void;
}

export interface FakeContextOptions {
  initialState?: AudioContextState;
  audioWorklet?: { addModule?: (url: string | URL) => Promise<void> } | undefined;
  hasWorklet?: boolean;
  suspendImpl?: (ctx: { state: AudioContextState }) => Promise<void>;
  resumeImpl?: (ctx: { state: AudioContextState }) => Promise<void>;
  decodeAudioData?: (buf: ArrayBuffer) => Promise<AudioBuffer>;
  currentTime?: number;
  onSourceStart?: (source: RecordedBufferSource) => void;
}

/** One recording Web Audio graph for every engine suite: gains, sources and context transitions stay inspectable. */
export function makeFakeContext(opts: FakeContextOptions = {}) {
  const events = new EventTarget();
  const gains: RecordedGainNode[] = [];
  const sources: RecordedBufferSource[] = [];
  let suspendCalls = 0;
  let resumeCalls = 0;

  const makeGain = (): RecordedGainNode => {
    const g: RecordedGainNode = {
      gain: {
        value: 1,
        setValueAtTimeCalls: [],
        linearRampCalls: [],
        setTargetAtTimeCalls: [],
        cancelCalls: [],
        setValueAtTime(v, t) {
          this.setValueAtTimeCalls.push([v, t]);
        },
        linearRampToValueAtTime(v, t) {
          this.linearRampCalls.push([v, t]);
        },
        setTargetAtTime(v, t, tc) {
          this.setTargetAtTimeCalls.push([v, t, tc]);
          this.value = v; // no audio clock: targets land immediately
        },
        cancelScheduledValues(t) {
          this.cancelCalls.push(t);
        },
      },
      disconnected: false,
      connect() {},
      disconnect() {
        this.disconnected = true;
      },
    };
    gains.push(g);
    return g;
  };

  const comp = {
    threshold: { value: 0 },
    knee: { value: 0 },
    ratio: { value: 0 },
    attack: { value: 0 },
    release: { value: 0 },
    connect() {},
  };

  const rawCtx: {
    state: AudioContextState;
    currentTime: number;
    destination: Record<string, never>;
    addEventListener: EventTarget['addEventListener'];
    dispatchStateChange(): void;
    createDynamicsCompressor(): typeof comp;
    createGain(): RecordedGainNode;
    createBufferSource(): RecordedBufferSource;
    decodeAudioData(buf: ArrayBuffer): Promise<AudioBuffer>;
    audioWorklet?: { addModule?: (url: string | URL) => Promise<void> };
    suspend(): Promise<void>;
    resume(): Promise<void>;
    close(): Promise<void>;
  } = {
    state: opts.initialState ?? 'suspended',
    currentTime: opts.currentTime ?? 2,
    destination: {},
    addEventListener: events.addEventListener.bind(events),
    dispatchStateChange: () => {
      events.dispatchEvent(new Event('statechange'));
    },
    createDynamicsCompressor: () => comp,
    createGain: makeGain,
    createBufferSource: (): RecordedBufferSource => {
      const src: RecordedBufferSource = {
        buffer: null,
        loop: false,
        loopStart: 0,
        loopEnd: 0,
        playbackRate: { value: 1 },
        onended: null,
        startArgs: [],
        stopped: false,
        stoppedAt: undefined,
        disconnected: false,
        connect() {},
        disconnect() {
          this.disconnected = true;
        },
        start(when?: number, offset?: number) {
          this.startArgs.push([when, offset]);
          opts.onSourceStart?.(this);
        },
        stop(when?: number) {
          this.stopped = true;
          this.stoppedAt = when;
        },
      };
      sources.push(src);
      return src;
    },
    decodeAudioData:
      opts.decodeAudioData ??
      (async (buf: ArrayBuffer) =>
        ({ duration: 60, length: Math.max(1, buf.byteLength) * 48_000, numberOfChannels: 2 }) as unknown as AudioBuffer),
    ...(opts.hasWorklet === false
      ? {}
      : { audioWorklet: opts.audioWorklet ?? { addModule: async () => {} } }),
    suspend: async () => {
      suspendCalls++;
      if (opts.suspendImpl) return opts.suspendImpl(rawCtx);
      rawCtx.state = 'suspended';
    },
    resume: async () => {
      resumeCalls++;
      if (opts.resumeImpl) return opts.resumeImpl(rawCtx);
      rawCtx.state = 'running';
    },
    close: async () => {
      rawCtx.state = 'closed';
    },
  };

  return {
    ctx: rawCtx as unknown as AudioContext,
    rawCtx,
    gains,
    sources,
    get suspendCalls() {
      return suspendCalls;
    },
    get resumeCalls() {
      return resumeCalls;
    },
  };
}

/** Stub `AudioWorkletNode`; restore it with `vi.unstubAllGlobals()` in the suite's `afterEach`. */
export function stubWorkletNode(onMessage: (msg: WorkletInMessage) => void = () => undefined): void {
  vi.stubGlobal(
    'AudioWorkletNode',
    class {
      port = { postMessage: onMessage };
      connect() {}
      disconnect() {}
    },
  );
}

export async function flushMicrotasks(rounds = 8): Promise<void> {
  for (let i = 0; i < rounds; i++) await Promise.resolve();
}

/** Register every canonical track so `playMusic()` starts synchronously. Production loads tracks on demand. */
export function preloadAllTracks(engine: AudioEngine): void {
  for (const id of ALL_TRACK_IDS) engine.sequencer.register(getTrackDef(id));
}
