import { SEA_ZONE, SPECIAL_BASE } from '../geometry';

const CANAL = SPECIAL_BASE + SEA_ZONE.DARK;
const SHADE = SPECIAL_BASE + SEA_ZONE.DEEP_SH;
const RIPPLE = SPECIAL_BASE + SEA_ZONE.SHELF_SH;

// Distance inland from the lip. The west quay faces away from the key light.
const WEST = [1, 14, 15, 23, 24, 23, 16, 17] as const;
const EAST = [24, 23, 24, 23, 23, 23, 16, 17] as const;

// Building widths, south setbacks and roof heights along the canal. Stagger the
// lots on the two sides so the streets and lit facades don't march in pairs.
const BLOCKS = [
  [30, 6, 74], [21, 0, 59], [32, 14, 69], [26, 2, 81],
  [18, 7, 51], [32, 4, 66], [24, 23, 60], [28, 12, 79],
] as const;

function city(d: number, y: number, east: boolean): number {
  const lot = Math.floor(y / 96) & 7;
  const [width, start, height] = BLOCKS[lot]!;
  const v = y % 96 - start;
  const u = width - d;
  if (v < 0 || v >= height || u < 0) {
    if (v >= -7 && v < height - 7 && u >= (east ? 7 : -7)) return 1;
    return d === 10 && (y & 15) < 8 ? 16 : 14;
  }

  // Recessed windows beneath a projecting steel-blue roof. Keep the warm
  // limestone and cool blue lights in short rows well back from the water.
  if (u === 0 || v === 0) return 1;
  if (v < 21) {
    if (v % 5 === 0) return 16;
    if (u % 5 < 2 || v % 5 > 2) return 14;
    const lit = ((Math.floor(u / 5) * 7 + Math.floor(v / 5) * 3 + lot) & 7) < 4;
    return lit ? (lot & 1 ? 22 : 42) : 18;
  }
  if (v === height - 1 || u === 1) return u === 1 && !east ? 15 : 19;
  if (v === 21 || u === 2 || v === height - 2) return 14;
  if (u < 6 || v < 25 || v >= height - 5) return 17;
  if (u >= 10 && v >= 32 && v < 45) {
    if (v === 44 || (east && u === 10)) return 19;
    return v < 35 || u < 12 ? 14 : v % 3 === 0 ? 16 : 18;
  }
  return lot & 2 ? 18 : 16;
}

// Two partly open lock leaves. The ribbed faces sit below a steel catwalk.
function gate(d: number, y: number): number {
  const v = y - (d >> 1);
  if (v < -7 || v > 12) return 0;
  if (v < 0 || d >= 45) return SHADE;
  if (d >= 42 || v === 0) return 1;
  if (v === 12) return 24;
  if (v >= 9) return v === 9 ? 15 : 17;
  return d % 8 < 2 ? 18 : 14;
}

// Concrete caisson and recessed brass drive on each lock pier.
function hinge(u: number, v: number): number {
  if (v === -14 || u === 0) return 1;
  if (v < -10 || u === 1) return 14;
  if (v === 20 || u === 18) return 24;
  if (u < 5 || u > 14 || v < -6 || v > 15) return 17;
  if (u === 5 || u === 14 || v < -4 || v > 13) return 14;
  if ((v + 6) % 6 < 2) return 16;
  return u < 8 ? 35 : u < 11 ? 42 : 41;
}

function bank(row: Uint8Array, y: number, east: boolean): void {
  const blockY = y + (east ? 280 : 0);
  const lockY = y - 232;
  // Pair long piers at the lock. Single shorter berths alternate farther up.
  const pier = Math.max(0, Math.min(22, 57 - Math.abs(lockY)),
    Math.min(16, 31 - Math.abs(y - (east ? 436 : 86))),
    Math.min(26, 52 - Math.abs(y - (east ? 696 : 572))));
  const edge = (east ? 52 : 48) + pier;
  const rim = east ? EAST : WEST;
  const reach = edge + (lockY >= -7 && lockY <= 35 ? 48 : 12);
  const lot = Math.floor(blockY / 96) & 7;
  const facadeV = (blockY % 96) - BLOCKS[lot]![1];
  const reflectWindow = pier === 0 && facadeV >= 1 && facadeV < 20 && (facadeV % 4 === 1);
  for (let d = 0; d < reach; d++) {
    const inside = edge - 1 - d;
    let code: number;
    if (inside < 0) {
      const leaf = gate(-inside - 1, lockY);
      if (leaf) code = leaf;
      else if (reflectWindow && inside <= -3 && inside >= -10) {
        code = (lot & 1) === 0 ? 41 : 19;
      } else if (inside >= (east ? -3 : -8)) code = east ? RIPPLE : SHADE;
      else continue;
    } else if (inside <= 18 && lockY >= -14 && lockY <= 20) {
      code = hinge(inside, lockY);
    } else if (inside < rim.length) {
      code = (y & 15) === 0 && inside >= 2 ? 16 : rim[inside]!;
    } else if (d >= (east ? 39 : 35)) {
      code = (y & 15) === 0 || (d & 15) === 0 ? 16 : 23;
      if (inside < 12 && (y & 31) < 6) code = (y & 31) === 5 ? 24 : 14;
    } else {
      code = city(d, blockY, east);
    }
    row[east ? 271 - d : d] = code;
  }
}

export function paintC7(row: Uint8Array, y: number): void {
  // Finish the last timber planks, then turn the central divider into the
  // east bank as the second channel closes. The main channel stays animated.
  if (y < 8) {
    // Start the night weave in the same channels as the authored daylight sea.
    for (let x = 0; x < row.length; x++) {
      // Replace the last planks with stone in staggered blocks along the quay.
      if (row[x]! < SPECIAL_BASE && ((x >> 2) & 7) < y) row[x] = 23;
      if (row[x] === SPECIAL_BASE) row[x] = CANAL;
      else if (row[x]! >= SPECIAL_BASE && row[x] !== SHADE) row[x] = RIPPLE;
    }
    return;
  }
  if (y < 96) {
    const west = Math.min(48, 24 + Math.max(0, y - 24));
    const east = Math.min(220, 168 + Math.max(0, y - 32));
    const end = Math.min(272, 200 + y - 8);
    const slab = (y & 15) === 0 ? 16 : y < 12 ? 24 : 23;
    row.fill(slab, 0, west);
    row.fill(slab, east, end);
    for (let x = 16; x < end; x += 16) if (x < west || x > east) row[x] = 16;
    if (end < 272) row.fill(1, end - 2, end);
    row.fill(SHADE, end, end + 6);
    row.fill(CANAL, end + 6);
    row.fill(SHADE, west, west + 7);
    row.fill(RIPPLE, east - 3, east);
    row.fill(CANAL, west + 7, east - 3);
    if (y > 56) row.fill(SHADE, 214 - y, 102 + y);
    for (let i = 0; i < WEST.length; i++) {
      row[west - 1 - i] = WEST[i]!;
      row[east + i] = EAST[i]!;
    }
    row.fill(14, 0, Math.min(35, Math.max(0, y - 44)));
    row.fill(14, Math.max(233, 312 - y), end < 272 ? end - 2 : end);
    return;
  }
  const phase = (y - 96) % 768;
  // A darker, glint-free current runs between the two reflected banks.
  const bend = Math.abs((phase % 384) - 192) >> 2;
  row.fill(CANAL);
  row.fill(SHADE, 70 + bend, 150 + bend);
  bank(row, phase, false);
  bank(row, phase, true);
}
