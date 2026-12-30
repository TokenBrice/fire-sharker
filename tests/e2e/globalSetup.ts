import { existsSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const ROOT_FILES = ['index.html', 'vite.config.ts', 'package.json', 'pnpm-lock.yaml', 'tsconfig.json', 'tsconfig.sim.json'] as const;
const SOURCE_DIRS = ['src', 'assets', 'public'] as const;

// Also called while loading the config, before Playwright waits for vite preview.
export function requireDistIndex(): number {
  const distIndex = join(ROOT, 'dist/index.html');
  const build = statSync(distIndex, { throwIfNoEntry: false });
  if (!build?.isFile()) {
    throw new Error('Playwright globalSetup: dist/index.html is missing — run `pnpm build` first.');
  }
  return build.mtimeMs;
}

/** Check source files and directory mtimes so removed or renamed files also invalidate dist. */
export default function globalSetup(): void {
  const builtAt = requireDistIndex();
  if (process.env.PLAYWRIGHT_ALLOW_STALE === '1') return;

  const inputs = readdirSync(ROOT).filter((name) => name.startsWith('.env')).map((name) => join(ROOT, name));
  for (const name of ROOT_FILES) {
    const full = join(ROOT, name);
    if (existsSync(full)) inputs.push(full);
  }
  for (const dir of SOURCE_DIRS) {
    const dirPath = join(ROOT, dir);
    if (!existsSync(dirPath)) continue;
    inputs.push(dirPath);
    for (const entry of readdirSync(dirPath, { recursive: true, withFileTypes: true })) {
      if (entry.isFile() || entry.isDirectory()) inputs.push(join(entry.parentPath, entry.name));
    }
  }
  for (const filePath of inputs) {
    const st = statSync(filePath, { throwIfNoEntry: false });
    if (st && st.mtimeMs > builtAt) {
      throw new Error(
        `Playwright globalSetup: dist/index.html is older than ${relative(ROOT, filePath)} — run \`pnpm build\` first (or set PLAYWRIGHT_ALLOW_STALE=1).`,
      );
    }
  }
}
