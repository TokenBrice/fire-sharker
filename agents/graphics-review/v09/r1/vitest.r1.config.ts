import { defineConfig } from 'vitest/config';
import { pathAliases } from '../../../../vite.config.ts';
export default defineConfig({
  root: '../../../../',
  resolve: { alias: pathAliases },
  test: { environment: 'node', include: ['agents/graphics-review/v09/r1/exp/**/*.exp.ts'], pool: 'forks', testTimeout: 600_000 },
});
