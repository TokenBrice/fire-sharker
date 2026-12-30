import { test, expect, type Page } from '@playwright/test';
import { decodeReplayJson } from '../../src/sim/replay';
import { generateGoldenReplayJson, GOLDEN_REPLAY_SEED } from '../sim/bots/sector1Bots';

function attachStrictCollectors(page: Page) {
  const pageErrors: string[] = [];
  const consoleErrors: string[] = [];
  const failedRequests: string[] = [];
  const httpErrors: string[] = [];
  page.on('pageerror', (err) => pageErrors.push(err.message));
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });
  page.on('requestfailed', (req) => {
    failedRequests.push(`${req.method()} ${req.url()} (${req.failure()?.errorText ?? 'failed'})`);
  });
  page.on('response', (res) => {
    if (res.status() >= 400) httpErrors.push(`${res.status()} ${res.url()}`);
  });
  return {
    assertClean(): void {
      expect(pageErrors, 'zero uncaught pageerror exceptions').toEqual([]);
      expect(consoleErrors, 'zero console.error logs').toEqual([]);
      expect(failedRequests, 'zero requestfailed network errors').toEqual([]);
      expect(httpErrors, 'zero HTTP >= 400 responses').toEqual([]);
    },
  };
}

test.describe('v0.1a Cross-Engine Determinism, Latency & Combat Gates', () => {
  test('v0.1a-G1: browser replay matches Node golden finalStateHash bit-identically', async ({ page }) => {
    const GOLDEN_JSON = generateGoldenReplayJson(GOLDEN_REPLAY_SEED);
    const GOLDEN_REPLAY = decodeReplayJson(GOLDEN_JSON);
    const collectors = attachStrictCollectors(page);

    await page.goto('/');
    await page.waitForFunction(() => Boolean(window.__FIRE_SHARKER__));

    const report = await page.evaluate((json) => {
      return window.__FIRE_SHARKER__!.runReplayJson(json);
    }, GOLDEN_JSON);

    collectors.assertClean();
    expect(GOLDEN_REPLAY.formatVersion).toBe(4);
    expect(report.ok).toBe(true);
    expect(report.mismatchTick).toBe(-1);
    expect(report.finalStateHash).toBe(GOLDEN_REPLAY.finalStateHash);
    expect(report.actualHash).toBe(GOLDEN_REPLAY.finalStateHash);
    expect(report.tick).toBeGreaterThan(1000);
  });

  test('v0.1a-G3 & G5: live combat smoke, latency probe <= 2 frames p95, and peak-boss capture', async ({
    page,
    browserName,
  }) => {
    // Full WebGL canvas + latency probe verified on Chromium (Firefox/WebKit run G1 determinism above).
    test.skip(browserName !== 'chromium', 'WebGL canvas & software latency probe verified on Chromium');

    const collectors = attachStrictCollectors(page);

    await page.goto('/?latencyProbe=1&latencyMarker=1');
    await page.waitForFunction(() => Boolean(window.__FIRE_SHARKER__));

    // Launch Solo combat straight from the Flight Deck plane card (picking Spread IS picking its plane).
    await page.getByTestId('weapon-wpn_spread').click();
    await page.waitForSelector('[data-testid="playfield-mount"] canvas', { timeout: 10_000 });
    // Wait until async prepareSector() + initial SwiftShader WebGL pipeline warm-up frames settle.
    await page.waitForFunction(
      () => (window.__FIRE_SHARKER__?.getHud().tick ?? 0) >= 30,
      undefined,
      { timeout: 10_000 },
    );

    // Drive 60 real keyboard inputs across ~3.3s of live combat so p95 is a true 95th percentile
    // (avoiding single-OS-preemption p95 aliasing under 5 parallel SwiftShader workers).
    for (let i = 0; i < 60; i++) {
      const key = i % 2 === 0 ? 'ArrowLeft' : 'ArrowRight';
      await page.keyboard.down(key);
      await page.keyboard.down('KeyZ');
      await page.waitForTimeout(35);
      await page.keyboard.up(key);
      await page.keyboard.up('KeyZ');
      await page.waitForTimeout(20);
    }

    const stats = await page.evaluate(() => {
      const dbg = window.__FIRE_SHARKER__!;
      const snap = dbg.getHud();
      const canvas = document.querySelector<HTMLCanvasElement>('[data-testid="playfield-mount"] canvas');
      return {
        screen: snap.screen,
        tick: snap.tick,
        latency: dbg.getLatencyStats(),
        canvasW: canvas?.width ?? 0,
        canvasH: canvas?.height ?? 0,
      };
    });

    collectors.assertClean();
    expect(stats.screen).toBe('combat');
    expect(stats.tick).toBeGreaterThan(20);
    expect(stats.canvasW).toBeGreaterThanOrEqual(270);
    expect(stats.canvasH).toBeGreaterThanOrEqual(360);
    expect(stats.latency.enabled).toBe(true);
    expect(stats.latency.sampleCount).toBeGreaterThanOrEqual(30);
    expect(stats.latency.p95Frames).toBeLessThanOrEqual(2.0);
    // O17-4 report-only next-RAF presentation latency metric beside the unchanged D-066 gate.
    const nextRaf = stats.latency as typeof stats.latency & {
      nextRafP95Ms?: number;
      nextRafP95Frames?: number;
      nextRafSampleCount?: number;
    };
    expect(nextRaf.nextRafSampleCount ?? 0).toBeGreaterThanOrEqual(15);
    expect(Number.isFinite(nextRaf.nextRafP95Ms)).toBe(true);
    expect(Number.isFinite(nextRaf.nextRafP95Frames)).toBe(true);
    test.info().annotations.push({
      type: 'latency-next-raf-report',
      description: `p95Frames=${stats.latency.p95Frames.toFixed(2)} nextRafP95Ms=${(nextRaf.nextRafP95Ms ?? 0).toFixed(2)} nextRafP95Frames=${(nextRaf.nextRafP95Frames ?? 0).toFixed(2)} samples=${nextRaf.nextRafSampleCount ?? 0}`,
    });

    // Capture a live Sector 1 combat screenshot. `data-scale` is screen px per LOGICAL 270×360 px:
    // the default 'auto' policy gives an 800 px-tall window exactly 2× (540×720, 80 px spare).
    await page.screenshot({ path: 'test-results/v01a-solo-combat.png' });
    const scaleAttr = await page.getByTestId('playfield-mount').getAttribute('data-scale');
    expect(Number(scaleAttr)).toBe(2);

    // Peak-boss chaos capture: jump into Boss Colossus Phase 1 with live turrets & magenta curtains!
    const bossStats = await page.evaluate(() => {
      const dbg = window.__FIRE_SHARKER__!;
      dbg.startDirectCombat({ mode: 'solo', weapon: 'wpn_spread', startWeaponLevel: 2, seed: 20260303 });
      const world = dbg.getWorld()!;
      // Fast-forward timeline directly into the boss segment so Colossus enters & fires curtains.
      world.timeline.segmentIndex = 7;
      world.timeline.segmentTick = 0;
      world.timeline.segmentKind = 'boss';
      world.timeline.isBossSegment = true;
      return { started: true };
    });
    expect(bossStats.started).toBe(true);

    // Let Colossus finish entry (120t) + fire curtains & turret bursts (~300t real steps -> ~5s, or step cleanly).
    await page.waitForFunction(
      () => {
        const w = window.__FIRE_SHARKER__?.getWorld();
        if (!w || !w.boss.active) return false;
        const liveBullets = w.pools.enemyBullets.filter((b) => b.active).length;
        return w.boss.entryRemainingTicks === 0 && liveBullets >= 5;
      },
      undefined,
      { timeout: 15_000 },
    );

    const bossSnapshot = await page.evaluate(() => {
      const dbg = window.__FIRE_SHARKER__!;
      const snap = dbg.getHud();
      const w = dbg.getWorld()!;
      return {
        bossActive: snap.boss.active,
        aliveHardpoints: snap.boss.aliveHardpoints,
        liveBullets: w.pools.enemyBullets.filter((b) => b.active).length,
      };
    });
    expect(bossSnapshot.bossActive).toBe(true);
    // S1 Colossus fields 2 active front plows in Phase 1 (2 rear tender turrets are staged to Phase 2).
    expect(bossSnapshot.aliveHardpoints).toBe(2);
    expect(bossSnapshot.liveBullets).toBeGreaterThanOrEqual(5);
    await page.screenshot({ path: 'test-results/v01a-peak-boss.png' });
    collectors.assertClean();
  });
});
