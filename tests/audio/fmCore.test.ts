import { describe, expect, it, vi } from 'vitest';
import {
  FmSynthCore,
  LFSR_SEED,
  MAX_QUEUED_EVENTS,
  MUSIC_VOICE_COUNT,
  PRIORITY_PROTECTED,
  PSG_CLOCK,
  SFX_VOICE_COUNT,
  SFX_VOICE_FIRST,
  VOICE_COUNT,
  psgNoiseRate,
  sinCycles,
  softClip,
  stepLfsr,
} from '@audio/fmCore';
import { PATCH_BANK } from '@audio/patches';
import { MAX_PROCS_PER_WINDOW, PROC_WINDOW_S, SFX_BANK } from '@audio/sfx';
import type { FmFeedback, FmOperatorSpec, FmPatch, WorkletInMessage, YmAlgorithm } from '@audio/types';
import { SR, makeCore, renderFrames, stats } from './harness';

const sustainOp = (mul: number, tl: number): FmOperatorSpec => ({
  mul,
  dt: 0,
  tl,
  attack: 0,
  decay: 1,
  sl: 2,
  sustainDecay: 0,
  release: 0.05,
});

function testPatch(alg: YmAlgorithm, fb: FmFeedback): FmPatch {
  return {
    kind: 'fm',
    name: `t_${alg}_${fb}`,
    alg,
    fb,
    ops: [sustainOp(1, 20), sustainOp(2, 24), sustainOp(1, 26), sustainOp(1, 0)],
    gain: 1,
  };
}

describe('FmSynthCore — 4-op YM2612 FM', () => {
  it('all 8 algorithms × fb 0..7 produce finite, bounded, non-silent waveforms', () => {
    for (let alg = 0; alg < 8; alg++) {
      for (let fb = 0; fb < 8; fb++) {
        const patch = testPatch(alg as YmAlgorithm, fb as FmFeedback);
        const core = makeCore({ [patch.name]: patch });
        core.noteOn(0, patch.name, 57, 1);
        const buf = renderFrames(core, 4096);
        const s = stats(buf);
        expect(s.finite, `alg ${alg} fb ${fb} finite`).toBe(true);
        expect(s.peak, `alg ${alg} fb ${fb} bounded`).toBeLessThanOrEqual(1);
        expect(s.rms, `alg ${alg} fb ${fb} audible`).toBeGreaterThan(0.01);
      }
    }
  });

  it('OP1 self-feedback genuinely brightens the tone (fb 7 ≫ fb 0 in zero crossings)', () => {
    const solo = (fb: FmFeedback): FmPatch => ({
      kind: 'fm',
      name: `solo_${fb}`,
      alg: 7,
      fb,
      ops: [sustainOp(1, 0), sustainOp(1, 127), sustainOp(1, 127), sustainOp(1, 127)],
      gain: 1,
    });
    const zc = (fb: FmFeedback): number => {
      const p = solo(fb);
      const core = makeCore({ [p.name]: p });
      core.noteOn(0, p.name, 57, 1);
      return stats(renderFrames(core, 4800)).zeroCrossings;
    };
    const pure = zc(0);
    // A pure 220 Hz sine crosses zero ~2 × 220 × 0.1 s = 44 times.
    expect(pure).toBeGreaterThan(40);
    expect(pure).toBeLessThan(50);
    expect(zc(7)).toBeGreaterThan(pure * 3);
  });

  it('modulator envelopes drive the modulation index (slap bass gets darker as it decays)', () => {
    const core = makeCore();
    core.noteOn(0, 'bass_slap', 45, 1);
    const buf = renderFrames(core, 24_000);
    const early = stats(buf.subarray(0, 2400)).zeroCrossings;
    const late = stats(buf.subarray(19_200, 21_600)).zeroCrossings;
    expect(early).toBeGreaterThan(late);
  });

  it('noteOn is sample-accurate: first non-zero sample lands exactly on the timestamped frame', () => {
    const core = makeCore();
    const at = 1000;
    core.handleMessage({ type: 'noteOn', time: at / SR, channel: 0, patch: 'brass_harmony', note: 69, velocity: 1 });
    const buf = renderFrames(core, 2048);
    let first = -1;
    for (let i = 0; i < buf.length; i++) {
      if (buf[i] !== 0) {
        first = i;
        break;
      }
    }
    expect(first).toBeGreaterThanOrEqual(at);
    expect(first).toBeLessThanOrEqual(at + 1);
  });

  it('rejects a sustained DC input across blocks without bleeding into the other bus', () => {
    const core = makeCore({
      constant: { kind: 'psg', name: 'constant', mode: 'square', attack: 0, decay: 0, sustain: 0, release: 0.01, gain: 1 },
    });
    // Sub-Hz square stays on its positive plateau throughout this render.
    core.noteOn(6, 'constant', -120);
    const signal = renderFrames(core, SR / 2);
    expect(signal[0]).toBeGreaterThan(0.3);
    expect(stats(signal.subarray(-128)).peak).toBeLessThan(1e-6);
    expect(stats(core.sfxL).peak).toBe(0);
  });

  it('tanh soft clip guard: never NaN/Infinity, always within [-1, 1]', () => {
    expect(softClip(Number.NaN)).toBe(0);
    expect(softClip(Number.POSITIVE_INFINITY)).toBe(0);
    expect(softClip(Number.NEGATIVE_INFINITY)).toBe(0);
    expect(softClip(1e9)).toBeLessThanOrEqual(1);
    expect(softClip(-1e9)).toBeGreaterThanOrEqual(-1);

    const core = makeCore();
    core.handleMessage({ type: 'setMix', music: 2, sfx: 2 });
    for (let i = 0; i < 6; i++) core.triggerSfx('boss_defeat_chain', 1.5);
    for (let i = 0; i < 10; i++) core.triggerSfx('bomb_detonate', 1.5);
    const s = stats(renderFrames(core, 48_000, 'sfx'));
    expect(s.finite).toBe(true);
    expect(s.peak).toBeLessThanOrEqual(1);
    expect(s.rms).toBeGreaterThan(0.05);
  });

  it('allNotesOff(clearQueue) drops not-yet-due events so nothing bursts later', () => {
    const core = makeCore();
    for (let k = 1; k <= 8; k++) {
      core.handleMessage({ type: 'noteOn', time: k * 0.01, channel: 1, patch: 'lead_heroic', note: 74, velocity: 1 });
    }
    core.handleMessage({ type: 'sfxTrigger', time: 0.05, sfx: 'shield_ready', gain: 1, pitch: 0, pan: 0 });
    expect(core.pendingEvents).toBe(9);
    core.handleMessage({ type: 'allNotesOff', scope: 'all', clearQueue: true });
    expect(core.pendingEvents).toBe(0);
    const s = stats(renderFrames(core, 9600));
    expect(s.peak).toBe(0);
  });
});

