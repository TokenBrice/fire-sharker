/**
 * Fire Sharker v0.9 — Golden Freeze Pins (`G-golden-frozen` + `G-quarantine`).
 *
 * Pins the exact contracted simulation invariants so every later wave changes them deliberately:
 *   - `CONTENT_HASH === 2_607_620_420` (re-derived from the live contracted `BASE_CONTENT` tables),
 *   - `SIM_SCHEMA_VERSION === 10` (Roster v2 Cobalt Glaive + Volt Wasp pod trail, D-097),
 *     `REPLAY_FORMAT_VERSION === 4` / `ReplayFileV4.formatVersion === 4` (type literal + recorder + runtime codecs),
 *   - every skip / todo / fixme / runIf(false) in `tests/` is AST-verified and title-keyed in `tests/QUARANTINE.md`,
 *     zero `.only` / `{ only: true }` modifiers anywhere, and the ledger holds ZERO rows.
 */
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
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
const CONTENT_HASH_V07_REFREEZE_2 = 2_607_620_420;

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
/* G-quarantine (TypeScript AST scanner)                               */
/* ------------------------------------------------------------------ */

const TEST_ROOT_IDENTIFIERS = new Set(['it', 'test', 'describe', 'suite', 'bench']);
const TEST_CASE_ROOTS = new Set(['it', 'test', 'bench']);
const SKIP_MODIFIERS = new Set(['skip', 'todo', 'fixme', 'fails', 'skipIf']);
const OPTION_SKIP_KEYS = new Set(['skip', 'todo', 'fails', 'fixme']);
const TEST_CONTEXT_NAMES = new Set(['testInfo', 'testCtx', 'testContext']);
const SCANNED_EXTENSIONS = ['.ts', '.tsx', '.mts', '.cts', '.js', '.mjs', '.cjs'];

interface QuarantinedCall {
  readonly file: string;
  readonly line: number;
  readonly kind: string;
  readonly title: string;
}

