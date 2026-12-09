// g1 experiment runner (run from repo root): same `@*` aliases as f1, no counterfactual hooks.
import { resolve } from 'node:path';
import { defineConfig } from 'vitest/config';
const root = resolve(__dirname, '../../../..');
const a = (p: string) => resolve(root, p);
const file = process.env.EXP_FILE ?? '*';
export default defineConfig({
  resolve: {
    alias: [
      ...['sim', 'content', 'render', 'audio', 'platform', 'app', 'ui'].map((k) => ({ find: `@${k}`, replacement: a(`src/${k}`) })),
      { find: '@bots', replacement: a('tests/sim/bots') },
    ],
  },
  test: {
    root,
    environment: 'node',
    include: [`agents/graphics-review/v09/g1/${file}.exp.ts`],
    globals: false,
    pool: 'forks',
    testTimeout: 7_200_000,
  },
});
