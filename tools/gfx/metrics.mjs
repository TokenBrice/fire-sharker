#!/usr/bin/env node
// Per-frame colour/value metrics (plan §3.3), pure JS. Port of agents/graphics-review/tmp/metrics.py.
//   node tools/gfx/metrics.mjs <dir|png>... [--ref <dir> [--ref-match demo]] [--match canvas] [--summary] [--md out.md] [--json out.json] [--assert [--lit]] [--paired|--terrain-only]
// Ours: canvas PNGs are resampled (nearest) to the logical 270x360 playfield, macro block 18 px (1/15 width).
// --ref frames are original Mega Drive captures: 4x-scaled 320x224, playfield = left 240 native cols, bottom caption
// rows dropped -> 240x210 native, macro block 16 px (also 1/15 width), so "macro" means the same world size.
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { isMain } from './cli.mjs';
import { readPng, resampleNearest } from './png.mjs';

export const LOGICAL_W = 270, LOGICAL_H = 360;
const BLOCKS_ACROSS = 15;

const pct = (sorted, p) => {
  const x = p * (sorted.length - 1), lo = Math.floor(x), hi = Math.ceil(x);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (x - lo);
};
const mean = (a) => {
  if (!a.length) return 0;
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i];
  return s / a.length;
};
const std = (a) => {
  if (!a.length) return 0;
  const m = mean(a);
  let s = 0;
  for (let i = 0; i < a.length; i++) s += (a[i] - m) ** 2;
  return Math.sqrt(s / a.length);
};

/** Population std of block means (macro) and mean in-block std (micro) of channel `ch` (Float32Array, w*h). */
function blockStats(ch, w, h, b, mask) {
  const means = [], stds = [];
  for (let by = 0; by + b <= h; by += b) {
    blocks: for (let bx = 0; bx + b <= w; bx += b) {
      let s = 0, s2 = 0;
      for (let y = by; y < by + b; y++) for (let x = bx; x < bx + b; x++) {
        if (mask?.[y * w + x]) continue blocks;
        const v = ch[y * w + x]; s += v; s2 += v * v;
      }
      const n = b * b, m = s / n;
      means.push(m); stds.push(Math.sqrt(Math.max(0, s2 / n - m * m)));
    }
  }
  return { macro: std(means), micro: mean(stds), blocks: means.length };
}

/**
 * img: {width,height,data RGBA}. opts.block overrides the macro block size (default round(width/15)).
 * opts.mask: optional Uint8Array(w*h), 1 excludes the pixel from colour stats and its entire block from texture stats.
 */
