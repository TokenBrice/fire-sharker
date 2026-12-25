/**
 * Fire Sharker v0.8 — P1-1 E2E regression spec: overlapping per-stage sprite pack & tile-kit loads.
 *
 * Deterministically forces out-of-order network completion via Playwright route gating (no multi-second
 * blind sleeps) across:
 *  1. Overlapping `startDirectCombat` across Classic S8 -> Core S5 where Classic S8's unique pack PNGs
 *     finish AFTER Core S5's packs and BEFORE Core S5's tile-kit map JSON lands.
 *  2. Abort-to-title -> new sortie & Core <-> Classic switch while an outgoing stage's PNGs resolve late.
 */
import { readFileSync } from 'node:fs';
import { test, expect, type Page } from '@playwright/test';

const PACKS_JSON = JSON.parse(
  readFileSync(new URL('../../assets/sprites/packs.json', import.meta.url), 'utf8'),
) as { readonly corePacks: readonly string[]; readonly stagePacks: Readonly<Record<string, readonly string[]>> };

function expectedPacks(sectorId: string): string[] {
  return [...PACKS_JSON.corePacks, ...(PACKS_JSON.stagePacks[sectorId] ?? [])].sort();
}

interface Deferred<T> {
  readonly promise: Promise<T>;
  resolve(value: T): void;
}

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

async function waitForCombat(page: Page, sectorId: string, minTick = 10): Promise<void> {
  await page.waitForFunction(
    ({ s, t }) => {
      const snap = window.__FIRE_SHARKER__?.getSnapshot();
      return Boolean(snap && snap.screen === 'combat' && snap.sectorId === s && snap.tick >= t);
    },
    { s: sectorId, t: minTick },
    { timeout: 20_000 },
  );
}

