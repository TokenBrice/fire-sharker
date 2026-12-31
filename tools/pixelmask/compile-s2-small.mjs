#!/usr/bin/env node
// Compile tools/pixelmask/s2-small/*.pm -> assets/sprites/s2-small/sheet.png + manifest.json
// (then apply the NB3 overlay). `--check` verifies the committed pack, overlay included, without writing.
import { createHash } from 'node:crypto';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { encodePng } from '../gfx/png.mjs';
import { loadUnitsPalette, compileAllSprites, packSprites, lintSprite } from './lib.mjs';
import { isMain } from '../gfx/cli.mjs';
import { writeOrCheckPack } from '../spritegen/nb3Pack.ts';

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

if (isMain(import.meta.url, { check: true })) {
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

  const png = encodePng(image);
  manifest.imageSha256 = createHash('sha256').update(png).digest('hex');
  writeOrCheckPack(OUT_DIR, png, `${JSON.stringify(manifest, null, 2)}\n`, `${sprites.length} sprites, ${activeDirSets.length} dirSets (${image.width}x${image.height})`);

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
