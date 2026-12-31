/**
 * Pure Q24.8 fixed-point math (1 px = 256 units). Deterministic integer-only
 * primitives for the simulation core: no floating trig, no sqrt, no NaN paths.
 */
import { BPS_ONE, FX_HALF, FX_SCALE } from '../constants';

export type Fx = number;
/** Unsigned turn angle in 1/1024 units: 0 = +X, 256 = +Y (down), 512 = -X, 768 = -Y (up). */
export type Angle1024 = number;

export const FX_MIN = -2_147_483_648;
export const FX_MAX = 2_147_483_647;
/** round(256 / sqrt(2)) — diagonal unit-vector component. */
export const FX_INV_SQRT2 = 181;

export const ANGLE_RIGHT = 0;
export const ANGLE_DOWN = 256;
export const ANGLE_LEFT = 512;
export const ANGLE_UP = 768;

const ANGLE_PERIOD = 1024;
const ANGLE_QUARTER = 256;
const FX_MIN_BIG = BigInt(FX_MIN);
const FX_MAX_BIG = BigInt(FX_MAX);
const FX_SCALE_BIG = BigInt(FX_SCALE);
const BPS_ONE_BIG = BigInt(BPS_ONE);
/** Above this magnitude `value * bps` falls back to BigInt (2^52). */
const SCALE_BPS_FAST_LIMIT = 4_503_599_627_370_496;
const UINT32_RANGE = 0x1_0000_0000;

/** Unchecked array read for an index the caller has already bounded. */
export function at<T>(arr: readonly T[], index: number): T {
  return arr[index] as T;
}

export function fxFromInt(n: number): Fx {
  return n * FX_SCALE;
}

export function fxToIntFloor(x: number): number {
  return Math.floor(x / FX_SCALE);
}

/** Rounds half away from zero (symmetric). */
export function fxToIntRound(x: number): number {
  return x >= 0 ? fxToIntFloor(x + FX_HALF) : 0 - fxToIntFloor(-x + FX_HALF);
}

export function fxToFloat(x: number): number {
  return x / FX_SCALE;
}

export function fxSaturate(x: number): number {
  return x === 0 ? 0 : x < FX_MIN ? FX_MIN : x > FX_MAX ? FX_MAX : x;
}

function fxSaturateBig(x: bigint): number {
  if (x > FX_MAX_BIG) return FX_MAX;
  if (x < FX_MIN_BIG) return FX_MIN;
  return Number(x);
}

export function fxAdd(a: number, b: number): number {
  return fxSaturate(a + b);
}

export function fxSub(a: number, b: number): number {
  return fxSaturate(a - b);
}

export function fxAbs(a: number): number {
  return a < 0 ? -a : a;
}

export function fxClamp(x: number, lo: number, hi: number): number {
  return x < lo ? lo : x > hi ? hi : x;
}

