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

/** Softer tactical lead for the hangar (same stack, tamer feedback / index). */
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

/** Tine e-piano for hangar arpeggios. */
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

/** Lv 3–4 Shark Fire low layer: a darker, slower-clocked noise breath under `psg_flame`. */
export const PSG_FLAME_LOW: PsgPatch = {
  kind: 'psg',
  name: 'psg_flame_low',
  mode: 'white',
  divider: 28,
  attack: 0.004,
  decay: 0.35,
  sustain: 15,
  release: 0.05,
  gain: 0.16,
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
  gain: 0.26,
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
  SFX_ZAP,
  SFX_SPREAD,
  PSG_FLAME,
  PSG_FLAME_LOW,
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
];

/** Patch bank keyed by patch name (shared by the worklet and tests). */
export const PATCH_BANK: Readonly<Record<string, SynthPatch>> = Object.freeze(
  Object.fromEntries(ALL_PATCHES.map((p) => [p.name, p])),
);
