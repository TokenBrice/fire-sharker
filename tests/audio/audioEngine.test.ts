import { describe, expect, it, vi } from 'vitest';
import { WEAPON_PLANE_ORDER } from '@content/weaponPlanes';
import { AudioEngine, MAX_DECODED_STREAM_CACHE, STREAM_FADE_S, isClassicTrackId } from '@audio/engine';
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
import {
  MAX_TEMPO_SCALE,
  MIN_TEMPO_SCALE,
  SCHEDULER_INTERVAL_MS,
  SCHEDULER_LOOKAHEAD_S,
  Sequencer,
  compileStreamTrack,
  compileTrack,
  parseNoteName,
  type SequencerSink,
  type SequencerTimers,
} from '@audio/sequencer';
import {
  AOE_PULSE_COOLDOWN_S,
  AUDIO_PLAYFIELD_W_FX,
  BEAM_SHOT_COOLDOWN_S,
  BOSS_WARNING_DUCK,
  FLAMER_SHOT_COOLDOWN_S,
  FLAME_SHOT_COOLDOWN_S,
  GRAZE_COOLDOWN_S,
  LEVEL_UP_COOLDOWN_S,
  LEVEL_UP_LV2_PITCH,
  LEVEL_UP_LV3_PITCH,
  LEVEL_UP_LV5_PITCH,
  LEVEL_UP_PITCH_LADDER,
  MAX_EVENT_PAN,
  MAX_HIT_BOOST_DB,
  MAX_OVERLAPPING_EXPLOSIONS,
  MAX_PROCS_PER_WINDOW,
  MAX_SHOT_BOOST_DB,
  POWER_STEP_PITCH,
  PROC_WINDOW_S,
  SEEKER_SHOT_COOLDOWN_S,
  SHOT_TIER_DB,
  SFX_BANK,
  SfxRouter,
  aoePulseSfxForKind,
  avionicsSfxForKind,
  bombSfxForKind,
  bossCueSfxForKind,
  hitTierGain,
  medalChainPitch,
  panFromXFx,
  procSfxForKind,
  sfxForEvent,
  shotTierGain,
  wingmanSfxForKind,
  type SfxIdV2,
} from '@audio/sfx';
import { BGM_DEBRIEF } from '@audio/tracks/debrief';
import { CLASSIC_FM_PATCHES } from '@audio/tracks/classic';
import { ALL_TRACK_IDS, CORE_TRACK_IDS, TRACK_REGISTRY, getTrackDef, trackForBoss, trackForSector } from '@audio/tracks/registry';
import { BGM_BOSS1, BGM_SECTOR1 } from '@audio/tracks/sector1';
import { BGM_SECTOR2 } from '@audio/tracks/sector2';
import { BGM_SECTOR3 } from '@audio/tracks/sector3';
import { BGM_SECTOR4 } from '@audio/tracks/sector4';
import { BGM_SECTOR5 } from '@audio/tracks/sector5';
import { BGM_SECTOR6 } from '@audio/tracks/sector6';
import { BGM_SECTOR7 } from '@audio/tracks/sector7';
import { BGM_SECTOR8 } from '@audio/tracks/sector8';
import { BGM_SECTOR9 } from '@audio/tracks/sector9';
import { BGM_SECTOR10 } from '@audio/tracks/sector10';
import { BGM_BOSS_ACT, BGM_BOSS_OTAKEBI, BGM_BOSS_SOVEREIGN } from '@audio/tracks/bosses';
import { BGM_GAMEOVER, BGM_TITLE, BGM_VICTORY } from '@audio/tracks/ui';
import {
  isStreamTrack,
  type AudioSimEvent,
  type FmFeedback,
  type FmOperatorSpec,
  type FmPatch,
  type FmTrackDef,
  type OggTrackOverride,
  type SfxId,
  type SynthPatch,
  type TrackData,
  type TrackId,
  type UiCueType,
  type WorkletInMessage,
  type YmAlgorithm,
} from '@audio/types';

const SR = 48_000;

function makeCore(extra: Record<string, SynthPatch> = {}): FmSynthCore {
  return new FmSynthCore(SR, { patches: { ...PATCH_BANK, ...extra }, sfx: SFX_BANK });
}

/** Render `frames` and return the left music + sfx channels concatenated per block. */
function renderFrames(core: FmSynthCore, frames: number, bus: 'music' | 'sfx' = 'music'): Float32Array {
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

function stats(buf: Float32Array): { rms: number; peak: number; finite: boolean; zeroCrossings: number } {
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

// ---------------------------------------------------------------------------
// FmSynthCore — YM2612 4-op FM
// ---------------------------------------------------------------------------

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

// ---------------------------------------------------------------------------
// 16-bit Sega PSG
// ---------------------------------------------------------------------------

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

// ---------------------------------------------------------------------------
// 32-voice pool & priority stealing
// ---------------------------------------------------------------------------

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
});

// ---------------------------------------------------------------------------
// SfxRouter
// ---------------------------------------------------------------------------

const ev = (type: AudioSimEvent['type'], extra: Partial<AudioSimEvent> = {}): AudioSimEvent => ({ type, ...extra });

describe('SfxRouter', () => {
  it('enforces the graze cap: max 1 tick per 50 ms', () => {
    const r = new SfxRouter();
    expect(GRAZE_COOLDOWN_S).toBe(0.05);
    const times = [0, 0.01, 0.03, 0.049, 0.05, 0.06, 0.099, 0.1, 0.2];
    const fired = times.filter((t) => r.route([ev('graze')], t).triggers.length > 0);
    expect(fired).toEqual([0, 0.05, 0.1, 0.2]);
    // Many grazes in one tick → exactly one tick sound.
    const burst = r.route(Array.from({ length: 30 }, () => ev('graze')), 1);
    expect(burst.triggers).toHaveLength(1);
  });

  it('caps overlapping explosions at 3 and frees slots when they finish', () => {
    const r = new SfxRouter();
    expect(MAX_OVERLAPPING_EXPLOSIONS).toBe(3);
    const five = Array.from({ length: 5 }, () => ev('enemy_destroyed', { size: 'medium' }));
    expect(r.route(five, 0).triggers).toHaveLength(3);
    expect(r.route([ev('enemy_destroyed', { size: 'small' })], 0.05).triggers).toHaveLength(0);
    expect(r.activeExplosions(0.05)).toBe(3);
    expect(r.activeExplosions(5)).toBe(0);
    expect(r.route(five, 5).triggers).toHaveLength(3);
  });

  it('bomb / boss explosions bypass the explosion cap', () => {
    const r = new SfxRouter();
    r.route(Array.from({ length: 3 }, () => ev('enemy_destroyed', { size: 'large' })), 0);
    const res = r.route([ev('bomb_detonated'), ev('boss_defeated'), ev('boss_hardpoint_destroyed')], 0.01);
    expect(res.triggers.map((t) => t.sfx)).toEqual(['bomb_detonate', 'boss_defeat_chain', 'boss_hardpoint']);
  });

  it('requests music ducks: −4 dB Shatter, −5 dB Bomb, −6 dB Boss Defeat', () => {
    const r = new SfxRouter();
    expect(r.route([ev('shield_shatter')], 0).ducks.map((d) => d.db)).toEqual([-4]);
    expect(r.route([ev('bomb_launched')], 1).ducks.map((d) => d.db)).toEqual([-5]);
    expect(r.route([ev('boss_defeated')], 2).ducks.map((d) => d.db)).toEqual([-6]);
    expect(r.route([ev('graze'), ev('enemy_hit', { armored: true })], 3).ducks).toHaveLength(0);
  });

  it('maps armored vs exposed hits, weapons and medal-chain pitch', () => {
    const r = new SfxRouter();
    const res = r.route(
      [
        ev('enemy_hit', { armored: true }),
        ev('enemy_hit', { armored: false }),
        ev('player_shot_fired', { weapon: 'wpn_spread' }),
        ev('player_shot_fired', { weapon: 'wpn_flame', pilot: 1 }),
        ev('pickup_collected', { kind: 'medal', chain: 4 }),
        ev('pickup_collected', { kind: 'power' }),
        ev('ui_confirm'),
      ],
      0,
    );
    // `pickup_collected(power)` is silent in v0.2: `power_pickup` / `weapon_level_up` carry the sound.
    expect(res.triggers.map((t) => t.sfx)).toEqual(['hit_armored', 'hit_core', 'shot_spread', 'shot_flame', 'medal_chain', 'ui_confirm']);
    expect(res.triggers[4]?.pitch).toBe(medalChainPitch(4));
    expect(medalChainPitch(0)).toBeLessThan(medalChainPitch(3));
    expect(medalChainPitch(3)).toBeLessThan(medalChainPitch(8));
  });

  it('applies per-SFX cooldowns per pilot (shots)', () => {
    const r = new SfxRouter();
    const shot = (pilot: number): AudioSimEvent => ev('player_shot_fired', { weapon: 'wpn_shark_fire', pilot });
    expect(r.route([shot(0), shot(0), shot(1)], 0).triggers).toHaveLength(2);
    expect(r.route([shot(0)], 0.02).triggers).toHaveLength(0);
    expect(r.route([shot(0)], 0.1).triggers).toHaveLength(1);
  });

  it('applies per-pilot Stasis cooldowns independently across both pilots without blocking other avionics (D-099 / O11-10)', () => {
    const router = new SfxRouter();
    const events = [0, 1].map(pilot => ev('avionics_activated', { kind: 'stasis', pilot }));
    let count = 0;
    for (let i = 0; i < 60; i++) count += router.route(events, i / 60).triggers.length;
    // Per-pilot 0.30 s cooldown across 1 s admits 4 triggers per pilot = 8 total (simultaneous P1+P2 taps never starve partner).
    expect(count).toBe(8);
    expect(router.route([ev('avionics_activated', { kind: 'drone_focus' })], 1).triggers).toHaveLength(1);
  });

  it('routes distinct audible warnings, survival, Trophy, Refit and module accents', () => {
    const cases: [AudioSimEvent['type'], string, SfxId][] = [
      ['boss_attack_cue', 'slag_jet', 'hazard_eruption'],
      ['boss_attack_cue', 'lightning_column', 'hazard_sonar'],
      ['boss_attack_cue', 'solid_wall', 'hazard_laser'],
      ['shield_shatter', 'sovereign_guard', 'sovereign_guard'],
      ['boon_picked', 'trophy_unlock', 'trophy_unlock'],
      ['boon_picked', 'trophy_trigger', 'trophy_trigger'],
      ['retrofit_selected', 'pick_1', 'retrofit_select'],
      ['retrofit_selected', 'reroll', 'retrofit_reroll'],
      ['avionics_activated', 'sys_focus_dive_planes', 'module_dive_planes'],
      ['avionics_activated', 'sys_focus_flywheel', 'module_flywheel'],
      ['avionics_activated', 'sys_hull_breakaway', 'module_breakaway'],
      ['avionics_activated', 'sys_warhead_reserve_pump', 'module_reserve_pump'],
      ['avionics_activated', 'stasis', 'avio_stasis'],
    ];
    const signatures = new Set<string>();
    for (const [type, kind, id] of cases) {
      const result = new SfxRouter().route([ev(type, { kind })], 0);
      expect(result.triggers.map(t => t.sfx), kind).toEqual([id]);
      const core = makeCore();
      core.triggerSfx(id);
      const sound = stats(renderFrames(core, SR / 2, 'sfx'));
      expect(sound.finite, id).toBe(true);
      expect(sound.peak, id).toBeGreaterThan(0.01);
      signatures.add(sound.zeroCrossings + '/' + sound.rms.toFixed(4));
    }
    expect(signatures.size).toBe(cases.length);
  });

  it('every SFX step references an existing patch; priority-10 set is the critical cues', () => {
    for (const def of Object.values(SFX_BANK)) {
      for (const st of def.steps) expect(PATCH_BANK[st.patch], `${def.id} → ${st.patch}`).toBeDefined();
    }
    const p10 = Object.values(SFX_BANK)
      .filter((d) => d.priority === 10)
      .map((d) => d.id)
      .sort();
    expect(p10).toEqual([
      'bomb_detonate',
      'bomb_launch',
      'bomb_napalm_barrage',
      'bomb_score_emp',
      'boss_blast_1',
      'boss_blast_2',
      'boss_blast_3',
      'boss_blast_4',
      'boss_defeat_chain',
      'boss_impact',
      'boss_phase_shift',
      'boss_reactor',
      'deathbomb_save',
      'shield_shatter',
      'sovereign_guard',
    ]);
    // The isolated preview includes the entire sequence. Every live hit is immediate.
    const booms = SFX_BANK.boss_defeat_chain.steps.filter((s) => s.patch === 'sfx_boom');
    expect(booms.map((s) => Math.round(s.at * 60))).toEqual([0, 20, 36, 52, 64, 76]);
    for (let i = 1; i < booms.length; i++) {
      expect(booms[i]!.vel).toBeGreaterThan(booms[i - 1]!.vel);
      expect(booms[i]!.note).toBeLessThan(booms[i - 1]!.note);
    }
    expect(SFX_BANK.boss_impact.steps.some((s) => s.patch === 'psg_metal')).toBe(true);
    for (const id of ['boss_impact', 'boss_blast_1', 'boss_blast_2', 'boss_blast_3', 'boss_blast_4', 'boss_reactor'] as const) {
      expect(SFX_BANK[id].steps.every((s) => s.at === 0), id).toBe(true);
    }
    // Shield Shatter is a dissonant tritone.
    const alarm = SFX_BANK.shield_shatter.steps.filter((s) => s.patch === 'sfx_alarm' && s.at === 0);
    expect(Math.abs((alarm[0]?.note ?? 0) - (alarm[1]?.note ?? 0))).toBe(6);
  });
});

// ---------------------------------------------------------------------------
// v0.2 escalating power juice
// ---------------------------------------------------------------------------

describe('SfxRouter v0.2 power escalation', () => {
  const sdb = (gain: number): number => 20 * Math.log10(gain);

  it('never double-triggers a power pickup: pickup_collected(power) is silent, power_pickup sounds once', () => {
    expect(sfxForEvent(ev('pickup_collected', { kind: 'power' }))).toBeNull();
    const r = new SfxRouter();
    const res = r.route([ev('pickup_collected', { kind: 'power' }), ev('power_pickup', { kind: 'substep', chain: 1 })], 0);
    expect(res.triggers.map((t) => t.sfx)).toEqual(['pickup_power']);
    // Level-up pickups: only the fanfare.
    const res2 = r.route([ev('pickup_collected', { kind: 'power' }), ev('weapon_level_up', { kind: 'level', value: 2 })], 1);
    expect(res2.triggers.map((t) => t.sfx)).toEqual(['weapon_level_up']);
  });

  it('power_pickup climbs 5-step pentatonic +0/+2/+4/+7/+9 st by chain=1..5; substep_near & surplus add bell glints', () => {
    expect([...POWER_STEP_PITCH]).toEqual([0, 2, 4, 7, 9]);
    expect([1, 2, 3, 4, 5, 9].map((chain) => sfxForEvent(ev('power_pickup', { kind: 'substep', chain }))?.pitch)).toEqual([
      0, 2, 4, 7, 9, 9,
    ]);
    const near = sfxForEvent(ev('power_pickup', { kind: 'substep_near', chain: 4 }));
    expect(near).toMatchObject({ id: 'pickup_power_near', pitch: 7 });
    expect(SFX_BANK.pickup_power_near.steps.some((st) => st.patch === 'sfx_bell')).toBe(true);
    const surplus = sfxForEvent(ev('power_pickup', { kind: 'surplus', value: 1000 }));
    expect(surplus?.id).toBe('pickup_power_surplus');
    expect(SFX_BANK.pickup_power_surplus.steps.some((st) => st.patch === 'sfx_bell')).toBe(true);
  });

  it('weapon_level_up: priority 9 alert, −3 dB / 0.45 s duck, rising sweep + 5-step ascending arpeggio (+0/+2/+5/+7/+12)', () => {
    const def = SFX_BANK.weapon_level_up;
    expect(def.priority).toBe(9);
    expect(def.category).toBe('alert');
    expect(def.duck).toEqual({ db: -3, hold: 0.45 });
    expect(def.steps[0]?.patch).toBe('sfx_sweep_up');
    const arp = def.steps.filter((st) => st.patch === 'sfx_brass_stab').map((st) => st.note);
    expect(arp).toEqual([74, 78, 81, 86]); // D5 F#5 A5 D6
    const r = new SfxRouter();
    const lv2 = r.route([ev('weapon_level_up', { kind: 'level', chain: 1, value: 2 })], 0);
    expect(lv2.triggers[0]).toMatchObject({ sfx: 'weapon_level_up', pitch: 0, priority: 9 });
    expect(lv2.ducks).toEqual([{ db: -3, hold: 0.45 }]);
    const lv3 = r.route([ev('weapon_level_up', { kind: 'level', chain: 2, value: 3 })], 1);
    expect(lv3.triggers[0]).toMatchObject({ sfx: 'weapon_level_up', pitch: LEVEL_UP_LV2_PITCH });
    const lv4 = r.route([ev('weapon_level_up', { kind: 'level', chain: 3, value: 4 })], 2);
    expect(lv4.triggers[0]).toMatchObject({ sfx: 'weapon_level_up', pitch: LEVEL_UP_LV3_PITCH });
    const lv5 = r.route([ev('weapon_level_up', { kind: 'level', chain: 4, value: 5 })], 3);
    expect(lv5.triggers[0]).toMatchObject({ sfx: 'weapon_level_up_hi', pitch: LEVEL_UP_LV5_PITCH });
    const lv6 = r.route([ev('weapon_level_up', { kind: 'max', chain: 5, value: 6 })], 4);
    expect(lv6.triggers[0]).toMatchObject({ sfx: 'weapon_level_max', pitch: 0 });
    expect([...LEVEL_UP_PITCH_LADDER]).toEqual([0, 2, 5, 7, 12]);
  });

  it('co-op simultaneous level-up: ONE fanfare when both pilots level up on the same P (global 0.15 s cooldown)', () => {
    expect(LEVEL_UP_COOLDOWN_S).toBe(0.15);
    const r = new SfxRouter();
    const both = r.route(
      [ev('weapon_level_up', { kind: 'level', value: 2, pilot: 0 }), ev('weapon_level_up', { kind: 'level', value: 2, pilot: 1 })],
      10,
    );
    expect(both.triggers.map((t) => t.sfx)).toEqual(['weapon_level_up']);
    expect(both.ducks).toHaveLength(1);
    // P2 a tick later is still inside the window: deduped, not a second overlapping fanfare.
    expect(r.route([ev('weapon_level_up', { kind: 'level', value: 2, pilot: 1 })], 10.05).triggers).toHaveLength(0);
    // After the window, either pilot gets their own fanfare again.
    expect(r.route([ev('weapon_level_up', { kind: 'level', value: 3, pilot: 1 })], 10.2).triggers.map((t) => t.sfx)).toEqual(['weapon_level_up']);
    // Both pilots hitting MAX on the same P: one MAX fanfare too.
    const max = r.route([ev('weapon_level_up', { kind: 'max', value: 4, pilot: 0 }), ev('weapon_level_up', { kind: 'max', value: 4, pilot: 1 })], 20);
    expect(max.triggers.map((t) => t.sfx)).toEqual(['weapon_level_max']);
  });

  it('MAX POWER!: the fanfare +1 octave with a psg_crash shimmer', () => {
    const r = new SfxRouter();
    const res = r.route([ev('weapon_level_up', { kind: 'max', chain: 3, value: 4 })], 0);
    expect(res.triggers.map((t) => t.sfx)).toEqual(['weapon_level_max']);
    const max = SFX_BANK.weapon_level_max;
    const base = SFX_BANK.weapon_level_up.steps.filter((st) => st.patch === 'sfx_brass_stab').map((st) => st.note);
    const up = max.steps.filter((st) => st.patch === 'sfx_brass_stab').map((st) => st.note).slice(0, 4);
    expect(up).toEqual(base.map((n) => n + 12));
    expect(max.steps.some((st) => st.patch === 'psg_crash')).toBe(true);
    expect(max.priority).toBe(9);
    expect(max.duck?.db).toBe(-3);
  });

  it('weapon_level_down is a brief, subtle downward tick (no duck, low priority)', () => {
    const r = new SfxRouter();
    const res = r.route([ev('weapon_level_down', { value: 1 })], 0);
    expect(res.triggers.map((t) => t.sfx)).toEqual(['weapon_level_down']);
    expect(res.ducks).toHaveLength(0);
    const def = SFX_BANK.weapon_level_down;
    expect(def.priority).toBeLessThan(5);
    expect(def.steps.length).toBeGreaterThanOrEqual(2);
    expect(def.steps[1]!.note).toBeLessThan(def.steps[0]!.note);
    expect(Math.max(...def.steps.map((st) => st.at + st.dur))).toBeLessThanOrEqual(0.15);
  });

  it('shot SFX escalate across 3 bands (_lo Lv1–2, _hi Lv3–4, _max Lv5–6) with smooth 6-tier gain capped at +2 dB', () => {
    for (const [weapon, base, hi, max] of [
      ['wpn_spread', 'shot_spread', 'shot_spread_hi', 'shot_spread_max'],
      ['wpn_flame', 'shot_flame', 'shot_flame_hi', 'shot_flame_max'],
      ['wpn_beam', 'shot_beam', 'shot_beam_hi', 'shot_beam_max'],
    ] as const) {
      const gains: number[] = [];
      for (const value of [1, 2, 3, 4, 5, 6]) {
        const res = sfxForEvent(ev('player_shot_fired', { weapon, value }))!;
        const expectedId = value >= 5 ? max : value >= 3 ? hi : base;
        expect(res.id, `${weapon} Lv${value}`).toBe(expectedId);
        expect(res.gain, `${weapon} Lv${value} gain`).toBeCloseTo(shotTierGain(value), 9);
        expect(sdb(res.gain), `${weapon} Lv${value} <= +2 dB`).toBeLessThanOrEqual(MAX_SHOT_BOOST_DB + 1e-9);
        gains.push(res.gain);
      }
      for (let i = 1; i < gains.length; i++) {
        expect(gains[i]!, `${weapon} monotonic gain Lv${i} -> Lv${i + 1}`).toBeGreaterThan(gains[i - 1]!);
      }
      // The hi variant adds a lower (sub-octave / low-layer) voice on top of the base voice.
      const lowest = (id: typeof base | typeof hi): number => Math.min(...SFX_BANK[id].steps.map((st) => st.note));
      expect(SFX_BANK[hi].steps.length).toBeGreaterThan(SFX_BANK[base].steps.length);
      expect(lowest(hi)).toBeLessThan(lowest(base));
      expect(SFX_BANK[hi].cooldown).toBe(SFX_BANK[base].cooldown);
      expect(SFX_BANK[max].cooldown).toBe(SFX_BANK[base].cooldown);
    }
    expect(MAX_SHOT_BOOST_DB).toBe(2);
    expect([...SHOT_TIER_DB]).toEqual([0, 0.35, 0.8, 1.25, 1.65, 2]);
    expect(shotTierGain(9)).toBe(shotTierGain(6));
    // Legacy events without a level stay at unity gain.
    expect(sfxForEvent(ev('player_shot_fired', { weapon: 'wpn_beam' }))).toMatchObject({ id: 'shot_beam', gain: 1 });
  });

  it('beam / flame / seeker / flamer shot cooldowns match v0.5 cadence voice-budget windows', () => {
    expect(BEAM_SHOT_COOLDOWN_S).toBe(0.095);
    expect(FLAME_SHOT_COOLDOWN_S).toBe(0.095);
    expect(SEEKER_SHOT_COOLDOWN_S).toBe(0.09);
    expect(FLAMER_SHOT_COOLDOWN_S).toBe(0.09);
    expect(SFX_BANK.shot_beam.cooldown).toBe(0.095);
    expect(SFX_BANK.shot_flame.cooldown).toBe(0.095);
    // Shark Fire Lv 1-2 fires every 6 ticks (100 ms > 95 ms): every volley is audible.
    const r = new SfxRouter();
    const flame = (t: number): number => r.route([ev('player_shot_fired', { weapon: 'wpn_flame', value: 1 })], t).triggers.length;
    expect([0, 6, 12, 18].map((k) => flame(k / 60))).toEqual([1, 1, 1, 1]);
  });

  it('hits scale smoothly across Lv 1..6 (enemy_hit.chain) and enemy_destroyed.chain isolates Lv 4–5 kill_crunch vs Lv 6 kill_crunch_max', () => {
    expect(MAX_HIT_BOOST_DB).toBe(2);
    expect(hitTierGain(undefined)).toBe(1);
    expect(hitTierGain(1)).toBe(1);
    for (let lv = 2; lv <= 6; lv++) {
      expect(hitTierGain(lv)).toBeGreaterThan(hitTierGain(lv - 1));
    }
    expect(sdb(hitTierGain(6))).toBeCloseTo(2, 6);
    expect(hitTierGain(9)).toBe(hitTierGain(6));

    const r = new SfxRouter();
    const lv4 = r.route([ev('enemy_hit', { chain: 4 }), ev('enemy_destroyed', { size: 'small', chain: 4 })], 0);
    expect(lv4.triggers.map((t) => t.sfx)).toEqual(['hit_core', 'explode_small', 'kill_crunch']);
    expect(lv4.triggers[0]!.gain).toBeCloseTo(hitTierGain(4), 9);

    const rMax = new SfxRouter();
    const lv6 = rMax.route([ev('enemy_hit', { chain: 6 }), ev('enemy_destroyed', { size: 'small', chain: 6 })], 0);
    expect(lv6.triggers.map((t) => t.sfx)).toEqual(['hit_core', 'explode_small', 'kill_crunch_max']);
    expect(lv6.triggers[0]!.gain).toBeCloseTo(hitTierGain(6), 9);

    // Cross-pilot isolation: P1 Lv 6 enemy_hit MUST NOT cause P2 Lv 2 enemy_destroyed (chain: 2) to emit kill_crunch!
    const rIso = new SfxRouter();
    const crossPilot = rIso.route(
      [
        ev('enemy_hit', { pilot: 0, chain: 6 }),
        ev('enemy_destroyed', { pilot: 1, size: 'small', chain: 2 }),
      ],
      0,
    );
    expect(crossPilot.triggers.map((t) => t.sfx)).toEqual(['hit_core', 'explode_small']);
  });

  it('the new SFX render finite, audible audio through the synth core', () => {
    for (const id of ['weapon_level_up', 'weapon_level_max', 'weapon_level_down', 'pickup_power_surplus', 'shot_beam_hi', 'shot_flame_hi', 'shot_spread_hi', 'kill_crunch'] as const) {
      const core = makeCore();
      core.triggerSfx(id as SfxId); // v0.2 ids are plain bank keys in the synth core
      const buf = renderFrames(core, SR / 2, 'sfx');
      const st = stats(buf);
      expect(st.finite, id).toBe(true);
      expect(st.peak, id).toBeGreaterThan(0.005);
    }
  });
});

