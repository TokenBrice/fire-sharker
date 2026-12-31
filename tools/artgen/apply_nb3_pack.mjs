#!/usr/bin/env node
// Fire Sharker — Round 2 Deterministic Unit Sprite Pack Patcher (`assets/sprites/<pack>/nb3_sources/`).
//
// Blits committed 1x palette-locked Nano Banana 3 unit/plane/pickup overlays from
// `assets/sprites/<pack>/nb3_sources/<spriteId>.png` into `sheet.png` and refreshes `manifest.json`
// (`imageSha256` only — never changes rects, anchors, layers, tags, or dirSets).
//
// Supports optional `nb3_sources/config.json`:
//   {
//     "maxColors": 16,
//     "alphaLock": false,
//     "p1p2Parity": false,
//     "zeroOrphans": true
//   }
//
// Usage:
//   node tools/artgen/apply_nb3_pack.mjs --pack v7-planes-jets [--check]
//   node tools/artgen/apply_nb3_pack.mjs --all [--check]

import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkSpriteSheet, decodePng, encodePng, readPng } from '../gfx/png.mjs';
import { isForbiddenMagenta } from './clean.mjs';
import { auditAsset, REPO_ROOT } from './nb3.mjs';

const SPRITES_DIR = resolve(REPO_ROOT, 'assets/sprites');
const UNITS_PAL = JSON.parse(readFileSync(resolve(REPO_ROOT, 'assets/palettes/units.json'), 'utf8'));
const ALLOWED_UNIT_HEX = new Set([
  UNITS_PAL.shared.outline.toLowerCase(),
  ...Object.values(UNITS_PAL).filter(Array.isArray).flat().map((h) => h.toLowerCase()),
]);

function sha256(buf) {
  return createHash('sha256').update(buf).digest('hex');
}

export function listNb3UnitPacks() {
  return readdirSync(SPRITES_DIR)
    .filter((d) => !d.endsWith('-boss') && !d.endsWith('-landmarks') && existsSync(resolve(SPRITES_DIR, d, 'nb3_sources')))
    .sort();
}

function readPackConfig(sourcesDir) {
  const cfgPath = resolve(sourcesDir, 'config.json');
  const defaults = { maxColors: 16, alphaLock: false, p1p2Parity: false, zeroOrphans: true };
  if (!existsSync(cfgPath)) return defaults;
  return { ...defaults, ...JSON.parse(readFileSync(cfgPath, 'utf8')) };
}

/**
 * Overlay a pack's committed `nb3_sources`. The base sheet and manifest are the committed ones, or `base`
 * (`{ png, manifestText }`, a builder's in-memory render). `checkOnly` compares the result with the committed pack and
 * writes nothing.
 */
