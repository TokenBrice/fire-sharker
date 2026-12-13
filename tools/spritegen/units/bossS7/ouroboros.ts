// Core Sector 7 Boss — OBSIDIAN OUROBOROS (Articulated Caldera Drill-Wyrm, Nano Banana 3).
//
// Processes raw high-res NB3 plates from gitignored `agents/graphics-review/nb3-raw/core-s7/boss/`
// into committed 1x palette-locked PNGs under `assets/sprites/core-s7-boss/nb3_sources/`, and loads
// them deterministically offline for `tools/spritegen/buildCoreS7Boss.ts`.
//
// Strict art-bible guarantees:
//   - Locked strictly to the 16-color S7 volcanic subset of `assets/palettes/units.json`
//     (already shared with legacy S7 machine ramps so combined pack stays <= 30 machine colors!).
//   - Zero semi-alpha, zero forbidden magenta, zero 4-connected & 8-connected orphans.
//   - 16-dir pre-lit vertebra segment sets (`d00..d15`, NW 45-deg sunlight preserved at all headings).
//   - Surgical NB3 diff-scar overlays (`wyrm_head_dmg_1..3`) with cumulative growth.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { encodePng, readPng, scaleNearest, writePng } from '../../../gfx/png.mjs';
import { buildPaletteEntries, countOrphanPixels, hexToRgb, rgbToHex, rgbToOklab } from '../../../artgen/clean.mjs';
import {
  auditAsset,
  cropRect,
  cropToAlpha,
  decodeImageAny,
  eliminateAllOrphans,
  extractDiffScarOverlay,
  NB3_RAW_ROOT,
} from '../../../artgen/nb3.mjs';
import {
  keyChromaGreen,
  rotateAndRelightHighRes,
  snapHighResToUnit,
} from '../../../artgen/enemies/build_nb3_core_s7_units.mjs';
import type { BuildItem } from '../../buildCoreS1Boss.ts';
import type { Frame } from '../../render.ts';
import { blank, hash, setPx } from '../bossS6/lib.ts';
import { finish, fire } from './damage.ts';
import { heat } from './metalwork.ts';

const ROOT = resolve(fileURLToPath(new URL('../../../..', import.meta.url)));
export const OUROBOROS_NB3_DIR = join(ROOT, 'assets/sprites/core-s7-boss/nb3_sources');
const RAW_BOSS_DIR = join(NB3_RAW_ROOT, 'core-s7/boss');

// 16-color Obsidian Ouroboros volcanic palette — strict subset of S7's 30-color units.json machine set.
export const OUROBOROS_PALETTE: readonly string[] = [
  '#0b0d1a', // shared outline
  '#11151e', '#252c39', '#414a5a', '#677284', '#a2adbb', // crane_gunmetal (obsidian armor)
  '#2e2624', '#4f4038', '#9c7a5c',                       // foundry_iron (basalt/bronze iron)
  '#581d15', '#8c301e', '#bb5330', '#e5925e',            // crane_oxide (hammered copper)
  '#b84410', '#e0821c', '#fff0a8',                       // core_amber (molten furnace)
];

// Charred soot-blackened wreck subset (14 colors, all inside S7's 30-color machine set).
export const OUROBOROS_WRECK_PALETTE: readonly string[] = [
  '#0b0d1a',
  '#0b090d', '#1c171a', '#2e2624', '#4f4038', '#9c7a5c', // foundry_iron charred soot
  '#11151e', '#252c39', '#414a5a', '#677284',            // crane_gunmetal shattered ribs
  '#2b0f0d', '#581d15', '#8c301e', '#bb5330',            // cooled scorched copper
];

const ALLOWED_OUROBOROS = new Set<string>([
  ...OUROBOROS_PALETTE,
  ...OUROBOROS_WRECK_PALETTE,
  '#380e08', '#73200c', '#0a0d14', '#181d28', '#2b3242', '#525d70', '#b4bfce',
]);

const pad2 = (n: number) => String(n).padStart(2, '0');

interface RgbaImg {
  width: number;
  height: number;
  data: Uint8Array;
}

function toFrame(img: RgbaImg): Frame {
  const n = img.width * img.height;
  return {
    w: img.width,
    h: img.height,
    rgba: new Uint8Array(img.data),
    mat: new Int16Array(n).fill(-1),
    tone: new Int8Array(n),
  };
}