export function computeMetrics(img, opts = {}) {
  const { width: w, height: h, data } = img, n = w * h;
  const b = opts.block ?? Math.max(1, Math.round(w / BLOCKS_ACROSS));
  if (opts.mask && opts.mask.length !== n) throw new Error('mask must match playfield dimensions');
  const S = new Float32Array(n), V = new Float32Array(n), op1 = new Float32Array(n), op2 = new Float32Array(n);
  const bins = new Uint32Array(512), uniq = new Set(), keptS = new Float32Array(n), keptV = new Float32Array(n);
  let above = 0, kept = 0;
  for (let i = 0; i < n; i++) {
    const r = data[i * 4] / 255, g = data[i * 4 + 1] / 255, bl = data[i * 4 + 2] / 255;
    const mx = Math.max(r, g, bl), mn = Math.min(r, g, bl);
    S[i] = mx > 0 ? (mx - mn) / mx : 0; V[i] = mx; op1[i] = r - g; op2[i] = bl - (r + g) / 2;
    if (opts.mask && opts.mask[i]) continue;
    keptS[kept] = S[i]; keptV[kept] = V[i]; kept++;
    // Compared as integers: V is a float32, where 153 / 255 rounds to just above 0.6.
    if (Math.max(data[i * 4], data[i * 4 + 1], data[i * 4 + 2]) > 153) above++;
    bins[Math.floor(r * 7.999) * 64 + Math.floor(g * 7.999) * 8 + Math.floor(bl * 7.999)]++;
    uniq.add((data[i * 4] << 16) | (data[i * 4 + 1] << 8) | data[i * 4 + 2]);
  }
  if (!kept) throw new Error('no unmasked pixels');
  const sortedS = keptS.subarray(0, kept).sort();
  const sortedV = keptV.subarray(0, kept).sort();
  const sortedBins = Array.from(bins).sort((a, c) => c - a);
  let acc = 0, c95 = 0;
  while (c95 < 512 && acc / kept < 0.95) acc += sortedBins[c95++];
  const v = blockStats(V, w, h, b, opts.mask);
  if (opts.mask && !v.blocks) throw new Error('no unoccupied blocks');
  const c1 = blockStats(op1, w, h, b, opts.mask), c2 = blockStats(op2, w, h, b, opts.mask);
  return {
    meanS: mean(sortedS), p90S: pct(sortedS, 0.9), p05V: pct(sortedV, 0.05), p95V: pct(sortedV, 0.95), fracV60: above / kept,
    colors95: c95, uniqueColors: uniq.size, macroV: v.macro, microV: v.micro, ratio: v.macro / Math.max(v.micro, 1e-6),
    macroChroma: Math.hypot(c1.macro, c2.macro),
  };
}

// Changed pixels include filtered edges, shadows and translucent effects. No entity classification.
function combatDiagnostics(combat, terrain) {
  const mask = new Uint8Array(LOGICAL_W * LOGICAL_H);
  const block = LOGICAL_W / BLOCKS_ACROSS;
  const values = new Float32Array(mask.length);
  let changed = 0, delta = 0;
  const a = combat.data, b = terrain.data;
  for (let i = 0; i < mask.length; i++) {
    const j = 4 * i;
    const value = Math.max(b[j], b[j + 1], b[j + 2]);
    values[i] = value / 255;
    if (a[j] === b[j] && a[j + 1] === b[j + 1] && a[j + 2] === b[j + 2]) continue;
    mask[i] = 1;
    changed++;
    delta += Math.abs(Math.max(a[j], a[j + 1], a[j + 2]) - value);
  }
  const v = blockStats(values, LOGICAL_W, LOGICAL_H, block, mask);
  return {
    changedFraction: changed / mask.length,
    meanAbsDeltaV: changed ? delta / (255 * changed) : null,
    clearBlocks: v.blocks,
    background: v.blocks ? { macroV: v.macro, microV: v.micro } : null,
  };
}

export function loadPlayfield(path, kind) {
  const img = readPng(path);
  if (kind === 'ref') return resampleNearest(img, 240, 210, { x: 0, y: 0, w: 960, h: 840 });
  return resampleNearest(img, LOGICAL_W, LOGICAL_H);
}

// ── frame-type tags for --assert ────────────────────────────────────────────────────────────────────────────────
// type: mixed-land | open-sea | skip. Boss frames are skipped (the boss dominates the crop).
// bright: land biome expected to put >=20% of pixels above V 0.6. industrial: exempt from the S >= 0.45 rule.
// Edit this table as stages are judged by eye; frames not listed are 'skip'.
const STAGE_TAGS = {
  'classic-s1': { industrial: true }, 'classic-s2': { bright: true }, 'classic-s3': {}, 'classic-s4': { bright: true },
  'classic-s5': { industrial: true }, 'classic-s6': { bright: true }, 'classic-s7': { industrial: true }, 'classic-s8': {},
  'classic-s9': {}, 'classic-s10': { industrial: true },
  'core-s1': { bright: true }, 'core-s2': {}, 'core-s3': { industrial: true }, 'core-s4': { bright: true },
  'core-s5': { bright: true }, 'core-s6': { industrial: true },
  'core-s7': {}, 'core-s8': {}, 'core-s9': { industrial: true }, 'core-s10': { industrial: true },
};
// Frames that are (almost) all open water; judged by the sea rule. By-eye tags on the baseline captures.
const OPEN_SEA = new Set(['classic-s2-mid', 'classic-s3-start', 'classic-s3-mid', 'classic-s3-late',
  'classic-s8-start', 'classic-s8-mid', 'classic-s8-late', 'core-s2-start', 'core-s2-mid', 'core-s2-late']);

