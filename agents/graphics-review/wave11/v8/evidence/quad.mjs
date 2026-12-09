// quad.mjs out.png a.png b.png c.png d.png : 1/3-scale 2x2 grid (base-ok, base-fail / head-ok, head-fail)
import { readPng, writePng, resampleNearest } from '../../../../../tools/gfx/png.mjs';
const [out, ...ins] = process.argv.slice(2);
const ims = ins.map((p) => resampleNearest(readPng(p), 270, 360));
const W = 274 * ims.length, H = 360, o = { width: W, height: H, data: new Uint8ClampedArray(W * H * 4).fill(255) };
ims.forEach((im, k) => { for (let y = 0; y < H; y++) for (let x = 0; x < 270; x++) { const s = (y * 270 + x) * 4, d = (y * W + x + k * 274) * 4; for (let c = 0; c < 4; c++) o.data[d + c] = im.data[s + c]; } });
writePng(out, o);
