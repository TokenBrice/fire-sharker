/**
 * Pure fixed-point math, canonical constants and isolated PRNG (Q24.8, Angle1024, Bps).
 * Float trig/sqrt are used here ONLY as reference oracles for the integer implementations.
 */
import { describe, expect, it } from 'vitest';
import {
  BPS_ONE,
  FX_HALF,
  FX_SCALE,
  FX_SHIFT,
  MAX_ENEMY_BULLETS,
  PLAYFIELD_H_FX,
  PLAYFIELD_W_FX,
  PLAYFIELD_W_PX,
} from '@sim/constants';
import {
  ANGLE_DOWN,
  ANGLE_LEFT,
  ANGLE_RIGHT,
  ANGLE_UP,
  ATAN_OCTANT_LUT,
  COS_LUT,
  DIR8_X,
  DIR8_Y,
  DIR_DOWN,
  DIR_LEFT,
  DIR_RIGHT,
  DIR_UP,
  FX_INV_SQRT2,
  FX_MAX,
  FX_MIN,
  SIN_LUT,
  SIN_QUARTER_LUT,
  absInt,
  clampInt,
  divFloor,
  divTrunc,
  fxAbs,
  fxAdd,
  fxAimVelocity,
  fxAimVelocityInto,
  fxAtan2,
  fxClamp,
  fxDistSq,
  fxDiv,
  fxFromInt,
  fxHypot,
  fxMul,
  fxSegmentHitsCircle,
  fxSin,
  fxCos,
  fxSub,
  fxToFloat,
  fxToIntFloor,
  fxToIntRound,
  fxWithinRadius,
  intSqrt,
  maxInt,
  minInt,
  scaleBps,
} from '@sim/math/fixed';
import {
  LOOT_RNG_SALT,
  SIM_RNG_SALT,
  VFX_RNG_SALT,
  cloneRng,
  createRng,
  hash32,
  nextAngle,
  nextInt,
  nextRange,
  nextU32,
} from '@sim/math/rng';

const UINT32_RANGE = 0x1_0000_0000;
const TAU = 2 * Math.PI;
const ANGLE_UNITS_PER_RAD = 1024 / TAU;

function refMul(a: number, b: number): number {
  const q = (BigInt(a) * BigInt(b)) / 256n;
  return q > BigInt(FX_MAX) ? FX_MAX : q < BigInt(FX_MIN) ? FX_MIN : Number(q);
}

function refDiv(a: number, b: number): number {
  if (b === 0) return a >= 0 ? FX_MAX : FX_MIN;
  const q = (BigInt(a) * 256n) / BigInt(b);
  return q > BigInt(FX_MAX) ? FX_MAX : q < BigInt(FX_MIN) ? FX_MIN : Number(q);
}

function circularAngleDiff(a: number, b: number): number {
  const d = Math.abs(a - b) % 1024;
  return Math.min(d, 1024 - d);
}

/** Float oracle for segment-vs-circle (precision is ample at playfield scale). */
function refSegmentHits(ax: number, ay: number, bx: number, by: number, cx: number, cy: number, r: number): boolean {
  const dx = bx - ax;
  const dy = by - ay;
  const l2 = dx * dx + dy * dy;
  let t = l2 === 0 ? 0 : ((cx - ax) * dx + (cy - ay) * dy) / l2;
  t = Math.max(0, Math.min(1, t));
  const px = ax + t * dx - cx;
  const py = ay + t * dy - cy;
  return px * px + py * py <= r * r;
}

/** Deterministic LCG so the randomized sweeps never touch Math.random. */
function makeLcg(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s;
  };
}

describe('canonical constants', () => {
  it('derives playfield fixed-point extents from pixel sizes', () => {
    expect(FX_SCALE).toBe(256);
    expect(FX_HALF).toBe(128);
    expect(FX_SHIFT).toBe(8);
    expect(PLAYFIELD_W_FX).toBe(PLAYFIELD_W_PX * FX_SCALE);
    expect(PLAYFIELD_H_FX).toBe(360 * FX_SCALE);
    expect(BPS_ONE).toBe(10_000);
    expect(MAX_ENEMY_BULLETS).toBeGreaterThan(0);
  });
});