/** Gauss-Seidel in-place 4-connected orphan elimination (converges strictly to 0 orphans). */
function eliminateOrphansStrict(img: RgbaImg, maxPasses = 32): RgbaImg {
  const { width: w, height: h } = img;
  const data = img.data.slice();
  const DIRS4: readonly (readonly [number, number])[] = [[-1, 0], [1, 0], [0, -1], [0, 1]];
  const keyAt = (x: number, y: number) => {
    const o = (y * w + x) * 4;
    if (data[o + 3]! < 128) return -1;
    return (data[o]! << 16) | (data[o + 1]! << 8) | data[o + 2]!;
  };
  for (let pass = 0; pass < maxPasses; pass++) {
    let changed = 0;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const c = keyAt(x, y);
        if (c < 0) continue;
        let same = 0;
        const counts = new Map<number, number>();
        for (const [dx, dy] of DIRS4) {
          const nx = x + dx, ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
          const nc = keyAt(nx, ny);
          if (nc < 0) continue;
          if (nc === c) same++;
          counts.set(nc, (counts.get(nc) ?? 0) + 1);
        }
        if (same === 0) {
          const o = (y * w + x) * 4;
          if (counts.size === 0) {
            data[o] = data[o + 1] = data[o + 2] = data[o + 3] = 0;
          } else {
            let bestCol = c, bestN = -1;
            for (const [k, n] of counts) {
              if (n > bestN || (n === bestN && k < bestCol)) { bestN = n; bestCol = k; }
            }
            data[o] = (bestCol >> 16) & 255;
            data[o + 1] = (bestCol >> 8) & 255;
            data[o + 2] = bestCol & 255;
            data[o + 3] = 255;
          }
          changed++;
        }
      }
    }
    if (changed === 0) break;
  }
  return { width: w, height: h, data };
}

/** Measure tight alpha bounding box of a keyed image. */
function alphaBbox(img: RgbaImg) {
  let x0 = img.width, y0 = img.height, x1 = -1, y1 = -1;
  for (let y = 0; y < img.height; y++) {
    for (let x = 0; x < img.width; x++) {
      if (img.data[(y * img.width + x) * 4 + 3]! >= 128) {
        if (x < x0) x0 = x;
        if (y < y0) y0 = y;
        if (x > x1) x1 = x;
        if (y > y1) y1 = y;
      }
    }
  }
  return { x0, y0, w: Math.max(1, x1 - x0 + 1), h: Math.max(1, y1 - y0 + 1) };
}

/** Fit an already-cropped high-res plate onto the exact same destination rectangle as the clean head. */
function placePlateLikeHead(croppedDmg: RgbaImg, targetW: number, targetH: number, padPx = 1): RgbaImg {
  const maxW = Math.max(2, targetW - padPx * 2);
  const maxH = Math.max(2, targetH - padPx * 2);
  const fitScale = Math.min(maxW / croppedDmg.width, maxH / croppedDmg.height);
  const fitW = Math.max(2, Math.round(croppedDmg.width * fitScale));
  const fitH = Math.max(2, Math.round(croppedDmg.height * fitScale));
  const offX = Math.floor((targetW - fitW) / 2);
  const offY = Math.floor((targetH - fitH) / 2);
  // Build full targetW*8 x targetH*8 canvas aligned to head geometry so extractDiffScarOverlay is 1:1 pixel locked!
  const S = 8;
  const cw = targetW * S, ch = targetH * S;
  const out = new Uint8Array(cw * ch * 4);
  for (let ty = 0; ty < fitH * S; ty++) {
    const sy = Math.min(croppedDmg.height - 1, Math.floor((ty * croppedDmg.height) / (fitH * S)));
    for (let tx = 0; tx < fitW * S; tx++) {
      const sx = Math.min(croppedDmg.width - 1, Math.floor((tx * croppedDmg.width) / (fitW * S)));
      const si = (sy * croppedDmg.width + sx) * 4;
      const di = ((offY * S + ty) * cw + (offX * S + tx)) * 4;
      out[di] = croppedDmg.data[si]!;
      out[di + 1] = croppedDmg.data[si + 1]!;
      out[di + 2] = croppedDmg.data[si + 2]!;
      out[di + 3] = croppedDmg.data[si + 3]!;
    }
  }
  return { width: cw, height: ch, data: out };
}

/** Keep only the top `maxClusters` largest 8-connected breach craters so battle damage reads as crisp surgical craters. */
export function clusterScarCraters(img: RgbaImg, maxClusters: number): RgbaImg {
  const { width: w, height: h, data } = img;
  const vis = new Uint8Array(w * h);
  const comps: number[][] = [];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const start = y * w + x;
      if (vis[start] || data[start * 4 + 3]! < 128) continue;
      const q: number[] = [start];
      vis[start] = 1;
      for (let hi = 0; hi < q.length; hi++) {
        const cur = q[hi]!;
        const cx = cur % w, cy = (cur - cx) / w;
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            if (!dx && !dy) continue;
            const nx = cx + dx, ny = cy + dy;
            if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
            const ni = ny * w + nx;
            if (!vis[ni] && data[ni * 4 + 3]! >= 128) {
              vis[ni] = 1;
              q.push(ni);
            }
          }
        }
      }
      comps.push(q);
    }
  }
  comps.sort((a, b) => b.length - a.length || a[0]! - b[0]!);
  const out = new Uint8Array(w * h * 4);
  for (const comp of comps.slice(0, maxClusters)) {
    for (const idx of comp) {
      const o = idx * 4;
      out[o] = data[o]!;
      out[o + 1] = data[o + 1]!;
      out[o + 2] = data[o + 2]!;
      out[o + 3] = 255;
    }
  }
  return eliminateOrphansStrict(eliminateAllOrphans({ width: w, height: h, data: out }, { maxPasses: 12 }), 32);
}

