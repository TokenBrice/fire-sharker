import { expect, type Locator } from '@playwright/test';
import { strictTest as test } from './helpers';
import { INPUT_BIT } from '../../src/sim/constants';

test.use({ hasTouch: true, isMobile: true, deviceScaleFactor: 2, viewport: { width: 344, height: 720 } });

async function bounds(locator: Locator) {
  const box = await locator.boundingBox();
  if (!box) throw new Error('Expected visible ' + locator);
  return box;
}

for (const [campaign, weapon] of [['core', 'wpn_chakram'], ['classic', 'wpn_spread']] as const) {
  test(campaign + ' (' + weapon + ') can launch by touch, steer anywhere in pad with bomb, unfold, pause and resume', async ({ page }) => {
    await page.goto('/?attract=1');
    await page.getByTestId('v8-attract-screen').tap();
    const deck = page.getByTestId('flight-deck');
    const overflow = (el: HTMLElement | SVGElement) => el.scrollWidth - el.clientWidth;
    await expect.poll(() => deck.evaluate(overflow)).toBeLessThanOrEqual(1);
    await page.getByTestId('open-options').tap();
    await page.getByTestId('options-close').tap();
    await page.getByTestId('campaign-mode-' + campaign).tap();
    await page.getByTestId('weapon-' + weapon).tap();
    await expect(page.getByTestId('weapon-' + weapon)).toHaveAttribute('aria-pressed', 'true');
    await page.getByTestId('launch-sortie').tap();
    const frame = page.getByTestId('combat-frame');
    await expect(frame).toHaveAttribute('data-campaign', campaign);
    await page.waitForFunction(() => (window.__FIRE_SHARKER__?.getHud().tick ?? 0) > 120);
    expect(await page.evaluate(() => window.__FIRE_SHARKER__!.getHud().pilots[0].weaponId)).toBe(weapon);

    const field = page.getByTestId('playfield-mount');
    const pad = page.getByRole('group', { name: 'Eight-way movement pad' });
    const focus = page.getByRole('button', { name: 'Focus', exact: true });
    const bombBtn = page.getByRole('button', { name: 'Bomb', exact: true });
    const hud = page.getByTestId('touch-hud');

    await expect(hud).toBeVisible();
    await expect(hud.getByAltText('Lives')).toBeVisible();
    await expect(hud.getByLabel(/shield charges/i)).toBeVisible();
    await expect(hud.getByLabel(/Capacitor/i)).toBeVisible();

    const fieldBox = await bounds(field);
    const stickBox = await bounds(pad);
    expect(fieldBox.width).toBeGreaterThan(300);
    expect(fieldBox.width).toBe(344);
    expect(fieldBox.height / 720).toBeCloseTo(0.96, 2);
    expect(stickBox).toEqual(fieldBox);
    expect(fieldBox.y + fieldBox.height).toBeCloseTo(720);
    await expect(pad.locator('.fs-touch-stick')).toHaveCSS('visibility', 'hidden');

    await focus.tap();
    const bomb = await bounds(bombBtn);
    const session = await page.context().newCDPSession(page);
    // Start in the upper-left area of the pad (formerly dead space), then slide up-right while tapping Bomb.
    const startPt = { id: 1, x: stickBox.x + 28, y: stickBox.y + 44 };
    const dragUpRight = { id: 1, x: startPt.x + 26, y: startPt.y - 26 };
    const bombing = { id: 2, x: bomb.x + bomb.width / 2, y: bomb.y + bomb.height / 2 };
    await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [startPt] });
    await session.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [dragUpRight] });
    await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [dragUpRight, bombing] });
    const held = INPUT_BIT.UP | INPUT_BIT.RIGHT | INPUT_BIT.FOCUS | INPUT_BIT.BOMB;
    await page.waitForFunction(bits => window.__FIRE_SHARKER__?.getWorld()?.players[0].prevInputMask === bits, held);
    await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });

    for (const viewport of [
      { width: 740, height: 720 },
      { width: 1024, height: 768 },
      { width: 780, height: 360 },
    ]) {
      await page.setViewportSize(viewport);
      // Canvas sizing follows ResizeObserver, after the CSS grid has switched to full-height side wings.
      await expect(async () => {
        const s = await bounds(pad);
        const f = await bounds(field);
        const action = await bounds(focus);
        expect(s.x + s.width).toBeLessThanOrEqual(f.x + 1);
        expect(action.x).toBeGreaterThanOrEqual(f.x + f.width - 1);
        expect(f.height).toBeGreaterThan(viewport.height * 0.78);
        expect(f.y + f.height).toBeLessThanOrEqual(viewport.height);
        expect(s.height).toBeGreaterThan(viewport.height * 0.52);
      }).toPass({ timeout: 5000 });
    }

    // Verify floating + leashed steering in the upper half of the unfolded left wing (formerly dead space)
    // and ensure the canvas fills the playfield host cleanly at exact integer DPR scales (e.g. 540x720 @ 2x).
    await page.setViewportSize({ width: 840, height: 740 });
    await expect(async () => {
      const s = await bounds(pad);
      const f = await bounds(field);
      const c = await bounds(field.locator('canvas'));
      expect(s.height).toBeGreaterThan(400);
      expect(c.width).toBeGreaterThanOrEqual(f.width - 2);
      expect(c.height).toBeGreaterThanOrEqual(f.height - 2);
    }).toPass({ timeout: 5000 });
    const unfoldedPad = await bounds(pad);
    const highTouch = { id: 3, x: unfoldedPad.x + 26, y: unfoldedPad.y + 40 };
    const dragFarRight = { id: 3, x: unfoldedPad.x + unfoldedPad.width - 16, y: highTouch.y };
    await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [highTouch] });
    await session.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [dragFarRight] });
    await page.waitForFunction(bit => window.__FIRE_SHARKER__?.getWorld()?.players[0].prevInputMask === bit, INPUT_BIT.RIGHT);
    // Short flick left past the leashed origin reverses to LEFT cleanly.
    const flickLeft = { id: 3, x: dragFarRight.x - 58, y: highTouch.y };
    await session.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [flickLeft] });
    await page.waitForFunction(bit => window.__FIRE_SHARKER__?.getWorld()?.players[0].prevInputMask === bit, INPUT_BIT.LEFT);
    await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });

    await page.waitForFunction(() => window.__FIRE_SHARKER__?.getWorld()?.players[0].prevInputMask === 0);
    await page.getByRole('button', { name: 'Pause', exact: true }).tap();
    await expect(pad).toHaveCount(0);
    await page.getByTestId('pause-resume').tap();
    await expect(pad).toBeVisible();
    await expect(focus).toHaveAttribute('aria-pressed', 'false');
  });
}