describe('fxMul / fxDiv', () => {
  it('multiplies and divides in Q24.8', () => {
    expect(fxMul(256, 256)).toBe(256); // 1.0 * 1.0
    expect(fxMul(512, 256)).toBe(512); // 2.0 * 1.0
    expect(fxMul(768, 128)).toBe(384); // 3.0 * 0.5
    expect(fxDiv(512, 256)).toBe(512); // 2.0 / 1.0
    expect(fxDiv(256, 512)).toBe(128); // 1.0 / 2.0
    expect(fxDiv(-256, 512)).toBe(-128); // -1.0 / 2.0
    expect(fxDiv(-1, 512)).toBe(0); // -0.5 Fx -> trunc toward zero
    expect(Object.is(fxDiv(-1, 512), 0)).toBe(true);
  });

  it('truncates toward zero symmetrically (fxMul(-a, b) === -fxMul(a, b))', () => {
    const rand = makeLcg(7);
    for (let i = 0; i < 2000; i++) {
      const a = Math.trunc(rand() / 4096) - 524_288;
      const b = Math.trunc(rand() / 4096) - 524_288;
      if (a === 0 || b === 0) continue;
      // Sums (instead of `toBe(-x)`) so a `-0` never trips the Object.is comparison.
      expect(fxMul(-a, b) + fxMul(a, b)).toBe(0);
      expect(fxMul(a, -b) + fxMul(a, b)).toBe(0);
      expect(fxMul(-a, -b) - fxMul(a, b)).toBe(0);
      if (b !== 0) {
        expect(fxDiv(-a, b) + fxDiv(a, b)).toBe(0);
        expect(fxDiv(a, -b) + fxDiv(a, b)).toBe(0);
      }
    }
    expect(fxMul(1, 1)).toBe(0);
    expect(fxMul(-1, 1)).toBe(0);
    expect(Object.is(fxMul(-1, 1), 0)).toBe(true);
    expect(fxMul(3, 100)).toBe(1);
    expect(fxMul(-3, 100)).toBe(-1);
  });

  it('handles large playfield products exactly (fast path)', () => {
    expect(fxMul(PLAYFIELD_W_FX, PLAYFIELD_H_FX)).toBe(24_883_200); // 69_120 * 92_160 / 256
    expect(fxMul(PLAYFIELD_W_FX, PLAYFIELD_H_FX)).toBe((69_120 * 92_160) / 256);
    expect(fxMul(PLAYFIELD_W_FX, FX_SCALE)).toBe(PLAYFIELD_W_FX);
    expect(fxMul(-PLAYFIELD_W_FX, PLAYFIELD_H_FX)).toBe(-24_883_200);
    // Fast path saturates when the exact quotient exceeds int32 even though the product is safe.
    expect(fxMul(2 ** 40, 2 ** 10)).toBe(FX_MAX);
    expect(fxMul(-(2 ** 40), 2 ** 10)).toBe(FX_MIN);
    expect(fxDiv(FX_MAX, 256)).toBe(FX_MAX);
    expect(fxDiv(FX_MAX, 256)).toBe(refDiv(FX_MAX, 256));
  });

  it('saturates to int32 on the BigInt fallback path', () => {
    expect(fxMul(FX_MAX, FX_MAX)).toBe(FX_MAX);
    expect(fxMul(FX_MIN, FX_MAX)).toBe(FX_MIN);
    expect(fxMul(FX_MIN, FX_MIN)).toBe(FX_MAX);
    expect(fxMul(2 ** 53, 2 ** 10)).toBe(FX_MAX);
    expect(fxMul(-(2 ** 53), 2 ** 10)).toBe(FX_MIN);
    expect(fxDiv(FX_MAX, 1)).toBe(FX_MAX);
    expect(fxDiv(FX_MIN, 1)).toBe(FX_MIN);
    expect(fxDiv(2 ** 60, 1)).toBe(FX_MAX);
    expect(fxDiv(-(2 ** 60), 1)).toBe(FX_MIN);
    // Identity still holds whenever the result fits in int32 (saturation clamps to an asymmetric range).
    for (const [a, b] of [
      [2 ** 53 + 2, 1],
      [2 ** 52, 2 ** 10],
      [-(2 ** 53 + 2), 3],
      [2 ** 40, 2 ** 12],
      [123_456_789_012_345, 1_000_000],
      [2 ** 53 + 2, 2 ** 20],
      [-(2 ** 53 + 2), 2 ** 20],
      [2 ** 53 + 2, 2 ** 50], // fxDiv stays in int32 here, so symmetry must hold
      [-(2 ** 53 + 2), 2 ** 50],
    ] as const) {
      const m = fxMul(a, b);
      const d = fxDiv(a, b);
      expect(m).toBe(refMul(a, b));
      expect(d).toBe(refDiv(a, b));
      if (m !== FX_MAX && m !== FX_MIN) expect(fxMul(-a, b) + m).toBe(0);
      if (d !== FX_MAX && d !== FX_MIN) expect(fxDiv(-a, b) + d).toBe(0);
    }
  });

  it('saturates fxDiv(a, 0) by the sign of a (never NaN/Infinity)', () => {
    expect(fxDiv(0, 0)).toBe(FX_MAX);
    expect(fxDiv(1000, 0)).toBe(FX_MAX);
    expect(fxDiv(-1000, 0)).toBe(FX_MIN);
    expect(Number.isFinite(fxDiv(FX_MIN, 0))).toBe(true);
  });

  it('matches a BigInt oracle across both fast and fallback paths', () => {
    const rand = makeLcg(99);
    const cases: Array<[number, number]> = [];
    for (let i = 0; i < 1500; i++) {
      const a = Math.trunc(rand() / 64) - 2 ** 25;
      const b = Math.trunc(rand() / 64) - 2 ** 25;
      cases.push([a, b]);
    }
    for (let i = 0; i < 300; i++) {
      const a = Math.trunc(rand() / 2) * (rand() > 2 ** 31 ? 2 ** 26 : 1);
      const b = Math.trunc(rand() / 2) * (rand() > 2 ** 31 ? 2 ** 26 : 1);
      cases.push([a, b]);
    }
    for (const [a, b] of cases) {
      expect(fxMul(a, b)).toBe(refMul(a, b));
      if (b !== 0) expect(fxDiv(a, b)).toBe(refDiv(a, b));
    }
  });
});

