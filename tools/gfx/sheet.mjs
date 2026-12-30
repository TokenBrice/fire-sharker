#!/usr/bin/env node
// Contact sheet of committed sprite packs and/or baked core sprites (headless, no browser).
//   pnpm gfx:sheet -- <id|prefix>... [--pack id[,id...]|all] [--core] [--bg #3a6b3a | --over capture.png] [--cols 8] [--out dir]
// ids ending in `*` or not matching exactly are treated as prefixes (matched against sprite id and pack `replaces`).
// Passing `--pack` slices committed packs from `assets/sprites/packs.json` directly (no Vite startup); pass `--core`
// (or omit `--pack`) to include code-painted core/FX sprites from `proceduralBakery.ts`.
// Writes <out>/sheet-1x.png (native pixel scale), sheet-4x.png (nearest), plus sheet.json (cell order).
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { isMain } from './cli.mjs';
import { readPng, writePng, scaleNearest, resampleNearest } from './png.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const BOOL_FLAGS = new Set(['core']);
const VALUE_FLAGS = new Set(['pack', 'bg', 'over', 'cols', 'out']);

if (isMain(import.meta.url)) {
  const args = process.argv.slice(2).filter((a) => a !== '--');
  const ids = [];
  const o = { cols: 8, out: 'agents/graphics-review/captures/sheets', bg: '#808080', core: false };
  for (let i = 0; i < args.length; i++) {
    if (!args[i].startsWith('--')) {
      ids.push(args[i].replace(/\*$/, ''));
      continue;
    }
    const flag = args[i].slice(2);
    if (flag === 'sector') {
      console.error('--sector was removed (bakeSectorPack no longer exists); use --pack <id> from assets/sprites/packs.json or --core');
      process.exit(2);
    }
    if (BOOL_FLAGS.has(flag)) {
      o[flag] = true;
      continue;
    }
    if (!VALUE_FLAGS.has(flag)) {
      console.error(`unknown flag: --${flag}`);
      process.exit(2);
    }
    const val = args[++i];
    if (val === undefined || val.startsWith('--')) {
      console.error(`missing value for --${flag}`);
      process.exit(2);
    }
    o[flag] = val;
  }
  if (!ids.length) {
    console.error('usage: gfx:sheet -- <sprite id|prefix>... [--pack id[,id...]|all] [--core] [--bg #rrggbb] [--over png] [--cols n] [--out dir]');
    process.exit(2);
  }
  const colsNum = Number(o.cols);
  if (!Number.isInteger(colsNum) || colsNum < 1) {
    console.error('--cols must be a positive integer');
    process.exit(2);
  }
  if (!/^#[0-9a-f]{6}$/i.test(o.bg)) {
    console.error(`--bg must be #rrggbb, got '${o.bg}'`);
    process.exit(2);
  }

  function slicePack(packId, target) {
    const packDir = join(ROOT, 'assets/sprites', packId);
    const manPath = join(packDir, 'manifest.json');
    if (!existsSync(manPath)) throw new Error(`missing manifest for pack '${packId}': ${manPath}`);
    const manifest = JSON.parse(readFileSync(manPath, 'utf8'));
    const sheet = readPng(join(packDir, manifest.image));
    for (const s of manifest.sprites) {
      const rgba = new Uint8Array(s.w * s.h * 4);
      for (let y = 0; y < s.h; y++) {
        const srcOff = ((s.y + y) * sheet.width + s.x) * 4;
        rgba.set(sheet.data.subarray(srcOff, srcOff + s.w * 4), y * s.w * 4);
      }
      target.set(s.id, {
        id: s.id,
        replaces: typeof s.replaces === 'string' ? s.replaces : undefined,
        width: s.w,
        height: s.h,
        pixelScale: s.pixelScale ?? manifest.pixelScale ?? 1,
        rgba,
      });
    }
  }

  const baked = new Map();
  const includeCore = o.core || !o.pack;

  if (includeCore) {
    // Only the core sprites need Vite; slicing committed packs should not pay for it (or depend on it).
    const { createServer } = await import('vite');
    const vite = await createServer({
      root: ROOT,
      appType: 'custom',
      server: { middlewareMode: true, hmr: false, ws: false, watch: null },
      logLevel: 'error',
    });
    try {
      const bakery = await vite.ssrLoadModule('/src/render/sprites/proceduralBakery.ts');
      for (const [id, s] of bakery.bakeCoreSprites({ includeNormals: false })) baked.set(id, s);
    } finally {
      await vite.close();
    }
  }

  if (o.pack) {
    const registry = JSON.parse(readFileSync(join(ROOT, 'assets/sprites/packs.json'), 'utf8'));
    const knownPacks = new Set(registry.packs);
    const requested = o.pack === 'all' ? registry.packs : o.pack.split(',').map((p) => p.trim()).filter(Boolean);
    for (const packId of requested) {
      if (!knownPacks.has(packId)) {
        throw new Error(`unknown pack '${packId}' (valid ids in assets/sprites/packs.json)`);
      }
      slicePack(packId, baked);
    }
  }

  const matches = (s, prefix) =>
    s.id === prefix || s.id.startsWith(prefix) || (s.replaces !== undefined && (s.replaces === prefix || s.replaces.startsWith(prefix)));
  const picked = [...baked.values()]
    .filter((s) => ids.some((p) => matches(s, p)))
    .sort((a, b) => a.id.localeCompare(b.id));
  if (!picked.length) {
    throw new Error(`no sprite matches ${ids.join(', ')} (try --pack <packId> from assets/sprites/packs.json or --core)`);
  }

  const PAD = 4, cols = Math.min(colsNum, picked.length), rows = Math.ceil(picked.length / cols);
  const cw = Math.max(...picked.map((s) => s.width)) + PAD * 2, ch = Math.max(...picked.map((s) => s.height)) + PAD * 2;
  const W = cols * cw, H = rows * ch, data = new Uint8Array(W * H * 4);
  // background: flat colour, or the provided terrain capture resampled to the sheet size
  if (o.over) data.set(resampleNearest(readPng(resolve(o.over)), W, H).data);
  else { const c = parseInt(o.bg.slice(1), 16); for (let i = 0; i < W * H; i++) data.set([(c >> 16) & 255, (c >> 8) & 255, c & 255, 255], i * 4); }
  picked.forEach((s, n) => {
    const ox = (n % cols) * cw + PAD, oy = Math.floor(n / cols) * ch + PAD;
    for (let y = 0; y < s.height; y++) for (let x = 0; x < s.width; x++) {
      const si = (y * s.width + x) * 4, di = ((oy + y) * W + ox + x) * 4, a = s.rgba[si + 3] / 255;
      for (let k = 0; k < 3; k++) data[di + k] = Math.round(s.rgba[si + k] * a + data[di + k] * (1 - a));
    }
  });
  const out = resolve(ROOT, o.out);
  mkdirSync(out, { recursive: true });
  const sheet = { width: W, height: H, data };
  writePng(resolve(out, 'sheet-1x.png'), sheet);
  writePng(resolve(out, 'sheet-4x.png'), scaleNearest(sheet, 4));
  writeFileSync(resolve(out, 'sheet.json'), `${JSON.stringify({ cols, cell: [cw, ch], sprites: picked.map((s) => ({ id: s.id, w: s.width, h: s.height, pixelScale: s.pixelScale ?? 1 })) }, null, 1)}\n`);
  console.log(`${picked.length} sprites -> ${out}/sheet-{1x,4x}.png`);
}
