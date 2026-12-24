/**
 * Hand-voiced YM2612 / SN76489 patch bank — Masahiro Yuge / Mega Drive FM-rock flavour.
 *
 * Operator order is OP1 (feedback) → OP4. Modulation depth reference (FM_MOD_SCALE = 4 cycles):
 * TL 16 ≈ 1.0 cycle, TL 24 ≈ 0.5, TL 32 ≈ 0.25, TL 40 ≈ 0.13 cycles of phase deviation.
 */
import type { FmOperatorSpec, FmPatch, PsgPatch, SynthPatch } from './types';

/** op(mul, tl, attack, decay, sl, sustainDecay, release, dt) */
function op(
  mul: number,
  tl: number,
  attack: number,
  decay: number,
  sl: number,
  sustainDecay: number,
  release: number,
  dt = 0,
): FmOperatorSpec {
  return { mul, dt, tl, attack, decay, sl, sustainDecay, release };
}

const OFF = op(1, 127, 0, 0, 15, 0, 0.01);

// ---------------------------------------------------------------------------
// Music — FM
// ---------------------------------------------------------------------------

/** Driving metallic slap bass: saw-ish FB-6 OP1 + percussive mul-5 "slap" OP2 into a bright pluck. */
export const BASS_SLAP: FmPatch = {
  kind: 'fm',
  name: 'bass_slap',
  alg: 1,
  fb: 6,
  ops: [
    op(1, 34, 0, 0.4, 4, 2.0, 0.06),
    op(5, 30, 0, 0.05, 15, 0, 0.03, 1),
    op(1, 24, 0, 0.3, 5, 1.8, 0.06),
    op(1, 0, 0, 1.6, 3, 3.0, 0.05),
  ],
  gain: 0.95,
};

/** Screaming dual-carrier heroic lead (two detuned stacks + delayed vibrato). */
export const LEAD_HEROIC: FmPatch = {
  kind: 'fm',
  name: 'lead_heroic',
  alg: 4,
  fb: 5,
  ops: [
    op(1, 24, 0.004, 0.8, 2, 0, 0.12, 1),
    op(1, 2, 0.003, 2.5, 2, 6, 0.14, -2),
    op(2, 30, 0.01, 0.6, 3, 0, 0.12, 1),
    op(1, 6, 0.004, 2.5, 2, 6, 0.14, 3),
  ],
  gain: 0.78,
  vibrato: { rate: 5.6, cents: 22, delay: 0.22 },
};

/** Softer tactical lead for the debrief (same stack, tamer feedback / index). */
export const LEAD_TACTICAL: FmPatch = {
  kind: 'fm',
  name: 'lead_tactical',
  alg: 4,
  fb: 3,
  ops: [
    op(1, 32, 0.01, 0.9, 3, 0, 0.2, 1),
    op(1, 4, 0.008, 2.5, 3, 5, 0.22, -2),
    op(3, 40, 0.01, 0.4, 6, 0, 0.15),
    op(1, 8, 0.008, 2.5, 3, 5, 0.22, 3),
  ],
  gain: 0.65,
  vibrato: { rate: 5, cents: 15, delay: 0.3 },
};

/** Harmony FM brass: slow-attack modulators make the brightness swell like a real section. */
export const BRASS_HARMONY: FmPatch = {
  kind: 'fm',
  name: 'brass_harmony',
  alg: 3,
  fb: 4,
  ops: [
    op(1, 30, 0.03, 0.9, 3, 0, 0.15),
    op(1, 28, 0.05, 1.0, 2, 0, 0.15),
    op(3, 42, 0.02, 0.4, 6, 0, 0.1),
    op(1, 2, 0.025, 3.0, 1, 8, 0.18),
  ],
  gain: 0.55,
  vibrato: { rate: 5, cents: 12, delay: 0.3 },
};

/**
 * Crunch rhythm "power chord": one gritty modulator drives carriers at ×2, ×3, ×4 —
 * octave + fifth + octave from a single YM channel (play the root an octave down).
 */
export const CHORD_CRUNCH: FmPatch = {
  kind: 'fm',
  name: 'chord_crunch',
  alg: 5,
  fb: 3,
  ops: [
    op(1, 22, 0, 0.5, 3, 2.0, 0.05),
    op(2, 4, 0.002, 0.6, 4, 1.5, 0.06),
    op(3, 8, 0.002, 0.6, 4, 1.5, 0.06, 1),
    op(4, 12, 0.002, 0.6, 4, 1.5, 0.06, -1),
  ],
  gain: 0.8,
};

/** Tine e-piano for debrief arpeggios. */
export const EP_TINE: FmPatch = {
  kind: 'fm',
  name: 'ep_tine',
  alg: 4,
  fb: 0,
  ops: [
    op(14, 40, 0, 0.12, 15, 0, 0.1),
    op(1, 4, 0.002, 2.2, 15, 0, 0.25),
    op(1, 34, 0, 1.2, 8, 0, 0.2),
    op(1, 10, 0.002, 2.6, 15, 0, 0.3, 2),
  ],
  gain: 0.5,
};

/** Punchy FM kick: Alg 0 sine carrier with a fast 28-semitone pitch drop and mod click. */
export const KICK_FM: FmPatch = {
  kind: 'fm',
  name: 'kick_fm',
  alg: 0,
  fb: 0,
  ops: [OFF, op(2, 50, 0, 0.03, 15, 0, 0.02), op(1, 30, 0, 0.04, 15, 0, 0.02), op(1, 0, 0, 0.45, 15, 0, 0.04)],
  gain: 1.15,
  pitchSweep: { semitones: 28, time: 0.028 },
};

/** FM snare body: FB-7 OP1 chaos noise into OP2 + two tonal shell carriers. */
export const SNARE_FM: FmPatch = {
  kind: 'fm',
  name: 'snare_fm',
  alg: 6,
  fb: 7,
  ops: [
    op(15, 8, 0, 0.25, 15, 0, 0.05),
    op(1, 6, 0, 0.2, 15, 0, 0.05),
    op(1, 4, 0, 0.12, 15, 0, 0.04),
    op(3, 14, 0, 0.07, 15, 0, 0.03),
  ],
  gain: 1.0,
  pitchSweep: { semitones: 9, time: 0.018 },
};

// ---------------------------------------------------------------------------
// Music — PSG
// ---------------------------------------------------------------------------

export const PSG_HAT_CLOSED: PsgPatch = {
  kind: 'psg',
  name: 'psg_hat_closed',
  mode: 'white',
  divider: 1,
  attack: 0,
  decay: 0.09,
  sustain: 15,
  release: 0.02,
  gain: 0.32,
};

export const PSG_HAT_OPEN: PsgPatch = {
  kind: 'psg',
  name: 'psg_hat_open',
  mode: 'white',
  divider: 1,
  attack: 0,
  decay: 0.5,
  sustain: 15,
  release: 0.05,
  gain: 0.26,
};