describe('scaleBps', () => {
  it('scales gauges exactly where Math.imul would overflow 32 bits', () => {
    expect(scaleBps(600_000, 15_000)).toBe(900_000);
    expect(scaleBps(600_000, 10_000)).toBe(600_000);
    expect(scaleBps(600_000, BPS_ONE)).toBe(600_000);
    expect(Math.imul(600_000, 15_000)).not.toBe(9_000_000_000);
    expect(scaleBps(-600_000, 15_000)).toBe(-900_000);
    expect(scaleBps(12_345, 2_500)).toBe(3_086);
    expect(scaleBps(-12_345, 2_500)).toBe(-3_086);
    expect(scaleBps(0, 30_000)).toBe(0);
    expect(scaleBps(600_000, -4_000)).toBe(-240_000);
  });

  it('falls back to BigInt when |value * bps| exceeds 2^52 and stays exact', () => {
    const ref = (v: number, b: number): number => Number((BigInt(v) * BigInt(b)) / 10_000n);
    const big = [
      [2 ** 30, 2 ** 23],
      [2 ** 27 + 1, 2 ** 27],
      [10 ** 12, 10 ** 12],
      [-(2 ** 53), 2 ** 10],
      [2 ** 52 + 1, 2],
      [1_234_567_890_123, 9_876_543_210],
    ] as const;
    for (const [v, b] of big) {
      expect(Math.abs(v * b)).toBeGreaterThan(2 ** 52);
      expect(scaleBps(v, b)).toBe(ref(v, b));
    }
    expect(scaleBps(10 ** 12, 10 ** 12)).toBe(10 ** 20);
    // Just below the threshold still takes the fast path with identical results.
    expect(scaleBps(2 ** 26, 2 ** 26)).toBe(ref(2 ** 26, 2 ** 26));
  });
});

describe('integer helpers', () => {
  it('converts between ints, Fx and floats', () => {
    expect(fxFromInt(7)).toBe(1792);
    expect(fxToIntFloor(1792)).toBe(7);
    expect(fxToIntFloor(-1)).toBe(-1);
    expect(fxToIntRound(127)).toBe(0);
    expect(fxToIntRound(128)).toBe(1);
    expect(fxToIntRound(-128)).toBe(-1);
    expect(fxToIntRound(-129)).toBe(-1);
    expect(fxToIntRound(383)).toBe(1);
    expect(fxToFloat(256)).toBe(1);
    expect(fxToFloat(-512)).toBe(-2);
  });

  it('adds, subtracts, clamps and takes min/max with saturation', () => {
    expect(fxAdd(FX_MAX, 256)).toBe(FX_MAX);
    expect(fxSub(FX_MIN, 256)).toBe(FX_MIN);
    expect(fxAdd(FX_MIN, -1)).toBe(FX_MIN);
    expect(fxAdd(256, 256)).toBe(512);
    expect(fxSub(256, 512)).toBe(-256);
    expect(fxAbs(-5)).toBe(5);
    expect(fxAbs(5)).toBe(5);
    expect(fxClamp(5, 0, 3)).toBe(3);
    expect(fxClamp(-5, 0, 3)).toBe(0);
    expect(fxClamp(2, 0, 3)).toBe(2);
    expect(clampInt(5, 0, 3)).toBe(3);
    expect(minInt(3, -2)).toBe(-2);
    expect(maxInt(3, -2)).toBe(3);
    expect(absInt(-9)).toBe(9);
  });

  it('divides with truncation and floor semantics', () => {
    expect(divTrunc(7, 2)).toBe(3);
    expect(divTrunc(-7, 2)).toBe(-3);
    expect(divTrunc(7, -2)).toBe(-3);
    expect(divFloor(7, 2)).toBe(3);
    expect(divFloor(-7, 2)).toBe(-4);
    expect(divFloor(7, -2)).toBe(-4);
    expect(divFloor(-7, -2)).toBe(3);
    expect(divTrunc(0, 5)).toBe(0);
    expect(divFloor(0, 5)).toBe(0);
    expect(divTrunc(10, 0)).toBe(FX_MAX);
    expect(divFloor(-10, 0)).toBe(FX_MIN);
    expect(divTrunc(2 ** 53 + 2, 3)).toBe(Math.trunc(Number((2n ** 53n + 2n) / 3n)));
    expect(divFloor(-(2 ** 53 + 2), 3)).toBe(Number(-(2n ** 53n + 2n) / 3n) - 1);
  });
});

