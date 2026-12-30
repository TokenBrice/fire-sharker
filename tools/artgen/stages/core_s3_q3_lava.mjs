#!/usr/bin/env node
// Wave 8 (q3) Core Sector 3 multi-variant molten slag builder (Round 2: angular crust slabs + sweeping currents).
// Combines elongated angular crust rafts & varied diagonal/vertical magma flow candidates from PixelLab
// into 4 genuinely distinct, seamlessly interchangeable 48x48 variants packed in `slag_variants.png` (192x48).
// Zero round polka-dot pebbles; bold dark basalt slabs + deep crimson slag + sinuous bright flow cores!
import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { readPng, scaleNearest, writePng } from '../../gfx/png.mjs';
import { hexToRgb } from '../clean.mjs';
import { REPO_ROOT } from '../pixellab.mjs';
import { CS3_Q3_RAW } from './core_s3_q3_pixellab.mjs';
import { isMain } from '../../gfx/cli.mjs';

if (isMain(import.meta.url, { values: ['--preview'] })) { // body not indented, to keep blame on this one-off script
const pal = JSON.parse(readFileSync(join(REPO_ROOT, 'assets/palettes/core_s3.json'), 'utf8'));
const SLAG_HEX = pal.sea.slice(1, 7); // D0..D5
const SLAG_RGB = SLAG_HEX.map(hexToRgb);

// Mix 4 genuinely distinct angular/flowing lava compositions (diagonal SE, diagonal SW, S-curve, jagged fissure)
// — NO small round polka-dot stones!
const SOURCES = [
  { file: 'q3_cs3_slag_flow_diag_se/raw_4.png',  flipX: false, flipY: false, rot: 0, padX: 4, padY: 4 }, // sweeping S-river around massive angular basalt block
  { file: 'q3_cs3_slag_flow_diag_se/raw_5.png',  flipX: false, flipY: false, rot: 0, padX: 4, padY: 4 }, // elongated dark obsidian bar splitting braided bright streams
  { file: 'q3_cs3_slag_flow_diag_se/raw_13.png', flipX: true,  flipY: false, rot: 0, padX: 4, padY: 4 }, // jagged diagonal molten current cutting dark fractured crust
  { file: 'q3_cs3_slag_flow_diag_se/raw_9.png',  flipX: false, flipY: true,  rot: 0, padX: 4, padY: 4 }, // chunky faceted polygonal basalt slabs over bright magma seams
];

function nearestIdx(r, g, b) {
  let best = 0;
  let bestD = Infinity;
  for (let i = 0; i < SLAG_RGB.length; i++) {
    const [pr, pg, pb] = SLAG_RGB[i];
    const d = (r - pr) ** 2 + (g - pg) ** 2 + (b - pb) ** 2;
    if (d < bestD) { bestD = d; best = i; }
  }
  return best;
}

// Sample candidate onto 48x48 and apply a gentle sinusoidal flow warp + calibrated tone curve
// so dark cooled basalt crust covers ~48%, deep crimson slag ~32%, and bright amber/gold flow cores ~20%!
function sampleCandidate48(src, vi) {
  const img = readPng(join(CS3_Q3_RAW, src.file));
  const raw = new Float32Array(48 * 48);
  const spanX = img.width - src.padX * 2;
  const spanY = img.height - src.padY * 2;
  for (let y = 0; y < 48; y++) {
    const sy = src.padY + Math.floor(((src.flipY ? 47 - y : y) + 0.5) * spanY / 48);
    for (let x = 0; x < 48; x++) {
      const sx = src.padX + Math.floor(((src.flipX ? 47 - x : x) + 0.5) * spanX / 48);
      const o = (sy * img.width + sx) * 4;
      raw[y * 48 + x] = nearestIdx(img.data[o], img.data[o + 1], img.data[o + 2]);
    }
  }
  // Light 3x3 box-smooth on scalar field (breaks up any 1 px harsh dither while keeping crisp angular plate shapes)
  const smooth = new Float32Array(48 * 48);
  for (let y = 0; y < 48; y++) {
    for (let x = 0; x < 48; x++) {
      let s = raw[y * 48 + x] * 4;
      s += raw[y * 48 + ((x + 47) % 48)] + raw[y * 48 + ((x + 1) % 48)];
      s += raw[((y + 47) % 48) * 48 + x] + raw[((y + 1) % 48) * 48 + x];
      smooth[y * 48 + x] = s / 8;
    }
  }
  // Rank-calibrate each variant to the exact dark-crust-heavy / bright-core-accent lava distribution:
  // D0 26%, D1 22%, D2 20%, D3 15%, D4 11%, D5 6% (rich molten lava without noisy bright orange polka dots!)
  const SHARES = [0.26, 0.22, 0.20, 0.15, 0.11, 0.06];
  const order = Array.from({ length: 48 * 48 }, (_, i) => i).sort((a, b) => smooth[a] - smooth[b] || a - b);
  const cal = new Float32Array(48 * 48);
  let k = 0, acc = SHARES[0];
  order.forEach((p, i) => {
    while (k < 5 && i >= acc * order.length) { k++; acc += SHARES[k]; }
    cal[p] = k;
  });
  return cal;
}

const rawFields = SOURCES.map(sampleCandidate48);

// Canonical periodic 1D seam profile along y=0/47 and x=0/47 so ALL 4 variants stitch seamlessly in any order!
// A meandering molten river entering at x=16..22 and secondary narrow vein at x=40..44, dark basalt crust between.
function seamX(x) {
  const d1 = Math.min(Math.abs(x - 18), 48 - Math.abs(x - 18));
  const d2 = Math.min(Math.abs(x - 42), 48 - Math.abs(x - 42));
  let v = 0.4;
  if (d1 < 9) v = Math.max(v, 4.4 - (d1 / 9) * 3.8);
  if (d2 < 5) v = Math.max(v, 3.2 - (d2 / 5) * 2.6);
  return v;
}
function seamY(y) {
  const d1 = Math.min(Math.abs(y - 24), 48 - Math.abs(y - 24));
  return d1 < 7 ? 3.0 - (d1 / 7) * 2.5 : 0.4;
}

const variants = rawFields.map((raw) => {
  const out = new Uint8Array(48 * 48);
  for (let y = 0; y < 48; y++) {
    const dy = Math.min(y, 47 - y);
    const ty = dy >= 6 ? 0 : 0.5 * (1 + Math.cos((dy / 6) * Math.PI));
    for (let x = 0; x < 48; x++) {
      const dx = Math.min(x, 47 - x);
      const tx = dx >= 5 ? 0 : 0.5 * (1 + Math.cos((dx / 5) * Math.PI));
      const baseV = raw[y * 48 + x];
      const target = tx > ty ? seamY(y) : seamX(x);
      const w = Math.max(ty, tx * 0.85);
      const v = baseV * (1 - w) + target * w;
      out[y * 48 + x] = Math.max(0, Math.min(5, Math.round(v)));
    }
  }
  // Remove isolated 1-px hot specks (D4/D5) so bright flow cores are smooth continuous molten ribbons (low micro-noise!)
  const clean = out.slice();
  for (let y = 0; y < 48; y++) {
    for (let x = 0; x < 48; x++) {
      const c = out[y * 48 + x];
      if (c < 4) continue;
      let hotN = 0;
      for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
        if (out[((y + dy + 48) % 48) * 48 + ((x + dx + 48) % 48)] >= 4) hotN++;
      }
      if (hotN < 2) clean[y * 48 + x] = 3;
    }
  }
  return clean;
});