export const PSG_SNARE_SNAP: PsgPatch = {
  kind: 'psg',
  name: 'psg_snare_snap',
  mode: 'white',
  divider: 2,
  attack: 0,
  decay: 0.26,
  sustain: 15,
  release: 0.04,
  gain: 0.48,
};

export const PSG_CRASH: PsgPatch = {
  kind: 'psg',
  name: 'psg_crash',
  mode: 'white',
  divider: 1,
  attack: 0,
  decay: 1.6,
  sustain: 15,
  release: 0.2,
  gain: 0.28,
};

// ---------------------------------------------------------------------------
// v1.0 multi-biome OST — Act I / Act II melodic & percussive FM patches
// ---------------------------------------------------------------------------

/** Naval French horn: two parallel stacks (alg 4) with a soft 40 ms bloom, dark ×2 colour and a late, narrow vibrato. */
export const HORN_NAVAL: FmPatch = {
  kind: 'fm',
  name: 'horn_naval',
  alg: 4,
  fb: 3,
  ops: [
    op(1, 26, 0.04, 0.6, 4, 0, 0.18),
    op(1, 4, 0.035, 1.4, 3, 0, 0.2),
    op(2, 34, 0.05, 0.5, 6, 0, 0.15),
    op(1, 14, 0.04, 1.2, 4, 0, 0.2, 2),
  ],
  gain: 0.8,
  vibrato: { rate: 5.2, cents: 10, delay: 0.3 },
};

/**
 * Foundry anvil strike: alg 7 additive inharmonic ring (×1 body, ×7 / ×11 / ×13 partials)
 * over a FB-7 noise "clank" that dies in 60 ms; a 4-semitone knock gives the hammer blow weight.
 */
export const ANVIL_CLANG: FmPatch = {
  kind: 'fm',
  name: 'anvil_clang',
  alg: 7,
  fb: 7,
  ops: [
    op(15, 6, 0, 0.06, 15, 0, 0.03),
    op(7, 14, 0, 0.25, 15, 0, 0.12),
    op(11, 22, 0, 0.35, 15, 0, 0.14, 3),
    op(13, 28, 0, 0.45, 15, 0, 0.16, -3),
  ],
  gain: 1.25,
  pitchSweep: { semitones: 4, time: 0.012 },
};

/** Desert reed / oud: FB-2 nasal buzz (alg 5) driving ×1 / ×2 / ×3 carriers with a quick ornamental vibrato. */
export const REED_PHRYGIAN: FmPatch = {
  kind: 'fm',
  name: 'reed_phrygian',
  alg: 5,
  fb: 5,
  ops: [
    op(1, 17, 0.03, 0.7, 4, 0, 0.14),
    op(1, 8, 0.028, 1.0, 3, 0, 0.14),
    op(2, 16, 0.03, 0.8, 4, 0, 0.14, 2),
    op(3, 36, 0.03, 0.5, 6, 0, 0.12),
  ],
  gain: 0.7,
  vibrato: { rate: 6.5, cents: 18, delay: 0.15 },
};

/** Overdrive slap bass: FB-7 saw edge cascaded through a ×1.5 growl stage into a hard ×1 body with a ×7 pick click. */
export const BASS_OVERDRIVE: FmPatch = {
  kind: 'fm',
  name: 'bass_overdrive',
  alg: 1,
  fb: 7,
  ops: [
    op(1, 26, 0, 0.5, 3, 1.5, 0.06),
    op(1, 18, 0, 0.4, 4, 1.2, 0.06, -1),
    op(7, 36, 0, 0.08, 15, 0, 0.03),
    op(1, 0, 0, 1.2, 4, 2.5, 0.05),
  ],
  gain: 0.9,
};

/** Arctic bell: long-ring inharmonic ×1 / ×3 / ×7 / ×11 partials (alg 7) with a soft 2 ms bloom on the top voice. */
export const BELL_ARCTIC: FmPatch = {
  kind: 'fm',
  name: 'bell_arctic',
  alg: 7,
  fb: 0,
  ops: [
    op(1, 6, 0, 2.5, 15, 0, 0.8),
    op(3, 20, 0, 1.8, 15, 0, 0.6, 2),
    op(7, 28, 0, 1.2, 15, 0, 0.5, -3),
    op(11, 34, 0.002, 0.9, 15, 0, 0.4, 1),
  ],
  gain: 0.7,
};

/** Orchestral fanfare brass: full 4-op cascade (alg 1) — the bloom of two stacked modulators swelling into a ×1 carrier. */
export const BRASS_FANFARE: FmPatch = {
  kind: 'fm',
  name: 'brass_fanfare',
  alg: 1,
  fb: 4,
  ops: [
    op(1, 28, 0.05, 0.8, 3, 0, 0.2),
    op(1, 22, 0.05, 0.7, 3, 0, 0.2),
    op(1, 16, 0.04, 0.6, 3, 0, 0.2),
    op(1, 0, 0.04, 1.4, 2, 4, 0.25),
  ],
  gain: 0.6,
  vibrato: { rate: 5, cents: 10, delay: 0.25 },
};

/** Sub-orchestral timpani: FB-5 skin thump stack over a deep sine drum falling a 12-semitone bloom. */
export const TIMPANI_SUB: FmPatch = {
  kind: 'fm',
  name: 'timpani_sub',
  alg: 4,
  fb: 5,
  ops: [
    op(1, 40, 0, 0.05, 15, 0, 0.08),
    op(2, 10, 0, 0.12, 15, 0, 0.2),
    op(1, 36, 0, 0.3, 15, 0, 0.4),
    op(1, 0, 0, 1.2, 15, 0, 0.6),
  ],
  gain: 1.05,
  pitchSweep: { semitones: 12, time: 0.09 },
};

/** High-gain shred lead: FB-7 saw with +3 / −3 detuned carriers and a late 30-cent vibrato. */
export const LEAD_SHRED: FmPatch = {
  kind: 'fm',
  name: 'lead_shred',
  alg: 4,
  fb: 7,
  ops: [
    op(1, 20, 0.002, 0.7, 3, 1, 0.1, 1),
    op(1, 0, 0.002, 1.0, 2, 3, 0.12),
    op(2, 30, 0.002, 0.5, 5, 0, 0.1, -3),
    op(1, 8, 0.002, 1.0, 2, 3, 0.12, 3),
  ],
  gain: 0.7,
  vibrato: { rate: 6.5, cents: 30, delay: 0.12 },
};

/** Shimmering synth pad: slow 350 ms attack, −3 / +3 / +2 detuned carriers with a ×7 glass top and a 4 Hz drift. */
export const PAD_SHIMMER: FmPatch = {
  kind: 'fm',
  name: 'pad_shimmer',
  alg: 4,
  fb: 0,
  ops: [
    op(1, 36, 0.35, 1.5, 5, 0, 0.8),
    op(1, 14, 0.35, 1.2, 5, 0, 0.8, -3),
    op(7, 44, 0.5, 1.0, 6, 0, 0.9, 2),
    op(1, 20, 0.35, 1.2, 5, 0, 0.8, 3),
  ],
  // Restore the pad's audible peak after removing the asymmetric FM offset.
  gain: 0.6,
  vibrato: { rate: 4, cents: 8, delay: 0.4 },
};

