/**
 * Fire Sharker v0.6 — Wave 3C E2E: Precision Dodge + Volt-Seeker NO BOMBS live combat, the built-in Classic
 * 10-Stage Campaign on the Flight Deck (always unlocked, zero ROM plumbing), live Classic Stage 1 combat under
 * the VRAM budget, and Reload / Sortie-Again / mid & late Classic stage stability through the debug bridge.
 *
 * v0.7 Flight Deck (`WeaponSelectOverlay`) Classic Campaign DOM contract:
 *   - `campaign-strip` holds `campaign-mode-core` (`FIRE SHARKER · 6 SECTORS`) and `campaign-mode-classic`
 *     (`CLASSIC · 10 STAGES`); BOTH pills are always unlocked right on boot (no `.is-locked`, no `classic-rom-*`
 *     controls, no ROM error banner). The active pill carries `.is-active` + `aria-pressed="true"`.
 *   - Enter on either pill switches `campaignMode` (`'core' <-> 'classic'`) without launching a sortie.
 *   - Pause -> Abort returns straight to the Flight Deck (zero Hangar).
 */
import { test, expect, type Page } from '@playwright/test';
import { WEAPON_PLANES } from '../../src/content/weaponPlanes';

const COMBAT_CANVAS = '[data-testid="playfield-mount"] canvas';
const MAX_ATLAS_VRAM_BYTES = 64 * 1024 * 1024; // v0.8 §4 (`ATLAS_VRAM_BUDGET_BYTES`)
const MAX_TOTAL_VRAM_BYTES = 128 * 1024 * 1024; // v0.8 §4 (`TOTAL_VRAM_BUDGET_BYTES`)
const FLAG_OFF_MAX_ATLAS_VRAM_BYTES = 12 * 1024 * 1024; // MERGE_REVIEW P2-6 flag-off sentinel
const FLAG_OFF_MAX_TOTAL_VRAM_BYTES = 24 * 1024 * 1024; // MERGE_REVIEW P2-6 flag-off sentinel
const CORE_S1_NAME = 'EMERALD FOOTHILLS';
const CLASSIC_S1_NAME = 'AIRBASE ASSAULT';
const CLASSIC_S5_NAME = 'OLIVE MILITARY COMPLEX';
const CLASSIC_S10_NAME = 'CITADEL STRONGHOLD';
const CLASSIC_PILL = 'campaign-mode-classic';
const CORE_PILL = 'campaign-mode-core';
/** ROM-importer controls that must be gone from the Flight Deck entirely. */
const ROM_CONTROL_TEST_IDS: readonly string[] = [
  'classic-rom-file-input',
  'classic-rom-import-btn',
  'classic-rom-remove-btn',
  'classic-rom-error',
  'classic-rom-error-dismiss',
  'classic-rom-ext-hint',
  'classic-rom-status',
];

// ─────────────────────────────────────────────────────────────────────────────
// Strict collectors (0 pageerror / 0 console.error / 0 failed requests / 0 HTTP >= 400)
// ─────────────────────────────────────────────────────────────────────────────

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

// ─────────────────────────────────────────────────────────────────────────────
// Layout helpers
// ─────────────────────────────────────────────────────────────────────────────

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

/** Every visible text node under `scopeSelector` renders at >= 11px (the design-system type floor). */
async function assertReadableTypography(page: Page, scopeSelector: string, label: string): Promise<void> {
  const tooSmall = await page.evaluate((sel) => {
    const root = document.querySelector(sel);
    if (root === null) return ['<scope missing>'];
    const out: string[] = [];
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
      const text = node.textContent?.trim() ?? '';
      if (text === '') continue;
      const el = node.parentElement;
      if (el === null) continue;
      const rect = el.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) continue;
      const size = Number.parseFloat(getComputedStyle(el).fontSize);
      if (!(size >= 11)) {
        out.push(`${el.tagName.toLowerCase()}.${el.className} "${text.slice(0, 24)}" = ${getComputedStyle(el).fontSize}`);
      }
    }
    return out;
  }, scopeSelector);
  expect(tooSmall, `${label}: every visible text node >= 11px`).toEqual([]);
}

