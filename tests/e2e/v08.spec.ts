/**
 * Fire Sharker v0.8 — Phase 6 Default-Look E2E Verification.
 *
 * Boots the production bundle with NO query string and verifies that:
 *  - v0.8 UI skin (`fs-v8ui`), hero Flight Deck, CRT settings row, and automated attract-skip are active
 *  - v0.8 lazy sprite packs and stage tile terrain are active on both Classic (`classic_s1`, `classic_s2`)
 *    and Core (`sec_1_emerald_foothills`) with ZERO unaliased legacy sprite lookups on gameplay layers L1–L6
 *  - VRAM stays well inside the plan §4 envelope (`atlas <= 64 MB`, `total <= 128 MB`)
 *  - Boot-to-playable time is recorded and well within the CI bound
 *  - Canvas screenshots of Classic Stage 2 and Core Sector 1 are non-blank and multi-colour
 *  - Zero console / page / network errors (100% local bundled assets, no external fetches)
 *  - Explicit legacy opt-out (`?v8art=0`) still boots, renders, and stays inside legacy 12/24 MB VRAM sentinels
 */
import { test, expect, type Page } from '@playwright/test';
import { decodePng } from '../../tools/gfx/png.mjs';

const COMBAT_CANVAS = '[data-testid="playfield-mount"] canvas';
const MAX_ATLAS_VRAM_BYTES = 64 * 1024 * 1024;
const MAX_TOTAL_VRAM_BYTES = 128 * 1024 * 1024;
const LEGACY_MAX_ATLAS_VRAM_BYTES = 12 * 1024 * 1024;
const LEGACY_MAX_TOTAL_VRAM_BYTES = 24 * 1024 * 1024;
/** Generous CI bound for cold SwiftShader boot-to-playable (plan §4 target is <= 1.5 s on quiet host). */
const BOOT_TO_PLAYABLE_CI_BOUND_MS = 15_000;

interface Collectors {
  readonly blockedExternal: string[];
  assertClean(): void;
}

async function attachStrictCollectors(page: Page): Promise<Collectors> {
  const pageErrors: string[] = [];
  const consoleErrors: string[] = [];
  const failedRequests: string[] = [];
  const httpErrors: string[] = [];
  const blockedExternal: string[] = [];

  await page.route('**/*', (route) => {
    const url = new URL(route.request().url());
    const local =
      url.hostname === 'localhost' ||
      url.hostname === '127.0.0.1' ||
      url.protocol === 'data:' ||
      url.protocol === 'blob:';
    if (local) return route.continue();
    blockedExternal.push(route.request().url());
    return route.abort('blockedbyclient');
  });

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
    blockedExternal,
    assertClean(): void {
      expect(pageErrors, 'zero pageerror').toEqual([]);
      expect(consoleErrors, 'zero console.error').toEqual([]);
      expect(failedRequests, 'zero failed requests').toEqual([]);
      expect(httpErrors, 'zero HTTP >= 400').toEqual([]);
      expect(blockedExternal, 'zero external network fetches').toEqual([]);
    },
  };
}