/** Mask a full diff-scar overlay progressively into tiers 1, 2, 3 (cumulative growth, clustered craters, zero orphans). */
function tierScarOverlay(fullScar: RgbaImg, tier: 1 | 2 | 3): RgbaImg {
  const { width: w, height: h, data } = fullScar;
  const out = new Uint8Array(w * h * 4);
  // Tier 1: upper skull fissures (y < 0.44h); Tier 2: upper + cheek craters (y < 0.72h); Tier 3: full skull + drills
  const yCut = tier === 1 ? Math.round(h * 0.44) : tier === 2 ? Math.round(h * 0.72) : h;
  for (let y = 0; y < yCut; y++) {
    for (let x = 0; x < w; x++) {
      const o = (y * w + x) * 4;
      if (data[o + 3]! < 128) continue;
      // Gently feather cut line organically with deterministic sine wave
      if (tier < 3 && y > yCut - 4 && Math.sin(x * 0.45 + tier * 2.1) > 0.15) continue;
      out[o] = data[o]!;
      out[o + 1] = data[o + 1]!;
      out[o + 2] = data[o + 2]!;
      out[o + 3] = 255;
    }
  }
  const maxClusters = tier === 1 ? 2 : tier === 2 ? 4 : 7;
  return clusterScarCraters(
    eliminateOrphansStrict(eliminateAllOrphans({ width: w, height: h, data: out }, { maxPasses: 12 }), 32),
    maxClusters,
  );
}

/**
 * Ingest all raw Nano Banana 3 Obsidian Ouroboros plates from gitignored
 * `agents/graphics-review/nb3-raw/core-s7/boss/` into committed 1x `nb3_sources/` PNGs.
 */
export function ingestOuroborosSources(): void {
  mkdirSync(OUROBOROS_NB3_DIR, { recursive: true });
  const loadKeyed = (name: string): RgbaImg => {
    const p = join(RAW_BOSS_DIR, name);
    if (!existsSync(p)) throw new Error(`Missing raw NB3 boss plate: ${p}`);
    return keyChromaGreen(decodeImageAny(p));
  };

  // 1. Head: closed, maw, battle-damaged diff-scars (dmg_1..3), wreck (76x84)
  const headClosedRaw = loadKeyed('wyrm_head_closed.jpg');
  const headMawRaw = loadKeyed('wyrm_head_maw.jpg');
  const headDmgRaw = loadKeyed('wyrm_head_damaged.jpg');
  const headWreckRaw = loadKeyed('wyrm_head_wreck.jpg');

  const headAccents = ['#e5925e', '#bb5330', '#e0821c', '#fff0a8', '#a2adbb'];
  const headClosed = snapHighResToUnit(headClosedRaw, 76, 84, OUROBOROS_PALETTE, {
    accentHexes: headAccents,
    padPx: 1,
  });
  const headMaw = snapHighResToUnit(headMawRaw, 76, 84, OUROBOROS_PALETTE, {
    accentHexes: [...headAccents, '#b84410'],
    padPx: 1,
  });
  const headWreck = snapHighResToUnit(headWreckRaw, 76, 84, OUROBOROS_WRECK_PALETTE, {
    isWreck: true,
    padPx: 1,
  });

  writePng(join(OUROBOROS_NB3_DIR, 'wyrm_head_closed.png'), headClosed);
  writePng(join(OUROBOROS_NB3_DIR, 'wyrm_head_maw.png'), headMaw);
  writePng(join(OUROBOROS_NB3_DIR, 'wyrm_head_wreck.png'), headWreck);

  // Surgical NB3 Diff-Scar Extraction locked to exact `wyrm_head_closed` bbox & silhouette!
  const closedBox = alphaBbox(headClosedRaw);
  const dmgCroppedAligned = cropRect(headDmgRaw, closedBox.x0, closedBox.y0, closedBox.w, closedBox.h);
  const dmgAlignedCanvas = placePlateLikeHead(dmgCroppedAligned, 76, 84, 1);
  const palEntries = buildPaletteEntries(OUROBOROS_PALETTE);
  const fullScarRes = extractDiffScarOverlay(headClosed, dmgAlignedCanvas, headClosed, palEntries, {
    diffThreshold: 44,
    minClusterNeighbors: 2,
    maxColors: 14,
    lWeight: 1.12,
    chromaWeight: 1.5,
    zeroOrphans: true,
  });
  const fullScar = eliminateOrphansStrict(fullScarRes.img, 32);
  for (const tier of [1, 2, 3] as const) {
    const tImg = tierScarOverlay(fullScar, tier);
    writePng(join(OUROBOROS_NB3_DIR, `wyrm_head_dmg_${tier}.png`), tImg);
  }

  // 2. Articulated Vertebra Segments: 4 states x 16 pre-lit directions (48x44 each)
  const segConfigs = [
    { key: 'seg_armor', raw: 'wyrm_seg_armor.jpg', pal: OUROBOROS_PALETTE, accents: ['#e5925e', '#bb5330', '#a2adbb'], isWreck: false },
    { key: 'seg_vent_warn', raw: 'wyrm_seg_vent_warn.jpg', pal: OUROBOROS_PALETTE, accents: ['#e5925e', '#b84410', '#e0821c', '#fff0a8'], isWreck: false },
    { key: 'seg_vent_open', raw: 'wyrm_seg_vent_open.jpg', pal: OUROBOROS_PALETTE, accents: ['#e5925e', '#b84410', '#e0821c', '#fff0a8'], isWreck: false },
    { key: 'seg_wreck', raw: 'wyrm_seg_wreck.jpg', pal: OUROBOROS_WRECK_PALETTE, accents: [], isWreck: true },
  ] as const;

  for (const sc of segConfigs) {
    const rawPlate = cropToAlpha(loadKeyed(sc.raw), { alphaThreshold: 128 });
    for (let d = 0; d < 16; d++) {
      const angle = ((d - 8) * Math.PI) / 8;
      const rotated = d === 8 ? rawPlate : rotateAndRelightHighRes(rawPlate, angle);
      const snapped = snapHighResToUnit(rotated, 48, 44, sc.pal, {
        accentHexes: [...sc.accents],
        isWreck: sc.isWreck,
        padPx: 1,
      });
      writePng(join(OUROBOROS_NB3_DIR, `${sc.key}_d${pad2(d)}.png`), snapped);
    }
  }

  // 3. Tail Stinger + Wreck (38x56)
  const tailLive = snapHighResToUnit(loadKeyed('wyrm_tail_stinger.jpg'), 38, 56, OUROBOROS_PALETTE, {
    accentHexes: ['#e5925e', '#bb5330', '#e0821c', '#fff0a8'],
    padPx: 1,
  });
  const tailWreck = snapHighResToUnit(loadKeyed('wyrm_tail_stinger_wreck.jpg'), 38, 56, OUROBOROS_WRECK_PALETTE, {
    isWreck: true,
    padPx: 1,
  });
  writePng(join(OUROBOROS_NB3_DIR, 'tail_stinger.png'), tailLive);
  writePng(join(OUROBOROS_NB3_DIR, 'tail_stinger_wreck.png'), tailWreck);
  console.log(`[INGEST] Wrote 72 committed 1x NB3 Ouroboros sprites to ${OUROBOROS_NB3_DIR}`);
}

