#!/usr/bin/env node
// Fire Sharker v0.8 — Generate `corePacks` and `stagePacks` in `assets/sprites/packs.json`
// from stage definitions, boss definitions, tile-kit landmark registrations, and pack manifests.
//
// Usage:
//   node tools/spritegen/genStagePacks.mjs           # updates assets/sprites/packs.json
//   node tools/spritegen/genStagePacks.mjs --check   # exits non-zero if packs.json is out of date
//   node tools/spritegen/genStagePacks.mjs --print   # prints summary without writing
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { installTsHooks } from '../tilegen/stage/core.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
installTsHooks(ROOT);

const PACKS_JSON_PATH = path.join(ROOT, 'assets', 'sprites', 'packs.json');

/** Packs always loaded into the permanent Core atlas (player planes + pickups/small scouts). */
export const CORE_PACKS = ['v7-planes-jets', 'v7-planes-props', 's2-small'];

/** Boss pack directory for each sector (matching `src/render/bossVisuals*.ts`). */
const SECTOR_BOSS_PACK = {
  classic_s1: 'c1-boss',
  classic_s2: 's2-boss',
  classic_s3: 'c3-boss',
  classic_s4: 'c4-boss',
  classic_s5: 'c5-boss',
  classic_s6: 'c6-boss',
  classic_s7: 'c7-boss',
  classic_s8: 'c8-boss',
  classic_s9: 'c9-boss',
  classic_s10: 'c10-boss',
  sec_1_emerald_foothills: 'core-s1-boss',
  sec_2_azure_armada: 'core-s2-boss',
  sec_3_foundry_rail: 'core-s3-boss',
  sec_4_scorched_dune: 'core-s4-boss',
  sec_5_frostbound_perimeter: 'core-s5-boss',
  sec_6_sky_citadel: 'core-s6-boss',
};

/** Parse `ENEMY_SPRITES` (enemyId -> legacy sprite id) from renderer.ts. */
function readEnemySpriteMap() {
  const src = readFileSync(path.join(ROOT, 'src/render/renderer.ts'), 'utf8');
  const start = src.indexOf('export const ENEMY_SPRITES');
  const end = src.indexOf('};', start);
  const out = {};
  for (const m of src.slice(start, end).matchAll(/(enemy_[a-z0-9_]+): '([a-z0-9_]+)'/g)) {
    out[m[1]] = m[2];
  }
  return out;
}

