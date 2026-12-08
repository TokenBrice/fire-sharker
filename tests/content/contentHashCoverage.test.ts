/**
 * Fire Sharker v0.7 — Phase 0 Seat 0A `CONTENT_HASH` Coverage Oracle (IMPLEMENTATION_PLAN_V0.7.md §3.1).
 *
 * Binding-level AST inspection of `BASE_CONTENT` in `src/content/registry.ts` plus a live
 * mutation-sensitivity sweep over every bound table. The strict v0.7 gate (every sim-imported content
 * table — including `flightPaths` and `threatRanks` — is hashed) is quarantined in `tests/QUARANTINE.md`
 * until Wave 3.0 wires the expanded `BASE_CONTENT`; it goes green in Wave 3.2B.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import ts from 'typescript';
import { CONTENT_HASH, CONTENT_REGISTRY, computeContentHash } from '@content/registry';
import type { ContentRegistry } from '@content/types';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const SRC_DIR = path.join(ROOT, 'src');
const CONTENT_DIR = path.join(SRC_DIR, 'content');
const SIM_DIR = path.join(SRC_DIR, 'sim');
const REGISTRY_PATH = path.join(CONTENT_DIR, 'registry.ts');
const ALIAS_MAP: Readonly<Record<string, string>> = {
  '@sim/': path.join(SRC_DIR, 'sim') + path.sep,
  '@content/': CONTENT_DIR + path.sep,
  '@render/': path.join(SRC_DIR, 'render') + path.sep,
  '@audio/': path.join(SRC_DIR, 'audio') + path.sep,
  '@platform/': path.join(SRC_DIR, 'platform') + path.sep,
  '@app/': path.join(SRC_DIR, 'app') + path.sep,
  '@ui/': path.join(SRC_DIR, 'ui') + path.sep,
};

/** Modules under `src/content/` that are not gameplay tables (types / save schemas / pure functions / UI strings). */
const NON_TABLE_CONTENT_MODULES: readonly string[] = ['types', 'saveTypes', 'unlockRules', 'display', 'strings.en'];
/** v1/v2 meta layers still imported by `src/sim/**` on `v07-base`; Wave 3.3 deletes them, so this allowlist must shrink with them. */
const RETIRED_META_CONTENT_MODULES: readonly string[] = ['boons', 'contracts', 'liveries', 'mastery', 'mirror'];
/** Render/UI-only SSoT that must NEVER be imported by `src/sim/**` (§2). */
const RENDER_ONLY_CONTENT_MODULES: readonly string[] = ['planeHulls'];

/* ------------------------------------------------------------------ */
/* Source helpers                                                      */
/* ------------------------------------------------------------------ */

function parse(fileName: string, sourceText: string): ts.SourceFile {
  return ts.createSourceFile(fileName, sourceText, ts.ScriptTarget.Latest, true);
}

function listTsFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) out.push(...listTsFiles(full));
    else if (entry.endsWith('.ts') && !entry.endsWith('.d.ts')) out.push(full);
  }
  return out;
}

/** Resolves an import specifier to a `src/content` module key (`'bosses'`, `'sectors/sector1'`, `'classic'`), or null. */
function resolveContentModule(specifier: string, fromFile: string): string | null {
  let absolute: string | null = null;
  for (const [alias, target] of Object.entries(ALIAS_MAP)) {
    if (specifier.startsWith(alias)) {
      absolute = path.join(target, specifier.slice(alias.length));
      break;
    }
  }
  if (absolute === null) {
    if (!specifier.startsWith('.')) return null;
    absolute = path.resolve(path.dirname(fromFile), specifier);
  }
  const normalized = path.normalize(absolute);
  if (!normalized.startsWith(CONTENT_DIR + path.sep)) return null;
  return normalized.slice(CONTENT_DIR.length + 1).replace(/\.ts$/, '').replace(/\/index$/, '');
}

interface ContentImport {
  readonly module: string;
  readonly typeOnly: boolean;
}

function isTypeOnlyImportClause(clause: ts.ImportClause | undefined, bindings: ts.NamedImportBindings | undefined): boolean {
  if (clause?.isTypeOnly) return true;
  if (bindings === undefined) return true; // `import './x'` side-effect import: no bindings, nothing to hash
  if (ts.isNamespaceImport(bindings)) return false;
  return bindings.elements.every((el) => el.isTypeOnly);
}

