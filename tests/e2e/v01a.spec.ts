import { test, expect } from '@playwright/test';
import { decodeReplayJson } from '../../src/sim/replay';
import { generateGoldenReplayJson, GOLDEN_REPLAY_SEED } from '../sim/bots/sector1Bots';

const GOLDEN_JSON = generateGoldenReplayJson(GOLDEN_REPLAY_SEED);
const GOLDEN_REPLAY = decodeReplayJson(GOLDEN_JSON);

test.describe('v0.1a Cross-Engine Determinism, Latency & Combat Gates', () => {
  test('v0.1a-G1: browser replay matches Node golden finalStateHash bit-identically', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(err.message));

    await page.goto('/');
    await page.waitForFunction(() => Boolean(window.__fireSharkerDebug));

    const report = await page.evaluate((json) => {
      return window.__fireSharkerDebug!.runReplayJson(json);
    }, GOLDEN_JSON);

    expect(errors).toEqual([]);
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

    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(err.message));

    await page.goto('/?latencyProbe=1&latencyMarker=1');
    await page.waitForFunction(() => Boolean(window.__fireSharkerDebug));

    // Launch Solo combat from Title screen using Spread.
    await page.getByTestId('weapon-wpn_spread').click();
    await page.waitForSelector('canvas', { timeout: 10_000 });

    // Drive real keyboard inputs across multiple frames to feed the latency probe.
    for (let i = 0; i < 12; i++) {
      const key = i % 2 === 0 ? 'ArrowLeft' : 'ArrowRight';
      await page.keyboard.down(key);
      await page.keyboard.down('KeyZ');
      await page.waitForTimeout(35);
      await page.keyboard.up(key);
      await page.keyboard.up('KeyZ');
      await page.waitForTimeout(20);
    }

    const stats = await page.evaluate(() => {
      const dbg = window.__fireSharkerDebug!;
      const snap = dbg.getSnapshot();
      const canvas = document.querySelector('canvas');
      return {
        screen: snap.screen,
        tick: snap.tick,
        latency: dbg.getLatencyStats(),
        canvasW: canvas?.width ?? 0,
        canvasH: canvas?.height ?? 0,
      };
    });

    expect(errors).toEqual([]);
    expect(stats.screen).toBe('combat');
    expect(stats.tick).toBeGreaterThan(20);
    expect(stats.canvasW).toBeGreaterThanOrEqual(270);
    expect(stats.canvasH).toBeGreaterThanOrEqual(360);
    expect(stats.latency.enabled).toBe(true);
    expect(stats.latency.sampleCount).toBeGreaterThan(0);
    expect(stats.latency.p95Frames).toBeLessThanOrEqual(2.0);

    // Capture a live Sector 1 combat screenshot at crisp 2x integer scaling.
    await page.screenshot({ path: 'test-results/v01a-solo-combat.png' });
    const scaleAttr = await page.getByTestId('playfield-mount').getAttribute('data-scale');
    expect(Number(scaleAttr)).toBeGreaterThanOrEqual(2);
  });
});
