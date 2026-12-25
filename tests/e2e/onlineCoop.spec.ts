import { expect, test, type Page } from '@playwright/test';
import { CLASSIC_REFIT_SCHEDULE, CORE_REFIT_SCHEDULE } from '../../src/content/draftSchedule';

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

test('a gamepad can select the campaign, create a room, and return to the Flight Deck', async ({ page }) => {
  await page.addInitScript(() => {
    const buttons = Array.from({ length: 17 }, () => ({ pressed: false, touched: false, value: 0 }));
    const pad = { id: 'Virtual Pad', mapping: 'standard', index: 0, connected: true, axes: [0, 0, 0, 0], buttons };
    Object.defineProperty(navigator, 'getGamepads', { value: () => [pad, null, null, null] });
  });
  const press = (button: number) => page.evaluate(async (index) => {
    const key = navigator.getGamepads()[0]!.buttons[index]! as { pressed: boolean };
    const frame = () => new Promise(requestAnimationFrame);
    await frame();
    key.pressed = true;
    await frame();
    key.pressed = false;
    await frame();
  }, button);
  await page.goto('/?attract=0');
  await page.getByRole('button', { name: 'Play with a friend' }).click();
  await expect(page.getByRole('button', { name: 'Create room' })).toBeFocused();
  await press(12); // Up
  await expect(page.getByLabel('Campaign')).toBeFocused();
  await press(15); // Right
  await expect(page.getByLabel('Campaign')).toHaveValue('classic');
  await press(13); // Down
  await press(0); // A
  await expect(page.getByRole('button', { name: 'Ready to fly' })).toBeFocused();
  await press(1); // B
  await expect(page.getByTestId('flight-deck')).toBeVisible();
});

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
              if (new URL(String(url), window.location.href).pathname === '/coop')
                window.addEventListener('drop-test-room', () => this.close(), { once: true });
            }
          };
        },
        campaign === 'classic' ? 55 : 0,
      );
      const pages = [host, guest];
      const pageErrors: string[] = [];
      for (const page of pages) {
        page.on('pageerror', (error) => {
          pageErrors.push(error.message);
        });
      }
      await host.goto('/?attract=0');
      await host.getByRole('button', { name: 'Play with a friend' }).tap();
      await host.getByRole('combobox', { name: /Campaign/ }).selectOption(campaign);
      await host.getByRole('button', { name: 'Create room' }).tap();
      if (campaign === 'core') {
        await host.getByLabel('Pilot 1 aircraft').selectOption('wpn_chakram');
      }
      const invite = await host.getByLabel('Invite link').inputValue();
      await guest.goto(invite);
      await expect(guest.getByRole('button', { name: 'Join room' })).toBeFocused();
      await guest.keyboard.press('Enter');
      await guest.getByLabel('Pilot 2 aircraft').selectOption(campaign === 'core' ? 'wpn_spread' : 'wpn_beam');
      const ready = { name: 'Ready to fly' };
      await host.getByRole('button', ready).tap();
      await expect(guest.getByText('Wingmate ready.')).toBeVisible();
      // The second activation precedes even a localhost round trip.
      const disabled = await guest.getByRole('button', ready).evaluate((button: HTMLButtonElement) => {
        button.click();
        button.click();
        return button.disabled;
      });
      expect(disabled).toBe(true);
      await Promise.all(
        pages.map((p) => p.waitForFunction(() => (window.__FIRE_SHARKER__?.getWorld()?.tick ?? 0) > 10)),
      );
      if (campaign === 'core') {
        const weapons = await host.evaluate(() => {
          const w = window.__FIRE_SHARKER__!.getWorld()!;
          return [w.players[0].weaponId, w.players[1].weaponId];
        });
        expect(weapons).toEqual(['wpn_chakram', 'wpn_spread']);
      }
      await guest.getByRole('button', { name: 'Focus', exact: true }).tap();
      await host.waitForFunction(() => !!window.__FIRE_SHARKER__?.getHud().pilots[1].focusHeld);
      await host.evaluate(() => window.dispatchEvent(new Event('blur')));
      await expect(guest.getByRole('dialog', { name: 'Room paused' })).toBeVisible();
      await host.getByRole('button', { name: 'Resume flight' }).tap();
      await expect(guest.getByRole('dialog', { name: 'Room paused' })).toHaveCount(0);
      await guest.evaluate(() => window.dispatchEvent(new Event('drop-test-room')));
      await expect(host.getByRole('dialog', { name: 'Room paused' })).toBeVisible();
      await expect(host.getByText(/RTT ~\d+ ms · Reconnect window \d+s/)).toBeVisible();
      await guest.getByRole('button', { name: 'Resume flight' }).tap();
      await expect(host.getByRole('dialog', { name: 'Room paused' })).toHaveCount(0);
      const next =
        Math.max(
          ...(await Promise.all(pages.map((p) => p.evaluate(() => window.__FIRE_SHARKER__!.getWorld()!.tick)))),
        ) + 90;
      await Promise.all(pages.map((p) => installStageShortcut(p, next)));
      const schedule = campaign === 'core' ? CORE_REFIT_SCHEDULE : CLASSIC_REFIT_SCHEDULE;
      const bays = schedule.filter((entry) => entry.postBossSlots.length > 0);
      expect(bays).toHaveLength(campaign === 'core' ? 8 : 9);
      for (const { sectorIndex, postBossSlots } of bays) {
        // The timeline has advanced to the next sector when a post-boss bay opens.
        const stage = sectorIndex + 1;
        if (campaign === 'core' && stage === 5) expect(postBossSlots).toEqual(['overhaul', 'overhaul']);
        await Promise.all(
          pages.map(async (p, pilot) => {
            const pane = p.getByTestId('refit-pane-p' + (pilot + 1));
            await p.waitForFunction((stage) => {
              const w = window.__FIRE_SHARKER__?.getWorld();
              return w?.phase === 'RefitOffer' && w.timeline.sectorIndex === stage;
            }, stage);
            await expect(pane).toBeVisible();
            await expect(p.getByTestId('refit-pane-p' + (2 - pilot))).toHaveCount(0);
            const queue = await p.evaluate(
              (pilot) => window.__FIRE_SHARKER__!.getWorld()!.refitOffer.pilots[pilot]!.slotQueue,
              pilot,
            );
            expect(queue).toEqual(postBossSlots);
            for (let pick = 0; pick < postBossSlots.length; pick++) {
              await pane.locator('.fs-rb-card').first().tap();
              await p.waitForFunction(({ pilot, pick }) => {
                const offer = window.__FIRE_SHARKER__!.getWorld()!.refitOffer;
                return !offer.active || offer.pilots[pilot]!.slotIndex > pick;
              }, { pilot, pick });
            }
          }),
        );
      }
      if (campaign === 'core') {
        // S9 goes straight to S10. An unexpected ninth modal must fail here.
        for (const p of pages) {
          await p.waitForFunction(() => window.__FIRE_SHARKER__?.getWorld()?.timeline.sectorIndex === 9);
          expect(await p.evaluate(() => window.__FIRE_SHARKER__!.getWorld()!.refitOffer.active)).toBe(false);
        }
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
      expect(results[0]![2]).toEqual(expect.any(Number));
      expect(results[0]![3]).toBe(schedule.length - 1);
      await host.getByTestId('debrief-flight-deck').tap();
      await expect(host.getByTestId('flight-deck')).toBeVisible();
      await expect(guest.getByTestId('debrief-flight-deck')).toBeVisible();
      expect(pageErrors, 'zero uncaught pageerror exceptions').toEqual([]);
    } finally {
      await Promise.all([hostContext.close(), guestContext.close()]);
    }
  });
}
