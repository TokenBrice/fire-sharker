// Throwaway: EXP_ROOT=<tree with src/ and tests/sim/bots> runs the same experiment against that tree (v0.7 5f37e53 or HEAD).
import { resolve } from 'node:path';
import { defineConfig } from 'vitest/config';
const root = process.env.EXP_ROOT ?? resolve(__dirname, '../../../../..');
const a = (p: string) => resolve(root, p);
export default defineConfig({
  resolve: { alias: { '@sim': a('src/sim'), '@content': a('src/content'), '@render': a('src/render'), '@audio': a('src/audio'), '@platform': a('src/platform'), '@app': a('src/app'), '@ui': a('src/ui'), '@bots': a('tests/sim/bots') } },
  test: { environment: 'node', include: [`agents/graphics-review/wave12/diag/evidence/${process.env.EXP_FILE ?? '*'}.exp.ts`], globals: false, pool: 'forks', testTimeout: 3_600_000 },
});
