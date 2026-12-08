#!/usr/bin/env node
// v0.8 Phase 1 pilot terrain generator for Classic Stage 2 (plan §5.3). Deterministic; run with
//   node tools/tilegen/tilegen.mjs [--preview <dir>]
// Writes the committed tileset (assets/tiles/pilot-g/classic_s2.{png,json}) and visual map (assets/maps/pilot/classic_s2.json).
// --preview also writes a composited full-stage image plus 1x/4x crops for review.
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { encodePng } from '../gfx/png.mjs';
import { MAP_COLS, MAT, cellMaterials, isWaterMaterial, layerMask } from '../../src/render/terrain/pilotS2/geometry.ts';
import { LANDMARK_ART, placeLandmarks } from './landmarks.mjs';
import { DECOR, MOTIFS, hash, motifTileFromTex, paintFoam, paintGlint, paintTransition, transitionStyle } from './motifs.mjs';
import { G, K, MOTIF, SHADOW, SHADOW_OF, loadPalette, rgbOf } from './palette.mjs';
import { agreement, buildLattice, readSemanticGrid } from './visualMap.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const GENERATOR = 'tools/tilegen@1';
const SHEET_COLS = 32;
const SHADOW_ALPHA = 140;

const args = process.argv.slice(2);
const previewDir = args.includes('--preview') ? resolve(args[args.indexOf('--preview') + 1]) : null;

const palette = loadPalette(join(ROOT, 'assets/palettes/classic_s2.json'));
const sem = readSemanticGrid(join(ROOT, 'src/content/classic/classicTilemaps.ts'), 'classic_s2');
const { lat, pinPasses } = buildLattice(sem);

// Landmarks first: bunkers and radars get a bright sand clearing (visual only, stays solid ground).
const landmarks = placeLandmarks(lat, sem);
for (const l of landmarks) {
  if (!l.id.endsWith('bunker') && !l.id.endsWith('radar')) continue;
  const cx = l.x + l.w / 2 - 3, cy = l.y - l.h / 2 + 3;
  lat.forEach((i, j) => {
    const dx = (8 * i - 1 - cx) / (l.w / 2 + 12), dy = (8 * j + 4 - cy) / (l.h / 2 + 10);
    const m = lat.get(i, j);
    if (dx * dx + dy * dy <= 1 && (m === MAT.GRASS || m === MAT.DIRT || m === MAT.FOREST)) lat.set(i, j, MAT.SAND);
  });
}

// ── Tileset ──────────────────────────────────────────────────────────────────
const tiles = [];
const tileKind = [];
const byKey = new Map();
function addTile(px, kind) {
  const key = `${kind}:${Buffer.from(px).toString('base64')}`;
  const hit = byKey.get(key);
  if (hit !== undefined) return hit;
  tiles.push(px);
  tileKind.push(kind);
  byKey.set(key, tiles.length - 1);
  return tiles.length - 1;
}
/** Add a 4-frame group as consecutive tiles; returns the first id. */
const groupIds = new Map();
function addGroup(key, frames, kind) {
  const hit = groupIds.get(key);
  if (hit !== undefined) return hit;
  const base = tiles.length;
  for (const f of frames) { tiles.push(f); tileKind.push(kind); }
  groupIds.set(key, base);
  return base;
}

function motifTile(m, i, gyCell, j) {
  const T = MOTIFS[m];
  const n = T.P / 8;
  const base = motifTileFromTex(T, i % n, gyCell % n);
  const D = DECOR[m];
  if (m === MAT.TARMAC && i >= 16 && i <= 18) {
    // runway centre lane: rubber-blackened asphalt (G6 -> black) with the centre-line dash on cell 17
    const t = base.map((c) => (c === G[6] ? K : c));
    if (i === 17) D.variants[0](t);
    return addTile(t, 'decor');
  }
  if (D && D.prob > 0 && hash(i, j, 100 + m) < D.prob) {
    const v = Math.floor(hash(i, j, 200 + m) * D.variants.length);
    const t = base.slice();
    D.variants[v](t);
    return addTile(t, 'decor');
  }
  return addTile(base, 'motif');
}