/** Gothic cathedral/rock FM organ: alg 7 additive pipe drawbars (×0.5 / ×1 / ×2 / ×3) with FB-4 reed bite. */
export const ORGAN_SOVEREIGN: FmPatch = {
  kind: 'fm',
  name: 'organ_sovereign',
  alg: 7,
  fb: 4,
  ops: [
    op(0.5, 10, 0.008, 0.4, 2, 0, 0.14, 0),
    op(1, 4, 0.006, 0.4, 1, 0, 0.14, -2),
    op(2, 12, 0.006, 0.35, 2, 0, 0.12, 2),
    op(3, 18, 0.008, 0.3, 3, 0, 0.12, -2),
  ],
  gain: 0.62,
  vibrato: { rate: 5.8, cents: 14, delay: 0.18 },
};

/** Aggressive Toaplan saw-brass lead/stab: alg 4 FB-6 bright dual-pair FM brass with punchy bite. */
export const SYNTH_BRASS_EDGE: FmPatch = {
  kind: 'fm',
  name: 'synth_brass_edge',
  alg: 4,
  fb: 6,
  ops: [
    op(1, 22, 0.012, 0.55, 3, 0, 0.12, 1),
    op(1, 2, 0.008, 1.8, 2, 3, 0.14, -2),
    op(2, 26, 0.018, 0.45, 4, 0, 0.1, -1),
    op(1, 6, 0.01, 1.8, 2, 3, 0.14, 2),
  ],
  gain: 0.72,
  vibrato: { rate: 6.0, cents: 16, delay: 0.18 },
};

// ---------------------------------------------------------------------------
// SFX patches
// ---------------------------------------------------------------------------

/** Shark Fire vulcan "pew": short, bright, quiet (fires constantly). */
export const SFX_ZAP: FmPatch = {
  kind: 'fm',
  name: 'sfx_zap',
  alg: 4,
  fb: 4,
  ops: [
    op(2, 28, 0, 0.08, 15, 0, 0.02),
    op(1, 4, 0, 0.09, 15, 0, 0.02),
    op(5, 36, 0, 0.05, 15, 0, 0.02),
    op(2, 14, 0, 0.06, 15, 0, 0.02),
  ],
  gain: 0.34,
  pitchSweep: { semitones: 12, time: 0.025 },
};

/** Crisp Spread zap: high-ratio sparkle with a fast 19-semitone drop. */
export const SFX_SPREAD: FmPatch = {
  kind: 'fm',
  name: 'sfx_spread',
  alg: 4,
  fb: 5,
  ops: [
    op(3, 26, 0, 0.05, 15, 0, 0.02),
    op(1, 2, 0, 0.08, 15, 0, 0.02),
    op(7, 34, 0, 0.03, 15, 0, 0.02),
    op(3, 10, 0, 0.05, 15, 0, 0.02),
  ],
  gain: 0.3,
  pitchSweep: { semitones: 19, time: 0.02 },
};

/** Low-fatigue Flame roar: soft low-clocked PSG noise breath. */
export const PSG_FLAME: PsgPatch = {
  kind: 'psg',
  name: 'psg_flame',
  mode: 'white',
  divider: 12,
  attack: 0.008,
  decay: 0.5,
  sustain: 15,
  release: 0.06,
  gain: 0.2,
};

/** Emerald Beam pulse: shimmering triple carrier with fast vibrato. */
export const SFX_BEAM: FmPatch = {
  kind: 'fm',
  name: 'sfx_beam',
  alg: 6,
  fb: 2,
  ops: [
    op(1, 30, 0, 0.3, 15, 0, 0.04),
    op(1, 6, 0.004, 0.18, 15, 0, 0.04),
    op(2, 10, 0.004, 0.18, 15, 0, 0.04, 3),
    op(4, 18, 0.004, 0.14, 15, 0, 0.04, -3),
  ],
  gain: 0.3,
  vibrato: { rate: 16, cents: 35, delay: 0 },
};

/** Glassy 18 ms graze tick: inharmonic high partials, very fast decay. */
export const SFX_GLASS: FmPatch = {
  kind: 'fm',
  name: 'sfx_glass',
  alg: 4,
  fb: 0,
  ops: [
    op(7, 40, 0, 0.03, 15, 0, 0.01),
    op(1, 6, 0, 0.03, 15, 0, 0.01),
    op(11, 44, 0, 0.025, 15, 0, 0.01),
    op(3, 12, 0, 0.025, 15, 0, 0.01),
  ],
  gain: 0.3,
};

/** Dull metallic armour ping (`armored: true`): low-index inharmonic ×7/×3 stack. */
export const SFX_PING: FmPatch = {
  kind: 'fm',
  name: 'sfx_ping',
  alg: 2,
  fb: 2,
  ops: [
    op(1, 40, 0, 0.12, 15, 0, 0.03),
    op(7, 36, 0, 0.1, 15, 0, 0.03, 3),
    op(3, 40, 0, 0.1, 15, 0, 0.03),
    op(1, 4, 0, 0.16, 15, 0, 0.04),
  ],
  gain: 0.34,
};

/** Punchy exposed-core crunch: FB-7 noise burst + thump with pitch drop. */
export const SFX_CRUNCH: FmPatch = {
  kind: 'fm',
  name: 'sfx_crunch',
  alg: 6,
  fb: 7,
  ops: [
    op(4, 10, 0, 0.06, 15, 0, 0.02),
    op(1, 4, 0, 0.07, 15, 0, 0.02),
    op(1, 6, 0, 0.09, 15, 0, 0.03),
    op(2, 16, 0, 0.04, 15, 0, 0.02),
  ],
  gain: 0.45,
  pitchSweep: { semitones: 14, time: 0.02 },
};

/** Deep noisy FM boom (explosions / bombs / boss chain). */
export const SFX_BOOM: FmPatch = {
  kind: 'fm',
  name: 'sfx_boom',
  alg: 0,
  fb: 7,
  ops: [
    op(3, 16, 0, 0.5, 15, 0, 0.1),
    op(1, 28, 0, 0.4, 15, 0, 0.1),
    op(1, 26, 0, 0.35, 15, 0, 0.1),
    op(1, 0, 0, 0.9, 15, 0, 0.12),
  ],
  gain: 0.75,
  pitchSweep: { semitones: 16, time: 0.08 },
};

export const PSG_EXPLODE_SMALL: PsgPatch = {
  kind: 'psg',
  name: 'psg_explode_small',
  mode: 'white',
  divider: 8,
  attack: 0,
  decay: 0.45,
  sustain: 15,
  release: 0.05,
  gain: 0.4,
};