test.describe('v0.8 P1-1 — Stage-pack & tile-kit out-of-order race regression', () => {
  test('overlapping Classic S8 -> Core S5 load with late S8 PNGs still mounts every Core S5 pack, tile kit, and 0 errors', async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
    page.on('console', (m) => {
      if (m.type() === 'error') errors.push(`console.error: ${m.text()}`);
    });

    let phase: 'warm' | 'A' | 'C' | 'done' = 'warm';
    const releaseA = deferred<void>();
    const releaseCMap = deferred<void>();
    const aRoutesIntercepted: string[] = [];
    const cMapIntercepted = deferred<void>();
    const cPngsDone = deferred<void>();
    let cPngCount = 0;
    let aFinishedCount = 0;
    const allAFinished = deferred<void>();

    await page.route('**/assets/**', async (route) => {
      const url = route.request().url();
      const file = url.split('/').pop() ?? url;
      if (phase === 'A' && /^(sheet|landmarks)-[^/]+\.png$/.test(file)) {
        aRoutesIntercepted.push(file);
        await releaseA.promise;
        await route.continue();
        aFinishedCount++;
        if (aFinishedCount >= aRoutesIntercepted.length) allAFinished.resolve();
        return;
      }
      if (phase === 'C' && /^core_s5-[^/]+\.json$/.test(file)) {
        cMapIntercepted.resolve();
        await releaseCMap.promise;
        await route.continue();
        return;
      }
      if (phase === 'C' && /^(sheet|landmarks)-[^/]+\.png$/.test(file)) {
        await route.continue();
        cPngCount++;
        if (cPngCount >= 2) cPngsDone.resolve();
        return;
      }
      await route.continue();
    });

    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/');
    await page.waitForFunction(() => Boolean(window.__FIRE_SHARKER__), undefined, { timeout: 20_000 });

    // Warm shared packs on classic_s10 so only classic_s8's unique boss/landmark PNGs are fetched in phase A.
    await page.evaluate(() => {
      window.__FIRE_SHARKER__!.startDirectCombat({
        mode: 'solo',
        weapon: 'wpn_spread',
        sectorId: 'classic_s10',
        maxSectorIndex: 9,
        seed: 7,
      });
    });
    await waitForCombat(page, 'classic_s10', 8);

    // Phase A: request classic_s8 (its unique PNGs are held by releaseA).
    phase = 'A';
    await page.evaluate(() => {
      window.__FIRE_SHARKER__!.startDirectCombat({
        mode: 'solo',
        weapon: 'wpn_spread',
        sectorId: 'classic_s8',
        maxSectorIndex: 9,
        seed: 7,
      });
    });
    await expect.poll(() => aRoutesIntercepted.length, { timeout: 10_000 }).toBeGreaterThanOrEqual(1);

    // Phase C: immediately supersede with Core S5 while A's PNGs are still in flight.
    phase = 'C';
    await page.evaluate(() => {
      window.__FIRE_SHARKER__!.startDirectCombat({
        mode: 'solo',
        weapon: 'wpn_spread',
        sectorId: 'sec_5_frostbound_perimeter',
        maxSectorIndex: 4,
        seed: 7,
      });
    });

    // Wait for C's map JSON to be intercepted and both of C's unique PNGs to finish first.
    await cMapIntercepted.promise;
    await cPngsDone.promise;
    // Flush two animation frames so C's pack decode microtasks settle, then release A's PNGs so A completes AFTER C's packs.
    await page.evaluate(() => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))));
    releaseA.resolve();
    await allAFinished.promise;
    await page.evaluate(() => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))));
    // Now let C's tile-kit map JSON complete so C's executeSectorSwap runs AFTER A finished!
    phase = 'done';
    releaseCMap.resolve();

    await waitForCombat(page, 'sec_5_frostbound_perimeter', 10);
    await page.evaluate(() => {
      const w = window.__FIRE_SHARKER__!.getWorld();
      if (w) w.players[0].iFrames = 100_000;
      window.__FIRE_SHARKER__!.setLegacyLookupTracking(true);
      window.__FIRE_SHARKER__!.resetLegacyLookups();
    });
    const t0 = await page.evaluate(() => window.__FIRE_SHARKER__!.getWorld()?.tick ?? 0);
    await waitForCombat(page, 'sec_5_frostbound_perimeter', t0 + 40);

    const diag = await page.evaluate(() => {
      const d = window.__FIRE_SHARKER__!.getRenderDiagnostics();
      return {
        activeSectorId: d.activeSectorId,
        stageTileTerrainActive: d.stageTileTerrainActive,
        v8LoadedPacks: [...(d.v8LoadedPacks ?? [])].sort(),
        legacy: Object.keys(window.__FIRE_SHARKER__!.getLegacyLookups()),
      };
    });

    expect(errors, 'zero pageerror / console.error').toEqual([]);
    expect(diag.activeSectorId).toBe('sec_5_frostbound_perimeter');
    expect(diag.stageTileTerrainActive).toBe(true);
    expect(diag.v8LoadedPacks).toEqual(expectedPacks('sec_5_frostbound_perimeter'));
    const nonBulletLegacy = diag.legacy.filter((id) => !id.startsWith('bullet_enemy_'));
    expect(nonBulletLegacy, 'zero non-bullet legacy lookups').toEqual([]);
  });

  test('abort-to-title -> new sortie and Core <-> Classic switch while outgoing loads complete late', async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
    page.on('console', (m) => {
      if (m.type() === 'error') errors.push(`console.error: ${m.text()}`);
    });

    let delayS8 = false;
    const releaseS8 = deferred<void>();
    let s8Intercepted = 0;

    await page.route('**/assets/**', async (route) => {
      const file = route.request().url().split('/').pop() ?? '';
      if (delayS8 && /^(sheet|landmarks)-[^/]+\.png$/.test(file)) {
        s8Intercepted++;
        await releaseS8.promise;
      }
      await route.continue();
    });

    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/');
    await page.waitForFunction(() => Boolean(window.__FIRE_SHARKER__), undefined, { timeout: 20_000 });

    // 1. Launch Classic S1, then trigger Classic S8 with held PNGs, then abort to Flight Deck before S8 lands.
    await page.evaluate(() => {
      window.__FIRE_SHARKER__!.startDirectCombat({
        mode: 'solo',
        weapon: 'wpn_flamer',
        sectorId: 'classic_s1',
        maxSectorIndex: 9,
        seed: 7,
      });
    });
    await waitForCombat(page, 'classic_s1', 8);

    delayS8 = true;
    await page.evaluate(() => {
      window.__FIRE_SHARKER__!.startDirectCombat({
        mode: 'solo',
        weapon: 'wpn_flamer',
        sectorId: 'classic_s8',
        maxSectorIndex: 9,
        seed: 7,
      });
    });
    await expect.poll(() => s8Intercepted, { timeout: 10_000 }).toBeGreaterThanOrEqual(1);
    delayS8 = false;

    // Abort to Flight Deck via Pause menu (disposes renderer while S8 PNGs are still pending).
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('pause-overlay')).toBeVisible({ timeout: 5_000 });
    await page.getByTestId('pause-abort').click();
    await expect(page.getByTestId('pause-confirm')).toBeVisible({ timeout: 5_000 });
    await page.getByTestId('pause-confirm-yes').click();
    await expect(page.getByTestId('flight-deck')).toBeVisible({ timeout: 10_000 });

    // 2. Start a fresh Core S2 sortie while releasing S8's stale PNGs mid-boot.
    await page.evaluate(() => {
      window.__FIRE_SHARKER__!.startDirectCombat({
        mode: 'solo',
        weapon: 'wpn_spread',
        sectorId: 'sec_2_azure_armada',
        maxSectorIndex: 5,
        seed: 7,
      });
    });
    releaseS8.resolve();
    await waitForCombat(page, 'sec_2_azure_armada', 15);

    const coreDiag = await page.evaluate(() => {
      const d = window.__FIRE_SHARKER__!.getRenderDiagnostics();
      return {
        active: d.activeSectorId,
        tile: d.stageTileTerrainActive,
        packs: [...(d.v8LoadedPacks ?? [])].sort(),
      };
    });
    expect(coreDiag.active).toBe('sec_2_azure_armada');
    expect(coreDiag.tile).toBe(true);
    expect(coreDiag.packs).toEqual(expectedPacks('sec_2_azure_armada'));

    // 3. Switch Core S2 -> Classic S2 in the same renderer.
    await page.evaluate(() => {
      window.__FIRE_SHARKER__!.startDirectCombat({
        mode: 'solo',
        weapon: 'wpn_spread',
        sectorId: 'classic_s2',
        maxSectorIndex: 9,
        seed: 7,
      });
    });
    await waitForCombat(page, 'classic_s2', 15);

    const classicDiag = await page.evaluate(() => {
      const d = window.__FIRE_SHARKER__!.getRenderDiagnostics();
      return {
        active: d.activeSectorId,
        tile: d.stageTileTerrainActive,
        packs: [...(d.v8LoadedPacks ?? [])].sort(),
      };
    });
    expect(classicDiag.active).toBe('classic_s2');
    expect(classicDiag.tile).toBe(true);
    expect(classicDiag.packs).toEqual(expectedPacks('classic_s2'));
    expect(errors, 'zero pageerror / console.error').toEqual([]);
  });
});