/** 4-frame volcanic caldera lava breach eruption halo VFX (48x48, zero orphans, S7 palette). */
function lavaBreachVfx(k: number): Frame {
  const w = 48, h = 48, cx = 24, cy = 24;
  const f = blank(w, h);
  const outerR = [13, 18, 22, 21][k]!;
  const innerR = [3, 6, 10, 14][k]!;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const dx = x - cx, dy = y - cy;
      const ang = Math.atan2(dy, dx);
      const lobes = 2.4 * Math.sin(ang * 6 + k * 1.1) + 1.4 * Math.cos(ang * 9 - k * 1.7);
      const d = Math.hypot(dx, dy * 1.08) + lobes;
      if (d > outerR || d < innerR) continue;
      const u = (d - innerR) / Math.max(1, outerR - innerR);
      // Subsiding frame 3 breaks cleanly into arcing slag chunks
      if (k === 3 && Math.sin(ang * 5 + 0.6) < -0.15) continue;
      if (u < 0.28) {
        setPx(f, x, y, heat, k <= 2 ? 4 : 3);
      } else if (u < 0.58) {
        setPx(f, x, y, heat, k <= 1 ? 3 : 2);
      } else if (u < 0.82) {
        setPx(f, x, y, 'crane_oxide', (dx + dy) < 0 ? 3 : 2);
      } else {
        setPx(f, x, y, 'foundry_iron', (dx + dy) < 0 ? 3 : 1);
      }
    }
  }
  // Ejecta basalt shards on peak frames 1..2 (2x2 connected blocks, zero orphans)
  if (k === 1 || k === 2) {
    const shardR = outerR - 1.5;
    for (let s = 0; s < 6; s++) {
      const a = s * (Math.PI / 3) + k * 0.42;
      const sx = Math.round(cx + Math.cos(a) * shardR);
      const sy = Math.round(cy + Math.sin(a) * shardR);
      for (const [ox, oy] of [[0, 0], [1, 0], [0, 1], [1, 1]] as const) {
        const px = sx + ox, py = sy + oy;
        if (px >= 1 && py >= 1 && px < w - 1 && py < h - 1) {
          setPx(f, px, py, hash(s, k) > 0.5 ? 'crane_oxide' : 'foundry_iron', ox + oy === 0 ? 3 : 1);
        }
      }
    }
  }
  const clean = eliminateOrphansStrict({ width: w, height: h, data: finish(f).rgba }, 32);
  return toFrame(clean);
}

/**
 * Deterministically load & audit all committed 1x Obsidian Ouroboros NB3 sprites + breach/fire VFX.
 */
