#!/usr/bin/env node
// Fire Sharker — Deterministic Track L + Nano Banana 3 Boss Sheet Patcher & Verifier.
//
// Reads a committed boss pack (`assets/sprites/<pack>/sheet.png` + `manifest.json`) and
// cleaned 1x NB3 overlays under `assets/sprites/<pack>/nb3_sources/`:
//   - `<hullSpriteId>.png` (exact w x h, exact Track L silhouette alpha lock, strict units.json palette,
//     <= 24 colors, 0 orphans, 0 magenta)
//   - `<scarSpriteId>.png` (optional dmg_1/2/3 transparent scar overlays, exact w x h, strictly inside
//     hull bounds, units.json palette, 0 semi-alpha, 0 magenta)
// Enforces whole-pack machine colour cap (<= 32 colors across non-fx/hulk sprites), blits
// deterministically into the exact manifest rectangles of `sheet.png`, updates `imageSha256`,
// and supports `--check` verification: the manifest digest must match the committed PNG, every
// sprite rect must fit the decoded sheet, the re-blitted overlays must reproduce the sheet
// pixel-for-pixel, and `core-s10-boss` is additionally compared against a side-effect-free
// `buildSovereignV2Pack()` rebuild (ids, rects, anchors, aliases, dirSets).
//
// Usage:
//   node tools/artgen/bosses/apply_nb3_boss.mjs <packName> [--check]
//   node tools/artgen/bosses/apply_nb3_boss.mjs --all [--check]

import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { isMain } from '../../gfx/cli.mjs';
import { checkSpriteSheet, decodePng, encodePng, pngPixelsEqual, readPng } from '../../gfx/png.mjs';
import { rgbToHex } from '../clean.mjs';
import { auditAsset, REPO_ROOT } from '../nb3.mjs';
import { buildSovereignV2Pack, paintBroadsideRails } from '../../spritegen/units/bossS10/sovereignV2.ts';

const UNITS = JSON.parse(readFileSync(join(REPO_ROOT, 'assets/palettes/units.json'), 'utf8'));
const ALLOWED_HEX = new Set([UNITS.shared.outline.toLowerCase()]);
for (const v of Object.values(UNITS)) {
  if (Array.isArray(v)) for (const c of v) ALLOWED_HEX.add(c.toLowerCase());
}

function sha256(buf) {
  return createHash('sha256').update(buf).digest('hex');
}

/** `pack` from a boss builder's `buildPack()` with the committed `nb3_sources` painted in, in memory. */
export function overlayNb3Sources(packName, pack) {
  const manifest = JSON.parse(pack.manifestText);
  const sheet = decodePng(Buffer.from(pack.png));
  const byId = new Map(manifest.sprites.map((e) => [e.id, e]));
  const dir = resolve(REPO_ROOT, 'assets/sprites', packName, 'nb3_sources');
  for (const f of readdirSync(dir).filter((x) => x.endsWith('.png')).sort()) {
    const e = byId.get(f.replace(/\.png$/, ''));
    if (!e) throw new Error(`${packName}: nb3_sources/${f} has no sprite`);
    const ov = readPng(join(dir, f));
    if (ov.width !== e.w || ov.height !== e.h) throw new Error(`${packName}/${f}: size drift`);
    for (let y = 0; y < e.h; y++) sheet.data.set(ov.data.subarray(y * e.w * 4, (y + 1) * e.w * 4), ((e.y + y) * sheet.width + e.x) * 4);
  }
  const png = encodePng(sheet);
  manifest.imageSha256 = sha256(png);
  return { png, manifestText: `${JSON.stringify(manifest, null, 1)}\n`, manifest, sheet };
}

/**
 * Overlay a boss pack's committed `nb3_sources`. The base sheet and manifest are the committed ones, or `base`
 * (`{ png, manifestText }`, a builder's in-memory render). `checkOnly` compares the result with the committed pack and
 * writes nothing.
 */
