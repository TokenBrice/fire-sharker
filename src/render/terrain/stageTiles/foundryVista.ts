import { S3_RAIL_TRACK_CENTERS } from '../sector3Foundry';
import { ORIGIN_X, SEA_ZONE, SPECIAL_BASE } from './geometry';

// core_s3 palette codes. Keep the incandescent edge thin, inside the moulds.
const INK = 1, PIT = 14, IRON = 15, STEEL = 16, SLATE = 17, GLINT = 21;
const SOOT = 22, GRAPHITE = 23, PEWTER = 24, TIN = 25;
const UMBER = 28, BRONZE = 29, COPPER = 30, HOT = 32;
const CRUST = 36, SLAG = 37, EMBER = 38;
const CENTRE = S3_RAIL_TRACK_CENTERS[1];
const RAIL_PITCH = CENTRE - S3_RAIL_TRACK_CENTERS[0];

// A hard cast on the existing deck, including rail heads, sleepers and pipes.
// Leave the troughs animated by selecting the shadowed slag pattern.
const SHADE = new Uint8Array([
  0, INK, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13,
  INK, INK, PIT, IRON, IRON, STEEL, STEEL, SLATE,
  PIT, PIT, SOOT, GRAPHITE, PIT, IRON,
  INK, UMBER, UMBER, BRONZE, BRONZE, SOOT, UMBER, BRONZE,
  INK, CRUST, CRUST, SLAG, SLAG, PIT,
]);

function gantryShadow(row: Uint8Array, dy: number, slope: 1 | -1, trolley: number): void {
  if (Math.abs(dy) > 100) return;
  for (let i = 0; i < row.length; i++) {
    const x = i + ORIGIN_X;
    const y = dy - ((slope * (x - CENTRE)) >> 1);
    const edge = Math.abs(y);
    const u = (x + ((slope * y) >> 2)) & 63;
    // Twin girders, triangulated bracing, then the solid travelling hoist.
    const girder = edge >= 20 && edge <= 30;
    const brace = edge < 20 && (Math.abs(Math.abs(u - 32) - 16 - y * 0.7) <= 4 || u < 4);
    const hoist = edge <= 40 && Math.abs(x - trolley) <= 22;
    if (girder || brace || hoist) {
      const code = row[i]!;
      row[i] = code >= SPECIAL_BASE ? SPECIAL_BASE + SEA_ZONE.DEEP_SH : SHADE[code]!;
    }
  }
}

/** Recessed casting carousel. Coordinates relative to its spindle, +y north. */
function wheel(x: number, y: number): number {
  const r = Math.floor(Math.sqrt(x * x + y * y));
  const lit = y > x;
  const a = Math.max(Math.abs(x), Math.abs(y));
  const b = Math.min(Math.abs(x), Math.abs(y));
  // Fold to an eighth. Perpendicular distances to the nearest spoke (45°)
  // and the joint halfway between successive spokes (22.5°).
  const spoke = Math.min(b, (a - b) * Math.SQRT1_2);
  const joint = Math.min(spoke, Math.abs(0.38268 * a - 0.92388 * b));
  if (r >= 90) {
    if (r >= 97 || r === 90) return INK;
    if (r === 96 || r === 91) return lit === (r === 96) && joint >= 5 ? GLINT : PIT;
    if (joint < 1) return PIT;
    if (joint < 4 && (r === 94 || r === 93)) return IRON;
    return lit ? PEWTER : GRAPHITE;
  }
  if (r >= 64) {
    // Sixteen chamfered copper moulds, each with a channel of hot metal.
    const lip = Math.min(87 - r, r - 66, joint - 2);
    if (lip < 0) return r > 85 || r < 68 ? PIT : INK;
    if (lip < 1) return lit === (r > 76) ? COPPER : UMBER;
    if (lip < 3) return lit ? COPPER : BRONZE;
    if (lip < 5) return UMBER;
    if (lip < 6) return CRUST;
    if (lip < 7) return SLAG;
    return r <= 76 && joint > 10 ? HOT : EMBER;
  }
  if (r >= 29) {
    if (r === 63 || r === 59) return lit === (r === 63) ? TIN : PIT;
    if (r > 59) return lit ? PEWTER : GRAPHITE;
    const web = spoke - Math.max(0, r - 50, 36 - r) * 0.65;
    if (web > 8) {
      if (r >= 55) return lit ? INK : UMBER;
      if (r >= 52) return lit ? CRUST : SLAG;
      if (r >= 49) return CRUST;
      return r >= 42 && web > 12 ? PIT : INK;
    }
    if (web > 7) return INK;
    const bevel = spoke === b ? (a === Math.abs(x) ? y > 0 : x < 0) : lit;
    if (web > 6) return bevel ? TIN : IRON;
    if (web > 5) return bevel ? PEWTER : STEEL;
    if (spoke < 2 && r >= 36 && r <= 51) return bevel ? PIT : STEEL;
    if (r === 34 || r === 54) return STEEL;
    if (spoke < 2 && (r === 32 || r === 52)) return TIN;
    return SLATE;
  }
  const hub = Math.max(a, (a + b) * Math.SQRT1_2);
  if (hub >= 26) return INK;
  if (hub >= 24) return lit ? TIN : GRAPHITE;
  if (hub >= 18) return spoke < 2 && hub >= 20 && hub <= 22 ? PIT : PEWTER;
  if (hub >= 15) return IRON;
  if (hub >= 13) return lit ? COPPER : UMBER;
  return lit ? BRONZE : UMBER;
}

function castingWheel(row: Uint8Array, dy: number): void {
  const radius = 98;
  if (Math.abs(dy) >= radius) return;
  const tie = (dy & 7) < 2;
  const halfWidth = Math.floor(Math.sqrt(radius * radius - 1 - dy * dy));
  for (let dx = -halfWidth; dx <= halfWidth; dx++) {
    const i = CENTRE + dx - ORIGIN_X;
    const offset = dx - Math.round(dx / RAIL_PITCH) * RAIL_PITCH;
    // Keep the original rail heads on trestles above the pit. Their long
    // eastward shadows cut across the copper rim and open spokes below.
    const rail = Math.abs(offset);
    if (rail === 4) continue;
    if (rail <= 5) row[i] = tie ? PEWTER : PIT;
    else if (rail === 6) row[i] = tie ? TIN : STEEL;
    else if (rail === 7) row[i] = INK;
    else {
      const code = wheel(dx, dy);
      row[i] = offset > 7 && offset <= 13 ? SHADE[code]! : code;
    }
  }
}

/** The entry and elastic transit share a world-anchored 768 px yard. */
export function paintFoundryYard(row: Uint8Array, yardY: number, height: number, origin = 0): void {
  // Continuous campaigns enter with the accumulated scroll of S1 and S2.
  const localY = yardY - origin;
  if (localY < 0) return;
  const pass = Math.floor(localY / height);
  const y = localY % height;
  if (pass === 1) {
    gantryShadow(row, y - 112, 1, 93);
    castingWheel(row, y - 384);
    gantryShadow(row, y - 646, -1, 185);
  } else if (pass === 0 || pass % 2 === 1) {
    gantryShadow(row, y - 384, -1, 178);
  } else {
    gantryShadow(row, y - 384, 1, 84);
  }
}
