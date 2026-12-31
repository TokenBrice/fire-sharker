#!/usr/bin/env node
// Fire Sharker v0.8 — Generate `corePacks` and `stagePacks` in `assets/sprites/packs.json`
// from stage definitions, boss definitions (including phase spawnEvents and summons),
// enemy sprite / split-turret / husk / wreckOf mappings, tile-kit landmark registrations,
// and pack manifests.
//
// Usage:
//   node tools/spritegen/genStagePacks.mjs           # updates assets/sprites/packs.json
//   node tools/spritegen/genStagePacks.mjs --check   # exits non-zero if packs.json is out of date
//   node tools/spritegen/genStagePacks.mjs --print   # prints summary without writing
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const PACKS_JSON_PATH = path.join(ROOT, 'assets', 'sprites', 'packs.json');

/** Packs always loaded into the permanent Core atlas (player planes + pickups/small scouts). */
export const CORE_PACKS = ['v7-planes-jets', 'v7-planes-props', 's2-small'];

/** Boss pack directory for each sector (matching `src/render/bossVisuals*.ts`). */
export const SECTOR_BOSS_PACK = {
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
  sec_7_volcanic_caldera: 'core-s7-boss',
  sec_8_tempest_trench: 'core-s8-boss',
  sec_9_iron_bastion: 'core-s9-boss',
  sec_10_apex_overlord: 'core-s10-boss',
};

/** Shutter-bunker poses drawn dynamically in pipeline/unitRenderer.ts based on shutter cadence. */
export const SHUTTER_POSE_SPRITES = {
  enemy_shutter_bunker: ['enemy_bunker_closed', 'enemy_bunker_half', 'enemy_bunker_open'],
  enemy_desert_shutter_bunker: [
    'enemy_desert_bunker_closed',
    'enemy_desert_bunker_half',
    'enemy_desert_bunker_open',
  ],
};

/** Extract a balanced `{ ... }` or `[ ... ]` block starting at `openIdx` (skipping strings and comments). */
function extractBalancedBlock(src, openIdx, openChar, closeChar) {
  let depth = 0;
  let inStr = null;
  for (let i = openIdx; i < src.length; i++) {
    const ch = src[i];
    const next = src[i + 1];
    if (inStr) {
      if (ch === '\\') {
        i++;
        continue;
      }
      if (ch === inStr) inStr = null;
      continue;
    }
    if (ch === '/' && next === '/') {
      i = src.indexOf('\n', i + 2);
      if (i < 0) return src.slice(openIdx);
      continue;
    }
    if (ch === '/' && next === '*') {
      const end = src.indexOf('*/', i + 2);
      if (end < 0) return src.slice(openIdx);
      i = end + 1;
      continue;
    }
    if (ch === "'" || ch === '"' || ch === '`') {
      inStr = ch;
      continue;
    }
    if (ch === openChar) depth++;
    else if (ch === closeChar) {
      depth--;
      if (depth === 0) return src.slice(openIdx, i + 1);
    }
  }
  throw new Error(`Unclosed ${openChar}...${closeChar} block starting at index ${openIdx}`);
}

// A moved declaration must fail here, before a partial pack list can be written.
function requiredIndex(src, token, from, name) {
  const index = src.indexOf(token, from);
  if (index < 0) throw new Error(`genStagePacks: missing "${token}" while reading ${name}`);
  return index;
}

function readTable(file, name, array = false) {
  const src = readFileSync(path.join(ROOT, file), 'utf8');
  const decl = new RegExp(`^(?:export )?const ${name}\\b[^=;]*=\\s*`, 'm').exec(src);
  if (!decl) throw new Error(`genStagePacks: missing declaration for ${name} in ${file}`);
  const start = decl.index + decl[0].length;
  const open = array ? '[' : '{';
  if (src[start] !== open) throw new Error(`genStagePacks: expected "${open}" after ${name} assignment in ${file}`);
  return extractBalancedBlock(src, start, open, array ? ']' : '}');
}

function nonEmpty(out, name) {
  if (!Object.keys(out).length) throw new Error(`genStagePacks: parsed no entries from ${name}`);
  return out;
}

/** Parse `ENEMY_SPRITES` (enemyId -> legacy sprite id) from pipeline/renderHelpers.ts. */
export function readEnemySpriteMap() {
  const block = readTable('src/render/pipeline/renderHelpers.ts', 'ENEMY_SPRITES');
  const out = {};
  for (const m of block.matchAll(/(enemy_[a-z0-9_]+)\s*:\s*'([a-z0-9_]+)'/g)) {
    out[m[1]] = m[2];
  }
  return nonEmpty(out, 'ENEMY_SPRITES');
}

