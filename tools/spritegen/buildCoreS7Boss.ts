#!/usr/bin/env node
// Rebuild assets/sprites/core-s7-boss with Node's TypeScript stripping.
// Packs the Nano Banana 3 Obsidian Ouroboros articulated drill-wyrm plates + runtime-referenced
// volcanic FX sprites (pruning all dead legacy Behemoth hull/turrets/kilns/treads/dirSets).
//
// Usage:
//   node tools/spritegen/buildCoreS7Boss.ts --ingest   # raw NB3 -> nb3_sources/ -> sheet.png + manifest.json
//   node tools/spritegen/buildCoreS7Boss.ts            # deterministic offline rebuild from nb3_sources/
//   node tools/spritegen/buildCoreS7Boss.ts --check    # verify byte-identical offline rebuild
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { auditAsset } from '../artgen/nb3.mjs';
import { readPng, scaleNearest, writePng } from '../gfx/png.mjs';
import { packSheet, type BuildItem } from './buildCoreS1Boss.ts';
import type { Frame } from './render.ts';
import { blank, hash, setPx } from './units/bossS6/lib.ts';
import {
  colorGlow,
  debris,
  finish,
  fire,
  glow,
  lamp,
  scorch,
  smoke,
  soot,
  spark,
} from './units/bossS7/damage.ts';
import { heat } from './units/bossS7/metalwork.ts';
import {
  buildOuroborosDossier,
  ingestOuroborosDossierSource,
  ingestOuroborosSources,
  OUROBOROS_NB3_DIR,
} from './units/bossS7/ouroboros.ts';

const ROOT = resolve(import.meta.dirname, '../..');
const DIR = resolve(ROOT, 'assets/sprites/core-s7-boss');

const UNITS = JSON.parse(readFileSync(resolve(ROOT, 'assets/palettes/units.json'), 'utf8')) as Record<string, unknown>;
const ALLOWED_UNITS_HEX = new Set<string>([(UNITS.shared as { outline: string }).outline.toLowerCase()]);
for (const v of Object.values(UNITS)) {
  if (Array.isArray(v)) for (const c of v as string[]) ALLOWED_UNITS_HEX.add(c.toLowerCase());
}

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
  return toFrame(eliminateOrphansStrict({ width: w, height: h, data: finish(f).rgba }, 32));
}

