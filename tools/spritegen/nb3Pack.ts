// Shared CLI tail of the builders whose committed pack carries `nb3_sources/` overlays applied by a separate step.
import { basename } from 'node:path';
import { applyNb3UnitPack } from '../artgen/apply_nb3_pack.mjs';
import { applyNb3BossPack } from '../artgen/bosses/apply_nb3_boss.mjs';
import { writePack } from './pack.ts';

/**
 * Write the base render into `dir`. With `--check`, overlay the committed `nb3_sources/` on it in memory instead and
 * throw unless the result matches the committed sheet and manifest; nothing is written.
 */
export function writeOrCheckPack(dir: string, png: Uint8Array, manifestText: string, summary: string): void {
  if (process.argv.includes('--check')) {
    const pack = basename(dir);
    (pack.endsWith('-boss') ? applyNb3BossPack : applyNb3UnitPack)(pack, { checkOnly: true, base: { png, manifestText } });
    console.log(`[CHECK OK] ${pack}: ${summary}`);
    return;
  }
  writePack(dir, png, manifestText);
  console.log(`${summary} -> ${dir}/sheet.png`);
}