// ---------------------------------------------------------------------------
// Sequencer
// ---------------------------------------------------------------------------

interface Recorded {
  ons: { channel: number; time: number }[];
  offs: number;
  cancels: number;
  streams: string[];
}

function fakeSink(): { sink: SequencerSink; rec: Recorded } {
  const rec: Recorded = { ons: [], offs: 0, cancels: 0, streams: [] };
  const sink: SequencerSink = {
    noteOn: (channel, _p, _n, _v, _pan, time) => rec.ons.push({ channel, time }),
    noteOff: () => {
      rec.offs++;
    },
    cancelAll: () => {
      rec.cancels++;
    },
    playStream: (_id, url) => rec.streams.push(url),
    stopStream: () => undefined,
  };
  return { sink, rec };
}

describe('Sequencer — lookahead scheduler', () => {
  it('uses a 25 ms timer with a 100 ms lookahead', () => {
    expect(SCHEDULER_INTERVAL_MS).toBe(25);
    expect(SCHEDULER_LOOKAHEAD_S).toBe(0.1);
    const calls: number[] = [];
    const timers: SequencerTimers = {
      setInterval: (_fn, ms) => {
        calls.push(ms);
        return 1;
      },
      clearInterval: () => undefined,
    };
    const { sink } = fakeSink();
    const seq = new Sequencer(sink, () => 0, { timers });
    seq.register(BGM_SECTOR1);
    seq.play('bgm_sector1');
    expect(calls).toEqual([25]);
  });

  it('only schedules notes inside the lookahead window, sample-timestamped in the future', () => {
    let now = 10;
    const { sink, rec } = fakeSink();
    const seq = new Sequencer(sink, () => now, { timers: null });
    seq.register(BGM_BOSS1);
    seq.play('bgm_boss1');
    for (let k = 0; k < 200; k++) {
      now += 0.025;
      seq.tick();
      for (const on of rec.ons) expect(on.time).toBeLessThan(now + SCHEDULER_LOOKAHEAD_S + 1e-9);
    }
    expect(rec.ons.length).toBeGreaterThan(50);
    expect(rec.offs).toBe(rec.ons.length);
  });

  it('cancels cleanly on blur and resumes with zero burst catch-up', () => {
    let now = 0;
    const { sink, rec } = fakeSink();
    const seq = new Sequencer(sink, () => now, { timers: null });
    seq.register(BGM_SECTOR1);
    seq.play('bgm_sector1');
    for (let k = 0; k < 40; k++) {
      now += 0.025;
      seq.tick();
    }
    const position = seq.position;
    const before = rec.ons.length;
    seq.pause(); // tab blur
    expect(seq.state).toBe('paused');
    expect(rec.cancels).toBe(1); // queued worklet events dropped

    // Tab hidden for 30 s — ticks while paused do nothing.
    for (let k = 0; k < 100; k++) {
      now += 0.3;
      seq.tick();
    }
    expect(rec.ons.length).toBe(before);

    seq.resume();
    expect(seq.state).toBe('playing');
    const resumed = rec.ons.slice(before);
    // Song position preserved, nothing scheduled in the past, at most one lookahead window.
    expect(resumed.every((n) => n.time >= now)).toBe(true);
    const track = compileTrack(BGM_SECTOR1);
    const windowSteps = Math.ceil((SCHEDULER_LOOKAHEAD_S + 0.05) / track.stepDur) + 1;
    expect(seq.position - position).toBeLessThanOrEqual(windowSteps);
    expect(resumed.length).toBeLessThanOrEqual(windowSteps * 7);
  });

  it('reschedules the first unheard Core step after pause and preserves the next step across starvation', () => {
    let now = 0;
    const notes: number[] = [];
    const seq = new Sequencer({
      noteOn: (_channel, _patch, note) => notes.push(note),
      noteOff() {},
      cancelAll: () => { notes.length = 0; },
    }, () => now, { timers: null });
    seq.register({
      ...BGM_SECTOR1, bpm: 120, channels: [BGM_SECTOR1.channels[0]!], intro: [],
      loop: [{ name: 'scale', bars: 1, patterns: { 0: 'C4 D4 E4 F4 G4 A4 B4 C5 C4 D4 E4 F4 G4 A4 B4 C5' } }],
    });
    seq.play('bgm_sector1');
    now = 0.1;
    seq.tick();
    expect(notes).toEqual([60, 62]); // D4 is queued at 0.175, still unheard.
    seq.pause();
    expect(seq.position).toBe(1);
    now += 20;
    seq.resume();
    expect(notes).toEqual([62]);
    now += 7;
    seq.tick();
    expect(notes).toEqual([62, 64]);
    expect(seq.position).toBe(3);
  });

  it('limits scheduling to one lookahead when the timer starves without a blur', () => {
    let now = 0;
    const { sink, rec } = fakeSink();
    const seq = new Sequencer(sink, () => now, { timers: null });
    seq.register(BGM_DEBRIEF);
    seq.play('bgm_debrief');
    const before = rec.ons.length;
    now += 5; // throttled background timer
    seq.tick();
    const late = rec.ons.slice(before);
    expect(late.every((n) => n.time >= now - 1e-9)).toBe(true);
    expect(late.length).toBeLessThanOrEqual(7 * 2);
  });

  it('stop() cancels queued events and supports .ogg overrides per TrackId', () => {
    let now = 0;
    const { sink, rec } = fakeSink();
    const seq = new Sequencer(sink, () => now, { timers: null });
    seq.register(BGM_SECTOR1);
    seq.register(BGM_DEBRIEF);
    seq.play('bgm_sector1');
    now += 0.05;
    seq.tick();
    seq.stop();
    expect(rec.cancels).toBe(1);
    expect(seq.state).toBe('stopped');

    seq.setOggOverride('bgm_debrief', '/music/hangar.ogg');
    const ons = rec.ons.length;
    seq.play('bgm_debrief');
    seq.tick();
    expect(rec.streams).toEqual(['/music/hangar.ogg']);
    expect(rec.ons.length).toBe(ons);
    expect(seq.isStreaming).toBe(true);
    seq.setOggOverride('bgm_debrief', null);
    expect(seq.getOggOverride('bgm_debrief')).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// Tracks
// ---------------------------------------------------------------------------

function pitchClasses(track: TrackData): Set<number> {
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

const scale = (...names: string[]): Set<number> => new Set(names.map((n) => (parseNoteName(`${n}4`) as number) % 12));

describe('FM-rock tracks', () => {
  const cases: [string, TrackData, number, string, number, number, Set<number>][] = [
    // id, track, bpm, key, intro bars, loop bars, allowed pitch classes
    ['bgm_sector1', BGM_SECTOR1, 144, 'D minor', 4, 16, scale('D', 'E', 'F', 'G', 'A', 'Bb', 'C', 'C#')],
    ['bgm_boss1', BGM_BOSS1, 160, 'E Phrygian', 2, 8, scale('E', 'F', 'G', 'A', 'B', 'C', 'D', 'Bb', 'F#')],
    ['bgm_debrief', BGM_DEBRIEF, 118, 'A minor', 0, 8, scale('A', 'B', 'C', 'D', 'E', 'F', 'G', 'G#')],
  ];

  it.each(cases)('%s compiles with the specified tempo, key, form and in-key notes', (id, track, bpm, key, intro, loop, allowed) => {
    expect(track.id).toBe(id);
    expect(track.bpm).toBe(bpm);
    expect(track.key).toBe(key);
    const c = compileTrack(track);
    expect(c.loopStart).toBe(intro * 16);
    expect(c.totalSteps - c.loopStart).toBe(loop * 16);
    for (const ch of track.channels) expect(ch.channel).toBeLessThan(MUSIC_VOICE_COUNT);
    let notes = 0;
    for (const step of c.byStep) {
      for (const n of step) {
        expect(PATCH_BANK[n.patch], n.patch).toBeDefined();
        notes++;
      }
    }
    expect(notes).toBeGreaterThan(loop * 16);
    for (const pc of pitchClasses(track)) expect(allowed.has(pc), `pitch class ${pc}`).toBe(true);
  });

  it('every voice channel is used (bass, lead, brass, chords, kick, snare, PSG)', () => {
    for (const track of [BGM_SECTOR1, BGM_BOSS1, BGM_DEBRIEF]) {
      const used = new Set(compileTrack(track).byStep.flatMap((s) => s.map((n) => n.channel)));
      expect([...used].sort()).toEqual([0, 1, 2, 3, 4, 5, 6]);
    }
  });

  it('renders a full Sector 1 pass offline: finite, bounded, energetic', () => {
    const c = compileTrack(BGM_SECTOR1);
    const core = makeCore();
    const spb = Math.round(c.stepDur * SR);
    let sum = 0;
    let n = 0;
    let peak = 0;
    for (let st = 0; st < 96; st++) {
      for (const note of c.byStep[st] ?? []) {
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
      const buf = renderFrames(core, spb);
      for (const x of buf) {
        expect(Number.isFinite(x)).toBe(true);
        peak = Math.max(peak, Math.abs(x));
        sum += x * x;
        n++;
      }
    }
    expect(peak).toBeLessThanOrEqual(1);
    expect(Math.sqrt(sum / n)).toBeGreaterThan(0.05);
  });
});

describe('AudioEngine StrictMode lifecycle recovery', () => {
  it('allows init() -> dispose() -> init() to create a fresh AudioContext cleanly', async () => {
    let created = 0;
    const closed: number[] = [];
    const makeFakeCtx = () => {
      const id = ++created;
      const node = {
        threshold: { value: 0 },
        knee: { value: 0 },
        ratio: { value: 0 },
        attack: { value: 0 },
        release: { value: 0 },
        gain: { value: 1, setValueAtTime: () => {}, cancelScheduledValues: () => {}, linearRampToValueAtTime: () => {} },
        connect: () => {},
      };
      const ctx = {
        state: 'suspended' as AudioContextState,
        currentTime: 0,
        destination: {},
        addEventListener: () => {},
        createDynamicsCompressor: () => node,
        createGain: () => node,
        audioWorklet: { addModule: async () => {} },
        resume: async () => {
          ctx.state = 'running';
        },
        suspend: async () => {
          ctx.state = 'suspended';
        },
        close: async () => {
          ctx.state = 'closed';
          closed.push(id);
        },
      };
      return ctx as unknown as AudioContext;
    };

    const origNode = globalThis.AudioWorkletNode;
    globalThis.AudioWorkletNode = class {
      port = { postMessage: () => {} };
      connect() {}
      disconnect() {}
    } as unknown as typeof AudioWorkletNode;

    try {
      const engine = new AudioEngine({ createContext: makeFakeCtx, workletUrl: 'data:text/javascript,' });
      let latestUnlocked = true;
      engine.onUnlockChange((u) => {
        latestUnlocked = u;
      });
      await engine.init();
      expect(created).toBe(1);
      await engine.dispose();
      expect(closed).toEqual([1]);
      expect(latestUnlocked).toBe(false);

      // StrictMode remount: second init must create a fresh context instead of returning stale promise!
      await engine.init();
      expect(created).toBe(2);
      const ok = await engine.unlock();
      expect(ok).toBe(true);
      await engine.dispose();
    } finally {
      globalThis.AudioWorkletNode = origNode;
    }
  });

  it('dispose() resets blur/duck state and notifies unlock listeners with false', async () => {
    const makeFakeCtx = () => {
      const param = { value: 1, setValueAtTime: () => {}, cancelScheduledValues: () => {}, setTargetAtTime: () => {} };
      const node = { threshold: param, knee: param, ratio: param, attack: param, release: param, gain: param, connect: () => {} };
      const ctx = {
        state: 'suspended' as AudioContextState,
        currentTime: 0,
        destination: {},
        addEventListener: () => {},
        createDynamicsCompressor: () => node,
        createGain: () => node,
        audioWorklet: { addModule: async () => {} },
        resume: async () => {
          ctx.state = 'running';
        },
        suspend: async () => {
          ctx.state = 'suspended';
        },
        close: async () => {
          ctx.state = 'closed';
        },
      };
      return ctx as unknown as AudioContext;
    };
    const origNode = globalThis.AudioWorkletNode;
    globalThis.AudioWorkletNode = class {
      port = { postMessage: () => {} };
      connect() {}
      disconnect() {}
    } as unknown as typeof AudioWorkletNode;

    try {
      const engine = new AudioEngine({ createContext: makeFakeCtx, workletUrl: 'data:text/javascript,' });
      const events: boolean[] = [];
      engine.onUnlockChange((u) => events.push(u));
      expect(await engine.unlock()).toBe(true);
      expect(engine.isUnlocked).toBe(true);

      await engine.suspendForBlur();
      const internals = engine as unknown as {
        blurred: boolean;
        duckDepthDb: number;
        duckUntil: number;
        duck(d: { db: number; hold: number }): void;
      };
      expect(internals.blurred).toBe(true);
      internals.duck({ db: -6, hold: 0.5 });
      expect(internals.duckDepthDb).toBe(-6);
      expect(internals.duckUntil).toBeGreaterThan(0);
      events.length = 0;

      await engine.dispose();
      expect(internals.blurred).toBe(false);
      expect(internals.duckDepthDb).toBe(0);
      expect(internals.duckUntil).toBe(0);
      expect(engine.isUnlocked).toBe(false);
      expect(events).toEqual([false]);
    } finally {
      globalThis.AudioWorkletNode = origNode;
    }
  });
});

// ---------------------------------------------------------------------------
// v1.0 WT1C-Audio — Sequencer v2, Registry, LRU-2 Streaming, Pan Law, Proc Cap
// ---------------------------------------------------------------------------

describe('Sequencer v2 — loopMode: once, stepsPerBar, channelPatches, tempoScale', () => {
  interface DetailedRecorded {
    ons: { channel: number; patch: string; note: number; time: number }[];
    offs: { channel: number; time: number }[];
    cancels: number;
  }

  function detailedSink(): { sink: SequencerSink; rec: DetailedRecorded } {
    const rec: DetailedRecorded = { ons: [], offs: [], cancels: 0 };
    const sink: SequencerSink = {
      noteOn: (channel, patch, note, _v, _pan, time) => rec.ons.push({ channel, patch, note, time }),
      noteOff: (channel, time) => rec.offs.push({ channel, time }),
      cancelAll: () => {
        rec.cancels++;
      },
    };
    return { sink, rec };
  }

  const makeOneShot = (thenTrack?: TrackId, silent = false): TrackData => ({
    id: 'bgm_victory',
    title: 'Victory Stinger',
    bpm: 120, // stepDur = 0.125s at 16 steps/bar (1 bar = 2.0s)
    key: 'D major',
    loopMode: 'once',
    ...(thenTrack ? { thenTrack } : {}),
    channels: [{ channel: 0, patch: 'lead_heroic', volume: 1, pan: 0 }],
    intro: [
      {
        name: 'fanfare',
        bars: 1,
        patterns: {
          0: silent
            ? '. . . . . . . . . . . . . . . .'
            : 'D5 - . . F#5 - . . A5 - . . D6 - - -',
        },
      },
    ],
    loop: [],
  });

  it('loopMode: once fires onTrackEnd AFTER the last scheduled noteOff passes and never cuts off early or spins forever', () => {
    let now = 0;
    const { sink, rec } = detailedSink();
    const ended: TrackId[] = [];
    const cleared: unknown[] = [];
    const timers: SequencerTimers = {
      setInterval: () => 42,
      clearInterval: (h) => cleared.push(h),
    };
    const seq = new Sequencer(sink, () => now, { timers, onTrackEnd: (id) => ended.push(id) });
    seq.register(makeOneShot());
    seq.play('bgm_victory');

    // Advance until all 4 notes are scheduled (step reaches 16), before final noteOff passes.
    while (rec.offs.length < 4 && now < 3) {
      now += 0.025;
      seq.tick();
    }
    expect(rec.ons).toHaveLength(4);
    expect(rec.offs).toHaveLength(4);
    const lastNoteOff = Math.max(...rec.offs.map((o) => o.time));

    // Just before lastNoteOff: must NOT have fired onTrackEnd or stopped (final note rings cleanly!).
    now = lastNoteOff - 0.002;
    seq.tick();
    expect(ended).toEqual([]);
    expect(seq.state).toBe('playing');
    expect(rec.cancels).toBe(0);

    // Just after lastNoteOff: onTrackEnd fires once, timer stops, sequencer stops cleanly!
    now = lastNoteOff + 0.001;
    seq.tick();
    expect(ended).toEqual(['bgm_victory']);
    expect(seq.state).toBe('stopped');
    expect(seq.currentTrack).toBeNull();
    expect(cleared).toContain(42);

    // Further ticks do not re-fire or schedule extra notes (no silent spin).
    now += 10;
    seq.tick();
    expect(ended).toEqual(['bgm_victory']);
    expect(rec.ons).toHaveLength(4);

    // Silent one-shot track also terminates cleanly after its bar duration without spinning forever.
    now = 0;
    const silentEnded: TrackId[] = [];
    const seq2 = new Sequencer(sink, () => now, { timers: null, onTrackEnd: (id) => silentEnded.push(id) });
    seq2.register(makeOneShot(undefined, true));
    seq2.play('bgm_victory');
    for (let k = 0; k < 120; k++) {
      now += 0.025;
      seq2.tick();
    }
    expect(silentEnded).toEqual(['bgm_victory']);
    expect(seq2.state).toBe('stopped');
  });

  it('loopMode: once + thenTrack transitions automatically to follow-up track after last noteOff', () => {
    let now = 0;
    const { sink, rec } = detailedSink();
    const ended: TrackId[] = [];
    const seq = new Sequencer(sink, () => now, { timers: null, onTrackEnd: (id) => ended.push(id) });
    seq.register(makeOneShot('bgm_debrief'));
    seq.register(BGM_DEBRIEF);
    seq.play('bgm_victory');

    for (let k = 0; k < 120; k++) {
      now += 0.025;
      seq.tick();
    }
    expect(ended).toEqual(['bgm_victory']);
    expect(seq.currentTrack).toBe('bgm_debrief');
    expect(seq.state).toBe('playing');
    // Hangar notes were scheduled after the 4 stinger notes.
    expect(rec.ons.length).toBeGreaterThan(4);
  });

  it('supports stepsPerBar: 12 (12/8 triplet feel: stepDur = 60 / bpm / 3) vs default 16', () => {
    const tripletTrack: TrackData = {
      id: 'bgm_sector2',
      title: 'Triplet Armada',
      bpm: 120,
      key: 'A minor',
      stepsPerBar: 12,
      channels: [{ channel: 0, patch: 'bass_slap', volume: 1, pan: 0 }],
      intro: [],
      loop: [
        {
          name: 'triplet_bar',
          bars: 1,
          patterns: { 0: 'A2 . . C3 . . E3 . . A3 . .' }, // 12 tokens
        },
      ],
    };
    const c12 = compileTrack(tripletTrack);
    expect(c12.stepsPerBar).toBe(12);
    expect(c12.totalSteps).toBe(12);
    expect(c12.stepDur).toBeCloseTo(60 / 120 / 3, 9);

    const c16 = compileTrack(BGM_SECTOR1);
    expect(c16.stepsPerBar).toBe(16);
    expect(c16.stepDur).toBeCloseTo(60 / BGM_SECTOR1.bpm / 4, 9);

    // Scheduling confirms 3-step intervals = 3 * (60/120/3) = 0.5 s per beat.
    let now = 0;
    const { sink, rec } = detailedSink();
    const seq = new Sequencer(sink, () => now, { timers: null });
    seq.register(tripletTrack);
    seq.play('bgm_sector2');
    for (let k = 0; k < 60; k++) {
      now += 0.025;
      seq.tick();
    }
    expect(rec.ons.length).toBeGreaterThanOrEqual(4);
    expect((rec.ons[1]!.time - rec.ons[0]!.time)).toBeCloseTo(0.5, 6);
  });

  it('supports section-level channelPatches overrides dynamically without mutating other sections', () => {
    const switchingTrack: TrackData = {
      id: 'bgm_sector3',
      title: 'Section Switch',
      bpm: 120,
      key: 'D minor',
      channels: [{ channel: 1, patch: 'lead_heroic', volume: 0.9, pan: 0 }],
      intro: [
        {
          name: 'sec_a',
          bars: 1,
          patterns: { 1: 'D5 - . . . . . . . . . . . . . .' },
        },
      ],
      loop: [
        {
          name: 'sec_b_override',
          bars: 1,
          channelPatches: { 1: 'brass_harmony' },
          patterns: { 1: 'A5 - . . . . . . . . . . . . . .' },
        },
        {
          name: 'sec_c_default',
          bars: 1,
          patterns: { 1: 'F5 - . . . . . . . . . . . . . .' },
        },
      ],
    };
    const compiled = compileTrack(switchingTrack);
    expect(compiled.byStep[0]?.[0]?.patch).toBe('lead_heroic');
    expect(compiled.byStep[16]?.[0]?.patch).toBe('brass_harmony');
    expect(compiled.byStep[32]?.[0]?.patch).toBe('lead_heroic');
  });

  it('setTempoScale clamps to [0.75, 1.25] and scales BOTH step dur and noteOff times cleanly', () => {
    const simpleTrack: TrackData = {
      id: 'bgm_boss_act',
      title: 'Tempo Test',
      bpm: 120, // base stepDur = 0.125s
      key: 'E minor',
      channels: [{ channel: 0, patch: 'bass_slap', volume: 1, pan: 0 }],
      intro: [],
      loop: [
        {
          name: 'bar',
          bars: 1,
          patterns: { 0: 'E2 - - - G2 - - - A2 - - - B2 - - -' }, // 4-step notes
        },
      ],
    };

    const measure = (requestedScale: number): { applied: number; stepDelta: number; noteLen: number } => {
      let now = 0;
      const { sink, rec } = detailedSink();
      const seq = new Sequencer(sink, () => now, { timers: null });
      const applied = seq.setTempoScale(requestedScale);
      seq.register(simpleTrack);
      seq.play('bgm_boss_act');
      for (let k = 0; k < 60; k++) {
        now += 0.025;
        seq.tick();
      }
      return {
        applied,
        stepDelta: rec.ons[1]!.time - rec.ons[0]!.time,
        noteLen: rec.offs[0]!.time - rec.ons[0]!.time,
      };
    };

    expect(MIN_TEMPO_SCALE).toBe(0.75);
    expect(MAX_TEMPO_SCALE).toBe(1.25);

    const normal = measure(1.0);
    const fast = measure(2.0); // clamped to 1.25
    const slow = measure(0.2); // clamped to 0.75
    const nanScale = measure(Number.NaN);

    expect(fast.applied).toBe(1.25);
    expect(slow.applied).toBe(0.75);
    expect(nanScale.applied).toBe(1);

    // Base 4-step interval = 0.5s. At 1.25x -> 0.4s; at 0.75x -> 0.6667s.
    expect(normal.stepDelta).toBeCloseTo(0.5, 6);
    expect(fast.stepDelta).toBeCloseTo(0.5 / 1.25, 6);
    expect(slow.stepDelta).toBeCloseTo(0.5 / 0.75, 6);

    // NoteOff duration also scales cleanly (`4 * dur - 0.012`).
    expect(normal.noteLen).toBeCloseTo(0.5 - 0.012, 6);
    expect(fast.noteLen).toBeCloseTo(0.5 / 1.25 - 0.012, 6);
    expect(slow.noteLen).toBeCloseTo(0.5 / 0.75 - 0.012, 6);
  });
});

describe('Track Registry — 18-Track Core + 8-Track Classic Catalog, Sector & Boss Mapping', () => {
  it('maps all 10 Core sectors and all 10 Core bosses cleanly with safe fallbacks', () => {
    expect(trackForSector('sec_1_emerald_foothills')).toBe('bgm_sector1');
    expect(trackForSector('sec_2_azure_armada')).toBe('bgm_sector2');
    expect(trackForSector('sec_3_foundry_rail')).toBe('bgm_sector3');
    expect(trackForSector('sec_4_scorched_dune')).toBe('bgm_sector4');
    expect(trackForSector('sec_5_frostbound_perimeter')).toBe('bgm_sector5');
    expect(trackForSector('sec_6_sky_citadel')).toBe('bgm_sector6');
    expect(trackForSector('sec_7_volcanic_caldera')).toBe('bgm_sector7');
    expect(trackForSector('sec_8_tempest_trench')).toBe('bgm_sector8');
    expect(trackForSector('sec_9_iron_bastion')).toBe('bgm_sector9');
    expect(trackForSector('sec_10_apex_overlord')).toBe('bgm_sector10');
    expect(trackForSector('unknown_sector')).toBe('bgm_sector1');

    expect(trackForBoss('boss_s1_colossus')).toBe('bgm_boss1');
    expect(trackForBoss('boss_s2_dreadnought')).toBe('bgm_boss_act');
    expect(trackForBoss('boss_s3_rail_fortress')).toBe('bgm_boss1');
    expect(trackForBoss('boss_s4_twin_leviathan')).toBe('bgm_boss_act');
    expect(trackForBoss('boss_s5_cryo_carrier')).toBe('bgm_boss1');
    expect(trackForBoss('boss_s6_otakebi')).toBe('bgm_boss_otakebi');
    expect(trackForBoss('boss_s7_magma_behemoth')).toBe('bgm_boss_act');
    expect(trackForBoss('boss_s8_storm_kraken')).toBe('bgm_boss_act');
    expect(trackForBoss('boss_s9_aegis_monolith')).toBe('bgm_boss_otakebi');
    expect(trackForBoss('boss_s10_crimson_sovereign')).toBe('bgm_boss_sovereign');
    expect(trackForBoss('unknown_boss')).toBe('bgm_boss1');

    // Authentic 1990 Fire Shark Classic: stages and bosses share uninterrupted stage themes.
    expect(trackForSector('classic_s1')).toBe('bgm_classic_s1');
    expect(trackForSector('classic_s2')).toBe('bgm_classic_s2');
    expect(trackForSector('classic_s10')).toBe('bgm_classic_s5');
    expect(trackForBoss('boss_c2_gantry')).toBe('bgm_classic_s2');
    expect(trackForBoss('boss_c6_super_bomber')).toBe('bgm_classic_s1');
    expect(trackForBoss('boss_c10_mega_fortress')).toBe('bgm_classic_s5');
  });

  it('provides a valid compilable FmTrackDef for all 26 canonical TrackIds (18 Core + 8 Classic) with zero missing patches', () => {
    expect(CORE_TRACK_IDS).toHaveLength(18);
    expect(ALL_TRACK_IDS).toHaveLength(26);
    for (const id of ALL_TRACK_IDS) {
      const def = getTrackDef(id);
      expect(def.id).toBe(id);
      if (isStreamTrack(def)) {
        const compiled = compileStreamTrack(def);
        expect(compiled.events.length).toBeGreaterThan(0);
        for (const p of def.patchTable) {
          expect(CLASSIC_FM_PATCHES[p], `${id} → ${p}`).toBeDefined();
        }
      } else {
        const compiled = compileTrack(def);
        expect(compiled.totalSteps).toBeGreaterThan(0);
        for (const step of compiled.byStep) {
          for (const n of step) {
            expect(PATCH_BANK[n.patch], `${id} → ${n.patch}`).toBeDefined();
          }
        }
      }
    }
    expect(getTrackDef('bgm_victory').loopMode).toBe('once');
    expect(getTrackDef('bgm_victory').thenTrack).toBe('bgm_debrief');
    expect(getTrackDef('bgm_gameover').loopMode).toBe('once');
    expect(getTrackDef('bgm_gameover').thenTrack).toBe('bgm_debrief');
  });
});

describe('AudioEngine v1.0 — LRU-2 .ogg Streaming, 20ms Fade, Zero Speculative 404 & Blob-URL Fallback', () => {
  interface MockBufferSource {
    buffer: AudioBuffer | null;
    loop: boolean;
    loopStart: number;
    loopEnd: number;
    playbackRate: { value: number };
    onended: (() => void) | null;
    started: boolean;
    stoppedAt: number | undefined;
    disconnected: boolean;
    connect: () => void;
    disconnect: () => void;
    start: () => void;
    stop: (when?: number) => void;
  }

  interface MockGainNode {
    gain: {
      value: number;
      setValueAtTimeCalls: [number, number][];
      linearRampCalls: [number, number][];
      cancelCalls: number[];
      setValueAtTime: (v: number, t: number) => void;
      linearRampToValueAtTime: (v: number, t: number) => void;
      cancelScheduledValues: (t: number) => void;
      setTargetAtTime: (v: number, t: number, tc: number) => void;
    };
    disconnected: boolean;
    connect: () => void;
    disconnect: () => void;
  }

  function makeStreamHarness(opts: {
    addModule?: (url: string | URL) => Promise<void>;
    decodeAudioData?: (buf: ArrayBuffer) => Promise<AudioBuffer>;
  } = {}) {
    const sources: MockBufferSource[] = [];
    const gains: MockGainNode[] = [];
    const makeGain = (): MockGainNode => {
      const g: MockGainNode = {
        gain: {
          value: 1,
          setValueAtTimeCalls: [],
          linearRampCalls: [],
          cancelCalls: [],
          setValueAtTime(v, t) {
            this.setValueAtTimeCalls.push([v, t]);
          },
          linearRampToValueAtTime(v, t) {
            this.linearRampCalls.push([v, t]);
          },
          cancelScheduledValues(t) {
            this.cancelCalls.push(t);
          },
          setTargetAtTime() {},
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
    const ctx = {
      state: 'suspended' as AudioContextState,
      currentTime: 5,
      destination: {},
      addEventListener: () => {},
      createDynamicsCompressor: () => comp,
      createGain: makeGain,
      createBufferSource: (): MockBufferSource => {
        const src: MockBufferSource = {
          buffer: null,
          loop: false,
          loopStart: 0,
          loopEnd: 0,
          playbackRate: { value: 1 },
          onended: null,
          started: false,
          stoppedAt: undefined,
          disconnected: false,
          connect() {},
          disconnect() {
            this.disconnected = true;
          },
          start() {
            this.started = true;
          },
          stop(when?: number) {
            this.stoppedAt = when;
          },
        };
        sources.push(src);
        return src;
      },
      decodeAudioData: opts.decodeAudioData ?? (async (buf: ArrayBuffer) => ({ byteLength: buf.byteLength }) as unknown as AudioBuffer),
      audioWorklet: { addModule: opts.addModule ?? (async () => {}) },
      resume: async () => {
        ctx.state = 'running';
      },
      suspend: async () => {
        ctx.state = 'suspended';
      },
      close: async () => {
        ctx.state = 'closed';
      },
    };
    return { ctx: ctx as unknown as AudioContext, rawCtx: ctx, sources, gains };
  }

  const flushMicrotasks = async (): Promise<void> => {
    for (let i = 0; i < 10; i++) await Promise.resolve();
  };

  it('makes ZERO speculative 404 fetches across all 13 TrackIds by default (100% FM)', async () => {
    const origNode = globalThis.AudioWorkletNode;
    const origFetch = globalThis.fetch;
    const fetchedUrls: string[] = [];
    globalThis.AudioWorkletNode = class {
      port = { postMessage: () => {} };
      connect() {}
      disconnect() {}
    } as unknown as typeof AudioWorkletNode;
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      fetchedUrls.push(String(input));
      return new Response(null, { status: 404 });
    }) as typeof fetch;

    try {
      const h = makeStreamHarness();
      const engine = new AudioEngine({
        createContext: () => h.ctx,
        workletUrl: 'data:text/javascript,',
        sequencerTimers: null,
      });
      await engine.unlock();
      for (const id of ALL_TRACK_IDS) {
        engine.playMusic(id);
        engine.sequencer.tick();
      }
      await flushMicrotasks();
      expect(fetchedUrls).toEqual([]);
      expect(engine.decodedCacheSize).toBe(0);
      await engine.dispose();
    } finally {
      globalThis.AudioWorkletNode = origNode;
      globalThis.fetch = origFetch;
    }
  });

  it('LRU-2 decoded AudioBuffer cache evicts oldest beyond 2 tracks, supports .ogg -> .m4a fallbackUrls, 20ms fade, loop points & onended', async () => {
    const origNode = globalThis.AudioWorkletNode;
    const origFetch = globalThis.fetch;
    const fetchedUrls: string[] = [];
    globalThis.AudioWorkletNode = class {
      port = { postMessage: () => {} };
      connect() {}
      disconnect() {}
    } as unknown as typeof AudioWorkletNode;
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      fetchedUrls.push(url);
      if (url.endsWith('.ogg') && url.includes('sector2')) {
        return new Response(null, { status: 404 });
      }
      return {
        ok: true,
        status: 200,
        arrayBuffer: async () => new ArrayBuffer(16),
      } as unknown as Response;
    }) as typeof fetch;

    try {
      expect(MAX_DECODED_STREAM_CACHE).toBe(2);
      expect(STREAM_FADE_S).toBe(0.02);
      const h = makeStreamHarness();
      const engine = new AudioEngine({
        createContext: () => h.ctx,
        workletUrl: 'data:text/javascript,',
        sequencerTimers: null,
      });
      await engine.unlock();

      // Track 1: .ogg succeeds and enters LRU-2 cache.
      engine.setTrackOverride('bgm_sector1', {
        url: '/audio/sector1.ogg',
        loop: true,
        loopStartSec: 1.5,
        loopEndSec: 32.0,
      });
      engine.playMusic('bgm_sector1');
      await flushMicrotasks();
      expect(engine.decodedCacheKeys).toEqual(['/audio/sector1.ogg']);
      expect(h.sources[0]?.loop).toBe(true);
      expect(h.sources[0]?.loopStart).toBe(1.5);
      expect(h.sources[0]?.loopEnd).toBe(32.0);
      const s1Gain = h.gains[h.gains.length - 1]!;

      // Track 2: .ogg returns 404 -> falls back cleanly to .m4a! Also fades Track 1 over 20 ms!
      engine.setTrackOverride('bgm_sector2', {
        url: '/audio/sector2.ogg',
        fallbackUrls: ['/audio/sector2.m4a'],
        loop: true,
      });
      h.rawCtx.currentTime = 10;
      engine.playMusic('bgm_sector2');
      await flushMicrotasks();
      expect(fetchedUrls).toEqual(['/audio/sector1.ogg', '/audio/sector2.ogg', '/audio/sector2.m4a']);
      expect(engine.decodedCacheKeys).toEqual(['/audio/sector1.ogg', '/audio/sector2.m4a']);
      // Track 1 faded over 20ms (`10 + 0.02`) before stopping!
      expect(s1Gain.gain.linearRampCalls).toEqual([[0, 10.02]]);
      expect(h.sources[0]?.stoppedAt).toBeCloseTo(10.02, 6);

      // Re-access Track 1 so Track 1 becomes MRU and Track 2 becomes LRU (no re-fetch!).
      const fetchCountBeforeReuse = fetchedUrls.length;
      h.rawCtx.currentTime = 12;
      engine.playMusic('bgm_sector1');
      await flushMicrotasks();
      expect(fetchedUrls.length).toBe(fetchCountBeforeReuse);
      expect(engine.decodedCacheKeys).toEqual(['/audio/sector2.m4a', '/audio/sector1.ogg']);

      // Track 3 (one-shot with onended): evicts LRU Track 2 (/audio/sector2.m4a), retaining Track 1 + Track 3!
      let onendedFired = 0;
      const victoryOverride: OggTrackOverride = {
        url: '/audio/victory.ogg',
        loop: false,
        onended: () => {
          onendedFired++;
        },
      };
      engine.setTrackOverride('bgm_victory', victoryOverride);
      engine.setTempoScale(1.2);
      h.rawCtx.currentTime = 15;
      engine.playMusic('bgm_victory');
      await flushMicrotasks();
      expect(engine.decodedCacheSize).toBe(2);
      expect(engine.decodedCacheKeys).toEqual(['/audio/sector1.ogg', '/audio/victory.ogg']);

      const victorySrc = h.sources[h.sources.length - 1]!;
      expect(victorySrc.loop).toBe(false);
      expect(victorySrc.playbackRate.value).toBe(1.2);
      // Natural end triggers onended and transitions automatically to bgm_debrief (FM)!
      victorySrc.onended?.();
      expect(onendedFired).toBe(1);
      expect(engine.sequencer.currentTrack).toBe('bgm_debrief');
      expect(engine.sequencer.isStreaming).toBe(false);

      await engine.dispose();
      expect(engine.decodedCacheSize).toBe(0);
    } finally {
      globalThis.AudioWorkletNode = origNode;
      globalThis.fetch = origFetch;
    }
  });

  it('keeps gesture listeners after both worklet URLs fail, then starts pending music on the next gesture', async () => {
    const calls: string[] = [];
    const h = makeStreamHarness({
      addModule: async url => {
        calls.push(String(url));
        if (calls.length <= 2) throw new Error('transient module failure');
      },
    });
    // Browsers can fire statechange before either addModule promise settles.
    const events = new EventTarget();
    h.ctx.addEventListener = events.addEventListener.bind(events);
    h.rawCtx.resume = async () => {
      h.rawCtx.state = 'running';
      events.dispatchEvent(new Event('statechange'));
    };
    const posted: WorkletInMessage[] = [];
    vi.stubGlobal('AudioWorkletNode', class {
      port = { postMessage: (msg: WorkletInMessage) => posted.push(msg) };
      connect() {}
      disconnect() {}
    });
    const engine = new AudioEngine({
      createContext: () => h.ctx, workletUrl: '/worklet.js', workletFallbackSource: '// fallback', sequencerTimers: null,
    });
    const gestures = new EventTarget();
    const detach = vi.spyOn(gestures, 'removeEventListener');
    const unlock = vi.spyOn(engine, 'unlock');
    const changes: boolean[] = [];
    engine.onUnlockChange(state => changes.push(state));
    engine.attachUnlockListeners(gestures);
    engine.playMusic('bgm_sector1');
    try {
      gestures.dispatchEvent(new Event('pointerdown'));
      expect(await unlock.mock.results[0]!.value).toBe(false);
      expect(h.ctx.state).toBe('running');
      expect(calls).toEqual(['/worklet.js', expect.stringMatching(/^blob:/)]);
      expect(engine.isUnlocked).toBe(false);
      expect(changes).toEqual([false]);
      expect(detach).not.toHaveBeenCalled();
      expect(engine.sequencer.state).toBe('stopped');
      expect(posted).toEqual([]);

      gestures.dispatchEvent(new Event('keydown'));
      expect(await unlock.mock.results[1]!.value).toBe(true);
      expect(changes).toEqual([false, true]);
      expect(detach).toHaveBeenCalledTimes(4);
      expect(engine.sequencer.state).toBe('playing');
      expect(engine.sequencer.currentTrack).toBe('bgm_sector1');
      expect(posted.some(m => m.type === 'batch' && m.messages.some(n => n.type === 'noteOn'))).toBe(true);
      gestures.dispatchEvent(new Event('touchend'));
      expect(unlock).toHaveBeenCalledTimes(2);
      expect(calls).toHaveLength(3);
    } finally {
      await engine.dispose();
      vi.unstubAllGlobals();
    }
  });

  it('caps permanent worklet failures while Classic audio keeps playing', async () => {
    const addModule = vi.fn(async () => { throw new Error('worklet blocked'); });
    const h = makeStreamHarness({ addModule, decodeAudioData: async () => ({ duration: 10 }) as AudioBuffer });
    vi.stubGlobal('fetch', async () => new Response(new ArrayBuffer(2)));
    const engine = new AudioEngine({
      createContext: () => h.ctx, workletUrl: '/worklet.js', workletFallbackSource: '// fallback', sequencerTimers: null,
    });
    const gestures = new EventTarget();
    const unlock = vi.spyOn(engine, 'unlock');
    engine.attachUnlockListeners(gestures);
    try {
      engine.setTrackOverride('bgm_classic_s1', '/stage.ogg');
      engine.playMusic('bgm_classic_s1');
      for (let i = 0; i < 10; i++) {
        gestures.dispatchEvent(new Event('keydown'));
        await unlock.mock.results.at(-1)!.value;
      }
      expect(unlock).toHaveBeenCalledTimes(3);
      expect(await engine.unlock()).toBe(true);
      expect(addModule).toHaveBeenCalledTimes(6); // primary + Blob for each attempt
      expect(engine.sequencer.isStreaming).toBe(true);
      expect(h.sources.some(src => src.started)).toBe(true);
    } finally {
      await engine.dispose();
      vi.unstubAllGlobals();
    }
  });

  it.each([true, false])('unlocks without a worklet only when Classic playback starts (decode succeeds = %s)', async success => {
    const h = makeStreamHarness({
      addModule: async () => { throw new Error('worklet unavailable'); },
      decodeAudioData: async () => {
        if (!success) throw new Error('codec unavailable');
        return { duration: 10 } as AudioBuffer;
      },
    });
    vi.stubGlobal('fetch', async () => new Response(new ArrayBuffer(2)));
    const engine = new AudioEngine({
      createContext: () => h.ctx, workletUrl: 'data:text/javascript,', sequencerTimers: null,
    });
    try {
      engine.setTrackOverride('bgm_classic_s1', '/stage.ogg');
      engine.playMusic('bgm_classic_s1');
      expect(await engine.unlock()).toBe(success);
      expect(h.sources.some(src => src.started)).toBe(success);
      expect(engine.sequencer.isStreaming).toBe(success);
      engine.playMusic('bgm_sector1');
      expect(engine.isUnlocked).toBe(false);
      expect(engine.sequencer.state).toBe('stopped');
    } finally {
      await engine.dispose();
      vi.unstubAllGlobals();
    }
  });

  it('ignores the previous boss note key-off after acceleration but releases its successor on time', async () => {
    const h = makeStreamHarness();
    h.rawCtx.currentTime = 0;
    const core = makeCore();
    vi.stubGlobal('AudioWorkletNode', class {
      port = { postMessage: (msg: WorkletInMessage) => core.handleMessage(msg) };
      connect() {}
      disconnect() {}
    });
    const engine = new AudioEngine({ createContext: () => h.ctx, workletUrl: 'stub', sequencerTimers: null });
    try {
      await engine.unlock();
      engine.sequencer.register({
        ...BGM_BOSS_ACT, bpm: 120, intro: [], stepsPerBar: 16,
        channels: [{ channel: 0, patch: 'brass_harmony', volume: 1, pan: 0 }],
        loop: [{ name: 'hold', bars: 1, patterns: { 0: 'C4 - - - D4 - - - . . . . . . . .' } }],
      });
      engine.playMusic('bgm_boss_act');
      engine.setTempoScale(1.25);
      const advance = (ticks: number) => {
        for (let i = 0; i < ticks; i++) {
          core.render(SR / 40);
          h.rawCtx.currentTime = core.frame / SR;
          engine.sequencer.tick();
        }
      };
      advance(22); // D4 at 475 ms, stale C4 key-off at 538 ms
      expect(core.voices[0]).toMatchObject({ active: true, note: 62, generation: 2, released: false });
      advance(13); // D4 key-off at 863 ms
      expect(core.voices[0]!.released).toBe(true);
    } finally {
      await engine.dispose();
      vi.unstubAllGlobals();
    }
  });

  it('Blob-URL audioWorklet.addModule() fallback revokes Blob URL on both success & failure and clears rejected initPromise for retry', async () => {
    const origNode = globalThis.AudioWorkletNode;
    const origCreate = URL.createObjectURL;
    const origRevoke = URL.revokeObjectURL;
    globalThis.AudioWorkletNode = class {
      port = { postMessage: () => {} };
      connect() {}
      disconnect() {}
    } as unknown as typeof AudioWorkletNode;

    const createdBlobs: string[] = [];
    const revokedBlobs: string[] = [];
    URL.createObjectURL = (() => {
      const id = `blob:test-${createdBlobs.length + 1}`;
      createdBlobs.push(id);
      return id;
    }) as typeof URL.createObjectURL;
    URL.revokeObjectURL = ((u: string) => {
      revokedBlobs.push(u);
    }) as typeof URL.revokeObjectURL;

    try {
      // Case 1: primary fails, Blob fallback succeeds -> Blob URL revoked after resolve.
      const calls1: string[] = [];
      const h1 = makeStreamHarness({
        addModule: async (url) => {
          const s = String(url);
          calls1.push(s);
          if (!s.startsWith('blob:')) throw new Error('protocol blocked');
        },
      });
      const engine1 = new AudioEngine({
        createContext: () => h1.ctx,
        workletUrl: 'tauri://localhost/fmWorklet.js',
        workletFallbackSource: 'registerProcessor("fire-sharker-fm", class {});',
        sequencerTimers: null,
      });
      await engine1.init();
      expect(calls1).toEqual(['tauri://localhost/fmWorklet.js', 'blob:test-1']);
      expect(revokedBlobs).toEqual(['blob:test-1']);
      await engine1.dispose();

      // Case 2: BOTH primary and Blob fail on attempt 1 -> Blob URL revoked AND rejected initPromise cleared so retry succeeds!
      let attempt = 0;
      const h2 = makeStreamHarness({
        addModule: async (url) => {
          const s = String(url);
          if (attempt === 0) {
            throw new Error(`transient fail on ${s}`);
          }
          if (!s.startsWith('blob:')) throw new Error('primary still blocked');
        },
      });
      const engine2 = new AudioEngine({
        createContext: () => h2.ctx,
        workletUrl: 'tauri://localhost/fmWorklet.js',
        workletFallbackSource: 'registerProcessor("fire-sharker-fm", class {});',
        sequencerTimers: null,
      });
      await expect(engine2.init()).rejects.toThrow('transient fail');
      expect(revokedBlobs).toEqual(['blob:test-1', 'blob:test-2']);

      // Retry after cleared initPromise succeeds cleanly!
      attempt = 1;
      await engine2.init();
      expect(revokedBlobs).toEqual(['blob:test-1', 'blob:test-2', 'blob:test-3']);
      await engine2.dispose();
    } finally {
      globalThis.AudioWorkletNode = origNode;
      URL.createObjectURL = origCreate;
      URL.revokeObjectURL = origRevoke;
    }
  });

  it('Classic OST streaming: enforces 1.0x playbackRate lock, override gain, stale-fetch race guard, pause/resume offset preservation, prewarm cache, and silent FM fallback', async () => {
    expect(isClassicTrackId('bgm_classic_s1')).toBe(true);
    expect(isClassicTrackId('bgm_classic_clear')).toBe(true);
    expect(isClassicTrackId('bgm_classic_gameover')).toBe(true);
    expect(isClassicTrackId('bgm_sector1')).toBe(false);
    expect(isClassicTrackId('bgm_victory')).toBe(false);
    expect(isClassicTrackId(null)).toBe(false);

    interface DetailedSource {
      buffer: AudioBuffer | null;
      loop: boolean;
      loopStart: number;
      loopEnd: number;
      playbackRate: { value: number };
      onended: (() => void) | null;
      startArgs: [number | undefined, number | undefined][];
      stoppedAt: number | undefined;
      stopped: boolean;
      disconnected: boolean;
      connect: () => void;
      disconnect: () => void;
      start: (when?: number, offset?: number) => void;
      stop: (when?: number) => void;
    }

    const sources: DetailedSource[] = [];
    const gains: { gain: { value: number; setValueAtTime: () => void; linearRampToValueAtTime: () => void; cancelScheduledValues: () => void; setTargetAtTime: () => void }; connect: () => void; disconnect: () => void }[] = [];
    const rawCtx = {
      state: 'suspended' as AudioContextState,
      currentTime: 0,
      destination: {},
      addEventListener: () => {},
      createDynamicsCompressor: () => ({
        threshold: { value: 0 },
        knee: { value: 0 },
        ratio: { value: 0 },
        attack: { value: 0 },
        release: { value: 0 },
        connect() {},
      }),
      createGain: () => {
        const g = {
          gain: {
            value: 1,
            setValueAtTime() {},
            linearRampToValueAtTime() {},
            cancelScheduledValues() {},
            setTargetAtTime() {},
          },
          connect() {},
          disconnect() {},
        };
        gains.push(g);
        return g;
      },
      createBufferSource: (): DetailedSource => {
        const src: DetailedSource = {
          buffer: null,
          loop: false,
          loopStart: 0,
          loopEnd: 0,
          playbackRate: { value: 1 },
          onended: null,
          startArgs: [],
          stoppedAt: undefined,
          stopped: false,
          disconnected: false,
          connect() {},
          disconnect() {
            this.disconnected = true;
          },
          start(when?: number, offset?: number) {
            this.startArgs.push([when, offset]);
          },
          stop(when?: number) {
            this.stopped = true;
            this.stoppedAt = when;
          },
        };
        sources.push(src);
        return src;
      },
      decodeAudioData: async (buf: ArrayBuffer) => ({ byteLength: buf.byteLength, duration: 100 } as unknown as AudioBuffer),
      audioWorklet: { addModule: async () => {} },
      resume: async () => {
        rawCtx.state = 'running';
      },
      suspend: async () => {
        rawCtx.state = 'suspended';
      },
      close: async () => {
        rawCtx.state = 'closed';
      },
    };

    const origNode = globalThis.AudioWorkletNode;
    const origFetch = globalThis.fetch;
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const fetchedUrls: string[] = [];
    const slowResolvers: ((res: Response) => void)[] = [];

    globalThis.AudioWorkletNode = class {
      port = { postMessage: () => {} };
      connect() {}
      disconnect() {}
    } as unknown as typeof AudioWorkletNode;

    globalThis.fetch = ((input: RequestInfo | URL) => {
      const url = String(input);
      fetchedUrls.push(url);
      if (url.includes('missing')) {
        return Promise.resolve(new Response(null, { status: 404 }));
      }
      if (url.includes('slow_s1')) {
        return new Promise<Response>((resolve) => {
          slowResolvers.push(resolve);
        });
      }
      return Promise.resolve({
        ok: true,
        status: 200,
        arrayBuffer: async () => new ArrayBuffer(32),
      } as unknown as Response);
    }) as typeof fetch;

    try {
      const engine = new AudioEngine({
        createContext: () => rawCtx as unknown as AudioContext,
        workletUrl: 'data:text/javascript,',
        sequencerTimers: null,
        maxDecodedCache: 7,
      });
      await engine.unlock();

      // 1. Stale-fetch race guard: slow bgm_classic_s1 starts fetching, then caller rapidly switches to bgm_classic_s2.
      engine.setTrackOverride('bgm_classic_s1', {
        url: '/audio/classic/slow_s1.ogg',
        loop: true,
        loopStartSec: 10,
        loopEndSec: 90,
        gain: 0.82,
      });
      engine.setTrackOverride('bgm_classic_s2', {
        url: '/audio/classic/bgm_classic_s2.ogg',
        loop: true,
        loopStartSec: 2,
        loopEndSec: 45,
        gain: 0.82,
      });
      engine.setTrackOverride('bgm_classic_s3', {
        url: '/audio/classic/missing_s3.ogg',
        loop: true,
        gain: 0.82,
      });

      rawCtx.currentTime = 1.0;
      engine.playMusic('bgm_classic_s1');
      // Switch to s2 BEFORE slow_s1 resolves!
      rawCtx.currentTime = 1.5;
      engine.playMusic('bgm_classic_s2');
      await flushMicrotasks();
      expect(sources).toHaveLength(1);
      const s2Src = sources[0]!;
      expect(s2Src.loop).toBe(true);
      expect(s2Src.loopStart).toBe(2);
      expect(s2Src.loopEnd).toBe(45);
      // Override gain (0.82) applied cleanly on streamGain.
      expect(gains[gains.length - 1]!.gain.value).toBeCloseTo(0.82, 6);

      // Now let the stale slow_s1 fetch resolve — it MUST NOT start a new AudioBufferSourceNode or stop s2!
      expect(slowResolvers).toHaveLength(1);
      slowResolvers[0]!({
        ok: true,
        status: 200,
        arrayBuffer: async () => new ArrayBuffer(64),
      } as unknown as Response);
      await flushMicrotasks();
      expect(sources).toHaveLength(1);
      expect(s2Src.stopped).toBe(false);

      // 2. Classic 1.0x playbackRate lock: calling setTempoScale(1.25) NEVER speeds up Classic streaming audio!
      engine.setTempoScale(1.25);
      expect(s2Src.playbackRate.value).toBe(1);

      // Switching to s1 now hits the decoded cache instantaneously (zero re-fetch!) and STILL stays locked at 1.0x!
      const fetchesBeforeS1Reuse = fetchedUrls.length;
      rawCtx.currentTime = 5.0;
      engine.playMusic('bgm_classic_s1');
      await flushMicrotasks();
      expect(fetchedUrls.length).toBe(fetchesBeforeS1Reuse);
      expect(sources).toHaveLength(2);
      const s1Src = sources[1]!;
      expect(s1Src.playbackRate.value).toBe(1);
      expect(s1Src.loopStart).toBe(10);
      expect(s1Src.loopEnd).toBe(90);

      // 3. Pause / resume exact offset preservation (including wrap across loopEndSec -> loopStartSec)!
      // s1 started at currentTime=5.0 (offset 0), advance to currentTime=100.0 => elapsed=95.0s
      // With loop [10..90] (length 80s): 10 + ((95 - 10) % 80) = 15.0s!
      rawCtx.currentTime = 100.0;
      engine.pauseMusic();
      expect(s1Src.stopped).toBe(true);
      expect(engine.streamOffsetSec).toBeCloseTo(15.0, 6);

      // Advance clock 30s while paused — resume MUST start from exact saved offset 15.0s!
      rawCtx.currentTime = 130.0;
      engine.resumeMusic();
      await flushMicrotasks();
      expect(sources).toHaveLength(3);
      const resumedSrc = sources[2]!;
      expect(resumedSrc.startArgs).toEqual([[0, 15]]);
      expect(resumedSrc.playbackRate.value).toBe(1);

      // Blur suspend/resume also preserves exact offset!
      rawCtx.currentTime = 134.25; // +4.25s => 19.25s
      await engine.suspendForBlur();
      expect(engine.streamOffsetSec).toBeCloseTo(19.25, 6);
      rawCtx.currentTime = 150.0;
      await engine.resumeFromBlur();
      await flushMicrotasks();
      expect(sources).toHaveLength(4);
      expect(sources[3]!.startArgs).toEqual([[0, 19.25]]);

      // 3b. Council P1 regression: switching tracks while blurred MUST start the newly requested track cleanly once on focus!
      rawCtx.currentTime = 155.0;
      await engine.suspendForBlur();
      const sourcesBeforeBlurSwitch = sources.length;
      engine.playMusic('bgm_classic_s2'); // requested while suspended/blurred
      await flushMicrotasks();
      expect(sources.length).toBe(sourcesBeforeBlurSwitch); // stays silent while blurred
      rawCtx.currentTime = 160.0;
      await engine.resumeFromBlur();
      await flushMicrotasks();
      expect(sources.length).toBe(sourcesBeforeBlurSwitch + 1); // bgm_classic_s2 started EXACTLY once!
      expect(engine.sequencer.currentTrack).toBe('bgm_classic_s2');
      expect(engine.sequencer.state).toBe('playing');
      expect(engine.sequencer.isStreaming).toBe(true);
      expect(sources[sources.length - 1]!.startArgs).toEqual([[undefined, undefined]]);
      expect(sources[sources.length - 1]!.playbackRate.value).toBe(1);

      // 4. Clean automatic FM fallback on fetch 404 with ZERO noisy console.warn in Vitest!
      engine.playMusic('bgm_classic_s3');
      await flushMicrotasks();
      expect(warnSpy).not.toHaveBeenCalled();
      expect(engine.sequencer.currentTrack).toBe('bgm_classic_s3');
      expect(engine.sequencer.isStreaming).toBe(false);
      expect(engine.sequencer.state).toBe('playing');

      // 5. prewarmTrack() caches a track without starting playback, and maxDecodedCache: 7 retains all cached buffers!
      engine.setTrackOverride('bgm_classic_s4', { url: '/audio/classic/bgm_classic_s4.ogg', loop: true });
      const sourcesBeforePrewarm = sources.length;
      expect(await engine.prewarmTrack('bgm_classic_s4')).toBe(true);
      expect(sources.length).toBe(sourcesBeforePrewarm);
      expect(engine.decodedCacheKeys).toContain('/audio/classic/bgm_classic_s4.ogg');
      expect(engine.decodedCacheKeys).toContain('/audio/classic/slow_s1.ogg');
      expect(engine.decodedCacheKeys).toContain('/audio/classic/bgm_classic_s2.ogg');

      await engine.dispose();
    } finally {
      warnSpy.mockRestore();
      globalThis.AudioWorkletNode = origNode;
      globalThis.fetch = origFetch;
    }
  });
});

describe('SfxRouter v1.0 — Canonical SfxId, Safe Pan Law, Proc Cap & New Events', () => {
  it('unifies SfxIdV2 into canonical SfxId', () => {
    const v2: SfxIdV2 = 'weapon_level_max';
    const canonical: SfxId = v2;
    expect(SFX_BANK[canonical].id).toBe('weapon_level_max');
  });

  it('enforces xFx > 0 && step.pan === 0 pan law: xFx = 0 stays centered, ±0.45 range, authored step.pan preserved', () => {
    expect(MAX_EVENT_PAN).toBe(0.45);
    expect(panFromXFx(undefined)).toBe(0);
    expect(panFromXFx(0)).toBe(0);
    expect(panFromXFx(-100)).toBe(0);
    expect(panFromXFx(AUDIO_PLAYFIELD_W_FX / 2)).toBeCloseTo(0, 6);
    expect(panFromXFx(1)).toBeCloseTo(-0.45, 3);
    expect(panFromXFx(AUDIO_PLAYFIELD_W_FX)).toBeCloseTo(0.45, 6);
    expect(panFromXFx(AUDIO_PLAYFIELD_W_FX * 2)).toBeCloseTo(0.45, 6);

    const r = new SfxRouter();
    // Non-positional boss_warning at xFx = 0 must NOT pan hard-left!
    const warn = r.route([ev('boss_warning', { xFx: 0 })], 0);
    expect(warn.triggers[0]?.pan).toBe(0);

    // Positional explosion on right edge pans to +0.45.
    const expRight = r.route([ev('enemy_destroyed', { size: 'small', xFx: AUDIO_PLAYFIELD_W_FX })], 1);
    expect(expRight.triggers[0]?.pan).toBeCloseTo(0.45, 6);

    // Positional hit near left edge pans to ~ -0.45.
    const hitLeft = r.route([ev('enemy_hit', { xFx: 1 })], 2);
    expect(hitLeft.triggers[0]?.pan).toBeCloseTo(-0.45, 3);

    // Authored stereo spread (step.pan !== 0) is preserved verbatim in FmSynthCore!
    const coreCentered = makeCore();
    coreCentered.triggerSfx('shield_shatter', 1, 0, 0);
    const corePanned = makeCore();
    corePanned.triggerSfx('shield_shatter', 1, 0, 0.45);
    // Step 0 of shield_shatter has step.pan === 0 (psg_glass_crash) -> receives event pan (+0.45: gainR > gainL).
    const glassCentered = coreCentered.voices[SFX_VOICE_FIRST]!;
    const glassPanned = corePanned.voices[SFX_VOICE_FIRST]!;
    expect(glassCentered.gainL).toBeCloseTo(glassCentered.gainR, 6);
    expect(glassPanned.gainR).toBeGreaterThan(glassPanned.gainL);
    // Steps 1 & 2 of shield_shatter have authored step.pan = -0.2 & +0.2 -> preserved identically!
    const alarmLeftCentered = coreCentered.voices[SFX_VOICE_FIRST + 1]!;
    const alarmLeftPanned = corePanned.voices[SFX_VOICE_FIRST + 1]!;
    expect(alarmLeftPanned.gainL).toBeCloseTo(alarmLeftCentered.gainL, 9);
    expect(alarmLeftPanned.gainR).toBeCloseTo(alarmLeftCentered.gainR, 9);
    const alarmRightCentered = coreCentered.voices[SFX_VOICE_FIRST + 2]!;
    const alarmRightPanned = corePanned.voices[SFX_VOICE_FIRST + 2]!;
    expect(alarmRightPanned.gainL).toBeCloseTo(alarmRightCentered.gainL, 9);
    expect(alarmRightPanned.gainR).toBeCloseTo(alarmRightCentered.gainR, 9);
  });

  it('enforces global proc sliding window cap: MAX_PROCS_PER_WINDOW = 2 per 100 ms across arc/napalm/flak', () => {
    expect(MAX_PROCS_PER_WINDOW).toBe(2);
    expect(PROC_WINDOW_S).toBe(0.1);
    expect(SFX_BANK.proc_arc_chain.category).toBe('proc');
    expect(SFX_BANK.proc_napalm_ignite.category).toBe('proc');
    expect(SFX_BANK.proc_flak_burst.category).toBe('proc');

    const r = new SfxRouter();
    // 1st proc at t = 0.00 -> admitted
    expect(r.route([ev('evolution_proc', { kind: 'arc_chain' })], 0).triggers.map((t) => t.sfx)).toEqual(['proc_arc_chain']);
    // 2nd proc at t = 0.04 -> admitted (mixed kind!)
    expect(r.route([ev('evolution_proc', { kind: 'napalm_ignite' })], 0.04).triggers.map((t) => t.sfx)).toEqual(['proc_napalm_ignite']);
    // 3rd proc at t = 0.08 -> dropped (2 already in [0.00, 0.08] < 100ms)
    expect(r.route([ev('evolution_proc', { kind: 'flak_burst' })], 0.08).triggers).toHaveLength(0);
    expect(r.activeProcs(0.08)).toBe(2);
    // At t = 0.10 -> t=0.00 expired, t=0.04 still inside window -> 1 slot open, admitted!
    expect(r.route([ev('evolution_proc', { kind: 'flak_burst' })], 0.1).triggers.map((t) => t.sfx)).toEqual(['proc_flak_burst']);
    // At t = 0.12 -> t=0.04 & t=0.10 both within 100ms -> dropped!
    expect(r.route([ev('evolution_proc', { kind: 'arc_chain' })], 0.12).triggers).toHaveLength(0);
    // At t = 0.14 -> t=0.04 expired -> admitted!
    expect(r.route([ev('evolution_proc', { kind: 'arc_chain' })], 0.14).triggers.map((t) => t.sfx)).toEqual(['proc_arc_chain']);
  });

  it('handles weapon_level_up kind: max (including Drop-In Lv 3) plus all 4 new sim events and 5 new UI cues', () => {
    const r = new SfxRouter();
    // Drop-In Lv 3 cap sends kind: 'max' with value: 3 -> must play MAX fanfare!
    expect(sfxForEvent(ev('weapon_level_up', { kind: 'max', value: 3 }))?.id).toBe('weapon_level_max');

    const simEvents: AudioSimEvent[] = [
      ev('evolution_proc', { kind: 'arc_chain' }),
      ev('evolution_proc', { kind: 'napalm_ignite' }),
      ev('wingman_fired', { pilot: 0 }),
      ev('boss_phase_shift'),
      ev('boss_attack_cue'),
    ];
    const simRes = r.route(simEvents, 0);
    expect(simRes.triggers.map((t) => t.sfx)).toEqual([
      'proc_arc_chain',
      'proc_napalm_ignite',
      'wingman_shot',
      'boss_phase_shift',
      'boss_attack_cue',
    ]);

    const newUiCues: readonly UiCueType[] = ['ui_threat_select'];
    const uiRes = r.route(newUiCues.map((c) => ev(c)), 1);
    expect(uiRes.triggers.map((t) => t.sfx)).toEqual([...newUiCues]);

    // Every new SFX renders finite, audible audio through FmSynthCore.
    const newIds: readonly SfxId[] = [
      'proc_arc_chain',
      'proc_napalm_ignite',
      'proc_flak_burst',
      'wingman_shot',
      'boss_phase_shift',
      'boss_attack_cue',
      'ui_threat_select',
    ];
    for (const id of newIds) {
      const core = makeCore();
      core.triggerSfx(id);
      const st = stats(renderFrames(core, SR / 2, 'sfx'));
      expect(st.finite, id).toBe(true);
      expect(st.peak, id).toBeGreaterThan(0.005);
    }
  });
});

// ---------------------------------------------------------------------------
// v1.0 full SFX bank — 22 rich cues, proc cap, wingman cooldown, pan law
// ---------------------------------------------------------------------------

/** Render both SFX channels of `frames` frames into fresh buffers. */
function renderStereo(core: FmSynthCore, frames: number): { L: Float32Array; R: Float32Array } {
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

const PROC_KINDS: ReadonlyArray<readonly [string, SfxId]> = [
  ['arc_chain', 'proc_arc_chain'],
  ['napalm_ignite', 'proc_napalm_ignite'],
  ['flak_burst', 'proc_flak_burst'],
  ['backdraft', 'evol_backdraft_burst'],
  ['buckshot', 'evol_buckshot_blast'],
  ['rail_pierce', 'evol_rail_pierce'],
];
const WINGMAN_KINDS: ReadonlyArray<readonly [string, SfxId]> = [
  ['flank_turrets', 'wingman_flank_dart'],
  ['micro_missile', 'wingman_missile_launch'],
  ['point_defense', 'wingman_pd_zap'],
];
const BOSS_CUE_KINDS: ReadonlyArray<readonly [string, SfxId]> = [
  ['beam_charge', 'boss_beam_charge'],
  ['beam_fire', 'boss_beam_fire'],
  ['shutter_clang', 'boss_shutter_clang'],
  ['mine_deploy', 'boss_mine_deploy'],
];
const AVIONICS_KINDS: ReadonlyArray<readonly [string, SfxId]> = [
  ['afterburner', 'avio_afterburner_dash'],
  ['drone_focus', 'avio_drone_focus'],
];
const BOMB_KINDS: ReadonlyArray<readonly [string, SfxId]> = [
  ['score_emp', 'bomb_score_emp'],
  ['napalm_barrage', 'bomb_napalm_barrage'],
];
const V10_CUES: readonly SfxId[] = [
  ...PROC_KINDS.map(([, id]) => id),
  ...WINGMAN_KINDS.map(([, id]) => id),
  ...AVIONICS_KINDS.map(([, id]) => id),
  ...BOMB_KINDS.map(([, id]) => id),
  'boss_phase_shift',
  ...BOSS_CUE_KINDS.map(([, id]) => id),
  'weapon_level_max',
  'ui_threat_select',
];

describe('SfxRouter v1.0 — Full 22-Cue SFX Bank, Proc Cap & Cooldown Routing', () => {
  it('renders EVERY canonical SfxId through FmSynth: finite, |sample| <= 1, non-silent on both channels', () => {
    const ids = Object.keys(SFX_BANK) as SfxId[];
    for (const id of V10_CUES) expect(ids, id).toContain(id);
    expect(ids.length).toBeGreaterThanOrEqual(60);
    for (const id of ids) {
      const core = makeCore();
      core.triggerSfx(id);
      const { L, R } = renderStereo(core, SR);
      for (const [name, buf] of [['L', L], ['R', R]] as const) {
        const st = stats(buf);
        expect(st.finite, `${id}.${name} finite`).toBe(true);
        expect(st.peak, `${id}.${name} bounded`).toBeLessThanOrEqual(1);
        expect(st.rms, `${id}.${name} non-silent`).toBeGreaterThan(0);
      }
    }
    // No NaN leaks even when several rich cues stack on the bus.
    const stacked = makeCore();
    for (const id of ['bomb_napalm_barrage', 'boss_phase_shift', 'evol_backdraft_burst', 'ui_threat_select'] as const) {
      stacked.triggerSfx(id, 1.5);
    }
    const both = renderStereo(stacked, SR);
    expect(stats(both.L).finite && stats(both.R).finite).toBe(true);
    expect(Math.max(stats(both.L).peak, stats(both.R).peak)).toBeLessThanOrEqual(1);
  });

  it('routes evolution_proc / wingman_fired / boss_attack_cue / avionics / bomb cues by kind (with legacy fallbacks)', () => {
    for (const [kind, id] of PROC_KINDS) expect(sfxForEvent(ev('evolution_proc', { kind }))?.id, kind).toBe(id);
    expect(procSfxForKind('')).toBe('proc_flak_burst');
    expect(procSfxForKind(undefined)).toBe('proc_flak_burst');
    for (const [kind, id] of WINGMAN_KINDS) expect(sfxForEvent(ev('wingman_fired', { kind }))?.id, kind).toBe(id);
    expect(wingmanSfxForKind('')).toBe('wingman_shot');
    for (const [kind, id] of BOSS_CUE_KINDS) expect(sfxForEvent(ev('boss_attack_cue', { kind }))?.id, kind).toBe(id);
    // Legacy sim kinds: the fan-beam attack still gets the heavy beam discharge; rail lines keep the generic cue.
    expect(bossCueSfxForKind('beam')).toBe('boss_beam_fire');
    expect(bossCueSfxForKind('rail_line')).toBe('boss_attack_cue');
    for (const [kind, id] of AVIONICS_KINDS) expect(sfxForEvent(ev('avionics_activated', { kind }))?.id, kind).toBe(id);
    expect(avionicsSfxForKind('')).toBe('avionics');
    for (const [kind, id] of BOMB_KINDS) expect(sfxForEvent(ev('bomb_detonated', { kind }))?.id, kind).toBe(id);
    expect(bombSfxForKind('')).toBe('bomb_detonate');
    // P2 wingmen keep the +2 semitone detune of the legacy wingman shot.
    expect(sfxForEvent(ev('wingman_fired', { kind: 'flank_turrets', pilot: 1 }))).toMatchObject({ id: 'wingman_flank_dart', pitch: 2 });

    const r = new SfxRouter();
    const res = r.route(
      [
        ev('evolution_proc', { kind: 'arc_chain' }),
        ev('evolution_proc', { kind: 'rail_pierce' }),
        ev('wingman_fired', { kind: 'micro_missile', pilot: 0 }),
        ev('wingman_fired', { kind: 'point_defense', pilot: 1 }),
        ev('boss_phase_shift'),
        ev('boss_attack_cue', { kind: 'shutter_clang' }),
        ev('avionics_activated', { kind: 'afterburner' }),
        ev('bomb_detonated', { kind: 'score_emp', pilot: 0 }),
      ],
      0,
    );
    expect(res.triggers.map((t) => t.sfx)).toEqual([
      'proc_arc_chain',
      'evol_rail_pierce',
      'wingman_missile_launch',
      'wingman_pd_zap',
      'boss_phase_shift',
      'boss_shutter_clang',
      'avio_afterburner_dash',
      'bomb_score_emp',
    ]);
  });

  it('enforces MAX_PROCS_PER_WINDOW = 2 per 100 ms sliding window across mixed bursts of ALL six proc kinds', () => {
    expect(MAX_PROCS_PER_WINDOW).toBe(2);
    expect(PROC_WINDOW_S).toBe(0.1);
    for (const [, id] of PROC_KINDS) {
      expect(SFX_BANK[id].category, id).toBe('proc');
      expect(SFX_BANK[id].cooldown, id).toBe(0);
    }
    const r = new SfxRouter();
    // Mixed burst every 20 ms for 2 s, cycling all six kinds.
    const admitted: number[] = [];
    const kinds = PROC_KINDS.map(([k]) => k);
    for (let k = 0; k < 100; k++) {
      const t = k * 0.02;
      const res = r.route([ev('evolution_proc', { kind: kinds[k % kinds.length]!, pilot: (k % 2) as 0 | 1 })], t);
      expect(res.triggers.length, `t=${t}`).toBeLessThanOrEqual(1);
      if (res.triggers.length === 1) admitted.push(t);
      expect(r.activeProcs(t)).toBeLessThanOrEqual(MAX_PROCS_PER_WINDOW);
    }
    // Sliding-window law: never more than 2 admissions inside ANY 100 ms window.
    for (const end of admitted) {
      const inWindow = admitted.filter((t) => t <= end && end - t < PROC_WINDOW_S - 1e-9);
      expect(inWindow.length, `window ending at ${end}`).toBeLessThanOrEqual(MAX_PROCS_PER_WINDOW);
    }
    // ...and the cap never starves the channel: at least one proc per window is always admitted.
    expect(admitted.length).toBeGreaterThanOrEqual(15);
    // Same-tick burst of six different kinds -> exactly two survive (arc + napalm).
    const burst = new SfxRouter().route(
      PROC_KINDS.map(([kind], i) => ev('evolution_proc', { kind, pilot: i as 0 | 1 })),
      5,
    );
    expect(burst.triggers.map((t) => t.sfx)).toEqual(['proc_arc_chain', 'proc_napalm_ignite']);
  });

  it('per-pilot wingman cooldown: twin pods in one tick sound once, P2 is independent, window reopens', () => {
    for (const [, id] of WINGMAN_KINDS) {
      const def = SFX_BANK[id];
      expect(def.priority, id).toBeGreaterThanOrEqual(1);
      expect(def.priority, id).toBeLessThanOrEqual(2);
      expect(def.category, id).toBe('shot');
      expect(def.cooldown, id).toBeGreaterThan(0);
    }
    const r = new SfxRouter();
    const cd = SFX_BANK.wingman_flank_dart.cooldown;
    // Twin pods (same pilot, same tick) + P2's pods -> ONE dart per pilot, never a flood.
    const twin = r.route(
      [
        ev('wingman_fired', { kind: 'flank_turrets', pilot: 0 }),
        ev('wingman_fired', { kind: 'flank_turrets', pilot: 0 }),
        ev('wingman_fired', { kind: 'flank_turrets', pilot: 1 }),
        ev('wingman_fired', { kind: 'flank_turrets', pilot: 1 }),
      ],
      0,
    );
    expect(twin.triggers.map((t) => t.sfx)).toEqual(['wingman_flank_dart', 'wingman_flank_dart']);
    expect(twin.triggers[0]?.pitch).toBe(0);
    expect(twin.triggers[1]?.pitch).toBe(2);
    // Drone Focus doubles the cadence (every 4 ticks = 66 ms): still one dart per cooldown window.
    expect(r.route([ev('wingman_fired', { kind: 'flank_turrets', pilot: 0 })], cd / 2).triggers).toHaveLength(0);
    expect(r.route([ev('wingman_fired', { kind: 'flank_turrets', pilot: 0 })], cd + 1e-3).triggers).toHaveLength(1);
    // Cooldowns are per sound AND per pilot: P2 is unaffected by P1's dart, missiles by darts.
    const r2 = new SfxRouter();
    expect(r2.route([ev('wingman_fired', { kind: 'flank_turrets', pilot: 0 })], 0).triggers).toHaveLength(1);
    expect(r2.route([ev('wingman_fired', { kind: 'flank_turrets', pilot: 1 })], 0.001).triggers).toHaveLength(1);
    expect(r2.route([ev('wingman_fired', { kind: 'micro_missile', pilot: 0 })], 0.001).triggers.map((t) => t.sfx)).toEqual([
      'wingman_missile_launch',
    ]);
    expect(SFX_BANK.wingman_missile_launch.cooldown).toBeGreaterThan(SFX_BANK.wingman_pd_zap.cooldown);
    // Burst of 12 P1 missiles at 30 ms spacing -> one per 0.2 s window.
    const r3 = new SfxRouter();
    let fired = 0;
    for (let k = 0; k < 12; k++) fired += r3.route([ev('wingman_fired', { kind: 'micro_missile', pilot: 0 })], k * 0.03).triggers.length;
    expect(fired).toBe(2);
  });

  it('wingman priority 1-2 voices yield cleanly to protected cues (shield_shatter, boss_phase_shift, boss_warning, player_death, extend)', () => {
    const wingIds = [...WINGMAN_KINDS.map(([, id]) => id), 'wingman_shot'] as const;
    for (const cue of ['shield_shatter', 'boss_phase_shift', 'boss_warning', 'player_death', 'extend'] as const) {
      const core = makeCore();
      // Flood all 25 SFX voices with wingman shots (cycling the 4 wingman voices).
      let k = 0;
      while (core.voices.slice(SFX_VOICE_FIRST).some((v) => !v.active)) {
        core.triggerSfx(wingIds[k % wingIds.length] as SfxId);
        k++;
      }
      expect(core.voices.slice(SFX_VOICE_FIRST).every((v) => v.active && wingIds.includes(v.sfxId as (typeof wingIds)[number]))).toBe(true);
      core.triggerSfx(cue);
      const cueVoices = core.voices.filter((v) => v.sfxId === cue);
      const immediate = SFX_BANK[cue].steps.filter((st) => st.at === 0).length;
      expect(cueVoices.length, cue).toBe(immediate);
      expect(cueVoices.every((v) => v.priority === SFX_BANK[cue].priority && v.active)).toBe(true);
      // Every stolen voice was a wingman; no music channel was touched.
      expect(core.voices.slice(0, MUSIC_VOICE_COUNT).every((v) => !v.active)).toBe(true);
    }
    // The reverse never happens: protected voices survive a 300-shot wingman flood.
    const core = makeCore();
    core.triggerSfx('boss_phase_shift');
    core.triggerSfx('shield_shatter');
    const protectedVoices = core.voices.filter((v) => v.sfxId === 'boss_phase_shift' || v.sfxId === 'shield_shatter');
    expect(protectedVoices.length).toBeGreaterThan(0);
    expect(protectedVoices.every((v) => v.priority === PRIORITY_PROTECTED)).toBe(true);
    const orders = protectedVoices.map((v) => v.startOrder);
    for (let i = 0; i < 300; i++) core.triggerSfx(wingIds[i % wingIds.length] as SfxId);
    expect(protectedVoices.map((v) => v.sfxId)).toEqual(protectedVoices.map((v) => v.sfxId));
    expect(protectedVoices.map((v) => v.startOrder)).toEqual(orders);
    // Router side: wingmen never block a protected cue in the same tick (one per pilot per kind, then the cues).
    const r = new SfxRouter();
    const flood = Array.from({ length: 6 }, (_, i) => ev('wingman_fired', { kind: WINGMAN_KINDS[i % 3]![0], pilot: (i % 2) as 0 | 1 }));
    const res = r.route([...flood, ev('shield_shatter'), ev('boss_phase_shift'), ev('extend_awarded')], 0);
    expect(res.triggers.map((t) => t.sfx)).toEqual([
      'wingman_flank_dart',
      'wingman_missile_launch',
      'wingman_pd_zap',
      'wingman_flank_dart',
      'wingman_missile_launch',
      'wingman_pd_zap',
      'shield_shatter',
      'boss_phase_shift',
      'extend',
    ]);
    for (const t of res.triggers.slice(0, 6)) {
      expect(t.priority).toBeGreaterThanOrEqual(1);
      expect(t.priority).toBeLessThanOrEqual(2);
    }
    for (const t of res.triggers.slice(-3)) expect(t.priority).toBeGreaterThanOrEqual(8);
  });

  it('xFx > 0 && step.pan === 0 pan law holds for every v1.0 cue: xFx = 0 centered, authored stereo spreads preserved', () => {
    const cues: ReadonlyArray<readonly [AudioSimEvent['type'], string, SfxId]> = [
      ...PROC_KINDS.map(([k, id]) => ['evolution_proc', k, id] as const),
      ...WINGMAN_KINDS.map(([k, id]) => ['wingman_fired', k, id] as const),
      ...AVIONICS_KINDS.map(([k, id]) => ['avionics_activated', k, id] as const),
      ...BOMB_KINDS.map(([k, id]) => ['bomb_detonated', k, id] as const),
      ['boss_phase_shift', '', 'boss_phase_shift'] as const,
      ...BOSS_CUE_KINDS.map(([k, id]) => ['boss_attack_cue', k, id] as const),
    ];
    for (const [type, kind, id] of cues) {
      expect(SFX_BANK[id].steps.some((st) => st.pan === 0), `${id} has a positional step`).toBe(true);
      const r = new SfxRouter();
      const centered = r.route([ev(type, { kind, xFx: 0 })], 0).triggers;
      expect(centered.map((t) => t.sfx), id).toEqual([id]);
      expect(centered[0]?.pan, `${id} xFx=0`).toBe(0);
      const right = new SfxRouter().route([ev(type, { kind, xFx: AUDIO_PLAYFIELD_W_FX })], 0).triggers[0];
      expect(right?.pan, `${id} xFx=W`).toBeCloseTo(MAX_EVENT_PAN, 6);
      const left = new SfxRouter().route([ev(type, { kind, xFx: 1 })], 0).triggers[0];
      expect(left?.pan, `${id} xFx=1`).toBeCloseTo(-MAX_EVENT_PAN, 3);
      // Explicit `pan` hints still win over xFx.
      const hinted = new SfxRouter().route([ev(type, { kind, xFx: AUDIO_PLAYFIELD_W_FX, pan: 0.2 })], 0).triggers[0];
      expect(hinted?.pan, `${id} pan hint`).toBe(0.2);
      // Synth side: positional steps follow the event pan; authored step.pan is preserved verbatim.
      const coreC = makeCore();
      coreC.triggerSfx(id, 1, 0, 0);
      const coreP = makeCore();
      coreP.triggerSfx(id, 1, 0, MAX_EVENT_PAN);
      const immediate = SFX_BANK[id].steps.filter((st) => st.at === 0);
      immediate.forEach((st, i) => {
        const c = coreC.voices[SFX_VOICE_FIRST + i]!;
        const p = coreP.voices[SFX_VOICE_FIRST + i]!;
        expect(c.patchName, `${id}[${i}]`).toBe(PATCH_BANK[st.patch]!.name);
        if (st.pan === 0) {
          expect(c.gainL, `${id}[${i}] centered L=R`).toBeCloseTo(c.gainR, 6);
          expect(p.gainR, `${id}[${i}] panned R>L`).toBeGreaterThan(p.gainL);
        } else {
          expect(p.gainL, `${id}[${i}] authored L`).toBeCloseTo(c.gainL, 9);
          expect(p.gainR, `${id}[${i}] authored R`).toBeCloseTo(c.gainR, 9);
        }
      });
    }
    // UI cues carry no position: always centered.
    for (const id of ['ui_nav', 'ui_confirm', 'ui_cancel', 'ui_error', 'ui_threat_select'] as const) {
      expect(SFX_BANK[id].steps.every((st) => st.pan >= -0.3 && st.pan <= 0.3), id).toBe(true);
      expect(new SfxRouter().route([ev(id)], 0).triggers[0]?.pan, id).toBe(0);
    }
  });

  it('boss cues & layered bombs carry the documented priorities, and every v1.0 cue is layered (>= 3 steps)', () => {
    for (const [, id] of BOSS_CUE_KINDS) {
      expect(SFX_BANK[id].category, id).toBe('alert');
      expect(SFX_BANK[id].priority, id).toBeGreaterThanOrEqual(7);
      expect(SFX_BANK[id].priority, id).toBeLessThanOrEqual(10);
      expect(SFX_BANK[id].cooldown, id).toBeGreaterThan(0);
    }
    expect(SFX_BANK.boss_phase_shift.priority).toBe(PRIORITY_PROTECTED);
    for (const [, id] of BOMB_KINDS) {
      expect(SFX_BANK[id].category, id).toBe('explosion');
      expect(SFX_BANK[id].priority, id).toBe(PRIORITY_PROTECTED);
      expect(SFX_BANK[id].duck, id).toBeUndefined(); // the launch cue owns the −5 dB duck
    }
    for (const [, id] of AVIONICS_KINDS) expect(SFX_BANK[id].category, id).toBe('system');
    for (const id of V10_CUES) {
      const isWingman = id.startsWith('wingman_');
      expect(SFX_BANK[id].steps.length, `${id} layered`).toBeGreaterThanOrEqual(isWingman ? 2 : 3);
      const patches = new Set(SFX_BANK[id].steps.map((st) => st.patch));
      expect(patches.size, `${id} uses >= 2 distinct voices`).toBeGreaterThanOrEqual(2);
      for (const st of SFX_BANK[id].steps) {
        expect(st.vel, `${id} vel`).toBeGreaterThan(0);
        expect(st.vel, `${id} vel`).toBeLessThanOrEqual(1);
        expect(st.dur, `${id} dur`).toBeGreaterThan(0);
        expect(Math.abs(st.pan), `${id} pan`).toBeLessThanOrEqual(0.45);
      }
      // FM + PSG layering: at least one FM and one PSG voice per combat cue (UI cues may be FM-only).
      if (!id.startsWith('ui_')) {
        const kinds = SFX_BANK[id].steps.map((st) => PATCH_BANK[st.patch]!.kind);
        expect(kinds, `${id} FM`).toContain('fm');
        expect(kinds, `${id} PSG`).toContain('psg');
      }
    }
    // Signature layers: rail pierce shrieks highest, buckshot fires twice.
    const top = (id: SfxId): number => Math.max(...SFX_BANK[id].steps.map((st) => st.note));
    expect(top('evol_rail_pierce')).toBeGreaterThan(top('evol_buckshot_blast'));
    expect(top('evol_rail_pierce')).toBeGreaterThan(top('proc_arc_chain'));
    expect(SFX_BANK.evol_buckshot_blast.steps.filter((st) => st.patch === 'sfx_scatter_thump').map((st) => st.at)).toEqual([0, 0.075]);
    expect(SFX_BANK.weapon_level_max.steps.filter((st) => st.patch === 'sfx_brass_stab').map((st) => st.note).slice(0, 4)).toEqual([86, 90, 93, 98]);
    expect(SFX_BANK.bomb_score_emp.steps.some((st) => st.patch === 'sfx_chime')).toBe(true);
    expect(SFX_BANK.bomb_napalm_barrage.steps.some((st) => st.patch === 'psg_roar')).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// v1.0 WT3C — Act I & Act II YM2612 FM-Rock OST (S2 / S3 / S4 / Act Boss)
// ---------------------------------------------------------------------------

/** The 9 new multi-biome YM2612 patches (melodic + percussive). */
const WT3C_PATCHES = [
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

/** id, track, bpm, key, stepsPerBar, intro bars, loop bars, in-key pitch classes. */
const WT3C_TRACKS: readonly [
  TrackId,
  TrackData,
  number,
  string,
  12 | 16,
  number,
  number,
  Set<number>,
][] = [
  ['bgm_sector2', BGM_SECTOR2, 134, 'D minor', 12, 4, 16, scale('D', 'E', 'F', 'G', 'A', 'Bb', 'C', 'C#')],
  ['bgm_sector3', BGM_SECTOR3, 146, 'F# Phrygian', 16, 2, 16, scale('F#', 'G', 'A', 'B', 'C#', 'D', 'E')],
  ['bgm_sector4', BGM_SECTOR4, 142, 'E Phrygian dominant', 16, 2, 16, scale('E', 'F', 'G#', 'A', 'B', 'C', 'D')],
  ['bgm_boss_act', BGM_BOSS_ACT, 160, 'C Phrygian', 16, 4, 16, scale('C', 'Db', 'D', 'Eb', 'F', 'G', 'Ab', 'Bb', 'B')],
];

interface TrackRender {
  readonly L: Float32Array;
  readonly R: Float32Array;
  readonly ons: number;
  readonly position: number;
  /** Bass-channel (ch0) note-on / note-off times, for tempo-scaling measurements. */
  readonly onTimes: number[];
  readonly offTimes: number[];
}

/** Drive the real 25 ms lookahead `Sequencer` into `FmSynthCore` and render `seconds` of music. */
function renderThroughSequencer(track: FmTrackDef, seconds: number, tempoScale = 1): TrackRender {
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
function trackSignature(track: FmTrackDef): string {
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

/** Render every section back-to-back (direct step scheduling) and measure each section's PCM. */
function renderFullTrack(track: TrackData): { name: string; rms: number; peak: number; notes: number }[] {
  const c = compileTrack(track);
  const core = makeCore();
  const spb = Math.round(c.stepDur * SR);
  const out: { name: string; rms: number; peak: number; notes: number }[] = [];
  let offset = 0;
  for (const section of [...track.intro, ...track.loop]) {
    const steps = section.bars * c.stepsPerBar;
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
        sum += l * l + r * r;
        peak = Math.max(peak, Math.abs(l), Math.abs(r));
        n += 2;
      }
    }
    offset += steps;
    expect(finite, `${track.id}/${section.name} finite`).toBe(true);
    out.push({ name: section.name, rms: Math.sqrt(sum / n), peak, notes });
  }
  return out;
}

describe('WT3C — Act I & Act II YM2612 FM-Rock OST', () => {
  it('registry wires the real compositions for bgm_sector2/3/4 & bgm_boss_act while W4C slots are now dedicated tracks', () => {
    expect(getTrackDef('bgm_sector2')).toBe(BGM_SECTOR2);
    expect(getTrackDef('bgm_sector3')).toBe(BGM_SECTOR3);
    expect(getTrackDef('bgm_sector4')).toBe(BGM_SECTOR4);
    expect(getTrackDef('bgm_boss_act')).toBe(BGM_BOSS_ACT);
    expect(trackForSector('sec_2_azure_armada')).toBe('bgm_sector2');
    expect(trackForSector('sec_3_foundry_rail')).toBe('bgm_sector3');
    expect(trackForSector('sec_4_scorched_dune')).toBe('bgm_sector4');
    expect(trackForBoss('boss_s2_dreadnought')).toBe('bgm_boss_act');
    expect(trackForBoss('boss_s4_twin_leviathan')).toBe('bgm_boss_act');
    expect(trackForBoss('boss_s3_rail_fortress')).toBe('bgm_boss1');
    // W4C slots are dedicated compositions now — never aliases of the Act I / II tracks.
    expect(getTrackDef('bgm_sector5').id).toBe('bgm_sector5');
    expect(trackSignature(getTrackDef('bgm_sector5'))).not.toBe(trackSignature(BGM_SECTOR1));
    expect(trackSignature(getTrackDef('bgm_sector6'))).not.toBe(trackSignature(BGM_SECTOR1));
    expect(trackSignature(getTrackDef('bgm_boss_otakebi'))).not.toBe(trackSignature(BGM_BOSS1));
    expect(trackSignature(getTrackDef('bgm_title'))).not.toBe(trackSignature(BGM_DEBRIEF));
    expect(getTrackDef('bgm_victory')).toMatchObject({ id: 'bgm_victory', loopMode: 'once', thenTrack: 'bgm_debrief' });
    expect(getTrackDef('bgm_gameover')).toMatchObject({ id: 'bgm_gameover', loopMode: 'once', thenTrack: 'bgm_debrief' });
    expect(getTrackDef('bgm_sector2')).not.toBe(getTrackDef('bgm_sector5'));
    expect(getTrackDef('bgm_boss_act')).not.toBe(getTrackDef('bgm_boss_otakebi'));
  });

  it('bgm_sector2 is a 12/8 march while S3 / S4 / Act Boss are 4/4, each with distinct tempo, key, form and section channelPatches', () => {
    /** Exact form per track: intro name, intro / B-section `channelPatches`, loop section names. */
    interface WT3CForm {
      readonly intro: string;
      readonly introPatches: Readonly<Record<number, string>> | undefined;
      readonly loop: readonly string[];
      readonly bPatches: Readonly<Record<number, string>>;
    }
    const form: Readonly<Record<'bgm_sector2' | 'bgm_sector3' | 'bgm_sector4' | 'bgm_boss_act', WT3CForm>> = {
      bgm_sector2: {
        intro: 'intro_fanfare',
        introPatches: { 1: 'brass_fanfare' },
        loop: ['loop_A_gallop', 'loop_B_overdrive'],
        bPatches: { 0: 'bass_overdrive', 1: 'brass_fanfare', 2: 'pad_shimmer', 3: 'ep_tine' },
      },
      bgm_sector3: { intro: 'intro_klaxon', introPatches: undefined, loop: ['loop_A_train', 'loop_B_soar'], bPatches: { 2: 'brass_fanfare' } },
      bgm_sector4: {
        intro: 'intro_sirocco',
        introPatches: undefined,
        loop: ['loop_A_caravan', 'loop_B_mirage'],
        bPatches: { 1: 'horn_naval', 2: 'reed_phrygian', 3: 'pad_shimmer' },
      },
      bgm_boss_act: {
        intro: 'intro_tension',
        introPatches: { 1: 'brass_fanfare' },
        loop: ['loop_A_relentless', 'loop_B_double_time'],
        bPatches: { 2: 'brass_fanfare', 3: 'bell_arctic' },
      },
    };
    for (const [id, track, bpm, key, spb, introBars, loopBars] of WT3C_TRACKS) {
      const f = form[id as keyof typeof form];
      expect(track.id).toBe(id);
      expect(track.bpm).toBe(bpm);
      expect(track.key).toBe(key);
      expect(track.stepsPerBar).toBe(spb);
      const c = compileTrack(track);
      expect(c.stepsPerBar).toBe(spb);
      expect(c.bpm).toBe(bpm);
      expect(c.stepDur).toBeCloseTo(60 / bpm / (spb / 4), 9);
      expect(c.loopStart).toBe(introBars * spb);
      expect(c.totalSteps).toBe((introBars + loopBars) * spb);
      // Intro + exactly two named loop sections (A / B), with the documented section patch swaps.
      expect(track.intro.map((s) => s.name)).toEqual([f.intro]);
      expect(track.loop.map((s) => s.name)).toEqual(f.loop);
      expect(track.intro[0]?.channelPatches).toEqual(f.introPatches);
      const b = track.loop[1];
      expect(b?.channelPatches).toEqual(f.bPatches);
      // Every B-section override really changes the channel's default patch.
      for (const [ch, patch] of Object.entries(f.bPatches)) {
        expect(track.channels.find((cdef) => cdef.channel === Number(ch))?.patch).not.toBe(patch);
      }
      // The B section is a real composition: every channel's A pattern is re-voiced / re-written.
      const aPatterns = track.loop[0]?.patterns ?? {};
      const bPatterns = b?.patterns ?? {};
      expect(Object.keys(bPatterns).map(Number).sort()).toEqual(Object.keys(aPatterns).map(Number).sort());
      for (const ch of Object.keys(aPatterns).map(Number)) expect(bPatterns[ch], `${id} loop ch${ch}`).not.toBe(aPatterns[ch]);
    }
    // 12/8 gallop: 12 tokens per bar, 3 steps per dotted-quarter beat.
    expect(BGM_SECTOR2.stepsPerBar).toBe(12);
    expect(compileTrack(BGM_SECTOR2).stepDur).toBeCloseTo(60 / 134 / 3, 9);
    expect(new Set(WT3C_TRACKS.map(([, , bpm]) => bpm)).size).toBe(4);
    expect(new Set(WT3C_TRACKS.map(([, , , key]) => key)).size).toBe(4);
  });

  it('every new track is in-key, uses all 7 music voices, references only existing patches, and the 4 compositions are non-aliased', () => {
    for (const [id, track, , , , , , allowed] of WT3C_TRACKS) {
      for (const pc of pitchClasses(track)) expect(allowed.has(pc), `${id} pitch class ${pc}`).toBe(true);
      const used = new Set(compileTrack(track).byStep.flatMap((s) => s.map((n) => n.channel)));
      expect([...used].sort()).toEqual([0, 1, 2, 3, 4, 5, 6]);
      for (const ch of track.channels) expect(ch.channel).toBeLessThan(MUSIC_VOICE_COUNT);
      for (const section of [...track.intro, ...track.loop]) {
        for (const [ch, override] of Object.entries(section.channelPatches ?? {})) {
          expect(PATCH_BANK[override ?? ''], `${id}/${section.name} ch${ch} → ${override}`).toBeDefined();
          expect(track.channels.find((c) => c.channel === Number(ch))?.patch, `${id}/${section.name} ch${ch}`).not.toBe(override);
        }
      }
      for (const step of compileTrack(track).byStep) {
        for (const n of step) expect(PATCH_BANK[n.patch], `${id} → ${n.patch}`).toBeDefined();
      }
      // Every composition leans on the new multi-biome patch set.
      const usedPatches = new Set(compileTrack(track).byStep.flatMap((s) => s.map((n) => n.patch)));
      const fresh = WT3C_PATCHES.filter((p) => usedPatches.has(p));
      expect(fresh.length, `${id} new patches`).toBeGreaterThanOrEqual(4);
    }
    // Collectively the OST exercises all 9 new patches.
    const allUsed = new Set(WT3C_TRACKS.flatMap(([, t]) => compileTrack(t).byStep.flatMap((s) => s.map((n) => n.patch))));
    for (const p of WT3C_PATCHES) expect(allUsed.has(p), `patch ${p} used`).toBe(true);
    // Non-aliased: unique signatures across the 4 new tracks AND the 3 pre-existing compositions.
    const signatures = [...WT3C_TRACKS.map(([, t]) => trackSignature(t)), trackSignature(BGM_SECTOR1), trackSignature(BGM_BOSS1), trackSignature(BGM_DEBRIEF)];
    expect(new Set(signatures).size).toBe(signatures.length);
  });

  it.each(WT3C_TRACKS)(
    'renders multiple seconds of %s through Sequencer + FmSynth: finite, |sample| <= 1, healthy RMS, non-clipping',
    (id, track) => {
      const c = compileTrack(track);
      const r = renderThroughSequencer(track, 9);
      expect(r.ons).toBeGreaterThan(100);
      // The 9 s pass leaves the intro and enters the loop.
      expect(r.position).toBeGreaterThan(c.loopStart);
      for (const [name, buf] of [['L', r.L], ['R', r.R]] as const) {
        const s = stats(buf);
        expect(s.finite, `${id}.${name} finite`).toBe(true);
        expect(s.peak, `${id}.${name} bounded`).toBeLessThanOrEqual(1);
        expect(s.peak, `${id}.${name} non-clipping headroom`).toBeLessThanOrEqual(0.9);
        expect(s.rms, `${id}.${name} healthy RMS`).toBeGreaterThan(0.02);
        // Dynamic, not a single sustained block: every 1 s window is audible.
        for (let sec = 0; sec < 9; sec++) {
          const w = stats(buf.subarray(sec * SR, (sec + 1) * SR));
          expect(w.rms, `${id}.${name} second ${sec}`).toBeGreaterThan(0.02);
        }
      }
    },
  );

  it('every section (including every channelPatches override) renders finite, bounded, audible PCM across a full pass', () => {
    for (const [id, track] of WT3C_TRACKS) {
      const sections = renderFullTrack(track);
      expect(sections.map((s) => s.name)).toEqual([...track.intro, ...track.loop].map((s) => s.name));
      for (const s of sections) {
        expect(s.notes, `${id}/${s.name} notes`).toBeGreaterThan(40);
        expect(s.rms, `${id}/${s.name} audible`).toBeGreaterThan(0.05);
        expect(s.peak, `${id}/${s.name} bounded`).toBeLessThanOrEqual(0.95);
      }
    }
  });

  it('bgm_boss_act escalates cleanly with setTempoScale(1.15): faster steps AND note-offs, finite, bounded, healthy', () => {
    const base = renderThroughSequencer(BGM_BOSS_ACT, 6, 1);
    const fast = renderThroughSequencer(BGM_BOSS_ACT, 6, 1.15);
    // Step rate scales by the tempo factor (the sequencer gets ~15% further in the same wall time).
    expect(fast.position / base.position).toBeGreaterThan(1.12);
    expect(fast.position / base.position).toBeLessThan(1.18);
    expect(fast.ons).toBeGreaterThan(base.ons);
    // Bass note-on spacing AND note-off (key-down) time both track the scaled step length
    // (the 12 ms articulation gate stays constant).
    const gate = 0.012;
    const stepDur = 60 / 160 / 4;
    const stepDelta = (r: TrackRender): number => (r.onTimes[1] as number) - (r.onTimes[0] as number);
    expect(stepDelta(base)).toBeCloseTo(2 * stepDur, 6);
    expect(stepDelta(fast) / stepDelta(base)).toBeCloseTo(1 / 1.15, 3);
    const keyDown = (r: TrackRender): number => (r.offTimes[0] as number) - (r.onTimes[0] as number);
    expect(keyDown(base)).toBeCloseTo(2 * stepDur - gate, 6);
    expect(keyDown(fast)).toBeCloseTo((2 * stepDur) / 1.15 - gate, 6);
    expect(keyDown(fast)).toBeLessThan(keyDown(base));
    // The escalated render stays finite, bounded, non-clipping and energetic.
    for (const [name, buf] of [['L', fast.L], ['R', fast.R]] as const) {
      const s = stats(buf);
      expect(s.finite, `tempo 1.15 ${name} finite`).toBe(true);
      expect(s.peak, `tempo 1.15 ${name} non-clipping`).toBeLessThanOrEqual(0.9);
      expect(s.rms, `tempo 1.15 ${name} healthy RMS`).toBeGreaterThan(0.02);
    }
    // Still clamped into the documented boss-phase escalation window.
    expect(MIN_TEMPO_SCALE).toBe(0.75);
    expect(MAX_TEMPO_SCALE).toBe(1.25);
  });

  it('all 9 new YM2612 patches render finite, bounded, audible and mutually distinct audio', () => {
    const low = new Set(['bass_overdrive', 'timpani_sub']);
    const signatures = new Set<string>();
    const renders = new Set<string>();
    for (const name of WT3C_PATCHES) {
      const patch = PATCH_BANK[name] as FmPatch;
      expect(patch.kind).toBe('fm');
      expect(patch.name).toBe(name);
      expect(patch.ops).toHaveLength(4);
      signatures.add(`${patch.alg}/${patch.fb}/${JSON.stringify(patch.ops)}`);
      const core = makeCore();
      core.noteOn(0, name, low.has(name) ? 36 : 60, 1);
      const buf = renderFrames(core, SR);
      const s = stats(buf);
      expect(s.finite, name).toBe(true);
      expect(s.peak, `${name} bounded`).toBeLessThanOrEqual(1);
      // Scaled with MUSIC_HEADROOM = 0.36 (pad_shimmer peak ~0.044).
      expect(s.peak, `${name} audible`).toBeGreaterThan(0.04);
      expect(s.rms, `${name} energy`).toBeGreaterThan(0.005);
      expect(s.zeroCrossings, `${name} tone`).toBeGreaterThan(0);
      renders.add(`${s.zeroCrossings}/${s.rms.toFixed(3)}`);
    }
    expect(signatures.size).toBe(WT3C_PATCHES.length);
    expect(renders.size).toBe(WT3C_PATCHES.length);
  });
});

// ---------------------------------------------------------------------------
// v1.0 WT4C — Act III YM2612 OST (S5 / S6 / Otakebi / Title / Stingers)
// ---------------------------------------------------------------------------

/** id, track, bpm, key, intro bars, loop bars, in-key pitch classes. */
const WT4C_LOOP_TRACKS: readonly [
  TrackId,
  TrackData,
  number,
  string,
  number,
  number,
  Set<number>,
][] = [
  ['bgm_sector5', BGM_SECTOR5, 138, 'C# Dorian', 4, 16, scale('C#', 'D#', 'E', 'F#', 'G#', 'A#', 'B')],
  ['bgm_sector6', BGM_SECTOR6, 152, 'E minor', 4, 16, scale('E', 'F#', 'G', 'A', 'B', 'C', 'D')],
  ['bgm_boss_otakebi', BGM_BOSS_OTAKEBI, 168, 'E harmonic minor', 4, 16, scale('E', 'F#', 'G', 'A', 'B', 'C', 'D', 'D#')],
  ['bgm_title', BGM_TITLE, 128, 'C major', 4, 16, scale('C', 'D', 'E', 'F', 'G', 'A', 'B')],
];

/** One-shot stingers: id, track, minimum / maximum duration in seconds, in-key pitch classes. */
const WT4C_STINGERS: readonly [TrackId, TrackData, number, number, Set<number>][] = [
  ['bgm_victory', BGM_VICTORY, 4, 6, scale('D', 'E', 'F#', 'G', 'A', 'B', 'C#')],
  ['bgm_gameover', BGM_GAMEOVER, 3, 5, scale('E', 'F#', 'G', 'A', 'B', 'C', 'D')],
];

interface OnceRecorded {
  ons: number;
  readonly offs: number[];
}

function onceSink(): { sink: SequencerSink; rec: OnceRecorded } {
  const rec: OnceRecorded = { ons: 0, offs: [] };
  const sink: SequencerSink = {
    noteOn: () => {
      rec.ons++;
    },
    noteOff: (_channel, time) => {
      rec.offs.push(time);
    },
    cancelAll: () => undefined,
  };
  return { sink, rec };
}

describe('WT4C — Act III YM2612 FM-Rock OST (S5 / S6 / Otakebi / Title / Stingers)', () => {
  it('registry wires all 18 Core + 8 Classic TrackIds to dedicated, non-aliased compositions with unique signatures', () => {
    expect(CORE_TRACK_IDS).toHaveLength(18);
    expect(ALL_TRACK_IDS).toHaveLength(26);
    for (const id of ALL_TRACK_IDS) {
      expect(getTrackDef(id).id, id).toBe(id);
      expect(TRACK_REGISTRY[id], id).toBe(getTrackDef(id));
    }
    expect(getTrackDef('bgm_title')).toBe(BGM_TITLE);
    expect(getTrackDef('bgm_sector5')).toBe(BGM_SECTOR5);
    expect(getTrackDef('bgm_sector6')).toBe(BGM_SECTOR6);
    expect(getTrackDef('bgm_sector7')).toBe(BGM_SECTOR7);
    expect(getTrackDef('bgm_sector8')).toBe(BGM_SECTOR8);
    expect(getTrackDef('bgm_sector9')).toBe(BGM_SECTOR9);
    expect(getTrackDef('bgm_sector10')).toBe(BGM_SECTOR10);
    expect(getTrackDef('bgm_boss_otakebi')).toBe(BGM_BOSS_OTAKEBI);
    expect(getTrackDef('bgm_boss_sovereign')).toBe(BGM_BOSS_SOVEREIGN);
    expect(getTrackDef('bgm_victory')).toBe(BGM_VICTORY);
    expect(getTrackDef('bgm_gameover')).toBe(BGM_GAMEOVER);
    expect(trackForSector('sec_5_frostbound_perimeter')).toBe('bgm_sector5');
    expect(trackForSector('sec_6_sky_citadel')).toBe('bgm_sector6');
    expect(trackForSector('sec_7_volcanic_caldera')).toBe('bgm_sector7');
    expect(trackForSector('sec_8_tempest_trench')).toBe('bgm_sector8');
    expect(trackForSector('sec_9_iron_bastion')).toBe('bgm_sector9');
    expect(trackForSector('sec_10_apex_overlord')).toBe('bgm_sector10');
    expect(trackForBoss('boss_s6_otakebi')).toBe('bgm_boss_otakebi');
    expect(trackForBoss('boss_s10_crimson_sovereign')).toBe('bgm_boss_sovereign');
    // ZERO tracks share an identical pattern/signature hash across ALL 26 TrackIds.
    const signatures = ALL_TRACK_IDS.map((id) => trackSignature(getTrackDef(id)));
    expect(new Set(signatures).size).toBe(ALL_TRACK_IDS.length);
  });

  it('each new track has its documented tempo, key, form and section channelPatches', () => {
    interface WT4CForm {
      readonly intro: string;
      readonly introPatches: Readonly<Record<number, string>> | undefined;
      readonly loop: readonly string[];
      readonly bPatches: Readonly<Record<number, string>>;
    }
    const form: Readonly<Record<'bgm_sector5' | 'bgm_sector6' | 'bgm_boss_otakebi' | 'bgm_title', WT4CForm>> = {
      bgm_sector5: {
        intro: 'intro_glacier',
        introPatches: undefined,
        loop: ['loop_A_perimeter', 'loop_B_aurora'],
        bPatches: { 1: 'brass_fanfare', 2: 'lead_shred', 3: 'bell_arctic' },
      },
      bgm_sector6: {
        intro: 'intro_ascent',
        introPatches: { 1: 'brass_fanfare' },
        loop: ['loop_A_citadel', 'loop_B_triumph'],
        bPatches: { 0: 'bass_slap', 2: 'horn_naval', 3: 'brass_fanfare' },
      },
      bgm_boss_otakebi: {
        intro: 'intro_otakebi',
        introPatches: { 1: 'brass_fanfare' },
        loop: ['loop_A_shred', 'loop_B_heroic'],
        bPatches: { 0: 'bass_slap', 2: 'brass_fanfare', 3: 'pad_shimmer' },
      },
      bgm_title: {
        intro: 'intro_march',
        introPatches: { 2: 'lead_shred' },
        loop: ['loop_A_attract', 'loop_B_sortie'],
        bPatches: { 1: 'lead_shred', 2: 'brass_fanfare', 3: 'pad_shimmer' },
      },
    };
    for (const [id, track, bpm, key, introBars, loopBars] of WT4C_LOOP_TRACKS) {
      const f = form[id as keyof typeof form];
      expect(track.id).toBe(id);
      expect(track.bpm).toBe(bpm);
      expect(track.key).toBe(key);
      expect(track.stepsPerBar).toBe(16);
      const c = compileTrack(track);
      expect(c.stepsPerBar).toBe(16);
      expect(c.bpm).toBe(bpm);
      expect(c.stepDur).toBeCloseTo(60 / bpm / 4, 9);
      expect(c.loopStart).toBe(introBars * 16);
      expect(c.totalSteps).toBe((introBars + loopBars) * 16);
      // Intro + exactly two named loop sections (A / B), with the documented section patch swaps.
      expect(track.intro.map((s) => s.name)).toEqual([f.intro]);
      expect(track.loop.map((s) => s.name)).toEqual(f.loop);
      expect(track.intro[0]?.channelPatches).toEqual(f.introPatches);
      const b = track.loop[1];
      expect(b?.channelPatches).toEqual(f.bPatches);
      // Every B-section override really changes the channel's default patch.
      for (const [ch, patch] of Object.entries(f.bPatches)) {
        expect(track.channels.find((cdef) => cdef.channel === Number(ch))?.patch).not.toBe(patch);
      }
      // The B section is a real composition: every channel's A pattern is re-voiced / re-written.
      const aPatterns = track.loop[0]?.patterns ?? {};
      const bPatterns = b?.patterns ?? {};
      expect(Object.keys(bPatterns).map(Number).sort()).toEqual(Object.keys(aPatterns).map(Number).sort());
      for (const ch of Object.keys(aPatterns).map(Number)) expect(bPatterns[ch], `${id} loop ch${ch}`).not.toBe(aPatterns[ch]);
    }
    expect(new Set(WT4C_LOOP_TRACKS.map(([, , bpm]) => bpm)).size).toBe(4);
    expect(new Set(WT4C_LOOP_TRACKS.map(([, , , key]) => key)).size).toBe(4);
  });

  it('every new track is in-key, uses all 7 music voices, references only existing patches and leans on the 9 new YM2612 patches', () => {
    for (const [id, track, , , , , allowed] of WT4C_LOOP_TRACKS) {
      for (const pc of pitchClasses(track)) expect(allowed.has(pc), `${id} pitch class ${pc}`).toBe(true);
      const used = new Set(compileTrack(track).byStep.flatMap((s) => s.map((n) => n.channel)));
      expect([...used].sort(), id).toEqual([0, 1, 2, 3, 4, 5, 6]);
      for (const ch of track.channels) expect(ch.channel).toBeLessThan(MUSIC_VOICE_COUNT);
      for (const section of [...track.intro, ...track.loop]) {
        for (const [ch, override] of Object.entries(section.channelPatches ?? {})) {
          expect(PATCH_BANK[override ?? ''], `${id}/${section.name} ch${ch} → ${override}`).toBeDefined();
          expect(track.channels.find((c) => c.channel === Number(ch))?.patch, `${id}/${section.name} ch${ch}`).not.toBe(override);
        }
      }
      for (const step of compileTrack(track).byStep) {
        for (const n of step) expect(PATCH_BANK[n.patch], `${id} → ${n.patch}`).toBeDefined();
      }
      const usedPatches = new Set(compileTrack(track).byStep.flatMap((s) => s.map((n) => n.patch)));
      const fresh = WT3C_PATCHES.filter((p) => usedPatches.has(p));
      expect(fresh.length, `${id} new patches`).toBeGreaterThanOrEqual(4);
    }
    for (const [id, track, , , allowed] of WT4C_STINGERS) {
      for (const pc of pitchClasses(track)) expect(allowed.has(pc), `${id} pitch class ${pc}`).toBe(true);
      const used = new Set(compileTrack(track).byStep.flatMap((s) => s.map((n) => n.channel)));
      expect([...used].sort(), id).toEqual([0, 1, 2, 3, 4, 5, 6]);
      for (const step of compileTrack(track).byStep) {
        for (const n of step) expect(PATCH_BANK[n.patch], `${id} → ${n.patch}`).toBeDefined();
      }
    }
    // The stingers lean on the new patch set too.
    const stingPatches = new Set(WT4C_STINGERS.flatMap(([, t]) => compileTrack(t).byStep.flatMap((s) => s.map((n) => n.patch))));
    expect(WT3C_PATCHES.filter((p) => stingPatches.has(p)).length).toBeGreaterThanOrEqual(4);
  });

  it.each([
    ...WT4C_LOOP_TRACKS.map(([id, track]) => [id, track, 8] as const),
    ['bgm_victory', BGM_VICTORY, 5] as const,
    ['bgm_gameover', BGM_GAMEOVER, 4.5] as const,
  ])('renders %s through Sequencer + FmSynth: finite, |sample| <= 1, peak <= 0.92, healthy RMS', (id, track, seconds) => {
    const r = renderThroughSequencer(track, seconds);
    expect(r.ons).toBeGreaterThan(40);
    for (const [name, buf] of [['L', r.L], ['R', r.R]] as const) {
      const s = stats(buf);
      expect(s.finite, `${id}.${name} finite`).toBe(true);
      expect(s.peak, `${id}.${name} |sample| <= 1`).toBeLessThanOrEqual(1);
      expect(s.peak, `${id}.${name} peak <= 0.92`).toBeLessThanOrEqual(0.92);
      expect(s.rms, `${id}.${name} healthy RMS`).toBeGreaterThan(0.02);
    }
  });

  it('every section (including every channelPatches override) renders finite, bounded, audible PCM across a full pass', () => {
    const all: readonly (readonly [TrackId, TrackData])[] = [
      ...WT4C_LOOP_TRACKS.map(([id, t]) => [id, t] as const),
      ...WT4C_STINGERS.map(([id, t]) => [id, t] as const),
    ];
    for (const [id, track] of all) {
      const sections = renderFullTrack(track);
      expect(sections.map((s) => s.name)).toEqual([...track.intro, ...track.loop].map((s) => s.name));
      for (const s of sections) {
        expect(s.notes, `${id}/${s.name} notes`).toBeGreaterThan(20);
        expect(s.rms, `${id}/${s.name} audible`).toBeGreaterThan(0.05);
        expect(s.peak, `${id}/${s.name} bounded`).toBeLessThanOrEqual(0.95);
      }
    }
  });

  it.each(WT4C_STINGERS)(
    '%s is a one-shot stinger that fires onTrackEnd strictly after the final noteOff and chains into bgm_debrief',
    (id, track, minSec, maxSec) => {
      expect(track.loopMode).toBe('once');
      expect(track.thenTrack).toBe('bgm_debrief');
      const c = compileTrack(track);
      const duration = c.totalSteps * c.stepDur;
      expect(duration).toBeGreaterThanOrEqual(minSec);
      expect(duration).toBeLessThanOrEqual(maxSec);

      let now = 0;
      const ended: TrackId[] = [];
      const endedAt: number[] = [];
      const { sink, rec } = onceSink();
      const seq = new Sequencer(sink, () => now, {
        timers: null,
        onTrackEnd: (e) => {
          ended.push(e);
          endedAt.push(now);
        },
      });
      seq.register(track);
      seq.register(BGM_DEBRIEF);
      seq.play(id);

      const totalNotes = c.byStep.reduce((a, s) => a + s.length, 0);
      let guard = 0;
      while (rec.offs.length < totalNotes && guard++ < 4000) {
        now += 0.02;
        seq.tick();
      }
      expect(rec.offs).toHaveLength(totalNotes);
      const lastOff = Math.max(...rec.offs.map((o) => o));

      // Just before the final noteOff passes: the stinger still rings, nothing has ended.
      now = lastOff - 0.002;
      seq.tick();
      expect(ended).toEqual([]);
      expect(seq.state).toBe('playing');
      expect(seq.currentTrack).toBe(id);

      // Just after the final noteOff passes: onTrackEnd fires once and chains into the Hangar.
      now = lastOff + 0.001;
      seq.tick();
      expect(ended).toEqual([id]);
      expect(endedAt[0]).toBeGreaterThanOrEqual(lastOff);
      expect(seq.currentTrack).toBe('bgm_debrief');
      expect(seq.state).toBe('playing');
    },
  );

  it('bgm_boss_otakebi escalates cleanly with setTempoScale(1.15): faster steps AND note-offs, finite, bounded, healthy', () => {
    const base = renderThroughSequencer(BGM_BOSS_OTAKEBI, 6, 1);
    const fast = renderThroughSequencer(BGM_BOSS_OTAKEBI, 6, 1.15);
    // Step rate scales by the tempo factor (the sequencer gets ~15% further in the same wall time).
    expect(fast.position / base.position).toBeGreaterThan(1.12);
    expect(fast.position / base.position).toBeLessThan(1.18);
    expect(fast.ons).toBeGreaterThan(base.ons);
    // Bass note-on spacing AND note-off (key-down) time both track the scaled step length.
    const stepDelta = (r: TrackRender): number => (r.onTimes[1] as number) - (r.onTimes[0] as number);
    expect(stepDelta(fast) / stepDelta(base)).toBeCloseTo(1 / 1.15, 3);
    const keyDown = (r: TrackRender): number => (r.offTimes[0] as number) - (r.onTimes[0] as number);
    expect(keyDown(fast)).toBeLessThan(keyDown(base));
    expect(keyDown(fast) / keyDown(base)).toBeCloseTo(1 / 1.15, 2);
    // The escalated render stays finite, bounded, non-clipping and energetic.
    for (const [name, buf] of [['L', fast.L], ['R', fast.R]] as const) {
      const s = stats(buf);
      expect(s.finite, `tempo 1.15 ${name} finite`).toBe(true);
      expect(s.peak, `tempo 1.15 ${name} peak <= 0.92`).toBeLessThanOrEqual(0.92);
      expect(s.rms, `tempo 1.15 ${name} healthy RMS`).toBeGreaterThan(0.02);
    }
    expect(MIN_TEMPO_SCALE).toBe(0.75);
    expect(MAX_TEMPO_SCALE).toBe(1.25);
  });
});

// ---------------------------------------------------------------------------
// Act IV–V FM-Rock OST Overhaul (S7 / S8 / S9 / S10 / Crimson Sovereign)
// ---------------------------------------------------------------------------

const ACT45_STAGE_TRACKS: readonly [
  TrackId,
  TrackData,
  number,
  12 | 16,
  string,
  Set<number>,
][] = [
  ['bgm_sector7', BGM_SECTOR7, 148, 16, 'G Phrygian dominant', scale('G', 'Ab', 'B', 'C', 'D', 'Eb', 'F')],
  ['bgm_sector8', BGM_SECTOR8, 142, 12, 'A minor', scale('A', 'B', 'C', 'D', 'E', 'F', 'G')],
  ['bgm_sector9', BGM_SECTOR9, 156, 16, 'Bb minor', scale('Bb', 'C', 'Db', 'Eb', 'F', 'Gb', 'Ab', 'A')],
  ['bgm_sector10', BGM_SECTOR10, 162, 16, 'C minor', scale('C', 'D', 'Eb', 'F', 'G', 'Ab', 'Bb', 'B')],
];

const ACT45_ALL_TRACKS: readonly (readonly [TrackId, TrackData, Set<number>])[] = [
  ...ACT45_STAGE_TRACKS.map(([id, t, , , , allowed]) => [id, t, allowed] as const),
  ['bgm_boss_sovereign', BGM_BOSS_SOVEREIGN, scale('G', 'Ab', 'A', 'Bb', 'C', 'D', 'Eb', 'F#')],
];

function countMinor2ndClashes(track: TrackData): number {
  const c = compileTrack(track);
  const active: number[][] = Array.from({ length: c.totalSteps }, () => []);
  for (let st = 0; st < c.totalSteps; st++) {
    for (const note of c.byStep[st] ?? []) {
      if (note.channel < 0 || note.channel > 3) continue;
      for (let k = 0; k < note.steps && st + k < c.totalSteps; k++) {
        (active[st + k] as number[]).push(note.note);
      }
    }
  }
  let clashes = 0;
  for (const sounding of active) {
    let hit = false;
    for (let i = 0; i < sounding.length && !hit; i++) {
      for (let j = i + 1; j < sounding.length; j++) {
        const diff = Math.abs((sounding[i] as number) - (sounding[j] as number)) % 12;
        if (diff === 1 || diff === 11) {
          hit = true;
          break;
        }
      }
    }
    if (hit) clashes++;
  }
  return clashes;
}

function analyzeLeadLoop(track: TrackData): {
  uniquePitches: number;
  minMidi: number;
  maxMidi: number;
  range: number;
  straight8thRatio: number;
  syncopation16thRatio: number;
  restSteps: number;
} {
  const c = compileTrack(track);
  const loopSteps = c.totalSteps - c.loopStart;
  const active = new Array<boolean>(loopSteps).fill(false);
  const notes: { step: number; note: number; steps: number }[] = [];
  for (let st = c.loopStart; st < c.totalSteps; st++) {
    for (const n of c.byStep[st] ?? []) {
      if (n.channel !== 1) continue;
      const rel = st - c.loopStart;
      notes.push({ step: rel, note: n.note, steps: n.steps });
      for (let k = 0; k < n.steps && rel + k < loopSteps; k++) active[rel + k] = true;
    }
  }
  const uniquePitches = new Set(notes.map((n) => n.note)).size;
  const minMidi = Math.min(...notes.map((n) => n.note));
  const maxMidi = Math.max(...notes.map((n) => n.note));
  const straight8ths = notes.filter((n) => n.steps === 2 && n.step % 2 === 0).length;
  const sync16 = notes.filter(
    (n) => n.steps === 1 || (c.stepsPerBar === 16 ? n.step % 2 === 1 : n.step % 3 !== 0),
  ).length;
  return {
    uniquePitches,
    minMidi,
    maxMidi,
    range: maxMidi - minMidi,
    straight8thRatio: straight8ths / notes.length,
    syncopation16thRatio: sync16 / notes.length,
    restSteps: active.filter((x) => !x).length,
  };
}

describe('Act IV–V YM2612 FM-Rock OST Overhaul (S7–S10 & Crimson Sovereign)', () => {
  it('organ_sovereign and synth_brass_edge render finite, bounded, audible, mutually distinct waveforms', () => {
    const names = ['organ_sovereign', 'synth_brass_edge'] as const;
    const renders = new Set<string>();
    for (const name of names) {
      const patch = PATCH_BANK[name] as FmPatch;
      expect(patch, name).toBeDefined();
      expect(patch.kind).toBe('fm');
      expect(patch.name).toBe(name);
      expect(patch.ops).toHaveLength(4);
      const core = makeCore();
      core.noteOn(0, name, 60, 1);
      const buf = renderFrames(core, SR);
      const s = stats(buf);
      expect(s.finite, `${name} finite`).toBe(true);
      expect(s.peak, `${name} bounded`).toBeLessThanOrEqual(1);
      expect(s.peak, `${name} audible`).toBeGreaterThan(0.05);
      expect(s.rms, `${name} energy`).toBeGreaterThan(0.01);
      expect(s.zeroCrossings, `${name} pitched`).toBeGreaterThan(100);
      renders.add(`${s.zeroCrossings}/${s.rms.toFixed(3)}`);
    }
    expect(renders.size).toBe(names.length);
  });

  it('enforces Act IV–V compositional guards: distinct keys/meters/grooves, 24b+ stage loops, 32b+ Sovereign concerto & zero minor-2nd clashes', () => {
    // Distinct BPMs and keys across all 4 Act IV–V stages + Sovereign
    expect(new Set(ACT45_STAGE_TRACKS.map(([, , bpm]) => bpm)).size).toBe(4);
    expect(new Set([...ACT45_STAGE_TRACKS.map(([, , , , key]) => key), BGM_BOSS_SOVEREIGN.key]).size).toBe(5);

    // Zero copy-pasted drum kits across all loop sections of S7–S10 & Sovereign
    const drumSigs = new Set<string>();
    let totalLoopSections = 0;

    for (const [id, track, bpm, stepsPerBar, key] of ACT45_STAGE_TRACKS) {
      expect(track.bpm, id).toBe(bpm);
      expect(track.stepsPerBar, id).toBe(stepsPerBar);
      expect(track.key, id).toBe(key);
      expect(track.intro.reduce((a, s) => a + s.bars, 0), `${id} 4-bar intro`).toBe(4);
      const loopBars = track.loop.reduce((a, s) => a + s.bars, 0);
      expect(loopBars, `${id} loop >= 24 bars`).toBeGreaterThanOrEqual(24);
      expect(countMinor2ndClashes(track), `${id} zero minor-2nd clashes`).toBe(0);

      const lead = analyzeLeadLoop(track);
      expect(lead.maxMidi, `${id} lead <= F6`).toBeLessThanOrEqual(89);
      expect(lead.straight8thRatio, `${id} straight 8ths <= 52%`).toBeLessThanOrEqual(0.52);
      expect(lead.syncopation16thRatio, `${id} 16th/sync >= 15%`).toBeGreaterThanOrEqual(0.15);
      expect(lead.restSteps, `${id} rests >= 6`).toBeGreaterThanOrEqual(6);

      for (const s of track.loop) {
        totalLoopSections++;
        drumSigs.add(`${s.patterns[4]}||${s.patterns[5]}||${s.patterns[6]}`);
      }
    }

    // S8 specifically uses 12/8 meter
    expect(BGM_SECTOR8.stepsPerBar).toBe(12);

    // Crimson Sovereign finale concerto guards
    expect(BGM_BOSS_SOVEREIGN.bpm).toBe(170);
    expect(BGM_BOSS_SOVEREIGN.key).toBe('G harmonic minor');
    expect(BGM_BOSS_SOVEREIGN.channels).not.toBe(BGM_BOSS_OTAKEBI.channels);
    expect(BGM_BOSS_SOVEREIGN.intro.reduce((a, s) => a + s.bars, 0)).toBe(4);
    expect(BGM_BOSS_SOVEREIGN.loop.length).toBeGreaterThanOrEqual(3);
    expect(BGM_BOSS_SOVEREIGN.loop.reduce((a, s) => a + s.bars, 0)).toBeGreaterThanOrEqual(32);
    expect(countMinor2ndClashes(BGM_BOSS_SOVEREIGN)).toBe(0);

    const sovLead = analyzeLeadLoop(BGM_BOSS_SOVEREIGN);
    expect(sovLead.uniquePitches, 'Sovereign >= 22 unique lead pitches').toBeGreaterThanOrEqual(22);
    expect(sovLead.range, 'Sovereign >= 26-semitone lead range').toBeGreaterThanOrEqual(26);
    expect(sovLead.maxMidi, 'Sovereign lead <= G6').toBeLessThanOrEqual(91);
    expect(sovLead.straight8thRatio, 'Sovereign straight 8ths < 45%').toBeLessThan(0.45);
    expect(sovLead.syncopation16thRatio, 'Sovereign 16th/sync >= 25%').toBeGreaterThanOrEqual(0.25);
    expect(sovLead.restSteps, 'Sovereign rests >= 8').toBeGreaterThanOrEqual(8);

    for (const s of BGM_BOSS_SOVEREIGN.loop) {
      totalLoopSections++;
      drumSigs.add(`${s.patterns[4]}||${s.patterns[5]}||${s.patterns[6]}`);
    }
    expect(drumSigs.size).toBe(totalLoopSections);
  });

  it('every Act IV–V track is in-key, uses all 7 music channels, valid channelPatches overrides, and renders finite bounded PCM across every section with no DC drift', () => {
    for (const [id, track, allowed] of ACT45_ALL_TRACKS) {
      for (const pc of pitchClasses(track)) expect(allowed.has(pc), `${id} pitch class ${pc}`).toBe(true);
      const compiled = compileTrack(track);
      const usedCh = new Set(compiled.byStep.flatMap((s) => s.map((n) => n.channel)));
      expect([...usedCh].sort(), id).toEqual([0, 1, 2, 3, 4, 5, 6]);

      for (const section of [...track.intro, ...track.loop]) {
        for (const [ch, override] of Object.entries(section.channelPatches ?? {})) {
          expect(PATCH_BANK[override ?? ''], `${id}/${section.name} ch${ch} → ${override}`).toBeDefined();
          expect(track.channels.find((c) => c.channel === Number(ch))?.patch, `${id}/${section.name} ch${ch}`).not.toBe(
            override,
          );
        }
      }

      // Full-pass offline PCM render of every section + channelPatches override
      const core = makeCore();
      const spb = Math.max(1, Math.round(compiled.stepDur * SR));
      let offset = 0;
      for (const section of [...track.intro, ...track.loop]) {
        const steps = section.bars * compiled.stepsPerBar;
        let sumSq = 0;
        let sum = 0;
        let peak = 0;
        let n = 0;
        let notes = 0;
        let finite = true;
        for (let st = 0; st < steps; st++) {
          for (const note of compiled.byStep[offset + st] ?? []) {
            notes++;
            core.handleMessage({
              type: 'noteOn',
              time: 0,
              channel: note.channel,
              patch: note.patch,
              note: note.note,
              velocity: note.vel,
              pan: note.pan,
              duration: note.steps * compiled.stepDur,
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
        const rms = Math.sqrt(sumSq / n);
        const dc = Math.abs(sum / n);
        expect(finite, `${id}/${section.name} finite`).toBe(true);
        expect(notes, `${id}/${section.name} notes`).toBeGreaterThan(20);
        expect(rms, `${id}/${section.name} audible RMS > 0.05`).toBeGreaterThan(0.05);
        expect(peak, `${id}/${section.name} peak <= 0.95`).toBeLessThanOrEqual(0.95);
        expect(dc, `${id}/${section.name} bounded DC`).toBeLessThan(0.06);
      }
    }
  });

  it('bgm_boss_sovereign escalates cleanly with setTempoScale(1.15): faster steps AND note-offs, finite, bounded, healthy', () => {
    const base = renderThroughSequencer(BGM_BOSS_SOVEREIGN, 6, 1);
    const fast = renderThroughSequencer(BGM_BOSS_SOVEREIGN, 6, 1.15);
    expect(fast.position / base.position).toBeGreaterThan(1.12);
    expect(fast.position / base.position).toBeLessThan(1.18);
    expect(fast.ons).toBeGreaterThan(base.ons);
    const stepDelta = (r: TrackRender): number => (r.onTimes[1] as number) - (r.onTimes[0] as number);
    expect(stepDelta(fast) / stepDelta(base)).toBeCloseTo(1 / 1.15, 3);
    const keyDown = (r: TrackRender): number => (r.offTimes[0] as number) - (r.onTimes[0] as number);
    expect(keyDown(fast)).toBeLessThan(keyDown(base));
    expect(keyDown(fast) / keyDown(base)).toBeCloseTo(1 / 1.15, 2);
    for (const [name, buf] of [['L', fast.L], ['R', fast.R]] as const) {
      const s = stats(buf);
      expect(s.finite, `sovereign tempo 1.15 ${name} finite`).toBe(true);
      expect(s.peak, `sovereign tempo 1.15 ${name} peak <= 0.92`).toBeLessThanOrEqual(0.92);
      expect(s.rms, `sovereign tempo 1.15 ${name} healthy RMS`).toBeGreaterThan(0.02);
    }
  });
});

// ---------------------------------------------------------------------------
// v0.4 WT1C — Seeker/Rail, Hades Progression, Klaxon Ducking & Arcade Cues
// ---------------------------------------------------------------------------

const V05_NEW_SFX_IDS: readonly SfxId[] = [
  'shot_seeker',
  'shot_seeker_hi',
  'shot_seeker_max',
  'shot_flamer',
  'shot_flamer_hi',
  'shot_flamer_max',
  'shot_spread_max',
  'shot_flame_max',
  'shot_beam_max',
  'pickup_power_near',
  'weapon_level_up_hi',
  'kill_crunch_max',
  'proc_wildfire_arc',
  'aoe_inferno_blast',
  'aoe_volt_blast',
  'aoe_breach_blast',
  'aoe_buckshot_blast',
  'boon_picked',
  'hammer_picked',
  'sector_start',
  'miniboss_caution',
  'victory_flyoff',
  'boss_enrage',
  'boss_wind_cue',
  'player_chilled',
];

const V05_NEW_PATCHES: readonly string[] = [
  'sfx_seeker',
  'sfx_flamer_roar',
  'psg_flamer_crackle',
  'psg_flamer_boil',
  'sfx_beam_prism_hi',
  'sfx_shot_spread_max',
  'sfx_radar_ping',
  'sfx_mach_climb',
  'sfx_wind_whistle',
  'sfx_frost_chime',
];

describe('v0.5 WT1C — 5-Weapon 3-Band Escalation, Fire Shark Flamer, Hades Progression, Klaxon Ducking & AoE SFX', () => {
  const sdb = (gain: number): number => 20 * Math.log10(gain);

  it('registers all v0.4/v0.5 SfxIds in SFX_BANK with valid patches, bounds, timings & finite audible stereo PCM', () => {
    const bankKeys = Object.keys(SFX_BANK) as SfxId[];
    for (const id of V05_NEW_SFX_IDS) {
      expect(bankKeys, id).toContain(id);
      const def = SFX_BANK[id];
      expect(def.id).toBe(id);
      expect(def.steps.length, `${id} non-empty`).toBeGreaterThanOrEqual(2);
      expect(def.priority, `${id} does not encroach on PRIORITY_PROTECTED`).toBeLessThan(PRIORITY_PROTECTED);
      expect(def.steps.some((st) => st.pan === 0), `${id} has centered step for pan law`).toBe(true);
      for (const st of def.steps) {
        expect(PATCH_BANK[st.patch], `${id} → ${st.patch}`).toBeDefined();
        expect(st.vel, `${id} vel`).toBeGreaterThan(0);
        expect(st.vel, `${id} vel <= 1`).toBeLessThanOrEqual(1);
        expect(st.dur, `${id} dur > 0`).toBeGreaterThan(0);
        expect(Math.abs(st.pan), `${id} pan <= 0.45`).toBeLessThanOrEqual(MAX_EVENT_PAN);
      }

      const core = makeCore();
      core.triggerSfx(id);
      const { L, R } = renderStereo(core, SR);
      for (const [ch, buf] of [['L', L], ['R', R]] as const) {
        const s = stats(buf);
        expect(s.finite, `${id}.${ch} finite`).toBe(true);
        expect(s.peak, `${id}.${ch} bounded`).toBeLessThanOrEqual(1);
        expect(s.rms, `${id}.${ch} audible`).toBeGreaterThan(0.001);
      }
    }

    // All new v0.4/v0.5 patches exist in PATCH_BANK and render finite, bounded, audible waveforms.
    for (const name of V05_NEW_PATCHES) {
      const patch = PATCH_BANK[name];
      expect(patch, name).toBeDefined();
      const core = makeCore();
      core.noteOn(patch!.kind === 'psg' ? 6 : 0, name, 69, 1);
      const s = stats(renderFrames(core, SR / 2, 'music'));
      expect(s.finite, name).toBe(true);
      expect(s.peak, `${name} bounded`).toBeLessThanOrEqual(1);
      expect(s.rms, `${name} audible`).toBeGreaterThan(0.001);
    }

    // Signature timings and musical profiles.
    const span = (id: SfxId): number => Math.max(...SFX_BANK[id].steps.map((st) => st.at + st.dur));
    expect(span('sector_start')).toBeCloseTo(0.18, 6);
    expect(span('miniboss_caution')).toBeCloseTo(0.45, 6);
    expect(SFX_BANK.miniboss_caution.steps.filter((st) => st.patch === 'sfx_radar_ping')).toHaveLength(2);
    expect(SFX_BANK.hammer_picked.steps.some((st) => st.patch === 'anvil_clang')).toBe(true);
    expect(SFX_BANK.hammer_picked.steps.filter((st) => st.patch === 'sfx_brass_stab').length).toBeGreaterThanOrEqual(3);
  });

  it('routes wpn_seeker and wpn_flamer shots across 3 bands (Lv 1–2 / Lv 3–4 / Lv 5–6) & 5-step weapon_level_up ladder', () => {
    expect(SEEKER_SHOT_COOLDOWN_S).toBe(0.09);
    expect(FLAMER_SHOT_COOLDOWN_S).toBe(0.09);

    for (const [weapon, base, hi, max] of [
      ['wpn_seeker', 'shot_seeker', 'shot_seeker_hi', 'shot_seeker_max'],
      ['wpn_flamer', 'shot_flamer', 'shot_flamer_hi', 'shot_flamer_max'],
    ] as const) {
      let prevGain = 0;
      for (const value of [1, 2, 3, 4, 5, 6]) {
        const res = sfxForEvent(ev('player_shot_fired', { weapon, value }))!;
        const expectedId = value >= 5 ? max : value >= 3 ? hi : base;
        expect(res.id, `${weapon} Lv${value}`).toBe(expectedId);
        expect(res.pitch, `${weapon} Lv${value} P1 pitch`).toBe(0);
        expect(res.gain, `${weapon} Lv${value} gain`).toBeCloseTo(shotTierGain(value), 9);
        expect(res.gain, `${weapon} Lv${value} strictly rising`).toBeGreaterThan(prevGain);
        expect(sdb(res.gain), `${weapon} Lv${value} <= +2 dB`).toBeLessThanOrEqual(MAX_SHOT_BOOST_DB + 1e-9);
        prevGain = res.gain;
      }
      // Hi/Max layers enrich the base cue while keeping the same cooldown.
      expect(SFX_BANK[hi].steps.length).toBeGreaterThan(SFX_BANK[base].steps.length);
      expect(SFX_BANK[hi].cooldown).toBe(SFX_BANK[base].cooldown);
      expect(SFX_BANK[max].cooldown).toBe(SFX_BANK[base].cooldown);
      // P2 keeps the +2 semitone detune.
      expect(sfxForEvent(ev('player_shot_fired', { weapon, value: 2, pilot: 1 }))?.pitch).toBe(2);
    }

    // Seeker layers FM chirp + PSG thruster whoosh; Flamer layers Alg 1 furnace roar + 16-bit LFSR crackle/boil.
    expect(SFX_BANK.shot_seeker.steps.map((st) => PATCH_BANK[st.patch]!.kind)).toEqual(['fm', 'psg']);
    expect(SFX_BANK.shot_flamer.steps.map((st) => st.patch)).toEqual(['sfx_flamer_roar', 'psg_flamer_crackle']);
    expect(SFX_BANK.shot_flamer_max.steps.map((st) => st.patch)).toEqual([
      'sfx_flamer_roar',
      'sfx_flamer_roar',
      'psg_flamer_boil',
    ]);

    // 5-step ascending weapon_level_up ladder: Lv2 (+0), Lv3 (+2), Lv4 (+5), Lv5 (weapon_level_up_hi +7), Lv6 (weapon_level_max +12).
    expect(sfxForEvent(ev('weapon_level_up', { kind: 'level', value: 2 }))).toMatchObject({ id: 'weapon_level_up', pitch: 0 });
    expect(sfxForEvent(ev('weapon_level_up', { kind: 'level', value: 3 }))).toMatchObject({ id: 'weapon_level_up', pitch: 2 });
    expect(sfxForEvent(ev('weapon_level_up', { kind: 'level', value: 4 }))).toMatchObject({ id: 'weapon_level_up', pitch: 5 });
    expect(sfxForEvent(ev('weapon_level_up', { kind: 'level', value: 5 }))).toMatchObject({ id: 'weapon_level_up_hi', pitch: 7 });
    expect(sfxForEvent(ev('weapon_level_up', { kind: 'level', value: 6 }))).toMatchObject({ id: 'weapon_level_max', pitch: 0 });
    expect(sfxForEvent(ev('weapon_level_up', { kind: 'max', value: 6 }))).toMatchObject({ id: 'weapon_level_max', pitch: 0 });
  });

  it('sustained 2-second 2P Lv 6 firing stays strictly <= 6 / 25 active SFX voices with finite bounded stereo peak <= 1.0 across ALL 6 weapons', () => {
    const weapons = WEAPON_PLANE_ORDER;
    const ticks = 120; // 2.0 seconds @ 60 Hz
    const framesPerTick = Math.round(SR / 60);

    for (const weapon of weapons) {
      const router = new SfxRouter();
      const core = makeCore();
      let peakVoices = 0;
      let peakAbs = 0;
      let allFinite = true;

      for (let t = 0; t < ticks; t++) {
        const now = t / 60;
        const routed = router.route(
          [
            ev('player_shot_fired', { weapon, value: 6, pilot: 0, xFx: 20_000 }),
            ev('player_shot_fired', { weapon, value: 6, pilot: 1, xFx: 50_000 }),
          ],
          now,
        );
        for (const tr of routed.triggers) {
          core.triggerSfx(tr.sfx, tr.gain, tr.pitch, tr.pan);
        }
        // Step 1 tick in 128-frame quanta so mid-tick staggered steps are measured at true peak!
        let remaining = framesPerTick;
        while (remaining > 0) {
          const n = Math.min(128, remaining);
          core.render(n);
          for (let i = 0; i < n; i++) {
            const sL = core.sfxL[i] as number;
            const sR = core.sfxR[i] as number;
            if (!Number.isFinite(sL) || !Number.isFinite(sR)) {
              allFinite = false;
            }
            const absL = Math.abs(sL);
            const absR = Math.abs(sR);
            if (absL > peakAbs) peakAbs = absL;
            if (absR > peakAbs) peakAbs = absR;
          }
          let activeSfx = 0;
          for (let v = SFX_VOICE_FIRST; v < VOICE_COUNT; v++) {
            if (core.voices[v]?.active) activeSfx++;
          }
          if (activeSfx > peakVoices) peakVoices = activeSfx;
          remaining -= n;
        }
      }

      expect(peakVoices, `${weapon} 2P Lv 6 2s sustained peak voices <= 6 / 25`).toBeLessThanOrEqual(6);
      expect(peakVoices, `${weapon} 2P Lv 6 audible (> 0 voices)`).toBeGreaterThan(0);
      expect(allFinite, `${weapon} 2P Lv 6 2s sustained stereo samples all finite`).toBe(true);
      expect(peakAbs, `${weapon} 2P Lv 6 2s sustained stereo peak <= 1.0`).toBeLessThanOrEqual(1.0);
      expect(peakAbs, `${weapon} 2P Lv 6 2s sustained stereo non-silent (> 0)`).toBeGreaterThan(0);
    }
  });

  it('throttles aoe_pulse cues at 75 ms (priority 2) and routes proc_wildfire_arc under global 2/100ms proc cap', () => {
    expect(AOE_PULSE_COOLDOWN_S).toBe(0.075);
    expect(aoePulseSfxForKind('inferno_blast')).toBe('aoe_inferno_blast');
    expect(aoePulseSfxForKind('volt_blast')).toBe('aoe_volt_blast');
    expect(aoePulseSfxForKind('breach_blast')).toBe('aoe_breach_blast');
    expect(aoePulseSfxForKind('buckshot_blast')).toBe('aoe_buckshot_blast');
    expect(procSfxForKind('wildfire_arc')).toBe('proc_wildfire_arc');

    const r = new SfxRouter();
    const first = r.route([ev('aoe_pulse', { kind: 'inferno_blast', pilot: 0 })], 1.0);
    expect(first.triggers).toHaveLength(1);
    expect(first.triggers[0]).toMatchObject({ sfx: 'aoe_inferno_blast', priority: 2 });
    // Throttled within 75 ms for same pilot
    expect(r.route([ev('aoe_pulse', { kind: 'inferno_blast', pilot: 0 })], 1.04).triggers).toHaveLength(0);
    // Allowed again at >= 75 ms
    expect(r.route([ev('aoe_pulse', { kind: 'inferno_blast', pilot: 0 })], 1.08).triggers).toHaveLength(1);

    // Wildfire arc shares the global 2 / 100 ms proc window cap.
    const rp = new SfxRouter();
    expect(rp.route([ev('evolution_proc', { kind: 'wildfire_arc' })], 2.0).triggers.map((t) => t.sfx)).toEqual([
      'proc_wildfire_arc',
    ]);
    expect(rp.route([ev('evolution_proc', { kind: 'wildfire_arc' })], 2.02).triggers.map((t) => t.sfx)).toEqual([
      'proc_wildfire_arc',
    ]);
    expect(rp.route([ev('evolution_proc', { kind: 'wildfire_arc' })], 2.04).triggers).toEqual([]);
  });

  it('routes all new Hades progression, boss mechanics & arcade presentation AudioSimEvents cleanly and obeys stereo pan law', () => {
    const cases: ReadonlyArray<readonly [AudioSimEvent, SfxId]> = [
      [ev('boon_picked'), 'boon_picked'],
      [ev('hammer_picked'), 'hammer_picked'],
      [ev('miniboss_warning'), 'miniboss_caution'],
      [ev('victory_flyoff'), 'victory_flyoff'],
      [ev('sector_start'), 'sector_start'],
      [ev('boss_enrage'), 'boss_enrage'],
      [ev('boss_wind_cue'), 'boss_wind_cue'],
      [ev('player_chilled'), 'player_chilled'],
    ];
    for (const [event, expectedId] of cases) {
      expect(sfxForEvent(event)?.id, `${event.type}:${event.kind ?? ''}`).toBe(expectedId);
    }
    // beam_cancelled is an intentional silent VFX/sim event.
    expect(sfxForEvent(ev('beam_cancelled'))).toBeNull();

    // Pan law: xFx = 0 stays centered, xFx = W pans to +0.45, xFx = 1 pans to ~ -0.45.
    const panCases: readonly AudioSimEvent['type'][] = [
      'boon_picked',
      'hammer_picked',
      'miniboss_warning',
      'victory_flyoff',
      'sector_start',
      'boss_enrage',
      'boss_wind_cue',
      'player_chilled',
    ];
    for (const type of panCases) {
      expect(new SfxRouter().route([ev(type, { xFx: 0 })], 0).triggers[0]?.pan, `${type} xFx=0`).toBe(0);
      expect(new SfxRouter().route([ev(type, { xFx: AUDIO_PLAYFIELD_W_FX })], 0).triggers[0]?.pan, `${type} xFx=W`).toBeCloseTo(
        MAX_EVENT_PAN,
        6,
      );
      expect(new SfxRouter().route([ev(type, { xFx: 1 })], 0).triggers[0]?.pan, `${type} xFx=1`).toBeCloseTo(-MAX_EVENT_PAN, 3);
    }

    // player_chilled respects per-pilot cooldown so cryo zone edges never spam.
    const r = new SfxRouter();
    expect(r.route([ev('player_chilled', { pilot: 0 }), ev('player_chilled', { pilot: 0 })], 1).triggers).toHaveLength(1);
    expect(r.route([ev('player_chilled', { pilot: 1 })], 1.05).triggers).toHaveLength(1);
    expect(r.route([ev('player_chilled', { pilot: 0 })], 1.1).triggers).toHaveLength(0);
    expect(r.route([ev('player_chilled', { pilot: 0 })], 1.3).triggers).toHaveLength(1);
  });

  it('applies −6 dB / 1.5 s music ducking to SFX_BANK.boss_warning klaxon', () => {
    expect(BOSS_WARNING_DUCK).toEqual({ db: -6, hold: 1.5 });
    expect(SFX_BANK.boss_warning.duck).toEqual({ db: -6, hold: 1.5 });
    const r = new SfxRouter();
    const res = r.route([ev('boss_warning')], 2.5);
    expect(res.triggers.map((t) => t.sfx)).toEqual(['boss_warning']);
    expect(res.ducks).toEqual([{ db: -6, hold: 1.5 }]);
  });

  it('makes the reactor the strongest attack in the destruction sequence at 48 kHz', () => {
    const core = makeCore();
    core.triggerSfx('boss_defeat_chain');
    const { L, R } = renderStereo(core, SR * 84 / 60);
    const attack = (tick: number): number => {
      const start = tick * SR / 60;
      const end = start + SR / 10;
      return Math.hypot(stats(L.subarray(start, end)).rms, stats(R.subarray(start, end)).rms);
    };
    expect(attack(76)).toBeGreaterThan(Math.max(...[0, 20, 36, 52, 64].map(attack)));
  });

  it('holds Core clear for the large banner, independent of batch order, ring reuse and audio time', () => {
    for (const reverse of [false, true]) {
      const r = new SfxRouter();
      const defeat = { type: 'boss_defeated' as const, xFx: AUDIO_PLAYFIELD_W_FX };
      const clear = { type: 'sector_cleared' as const, pan: -0.3 };
      const batch = reverse ? [clear, defeat] : [defeat, clear];
      const first = r.route(batch, 10, { tick: 100, age: 0 });
      expect(first.triggers).toMatchObject([{ sfx: 'boss_impact', pan: MAX_EVENT_PAN }]);
      expect(first.ducks).toEqual([{ db: -6, hold: 2.6 }]);
      defeat.xFx = 0;
      clear.pan = 0;
      expect(r.route(batch, 10, { tick: 100, age: 0 }).triggers).toEqual([]);
      expect(r.route([], 90, { tick: 108, age: 0 }).triggers).toEqual([]);
      expect(r.route([], 90, { tick: 176, age: 68 }).triggers).toMatchObject([{ sfx: 'boss_reactor', pan: MAX_EVENT_PAN }]);
      expect(r.route([], 90, { tick: 183, age: 75 }).triggers).toEqual([]);
      expect(r.route([], 90, { tick: 184, age: 76 }).triggers).toMatchObject([{ sfx: 'sector_clear', pan: -0.3 }]);
      expect(r.hasPendingWreck).toBe(false);
      expect(r.route([], 90, { tick: 185, age: 76 }).triggers).toEqual([]);
    }
  });

  it('keeps previews, no-boss clears and retreats independent of live wrecks', () => {
    const r = new SfxRouter();
    expect(r.route([ev('boss_defeated')], 0).triggers).toMatchObject([{ sfx: 'boss_defeat_chain' }]);
    expect(r.route([ev('sector_cleared')], 1, null).triggers).toMatchObject([{ sfx: 'sector_clear' }]);
    expect(r.route([ev('sector_cleared', { kind: 'timeout' })], 2).triggers).toMatchObject([{ sfx: 'sector_retreat' }]);
    expect(r.hasPendingWreck).toBe(false);
    expect(r.route([], 3, { tick: 100, age: 68 }).triggers).toEqual([]);
  });

  it('drops the remaining wreck sounds on reset, abort, or skipping out of clear grace', () => {
    for (const action of ['reset', 'clearPendingDelayed', 'skip'] as const) {
      const r = new SfxRouter();
      r.route([ev('boss_defeated'), ev('sector_cleared'), ev('graze')], 0, { tick: 1, age: 0 });
      expect(r.hasPendingWreck).toBe(true);
      if (action === 'skip') r.route([], 0, null);
      else r[action]();
      expect(r.hasPendingWreck).toBe(false);
      expect(r.route([ev('graze')], 0.01).triggers).toHaveLength(action === 'reset' ? 1 : 0);
      expect(r.route([], 2, { tick: 77, age: 68 }).triggers).toEqual([]);
      expect(r.route([], 3, { tick: 85, age: 76 }).triggers).toEqual([]);
    }
  });

  type PostedMsg = { type: string; sfx?: string; pitch?: number; messages?: readonly PostedMsg[] };
  async function withWorklet(check: (
    engine: AudioEngine, posted: PostedMsg[], fakeCtx: { currentTime: number }, gains: { value: number }[],
  ) => Promise<void>): Promise<void> {
    const origNode = globalThis.AudioWorkletNode;
    const posted: PostedMsg[] = [];
    globalThis.AudioWorkletNode = class {
      port = { postMessage: (msg: PostedMsg) => posted.push(msg) };
      connect() {}
      disconnect() {}
    } as unknown as typeof AudioWorkletNode;

    const node = {
      threshold: { value: 0 },
      knee: { value: 0 },
      ratio: { value: 0 },
      attack: { value: 0 },
      release: { value: 0 },
      gain: { value: 1, cancelScheduledValues() {}, setValueAtTime() {}, setTargetAtTime() {}, linearRampToValueAtTime() {} },
      connect() {},
      disconnect() {},
    };
    const gains: { value: number }[] = [];
    const fakeCtx = {
      state: 'suspended' as AudioContextState,
      currentTime: 10,
      destination: {},
      addEventListener() {},
      createDynamicsCompressor: () => node,
      audioWorklet: { addModule: async () => {} },
      createGain: () => {
        const gain = { ...node.gain, setTargetAtTime(value: number) { this.value = value; } };
        gains.push(gain);
        return { ...node, gain };
      },
      resume: async () => {
        fakeCtx.state = 'running';
      },
      suspend: async () => {
        fakeCtx.state = 'suspended';
      },
      close: async () => {
        fakeCtx.state = 'closed';
      },
    };

    try {
      const engine = new AudioEngine({
        createContext: () => fakeCtx as unknown as AudioContext,
        workletUrl: 'data:text/javascript,',
        sequencerTimers: null,
      });
      await engine.unlock();

      try {
        await check(engine, posted, fakeCtx, gains);
      } finally {
        await engine.dispose();
      }
    } finally {
      globalThis.AudioWorkletNode = origNode;
    }
  }

  it('ducks only the music during game pause, preserving transport, mute and live volume changes', async () => {
    await withWorklet(async (engine, _posted, _ctx, gains) => {
      const [master, , music, sfx] = gains;
      engine.playMusic('bgm_sector1');
      engine.setPauseDucked(true);
      expect(engine.sequencer.state).toBe('playing');
      expect(music!.value).toBeCloseTo(0.7 * 10 ** (-8 / 20));
      expect(sfx!.value).toBe(0.9);
      engine.setVolumes({ muted: true, music: 0.5 });
      expect(music!.value).toBeCloseTo(0.5 * 10 ** (-8 / 20));
      engine.setPauseDucked(false);
      expect(master!.value).toBe(0);
      expect(music!.value).toBe(0.5);
    });
  });

  it('keeps proc variants on the normal muted and reduced SFX path and ignores blurred events', async () => {
    await withWorklet(async (engine, posted, _ctx, gains) => {
      const [master, , , sfx] = gains;
      const event = ev('evolution_proc', { kind: 'breach_beacon' });
      engine.setMuted(true);
      engine.handleEvents([event]);
      expect(master?.value).toBe(0);
      engine.setVolumes({ muted: false, sfx: 0.25 });
      engine.handleEvents([event]);
      expect(master?.value).toBeGreaterThan(0);
      expect(sfx?.value).toBe(0.25);
      const cues = posted.flatMap(m => m.messages ?? [m]).filter(m => m.type === 'sfxTrigger');
      expect(cues).toMatchObject([{ sfx: 'sector_start', pitch: -5 }, { sfx: 'sector_start', pitch: -5 }]);
      await engine.suspendForBlur();
      posted.length = 0;
      engine.handleEvents([ev('boss_attack_cue', { kind: 'charge_lunge' })]);
      expect(posted).toEqual([]);
    });
  });

  it('keeps UI and blur off the wreck clock and resumes without replaying skipped beats', async () => {
    await withWorklet(async (engine, posted, ctx) => {
      engine.handleEvents([ev('boss_defeated'), ev('sector_cleared')], { tick: 100, age: 0 });
      ctx.currentTime += 20;
      engine.playUi('ui_nav');
      engine.handleEvents([], { tick: 120, age: 12 });
      engine.handleEvents([], { tick: 121, age: 12 });
      await engine.suspendForBlur();
      engine.handleEvents([], { tick: 136, age: 28 });
      await engine.resumeFromBlur();
      engine.handleEvents([], { tick: 137, age: 29 });
      engine.handleEvents([], { tick: 152, age: 44 });
      engine.handleEvents([], { tick: 176, age: 68 });
      engine.handleEvents([], { tick: 184, age: 76 });
      const cues = posted.flatMap(m => m.messages ?? [m]).filter(m => m.type === 'sfxTrigger');
      expect(cues.map(m => m.sfx)).toEqual(['boss_impact', 'ui_nav', 'boss_blast_1', 'boss_blast_3', 'boss_reactor', 'sector_clear']);
    });
  });

  it('AudioEngine.clearPendingDelayed() cancels the reactor and fanfare on abort', async () => {
    await withWorklet(async (engine, posted, ctx) => {
      engine.handleEvents([ev('boss_defeated'), ev('sector_cleared')], { tick: 1, age: 0 });
      engine.clearPendingDelayed();
      ctx.currentTime += 2;
      engine.playUi('ui_nav');
      engine.handleEvents([], { tick: 77, age: 68 });
      engine.handleEvents([], { tick: 85, age: 76 });
      const cues = posted.flatMap(m => m.messages ?? [m]).filter(m => m.type === 'sfxTrigger');
      expect(cues.map(m => m.sfx)).toEqual(['boss_impact', 'ui_nav']);
    });
  });

  it('WT1-Rem sector_start SFX routes cleanly once per eligible sector start (campaign & drop-in seg 0 tick 1, never boss practice)', () => {
    const r = new SfxRouter();
    const res = r.route([ev('sector_start', { kind: 'sec_1_emerald_foothills', value: 0 })], 1.0);
    expect(res.triggers.map((t) => t.sfx)).toEqual(['sector_start']);
    // Respects cooldown so duplicate emissions on the same tick cannot double-fire.
    const dup = r.route([ev('sector_start', { kind: 'sec_1_emerald_foothills', value: 0 })], 1.01);
    expect(dup.triggers).toEqual([]);
  });

  it('preserves 32-voice pool, priority-10 protection, 2/100ms proc cap, and leaves all 13 OST tracks passing DSP bounds untouched', () => {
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

    // All 26 YM2612 OST tracks (18 Core + 8 Classic) still compile and render within strict DSP bounds.
    expect(CORE_TRACK_IDS).toHaveLength(18);
    expect(ALL_TRACK_IDS).toHaveLength(26);
    for (const id of ALL_TRACK_IDS) {
      const track = getTrackDef(id);
      const r = renderThroughSequencer(track, 3);
      expect(r.ons, id).toBeGreaterThan(10);
      for (const [ch, buf] of [['L', r.L], ['R', r.R]] as const) {
        const s = stats(buf);
        expect(s.finite, `${id}.${ch} finite`).toBe(true);
        expect(s.peak, `${id}.${ch} <= 1`).toBeLessThanOrEqual(1);
        expect(s.peak, `${id}.${ch} headroom <= 0.95`).toBeLessThanOrEqual(0.95);
        expect(s.rms, `${id}.${ch} audible`).toBeGreaterThan(0.02);
      }
    }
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
});
