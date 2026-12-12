import type { ColorBlindMode } from '../../filters';

// Terrain alone receives the color matrix. A few midtones consequently
// approach the unfiltered projectile body in simulated vision. These are
// pre-filter RGB corrections, keyed by source color so reordered palettes
// remain valid. Minimize the change in lightness and chroma while clearing
// the five-mode separation test. No changes to the shared decoded tiles.
const substitutions: Partial<Record<ColorBlindMode, ReadonlyMap<number, number>>> = {
  deuteranopia: new Map([
    [0x2f7d93, 0x2b758d], [0x7fbccb, 0x91d6d9], [0x2e8ea3, 0x20768d], [0xafb4ba, 0xb9c0c0],
    [0x979da5, 0xb1bfad],
    [0x4c82b0, 0x3c6a9a], [0x6c94ad, 0x60828d], [0xa6c4d4, 0xaccad6], [0x8695a6, 0x707b92],
    [0x2a9c97, 0x248e7d],
    [0x2d9aa6, 0x1d7a88], [0x117e8a, 0x117a88], [0x20a0a4, 0x0e8082], [0x42c4be, 0x56e8d4],
    [0x567ead, 0x466a99], [0x8ab2da, 0x9ad0ec], [0x838b96, 0x797b8c], [0xa8b0b8, 0xb4c2bc],
    [0x6cb8a8, 0x84dab8],
    [0x6aa3a8, 0x5a858a], [0x8eb3c9, 0xa2cfd7], [0x6d89a6, 0x697d90], [0x8ea4b8, 0xaacac8],
    [0xa6b5c3, 0xb0c7cb], [0xb5c1cb, 0xb7c3cb], [0x4a7fb8, 0x3a65a2], [0x7eaad0, 0x98d2e6],
    [0x657d99, 0x63778f], [0xa29f96, 0xb0b192], [0x8ea3b4, 0xaac9c4],
  ]),
  protanopia: new Map([
    [0x2f7d93, 0x2d778d], [0x2e8ea3, 0x1c7a91],
    [0x4c82b0, 0x3a6896], [0x6c94ad, 0x7aa0ad],
    [0x2a9c97, 0x1c8a83],
    [0x2d9aa6, 0x17808e], [0x20a0a4, 0x0a868e], [0x42c4be, 0x48cec2], [0x567ead, 0x426495],
    [0x6aa3a8, 0x6ea7a8], [0x6d89a6, 0x7b97a2], [0x4a7fb8, 0x36679a], [0x657d99, 0x597187],
  ]),
  tritanopia: new Map([
    [0x9a7446, 0x947244],
    [0xbf693c, 0xa1552a], [0xd6864d, 0xd8a261], [0xab6542, 0x9b593a],
    [0x9c663b, 0x986439], [0xbe8950, 0xc69f62], [0x996b45, 0x956943], [0xbe8956, 0xc89d66],
    [0xba5e40, 0xa24e32], [0xdf8860, 0xe79e72],
    [0xd0611b, 0xb8470b], [0xf29437, 0xfeb24f], [0xe08a34, 0xecb04c], [0xe5a15c, 0xe9a760],
  ]),
};

function swapRB(c: number): number {
  return ((c & 255) << 16) | (c & 0xff00) | ((c >>> 16) & 255);
}

export function terrainPalette(source: Uint32Array, mode: ColorBlindMode): Uint32Array {
  const replacements = substitutions[mode];
  if (!replacements) return source;
  let result = source;
  for (let i = 1; i < source.length; i++) {
    const rgb = replacements.get(swapRB(source[i]!));
    if (rgb === undefined) continue;
    if (result === source) result = source.slice();
    result[i] = 0xff000000 | swapRB(rgb);
  }
  return result;
}
