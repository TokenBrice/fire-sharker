// v09 e2 readability analysis runner: `CAP_DIRS=<dirs> EXP_OUT=<file> npx vitest run -c agents/graphics-review/v09/e2/vitest.e2.config.ts`
import { defineConfig } from 'vitest/config';
import { pathAliases } from '../../../../vite.config.ts';
export default defineConfig({
  resolve: { alias: pathAliases },
  test: { environment: 'node', include: ['agents/graphics-review/v09/e2/*.exp.ts'], root: new URL('../../../../', import.meta.url).pathname, pool: 'forks', testTimeout: 600_000 },
});