/** Every `@content/*` (or relative `src/content`) import in a file, tagged type-only vs value-level. */
function contentImportsOfFile(file: string, sf: ts.SourceFile): ContentImport[] {
  const out: ContentImport[] = [];
  for (const statement of sf.statements) {
    if (ts.isImportDeclaration(statement) && ts.isStringLiteral(statement.moduleSpecifier)) {
      const module = resolveContentModule(statement.moduleSpecifier.text, file);
      if (module === null) continue;
      out.push({ module, typeOnly: isTypeOnlyImportClause(statement.importClause, statement.importClause?.namedBindings) });
      continue;
    }
    if (ts.isExportDeclaration(statement) && statement.moduleSpecifier !== undefined && ts.isStringLiteral(statement.moduleSpecifier)) {
      const module = resolveContentModule(statement.moduleSpecifier.text, file);
      if (module === null) continue;
      const typeOnly = statement.isTypeOnly || (statement.exportClause !== undefined && ts.isNamedExports(statement.exportClause) && statement.exportClause.elements.every((el) => el.isTypeOnly));
      out.push({ module, typeOnly });
    }
  }
  return out;
}

/** Value-level (runtime) content modules imported by `src/sim/**`. */
function simValueContentImports(): Set<string> {
  const modules = new Set<string>();
  for (const file of listTsFiles(SIM_DIR)) {
    const sf = parse(file, readFileSync(file, 'utf8'));
    for (const imp of contentImportsOfFile(file, sf)) if (!imp.typeOnly) modules.add(imp.module);
  }
  return modules;
}

interface BaseContentBinding {
  readonly key: string;
  readonly localIdentifier: string;
  /** `src/content` module the identifier is imported from (null for locals assembled inside `registry.ts`). */
  readonly module: string | null;
}

interface RegistryAst {
  readonly bindings: readonly BaseContentBinding[];
  /** Modules reachable from any binding (direct import or local assembled from content imports). */
  readonly boundModules: Set<string>;
  readonly keys: string[];
}

