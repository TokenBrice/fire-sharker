import { expect, test, type Page } from '@playwright/test';

async function start(page: Page): Promise<void> {
  await page.goto('/');
  await page.waitForFunction(() => Boolean(window.__FIRE_SHARKER__));
  await page.evaluate(() => {
    window.__FIRE_SHARKER__!.startDirectCombat({
      mode: 'solo', weapon: 'wpn_spread', sectorId: 'classic_s3', maxSectorIndex: 9, seed: 7,
    });
  });
}

test('a rejected WebGL initialization offers retry and return, then mounts one playable canvas', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = new Proxy(original, {
      apply(target, canvas, args) {
        if (args[0] === 'webgl2') {
          HTMLCanvasElement.prototype.getContext = original;
          throw new Error('Simulated context creation failure');
        }
        return Reflect.apply(target, canvas, args);
      },
    });
  });
  await start(page);
  const overlay = page.getByTestId('sector-load-error-overlay');
  await expect(overlay).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId('sector-load-title')).toBeVisible();
  await expect(page.getByTestId('sector-load-continue')).toHaveCount(0);
  expect(await page.evaluate(() => window.__FIRE_SHARKER__!.getSnapshot().tick)).toBe(0);
  await page.getByTestId('sector-load-retry').click();
  await expect(overlay).toBeHidden({ timeout: 20_000 });
  await page.waitForFunction(() => window.__FIRE_SHARKER__!.getSnapshot().tick >= 20);
  await expect(page.getByTestId('playfield-mount').locator('canvas')).toHaveCount(1);
  expect(errors).toEqual([]);
});

test('a tile request that never settles reaches fallback and permits return during retry', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.addInitScript(() => {
    const original = window.fetch;
    window.fetch = (input, init) => {
      if (/\/tileset-[^/]+\.json$/.test(String(input))) return new Promise(() => {});
      return original(input, init);
    };
  });
  await start(page);
  const overlay = page.getByTestId('sector-load-error-overlay');
  await expect(overlay).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId('sector-load-continue')).toBeEnabled();
  expect(await page.evaluate(() => window.__FIRE_SHARKER__!.getSnapshot().tick)).toBe(0);
  await page.getByTestId('sector-load-retry').click();
  await expect(page.getByTestId('sector-load-continue')).toBeDisabled();
  await expect(page.getByTestId('sector-load-retry')).toBeDisabled();
  await page.getByTestId('sector-load-title').click();
  await expect(overlay).toBeHidden();
  expect(await page.evaluate(() => window.__FIRE_SHARKER__!.getSnapshot().screen)).toBe('title');
  expect(errors).toEqual([]);
});
