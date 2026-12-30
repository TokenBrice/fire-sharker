#!/usr/bin/env node
// Render contact sheets (1x and 6x on green, cobalt blue, sand), 6x animated filmstrips,
// and optional PRIVATE side-by-side reference comparison sheets (outside repo, never committed).
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readPng, writePng, scaleNearest } from '../gfx/png.mjs';
import { loadUnitsPalette, compileAllSprites } from './lib.mjs';
import { isMain } from '../gfx/cli.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '../..');
const PALETTE_PATH = resolve(ROOT, 'assets/palettes/units.json');
const SPRITES_DIR = resolve(HERE, 'sprites');

function parseHex(hex) {
  const c = hex.replace('#', '');
  return [parseInt(c.slice(0, 2), 16), parseInt(c.slice(2, 4), 16), parseInt(c.slice(4, 6), 16), 255];
}

function makeCanvas(width, height, bgHex = '#10141c') {
  const bg = parseHex(bgHex);
  const data = new Uint8Array(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    const o = i * 4;
    data[o] = bg[0];
    data[o + 1] = bg[1];
    data[o + 2] = bg[2];
    data[o + 3] = 255;
  }
  return { width, height, data };
}

function fillRect(img, x0, y0, w, h, hex) {
  const col = parseHex(hex);
  for (let y = Math.max(0, y0); y < Math.min(img.height, y0 + h); y++) {
    for (let x = Math.max(0, x0); x < Math.min(img.width, x0 + w); x++) {
      const o = (y * img.width + x) * 4;
      img.data[o] = col[0];
      img.data[o + 1] = col[1];
      img.data[o + 2] = col[2];
      img.data[o + 3] = 255;
    }
  }
}

function blitAlpha(dst, src, dx, dy, scale = 1) {
  for (let sy = 0; sy < src.height; sy++) {
    for (let sx = 0; sx < src.width; sx++) {
      const so = (sy * src.width + sx) * 4;
      const a = src.data[so + 3];
      if (a === 0) continue;
      for (let ky = 0; ky < scale; ky++) {
        for (let kx = 0; kx < scale; kx++) {
          const tx = dx + sx * scale + kx;
          const ty = dy + sy * scale + ky;
          if (tx < 0 || ty < 0 || tx >= dst.width || ty >= dst.height) continue;
          const to = (ty * dst.width + tx) * 4;
          if (a === 255) {
            dst.data[to] = src.data[so];
            dst.data[to + 1] = src.data[so + 1];
            dst.data[to + 2] = src.data[so + 2];
            dst.data[to + 3] = 255;
          } else {
            const f = a / 255;
            dst.data[to] = Math.round(src.data[so] * f + dst.data[to] * (1 - f));
            dst.data[to + 1] = Math.round(src.data[so + 1] * f + dst.data[to + 1] * (1 - f));
            dst.data[to + 2] = Math.round(src.data[so + 2] * f + dst.data[to + 2] * (1 - f));
            dst.data[to + 3] = 255;
          }
        }
      }
    }
  }
}

function cropImg(img, x0, y0, w, h) {
  const data = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const sx = Math.min(img.width - 1, Math.max(0, x0 + x));
      const sy = Math.min(img.height - 1, Math.max(0, y0 + y));
      const so = (sy * img.width + sx) * 4;
      const doff = (y * w + x) * 4;
      data[doff] = img.data[so];
      data[doff + 1] = img.data[so + 1];
      data[doff + 2] = img.data[so + 2];
      data[doff + 3] = img.data[so + 3];
    }
  }
  return { width: w, height: h, data };
}

function spriteImg(s) {
  return { width: s.w, height: s.h, data: s.data };
}

/** Composite a turret on top of a hull using anchor alignment. */
function composeUnit(hull, turret, turretOffsetY = 0) {
  const w = Math.max(hull.w, turret.w + 8);
  const h = Math.max(hull.h, turret.h + 8);
  const out = { width: w, height: h, data: new Uint8Array(w * h * 4) };
  const cx = Math.floor(w / 2);
  const cy = Math.floor(h / 2);
  blitAlpha(out, spriteImg(hull), cx - hull.anchorX, cy - hull.anchorY, 1);
  blitAlpha(out, spriteImg(turret), cx - turret.anchorX, cy + turretOffsetY - turret.anchorY, 1);
  return out;
}

const BACKGROUNDS = [
  { name: 'green', hex: '#4f9a3a' },
  { name: 'cobalt', hex: '#1f4aa8' },
  { name: 'sand', hex: '#dfc083' },
];

