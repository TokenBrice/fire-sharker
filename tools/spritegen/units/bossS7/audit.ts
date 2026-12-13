// Run from the worktree root after building Core 7–10 and their dossiers.
// Load the real Vite mapping and palette transforms without mounting a game or listening on a port.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createServer } from 'vite';
import { decodePng } from '../../../gfx/png.mjs';
import { measureFragmentation, UNITS_HEXES } from '../../../uiart/build_r2_presentation.mjs';
import { countOrphanPixels, rgbToHex } from '../../../artgen/clean.mjs';
import type { BossOverlaySprite, BossVisualSpec } from '../../../../src/render/bossVisuals.ts';
import { BOSS_S7_VISUAL_SPEC } from '../../../../src/render/bossVisualsCore/s7MagmaBehemoth.ts';
import { BOSS_S8_VISUAL_SPEC } from '../../../../src/render/bossVisualsCore/s8StormKraken.ts';
import { BOSS_S9_VISUAL_SPEC } from '../../../../src/render/bossVisualsCore/s9AegisMonolith.ts';
import { BOSS_S10_VISUAL_SPEC, S10_PIVOT } from '../../../../src/render/bossVisualsCore/s10CrimsonSovereign.ts';

const server = await createServer({ server: { middlewareMode: true, hmr: false, watch: null }, optimizeDeps: { noDiscovery: true } });
const { createHybridSpriteAtlas, sliceManifestSprites } = await server.ssrLoadModule('/src/render/sprites/atlas.ts');
const { resolveV8Mapping } = await server.ssrLoadModule('/src/render/sprites/v8Packs.ts');
const { RENDER_LAYERS, COLOR_BLIND_MATRICES, applyColorMatrix, isInForbiddenBulletBand } = await server.ssrLoadModule('/src/render/palette.ts');
const { HIGH_CONTRAST_MATRIX } = await server.ssrLoadModule('/src/render/filters.ts');
await server.close();
const matrices = [null, ...Object.values(COLOR_BLIND_MATRICES), HIGH_CONTRAST_MATRIX];
const checked = new Set<string>();
const sha = (path: string) => createHash('sha256').update(readFileSync(path)).digest('hex');

function color(r: number, g: number, b: number) {
  const hex = rgbToHex(r, g, b);
  if (!checked.has(hex)) {
    assert(UNITS_HEXES.includes(hex), hex);
    for (const m of matrices) assert(!isInForbiddenBulletBand(...(m ? applyColorMatrix(m, r, g, b, 255) : [r, g, b])), hex);
    checked.add(hex);
  }
  return hex;
}

type Entry = { id: string; x: number; y: number; w: number; h: number; anchorX: number; anchorY: number;
  pixelScale: number; layer: string; tags: string[]; silhouette: boolean };

