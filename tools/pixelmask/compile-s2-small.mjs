#!/usr/bin/env node
// Compile tools/pixelmask/s2-small/*.pm -> assets/sprites/s2-small/sheet.png + manifest.json
import { createHash } from 'node:crypto';
import { writeFileSync, mkdirSync, readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { writePng } from '../gfx/png.mjs';
import { loadUnitsPalette, compileAllSprites, packSprites, lintSprite } from './lib.mjs';
import { isMain } from '../gfx/cli.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '../..');
const PALETTE_PATH = resolve(ROOT, 'assets/palettes/units.json');
const SPRITES_DIR = resolve(HERE, 's2-small');
const OUT_DIR = resolve(ROOT, 'assets/sprites/s2-small');

const DIR_SETS_SPEC = [
  { base: 'v8s_scout_fighter', count: 16, replaces: 'enemy_fighter_scout' },
  { base: 'v8s_flank_interceptor', count: 16, replaces: 'enemy_flank_interceptor' },
  { base: 'v8s_mirage_ace', count: 16, replaces: 'enemy_mirage_ace' },
  { base: 'v8s_dune_skimmer', count: 16, replaces: 'enemy_dune_skimmer' },
];

if (isMain(import.meta.url, {})) {
  const palette = loadUnitsPalette(PALETTE_PATH);
  const sprites = compileAllSprites(SPRITES_DIR, palette);
  const ids = new Set(sprites.map((s) => s.id));

  // Only emit dirSets whose complete frame set is currently present
  const activeDirSets = DIR_SETS_SPEC.filter((ds) => {
    for (let i = 0; i < ds.count; i++) {
      if (!ids.has(`${ds.base}_d${String(i).padStart(2, '0')}`)) return false;
    }
    return true;
  });

  const { image, manifest } = packSprites(sprites, 512, 1, { dirSets: activeDirSets });

  mkdirSync(OUT_DIR, { recursive: true });
  const pngPath = resolve(OUT_DIR, 'sheet.png');
  const manifestPath = resolve(OUT_DIR, 'manifest.json');
  writePng(pngPath, image);
  const pngBuf = readFileSync(pngPath);
  const imageSha256 = createHash('sha256').update(pngBuf).digest('hex');
  manifest.imageSha256 = imageSha256;
  const manifestText = JSON.stringify(manifest, null, 2) + '\n';
  writeFileSync(manifestPath, manifestText);
  const manifestSha256 = createHash('sha256').update(manifestText).digest('hex');

  console.log(`Compiled ${sprites.length} sprites (${activeDirSets.length} dirSets) -> ${OUT_DIR}/sheet.png (${image.width}x${image.height})`);
  console.log(`  sheet.png     sha256: ${imageSha256}`);
  console.log(`  manifest.json sha256: ${manifestSha256}`);

  let warnings = 0;
  for (const s of sprites) {
    const m = lintSprite(s);
    const flags = [];
    if (m.colors > 16) flags.push(`COLORS=${m.colors}>16`);
    if (m.forbidden > 0) flags.push(`FORBIDDEN=${m.forbidden}`);
    const isTinyOrProp = s.w <= 10 || s.h <= 10 || s.id.includes('prop') || s.id.includes('medal_3') || s.id.includes('beacon');
    if (!isTinyOrProp && (m.darkEdgeFrac < 0.30 || m.darkEdgeFrac > 0.80)) flags.push(`DARK_EDGE=${m.darkEdgeFrac}`);
    if (!isTinyOrProp && m.litBias < 0 && !s.id.includes('wreck')) flags.push(`LIT_BIAS=${m.litBias}`);
    if (flags.length) warnings++;
    console.log(
      `  ${m.id.padEnd(30)} canvas=${m.canvas.padEnd(6)} bbox=${m.bbox.padEnd(6)} cols=${String(m.colors).padStart(2)} ` +
      `darkEdge=${m.darkEdgeFrac.toFixed(2)} tlV=${m.tlV.toFixed(2)} brV=${m.brV.toFixed(2)} orph=${m.orphans}` +
      (flags.length ? `  [WARN: ${flags.join(', ')}]` : ''),
    );
  }
  if (warnings) {
    console.log(`Lint summary: ${warnings} sprite(s) flagged for review.`);
  }
}