/** Parse landmark pack directory per sector from `src/render/terrain/stageTiles/registry.ts`. */
function readLandmarkPacksBySector() {
  const src = readFileSync(path.join(ROOT, 'src/render/terrain/stageTiles/registry.ts'), 'utf8');
  const out = {};
  const blocks = src.split(/sectorId:\s*'/);
  for (let i = 1; i < blocks.length; i++) {
    const b = blocks[i];
    const idEnd = b.indexOf("'");
    const sectorId = b.slice(0, idEnd);
    // Stop before next top-level block
    const lmMatch = b.match(/assets\/sprites\/([a-z0-9_-]+)\/landmarks\.png/);
    if (lmMatch && b.indexOf(lmMatch[0]) < 800) {
      out[sectorId] = lmMatch[1];
    }
  }
  return out;
}

/** Read all existing pack manifests in `packs.json` order. */
function loadAllManifests(packList) {
  const out = [];
  for (const dir of packList) {
    const p = path.join(ROOT, 'assets', 'sprites', dir);
    if (!existsSync(p)) continue;
    const jsons = readdirSync(p).filter((f) => f.endsWith('.json'));
    const mf = jsons.includes('manifest.json') ? 'manifest.json' : jsons[0];
    if (!mf) continue;
    const manifest = JSON.parse(readFileSync(path.join(p, mf), 'utf8'));
    if (manifest.version !== 1) continue;
    out.push({ dir, manifest });
  }
  return out;
}

/** Collect every `enemy_*` string referenced recursively inside an object. */
function collectEnemyIds(obj, out = new Set()) {
  if (typeof obj === 'string') {
    if (obj.startsWith('enemy_')) out.add(obj);
    return out;
  }
  if (Array.isArray(obj)) {
    for (const item of obj) collectEnemyIds(item, out);
    return out;
  }
  if (obj && typeof obj === 'object') {
    for (const v of Object.values(obj)) collectEnemyIds(v, out);
  }
  return out;
}

export async function computeStagePackMap() {
  const raw = JSON.parse(readFileSync(PACKS_JSON_PATH, 'utf8'));
  const packList = raw.packs;
  const packOrder = new Map(packList.map((p, i) => [p, i]));
  const manifests = loadAllManifests(packList);

  // Build reverse index: legacy sprite id / enemy wreck id -> winning pack (later pack wins)
  const targetToPack = new Map();
  const spriteIdToPack = new Map();
  for (const { dir, manifest } of manifests) {
    for (const d of manifest.dirSets ?? []) {
      if (typeof d.replaces === 'string') targetToPack.set(d.replaces, dir);
    }
    for (const s of manifest.sprites ?? []) {
      spriteIdToPack.set(s.id, dir);
      if (typeof s.replaces === 'string') targetToPack.set(s.replaces, dir);
      if (typeof s.wreckOf === 'string') targetToPack.set(`wreck:${s.wreckOf}`, dir);
    }
  }

  const enemySprites = readEnemySpriteMap();
  const landmarkPacks = readLandmarkPacksBySector();
  const contentMod = await import(pathToFileURL(path.join(ROOT, 'src/content/registry.ts')).href);
  const { CONTENT_REGISTRY } = contentMod;
  const { enemies: ENEMIES, bosses: BOSSES } = CONTENT_REGISTRY;

  const coreSet = new Set(CORE_PACKS);
  const allSectors = [
    ...Object.entries(CONTENT_REGISTRY.sectors),
    ...Object.entries(CONTENT_REGISTRY.classicSectors ?? {}),
  ];

  const stagePacks = {};
  for (const [sectorId, sectorDef] of allSectors) {
    const needed = new Set();

    // 1. Stage boss pack
    if (SECTOR_BOSS_PACK[sectorId]) needed.add(SECTOR_BOSS_PACK[sectorId]);

    // 2. Stage landmark pack
    if (landmarkPacks[sectorId]) needed.add(landmarkPacks[sectorId]);

    // 3. Collect all enemy ids spawned in the sector + its boss
    const enemyIds = collectEnemyIds(sectorDef);
    if (sectorDef.bossId && BOSSES[sectorDef.bossId]) {
      collectEnemyIds(BOSSES[sectorDef.bossId], enemyIds);
    }
    // Linked turret mounts (cruisers / landships spawn enemy_heavy_turret at runtime)
    if (enemyIds.has('enemy_heavy_cruiser') || enemyIds.has('enemy_heavy_landship')) {
      enemyIds.add('enemy_heavy_turret');
    }

    // Resolve each enemy id's sprite + wreck pack
    for (const eid of enemyIds) {
      if (!ENEMIES[eid]) continue;
      const spriteId = enemySprites[eid] ?? eid;
      const p1 = targetToPack.get(spriteId);
      if (p1) needed.add(p1);
      const p2 = targetToPack.get(`wreck:${eid}`);
      if (p2) needed.add(p2);
    }

    // 4. Sector 1 decorative freight train (`train_loco`, `train_flatcar_*`)
    if (sectorId === 'sec_1_emerald_foothills') {
      const tp = targetToPack.get('train_loco');
      if (tp) needed.add(tp);
    }

    // Remove packs already guaranteed by corePacks, and preserve canonical packs.json order
    const stageList = [...needed]
      .filter((p) => !coreSet.has(p) && packOrder.has(p))
      .sort((a, b) => packOrder.get(a) - packOrder.get(b));
    stagePacks[sectorId] = stageList;
  }

  return { raw, corePacks: [...CORE_PACKS], stagePacks };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const args = new Set(process.argv.slice(2));
  const { raw, corePacks, stagePacks } = await computeStagePackMap();
  const next = {
    note: 'v0.8 sprite packs (default on; opt out with ?v8art=0). Each directory holds a manifest (schema v1) and its PNG. corePacks load once at boot; stagePacks load lazily per stage (generated by tools/spritegen/genStagePacks.mjs).',
    packs: raw.packs,
    corePacks,
    stagePacks,
  };
  const formatted = `${JSON.stringify(next, null, 2)}\n`;
  if (args.has('--print')) {
    console.log('corePacks:', corePacks);
    for (const [s, ps] of Object.entries(stagePacks)) {
      console.log(`  ${s.padEnd(28)} (${ps.length}): ${ps.join(', ')}`);
    }
    process.exit(0);
  }
  if (args.has('--check')) {
    const current = readFileSync(PACKS_JSON_PATH, 'utf8');
    if (current !== formatted) {
      console.error('assets/sprites/packs.json is out of date; run: node tools/spritegen/genStagePacks.mjs');
      process.exit(1);
    }
    console.log('assets/sprites/packs.json is up to date.');
    process.exit(0);
  }
  writeFileSync(PACKS_JSON_PATH, formatted);
  console.log(`Updated ${path.relative(ROOT, PACKS_JSON_PATH)} (${Object.keys(stagePacks).length} stages).`);
}
