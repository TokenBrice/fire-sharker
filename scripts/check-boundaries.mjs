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

const READONLY_SIM_VALUE_ALLOWLIST = new Set([
  'src/sim/constants.ts',
  'src/sim/math/fixed.ts',
  'src/sim/math/rng.ts',
  'src/sim/state/pools.ts',
  'src/sim/state/world.ts',
  'src/sim/state/events.ts',
  'src/sim/state/pilotStats.ts',
]);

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

const AUDIO_TRACK_IMPORT_ALLOWLIST = new Set([
  ...AUDIO_WORKLET_IMPORT_ALLOWLIST,
  'src/audio/sequencer.ts',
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

/** @param {string} dir */
function collectFiles(dir) {
  if (!fs.existsSync(dir)) return [];
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectFiles(full));
    } else if (/\.(ts|tsx)$/.test(entry.name) && !entry.name.endsWith('.d.ts')) {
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
  if (spec.startsWith('/src/')) {
    const candidate = path.join(rootDir, spec.slice(1));
    return resolveExistingFileRel(candidate);
  }
  if (spec.startsWith('src/')) {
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
  const attempts = [
    candidate,
    `${candidate}.ts`,
    `${candidate}.tsx`,
    path.join(candidate, 'index.ts'),
    path.join(candidate, 'index.tsx'),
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
  const m = rel.match(/^src\/([^/]+)\//);
  return m ? m[1] : 'root';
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

for (const filePath of collectFiles(srcDir)) {
  const rel = toRelPosix(filePath);
  const layer = getLayer(rel);
  const code = fs.readFileSync(filePath, 'utf8');
  const scriptKind = filePath.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  const sf = ts.createSourceFile(filePath, code, ts.ScriptTarget.ES2022, true, scriptKind);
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
    if (!isTypeOnly && targetRel && targetRel.startsWith('src/') && /\.(ts|tsx)$/.test(targetRel)) {
      let edges = valueImportGraph.get(rel);
      if (!edges) {
        edges = new Set();
        valueImportGraph.set(rel, edges);
      }
      edges.add(targetRel);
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
        targetRel !== null && (AUDIO_TRACK_IMPORT_ALLOWLIST.has(targetRel) || targetRel.startsWith('src/audio/tracks/'));
      if (!allowedTrackTarget) {
        report(
          sf,
          node,
          'AUDIO_WORKLET_IMPORT',
          `${rel} may only import from audio tracks, sequencer.ts, or worklet-pure DSP modules (got '${spec}')`,
        );
      }
      return;
    }

    if (isSimOrContent) {
      if (targetRel === null) {
        report(sf, node, 'SIM_NO_EXTERNAL', `External import '${spec}' forbidden in ${layer}/`);
        return;
      }
      const targetLayer = getLayer(targetRel);
      if (targetLayer !== 'sim' && targetLayer !== 'content') {
        report(sf, node, 'SIM_LAYER_LEAK', `Import '${spec}' (-> ${targetRel}) forbidden in ${layer}/`);
      }
      return;
    }

    if (layer === 'audio') {
      if (targetRel) {
        const targetLayer = getLayer(targetRel);
        if (targetLayer === 'render' || targetLayer === 'ui' || targetLayer === 'app' || targetLayer === 'platform') {
          report(sf, node, 'AUDIO_LAYER_LEAK', `audio/ cannot import ${targetLayer}/ ('${spec}')`);
          return;
        }
        if (targetLayer === 'sim' && !isTypeOnly && !READONLY_SIM_VALUE_ALLOWLIST.has(targetRel)) {
          report(
            sf,
            node,
            'READONLY_CONSUMER',
            `${layer}/ cannot value-import mutable sim module '${targetRel}' (use import type or whitelisted read-only helpers)`,
          );
        }
      }
      return;
    }

    if (layer === 'platform') {
      if (targetRel) {
        const targetLayer = getLayer(targetRel);
        if (targetLayer === 'render' || targetLayer === 'ui' || targetLayer === 'app' || targetLayer === 'audio') {
          report(sf, node, 'PLATFORM_LAYER_LEAK', `platform/ cannot import ${targetLayer}/ ('${spec}')`);
        } else if (targetLayer === 'sim' && !isTypeOnly && !READONLY_SIM_VALUE_ALLOWLIST.has(targetRel)) {
          report(
            sf,
            node,
            'READONLY_CONSUMER',
            `${layer}/ cannot value-import mutable sim module '${targetRel}' (use import type or whitelisted read-only helpers)`,
          );
        }
      }
      return;
    }

    if (layer === 'render') {
      if (targetRel) {
        const targetLayer = getLayer(targetRel);
        if (targetLayer === 'ui' || targetLayer === 'audio' || targetLayer === 'app' || targetLayer === 'platform') {
          report(sf, node, 'RENDER_LAYER_LEAK', `render/ cannot import ${targetLayer}/ ('${spec}')`);
          return;
        }
        if (targetLayer === 'sim' && !isTypeOnly && !READONLY_SIM_VALUE_ALLOWLIST.has(targetRel)) {
          report(
            sf,
            node,
            'READONLY_CONSUMER',
            `${layer}/ cannot value-import mutable sim module '${targetRel}' (use import type or whitelisted read-only helpers)`,
          );
        }
      }
      return;
    }

    if (layer === 'ui') {
      if (targetRel) {
        const targetLayer = getLayer(targetRel);
        if (targetLayer === 'render' || targetLayer === 'audio' || targetLayer === 'platform') {
          report(sf, node, 'UI_LAYER_LEAK', `ui/ cannot import ${targetLayer}/ ('${spec}')`);
        } else if (targetLayer === 'app' && !isTypeOnly) {
          report(sf, node, 'UI_LAYER_LEAK', `ui/ cannot value-import app/ ('${spec}'; use import type)`);
        }
        if (targetLayer === 'sim' && !isTypeOnly && !READONLY_SIM_VALUE_ALLOWLIST.has(targetRel)) {
          report(sf, node, 'UI_SIM_LEAK', `ui/ cannot value-import sim logic '${targetRel}'`);
        }
      }
    }
  }

  /** @param {ts.Node} node @param {string} spec @param {boolean} isTypeOnly */
  function checkImport(node, spec, isTypeOnly) {
    // Allow CSS imports in ui/root
    if (spec.endsWith('.css') && (layer === 'ui' || layer === 'root')) return;
    // Allow Vite ?worker / ?url asset imports in audio/platform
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
      if (layer !== 'app' && layer !== 'root') {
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
      const clause = node.importClause;
      const isTypeOnly =
        Boolean(clause?.isTypeOnly) ||
        (!clause?.name &&
          Boolean(clause?.namedBindings) &&
          ts.isNamedImports(clause.namedBindings) &&
          clause.namedBindings.elements.length > 0 &&
          clause.namedBindings.elements.every((el) => el.isTypeOnly));
      checkImport(node, node.moduleSpecifier.text, isTypeOnly);
    } else if (ts.isExportDeclaration(node) && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) {
      const isExportTypeOnly =
        Boolean(node.isTypeOnly) ||
        (Boolean(node.exportClause) &&
          ts.isNamedExports(node.exportClause) &&
          node.exportClause.elements.length > 0 &&
          node.exportClause.elements.every((el) => el.isTypeOnly));
      checkImport(node, node.moduleSpecifier.text, isExportTypeOnly);
    } else if (ts.isImportTypeNode(node)) {
      const arg = node.argument;
      if (ts.isLiteralTypeNode(arg) && ts.isStringLiteralLike(arg.literal)) {
        checkImport(node, arg.literal.text, true);
      } else {
        report(sf, node, 'COMPUTED_IMPORT', 'Use a literal module specifier for import() types');
      }
    } else if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) {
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
    } else if (
      ts.isCallExpression(node) &&
      ((ts.isPropertyAccessExpression(node.expression) &&
        (node.expression.name.text === 'glob' || node.expression.name.text === 'globEager') &&
        ts.isMetaProperty(node.expression.expression) &&
        node.expression.expression.keywordToken === ts.SyntaxKind.ImportKeyword &&
        node.expression.expression.name.text === 'meta') ||
        (ts.isElementAccessExpression(node.expression) &&
          ts.isStringLiteralLike(node.expression.argumentExpression) &&
          (node.expression.argumentExpression.text === 'glob' ||
            node.expression.argumentExpression.text === 'globEager') &&
          ts.isMetaProperty(node.expression.expression) &&
          node.expression.expression.keywordToken === ts.SyntaxKind.ImportKeyword &&
          node.expression.expression.name.text === 'meta'))
    ) {
      const firstArg = node.arguments[0];
      if (firstArg && ts.isStringLiteralLike(firstArg)) {
        checkGlobPattern(node, firstArg.text);
      } else if (firstArg && ts.isArrayLiteralExpression(firstArg)) {
        for (const el of firstArg.elements) {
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
        if (!isPropName) {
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

      // Ban raw float literals & raw '/' outside src/sim/math/
      if (layer === 'sim' && !isSimMath) {
        if (ts.isNumericLiteral(node) && (node.text.includes('.') || /[eE]/.test(node.text))) {
          report(sf, node, 'SIM_NO_FLOAT_LITERAL', `Float literal '${node.text}' forbidden in src/sim/ (use Q24.8 Fx, SubHp, or Bps)`);
        }
        if (
          ts.isBinaryExpression(node) &&
          (node.operatorToken.kind === ts.SyntaxKind.SlashToken ||
            node.operatorToken.kind === ts.SyntaxKind.SlashEqualsToken ||
            node.operatorToken.kind === ts.SyntaxKind.AsteriskAsteriskToken ||
            node.operatorToken.kind === ts.SyntaxKind.AsteriskAsteriskEqualsToken)
        ) {
          report(
            sf,
            node,
            'SIM_NO_RAW_DIV',
            `Raw '/' / '/=' / '**' operator forbidden outside src/sim/math/ (use divFloor/divTrunc/scaleBps/fxDiv)`,
          );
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
