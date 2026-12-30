#!/usr/bin/env node
// Sea tone ramps for stage palettes: 12 colours in SEA_ROLES order (SH shadow, D0-D3 deep weave, D4 crest, D5 glint,
// H0-H2 shelf, F0 foam edge, F1 foam core). Copy one into a stage palette's `sea` array (then tune it there): the woven
// sea reads the ramp from the palette, so a stage's water style is its ramp plus its config's `water` options.
// Run to render the weave in every ramp side by side:  node tools/tilegen/stage/seaRamps.mjs <out dir>
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { isMain } from '../../gfx/cli.mjs';
import { encodePng, scaleNearest } from '../../gfx/png.mjs';
import { SEA_FRAMES, SEA_ZONE } from '../../../src/render/terrain/stageTiles/geometry.ts';
import { rgbOf } from '../palette.mjs';
import { PAT, VARIANTS, buildPatterns, rolesFromRamp } from './sea.mjs';

export const SEA_RAMPS = {
  /** Classic Stage 2 (owner-approved): deep navy weave, teal shelf. */
  harbourNavy: ['#010c1f', '#031a35', '#062947', '#09395b', '#0e5072', '#2f7d93', '#7fbccb', '#0c4f6e', '#156a86', '#2e8ea3', '#9fdde0', '#eefafa'],
  /** Reef and island stages: saturated dark teal weave, turquoise shelf. */
  tropicalTurquoise: ['#011a20', '#032c36', '#054049', '#08565d', '#0c6d72', '#2f9e9c', '#9be0d4', '#0e8483', '#18a39d', '#35c2b2', '#b6f0e2', '#f2fffb'],
  /** Ice-field stages: cold blue-grey weave, pale slate shelf (still dark: never a flat grey). */
  arcticSlate: ['#050b18', '#0b182c', '#112440', '#183252', '#214266', '#4f7395', '#a8c4da', '#285066', '#36687f', '#4f879c', '#c4dce6', '#f4f9fc'],
  // t3: Foundry molten slag ramp — dark basalt crust (SH/D0/D1), deep crimson-red molten body (D2/D3/H0), thin blazing orange/amber/gold veins (D4/D5/H1/H2/F0/F1)
  moltenSlag: ['#120b12', '#1e1116', '#341618', '#5a1914', '#862214', '#b83a14', '#e48a22', '#6e1c14', '#a22c14', '#cf4e18', '#e28624', '#e4c65e'],
  // end t3
};

/** Weave panel per ramp: dark patch, deep weave, shelf, foam edge (frame 0), `w` x `h` logical px. */
export function rampPanel(ramp, w = 96, h = 144) {
  const roles = rolesFromRamp(ramp.map((_, i) => i + 1));
  const pat = buildPatterns(roles, 'A');
  const rgb = [[0, 0, 0], ...ramp.map(rgbOf)];
  const img = { width: w, height: h, data: new Uint8Array(w * h * 4) };
  const zoneAt = (y) => (y < h * 0.3 ? SEA_ZONE.DARK : y < h * 0.72 ? SEA_ZONE.DEEP : y < h * 0.92 ? SEA_ZONE.SHELF : SEA_ZONE.FOAM_EDGE);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const z = zoneAt(y);
    const code = pat[((z * VARIANTS + 0) * SEA_FRAMES + 0) * PAT * PAT + (y % PAT) * PAT + (x % PAT)];
    img.data.set([...rgb[code], 255], (y * w + x) * 4);
  }
  return img;
}

if (isMain(import.meta.url, { positionals: true })) {
  const out = resolve(process.argv[2] ?? '.');
  mkdirSync(out, { recursive: true });
  const panels = Object.values(SEA_RAMPS).map((r) => rampPanel(r));
  const gap = 4, w = panels.reduce((a, p) => a + p.width + gap, -gap), h = panels[0].height;
  const strip = { width: w, height: h, data: new Uint8Array(w * h * 4).fill(255) };
  let ox = 0;
  for (const p of panels) {
    for (let y = 0; y < h; y++) strip.data.set(p.data.subarray(y * p.width * 4, (y + 1) * p.width * 4), (y * w + ox) * 4);
    ox += p.width + gap;
  }
  writeFileSync(join(out, 'sea-ramps-1x.png'), encodePng(strip));
  writeFileSync(join(out, 'sea-ramps-3x.png'), encodePng(scaleNearest(strip, 3)));
  console.log(Object.keys(SEA_RAMPS).join(' | '), '->', out);
}