export function applyNb3BossPack(packName, { checkOnly = false, base, maxHullColors = 24, maxMachineColors = 32 } = {}) {
  const packDir = resolve(REPO_ROOT, 'assets/sprites', packName);
  const srcDir = join(packDir, 'nb3_sources');
  const manifestPath = join(packDir, 'manifest.json');
  if (!existsSync(manifestPath)) throw new Error(`Missing manifest: ${manifestPath}`);
  if (!existsSync(srcDir)) {
    throw new Error(`Missing nb3_sources dir: ${srcDir}`);
  }

  const manifestRaw = readFileSync(manifestPath, 'utf8');
  const manifest = JSON.parse(base?.manifestText ?? manifestRaw);
  const sheetPath = join(packDir, manifest.image);
  const origSheetBuf = readFileSync(sheetPath);
  const sheet = decodePng(base ? Buffer.from(base.png) : origSheetBuf);
  const byId = new Map(manifest.sprites.map((s) => [s.id, s]));
  for (const s of manifest.sprites) {
    if (!Number.isInteger(s.x) || !Number.isInteger(s.y) || !Number.isInteger(s.w) || !Number.isInteger(s.h)
      || s.w <= 0 || s.h <= 0 || s.x < 0 || s.y < 0 || s.x + s.w > sheet.width || s.y + s.h > sheet.height) {
      throw new Error(
        `${packName}/${s.id}: rect ${s.w}x${s.h}@${s.x},${s.y} lies outside the ${sheet.width}x${sheet.height} sheet`,
      );
    }
  }
  const firstId = manifest.sprites[0]?.id ?? '';
  const prefixMatch = /^(v8b_[a-z0-9]+_)/.exec(firstId);
  const packPrefix = prefixMatch ? prefixMatch[1] : '';

  const srcFiles = readdirSync(srcDir).filter((f) => f.endsWith('.png')).sort();
  if (srcFiles.length === 0) throw new Error(`No .png overlays in ${srcDir}`);

  const nextData = sheet.data.slice();
  const applied = [];

  for (const file of srcFiles) {
    const id = file.replace(/\.png$/, '');
    const entry = byId.get(id) ?? (packPrefix ? byId.get(packPrefix + id) : undefined);
    if (!entry) {
      throw new Error(`${packName}: nb3_sources/${file} has no matching sprite id '${id}' in manifest.json`);
    }
    let overlay = readPng(join(srcDir, file));
    if (packName === 'core-s10-boss' && id === 'dread_mid') {
      overlay = paintBroadsideRails(overlay);
    }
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
    if (!isScar) {
      if (st.orphans > 0) {
        throw new Error(`${packName}/${id}: ${st.orphans} 4-connected orphan pixels (must be 0 on structure sprites)`);
      }
      if (st.uniqueColors > maxHullColors) {
        throw new Error(`${packName}/${id}: ${st.uniqueColors} colours exceeds structure cap ${maxHullColors}`);
      }
      // Enforce exact binary alpha-mask lock against existing Track L silhouette rectangle!
      let alphaDiff = 0;
      for (let y = 0; y < entry.h; y++) {
        for (let x = 0; x < entry.w; x++) {
          const sA = sheet.data[((entry.y + y) * sheet.width + (entry.x + x)) * 4 + 3] >= 128;
          const oA = overlay.data[(y * entry.w + x) * 4 + 3] >= 128;
          if (sA !== oA) alphaDiff++;
        }
      }
      if (alphaDiff > 0) {
        throw new Error(`${packName}/${id}: silhouette alpha drift (${alphaDiff} mismatched pixels vs Track L sheet)`);
      }
    } else {
      // Scar overlays must stay strictly inside their matching parent sprite's opaque alpha mask.
      // Resolve parent sprite by explicit ID prefix first before falling back to dimension-matched `hull`-tagged sprites.
      const base = entry.id.replace(/_dmg_\d+$/, '');
      let hullEntry = null;
      if (base !== entry.id) {
        const prefixCandidates = [
          byId.get(base),
          byId.get(`${base}_closed`),
          byId.get(`${base}_0`),
          byId.get(`${base}_shell_0`),
          byId.get(`${base}_dread_mid`),
          manifest.sprites.find((s) => s.replaces === `${base}_hull`),
        ].filter((s) => s && s.w === entry.w && s.h === entry.h);
        if (prefixCandidates.length > 0) {
          hullEntry = prefixCandidates[0];
        }
      }
      if (!hullEntry) {
        const hullCandidates = manifest.sprites.filter(
          (s) => s.tags?.includes('hull') && s.w === entry.w && s.h === entry.h,
        );
        if (hullCandidates.length === 0) {
          throw new Error(`${packName}/${id}: no matching hull sprite with dimensions ${entry.w}x${entry.h}`);
        }
        hullEntry = hullCandidates[0];
        if (hullCandidates.length > 1) {
          // Match multi-hull suffixes (e.g. dmg_l_1 -> hull_l, dmg_r_2 -> hull_r, edmg_a_1 -> escort_a, edmg_g_3 -> escort_g)
          const suffixMatch = /_(?:e?dmg)_([a-z0-9]+)_\d+$/.exec(entry.id);
          if (!suffixMatch) {
            throw new Error(`${packName}/${id}: ambiguous parent hull among [${hullCandidates.map((h) => h.id).join(', ')}]`);
          }
          const suf = `_${suffixMatch[1]}`;
          const matched = hullCandidates.filter((s) => s.id.endsWith(suf));
          if (matched.length !== 1) {
            throw new Error(`${packName}/${id}: suffix '${suf}' matched ${matched.length} hull(s)`);
          }
          hullEntry = matched[0];
        }
      }
      {
        let outside = 0;
        for (let y = 0; y < entry.h; y++) {
          for (let x = 0; x < entry.w; x++) {
            const sOn = overlay.data[(y * entry.w + x) * 4 + 3] >= 128;
            if (!sOn) continue;
            const hOn = sheet.data[((hullEntry.y + y) * sheet.width + (hullEntry.x + x)) * 4 + 3] >= 128;
            if (!hOn) outside++;
          }
        }
        if (outside > 0) {
          throw new Error(`${packName}/${id}: scar has ${outside} opaque pixel(s) outside hull silhouette`);
        }
      }
    }

    // Blit exact rectangle into sheet
    for (let y = 0; y < entry.h; y++) {
      const sOff = y * entry.w * 4;
      const dOff = ((entry.y + y) * sheet.width + entry.x) * 4;
      nextData.set(overlay.data.subarray(sOff, sOff + entry.w * 4), dOff);
    }
    applied.push({ id, uniqueColors: st.uniqueColors, opaquePixels: st.opaquePixels });
  }

  // Verify machine colour cap (<= 32): per-craft on multi-craft trio packs (c7-boss, c9-boss),
  // matching their ArtBible tests; whole-pack across non-fx/hulk/shadow sprites on all other packs.
  const collectColors = (sprites) => {
    const set = new Set();
    for (const e of sprites) {
      for (let y = 0; y < e.h; y++) {
        for (let x = 0; x < e.w; x++) {
          const o = ((e.y + y) * sheet.width + (e.x + x)) * 4;
          if (nextData[o + 3] < 128) continue;
          set.add(rgbToHex(nextData[o], nextData[o + 1], nextData[o + 2]));
        }
      }
    }
    return set;
  };

  let reportedMachineColors = 0;
  if (packName === 'c7-boss') {
    for (const ship of ['lead', 'wl', 'wr']) {
      const group = manifest.sprites.filter((e) => e.tags?.includes('ship') && e.tags?.includes(ship));
      const cols = collectColors(group);
      if (cols.size > maxMachineColors) {
        throw new Error(`${packName} (${ship}): craft colour count ${cols.size} exceeds cap ${maxMachineColors}`);
      }
      reportedMachineColors = Math.max(reportedMachineColors, cols.size);
    }
  } else if (packName === 'c9-boss') {
    const craftGroups = [
      ['v8b_c9_hull', 'v8b_c9_dmg'],
      ['v8b_c9_escort_a', 'v8b_c9_edmg_a'],
      ['v8b_c9_escort_g', 'v8b_c9_edmg_g'],
    ];
    for (const [hullId, dmgPrefix] of craftGroups) {
      const group = manifest.sprites.filter((e) => e.id === hullId || e.id.startsWith(dmgPrefix));
      const cols = collectColors(group);
      if (cols.size > maxMachineColors) {
        throw new Error(`${packName} (${hullId}): craft colour count ${cols.size} exceeds cap ${maxMachineColors}`);
      }
      reportedMachineColors = Math.max(reportedMachineColors, cols.size);
    }
  } else {
    const machineSprites = manifest.sprites.filter(
      (e) => !e.tags?.some((t) => t === 'fx' || t === 'hulk' || t === 'shadow'),
    );
    const machineColors = collectColors(machineSprites);
    if (machineColors.size > maxMachineColors) {
      throw new Error(`${packName}: pack machine colour count ${machineColors.size} exceeds cap ${maxMachineColors}`);
    }
    reportedMachineColors = machineColors.size;
  }

  const nextSheetBuf = encodePng({ width: sheet.width, height: sheet.height, data: nextData });
  const nextSha = sha256(nextSheetBuf);

  if (checkOnly && base) {
    checkSpriteSheet(packName, origSheetBuf, nextSheetBuf, manifestRaw, `${JSON.stringify({ ...manifest, imageSha256: nextSha }, null, 1)}\n`);
  } else if (checkOnly) {
    // Independent of the on-disk manifest: the committed digest must describe the committed PNG,
    // the re-blitted overlays must reproduce it pixel for pixel, and every sprite rect must fit
    // the decoded sheet (validated above). Never derive the expected manifest from the disk one.
    const diskSha = sha256(origSheetBuf);
    if (manifest.imageSha256 !== diskSha) {
      throw new Error(`${packName}: manifest imageSha256 ${manifest.imageSha256} != sheet.png ${diskSha}`);
    }
    const pixels = pngPixelsEqual(origSheetBuf, nextSheetBuf);
    if (!pixels.equal) throw new Error(`${packName}/sheet.png: ${pixels.reason}`);
    if (packName === 'core-s10-boss') {
      // Side-effect-free rebuild from committed nb3_sources + Track L: also pins sprite ids,
      // rects, anchors, aliases (`replaces`), dirSets and tags against the builder's own manifest.
      const built = buildSovereignV2Pack();
      checkSpriteSheet(packName, origSheetBuf, built.png, manifestRaw, built.manifestStr);
    }
  }
  if (checkOnly) {
    return {
      packName,
      sha256: sha256(origSheetBuf),
      manifestSha256: sha256(Buffer.from(manifestRaw, 'utf8')),
      machineColors: reportedMachineColors,
      applied,
    };
  }

  writeFileSync(sheetPath, nextSheetBuf);
  manifest.imageSha256 = nextSha;
  const indent = manifestRaw.match(/\n( +)"version"/)?.[1]?.length ?? 1;
  const nextManifestText = `${JSON.stringify(manifest, null, indent)}\n`;
  writeFileSync(manifestPath, nextManifestText, 'utf8');
  return {
    packName,
    sha256: nextSha,
    manifestSha256: sha256(Buffer.from(nextManifestText, 'utf8')),
    machineColors: reportedMachineColors,
    applied,
  };
}

if (isMain(import.meta.url, { flags: ['--check', '--all'], positionals: true })) {
  const args = process.argv.slice(2);
  const checkOnly = args.includes('--check');
  const all = args.includes('--all');
  const packs = all
    ? readdirSync(resolve(REPO_ROOT, 'assets/sprites'))
        .filter((d) => d.endsWith('-boss') && existsSync(resolve(REPO_ROOT, 'assets/sprites', d, 'nb3_sources')))
        .sort()
    : args.filter((a) => !a.startsWith('--'));

  if (!all && packs.length === 0) {
    console.error('Usage: node tools/artgen/bosses/apply_nb3_boss.mjs <packName|--all> [--check]');
    process.exit(1);
  }
  if (all && packs.length === 0) {
    console.log('[OK] No boss packs contain nb3_sources yet.');
    process.exit(0);
  }
  for (const p of packs) {
    const res = applyNb3BossPack(p, { checkOnly });
    console.log(
      `${checkOnly ? '[OK]' : '[APPLIED]'} ${res.packName}: ${res.applied.length} overlay(s) | machineCols=${res.machineColors} | image=${res.sha256} | manifest=${res.manifestSha256}`,
    );
  }
}
