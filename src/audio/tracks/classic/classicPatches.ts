/**
 * Authentic 1990 Fire Shark (Mega Drive) YM2612 FM Patch Bank & SN76489 PSG3 Drum Envelopes.
 *
 * Extracted directly from verified 9-bit-bank-fixed Z80 sound driver captures (t01..t07).
 * Operator order is logical OP1 (feedback), OP2, OP3, OP4 (mapped from YM2612 register
 * stride slots +0, +8, +4, +12). Envelope rates follow the YM2612 EG hardware model at
 * PAL Mega Drive clock 7,600,489 Hz (EG clock 17,593.72 Hz; SL=15 -> -93 dB).
 *
 * Pure data module (`AUDIO_WORKLET_PURE` compliant: zero DOM globals).
 */
import type { FmOperatorSpec, FmPatch } from '../../types';

/** PAL Mega Drive YM2612 master clock (Hz) matching Fire Shark (Europe): `53,203,424 / 7`. */
export const YM2612_PAL_CLOCK_HZ = 7_600_489;
/** Captured YM2612 Timer-A MSB (`0x24 = 0x20`) and LSB (`0x25 = 0x01`) from `fixed_logs/t01.log..t07.log`. */
export const FIRE_SHARK_TIMER_A_MSB = 0x20;
export const FIRE_SHARK_TIMER_A_LSB = 0x01;
/** Combined 10-bit Timer-A reload value: `(0x20 << 2) | (0x01 & 0x03) = 129` (`1024 - 129 = 895`). */
export const FIRE_SHARK_TIMER_A = (FIRE_SHARK_TIMER_A_MSB << 2) | (FIRE_SHARK_TIMER_A_LSB & 0x03);
/**
 * Exact YM2612 Timer-A music tick rate in Hz on PAL Mega Drive (`Fire Shark (Europe)`):
 * `YM2612_PAL_CLOCK_HZ / (144 * (1024 - FIRE_SHARK_TIMER_A)) = 7_600_489 / (144 * 895) = 58.973378... Hz`.
 * (For reference, the same `0x24=0x20, 0x25=0x01` reload on NTSC `7_670_454 Hz` runs at `59.5162 Hz`;
 * omitting `0x25=0x01` on NTSC yielded `7_670_454 / (144 * 896) = 59.4498 Hz`.)
 */
export const FIRE_SHARK_TICK_RATE_HZ = Number(
  (YM2612_PAL_CLOCK_HZ / (144 * (1024 - FIRE_SHARK_TIMER_A))).toFixed(4),
);
/**
 * Captured SN76489 PSG3 noise control byte (`0xE7`) written at init across `t01.log..t07.log` & `t34.log`:
 * bit 2 = 1 (white noise LFSR), bits 0..1 = 3 (Tone2 rate; Tone2 is held at unused period `0x000` / muted `0xDF`,
 * resolving to the authentic SN76489 `/512` clock divider `3,579,545 / 512 ≈ 6,991.3 Hz`).
 */
export const CLASSIC_PSG_NOISE_CONTROL = 0xe7;

function op(
  mul: number,
  dt: number,
  tl: number,
  attack: number,
  decay: number,
  sl: number,
  sustainDecay: number,
  release: number,
): FmOperatorSpec {
  return { mul, dt, tl, attack, decay, sl, sustainDecay, release };
}

/**
 * Exact SN76489 PSG3 white-noise drum attenuation envelopes `[offsetTick, att(0..15), ...]`.
 * 0 = tight hi-hat (3t), 1 = crisp hi-hat (4t), 2 = sharp snare (6t), 3 = mid snare (6t), 4 = crash/snare (15t).
 */
export const CLASSIC_PSG_ENVELOPES: readonly (readonly number[])[] = Object.freeze([
  [0, 0, 1, 5, 2, 10, 3, 15],
  [0, 0, 1, 4, 2, 8, 3, 12, 4, 15],
  [0, 0, 2, 7, 4, 14, 6, 15],
  [0, 0, 2, 6, 4, 12, 6, 15],
  [0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13, 14, 14, 15, 15],
]);

/** Uniform gain scaling so YM2612 carrier TL (8..18) sits cleanly in Fire Sharker's music headroom. */
const CLASSIC_GAIN = 1.25;
/** Slight lift for Victory (t06) ALG=4 high-TL patches (`classic_fm_20`/`21`) so fallback gain stays <= 1.5. */
const CLASSIC_VICTORY_GAIN = 1.85;

