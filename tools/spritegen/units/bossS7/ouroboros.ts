// Core Sector 7 Boss — OBSIDIAN OUROBOROS (Articulated Caldera Drill-Wyrm, Nano Banana 3).
//
// Processes raw high-res NB3 plates from gitignored `agents/graphics-review/nb3-raw/core-s7/boss/`
// into committed 1x palette-locked PNGs under `assets/sprites/core-s7-boss/nb3_sources/`, which
// `tools/spritegen/buildCoreS7Boss.ts` loads offline.
//
// Strict art-bible guarantees:
//   - Locked strictly to the 16-color S7 volcanic subset of `assets/palettes/units.json`
//     (already shared with legacy S7 machine ramps so combined pack stays <= 30 machine colors!).
//   - Zero semi-alpha, zero forbidden magenta, zero 4-connected & 8-connected orphans.
//   - 16-dir pre-lit vertebra segment sets (`d00..d15`, NW 45-deg sunlight preserved at all headings).
//   - Surgical NB3 diff-scar overlays (`wyrm_head_dmg_1..3`) with cumulative growth.

import { existsSync, mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { writePng } from '../../../gfx/png.mjs';
import { buildPaletteEntries } from '../../../artgen/clean.mjs';
import {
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

const pad2 = (n: number) => String(n).padStart(2, '0');

interface RgbaImg {
  width: number;
  height: number;
  data: Uint8Array;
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
