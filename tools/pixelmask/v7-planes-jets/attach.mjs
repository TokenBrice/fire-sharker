#!/usr/bin/env node
// p1 (v7-planes-jets): print the exhaust attach points measured on the compiled P1 bank frames, in logical px from
// the hull anchor (= sim hitbox): x = where the plume anchor goes (left edge of the nozzle column; the wasp's 4 px plume straddles it), y = first free
// row under the nozzle. Copy into src/render/sprites/v7PlanesJets.ts (V7_JET_EXHAUST) when the art changes.
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadUnitsPalette, compileAllSprites } from '../lib.mjs';
import { PLANES, BANKS } from './geometry.mjs';
import { isMain } from '../../gfx/cli.mjs';

if (isMain(import.meta.url, {})) {
  const HERE = dirname(fileURLToPath(import.meta.url));
  const palette = loadUnitsPalette(resolve(HERE, '../../../assets/palettes/units.json'));
  const byId = new Map(compileAllSprites(resolve(HERE, 'sprites'), palette).map((s) => [s.id, s]));
  const D = 46, Z_REF = 1.8;
  const out = {};
  for (const def of Object.values(PLANES)) {
    out[def.key] = {};
    for (const [bank, deg] of Object.entries(BANKS)) {
      const s = byId.get(`v8s_jet_${def.key}_p1_${bank}`);
      const th = (deg * Math.PI) / 180;
      out[def.key][bank] = def.nozzles.map(([nx]) => {
        const z = 1.7;
        const xr = nx * Math.cos(th) + z * Math.sin(th), zr = -nx * Math.sin(th) + z * Math.cos(th);
        const sx = xr * (D / (D - (zr - Z_REF)));
        // even-width plume (wasp, 4 px) straddles the point: round; odd-width plumes centre on the column: floor
        const col = (def.key === 'wasp' ? Math.round(sx) : Math.floor(sx)) + s.anchorX;
        let last = -1;
        for (let y = 0; y < s.h; y++) if (s.cells[y * s.w + col]) last = y;
        return [col - s.anchorX, last + 1 - s.anchorY];
      });
    }
  }
  for (const [k, v] of Object.entries(out)) console.log(k, JSON.stringify(v));
}
