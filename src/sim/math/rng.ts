/**
 * Isolated deterministic PRNG (Mulberry32) with SplitMix32-style seed mixing.
 * Every consumer (sim, loot, vfx) derives its own stream via a distinct salt so
 * earlier player timing can never shift unrelated wave variants or Refit Bay offers.
 */
import type { Angle1024 } from './fixed';
import { divFloor } from './fixed';

export interface RngState {
  state: number;
}

export const SIM_RNG_SALT = 0x9e37_79b9;
export const LOOT_RNG_SALT = 0x85eb_ca6b;
export const VFX_RNG_SALT = 0xc2b2_ae35;

const UINT32_RANGE = 0x1_0000_0000;
const MULBERRY32_INCREMENT = 0x6d2b_79f5;

/** Deterministic 32-bit mixer over a sequence of integer values (uint32 result). */
export function hash32(...values: number[]): number {
  let h = 0x811c_9dc5;
  for (const v of values) {
    h = Math.imul(h ^ (v >>> 0), 0x0100_0193);
    h = Math.imul(h ^ (h >>> 16), 0x21f0_aaad);
    h = Math.imul(h ^ (h >>> 15), 0x735a_2d97);
    h ^= h >>> 15;
  }
  return h >>> 0;
}

export function createRng(seed: number, salt: number): RngState {
  return { state: hash32(seed, salt) };
}

export function cloneRng(rng: RngState): RngState {
  return { state: rng.state };
}

/** Mulberry32 step; mutates `rng.state` and returns the next uint32. */
export function nextU32(rng: RngState): number {
  rng.state = (rng.state + MULBERRY32_INCREMENT) >>> 0;
  let t = rng.state;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return (t ^ (t >>> 14)) >>> 0;
}

/**
 * Uniform integer in `[0, maxExclusive)` via uint32 rejection sampling (unbiased). One draw carries 32 bits, so a larger
 * bound (infinity included) clamps to the uint32 range; `NaN` and bounds `<= 1` return 0 without a draw.
 */
export function nextInt(rng: RngState, maxExclusive: number): number {
  if (!(maxExclusive > 1)) return 0;
  const bound = maxExclusive > UINT32_RANGE ? UINT32_RANGE : maxExclusive;
  const limit = divFloor(UINT32_RANGE, bound) * bound;
  for (;;) {
    const r = nextU32(rng);
    if (r < limit) return r % bound;
  }
}

/** Uniform integer in `[minInc, maxInc]` (inclusive). */
export function nextRange(rng: RngState, minInc: number, maxInc: number): number {
  return minInc + nextInt(rng, maxInc - minInc + 1);
}

/** Uniform Angle1024 bin in `[0, 1024)` — 1024 is a power of two, so masking is unbiased. */
export function nextAngle(rng: RngState): Angle1024 {
  return nextU32(rng) & 1023;
}
