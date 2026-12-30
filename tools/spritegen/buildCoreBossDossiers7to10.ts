#!/usr/bin/env node
// Deterministic builder for Core Sectors 7–10 tactical boss dossier portraits (64x40 1x).
// W3A: the boss art is the committed native-1x PixelLab portrait `assets/ui/bosses/pl_sources/<bossId>.png`, composed
// over the exact S1–S6 scope backdrop by `composePlDossierSource` (shared with build_r2_presentation.mjs: art centred in
// the safe inset x in [7..56], y in [5..34], 1px #0b0d1a outline ring, zero corner-bracket overlap). This script then
// applies the exact frame (bevel #38445a/#1a2030, crimson targeting brackets #e2483a), caps every dossier to <= 16
// unique colours, and updates assets/ui/bosses/dossiers.manifest.json with the locked canonical display labels.
// This is the only writer and verifier of the S7–S10 dossiers; the boss pack builders do not touch them. S10 gold (<= 20%)
// is enforced on the curated source by tools/artgen/pixellab_w3a_dossiers.mjs.
//
//   node tools/spritegen/buildCoreBossDossiers7to10.ts           # write the 4 dossiers + manifest entries
//   node tools/spritegen/buildCoreBossDossiers7to10.ts --check   # verify them against the committed files (read-only)
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { countOrphanPixels, hexToRgb, oklabDistSq, rgbToOklab } from '../artgen/clean.mjs';
import { isMain } from '../gfx/cli.mjs';
import { decodePng, encodePng, pngPixelsEqual } from '../gfx/png.mjs';
import {
  BOSS_DIR,
  BOSS_PL_SRC_DIR,
  DOSSIER_H as H,
  DOSSIER_W as W,
  DOSSIERS_MANIFEST_PATH,
  composePlDossierSource,
  measureFragmentation,
} from '../uiart/build_r2_presentation.mjs';

const OUTLINE = '#0b0d1a';
const SCOPE_BASE = '#11151e';
const GRID_COL = '#1a2030'; // (26, 32, 48)
const RIM_HI = '#38445a';
const RIM_LO = '#1a2030';
const TICK_COL = '#252c39';
const RETICLE_RED = '#e2483a';

// Safe inset box for every boss-art pixel: x in [7..56], y in [5..34] (zero bracket overlap); only the 1px #0b0d1a
// outline ring (a backdrop colour) may sit one pixel outside it.
const SAFE_X0 = 7;
const SAFE_X1 = 56;
const SAFE_Y0 = 5;
const SAFE_Y1 = 34;

const CANONICAL_NAMES: Readonly<Record<string, string>> = {
  boss_s7_magma_behemoth: 'S-7 OBSIDIAN OUROBOROS',
  boss_s8_storm_kraken: 'S-8 TEMPEST MAW',
  boss_s9_aegis_monolith: 'S-9 THE GATEKEEPER',
  boss_s10_crimson_sovereign: 'S-10 CRIMSON SOVEREIGN',
};

const neighbors4 = (i: number) => [
  ...(i % W ? [i - 1] : []),
  ...(i % W !== W - 1 ? [i + 1] : []),
  ...(i >= W ? [i - W] : []),
  ...(i < W * (H - 1) ? [i + W] : []),
];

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

interface DossierEntry {
  bossId: string;
  name: string;
  source: string;
  uniqueColors: number;
  semiAlphaPixels: number;
  forbiddenMagenta: number;
  orphans: number;
  tinyCompFrac: number;
  tinyPxFrac: number;
  sourceSha256: string;
  outputSha256: string;
}

function run(check: boolean): void {
  const manifestText = readFileSync(DOSSIERS_MANIFEST_PATH, 'utf8');
  const manifest = JSON.parse(manifestText) as { dossiers: DossierEntry[] };
  const drift: string[] = [];

  for (const bossId of Object.keys(CANONICAL_NAMES)) {
    const fileName = `dossier_${bossId}.png`;
    const plRel = `assets/ui/bosses/pl_sources/${bossId}.png`;
    const plBuf = readFileSync(join(BOSS_PL_SRC_DIR, `${bossId}.png`));
    const src = composePlDossierSource(decodePng(plBuf));
    const srcColors: string[] = [];
    for (let i = 0; i < W * H; i++) {
      srcColors.push(`#${[src.data[i * 4]!, src.data[i * 4 + 1]!, src.data[i * 4 + 2]!].map((v) => v.toString(16).padStart(2, '0')).join('')}`);
    }
    const outColors = applyFrame(srcColors);
    const outImg = toImage(outColors);

    const uniqueColors = new Set(outColors).size;
    const orphans = countOrphanPixels(outImg);
    const frag = measureFragmentation(outImg, { maxArea: 3 });
    if (uniqueColors > 16) throw new Error(`${fileName}: ${uniqueColors} colours > 16`);
    if (orphans !== 0) throw new Error(`${fileName}: ${orphans} orphans`);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const c = outColors[y * W + x]!;
      const frameOrScope = c === OUTLINE || c === SCOPE_BASE || c === GRID_COL || c === TICK_COL || c === RIM_HI || c === RETICLE_RED;
      const inFrameBand = x < 2 || x > W - 3 || y < 2 || y > H - 3;
      if (!frameOrScope && !inFrameBand && (x < SAFE_X0 || x > SAFE_X1 || y < SAFE_Y0 || y > SAFE_Y1)) {
        throw new Error(`${fileName}: boss pixel (${x},${y}) outside the safe inset`);
      }
    }

    // Pixels decide drift, because zlib versions encode the same pixels differently. The digest covers the file on disk.
    const path = join(BOSS_DIR, fileName);
    const outPng = encodePng(outImg);
    const diskPng = existsSync(path) ? readFileSync(path) : null;
    const pixels = diskPng ? pngPixelsEqual(diskPng, outPng) : { equal: false, reason: 'missing' };
    if (!pixels.equal) {
      if (check) drift.push(`assets/ui/bosses/${fileName}: ${pixels.reason}`);
      else writeFileSync(path, outPng);
    }

    const entry = manifest.dossiers.find((d) => d.bossId === bossId);
    if (!entry) throw new Error(`${bossId} missing from dossiers.manifest.json`);
    entry.name = CANONICAL_NAMES[bossId]!;
    entry.source = plRel;
    entry.uniqueColors = uniqueColors;
    entry.semiAlphaPixels = 0;
    entry.forbiddenMagenta = 0;
    entry.orphans = orphans;
    entry.tinyCompFrac = Number(frag.tinyCompFrac.toFixed(4));
    entry.tinyPxFrac = Number(frag.tinyPxFrac.toFixed(4));
    entry.sourceSha256 = sha256(plBuf);
    entry.outputSha256 = sha256(pixels.equal && diskPng ? diskPng : outPng);
    console.log(fileName, { uniqueColors, orphans, tinyComp: frag.tinyCompFrac.toFixed(4), name: CANONICAL_NAMES[bossId] });
  }

  const nextText = `${JSON.stringify(manifest, null, 2)}\n`;
  if (!check) {
    writeFileSync(DOSSIERS_MANIFEST_PATH, nextText);
    return;
  }
  if (nextText !== manifestText) drift.push('assets/ui/bosses/dossiers.manifest.json: fields or digests differ');
  if (drift.length) {
    console.error(`[S7-S10 dossiers] --check drift:\n  - ${drift.join('\n  - ')}`);
    process.exit(1);
  }
  console.log('[S7-S10 dossiers] verified (pixels, digests and manifest)');
}

if (isMain(import.meta.url, { flags: ['--check'] })) run(process.argv.includes('--check'));
