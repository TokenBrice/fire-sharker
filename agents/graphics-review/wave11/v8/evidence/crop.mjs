// crop.mjs <A.png> <B.png> x y w h k out.png : side-by-side A | B | diff-mask (red = >1 LSB), nearest-scaled by k
import { readPng, writePng, resampleNearest } from '../../../../../tools/gfx/png.mjs';
const [pa, pb, xs, ys, ws, hs, ks, out] = process.argv.slice(2); const [x, y, w, h, k] = [xs, ys, ws, hs, ks].map(Number);
const A = readPng(pa), B = readPng(pb);
const ca = resampleNearest(A, w * k, h * k, { x, y, w, h }), cb = resampleNearest(B, w * k, h * k, { x, y, w, h });
const D = { width: A.width, height: A.height, data: new Uint8ClampedArray(A.data.length) };
for (let i = 0; i < A.data.length; i += 4) { let d = 0; for (let c = 0; c < 3; c++) d = Math.max(d, Math.abs(A.data[i + c] - B.data[i + c])); const g = A.data[i] * 0.3 + A.data[i + 1] * 0.5 + A.data[i + 2] * 0.2; D.data[i] = d > 1 ? 255 : g * 0.4; D.data[i + 1] = d > 1 ? 0 : g * 0.4; D.data[i + 2] = d > 1 ? 0 : g * 0.4; D.data[i + 3] = 255; }
const cd = resampleNearest(D, w * k, h * k, { x, y, w, h });
const W = w * k * 3 + 8, H = h * k, o = { width: W, height: H, data: new Uint8ClampedArray(W * H * 4).fill(255) };
for (const [img, ox] of [[ca, 0], [cb, w * k + 4], [cd, 2 * w * k + 8]]) for (let yy = 0; yy < H; yy++) for (let xx = 0; xx < w * k; xx++) { const s = (yy * w * k + xx) * 4, d = (yy * W + xx + ox) * 4; for (let c = 0; c < 4; c++) o.data[d + c] = img.data[s + c]; }
writePng(out, o);
