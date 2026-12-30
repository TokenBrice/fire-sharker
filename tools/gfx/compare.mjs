#!/usr/bin/env node
// Side-by-side board (one self-contained HTML file, relative image paths) of our captures vs reference frames, with metric rows.
//   pnpm gfx:compare -- --ours agents/graphics-review/captures/baseline --ref <ref dir> [--match mid-canvas] [--ref-match demo]
//     [--pairs classic-s2-mid:fireshark_md_demo_3,...] [--out <ours dir>/board.html] [--title "..."]
// Without --pairs, every ours file containing --match is paired with the reference frames in name order, cycling. The reference
// frames stay where they are (never copied); the HTML points at them with relative paths, so keep the board on the same machine.
import { readdirSync, writeFileSync } from 'node:fs';
import { basename, join, relative, resolve } from 'node:path';
import { isMain } from './cli.mjs';
import { METRIC_HEADERS, computeMetrics, loadPlayfield, metricCells } from './metrics.mjs';

if (isMain(import.meta.url, { values: ['--ours', '--ref', '--match', '--ref-match', '--pairs', '--out', '--title'] })) {
  const args = process.argv.slice(2).filter((a) => a !== '--'), o = { match: 'mid-canvas', 'ref-match': 'demo', title: 'Ours vs reference' };
  for (let i = 0; i < args.length; i++) if (args[i].startsWith('--')) o[args[i].slice(2)] = args[++i];
  if (!o.ours || !o.ref) { console.error('usage: gfx:compare -- --ours <dir> --ref <dir> [--match s] [--ref-match s] [--pairs a:b,...] [--out file.html]'); process.exit(2); }
  const oursDir = resolve(o.ours), refDir = resolve(o.ref), out = resolve(o.out ?? join(oursDir, 'board.html'));
  const list = (dir, s) => readdirSync(dir).filter((f) => f.endsWith('.png') && f.includes(s)).sort();
  let pairs;
  if (o.pairs !== undefined) {
    pairs = String(o.pairs).split(',').map((p) => {
      const parts = p.split(':');
      // File stems inside --ours and --ref, never paths.
      if (parts.length !== 2 || parts.some((stem) => !/^[\w.-]+$/.test(stem) || stem.includes('..'))) {
        console.error(`invalid --pairs entry '${p}' (expected oursStem:refStem)`);
        process.exit(2);
      }
      const [a, b] = parts;
      return [`${a}-canvas.png`, `${b}.png`];
    });
  } else {
    const oursFiles = list(oursDir, o.match), refFiles = list(refDir, o['ref-match']);
    if (!oursFiles.length || !refFiles.length) throw new Error(`nothing to pair (ours: ${oursFiles.length}, ref: ${refFiles.length})`);
    pairs = oursFiles.map((f, i) => [f, refFiles[i % refFiles.length]]);
  }

  const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const row = (label, m) => `<tr><th>${esc(label)}</th>${metricCells(m).map((c) => `<td>${c}</td>`).join('')}</tr>`;
  const rel = (dir, f) => relative(join(out, '..'), join(dir, f)).split('\\').join('/');
  const sections = pairs.map(([a, b]) => {
    const mo = computeMetrics(loadPlayfield(join(oursDir, a), 'ours')), mr = computeMetrics(loadPlayfield(join(refDir, b), 'ref'));
    return `<section><div class="pair"><figure><img src="${esc(rel(oursDir, a))}"><figcaption>OURS ${esc(basename(a, '.png'))}</figcaption></figure>
<figure><img src="${esc(rel(refDir, b))}"><figcaption>REFERENCE ${esc(basename(b, '.png'))}</figcaption></figure></div>
<table><tr><th></th>${METRIC_HEADERS.map((h) => `<th>${esc(h)}</th>`).join('')}</tr>${row('ours', mo)}${row('ref', mr)}</table></section>`;
  });
  writeFileSync(out, `<!doctype html><meta charset="utf-8"><title>${esc(o.title)}</title>
<style>body{background:#16181d;color:#d8dbe2;font:13px system-ui;margin:16px}.pair{display:flex;gap:12px;align-items:flex-start}
figure{margin:0}img{display:block;height:520px;image-rendering:pixelated;background:#000}figcaption{padding:4px 0;color:#9aa0ad}
section{margin-bottom:28px}table{border-collapse:collapse;margin-top:6px}th,td{padding:2px 8px;text-align:right;border-bottom:1px solid #2c303a}th:first-child{text-align:left}</style>
<h1>${esc(o.title)}</h1>${sections.join('\n')}\n`);
  console.log(`${pairs.length} pairs -> ${out}`);
}
