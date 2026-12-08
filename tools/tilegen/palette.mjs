// Stage terrain palettes for tools/tilegen/stage. A palette file (assets/palettes/<stage>.json) holds `shared.black`
// and named sub-palettes (ramps, dark to light). Codes: 0 = transparent, 1 = shared black, then the configured
// sub-palettes in order (each ramp's codes follow on). Codes >= SPECIAL_BASE (200, geometry.ts) are sea codes.
import { readFileSync } from 'node:fs';

export const K = 1;

export function rgbOf(hex) {
  const v = parseInt(hex.slice(1, 7), 16);
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
}

/**
 * Load a stage palette. `order` names the sub-palettes that become tile codes (default sea, vegetation, ground);
 * other keys (e.g. `structures`) are ignored. Returns `{ hex, rgb, K, ramps: { <name>: number[] codes } }`.
 */
export function loadStagePalette(path, order = ['sea', 'vegetation', 'ground']) {
  const json = JSON.parse(readFileSync(path, 'utf8'));
  const hex = ['#00000000', json.shared.black];
  const ramps = {};
  for (const name of order) {
    const ramp = json[name];
    if (!Array.isArray(ramp)) throw new Error(`${path}: sub-palette "${name}" missing`);
    ramps[name] = ramp.map((_, i) => hex.length + i);
    hex.push(...ramp);
  }
  if (hex.length > 200) throw new Error('palette too large');
  return { file: path, json, hex, rgb: hex.map((h, i) => (i === 0 ? [0, 0, 0] : rgbOf(h))), K, ramps };
}
