import { SEA_ZONE, SPECIAL_BASE, seaVariant } from '../geometry';

const SHELF = SPECIAL_BASE + SEA_ZONE.SHELF;
const REEF = SPECIAL_BASE + SEA_ZONE.REEF;
const CHANNEL = SPECIAL_BASE + SEA_ZONE.DEEP_SH;
const DARK = SPECIAL_BASE + SEA_ZONE.DARK;

/** Irregular bank contours, sampled once per scanline at three scales. */
function swell(y: number, period: number, side: number): number {
  const i = Math.floor(y / period);
  const t = (y - i * period) / period;
  const a = seaVariant(i, side) >>> 24;
  const b = seaVariant(i + 1, side) >>> 24;
  return (a + (b - a) * t) / 255 - 0.5;
}

function bank(row: Uint8Array, y: number, right: boolean, tropical: boolean): void {
  // Leave the approach uninterrupted. Alternate the coves, with a broad
  // deep-water channel between them. Each edge follows a different tide.
  const s = right ? 6 : 1;
  const v = y % 960 - (right ? 240 : 692);
  if (Math.abs(v) > 216) return;
  const drift = swell(y, 39, s) * 19 + swell(y, 12, s + 1) * 10 + swell(y, 4, s + 2) * 4;
  const reach = (tropical ? 55 : 40) * (1 - (v / 168) ** 2) + drift;
  const bar = Math.floor(reach * 0.67 + swell(y, 21, s + 3) * 15);
  for (let d = 0; d < reach + 6; d++) {
    const x = right ? 271 - d : d;
    // The inner shelf changes hue with the weave. A broken fringe catches
    // sun in C3. Keep C8's deeper reef in shadow under the storm front.
    const grain = seaVariant(d >> 1, y >> 1);
    if (d > reach + (grain & 3)) {
      if (tropical && (grain & 31) === 4) row[x] = 11;
      continue;
    }
    if (d < bar + (grain & 3)) {
      row[x] = tropical ? REEF : SPECIAL_BASE + SEA_ZONE.SHELF_SH;
    } else if (d > reach - 2 && (grain & 7) < 3) {
      row[x] = tropical ? 11 : 9;
    } else {
      row[x] = tropical ? SHELF : CHANNEL;
    }
  }
}

/** C3. Exposed ribs of a sunken coaster on the western shoal, with the
 * broken bow drifting away from the keel. Only submerged palette values. */
function wreck(row: Uint8Array, y: number): void {
  const v = y % 960 - 690;
  if (Math.abs(v) > 44 || (v > 13 && v < 17)) return;
  const half = Math.min(10, 44 - Math.abs(v), Math.floor((v + 47) / 2));
  const spine = 28 + Math.round(v * 0.36) + (v > 13 ? 5 : 0);
  for (let u = -half; u <= half; u++) {
    const side = Math.abs(u);
    if (side === half) row[spine + u] = u < 0 ? 15 : 2;
    else if (side < 2 || (v + 56) % 7 === 0) row[spine + u] = 14;
    else if (side < 6 && Math.abs(v + 14) <= 6) row[spine + u] = 9;
    else row[spine + u] = CHANNEL;
  }
}

export function paintC3(row: Uint8Array, y: number): void {
  bank(row, y, false, true);
  bank(row, y, true, true);
  wreck(row, y);
}

export function paintC8(row: Uint8Array, y: number): void {
  if (y > 0) row.fill(DARK, 0, Math.min(272, y * 3));
  bank(row, y, false, false);
  bank(row, y, true, false);
}
