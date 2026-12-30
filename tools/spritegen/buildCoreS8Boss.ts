#!/usr/bin/env node
// Rebuild assets/sprites/core-s8-boss (TEMPEST MAW) with Node's TypeScript stripping.
//   node tools/spritegen/buildCoreS8Boss.ts --ingest  # process raw NB3 plates -> nb3_sources/ + pack
//   node tools/spritegen/buildCoreS8Boss.ts           # deterministic offline rebuild from nb3_sources/
//   node tools/spritegen/buildCoreS8Boss.ts --check   # verify the committed sheet pixels and manifest (read-only)
import {
  buildTempestMawItems,
  ingestTempestMawRawPlates,
  writeTempestMawPack,
} from './units/bossS8/tempestMaw.ts';
import { isMain } from '../gfx/cli.mjs';

const MAIN = isMain(import.meta.url, { flags: ['--ingest', '--check'] });

export const buildItems = () => {
  const { items, dirSets } = buildTempestMawItems();
  return { items, dirSets };
};

if (MAIN) {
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
