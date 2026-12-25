// Web-bundle guard:
// 1. `dist/` must never link the Tauri SDK (`@tauri-apps/*`, `__TAURI_INTERNALS__`).
// 2. `dist/` JS chunks must never leak server-only `ws` or `node:*` imports.
// 3. Every local `./...` link/script referenced in `dist/index.html` must exist in `dist/`.
// 4. Flight Deck startup payload (index.html + entry scripts + modulepreloads + stylesheets)
//    must stay within the tight gzip ceiling and never eagerly preload async combat/render chunks.
// 5. With `--post-strip`: `dist/` must contain zero `.map` files and zero `sourceMappingURL=` refs.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';

const defaultRootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export const MAX_STARTUP_GZIP_BYTES = 540 * 1024;
const BANNED_TAURI_PATTERNS = [/@tauri-apps/, /__TAURI_INTERNALS__/];
const BANNED_SERVER_PATTERNS = [
  /\bfrom\s*["']node:(?:fs|http|https|net|tls|path|crypto|url|os|child_process|stream|buffer|zlib|worker_threads)\b/,
  /\bimport\s*\(\s*["']node:/,
  /\brequire\s*\(\s*["']node:/,
  /\bfrom\s*["']ws["']/,
  /\bimport\s*\(\s*["']ws["']\s*\)/,
  /\brequire\s*\(\s*["']ws["']\s*\)/,
];
const FORBIDDEN_STARTUP_PRELOAD_PREFIXES = [
  'pixi-',
  'render-core-',
  'render-bakery-',
  'render-terrain-',
  'ui-online-',
  'ui-combat-',
  'audio-tracks-',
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

/** @param {string} html */
function parseIndexHtmlRefs(html) {
  /** @type {Set<string>} */
  const allLocalRefs = new Set();
  /** @type {Set<string>} */
  const startupRefs = new Set();
  /** @type {string[]} */
  const modulePreloads = [];

  for (const match of html.matchAll(/<(script|link)\b([^>]*)>/gi)) {
    const tag = match[1].toLowerCase();
    const attrs = match[2];
    const src = /\bsrc=["']([^"']+)["']/i.exec(attrs)?.[1];
    const href = /\bhref=["']([^"']+)["']/i.exec(attrs)?.[1];
    const rel = /\brel=["']([^"']+)["']/i.exec(attrs)?.[1]?.toLowerCase() ?? '';
    const ref = tag === 'script' ? src : href;
    if (!ref || !ref.startsWith('./')) continue;
    allLocalRefs.add(ref);
    if (tag === 'script' || rel === 'modulepreload' || rel === 'stylesheet') {
      startupRefs.add(ref);
    }
    if (tag === 'link' && rel === 'modulepreload') {
      modulePreloads.push(ref);
    }
  }

  return {
    allLocalRefs: [...allLocalRefs],
    startupRefs: [...startupRefs],
    modulePreloads,
  };
}

/**
 * Validate a built `dist/` directory.
 * @param {{ rootDir?: string, distDir?: string, postStrip?: boolean, maxStartupGzipBytes?: number }} [options]
 */
export function checkWebBundle(options = {}) {
  const rootDir = options.rootDir ?? defaultRootDir;
  const distDir = options.distDir ?? path.join(rootDir, 'dist');
  const postStrip = options.postStrip ?? false;
  const maxStartupGzipBytes = options.maxStartupGzipBytes ?? MAX_STARTUP_GZIP_BYTES;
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

  for (const file of textFiles) {
    const ext = path.extname(file);
    const rel = path.relative(rootDir, file);
    if (postStrip && ext === '.map') {
      violations.push(`${rel}: source map file must not exist after --post-strip`);
    }
    const text = fs.readFileSync(file, 'utf8');
    bytesScanned += text.length;
    for (const pattern of BANNED_TAURI_PATTERNS) {
      if (pattern.test(text)) violations.push(`${rel}: matches ${pattern}`);
    }
    if (JS_EXTENSIONS.has(ext)) {
      for (const pattern of BANNED_SERVER_PATTERNS) {
        if (pattern.test(text)) violations.push(`${rel}: leaks server-only import (${pattern})`);
      }
    }
    if (postStrip && MAP_REF_EXTENSIONS.has(ext) && text.includes('sourceMappingURL=')) {
      violations.push(`${rel}: contains sourceMappingURL= reference after --post-strip`);
    }
  }

  if (!files.some((f) => f.endsWith('.js'))) {
    violations.push('dist/ contains no JavaScript chunks (empty or incomplete build)');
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

    const { allLocalRefs, startupRefs, modulePreloads } = parseIndexHtmlRefs(indexHtml);
    const resolvedDist = path.resolve(distDir);

    for (const ref of allLocalRefs) {
      const cleanRel = ref.split(/[?#]/)[0].slice(2);
      const target = path.resolve(distDir, cleanRel);
      const withinDist = target === resolvedDist || target.startsWith(resolvedDist + path.sep);
      if (!withinDist || !fs.existsSync(target) || !fs.statSync(target).isFile()) {
        violations.push(`dist/index.html references missing local asset '${ref}'`);
      }
    }

    for (const ref of modulePreloads) {
      const base = path.basename(ref.split(/[?#]/)[0]);
      for (const forbidden of FORBIDDEN_STARTUP_PRELOAD_PREFIXES) {
        if (base.startsWith(forbidden)) {
          violations.push(`dist/index.html eagerly preloads async chunk '${base}' (forbidden prefix '${forbidden}')`);
        }
      }
    }

    for (const ref of startupRefs) {
      const cleanRel = ref.split(/[?#]/)[0].slice(2);
      const target = path.resolve(distDir, cleanRel);
      if (!fs.existsSync(target) || !fs.statSync(target).isFile()) continue;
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