export const PSG_EXPLODE: PsgPatch = {
  kind: 'psg',
  name: 'psg_explode',
  mode: 'white',
  divider: 16,
  attack: 0,
  decay: 0.9,
  sustain: 15,
  release: 0.08,
  gain: 0.5,
};

export const PSG_EXPLODE_BIG: PsgPatch = {
  kind: 'psg',
  name: 'psg_explode_big',
  mode: 'white',
  divider: 32,
  attack: 0,
  decay: 1.8,
  sustain: 15,
  release: 0.12,
  gain: 0.55,
  pitchSweep: { semitones: 7, time: 0.25 },
};

/** Harsh square-ish alarm voice (Shield Shatter tritone, boss klaxon, UI error). */
export const SFX_ALARM: FmPatch = {
  kind: 'fm',
  name: 'sfx_alarm',
  alg: 4,
  fb: 6,
  ops: [
    op(1, 26, 0, 1.0, 1, 0, 0.03),
    op(1, 2, 0, 2.0, 1, 0, 0.03),
    op(3, 34, 0, 1.0, 2, 0, 0.03),
    op(2, 10, 0, 2.0, 1, 0, 0.03),
  ],
  gain: 0.42,
};

/** Shattering glass PSG crash layered on Shield Shatter. */
export const PSG_GLASS_CRASH: PsgPatch = {
  kind: 'psg',
  name: 'psg_glass_crash',
  mode: 'white',
  divider: 1,
  attack: 0,
  decay: 0.5,
  sustain: 15,
  release: 0.05,
  gain: 0.34,
};

/** Metallic periodic-noise "clank"/beep (tracks pitch: period = 16 shifts). */
export const PSG_METAL: PsgPatch = {
  kind: 'psg',
  name: 'psg_metal',
  mode: 'periodic',
  attack: 0,
  decay: 0.4,
  sustain: 15,
  release: 0.04,
  gain: 0.3,
};

/** Sparkling inharmonic bell (×3.5 ratio): Shield Ready, medals, rewards. */
export const SFX_BELL: FmPatch = {
  kind: 'fm',
  name: 'sfx_bell',
  alg: 4,
  fb: 0,
  ops: [
    op(7, 34, 0, 0.9, 15, 0, 0.3),
    op(2, 6, 0, 1.2, 15, 0, 0.35),
    op(5, 44, 0, 0.3, 15, 0, 0.2),
    op(4, 16, 0, 0.4, 15, 0, 0.2),
  ],
  gain: 0.36,
};

/** Bright pickup / reward blip. */
export const SFX_BLIP: FmPatch = {
  kind: 'fm',
  name: 'sfx_blip',
  alg: 4,
  fb: 3,
  ops: [
    op(1, 30, 0, 0.3, 15, 0, 0.03),
    op(1, 4, 0, 0.25, 15, 0, 0.04),
    op(2, 36, 0, 0.2, 15, 0, 0.03),
    op(2, 12, 0, 0.25, 15, 0, 0.04),
  ],
  gain: 0.34,
};

/**
 * Bright brass power-chord stab (level-up fanfare, Lv 4 kill accent): two parallel
 * modulator→carrier stacks (alg 4), FB-5 sawtooth edge and a ×2 "blat" with a short attack.
 */
export const SFX_BRASS_STAB: FmPatch = {
  kind: 'fm',
  name: 'sfx_brass_stab',
  alg: 4,
  fb: 5,
  ops: [
    op(1, 24, 0.006, 0.4, 3, 1.2, 0.06),
    op(1, 4, 0.008, 0.5, 2, 1.5, 0.08),
    op(2, 30, 0.004, 0.25, 4, 1.0, 0.06, 1),
    op(1, 10, 0.008, 0.5, 2, 1.5, 0.08, -1),
  ],
  gain: 0.34,
  vibrato: { rate: 6, cents: 12, delay: 0.12 },
};

/** Rising sweep (avionics, respawn, bomb launch). */
export const SFX_SWEEP_UP: FmPatch = {
  kind: 'fm',
  name: 'sfx_sweep_up',
  alg: 4,
  fb: 3,
  ops: [
    op(1, 28, 0, 0.6, 15, 0, 0.05),
    op(1, 4, 0.01, 0.6, 15, 0, 0.06),
    op(2, 34, 0, 0.5, 15, 0, 0.05),
    op(2, 12, 0.01, 0.5, 15, 0, 0.06),
  ],
  gain: 0.34,
  pitchSweep: { semitones: -24, time: 0.12 },
};

/** Falling sweep (player death). */
export const SFX_FALL: FmPatch = {
  kind: 'fm',
  name: 'sfx_fall',
  alg: 4,
  fb: 5,
  ops: [
    op(1, 26, 0, 1.0, 15, 0, 0.1),
    op(1, 2, 0, 1.2, 15, 0, 0.12),
    op(3, 34, 0, 0.8, 15, 0, 0.1),
    op(2, 10, 0, 1.0, 15, 0, 0.12),
  ],
  gain: 0.38,
  pitchSweep: { semitones: 24, time: 0.35 },
};

/** Bomb launch whoosh (slow-attack PSG noise). */
export const PSG_WHOOSH: PsgPatch = {
  kind: 'psg',
  name: 'psg_whoosh',
  mode: 'white',
  divider: 3,
  attack: 0.15,
  decay: 0.9,
  sustain: 15,
  release: 0.15,
  gain: 0.3,
};

/** PSG square for UI navigation blips. */
export const PSG_SQUARE: PsgPatch = {
  kind: 'psg',
  name: 'psg_square',
  mode: 'square',
  attack: 0,
  decay: 0.3,
  sustain: 15,
  release: 0.02,
  gain: 0.2,
};

// ---------------------------------------------------------------------------
// v1.0 SFX patches — evolution procs, wingmen, avionics, layered bombs, boss cues
// ---------------------------------------------------------------------------

/** High-voltage arc crack: FB-7 noise summed with bright ×7/×13 partials and a 14-semitone snap. */
export const SFX_ARC_CRACK: FmPatch = {
  kind: 'fm',
  name: 'sfx_arc_crack',
  alg: 7,
  fb: 7,
  ops: [
    op(1, 20, 0, 0.06, 15, 0, 0.02),
    op(7, 30, 0, 0.05, 15, 0, 0.02, 2),
    op(13, 34, 0, 0.04, 15, 0, 0.02, -3),
    op(2, 26, 0, 0.06, 15, 0, 0.02),
  ],
  gain: 0.5,
  pitchSweep: { semitones: 14, time: 0.012 },
};

/** Fast-clocked white-noise static (arc / rail / EMP crackle). */
export const PSG_STATIC: PsgPatch = {
  kind: 'psg',
  name: 'psg_static',
  mode: 'white',
  divider: 1,
  attack: 0,
  decay: 0.07,
  sustain: 15,
  release: 0.01,
  gain: 0.3,
};

