// Fire Sharker v0.7 — release E2E pillars (Phase 5 Seat 5C). Runs on Chromium AND Firefox.
//
//   v07-E1  V1 / V2 / V3 → V4 IndexedDB upgrade (non-destructive, settings + boss progress preserved)
//   v07-E2  1P & 2P Flight Deck at 1280×720 (≤ 696 px frame, zero scroll, 6 zones, SWAP P1/P2 INPUTS)
//   v07-E3  5 weapon-bound aircraft (hitbox, chassis rule, live combat launch per plane)
//   v07-E4  2P Combined Refit Bay (Overhaul → Module → Crate, ≤ 572 px, per-pilot reroll, 6-bay 2×3 SWAP)
//   v07-E5  Drop-In Doctrine Kit + Boss Practice "My Last Build" (0 tick-0 modals)
//   v07-E6  Arcade Pure suppresses every Refit (crate + post-boss bay)
//   v07-E7  Classic 10-Stage boots Stage 1 AIRBASE ASSAULT takeoff (9 Refit pauses)
import { test, expect, type Page } from '@playwright/test';
import type { WeaponId } from '../../src/content/types';
import { WEAPON_PLANE_ORDER, WEAPON_PLANES } from '../../src/content/weaponPlanes';
import { MAX_SYSTEM_MODULES, SYSTEM_MODULE_ORDER, SYSTEM_MODULES, isActiveModule, moduleMaskBit, type SystemModuleId } from '../../src/content/systemModules';
import { DOCTRINE_KIT_ORDER, DOCTRINE_KITS, type DoctrineKitId } from '../../src/content/doctrineKits';
import { CLASSIC_REFIT_PAUSES, CLASSIC_REFIT_SCHEDULE } from '../../src/content/draftSchedule';

const COMBAT_CANVAS = '[data-testid="playfield-mount"] canvas';
const VIEWPORT = { width: 1280, height: 720 } as const;
// v0.8 full-bleed Flight Deck fills the 720 px viewport with zero scroll/overflow (legacy v0.7 padded box was 696 px).
const FLIGHT_DECK_MAX_FRAME_PX = VIEWPORT.height;
const REFIT_BAY_MAX_2P_PX = 572;
const FX_SCALE = 256;
/** Core Sector 1 boss segment (`startDirectCombat({ segmentIndex })`), as used by `v03-G4`. */
const S1_BOSS_SEGMENT_INDEX = 7;
const CLASSIC_S1_NAME = 'AIRBASE ASSAULT';
/** Retired meta / Hangar vocabulary that must never render anywhere in v0.7. */
// 'Salvage Rig' is a Refit v2 Module name (plan §5), not the retired Hangar currency.
const FORBIDDEN_TEXT = /\b(?:SALVAGE(?! RIG)|HANGAR|POM|MIRROR|LIVERY|LIVERIES)\b/i;

/**
 * The six Flight Deck focus zones in ArrowDown order — mirrors `TITLE_ZONES` in
 * `src/ui/overlays/WeaponSelectOverlay.tsx` (that module pulls CSS, so it is not imported in Node).
 */
const TITLE_ZONE_ORDER = ['top', 'mode', 'campaign', 'submode', 'deck', 'launch'] as const;

/* ------------------------------------------------------------------ */
/* Shared helpers                                                      */
/* ------------------------------------------------------------------ */

interface StrictCollectors {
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
  page.on('requestfailed', (req) => failedRequests.push(`${req.method()} ${req.url()} (${req.failure()?.errorText ?? 'failed'})`));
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

async function assertNoDocumentOverflow(page: Page, label: string): Promise<void> {
  const dims = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    scrollHeight: document.documentElement.scrollHeight,
    clientWidth: document.documentElement.clientWidth,
    clientHeight: document.documentElement.clientHeight,
  }));
  expect(dims.scrollWidth, `${label}: horizontal overflow`).toBeLessThanOrEqual(dims.clientWidth);
  expect(dims.scrollHeight, `${label}: vertical overflow (scrollHeight <= clientHeight)`).toBeLessThanOrEqual(dims.clientHeight);
}

async function assertNoForbiddenText(page: Page, label: string): Promise<void> {
  const text = await page.evaluate(() => document.body.innerText);
  expect(text.match(FORBIDDEN_TEXT)?.[0] ?? null, `${label}: retired Salvage/Hangar/Pom/Mirror/Livery text on screen`).toBeNull();
}

async function bootFlightDeck(page: Page): Promise<void> {
  await page.setViewportSize(VIEWPORT);
  await page.goto('/');
  await page.waitForFunction(() => Boolean(window.__FIRE_SHARKER__));
  await expect(page.getByTestId('title-screen')).toBeVisible();
  await expect(page.getByTestId('flight-deck')).toBeVisible();
}

async function waitForCombatTick(page: Page, minTick: number, timeout = 15_000): Promise<void> {
  await page.waitForSelector(COMBAT_CANVAS, { timeout });
  await page.waitForFunction(
    (t) => {
      const snap = window.__FIRE_SHARKER__?.getHud();
      return snap !== undefined && snap.screen === 'combat' && snap.tick >= t;
    },
    minTick,
    { timeout },
  );
}

async function abortToFlightDeck(page: Page): Promise<void> {
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('pause-overlay')).toBeVisible({ timeout: 5_000 });
  await page.getByTestId('pause-abort').click();
  await expect(page.getByTestId('pause-confirm')).toBeVisible({ timeout: 5_000 });
  await page.getByTestId('pause-confirm-yes').click();
  await expect(page.getByTestId('title-screen')).toBeVisible({ timeout: 10_000 });
}

/**
 * Arms a DOM observer that records every modal (Refit Bay / Pause / any `role="dialog"`) that appears
 * from now on. Read it back with `readModalLog` once the launched run has stepped past tick 0.
 */
async function armModalObserver(page: Page): Promise<void> {
  await page.evaluate(() => {
    const w = window as unknown as { __v07ModalLog?: string[]; __v07ModalObs?: MutationObserver };
    w.__v07ModalObs?.disconnect();
    const log: string[] = [];
    w.__v07ModalLog = log;
    const scan = (): void => {
      document.querySelectorAll<HTMLElement>('[data-testid="refit-bay"], [data-testid="pause-overlay"], [role="dialog"]').forEach((el) => {
        const id = el.getAttribute('data-testid') ?? el.getAttribute('aria-label') ?? el.tagName;
        if (!log.includes(id)) log.push(id);
      });
    };
    const obs = new MutationObserver(scan);
    obs.observe(document.body, { childList: true, subtree: true });
    w.__v07ModalObs = obs;
  });
}

async function readModalLog(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const w = window as unknown as { __v07ModalLog?: string[]; __v07ModalObs?: MutationObserver };
    w.__v07ModalObs?.disconnect();
    return [...(w.__v07ModalLog ?? [])];
  });
}

