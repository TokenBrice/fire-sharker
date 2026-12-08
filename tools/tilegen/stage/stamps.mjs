// Stamp layer (v0.8 wave 3, task w6): large pre-drawn RGBA shapes (dune crescents, ridges) placed by a stage's
// `landPass` on the whole-stage code raster. Opaque stamp pixels replace the ground; transparent ones keep it.
// Stamp sheets: `{ image, stamps: [{ id, x, y, w, h }] }` (e.g. assets/tiles/classic_s6/dunes.json); every opaque
// pixel must be an exact stage-palette colour. Raster row R = worldY + 8 (south first): a stamp's top row lies at the
// highest R. Placement is deterministic: candidates on a jittered grid, first fit wins, no overlap, all opaque
// pixels (dilated by `margin`) on ground that `canStamp(code, x, R)` accepts.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { readPng } from '../../gfx/png.mjs';
import { hash } from './lattice.mjs';

/** Load a stamp sheet as palette codes (0 = transparent). Returns [{ id, w, h, codes, area }]. */
export function loadStamps(root, index, P) {
  const json = JSON.parse(readFileSync(join(root, index), 'utf8'));
  const img = readPng(join(dirname(join(root, index)), json.image));
  const lookup = new Map(P.hex.slice(1).map((h, i) => [h.slice(0, 7).toLowerCase(), i + 1]));
  return json.stamps.map((s) => {
    const codes = new Uint8Array(s.w * s.h);
    let area = 0;
    for (let y = 0; y < s.h; y++) for (let x = 0; x < s.w; x++) {
      const o = ((s.y + y) * img.width + s.x + x) * 4;
      if (img.data[o + 3] < 128) continue;
      const hex = `#${[0, 1, 2].map((k) => img.data[o + k].toString(16).padStart(2, '0')).join('')}`;
      const code = lookup.get(hex);
      if (!code) throw new Error(`${index} ${s.id}: colour ${hex} not in the stage palette`);
      codes[y * s.w + x] = code;
      area++;
    }
    return { id: s.id, kind: s.kind, w: s.w, h: s.h, codes, area };
  });
}

/**
 * Place stamps on raster `r` (W x H codes). opts: { pick(i, j) -> stamp | null (candidate cell i, j), cell: [cw, ch]
 * candidate grid (px), jitter (px), tries (jittered positions per cell; first fit wins), margin (px clear ground round every opaque pixel), canStamp(code, x, R),
 * avoid: [{ x0, y0, x1, y1 }] raster-space boxes (R0 <= R1) to keep clear, salt }.
 * Returns the placed stamps [{ id, x, R }] (x of the left column, R of the top row).
 */
export function placeStamps(r, W, H, opts) {
  const { pick, cell: [cw, ch], jitter = 0, tries = 1, margin = 4, canStamp, avoid = [], salt = 0 } = opts;
  const taken = new Uint8Array(W * H);
  const placed = [];
  for (let j = 0; j * ch < H; j++) for (let i = 0; i * cw < W; i++) {
    const s = pick(i, j);
    if (!s) continue;
    for (let k = 0; k < tries; k++) {
    const x0 = Math.round(i * cw + (hash(i, j, salt + 1 + k * 7) - 0.5) * 2 * jitter);
    const Rtop = Math.round(j * ch + s.h + (hash(i, j, salt + 2 + k * 7) - 0.5) * 2 * jitter);
    if (x0 < -s.w / 3 || x0 + s.w > W + s.w / 3 || Rtop - s.h + 1 < 0 || Rtop >= H) continue;
    if (avoid.some((b) => x0 <= b.x1 && x0 + s.w - 1 >= b.x0 && Rtop - s.h + 1 <= b.y1 && Rtop >= b.y0)) continue;
    let ok = true;
    for (let y = 0; y < s.h && ok; y++) for (let x = 0; x < s.w && ok; x++) {
      if (!s.codes[y * s.w + x]) continue;
      for (let dy = -margin; dy <= margin && ok; dy += margin || 1) for (let dx = -margin; dx <= margin && ok; dx += margin || 1) {
        const X = x0 + x + dx, R = Rtop - y - dy;
        if (X < 0 || X >= W || R < 0 || R >= H) continue;
        if (taken[R * W + X] || !canStamp(r[R * W + X], X, R)) ok = false;
      }
    }
    if (!ok) continue;
    for (let y = 0; y < s.h; y++) for (let x = 0; x < s.w; x++) {
      const v = s.codes[y * s.w + x];
      const X = x0 + x, R = Rtop - y;
      if (!v || X < 0 || X >= W || R < 0 || R >= H) continue;
      r[R * W + X] = v;
    }
    for (let y = -margin; y < s.h + margin; y++) for (let x = -margin; x < s.w + margin; x++) {
      const X = x0 + x, R = Rtop - y;
      if (X >= 0 && X < W && R >= 0 && R < H) taken[R * W + X] = 1;
    }
    placed.push({ id: s.id, x: x0, R: Rtop });
    break;
    }
  }
  return placed;
}
