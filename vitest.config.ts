import { defineConfig } from 'vitest/config';
import { pathAliases } from './vite.config';

export default defineConfig({
  resolve: { alias: pathAliases },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    globals: false,
    pool: 'forks',
    testTimeout: 20_000,
  },
});
