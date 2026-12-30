#!/usr/bin/env node
// Rebuild assets/sprites/core-s10-boss (3-Form Transforming Crimson Sovereign V2, NB3 + Track L) with Node's
// TypeScript stripping. The 64x40 dossier belongs to buildCoreBossDossiers7to10.ts.
//
// Usage:
//   node tools/spritegen/buildCoreS10Boss.ts --ingest-raw   # ingest NB3 raw -> nb3_sources/ + pack
//   node tools/spritegen/buildCoreS10Boss.ts                # offline deterministic rebuild
//   node tools/spritegen/buildCoreS10Boss.ts --check        # verify sheet pixels, manifest and MAPPING.md (read-only)
import { buildSovereignV2Pack, writeSovereignV2Pack } from './units/bossS10/sovereignV2.ts';
import { isMain } from '../gfx/cli.mjs';

const MAIN = isMain(import.meta.url, { flags: ['--ingest-raw', '--check', '--preview'] });

export const buildItems = () => {
  const { items, dirSets } = buildSovereignV2Pack();
  return { items, dirSets };
};

if (MAIN) {
  const args = new Set(process.argv.slice(2));
  writeSovereignV2Pack({
    ingestRaw: args.has('--ingest-raw'),
    check: args.has('--check'),
    preview: args.has('--preview'),
  });
}