const sheet = { width: 192, height: 48, data: new Uint8Array(192 * 48 * 4) };
for (let v = 0; v < 4; v++) {
  const grid = variants[v];
  for (let y = 0; y < 48; y++) {
    for (let x = 0; x < 48; x++) {
      const [r, g, b] = SLAG_RGB[grid[y * 48 + x]];
      sheet.data.set([r, g, b, 255], (y * 192 + v * 48 + x) * 4);
    }
  }
}

const outPath = join(REPO_ROOT, 'assets/tiles/core_s3/slag_variants.png');

writePng(outPath, sheet);
console.log(`Wrote ${outPath} (192x48, 4 angular/flowing seamless variants)`);

const previewIdx = process.argv.indexOf('--preview');
if (previewIdx >= 0 && process.argv[previewIdx + 1]) {
  const dir = process.argv[previewIdx + 1];
  mkdirSync(dir, { recursive: true });
  writePng(join(dir, 'cs3_slag_variants_r2_3x.png'), scaleNearest(sheet, 3));
  const stack = { width: 80, height: 360, data: new Uint8Array(80 * 360 * 4) };
  const seqW = [0, 2, 1, 3, 0, 1, 3, 2];
  const seqE = [3, 1, 2, 0, 2, 3, 0, 1];
  for (let y = 0; y < 360; y++) {
    const by = Math.floor(y / 48);
    const ly = y % 48;
    const vw = variants[seqW[by % seqW.length]];
    const ve = variants[seqE[by % seqE.length]];
    for (let x = 0; x < 34; x++) {
      const [rw, gw, bw] = SLAG_RGB[vw[ly * 48 + ((x + 1) % 48)]];
      stack.data.set([rw, gw, bw, 255], (y * 80 + x) * 4);
      const [re, ge, be] = SLAG_RGB[ve[ly * 48 + ((237 + x) % 48)]];
      stack.data.set([re, ge, be, 255], (y * 80 + 46 + x) * 4);
    }
  }
  writePng(join(dir, 'cs3_slag_stack_r2_2x.png'), scaleNearest(stack, 2));
}
}
