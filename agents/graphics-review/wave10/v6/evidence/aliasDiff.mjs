// Compare the eager (all 45 packs) legacy-id alias map against each stage's lazy (core + stage) alias map.
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import path from 'node:path';
const ROOT = process.cwd();
const P = JSON.parse(readFileSync(path.join(ROOT, 'assets/sprites/packs.json'), 'utf8'));
const mf = {};
for (const dir of P.packs) {
  const d = path.join(ROOT, 'assets/sprites', dir);
  if (!existsSync(d)) continue;
  const js = readdirSync(d).filter((f) => f.endsWith('.json'));
  if (!js.length) continue;
  const m = JSON.parse(readFileSync(path.join(d, js.includes('manifest.json') ? 'manifest.json' : js[0]), 'utf8'));
  if (m.version === 1) mf[dir] = m;
}
const enemyIds = new Set([...readFileSync(path.join(ROOT, 'src/content/enemies.ts'), 'utf8').matchAll(/\b(enemy_[a-z0-9_]+)\b/g)].map((x) => x[1]));
function resolve(dirs) {
  const aliases = new Map(), wrecks = new Map(), owner = new Map();
  for (const dir of dirs) {
    const m = mf[dir]; if (!m) continue;
    const ids = new Set(m.sprites.map((s) => s.id));
    for (const d of m.dirSets ?? []) {
      if (typeof d.base !== 'string' || typeof d.replaces !== 'string') continue;
      let ok = true; for (let k = 0; k < d.count; k++) if (!ids.has(`${d.base}_d${String(k).padStart(2, '0')}`)) ok = false;
      if (!ok) continue; aliases.set(d.replaces, d.base); owner.set(d.replaces, dir);
    }
    for (const s of m.sprites) {
      if (typeof s.replaces === 'string') { aliases.set(s.replaces, s.id); owner.set(s.replaces, dir); }
      if (typeof s.wreckOf === 'string') {
        if (enemyIds.has(s.wreckOf)) { wrecks.set(s.wreckOf, s.id); owner.set('wreck:' + s.wreckOf, dir); }
        else { aliases.set(s.wreckOf, s.id); owner.set(s.wreckOf, dir); }
      }
    }
  }
  return { aliases, wrecks, owner };
}
const order = (l) => [...l].sort((a, b) => P.packs.indexOf(a) - P.packs.indexOf(b));
const full = resolve(P.packs);
const out = {};
for (const [sid, dirs] of Object.entries(P.stagePacks)) {
  const st = resolve(order([...P.corePacks, ...dirs]));
  const missing = [], changed = [];
  for (const [k, v] of full.aliases) {
    if (!st.aliases.has(k)) missing.push(`${k}<-${full.owner.get(k)}`);
    else if (st.aliases.get(k) !== v) changed.push(`${k}: eager ${v}(${full.owner.get(k)}) lazy ${st.aliases.get(k)}(${st.owner.get(k)})`);
  }
  const wm = [];
  for (const [k] of full.wrecks) if (!st.wrecks.has(k)) wm.push(k);
  out[sid] = { missing, changed, wrecksMissing: wm };
}
if (process.argv[2] === '--owners') { for (const [k, v] of full.owner) console.log(v.padEnd(22), k); process.exit(0); }
const SHARED=/^(s2-ground|s2-air|c-fort|c-rail|c-seaair|c-small|core-a|c1-boss|s2-boss)$/;
if (process.argv[2]==="--shared"){for (const [s,r] of Object.entries(out)){const m=r.missing.filter(x=>SHARED.test(x.split("<-")[1]));console.log("== "+s+" ("+m.length+")\n  "+m.join(" ")+"\n  wrecks: "+r.wrecksMissing.join(" "));}process.exit(0);}
for (const [s, r] of Object.entries(out)) {
  console.log(`== ${s}: ${r.missing.length} unaliased, ${r.changed.length} re-targeted, ${r.wrecksMissing.length} wrecks`);
  if (r.changed.length) console.log('  CHANGED:', r.changed.join('\n           '));
}