it('copies worklet outputs without subarray views, including shorter blocks and a shared stereo bus', async () => {
  type Processor = {
    port: { onmessage(event: { data: WorkletInMessage }): void };
    process(inputs: Float32Array[][], outputs: Float32Array[][]): boolean;
  };
  const register = vi.fn<(_name: string, _ctor: new () => Processor) => void>();
  vi.stubGlobal('AudioWorkletProcessor', class { port = {}; });
  vi.stubGlobal('sampleRate', SR);
  vi.stubGlobal('currentFrame', 0);
  vi.stubGlobal('registerProcessor', register);
  try {
    await import('@audio/fmWorklet');
    const Processor = register.mock.calls[0]![1];
    const processor = new Processor();
    const reference = makeCore();
    const data: WorkletInMessage = { type: 'batch', messages: [
      { type: 'noteOn', time: 0, channel: 0, patch: 'bass_slap', note: 45, velocity: 1 },
      { type: 'sfxTrigger', time: 0, sfx: 'ui_nav', gain: 1, pitch: 0, pan: 0 },
    ] };
    processor.port.onmessage({ data });
    reference.handleMessage(data);
    for (const n of [128, 256, 64]) {
      vi.stubGlobal('currentFrame', reference.frame);
      const stereo = () => [new Float32Array(n), new Float32Array(n)];
      const outputs = n === 64 ? [stereo()] : [stereo(), stereo()];
      const views = vi.spyOn(Float32Array.prototype, 'subarray');
      try {
        expect(processor.process([], outputs)).toBe(true);
        expect(views).not.toHaveBeenCalled();
      } finally {
        views.mockRestore();
      }
      reference.render(n);
      for (const [channel, music, sfx] of [[0, reference.musicL, reference.sfxL], [1, reference.musicR, reference.sfxR]] as const) {
        const expected = music.slice(0, n);
        if (outputs[1]) expect(outputs[1][channel]).toEqual(sfx.slice(0, n));
        else for (let i = 0; i < n; i++) expected[i] = expected[i]! + sfx[i]!;
        expect(outputs[0]![channel]).toEqual(expected);
      }
    }
  } finally {
    vi.unstubAllGlobals();
  }
});

describe('SN76489 PSG — 16-bit Sega LFSR', () => {
  it('white noise (taps bits 0 & 3) is deterministic with the authentic 57,337-step period', () => {
    const seq = (): number[] => {
      const out: number[] = [];
      let s = LFSR_SEED;
      for (let i = 0; i < 64; i++) {
        s = stepLfsr(s, false);
        out.push(s & 1);
      }
      return out;
    };
    expect(seq()).toEqual(seq());
    let s = LFSR_SEED;
    let period = 0;
    do {
      s = stepLfsr(s, false);
      period++;
    } while (s !== LFSR_SEED && period < 70_000);
    expect(period).toBe(57_337);
    // Roughly balanced bitstream.
    let ones = 0;
    for (let i = 0; i < 57_337; i++) {
      s = stepLfsr(s, false);
      ones += s & 1;
    }
    expect(ones / 57_337).toBeGreaterThan(0.45);
    expect(ones / 57_337).toBeLessThan(0.55);
  });

  it('periodic (metallic) noise has a 16-step period with a single set bit', () => {
    let s = LFSR_SEED;
    const bits: number[] = [];
    for (let i = 0; i < 32; i++) {
      s = stepLfsr(s, true);
      bits.push(s & 1);
    }
    expect(bits.slice(0, 16)).toEqual(bits.slice(16));
    expect(bits.slice(0, 16).reduce((a, b) => a + b, 0)).toBe(1);
  });

  it('clocked divider maps to the 3.579545 MHz PSG clock', () => {
    expect(psgNoiseRate(1)).toBeCloseTo(PSG_CLOCK / 32, 6);
    expect(psgNoiseRate(16)).toBeCloseTo(PSG_CLOCK / 512, 6);
  });

  it('rendered PSG noise is bit-identical across runs (deterministic)', () => {
    const run = (): Float32Array => {
      const core = makeCore();
      core.noteOn(6, 'psg_snare_snap', 60, 1);
      return renderFrames(core, 4096);
    };
    const a = run();
    const b = run();
    expect(stats(a).rms).toBeGreaterThan(0.01);
    expect(Array.from(a)).toEqual(Array.from(b));
  });
});

