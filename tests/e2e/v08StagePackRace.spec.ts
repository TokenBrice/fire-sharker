/**
 * Fire Sharker v0.8 — P1-1 E2E regression spec: overlapping per-stage sprite pack & tile-kit loads.
 *
 * Deterministically forces out-of-order network completion via Playwright route gating (no multi-second
 * blind sleeps) across:
 *  1. Overlapping `startDirectCombat` across Classic S8 -> Core S5 where Classic S8's unique pack PNGs
 *     finish AFTER Core S5's packs and BEFORE Core S5's tile-kit map JSON lands.
 *  2. Abort-to-title -> new sortie & Core <-> Classic switch while an outgoing stage's PNGs resolve late.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { expect, test, type Page, type Request } from '@playwright/test';
import { attachStrictCollectors, strictTest } from './helpers';

const PACKS_JSON = JSON.parse(
  readFileSync(new URL('../../assets/sprites/packs.json', import.meta.url), 'utf8'),
) as { readonly corePacks: readonly string[]; readonly stagePacks: Readonly<Record<string, readonly string[]>> };

function expectedPacks(sectorId: string): string[] {
  return [...PACKS_JSON.corePacks, ...(PACKS_JSON.stagePacks[sectorId] ?? [])].sort();
}

// Vite emits generic sheet/landmarks filenames. Resolve the hash from each pack's own chunk.
const assets = new URL('../../dist/assets/', import.meta.url);
const files = readdirSync(assets);
function packPng(pack: string): string {
  const chunk = files.find((name) => name.startsWith(`pack-${pack}-`) && name.endsWith('.js'));
  const png = chunk && readFileSync(new URL(chunk, assets), 'utf8').match(/(?:sheet|landmarks)-[\w-]+\.png/)?.[0];
  if (!png) throw new Error(`Missing built PNG for ${pack}`);
  return '/assets/' + png;
}

const S8 = [packPng('c8-boss'), packPng('classic_s8-landmarks')];
const S5 = [packPng('core-s5-boss'), packPng('core_s5-landmarks')];

async function holdRequests(page: Page, matches: (url: URL) => boolean) {
  let release!: () => void;
  const pending = new Promise<void>((resolve) => { release = resolve; });
  const held = new Set<string>();
  await page.route(matches, async (route) => {
    held.add(new URL(route.request().url()).pathname);
    await pending;
    await route.fallback();
  });
  return { held, release };
}

type DecodeWindow = Window & { decodedPngs?: Set<string> };

// Observe the actual renderer's Response.blob -> createImageBitmap path without re-fetching the PNGs.
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    const decoded = new Set<string>();
    (window as DecodeWindow).decodedPngs = decoded;
    const paths = new WeakMap<Blob, string>();
    const blob = Response.prototype.blob;
    Response.prototype.blob = async function () {
      const data = await blob.call(this);
      if (this.url) paths.set(data, new URL(this.url).pathname);
      return data;
    };
    window.createImageBitmap = new Proxy(window.createImageBitmap, {
      async apply(target, receiver, args) {
        const bitmap = await Reflect.apply(target, receiver, args);
        const path = paths.get(args[0]);
        if (path) decoded.add(path);
        return bitmap;
      },
    });
  });
});

async function waitForPngs(page: Page, paths: string[], start: () => void | Promise<void>): Promise<void> {
  const responses = paths.map(async (path) => {
    const response = await page.waitForResponse(path, { timeout: 10_000 });
    expect(response.ok(), path).toBe(true);
    expect(await response.finished(), path).toBeNull();
  });
  await Promise.all([...responses, start()]);
  await page.waitForFunction(
    (expected) => expected.every((path) => (window as DecodeWindow).decodedPngs?.has(path)),
    paths,
    { timeout: 10_000 },
  );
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
  strictTest('overlapping Classic S8 -> Core S5 load with late S8 PNGs still mounts every Core S5 pack, tile kit, and 0 errors', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/');
    await page.waitForFunction(() => Boolean(window.__FIRE_SHARKER__), undefined, { timeout: 20_000 });

    // Warm shared packs before stalling Classic S8's unique boss and landmark PNGs.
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

    const s8 = await holdRequests(page, (url) => S8.includes(url.pathname));
    const map = await holdRequests(page, (url) => /^\/assets\/core_s5-[\w-]+\.json$/.test(url.pathname));
    try {
      await page.evaluate(() => {
        window.__FIRE_SHARKER__!.startDirectCombat({
          mode: 'solo',
          weapon: 'wpn_spread',
          sectorId: 'classic_s8',
          maxSectorIndex: 9,
          seed: 7,
        });
      });
      await expect.poll(() => s8.held, { timeout: 10_000 }).toEqual(new Set(S8));

      // S5 decodes first. Keep its tile map pending until both superseded S8 packs finish.
      await waitForPngs(page, S5, () => page.evaluate(() => {
        window.__FIRE_SHARKER__!.startDirectCombat({
          mode: 'solo',
          weapon: 'wpn_spread',
          sectorId: 'sec_5_frostbound_perimeter',
          maxSectorIndex: 4,
          seed: 7,
        });
      }));
      await expect.poll(() => map.held.size, { timeout: 10_000 }).toBe(1);
      await waitForPngs(page, S8, s8.release);
    } finally {
      s8.release();
      map.release();
    }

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

    expect(diag.activeSectorId).toBe('sec_5_frostbound_perimeter');
    expect(diag.stageTileTerrainActive).toBe(true);
    expect(diag.v8LoadedPacks).toEqual(expectedPacks('sec_5_frostbound_perimeter'));
    const nonBulletLegacy = diag.legacy.filter((id) => !id.startsWith('bullet_enemy_'));
    expect(nonBulletLegacy, 'zero non-bullet legacy lookups').toEqual([]);
  });

  test('abort-to-title -> new sortie and Core <-> Classic switch while outgoing loads complete late', async ({
    page,
  }) => {
    // Only filter the collector's requestfailed listener. The page and all other listeners stay intact.
    let abortingToTitle = false;
    const collectors = await attachStrictCollectors(new Proxy(page, {
      get(target, key) {
        if (key !== 'on') return Reflect.get(target, key);
        return (event: string, listener: (request: Request) => void) => {
          if (event !== 'requestfailed') return Reflect.apply(target.on, target, [event, listener]);
          return target.on('requestfailed', request => {
            if (abortingToTitle && request.failure()?.errorText === 'net::ERR_ABORTED' &&
                request.resourceType() === 'fetch' && request.method() === 'GET' &&
                /^\/audio\/classic\/bgm_classic_\w+\.ogg$/.test(new URL(request.url()).pathname)) return;
            listener(request);
          });
        };
      },
    }));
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

    const s8 = await holdRequests(page, (url) => S8.includes(url.pathname));
    try {
      await page.evaluate(() => {
        window.__FIRE_SHARKER__!.startDirectCombat({
          mode: 'solo',
          weapon: 'wpn_flamer',
          sectorId: 'classic_s8',
          maxSectorIndex: 9,
          seed: 7,
        });
      });
      await expect.poll(() => s8.held, { timeout: 10_000 }).toEqual(new Set(S8));

      // Abort to Flight Deck via Pause menu (disposes renderer while S8 PNGs are still pending).
      await page.keyboard.press('Escape');
      await expect(page.getByTestId('pause-overlay')).toBeVisible({ timeout: 5_000 });
      await page.getByTestId('pause-abort').click();
      await expect(page.getByTestId('pause-confirm')).toBeVisible({ timeout: 5_000 });
      // Returning to the title cancels the outgoing Classic track prewarms.
      abortingToTitle = true;
      await page.getByTestId('pause-confirm-yes').click();
      await expect(page.getByTestId('flight-deck')).toBeVisible({ timeout: 10_000 });
      abortingToTitle = false;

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
      await waitForPngs(page, S8, s8.release);
    } finally {
      s8.release();
    }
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
    collectors.assertClean();
  });
});
