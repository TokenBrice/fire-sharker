import { test, expect, type Page } from '@playwright/test';
import type { SectorId } from '../../src/content/types';
import { decodeReplayJson } from '../../src/sim/replay';
import { GOLDEN_SECTOR_HASHES, generateSectorGoldenReplayJson } from '../sim/bots/campaignBots';

const COMBAT_CANVAS = '[data-testid="playfield-mount"] canvas';
/** Default v0.8 lazy-pack E2E VRAM sentinels (tighter than §4's 64/128 MB hard ceilings to catch regressions). */
const MAX_ATLAS_VRAM_BYTES = 40 * 1024 * 1024;
const MAX_TOTAL_VRAM_BYTES = 56 * 1024 * 1024;
/** v0.8 D11: the boss bar is a slim overlay inside the top of the playfield. */
const BOSS_BAR_MAX_HEIGHT_PX = 48;
const FX_SCALE = 256;

/**
 * The six Flight Deck focus zones in ArrowDown order — mirrors `TITLE_ZONES` in
 * `src/ui/overlays/WeaponSelectOverlay.tsx` (that module pulls CSS, so it is not imported in Node).
 */
const FLIGHT_DECK_ZONE_ORDER = ['top', 'mode', 'campaign', 'submode', 'deck', 'launch'] as const;

const CORE_BOSS_IDS = [
  'boss_s1_colossus',
  'boss_s2_dreadnought',
  'boss_s3_rail_fortress',
  'boss_s4_twin_leviathan',
  'boss_s5_cryo_carrier',
  'boss_s6_otakebi',
  'boss_s7_magma_behemoth',
  'boss_s8_storm_kraken',
  'boss_s9_aegis_monolith',
  'boss_s10_crimson_sovereign',
] as const;

function hex32(value: number): string {
  return `0x${(value >>> 0).toString(16).padStart(8, '0')}`;
}

/** Node-generated 1,000-tick single-sector golden replays (built once per worker). */
function buildSectorReplays() {
  return ALL_SECTORS.map((sectorId) => {
    const json = generateSectorGoldenReplayJson(sectorId, { ticks: 1_000 });
    const decoded = decodeReplayJson(json);
    return { sectorId, json, decoded };
  });
}

