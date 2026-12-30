#!/usr/bin/env node
// Classic Stage 3 palette and asset repair (task f3, independent review n1 item #14). No PixelLab call; idempotent.
//   node tools/artgen/stages/classic_s3_f3.mjs
// 1. Palette (assets/palettes/classic_s3.json): sandbar B0/B1 darkened (see 2); the beach sand S2-S4 drops ~10% in value (S4 body was #f9ebc4,
//    V 0.98, and washed out the aqua player shots); the landmark-only `structures` ramps reuse terrain colours where one
//    is within a small OKLab step, so the stage holds <= 48 unique colours (was 57). The ramps keep their names and
//    order (dark to light) and now list the shared terrain hexes.
// 2. Kit (assets/tiles/classic_s3/kit.png): old sand hexes -> new; the water sheet (water.png): sandbar B0/B1 -> a
//    submerged jade-sand (the pale bars read as dry islets inside the open-sea shoals).
// 3. Landmark pack (assets/sprites/classic_s3-landmarks): every merged or darkened colour remapped; the radio mast is
//    redrawn (its coded source, k3) with clean guy wires at exact 1:2 slopes in one light cable grey and lit anchor
//    blocks instead of jagged dotted runs. Sprite positions and sizes are unchanged.
// The map from old to new is explicit (OLD_TO_NEW), so a second run changes nothing.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { readPng, writePng } from '../../gfx/png.mjs';
import { hexToRgb, oklabDistSq, rgbToOklab } from '../clean.mjs';
import { LANDMARK_SHADOW_ALPHA, LANDMARK_SHADOW_HEX, normalizeShadowTint } from '../landmarkShadow.mjs';
import { REPO_ROOT } from '../pixellab.mjs';
import { isMain } from '../../gfx/cli.mjs';

const PAL_FILE = join(REPO_ROOT, 'assets/palettes/classic_s3.json');
const KIT_PNG = join(REPO_ROOT, 'assets/tiles/classic_s3/kit.png');
const LM_DIR = join(REPO_ROOT, 'assets/sprites/classic_s3-landmarks');

/** k3 beach sand (S2, S3, S4) -> f3 (x 0.9 in RGB: V 0.84 / 0.93 / 0.98 -> 0.76 / 0.83 / 0.88). */
const SAND = { '#d6b67e': '#c1a471', '#ecd29c': '#d4bd8c', '#f9ebc4': '#e0d4b0' };
/** k3 sandbar under water (sea B0 body, B1 ripple; V 0.86 / 0.85 read as dry islets) -> a submerged jade-sand. */
const BAR = { '#c9dca8': '#93a877', '#b8d8a8': '#a3b585' };
const WATER_PNG = join(REPO_ROOT, 'assets/tiles/classic_s3/water.png');
/** k3 structures colours folded into the nearest terrain colour (OKLab dE x100 <= 6.1, chosen by distance). */
const FOLD = ['#24686c', '#6d7a8a', '#8c6a38', '#e3c986', '#5c4022', '#dfe6ea', '#16424a', '#bf9c58', '#3f9690'];

