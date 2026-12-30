#!/usr/bin/env node
// Rebuild assets/sprites/core-s9-boss ("THE GATEKEEPER" — Modular Rail Bastion).
//
// Usage:
//   node tools/spritegen/buildCoreS9Boss.ts --from-raw   # snap raw NB3 plates -> nb3_sources/ + pack sheet
//   node tools/spritegen/buildCoreS9Boss.ts              # 100% offline deterministic rebuild from committed nb3_sources/
//   node tools/spritegen/buildCoreS9Boss.ts --check      # verify sheet pixels, manifest & all art-bible gates

import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { checkSpriteSheet, decodePng } from '../gfx/png.mjs';
import { packSheet } from './buildCoreS1Boss.ts';
import {
  auditGatekeeperItems,
  buildGatekeeperPack,
  generateGatekeeperSourcesFromRaw,
  PACK_DIR,
  writeGatekeeperQa,
} from './units/bossS9/gatekeeper.ts';
import { isMain } from '../gfx/cli.mjs';

const MAIN = isMain(import.meta.url, { flags: ['--from-raw', '--check'] });

export const buildItems = () => {
  const { items, dirSets } = buildGatekeeperPack();
  return { items, dirSets };
};

function run() {
  const args = process.argv.slice(2);
  if (args.includes('--from-raw')) {
    generateGatekeeperSourcesFromRaw();
  }

  const { items, dirSets } = buildGatekeeperPack();
  const audit = auditGatekeeperItems(items);
  const { png, placed } = packSheet(items, 512);
  const decoded = decodePng(png);
  if (decoded.width > 1024 || decoded.height > 1024) {
    throw new Error(`core-s9-boss sheet ${decoded.width}x${decoded.height} exceeds 1024x1024 cap`);
  }

  const sha = createHash('sha256').update(png).digest('hex');
  const manifestObj = {
    version: 1,
    generator: 'tools/spritegen/buildCoreS9Boss.ts v2 (boss_s9_aegis_monolith — The Gatekeeper NB3)',
    image: 'sheet.png',
    imageSha256: sha,
    dirSets,
    sprites: placed.map(({ it, x, y }) => ({
      id: it.id,
      x,
      y,
      w: it.frame.w,
      h: it.frame.h,
      anchorX: it.anchorX,
      anchorY: it.anchorY,
      layer: it.layer,
      pixelScale: 1,
      silhouette: it.silhouette,
      tags: it.tags,
      ...(it.replaces ? { replaces: it.replaces } : {}),
      ...(it.extra ?? {}),
    })),
  };
  const manifestBytes = Buffer.from(`${JSON.stringify(manifestObj, null, 1)}\n`);

  const sheetPath = resolve(PACK_DIR, 'sheet.png');
  const manPath = resolve(PACK_DIR, 'manifest.json');

  if (args.includes('--check')) {
    checkSpriteSheet('core-s9-boss', readFileSync(sheetPath), png, readFileSync(manPath, 'utf8'), manifestBytes.toString());
    console.log('[check] core-s9-boss IDENTICAL', JSON.stringify({ ...audit, sheetSize: `${decoded.width}x${decoded.height}`, sha }));
    return;
  }

  mkdirSync(PACK_DIR, { recursive: true });
  writeFileSync(sheetPath, png);
  writeFileSync(manPath, manifestBytes);
  writeGatekeeperQa(decoded);

  console.log('[ok] core-s9-boss:', JSON.stringify({ ...audit, sheetSize: `${decoded.width}x${decoded.height}`, sha }));
}

if (MAIN) run();
