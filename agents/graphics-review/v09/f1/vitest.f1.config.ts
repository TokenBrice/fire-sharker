// f1 experiment runner (run from repo root); same aliases as c1 (`@exp/cf` → c1/cf.ts, `@exp` → m2/evidence).
import { resolve } from 'node:path';
import { defineConfig } from 'vitest/config';
const root = resolve(__dirname, '../../../..');
const a = (p: string) => resolve(root, p);
const m2 = resolve(__dirname, '../m2/evidence');
const file = process.env.EXP_FILE ?? '*';
export default defineConfig({
  resolve: {
    alias: [
      { find: '@exp/cf', replacement: resolve(__dirname, '../c1/cf.ts') },
      { find: '@exp', replacement: m2 },
      ...['sim', 'content', 'render', 'audio', 'platform', 'app', 'ui'].map((k) => ({ find: `@${k}`, replacement: a(`src/${k}`) })),
      { find: '@bots', replacement: a('tests/sim/bots') },
    ],
  },
  test: {
    root,
    environment: 'node',
    include: [process.env.EXP_M2 === '1' ? `agents/graphics-review/v09/m2/evidence/${file}.exp.ts` : `agents/graphics-review/v09/f1/${file}.exp.ts`],
    globals: false,
    pool: 'forks',
    testTimeout: 7_200_000,
  },
});
