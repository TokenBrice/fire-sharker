#!/usr/bin/env node
// tools/spritegen/buildS2Boss.ts — Classic Stage 2 boss pack (`boss_c2_gantry`, v0.8 r1b): Track L harbour crane-fortress
// plus its code-painted boss-only FX frames. Writes assets/sprites/s2-boss/{sheet.png,manifest.json}.
//   node tools/spritegen/buildS2Boss.ts
// Deterministic: no randomness beyond a fixed integer hash.

import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { encodePng } from '../gfx/png.mjs';
import { render, RAMPS, type Frame } from './render.ts';
import {
  BOOM_SPEC, CASEMATE_SPEC, CORE_SPEC, CRAWLER_SPEC, HOOK_SPEC, HULL_SPEC, RADAR_SPEC, SHUTTER_SPEC, TRACK_SPEC,
  TROLLEY_SPEC, TURRET_SPEC, TURRET_WRECK_SPEC, WRECK_SPEC, TRACK_X,
  boomMesh, casemateMesh, coreMesh, crawlerMesh, hookMesh, hullDecals, hullMesh, radarMesh, rampAt, setPx, shutterMesh,
  trackMesh, trolleyMesh, turretMesh, turretWreckMesh, wreckMesh,
} from './units/bossC2Crane.ts';
import { DAMAGE_SPOTS, paintDamage } from './units/bossC2CraneFx.ts';
import * as FX from './units/bossC2CraneFx.ts';
import { isMain } from '../gfx/cli.mjs';

const MAIN = isMain(import.meta.url, {});

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
export const OUT_DIR = resolve(ROOT, 'assets/sprites/s2-boss');
const GENERATOR = 'tools/spritegen v1 (s2-boss, r1b crane-fortress)';

export interface BuildItem {
  readonly id: string;
  readonly frame: Frame;
  readonly anchorX: number;
  readonly anchorY: number;
  readonly layer: string;
  readonly silhouette: boolean;
  readonly tags: string[];
  readonly replaces?: string;
  readonly extra?: Record<string, unknown>;
}

const pad = (n: number) => String(n).padStart(2, '0');
const L2 = 'L2_GroundUnits';

