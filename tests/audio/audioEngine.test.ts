import { describe, expect, it } from 'vitest';
import { AudioEngine } from '@audio/engine';
import {
  FmSynthCore,
  LFSR_SEED,
  MUSIC_VOICE_COUNT,
  PRIORITY_PROTECTED,
  PSG_CLOCK,
  SFX_VOICE_COUNT,
  SFX_VOICE_FIRST,
  VOICE_COUNT,
  psgNoiseRate,
  softClip,
  stepLfsr,
} from '@audio/fmCore';
import { PATCH_BANK } from '@audio/patches';
import {
  SCHEDULER_INTERVAL_MS,
  SCHEDULER_LOOKAHEAD_S,
  Sequencer,
  compileTrack,
  parseNoteName,
  type SequencerSink,
  type SequencerTimers,
} from '@audio/sequencer';
import {
  BEAM_SHOT_COOLDOWN_S,
  FLAME_SHOT_COOLDOWN_S,
  GRAZE_COOLDOWN_S,
  LEVEL_UP_COOLDOWN_S,
  LEVEL_UP_LV3_PITCH,
  MAX_OVERLAPPING_EXPLOSIONS,
  MAX_SHOT_BOOST_DB,
  POWER_STEP_PITCH,
  SFX_BANK,
  SfxRouter,
  hitTierGain,
  medalChainPitch,
  sfxForEvent,
  shotTierGain,
} from '@audio/sfx';
import { BGM_HANGAR } from '@audio/tracks/hangar';
import { BGM_BOSS1, BGM_SECTOR1 } from '@audio/tracks/sector1';
import type {
  AudioSimEvent,
  FmFeedback,
  FmOperatorSpec,
  FmPatch,
  SfxId,
  SynthPatch,
  TrackData,
  YmAlgorithm,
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
// 24-voice pool & priority stealing
// ---------------------------------------------------------------------------

describe('24-voice pool — priority stealing', () => {
  it('has 6 FM + 1 PSG music channels and 17 SFX voices', () => {
    const core = makeCore();
    expect(core.voices).toHaveLength(VOICE_COUNT);
    expect(VOICE_COUNT).toBe(24);
    expect(MUSIC_VOICE_COUNT).toBe(7);
    expect(SFX_VOICE_FIRST).toBe(7);
    expect(SFX_VOICE_COUNT).toBe(17);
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

  it('steals the oldest lowest-priority voice when all 17 SFX voices are busy', () => {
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

  it('every SFX step references an existing patch; priority-10 set is the critical cues', () => {
    for (const def of Object.values(SFX_BANK)) {
      for (const st of def.steps) expect(PATCH_BANK[st.patch], `${def.id} → ${st.patch}`).toBeDefined();
    }
    const p10 = Object.values(SFX_BANK)
      .filter((d) => d.priority === 10)
      .map((d) => d.id)
      .sort();
    expect(p10).toEqual(['bomb_detonate', 'bomb_launch', 'boss_defeat_chain', 'deathbomb_save', 'shield_shatter']);
    // Boss chain detonation has 5 escalating stages.
    const booms = SFX_BANK.boss_defeat_chain.steps.filter((s) => s.patch === 'sfx_boom' && s.at < 1);
    expect(booms).toHaveLength(5);
    for (let i = 1; i < booms.length; i++) expect(booms[i]?.vel).toBeGreaterThan(booms[i - 1]?.vel ?? 0);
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

  it('power_pickup climbs +0 / +4 / +7 semitones by sub-step; surplus adds the bell shimmer', () => {
    expect([...POWER_STEP_PITCH]).toEqual([0, 4, 7]);
    expect([0, 1, 2, 5].map((chain) => sfxForEvent(ev('power_pickup', { kind: 'substep', chain }))?.pitch)).toEqual([0, 4, 7, 7]);
    const surplus = sfxForEvent(ev('power_pickup', { kind: 'surplus', value: 1000 }));
    expect(surplus?.id).toBe('pickup_power_surplus');
    expect(SFX_BANK.pickup_power_surplus.steps.some((st) => st.patch === 'sfx_bell')).toBe(true);
  });

  it('weapon_level_up: priority 9 alert, −3 dB / 0.45 s duck, rising sweep + D5→F#5→A5→D6 brass arpeggio', () => {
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
    expect(lv3.triggers[0]?.pitch).toBe(LEVEL_UP_LV3_PITCH);
    expect(LEVEL_UP_LV3_PITCH).toBeGreaterThan(0);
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

  it('shot SFX escalate at Lv 3–4: richer shot_*_hi layers, gain capped at +2 dB', () => {
    for (const [weapon, base, hi] of [
      ['wpn_spread', 'shot_spread', 'shot_spread_hi'],
      ['wpn_flame', 'shot_flame', 'shot_flame_hi'],
      ['wpn_beam', 'shot_beam', 'shot_beam_hi'],
    ] as const) {
      for (const value of [1, 2]) expect(sfxForEvent(ev('player_shot_fired', { weapon, value }))).toMatchObject({ id: base, gain: 1 });
      const l3 = sfxForEvent(ev('player_shot_fired', { weapon, value: 3 }));
      const l4 = sfxForEvent(ev('player_shot_fired', { weapon, value: 4 }));
      expect(l3?.id).toBe(hi);
      expect(l4?.id).toBe(hi);
      expect(l3!.gain).toBeGreaterThan(1);
      expect(l4!.gain).toBeGreaterThan(l3!.gain);
      expect(sdb(l4!.gain)).toBeLessThanOrEqual(MAX_SHOT_BOOST_DB + 1e-9);
      // The hi variant adds a lower (sub-octave / low-layer) voice on top of the base voice.
      const lowest = (id: typeof base | typeof hi): number => Math.min(...SFX_BANK[id].steps.map((st) => st.note));
      expect(SFX_BANK[hi].steps.length).toBeGreaterThan(SFX_BANK[base].steps.length);
      expect(lowest(hi)).toBeLessThan(lowest(base));
      expect(SFX_BANK[hi].cooldown).toBe(SFX_BANK[base].cooldown);
    }
    expect(MAX_SHOT_BOOST_DB).toBe(2);
    expect(shotTierGain(9)).toBe(shotTierGain(4));
    // Legacy events without a level stay at unity gain.
    expect(sfxForEvent(ev('player_shot_fired', { weapon: 'wpn_beam' }))).toMatchObject({ id: 'shot_beam', gain: 1 });
  });

  it('beam / flame shot cooldowns are tightened to the v0.2 cadence', () => {
    expect(BEAM_SHOT_COOLDOWN_S).toBe(0.08);
    expect(FLAME_SHOT_COOLDOWN_S).toBe(0.065);
    expect(SFX_BANK.shot_beam.cooldown).toBe(0.08);
    expect(SFX_BANK.shot_flame.cooldown).toBe(0.065);
    // Shark Fire fires every 5 ticks (83 ms): every volley is audible.
    const r = new SfxRouter();
    const flame = (t: number): number => r.route([ev('player_shot_fired', { weapon: 'wpn_flame', value: 1 })], t).triggers.length;
    expect([0, 5, 10, 15].map((k) => flame(k / 60))).toEqual([1, 1, 1, 1]);
  });

  it('hits scale subtly with weapon tier (enemy_hit.chain) and Lv 4 kills add a crunch accent', () => {
    expect(hitTierGain(undefined)).toBe(1);
    expect(hitTierGain(1)).toBe(1);
    expect(hitTierGain(4)).toBeGreaterThan(hitTierGain(2));
    expect(sdb(hitTierGain(4))).toBeLessThanOrEqual(2);
    const r = new SfxRouter();
    const lv4 = r.route([ev('enemy_hit', { chain: 4 }), ev('enemy_destroyed', { size: 'small' })], 0);
    expect(lv4.triggers.map((t) => t.sfx)).toEqual(['hit_core', 'explode_small', 'kill_crunch']);
    expect(lv4.triggers[0]!.gain).toBeCloseTo(hitTierGain(4), 9);
    const r2 = new SfxRouter();
    const lv3 = r2.route([ev('enemy_hit', { chain: 3 }), ev('enemy_destroyed', { size: 'small' })], 0);
    expect(lv3.triggers.map((t) => t.sfx)).toEqual(['hit_core', 'explode_small']);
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

  it('skips missed steps (no burst) when the timer starves without a blur', () => {
    let now = 0;
    const { sink, rec } = fakeSink();
    const seq = new Sequencer(sink, () => now, { timers: null });
    seq.register(BGM_HANGAR);
    seq.play('bgm_hangar');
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
    seq.register(BGM_HANGAR);
    seq.play('bgm_sector1');
    now += 0.05;
    seq.tick();
    seq.stop();
    expect(rec.cancels).toBe(1);
    expect(seq.state).toBe('stopped');

    seq.setOggOverride('bgm_hangar', '/music/hangar.ogg');
    const ons = rec.ons.length;
    seq.play('bgm_hangar');
    seq.tick();
    expect(rec.streams).toEqual(['/music/hangar.ogg']);
    expect(rec.ons.length).toBe(ons);
    expect(seq.isStreaming).toBe(true);
    seq.setOggOverride('bgm_hangar', null);
    expect(seq.getOggOverride('bgm_hangar')).toBeNull();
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
    ['bgm_hangar', BGM_HANGAR, 118, 'A minor', 0, 8, scale('A', 'B', 'C', 'D', 'E', 'F', 'G', 'G#')],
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
    for (const track of [BGM_SECTOR1, BGM_BOSS1, BGM_HANGAR]) {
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
