import { defineConfig, devices } from '@playwright/test';
import { requireDistIndex } from './tests/e2e/globalSetup';

requireDistIndex();

// `PLAYWRIGHT_PORT` lets parallel worktrees run the suite against their own `vite preview` server.
const PORT = Number(process.env.PLAYWRIGHT_PORT ?? 4173);
const BASE_URL = `http://127.0.0.1:${PORT}`;

const chromium = {
  ...devices['Desktop Chrome'],
  viewport: { width: 1280, height: 800 },
  launchOptions: {
    args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  },
};

export default defineConfig({
  testDir: './tests/e2e',
  globalSetup: './tests/e2e/globalSetup.ts',
  timeout: 60_000,
  forbidOnly: true,
  fullyParallel: false,
  workers: 5,
  retries: 0,
  use: {
    baseURL: BASE_URL,
    viewport: { width: 1280, height: 800 },
  },
  projects: [
    // Run the unchanged latency gate before other SwiftShader workers start.
    {
      name: 'chromium-timing',
      testMatch: /v01a\.spec\.ts$/,
      workers: 1,
      use: chromium,
    },
    {
      name: 'chromium',
      testIgnore: /v01a\.spec\.ts$/,
      dependencies: ['chromium-timing'],
      use: chromium,
    },
    {
      name: 'firefox',
      testMatch: /(?:v01a|v10|v04|v06|v07)\.spec\.ts/,
      dependencies: ['chromium-timing'],
      use: { ...devices['Desktop Firefox'] },
    },
    ...(process.env.PLAYWRIGHT_INCLUDE_WEBKIT === '1'
      ? [
          {
            name: 'webkit',
            testMatch: /(?:v01a|v10|v04|v06)\.spec\.ts/,
            dependencies: ['chromium-timing'],
            use: { ...devices['Desktop Safari'] },
          },
        ]
      : []),
  ],
  webServer: {
    command: `pnpm exec vite preview --host 127.0.0.1 --port ${PORT} --strictPort`,
    url: BASE_URL,
    reuseExistingServer: process.env.PLAYWRIGHT_REUSE_SERVER === '1',
    timeout: 30_000,
  },
});