export function buildItems(): { items: BuildItem[]; dirSets: { base: string; count: 9; replaces: string }[] } {
  const items: BuildItem[] = [];
  const push = (id: string, frame: Frame, ax: number, ay: number, tags: string[], o: Partial<BuildItem> = {}) =>
    items.push({ id, frame, anchorX: ax, anchorY: ay, layer: L2, silhouette: true, tags: ['boss', 'boss_c2', ...tags], ...o });

  // Hull + three cumulative damage overlays (only the pixels that change), same frame and anchor as the hull.
  const hull = render(hullMesh(), HULL_SPEC, hullDecals());
  push('v8b_c2_hull', hull, HULL_SPEC.ax, HULL_SPEC.ay, ['hull'], { replaces: 'boss_c2_hull' });
  for (const tier of [1, 2, 3] as const) {
    const dmg = paintDamage(hull, tier, HULL_SPEC.ax, HULL_SPEC.ay);
    push(`v8b_c2_dmg_${tier}`, dmg, HULL_SPEC.ax, HULL_SPEC.ay, ['scar'], { replaces: `boss_c2_hull_scar_${tier}`, silhouette: false });
  }

  // Crawler bogies, 4 frames per side (rendered per side: the light stays top-left).
  for (const [side, s] of [['l', -1], ['r', 1]] as const) {
    for (let f = 0; f < 4; f++) {
      const frame = render(trackMesh(s, -f).map((t) => ({ ...t, p: t.p.map((p) => [p[0] - s * TRACK_X, p[1], p[2]]) as typeof t.p })), TRACK_SPEC);
      push(`v8b_c2_track_${side}_${f}`, frame, TRACK_SPEC.ax, TRACK_SPEC.ay, ['treads'], {
        silhouette: f === 0,
        ...(side === 'l' && f < 2 ? { replaces: `boss_c2_treads_${f}` } : {}),
      });
    }
  }

  // Boom states (own layer: it buckles), trolley, hook, radar.
  for (const st of ['intact', 'damaged', 'buckled'] as const) push(`v8b_c2_boom_${st}`, render(boomMesh(st), BOOM_SPEC), BOOM_SPEC.ax, BOOM_SPEC.ay, ['boom']);
  push('v8b_c2_trolley', render(trolleyMesh(), TROLLEY_SPEC), TROLLEY_SPEC.ax, TROLLEY_SPEC.ay, ['trolley']);
  push('v8b_c2_hook', render(hookMesh(), HOOK_SPEC), HOOK_SPEC.ax, HOOK_SPEC.ay, ['hook']);
  for (let f = 0; f < 8; f++) push(`v8b_c2_radar_${f}`, render(radarMesh(f, 8), RADAR_SPEC), RADAR_SPEC.ax, RADAR_SPEC.ay, ['radar'], { silhouette: f === 0 });

  // Shoulder main guns: one 9-direction set shared by both sockets (d00 west, d04 south, d08 east).
  for (let d = 0; d < 9; d++) {
    const rot = ((d - 4) * Math.PI) / 8; // d04 = 0 (south), d00 west, d08 east
    push(`v8b_c2_turret_d${pad(d)}`, render(turretMesh(-rot), TURRET_SPEC), TURRET_SPEC.ax, TURRET_SPEC.ay, ['turret', 'direction'], {
      extra: { dir: d, dirs: 9, arcDeg: 180 },
    });
  }
  push('v8b_c2_casemate_l', render(casemateMesh(-1), CASEMATE_SPEC), CASEMATE_SPEC.ax, CASEMATE_SPEC.ay, ['hardpoint'], { replaces: 'boss_c2_tread_armor_l' });
  push('v8b_c2_casemate_r', render(casemateMesh(1), CASEMATE_SPEC), CASEMATE_SPEC.ax, CASEMATE_SPEC.ay, ['hardpoint'], { replaces: 'boss_c2_tread_armor_r' });
  push('v8b_c2_crawler', render(crawlerMesh(0), CRAWLER_SPEC), CRAWLER_SPEC.ax, CRAWLER_SPEC.ay, ['crawler'], { replaces: 'boss_c2_crawler' });
  push('v8b_c2_turret_wreck_0', render(turretWreckMesh(0), TURRET_WRECK_SPEC), TURRET_WRECK_SPEC.ax, TURRET_WRECK_SPEC.ay, ['wreck'], { replaces: 'boss_c2_turret_wreck', silhouette: false });
  push('v8b_c2_turret_wreck_1', render(turretWreckMesh(1), TURRET_WRECK_SPEC), TURRET_WRECK_SPEC.ax, TURRET_WRECK_SPEC.ay, ['wreck'], { replaces: 'boss_c2_turret_wreck_1', silhouette: false });

  // Core states and shutter leaves.
  push('v8b_c2_core_locked', render(coreMesh('locked'), CORE_SPEC), CORE_SPEC.ax, CORE_SPEC.ay, ['core'], { replaces: 'boss_c2_core_locked' });
  push('v8b_c2_core_bay', render(coreMesh('bay'), CORE_SPEC), CORE_SPEC.ax, CORE_SPEC.ay, ['core'], { replaces: 'boss_c2_core_bay' });
  push('v8b_c2_core_exposed', render(coreMesh('exposed'), CORE_SPEC), CORE_SPEC.ax, CORE_SPEC.ay, ['core'], { replaces: 'boss_c2_core_exposed' });
  push('v8b_c2_shutter_l', render(shutterMesh(-1), SHUTTER_SPEC), SHUTTER_SPEC.ax, SHUTTER_SPEC.ay, ['shutter'], { replaces: 'boss_c2_shutter_left', silhouette: false });
  push('v8b_c2_shutter_r', render(shutterMesh(1), SHUTTER_SPEC), SHUTTER_SPEC.ax, SHUTTER_SPEC.ay, ['shutter'], { replaces: 'boss_c2_shutter_right', silhouette: false });

  // Collapsed-crane wreck (revealed as the split hulk).
  const wreck = render(wreckMesh(), WRECK_SPEC);
  const burnt = paintDamage(wreck, 3, WRECK_SPEC.ax, WRECK_SPEC.ay);
  for (let i = 0; i < wreck.w * wreck.h; i++) if (burnt.rgba[i * 4 + 3]) wreck.rgba.set(burnt.rgba.subarray(i * 4, i * 4 + 4), i * 4);
  FX.charWreckCentre(wreck, WRECK_SPEC.ax, WRECK_SPEC.ay); // f5: the centre slab burnt out and cratered
  cleanOrphans(wreck);
  push('v8b_c2_wreck', wreck, WRECK_SPEC.ax, WRECK_SPEC.ay, ['hulk'], { replaces: 'boss_c2_hulk_split' });

  // Boss-only FX frames (code-painted).
  for (const [id, f, ax, ay] of FX.fxFrames()) push(id, f, ax, ay, ['fx'], { silhouette: false });

  void DAMAGE_SPOTS; void rampAt; void setPx; void RAMPS;
  return {
    items,
    dirSets: [
      { base: 'v8b_c2_turret', count: 9, replaces: 'boss_c2_turret_l' },
      { base: 'v8b_c2_turret', count: 9, replaces: 'boss_c2_turret_r' },
    ],
  };
}

