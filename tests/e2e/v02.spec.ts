import { test, expect, type Page } from '@playwright/test';

const COMBAT_CANVAS = '[data-testid="playfield-mount"] canvas';
const MAX_VFX_COVERAGE_PX = 34_020;

interface ViewportRect {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
  readonly width: number;
  readonly height: number;
  readonly innerWidth: number;
  readonly innerHeight: number;
}

async function waitForLayoutFrames(page: Page): Promise<void> {
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
      }),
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

async function getSelectorRect(page: Page, selector: string): Promise<ViewportRect> {
  return page.evaluate((sel) => {
    const el = document.querySelector(sel);
    if (!el) {
      return {
        left: -1,
        top: -1,
        right: -1,
        bottom: -1,
        width: 0,
        height: 0,
        innerWidth: window.innerWidth,
        innerHeight: window.innerHeight,
      };
    }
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
}

const SETTING_ROW_SUFFIXES = [
  'mute',
  'master',
  'music',
  'sfx',
  'graphics',
  'scaling',
  'hitbox',
  'shake',
  'flash',
  'audio-alerts',
  'colorblind',
] as const;

async function assertNoModalOverflow(page: Page, selector: string, label = selector): Promise<void> {
  const dims = await page.evaluate((sel) => {
    const el = document.querySelector<HTMLElement>(sel);
    if (!el) return null;
    return {
      scrollHeight: el.scrollHeight,
      clientHeight: el.clientHeight,
      scrollWidth: el.scrollWidth,
      clientWidth: el.clientWidth,
    };
  }, selector);
  expect(dims, `${label} should exist`).not.toBeNull();
  expect(dims!.scrollHeight, `${label} vertical scroll (${dims!.scrollHeight} > ${dims!.clientHeight})`).toBeLessThanOrEqual(
    dims!.clientHeight + 1,
  );
  expect(dims!.scrollWidth, `${label} horizontal scroll (${dims!.scrollWidth} > ${dims!.clientWidth})`).toBeLessThanOrEqual(
    dims!.clientWidth + 1,
  );
}

async function assertInViewport(page: Page, selector: string, label = selector): Promise<void> {
  const r = await getSelectorRect(page, selector);
  expect(r.width, `${label} width`).toBeGreaterThan(0);
  expect(r.height, `${label} height`).toBeGreaterThan(0);
  expect(r.left, `${label} left >= 0`).toBeGreaterThanOrEqual(-0.5);
  expect(r.top, `${label} top >= 0`).toBeGreaterThanOrEqual(-0.5);
  expect(r.right, `${label} right (${r.right}) <= ${r.innerWidth}`).toBeLessThanOrEqual(r.innerWidth + 0.5);
  expect(r.bottom, `${label} bottom (${r.bottom}) <= ${r.innerHeight}`).toBeLessThanOrEqual(r.innerHeight + 0.5);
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

  expect(violations, `found visible text below ${minPx}px`).toEqual([]);
}

async function assertCanvasNonBlank(page: Page, selector: string): Promise<void> {
  const info = await page.evaluate((sel) => {
    const canvas = document.querySelector<HTMLCanvasElement>(sel);
    if (!canvas) return { found: false, width: 0, height: 0, distinctColors: 0, brightPixels: 0 };
    const ctx = canvas.getContext('2d');
    if (!ctx) return { found: true, width: canvas.width, height: canvas.height, distinctColors: 0, brightPixels: 0 };
    const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const colors = new Set<number>();
    let brightPixels = 0;
    for (let i = 0; i < data.length; i += 4) {
      const r = data[i]!;
      const g = data[i + 1]!;
      const b = data[i + 2]!;
      const a = data[i + 3]!;
      if (a === 0) continue;
      colors.add((r << 16) | (g << 8) | b);
      if (r >= 60 || g >= 60 || b >= 60) brightPixels += 1;
    }
    return {
      found: true,
      width: canvas.width,
      height: canvas.height,
      distinctColors: colors.size,
      brightPixels,
    };
  }, selector);

  expect(info.found, `${selector} should exist`).toBe(true);
  expect(info.width, `${selector} width`).toBeGreaterThan(0);
  expect(info.height, `${selector} height`).toBeGreaterThan(0);
  expect(info.distinctColors, `${selector} distinct RGB colors`).toBeGreaterThanOrEqual(4);
  expect(info.brightPixels, `${selector} bright foreground pixels`).toBeGreaterThan(20);
}

test.describe('v0.2 Multi-Resolution Visual, UX, Navigation & 5-Weapons Combat Gates', () => {
  test('v0.2-UI1: FLIGHT DECK Title & Options at 1920x1080 and 1280x720 (100% offline bundled fonts)', async ({
    page,
    browserName,
  }) => {
    test.skip(browserName !== 'chromium', 'v0.2 visual/layout suite runs on Chromium');

    const errors: string[] = [];
    const blockedExternal: string[] = [];
    page.on('pageerror', (err) => errors.push(err.message));
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`);
    });

    // Block every external HTTP(S) request to prove Fontsource Chakra Petch + JetBrains Mono load 100% offline.
    await page.route('**/*', (route) => {
      const url = new URL(route.request().url());
      const local =
        url.hostname === 'localhost' ||
        url.hostname === '127.0.0.1' ||
        url.protocol === 'data:' ||
        url.protocol === 'blob:';
      if (local) {
        return route.continue();
      }
      blockedExternal.push(route.request().url());
      return route.abort('blockedbyclient');
    });

    await page.setViewportSize({ width: 1920, height: 1080 });
    await page.goto('/');
    await page.waitForFunction(() => Boolean(window.__fireSharkerDebug));
    await expect(page.getByTestId('title-screen')).toBeVisible();

    // Wait for bundled Fontsource faces to finish loading and verify both families are active.
    const loadedFonts = await page.evaluate(async () => {
      await document.fonts.ready;
      const families = new Set<string>();
      for (const face of document.fonts) {
        if (face.status === 'loaded') {
          families.add(face.family.replace(/^['"]|['"]$/g, ''));
        }
      }
      return [...families];
    });
    expect(loadedFonts).toContain('Chakra Petch');
    expect(loadedFonts).toContain('JetBrains Mono');
    expect(blockedExternal).toEqual([]);

    const checkTitleAtViewport = async (width: number, height: number, screenshotPath: string): Promise<void> => {
      await page.setViewportSize({ width, height });
      await waitForLayoutFrames(page);
      await page.waitForTimeout(120);

      await assertNoDocumentOverflow(page);
      for (const testId of [
        'weapon-wpn_spread',
        'weapon-wpn_flame',
        'weapon-wpn_beam',
        'weapon-wpn_seeker',
        'weapon-wpn_flamer',
        'mode-toggle',
        'hangar-bar',
        'open-hangar',
      ]) {
        await expect(page.getByTestId(testId)).toBeVisible();
        await assertInViewport(page, `[data-testid="${testId}"]`, `${testId} @ ${width}x${height}`);
      }

      await assertMinVisibleFontSize(page, 11);

      for (const previewId of [
        'preview-wpn_spread',
        'preview-wpn_flame',
        'preview-wpn_beam',
        'preview-wpn_seeker',
        'preview-wpn_flamer',
      ]) {
        await assertCanvasNonBlank(page, `[data-testid="${previewId}"] canvas`);
      }

      await page.screenshot({ path: screenshotPath });
    };

    await checkTitleAtViewport(1920, 1080, 'test-results/v02-title-1920x1080.png');
    await checkTitleAtViewport(1280, 720, 'test-results/v02-title-1280x720.png');

    // Open Options modal from Title at 1280x720, verify all 10 settings rows + close fit viewport with zero scroll.
    await page.getByTestId('open-options').click();
    await expect(page.getByTestId('options-overlay')).toBeVisible();
    await waitForLayoutFrames(page);
    await assertNoDocumentOverflow(page);
    await assertNoModalOverflow(page, '[data-testid="options-overlay"]', 'options overlay @ 1280x720');
    await assertNoModalOverflow(page, '[data-testid="options-overlay"] .fs-modal-card', 'options modal card @ 1280x720');
    await assertInViewport(page, '[data-testid="options-overlay"] .fs-modal-card', 'options modal @ 1280x720');
    for (const suffix of SETTING_ROW_SUFFIXES) {
      const rowId = `options-${suffix}`;
      await expect(page.getByTestId(rowId)).toBeVisible();
      await assertInViewport(page, `[data-testid="${rowId}"]`, `${rowId} @ 1280x720`);
    }
    await expect(page.getByTestId('options-close')).toBeVisible();
    await assertInViewport(page, '[data-testid="options-close"]', 'options-close @ 1280x720');
    await assertMinVisibleFontSize(page, 11);
    await page.getByTestId('options-close').click();
    await expect(page.getByTestId('options-overlay')).toBeHidden();
    expect(errors).toEqual([]);
  });

  test('v0.2-UI2: Squadron Hangar Command Deck layout fit at 1920x1080 and 1280x720 (Solo + 2P warning)', async ({
    page,
    browserName,
  }) => {
    test.skip(browserName !== 'chromium', 'v0.2 visual/layout suite runs on Chromium');

    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(err.message));

    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto('/');
    await page.waitForFunction(() => Boolean(window.__fireSharkerDebug));

    // Clear Sector 1 with Full Boss Dismantle so Salvage >= 200 populates V3 save.
    await page.getByTestId('weapon-wpn_spread').click();
    await page.waitForSelector(COMBAT_CANVAS, { timeout: 10_000 });
    await page.evaluate(async () => {
      await window.__fireSharkerDebug!.forceSettleSector1ForTest({ fullDismantle: true });
    });
    await expect(page.getByTestId('debrief-outcome')).toHaveAttribute('data-outcome', 'victory', { timeout: 10_000 });

    // Reload from IndexedDB and verify populated V3 rewards persist cleanly.
    await page.reload();
    await page.waitForFunction(() => Boolean(window.__fireSharkerDebug));
    const restored = await page.evaluate(() => {
      const saveV3 = window.__fireSharkerDebug!.getSnapshot().saveV3;
      return {
        schemaVersion: saveV3.schemaVersion,
        salvage: saveV3.salvage,
        airframes: saveV3.unlockedAirframes,
        weapons: saveV3.unlockedWeapons,
      };
    });
    expect(restored.schemaVersion).toBe(3);
    expect(restored.salvage).toBeGreaterThanOrEqual(200);
    expect(restored.airframes).toEqual(['chassis_balanced']);
    expect(restored.weapons).toEqual(['wpn_spread', 'wpn_flame', 'wpn_beam', 'wpn_seeker', 'wpn_flamer']);

    // Enter 3-Tab Mirror Hangar.
    await page.getByTestId('open-hangar').click();
    await expect(page.getByTestId('hangar-screen')).toBeVisible();

    // Assert NO internal dev strings ("v0.1b" / "POST-v0.1") appear across any Mirror Hangar tab.
    for (const tabId of [
      'hangar-tab-loadout',
      'hangar-tab-tech_tree',
      'hangar-tab-squadron',
    ]) {
      await page.getByTestId(tabId).click();
      await waitForLayoutFrames(page);
      const bodyText = await page.evaluate(() => document.body.innerText);
      expect(bodyText, `${tabId} must not contain v0.1b dev string`).not.toMatch(/v0\.1b/i);
      expect(bodyText, `${tabId} must not contain POST-v0.1 dev string`).not.toMatch(/post-v0\.1/i);
    }
    await page.getByTestId('hangar-tab-loadout').click();
    await waitForLayoutFrames(page);

    const checkHangarFit = async (width: number, height: number): Promise<void> => {
      await page.setViewportSize({ width, height });
      await waitForLayoutFrames(page);
      await page.waitForTimeout(100);

      await assertNoDocumentOverflow(page);
      for (const testId of [
        'hangar-screen',
        'launch-sortie',
        'hangar-tab-loadout',
        'hangar-tab-tech_tree',
        'hangar-tab-squadron',
      ]) {
        await expect(page.getByTestId(testId)).toBeVisible();
        await assertInViewport(page, `[data-testid="${testId}"]`, `${testId} @ ${width}x${height}`);
      }
    };

    // 1920x1080 Solo layout fit + capture.
    await checkHangarFit(1920, 1080);
    await page.screenshot({ path: 'test-results/v02-hangar-1920x1080.png' });

    // 1280x720 Solo layout fit.
    await checkHangarFit(1280, 720);

    // Toggle 2P Co-op inside Hangar at 1280x720 -> coop-warning renders & launch-sortie stays in viewport and disabled!
    await page.getByTestId('mode-toggle').click();
    await waitForLayoutFrames(page);
    await expect(page.getByTestId('coop-warning')).toBeVisible();
    await assertInViewport(page, '[data-testid="coop-warning"]', 'coop-warning @ 1280x720');
    await assertInViewport(page, '[data-testid="launch-sortie"]', 'launch-sortie (2P) @ 1280x720');
    await expect(page.getByTestId('launch-sortie')).toBeDisabled();
    await assertNoDocumentOverflow(page);

    // Toggle back to Solo and capture 1280x720 screenshot.
    await page.getByTestId('mode-toggle').click();
    await waitForLayoutFrames(page);
    await expect(page.getByTestId('launch-sortie')).toBeEnabled();
    await page.screenshot({ path: 'test-results/v02-hangar-1280x720.png' });

    expect(errors).toEqual([]);
  });

  test('v0.2-UI3: Redesigned Pause, Retrofit Card Draft & Sortie Report Debrief (+ Deep-Link) at 1280x720', async ({
    page,
    browserName,
  }) => {
    test.skip(browserName !== 'chromium', 'v0.2 visual/layout suite runs on Chromium');

    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(err.message));

    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto('/');
    await page.waitForFunction(() => Boolean(window.__fireSharkerDebug));

    // Launch Solo combat with Spread at 1280x720.
    await page.getByTestId('weapon-wpn_spread').click();
    await page.waitForSelector(COMBAT_CANVAS, { timeout: 10_000 });
    await page.waitForFunction(() => (window.__fireSharkerDebug?.getSnapshot().tick ?? 0) >= 5, undefined, {
      timeout: 5_000,
    });

    // Press Escape -> Solo Pause overlay fits inside 1280x720 viewport with zero clipping or modal scroll.
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('pause-overlay')).toBeVisible({ timeout: 5_000 });
    await waitForLayoutFrames(page);
    await assertNoDocumentOverflow(page);
    await assertNoModalOverflow(page, '[data-testid="pause-overlay"]', 'pause-overlay (solo) @ 1280x720');
    await assertNoModalOverflow(page, '[data-testid="pause-overlay"] .fs-modal-card', 'pause-overlay card (solo) @ 1280x720');
    await assertInViewport(page, '[data-testid="pause-overlay"] .fs-modal-card', 'pause-overlay card @ 1280x720');
    for (const actionId of ['pause-resume', 'pause-restart', 'pause-abort']) {
      await expect(page.getByTestId(actionId)).toBeVisible();
      await assertInViewport(page, `[data-testid="${actionId}"]`, `${actionId} (solo) @ 1280x720`);
    }
    for (const suffix of SETTING_ROW_SUFFIXES) {
      const rowId = `pause-${suffix}`;
      await expect(page.getByTestId(rowId)).toBeVisible();
      await assertInViewport(page, `[data-testid="${rowId}"]`, `${rowId} (solo) @ 1280x720`);
    }
    await assertMinVisibleFontSize(page, 11);
    await page.screenshot({ path: 'test-results/v02-pause-1280x720.png' });

    // Resume cleanly.
    await page.getByTestId('pause-resume').click();
    await expect(page.getByTestId('pause-overlay')).toBeHidden({ timeout: 5_000 });
    const afterResume = await page.evaluate(() => window.__fireSharkerDebug!.getSnapshot().paused);
    expect(afterResume).toBe(false);

    // Trigger a live Hades Sponsor Boon offer by injecting a retrofit_crate pickup directly on P1.
    await page.evaluate(() => {
      const world = window.__fireSharkerDebug!.getWorldState()!;
      world.runSeed = 20260404;
      const p1 = world.players[0];
      const slot = world.pools.pickups.find((pk) => !pk.active)!;
      slot.active = true;
      slot.uid = world.nextUid++;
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
    await expect(page.getByTestId('retrofit-picker')).toHaveAttribute('data-draft-kind', 'boon');
    // Let the 3-card staggered deal-in CSS animation settle before capture.
    await page.waitForTimeout(600);
    await waitForLayoutFrames(page);
    await assertInViewport(page, '[data-testid="retrofit-picker"] .fs-modal-card', 'retrofit-picker card @ 1280x720');
    await assertNoDocumentOverflow(page);

    // Verify human-readable Sponsor Boon copy renders (and NEVER raw content IDs).
    const draftAudit = await page.evaluate(() => {
      const picker = document.querySelector<HTMLElement>('[data-testid="retrofit-picker"]');
      return {
        fullText: picker?.innerText ?? '',
        optionCount: document.querySelectorAll('[data-testid^="retrofit-option-"]').length,
      };
    });
    expect(draftAudit.optionCount).toBe(3);
    expect(draftAudit.fullText).not.toMatch(/\b(?:wpn_|evol_|rf_|mod_|bp_|boon_|ham1_|ham2_|duo_)/i);
    expect(draftAudit.fullText).toMatch(/INFERNO|VOLT|BALLISTICS|SWARM|AEGIS/i);

    await page.screenshot({ path: 'test-results/v02-retrofit-1280x720.png' });

    // Pick option 0 and verify combat resumes cleanly with the drafted Sponsor Boon applied.
    await page.getByTestId('retrofit-option-0').click();
    await expect(page.getByTestId('retrofit-picker')).toBeHidden({ timeout: 5_000 });
    const postDraft = await page.evaluate(() => {
      const snap = window.__fireSharkerDebug!.getSnapshot();
      return { phase: snap.phase, boons: snap.pilots[0].boons };
    });
    expect(postDraft.phase).toBe('Playing');
    expect(postDraft.boons.length).toBeGreaterThanOrEqual(1);

    // Settle Sector 1 with Full Dismantle -> verify Debrief Sortie Report fits 1280x720 + shows craft funnel CTA.
    await page.evaluate(async () => {
      await window.__fireSharkerDebug!.forceSettleSector1ForTest({ fullDismantle: true });
    });
    await expect(page.getByTestId('debrief-overlay')).toBeVisible({ timeout: 10_000 });
    await expect(page.getByTestId('debrief-outcome')).toHaveAttribute('data-outcome', 'victory');
    // Skip stat count-up by clicking the outcome banner so final Salvage / XP totals render in the screenshot.
    await page.getByTestId('debrief-outcome').click();
    await waitForLayoutFrames(page);
    await assertInViewport(page, '[data-testid="debrief-overlay"] .fs-modal-card', 'debrief-overlay card @ 1280x720');
    await assertNoDocumentOverflow(page);

    await expect(page.getByTestId('debrief-funnel')).toBeVisible();
    await expect(page.getByTestId('debrief-craft')).toBeVisible();
    await expect(page.getByTestId('debrief-hangar')).toBeVisible();
    await assertInViewport(page, '[data-testid="debrief-craft"]', 'debrief-craft CTA @ 1280x720');
    await assertInViewport(page, '[data-testid="debrief-hangar"]', 'debrief-hangar CTA @ 1280x720');

    await page.screenshot({ path: 'test-results/v02-debrief-1280x720.png' });

    // Deep-link from Debrief craft funnel directly into Hangar.
    await page.getByTestId('debrief-craft').click();
    await expect(page.getByTestId('hangar-screen')).toBeVisible({ timeout: 5_000 });

    // Co-op Pause (including CoopInputWarning when 2P pad is missing) must also fit 1280x720 with zero scroll.
    await page.evaluate(() => {
      window.__fireSharkerDebug!.startDirectCombat({
        mode: 'coop',
        weapon: 'wpn_spread',
        startWeaponLevel: 1,
        seed: 20260405,
      });
    });
    await page.waitForSelector(COMBAT_CANVAS, { timeout: 10_000 });
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('pause-overlay')).toBeVisible({ timeout: 5_000 });
    await waitForLayoutFrames(page);
    await expect(page.getByTestId('coop-warning')).toBeVisible();
    await assertNoDocumentOverflow(page);
    await assertNoModalOverflow(page, '[data-testid="pause-overlay"]', 'pause-overlay (coop) @ 1280x720');
    await assertNoModalOverflow(page, '[data-testid="pause-overlay"] .fs-modal-card', 'pause-overlay card (coop) @ 1280x720');
    await assertInViewport(page, '[data-testid="pause-overlay"] .fs-modal-card', 'pause-overlay card (coop) @ 1280x720');
    await assertInViewport(page, '[data-testid="coop-warning"]', 'coop-warning (pause) @ 1280x720');
    for (const actionId of ['pause-resume', 'pause-restart', 'pause-abort']) {
      await expect(page.getByTestId(actionId)).toBeVisible();
      await assertInViewport(page, `[data-testid="${actionId}"]`, `${actionId} (coop) @ 1280x720`);
    }
    for (const suffix of SETTING_ROW_SUFFIXES) {
      const rowId = `pause-${suffix}`;
      await expect(page.getByTestId(rowId)).toBeVisible();
      await assertInViewport(page, `[data-testid="${rowId}"]`, `${rowId} (coop) @ 1280x720`);
    }
    await assertMinVisibleFontSize(page, 11);

    expect(errors).toEqual([]);
  });

  test('v0.2-COMBAT: v0.4 live feel — 2 P icons Lv 1->2 + 2P Lv 6 Shark Fire & Emerald Beam peak-boss coverage <= 35%', async ({
    page,
    browserName,
  }) => {
    test.skip(browserName !== 'chromium', 'v0.2 live combat visual verification runs on Chromium');

    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(err.message));

    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/');
    await page.waitForFunction(() => Boolean(window.__fireSharkerDebug));

    // 1. Solo Lv 1 Spread -> inject 1st 'power' pickup -> Lv 1 -> Lv 2 level-up + HUD delta!
    // (v0.5 P_ICONS_FOR_NEXT_TIER = [1, 2, 3, 4, 5]), then next P gives Lv 2 pProgress=1 (+5% proportional overdrive)!
    await page.evaluate(() => {
      window.__fireSharkerDebug!.startDirectCombat({
        mode: 'solo',
        weapon: 'wpn_spread',
        startWeaponLevel: 1,
        seed: 20260410,
      });
    });
    await page.waitForSelector(COMBAT_CANVAS, { timeout: 10_000 });
    await page.waitForFunction(
      () => {
        const snap = window.__fireSharkerDebug?.getSnapshot();
        return snap !== undefined && snap.tick >= 6 && snap.pilots[0].weaponLevel === 1;
      },
      undefined,
      { timeout: 5_000 },
    );

    const injectPowerPickup = async (): Promise<void> => {
      await page.evaluate(() => {
        const world = window.__fireSharkerDebug!.getWorldState()!;
        const p1 = world.players[0];
        const slot = world.pools.pickups.find((pk) => !pk.active)!;
        slot.active = true;
        slot.uid = world.nextUid++;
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

    // Hold fire and verify Lv 1 requires 1 P; inject 1st 'power' pickup -> Lv 1 -> Lv 2!
    await page.keyboard.down('KeyZ');
    await expect(page.getByTestId('hud-p-progress-p1')).toHaveAttribute('data-need', '1');
    await injectPowerPickup();
    await page.waitForFunction(
      () => window.__fireSharkerDebug?.getSnapshot().pilots[0].weaponLevel === 2,
      undefined,
      { timeout: 5_000 },
    );
    await expect(page.getByTestId('hud-levelup-p1')).toBeVisible({ timeout: 5_000 });
    const levelUpDelta = await page.getByTestId('hud-levelup-p1').innerText();
    expect(levelUpDelta).toMatch(/LV\s*1\s*[→>-]+\s*(?:LV\s*)?2/i);

    // Inject 2nd 'power' pickup at Lv 2 -> stays Lv 2 with pProgress === 1/2 (+5% overdrive)
    await injectPowerPickup();
    await page.waitForFunction(
      () => {
        const p1 = window.__fireSharkerDebug?.getSnapshot().pilots[0];
        return p1 !== undefined && p1.weaponLevel === 2 && p1.pProgress === 1;
      },
      undefined,
      { timeout: 5_000 },
    );
    await expect(page.getByTestId('hud-p-progress-p1')).toHaveAttribute('data-need', '2');

    // Wait ~240ms so the HUD level-up badge reaches full opacity while the L5 callout & 5-way Lv 2 chevrons are live.
    await page.waitForTimeout(240);
    await waitForLayoutFrames(page);
    await page.screenshot({ path: 'test-results/v02-combat-levelup.png' });
    await page.keyboard.up('KeyZ');

    // Helper for 2P Lv 6 peak-boss verification with F3 coverage meter active.
    const verify2pPeakBossWeapon = async (opts: {
      readonly weapon: 'wpn_flame' | 'wpn_beam';
      readonly seed: number;
      readonly screenshotPath: string;
    }): Promise<void> => {
      await page.evaluate(
        ({ weapon, seed }) => {
          const dbg = window.__fireSharkerDebug!;
          dbg.startDirectCombat({
            mode: 'coop',
            weapon,
            startWeaponLevel: 6,
            seed,
          });
          const world = dbg.getWorldState()!;
          world.timeline.segmentIndex = 7;
          world.timeline.segmentTick = 0;
          world.timeline.segmentKind = 'boss';
          world.timeline.isBossSegment = true;
        },
        opts,
      );
      await page.waitForSelector(COMBAT_CANVAS, { timeout: 10_000 });

      const f3Active = await page.evaluate(() => window.__fireSharkerDebug!.getSnapshot().showF3Overlay);
      if (!f3Active) {
        await page.keyboard.press('F3');
      }

      await page.waitForFunction(
        (weaponId) => {
          const dbg = window.__fireSharkerDebug;
          const w = dbg?.getWorldState();
          if (!dbg || !w || !w.boss.active || w.boss.entryRemainingTicks > 0) return false;
          const liveBullets = w.pools.enemyBullets.filter((b) => b.active).length;
          const liveShots = w.pools.playerShots.filter((s) => s.active && s.weaponId === weaponId).length;
          const cov = dbg.getCoverageStats();
          return liveBullets >= 5 && liveShots >= 4 && cov.coveredPx > 0;
        },
        opts.weapon,
        { timeout: 15_000 },
      );

      const metrics = await page.evaluate(() => {
        const dbg = window.__fireSharkerDebug!;
        const snap = dbg.getSnapshot();
        const cov = dbg.getCoverageStats();
        const w = dbg.getWorldState()!;
        return {
          mode: snap.mode,
          showF3: snap.showF3Overlay,
          bossActive: snap.boss.active,
          p1Weapon: snap.pilots[0].activeWeaponId,
          p2Weapon: snap.pilots[1].activeWeaponId,
          p1Lv: snap.pilots[0].weaponLevel,
          p2Lv: snap.pilots[1].weaponLevel,
          liveBullets: w.pools.enemyBullets.filter((b) => b.active).length,
          coveredPx: cov.coveredPx,
          coverageRatio: cov.coverageRatio,
        };
      });

      expect(metrics.mode).toBe('coop');
      expect(metrics.showF3).toBe(true);
      expect(metrics.bossActive).toBe(true);
      expect(metrics.p1Weapon).toBe(opts.weapon);
      expect(metrics.p2Weapon).toBe(opts.weapon);
      expect(metrics.p1Lv).toBe(6);
      expect(metrics.p2Lv).toBe(6);
      expect(metrics.liveBullets).toBeGreaterThanOrEqual(5);
      expect(metrics.coveredPx).toBeGreaterThan(0);
      expect(metrics.coveredPx).toBeLessThanOrEqual(MAX_VFX_COVERAGE_PX);
      expect(metrics.coverageRatio).toBeLessThanOrEqual(0.35);

      await page.screenshot({ path: opts.screenshotPath });
    };

    // 2. 2P Lv 6 Shark Fire (250 px roaring multi-plume) peak-boss verification.
    await verify2pPeakBossWeapon({
      weapon: 'wpn_flame',
      seed: 20260411,
      screenshotPath: 'test-results/v02-combat-flame-lv6.png',
    });

    // 3. 2P Lv 6 Emerald Prism Beam (continuous full-screen 7-lane laser columns <= 38 px/pilot) peak-boss verification.
    await verify2pPeakBossWeapon({
      weapon: 'wpn_beam',
      seed: 20260412,
      screenshotPath: 'test-results/v02-combat-beam-lv6.png',
    });

    expect(errors).toEqual([]);
  });
});
