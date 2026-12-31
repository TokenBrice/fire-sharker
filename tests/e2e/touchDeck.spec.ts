import { expect } from '@playwright/test';
import { strictTest as test } from './helpers';
import { WEAPON_PLANES, WEAPON_PLANE_ORDER } from '../../src/content/weaponPlanes';

test.use({ hasTouch: true, isMobile: true, deviceScaleFactor: 2, viewport: { width: 344, height: 720 } });

for (const [width, height] of [[344, 720], [390, 844], [430, 932], [780, 360], [840, 740]] as const) {
  test(`touch deck keeps six targets and a single flight tip at ${width}×${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.goto('/');
    const deck = page.getByTestId('flight-deck');
    const strip = page.getByTestId('touch-deck-strip');
    const detail = page.getByTestId('touch-deck-detail');
    const launch = page.getByTestId('launch-sortie');
    await expect(strip.getByRole('button')).toHaveCount(6);
    await page.evaluate(() => document.fonts.ready);
    const tips = new Set<string>();
    let stripTop: number | undefined;
    for (const id of WEAPON_PLANE_ORDER) {
      const button = strip.getByTestId(`weapon-${id}`);
      await button.tap();
      await expect(button).toHaveAttribute('aria-pressed', 'true');
      await expect(detail).toHaveAttribute('data-weapon', id);
      await expect(detail.getByTestId(`preview-${id}`)).toBeVisible();
      await expect(launch).toContainText(WEAPON_PLANES[id].callsign.toUpperCase());
      await expect(launch).toBeInViewport({ ratio: 1 });
      const tip = detail.getByTestId('touch-deck-tip');
      await expect(tip).toBeInViewport({ ratio: 1 });
      await expect(button).toHaveCSS('transform', 'none');
      const detailBox = await detail.boundingBox();
      const launchBox = await page.getByTestId('launch-zone').boundingBox();
      expect(detailBox!.y + detailBox!.height).toBeLessThanOrEqual(launchBox!.y + 1);
      tips.add(await tip.innerText());
      expect(await tip.evaluate(el => el.scrollHeight <= Math.ceil(parseFloat(getComputedStyle(el).lineHeight)))).toBe(true);
      const positions = await strip.getByRole('button').evaluateAll(buttons => buttons.map(button => {
        const { x, y, width, height } = button.getBoundingClientRect();
        const image = button.querySelector('img')!;
        return {
          y, fits: width >= 44 && height >= 44 && x >= 0 && x + width <= innerWidth && y >= 0 && y + height <= innerHeight,
          loaded: image.naturalWidth > 0 && image.clientHeight > 0,
          tappable: button.contains(document.elementFromPoint(x + width / 2, y + height / 2)),
        };
      }));
      stripTop ??= positions[0]!.y;
      expect(positions).toEqual(Array(6).fill({ y: stripTop, fits: true, loaded: true, tappable: true }));
      expect(await deck.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
    }
    expect(tips.size).toBe(6);
  });
}

test('touch setup explains locked modes and exposes earned Threat ranks and practice settings', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByTestId('threat-rank-info')).toContainText('CLEAR CORE S10');
  await expect(page.getByTestId('threat-rank-1')).toBeHidden();
  await page.getByTestId('sortie-type-boss_practice').tap();
  await expect(page.getByTestId('sortie-lock-reason')).toContainText('REACH ANY BOSS');
  await expect(page.getByTestId('launch-sortie')).toBeDisabled();
  await page.getByTestId('sortie-type-drop_in').tap();
  await page.getByTestId('dropin-act-2').tap();
  await expect(page.getByTestId('sortie-lock-reason')).toContainText('ACT II LOCKED');
  await page.getByTestId('dropin-act-1').tap();
  await expect(page.getByTestId('launch-sortie')).toBeEnabled();
  await page.getByTestId('sortie-type-campaign').tap();
  await page.evaluate(() => window.__FIRE_SHARKER__!.setProfileV4({
    clearedBossIds: ['boss_s10_crimson_sovereign'],
    reachedBossIds: ['boss_s10_crimson_sovereign'],
  }));
  await page.getByTestId('threat-rank-3').tap();
  await expect(page.getByTestId('threat-rank-info')).toContainText('REVENGE BULLETS');
  await page.getByTestId('sortie-type-boss_practice').tap();
  await page.getByTestId('practice-phase').tap();
  await page.getByTestId('weapon-wpn_beam').tap();
  await page.getByTestId('doctrine-kit-1').tap();
  await expect(page.getByTestId('plane-loadout-wpn_beam')).toContainText('PRISM SWEEPER');
  await expect(page.getByTestId('launch-sortie')).toBeEnabled();
  await page.getByTestId('arcade-pure-toggle').tap();
  await expect(page.getByTestId('doctrine-kits')).toBeHidden();
  await page.getByRole('button', { name: 'Play with a friend' }).tap();
  await expect(page.getByRole('button', { name: 'Create room' })).toBeVisible();
});
