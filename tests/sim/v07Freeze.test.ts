/**
 * Fire Sharker v0.7 — Golden Re-Freeze #2 Pins (Phase 4D balance lock; first frozen at Wave 3.3 CONTRACT,
 * `G-golden-frozen` + `G-quarantine`).
 *
 * Pins the exact contracted v0.7 invariants so every later wave changes them deliberately:
 *   - `CONTENT_HASH` literal (re-derived from the live contracted `BASE_CONTENT` tables at the re-freeze commit),
 *   - `SIM_SCHEMA_VERSION === 9` (Flywheel Focus counters, D-092), `REPLAY_FORMAT_VERSION === 4` / `ReplayFileV4.formatVersion === 4`
 *     (type literal + recorder + runtime codecs),
 *   - every skip / todo / fixme in `tests/` is title-keyed in `tests/QUARANTINE.md`, zero `.only` modifiers,
 *     and the ledger holds ZERO rows from Golden Re-Freeze #1 onward.
 */
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { CONTENT_HASH, CONTENT_REGISTRY, computeContentHash } from '@content/registry';
import { REPLAY_FORMAT_VERSION, SIM_SCHEMA_VERSION } from '@sim/constants';
import {
  ReplayRecorder,
  decodeReplayBinary,
  decodeReplayJson,
  encodeReplayBinary,
  encodeReplayJson,
  replayHeaderFromLaunchSpec,
  type ReplayFileV4,
} from '@sim/replay';
import { createWorldState } from '@sim/state/world';
import { createV07WorldInit, launchSpecFromWorldInit } from './bots/campaignBots';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const TESTS_DIR = path.join(ROOT, 'tests');
const LEDGER_PATH = path.join(TESTS_DIR, 'QUARANTINE.md');

