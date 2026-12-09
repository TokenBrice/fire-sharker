import { defineConfig } from 'vitest/config';
import { pathAliases } from '../../../../../vite.config.ts';
export default defineConfig({
  resolve: { alias: pathAliases },
  test: { environment: 'node', include: ['agents/graphics-review/wave5/v2/evidence/*.exp.ts'], globals: false, pool: 'forks', testTimeout: 3_600_000 },
});
