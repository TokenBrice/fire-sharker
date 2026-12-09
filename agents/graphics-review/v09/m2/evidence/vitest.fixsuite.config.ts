// Runs the repo's own sim + content suites with (SEEKER_FIX=2) or without the test-side seeker fix, to list which
// gates / golden hashes the one-line `seekerSteerSpeedFx` fix would move. Never edits src/.
import { resolve } from 'node:path';
import { defineConfig } from 'vitest/config';
import { pathAliases } from '../../../../../vite.config.ts';
export default defineConfig({
  root: resolve(__dirname, '../../../../..'),
  resolve: { alias: { ...pathAliases, '@exp': __dirname } },
  test: { environment: 'node', include: ['tests/sim/**/*.test.ts', 'tests/content/**/*.test.ts'], globals: false, pool: 'forks', testTimeout: 600_000,
    setupFiles: [resolve(__dirname, 'fixsetup.ts')] },
});
