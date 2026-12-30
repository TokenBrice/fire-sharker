#!/usr/bin/env node
// Render Stage 2 small-unit & player-polish contact sheets (1x and 6x over REAL Stage 2 terrain crops:
// grass, forest, sea, sand, tarmac from assets/tiles/pilot-p/classic_s2.png), 6x filmstrips of every
// animated/direction set, and optional PRIVATE comparison sheets (to scratch dir, never committed).
import { mkdirSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readPng, writePng, scaleNearest } from '../gfx/png.mjs';
import { loadUnitsPalette, compileAllSprites } from './lib.mjs';
import { isMain } from '../gfx/cli.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '../..');
const PALETTE_PATH = resolve(ROOT, 'assets/palettes/units.json');
const TILES_PNG = resolve(ROOT, 'assets/tiles/pilot-p/classic_s2.png');
const PILOT_S_DIR = resolve(HERE, 'sprites');
const S2_SMALL_DIR = resolve(HERE, 's2-small');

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

/** Tile a list of 16x16 terrain variants into a `w x h` band at `scale` (1 or 6). */
function fillTerrainBand(canvas, y0, bandW, bandH, tiles, scale) {
  const ts = 16;
  for (let py = 0; py < bandH; py++) {
    const ly = Math.floor(py / scale);
    const ty = Math.floor(ly / ts);
    const iy = ly % ts;
    for (let px = 0; px < bandW; px++) {
      const lx = Math.floor(px / scale);
      const tx = Math.floor(lx / ts);
      const ix = lx % ts;
      const tile = tiles[(tx * 7 + ty * 13) % tiles.length];
      const so = (iy * tile.width + ix) * 4;
      const to = ((y0 + py) * canvas.width + px) * 4;
      canvas.data[to] = tile.data[so];
      canvas.data[to + 1] = tile.data[so + 1];
      canvas.data[to + 2] = tile.data[so + 2];
      canvas.data[to + 3] = 255;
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

/** Optional soft-offset solid air shadow (alpha 0.62) for realism checks. */
function blitShadow(dst, src, dx, dy, scale = 1, alpha = 0.62) {
  for (let sy = 0; sy < src.height; sy++) {
    for (let sx = 0; sx < src.width; sx++) {
      const so = (sy * src.width + sx) * 4;
      if (src.data[so + 3] === 0) continue;
      for (let ky = 0; ky < scale; ky++) {
        for (let kx = 0; kx < scale; kx++) {
          const tx = dx + sx * scale + kx;
          const ty = dy + sy * scale + ky;
          if (tx < 0 || ty < 0 || tx >= dst.width || ty >= dst.height) continue;
          const to = (ty * dst.width + tx) * 4;
          dst.data[to] = Math.round(dst.data[to] * (1 - alpha));
          dst.data[to + 1] = Math.round(dst.data[to + 1] * (1 - alpha));
          dst.data[to + 2] = Math.round(dst.data[to + 2] * (1 - alpha));
          dst.data[to + 3] = 255;
        }
      }
    }
  }
}

function spriteImg(s) {
  return { width: s.w, height: s.h, data: s.data };
}

/** Composite player hull + animated prop frame at nose offset (0, -14) relative to hull anchor. */
function composePlayerWithProp(hull, prop, offsetY = -14) {
  const out = { width: hull.w, height: hull.h, data: new Uint8Array(hull.data) };
  const px = hull.anchorX - prop.anchorX;
  const py = hull.anchorY + offsetY - prop.anchorY;
  blitAlpha(out, spriteImg(prop), px, py, 1);
  return out;
}

/** Load real Stage 2 terrain tile sets (grass, forest, sea, sand, tarmac) from assets/tiles/pilot-p/classic_s2.png. */
function loadStage2Terrains() {
  const sheet = readPng(TILES_PNG);
  return [
    { name: 'grass', tiles: [cropImg(sheet, 192, 0, 16, 16), cropImg(sheet, 208, 0, 16, 16), cropImg(sheet, 224, 0, 16, 16)] },
    { name: 'forest', tiles: [cropImg(sheet, 240, 0, 16, 16), cropImg(sheet, 0, 16, 16, 16), cropImg(sheet, 16, 16, 16, 16), cropImg(sheet, 32, 16, 16, 16)] },
    { name: 'sea', tiles: [cropImg(sheet, 0, 0, 16, 16), cropImg(sheet, 16, 0, 16, 16), cropImg(sheet, 32, 0, 16, 16), cropImg(sheet, 48, 0, 16, 16)] },
    { name: 'sand', tiles: [cropImg(sheet, 160, 0, 16, 16), cropImg(sheet, 176, 0, 16, 16)] },
    { name: 'tarmac', tiles: [cropImg(sheet, 64, 16, 16, 16), cropImg(sheet, 80, 16, 16, 16), cropImg(sheet, 128, 16, 16, 16)] },
  ];
}

/** Render a 5-terrain contact sheet over real Stage 2 terrain crops. */
function buildTerrainContactSheet(items, terrains, scale, cols = 6, withAirShadow = false) {
  const pad = 6 * scale;
  const maxW = Math.max(...items.map((it) => it.width));
  const maxH = Math.max(...items.map((it) => it.height));
  const cellW = maxW * scale + pad;
  const cellH = maxH * scale + pad;
  const rows = Math.ceil(items.length / cols);
  const bandW = cols * cellW + pad;
  const bandH = rows * cellH + pad;
  const gap = 3 * scale;

  const canvas = makeCanvas(bandW, bandH * terrains.length + gap * (terrains.length - 1), '#10141c');
  terrains.forEach((terr, bi) => {
    const by = bi * (bandH + gap);
    fillTerrainBand(canvas, by, bandW, bandH, terr.tiles, scale);
    items.forEach((it, idx) => {
      const col = idx % cols;
      const row = Math.floor(idx / cols);
      const dx = Math.floor(pad / 2) + col * cellW + Math.floor((cellW - it.width * scale) / 2);
      const dy = by + Math.floor(pad / 2) + row * cellH + Math.floor((cellH - it.height * scale) / 2);
      if (withAirShadow) blitShadow(canvas, it, dx + 4 * scale, dy + 5 * scale, scale, 0.52);
      blitAlpha(canvas, it, dx, dy, scale);
    });
  });
  return canvas;
}

/** Render a filmstrip over a real Stage 2 terrain tile band. */
function buildTerrainFilmstrip(frames, terrain, scale, cols = frames.length) {
  const pad = 4 * scale;
  const cellW = Math.max(...frames.map((f) => f.width)) * scale + pad;
  const cellH = Math.max(...frames.map((f) => f.height)) * scale + pad;
  const rows = Math.ceil(frames.length / cols);
  const w = cols * cellW + pad;
  const h = rows * cellH + pad;
  const canvas = makeCanvas(w, h, '#10141c');
  fillTerrainBand(canvas, 0, w, h, terrain.tiles, scale);
  frames.forEach((f, idx) => {
    const col = idx % cols;
    const row = Math.floor(idx / cols);
    const dx = Math.floor(pad / 2) + col * cellW + Math.floor((cellW - f.width * scale) / 2);
    const dy = Math.floor(pad / 2) + row * cellH + Math.floor((cellH - f.height * scale) / 2);
    blitAlpha(canvas, f, dx, dy, scale);
  });
  return canvas;
}

function downsampleRef(img) {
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
}

function parseArgs(argv) {
  const args = {
    outDir: resolve(ROOT, 'agents/graphics-review/stage2/s2c'),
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
mkdirSync(args.outDir, { recursive: true });
const palette = loadUnitsPalette(PALETTE_PATH);
const terrains = loadStage2Terrains();
const terrainByName = Object.fromEntries(terrains.map((t) => [t.name, t]));

const pilotSprites = compileAllSprites(PILOT_S_DIR, palette);
const s2Sprites = (() => {
  try { return compileAllSprites(S2_SMALL_DIR, palette); } catch { return []; }
})();
const byId = new Map([...pilotSprites, ...s2Sprites].map((s) => [s.id, s]));

const getDirFrames = (base, count = 16) => {
  const list = [];
  for (let i = 0; i < count; i++) {
    const s = byId.get(`${base}_d${String(i).padStart(2, '0')}`);
    if (s) list.push(spriteImg(s));
  }
  return list;
};

const getAnimFrames = (base, count) => {
  const list = [];
  for (let i = 0; i < count; i++) {
    const s = byId.get(`${base}_${i}`);
    if (s) list.push(spriteImg(s));
  }
  return list;
};

// 1. Player polish + 4-frame prop disc
if (args.family === 'all' || args.family === 'player') {
  const banks = ['v8s_player_bm2', 'v8s_player_bm1', 'v8s_player_b0', 'v8s_player_bp1', 'v8s_player_bp2']
    .map((id) => byId.get(id)).filter(Boolean);
  const props = [0, 1, 2, 3].map((i) => byId.get(`v8s_player_prop_${i}`)).filter(Boolean);
  if (banks.length === 5) {
    const withProp0 = props.length ? banks.map((b) => composePlayerWithProp(b, props[0])) : banks.map(spriteImg);
    writePng(resolve(args.outDir, 'player-contact-1x.png'), buildTerrainContactSheet(withProp0, terrains, 1, 5));
    writePng(resolve(args.outDir, 'player-contact-6x.png'), buildTerrainContactSheet(withProp0, terrains, 6, 5));
    writePng(resolve(args.outDir, 'player-bank-filmstrip-6x.png'), buildTerrainFilmstrip(withProp0, terrainByName.sea, 6, 5));
    if (props.length === 4) {
      const propLoop = props.map((p) => composePlayerWithProp(byId.get('v8s_player_b0'), p));
      writePng(resolve(args.outDir, 'player-prop-filmstrip-6x.png'), buildTerrainFilmstrip(propLoop, terrainByName.sea, 6, 4));
    }
    console.log(`Wrote player sheets & filmstrips -> ${args.outDir}`);
  }
}

// 2. 16-direction small air units
const DIR_UNITS = [
  { key: 'scout', base: 'v8s_scout_fighter', bg: 'grass' },
  { key: 'interceptor', base: 'v8s_flank_interceptor', bg: 'sea' },
  { key: 'ace', base: 'v8s_mirage_ace', bg: 'tarmac' },
  { key: 'skimmer', base: 'v8s_dune_skimmer', bg: 'sand', wreck: 'v8s_dune_skimmer_wreck' },
];

for (const u of DIR_UNITS) {
  if (args.family !== 'all' && args.family !== u.key) continue;
  const frames = getDirFrames(u.base, 16);
  if (!frames.length) continue;
  const keyAngles = [0, 2, 4, 6, 8, 10, 12, 14].map((i) => frames[i]).filter(Boolean);
  if (u.wreck && byId.has(u.wreck)) keyAngles.push(spriteImg(byId.get(u.wreck)));
  writePng(resolve(args.outDir, `${u.key}-contact-1x.png`), buildTerrainContactSheet(keyAngles, terrains, 1, Math.min(keyAngles.length, 5)));
  writePng(resolve(args.outDir, `${u.key}-contact-6x.png`), buildTerrainContactSheet(keyAngles, terrains, 6, Math.min(keyAngles.length, 5)));
  writePng(resolve(args.outDir, `${u.key}-dir16-filmstrip-6x.png`), buildTerrainFilmstrip(frames, terrainByName[u.bg], 6, 8));
  console.log(`Wrote ${u.key} sheets & 16-dir filmstrip -> ${args.outDir}`);
}

// 3. Infantry squad (individual troopers + composite weapon-team squad)
if (args.family === 'all' || args.family === 'infantry') {
  const troopers = getAnimFrames('v8s_infantry', 2);
  const squad = getAnimFrames('v8s_infantry_squad', 2);
  const items = [...troopers, ...squad];
  if (items.length) {
    writePng(resolve(args.outDir, 'infantry-contact-1x.png'), buildTerrainContactSheet(items, terrains, 1, items.length));
    writePng(resolve(args.outDir, 'infantry-contact-6x.png'), buildTerrainContactSheet(items, terrains, 6, items.length));
    writePng(resolve(args.outDir, 'infantry-filmstrip-6x.png'), buildTerrainFilmstrip(items, terrainByName.grass, 6, items.length));
    console.log(`Wrote infantry sheets & filmstrip -> ${args.outDir}`);
  }
}

// 4. Pickups (all L5 pickups & animated filmstrips)
if (args.family === 'all' || args.family === 'pickups') {
  const families = [
    { name: 'power', base: 'v8s_pickup_power', n: 4 },
    { name: 'bomb', base: 'v8s_pickup_bomb', n: 4 },
    { name: 'medal', base: 'v8s_pickup_medal', n: 6 },
    { name: '1up', base: 'v8s_pickup_1up', n: 4 },
    { name: 'salvage', base: 'v8s_pickup_salvage', n: 4 },
    { name: 'fragment', base: 'v8s_pickup_fragment', n: 4 },
    { name: 'blueprint', base: 'v8s_pickup_blueprint', n: 4 },
    { name: 'beacon', base: 'v8s_rescue_beacon', n: 2 },
  ];
  const heroPickups = families.map((f) => byId.get(`${f.base}_0`)).filter(Boolean).map(spriteImg);
  if (heroPickups.length) {
    writePng(resolve(args.outDir, 'pickups-contact-1x.png'), buildTerrainContactSheet(heroPickups, terrains, 1, heroPickups.length));
    writePng(resolve(args.outDir, 'pickups-contact-6x.png'), buildTerrainContactSheet(heroPickups, terrains, 6, heroPickups.length));
    const allAnimFrames = [];
    for (const f of families) {
      const fs = getAnimFrames(f.base, f.n);
      if (f.name === 'medal' && fs.length) {
        writePng(resolve(args.outDir, 'pickup-medal-spin-filmstrip-6x.png'), buildTerrainFilmstrip(fs, terrainByName.sea, 6, fs.length));
      }
      if (fs.length) allAnimFrames.push(...fs);
    }
    if (allAnimFrames.length) {
      writePng(resolve(args.outDir, 'pickups-anim-filmstrip-6x.png'), buildTerrainFilmstrip(allAnimFrames, terrainByName.tarmac, 6, 8));
    }
    console.log(`Wrote pickup sheets & animation filmstrips -> ${args.outDir}`);
  }
}

// 5. Combined lineup contact sheet (player + all 5 small units + all pickups at 1x and 4x/6x over all 5 Stage 2 terrains)
if (args.family === 'all') {
  const lineupIds = [
    'v8s_player_b0',
    'v8s_scout_fighter_d08',
    'v8s_flank_interceptor_d08',
    'v8s_mirage_ace_d08',
    'v8s_dune_skimmer_d08',
    'v8s_infantry_squad_0',
    'v8s_pickup_power_0',
    'v8s_pickup_bomb_0',
    'v8s_pickup_medal_0',
    'v8s_pickup_1up_0',
  ];
  const lineup = lineupIds.map((id) => {
    const s = byId.get(id);
    if (!s) return null;
    if (id === 'v8s_player_b0' && byId.has('v8s_player_prop_0')) {
      return composePlayerWithProp(s, byId.get('v8s_player_prop_0'));
    }
    return spriteImg(s);
  }).filter(Boolean);
  if (lineup.length >= 6) {
    writePng(resolve(args.outDir, 's2-small-lineup-1x.png'), buildTerrainContactSheet(lineup, terrains, 1, 5));
    writePng(resolve(args.outDir, 's2-small-lineup-4x.png'), buildTerrainContactSheet(lineup, terrains, 4, 5));
    console.log(`Wrote combined s2-small lineup sheets -> ${args.outDir}`);
  }
}

// 6. Optional PRIVATE comparison image with ref-original crops (written ONLY to scratch path, never committed!)
if (args.compareOut) {
  const ref4 = downsampleRef(readPng(resolve(args.refDir, 'fireshark_md_demo_4.png')));
  const ref7 = downsampleRef(readPng(resolve(args.refDir, 'fireshark_md_demo_7.png')));
  const ref8 = downsampleRef(readPng(resolve(args.refDir, 'fireshark_md_demo_8.png')));

  // Extract 1x reference crops for scale & craft reference:
  // demo_7: player (114,136,36,36), top-left small yellow/olive enemy plane (4,4,36,30), top-right angled plane (200,2,36,30)
  // demo_8: player (112,138,38,36) & power/weapon pickup bottom (92,196,24,20)
  // demo_4: top-left green biplane/scout (14,2,36,32) & tiny green ground soldiers (70,8,30,30)
  const refPlayer = cropImg(ref8, 112, 138, 38, 36);
  const refEnemy1 = cropImg(ref7, 4, 2, 36, 32);
  const refEnemy2 = cropImg(ref7, 198, 2, 38, 32);
  const refPickup = cropImg(ref8, 92, 196, 22, 18);

  const oursItems = [];
  if (byId.has('v8s_player_b0')) {
    const p = byId.get('v8s_player_b0');
    oursItems.push(byId.has('v8s_player_prop_0') ? composePlayerWithProp(p, byId.get('v8s_player_prop_0')) : spriteImg(p));
  }
  for (const id of [
    'v8s_scout_fighter_d08', 'v8s_scout_fighter_d10',
    'v8s_flank_interceptor_d08', 'v8s_mirage_ace_d08', 'v8s_dune_skimmer_d08',
    'v8s_infantry_squad_0',
    'v8s_pickup_power_0', 'v8s_pickup_bomb_0', 'v8s_pickup_medal_0', 'v8s_pickup_1up_0',
  ]) {
    if (byId.has(id)) oursItems.push(spriteImg(byId.get(id)));
  }

  const refItems = [refPlayer, refEnemy1, refEnemy2, refPickup];
  const ours6 = buildTerrainFilmstrip(oursItems, terrainByName.sea, 6, Math.min(oursItems.length, 6));
  const refs6 = buildTerrainFilmstrip(refItems, terrainByName.sea, 6, 4);
  const ours1 = buildTerrainFilmstrip(oursItems, terrainByName.sea, 1, oursItems.length);
  const refs1 = buildTerrainFilmstrip(refItems, terrainByName.sea, 1, 4);

  const W = Math.max(ours6.width, refs6.width) + 16;
  const H = ours6.height + refs6.height + Math.max(ours1.height, refs1.height) + 40;
  const comp = makeCanvas(W, H, '#10141c');
  blitAlpha(comp, ours6, 8, 8, 1);
  blitAlpha(comp, refs6, 8, ours6.height + 16, 1);
  blitAlpha(comp, ours1, 8, ours6.height + refs6.height + 24, 1);
  blitAlpha(comp, refs1, ours1.width + 24, ours6.height + refs6.height + 24, 1);
  writePng(args.compareOut, comp);
  console.log(`Wrote PRIVATE comparison sheet (DO NOT COMMIT) -> ${args.compareOut}`);
}
}
