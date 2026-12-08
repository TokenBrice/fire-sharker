#!/usr/bin/env node
// Contact sheet renderer for assets/sprites/s2-air/ over Stage 2 sea & harbour terrain crops.
// Writes air-sheet-{1x,4x}.png and boss-sheet-{1x,4x}.png.
// Also prints per-sprite art-bible QA metrics.

import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readPng, scaleNearest, writePng } from '../gfx/png.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const PACK_DIR = resolve(ROOT, 'assets/sprites/s2-air');
const OUT_DIR = resolve(ROOT, 'agents/graphics-review/stage2/s2e');
const STAGE_MAP = resolve(ROOT, 'agents/graphics-review/phase1/p1d/stage-1x.png');

interface Img { width: number; height: number; data: Uint8Array }
interface Entry {
  id: string; x: number; y: number; w: number; h: number; anchorX: number; anchorY: number;
  silhouette?: boolean;
}
interface Manifest { image: string; sprites: Entry[] }

const man = JSON.parse(readFileSync(resolve(PACK_DIR, 'manifest.json'), 'utf8')) as Manifest;
const sheet = readPng(resolve(PACK_DIR, man.image)) as Img;
const byId = new Map(man.sprites.map((s) => [s.id, s]));
const stage = existsSync(STAGE_MAP) ? (readPng(STAGE_MAP) as Img) : null;

function hsv(r: number, g: number, b: number): [number, number, number] {
  const mx = Math.max(r, g, b) / 255, mn = Math.min(r, g, b) / 255, d = mx - mn;
  let h = 0;
  if (d > 0) {
    if (mx === r / 255) h = 60 * (((g - b) / 255 / d) % 6);
    else if (mx === g / 255) h = 60 * ((b - r) / 255 / d + 2);
    else h = 60 * ((r - g) / 255 / d + 4);
  }
  return [(h + 360) % 360, mx === 0 ? 0 : d / mx, mx];
}

// Print art-bible QA metrics for every sprite in the pack
let violations = 0;
for (const e of man.sprites) {
  const cols = new Set<string>();
  let orphans = 0, forbidden = 0, edge = 0, darkEdge = 0, litN = 0, litV = 0, shN = 0, shV = 0;
  let x0 = e.w, y0 = e.h, x1 = -1, y1 = -1;
  const px = (x: number, y: number): [number, number, number, number] => {
    if (x < 0 || y < 0 || x >= e.w || y >= e.h) return [0, 0, 0, 0];
    const i = ((e.y + y) * sheet.width + e.x + x) * 4;
    return [sheet.data[i]!, sheet.data[i + 1]!, sheet.data[i + 2]!, sheet.data[i + 3]!];
  };
  for (let y = 0; y < e.h; y++) for (let x = 0; x < e.w; x++) {
    const [r, g, b, a] = px(x, y);
    if (!a) continue;
    x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y);
    cols.add(`#${((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1)}`);
    const [h, s, v] = hsv(r, g, b);
    if (h >= 280 && h <= 340 && s > 0.55 && v > 0.55) forbidden++;
    let same = false;
    for (let oy = -1; oy <= 1 && !same; oy++) for (let ox = -1; ox <= 1; ox++) {
      if (!ox && !oy) continue;
      const q = px(x + ox, y + oy);
      if (q[3] && q[0] === r && q[1] === g && q[2] === b) { same = true; break; }
    }
    if (!same) orphans++;
    const open = (dx: number, dy: number) => px(x + dx, y + dy)[3] === 0;
    const lit = open(-1, 0) || open(0, -1), sh = open(1, 0) || open(0, 1);
    if (lit || sh) { edge++; if (v < 0.3) darkEdge++; }
    if (lit && !sh) { litN++; litV += v; }
    if (sh && !lit) { shN++; shV += v; }
  }
  const bw = x1 >= x0 ? x1 - x0 + 1 : 0;
  const bh = y1 >= y0 ? y1 - y0 + 1 : 0;
  const dEdge = edge ? darkEdge / edge : 0;
  const lDelta = (litN ? litV / litN : 0) - (shN ? shV / shN : 0);
  const maxCols = e.id.startsWith('v8l_boss_c2_hull') && !e.id.includes('scar') ? 24 : 16;
  const flag = cols.size > maxCols || orphans > 0 || forbidden > 0 ? '  <-- CHECK' : '';
  if (flag) violations++;
  console.log(
    `${e.id.padEnd(28)} bbox=${String(bw).padStart(3)}x${String(bh).padEnd(3)} cols=${String(cols.size).padStart(2)}/${maxCols} orph=${orphans} forb=${forbidden} dEdge=${dEdge.toFixed(2)} litΔ=${lDelta.toFixed(2)}${flag}`,
  );
}
console.log(`Total QA flags: ${violations}`);

function makeCanvas(w: number, h: number): Img {
  return { width: w, height: h, data: new Uint8Array(w * h * 4) };
}