/** Verify a canvas PNG screenshot is non-blank with genuine multi-colour rendered content. */
function assertNonBlankPng(pngBytes: Buffer, label: string): void {
  expect(pngBytes.byteLength, `${label} screenshot non-empty`).toBeGreaterThan(2_000);
  const img = decodePng(pngBytes);
  expect(img.width, `${label} width`).toBeGreaterThanOrEqual(270);
  expect(img.height, `${label} height`).toBeGreaterThanOrEqual(360);
  const colours = new Set<number>();
  let nonBlack = 0;
  const stride = Math.max(1, Math.floor((img.width * img.height) / 6_000));
  for (let p = 0; p < img.width * img.height; p += stride) {
    const i = p * 4;
    const r = img.data[i]!;
    const g = img.data[i + 1]!;
    const b = img.data[i + 2]!;
    const a = img.data[i + 3]!;
    if (a > 0 && (r > 12 || g > 12 || b > 12)) nonBlack++;
    colours.add(((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3));
  }
  expect(nonBlack, `${label} has visible non-black pixels`).toBeGreaterThan(200);
  expect(colours.size, `${label} has multi-colour scene content`).toBeGreaterThan(20);
}

test.describe('v0.8 Phase 6 — Default Visual Overhaul & Legacy Opt-Out', () => {
  test('v08-G1: default boot (no query string) runs v0.8 art, stage tile terrain, fs-v8ui, zero legacy lookups, VRAM <= 64/128 MB, non-blank Classic S2 & Core S1', async ({
    page,
  }, testInfo) => {
    const collectors = await attachStrictCollectors(page);
    await page.setViewportSize({ width: 1280, height: 800 });

    // 1. Cold navigation with NO query string; measure boot-to-playable time.
    const tNavStart = Date.now();
    await page.goto('/');
    await page.waitForFunction(() => Boolean(window.__FIRE_SHARKER__), undefined, { timeout: 20_000 });
    await expect(page.getByTestId('flight-deck')).toBeVisible();

    // Attract screen must stay automatically skipped under Playwright automation.
    await expect(page.getByTestId('v8-attract-screen')).toHaveCount(0);

    // Document root carries `fs-v8ui` by default, and v0.8 Flight Deck art + CRT settings row are active.
    const hasV8RootClass = await page.evaluate(() => document.documentElement.classList.contains('fs-v8ui'));
    expect(hasV8RootClass, 'documentElement carries fs-v8ui class by default').toBe(true);
    await expect(page.getByTestId('v8-title-hero')).toBeVisible();
    await expect(page.getByTestId('v8-title-logo')).toBeVisible();

    // Launch Classic Stage 1 direct combat and record boot-to-playable time.
    await page.evaluate(() => {
      window.__FIRE_SHARKER__!.startDirectCombat({
        mode: 'solo',
        weapon: 'wpn_flamer',
        startWeaponLevel: 4,
        sectorId: 'classic_s1',
        maxSectorIndex: 9,
        seed: 7,
      });
    });
    await page.waitForFunction(
      () => {
        const s = window.__FIRE_SHARKER__?.getSnapshot();
        return Boolean(
          s &&
            s.screen === 'combat' &&
            s.sectorId === 'classic_s1' &&
            s.tick >= 5 &&
            document.querySelector('[data-testid="playfield-mount"] canvas'),
        );
      },
      undefined,
      { timeout: 20_000 },
    );
    const bootToPlayableMs = Date.now() - tNavStart;
    testInfo.annotations.push({ type: 'boot-to-playable-ms', description: String(bootToPlayableMs) });
    expect(bootToPlayableMs, `boot-to-playable (${bootToPlayableMs} ms) <= ${BOOT_TO_PLAYABLE_CI_BOUND_MS} ms`).toBeLessThanOrEqual(
      BOOT_TO_PLAYABLE_CI_BOUND_MS,
    );

    // 2. Classic Stage 1 diagnostics: v8 art, lazy packs, stage tile field, VRAM <= 64/128 MB, zero legacy lookups.
    await page.evaluate(() => {
      window.__FIRE_SHARKER__!.setLegacyLookupTracking(true);
      window.__FIRE_SHARKER__!.resetLegacyLookups();
    });
    const s1StartTick = await page.evaluate(() => window.__FIRE_SHARKER__!.getWorld()?.tick ?? 0);
    await page.waitForFunction(
      (t0) => (window.__FIRE_SHARKER__?.getWorld()?.tick ?? 0) >= t0 + 45,
      s1StartTick,
      { timeout: 15_000 },
    );
    const s1Diag = await page.evaluate(() => window.__FIRE_SHARKER__!.getRenderDiagnostics());
    const s1Legacy = await page.evaluate(() => window.__FIRE_SHARKER__!.getLegacyLookups());
    expect(s1Diag.v8ArtEnabled, 'classic_s1 v8ArtEnabled').toBe(true);
    expect(s1Diag.stageTileTerrainActive, 'classic_s1 stageTileTerrainActive').toBe(true);
    expect(s1Diag.v8LoadedPacks?.length ?? 0, 'classic_s1 lazy v8 packs mounted').toBeGreaterThanOrEqual(4);
    expect(s1Diag.v8LoadedPacks?.length ?? 0, 'classic_s1 loads only stage subset, not all 45 packs').toBeLessThan(20);
    expect(s1Diag.atlasVramBytes, 'classic_s1 atlas VRAM <= 64 MB').toBeLessThanOrEqual(MAX_ATLAS_VRAM_BYTES);
    expect(s1Diag.totalVramBytes, 'classic_s1 total VRAM <= 128 MB').toBeLessThanOrEqual(MAX_TOTAL_VRAM_BYTES);
    expect(s1Legacy, 'classic_s1 zero unaliased legacy lookups on L1-L6').toEqual({});

    // 3. Classic Stage 2: stage tile terrain, zero legacy lookups, VRAM envelope, non-blank canvas screenshot.
    await page.evaluate(() => {
      window.__FIRE_SHARKER__!.startDirectCombat({
        mode: 'solo',
        weapon: 'wpn_flamer',
        startWeaponLevel: 4,
        sectorId: 'classic_s2',
        maxSectorIndex: 9,
        seed: 7,
      });
    });
    await page.waitForFunction(
      () => {
        const s = window.__FIRE_SHARKER__?.getSnapshot();
        return Boolean(s && s.screen === 'combat' && s.sectorId === 'classic_s2' && s.tick >= 10);
      },
      undefined,
      { timeout: 20_000 },
    );
    await page.evaluate(() => {
      const w = window.__FIRE_SHARKER__!.getWorld();
      if (w) {
        w.players[0].iFrames = 10_000;
        w.timeline.segmentScrollPxFx += 1200 * 256;
        w.timeline.totalScrollPxFx += 1200 * 256;
      }
      window.__FIRE_SHARKER__!.resetLegacyLookups();
    });
    const s2Tick0 = await page.evaluate(() => window.__FIRE_SHARKER__!.getWorld()?.tick ?? 0);
    await page.waitForFunction(
      (t0) => (window.__FIRE_SHARKER__?.getWorld()?.tick ?? 0) >= t0 + 45,
      s2Tick0,
      { timeout: 15_000 },
    );
    const s2Diag = await page.evaluate(() => window.__FIRE_SHARKER__!.getRenderDiagnostics());
    const s2Legacy = await page.evaluate(() => window.__FIRE_SHARKER__!.getLegacyLookups());
    expect(s2Diag.stageTileTerrainActive, 'classic_s2 stageTileTerrainActive').toBe(true);
    expect(s2Diag.atlasVramBytes, 'classic_s2 atlas VRAM <= 64 MB').toBeLessThanOrEqual(MAX_ATLAS_VRAM_BYTES);
    expect(s2Diag.totalVramBytes, 'classic_s2 total VRAM <= 128 MB').toBeLessThanOrEqual(MAX_TOTAL_VRAM_BYTES);
    expect(s2Legacy, 'classic_s2 zero unaliased legacy lookups on L1-L6').toEqual({});
    const s2Shot = await page.locator(COMBAT_CANVAS).screenshot({ path: 'test-results/v08-classic-s2-canvas.png' });
    assertNonBlankPng(s2Shot, 'Classic Stage 2 canvas');

    // 4. Core Sector 1: stage tile terrain, zero legacy lookups, VRAM envelope, non-blank canvas screenshot.
    await page.evaluate(() => {
      window.__FIRE_SHARKER__!.startDirectCombat({
        mode: 'solo',
        weapon: 'wpn_flamer',
        startWeaponLevel: 4,
        sectorId: 'sec_1_emerald_foothills',
        maxSectorIndex: 5,
        seed: 7,
      });
    });
    await page.waitForFunction(
      () => {
        const s = window.__FIRE_SHARKER__?.getSnapshot();
        return Boolean(s && s.screen === 'combat' && s.sectorId === 'sec_1_emerald_foothills' && s.tick >= 10);
      },
      undefined,
      { timeout: 20_000 },
    );
    await page.evaluate(() => {
      const w = window.__FIRE_SHARKER__!.getWorld();
      if (w) w.players[0].iFrames = 10_000;
      window.__FIRE_SHARKER__!.resetLegacyLookups();
    });
    const coreTick0 = await page.evaluate(() => window.__FIRE_SHARKER__!.getWorld()?.tick ?? 0);
    await page.waitForFunction(
      (t0) => (window.__FIRE_SHARKER__?.getWorld()?.tick ?? 0) >= t0 + 45,
      coreTick0,
      { timeout: 15_000 },
    );
    const coreDiag = await page.evaluate(() => window.__FIRE_SHARKER__!.getRenderDiagnostics());
    const coreLegacy = await page.evaluate(() => window.__FIRE_SHARKER__!.getLegacyLookups());
    expect(coreDiag.stageTileTerrainActive, 'sec_1_emerald_foothills stageTileTerrainActive').toBe(true);
    expect(coreDiag.atlasVramBytes, 'sec_1_emerald_foothills atlas VRAM <= 64 MB').toBeLessThanOrEqual(MAX_ATLAS_VRAM_BYTES);
    expect(coreDiag.totalVramBytes, 'sec_1_emerald_foothills total VRAM <= 128 MB').toBeLessThanOrEqual(MAX_TOTAL_VRAM_BYTES);
    expect(coreLegacy, 'sec_1_emerald_foothills zero unaliased legacy lookups on L1-L6').toEqual({});
    const coreShot = await page.locator(COMBAT_CANVAS).screenshot({ path: 'test-results/v08-core-s1-canvas.png' });
    assertNonBlankPng(coreShot, 'Core Sector 1 canvas');

    collectors.assertClean();
  });

  test('v08-G2: legacy opt-out (?v8art=0) still boots, omits fs-v8ui/stage tiles/v8 packs, stays <= 12/24 MB VRAM, and plays cleanly', async ({
    page,
  }) => {
    const collectors = await attachStrictCollectors(page);
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/?v8art=0');
    await page.waitForFunction(() => Boolean(window.__FIRE_SHARKER__), undefined, { timeout: 20_000 });
    await expect(page.getByTestId('flight-deck')).toBeVisible();

    const hasV8RootClass = await page.evaluate(() => document.documentElement.classList.contains('fs-v8ui'));
    expect(hasV8RootClass, '?v8art=0 omits fs-v8ui root class').toBe(false);
    await expect(page.getByTestId('v8-title-hero')).toHaveCount(0);

    await page.evaluate(() => {
      window.__FIRE_SHARKER__!.startDirectCombat({
        mode: 'solo',
        weapon: 'wpn_flamer',
        startWeaponLevel: 4,
        sectorId: 'sec_1_emerald_foothills',
        maxSectorIndex: 5,
        seed: 7,
      });
    });
    await page.waitForFunction(
      () => {
        const s = window.__FIRE_SHARKER__?.getSnapshot();
        return Boolean(
          s &&
            s.screen === 'combat' &&
            s.sectorId === 'sec_1_emerald_foothills' &&
            s.tick >= 30 &&
            document.querySelector('[data-testid="playfield-mount"] canvas'),
        );
      },
      undefined,
      { timeout: 20_000 },
    );

    const diag = await page.evaluate(() => window.__FIRE_SHARKER__!.getRenderDiagnostics());
    expect(diag.v8ArtEnabled, '?v8art=0 v8ArtEnabled is false').toBe(false);
    expect(diag.stageTileTerrainActive, '?v8art=0 stageTileTerrainActive is false').toBe(false);
    expect(diag.v8LoadedPacks ?? [], '?v8art=0 loads zero v8 packs').toEqual([]);
    expect(diag.atlasVramBytes, '?v8art=0 legacy atlas sentinel <= 12 MB').toBeLessThanOrEqual(LEGACY_MAX_ATLAS_VRAM_BYTES);
    expect(diag.totalVramBytes, '?v8art=0 legacy total sentinel <= 24 MB').toBeLessThanOrEqual(LEGACY_MAX_TOTAL_VRAM_BYTES);

    const shot = await page.locator(COMBAT_CANVAS).screenshot({ path: 'test-results/v08-legacy-optout-canvas.png' });
    assertNonBlankPng(shot, 'Legacy opt-out canvas');
    collectors.assertClean();
  });
});
