// b1 measurement runner (see run.sh). Run from repo root.
import { resolve } from 'node:path';
import { defineConfig } from 'vitest/config';
const root = resolve(__dirname, '../../../..');
const a = (p: string) => resolve(root, p);
export default defineConfig({
  resolve: { alias: { '@sim': a('src/sim'), '@content': a('src/content'), '@render': a('src/render'), '@audio': a('src/audio'), '@platform': a('src/platform'), '@app': a('src/app'), '@ui': a('src/ui') } },
  test: { root, environment: 'node', include: ['agents/graphics-review/v09/b1/*.exp.ts'], globals: false, pool: 'forks', testTimeout: 7_200_000 },
});
