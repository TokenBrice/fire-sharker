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
    await page.waitForSelector('[data-testid="playfield-mount"] canvas', { timeout: 10_000 });
    // Wait until async prepareSector() + FixedLoop priming frame have finished and combat is actively stepping.
    await page.waitForFunction(
      () => (window.__fireSharkerDebug?.getSnapshot().tick ?? 0) >= 2,
      undefined,
      { timeout: 10_000 },
    );

    // Drive 40 real keyboard inputs across ~2.2s of live combat so p95 is a true 95th percentile
    // (12 samples makes Math.ceil(12 * 0.95) - 1 === max/p100, which fails on any 1 OS preemption).
    for (let i = 0; i < 40; i++) {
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
      const canvas = document.querySelector<HTMLCanvasElement>('[data-testid="playfield-mount"] canvas');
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
    expect(stats.latency.sampleCount).toBeGreaterThanOrEqual(30);
    expect(stats.latency.p95Frames).toBeLessThanOrEqual(2.0);

    // Capture a live Sector 1 combat screenshot at crisp 2x integer scaling.
    await page.screenshot({ path: 'test-results/v01a-solo-combat.png' });
    const scaleAttr = await page.getByTestId('playfield-mount').getAttribute('data-scale');
    expect(Number(scaleAttr)).toBeGreaterThanOrEqual(2);

    // Peak-boss chaos capture: jump into Boss Colossus Phase 1 with live turrets & magenta curtains!
    const bossStats = await page.evaluate(() => {
      const dbg = window.__fireSharkerDebug!;
      dbg.startDirectCombat({ mode: 'solo', weapon: 'wpn_spread', startWeaponLevel: 2, seed: 20260303 });
      const world = dbg.getWorldState()!;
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
        const w = window.__fireSharkerDebug?.getWorldState();
        if (!w || !w.boss.active) return false;
        const liveBullets = w.pools.enemyBullets.filter((b) => b.active).length;
        return w.boss.entryRemainingTicks === 0 && liveBullets >= 5;
      },
      undefined,
      { timeout: 15_000 },
    );

    const bossSnapshot = await page.evaluate(() => {
      const dbg = window.__fireSharkerDebug!;
      const snap = dbg.getSnapshot();
      const w = dbg.getWorldState()!;
      return {
        bossActive: snap.boss.active,
        aliveHardpoints: snap.boss.aliveHardpoints,
        liveBullets: w.pools.enemyBullets.filter((b) => b.active).length,
      };
    });
    expect(bossSnapshot.bossActive).toBe(true);
    expect(bossSnapshot.aliveHardpoints).toBe(4);
    expect(bossSnapshot.liveBullets).toBeGreaterThanOrEqual(5);
    await page.screenshot({ path: 'test-results/v01a-peak-boss.png' });
  });
});
