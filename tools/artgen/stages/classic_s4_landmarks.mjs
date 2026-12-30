#!/usr/bin/env node
// Classic Stage 4 decorative landmark pack (task g4): ids v8p_lm_s4_*, schema-v1 manifest + PNG.
//   node tools/artgen/stages/classic_s4_landmarks.mjs
// Writes assets/sprites/classic_s4-landmarks/{manifest.json,landmarks.png}.
// Deterministic given the cached PixelLab raw outputs (agents/graphics-review/phase1/p1c/raw/g4).
// All 8 landmarks are PixelLab v2 Pro outputs cleaned via tools/artgen/clean.mjs (sub-palette lock,
// <= 16 colours, selective top-left lighting outline, zero hazard yellow, zero bullet-band magenta)
// followed by the unified 45-degree lower-right hard cast shadow pass (tools/artgen/landmarkShadow.mjs:
// #0b0d1a @ alpha 150).
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { readPng, writePng, scaleNearest } from '../../gfx/png.mjs';
import { buildPaletteEntries, cleanImage } from '../clean.mjs';
import { LANDMARK_SHADOW_TIERS, recastSilhouetteShadow } from '../landmarkShadow.mjs';
import { REPO_ROOT } from '../pixellab.mjs';
import { G4_RAW } from './classic_s4_pixellab.mjs';
import { isMain } from '../../gfx/cli.mjs';

const P = JSON.parse(readFileSync(join(REPO_ROOT, 'assets/palettes/classic_s4.json'), 'utf8'));
const K = P.shared.black;
const PLATEAU = P.canyon.slice(0, 6);
const SCREE = P.canyon.slice(6, 10);
const STONE = P.steel.slice(10, 13);
const { brick: BRICK, timber: TIMBER, slate: SLATE, rust: RUST, canvas: CANVAS } = P.structures;
const uniq = (a) => [...new Set(a)];

const SPECS = [
  {
    type: 'signal_box',
    raw: 'g4_lm_signal_box/raw_3.png',
    colors: [K, ...BRICK, ...SLATE, ...TIMBER.slice(0, 3)],
    orphans: 1,
    shadow: LANDMARK_SHADOW_TIERS.medTall,
  },
  {
    type: 'water_tower',
    raw: 'g4_lm_water_tower/raw_14.png',
    colors: [K, ...SLATE, ...RUST, ...TIMBER],
    orphans: 1,
    shadow: LANDMARK_SHADOW_TIERS.tall,
  },
  {
    type: 'mine_headframe',
    raw: 'g4_lm_mine_headframe/raw_13.png',
    colors: [K, ...SLATE, ...TIMBER, ...RUST.slice(0, 3)],
    orphans: 0, // preserve crisp 1 px headframe lattice struts
    shadow: LANDMARK_SHADOW_TIERS.tall,
  },
  {
    type: 'engine_shed',
    raw: 'g4_lm_engine_shed/raw_13.png',
    colors: [K, ...SLATE, ...BRICK, ...RUST.slice(1, 4)],
    orphans: 1,
    shadow: LANDMARK_SHADOW_TIERS.medTall,
  },
  {
    type: 'ore_hoppers',
    raw: 'g4_lm_ore_hoppers/raw_8.png',
    colors: [K, ...SLATE, ...RUST, ...TIMBER.slice(0, 3)],
    orphans: 1,
    shadow: LANDMARK_SHADOW_TIERS.medium,
  },
  {
    type: 'miners_huts',
    raw: 'g4_lm_miners_huts/raw_11.png',
    colors: [K, ...RUST.slice(0, 3), ...TIMBER, ...CANVAS, ...SLATE.slice(0, 3)],
    orphans: 1,
    shadow: LANDMARK_SHADOW_TIERS.medium,
  },
  {
    type: 'wrecked_wagon',
    raw: 'g4_lm_wrecked_wagon/raw_20.png',
    colors: [K, ...RUST, ...SLATE, ...TIMBER.slice(0, 3), PLATEAU[2]],
    orphans: 0, // preserve spoked wheel detail
    shadow: LANDMARK_SHADOW_TIERS.minimal,
  },
  {
    type: 'rope_bridge_ruin',
    raw: 'g4_lm_rope_bridge_ruin/raw_14.png',
    colors: [K, ...TIMBER, ...CANVAS, ...STONE, ...SCREE.slice(0, 3)],
    orphans: 0, // preserve frayed rope & dangling plank detail
    shadow: LANDMARK_SHADOW_TIERS.low,
  },
];

