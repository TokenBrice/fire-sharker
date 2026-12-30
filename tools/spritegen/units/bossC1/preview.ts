#!/usr/bin/env node
// b1 look-and-fix preview: composites hull + gun + turret frames at their anchors into single PNGs (no FX).
//   node tools/spritegen/units/bossC1/preview.ts <outDir>
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { encodePng } from '../../../gfx/png.mjs';
import { render, type Frame, type RenderSpec } from '../../render.ts';
import { GUN_SPEC, HULL_SPEC, TURRET_SPEC, WRECK_SPEC, dirRad, gunBody, hullDecals, hullMesh, turretBody, turretFrame, wreckMesh } from './tank.ts';
import { isMain } from '../../../gfx/cli.mjs';

if (isMain(import.meta.url, { positionals: true })) {
  const out = resolve(process.argv[2] ?? '.');
  mkdirSync(out, { recursive: true });
  const W = 124, H = 136, CX = 62, CY = 64;
  function blit(dst: Uint8Array, f: Frame, spec: RenderSpec, dx = 0, dy = 0): void {
    for (let y = 0; y < f.h; y++) for (let x = 0; x < f.w; x++) {
      const i = (y * f.w + x) * 4;
      if (!f.rgba[i + 3]) continue;
      const X = CX - spec.ax + x + dx, Y = CY - spec.ay + y + dy;
      if (X < 0 || Y < 0 || X >= W || Y >= H) continue;
      dst.set(f.rgba.subarray(i, i + 4), (Y * W + X) * 4);
    }
  }
  const hull = render(hullMesh(0), HULL_SPEC, hullDecals());
  for (const k of [8, 6, 10, 0, 4]) {
    const img = new Uint8Array(W * H * 4);
    blit(img, hull, HULL_SPEC);
    blit(img, render(turretFrame(gunBody(), dirRad(k)), GUN_SPEC), GUN_SPEC);
    blit(img, render(turretFrame(turretBody(), dirRad(k)), TURRET_SPEC), TURRET_SPEC);
    writeFileSync(resolve(out, `c1-d${String(k).padStart(2, '0')}.png`), encodePng({ width: W, height: H, data: img }));
  }
  const wr = render(wreckMesh(), WRECK_SPEC);
  const img = new Uint8Array(W * H * 4); blit(img, wr, WRECK_SPEC);
  writeFileSync(resolve(out, 'c1-wreck.png'), encodePng({ width: W, height: H, data: img }));
}
