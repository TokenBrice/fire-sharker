import { vnoise } from '../../types';

// Classic S6. Keep the terminal tile's wind ripples and continue the two
// ramparts out of the maze. North of their caps, sand covers the apron.
const SAND = 6;
const STONE = 40;
const IRON = 45;
const LOOP = 768;

// A wind-cut ridge, swept east at the tips. A narrow bright lip separates
// the broad lit slope to the north from the ochre slip face to the south.
function drift(row: Uint8Array, y: number, cx: number, radius: number): void {
  if (Math.abs(y) > radius) return;
  for (let x = Math.max(0, cx - radius); x < Math.min(cx + radius, row.length); x++) {
    const dx = x - cx;
    const depth = Math.floor((radius * radius - dx * dx) / (radius * 4));
    const h = y - Math.floor(dx / 3 + depth * (1.2 - dx / radius));
    if (h < -depth || h > depth + 8 || depth < 1) continue;
    const wind = vnoise(x / 14, (3 * y - dx) / 8 + cx);
    if (h >= depth) {
      if (wind > 0.7) row[x] = 7;
    } else if (h > 0) {
      row[x] = h < depth * wind ? 8 : 7;
    } else {
      row[x] = h === 0 ? 9 : h >= -depth * 0.36 ? 4 : h < -depth * (0.5 + wind) ? SAND : 5;
    }
  }
}

// Chipped sandstone courses and a stepped shadow below and to the right.
// Each run can project off the field. Clip before filling the scanline.
// Optional `[joinLeft, joinRight)` marks where a vertical L-wall leg meets the north edge so
// the horizontal top-lip stays continuous masonry without a seam cut.
function wall(
  row: Uint8Array,
  y: number,
  left: number,
  right: number,
  height: number,
  joinLeft = 0,
  joinRight = 0,
): void {
  if (y < -10 || y >= height) return;
  for (let x = Math.max(0, left); x < Math.min(right + 7, row.length); x++) {
    const u = x - left;
    const inJoin = x >= joinLeft && x < joinRight;
    const lip = inJoin ? height - 1 : height - 1 - Math.floor(4 * vnoise((x >> 2) / 2, left));
    if (y > lip) continue;
    if (y < -4 || x >= right) {
      if (u >= -y - 4 && y < height - (x - right) - 1) row[x] = y < -7 || x > right + 3 ? 3 : 2;
    } else if (y < 0) {
      row[x] = y === -4 || u % 12 === 0 ? 36 : y === -1 ? 38 : 37;
    } else {
      const joint = (u + ((y & 8) >> 1)) % 12 === 0 || (y & 7) === 0;
      row[x] = (!inJoin && y === lip) || u === 0 ? 43 : x >= right - 2 || y === 0 ? 38 : joint ? 39 : 41;
    }
  }
}

// Long barrel roofs, with corrugated ribs turning into deep shadow over
// a pair of steel sliding doors. Both banks share the north-west key.
function hangar(row: Uint8Array, y: number, left: number, width: number): void {
  if (y < -12 || y > 82) return;
  for (let x = Math.max(0, left); x < Math.min(row.length, left + width + 10); x++) {
    const u = x - left;
    const edge = Math.min(u, width - 1 - u);
    const pitch = Math.min(9, edge >> 1);
    if (y < 0 || edge < 0) {
      if (y <= 80 + edge && u >= -y) row[x] = y < -7 || edge < -5 ? 3 : 2;
    } else if (y < 10 + pitch) {
      row[x] = edge < 4 ? 38 : edge < 7 ? 37 : y < 2 ? 46
        : y > 13 || u === width / 2 || u % 8 === 0 ? 35 : 36;
    } else {
      const rib = (y - pitch) & 15;
      const panel = u < width / 2 ? 41 : 39;
      const vent = Math.abs(u - (width >> 1)) < 5 && rib >= 2 && rib < 8;
      row[x] = y === 82 || u === 0 ? 43 : y === 10 + pitch || edge < 2 ? IRON
        : vent ? (rib & 1 ? 38 : IRON) : rib === 11 ? 38 : rib === 12 ? 42
        : edge < 8 ? panel - 1 : u % 8 === 0 ? STONE : panel;
    }
  }
}

// Uneven ribbons of sand lying over the expansion joints of a buried slab.
function apron(row: Uint8Array, y: number, seed: number): void {
  if (y < -56 || y > 236) return;
  for (let x = 0; x < row.length; x++) {
    const cross = y - (x >> 2);
    const wind = vnoise(x / 36, cross / 12 + seed);
    const d = Math.min(cross + 46, 154 - cross) - Math.floor(wind * 36);
    if (d < 0) continue;
    const joint = (y & 31) === 0 || (x + ((y & 32) >> 1)) % 48 === 0;
    const paint = (x === 85 || x === 186) && wind > 0.28;
    row[x] = d < 2 ? 7 : d < 7 ? 5 : paint ? 41 : joint || wind < 0.13 ? 39 : STONE;
  }
}

function wrapDelta(t: number, center: number): number {
  const d = ((t - center) % LOOP + LOOP) % LOOP;
  return d >= LOOP / 2 ? d - LOOP : d;
}

export function paintC6(row: Uint8Array, y: number): void {
  const t = y % LOOP;
  // Sample only open sand east of the maze, sliding the source along
  // the wind to avoid the 16 px repeat. Read it before overwriting it.
  for (let x = 0; x < 176; x++) {
    if ((y < 28 && x >= 35 && x < 81) || (y < 52 && x >= 115 && x < 161)) continue;
    row[x] = row[176 + ((x + (t >> 2)) % 96)]!;
  }
  if (y >= 52) row.copyWithin(176, 80, 176);

  // Paint wind-blown sand drifts BEFORE aprons, hangars, and stone walls so dunes never stamp over masonry/roofs,
  // and wrap delta modulo LOOP so `t - 26` never shears off at the `t = 0 / 768` seam.
  drift(row, wrapDelta(t, 26), 214, 52);
  if (y >= 28) drift(row, wrapDelta(t, 64), 28, 62);
  drift(row, wrapDelta(t, 292), 186, 73);
  drift(row, wrapDelta(t, 323), 33, 44);
  drift(row, wrapDelta(t, 380), 164, 47);
  drift(row, wrapDelta(t, 445), 240, 64);
  drift(row, wrapDelta(t, 492), 63, 59);
  drift(row, wrapDelta(t, 600), 144, 86);
  drift(row, wrapDelta(t, 678), 29, 73);
  drift(row, wrapDelta(t, 703), 183, 40);

  if (y >= 28) wall(row, y - 28, 40, 72, 10);
  if (y >= 52) wall(row, y - 52, 120, 152, 10);

  apron(row, t - 108, 0);
  apron(row, t - 460, 33);
  hangar(row, t - 148, -8, 66);
  hangar(row, t - 211, 224, 58);
  hangar(row, t - 522, 198, 84);
  // Draw vertical L-wall legs before horizontal legs so each vertical leg's y < 0 south cliff/shadow is covered
  // by the horizontal leg, while suppressing the overlapping horizontal top-lip across the junction span.
  wall(row, t - 89, 248, 260, 42);
  wall(row, t - 81, 204, 260, 12, 248, 260);
  wall(row, t - 343, 36, 52, 38);
  wall(row, t - 331, -4, 52, 16, 36, 52);
  wall(row, t - 366, 62, 82, 10);
  wall(row, t - 505, 10, 68, 14);
  wall(row, t - 649, 210, 226, 38);
  wall(row, t - 637, 210, 264, 16, 210, 226);
}
