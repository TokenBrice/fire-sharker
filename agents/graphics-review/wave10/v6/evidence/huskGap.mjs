// Stages where an enemy's legacy husk (livingWorld.huskKindForEnemy) is owned by a pack the stage does not mount.
import path from 'node:path';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { installTsHooks } from '../../../../../tools/tilegen/stage/core.mjs';
const ROOT = process.cwd(); installTsHooks(ROOT);
const { CONTENT_REGISTRY: R } = await import(pathToFileURL(path.join(ROOT, 'src/content/registry.ts')).href);
const P = JSON.parse(readFileSync(path.join(ROOT, 'assets/sprites/packs.json'), 'utf8'));
const owners = new Map(readFileSync(process.argv[2], 'utf8').trim().split('\n').map((l) => l.trim().split(/\s+/).reverse()));
const lw = readFileSync(path.join(ROOT, 'src/render/livingWorld.ts'), 'utf8');
const fn = lw.slice(lw.indexOf('switch', lw.indexOf("case 'enemy_infantry_squad'") - 400), lw.indexOf('huskKindForFallbackSize'));
const husk = {}; let pend = [];
for (const line of fn.split('\n')) { const c = line.match(/case '(enemy_[a-z0-9_]+)'/); if (c) pend.push(c[1]); const r = line.match(/return '([a-z0-9_]+)'/); if (r) { for (const e of pend) husk[e] = r[1]; pend = []; } }
const collect = (o, out = new Set()) => { if (typeof o === 'string') { if (o.startsWith('enemy_')) out.add(o); } else if (Array.isArray(o)) o.forEach((x) => collect(x, out)); else if (o && typeof o === 'object') Object.values(o).forEach((v) => collect(v, out)); return out; };
console.log("husk map entries", Object.keys(husk).length, husk.enemy_slag_minelayer, husk.enemy_supply_convoy_truck);
for (const [sid, def] of [...Object.entries(R.sectors), ...Object.entries(R.classicSectors)]) {
  const ids = collect(def); if (R.bosses[def.bossId]) collect(R.bosses[def.bossId], ids);
  const mounted = new Set([...P.corePacks, ...P.stagePacks[sid]]);
  const gaps = [...ids].filter((e) => husk[e] && husk[e] !== 'none' && owners.get(husk[e]) && !mounted.has(owners.get(husk[e]))).map((e) => `${e}->${husk[e]}(${owners.get(husk[e])})`);
  console.log(sid.padEnd(28), gaps.join(' ') || '-');
}
