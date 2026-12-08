// Stage kit loader: cleaned PixelLab tiles (organic bases, Wang corner sets) in the JSON index format of
// assets/tiles/pilot-p/classic_s2.json (`tiles[]`: id, x, y, w, h, material, variant, kind 'base' | 'transition' |
// 'animation', transitionPair '<lower>_<upper>', maskBits NW=1 NE=2 SW=4 SE=8 set = upper) plus its PNG sheet.
// Every pixel is locked to a stage palette code: by exact colour match against the stage palette (default), through an
// explicit `lock` list (hex per lock index, mapped by `lockCode(index)`), or, with `nearest: true`, to the nearest
// palette colour (RGB distance) for kits that were not palette-locked when cleaned.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { readPng } from '../../gfx/png.mjs';

/** `remap(code)` runs on every locked pixel (the assembler turns sea-ramp colours into plain water). */
export function loadKit(root, spec, P, remap = (c) => c) {
  const indexPath = join(root, spec.index);
  const index = JSON.parse(readFileSync(indexPath, 'utf8'));
  const img = readPng(join(dirname(indexPath), spec.image ?? index.image));
  const lookup = spec.lock
    ? new Map(spec.lock.map((h, i) => [h.slice(0, 7).toLowerCase(), spec.lockCode(i)]))
    : new Map(P.hex.slice(1).map((h, i) => [h.slice(0, 7).toLowerCase(), i + 1]));
  const nearest = (r, g, b) => {
    let best = 0, bd = Infinity;
    for (let c = 1; c < P.rgb.length; c++) {
      const [pr, pg, pb] = P.rgb[c];
      const d = (pr - r) ** 2 + (pg - g) ** 2 + (pb - b) ** 2;
      if (d < bd) { bd = d; best = c; }
    }
    return best;
  };
  const tiles = new Map();
  for (const t of index.tiles) {
    if (t.kind === 'decal' || t.ground === 'overlay') continue; // w9: alpha decals / overlays (Stage 9 floes, pipe overlays) are not tiles
    if ((t.w ?? 16) !== 16 || (t.h ?? 16) !== 16) throw new Error(`${t.id}: kit tiles must be 16 x 16`);
    const codes = new Uint8Array(256);
    for (let p = 0; p < 256; p++) {
      const o = ((t.y + (p >> 4)) * img.width + t.x + (p & 15)) * 4;
      const hex = `#${[0, 1, 2].map((c) => img.data[o + c].toString(16).padStart(2, '0')).join('')}`;
      let code = lookup.get(hex);
      if ((code === undefined || code === 0) && spec.nearest) code = nearest(img.data[o], img.data[o + 1], img.data[o + 2]);
      if (code === undefined || code === 0) throw new Error(`${t.id}: colour ${hex} not in the ${spec.lock ? 'kit lock' : 'stage palette'}`);
      codes[p] = remap(code);
    }
    tiles.set(t.id, codes);
  }
  const entries = index.tiles;
  return {
    index,
    has: (id) => tiles.has(id),
    /** Copy of tile `id`'s codes. */
    tile(id) {
      const t = tiles.get(id);
      if (!t) throw new Error(`kit tile ${id} missing`);
      return t.slice();
    },
    /** Ids of the base tiles of `material`, by variant. */
    bases: (material) => entries.filter((e) => e.kind === 'base' && e.material === material).sort((a, b) => a.variant - b.variant).map((e) => e.id),
    /** Copy of the Wang corner tile of `pair` ('<lower>_<upper>') with corner mask `mask` (1..14). */
    wang(pair, mask) {
      const id = `wang_${pair}_m${String(mask).padStart(2, '0')}`;
      if (tiles.has(id)) return tiles.get(id).slice();
      const e = entries.find((x) => x.kind === 'transition' && x.transitionPair === pair && x.maskBits === mask);
      if (!e) throw new Error(`kit has no Wang tile ${pair} mask ${mask}`);
      return tiles.get(e.id).slice();
    },
  };
}
