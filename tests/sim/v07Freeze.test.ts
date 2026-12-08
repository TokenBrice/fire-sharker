/**
 * Fire Sharker v0.7 — Phase 0 Seat 0A Freeze Pins (`G-golden-frozen` + `G-quarantine`).
 *
 * Pins the exact `v07-base` invariants so every later wave changes them deliberately:
 *   - `CONTENT_HASH` literal (re-derived from the live `BASE_CONTENT` tables at the pin commit),
 *   - `SIM_SCHEMA_VERSION === 5`, `ReplayFileV3.formatVersion === 3` (type literal + runtime codecs),
 *   - every skip / todo / fixme in `tests/` is title-keyed in `tests/QUARANTINE.md`, zero `.only` modifiers.
 * Wave 3.3 (Golden Re-Freeze #1) flips the schema pins to v6 / v4 and clears the ledger.
 */
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { CONTENT_HASH, CONTENT_REGISTRY, computeContentHash } from '@content/registry';
import type { PilotLoadout } from '@content/saveTypes';
import { DEFAULT_RUN_RULES } from '@content/types';
import { SIM_SCHEMA_VERSION } from '@sim/constants';
import { ReplayRecorder, decodeReplayBinary, decodeReplayJson, encodeReplayBinary, encodeReplayJson, type ReplayFileV3 } from '@sim/replay';
import { createWorldState } from '@sim/state/world';
import { resolvePlayerLoadout } from '@sim/systems/progression';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const TESTS_DIR = path.join(ROOT, 'tests');
const LEDGER_PATH = path.join(TESTS_DIR, 'QUARANTINE.md');

/* ------------------------------------------------------------------ */
/* G-golden-frozen                                                     */
/* ------------------------------------------------------------------ */

describe('v0.7 Freeze — v07-base invariants (G-golden-frozen)', () => {
  it('pins CONTENT_HASH to the exact v07-base literal and re-derives it from the live BASE_CONTENT tables', () => {
    // Read once at runtime from v07-base (`8df9def`, tag `v07-base` @ `18de4a9`) and frozen as a literal.
    expect(CONTENT_HASH).toBe(1_023_470_040);
    expect(CONTENT_REGISTRY.contentHash).toBe(CONTENT_HASH);
    const { contentHash: _omitted, ...base } = CONTENT_REGISTRY;
    expect(computeContentHash(base)).toBe(CONTENT_HASH);
    // Hashing the registry WITH its own contentHash key must never reproduce the pin (no self-reference).
    expect(computeContentHash(CONTENT_REGISTRY)).not.toBe(CONTENT_HASH);
  });

  it('pins SIM_SCHEMA_VERSION === 5 at the type level and on a freshly created world', () => {
    const schemaType: 5 = SIM_SCHEMA_VERSION;
    expect(schemaType).toBe(5);
    const loadout = resolvePlayerLoadout(LOADOUT, CONTENT_REGISTRY);
    const world = createWorldState({
      contentHash: CONTENT_HASH,
      runSeed: 1,
      mode: 'solo',
      sectorId: 'sec_1_emerald_foothills',
      sectorIndex: 0,
      loadouts: [loadout, null],
      startWeaponLevel: 1,
      initialAutofire: [false, false],
      initialRerolls: 0,
    });
    expect(world.schemaVersion).toBe(5);
  });

  it('pins ReplayFileV3.formatVersion === 3 (type literal, recorder, binary + JSON codecs reject everything else)', () => {
    const formatType: ReplayFileV3['formatVersion'] = 3;
    expect(formatType).toBe(3);
    const replay = recordReplay();
    expect(replay.formatVersion).toBe(3);
    expect(replay.simSchemaVersion).toBe(5);

    const bytes = encodeReplayBinary(replay);
    expect([...bytes.slice(0, 4)]).toEqual([0x46, 0x53, 0x48, 0x4b]); // 'FSHK' magic, then u16 formatVersion
    expect(bytes[4]).toBe(3);
    expect(bytes[5]).toBe(0);
    const roundTrip = decodeReplayBinary(bytes);
    expect(roundTrip.formatVersion).toBe(3);
    expect(decodeReplayJson(encodeReplayJson(replay)).formatVersion).toBe(3);

    const tampered = new Uint8Array(bytes);
    tampered[4] = 4;
    expect(() => decodeReplayBinary(tampered)).toThrow('FSHK: unsupported format version 4');
    tampered[4] = 2;
    expect(() => decodeReplayBinary(tampered)).toThrow('FSHK: ReplayFileV2 is unsupported (expected format version 3)');
    expect(() => decodeReplayJson(JSON.stringify({ ...replay, formatVersion: 4 }))).toThrow('decodeReplayJson: not a ReplayFileV3');
    expect(() => decodeReplayJson(JSON.stringify({ ...replay, formatVersion: 1 }))).toThrow(
      'decodeReplayJson: ReplayFileV1 is unsupported; expected ReplayFileV3 (formatVersion: 3)',
    );
  });
});

