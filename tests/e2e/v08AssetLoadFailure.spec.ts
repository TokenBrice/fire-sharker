/**
 * Fire Sharker v0.8 — P1-A & P1-B E2E regression spec: pack-load & tile-kit failure recovery.
 *
 * 1. Aborts both sprite-pack PNG sheets and stage tile-kit JSON via Playwright routing, asserts:
 *    - Stage-load error overlay appears (`sector-load-error-overlay`), stage does not start silently broken
 *    - Zero uncaught `pageerror`s
 *    - Unblocking the route and clicking Retry recovers cleanly into a playable stage with all packs & tiles mounted
 * 2. Aborts pack & tile-kit requests, clicks Continue With Fallback, and asserts:
 *    - Stage runs past tick 20 with zero uncaught `pageerror`s (hazard placeholders instead of crashing)
 *    - Playfield canvas renders neutral mid-tone ground (mean V > 0.05, never pure black)
 */
import { readFileSync } from 'node:fs';
import { test, expect, type Page } from '@playwright/test';

const PACKS_JSON = JSON.parse(
  readFileSync(new URL('../../assets/sprites/packs.json', import.meta.url), 'utf8'),
) as { readonly corePacks: readonly string[]; readonly stagePacks: Readonly<Record<string, readonly string[]>> };

function expectedPacks(sectorId: string): string[] {
  return [...PACKS_JSON.corePacks, ...(PACKS_JSON.stagePacks[sectorId] ?? [])].sort();
}

async function measureCanvasMeanV(page: Page): Promise<number> {
  const pngBuffer = await page.locator('[data-testid="playfield-mount"] canvas').screenshot();
  const base64 = pngBuffer.toString('base64');
  return page.evaluate(async (b64) => {
    const img = new Image();
    img.src = `data:image/png;base64,${b64}`;
    await img.decode();
    const canvas = document.createElement('canvas');
    canvas.width = img.naturalWidth;
    canvas.height = img.naturalHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return 0;
    ctx.drawImage(img, 0, 0);
    const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
    let sumV = 0;
    let count = 0;
    for (let y = 0; y < canvas.height; y += 2) {
      for (let x = 0; x < canvas.width; x += 2) {
        const idx = (y * canvas.width + x) * 4;
        sumV += Math.max(data[idx]!, data[idx + 1]!, data[idx + 2]!) / 255;
        count++;
      }
    }
    return count > 0 ? sumV / count : 0;
  }, base64);
}

