import { expect, type Page } from '@playwright/test';
import { strictTest as test } from './helpers';
import type { WeaponId } from '../../src/content/types';
import { FX_SCALE, INPUT_BIT, SYS_FLAG, SYSTEM_MODULE_PARAMS } from '../../src/sim/constants';

test.use({ hasTouch: true, isMobile: true, deviceScaleFactor: 2, viewport: { width: 360, height: 840 } });

async function launch(page: Page, weapon: WeaponId = 'wpn_spread') {
  await page.goto('/?attract=0&graphics=retro');
  await page.waitForFunction(() => !!window.__FIRE_SHARKER__);
  await page.evaluate((w) => window.__FIRE_SHARKER__!.startDirectCombat({ weapon: w, seed: 7 }), weapon);
  await page.waitForFunction(() => {
    const w = window.__FIRE_SHARKER__!.getWorld();
    return w && w.tick > 0 && !w.timeline.takeoffTicksRemaining;
  });
  await page.evaluate(() => { window.__FIRE_SHARKER__!.getWorld()!.players[0].iFrames = 30000; });
}

test('the portrait arena fills the phone, shares the camera inset, activates tap-once Stasis and survives unfolding', async ({ page }) => {
  await launch(page, 'wpn_chakram');
  const session = await page.context().newCDPSession(page);
  const field = page.getByTestId('playfield-mount');
  const original = await field.locator('canvas').elementHandle();
  for (const [width, height, top, bottom] of [[360, 840, 0, 0], [549, 1280, 0, 0],
    [390, 844, 47, 34], [320, 640, 24, 22], [320, 568, 0, 0]] as const) {
    await page.setViewportSize({ width, height });
    await session.send('Emulation.setSafeAreaInsetsOverride', { insets: { top, bottom } });
    await page.evaluate(({ stasisFlag, maxGauge }) => {
      const w = window.__FIRE_SHARKER__!.getWorld()!;
      w.economy.score = 12958392;
      w.players[0].modules = ['sys_active_stasis'];
      w.players[0].combatStats.systemFlags |= stasisFlag;
      w.players[0].stasisGauge = maxGauge;
      w.players[0].stasisActive = false;
      w.players[0].autofireEnabled = false;
    }, { stasisFlag: SYS_FLAG.STASIS_FIELD, maxGauge: SYSTEM_MODULE_PARAMS.stasisGaugeMax });
    await expect(page.getByRole('button', { name: 'Stasis' })).toBeVisible();
    await expect(async () => {
      const rail = (await page.getByTestId('touch-hud').boundingBox())!;
      const arena = (await field.boundingBox())!;
      expect(rail.y).toBe(top);
      expect(arena.y).toBe(Math.max(top, rail.height));
      expect(arena.width).toBe(width);
      expect(arena.y + arena.height).toBeCloseTo(height);
      expect(arena.height / height).toBeGreaterThanOrEqual(top ? 0.94 : 0.95);
      if (width === 549) expect(arena.height).toBeCloseTo(1227, 0);
      const canvas = await field.locator('canvas').evaluate((el: HTMLCanvasElement) => [el.width, el.height]);
      expect(canvas[0]).toBe(540);
      expect(Math.abs(canvas[1]! - 540 * arena.height / arena.width)).toBeLessThan(3);
      expect(await page.locator('.fs-slim-readouts').evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
      const bounds = await page.getByRole('group', { name: 'Flight controls' }).locator('button').evaluateAll(
        nodes => nodes.map(el => el.getBoundingClientRect().bottom),
      );
      expect(bounds).toHaveLength(4);
      expect(Math.max(...bounds)).toBeLessThanOrEqual(height - bottom);
    }).toPass({ timeout: 5000 });
  }
  // D-099: tapping Stasis once triggers the full tap-once Stasis burst and drains stasisGauge.
  await page.getByRole('button', { name: 'Stasis' }).tap();
  await page.waitForFunction(
    (maxGauge) => {
      const p = window.__FIRE_SHARKER__?.getWorld()?.players[0];
      return Boolean(p && p.stasisActive && p.stasisGauge < maxGauge);
    },
    SYSTEM_MODULE_PARAMS.stasisGaugeMax,
    { timeout: 5_000 },
  );
  await page.getByRole('button', { name: 'Pause', exact: true }).tap();
  await expect(page.getByTestId('touch-stick-zone')).toHaveCount(0);
  const fullscreen = page.getByRole('button', { name: 'Fullscreen', exact: true });
  await expect(fullscreen).toBeInViewport({ ratio: 1 });
  await fullscreen.tap();
  await page.waitForFunction(() => !!document.fullscreenElement);
  await page.evaluate(() => document.exitFullscreen());
  await page.getByTestId('pause-resume').tap();
  await page.setViewportSize({ width: 740, height: 720 });
  await expect(field.locator('canvas')).toHaveAttribute('height', '720');
  await page.setViewportSize({ width: 360, height: 840 });
  await expect(field.locator('canvas')).toHaveAttribute('height', '1208');
  expect(await original!.evaluate(canvas => canvas.isConnected)).toBe(true);
});

test('a drag through Bomb keeps its pointer, a button over the plane still responds', async ({ page }) => {
  await launch(page, 'wpn_flame');
  const session = await page.context().newCDPSession(page);
  const focus = page.getByRole('button', { name: 'Focus', exact: true });
  const bomb = (await page.getByRole('button', { name: 'Bomb', exact: true }).boundingBox())!;
  const start = { id: 1, x: 9, y: bomb.y + bomb.height / 2 };
  const stick = page.locator('.fs-touch-stick');
  await expect(stick).toBeHidden();
  await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [start] });
  const ring = (await stick.boundingBox())!;
  expect(ring.x + ring.width / 2).toBeCloseTo(start.x, 0);
  expect(ring.y + ring.height / 2).toBeCloseTo(start.y, 0);
  await session.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ ...start, x: bomb.x + bomb.width / 2 }] });
  await page.waitForFunction(bit => window.__FIRE_SHARKER__!.getWorld()!.players[0].prevInputMask === bit, INPUT_BIT.RIGHT);
  await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await expect(stick).toBeHidden();
  await page.evaluate(fx => {
    const p = window.__FIRE_SHARKER__!.getWorld()!.players[0];
    p.x = 190 * fx;
    p.y = 340 * fx;
  }, FX_SCALE);
  await expect(focus).toHaveAttribute('data-near', 'plane');
  await expect(focus).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  await focus.tap();
  await page.waitForFunction(bit => window.__FIRE_SHARKER__!.getWorld()!.players[0].prevInputMask === bit, INPUT_BIT.FOCUS);
  await expect(page.locator('.fs-slim-level')).toContainText('FOCUS');
  await page.evaluate(fx => { window.__FIRE_SHARKER__!.getWorld()!.players[0].x = 80 * fx; }, FX_SCALE);
  await expect(focus).not.toHaveAttribute('data-near', 'plane');
});

test('Volt Wasp (wpn_seeker) flies cleanly in slim portrait mode with zero Bomb bay', async ({ page }) => {
  await launch(page, 'wpn_seeker');
  await expect(page.getByTestId('touch-hud')).toBeVisible();
  expect(await page.evaluate(() => window.__FIRE_SHARKER__!.getHud().pilots[0].weaponId)).toBe('wpn_seeker');
  await expect(page.getByRole('button', { name: 'Focus', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Bomb', exact: true })).toHaveCount(0);
});
