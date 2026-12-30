// Classic Stage 5 decorative landmark pack (task g5): ids v8p_lm_s5_*, schema-v1 manifest + PNG.
//   node tools/artgen/stages/classic_s5_landmarks.mjs
// Writes assets/sprites/classic_s5-landmarks/{manifest.json,landmarks.png}. Deterministic given the raw PixelLab cache.
// All 8 pieces are image-generated (PixelLab v2 Pro) then deterministically cleaned, palette-locked (<= 16 colours,
// no forbidden magenta, no hazard yellow), selective-outlined, and given the unified 45-deg lower-right hard cast shadow
// (#0b0d1a @ alpha 150) via tools/artgen/landmarkShadow.mjs.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { readPng, writePng } from '../../gfx/png.mjs';
import { buildPaletteEntries, cleanImage, hexToRgb, isForbiddenMagenta, rgbToHsv } from '../clean.mjs';
import { LANDMARK_SHADOW_ALPHA, LANDMARK_SHADOW_HEX, LANDMARK_SHADOW_TIERS, recastSilhouetteShadow } from '../landmarkShadow.mjs';
import { REPO_ROOT } from '../pixellab.mjs';
import { G5_RAW, Q6_RAW } from './classic_s5_pixellab.mjs';
import { isMain } from '../../gfx/cli.mjs';

const PAL_PATH = 'assets/palettes/classic_s5.json';

if (isMain(import.meta.url, {})) { // body not indented, to keep blame on this one-off script
const P = JSON.parse(readFileSync(join(REPO_ROOT, PAL_PATH), 'utf8'));
const K = P.shared.black;
const OLIVE = P.olive.slice(0, 5);
const REDEARTH = P.earth.slice(0, 4);
const LIMESTONE = P.earth.slice(4, 8);
const SANDBAG = P.earth.slice(8, 12);
const ROOF = P.base.slice(0, 4);
const PAVING = P.base.slice(4, 9);
const CAMO = P.base.slice(9, 11);
const { terracotta: TERRA, plaster: PLASTER, canvas: CANVAS, brick_red: BRED, steel: STEEL, timber: TIMBER } = P.structures;

const uniq = (a) => [...new Set(a)];

const PIECES = [
  {
    type: 'hq_villa',
    raw: 'g5_lm_hq_villa/raw_9.png',
    rawDir: G5_RAW,
    shadow: LANDMARK_SHADOW_TIERS.medium,
    colors: [K, ...TERRA, ...PLASTER, ...OLIVE.slice(0, 4)],
    orphans: 0,
  },
  {
    type: 'water_tank',
    // q6: non-lookalike Mediterranean limestone cistern & terracotta wellhouse (replaces circular dark-steel turret lookalike)
    raw: 'q6_lm_water_tank/raw_10.png',
    rawDir: Q6_RAW,
    shadow: LANDMARK_SHADOW_TIERS.medium,
    colors: [K, ...LIMESTONE, ...TERRA, ...TIMBER.slice(0, 3), OLIVE[1], OLIVE[2]],
    orphans: 0,
    selectiveFallback: LIMESTONE[2],
  },
  {
    type: 'camo_dump',
    raw: 'g5_lm_camo_dump/raw_5.png',
    rawDir: G5_RAW,
    shadow: LANDMARK_SHADOW_TIERS.low,
    colors: [K, ...CAMO, ...OLIVE.slice(0, 3), ...SANDBAG, REDEARTH[0], REDEARTH[1], REDEARTH[2]],
    orphans: 0,
  },
  {
    type: 'motor_pool',
    // q6: non-lookalike covered timber-and-corrugated field workshop shed with tarps/crates (replaces 3 olive convoy trucks!)
    raw: 'q6_lm_motor_pool/raw_2.png',
    rawDir: Q6_RAW,
    shadow: LANDMARK_SHADOW_TIERS.medium,
    colors: [K, ...TIMBER, ...PLASTER, ...CANVAS, ...TERRA.slice(0, 3)],
    orphans: 0,
    selectiveFallback: TERRA[2],
  },
  {
    type: 'farmhouse',
    raw: 'g5_lm_farmhouse/raw_8.png',
    rawDir: G5_RAW,
    shadow: LANDMARK_SHADOW_TIERS.medium,
    colors: [K, ...TERRA, ...LIMESTONE, ...OLIVE.slice(0, 4)],
    orphans: 0,
    selectiveFallback: LIMESTONE[2],
  },
  {
    type: 'obs_tower',
    raw: 'g5_lm_obs_tower/raw_2.png',
    rawDir: G5_RAW,
    shadow: LANDMARK_SHADOW_TIERS.tall,
    colors: [K, ...LIMESTONE, ...REDEARTH.slice(0, 3), ...STEEL.slice(1, 4), ROOF[1]],
    orphans: 0,
  },
  {
    type: 'hospital_tents',
    raw: 'g5_lm_hospital_tents/raw_1.png',
    rawDir: G5_RAW,
    shadow: LANDMARK_SHADOW_TIERS.lowMed,
    colors: [K, ...CANVAS, ...BRED, ...OLIVE.slice(0, 2), SANDBAG[0]],
    orphans: 0,
  },
  {
    type: 'helipad',
    raw: 'g5_lm_helipad/raw_2.png',
    rawDir: G5_RAW,
    shadow: LANDMARK_SHADOW_TIERS.minimal,
    colors: [K, ...PAVING.slice(0, 5), SANDBAG[0], SANDBAG[1], SANDBAG[2], SANDBAG[3], ...BRED.slice(0, 3)],
    orphans: 0,
  },
];

// q6: read untouched sprites from committed sheet when legacy G5_RAW cache is absent, and enforce selective outline on lit NW edges
const OUT_DIR = join(REPO_ROOT, 'assets/sprites/classic_s5-landmarks');
const committedMan = existsSync(join(OUT_DIR, 'manifest.json'))
  ? JSON.parse(readFileSync(join(OUT_DIR, 'manifest.json'), 'utf8'))
  : null;
const committedSheet = committedMan ? readPng(join(OUT_DIR, committedMan.image)) : null;

function cropSub(img, x0, y0, w, h) {
  const data = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) data.set(img.data.subarray(((y0 + y) * img.width + x0) * 4, ((y0 + y) * img.width + x0 + w) * 4), y * w * 4);
  return { width: w, height: h, data };
}

