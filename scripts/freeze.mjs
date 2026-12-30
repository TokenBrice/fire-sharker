#!/usr/bin/env node
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { basename, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { parseOptions, UsageError } from './probe-options.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const CONTENT_TEST = 'tests/sim/v07Freeze.test.ts';
const GOLDEN_TEST = 'tests/sim/bots/campaignBots.ts';
const RENDER_TESTS = 'tests/render';
// Pinned by G-doc-pins in CONTENT_TEST. `--write` never edits Markdown.
const CONTENT_HASH_DOCS = ['ARCHITECTURE.md', 'docs/verification.md', 'CORE_DESIGN.md'];
const ART_BIBLE_PACKS = ['s2-small', 'c-small', 'v7-planes-jets', 'v7-planes-props'];

function parse(source) {
  const file = ts.createSourceFile('pins.ts', source, ts.ScriptTarget.Latest, true);
  if (file.parseDiagnostics.length > 0) {
    throw new Error(ts.flattenDiagnosticMessageText(file.parseDiagnostics[0].messageText, '\n'));
  }
  return file;
}

function initializer(source, name) {
  const matches = [];
  function visit(node) {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.name.text === name) {
      matches.push(node.initializer);
    }
    ts.forEachChild(node, visit);
  }
  visit(source);
  if (matches.length !== 1 || !matches[0]) throw new Error(`Expected one ${name} initializer`);
  const value = matches[0];
  return ts.isAsExpression(value) ? value.expression : value;
}

function properties(node) {
  if (!node || !ts.isObjectLiteralExpression(node)) throw new Error('Expected a pin object');
  const entries = new Map();
  for (const prop of node.properties) {
    if (!ts.isPropertyAssignment(prop) || !(ts.isIdentifier(prop.name) || ts.isStringLiteral(prop.name))) {
      throw new Error('Expected a named pin property');
    }
    const name = prop.name.text;
    if (entries.has(name)) throw new Error(`Duplicate pin property ${name}`);
    entries.set(name, prop.initializer);
  }
  return entries;
}

function numberPin(name, node) {
  const literal = node.getText();
  const value = Number(literal.replaceAll('_', ''));
  if (!ts.isNumericLiteral(node) || !/^(?:0[xX][0-9a-fA-F_]+|[0-9_]+)$/.test(literal) || value !== (value >>> 0)) {
    throw new Error(`Expected a uint32 literal for ${name}`);
  }
  return { name, value, literal, start: node.getStart() };
}

export function readSimPins(contentText, goldenText) {
  const content = numberPin('CONTENT_HASH', initializer(parse(contentText), 'CONTENT_HASH_V07_REFREEZE_2'));
  const source = parse(goldenText);
  const goldens = ['GOLDEN_SECTOR_HASHES', 'GOLDEN_CLASSIC_STAGE_HASHES'].map((name) =>
    Array.from(properties(initializer(source, name)), ([id, node]) => numberPin(id, node)),
  );
  return { content, sectors: goldens[0], classicStages: goldens[1] };
}

function coreTable(pack) {
  if (!/^core-s(?:[789]|10)-(boss|units)$/.test(pack)) return null;
  return pack.endsWith('-units')
    ? { file: 'coreS7toS10UnitsArtBible', table: 'UNIT_PACKS', fields: { manifest: 'manifestSha', image: 'expectedImageSha' } }
    : { file: 'coreS7toS10BossArtBible', table: 'CASES', fields: { manifest: 'manifestSha', image: 'imageSha' } };
}

export function readArtPins(sourceText, pack) {
  const source = parse(sourceText);
  let block;
  const table = coreTable(pack);
  if (table) {
    const rows = initializer(source, table.table);
    if (!ts.isArrayLiteralExpression(rows)) throw new Error('Expected a pack table');
    const matches = rows.elements.filter(row => {
      const dir = properties(row).get('dir');
      return dir && ts.isStringLiteral(dir) && dir.text === pack;
    });
    if (matches.length !== 1) throw new Error(`Expected one row for ${pack}`);
    block = matches[0];
  } else if (pack === 'v7-planes-jets') block = initializer(source, 'PIN');
  else if (pack === 'v7-planes-props') block = initializer(source, 'P2_PINNED');
  else {
    block = initializer(source, 'PINNED');
    if (pack === 's2-small' || pack === 'c-small') block = properties(block).get(pack);
  }
  const entries = properties(block);
  const fields = table?.fields ?? { manifest: 'manifest', image: 'image' };
  return Object.entries(fields).map(([name, key]) => {
    const node = entries.get(key);
    if (!node || !ts.isStringLiteral(node) || !/^[0-9a-f]{64}$/.test(node.getText().slice(1, -1))) {
      throw new Error(`Expected a SHA-256 literal for ${pack}/${name}`);
    }
    return { name, value: node.text, literal: node.text, start: node.getStart() + 1 };
  });
}