const LOADOUT: PilotLoadout = {
  airframeId: 'chassis_balanced',
  primaryWeaponId: 'wpn_spread',
  primaryEvolutionId: null,
  secondaryWeaponId: null,
  secondaryEvolutionId: null,
  modules: { shield_core: null, wingman: null, ordnance: null, avionics: null },
};

function recordReplay(): ReplayFileV3 {
  const loadout = resolvePlayerLoadout(LOADOUT, CONTENT_REGISTRY);
  const recorder = new ReplayRecorder({
    simSchemaVersion: SIM_SCHEMA_VERSION,
    contentHash: CONTENT_HASH,
    runSeed: 7,
    mode: 'solo',
    sectorStart: 'sec_1_emerald_foothills',
    finalSectorIndex: 0,
    startSegmentIndex: 0,
    practicePhase: 1,
    rules: DEFAULT_RUN_RULES,
    startWeaponLevel: 1,
    initialAutofire: [false, false],
    initialRerolls: 0,
    alreadyUnlockedBlueprints: [],
    loadouts: [loadout, null],
  });
  recorder.recordTick(0, 0);
  return recorder.finalize(0);
}

/* ------------------------------------------------------------------ */
/* G-quarantine                                                        */
/* ------------------------------------------------------------------ */

/** Needles are assembled at runtime so this scanner never trips over its own source text. */
const QUARANTINE_KINDS: Readonly<Record<string, string>> = {
  skip: `.${'skip'}(`,
  todo: `.${'todo'}(`,
  fixme: `.${'fixme'}(`,
  skipIf: `${'skipIf'}(`,
  fails: `it.${'fails'}(`,
};
const ONLY_NEEDLE = `.${'only'}(`;
const BROWSER_GATE = /^\s*browserName\s*!==/;
const SCANNED_EXTENSIONS = ['.ts', '.tsx', '.mts', '.cts', '.js', '.mjs', '.cjs'];

interface QuarantinedCall {
  readonly file: string;
  readonly line: number;
  readonly kind: string;
  readonly title: string;
}

function listTestSources(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) {
      if (entry === 'node_modules') continue;
      out.push(...listTestSources(full));
    } else if (SCANNED_EXTENSIONS.some((ext) => entry.endsWith(ext)) && !entry.endsWith('.d.ts')) {
      out.push(full);
    }
  }
  return out;
}

function lineOf(text: string, index: number): number {
  return text.slice(0, index).split('\n').length;
}

/** Reads the first string literal (single / double / template quoted) starting at `index`, or null. */
function readStringLiteral(text: string, index: number): string | null {
  const quote = text[index];
  if (quote !== "'" && quote !== '"' && quote !== '`') return null;
  let out = '';
  for (let i = index + 1; i < text.length; i++) {
    const ch = text[i];
    if (ch === '\\') {
      out += text[i + 1] ?? '';
      i += 1;
      continue;
    }
    if (ch === quote) return out;
    out += ch;
  }
  return null;
}

