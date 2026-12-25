import { seaVariant } from '../geometry';

// Narrow wind-scoured seams. Leave broad lanes of the original S5 snow between
// them. A different crest length and break in each patch hides the tile grid.
function snow(row: Uint8Array, y: number): void {
  row.fill(17);
  const band = y >> 5;
  for (let i = 0; i < 5; i++) {
    const seed = seaVariant(i, band);
    const x = 56 * i + (seed & 31) - 8;
    const v = (y & 31) - ((seed >> 5) & 15);
    const n = 6 + ((seed >> 9) & 7);
    if (v < 0 || v >= n) continue;
    const u = x + v + (v >> 1) + (v >= n / 2 ? (seed >> 13) & 7 : 0);
    const width = Math.min(v + 1, n - v);
    row.fill(23, Math.max(0, u - width), Math.max(0, u + 2));
    if (width > 2) row.fill(45, Math.max(0, u - width - 3), Math.max(0, u - width));
    if (seed & 32) row.fill(23, u + 9, u + 12);
  }
}

// Each cleft runs in from one side and pinches out into a blue seam.
// A broken cornice shades the far wall, with vertical facets below the lip.
function ravine(row: Uint8Array, y: number, east: boolean, length: number): void {
  if (y < -56 || y > 112) return;
  for (let d = 0; d < length; d++) {
    const x = east ? 271 - d : d;
    const step = d >> 4, t = d & 15;
    const a = seaVariant(step, length) & 15, b = seaVariant(step + 1, length) & 15;
    const rise = (d >> 1) + ((a * (16 - t) + b * t) >> 4) - 8 + ((d >> 2) & 1);
    const half = Math.floor((length - d) / 3);
    const v = y - rise;
    const depth = half - Math.abs(v);
    if (depth < -3) continue;
    const facet = seaVariant(x >> 2, length) & 3;
    if (depth < 0) row[x] = depth === -1 ? 45 : 23;
    else if (v < 0 && depth < 3) row[x] = 20 - depth;
    else if (v >= 0 && depth < 12) row[x] = 20 - Math.min(2, (depth + facet) >> 2);
    else row[x] = depth < 17 ? 49 + (facet & 1) : 47 + (facet >> 1);
  }
}

// Cross sections from NW to SE. C9's rust-red mains are confined to
// the banks. The tubes over the open snow are dark, frost-edged steel.
const RUST = [35, 33, 36, 36, 35, 35, 34, 1] as const;
const STEEL = [42, 42, 42, 41, 41, 40, 25, 1] as const;
const COLLAR = [41, 42, 44, 42, 42, 42, 41, 40, 25, 1] as const;

function pipe(row: Uint8Array, x: number, offset: number, along: number, rust: boolean): void {
  const collar = (along & 31) < 3;
  const section = collar ? COLLAR : rust ? RUST : STEEL;
  const i = offset + section.length / 2;
  if (i >= 0 && i < section.length) row[x] = section[i]!;
  else if (offset >= 4 && offset < 10 && (row[x] === 17 || row[x] === 23 || row[x] === 45)) {
    row[x] = offset < 8 ? 12 : 42;
  }
}

const isSnowSurface = (c: number | undefined): boolean => c === 17 || c === 23 || c === 45;

// Raised saddles supporting each of the two long pipes (only on solid snow, never floating over open ravines).
function trunk(row: Uint8Array, x: number, y: number): void {
  const v = y & 63;
  const canSaddle = v <= 3
    && x >= 10
    && x + 9 < row.length
    && isSnowSurface(row[x - 10])
    && isSnowSurface(row[x])
    && isSnowSurface(row[x + 9]);
  for (let d = -10; d <= 13; d++) {
    const px = x + d;
    if (px < 0 || px >= row.length) continue;
    if (canSaddle && d <= 9) {
      const lit = v === 3 || d === -10;
      row[px] = lit ? 44 : v === 0 || d === 9 ? 1 : 41;
    }
    pipe(row, px, d, y, true);
  }
}

// Stagger the bends and reverse the incline on the second crossing.
function crossing(row: Uint8Array, y: number, left: number, right: number, reverse: boolean): void {
  if (y < -14 || y > 60) return;
  const x0 = Math.max(0, left - 8);
  const x1 = Math.min(row.length - 1, right + 8);
  for (let x = x0; x <= x1; x++) {
    const rise = Math.max(0, Math.min(reverse ? 192 - x : x - 68, 44));
    const v = rise - y;
    const u = Math.min(x - left, right - x);
    // Cast-steel junction housings around the tees.
    if (u <= 10 && Math.abs(v) <= 12) {
      const rim = Math.min(12 - Math.abs(v), u + 8, 10 - u);
      if (rim === 0) row[x] = v === -12 || x === left - 8 || x === right - 10 ? 44 : 1;
      else row[x] = rim < 3 ? 41 : Math.abs(v) === 8 ? 42 : 40;
    }
    if (u >= -4) pipe(row, x, v, u < 11 ? u - 6 : x, false);
  }
}

export function paintC9(row: Uint8Array, y: number): void {
  // The last map scanline is already the lit north rim of a basalt shelf.
  // Start on fresh snow, feeding the pipes in from outside the field.
  const phase = y % 960;
  snow(row, phase);
  ravine(row, phase - 132, false, 124);
  ravine(row, phase - 352, true, 94);
  ravine(row, phase - 566, false, 72);
  ravine(row, phase - 772, true, 146);

  const left = Math.min(y - 28, 26 + Math.max(0, Math.min(30, 123 - Math.abs(phase - 460))));
  const right = Math.max(328 - y, 240 - Math.max(0, Math.min(22, 94 - Math.abs(phase - 672))));
  // Paired feeds from the west and a single spur into the eastern ice.
  if (phase >= 405 && phase <= 450) {
    for (let x = 0; x < left; x++) {
      pipe(row, x, 419 - phase, x - 12, false);
      pipe(row, x, 439 - phase, x - 12, false);
    }
  }
  if (phase >= 890 && phase <= 908) {
    for (let x = right; x < row.length; x++) pipe(row, x, 902 - phase, x - 24, false);
  }
  trunk(row, left, phase);
  trunk(row, right, phase + 24);
  crossing(row, phase - 202, left, right, false);
  crossing(row, phase - 628, left, right, true);
}