interface QuarantineScanResult {
  readonly callSites: QuarantinedCall[];
  readonly browserGates: number;
  readonly onlyCount: number;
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

function scriptKindFor(filePath: string): ts.ScriptKind {
  if (filePath.endsWith('.tsx')) return ts.ScriptKind.TSX;
  if (filePath.endsWith('.js') || filePath.endsWith('.mjs') || filePath.endsWith('.cjs')) return ts.ScriptKind.JS;
  return ts.ScriptKind.TS;
}

function unwrapExpr(expr: ts.Expression): ts.Expression {
  let cur = expr;
  while (
    ts.isParenthesizedExpression(cur) ||
    ts.isAsExpression(cur) ||
    ts.isSatisfiesExpression(cur) ||
    ts.isTypeAssertionExpression(cur) ||
    ts.isNonNullExpression(cur)
  ) {
    cur = cur.expression;
  }
  return cur;
}

/** Extracts the root identifier of a call/member chain (e.g. `it.only.each(rows)` or ``it.only.each`...` `` -> `'it'`). */
function rootTestIdentifier(expr: ts.Expression): string | null {
  let cur: ts.Expression = unwrapExpr(expr);
  for (;;) {
    if (ts.isIdentifier(cur)) return TEST_ROOT_IDENTIFIERS.has(cur.text) ? cur.text : null;
    if (ts.isTaggedTemplateExpression(cur)) {
      cur = unwrapExpr(cur.tag);
      continue;
    }
    if (ts.isPropertyAccessExpression(cur)) {
      cur = unwrapExpr(cur.expression);
      continue;
    }
    if (ts.isElementAccessExpression(cur)) {
      cur = unwrapExpr(cur.expression);
      continue;
    }
    if (ts.isCallExpression(cur)) {
      cur = unwrapExpr(cur.expression);
      continue;
    }
    return null;
  }
}

/** Collects property names directly chained on `expr` (unwraps tagged templates, stops at any inner CallExpression). */
function directPropertyChain(expr: ts.Expression): string[] {
  const props: string[] = [];
  let cur: ts.Expression = unwrapExpr(expr);
  for (;;) {
    if (ts.isTaggedTemplateExpression(cur)) {
      cur = unwrapExpr(cur.tag);
      continue;
    }
    if (ts.isPropertyAccessExpression(cur)) {
      props.push(cur.name.text);
      cur = unwrapExpr(cur.expression);
      continue;
    }
    if (ts.isElementAccessExpression(cur)) {
      if (ts.isStringLiteralLike(cur.argumentExpression)) {
        props.push(cur.argumentExpression.text);
      }
      cur = unwrapExpr(cur.expression);
      continue;
    }
    break;
  }
  props.reverse();
  return props;
}

function isBrowserGateArg(arg: ts.Expression | undefined, relativePath: string): boolean {
  if (!arg || !relativePath.replaceAll('\\', '/').startsWith('tests/e2e/')) return false;
  const inner = unwrapExpr(arg);
  return (
    ts.isBinaryExpression(inner) &&
    inner.operatorToken.kind === ts.SyntaxKind.ExclamationEqualsEqualsToken &&
    ts.isIdentifier(inner.left) &&
    inner.left.text === 'browserName' &&
    ts.isStringLiteral(inner.right) &&
    ['chromium', 'firefox', 'webkit'].includes(inner.right.text)
  );
}

function isFalseLiteral(arg: ts.Expression | undefined): boolean {
  if (!arg) return false;
  const inner = unwrapExpr(arg);
  if (inner.kind === ts.SyntaxKind.FalseKeyword) return true;
  if (ts.isNumericLiteral(inner) && inner.text === '0') return true;
  if (
    ts.isPrefixUnaryExpression(inner) &&
    inner.operator === ts.SyntaxKind.ExclamationToken &&
    unwrapExpr(inner.operand).kind === ts.SyntaxKind.TrueKeyword
  ) {
    return true;
  }
  return false;
}

function extractTitleFromCall(call: ts.CallExpression): string | null {
  const first = call.arguments[0];
  if (first && (ts.isStringLiteral(first) || ts.isNoSubstitutionTemplateLiteral(first))) {
    return first.text;
  }
  // Curried calls such as `it.skip.each(rows)('title', fn)` or `it.runIf(false)('title', fn)`
  if (call.parent && ts.isCallExpression(call.parent) && call.parent.expression === call) {
    const outerFirst = call.parent.arguments[0];
    if (outerFirst && (ts.isStringLiteral(outerFirst) || ts.isNoSubstitutionTemplateLiteral(outerFirst))) {
      return outerFirst.text;
    }
  }
  return null;
}

function scanSourceForQuarantine(sourceText: string, relativePath: string): QuarantineScanResult {
  const sf = ts.createSourceFile(relativePath, sourceText, ts.ScriptTarget.ES2022, true, scriptKindFor(relativePath));
  const callSites: QuarantinedCall[] = [];
  let browserGates = 0;
  let onlyCount = 0;

  function lineOfNode(node: ts.Node): number {
    return sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
  }

  function recordQuarantine(call: ts.CallExpression, kind: string, fallbackTitle?: string | null): void {
    const title = extractTitleFromCall(call) ?? fallbackTitle ?? null;
    const line = lineOfNode(call);
    if (title === null) {
      throw new Error(`G-quarantine: untitled ${kind} call at ${relativePath}:${line} — pass an exact test title`);
    }
    callSites.push({ file: relativePath, line, kind, title });
  }

  /** Tracks nested test-callback titles and active test-context parameter names (with inner-function shadowing). */
  const titleStack: (string | null)[] = [];
  type Binding = 'context' | 'skip' | 'other';
  const paramScopes: Map<string, Binding>[] = [];

  function parameterScope(params: readonly ts.ParameterDeclaration[], testCallback: boolean): Map<string, Binding> {
    const scope = new Map<string, Binding>();
    for (const { name } of params) {
      if (ts.isIdentifier(name)) {
        scope.set(name.text, testCallback ? 'context' : 'other');
      } else if (ts.isObjectBindingPattern(name)) {
        for (const element of name.elements) {
          if (!ts.isIdentifier(element.name)) continue;
          const key = element.propertyName ?? element.name;
          const isSkip = (ts.isIdentifier(key) || ts.isStringLiteral(key)) && key.text === 'skip';
          scope.set(element.name.text, testCallback && isSkip ? 'skip' : 'other');
        }
      }
    }
    return scope;
  }

  function bindingOf(name: string): Binding | undefined {
    for (let i = paramScopes.length - 1; i >= 0; i--) {
      const state = paramScopes[i]!.get(name);
      if (state !== undefined) return state;
    }
    return undefined;
  }

  function currentTestTitle(): string | null {
    for (let i = titleStack.length - 1; i >= 0; i--) {
      if (titleStack[i] !== null) return titleStack[i]!;
    }
    return null;
  }

  type Callback = { title: string | null; params: readonly ts.ParameterDeclaration[] };
  function visit(node: ts.Node, testCallbackNodes?: ReadonlyMap<ts.Node, Callback>): void {
    // Check if this function node is a registered test callback or an inner non-test function that may shadow params.
    const cbMeta = testCallbackNodes?.get(node);
    const isFuncLike =
      ts.isArrowFunction(node) || ts.isFunctionExpression(node) || ts.isFunctionDeclaration(node) || ts.isMethodDeclaration(node);
    if (cbMeta) {
      titleStack.push(cbMeta.title);
      paramScopes.push(parameterScope(cbMeta.params, true));
      ts.forEachChild(node, (child) => visit(child));
      paramScopes.pop();
      titleStack.pop();
      return;
    }
    if (isFuncLike && paramScopes.length > 0) {
      const shadow = parameterScope(node.parameters, false);
      if (shadow.size > 0) {
        paramScopes.push(shadow);
        ts.forEachChild(node, (child) => visit(child));
        paramScopes.pop();
        return;
      }
    }

    let childCallbacks: Map<ts.Node, Callback> | undefined;

    if (ts.isCallExpression(node)) {
      const root = rootTestIdentifier(node.expression);
      if (root !== null) {
        const props = directPropertyChain(node.expression);
        // 1. Property modifiers: `.only`, `.only.each`, `.skip`, `.skip.each`, `.todo`, `.fixme`, `.fails`, `.skipIf`, `.runIf(false)`
        if (props.includes('only')) {
          onlyCount += 1;
        }
        for (const prop of props) {
          if (SKIP_MODIFIERS.has(prop)) {
            if (prop === 'skip' && isBrowserGateArg(node.arguments[0], relativePath)) {
              browserGates += 1;
            } else {
              const kind = props.includes('each') ? `${prop}.each` : prop;
              recordQuarantine(node, kind);
            }
          } else if (prop === 'runIf' && isFalseLiteral(node.arguments[0])) {
            recordQuarantine(node, 'runIf(false)');
          }
        }
        // 2. Options-object modifiers: flag any `{ skip, todo, fails, fixme }` or `{ only }` whose value is not literally `false`
        for (const arg of node.arguments) {
          const inner = unwrapExpr(arg);
          if (!ts.isObjectLiteralExpression(inner)) continue;
          for (const prop of inner.properties) {
            if (ts.isPropertyAssignment(prop)) {
              const key = ts.isIdentifier(prop.name) || ts.isStringLiteralLike(prop.name) ? prop.name.text : null;
              if (key === 'only' && !isFalseLiteral(prop.initializer)) {
                onlyCount += 1;
              } else if (key !== null && OPTION_SKIP_KEYS.has(key) && !isFalseLiteral(prop.initializer)) {
                const val = unwrapExpr(prop.initializer);
                const kind = val.kind === ts.SyntaxKind.TrueKeyword ? `{ ${key}: true }` : `{ ${key} }`;
                recordQuarantine(node, kind);
              }
            } else if (ts.isShorthandPropertyAssignment(prop)) {
              const key = prop.name.text;
              if (key === 'only') {
                onlyCount += 1;
              } else if (OPTION_SKIP_KEYS.has(key)) {
                recordQuarantine(node, `{ ${key} }`);
              }
            }
          }
        }
        // Register test-case callback parameters so `ctx.skip()` / `t.skip()` / `testInfo.skip()` inside the body are caught.
        if (TEST_CASE_ROOTS.has(root)) {
          const callTitle = extractTitleFromCall(node) ?? currentTestTitle();
          for (const arg of node.arguments) {
            const inner = unwrapExpr(arg);
            if (ts.isArrowFunction(inner) || ts.isFunctionExpression(inner)) {
              childCallbacks ??= new Map();
              childCallbacks.set(inner, { title: callTitle, params: inner.parameters });
            }
          }
        }
      } else {
        // 3. Runtime context skip calls: `ctx.skip()`, `testInfo.skip()`, `t.skip()` (and bracket equivalents).
        const callee = unwrapExpr(node.expression);
        if (ts.isIdentifier(callee) && bindingOf(callee.text) === 'skip') {
          recordQuarantine(node, 'skip', currentTestTitle());
        }
        let targetIdent: ts.Identifier | null = null;
        if (ts.isPropertyAccessExpression(callee) && callee.name.text === 'skip') {
          const recv = unwrapExpr(callee.expression);
          if (ts.isIdentifier(recv)) targetIdent = recv;
        } else if (
          ts.isElementAccessExpression(callee) &&
          ts.isStringLiteralLike(callee.argumentExpression) &&
          callee.argumentExpression.text === 'skip'
        ) {
          const recv = unwrapExpr(callee.expression);
          if (ts.isIdentifier(recv)) targetIdent = recv;
        }
        if (
          targetIdent !== null &&
          !TEST_ROOT_IDENTIFIERS.has(targetIdent.text) &&
          (bindingOf(targetIdent.text) === 'context' || TEST_CONTEXT_NAMES.has(targetIdent.text))
        ) {
          recordQuarantine(node, `${targetIdent.text}.skip`, currentTestTitle());
        }
      }
    }
    ts.forEachChild(node, (child) => visit(child, childCallbacks));
  }

  visit(sf);
  return { callSites, browserGates, onlyCount };
}

// The bare tokens (especially "only") also occur frequently in prose. Limit AST work to
// possible member accesses, bracket keys and option properties. A line start or block
// comment end can separate the token from its punctuation, so keep those candidates too.
const MODIFIER = /\b(?:skip|todo|fixme|fails|skipIf|runIf|only)\b/;
const MEMBER = new RegExp(String.raw`(?:\.|^|\*\/)\s*${MODIFIER.source}`, 'm');
const BRACKET = new RegExp(String.raw`(?:\[|^|\*\/)\s*['"\x60]${MODIFIER.source}['"\x60]`, 'm');
const OPTION = new RegExp(String.raw`[{,]\s*['"\x60]?${MODIFIER.source}['"\x60]?\s*[:/,}=]`);

function mayHaveModifier(source: string): boolean {
  // TypeScript skips NEL and ZWSP as whitespace, but the \s in the patterns below does not match them.
  if (/[\u0085\u200B]/.test(source)) return true;
  // Let TypeScript decode escaped identifiers and literal keys.
  if (/\\u|(?:[{\[,]|\*\/|^)\s*['"\x60]\w*\\/m.test(source)) return true;
  return MODIFIER.test(source) && (MEMBER.test(source) || BRACKET.test(source) || OPTION.test(source));
}

function scanQuarantineCallSites(): QuarantineScanResult {
  const callSites: QuarantinedCall[] = [];
  let browserGates = 0;
  let onlyCount = 0;
  for (const file of listTestSources(TESTS_DIR)) {
    const relative = path.relative(ROOT, file);
    const source = readFileSync(file, 'utf8');
    if (!mayHaveModifier(source)) continue;
    const res = scanSourceForQuarantine(source, relative);
    callSites.push(...res.callSites);
    browserGates += res.browserGates;
    onlyCount += res.onlyCount;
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

describe('G-quarantine — AST scan of skip/todo/fixme/runIf(false)/options and zero `.only` modifiers', () => {
  let cached: QuarantineScanResult | undefined;
  const getScan = (): QuarantineScanResult => cached ??= scanQuarantineCallSites();
  const titles = ledgerTitles();

  it('has zero `.only` / `.only.each` / `{ only: true }` call sites in tests/', () => {
    const scan = getScan();
    expect(scan.onlyCount).toBe(0);
  });

  it('AST scanner catches .only, .skip, tagged .each, dynamic/shorthand options, runIf(false), and ctx/testInfo/t.skip()', () => {
    const sample = [
      "it.only('only test', () => {});",
      "describe.only.each([1])('only each', () => {});",
      "it.only.each`a\n${1}`('tagged only each', () => {});",
      "it('opt only', { only: true }, () => {});",
      "it('opt only false', { only: false }, () => {});",
      "it.skip('skip test', () => {});",
      "test.skip.each([1])('skip each', () => {});",
      "it.skip.each`a\n${1}`('tagged skip each', () => {});",
      "describe('opt skip', { skip: true }, () => {});",
      "it('opt skip cond', { skip: isCi }, () => {});",
      "it('opt skip shorthand', { skip }, () => {});",
      "it('opt todo', { todo: true }, () => {});",
      "it('opt fails', { fails: Boolean(1) }, () => {});",
      "it('opt fixme', { fixme: true }, () => {});",
      "it('opt skip false ok', { skip: false, todo: false, fails: false, fixme: false }, () => {});",
      "it.runIf(false)('runIf false', () => {});",
      "it('ctx skip', (ctx) => { ctx.skip(); });",
      "test('testInfo skip', async ({ page }, testInfo) => { testInfo.skip(); });",
      "test('t skip', (t) => { t.skip(); });",
      "function helper(cursor: { skip(): void }) { cursor.skip(); }",
      "it('non-test helper ok', () => { const reader = { skip() {} }; reader.skip(); });",
      "test.skip(browserName !== 'chromium', 'browser filter');",
    ].join('\n');
    const res = scanSourceForQuarantine(sample, 'tests/e2e/synthetic.spec.ts');
    expect(res.onlyCount).toBe(4);
    expect(res.browserGates).toBe(1);
    expect(res.callSites.map((c) => [c.kind, c.title])).toEqual([
      ['skip', 'skip test'],
      ['skip.each', 'skip each'],
      ['skip.each', 'tagged skip each'],
      ['{ skip: true }', 'opt skip'],
      ['{ skip }', 'opt skip cond'],
      ['{ skip }', 'opt skip shorthand'],
      ['{ todo: true }', 'opt todo'],
      ['{ fails }', 'opt fails'],
      ['{ fixme: true }', 'opt fixme'],
      ['runIf(false)', 'runIf false'],
      ['ctx.skip', 'ctx skip'],
      ['testInfo.skip', 'testInfo skip'],
      ['t.skip', 't skip'],
    ]);
  });

  it('exempts only known Playwright browsers in E2E files', () => {
    const gate = (name: string) => `test.skip(browserName !== '${name}', 'browser filter')`;
    const e2e = 'tests/e2e/synthetic.spec.ts';
    for (const browser of ['chromium', 'firefox', 'webkit']) {
      expect(scanSourceForQuarantine(gate(browser), e2e).browserGates).toBe(1);
    }
    expect(() => scanSourceForQuarantine(gate('typo'), e2e)).toThrow('untitled skip');
    expect(() => scanSourceForQuarantine(gate('chromium'), 'tests/sim/synthetic.test.ts')).toThrow('untitled skip');
  });

  it('tracks destructured skip callbacks including aliases and inner shadowing', () => {
    const source = [
      "it('x', ({ skip }) => skip())",
      "it('alias', ({ skip: omit }) => omit())",
      "it('shadow', ({ skip }) => { function helper(skip) { skip(); } })",
    ].join(';');
    expect(mayHaveModifier(source)).toBe(true);
    expect(scanSourceForQuarantine(source, 'synthetic.test.ts').callSites.map((c) => c.title)).toEqual(['x', 'alias']);
  });

  it('keeps every AST modifier spelling through the lexical prefilter', () => {
    for (const source of [
      "it['only']('x', fn)", "test.skipIf(flag)('x', fn)", "it.runIf(false)('x', fn)",
      "test('x', { skip }, fn)", "it('x', { timeout: 1, 'todo': flag }, fn)",
      "it('x', { /* note */ fails: true }, fn)", "test. // note\n fixme('x', fn)",
      "test('x', (ctx) => ctx['skip']())", "it.\\u006fnly('x', fn)", "it['sk\\x69p']('x', fn)",
    ]) {
      expect(mayHaveModifier(source), source).toBe(true);
    }
    expect(mayHaveModifier("it('only checks a value', fn)")).toBe(false);
  });

  it.each([['NEL', '\u0085'], ['ZWSP', '\u200B']])('catches modifiers separated by %s whitespace', (_name, ws) => {
    for (const [source, kind] of [
      [`it.${ws}skip('x', fn)`, 'skip'],
      [`it[${ws}'skip'${ws}]('x', fn)`, 'skip'],
      [`it('x', {${ws}skip: true }, fn)`, '{ skip: true }'],
    ] as const) {
      expect(mayHaveModifier(source), JSON.stringify(source)).toBe(true);
      expect(scanSourceForQuarantine(source, 'synthetic.test.ts').callSites, JSON.stringify(source)).toEqual([
        { file: 'synthetic.test.ts', line: 1, kind, title: 'x' },
      ]);
    }
    for (const source of [`it.${ws}only('x', fn)`, `it[${ws}'only']('x', fn)`, `it('x', {${ws}only: true }, fn)`]) {
      expect(mayHaveModifier(source), JSON.stringify(source)).toBe(true);
      expect(scanSourceForQuarantine(source, 'synthetic.test.ts').onlyCount, JSON.stringify(source)).toBe(1);
    }
  });

  it('every quarantined call site matches an exact ledger title (no untitled or unledgered skips)', () => {
    const scan = getScan();
    expect(new Set(scan.callSites.map((c) => c.title)).size).toBe(scan.callSites.length);
    for (const call of scan.callSites) {
      expect(titles, `${call.kind} at ${call.file}:${call.line}`).toContain(call.title);
    }
  });

  it('every ledger row still corresponds to a live quarantined call site (no stale rows)', () => {
    const scan = getScan();
    expect(new Set(titles).size).toBe(titles.length);
    const live = new Set(scan.callSites.map((c) => c.title));
    expect(titles.filter((t) => !live.has(t))).toEqual([]);
  });

  it('Golden Re-Freeze #1 cleared the ledger: ZERO quarantined call sites and ZERO ledger rows', () => {
    const scan = getScan();
    expect(scan.callSites.map((c) => [c.file, c.kind, c.title])).toEqual([]);
    expect(titles).toEqual([]);
  });
});

function cargoPackageVersion(toml: string): string | undefined {
  let inPackage = false;
  for (const raw of toml.split('\n')) {
    const line = raw.trim();
    if (line.startsWith('[')) inPackage = /^\[package\]\s*(?:#.*)?$/.test(line);
    if (inPackage && line.startsWith('version')) {
      const version = line.match(/^version\s*=\s*"([^"]+)"/);
      if (version) return version[1];
    }
  }
  return undefined;
}

describe('G-doc-pins — root docs & desktop manifests match live schema, CONTENT_HASH and release version (O20-4 / Q6)', () => {
  const formattedHash = String(CONTENT_HASH).replace(/\B(?=(\d{3})+(?!\d))/g, '_');

  it('ARCHITECTURE.md, docs/verification.md, and CORE_DESIGN.md quote the exact live SIM_SCHEMA_VERSION, REPLAY_FORMAT_VERSION and CONTENT_HASH', () => {
    const schemaRe = new RegExp(`SIM_SCHEMA_VERSION = ${SIM_SCHEMA_VERSION}(?![\\d_])`);
    const replayRe = new RegExp(`REPLAY_FORMAT_VERSION = ${REPLAY_FORMAT_VERSION}(?![\\d_])`);
    const hashRe = new RegExp(`CONTENT_HASH = ${formattedHash}(?![\\d_])`);
    for (const rel of ['ARCHITECTURE.md', 'docs/verification.md', 'CORE_DESIGN.md']) {
      const text = readFileSync(path.join(ROOT, rel), 'utf8');
      expect(text, `${rel} SIM_SCHEMA_VERSION`).toMatch(schemaRe);
      expect(text, `${rel} REPLAY_FORMAT_VERSION`).toMatch(replayRe);
      expect(text, `${rel} CONTENT_HASH`).toMatch(hashRe);
    }
  });

  it('ignores dependency versions before and after the Cargo package section', () => {
    const toml = '[dependencies]\nversion = "9.9.9"\n[package]\nversion = "1.2.3"\n[dependencies.other]\nversion = "4.5.6"';
    expect(cargoPackageVersion(toml)).toBe('1.2.3');
    expect(cargoPackageVersion(toml.replace('version = "1.2.3"', ''))).toBeUndefined();
  });

  it('package.json, src-tauri/tauri.conf.json, src-tauri/Cargo.toml, and src-tauri/Cargo.lock declare the exact same release version', () => {
    const pkgVersion = (JSON.parse(readFileSync(path.join(ROOT, 'package.json'), 'utf8')) as { version: string }).version;
    const tauriVersion = (
      JSON.parse(readFileSync(path.join(ROOT, 'src-tauri/tauri.conf.json'), 'utf8')) as { version: string }
    ).version;
    const cargoToml = readFileSync(path.join(ROOT, 'src-tauri/Cargo.toml'), 'utf8');
    const cargoLock = readFileSync(path.join(ROOT, 'src-tauri/Cargo.lock'), 'utf8');
    const lockBlock = cargoLock
      .split(/^\[\[package\]\]\s*$/m)
      .find((block) => /^name\s*=\s*"fire-sharker"\s*$/m.test(block));
    const lockMatch = lockBlock?.match(/^version\s*=\s*"([^"]+)"\s*$/m);
    expect(cargoPackageVersion(cargoToml)).toBe(pkgVersion);
    expect(lockMatch?.[1]).toBe(pkgVersion);
    expect(tauriVersion).toBe(pkgVersion);
    expect(pkgVersion).toMatch(/^\d+\.\d+\.\d+$/);
  });
});