/** Scrolls each campaign control into view (the Flight Deck may scroll internally) and checks it fits. */
async function expectCampaignControlsInViewport(page: Page, testIds: readonly string[], suffix = ''): Promise<void> {
  for (const testId of testIds) {
    await page.getByTestId(testId).scrollIntoViewIfNeeded();
    await assertInViewport(page, `[data-testid="${testId}"]`, `${testId}${suffix}`);
  }
}

const CAMPAIGN_PILLS: readonly string[] = [CLASSIC_PILL, CORE_PILL, 'campaign-strip'];

/** The active campaign pill carries `.is-active` + `aria-pressed="true"` (the inactive one neither). */
async function expectActiveCampaign(page: Page, mode: 'core' | 'classic'): Promise<void> {
  const active = page.getByTestId(mode === 'core' ? CORE_PILL : CLASSIC_PILL);
  const inactive = page.getByTestId(mode === 'core' ? CLASSIC_PILL : CORE_PILL);
  await expect(active).toHaveClass(/is-active/);
  await expect(active).toHaveAttribute('aria-pressed', 'true');
  await expect(inactive).not.toHaveClass(/is-active/);
  await expect(inactive).toHaveAttribute('aria-pressed', 'false');
}

// ─────────────────────────────────────────────────────────────────────────────
// App helpers
// ─────────────────────────────────────────────────────────────────────────────

async function bootFlightDeck(page: Page): Promise<void> {
  await page.goto('/');
  await page.waitForFunction(() => Boolean(window.__FIRE_SHARKER__));
  await expect(page.getByTestId('title-screen')).toBeVisible();
  await waitForLayoutFrames(page, 2);
}

/** The ONLY campaign fields the Flight Deck still exposes: `screen` + `campaignMode` (no `classicRom*`). */
async function readCampaignSnapshot(page: Page): Promise<{ screen: string; campaignMode: string | null }> {
  return page.evaluate(() => {
    const s = window.__FIRE_SHARKER__!.getHud();
    return { screen: s.screen, campaignMode: s.campaignMode ?? null };
  });
}

async function assertClassicAlwaysUnlocked(page: Page): Promise<void> {
  await expect(page.getByTestId('campaign-strip')).toBeVisible();
  const classicPill = page.getByTestId(CLASSIC_PILL);
  await expect(classicPill).toBeVisible();
  await expect(classicPill).toContainText('CLASSIC · 10 STAGES');
  await expect(classicPill).not.toHaveClass(/is-locked/);
  await expect(classicPill).not.toHaveAttribute('aria-label', /ROM/i);
  const corePill = page.getByTestId(CORE_PILL);
  await expect(corePill).toBeVisible();
  await expect(corePill).toContainText('FIRE SHARKER · 6 SECTORS');
  await expect(corePill).not.toHaveClass(/is-locked/);
  for (const testId of ROM_CONTROL_TEST_IDS) {
    await expect(page.getByTestId(testId), `${testId} must be gone from the Flight Deck`).toHaveCount(0);
  }
}

async function assertStillOnFlightDeck(page: Page): Promise<void> {
  await expect(page.getByTestId('title-screen')).toBeVisible();
  await expect(page.locator(COMBAT_CANVAS)).toHaveCount(0);
}

/** Waits until the HUD snapshot reflects a live combat sortie on `sectorId` that has advanced `minTick` ticks. */
async function waitForLiveCombat(page: Page, sectorId: string | null, minTick: number): Promise<void> {
  await page.waitForFunction(
    ({ sectorId, minTick }) => {
      const s = window.__FIRE_SHARKER__?.getHud();
      return s !== undefined && s.screen === 'combat' && (sectorId === null || s.sectorId === sectorId) && s.tick >= minTick;
    },
    { sectorId, minTick },
    { timeout: 10_000 },
  );
}

async function launchFromFlightDeck(page: Page, weaponTestId: string, sectorId?: string): Promise<void> {
  await page.getByTestId(weaponTestId).click();
  await page.waitForSelector(COMBAT_CANVAS, { timeout: 10_000 });
  await expect(page.getByTestId('combat-frame')).toBeVisible();
  await waitForLiveCombat(page, sectorId ?? null, 8);
}

interface FrameSample {
  readonly frames: number;
  readonly elapsedTicks: number;
  readonly monotonic: boolean;
  readonly scannedNodes: number;
  readonly nonFinite: string[];
}