/** One connected, idle standard gamepad (index 0) → P1 keyboard + P2 `gamepad:0` is a valid co-op pair. */
async function installFakeGamepad(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const pad = {
      id: 'v07 E2E Virtual Pad (STANDARD GAMEPAD)',
      index: 0,
      connected: true,
      mapping: 'standard',
      timestamp: 0,
      axes: [0, 0, 0, 0],
      buttons: Array.from({ length: 17 }, () => ({ pressed: false, touched: false, value: 0 })),
    };
    Object.defineProperty(navigator, 'getGamepads', { value: () => [pad, null, null, null], configurable: true });
  });
}

/** Zeroes the S1 boss core (and every part when `fullDismantle`) — the sim settles the defeat itself. */
async function killBoss(page: Page, fullDismantle: boolean): Promise<void> {
  await page.evaluate((full) => {
    const w = window.__FIRE_SHARKER__!.getWorld()!;
    const cores = new Set<number>([w.boss.coreUid, ...w.boss.coreUids]);
    for (const slot of w.pools.enemies) {
      if (!slot.active || slot.bossPartId === null) continue;
      if (full || cores.has(slot.uid)) slot.hpSub = 0;
    }
  }, fullDismantle);
}

async function waitForS1Boss(page: Page): Promise<void> {
  await page.waitForFunction(
    () => {
      const w = window.__FIRE_SHARKER__?.getWorld();
      return Boolean(w && w.boss.active && w.boss.bossId === 'boss_s1_colossus');
    },
    undefined,
    { timeout: 20_000 },
  );
}

async function setInvulnerable(page: Page): Promise<void> {
  await page.evaluate(() => {
    const w = window.__FIRE_SHARKER__!.getWorld()!;
    for (const p of w.players) if (p.active) p.iFrames = 20_000;
  });
}

function kitsForPlane(weaponId: WeaponId): readonly DoctrineKitId[] {
  return DOCTRINE_KIT_ORDER.filter((id) => DOCTRINE_KITS[id].weaponId === weaponId);
}

function popcount(mask: number): number {
  let n = 0;
  for (let m = mask >>> 0; m !== 0; m &= m - 1) n += 1;
  return n;
}

/* ------------------------------------------------------------------ */
/* v07-E1 — V1/V2/V3 → V4 IndexedDB upgrade                            */
/* ------------------------------------------------------------------ */

const LEGACY_SETTINGS = {
  masterVolume: 0.45,
  musicVolume: 0.35,
  sfxVolume: 0.55,
  muted: false,
  defaultAutofire: true,
  alwaysShowHitbox: true,
  reducedFlash: true,
  screenShake: 'reduced',
  graphicsQuality: 'balanced',
  displayScaleMode: 'integer',
  audioAlertBanners: true,
  colorBlindMode: 'tritanopia',
  stickDeadzone: 0.3,
  keyBindings: {
    moveUp: ['KeyW'],
    moveDown: ['KeyS'],
    moveLeft: ['KeyA'],
    moveRight: ['KeyD'],
    fire: ['KeyJ'],
    focus: ['ShiftLeft'],
    bomb: ['KeyK'],
    swap: ['KeyL'],
    active: ['KeyU'],
    autofireToggle: ['KeyO'],
  },
} as const;

interface LegacyCase {
  readonly version: 1 | 2 | 3;
  readonly save: Record<string, unknown>;
  readonly expectedP1: WeaponId;
  readonly expectedCleared: readonly string[];
  readonly expectedReached: readonly string[];
  readonly retiredFields: readonly string[];
}

const LEGACY_CASES: readonly LegacyCase[] = [
  {
    version: 1,
    save: {
      schemaVersion: 1,
      updatedAtIso: '2025-11-01T00:00:00.000Z',
      writerBuild: '0.1.0',
      salvage: 1_200,
      squadronXp: 800,
      squadronRank: 3,
      techTier: 1,
      unlockedAirframes: ['chassis_balanced'],
      p1Loadout: { primaryWeaponId: 'wpn_rail', chassisId: 'chassis_balanced' },
      clearedBossIds: ['boss_s1_colossus'],
      reachedBossIds: ['boss_s1_colossus'],
      unlockedBossPractice: ['boss_s2_dreadnought'],
      settledRunIds: ['legacy_v1_run'],
      coopModeEnabled: false,
      settings: LEGACY_SETTINGS,
    },
    expectedP1: 'wpn_flamer',
    expectedCleared: ['boss_s1_colossus'],
    expectedReached: ['boss_s1_colossus', 'boss_s2_dreadnought'],
    retiredFields: ['salvage', 'squadronXp', 'unlockedAirframes', 'p1Loadout'],
  },
  {
    version: 2,
    save: {
      schemaVersion: 2,
      updatedAtIso: '2026-03-01T00:00:00.000Z',
      writerBuild: '0.2.0',
      salvage: 4_321,
      unlockedLiveries: ['livery_default'],
      contracts: [],
      p1Loadout: { primaryWeaponId: 'wpn_beam' },
      clearedBossIds: ['boss_s1_colossus', 'boss_s2_dreadnought'],
      reachedBossIds: ['boss_s1_colossus', 'boss_s2_dreadnought', 'boss_s3_rail_fortress'],
      settledRunIds: ['legacy_v2_run'],
      coopModeEnabled: false,
      settings: LEGACY_SETTINGS,
    },
    expectedP1: 'wpn_beam',
    expectedCleared: ['boss_s1_colossus', 'boss_s2_dreadnought'],
    expectedReached: ['boss_s1_colossus', 'boss_s2_dreadnought', 'boss_s3_rail_fortress'],
    retiredFields: ['salvage', 'unlockedLiveries', 'contracts', 'p1Loadout'],
  },
  {
    version: 3,
    save: {
      schemaVersion: 3,
      updatedAtIso: '2026-06-01T00:00:00.000Z',
      writerBuild: '0.5.0',
      salvage: 9_999,
      mirrorRanks: { mirror_aegis: 2 },
      equippedLiveries: { p1: 'livery_ember' },
      p1Loadout: { primaryWeaponId: 'wpn_seeker' },
      p2Loadout: { primaryWeaponId: 'wpn_flame' },
      clearedBossIds: ['boss_s1_colossus', 'boss_s2_dreadnought', 'boss_s3_rail_fortress', 'boss_s4_twin_leviathan'],
      reachedBossIds: ['boss_s1_colossus', 'boss_s2_dreadnought', 'boss_s3_rail_fortress', 'boss_s4_twin_leviathan', 'boss_s5_cryo_carrier'],
      settledRunIds: ['legacy_v3_run'],
      coopModeEnabled: false,
      settings: LEGACY_SETTINGS,
    },
    expectedP1: 'wpn_seeker',
    expectedCleared: ['boss_s1_colossus', 'boss_s2_dreadnought', 'boss_s3_rail_fortress', 'boss_s4_twin_leviathan'],
    expectedReached: ['boss_s1_colossus', 'boss_s2_dreadnought', 'boss_s3_rail_fortress', 'boss_s4_twin_leviathan', 'boss_s5_cryo_carrier'],
    retiredFields: ['salvage', 'mirrorRanks', 'equippedLiveries', 'p1Loadout', 'p2Loadout'],
  },
];

