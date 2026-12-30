#!/usr/bin/env node
// Phase 1 Step 1.4 contact-sheet filmstrip generator (headless, no browser).
// Renders 1x and 4x filmstrips of all 8 v8 flamethrower frames (+ crowns & nozzle flares)
// and all 3 native-size explosions (24x24 8f, 44x44 10f, 72x72 12f) on black and mid-green,
// showing both solid albedo and albedo + additive emissive bloom.
import { createServer } from 'vite';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { mkdirSync } from 'node:fs';
import { writePng, scaleNearest } from '../gfx/png.mjs';
import { isMain } from '../gfx/cli.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

if (isMain(import.meta.url, { values: ['--out'] })) { // body not indented, to keep blame on this one-off script
const outArgIdx = process.argv.indexOf('--out');
const OUT = resolve(ROOT, outArgIdx >= 0 && process.argv[outArgIdx + 1] ? process.argv[outArgIdx + 1] : 'agents/graphics-review/phase1/p1e');
mkdirSync(OUT, { recursive: true });

function parseHex(hex) {
  const n = parseInt(hex.replace('#', ''), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function makeCanvas(w, h, bgHex) {
  const [r, g, b] = parseHex(bgHex);
  const data = new Uint8Array(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    const o = i * 4;
    data[o] = r;
    data[o + 1] = g;
    data[o + 2] = b;
    data[o + 3] = 255;
  }
  return { width: w, height: h, data };
}

function blitSprite(dst, sp, ox, oy, withEmissive = false, emissiveStrength = 0.65) {
  for (let y = 0; y < sp.height; y++) {
    const dy = oy + y;
    if (dy < 0 || dy >= dst.height) continue;
    for (let x = 0; x < sp.width; x++) {
      const dx = ox + x;
      if (dx < 0 || dx >= dst.width) continue;
      const si = (y * sp.width + x) * 4;
      const di = (dy * dst.width + dx) * 4;
      const a = sp.rgba[si + 3] / 255;
      if (a > 0) {
        dst.data[di] = Math.round(sp.rgba[si] * a + dst.data[di] * (1 - a));
        dst.data[di + 1] = Math.round(sp.rgba[si + 1] * a + dst.data[di + 1] * (1 - a));
        dst.data[di + 2] = Math.round(sp.rgba[si + 2] * a + dst.data[di + 2] * (1 - a));
      }
      if (withEmissive && sp.emissiveRgba) {
        const ea = (sp.emissiveRgba[si + 3] / 255) * emissiveStrength;
        if (ea > 0) {
          dst.data[di] = Math.min(255, Math.round(dst.data[di] + sp.emissiveRgba[si] * ea));
          dst.data[di + 1] = Math.min(255, Math.round(dst.data[di + 1] + sp.emissiveRgba[si + 1] * ea));
          dst.data[di + 2] = Math.min(255, Math.round(dst.data[di + 2] + sp.emissiveRgba[si + 2] * ea));
        }
      }
    }
  }
}

/**
 * Render multi-row filmstrip sheet.
 * Each row = { sprites: BakedSprite[], withEmissive?: boolean, emissiveStrength?: number }.
 */
function renderRows(rows, bgHex, pad = 4) {
  const rowHeights = rows.map((r) => Math.max(...r.sprites.map((s) => s.height)) + pad * 2);
  const rowWidths = rows.map((r) => {
    const cw = Math.max(...r.sprites.map((s) => s.width)) + pad * 2;
    return cw * r.sprites.length;
  });
  const W = Math.max(...rowWidths);
  const H = rowHeights.reduce((a, b) => a + b, 0);
  const img = makeCanvas(W, H, bgHex);
  let curY = 0;
  for (let ri = 0; ri < rows.length; ri++) {
    const r = rows[ri];
    const cw = Math.max(...r.sprites.map((s) => s.width)) + pad * 2;
    const rh = rowHeights[ri];
    for (let ci = 0; ci < r.sprites.length; ci++) {
      const sp = r.sprites[ci];
      const ox = ci * cw + Math.floor((cw - sp.width) / 2);
      const oy = curY + Math.floor((rh - sp.height) / 2);
      blitSprite(img, sp, ox, oy, r.withEmissive ?? false, r.emissiveStrength ?? 0.65);
    }
    curY += rh;
  }
  return img;
}

const vite = await createServer({ root: ROOT, appType: 'custom', server: { middlewareMode: true }, logLevel: 'error' });
try {
  const v8Fx = await vite.ssrLoadModule('/src/render/sprites/bakery/v8Fx.ts');
  const baked = v8Fx.bakeV8FxSprites1x();
  const pick = (ids) => ids.map((id) => {
    const s = baked.get(id);
    if (!s) throw new Error(`missing sprite ${id}`);
    return s;
  });

  const BGS = [
    ['black', '#0b0d14'],
    ['midgreen', '#4e7a3c'],
  ];

  // 1. Flamethrower contact-sheet filmstrips (8 body frames x max/wide, 4 crowns, 3 nozzles + 3 bulbs, albedo + additive)
  const flameRows = [
    { sprites: pick(v8Fx.V8_FLAMER_MAX_IDS), withEmissive: false },
    { sprites: pick(v8Fx.V8_FLAMER_MAX_IDS), withEmissive: true, emissiveStrength: 0.55 },
    { sprites: pick(v8Fx.V8_FLAMER_WIDE_IDS), withEmissive: true, emissiveStrength: 0.55 },
    { sprites: [...pick(v8Fx.V8_FLAMER_CROWN_HI_IDS), ...pick(v8Fx.V8_FLAMER_CROWN_LO_IDS)], withEmissive: true, emissiveStrength: 0.55 },
    { sprites: [...pick(v8Fx.V8_FLAMER_MUZZLE_T3_IDS), ...pick(v8Fx.V8_FLAMER_MUZZLE_T2_IDS), ...pick(v8Fx.V8_FLAMER_BULB_IDS)], withEmissive: true, emissiveStrength: 0.7 },
  ];

  // 2. Explosion contact-sheet filmstrips (each size: row 1 = solid albedo, row 2 = albedo + additive bloom)
  const expSets = [
    ['exp-small-24', v8Fx.V8_EXP_SM_IDS],
    ['exp-medium-44', v8Fx.V8_EXP_MD_IDS],
    ['exp-large-72', v8Fx.V8_EXP_LG_IDS],
  ];

  for (const [bgName, bgHex] of BGS) {
    const flameImg = renderRows(flameRows, bgHex, 4);
    writePng(resolve(OUT, `sheet-flame-${bgName}-1x.png`), flameImg);
    writePng(resolve(OUT, `sheet-flame-${bgName}-4x.png`), scaleNearest(flameImg, 4));

    // Also render a combined all-3-explosions filmstrip sheet (4x) + per-size 4x filmstrips
    const combinedExpRows = [];
    for (const [expName, ids] of expSets) {
      const sps = pick(ids);
      const img = renderRows(
        [
          { sprites: sps, withEmissive: false },
          { sprites: sps, withEmissive: true, emissiveStrength: 0.78 },
        ],
        bgHex,
        4,
      );
      writePng(resolve(OUT, `sheet-${expName}-${bgName}-1x.png`), img);
      writePng(resolve(OUT, `sheet-${expName}-${bgName}-4x.png`), scaleNearest(img, 4));
      combinedExpRows.push({ sprites: sps, withEmissive: true, emissiveStrength: 0.78 });
    }
    const allExp = renderRows(combinedExpRows, bgHex, 4);
    writePng(resolve(OUT, `sheet-explosions-all-${bgName}-1x.png`), allExp);
    writePng(resolve(OUT, `sheet-explosions-all-${bgName}-4x.png`), scaleNearest(allExp, 4));
  }

  console.log(`Wrote p1e contact-sheet filmstrips -> ${OUT}`);
} finally {
  await vite.close();
}
}
