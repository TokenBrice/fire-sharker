#!/usr/bin/env node
// v0.8 re-freeze R1 (task s1): measures every enemy's v0.8 sprite and writes the checked-in sim table
// `src/content/enemyHitGeometry.ts` (IMPLEMENTATION_PLAN_V0.8.md §2 D5, §8).
//
// Read-only inputs: `assets/sprites/packs.json`, each listed pack's `manifest.json` + sheet PNG, the `ENEMY_SPRITES` map
// in `src/render/pipeline/renderHelpers.ts` (sim enemy id -> legacy atlas id that the packs `replaces`) and the authored
// `hitboxRadiusFx` in `src/content/enemies.ts` + every per-sector module in `src/content/enemies/`.
// The sim never imports render or assets: it only reads the generated integer table. `tests/content/
// enemyHitGeometry.test.ts` re-runs `measureEnemyArt()` and fails when the table drifts from the art.
//
// Usage: node tools/simsize/enemyHitGeometry.mjs           (rewrite the table)
//        node tools/simsize/enemyHitGeometry.mjs --check   (exit 1 when the table is stale)
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isMain } from '../gfx/cli.mjs';
import { decodePng } from '../gfx/png.mjs';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const TABLE_PATH = path.join(ROOT, 'src', 'content', 'enemyHitGeometry.ts');

/** Air shadows are drawn this far to the lower-right (`AIR_SHADOW_OFFSET_X/Y`, renderHelpers.ts). */
export const AIR_SHADOW_PX = [22, 26];
/** Largest ground contact / structure shadow in V8_UNIT_RIGS (c1 tank 7,9; structures 7,8). */
export const GROUND_SHADOW_PX = [8, 9];
/**
 * D5 shot-hit radius = this fraction (bps) of the smaller opaque dimension of the facing-down frame, never below the
 * enemy's authored `hitboxRadiusFx` (which stays the body-contact radius). Plan band: 40-45 %.
 */
export const SHOT_HIT_FACTOR_BPS = 4_200;

const FX = 256;

/** `ENEMY_SPRITES` (sim enemy id -> legacy atlas id) parsed from the renderer source. */
export function readEnemySpriteMap(root = ROOT) {
  const src = readFileSync(path.join(root, 'src', 'render', 'pipeline', 'renderHelpers.ts'), 'utf8');
  const start = src.indexOf('export const ENEMY_SPRITES');
  if (start < 0) throw new Error('ENEMY_SPRITES not found in renderHelpers.ts');
  const end = src.indexOf('};', start);
  const map = {};
  for (const m of src.slice(start, end).matchAll(/(enemy_[a-z0-9_]+): '([a-z0-9_]+)'/g)) map[m[1]] = m[2];
  return map;
}

const DEF_TOKEN = /'(?:\\.|[^'\\])*'|"(?:\\.|[^"\\])*"|`(?:\\.|[^`\\])*`|\/\/.*|\/\*[\s\S]*?\*\/|[{}]|\bhitboxRadiusFx:\s*([0-9_]+)/g;

