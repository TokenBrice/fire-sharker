import { SEA_ZONE, SPECIAL_BASE, seaVariant } from '../geometry';

// Use S2's darker steel greys and shaded sea for bullet contrast. The incoming light
// concrete and bright crests are close to the bullet body under deuteranopia.
const RUST = 23, OCHRE = 25, INK = 29, SHADE = 30, STEEL = 31, LIP = 32;
const RAIL = [INK, STEEL, SHADE, INK, LIP, STEEL, STEEL, INK, SHADE, INK] as const;

// Rail trench with anchor plates, splice joints and a cast shadow on the east lip.
function rail(row: Uint8Array, x: number, y: number): void {
  const foot = y & 15;
  if (foot < 6) {
    row.fill(foot === 5 ? STEEL : INK, x - 9, x + 9);
    if (foot === 3) row[x - 7] = row[x + 6] = LIP;
  }
  row.set(RAIL, x - 5);
  if ((y & 63) === 0) row.fill(SHADE, x - 1, x + 2);
  if (foot >= 6) row.fill(SHADE, x + 5, x + 8);
}

// Darken one pixel under the crane: shaded sea, or a deeper concrete tone. Returns false for any other material.
function shade(row: Uint8Array, x: number): boolean {
  const c = row[x]!;
  if (c >= SPECIAL_BASE) row[x] = SPECIAL_BASE + SEA_ZONE.DEEP_SH;
  else if (c >= 14 && c <= 22) row[x] = Math.max(14, c - 3);
  else return false;
  return true;
}

// Project a lattice boom, underslung trolley and hoist lines across the quay.
function boom(row: Uint8Array, x: number, y: number): void {
  const reach = y < 336 ? x : 271 - x;
  const v = y < 336 ? y - 200 + (x >> 2) : y - 544 + (reach >> 1);
  const length = y < 336 ? 272 : 182;
  if (v < -8 || v > 36 || reach >= length) return;
  const brace = Math.abs((reach % 40) - 20);
  const truss = v >= 0 && v <= 22 && (v < 4 || v > 18 || Math.abs(brace - v) < 3 || reach >= length - 5);
  if (truss || v === 31 || v === 35 || (reach >= 66 && reach < 94 && v >= -7 && v <= 30)) {
    const c = row[x]!;
    if (!shade(row, x) && c >= INK) row[x] = c >= STEEL ? SHADE : INK;
  }
}

// Flush steel shoes anchoring the crane uprights. Rib the outboard flanges in rusty ochre.
function footing(row: Uint8Array, x: number, y: number): void {
  if (y < -34 || y > 28) return;
  const wide = Math.abs(y) < 21 ? 18 : 12;
  const shStart = Math.max(0, x - wide + 6);
  const shEnd = Math.min(row.length, x + wide + 6);
  for (let sx = shStart; sx < shEnd; sx++) {
    if (!shade(row, sx)) row[sx] = SHADE;
  }
  if (y < -28) return;
  row.fill(y === 28 ? LIP : INK, x - wide, x + wide);
  if (Math.abs(y) >= 26) return;
  for (let i = -wide + 2; i < wide - 2; i++) {
    const rib = ((y + 32) & 7) === 0;
    if (Math.abs(i) > 8) row[x + i] = rib ? STEEL : SHADE;
    else row[x + i] = i === -8 || y === 25 ? 26 : i > 4 || y < -22 ? INK : rib ? OCHRE : RUST;
  }
}

export function paintC2(row: Uint8Array, y: number): void {
  if (y < 8) return;
  const t = y % 768;
  // Retain the incoming west canal with narrowed quay recesses (<= 20) so boss treads stay grounded on concrete.
  const quay = t >= 96 && t < 304 ? 20 : t >= 448 && t < 608 ? 18 : 8;
  row.fill(SPECIAL_BASE + SEA_ZONE.SHELF_SH, 0, quay);
  row.fill(SPECIAL_BASE + SEA_ZONE.DEEP_SH, quay - 3, quay);

  // Reuse the authored meadow in columns 96..191 for the jungle beyond the east crane track.
  // Keep verge >= 242 around the east crane footing (t in [490, 560]) so concrete apron supports the shoe.
  const verge = t < 176 ? 240 : t < 368 ? 252 : t >= 490 && t <= 560 ? 244 : t < 632 ? 232 : 244;
  if (y >= 48) {
    for (let x = verge; x < 272; x++) {
      const leaf = row[96 + ((x + (t >> 4) * 13) % 96)]!;
      const grove = ((t + (x >> 1) + (seaVariant(x >> 2, t >> 2) & 15)) & 127) < 92;
      row[x] = x < verge + 4 ? 14 : grove ? leaf - 5 : leaf;
    }
  }
  const end = y >= 48 ? verge : 272;
  for (let x = quay; x < end; x++) {
    if (y < 48 && y < 12 + ((x >> 5) % 3) * 12) continue;
    const grain = seaVariant(x, t);
    const seam = (x & 31) === 0 || (t & 31) === 31;
    const rut = Math.abs(x - 136);
    const scuff = (rut === 44 || rut === 54) && ((t + x * 5) & 127) < 76 && (grain & 3) !== 0;
    const worn = seam || scuff || (grain & 127) === 0;
    row[x] = x === quay ? LIP : worn ? SHADE : STEEL;
  }
  if (y < 48) return;
  // Steel fenders and the recessed quay's south-facing wall.
  if ((t & 63) < 18) {
    row.fill(INK, quay - 4, quay + 4);
    if ((t & 63) === 17) row.fill(STEEL, quay - 4, quay + 4);
  }
  if ((t >= 300 && t < 304) || (t >= 604 && t < 608)) {
    row.fill((t & 3) === 3 ? SHADE : INK, 8, quay);
  }
  rail(row, 56, t);
  rail(row, 216, t);

  // Rusted corrugated freight boxes on the wide piers, long shadows down and right.
  const box = t < 384 ? t - 324 : t - 660;
  if (box >= -5 && box < 56) {
    for (let x = 15; x < 42; x++) {
      if (box < 0 || x >= 37) {
        if (x + box >= 15 && x - 37 < 55 - box) row[x] = SHADE;
      } else {
        row[x] = x === 15 || box === 55 ? 26 : x >= 34 || box < 4 ? INK : (x + 1) % 4 === 0 ? RUST : OCHRE;
      }
    }
  }
  if ((t >= 124 && t <= 236) || (t >= 446 && t <= 580)) {
    for (let x = 0; x < 272; x++) boom(row, x, t);
  }
  footing(row, 56, t - 196);
  footing(row, 216, t - 526);
}
