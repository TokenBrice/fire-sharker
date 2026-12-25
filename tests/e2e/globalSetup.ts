import { existsSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const ROOT_FILES = ['index.html', 'vite.config.ts', 'package.json', 'pnpm-lock.yaml'] as const;
const SOURCE_DIRS = ['src', 'assets', 'public'] as const;

/**
 * Playwright globalSetup: fail fast when `dist/index.html` is missing or older than
 * `src/`, `assets/`, `public/`, `index.html`, `vite.config.ts`, `package.json`, or
 * `pnpm-lock.yaml` so E2E runs never test a stale production bundle. Mirrors
 * `tools/gfx/capture.mjs` freshness semantics (plus dependency manifests) and honors
 * `PLAYWRIGHT_ALLOW_STALE=1` as an explicit escape hatch.
 */
export default function globalSetup(): void {
  const distIndex = join(ROOT, 'dist/index.html');
  const build = statSync(distIndex, { throwIfNoEntry: false });
  if (!build?.isFile()) {
    throw new Error('Playwright globalSetup: dist/index.html is missing — run `pnpm build` first.');
  }
  if (process.env.PLAYWRIGHT_ALLOW_STALE === '1') return;

  const inputs: string[] = [];
  for (const name of ROOT_FILES) {
    const full = join(ROOT, name);
    if (existsSync(full)) inputs.push(full);
  }
  for (const dir of SOURCE_DIRS) {
    const dirPath = join(ROOT, dir);
    if (!existsSync(dirPath)) continue;
    for (const entry of readdirSync(dirPath, { recursive: true, withFileTypes: true })) {
      if (entry.isFile()) inputs.push(join(entry.parentPath, entry.name));
    }
  }
  for (const filePath of inputs) {
    const st = statSync(filePath, { throwIfNoEntry: false });
    if (st && st.mtimeMs > build.mtimeMs) {
      throw new Error(
        `Playwright globalSetup: dist/index.html is older than ${relative(ROOT, filePath)} — run \`pnpm build\` first (or set PLAYWRIGHT_ALLOW_STALE=1).`,
      );
    }
  }
}