/** Resonant low-mid thump: pure 1→2→3→4 cascade with a narrow-band index. */
export const SFX_RESO_THUMP: FmPatch = {
  kind: 'fm',
  name: 'sfx_reso_thump',
  alg: 0,
  fb: 2,
  ops: [
    op(1, 18, 0, 0.3, 15, 0, 0.08),
    op(3, 40, 0, 0.25, 15, 0, 0.08),
    op(1, 30, 0, 0.3, 15, 0, 0.08),
    op(1, 0, 0, 0.35, 15, 0, 0.1),
  ],
  gain: 0.55,
  pitchSweep: { semitones: 7, time: 0.08 },
};

/** Incendiary sizzle: mid-clocked noise with a soft 5 ms attack. */
export const PSG_SIZZLE: PsgPatch = {
  kind: 'psg',
  name: 'psg_sizzle',
  mode: 'white',
  divider: 2,
  attack: 0.005,
  decay: 0.35,
  sustain: 15,
  release: 0.08,
  gain: 0.22,
};

/** Flak airburst pop: FB-7 noise into an inharmonic ×3/×5/×7 metallic cluster. */
export const SFX_FLAK_POP: FmPatch = {
  kind: 'fm',
  name: 'sfx_flak_pop',
  alg: 6,
  fb: 7,
  ops: [
    op(15, 14, 0, 0.09, 15, 0, 0.03),
    op(1, 22, 0, 0.08, 15, 0, 0.03),
    op(3, 30, 0, 0.07, 15, 0, 0.03, 3),
    op(7, 32, 0, 0.06, 15, 0, 0.03, -3),
  ],
  gain: 0.42,
  pitchSweep: { semitones: 10, time: 0.02 },
};

/** Heavy scatter thump: one gritty modulator driving ×1/×2/×3 carriers with an 18-semitone drop. */
export const SFX_SCATTER_THUMP: FmPatch = {
  kind: 'fm',
  name: 'sfx_scatter_thump',
  alg: 5,
  fb: 6,
  ops: [
    op(1, 22, 0, 0.3, 15, 0, 0.08),
    op(1, 4, 0, 0.28, 15, 0, 0.08),
    op(2, 16, 0, 0.2, 15, 0, 0.08, 1),
    op(3, 22, 0, 0.16, 15, 0, 0.08, -1),
  ],
  gain: 0.7,
  pitchSweep: { semitones: 18, time: 0.06 },
};

/** Railgun crack: ×15/×14 shriek partials with an instant 24-semitone snap. */
export const SFX_RAIL_CRACK: FmPatch = {
  kind: 'fm',
  name: 'sfx_rail_crack',
  alg: 4,
  fb: 7,
  ops: [
    op(15, 12, 0, 0.05, 15, 0, 0.02),
    op(14, 20, 0, 0.05, 15, 0, 0.02, 1),
    op(1, 24, 0, 0.04, 15, 0, 0.02),
    op(9, 26, 0, 0.05, 15, 0, 0.02, -1),
  ],
  gain: 0.55,
  pitchSweep: { semitones: 24, time: 0.01 },
};

/** Falling sweep (rail pierce tail, beam discharge). */
export const SFX_SWEEP_DOWN: FmPatch = {
  kind: 'fm',
  name: 'sfx_sweep_down',
  alg: 4,
  fb: 3,
  ops: [
    op(1, 28, 0, 0.6, 15, 0, 0.05),
    op(1, 4, 0.004, 0.6, 15, 0, 0.06),
    op(2, 34, 0, 0.5, 15, 0, 0.05),
    op(2, 12, 0.004, 0.5, 15, 0, 0.06),
  ],
  gain: 0.34,
  pitchSweep: { semitones: 24, time: 0.14 },
};

/** Backdraft "whoomp": fast low-clocked noise whose pitch falls an octave. */
export const PSG_WHOOMP: PsgPatch = {
  kind: 'psg',
  name: 'psg_whoomp',
  mode: 'white',
  divider: 4,
  attack: 0.005,
  decay: 0.5,
  sustain: 15,
  release: 0.12,
  gain: 0.4,
  pitchSweep: { semitones: 12, time: 0.15 },
};

/** Backdraft ignition boom: long noisy cascade with a 20-semitone drop. */
export const SFX_BACKDRAFT: FmPatch = {
  kind: 'fm',
  name: 'sfx_backdraft',
  alg: 0,
  fb: 7,
  ops: [
    op(2, 20, 0, 0.6, 15, 0, 0.15),
    op(1, 24, 0, 0.5, 15, 0, 0.15),
    op(1, 22, 0, 0.45, 15, 0, 0.15),
    op(1, 0, 0, 0.8, 15, 0, 0.2),
  ],
  gain: 0.7,
  pitchSweep: { semitones: 20, time: 0.1 },
};

/** Wingman dart: bright rising 12-semitone pew. */
export const SFX_DART: FmPatch = {
  kind: 'fm',
  name: 'sfx_dart',
  alg: 4,
  fb: 4,
  ops: [
    op(1, 24, 0, 0.08, 15, 0, 0.03),
    op(2, 10, 0, 0.07, 15, 0, 0.03),
    op(3, 30, 0, 0.06, 15, 0, 0.03),
    op(4, 14, 0, 0.07, 15, 0, 0.03),
  ],
  gain: 0.3,
  pitchSweep: { semitones: -12, time: 0.03 },
};

/** Micro-missile launch whoosh. */
export const PSG_MISSILE: PsgPatch = {
  kind: 'psg',
  name: 'psg_missile',
  mode: 'white',
  divider: 5,
  attack: 0.01,
  decay: 0.4,
  sustain: 15,
  release: 0.1,
  gain: 0.28,
  pitchSweep: { semitones: 7, time: 0.2 },
};

/** Point-defense zap: inharmonic ×9/×13/×7 shriek with a 15-semitone snap in 12 ms. */
export const SFX_PD_ZAP: FmPatch = {
  kind: 'fm',
  name: 'sfx_pd_zap',
  alg: 7,
  fb: 6,
  ops: [
    op(9, 22, 0, 0.035, 15, 0, 0.015),
    op(13, 28, 0, 0.03, 15, 0, 0.015, 2),
    op(1, 18, 0, 0.04, 15, 0, 0.015),
    op(7, 30, 0, 0.03, 15, 0, 0.015, -2),
  ],
  gain: 0.4,
  pitchSweep: { semitones: 15, time: 0.012 },
};

/** Afterburner roar: mid-clocked noise with a 30 ms attack and a falling octave. */
export const PSG_AFTERBURNER: PsgPatch = {
  kind: 'psg',
  name: 'psg_afterburner',
  mode: 'white',
  divider: 9,
  attack: 0.03,
  decay: 0.7,
  sustain: 15,
  release: 0.15,
  gain: 0.32,
  pitchSweep: { semitones: 12, time: 0.25 },
};