/** Parse `ENEMY_SPLIT_TURRETS` (enemyId -> turret sprite id) from pipeline/renderHelpers.ts. */
export function readEnemySplitTurretMap() {
  const block = readTable('src/render/pipeline/renderHelpers.ts', 'ENEMY_SPLIT_TURRETS');
  const out = {};
  for (const m of block.matchAll(/(enemy_[a-z0-9_]+)\s*:\s*\{\s*id:\s*'([a-z0-9_]+)'/g)) {
    out[m[1]] = m[2];
  }
  return nonEmpty(out, 'ENEMY_SPLIT_TURRETS');
}

/** Parse rig turret / linkedTurret / pulse / bank sprite ids per enemy from `V8_UNIT_RIGS` in v8Packs.ts. */
export function readV8UnitRigSpriteTargets() {
  const block = readTable('src/render/sprites/v8Packs.ts', 'V8_UNIT_RIGS');
  const out = {};
  let i = 1;
  while (i < block.length - 1) {
    const m = block.slice(i).match(/\b(enemy_[a-z0-9_]+)\s*:\s*\{/);
    if (!m || m.index === undefined) break;
    const eid = m[1];
    const objStart = i + m.index + m[0].length - 1;
    const entryBlock = extractBalancedBlock(block, objStart, '{', '}');
    const targets = [];
    const turret = entryBlock.match(/\bturret\s*:\s*'([a-z0-9_]+)'/);
    if (turret) targets.push(turret[1]);
    const linked = entryBlock.match(/\blinkedTurret\s*:\s*'([a-z0-9_]+)'/);
    if (linked) targets.push(linked[1]);
    const pulse = entryBlock.match(/\bpulse\s*:\s*\{[^}]*base\s*:\s*'([a-z0-9_]+)'[^}]*count\s*:\s*(\d+)/);
    if (pulse) {
      const count = Number(pulse[2]);
      for (let k = 0; k < count; k++) targets.push(`${pulse[1]}${k}`);
    }
    const bank = entryBlock.match(/\bbank\s*:\s*\{[^}]*from\s*:\s*'([a-z0-9_]+)'[^}]*base\s*:\s*'([a-z0-9_]+)'/);
    if (bank) {
      targets.push(bank[1], `${bank[2]}bp1`, `${bank[2]}bm1`);
    }
    if (targets.length > 0) out[eid] = targets;
    i = objStart + entryBlock.length;
  }
  return nonEmpty(out, 'V8_UNIT_RIGS');
}

/** Parse `huskKindForEnemyId` (enemyId -> legacy husk sprite id or `'none'`) from groundAftermath.ts. */
export function readEnemyHuskMap() {
  const src = readFileSync(path.join(ROOT, 'src/render/livingWorld/groundAftermath.ts'), 'utf8');
  const name = 'huskKindForEnemyId';
  const decl = requiredIndex(src, `export function ${name}`, 0, name);
  const switchIdx = requiredIndex(src, 'switch', decl, name);
  const open = requiredIndex(src, '{', switchIdx, name);
  const body = extractBalancedBlock(src, open, '{', '}');
  const out = {};
  let pending = [];
  for (const line of body.split('\n')) {
    const caseMatch = line.match(/case\s+'(enemy_[a-z0-9_]+)'\s*:/);
    if (caseMatch) pending.push(caseMatch[1]);
    const retMatch = line.match(/return\s+'([a-z0-9_]+)'\s*;/);
    if (retMatch && pending.length > 0) {
      for (const eid of pending) out[eid] = retMatch[1];
      pending = [];
    }
  }
  return nonEmpty(out, name);
}