export function buildOuroborosItems(): {
  items: BuildItem[];
  dirSets: { base: string; count: 16; replaces: string }[];
} {
  const items: BuildItem[] = [];
  const dirSets: { base: string; count: 16; replaces: string }[] = [];

  const loadSource = (file: string, expectedW: number, expectedH: number, maxColors = 16): Frame => {
    const p = join(OUROBOROS_NB3_DIR, file);
    if (!existsSync(p)) throw new Error(`Missing committed Ouroboros source: ${p}. Run buildCoreS7Boss.ts --ingest.`);
    const img = readPng(p);
    if (img.width !== expectedW || img.height !== expectedH) {
      throw new Error(`${file}: expected ${expectedW}x${expectedH}, got ${img.width}x${img.height}`);
    }
    const audit = auditAsset(img);
    if (audit.opaquePixels === 0) throw new Error(`${file}: empty sprite`);
    if (audit.semiAlphaPixels > 0) throw new Error(`${file}: semiAlpha=${audit.semiAlphaPixels}`);
    if (audit.forbiddenMagenta > 0) throw new Error(`${file}: forbiddenMagenta=${audit.forbiddenMagenta}`);
    if (audit.orphans > 0) throw new Error(`${file}: orphans=${audit.orphans}`);
    if (audit.uniqueColors > maxColors) throw new Error(`${file}: colors=${audit.uniqueColors} > ${maxColors}`);
    for (const c of audit.colors) {
      if (!ALLOWED_OUROBOROS.has(c.toLowerCase())) {
        throw new Error(`${file}: color ${c} outside S7 volcanic machine palette`);
      }
    }
    return toFrame(img);
  };

  const push = (
    id: string,
    frame: Frame,
    tags: string[],
    { silhouette = true, ax = frame.w >> 1, ay = frame.h >> 1, extra }: {
      silhouette?: boolean; ax?: number; ay?: number; extra?: Record<string, unknown>;
    } = {},
  ) => {
    items.push({
      id,
      frame,
      anchorX: ax,
      anchorY: ay,
      layer: 'L2_GroundUnits',
      silhouette,
      tags: ['boss', 'boss_s7', ...tags],
      ...(extra ? { extra } : {}),
    });
  };

  // Head plates (76x84)
  push('v8b_s7_wyrm_head_closed', loadSource('wyrm_head_closed.png', 76, 84, 16), ['wyrm_head'], { silhouette: true });
  push('v8b_s7_wyrm_head_maw', loadSource('wyrm_head_maw.png', 76, 84, 16), ['wyrm_head'], { silhouette: true });
  for (const tier of [1, 2, 3] as const) {
    push(`v8b_s7_wyrm_head_dmg_${tier}`, loadSource(`wyrm_head_dmg_${tier}.png`, 76, 84, 16), ['scar'], { silhouette: false });
  }
  push('v8b_s7_wyrm_head_wreck', loadSource('wyrm_head_wreck.png', 76, 84, 16), ['hulk'], { silhouette: true });

  // 16-dir pre-lit vertebra segment sets (48x44 each)
  for (const seg of [
    { base: 'seg_armor', tag: 'segment' },
    { base: 'seg_vent_warn', tag: 'segment' },
    { base: 'seg_vent_open', tag: 'segment' },
    { base: 'seg_wreck', tag: 'hulk' },
  ] as const) {
    dirSets.push({ base: `v8b_s7_${seg.base}`, count: 16, replaces: `v8b_s7_${seg.base}` });
    for (let d = 0; d < 16; d++) {
      const f = loadSource(`${seg.base}_d${pad2(d)}.png`, 48, 44, 16);
      push(`v8b_s7_${seg.base}_d${pad2(d)}`, f, [seg.tag, 'direction'], {
        silhouette: true,
        extra: { dir: d, dirs: 16 },
      });
    }
  }

  // Tail stinger + wreck (38x56)
  push('v8b_s7_tail_stinger', loadSource('tail_stinger.png', 38, 56, 16), ['tail'], { silhouette: true });
  push('v8b_s7_tail_stinger_wreck', loadSource('tail_stinger_wreck.png', 38, 56, 16), ['hulk'], { silhouette: true });

  // Extend fire VFX from 4-frame (`fire_0..3`) to 6-frame (`fire_0..5`) + add 4-frame `lava_breach_0..3`
  for (const k of [4, 5] as const) {
    const f0 = finish(fire(k, false));
    push(`v8b_s7_fire_${k}`, toFrame(eliminateOrphansStrict({ width: f0.w, height: f0.h, data: f0.rgba }, 32)), ['fx'], { silhouette: false, ax: 6, ay: 15 });
  }
  for (let k = 0; k < 4; k++) {
    push(`v8b_s7_lava_breach_${k}`, lavaBreachVfx(k), ['fx'], { silhouette: false, ax: 24, ay: 24 });
  }

  return { items, dirSets };
}

// ─────────────────────────────────────────────────────────────────────────────
// S7 Tactical Boss Dossier Portrait (`64x40`, exact S1-S6 dark-navy scope + red L-brackets)
// ─────────────────────────────────────────────────────────────────────────────

