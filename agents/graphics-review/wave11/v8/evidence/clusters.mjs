// For every >1-LSB diff cluster between two captures: peak pixel colours and whether the "after" colour
// already exists within r<=3 px in "before" (texel shift) or is foreign (possible bleed from a neighbour atlas frame).
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { readPng } from '../../../../../tools/gfx/png.mjs';
const [a, b] = process.argv.slice(2);
let tot = 0, shift = 0, foreign = 0; const foreignList = [];
for (const f of readdirSync(a).filter((f) => f.endsWith('-canvas.png')).sort()) {
  const A = readPng(join(a, f)), B = readPng(join(b, f)), W = A.width, H = A.height;
  const px = (I, x, y) => { const i = (y * W + x) * 4; return [I.data[i], I.data[i + 1], I.data[i + 2]]; };
  const dd = (p, q) => Math.max(...p.map((v, k) => Math.abs(v - q[k])));
  const seen = new Set();
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const k = y * W + x; if (seen.has(k)) continue;
    if (dd(px(A, x, y), px(B, x, y)) <= 1) continue;
    // flood the cluster (8-neighbour, gap 2)
    const st = [[x, y]]; const pts = []; seen.add(k);
    while (st.length) { const [cx, cy] = st.pop(); pts.push([cx, cy]);
      for (let oy = -2; oy <= 2; oy++) for (let ox = -2; ox <= 2; ox++) { const nx = cx + ox, ny = cy + oy; if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue; const nk = ny * W + nx; if (seen.has(nk)) continue; if (dd(px(A, nx, ny), px(B, nx, ny)) > 1) { seen.add(nk); st.push([nx, ny]); } } }
    let pk = pts[0], pd = 0; for (const p of pts) { const d = dd(px(A, ...p), px(B, ...p)); if (d > pd) { pd = d; pk = p; } }
    const ca = px(A, ...pk), cb = px(B, ...pk);
    let best = 999; for (let oy = -4; oy <= 4; oy++) for (let ox = -4; ox <= 4; ox++) { const nx = pk[0] + ox, ny = pk[1] + oy; if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue; best = Math.min(best, dd(px(A, nx, ny), cb)); }
    let bestR = 999; for (let oy = -4; oy <= 4; oy++) for (let ox = -4; ox <= 4; ox++) { const nx = pk[0] + ox, ny = pk[1] + oy; if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue; bestR = Math.min(bestR, dd(px(B, nx, ny), ca)); }
    tot++; if (best <= 6 && bestR <= 6) shift++; else { foreign++; foreignList.push(`${f} @${pk} n=${pts.length} A=${ca} B=${cb} nearestB-in-A=${best} nearestA-in-B=${bestR}`); }
    console.log(`${f.padEnd(30)} cluster@${pk} n=${pts.length} peak=${pd} A=rgb(${ca}) B=rgb(${cb}) B-colour-in-A-nbhd(d)=${best} A-colour-in-B-nbhd(d)=${bestR}`);
  }
}
console.log(`clusters=${tot} texel-shift(both colours present nearby)=${shift} foreign=${foreign}`);
for (const l of foreignList) console.log('FOREIGN', l);
