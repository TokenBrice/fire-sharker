#!/usr/bin/env node
// Rebuild assets/sprites/core-s9-boss ("THE GATEKEEPER" — Modular Rail Bastion) + S9 64x40 tactical dossier.
//
// Usage:
//   node tools/spritegen/buildCoreS9Boss.ts --from-raw   # snap raw NB3 plates -> nb3_sources/ + pack sheet + dossier
//   node tools/spritegen/buildCoreS9Boss.ts              # 100% offline deterministic rebuild from committed nb3_sources/
//   node tools/spritegen/buildCoreS9Boss.ts --check      # verify byte-identical offline rebuild & all art-bible gates

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { decodePng } from '../gfx/png.mjs';
import { packSheet } from './buildCoreS1Boss.ts';
import {
  auditGatekeeperItems,
  buildGatekeeperDossier,
  buildGatekeeperPack,
  DOSSIER_OUT_PATH,
  DOSSIER_SRC_PATH,
  generateGatekeeperSourcesFromRaw,
  PACK_DIR,
  writeGatekeeperQa,
} from './units/bossS9/gatekeeper.ts';

export const buildItems = () => {
  const { items, dirSets } = buildGatekeeperPack();
  return { items, dirSets };
};

function run() {
  const args = process.argv.slice(2);
  if (args.includes('--from-raw')) {
    generateGatekeeperSourcesFromRaw();
  }

  const { items, dirSets, sourceImgs } = buildGatekeeperPack();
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
  const dossier = buildGatekeeperDossier(sourceImgs);

  const sheetPath = resolve(PACK_DIR, 'sheet.png');
  const manPath = resolve(PACK_DIR, 'manifest.json');

  if (args.includes('--check')) {
    const checks: [string, string, Uint8Array][] = [
      ['assets/sprites/core-s9-boss/sheet.png', sheetPath, png],
      ['assets/sprites/core-s9-boss/manifest.json', manPath, manifestBytes],
      ['assets/ui/bosses/sources/dossier_boss_s9_aegis_monolith.png', DOSSIER_SRC_PATH, dossier.srcPng],
      ['assets/ui/bosses/dossier_boss_s9_aegis_monolith.png', DOSSIER_OUT_PATH, dossier.outPng],
    ];
    let bad = 0;
    for (const [label, path, bytes] of checks) {
      const same = existsSync(path) && Buffer.compare(readFileSync(path), bytes) === 0;
      console.log(`${same ? 'identical' : 'DIFFERS  '} ${label}`);
      if (!same) bad++;
    }
    console.log('[audit-boss]', JSON.stringify({ ...audit, sheetSize: `${decoded.width}x${decoded.height}`, sha }));
    console.log('[audit-dossier]', JSON.stringify(dossier.audit));
    process.exit(bad ? 1 : 0);
  }

  mkdirSync(PACK_DIR, { recursive: true });
  writeFileSync(sheetPath, png);
  writeFileSync(manPath, manifestBytes);
  mkdirSync(dirname(DOSSIER_SRC_PATH), { recursive: true });
  writeFileSync(DOSSIER_SRC_PATH, dossier.srcPng);
  writeFileSync(DOSSIER_OUT_PATH, dossier.outPng);
  writeGatekeeperQa(decoded, decodePng(dossier.outPng));

  console.log('[ok] core-s9-boss:', JSON.stringify({ ...audit, sheetSize: `${decoded.width}x${decoded.height}`, sha }));
  console.log('[ok] dossier_boss_s9_aegis_monolith:', JSON.stringify(dossier.audit));
}

if (import.meta.url === `file://${process.argv[1]}`) run();
