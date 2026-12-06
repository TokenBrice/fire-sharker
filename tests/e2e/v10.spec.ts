import { test, expect, type Page } from '@playwright/test';
import type { SectorId } from '../../src/content/types';
import { decodeReplayJson } from '../../src/sim/replay';
import { GOLDEN_SECTOR_HASHES, generateSectorGoldenReplayJson } from '../sim/bots/campaignBots';

const COMBAT_CANVAS = '[data-testid="playfield-mount"] canvas';
const MAX_ATLAS_VRAM_BYTES = 10 * 1024 * 1024;
const MAX_TOTAL_VRAM_BYTES = 22 * 1024 * 1024;
const BOSS_STRIP_MAX_HEIGHT_PX = 54;
const FX_SCALE = 256;

const ALL_SECTORS: readonly SectorId[] = [
  'sec_1_emerald_foothills',
  'sec_2_azure_armada',
  'sec_3_foundry_rail',
  'sec_4_scorched_dune',
  'sec_5_frostbound_perimeter',
  'sec_6_sky_citadel',
];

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
    if (msg.type() === 'error') {
      consoleErrors.push(msg.text());
    }
  });
  page.on('requestfailed', (req) => {
    failedRequests.push(`${req.method()} ${req.url()} (${req.failure()?.errorText ?? 'failed'})`);
  });
  page.on('response', (res) => {
    if (res.status() >= 400) {
      httpErrors.push(`${res.status()} ${res.url()}`);
    }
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
  expect(
    dims!.scrollHeight,
    `${label} vertical scroll (${dims!.scrollHeight} > ${dims!.clientHeight})`,
  ).toBeLessThanOrEqual(dims!.clientHeight + 1);
  expect(
    dims!.scrollWidth,
    `${label} horizontal scroll (${dims!.scrollWidth} > ${dims!.clientWidth})`,
  ).toBeLessThanOrEqual(dims!.clientWidth + 1);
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

interface CanvasPixelAudit {
  readonly width: number;
  readonly height: number;
  readonly distinctColors: number;
  readonly brightPixels: number;
}

async function auditWebglCanvas(page: Page, label: string): Promise<CanvasPixelAudit> {
  const pngBuffer = await page.locator(COMBAT_CANVAS).screenshot();
  const base64 = pngBuffer.toString('base64');
  const audit = await page.evaluate(async (b64): Promise<CanvasPixelAudit> => {
    const img = new Image();
    img.src = `data:image/png;base64,${b64}`;
    await img.decode();
    const canvas = document.createElement('canvas');
    canvas.width = img.naturalWidth;
    canvas.height = img.naturalHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return { width: img.naturalWidth, height: img.naturalHeight, distinctColors: 0, brightPixels: 0 };
    ctx.drawImage(img, 0, 0);
    const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const colors = new Set<number>();
    let brightPixels = 0;
    for (let y = 0; y < canvas.height; y += 2) {
      for (let x = 0; x < canvas.width; x += 2) {
        const idx = (y * canvas.width + x) * 4;
        const r = data[idx] ?? 0;
        const g = data[idx + 1] ?? 0;
        const b = data[idx + 2] ?? 0;
        const a = data[idx + 3] ?? 0;
        if (a === 0) continue;
        colors.add((r << 16) | (g << 8) | b);
        if (r >= 48 || g >= 48 || b >= 48) brightPixels += 1;
      }
    }
    return {
      width: canvas.width,
      height: canvas.height,
      distinctColors: colors.size,
      brightPixels,
    };
  }, base64);

  expect(audit.width, `${label} canvas width`).toBeGreaterThan(0);
  expect(audit.height, `${label} canvas height`).toBeGreaterThan(0);
  expect(audit.distinctColors, `${label} distinct RGB colors`).toBeGreaterThanOrEqual(8);
  expect(audit.brightPixels, `${label} bright foreground pixels`).toBeGreaterThan(50);
  return audit;
}

test.describe('v1.0 Full Campaign, 6-Biome WebGL2, 6-Tab Hangar, Drop-In & Boss Practice E2E Suite', () => {
  test('v10-G1: Cross-engine 6-sector bit-identical determinism (Node vs Chromium & Firefox)', async ({ page }) => {
    const collectors = attachStrictCollectors(page);

    const sectorReplays = ALL_SECTORS.map((sectorId) => {
      const json = generateSectorGoldenReplayJson(sectorId, { ticks: 1_000 });
      const decoded = decodeReplayJson(json);
      return { sectorId, json, decoded };
    });

    await page.goto('/');
    await page.waitForFunction(() => Boolean(window.__fireSharkerDebug));

    for (const { sectorId, json, decoded } of sectorReplays) {
      const frozenHash = GOLDEN_SECTOR_HASHES[sectorId];
      expect(decoded.finalStateHash, `${sectorId} Node hash matches frozen v1.0 golden`).toBe(frozenHash);

      const report = await page.evaluate((payload) => {
        return window.__fireSharkerDebug!.runReplayJson(payload);
      }, json);

      expect(report.ok, `${sectorId} replay must verify cleanly (${report.reason ?? 'ok'})`).toBe(true);
      expect(report.mismatchTick, `${sectorId} mismatchTick`).toBe(-1);
      expect(report.expectedHash, `${sectorId} expectedHash`).toBe(frozenHash);
      expect(report.actualHash, `${sectorId} actualHash`).toBe(frozenHash);
      expect(report.finalStateHash, `${sectorId} finalStateHash`).toBe(frozenHash);
      expect(report.tick, `${sectorId} tick count`).toBeGreaterThanOrEqual(900);
    }

    collectors.assertClean();
  });

  test('v10-G3: Title SORTIE TYPE, Threat 3 launch & 6-Tab Hangar (Mastery, Squadron 4 Sub-Pills, Liveries, Contracts)', async ({
    page,
    browserName,
  }) => {
    test.skip(browserName !== 'chromium', 'Title & Hangar layout/interaction gates run on Chromium');
    test.setTimeout(120_000);
    const collectors = attachStrictCollectors(page);

    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto('/');
    await page.waitForFunction(() => Boolean(window.__fireSharkerDebug));

    // Seed a richly unlocked save (Rank 6, Tech Tier 3, Threat Ranks, Act II/III Ciphers, Bosses, Salvage, Mastery XP).
    await page.evaluate(async () => {
      await window.__fireSharkerDebug!.seedSaveForTest({
        squadronXp: 3_500,
        squadronRank: 6,
        techTier: 3,
        salvage: 5_000,
        blueprintFragments: 12,
        secondaryHardpointUnlocked: true,
        threatRankUnlocked: true,
        unlockedActCiphers: 2,
        unlockedAirframes: ['chassis_balanced', 'chassis_interceptor', 'chassis_gunship', 'chassis_phantom'],
        unlockedBossPractice: [
          'boss_s1_colossus',
          'boss_s2_dreadnought',
          'boss_s3_rail_fortress',
          'boss_s4_twin_leviathan',
          'boss_s5_cryo_carrier',
          'boss_s6_otakebi',
        ],
        reachedBossIds: [
          'boss_s1_colossus',
          'boss_s2_dreadnought',
          'boss_s3_rail_fortress',
          'boss_s4_twin_leviathan',
          'boss_s5_cryo_carrier',
          'boss_s6_otakebi',
        ],
        clearedBossIds: [
          'boss_s1_colossus',
          'boss_s2_dreadnought',
          'boss_s3_rail_fortress',
          'boss_s4_twin_leviathan',
          'boss_s5_cryo_carrier',
          'boss_s6_otakebi',
        ],
        weaponMastery: {
          wpn_spread: { xp: 1_500, unlockedNodeIds: [] },
          wpn_flame: { xp: 1_500, unlockedNodeIds: [] },
          wpn_beam: { xp: 1_500, unlockedNodeIds: [] },
          wpn_seeker: { xp: 0, unlockedNodeIds: [] },
          wpn_rail: { xp: 0, unlockedNodeIds: [] },
        },
      });
    });
    await expect(page.getByTestId('title-screen')).toBeVisible();
    await waitForLayoutFrames(page, 2);

    // ── 1. Title screen SORTIE TYPE cycling at 1280x720 ──
    // Campaign + Threat 0..5 picker
    await expect(page.getByTestId('sortie-sub-campaign')).toBeVisible();
    for (let r = 0; r <= 5; r++) {
      await expect(page.getByTestId(`threat-rank-${r}`)).toBeVisible();
    }
    await page.getByTestId('threat-rank-3').click();
    await expect(page.getByTestId('threat-rank-info')).toContainText(/THREAT 3|T3/i);
    await assertNoDocumentOverflow(page);
    await assertMinVisibleFontSize(page, 11);

    // Drop-In (Act II / III)
    await page.getByTestId('sortie-type-drop_in').click();
    await expect(page.getByTestId('sortie-sub-drop_in')).toBeVisible();
    await expect(page.getByTestId('dropin-act-2')).toBeVisible();
    await expect(page.getByTestId('dropin-act-3')).toBeVisible();
    await assertNoDocumentOverflow(page);
    await assertMinVisibleFontSize(page, 11);

    // Boss Practice (Boss · Phase · Lv) + screenshot
    await page.getByTestId('sortie-type-boss_practice').click();
    await expect(page.getByTestId('sortie-sub-boss_practice')).toBeVisible();
    await expect(page.getByTestId('practice-boss-boss_s6_otakebi')).toBeVisible();
    await expect(page.getByTestId('practice-phase-2')).toBeEnabled();
    await expect(page.getByTestId('practice-lv-4')).toBeEnabled();
    await waitForLayoutFrames(page, 2);
    await assertNoDocumentOverflow(page);
    await assertMinVisibleFontSize(page, 11);
    await page.screenshot({ path: 'test-results/v10-title-sortie-types.png' });

    // Check 1920x1080 Title fit with Threat Rank 3 selected too.
    await page.setViewportSize({ width: 1920, height: 1080 });
    await page.getByTestId('sortie-type-campaign').click();
    await page.getByTestId('threat-rank-3').click();
    await waitForLayoutFrames(page, 2);
    await assertNoDocumentOverflow(page);
    await assertMinVisibleFontSize(page, 11);

    // ── 2. Threat Rank 3 Launch ──
    await page.setViewportSize({ width: 1280, height: 720 });
    await waitForLayoutFrames(page, 2);
    await page.getByTestId('weapon-wpn_spread').click();
    await page.waitForSelector(COMBAT_CANVAS, { timeout: 10_000 });
    await page.waitForFunction(
      () => {
        const w = window.__fireSharkerDebug?.getWorldState();
        return Boolean(w && w.rules.threatRank === 3 && w.tick >= 20);
      },
      undefined,
      { timeout: 10_000 },
    );
    await expect(page.getByTestId('hud-mode-badge')).toBeVisible();
    await expect(page.getByTestId('hud-mode-badge')).toHaveText('THREAT 3');

    // Pause -> Abort to Hangar so we enter the 6-Tab Hangar cleanly.
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('pause-overlay')).toBeVisible({ timeout: 5_000 });
    await page.getByTestId('pause-abort').click();
    await expect(page.getByTestId('pause-confirm')).toBeVisible({ timeout: 5_000 });
    await page.getByTestId('pause-confirm-yes').click();
    await expect(page.getByTestId('hangar-screen')).toBeVisible({ timeout: 10_000 });

    // ── 3. 6-Tab Hangar Single-Row Fit at 1920x1080 & 1280x720 ──
    const hangarTabIds = [
      'hangar-tab-loadout',
      'hangar-tab-evolutions',
      'hangar-tab-modules',
      'hangar-tab-blueprints',
      'hangar-tab-mastery',
      'hangar-tab-squadron',
    ] as const;

    const assertSixTabsOneRow = async (width: number, height: number): Promise<void> => {
      await page.setViewportSize({ width, height });
      await waitForLayoutFrames(page, 2);
      await assertNoDocumentOverflow(page);
      await assertMinVisibleFontSize(page, 11);
      const tops = await page.evaluate((ids) => {
        return ids.map((id) => {
          const el = document.querySelector<HTMLElement>(`[data-testid="${id}"]`);
          const r = el?.getBoundingClientRect();
          return r ? { id, top: r.top, bottom: r.bottom, width: r.width, right: r.right } : null;
        });
      }, hangarTabIds);
      for (const box of tops) {
        expect(box, `tab missing at ${width}x${height}`).not.toBeNull();
        expect(box!.width, `${box!.id} width @ ${width}x${height}`).toBeGreaterThan(20);
        expect(box!.right, `${box!.id} right <= ${width}`).toBeLessThanOrEqual(width + 0.5);
      }
      const firstTop = tops[0]!.top;
      for (const box of tops) {
        expect(Math.abs(box!.top - firstTop), `${box!.id} wrapped to a 2nd row @ ${width}x${height}`).toBeLessThanOrEqual(
          2,
        );
      }
    };

    await assertSixTabsOneRow(1920, 1080);
    await assertSixTabsOneRow(1280, 720);

    // ── 4. MASTERY tab: unlock Node 1, verify Salvage deducted & unlocked ──
    await page.getByTestId('hangar-tab-mastery').click();
    await expect(page.getByTestId('panel-mastery')).toBeVisible();
    await waitForLayoutFrames(page, 2);
    const salvageBeforeMastery = await page.evaluate(() => window.__fireSharkerDebug!.getSnapshot().save.salvage);
    await page.getByTestId('unlock-mastery-wpn_spread-0').click();
    await expect(page.getByTestId('mastery-wpn_spread-0')).toHaveAttribute('data-state', 'unlocked', {
      timeout: 5_000,
    });
    const salvageAfterMastery = await page.evaluate(() => window.__fireSharkerDebug!.getSnapshot().save.salvage);
    expect(salvageAfterMastery).toBe(salvageBeforeMastery - 40);
    await assertNoDocumentOverflow(page);
    await page.screenshot({ path: 'test-results/v10-hangar-6tab-mastery.png' });

    // ── 5. SQUADRON tab: keyboard ArrowDown (tabs -> subtabs -> arsenal) & all 4 sub-pills ──
    const squadronTab = page.getByTestId('hangar-tab-squadron');
    await squadronTab.click();
    await expect(page.getByTestId('panel-squadron')).toBeVisible();
    await expect(page.getByTestId('squadron-pane-rank')).toBeVisible();
    await waitForLayoutFrames(page, 1);

    // Verify ArrowDown: tabs -> subtabs -> arsenal (spatial focus enters the nearest subtab pill)
    await expect(squadronTab).toHaveAttribute('data-focused', 'true');
    await expect(squadronTab).toHaveAttribute('data-nav-zone', 'tabs');
    await page.keyboard.press('ArrowDown');
    const focusedSubtab = page.locator('[data-focused="true"]');
    await expect(focusedSubtab).toHaveAttribute('data-nav-zone', 'subtabs');
    await expect(focusedSubtab).toHaveAttribute('data-testid', /^squadron-subtab-/);

    await page.keyboard.press('ArrowDown');
    const focusedRankRow = page.locator('[data-focused="true"]');
    await expect(focusedRankRow).toHaveAttribute('data-nav-zone', 'arsenal');
    await expect(focusedRankRow).toHaveAttribute('data-testid', /^squadron-rank-/);

    // Return to subtabs via ArrowUp (stepping past any higher rank rows in arsenal), then navigate to PRESETS with keyboard & activate
    for (let up = 0; up < 6; up++) {
      await page.keyboard.press('ArrowUp');
      const zone = await page.locator('[data-focused="true"]').getAttribute('data-nav-zone');
      if (zone === 'subtabs') break;
    }
    await expect(page.locator('[data-focused="true"]')).toHaveAttribute('data-nav-zone', 'subtabs');
    for (let step = 0; step < 4; step++) {
      const testId = await page.locator('[data-focused="true"]').getAttribute('data-testid');
      if (testId === 'squadron-subtab-presets') break;
      await page.keyboard.press(testId === 'squadron-subtab-rank' ? 'ArrowRight' : 'ArrowLeft');
    }
    await expect(page.getByTestId('squadron-subtab-presets')).toHaveAttribute('data-focused', 'true');
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('squadron-pane-presets')).toBeVisible();

    // PRESETS: save & apply preset slot 0
    await expect(page.getByTestId('preset-slot-0')).toHaveAttribute('data-state', 'empty');
    await page.getByTestId('preset-save-0').click();
    await expect(page.getByTestId('preset-slot-0')).toHaveAttribute('data-state', 'saved', { timeout: 5_000 });
    await page.getByTestId('preset-apply-0').click();
    await expect(page.getByTestId('preset-slot-0')).toHaveAttribute('data-state', 'saved');

    // LIVERIES: buy & equip livery_ochre (gold) on P1 -> toggle 2P CO-OP -> verify contrast notice!
    await page.getByTestId('squadron-subtab-liveries').click();
    await expect(page.getByTestId('squadron-pane-liveries')).toBeVisible();
    const salvageBeforeLivery = await page.evaluate(() => window.__fireSharkerDebug!.getSnapshot().save.salvage);
    await page.getByTestId('livery-buy-livery_ochre').click();
    await expect(page.getByTestId('livery-livery_ochre')).toHaveAttribute('data-owned', 'true', { timeout: 5_000 });
    const salvageAfterLivery = await page.evaluate(() => window.__fireSharkerDebug!.getSnapshot().save.salvage);
    expect(salvageAfterLivery).toBe(salvageBeforeLivery - 500);

    await page.getByTestId('livery-equip-livery_ochre').click();
    await page.waitForFunction(
      () => window.__fireSharkerDebug?.getSnapshot().save.equippedLiveries[0] === 'livery_ochre',
      undefined,
      { timeout: 5_000 },
    );

    // P1 now has livery_ochre (gold) & P2 has default livery_amber (gold) -> 2P auto-contrast notice!
    await page.getByTestId('mode-toggle').click();
    await expect(page.getByTestId('livery-contrast-notice')).toBeVisible({ timeout: 5_000 });
    await expect(page.getByTestId('livery-contrast-notice')).toContainText(/GOLD/i);
    await page.evaluate(() => {
      const panel = document.getElementById('hangar-panel');
      if (panel) panel.scrollTop = 0;
    });
    await waitForLayoutFrames(page, 2);
    await assertNoDocumentOverflow(page);
    await page.screenshot({ path: 'test-results/v10-hangar-squadron-liveries.png' });

    // Switch back to 1P SOLO before testing Contracts.
    await page.getByTestId('mode-toggle').click();
    await expect(page.getByTestId('livery-contrast-notice')).toBeHidden();

    // CONTRACTS: keyboard ArrowDown into arsenal, arm contract, verify NON-REFUNDABLE & stable cursor index!
    await page.getByTestId('squadron-subtab-contracts').click();
    await expect(page.getByTestId('squadron-pane-contracts')).toBeVisible();
    await expect(page.getByTestId('contracts-header-hint')).toContainText(/NON-REFUNDABLE/i);

    await page.keyboard.press('ArrowDown');
    const focusedContractBtn = page.locator('[data-focused="true"]');
    await expect(focusedContractBtn).toHaveAttribute('data-nav-zone', 'arsenal');
    const contractBtnTestId = await focusedContractBtn.getAttribute('data-testid');
    expect(contractBtnTestId).toMatch(/^contract-arm-contract_/);
    const armedContractId = contractBtnTestId!.replace(/^contract-arm-/, '');
    const navIndexBeforeArm = await focusedContractBtn.getAttribute('data-nav-index');
    expect(navIndexBeforeArm).not.toBeNull();

    const salvageBeforeContract = await page.evaluate(() => window.__fireSharkerDebug!.getSnapshot().save.salvage);
    await page.keyboard.press('Enter');

    await expect(page.getByTestId(`contract-${armedContractId}`)).toHaveAttribute('data-state', 'armed', {
      timeout: 5_000,
    });
    await expect(page.getByTestId('contract-armed-badge')).toBeVisible();
    await expect(page.getByTestId('contracts-header-hint')).toContainText(/NON-REFUNDABLE/i);
    // Cursor must stay stably on the same nav index & button after arming!
    const armedBtn = page.getByTestId(contractBtnTestId!);
    await expect(armedBtn).toHaveAttribute('data-nav-index', navIndexBeforeArm!);
    await expect(armedBtn).toHaveAttribute('data-focused', 'true');

    const salvageAfterContract = await page.evaluate(() => window.__fireSharkerDebug!.getSnapshot().save.salvage);
    expect(salvageAfterContract).toBeLessThan(salvageBeforeContract);

    await waitForLayoutFrames(page, 2);
    await assertNoDocumentOverflow(page);
    await page.screenshot({ path: 'test-results/v10-hangar-squadron-contracts.png' });

    collectors.assertClean();
  });

  test('v10-G4: Forward Airbase Drop-In Act III DRAFT 1/4..4/4 chain & Lv 3 MAX cap', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'Drop-In draft & HUD verification runs on Chromium');
    const collectors = attachStrictCollectors(page);

    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto('/');
    await page.waitForFunction(() => Boolean(window.__fireSharkerDebug));

    await page.evaluate(async () => {
      await window.__fireSharkerDebug!.seedSaveForTest({
        squadronXp: 1_200,
        squadronRank: 4,
        unlockedActCiphers: 2,
      });
    });

    // Launch DROP-IN Act III (Sector 5) from Title UI.
    await page.getByTestId('sortie-type-drop_in').click();
    await expect(page.getByTestId('sortie-sub-drop_in')).toBeVisible();
    await page.getByTestId('dropin-act-3').click();
    await page.getByTestId('weapon-wpn_spread').click();

    // Verify retrofit-picker opens immediately at tick 0 with DRAFT 1/4 and CRATE 1.
    await expect(page.getByTestId('retrofit-picker')).toBeVisible({ timeout: 10_000 });
    await expect(page.getByTestId('retrofit-draft-progress')).toHaveText('DRAFT 1/4');
    await expect(page.getByTestId('retrofit-crate')).toContainText('CRATE 1');

    const tickAtDraft1 = await page.evaluate(() => window.__fireSharkerDebug!.getSnapshot().tick);
    expect(tickAtDraft1).toBe(0);

    // Wait for deal-in CSS animation, assert fit, and capture screenshot.
    await page.waitForTimeout(600);
    await waitForLayoutFrames(page, 2);
    await assertNoDocumentOverflow(page);
    await assertNoModalOverflow(page, '[data-testid="retrofit-picker"] .fs-modal-card', 'drop-in retrofit card');
    await page.screenshot({ path: 'test-results/v10-dropin-draft.png' });

    // Complete all 4 chained drafts: DRAFT 1/4 -> 2/4 -> 3/4 -> 4/4.
    for (let step = 1; step <= 4; step++) {
      await expect(page.getByTestId('retrofit-draft-progress')).toHaveText(`DRAFT ${step}/4`, { timeout: 5_000 });
      await expect(page.getByTestId('retrofit-crate')).toContainText(`CRATE ${step}`);
      await page.getByTestId('retrofit-option-0').click();
    }

    await expect(page.getByTestId('retrofit-picker')).toBeHidden({ timeout: 5_000 });
    await page.waitForSelector(COMBAT_CANVAS, { timeout: 10_000 });
    await page.waitForFunction(
      () => {
        const snap = window.__fireSharkerDebug?.getSnapshot();
        return Boolean(snap && snap.phase === 'Playing' && snap.tick >= 10);
      },
      undefined,
      { timeout: 10_000 },
    );

    const liveState = await page.evaluate(() => {
      const snap = window.__fireSharkerDebug!.getSnapshot();
      return {
        phase: snap.phase,
        sectorId: snap.sectorId,
        weaponLevel: snap.pilots[0].weaponLevel,
        maxWeaponLevel: snap.pilots[0].maxWeaponLevel,
        retrofitsCount: snap.pilots[0].retrofits.length,
      };
    });

    expect(liveState.phase).toBe('Playing');
    expect(liveState.sectorId).toBe('sec_5_frostbound_perimeter');
    expect(liveState.weaponLevel).toBe(3);
    expect(liveState.maxWeaponLevel).toBe(3);
    expect(liveState.retrofitsCount).toBe(4);

    // Verify HUD shows MAX (at Lv 3 cap), hides next-level P-pips, and shows DROP-IN mode badge!
    await expect(page.locator('[data-testid="hud-loadout-p1"] .fs-weapon-lv')).toHaveText('MAX');
    await expect(page.locator('[data-testid="hud-loadout-p1"] .fs-weapon-lv')).toHaveClass(/\bis-max\b/);
    await expect(page.getByTestId('hud-p-progress-p1')).toHaveCount(0);
    await expect(page.getByTestId('hud-mode-badge')).toBeVisible();
    await expect(page.getByTestId('hud-mode-badge')).toContainText(/DROP-IN/i);

    collectors.assertClean();
  });

  test('v10-G5: Boss Practice Phase 2 zero-save-diff & banked Campaign checkpoint preservation', async ({
    page,
    browserName,
  }) => {
    test.skip(browserName !== 'chromium', 'Boss Practice persistence & debrief verification runs on Chromium');
    test.setTimeout(90_000);
    const collectors = attachStrictCollectors(page);

    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto('/');
    await page.waitForFunction(() => Boolean(window.__fireSharkerDebug));

    // Seed save with a banked Campaign checkpoint AND unlocked S1 Colossus + S6 Otakebi.
    await page.evaluate(async () => {
      await window.__fireSharkerDebug!.seedSaveForTest(
        {
          squadronXp: 1_200,
          squadronRank: 4,
          techTier: 3,
          salvage: 1_234,
          blueprintFragments: 2,
          unlockedBossPractice: ['boss_s1_colossus', 'boss_s6_otakebi'],
          reachedBossIds: ['boss_s1_colossus', 'boss_s6_otakebi'],
          clearedBossIds: ['boss_s1_colossus'],
        },
        { seedCheckpointSectorId: 'sec_2_azure_armada' },
      );
    });

    // Reload so Title boots straight from durable IndexedDB with banked Campaign checkpoint visible.
    await page.reload();
    await page.waitForFunction(() => Boolean(window.__fireSharkerDebug));
    await expect(page.getByTestId('title-screen')).toBeVisible();
    await expect(page.getByTestId('resume-checkpoint')).toBeVisible();

    const beforeSaveJson = await page.evaluate(async () => {
      const save = await window.__fireSharkerDebug!.getPersistedSaveForTest();
      return JSON.stringify(save);
    });
    expect(beforeSaveJson).toContain('"salvage":1234');

    // Launch BOSS PRACTICE (S6 Otakebi, Phase 2, Lv 3) from Title UI.
    // Picking Act III Otakebi also proves NO Act Salvage multiplier badge renders in Boss Practice!
    await page.getByTestId('sortie-type-boss_practice').click();
    await expect(page.getByTestId('sortie-sub-boss_practice')).toBeVisible();
    await page.getByTestId('practice-boss-boss_s6_otakebi').click();
    await page.getByTestId('practice-phase-2').click();
    await page.getByTestId('practice-lv-3').click();
    await page.getByTestId('weapon-wpn_spread').click();

    await page.waitForSelector(COMBAT_CANVAS, { timeout: 10_000 });
    await page.waitForFunction(
      () => {
        const w = window.__fireSharkerDebug?.getWorldState();
        return Boolean(w && w.boss.active && w.boss.entryRemainingTicks === 0);
      },
      undefined,
      { timeout: 15_000 },
    );

    const practiceStart = await page.evaluate(() => {
      const w = window.__fireSharkerDebug!.getWorldState()!;
      return {
        bossId: w.boss.bossId,
        phaseIndex: w.boss.phaseIndex,
        weaponLevel: w.players[0].weaponLevel,
        rewardsEnabled: w.rules.rewardsEnabled,
      };
    });
    expect(practiceStart.bossId).toBe('boss_s6_otakebi');
    expect(practiceStart.phaseIndex).toBe(1);
    expect(practiceStart.weaponLevel).toBe(3);
    expect(practiceStart.rewardsEnabled).toBe(false);

    // Verify Boss Strip shows PH 2, HUD badge shows PRACTICE, and NO Act Salvage multiplier badge!
    await expect(page.locator('[data-testid="boss-bar"] .fs-boss-phase')).toHaveText('PH 2');
    await expect(page.getByTestId('hud-mode-badge')).toBeVisible();
    await expect(page.getByTestId('hud-mode-badge')).toContainText(/PRACTICE/i);
    await expect(page.getByTestId('hud-act-mult')).toHaveCount(0);

    // Defeat Otakebi through live Phase 2 -> Phase 3 -> Victory Debrief to exercise every zero-leak hook!
    await page.evaluate(() => {
      const w = window.__fireSharkerDebug!.getWorldState()!;
      w.players[0].iFrames = 600;
      for (const slot of w.pools.enemies) {
        if (slot.active && slot.bossPartId !== null) slot.hpSub = 0;
      }
    });
    await page.waitForFunction(
      () => {
        const w = window.__fireSharkerDebug?.getWorldState();
        return Boolean(w && w.boss.active && w.boss.phaseIndex >= 2 && w.pools.enemies.some((e) => e.active && e.bossPartId === 'boss_s6_otakebi_core'));
      },
      undefined,
      { timeout: 10_000 },
    );
    await page.evaluate(() => {
      const w = window.__fireSharkerDebug!.getWorldState()!;
      for (const slot of w.pools.enemies) {
        if (slot.active && slot.bossPartId !== null) slot.hpSub = 0;
      }
    });

    await expect(page.getByTestId('debrief-overlay')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId('debrief-outcome')).toContainText(/BOSS PRACTICE/i);
    await expect(page.getByTestId('debrief-practice-notice')).toBeVisible();
    await expect(page.getByTestId('debrief-practice-notice')).toContainText(/ZERO SAVE IMPACT/i);
    await page.getByTestId('debrief-outcome').click();
    await waitForLayoutFrames(page, 2);

    await expect(page.getByTestId('debrief-salvage')).toHaveText('+0');
    await expect(page.getByTestId('debrief-xp')).toHaveText('+0');
    await expect(page.getByTestId('debrief-fragments')).toHaveText('+0');

    await assertNoDocumentOverflow(page);
    await assertNoModalOverflow(page, '[data-testid="debrief-overlay"]', 'boss practice debrief overlay');
    await assertNoModalOverflow(page, '[data-testid="debrief-overlay"] .fs-modal-card', 'boss practice debrief card');
    await page.screenshot({ path: 'test-results/v10-boss-practice-debrief.png' });

    // Return to Title via Hangar, reload page, and assert 100% byte-identical save + intact Campaign checkpoint!
    await page.getByTestId('debrief-hangar').click();
    await expect(page.getByTestId('hangar-screen')).toBeVisible({ timeout: 5_000 });
    await page.getByTestId('hangar-back').click();
    await expect(page.getByTestId('title-screen')).toBeVisible({ timeout: 5_000 });

    await page.reload();
    await page.waitForFunction(() => Boolean(window.__fireSharkerDebug));
    await expect(page.getByTestId('title-screen')).toBeVisible();

    const afterSaveJson = await page.evaluate(async () => {
      const save = await window.__fireSharkerDebug!.getPersistedSaveForTest();
      return JSON.stringify(save);
    });
    expect(afterSaveJson, 'persisted SquadronSaveV2 must be 100% byte-identical after Boss Practice').toBe(
      beforeSaveJson,
    );
    await expect(page.getByTestId('resume-checkpoint')).toBeVisible();

    collectors.assertClean();
  });

  test('v10-G2: All 6 biomes live WebGL2 smoke, VRAM <= 10/22 MB, S4 Dual-Core Boss & S6 Airborne Otakebi', async ({
    page,
    browserName,
  }) => {
    test.skip(browserName !== 'chromium', 'WebGL2 biome, VRAM & boss visual gates run on Chromium');
    test.setTimeout(120_000);
    const collectors = attachStrictCollectors(page);

    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto('/?debug=1');
    await page.waitForFunction(() => Boolean(window.__fireSharkerDebug));

    const mountSector = async (opts: {
      readonly sectorId: SectorId;
      readonly segmentIndex: number;
      readonly seed: number;
      readonly waitForBoss: boolean;
      readonly label: string;
    }): Promise<{
      readonly atlasVramBytes: number;
      readonly totalVramBytes: number;
      readonly activeSectorId: string;
      readonly airBossVisibleSprites: number;
    }> => {
      await page.evaluate(
        ({ sectorId, segmentIndex, seed }) => {
          const dbg = window.__fireSharkerDebug!;
          dbg.dispatchTestKey('KeyZ', false);
          dbg.startDirectCombat({
            mode: 'solo',
            airframeId: 'chassis_balanced',
            weapon: 'wpn_spread',
            startWeaponLevel: 3,
            sectorId,
            segmentIndex,
            seed,
          });
        },
        { sectorId: opts.sectorId, segmentIndex: opts.segmentIndex, seed: opts.seed },
      );
      await page.waitForSelector(COMBAT_CANVAS, { timeout: 10_000 });

      await page.evaluate(() => {
        const dbg = window.__fireSharkerDebug!;
        const w = dbg.getWorldState();
        if (w) {
          w.players[0].iFrames = 300;
          w.players[0].shieldCharges = 2;
        }
        dbg.dispatchTestKey('KeyZ', true);
      });

      await page.waitForFunction(
        ({ sectorId, waitForBoss }) => {
          const dbg = window.__fireSharkerDebug;
          const w = dbg?.getWorldState();
          if (!dbg || !w) return false;
          const diag = dbg.getRenderDiagnostics();
          if (w.timeline.sectorId !== sectorId || diag.activeSectorId !== sectorId) return false;
          if (waitForBoss) {
            return w.boss.active && w.boss.entryRemainingTicks === 0 && w.tick >= 125;
          }
          return w.tick >= 40;
        },
        { sectorId: opts.sectorId, waitForBoss: opts.waitForBoss },
        { timeout: 15_000 },
      );

      // Clear iFrames right before capture so P1 renders crisp (full alpha, no invuln blink).
      await page.evaluate(
        ({ fxScale }) => {
          const w = window.__fireSharkerDebug?.getWorldState();
          if (!w) return;
          const p1 = w.players[0];
          p1.iFrames = 0;
          p1.shieldCharges = 2;
          p1.x = p1.prevX = 135 * fxScale;
          p1.y = p1.prevY = 290 * fxScale;
        },
        { fxScale: FX_SCALE },
      );
      await waitForLayoutFrames(page, 2);

      const diag = await page.evaluate(() => window.__fireSharkerDebug!.getRenderDiagnostics());
      expect(diag.activeSectorId, `${opts.label} activeSectorId`).toBe(opts.sectorId);
      expect(diag.shaderFallback, `${opts.label} shaderFallback`).toBe(false);
      expect(diag.atlasVramBytes, `${opts.label} atlasVramBytes > 0`).toBeGreaterThan(0);
      expect(diag.atlasVramBytes, `${opts.label} atlasVramBytes <= 10 MB`).toBeLessThanOrEqual(MAX_ATLAS_VRAM_BYTES);
      expect(diag.totalVramBytes, `${opts.label} totalVramBytes > 0`).toBeGreaterThan(0);
      expect(diag.totalVramBytes, `${opts.label} totalVramBytes <= 22 MB`).toBeLessThanOrEqual(MAX_TOTAL_VRAM_BYTES);

      await assertNoDocumentOverflow(page);
      await auditWebglCanvas(page, opts.label);
      return diag;
    };

    // 1. Sector 2 — Azure Armada (ocean swells, islands, naval waves).
    await mountSector({
      sectorId: 'sec_2_azure_armada',
      segmentIndex: 0,
      seed: 0x1002,
      waitForBoss: false,
      label: 'S2 Azure Armada',
    });
    await page.screenshot({ path: 'test-results/v10-s2-ocean.png' });

    // 2. Sector 3 — Foundry Rail Corridor (steel tracks, slag troughs, rail corridor).
    await mountSector({
      sectorId: 'sec_3_foundry_rail',
      segmentIndex: 0,
      seed: 0x1003,
      waitForBoss: false,
      label: 'S3 Foundry Rail Corridor',
    });
    await page.screenshot({ path: 'test-results/v10-s3-foundry.png' });

    // 3. Sector 4 — Scorched Dune Bastion + Dual-Core Twin-Hull Leviathan.
    const s4Diag = await mountSector({
      sectorId: 'sec_4_scorched_dune',
      segmentIndex: 7,
      seed: 0x1004,
      waitForBoss: true,
      label: 'S4 Dual-Core Leviathan',
    });
    expect(s4Diag.airBossVisibleSprites, 'S4 ground boss must not render on L3_AirBoss').toBe(0);

    const bossBarS4 = page.getByTestId('boss-bar');
    await expect(bossBarS4).toBeVisible();
    const s4BarBox = await bossBarS4.boundingBox();
    expect(s4BarBox, 'S4 boss-bar boundingBox').not.toBeNull();
    expect(s4BarBox!.height, 'S4 boss-bar height <= 54px').toBeLessThanOrEqual(BOSS_STRIP_MAX_HEIGHT_PX);

    const core0 = page.getByTestId('boss-core-hp');
    const core1 = page.getByTestId('boss-core-hp-1');
    await expect(core0).toBeVisible();
    await expect(core1).toBeVisible();
    await expect(core0).toHaveAttribute('data-armor', 'active');
    await expect(core1).toHaveAttribute('data-armor', 'active');

    // Dismantle Armor Group 0 (left turrets fl/rl) while keeping Group 1 (right turrets fr/rr) alive
    // to prove independent per-core `data-armor` state inside the 52px BossStrip!
    await page.evaluate(() => {
      const w = window.__fireSharkerDebug!.getWorldState()!;
      for (const slot of w.pools.enemies) {
        if (!slot.active || slot.bossPartId === null) continue;
        if (
          slot.bossPartId === 'boss_s4_twin_leviathan_turret_fl' ||
          slot.bossPartId === 'boss_s4_twin_leviathan_turret_rl'
        ) {
          slot.hpSub = 0;
        }
      }
      w.players[0].iFrames = 0;
      w.players[0].shieldCharges = 2;
    });
    await expect(core0).toHaveAttribute('data-armor', 'broken', { timeout: 5_000 });
    await expect(core1).toHaveAttribute('data-armor', 'active');
    await waitForLayoutFrames(page, 2);
    await page.screenshot({ path: 'test-results/v10-s4-dune-boss.png' });

    // 4. Sector 5 — Frostbound Perimeter + Cryo-Carrier.
    const s5Diag = await mountSector({
      sectorId: 'sec_5_frostbound_perimeter',
      segmentIndex: 7,
      seed: 0x1005,
      waitForBoss: true,
      label: 'S5 Cryo-Carrier',
    });
    expect(s5Diag.airBossVisibleSprites, 'S5 ground boss must not render on L3_AirBoss').toBe(0);
    await expect(page.getByTestId('boss-bar')).toBeVisible();
    await expect(page.getByTestId('boss-core-hp')).toBeVisible();
    await page.screenshot({ path: 'test-results/v10-s5-arctic.png' });

    // 5. Sector 6 — Sky Citadel + Airborne Otakebi (`L3_AirBoss` active, dormant `PH2` pills, 52px BossStrip).
    const s6Diag = await mountSector({
      sectorId: 'sec_6_sky_citadel',
      segmentIndex: 7,
      seed: 0x1006,
      waitForBoss: true,
      label: 'S6 Airborne Otakebi',
    });
    expect(s6Diag.airBossVisibleSprites, 'S6 airborne Otakebi must render visible sprites on L3_AirBoss').toBeGreaterThan(
      0,
    );

    const bossBarS6 = page.getByTestId('boss-bar');
    await expect(bossBarS6).toBeVisible();
    const s6BarBox = await bossBarS6.boundingBox();
    expect(s6BarBox, 'S6 boss-bar boundingBox').not.toBeNull();
    expect(s6BarBox!.height, 'S6 boss-bar height <= 54px').toBeLessThanOrEqual(BOSS_STRIP_MAX_HEIGHT_PX);

    const dormantPills = page.locator('[data-testid="boss-hardpoints"] .fs-hardpoint.is-dormant');
    await expect(dormantPills).toHaveCount(2);
    await expect(dormantPills.nth(0)).toHaveAttribute('data-state', 'dormant');
    await expect(dormantPills.nth(0)).toContainText('PH2');
    await expect(dormantPills.nth(1)).toHaveAttribute('data-state', 'dormant');
    await expect(dormantPills.nth(1)).toContainText('PH2');

    await page.screenshot({ path: 'test-results/v10-s6-otakebi.png' });

    await page.evaluate(() => window.__fireSharkerDebug?.dispatchTestKey('KeyZ', false));
    collectors.assertClean();
  });
});
