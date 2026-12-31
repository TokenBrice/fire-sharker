#!/usr/bin/env node
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { basename, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { parseOptions, UsageError } from './probe-options.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const CONTENT_TEST = 'tests/sim/v07Freeze.test.ts';
const GOLDEN_TEST = 'tests/sim/bots/campaignBots.ts';
const RENDER_TESTS = 'tests/render';
const VERIFICATION = 'docs/verification.md';

function parse(source) {
  const file = ts.createSourceFile('pins.ts', source, ts.ScriptTarget.Latest, true);
  if (file.parseDiagnostics.length > 0) {
    throw new Error(ts.flattenDiagnosticMessageText(file.parseDiagnostics[0].messageText, '\n'));
  }
  return file;
}

function initializer(source, name, optional = false) {
  const matches = [];
  function visit(node) {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.name.text === name) {
      matches.push(node.initializer);
    }
    ts.forEachChild(node, visit);
  }
  visit(source);
  if (optional && matches.length === 0) return undefined;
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

function artRows(sourceText, pack, optional = false) {
  const table = initializer(parse(sourceText), 'PACKS', optional);
  if (!table) return []; // Some art-bible suites pin stage kits instead of packs.
  if (!ts.isArrayLiteralExpression(table)) throw new Error('Expected a PACKS array literal');
  return table.elements.map(properties).filter((row) => {
    const dir = row.get('dir');
    return dir && ts.isStringLiteral(dir) && dir.text === pack;
  });
}

/** Pins of one pack in the suite's single PACKS array literal. */
export function readArtPins(sourceText, pack) {
  const rows = artRows(sourceText, pack);
  if (rows.length !== 1) throw new Error(`Expected one row for ${pack}`);
  return ['manifest', 'image'].map((name) => {
    const node = rows[0].get(name);
    if (!node || !ts.isStringLiteral(node) || !/^[0-9a-f]{64}$/.test(node.getText().slice(1, -1))) {
      throw new Error(`Expected a SHA-256 literal for ${pack}/${name}`);
    }
    return { name, value: node.text, literal: node.text, start: node.getStart() + 1 };
  });
}

function formatContentHash(value) {
  return String(value).replace(/\B(?=(\d{3})+(?!\d))/g, '_');
}

function formatPin(pin, value) {
  if (typeof value === 'string') return value;
  const prefix = /^0x/i.exec(pin.literal)?.[0] ?? '';
  if (pin.name === 'CONTENT_HASH' && !prefix) return formatContentHash(value);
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
  if (!updates.length) return;
  // Stage the whole batch before replacing any file. Rename is atomic per file.
  const dir = mkdtempSync(resolve(ROOT, '.freeze-'));
  const installed = [];
  try {
    for (const [i, { source, next }] of updates.entries()) {
      writeFileSync(resolve(dir, `${i}.next`), next);
      writeFileSync(resolve(dir, `${i}.old`), source);
    }
    for (const { path, source } of updates) {
      if (read(path) !== source) throw new Error(`${path} changed during the run. Review it and retry.`);
    }
    for (const [i, { path }] of updates.entries()) {
      renameSync(resolve(dir, `${i}.next`), resolve(ROOT, path));
      installed.push({ i, path });
    }
  } catch (error) {
    for (const { i, path } of installed.reverse()) {
      renameSync(resolve(dir, `${i}.old`), resolve(ROOT, path));
    }
    throw error;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  for (const { path, rows } of updates) {
    const changed = rows.filter(({ pin, current }) => pin.value !== current).map(({ pin }) => pin.name);
    console.log(`Wrote ${path} (${changed.join(', ')})`);
  }
}

/** Only the canonical inline code span is writable. Schema and replay pins stay manual. */
export function readDocPin(source) {
  const headings = [...source.matchAll(/^## Core gates[ \t]*$/gm)];
  if (headings.length !== 1) throw new Error(`Expected one Core gates section in ${VERIFICATION}`);
  const start = headings[0].index;
  const section = source.slice(start).split(/\n## /, 1)[0];
  const matches = [...section.matchAll(/`CONTENT_HASH = ([^`]*)`/g)];
  if (matches.length !== 1) throw new Error(`Expected one CONTENT_HASH pin in ${VERIFICATION}`);
  const [span, literal] = matches[0];
  const value = Number(literal.replaceAll('_', ''));
  if (value !== (value >>> 0) || literal !== formatContentHash(value)) {
    throw new Error(`Invalid CONTENT_HASH pin in ${VERIFICATION}`);
  }
  return { name: 'CONTENT_HASH', value, literal, start: start + matches[0].index + span.indexOf(literal) };
}

async function freezeSim(write, reason) {
  const contentSource = read(CONTENT_TEST);
  const goldenSource = read(GOLDEN_TEST);
  const pins = readSimPins(contentSource, goldenSource);
  const docSource = read(VERIFICATION);
  const docPin = readDocPin(docSource);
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
    if (docPin.value !== CONTENT_HASH) {
      files.push({ path: VERIFICATION, source: docSource, rows: [{ pin: docPin, current: CONTENT_HASH, name: VERIFICATION }] });
    }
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
    return 0;
  } finally {
    await server.close();
  }
}

function findArtTest(pack) {
  const matches = readdirSync(resolve(ROOT, RENDER_TESTS))
    .filter((name) => /^artBible.*\.test\.ts$/.test(name))
    .map((name) => `${RENDER_TESTS}/${name}`)
    .filter((path) => artRows(read(path), pack, true).length > 0);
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
  if (manifest.imageSha256 !== digests.image) {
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