/** FM jet roar: FB-7 ×15 noise into detuned ×1/×2 carriers with fast vibrato. */
export const SFX_ROAR: FmPatch = {
  kind: 'fm',
  name: 'sfx_roar',
  alg: 6,
  fb: 7,
  ops: [
    op(15, 10, 0, 0.7, 15, 0, 0.15),
    op(1, 24, 0, 0.7, 15, 0, 0.15),
    op(1, 20, 0, 0.7, 15, 0, 0.15, 2),
    op(2, 26, 0, 0.7, 15, 0, 0.15, -2),
  ],
  gain: 0.35,
  pitchSweep: { semitones: 12, time: 0.2 },
  vibrato: { rate: 11, cents: 30, delay: 0 },
};

/** Lock-on chirp: short rising 7-semitone blip. */
export const SFX_CHIRP: FmPatch = {
  kind: 'fm',
  name: 'sfx_chirp',
  alg: 4,
  fb: 2,
  ops: [
    op(1, 26, 0, 0.1, 15, 0, 0.03),
    op(1, 8, 0, 0.09, 15, 0, 0.03),
    op(2, 32, 0, 0.08, 15, 0, 0.03),
    op(1, 14, 0, 0.08, 15, 0, 0.03),
  ],
  gain: 0.32,
  pitchSweep: { semitones: -7, time: 0.03 },
};

/** EMP sweep: slow-attack tone with a long 19-semitone fall and a 9 Hz wobble. */
export const SFX_EMP: FmPatch = {
  kind: 'fm',
  name: 'sfx_emp',
  alg: 4,
  fb: 1,
  ops: [
    op(1, 18, 0.08, 0.9, 15, 0, 0.2),
    op(1, 6, 0.08, 0.9, 15, 0, 0.2),
    op(3, 30, 0.08, 0.8, 15, 0, 0.2),
    op(1, 10, 0.08, 0.9, 15, 0, 0.2),
  ],
  gain: 0.36,
  pitchSweep: { semitones: 19, time: 0.5 },
  vibrato: { rate: 9, cents: 45, delay: 0 },
};

/** Metallic Score-EMP chime: inharmonic ×3/×4/×7/×11 additive bell. */
export const SFX_CHIME: FmPatch = {
  kind: 'fm',
  name: 'sfx_chime',
  alg: 7,
  fb: 0,
  ops: [
    op(3, 26, 0, 0.6, 15, 0, 0.25),
    op(4, 30, 0, 0.55, 15, 0, 0.25, 2),
    op(7, 34, 0, 0.5, 15, 0, 0.25, -2),
    op(11, 22, 0, 0.45, 15, 0, 0.25),
  ],
  gain: 0.3,
};

/** Sub drop: pure sine falling 24 semitones over a quarter second. */
export const SFX_SUB_DROP: FmPatch = {
  kind: 'fm',
  name: 'sfx_sub_drop',
  alg: 0,
  fb: 0,
  ops: [
    op(1, 40, 0, 0.6, 15, 0, 0.2),
    op(1, 44, 0, 0.6, 15, 0, 0.2),
    op(1, 36, 0, 0.6, 15, 0, 0.2),
    op(1, 0, 0, 0.6, 15, 0, 0.2),
  ],
  gain: 0.8,
  pitchSweep: { semitones: 24, time: 0.25 },
};

/** Incendiary carpet roar: slow low-clocked noise bed. */
export const PSG_ROAR: PsgPatch = {
  kind: 'psg',
  name: 'psg_roar',
  mode: 'white',
  divider: 18,
  attack: 0.02,
  decay: 1.4,
  sustain: 15,
  release: 0.25,
  gain: 0.34,
  pitchSweep: { semitones: 5, time: 0.4 },
};

/** Capacitor charge whine: slow-attack sine swelling up 19 semitones with vibrato. */
export const SFX_WHINE: FmPatch = {
  kind: 'fm',
  name: 'sfx_whine',
  alg: 0,
  fb: 0,
  ops: [
    op(1, 30, 0.25, 1.0, 8, 0, 0.08),
    op(1, 40, 0.25, 1.0, 8, 0, 0.08),
    op(1, 34, 0.25, 1.0, 8, 0, 0.08),
    op(1, 4, 0.25, 1.0, 8, 0, 0.08),
  ],
  gain: 0.42,
  pitchSweep: { semitones: -19, time: 0.45 },
  vibrato: { rate: 6, cents: 25, delay: 0.1 },
};

/** Heavy beam discharge: sustained additive ×1/×2/×3/×4 stack with fast vibrato. */
export const SFX_DISCHARGE: FmPatch = {
  kind: 'fm',
  name: 'sfx_discharge',
  alg: 7,
  fb: 6,
  ops: [
    op(1, 16, 0, 0.7, 15, 0, 0.12),
    op(2, 20, 0, 0.7, 15, 0, 0.12, 1),
    op(3, 24, 0, 0.6, 15, 0, 0.12),
    op(4, 28, 0, 0.6, 15, 0, 0.12, -1),
  ],
  gain: 0.36,
  pitchSweep: { semitones: 12, time: 0.3 },
  vibrato: { rate: 14, cents: 30, delay: 0 },
};

/** Armored clang: inharmonic ×1/×3/×5/×2 metallic decay. */
export const SFX_CLANG: FmPatch = {
  kind: 'fm',
  name: 'sfx_clang',
  alg: 7,
  fb: 2,
  ops: [
    op(1, 24, 0, 0.5, 15, 0, 0.2),
    op(3, 28, 0, 0.45, 15, 0, 0.2, 3),
    op(5, 30, 0, 0.4, 15, 0, 0.2, -3),
    op(2, 20, 0, 0.5, 15, 0, 0.2, 1),
  ],
  gain: 0.42,
  pitchSweep: { semitones: 5, time: 0.03 },
};

/** Mechanical clunk: (1 + (2→3)) → 4 with a 10-semitone knock. */
export const SFX_CLUNK: FmPatch = {
  kind: 'fm',
  name: 'sfx_clunk',
  alg: 2,
  fb: 4,
  ops: [
    op(1, 26, 0, 0.12, 15, 0, 0.05),
    op(1, 20, 0, 0.1, 15, 0, 0.05),
    op(4, 30, 0, 0.08, 15, 0, 0.05),
    op(1, 4, 0, 0.14, 15, 0, 0.05),
  ],
  gain: 0.5,
  pitchSweep: { semitones: 10, time: 0.025 },
};

// ---------------------------------------------------------------------------
// v0.4 SFX patches — Seeker weapon, Pom sparkle, radar, Mach & cryo
// ---------------------------------------------------------------------------

