import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const srcDir = path.join(rootDir, 'src');

const ALIAS_MAP = {
  '@sim/': path.join(srcDir, 'sim') + path.sep,
  '@content/': path.join(srcDir, 'content') + path.sep,
  '@render/': path.join(srcDir, 'render') + path.sep,
  '@audio/': path.join(srcDir, 'audio') + path.sep,
  '@platform/': path.join(srcDir, 'platform') + path.sep,
  '@app/': path.join(srcDir, 'app') + path.sep,
  '@ui/': path.join(srcDir, 'ui') + path.sep,
};

const BANNED_SIM_IDENTIFIERS = new Set([
  'Function',
  'eval',
  'Date',
  'performance',
  'crypto',
  'Intl',
  'window',
  'document',
  'navigator',
  'localStorage',
  'sessionStorage',
  'indexedDB',
  'setTimeout',
  'setInterval',
  'requestAnimationFrame',
  'AudioContext',
  'TextEncoder',
  'TextDecoder',
  'globalThis',
  'parseFloat',
  'Reflect',
  'WeakRef',
  'Atomics',
  'process',
  'fetch',
  'self',
  'queueMicrotask',
  'setImmediate',
]);

const BANNED_MATH_METHODS = new Set([
  'random',
  'sin',
  'cos',
  'tan',
  'asin',
  'acos',
  'atan',
  'atan2',
  'hypot',
  'pow',
  'exp',
  'expm1',
  'log',
  'log10',
  'log2',
  'log1p',
  'sqrt',
  'cbrt',
  'sinh',
  'cosh',
  'tanh',
  'asinh',
  'acosh',
  'atanh',
  'fround',
]);

const SAFE_MATH_METHODS = new Set([
  'imul',
  'clz32',
  'abs',
  'min',
  'max',
  'trunc',
  'floor',
  'ceil',
  'sign',
]);

const CONTENT_SIM_VALUES = new Set([
  'src/sim/constants.ts',
  'src/sim/math/fixed.ts',
]);

const READONLY_SIM_VALUE_ALLOWLIST = new Set([
  ...CONTENT_SIM_VALUES,
  'src/sim/math/rng.ts',
  'src/sim/state/pilotStats.ts',
  'src/sim/state/poolQueries.ts',
  'src/sim/state/worldTypes.ts',
]);

const READONLY_POOL_VALUES = new Set([
  'enemyIntangible', 'enemyJammedAt', 'enemyMarkedByAt', 'SLOW_FIELD_MIN_SCALE_BPS', 'slowFieldScaleAt',
  'nextLiveBullet',
]);

function isReadonlySimImport(node, targetRel) {
  if (targetRel !== 'src/sim/state/pools.ts') return READONLY_SIM_VALUE_ALLOWLIST.has(targetRel);
  // Only explicit named bindings can guarantee no pool mutator escapes.
  const bindings = ts.isImportDeclaration(node) && !node.importClause?.name
    ? node.importClause?.namedBindings
    : ts.isExportDeclaration(node) ? node.exportClause : undefined;
  if (!bindings || !(ts.isNamedImports(bindings) || ts.isNamedExports(bindings))) return false;
  const values = bindings.elements.filter(el => !el.isTypeOnly);
  return values.length > 0 && values.every(el => READONLY_POOL_VALUES.has((el.propertyName ?? el.name).text));
}

/** Read-only consumers of the sim. None may import another consumer or app/, except the listed type-only layers. */
const CONSUMER_LAYERS = {
  audio: { simRule: 'READONLY_CONSUMER', typeOnlyLayers: [] },
  platform: { simRule: 'READONLY_CONSUMER', typeOnlyLayers: [] },
  render: { simRule: 'READONLY_CONSUMER', typeOnlyLayers: [] },
  ui: { simRule: 'UI_SIM_LEAK', typeOnlyLayers: ['app'] },
};

const BANNED_TAURI_GLOBALS = new Set(['__TAURI__', '__TAURI_INTERNALS__']);