const DOSSIER_W = 64;
const DOSSIER_H = 40;
const SAFE_X0 = 7;
const SAFE_X1 = 56;
const SAFE_Y0 = 5;
const SAFE_Y1 = 34;

const D_OUTLINE = '#0b0d1a';
const D_SCOPE = '#11151e';
const D_GRID = '#1a2030';
const D_TICK = '#252c39';
const D_RIM_HI = '#38445a';
const D_RIM_LO = '#1a2030';
const D_RED = '#e2483a';

// 10 boss colors (zero overlap with scope bgCols; + 6 frame/scope colors = <= 16 unique colors total!)
const DOSSIER_BOSS_PALETTE: readonly string[] = [
  '#2e2624', '#414a5a', '#677284', '#a2adbb', // dark iron -> obsidian steel -> sunlit highlight
  '#581d15', '#8c301e', '#bb5330', '#e5925e', // hammered copper armor & tail fins
  '#e0821c', '#fff0a8',                       // blazing molten drill-head & maw
];

export const DOSSIER_SRC_PATH = join(ROOT, 'assets/ui/bosses/sources/dossier_boss_s7_magma_behemoth.png');
export const DOSSIER_OUT_PATH = join(ROOT, 'assets/ui/bosses/dossier_boss_s7_magma_behemoth.png');

function dNeighbors4(i: number): number[] {
  const out: number[] = [];
  if (i % DOSSIER_W > 0) out.push(i - 1);
  if (i % DOSSIER_W < DOSSIER_W - 1) out.push(i + 1);
  if (i >= DOSSIER_W) out.push(i - DOSSIER_W);
  if (i < DOSSIER_W * (DOSSIER_H - 1)) out.push(i + DOSSIER_W);
  return out;
}

function makeDossierScopeBg(): string[] {
  const colors = new Array<string>(DOSSIER_W * DOSSIER_H);
  const cx = DOSSIER_W >> 1;
  const cy = DOSSIER_H >> 1;
  for (let y = 0; y < DOSSIER_H; y++) {
    for (let x = 0; x < DOSSIER_W; x++) {
      const isVignette = y <= 5 || y >= DOSSIER_H - 6 || x <= 4 || x >= DOSSIER_W - 5;
      let col = isVignette ? D_OUTLINE : D_SCOPE;
      if (!isVignette && ((x - cx) % 12 === 0 || (y - cy) % 10 === 0)) col = D_GRID;
      if (y === cy && (x === 3 || x === 4 || x === DOSSIER_W - 4 || x === DOSSIER_W - 5)) col = D_TICK;
      colors[y * DOSSIER_W + x] = col;
    }
  }
  return colors;
}

function simplifyDossierBoss(colors: string[], bossMask: Uint8Array): void {
  for (let pass = 0; pass < 4; pass++) {
    const vis = new Uint8Array(colors.length);
    let changed = false;
    for (let start = 0; start < colors.length; start++) {
      if (!bossMask[start] || vis[start]) continue;
      const comp: number[] = [start];
      vis[start] = 1;
      const contact = new Map<string, number>();
      for (let h = 0; h < comp.length; h++) {
        const i = comp[h]!;
        for (const j of dNeighbors4(i)) {
          if (!bossMask[j]) continue;
          const c = colors[j]!;
          if (c === colors[start] && !vis[j]) {
            vis[j] = 1;
            comp.push(j);
          } else if (c !== colors[start]) {
            contact.set(c, (contact.get(c) ?? 0) + 1);
          }
        }
      }
      if (comp.length > 3 || contact.size === 0) continue;
      const fill = [...contact.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]![0];
      for (const i of comp) colors[i] = fill;
      changed = true;
    }
    if (!changed) break;
  }
}

function cleanDossierOrphans(colors: string[], protectedMask: Uint8Array): void {
  for (let pass = 0; pass < 8; pass++) {
    let changed = false;
    for (let i = 0; i < colors.length; i++) {
      if (protectedMask[i]) continue;
      const c = colors[i]!;
      const nbs = dNeighbors4(i);
      if (nbs.some((j) => colors[j] === c)) continue;
      const votes = new Map<string, number>();
      for (const j of nbs) votes.set(colors[j]!, (votes.get(colors[j]!) ?? 0) + 1);
      let best = c, bestN = -1;
      for (const [k, v] of votes) {
        if (v > bestN || (v === bestN && k < best)) { best = k; bestN = v; }
      }
      if (best !== c) { colors[i] = best; changed = true; }
    }
    if (!changed) break;
  }
}

function colorsToRgba(colors: readonly string[]): RgbaImg {
  const data = new Uint8Array(DOSSIER_W * DOSSIER_H * 4);
  for (let i = 0; i < colors.length; i++) {
    const [r, g, b] = hexToRgb(colors[i]!);
    data[i * 4] = r; data[i * 4 + 1] = g; data[i * 4 + 2] = b; data[i * 4 + 3] = 255;
  }
  return { width: DOSSIER_W, height: DOSSIER_H, data };
}

