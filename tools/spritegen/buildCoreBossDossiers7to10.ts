#!/usr/bin/env node
// Re-render the four Track L machines at their attack poses. Unframed recon images
// and finished portraits share the same palette and the cabinet's Core reticle.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { hexToRgb, oklabDistSq, rgbToOklab } from '../artgen/clean.mjs';
import { encodePng } from '../gfx/png.mjs';
import { BOSS_DIR, BOSS_SRC_DIR, DOSSIER_H as H, DOSSIER_W as W } from '../uiart/build_r2_presentation.mjs';
import { OUTLINE_HEX, RAMPS } from './render.ts';
import { behemoth } from './units/bossS7/behemoth.ts';
import { kraken } from './units/bossS8/kraken.ts';
import { monolith } from './units/bossS9/monolith.ts';
import { sovereign } from './units/bossS10/sovereign.ts';
import { buildPack, type Machine } from './units/bossS7/pack.ts';
import { S8_RADAR } from '../../src/render/bossVisualsCore/s8StormKraken.ts';
import { S10_PIVOT } from '../../src/render/bossVisualsCore/s10CrimsonSovereign.ts';

const outline = OUTLINE_HEX;
const steel = RAMPS.steel!;
const deck = RAMPS.navy_hull!;
const red = RAMPS.livery_red!;
const gold = RAMPS.brass_bronze!;

function compose(machine: Machine) {
  const { rig, stage } = machine;
  const { items, dirSets } = buildPack(machine);
  const pixels = new Uint8Array(300 * 200 * 4);
  const put = (id: string, dx = 0, dy = 0) => {
    const item = items.find(it => it.id === id)!;
    const { frame: f, anchorX, anchorY } = item;
    for (let y = 0; y < f.h; y++) for (let x = 0; x < f.w; x++) {
      const i = (y * f.w + x) * 4;
      if (!f.rgba[i + 3]) continue;
      const p = ((100 + dy + y - anchorY) * 300 + 150 + dx + x - anchorX) * 4;
      pixels.set(f.rgba.subarray(i, i + 4), p);
    }
  };
  for (const a of rig.animatedLayers) put(a.frames[0]!, a.offsetX, a.offsetY);
  if (stage === 10) {
    put('v8b_s10_wing_l_0', -S10_PIVOT[0], S10_PIVOT[1]);
    put('v8b_s10_wing_r_0', ...S10_PIVOT);
  }
  put(rig.hullSpriteId);
  if (stage === 8) put('v8b_s8_radar_2', ...S8_RADAR);
  for (const part of rig.parts) {
    const d = dirSets.find(q => q.replaces === part.liveSpriteId);
    const dir = part.offsetY < 0 ? '08' : part.offsetX < 0 ? '09' : '07';
    put(d ? d.base + '_d' + dir : part.liveSpriteId, part.offsetX, part.offsetY);
  }
  for (const c of rig.cores) put(c.exposedSpriteId, c.offsetX, c.offsetY);
  return pixels;
}

const neighbors = (i: number) => [
  ...(i % W ? [i - 1] : []), ...(i % W !== W - 1 ? [i + 1] : []),
  ...(i >= W ? [i - W] : []), ...(i < W * (H - 1) ? [i + W] : []),
];

// Join tiny four-connected regions to the neighbouring region with the longest
// common edge. Merges only enlarge existing regions, so one sweep suffices.
function simplify(colors: string[]) {
  const visited = new Set<number>();
  for (let start = 0; start < colors.length; start++) {
    if (visited.has(start)) continue;
    const component = new Set([start]), contact = new Map<string, number>();
    for (const i of component) {
      visited.add(i);
      for (const j of neighbors(i)) {
        const c = colors[j]!;
        if (c === colors[start]) component.add(j);
        else contact.set(c, (contact.get(c) ?? 0) + 1);
      }
    }
    if (component.size > 3) continue;
    const [fill] = [...contact].sort((a, b) => b[1] - a[1])[0]!;
    for (const i of component) colors[i] = fill;
  }
}

