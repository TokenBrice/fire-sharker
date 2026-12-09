// Classic Stage 5 decorative landmark pack (task g5): ids v8p_lm_s5_*, schema-v1 manifest + PNG.
//   node tools/artgen/stages/classic_s5_landmarks.mjs
// Writes assets/sprites/classic_s5-landmarks/{manifest.json,landmarks.png}. Deterministic given the raw PixelLab cache.
// All 8 pieces are image-generated (PixelLab v2 Pro) then deterministically cleaned, palette-locked (<= 16 colours,
// no forbidden magenta, no hazard yellow), selective-outlined, and given the unified 45-deg lower-right hard cast shadow
// (#0b0d1a @ alpha 150) via tools/artgen/landmarkShadow.mjs.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { readPng, writePng, scaleNearest } from '../../gfx/png.mjs';
import { buildPaletteEntries, cleanImage, isForbiddenMagenta, rgbToHsv } from '../clean.mjs';
import { LANDMARK_SHADOW_ALPHA, LANDMARK_SHADOW_HEX, LANDMARK_SHADOW_TIERS, recastSilhouetteShadow } from '../landmarkShadow.mjs';
import { REPO_ROOT } from '../pixellab.mjs';
import { G5_RAW } from './classic_s5_pixellab.mjs';

const PAL_PATH = 'assets/palettes/classic_s5.json';
const P = JSON.parse(readFileSync(join(REPO_ROOT, PAL_PATH), 'utf8'));
const K = P.shared.black;
const OLIVE = P.olive.slice(0, 5);
const REDEARTH = P.earth.slice(0, 4);
const LIMESTONE = P.earth.slice(4, 8);
const SANDBAG = P.earth.slice(8, 12);
const ROOF = P.base.slice(0, 4);
const PAVING = P.base.slice(4, 9);
const CAMO = P.base.slice(9, 11);
const { terracotta: TERRA, plaster: PLASTER, canvas: CANVAS, brick_red: BRED, steel: STEEL, truck_olive: TRUCK } = P.structures;

const uniq = (a) => [...new Set(a)];

const PIECES = [
  {
    type: 'hq_villa',
    raw: 'g5_lm_hq_villa/raw_9.png',
    shadow: LANDMARK_SHADOW_TIERS.medium,
    colors: [K, ...TERRA, ...PLASTER, ...OLIVE.slice(0, 4)],
    orphans: 0,
  },
  {
    type: 'water_tank',
    raw: 'g5_lm_water_tank/raw_6.png',
    shadow: LANDMARK_SHADOW_TIERS.tall,
    colors: [K, ...STEEL, PAVING[0], PAVING[1], PAVING[2]],
    orphans: 0,
  },
  {
    type: 'camo_dump',
    raw: 'g5_lm_camo_dump/raw_5.png',
    shadow: LANDMARK_SHADOW_TIERS.low,
    colors: [K, ...CAMO, ...OLIVE.slice(0, 3), ...SANDBAG, REDEARTH[0], REDEARTH[1], REDEARTH[2]],
    orphans: 0,
  },
  {
    type: 'motor_pool',
    raw: 'g5_lm_motor_pool/raw_0.png',
    shadow: LANDMARK_SHADOW_TIERS.low,
    colors: [K, ...TRUCK, ...CANVAS, ...STEEL.slice(0, 3), PAVING[3], PAVING[4]],
    orphans: 0,
  },
  {
    type: 'farmhouse',
    raw: 'g5_lm_farmhouse/raw_8.png',
    shadow: LANDMARK_SHADOW_TIERS.medium,
    colors: [K, ...TERRA, ...LIMESTONE, ...OLIVE.slice(0, 4)],
    orphans: 0,
  },
  {
    type: 'obs_tower',
    raw: 'g5_lm_obs_tower/raw_2.png',
    shadow: LANDMARK_SHADOW_TIERS.tall,
    colors: [K, ...LIMESTONE, ...REDEARTH.slice(0, 3), ...STEEL.slice(1, 4), ROOF[1]],
    orphans: 0,
  },
  {
    type: 'hospital_tents',
    raw: 'g5_lm_hospital_tents/raw_1.png',
    shadow: LANDMARK_SHADOW_TIERS.lowMed,
    colors: [K, ...CANVAS, ...BRED, ...OLIVE.slice(0, 2), SANDBAG[0]],
    orphans: 0,
  },
  {
    type: 'helipad',
    raw: 'g5_lm_helipad/raw_2.png',
    shadow: LANDMARK_SHADOW_TIERS.minimal,
    colors: [K, ...PAVING.slice(0, 5), SANDBAG[0], SANDBAG[1], SANDBAG[2], SANDBAG[3], ...BRED.slice(0, 3)],
    orphans: 0,
  },
];