function rgbaToColors(img: RgbaImg): string[] {
  const out = new Array<string>(img.width * img.height);
  for (let i = 0; i < out.length; i++) {
    const o = i * 4;
    out[i] = rgbToHex(img.data[o]!, img.data[o + 1]!, img.data[o + 2]!);
  }
  return out;
}

/** Ingest raw NB3 `ouroboros_dossier.jpg` into committed 64x40 unframed source PNG. */
export function ingestOuroborosDossierSource(): void {
  const rawPath = join(RAW_BOSS_DIR, 'ouroboros_dossier.jpg');
  if (!existsSync(rawPath)) throw new Error(`Missing raw dossier plate: ${rawPath}`);
  const keyed = cropToAlpha(keyChromaGreen(decodeImageAny(rawPath)), { alphaThreshold: 128 });
  const palEntries = buildPaletteEntries(DOSSIER_BOSS_PALETTE);
  const hotAccents = new Set(['#e0821c', '#fff0a8', '#e5925e', '#bb5330']);

  const fitMaxW = (SAFE_X1 - SAFE_X0 + 1) - 2; // 48
  const fitMaxH = (SAFE_Y1 - SAFE_Y0 + 1) - 2; // 28
  const scale = Math.min(fitMaxW / keyed.width, fitMaxH / keyed.height);
  const fitW = Math.max(4, Math.round(keyed.width * scale));
  const fitH = Math.max(4, Math.round(keyed.height * scale));
  const offX = SAFE_X0 + 1 + Math.floor((fitMaxW - fitW) / 2);
  const offY = SAFE_Y0 + 1 + Math.floor((fitMaxH - fitH) / 2);

  const colors = makeDossierScopeBg();
  const bossMask = new Uint8Array(DOSSIER_W * DOSSIER_H);
  const votes = new Float64Array(palEntries.length);

  for (let ty = 0; ty < fitH; ty++) {
    const sy0 = Math.floor((ty * keyed.height) / fitH);
    const sy1 = Math.max(sy0 + 1, Math.floor(((ty + 1) * keyed.height) / fitH));
    const stepY = Math.max(1, Math.floor((sy1 - sy0) / 8));
    for (let tx = 0; tx < fitW; tx++) {
      const sx0 = Math.floor((tx * keyed.width) / fitW);
      const sx1 = Math.max(sx0 + 1, Math.floor(((tx + 1) * keyed.width) / fitW));
      const stepX = Math.max(1, Math.floor((sx1 - sx0) / 8));
      votes.fill(0);
      let opaqueN = 0, totalN = 0;
      for (let sy = sy0; sy < sy1; sy += stepY) {
        for (let sx = sx0; sx < sx1; sx += stepX) {
          totalN++;
          const o = (sy * keyed.width + sx) * 4;
          if (keyed.data[o + 3]! < 128) continue;
          opaqueN++;
          // Lift midtones gently (+22%) so dark obsidian & hammered copper coils read crisply at 64x40 on the dark scope
          const r = Math.min(255, Math.round(keyed.data[o]! * 1.24 + 14));
          const g = Math.min(255, Math.round(keyed.data[o + 1]! * 1.22 + 12));
          const b = Math.min(255, Math.round(keyed.data[o + 2]! * 1.18 + 10));
          const lab = rgbToOklab(r, g, b);
          let bestK = 0, bestD = Infinity;
          for (let k = 0; k < palEntries.length; k++) {
            const p = palEntries[k]!.lab;
            const dL = (lab[0] - p[0]) * 1.02;
            const dA = (lab[1] - p[1]) * 1.75;
            const dB = (lab[2] - p[2]) * 1.75;
            const d = dL * dL + dA * dA + dB * dB;
            if (d < bestD) { bestD = d; bestK = k; }
          }
          const hx = palEntries[bestK]!.hex;
          const wt = hx === '#fff0a8' || hx === '#e0821c' ? 2.4 : hotAccents.has(hx) ? 1.65 : hx === '#a2adbb' ? 1.35 : 1.0;
          votes[bestK]! += wt;
        }
      }
      if (opaqueN === 0 || opaqueN / Math.max(1, totalN) < 0.28) continue;
      let bestK = 0, bestV = -1;
      for (let k = 0; k < palEntries.length; k++) {
        if (votes[k]! > bestV) { bestV = votes[k]!; bestK = k; }
      }
      const x = offX + tx, y = offY + ty;
      const idx = y * DOSSIER_W + x;
      bossMask[idx] = 1;
      colors[idx] = palEntries[bestK]!.hex;
    }
  }

  // Crisp 1px #0b0d1a silhouette outline strictly inside SAFE_X0..SAFE_X1, SAFE_Y0..SAFE_Y1
  for (let y = SAFE_Y0 + 1; y <= SAFE_Y1 - 1; y++) {
    for (let x = SAFE_X0 + 1; x <= SAFE_X1 - 1; x++) {
      if (!bossMask[y * DOSSIER_W + x]) continue;
      for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]] as const) {
        const nx = x + dx, ny = y + dy;
        if (nx < SAFE_X0 || nx > SAFE_X1 || ny < SAFE_Y0 || ny > SAFE_Y1) continue;
        if (!bossMask[ny * DOSSIER_W + nx]) colors[ny * DOSSIER_W + nx] = D_OUTLINE;
      }
    }
  }

  simplifyDossierBoss(colors, bossMask);
  const bgProt = new Uint8Array(DOSSIER_W * DOSSIER_H);
  for (let y = 0; y < DOSSIER_H; y++) {
    for (let x = 0; x < DOSSIER_W; x++) {
      if (x < SAFE_X0 || x > SAFE_X1 || y < SAFE_Y0 || y > SAFE_Y1) bgProt[y * DOSSIER_W + x] = 1;
    }
  }
  cleanDossierOrphans(colors, bgProt);
  writePng(DOSSIER_SRC_PATH, colorsToRgba(colors));
}

