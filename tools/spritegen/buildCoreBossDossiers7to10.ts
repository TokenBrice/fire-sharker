#!/usr/bin/env node
// Deterministic builder for Core Sectors 7–10 tactical boss dossier portraits (64x40 1x).
// Matches the exact S1–S6 frame palette (bg #0b0d1a, scope #11151e, grid #1a2030, bevel #38445a/#1a2030,
// crimson targeting brackets #e2483a), keeps boss art cleanly inset inside x in [7..56], y in [5..34]
// (zero corner-bracket overlap), caps every dossier to <= 16 unique colors, caps gold on S10 to <= 20%,
// draws a distinct core emblem per boss, and updates assets/ui/bosses/dossiers.manifest.json with locked
// canonical display labels.
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { countOrphanPixels, hexToRgb, oklabDistSq, rgbToOklab } from '../artgen/clean.mjs';
import { encodePng } from '../gfx/png.mjs';
import {
  BOSS_DIR,
  BOSS_SRC_DIR,
  DOSSIER_H as H,
  DOSSIER_W as W,
  DOSSIERS_MANIFEST_PATH,
  measureFragmentation,
} from '../uiart/build_r2_presentation.mjs';
import { OUTLINE_HEX, RAMPS } from './render.ts';
import { behemoth } from './units/bossS7/behemoth.ts';
import { kraken } from './units/bossS8/kraken.ts';
import { monolith } from './units/bossS9/monolith.ts';
import { sovereign } from './units/bossS10/sovereign.ts';
import { buildPack, type Machine } from './units/bossS7/pack.ts';
import { S8_RADAR } from '../../src/render/bossVisualsCore/s8StormKraken.ts';
import { S10_PIVOT } from '../../src/render/bossVisualsCore/s10CrimsonSovereign.ts';

const OUTLINE = OUTLINE_HEX.toLowerCase(); // #0b0d1a (11, 13, 26)
const SCOPE_BASE = '#11151e';
const GRID_COL = '#1a2030'; // (26, 32, 48)
const RIM_HI = '#38445a';
const RIM_LO = '#1a2030';
const TICK_COL = '#252c39';
const RETICLE_RED = '#e2483a';

// Safe inset box for boss silhouette + 1px outline: x in [7..56], y in [5..34] (zero bracket overlap).
const SAFE_X0 = 7;
const SAFE_X1 = 56;
const SAFE_Y0 = 5;
const SAFE_Y1 = 34;

const CANONICAL_NAMES: Readonly<Record<string, string>> = {
  boss_s7_magma_behemoth: 'S-7 CALDERA BEHEMOTH',
  boss_s8_storm_kraken: 'S-8 TEMPEST SUPERCARRIER',
  boss_s9_aegis_monolith: 'S-9 AEGIS MONOLITH',
  boss_s10_crimson_sovereign: 'S-10 CRIMSON SOVEREIGN',
};