/**
 * Deep-scans the live `WorldState` on every animation frame until the simulation has advanced at
 * least `minTicks` ticks, collecting every NaN / Infinity encountered anywhere in the state tree.
 */
async function sampleWorldFrames(page: Page, minTicks: number): Promise<FrameSample> {
  return page.evaluate(
    ({ min }) =>
      new Promise<FrameSample>((resolve) => {
        const nonFinite: string[] = [];
        const ticks: number[] = [];
        let scannedNodes = 0;
        const scan = (value: unknown, path: string, seen: WeakSet<object>, budget: { left: number }): void => {
          if (budget.left <= 0 || nonFinite.length >= 20) return;
          if (typeof value === 'number') {
            if (!Number.isFinite(value)) nonFinite.push(`${path}=${String(value)}`);
            return;
          }
          if (value === null || typeof value !== 'object') return;
          if (seen.has(value)) return;
          seen.add(value);
          budget.left -= 1;
          scannedNodes += 1;
          if (ArrayBuffer.isView(value)) {
            const view = value as unknown as ArrayLike<number>;
            for (let i = 0; i < view.length; i++) {
              const n = view[i];
              if (typeof n === 'number' && !Number.isFinite(n)) nonFinite.push(`${path}[${i}]=${String(n)}`);
            }
            return;
          }
          if (Array.isArray(value)) {
            value.forEach((item, i) => scan(item, `${path}[${i}]`, seen, budget));
            return;
          }
          for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
            scan(item, `${path}.${key}`, seen, budget);
          }
        };
        const startTick = window.__FIRE_SHARKER__!.getHud().tick;
        let frames = 0;
        const step = (): void => {
          const world = window.__FIRE_SHARKER__!.getWorld();
          const tick = window.__FIRE_SHARKER__!.getHud().tick;
          if (world !== null) scan(world, 'world', new WeakSet(), { left: 500_000 });
          ticks.push(tick);
          frames += 1;
          if (frames >= min && tick - startTick >= min) {
            const monotonic = ticks.every((t, i) => i === 0 || t >= ticks[i - 1]!);
            resolve({ frames, elapsedTicks: tick - startTick, monotonic, scannedNodes, nonFinite: nonFinite.slice(0, 20) });
            return;
          }
          requestAnimationFrame(step);
        };
        requestAnimationFrame(step);
      }),
    { min: minTicks },
  );
}

/** Asserts the live Classic stage under test: >= 20 NaN-free frames, Sprite Atlas <= 64 MB & total <= 128 MB VRAM. */
async function assertLiveClassicStageClean(page: Page, sectorId: string, minFrames = 20): Promise<void> {
  const sample = await sampleWorldFrames(page, minFrames);
  expect(sample.elapsedTicks, `${sectorId} elapsed ticks`).toBeGreaterThanOrEqual(minFrames);
  expect(sample.frames, `${sectorId} sampled frames`).toBeGreaterThanOrEqual(minFrames);
  expect(sample.monotonic, `${sectorId} simulation ticks never regress`).toBe(true);
  expect(sample.scannedNodes, `${sectorId} NaN deep-scan actually traversed the WorldState`).toBeGreaterThan(1_000);
  expect(sample.nonFinite, `${sectorId} zero NaN / Infinity in live Classic WorldState`).toEqual([]);
  const diag = await page.evaluate(() => window.__FIRE_SHARKER__!.getRenderDiagnostics());
  expect(diag.activeSectorId, `${sectorId} active sector`).toBe(sectorId);
  expect(diag.atlasVramBytes, `${sectorId} atlas VRAM <= 64 MB`).toBeLessThanOrEqual(MAX_ATLAS_VRAM_BYTES);
  expect(diag.atlasVramBytes, `${sectorId} flag-off atlas sentinel <= 12 MB`).toBeLessThanOrEqual(FLAG_OFF_MAX_ATLAS_VRAM_BYTES);
  expect(diag.totalVramBytes, `${sectorId} total VRAM <= 128 MB`).toBeLessThanOrEqual(MAX_TOTAL_VRAM_BYTES);
  expect(diag.totalVramBytes, `${sectorId} flag-off total sentinel <= 24 MB`).toBeLessThanOrEqual(FLAG_OFF_MAX_TOTAL_VRAM_BYTES);
}