/** Deterministically frame committed `sources/dossier_boss_s7_magma_behemoth.png` into final 64x40 portrait. */
export function buildOuroborosDossier({ checkOnly = false, previewPath = null as string | null } = {}): void {
  if (!existsSync(DOSSIER_SRC_PATH)) {
    throw new Error(`Missing committed S7 dossier source: ${DOSSIER_SRC_PATH}`);
  }
  const srcImg = readPng(DOSSIER_SRC_PATH);
  if (srcImg.width !== DOSSIER_W || srcImg.height !== DOSSIER_H) {
    throw new Error(`S7 dossier source wrong dims ${srcImg.width}x${srcImg.height}`);
  }
  const colors = rgbaToColors(srcImg);
  const prot = new Uint8Array(DOSSIER_W * DOSSIER_H);
  const put = (x: number, y: number, col: string) => {
    const i = y * DOSSIER_W + x;
    colors[i] = col;
    prot[i] = 1;
  };
  for (let x = 0; x < DOSSIER_W; x++) { put(x, 0, D_OUTLINE); put(x, DOSSIER_H - 1, D_OUTLINE); }
  for (let y = 0; y < DOSSIER_H; y++) { put(0, y, D_OUTLINE); put(DOSSIER_W - 1, y, D_OUTLINE); }
  for (let x = 1; x < DOSSIER_W - 1; x++) { put(x, 1, D_RIM_HI); put(x, DOSSIER_H - 2, D_RIM_LO); }
  for (let y = 1; y < DOSSIER_H - 1; y++) { put(1, y, D_RIM_HI); put(DOSSIER_W - 2, y, D_RIM_LO); }
  const brackets = [
    [[3, 3], [4, 3], [5, 3], [6, 3], [3, 4], [3, 5]],
    [[DOSSIER_W - 4, 3], [DOSSIER_W - 5, 3], [DOSSIER_W - 6, 3], [DOSSIER_W - 7, 3], [DOSSIER_W - 4, 4], [DOSSIER_W - 4, 5]],
    [[3, DOSSIER_H - 4], [4, DOSSIER_H - 4], [5, DOSSIER_H - 4], [6, DOSSIER_H - 4], [3, DOSSIER_H - 5], [3, DOSSIER_H - 6]],
    [[DOSSIER_W - 4, DOSSIER_H - 4], [DOSSIER_W - 5, DOSSIER_H - 4], [DOSSIER_W - 6, DOSSIER_H - 4], [DOSSIER_W - 7, DOSSIER_H - 4], [DOSSIER_W - 4, DOSSIER_H - 5], [DOSSIER_W - 4, DOSSIER_H - 6]],
  ] as const;
  for (const pts of brackets) for (const [bx, by] of pts) put(bx, by, D_RED);
  cleanDossierOrphans(colors, prot);

  const finalImg = colorsToRgba(colors);
  const audit = auditAsset(finalImg);
  const orphans = countOrphanPixels(finalImg);
  if (audit.uniqueColors > 16) throw new Error(`S7 dossier uniqueColors=${audit.uniqueColors} > 16`);
  if (orphans > 0) throw new Error(`S7 dossier orphans=${orphans}`);
  if (audit.semiAlphaPixels > 0 || audit.forbiddenMagenta > 0) {
    throw new Error(`S7 dossier invalid pixels semi=${audit.semiAlphaPixels} mag=${audit.forbiddenMagenta}`);
  }
  const pngBuf = Buffer.from(encodePng(finalImg));
  if (checkOnly) {
    const disk = existsSync(DOSSIER_OUT_PATH) ? readFileSync(DOSSIER_OUT_PATH) : null;
    if (!disk || Buffer.compare(disk, pngBuf) !== 0) {
      throw new Error(`dossier_boss_s7_magma_behemoth.png differs from deterministic offline rebuild`);
    }
    console.log(`[CHECK OK] S7 Ouroboros dossier 64x40: colors=${audit.uniqueColors}/16, orphans=0`);
    return;
  }
  writeFileSync(DOSSIER_OUT_PATH, pngBuf);
  if (previewPath) writePng(previewPath, scaleNearest(finalImg, 6));
  console.log(`[BUILD] S7 Ouroboros dossier 64x40: colors=${audit.uniqueColors}/16, orphans=0`);
}
