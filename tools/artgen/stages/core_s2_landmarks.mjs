#!/usr/bin/env node
// Core Sector 2 ("Azure Armada") PixelLab decorative landmark pack builder (task p4):
//   node tools/artgen/stages/core_s2_landmarks.mjs [--preview <dir>]
// Reads cached PixelLab raw candidates from agents/graphics-review/phase1/p1c/raw/p4,
// strips any stray background boxes (e.g. sunken_cruiser), locks every sprite to <= 16 colours
// (zero bullet-band magenta, zero hazard yellow), adds scalloped white surf collars where needed,
// applies unified 45-deg lower-right hard cast shadows (#0b0d1a @ alpha 150 via landmarkShadow.mjs),
// and writes committed assets/sprites/core_s2-landmarks/{landmarks.png,manifest.json}.
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { encodePng, readPng, scaleNearest, writePng } from '../../gfx/png.mjs';
import { buildPaletteEntries, cleanImage, hexToRgb, isForbiddenMagenta, rgbToHsv } from '../clean.mjs';
import { LANDMARK_SHADOW_ALPHA, LANDMARK_SHADOW_HEX, LANDMARK_SHADOW_TIERS, recastSilhouetteShadow, trimAlpha } from '../landmarkShadow.mjs';
import { P4_RAW } from './classic_s8_pixellab.mjs';
import { isMain } from '../../gfx/cli.mjs';

if (isMain(import.meta.url, { values: ['--preview'] })) { // body not indented, to keep blame on this one-off script
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const OUT = join(ROOT, 'assets/sprites/core_s2-landmarks');
const P = JSON.parse(readFileSync(join(ROOT, 'assets/palettes/core_s2.json'), 'utf8'));

const K = P.shared.black;
const SAND = P.atoll.slice(0, 5);    // S0..S4 sunlit golden-coral sand
const SCRUB = P.atoll.slice(5, 10);  // V0..V4 dark emerald palm scrub
const ROCK = P.atoll.slice(10, 14);  // R0..R3 volcanic basalt
const FORT = P.fort.slice(0, 6);     // C0..C5 battleship slate/concrete
const OXIDE = P.fort.slice(6, 10);   // M0..M3 oxide iron / timber
const FOAM = P.sea.slice(10, 12);    // F0..F1 crisp white surf
const SEA_MID = [P.sea[2], P.sea[3], P.sea[7]];
const RED = ['#5a1c1c', '#9c2c24', '#cc4834'];
const IVORY = ['#d6dde4', '#f0f4f8'];
const uniq = (a) => [...new Set(a)];

/** Flood-fill remove stray dark-navy background box pixels connected to the image border. */
function stripBorderDarkBg(img) {
  const { width: W, height: H } = img;
  const data = img.data.slice();
  const isDarkBg = (idx) => {
    const a = data[idx + 3];
    if (a === 0) return true;
    const r = data[idx], g = data[idx + 1], b = data[idx + 2];
    // Dark navy / charcoal box residue (very dark blue-grey, low chroma/luminance)
    return r < 48 && g < 54 && b < 78;
  };
  const seen = new Uint8Array(W * H);
  const q = [];
  const push = (x, y) => {
    const p = y * W + x;
    if (seen[p]) return;
    if (!isDarkBg(p * 4)) return;
    seen[p] = 1;
    q.push(p);
  };
  for (let x = 0; x < W; x++) { push(x, 0); push(x, H - 1); }
  for (let y = 0; y < H; y++) { push(0, y); push(W - 1, y); }
  while (q.length) {
    const p = q.pop();
    const o = p * 4;
    data[o] = 0; data[o + 1] = 0; data[o + 2] = 0; data[o + 3] = 0;
    const x = p % W, y = (p - x) / W;
    if (x > 0) push(x - 1, y);
    if (x + 1 < W) push(x + 1, y);
    if (y > 0) push(x, y - 1);
    if (y + 1 < H) push(x, y + 1);
  }
  return { width: W, height: H, data };
}

/** Add a crisp scalloped opaque white surf collar around sunlit sand atolls (matching Core 2 white surf identity). */
function addWhiteSurfCollar(img) {
  const pad = 3;
  const W = img.width + pad * 2, H = img.height + pad * 2;
  const out = new Uint8Array(W * H * 4);
  const body = new Uint8Array(W * H);
  for (let y = 0; y < img.height; y++) {
    for (let x = 0; x < img.width; x++) {
      const so = (y * img.width + x) * 4;
      if (img.data[so + 3] === 255) {
        body[(y + pad) * W + (x + pad)] = 1;
        out.set(img.data.subarray(so, so + 4), ((y + pad) * W + (x + pad)) * 4);
      }
    }
  }
  const f1 = hexToRgb(FOAM[1]);
  const f0 = hexToRgb(FOAM[0]);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      if (body[y * W + x]) continue;
      let minD = 9;
      for (let dy = -3; dy <= 3; dy++) {
        for (let dx = -3; dx <= 3; dx++) {
          const nx = x + dx, ny = y + dy;
          if (nx >= 0 && nx < W && ny >= 0 && ny < H && body[ny * W + nx]) {
            const d = Math.hypot(dx, dy);
            if (d < minD) minD = d;
          }
        }
      }
      const wave = Math.sin(x * 0.65 + y * 0.55) * 0.55;
      if (minD <= 1.45) out.set([...f1, 255], (y * W + x) * 4);
      else if (minD + wave <= 2.35) out.set([...f0, 255], (y * W + x) * 4);
    }
  }
  return { width: W, height: H, data: out };
}