function fillCrop(dst: Img, dx: number, dy: number, w: number, h: number, sx: number, sy: number): void {
  if (!stage) return;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const tx = dx + x, ty = dy + y;
      if (tx < 0 || ty < 0 || tx >= dst.width || ty >= dst.height) continue;
      const rx = (sx + x) % stage.width, ry = (sy + y) % stage.height;
      const si = (ry * stage.width + rx) * 4;
      const di = (ty * dst.width + tx) * 4;
      dst.data[di] = stage.data[si]!;
      dst.data[di + 1] = stage.data[si + 1]!;
      dst.data[di + 2] = stage.data[si + 2]!;
      dst.data[di + 3] = 255;
    }
  }
}

function blit(
  dst: Img,
  id: string,
  cx: number,
  cy: number,
  opts?: { shadow?: [number, number, number]; mirrorX?: boolean },
): void {
  const e = byId.get(id);
  if (!e) return;
  const [sdx, sdy, sa] = opts?.shadow ?? [0, 0, 0];
  const ox = Math.round(cx) - e.anchorX + sdx;
  const oy = Math.round(cy) - e.anchorY + sdy;
  for (let y = 0; y < e.h; y++) {
    for (let x = 0; x < e.w; x++) {
      const sx = opts?.mirrorX ? e.w - 1 - x : x;
      const si = ((e.y + y) * sheet.width + e.x + sx) * 4;
      if (!sheet.data[si + 3]) continue;
      const tx = ox + x, ty = oy + y;
      if (tx < 0 || ty < 0 || tx >= dst.width || ty >= dst.height) continue;
      const di = (ty * dst.width + tx) * 4;
      if (sa > 0) {
        for (let k = 0; k < 3; k++) dst.data[di + k] = Math.round(dst.data[di + k]! * (1 - sa));
      } else {
        dst.data[di] = sheet.data[si]!;
        dst.data[di + 1] = sheet.data[si + 1]!;
        dst.data[di + 2] = sheet.data[si + 2]!;
        dst.data[di + 3] = 255;
      }
    }
  }
}

mkdirSync(OUT_DIR, { recursive: true });

// ── 1. AIR UNITS CONTACT SHEET over Stage 2 sea (left half) and harbour (right half) ──
{
  const W = 400, H = 260;
  const c = makeCanvas(W, H);
  fillCrop(c, 0, 0, 200, H, 284, 260);
  fillCrop(c, 200, 0, 200, H, 852, 240);

  const AIR_SH: [number, number, number] = [18, 22, 0.62];

  for (const [bx, by] of [[34, 42], [234, 42]] as const) {
    blit(c, 'v8l_blimp_red_carrier', bx, by, { shadow: AIR_SH });
    blit(c, 'v8l_blimp_red_carrier', bx, by);
  }
  const gunBanks = ['v8l_heavy_gunship_bm1', 'v8l_heavy_gunship_b0', 'v8l_heavy_gunship_bp1'];
  gunBanks.forEach((id, i) => {
    const xPos = i === 0 ? 98 : i === 1 ? 162 : 304;
    blit(c, id, xPos, 40, { shadow: AIR_SH });
    blit(c, id, xPos, 40);
  });

  blit(c, 'v8l_zeppelin_retrofit', 44, 152, { shadow: AIR_SH });
  blit(c, 'v8l_zeppelin_retrofit', 44, 152);
  blit(c, 'v8l_zeppelin_retrofit', 356, 152, { shadow: AIR_SH });
  blit(c, 'v8l_zeppelin_retrofit', 356, 152);

  const bomPos: [string, number, number, number?][] = [
    ['v8l_super_bomber_bm1', 142, 128],
    ['v8l_super_bomber_b0', 248, 128, 0],
    ['v8l_super_bomber_bp1', 194, 206],
  ];
  for (const [id, bx, by, pf] of bomPos) {
    blit(c, id, bx, by, { shadow: AIR_SH });
    blit(c, id, bx, by);
    if (pf !== undefined) blit(c, `v8l_super_bomber_prop_${pf}`, bx, by);
  }

  writePng(resolve(OUT_DIR, 'air-sheet-1x.png'), c);
  writePng(resolve(OUT_DIR, 'air-sheet-4x.png'), scaleNearest(c, 4));
  console.log(`wrote ${OUT_DIR}/air-sheet-{1x,4x}.png`);
}