const cellRows = lat.cellRows;
const rowStart = new Uint32Array(cellRows + 1);
const cellStream = [];
const anim = []; // [cellRow, col, baseTile, phaseOffset]
const matCount = new Array(8).fill(0);
for (let r = 0; r < cellRows; r++) {
  const j = r - 1;
  const gyCell = cellRows - 1 - r;
  rowStart[r] = cellStream.length;
  for (let i = 0; i < MAP_COLS; i++) {
    const corners = lat.corners(i, j);
    const mats = cellMaterials(corners);
    const phx = i & 1;
    const phy = gyCell & 1;
    cellStream.push(mats.length, motifTile(mats[0], i, gyCell, j));
    matCount[mats[0]]++;
    for (let k = 1; k < mats.length; k++) {
      const m = mats[k];
      const mask = layerMask(corners, m);
      const below = mats[k - 1];
      const style = transitionStyle(m, isWaterMaterial(below), below);
      const tid = addTile(paintTransition(style, m, mask, phx, phy), 'transition');
      cellStream.push(tid, motifTile(m, i, gyCell, j));
      if (style === 'coast') {
        const base = addGroup(`foam:${mask}:${phx}:${phy}`, [0, 1, 2, 3].map((f) => paintFoam(mask, phx, phy, f)), 'anim');
        anim.push([r, i, base, 0]);
      }
    }
    if (mats.length === 1 && mats[0] === MAT.DEEP && hash(i, j, 300) < 1 / 14) {
      const v = Math.floor(hash(i, j, 301) * 3);
      const base = addGroup(`glint:${v}`, [0, 1, 2, 3].map((f) => paintGlint(f, v)), 'anim');
      anim.push([r, i, base, Math.floor(hash(i, j, 302) * 4)]);
    }
  }
}
rowStart[cellRows] = cellStream.length;
if (tiles.length > 65535) throw new Error('too many tiles');


// ── Sheet PNG + JSON index ───────────────────────────────────────────────────
const RGB = palette.map((h, i) => (i === 0 ? [0, 0, 0] : rgbOf(h)));
function codeRgba(c) {
  if (c === 0 || c === MOTIF) return [0, 0, 0, 0];
  if (c === SHADOW) return [...RGB[1], SHADOW_ALPHA];
  return [...RGB[c], 255];
}
const tileRowsInSheet = Math.ceil(tiles.length / SHEET_COLS);
const sprites = [];
let lmY = tileRowsInSheet * 8 + 4;
let lmX = 0;
let lmRowH = 0;
const sheetW = SHEET_COLS * 8;
for (const [type, cv] of Object.entries(LANDMARK_ART)) {
  if (lmX + cv.w > sheetW) { lmX = 0; lmY += lmRowH + 2; lmRowH = 0; }
  sprites.push({ id: `v8_landmark_${type}`, x: lmX, y: lmY, w: cv.w, h: cv.h, anchorX: 0, anchorY: 0, layer: 'L0_Terrain', pixelScale: 1, silhouette: false, tags: ['landmark', 'pilot', 'classic_s2'] });
  lmX += cv.w + 2;
  lmRowH = Math.max(lmRowH, cv.h);
}
const sheetH = lmY + lmRowH;
const sheet = { width: sheetW, height: sheetH, data: new Uint8Array(sheetW * sheetH * 4) };
const putSheet = (x, y, c) => sheet.data.set(codeRgba(c), (y * sheetW + x) * 4);
tiles.forEach((t, id) => {
  const ox = (id % SHEET_COLS) * 8, oy = Math.floor(id / SHEET_COLS) * 8;
  for (let p = 0; p < 64; p++) putSheet(ox + (p & 7), oy + (p >> 3), t[p]);
});
for (const s of sprites) {
  const cv = LANDMARK_ART[s.id.slice('v8_landmark_'.length)];
  for (let p = 0; p < cv.w * cv.h; p++) putSheet(s.x + (p % cv.w), s.y + Math.floor(p / cv.w), cv.px[p]);
}

const tileBytes = new Uint8Array(tiles.length * 64);
tiles.forEach((t, id) => tileBytes.set(t, id * 64));
const b64 = (u8) => Buffer.from(u8.buffer, u8.byteOffset, u8.byteLength).toString('base64');
const kinds = {};
tileKind.forEach((k) => { kinds[k] = (kinds[k] ?? 0) + 1; });