test.describe('v0.7 Release E2E — upgrade, Flight Deck, aircraft, Refit Bay & sortie kinds (Chromium & Firefox)', () => {
  for (const legacy of LEGACY_CASES) {
    test(`v07-E1-V${legacy.version}: non-destructive V${legacy.version} -> V4 IndexedDB upgrade (profile_v4 written, squadron_save archived, legacy checkpoint retired with notice, settings & bosses kept)`, async ({
      page,
    }) => {
      const collectors = attachStrictCollectors(page);
      // Inert same-origin page so no app connection holds `fire_sharker_db` open while seeding.
      await page.route('**/__seed_idb_v07', (route) =>
        route.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><html><body>seed</body></html>' }),
      );
      await page.setViewportSize(VIEWPORT);
      await page.goto('/__seed_idb_v07');
      await page.evaluate(
        async ({ version, save }) => {
          const DB_NAME = 'fire_sharker_db';
          const STORE = 'records';
          await new Promise<void>((resolve, reject) => {
            const del = indexedDB.deleteDatabase(DB_NAME);
            del.onsuccess = () => resolve();
            del.onerror = () => reject(del.error);
            del.onblocked = () => resolve();
          });
          const db = await new Promise<IDBDatabase>((resolve, reject) => {
            const req = indexedDB.open(DB_NAME, version);
            req.onupgradeneeded = () => {
              if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE);
            };
            req.onsuccess = () => resolve(req.result);
            req.onerror = () => reject(req.error);
          });
          const checkpoint = {
            schemaVersion: version,
            ownerRunId: `legacy_cp_v${version}`,
            runId: `legacy_cp_v${version}`,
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
            tx.objectStore(STORE).put(save, 'squadron_save');
            tx.objectStore(STORE).put(checkpoint, 'run_checkpoint');
            tx.oncomplete = () => resolve();
            tx.onerror = () => reject(tx.error);
          });
          db.close();
        },
        { version: legacy.version, save: legacy.save },
      );

      // Boot the real app → atomic DB-vN → DB-v4 upgrade.
      await page.goto('/');
      await page.waitForFunction(() => Boolean(window.__FIRE_SHARKER__));
      await expect(page.getByTestId('title-screen')).toBeVisible();

      const upgraded = await page.evaluate(async () => {
        const snap = window.__FIRE_SHARKER__!.getHud();
        const persisted = await window.__FIRE_SHARKER__!.getPersistedProfile();
        const rawDb = await new Promise<{ version: number; records: Record<string, unknown> }>((resolve, reject) => {
          const req = indexedDB.open('fire_sharker_db');
          req.onsuccess = () => {
            const db = req.result;
            const records: Record<string, unknown> = {};
            const tx = db.transaction('records', 'readonly');
            const store = tx.objectStore('records');
            for (const key of ['profile_v4', 'squadron_save']) {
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

      // profile_v4 written next to the byte-identical, read-only squadron_save archive.
      expect(upgraded.rawDb.version).toBe(4);
      expect(upgraded.rawDb.records.profile_v4).toMatchObject({ schemaVersion: 4 });
      expect(upgraded.rawDb.records.squadron_save, `V${legacy.version} squadron_save archived verbatim`).toEqual(legacy.save);
      expect(upgraded.profile.schemaVersion).toBe(4);
      expect(upgraded.persisted?.schemaVersion).toBe(4);

      // Loadout plane, boss clears / reaches survive; every retired meta field is dropped.
      expect(upgraded.profile.lastP1Weapon).toBe(legacy.expectedP1);
      expect([...upgraded.profile.clearedBossIds].sort()).toEqual([...legacy.expectedCleared].sort());
      expect(upgraded.profile.reachedBossIds).toEqual(expect.arrayContaining([...legacy.expectedReached]));
      for (const retired of legacy.retiredFields) {
        expect(Object.prototype.hasOwnProperty.call(upgraded.profile, retired), `ProfileSaveV4 must not carry ${retired}`).toBe(false);
      }

      // All user settings preserved verbatim.
      const s = upgraded.profile.settings;
      expect({
        masterVolume: s.masterVolume,
        musicVolume: s.musicVolume,
        sfxVolume: s.sfxVolume,
        defaultAutofire: s.defaultAutofire,
        alwaysShowHitbox: s.alwaysShowHitbox,
        reducedFlash: s.reducedFlash,
        screenShake: s.screenShake,
        graphicsQuality: s.graphicsQuality,
        displayScaleMode: s.displayScaleMode,
        audioAlertBanners: s.audioAlertBanners,
        colorBlindMode: s.colorBlindMode,
        stickDeadzone: s.stickDeadzone,
      }).toEqual({
        masterVolume: LEGACY_SETTINGS.masterVolume,
        musicVolume: LEGACY_SETTINGS.musicVolume,
        sfxVolume: LEGACY_SETTINGS.sfxVolume,
        defaultAutofire: LEGACY_SETTINGS.defaultAutofire,
        alwaysShowHitbox: LEGACY_SETTINGS.alwaysShowHitbox,
        reducedFlash: LEGACY_SETTINGS.reducedFlash,
        screenShake: LEGACY_SETTINGS.screenShake,
        graphicsQuality: LEGACY_SETTINGS.graphicsQuality,
        displayScaleMode: LEGACY_SETTINGS.displayScaleMode,
        audioAlertBanners: LEGACY_SETTINGS.audioAlertBanners,
        colorBlindMode: LEGACY_SETTINGS.colorBlindMode,
        stickDeadzone: LEGACY_SETTINGS.stickDeadzone,
      });
      expect(s.keyBindings.fire).toEqual(['KeyJ']);
      expect(s.keyBindings.autofireToggle).toEqual(['KeyO']);
      await expect(page.getByTestId('title-screen')).toHaveAttribute('data-reduced-flash', 'on');
      await expect(page.getByTestId('title-screen')).toHaveAttribute('data-cvd', 'tritanopia');

      // Legacy checkpoint retired with a visible, dismissable one-shot notice (no RESUME offered).
      expect(upgraded.hasCheckpoint).toBe(false);
      expect(upgraded.runCheckpoint).toBeNull();
      expect(upgraded.upgradeNotice).not.toBeNull();
      await expect(page.getByTestId('resume-checkpoint')).toHaveCount(0);
      await expect(page.getByTestId('upgrade-notice')).toBeVisible();
      await assertNoForbiddenText(page, `V${legacy.version} upgraded Flight Deck`);
      await page.getByTestId('dismiss-upgrade-notice').click();
      await expect(page.getByTestId('upgrade-notice')).toHaveCount(0);

      // The upgrade is stable: a reload re-reads profile_v4 (no second notice, archive still intact).
      await page.reload();
      await page.waitForFunction(() => Boolean(window.__FIRE_SHARKER__));
      await expect(page.getByTestId('title-screen')).toBeVisible();
      const reloaded = await page.evaluate(() => {
        const snap = window.__FIRE_SHARKER__!.getHud();
        return { notice: snap.upgradeNotice, p1: snap.profileV4.lastP1Weapon, cleared: [...snap.profileV4.clearedBossIds].sort() };
      });
      expect(reloaded).toEqual({ notice: null, p1: legacy.expectedP1, cleared: [...legacy.expectedCleared].sort() });

      collectors.assertClean();
    });
  }

  /* ------------------------------------------------------------------ */
  /* v07-E2 — 1P & 2P Flight Deck @ 1280×720                             */
  /* ------------------------------------------------------------------ */

  test('v07-E2: 1P & 2P Flight Deck at 1280x720 (frame <= 696 px, zero scroll, 6 TITLE_ZONES, SWAP P1/P2 INPUTS, zero retired text)', async ({
    page,
  }) => {
    const collectors = attachStrictCollectors(page);
    await installFakeGamepad(page);
    await bootFlightDeck(page);
    await waitForLayoutFrames(page, 2);

    const assertDeckFits = async (label: string): Promise<void> => {
      const frame = await page.getByTestId('flight-deck').evaluate((el) => {
        const r = el.getBoundingClientRect();
        return { height: r.height, bottom: r.bottom, scrollHeight: el.scrollHeight, clientHeight: el.clientHeight };
      });
      expect(frame.height, `${label}: Flight Deck frame height <= ${FLIGHT_DECK_MAX_FRAME_PX} px`).toBeLessThanOrEqual(FLIGHT_DECK_MAX_FRAME_PX);
      expect(frame.bottom, `${label}: frame inside the viewport`).toBeLessThanOrEqual(VIEWPORT.height + 0.5);
      expect(frame.scrollHeight, `${label}: frame has no internal vertical scroll`).toBeLessThanOrEqual(frame.clientHeight + 1);
      await assertNoDocumentOverflow(page, label);
      const zones = await page.evaluate(() => {
        const set = new Set<string>();
        document.querySelectorAll<HTMLElement>('[data-testid="flight-deck"] [data-nav-zone]').forEach((el) => {
          const z = el.getAttribute('data-nav-zone');
          if (z) set.add(z);
        });
        return [...set].sort();
      });
      expect(zones, `${label}: all 6 TITLE_ZONES present`).toEqual([...TITLE_ZONE_ORDER].sort());
      await assertNoForbiddenText(page, label);
    };

    // ── 1P ──
    await expect(page.getByTestId('mode-toggle')).toHaveAttribute('aria-pressed', 'false');
    await assertDeckFits('1P Flight Deck');
    const focused = page.locator('[data-testid="flight-deck"] [data-focused="true"]');
    await page.getByTestId('open-options').focus();
    await expect(focused).toHaveAttribute('data-nav-zone', 'top');
    for (const zone of TITLE_ZONE_ORDER.slice(1)) {
      await page.keyboard.press('ArrowDown');
      await expect(focused, `ArrowDown reaches the ${zone} zone`).toHaveAttribute('data-nav-zone', zone);
    }
    for (const zone of [...TITLE_ZONE_ORDER].reverse().slice(1)) {
      await page.keyboard.press('ArrowUp');
      await expect(focused, `ArrowUp reaches the ${zone} zone`).toHaveAttribute('data-nav-zone', zone);
    }

    // ── 2P (one pad: P1 keyboard + P2 gamepad:0) ──
    await page.getByTestId('mode-toggle').click();
    await expect(page.getByTestId('mode-toggle')).toHaveAttribute('aria-pressed', 'true');
    await page.waitForFunction(() => {
      const snap = window.__FIRE_SHARKER__!.getHud();
      return snap.mode === 'coop' && snap.coopInputStatus.valid;
    });
    await expect(page.getByTestId('coop-warning')).toHaveCount(0);
    await expect(page.getByTestId('coop-ready-state')).toBeVisible();
    await expect(page.getByTestId('swap-coop-inputs')).toBeVisible();
    await expect(page.getByTestId('swap-coop-inputs')).toContainText('SWAP P1/P2 INPUTS');
    // Launch waits for both pilots to READY up.
    await expect(page.getByTestId('launch-sortie')).toBeDisabled();
    await waitForLayoutFrames(page, 2);
    await assertDeckFits('2P Flight Deck');

    const readSources = (): Promise<{ swapped: boolean; valid: boolean; p1: string; p2: string | null }> =>
      page.evaluate(() => {
        const snap = window.__FIRE_SHARKER__!.getHud();
        return {
          swapped: snap.coopInputsSwapped,
          valid: snap.coopInputStatus.valid,
          p1: snap.coopInputStatus.p1Source,
          p2: snap.coopInputStatus.p2Source,
        };
      });
    expect(await readSources()).toEqual({ swapped: false, valid: true, p1: 'keyboard', p2: 'gamepad:0' });

    await page.getByTestId('swap-coop-inputs').click();
    await expect(page.getByTestId('swap-coop-inputs')).toHaveAttribute('aria-pressed', 'true');
    expect(await readSources()).toEqual({ swapped: true, valid: true, p1: 'gamepad:0', p2: 'keyboard' });
    await assertDeckFits('2P Flight Deck (inputs swapped)');

    await page.getByTestId('swap-coop-inputs').click();
    await expect(page.getByTestId('swap-coop-inputs')).toHaveAttribute('aria-pressed', 'false');
    expect(await readSources()).toEqual({ swapped: false, valid: true, p1: 'keyboard', p2: 'gamepad:0' });

    // The 2P choice persists like any Flight Deck pick.
    await page.waitForFunction(async () => (await window.__FIRE_SHARKER__!.getPersistedProfile())?.coopModeEnabled === true);

    // Back to 1P: the deck still fits and the 2P-only launch controls are gone.
    await page.getByTestId('mode-toggle').click();
    await expect(page.getByTestId('mode-toggle')).toHaveAttribute('aria-pressed', 'false');
    await expect(page.getByTestId('swap-coop-inputs')).toHaveCount(0);
    await assertDeckFits('1P Flight Deck (after 2P)');

    collectors.assertClean();
  });

  /* ------------------------------------------------------------------ */
  /* v07-E3 — 5 weapon-bound aircraft                                    */
  /* ------------------------------------------------------------------ */

  test('v07-E3: 5 weapon-bound aircraft — distinct hitbox (1.50..2.25 px) + chassis rule on the deck, and each launches live combat cleanly', async ({
    page,
  }) => {
    test.setTimeout(150_000);
    const collectors = attachStrictCollectors(page);
    await bootFlightDeck(page);

    const expectedCallsigns = ['VX-5 Volt Wasp', 'PL-7 Prism Lancer', 'FS-2 Cyan Shrike', 'MK-I Fire Shark', 'HG-9 Torch Bulwark'];
    expect(WEAPON_PLANE_ORDER.map((id) => `${WEAPON_PLANES[id].code} ${WEAPON_PLANES[id].callsign}`).sort()).toEqual(
      [...expectedCallsigns].sort(),
    );
    const rules = new Set(WEAPON_PLANE_ORDER.map((id) => WEAPON_PLANES[id].chassisRule));
    expect(rules.size, '5 distinct chassis rules').toBe(5);
    const identities = new Set(WEAPON_PLANE_ORDER.map((id) => `${WEAPON_PLANES[id].hitboxRadiusFx}:${WEAPON_PLANES[id].chassisRule}`));
    expect(identities.size, '5 distinct (hitbox, chassis rule) identities').toBe(5);

    for (const id of WEAPON_PLANE_ORDER) {
      const plane = WEAPON_PLANES[id];
      const hitboxPx = plane.hitboxRadiusFx / FX_SCALE;
      expect(hitboxPx, `${id} hitbox >= 1.50 px`).toBeGreaterThanOrEqual(1.5);
      expect(hitboxPx, `${id} hitbox <= 2.25 px`).toBeLessThanOrEqual(2.25);

      // Flight Deck card: hitbox readout + chassis rule badge for THIS plane.
      await expect(page.getByTestId('title-screen')).toBeVisible();
      await expect(page.getByTestId(`plane-hitbox-${id}`)).toHaveText(`${hitboxPx.toFixed(2)}px`);
      await expect(page.getByTestId(`chassis-rule-${id}`)).toHaveAttribute('data-rule', plane.chassisRule);
      await expect(page.getByTestId(`chassis-rule-${id}`)).toBeVisible();

      // Launch it from its card → live combat flies exactly this plane.
      await page.getByTestId(`weapon-${id}`).click();
      await waitForCombatTick(page, 30);
      await expect(page.getByTestId('hud-plane-p1')).toHaveText(plane.callsign.toUpperCase());
      const live = await page.evaluate(() => {
        const snap = window.__FIRE_SHARKER__!.getHud();
        const w = window.__FIRE_SHARKER__!.getWorld()!;
        const p = w.players[0];
        return {
          weaponId: snap.pilots[0].weaponId,
          phase: snap.phase,
          lives: p.lives,
          finitePos: Number.isFinite(p.x) && Number.isFinite(p.y),
          refitOpen: snap.refitOffer.active,
        };
      });
      expect(live).toEqual({ weaponId: id, phase: 'Playing', lives: 3, finitePos: true, refitOpen: false });
      await assertNoDocumentOverflow(page, `${id} live combat`);
      await abortToFlightDeck(page);
    }

    collectors.assertClean();
  });

  /* ------------------------------------------------------------------ */
  /* v07-E4 — 2P Combined Refit Bay                                      */
  /* ------------------------------------------------------------------ */

  test('v07-E4: 2P Combined Refit Bay (Overhaul -> Module -> Crate) <= 572 px, Overhaul hides Reroll, per-pilot Module reroll, 6-bay inline 2x3 SWAP <= 572 px', async ({
    page,
  }) => {
    test.setTimeout(120_000);
    const collectors = attachStrictCollectors(page);
    await bootFlightDeck(page);

    // P1 = MK-I Fire Shark with all 6 bays pre-filled (chassis-legal `any` Passives, no Active); P2 = PL-7 Prism Lancer, empty bays.
    const fullBays = SYSTEM_MODULE_ORDER.filter((id) => SYSTEM_MODULES[id].eligibility === 'any' && !isActiveModule(id)).slice(0, MAX_SYSTEM_MODULES);
    expect(fullBays).toHaveLength(MAX_SYSTEM_MODULES);
    const fullMask = fullBays.reduce((m, id) => (m | moduleMaskBit(id)) >>> 0, 0);

    await page.evaluate((segmentIndex) => {
      window.__FIRE_SHARKER__!.startDirectCombat({
        mode: 'coop',
        weapon: 'wpn_flame',
        p2Weapon: 'wpn_beam',
        startWeaponLevel: 3,
        seed: 0x7e4,
        segmentIndex,
        maxSectorIndex: 1,
      });
    }, S1_BOSS_SEGMENT_INDEX);
    await waitForCombatTick(page, 3);
    await setInvulnerable(page);
    await waitForS1Boss(page);
    await page.evaluate(
      ({ mods, mask }) => {
        const w = window.__FIRE_SHARKER__!.getWorld()!;
        for (const p of w.players) {
          p.iFrames = 20_000;
          p.moduleRerollsRemaining = 2;
        }
        const p1 = w.players[0];
        p1.modules = [...mods] as typeof p1.modules;
        p1.moduleMask = mask;
        // A Zeppelin crate collected during the stage defers into the post-boss bay → 3-step bay.
        w.refitOffer.deferredCrateCount = 1;
      },
      { mods: fullBays, mask: fullMask },
    );
    await killBoss(page, false);

    const refitBay = page.getByTestId('refit-bay');
    await expect(refitBay).toBeVisible({ timeout: 25_000 });
    await expect(refitBay).toHaveAttribute('data-mode', 'coop');

    const assertBayFits = async (label: string): Promise<void> => {
      await page.waitForTimeout(450); // card deal-in animation
      await waitForLayoutFrames(page, 2);
      const h = await refitBay.evaluate((el) => el.getBoundingClientRect().height);
      expect(h, `${label}: 2P Refit Bay height <= ${REFIT_BAY_MAX_2P_PX} px`).toBeLessThanOrEqual(REFIT_BAY_MAX_2P_PX);
      expect(Number(await refitBay.getAttribute('data-height-px')), `${label}: computed height`).toBeLessThanOrEqual(REFIT_BAY_MAX_2P_PX);
      await assertNoDocumentOverflow(page, label);
      await assertNoForbiddenText(page, label);
    };
    const readOffer = (): Promise<{ p1: SystemModuleId[]; p2: SystemModuleId[]; p1Slot: number; p2Slot: number; queue: string[] }> =>
      page.evaluate(() => {
        const o = window.__FIRE_SHARKER__!.getHud().refitOffer;
        return {
          p1: [...o.pilots[0].moduleOptions],
          p2: [...o.pilots[1].moduleOptions],
          p1Slot: o.pilots[0].slotIndex,
          p2Slot: o.pilots[1].slotIndex,
          queue: [...o.pilots[0].slotQueue],
        };
      });
    const dispatch = (pilot: 0 | 1, action: string): Promise<void> =>
      page.evaluate(({ pi, a }) => window.__FIRE_SHARKER__!.dispatchDraftAction(pi as 0 | 1, a as never), { pi: pilot, a: action });

    // Single modal, 3-step stepper.
    const steps = page.locator('[data-testid="refit-bay"] .fs-rb-step');
    await expect(steps).toHaveCount(3);
    expect(await steps.evaluateAll((els) => els.map((el) => el.getAttribute('data-step')))).toEqual(['overhaul', 'module', 'crate_module']);
    expect((await readOffer()).queue).toEqual(['overhaul', 'module', 'crate_module']);
    await expect(steps.nth(0)).toHaveAttribute('data-state', 'active');

    // ── Step 1 OVERHAUL: cards for both pilots, NO Reroll ──
    await expect(page.getByTestId('refit-pane-p1')).toHaveAttribute('data-pane', 'cards');
    await expect(page.getByTestId('refit-pane-p2')).toHaveAttribute('data-pane', 'cards');
    await expect(page.getByTestId('refit-reroll-p1')).toHaveCount(0);
    await expect(page.getByTestId('refit-reroll-p2')).toHaveCount(0);
    expect(Number(await page.getByTestId('refit-cards-p1').getAttribute('data-card-count'))).toBeLessThanOrEqual(3);
    await assertBayFits('Overhaul step');
    // Reroll on an Overhaul step is rejected with zero mutation.
    const masksBefore = await page.evaluate(() => window.__FIRE_SHARKER__!.getHud().pilots.map((p) => p.upgradeMask));
    await dispatch(0, 'reroll');
    expect(await page.evaluate(() => window.__FIRE_SHARKER__!.getHud().refitOffer.pilots[0].slotIndex)).toBe(0);

    await dispatch(0, 'pick_0');
    await dispatch(1, 'pick_0');
    await expect(steps.nth(1)).toHaveAttribute('data-state', 'active');
    const masksAfter = await page.evaluate(() => window.__FIRE_SHARKER__!.getHud().pilots.map((p) => p.upgradeMask));
    expect(masksAfter[0]).not.toBe(masksBefore[0]);
    expect(masksAfter[1]).not.toBe(masksBefore[1]);

    // ── Step 2 MODULE: per-pilot Reroll, independent ──
    await expect(page.getByTestId('refit-reroll-p1')).toBeVisible();
    await expect(page.getByTestId('refit-reroll-p2')).toBeVisible();
    await assertBayFits('Module step');
    const p1Left = Number(await page.getByTestId('refit-reroll-p1').getAttribute('data-remaining'));
    const p2Left = Number(await page.getByTestId('refit-reroll-p2').getAttribute('data-remaining'));
    expect(p1Left).toBeGreaterThanOrEqual(1);
    expect(p2Left).toBeGreaterThanOrEqual(1);

    const before = await readOffer();
    expect(before.p1).toHaveLength(3);
    expect(before.p2).toHaveLength(3);
    // P1's offer never includes a module it already owns.
    for (const id of before.p1) expect(fullBays).not.toContain(id);

    await dispatch(0, 'reroll');
    await expect(page.getByTestId('refit-reroll-p1')).toHaveAttribute('data-remaining', String(p1Left - 1));
    const afterP1 = await readOffer();
    expect(afterP1.p1, 'P1 reroll regenerates P1 cards').not.toEqual(before.p1);
    expect(afterP1.p2, 'P1 reroll leaves P2 cards untouched').toEqual(before.p2);
    await expect(page.getByTestId('refit-reroll-p2')).toHaveAttribute('data-remaining', String(p2Left));

    await dispatch(1, 'reroll');
    await expect(page.getByTestId('refit-reroll-p2')).toHaveAttribute('data-remaining', String(p2Left - 1));
    const afterP2 = await readOffer();
    expect(afterP2.p2, 'P2 reroll regenerates P2 cards').not.toEqual(before.p2);
    expect(afterP2.p1, 'P2 reroll leaves P1 cards untouched').toEqual(afterP1.p1);
    await assertBayFits('Module step (after rerolls)');

    // P2 installs into an empty bay and moves on to the Crate step on its own.
    await dispatch(1, 'pick_0');
    await page.waitForFunction(() => window.__FIRE_SHARKER__!.getHud().refitOffer.pilots[1].slotIndex === 2);

    // ── 6 bays full: P1's pick opens the inline 2×3 SWAP drawer ──
    const incoming = afterP1.p1[0]!;
    await dispatch(0, 'pick_0');
    await expect(page.getByTestId('refit-pane-p1')).toHaveAttribute('data-pane', 'swap');
    await expect(page.getByTestId('refit-swap-p1')).toBeVisible();
    const bayButtons = page.locator('[data-testid^="refit-bay-p1-"]');
    await expect(bayButtons).toHaveCount(MAX_SYSTEM_MODULES);
    const grid = await bayButtons.evaluateAll((els) =>
      els.map((el) => {
        const r = el.getBoundingClientRect();
        return { top: Math.round(r.top), left: Math.round(r.left) };
      }),
    );
    expect(new Set(grid.map((g) => g.top)).size, 'SWAP drawer has 2 rows').toBe(2);
    expect(new Set(grid.map((g) => g.left)).size, 'SWAP drawer has 3 columns').toBe(3);
    await expect(page.getByTestId('refit-swap-skip-p1')).toBeVisible();
    await expect(page.getByTestId('refit-swap-cancel-p1')).toBeVisible();
    await assertBayFits('6-bay SWAP drawer');

    await dispatch(0, 'swap_0');
    await page.waitForFunction(() => window.__FIRE_SHARKER__!.getHud().refitOffer.pilots[0].slotIndex === 2);
    const swapped = await page.evaluate(() => [...window.__FIRE_SHARKER__!.getHud().pilots[0].modules]);
    expect(swapped).toHaveLength(MAX_SYSTEM_MODULES);
    expect(swapped[0]).toBe(incoming);
    expect(swapped.slice(1)).toEqual(fullBays.slice(1));

    // ── Step 3 CRATE ──
    await expect(steps.nth(2)).toHaveAttribute('data-state', 'active');
    await expect(page.getByTestId('refit-reroll-p1')).toBeVisible();
    await assertBayFits('Crate step');
    // Two Actives replace each other. Choose passives to exercise a second
    // occupied bay for P2 and the full swap drawer for P1 on every seed.
    const crate = await readOffer();
    const p1Crate = crate.p1.findIndex(id => !isActiveModule(id));
    const p2Crate = crate.p2.findIndex(id => !isActiveModule(id));
    expect(p1Crate).toBeGreaterThanOrEqual(0);
    expect(p2Crate).toBeGreaterThanOrEqual(0);
    await dispatch(1, `pick_${p2Crate}`);
    await expect(page.getByTestId('refit-ready-p2')).toBeVisible();
    expect(await page.evaluate(() => [...window.__FIRE_SHARKER__!.getHud().pilots[1].modules])).toEqual([
      afterP2.p2[0], crate.p2[p2Crate],
    ]);
    await expect(page.getByTestId('refit-pane-p1')).toHaveAttribute('data-pane', 'cards');
    await dispatch(0, `pick_${p1Crate}`);
    await expect(page.getByTestId('refit-pane-p1')).toHaveAttribute('data-pane', 'swap');
    await assertBayFits('6-bay SWAP drawer (crate)');
    await dispatch(0, 'swap_skip');
    await expect(refitBay).toBeHidden({ timeout: 5_000 });

    const post = await page.evaluate(() => {
      const snap = window.__FIRE_SHARKER__!.getHud();
      return {
        phase: snap.phase,
        sectorId: snap.sectorId,
        p1Modules: snap.pilots[0].modules.length,
        p2Modules: snap.pilots[1].modules.length,
      };
    });
    expect(post).toEqual({ phase: 'Playing', sectorId: 'sec_2_azure_armada', p1Modules: MAX_SYSTEM_MODULES, p2Modules: 2 });

    collectors.assertClean();
  });

  /* ------------------------------------------------------------------ */
  /* v07-E5 — Doctrine Kits (Drop-In) & Boss Practice "My Last Build"    */
  /* ------------------------------------------------------------------ */

  test('v07-E5: Drop-In Doctrine Kit & Boss Practice "My Last Build" inject at tick 0 with 0 tick-0 modals', async ({ page }) => {
    test.setTimeout(120_000);
    const collectors = attachStrictCollectors(page);
    await bootFlightDeck(page);

    const beamKit = DOCTRINE_KITS[kitsForPlane('wpn_beam')[0]!];
    const snapshotModules: SystemModuleId[] = [beamKit.moduleOrder[3]!, beamKit.moduleOrder[1]!];
    const snapshotMask = 1 << beamKit.overhaulBitOrder[0];
    await page.evaluate(
      async ({ mods, mask }) => {
        await window.__FIRE_SHARKER__!.setProfileV4({
          lastP1Weapon: 'wpn_beam',
          clearedBossIds: ['boss_s1_colossus', 'boss_s2_dreadnought', 'boss_s3_rail_fortress', 'boss_s4_twin_leviathan'],
          reachedBossIds: ['boss_s1_colossus', 'boss_s2_dreadnought', 'boss_s3_rail_fortress', 'boss_s4_twin_leviathan'],
          practiceSnapshots: {
            wpn_beam: { weaponId: 'wpn_beam', weaponLevel: 4, upgradeMask: mask, modules: mods as never },
          },
        });
      },
      { mods: snapshotModules, mask: snapshotMask },
    );
    await page.reload();
    await page.waitForFunction(() => Boolean(window.__FIRE_SHARKER__));
    await expect(page.getByTestId('flight-deck')).toBeVisible();

    // ── Drop-In Act III with the plane's 2nd Doctrine Kit ──
    await page.getByTestId('sortie-type-drop_in').click();
    await page.getByTestId('dropin-act-3').click();
    await expect(page.getByTestId('sortie-lock-reason')).toHaveCount(0);
    const kitsRow = page.getByTestId('doctrine-kits');
    await expect(kitsRow).toBeVisible();
    // Focusing a deck card makes it the P1 plane the Kit selector edits.
    const deckWeapon: WeaponId = 'wpn_flame';
    await page.getByTestId(`weapon-${deckWeapon}`).focus();
    await expect(kitsRow).toHaveAttribute('data-weapon', deckWeapon);
    const kitId = kitsForPlane(deckWeapon)[1]!;
    const kit = DOCTRINE_KITS[kitId];
    await page.getByTestId('doctrine-kit-1').click();
    await expect(page.getByTestId('doctrine-kit-1')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('doctrine-kit-1')).toHaveText(kit.name.toUpperCase());
    await assertNoDocumentOverflow(page, 'Drop-In Flight Deck');

    await armModalObserver(page);
    await page.getByTestId(`weapon-${deckWeapon}`).click();
    await waitForCombatTick(page, 20);
    expect(await readModalLog(page), 'Drop-In opens 0 tick-0 modals').toEqual([]);
    const dropIn = await page.evaluate(() => {
      const snap = window.__FIRE_SHARKER__!.getHud();
      return {
        runKind: snap.runKind,
        sectorId: snap.sectorId,
        phase: snap.phase,
        refitOpen: snap.refitOffer.active,
        weaponId: snap.pilots[0].weaponId,
        upgradeMask: snap.pilots[0].upgradeMask,
        modules: [...snap.pilots[0].modules],
      };
    });
    expect(dropIn).toMatchObject({
      runKind: 'drop_in',
      sectorId: 'sec_5_frostbound_perimeter',
      phase: 'Playing',
      refitOpen: false,
      weaponId: deckWeapon,
    });
    // The build is exactly a prefix of the chosen kit (Overhaul bit order + Module order).
    const nBits = popcount(dropIn.upgradeMask);
    expect(nBits).toBeGreaterThan(0);
    expect(dropIn.upgradeMask).toBe(kit.overhaulBitOrder.slice(0, nBits).reduce((m, b) => m | (1 << b), 0));
    expect(dropIn.modules.length).toBeGreaterThan(0);
    expect(dropIn.modules).toEqual(kit.moduleOrder.slice(0, dropIn.modules.length));
    await expect(page.getByTestId('refit-bay')).toHaveCount(0);
    await abortToFlightDeck(page);

    // ── Boss Practice with "My Last Build" ──
    await page.getByTestId('sortie-type-boss_practice').click();
    await expect(page.getByTestId('sortie-sub-boss_practice')).toBeVisible();
    await page.getByTestId('weapon-wpn_beam').focus();
    await expect(page.getByTestId('doctrine-kits')).toHaveAttribute('data-weapon', 'wpn_beam');
    const lastBuild = page.getByTestId('practice-last-build');
    await expect(lastBuild).toContainText('MY LAST BUILD OFF');
    await lastBuild.click();
    await expect(lastBuild).toContainText('MY LAST BUILD ON');
    await expect(lastBuild).not.toContainText('NONE');
    await assertNoDocumentOverflow(page, 'Boss Practice Flight Deck');

    await armModalObserver(page);
    await page.getByTestId('weapon-wpn_beam').click();
    await waitForCombatTick(page, 20);
    expect(await readModalLog(page), 'Boss Practice opens 0 tick-0 modals').toEqual([]);
    const practice = await page.evaluate(() => {
      const snap = window.__FIRE_SHARKER__!.getHud();
      const w = window.__FIRE_SHARKER__!.getWorld()!;
      return {
        runKind: snap.runKind,
        rewardsEnabled: w.rules.rewardsEnabled,
        refitOpen: snap.refitOffer.active,
        weaponId: snap.pilots[0].weaponId,
        upgradeMask: snap.pilots[0].upgradeMask,
        modules: [...snap.pilots[0].modules],
      };
    });
    expect(practice).toEqual({
      runKind: 'boss_practice',
      rewardsEnabled: false,
      refitOpen: false,
      weaponId: 'wpn_beam',
      upgradeMask: snapshotMask,
      modules: snapshotModules,
    });
    await expect(page.getByTestId('hud-mode-badge')).toContainText(/PRACTICE/i);
    await abortToFlightDeck(page);

    collectors.assertClean();
  });

  /* ------------------------------------------------------------------ */
  /* v07-E6 — Arcade Pure                                                */
  /* ------------------------------------------------------------------ */

  test('v07-E6: Arcade Pure toggle hides Kits / My Last Build and suppresses every Refit (crate + post-boss bay)', async ({ page }) => {
    test.setTimeout(120_000);
    const collectors = attachStrictCollectors(page);
    await bootFlightDeck(page);
    await page.evaluate(async () => {
      await window.__FIRE_SHARKER__!.setProfileV4({
        clearedBossIds: ['boss_s1_colossus'],
        reachedBossIds: ['boss_s1_colossus', 'boss_s2_dreadnought'],
      });
    });

    const toggle = page.getByTestId('arcade-pure-toggle');
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-checked', 'true');
    await expect(toggle).toContainText('ARCADE PURE ON');
    await page.getByTestId('sortie-type-drop_in').click();
    await expect(page.getByTestId('doctrine-kits'), 'Arcade Pure hides Doctrine Kits').toHaveCount(0);
    await page.getByTestId('sortie-type-boss_practice').click();
    await expect(page.getByTestId('practice-boss')).toBeVisible();
    await expect(page.getByTestId('practice-last-build'), 'Arcade Pure hides My Last Build').toHaveCount(0);
    await page.getByTestId('sortie-type-campaign').click();
    await assertNoDocumentOverflow(page, 'Arcade Pure Flight Deck');

    // Live Campaign: a collected Zeppelin crate neither opens nor defers a bay.
    await page.getByTestId('weapon-wpn_spread').click();
    await waitForCombatTick(page, 10);
    expect(await page.evaluate(() => window.__FIRE_SHARKER__!.getWorld()!.rules.arcadePure)).toBe(true);
    await page.evaluate(() => {
      const w = window.__FIRE_SHARKER__!.getWorld()!;
      const p1 = w.players[0];
      p1.iFrames = 20_000;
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
    const tickAtCrate = await page.evaluate(() => window.__FIRE_SHARKER__!.getHud().tick);
    await page.waitForFunction((t) => window.__FIRE_SHARKER__!.getHud().tick >= t + 30, tickAtCrate);
    expect(
      await page.evaluate(() => {
        const w = window.__FIRE_SHARKER__!.getWorld()!;
        return { phase: w.phase, active: w.refitOffer.active, deferred: w.refitOffer.deferredCrateCount };
      }),
    ).toEqual({ phase: 'Playing', active: false, deferred: 0 });
    await expect(page.getByTestId('refit-bay')).toHaveCount(0);
    await abortToFlightDeck(page);

    // Post-boss: clearing S1 in Arcade Pure flies straight into S2 with zero Refit Bay.
    await page.evaluate((segmentIndex) => {
      window.__FIRE_SHARKER__!.startDirectCombat({
        mode: 'solo',
        weapon: 'wpn_spread',
        startWeaponLevel: 3,
        seed: 0x7e6,
        segmentIndex,
        maxSectorIndex: 1,
        arcadePure: true,
      });
    }, S1_BOSS_SEGMENT_INDEX);
    await waitForCombatTick(page, 3);
    await setInvulnerable(page);
    await waitForS1Boss(page);
    await page.evaluate(() => {
      window.__FIRE_SHARKER__!.getWorld()!.refitOffer.deferredCrateCount = 1;
    });
    await armModalObserver(page);
    await killBoss(page, true);
    await page.waitForFunction(() => window.__FIRE_SHARKER__!.getHud().sectorId === 'sec_2_azure_armada', undefined, {
      timeout: 25_000,
    });
    const s2Tick = await page.evaluate(() => window.__FIRE_SHARKER__!.getHud().tick);
    await page.waitForFunction((t) => window.__FIRE_SHARKER__!.getHud().tick >= t + 10, s2Tick);
    expect(await readModalLog(page), 'Arcade Pure opens zero Refit Bays').toEqual([]);
    expect(await page.evaluate(() => window.__FIRE_SHARKER__!.getHud().phase)).toBe('Playing');

    collectors.assertClean();
  });

  /* ------------------------------------------------------------------ */
  /* v07-E7 — Classic 10-Stage                                           */
  /* ------------------------------------------------------------------ */

  test('v07-E7: Classic 10-Stage campaign (9 Refit pauses) boots into Stage 1 AIRBASE ASSAULT takeoff cleanly', async ({ page }) => {
    test.setTimeout(90_000);
    const collectors = attachStrictCollectors(page);

    // Classic schedule: one Refit pause after each of C1..C9, none after C10.
    expect(CLASSIC_REFIT_PAUSES).toBe(9);
    expect(CLASSIC_REFIT_SCHEDULE).toHaveLength(10);
    expect(CLASSIC_REFIT_SCHEDULE.filter((e) => e.postBossSlots.length > 0)).toHaveLength(CLASSIC_REFIT_PAUSES);

    await bootFlightDeck(page);
    await page.getByTestId('campaign-mode-classic').click();
    await expect(page.getByTestId('campaign-mode-classic')).toHaveClass(/is-active/);
    await assertNoDocumentOverflow(page, 'Classic Flight Deck');

    await armModalObserver(page);
    await page.getByTestId('weapon-wpn_spread').click();
    await waitForCombatTick(page, 1);
    const boot = await page.evaluate(() => {
      const snap = window.__FIRE_SHARKER__!.getHud();
      const w = window.__FIRE_SHARKER__!.getWorld()!;
      return {
        sectorId: snap.sectorId,
        sectorName: snap.sectorName,
        campaignMode: w.rules.campaignMode,
        sectorIndex: w.timeline.sectorIndex,
        takeoffTotal: w.timeline.takeoffTotalTicks,
        takeoffRemaining: w.timeline.takeoffTicksRemaining,
      };
    });
    expect(boot).toMatchObject({ sectorId: 'classic_s1', sectorName: CLASSIC_S1_NAME, campaignMode: 'classic', sectorIndex: 0 });
    expect(boot.takeoffTotal, 'Stage 1 runs the runway takeoff intro').toBeGreaterThan(0);
    await expect(page.locator('.fs-sector-name')).toHaveText(CLASSIC_S1_NAME);

    // The takeoff completes and hands control back to normal flight, with no modal along the way.
    await page.waitForFunction(
      () => {
        const w = window.__FIRE_SHARKER__!.getWorld()!;
        return w.timeline.takeoffTicksRemaining === 0 && w.tick > w.timeline.takeoffTotalTicks;
      },
      undefined,
      { timeout: 20_000 },
    );
    const flying = await page.evaluate(() => {
      const snap = window.__FIRE_SHARKER__!.getHud();
      const p = window.__FIRE_SHARKER__!.getWorld()!.players[0];
      return { phase: snap.phase, sectorId: snap.sectorId, lives: p.lives, finite: Number.isFinite(p.x) && Number.isFinite(p.y) };
    });
    expect(flying).toEqual({ phase: 'Playing', sectorId: 'classic_s1', lives: 3, finite: true });
    expect(await readModalLog(page), 'Classic Stage 1 boot opens 0 modals').toEqual([]);
    await assertNoDocumentOverflow(page, 'Classic Stage 1 combat');
    await assertNoForbiddenText(page, 'Classic Stage 1 combat');
    await abortToFlightDeck(page);
    await expect(page.getByTestId('campaign-mode-classic')).toHaveClass(/is-active/);

    collectors.assertClean();
  });
});
