import { defineConfig } from 'vitest/config';
import { pathAliases } from './vite.config.ts';

export default defineConfig({
  resolve: { alias: pathAliases },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.{ts,tsx}'],
    globals: false,
    allowOnly: false,
    pool: 'forks',
    testTimeout: 20_000,
  },
});
