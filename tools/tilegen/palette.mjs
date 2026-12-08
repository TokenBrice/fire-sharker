// Palette indices for the Classic Stage 2 pilot tileset, built from assets/palettes/classic_s2.json exactly.
// 0 = transparent, 1 = shared black, then the sea, vegetation and ground ramps in file order.
// Two codes never reach the screen as colours: MOTIF (take the layer material's base tile) and SHADOW (darken what is below).
import { readFileSync } from 'node:fs';

export const MOTIF = 254;
export const SHADOW = 255;

export function loadPalette(path) {
  const p = JSON.parse(readFileSync(path, 'utf8'));
  const hex = ['#00000000', p.shared.black, ...p.sea, ...p.vegetation, ...p.ground];
  if (hex.length > 254) throw new Error('palette too large');
  return hex;
}

export const K = 1;
export const S = Array.from({ length: 9 }, (_, i) => 2 + i); // sea: S[0] darkest .. S[8] white
export const V = Array.from({ length: 9 }, (_, i) => 11 + i); // vegetation: V0-V5 forest ramp, V6-V8 grass ramp
export const G = Array.from({ length: 12 }, (_, i) => 20 + i); // ground: G0-G1 dirt, G2-G5 sand, G6-G8 greys, G9 paint, G10-G11 concrete

/** Hard-shadow colour for each index (its own ramp, two steps down). */
export const SHADOW_OF = (() => {
  const t = Array.from({ length: 256 }, (_, i) => i);
  const set = (from, to) => { t[from] = to; };
  set(K, K);
  [[8, 6], [7, 5], [6, 4], [5, 3], [4, 2], [3, 1], [2, 0], [1, 0]].forEach(([a, b]) => set(S[a], S[b]));
  set(S[0], K);
  [[5, 2], [4, 1], [3, 1], [2, 0], [1, 0], [6, 2], [7, 3], [8, 4]].forEach(([a, b]) => set(V[a], V[b]));
  set(V[0], K);
  [[5, 3], [4, 2], [3, 0], [2, 0], [1, 0], [9, 8], [8, 6], [7, 6]].forEach(([a, b]) => set(G[a], G[b]));
  set(G[0], K);
  set(G[6], K);
  return t;
})();

export function rgbOf(hex) {
  const v = parseInt(hex.slice(1, 7), 16);
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
}