function portrait(machine: Machine, scale: number, accents: string[]) {
  const pixels = compose(machine);
  const palette = [...steel, deck[1]!, gold[2]!, gold[4]!, ...accents].map(hex =>
    ({ hex, lab: rgbToOklab(...hexToRgb(hex)) }));
  const colors: string[] = [];
  const silhouettes = new Set<number>();
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x;
    const x0 = 150 + (x - W / 2) * scale, y0 = 100 + (y - H / 2) * scale;
    let r = 0, g = 0, b = 0, n = 0;
    // RMS area sample: preserve the glints of small fittings at dossier resolution.
    for (let j = Math.round(y0); j < Math.round(y0 + scale); j++) {
      for (let k = Math.round(x0); k < Math.round(x0 + scale); k++) {
        const p = (j * 300 + k) * 4;
        if (!pixels[p + 3]) continue;
        r += pixels[p]! ** 2; g += pixels[p + 1]! ** 2; b += pixels[p + 2]! ** 2;
        n++;
      }
    }
    if (n < scale * scale * 0.42) {
      const grid = x >= 5 && x < W - 5 && y >= 5 && y < H - 5 && ((x - 32) % 12 === 0 || (y - 20) % 10 === 0);
      colors.push(grid ? deck[1]! : deck[0]!);
      continue;
    }
    silhouettes.add(i);
    const boost = (v: number) => Math.min(255, Math.sqrt(v / n) * 1.14);
    const lab = rgbToOklab(boost(r), boost(g), boost(b));
    let best = outline, cost = Infinity;
    for (const c of palette) {
      const d = oklabDistSq(lab, c.lab, 0.95);
      if (d < cost) { best = c.hex; cost = d; }
    }
    colors.push(best);
  }
  for (const i of silhouettes) for (const j of neighbors(i)) if (!silhouettes.has(j)) colors[j] = outline;
  simplify(colors);
  return colors;
}