function registryAst(): RegistryAst {
  const sf = parse(REGISTRY_PATH, readFileSync(REGISTRY_PATH, 'utf8'));
  const importedLocals = new Map<string, string>();
  const localConsts = new Map<string, ts.VariableDeclaration>();
  const baseContent = new Map<string, ts.Expression>();
  for (const statement of sf.statements) {
    if (ts.isImportDeclaration(statement) && ts.isStringLiteral(statement.moduleSpecifier) && statement.importClause?.namedBindings !== undefined && ts.isNamedImports(statement.importClause.namedBindings)) {
      const module = resolveContentModule(statement.moduleSpecifier.text, REGISTRY_PATH);
      if (module === null) continue;
      for (const el of statement.importClause.namedBindings.elements) importedLocals.set(el.name.text, module);
      continue;
    }
    if (ts.isVariableStatement(statement)) {
      for (const decl of statement.declarationList.declarations) {
        if (!ts.isIdentifier(decl.name)) continue;
        localConsts.set(decl.name.text, decl);
        const typeText = decl.type !== undefined ? decl.type.getText(sf) : '';
        if (typeText.startsWith("Omit<ContentRegistry, 'contentHash'>") && decl.initializer !== undefined && ts.isObjectLiteralExpression(decl.initializer)) {
          for (const prop of decl.initializer.properties) {
            if (ts.isPropertyAssignment(prop)) baseContent.set(prop.name.getText(sf).replace(/^['"]|['"]$/g, ''), prop.initializer);
          }
        }
      }
    }
  }
  const bindings: BaseContentBinding[] = [];
  const boundModules = new Set<string>();
  for (const [key, initializer] of baseContent) {
    if (!ts.isIdentifier(initializer)) throw new Error(`BASE_CONTENT.${key} must be a bare identifier binding (got ${initializer.getText(sf)})`);
    const local = initializer.text;
    const direct = importedLocals.get(local);
    if (direct !== undefined) {
      bindings.push({ key, localIdentifier: local, module: direct });
      boundModules.add(direct);
      continue;
    }
    const localDecl = localConsts.get(local);
    if (localDecl === undefined || localDecl.initializer === undefined) throw new Error(`BASE_CONTENT.${key} identifier ${local} is neither a content import nor a registry.ts const`);
    let referenced = 0;
    const visit = (node: ts.Node): void => {
      if (ts.isIdentifier(node)) {
        const module = importedLocals.get(node.text);
        if (module !== undefined) {
          referenced += 1;
          boundModules.add(module);
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(localDecl.initializer);
    bindings.push({ key, localIdentifier: local, module: null });
    if (referenced === 0 && key !== 'sectorOrder' && key !== 'classicSectorOrder') throw new Error(`local ${local} must assemble content imports`);
  }
  return { bindings, boundModules, keys: Array.from(baseContent.keys()) };
}

/** Content modules imported at runtime by `src/sim/**` that are gameplay tables (not types / functions / UI text). */
function simImportedTableModules(): string[] {
  const nonTables = new Set([...NON_TABLE_CONTENT_MODULES, ...RETIRED_META_CONTENT_MODULES]);
  return [...simValueContentImports()].filter((m) => !nonTables.has(m)).sort();
}

/* ------------------------------------------------------------------ */
/* Binding-level AST checks                                            */
/* ------------------------------------------------------------------ */

describe('v0.7 Phase 0A — BASE_CONTENT binding-level AST coverage', () => {
  const ast = registryAst();

  it('BASE_CONTENT binds exactly the 13 v0.6 tables by identifier, in registry key order', () => {
    expect(ast.keys).toEqual([
      'airframes',
      'weapons',
      'evolutions',
      'modules',
      'blueprints',
      'retrofits',
      'enemies',
      'ordnance',
      'bosses',
      'sectors',
      'sectorOrder',
      'classicSectors',
      'classicSectorOrder',
    ]);
    expect(Object.keys(CONTENT_REGISTRY).filter((k) => k !== 'contentHash')).toEqual(ast.keys);
    expect(ast.bindings.map((b) => b.localIdentifier)).toEqual([
      'AIRFRAMES',
      'WEAPONS',
      'EVOLUTIONS',
      'MODULES',
      'BLUEPRINTS',
      'RETROFITS',
      'ENEMIES',
      'ORDNANCE',
      'BOSSES',
      'SECTORS',
      'SECTOR_ORDER',
      'CLASSIC_SECTORS',
      'CLASSIC_SECTOR_ORDER',
    ]);
    expect(ast.bindings.filter((b) => b.module === null).map((b) => b.key).sort()).toEqual(['sectorOrder', 'sectors']);
    for (const binding of ast.bindings) {
      // Every table module lives under src/content and is imported by the registry, never from src/sim or src/render.
      if (binding.module !== null) expect(binding.module.startsWith('sim') || binding.module.startsWith('render'), binding.key).toBe(false);
    }
  });

  it('the SECTORS local assembles the 6 Core sector imports and sectorOrder lists them in order', () => {
    expect([...ast.boundModules].sort()).toEqual([
      'airframes',
      'bosses',
      'classic',
      'enemies',
      'modules',
      'retrofits',
      'sectors/sector1',
      'sectors/sector2',
      'sectors/sector3',
      'sectors/sector4',
      'sectors/sector5',
      'sectors/sector6',
      'weapons',
    ]);
    expect(CONTENT_REGISTRY.sectorOrder).toEqual(['sec_1_emerald_foothills', 'sec_2_azure_armada', 'sec_3_foundry_rail', 'sec_4_scorched_dune', 'sec_5_frostbound_perimeter', 'sec_6_sky_citadel']);
    expect(CONTENT_REGISTRY.classicSectorOrder).toEqual(['classic_s1', 'classic_s2', 'classic_s3', 'classic_s4', 'classic_s5', 'classic_s6', 'classic_s7', 'classic_s8', 'classic_s9', 'classic_s10']);
  });

  it('computeContentHash over the live BASE_CONTENT tables reproduces CONTENT_HASH', () => {
    const { contentHash: _omitted, ...base } = CONTENT_REGISTRY;
    expect(computeContentHash(base)).toBe(CONTENT_HASH);
    expect(CONTENT_REGISTRY.contentHash).toBe(CONTENT_HASH);
  });

  it('mutating any single table currently in BASE_CONTENT changes computeContentHash', () => {
    const { contentHash: _omitted, ...base } = CONTENT_REGISTRY;
    const mutatedKeys: string[] = [];
    for (const key of Object.keys(base)) {
      const clone = structuredClone(base) as unknown as Record<string, unknown>;
      const table = clone[key];
      expect(mutateFirstLeaf(table), key).toBe(true);
      const hash = computeContentHash(clone as unknown as Omit<ContentRegistry, 'contentHash'>);
      expect(hash, key).not.toBe(CONTENT_HASH);
      // Every other table is untouched: restoring the mutated table restores the hash.
      expect(computeContentHash(base)).toBe(CONTENT_HASH);
      mutatedKeys.push(key);
    }
    expect(mutatedKeys).toEqual(Object.keys(base));
    // Distinct tables mutate into distinct hashes (no table is shadowed by another).
    const hashes = new Set<number>();
    for (const key of Object.keys(base)) {
      const clone = structuredClone(base) as unknown as Record<string, unknown>;
      mutateFirstLeaf(clone[key]);
      hashes.add(computeContentHash(clone as unknown as Omit<ContentRegistry, 'contentHash'>));
    }
    expect(hashes.size).toBe(Object.keys(base).length);
  });

  it('render-only planeHulls is never imported by src/sim (hashed tables stay the only sim content surface)', () => {
    const imported = simValueContentImports();
    for (const module of RENDER_ONLY_CONTENT_MODULES) expect(imported.has(module), module).toBe(false);
  });

  it('HEAD gap ledger: flightPaths and threatRanks are the only sim-imported gameplay tables missing from BASE_CONTENT', () => {
    const missing = simImportedTableModules().filter((m) => !ast.boundModules.has(m));
    // Characterizes the v07-base failure the Wave 3.0 expansion closes; Phase 3.2B flips this to [].
    expect(missing).toEqual(['flightPaths', 'threatRanks']);
  });
});

/* ------------------------------------------------------------------ */
/* Quarantined strict v0.7 gate (Wave 3.0 / 3.2B)                      */
/* ------------------------------------------------------------------ */

describe('v0.7 Phase 0A — strict CONTENT_HASH gate (quarantined until Wave 3.0)', () => {
  it.skip('v0.7 BASE_CONTENT hashes every sim-imported content table including flightPaths and threatRanks', () => {
    const ast = registryAst();
    const imported = simValueContentImports();
    // Allowlist hygiene: every non-table / retired entry must still exist as a sim import, else prune it.
    for (const module of [...NON_TABLE_CONTENT_MODULES, ...RETIRED_META_CONTENT_MODULES]) {
      expect(imported.has(module), `stale allowlist entry ${module}`).toBe(true);
    }
    for (const module of RENDER_ONLY_CONTENT_MODULES) expect(imported.has(module), module).toBe(false);
    expect(simImportedTableModules().filter((m) => !ast.boundModules.has(m))).toEqual([]);
    for (const module of ['flightPaths', 'threatRanks']) {
      expect(ast.boundModules.has(module), module).toBe(true);
      expect(ast.keys.includes(module), `${module} key`).toBe(true);
    }
  });
});

/** Depth-first mutation of the first primitive leaf (number +1, string + '#', boolean flip). Returns false when nothing to mutate. */
function mutateFirstLeaf(value: unknown): boolean {
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) {
      const el = value[i];
      if (isPrimitiveLeaf(el)) {
        value[i] = bumpLeaf(el);
        return true;
      }
      if (mutateFirstLeaf(el)) return true;
    }
    return false;
  }
  if (value !== null && typeof value === 'object') {
    for (const key of Object.keys(value)) {
      const record = value as Record<string, unknown>;
      const el = record[key];
      if (isPrimitiveLeaf(el)) {
        record[key] = bumpLeaf(el);
        return true;
      }
      if (mutateFirstLeaf(el)) return true;
    }
  }
  return false;
}

function isPrimitiveLeaf(value: unknown): value is number | string | boolean {
  return typeof value === 'number' || typeof value === 'string' || typeof value === 'boolean';
}

function bumpLeaf(value: number | string | boolean): number | string | boolean {
  if (typeof value === 'number') return value + 1;
  if (typeof value === 'string') return `${value}#`;
  return !value;
}
