import { test, expect, type Page } from '@playwright/test';
import type { SectorId } from '../../src/content/types';

const COMBAT_CANVAS = '[data-testid="playfield-mount"] canvas';
const MAX_ATLAS_VRAM_BYTES = 10 * 1024 * 1024;
const MAX_TOTAL_VRAM_BYTES = 22 * 1024 * 1024;
const FX_SCALE = 256;

interface StrictCollectors {
  readonly pageErrors: string[];
  readonly consoleErrors: string[];
  readonly failedRequests: string[];
  readonly httpErrors: string[];
  assertClean(): void;
}

function attachStrictCollectors(page: Page): StrictCollectors {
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
    pageErrors,
    consoleErrors,
    failedRequests,
    httpErrors,
    assertClean(): void {
      expect(pageErrors, 'zero uncaught pageerror exceptions').toEqual([]);
      expect(consoleErrors, 'zero console.error logs').toEqual([]);
      expect(failedRequests, 'zero requestfailed network errors').toEqual([]);
      expect(httpErrors, 'zero HTTP >= 400 responses').toEqual([]);
    },
  };
}

async function waitForLayoutFrames(page: Page, frames = 2): Promise<void> {
  await page.evaluate(
    (count) =>
      new Promise<void>((resolve) => {
        let remaining = Math.max(1, count);
        const step = (): void => {
          remaining -= 1;
          if (remaining <= 0) resolve();
          else requestAnimationFrame(step);
        };
        requestAnimationFrame(step);
      }),
    frames,
  );
}

async function assertNoDocumentOverflow(page: Page): Promise<void> {
  const dims = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    scrollHeight: document.documentElement.scrollHeight,
    innerWidth: window.innerWidth,
    innerHeight: window.innerHeight,
  }));
  expect(dims.scrollWidth, `horizontal overflow (${dims.scrollWidth} > ${dims.innerWidth})`).toBeLessThanOrEqual(
    dims.innerWidth,
  );
  expect(dims.scrollHeight, `vertical overflow (${dims.scrollHeight} > ${dims.innerHeight})`).toBeLessThanOrEqual(
    dims.innerHeight,
  );
}

async function assertInViewport(page: Page, selector: string, label = selector): Promise<void> {
  const rect = await page.evaluate((sel) => {
    const el = document.querySelector<HTMLElement>(sel);
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return {
      left: r.left,
      top: r.top,
      right: r.right,
      bottom: r.bottom,
      width: r.width,
      height: r.height,
      innerWidth: window.innerWidth,
      innerHeight: window.innerHeight,
    };
  }, selector);
  expect(rect, `${label} must exist`).not.toBeNull();
  expect(rect!.width, `${label} width`).toBeGreaterThan(0);
  expect(rect!.height, `${label} height`).toBeGreaterThan(0);
  expect(rect!.left, `${label} left >= 0`).toBeGreaterThanOrEqual(-0.5);
  expect(rect!.top, `${label} top >= 0`).toBeGreaterThanOrEqual(-0.5);
  expect(rect!.right, `${label} right <= ${rect!.innerWidth}`).toBeLessThanOrEqual(rect!.innerWidth + 0.5);
  expect(rect!.bottom, `${label} bottom <= ${rect!.innerHeight}`).toBeLessThanOrEqual(rect!.innerHeight + 0.5);
}

async function assertMinVisibleFontSize(page: Page, minPx: number): Promise<void> {
  const violations = await page.evaluate((floorPx) => {
    const bad: { text: string; fontSize: number; tag: string; cls: string }[] = [];
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    let node: Node | null;
    while ((node = walker.nextNode()) !== null) {
      const text = node.textContent?.trim() ?? '';
      if (text.length === 0) continue;
      const el = node.parentElement;
      if (!(el instanceof HTMLElement)) continue;
      if (el.closest('script, style, noscript, .fs-sr')) continue;
      const style = window.getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden' || Number.parseFloat(style.opacity) === 0) {
        continue;
      }
      const rect = el.getBoundingClientRect();
      if (rect.width <= 1 || rect.height <= 1) continue;
      const fontSize = Number.parseFloat(style.fontSize);
      if (Number.isFinite(fontSize) && fontSize < floorPx - 0.01) {
        bad.push({ text: text.slice(0, 40), fontSize, tag: el.tagName, cls: el.className });
      }
    }
    return bad;
  }, minPx);
  expect(violations, `visible text below ${minPx}px`).toEqual([]);
}

