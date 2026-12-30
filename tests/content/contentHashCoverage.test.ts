/**
 * Fire Sharker v0.7 — `CONTENT_HASH` Coverage Gate (IMPLEMENTATION_PLAN_V0.7.md §2 / §3.1).
 *
 * Binding-level AST inspection of `BASE_CONTENT` in `src/content/registry.ts` plus a live
 * mutation-sensitivity sweep over every bound table. Wave 3.0 expanded `BASE_CONTENT` with the 7 v0.7
 * tables (`weaponPlanes`, `weaponUpgrades`, `systemModules`, `draftSchedule`, `doctrineKits`,
 * `threatRanks`, `flightPaths`); Wave 3.2B un-quarantined the strict gate so every runtime content
 * import of `src/sim/**` is a hashed table and render-only `planeHulls.ts` stays outside the hash.
 * Core V2 Wave 0 (D-083) adds the 16th table, `trophyBoons` (Boss Trophy Boons, `upgradeMask` bits 9..14).
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import ts from 'typescript';
import { CLASSIC_PAR_BUILD_BY_STAGE } from '@content/classic';
import { ARCADE_PURE_BOSS_HP_BPS } from '@content/draftSchedule';
import { CONTENT_HASH, CONTENT_REGISTRY, computeContentHash } from '@content/registry';
import { SYSTEM_MODULE_PARAMS } from '@content/systemModules';
import type { ContentRegistry } from '@content/types';
import * as systemModulesModule from '@content/systemModules';
import * as weaponPlanesModule from '@content/weaponPlanes';
import * as simConstants from '@sim/constants';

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

/**
 * Modules under `src/content/` that are not gameplay tables. After the Wave 3.1A cut-over `src/sim/**`
 * value-imports ONLY the pure helper functions of `types` (`getWeaponTier`, `isClassicSectorId`,
 * `resolveCampaignOrder`, `resolveSectorDef`); every table arrives through the hashed registry.
 */
const NON_TABLE_CONTENT_MODULES: readonly string[] = ['types'];
/** Presentation-only modules that must NEVER be imported by `src/sim/**` (§2) and never bound into `BASE_CONTENT`. */
const RENDER_ONLY_CONTENT_MODULES: readonly string[] = ['planeHulls', 'bannerCopy'];
/** Canonical §2 gameplay tables Wave 3.0 hashed into `BASE_CONTENT` (7 new v0.7 tables + the 2 former HEAD gaps). */
const WAVE_3_0_NEW_TABLES: readonly string[] = [
  'weaponPlanes',
  'weaponUpgrades',
  'systemModules',
  'draftSchedule',
  'doctrineKits',
  'threatRanks',
  'flightPaths',
];
const WAVE_3_0_IDENTIFIERS: Readonly<Record<string, string>> = {
  weaponPlanes: 'WEAPON_PLANES',
  weaponUpgrades: 'WEAPON_UPGRADES',
  systemModules: 'SYSTEM_MODULES',
  draftSchedule: 'DRAFT_SCHEDULE',
  doctrineKits: 'DOCTRINE_KITS',
  threatRanks: 'THREAT_RANKS',
  flightPaths: 'BUILTIN_FLIGHT_PATHS',
};

/* ------------------------------------------------------------------ */
/* Source helpers                                                      */
/* ------------------------------------------------------------------ */

function parse(fileName: string, sourceText: string): ts.SourceFile {
  return ts.createSourceFile(fileName, sourceText, ts.ScriptTarget.Latest, true);
}

/** `.ts`, `.tsx`, `.mts` and `.cts`, including their `.d.*` declaration forms. */
function isTsSource(name: string): boolean {
  return /\.(?:tsx|[cm]?ts)$/.test(name);
}

function listTsFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) out.push(...listTsFiles(full));
    else if (isTsSource(entry)) out.push(full);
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
  // Drop the module extension (`.js` specifiers resolve to `.ts` sources) before the `/index` suffix.
  return normalized
    .slice(CONTENT_DIR.length + 1)
    .split(path.sep)
    .join('/')
    .replace(/(?:\.d)?\.[cm]?[jt]sx?$/, '')
    .replace(/\/index$/, '');
}

interface ContentImport {
  readonly module: string;
  readonly typeOnly: boolean;
  readonly names: readonly string[];
}

function isTypeOnlyImportClause(clause: ts.ImportClause | undefined): boolean {
  if (clause?.isTypeOnly) return true;
  // Side effects, a default binding (even alongside type specifiers), and namespaces are runtime imports.
  if (!clause || clause.name) return false;
  const bindings = clause.namedBindings;
  return !!bindings && ts.isNamedImports(bindings) && bindings.elements.length > 0 && bindings.elements.every((el) => el.isTypeOnly);
}

/** Use the exported names, so local aliases cannot change the helper allowlist. */
function contentImportsOfFile(file: string, sf: ts.SourceFile): ContentImport[] {
  const out: ContentImport[] = [];
  function add(specifier: ts.Expression, typeOnly: boolean, names: string[]): void {
    if (!ts.isStringLiteralLike(specifier)) return;
    const module = resolveContentModule(specifier.text, file);
    if (module === null) return;
    out.push({ module, typeOnly, names: typeOnly ? [] : names.length ? names : ['<side-effect>'] });
  }
  function visit(node: ts.Node): void {
    if (ts.isImportDeclaration(node)) {
      const clause = node.importClause;
      const bindings = clause?.namedBindings;
      const names = clause?.name ? ['default'] : [];
      if (bindings && ts.isNamespaceImport(bindings)) names.push('*');
      else if (bindings) {
        for (const el of bindings.elements) if (!el.isTypeOnly) names.push((el.propertyName ?? el.name).text);
      }
      add(node.moduleSpecifier, isTypeOnlyImportClause(clause), names);
    } else if (ts.isExportDeclaration(node) && node.moduleSpecifier) {
      const clause = node.exportClause;
      const elements = clause && ts.isNamedExports(clause) ? clause.elements : undefined;
      const names = elements?.filter((el) => !el.isTypeOnly).map((el) => (el.propertyName ?? el.name).text) ?? ['*'];
      add(node.moduleSpecifier, node.isTypeOnly || (!!elements?.length && names.length === 0), names);
    } else if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument)) {
      add(node.argument.literal, true, []);
    } else if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword && node.arguments[0]) {
      add(node.arguments[0], false, ['*']);
    }
    ts.forEachChild(node, visit);
  }
  visit(sf);
  return out;
}

function scanSimImports(): ContentImport[] {
  return listTsFiles(SIM_DIR).flatMap((file) => contentImportsOfFile(file, parse(file, readFileSync(file, 'utf8'))));
}

let cachedImports: ContentImport[] | undefined;
function simImports(): ContentImport[] {
  return cachedImports ??= scanSimImports();
}