describe('32-voice pool — priority stealing', () => {
  it('has 6 FM + 1 PSG music channels and 25 SFX voices', () => {
    const core = makeCore();
    expect(core.voices).toHaveLength(VOICE_COUNT);
    expect(VOICE_COUNT).toBe(32);
    expect(MUSIC_VOICE_COUNT).toBe(7);
    expect(SFX_VOICE_FIRST).toBe(7);
    expect(SFX_VOICE_COUNT).toBe(25);
  });

  it('SFX never steal music channels', () => {
    const core = makeCore();
    for (let ch = 0; ch < MUSIC_VOICE_COUNT; ch++) core.noteOn(ch, ch === 6 ? 'psg_hat_open' : 'brass_harmony', 60);
    for (let i = 0; i < 40; i++) core.triggerSfx('explode_large');
    for (let ch = 0; ch < MUSIC_VOICE_COUNT; ch++) {
      expect(core.voices[ch]?.active).toBe(true);
      expect(core.voices[ch]?.sfxId).toBe('');
    }
  });

  it('steals the oldest lowest-priority voice when all 25 SFX voices are busy', () => {
    const core = makeCore();
    for (let i = 0; i < SFX_VOICE_COUNT; i++) core.triggerSfx('graze');
    const sfxVoices = core.voices.slice(SFX_VOICE_FIRST);
    expect(sfxVoices.every((v) => v.active && v.sfxId === 'graze')).toBe(true);
    const oldest = sfxVoices.reduce((a, b) => (a.startOrder < b.startOrder ? a : b));
    const oldestOrder = oldest.startOrder;
    core.triggerSfx('hit_core');
    expect(oldest.sfxId).toBe('hit_core');
    expect(oldest.startOrder).toBeGreaterThan(oldestOrder);
    // Next graze steals the (new) oldest graze, never the newer hit.
    core.triggerSfx('graze');
    expect(oldest.sfxId).toBe('hit_core');
  });

  it('ramps a stolen voice across block boundaries without a sharp stereo jump', () => {
    const core = makeCore();
    core.triggerSfx('ui_nav', 1, 0, -1);
    for (let i = 1; i < SFX_VOICE_COUNT; i++) core.triggerSfx('ui_nav', 0);
    core.render(32);
    const left = core.sfxL[31]!;
    expect(Math.abs(left)).toBeGreaterThan(0.05);
    core.triggerSfx('ui_nav', 1, 0, 1);
    core.render(1);
    expect(Math.abs(core.sfxL[0]! - left)).toBeLessThan(0.005);
    expect(Math.abs(core.sfxR[0]!)).toBeLessThan(0.005);
    core.render(96);
    expect(Math.abs(core.sfxR[95]!)).toBeGreaterThan(0.05);
    expect(Math.abs(core.sfxL[95]!)).toBeLessThan(0.01);
  });

  it('NEVER steals priority-10 shield_shatter voices', () => {
    const core = makeCore();
    core.triggerSfx('shield_shatter'); // oldest voices in the pool
    const shatter = core.voices.filter((v) => v.sfxId === 'shield_shatter');
    expect(shatter.length).toBeGreaterThan(0);
    expect(shatter.every((v) => v.priority === PRIORITY_PROTECTED)).toBe(true);
    const orders = shatter.map((v) => v.startOrder);
    for (let i = 0; i < 200; i++) {
      core.triggerSfx(i % 2 === 0 ? 'graze' : 'shot_spread');
      core.triggerSfx('explode_small');
    }
    expect(shatter.map((v) => v.sfxId)).toEqual(shatter.map(() => 'shield_shatter'));
    expect(shatter.map((v) => v.startOrder)).toEqual(orders);
  });

  it('drops lower-priority SFX when every SFX voice is protected or higher priority', () => {
    const core = makeCore();
    while (core.voices.slice(SFX_VOICE_FIRST).some((v) => !v.active)) core.triggerSfx('boss_defeat_chain');
    // Delayed chain steps are queued; voices now all priority 10.
    expect(core.allocateSfxVoice(1)).toBe(-1);
    expect(core.allocateSfxVoice(9)).toBe(-1);
    expect(core.allocateSfxVoice(10)).toBe(-1);

    const core2 = makeCore();
    for (let i = 0; i < SFX_VOICE_COUNT; i++) core2.triggerSfx('pickup_generic'); // priority 4
    expect(core2.allocateSfxVoice(1)).toBe(-1); // graze may not steal a pickup
    expect(core2.allocateSfxVoice(5)).toBeGreaterThanOrEqual(SFX_VOICE_FIRST);
  });

  it('voices free themselves after their release tail', () => {
    const core = makeCore();
    core.triggerSfx('graze');
    expect(core.voices.some((v) => v.sfxId === 'graze' && v.active)).toBe(true);
    renderFrames(core, SR / 4, 'sfx');
    expect(core.voices.slice(SFX_VOICE_FIRST).every((v) => !v.active)).toBe(true);
  });

  it('sustained weapon fire never steals music channels or priority-10 voices from the 32-voice pool', () => {
    expect(VOICE_COUNT).toBe(32);
    expect(SFX_VOICE_COUNT).toBe(25);
    expect(PRIORITY_PROTECTED).toBe(10);
    expect(MAX_PROCS_PER_WINDOW).toBe(2);
    expect(PROC_WINDOW_S).toBe(0.1);

    // New weapon shots never steal music channels (0..6) or priority-10 protected voices.
    const core = makeCore();
    for (let ch = 0; ch < MUSIC_VOICE_COUNT; ch++) core.noteOn(ch, ch === 6 ? 'psg_hat_open' : 'brass_harmony', 60);
    core.triggerSfx('shield_shatter');
    const protectedOrders = core.voices.filter((v) => v.sfxId === 'shield_shatter').map((v) => v.startOrder);
    for (let i = 0; i < 120; i++) {
      core.triggerSfx(i % 3 === 0 ? 'shot_seeker_max' : i % 3 === 1 ? 'shot_flamer_hi' : 'shot_flamer_max');
    }
    for (let ch = 0; ch < MUSIC_VOICE_COUNT; ch++) {
      expect(core.voices[ch]?.active).toBe(true);
      expect(core.voices[ch]?.sfxId).toBe('');
    }
    expect(core.voices.filter((v) => v.sfxId === 'shield_shatter').map((v) => v.startOrder)).toEqual(protectedOrders);
  });
});