const SPECS = [
  {
    type: 'lighthouse_atoll',
    src: 'p4_cs2_lm_lighthouse/raw_1.png',
    palette: uniq([K, ...SAND.slice(1), ROCK[1], FORT[1], FORT[3], ...RED, ...IVORY, FOAM[0], FOAM[1]]),
    shadow: LANDMARK_SHADOW_TIERS.medium,
    orphans: 1,
  },
  {
    type: 'lighthouse_pier',
    src: 'p4_cs2_lm_lighthouse/raw_5.png',
    palette: uniq([K, ...SAND.slice(1), ROCK[1], FORT[1], FORT[3], ...RED, ...IVORY, FOAM[0], FOAM[1]]),
    shadow: LANDMARK_SHADOW_TIERS.medium,
    orphans: 1,
  },
  {
    type: 'sea_fort_mole',
    src: 'p4_cs2_lm_sea_fort_mole/raw_0.png',
    palette: uniq([K, ...FORT, ...OXIDE, SAND[2], SAND[3]]),
    shadow: LANDMARK_SHADOW_TIERS.medium,
    orphans: 1,
  },
  {
    type: 'sea_bastion',
    src: 'p4_cs2_lm_sea_fort_mole/raw_3.png',
    palette: uniq([K, ...FORT, ...OXIDE, SAND[2], SAND[3]]),
    shadow: LANDMARK_SHADOW_TIERS.medTall,
    orphans: 1,
  },
  {
    type: 'fort_tower',
    src: 'p4_cs2_lm_sea_fort_mole/raw_8.png',
    palette: uniq([K, ...FORT, ...OXIDE, SAND[2], SAND[3]]),
    shadow: LANDMARK_SHADOW_TIERS.medium,
    orphans: 1,
  },
  {
    type: 'sunken_cruiser',
    src: 'p4_cs2_lm_sunken_cruiser/raw_7.png',
    palette: uniq([K, ...FORT, OXIDE[0], OXIDE[1], OXIDE[2], RED[1], FOAM[0], FOAM[1]]),
    shadow: LANDMARK_SHADOW_TIERS.low,
    orphans: 1,
    stripBg: true,
  },
  {
    type: 'floating_drydock',
    src: 'p4_cs2_lm_floating_drydock/raw_0.png',
    palette: uniq([K, ...FORT, ...OXIDE, ...SEA_MID]),
    shadow: LANDMARK_SHADOW_TIERS.medium,
    orphans: 1,
  },
  {
    type: 'drydock_crates',
    src: 'p4_cs2_lm_floating_drydock/raw_1.png',
    palette: uniq([K, ...FORT, ...OXIDE, ...SEA_MID]),
    shadow: LANDMARK_SHADOW_TIERS.medium,
    orphans: 1,
  },
  {
    type: 'buoy_line',
    src: 'p4_cs2_lm_buoy_line/raw_0.png',
    palette: uniq([K, ...FORT.slice(0, 5), OXIDE[0], OXIDE[1], ...RED, IVORY[1]]),
    shadow: LANDMARK_SHADOW_TIERS.low,
    orphans: 0,
  },
  {
    type: 'buoy_boom',
    src: 'p4_cs2_lm_buoy_line/raw_10.png',
    palette: uniq([K, ...FORT.slice(0, 5), OXIDE[0], OXIDE[1], ...RED, IVORY[1]]),
    shadow: LANDMARK_SHADOW_TIERS.low,
    orphans: 0,
  },
  {
    type: 'atoll_wharf',
    src: 'p4_cs2_lm_atoll_wharf/raw_2.png',
    palette: uniq([K, ...SAND.slice(1), ...SCRUB.slice(1), OXIDE[0], OXIDE[1], OXIDE[2]]),
    shadow: LANDMARK_SHADOW_TIERS.lowMed,
    orphans: 1,
    surfCollar: true,
  },
  {
    type: 'atoll_cay',
    src: 'p4_cs2_lm_atoll_wharf/raw_6.png',
    palette: uniq([K, ...SAND.slice(1), ...SCRUB.slice(1), ROCK[1], ROCK[2], OXIDE[0], OXIDE[1], OXIDE[2]]),
    shadow: LANDMARK_SHADOW_TIERS.lowMed,
    orphans: 1,
    surfCollar: true,
  },
];

