// Compare two capture dirs (*-canvas.png): count differing px, bbox, max channel delta, LSB-only count.
// usage: node diffcap.mjs <dirA> <dirB> [--json out.json] [--crops outdir]
import { readdirSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { readPng, writePng, resampleNearest } from '../../../../../tools/gfx/png.mjs';
const [a, b] = process.argv.slice(2);
const jsonOut = process.argv.includes('--json') ? process.argv[process.argv.indexOf('--json') + 1] : null;
const cropDir = process.argv.includes('--crops') ? process.argv[process.argv.indexOf('--crops') + 1] : null;
const match = process.argv.includes('--match') ? process.argv[process.argv.indexOf('--match') + 1] : '-canvas.png';
const rows = [];
for (const f of readdirSync(a).filter((f) => f.endsWith(match)).sort()) {
  if (!existsSync(join(b, f))) { rows.push({ f, missing: true }); continue; }
  const A = readPng(join(a, f)), B = readPng(join(b, f));
  if (A.width !== B.width || A.height !== B.height) { rows.push({ f, sizeDiff: true }); continue; }
  let n = 0, lsb = 0, maxd = 0, x0 = 1e9, y0 = 1e9, x1 = -1, y1 = -1; const pts = [];
  for (let i = 0; i < A.data.length; i += 4) {
    let d = 0; for (let c = 0; c < 4; c++) d = Math.max(d, Math.abs(A.data[i + c] - B.data[i + c]));
    if (d) { n++; if (d <= 1) lsb++; else { const p = i >> 2, x = p % A.width, y = (p / A.width) | 0; pts.push([x, y, d]); x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); } maxd = Math.max(maxd, d); }
  }
  const row = { f, n, lsb, big: n - lsb, maxd, bbox: x1 >= 0 ? [x0, y0, x1, y1] : null, sample: pts.slice(0, 6) };
  rows.push(row);
  if (cropDir && row.bbox && rows.filter((r) => r.big > 0).length <= 4) {
    const cx = Math.max(0, x0 - 12), cy = Math.max(0, y0 - 12), w = Math.min(A.width - cx, x1 - x0 + 25), h = Math.min(A.height - cy, y1 - y0 + 25);
    for (const [tag, img] of [['A', A], ['B', B]]) writePng(join(cropDir, f.replace('.png', `-${tag}-x6.png`)), resampleNearest(img, w * 6, h * 6, { x: cx, y: cy, w, h }));
    const D = { width: A.width, height: A.height, data: new Uint8ClampedArray(A.data.length) };
    for (let i = 0; i < A.data.length; i += 4) { let d = 0; for (let c = 0; c < 3; c++) d = Math.max(d, Math.abs(A.data[i + c] - B.data[i + c])); D.data[i] = d ? 255 : A.data[i] >> 2; D.data[i + 1] = d > 1 ? 0 : A.data[i + 1] >> 2; D.data[i + 2] = d > 1 ? 0 : A.data[i + 2] >> 2; D.data[i + 3] = 255; }
    writePng(join(cropDir, f.replace('.png', `-diff-x6.png`)), resampleNearest(D, w * 6, h * 6, { x: cx, y: cy, w, h }));
  }
}
const ident = rows.filter((r) => r.n === 0).length;
for (const r of rows) console.log(r.f.padEnd(34), r.missing ? 'MISSING' : `n=${r.n} lsb=${r.lsb} big=${r.big} maxd=${r.maxd} bbox=${JSON.stringify(r.bbox)}`);
console.log(`identical ${ident}/${rows.length}; with >1 LSB diffs: ${rows.filter((r) => r.big > 0).length}; LSB-only: ${rows.filter((r) => r.n > 0 && r.big === 0).length}`);
if (jsonOut) writeFileSync(jsonOut, JSON.stringify(rows, null, 1));