/** Enemy id -> authored `hitboxRadiusFx` in one content module. Only the def's own property counts, not a nested one. */
export function parseEnemyHitboxRadii(src) {
  const out = {};
  for (const m of src.matchAll(/^[ \t]+(enemy_[a-z0-9_]+): \{\s*id: '\1',/gm)) {
    // Walk the def's braces (skipping strings and comments), so nested objects before the radius do not end it early.
    let depth = 0;
    DEF_TOKEN.lastIndex = src.indexOf('{', m.index);
    for (let t; (t = DEF_TOKEN.exec(src)) !== null; ) {
      if (t[0] === '{') depth++;
      else if (t[0] === '}') depth--;
      else if (t[1] !== undefined && depth === 1) out[m[1]] = Number(t[1].replace(/_/g, ''));
      if (depth === 0) break;
    }
  }
  return out;
}

/**
 * Authored `hitboxRadiusFx` per enemy (the body-contact radius), merged from `src/content/enemies.ts` and every
 * per-sector module `src/content/enemies/*.ts` (sorted; a later file wins an id clash). Throws when an `ENEMY_SPRITES`
 * enemy has no authored radius: the old silent `?? 0` fallback hid missing Wave 2-3 entries.
 */
export function readEnemyHitboxRadii(root = ROOT) {
  const sectorDir = path.join(root, 'src', 'content', 'enemies');
  const files = [
    path.join(root, 'src', 'content', 'enemies.ts'),
    ...readdirSync(sectorDir)
      .filter((name) => name.endsWith('.ts') && !name.endsWith('.d.ts'))
      .sort()
      .map((name) => path.join(sectorDir, name)),
  ];
  const out = {};
  for (const file of files) {
    Object.assign(out, parseEnemyHitboxRadii(readFileSync(file, 'utf8')));
  }
  const missing = Object.keys(readEnemySpriteMap(root)).filter((id) => out[id] === undefined);
  if (missing.length > 0) {
    throw new Error(
      `missing authored hitboxRadiusFx for ENEMY_SPRITES entries (searched enemies.ts + enemies/*.ts): ${missing.join(', ')}`,
    );
  }
  return out;
}

/** Integer shot-hit radius (Fx) from a measured min dimension (px) and the authored body radius (Fx). */
export function shotHitRadiusFx(minDimPx, hitboxRadiusFx) {
  return Math.max(hitboxRadiusFx, Math.trunc((minDimPx * FX * SHOT_HIT_FACTOR_BPS) / 10_000));
}

/** Opaque (alpha > 0) bounds of one manifest cell, in cell pixels. */
function opaqueBounds(img, s) {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -1;
  let y1 = -1;
  for (let y = 0; y < s.h; y++) {
    for (let x = 0; x < s.w; x++) {
      if (img.data[((s.y + y) * img.width + s.x + x) * 4 + 3] > 0) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
    }
  }
  return x1 < 0 ? null : { x0, y0, x1, y1 };
}

/**
 * Loads every pack listed in `packs.json` (missing directories skipped) and resolves legacy atlas id -> the frames
 * drawn for it, mirroring `resolveV8Mapping` (later packs win; an explicit `replaces` beats a dirSet default).
 * Each resolved entry lists the default frame (what a unit facing down draws) and every frame of its set.
 */
export function loadPackFrames(root = ROOT) {
  const packs = JSON.parse(readFileSync(path.join(root, 'assets', 'sprites', 'packs.json'), 'utf8')).packs;
  const sprites = new Map();
  const resolved = new Map();
  for (const pack of packs) {
    const manifestPath = path.join(root, 'assets', 'sprites', pack, 'manifest.json');
    if (!existsSync(manifestPath)) continue;
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
    const img = decodePng(readFileSync(path.join(root, 'assets', 'sprites', pack, manifest.image)));
    for (const s of manifest.sprites) {
      const b = opaqueBounds(img, s);
      if (b !== null) sprites.set(s.id, { pack, id: s.id, ax: s.anchorX, ay: s.anchorY, layer: s.layer, ...b });
    }
    const ids = new Set(manifest.sprites.map((s) => s.id));
    for (const d of manifest.dirSets ?? []) {
      if (typeof d.base !== 'string' || typeof d.replaces !== 'string' || (d.count !== 8 && d.count !== 9 && d.count !== 16)) continue;
      const frames = [];
      for (let k = 0; k < d.count; k++) frames.push(`${d.base}_d${String(k).padStart(2, '0')}`);
      if (!frames.every((f) => ids.has(f))) continue;
      resolved.set(d.replaces, { main: `${d.base}_d${d.count === 16 ? '08' : '04'}`, frames });
    }
    for (const s of manifest.sprites) {
      if (typeof s.replaces !== 'string') continue;
      // Bank frames (`_bm1` / `_b0` / `_bp1`) are swapped in by the rig at speed; measure all of them.
      const bankBase = s.id.endsWith('_b0') ? s.id.slice(0, -2) : null;
      const frames = bankBase === null ? [s.id] : [...ids].filter((id) => /^b(m|p)?\d$/.test(id.slice(bankBase.length)) && id.startsWith(bankBase));
      if (!manifest.dirSets?.some((d) => d.replaces === s.replaces)) resolved.set(s.replaces, { main: s.id, frames });
      else resolved.set(s.replaces, { ...(resolved.get(s.replaces) ?? { frames: [s.id] }), main: s.id });
    }
  }
  return { sprites, resolved };
}

/**
 * Per sim enemy id: the drawn frame, its opaque size and the anchor-relative visible half-extents (max over every
 * direction / bank frame, plus the layer's cast shadow). `null` when the enemy has no v0.8 sprite yet.
 */
export function measureEnemyArt(root = ROOT) {
  const spriteMap = readEnemySpriteMap(root);
  const hitbox = readEnemyHitboxRadii(root);
  const { sprites, resolved } = loadPackFrames(root);
  const out = {};
  for (const enemyId of Object.keys(spriteMap).sort()) {
    const spriteId = spriteMap[enemyId];
    let entry = resolved.get(spriteId);
    if (!entry && sprites.has(spriteId)) {
      const bankBase = spriteId.endsWith('_b0') ? spriteId.slice(0, -2) : null;
      const frames =
        bankBase === null
          ? [spriteId]
          : [...sprites.keys()].filter((id) => id.startsWith(bankBase) && /^b(m|p)?\d$/.test(id.slice(bankBase.length)));
      entry = { main: spriteId, frames };
    }
    const main = entry && sprites.get(entry.main);
    if (!entry || !main) {
      out[enemyId] = null;
      continue;
    }
    const air = main.layer === 'L3_AirUnits';
    const [shX, shY] = air ? AIR_SHADOW_PX : GROUND_SHADOW_PX;
    let left = 0;
    let right = 0;
    let up = 0;
    let down = 0;
    for (const id of entry.frames) {
      const f = sprites.get(id);
      if (!f) continue;
      left = Math.max(left, f.ax - f.x0);
      right = Math.max(right, f.x1 + 1 - f.ax);
      up = Math.max(up, f.ay - f.y0);
      down = Math.max(down, f.y1 + 1 - f.ay);
    }
    const opaqueW = main.x1 - main.x0 + 1;
    const opaqueH = main.y1 - main.y0 + 1;
    out[enemyId] = {
      sprite: main.id,
      pack: main.pack,
      layer: air ? 'air' : 'ground',
      opaqueW,
      opaqueH,
      minDimPx: Math.min(opaqueW, opaqueH),
      shotHitRadiusFx: shotHitRadiusFx(Math.min(opaqueW, opaqueH), hitbox[enemyId]),
      halfWPx: Math.max(left, right + shX),
      halfHPx: Math.max(up, down + shY),
    };
  }
  return out;
}

/** `12345` -> `12_345` (repo numeric-literal style). */
function groupDigits(n) {
  if (!Number.isInteger(n)) throw new Error(`non-integer table value ${n}`);
  return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '_');
}

