import { seaVariant } from '../geometry';

// Citadel Stronghold. One-based codes from assets/tiles/classic_s10/tileset.json.
// Cool iron in the flight lane. The bright firebrick is recessed behind two rows
// of bars so the trenches read as furnace light far below the flying plane.
const INK = 1, BLACK = 29, DECK = 30, PLATE = 31, STEEL = 32, RIM = 33;
const SOOT = 14, BRICK = 16, COPPER = 17, CLAY = 18, BRASS = 41, GOLD = 42;

function bridgeEdge(u: number, y: number, noise: number): number {
  const z = y % 192;
  // Riveted casements, their angled shoes and cast shadows. North is up.
  const h = Math.abs(z - 145);
  if (u >= 49 && h + u <= 88 && h <= 20) {
    if (u === 49 || h === 20 || h + u === 88) return INK;
    if (z > 145 && (h === 19 || h + u === 87)) return RIM;
    if (h + u >= 84 || h >= 16) return BLACK;
    return u === 56 && h === 9 ? RIM : STEEL;
  }
  if (u >= 53) {
    if (z < 128 && z >= 109 && z - u >= 49) return BLACK;
    if (u < 61 && ((y + u) % 96) < 15 && (y + u) % 4 === 0) return BRASS;
    return 0;
  }
  if (h <= 29) {
    if (h === 29 || u >= 51) return INK;
    if (h === 28 || u === 50) return z > 145 ? CLAY : SOOT;
    if (u >= 45 || h >= 22) {
      if (u >= 48 || h > 25) return BRICK;
      return (u % 9 === 0 || h === 25) ? BRICK : COPPER;
    }
    if (h === 21 || u === 44) return SOOT;
    if (h === 20 || u === 43) return z > 145 ? 38 : BLACK;
    if (u === 38 && h < 10) return h < 5 ? GOLD : BRASS;
    if (u < 34 && h <= 15) {
      if (u >= 32 || h >= 14) return INK;
      if (u >= 30 || h >= 12) return RIM;
      if (u < 4 || u > 26 || h > 9) return DECK;
      return z % 4 < 2 ? BLACK : STEEL;
    }
    return STEEL;
  }
  if (z < 116 && z + 18 >= 116) return INK;
  if (u < 14) {
    if (u === 13 || y % 8 === 0 || (u + ((y >> 3) & 1) * 7) % 16 === 3) return 15;
    return y % 8 === 7 ? COPPER : BRICK;
  }
  if (u < 33) {
    if (y % 24 < 4) return y % 24 === 3 ? BRICK : BLACK;
    if (y % 6 === 0 || u === 17 || u === 28) return SOOT;
    if (u <= 16 || u >= 30) return 15;
    if (u < 20 || u > 26) return 26;
    return u >= 22 && u <= 24 && (noise & 15) === 0 ? 43 : 27;
  }
  if (u === 34 || u === 46 || u === 51) return RIM;
  if (u === 45) return BRASS;
  if (u === 49 || u === 33 || u === 52 || y % 48 === 0) return INK;
  if (u >= 37 && u <= 41) return (y % 12 < 5 || u === 37) ? BLACK : STEEL;
  return PLATE;
}

// Inlaid insignia, deliberately close in value to the deck. All edges are
// integer runs, including the bevels around the octagon and the wing tips.
function crest(dx: number, dy: number): number {
  if (dx > 64 || Math.abs(dy) > 47) return 0;
  if (dx < 10 && Math.abs(dy) + dx * 2 < 29) {
    if (Math.abs(dy) + dx * 2 === 14) return BRASS;
    return dx < 6 && Math.abs(dy) + dx * 2 < 14 ? PLATE : STEEL;
  }
  if (dx >= 10 && dy <= 10 && dy >= -11) {
    const k = Math.floor((10 - dy) / 8);
    const line = (10 - dy) % 8;
    if (line < 6 && dx <= 64 - k * 10 - line) return line === 5 ? BLACK : line === 0 ? RIM : STEEL;
  }
  const edge = Math.max(Math.abs(dy), dx, dx + Math.abs(dy) - 18);
  return edge === 45 ? BRASS : edge === 46 ? BLACK : 0;
}

export function paintC10(row: Uint8Array, y: number): void {
  // Continue the last keep terrace into a threshold, then flare the
  // retaining walls out from their 21 px approach to a 53 px section.
  if (y < 8) {
    row.fill(y === 0 || y === 7 ? INK : y === 6 ? RIM : STEEL);
    return;
  }
  const inset = Math.max(0, 40 - y);
  const dy = y % 768 - 392;
  for (let i = 0; i < 272; i++) {
    const x = Math.min(i, 271 - i);
    const grain = seaVariant(i, y) & 65535;
    let code = x < 88 ? bridgeEdge(x + inset, y, grain) : 0;
    if (!code && Math.abs(dy) < 48) code = crest(135 - x, dy);
    if (!code) {
      const u = (x + 8) % 48, v = y % 48;
      const bolt = (u === 3 || u === 45) && (v === 3 || v === 45);
      if (u === 0 || v === 0 || bolt) code = BLACK;
      else if (v === 47 || u === 1 || grain < 810) code = PLATE;
      else code = grain > 65000 ? 34 : DECK;
    }
    row[i] = code;
  }
}
