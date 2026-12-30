import { expect, type Locator, type Page } from '@playwright/test';
import { strictTest as test } from './helpers';
import { INPUT_BIT as BIT, SYS_FLAG, SYSTEM_MODULE_PARAMS } from '../../src/sim/constants';
import { MAX_TRAVEL_TICKS } from '../../src/ui/hud/touchStickMath';

test.use({ hasTouch: true, isMobile: true, deviceScaleFactor: 2, viewport: { width: 344, height: 720 } });

async function launch(page: Page, query = '', weapon: 'wpn_flamer' | 'wpn_seeker' = 'wpn_flamer') {
  await page.goto('/' + query);
  await page.waitForFunction(() => Boolean(window.__FIRE_SHARKER__));
  await page.evaluate(weapon => window.__FIRE_SHARKER__!.startDirectCombat({ weapon, seed: 7 }), weapon);
  const pad = page.getByTestId('touch-stick-zone');
  await expect(pad).toBeVisible();
  await page.waitForFunction(() => {
    const world = window.__FIRE_SHARKER__!.getWorld();
    return world && world.tick > 0 && world.timeline.takeoffTicksRemaining === 0;
  });
  return pad;
}

async function box(locator: Locator) {
  const bounds = await locator.boundingBox();
  if (!bounds) throw new Error('Missing target ' + locator);
  return bounds;
}

function button(page: Page, name: string) {
  return page.getByRole('button', { name, exact: true });
}

async function mask(page: Page, bits: number) {
  await page.waitForFunction(expected => window.__FIRE_SHARKER__!.getWorld()?.players[0].prevInputMask === expected, bits);
}

async function afterTicks(page: Page, count: number) {
  const tick = await page.evaluate(() => window.__FIRE_SHARKER__!.getWorld()!.tick);
  await page.waitForFunction(end => window.__FIRE_SHARKER__!.getWorld()!.tick >= end, tick + count);
}

test('default edge steering stays cardinal through capture, cancel, blur and rotation', async ({ page }) => {
  const pad = await launch(page);
  await expect(pad).toHaveAttribute('data-steering', 'stick');
  const area = await box(pad);
  const session = await page.context().newCDPSession(page);
  const point = { id: 1, x: area.x + 40, y: area.y + 8 };
  for (const reset of ['cancel', 'blur', 'rotate']) {
    await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] });
    await session.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ ...point, x: point.x + area.width }] });
    await mask(page, BIT.RIGHT);
    await expect(pad.locator('.fs-touch-stick')).toHaveAttribute('data-sector', '0');
    if (reset === 'blur') {
      await page.evaluate(() => window.dispatchEvent(new Event('blur')));
      await expect(pad).toHaveCount(0);
      await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await page.getByTestId('pause-resume').tap();
    }
    if (reset === 'rotate') await page.setViewportSize({ width: 780, height: 360 });
    if (reset === 'cancel') await session.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] });
    await expect(pad.locator('.fs-touch-stick')).toHaveAttribute('data-active', 'false');
    await mask(page, 0);
    if (reset === 'rotate') await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  }
});

test('relative drags settle under a stationary thumb, respect Focus and discard travel on lift', async ({ page }) => {
  const pad = await launch(page, '?touch=relative');
  await expect(pad).toHaveAttribute('data-steering', 'relative');
  const area = await box(pad);
  const session = await page.context().newCDPSession(page);
  const point = { id: 1, x: area.x + 24, y: area.y + 40 };
  const position = () => page.evaluate(() => window.__FIRE_SHARKER__!.getWorld()!.players[0].x);
  const speeds = await page.evaluate(() => window.__FIRE_SHARKER__!.getWorld()!.players[0].combatStats);
  for (const focused of [false, true]) {
    if (focused) await button(page, 'Focus').tap();
    const x = await position();
    await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] });
    await session.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ ...point, x: point.x + 80 }] });
    await afterTicks(page, MAX_TRAVEL_TICKS + 4);
    await mask(page, focused ? BIT.FOCUS : 0);
    expect(await position() - x).toBe(MAX_TRAVEL_TICKS * (focused ? speeds.focusSpeedFx : speeds.moveSpeedFx));

    await session.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [point] });
    await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    const lifted = await position();
    await afterTicks(page, MAX_TRAVEL_TICKS + 2);
    expect(await position()).toBe(lifted);
    await mask(page, focused ? BIT.FOCUS : 0);
  }
});