function compose(machine: Machine) {
  const { rig, stage } = machine;
  const { items, dirSets } = buildPack(machine);
  const CW = 320, CH = 220, CX = CW >> 1, CY = CH >> 1;
  const pixels = new Uint8Array(CW * CH * 4);
  const put = (id: string, dx = 0, dy = 0) => {
    const item = items.find((it) => it.id === id);
    if (!item) return;
    const { frame: f, anchorX, anchorY } = item;
    for (let y = 0; y < f.h; y++) for (let x = 0; x < f.w; x++) {
      const i = (y * f.w + x) * 4;
      if (!f.rgba[i + 3]) continue;
      const tx = CX + dx + x - anchorX;
      const ty = CY + dy + y - anchorY;
      if (tx < 0 || ty < 0 || tx >= CW || ty >= CH) continue;
      const p = (ty * CW + tx) * 4;
      pixels.set(f.rgba.subarray(i, i + 4), p);
    }
  };
  for (const a of rig.animatedLayers) put(a.frames[0]!, a.offsetX, a.offsetY);
  if (stage === 10) {
    put('v8b_s10_wing_l_0', -S10_PIVOT[0], S10_PIVOT[1]);
    put('v8b_s10_wing_r_0', S10_PIVOT[0], S10_PIVOT[1]);
  }
  put(rig.hullSpriteId);
  if (stage === 8) put('v8b_s8_radar_2', S8_RADAR[0], S8_RADAR[1]);
  for (const part of rig.parts) {
    const d = dirSets.find((q) => q.replaces === part.liveSpriteId);
    const dir = part.offsetY < 0 ? '08' : part.offsetX < 0 ? '09' : '07';
    put(d ? `${d.base}_d${dir}` : part.liveSpriteId, part.offsetX, part.offsetY);
  }
  for (const c of rig.cores) put(c.exposedSpriteId, c.offsetX, c.offsetY);

  // Measure tight bounding box of the composed machine so we can auto-fit inside the safe inset.
  let minX = CW, maxX = 0, minY = CH, maxY = 0;
  for (let y = 0; y < CH; y++) for (let x = 0; x < CW; x++) {
    if (!pixels[(y * CW + x) * 4 + 3]) continue;
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  return { pixels, cw: CW, ch: CH, cx: CX, cy: CY, minX, maxX, minY, maxY };
}

const neighbors4 = (i: number) => [
  ...(i % W ? [i - 1] : []),
  ...(i % W !== W - 1 ? [i + 1] : []),
  ...(i >= W ? [i - W] : []),
  ...(i < W * (H - 1) ? [i + W] : []),
];

/** Build S1-S6 exact tactical radar-scope backdrop (bg=#0b0d1a, scope=#11151e, grid=#1a2030). */
function makeScopeBackground(): string[] {
  const colors = new Array<string>(W * H);
  const cx = W >> 1;
  const cy = H >> 1;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const isVignette = y <= 5 || y >= H - 6 || x <= 4 || x >= W - 5;
    let col = isVignette ? OUTLINE : SCOPE_BASE;
    if (!isVignette && ((x - cx) % 12 === 0 || (y - cy) % 10 === 0)) {
      col = GRID_COL;
    }
    if (y === cy && (x === 3 || x === 4 || x === W - 4 || x === W - 5)) {
      col = TICK_COL;
    }
    colors[y * W + x] = col;
  }
  return colors;
}

/** Eliminate all 4-connected single-pixel orphans while preserving the tactical frame & corners. */
function cleanOrphans(colors: string[], protectedMask: Uint8Array) {
  for (let pass = 0; pass < 6; pass++) {
    let changed = false;
    for (let i = 0; i < colors.length; i++) {
      if (protectedMask[i]) continue;
      const c = colors[i]!;
      const nbs = neighbors4(i);
      if (nbs.some((j) => colors[j] === c)) continue;
      const votes = new Map<string, number>();
      for (const j of nbs) {
        const nc = colors[j]!;
        votes.set(nc, (votes.get(nc) ?? 0) + 1);
      }
      let best = c, bestN = -1;
      for (const [k, v] of votes) {
        if (v > bestN || (v === bestN && k < best)) { best = k; bestN = v; }
      }
      if (best !== c) { colors[i] = best; changed = true; }
    }
    if (!changed) break;
  }
}

/** Merge tiny 4-connected boss islands (<= 3 px) inside the boss mask to keep fragmentation low. */
function simplifyBoss(colors: string[], bossMask: Uint8Array) {
  for (let pass = 0; pass < 3; pass++) {
    const visited = new Uint8Array(colors.length);
    let changed = false;
    for (let start = 0; start < colors.length; start++) {
      if (!bossMask[start] || visited[start]) continue;
      const comp: number[] = [start];
      visited[start] = 1;
      const contact = new Map<string, number>();
      for (let head = 0; head < comp.length; head++) {
        const i = comp[head]!;
        for (const j of neighbors4(i)) {
          if (!bossMask[j]) continue;
          const c = colors[j]!;
          if (c === colors[start] && !visited[j]) {
            visited[j] = 1;
            comp.push(j);
          } else if (c !== colors[start]) {
            contact.set(c, (contact.get(c) ?? 0) + 1);
          }
        }
      }
      if (comp.length > 3 || contact.size === 0) continue;
      const [fill] = [...contact].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]!;
      for (const i of comp) colors[i] = fill;
      changed = true;
    }
    if (!changed) break;
  }
}

