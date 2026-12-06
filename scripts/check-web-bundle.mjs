// Web-bundle guard: `dist/` must never link the Tauri SDK.
//
// Desktop integration goes through the `__TAURI__` global injected by Tauri at
// runtime (src/platform/tauriBridge.ts), so the web build needs no Rust toolchain
// and must emit zero `@tauri-apps/*` module IDs — in chunks, the HTML entry, or
// source maps (whose `sources`/`sourcesContent` would expose an SDK import).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const distDir = path.join(rootDir, 'dist');
const packageJsonPath = path.join(rootDir, 'package.json');

const BANNED_PATTERNS = [/@tauri-apps/, /__TAURI_INTERNALS__/];
const TEXT_EXTENSIONS = new Set(['.js', '.mjs', '.cjs', '.html', '.css', '.json', '.map', '.txt']);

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
  console.error('Web bundle check failed: dist/ not found. Run `pnpm build` first.');
  process.exit(1);
}

const files = collectFiles(distDir);
const textFiles = files.filter((f) => TEXT_EXTENSIONS.has(path.extname(f)));
let bytesScanned = 0;

for (const file of textFiles) {
  const text = fs.readFileSync(file, 'utf8');
  bytesScanned += text.length;
  for (const pattern of BANNED_PATTERNS) {
    if (pattern.test(text)) violations.push(`${path.relative(rootDir, file)}: matches ${pattern}`);
  }
}

if (!files.some((f) => f.endsWith('.js'))) {
  violations.push('dist/ contains no JavaScript chunks (empty or incomplete build)');
}

if (violations.length > 0) {
  console.error(`Web bundle check failed with ${violations.length} violation(s):\n`);
  for (const v of violations) console.error('  ' + v);
  process.exit(1);
}

console.log(
  `Web bundle check passed: ${textFiles.length} dist/ text files (${(bytesScanned / 1024).toFixed(0)} KiB), 0 Tauri SDK references.`,
);
