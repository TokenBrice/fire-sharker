#!/usr/bin/env node
// Rebuild assets/sprites/core-s10-boss (3-Form Transforming Crimson Sovereign V2, NB3 + Track L)
// and assets/ui/bosses/dossier_boss_s10_crimson_sovereign.png with Node's TypeScript stripping.
//
// Usage:
//   node tools/spritegen/buildCoreS10Boss.ts --ingest-raw   # ingest NB3 raw -> nb3_sources/ + pack + dossier
//   node tools/spritegen/buildCoreS10Boss.ts                # offline deterministic rebuild
//   node tools/spritegen/buildCoreS10Boss.ts --check        # verify byte-identical offline rebuild
import { buildSovereignV2Pack, writeSovereignV2Pack } from './units/bossS10/sovereignV2.ts';

export const buildItems = () => {
  const { items, dirSets } = buildSovereignV2Pack();
  return { items, dirSets };
};

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = new Set(process.argv.slice(2));
  writeSovereignV2Pack({
    ingestRaw: args.has('--ingest-raw'),
    check: args.has('--check'),
    preview: args.has('--preview'),
  });
}
