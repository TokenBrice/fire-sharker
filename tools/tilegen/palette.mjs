// Palette indices for the Classic Stage 2 pilot tileset, built from assets/palettes/classic_s2.json exactly.
// 0 = transparent, 1 = shared black, then the sea, vegetation and ground ramps in file order (offsets follow the
// sub-palette lengths in the file). Codes >= SPECIAL_BASE (geometry.ts) are position-dependent sea codes.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const FILE = join(dirname(fileURLToPath(import.meta.url)), '../../assets/palettes/classic_s2.json');

export function loadPalette(path = FILE) {
  const p = JSON.parse(readFileSync(path, 'utf8'));
  const hex = ['#00000000', p.shared.black, ...p.sea, ...p.vegetation, ...p.ground];
  if (hex.length > 200) throw new Error('palette too large');
  return hex;
}

const P = JSON.parse(readFileSync(FILE, 'utf8'));
const range = (from, n) => Array.from({ length: n }, (_, i) => from + i);
export const K = 1;
/** sea: SH, D0..D3 weave, D4 crest, D5 glint, H0..H2 shelf, F0 foam edge, F1 foam core */
export const S = range(2, P.sea.length);
export const SEA = { SH: S[0], D0: S[1], D1: S[2], D2: S[3], D3: S[4], D4: S[5], D5: S[6], H0: S[7], H1: S[8], H2: S[9], F0: S[10], F1: S[11] };
export const V = range(2 + P.sea.length, P.vegetation.length); // vegetation: V0-V5 forest ramp, V6-V8 grass ramp
export const G = range(2 + P.sea.length + P.vegetation.length, P.ground.length); // ground: G0-G1 dirt, G2-G5 sand, G6-G8 greys, G9 paint, G10-G11 concrete

export function rgbOf(hex) {
  const v = parseInt(hex.slice(1, 7), 16);
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
}