/**
 * Golden Re-Freeze #2 (v0.7 Phase 4D), re-pinned for v0.8 §8 R1 (`65_240_384`), R2 (`375_220_176`),
 * R2.1 (`530_493_003`, wave 9 task b), Wave 12 Core S1 opening softening (`533_349_437`, 2026-12-09:
 * `SECTOR_1` `seg0` combat events at 0.6x HP + inward ground lanes `[2_500, 7_500]`; S2–S6 & C1–C10 byte-identical),
 * and the v0.9 balance pass single re-freeze (`111_645_795`: e1 Wasp/Shrike, e2 Fire Shark wide flames, e3 Core HP
 * re-curve + S1/S2 P blimps + Core boss timeouts, b1 Classic C4–C9 boss HP + Classic boss timeouts), re-pinned by
 * v0.9 c1 (`3_844_398_744`: Fire Shark flamer tiers re-cut for boss reach + Classic C3–C10 boss HP + C5/C10 timeouts +
 * Shrike Lv1 chevrons 44 -> 34 Ang; the goldens move only through the Shrike Lv1 change), re-pinned by v0.9 f1
 * (`1_206_417_745`: Hydra Sweep period 100 -> 60 t + card text, Shrike Lv2 centre 680 -> 700 / outer pair 620 -> 630,
 * Classic boss HP comments only; the goldens move only through the Shrike Lv2 change), re-pinned by v0.9 g1
 * (`4_176_859_040`: 8 System Modules per run — S1/S3/S5 and C2 Zeppelins drop a medal cache instead of a Module crate,
 * par builds 0/1/3/4/6/7 Modules, all 18 Module values buffed, recharge floor 1_920 -> 1_680 — plus the C10 quad
 * turret moved to x = +30 with C10 HP 22_300 -> 26_700 bps and timeout 10_800 -> 7_200 t; every golden window is
 * byte-identical in gameplay state, so the goldens move only through `world.contentHash`), re-pinned by Refit v2 W1
 * (`367_953_586`: 17 Modules in 6 bays with one Active, Focus/Flight/Role Overhaul family order with card logic gated to
 * the base weapon until W2, schema 7 state; every golden moves because the new state fields are hashed), re-pinned by
 * Refit v2 W2 (`2_525_250_172`: the 45 cards live, the six W2 Modules, card text/param tuning), re-pinned by Refit v2
 * W5 (`844_924_643`: Breach Cannon / Rail Cannon summaries after the council's overkill-carry fix), re-pinned by Refit v2
 * W6 (`378_988_144`: Torch Bulwark LANCE Heat Build / White Heat, D-075), re-pinned by Overhauls v3 W8a
 * (`1_958_042_726`: two-state boss calibration fields enter the hash, D-076; live boss damage unchanged), re-pinned by
 * Refit v2 W9 (`2_831_321_808`: card strings shortened to fit the Refit Bay, text only), re-pinned by Overhauls v3 W8b
 * (`4_071_789_685`: all 45 cards rewritten with real costs and two-state boss floors/peaks, D-076; Shrike golden windows
 * drift in gameplay), re-pinned by Overhauls v3 W8d (`1_260_309_262`: council fixes; card summaries only change inside
 * the golden windows), re-pinned by Overhauls v4 W10 (`1_489_497_796`: every v3 cost removed, soft conditions, boss
 * floors ≥ 1.00×, D-077; no golden window changes state), re-pinned by Overhauls v4 W10d (`2_538_005_392`: council
 * fixes and card text; no golden window changes state), re-pinned by Core V2 Wave 0 (`2_132_011_878`: the 16th hashed
 * table `trophyBoons` — six non-DPS Boss Trophy Boons in `upgradeMask` bits 9..14, D-083; the ten Core bosses were only
 * split into per-sector modules, so no gameplay table value changed and every golden window is byte-identical in
 * gameplay state; the goldens move through `world.contentHash` and the new schema-8 state fields), re-pinned by Core V2
 * Council 1 Wave 1f (`3_538_495_490`: `trophy_kiln_heart` base 4_000 -> 5_000 / overclock 4_000 — all six Trophy Boons now have distinct base vs Synergy Overclock values; the goldens move through `world.contentHash`), re-pinned by Plane Parity W0–W3 (`1_599_325_591`, from `4_190_827_724`: `convergeRefBps`, `>= 500 bps` boss floors on Shrike/Fire Shark/Torch/Wasp, T2 72 px revenge seal & secondary exemptions, Shrike `784/392` `r=448` + `close_air_support` `144 px` air+ground, Torch `640/320` `0%` cap bonus, 19th module `sys_tac_sabot_core` ordinal 18, and Shrike/Fire Shark/Torch/Wasp overhaul reworks; `SIM_SCHEMA_VERSION = 8` unchanged), re-pinned by Modules #20–#23 (`723_778_459`, from `1_599_325_591`: appended `sys_focus_dive_planes` 19, `sys_focus_flywheel` 20, `sys_hull_breakaway` 21, `sys_warhead_reserve_pump` 22 and their 7 `SYSTEM_MODULE_PARAMS` constants; bumped `SIM_SCHEMA_VERSION` 8 -> 9 per D-092 for Flywheel's `focusPhysicalStreakTicks` and `focusCoastTicks`, shifting all 20 golden hashes via schema 9 + the 2 zero-initialized player fields), re-pinned by Pre-Release Phase 1 (`4_286_738_273`, from `723_778_459`: `coreS10.ts` `AFT_RAIL` min-Y clearance per D-089, `sector8.ts` non-overlapping gusts, and `beam.ts`/`flamer.ts` overhaul copy fixes; `SIM_SCHEMA_VERSION = 9` and `REPLAY_FORMAT_VERSION = 4` unchanged), re-pinned by D-096 (`3_458_662_157`, from `4_286_738_273`: `THREAT_RANKS[4..5].zeppelinCratesEnabled = true` so Zeppelin Module crates stay enabled across Threat 0–5 while T5 retains 2-card Module offers; all 20 golden windows are byte-identical in gameplay state and shift only via `world.contentHash`; `SIM_SCHEMA_VERSION = 9` and `REPLAY_FORMAT_VERSION = 4` unchanged), re-pinned by Spawn Separation Wave 1A + Review Fixes (`1_095_623_512`, from `3_458_662_157`: separated stacked stage spawns across Core S1–S10 & Classic C1–C10 incl. S1/S6/S10 lead-in alignment + center Zeppelin crate timing, S10 Reactor Trench wall clearance + cold-guns `custom:16` exit, and S7 seg4 phalanx alignment; added compact symmetric edge-safe `computeCatapultSpawnX` + `dive` echelon + per-sibling `strafe_h` altitude lanes in `boss.ts`/`enemies.ts`, and shifted S6 Otakebi ph2 `enemy_red_blimp` off the Ace arrival lane; S1/S4/S5/C1–C6/C8 golden windows are unchanged in gameplay state and shift via `world.contentHash`, while S2/S3/S6–S10/C7/C9/C10 golden windows intentionally shift as overlapping early waves separate;  * `SIM_SCHEMA_VERSION = 9` and `REPLAY_FORMAT_VERSION = 4` unchanged), re-pinned by Roster v2 merge (`429_718_376`, from `1_095_623_512`: reworked `wpn_seeker` VX-5 Volt Wasp to non-homing Volt Wing-Pods, added 6th aircraft `wpn_chakram` KX-6 Cobalt Glaive / Kinetic Chakram, 54 Overhauls, 18 Doctrine Kits, bumped `SIM_SCHEMA_VERSION` 9 -> 10 per D-097 while preserving all Spawn Separation fixes from `1ee7193f`).
 * Prior pins: Spawn Separation rev4 `1_095_623_512`, Spawn Separation rev3 `2_899_012_003`, Spawn Separation rev2 `4_013_727_428`, Spawn Separation initial `3_266_652_330`, D-096 `3_458_662_157`, Pre-Release Phase 1 `4_286_738_273`, Modules #20–#23 `723_778_459`, Overhauls v4 W10d `2_538_005_392`, Overhauls v4 W10 `1_489_497_796`, Overhauls v3 W8d `1_260_309_262`, Overhauls v3 W8b `4_071_789_685`, Refit v2 W9 `2_831_321_808`, Overhauls v3 W8a `1_958_042_726`, Refit v2 W6 `378_988_144`, Refit v2 W5 `844_924_643`, Refit v2 W2 `2_525_250_172`, Refit v2 W1 `367_953_586`, v0.9 g1 `4_176_859_040`, v0.9 f1 `1_206_417_745`, v0.9 c1 `3_844_398_744`, v0.9 b1 `111_645_795`, Wave 12 `533_349_437`, R2.1 `530_493_003`, R2 `375_220_176`, R1 `65_240_384`, Re-Freeze #2 `1_956_325_531`, Re-Freeze #1 `3_719_429_459`, pre-merge #2 `1_256_488_682`.
 */
