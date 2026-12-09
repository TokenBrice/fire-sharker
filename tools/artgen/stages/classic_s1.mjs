#!/usr/bin/env node
// Classic Stage 1 "Airbase Assault" terrain kit generator (task k1, plan §5.3 / G1). Deterministic.
//   node tools/artgen/stages/classic_s1.mjs palette           -> assets/palettes/classic_s1.json
//   node tools/artgen/stages/classic_s1.mjs refs              -> coded reference tiles for PixelLab (raw cache)
//   node tools/artgen/stages/classic_s1.mjs kit [--preview d] -> assets/tiles/classic_s1/{kit.png,kit.json}
// Organic tiles and Wang corner sets come from cached PixelLab create-tileset runs (classic_s1_pixellab.mjs),
// palette-locked and flattened in classic_s1_kit.mjs; exact geometry (sand variants, tarmac, concrete, hard-surface
// Wang sets, runway/taxiway markings, kerbs) is coded in classic_s1_tiles.mjs / classic_s1_kit.mjs.
// Wang corner bits: NW=1 NE=2 SW=4 SE=8, a set bit = that corner holds the pair's upper material.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readPng, writePng } from '../../gfx/png.mjs';
import { hexToRgb } from '../clean.mjs';
import { DEFAULT_RAW_DIR } from '../pixellab.mjs';
import { DESERT, PALETTE_JSON, ROCK } from './classic_s1_palette.mjs';
import { ROOT, concrete, sand, tarmac, tileImage } from './classic_s1_tiles.mjs';
import { buildKit } from './classic_s1_kit.mjs';

export * from './classic_s1_tiles.mjs';

// ── CLI ─────────────────────────────────────────────────────────────────────────────────────────────────────────────
const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const cmd = process.argv[2];
  if (cmd === 'palette') {
    const p = join(ROOT, 'assets/palettes/classic_s1.json');
    writeFileSync(p, `${JSON.stringify(PALETTE_JSON, null, 2)}\n`);
    console.log(`wrote ${p}`);
  } else if (cmd === 'refs') {
    mkdirSync(DEFAULT_RAW_DIR, { recursive: true });
    writePng(join(DEFAULT_RAW_DIR, 'k1_ref_sand16.png'), tileImage(sand(0)));
    writePng(join(DEFAULT_RAW_DIR, 'k1_ref_tarmac16.png'), tileImage(tarmac(0)));
    writePng(join(DEFAULT_RAW_DIR, 'k1_ref_concrete16.png'), tileImage(concrete(0)));
    console.log('wrote k1_ref_{sand,tarmac,concrete}16.png');
  } else if (cmd === 'retone') {
    // a5 (#15): deterministic, idempotent palette + kit.png shadow deepening (no PixelLab cache needed)
    const p = join(ROOT, 'assets/palettes/classic_s1.json');
    writeFileSync(p, `${JSON.stringify(PALETTE_JSON, null, 2)}\n`);
    const REMAP = {
      '#46281f': DESERT.SD2,
      '#8a5a3e': DESERT.SD,
      '#2e1612': ROCK.R0,
      '#6e3626': ROCK.R1,
    };
    const kitPath = join(ROOT, 'assets/tiles/classic_s1/kit.png');
    const img = readPng(kitPath);
    let n = 0;
    for (let i = 0; i < img.width * img.height; i++) {
      const o = i * 4;
      if (img.data[o + 3] === 0) continue;
      const h = `#${[0, 1, 2].map((k) => img.data[o + k].toString(16).padStart(2, '0')).join('')}`;
      const to = REMAP[h];
      if (!to) continue;
      img.data.set(hexToRgb(to), o);
      n++;
    }
    writePng(kitPath, img);
    console.log(`retone: wrote palette + remapped ${n} px in kit.png`);
  } else if (cmd === 'kit') {
    const ai = process.argv.indexOf('--preview');
    await buildKit({ previewDir: ai > 0 ? resolve(process.argv[ai + 1]) : null });
  } else {
    console.error('usage: classic_s1.mjs palette | retone | refs | kit [--preview dir]');
    process.exit(1);
  }
}
