// Web-bundle guard:
// 1. `dist/` must never link the Tauri SDK (`@tauri-apps/*`, `__TAURI_INTERNALS__`).
// 2. `dist/` JS chunks must never leak server-only `ws`, `ws/*`, or Node builtins (AST-verified).
// 3. Local link/script references must be relative, exist in dist/ and include a module entry.
// 4. Flight Deck startup payload (index.html + entry scripts + modulepreloads + stylesheets +
//    recursively traversed static JS `import`/`export ... from` graph, ignoring dynamic `import()`)
//    must stay within the tight gzip ceiling and never eagerly load async combat/render/audio chunks.
// 5. With `--post-strip`: `dist/` must contain zero `.map` files and zero `sourceMappingURL=` refs.
// 6. Static imports between emitted chunks must be acyclic, including inside lazy groups.
import fs from 'node:fs';
import { builtinModules } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';
import ts from 'typescript';

const defaultRootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export const MAX_STARTUP_GZIP_BYTES = 540 * 1024;
const BANNED_TAURI_PATTERNS = [/@tauri-apps/, /__TAURI_INTERNALS__/];
const FORBIDDEN_STARTUP_CHUNK_PREFIXES = [
  'pixi',
  'render-shared',
  'render-core',
  'render-bakery',
  'render-terrain',
  'ui-online',
  'ui-combat',
  'audio-tracks',
  'pack-',
];
const TEXT_EXTENSIONS = new Set(['.js', '.mjs', '.cjs', '.html', '.css', '.json', '.map', '.txt']);
const JS_EXTENSIONS = new Set(['.js', '.mjs', '.cjs']);
const MAP_REF_EXTENSIONS = new Set(['.js', '.mjs', '.cjs', '.css']);

/** @param {string} dir */
function collectFiles(dir) {
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) results.push(...collectFiles(full));
    else results.push(full);
  }
  return results;
}

/**
 * Extract static (`import`/`export ... from`) and dynamic (`import()`/`require()`) module specifiers
 * from a JS module using the TypeScript AST parser (ignoring string literals in normal code/comments).
 * @param {string} filePath
 * @param {string} sourceText
 * @returns {{ staticSpecifiers: string[], dynamicSpecifiers: string[] }}
 */
export function extractJsModuleSpecifiers(filePath, sourceText) {
  const sf = ts.createSourceFile(filePath, sourceText, ts.ScriptTarget.Latest, false, ts.ScriptKind.JS);
  /** @type {string[]} */
  const staticSpecifiers = [];
  /** @type {string[]} */
  const dynamicSpecifiers = [];

  /** @param {ts.Node} node */
  const visit = (node) => {
    if (ts.isImportDeclaration(node)) {
      if (ts.isStringLiteralLike(node.moduleSpecifier)) {
        staticSpecifiers.push(node.moduleSpecifier.text);
      }
    } else if (ts.isExportDeclaration(node)) {
      if (node.moduleSpecifier && ts.isStringLiteralLike(node.moduleSpecifier)) {
        staticSpecifiers.push(node.moduleSpecifier.text);
      }
    } else if (ts.isCallExpression(node) && node.arguments.length >= 1) {
      const arg0 = node.arguments[0];
      if (ts.isStringLiteralLike(arg0)) {
        if (
          node.expression.kind === ts.SyntaxKind.ImportKeyword ||
          (ts.isIdentifier(node.expression) && node.expression.text === 'require')
        ) {
          dynamicSpecifiers.push(arg0.text);
        }
      }
    }
    ts.forEachChild(node, visit);
  };

  ts.forEachChild(sf, visit);
  return { staticSpecifiers, dynamicSpecifiers };
}

