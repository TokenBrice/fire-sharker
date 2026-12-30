#!/usr/bin/env node
// u4 (Track S) mask drafting aid: rasterizes a unit's planform, given as layered polygons/ellipses in unit-local
// logical px (nose toward -y, origin at the sprite anchor), into the flat-material `grid:` of its authoring masks
// `<base>_m00` (0 deg), `_m01` (22.5 deg CW) and `_m02` (45 deg CW) with 8x8 supersampling. Only the grid block is
// rewritten; hand corrections live in each mask's `patch:` / `overrides:` blocks and survive a redraft. The masks
// (not this script) are the source of truth: frames d00..d15 re-light them with `relight: aircraftTopLeft`.
//   node tools/pixelmask/draft-masks.mjs tools/pixelmask/c-small/drafts/<unit>.mjs
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { resolve, dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { isMain } from '../gfx/cli.mjs';

if (isMain(import.meta.url)) { // body not indented, to keep blame on this one-off script
const specPath = resolve(process.argv[2]);
const spec = (await import(pathToFileURL(specPath).href)).default;
const outDir = resolve(dirname(specPath), '..');

/** Point-in-polygon (even-odd). */
function inPoly(pts, x, y) {
  let c = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i], [xj, yj] = pts[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}
/** Expand mirrored shapes (x -> -x) and return a hit-test list, later entries on top. */
function shapes() {
  const out = [];
  for (const s of spec.shapes) {
    const variants = s.mirror ? [1, -1] : [1];
    for (const m of variants) {
      if (s.poly) {
        const pts = s.poly.map(([x, y]) => [x * m, y]);
        out.push({ mat: s.mat, hit: (x, y) => inPoly(pts, x, y), weight: s.weight ?? 1 });
      } else if (s.ellipse) {
        const [cx, cy, rx, ry] = s.ellipse;
        out.push({ mat: s.mat, hit: (x, y) => ((x - cx * m) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1, weight: s.weight ?? 1 });
      }
    }
  }
  return out;
}

function raster(deg) {
  const list = shapes();
  const { w, h, ax, ay } = spec.canvas;
  const a = (deg * Math.PI) / 180, ca = Math.cos(a), sa = Math.sin(a);
  const N = 8, rows = [];
  for (let y = 0; y < h; y++) {
    let row = '';
    for (let x = 0; x < w; x++) {
      const cnt = new Map();
      let op = 0;
      for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
        const px = x + (i + 0.5) / N - ax, py = y + (j + 0.5) / N - ay;
        // inverse of a clockwise rotation (screen y down)
        const lx = px * ca + py * sa, ly = -px * sa + py * ca;
        let top = null;
        for (const s of list) if (s.hit(lx, ly)) top = s;
        if (top) { op++; cnt.set(top.mat, (cnt.get(top.mat) ?? 0) + top.weight); }
      }
      if (op < N * N * (spec.coverage ?? 0.42)) { row += '.'; continue; }
      let best = '.', bc = -1;
      for (const [m, c] of cnt) if (c > bc) { bc = c; best = m; }
      row += best;
    }
    rows.push(row);
  }
  return rows;
}

for (const [suffix, deg] of spec.angles ?? [['m00', 0], ['m01', 22.5], ['m02', 45]]) {
  const p = join(outDir, `${spec.base}_${suffix}.pm`);
  const rows = raster(deg);
  const gridText = 'grid:\n' + rows.map((r) => '  ' + r).join('\n') + '\n';
  let text;
  if (existsSync(p)) {
    const s = readFileSync(p, 'utf8');
    const gi = s.indexOf('grid:');
    const after = s.slice(gi + 5);
    const next = after.search(/\n(patch:|overrides:)/);
    text = s.slice(0, gi) + gridText + (next >= 0 ? after.slice(next + 1) : '');
  } else {
    const legend = Object.entries(spec.legend).map(([k, v]) => `  ${k} = ${v}`).join('\n');
    text = `id: ${spec.base}_${suffix}\nlayer: L3_AirUnits\nanchor: ${spec.canvas.ax}, ${spec.canvas.ay}\nsilhouette: true\ntags: mask\n\n` +
      `# u4 ${spec.tag}: flat-material authoring mask at ${deg} deg CW (drafted by draft-masks.mjs from drafts/${spec.base}.mjs,\n` +
      `# hand corrections below the grid). Re-lit into the d-frames; never packed.\n\nlegend:\n  . = transparent\n${legend}\n\n${gridText}`;
  }
  writeFileSync(p, text);
  console.log(`${p}\n${rows.join('\n')}\n`);
}
}