interface LiveCombatSnapshot {
  readonly screen: string;
  readonly sectorId: string;
  readonly sectorName: string | null;
  readonly sectorIndex: number;
  readonly timelineSectorId: string | null;
  readonly segmentKind: string | null;
  readonly bossActive: boolean | null;
  readonly bossId: string | null;
  readonly phase: string;
}

async function readLiveCombat(page: Page): Promise<LiveCombatSnapshot> {
  return page.evaluate(() => {
    const dbg = window.__FIRE_SHARKER__!;
    const s = dbg.getHud();
    const w = dbg.getWorld();
    return {
      screen: s.screen,
      sectorId: s.sectorId,
      sectorName: s.sectorName ?? null,
      sectorIndex: s.sectorIndex,
      timelineSectorId: w?.timeline.sectorId ?? null,
      segmentKind: w?.timeline.segmentKind ?? null,
      bossActive: w?.boss.active ?? null,
      bossId: w?.boss.bossId ?? null,
      phase: s.phase,
    };
  });
}

/** Debug bridge launch (`startDirectCombat(opts?: DirectCombatOptions)` — exact `gameController.ts` signature). */
async function launchViaDebugBridge(
  page: Page,
  launch: {
    readonly sectorId: 'classic_s5' | 'classic_s10';
    readonly segmentIndex: 0 | 1;
    readonly startWeaponLevel: 4 | 6;
    readonly seed: number;
  },
): Promise<void> {
  await page.evaluate(
    ({ sectorId, segmentIndex, startWeaponLevel, seed }) => {
      const dbg = window.__FIRE_SHARKER__!;
      dbg.dispatchTestKey('KeyZ', false);
      dbg.startDirectCombat({
        mode: 'solo',
        weapon: 'wpn_spread',
        startWeaponLevel,
        sectorId,
        segmentIndex,
        maxSectorIndex: 9,
        seed,
      });
      const world = dbg.getWorld();
      if (world !== null) world.players[0].iFrames = 600;
    },
    launch,
  );
  await page.waitForSelector(COMBAT_CANVAS, { timeout: 10_000 });
  await expect(page.getByTestId('combat-frame')).toBeVisible();
  await waitForLiveCombat(page, launch.sectorId, 1);
}

/** Pause (unless already paused) -> Abort -> confirm -> straight back to the Flight Deck (zero Hangar). */
async function abortToFlightDeck(page: Page, alreadyPaused = false): Promise<void> {
  if (!alreadyPaused) {
    await page.keyboard.press('Escape');
  }
  await expect(page.getByTestId('pause-overlay')).toBeVisible({ timeout: 5_000 });
  await page.getByTestId('pause-abort').click();
  await expect(page.getByTestId('pause-confirm')).toBeVisible({ timeout: 5_000 });
  await page.getByTestId('pause-confirm-yes').click();
  await expect(page.getByTestId('title-screen')).toBeVisible({ timeout: 10_000 });
  await expect(page.getByTestId('flight-deck')).toBeVisible();
  await expect(page.getByTestId('hangar-screen')).toHaveCount(0);
}

// ─────────────────────────────────────────────────────────────────────────────
// Tests
// ─────────────────────────────────────────────────────────────────────────────