/** Render a multi-background contact sheet at `scale` (1 or 6) for a list of { img } items. */
function buildContactSheet(items, scale, cols = 6) {
  const pad = 6 * scale;
  const cellW = Math.max(...items.map((it) => it.width)) * scale + pad;
  const cellH = Math.max(...items.map((it) => it.height)) * scale + pad;
  const rows = Math.ceil(items.length / cols);
  const bandW = cols * cellW + pad;
  const bandH = rows * cellH + pad;
  const gap = 4 * scale;

  const canvas = makeCanvas(bandW, bandH * BACKGROUNDS.length + gap * (BACKGROUNDS.length - 1), '#10141c');
  BACKGROUNDS.forEach((bg, bi) => {
    const by = bi * (bandH + gap);
    fillRect(canvas, 0, by, bandW, bandH, bg.hex);
    items.forEach((it, idx) => {
      const col = idx % cols;
      const row = Math.floor(idx / cols);
      const dx = pad / 2 + col * cellW + Math.floor((cellW - it.width * scale) / 2);
      const dy = by + pad / 2 + row * cellH + Math.floor((cellH - it.height * scale) / 2);
      blitAlpha(canvas, it, dx, dy, scale);
    });
  });
  return canvas;
}

/** Render a horizontal filmstrip at `scale` over a chosen background. */
function buildFilmstrip(frames, scale, bgHex, cols = frames.length) {
  const pad = 4 * scale;
  const cellW = Math.max(...frames.map((f) => f.width)) * scale + pad;
  const cellH = Math.max(...frames.map((f) => f.height)) * scale + pad;
  const rows = Math.ceil(frames.length / cols);
  const canvas = makeCanvas(cols * cellW + pad, rows * cellH + pad, bgHex);
  frames.forEach((f, idx) => {
    const col = idx % cols;
    const row = Math.floor(idx / cols);
    const dx = Math.floor(pad / 2) + col * cellW + Math.floor((cellW - f.width * scale) / 2);
    const dy = Math.floor(pad / 2) + row * cellH + Math.floor((cellH - f.height * scale) / 2);
    blitAlpha(canvas, f, dx, dy, scale);
  });
  return canvas;
}

function parseArgs(argv) {
  const args = {
    outDir: resolve(ROOT, 'agents/graphics-review/phase1/p1b'),
    family: 'all',
    compareOut: null,
    refDir: resolve(ROOT, 'agents/graphics-review/ref-original'),
  };
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--out') args.outDir = resolve(argv[++i]);
    else if (a === '--family') args.family = argv[++i];
    else if (a === '--compare-out') args.compareOut = resolve(argv[++i]);
    else if (a === '--ref-dir') args.refDir = resolve(argv[++i]);
  }
  return args;
}