export function clampInt(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

export function minInt(a: number, b: number): number {
  return a < b ? a : b;
}

export function maxInt(a: number, b: number): number {
  return a > b ? a : b;
}

export function absInt(a: number): number {
  return a < 0 ? -a : a;
}

/** Index (0..31) of the lowest set bit of a non-zero 32-bit word. */
export function lowestSetBit(word: number): number {
  return 31 - Math.clz32(word & -word);
}

/** Truncated integer division (toward zero). `divTrunc(a, 0)` saturates by sign of `a`. */
export function divTrunc(a: number, b: number): number {
  if (b === 0) return a >= 0 ? FX_MAX : FX_MIN;
  if (Number.isSafeInteger(a) && Number.isSafeInteger(b)) return Math.trunc(a / b) || 0;
  return Number(BigInt(a) / BigInt(b));
}

/** Floored integer division (toward -infinity). `divFloor(a, 0)` saturates by sign of `a`. */
export function divFloor(a: number, b: number): number {
  if (b === 0) return a >= 0 ? FX_MAX : FX_MIN;
  if (Number.isSafeInteger(a) && Number.isSafeInteger(b)) return Math.floor(a / b) || 0;
  const q = BigInt(a) / BigInt(b);
  const r = BigInt(a) % BigInt(b);
  return Number(r !== 0n && (r < 0n) !== (b < 0n) ? q - 1n : q);
}

/** Saturated Q24.8 multiply with symmetric truncation toward zero. */
export function fxMul(a: number, b: number): number {
  const p = a * b;
  if (Number.isSafeInteger(p)) return fxSaturate(Math.trunc(p / FX_SCALE));
  return fxSaturateBig((BigInt(a) * BigInt(b)) / FX_SCALE_BIG);
}

/** Saturated Q24.8 divide with symmetric truncation toward zero. `fxDiv(a, 0)` saturates by sign of `a`. */
export function fxDiv(a: number, b: number): number {
  if (b === 0) return a >= 0 ? FX_MAX : FX_MIN;
  const n = a * FX_SCALE;
  if (Number.isSafeInteger(n) && Number.isSafeInteger(b)) return fxSaturate(Math.trunc(n / b));
  return fxSaturateBig((BigInt(a) * FX_SCALE_BIG) / BigInt(b));
}

/** Exact `trunc((value * bps) / 10_000)` — never overflows on gauge-scale integers. */
export function scaleBps(value: number, bps: number): number {
  const p = value * bps;
  if (Math.abs(p) <= SCALE_BPS_FAST_LIMIT) return Math.trunc(p / BPS_ONE) || 0;
  return Number((BigInt(value) * BigInt(bps)) / BPS_ONE_BIG);
}

export function fxDistSq(dx: number, dy: number): number {
  return dx * dx + dy * dy;
}

export function fxWithinRadius(x1: number, y1: number, x2: number, y2: number, rFx: number): boolean {
  // A negative radius covers nothing (squaring would turn it positive).
  return rFx >= 0 && fxDistSq(x2 - x1, y2 - y1) <= rFx * rFx;
}

/** Integer Newton iteration; returns floor(sqrt(n)) (0 for n <= 0, NaN and infinities, which would never converge). */
export function intSqrt(n: number): number {
  if (!(n > 0) || !Number.isFinite(n)) return 0;
  // Smallest power of two >= sqrt(n): 2^ceil(bits/2) keeps the iteration monotone from above.
  let x = n < UINT32_RANGE ? 1 << Math.ceil((32 - Math.clz32(n)) / 2) : 1 << 27;
  while (x * x < n) x *= 2;
  for (;;) {
    const y = Math.trunc((x + Math.trunc(n / x)) / 2);
    if (y >= x) return x;
    x = y;
  }
}

export function fxHypot(dx: number, dy: number): Fx {
  return intSqrt(fxDistSq(dx, dy));
}

/** Exact swept segment (A->B) vs circle (C, r) test (false for a negative r). BigInt keeps every cross-term overflow-free. */
export function fxSegmentHitsCircle(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  cx: number,
  cy: number,
  rFx: number,
): boolean {
  if (rFx < 0) return false;
  // Fast integer AABB reject before BigInt cross-terms (exact whenever |c| + r <= 2^52).
  const r = rFx;
  const minX = ax < bx ? ax : bx;
  const maxX = ax > bx ? ax : bx;
  const minY = ay < by ? ay : by;
  const maxY = ay > by ? ay : by;
  if (
    Math.abs(cx) + r <= SCALE_BPS_FAST_LIMIT &&
    Math.abs(cy) + r <= SCALE_BPS_FAST_LIMIT &&
    (cx + r < minX || cx - r > maxX || cy + r < minY || cy - r > maxY)
  ) {
    return false;
  }
  const dx = BigInt(bx) - BigInt(ax);
  const dy = BigInt(by) - BigInt(ay);
  const fx = BigInt(cx) - BigInt(ax);
  const fy = BigInt(cy) - BigInt(ay);
  const r2 = BigInt(rFx) * BigInt(rFx);
  const l2 = dx * dx + dy * dy;
  if (l2 === 0n) return fx * fx + fy * fy <= r2;
  const fd = fx * dx + fy * dy;
  if (fd <= 0n) return fx * fx + fy * fy <= r2;
  if (fd >= l2) {
    const gx = BigInt(cx) - BigInt(bx);
    const gy = BigInt(cy) - BigInt(by);
    return gx * gx + gy * gy <= r2;
  }
  // Interior projection: |f|^2 - fd^2 / l2 <= r^2  <=>  |f|^2 * l2 - fd^2 <= r^2 * l2
  const f2 = fx * fx + fy * fy;
  return f2 * l2 - fd * fd <= r2 * l2;
}

export interface FxVec2 {
  vx: Fx;
  vy: Fx;
}

/** Zero-alloc variant of `fxAimVelocity`: writes exact normalized `(vx, vy)` into `out` and returns `out`. */
export function fxAimVelocityInto(dx: number, dy: number, speedFx: number, out: FxVec2): FxVec2 {
  if (dx === 0 && dy === 0) {
    out.vx = 0;
    out.vy = speedFx;
    return out;
  }
  const len = intSqrt(fxDistSq(dx, dy));
  out.vx = divTrunc(dx * speedFx, len);
  out.vy = divTrunc(dy * speedFx, len);
  return out;
}

/** Exact normalized velocity `(dx * speedFx) / intSqrt(dx^2 + dy^2)` (truncated toward zero). */
export function fxAimVelocity(dx: number, dy: number, speedFx: number): { vx: Fx; vy: Fx } {
  if (dx === 0 && dy === 0) return { vx: 0, vy: speedFx };
  const len = intSqrt(fxDistSq(dx, dy));
  return { vx: divTrunc(dx * speedFx, len), vy: divTrunc(dy * speedFx, len) };
}

/** Symmetric fan angle offset in Angle1024 units for shot `i` of `count` across `[-spreadAng/2, +spreadAng/2]`. */
export function fanOffset(spreadAng: number, count: number, i: number): number {
  if (count <= 1) return 0;
  return divTrunc(spreadAng * (2 * i - (count - 1)), 2 * (count - 1));
}

// round(256 * sin(i * pi / 512)) for i in 0..256 — generates the full turn by integer symmetry.
export const SIN_QUARTER_LUT: Int16Array = Int16Array.of(
  0, 2, 3, 5, 6, 8, 9, 11, 13, 14, 16, 17, 19, 20, 22, 24,
  25, 27, 28, 30, 31, 33, 34, 36, 38, 39, 41, 42, 44, 45, 47, 48,
  50, 51, 53, 55, 56, 58, 59, 61, 62, 64, 65, 67, 68, 70, 71, 73,
  74, 76, 77, 79, 80, 82, 83, 85, 86, 88, 89, 91, 92, 94, 95, 97,
  98, 99, 101, 102, 104, 105, 107, 108, 109, 111, 112, 114, 115, 117, 118, 119,
  121, 122, 123, 125, 126, 128, 129, 130, 132, 133, 134, 136, 137, 138, 140, 141,
  142, 144, 145, 146, 147, 149, 150, 151, 152, 154, 155, 156, 157, 159, 160, 161,
  162, 164, 165, 166, 167, 168, 170, 171, 172, 173, 174, 175, 177, 178, 179, 180,
  181, 182, 183, 184, 185, 186, 188, 189, 190, 191, 192, 193, 194, 195, 196, 197,
  198, 199, 200, 201, 202, 203, 204, 205, 206, 207, 207, 208, 209, 210, 211, 212,
  213, 214, 215, 215, 216, 217, 218, 219, 220, 220, 221, 222, 223, 224, 224, 225,
  226, 227, 227, 228, 229, 229, 230, 231, 231, 232, 233, 233, 234, 235, 235, 236,
  237, 237, 238, 238, 239, 239, 240, 241, 241, 242, 242, 243, 243, 244, 244, 245,
  245, 245, 246, 246, 247, 247, 248, 248, 248, 249, 249, 249, 250, 250, 250, 251,
  251, 251, 252, 252, 252, 252, 253, 253, 253, 253, 254, 254, 254, 254, 254, 255,
  255, 255, 255, 255, 255, 255, 256, 256, 256, 256, 256, 256, 256, 256, 256, 256,
  256,
);

function expandSinLut(): Int16Array {
  const lut = new Int16Array(ANGLE_PERIOD);
  for (let a = 0; a <= ANGLE_QUARTER; a++) lut[a] = SIN_QUARTER_LUT[a] as number;
  for (let a = 257; a <= 512; a++) lut[a] = SIN_QUARTER_LUT[512 - a] as number;
  for (let a = 513; a <= 768; a++) lut[a] = -(SIN_QUARTER_LUT[a - 512] as number);
  for (let a = 769; a < ANGLE_PERIOD; a++) lut[a] = -(SIN_QUARTER_LUT[1024 - a] as number);
  return lut;
}

/** round(256 * sin(a * 2pi / 1024)) for every Angle1024 bin. */
export const SIN_LUT: Int16Array = expandSinLut();
/** round(256 * cos(a * 2pi / 1024)) for every Angle1024 bin. */
export const COS_LUT: Int16Array = Int16Array.from(
  { length: ANGLE_PERIOD },
  (_, a) => SIN_LUT[(a + ANGLE_QUARTER) & 1023] as number,
);

export function fxSin(a: number): number {
  return SIN_LUT[a & 1023] as number;
}

export function fxCos(a: number): number {
  return COS_LUT[a & 1023] as number;
}

// round(atan(i / 256) * 1024 / (2pi)) for i in 0..256 — the first octant (0..45deg = 0..128).
export const ATAN_OCTANT_LUT: Int16Array = Int16Array.of(
  0, 1, 1, 2, 3, 3, 4, 4, 5, 6, 6, 7, 8, 8, 9, 10,
  10, 11, 11, 12, 13, 13, 14, 15, 15, 16, 16, 17, 18, 18, 19, 20,
  20, 21, 22, 22, 23, 23, 24, 25, 25, 26, 27, 27, 28, 28, 29, 30,
  30, 31, 31, 32, 33, 33, 34, 34, 35, 36, 36, 37, 38, 38, 39, 39,
  40, 41, 41, 42, 42, 43, 44, 44, 45, 45, 46, 46, 47, 48, 48, 49,
  49, 50, 51, 51, 52, 52, 53, 53, 54, 55, 55, 56, 56, 57, 57, 58,
  58, 59, 60, 60, 61, 61, 62, 62, 63, 63, 64, 65, 65, 66, 66, 67,
  67, 68, 68, 69, 69, 70, 70, 71, 71, 72, 72, 73, 74, 74, 75, 75,
  76, 76, 77, 77, 78, 78, 79, 79, 80, 80, 81, 81, 82, 82, 83, 83,
  84, 84, 84, 85, 85, 86, 86, 87, 87, 88, 88, 89, 89, 90, 90, 91,
  91, 91, 92, 92, 93, 93, 94, 94, 95, 95, 96, 96, 96, 97, 97, 98,
  98, 99, 99, 99, 100, 100, 101, 101, 102, 102, 102, 103, 103, 104, 104, 104,
  105, 105, 106, 106, 106, 107, 107, 108, 108, 108, 109, 109, 110, 110, 110, 111,
  111, 112, 112, 112, 113, 113, 113, 114, 114, 115, 115, 115, 116, 116, 116, 117,
  117, 118, 118, 118, 119, 119, 119, 120, 120, 120, 121, 121, 121, 122, 122, 122,
  123, 123, 123, 124, 124, 124, 125, 125, 125, 126, 126, 126, 127, 127, 127, 128,
  128,
);

/** Integer atan2(dy, dx) in Angle1024 units (y-down): 0 = +X, 256 = +Y, 512 = -X, 768 = -Y. */
export function fxAtan2(dy: number, dx: number): Angle1024 {
  if (dx === 0 && dy === 0) return 0;
  const ax = absInt(dx);
  const ay = absInt(dy);
  // First-quadrant angle in [0, 256]: tan ratio of the smaller leg over the larger, rounded to 1/256.
  let oct: number;
  if (ax >= ay) oct = ATAN_OCTANT_LUT[divTrunc(ay * 256 + divTrunc(ax, 2), ax)] as number;
  else oct = ANGLE_QUARTER - (ATAN_OCTANT_LUT[divTrunc(ax * 256 + divTrunc(ay, 2), ay)] as number);
  if (dx >= 0) return dy >= 0 ? oct : (ANGLE_PERIOD - oct) & 1023;
  return dy >= 0 ? ANGLE_LEFT - oct : ANGLE_LEFT + oct;
}

// 4-bit direction masks; opposing bits cancel to neutral (SOCD).
export const DIR_UP = 1;
export const DIR_DOWN = 2;
export const DIR_LEFT = 4;
export const DIR_RIGHT = 8;

function buildDir8(axis: 'x' | 'y'): Int16Array {
  const lut = new Int16Array(16);
  for (let m = 0; m < 16; m++) {
    const ux = (m & DIR_RIGHT ? 1 : 0) - (m & DIR_LEFT ? 1 : 0);
    const uy = (m & DIR_DOWN ? 1 : 0) - (m & DIR_UP ? 1 : 0);
    const mag = ux !== 0 && uy !== 0 ? FX_INV_SQRT2 : 256;
    lut[m] = axis === 'x' ? ux * mag : uy * mag;
  }
  return lut;
}

/** X component (Q24.8) of a 16-entry direction mask: ±256 cardinals, ±181 diagonals, 0 neutral. */
export const DIR8_X: Int16Array = buildDir8('x');
/** Y component (Q24.8) of a 16-entry direction mask (y-down: DIR_DOWN is +Y). */
export const DIR8_Y: Int16Array = buildDir8('y');
