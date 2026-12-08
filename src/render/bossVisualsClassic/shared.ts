/** Shared helper for Classic *Fire Shark* (1990) boss visual specs. */
export function makeChainBlastPoints(halfW: number, halfH: number): readonly (readonly [number, number])[] {
  const xs = [-0.82, -0.7, -0.58, -0.44, -0.32, -0.18, -0.06, 0.06, 0.18, 0.32, 0.44, 0.58, 0.7, 0.82];
  const ys = [-0.36, 0.44, -0.52, 0.38, -0.16, 0.46, -0.4, 0.34, -0.44, 0.46, -0.18, 0.42, -0.48, 0.32];
  return xs.map((fx, i) => [Math.round(fx * halfW), Math.round(ys[i]! * halfH)] as const);
}