function simValueContentImports(): Set<string> {
  return new Set(simImports().filter((imp) => !imp.typeOnly).map((imp) => imp.module));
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

function registryAst(sf: ts.SourceFile): RegistryAst {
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

/** Content modules imported at runtime by `src/sim/**` that are gameplay tables (not the pure `types` helpers). */
function simImportedTableModules(): string[] {
  const nonTables = new Set(NON_TABLE_CONTENT_MODULES);
  return [...simValueContentImports()].filter((m) => !nonTables.has(m)).sort();
}

const registrySource = parse(REGISTRY_PATH, readFileSync(REGISTRY_PATH, 'utf8'));
const ast = registryAst(registrySource);
const registryImportedModules = new Set(contentImportsOfFile(REGISTRY_PATH, registrySource).map((imp) => imp.module));

/* ------------------------------------------------------------------ */
/* Binding-level AST checks                                            */
/* ------------------------------------------------------------------ */

describe('v0.7 BASE_CONTENT binding-level AST coverage', () => {

  it('BASE_CONTENT binds exactly the 20 live §2/v0.9 tables by identifier, in registry key order (Wave 3.3 contracted the 5 legacy tables; Q4 hardened 4 tuning surfaces)', () => {
    expect(ast.keys).toEqual([
      'weaponPlanes',
      'chassisRuleParams',
      'weapons',
      'weaponUpgrades',
      'systemModules',
      'systemModuleParams',
      'draftSchedule',
      'arcadePureBossHpBps',
      'doctrineKits',
      'threatRanks',
      'flightPaths',
      'enemies',
      'ordnance',
      'bosses',
      'sectors',
      'sectorOrder',
      'classicSectors',
      'classicSectorOrder',
      'classicParBuildByStage',
      'trophyBoons',
    ]);
    expect(Object.keys(CONTENT_REGISTRY).filter((k) => k !== 'contentHash')).toEqual(ast.keys);
    expect(ast.bindings.map((b) => b.localIdentifier)).toEqual([
      'WEAPON_PLANES',
      'CHASSIS_RULE_PARAMS',
      'WEAPONS',
      'WEAPON_UPGRADES',
      'SYSTEM_MODULES',
      'SYSTEM_MODULE_PARAMS',
      'DRAFT_SCHEDULE',
      'ARCADE_PURE_BOSS_HP_BPS',
      'DOCTRINE_KITS',
      'THREAT_RANKS',
      'BUILTIN_FLIGHT_PATHS',
      'ENEMIES',
      'ORDNANCE',
      'BOSSES',
      'SECTORS',
      'SECTOR_ORDER',
      'CLASSIC_SECTORS',
      'CLASSIC_SECTOR_ORDER',
      'CLASSIC_PAR_BUILD_BY_STAGE',
      'TROPHY_BOONS',
    ]);
    expect(ast.bindings.filter((b) => b.module === null).map((b) => b.key).sort()).toEqual(['draftSchedule', 'sectorOrder', 'sectors']);
    for (const binding of ast.bindings) {
      // Every table module lives under src/content and is imported by the registry, never from src/sim or src/render.
      if (binding.module !== null) expect(binding.module.startsWith('sim') || binding.module.startsWith('render'), binding.key).toBe(false);
    }
  });

  it('every Wave 3.0 table is bound by its own identifier to its own content module', () => {
    const byKey = new Map(ast.bindings.map((b) => [b.key, b]));
    for (const table of WAVE_3_0_NEW_TABLES) {
      const binding = byKey.get(table);
      expect(binding, `${table} key`).toBeDefined();
      // `draftSchedule` is the one Wave 3.0 table assembled in registry.ts from 3 `draftSchedule.ts` imports.
      if (table === 'draftSchedule') expect(binding!.module, `${table} local`).toBeNull();
      else expect(binding!.module, `${table} module`).toBe(table);
      expect(binding!.localIdentifier, `${table} identifier`).toBe(WAVE_3_0_IDENTIFIERS[table]);
      expect(ast.boundModules.has(table), `${table} bound`).toBe(true);
      expect(CONTENT_REGISTRY[table as keyof Omit<ContentRegistry, 'contentHash'>], `${table} live`).toBeDefined();
    }
  });

  it('the SECTORS and DRAFT_SCHEDULE locals assemble their content imports and both campaign orders list every stage in order', () => {
    expect([...ast.boundModules].sort()).toEqual([
      'bosses',
      'classic',
      'doctrineKits',
      'draftSchedule',
      'enemies',
      'flightPaths',
      'sectors/sector1',
      'sectors/sector10',
      'sectors/sector2',
      'sectors/sector3',
      'sectors/sector4',
      'sectors/sector5',
      'sectors/sector6',
      'sectors/sector7',
      'sectors/sector8',
      'sectors/sector9',
      'systemModules',
      'threatRanks',
      'trophyBoons',
      'weaponPlanes',
      'weaponUpgrades',
      'weapons',
    ]);
    expect(CONTENT_REGISTRY.sectorOrder).toEqual([
      'sec_1_emerald_foothills',
      'sec_2_azure_armada',
      'sec_3_foundry_rail',
      'sec_4_scorched_dune',
      'sec_5_frostbound_perimeter',
      'sec_6_sky_citadel',
      'sec_7_volcanic_caldera',
      'sec_8_tempest_trench',
      'sec_9_iron_bastion',
      'sec_10_apex_overlord',
    ]);
    expect(CONTENT_REGISTRY.classicSectorOrder).toEqual(['classic_s1', 'classic_s2', 'classic_s3', 'classic_s4', 'classic_s5', 'classic_s6', 'classic_s7', 'classic_s8', 'classic_s9', 'classic_s10']);
    expect(CONTENT_REGISTRY.draftSchedule.core.map((e) => e.sectorId)).toEqual([...CONTENT_REGISTRY.sectorOrder]);
    expect(CONTENT_REGISTRY.draftSchedule.classic.map((e) => e.sectorId)).toEqual([...CONTENT_REGISTRY.classicSectorOrder ?? []]);
  });

  it('computeContentHash over the live BASE_CONTENT tables reproduces CONTENT_HASH', () => {
    const { contentHash: _omitted, ...base } = CONTENT_REGISTRY;
    expect(computeContentHash(base)).toBe(CONTENT_HASH);
    expect(CONTENT_REGISTRY.contentHash).toBe(CONTENT_HASH);
  });

  it('mutating EVERY table in BASE_CONTENT changes computeContentHash (none is shadowed by another)', () => {
    const { contentHash: _omitted, ...base } = CONTENT_REGISTRY;
    const keys = Object.keys(base);
    expect(keys).toEqual(ast.keys);
    const hashes = new Set<number>();
    for (const key of keys) {
      const table = structuredClone(base[key as keyof typeof base]);
      if (!isPrimitiveLeaf(table)) expect(mutateFirstLeaf(table), key).toBe(true);
      const hash = computeContentHash({ ...base, [key]: isPrimitiveLeaf(table) ? bumpLeaf(table) : table });
      expect(hash, key).not.toBe(CONTENT_HASH);
      hashes.add(hash);
    }
    // The sweep must leave the shared registry intact and yield a distinct hash for every table.
    expect(computeContentHash(base)).toBe(CONTENT_HASH);
    expect(hashes.size).toBe(keys.length);
  });

  it('Q4 N18-1: binds SYSTEM_MODULE_PARAMS, all chassis constants, ARCADE_PURE_BOSS_HP_BPS, and CLASSIC_PAR_BUILD_BY_STAGE into BASE_CONTENT / CONTENT_HASH', () => {
    expect(CONTENT_REGISTRY.systemModuleParams).toBe(SYSTEM_MODULE_PARAMS);
    expect(CONTENT_REGISTRY.chassisRuleParams).toBe(weaponPlanesModule.CHASSIS_RULE_PARAMS);
    expect(CONTENT_REGISTRY.arcadePureBossHpBps).toBe(ARCADE_PURE_BOSS_HP_BPS);
    expect(CONTENT_REGISTRY.classicParBuildByStage).toBe(CLASSIC_PAR_BUILD_BY_STAGE);

    // Every exported WASP_*, SHRIKE_CLOSE_AIR_*, CHAKRAM_CATCH_*, CHAKRAM_TEMPO_* constant in weaponPlanes.ts is bound.
    const expectedChassisKeys = Object.keys(weaponPlanesModule)
      .filter((k) => /^(?:WASP_|SHRIKE_CLOSE_AIR_|CHAKRAM_CATCH_|CHAKRAM_TEMPO_)/.test(k))
      .sort();
    expect(expectedChassisKeys.length).toBeGreaterThanOrEqual(20);
    expect(Object.keys(CONTENT_REGISTRY.chassisRuleParams).sort()).toEqual(expectedChassisKeys);
    for (const k of expectedChassisKeys) {
      expect((CONTENT_REGISTRY.chassisRuleParams as Record<string, unknown>)[k], k).toBe(
        (weaponPlanesModule as Record<string, unknown>)[k],
      );
    }

    // Mutating any individual constant in each of the 4 surfaces shifts CONTENT_HASH.
    const { contentHash: _omitted, ...base } = CONTENT_REGISTRY;
    for (const k of Object.keys(SYSTEM_MODULE_PARAMS) as (keyof typeof SYSTEM_MODULE_PARAMS)[]) {
      const clone = { ...base, systemModuleParams: { ...base.systemModuleParams, [k]: SYSTEM_MODULE_PARAMS[k] + 1 } };
      expect(computeContentHash(clone), `systemModuleParams.${k}`).not.toBe(CONTENT_HASH);
    }
    for (const k of expectedChassisKeys) {
      const value = base.chassisRuleParams[k as keyof typeof base.chassisRuleParams];
      const clone = { ...base, chassisRuleParams: { ...base.chassisRuleParams, [k]: value + 1 } };
      expect(computeContentHash(clone), `chassisRuleParams.${k}`).not.toBe(CONTENT_HASH);
    }
    const arcadeClone = { ...base, arcadePureBossHpBps: ARCADE_PURE_BOSS_HP_BPS + 1 };
    expect(computeContentHash(arcadeClone), 'arcadePureBossHpBps').not.toBe(CONTENT_HASH);

    const classicParClone = { ...base, classicParBuildByStage: structuredClone(base.classicParBuildByStage) };
    (classicParClone.classicParBuildByStage[0] as { parWeaponLevel: number }).parWeaponLevel += 1;
    expect(computeContentHash(classicParClone), 'classicParBuildByStage[0]').not.toBe(CONTENT_HASH);
  });

  it('Q4 N18-5: Uint8Array fast hashing is deterministic, byte/length-sensitive, and type-distinct from Array', () => {
    const { contentHash: _omitted, ...base } = CONTENT_REGISTRY;
    const tiles = base.classicSectors!.classic_s1.tilemap!.tiles;
    expect(tiles).toBeInstanceOf(Uint8Array);
    expect(computeContentHash(base)).toBe(CONTENT_HASH);

    // Mutating a single byte inside a Uint8Array tilemap changes the hash.
    const withTiles = (tiles: Uint8Array | readonly number[]) => {
      const sectors = base.classicSectors!;
      const stage = sectors.classic_s1;
      return { ...base, classicSectors: { ...sectors, classic_s1: { ...stage, tilemap: { ...stage.tilemap!, tiles } } } };
    };
    const clonedTiles = tiles.slice() as Uint8Array;
    const byteClone = withTiles(clonedTiles);
    clonedTiles[clonedTiles.length - 1] = (clonedTiles[clonedTiles.length - 1]! ^ 1) & 0xff;
    const hByte = computeContentHash(byteClone);
    expect(hByte).not.toBe(CONTENT_HASH);
    expect(computeContentHash(byteClone)).toBe(hByte);

    // Changing Uint8Array length changes the hash even when prefix bytes match.
    const extended = new Uint8Array(clonedTiles.length + 1);
    extended.set(tiles);
    const lenClone = withTiles(extended);
    expect(computeContentHash(lenClone)).not.toBe(CONTENT_HASH);

    // Uint8Array uses its own byte tag ('B'), distinct from a plain number[] ('A') with identical contents.
    const arrClone = withTiles(Array.from(tiles));
    expect(computeContentHash(arrClone)).not.toBe(CONTENT_HASH);
  });

  it('gap ledger: no sim-imported gameplay table is missing from BASE_CONTENT (the v07-base flightPaths / threatRanks gap is closed)', () => {
    const missing = simImportedTableModules().filter((m) => !ast.boundModules.has(m));
    expect(missing).toEqual([]);
    for (const module of ['flightPaths', 'threatRanks']) expect(ast.boundModules.has(module), module).toBe(true);
  });

  it('render-only planeHulls is never imported by src/sim nor bound into BASE_CONTENT (hashed tables stay the only sim content surface)', () => {
    const imported = simValueContentImports();
    for (const module of RENDER_ONLY_CONTENT_MODULES) {
      expect(simImports().some((imp) => imp.module === module), module + ' type or value import').toBe(false);
      expect(imported.has(module), `${module} sim import`).toBe(false);
      expect(ast.keys.includes(module), `${module} BASE_CONTENT key`).toBe(false);
      expect(Object.keys(CONTENT_REGISTRY).includes(module), `${module} CONTENT_REGISTRY key`).toBe(false);
    }
  });
});

/* ------------------------------------------------------------------ */
/* Strict v0.7 gate (un-quarantined in Wave 3.2B)                       */
/* ------------------------------------------------------------------ */

describe('v0.7 strict CONTENT_HASH gate', () => {
  it.each([
    ["import item from '@content/types'", ['default']],
    ["import item, { type T } from '@content/types'", ['default']],
    ["import * as items from '@content/types'", ['*']],
    ["import '@content/types'", ['<side-effect>']],
    ["import {} from '@content/types'", ['<side-effect>']],
    ["async function load() { return import('../content/types.ts'); }", ['*']],
    ["import { getWeaponTier as tier, type T } from '@content/types'", ['getWeaponTier']],
    ["export { getWeaponTier as tier } from '@content/types'", ['getWeaponTier']],
    ["import type T from '@content/types'", []],
    ["import { type T } from '@content/types'", []],
    ["type T = import('@content/types').T", []],
  ] as const)('classifies %s', (source, names) => {
    const file = path.join(SIM_DIR, 'fixture.tsx');
    expect(contentImportsOfFile(file, parse(file, source))).toEqual([{ module: 'types', typeOnly: names.length === 0, names }]);
  });

  it.each([
    "import type { PlaneHull } from '../content/planeHulls.js'",
    "import type { PlaneHull } from '@content/planeHulls.js'",
    "import { type PlaneHull } from '../content/planeHulls.js'",
    "import { type PlaneHull } from '@content/planeHulls.js'",
    "export type { PlaneHull } from '@content/planeHulls.mjs'",
    "type T = import('../content/planeHulls.js').PlaneHull",
    "type T = typeof import('../content/planeHulls.js')",
    "type T = typeof import('@content/planeHulls.js')",
    "type T = typeof import('@content/planeHulls.d.ts')",
    "type T = typeof import('@content/planeHulls/index.js')",
  ])('resolves the render-only module in %s', (source) => {
    const file = path.join(SIM_DIR, 'fixture.ts');
    expect(contentImportsOfFile(file, parse(file, source))).toEqual([{ module: 'planeHulls', typeOnly: true, names: [] }]);
  });

  it('enumerates module and declaration sources', () => {
    for (const name of ['a.ts', 'a.tsx', 'a.mts', 'a.d.ts', 'a.d.mts']) expect(isTsSource(name), name).toBe(true);
    for (const name of ['a.js', 'a.json', 'a.md']) expect(isTsSource(name), name).toBe(false);
  });

  it('limits runtime imports from types to the four pure helpers', () => {
    const names = simImports().filter((imp) => imp.module === 'types').flatMap((imp) => imp.names);
    expect([...new Set(names)].sort()).toEqual(['getWeaponTier', 'isClassicSectorId', 'resolveCampaignOrder', 'resolveSectorDef']);
  });

  it('v0.7 BASE_CONTENT hashes every sim-imported content table including flightPaths and threatRanks', () => {
    const imported = simValueContentImports();
    // Allowlist hygiene: every non-table entry must still exist as a sim runtime import, else prune it.
    for (const module of NON_TABLE_CONTENT_MODULES) {
      expect(imported.has(module), `stale allowlist entry ${module}`).toBe(true);
    }
    expect([...imported].sort()).toEqual([...NON_TABLE_CONTENT_MODULES]);
    for (const module of RENDER_ONLY_CONTENT_MODULES) {
      expect(imported.has(module), module).toBe(false);
      expect(registryImportedModules.has(module), `${module} must stay out of registry.ts`).toBe(false);
      expect(ast.keys.includes(module), `${module} key`).toBe(false);
    }
    expect(simImportedTableModules().filter((m) => !ast.boundModules.has(m))).toEqual([]);
    for (const module of ['flightPaths', 'threatRanks']) {
      expect(ast.boundModules.has(module), module).toBe(true);
      expect(ast.keys.includes(module), `${module} key`).toBe(true);
    }
    for (const table of WAVE_3_0_NEW_TABLES) expect(ast.keys.includes(table), `${table} key`).toBe(true);
    expect(ast.keys.includes('trophyBoons'), 'trophyBoons key').toBe(true);
    // Live sanity: the hashed registry reproduces CONTENT_HASH from its own tables.
    const { contentHash: _omitted, ...base } = CONTENT_REGISTRY;
    expect(computeContentHash(base)).toBe(CONTENT_HASH);
  });
});

describe('CONTENT_HASH covers the values the sim reads', () => {
  const { contentHash: _omitted, ...base } = CONTENT_REGISTRY;

  it('refuses any leaf it could only hash lossily, naming the property path', () => {
    const withWeapon = (patch: Record<string, unknown>) =>
      ({ ...base, weapons: { ...base.weapons, wpn_beam: { ...base.weapons.wpn_beam, ...patch } } }) as unknown as typeof base;
    for (const bad of [NaN, Infinity, -Infinity, 1.5, 2 ** 32, -(2 ** 31) - 1]) {
      expect(() => computeContentHash(withWeapon({ probe: bad })), String(bad)).toThrow(/registry\.weapons\.wpn_beam\.probe/);
    }
    expect(() => computeContentHash(withWeapon({ probe: [0, { deep: 0.5 }] }))).toThrow(/registry\.weapons\.wpn_beam\.probe\[1\]\.deep/);
    for (const bad of [() => 0, Symbol('x'), 1n]) {
      expect(() => computeContentHash(withWeapon({ probe: bad })), typeof bad).toThrow(new RegExp(`wpn_beam\\.probe holds an unsupported ${typeof bad}`));
    }
    // Both 32-bit readings stay legal: a negative offset and an unsigned mask.
    for (const ok of [-(2 ** 31), 2 ** 32 - 1]) expect(() => computeContentHash(withWeapon({ probe: ok })), String(ok)).not.toThrow();
  });

  it('every tuning object the sim takes from constants is the very object or value content hashes', () => {
    expect(systemModulesModule.SYS_FLAG).toBe(simConstants.SYS_FLAG);
    expect(systemModulesModule.SYSTEM_MODULE_PARAMS).toBe(simConstants.SYSTEM_MODULE_PARAMS);
    expect(ARCADE_PURE_BOSS_HP_BPS).toBe(simConstants.ARCADE_PURE_BOSS_HP_BPS);
    const twins = Object.keys(weaponPlanesModule).filter((key) => /^(WASP|SHRIKE|CHAKRAM)_/.test(key));
    expect(twins.length).toBeGreaterThanOrEqual(9);
    for (const key of twins) {
      expect(simConstants[key as keyof typeof simConstants], key).toBe(weaponPlanesModule[key as keyof typeof weaponPlanesModule]);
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
