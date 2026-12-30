/**
 * FmSynthCore — pure-TypeScript YM2612-inspired DSP core.
 *
 * Shared verbatim between the same-origin `AudioWorkletProcessor` (`fmWorklet.ts`)
 * and headless Node unit tests. No DOM / WebAudio dependencies.
 *
 * - 4-operator phase modulation across all 8 YM2612 algorithms, per-sample.
 * - OP1 self-feedback `fb = 0..7` (π/16 … 4π) using the chip's 2-sample average history.
 * - Per-sample dB-linear ADSR (AR / D1R / SL / D2R / RR) per operator, so modulator
 *   envelopes directly drive the modulation index.
 * - SN76489 PSG: 16-bit Sega LFSR (white: taps bits 0 & 3; periodic: bit 0) with a
 *   clocked divider, square tone, and the 16-level 2 dB volume ladder.
 * - 32 voices: 0..5 FM music, 6 PSG music, 7..31 SFX with priority-based stealing
 *   (priority 10 voices are never stolen).
 * - Per-bus `tanh` soft clip with NaN/Infinity guard → output always in [-1, 1].
 */
import type {
  FmPatch,
  PsgNoiseRate,
  PsgPatch,
  SfxDef,
  SfxId,
  SfxStep,
  SynthPatch,
  WorkletInMessage,
  YmAlgorithm,
} from './types';

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

export const VOICE_COUNT = 32;
export const FM_MUSIC_CHANNELS = 6;
export const PSG_MUSIC_CHANNEL = 6;
export const MUSIC_VOICE_COUNT = 7;
export const SFX_VOICE_FIRST = 7;
export const SFX_VOICE_COUNT = VOICE_COUNT - SFX_VOICE_FIRST; // 25
export const PRIORITY_PROTECTED = 10;

/** NTSC Mega Drive PSG master clock. */
export const PSG_CLOCK = 3_579_545;
/** Full-scale modulator output → phase offset in cycles (YM2612: ±8π). */
export const FM_MOD_SCALE = 4;
/** OP1 feedback depth in cycles per FB level: 0, π/16, π/8, π/4, π/2, π, 2π, 4π. */
export const FEEDBACK_CYCLES: readonly number[] = [0, 1 / 32, 1 / 16, 1 / 8, 1 / 4, 1 / 2, 1, 2];
/** Detune ratio per DT step (~1.5 cents). */
export const DT_STEP = 0.0009;
/** Output gain per algorithm (normalises carrier count). */
export const ALG_GAIN: readonly number[] = [1, 1, 1, 1, 0.75, 0.6, 0.6, 0.5];
/** Carrier operator indices (0-based) per algorithm. */
export const ALG_CARRIERS: readonly (readonly number[])[] = [
  [3],
  [3],
  [3],
  [3],
  [1, 3],
  [1, 2, 3],
  [1, 2, 3],
  [0, 1, 2, 3],
];

const CONTROL_PERIOD = 32;
/** Generous MIDI note / transpose bound. Real pitches stay far inside it. */
const NOTE_LIMIT = 256;
const SILENCE = 1e-5;
const MUSIC_HEADROOM = 0.36;
const SFX_HEADROOM = 0.5;
/** Maximum pending timestamped events queued inside `FmSynthCore` (pre-allocated pool). */
export const MAX_QUEUED_EVENTS = 512;
/** Extra headroom trim for Classic YM2612 fallback patches (`classic_fm_*`) so 6-ch FM + PSG never saturates. */
export const CLASSIC_FM_HEADROOM = 0.72;
/** Default linear output gain for direct SN76489 PSG3 noise (`psgNoise`) in Classic fallback mode. */
export const CLASSIC_PSG_DEFAULT_GAIN = 0.3;

const SINE_SIZE = 4096;
const SINE = new Float64Array(SINE_SIZE + 1);
for (let i = 0; i <= SINE_SIZE; i++) SINE[i] = Math.sin((2 * Math.PI * i) / SINE_SIZE);

/** PSG attenuation ladder: 16 steps of 2 dB (step 15 = off). */
const PSG_VOLUME = new Float64Array(16);
for (let i = 0; i < 15; i++) PSG_VOLUME[i] = Math.pow(10, (-2 * i) / 20);
PSG_VOLUME[15] = 0;

/** Sine of `x` cycles via 4096-entry table with linear interpolation. */
export function sinCycles(x: number): number {
  if (!Number.isFinite(x)) return 0;
  const frac = x - Math.floor(x);
  const p = (frac >= 1 ? 0 : frac) * SINE_SIZE;
  const i = p | 0;
  const a = SINE[i] as number;
  return a + ((SINE[i + 1] as number) - a) * (p - i);
}

export function midiToHz(note: number): number {
  return 440 * Math.pow(2, (note - 69) / 12);
}

/** Per-sample multiplier giving a 60 dB fall over `seconds`. */
function fallCoeff(seconds: number, sampleRate: number): number {
  if (seconds <= 0) return 0;
  return Math.pow(10, -3 / (seconds * sampleRate));
}

// ---------------------------------------------------------------------------
// 16-bit Sega PSG LFSR
// ---------------------------------------------------------------------------

export const LFSR_SEED = 0x8000;

/**
 * One shift of the Sega SN76489 16-bit noise LFSR.
 * White noise feeds back bit0 XOR bit3; periodic noise feeds back bit0 only.
 * The output bit is bit 0 of the *returned* state.
 */
export function stepLfsr(state: number, periodic: boolean): number {
  const fb = periodic ? state & 1 : (state & 1) ^ ((state >> 3) & 1);
  return ((state >> 1) | (fb << 15)) & 0xffff;
}

/** Noise shift rate for an SN76489 clock divider (`PSG_CLOCK / (32 * divider)`). */
export function psgNoiseRate(divider: number): number {
  return PSG_CLOCK / (32 * Math.max(1, divider));
}

/**
 * Authentic SN76489 noise dividers in `/32` PSG-clock units (`PSG_CLOCK / (32 * divider)`):
 * - rate `0` -> divider `16` (`PSG_CLOCK / 512` ≈ 6,991.3 Hz)
 * - rate `1` -> divider `32` (`PSG_CLOCK / 1024` ≈ 3,495.6 Hz)
 * - rate `2` -> divider `64` (`PSG_CLOCK / 2048` ≈ 1,747.8 Hz)
 * - rate `3` -> Tone2 frequency, or `/512` (`16`) fallback when Tone2 is unused (0).
 */