function audit(stage: number, rig: BossVisualSpec) {
  const dir = `assets/sprites/core-s${stage}-boss/`;
  const m = JSON.parse(readFileSync(dir + 'manifest.json', 'utf8'));
  const sheet = decodePng(readFileSync(dir + m.image));
  const { width, height, data } = sheet;
  assert.equal(m.version, 1);
  assert.equal(sha(dir + m.image), m.imageSha256);
  assert(width <= 1024 && height <= 1024);
  const occupied = new Uint8Array(width * height);
  const entries: Entry[] = m.sprites;
  const byId = new Map(entries.map(e => [e.id, e]));
  const mapping = resolveV8Mapping([m], () => false);
  const atlas = createHybridSpriteAtlas(new Map());
  atlas.mountSectorPack(rig.sectorId, sliceManifestSprites(m, data, width), { pageW: 1024, pageH: 1024 });
  atlas.setAliases(mapping.aliases);
  const vram = atlas.sectorVramBytes;
  assert(vram <= 24 * 1024 ** 2);
  for (const p of rig.parts) assert(atlas.has(p.liveSpriteId) && atlas.silhouette(p.liveSpriteId), p.liveSpriteId);
  for (const c of rig.cores) assert(atlas.silhouette(c.exposedSpriteId));
  for (const e of entries) if (e.silhouette) assert(atlas.silhouette(e.id), e.id);
  atlas.destroy();
  const machine = new Set<string>();
  assert.equal(entries.length, byId.size);
  const measures = entries.map(e => {
    const { w, h, x, y, id, tags } = e;
    assert(id.startsWith(`v8b_s${stage}_`) && e.pixelScale === 1 && RENDER_LAYERS.includes(e.layer), id);
    assert(Number.isInteger(e.anchorX) && Number.isInteger(e.anchorY), id);
    assert(x >= 0 && y >= 0 && x + w <= width && y + h <= height, id);
    const index = (i: number, j: number) => ((j + y) * width + i + x) * 4;
    const on = (i: number, j: number) => i >= 0 && i < w && j >= 0 && j < h && data[index(i, j) + 3];
    const colors = new Set<string>(), values: number[] = [];
    let edge = 0, dark = 0, lit = 0, shadow = 0, nl = 0, ns = 0, min = 1;
    let left = w, right = 0, top = h, bottom = 0;
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      const p = index(i, j);
      assert.equal(occupied[p >> 2]!++, 0, id);
      if (!on(i, j)) continue;
      assert.equal(data[p + 3]!, 255, id);
      const hex = color(data[p]!, data[p + 1]!, data[p + 2]!);
      colors.add(hex);
      if (!tags.includes('fx') && !tags.includes('hulk')) machine.add(hex);
      let same = false;
      for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) {
        if ((!a && !b) || !on(i + a, j + b)) continue;
        const q = index(i + a, j + b);
        if (data[p]! === data[q]! && data[p + 1]! === data[q + 1]! && data[p + 2]! === data[q + 2]!) same = true;
      }
      assert(same, `${id} orphan ${i},${j}`);
      left = Math.min(i, left); right = Math.max(i, right); top = Math.min(j, top); bottom = Math.max(j, bottom);
      const v = Math.max(data[p]!, data[p + 1]!, data[p + 2]!) / 255;
      values.push(v);
      if (hex !== '#0b0d1a') min = Math.min(v, min);
      const a = !on(i - 1, j) || !on(i, j - 1), b = !on(i + 1, j) || !on(i, j + 1);
      if (a || b) { edge++; if (v < 0.3) dark++; }
      if (a && !b) { lit += v; nl++; }
      if (b && !a) { shadow += v; ns++; }
    }
    assert(values.length, id);
    values.sort((a, b) => a - b);
    const span = values.at(-1)! - min, median = values[values.length >> 1]!;
    const delta = lit / Math.max(nl, 1) - shadow / Math.max(ns, 1);
    const frac = dark / edge;
    const big = tags.some(t => ['hull', 'hulk', 'scar'].includes(t));
    assert(colors.size <= (big ? 24 : 16), id);
    return { id, tags, frac, delta, median, span, colors: colors.size, w: right - left + 1, h: bottom - top + 1, right: right - e.anchorX };
  });
  const hull = measures.find(d => d.id === rig.hullSpriteId)!;
  const guns = measures.filter(d => d.tags.includes('turret'));
  const main = [hull, ...guns];
  const structure = measures.filter(d => !d.tags.some(t => ['fx', 'scar', 'shadow', 'secondary'].includes(t)));
  const e = byId.get(hull.id)!;
  for (const p of [...rig.parts, ...rig.cores]) {
    assert(data[((e.y + e.anchorY + p.offsetY) * width + e.x + e.anchorX + p.offsetX) * 4 + 3]);
  }
  for (const p of rig.parts) {
    assert(byId.has(p.wreckedSpriteId));
    if (!p.aimsAtPlayer) { assert(byId.has(p.liveSpriteId)); continue; }
    const set = mapping.dirSets.get(p.liveSpriteId);
    assert.equal(set.count, 16);
    assert.equal(mapping.aliases.get(p.liveSpriteId), set.base + '_d08');
    for (let i = 0; i < 16; i++) {
      const frame = byId.get(set.base + '_d' + String(i).padStart(2, '0'))!;
      assert(frame.silhouette);
      assert.deepEqual([frame.anchorX, frame.anchorY, frame.w, frame.h], [34, 36, 68, 68]);
    }
  }
  for (const c of rig.cores) {
    for (const id of [c.lockedSpriteId, c.baySpriteId, c.exposedSpriteId, c.shutter!.leftSpriteId, c.shutter!.rightSpriteId]) assert(byId.has(id));
    assert.equal(byId.get(c.shutter!.leftSpriteId)!.w - 2, c.shutter!.pocketHalfWPx);
  }
  for (const a of rig.animatedLayers) for (const id of a.frames) assert(byId.has(id));
  for (const a of rig.scarLayers) for (const id of a.tierSprites) assert(byId.has(id));
  assert(byId.has(rig.splitHulkSpriteId));
  const out: BossOverlaySprite[] = [], seen = new Set<string>();
  for (let tick = 0; tick < 960; tick++) {
    const phaseIndex = Math.min(2, Math.floor(tick / 260)), wreckAge = Math.max(-1, tick - 800);
    const partAlive = (id: string) => wreckAge < 0 && (id.endsWith('core_l') ? tick < 570 : tick < 640);
    out.length = 0;
    rig.overlay!({ time: tick + 0.5, tick, phaseIndex, entryTicksLeft: Math.max(0, 120 - tick), x: 135,
      scarTier: Math.min(3, tick >> 7), wreckAge, partAlive, partShutterOpen: () => tick % 60 < 30,
      partInfo: () => ({ dx: 61, dy: 14, hpFrac: 0.5 }) }, out);
    for (const o of out) {
      assert(byId.has(o.id) && Number.isFinite(o.x + o.y) && o.alpha >= 0 && o.alpha <= 1, o.id);
      if (o.layer === 'shadow') assert(byId.get(o.id)!.silhouette);
      seen.add(o.id);
    }
    if (stage === 9) assert.equal(out.some(o => o.id.includes('_arc_')), tick < 570);
  }
  for (const d of measures) if (d.tags.includes('fx') || d.tags.includes('wing')) assert(seen.has(d.id), d.id);
  const spans = stage === 10 ? [0, 1, 2, 3].map(k => 2 * (S10_PIVOT[0] + measures.find(d => d.id === 'v8b_s10_wing_r_' + k)!.right)) : [];
  if (stage === 10) {
    assert(spans[0]! >= 240 && spans[0]! <= 256 && spans[3]! < spans[0]! - 16);
  }
  const minReach = Math.min(...guns.map(d => Math.max(d.w, d.h)));
  const edge = main.map(d => d.frac);
  console.log(stage, { width, height, vram, sprites: entries.length, guns: guns.length, bbox: [hull.w, hull.h], spans,
    maxColors: Math.max(...measures.map(d => d.colors)), machine: machine.size, edge: [Math.min(...edge), Math.max(...edge)],
    hullDelta: hull.delta, minDelta: Math.min(...structure.map(d => d.delta)), minReach, median: hull.median,
    minGun: Math.min(...guns.map(d => d.median)), minSpan: Math.min(...main.map(d => d.span)), overlays: seen.size });
  for (const d of structure) {
    const key = main.includes(d);
    if (d.frac < (key ? 0.45 : 0.3) || d.frac > (key ? 0.75 : 0.9) || d.delta <= 0.05 || (key && d.span < 0.55)) {
      console.error('contrast', d.id, d.frac, d.delta, d.span);
      process.exitCode = 1;
    }
  }
  if (machine.size > 32 || minReach < 30 || hull.median > 0.42 || guns.some(d => d.median - hull.median <= 0.15)) process.exitCode = 1;
  for (const subdir of ['sources/', '']) {
    const path = 'assets/ui/bosses/' + subdir + 'dossier_' + rig.bossId + '.png';
    const img = decodePng(readFileSync(path));
    assert(img.width === 64 && img.height === 40 && countOrphanPixels(img) === 0);
    const colors = new Set<string>();
    for (let i = 0; i < img.data.length; i += 4) {
      assert.equal(img.data[i + 3]!, 255);
      colors.add(color(img.data[i]!, img.data[i + 1]!, img.data[i + 2]!));
    }
    const { tinyCompFrac, tinyPxFrac } = measureFragmentation(img);
    assert(colors.size <= 24 && tinyCompFrac <= 0.35 && tinyPxFrac <= 0.08);
    console.log(path, colors.size, tinyCompFrac, tinyPxFrac, sha(path));
  }
}

[BOSS_S7_VISUAL_SPEC, BOSS_S8_VISUAL_SPEC, BOSS_S9_VISUAL_SPEC, BOSS_S10_VISUAL_SPEC].forEach((rig, i) => audit(i + 7, rig));
console.log(matrices.length, 'vision paths,', checked.size, 'unique colours');
