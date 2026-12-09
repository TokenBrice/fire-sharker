#!/usr/bin/env node
// Fire Sharker — Deterministic Track L + Nano Banana 3 Boss Sheet Patcher & Verifier.
//
// Reads a committed boss pack (`assets/sprites/<pack>/sheet.png` + `manifest.json`) and
// cleaned 1x NB3 overlays under `assets/sprites/<pack>/nb3_sources/`:
//   - `<hullSpriteId>.png` (exact w x h, strict units.json palette, 0 orphans, 0 magenta)
//   - `<scarSpriteId>.png` (optional dmg_1/2/3 transparent scar overlays, exact w x h)
// Blits them deterministically into the exact manifest rectangles of `sheet.png` (leaving every
// turret, track, wake, wreck, and coordinate untouched), updates `manifest.json` `imageSha256`,
// and verifies strict art-bible invariants.
//
// Usage:
//   node tools/artgen/bosses/apply_nb3_boss.mjs <packName> [--check]
//   node tools/artgen/bosses/apply_nb3_boss.mjs --all [--check]

import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { decodePng, encodePng, readPng } from '../../gfx/png.mjs';
import { auditAsset, REPO_ROOT } from '../nb3.mjs';

const UNITS = JSON.parse(readFileSync(join(REPO_ROOT, 'assets/palettes/units.json'), 'utf8'));
const ALLOWED_HEX = new Set([UNITS.shared.outline.toLowerCase()]);
for (const v of Object.values(UNITS)) {
  if (Array.isArray(v)) for (const c of v) ALLOWED_HEX.add(c.toLowerCase());
}

function sha256(buf) {
  return createHash('sha256').update(buf).digest('hex');
}

export function applyNb3BossPack(packName, { checkOnly = false } = {}) {
  const packDir = resolve(REPO_ROOT, 'assets/sprites', packName);
  const srcDir = join(packDir, 'nb3_sources');
  const manifestPath = join(packDir, 'manifest.json');
  if (!existsSync(manifestPath)) throw new Error(`Missing manifest: ${manifestPath}`);
  if (!existsSync(srcDir)) {
    throw new Error(`Missing nb3_sources dir: ${srcDir}`);
  }

  const manifestRaw = readFileSync(manifestPath, 'utf8');
  const manifest = JSON.parse(manifestRaw);
  const sheetPath = join(packDir, manifest.image);
  const origSheetBuf = readFileSync(sheetPath);
  const sheet = decodePng(origSheetBuf);
  const byId = new Map(manifest.sprites.map((s) => [s.id, s]));

  const srcFiles = readdirSync(srcDir).filter((f) => f.endsWith('.png')).sort();
  if (srcFiles.length === 0) throw new Error(`No .png overlays in ${srcDir}`);

  const nextData = sheet.data.slice();
  const applied = [];

  for (const file of srcFiles) {
    const id = file.replace(/\.png$/, '');
    const entry = byId.get(id);
    if (!entry) {
      throw new Error(`${packName}: nb3_sources/${file} has no matching sprite id '${id}' in manifest.json`);
    }
    const overlay = readPng(join(srcDir, file));
    if (overlay.width !== entry.w || overlay.height !== entry.h) {
      throw new Error(
        `${packName}/${id}: size mismatch (${overlay.width}x${overlay.height} vs manifest ${entry.w}x${entry.h})`,
      );
    }
    const st = auditAsset(overlay);
    if (st.semiAlphaPixels > 0) {
      throw new Error(`${packName}/${id}: ${st.semiAlphaPixels} semi-alpha pixels (binary alpha only)`);
    }
    if (st.forbiddenMagenta > 0) {
      throw new Error(`${packName}/${id}: ${st.forbiddenMagenta} forbidden magenta pixels`);
    }
    const strays = st.colors.filter((c) => !ALLOWED_HEX.has(c.toLowerCase()));
    if (strays.length > 0) {
      throw new Error(`${packName}/${id}: colours outside units.json: ${strays.join(', ')}`);
    }
    const isScar = entry.tags?.includes('scar');
    if (!isScar && st.orphans > 0) {
      throw new Error(`${packName}/${id}: ${st.orphans} orphan pixels (must be 0 on structure sprites)`);
    }

    // Blit exact rectangle into sheet
    for (let y = 0; y < entry.h; y++) {
      const sOff = y * entry.w * 4;
      const dOff = ((entry.y + y) * sheet.width + entry.x) * 4;
      nextData.set(overlay.data.subarray(sOff, sOff + entry.w * 4), dOff);
    }
    applied.push({ id, uniqueColors: st.uniqueColors, opaquePixels: st.opaquePixels });
  }

  const nextSheetBuf = encodePng({ width: sheet.width, height: sheet.height, data: nextData });
  const nextSha = sha256(nextSheetBuf);

  if (checkOnly) {
    const curSha = sha256(origSheetBuf);
    if (curSha !== nextSha) {
      throw new Error(`${packName}: sheet.png does not match deterministic NB3 rebuild (${curSha} vs ${nextSha})`);
    }
    if (manifest.imageSha256 !== nextSha) {
      throw new Error(`${packName}: manifest.json imageSha256 mismatch (${manifest.imageSha256} vs ${nextSha})`);
    }
    return { packName, sha256: nextSha, manifestSha256: sha256(Buffer.from(manifestRaw, 'utf8')), applied };
  }

  writeFileSync(sheetPath, nextSheetBuf);
  manifest.imageSha256 = nextSha;
  // Preserve 1-space JSON indent used by Fire Sharker boss manifests
  const indent = manifestRaw.match(/\n( +)"version"/)?.[1]?.length ?? 1;
  const nextManifestText = `${JSON.stringify(manifest, null, indent)}\n`;
  writeFileSync(manifestPath, nextManifestText, 'utf8');
  return {
    packName,
    sha256: nextSha,
    manifestSha256: sha256(Buffer.from(nextManifestText, 'utf8')),
    applied,
  };
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(new URL(import.meta.url).pathname)) {
  const args = process.argv.slice(2);
  const checkOnly = args.includes('--check');
  const all = args.includes('--all');
  const packs = all
    ? readdirSync(resolve(REPO_ROOT, 'assets/sprites'))
        .filter((d) => existsSync(resolve(REPO_ROOT, 'assets/sprites', d, 'nb3_sources')))
        .sort()
    : args.filter((a) => !a.startsWith('--'));

  if (packs.length === 0) {
    console.error('Usage: node tools/artgen/bosses/apply_nb3_boss.mjs <packName|--all> [--check]');
    process.exit(1);
  }
  for (const p of packs) {
    const res = applyNb3BossPack(p, { checkOnly });
    console.log(
      `${checkOnly ? '[OK]' : '[APPLIED]'} ${res.packName}: ${res.applied.length} overlay(s) | image=${res.sha256} | manifest=${res.manifestSha256}`,
    );
  }
}
