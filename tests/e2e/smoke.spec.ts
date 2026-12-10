import { expect, test } from '@playwright/test';
import { assertNonBlankPng, attachStrictCollectors } from './helpers';

test('Enter on the title screen and launch a plane into live gameplay', async ({ page }) => {
  const collectors = await attachStrictCollectors(page);
  // Real browsers show the attract curtain on the first visit to the root URL.
  await page.addInitScript(() => Object.defineProperty(navigator, 'webdriver', { value: false }));
  await page.goto('/');

  const title = page.getByTestId('v8-attract-screen');
  await expect(title).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(title).toBeHidden();
  await page.getByTestId('weapon-wpn_flamer').click();

  await expect(page.getByTestId('hud-pilot-p1')).toBeVisible();
  expect(await page.evaluate(() => window.__FIRE_SHARKER__!.getWorldState()!.players[0]!.weaponId)).toBe('wpn_flamer');
  const tick = await page.evaluate(() => window.__FIRE_SHARKER__!.getWorldState()!.tick);
  await page.waitForFunction((start) => (window.__FIRE_SHARKER__?.getWorldState()?.tick ?? 0) > start, tick);
  const canvas = page.getByTestId('playfield-mount').locator('canvas');
  assertNonBlankPng(await canvas.screenshot(), 'live playfield');
  collectors.assertClean();
});
