// Throwaway evidence config (wave10 v6): runs evidence/*.pw.ts against `vite preview` of the built dist on 4910.
import { defineConfig } from '@playwright/test';
export default defineConfig({
  testDir: '.',
  testMatch: /.*\.pw\.ts$/,
  timeout: 1_200_000,
  workers: 1,
  use: { baseURL: 'http://127.0.0.1:4910', launchOptions: { args: ['--js-flags=--expose-gc', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] } },
  webServer: { command: 'pnpm exec vite preview --host 127.0.0.1 --port 4910 --strictPort', url: 'http://127.0.0.1:4910', reuseExistingServer: true, cwd: new URL('../../../../../', import.meta.url).pathname },
});
