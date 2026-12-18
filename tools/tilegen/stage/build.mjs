#!/usr/bin/env node
// Stage tileset + visual map build (plan §5.3). Deterministic; see tools/tilegen/README.md.
//   node tools/tilegen/stage/build.mjs <stage> [--check] [--preview <dir>] [--frame <n>] [--weave A|B|C]
// Writes assets/tiles/<stage>/tileset.{png,json} and assets/maps/<stage>.json from configs/<stage>.mjs.
// --check regenerates in memory and exits non-zero unless PNG pixels and JSON bytes match the committed files.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { pngPixelsEqual } from '../../gfx/png.mjs';
import { assembleStage } from './assemble.mjs';
import { assembleCoreStage, installTsHooks } from './core.mjs'; // b1: Core analytic-field stage front end

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
installTsHooks(ROOT); // b1: allow Core configs to import src/render/terrain/sector*.ts directly
const args = process.argv.slice(2);
const flag = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
const stage = args[0];
const configPath = join(dirname(fileURLToPath(import.meta.url)), 'configs', `${stage}.mjs`);
if (!stage || stage.startsWith('--') || !existsSync(configPath)) {
  console.error(`usage: build.mjs <stage> [--check] [--preview <dir>] [--frame <n>] [--weave A|B|C]\nno config ${configPath}`);
  process.exit(2);
}
const mod = await import(pathToFileURL(configPath).href);
const previewDir = flag('--preview') ? resolve(flag('--preview')) : null;
const buildFn = mod.mode === 'core' ? assembleCoreStage : assembleStage; // b1
const { files, stats, previews } = buildFn(ROOT, mod, {
  weave: flag('--weave'),
  preview: previewDir ? { frame: Number(flag('--frame') ?? 0) || 0 } : null,
});

if (args.includes('--check')) {
  let bad = 0;
  for (const [rel, bytes] of Object.entries(files)) {
    const p = join(ROOT, rel);
    const disk = existsSync(p) ? readFileSync(p) : null;
    const same = disk && (rel.endsWith('.png') ? pngPixelsEqual(disk, bytes).equal : disk.equals(bytes));
    console.log(`${same ? 'identical' : 'DIFFERS  '} ${rel}`);
    if (!same) bad++;
  }
  process.exit(bad ? 1 : 0);
}
for (const [rel, bytes] of Object.entries(files)) {
  mkdirSync(dirname(join(ROOT, rel)), { recursive: true });
  writeFileSync(join(ROOT, rel), bytes);
}
console.log(JSON.stringify(stats));
if (previewDir) {
  mkdirSync(previewDir, { recursive: true });
  for (const [name, bytes] of Object.entries(previews)) writeFileSync(join(previewDir, name), bytes);
  console.log('preview', previewDir);
}