test.describe('v0.8 P1-A/B — Sprite pack & tile-kit load failure recovery', () => {
  test('aborted pack and tileset requests surface error overlay with zero pageerrors and Retry recovers into playable stage', async ({
    page,
  }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (e) => pageErrors.push(e.message));

    let blockAssets = true;
    let abortedCount = 0;

    await page.route('**/assets/**', async (route) => {
      const url = route.request().url();
      const file = url.split('/').pop() ?? '';
      const isPackPng = /^(sheet|landmarks)-[^/]+\.png$/.test(file);
      const isTileJson = /^(tileset|classic_s\d+|core_s\d+)-[^/]+\.json$/.test(file);
      if (blockAssets && (isPackPng || isTileJson)) {
        abortedCount++;
        await route.abort();
        return;
      }
      await route.continue();
    });

    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/');
    await page.waitForFunction(() => Boolean(window.__FIRE_SHARKER__), undefined, { timeout: 20_000 });

    // Enter Classic S3 while both pack PNGs and tile-kit JSON are blocked.
    await page.evaluate(() => {
      window.__FIRE_SHARKER__!.startDirectCombat({
        mode: 'solo',
        weapon: 'wpn_spread',
        sectorId: 'classic_s3',
        maxSectorIndex: 9,
        seed: 7,
      });
    });

    // Error overlay appears after bounded retries; stage remains blocked at tick 0 with zero uncaught pageerrors.
    const overlay = page.getByTestId('sector-load-error-overlay');
    await expect(overlay).toBeVisible({ timeout: 20_000 });
    expect(abortedCount).toBeGreaterThanOrEqual(6);
    expect(pageErrors, 'zero uncaught pageerrors while blocked').toEqual([]);

    const blockedSnap = await page.evaluate(() => window.__FIRE_SHARKER__!.getSnapshot());
    expect(blockedSnap.screen).toBe('combat');
    expect(blockedSnap.tick).toBe(0);
    expect(blockedSnap.sectorLoadError).not.toBeNull();
    expect(blockedSnap.sectorLoadError!.tileKitFailed).toBe(true);
    expect(blockedSnap.sectorLoadError!.failedPacks.length).toBeGreaterThan(0);

    // Unblock routes and click Retry -> overlay closes and stage recovers into full playable combat!
    blockAssets = false;
    await page.getByTestId('sector-load-retry').click();
    await expect(overlay).toBeHidden({ timeout: 20_000 });

    await page.waitForFunction(
      () => {
        const s = window.__FIRE_SHARKER__?.getSnapshot();
        return Boolean(s && s.screen === 'combat' && s.sectorId === 'classic_s3' && s.tick >= 20);
      },
      undefined,
      { timeout: 20_000 },
    );

    const diag = await page.evaluate(() => {
      const d = window.__FIRE_SHARKER__!.getRenderDiagnostics();
      return {
        activeSectorId: d.activeSectorId,
        stageTileTerrainActive: d.stageTileTerrainActive,
        v8LoadedPacks: [...(d.v8LoadedPacks ?? [])].sort(),
      };
    });
    expect(diag.activeSectorId).toBe('classic_s3');
    expect(diag.stageTileTerrainActive).toBe(true);
    expect(diag.v8LoadedPacks).toEqual(expectedPacks('classic_s3'));
    expect(pageErrors, 'zero uncaught pageerrors after retry recovery').toEqual([]);
  });

  test('continuing with fallback after aborted pack and tileset requests renders neutral mid-tone ground (mean V > 0.05) with zero pageerrors', async ({
    page,
  }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (e) => pageErrors.push(e.message));

    await page.route('**/assets/**', async (route) => {
      const url = route.request().url();
      const file = url.split('/').pop() ?? '';
      if (/^(sheet|landmarks)-[^/]+\.png$/.test(file) || /^(tileset|classic_s\d+|core_s\d+)-[^/]+\.json$/.test(file)) {
        await route.abort();
        return;
      }
      await route.continue();
    });

    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/');
    await page.waitForFunction(() => Boolean(window.__FIRE_SHARKER__), undefined, { timeout: 20_000 });

    await page.evaluate(() => {
      window.__FIRE_SHARKER__!.startDirectCombat({
        mode: 'solo',
        weapon: 'wpn_spread',
        sectorId: 'classic_s3',
        maxSectorIndex: 9,
        seed: 7,
      });
    });

    const overlay = page.getByTestId('sector-load-error-overlay');
    await expect(overlay).toBeVisible({ timeout: 20_000 });

    // Continue with fallback -> game advances with hazard placeholders & neutral ground, zero pageerrors.
    await page.getByTestId('sector-load-continue').click();
    await expect(overlay).toBeHidden({ timeout: 10_000 });

    await page.waitForFunction(
      () => {
        const s = window.__FIRE_SHARKER__?.getSnapshot();
        return Boolean(s && s.screen === 'combat' && s.sectorId === 'classic_s3' && s.tick >= 30);
      },
      undefined,
      { timeout: 20_000 },
    );

    const meanV = await measureCanvasMeanV(page);
    expect(meanV, 'neutral mid-tone ground fallback must keep canvas mean V > 0.05').toBeGreaterThan(0.05);
    expect(pageErrors, 'zero uncaught pageerrors while playing degraded').toEqual([]);
  });
});