const CONTENT_HASH_V07_REFREEZE_2 = 3_542_277_873;

/* ------------------------------------------------------------------ */
/* G-golden-frozen                                                     */
/* ------------------------------------------------------------------ */

describe('v0.7 Freeze — Golden Re-Freeze #2 invariants (G-golden-frozen)', () => {
  it('pins CONTENT_HASH to the exact contracted v0.7 literal and re-derives it from the live BASE_CONTENT tables', () => {
    expect(CONTENT_HASH).toBe(CONTENT_HASH_V07_REFREEZE_2);
    expect(CONTENT_REGISTRY.contentHash).toBe(CONTENT_HASH);
    const { contentHash: _omitted, ...base } = CONTENT_REGISTRY;
    expect(computeContentHash(base)).toBe(CONTENT_HASH);
    // Hashing the registry WITH its own contentHash key must never reproduce the pin (no self-reference).
    expect(computeContentHash(CONTENT_REGISTRY)).not.toBe(CONTENT_HASH);
    // The contracted registry binds zero retired legacy tables.
    for (const retired of ['airframes', 'evolutions', 'modules', 'blueprints', 'retrofits']) {
      expect(CONTENT_REGISTRY, retired).not.toHaveProperty(retired);
    }
  });

  it('pins SIM_SCHEMA_VERSION === 10 at the type level and on a freshly created world', () => {
    const schemaType: 10 = SIM_SCHEMA_VERSION;
    expect(schemaType).toBe(10);
    const world = createWorldState(createV07WorldInit({ seed: 1, sectorId: 'sec_1_emerald_foothills' }));
    expect(world.schemaVersion).toBe(10);
  });

  it('pins ReplayFileV4.formatVersion === 4 (type literal, recorder, binary + JSON codecs reject everything else)', () => {
    const formatType: ReplayFileV4['formatVersion'] = 4;
    const constType: 4 = REPLAY_FORMAT_VERSION;
    expect(formatType).toBe(4);
    expect(constType).toBe(4);
    const replay = recordReplay();
    expect(replay.formatVersion).toBe(4);
    expect(replay.simSchemaVersion).toBe(10);
    expect(replay.contentHash).toBe(CONTENT_HASH);

    const bytes = encodeReplayBinary(replay);
    expect([...bytes.slice(0, 4)]).toEqual([0x46, 0x53, 0x48, 0x4b]); // 'FSHK' magic, then u16 formatVersion
    expect(bytes[4]).toBe(4);
    expect(bytes[5]).toBe(0);
    const roundTrip = decodeReplayBinary(bytes);
    expect(roundTrip.formatVersion).toBe(4);
    expect(decodeReplayJson(encodeReplayJson(replay)).formatVersion).toBe(4);

    const tampered = new Uint8Array(bytes);
    tampered[4] = 5;
    expect(() => decodeReplayBinary(tampered)).toThrow('FSHK: unsupported format version 5');
    for (const legacy of [1, 2, 3]) {
      tampered[4] = legacy;
      expect(() => decodeReplayBinary(tampered)).toThrow(`FSHK: ReplayFileV${legacy} is unsupported (expected format version 4)`);
      expect(() => decodeReplayJson(JSON.stringify({ ...replay, formatVersion: legacy }))).toThrow(
        `decodeReplayJson: formatVersion ${legacy} is unsupported; expected ReplayFileV4 (formatVersion: 4)`,
      );
    }
  });
});

function recordReplay(): ReplayFileV4 {
  const init = createV07WorldInit({ seed: 7, sectorId: 'sec_1_emerald_foothills' });
  const recorder = new ReplayRecorder(replayHeaderFromLaunchSpec(launchSpecFromWorldInit(init), CONTENT_HASH));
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

  it('Golden Re-Freeze #1 cleared the ledger: ZERO quarantined call sites and ZERO ledger rows', () => {
    expect(scan.callSites.map((c) => [c.file, c.kind, c.title])).toEqual([]);
    expect(titles).toEqual([]);
  });
});
