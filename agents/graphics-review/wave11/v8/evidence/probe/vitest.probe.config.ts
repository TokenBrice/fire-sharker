import { defineConfig } from 'vitest/config';
import { pathAliases } from '../../../../../../vite.config.ts';
export default defineConfig({ resolve: { alias: pathAliases }, test: { environment: 'node', include: ['agents/graphics-review/wave11/v8/evidence/probe/*.probe.ts'], pool: 'forks', testTimeout: 60_000 } });