function formatPin(pin, value) {
  if (typeof value === 'string') return value;
  const prefix = /^0x/i.exec(pin.literal)?.[0] ?? '';
  let digits = value.toString(prefix ? 16 : 10);
  if (/[A-F]/.test(pin.literal) || prefix === '0X') digits = digits.toUpperCase();
  if (prefix) digits = digits.padStart(pin.literal.slice(2).replaceAll('_', '').length, '0');
  const sizes = pin.literal.split('_').slice(1).reverse().map((group) => group.length);
  const groups = [];
  for (let i = 0; sizes.length > 0; i++) {
    const size = sizes[Math.min(i, sizes.length - 1)];
    if (digits.length <= size) break;
    groups.unshift(digits.slice(-size));
    digits = digits.slice(0, -size);
  }
  return prefix + [digits, ...groups].join('_');
}

export function rewritePins(source, rows) {
  for (const { pin, current } of [...rows].sort((a, b) => b.pin.start - a.pin.start)) {
    if (current === pin.value) continue;
    const end = pin.start + pin.literal.length;
    if (source.slice(pin.start, end) !== pin.literal) throw new Error(`Unexpected source for ${pin.name}`);
    source = source.slice(0, pin.start) + formatPin(pin, current) + source.slice(end);
  }
  return source;
}

function read(path) {
  return readFileSync(resolve(ROOT, path), 'utf8');
}

function report(files) {
  console.log('name | pinned | current | changed');
  for (const { rows } of files) {
    for (const { pin, current, name = pin.name } of rows) {
      const changed = pin.value !== current;
      console.log(`${name} | ${pin.literal} | ${changed ? formatPin(pin, current) : pin.literal} | ${changed ? 'yes' : 'no'}`);
    }
  }
  return files.some(({ rows }) => rows.some(({ pin, current }) => pin.value !== current));
}

function writePins(files) {
  const updates = files.map((file) => ({ ...file, next: rewritePins(file.source, file.rows) }))
    .filter(({ source, next }) => next !== source);
  for (const { path, source } of updates) {
    if (read(path) !== source) throw new Error(`${path} changed during the run. Review it and retry.`);
  }
  for (const { path, rows, next } of updates) {
    const changed = rows.filter(({ pin, current }) => pin.value !== current).map(({ pin }) => pin.name);
    writeFileSync(resolve(ROOT, path), next);
    console.log(`Wrote ${path} (${changed.join(', ')})`);
  }
}

/** Reminder to print after a CONTENT_HASH write, or null when the hash did not change. */
export function docPinReminder(pin, current) {
  if (pin.value === current) return null;
  return `Update CONTENT_HASH = ${formatPin(pin, current)} by hand in the same commit (G-doc-pins): ${CONTENT_HASH_DOCS.join(', ')}`;
}

async function freezeSim(write, reason) {
  const contentSource = read(CONTENT_TEST);
  const goldenSource = read(GOLDEN_TEST);
  const pins = readSimPins(contentSource, goldenSource);
  const { createServer } = await import('vite');
  const server = await createServer({
    root: ROOT,
    server: { middlewareMode: true, hmr: false, ws: false, watch: null },
    appType: 'custom',
    logLevel: 'error',
  });
  try {
    const { CONTENT_HASH, CONTENT_REGISTRY } = await server.ssrLoadModule('/src/content/registry.ts');
    const { generateSectorGoldenReplay } = await server.ssrLoadModule(`/${GOLDEN_TEST}`);
    const goldenRows = [];
    const groups = [
      [pins.sectors, CONTENT_REGISTRY.sectorOrder],
      [pins.classicStages, CONTENT_REGISTRY.classicSectorOrder ?? []],
    ];
    for (const [group, ids] of groups) {
      const byId = new Map(group.map((pin) => [pin.name, pin]));
      if (byId.size !== ids.length || ids.some((id) => !byId.has(id))) {
        throw new Error('Golden pin keys differ from the registry. Review the sector list before re-freezing.');
      }
      for (const id of ids) {
        const replay = generateSectorGoldenReplay(id);
        goldenRows.push({ pin: byId.get(id), current: replay.finalStateHash, replay });
      }
    }
    const files = [
      { path: CONTENT_TEST, source: contentSource, rows: [{ pin: pins.content, current: CONTENT_HASH }] },
      { path: GOLDEN_TEST, source: goldenSource, rows: goldenRows },
    ];
    if (!report(files)) return 0;

    const changed = goldenRows.filter(({ pin, current }) => pin.value !== current);
    let gameplayDrift = false;
    if (changed.length > 0) {
      const { buildWorldFromLaunchSpec, verifyReplay } = await server.ssrLoadModule('/src/sim/replay.ts');
      const { computeStateHash } = await server.ssrLoadModule('/src/sim/state/world.ts');
      const { stepWorld } = await server.ssrLoadModule('/src/sim/step.ts');
      const { applyDraftCommandToWorld } = await server.ssrLoadModule('/src/sim/systems/progression.ts');
      for (const { pin, replay } of changed) {
        const world = buildWorldFromLaunchSpec(replay.launchSpec, CONTENT_REGISTRY, replay.contentHash);
        const result = verifyReplay(
          replay,
          (state, p1, p2) => stepWorld(state, p1, p2, CONTENT_REGISTRY, { maxSectorIndex: replay.finalSectorIndex }),
          () => world,
          (state, cmd) => applyDraftCommandToWorld(state, cmd, CONTENT_REGISTRY),
        );
        if (!result.ok) throw new Error(`${pin.name}: generated replay failed at tick ${result.mismatchTick} ${result.reason ?? ''}`);
        // Compare the same final state against the old pin using its content hash. This only covers the golden
        // replay window, so a match does not prove the content change is hash-only beyond it.
        world.contentHash = pins.content.value;
        const hashOnly = computeStateHash(world) === pin.value;
        gameplayDrift ||= !hashOnly;
        console.log(`${pin.name} | ${hashOnly ? 'same state within the golden window (contentHash only)' : 'gameplay drift within the golden window'}`);
      }
    }
    if (!write) return 1;
    if (!reason) {
      console.error(`Explain the ${gameplayDrift ? 'gameplay drift' : 'content change'} with --write --reason "<justification>". Goldens only cover their replay windows.`);
      return 1;
    }
    console.log(`Re-freeze justification: ${reason}`);
    // Keep the old content pin available for normalization if a golden write fails.
    writePins(files.toReversed());
    const reminder = docPinReminder(pins.content, CONTENT_HASH);
    if (reminder) console.log(reminder);
    return 0;
  } finally {
    await server.close();
  }
}