export const SN76489_NOISE_DIVIDERS: readonly [16, 32, 64, 16] = [16, 32, 64, 16];
/** Default Classic SN76489 PSG3 noise divider (`/512` = `32 * 16`, ~6,991.3 Hz — never `/64`). */
export const CLASSIC_PSG_DEFAULT_DIVIDER = 16;

/** Decode an SN76489 noise rate (`0..3`) or control byte (`0xE0..0xE7`) to a `/32`-unit clock divider. */
export function sn76489NoiseDivider(rateOrCtrl: number, tone2Period = 0): number {
  const rate = (rateOrCtrl & 0x03) as PsgNoiseRate;
  if (rate === 3 && tone2Period > 0) return Math.max(1, tone2Period);
  return SN76489_NOISE_DIVIDERS[rate];
}

/** Decode whether an SN76489 noise control byte (`0xE0..0xE7`) selects white (`true`) vs periodic (`false`) LFSR. */
export function sn76489IsWhiteNoise(ctrl: number): boolean {
  return (ctrl & 0x04) !== 0;
}

/** Exact SN76489 LFSR shift frequency in Hz for a noise rate (`0..3`) or control byte (`0xE0..0xE7`). */
export function sn76489NoiseHz(rateOrCtrl: number, tone2Period = 0): number {
  return psgNoiseRate(sn76489NoiseDivider(rateOrCtrl, tone2Period));
}

// ---------------------------------------------------------------------------
// Voices
// ---------------------------------------------------------------------------

const ST_ATTACK = 0;
const ST_DECAY = 1;
const ST_SUSTAIN = 2;
const ST_RELEASE = 3;
const ST_OFF = 4;

class Operator {
  phase = 0;
  inc = 0;
  ratio = 1;
  env = 0;
  stage = ST_OFF;
  atkK = 1;
  decK = 0;
  slAmp = 0;
  susK = 1;
  relK = 0;
  tlAmp = 0;

  configure(spec: FmPatch['ops'][number], sr: number): void {
    this.ratio = (spec.mul <= 0 ? 0.5 : spec.mul) * (1 + spec.dt * DT_STEP);
    this.tlAmp = Math.pow(10, (-0.75 * spec.tl) / 20);
    const atkSamples = spec.attack * sr;
    this.atkK = atkSamples < 1 ? 1 : 1 - Math.pow(0.3 / 1.3, 1 / atkSamples);
    this.decK = fallCoeff(spec.decay, sr);
    this.slAmp = spec.sl >= 15 ? 0 : Math.pow(10, (-3 * spec.sl) / 20);
    this.susK = spec.sustainDecay > 0 ? fallCoeff(spec.sustainDecay, sr) : 1;
    this.relK = fallCoeff(Math.max(0.002, spec.release), sr);
  }

  keyOn(): void {
    this.phase = 0;
    if (this.atkK >= 1) {
      this.env = 1;
      this.stage = ST_DECAY;
    } else {
      this.env = 0;
      this.stage = ST_ATTACK;
    }
  }

  keyOff(): void {
    if (this.stage !== ST_OFF) this.stage = ST_RELEASE;
  }

  /** Advance the envelope one sample; returns the operator output level. */
  tick(): number {
    switch (this.stage) {
      case ST_ATTACK:
        this.env += (1.3 - this.env) * this.atkK;
        if (this.env >= 1) {
          this.env = 1;
          this.stage = ST_DECAY;
        }
        break;
      case ST_DECAY:
        this.env *= this.decK;
        if (this.env <= this.slAmp) {
          this.env = this.slAmp;
          if (this.env < SILENCE) {
            this.env = 0;
            this.stage = ST_OFF;
          } else {
            this.stage = ST_SUSTAIN;
          }
        } else if (this.slAmp === 0 && this.env < SILENCE) {
          this.env = 0;
          this.stage = ST_OFF;
        }
        break;
      case ST_SUSTAIN:
        this.env *= this.susK;
        if (this.env < SILENCE) {
          this.env = 0;
          this.stage = ST_OFF;
        }
        break;
      case ST_RELEASE:
        this.env *= this.relK;
        if (this.env < SILENCE) {
          this.env = 0;
          this.stage = ST_OFF;
        }
        break;
      default:
        return 0;
    }
    return this.env * this.tlAmp;
  }
}

/** One synth voice (FM or PSG). Fields are public for inspection by tests. */
export class Voice {
  readonly index: number;
  readonly isMusic: boolean;
  active = false;
  released = false;
  kind: 'fm' | 'psg' = 'fm';
  patchName = '';
  sfxId: SfxId | '' = '';
  priority = 0;
  /** Monotonic allocation order (lower = older). */
  startOrder = 0;
  generation = 0;
  // A stolen SFX voice starts at the previous stereo sample, even across render blocks.
  lastL = 0;
  lastR = 0;
  fadeFromL = 0;
  fadeFromR = 0;
  fadeFrames = 0;
  /** Absolute frame at which to key-off automatically (-1 = none). */
  offFrame = -1;

  // shared pitch state
  note = 60;
  gainL = 0;
  gainR = 0;
  sweepSemis = 0;
  sweepK = 1;
  vibInc = 0;
  vibPhase = 0;
  vibDepth = 0;
  vibDelay = 0;
  age = 0;
  ctrl = 0;

  // FM
  alg: YmAlgorithm = 0;
  fbScale = 0;
  fb1 = 0;
  fb2 = 0;
  readonly op1 = new Operator();
  readonly op2 = new Operator();
  readonly op3 = new Operator();
  readonly op4 = new Operator();
  readonly ops: readonly [Operator, Operator, Operator, Operator] = [this.op1, this.op2, this.op3, this.op4];

  // PSG
  psgMode: 'white' | 'periodic' | 'square' = 'white';
  psgFixedRate = 0;
  lfsr = LFSR_SEED;
  noiseAcc = 0;
  noiseStep = 0;
  noiseLevel = 0;
  sqPhase = 0;
  sqInc = 0;
  psgEnv = 0;
  psgStage = ST_OFF;
  psgAtkK = 1;
  psgDecK = 0;
  psgSusAmp = 0;
  psgRelK = 0;
  psgAmp = 0;
  psgGain = 0;
  /** True when driven directly by hardware SN76489 attenuation updates (`psgNoise`). */
  psgDirect = false;

  constructor(index: number) {
    this.index = index;
    this.isMusic = index < MUSIC_VOICE_COUNT;
  }
}

// ---------------------------------------------------------------------------
// Event queue entries
// ---------------------------------------------------------------------------