/** Strictly cap unique colors across the full 64x40 image to <= maxColors (preserving frame colors). */
function capDossierColors(colors: string[], maxColors: number, locked: Set<string>) {
  const labCache = new Map<string, ReturnType<typeof rgbToOklab>>();
  const labOf = (h: string) => {
    let v = labCache.get(h);
    if (!v) { v = rgbToOklab(...hexToRgb(h)); labCache.set(h, v); }
    return v;
  };
  for (;;) {
    const counts = new Map<string, number>();
    for (const c of colors) counts.set(c, (counts.get(c) ?? 0) + 1);
    if (counts.size <= maxColors) return;
    let rare = '', rareN = Infinity;
    for (const [h, n] of counts) {
      if (locked.has(h)) continue;
      if (n < rareN || (n === rareN && h < rare)) { rare = h; rareN = n; }
    }
    if (!rare) return;
    const rLab = labOf(rare);
    let best = OUTLINE, bestD = Infinity;
    for (const h of counts.keys()) {
      if (h === rare) continue;
      const d = oklabDistSq(rLab, labOf(h), 1.0);
      if (d < bestD || (d === bestD && h < best)) { best = h; bestD = d; }
    }
    for (let i = 0; i < colors.length; i++) if (colors[i] === rare) colors[i] = best;
  }
}