export function frameTag(name) {
  const m = /^((?:classic|core)-s\d+)-(start|mid|late|boss)/.exec(name);
  if (!m || m[2] === 'boss' || !STAGE_TAGS[m[1]]) return { type: 'skip' };
  return { ...STAGE_TAGS[m[1]], type: OPEN_SEA.has(`${m[1]}-${m[2]}`) ? 'open-sea' : 'mixed-land' };
}

/** Plan §3.3 tests 1-4 (frame-measurable parts) -> list of failure strings. */
// Default to strict pre-light palette checks for existing fixtures. Use --lit for
// post-lighting captures (including lit terrain), where shading adds RGB triples.
export function checkFrame(m, tag, lit = false) {
  const f = [];
  if (tag.type === 'skip') return f;
  if (!lit && m.uniqueColors > 512) f.push(`T4 unique colours ${m.uniqueColors} > 512`);
  if (tag.type === 'open-sea') {
    if (m.meanS < 0.65) f.push(`T1 sea S ${m.meanS.toFixed(4)} < 0.65`);
    return f;
  }
  if (m.p05V > 0.15) f.push(`T1 V p05 ${m.p05V.toFixed(4)} > 0.15`);
  if (m.p95V < 0.75) f.push(`T1 V p95 ${m.p95V.toFixed(4)} < 0.75`);
  if (tag.bright && m.fracV60 < 0.2) f.push(`T1 V>0.6 ${(m.fracV60 * 100).toFixed(4)}% < 20%`);
  if (!tag.industrial && m.meanS < 0.45) f.push(`T2 mean S ${m.meanS.toFixed(4)} < 0.45`);
  if (m.macroV < 0.18) f.push(`T3 macro σV ${m.macroV.toFixed(4)} < 0.18`);
  if (m.ratio < 1.5) f.push(`T3 macro/micro ${m.ratio.toFixed(4)} < 1.5`);
  return f;
}

const COLS = [['mean S', 'meanS', 2], ['S p90', 'p90S', 2], ['V p05', 'p05V', 2], ['V p95', 'p95V', 2], ['%V>0.6', 'fracV60', 'pct'],
  ['cols95', 'colors95', 0], ['uniq', 'uniqueColors', 0], ['macro σV', 'macroV', 3], ['micro σV', 'microV', 3], ['macro/micro', 'ratio', 2],
  ['chroma σ', 'macroChroma', 3]];
export const METRIC_HEADERS = COLS.map((c) => c[0]);
const fmt = (v, d) => (d === 'pct' ? `${(v * 100).toFixed(0)}%` : v.toFixed(d));
export const metricCells = (m) => COLS.map(([, k, d]) => fmt(m[k], d));
export function toMarkdown(rows) {
  const head = `| frame | ${COLS.map((c) => c[0]).join(' | ')} |`, sep = `|${'---|'.repeat(COLS.length + 1)}`;
  return [head, sep, ...rows.map((r) => `| ${r.name} | ${metricCells(r.metrics).join(' | ')} |`)].join('\n');
}

