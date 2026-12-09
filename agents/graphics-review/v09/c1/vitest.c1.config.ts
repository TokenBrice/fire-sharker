// c1 experiment runner (run from repo root). `@exp/cf` → c1/cf.ts (pre09 + parametric `fw:` flamer variants, falls
// back to m2's cf.ts); every other `@exp/*` → m2/evidence (lib, mockfix). EXP_FILE picks the experiment:
//   c1/<name>.exp.ts, or m2/evidence/<name>.exp.ts with EXP_M2=1 (bench, waves).
import { resolve } from 'node:path';
import { defineConfig } from 'vitest/config';
const root = resolve(__dirname, '../../../..');
const a = (p: string) => resolve(root, p);
const m2 = resolve(__dirname, '../m2/evidence');
const file = process.env.EXP_FILE ?? '*';
export default defineConfig({
  resolve: {
    alias: [
      { find: '@exp/cf', replacement: resolve(__dirname, 'cf.ts') },
      { find: '@exp', replacement: m2 },
      ...['sim', 'content', 'render', 'audio', 'platform', 'app', 'ui'].map((k) => ({ find: `@${k}`, replacement: a(`src/${k}`) })),
      { find: '@bots', replacement: a('tests/sim/bots') },
    ],
  },
  test: {
    root,
    environment: 'node',
    include: [process.env.EXP_M2 === '1' ? `agents/graphics-review/v09/m2/evidence/${file}.exp.ts` : `agents/graphics-review/v09/c1/${file}.exp.ts`],
    globals: false,
    pool: 'forks',
    testTimeout: 7_200_000,
  },
});