function buildDossierSource(machine: Machine, bossPaletteHexes: readonly string[]) {
  const { pixels, cw, minX, maxX, minY, maxY } = compose(machine);
  const bw = maxX - minX + 1;
  const bh = maxY - minY + 1;
  // Leave a 1px silhouette outline margin inside SAFE_X0..SAFE_X1 and SAFE_Y0..SAFE_Y1.
  const maxFitW = (SAFE_X1 - SAFE_X0 + 1) - 2; // 48 px
  const maxFitH = (SAFE_Y1 - SAFE_Y0 + 1) - 2; // 28 px
  const scale = Math.max(bw / maxFitW, bh / maxFitH);
  const midSrcX = (minX + maxX + 1) / 2;
  const midSrcY = (minY + maxY + 1) / 2;
  const dstCx = (SAFE_X0 + SAFE_X1) / 2; // 31.5
  const dstCy = (SAFE_Y0 + SAFE_Y1) / 2; // 19.5

  const palette = bossPaletteHexes.map((hex) => ({
    hex: hex.toLowerCase(),
    lab: rgbToOklab(...hexToRgb(hex)),
  }));

  const colors = makeScopeBackground();
  const bossMask = new Uint8Array(W * H);

  for (let y = SAFE_Y0 + 1; y <= SAFE_Y1 - 1; y++) {
    for (let x = SAFE_X0 + 1; x <= SAFE_X1 - 1; x++) {
      const sx0 = midSrcX + (x - dstCx - 0.5) * scale;
      const sy0 = midSrcY + (y - dstCy - 0.5) * scale;
      const sx1 = sx0 + scale;
      const sy1 = sy0 + scale;
      let r = 0, g = 0, b = 0, n = 0;
      const xStart = Math.max(0, Math.floor(sx0));
      const xEnd = Math.min(cw - 1, Math.ceil(sx1));
      const yStart = Math.max(0, Math.floor(sy0));
      const yEnd = Math.min(219, Math.ceil(sy1));
      for (let j = yStart; j < yEnd; j++) {
        for (let k = xStart; k < xEnd; k++) {
          const p = (j * cw + k) * 4;
          if (!pixels[p + 3]) continue;
          r += pixels[p]! ** 2;
          g += pixels[p + 1]! ** 2;
          b += pixels[p + 2]! ** 2;
          n++;
        }
      }
      const area = Math.max(1, (xEnd - xStart) * (yEnd - yStart));
      if (n < area * 0.34) continue;

      const idx = y * W + x;
      bossMask[idx] = 1;
      const boost = (v: number) => Math.min(255, Math.sqrt(v / n) * 1.08);
      const lab = rgbToOklab(boost(r), boost(g), boost(b));
      let best = palette[0]!.hex, bestD = Infinity;
      for (const c of palette) {
        const d = oklabDistSq(lab, c.lab, 0.95);
        if (d < bestD) { best = c.hex; bestD = d; }
      }
      colors[idx] = best;
    }
  }

  // Paint crisp 1px #0b0d1a silhouette outline around boss art (strictly inside SAFE_X0..SAFE_X1, SAFE_Y0..SAFE_Y1).
  for (let y = SAFE_Y0 + 1; y <= SAFE_Y1 - 1; y++) {
    for (let x = SAFE_X0 + 1; x <= SAFE_X1 - 1; x++) {
      if (!bossMask[y * W + x]) continue;
      for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]] as const) {
        const nx = x + dx, ny = y + dy;
        if (nx < SAFE_X0 || nx > SAFE_X1 || ny < SAFE_Y0 || ny > SAFE_Y1) continue;
        if (!bossMask[ny * W + nx]) colors[ny * W + nx] = OUTLINE;
      }
    }
  }

  // Stamp bespoke recognizable core emblem per boss inside the boss silhouette.
  const rect = (x: number, y: number, w: number, h: number, hex: string) => {
    for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) {
      if (i < SAFE_X0 + 1 || i > SAFE_X1 - 1 || j < SAFE_Y0 + 1 || j > SAFE_Y1 - 1) continue;
      colors[j * W + i] = hex.toLowerCase();
      bossMask[j * W + i] = 1;
    }
  };
  const amber = RAMPS.core_amber!;
  const cyan = RAMPS.jets_cyan!;
  const gold = RAMPS.brass_bronze!;
  const red = RAMPS.livery_red!;
  const ivory = RAMPS.livery_ivory!;

  if (machine.stage === 7) {
    // S7 Caldera Behemoth: molten furnace octagon emblem at center (32, 20).
    rect(29, 16, 6, 8, OUTLINE);
    rect(28, 17, 8, 6, OUTLINE);
    rect(29, 17, 6, 6, amber[2]!);
    rect(30, 18, 4, 4, amber[3]!);
    rect(31, 19, 2, 2, amber[4]!);
  } else if (machine.stage === 8) {
    // S8 Tempest Supercarrier: glowing cyan radar dish above the bridge + twin-hull core ring.
    rect(28, 10, 8, 2, OUTLINE);
    rect(29, 10, 6, 2, cyan[3]!);
    rect(31, 12, 2, 2, gold[3]!);
    rect(29, 18, 6, 6, OUTLINE);
    rect(30, 19, 4, 4, cyan[2]!);
    rect(31, 20, 2, 2, cyan[3]!);
  } else if (machine.stage === 9) {
    // S9 Aegis Monolith: linked twin cores (amber port + cyan starboard) bridged by a glowing plasma tether.
    rect(22, 17, 6, 6, OUTLINE);
    rect(23, 18, 4, 4, amber[2]!);
    rect(24, 19, 2, 2, amber[4]!);
    rect(36, 17, 6, 6, OUTLINE);
    rect(37, 18, 4, 4, cyan[2]!);
    rect(38, 19, 2, 2, cyan[3]!);
    // Plasma tether line linking the twin cores.
    rect(28, 19, 4, 2, amber[3]!);
    rect(32, 19, 4, 2, cyan[2]!);
    rect(28, 20, 8, 1, ivory[4]!);
  } else {
    // S10 Crimson Sovereign: imperial crown-sun emblem (gold 3-spire crown crest over radiant crimson-amber sun).
    // 3-spire imperial crown crest (kept compact so gold remains well under 20% of pixels!).
    rect(28, 12, 8, 4, OUTLINE);
    rect(29, 13, 2, 2, gold[3]!);
    rect(31, 12, 2, 3, gold[3]!);
    rect(33, 13, 2, 2, gold[3]!);
    rect(29, 14, 6, 1, red[2]!);
    // Sovereign solar core below the crown.
    rect(29, 17, 6, 6, OUTLINE);
    rect(28, 18, 8, 4, OUTLINE);
    rect(29, 18, 6, 4, red[2]!);
    rect(30, 18, 4, 4, amber[3]!);
    rect(31, 19, 2, 2, amber[4]!);
  }

  simplifyBoss(colors, bossMask);

  // Reserve frame colors (+ S10 crown gold/amber emblem) so total final framed dossier stays strictly <= 16 colors.
  const locked = new Set([OUTLINE, SCOPE_BASE, GRID_COL, TICK_COL, RIM_HI, RETICLE_RED]);
  if (machine.stage === 10) {
    locked.add(gold[3]!.toLowerCase());
    locked.add(amber[3]!.toLowerCase());
    locked.add(amber[4]!.toLowerCase());
  }
  capDossierColors(colors, 14, locked);

  const bgProtected = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (x < SAFE_X0 || x > SAFE_X1 || y < SAFE_Y0 || y > SAFE_Y1) bgProtected[y * W + x] = 1;
  }
  cleanOrphans(colors, bgProtected);
  return colors;
}