/** All 27 deduplicated YM2612 4-op FM instruments across Fire Shark stages 1-5, Stage Clear (0x07), Victory (0x06), and Continue/Game Over (0x1f). */
export const CLASSIC_FM_PATCHES: Readonly<Record<string, FmPatch>> = Object.freeze({
  /** YM2612 ALG=3 FB=6 (t01:FM3, t01:FM4) */
  classic_fm_00: {
    kind: 'fm',
    name: 'classic_fm_00',
    alg: 3,
    fb: 6,
    ops: [
      op(0, 3, 28, 0.0276, 4.6562, 31, 2.3281, 0.0061),
      op(0, 1, 13, 0.0046, 4.6562, 8, 3.1041, 12.4165),
      op(2, 3, 20, 0.0, 18.6248, 31, 0, 0.388),
      op(1, 1, 12, 0.0046, 12.4165, 31, 0.194, 0.388),
    ],
    gain: CLASSIC_GAIN,
  },
  /** YM2612 ALG=3 FB=6 (t01:FM5, t04:FM5) */
  classic_fm_01: {
    kind: 'fm',
    name: 'classic_fm_01',
    alg: 3,
    fb: 6,
    ops: [
      op(0, 1, 48, 0.0, 2.3281, 31, 12.4165, 24.8331),
      op(1, 1, 21, 0.001, 12.4165, 3, 4.6562, 0.388),
      op(1, 0, 14, 0.0, 2.3281, 14, 0, 6.2083),
      op(4, 1, 14, 0.0, 3.1041, 31, 0, 0.194),
    ],
    gain: CLASSIC_GAIN,
  },
  /** YM2612 ALG=2 FB=0 (t01:FM6, t03:FM6, t04:FM6, t05:FM6) */
  classic_fm_02: {
    kind: 'fm',
    name: 'classic_fm_02',
    alg: 2,
    fb: 0,
    ops: [
      op(2, 0, 25, 0.0, 0.0045, 31, 0, 0.1663),
      op(10, 0, 40, 0.0, 0.0045, 31, 0, 0.1663),
      op(0, 0, 10, 0.0, 0.3326, 31, 0, 0.1663),
      op(0, 0, 8, 0.0, 0.3326, 31, 0, 0.1663),
    ],
    gain: CLASSIC_GAIN,
  },
  /** YM2612 ALG=3 FB=6 (t01:FM3, t01:FM4) */
  classic_fm_03: {
    kind: 'fm',
    name: 'classic_fm_03',
    alg: 3,
    fb: 6,
    ops: [
      op(1, 1, 32, 0.0, 29.7997, 31, 14.8999, 60.0),
      op(0, 1, 4, 0.001, 7.4499, 8, 14.8999, 60.0),
      op(0, 1, 23, 0.0, 29.7997, 14, 0, 10.6428),
      op(1, 0, 9, 0.004, 21.2855, 31, 10.6428, 0.0831),
    ],
    gain: CLASSIC_GAIN,
  },
  /** YM2612 ALG=2 FB=0 (t02:FM6, t06:FM6, t07:FM6) */
  classic_fm_04: {
    kind: 'fm',
    name: 'classic_fm_04',
    alg: 2,
    fb: 0,
    ops: [
      op(2, 0, 25, 0.0, 0.0045, 31, 0, 0.1663),
      op(5, 0, 40, 0.0, 0.0045, 31, 0, 0.1663),
      op(0, 0, 10, 0.0, 0.3326, 31, 0, 0.1663),
      op(0, 0, 10, 0.0, 0.3326, 31, 0, 0.1663),
    ],
    gain: CLASSIC_GAIN,
  },
  /** YM2612 ALG=3 FB=6 (t02:FM5) */
  classic_fm_05: {
    kind: 'fm',
    name: 'classic_fm_05',
    alg: 3,
    fb: 6,
    ops: [
      op(0, 2, 40, 0.0, 2.3281, 12, 12.4165, 6.2083),
      op(2, 1, 23, 0.001, 6.2083, 7, 3.1041, 1.5521),
      op(0, 1, 13, 0.0, 2.3281, 14, 18.6248, 6.2083),
      op(1, 0, 14, 0.0, 3.1041, 14, 18.6248, 3.1041),
    ],
    gain: CLASSIC_GAIN,
  },
  /** YM2612 ALG=1 FB=6 (t02:FM3, t02:FM4) */
  classic_fm_06: {
    kind: 'fm',
    name: 'classic_fm_06',
    alg: 1,
    fb: 6,
    ops: [
      op(1, 2, 38, 0.0, 6.2083, 3, 0.582, 24.8331),
      op(1, 1, 31, 0.001, 21.2855, 13, 0.3326, 21.2855),
      op(1, 0, 16, 0.001, 21.2855, 2, 1.8625, 60.0),
      op(1, 0, 12, 0.0, 12.4165, 13, 1.5521, 0.776),
    ],
    gain: CLASSIC_GAIN,
  },
  /** YM2612 ALG=2 FB=7 (t02:FM3, t02:FM4) */
  classic_fm_07: {
    kind: 'fm',
    name: 'classic_fm_07',
    alg: 2,
    fb: 7,
    ops: [
      op(1, 1, 27, 0.0079, 21.2855, 0, 60.0, 60.0),
      op(1, 0, 38, 0.0079, 21.2855, 0, 60.0, 60.0),
      op(1, 0, 24, 0.0079, 21.2855, 0, 60.0, 60.0),
      op(1, 0, 8, 0.0158, 3.725, 2, 60.0, 5.3214),
    ],
    gain: CLASSIC_GAIN,
  },
  /** YM2612 ALG=3 FB=6 (t03:FM3, t03:FM4) */
  classic_fm_08: {
    kind: 'fm',
    name: 'classic_fm_08',
    alg: 3,
    fb: 6,
    ops: [
      op(4, 3, 24, 0.0, 0.0045, 0, 2.3281, 24.8331),
      op(1, 1, 16, 0.0017, 0.0045, 0, 3.1041, 24.8331),
      op(2, 3, 24, 0.0, 0.0045, 0, 12.4165, 24.8331),
      op(1, 1, 10, 0.0017, 0.0045, 1, 18.6248, 1.5521),
    ],
    gain: CLASSIC_GAIN,
  },
  /** YM2612 ALG=3 FB=7 (t03:FM5) */
  classic_fm_09: {
    kind: 'fm',
    name: 'classic_fm_09',
    alg: 3,
    fb: 7,
    ops: [
      op(2, 1, 40, 0.001, 0.9312, 31, 21.2855, 60.0),
      op(0, 1, 23, 0.001, 21.2855, 3, 7.4499, 0.6652),
      op(0, 0, 18, 0.001, 3.725, 14, 0, 10.6428),
      op(2, 1, 10, 0.001, 0.0045, 0, 0, 0.6652),
    ],
    gain: CLASSIC_GAIN,
  },
  /** YM2612 ALG=3 FB=6 (t03:FM3, t03:FM4) */
  classic_fm_10: {
    kind: 'fm',
    name: 'classic_fm_10',
    alg: 3,
    fb: 6,
    ops: [
      op(5, 2, 34, 0.0, 0.0121, 0, 12.4165, 37.2496),
      op(1, 1, 15, 0.001, 0.0045, 0, 12.4165, 37.2496),
      op(1, 1, 5, 0.0, 0.0045, 0, 9.3124, 37.2496),
      op(1, 0, 13, 0.0035, 0.0045, 0, 0, 0.291),
    ],
    gain: CLASSIC_GAIN,
  },
  /** YM2612 ALG=2 FB=7 (t03:FM3, t03:FM4) */
  classic_fm_11: {
    kind: 'fm',
    name: 'classic_fm_11',
    alg: 2,
    fb: 7,
    ops: [
      op(1, 1, 27, 0.0, 0.0045, 0, 5.3214, 60.0),
      op(1, 0, 38, 0.0, 0.0045, 0, 0, 60.0),
      op(1, 0, 24, 0.0, 0.0045, 0, 10.6428, 60.0),
      op(1, 0, 10, 0.0014, 0.0045, 0, 0, 5.3214),
    ],
    gain: CLASSIC_GAIN,
  },
  /** YM2612 ALG=2 FB=7 (t03:FM3, t03:FM4) */
  classic_fm_12: {
    kind: 'fm',
    name: 'classic_fm_12',
    alg: 2,
    fb: 7,
    ops: [
      op(2, 0, 27, 0.0, 4.6562, 31, 18.6248, 24.8331),
      op(2, 0, 16, 0.0079, 0.4656, 31, 0, 60.0),
      op(6, 2, 43, 0.0, 3.1041, 31, 0, 37.2496),
      op(2, 1, 14, 0.001, 999, 1, 29.7997, 1.3303),
    ],
    gain: CLASSIC_GAIN,
  },
  /** YM2612 ALG=3 FB=7 (t03:FM5) */
  classic_fm_13: {
    kind: 'fm',
    name: 'classic_fm_13',
    alg: 3,
    fb: 7,
    ops: [
      op(2, 1, 40, 0.001, 0.9312, 31, 21.2855, 60.0),
      op(0, 1, 23, 0.001, 21.2855, 3, 7.4499, 0.6652),
      op(0, 0, 18, 0.001, 3.725, 14, 0, 10.6428),
      op(2, 1, 6, 0.001, 0.0045, 0, 0, 0.6652),
    ],
    gain: CLASSIC_GAIN,
  },
  /** YM2612 ALG=3 FB=6 (t04:FM3, t04:FM4) */
  classic_fm_14: {
    kind: 'fm',
    name: 'classic_fm_14',
    alg: 3,
    fb: 6,
    ops: [
      op(2, 3, 30, 0.0553, 3.1041, 31, 0.0243, 0.0243),
      op(0, 1, 13, 0.0046, 4.6562, 1, 3.1041, 0.194),
      op(1, -1, 20, 0.0, 18.6248, 31, 0, 0.776),
      op(1, 1, 12, 0.0, 12.4165, 31, 0.194, 0.388),
    ],
    gain: CLASSIC_GAIN,
  },
  /** YM2612 ALG=3 FB=6 (t05:FM3, t05:FM4) */
  classic_fm_15: {
    kind: 'fm',
    name: 'classic_fm_15',
    alg: 3,
    fb: 6,
    ops: [
      op(0, 2, 15, 0.001, 0.0582, 0, 60.0, 60.0),
      op(0, 1, 4, 0.0, 0.0291, 0, 14.8999, 60.0),
      op(0, 1, 0, 0.0, 0.0291, 0, 60.0, 60.0),
      op(0, 0, 13, 0.0, 0.4656, 0, 60.0, 0.3326),
    ],
    gain: CLASSIC_GAIN,
  },
  /** YM2612 ALG=3 FB=7 (t05:FM5) */
  classic_fm_16: {
    kind: 'fm',
    name: 'classic_fm_16',
    alg: 3,
    fb: 7,
    ops: [
      op(2, 1, 38, 0.0, 0.582, 31, 12.4165, 24.8331),
      op(0, 1, 23, 0.001, 12.4165, 3, 4.6562, 0.388),
      op(0, 0, 18, 0.0, 2.3281, 14, 0, 6.2083),
      op(2, 1, 12, 0.0, 1.5521, 31, 0, 0.194),
    ],
    gain: CLASSIC_GAIN,
  },
  /** YM2612 ALG=3 FB=6 (t05:FM3) */
  classic_fm_17: {
    kind: 'fm',
    name: 'classic_fm_17',
    alg: 3,
    fb: 6,
    ops: [
      op(1, 2, 24, 0.001, 0.0582, 0, 60.0, 60.0),
      op(0, 1, 19, 0.0, 0.0182, 0, 9.3124, 24.8331),
      op(0, 1, 22, 0.0, 0.0291, 0, 60.0, 60.0),
      op(4, 0, 9, 0.0, 0.388, 0, 0, 0.582),
    ],
    gain: CLASSIC_GAIN,
  },
  /** YM2612 ALG=5 FB=6 (t05:FM3, t05:FM4) */
  classic_fm_18: {
    kind: 'fm',
    name: 'classic_fm_18',
    alg: 5,
    fb: 6,
    ops: [
      op(1, 0, 14, 0.0, 10.6428, 31, 0, 60.0),
      op(2, 1, 31, 0.0, 0.2328, 6, 0, 5.3214),
      op(1, 1, 32, 0.0, 0.0045, 6, 0, 2.6607),
      op(1, 1, 12, 0.0, 12.4165, 3, 37.2496, 0.1455),
    ],
    gain: CLASSIC_GAIN,
  },
  /** YM2612 ALG=3 FB=6 (t05:FM3, t05:FM4) */
  classic_fm_19: {
    kind: 'fm',
    name: 'classic_fm_19',
    alg: 3,
    fb: 6,
    ops: [
      op(0, 2, 20, 0.001, 0.0045, 0, 0, 60.0),
      op(0, 1, 5, 0.0, 0.0582, 0, 0, 60.0),
      op(0, 2, 9, 0.0, 0.0045, 0, 0, 60.0),
      op(1, 0, 12, 0.0, 0.0208, 0, 0, 0.1663),
    ],
    gain: CLASSIC_GAIN,
  },
  /** YM2612 ALG=4 FB=6 (t06:FM5) */
  classic_fm_20: {
    kind: 'fm',
    name: 'classic_fm_20',
    alg: 4,
    fb: 6,
    ops: [
      op(0, 1, 48, 0.0, 2.3281, 31, 12.4165, 24.8331),
      op(1, 1, 27, 0.001, 0.0045, 3, 0, 0.194),
      op(1, 0, 14, 0.0, 2.3281, 14, 0, 6.2083),
      op(1, 1, 18, 0.0, 3.1041, 31, 0, 0.194),
    ],
    gain: CLASSIC_VICTORY_GAIN,
  },
  /** YM2612 ALG=4 FB=2 (t06:FM2, t06:FM3, t06:FM4) */
  classic_fm_21: {
    kind: 'fm',
    name: 'classic_fm_21',
    alg: 4,
    fb: 2,
    ops: [
      op(2, 0, 20, 0.002, 60.0, 1, 60.0, 5.3214),
      op(8, -3, 18, 0.0111, 3.725, 3, 60.0, 2.6607),
      op(1, 3, 23, 0.002, 60.0, 1, 60.0, 5.3214),
      op(2, 3, 18, 0.0111, 3.725, 3, 60.0, 2.6607),
    ],
    gain: CLASSIC_VICTORY_GAIN,
  },
  /** YM2612 ALG=2 FB=7 (t07:FM2, t07:FM3, t07:FM4) */
  classic_fm_22: {
    kind: 'fm',
    name: 'classic_fm_22',
    alg: 2,
    fb: 7,
    ops: [
      op(2, 0, 27, 0.0046, 24.8331, 1, 0, 6.2083),
      op(2, 0, 18, 0.0069, 37.2496, 1, 0, 9.3124),
      op(6, 2, 32, 0.0069, 37.2496, 1, 0, 9.3124),
      op(2, 1, 16, 0.0069, 37.2496, 1, 0, 9.3124),
    ],
    gain: CLASSIC_GAIN,
  },
  /** YM2612 ALG=3 FB=6 (t07:FM5) */
  classic_fm_23: {
    kind: 'fm',
    name: 'classic_fm_23',
    alg: 3,
    fb: 6,
    ops: [
      op(2, 1, 32, 0.0221, 0.0045, 5, 60.0, 10.6428),
      op(2, 1, 26, 0.0023, 0.0364, 5, 0, 0.097),
      op(1, 0, 21, 0.0046, 0.1455, 5, 24.8331, 0.388),
      op(2, 1, 21, 0.001, 18.6248, 2, 24.8331, 6.2083),
    ],
    gain: CLASSIC_GAIN,
  },
  /** YM2612 ALG=5 FB=6 (t1f:FM1, t1f:FM2 — Continue / Game Over lead & harmony) */
  classic_fm_24: {
    kind: 'fm',
    name: 'classic_fm_24',
    alg: 5,
    fb: 6,
    ops: [
      op(1, 0, 16, 0.0011, 0.388, 2, 3.1041, 0.0182),
      op(1, 1, 30, 0.0011, 0.0728, 2, 49.6662, 1.1641),
      op(2, 1, 15, 0.0, 0.0045, 2, 12.4165, 0.194),
      op(1, 0, 14, 0.0008, 0.0728, 1, 18.6248, 0.194),
    ],
    gain: CLASSIC_GAIN,
  },
  /** YM2612 ALG=3 FB=7 (t1f:FM3 — Continue / Game Over bass) */
  classic_fm_25: {
    kind: 'fm',
    name: 'classic_fm_25',
    alg: 3,
    fb: 7,
    ops: [
      op(2, 1, 48, 0.0, 0.582, 31, 12.4165, 24.8331),
      op(0, 1, 23, 0.0, 12.4165, 3, 4.6562, 0.388),
      op(0, 0, 18, 0.0, 2.3281, 14, 0, 6.2083),
      op(2, 1, 12, 0.0, 1.5521, 31, 0, 0.194),
    ],
    gain: CLASSIC_GAIN,
  },
  /** YM2612 ALG=0 FB=6 (t1f:FM4, t1f:FM5 — Continue / Game Over chime) */
  classic_fm_26: {
    kind: 'fm',
    name: 'classic_fm_26',
    alg: 0,
    fb: 6,
    ops: [
      op(0, 0, 16, 0.0, 0.0243, 0, 0, 0.0045),
      op(0, 1, 25, 0.0, 0.0045, 0, 0, 0.0045),
      op(0, 1, 16, 0.0008, 0.0045, 0, 0, 0.0045),
      op(0, 0, 14, 0.0008, 0.0045, 0, 0, 0.582),
    ],
    gain: CLASSIC_GAIN,
  },
});