describe('distance & radius', () => {
  it('computes the playfield diagonal squared as an exact safe integer', () => {
    expect(fxDistSq(PLAYFIELD_W_FX, PLAYFIELD_H_FX)).toBe(13_271_040_000);
    expect(fxDistSq(PLAYFIELD_W_FX, PLAYFIELD_H_FX)).toBe(PLAYFIELD_W_FX ** 2 + PLAYFIELD_H_FX ** 2);
    expect(Number.isSafeInteger(fxDistSq(PLAYFIELD_W_FX, PLAYFIELD_H_FX))).toBe(true);
    expect(fxDistSq(-3, 4)).toBe(25);
  });

  it('tests radius membership inclusively', () => {
    expect(fxWithinRadius(0, 0, 3, 4, 5)).toBe(true);
    expect(fxWithinRadius(0, 0, 3, 4, 4)).toBe(false);
    expect(fxWithinRadius(1000, 1000, 1000 + 512, 1000, 512)).toBe(true);
    expect(fxWithinRadius(1000, 1000, 1000 + 513, 1000, 512)).toBe(false);
    expect(fxWithinRadius(PLAYFIELD_W_FX, PLAYFIELD_H_FX, 0, 0, 115_200)).toBe(true);
  });

  it('intSqrt returns floor(sqrt(n)) via pure integer Newton', () => {
    for (let n = 0; n < 5000; n++) expect(intSqrt(n)).toBe(Math.floor(Math.sqrt(n)));
    const rand = makeLcg(1234);
    for (let i = 0; i < 2000; i++) {
      const n = Math.floor((rand() * rand()) / 2 ** 12);
      expect(intSqrt(n)).toBe(Math.floor(Math.sqrt(n)));
    }
    for (const n of [115_200 ** 2, 2 ** 40, 2 ** 44, 2 ** 50, 2 ** 52, 13_271_040_000]) {
      expect(intSqrt(n)).toBe(Math.floor(Math.sqrt(n)));
    }
    expect(intSqrt(0)).toBe(0);
    expect(intSqrt(-4)).toBe(0);
    expect(intSqrt(15)).toBe(3);
    expect(intSqrt(16)).toBe(4);
    expect(fxHypot(PLAYFIELD_W_FX, PLAYFIELD_H_FX)).toBe(115_200);
    expect(fxHypot(2 ** 28, 0)).toBe(2 ** 28);
    expect(fxHypot(-(2 ** 29) * 3, (2 ** 29) * 4)).toBe(5 * 2 ** 29);
    expect(fxHypot(0, 0)).toBe(0);
  });
});

describe('fxSegmentHitsCircle (swept collision)', () => {
  const r = 512; // 2 px core hitbox

  it('catches a fast dash that passes right through a bullet', () => {
    // 78 px in one tick: both endpoints miss the bullet by a wide margin, the sweep does not.
    expect(fxWithinRadius(0, 0, 10_000, 300, r)).toBe(false);
    expect(fxWithinRadius(20_000, 0, 10_000, 300, r)).toBe(false);
    expect(fxSegmentHitsCircle(0, 0, 20_000, 0, 10_000, 300, r)).toBe(true);
    expect(fxSegmentHitsCircle(20_000, 0, 0, 0, 10_000, 300, r)).toBe(true);
  });

  it('misses when the bullet is off the swept corridor', () => {
    expect(fxSegmentHitsCircle(0, 0, 20_000, 0, 10_000, 513, r)).toBe(false);
    expect(fxSegmentHitsCircle(0, 0, 20_000, 0, 10_000, -513, r)).toBe(false);
    expect(fxSegmentHitsCircle(0, 0, 20_000, 0, 30_000, 0, r)).toBe(false);
    // Bullet beyond the end of the dash but still within radius of the endpoint counts as a hit.
    expect(fxSegmentHitsCircle(0, 0, 20_000, 0, 20_400, 0, r)).toBe(true);
    expect(fxSegmentHitsCircle(0, 0, 20_000, 0, 20_513, 0, r)).toBe(false);
  });

  it('clamps the projection to segment endpoints', () => {
    // Behind the start point: only endpoint distance matters.
    expect(fxSegmentHitsCircle(1000, 0, 5000, 0, 600, 0, r)).toBe(true);
    expect(fxSegmentHitsCircle(1000, 0, 5000, 0, 400, 0, r)).toBe(false);
    // Directly beside the start point (projection lands exactly on A).
    expect(fxSegmentHitsCircle(1000, 0, 5000, 0, 1000, 512, r)).toBe(true);
    expect(fxSegmentHitsCircle(1000, 0, 5000, 0, 1000, 513, r)).toBe(false);
    // Beside and behind the start: closest approach is the endpoint, not the infinite line.
    expect(fxSegmentHitsCircle(1000, 0, 5000, 0, 900, 500, r)).toBe(true);
    expect(fxSegmentHitsCircle(1000, 0, 5000, 0, 900, 512, r)).toBe(false);
    // Interior perpendicular pass: distance from the line decides.
    expect(fxSegmentHitsCircle(1000, 0, 5000, 0, 3000, 500, r)).toBe(true);
    expect(fxSegmentHitsCircle(1000, 0, 5000, 0, 3000, 513, r)).toBe(false);
  });

  it('degenerates to a point-in-circle test for zero-length segments', () => {
    expect(fxSegmentHitsCircle(1000, 1000, 1000, 1000, 1512, 1000, r)).toBe(true);
    expect(fxSegmentHitsCircle(1000, 1000, 1000, 1000, 1513, 1000, r)).toBe(false);
  });

  it('stays overflow-free at playfield extremes (BigInt cross-terms)', () => {
    expect(fxSegmentHitsCircle(0, 0, PLAYFIELD_W_FX, PLAYFIELD_H_FX, 34_560, 46_180, r)).toBe(true);
    expect(fxSegmentHitsCircle(0, 0, PLAYFIELD_W_FX, PLAYFIELD_H_FX, 0, PLAYFIELD_H_FX, r)).toBe(false);
    expect(fxSegmentHitsCircle(0, 0, PLAYFIELD_W_FX, 0, PLAYFIELD_W_FX / 2, PLAYFIELD_H_FX, r)).toBe(false);
    expect(fxSegmentHitsCircle(FX_MAX, 0, FX_MIN, 0, 0, 0, r)).toBe(true);
    expect(fxSegmentHitsCircle(FX_MAX, 513, FX_MIN, 513, 0, 0, r)).toBe(false);
  });

  it('agrees with a float oracle across randomized sweeps', () => {
    const rand = makeLcg(2024);
    for (let i = 0; i < 3000; i++) {
      const ax = Math.trunc(rand() / 8) - 2 ** 21;
      const ay = Math.trunc(rand() / 8) - 2 ** 21;
      const bx = ax + Math.trunc(rand() / 512) - 2 ** 15;
      const by = ay + Math.trunc(rand() / 512) - 2 ** 15;
      const cx = Math.trunc(rand() / 8) - 2 ** 21;
      const cy = Math.trunc(rand() / 8) - 2 ** 21;
      const rad = 1 + Math.trunc(rand() / 2 ** 16);
      expect(fxSegmentHitsCircle(ax, ay, bx, by, cx, cy, rad)).toBe(refSegmentHits(ax, ay, bx, by, cx, cy, rad));
    }
  });
});