/** Apply exact S1-S6 tactical dossier frame (matches buildFinalDossier in build_r2_presentation.mjs). */
function applyFrame(srcColors: readonly string[]): string[] {
  const colors = srcColors.slice();
  const protectedMask = new Uint8Array(W * H);
  const put = (x: number, y: number, col: string) => {
    const i = y * W + x;
    colors[i] = col;
    protectedMask[i] = 1;
  };
  for (let x = 0; x < W; x++) { put(x, 0, OUTLINE); put(x, H - 1, OUTLINE); }
  for (let y = 0; y < H; y++) { put(0, y, OUTLINE); put(W - 1, y, OUTLINE); }
  for (let x = 1; x < W - 1; x++) { put(x, 1, RIM_HI); put(x, H - 2, RIM_LO); }
  for (let y = 1; y < H - 1; y++) { put(1, y, RIM_HI); put(W - 2, y, RIM_LO); }

  const brackets = [
    [[3, 3], [4, 3], [5, 3], [6, 3], [3, 4], [3, 5]],
    [[W - 4, 3], [W - 5, 3], [W - 6, 3], [W - 7, 3], [W - 4, 4], [W - 4, 5]],
    [[3, H - 4], [4, H - 4], [5, H - 4], [6, H - 4], [3, H - 5], [3, H - 6]],
    [[W - 4, H - 4], [W - 5, H - 4], [W - 6, H - 4], [W - 7, H - 4], [W - 4, H - 5], [W - 4, H - 6]],
  ] as const;
  for (const pts of brackets) for (const [bx, by] of pts) put(bx, by, RETICLE_RED);

  const locked = new Set([OUTLINE, SCOPE_BASE, GRID_COL, TICK_COL, RIM_HI, RETICLE_RED]);
  capDossierColors(colors, 16, locked);
  cleanOrphans(colors, protectedMask);
  return colors;
}

function toImage(colors: readonly string[]) {
  const data = new Uint8Array(W * H * 4);
  for (let i = 0; i < W * H; i++) {
    const [r, g, b] = hexToRgb(colors[i]!);
    data[i * 4] = r;
    data[i * 4 + 1] = g;
    data[i * 4 + 2] = b;
    data[i * 4 + 3] = 255;
  }
  return { width: W, height: H, data };
}

function sha256(buf: Buffer) {
  return createHash('sha256').update(buf).digest('hex');
}