interface QueuedEvent {
  frame: number;
  seq: number;
  msg: WorkletInMessage | null;
  step: SfxStep | null;
  sfx: SfxDef | null;
  gain: number;
  pitch: number;
  pan: number;
}

export interface FmSynthCoreOptions {
  readonly patches: Readonly<Record<string, SynthPatch>>;
  readonly sfx: Readonly<Record<string, SfxDef>>;
}

// ---------------------------------------------------------------------------
// Core
// ---------------------------------------------------------------------------

function eventBefore(a: QueuedEvent, b: QueuedEvent): boolean {
  return a.frame < b.frame || (a.frame === b.frame && a.seq < b.seq);
}

/** Subtract a 5 Hz one-pole running mean independently on each bus channel. */
class DcBlocker {
  private mean = 0;

  process(sample: number, coefficient: number): number {
    if (!Number.isFinite(sample)) return 0;
    const high = sample - this.mean;
    this.mean += coefficient * high;
    if (Math.abs(this.mean) < 1e-12) this.mean = 0;
    return high;
  }

  /** Zero residual DC state only after it has decayed below -120 dBFS (`1e-6`). */
  resetIfQuiet(): void {
    if (Math.abs(this.mean) < 1e-6) this.mean = 0;
  }
}

export class FmSynthCore {
  readonly sampleRate: number;
  readonly voices: readonly Voice[];
  /** Absolute frame of the next sample to render. */
  frame = 0;

  musicL: Float32Array;
  musicR: Float32Array;
  sfxL: Float32Array;
  sfxR: Float32Array;

  private readonly patches: Record<string, SynthPatch>;
  private readonly sfxBank: Readonly<Record<string, SfxDef>>;
  /** Pre-allocated fixed-size pool; slots `0..queueSize-1` form a binary min-heap. */
  private readonly heap: QueuedEvent[];
  private queueSize = 0;
  private readonly dcCoefficient: number;
  private readonly musicDcL = new DcBlocker();
  private readonly musicDcR = new DcBlocker();
  private readonly sfxDcL = new DcBlocker();
  private readonly sfxDcR = new DcBlocker();
  private readonly stealFrames: number;
  private seq = 0;
  private allocCounter = 0;
  private musicGain = 1;
  private sfxGain = 1;
  private musicGainCur = 1;
  private sfxGainCur = 1;

  constructor(sampleRate: number, options: FmSynthCoreOptions) {
    this.sampleRate = sampleRate;
    this.dcCoefficient = 1 - Math.exp(-2 * Math.PI * 5 / sampleRate);
    this.stealFrames = Math.max(1, Math.round(sampleRate * 0.002));
    this.patches = { ...options.patches };
    this.sfxBank = options.sfx;
    this.heap = new Array<QueuedEvent>(MAX_QUEUED_EVENTS);
    for (let i = 0; i < MAX_QUEUED_EVENTS; i++) {
      this.heap[i] = { frame: 0, seq: 0, msg: null, step: null, sfx: null, gain: 0, pitch: 0, pan: 0 };
    }
    const voices: Voice[] = [];
    for (let i = 0; i < VOICE_COUNT; i++) voices.push(new Voice(i));
    this.voices = voices;
    this.musicL = new Float32Array(128);
    this.musicR = new Float32Array(128);
    this.sfxL = new Float32Array(128);
    this.sfxR = new Float32Array(128);
  }

  /** Register additional FM/PSG patches into the synth core at runtime. */
  registerPatches(patches: Readonly<Record<string, SynthPatch>>): void {
    Object.assign(this.patches, patches);
  }

  // ----- Messages --------------------------------------------------------

  handleMessage(msg: WorkletInMessage): void {
    switch (msg.type) {
      case 'batch':
        for (const m of msg.messages) this.handleMessage(m);
        return;
      case 'registerPatches':
        this.registerPatches(msg.patches);
        return;
      case 'setMix':
        this.musicGain = clampGain(msg.music);
        this.sfxGain = clampGain(msg.sfx);
        return;
      case 'allNotesOff':
        this.allNotesOff(msg.scope, msg.clearQueue);
        return;
      case 'noteOn':
      case 'noteOff':
      case 'pitch':
      case 'psgNoise':
      case 'sfxTrigger': {
        const scaled = msg.time * this.sampleRate;
        const at = Number.isFinite(scaled) ? Math.round(scaled) : this.frame;
        if (at > this.frame) {
          this.enqueueMsg(at, msg);
          return;
        }
        // Events already queued for this frame were sent first.
        this.dispatchDue();
        this.apply(msg, this.frame);
        return;
      }
    }
  }

  /** Apply every queued event due at or before the current frame, in FIFO order per frame. */
  private dispatchDue(): void {
    while (this.queueSize > 0 && (this.heap[0] as QueuedEvent).frame <= this.frame) {
      const e = this.popEvent();
      const { msg, step, sfx, gain, pitch, pan } = e;
      e.msg = null;
      e.step = null;
      e.sfx = null;
      if (msg) this.apply(msg, this.frame);
      else if (step && sfx) this.playSfxStep(sfx, step, gain, pitch, pan, this.frame);
    }
  }

  /** Number of pending (not yet due) queued events. */
  get pendingEvents(): number {
    return this.queueSize;
  }

  allNotesOff(scope: 'music' | 'sfx' | 'all', clearQueue: boolean): void {
    if (clearQueue) {
      if (scope === 'all') {
        for (let i = 0; i < this.queueSize; i++) {
          const e = this.heap[i] as QueuedEvent;
          e.msg = null;
          e.step = null;
          e.sfx = null;
        }
        this.queueSize = 0;
      } else {
        let w = 0;
        for (let r = 0; r < this.queueSize; r++) {
          const e = this.heap[r] as QueuedEvent;
          const isSfx = e.step !== null || (e.msg !== null && e.msg.type === 'sfxTrigger');
          const keep = scope === 'music' ? isSfx : !isSfx;
          if (keep) {
            if (w !== r) {
              const tmp = this.heap[w] as QueuedEvent;
              this.heap[w] = e;
              this.heap[r] = tmp;
            }
            w++;
          } else {
            e.msg = null;
            e.step = null;
            e.sfx = null;
          }
        }
        this.queueSize = w;
        for (let k = (w >> 1) - 1; k >= 0; k--) this.siftDown(k);
      }
    }
    for (const v of this.voices) {
      if (!v.active) continue;
      if (scope === 'music' && !v.isMusic) continue;
      if (scope === 'sfx' && v.isMusic) continue;
      this.fastRelease(v);
    }
  }