const hexOf = (r, g, b) => `#${[r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
const lab = (h) => rgbToOklab(...hexToRgb(h));

function newPalette(old) {
  const P = JSON.parse(JSON.stringify(old));
  P.ground = P.ground.map((h) => SAND[h] ?? h);
  P.sea = P.sea.map((h) => BAR[h] ?? h);
  const terrain = [P.shared.black, ...P.sea, ...P.vegetation, ...P.ground];
  const map = { ...SAND, ...BAR };
  for (const [name, ramp] of Object.entries(P.structures)) {
    P.structures[name] = ramp.map((h) => {
      const src = Object.entries(map).find(([, v]) => v === h)?.[0] ?? h; // already folded: keep
      if (!FOLD.includes(src)) return h;
      const best = terrain.reduce((a, t) => (oklabDistSq(lab(src), lab(t)) < oklabDistSq(lab(src), lab(a)) ? t : a));
      map[src] = best;
      return best;
    });
  }
  P.note = `${old.note.replace(/ f3:.*$/, '')} f3: beach sand S2-S4 darkened ~10% in value (body V 0.88); the landmark-only structures ramps share terrain colours where one is within a small OKLab step, so the stage holds <= 48 unique colours (tools/artgen/stages/classic_s3_f3.mjs).`;
  return { P, map };
}

function remap(img, map, only) {
  let n = 0;
  for (let i = 0; i < img.width * img.height; i++) {
    const o = i * 4;
    if (img.data[o + 3] === 0) continue;
    if (only && !only(i % img.width, Math.floor(i / img.width))) continue;
    const h = hexOf(img.data[o], img.data[o + 1], img.data[o + 2]);
    const to = map[h];
    if (!to) continue;
    img.data.set(hexToRgb(to), o);
    n++;
  }
  return n;
}

/** The k3 coded radio mast (classic_s3_landmarks.mjs radioMast), with clean 1:2 guy wires; drawn into a w x h canvas. */
function radioMast(P, w, h) {
  const K = P.shared.black;
  const [, , , , , , , , , C0, C1, C2] = P.ground;
  const { red: RED, white: WH } = P.structures;
  const F1 = P.sea[19];
  const im = { width: 56, height: 64, data: new Uint8Array(56 * 64 * 4) };
  const inside = (x, y) => x >= 0 && y >= 0 && x < im.width && y < im.height;
  const put = (x, y, hex, a = 255) => { if (inside(x, y)) im.data.set([...hexToRgb(hex), a], (y * im.width + x) * 4); };
  const alphaAt = (x, y) => (inside(x, y) ? im.data[(y * im.width + x) * 4 + 3] : 0);
  const shade = (x, y) => { if (inside(x, y) && alphaAt(x, y) === 0) put(x, y, LANDMARK_SHADOW_HEX, LANDMARK_SHADOW_ALPHA); };
  const px0 = 6, py0 = 44, PS = 16;
  const cx = px0 + 8, base = py0 + 7, HT = 40;
  for (let s = 0; s < 30; s++) for (let k = 0; k < 2; k++) shade(cx + 2 + s + k, base + 1 + s - k);
  for (let k = 1; k <= 2; k++) for (let i = 0; i < PS; i++) { shade(px0 + PS - 1 + k, py0 + i + k); shade(px0 + i + k, py0 + PS - 1 + k); }
  for (let y = 0; y < PS; y++) for (let x = 0; x < PS; x++) put(px0 + x, py0 + y, x === 0 || y === 0 ? C2 : x === PS - 1 || y === PS - 1 ? K : x === 1 || y === 1 ? C2 : C1);
  for (let y = 0; y < 5; y++) for (let x = 0; x < 6; x++) put(px0 + 9 + x, py0 + 9 + y, y === 0 || x === 0 ? WH[2] : y === 4 || x === 5 ? K : WH[1]);
  // guy wires: exact 1:2 slopes (one px across per two down) from the upper collar, so every run is a clean stair
  const wy = base - 26;
  const wire = (dx, len) => { for (let i = 0; i <= len; i++) put(cx + Math.sign(dx) * Math.floor(i / 2) + (dx > 0 ? 1 : -1), wy + i, C1); };
  wire(-1, 20); wire(1, 20);
  const back = (len) => { for (let i = 0; i <= len; i++) put(cx + 2 + Math.floor(i / 2), wy + i, C0); };
  back(14);
  for (const [ax, ay] of [[cx - 12, wy + 20], [cx + 11, wy + 20], [cx + 9, wy + 14]]) { put(ax, ay, C2); put(ax + 1, ay, C1); put(ax, ay + 1, C1); put(ax + 1, ay + 1, K); shade(ax + 2, ay + 2); }
  for (let t = 0; t < HT; t++) {
    const half = t < 14 ? 2 : t < 30 ? 1.5 : 1;
    const y = base - t;
    const red = Math.floor(t / 6) % 2 === 1;
    const lit = red ? RED[3] : WH[2], mid = red ? RED[2] : WH[1], dark = red ? RED[0] : WH[0];
    const l = Math.round(cx - half), r = Math.round(cx + half);
    put(l, y, lit); put(r, y, dark); put(r + 1, y, K);
    if (r - l >= 2) { const b = t % 6 < 3 ? l + 1 + ((t % 3) * (r - l - 2)) / 2 : r - 1 - ((t % 3) * (r - l - 2)) / 2; put(Math.round(b), y, mid); }
  }
  put(cx, base - HT, RED[3]); put(cx, base - HT - 1, F1); put(cx - 1, base - HT, RED[2]);
  for (let dy = -2; dy <= 2; dy++) for (let dx = 0; dx <= 3; dx++) if (Math.hypot(dx - 1, dy) < 2.6) put(cx + 3 + dx, base - 20 + dy, dx === 0 ? WH[2] : dx === 3 ? K : WH[1]);
  // crop at the k3 sprite's origin in this canvas (its left anchor and mast tip), so the sheet layout is unchanged
  const x0 = 2, y0 = base - HT - 1;
  const out = { width: w, height: h, data: new Uint8Array(w * h * 4) };
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (inside(x0 + x, y0 + y)) out.data.set(im.data.subarray(((y0 + y) * im.width + x0 + x) * 4, ((y0 + y) * im.width + x0 + x) * 4 + 4), (y * w + x) * 4);
  return out;
}

if (isMain(import.meta.url, {})) {
  const old = JSON.parse(readFileSync(PAL_FILE, 'utf8'));
  const { P, map } = newPalette(old);
  writeFileSync(PAL_FILE, `${JSON.stringify(P, null, 2)}\n`);
  const unique = new Set([P.shared.black, ...P.sea, ...P.vegetation, ...P.ground, ...Object.values(P.structures).flat()]);
  console.log(`palette: ${unique.size} unique colours; remap ${JSON.stringify(map)}`);

  const kit = readPng(KIT_PNG);
  console.log(`kit: ${remap(kit, SAND)} px`);
  writePng(KIT_PNG, kit);
  const water = readPng(WATER_PNG);
  console.log(`water: ${remap(water, BAR)} px`);
  writePng(WATER_PNG, water);

  const manifest = JSON.parse(readFileSync(join(LM_DIR, 'manifest.json'), 'utf8'));
  const sheet = normalizeShadowTint(readPng(join(LM_DIR, manifest.image)));
  console.log(`landmarks: ${remap(sheet, map)} px`);
  const mast = manifest.sprites.find((s) => s.id === 'v8p_lm_s3_radio_mast');
  const m = radioMast(P, mast.w, mast.h);
  for (let y = 0; y < mast.h; y++) sheet.data.set(m.data.subarray(y * mast.w * 4, (y + 1) * mast.w * 4), ((mast.y + y) * sheet.width + mast.x) * 4);
  for (const s of manifest.sprites) {
    const set = new Set();
    for (let y = 0; y < s.h; y++) for (let x = 0; x < s.w; x++) { const o = ((s.y + y) * sheet.width + s.x + x) * 4; if (sheet.data[o + 3] === 255) set.add(hexOf(sheet.data[o], sheet.data[o + 1], sheet.data[o + 2])); }
    s.colors = set.size;
  }
  manifest.generator = 'tools/artgen/stages/classic_s3_landmarks.mjs (PixelLab v2 + clean, coded) + tools/artgen/stages/classic_s3_f3.mjs (palette fold, sand, mast wires)';
  writePng(join(LM_DIR, manifest.image), sheet);
  writeFileSync(join(LM_DIR, 'manifest.json'), `${JSON.stringify(manifest, null, 1)}\n`);
}
