// Throwaway (wave10 v6): run copies of the opt-out-scoped legacy render tests with the `?v8art=0` stub removed,
// i.e. against the shipped default, to see which guarantees the default path no longer has.
import { resolve } from 'node:path';
import { defineConfig } from 'vitest/config';
import { pathAliases } from '../../../../../vite.config.ts';
export default defineConfig({
  root: resolve(__dirname, '../../../../..'),
  resolve: { alias: pathAliases },
  test: { environment: 'node', include: [process.env.EVID ?? 'agents/graphics-review/wave10/v6/evidence/defaultpath/*.default.test.ts'], globals: false, pool: 'forks', testTimeout: 60_000 },
});