  /** Eviction priority for queued events when the heap is full (noteOff always wins). */
  private eventPriority(msg: WorkletInMessage | null, sfx: SfxDef | null): number {
    if (msg !== null) {
      switch (msg.type) {
        case 'noteOff':
          return 20;
        case 'psgNoise':
          return msg.att >= 15 ? 19 : 7;
        case 'noteOn':
          return 8;
        case 'pitch':
          return 5;
        case 'sfxTrigger':
          return this.sfxBank[msg.sfx]?.priority ?? 0;
        default:
          return 0;
      }
    }
    return sfx !== null ? sfx.priority : 0;
  }

  /**
   * When the fixed-size heap is full, find the lowest-priority (tie-breaking by latest frame,
   * then highest seq) non-`noteOff` slot strictly below `incomingPriority`. Returns -1 if none.
   */
  private findEvictionSlot(incomingPriority: number): number {
    let victim = -1;
    let victimPri = incomingPriority;
    let victimFrame = -Infinity;
    let victimSeq = -1;
    for (let i = 0; i < this.queueSize; i++) {
      const e = this.heap[i] as QueuedEvent;
      if (e.msg?.type === 'noteOff') continue;
      const pri = this.eventPriority(e.msg, e.sfx);
      if (pri >= incomingPriority) continue;
      if (
        pri < victimPri ||
        (pri === victimPri && (e.frame > victimFrame || (e.frame === victimFrame && e.seq > victimSeq)))
      ) {
        victim = i;
        victimPri = pri;
        victimFrame = e.frame;
        victimSeq = e.seq;
      }
    }
    return victim;
  }

  private enqueueMsg(frame: number, msg: WorkletInMessage): void {
    let idx: number;
    let replaced = false;
    if (this.queueSize >= MAX_QUEUED_EVENTS) {
      idx = this.findEvictionSlot(this.eventPriority(msg, null));
      if (idx < 0) return;
      replaced = true;
    } else {
      idx = this.queueSize++;
    }
    const e = this.heap[idx] as QueuedEvent;
    e.frame = frame;
    e.seq = this.seq++;
    e.msg = msg;
    e.step = null;
    e.sfx = null;
    e.gain = 0;
    e.pitch = 0;
    e.pan = 0;
    this.siftUp(idx);
    if (replaced) this.siftDown(idx);
  }

  private enqueueSfxStep(frame: number, sfx: SfxDef, step: SfxStep, gain: number, pitch: number, pan: number): void {
    let idx: number;
    let replaced = false;
    if (this.queueSize >= MAX_QUEUED_EVENTS) {
      idx = this.findEvictionSlot(this.eventPriority(null, sfx));
      if (idx < 0) return;
      replaced = true;
    } else {
      idx = this.queueSize++;
    }
    const e = this.heap[idx] as QueuedEvent;
    e.frame = frame;
    e.seq = this.seq++;
    e.msg = null;
    e.step = step;
    e.sfx = sfx;
    e.gain = gain;
    e.pitch = pitch;
    e.pan = pan;
    this.siftUp(idx);
    if (replaced) this.siftDown(idx);
  }

  private popEvent(): QueuedEvent {
    const h = this.heap;
    const top = h[0] as QueuedEvent;
    const last = --this.queueSize;
    if (last > 0) {
      h[0] = h[last] as QueuedEvent;
      h[last] = top;
      this.siftDown(0);
    }
    return top;
  }