function localModulePath(file, specifier, distDir) {
  const spec = specifier.split(/[?#]/)[0];
  if (spec.startsWith('./') || spec.startsWith('../')) return path.resolve(path.dirname(file), spec);
  if (spec.startsWith('/') && !spec.startsWith('//')) return path.resolve(distDir, spec.slice(1));
  return null;
}

// Walk every chunk as a possible root. A dynamic import delays evaluation and is not a static edge.
function checkChunkCycles(modules, distDir, violations) {
  const done = new Set();
  const active = new Set();
  function visit(file) {
    if (done.has(file)) return;
    if (active.has(file)) {
      const chain = [...active];
      const cycle = [...chain.slice(chain.indexOf(file)), file].map(p => path.relative(distDir, p));
      violations.push(`Circular chunk dependency: ${cycle.join(' -> ')}`);
      return;
    }
    active.add(file);
    for (const spec of modules.get(file).staticSpecifiers) {
      const target = localModulePath(file, spec, distDir);
      if (modules.has(target)) visit(target);
    }
    active.delete(file);
    done.add(file);
  }
  for (const file of modules.keys()) visit(file);
}

/** @param {string} specifier */
function isBannedServerSpecifier(specifier) {
  return specifier === 'ws' || specifier.startsWith('ws/') || specifier.startsWith('node:') || builtinModules.includes(specifier);
}

/** @param {string} fileBaseName */
function matchingForbiddenChunkPrefix(fileBaseName) {
  for (const prefix of FORBIDDEN_STARTUP_CHUNK_PREFIXES) {
    if (
      fileBaseName.startsWith(prefix.endsWith('-') ? prefix : `${prefix}-`) ||
      fileBaseName === `${prefix}.js` ||
      fileBaseName === `${prefix}.mjs` ||
      fileBaseName === `${prefix}.cjs`
    ) {
      return prefix;
    }
  }
  return null;
}

/** @param {string} html */
function parseIndexHtmlRefs(html) {
  /** @type {Set<string>} */
  const allLocalRefs = new Set();
  /** @type {Set<string>} */
  const startupRefs = new Set();
  /** @type {Set<string>} */
  const startupJsEntries = new Set();

  const absoluteRefs = new Set();
  let hasLocalModule = false;
  const activeHtml = html.replace(/<!--[\s\S]*?-->/g, '');
  for (const match of activeHtml.matchAll(/<(script|link)\b([^>]*)>/gi)) {
    const tag = match[1].toLowerCase();
    const attrs = new Map();
    for (const attr of match[2].matchAll(/\s+([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/g)) {
      attrs.set(attr[1].toLowerCase(), (attr[2] ?? attr[3] ?? attr[4]).trim());
    }
    const url = attrs.get(tag === 'script' ? 'src' : 'href');
    if (!url || /^(?:[a-z][\w+.-]*:|\/\/|#)/i.test(url)) continue;
    if (url.startsWith('/')) {
      absoluteRefs.add(url);
      continue;
    }
    const ref = url.startsWith('./') ? url : './' + url;
    const rel = (attrs.get('rel') ?? '').toLowerCase().split(/\s+/);
    if (tag === 'script' && attrs.get('type')?.toLowerCase() === 'module' &&
        JS_EXTENSIONS.has(path.extname(ref.split(/[?#]/)[0]))) hasLocalModule = true;
    allLocalRefs.add(ref);
    if (tag === 'script' || rel.includes('modulepreload') || rel.includes('stylesheet')) {
      startupRefs.add(ref);
    }
    if (tag === 'script' || rel.includes('modulepreload')) {
      startupJsEntries.add(ref);
    }
  }

  return {
    absoluteRefs,
    hasLocalModule,
    allLocalRefs: [...allLocalRefs],
    startupRefs: [...startupRefs],
    startupJsEntries: [...startupJsEntries],
  };
}

/**
 * Validate a built `dist/` directory.
 * @param {{ rootDir?: string, distDir?: string, postStrip?: boolean, maxStartupGzipBytes?: number, requireAsyncGroups?: boolean }} [options]
 */
export function checkWebBundle(options = {}) {
  const rootDir = options.rootDir ?? defaultRootDir;
  const distDir = options.distDir ?? path.join(rootDir, 'dist');
  const postStrip = options.postStrip ?? false;
  const maxStartupGzipBytes = options.maxStartupGzipBytes ?? MAX_STARTUP_GZIP_BYTES;
  const requireAsyncGroups = options.requireAsyncGroups ?? isDirectRun;
  const packageJsonPath = path.join(rootDir, 'package.json');

  /** @type {string[]} */
  const violations = [];

  if (!fs.existsSync(packageJsonPath)) {
    violations.push('package.json not found at repository root');
  } else {
    const pkg = JSON.parse(fs.readFileSync(packageJsonPath, 'utf8'));
    const runtimeDeps = pkg.dependencies && typeof pkg.dependencies === 'object' ? Object.keys(pkg.dependencies) : [];
    for (const dep of runtimeDeps) {
      if (dep === '@tauri-apps' || dep.startsWith('@tauri-apps/')) {
        violations.push(`package.json dependencies must not include Tauri SDK package '${dep}'`);
      }
    }
  }

  if (!fs.existsSync(distDir)) {
    return {
      ok: false,
      violations: ['dist/ not found. Run `pnpm build` first.'],
      textFilesCount: 0,
      bytesScanned: 0,
      startupGzipBytes: 0,
      startupFiles: [],
    };
  }

  const files = collectFiles(distDir);
  const textFiles = files.filter((f) => TEXT_EXTENSIONS.has(path.extname(f)));
  let bytesScanned = 0;
  /** @type {Map<string, { staticSpecifiers: string[], dynamicSpecifiers: string[] }>} */
  const jsSpecifiersByPath = new Map();

  for (const file of textFiles) {
    const ext = path.extname(file);
    const rel = path.relative(rootDir, file);
    if (postStrip && ext === '.map') {
      violations.push(`${rel}: source map file must not exist after --post-strip`);
    }
    const text = fs.readFileSync(file, 'utf8');
    bytesScanned += Buffer.byteLength(text);
    for (const pattern of BANNED_TAURI_PATTERNS) {
      if (pattern.test(text)) violations.push(`${rel}: matches ${pattern}`);
    }
    if (JS_EXTENSIONS.has(ext)) {
      const parsed = extractJsModuleSpecifiers(file, text);
      jsSpecifiersByPath.set(path.resolve(file), parsed);
      const seenBanned = new Set();
      for (const specifier of [...parsed.staticSpecifiers, ...parsed.dynamicSpecifiers]) {
        if (isBannedServerSpecifier(specifier) && !seenBanned.has(specifier)) {
          seenBanned.add(specifier);
          violations.push(`${rel}: leaks server-only import '${specifier}'`);
        }
      }
    }
    if (postStrip && MAP_REF_EXTENSIONS.has(ext) && text.includes('sourceMappingURL=')) {
      violations.push(`${rel}: contains sourceMappingURL= reference after --post-strip`);
    }
  }

  checkChunkCycles(jsSpecifiersByPath, distDir, violations);
  if (!files.some((f) => f.endsWith('.js'))) {
    violations.push('dist/ contains no JavaScript chunks (empty or incomplete build)');
  }
  // A renamed Vite group would otherwise silently disable its eager-load check.
  if (requireAsyncGroups) {
    const groups = new Set([...jsSpecifiersByPath.keys()].map(file => matchingForbiddenChunkPrefix(path.basename(file))));
    for (const prefix of FORBIDDEN_STARTUP_CHUNK_PREFIXES) {
      if (!groups.has(prefix)) violations.push(`dist/ missing expected async chunk group '${prefix}'`);
    }
  }

  const indexHtmlPath = path.join(distDir, 'index.html');
  let startupGzipBytes = 0;
  /** @type {{ ref: string, rawBytes: number, gzipBytes: number }[]} */
  const startupFiles = [];

  if (!fs.existsSync(indexHtmlPath)) {
    violations.push('dist/index.html not found');
  } else {
    const indexBuf = fs.readFileSync(indexHtmlPath);
    const indexHtml = indexBuf.toString('utf8');
    const htmlGzip = zlib.gzipSync(indexBuf, { level: 9 }).length;
    startupGzipBytes += htmlGzip;
    startupFiles.push({ ref: './index.html', rawBytes: indexBuf.length, gzipBytes: htmlGzip });

    const { absoluteRefs, hasLocalModule, allLocalRefs, startupRefs, startupJsEntries } = parseIndexHtmlRefs(indexHtml);
    if (!hasLocalModule) violations.push('dist/index.html needs at least one local <script type="module" src="..."> entry');
    for (const ref of absoluteRefs) violations.push(`dist/index.html references root-absolute asset '${ref}'`);
    const resolvedDist = path.resolve(distDir);
    /** @param {string} target */
    const isWithinDist = (target) => target === resolvedDist || target.startsWith(resolvedDist + path.sep);
    /** @param {string} target */
    const distRefOf = (target) => `./${path.relative(resolvedDist, target).split(path.sep).join('/')}`;

    for (const ref of allLocalRefs) {
      const cleanRel = ref.split(/[?#]/)[0].slice(2);
      const target = path.resolve(distDir, cleanRel);
      if (!isWithinDist(target) || !fs.existsSync(target) || !fs.statSync(target).isFile()) {
        violations.push(`dist/index.html references missing local asset '${ref}'`);
      }
    }

    /** @type {Map<string, string>} */
    const startupTargets = new Map();
    /** @type {string[]} */
    const jsQueue = [];
    /** @type {Set<string>} */
    const queuedJs = new Set();

    const enqueueStartupTarget = (target, ref, traverseJs) => {
      if (!isWithinDist(target) || !fs.existsSync(target) || !fs.statSync(target).isFile()) return false;
      if (!startupTargets.has(target)) {
        startupTargets.set(target, ref);
      }
      if (traverseJs && JS_EXTENSIONS.has(path.extname(target)) && !queuedJs.has(target)) {
        queuedJs.add(target);
        jsQueue.push(target);
      }
      return true;
    };

    const startupJsEntrySet = new Set(startupJsEntries);
    for (const ref of startupRefs) {
      const cleanRel = ref.split(/[?#]/)[0].slice(2);
      const target = path.resolve(distDir, cleanRel);
      enqueueStartupTarget(target, ref, startupJsEntrySet.has(ref));
    }

    // Traverse static `import` / `export ... from` edges recursively from startup entry scripts
    // and modulepreloads (ignoring dynamic `import(...)` expressions).
    for (let i = 0; i < jsQueue.length; i++) {
      const currentAbs = jsQueue[i];
      let parsed = jsSpecifiersByPath.get(currentAbs);
      if (!parsed) {
        parsed = extractJsModuleSpecifiers(currentAbs, fs.readFileSync(currentAbs, 'utf8'));
        jsSpecifiersByPath.set(currentAbs, parsed);
      }
      for (const spec of parsed.staticSpecifiers) {
        const target = localModulePath(currentAbs, spec, distDir);
        if (!target) continue;
        if (!enqueueStartupTarget(target, distRefOf(target), true)) {
          violations.push(`${path.relative(rootDir, currentAbs)} statically imports missing local module '${spec}'`);
        }
      }
    }

    for (const [target, ref] of startupTargets.entries()) {
      const base = path.basename(target);
      const forbidden = matchingForbiddenChunkPrefix(base);
      if (forbidden !== null) {
        violations.push(
          `Flight Deck startup eagerly loads async chunk '${base}' (forbidden prefix '${forbidden}')`,
        );
      }
      const buf = fs.readFileSync(target);
      const gz = zlib.gzipSync(buf, { level: 9 }).length;
      startupGzipBytes += gz;
      startupFiles.push({ ref, rawBytes: buf.length, gzipBytes: gz });
    }

    if (startupGzipBytes > maxStartupGzipBytes) {
      violations.push(
        `Flight Deck startup gzip payload (${(startupGzipBytes / 1024).toFixed(1)} KiB) exceeds ceiling (${(maxStartupGzipBytes / 1024).toFixed(0)} KiB)`,
      );
    }
  }

  return {
    ok: violations.length === 0,
    violations,
    textFilesCount: textFiles.length,
    bytesScanned,
    startupGzipBytes,
    startupFiles,
  };
}

const isDirectRun =
  process.argv[1] !== undefined && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectRun) {
  const postStrip = process.argv.includes('--post-strip');
  const result = checkWebBundle({ postStrip });
  if (!result.ok) {
    console.error(`Web bundle check failed with ${result.violations.length} violation(s):\n`);
    for (const v of result.violations) console.error('  ' + v);
    process.exit(1);
  }
  const startupKib = (result.startupGzipBytes / 1024).toFixed(1);
  const ceilingKib = (MAX_STARTUP_GZIP_BYTES / 1024).toFixed(0);
  console.log(
    `Web bundle check passed${postStrip ? ' (--post-strip)' : ''}: ${result.textFilesCount} dist/ text files (${(result.bytesScanned / 1024).toFixed(0)} KiB), 0 Tauri/server leaks. Startup payload: ${result.startupFiles.length} files, ${startupKib} KiB gzip (ceiling: ${ceilingKib} KiB).`,
  );
}