/** VX-5 Volt Wing-Pods: crisp twin-cannon + snappy electric wing-pod pulse (low fatigue). */
export const SFX_SEEKER: FmPatch = {
  kind: 'fm',
  name: 'sfx_seeker',
  alg: 4,
  fb: 4,
  ops: [
    op(2, 26, 0, 0.044, 15, 0, 0.016),
    op(1, 5, 0, 0.088, 15, 0, 0.018),
    op(6, 34, 0, 0.034, 15, 0, 0.015, 2),
    op(3, 12, 0, 0.066, 15, 0, 0.016, -2),
  ],
  gain: 0.56,
  pitchSweep: { semitones: 11, time: 0.016 },
};

/** Snappy electric wing-pod PSG pulse layered cleanly with `sfx_seeker`. */
export const PSG_WASP_PULSE: PsgPatch = {
  kind: 'psg',
  name: 'psg_wasp_pulse',
  mode: 'white',
  divider: 2,
  attack: 0,
  decay: 0.056,
  sustain: 15,
  release: 0.012,
  gain: 0.21,
  pitchSweep: { semitones: 9, time: 0.016 },
};

/** Legacy subtle homing-thruster whisper retained in `PATCH_BANK` for compatibility. */
export const PSG_SEEKER_WHOOSH: PsgPatch = {
  kind: 'psg',
  name: 'psg_seeker_whoosh',
  mode: 'white',
  divider: 6,
  attack: 0.004,
  decay: 0.09,
  sustain: 15,
  release: 0.02,
  gain: 0.11,
};

/** KX-6 Kinetic Chakram: metallic resonant spinning disc-whir (inharmonic ×3/×7 sheen + fast spin wobble). */
export const SFX_CHAKRAM: FmPatch = {
  kind: 'fm',
  name: 'sfx_chakram',
  alg: 4,
  fb: 3,
  ops: [
    op(3, 24, 0, 0.085, 15, 0, 0.024, 1),
    op(1, 4, 0.002, 0.11, 15, 0, 0.028, -1),
    op(7, 30, 0, 0.06, 15, 0, 0.02, 2),
    op(2, 10, 0.002, 0.095, 15, 0, 0.024, -2),
  ],
  gain: 0.56,
  pitchSweep: { semitones: -6, time: 0.026 },
  vibrato: { rate: 24, cents: 26, delay: 0 },
};

/** KX-6 Kinetic Chakram air-slice PSG burst layered cleanly over the metallic disc-whir. */
export const PSG_CHAKRAM_SLICE: PsgPatch = {
  kind: 'psg',
  name: 'psg_chakram_slice',
  mode: 'white',
  divider: 2,
  attack: 0.002,
  decay: 0.075,
  sustain: 15,
  release: 0.016,
  gain: 0.24,
  pitchSweep: { semitones: -8, time: 0.022 },
};

/** KX-6 Kinetic Catch crisp ascending metallic chime (additive ×1/×3/×5/×7 bell harmonics). */
export const SFX_CHAKRAM_CHIME: FmPatch = {
  kind: 'fm',
  name: 'sfx_chakram_chime',
  alg: 7,
  fb: 0,
  ops: [
    op(1, 10, 0, 0.22, 15, 0, 0.09),
    op(3, 18, 0, 0.18, 15, 0, 0.08, 2),
    op(5, 24, 0, 0.14, 15, 0, 0.07, -2),
    op(7, 30, 0, 0.1, 15, 0, 0.06, 1),
  ],
  gain: 0.42,
};

/** Clean arcade radar ping for sector start & mini-boss caution alerts. */
export const SFX_RADAR_PING: FmPatch = {
  kind: 'fm',
  name: 'sfx_radar_ping',
  alg: 4,
  fb: 1,
  ops: [
    op(2, 38, 0, 0.1, 15, 0, 0.03),
    op(1, 4, 0, 0.14, 15, 0, 0.04),
    op(3, 46, 0, 0.08, 15, 0, 0.03, 1),
    op(2, 18, 0, 0.1, 15, 0, 0.03),
  ],
  gain: 0.3,
};

/** Supersonic afterburner climb sweep: soaring 30-semitone upward jet scream. */
export const SFX_MACH_CLIMB: FmPatch = {
  kind: 'fm',
  name: 'sfx_mach_climb',
  alg: 4,
  fb: 5,
  ops: [
    op(1, 22, 0.02, 0.7, 15, 0, 0.12),
    op(1, 4, 0.015, 0.75, 15, 0, 0.14, -2),
    op(2, 30, 0.02, 0.6, 15, 0, 0.12),
    op(2, 10, 0.015, 0.65, 15, 0, 0.14, 2),
  ],
  gain: 0.38,
  pitchSweep: { semitones: -30, time: 0.32 },
  vibrato: { rate: 12, cents: 24, delay: 0.1 },
};

/** Arctic crosswind gust whistle: eerie soft-attack howl with gentle drift. */
export const SFX_WIND_WHISTLE: FmPatch = {
  kind: 'fm',
  name: 'sfx_wind_whistle',
  alg: 4,
  fb: 1,
  ops: [
    op(1, 36, 0.06, 0.45, 15, 0, 0.1),
    op(1, 8, 0.07, 0.45, 15, 0, 0.12, -1),
    op(3, 44, 0.08, 0.35, 15, 0, 0.1),
    op(2, 20, 0.07, 0.4, 15, 0, 0.12, 2),
  ],
  gain: 0.32,
  pitchSweep: { semitones: -8, time: 0.18 },
  vibrato: { rate: 7.5, cents: 32, delay: 0.04 },
};

/** Crystalline frost chime: shimmering high icy additive partials (×1 / ×5 / ×9 / ×13). */
export const SFX_FROST_CHIME: FmPatch = {
  kind: 'fm',
  name: 'sfx_frost_chime',
  alg: 7,
  fb: 0,
  ops: [
    op(1, 14, 0, 0.32, 15, 0, 0.14),
    op(5, 22, 0, 0.24, 15, 0, 0.12, 2),
    op(9, 26, 0, 0.18, 15, 0, 0.1, -3),
    op(13, 30, 0, 0.14, 15, 0, 0.08, 1),
  ],
  gain: 0.36,
};

// ---------------------------------------------------------------------------
// v0.5 SFX patches — 1989 Fire Shark Flamer, Cobalt Blowtorch & Lv 5–6 timbres
// ---------------------------------------------------------------------------

/** 1989 Fire Shark Flamer roar: Alg 1 FB-7 self-feedback low-mid furnace growl (ratios [1, 2, 1.5, 1]). */
export const SFX_FLAMER_ROAR: FmPatch = {
  kind: 'fm',
  name: 'sfx_flamer_roar',
  alg: 1,
  fb: 7,
  ops: [
    op(1, 16, 0.002, 0.11, 12, 0.1, 0.018),
    op(2, 24, 0.004, 0.1, 14, 0.09, 0.018, 2),
    op(1.5, 22, 0.003, 0.12, 12, 0.1, 0.02, -2),
    op(1, 2, 0.004, 0.13, 15, 0, 0.018),
  ],
  gain: 0.28,
  pitchSweep: { semitones: 5, time: 0.032 },
};

