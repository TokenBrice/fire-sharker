import { seaVariant } from '../geometry';

// Classic S5 keeps the warm limestone and straw shoulders against cool runway asphalt.
const SAND = 21, DUST = 22, FADED = 28, BLACK = 35, FACE = 36, RIB = 37, PATCH = 39, TAR = 40;
const SEAM = 41, SLAB = 42, LIP = 43, OLIVE = 44, KHAKI = 45;

function wallWidth(y: number): number {
  if (y < 0 || y >= 140) return 0;
  return y < 22 || y >= 118 ? 44 : 24;
}

// Each revetment turns in at both ends. Project the same outline down and right on the sand.
function parapet(row: Uint8Array, x: number, y: number, d: number, right: boolean): void {
  const width = wallWidth(y);
  if (d >= width) {
    if (d + (right ? 8 : -8) < wallWidth(y + 8) && y >= -8 && y < 132) {
      const cur = row[x]!;
      row[x] = cur === SLAB ? SEAM : cur === SEAM ? PATCH : 27;
    }
    return;
  }
  if (y < 7 || (d >= 24 && y >= 118 && y < 125)) {
    row[x] = y === 0 || y === 118 || (d & 15) === 0 ? BLACK : (d & 15) < 3 ? RIB : FACE;
    return;
  }

  // Break up the camo net with irregular patches between concrete ribs and recessed vents.
  const jitter = seaVariant(x >> 1, y >> 1) & 3;
  const camo = seaVariant((x + (y >> 1) + jitter) >> 3, (y + jitter) >> 3) & 7;
  let c = camo < 2 ? 16 : camo < 5 ? OLIVE : camo < 7 ? KHAKI : 19;
  if (y === 139 || (d >= 24 && y === 21)) c = FADED;
  else if (d === width - 1) c = right ? FADED : BLACK;
  else if (d === width - 3) c = FACE;
  else if ((y & 31) < 2) c = (y & 31) === 0 ? FACE : RIB;
  else if (d < 14 && (y & 31) >= 10 && (y & 31) < 22) {
    c = d === 13 || (y & 31) === 21 ? RIB : (y & 3) === 0 ? BLACK : FACE;
  }
  row[x] = c;
}

export function paintC5(row: Uint8Array, y: number): void {
  const t = y % 768;
  for (let x = 0; x < 272; x++) {
    const right = x >= 136;
    const d = right ? 271 - x : x;
    const grain = seaVariant(x, t);
    const joint = (x & 31) === 0 || (t & 31) === 31;
    row[x] = joint || (grain & 255) === 0 ? SEAM : SLAB;
    if (y < 32) {
      // Stagger the change from concrete to asphalt across paving blocks.
      const block = seaVariant(x >> 3, 0) & 15;
      row[x] = block > y || (x & 31) === 0 ? SEAM : SLAB;
      if (y >= 16 && d >= 68 && block <= y - 16) row[x] = TAR;
      continue;
    }

    // Opposite turnoffs. Carry the worn runway stripe around both flared corners.
    const spur = Math.abs(t - (right ? 256 : 596));
    const bend = Math.max(0, d - 40);
    const taxi = spur < 26 + bend;
    if (d >= 68 || taxi) {
      const scuff = d === 103 || d === 106 || d === 118 || d === 119;
      const wear = scuff && ((t + x * 7) & 255) < 128 && (grain & 7) < 5;
      let c = wear || (t & 63) === 31 || d === 97 ? PATCH : TAR;
      if ((d === 71 && spur >= 52) || (d < 71 && spur === 21 + bend)) c = FADED;
      if (d >= 134 && (t & 63) < 28) c = SEAM;
      if (t >= 48 && t < 76 && d >= 80 && d < 128 && (d % 12) < 6) c = FADED;
      if (t >= 380 && t < 424 && d >= 83 && d < 94) c = FADED;
      if (d < 68 && spur === 0) c = SEAM;
      row[x] = c === FADED && (grain & 15) === 0 ? SEAM : c;
      continue;
    }

    // Wind-drifted sand reaches the apron in shallow tongues between taxiways.
    const edge = 42 + (Math.abs((t & 127) - 64) >> 2) + (seaVariant(x >> 2, t >> 2) & 3);
    if (d < edge && spur > 40 + bend && d < y - 32) {
      row[x] = d >= edge - 3 ? FADED : (grain & 63) < 2 ? 20 : (grain & 63) < 5 ? DUST : SAND;
      if (d === edge - 4) row[x] = LIP;
    }
    const bay = right ? (t + 268) % 768 : t;
    parapet(row, x, bay < 264 ? bay - 88 : bay - 316, d, right);
  }
}