/** Load and audit all 72 committed 1x NB3 Obsidian Ouroboros plates against `assets/palettes/units.json`. */
function loadOuroborosPackItems(): {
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
      if (!ALLOWED_UNITS_HEX.has(c.toLowerCase())) {
        throw new Error(`${file}: color ${c} outside assets/palettes/units.json`);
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

  push('v8b_s7_wyrm_head_closed', loadSource('wyrm_head_closed.png', 76, 84, 16), ['wyrm_head'], { silhouette: true });
  push('v8b_s7_wyrm_head_maw', loadSource('wyrm_head_maw.png', 76, 84, 16), ['wyrm_head'], { silhouette: true });
  for (const tier of [1, 2, 3] as const) {
    push(`v8b_s7_wyrm_head_dmg_${tier}`, loadSource(`wyrm_head_dmg_${tier}.png`, 76, 84, 16), ['scar'], { silhouette: false });
  }
  push('v8b_s7_wyrm_head_wreck', loadSource('wyrm_head_wreck.png', 76, 84, 16), ['hulk'], { silhouette: true });

  for (const seg of [
    { base: 'seg_armor', tags: ['segment', 'direction'] },
    { base: 'seg_vent_warn', tags: ['segment', 'direction'] },
    { base: 'seg_vent_open', tags: ['segment', 'direction'] },
    { base: 'seg_wreck', tags: ['hulk', 'piece', 'direction'] },
  ] as const) {
    dirSets.push({ base: `v8b_s7_${seg.base}`, count: 16, replaces: `v8b_s7_${seg.base}` });
    for (let d = 0; d < 16; d++) {
      const f = loadSource(`${seg.base}_d${pad2(d)}.png`, 48, 44, 16);
      push(`v8b_s7_${seg.base}_d${pad2(d)}`, f, [...seg.tags], {
        silhouette: true,
        extra: { dir: d, dirs: 16 },
      });
    }
  }

  push('v8b_s7_tail_stinger', loadSource('tail_stinger.png', 38, 56, 16), ['tail'], { silhouette: true });
  push('v8b_s7_tail_stinger_wreck', loadSource('tail_stinger_wreck.png', 38, 56, 16), ['hulk', 'piece'], { silhouette: true });

  for (const k of [4, 5] as const) {
    const f0 = finish(fire(k, false));
    push(`v8b_s7_fire_${k}`, toFrame(eliminateOrphansStrict({ width: f0.w, height: f0.h, data: f0.rgba }, 32)), ['fx'], { silhouette: false, ax: 6, ay: 15 });
  }
  for (let k = 0; k < 4; k++) {
    push(`v8b_s7_lava_breach_${k}`, lavaBreachVfx(k), ['fx'], { silhouette: false, ax: 24, ay: 24 });
  }

  return { items, dirSets };
}

/** 3-frame pulsing magma-crack fissure overlay used by subterranean drill-wyrm trail spots. */
function magmaFissure(k: number): Frame {
  const w = 148, h = 124, ax = w >> 1, ay = h >> 1;
  const f = blank(w, h);
  const branches: readonly (readonly (readonly [number, number])[])[] = [
    [[-64, -18], [-48, -10], [-30, -18], [-16, -6], [-6, -24], [6, -42]],
    [[64, -12], [48, -2], [32, 10], [18, 22], [8, 42], [-2, 54]],
    [[-56, 26], [-38, 18], [-22, 28], [-10, 44]],
  ];
  for (let b = 0; b < branches.length; b++) {
    const pts = branches[b]!;
    for (let i = 0; i + 1 < pts.length; i++) {
      const [x0, y0] = pts[i]!, [x1, y1] = pts[i + 1]!;
      const steps = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0)) * 2;
      for (let s = 0; s <= steps; s++) {
        const x = Math.round(ax + x0 + ((x1 - x0) * s) / steps);
        const y = Math.round(ay + y0 + ((y1 - y0) * s) / steps);
        const hot = ((s + k * 4 + b * 3) % 9) < 5;
        setPx(f, x, y, heat, hot ? 4 : 3);
        setPx(f, x + 1, y, heat, hot ? 3 : 2);
        if (k === 1 || hot) setPx(f, x, y + 1, 'crane_oxide', 3);
      }
    }
  }
  return f;
}

/** Build only the FX sprites actively referenced at runtime by `src/render/bossVisualsCore/s7MagmaBehemoth.ts`. */
function buildRuntimeFxItems(): BuildItem[] {
  const items: BuildItem[] = [];
  const add = (name: string, f: Frame, anchorX = f.w >> 1, anchorY = f.h >> 1) => {
    items.push({
      id: `v8b_s7_${name}`,
      frame: finish(f),
      anchorX,
      anchorY,
      layer: 'L2_GroundUnits',
      tags: ['boss', 'boss_s7', 'fx'],
      silhouette: false,
    });
  };

  add('heat', glow(false, 15));
  add('glow_red', colorGlow('livery_red', 6));
  add('glow_amber', colorGlow('core_amber', 8));

  for (let k = 0; k < 4; k++) {
    add(`fire_${k}`, fire(k, false), 6, 15);
    add(`blaze_${k}`, fire(k, true), 9, 25);
  }
  for (let k = 0; k < 6; k++) {
    add(`smoke_${k}`, smoke(k));
    add(`soot_${k}`, soot(k, false));
    add(`bigsoot_${k}`, soot(k, true));
    add(`ash_${k}`, smoke(k, 'foundry_iron', k < 2 ? 4 : 3, 20));
  }
  for (let v = 0; v < 2; v++) add(`scorch_${v}`, scorch(v));
  for (let v = 0; v < 4; v++) add(`debris_${v}`, debris(v, 'crane_oxide', 'foundry_iron'));
  for (let k = 0; k < 3; k++) add(`spark_${k}`, spark(k, 'marking_yellow'));
  for (let k = 0; k < 3; k++) add(`fissure_${k}`, magmaFissure(k));

  const ember = blank(3, 5);
  for (let y = 0; y < 5; y++) setPx(ember, 1, y, heat, y < 3 ? 3 : 4);
  add('ember', ember);

  add('lamp_off', lamp('crane_gunmetal', false), 1, 1);
  add('lamp_red_on', lamp('livery_red', true), 1, 1);
  add('lamp_amber_on', lamp('core_amber', true), 1, 1);

  return items;
}

