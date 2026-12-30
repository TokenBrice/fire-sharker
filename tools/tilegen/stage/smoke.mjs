#!/usr/bin/env node
// Smoke build of the unedited template config (configs/_template.mjs) for another stage, in a scratch root, from a
// synthetic kit in the shape the roll-out kits use: assets/tiles/<stage>/kit.{png,json} with exact stage-palette
// colours (Stage 2's PixelLab tiles re-saved in the target palette) and a palette whose sea ramp is a SEA_RAMPS preset.
// Proves a kit of that shape drops straight into the pipeline. Nothing is written to the repo.
//   node tools/tilegen/stage/smoke.mjs [<stage> [<ramp>]] [--preview <dir>]
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isMain } from '../../gfx/cli.mjs';
import { encodePng, readPng } from '../../gfx/png.mjs';
import { loadStagePalette } from '../palette.mjs';
import { assembleStage } from './assemble.mjs';
import * as template from './configs/_template.mjs';
import { PILOT_P_LOCK } from './configs/classic_s2.mjs';
import { CODE } from './sea.mjs';
import { SEA_RAMPS } from './seaRamps.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');

export function smokeStage({ stage = 'classic_s3', ramp = 'tropicalTurquoise', preview = null } = {}) {
  // Before the scratch directory exists: `stage` becomes part of paths in it, and an unknown ramp has no colours.
  if (!/^[a-z0-9_]+$/.test(stage)) throw new Error(`invalid stage '${stage}'`);
  if (!Object.hasOwn(SEA_RAMPS, ramp)) throw new Error(`unknown sea ramp '${ramp}' (${Object.keys(SEA_RAMPS).join(', ')})`);
  const tmp = mkdtempSync(join(tmpdir(), 'tilegen-smoke-'));
  try {
    const put = (rel, data) => { mkdirSync(dirname(join(tmp, rel)), { recursive: true }); writeFileSync(join(tmp, rel), data); };
    mkdirSync(join(tmp, 'src/content/classic'), { recursive: true });
    copyFileSync(join(ROOT, 'src/content/classic/classicTilemaps.ts'), join(tmp, 'src/content/classic/classicTilemaps.ts'));
    // palette: Stage 2's land ramps with the chosen sea tone ramp
    const pal = JSON.parse(readFileSync(join(ROOT, 'assets/palettes/classic_s2.json'), 'utf8'));
    const palFile = `assets/palettes/${stage}.json`;
    put(palFile, JSON.stringify({ ...pal, stage, sea: SEA_RAMPS[ramp] }, null, 1));
    const P = loadStagePalette(join(tmp, palFile));
    // kit: pilot-p re-saved in exact target-palette colours (pilot-p lock -> Stage 2 codes -> hex; sea -> deep weave D1)
    const idx = JSON.parse(readFileSync(join(ROOT, 'assets/tiles/pilot-p/classic_s2.json'), 'utf8'));
    const src = readPng(join(ROOT, 'assets/tiles/pilot-p', idx.image));
    const V = P.ramps.vegetation, G = P.ramps.ground;
    const lockCode = (i) => (i <= 1 ? i : i <= 10 ? CODE.DEEP : i <= 19 ? V[i - 11] : G[i - 20]);
    const toHex = new Map(PILOT_P_LOCK.map((h, i) => [h.slice(0, 7), lockCode(i)]));
    const out = { width: src.width, height: src.height, data: new Uint8Array(src.data) };
    for (let o = 0; o < out.data.length; o += 4) {
      const hex = `#${[0, 1, 2].map((c) => src.data[o + c].toString(16).padStart(2, '0')).join('')}`;
      const code = toHex.get(hex);
      if (code === undefined || code === 0) continue;
      const rgb = P.rgb[code === CODE.DEEP ? P.ramps.sea[2] : code];
      out.data.set([...rgb, 255], o);
    }
    put(`assets/tiles/${stage}/kit.png`, encodePng(out));
    put(`assets/tiles/${stage}/kit.json`, JSON.stringify({ ...idx, stage, palette: palFile, image: 'kit.png' }));
    const mod = { ...template, stage, palette: { ...template.palette, file: palFile } };
    return { palette: P.hex.slice(1), ...assembleStage(tmp, mod, { preview }) };
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

if (isMain(import.meta.url, { values: ['--preview'], positionals: true })) {
  const args = process.argv.slice(2);
  const pi = args.indexOf('--preview');
  const dir = pi >= 0 ? resolve(args[pi + 1]) : null;
  const pos = args.filter((a, i) => !a.startsWith('--') && !(pi >= 0 && i === pi + 1));
  const { stats, previews } = smokeStage({ stage: pos[0], ramp: pos[1], preview: dir ? { frame: 0 } : null });
  console.log(JSON.stringify({ tiles: stats.tiles, agreement: stats.agreement, materials: stats.vertexMaterials, notches: stats.notches.length }));
  if (dir) {
    mkdirSync(dir, { recursive: true });
    for (const [name, bytes] of Object.entries(previews)) writeFileSync(join(dir, name), bytes);
  }
}