test('Bomb and Focus keep their slots and all four controls fit phones and foldables', async ({ page }) => {
  await launch(page);
  const controls = page.getByRole('group', { name: 'Flight controls' });
  for (const [width, height] of [[344, 720], [390, 844], [430, 932], [780, 360], [840, 740], [740, 720]] as const) {
    await page.setViewportSize({ width, height });
    let anchors;
    for (const [active, manual] of [[false, false], [true, false], [true, true], [false, true]] as const) {
      await page.evaluate(({ active, manual }) => {
        const p = window.__FIRE_SHARKER__!.getWorld()!.players[0];
        p.modules = active ? ['sys_active_hijack'] : [];
        p.autofireEnabled = !manual;
        p.iFrames = 1800;
      }, { active, manual });
      await expect(button(page, 'Tether')).toHaveCount(Number(active));
      await expect(button(page, 'Fire')).toHaveCount(Number(manual));
      const targets = [await box(button(page, 'Bomb')), await box(button(page, 'Focus'))];
      anchors ??= targets;
      expect(targets).toEqual(anchors);
      const failures = await controls.locator('button').evaluateAll(buttons => buttons.flatMap(button => {
        const r = button.getBoundingClientRect();
        const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
        const clipped = Array.from(button.children).some(span => {
          const text = span.getBoundingClientRect();
          return text.left < r.left || text.right > r.right || text.top < r.top || text.bottom > r.bottom;
        });
        return r.width < 44 || r.height < 44 || r.right > innerWidth || r.bottom > innerHeight ||
          r.left < 0 || r.top < 0 || !button.contains(hit) || clipped ? [button.textContent] : [];
      }));
      expect(failures, `${width}×${height}`).toEqual([]);
    }
  }
});

test('click-only actions report stock and cooldown, pointer activations do not double fire', async ({ page }) => {
  await launch(page);
  const bomb = button(page, 'Bomb');
  const focus = button(page, 'Focus');
  await expect(bomb).toHaveAccessibleDescription(/2 of 3/);
  await focus.evaluate((el: HTMLButtonElement) => el.click());
  await mask(page, BIT.FOCUS);
  await focus.tap();
  await expect(focus).toHaveAttribute('aria-pressed', 'false');
  await bomb.tap();
  await expect(bomb).toHaveAccessibleDescription(/1 of 3/);
  await afterTicks(page, 10);
  await bomb.evaluate((el: HTMLButtonElement) => el.click());
  await expect(bomb).toBeDisabled();
  await expect(bomb).toHaveAccessibleDescription(/0 of 3/);
  await page.evaluate(flag => {
    const p = window.__FIRE_SHARKER__!.getWorld()!.players[0];
    p.modules = ['sys_active_echo'];
    p.combatStats.systemFlags |= flag;
  }, SYS_FLAG.PHANTOM_ECHO);
  const echo = button(page, 'Echo');
  await expect(echo).toHaveAccessibleDescription('Ready.');
  await echo.evaluate((el: HTMLButtonElement) => el.click());
  await expect(echo).toHaveAccessibleDescription(/Cooldown/);
  await expect(echo).toBeDisabled();
  await mask(page, 0);
});

test('Wasp leaves the bomb slot inert while steering, manual Fire and tap-once Stasis work together', async ({ page }) => {
  const pad = await launch(page, '', 'wpn_seeker');
  await page.evaluate(({ flag, maxGauge }) => {
    const p = window.__FIRE_SHARKER__!.getWorld()!.players[0];
    p.autofireEnabled = false;
    p.modules = ['sys_active_stasis'];
    p.combatStats.systemFlags |= flag;
    p.stasisGauge = maxGauge;
  }, { flag: SYS_FLAG.STASIS_FIELD, maxGauge: SYSTEM_MODULE_PARAMS.stasisGaugeMax });
  await expect(button(page, 'Bomb')).toHaveCount(0);
  const stasis = button(page, 'Stasis');
  await expect(stasis).toHaveAccessibleDescription(/100% charge.*Ready\. Tap to use\./);
  const focus = await box(button(page, 'Focus'));
  const fire = await box(button(page, 'Fire'));
  const active = await box(stasis);
  const area = await box(pad);
  // The missing bomb slot stays clear (lower-right in Slim).
  await page.touchscreen.tap(active.x + active.width / 2, active.y + focus.y - fire.y + active.height / 2);
  await mask(page, 0);
  const session = await page.context().newCDPSession(page);
  const point = { id: 1, x: area.x + 20, y: area.y + 60 };
  const fingers = [point];
  await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: fingers });
  point.x += 54;
  await session.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: fingers });
  for (const r of [fire, active]) {
    fingers.push({ id: fingers.length + 1, x: r.x + r.width / 2, y: r.y + r.height / 2 });
    await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: fingers });
  }
  await mask(page, BIT.RIGHT | BIT.FIRE | BIT.ACTIVE);
  await expect(stasis).toHaveAccessibleDescription(/Field active/);
  await session.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] });
  await mask(page, 0);
  await afterTicks(page, 5);
  await expect(stasis).toHaveAccessibleDescription(/Field active/);
  expect(await page.evaluate(() => window.__FIRE_SHARKER__!.getWorld()!.players[0].stasisActive)).toBe(true);
});