// At this scale a 1px deck seam is a fraction of a sample. Reinstate the silhouettes
// of the live sockets, instrument lights and stage-specific markings in connected runs.
function details(colors: string[], machine: Machine, scale: number) {
  const { stage, rig } = machine;
  const cyan = RAMPS.jets_cyan!, amber = RAMPS.core_amber!;
  const rect = (x: number, y: number, w: number, h: number, paint: string) => {
    for (let j = y; j < y + h; j++) colors.fill(paint, j * W + x, j * W + x + w);
  };
  for (const side of [-1, 1]) {
    const x = (u: number, width: number) => side < 0 ? W / 2 - u - width : W / 2 + u;
    if (stage === 7) {
      for (const y of [8, 27]) {
        for (let j = 0; j < 3; j++) rect(x(18, 4), y + j * 2, 4, 1, steel[1]!);
      }
      for (const y of [7, 10]) rect(x(3, 4), y, 4, 1, amber[4]!);
      rect(x(8, 4), 15, 4, 4, red[1]!);
      rect(x(9, 2), 15, 2, 4, amber[4]!);
    } else if (stage === 8) {
      rect(x(15, 6), 6, 6, 19, deck[1]!);
      rect(x(20, 1), 7, 1, 16, gold[3]!);
      for (const y of [8, 14, 20]) rect(x(17, 1), y, 1, 4, steel[3]!);
      rect(x(4, 2), 12, 2, 5, cyan[2]!);
      rect(29, 11, 6, 2, deck[1]!);
      rect(29, 13, 6, 1, cyan[3]!);
    } else if (stage === 9) {
      rect(x(6, 7), 7, 7, 5, steel[1]!);
      rect(x(6, 7), 8, 7, 1, gold[3]!);
      rect(x(6, 7), 10, 7, 1, gold[3]!);
      rect(x(6, 7), 29, 7, 4, steel[1]!);
      rect(x(7, 5), 30, 5, 1, steel[2]!);
      rect(x(13, 7), 22, 7, 4, steel[0]!);
      rect(x(13, 7), 22, 7, 1, gold[4]!);
      rect(x(13, 7), 25, 7, 1, gold[3]!);
      rect(x(0, 6), 19, 6, 2, side < 0 ? amber[3]! : cyan[2]!);
    } else {
      rect(x(9, 3), 7, 3, 4, cyan[2]!);
      rect(x(8, 5), 10, 5, 2, red[1]!);
      for (let j = 0; j < 4; j++) rect(x(13 + j * 2, 4), 19 - j, 4, 2, red[2]!);
      rect(x(3, 2), 10, 2, 5, gold[3]!);
      rect(x(0, 2), 7, 2, 8, red[1]!);
      rect(x(0, 1), 8, 1, 5, gold[4]!);
      for (let j = 0; j < 3; j++) rect(x(j, 2), 29 - j, 2, 3, red[2]!);
    }
  }
  for (const p of rig.parts) {
    if (!p.aimsAtPlayer) continue;
    const x = Math.round(32 + p.offsetX / scale), y = Math.round(20 + p.offsetY / scale);
    rect(x - 2, y - 2, 4, 5, steel[0]!);
    rect(x - 1, y + 1, 2, 4, stage === 10 ? gold[2]! : steel[2]!);
    rect(x - 2, y - 2, 4, 3, stage === 10 ? gold[4]! : steel[4]!);
  }
  for (const c of rig.cores) {
    const x = Math.round(32 + c.offsetX / scale), y = Math.round(20 + c.offsetY / scale);
    const cool = stage === 8 || c.armorGroup === 1;
    const r = stage === 9 ? 3 : 4;
    rect(x - r + 1, y - r, 2 * r - 2, 2 * r, outline);
    rect(x - r, y - r + 1, 2 * r, 2 * r - 2, outline);
    rect(x - r + 1, y - r + 1, 2 * r - 2, 2 * r - 2, cool ? cyan[1]! : amber[2]!);
    rect(x - r + 2, y - r + 2, 2 * r - 4, 2 * r - 4, cool ? cyan[3]! : amber[4]!);
  }
  simplify(colors);
}

function frame(colors: string[]) {
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x, u = Math.min(x, W - 1 - x), v = Math.min(y, H - 1 - y);
    if (!u || !v) colors[i] = outline;
    else if (u === 1 || v === 1) colors[i] = x === 1 || (y === 1 && x !== W - 2) ? steel[1]! : steel[0]!;
    else if ((u === 3 && v <= 5 && v >= 3) || (v === 3 && u <= 6 && u >= 3)) colors[i] = red[3]!;
  }
  simplify(colors);
}

function save(dir: string, name: string, colors: string[]) {
  const data = new Uint8Array(colors.flatMap(c => [...hexToRgb(c), 255]));
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, name), encodePng({ width: W, height: H, data }));
}

function build(machine: Machine, scale: number, accents: string[]) {
  const name = 'dossier_' + machine.rig.bossId + '.png';
  const colors = portrait(machine, scale, accents);
  details(colors, machine, scale);
  save(BOSS_SRC_DIR, name, colors);
  frame(colors);
  save(BOSS_DIR, name, colors);
  console.log(name, new Set(colors).size, 'colors');
}

build(behemoth(), 4.35, [...RAMPS.crane_oxide!, RAMPS.core_amber![4]!]);
build(kraken(), 4.45, [deck[2]!, deck[3]!, ...RAMPS.jets_cyan!]);
build(monolith(), 4.35, [...RAMPS.livery_ochre!, RAMPS.jets_cyan![2]!]);
build(sovereign(), 4.8, [...red, ...RAMPS.aegis_obsidian!]);
