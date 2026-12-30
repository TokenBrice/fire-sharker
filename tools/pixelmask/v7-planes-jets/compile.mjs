#!/usr/bin/env node
// p1 (v7-planes-jets): compile tools/pixelmask/v7-planes-jets/sprites/*.pm -> assets/sprites/v7-planes-jets/
// sheet.png + manifest.json (schema v1). P1 bank frames are authored; P2 frames are the P1 grids recoloured by
// ramp (variants.mjs); exhaust flicker frames are authored. Every P1/P2 bank frame `replaces` its v0.7 plane id.
import { createHash } from 'node:crypto';
import { writeFileSync, mkdirSync, readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { writePng } from '../../gfx/png.mjs';
import { loadUnitsPalette, compileAllSprites, packSprites, lintSprite } from '../lib.mjs';
import { withVariants } from './variants.mjs';
import { isMain } from '../../gfx/cli.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '../../..');
const OUT_DIR = resolve(ROOT, 'assets/sprites/v7-planes-jets');

const palette = loadUnitsPalette(resolve(ROOT, 'assets/palettes/units.json'));
const sprites = withVariants(compileAllSprites(resolve(HERE, 'sprites'), palette), palette);

// Completeness: 4 planes x P1/P2 x 5 banks, all replacing the 40 legacy ids, one canvas/anchor per plane.
const KEYS = { wasp: 'seeker', lancer: 'beam', shrike: 'spread', chakram: 'chakram' };
const BANKS = ['bm2', 'bm1', 'b0', 'bp1', 'bp2'];
const byId = new Map(sprites.map((s) => [s.id, s]));
for (const [key, legacy] of Object.entries(KEYS)) {
  const shapes = new Set();
  for (const p of [1, 2]) for (const b of BANKS) {
    const s = byId.get(`v8s_jet_${key}_p${p}_${b}`);
    if (!s) throw new Error(`missing v8s_jet_${key}_p${p}_${b}`);
    if (s.replaces !== `plane_${legacy}_p${p}_${b}`) throw new Error(`${s.id} replaces ${s.replaces}`);
    shapes.add(`${s.w}x${s.h}@${s.anchorX},${s.anchorY}`);
  }
  if (shapes.size !== 1) throw new Error(`${key}: bank frames differ in canvas/anchor: ${[...shapes]}`);
}

const { image, manifest } = packSprites(sprites, 256, 1);

if (isMain(import.meta.url, {})) {
  mkdirSync(OUT_DIR, { recursive: true });
  const pngPath = resolve(OUT_DIR, 'sheet.png');
  writePng(pngPath, image);
  manifest.imageSha256 = createHash('sha256').update(readFileSync(pngPath)).digest('hex');
  const text = JSON.stringify(manifest, null, 2) + '\n';
  writeFileSync(resolve(OUT_DIR, 'manifest.json'), text);
  console.log(`Compiled ${sprites.length} sprites -> ${OUT_DIR}/sheet.png (${image.width}x${image.height})`);
  console.log(`  sheet.png     sha256: ${manifest.imageSha256}`);
  console.log(`  manifest.json sha256: ${createHash('sha256').update(text).digest('hex')}`);

  let warnings = 0;
  for (const s of sprites) {
    const m = lintSprite(s);
    const flags = [];
    if (m.colors > 16) flags.push(`COLORS=${m.colors}>16`);
    if (m.forbidden > 0) flags.push(`FORBIDDEN=${m.forbidden}`);
    const fx = s.id.includes('exhaust');
    if (!fx && (m.darkEdgeFrac < 0.3 || m.darkEdgeFrac > 0.8)) flags.push(`DARK_EDGE=${m.darkEdgeFrac}`);
    if (!fx && m.litBias < 0) flags.push(`LIT_BIAS=${m.litBias}`);
    if (flags.length) warnings++;
    console.log(
      `  ${m.id.padEnd(28)} canvas=${m.canvas.padEnd(6)} bbox=${m.bbox.padEnd(6)} cols=${String(m.colors).padStart(2)} ` +
        `darkEdge=${m.darkEdgeFrac.toFixed(2)} tlV=${m.tlV.toFixed(2)} brV=${m.brV.toFixed(2)}` +
        (flags.length ? `  [WARN: ${flags.join(', ')}]` : ''),
    );
  }
  if (warnings) console.log(`Lint summary: ${warnings} sprite(s) flagged for review.`);
}