test.describe('v0.4 Playtest Overhaul — Full E2E Pillars (Chromium & Firefox)', () => {
  test('v04-P1: 5-Weapon Flight Deck (1280x720 zero-scroll, Cobalt Torch/Flamer hues, AUTO|LV1|LV6 compare, unmasked .fs-spp-lv & reducedFlash)', async ({
    page,
  }) => {
    const collectors = attachStrictCollectors(page);

    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto('/');
    await page.waitForFunction(() => Boolean(window.__fireSharkerDebug));
    await expect(page.getByTestId('title-screen')).toBeVisible();
    await waitForLayoutFrames(page, 2);

    await assertNoDocumentOverflow(page);
    await assertMinVisibleFontSize(page, 11);

    // All 5 starter weapons unlocked from Sortie 1 in a single 5-column horizontal deck.
    const weapons = ['wpn_spread', 'wpn_flame', 'wpn_beam', 'wpn_seeker', 'wpn_flamer'] as const;
    const cardBoxes = await page.evaluate((ids) => {
      return ids.map((id) => {
        const card = document.querySelector<HTMLElement>(`article.fs-wcard[data-weapon="${id}"]`);
        const r = card?.getBoundingClientRect();
        return r
          ? {
              id,
              top: r.top,
              left: r.left,
              width: r.width,
              height: r.height,
              cls: card!.className,
              name: card!.querySelector('.fs-wcard-name')?.textContent?.trim() ?? '',
              full: card!.querySelector('.fs-wcard-full')?.textContent?.trim() ?? '',
            }
          : null;
      });
    }, weapons);

    for (let i = 0; i < weapons.length; i++) {
      const box = cardBoxes[i];
      expect(box, `${weapons[i]} card present`).not.toBeNull();
      expect(box!.width, `${weapons[i]} card width`).toBeGreaterThan(150);
      expect(Math.abs(box!.top - cardBoxes[0]!.top), `${weapons[i]} aligned in single 5-col row (allowing 3px active lift)`).toBeLessThanOrEqual(6);
      if (i > 0) {
        expect(box!.left, `${weapons[i]} to the right of ${weapons[i - 1]}`).toBeGreaterThan(cardBoxes[i - 1]!.left);
      }
      await expect(page.getByTestId(`weapon-${weapons[i]}`)).toBeEnabled();
      await assertInViewport(page, `[data-testid="weapon-${weapons[i]}"]`, `weapon-${weapons[i]}`);
    }

    // Verify v0.5 weapon identity names, subtitles & CVD-safe hues: Shark Torch (cobalt), Seeker (lime), Flamer (crimson).
    expect(cardBoxes[1]!.name).toBe('SHARK TORCH');
    expect(cardBoxes[1]!.full).toBe('COBALT PLASMA TORCH');
    expect(cardBoxes[1]!.cls).toContain('hue-cobalt');
    expect(cardBoxes[3]!.cls).toContain('hue-lime');
    expect(cardBoxes[4]!.name).toBe('FLAMER');
    expect(cardBoxes[4]!.full).toBe('1989 ROTATING INFERNO');
    expect(cardBoxes[4]!.cls).toContain('hue-crimson');

    // Verify AUTO | LV 1 | LV 6 MAX quick-compare pills switch all 5 previews cleanly & unmasked .fs-spp-lv badges have zero overlap!
    await expect(page.getByTestId('preview-mode-auto')).toHaveAttribute('aria-pressed', 'true');
    await page.getByTestId('preview-mode-1').click();
    await expect(page.getByTestId('preview-mode-1')).toHaveAttribute('aria-pressed', 'true');
    for (const id of weapons) {
      await expect(page.getByTestId(`preview-${id}`)).toHaveAttribute('data-pinned', '1');
    }
    await page.getByTestId('preview-mode-6').click();
    await expect(page.getByTestId('preview-mode-6')).toHaveAttribute('aria-pressed', 'true');
    for (const id of weapons) {
      await expect(page.getByTestId(`preview-${id}`)).toHaveAttribute('data-pinned', '6');
    }
    // Check all 5 unmasked .fs-spp-lv badges are visible with non-zero boxes and zero overlap with card headers or cue pills
    const lvBadgeChecks = await page.evaluate((ids) => {
      const overlaps = (a: DOMRect, b: DOMRect): boolean =>
        a.left < b.right - 0.5 && a.right > b.left + 0.5 && a.top < b.bottom - 0.5 && a.bottom > b.top + 0.5;
      return ids.map((id) => {
        const card = document.querySelector<HTMLElement>(`article.fs-wcard[data-weapon="${id}"]`);
        const lvBadge = card?.querySelector<HTMLElement>('.fs-spp-lv');
        const head = card?.querySelector<HTMLElement>('.fs-wcard-head');
        const cue = card?.querySelector<HTMLElement>('.fs-spp-cue');
        if (!lvBadge) return { id, present: false, visible: false, overlapHead: true, overlapCue: true, text: '' };
        const style = window.getComputedStyle(lvBadge);
        const r = lvBadge.getBoundingClientRect();
        return {
          id,
          present: true,
          visible: style.display !== 'none' && style.visibility !== 'hidden' && r.width > 8 && r.height > 8,
          overlapHead: head ? overlaps(r, head.getBoundingClientRect()) : false,
          overlapCue: cue ? overlaps(r, cue.getBoundingClientRect()) : false,
          text: lvBadge.textContent?.trim() ?? '',
        };
      });
    }, weapons);
    for (const chk of lvBadgeChecks) {
      expect(chk.present, `${chk.id} .fs-spp-lv present`).toBe(true);
      expect(chk.visible, `${chk.id} .fs-spp-lv visible`).toBe(true);
      expect(chk.overlapHead, `${chk.id} .fs-spp-lv no overlap with card head`).toBe(false);
      expect(chk.overlapCue, `${chk.id} .fs-spp-lv no overlap with preview cue`).toBe(false);
      expect(chk.text, `${chk.id} .fs-spp-lv MAX label`).toContain('MAX');
    }
    await page.getByTestId('preview-mode-auto').click();
    await expect(page.getByTestId('preview-mode-auto')).toHaveAttribute('aria-pressed', 'true');

    // Bottom Hangar bar visible in viewport with Salvage, Loadout summary, upgrades-ready pill, and Open Hangar CTA.
    await expect(page.getByTestId('hangar-bar')).toBeVisible();
    await assertInViewport(page, '[data-testid="hangar-bar"]', 'hangar-bar');
    await expect(page.getByTestId('title-salvage')).toBeVisible();
    await expect(page.getByTestId('title-loadout-summary')).toBeVisible();
    await expect(page.getByTestId('open-hangar')).toBeVisible();

    // Keyboard navigation across all 5 weapon cards + Q/E Lv 1..6 preview pinning.
    await page.getByTestId('weapon-wpn_spread').focus();
    await expect(page.getByTestId('weapon-wpn_spread')).toHaveAttribute('data-focused', 'true');
    for (let step = 0; step < 3; step++) {
      await page.keyboard.press('ArrowRight');
    }
    await expect(page.getByTestId('weapon-wpn_seeker')).toHaveAttribute('data-focused', 'true');
    await page.keyboard.press('ArrowRight');
    await expect(page.getByTestId('weapon-wpn_flamer')).toHaveAttribute('data-focused', 'true');

    // Press E repeatedly on wpn_flamer to cycle pinned preview up to Lv 6!
    for (let lv = 1; lv <= 6; lv++) {
      await page.keyboard.press('KeyE');
    }
    await expect(page.getByTestId('preview-wpn_flamer')).toContainText(/LV\s*6/i);

    // Toggle REDUCED FLASH in Options overlay and verify data-reduced-flash="on" propagates to Title DOM!
    await page.getByTestId('open-options').click();
    await expect(page.getByTestId('options-overlay')).toBeVisible();
    await assertNoDocumentOverflow(page);
    await expect(page.getByTestId('title-screen')).toHaveAttribute('data-reduced-flash', 'off');
    await page.getByTestId('options-flash').click();
    await expect(page.getByTestId('title-screen')).toHaveAttribute('data-reduced-flash', 'on');
    await page.getByTestId('options-close').click();
    await expect(page.getByTestId('options-overlay')).toBeHidden();

    collectors.assertClean();
  });

  test('v06-Flamer-Dodge: Launching sortie with wpn_flamer renders live combat (0 errors) & holding Shift activates HUD DODGE pill', async ({
    page,
  }) => {
    const collectors = attachStrictCollectors(page);
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto('/');
    await page.waitForFunction(() => Boolean(window.__fireSharkerDebug));

    // Launch directly from Flight Deck via FLAMER card!
    await page.getByTestId('weapon-wpn_flamer').click();
    await page.waitForSelector(COMBAT_CANVAS, { timeout: 10_000 });
    await page.waitForFunction(() => (window.__fireSharkerDebug?.getSnapshot().tick ?? 0) >= 8, undefined, {
      timeout: 10_000,
    });
    await expect(page.getByTestId('hud-weapon-p1')).toHaveText('FLAMER');
    await expect(page.getByTestId('hud-focus-p1')).toHaveCount(0);

    // Fire + hold Shift (Precision Dodge) -> live combat fires Flamer & activates HUD DODGE pill cleanly!
    await page.keyboard.down('KeyZ');
    await page.keyboard.down('ShiftLeft');
    await expect(page.getByTestId('hud-focus-p1')).toBeVisible({ timeout: 5_000 });
    await expect(page.getByTestId('hud-focus-p1')).toContainText('DODGE');
    await expect(page.getByTestId('hud-pilot-p1')).toHaveAttribute('data-focus', 'on');
    await page.waitForTimeout(220);

    // Release Shift -> DODGE pill clears cleanly!
    await page.keyboard.up('ShiftLeft');
    await page.keyboard.up('KeyZ');
    await expect(page.getByTestId('hud-focus-p1')).toHaveCount(0, { timeout: 5_000 });
    await expect(page.getByTestId('hud-pilot-p1')).toHaveAttribute('data-focus', 'off');

    collectors.assertClean();
  });

  test('v04-P2: 3-Tab Mirror Hangar & Free Contracts (1280x720 zero-scroll, Salvage airframe unlock, Mirror persistence & 0-fee contracts)', async ({
    page,
  }) => {
    const collectors = attachStrictCollectors(page);

    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto('/');
    await page.waitForFunction(() => Boolean(window.__fireSharkerDebug));

    // Seed V3 save with 1,200 Salvage so we can unlock Valkyrie (300), Dual Hardpoint (150), Rerolls (150), and test Contracts.
    await page.evaluate(async () => {
      await window.__fireSharkerDebug!.seedSaveForTest({
        salvage: 1_200,
      });
    });

    await page.getByTestId('open-hangar').click();
    await expect(page.getByTestId('hangar-screen')).toBeVisible();
    await waitForLayoutFrames(page, 2);
    await assertNoDocumentOverflow(page);
    await assertMinVisibleFontSize(page, 11);

    // Verify exact 3 tabs exist and no retired V2 tabs exist.
    await expect(page.getByTestId('hangar-tab-loadout')).toBeVisible();
    await expect(page.getByTestId('hangar-tab-tech_tree')).toBeVisible();
    await expect(page.getByTestId('hangar-tab-squadron')).toBeVisible();
    await expect(page.getByTestId('hangar-tab-evolutions')).toHaveCount(0);
    await expect(page.getByTestId('hangar-tab-modules')).toHaveCount(0);
    await expect(page.getByTestId('hangar-tab-blueprints')).toHaveCount(0);
    await expect(page.getByTestId('hangar-tab-mastery')).toHaveCount(0);

    // 1. LOADOUT: Single focused weapon (no Secondary section); direct Salvage unlock for Valkyrie (300 Salvage).
    await expect(page.getByTestId('secondary-locked-banner')).toHaveCount(0);
    await page.getByTestId('airframe-chassis_interceptor').click();
    await page.waitForFunction(
      () => {
        const s = window.__fireSharkerDebug?.getSnapshot().saveV3;
        return Boolean(
          s &&
            s.unlockedAirframes.includes('chassis_interceptor') &&
            s.p1Loadout.airframeId === 'chassis_interceptor' &&
            s.salvage === 900,
        );
      },
      undefined,
      { timeout: 5_000 },
    );
    await page.getByTestId('primary-wpn_seeker').click();
    await expect(page.getByTestId('primary-wpn_seeker')).toHaveAttribute('aria-pressed', 'true');

    // 2. TECH TREE: Upgrade mirror_graze_collector (150) & mirror_rerolls (150) -> verify Salvage 900 -> 600.
    await page.getByTestId('hangar-tab-tech_tree').click();
    await expect(page.getByTestId('panel-tech_tree')).toBeVisible();
    await waitForLayoutFrames(page, 2);
    await assertNoDocumentOverflow(page);

    await page.getByTestId('upgrade-mirror_graze_collector').click();
    await expect(page.getByTestId('mirror-node-mirror_graze_collector')).toHaveAttribute('data-rank', '1');
    await page.getByTestId('upgrade-mirror_rerolls').click();
    await expect(page.getByTestId('mirror-node-mirror_rerolls')).toHaveAttribute('data-rank', '1');

    // 3. SQUADRON: Liveries + FREE Opt-In Bounty Contracts (0 Salvage deducted on arm/unarm!).
    await page.getByTestId('hangar-tab-squadron').click();
    await expect(page.getByTestId('panel-squadron')).toBeVisible();
    await expect(page.getByTestId('squadron-pane-liveries')).toBeVisible();
    await assertNoDocumentOverflow(page);

    await page.getByTestId('squadron-subtab-contracts').click();
    await expect(page.getByTestId('squadron-pane-contracts')).toBeVisible();
    await waitForLayoutFrames(page, 2);
    await assertNoDocumentOverflow(page);

    const salvageBeforeContract = await page.evaluate(() => window.__fireSharkerDebug!.getSnapshot().saveV3.salvage);
    expect(salvageBeforeContract).toBe(600);

    await page.getByTestId('contract-arm-contract_purist_run').click();
    await expect(page.getByTestId('contract-contract_purist_run')).toHaveAttribute('data-state', 'armed');
    await expect(page.getByTestId('purist-contract-notice')).toBeVisible();
    const salvageAfterArm = await page.evaluate(() => window.__fireSharkerDebug!.getSnapshot().saveV3.salvage);
    expect(salvageAfterArm, 'free contract arm must deduct 0 Salvage').toBe(600);

    // Disarm / unarm freely with 0 fee!
    await page.getByTestId('contract-clear').click();
    await expect(page.getByTestId('contract-contract_purist_run')).toHaveAttribute('data-state', 'ready');
    const salvageAfterClear = await page.evaluate(() => window.__fireSharkerDebug!.getSnapshot().saveV3.salvage);
    expect(salvageAfterClear).toBe(600);

    // Arm a non-purist contract so reload persistence covers armed contract + Mirror ranks + Airframe + Primary Weapon!
    await page.getByTestId('contract-arm-contract_ghost_flight').click();
    await expect(page.getByTestId('contract-contract_ghost_flight')).toHaveAttribute('data-state', 'armed');
    await page.waitForTimeout(200);

    // Reload browser and confirm all Mirror ranks, Salvage, Airframe, Primary Weapon, and Armed Contract persisted!
    await page.reload();
    await page.waitForFunction(() => Boolean(window.__fireSharkerDebug));
    const persisted = await page.evaluate(() => {
      const s = window.__fireSharkerDebug!.getSnapshot().saveV3;
      return {
        salvage: s.salvage,
        grazeCollector: s.mirrorRanks.mirror_graze_collector,
        rerolls: s.mirrorRanks.mirror_rerolls,
        airframeId: s.p1Loadout.airframeId,
        primaryWeaponId: s.p1Loadout.primaryWeaponId,
        secondaryWeaponId: s.p1Loadout.secondaryWeaponId,
        armedContract: s.contracts.armedId,
      };
    });
    expect(persisted).toEqual({
      salvage: 600,
      grazeCollector: 1,
      rerolls: 1,
      airframeId: 'chassis_interceptor',
      primaryWeaponId: 'wpn_seeker',
      secondaryWeaponId: null,
      armedContract: 'contract_ghost_flight',
    });

    collectors.assertClean();
  });

  test('v04-P3: Clean Settings-Preserving V2->V3 IndexedDB Upgrade (backup_v2 created, legacy checkpoint retired, settings verbatim)', async ({
    page,
  }) => {
    const collectors = attachStrictCollectors(page);

    // Serve a same-origin inert seed page so no app connection holds fire_sharker_db open while seeding DB-v2!
    await page.route('**/__seed_idb_v2', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'text/html',
        body: '<!doctype html><html><body>IDB v2 seed</body></html>',
      }),
    );

    await page.goto('/__seed_idb_v2');

    await page.evaluate(async () => {
      const DB_NAME = 'fire_sharker_db';
      const STORE = 'records';
      await new Promise<void>((resolve, reject) => {
        const del = indexedDB.deleteDatabase(DB_NAME);
        del.onsuccess = () => resolve();
        del.onerror = () => reject(del.error);
        del.onblocked = () => resolve();
      });

      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const req = indexedDB.open(DB_NAME, 2);
        req.onupgradeneeded = () => {
          if (!req.result.objectStoreNames.contains(STORE)) {
            req.result.createObjectStore(STORE);
          }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });

      const legacyV2Save = {
        schemaVersion: 2,
        updatedAtIso: '2026-06-01T00:00:00.000Z',
        writerBuild: '1.0.0',
        salvage: 4_321,
        squadronXp: 3_500,
        squadronRank: 6,
        techTier: 3,
        blueprintFragments: 9,
        secondaryHardpointUnlocked: true,
        unlockedAirframes: ['chassis_balanced', 'chassis_interceptor', 'chassis_phantom'],
        unlockedWeapons: ['wpn_spread', 'wpn_flame', 'wpn_beam'],
        unlockedEvolutions: ['evol_flame_backdraft'],
        unlockedBlueprints: ['bp_mod_shield_graze_siphon'],
        ownedModules: {},
        clearedBossIds: ['boss_s1_colossus', 'boss_s2_dreadnought'],
        reachedBossIds: ['boss_s1_colossus', 'boss_s2_dreadnought'],
        unlockedBossPractice: ['boss_s1_colossus'],
        unlockedActCiphers: 2,
        threatRankUnlocked: true,
        maxThreatCleared: 2,
        settledRunIds: ['legacy_v2_run_1'],
        coopModeEnabled: false,
        settings: {
          masterVolume: 0.4,
          musicVolume: 0.3,
          sfxVolume: 0.6,
          muted: false,
          defaultAutofire: true,
          alwaysShowHitbox: true,
          reducedFlash: true,
          screenShake: 'reduced',
          graphicsQuality: 'balanced',
          displayScaleMode: 'integer',
          audioAlertBanners: true,
          colorBlindMode: 'deuteranopia',
          stickDeadzone: 0.25,
          keyBindings: {
            moveUp: ['KeyI'],
            moveDown: ['KeyK'],
            moveLeft: ['KeyJ'],
            moveRight: ['KeyL'],
            fire: ['KeyZ'],
            focus: ['ShiftLeft'],
            bomb: ['KeyX'],
            swap: ['KeyC'],
            active: ['KeyV'],
            autofireToggle: ['KeyF'],
          },
        },
      };

      const legacyV2Checkpoint = {
        schemaVersion: 2,
        ownerRunId: 'legacy_cp_run_1',
        runId: 'legacy_cp_run_1',
        savedAtIso: '2026-06-01T00:00:00.000Z',
        simSchemaVersion: 3,
        contentHash: 0x1234,
        paidThroughSector: 1,
        mode: 'solo',
        nextSectorId: 'sec_2_azure_armada',
        seed: 42,
      };

      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE, 'readwrite');
        const store = tx.objectStore(STORE);
        store.put(legacyV2Save, 'squadron_save');
        store.put(legacyV2Checkpoint, 'run_checkpoint');
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
      db.close();
    });

    // Boot live production app -> triggers atomic IDB DB-v2 -> DB-v3 upgrade!
    await page.goto('/');
    await page.waitForFunction(() => Boolean(window.__fireSharkerDebug));
    await expect(page.getByTestId('title-screen')).toBeVisible();

    const upgraded = await page.evaluate(async () => {
      const snap = window.__fireSharkerDebug!.getSnapshot();
      const persisted = await window.__fireSharkerDebug!.getPersistedSaveForTest();

      // Inspect raw IndexedDB directly to verify DB version === 3, backup_v2 present, and run_checkpoint retired!
      const rawDb = await new Promise<{ version: number; records: Record<string, unknown> }>((resolve, reject) => {
        const req = indexedDB.open('fire_sharker_db');
        req.onsuccess = () => {
          const db = req.result;
          const records: Record<string, unknown> = {};
          const tx = db.transaction('records', 'readonly');
          const store = tx.objectStore('records');
          for (const key of ['squadron_save', 'squadron_save_backup_v2', 'run_checkpoint']) {
            const g = store.get(key);
            g.onsuccess = () => {
              if (g.result !== undefined) records[key] = g.result;
            };
          }
          tx.oncomplete = () => {
            const version = db.version;
            db.close();
            resolve({ version, records });
          };
          tx.onerror = () => {
            db.close();
            reject(tx.error);
          };
        };
        req.onerror = () => reject(req.error);
      });

      return {
        hasResumableCheckpoint: snap.hasResumableCheckpoint,
        saveV3: snap.saveV3,
        persisted,
        rawDb,
      };
    });

    expect(upgraded.rawDb.version).toBe(3);
    expect(upgraded.saveV3.schemaVersion).toBe(3);
    expect(upgraded.persisted?.schemaVersion).toBe(3);
    expect(upgraded.saveV3.salvage).toBe(0);
    expect(upgraded.saveV3.unlockedAirframes).toEqual(['chassis_balanced']);
    expect(upgraded.saveV3.unlockedWeapons).toEqual([
      'wpn_spread',
      'wpn_flame',
      'wpn_beam',
      'wpn_seeker',
      'wpn_flamer',
    ]);
    expect(upgraded.saveV3.settledRunIds).toEqual([]);

    // Custom user settings preserved verbatim across V2 -> V3 reset!
    expect(upgraded.saveV3.settings.reducedFlash).toBe(true);
    expect(upgraded.saveV3.settings.audioAlertBanners).toBe(true);
    expect(upgraded.saveV3.settings.masterVolume).toBe(0.4);
    expect(upgraded.saveV3.settings.musicVolume).toBe(0.3);
    expect(upgraded.saveV3.settings.sfxVolume).toBe(0.6);
    expect(upgraded.saveV3.settings.colorBlindMode).toBe('deuteranopia');
    expect(upgraded.saveV3.settings.graphicsQuality).toBe('balanced');
    expect(upgraded.saveV3.settings.displayScaleMode).toBe('integer');
    expect(upgraded.saveV3.settings.alwaysShowHitbox).toBe(true);
    expect(upgraded.saveV3.settings.defaultAutofire).toBe(true);
    expect(upgraded.saveV3.settings.keyBindings.moveUp).toEqual(['KeyI']);
    expect(upgraded.saveV3.settings.keyBindings.autofireToggle).toEqual(['KeyF']);

    // Preserved settings reflected immediately on Title DOM!
    await expect(page.getByTestId('title-screen')).toHaveAttribute('data-reduced-flash', 'on');
    await expect(page.getByTestId('title-screen')).toHaveAttribute('data-cvd', 'deuteranopia');

    // Legacy checkpoint retired and raw V2 save backed up atomically in squadron_save_backup_v2!
    expect(upgraded.hasResumableCheckpoint).toBe(false);
    await expect(page.getByTestId('resume-checkpoint')).toHaveCount(0);
    expect(upgraded.rawDb.records.run_checkpoint).toBeUndefined();
    expect(upgraded.rawDb.records.squadron_save_backup_v2).toMatchObject({
      schemaVersion: 2,
      salvage: 4_321,
    });

    collectors.assertClean();
  });

  test('v04-P4: In-Run Hades Buildcraft (2 P -> Lv 2, Lv 6 Pom Overcharge, Solo & 2P Dual-Pane Draft <= 572px, Zero Hit/Death Power Loss)', async ({
    page,
    browserName,
  }) => {
    test.skip(browserName !== 'chromium', 'Live WebGL2 combat buildcraft & 2P picker layout verified on Chromium');
    test.setTimeout(90_000);
    const collectors = attachStrictCollectors(page);

    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto('/');
    await page.waitForFunction(() => Boolean(window.__fireSharkerDebug));

    // 1. Solo wpn_seeker: 2 P -> Lv 2, then Lv 6 Pom Overcharge (3 surplus P -> Boon rank +1), then Zero Hit/Death Power Loss!
    await page.evaluate(() => {
      window.__fireSharkerDebug!.startDirectCombat({
        mode: 'solo',
        weapon: 'wpn_seeker',
        startWeaponLevel: 1,
        seed: 0x4041,
      });
    });
    await page.waitForSelector(COMBAT_CANVAS, { timeout: 10_000 });
    await page.waitForFunction(() => (window.__fireSharkerDebug?.getSnapshot().tick ?? 0) >= 6, undefined, {
      timeout: 5_000,
    });

    const injectPowerAtP1 = async (): Promise<void> => {
      await page.evaluate(() => {
        const w = window.__fireSharkerDebug!.getWorldState()!;
        const p1 = w.players[0];
        const slot = w.pools.pickups.find((pk) => !pk.active)!;
        slot.active = true;
        slot.uid = w.nextUid++;
        slot.kind = 'power';
        slot.x = p1.x;
        slot.y = p1.y;
        slot.vx = 0;
        slot.vy = 0;
        slot.value = 1;
        slot.ageTicks = 0;
        slot.magnetizedBy = -1;
      });
    };

    // 1st P -> Lv 1 -> Lv 2! (v0.5 P_ICONS_FOR_NEXT_TIER = [1, 2, 3, 4, 5])
    await injectPowerAtP1();
    await page.waitForFunction(
      () => window.__fireSharkerDebug?.getSnapshot().pilots[0].weaponLevel === 2,
      undefined,
      { timeout: 5_000 },
    );
    // 2nd P -> stays Lv 2, pProgress === 1/2
    await injectPowerAtP1();
    await page.waitForFunction(
      () => {
        const p = window.__fireSharkerDebug?.getSnapshot().pilots[0];
        return p !== undefined && p.weaponLevel === 2 && p.pProgress === 1;
      },
      undefined,
      { timeout: 5_000 },
    );
    // 3rd P -> Lv 2 -> Lv 3!
    await injectPowerAtP1();
    await page.waitForFunction(
      () => window.__fireSharkerDebug?.getSnapshot().pilots[0].weaponLevel === 3,
      undefined,
      { timeout: 5_000 },
    );

    // Promote P1 to Lv 6 with 1 Boon & 1 Hammer, then collect 3 surplus P -> Pom Overcharge upgrades Boon rank 1 -> 2!
    await page.evaluate(() => {
      const w = window.__fireSharkerDebug!.getWorldState()!;
      const p1 = w.players[0];
      p1.weaponLevel = 6;
      p1.pProgress = 0;
      p1.surplusPCount = 0;
      p1.iFrames = 600;
      p1.hammers.push({ weaponId: 'wpn_seeker', hammerId: 'ham1_seeker_macross' });
      p1.boons.push({ boonId: 'boon_volt_supercharge', rarity: 'common', rank: 1 });
    });

    await injectPowerAtP1();
    await page.waitForFunction(
      () => window.__fireSharkerDebug?.getSnapshot().pilots[0].build.surplusPCount === 1,
      undefined,
      { timeout: 5_000 },
    );
    await expect(page.getByTestId('hud-pom-p1')).toHaveAttribute('data-surplus', '1');

    await injectPowerAtP1();
    await page.waitForFunction(
      () => window.__fireSharkerDebug?.getSnapshot().pilots[0].build.surplusPCount === 2,
      undefined,
      { timeout: 5_000 },
    );

    await injectPowerAtP1();
    await page.waitForFunction(
      () => {
        const p = window.__fireSharkerDebug?.getSnapshot().pilots[0];
        const boon = p?.boons.find((b) => b.boonId === 'boon_volt_supercharge');
        return boon !== undefined && boon.rank === 2 && p?.build.surplusPCount === 0;
      },
      undefined,
      { timeout: 5_000 },
    );

    // Zero Hit / Death Power Loss: set Lv 4 + pProgress 2, shieldCharges 1, lives 3, then force Shield Shatter AND Hull Death!
    await page.evaluate(() => {
      const w = window.__fireSharkerDebug!.getWorldState()!;
      const p1 = w.players[0];
      p1.weaponLevel = 4;
      p1.pProgress = 2;
      p1.shieldCharges = 1;
      p1.lives = 3;
      p1.iFrames = 0;
      const b = w.pools.enemyBullets.find((slot) => !slot.active)!;
      b.active = true;
      b.uid = w.nextUid++;
      b.x = p1.x;
      b.y = p1.y;
      b.vx = 0;
      b.vy = 0;
      b.radiusFx = 1_536;
      b.ordnanceKind = 'none';
      b.isBeam = false;
      b.lengthFx = 0;
      b.telegraphTicks = 0;
      b.ageTicks = 0;
      b.maxAgeTicks = 120;
    });

    await page.waitForFunction(
      () => (window.__fireSharkerDebug?.getSnapshot().pilots[0].stats.shatters ?? 0) >= 1,
      undefined,
      { timeout: 5_000 },
    );

    const afterShatter = await page.evaluate(() => {
      const p = window.__fireSharkerDebug!.getSnapshot().pilots[0];
      return {
        weaponLevel: p.weaponLevel,
        pProgress: p.pProgress,
        hammers: p.build.hammers.length,
        boons: p.boons.length,
        shatters: p.stats.shatters,
        shieldCharges: p.shieldCharges,
      };
    });
    expect(afterShatter.shatters).toBeGreaterThanOrEqual(1);
    expect(afterShatter.shieldCharges).toBe(0);
    expect(afterShatter.weaponLevel, 'zero weapon-level loss on Shield Shatter').toBe(4);
    expect(afterShatter.pProgress, 'zero pProgress loss on Shield Shatter').toBe(2);
    expect(afterShatter.hammers, 'zero Hammer loss on Shield Shatter').toBe(1);
    expect(afterShatter.boons, 'zero Boon loss on Shield Shatter').toBe(1);

    // Clear iFrames and inject lethal bullet -> Hull Death!
    await page.evaluate(() => {
      const w = window.__fireSharkerDebug!.getWorldState()!;
      const p1 = w.players[0];
      p1.shieldCharges = 0;
      p1.iFrames = 0;
      const b = w.pools.enemyBullets.find((slot) => !slot.active)!;
      b.active = true;
      b.uid = w.nextUid++;
      b.x = p1.x;
      b.y = p1.y;
      b.vx = 0;
      b.vy = 0;
      b.radiusFx = 1_536;
      b.ordnanceKind = 'none';
      b.isBeam = false;
      b.lengthFx = 0;
      b.telegraphTicks = 0;
      b.ageTicks = 0;
      b.maxAgeTicks = 120;
    });

    await page.waitForFunction(
      () => (window.__fireSharkerDebug?.getSnapshot().pilots[0].stats.deaths ?? 0) >= 1,
      undefined,
      { timeout: 5_000 },
    );

    const afterDeath = await page.evaluate(() => {
      const p = window.__fireSharkerDebug!.getSnapshot().pilots[0];
      return {
        weaponLevel: p.weaponLevel,
        pProgress: p.pProgress,
        hammers: p.build.hammers.length,
        boons: p.boons.length,
        deaths: p.stats.deaths,
        lives: p.lives,
      };
    });
    expect(afterDeath.deaths).toBeGreaterThanOrEqual(1);
    expect(afterDeath.lives).toBe(2);
    expect(afterDeath.weaponLevel, 'zero weapon-level loss on Hull Death').toBe(4);
    expect(afterDeath.pProgress, 'zero pProgress loss on Hull Death').toBe(2);
    expect(afterDeath.hammers, 'zero Hammer loss on Hull Death').toBe(1);
    expect(afterDeath.boons, 'zero Boon loss on Hull Death').toBe(1);

    // 2. 2P Dual-Pane Boon Draft Picker: <= 572px card height, shared reroll decrements by 1 & only rerolls pressing pilot!
    await page.evaluate(() => {
      window.__fireSharkerDebug!.startDirectCombat({
        mode: 'coop',
        weapon: 'wpn_flamer',
        startWeaponLevel: 3,
        mirrorRanks: { mirror_rerolls: 2 },
        seed: 0x4042,
      });
    });
    await page.waitForSelector(COMBAT_CANVAS, { timeout: 10_000 });
    await page.waitForFunction(() => (window.__fireSharkerDebug?.getSnapshot().tick ?? 0) >= 5, undefined, {
      timeout: 5_000,
    });

    await page.evaluate(() => {
      const w = window.__fireSharkerDebug!.getWorldState()!;
      const p1 = w.players[0];
      const slot = w.pools.pickups.find((pk) => !pk.active)!;
      slot.active = true;
      slot.uid = w.nextUid++;
      slot.kind = 'retrofit_crate';
      slot.x = p1.x;
      slot.y = p1.y;
      slot.vx = 0;
      slot.vy = 0;
      slot.value = 0;
      slot.ageTicks = 0;
      slot.magnetizedBy = -1;
    });

    await expect(page.getByTestId('retrofit-picker')).toBeVisible({ timeout: 5_000 });
    await expect(page.getByTestId('retrofit-picker')).toHaveAttribute('data-mode', 'coop');
    await expect(page.getByTestId('retrofit-dual')).toBeVisible();
    await page.waitForTimeout(450);
    await waitForLayoutFrames(page, 2);

    await assertNoDocumentOverflow(page);
    const pickerHeight = await page.evaluate(() => {
      const card = document.querySelector<HTMLElement>('[data-testid="retrofit-picker"] .fs-modal-card');
      return card ? card.getBoundingClientRect().height : 9999;
    });
    expect(pickerHeight, '2P Dual-Pane Boon Picker card height <= 572 px').toBeLessThanOrEqual(572);

    // Verify shared reroll starts at 2, clicking P1 Reroll drops it to 1 without altering P2's cards!
    await expect(page.getByTestId('shared-rerolls')).toContainText('SHARED REROLLS: 2');
    const beforeReroll = await page.evaluate(() => {
      const offer = window.__fireSharkerDebug!.getSnapshot().draftOffer;
      return {
        p1: offer.options[0].map((o) => o.id),
        p2: offer.options[1].map((o) => o.id),
      };
    });

    await page.getByTestId('retrofit-reroll-p1').click();
    await expect(page.getByTestId('shared-rerolls')).toContainText('SHARED REROLLS: 1', { timeout: 5_000 });
    const afterReroll = await page.evaluate(() => {
      const offer = window.__fireSharkerDebug!.getSnapshot().draftOffer;
      return {
        p1: offer.options[0].map((o) => o.id),
        p2: offer.options[1].map((o) => o.id),
      };
    });
    expect(afterReroll.p2, 'P1 reroll must leave P2 cards untouched').toEqual(beforeReroll.p2);
    expect(afterReroll.p1).not.toEqual(beforeReroll.p1);

    // Both pilots confirm picks -> combat resumes cleanly with Boons applied!
    await page.getByTestId('retrofit-p1-option-0').click();
    await page.getByTestId('retrofit-p2-option-0').click();
    await expect(page.getByTestId('retrofit-picker')).toBeHidden({ timeout: 5_000 });

    const coopPostDraft = await page.evaluate(() => {
      const snap = window.__fireSharkerDebug!.getSnapshot();
      return {
        phase: snap.phase,
        p1Boons: snap.pilots[0].boons.length,
        p2Boons: snap.pilots[1].boons.length,
      };
    });
    expect(coopPostDraft.phase).toBe('Playing');
    expect(coopPostDraft.p1Boons).toBeGreaterThanOrEqual(1);
    expect(coopPostDraft.p2Boons).toBeGreaterThanOrEqual(1);

    collectors.assertClean();
  });

  test('v04-P5: Drop-In (PAR_BUILD_BY_SECTOR Act III) & Boss Practice Immediate Phases 1..3 + Zero Save/Checkpoint Impact on Abort & Victory', async ({
    page,
    browserName,
  }) => {
    test.skip(browserName !== 'chromium', 'Drop-In & Boss Practice live combat verification runs on Chromium');
    test.setTimeout(90_000);
    const collectors = attachStrictCollectors(page);

    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto('/');
    await page.waitForFunction(() => Boolean(window.__fireSharkerDebug));

    // Seed V3 save with ONLY reached boss_s3_rail_fortress (0 cleared!) + Act III cipher + banked Campaign checkpoint.
    // Proves Boss Practice unlocks ALL Phases 1..3 IMMEDIATELY on first boss reach with par-floored Lv 4..6!
    await page.evaluate(async () => {
      await window.__fireSharkerDebug!.seedSaveForTest(
        {
          salvage: 777,
          unlockedActCiphers: 2,
          reachedBossIds: ['boss_s3_rail_fortress'],
          unlockedBossPractice: ['boss_s3_rail_fortress'],
          clearedBossIds: [],
        },
        { seedCheckpointSectorId: 'sec_2_azure_armada' },
      );
    });

    await page.reload();
    await page.waitForFunction(() => Boolean(window.__fireSharkerDebug));
    await expect(page.getByTestId('resume-checkpoint')).toBeVisible();

    const saveBeforePractice = await page.evaluate(async () =>
      JSON.stringify(await window.__fireSharkerDebug!.getPersistedSaveForTest()),
    );

    // 1. Boss Practice: S3 Rail-Fortress unlocked on reach -> Phases 1, 2, 3 ALL enabled; weapon levels par-floored at Lv 5..6!
    await page.getByTestId('sortie-type-boss_practice').click();
    await expect(page.getByTestId('practice-boss-boss_s3_rail_fortress')).toBeVisible();
    await expect(page.getByTestId('practice-phase-1')).toBeEnabled();
    await expect(page.getByTestId('practice-phase-2')).toBeEnabled();
    await expect(page.getByTestId('practice-phase-3')).toBeEnabled();
    await expect(page.getByTestId('practice-lv-4')).toHaveCount(0);
    await expect(page.getByTestId('practice-lv-5')).toBeEnabled();
    await expect(page.getByTestId('practice-lv-6')).toBeEnabled();
    await expect(page.getByTestId('practice-par-badge')).toHaveText('PAR LV 5');

    // Launch Boss Practice Phase 3 at Lv 5 -> complete 5-draft S3 par queue -> ABORT to Hangar -> verify save & checkpoint untouched!
    await page.getByTestId('practice-phase-3').click();
    await page.getByTestId('practice-lv-5').click();
    await page.getByTestId('weapon-wpn_flamer').click();

    await expect(page.getByTestId('retrofit-picker')).toBeVisible({ timeout: 10_000 });
    for (let step = 1; step <= 5; step++) {
      await expect(page.getByTestId('retrofit-draft-progress')).toHaveText(`DRAFT ${step}/5`, { timeout: 5_000 });
      await page.getByTestId('retrofit-option-0').click();
    }
    await expect(page.getByTestId('retrofit-picker')).toBeHidden({ timeout: 5_000 });
    await page.waitForSelector(COMBAT_CANVAS, { timeout: 10_000 });
    await page.waitForFunction(
      () => {
        const w = window.__fireSharkerDebug?.getWorldState();
        return Boolean(w && w.boss.active && w.boss.phaseIndex === 2 && w.players[0].weaponLevel === 5);
      },
      undefined,
      { timeout: 15_000 },
    );

    // Abort mid-practice -> back to Hangar -> back to Title -> verify save byte-identical & checkpoint intact!
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('pause-overlay')).toBeVisible({ timeout: 5_000 });
    await page.getByTestId('pause-abort').click();
    await expect(page.getByTestId('pause-confirm')).toBeVisible({ timeout: 5_000 });
    await page.getByTestId('pause-confirm-yes').click();
    await expect(page.getByTestId('hangar-screen')).toBeVisible({ timeout: 10_000 });
    await page.getByTestId('hangar-back').click();
    await expect(page.getByTestId('title-screen')).toBeVisible({ timeout: 5_000 });

    const saveAfterAbort = await page.evaluate(async () =>
      JSON.stringify(await window.__fireSharkerDebug!.getPersistedSaveForTest()),
    );
    expect(saveAfterAbort, 'Boss Practice abort must leave persisted V3 save 100% untouched').toBe(saveBeforePractice);
    await expect(page.getByTestId('resume-checkpoint')).toBeVisible();

    // 2. Act III Drop-In (PAR_BUILD_BY_SECTOR[4]): Lv 5, 4 pips, maxWeaponLevel === 6, 9-draft queue!
    await page.getByTestId('sortie-type-drop_in').click();
    await page.getByTestId('dropin-act-3').click();
    await page.getByTestId('weapon-wpn_seeker').click();

    await expect(page.getByTestId('retrofit-picker')).toBeVisible({ timeout: 10_000 });
    for (let step = 1; step <= 9; step++) {
      await expect(page.getByTestId('retrofit-draft-progress')).toHaveText(`DRAFT ${step}/9`, { timeout: 5_000 });
      await page.getByTestId('retrofit-option-0').click();
    }
    await expect(page.getByTestId('retrofit-picker')).toBeHidden({ timeout: 5_000 });
    await page.waitForSelector(COMBAT_CANVAS, { timeout: 10_000 });
    await page.waitForFunction(() => (window.__fireSharkerDebug?.getSnapshot().tick ?? 0) >= 8, undefined, {
      timeout: 10_000,
    });

    const dropInState = await page.evaluate(() => {
      const snap = window.__fireSharkerDebug!.getSnapshot();
      return {
        sectorId: snap.sectorId,
        weaponLevel: snap.pilots[0].weaponLevel,
        pProgress: snap.pilots[0].pProgress,
        maxWeaponLevel: snap.pilots[0].maxWeaponLevel,
        hammers: snap.pilots[0].build.hammers.length,
      };
    });
    expect(dropInState).toEqual({
      sectorId: 'sec_5_frostbound_perimeter',
      weaponLevel: 6,
      pProgress: 0,
      maxWeaponLevel: 6,
      hammers: 2,
    });

    collectors.assertClean();
  });

  test('v04-P6: S2-S6 Overhaul, S5 Cryo Chill, S6 Otakebi, WARNING! Banner (+ audioAlertBanners & reducedFlash) & 180t Victory Dance', async ({
    page,
    browserName,
  }) => {
    test.skip(browserName !== 'chromium', 'WebGL2 biome, VRAM, banner & Victory Dance gates run on Chromium');
    test.setTimeout(120_000);
    const collectors = attachStrictCollectors(page);

    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto('/?debug=1');
    await page.waitForFunction(() => Boolean(window.__fireSharkerDebug));

    // Enable audioAlertBanners so [KLAXON] / [FANFARE] accessible captions appear alongside banners!
    await page.evaluate(async () => {
      const dbg = window.__fireSharkerDebug!;
      await dbg.seedSaveForTest({
        settings: {
          ...dbg.getSnapshot().saveV3.settings,
          audioAlertBanners: true,
          reducedFlash: false,
        },
      });
    });

    const checkVramAndBoot = async (sectorId: SectorId, segmentIndex: number, weapon: 'wpn_seeker' | 'wpn_flamer', seed: number) => {
      await page.evaluate(
        ({ sectorId: sId, segmentIndex: seg, weapon: wpn, seed: s }) => {
          window.__fireSharkerDebug!.startDirectCombat({
            mode: 'solo',
            weapon: wpn,
            startWeaponLevel: 4,
            sectorId: sId,
            segmentIndex: seg,
            seed: s,
          });
        },
        { sectorId, segmentIndex, weapon, seed },
      );
      await page.waitForSelector(COMBAT_CANVAS, { timeout: 10_000 });
      await page.waitForFunction(
        (expectedSector) => {
          const dbg = window.__fireSharkerDebug;
          const w = dbg?.getWorldState();
          const d = dbg?.getRenderDiagnostics();
          return Boolean(w && d && w.timeline.sectorId === expectedSector && d.activeSectorId === expectedSector && w.tick >= 16);
        },
        sectorId,
        { timeout: 15_000 },
      );
      const diag = await page.evaluate(() => window.__fireSharkerDebug!.getRenderDiagnostics());
      expect(diag.shaderFallback, `${sectorId} shaderFallback`).toBe(false);
      expect(diag.atlasVramBytes, `${sectorId} atlas VRAM <= 10 MB`).toBeLessThanOrEqual(MAX_ATLAS_VRAM_BYTES);
      expect(diag.totalVramBytes, `${sectorId} total VRAM <= 22 MB`).toBeLessThanOrEqual(MAX_TOTAL_VRAM_BYTES);
      return diag;
    };

    // 1. Live browser boot of S2 Ocean (with shimmer), S3 Foundry, S4 Dune
    await checkVramAndBoot('sec_2_azure_armada', 0, 'wpn_seeker', 0x4602);
    await checkVramAndBoot('sec_3_foundry_rail', 0, 'wpn_flamer', 0x4603);
    await checkVramAndBoot('sec_4_scorched_dune', 0, 'wpn_seeker', 0x4604);

    // 2. S5 Arctic + live cryo_zone chill debuff (CHILLED HUD badge)
    await checkVramAndBoot('sec_5_frostbound_perimeter', 0, 'wpn_flamer', 0x4605);
    await page.evaluate(() => {
      const w = window.__fireSharkerDebug!.getWorldState()!;
      const p1 = w.players[0];
      p1.iFrames = 0;
      const hz = w.pools.hazards.find((h) => !h.active)!;
      hz.active = true;
      hz.uid = w.nextUid++;
      hz.kind = 'cryo_zone';
      hz.shape = 'circle';
      hz.x = p1.x;
      hz.y = p1.y;
      hz.radiusFx = 48 * 256;
      hz.halfWFx = 0;
      hz.halfHFx = 0;
      hz.telegraphTicks = 0;
      hz.remainingTicks = 180;
    });
    await expect(page.getByTestId('hud-chilled-p1')).toBeVisible({ timeout: 5_000 });
    await expect(page.getByTestId('hud-chilled-p1')).toContainText(/CHILLED/i);

    // 3. S6 Sky Citadel Boss (Otakebi): WARNING! banner + [KLAXON] caption + reducedFlash strobe suppression + airBossVisibleSprites > 0!
    await page.evaluate(() => {
      window.__fireSharkerDebug!.startDirectCombat({
        mode: 'solo',
        weapon: 'wpn_flamer',
        startWeaponLevel: 6,
        sectorId: 'sec_6_sky_citadel',
        segmentIndex: 7,
        seed: 0x4606,
      });
    });
    await page.waitForSelector(COMBAT_CANVAS, { timeout: 10_000 });

    // During boss entry (120t), WARNING! banner & [KLAXON] audio caption are visible!
    const warningBanner = page.locator('[data-testid="hud-banner"][data-banner-kind="boss_warning"]');
    await expect(warningBanner).toBeVisible({ timeout: 10_000 });
    await expect(page.getByTestId('hud-audio-caption')).toContainText(/KLAXON/i);

    // Enable reducedFlash -> verify data-reduced-flash="on" & CSS strobe animation suppressed!
    // Re-trigger reducedFlash immediately while WARNING! banner is visible so assertion never skips!
    await page.evaluate(async () => {
      const dbg = window.__fireSharkerDebug!;
      await dbg.seedSaveForTest({
        settings: {
          ...dbg.getSnapshot().saveV3.settings,
          reducedFlash: true,
          audioAlertBanners: true,
        },
      });
    });
    await waitForLayoutFrames(page, 2);
    const flashCheck = await page.evaluate(() => {
      const root = document.querySelector<HTMLElement>('[data-reduced-flash]');
      const warn = document.querySelector<HTMLElement>('.fs-boss-warning');
      const warnText = document.querySelector<HTMLElement>('.fs-boss-warning-text');
      return {
        attr: root?.getAttribute('data-reduced-flash') ?? null,
        animName: warn ? window.getComputedStyle(warn).animationName : null,
        textAnimName: warnText ? window.getComputedStyle(warnText).animationName : null,
      };
    });
    expect(flashCheck.attr).toBe('on');
    expect(flashCheck.animName, 'boss warning banner must be mounted when checking reducedFlash').toBe('none');
    expect(flashCheck.textAnimName, 'boss warning text pulse must be suppressed under reducedFlash').toBe('none');

    // Wait for Otakebi entry to finish -> verify airBossVisibleSprites > 0 and VRAM within budget!
    await page.waitForFunction(
      () => {
        const w = window.__fireSharkerDebug?.getWorldState();
        return Boolean(w && w.boss.active && w.boss.entryRemainingTicks === 0);
      },
      undefined,
      { timeout: 15_000 },
    );
    const s6Diag = await page.evaluate(() => window.__fireSharkerDebug!.getRenderDiagnostics());
    expect(s6Diag.airBossVisibleSprites, 'S6 Airborne Otakebi visible on L3_AirBoss').toBeGreaterThan(0);
    expect(s6Diag.atlasVramBytes).toBeLessThanOrEqual(MAX_ATLAS_VRAM_BYTES);
    expect(s6Diag.totalVramBytes).toBeLessThanOrEqual(MAX_TOTAL_VRAM_BYTES);

    // 4. Defeat Otakebi across Phases 1 -> 2 -> 3 to trigger the real 180-tick Plane Victory Dance!
    await page.evaluate(() => {
      const w = window.__fireSharkerDebug!.getWorldState()!;
      w.players[0].iFrames = 900;
      for (const e of w.pools.enemies) {
        if (e.active && e.bossPartId !== null) e.hpSub = 0;
      }
    });
    await page.waitForFunction(
      () => {
        const w = window.__fireSharkerDebug?.getWorldState();
        return Boolean(w && w.boss.active && w.boss.phaseIndex >= 1);
      },
      undefined,
      { timeout: 10_000 },
    );
    await page.evaluate(() => {
      const w = window.__fireSharkerDebug!.getWorldState()!;
      for (const e of w.pools.enemies) {
        if (e.active && e.bossPartId !== null) e.hpSub = 0;
      }
    });
    await page.waitForFunction(
      () => {
        const w = window.__fireSharkerDebug?.getWorldState();
        return Boolean(w && w.boss.active && w.boss.phaseIndex >= 2);
      },
      undefined,
      { timeout: 10_000 },
    );
    await page.evaluate(() => {
      const w = window.__fireSharkerDebug!.getWorldState()!;
      for (const e of w.pools.enemies) {
        if (e.active && e.bossPartId !== null) e.hpSub = 0;
      }
    });

    // Wait for 180t Victory Dance to enter autopilot lock window (`sectorClearGraceTicks <= 112`)!
    await page.waitForFunction(
      () => {
        const w = window.__fireSharkerDebug?.getWorldState();
        return Boolean(w && w.boss.defeated && w.timeline.sectorClearGraceTicks > 0 && w.timeline.sectorClearGraceTicks <= 112);
      },
      undefined,
      { timeout: 10_000 },
    );

    // Hold ArrowLeft during autopilot lock -> confirm steering is locked (P1 x does NOT move left!) and SECTOR CLEAR banner shows!
    const xAtLock = await page.evaluate(() => window.__fireSharkerDebug!.getWorldState()!.players[0].x);
    await page.evaluate(() => window.__fireSharkerDebug!.dispatchTestKey('ArrowLeft', true));
    await page.waitForFunction(
      () => {
        const w = window.__fireSharkerDebug?.getWorldState();
        return Boolean(w && (w.phase === 'Victory' || w.timeline.sectorClearGraceTicks <= 50));
      },
      undefined,
      { timeout: 10_000 },
    );
    const xDuringLock = await page.evaluate(() => window.__fireSharkerDebug!.getWorldState()!.players[0].x);
    await page.evaluate(() => window.__fireSharkerDebug!.dispatchTestKey('ArrowLeft', false));
    expect(Math.abs(xDuringLock - xAtLock), 'Victory Dance autopilot lock ignores left input').toBeLessThanOrEqual(
      FX_SCALE,
    );

    // Victory Dance completes cleanly into Victory Debrief!
    await expect(page.getByTestId('debrief-overlay')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId('debrief-outcome')).toHaveAttribute('data-outcome', 'victory');

    collectors.assertClean();
  });
});