// Group means appended to the table (--summary). REF groups follow report C §0: demo 3-6 mixed land/sea, 1/2/7/8 open sea.
const REF_LAND = /demo_[3-6]$/, REF_SEA = /demo_[1278]$/;
const REPORT_C_SET = new Set([...Array.from({ length: 10 }, (_, i) => `classic-s${i + 1}-mid`), 'classic-s3-start', 'classic-s8-start', 'core-s1-mid']);
export function summaryRows(rows) {
  const groups = [
    ['MEAN ours, all non-boss frames', (r) => r.kind === 'ours' && !r.name.includes('-boss')],
    ['MEAN ours, report-C 13-frame set', (r) => REPORT_C_SET.has(r.name)],
    ['MEAN ours, tagged open-sea', (r) => r.kind === 'ours' && frameTag(r.name).type === 'open-sea'],
    ['MEAN ours, tagged mixed-land', (r) => r.kind === 'ours' && frameTag(r.name).type === 'mixed-land'],
    ['MEAN REF mixed land/sea (demo 3-6)', (r) => r.kind === 'ref' && REF_LAND.test(r.name)],
    ['MEAN REF open sea (demo 1,2,7,8)', (r) => r.kind === 'ref' && REF_SEA.test(r.name)],
  ];
  return groups.flatMap(([name, test]) => {
    const sel = rows.filter(test);
    if (!sel.length) return [];
    const metrics = Object.fromEntries(Object.keys(sel[0].metrics).map((k) => [k, mean(sel.map((r) => r.metrics[k]))]));
    return [{ name: `${name} (n=${sel.length})`, kind: 'mean', metrics }];
  });
}

function collect(inputs, match) {
  const out = [];
  for (const p of inputs) {
    if (statSync(p).isDirectory()) out.push(...readdirSync(p).filter((f) => f.endsWith('.png') && f.includes(match)).sort().map((f) => join(p, f)));
    else out.push(p);
  }
  return out;
}

/**
 * Problems that make `files` unfit for `--assert`, from the capture manifest next to them. A PNG the manifest does not
 * list is left over from an earlier run, and a listed one that is missing or a recorded failure means the run is not
 * complete. Directories without a manifest have nothing to check. `selects` tells which file names were asked for.
 */
export function manifestProblems(files, dirs, selects) {
  const problems = [];
  for (const dir of new Set([...dirs, ...files.map((f) => dirname(f))].map((d) => resolve(d)))) {
    const path = join(dir, 'manifest.json');
    if (!existsSync(path)) continue;
    const manifest = JSON.parse(readFileSync(path, 'utf8'));
    for (const failure of manifest.failures ?? []) problems.push(`${path} records a capture failure: ${failure}`);
    // Captures made before frames listed their files: derive the still images from the frame name.
    const listed = new Set((manifest.frames ?? []).flatMap((f) => f.files ?? [`${f.name}-canvas.png`, `${f.name}-terrain.png`]));
    for (const file of files) if (resolve(dirname(file)) === dir && !listed.has(basename(file))) problems.push(`${file} is not in ${path} (left over from an earlier capture?)`);
    if (!dirs.some((d) => resolve(d) === dir)) continue;
    for (const frame of manifest.frames ?? []) {
      for (const name of frame.files ?? []) if (selects(name) && !existsSync(join(dir, name))) problems.push(`${join(dir, name)} is listed in the manifest but missing`);
    }
  }
  return problems;
}

export function measureFiles(files, kind, paired = false) {
  return files.flatMap((file) => {
    const name = basename(file, '.png').replace(/-(canvas|terrain)$/, '');
    const img = loadPlayfield(file, kind);
    const scope = kind === 'ref' ? 'reference' : file.endsWith('-terrain.png') ? 'terrain' : 'composite';
    const row = { name, kind, scope, metrics: computeMetrics(img) };
    if (!paired) return [row];
    const terrain = loadPlayfield(file.replace(/-canvas\.png$/, '-terrain.png'), kind);
    row.combat = combatDiagnostics(img, terrain);
    return [row, { name, kind, scope: 'terrain', metrics: computeMetrics(terrain) }];
  });
}