/** Replace each pixel that shares its colour with none of its 8 neighbours by its most common neighbour colour. */
function cleanOrphans(f: Frame): void {
  for (let pass = 0; pass < 3; pass++) {
    let changed = 0;
    for (let y = 0; y < f.h; y++) for (let x = 0; x < f.w; x++) {
      const i = (y * f.w + x) * 4;
      if (!f.rgba[i + 3]) continue;
      const me = (f.rgba[i]! << 16) | (f.rgba[i + 1]! << 8) | f.rgba[i + 2]!;
      const counts = new Map<number, number>();
      let same = false;
      for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) {
        if (!ox && !oy) continue;
        const nx = x + ox, ny = y + oy;
        if (nx < 0 || ny < 0 || nx >= f.w || ny >= f.h) continue;
        const j = (ny * f.w + nx) * 4;
        if (!f.rgba[j + 3]) continue;
        const c = (f.rgba[j]! << 16) | (f.rgba[j + 1]! << 8) | f.rgba[j + 2]!;
        if (c === me) same = true;
        counts.set(c, (counts.get(c) ?? 0) + 1);
      }
      if (same || !counts.size) continue;
      let best = -1, bestN = 0;
      for (const [c, n] of counts) if (n > bestN) { best = c; bestN = n; }
      f.rgba[i] = (best >> 16) & 255; f.rgba[i + 1] = (best >> 8) & 255; f.rgba[i + 2] = best & 255;
      changed++;
    }
    if (!changed) break;
  }
}

export function packSheet(items: readonly BuildItem[], sheetW = 1024): { png: Uint8Array; placed: { it: BuildItem; x: number; y: number }[] } {
  // Shelf-pack tallest first for a tighter sheet (deterministic: stable sort by height, then input order).
  const order = items.map((it, i) => ({ it, i })).sort((a, b) => b.it.frame.h - a.it.frame.h || a.i - b.i);
  const GAP = 1;
  let x = 0, y = 0, rowH = 0;
  const placedSorted = order.map(({ it }) => {
    if (x + it.frame.w > sheetW) { x = 0; y += rowH + GAP; rowH = 0; }
    const p = { it, x, y };
    x += it.frame.w + GAP;
    rowH = Math.max(rowH, it.frame.h);
    return p;
  });
  const H = y + rowH;
  const data = new Uint8Array(sheetW * H * 4);
  for (const { it, x: ox, y: oy } of placedSorted) {
    for (let r = 0; r < it.frame.h; r++) data.set(it.frame.rgba.subarray(r * it.frame.w * 4, (r + 1) * it.frame.w * 4), ((oy + r) * sheetW + ox) * 4);
  }
  const byItem = new Map(placedSorted.map((p) => [p.it, p]));
  return { png: encodePng({ width: sheetW, height: H, data }), placed: items.map((it) => byItem.get(it)!) };
}

if (MAIN) {
  const { items, dirSets } = buildItems();
  const { png, placed } = packSheet(items);
  const manifest = {
    version: 1,
    generator: GENERATOR,
    image: 'sheet.png',
    imageSha256: createHash('sha256').update(png).digest('hex'),
    dirSets,
    sprites: placed.map(({ it, x, y }) => ({
      id: it.id, x, y, w: it.frame.w, h: it.frame.h, anchorX: it.anchorX, anchorY: it.anchorY, layer: it.layer, pixelScale: 1,
      silhouette: it.silhouette, tags: it.tags, ...(it.replaces ? { replaces: it.replaces } : {}), ...(it.extra ?? {}),
    })),
  };
  mkdirSync(OUT_DIR, { recursive: true });
  writeFileSync(resolve(OUT_DIR, 'sheet.png'), png);
  writeFileSync(resolve(OUT_DIR, 'manifest.json'), `${JSON.stringify(manifest, null, 1)}\n`);
  console.log(`${items.length} sprites -> ${OUT_DIR}/sheet.png`);
}
