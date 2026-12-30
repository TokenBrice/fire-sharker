import { defineConfig } from 'vitest/config';

const { pathAliases }: { pathAliases: Record<string, string> } =
  await import(new URL('./scripts/path-aliases.mjs', import.meta.url).href);

export default defineConfig({
  resolve: { alias: pathAliases },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.{ts,tsx}'],
    globals: false,
    allowOnly: false,
    pool: 'forks',
    reporters: process.env.VITEST_VERBOSE === '1'
      ? ['verbose']
      : (process.env.CI || process.env.VITEST_QUIET === '1' || !process.stdout.isTTY ? ['dot'] : ['default']),
    silent: process.env.TEST_TELEMETRY === '1' || process.env.VITEST_VERBOSE === '1' ? false : 'passed-only',
    testTimeout: 20_000,
  },
});