/** Parse landmark pack directory per sector from `BUILTIN_KITS` in `src/render/terrain/stageTiles/registry.ts`. */
export function readLandmarkPacksBySector() {
  const arrBody = readTable('src/render/terrain/stageTiles/registry.ts', 'BUILTIN_KITS', true);
  const out = {};
  let depth = 0;
  let inStr = null;
  for (let i = 1; i < arrBody.length - 1; i++) {
    const ch = arrBody[i];
    const next = arrBody[i + 1];
    if (inStr) {
      if (ch === '\\') {
        i++;
        continue;
      }
      if (ch === inStr) inStr = null;
      continue;
    }
    if (ch === '/' && next === '/') {
      i = arrBody.indexOf('\n', i + 2);
      if (i < 0) break;
      continue;
    }
    if (ch === '/' && next === '*') {
      const end = arrBody.indexOf('*/', i + 2);
      if (end < 0) break;
      i = end + 1;
      continue;
    }
    if (ch === "'" || ch === '"' || ch === '`') {
      inStr = ch;
      continue;
    }
    if (ch === '{' && depth === 0) {
      const kitBlock = extractBalancedBlock(arrBody, i, '{', '}');
      const secMatch = kitBlock.match(/sectorId\s*:\s*'([a-z0-9_]+)'/);
      const lmDecl = kitBlock.indexOf('landmarks:');
      if (secMatch && lmDecl >= 0) {
        const lmOpen = requiredIndex(kitBlock, '{', lmDecl, 'BUILTIN_KITS landmarks');
        const lmBlock = extractBalancedBlock(kitBlock, lmOpen, '{', '}');
        const lmMatch = lmBlock.match(/assets\/sprites\/([a-z0-9_-]+)\/landmarks\.png/);
        if (lmMatch) out[secMatch[1]] = lmMatch[1];
      }
      i += kitBlock.length - 1;
    } else if (ch === '{') {
      depth++;
    } else if (ch === '}') {
      depth--;
    }
  }
  return nonEmpty(out, 'BUILTIN_KITS');
}