test('cover screen supports manual fire and refit picks', async ({ page }) => {
  await page.goto('/');
  await page.waitForFunction(() => Boolean(window.__FIRE_SHARKER__));
  await page.getByTestId('open-options').tap();
  await page.getByTestId('options-autofire').tap();
  await expect(page.getByTestId('options-autofire')).toHaveAttribute('aria-checked', 'false');
  await page.getByTestId('options-close').tap();
  await page.evaluate(() => {
    const game = window.__FIRE_SHARKER__!;
    game.startDirectCombat({ weapon: 'wpn_flame', segmentIndex: 7, startWeaponLevel: 3, maxSectorIndex: 1 });
  });
  const fire = page.getByRole('button', { name: 'Fire', exact: true });
  const box = await bounds(fire);
  const session = await page.context().newCDPSession(page);
  await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: box.x + 12, y: box.y + 12 }] });
  await page.waitForFunction(bit => window.__FIRE_SHARKER__?.getWorld()?.players[0].prevInputMask === bit, INPUT_BIT.FIRE);
  await session.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] });
  await page.waitForFunction(() => window.__FIRE_SHARKER__?.getWorld()?.players[0].prevInputMask === 0);

  // Jump to the boss outcome with a deferred Zeppelin crate so Sector 1's bay offers Overhaul + Crate Module.
  await page.evaluate(() => {
    const world = window.__FIRE_SHARKER__!.getWorld()!;
    world.refitOffer.deferredCrateCount = 1;
    for (const enemy of world.pools.enemies) {
      if (enemy.active && enemy.bossPartId !== null) enemy.hpSub = 0;
    }
  });
  const bay = page.getByTestId('refit-bay');
  await expect(bay).toBeVisible({ timeout: 15000 });
  await expect(fire).toHaveCount(0);
  expect((await bounds(bay)).height).toBeGreaterThan(200);
  await expect.poll(() => bay.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  await page.getByTestId('refit-card-p1-1').tap();
  await expect(page.getByTestId('refit-reroll-p1')).toBeVisible();
  await page.getByTestId('refit-card-p1-0').tap();
  await expect(bay).toHaveCount(0);
  await expect(fire).toBeVisible();
});

test('cover screen debrief can be read and dismissed by touch', async ({ page }) => {
  await page.goto('/');
  await page.waitForFunction(() => Boolean(window.__FIRE_SHARKER__));
  await page.evaluate(async () => {
    const game = window.__FIRE_SHARKER__!;
    game.startDirectCombat({ weapon: 'wpn_seeker' });
    await game.forceSettleSector1ForTest({ fullDismantle: true });
  });
  await expect(page.getByTestId('debrief-outcome')).toHaveAttribute('data-outcome', 'victory');
  const report = page.locator('.fs-debrief');
  await expect.poll(() => report.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  await page.getByTestId('debrief-flight-deck').tap();
  await expect(page.getByTestId('flight-deck')).toBeVisible();
});