describe('fxAimVelocity (exact normalized vectors)', () => {
  const speed = 768;

  it('returns cardinals, the degenerate default and symmetric results', () => {
    expect(fxAimVelocity(1000, 0, speed)).toEqual({ vx: speed, vy: 0 });
    expect(fxAimVelocity(0, -1000, speed)).toEqual({ vx: 0, vy: -speed });
    expect(fxAimVelocity(0, 0, speed)).toEqual({ vx: 0, vy: speed });
    expect(fxAimVelocity(256, 256, speed)).toEqual({ vx: 543, vy: 543 });
    const p = fxAimVelocity(1234, -987, speed);
    const m = fxAimVelocity(-1234, 987, speed);
    expect(m.vx).toBe(-p.vx);
    expect(m.vy).toBe(-p.vy);
  });

  it('matches a float reference within 1 Fx unit for playfield-scale vectors', () => {
    const rand = makeLcg(555);
    for (let i = 0; i < 3000; i++) {
      const dx = Math.trunc(rand() / 8192) - 262_144;
      const dy = Math.trunc(rand() / 8192) - 262_144;
      const len = Math.hypot(dx, dy);
      const v = fxAimVelocity(dx, dy, speed);
      expect(Math.abs(v.vx - (dx * speed) / len)).toBeLessThanOrEqual(1);
      expect(Math.abs(v.vy - (dy * speed) / len)).toBeLessThanOrEqual(1);
      const mag = Math.hypot(v.vx, v.vy);
      // len is floored, so the scaled vector may overshoot the true length by a fraction of a unit.
      expect(mag).toBeLessThanOrEqual(speed + 1);
      expect(mag).toBeGreaterThan(speed - 2);
      expect(v.vx).toBe(divTrunc(dx * speed, intSqrt(dx * dx + dy * dy)));
      expect(v.vy).toBe(divTrunc(dy * speed, intSqrt(dx * dx + dy * dy)));
    }
  });

  it('round-trips with the angle LUT within one bin', () => {
    for (let a = 0; a < 1024; a++) {
      const v = fxAimVelocity(fxCos(a), fxSin(a), speed);
      expect(circularAngleDiff(fxAtan2(v.vy, v.vx), a)).toBeLessThanOrEqual(1);
    }
  });

  it('fxAimVelocityInto matches fxAimVelocity bit-for-bit without aliasing distinct out objects', () => {
    const outA = { vx: -1, vy: -1 };
    const outB = { vx: -1, vy: -1 };
    const cases: readonly (readonly [number, number, number])[] = [
      [0, 0, speed],
      [1000, 0, speed],
      [0, -1000, speed],
      [256, 256, speed],
      [1234, -987, 2304],
      [-69_120, 92_160, 6400],
    ];
    for (const [dx, dy, spd] of cases) {
      const ref = fxAimVelocity(dx, dy, spd);
      const ret = fxAimVelocityInto(dx, dy, spd, outA);
      expect(ret).toBe(outA);
      expect(outA).toEqual(ref);
      fxAimVelocityInto(-dx, -dy, spd, outB);
      expect(outA).toEqual(ref);
      expect(outB).toEqual(fxAimVelocity(-dx, -dy, spd));
    }
  });
});