/** 1989 Fire Shark Flamer ember crackle: 16-bit Sega LFSR white noise (div 12, snappy decay). */
export const PSG_FLAMER_CRACKLE: PsgPatch = {
  kind: 'psg',
  name: 'psg_flamer_crackle',
  mode: 'white',
  divider: 12,
  attack: 0,
  decay: 0.085,
  sustain: 15,
  release: 0.02,
  gain: 0.22,
};

/** Fire Shark Flamer crown-boil crackle-pop: bright fast 16-bit Sega LFSR white noise (div 3). */
export const PSG_FLAMER_BOIL: PsgPatch = {
  kind: 'psg',
  name: 'psg_flamer_boil',
  mode: 'white',
  divider: 3,
  attack: 0,
  decay: 0.065,
  sustain: 15,
  release: 0.018,
  gain: 0.2,
  pitchSweep: { semitones: -5, time: 0.024 },
};

/** Cobalt Shark Plasma Torch core: Alg 2 pressurized jet hiss/roar. */
export const SFX_BLOWTORCH_CORE: FmPatch = {
  kind: 'fm',
  name: 'sfx_blowtorch_core',
  alg: 2,
  fb: 7,
  ops: [
    op(7, 16, 0.002, 0.1, 12, 0.09, 0.015),
    op(3, 26, 0.003, 0.09, 15, 0, 0.014, 2),
    op(1, 20, 0.003, 0.11, 12, 0.09, 0.015, -1),
    op(1, 4, 0.004, 0.12, 15, 0, 0.015),
  ],
  gain: 0.26,
  pitchSweep: { semitones: -4, time: 0.028 },
};

/** Prism Beam Lv 5–6 shimmer: Alg 6 crystal fifth+octave harmonic shimmer. */
export const SFX_BEAM_PRISM_HI: FmPatch = {
  kind: 'fm',
  name: 'sfx_beam_prism_hi',
  alg: 6,
  fb: 1,
  ops: [
    op(3, 28, 0.002, 0.11, 15, 0, 0.018),
    op(2, 8, 0.004, 0.11, 15, 0, 0.018, 2),
    op(3, 12, 0.005, 0.1, 15, 0, 0.018, -2),
    op(4, 18, 0.006, 0.09, 15, 0, 0.016, 3),
  ],
  gain: 0.24,
  vibrato: { rate: 18, cents: 26, delay: 0 },
};

/** Spread Lv 5–6 overtone: Alg 5 bright fifth harmonic overtone with crisp snap. */
export const SFX_SHOT_SPREAD_MAX: FmPatch = {
  kind: 'fm',
  name: 'sfx_shot_spread_max',
  alg: 5,
  fb: 4,
  ops: [
    op(2, 24, 0, 0.055, 15, 0, 0.02),
    op(1, 6, 0, 0.075, 15, 0, 0.02),
    op(3, 10, 0, 0.065, 15, 0, 0.02, 2),
    op(1.5, 12, 0, 0.06, 15, 0, 0.02, -2),
  ],
  gain: 0.28,
  pitchSweep: { semitones: 16, time: 0.018 },
};

/** Seeker Lv 5–6 ignition whoosh: short 35 ms filtered LFSR missile launch burst. */
export const PSG_MISSILE_WHOOSH: PsgPatch = {
  kind: 'psg',
  name: 'psg_missile_whoosh',
  mode: 'white',
  divider: 5,
  attack: 0.002,
  decay: 0.068,
  sustain: 15,
  release: 0.008,
  gain: 0.24,
  pitchSweep: { semitones: -7, time: 0.024 },
};

const ALL_PATCHES: readonly SynthPatch[] = [
  BASS_SLAP,
  LEAD_HEROIC,
  LEAD_TACTICAL,
  BRASS_HARMONY,
  CHORD_CRUNCH,
  EP_TINE,
  KICK_FM,
  SNARE_FM,
  PSG_HAT_CLOSED,
  PSG_HAT_OPEN,
  PSG_SNARE_SNAP,
  PSG_CRASH,
  HORN_NAVAL,
  ANVIL_CLANG,
  REED_PHRYGIAN,
  BASS_OVERDRIVE,
  BELL_ARCTIC,
  BRASS_FANFARE,
  TIMPANI_SUB,
  LEAD_SHRED,
  PAD_SHIMMER,
  ORGAN_SOVEREIGN,
  SYNTH_BRASS_EDGE,
  SFX_ZAP,
  SFX_SPREAD,
  PSG_FLAME,
  SFX_BEAM,
  SFX_GLASS,
  SFX_PING,
  SFX_CRUNCH,
  SFX_BOOM,
  PSG_EXPLODE_SMALL,
  PSG_EXPLODE,
  PSG_EXPLODE_BIG,
  SFX_ALARM,
  PSG_GLASS_CRASH,
  PSG_METAL,
  SFX_BELL,
  SFX_BLIP,
  SFX_BRASS_STAB,
  SFX_SWEEP_UP,
  SFX_FALL,
  PSG_WHOOSH,
  PSG_SQUARE,
  SFX_ARC_CRACK,
  PSG_STATIC,
  SFX_RESO_THUMP,
  PSG_SIZZLE,
  SFX_FLAK_POP,
  SFX_SCATTER_THUMP,
  SFX_RAIL_CRACK,
  SFX_SWEEP_DOWN,
  PSG_WHOOMP,
  SFX_BACKDRAFT,
  SFX_DART,
  PSG_MISSILE,
  SFX_PD_ZAP,
  PSG_AFTERBURNER,
  SFX_ROAR,
  SFX_CHIRP,
  SFX_EMP,
  SFX_CHIME,
  SFX_SUB_DROP,
  PSG_ROAR,
  SFX_WHINE,
  SFX_DISCHARGE,
  SFX_CLANG,
  SFX_CLUNK,
  SFX_SEEKER,
  PSG_WASP_PULSE,
  PSG_SEEKER_WHOOSH,
  SFX_CHAKRAM,
  PSG_CHAKRAM_SLICE,
  SFX_CHAKRAM_CHIME,
  SFX_RADAR_PING,
  SFX_MACH_CLIMB,
  SFX_WIND_WHISTLE,
  SFX_FROST_CHIME,
  SFX_FLAMER_ROAR,
  PSG_FLAMER_CRACKLE,
  PSG_FLAMER_BOIL,
  SFX_BLOWTORCH_CORE,
  SFX_BEAM_PRISM_HI,
  SFX_SHOT_SPREAD_MAX,
  PSG_MISSILE_WHOOSH,
];

/** Patch bank keyed by patch name (shared by the worklet and tests). */
export const PATCH_BANK: Readonly<Record<string, SynthPatch>> = Object.freeze(
  Object.fromEntries(ALL_PATCHES.map((p) => [p.name, p])),
);
