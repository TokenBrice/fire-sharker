// For every stage: every enemy id the content can spawn (waves + boss phases/summons + linked turrets),
// and which pack provides its v8 sprite under eager loading; flag any whose pack is not core/stage-mounted.
import path from 'node:path';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { installTsHooks } from '../../../../../tools/tilegen/stage/core.mjs';
const ROOT = process.cwd();
installTsHooks(ROOT);
const { CONTENT_REGISTRY: R } = await import(pathToFileURL(path.join(ROOT, 'src/content/registry.ts')).href);
const P = JSON.parse(readFileSync(path.join(ROOT, 'assets/sprites/packs.json'), 'utf8'));
const owners = new Map();
for (const line of readFileSync(process.argv[2], 'utf8').trim().split('\n')) { const [dir, id] = line.trim().split(/\s+/); owners.set(id, dir); }
const src = readFileSync(path.join(ROOT, 'src/render/renderer.ts'), 'utf8');
const s0 = src.indexOf('export const ENEMY_SPRITES'); const es = {};
for (const m of src.slice(s0, src.indexOf('};', s0)).matchAll(/(enemy_[a-z0-9_]+): '([a-z0-9_]+)'/g)) es[m[1]] = m[2];
const collect = (o, out = new Set()) => { if (typeof o === 'string') { if (o.startsWith('enemy_')) out.add(o); } else if (Array.isArray(o)) o.forEach((x) => collect(x, out)); else if (o && typeof o === 'object') Object.values(o).forEach((v) => collect(v, out)); return out; };
console.log('registry keys:', Object.keys(R).join(','));
console.log('bosses:', Object.keys(R.bosses).length, 'classicBosses?', Object.keys(R.classicBosses ?? {}).length);
const secs = [...Object.entries(R.sectors), ...Object.entries(R.classicSectors ?? {})];
for (const [sid, def] of secs) {
  const ids = collect(def);
  const boss = R.bosses[def.bossId] ?? (R.classicBosses ?? {})[def.bossId];
  if (!R.bosses[def.bossId]) console.log(`  !! ${sid} bossId ${def.bossId} not in R.bosses (in classicBosses: ${!!boss})`);
  if (boss) collect(boss, ids);
  const mounted = new Set([...P.corePacks, ...(P.stagePacks[sid] ?? [])]);
  const bad = [];
  for (const e of ids) {
    if (!R.enemies[e]) continue;
    const spr = es[e] ?? e; const o = owners.get(spr); const w = owners.get('wreck:' + e);
    if (o && !mounted.has(o)) bad.push(`${e}(sprite ${spr} in ${o})`);
    if (w && !mounted.has(w)) bad.push(`${e}(wreck in ${w})`);
  }
  console.log(`${sid.padEnd(28)} enemies=${ids.size} boss=${def.bossId} unmounted: ${bad.join(' ') || '-'}`);
}