  private siftUp(idx: number): void {
    const h = this.heap;
    let i = idx;
    const item = h[i] as QueuedEvent;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      const p = h[parent] as QueuedEvent;
      if (!eventBefore(item, p)) break;
      h[i] = p;
      i = parent;
    }
    h[i] = item;
  }

  private siftDown(idx: number): void {
    const h = this.heap;
    const n = this.queueSize;
    let i = idx;
    const item = h[i] as QueuedEvent;
    while (true) {
      const left = (i << 1) + 1;
      if (left >= n) break;
      let smallest = left;
      const right = left + 1;
      if (right < n && eventBefore(h[right] as QueuedEvent, h[left] as QueuedEvent)) {
        smallest = right;
      }
      const child = h[smallest] as QueuedEvent;
      if (!eventBefore(child, item)) break;
      h[i] = child;
      i = smallest;
    }
    h[i] = item;
  }

  private apply(msg: WorkletInMessage, now: number): void {
    switch (msg.type) {
      case 'noteOn': {
        if (msg.channel < 0 || msg.channel >= MUSIC_VOICE_COUNT) return;
        const patch = this.patches[msg.patch];
        if (!patch) return;
        const v = this.voices[msg.channel];
        if (!v) return;
        this.startVoice(v, patch, msg.note, msg.velocity, msg.pan ?? 0, 0, '');
        v.generation = msg.generation ?? 0;
        v.offFrame =
          msg.duration !== undefined && Number.isFinite(msg.duration)
            ? now + Math.max(1, Math.round(msg.duration * this.sampleRate))
            : -1;
        return;
      }
      case 'noteOff': {
        const v = this.voices[msg.channel];
        if (v?.active && v.isMusic && (msg.generation === undefined || msg.generation === v.generation)) {
          this.keyOff(v);
        }
        return;
      }
      case 'pitch': {
        const v = this.voices[msg.channel];
        if (v && v.active && v.isMusic) {
          v.note = finiteClamp(msg.note, -NOTE_LIMIT, NOTE_LIMIT, v.note);
          this.updatePitch(v);
        }
        return;
      }
      case 'psgNoise': {
        const ctrl = msg.ctrl;
        const periodic =
          msg.periodic !== undefined
            ? msg.periodic
            : ctrl !== undefined
              ? !sn76489IsWhiteNoise(ctrl)
              : false;
        const divider =
          msg.noiseRate !== undefined
            ? sn76489NoiseDivider(msg.noiseRate)
            : msg.divider !== undefined
              ? msg.divider
              : ctrl !== undefined
                ? sn76489NoiseDivider(ctrl)
                : CLASSIC_PSG_DEFAULT_DIVIDER;
        this.applyPsgNoise(msg.att, divider, periodic, msg.gain ?? CLASSIC_PSG_DEFAULT_GAIN, msg.pan ?? 0);
        return;
      }
      case 'sfxTrigger':
        this.triggerSfxAt(msg.sfx, now, msg.gain, msg.pitch, msg.pan);
        return;
      default:
        return;
    }
  }

  private applyPsgNoise(att: number, divider: number, periodic: boolean, gain: number, pan: number): void {
    const v = this.voices[PSG_MUSIC_CHANNEL] as Voice;
    const clampedAtt = Math.round(finiteClamp(att, 0, 15, 15));
    if (clampedAtt >= 15) {
      if (v.active) this.deactivateVoice(v);
      v.psgDirect = false;
      v.psgAmp = 0;
      v.psgEnv = 0;
      v.psgStage = ST_OFF;
      v.active = false;
      return;
    }
    const panC = finiteClamp(pan, -1, 1, 0);
    const angle = ((panC + 1) * Math.PI) / 4;
    const nextMode: 'white' | 'periodic' = periodic ? 'periodic' : 'white';
    const nextRate = psgNoiseRate(finiteClamp(divider, 1, Infinity, CLASSIC_PSG_DEFAULT_DIVIDER));
    if (!v.active || v.kind !== 'psg' || !v.psgDirect) {
      if (v.active || v.fadeFrames > 0) {
        v.fadeFromL = v.lastL;
        v.fadeFromR = v.lastR;
        v.fadeFrames = this.stealFrames;
      } else {
        v.fadeFromL = 0;
        v.fadeFromR = 0;
        v.fadeFrames = 0;
        v.lastL = 0;
        v.lastR = 0;
      }
      v.active = true;
      v.released = false;
      v.kind = 'psg';
      v.patchName = 'classic_psg_noise';
      v.sfxId = '';
      v.priority = 0;
      v.startOrder = ++this.allocCounter;
      v.offFrame = -1;
      v.age = 0;
      v.ctrl = 0;
      v.sweepSemis = 0;
      v.sweepK = 0;
      v.vibInc = 0;
      v.vibDepth = 0;
      v.lfsr = LFSR_SEED;
      v.noiseAcc = 0;
      v.noiseLevel = 0;
      v.psgDirect = true;
      v.psgStage = ST_SUSTAIN;
      v.psgRelK = Math.pow(10, (-3 * CONTROL_PERIOD) / (0.005 * this.sampleRate));
    } else if (v.psgMode !== nextMode || v.psgFixedRate !== nextRate) {
      // Authentic SN76489 control-register write resets the LFSR shift register.
      v.lfsr = LFSR_SEED;
      v.noiseAcc = 0;
      v.noiseLevel = 0;
    }
    v.psgMode = nextMode;
    v.psgFixedRate = nextRate;
    v.noiseStep = Math.min(8, v.psgFixedRate / this.sampleRate);
    v.psgAmp = PSG_VOLUME[clampedAtt] as number;
    v.psgEnv = v.psgAmp;
    v.psgGain = 1;
    const g = finiteClamp(gain, 0, 1.5, CLASSIC_PSG_DEFAULT_GAIN) * Math.SQRT2;
    v.gainL = g * Math.cos(angle);
    v.gainR = g * Math.sin(angle);
  }

  /** Expand an SFX definition into (possibly delayed) voice steps starting at `frame`. */
  private triggerSfxAt(id: SfxId, frame: number, gain: number, pitch: number, pan: number): void {
    const def = this.sfxBank[id];
    if (!def) return;
    for (const step of def.steps) {
      const at = frame + Math.round(step.at * this.sampleRate);
      if (at <= this.frame) this.playSfxStep(def, step, gain, pitch, pan, this.frame);
      else this.enqueueSfxStep(at, def, step, gain, pitch, pan);
    }
  }

  /** Immediate SFX trigger (convenience for tests / offline rendering). */
  triggerSfx(id: SfxId, gain = 1, pitch = 0, pan = 0): void {
    this.triggerSfxAt(id, this.frame, gain, pitch, pan);
  }

  /** Immediate music note-on (convenience for tests / offline rendering). */
  noteOn(channel: number, patch: string, note: number, velocity = 1, duration?: number): void {
    const msg: WorkletInMessage =
      duration === undefined
        ? { type: 'noteOn', time: 0, channel, patch, note, velocity }
        : { type: 'noteOn', time: 0, channel, patch, note, velocity, duration };
    this.apply(msg, this.frame);
  }

  noteOff(channel: number): void {
    this.apply({ type: 'noteOff', time: 0, channel }, this.frame);
  }

  /** Immediate live pitch update on an active music voice (convenience for tests). */
  setPitch(channel: number, note: number): void {
    this.apply({ type: 'pitch', time: 0, channel, note }, this.frame);
  }

  /** Immediate SN76489 PSG3 noise update on music voice 6 (convenience for tests). */
  psgNoise(att: number, divider = CLASSIC_PSG_DEFAULT_DIVIDER, periodic = false): void {
    this.apply({ type: 'psgNoise', time: 0, att, divider, periodic }, this.frame);
  }

  private playSfxStep(def: SfxDef, step: SfxStep, gain: number, pitch: number, pan: number, now: number): number {
    const patch = this.patches[step.patch];
    if (!patch) return -1;
    const idx = this.allocateSfxVoice(def.priority);
    if (idx < 0) return -1;
    const v = this.voices[idx] as Voice;
    // Preserve authored stereo spreads (step.pan !== 0); apply positional event pan only when step.pan === 0.
    const p = step.pan === 0 ? pan : step.pan;
    const note = step.note + finiteClamp(pitch, -NOTE_LIMIT, NOTE_LIMIT, 0);
    this.startVoice(v, patch, note, step.vel * finiteClamp(gain, 0, Infinity, 1), p, def.priority, def.id);
    v.offFrame = now + Math.max(1, Math.round(step.dur * this.sampleRate));
    return idx;
  }

  /**
   * Pick an SFX voice (7..31): a free voice if any, otherwise steal the lowest-priority,
   * preferably released, oldest voice whose priority ≤ `priority`. Priority-10 voices are
   * never stolen. Returns -1 when nothing may be stolen (the new SFX is dropped).
   */
  allocateSfxVoice(priority: number): number {
    for (let i = SFX_VOICE_FIRST; i < VOICE_COUNT; i++) {
      if (!(this.voices[i] as Voice).active) return i;
    }
    let best = -1;
    let bestPri = Infinity;
    let bestRel = false;
    let bestOrder = Infinity;
    for (let i = SFX_VOICE_FIRST; i < VOICE_COUNT; i++) {
      const v = this.voices[i] as Voice;
      if (v.priority >= PRIORITY_PROTECTED || v.priority > priority) continue;
      const better =
        v.priority < bestPri ||
        (v.priority === bestPri && v.released && !bestRel) ||
        (v.priority === bestPri && v.released === bestRel && v.startOrder < bestOrder);
      if (better) {
        best = i;
        bestPri = v.priority;
        bestRel = v.released;
        bestOrder = v.startOrder;
      }
    }
    return best;
  }

  // ----- Voice control ----------------------------------------------------

  private startVoice(
    v: Voice,
    patch: SynthPatch,
    note: number,
    velocity: number,
    pan: number,
    priority: number,
    sfxId: SfxId | '',
  ): void {
    const sr = this.sampleRate;
    if (v.active || v.fadeFrames > 0) {
      v.fadeFromL = v.lastL;
      v.fadeFromR = v.lastR;
      v.fadeFrames = this.stealFrames;
    } else {
      v.fadeFromL = 0;
      v.fadeFromR = 0;
      v.fadeFrames = 0;
      v.lastL = 0;
      v.lastR = 0;
    }
    v.active = true;
    v.released = false;
    v.patchName = patch.name;
    v.sfxId = sfxId;
    v.priority = priority;
    v.startOrder = ++this.allocCounter;
    v.note = finiteClamp(note, -NOTE_LIMIT, NOTE_LIMIT, 60);
    v.age = 0;
    v.ctrl = 0;
    const sweep = patch.pitchSweep;
    v.sweepSemis = sweep ? sweep.semitones : 0;
    v.sweepK = sweep && sweep.time > 0 ? Math.exp(-CONTROL_PERIOD / (sweep.time * sr)) : 0;
    const panC = finiteClamp(pan, -1, 1, 0);
    const angle = ((panC + 1) * Math.PI) / 4;
    const vel = finiteClamp(velocity, 0, 1.5, 1);

    if (patch.kind === 'fm') {
      v.kind = 'fm';
      v.alg = patch.alg;
      v.fbScale = FEEDBACK_CYCLES[patch.fb] ?? 0;
      v.fb1 = 0;
      v.fb2 = 0;
      const vib = patch.vibrato;
      v.vibInc = vib ? (vib.rate * CONTROL_PERIOD) / sr : 0;
      v.vibDepth = vib ? vib.cents / 100 : 0;
      v.vibDelay = vib ? vib.delay * sr : 0;
      v.vibPhase = 0;
      for (let k = 0; k < 4; k++) {
        const op = v.ops[k] as Operator;
        op.env = 0;
        op.configure(patch.ops[k as 0 | 1 | 2 | 3], sr);
        op.keyOn();
      }
      const classicTrim = v.isMusic && patch.name.startsWith('classic_fm_') ? CLASSIC_FM_HEADROOM : 1;
      const g = vel * patch.gain * classicTrim * (ALG_GAIN[patch.alg] ?? 1) * Math.SQRT2;
      v.gainL = g * Math.cos(angle);
      v.gainR = g * Math.sin(angle);
    } else {
      this.startPsg(v, patch, vel, angle);
    }
    this.updatePitch(v);
  }

  private startPsg(v: Voice, patch: PsgPatch, vel: number, angle: number): void {
    const sr = this.sampleRate;
    v.kind = 'psg';
    v.psgMode = patch.mode;
    v.psgFixedRate = patch.divider !== undefined ? psgNoiseRate(patch.divider) : 0;
    v.lfsr = LFSR_SEED;
    v.noiseAcc = 0;
    v.noiseLevel = 0;
    v.sqPhase = 0;
    v.vibInc = 0;
    v.vibDepth = 0;
    const atkBlocks = (patch.attack * sr) / CONTROL_PERIOD;
    v.psgAtkK = atkBlocks < 1 ? 1 : 1 / atkBlocks;
    v.psgDecK = patch.decay > 0 ? Math.pow(10, (-3 * CONTROL_PERIOD) / (patch.decay * sr)) : 0;
    v.psgSusAmp = patch.sustain >= 15 ? 0 : Math.pow(10, (-2 * patch.sustain) / 20);
    v.psgRelK = Math.pow(10, (-3 * CONTROL_PERIOD) / (Math.max(0.002, patch.release) * sr));
    v.psgEnv = v.psgAtkK >= 1 ? 1 : 0;
    v.psgStage = v.psgAtkK >= 1 ? ST_DECAY : ST_ATTACK;
    v.psgAmp = 0;
    v.psgGain = 1;
    v.psgDirect = false;
    const g = vel * patch.gain * Math.SQRT2;
    v.gainL = g * Math.cos(angle);
    v.gainR = g * Math.sin(angle);
  }

  private keyOff(v: Voice): void {
    v.released = true;
    v.offFrame = -1;
    if (v.kind === 'fm') {
      v.op1.keyOff();
      v.op2.keyOff();
      v.op3.keyOff();
      v.op4.keyOff();
    } else if (v.psgStage !== ST_OFF) {
      v.psgDirect = false;
      v.psgStage = ST_RELEASE;
    }
  }

  /** ~5 ms release used by allNotesOff (click-free hard stop). */
  private fastRelease(v: Voice): void {
    this.keyOff(v);
    const k = fallCoeff(0.005, this.sampleRate);
    for (const op of v.ops) op.relK = Math.min(op.relK, k);
    v.psgRelK = Math.min(v.psgRelK, Math.pow(10, (-3 * CONTROL_PERIOD) / (0.005 * this.sampleRate)));
  }

  /** Deactivate a voice and either arm a 2 ms tail fade-out or clear residual fade state. */
  private deactivateVoice(v: Voice): void {
    v.active = false;
    if (Math.abs(v.lastL) > 1e-4 || Math.abs(v.lastR) > 1e-4) {
      v.fadeFromL = v.lastL;
      v.fadeFromR = v.lastR;
      v.fadeFrames = this.stealFrames;
    } else {
      v.fadeFrames = 0;
      v.lastL = 0;
      v.lastR = 0;
    }
  }

  /** Control-rate update: pitch sweep, vibrato, PSG envelope, voice end detection. */
  private control(v: Voice): void {
    v.age += CONTROL_PERIOD;
    if (v.sweepSemis !== 0) {
      v.sweepSemis *= v.sweepK;
      if (Math.abs(v.sweepSemis) < 0.01) v.sweepSemis = 0;
      this.updatePitch(v);
    } else if (v.vibDepth > 0 && v.age > v.vibDelay) {
      this.updatePitch(v);
    }

    if (v.kind === 'fm') {
      const carriers = ALG_CARRIERS[v.alg] as readonly number[];
      let alive = false;
      for (const c of carriers) {
        const op = v.ops[c] as Operator;
        if (op.stage === ST_ATTACK || op.env * op.tlAmp > SILENCE) {
          alive = true;
          break;
        }
      }
      if (!alive) this.deactivateVoice(v);
      return;
    }

    // Direct SN76489 hardware attenuation mode (Classic OST PSG3 drums): hold level until next update.
    if (v.psgDirect) {
      if (v.psgAmp <= 0) this.deactivateVoice(v);
      return;
    }

    // PSG envelope (control rate, quantised to the 2 dB SN76489 ladder)
    switch (v.psgStage) {
      case ST_ATTACK:
        v.psgEnv += v.psgAtkK;
        if (v.psgEnv >= 1) {
          v.psgEnv = 1;
          v.psgStage = ST_DECAY;
        }
        break;
      case ST_DECAY:
        v.psgEnv *= v.psgDecK;
        if (v.psgEnv <= v.psgSusAmp) {
          v.psgEnv = v.psgSusAmp;
          v.psgStage = ST_SUSTAIN;
        }
        break;
      case ST_RELEASE:
        v.psgEnv *= v.psgRelK;
        break;
      default:
        break;
    }
    if (v.psgEnv <= 0) {
      v.psgAmp = 0;
    } else {
      const steps = Math.round((-20 * Math.log10(v.psgEnv)) / 2);
      v.psgAmp = steps >= 15 ? 0 : (PSG_VOLUME[Math.max(0, steps)] as number);
    }
    if (v.psgAmp === 0 && v.psgStage !== ST_ATTACK) this.deactivateVoice(v);
  }

  private updatePitch(v: Voice): void {
    let semis = v.note + v.sweepSemis;
    if (v.vibDepth > 0 && v.age > v.vibDelay) {
      v.vibPhase += v.vibInc;
      if (v.vibPhase >= 1) v.vibPhase -= 1;
      const fade = Math.min(1, (v.age - v.vibDelay) / (0.15 * this.sampleRate));
      semis += sinCycles(v.vibPhase) * v.vibDepth * fade;
    }
    const hz = midiToHz(semis);
    const sr = this.sampleRate;
    if (v.kind === 'fm') {
      for (const op of v.ops) op.inc = Math.min(0.49, (hz * op.ratio) / sr);
    } else if (v.psgMode === 'square') {
      v.sqInc = Math.min(0.49, hz / sr);
    } else {
      const rate = v.psgFixedRate > 0 ? v.psgFixedRate * Math.pow(2, v.sweepSemis / 12) : hz * 16;
      v.noiseStep = Math.min(8, rate / sr);
    }
  }

  // ----- Rendering ---------------------------------------------------------

  private ensureBuffers(n: number): void {
    if (this.musicL.length >= n) return;
    this.musicL = new Float32Array(n);
    this.musicR = new Float32Array(n);
    this.sfxL = new Float32Array(n);
    this.sfxR = new Float32Array(n);
  }

  /**
   * Render `n` frames into `musicL/musicR/sfxL/sfxR` (indices `0..n-1`).
   * `startFrame` (optional) syncs to the host clock (worklet `currentFrame`).
   */
  render(n: number, startFrame?: number): void {
    this.ensureBuffers(n);
    if (startFrame !== undefined) this.frame = startFrame;
    const mL = this.musicL;
    const mR = this.musicR;
    const sL = this.sfxL;
    const sR = this.sfxR;
    mL.fill(0, 0, n);
    mR.fill(0, 0, n);
    sL.fill(0, 0, n);
    sR.fill(0, 0, n);

    let musicActive = false;
    let sfxActive = false;
    const base = this.frame;
    let i = 0;
    while (i < n) {
      // Dispatch every event due at or before this sample (sample-accurate).
      this.frame = base + i;
      this.dispatchDue();
      let end = n;
      if (this.queueSize > 0) {
        const next = (this.heap[0] as QueuedEvent).frame - base;
        if (next < end) end = next;
      }
      if (end <= i) end = i + 1;
      for (const v of this.voices) {
        if (v.active) {
          if (v.isMusic) {
            musicActive = true;
            this.renderVoice(v, mL, mR, i, end, base);
          } else {
            sfxActive = true;
            this.renderVoice(v, sL, sR, i, end, base);
          }
        } else if (v.fadeFrames > 0) {
          if (v.isMusic) {
            musicActive = true;
            this.renderFadeOut(v, mL, mR, i, end);
          } else {
            sfxActive = true;
            this.renderFadeOut(v, sL, sR, i, end);
          }
        }
      }
      i = end;
    }
    this.frame = base + n;

    // Let residual DC offset decay naturally on idle blocks; zero only once below -120 dBFS.
    if (!musicActive) {
      this.musicDcL.resetIfQuiet();
      this.musicDcR.resetIfQuiet();
    }
    if (!sfxActive) {
      this.sfxDcL.resetIfQuiet();
      this.sfxDcR.resetIfQuiet();
    }
    // Filter before the gain ramp so a muted bus cannot leak a filter tail.
    const mg0 = this.musicGainCur;
    const sg0 = this.sfxGainCur;
    const mgD = (this.musicGain - mg0) / n;
    const sgD = (this.sfxGain - sg0) / n;
    for (let j = 0; j < n; j++) {
      const mg = (mg0 + mgD * j) * MUSIC_HEADROOM;
      const sg = (sg0 + sgD * j) * SFX_HEADROOM;
      mL[j] = softClip(this.musicDcL.process(mL[j] as number, this.dcCoefficient) * mg);
      mR[j] = softClip(this.musicDcR.process(mR[j] as number, this.dcCoefficient) * mg);
      sL[j] = softClip(this.sfxDcL.process(sL[j] as number, this.dcCoefficient) * sg);
      sR[j] = softClip(this.sfxDcR.process(sR[j] as number, this.dcCoefficient) * sg);
    }
    this.musicGainCur = this.musicGain;
    this.sfxGainCur = this.sfxGain;
  }

  private renderVoice(v: Voice, outL: Float32Array, outR: Float32Array, from: number, to: number, base: number): void {
    if (v.kind === 'fm') this.renderFm(v, outL, outR, from, to, base);
    else this.renderPsg(v, outL, outR, from, to, base);
  }

  private renderFadeOut(v: Voice, outL: Float32Array, outR: Float32Array, from: number, to: number): void {
    for (let i = from; i < to && v.fadeFrames > 0; i++) {
      const old = --v.fadeFrames / this.stealFrames;
      const left = v.fadeFromL * old;
      const right = v.fadeFromR * old;
      v.lastL = left;
      v.lastR = right;
      outL[i] = (outL[i] as number) + left;
      outR[i] = (outR[i] as number) + right;
    }
  }

  private mixSample(v: Voice, outL: Float32Array, outR: Float32Array, i: number, sample: number): void {
    let left = sample * v.gainL;
    let right = sample * v.gainR;
    if (v.fadeFrames > 0) {
      // Crossfade the held stereo sample into the new attack over 2 ms.
      const old = --v.fadeFrames / this.stealFrames;
      left += (v.fadeFromL - left) * old;
      right += (v.fadeFromR - right) * old;
    }
    v.lastL = left;
    v.lastR = right;
    outL[i] = (outL[i] as number) + left;
    outR[i] = (outR[i] as number) + right;
  }

  private renderFm(v: Voice, outL: Float32Array, outR: Float32Array, from: number, to: number, base: number): void {
    const o1 = v.op1;
    const o2 = v.op2;
    const o3 = v.op3;
    const o4 = v.op4;
    const M = FM_MOD_SCALE;
    const alg = v.alg;
    let fb1 = v.fb1;
    let fb2 = v.fb2;
    for (let i = from; i < to; i++) {
      if (v.ctrl <= 0) {
        v.ctrl = CONTROL_PERIOD;
        this.control(v);
        if (!v.active) {
          if (v.fadeFrames > 0) this.renderFadeOut(v, outL, outR, i, to);
          break;
        }
      }
      v.ctrl--;
      if (v.offFrame >= 0 && base + i >= v.offFrame) this.keyOff(v);

      const e1 = o1.tick();
      const e2 = o2.tick();
      const e3 = o3.tick();
      const e4 = o4.tick();
      o1.phase += o1.inc;
      if (o1.phase >= 1) o1.phase -= 1;
      o2.phase += o2.inc;
      if (o2.phase >= 1) o2.phase -= 1;
      o3.phase += o3.inc;
      if (o3.phase >= 1) o3.phase -= 1;
      o4.phase += o4.inc;
      if (o4.phase >= 1) o4.phase -= 1;

      // OP1 with genuine 2-sample-average self-feedback.
      const s1 = sinCycles(o1.phase + (fb1 + fb2) * 0.5 * v.fbScale) * e1;
      fb2 = fb1;
      fb1 = s1;

      let out: number;
      switch (alg) {
        case 0: {
          // 1 → 2 → 3 → 4
          const s2 = sinCycles(o2.phase + M * s1) * e2;
          const s3 = sinCycles(o3.phase + M * s2) * e3;
          out = sinCycles(o4.phase + M * s3) * e4;
          break;
        }
        case 1: {
          // (1 + 2) → 3 → 4
          const s2 = sinCycles(o2.phase) * e2;
          const s3 = sinCycles(o3.phase + M * (s1 + s2)) * e3;
          out = sinCycles(o4.phase + M * s3) * e4;
          break;
        }
        case 2: {
          // (1 + (2 → 3)) → 4
          const s2 = sinCycles(o2.phase) * e2;
          const s3 = sinCycles(o3.phase + M * s2) * e3;
          out = sinCycles(o4.phase + M * (s1 + s3)) * e4;
          break;
        }
        case 3: {
          // ((1 → 2) + 3) → 4
          const s2 = sinCycles(o2.phase + M * s1) * e2;
          const s3 = sinCycles(o3.phase) * e3;
          out = sinCycles(o4.phase + M * (s2 + s3)) * e4;
          break;
        }
        case 4: {
          // (1 → 2) + (3 → 4)
          const s2 = sinCycles(o2.phase + M * s1) * e2;
          const s3 = sinCycles(o3.phase) * e3;
          out = s2 + sinCycles(o4.phase + M * s3) * e4;
          break;
        }
        case 5: {
          // 1 → (2, 3, 4)
          const m = M * s1;
          out =
            sinCycles(o2.phase + m) * e2 + sinCycles(o3.phase + m) * e3 + sinCycles(o4.phase + m) * e4;
          break;
        }
        case 6: {
          // (1 → 2) + 3 + 4
          out = sinCycles(o2.phase + M * s1) * e2 + sinCycles(o3.phase) * e3 + sinCycles(o4.phase) * e4;
          break;
        }
        default: {
          // 1 + 2 + 3 + 4
          out = s1 + sinCycles(o2.phase) * e2 + sinCycles(o3.phase) * e3 + sinCycles(o4.phase) * e4;
          break;
        }
      }
      this.mixSample(v, outL, outR, i, out);
    }
    v.fb1 = fb1;
    v.fb2 = fb2;
  }

  private renderPsg(v: Voice, outL: Float32Array, outR: Float32Array, from: number, to: number, base: number): void {
    const periodic = v.psgMode === 'periodic';
    const square = v.psgMode === 'square';
    for (let i = from; i < to; i++) {
      if (v.ctrl <= 0) {
        v.ctrl = CONTROL_PERIOD;
        this.control(v);
        if (!v.active) {
          if (v.fadeFrames > 0) this.renderFadeOut(v, outL, outR, i, to);
          break;
        }
      }
      v.ctrl--;
      if (v.offFrame >= 0 && base + i >= v.offFrame) this.keyOff(v);

      let s: number;
      if (square) {
        v.sqPhase += v.sqInc;
        if (v.sqPhase >= 1) v.sqPhase -= 1;
        s = v.sqPhase < 0.5 ? 1 : -1;
      } else {
        v.noiseAcc += v.noiseStep;
        let sum = 0;
        let cnt = 0;
        while (v.noiseAcc >= 1) {
          v.noiseAcc -= 1;
          v.lfsr = stepLfsr(v.lfsr, periodic);
          sum += v.lfsr & 1;
          cnt++;
        }
        if (cnt > 0) v.noiseLevel = sum / cnt;
        // Remove DC: white noise is 50% duty, periodic noise 1/16 duty.
        s = periodic ? (v.noiseLevel - 0.0625) * 2 : v.noiseLevel * 2 - 1;
      }
      const out = s * v.psgAmp;
      this.mixSample(v, outL, outR, i, out);
    }
  }
}

function clampGain(g: number): number {
  return finiteClamp(g, 0, 2, 1);
}

/**
 * Clamp `x` to `[lo, hi]`, or return `fallback` for NaN and ±Infinity. One non-finite voice
 * parameter would otherwise poison the shared bus and mute every other voice on it.
 */
export function finiteClamp(x: number, lo: number, hi: number, fallback: number): number {
  return Number.isFinite(x) ? Math.max(lo, Math.min(hi, x)) : fallback;
}

/** tanh soft clip with NaN / ±Infinity guard. Output always in [-1, 1]. */
export function softClip(x: number): number {
  if (x - x !== 0) return 0; // NaN or ±Infinity
  return Math.tanh(x);
}