export const buildItems = () => {
  const ouro = loadOuroborosPackItems();
  const fxItems = buildRuntimeFxItems();
  return {
    items: [...ouro.items, ...fxItems],
    dirSets: [...ouro.dirSets],
  };
};

function runCli() {
  const args = process.argv.slice(2);
  if (args.includes('--ingest')) {
    ingestOuroborosSources();
    ingestOuroborosDossierSource();
  }
  const checkOnly = args.includes('--check');
  const pvIdx = args.indexOf('--preview');
  const previewPath = pvIdx >= 0 ? resolve(args[pvIdx + 1]!) : null;
  const dossierPvIdx = args.indexOf('--dossier-preview');
  const dossierPreviewPath = dossierPvIdx >= 0 ? resolve(args[dossierPvIdx + 1]!) : null;

  const { items, dirSets } = buildItems();
  const { png, placed } = packSheet(items, 1024);
  const imgSha = createHash('sha256').update(png).digest('hex');
  const manifest = {
    version: 1,
    generator: 'tools/spritegen v2 (boss_s7_magma_behemoth / Obsidian Ouroboros NB3)',
    image: 'sheet.png',
    imageSha256: imgSha,
    dirSets,
    sprites: placed.map(({ it, x, y }) => ({
      id: it.id, x, y, w: it.frame.w, h: it.frame.h, anchorX: it.anchorX, anchorY: it.anchorY,
      layer: it.layer, pixelScale: 1, silhouette: it.silhouette, tags: it.tags, ...it.extra,
    })),
  };
  const manBuf = Buffer.from(`${JSON.stringify(manifest, null, 1)}\n`, 'utf8');
  const manSha = createHash('sha256').update(manBuf).digest('hex');

  const maxY = Math.max(...placed.map((p) => p.y + p.it.frame.h));
  if (maxY > 1024) {
    throw new Error(`core-s7-boss sheet height ${maxY} > 1024 cap!`);
  }

  const sheetPath = resolve(DIR, 'sheet.png');
  const manPath = resolve(DIR, 'manifest.json');

  if (checkOnly) {
    const diskPng = existsSync(sheetPath) ? readFileSync(sheetPath) : null;
    const diskMan = existsSync(manPath) ? readFileSync(manPath) : null;
    if (!diskPng || Buffer.compare(diskPng, png) !== 0) {
      throw new Error(`core-s7-boss/sheet.png differs from deterministic offline rebuild`);
    }
    if (!diskMan || Buffer.compare(diskMan, manBuf) !== 0) {
      throw new Error(`core-s7-boss/manifest.json differs from deterministic offline rebuild`);
    }
    console.log(`[CHECK OK] core-s7-boss: ${items.length} sprites, 1024x${maxY}, sheet=${imgSha}, manifest=${manSha}`);
    if (args.includes('--dossier')) buildOuroborosDossier({ checkOnly: true });
    return;
  }

  mkdirSync(DIR, { recursive: true });
  writeFileSync(sheetPath, png);
  writeFileSync(manPath, manBuf);
  if (previewPath) {
    writePng(previewPath, scaleNearest(readPng(sheetPath), 2));
  }
  console.log(`boss_s7_magma_behemoth (Obsidian Ouroboros) ${items.length} sprites 1024x${maxY} sheet=${imgSha} manifest=${manSha}`);
  if (args.includes('--ingest') || args.includes('--dossier') || dossierPreviewPath) {
    buildOuroborosDossier({ checkOnly: false, previewPath: dossierPreviewPath });
  }
}

if (import.meta.url === `file://${process.argv[1]}`) runCli();
