// Dead-export scan: value exports in src/ (render + ui + app) with zero references outside their own file in src/.
// Reports "src-dead" (no src reference; may still be imported by tests/tools) and "fully-dead" (no reference anywhere).
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
const ROOT = process.cwd();
const walk = (d, out = []) => { for (const f of readdirSync(d)) { const p = join(d, f); const s = statSync(p); if (s.isDirectory()) { if (f !== 'node_modules') walk(p, out); } else if (/\.(ts|tsx|mjs|js)$/.test(f)) out.push(p); } return out; };
const src = walk(join(ROOT, 'src')); const other = [...walk(join(ROOT, 'tests')), ...walk(join(ROOT, 'tools'))];
const text = new Map([...src, ...other].map((p) => [p, readFileSync(p, 'utf8')]));
const scope = process.argv[2] ?? 'src/render';
const rows = [];
for (const f of src.filter((p) => relative(ROOT, p).startsWith(scope))) {
  const t = text.get(f);
  for (const m of t.matchAll(/^export (?:async )?(?:function\*?|const|let|class|enum) ([A-Za-z0-9_$]+)/gm)) {
    const name = m[1]; const re = new RegExp(`\\b${name.replace('$', '\\$')}\\b`);
    const inSrc = src.some((p) => p !== f && re.test(text.get(p)));
    if (inSrc) continue;
    const inOwn = (t.match(new RegExp(`\\b${name.replace('$', '\\$')}\\b`, 'g')) ?? []).length > 1;
    const inOther = other.filter((p) => re.test(text.get(p))).map((p) => relative(ROOT, p));
    const line = t.slice(0, m.index).split('\n').length;
    rows.push({ file: relative(ROOT, f), line, name, usedInOwnFile: inOwn, testsOrTools: inOther.length });
  }
}
for (const r of rows) console.log(`${r.testsOrTools ? 'src-dead ' : 'FULLY-DEAD'} ${r.file}:${r.line} ${r.name}${r.usedInOwnFile ? ' (used internally)' : ''}${r.testsOrTools ? ` [${r.testsOrTools} test/tool refs]` : ''}`);
console.log(`total ${rows.length}, fully dead ${rows.filter((r) => !r.testsOrTools).length}`);