export function applyNb3UnitPack(packName, { checkOnly = false, base } = {}) {
  const packDir = resolve(SPRITES_DIR, packName);
  const sourcesDir = resolve(packDir, 'nb3_sources');
  const manPath = resolve(packDir, 'manifest.json');
  if (!existsSync(manPath)) throw new Error(`Missing manifest: ${manPath}`);
  if (!existsSync(sourcesDir)) {
    throw new Error(`${packName}: missing nb3_sources directory (${sourcesDir})`);
  }

  const cfg = readPackConfig(sourcesDir);
  const diskManText = readFileSync(manPath, 'utf8');
  const rawManText = base?.manifestText ?? diskManText;
  const manifest = JSON.parse(rawManText);
  const sheetPath = resolve(packDir, manifest.image);
  const origSheetBuf = readFileSync(sheetPath);
  const sheet = decodePng(base ? Buffer.from(base.png) : origSheetBuf);
  const byId = new Map(manifest.sprites.map((s) => [s.id, s]));

  const files = readdirSync(sourcesDir)
    .filter((f) => f.endsWith('.png'))
    .sort();
  if (files.length === 0) {
    throw new Error(`${packName}: nb3_sources directory contains no PNG overlays (${sourcesDir})`);
  }

  const applied = [];
  const loaded = new Map();

  for (const file of files) {
    const id = file.slice(0, -4);
    const entry = byId.get(id);
    if (!entry) {
      throw new Error(`${packName}: nb3_sources/${file} does not match any sprite id in manifest.json`);
    }
    if (
      !Number.isInteger(entry.x) || !Number.isInteger(entry.y) ||
      !Number.isInteger(entry.w) || !Number.isInteger(entry.h) ||
      entry.x < 0 || entry.y < 0 || entry.w <= 0 || entry.h <= 0 ||
      entry.x + entry.w > sheet.width || entry.y + entry.h > sheet.height
    ) {
      throw new Error(
        `${packName}/${id}: manifest rect (${entry.x},${entry.y},${entry.w}x${entry.h}) out of sheet bounds (${sheet.width}x${sheet.height})`,
      );
    }
    const ov = readPng(resolve(sourcesDir, file));
    if (ov.width !== entry.w || ov.height !== entry.h) {
      throw new Error(`${packName}/${id}: overlay size ${ov.width}x${ov.height} !== manifest ${entry.w}x${entry.h}`);
    }
    const audit = auditAsset(ov);
    if (audit.semiAlphaPixels > 0) {
      throw new Error(`${packName}/${id}: ${audit.semiAlphaPixels} semi-alpha pixels`);
    }
    if (audit.forbiddenMagenta > 0) {
      throw new Error(`${packName}/${id}: ${audit.forbiddenMagenta} forbidden magenta pixels`);
    }
    if (audit.uniqueColors > cfg.maxColors) {
      throw new Error(`${packName}/${id}: ${audit.uniqueColors} colors > max ${cfg.maxColors}`);
    }
    if (cfg.zeroOrphans && audit.orphans > 0) {
      throw new Error(`${packName}/${id}: ${audit.orphans} 4-connected orphan pixels`);
    }
    for (const c of audit.colors) {
      if (!ALLOWED_UNIT_HEX.has(c.toLowerCase())) {
        throw new Error(`${packName}/${id}: color ${c} outside assets/palettes/units.json`);
      }
    }

    if (cfg.alphaLock) {
      let diff = 0;
      for (let y = 0; y < entry.h; y++) {
        for (let x = 0; x < entry.w; x++) {
          const sa = sheet.data[((entry.y + y) * sheet.width + (entry.x + x)) * 4 + 3] > 0;
          const oa = ov.data[(y * entry.w + x) * 4 + 3] > 0;
          if (sa !== oa) diff++;
        }
      }
      if (diff > 0) {
        throw new Error(`${packName}/${id}: alpha-lock violated (${diff} differing alpha pixels)`);
      }
    }

    loaded.set(id, ov);
  }

  if (cfg.p1p2Parity) {
    for (const [id, ov1] of loaded) {
      if (!id.includes('_p1_')) continue;
      const p2Id = id.replace('_p1_', '_p2_');
      const ov2 = loaded.get(p2Id);
      if (!ov2) throw new Error(`${packName}: p1p2Parity enabled, missing partner ${p2Id} for ${id}`);
      let diff = 0;
      for (let i = 0; i < ov1.width * ov1.height; i++) {
        if ((ov1.data[i * 4 + 3] > 0) !== (ov2.data[i * 4 + 3] > 0)) diff++;
      }
      if (diff > 0) {
        throw new Error(`${packName}: ${id} vs ${p2Id} alpha parity violated (${diff} pixels)`);
      }
    }
  }

  // Blit deterministically into sheet
  for (const [id, ov] of loaded) {
    const entry = byId.get(id);
    for (let y = 0; y < entry.h; y++) {
      for (let x = 0; x < entry.w; x++) {
        const si = (y * entry.w + x) * 4;
        const di = ((entry.y + y) * sheet.width + (entry.x + x)) * 4;
        sheet.data[di] = ov.data[si];
        sheet.data[di + 1] = ov.data[si + 1];
        sheet.data[di + 2] = ov.data[si + 2];
        sheet.data[di + 3] = ov.data[si + 3];
      }
    }
    applied.push(id);
  }

  // Verify zero forbidden magenta anywhere in sheet after blit
  for (let i = 0; i < sheet.width * sheet.height; i++) {
    const o = i * 4;
    if (sheet.data[o + 3] === 0) continue;
    if (isForbiddenMagenta(sheet.data[o], sheet.data[o + 1], sheet.data[o + 2])) {
      throw new Error(`${packName}: forbidden magenta pixel in patched sheet`);
    }
  }

  const nextSheetBuf = encodePng(sheet);
  const nextImgSha = sha256(nextSheetBuf);
  const nextManText = rawManText.replace(
    /"imageSha256"\s*:\s*"[0-9a-f]{64}"/,
    `"imageSha256": "${nextImgSha}"`,
  );
  if (!nextManText.includes(nextImgSha)) {
    throw new Error(`${packName}: failed to update imageSha256 in manifest.json`);
  }
  const nextManBuf = Buffer.from(nextManText, 'utf8');
  const nextManSha = sha256(nextManBuf);

  if (checkOnly) {
    checkSpriteSheet(packName, origSheetBuf, nextSheetBuf, diskManText, nextManText);
    return { pack: packName, applied, imageSha256: sha256(origSheetBuf), manifestSha256: sha256(Buffer.from(diskManText)) };
  }

  writeFileSync(sheetPath, nextSheetBuf);
  writeFileSync(manPath, nextManBuf);
  return { pack: packName, applied, imageSha256: nextImgSha, manifestSha256: nextManSha };
}

function runCli() {
  const args = process.argv.slice(2);
  const checkOnly = args.includes('--check');
  const all = args.includes('--all');
  const packIdx = args.indexOf('--pack');
  const packs = all
    ? listNb3UnitPacks()
    : packIdx >= 0 && args[packIdx + 1]
      ? [args[packIdx + 1]]
      : [];
  if (!all && packs.length === 0) {
    console.error('Usage: node tools/artgen/apply_nb3_pack.mjs (--pack <name> | --all) [--check]');
    process.exit(1);
  }
  for (const p of packs) {
    const res = applyNb3UnitPack(p, { checkOnly });
    console.log(
      `[${checkOnly ? 'OK' : 'APPLIED'}] ${res.pack}: ${res.applied.length} overlay(s) | image=${res.imageSha256} | manifest=${res.manifestSha256}`,
    );
  }
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))) {
  runCli();
}
