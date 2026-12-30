// Guard for tools that serve dist/ without building it.
import { readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

/** Throw when dist/ is missing or, unless `allowStale`, older than index.html, vite.config.ts, src/, assets/ or public/. */
export function checkBuild(root, allowStale = false) {
  const build = statSync(join(root, 'dist/index.html'), { throwIfNoEntry: false });
  if (!build?.isFile()) throw new Error('dist/ missing: run `pnpm build` first');
  if (allowStale) return;
  const inputs = ['index.html', 'vite.config.ts'].map((name) => join(root, name));
  for (const dir of ['src', 'assets', 'public']) {
    for (const file of readdirSync(join(root, dir), { recursive: true, withFileTypes: true })) {
      if (file.isFile()) inputs.push(join(file.parentPath, file.name));
    }
  }
  for (const path of inputs) {
    if (statSync(path).mtimeMs > build.mtimeMs) throw new Error(`dist/ older than ${relative(root, path)}: run \`pnpm build\` first`);
  }
}