const tilesetJson = {
  version: 1,
  generator: GENERATOR,
  image: 'classic_s2.png',
  palette: 'assets/palettes/classic_s2.json',
  sprites,
  tileSize: 8,
  sheetCols: SHEET_COLS,
  tileCount: tiles.length,
  tileKinds: kinds,
  codes: { transparent: 0, motif: MOTIF, shadow: SHADOW, shadowAlpha: SHADOW_ALPHA },
  colors: palette.slice(1, 1 + palette.length - 1).map((h) => h.toLowerCase()),
  shadowOf: Array.from({ length: palette.length }, (_, i) => SHADOW_OF[i]),
  tiles: b64(tileBytes),
  landmarkPixels: Object.fromEntries(Object.entries(LANDMARK_ART).map(([k, cv]) => [`v8_landmark_${k}`, b64(cv.px)])),
};
const animFlat = new Uint16Array(anim.length * 4);
anim.forEach((a, k) => animFlat.set(a, k * 4));
const stats = agreement(lat, sem);
const mapJson = {
  version: 1,
  generator: GENERATOR,
  stage: 'classic_s2',
  tileset: 'assets/tiles/pilot-g/classic_s2.json',
  cols: MAP_COLS,
  cellRows,
  originX: -1,
  originY: -4,
  cellSize: 8,
  rowStart: b64(rowStart),
  cells: b64(Uint16Array.from(cellStream)),
  anim: b64(animFlat),
  landmarks,
  lattice: b64(lat.v),
  agreement: stats,
};

const tileDir = join(ROOT, 'assets/tiles/pilot-g');
const mapDir = join(ROOT, 'assets/maps/pilot');
mkdirSync(tileDir, { recursive: true });
mkdirSync(mapDir, { recursive: true });
writeFileSync(join(tileDir, 'classic_s2.png'), encodePng(sheet));
writeFileSync(join(tileDir, 'classic_s2.json'), `${JSON.stringify(tilesetJson)}\n`);
writeFileSync(join(mapDir, 'classic_s2.json'), `${JSON.stringify(mapJson)}\n`);

console.log(JSON.stringify({ tiles: tiles.length, kinds, anim: anim.length, landmarks: landmarks.map((l) => `${l.id.slice(12)}@${l.x},${l.y}`), pinPasses, agreement: stats, baseMaterials: matCount }));

// ── Preview: composite the whole stage the way the runtime does ──────────────
if (previewDir) {
  mkdirSync(previewDir, { recursive: true });
  const W = MAP_COLS * 8, H = cellRows * 8;
  const idx = new Uint8Array(W * H);
  for (let r = 0; r < cellRows; r++) {
    let p = rowStart[r];
    for (let i = 0; i < MAP_COLS; i++) {
      const n = cellStream[p++];
      const oy = (cellRows - 1 - r) * 8, ox = i * 8;
      const base = tiles[cellStream[p++]];
      for (let q = 0; q < 64; q++) idx[(oy + (q >> 3)) * W + ox + (q & 7)] = base[q];
      for (let k = 1; k < n; k++) {
        const tr = tiles[cellStream[p++]], mo = tiles[cellStream[p++]];
        for (let q = 0; q < 64; q++) {
          const c = tr[q];
          const at = (oy + (q >> 3)) * W + ox + (q & 7);
          if (c === 0) continue;
          idx[at] = c === MOTIF ? mo[q] : c === SHADOW ? SHADOW_OF[idx[at]] : c;
        }
      }
    }
  }
  const frame = Number(args[args.indexOf('--frame') + 1] ?? 0) || 0;
  for (const [r, i, base, off] of anim) {
    const t = tiles[base + ((frame + off) & 3)];
    const oy = (cellRows - 1 - r) * 8, ox = i * 8;
    for (let q = 0; q < 64; q++) if (t[q]) idx[(oy + (q >> 3)) * W + ox + (q & 7)] = t[q];
  }
  const img = { width: W, height: H, data: new Uint8Array(W * H * 4) };
  for (let q = 0; q < W * H; q++) img.data.set([...RGB[idx[q]], 255], q * 4);
  // landmarks (shadow as translucent black, like the runtime sprite)
  for (const l of landmarks) {
    const cv = LANDMARK_ART[l.id.slice(12)];
    const top = (cellRows - 1) * 8 + 3 - l.y; // image row of stage-local worldY l.y
    for (let y = 0; y < cv.h; y++) for (let x = 0; x < cv.w; x++) {
      const c = cv.px[y * cv.w + x];
      if (!c) continue;
      const at = ((top + y) * W + (l.x + 1 + x)) * 4;
      if (c === SHADOW) { for (let ch = 0; ch < 3; ch++) img.data[at + ch] = Math.round(img.data[at + ch] * (1 - SHADOW_ALPHA / 255) + RGB[1][ch] * (SHADOW_ALPHA / 255)); }
      else img.data.set([...RGB[c], 255], at);
    }
  }
  writeFileSync(join(previewDir, 'stage-full.png'), encodePng(img));
  console.log('preview', join(previewDir, 'stage-full.png'), W, H);
}
