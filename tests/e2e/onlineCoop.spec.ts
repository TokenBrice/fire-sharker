import { expect, test, type Page } from '@playwright/test';

async function installStageShortcut(page: Page, firstClear: number) {
  // Shorten flying time identically on both devices. Real sector handoffs, refits,
  // asset loads, network ticks, settlement and debrief still run through production code.
  await page.evaluate((first) => {
    const world = window.__FIRE_SHARKER__!.getWorld()!;
    let tick = world.tick;
    Object.defineProperty(world, 'tick', {
      configurable: true,
      get: () => tick,
      set: (next: number) => {
        tick = next;
        if (next >= first && (next - first) % 30 === 0) {
          world.timeline.sectorClearGraceTicks = 1;
          world.boss.defeated = true;
        }
      },
    });
  }, firstClear);
}

for (const campaign of ['core', 'classic'] as const) {
  test('two devices fly the ' + campaign + ' campaign through debrief', async ({ browser, baseURL }) => {
    test.setTimeout(180000);
    const options = { baseURL: baseURL!, hasTouch: true, isMobile: true, viewport: { width: 360, height: 720 } };
    const hostContext = await browser.newContext(options);
    const guestContext = await browser.newContext(options);
    hostContext.setDefaultTimeout(15000);
    guestContext.setDefaultTimeout(15000);
    try {
      const host = await hostContext.newPage();
      const guest = await guestContext.newPage();
      await guest.addInitScript(
        (delay) => {
          const NativeSocket = WebSocket;
          window.WebSocket = class extends NativeSocket {
            override send(data: Parameters<WebSocket['send']>[0]) {
              if (!delay) return super.send(data);
              setTimeout(() => {
                if (this.readyState === WebSocket.OPEN) super.send(data);
              }, delay);
            }
            constructor(url: string | URL, protocols?: string | string[]) {
              super(url, protocols);
              if (String(url).endsWith('/coop'))
                window.addEventListener('drop-test-room', () => this.close(), { once: true });
            }
          };
        },
        campaign === 'classic' ? 55 : 0,
      );
      const pages = [host, guest];
      for (const page of pages)
        page.on('pageerror', (error) => {
          throw error;
        });
      await host.goto('/?attract=0');
      await host.getByRole('button', { name: 'Play with a friend' }).tap();
      await host.getByRole('combobox', { name: /Campaign/ }).selectOption(campaign);
      await host.getByRole('button', { name: 'Create room' }).tap();
      const invite = await host.getByLabel('Invite link').inputValue();
      await guest.goto(invite);
      await guest.getByRole('button', { name: 'Join room' }).tap();
      await guest.getByLabel('Pilot 2 aircraft').selectOption('wpn_beam');
      await Promise.all(pages.map((p) => p.getByRole('button', { name: 'Ready to fly' }).tap()));
      await Promise.all(
        pages.map((p) => p.waitForFunction(() => (window.__FIRE_SHARKER__?.getWorld()?.tick ?? 0) > 10)),
      );
      await guest.getByRole('button', { name: 'Focus', exact: true }).tap();
      await host.waitForFunction(() => !!window.__FIRE_SHARKER__?.getHud().pilots[1].focusHeld);
      await host.evaluate(() => window.dispatchEvent(new Event('blur')));
      await expect(guest.getByRole('dialog', { name: 'Room paused' })).toBeVisible();
      await host.getByRole('button', { name: 'Resume flight' }).tap();
      await expect(guest.getByRole('dialog', { name: 'Room paused' })).toHaveCount(0);
      await guest.evaluate(() => window.dispatchEvent(new Event('drop-test-room')));
      await expect(host.getByRole('dialog', { name: 'Room paused' })).toBeVisible();
      await guest.getByRole('button', { name: 'Resume flight' }).tap();
      await expect(host.getByRole('dialog', { name: 'Room paused' })).toHaveCount(0);
      const next =
        Math.max(
          ...(await Promise.all(pages.map((p) => p.evaluate(() => window.__FIRE_SHARKER__!.getWorld()!.tick)))),
        ) + 90;
      await Promise.all(pages.map((p) => installStageShortcut(p, next)));
      const stages = campaign === 'core' ? 6 : 10;
      for (let stage = 1; stage < stages; stage++) {
        await Promise.all(
          pages.map(async (p, pilot) => {
            const pane = p.getByTestId('refit-pane-p' + (pilot + 1));
            await p.waitForFunction((stage) => {
              const w = window.__FIRE_SHARKER__?.getWorld();
              return w?.phase === 'RefitOffer' && w.timeline.sectorIndex === stage;
            }, stage);
            await expect(pane).toBeVisible();
            await expect(p.getByTestId('refit-pane-p' + (2 - pilot))).toHaveCount(0);
            while (await pane.locator('.fs-rb-card').count()) {
              const card = pane.locator('.fs-rb-card').first();
              const label = await card.innerText();
              await card.tap();
              await expect.poll(() => card.allInnerTexts()).not.toEqual([label]);
              if (!(await pane.count())) break;
            }
          }),
        );
      }
      await Promise.all(pages.map((p) => expect(p.getByTestId('debrief-flight-deck')).toBeVisible()));
      const results = await Promise.all(
        pages.map((p) =>
          p.evaluate(() => {
            const d = window.__FIRE_SHARKER__!.getHud().debrief!;
            return [d.outcome, d.tick, d.finalStateHash, d.sectorIndex];
          }),
        ),
      );
      expect(results[0]).toEqual(results[1]);
      expect(results[0]![0]).toBe('victory');
      expect(results[0]![3]).toBe(stages - 1);
      await host.getByTestId('debrief-flight-deck').tap();
      await expect(host.getByTestId('flight-deck')).toBeVisible();
      await expect(guest.getByTestId('debrief-flight-deck')).toBeVisible();
    } finally {
      await Promise.all([hostContext.close(), guestContext.close()]);
    }
  });
}
