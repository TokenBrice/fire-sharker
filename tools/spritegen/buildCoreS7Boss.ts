#!/usr/bin/env node
// Rebuild assets/sprites/core-s7-boss with Node's TypeScript stripping.
// Packs the Nano Banana 3 Obsidian Ouroboros articulated drill-wyrm plates + breach/fire VFX
// alongside retained legacy S7 plates (inside <= 1024x1024 and <= 32 machine colors) so existing
// S7 tests stay green until Wave 2 rewires `s7MagmaBehemoth.ts`.
//
// Usage:
//   node tools/spritegen/buildCoreS7Boss.ts --ingest   # raw NB3 -> nb3_sources/ -> sheet.png + manifest.json
//   node tools/spritegen/buildCoreS7Boss.ts            # deterministic offline rebuild from nb3_sources/
//   node tools/spritegen/buildCoreS7Boss.ts --check    # verify byte-identical offline rebuild
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { readPng, scaleNearest, writePng } from '../gfx/png.mjs';
import { packSheet } from './buildCoreS1Boss.ts';
import { behemoth } from './units/bossS7/behemoth.ts';
import {
  buildOuroborosDossier,
  buildOuroborosItems,
  ingestOuroborosDossierSource,
  ingestOuroborosSources,
} from './units/bossS7/ouroboros.ts';
import { buildPack } from './units/bossS7/pack.ts';

const DIR = resolve(import.meta.dirname, '../../assets/sprites/core-s7-boss');

export const buildItems = () => {
  const legacy = buildPack(behemoth());
  const ouro = buildOuroborosItems();
  return {
    items: [...legacy.items, ...ouro.items],
    dirSets: [...legacy.dirSets, ...ouro.dirSets],
  };
};

function runCli() {
  const args = process.argv.slice(2);
  if (args.includes('--ingest')) {
    ingestOuroborosSources();
    ingestOuroborosDossierSource();
  }
  const checkOnly = args.includes('--check');
  const pvIdx = args.indexOf('--preview');
  const previewPath = pvIdx >= 0 ? resolve(args[pvIdx + 1]!) : null;
  const dossierPvIdx = args.indexOf('--dossier-preview');
  const dossierPreviewPath = dossierPvIdx >= 0 ? resolve(args[dossierPvIdx + 1]!) : null;

  const { items, dirSets } = buildItems();
  const { png, placed } = packSheet(items, 1024);
  const imgSha = createHash('sha256').update(png).digest('hex');
  const manifest = {
    version: 1,
    generator: 'tools/spritegen v2 (boss_s7_magma_behemoth / Obsidian Ouroboros NB3)',
    image: 'sheet.png',
    imageSha256: imgSha,
    dirSets,
    sprites: placed.map(({ it, x, y }) => ({
      id: it.id, x, y, w: it.frame.w, h: it.frame.h, anchorX: it.anchorX, anchorY: it.anchorY,
      layer: it.layer, pixelScale: 1, silhouette: it.silhouette, tags: it.tags, ...it.extra,
    })),
  };
  const manBuf = Buffer.from(`${JSON.stringify(manifest, null, 1)}\n`, 'utf8');
  const manSha = createHash('sha256').update(manBuf).digest('hex');

  const maxY = Math.max(...placed.map((p) => p.y + p.it.frame.h));
  if (maxY > 1024) {
    throw new Error(`core-s7-boss sheet height ${maxY} > 1024 cap!`);
  }

  const sheetPath = resolve(DIR, 'sheet.png');
  const manPath = resolve(DIR, 'manifest.json');

  if (checkOnly) {
    const diskPng = existsSync(sheetPath) ? readFileSync(sheetPath) : null;
    const diskMan = existsSync(manPath) ? readFileSync(manPath) : null;
    if (!diskPng || Buffer.compare(diskPng, png) !== 0) {
      throw new Error(`core-s7-boss/sheet.png differs from deterministic offline rebuild`);
    }
    if (!diskMan || Buffer.compare(diskMan, manBuf) !== 0) {
      throw new Error(`core-s7-boss/manifest.json differs from deterministic offline rebuild`);
    }
    console.log(`[CHECK OK] core-s7-boss: ${items.length} sprites, 1024x${maxY}, sheet=${imgSha}, manifest=${manSha}`);
    buildOuroborosDossier({ checkOnly: true });
    return;
  }

  mkdirSync(DIR, { recursive: true });
  writeFileSync(sheetPath, png);
  writeFileSync(manPath, manBuf);
  if (previewPath) {
    writePng(previewPath, scaleNearest(readPng(sheetPath), 2));
  }
  console.log(`boss_s7_magma_behemoth (Obsidian Ouroboros) ${items.length} sprites 1024x${maxY} sheet=${imgSha} manifest=${manSha}`);
  buildOuroborosDossier({ checkOnly: false, previewPath: dossierPreviewPath });
}

if (import.meta.url === `file://${process.argv[1]}`) runCli();
