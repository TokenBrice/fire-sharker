import { SEA_ZONE, SPECIAL_BASE } from '../geometry';

// Classic S4. The three yard tracks end at x=44, 68 and 115, a service road
// short of the north bank. Carry their eight-pixel gauge onto the viaduct.
const DEEP = SPECIAL_BASE + SEA_ZONE.DEEP;
const SHADE = SPECIAL_BASE + SEA_ZONE.DEEP_SH;
const RAIL = 45;
const SLEEPER = [36, 37, 38, 39];
const SILL = [43, 43, 43, 42, 42, 41, 42, 42];
const CURB = [40, 42, 43, 41, 40, 43, 42, 42, 42, 41, 40, 38];
const RIB = [40, 41, 43, 42, 41, 40];

function track(row: Uint8Array, y: number, center: number, slope = 0, viaductDeck = false): void {
  // Leave both sets of running edges visible through a turnout. On steel viaduct deck (`edge >= 78`),
  // paint recessed steel deck cross-ties and check-rail channels instead of stone ballast sleepers.
  for (let i = -6; i <= 7; i++) {
    const x = center + i;
    if (x < 0 || x >= row.length || row[x] === RAIL) continue;
    const tie = (y + Math.round(i * slope)) & 3;
    const edge = Math.min(x, 271 - x);
    if (viaductDeck && edge >= 78) {
      row[x] = i === -4 || i === 4 ? RAIL : i === -3 || i === 5 ? 43
        : i === -2 || i === 6 ? 40 : i < -4 || i === 7 ? 41 : tie < 2 ? 38 : 41;
    } else {
      row[x] = i === -4 || i === 4 ? RAIL : i === -3 || i === 5 ? 42
        : i === -2 || i === 6 ? 36 : i < -4 || i === 7 ? 38 : SLEEPER[tie]!;
    }
  }
}

// An offset passing loop on either bank. One long siding opens out to a
// second freight line, then the switch blades converge over 72 px.
function siding(row: Uint8Array, t: number, main: number, side: number, length = 320): void {
  if (t < 0 || t > length) return;
  const run = Math.min(t, length - t, 72);
  track(row, t, main + side * Math.round(run / 3), run === 72 ? 0 : side * (t < 72 ? 1 : -1) / 3, true);
}

// Copper standing-seam roof, shaded windows and a corbelled steel footing.
function signalBox(row: Uint8Array, x: number, h: number): void {
  if (h < -7 || h > 41) return;
  if (h <= 34) row.fill(40, Math.max(0, x + Math.max(0, -h)), Math.min(row.length, x + 36));
  if (h < 0) return;
  row.fill(40, x, x + 30);
  row.fill(h === 0 ? 41 : h < 4 ? 42 : 43, x + 1, x + 29);
  if (h < 5 || h > 39) return;
  row.fill(36, x + 2, x + 28);
  if (h < 15) {
    for (let i = 4; i < 26; i++) {
      if (i % 6 !== 2) row[x + i] = h < 8 ? 30 : h < 10 ? 19 : h === 10 ? 43 : 17;
    }
    return;
  }
  const edge = h === 15 || h === 39;
  for (let i = 2; i < 27; i++) {
    const ridge = i === 13 || i === 14;
    row[x + i] = edge ? 37 : h === 38 || i === 2 || ridge ? 26
      : i < 13 ? (h % 5 === 0 ? 30 : 25) : (h % 5 === 0 ? 22 : 23);
  }
  if (h >= 26 && h <= 34) {
    row.fill(36, x + 16, x + 23);
    row.fill(h === 34 ? 44 : h & 1 ? 42 : 40, x + 16, x + 22);
  }
}

// Quiet plates under the dome. Alternate bolted expansion joints and
// recessed, vented inspection covers along the two longitudinal girders.
function deck(x: number, t: number, edge: number): number {
  const joint = t % 192;
  if (edge < 84) return RIB[edge - 78]!;
  if (joint < 6) return RIB[joint]!;
  if (edge < 90) return (t & 31) < 3 ? 41 : edge < 88 ? 30 : edge === 88 ? 38 : 40;
  const seam = (t + (x < 136 ? 0 : 24)) % 48;
  if (seam === 0 || x === 136) return 41;
  if ((edge === 93 || edge === 132) && (seam === 3 || seam === 45)) return 41;
  const hatch = (t + (x < 136 ? 0 : 192)) % 384;
  if (edge >= 96 && edge < 111 && hatch >= 108 && hatch <= 132) {
    if (edge === 96 || edge === 110 || hatch === 108 || hatch === 132) return 41;
    if (edge < 108 && edge > 98 && hatch > 112 && hatch < 128) return hatch & 1 ? 41 : 42;
  }
  return 42;
}

export function paintC4(row: Uint8Array, y: number): void {
  const t = y % 768;
  if (y < 8) {
    // The terminal tile also contains track ends in its southern half.
    // Clear just the moving spur's old alignment before laying its rails.
    row.fill(26, 109, 124);
  } else {
    for (let x = 0; x < row.length; x++) {
      const edge = Math.min(x, 271 - x);
      if (y < 16) {
        // South masonry abutment wing-walls frame the canal entry (`edge < 24`) beside the bridge sill.
        if (edge < 24) {
          row[x] = y < 12 ? (edge === 0 || (edge & 7) === 0 ? 38 : 40)
            : y === 12 ? 41 : y === 13 ? 43 : SHADE;
        } else {
          row[x] = edge === 24 || edge === 35 || edge === 78 ? 40 : SILL[y - 8]!;
        }
      } else if (edge < 24) {
        // Shaded water below the east fascia. Buttresses reach toward
        // the canal at alternate joints in the span.
        const pier = (t + (x < 24 ? 0 : 96)) % 192;
        const reach = 7 + Math.max(0, Math.abs(pier - 96) - 9);
        if (edge >= reach) row[x] = edge === reach || pier === 105 ? 43 : pier < 89 ? 40 : 41;
        else row[x] = (x > 239 && edge > 13) || edge >= reach - 6 ? SHADE : DEEP;
      } else if (edge < 36) {
        row[x] = (t & 31) < 2 ? 41 : CURB[edge - 24]!;
      } else if (edge < 78) {
        row[x] = edge === 56 || edge === 57 ? 37 : (t & 15) === 0 ? 38 : 46;
      } else {
        row[x] = deck(x, t, edge);
      }
    }
  }

  track(row, y, 68, 0, y >= 16);
  if (y <= 112) track(row, y, 115 - Math.round(y * 47 / 112), -0.42, y >= 16);
  if (y < 16) {
    if (y < 12) {
      track(row, y, 44);
    } else {
      // Steel rail buffer stop capping the dead-end x=44 yard spur at the south abutment.
      row.fill(y === 12 ? 36 : y === 15 ? 40 : 44, 38, 51);
      row[38] = row[50] = 36;
      row[39] = row[49] = y === 13 || y === 14 ? 43 : 37;
    }
    return;
  }
  track(row, y, 204, 0, true);
  siding(row, (t + 128) % 384, 68, -1);
  siding(row, (t + 300) % 384, 204, 1);
  siding(row, t - 240, 204, -1, 224);
  siding(row, t - 516, 68, 1, 208);
  signalBox(row, 2, t - 174);
  signalBox(row, 238, t - 464);
  signalBox(row, 2, t - 596);
}