/** True when the test declares `const DIR|PACK_DIR = resolve(ROOT, 'assets/sprites/<pack>')` in code (comments are ignored). */
function ownsPack(text, pack) {
  // Skip the AST parse for tests that never name the pack.
  if (!text.includes(`assets/sprites/${pack}`)) return false;
  let owns = false;
  (function visit(node) {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && ['DIR', 'PACK_DIR'].includes(node.name.text)
      && node.initializer && ts.isCallExpression(node.initializer)
      && node.initializer.arguments.some((arg) => ts.isStringLiteral(arg) && arg.text === `assets/sprites/${pack}`)) owns = true;
    ts.forEachChild(node, visit);
  })(parse(text));
  return owns;
}

function findArtTest(pack) {
  const table = coreTable(pack);
  if (table) return `${RENDER_TESTS}/${table.file}.test.ts`;
  if (ART_BIBLE_PACKS.includes(pack)) return `${RENDER_TESTS}/artBible.test.ts`;
  const matches = readdirSync(resolve(ROOT, RENDER_TESTS))
    .filter((name) => name.endsWith('.test.ts'))
    .map((name) => `${RENDER_TESTS}/${name}`)
    .filter((path) => ownsPack(read(path), pack));
  if (matches.length !== 1) {
    throw new Error(`No unique art pin test for ${pack}. Use a boss or unit pack with manifest/image pins; review stage and landmark pins manually.`);
  }
  return matches[0];
}

function freezeArt(pack, write) {
  const path = findArtTest(pack);
  const source = read(path);
  const pins = readArtPins(source, pack);
  const packDir = resolve(ROOT, 'assets/sprites', pack);
  const manifestBytes = readFileSync(resolve(packDir, 'manifest.json'));
  const manifest = JSON.parse(manifestBytes.toString('utf8'));
  const image = manifest.image;
  if (typeof image !== 'string' || basename(image) !== image || !image.endsWith('.png')) {
    throw new Error(`Expected a PNG filename in ${pack}/manifest.json`);
  }
  const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');
  const digests = { manifest: sha256(manifestBytes), image: sha256(readFileSync(resolve(packDir, image))) };
  const rows = pins.map((pin) => ({
    pin,
    current: digests[pin.name],
    name: `${pack}/${pin.name === 'manifest' ? 'manifest.json' : image}`,
  }));
  const files = [{ path, source, rows }];
  const drift = report(files);
  if (manifest.imageSha256 !== undefined && manifest.imageSha256 !== digests.image) {
    console.error(`${pack}/manifest.json imageSha256 differs from ${image}. Refresh the pack with its art generator first.`);
    return 1;
  }
  if (write && drift) writePins(files);
  return drift && !write ? 1 : 0;
}

async function main([mode, ...args]) {
  const values = parseOptions(args, {
    write: { type: 'boolean' }, pack: { type: 'string' }, reason: { type: 'string' },
  });
  if (mode === 'sim' && values.pack === undefined && (values.reason === undefined || values.write)) {
    return freezeSim(values.write, values.reason?.trim());
  }
  if (mode === 'art' && values.reason === undefined && /^[a-z0-9][a-z0-9_-]*$/.test(values.pack ?? '')) {
    return freezeArt(values.pack, values.write);
  }
  throw new UsageError('Usage: node scripts/freeze.mjs sim [--write --reason "<justification>"] | art --pack <id> [--write]');
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    process.exitCode = await main(process.argv.slice(2));
  } catch (error) {
    console.error(error.message);
    process.exitCode = error instanceof UsageError ? 2 : 1;
  }
}