/** Read all existing pack manifests in `packs.json` order. */
export function loadAllManifests(packList) {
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
function collectEnemyIdsRecursive(obj, out = new Set()) {
  if (typeof obj === 'string') {
    if (obj.startsWith('enemy_')) out.add(obj);
    return out;
  }
  if (Array.isArray(obj)) {
    for (const item of obj) collectEnemyIdsRecursive(item, out);
    return out;
  }
  if (obj && typeof obj === 'object') {
    for (const v of Object.values(obj)) collectEnemyIdsRecursive(v, out);
  }
  return out;
}

/**
 * Collect every enemy id that `sectorDef` or its boss can spawn:
 *  - Timeline wave spawnEvents and variants
 *  - Boss `phases` and `enragePhases` (`spawnEvents` and `summons` explicitly)
 *  - Linked turret mounts (`enemy_heavy_turret` welded onto cruisers / landships)
 */
export function collectSectorEnemyIds(sectorDef, bosses) {
  const enemyIds = collectEnemyIdsRecursive(sectorDef);
  const boss = sectorDef.bossId ? bosses[sectorDef.bossId] : undefined;
  if (boss) {
    const allPhases = [...(boss.phases ?? []), ...(boss.enragePhases ?? [])];
    for (const phase of allPhases) {
      for (const ev of phase.spawnEvents ?? []) {
        if (typeof ev.enemyId === 'string') enemyIds.add(ev.enemyId);
        collectEnemyIdsRecursive(ev, enemyIds);
      }
      for (const summon of phase.summons ?? []) {
        if (typeof summon.enemyId === 'string') enemyIds.add(summon.enemyId);
      }
    }
    collectEnemyIdsRecursive(boss, enemyIds);
  }
  if (enemyIds.has('enemy_heavy_cruiser') || enemyIds.has('enemy_heavy_landship')) {
    enemyIds.add('enemy_heavy_turret');
  }
  return enemyIds;
}

export function formatPacksJson(raw, corePacks, stagePacks) {
  const next = {
    note: 'v0.8 sprite packs. Each directory holds a manifest (schema v1) and its PNG. corePacks load once at boot; stagePacks load lazily per stage (generated by tools/spritegen/genStagePacks.mjs).',
    packs: raw.packs,
    corePacks,
    stagePacks,
  };
  return `${JSON.stringify(next, null, 2)}\n`;
}

async function loadContentRegistry() {
  if (!process.env.VITEST) {
    const { installTsHooks } = await import('../tilegen/stage/core.mjs');
    installTsHooks(ROOT);
  }
  const contentMod = await import(pathToFileURL(path.join(ROOT, 'src/content/registry.ts')).href);
  return contentMod.CONTENT_REGISTRY;
}

export async function computeStagePackMap(registryOverride) {
  const raw = JSON.parse(readFileSync(PACKS_JSON_PATH, 'utf8'));
  const packList = raw.packs;
  const packOrder = new Map(packList.map((p, i) => [p, i]));
  const manifests = loadAllManifests(packList);

  // Build reverse index: legacy sprite id / wreckOf target / raw sprite id -> winning pack (later pack wins)
  const targetToPack = new Map();
  const wreckToPack = new Map();
  const spriteIdToPack = new Map();
  for (const { dir, manifest } of manifests) {
    for (const d of manifest.dirSets ?? []) {
      if (typeof d.replaces === 'string') targetToPack.set(d.replaces, dir);
    }
    for (const s of manifest.sprites ?? []) {
      spriteIdToPack.set(s.id, dir);
      if (typeof s.replaces === 'string') targetToPack.set(s.replaces, dir);
      if (typeof s.wreckOf === 'string') wreckToPack.set(s.wreckOf, dir);
    }
  }

  const enemySprites = readEnemySpriteMap();
  const splitTurrets = readEnemySplitTurretMap();
  const unitRigs = readV8UnitRigSpriteTargets();
  const enemyHusks = readEnemyHuskMap();
  const landmarkPacks = readLandmarkPacksBySector();
  const CONTENT_REGISTRY = registryOverride ?? (await loadContentRegistry());
  const { enemies: ENEMIES, bosses: BOSSES } = CONTENT_REGISTRY;

  const coreSet = new Set(CORE_PACKS);
  const allSectors = [
    ...Object.entries(CONTENT_REGISTRY.sectors),
    ...Object.entries(CONTENT_REGISTRY.classicSectors ?? {}),
  ];

  const resolvePackForTarget = (id) => targetToPack.get(id) ?? spriteIdToPack.get(id);

  const stagePacks = {};
  for (const [sectorId, sectorDef] of allSectors) {
    const needed = new Set();

    // 1. Stage boss pack
    if (SECTOR_BOSS_PACK[sectorId]) needed.add(SECTOR_BOSS_PACK[sectorId]);

    // 2. Stage landmark pack
    if (landmarkPacks[sectorId]) needed.add(landmarkPacks[sectorId]);

    // 3. Collect all enemy ids spawned in the sector + its boss (including boss summons & linked turrets)
    const enemyIds = collectSectorEnemyIds(sectorDef, BOSSES);

    // Resolve each enemy id's primary sprite, shutter poses, turrets, rig frames, per-enemy wreck, and legacy husk
    for (const eid of enemyIds) {
      if (!ENEMIES[eid]) continue;
      const spriteId = enemySprites[eid] ?? eid;
      const pPrimary = resolvePackForTarget(spriteId);
      if (pPrimary) needed.add(pPrimary);

      for (const poseId of SHUTTER_POSE_SPRITES[eid] ?? []) {
        const pPose = resolvePackForTarget(poseId);
        if (pPose) needed.add(pPose);
      }

      const turretId = splitTurrets[eid];
      if (turretId) {
        const pTurret = resolvePackForTarget(turretId);
        if (pTurret) needed.add(pTurret);
      }

      for (const rigTarget of unitRigs[eid] ?? []) {
        const pRig = resolvePackForTarget(rigTarget);
        if (pRig) needed.add(pRig);
      }

      // Per-enemy wreck (`"wreckOf": "<enemyId>"`)
      const pEnemyWreck = wreckToPack.get(eid);
      if (pEnemyWreck) needed.add(pEnemyWreck);

      // Legacy husk (`livingWorld.huskKindForEnemyId(eid)` -> `"wreckOf": "<huskId>"` or `"replaces": "<huskId>"`)
      const huskKind = enemyHusks[eid];
      if (huskKind && huskKind !== 'none') {
        const pHusk = wreckToPack.get(huskKind) ?? resolvePackForTarget(huskKind);
        if (pHusk) needed.add(pHusk);
      }
    }

    // 4. Sector 1 decorative freight train (`train_loco`, `train_flatcar_*`)
    if (sectorId === 'sec_1_emerald_foothills') {
      for (const trainId of ['train_loco', 'train_flatcar_0', 'train_flatcar_1']) {
        const tp = resolvePackForTarget(trainId);
        if (tp) needed.add(tp);
      }
    }

    // Remove packs already guaranteed by corePacks, and preserve canonical packs.json order
    const stageList = [...needed]
      .filter((p) => !coreSet.has(p) && packOrder.has(p))
      .sort((a, b) => packOrder.get(a) - packOrder.get(b));
    stagePacks[sectorId] = stageList;
  }

  const corePacks = [...CORE_PACKS];
  const formatted = formatPacksJson(raw, corePacks, stagePacks);
  return { raw, corePacks, stagePacks, formatted };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const args = new Set(process.argv.slice(2));
  const { corePacks, stagePacks, formatted } = await computeStagePackMap();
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
