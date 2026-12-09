// e1 experiment runner. Reuses the m2 harness (`@exp` = v09/m2/evidence) and adds e1 scripts (`@e1`).
// EXP_ROOT=<tree with src/ and tests/sim/bots> runs against that tree; EXP_FILE picks `<dir>/<name>.exp.ts`
// (dir = m2 or e1, e.g. EXP_FILE=m2/boss or EXP_FILE=e1/ghost).
import { resolve } from 'node:path';
import { defineConfig } from 'vitest/config';
const root = process.env.EXP_ROOT ?? resolve(__dirname, '../../../../..');
const a = (p: string) => resolve(root, p);
const [dir, name] = (process.env.EXP_FILE ?? 'e1/*').split('/');
export default defineConfig({
  resolve: { alias: { '@sim': a('src/sim'), '@content': a('src/content'), '@render': a('src/render'), '@audio': a('src/audio'), '@platform': a('src/platform'), '@app': a('src/app'), '@ui': a('src/ui'), '@bots': a('tests/sim/bots'), '@exp': resolve(__dirname, '../../m2/evidence'), '@e1': __dirname } },
  test: { environment: 'node', include: [`agents/graphics-review/v09/${dir}/evidence/${name}.exp.ts`], globals: false, pool: 'forks', testTimeout: 7_200_000 },
});
