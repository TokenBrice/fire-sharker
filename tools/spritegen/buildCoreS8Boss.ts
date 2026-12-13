#!/usr/bin/env node
// Rebuild assets/sprites/core-s8-boss (TEMPEST MAW) & S8 tactical dossier with Node's TypeScript stripping.
//   node tools/spritegen/buildCoreS8Boss.ts --ingest  # process raw NB3 plates -> nb3_sources/ + pack
//   node tools/spritegen/buildCoreS8Boss.ts           # deterministic offline rebuild from nb3_sources/
//   node tools/spritegen/buildCoreS8Boss.ts --check   # verify committed sheet, manifest & dossier byte-for-byte
import {
  buildTempestMawItems,
  ingestTempestMawRawPlates,
  writeTempestMawPack,
} from './units/bossS8/tempestMaw.ts';

export const buildItems = () => {
  const { items, dirSets } = buildTempestMawItems();
  return { items, dirSets };
};

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = new Set(process.argv.slice(2));
  if (args.has('--ingest')) {
    ingestTempestMawRawPlates();
    writeTempestMawPack({ checkOnly: false });
  } else if (args.has('--check')) {
    writeTempestMawPack({ checkOnly: true });
  } else {
    writeTempestMawPack({ checkOnly: false });
  }
}