describe('SIN_LUT / COS_LUT / fxAtan2', () => {
  it('is built from a 257-entry quarter table expanded by integer symmetry', () => {
    expect(SIN_QUARTER_LUT.length).toBe(257);
    expect(ATAN_OCTANT_LUT.length).toBe(257);
    expect(SIN_LUT.length).toBe(1024);
    expect(COS_LUT.length).toBe(1024);
    expect(SIN_LUT[0] as number).toBe(0);
    expect(SIN_LUT[256] as number).toBe(256);
    expect(SIN_LUT[512] as number).toBe(0);
    expect(SIN_LUT[768] as number).toBe(-256);
    expect(COS_LUT[0] as number).toBe(256);
    expect(COS_LUT[256] as number).toBe(0);
    expect(COS_LUT[512] as number).toBe(-256);
    expect(COS_LUT[768] as number).toBe(0);
    expect(ATAN_OCTANT_LUT[0] as number).toBe(0);
    expect(ATAN_OCTANT_LUT[256] as number).toBe(128);
  });

  it('matches round(256 * sin/cos(a * 2pi / 1024)) exactly in every bin', () => {
    for (let a = 0; a < 1024; a++) {
      const theta = (a * TAU) / 1024;
      const sin = SIN_LUT[a] as number;
      const cos = COS_LUT[a] as number;
      expect(sin).toBe(Math.round(256 * Math.sin(theta)) || 0);
      expect(cos).toBe(Math.round(256 * Math.cos(theta)) || 0);
      expect(fxSin(a)).toBe(sin);
      expect(fxCos(a)).toBe(cos);
      expect(sin + (SIN_LUT[(a + 512) & 1023] as number)).toBe(0);
      expect(cos).toBe(SIN_LUT[(a + 256) & 1023] as number);
      expect(sin ** 2 + cos ** 2).toBeGreaterThanOrEqual(255 ** 2);
      expect(sin ** 2 + cos ** 2).toBeLessThanOrEqual(257 ** 2);
    }
    // Negative and out-of-period angles wrap.
    expect(fxSin(-1)).toBe(SIN_LUT[1023] as number);
    expect(fxSin(1024)).toBe(0);
    expect(fxCos(-256)).toBe(COS_LUT[768] as number);
    expect(fxCos(2048)).toBe(256);
  });

  it('matches round(atan(i / 256) * 1024 / 2pi) exactly in the octant table', () => {
    for (let i = 0; i <= 256; i++) {
      expect(ATAN_OCTANT_LUT[i] as number).toBe(Math.round(Math.atan(i / 256) * ANGLE_UNITS_PER_RAD));
    }
  });

  it('inverts the LUT across all 1024 angle bins (within one bin)', () => {
    let exact = 0;
    for (let a = 0; a < 1024; a++) {
      const back = fxAtan2(SIN_LUT[a] as number, COS_LUT[a] as number);
      expect(back).toBeGreaterThanOrEqual(0);
      expect(back).toBeLessThan(1024);
      expect(Number.isInteger(back)).toBe(true);
      expect(circularAngleDiff(back, a)).toBeLessThanOrEqual(1);
      if (back === a) exact++;
    }
    expect(exact).toBeGreaterThan(1000);
    for (const a of [ANGLE_RIGHT, 64, 128, 192, ANGLE_DOWN, 320, 384, 448, ANGLE_LEFT, 576, 640, 704, ANGLE_UP, 896, 960]) {
      expect(fxAtan2(SIN_LUT[a] as number, COS_LUT[a] as number)).toBe(a);
    }
  });

  it('respects quadrant conventions (y-down: +Y is ANGLE_DOWN)', () => {
    expect(fxAtan2(0, 0)).toBe(0);
    expect(fxAtan2(0, 1000)).toBe(ANGLE_RIGHT);
    expect(fxAtan2(1000, 0)).toBe(ANGLE_DOWN);
    expect(fxAtan2(0, -1000)).toBe(ANGLE_LEFT);
    expect(fxAtan2(-1000, 0)).toBe(ANGLE_UP);
    expect(fxAtan2(1000, 1000)).toBe(128);
    expect(fxAtan2(1000, -1000)).toBe(384);
    expect(fxAtan2(-1000, -1000)).toBe(640);
    expect(fxAtan2(-1000, 1000)).toBe(896);
    expect(fxAtan2(1, 0)).toBe(ANGLE_DOWN);
    expect(fxAtan2(-1, 0)).toBe(ANGLE_UP);
    expect(fxAtan2(0, -1)).toBe(ANGLE_LEFT);
  });

  it('agrees with float atan2 within one bin across a dense grid', () => {
    const coords = [0, 1, 2, 3, 5, 8, 13, 21, 34, 55, 89, 144, 233, 377, 610, 987, 1597, 4096, 16384, 65536];
    for (const dx of coords) {
      for (const dy of coords) {
        for (const sx of [1, -1]) {
          for (const sy of [1, -1]) {
            if (dx === 0 && dy === 0) continue;
            const x = dx * sx;
            const y = dy * sy;
            const ref = ((Math.atan2(y, x) * ANGLE_UNITS_PER_RAD) % 1024 + 1024) % 1024;
            expect(circularAngleDiff(fxAtan2(y, x), ref)).toBeLessThanOrEqual(1);
          }
        }
      }
    }
  });
});

