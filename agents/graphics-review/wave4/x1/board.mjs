#!/usr/bin/env node
// x1 look-and-fix board (own art only): beam Lv 1/4/6 columns, muzzle, weld, seekers (16 headings), trail puffs and
// burst over flat Stage 2 / 6 / 9 terrain swatches, next to a magenta enemy-bullet marker, a spread bolt and a flamer
// ribbon for colour distinctness. Usage: node agents/graphics-review/wave4/x1/board.mjs <out.png> [scale]
import { createServer } from 'vite';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { writePng, scaleNearest } from '../../../../tools/gfx/png.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const outPath = resolve(process.argv[2] ?? 'board.png');
const scale = Number(process.argv[3] ?? 3);
const TERRAINS = [
  ['grass', 0x3c9a3e], ['grass_lt', 0x62b84a], ['forest', 0x164a24], ['sand', 0xdfc083],
  ['sea_dark', 0x062947], ['tarmac', 0x525964], ['concrete', 0xafb4ba], ['snow', 0xdde2dc], ['s6_dune', 0xd8a866],
];
const vite = await createServer({ root: ROOT, appType: 'custom', server: { middlewareMode: true }, logLevel: 'error' });
try {
  const fx = await vite.ssrLoadModule('/src/render/sprites/bakery/v8Fx.ts');
  const sp = fx.bakeV8FxSprites1x();
  const COLW = 92, H = 250;
  const W = COLW * TERRAINS.length;
  const img = { width: W, height: H, data: new Uint8Array(W * H * 4) };
  const put = (x, y, rgb, a = 1) => {
    if (x < 0 || y < 0 || x >= W || y >= H) return;
    const i = (y * W + x) * 4;
    for (let k = 0; k < 3; k++) img.data[i + k] = Math.round(((rgb >> (16 - 8 * k)) & 255) * a + img.data[i + k] * (1 - a));
    img.data[i + 3] = 255;
  };
  const blit = (id, cx, cy, clipBottom = Infinity) => {
    const s = sp.get(id);
    if (!s) throw new Error(`missing ${id}`);
    const x0 = Math.round(cx - s.anchorX * s.width), y0 = Math.round(cy - s.anchorY * s.height);
    for (let y = 0; y < s.height; y++) for (let x = 0; x < s.width; x++) {
      if (y0 + y >= clipBottom) continue;
      const i = (y * s.width + x) * 4, a = s.rgba[i + 3] / 255;
      if (a > 0) put(x0 + x, y0 + y, (s.rgba[i] << 16) | (s.rgba[i + 1] << 8) | s.rgba[i + 2], a);
    }
  };
  const bullet = (cx, cy) => {
    for (let y = -4; y <= 4; y++) for (let x = -4; x <= 4; x++) {
      const d = Math.hypot(x, y);
      if (d <= 4) put(cx + x, cy + y, d > 3.3 ? 0x160520 : d > 2.2 ? 0xd41ae8 : d > 1.2 ? 0xff38d4 : 0xffffff);
    }
  };
  const beam = (laneX, noseY, lv, t, ids) => {
    // Segments 42 px apart; segment i (from the nose) is 3i ticks older than the newest.
    for (let i = 5; i >= 0; i--) {
      const age = 3 * i + t;
      const cy = noseY - 4 - 14 * age + 26; // centre of a 52 px segment fired at the nose
      blit(ids[age & 3], laneX, cy, noseY);
    }
  };
  TERRAINS.forEach(([, rgb], c) => {
    const x0 = c * COLW;
    for (let y = 0; y < H; y++) for (let x = 0; x < COLW; x++) put(x0 + x, y, rgb);
    const nose = 200;
    beam(x0 + 10, nose, 1, c & 3, fx.V8_BEAM_CORE_IDS[1]);
    blit(fx.V8_BEAM_MUZZLE_T1_IDS[c % 3], x0 + 10, nose);
    beam(x0 + 30, nose, 4, c & 3, fx.V8_BEAM_CORE_IDS[4]);
    beam(x0 + 30 - 15, nose, 4, c & 3, fx.V8_BEAM_PRISM_LO_IDS);
    beam(x0 + 30 + 15, nose, 4, c & 3, fx.V8_BEAM_PRISM_LO_IDS);
    blit(fx.V8_BEAM_MUZZLE_T2_IDS[c % 3], x0 + 30, nose);
    beam(x0 + 66, nose, 6, c & 3, fx.V8_BEAM_CORE_IDS[6]);
    beam(x0 + 66 - 16, nose, 6, c & 3, fx.V8_BEAM_PRISM_HI_IDS);
    beam(x0 + 66 + 16, nose, 6, c & 3, fx.V8_BEAM_PRISM_HI_IDS);
    beam(x0 + 66 - 25, nose, 6, c & 3, fx.V8_BEAM_WING_IDS);
    beam(x0 + 66 + 25, nose, 6, c & 3, fx.V8_BEAM_WING_IDS);
    blit(fx.V8_BEAM_MUZZLE_T3_IDS[c % 3], x0 + 66, nose);
    blit(fx.V8_BEAM_WELD_IDS[c & 3], x0 + 30, 40);
    bullet(x0 + 48, 30);
    // seekers row
    const kinds = ['micro_s', 'micro_m', 'micro_l', 'cruise_lo', 'cruise_hi', 'breach', 'wasp'];
    kinds.forEach((k, j) => blit(fx.V8_SEEKER_DIR_IDS[k][(c * 3 + j * 2) % 16][j & 1], x0 + 8 + j * 12, 222));
    blit(fx.V8_SEEKER_BURST_IDS[c & 3], x0 + 10, 240);
    for (let f = 0; f < 4; f++) blit(fx.V8_SEEKER_PUFF_IDS[f], x0 + 26 + f * 8, 240);
    for (let f = 0; f < 4; f++) blit(fx.V8_SEEKER_ION_IDS[f], x0 + 60 + f * 6, 240);
    blit(fx.V8_SPREAD_CENTER_IDS[4][0], x0 + 84, 238);
    blit(fx.V8_FLAMER_THIN_IDS[0], x0 + 84, 200);
    bullet(x0 + 84, 160);
  });
  writePng(outPath, scale > 1 ? scaleNearest(img, scale) : img);
  // 16-heading strip for each seeker kind on mid grass + dark sea
  const kinds = fx.V8_SEEKER_KINDS;
  const SW = 16 * 30, SH = kinds.length * 30 * 2;
  const strip = { width: SW, height: SH, data: new Uint8Array(SW * SH * 4) };
  for (let y = 0; y < SH; y++) for (let x = 0; x < SW; x++) {
    const rgb = y < SH / 2 ? 0x3c9a3e : 0x062947;
    strip.data.set([(rgb >> 16) & 255, (rgb >> 8) & 255, rgb & 255, 255], (y * SW + x) * 4);
  }
  kinds.forEach((k, j) => {
    for (const half of [0, 1]) for (let d = 0; d < 16; d++) {
      const s = sp.get(fx.V8_SEEKER_DIR_IDS[k][d][d & 1]);
      const ox = d * 30 + 15 - (s.width >> 1), oy = half * (SH / 2) + j * 30 + 15 - (s.height >> 1);
      for (let y = 0; y < s.height; y++) for (let x = 0; x < s.width; x++) {
        const i = (y * s.width + x) * 4;
        if (s.rgba[i + 3]) strip.data.set([s.rgba[i], s.rgba[i + 1], s.rgba[i + 2], 255], ((oy + y) * SW + ox + x) * 4);
      }
    }
  });
  writePng(outPath.replace(/\.png$/, '-seekers.png'), scaleNearest(strip, scale));
  console.log('wrote', outPath);
} finally {
  await vite.close();
}