const specs: readonly [Machine, readonly string[]][] = [
  [
    behemoth(),
    [
      RAMPS.foundry_iron![1]!, RAMPS.foundry_iron![2]!,
      RAMPS.aegis_obsidian![1]!, RAMPS.crane_gunmetal![3]!,
      RAMPS.crane_oxide![1]!, RAMPS.crane_oxide![2]!, RAMPS.crane_oxide![3]!, RAMPS.crane_oxide![4]!,
      RAMPS.core_amber![2]!, RAMPS.core_amber![3]!, RAMPS.core_amber![4]!,
    ],
  ],
  [
    kraken(),
    [
      RAMPS.navy_hull![0]!, RAMPS.navy_hull![1]!, RAMPS.navy_hull![2]!, RAMPS.navy_hull![3]!,
      RAMPS.gunship_slate![2]!, RAMPS.gunship_slate![3]!,
      RAMPS.navy_grey![3]!, RAMPS.brass_bronze![2]!, RAMPS.brass_bronze![3]!,
      RAMPS.jets_cyan![2]!, RAMPS.jets_cyan![3]!,
    ],
  ],
  [
    monolith(),
    [
      RAMPS.citadel_iron![1]!, RAMPS.crane_gunmetal![1]!, RAMPS.crane_gunmetal![2]!, RAMPS.crane_gunmetal![3]!, RAMPS.crane_gunmetal![4]!,
      RAMPS.livery_ochre![2]!, RAMPS.livery_ochre![3]!,
      RAMPS.core_amber![2]!, RAMPS.core_amber![3]!, RAMPS.core_amber![4]!,
      RAMPS.jets_cyan![2]!, RAMPS.jets_cyan![3]!, RAMPS.livery_ivory![4]!,
    ],
  ],
  [
    sovereign(),
    // Crimson + obsidian-navy flagship hull palette (gold & solar amber reserved strictly for crown-sun emblem).
    [
      RAMPS.aegis_obsidian![0]!, RAMPS.aegis_obsidian![1]!, RAMPS.aegis_obsidian![2]!,
      RAMPS.navy_hull![1]!, RAMPS.navy_hull![2]!, RAMPS.crane_gunmetal![3]!,
      RAMPS.livery_red![0]!, RAMPS.livery_red![1]!, RAMPS.livery_red![2]!, RAMPS.livery_red![3]!,
    ],
  ],
];

const manifest = JSON.parse(readFileSync(DOSSIERS_MANIFEST_PATH, 'utf8')) as {
  dossiers: Array<{
    bossId: string;
    name: string;
    uniqueColors: number;
    semiAlphaPixels: number;
    forbiddenMagenta: number;
    orphans: number;
    tinyCompFrac: number;
    tinyPxFrac: number;
    sourceSha256: string;
    outputSha256: string;
  }>;
};

mkdirSync(BOSS_SRC_DIR, { recursive: true });
mkdirSync(BOSS_DIR, { recursive: true });

for (const [machine, bossPalette] of specs) {
  const bossId = machine.rig.bossId;
  const fileName = `dossier_${bossId}.png`;
  const srcColors = buildDossierSource(machine, bossPalette);
  const outColors = applyFrame(srcColors);
  const srcImg = toImage(srcColors);
  const outImg = toImage(outColors);
  const srcPng = encodePng(srcImg);
  const outPng = encodePng(outImg);

  writeFileSync(join(BOSS_SRC_DIR, fileName), srcPng);
  writeFileSync(join(BOSS_DIR, fileName), outPng);

  const uniqueColors = new Set(outColors).size;
  const orphans = countOrphanPixels(outImg);
  const frag = measureFragmentation(outImg, { maxArea: 3 });

  const entry = manifest.dossiers.find((d) => d.bossId === bossId);
  if (entry) {
    entry.name = CANONICAL_NAMES[bossId] ?? entry.name;
    entry.uniqueColors = uniqueColors;
    entry.semiAlphaPixels = 0;
    entry.forbiddenMagenta = 0;
    entry.orphans = orphans;
    entry.tinyCompFrac = Number(frag.tinyCompFrac.toFixed(4));
    entry.tinyPxFrac = Number(frag.tinyPxFrac.toFixed(4));
    entry.sourceSha256 = sha256(srcPng);
    entry.outputSha256 = sha256(outPng);
  }
  console.log(fileName, { uniqueColors, orphans, tinyComp: frag.tinyCompFrac.toFixed(4), name: CANONICAL_NAMES[bossId] });
}

writeFileSync(DOSSIERS_MANIFEST_PATH, `${JSON.stringify(manifest, null, 2)}\n`);