const AUDIO_WORKLET_PURE_FILES = new Set([
  'src/audio/fmCore.ts',
  'src/audio/fmWorklet.ts',
  'src/audio/patches.ts',
  'src/audio/sfx.ts',
  'src/audio/types.ts',
]);

const AUDIO_WORKLET_DSP_FILES = new Set([
  'src/audio/fmWorklet.ts',
  'src/audio/fmCore.ts',
  'src/audio/patches.ts',
  'src/audio/sfx.ts',
]);

const AUDIO_WORKLET_IMPORT_ALLOWLIST = new Set([
  'src/audio/fmCore.ts',
  'src/audio/patches.ts',
  'src/audio/sfx.ts',
  'src/audio/types.ts',
]);

const BANNED_WORKLET_GLOBALS = new Set([
  'window',
  'self',
  'document',
  'navigator',
  'localStorage',
  'sessionStorage',
  'indexedDB',
  'AudioContext',
  'OfflineAudioContext',
  'HTMLElement',
  'requestAnimationFrame',
  'cancelAnimationFrame',
  'fetch',
  'URL',
  'Blob',
  'Worker',
  'BroadcastChannel',
  'performance',
  'setTimeout',
  'setInterval',
]);

const SOURCE_EXTENSIONS = ['.ts', '.tsx', '.mts', '.cts', '.js', '.mjs', '.cjs'];

/** @param {string} dir */
function collectFiles(dir) {
  if (!fs.existsSync(dir)) return [];
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectFiles(full));
    } else if (SOURCE_EXTENSIONS.includes(path.extname(entry.name)) && !/\.d\.[mc]?ts$/.test(entry.name)) {
      results.push(full);
    }
  }
  return results;
}

/** @param {string} p */
function toRelPosix(p) {
  return path.relative(rootDir, p).split(path.sep).join('/');
}

/** @param {string} fromFile @param {string} spec */
function resolveTargetRel(fromFile, spec) {
  for (const [prefix, targetBase] of Object.entries(ALIAS_MAP)) {
    if (spec.startsWith(prefix)) {
      const candidate = path.join(targetBase, spec.slice(prefix.length));
      return resolveExistingFileRel(candidate);
    }
  }
  if (spec.startsWith('/')) {
    const candidate = path.join(rootDir, spec.slice(1));
    return resolveExistingFileRel(candidate);
  }
  if (/^(src|server|scripts|tools|assets)\//.test(spec)) {
    const candidate = path.join(rootDir, spec);
    return resolveExistingFileRel(candidate);
  }
  if (spec.startsWith('.')) {
    const candidate = path.resolve(path.dirname(fromFile), spec);
    return resolveExistingFileRel(candidate);
  }
  return null; // external package
}

/** @param {string} candidate */
function resolveExistingFileRel(candidate) {
  const ext = path.extname(candidate);
  const substitutes = { '.js': ['.ts', '.tsx'], '.mjs': ['.mts'], '.cjs': ['.cts'] }[ext] ?? [];
  const attempts = [
    ...substitutes.map(suffix => candidate.slice(0, -ext.length) + suffix),
    candidate,
    ...SOURCE_EXTENSIONS.map(suffix => candidate + suffix),
    ...SOURCE_EXTENSIONS.map(suffix => path.join(candidate, 'index' + suffix)),
  ];
  for (const a of attempts) {
    if (fs.existsSync(a) && fs.statSync(a).isFile()) {
      return toRelPosix(a);
    }
  }
  return toRelPosix(candidate);
}