describe('Phase 3 FM/PSG DSP hardening regressions (N20-1, N20-2, N20-4, N20-5, N20-6)', () => {
  it('N20-1: sinCycles(-1e-17) and non-finite inputs stay finite; non-finite msg.time never wedges queue; queue cap enforced', () => {
    expect(Number.isFinite(sinCycles(-1e-17))).toBe(true);
    expect(Math.abs(sinCycles(-1e-17))).toBeLessThan(1e-6);
    expect(sinCycles(-Number.MIN_VALUE)).toBe(0);
    expect(sinCycles(NaN)).toBe(0);
    expect(sinCycles(Infinity)).toBe(0);
    expect(sinCycles(-Infinity)).toBe(0);

    // Non-finite msg.time falls back to current frame and never blocks subsequent future events.
    const core = makeCore();
    core.handleMessage({ type: 'noteOn', time: Number.NaN, channel: 0, patch: 'lead_heroic', note: 60, velocity: 0.8 });
    core.handleMessage({ type: 'noteOn', time: Number.POSITIVE_INFINITY, channel: 1, patch: 'lead_heroic', note: 64, velocity: 0.8 });
    core.handleMessage({ type: 'noteOn', time: 0.05, channel: 2, patch: 'lead_heroic', note: 67, velocity: 0.8 });
    expect(core.pendingEvents).toBe(1);
    expect(core.voices[0]!.active).toBe(true);
    expect(core.voices[1]!.active).toBe(true);
    expect(core.voices[2]!.active).toBe(false);
    core.render(Math.round(0.06 * SR));
    expect(core.pendingEvents).toBe(0);
    expect(core.voices[2]!.active).toBe(true);

    // Queue cap (MAX_QUEUED_EVENTS = 512) is strictly enforced with deterministic (frame, seq) ordering.
    const capCore = makeCore();
    for (let i = 0; i < MAX_QUEUED_EVENTS + 128; i++) {
      capCore.handleMessage({
        type: 'noteOn',
        time: 1 + (i % 10) * 0.01,
        channel: 0,
        patch: 'lead_heroic',
        note: 60 + (i % 12),
        velocity: 0.5,
      });
    }
    expect(capCore.pendingEvents).toBe(MAX_QUEUED_EVENTS);
    capCore.allNotesOff('music', true);
    expect(capCore.pendingEvents).toBe(0);
  });

  it('N20-2: FM->PSG->FM and idle FM voice reuse resets op.env = 0 (zero attack blast)', () => {
    const slowAttackPatch: FmPatch = {
      kind: 'fm',
      name: 'test_slow_atk',
      alg: 7,
      fb: 0,
      ops: [
        { mul: 1, dt: 0, tl: 0, attack: 0.25, decay: 0, sl: 0, sustainDecay: 0, release: 0.05 },
        { mul: 1, dt: 0, tl: 127, attack: 0, decay: 0, sl: 15, sustainDecay: 0, release: 0.01 },
        { mul: 1, dt: 0, tl: 127, attack: 0, decay: 0, sl: 15, sustainDecay: 0, release: 0.01 },
        { mul: 1, dt: 0, tl: 127, attack: 0, decay: 0, sl: 15, sustainDecay: 0, release: 0.01 },
      ],
      gain: 1,
    };
    const hotFmPatch: FmPatch = {
      ...slowAttackPatch,
      name: 'test_hot_fm',
      ops: [
        { mul: 1, dt: 0, tl: 0, attack: 0, decay: 0, sl: 0, sustainDecay: 0, release: 0.05 },
        slowAttackPatch.ops[1],
        slowAttackPatch.ops[2],
        slowAttackPatch.ops[3],
      ],
    };
    const core = new FmSynthCore(SR, {
      patches: { ...PATCH_BANK, test_slow_atk: slowAttackPatch, test_hot_fm: hotFmPatch },
      sfx: SFX_BANK,
    });

    // Prime voice 0 with hot FM (op1.env === 1), then switch to PSG, then back to slow-attack FM.
    core.noteOn(0, 'test_hot_fm', 60, 1);
    core.render(256);
    expect(core.voices[0]!.op1.env).toBeGreaterThan(0.9);
    core.noteOn(0, 'psg_hat_closed', 60, 1);
    core.render(256);
    core.noteOn(0, 'test_slow_atk', 60, 1);
    expect(core.voices[0]!.op1.env).toBe(0);
    core.render(16);
    // After only 16 samples of a 250 ms attack, op1.env must be tiny (~0.002), never a stale 1.0 blast.
    expect(core.voices[0]!.op1.env).toBeLessThan(0.02);

    // Also verify SFX voice steal resets op.env = 0 on slow-attack patch.
    const sfxCore = new FmSynthCore(SR, {
      patches: { test_slow_atk: slowAttackPatch, test_hot_fm: hotFmPatch },
      sfx: {
        ...SFX_BANK,
        hit_core: { id: 'hit_core', priority: 1, category: 'hit', cooldown: 0, steps: [{ patch: 'test_hot_fm', note: 60, at: 0, dur: 0.5, vel: 1, pan: 0 }] },
        hit_armored: { id: 'hit_armored', priority: 5, category: 'hit', cooldown: 0, steps: [{ patch: 'test_slow_atk', note: 60, at: 0, dur: 0.5, vel: 1, pan: 0 }] },
      },
    });
    for (let i = 0; i < SFX_VOICE_COUNT; i++) sfxCore.triggerSfx('hit_core');
    sfxCore.render(128);
    sfxCore.triggerSfx('hit_armored');
    const stolen = sfxCore.voices.find((v) => !v.isMusic && v.patchName === 'test_slow_atk')!;
    expect(stolen).toBeDefined();
    expect(stolen.op1.env).toBe(0);
  });

  it('N20-4 & N20-5: sl >= 15 decays to exact 0 (no held drum drone) and ST_SUSTAIN flushes denormals to ST_OFF', () => {
    const sl15Drum: FmPatch = {
      kind: 'fm',
      name: 'test_sl15_drum',
      alg: 7,
      fb: 0,
      ops: [
        { mul: 1, dt: 0, tl: 0, attack: 0, decay: 0.04, sl: 15, sustainDecay: 0, release: 0.02 },
        { mul: 1, dt: 0, tl: 127, attack: 0, decay: 0, sl: 15, sustainDecay: 0, release: 0.01 },
        { mul: 1, dt: 0, tl: 127, attack: 0, decay: 0, sl: 15, sustainDecay: 0, release: 0.01 },
        { mul: 1, dt: 0, tl: 127, attack: 0, decay: 0, sl: 15, sustainDecay: 0, release: 0.01 },
      ],
      gain: 1,
    };
    const susDecayPatch: FmPatch = {
      kind: 'fm',
      name: 'test_sus_decay',
      alg: 7,
      fb: 0,
      ops: [
        { mul: 1, dt: 0, tl: 0, attack: 0, decay: 0.005, sl: 2, sustainDecay: 0.03, release: 0.02 },
        sl15Drum.ops[1],
        sl15Drum.ops[2],
        sl15Drum.ops[3],
      ],
      gain: 1,
    };
    const core = new FmSynthCore(SR, {
      patches: { test_sl15_drum: sl15Drum, test_sus_decay: susDecayPatch },
      sfx: {},
    });

    // Hold key down (no noteOff): sl=15 must decay all the way to env===0 and deactivate voice!
    core.noteOn(0, 'test_sl15_drum', 48, 1);
    core.render(Math.round(0.2 * SR));
    expect(core.voices[0]!.op1.env).toBe(0);
    expect(core.voices[0]!.active).toBe(false);

    // Hold key down with sustainDecay > 0: ST_SUSTAIN must flush env < SILENCE to exact 0.
    core.noteOn(1, 'test_sus_decay', 60, 1);
    core.render(Math.round(0.25 * SR));
    expect(core.voices[1]!.op1.env).toBe(0);
    expect(core.voices[1]!.active).toBe(false);
  });

  it('N20-6: active music voice retrigger crossfades smoothly over 2 ms and DcBlocker decays smoothly on idle blocks', () => {
    const core = makeCore();
    core.noteOn(0, 'bass_overdrive', 45, 1);
    core.render(200);
    // Step forward sample-by-sample until we land on a clearly non-zero waveform point.
    let beforeL = core.musicL[199]!;
    let beforeR = core.musicR[199]!;
    for (let guard = 0; guard < 512 && Math.abs(beforeL) < 0.05; guard++) {
      core.render(1);
      beforeL = core.musicL[0]!;
      beforeR = core.musicR[0]!;
    }
    expect(Math.abs(beforeL)).toBeGreaterThanOrEqual(0.05);

    // Retrigger active music voice 0 -> must arm 2 ms crossfade and avoid a hard step discontinuity.
    core.noteOn(0, 'bass_overdrive', 57, 1);
    expect(core.voices[0]!.fadeFrames).toBeGreaterThan(0);
    core.render(128);
    const jumpL = Math.abs(core.musicL[0]! - beforeL);
    const jumpR = Math.abs(core.musicR[0]! - beforeR);
    expect(jumpL).toBeLessThan(0.05);
    expect(jumpR).toBeLessThan(0.05);

    // Mute voice -> fades out cleanly and DcBlocker decays naturally to exact 0 after settling.
    core.allNotesOff('music', true);
    core.render(Math.round(0.45 * SR));
    core.render(128);
    expect(stats(core.musicL.subarray(0, 128)).rms).toBe(0);
  });

  it('R3-Neon #1: mid-block PSG deactivation renders fade-out continuously across 128-sample block boundary (zero silence-gap double-click) and clears stale fadeFrames', () => {
    // Sub-Hz square PSG voice whose 2 dB envelope hits step 15 mid-block at i=64 (decay=4 ms -> 96-sample fade spans block 1 -> block 2).
    const psgSpanPatch = {
      kind: 'psg' as const,
      name: 'test_psg_midblock_span',
      mode: 'square' as const,
      attack: 0,
      decay: 0.004,
      sustain: 15,
      release: 0.001,
      gain: 1,
    };
    // Faster decay hits step 15 at i=32 so all 96 fade-out samples complete within block 1 (32..127).
    const psgInBlockPatch = {
      ...psgSpanPatch,
      name: 'test_psg_midblock_inblock',
      decay: 0.002,
    };

    const core = makeCore({
      [psgSpanPatch.name]: psgSpanPatch,
      [psgInBlockPatch.name]: psgInBlockPatch,
    });
    core.noteOn(6, psgSpanPatch.name, -120, 1);
    const buf = renderFrames(core, 256); // Two 128-sample blocks
    expect(core.voices[6]!.active).toBe(false);
    expect(core.voices[6]!.fadeFrames).toBe(0);
    // Sample 63 is active at ~0.1 raw (~0.036 after music headroom); sample 64 must begin fading immediately (never drop to 0).
    expect(buf[63]!).toBeGreaterThan(0.02);
    expect(buf[64]!).toBeGreaterThan(0.02);
    // Tail must stay continuous across both mid-block deactivation (63->64) and block boundary (127->128) through end of fade (160).
    let maxStep = 0;
    for (let i = 64; i <= 165; i++) {
      maxStep = Math.max(maxStep, Math.abs(buf[i]! - buf[i - 1]!));
    }
    expect(maxStep).toBeLessThan(0.002);

    // In-block 32..127 fade-out finishes inside block 1 with zero silence gap and zero block-2 jump.
    const core2 = makeCore({ [psgInBlockPatch.name]: psgInBlockPatch });
    core2.noteOn(6, psgInBlockPatch.name, -120, 1);
    const buf2 = renderFrames(core2, 256);
    expect(buf2[31]!).toBeGreaterThan(0.02);
    expect(buf2[32]!).toBeGreaterThan(0.02);
    let maxStep2 = 0;
    for (let i = 32; i <= 140; i++) {
      maxStep2 = Math.max(maxStep2, Math.abs(buf2[i]! - buf2[i - 1]!));
    }
    expect(maxStep2).toBeLessThan(0.002);

    // Stale fadeFrames guard: deactivating with tiny residual amplitude (|lastL/R| <= 1e-4) must clear fadeFrames to 0.
    const silentFm: FmPatch = {
      kind: 'fm',
      name: 'test_silent_fm',
      alg: 7,
      fb: 0,
      ops: [
        { mul: 1, dt: 0, tl: 127, attack: 0, decay: 0, sl: 15, sustainDecay: 0, release: 0.01 },
        { mul: 1, dt: 0, tl: 127, attack: 0, decay: 0, sl: 15, sustainDecay: 0, release: 0.01 },
        { mul: 1, dt: 0, tl: 127, attack: 0, decay: 0, sl: 15, sustainDecay: 0, release: 0.01 },
        { mul: 1, dt: 0, tl: 127, attack: 0, decay: 0, sl: 15, sustainDecay: 0, release: 0.01 },
      ],
      gain: 1,
    };
    const core3 = makeCore({ test_silent_fm: silentFm });
    core3.noteOn(0, 'test_silent_fm', 60, 1);
    const v0 = core3.voices[0]!;
    // Arm a stale fadeFrames with a loud fadeFromL while carrier env & residual amplitude are zero before control(v) runs.
    for (const op of v0.ops) op.env = 0;
    v0.fadeFromL = 0.5;
    v0.fadeFromR = 0.5;
    v0.fadeFrames = 48;
    v0.lastL = 0;
    v0.lastR = 0;
    core3.render(128);
    expect(v0.active).toBe(false);
    expect(v0.fadeFrames).toBe(0);
    expect(stats(core3.musicL.subarray(0, 128)).peak).toBe(0);
  });

  it('R3-Neon #2: active music FM cross-patch switch (bell_arctic -> pad_shimmer) resets op.env = 0 and ramps smoothly without blast', () => {
    const core = makeCore();
    // Prime music channel 0 with bell_arctic so all 4 operators have high active env (~0.7..0.95).
    core.noteOn(0, 'bell_arctic', 72, 1);
    const before = renderFrames(core, 2400); // 50 ms
    const v0 = core.voices[0]!;
    expect(v0.active).toBe(true);
    expect(v0.op1.env).toBeGreaterThan(0.6);
    const beforeL = before[before.length - 1]!;

    // Switch immediately on the same active music channel to slow-attack pad_shimmer (350-500 ms attack).
    core.noteOn(0, 'pad_shimmer', 60, 1);
    expect(v0.fadeFrames).toBeGreaterThan(0);
    for (const op of v0.ops) {
      expect(op.env).toBe(0);
    }

    // Render 400 ms across 128-sample blocks.
    const after = renderFrames(core, Math.round(0.4 * SR));
    // Transition click check: first sample crossfades smoothly from bell_arctic's last sample.
    expect(Math.abs(after[0]! - beforeL)).toBeLessThan(0.05);
    // Right after the 2 ms crossfade finishes (samples 128..384, ~2.7..8 ms), pad_shimmer must be near-zero (zero blast!).
    const earlyRms = stats(after.subarray(128, 384)).rms;
    const midRms = stats(after.subarray(Math.round(0.1 * SR), Math.round(0.14 * SR))).rms;
    const fullRms = stats(after.subarray(Math.round(0.2 * SR), Math.round(0.4 * SR))).rms;
    expect(earlyRms).toBeLessThan(0.005);
    expect(midRms).toBeGreaterThan(earlyRms * 3);
    expect(fullRms).toBeGreaterThan(earlyRms * 6);
    // At t=0.40s (50 ms after 0.35s attack peak into 1.2s decay), op2.env ≈ 10^(-3*0.05/1.2) ≈ 0.75.
    expect(v0.op2.env).toBeGreaterThan(0.7);
  });

  it('R3-Neon #3: validates msg.time * sampleRate finiteness, preserves equal-timestamp noteOff+noteOn FIFO order, and protects noteOff when heap is full', () => {
    // 1. Overflowing finite msg.time (1e308 * 48000 = Infinity) must fall back to current frame and never wedge the heap.
    const overflowCore = makeCore();
    overflowCore.handleMessage({ type: 'noteOn', time: 1e308, channel: 0, patch: 'lead_heroic', note: 60, velocity: 0.8 });
    overflowCore.handleMessage({ type: 'noteOn', time: 0.02, channel: 1, patch: 'lead_heroic', note: 64, velocity: 0.8 });
    expect(overflowCore.pendingEvents).toBe(1);
    expect(overflowCore.voices[0]!.active).toBe(true);
    overflowCore.render(Math.round(0.03 * SR));
    expect(overflowCore.pendingEvents).toBe(0);
    expect(overflowCore.voices[1]!.active).toBe(true);

    // 2. Equal-timestamp noteOff + noteOn FIFO ordering in the min-heap (with surrounding events forcing heap sifts).
    const fifoCore = makeCore();
    fifoCore.noteOn(0, 'lead_heroic', 60, 1);
    fifoCore.handleMessage({ type: 'noteOn', time: 0.08, channel: 2, patch: 'lead_heroic', note: 67, velocity: 0.8 });
    fifoCore.handleMessage({ type: 'noteOn', time: 0.02, channel: 3, patch: 'lead_heroic', note: 69, velocity: 0.8 });
    // Enqueue noteOff BEFORE noteOn at the exact same timestamp t=0.05 on channel 0.
    fifoCore.handleMessage({ type: 'noteOff', time: 0.05, channel: 0 });
    fifoCore.handleMessage({ type: 'noteOn', time: 0.05, channel: 0, patch: 'lead_heroic', note: 72, velocity: 0.9 });
    // Also enqueue noteOn BEFORE noteOff at the exact same timestamp t=0.05 on channel 1.
    fifoCore.handleMessage({ type: 'noteOn', time: 0.05, channel: 1, patch: 'lead_heroic', note: 65, velocity: 0.9 });
    fifoCore.handleMessage({ type: 'noteOff', time: 0.05, channel: 1 });
    fifoCore.handleMessage({ type: 'noteOn', time: 0.01, channel: 4, patch: 'lead_heroic', note: 62, velocity: 0.8 });

    fifoCore.render(Math.round(0.06 * SR));
    // Channel 0 ran noteOff then noteOn -> active & unreleased at note 72.
    expect(fifoCore.voices[0]!.active).toBe(true);
    expect(fifoCore.voices[0]!.released).toBe(false);
    expect(fifoCore.voices[0]!.note).toBe(72);
    // Channel 1 ran noteOn then noteOff -> released!
    expect(fifoCore.voices[1]!.released).toBe(true);

    // 3. Full-heap noteOff preservation: active notes can NEVER get stuck when 512-slot heap is saturated.
    const fullCore = makeCore();
    fullCore.noteOn(0, 'lead_heroic', 60, 1);
    fullCore.noteOn(1, 'brass_harmony', 64, 1);
    for (let i = 0; i < MAX_QUEUED_EVENTS; i++) {
      fullCore.handleMessage({
        type: 'noteOn',
        time: 0.2 + i * 0.001,
        channel: 2,
        patch: 'lead_heroic',
        note: 60 + (i % 12),
        velocity: 0.5,
      });
    }
    expect(fullCore.pendingEvents).toBe(MAX_QUEUED_EVENTS);
    // Enqueue noteOff for channels 0 and 1 at t=0.05 while the heap is completely full.
    fullCore.handleMessage({ type: 'noteOff', time: 0.05, channel: 0 });
    fullCore.handleMessage({ type: 'noteOff', time: 0.05, channel: 1 });
    expect(fullCore.pendingEvents).toBe(MAX_QUEUED_EVENTS);

    fullCore.render(Math.round(0.06 * SR));
    expect(fullCore.voices[0]!.released).toBe(true);
    expect(fullCore.voices[1]!.released).toBe(true);

    // Even when saturated with priority-10 SFX triggers, incoming noteOff still evicts a non-noteOff slot.
    const p10Core = makeCore();
    p10Core.noteOn(0, 'lead_heroic', 60, 1);
    for (let i = 0; i < MAX_QUEUED_EVENTS; i++) {
      p10Core.handleMessage({
        type: 'sfxTrigger',
        time: 0.3 + i * 0.001,
        sfx: 'shield_shatter',
        gain: 1,
        pitch: 0,
        pan: 0,
      });
    }
    expect(p10Core.pendingEvents).toBe(MAX_QUEUED_EVENTS);
    p10Core.handleMessage({ type: 'noteOff', time: 0.05, channel: 0 });
    expect(p10Core.pendingEvents).toBe(MAX_QUEUED_EVENTS);
    p10Core.render(Math.round(0.06 * SR));
    expect(p10Core.voices[0]!.released).toBe(true);
  });
});