// ── 2. STAGE 2 BOSS CONTACT SHEET (Full Health / Mid Damage / Near Death / Parts & Turret Sweep) ──
if (byId.has('v8l_boss_c2_hull')) {
  const W = 540, H = 310;
  const c = makeCanvas(W, H);
  // Tile real Stage 2 harbour + runway + coast backdrop (strip 4: x=840, y=180)
  fillCrop(c, 0, 0, 270, H, 840, 180);
  fillCrop(c, 270, 0, 270, H, 840, 480);

  const GANTRY_SH: [number, number, number] = [6, 7, 0.56];
  const CRAWL_SH: [number, number, number] = [3, 4, 0.52];

  const drawAssembledBoss = (
    bx: number,
    by: number,
    state: 'full' | 'mid' | 'near',
  ) => {
    // Ground cast shadows first
    blit(c, 'v8l_boss_c2_hull', bx, by, { shadow: GANTRY_SH });
    if (state !== 'near') {
      const cxOff = state === 'mid' ? -24 : 0;
      blit(c, 'v8l_boss_c2_crawler', bx + cxOff, by + 72, { shadow: CRAWL_SH });
    }
    // Under-hull animated treads
    const tf = state === 'mid' ? 1 : 0;
    blit(c, `v8l_boss_c2_treads_${tf}`, bx - 70, by + 34);
    blit(c, `v8l_boss_c2_treads_${tf}`, bx + 70, by + 34, { mirrorX: true });
    // Main hull
    blit(c, 'v8l_boss_c2_hull', bx, by);
    // Progressive battle scars
    if (state === 'mid') {
      blit(c, 'v8l_boss_c2_hull_scar_2', bx - 40, by - 16);
      blit(c, 'v8l_boss_c2_hull_scar_2', bx + 40, by - 16, { mirrorX: true });
    } else if (state === 'near') {
      blit(c, 'v8l_boss_c2_hull_scar_3', bx - 40, by - 16);
      blit(c, 'v8l_boss_c2_hull_scar_3', bx + 40, by - 16, { mirrorX: true });
    }
    // Core state
    if (state === 'full') {
      blit(c, 'v8l_boss_c2_core_locked', bx, by - 16);
    } else if (state === 'mid') {
      blit(c, 'v8l_boss_c2_core_bay', bx, by - 16);
      blit(c, 'v8l_boss_c2_shutter_left', bx - 9, by - 16);
      blit(c, 'v8l_boss_c2_shutter_right', bx + 9, by - 16);
    } else {
      blit(c, 'v8l_boss_c2_core_exposed', bx, by - 16);
    }
    // Shoulder turrets & lower-leg rail pods
    if (state === 'full') {
      blit(c, 'v8l_boss_c2_turret_l_d05', bx - 52, by - 30);
      blit(c, 'v8l_boss_c2_turret_r_d03', bx + 52, by - 30);
      blit(c, 'v8l_boss_c2_tread_armor_l', bx - 52, by + 42);
      blit(c, 'v8l_boss_c2_tread_armor_r', bx + 52, by + 42);
      blit(c, 'v8l_boss_c2_crawler', bx, by + 72);
    } else if (state === 'mid') {
      blit(c, 'v8l_boss_c2_turret_wreck', bx - 52, by - 30);
      blit(c, 'v8l_boss_c2_turret_r_d02', bx + 52, by - 30);
      blit(c, 'v8l_boss_c2_tread_armor_l', bx - 52, by + 42);
      blit(c, 'v8l_boss_c2_turret_wreck_1', bx + 52, by + 42);
      blit(c, 'v8l_boss_c2_crawler', bx - 24, by + 72);
    } else {
      blit(c, 'v8l_boss_c2_turret_wreck', bx - 52, by - 30);
      blit(c, 'v8l_boss_c2_turret_wreck_1', bx + 52, by - 30);
      blit(c, 'v8l_boss_c2_turret_wreck_1', bx - 52, by + 42);
      blit(c, 'v8l_boss_c2_turret_wreck', bx + 52, by + 42);
    }
  };

  // Top row: 3 boss states side-by-side (Full Health, Mid Damage, Near Death)
  drawAssembledBoss(90, 92, 'full');
  drawAssembledBoss(270, 92, 'mid');
  drawAssembledBoss(450, 92, 'near');

  // Bottom row: Split blackened hulk + 9-dir shoulder turret sweep + standalone parts
  blit(c, 'v8l_boss_c2_hulk_split', 62, 252, { shadow: GANTRY_SH });
  blit(c, 'v8l_boss_c2_hulk_split', 62, 252);

  for (let d = 0; d < 9; d++) {
    const tx = 140 + d * 28;
    blit(c, `v8l_boss_c2_turret_l_d0${d}`, tx, 224, { shadow: [3, 4, 0.45] });
    blit(c, `v8l_boss_c2_turret_l_d0${d}`, tx, 224);
  }
  // Core states + pods + crawler standalone at bottom-right
  blit(c, 'v8l_boss_c2_core_locked', 150, 272);
  blit(c, 'v8l_boss_c2_core_bay', 188, 272);
  blit(c, 'v8l_boss_c2_core_exposed', 226, 272);
  blit(c, 'v8l_boss_c2_tread_armor_l', 268, 272);
  blit(c, 'v8l_boss_c2_tread_armor_r', 298, 272);
  blit(c, 'v8l_boss_c2_crawler', 342, 272, { shadow: CRAWL_SH });
  blit(c, 'v8l_boss_c2_crawler', 342, 272);
  blit(c, 'v8l_boss_c2_treads_0', 384, 260);
  blit(c, 'v8l_boss_c2_treads_1', 404, 260);

  writePng(resolve(OUT_DIR, 'boss-sheet-1x.png'), c);
  writePng(resolve(OUT_DIR, 'boss-sheet-4x.png'), scaleNearest(c, 4));
  console.log(`wrote ${OUT_DIR}/boss-sheet-{1x,4x}.png`);
}
