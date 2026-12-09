import { test, expect, type Page } from '@playwright/test';
import type { SectorId } from '../../src/content/types';
import { WEAPON_PLANE_ORDER, WEAPON_PLANES } from '../../src/content/weaponPlanes';

const COMBAT_CANVAS = '[data-testid="playfield-mount"] canvas';
/** v0.8 §4 envelope (`ATLAS_VRAM_BUDGET_BYTES` / `TOTAL_VRAM_BUDGET_BYTES`); flag-off sentinels 12 / 24 MB (MERGE_REVIEW P2-6). */
const MAX_ATLAS_VRAM_BYTES = 64 * 1024 * 1024;
const MAX_TOTAL_VRAM_BYTES = 128 * 1024 * 1024;
const FLAG_OFF_MAX_ATLAS_VRAM_BYTES = 12 * 1024 * 1024;
const FLAG_OFF_MAX_TOTAL_VRAM_BYTES = 24 * 1024 * 1024;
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

test.describe('v0.4 Playtest Overhaul — v0.7 Pure-Arcade E2E Pillars (Chromium & Firefox)', () => {
  test('v04-P1: 5-Plane Flight Deck (1280x720 zero-scroll, weapon-bound plane cards, chassis rules, keyboard deck nav, zero Hangar & reducedFlash)', async ({
    page,
  }) => {
    const collectors = attachStrictCollectors(page);

    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto('/');
    await page.waitForFunction(() => Boolean(window.__FIRE_SHARKER__));
    await expect(page.getByTestId('title-screen')).toBeVisible();
    await expect(page.getByTestId('flight-deck')).toBeVisible();
    await waitForLayoutFrames(page, 2);

    await assertNoDocumentOverflow(page);
    await assertMinVisibleFontSize(page, 11);

    // All 5 weapon-bound planes flyable from Sortie 1 in a single 5-column horizontal deck.
    const weapons = WEAPON_PLANE_ORDER;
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
      const id = weapons[i]!;
      const plane = WEAPON_PLANES[id];
      const box = cardBoxes[i];
      expect(box, `${id} card present`).not.toBeNull();
      expect(box!.width, `${id} card width`).toBeGreaterThan(150);
      expect(Math.abs(box!.top - cardBoxes[0]!.top), `${id} aligned in single 5-col row (allowing 3px active lift)`).toBeLessThanOrEqual(6);
      if (i > 0) {
        expect(box!.left, `${id} to the right of ${weapons[i - 1]}`).toBeGreaterThan(cardBoxes[i - 1]!.left);
      }
      // Plane identity: callsign + code · pillar, a hue class, a chassis rule badge and a Threat badge row.
      expect(box!.name, `${id} callsign`).toBe(plane.callsign.toUpperCase());
      expect(box!.full, `${id} code + pillar`).toBe(`${plane.code} · ${plane.pillarLabel.toUpperCase()}`);
      expect(box!.cls, `${id} hue class`).toMatch(/\bhue-[a-z]+\b/);
      await expect(page.getByTestId(`chassis-rule-${id}`)).toHaveAttribute('data-rule', plane.chassisRule);
      await expect(page.getByTestId(`threat-badges-${id}`)).toHaveAttribute('data-value', '0');
      await expect(page.getByTestId(`plane-hitbox-${id}`)).toBeVisible();
      await expect(page.getByTestId(`weapon-${id}`)).toBeEnabled();
      await assertInViewport(page, `[data-testid="weapon-${id}"]`, `weapon-${id}`);
    }
    // Volt Wasp has no bomb bay; every other plane has one.
    await expect(page.locator('[data-testid="plane-stats-wpn_seeker"] .is-none')).toHaveText('NO BAY');
    await expect(page.getByTestId('threat-badge-total')).toHaveAttribute('data-value', '0');

    // Zero Hangar: no Hangar bar, Salvage readout, Loadout summary or Open Hangar CTA on the Flight Deck.
    for (const retired of ['hangar-bar', 'title-salvage', 'title-loadout-summary', 'open-hangar', 'hangar-screen']) {
      await expect(page.getByTestId(retired), `${retired} must be gone`).toHaveCount(0);
    }
    const deckText = await page.getByTestId('flight-deck').innerText();
    expect(deckText).not.toMatch(/SALVAGE|HANGAR|MIRROR|LIVER(Y|IES)|CONTRACT/i);

    // Keyboard navigation across all 5 plane cards in the `deck` zone.
    const first = page.getByTestId(`weapon-${weapons[0]!}`);
    await first.focus();
    await expect(first).toHaveAttribute('data-focused', 'true');
    for (let step = 1; step < weapons.length; step++) {
      await page.keyboard.press('ArrowRight');
      await expect(page.getByTestId(`weapon-${weapons[step]!}`)).toHaveAttribute('data-focused', 'true');
    }

    // Toggle REDUCED FLASH in Options overlay and verify data-reduced-flash="on" propagates to Flight Deck DOM!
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
    await page.waitForFunction(() => Boolean(window.__FIRE_SHARKER__));

    // Launch directly from Flight Deck via FLAMER card!
    await page.getByTestId('weapon-wpn_flamer').click();
    await page.waitForSelector(COMBAT_CANVAS, { timeout: 10_000 });
    await page.waitForFunction(() => (window.__FIRE_SHARKER__?.getHud().tick ?? 0) >= 8, undefined, {
      timeout: 10_000,
    });
    await expect(page.getByTestId('hud-weapon-p1')).toHaveText(WEAPON_PLANES.wpn_flamer.pillarLabel.toUpperCase());
    await expect(page.getByTestId('hud-plane-p1')).toHaveText(WEAPON_PLANES.wpn_flamer.callsign.toUpperCase());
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

  test('v04-P2: Flight Deck ProfileSaveV4 persistence (plane pick, 2P mode, Classic campaign, Arcade Pure) across reload & zero Hangar meta', async ({
    page,
  }) => {
    const collectors = attachStrictCollectors(page);
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'getGamepads', { value: () => [], configurable: true });
    });

    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto('/');
    await page.waitForFunction(() => Boolean(window.__FIRE_SHARKER__));
    await expect(page.getByTestId('flight-deck')).toBeVisible();

    const fresh = await page.evaluate(() => window.__FIRE_SHARKER__!.getProfileV4());
    expect(fresh.schemaVersion).toBe(4);
    expect(fresh.coopModeEnabled).toBe(false);
    expect(fresh.lastCampaignMode).toBe('core');
    expect(fresh.arcadePureDefault).toBe(false);
    // Pure arcade profile: no meta-currency / Hangar fields survive in ProfileSaveV4.
    for (const retired of ['salvage', 'mirrorRanks', 'unlockedAirframes', 'contracts', 'equippedLiveries', 'p1Loadout']) {
      expect(Object.prototype.hasOwnProperty.call(fresh, retired), `ProfileSaveV4 must not carry ${retired}`).toBe(false);
    }

    // 1. Plane pick (Flight Deck `selectWeapon` persists lastP1Weapon).
    await page.evaluate(() => window.__FIRE_SHARKER__!.selectWeapon(0, 'wpn_beam'));

    // 2. Classic campaign pill.
    await page.getByTestId('campaign-mode-classic').click();
    await expect(page.getByTestId('campaign-mode-classic')).toHaveClass(/is-active/);

    // 3. Arcade Pure default ON (no Refits, P-levels only).
    await page.getByTestId('arcade-pure-toggle').click();
    await expect(page.getByTestId('arcade-pure-toggle')).toHaveAttribute('aria-checked', 'true');
    await expect(page.getByTestId('arcade-pure-toggle')).toContainText('ARCADE PURE ON');

    // 4. 2P Co-op toggle (warning shown with no pad; launch blocked).
    await page.getByTestId('mode-toggle').click();
    await expect(page.getByTestId('coop-warning')).toBeVisible();
    await expect(page.getByTestId('launch-sortie')).toBeDisabled();
    await waitForLayoutFrames(page, 2);
    await assertNoDocumentOverflow(page);

    // Flush the serialized IndexedDB queue, then reload and confirm every Flight Deck choice persisted.
    const persistedBefore = await page.evaluate(() => window.__FIRE_SHARKER__!.getPersistedProfile());
    expect(persistedBefore?.lastP1Weapon).toBe('wpn_beam');
    await page.reload();
    await page.waitForFunction(() => Boolean(window.__FIRE_SHARKER__));
    await expect(page.getByTestId('flight-deck')).toBeVisible();

    const persisted = await page.evaluate(() => {
      const p = window.__FIRE_SHARKER__!.getHud().profileV4;
      return {
        schemaVersion: p.schemaVersion,
        lastP1Weapon: p.lastP1Weapon,
        coopModeEnabled: p.coopModeEnabled,
        lastCampaignMode: p.lastCampaignMode,
        arcadePureDefault: p.arcadePureDefault,
      };
    });
    expect(persisted).toEqual({
      schemaVersion: 4,
      lastP1Weapon: 'wpn_beam',
      coopModeEnabled: true,
      lastCampaignMode: 'classic',
      arcadePureDefault: true,
    });
    await expect(page.getByTestId('campaign-mode-classic')).toHaveClass(/is-active/);
    await expect(page.getByTestId('arcade-pure-toggle')).toHaveAttribute('aria-checked', 'true');
    await expect(page.getByTestId('mode-toggle')).toHaveAttribute('aria-pressed', 'true');

    collectors.assertClean();
  });

  test('v04-P3: Clean Settings-Preserving V2->V4 IndexedDB Upgrade (legacy squadron_save archived verbatim, legacy checkpoint retired, settings verbatim)', async ({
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

    // Boot live production app -> triggers atomic IDB DB-v2 -> DB-v4 upgrade (profile_v4 extracted)!
    await page.goto('/');
    await page.waitForFunction(() => Boolean(window.__FIRE_SHARKER__));
    await expect(page.getByTestId('title-screen')).toBeVisible();

    const upgraded = await page.evaluate(async () => {
      const snap = window.__FIRE_SHARKER__!.getHud();
      const persisted = await window.__FIRE_SHARKER__!.getPersistedProfile();

      // Inspect raw IndexedDB directly to verify DB version === 4, profile_v4 written alongside the
      // untouched legacy squadron_save archive, and the legacy run_checkpoint retired.
      const rawDb = await new Promise<{ version: number; records: Record<string, unknown> }>((resolve, reject) => {
        const req = indexedDB.open('fire_sharker_db');
        req.onsuccess = () => {
          const db = req.result;
          const records: Record<string, unknown> = {};
          const tx = db.transaction('records', 'readonly');
          const store = tx.objectStore('records');
          for (const key of ['profile_v4', 'squadron_save', 'run_checkpoint']) {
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
        hasCheckpoint: snap.hasCheckpoint,
        runCheckpoint: snap.runCheckpoint,
        upgradeNotice: snap.upgradeNotice,
        profile: snap.profileV4,
        persisted,
        rawDb,
      };
    });

    expect(upgraded.rawDb.version).toBe(4);
    expect(upgraded.profile.schemaVersion).toBe(4);
    expect(upgraded.persisted?.schemaVersion).toBe(4);
    expect(upgraded.rawDb.records.profile_v4).toMatchObject({ schemaVersion: 4 });
    // Boss progress survives the extraction (drives Drop-In / Boss Practice / Threat derivations).
    expect(upgraded.profile.clearedBossIds).toEqual(expect.arrayContaining(['boss_s1_colossus', 'boss_s2_dreadnought']));
    expect(upgraded.profile.reachedBossIds).toEqual(expect.arrayContaining(['boss_s1_colossus', 'boss_s2_dreadnought']));
    // Meta-currency is dropped: nothing Salvage / Airframe / Mirror-shaped leaks into ProfileSaveV4.
    for (const retired of ['salvage', 'squadronXp', 'unlockedAirframes', 'unlockedWeapons', 'unlockedEvolutions', 'unlockedBlueprints']) {
      expect(Object.prototype.hasOwnProperty.call(upgraded.profile, retired), `ProfileSaveV4 must not carry ${retired}`).toBe(false);
    }

    // Custom user settings preserved verbatim across V2 -> V4!
    expect(upgraded.profile.settings.reducedFlash).toBe(true);
    expect(upgraded.profile.settings.audioAlertBanners).toBe(true);
    expect(upgraded.profile.settings.masterVolume).toBe(0.4);
    expect(upgraded.profile.settings.musicVolume).toBe(0.3);
    expect(upgraded.profile.settings.sfxVolume).toBe(0.6);
    expect(upgraded.profile.settings.colorBlindMode).toBe('deuteranopia');
    expect(upgraded.profile.settings.graphicsQuality).toBe('balanced');
    expect(upgraded.profile.settings.displayScaleMode).toBe('integer');
    expect(upgraded.profile.settings.alwaysShowHitbox).toBe(true);
    expect(upgraded.profile.settings.defaultAutofire).toBe(true);
    expect(upgraded.profile.settings.keyBindings.moveUp).toEqual(['KeyI']);
    expect(upgraded.profile.settings.keyBindings.autofireToggle).toEqual(['KeyF']);

    // Preserved settings reflected immediately on Flight Deck DOM!
    await expect(page.getByTestId('title-screen')).toHaveAttribute('data-reduced-flash', 'on');
    await expect(page.getByTestId('title-screen')).toHaveAttribute('data-cvd', 'deuteranopia');

    // Legacy checkpoint retired (one-shot notice) and the raw V2 save kept byte-for-byte as an archive.
    expect(upgraded.hasCheckpoint).toBe(false);
    expect(upgraded.runCheckpoint).toBeNull();
    await expect(page.getByTestId('resume-checkpoint')).toHaveCount(0);
    expect(upgraded.upgradeNotice).not.toBeNull();
    await expect(page.getByTestId('upgrade-notice')).toBeVisible();
    await page.getByTestId('dismiss-upgrade-notice').click();
    await expect(page.getByTestId('upgrade-notice')).toHaveCount(0);
    expect(upgraded.rawDb.records.squadron_save).toMatchObject({
      schemaVersion: 2,
      salvage: 4_321,
    });

    collectors.assertClean();
  });

  test('v04-P4: In-Run Buildcraft (1 P -> Lv 2, P-tier progress, Zero Hit/Death Power & Build Loss, 2P Dual-Pane Refit Bay <= 572px, per-pilot reroll)', async ({
    page,
    browserName,
  }) => {
    test.skip(browserName !== 'chromium', 'Live WebGL2 combat buildcraft & 2P Refit Bay layout verified on Chromium');
    test.setTimeout(90_000);
    const collectors = attachStrictCollectors(page);

    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto('/');
    await page.waitForFunction(() => Boolean(window.__FIRE_SHARKER__));

    // 1. Solo wpn_seeker: P icons -> Lv 2 -> Lv 3, then Zero Hit/Death Power & Build Loss!
    await page.evaluate(() => {
      window.__FIRE_SHARKER__!.startDirectCombat({
        mode: 'solo',
        weapon: 'wpn_seeker',
        startWeaponLevel: 1,
        seed: 0x4041,
      });
    });
    await page.waitForSelector(COMBAT_CANVAS, { timeout: 10_000 });
    await page.waitForFunction(() => (window.__FIRE_SHARKER__?.getHud().tick ?? 0) >= 6, undefined, {
      timeout: 5_000,
    });

    const injectPowerAtP1 = async (): Promise<void> => {
      await page.evaluate(() => {
        const w = window.__FIRE_SHARKER__!.getWorld()!;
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

    // 1st P -> Lv 1 -> Lv 2!
    await injectPowerAtP1();
    await page.waitForFunction(
      () => window.__FIRE_SHARKER__?.getHud().pilots[0].weaponLevel === 2,
      undefined,
      { timeout: 5_000 },
    );
    // 2nd P -> stays Lv 2, pIconsInTier === 1/2
    await injectPowerAtP1();
    await page.waitForFunction(
      () => {
        const p = window.__FIRE_SHARKER__?.getHud().pilots[0];
        return p !== undefined && p.weaponLevel === 2 && p.pIconsInTier === 1 && p.pIconsForNextTier === 2;
      },
      undefined,
      { timeout: 5_000 },
    );
    await expect(page.getByTestId('hud-p-progress-p1')).toHaveAttribute('data-need', '2');
    // 3rd P -> Lv 2 -> Lv 3!
    await injectPowerAtP1();
    await page.waitForFunction(
      () => window.__FIRE_SHARKER__?.getHud().pilots[0].weaponLevel === 3,
      undefined,
      { timeout: 5_000 },
    );

    // Zero Hit / Death Power & Build Loss: Lv 4 + 2 P icons + an Overhaul bit, shield 1, lives 3,
    // then force Shield Shatter AND Hull Death!
    const buildMask = await page.evaluate(() => {
      const w = window.__FIRE_SHARKER__!.getWorld()!;
      const p1 = w.players[0];
      p1.weaponLevel = 4;
      p1.pIconsInTier = 2;
      p1.upgradeMask |= 1; // Overhaul family 0 rank I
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
      return p1.upgradeMask;
    });

    await page.waitForFunction(
      () => (window.__FIRE_SHARKER__?.getHud().pilots[0].stats.shatters ?? 0) >= 1,
      undefined,
      { timeout: 5_000 },
    );

    const afterShatter = await page.evaluate(() => {
      const p = window.__FIRE_SHARKER__!.getHud().pilots[0];
      return {
        weaponLevel: p.weaponLevel,
        pIconsInTier: p.pIconsInTier,
        upgradeMask: p.upgradeMask,
        modules: p.modules.length,
        shatters: p.stats.shatters,
        shieldCharges: p.shieldCharges,
      };
    });
    expect(afterShatter.shatters).toBeGreaterThanOrEqual(1);
    expect(afterShatter.shieldCharges).toBe(0);
    expect(afterShatter.weaponLevel, 'zero weapon-level loss on Shield Shatter').toBe(4);
    expect(afterShatter.pIconsInTier, 'zero P-progress loss on Shield Shatter').toBe(2);
    expect(afterShatter.upgradeMask, 'zero Overhaul loss on Shield Shatter').toBe(buildMask);

    // Clear iFrames and inject lethal bullet -> Hull Death!
    await page.evaluate(() => {
      const w = window.__FIRE_SHARKER__!.getWorld()!;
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
      () => (window.__FIRE_SHARKER__?.getHud().pilots[0].stats.deaths ?? 0) >= 1,
      undefined,
      { timeout: 5_000 },
    );

    const afterDeath = await page.evaluate(() => {
      const p = window.__FIRE_SHARKER__!.getHud().pilots[0];
      return {
        weaponLevel: p.weaponLevel,
        pIconsInTier: p.pIconsInTier,
        upgradeMask: p.upgradeMask,
        deaths: p.stats.deaths,
        lives: p.lives,
      };
    });
    expect(afterDeath.deaths).toBeGreaterThanOrEqual(1);
    expect(afterDeath.lives).toBe(2);
    expect(afterDeath.weaponLevel, 'zero weapon-level loss on Hull Death').toBe(4);
    expect(afterDeath.pIconsInTier, 'zero P-progress loss on Hull Death').toBe(2);
    expect(afterDeath.upgradeMask, 'zero Overhaul loss on Hull Death').toBe(buildMask);

    // 2. 2P Dual-Pane Refit Bay: Sector 6 opens its Zeppelin crate on pickup (crate-module bay for both
    //    pilots) <= 572px modal height; a P1 reroll only rerolls P1's own module cards.
    await page.evaluate(() => {
      window.__FIRE_SHARKER__!.startDirectCombat({
        mode: 'coop',
        weapon: 'wpn_flamer',
        p2Weapon: 'wpn_beam',
        startWeaponLevel: 3,
        sectorId: 'sec_6_sky_citadel',
        seed: 0x4042,
      });
    });
    await page.waitForSelector(COMBAT_CANVAS, { timeout: 10_000 });
    await page.waitForFunction(() => (window.__FIRE_SHARKER__?.getHud().tick ?? 0) >= 5, undefined, {
      timeout: 5_000,
    });

    await page.evaluate(() => {
      const w = window.__FIRE_SHARKER__!.getWorld()!;
      for (const p of w.players) {
        p.iFrames = 900;
        p.moduleRerollsRemaining = 2;
      }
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

    const refitBay = page.getByTestId('refit-bay');
    await expect(refitBay).toBeVisible({ timeout: 5_000 });
    await expect(refitBay).toHaveAttribute('data-mode', 'coop');
    await expect(page.getByTestId('refit-pane-p1')).toHaveAttribute('data-pane', 'cards');
    await expect(page.getByTestId('refit-pane-p2')).toHaveAttribute('data-pane', 'cards');
    await page.waitForTimeout(450);
    await waitForLayoutFrames(page, 2);

    await assertNoDocumentOverflow(page);
    const bayHeight = await refitBay.evaluate((el) => el.getBoundingClientRect().height);
    expect(bayHeight, '2P Dual-Pane Refit Bay height <= 572 px').toBeLessThanOrEqual(572);
    expect(Number(await refitBay.getAttribute('data-height-px'))).toBeLessThanOrEqual(572);
    await assertMinVisibleFontSize(page, 11);

    // Per-pilot reroll: P1 reroll consumes 1 of P1's rerolls and leaves P2's module cards untouched.
    await expect(page.getByTestId('refit-reroll-p1')).toHaveAttribute('data-remaining', '2');
    const beforeReroll = await page.evaluate(() => {
      const offer = window.__FIRE_SHARKER__!.getHud().refitOffer;
      return { p1: [...offer.pilots[0].moduleOptions], p2: [...offer.pilots[1].moduleOptions] };
    });
    expect(beforeReroll.p1).toHaveLength(3);
    expect(beforeReroll.p2).toHaveLength(3);

    await page.evaluate(() => window.__FIRE_SHARKER__!.dispatchDraftAction(0, 'reroll'));
    await expect(page.getByTestId('refit-reroll-p1')).toHaveAttribute('data-remaining', '1', { timeout: 5_000 });
    const afterReroll = await page.evaluate(() => {
      const offer = window.__FIRE_SHARKER__!.getHud().refitOffer;
      return {
        p1: [...offer.pilots[0].moduleOptions],
        p2: [...offer.pilots[1].moduleOptions],
        p1Rerolls: offer.pilots[0].moduleRerollCount,
        p2Rerolls: offer.pilots[1].moduleRerollCount,
      };
    });
    expect(afterReroll.p2, 'P1 reroll must leave P2 cards untouched').toEqual(beforeReroll.p2);
    expect(afterReroll.p1).not.toEqual(beforeReroll.p1);
    expect(afterReroll.p1Rerolls).toBe(1);
    expect(afterReroll.p2Rerolls).toBe(0);

    // P1 picks first -> P1 pane shows READY while P2 still drafts; P2 pick closes the bay.
    await page.evaluate(() => window.__FIRE_SHARKER__!.dispatchDraftAction(0, 'pick_0'));
    await expect(page.getByTestId('refit-ready-p1')).toBeVisible({ timeout: 5_000 });
    await expect(page.getByTestId('refit-pane-p2')).toHaveAttribute('data-pane', 'cards');
    await page.evaluate(() => window.__FIRE_SHARKER__!.dispatchDraftAction(1, 'pick_0'));
    await expect(refitBay).toBeHidden({ timeout: 5_000 });

    const coopPostDraft = await page.evaluate(() => {
      const snap = window.__FIRE_SHARKER__!.getHud();
      return {
        phase: snap.phase,
        p1Modules: snap.pilots[0].modules.length,
        p2Modules: snap.pilots[1].modules.length,
      };
    });
    expect(coopPostDraft.phase).toBe('Playing');
    expect(coopPostDraft.p1Modules).toBe(1);
    expect(coopPostDraft.p2Modules).toBe(1);

    collectors.assertClean();
  });

  test('v04-P5: Drop-In (Act III par build) & Boss Practice Immediate Phases 1..3 + Zero Profile/Checkpoint Impact on Abort', async ({
    page,
    browserName,
  }) => {
    test.skip(browserName !== 'chromium', 'Drop-In & Boss Practice live combat verification runs on Chromium');
    test.setTimeout(90_000);
    const collectors = attachStrictCollectors(page);

    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto('/');
    await page.waitForFunction(() => Boolean(window.__FIRE_SHARKER__));

    // Seed a ProfileSaveV4 that REACHED boss_s3_rail_fortress (0 cleared beyond S4) + a banked Campaign
    // checkpoint. Proves Boss Practice unlocks ALL Phases 1..3 IMMEDIATELY on first boss reach.
    await page.evaluate(async () => {
      await window.__FIRE_SHARKER__!.setProfileV4(
        {
          reachedBossIds: ['boss_s1_colossus', 'boss_s2_dreadnought', 'boss_s3_rail_fortress', 'boss_s4_twin_leviathan'],
          clearedBossIds: ['boss_s1_colossus', 'boss_s2_dreadnought', 'boss_s4_twin_leviathan'],
        },
        { seedCheckpointSectorId: 'sec_2_azure_armada' },
      );
    });

    await page.reload();
    await page.waitForFunction(() => Boolean(window.__FIRE_SHARKER__));
    await expect(page.getByTestId('resume-checkpoint')).toBeVisible();

    // Boss Practice banks nothing: every field except the Flight Deck plane pick (`lastP1Weapon`, written
    // at launch like any sortie) and its `updatedAtIso` stamp must stay byte-identical.
    const readRewardProfile = (): Promise<string> =>
      page.evaluate(async () => {
        const profile = await window.__FIRE_SHARKER__!.getPersistedProfile();
        if (profile === null) return 'null';
        const { updatedAtIso: _at, lastP1Weapon: _p1, lastP2Weapon: _p2, ...rest } = profile;
        return JSON.stringify(rest);
      });
    const profileBeforePractice = await readRewardProfile();

    // 1. Boss Practice: stepper cycles reached bosses; Phase stepper reaches PH 3 immediately.
    await page.getByTestId('sortie-type-boss_practice').click();
    await expect(page.getByTestId('sortie-sub-boss_practice')).toBeVisible();
    const bossStepper = page.locator('[data-testid="practice-boss"] .fs-fd-stepper-value');
    for (let i = 0; i < 4 && (await bossStepper.getAttribute('data-boss')) !== 'boss_s3_rail_fortress'; i++) {
      await page.getByTestId('practice-boss').click();
    }
    await expect(bossStepper).toHaveAttribute('data-boss', 'boss_s3_rail_fortress');
    await expect(page.getByTestId('practice-phase')).toContainText('PH 1');
    await page.getByTestId('practice-phase').click();
    await expect(page.getByTestId('practice-phase')).toContainText('PH 2');
    await page.getByTestId('practice-phase').click();
    await expect(page.getByTestId('practice-phase')).toContainText('PH 3');
    await expect(page.getByTestId('doctrine-kits')).toHaveAttribute('data-weapon', /wpn_/);

    // Launch Boss Practice Phase 3 with the Flamer plane -> Doctrine Kit injected at tick 0 (zero modals).
    await page.getByTestId('weapon-wpn_flamer').click();
    await page.waitForSelector(COMBAT_CANVAS, { timeout: 10_000 });
    await page.waitForFunction(
      () => {
        const w = window.__FIRE_SHARKER__?.getWorld();
        return Boolean(w && w.boss.active && w.boss.bossId === 'boss_s3_rail_fortress' && w.boss.phaseIndex === 2);
      },
      undefined,
      { timeout: 15_000 },
    );
    await expect(page.getByTestId('refit-bay')).toHaveCount(0);
    const practice = await page.evaluate(() => {
      const snap = window.__FIRE_SHARKER__!.getHud();
      const w = window.__FIRE_SHARKER__!.getWorld()!;
      return {
        runKind: snap.runKind,
        rewardsEnabled: w.rules.rewardsEnabled,
        weapon: snap.pilots[0].weaponId,
        weaponLevel: snap.pilots[0].weaponLevel,
        kitBuild: snap.pilots[0].upgradeMask !== 0 || snap.pilots[0].modules.length > 0,
      };
    });
    expect(practice.runKind).toBe('boss_practice');
    expect(practice.rewardsEnabled).toBe(false);
    expect(practice.weapon).toBe('wpn_flamer');
    expect(practice.weaponLevel).toBeGreaterThanOrEqual(2);
    expect(practice.kitBuild, 'Doctrine Kit build injected at tick 0').toBe(true);
    await expect(page.getByTestId('hud-mode-badge')).toContainText(/PRACTICE/i);

    // Abort mid-practice -> straight back to the Flight Deck -> profile byte-identical & checkpoint intact!
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('pause-overlay')).toBeVisible({ timeout: 5_000 });
    await page.getByTestId('pause-abort').click();
    await expect(page.getByTestId('pause-confirm')).toBeVisible({ timeout: 5_000 });
    await page.getByTestId('pause-confirm-yes').click();
    await expect(page.getByTestId('title-screen')).toBeVisible({ timeout: 10_000 });

    const profileAfterAbort = await readRewardProfile();
    expect(profileAfterAbort, 'Boss Practice abort must leave persisted ProfileSaveV4 100% untouched').toBe(profileBeforePractice);
    await expect(page.getByTestId('resume-checkpoint')).toBeVisible();

    // 2. Act III Drop-In (unlocked by the S4 clear): Sector 5 at its par build, zero tick-0 modals.
    await page.getByTestId('sortie-type-drop_in').click();
    await page.getByTestId('dropin-act-3').click();
    await expect(page.getByTestId('sortie-lock-reason')).toHaveCount(0);
    await page.getByTestId('weapon-wpn_seeker').click();
    await page.waitForSelector(COMBAT_CANVAS, { timeout: 10_000 });
    await page.waitForFunction(() => (window.__FIRE_SHARKER__?.getHud().tick ?? 0) >= 8, undefined, {
      timeout: 10_000,
    });
    await expect(page.getByTestId('refit-bay')).toHaveCount(0);

    const dropInState = await page.evaluate(() => {
      const snap = window.__FIRE_SHARKER__!.getHud();
      return {
        sectorId: snap.sectorId,
        runKind: snap.runKind,
        phase: snap.phase,
        weaponId: snap.pilots[0].weaponId,
        weaponLevel: snap.pilots[0].weaponLevel,
        maxWeaponLevel: snap.pilots[0].maxWeaponLevel,
        hasParBuild: snap.pilots[0].upgradeMask !== 0 || snap.pilots[0].modules.length > 0,
      };
    });
    expect(dropInState).toMatchObject({
      sectorId: 'sec_5_frostbound_perimeter',
      runKind: 'drop_in',
      phase: 'Playing',
      weaponId: 'wpn_seeker',
      maxWeaponLevel: 6,
      hasParBuild: true,
    });
    expect(dropInState.weaponLevel).toBeGreaterThanOrEqual(4);
    await expect(page.getByTestId('hud-mode-badge')).toContainText(/DROP-IN/i);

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
    await page.waitForFunction(() => Boolean(window.__FIRE_SHARKER__));

    // Enable audioAlertBanners so [KLAXON] / [FANFARE] accessible captions appear alongside banners!
    await page.evaluate(async () => {
      const dbg = window.__FIRE_SHARKER__!;
      await dbg.setProfileV4({
        settings: {
          ...dbg.getProfileV4().settings,
          audioAlertBanners: true,
          reducedFlash: false,
        },
      });
    });

    const checkVramAndBoot = async (sectorId: SectorId, segmentIndex: number, weapon: 'wpn_seeker' | 'wpn_flamer', seed: number) => {
      await page.evaluate(
        ({ sectorId: sId, segmentIndex: seg, weapon: wpn, seed: s }) => {
          window.__FIRE_SHARKER__!.startDirectCombat({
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
          const dbg = window.__FIRE_SHARKER__;
          const w = dbg?.getWorld();
          const d = dbg?.getRenderDiagnostics();
          return Boolean(w && d && w.timeline.sectorId === expectedSector && d.activeSectorId === expectedSector && w.tick >= 16);
        },
        sectorId,
        { timeout: 15_000 },
      );
      const diag = await page.evaluate(() => window.__FIRE_SHARKER__!.getRenderDiagnostics());
      expect(diag.shaderFallback, `${sectorId} shaderFallback`).toBe(false);
      expect(diag.atlasVramBytes, `${sectorId} atlas VRAM <= 64 MB`).toBeLessThanOrEqual(MAX_ATLAS_VRAM_BYTES);
      expect(diag.atlasVramBytes, `${sectorId} flag-off atlas sentinel <= 12 MB`).toBeLessThanOrEqual(FLAG_OFF_MAX_ATLAS_VRAM_BYTES);
      expect(diag.totalVramBytes, `${sectorId} total VRAM <= 128 MB`).toBeLessThanOrEqual(MAX_TOTAL_VRAM_BYTES);
      expect(diag.totalVramBytes, `${sectorId} flag-off total sentinel <= 24 MB`).toBeLessThanOrEqual(FLAG_OFF_MAX_TOTAL_VRAM_BYTES);
      return diag;
    };

    // 1. Live browser boot of S2 Ocean (with shimmer), S3 Foundry, S4 Dune
    await checkVramAndBoot('sec_2_azure_armada', 0, 'wpn_seeker', 0x4602);
    await checkVramAndBoot('sec_3_foundry_rail', 0, 'wpn_flamer', 0x4603);
    await checkVramAndBoot('sec_4_scorched_dune', 0, 'wpn_seeker', 0x4604);

    // 2. S5 Arctic + live cryo_zone chill debuff (CHILLED HUD badge)
    await checkVramAndBoot('sec_5_frostbound_perimeter', 0, 'wpn_flamer', 0x4605);
    await page.evaluate(() => {
      const w = window.__FIRE_SHARKER__!.getWorld()!;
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
      window.__FIRE_SHARKER__!.startDirectCombat({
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
      const dbg = window.__FIRE_SHARKER__!;
      await dbg.setProfileV4({
        settings: {
          ...dbg.getProfileV4().settings,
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
        const w = window.__FIRE_SHARKER__?.getWorld();
        return Boolean(w && w.boss.active && w.boss.entryRemainingTicks === 0);
      },
      undefined,
      { timeout: 15_000 },
    );
    const s6Diag = await page.evaluate(() => window.__FIRE_SHARKER__!.getRenderDiagnostics());
    expect(s6Diag.airBossVisibleSprites, 'S6 Airborne Otakebi visible on L3_AirBoss').toBeGreaterThan(0);
    expect(s6Diag.atlasVramBytes).toBeLessThanOrEqual(MAX_ATLAS_VRAM_BYTES);
    expect(s6Diag.atlasVramBytes).toBeLessThanOrEqual(FLAG_OFF_MAX_ATLAS_VRAM_BYTES);
    expect(s6Diag.totalVramBytes).toBeLessThanOrEqual(MAX_TOTAL_VRAM_BYTES);
    expect(s6Diag.totalVramBytes).toBeLessThanOrEqual(FLAG_OFF_MAX_TOTAL_VRAM_BYTES);

    // 4. Defeat Otakebi across Phases 1 -> 2 -> 3 to trigger the real 180-tick Plane Victory Dance!
    await page.evaluate(() => {
      const w = window.__FIRE_SHARKER__!.getWorld()!;
      w.players[0].iFrames = 900;
      for (const e of w.pools.enemies) {
        if (e.active && e.bossPartId !== null) e.hpSub = 0;
      }
    });
    await page.waitForFunction(
      () => {
        const w = window.__FIRE_SHARKER__?.getWorld();
        return Boolean(w && w.boss.active && w.boss.phaseIndex >= 1);
      },
      undefined,
      { timeout: 10_000 },
    );
    await page.evaluate(() => {
      const w = window.__FIRE_SHARKER__!.getWorld()!;
      for (const e of w.pools.enemies) {
        if (e.active && e.bossPartId !== null) e.hpSub = 0;
      }
    });
    await page.waitForFunction(
      () => {
        const w = window.__FIRE_SHARKER__?.getWorld();
        return Boolean(w && w.boss.active && w.boss.phaseIndex >= 2);
      },
      undefined,
      { timeout: 10_000 },
    );
    await page.evaluate(() => {
      const w = window.__FIRE_SHARKER__!.getWorld()!;
      for (const e of w.pools.enemies) {
        if (e.active && e.bossPartId !== null) e.hpSub = 0;
      }
    });

    // Wait for 180t Victory Dance to enter autopilot lock window (`sectorClearGraceTicks <= 112`)!
    await page.waitForFunction(
      () => {
        const w = window.__FIRE_SHARKER__?.getWorld();
        return Boolean(w && w.boss.defeated && w.timeline.sectorClearGraceTicks > 0 && w.timeline.sectorClearGraceTicks <= 112);
      },
      undefined,
      { timeout: 10_000 },
    );

    // Hold ArrowLeft during autopilot lock -> confirm steering is locked (P1 x does NOT move left!) and SECTOR CLEAR banner shows!
    const xAtLock = await page.evaluate(() => window.__FIRE_SHARKER__!.getWorld()!.players[0].x);
    await page.evaluate(() => window.__FIRE_SHARKER__!.dispatchTestKey('ArrowLeft', true));
    await page.waitForFunction(
      () => {
        const w = window.__FIRE_SHARKER__?.getWorld();
        return Boolean(w && (w.phase === 'Victory' || w.timeline.sectorClearGraceTicks <= 50));
      },
      undefined,
      { timeout: 10_000 },
    );
    const xDuringLock = await page.evaluate(() => window.__FIRE_SHARKER__!.getWorld()!.players[0].x);
    await page.evaluate(() => window.__FIRE_SHARKER__!.dispatchTestKey('ArrowLeft', false));
    expect(Math.abs(xDuringLock - xAtLock), 'Victory Dance autopilot lock ignores left input').toBeLessThanOrEqual(
      FX_SCALE,
    );

    // Victory Dance completes cleanly into Victory Debrief!
    await expect(page.getByTestId('debrief-overlay')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId('debrief-outcome')).toHaveAttribute('data-outcome', 'victory');

    collectors.assertClean();
  });
});