function scanQuarantineCallSites(): { callSites: QuarantinedCall[]; browserGates: number; onlyCount: number } {
  const callSites: QuarantinedCall[] = [];
  let browserGates = 0;
  let onlyCount = 0;
  for (const file of listTestSources(TESTS_DIR)) {
    const text = readFileSync(file, 'utf8');
    const relative = path.relative(ROOT, file);
    for (const [kind, needle] of Object.entries(QUARANTINE_KINDS)) {
      let at = text.indexOf(needle);
      while (at !== -1) {
        const argStart = at + needle.length;
        if (BROWSER_GATE.test(text.slice(argStart, argStart + 64))) {
          browserGates += 1;
        } else {
          let cursor = argStart;
          while (cursor < text.length && /\s/.test(text[cursor] ?? '')) cursor += 1;
          const title = readStringLiteral(text, cursor);
          if (title === null) throw new Error(`G-quarantine: untitled ${kind} call at ${relative}:${lineOf(text, at)} — pass an exact test title`);
          callSites.push({ file: relative, line: lineOf(text, at), kind, title });
        }
        at = text.indexOf(needle, at + needle.length);
      }
    }
    let at = text.indexOf(ONLY_NEEDLE);
    while (at !== -1) {
      onlyCount += 1;
      at = text.indexOf(ONLY_NEEDLE, at + ONLY_NEEDLE.length);
    }
  }
  return { callSites, browserGates, onlyCount };
}

/** Titles are the first fully backticked table cell of each `| ... |` row. */
function ledgerTitles(): string[] {
  if (!existsSync(LEDGER_PATH)) throw new Error(`G-quarantine: missing ledger ${path.relative(ROOT, LEDGER_PATH)}`);
  const titles: string[] = [];
  for (const rawLine of readFileSync(LEDGER_PATH, 'utf8').split('\n')) {
    if (!rawLine.startsWith('|')) continue;
    for (const cell of rawLine.split('|').slice(1, -1).map((c) => c.trim())) {
      if (cell.length > 2 && cell.startsWith('`') && cell.endsWith('`')) {
        titles.push(cell.slice(1, -1));
        break;
      }
    }
  }
  return titles;
}

describe('G-quarantine — every skip/todo/fixme in tests/ is title-keyed in tests/QUARANTINE.md and zero `.only` modifiers', () => {
  const scan = scanQuarantineCallSites();
  const titles = ledgerTitles();

  it('has zero `.only` call sites in tests/', () => {
    expect(scan.onlyCount).toBe(0);
  });

  it('every quarantined call site matches an exact ledger title (no untitled or unledgered skips)', () => {
    expect(scan.callSites.length).toBeGreaterThan(0);
    expect(new Set(scan.callSites.map((c) => c.title)).size).toBe(scan.callSites.length);
    for (const call of scan.callSites) {
      expect(titles, `${call.kind} at ${call.file}:${call.line}`).toContain(call.title);
    }
    expect(scan.browserGates).toBeGreaterThan(0);
  });

  it('every ledger row still corresponds to a live quarantined call site (no stale rows)', () => {
    expect(new Set(titles).size).toBe(titles.length);
    const live = new Set(scan.callSites.map((c) => c.title));
    expect(titles.filter((t) => !live.has(t))).toEqual([]);
  });

  it('on v07-base the ledger holds exactly the Wave 3.0 contentHashCoverage row', () => {
    expect(scan.callSites.map((c) => [c.file, c.kind, c.title])).toEqual([
      ['tests/content/contentHashCoverage.test.ts', 'skip', 'v0.7 BASE_CONTENT hashes every sim-imported content table including flightPaths and threatRanks'],
    ]);
    expect(titles).toEqual(['v0.7 BASE_CONTENT hashes every sim-imported content table including flightPaths and threatRanks']);
  });
});