function cleanLandmark(spec) {
  let rawImg = readPng(join(P4_RAW, spec.src));
  if (spec.stripBg) rawImg = stripBorderDarkBg(rawImg);
  const trimmed = trimAlpha(rawImg);
  const palEntries = buildPaletteEntries(spec.palette);
  const res = cleanImage(trimmed, {
    targetW: trimmed.width,
    targetH: trimmed.height,
    paletteEntries: palEntries,
    seamless: false,
    seamBlendPx: 0,
    orphanPasses: spec.orphans,
    selectiveOutline: false,
  });
  let body = res.image;
  if (spec.surfCollar) body = addWhiteSurfCollar(body);
  const shadowed = recastSilhouetteShadow(body, spec.shadow);

  // Strict Core S2 validation: <= 16 opaque colours, zero bullet-band, zero hazard yellow,
  // shadow pixels strictly #0b0d1a @ 150, never named hangar/bunker/depot/battery.
  if (/hangar|bunker|depot|battery/.test(spec.type)) throw new Error(`forbidden landmark name: ${spec.type}`);
  const cols = new Set();
  let shadowPx = 0;
  for (let i = 0; i < shadowed.data.length; i += 4) {
    const a = shadowed.data[i + 3];
    if (a === 0) continue;
    const r = shadowed.data[i], g = shadowed.data[i + 1], b = shadowed.data[i + 2];
    const hex = `#${[r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
    if (a < 255) {
      if (hex !== LANDMARK_SHADOW_HEX || a !== LANDMARK_SHADOW_ALPHA) {
        throw new Error(`${spec.type}: unexpected shadow pixel ${hex}@${a}`);
      }
      shadowPx++;
      continue;
    }
    if (isForbiddenMagenta(r, g, b)) throw new Error(`${spec.type}: forbidden magenta ${hex}`);
    const { h, s, v } = rgbToHsv(r, g, b);
    if (h >= 40 && h <= 62 && s > 0.6 && v > 0.7) throw new Error(`${spec.type}: hazard yellow ${hex}`);
    cols.add(hex);
  }
  if (cols.size > 16) throw new Error(`${spec.type}: ${cols.size} opaque colours > 16`);
  if (shadowPx <= 20) throw new Error(`${spec.type}: too few shadow pixels (${shadowPx})`);
  return { type: spec.type, img: shadowed, colors: cols.size, shadowPx };
}

const built = SPECS.map(cleanLandmark);

const GAP = 2;
const MAX_W = 380;
let cx = GAP, cy = GAP, rowH = 0;
const placed = built.map((b) => {
  if (cx + b.img.width + GAP > MAX_W) { cx = GAP; cy += rowH + GAP; rowH = 0; }
  const p = { ...b, x: cx, y: cy, w: b.img.width, h: b.img.height };
  cx += b.img.width + GAP;
  rowH = Math.max(rowH, b.img.height);
  return p;
});
const sheetW = Math.max(...placed.map((p) => p.x + p.w)) + GAP;
const sheetH = cy + rowH + GAP;
const sheet = { width: sheetW, height: sheetH, data: new Uint8Array(sheetW * sheetH * 4) };
for (const p of placed) {
  for (let y = 0; y < p.h; y++) {
    sheet.data.set(p.img.data.subarray(y * p.w * 4, (y + 1) * p.w * 4), ((p.y + y) * sheetW + p.x) * 4);
  }
}

mkdirSync(OUT, { recursive: true });
const pngBuf = encodePng(sheet);
writeFileSync(join(OUT, 'landmarks.png'), pngBuf);
const manifest = {
  version: 1,
  generator: 'tools/artgen/stages/core_s2_landmarks.mjs (p4 PixelLab)',
  image: 'landmarks.png',
  imageSha256: createHash('sha256').update(pngBuf).digest('hex'),
  note: 'Decorative Core Sector 2 (Azure Armada) PixelLab open-ocean naval set-pieces: sunlit golden sand lighthouse atolls, armored sea-fort moles & bastions, sunken naval cruiser, floating drydocks, channel buoy lines, and palm-wharf sand atolls. Top-left anchored, hard cast shadow #0b0d1a @ 150.',
  sprites: placed.map((p) => ({
    id: `v8p_lm_cs2_${p.type}`,
    x: p.x,
    y: p.y,
    w: p.w,
    h: p.h,
    anchorX: 0,
    anchorY: 0,
    layer: 'L0_Terrain',
    pixelScale: 1,
    silhouette: false,
    tags: ['landmark', 'decorative', 'core_s2', p.type],
    colors: p.colors,
  })),
};
writeFileSync(join(OUT, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);

const args = process.argv.slice(2);
if (args.includes('--preview')) {
  const dir = resolve(args[args.indexOf('--preview') + 1]);
  mkdirSync(dir, { recursive: true });
  writePng(join(dir, 'core_s2-landmarks-2x.png'), scaleNearest(sheet, 2));
}
console.log(`${manifest.sprites.length} Core S2 landmarks -> ${OUT}/landmarks.png (${sheetW}x${sheetH})`);
for (const p of placed) console.log(`  v8p_lm_cs2_${p.type}: ${p.w}x${p.h}, ${p.colors} cols, ${p.shadowPx} sh px`);
}
