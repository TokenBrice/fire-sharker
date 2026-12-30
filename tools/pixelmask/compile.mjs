#!/usr/bin/env node
// Compile tools/pixelmask/sprites/*.pm -> assets/sprites/pilot-s/sheet.png + manifest.json
import { writeFileSync, mkdirSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { writePng } from '../gfx/png.mjs';
import { loadUnitsPalette, compileAllSprites, packSprites, lintSprite } from './lib.mjs';
import { isMain } from '../gfx/cli.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '../..');
const PALETTE_PATH = resolve(ROOT, 'assets/palettes/units.json');
const SPRITES_DIR = resolve(HERE, 'sprites');
const OUT_DIR = resolve(ROOT, 'assets/sprites/pilot-s');

if (isMain(import.meta.url, {})) {
  const palette = loadUnitsPalette(PALETTE_PATH);
  const sprites = compileAllSprites(SPRITES_DIR, palette);
  const { image, manifest } = packSprites(sprites, 256, 1);

  mkdirSync(OUT_DIR, { recursive: true });
  writePng(resolve(OUT_DIR, 'sheet.png'), image);
  writeFileSync(resolve(OUT_DIR, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');

  console.log(`Compiled ${sprites.length} sprites -> ${OUT_DIR}/sheet.png (${image.width}x${image.height})`);

  let warnings = 0;
  for (const s of sprites) {
    const m = lintSprite(s);
    const flags = [];
    if (m.colors > 16) flags.push(`COLORS=${m.colors}>16`);
    if (m.forbidden > 0) flags.push(`FORBIDDEN=${m.forbidden}`);
    if (m.darkEdgeFrac < 0.35 || m.darkEdgeFrac > 0.78) flags.push(`DARK_EDGE=${m.darkEdgeFrac}`);
    if (m.litBias < 0 && !s.id.includes('wreck')) flags.push(`LIT_BIAS=${m.litBias}`);
    if (flags.length) warnings++;
    console.log(
      `  ${m.id.padEnd(28)} canvas=${m.canvas.padEnd(6)} bbox=${m.bbox.padEnd(6)} cols=${String(m.colors).padStart(2)} ` +
      `darkEdge=${m.darkEdgeFrac.toFixed(2)} tlV=${m.tlV.toFixed(2)} brV=${m.brV.toFixed(2)} orph=${m.orphans}` +
      (flags.length ? `  [WARN: ${flags.join(', ')}]` : ''),
    );
  }
  if (warnings) {
    console.log(`Lint summary: ${warnings} sprite(s) flagged for review.`);
  }
}