const built = [];
for (const spec of PIECES) {
  const srcImg = readPng(join(G5_RAW, spec.raw));
  const paletteEntries = buildPaletteEntries(uniq(spec.colors));
  if (paletteEntries.length > 16) throw new Error(`${spec.type}: palette has ${paletteEntries.length} > 16 colours`);
  const cleaned = cleanImage(srcImg, {
    paletteEntries,
    trimBBox: true,
    padPx: 0,
    orphanPasses: spec.orphans,
    selectiveOutline: true,
    outlineHex: K,
    seamless: false,
  });
  const shadowed = recastSilhouetteShadow(cleaned.image, spec.shadow);

  // Verify art-bible invariants: <= 16 opaque colours, no forbidden magenta, no hazard yellow, unified shadow tint
  const opaqueCols = new Set();
  let shadowPx = 0;
  for (let i = 0; i < shadowed.data.length; i += 4) {
    const a = shadowed.data[i + 3];
    if (a === 0) continue;
    const [r, g, b] = [shadowed.data[i], shadowed.data[i + 1], shadowed.data[i + 2]];
    if (a < 255) {
      if (a !== LANDMARK_SHADOW_ALPHA) throw new Error(`${spec.type}: shadow alpha ${a}`);
      shadowPx++;
      continue;
    }
    opaqueCols.add((r << 16) | (g << 8) | b);
    if (isForbiddenMagenta(r, g, b)) throw new Error(`${spec.type}: forbidden magenta`);
    const { h, s, v } = rgbToHsv(r, g, b);
    if (h >= 40 && h <= 62 && s > 0.6 && v > 0.7) throw new Error(`${spec.type}: hazard yellow rgb(${r},${g},${b})`);
  }
  if (opaqueCols.size > 16) throw new Error(`${spec.type}: ${opaqueCols.size} > 16 opaque colours`);
  if (shadowPx < 20) throw new Error(`${spec.type}: too few shadow pixels (${shadowPx})`);

  built.push({ ...spec, img: shadowed, colorsCount: opaqueCols.size, shadowPx });
}

// Pack into a tight shelf atlas (2 px padding)
const PAD = 2;
const SHEET_W = 256;
let cx = PAD, cy = PAD, rowH = 0;
const placements = [];
for (const b of built) {
  if (cx + b.img.width + PAD > SHEET_W) {
    cx = PAD;
    cy += rowH + PAD;
    rowH = 0;
  }
  placements.push({ ...b, x: cx, y: cy });
  cx += b.img.width + PAD;
  rowH = Math.max(rowH, b.img.height);
}
const SHEET_H = cy + rowH + PAD;
const sheet = { width: SHEET_W, height: SHEET_H, data: new Uint8Array(SHEET_W * SHEET_H * 4) };
for (const p of placements) {
  for (let y = 0; y < p.img.height; y++) {
    const srcOff = y * p.img.width * 4;
    const dstOff = ((p.y + y) * SHEET_W + p.x) * 4;
    sheet.data.set(p.img.data.subarray(srcOff, srcOff + p.img.width * 4), dstOff);
  }
}

const OUT_DIR = join(REPO_ROOT, 'assets/sprites/classic_s5-landmarks');
mkdirSync(OUT_DIR, { recursive: true });
writePng(join(OUT_DIR, 'landmarks.png'), sheet);

const manifest = {
  version: 1,
  generator: 'tools/artgen/stages/classic_s5_landmarks.mjs (PixelLab v2 Pro, cleaned, unified #0b0d1a@150 shadows) g5@1',
  image: 'landmarks.png',
  note: 'Decorative Classic Stage 5 set-pieces (task g5), top-left anchored, unified 45-degree lower-right hard cast shadow baked in (#0b0d1a, alpha 150). Decorative Mediterranean base/hill-country landmarks clearly distinct from destructible enemy structures. Map anchors v8_landmark_<type> resolve to v8p_lm_s5_<type>.',
  sprites: placements.map((p) => ({
    id: `v8p_lm_s5_${p.type}`,
    x: p.x,
    y: p.y,
    w: p.img.width,
    h: p.img.height,
    anchorX: 0,
    anchorY: 0,
    layer: 'L0_Terrain',
    pixelScale: 1,
    silhouette: false,
    tags: ['landmark', 'decorative', 'classic_s5', p.type, 'pixellab'],
    rawSource: `pixellab:${p.raw}`,
    colors: p.colorsCount,
  })),
};
writeFileSync(join(OUT_DIR, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);

// Also write a 3x preview over dry grass into scratch for eye review
const prev = { width: SHEET_W, height: SHEET_H, data: new Uint8Array(SHEET_W * SHEET_H * 4) };
for (let i = 0; i < prev.data.length; i += 4) {
  const a = sheet.data[i + 3] / 255;
  prev.data[i] = Math.round(186 * (1 - a) + sheet.data[i] * a);
  prev.data[i + 1] = Math.round(176 * (1 - a) + sheet.data[i + 1] * a);
  prev.data[i + 2] = Math.round(84 * (1 - a) + sheet.data[i + 2] * a);
  prev.data[i + 3] = 255;
}
const SCRATCH = '/home/ahirice/.local/share/hobotnica/userdata/providers/antigravity/ac0a3dfd6dddb20962cecff6ee5fe65e19d3923be20e52c5ab52ff877f7e4c32/antigravity-acp/brain/310e220b-f0b7-4fa1-89f0-4a4bea652753/scratch/g5_sheets';
mkdirSync(SCRATCH, { recursive: true });
writePng(join(SCRATCH, 'landmarks_clean_3x.png'), scaleNearest(prev, 3));

console.log(`Built classic_s5-landmarks (${SHEET_W}x${SHEET_H}, ${placements.length} sprites):`);
for (const p of placements) console.log(`  v8p_lm_s5_${p.type.padEnd(16)} ${p.img.width}x${p.img.height} cols=${p.colorsCount} shadow=${p.shadowPx}`);