const ALL_SECTORS: readonly SectorId[] = [
  'sec_1_emerald_foothills',
  'sec_2_azure_armada',
  'sec_3_foundry_rail',
  'sec_4_scorched_dune',
  'sec_5_frostbound_perimeter',
  'sec_6_sky_citadel',
  'sec_7_volcanic_caldera',
  'sec_8_tempest_trench',
  'sec_9_iron_bastion',
  'sec_10_apex_overlord',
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

test.describe('v1.0 Full Campaign, 10-Biome WebGL2, Flight Deck, Drop-In & Boss Practice E2E Suite', () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'getGamepads', { value: () => [], configurable: true });
    });
  });
  test('v10-G1: Cross-engine 10-sector bit-identical determinism (Node vs Chromium & Firefox)', async ({ page }) => {
    const collectors = attachStrictCollectors(page);
    const sectorReplays = buildSectorReplays();

    await page.goto('/');
    await page.waitForFunction(() => Boolean(window.__FIRE_SHARKER__));

    for (const { sectorId, json, decoded } of sectorReplays) {
      expect(decoded.formatVersion, `${sectorId} ReplayFileV4 formatVersion`).toBe(4);
      // Node self-consistency: regenerating the replay reproduces the exact same final hash.
      const again = decodeReplayJson(generateSectorGoldenReplayJson(sectorId, { ticks: 1_000 }));
      expect(hex32(again.finalStateHash), `${sectorId} Node cross-run repeatability`).toBe(hex32(decoded.finalStateHash));

      const report = await page.evaluate((payload) => {
        return window.__FIRE_SHARKER__!.runReplayJson(payload);
      }, json);

      expect(report.ok, `${sectorId} replay must verify cleanly (${report.reason ?? 'ok'})`).toBe(true);
      expect(report.mismatchTick, `${sectorId} mismatchTick`).toBe(-1);
      expect(report.actualHash, `${sectorId} browser hash matches Node hash`).toBe(decoded.finalStateHash);
      expect(report.expectedHash, `${sectorId} expectedHash`).toBe(decoded.finalStateHash);
      expect(report.finalStateHash, `${sectorId} finalStateHash`).toBe(decoded.finalStateHash);
      expect(report.tick, `${sectorId} tick count`).toBeGreaterThanOrEqual(900);
    }

    collectors.assertClean();
  });

  // Frozen-golden half of the old v10-G1, isolated so the cross-engine gate above stays green on its own.
  // Expected values are read live from `GOLDEN_SECTOR_HASHES`, so Golden Re-Freeze #1 (Wave 3.3) only has
  // to update `tests/sim/bots/campaignBots.ts` — nothing in this spec.
  test('v10-G1-Frozen: All 10 sectors match the frozen GOLDEN_SECTOR_HASHES in Node, Chromium & Firefox', async ({ page }) => {
    const collectors = attachStrictCollectors(page);
    const sectorReplays = buildSectorReplays();

    await page.goto('/');
    await page.waitForFunction(() => Boolean(window.__FIRE_SHARKER__));

    const nodeHashes: Record<string, string> = {};
    const browserHashes: Record<string, string> = {};
    const frozenHashes: Record<string, string> = {};
    for (const { sectorId, json, decoded } of sectorReplays) {
      const report = await page.evaluate((payload) => window.__FIRE_SHARKER__!.runReplayJson(payload), json);
      nodeHashes[sectorId] = hex32(decoded.finalStateHash);
      browserHashes[sectorId] = hex32(report.actualHash);
      frozenHashes[sectorId] = hex32(GOLDEN_SECTOR_HASHES[sectorId]);
    }

    expect(nodeHashes, 'Node sector hashes match frozen GOLDEN_SECTOR_HASHES').toEqual(frozenHashes);
    expect(browserHashes, 'Browser sector hashes match frozen GOLDEN_SECTOR_HASHES').toEqual(frozenHashes);

    collectors.assertClean();
  });

  test('v10-G3: Flight Deck SORTIE TYPE, Threat 3 launch, Abort to Flight Deck & six-zone keyboard navigation', async ({
    page,
    browserName,
  }) => {
    test.skip(browserName !== 'chromium', 'Flight Deck layout/interaction gates run on Chromium');
    test.setTimeout(120_000);
    const collectors = attachStrictCollectors(page);

    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto('/');
    await page.waitForFunction(() => Boolean(window.__FIRE_SHARKER__));

    // Seed a fully cleared Core profile (S10 clear unlocks Threat Ranks; every boss reached for Practice).
    await page.evaluate(async (bosses) => {
      await window.__FIRE_SHARKER__!.setProfileV4({ reachedBossIds: [...bosses], clearedBossIds: [...bosses] });
    }, CORE_BOSS_IDS);
    await expect(page.getByTestId('title-screen')).toBeVisible();
    await waitForLayoutFrames(page, 2);

    // ── 1. Flight Deck SORTIE TYPE cycling at 1280x720 ──
    // Campaign + Threat 0..5 picker (all unlocked by the S10 clear).
    await expect(page.getByTestId('sortie-sub-campaign')).toBeVisible();
    for (let r = 0; r <= 5; r++) {
      await expect(page.getByTestId(`threat-rank-${r}`)).toBeVisible();
      await expect(page.getByTestId(`threat-rank-${r}`)).toBeEnabled();
    }
    await page.getByTestId('threat-rank-3').click();
    await expect(page.getByTestId('threat-rank-3')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('threat-rank-info')).not.toContainText(/CLEAR SECTOR 10/i);
    await assertNoDocumentOverflow(page);
    await assertMinVisibleFontSize(page, 11);

    // Drop-In (Act I..V all unlocked with all 10 Core bosses cleared)
    await page.getByTestId('sortie-type-drop_in').click();
    await expect(page.getByTestId('sortie-sub-drop_in')).toBeVisible();
    for (const act of [1, 2, 3, 4, 5]) {
      await expect(page.getByTestId(`dropin-act-${act}`)).toBeVisible();
      await expect(page.getByTestId(`dropin-act-${act}`)).not.toHaveClass(/is-locked/);
    }
    await expect(page.getByTestId('doctrine-kits')).toBeVisible();
    await assertNoDocumentOverflow(page);
    await assertMinVisibleFontSize(page, 11);

    // Boss Practice (Boss stepper · Phase stepper · My Last Build) + screenshot
    await page.getByTestId('sortie-type-boss_practice').click();
    await expect(page.getByTestId('sortie-sub-boss_practice')).toBeVisible();
    const bossStepper = page.locator('[data-testid="practice-boss"] .fs-fd-stepper-value');
    for (const [index, bossId] of CORE_BOSS_IDS.entries()) {
      if (index > 0) await page.getByTestId('practice-boss').click();
      await expect(bossStepper).toHaveAttribute('data-boss', bossId);
    }
    await page.getByTestId('practice-phase').click();
    await expect(page.getByTestId('practice-phase')).toContainText('PH 2');
    await expect(page.getByTestId('practice-last-build')).toBeVisible();
    await waitForLayoutFrames(page, 2);
    await assertNoDocumentOverflow(page);
    await assertMinVisibleFontSize(page, 11);
    await page.screenshot({ path: 'test-results/v10-flightdeck-sortie-types.png' });

    // Check 1920x1080 Flight Deck fit with Threat Rank 3 selected too.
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
        const w = window.__FIRE_SHARKER__?.getWorld();
        return Boolean(w && w.rules.threatRank === 3 && w.tick >= 20);
      },
      undefined,
      { timeout: 10_000 },
    );
    expect(await page.evaluate(() => window.__FIRE_SHARKER__!.getHud().threatRank)).toBe(3);
    await expect(page.getByTestId('hud-mode-badge')).toBeVisible();
    await expect(page.getByTestId('hud-mode-badge')).toContainText(/THREAT 3|T3/i);

    // Pause -> Abort returns straight to the Flight Deck (zero Hangar).
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('pause-overlay')).toBeVisible({ timeout: 5_000 });
    await page.getByTestId('pause-abort').click();
    await expect(page.getByTestId('pause-confirm')).toBeVisible({ timeout: 5_000 });
    await page.getByTestId('pause-confirm-yes').click();
    await expect(page.getByTestId('title-screen')).toBeVisible({ timeout: 10_000 });
    await expect(page.getByTestId('hangar-screen')).toHaveCount(0);

    // ── 3. Six-zone Flight Deck keyboard navigation (TITLE_ZONES: top → mode → campaign → submode → deck → launch) ──
    const zonesOnDeck = await page.evaluate(() => {
      const zones = new Set<string>();
      document.querySelectorAll<HTMLElement>('[data-testid="flight-deck"] [data-nav-zone]').forEach((el) => {
        const z = el.getAttribute('data-nav-zone');
        if (z) zones.add(z);
      });
      return [...zones].sort();
    });
    expect(zonesOnDeck).toEqual([...FLIGHT_DECK_ZONE_ORDER].sort());

    const focused = page.locator('[data-testid="flight-deck"] [data-focused="true"]');
    await page.getByTestId('open-options').focus();
    await expect(page.getByTestId('open-options')).toHaveAttribute('data-focused', 'true');
    await expect(focused).toHaveAttribute('data-nav-zone', 'top');
    for (const zone of FLIGHT_DECK_ZONE_ORDER.slice(1)) {
      await page.keyboard.press('ArrowDown');
      await expect(focused, `ArrowDown reaches the ${zone} zone`).toHaveAttribute('data-nav-zone', zone);
    }
    await page.keyboard.press('ArrowUp');
    await expect(focused).toHaveAttribute('data-nav-zone', 'deck');
    await expect(focused).toHaveAttribute('data-testid', /^weapon-wpn_/);
    await assertNoDocumentOverflow(page);

    collectors.assertClean();
  });

  test('v10-G4: Drop-In Act III par build (Doctrine Kit at tick 0, zero modals, Sector 5, maxWeaponLevel=6)', async ({
    page,
    browserName,
  }) => {
    test.skip(browserName !== 'chromium', 'Drop-In par build & HUD verification runs on Chromium');
    const collectors = attachStrictCollectors(page);

    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto('/');
    await page.waitForFunction(() => Boolean(window.__FIRE_SHARKER__));

    // Act III unlocks on the S4 Twin-Leviathan clear.
    await page.evaluate(async () => {
      await window.__FIRE_SHARKER__!.setProfileV4({
        reachedBossIds: ['boss_s1_colossus', 'boss_s2_dreadnought', 'boss_s3_rail_fortress', 'boss_s4_twin_leviathan'],
        clearedBossIds: ['boss_s1_colossus', 'boss_s2_dreadnought', 'boss_s3_rail_fortress', 'boss_s4_twin_leviathan'],
      });
    });

    // Launch DROP-IN Act III (Sector 5) from the Flight Deck with the 2nd Spread Doctrine Kit.
    await page.getByTestId('sortie-type-drop_in').click();
    await expect(page.getByTestId('sortie-sub-drop_in')).toBeVisible();
    await page.getByTestId('dropin-act-3').click();
    await expect(page.getByTestId('dropin-info')).toContainText(/PAR BUILD/i);
    await expect(page.getByTestId('sortie-lock-reason')).toHaveCount(0);
    await page.getByTestId('plane-card-wpn_spread').hover();
    await page.evaluate(() => window.__FIRE_SHARKER__!.selectWeapon(0, 'wpn_spread'));
    await waitForLayoutFrames(page, 2);
    await assertNoDocumentOverflow(page);
    await page.screenshot({ path: 'test-results/v10-dropin-flightdeck.png' });
    await page.getByTestId('weapon-wpn_spread').click();

    // Zero tick-0 modals: the par build + Doctrine Kit are injected, combat starts immediately.
    await page.waitForSelector(COMBAT_CANVAS, { timeout: 10_000 });
    await page.waitForFunction(
      () => {
        const snap = window.__FIRE_SHARKER__?.getHud();
        return Boolean(snap && snap.phase === 'Playing' && snap.tick >= 10);
      },
      undefined,
      { timeout: 10_000 },
    );
    await expect(page.getByTestId('refit-bay')).toHaveCount(0);

    const liveState = await page.evaluate(() => {
      const snap = window.__FIRE_SHARKER__!.getHud();
      return {
        phase: snap.phase,
        runKind: snap.runKind,
        sortieKind: snap.sortieSelection.kind,
        sectorId: snap.sectorId,
        weaponId: snap.pilots[0].weaponId,
        weaponLevel: snap.pilots[0].weaponLevel,
        maxWeaponLevel: snap.pilots[0].maxWeaponLevel,
        upgradeMask: snap.pilots[0].upgradeMask,
        modules: snap.pilots[0].modules.length,
      };
    });

    expect(liveState.phase).toBe('Playing');
    expect(liveState.runKind).toBe('drop_in');
    expect(liveState.sortieKind).toBe('drop_in');
    expect(liveState.sectorId).toBe('sec_5_frostbound_perimeter');
    expect(liveState.weaponId).toBe('wpn_spread');
    expect(liveState.weaponLevel).toBeGreaterThanOrEqual(4);
    expect(liveState.maxWeaponLevel).toBe(6);
    expect(liveState.upgradeMask !== 0 || liveState.modules > 0, 'Act III par build carries Overhauls / Modules').toBe(true);

    // HUD: weapon tier readout matches the snapshot, Overhaul families + DROP-IN mode badge render.
    await expect(page.locator('[data-testid="hud-loadout-p1"] .fs-weapon-lv')).toHaveText(
      liveState.weaponLevel >= 6 ? 'MAX' : `Lv ${liveState.weaponLevel}`,
    );
    await expect(page.getByTestId('hud-loadout-p1')).toHaveAttribute('data-upgrade-mask', String(liveState.upgradeMask));
    await expect(page.getByTestId('hud-overhauls-p1')).toBeVisible();
    await expect(page.getByTestId('hud-mode-badge')).toBeVisible();
    await expect(page.getByTestId('hud-mode-badge')).toContainText(/DROP-IN/i);

    collectors.assertClean();
  });

  test('v10-G5: Boss Practice Phase 2 zero-profile-diff & banked Campaign checkpoint preservation', async ({
    page,
    browserName,
  }) => {
    test.skip(browserName !== 'chromium', 'Boss Practice persistence & debrief verification runs on Chromium');
    test.setTimeout(90_000);
    const collectors = attachStrictCollectors(page);

    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto('/');
    await page.waitForFunction(() => Boolean(window.__FIRE_SHARKER__));

    // Seed a ProfileSaveV4 with a banked Campaign checkpoint AND reached S1 Colossus + S6 Otakebi.
    await page.evaluate(async () => {
      await window.__FIRE_SHARKER__!.setProfileV4(
        {
          reachedBossIds: ['boss_s1_colossus', 'boss_s6_otakebi'],
          clearedBossIds: ['boss_s1_colossus'],
        },
        { seedCheckpointSectorId: 'sec_2_azure_armada' },
      );
    });

    // Reload so the Flight Deck boots straight from durable IndexedDB with the banked checkpoint visible.
    await page.reload();
    await page.waitForFunction(() => Boolean(window.__FIRE_SHARKER__));
    await expect(page.getByTestId('title-screen')).toBeVisible();
    await expect(page.getByTestId('resume-checkpoint')).toBeVisible();

    // Boss Practice banks nothing: every profile field except the Flight Deck plane pick and its
    // `updatedAtIso` stamp must stay byte-identical (practice "My Last Build" snapshots included).
    const readRewardProfile = (): Promise<string> =>
      page.evaluate(async () => {
        const profile = await window.__FIRE_SHARKER__!.getPersistedProfile();
        if (profile === null) return 'null';
        const { updatedAtIso: _at, lastP1Weapon: _p1, lastP2Weapon: _p2, practiceSnapshots: _snap, ...rest } = profile;
        return JSON.stringify(rest);
      });
    const beforeProfileJson = await readRewardProfile();
    expect(beforeProfileJson).toContain('"schemaVersion":4');
    expect(beforeProfileJson).toContain('"highScores":[]');

    // Launch BOSS PRACTICE (S6 Otakebi, Phase 2) from the Flight Deck.
    await page.getByTestId('sortie-type-boss_practice').click();
    await expect(page.getByTestId('sortie-sub-boss_practice')).toBeVisible();
    const bossStepper = page.locator('[data-testid="practice-boss"] .fs-fd-stepper-value');
    for (let i = 0; i < 4 && (await bossStepper.getAttribute('data-boss')) !== 'boss_s6_otakebi'; i++) {
      await page.getByTestId('practice-boss').click();
    }
    await expect(bossStepper).toHaveAttribute('data-boss', 'boss_s6_otakebi');
    await page.getByTestId('practice-phase').click();
    await expect(page.getByTestId('practice-phase')).toContainText('PH 2');
    await page.getByTestId('weapon-wpn_spread').click();

    // Doctrine Kit injected at tick 0: zero Refit modals before the boss.
    await page.waitForSelector(COMBAT_CANVAS, { timeout: 10_000 });
    await expect(page.getByTestId('refit-bay')).toHaveCount(0);
    await page.waitForFunction(
      () => {
        const w = window.__FIRE_SHARKER__?.getWorld();
        return Boolean(w && w.boss.active && w.boss.entryRemainingTicks === 0);
      },
      undefined,
      { timeout: 15_000 },
    );

    const practiceStart = await page.evaluate(() => {
      const w = window.__FIRE_SHARKER__!.getWorld()!;
      return {
        bossId: w.boss.bossId,
        phaseIndex: w.boss.phaseIndex,
        weaponLevel: w.players[0].weaponLevel,
        rewardsEnabled: w.rules.rewardsEnabled,
        runKind: w.rules.runKind,
      };
    });
    expect(practiceStart.bossId).toBe('boss_s6_otakebi');
    expect(practiceStart.phaseIndex).toBe(1);
    expect(practiceStart.weaponLevel).toBeGreaterThanOrEqual(4);
    expect(practiceStart.rewardsEnabled).toBe(false);
    expect(practiceStart.runKind).toBe('boss_practice');

    // HUD badge shows PRACTICE.
    await expect(page.getByTestId('boss-bar')).toBeVisible();
    await expect(page.getByTestId('hud-mode-badge')).toBeVisible();
    await expect(page.getByTestId('hud-mode-badge')).toContainText(/PRACTICE/i);

    // Defeat Otakebi through live Phase 2 -> Phase 3 -> Victory Debrief to exercise every zero-leak hook!
    await page.evaluate(() => {
      const w = window.__FIRE_SHARKER__!.getWorld()!;
      w.players[0].iFrames = 600;
      for (const slot of w.pools.enemies) {
        if (slot.active && slot.bossPartId !== null) slot.hpSub = 0;
      }
    });
    await page.waitForFunction(
      () => {
        const w = window.__FIRE_SHARKER__?.getWorld();
        return Boolean(w && w.boss.active && w.boss.phaseIndex >= 2 && w.pools.enemies.some((e) => e.active && e.bossPartId === 'boss_s6_otakebi_core'));
      },
      undefined,
      { timeout: 10_000 },
    );
    await page.evaluate(() => {
      const w = window.__FIRE_SHARKER__!.getWorld()!;
      w.players[0].iFrames = 600;
      for (const slot of w.pools.enemies) {
        if (slot.active && slot.bossPartId !== null) slot.hpSub = 0;
      }
    });

    await expect(page.getByTestId('debrief-overlay')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId('debrief-practice-notice')).toBeVisible();
    await expect(page.getByTestId('debrief-practice-notice')).toContainText(/NOT BANKED/i);
    const debrief = await page.evaluate(() => window.__FIRE_SHARKER__!.getHud().debrief);
    expect(debrief).not.toBeNull();
    expect(debrief!.runKind).toBe('boss_practice');
    expect(debrief!.rewardsBanked).toBe(false);
    expect(debrief!.highScoreRank).toBeNull();
    await page.getByTestId('debrief-outcome').click();
    await waitForLayoutFrames(page, 2);
    await expect(page.getByTestId('debrief-high-score-rank')).toContainText('—');

    await assertNoDocumentOverflow(page);
    await assertNoModalOverflow(page, '[data-testid="debrief-overlay"]', 'boss practice debrief overlay');
    await assertNoModalOverflow(page, '[data-testid="debrief-overlay"] .fs-modal-card', 'boss practice debrief card');
    await page.screenshot({ path: 'test-results/v10-boss-practice-debrief.png' });

    // Return to the Flight Deck, reload, and assert a byte-identical reward profile + intact checkpoint!
    await page.getByTestId('debrief-flight-deck').click();
    await expect(page.getByTestId('title-screen')).toBeVisible({ timeout: 5_000 });

    await page.reload();
    await page.waitForFunction(() => Boolean(window.__FIRE_SHARKER__));
    await expect(page.getByTestId('title-screen')).toBeVisible();

    const afterProfileJson = await readRewardProfile();
    expect(afterProfileJson, 'persisted ProfileSaveV4 must be byte-identical after Boss Practice').toBe(beforeProfileJson);
    await expect(page.getByTestId('resume-checkpoint')).toBeVisible();

    collectors.assertClean();
  });

  test('v10-G2: All 10 biomes live WebGL2 smoke, VRAM <= 40/56 MB (v0.8 sentinel), S4 Dual-Core Boss & S6 Airborne Otakebi', async ({
    page,
    browserName,
  }) => {
    test.skip(browserName !== 'chromium', 'WebGL2 biome, VRAM & boss visual gates run on Chromium');
    test.setTimeout(120_000);
    const collectors = attachStrictCollectors(page);

    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto('/?debug=1');
    await page.waitForFunction(() => Boolean(window.__FIRE_SHARKER__));

    // Boss bar sits inside the top edge of the playfield (zero vertical chrome above the well) and stays slim.
    const assertBossBarInField = async (label: string): Promise<void> => {
      const barBox = await page.getByTestId('boss-bar').boundingBox();
      const fieldBox = await page.getByTestId('playfield-mount').boundingBox();
      expect(barBox, `${label} boss-bar boundingBox`).not.toBeNull();
      expect(fieldBox, `${label} playfield boundingBox`).not.toBeNull();
      expect(barBox!.height, `${label} boss-bar height <= ${BOSS_BAR_MAX_HEIGHT_PX}px`).toBeLessThanOrEqual(
        BOSS_BAR_MAX_HEIGHT_PX,
      );
      expect(Math.abs(barBox!.y - fieldBox!.y), `${label} boss-bar pinned to playfield top`).toBeLessThanOrEqual(1);
      expect(barBox!.x, `${label} boss-bar left edge`).toBeGreaterThanOrEqual(fieldBox!.x - 1);
      expect(barBox!.x + barBox!.width, `${label} boss-bar right edge`).toBeLessThanOrEqual(
        fieldBox!.x + fieldBox!.width + 1,
      );
      // 1280×720 under 'auto': the playfield takes the full viewport height at exactly 2× (540×720).
      expect(fieldBox!.height, `${label} playfield height`).toBe(720);
    };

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
          const dbg = window.__FIRE_SHARKER__!;
          dbg.dispatchTestKey('KeyZ', false);
          dbg.startDirectCombat({
            mode: 'solo',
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
        const dbg = window.__FIRE_SHARKER__!;
        const w = dbg.getWorld();
        if (w) {
          w.players[0].iFrames = 300;
          w.players[0].shieldCharges = 2;
        }
        dbg.dispatchTestKey('KeyZ', true);
      });

      await page.waitForFunction(
        ({ sectorId, waitForBoss }) => {
          const dbg = window.__FIRE_SHARKER__;
          const w = dbg?.getWorld();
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
          const w = window.__FIRE_SHARKER__?.getWorld();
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

      const diag = await page.evaluate(() => window.__FIRE_SHARKER__!.getRenderDiagnostics());
      expect(diag.activeSectorId, `${opts.label} activeSectorId`).toBe(opts.sectorId);
      expect(diag.shaderFallback, `${opts.label} shaderFallback`).toBe(false);
      expect(diag.atlasVramBytes, `${opts.label} atlasVramBytes > 0`).toBeGreaterThan(0);
      expect(diag.atlasVramBytes, `${opts.label} atlasVramBytes <= 40 MB`).toBeLessThanOrEqual(MAX_ATLAS_VRAM_BYTES);
      expect(diag.totalVramBytes, `${opts.label} totalVramBytes > 0`).toBeGreaterThan(0);
      expect(diag.totalVramBytes, `${opts.label} totalVramBytes <= 56 MB`).toBeLessThanOrEqual(MAX_TOTAL_VRAM_BYTES);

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
    await assertBossBarInField('S4');

    const core0 = page.getByTestId('boss-core-hp');
    const core1 = page.getByTestId('boss-core-hp-1');
    await expect(core0).toBeVisible();
    await expect(core1).toBeVisible();
    await expect(core0).toHaveAttribute('data-armor', 'active');
    await expect(core1).toHaveAttribute('data-armor', 'active');

    // Dismantle Armor Group 0 (left turrets fl/rl) while keeping Group 1 (right turrets fr/rr) alive
    // to prove independent per-core `data-armor` state inside the in-field boss bar!
    await page.evaluate(() => {
      const w = window.__FIRE_SHARKER__!.getWorld()!;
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

    // 5. Sector 6 — Sky Citadel + Airborne Otakebi (`L3_AirBoss` active, dormant `PH2` pills, in-field boss bar).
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
    await assertBossBarInField('S6');

    const dormantPills = page.locator('[data-testid="boss-hardpoints"] .fs-hardpoint.is-dormant');
    await expect(dormantPills).toHaveCount(4);
    await expect(dormantPills.nth(0)).toHaveAttribute('data-state', 'dormant');
    await expect(dormantPills.nth(0)).toContainText('PH2');
    await expect(dormantPills.nth(1)).toHaveAttribute('data-state', 'dormant');
    await expect(dormantPills.nth(1)).toContainText('PH2');

    await page.screenshot({ path: 'test-results/v10-s6-otakebi.png' });

    // Jump directly to the boss segment for the remaining biomes.
    for (const [index, sectorId] of ALL_SECTORS.entries()) {
      if (index >= 1 && index <= 5) continue;
      const label = `S${index + 1}`;
      await mountSector({ sectorId, segmentIndex: 7, seed: 0x1001 + index, waitForBoss: true, label });
      expect(await page.evaluate(() => window.__FIRE_SHARKER__!.getWorld()?.boss.bossId), label).toBe(CORE_BOSS_IDS[index]);
      await assertBossBarInField(label);
    }

    await page.evaluate(() => window.__FIRE_SHARKER__?.dispatchTestKey('KeyZ', false));
    collectors.assertClean();
  });
});
