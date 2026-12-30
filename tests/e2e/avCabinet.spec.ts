import { expect } from '@playwright/test';
import { strictTest as test } from './helpers';

test.describe('portrait cabinet', () => {
  test.use({ hasTouch: true, isMobile: true, deviceScaleFactor: 2 });

  for (const [width, height] of [[344, 720], [390, 844]] as const) {
    test(`attract and deck keep the formation together at ${width}×${height}`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await page.goto('/?attract=1');
      const curtain = page.getByTestId('v8-attract-screen');
      const group = curtain.locator('.fs-v8-layer-planes');
      const logo = page.getByTestId('v8-attract-logo');
      await expect(curtain.locator('.is-coast')).toHaveCSS('width', '1280px');
      const x = width / 2 - 448;
      for (const [time, dx, dy] of [[0, -2, -2], [6000, 3, 2]] as const) {
        await group.evaluate((el, time) => {
          const bob = el.getAnimations()[0]!;
          bob.pause();
          bob.currentTime = time;
        }, time);
        const rect = { x: x + dx, y: 125 + dy, width: 640, height: 220 };
        await expect.poll(() => group.boundingBox()).toEqual(rect);
        const layers = group.locator('img');
        await expect(layers).toHaveCount(4);
        for (const layer of await layers.all()) expect(await layer.boundingBox()).toEqual(rect);
        const mark = (await logo.boundingBox())!;
        expect(mark.y + mark.height).toBeLessThan(rect.y);
      }
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await expect(group).toHaveCSS('animation-name', 'none');
      expect(await group.boundingBox()).toMatchObject({ x, y: 125 });
      await expect(group.locator('.is-f0')).toHaveCSS('opacity', '1');

      if (width === 390) {
        const session = await page.context().newCDPSession(page);
        await session.send('Emulation.setSafeAreaInsetsOverride', { insets: { top: 47, bottom: 34 } });
        const mark = (await logo.boundingBox())!;
        expect(mark.y).toBeGreaterThanOrEqual(47);
        expect((await group.boundingBox())!.y).toBeGreaterThan(mark.y + mark.height);
        const footer = (await curtain.locator('.fs-v8-attract-bottom').boundingBox())!;
        expect(footer.y + footer.height).toBeLessThanOrEqual(height - 34);
      }
      await curtain.tap();
      const deck = page.getByTestId('flight-deck');
      await expect(deck).toBeVisible();
      await page.evaluate(() => document.fonts.ready);
      const planes = (await deck.locator('.fs-v8-layer-planes').boundingBox())!;
      expect(planes).toMatchObject({ x, width: 640, height: 220 });
      // The red leader's lower wing ends at source row 126, plus 2px of bob.
      expect(planes.y + 128).toBeLessThan((await deck.locator('.fs-fd-strip').boundingBox())!.y);
      await expect(page.getByTestId('launch-sortie')).toBeInViewport({ ratio: 1 });
    });
  }
});

for (const [width, sectorId] of [[344, 'sec_5_frostbound_perimeter'], [1280, 'classic_s3']] as const) {
  test.describe(`settled armor over ${sectorId}`, () => {
    test.use({ hasTouch: width === 344, isMobile: width === 344, viewport: { width, height: 720 } });
    test('keeps the bar in the playfield and compact labels at 4.5:1', async ({ page }) => {
      await page.goto('/');
      await page.waitForFunction(() => !!window.__FIRE_SHARKER__);
      await page.evaluate(sectorId => window.__FIRE_SHARKER__!.startDirectCombat({
        weapon: 'wpn_flamer', seed: 7, sectorId, segmentIndex: sectorId === 'classic_s3' ? 1 : 7,
      }), sectorId);
      const bar = page.getByTestId('boss-bar');
      await expect(bar).toHaveAttribute('data-boss-settled', 'true', { timeout: 25_000 });
      await page.evaluate(() => {
        const world = window.__FIRE_SHARKER__!.getWorld()!;
        world.players[0].modules = ['sys_active_hijack'];
        const turret = world.pools.enemies.find(e => e.active && e.bossPartId?.endsWith('_fl'))!;
        turret.hpSub = 0;
      });
      await expect(bar.locator('.fs-hardpoint.is-down').first()).toBeVisible();
      const active = width === 344 ? page.getByRole('button', { name: 'Tether' }) : page.getByTestId('hud-active-p1');
      await expect(active.locator('img')).toHaveJSProperty('naturalWidth', 16);
      await expect(bar).toHaveAttribute('data-boss-settled', 'true');
      const field = (await page.getByTestId('playfield-mount').boundingBox())!;
      const bounds = (await bar.boundingBox())!;
      expect(bounds.height).toBeLessThanOrEqual(48);
      expect(Math.abs(bounds.y - field.y)).toBeLessThanOrEqual(1);
      expect(await bar.evaluate(el => el.scrollWidth)).toBeLessThanOrEqual(Math.ceil(field.width));
      await expect(bar.locator('.fs-boss-row').last()).toHaveCSS('opacity', '1');
      const labels = await bar.locator('.fs-hardpoint, .fs-badge').evaluateAll(elements => {
        // Bound translucent dark chips against a white flash behind the boss.
        function luminance(rgb: string) {
          const [r, g, b, a = 1] = rgb.match(/[\d.]+/g)!.map(Number);
          const linear = (value: number) => {
            const c = value / 255 * a + (1 - a);
            return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
          };
          return 0.2126 * linear(r!) + 0.7152 * linear(g!) + 0.0722 * linear(b!);
        }
        return elements.map(el => {
          const style = getComputedStyle(el);
          const fg = luminance(style.color), bg = luminance(style.backgroundColor);
          return { name: el.textContent, contrast: (Math.max(fg, bg) + 0.05) / (Math.min(fg, bg) + 0.05) };
        });
      });
      for (const label of labels) expect(label.contrast, label.name ?? '').toBeGreaterThanOrEqual(4.5);
    });
  });
}