function countOpaqueColors(img) {
  const s = new Set();
  for (let i = 0; i < img.data.length; i += 4) {
    if (img.data[i + 3] < 255) continue;
    s.add((img.data[i] << 16) | (img.data[i + 1] << 8) | img.data[i + 2]);
  }
  return s.size;
}

if (isMain(import.meta.url, { values: ['--preview'] })) { // body not indented, to keep blame on this one-off script
const built = SPECS.map((spec) => {
  const src = readPng(join(G4_RAW, spec.raw));
  const pal = buildPaletteEntries(uniq(spec.colors));
  const cleaned = cleanImage(src, {
    targetW: src.width,
    targetH: src.height,
    paletteEntries: pal,
    seamless: false,
    orphanPasses: spec.orphans,
    selectiveOutline: true,
    outlineHex: K,
  });
  const shadowed = recastSilhouetteShadow(cleaned.image, spec.shadow);
  const colors = countOpaqueColors(shadowed);
  if (colors > 16) throw new Error(`${spec.type}: ${colors} opaque colours (> 16)`);
  return { ...spec, img: shadowed, colors };
});

// Pack sprites cleanly into a 4-column shelf atlas with 2 px padding
const PAD = 2;
const COLS = 4;
const rows = [];
for (let i = 0; i < built.length; i += COLS) rows.push(built.slice(i, i + COLS));
let sheetW = PAD;
let sheetH = PAD;
const placements = [];
for (const row of rows) {
  let x = PAD;
  const rowH = Math.max(...row.map((s) => s.img.height));
  for (const s of row) {
    placements.push({ ...s, x, y: sheetH });
    x += s.img.width + PAD;
  }
  sheetW = Math.max(sheetW, x);
  sheetH += rowH + PAD;
}

const sheet = { width: sheetW, height: sheetH, data: new Uint8Array(sheetW * sheetH * 4) };
for (const p of placements) {
  for (let y = 0; y < p.img.height; y++) {
    const srcOff = y * p.img.width * 4;
    const dstOff = ((p.y + y) * sheetW + p.x) * 4;
    sheet.data.set(p.img.data.subarray(srcOff, srcOff + p.img.width * 4), dstOff);
  }
}

const outDir = join(REPO_ROOT, 'assets/sprites/classic_s4-landmarks');
mkdirSync(outDir, { recursive: true });
writePng(join(outDir, 'landmarks.png'), sheet);

const manifest = {
  version: 1,
  generator: 'tools/artgen/stages/classic_s4_landmarks.mjs (PixelLab v2 Pro + clean.mjs + unified landmarkShadow.mjs)',
  image: 'landmarks.png',
  note: 'Decorative Classic Stage 4 set-pieces (task g4), top-left anchored, unified 45-degree lower-right hard cast shadow (#0b0d1a @ 150). Map anchors v8_landmark_<type> resolve to v8p_lm_s4_<type>.',
  sprites: placements.map((p) => ({
    id: `v8p_lm_s4_${p.type}`,
    x: p.x,
    y: p.y,
    w: p.img.width,
    h: p.img.height,
    anchorX: 0,
    anchorY: 0,
    layer: 'L0_Terrain',
    pixelScale: 1,
    silhouette: false,
    tags: ['landmark', 'decorative', 'classic_s4', p.type],
    rawSource: p.raw,
    colors: p.colors,
  })),
};
writeFileSync(join(outDir, 'manifest.json'), `${JSON.stringify(manifest, null, 1)}\n`);
console.log(`Wrote ${outDir}/landmarks.png (${sheetW}x${sheetH}) + manifest.json (${placements.length} sprites)`);
for (const p of placements) console.log(`  v8p_lm_s4_${p.type.padEnd(18)} ${p.img.width}x${p.img.height}  colors=${p.colors}  shadow=${p.shadow}`);

// Optional preview over stage plateau if --preview <path> passed
const pi = process.argv.indexOf('--preview');
if (pi >= 0 && process.argv[pi + 1]) {
  const bg = { width: sheetW, height: sheetH, data: new Uint8Array(sheetW * sheetH * 4) };
  for (let i = 0; i < sheetW * sheetH; i++) {
    bg.data[i * 4] = 0xbf; bg.data[i * 4 + 1] = 0x69; bg.data[i * 4 + 2] = 0x3c; bg.data[i * 4 + 3] = 255;
  }
  for (let i = 0; i < sheet.data.length; i += 4) {
    const a = sheet.data[i + 3] / 255;
    if (!a) continue;
    for (let c = 0; c < 3; c++) bg.data[i + c] = Math.round(bg.data[i + c] * (1 - a) + sheet.data[i + c] * a);
  }
  writePng(process.argv[pi + 1], scaleNearest(bg, 3));
}
}
