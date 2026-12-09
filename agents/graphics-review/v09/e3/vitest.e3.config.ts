// e3 measurement runner: continuous Core campaign, human presets. Run from repo root:
//   PRESET=average WEAPON=wpn_beam EXP_OUT=<file.jsonl> pnpm exec vitest run -c agents/graphics-review/v09/e3/vitest.e3.config.ts
import { resolve } from 'node:path';
import { defineConfig } from 'vitest/config';
const root = resolve(__dirname, '../../../..');
const a = (p: string) => resolve(root, p);
export default defineConfig({
  resolve: { alias: { '@sim': a('src/sim'), '@content': a('src/content'), '@render': a('src/render'), '@audio': a('src/audio'), '@platform': a('src/platform'), '@app': a('src/app'), '@ui': a('src/ui') } },
  test: { root, environment: 'node', include: ['agents/graphics-review/v09/e3/*.exp.ts'], globals: false, pool: 'forks', testTimeout: 7_200_000 },
});