function selectiveOutlineNW(img, fallbackHex) {
  const out = { width: img.width, height: img.height, data: img.data.slice() };
  const [kr, kg, kb] = hexToRgb(K);
  const [fr, fg, fb] = hexToRgb(fallbackHex);
  const isOp = (x, y) => x >= 0 && y >= 0 && x < img.width && y < img.height && img.data[(y * img.width + x) * 4 + 3] === 255;
  for (let y = 0; y < img.height; y++) for (let x = 0; x < img.width; x++) {
    if (!isOp(x, y)) continue;
    const o = (y * img.width + x) * 4;
    if (rgbToHsv(img.data[o], img.data[o + 1], img.data[o + 2]).v >= 0.30) continue;
    const lit = !isOp(x - 1, y) || !isOp(x, y - 1);
    const shad = !isOp(x + 1, y) || !isOp(x, y + 1);
    if (!lit || shad) continue;
    let best = null, bestV = 0.29;
    for (const [dx, dy] of [[1, 0], [0, 1], [1, 1], [-1, 1], [1, -1]]) {
      const nx = x + dx, ny = y + dy;
      if (!isOp(nx, ny)) continue;
      const no = (ny * img.width + nx) * 4;
      const v = rgbToHsv(img.data[no], img.data[no + 1], img.data[no + 2]).v;
      if (v > bestV && !(img.data[no] === kr && img.data[no + 1] === kg && img.data[no + 2] === kb)) {
        bestV = v;
        best = [img.data[no], img.data[no + 1], img.data[no + 2]];
      }
    }
    const [nr, ng, nb] = best ?? [fr, fg, fb];
    out.data[o] = nr; out.data[o + 1] = ng; out.data[o + 2] = nb;
  }
  return out;
}

const built = [];
for (const spec of PIECES) {
  const rawPath = join(spec.rawDir, spec.raw);
  const hasRaw = existsSync(rawPath);
  // Keep the raw quantizer unchanged. The committed fallback may already have green emblems.
  const colors = !hasRaw && spec.type === 'hospital_tents' ? [...spec.colors, OLIVE[2]] : spec.colors;
  const paletteEntries = buildPaletteEntries(uniq(colors));
  if (paletteEntries.length > 16) throw new Error(`${spec.type}: palette has ${paletteEntries.length} > 16 colours`);
  let bodyImg;
  if (hasRaw) {
    const srcImg = readPng(rawPath);
    const cleaned = cleanImage(srcImg, {
      paletteEntries,
      trimBBox: true,
      padPx: 0,
      orphanPasses: spec.orphans,
      selectiveOutline: true,
      outlineHex: K,
      seamless: false,
    });
    bodyImg = cleaned.image;
  } else {
    const old = committedMan?.sprites.find((s) => s.id === `v8p_lm_s5_${spec.type}`);
    if (!old) throw new Error(`Missing raw ${rawPath} and committed sprite v8p_lm_s5_${spec.type}`);
    const cropped = cropSub(committedSheet, old.x, old.y, old.w, old.h);
    // Strip translucent shadow pixels before re-quantizing 1:1 to updated palette (trimBBox: false avoids upscaling!)
    for (let i = 0; i < cropped.data.length; i += 4) if (cropped.data[i + 3] < 255) { cropped.data[i] = 0; cropped.data[i + 1] = 0; cropped.data[i + 2] = 0; cropped.data[i + 3] = 0; }
    const cleaned = cleanImage(cropped, {
      paletteEntries,
      trimBBox: false,
      padPx: 0,
      orphanPasses: 0,
      selectiveOutline: false,
      seamless: false,
    });
    bodyImg = cleaned.image;
  }
  // Only the two tent emblems use the brick ramp. Keep canvas, outlines and shadow untouched.
  if (spec.type === 'hospital_tents') {
    const greens = BRED.map((_, shade) => hexToRgb(OLIVE[shade]));
    const reds = BRED.map((hex) => hexToRgb(hex));
    const { data } = bodyImg;
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] !== 255) continue;
      const shade = reds.findIndex(([r, g, b]) => data[i] === r && data[i + 1] === g && data[i + 2] === b);
      if (shade >= 0) data.set(greens[shade], i);
    }
  }
  if (hasRaw && spec.selectiveFallback) bodyImg = selectiveOutlineNW(bodyImg, spec.selectiveFallback);
  const shadowed = recastSilhouetteShadow(bodyImg, spec.shadow);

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

mkdirSync(OUT_DIR, { recursive: true });
writePng(join(OUT_DIR, 'landmarks.png'), sheet);

const manifest = {
  version: 1,
  generator: 'tools/artgen/stages/classic_s5_landmarks.mjs (PixelLab v2 Pro, cleaned, unified #0b0d1a@150 shadows) q6@2',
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

console.log(`Built classic_s5-landmarks (${SHEET_W}x${SHEET_H}, ${placements.length} sprites):`);
for (const p of placements) console.log(`  v8p_lm_s5_${p.type.padEnd(16)} ${p.img.width}x${p.img.height} cols=${p.colorsCount} shadow=${p.shadowPx}`);
}