describe('BUG-24: worklet clock before the first process()', () => {
  it('schedules delayed SFX steps against currentFrame, not frame 0', async () => {
    type Processor = {
      port: { onmessage(event: { data: WorkletInMessage }): void };
      process(inputs: Float32Array[][], outputs: Float32Array[][]): boolean;
    };
    const register = vi.fn<(_name: string, _ctor: new () => Processor) => void>();
    vi.resetModules();
    vi.stubGlobal('AudioWorkletProcessor', class { port = {}; });
    vi.stubGlobal('sampleRate', SR);
    vi.stubGlobal('currentFrame', 48_000);
    vi.stubGlobal('registerProcessor', register);
    try {
      await import('@audio/fmWorklet');
      const processor = new register.mock.calls[0]![1]();
      const core = (processor as unknown as { core: FmSynthCore }).core;
      expect(core.frame).toBe(48_000);

      vi.stubGlobal('currentFrame', 96_000); // the host kept running before the first message
      processor.port.onmessage({
        data: { type: 'sfxTrigger', time: 0, sfx: 'shield_shatter', gain: 1, pitch: 0, pan: 0 },
      });
      const delayed = SFX_BANK.shield_shatter.steps.filter((step) => step.at > 0).length;
      expect(delayed).toBeGreaterThan(0);
      expect(core.pendingEvents).toBe(delayed);
      const started = core.voices.filter((v) => v.active);
      expect(started).toHaveLength(SFX_BANK.shield_shatter.steps.length - delayed);
      for (const v of started) expect(v.offFrame).toBeGreaterThan(96_000);

      processor.process([], [[new Float32Array(128), new Float32Array(128)]]);
      expect(core.pendingEvents).toBe(delayed);
      for (const v of started) expect(v.released).toBe(false);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe('BUG-88: FIFO dispatch and non-finite parameters', () => {
  it('applies events queued for the current frame before a later immediate message', () => {
    const core = makeCore();
    core.handleMessage({ type: 'noteOn', time: 128 / SR, channel: 0, patch: 'bass_slap', note: 45, velocity: 1 });
    core.render(128);
    expect(core.pendingEvents).toBe(1);
    // Sent after the note-on, so it must release that note rather than run before it.
    core.handleMessage({ type: 'noteOff', time: 0, channel: 0 });
    expect(core.pendingEvents).toBe(0);
    expect(core.voices[0]).toMatchObject({ active: true, note: 45, released: true });
  });

  it.each(['pan', 'gain', 'pitch'] as const)('a NaN SFX %s does not mute the other voices on the bus', (param) => {
    const core = makeCore();
    core.triggerSfx('shield_shatter');
    core.handleMessage({ type: 'sfxTrigger', time: 0, sfx: 'ui_nav', gain: 1, pitch: 0, pan: 0, [param]: Number.NaN });
    const s = stats(renderFrames(core, 4096, 'sfx'));
    expect(s.finite).toBe(true);
    expect(s.rms).toBeGreaterThan(0.005);
    for (const v of core.voices) {
      expect([v.gainL, v.gainR, v.note, v.lastL, v.lastR].every(Number.isFinite)).toBe(true);
    }
  });

  it('non-finite music and PSG parameters keep the music bus audible', () => {
    const core = makeCore();
    core.noteOn(0, 'bass_slap', 45, 1);
    const bad = Number.NaN;
    core.handleMessage({ type: 'noteOn', time: 0, channel: 1, patch: 'bass_slap', note: bad, velocity: bad, pan: bad });
    core.handleMessage({ type: 'pitch', time: 0, channel: 1, note: bad });
    core.handleMessage({ type: 'psgNoise', time: 0, att: 2, divider: bad, gain: bad, pan: bad });
    expect(() => {
      core.handleMessage({ type: 'noteOn', time: 0, channel: bad, patch: 'bass_slap', note: 45, velocity: 1 });
    }).not.toThrow();
    const s = stats(renderFrames(core, 4096));
    expect(s.finite).toBe(true);
    expect(s.rms).toBeGreaterThan(0.005);
    for (const v of core.voices) {
      expect([v.gainL, v.gainR, v.note, v.lastL, v.lastR].every(Number.isFinite)).toBe(true);
    }
  });
});