describe('DIR8 direction tables', () => {
  it('yields ±256 cardinals, ±181 diagonals and neutral 0', () => {
    expect(DIR8_X.length).toBe(16);
    expect(DIR8_Y.length).toBe(16);
    expect([DIR8_X[0] as number, DIR8_Y[0] as number]).toEqual([0, 0]);
    expect([DIR8_X[DIR_RIGHT] as number, DIR8_Y[DIR_RIGHT] as number]).toEqual([256, 0]);
    expect([DIR8_X[DIR_LEFT] as number, DIR8_Y[DIR_LEFT] as number]).toEqual([-256, 0]);
    expect([DIR8_X[DIR_DOWN] as number, DIR8_Y[DIR_DOWN] as number]).toEqual([0, 256]);
    expect([DIR8_X[DIR_UP] as number, DIR8_Y[DIR_UP] as number]).toEqual([0, -256]);
    for (const [mx, my] of [
      [DIR_RIGHT, DIR_DOWN],
      [DIR_LEFT, DIR_DOWN],
      [DIR_LEFT, DIR_UP],
      [DIR_RIGHT, DIR_UP],
    ] as const) {
      expect(Math.abs(DIR8_X[mx | my] as number)).toBe(FX_INV_SQRT2);
      expect(Math.abs(DIR8_Y[mx | my] as number)).toBe(FX_INV_SQRT2);
    }
    expect([DIR8_X[DIR_RIGHT | DIR_DOWN] as number, DIR8_Y[DIR_RIGHT | DIR_DOWN] as number]).toEqual([181, 181]);
    expect([DIR8_X[DIR_LEFT | DIR_UP] as number, DIR8_Y[DIR_LEFT | DIR_UP] as number]).toEqual([-181, -181]);
  });

  it('cancels simultaneous opposite cardinal inputs (SOCD neutral)', () => {
    expect([DIR8_X[DIR_LEFT | DIR_RIGHT] as number, DIR8_Y[DIR_LEFT | DIR_RIGHT] as number]).toEqual([0, 0]);
    expect([DIR8_X[DIR_UP | DIR_DOWN] as number, DIR8_Y[DIR_UP | DIR_DOWN] as number]).toEqual([0, 0]);
    expect([DIR8_X[DIR_UP | DIR_DOWN | DIR_LEFT | DIR_RIGHT] as number, DIR8_Y[DIR_UP | DIR_DOWN | DIR_LEFT | DIR_RIGHT] as number]).toEqual([0, 0]);
    // One axis neutralised still yields a clean cardinal on the other axis.
    expect([DIR8_X[DIR_LEFT | DIR_RIGHT | DIR_UP] as number, DIR8_Y[DIR_LEFT | DIR_RIGHT | DIR_UP] as number]).toEqual([0, -256]);
    expect([DIR8_X[DIR_UP | DIR_DOWN | DIR_RIGHT] as number, DIR8_Y[DIR_UP | DIR_DOWN | DIR_RIGHT] as number]).toEqual([256, 0]);
    for (let m = 0; m < 16; m++) {
      const ux = (m & DIR_RIGHT ? 1 : 0) - (m & DIR_LEFT ? 1 : 0);
      const uy = (m & DIR_DOWN ? 1 : 0) - (m & DIR_UP ? 1 : 0);
      const diag = ux !== 0 && uy !== 0;
      expect(DIR8_X[m] as number).toBe(ux * (diag ? FX_INV_SQRT2 : 256));
      expect(DIR8_Y[m] as number).toBe(uy * (diag ? FX_INV_SQRT2 : 256));
    }
  });
});