export function renderTable(art) {
  const lines = [];
  lines.push('// GENERATED by `node tools/simsize/enemyHitGeometry.mjs` (v0.8 re-freeze R2, task s2). Do not edit by hand:');
  lines.push('// re-run the tool after an enemy sprite changes; `tests/content/enemyHitGeometry.test.ts` fails on drift.');
  lines.push('//');
  lines.push('// Measured from the v0.8 sprite packs (`assets/sprites/*/manifest.json` + sheet alpha); the sim reads only this');
  lines.push('// integer table, never the packs. `minDimFx` = smaller opaque dimension of the frame drawn facing down; `visHalfWFx` / `visHalfHFx` =');
  lines.push('// largest anchor-relative reach of any direction or bank frame, plus the cast shadow (air 22,26; ground 8,9).');
  lines.push(`// \`shotHitRadiusFx\` = max(authored hitboxRadiusFx, minDim × ${SHOT_HIT_FACTOR_BPS} bps): the D5 player-shot radius; the`);
  lines.push('// authored `hitboxRadiusFx` stays the body-contact radius.');
  lines.push("// `null` = no v0.8 sprite yet (the enemy keeps today's geometry). Q24.8 fixed point (256 = 1 px).");
  lines.push("import type { EnemyId } from './types';");
  lines.push('');
  lines.push('export interface EnemyArtGeometry {');
  lines.push('  /** Drawn sprite id (provenance only). */');
  lines.push('  readonly sprite: string;');
  lines.push('  /** Smaller opaque dimension of the facing-down frame. */');
  lines.push('  readonly minDimFx: number;');
  lines.push('  /** Player-shot hit radius (D5): `max(hitboxRadiusFx, minDimFx × SHOT_HIT_FACTOR_BPS)`. */');
  lines.push('  readonly shotHitRadiusFx: number;');
  lines.push('  /** Visible half-extents about the sim position (sprite plus cast shadow). */');
  lines.push('  readonly visHalfWFx: number;');
  lines.push('  readonly visHalfHFx: number;');
  lines.push('}');
  lines.push('');
  lines.push(`/** Shot-hit radius as a fraction of the smaller opaque dimension (bps). */`);
  lines.push(`export const SHOT_HIT_FACTOR_BPS = ${groupDigits(SHOT_HIT_FACTOR_BPS)};`);
  lines.push('');
  lines.push('export const ENEMY_ART_GEOMETRY: Readonly<Record<EnemyId, EnemyArtGeometry | null>> = {');
  for (const [id, g] of Object.entries(art)) {
    if (g === null) {
      lines.push(`  ${id}: null,`);
      continue;
    }
    const fx = (px) => groupDigits(px * FX);
    lines.push(
      `  ${id}: { sprite: '${g.sprite}', minDimFx: ${fx(g.minDimPx)}, shotHitRadiusFx: ${groupDigits(g.shotHitRadiusFx)}, visHalfWFx: ${fx(g.halfWPx)}, visHalfHFx: ${fx(g.halfHPx)} }, // ${g.pack} ${g.opaqueW}x${g.opaqueH} ${g.layer}`,
    );
  }
  lines.push('};');
  lines.push('');
  return lines.join('\n');
}