if (isMain(import.meta.url, { values: ['--out', '--family', '--compare-out', '--ref-dir'] })) { // body not indented, to keep blame on this one-off script
const args = parseArgs(process.argv);
const palette = loadUnitsPalette(PALETTE_PATH);
const sprites = compileAllSprites(SPRITES_DIR, palette);
const byId = new Map(sprites.map((s) => [s.id, s]));

const hasPlayer = byId.has('v8s_player_b0');
const hasTank = byId.has('v8s_tank_light_hull');
const hasGunboat = byId.has('v8s_gunboat_hull');

// Own-art contact sheets & filmstrips
if (hasPlayer && (args.family === 'all' || args.family === 'player')) {
  const bankIds = ['v8s_player_bm2', 'v8s_player_bm1', 'v8s_player_b0', 'v8s_player_bp1', 'v8s_player_bp2'];
  const frames = bankIds.filter((id) => byId.has(id)).map((id) => spriteImg(byId.get(id)));
  writePng(resolve(args.outDir, 'player-contact-1x.png'), buildContactSheet(frames, 1, 5));
  writePng(resolve(args.outDir, 'player-contact-6x.png'), buildContactSheet(frames, 6, 5));
  writePng(resolve(args.outDir, 'player-bank-filmstrip-6x.png'), buildFilmstrip(frames, 6, '#1f4aa8', 5));
  console.log(`Wrote player sheets & filmstrip -> ${args.outDir}`);
}

if (hasTank && (args.family === 'all' || args.family === 'tank')) {
  const hull = byId.get('v8s_tank_light_hull');
  const wreck = byId.get('v8s_tank_light_wreck');
  const turrets = [];
  for (let d = 0; d < 16; d++) {
    const id = `v8s_tank_light_turret_d${String(d).padStart(2, '0')}`;
    if (byId.has(id)) turrets.push(byId.get(id));
  }
  const overview = [
    spriteImg(hull),
    ...(turrets.length ? [composeUnit(hull, turrets[0], -2), composeUnit(hull, turrets[2] ?? turrets[0], -2), composeUnit(hull, turrets[8] ?? turrets[0], -2)] : []),
    ...(wreck ? [spriteImg(wreck)] : []),
  ];
  writePng(resolve(args.outDir, 'tank-contact-1x.png'), buildContactSheet(overview, 1, 5));
  writePng(resolve(args.outDir, 'tank-contact-6x.png'), buildContactSheet(overview, 6, 5));
  if (turrets.length) {
    // 16 turret frames mounted on hull at PILOT_IDS.md ring offset (0, -2) (2 rows of 8) + standalone strip
    const mounted = turrets.map((t) => composeUnit(hull, t, -2));
    writePng(resolve(args.outDir, 'tank-turret-filmstrip-6x.png'), buildFilmstrip(mounted, 6, '#4f9a3a', 8));
    writePng(resolve(args.outDir, 'tank-turret-only-6x.png'), buildFilmstrip(turrets.map(spriteImg), 6, '#dfc083', 8));
  }
  console.log(`Wrote tank sheets & filmstrip -> ${args.outDir}`);
}

if (hasGunboat && (args.family === 'all' || args.family === 'gunboat')) {
  const hull = byId.get('v8s_gunboat_hull');
  const wreck = byId.get('v8s_gunboat_wreck');
  const turrets = [];
  for (let d = 0; d < 9; d++) {
    const id = `v8s_gunboat_turret_d${String(d).padStart(2, '0')}`;
    if (byId.has(id)) turrets.push(byId.get(id));
  }
  const overview = [
    spriteImg(hull),
    ...(turrets.length ? [composeUnit(hull, turrets[0], 9), composeUnit(hull, turrets[4] ?? turrets[0], 9), composeUnit(hull, turrets[8] ?? turrets[0], 9)] : []),
    ...(wreck ? [spriteImg(wreck)] : []),
  ];
  writePng(resolve(args.outDir, 'gunboat-contact-1x.png'), buildContactSheet(overview, 1, 5));
  writePng(resolve(args.outDir, 'gunboat-contact-6x.png'), buildContactSheet(overview, 6, 5));
  if (turrets.length) {
    const mounted = turrets.map((t) => composeUnit(hull, t, 9));
    writePng(resolve(args.outDir, 'gunboat-turret-filmstrip-6x.png'), buildFilmstrip(mounted, 6, '#1f4aa8', 9));
  }
  console.log(`Wrote gunboat sheets & filmstrip -> ${args.outDir}`);
}

// Combined full contact sheet (1x and 6x) across all three families
if (args.family === 'all' && hasPlayer && hasTank && hasGunboat) {
  const heroItems = [
    spriteImg(byId.get('v8s_player_bm2')),
    spriteImg(byId.get('v8s_player_bm1')),
    spriteImg(byId.get('v8s_player_b0')),
    spriteImg(byId.get('v8s_player_bp1')),
    spriteImg(byId.get('v8s_player_bp2')),
    composeUnit(byId.get('v8s_tank_light_hull'), byId.get('v8s_tank_light_turret_d00'), -2),
    composeUnit(byId.get('v8s_tank_light_hull'), byId.get('v8s_tank_light_turret_d02'), -2),
    spriteImg(byId.get('v8s_tank_light_wreck')),
    composeUnit(byId.get('v8s_gunboat_hull'), byId.get('v8s_gunboat_turret_d04'), 9),
    spriteImg(byId.get('v8s_gunboat_wreck')),
  ];
  writePng(resolve(args.outDir, 'pilot-s-contact-1x.png'), buildContactSheet(heroItems, 1, 5));
  writePng(resolve(args.outDir, 'pilot-s-contact-6x.png'), buildContactSheet(heroItems, 6, 5));
  console.log(`Wrote combined pilot-s contact sheets -> ${args.outDir}`);
}

// Optional PRIVATE side-by-side comparison image with reference crops (for artist eyes only, outside repo)
if (args.compareOut) {
  // Reference captures are 1280x896 (4x of 320x224 MD), so downsample by 4x to get 1x native MD pixels,
  // then render both our sprites and ref crops at 1x and 6x side-by-side!
  const downsample4x = (img) => {
    const k = Math.max(1, Math.round(img.width / 320));
    const w = Math.floor(img.width / k);
    const h = Math.floor(img.height / k);
    const data = new Uint8Array(w * h * 4);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const so = (y * k * img.width + x * k) * 4;
        const doff = (y * w + x) * 4;
        data.set(img.data.subarray(so, so + 4), doff);
      }
    }
    return { width: w, height: h, data };
  };

  if (args.family === 'player' && hasPlayer) {
    const ref8 = downsample4x(readPng(resolve(args.refDir, 'fireshark_md_demo_8.png')));
    // Player in demo_8 at 320x224 sits around x=112..150, y=138..176
    const refCrop = cropImg(ref8, 110, 138, 42, 38);
    const b0 = spriteImg(byId.get('v8s_player_b0'));
    const bm2 = spriteImg(byId.get('v8s_player_bm2'));
    const bp2 = spriteImg(byId.get('v8s_player_bp2'));
    const ours = buildFilmstrip([bm2, b0, bp2], 6, '#1f4aa8', 3);
    const ref6 = scaleNearest(refCrop, 6);
    const comp = makeCanvas(ours.width + ref6.width + 24, Math.max(ours.height, ref6.height) + 60, '#10141c');
    blitAlpha(comp, ours, 8, 8, 1);
    blitAlpha(comp, ref6, ours.width + 16, 8, 1);
    const ours1 = buildFilmstrip([bm2, b0, bp2], 1, '#1f4aa8', 3);
    blitAlpha(comp, ours1, 8, Math.max(ours.height, ref6.height) + 14, 1);
    blitAlpha(comp, refCrop, ours1.width + 24, Math.max(ours.height, ref6.height) + 14, 1);
    writePng(args.compareOut, comp);
    console.log(`Wrote PRIVATE player compare -> ${args.compareOut}`);
  } else if (args.family === 'tank' && hasTank) {
    const ref2 = downsample4x(readPng(resolve(args.refDir, 'fireshark_md_demo_2.png')));
    // Tank in demo_2 at 320x224 sits around x=186..228, y=42..82
    const refCrop = cropImg(ref2, 184, 44, 46, 40);
    const hull = byId.get('v8s_tank_light_hull');
    const t0 = byId.get('v8s_tank_light_turret_d00');
    const t6 = byId.get('v8s_tank_light_turret_d10') ?? t0;
    const wreck = byId.get('v8s_tank_light_wreck');
    const items = [composeUnit(hull, t0, -1), composeUnit(hull, t6, -1), ...(wreck ? [spriteImg(wreck)] : [])];
    const ours = buildFilmstrip(items, 6, '#8a7a52', items.length);
    const ref6 = scaleNearest(refCrop, 6);
    const comp = makeCanvas(ours.width + ref6.width + 24, Math.max(ours.height, ref6.height) + 60, '#10141c');
    blitAlpha(comp, ours, 8, 8, 1);
    blitAlpha(comp, ref6, ours.width + 16, 8, 1);
    const ours1 = buildFilmstrip(items, 1, '#8a7a52', items.length);
    blitAlpha(comp, ours1, 8, Math.max(ours.height, ref6.height) + 14, 1);
    blitAlpha(comp, refCrop, ours1.width + 24, Math.max(ours.height, ref6.height) + 14, 1);
    writePng(args.compareOut, comp);
    console.log(`Wrote PRIVATE tank compare -> ${args.compareOut}`);
  } else if (args.family === 'gunboat' && hasGunboat) {
    const ref7 = downsample4x(readPng(resolve(args.refDir, 'fireshark_md_demo_7.png')));
    // Gunboat in demo_7 at 320x224 sits around x=6..58, y=94..128
    const refCrop = cropImg(ref7, 6, 94, 52, 34);
    const hull = byId.get('v8s_gunboat_hull');
    const t4 = byId.get('v8s_gunboat_turret_d04') ?? byId.get('v8s_gunboat_turret_d00');
    const t2 = byId.get('v8s_gunboat_turret_d02') ?? t4;
    const wreck = byId.get('v8s_gunboat_wreck');
    const items = [composeUnit(hull, t4, 7), composeUnit(hull, t2, 7), ...(wreck ? [spriteImg(wreck)] : [])];
    const ours = buildFilmstrip(items, 6, '#1f4aa8', items.length);
    const ref6 = scaleNearest(refCrop, 6);
    const comp = makeCanvas(ours.width + ref6.width + 24, Math.max(ours.height, ref6.height) + 64, '#10141c');
    blitAlpha(comp, ours, 8, 8, 1);
    blitAlpha(comp, ref6, ours.width + 16, 8, 1);
    const ours1 = buildFilmstrip(items, 1, '#1f4aa8', items.length);
    blitAlpha(comp, ours1, 8, Math.max(ours.height, ref6.height) + 14, 1);
    blitAlpha(comp, refCrop, ours1.width + 24, Math.max(ours.height, ref6.height) + 14, 1);
    writePng(args.compareOut, comp);
    console.log(`Wrote PRIVATE gunboat compare -> ${args.compareOut}`);
  }
}
}