describe('isolated PRNG (Mulberry32 + SplitMix32)', () => {
  it('hash32 is deterministic, uint32 and order-sensitive', () => {
    expect(hash32(1, 2, 3)).toBe(hash32(1, 2, 3));
    expect(hash32(1, 2, 3)).not.toBe(hash32(3, 2, 1));
    expect(hash32(1, 2)).not.toBe(hash32(2, 1));
    expect(hash32(42, SIM_RNG_SALT)).not.toBe(hash32(42, LOOT_RNG_SALT));
    expect(hash32(0)).not.toBe(hash32(1));
    expect(hash32()).toBe(hash32());
    const rand = makeLcg(31337);
    const seen = new Set<number>();
    for (let i = 0; i < 5000; i++) {
      const h = hash32(rand(), rand(), rand());
      expect(Number.isInteger(h)).toBe(true);
      expect(h).toBeGreaterThanOrEqual(0);
      expect(h).toBeLessThan(UINT32_RANGE);
      seen.add(h);
    }
    expect(seen.size).toBeGreaterThan(4990);
  });

  it('replays identical uint32 streams for the same seed and salt', () => {
    const a = createRng(123_456, SIM_RNG_SALT);
    const b = createRng(123_456, SIM_RNG_SALT);
    const seqA: number[] = [];
    for (let i = 0; i < 64; i++) {
      const v = nextU32(a);
      expect(Number.isInteger(v)).toBe(true);
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(UINT32_RANGE);
      seqA.push(v);
    }
    for (let i = 0; i < 64; i++) expect(nextU32(b)).toBe(seqA[i] as number);
    expect(new Set(seqA).size).toBe(64);
  });

  it('keeps sim, loot and vfx streams independent of seed and salt', () => {
    const collect = (seed: number, salt: number): number[] => {
      const rng = createRng(seed, salt);
      return Array.from({ length: 16 }, () => nextU32(rng));
    };
    const sim = collect(7, SIM_RNG_SALT);
    const loot = collect(7, LOOT_RNG_SALT);
    const vfx = collect(7, VFX_RNG_SALT);
    const otherSeed = collect(8, SIM_RNG_SALT);
    expect(loot).not.toEqual(sim);
    expect(vfx).not.toEqual(sim);
    expect(vfx).not.toEqual(loot);
    expect(otherSeed).not.toEqual(sim);
    expect([SIM_RNG_SALT, LOOT_RNG_SALT, VFX_RNG_SALT]).toEqual([0x9e37_79b9, 0x85eb_ca6b, 0xc2b2_ae35]);
  });

  it('clones without coupling: the clone replays, the original is untouched', () => {
    const original = createRng(99, LOOT_RNG_SALT);
    for (let i = 0; i < 10; i++) nextU32(original);
    const snapshot = cloneRng(original);
    expect(snapshot).not.toBe(original);
    expect(snapshot.state).toBe(original.state);
    const fromSnapshot = Array.from({ length: 8 }, () => nextU32(snapshot));
    const fromOriginal = Array.from({ length: 8 }, () => nextU32(original));
    expect(fromOriginal).toEqual(fromSnapshot);
    expect(snapshot.state).toBe(original.state);
    for (let i = 0; i < 5; i++) nextU32(snapshot);
    expect(snapshot.state).not.toBe(original.state);
    expect(cloneRng(snapshot).state).toBe(snapshot.state);
  });

  it('nextInt is uniform in [0, maxExclusive) via rejection sampling', () => {
    const rng = createRng(2026, SIM_RNG_SALT);
    expect(nextInt(rng, 1)).toBe(0);
    expect(nextInt(rng, 0)).toBe(0);
    const counts = new Map<number, number>();
    const draws = 60_000;
    const buckets = 6;
    for (let i = 0; i < draws; i++) {
      const v = nextInt(rng, buckets);
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(buckets);
      expect(Number.isInteger(v)).toBe(true);
      counts.set(v, (counts.get(v) ?? 0) + 1);
    }
    const expected = draws / buckets;
    for (let k = 0; k < buckets; k++) {
      const c = counts.get(k) ?? 0;
      expect(Math.abs(c - expected)).toBeLessThan(expected * 0.05);
    }
    // A modulus that divides 2^32 exactly never rejects, and 3 (which leaves a 2^32 % 3 tail) stays in range.
    for (const m of [2, 1024, 2048, 3, 7, 1000]) {
      for (let i = 0; i < 2000; i++) {
        const v = nextInt(rng, m);
        expect(v).toBeGreaterThanOrEqual(0);
        expect(v).toBeLessThan(m);
      }
    }
  });

  it('nextRange is inclusive and nextAngle covers all 1024 bins', () => {
    const rng = createRng(4096, VFX_RNG_SALT);
    for (let i = 0; i < 2000; i++) {
      const v = nextRange(rng, -3, 3);
      expect(v).toBeGreaterThanOrEqual(-3);
      expect(v).toBeLessThanOrEqual(3);
    }
    expect(nextRange(rng, 5, 5)).toBe(5);
    const bins = new Set<number>();
    for (let i = 0; i < 40_000; i++) {
      const a = nextAngle(rng);
      expect(a).toBeGreaterThanOrEqual(0);
      expect(a).toBeLessThan(1024);
      expect(Number.isInteger(a)).toBe(true);
      bins.add(a);
    }
    expect(bins.size).toBe(1024);
  });
});

describe('degenerate inputs', () => {
  it('intSqrt returns 0 for NaN and both infinities instead of spinning', () => {
    for (const n of [NaN, Infinity, -Infinity, -1, 0]) expect(intSqrt(n), String(n)).toBe(0);
    expect(intSqrt(Number.MAX_SAFE_INTEGER)).toBe(94_906_265);
  });

  it('nextInt clamps a bound past the uint32 range and never spins or draws on a degenerate one', () => {
    const full = createRng(5, SIM_RNG_SALT);
    const past = createRng(5, SIM_RNG_SALT);
    const endless = createRng(5, SIM_RNG_SALT);
    for (let i = 0; i < 50; i++) {
      const v = nextInt(full, UINT32_RANGE);
      expect(nextInt(past, UINT32_RANGE * 4)).toBe(v);
      expect(nextInt(endless, Infinity)).toBe(v);
    }
    const before = cloneRng(full);
    for (const bound of [NaN, 1, 0, -3, -Infinity]) expect(nextInt(full, bound), String(bound)).toBe(0);
    expect(full).toEqual(before);
  });

  it('a negative radius covers nothing, a zero radius only its own point', () => {
    expect(fxWithinRadius(0, 0, 0, 0, -1)).toBe(false);
    expect(fxWithinRadius(0, 0, 100, 0, -256)).toBe(false);
    expect(fxWithinRadius(0, 0, 0, 0, 0)).toBe(true);
    expect(fxSegmentHitsCircle(-512, 0, 512, 0, 0, 0, -1)).toBe(false);
    expect(fxSegmentHitsCircle(0, 0, 0, 0, 0, 0, -256)).toBe(false);
    expect(fxSegmentHitsCircle(-512, 0, 512, 0, 0, 0, 0)).toBe(true);
  });
});