/**
 * Compares the checked-in table text against freshly measured art. Any diff is reported in `drift`.
 */
export function checkTableStatus(current, art) {
  const generated = renderTable(art);
  if (current === generated) return { ok: true, drift: [] };
  const curLines = current.split('\n');
  const genLines = generated.split('\n');
  const drift = [];
  const maxLines = Math.max(curLines.length, genLines.length);
  for (let i = 0; i < maxLines; i++) {
    // No `?? ''`: a missing line and an extra blank one are different.
    const cur = curLines[i];
    const gen = genLines[i];
    if (cur === gen) continue;
    const m = /^  (enemy_[a-z0-9_]+): /.exec(gen) ?? /^  (enemy_[a-z0-9_]+): /.exec(cur);
    drift.push(m?.[1] ?? `line ${i + 1}`);
  }
  return { ok: drift.length === 0, drift };
}

if (isMain(import.meta.url, { flags: ['--check'] })) {
  const art = measureEnemyArt();
  const text = renderTable(art);
  if (process.argv.includes('--check')) {
    const current = existsSync(TABLE_PATH) ? readFileSync(TABLE_PATH, 'utf8') : '';
    const status = checkTableStatus(current, art);
    if (!status.ok) {
      console.error(`enemyHitGeometry.ts is stale (${status.drift.join(', ')}): run node tools/simsize/enemyHitGeometry.mjs`);
      process.exit(1);
    }
    console.log('enemyHitGeometry.ts is up to date');
  } else {
    writeFileSync(TABLE_PATH, text);
    console.log(`wrote ${path.relative(ROOT, TABLE_PATH)}`);
  }
}