function report(rows, summary) {
  const sections = [];
  for (const scope of ['composite', 'terrain', 'reference']) {
    const group = rows.filter((r) => r.scope === scope);
    if (!group.length) continue;
    sections.push(`### ${scope} — rendered RGB`, toMarkdown([...group, ...(summary ? summaryRows(group) : [])]));
  }
  const pairs = rows.filter((r) => r.combat);
  if (pairs.length) {
    sections.push('### Combat vs terrain — changed pixels and exposed background',
      ['| frame | changed RGB | changed mean absolute ΔV | clear blocks / 300 | clear macro σV | clear micro σV |',
        '|---|---|---|---|---|---|',
        ...pairs.map(({ name, combat: c }) => {
          const bg = c.background;
          return `| ${name} | ${(c.changedFraction * 100).toFixed(2)}% | ${c.meanAbsDeltaV?.toFixed(3) ?? 'n/a'} | ${c.clearBlocks} | ${bg?.macroV.toFixed(3) ?? 'n/a'} | ${bg?.microV.toFixed(3) ?? 'n/a'} |`;
        })].join('\n'));
  }
  return sections.join('\n\n');
}

const BOOL_FLAGS = ['--assert', '--lit', '--summary', '--paired', '--terrain-only'];
if (isMain(import.meta.url, { flags: BOOL_FLAGS, values: ['--ref', '--ref-match', '--match', '--md', '--json'], positionals: true })) {
  const args = process.argv.slice(2).filter((a) => a !== '--'), opt = {}, inputs = [];
  for (let i = 0; i < args.length; i++) {
    if (BOOL_FLAGS.includes(args[i])) opt[args[i].slice(2)] = true;
    else if (args[i].startsWith('--')) opt[args[i].slice(2)] = args[++i];
    else inputs.push(args[i]);
  }
  if (!inputs.length && (opt.assert || !opt.ref)) { console.error('no input: pass a capture directory or PNG files'); process.exit(2); }
  if (opt.paired && opt['terrain-only']) { console.error('choose --paired or --terrain-only'); process.exit(2); }
  const match = opt.match ?? (opt['terrain-only'] ? '-terrain.png' : 'canvas');
  const suffix = opt.paired ? '-canvas.png' : opt['terrain-only'] ? '-terrain.png' : '';
  const files = collect(inputs, match).filter((file) => file.endsWith(suffix));
  if (suffix && !files.length) { console.error(`no ${suffix} frames found; capture with --terrain-only`); process.exit(1); }
  const ours = measureFiles(files, 'ours', opt.paired);
  const refs = opt.ref ? measureFiles(collect([opt.ref], opt['ref-match'] ?? 'demo'), 'ref') : [];
  const rows = [...ours, ...refs];
  const md = report(rows, opt.summary);
  console.log(md);
  if (opt.md) writeFileSync(opt.md, `${md}\n`);
  if (opt.json) writeFileSync(opt.json, `${JSON.stringify(rows, null, 2)}\n`);
  if (opt.assert) {
    const problems = manifestProblems(files, inputs.filter((p) => statSync(p).isDirectory()), (name) => name.includes(match) && name.endsWith(suffix || '.png'));
    for (const problem of problems) console.error(`FAIL ${problem}`);
    let checked = 0, bad = 0;
    for (const r of ours) {
      const tag = frameTag(r.name);
      if (tag.type === 'skip') continue;
      checked++;
      const fails = checkFrame(r.metrics, tag, opt.lit);
      if (fails.length) { bad++; console.error(`FAIL ${r.name} [${r.scope}, ${tag.type}]: ${fails.join('; ')}`); }
    }
    if (checked === 0) {
      console.error('no applicable tagged frames found');
      process.exit(1);
    }
    const tests = opt.lit ? '1-3 (lit)' : '1-4 (pre-light)';
    console.error(bad ? `${bad} frame(s) failed plan §3.3 tests ${tests}` : `all ${checked} tagged frames pass plan §3.3 tests ${tests}`);
    process.exit(bad || problems.length ? 1 : 0);
  }
}