test.describe('v0.6 Wave 3C — Precision Dodge, Flight Deck Enter Safety & Built-In Classic 10-Stage Campaign (Chromium & Firefox)', () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'getGamepads', { value: () => [], configurable: true });
    });
  });
  test('v06-P1: Flight Deck zero-overflow @1280x800 & 820x640 · Volt Wasp NO BAY chassis · live combat 0/0 NO BAY · Shift DODGE · Pause PRECISION DODGE', async ({
    page,
  }) => {
    const collectors = attachStrictCollectors(page);

    await page.setViewportSize({ width: 1280, height: 800 });
    await bootFlightDeck(page);
    await assertNoDocumentOverflow(page);

    await page.setViewportSize({ width: 820, height: 640 });
    await waitForLayoutFrames(page, 2);
    await assertNoDocumentOverflow(page);
    // Built-in Classic campaign: the pill is unlocked right on boot (no ROM import step).
    await expect(page.getByTestId('campaign-mode-classic')).not.toHaveClass(/is-locked/);

    await page.setViewportSize({ width: 1280, height: 800 });
    await waitForLayoutFrames(page, 2);
    await assertNoDocumentOverflow(page);

    // Select the Volt Wasp (Seeker) plane on the Flight Deck: NO BAY bomb stat + chassis rule badge in viewport.
    const seekerCard = page.getByTestId('weapon-wpn_seeker');
    await seekerCard.focus();
    await expect(seekerCard).toHaveAttribute('data-focused', 'true');
    await expect(page.locator('article.fs-wcard[data-weapon="wpn_seeker"]')).toHaveClass(/hue-lime/);
    await expect(page.locator('[data-testid="plane-stats-wpn_seeker"] .is-none')).toHaveText('NO BAY');
    const chassisRule = page.getByTestId('chassis-rule-wpn_seeker');
    await expect(chassisRule).toBeVisible();
    await expect(chassisRule).toHaveAttribute('data-rule', WEAPON_PLANES.wpn_seeker.chassisRule);
    await assertInViewport(page, '[data-testid="chassis-rule-wpn_seeker"]', 'seeker chassis rule badge');

    // Launch sortie into combat: CombatFrame mounts cleanly with the 0 / 0 · NO BAY indicator.
    await launchFromFlightDeck(page, 'weapon-wpn_seeker');
    await expect(page.getByTestId('hud-weapon-p1')).toHaveText(WEAPON_PLANES.wpn_seeker.pillarLabel.toUpperCase());
    await expect(page.getByTestId('hud-plane-p1')).toHaveText(WEAPON_PLANES.wpn_seeker.callsign.toUpperCase());
    const bombs = page.getByTestId('hud-bombs-p1');
    await expect(bombs).toBeVisible();
    await expect(bombs).toHaveAttribute('data-no-bomb-bay', 'true');
    await expect(bombs).toHaveAttribute('data-value', '0');
    await expect(bombs).toHaveAttribute('data-max', '0');
    await expect(bombs).toContainText('NO BAY');
    await expect(page.getByTestId('hud-focus-p1')).toHaveCount(0);
    const bay = await page.evaluate(() => {
      const p = window.__FIRE_SHARKER__!.getHud().pilots[0];
      return { bombs: p.bombs, maxBombs: p.maxBombs, weapon: p.weaponId };
    });
    expect(bay).toEqual({ bombs: 0, maxBombs: 0, weapon: 'wpn_seeker' });

    // Hold Shift while firing -> live combat activates the HUD DODGE pill with active focus state.
    await page.keyboard.down('KeyZ');
    await page.keyboard.down('ShiftLeft');
    const focusPill = page.getByTestId('hud-focus-p1');
    await expect(focusPill).toBeVisible({ timeout: 5_000 });
    await expect(focusPill).toContainText('DODGE');
    await expect(page.getByTestId('hud-pilot-p1')).toHaveAttribute('data-focus', 'on');
    await expect(page.getByTestId('hud-pilot-p1')).toHaveClass(/is-focused/);
    await expect(page.getByTestId('hud-loadout-p1')).toHaveClass(/is-focused/);
    await page.waitForTimeout(220);

    // Release Shift -> DODGE pill clears cleanly.
    await page.keyboard.up('ShiftLeft');
    await page.keyboard.up('KeyZ');
    await expect(page.getByTestId('hud-focus-p1')).toHaveCount(0, { timeout: 5_000 });
    await expect(page.getByTestId('hud-pilot-p1')).toHaveAttribute('data-focus', 'off');

    // Pause Overlay: PRECISION DODGE reference + sector name render cleanly with zero overflow.
    await page.keyboard.press('Escape');
    const pause = page.getByTestId('pause-overlay');
    await expect(pause).toBeVisible({ timeout: 5_000 });
    await expect(pause).toContainText('PRECISION DODGE');
    await expect(page.getByTestId('pause-summary')).toContainText(CORE_S1_NAME);
    await expect(page.locator('.fs-sector-name')).toHaveText(CORE_S1_NAME);
    await waitForLayoutFrames(page, 2);
    await assertNoDocumentOverflow(page);
    await assertInViewport(page, '[data-testid="pause-overlay"] .fs-modal-card', 'pause card');
    expect(await readCampaignSnapshot(page)).toMatchObject({ screen: 'combat' });

    // Resume -> back to live combat without errors.
    await page.getByTestId('pause-resume').click();
    await expect(pause).toBeHidden({ timeout: 5_000 });
    await expect(page.getByTestId('combat-frame')).toBeVisible();

    collectors.assertClean();
  });

  test('v06-P2: Flight Deck boots with Classic 10-Stage immediately UNLOCKED (zero ROM controls) · Enter on either campaign pill switches campaignMode without a sortie · active pill, zero overflow & >= 11px typography @1280x720 / 1920x1080 / 820x640', async ({
    page,
  }) => {
    const collectors = attachStrictCollectors(page);
    await page.setViewportSize({ width: 1280, height: 720 });
    await bootFlightDeck(page);

    // Boot state: Core active, Classic unlocked, NO ROM importer plumbing anywhere on the Flight Deck.
    await assertClassicAlwaysUnlocked(page);
    await expectActiveCampaign(page, 'core');
    expect(await readCampaignSnapshot(page)).toEqual({ screen: 'title', campaignMode: 'core' });
    expect(Object.keys(await readCampaignSnapshot(page)).sort(), 'campaign snapshot only exposes screen + campaignMode').toEqual([
      'campaignMode',
      'screen',
    ]);
    await assertNoDocumentOverflow(page);
    await expectCampaignControlsInViewport(page, CAMPAIGN_PILLS);

    // Keyboard focus the Classic pill and press Enter: switches to Classic WITHOUT launching a sortie.
    const classicPill = page.getByTestId(CLASSIC_PILL);
    await classicPill.focus();
    await expect(classicPill).toHaveAttribute('data-focused', 'true');
    await page.keyboard.press('Enter');
    await page.waitForTimeout(400);
    await assertStillOnFlightDeck(page);
    await expectActiveCampaign(page, 'classic');
    expect(await readCampaignSnapshot(page)).toEqual({ screen: 'title', campaignMode: 'classic' });

    // Classic mode Flight Deck: zero document overflow, readable typography and both campaign pills
    // fully reachable in the viewport across the three canonical viewports.
    for (const [width, height] of [
      [1280, 720],
      [1920, 1080],
      [820, 640],
    ] as const) {
      await page.setViewportSize({ width, height });
      await waitForLayoutFrames(page, 2);
      await assertNoDocumentOverflow(page);
      await assertReadableTypography(page, '[data-testid="title-screen"]', `Classic Flight Deck @${width}x${height}`);
      await expectActiveCampaign(page, 'classic');
      await expectCampaignControlsInViewport(page, CAMPAIGN_PILLS, `@${width}x${height}`);
      expect(await readCampaignSnapshot(page)).toEqual({ screen: 'title', campaignMode: 'classic' });
    }

    // Back to 1280x720: Enter on the Core pill flips straight back to Core, still without a sortie.
    await page.setViewportSize({ width: 1280, height: 720 });
    await waitForLayoutFrames(page, 2);
    const corePill = page.getByTestId(CORE_PILL);
    await corePill.focus();
    await expect(corePill).toHaveAttribute('data-focused', 'true');
    await page.keyboard.press('Enter');
    await page.waitForTimeout(400);
    await assertStillOnFlightDeck(page);
    await expectActiveCampaign(page, 'core');
    expect(await readCampaignSnapshot(page)).toEqual({ screen: 'title', campaignMode: 'core' });
    await assertNoDocumentOverflow(page);
    await assertClassicAlwaysUnlocked(page);

    collectors.assertClean();
  });

  test('v06-P3: Classic Stage 1 (COASTAL AIRFIELD) live combat — >= 20 NaN-free frames, Sprite Atlas <= 64 MB & total <= 128 MB VRAM, HUD & PauseOverlay stage name, zero errors -> Pause -> Abort to Flight Deck -> back to Core', async ({
    page,
  }) => {
    test.setTimeout(90_000);
    const collectors = attachStrictCollectors(page);
    await page.setViewportSize({ width: 1280, height: 720 });
    await bootFlightDeck(page);
    await assertClassicAlwaysUnlocked(page);

    // Click the Classic pill: Classic 10-Stage becomes the active campaign on the Flight Deck.
    await page.getByTestId(CLASSIC_PILL).click();
    await expectActiveCampaign(page, 'classic');
    expect(await readCampaignSnapshot(page)).toEqual({ screen: 'title', campaignMode: 'classic' });

    // Launch Classic Stage 1 with Spread: live CombatFrame mounts on classic_s1 with zero exceptions.
    await launchFromFlightDeck(page, 'weapon-wpn_spread', 'classic_s1');
    const launched = await readLiveCombat(page);
    expect(launched).toEqual({
      screen: 'combat',
      sectorId: 'classic_s1',
      sectorName: CLASSIC_S1_NAME,
      sectorIndex: 0,
      timelineSectorId: 'classic_s1',
      segmentKind: 'scroll_map',
      bossActive: false,
      bossId: null,
      phase: 'Playing',
    });
    await expect(page.locator('.fs-sector-name')).toHaveText(CLASSIC_S1_NAME);
    await expect(page.locator('[data-testid="hud-banner"][data-banner-kind="sector_start"]')).toContainText(
      CLASSIC_S1_NAME,
    );
    await expect(page.getByTestId('hud-weapon-p1')).toHaveText(WEAPON_PLANES.wpn_spread.pillarLabel.toUpperCase());

    // Steps smoothly for >= 20 frames with zero NaN / Infinity anywhere in the WorldState, inside the VRAM budget.
    await assertLiveClassicStageClean(page, 'classic_s1');
    collectors.assertClean();

    // Pause: HUD + PauseOverlay both display the Classic Stage 1 name, cleanly without crashing.
    await page.keyboard.press('Escape');
    const pause = page.getByTestId('pause-overlay');
    await expect(pause).toBeVisible({ timeout: 5_000 });
    await expect(page.getByTestId('pause-summary')).toContainText(CLASSIC_S1_NAME);
    await expect(pause).toContainText('PRECISION DODGE');
    await expect(page.locator('.fs-sector-name')).toHaveText(CLASSIC_S1_NAME);
    await waitForLayoutFrames(page, 2);
    await assertNoDocumentOverflow(page);
    await assertInViewport(page, '[data-testid="pause-overlay"] .fs-modal-card', 'pause card');
    expect(
      await page.evaluate(() => {
        const s = window.__FIRE_SHARKER__!.getHud();
        return { paused: s.paused, sectorId: s.sectorId, sectorName: s.sectorName ?? null };
      }),
    ).toEqual({ paused: true, sectorId: 'classic_s1', sectorName: CLASSIC_S1_NAME });

    // Abort straight back to the Flight Deck: Classic stays the active campaign with zero ROM plumbing.
    await abortToFlightDeck(page, true);
    await assertClassicAlwaysUnlocked(page);
    await expectActiveCampaign(page, 'classic');
    expect(await readCampaignSnapshot(page)).toEqual({ screen: 'title', campaignMode: 'classic' });

    // Switch back to Core cleanly: Core active, Classic badge gone, no overflow, still on the Flight Deck.
    await page.getByTestId(CORE_PILL).click();
    await expectActiveCampaign(page, 'core');
    expect(await readCampaignSnapshot(page)).toEqual({ screen: 'title', campaignMode: 'core' });
    await assertStillOnFlightDeck(page);
    await assertNoDocumentOverflow(page);

    collectors.assertClean();
  });

  test('v06-P4: Campaign snapshot reads only { screen, campaignMode } · Classic Stage 1 survives Reload & Sortie-Again · mid (classic_s5) & late (classic_s10 boss) Classic stages stay NaN-free in VRAM budget via the debug bridge', async ({
    page,
  }) => {
    test.setTimeout(120_000);
    const collectors = attachStrictCollectors(page);
    await page.setViewportSize({ width: 1280, height: 720 });
    await bootFlightDeck(page);

    // No `classicRom*` fields anywhere: the snapshot helper reads exactly `screen` + `campaignMode`,
    // and the Flight Deck carries zero ROM-importer controls on a cold boot.
    expect(Object.keys(await readCampaignSnapshot(page)).sort()).toEqual(['campaignMode', 'screen']);
    expect(await readCampaignSnapshot(page)).toEqual({ screen: 'title', campaignMode: 'core' });
    await assertClassicAlwaysUnlocked(page);

    // Reload: Classic stays built-in and unlocked (nothing to re-import), Core active on boot.
    await page.reload();
    await page.waitForFunction(() => Boolean(window.__FIRE_SHARKER__));
    await expect(page.getByTestId('title-screen')).toBeVisible();
    await assertClassicAlwaysUnlocked(page);
    await expectActiveCampaign(page, 'core');
    expect(await readCampaignSnapshot(page)).toEqual({ screen: 'title', campaignMode: 'core' });

    // Classic Stage 1 -> forced settle -> pure-arcade Score Debrief -> RETRY relaunches Classic Stage 1 cleanly.
    await page.getByTestId(CLASSIC_PILL).click();
    await expectActiveCampaign(page, 'classic');
    await launchFromFlightDeck(page, 'weapon-wpn_spread', 'classic_s1');
    expect(await readLiveCombat(page)).toMatchObject({
      screen: 'combat',
      sectorId: 'classic_s1',
      sectorName: CLASSIC_S1_NAME,
      timelineSectorId: 'classic_s1',
      phase: 'Playing',
    });
    await assertLiveClassicStageClean(page, 'classic_s1');
    await page.evaluate(async () => {
      await window.__FIRE_SHARKER__!.forceSettleSector1ForTest({ fullDismantle: true });
    });
    await expect(page.getByTestId('debrief-overlay')).toBeVisible({ timeout: 10_000 });
    await expect(page.getByTestId('debrief-outcome')).toHaveAttribute('data-outcome', 'victory');
    await page.getByTestId('debrief-again').click();
    await page.waitForSelector(COMBAT_CANVAS, { timeout: 10_000 });
    await expect(page.getByTestId('combat-frame')).toBeVisible();
    await waitForLiveCombat(page, 'classic_s1', 8);
    const again = await readLiveCombat(page);
    expect(again).toMatchObject({
      screen: 'combat',
      sectorId: 'classic_s1',
      sectorName: CLASSIC_S1_NAME,
      sectorIndex: 0,
      timelineSectorId: 'classic_s1',
      phase: 'Playing',
    });
    await expect(page.locator('.fs-sector-name')).toHaveText(CLASSIC_S1_NAME);
    await assertLiveClassicStageClean(page, 'classic_s1');
    collectors.assertClean();

    // Mid-campaign Classic stage straight through the debug bridge: Stage 5 opens clean on its own tilemap.
    await launchViaDebugBridge(page, { sectorId: 'classic_s5', segmentIndex: 0, startWeaponLevel: 4, seed: 20261207 });
    const mid = await readLiveCombat(page);
    expect(mid).toEqual({
      screen: 'combat',
      sectorId: 'classic_s5',
      sectorName: CLASSIC_S5_NAME,
      sectorIndex: 4,
      timelineSectorId: 'classic_s5',
      segmentKind: 'scroll_map',
      bossActive: false,
      bossId: null,
      phase: 'Playing',
    });
    await expect(page.locator('.fs-sector-name')).toHaveText(CLASSIC_S5_NAME);
    await assertLiveClassicStageClean(page, 'classic_s5');

    // Late Classic stage: Stage 10 boss segment spawns Otakebi on the Sky Fortress tilemap, NaN-free.
    await launchViaDebugBridge(page, { sectorId: 'classic_s10', segmentIndex: 1, startWeaponLevel: 6, seed: 20261208 });
    const late = await readLiveCombat(page);
    expect(late).toEqual({
      screen: 'combat',
      sectorId: 'classic_s10',
      sectorName: CLASSIC_S10_NAME,
      sectorIndex: 9,
      timelineSectorId: 'classic_s10',
      segmentKind: 'boss',
      bossActive: true,
      bossId: 'boss_c10_mega_fortress',
      phase: 'Playing',
    });
    await expect(page.locator('.fs-sector-name')).toHaveText(CLASSIC_S10_NAME);
    await assertLiveClassicStageClean(page, 'classic_s10');

    // Leave the bridge sortie the normal way: Classic is still the active, unlocked campaign.
    await abortToFlightDeck(page);
    await assertClassicAlwaysUnlocked(page);
    expect(await readCampaignSnapshot(page)).toEqual({ screen: 'title', campaignMode: 'classic' });
    await assertNoDocumentOverflow(page);

    collectors.assertClean();
  });
});
