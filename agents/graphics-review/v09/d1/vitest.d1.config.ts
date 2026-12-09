// d1 measurement runner (see run.sh). Run from repo root.
import { resolve } from 'node:path';
import { defineConfig } from 'vitest/config';
const root = resolve(__dirname, '../../../..');
const a = (p: string) => resolve(root, p);
export default defineConfig({
  resolve: { alias: { '@sim': a('src/sim'), '@content': a('src/content'), '@render': a('src/render'), '@audio': a('src/audio'), '@platform': a('src/platform'), '@app': a('src/app'), '@ui': a('src/ui'), '@bots': a('tests/sim/bots'), '@exp': resolve(__dirname, '../m2/evidence') } },
  test: { root, environment: 'node', include: [`agents/graphics-review/v09/d1/${process.env.EXP_FILE ?? '*'}.exp.ts`], globals: false, pool: 'forks', testTimeout: 7_200_000 },
});