/** @param {string} rel */
function getLayer(rel) {
  if (rel.startsWith('src/')) return rel.match(/^src\/([^/]+)\//)?.[1] ?? 'src-root';
  return rel.match(/^(assets|server|tools|scripts)\//)?.[1] ?? 'outside';
}

/**
 * Extract the static non-glob directory prefix from a Vite `import.meta.glob` pattern.
 * @param {string} pattern
 */
function extractGlobPrefix(pattern) {
  const clean = pattern.split('?')[0];
  const globIdx = clean.search(/[*?[\]{}()]/);
  if (globIdx === -1) return { prefix: clean, isGlob: false };
  const beforeGlob = clean.slice(0, globIdx);
  const lastSlash = beforeGlob.lastIndexOf('/');
  const dirPrefix = lastSlash >= 0 ? beforeGlob.slice(0, lastSlash + 1) : './';
  return { prefix: dirPrefix, isGlob: true };
}

/** @param {string} fromFile @param {string} dirPrefix */
function resolveGlobDirRel(fromFile, dirPrefix) {
  for (const [alias, targetBase] of Object.entries(ALIAS_MAP)) {
    if (dirPrefix.startsWith(alias)) {
      return toRelPosix(path.join(targetBase, dirPrefix.slice(alias.length)));
    }
  }
  if (dirPrefix.startsWith('/src/')) {
    return toRelPosix(path.join(rootDir, dirPrefix.slice(1)));
  }
  if (dirPrefix === '/src' || dirPrefix === '/src/') {
    return 'src';
  }
  if (dirPrefix.startsWith('src/') || dirPrefix === 'src') {
    return toRelPosix(path.join(rootDir, dirPrefix));
  }
  if (dirPrefix.startsWith('.')) {
    return toRelPosix(path.resolve(path.dirname(fromFile), dirPrefix));
  }
  if (dirPrefix.startsWith('/')) {
    return toRelPosix(path.join(rootDir, dirPrefix.slice(1)));
  }
  return null;
}

const violations = [];
/** @type {Map<string, Set<string>>} */
const valueImportGraph = new Map();

/** @param {ts.SourceFile} sf @param {ts.Node} node @param {string} ruleId @param {string} msg */
function report(sf, node, ruleId, msg) {
  const { line, character } = sf.getLineAndCharacterOfPosition(node.getStart(sf));
  violations.push(`${toRelPosix(sf.fileName)}:${line + 1}:${character + 1} [${ruleId}] ${msg}`);
}

// Bind lexical names without loading DOM globals, packages or dependencies outside src/.
const files = collectFiles(srcDir);
const program = ts.createProgram(files, {
  target: ts.ScriptTarget.ES2022, allowJs: true, noResolve: true, noLib: true, types: [],
  moduleDetection: ts.ModuleDetectionKind.Force,
});
const checker = program.getTypeChecker();

function isImportMetaGlob(expression) {
  const access = ts.skipOuterExpressions(expression);
  if (!ts.isPropertyAccessExpression(access) && !ts.isElementAccessExpression(access)) return false;
  const meta = ts.skipOuterExpressions(access.expression);
  if (!ts.isMetaProperty(meta) || meta.keywordToken !== ts.SyntaxKind.ImportKeyword || meta.name.text !== 'meta') return false;
  const key = ts.isPropertyAccessExpression(access) ? access.name : ts.skipOuterExpressions(access.argumentExpression);
  return (ts.isPropertyAccessExpression(access) || ts.isStringLiteralLike(key)) &&
    (key.text === 'glob' || key.text === 'globEager');
}

for (const filePath of files) {
  const rel = toRelPosix(filePath);
  const layer = getLayer(rel);
  const sf = program.getSourceFile(filePath);
  const isSimOrContent = layer === 'sim' || layer === 'content';
  const isSimMath = rel.startsWith('src/sim/math/');
  const isAudioWorkletPure = AUDIO_WORKLET_PURE_FILES.has(rel) || rel.startsWith('src/audio/tracks/');
  const isAudioWorkletDsp = AUDIO_WORKLET_DSP_FILES.has(rel);
  const isAudioTypes = rel === 'src/audio/types.ts';
  const isAudioTrack = rel.startsWith('src/audio/tracks/');
  const isFmWorklet = rel === 'src/audio/fmWorklet.ts';
  const isPlatform = layer === 'platform';

  /** @param {ts.Node} node @param {string} spec @param {string} cleanSpec @param {string | null} targetRel @param {boolean} isTypeOnly */
  function checkResolvedTarget(node, spec, cleanSpec, targetRel, isTypeOnly) {
    const targetLayer = targetRel === null ? null : getLayer(targetRel);
    const staticEdge = ts.isImportDeclaration(node) || ts.isExportDeclaration(node);
    if (staticEdge && !isTypeOnly && !/[?&](url|raw)(?:[=&]|$)/.test(spec) &&
        targetRel?.startsWith('src/') && SOURCE_EXTENSIONS.includes(path.extname(targetRel))) {
      let edges = valueImportGraph.get(rel);
      if (!edges) {
        edges = new Set();
        valueImportGraph.set(rel, edges);
      }
      edges.add(targetRel);
    }

    if (cleanSpec === 'ws' || cleanSpec.startsWith('ws/') || cleanSpec.startsWith('node:') ||
        ['server', 'tools', 'scripts', 'outside'].includes(targetLayer) ||
        (targetLayer === 'src-root' && layer !== 'src-root' && !cleanSpec.endsWith('.css'))) {
      report(sf, node, 'SRC_LAYER_LEAK', `${layer}/ cannot import '${spec}'`);
      return;
    }
    if (cleanSpec.endsWith('.css') &&
        (!['ui', 'src-root'].includes(layer) || !['ui', 'src-root', 'assets'].includes(targetLayer))) {
      report(sf, node, 'CSS_LAYER_LEAK', `Forbidden stylesheet import '${spec}' in ${layer}/`);
      return;
    }

    // TAURI_LAYER_LEAK: @tauri-apps/* forbidden anywhere outside src/platform/**
    if (!isPlatform && (cleanSpec === '@tauri-apps' || cleanSpec.startsWith('@tauri-apps/'))) {
      report(sf, node, 'TAURI_LAYER_LEAK', `Tauri import '${spec}' forbidden outside src/platform/`);
      return;
    }

    // AUDIO_WORKLET_IMPORT: enforce the strict DSP/track import allowlist transitively across
    // fmWorklet.ts, fmCore.ts, patches.ts, sfx.ts, types.ts, and tracks/** so no DOM module can ride in.
    if (isAudioWorkletDsp) {
      if (targetRel === null || !AUDIO_WORKLET_IMPORT_ALLOWLIST.has(targetRel)) {
        report(
          sf,
          node,
          'AUDIO_WORKLET_IMPORT',
          `${rel} may only import from src/audio/{fmCore,patches,sfx,types}.ts (got '${spec}')`,
        );
      }
      return;
    }

    if (isAudioTypes) {
      if (targetRel !== 'src/content/types.ts') {
        report(
          sf,
          node,
          'AUDIO_WORKLET_IMPORT',
          `${rel} may only import from src/content/types.ts so worklet DSP stays pure (got '${spec}')`,
        );
      }
      return;
    }

    if (isAudioTrack) {
      const allowedTrackTarget =
        targetRel !== null && (AUDIO_WORKLET_IMPORT_ALLOWLIST.has(targetRel) || targetRel.startsWith('src/audio/tracks/'));
      if (!allowedTrackTarget) {
        report(
          sf,
          node,
          'AUDIO_WORKLET_IMPORT',
          `${rel} may only import from audio tracks or worklet-pure DSP modules (got '${spec}')`,
        );
      }
      return;
    }

    if (isSimOrContent) {
      if (targetRel === null) {
        report(sf, node, 'SIM_NO_EXTERNAL', `External import '${spec}' forbidden in ${layer}/`);
        return;
      }
      if (targetLayer !== 'sim' && targetLayer !== 'content') {
        report(sf, node, 'SIM_LAYER_LEAK', `Import '${spec}' (-> ${targetRel}) forbidden in ${layer}/`);
      }
      if (layer === 'content' && targetLayer === 'sim' && !isTypeOnly && !CONTENT_SIM_VALUES.has(targetRel)) {
        report(sf, node, 'READONLY_CONSUMER', `content/ may only value-import sim constants or math/fixed (got '${spec}')`);
      }
      return;
    }

    const consumer = CONSUMER_LAYERS[layer];
    if (consumer) {
      if (targetLayer === 'sim' && !isTypeOnly && !isReadonlySimImport(node, targetRel)) {
        report(sf, node, consumer.simRule,
          `${layer}/ cannot value-import mutable sim logic '${targetRel}' (use import type or read-only helpers)`);
      }
      if (targetLayer !== layer && (targetLayer === 'app' || targetLayer in CONSUMER_LAYERS) &&
          !(isTypeOnly && consumer.typeOnlyLayers.includes(targetLayer))) {
        report(sf, node, `${layer.toUpperCase()}_LAYER_LEAK`, `${layer}/ cannot import ${targetLayer}/ ('${spec}')`);
      }
    }
  }

  /** @param {ts.Node} node @param {string} spec @param {boolean} isTypeOnly */
  function checkImport(node, spec, isTypeOnly) {
    const cleanSpec = spec.split('?')[0];
    const targetRel = resolveTargetRel(filePath, cleanSpec);
    checkResolvedTarget(node, spec, cleanSpec, targetRel, isTypeOnly);
  }

  /** @param {ts.Node} node @param {string} pattern */
  function checkGlobPattern(node, pattern) {
    if (pattern.startsWith('!')) return; // Vite exclusion pattern
    const { prefix, isGlob } = extractGlobPrefix(pattern);
    if (!isGlob) {
      checkImport(node, prefix, false);
      return;
    }
    const cleanSpec = pattern.split('?')[0];
    const dirRel = resolveGlobDirRel(filePath, prefix);
    if (dirRel === null) {
      checkResolvedTarget(node, pattern, cleanSpec, null, false);
      return;
    }
    if (dirRel === '' || dirRel === '.' || dirRel === 'src') {
      if (dirRel !== 'src' || (layer !== 'app' && layer !== 'src-root')) {
        report(
          sf,
          node,
          'COMPUTED_IMPORT',
          `Broad import.meta.glob '${pattern}' spans '${dirRel || '.'}/' across layers and is forbidden in ${layer}/`,
        );
      }
      return;
    }
    checkResolvedTarget(node, pattern, cleanSpec, `${dirRel}/*`, false);
  }

  /** @param {ts.Node} node */
  function visit(node) {
    // 1. Static imports / re-exports
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
      // With verbatimModuleSyntax, inline type specifiers still load the module.
      checkImport(node, node.moduleSpecifier.text, Boolean(node.importClause?.isTypeOnly));
    } else if (ts.isExportDeclaration(node) && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) {
      checkImport(node, node.moduleSpecifier.text, node.isTypeOnly);
    } else if (ts.isImportEqualsDeclaration(node) && ts.isExternalModuleReference(node.moduleReference) &&
               ts.isStringLiteralLike(node.moduleReference.expression)) {
      checkImport(node, node.moduleReference.expression.text, node.isTypeOnly);
    } else if (ts.isImportTypeNode(node)) {
      const arg = node.argument;
      if (ts.isLiteralTypeNode(arg) && ts.isStringLiteralLike(arg.literal)) {
        checkImport(node, arg.literal.text, true);
      } else {
        report(sf, node, 'COMPUTED_IMPORT', 'Use a literal module specifier for import() types');
      }
    } else if (ts.isCallExpression(node) && (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
        (ts.isIdentifier(node.expression) && node.expression.text === 'require'))) {
      const spec = node.arguments[0];
      if (spec && ts.isNoSubstitutionTemplateLiteral(spec) && isSimOrContent) {
        report(sf, node, 'COMPUTED_IMPORT', 'Use a quoted module specifier in deterministic code');
      } else if (spec && ts.isStringLiteralLike(spec)) {
        checkImport(node, spec.text, false);
      } else if (!(rel === 'src/render/terrain/stageTiles/registry.ts' &&
          spec && ts.isIdentifier(spec) && spec.text === 'url' &&
          ts.findAncestor(node, n => ts.isFunctionDeclaration(n) && n.name?.text === 'fetchJsonAsset'))) {
        // The stage registry imports file: JSON URLs in Node tests. All other imports must be auditable.
        report(sf, node, 'COMPUTED_IMPORT', 'Use a literal module specifier for dynamic imports');
      }
    } else if (ts.isCallExpression(node) && isImportMetaGlob(node.expression)) {
      const firstArg = node.arguments[0] && ts.skipOuterExpressions(node.arguments[0]);
      if (firstArg && ts.isStringLiteralLike(firstArg)) {
        checkGlobPattern(node, firstArg.text);
      } else if (firstArg && ts.isArrayLiteralExpression(firstArg)) {
        for (const element of firstArg.elements) {
          const el = ts.skipOuterExpressions(element);
          if (ts.isStringLiteralLike(el)) {
            checkGlobPattern(node, el.text);
          } else {
            report(sf, el, 'COMPUTED_IMPORT', 'Use literal glob patterns in import.meta.glob(...)');
          }
        }
      } else {
        report(sf, node, 'COMPUTED_IMPORT', 'Use literal glob patterns in import.meta.glob(...)');
      }
    }

    // 1b. TAURI_LAYER_LEAK: ban __TAURI__ / __TAURI_INTERNALS__ identifiers, property accesses, and string subscripts outside src/platform/
    if (!isPlatform) {
      if (ts.isIdentifier(node) && BANNED_TAURI_GLOBALS.has(node.text)) {
        report(sf, node, 'TAURI_LAYER_LEAK', `Tauri global '${node.text}' forbidden outside src/platform/`);
      } else if (
        ts.isElementAccessExpression(node) &&
        ts.isStringLiteralLike(node.argumentExpression) &&
        BANNED_TAURI_GLOBALS.has(node.argumentExpression.text)
      ) {
        report(sf, node, 'TAURI_LAYER_LEAK', `Tauri global subscript '${node.argumentExpression.text}' forbidden outside src/platform/`);
      } else if (
        ts.isStringLiteralLike(node) &&
        BANNED_TAURI_GLOBALS.has(node.text) &&
        ts.isBinaryExpression(node.parent) &&
        node.parent.operatorToken.kind === ts.SyntaxKind.InKeyword
      ) {
        report(sf, node, 'TAURI_LAYER_LEAK', `Tauri global check '${node.text}' forbidden outside src/platform/`);
      }
    }

    // 1c. AUDIO_WORKLET_PURE: ban DOM & WebAudio-host globals (including globalThis.<banned> and
    // globalThis['<banned>']) in worklet DSP and track data modules; only exempt object/type keys.
    if (isAudioWorkletPure) {
      if (isFmWorklet && ts.isElementAccessExpression(node) &&
          ['globalThis', 'scope', 'self', 'window'].includes(ts.skipOuterExpressions(node.expression).getText(sf))) {
        report(sf, node, 'AUDIO_WORKLET_PURE', 'Computed worklet global access is forbidden');
      } else if (ts.isIdentifier(node) && BANNED_WORKLET_GLOBALS.has(node.text)) {
        const parent = node.parent;
        const isObjectOrTypeKey =
          (ts.isPropertyAssignment(parent) && parent.name === node) ||
          (ts.isPropertySignature(parent) && parent.name === node) ||
          (ts.isMethodDeclaration(parent) && parent.name === node);
        if (!isObjectOrTypeKey) {
          report(sf, node, 'AUDIO_WORKLET_PURE', `Host/DOM global '${node.text}' forbidden in worklet-pure audio module '${rel}'`);
        }
      } else if (
        ts.isElementAccessExpression(node) &&
        ts.isStringLiteralLike(node.argumentExpression) &&
        BANNED_WORKLET_GLOBALS.has(node.argumentExpression.text)
      ) {
        report(
          sf,
          node,
          'AUDIO_WORKLET_PURE',
          `Host/DOM global subscript '${node.argumentExpression.text}' forbidden in worklet-pure audio module '${rel}'`,
        );
      } else if (!isFmWorklet && ts.isIdentifier(node) && node.text === 'globalThis') {
        const parent = node.parent;
        const isObjectOrTypeKey =
          (ts.isPropertyAssignment(parent) && parent.name === node) ||
          (ts.isPropertySignature(parent) && parent.name === node) ||
          (ts.isMethodDeclaration(parent) && parent.name === node);
        if (!isObjectOrTypeKey) {
          report(sf, node, 'AUDIO_WORKLET_PURE', `'globalThis' forbidden in worklet-pure audio module '${rel}'`);
        }
      }
    }

    // 2. Determinism bans in src/sim/** and src/content/**
    if (isSimOrContent) {
      if (ts.isIdentifier(node) && BANNED_SIM_IDENTIFIERS.has(node.text)) {
        const parent = node.parent;
        const isPropName =
          (ts.isPropertyAccessExpression(parent) && parent.name === node) ||
          (ts.isPropertyAssignment(parent) && parent.name === node) ||
          (ts.isPropertySignature(parent) && parent.name === node) ||
          (ts.isMethodDeclaration(parent) && parent.name === node) ||
          (ts.isTypeReferenceNode(parent) && parent.typeName === node) ||
          (ts.isEnumMember(parent) && parent.name === node) ||
          (ts.isBindingElement(parent) && parent.propertyName === node && node.text !== 'parseFloat');
        const localSelf = node.text === 'self' && checker.resolveName('self', node, ts.SymbolFlags.Value, true);
        if (!isPropName && !localSelf) {
          report(sf, node, 'SIM_BANNED_GLOBAL', `Non-deterministic/DOM global '${node.text}' forbidden in ${layer}/`);
        }
      }

      if (ts.isBindingElement(node)) {
        const propKey = node.propertyName
          ? ts.isIdentifier(node.propertyName) || ts.isStringLiteralLike(node.propertyName)
            ? node.propertyName.text
            : ts.isComputedPropertyName(node.propertyName) && ts.isStringLiteralLike(node.propertyName.expression)
              ? node.propertyName.expression.text
              : null
          : null;
        const nameKey = ts.isIdentifier(node.name) ? node.name.text : null;
        if (propKey === 'constructor' || nameKey === 'constructor') {
          report(sf, node, 'SIM_BANNED_CONSTRUCTOR', `Destructuring 'constructor' forbidden in ${layer}/`);
        }
        if (propKey === 'parseFloat' || nameKey === 'parseFloat') {
          report(sf, node, 'SIM_BANNED_FLOAT_PARSE', `Destructuring 'parseFloat' forbidden in ${layer}/ (use integer helpers)`);
        }
        if (
          propKey === 'localeCompare' ||
          propKey?.startsWith('toLocale') ||
          nameKey === 'localeCompare' ||
          nameKey?.startsWith('toLocale')
        ) {
          report(
            sf,
            node,
            'SIM_BANNED_LOCALE',
            `Destructuring locale-dependent method '${propKey ?? nameKey}' forbidden in ${layer}/`,
          );
        }
      }

      if (ts.isPropertyAccessExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 'Math') {
        const method = node.name.text;
        if (BANNED_MATH_METHODS.has(method)) {
          report(sf, node, 'SIM_BANNED_MATH', `'Math.${method}' forbidden in ${layer}/ (use @sim/math/fixed or @sim/math/rng)`);
        } else if (!SAFE_MATH_METHODS.has(method)) {
          report(sf, node, 'SIM_UNKNOWN_MATH', `'Math.${method}' not in integer-safe whitelist`);
        } else if (!isSimMath && layer === 'sim') {
          report(sf, node, 'SIM_USE_FIXED_HELPER', `Use integer helpers from @sim/math/fixed instead of 'Math.${method}' outside src/sim/math/`);
        }
      }

      // Ban bare Math aliasing (e.g. const m = Math)
      if (ts.isIdentifier(node) && node.text === 'Math') {
        const parent = node.parent;
        if (!(ts.isPropertyAccessExpression(parent) && parent.expression === node)) {
          report(sf, node, 'SIM_MATH_ALIAS', `Bare 'Math' reference forbidden in ${layer}/`);
        }
      }

      // Ban localeCompare / toLocale* (property access and string/template subscripts)
      if (
        (ts.isPropertyAccessExpression(node) &&
          (node.name.text === 'localeCompare' || node.name.text.startsWith('toLocale'))) ||
        (ts.isElementAccessExpression(node) &&
          ts.isStringLiteralLike(node.argumentExpression) &&
          (node.argumentExpression.text === 'localeCompare' || node.argumentExpression.text.startsWith('toLocale')))
      ) {
        const name = ts.isPropertyAccessExpression(node) ? node.name.text : node.argumentExpression.text;
        report(sf, node, 'SIM_BANNED_LOCALE', `Locale-dependent method '${name}' forbidden in ${layer}/`);
      }

      // Ban .constructor / ['constructor'] / [`constructor`] dynamic codegen escape hatches
      if (
        (ts.isPropertyAccessExpression(node) && node.name.text === 'constructor') ||
        (ts.isElementAccessExpression(node) &&
          ts.isStringLiteralLike(node.argumentExpression) &&
          node.argumentExpression.text === 'constructor')
      ) {
        report(sf, node, 'SIM_BANNED_CONSTRUCTOR', `'.constructor' member access forbidden in ${layer}/`);
      }

      // Ban Number.parseFloat / ['parseFloat'] / [`parseFloat`] (bare parseFloat is caught via BANNED_SIM_IDENTIFIERS)
      if (
        (ts.isPropertyAccessExpression(node) && node.name.text === 'parseFloat') ||
        (ts.isElementAccessExpression(node) &&
          ts.isStringLiteralLike(node.argumentExpression) &&
          node.argumentExpression.text === 'parseFloat')
      ) {
        report(sf, node, 'SIM_BANNED_FLOAT_PARSE', `'parseFloat' forbidden in ${layer}/ (use integer helpers)`);
      }

      if (!isSimMath && ts.isNumericLiteral(node) && /[.eE]/.test(node.getText(sf)) && !/^0[xX]/.test(node.getText(sf))) {
        report(sf, node, 'SIM_NO_FLOAT_LITERAL', `Float literal '${node.getText(sf)}' forbidden in src/${layer}/ (use Q24.8 Fx, SubHp, or Bps)`);
      }
      if (ts.isBinaryExpression(node)) {
        const op = node.operatorToken.kind;
        if (op === ts.SyntaxKind.AsteriskAsteriskToken || op === ts.SyntaxKind.AsteriskAsteriskEqualsToken ||
            (!isSimMath && (op === ts.SyntaxKind.SlashToken || op === ts.SyntaxKind.SlashEqualsToken))) {
          report(sf, node, 'SIM_NO_RAW_DIV', `Raw '${node.operatorToken.getText(sf)}' forbidden in ${rel} (use integer helpers)`);
        }
      }
    }

    ts.forEachChild(node, visit);
  }

  visit(sf);
}

// 3. ESM_VALUE_CYCLE: ban circular value imports across src/ so unbundled native ESM (`vite dev`) never hits TDZ ReferenceErrors
{
  /** @type {Map<string, number>} */
  const visitState = new Map();
  /** @type {string[]} */
  const stack = [];
  /** @param {string} node */
  function dfsCycle(node) {
    visitState.set(node, 1);
    stack.push(node);
    const neighbors = valueImportGraph.get(node);
    if (neighbors) {
      for (const next of neighbors) {
        const s = visitState.get(next) ?? 0;
        if (s === 1) {
          const cycle = stack.slice(stack.indexOf(next)).concat(next).join(' -> ');
          violations.push(`${node}:1:1 [ESM_VALUE_CYCLE] Circular value import breaks native ESM ('vite dev'): ${cycle}`);
        } else if (s === 0) {
          dfsCycle(next);
        }
      }
    }
    stack.pop();
    visitState.set(node, 2);
  }
  for (const node of valueImportGraph.keys()) {
    if (!visitState.has(node)) dfsCycle(node);
  }
}

if (violations.length > 0) {
  console.error(`Boundary/determinism check failed with ${violations.length} violation(s):\n`);
  for (const v of violations) console.error('  ' + v);
  process.exit(1);
}

console.log('Boundary & determinism AST check passed (0 violations).');
