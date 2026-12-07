/**
 * Fire Sharker v0.6 — Wave 3C E2E: Precision Dodge + Volt-Seeker NO BOMBS live combat, Flight Deck
 * campaign-switcher Enter safety, and clean-room synthetic Fire Shark ROM import -> live Classic
 * Stage 1 combat -> pause -> abort -> remove ROM.
 *
 * ZERO copyrighted ROM bytes: the 512 KiB `.md` image is synthesized in memory with the same
 * clean-room helper pattern as `tests/content/fireSharkRomParser.test.ts`.
 */
import { test, expect, type Page } from '@playwright/test';

const COMBAT_CANVAS = '[data-testid="playfield-mount"] canvas';
const MAX_ATLAS_VRAM_BYTES = 10 * 1024 * 1024;
const MAX_TOTAL_VRAM_BYTES = 22 * 1024 * 1024;
const CORE_S1_NAME = 'EMERALD FOOTHILLS';
const CLASSIC_S1_NAME = 'COASTAL AIRFIELD';
const SEEKER_TRADEOFF = 'NO BOMBS · AUTO-SWARM';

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

// ─────────────────────────────────────────────────────────────────────────────
// App helpers
// ─────────────────────────────────────────────────────────────────────────────

async function bootFlightDeck(page: Page): Promise<void> {
  await page.goto('/');
  await page.waitForFunction(() => Boolean(window.__fireSharkerDebug));
  await expect(page.getByTestId('title-screen')).toBeVisible();
  await waitForLayoutFrames(page, 2);
}

async function readCampaignSnapshot(page: Page): Promise<{
  screen: string;
  campaignMode: string | null;
  classicRomReady: boolean | null;
  classicRomTitle: string | null;
  classicRomStageCount: number | null;
  classicRomSpawnCount: number | null;
  classicRomError: string | null;
}> {
  return page.evaluate(() => {
    const s = window.__fireSharkerDebug!.getSnapshot();
    return {
      screen: s.screen,
      campaignMode: s.campaignMode ?? null,
      classicRomReady: s.classicRomReady ?? null,
      classicRomTitle: s.classicRomTitle ?? null,
      classicRomStageCount: s.classicRomStageCount ?? null,
      classicRomSpawnCount: s.classicRomSpawnCount ?? null,
      classicRomError: s.classicRomError ?? null,
    };
  });
}

async function launchFromFlightDeck(page: Page, weaponTestId: string): Promise<void> {
  await page.getByTestId(weaponTestId).click();
  await page.waitForSelector(COMBAT_CANVAS, { timeout: 10_000 });
  await expect(page.getByTestId('combat-frame')).toBeVisible();
  await page.waitForFunction(() => (window.__fireSharkerDebug?.getSnapshot().tick ?? 0) >= 8, undefined, {
    timeout: 10_000,
  });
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
        const startTick = window.__fireSharkerDebug!.getSnapshot().tick;
        let frames = 0;
        const step = (): void => {
          const world = window.__fireSharkerDebug!.getWorldState();
          const tick = window.__fireSharkerDebug!.getSnapshot().tick;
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

// ─────────────────────────────────────────────────────────────────────────────
// Clean-room synthetic Fire Shark ROM (512 KiB `.md`) — zero copyrighted bytes
// ─────────────────────────────────────────────────────────────────────────────

const ROM_BYTES = 524_288;
const TILEMAP = 0x0dae0;
const TRIGGERS = 0x04f28;
const SPAWNS = 0x0206e0;
const ENEMIES = 0x05d74;
const MOVE_IDX = 0x0281e0;
const MOVE_SEQ = 0x0287e0;

function writeText(bytes: Buffer, offset: number, text: string): void {
  bytes.write(text, offset, 'latin1');
}

function writeU16(bytes: Buffer, offset: number, value: number): void {
  bytes[offset] = (value >> 8) & 0xff;
  bytes[offset + 1] = value & 0xff;
}

function buildSyntheticFireSharkRom(): Buffer {
  const rom = Buffer.alloc(ROM_BYTES);
  writeText(rom, 0x100, 'SEGA GENESIS    ');
  writeText(rom, 0x120, 'SAME! SAME! SAME!');
  writeText(rom, 0x140, '                FIRE SHARK');
  writeText(rom, 0x180, 'GM T-00000 -00');
  writeU16(rom, 0x18e, 0x1234);
  // Tilemap: 10/5/3/2 column bands per stage, each band on its own stage-specific tile base.
  for (let row = 0; row < 3_839; row++) {
    const base = ((row / 384) | 0) * 12;
    for (let col = 0; col < 20; col++) {
      const band = col < 10 ? 0 : col < 15 ? 1 : col < 18 ? 2 : 3;
      rom[TILEMAP + row * 20 + col] = ((base + band) & 0x7f) | (col >= 10 ? 0x80 : 0);
    }
  }
  for (let t = 0; t < 12; t++) {
    writeU16(rom, TRIGGERS + t * 12, 0xc000);
    writeU16(rom, TRIGGERS + t * 12 + 8, t);
    writeU16(rom, TRIGGERS + t * 12 + 10, t * 640);
  }
  writeU16(rom, TRIGGERS + 12 * 12 + 10, 0x8000);
  // Spawns: a sync marker then 300 spawns per stage; trailing zeros terminate the table.
  let o = SPAWNS;
  for (let s = 0; s < 10; s++) {
    writeU16(rom, o + 2, 0xffff);
    o += 8;
    for (let i = 0; i < 300; i++) {
      writeU16(rom, o, s * 768 + i * 2);
      writeU16(rom, o + 2, i % 2 ? 0xfff0 : i % 40);
      writeU16(rom, o + 4, ((i % 3 === 0 ? 0x40 : 1) << 8) | (i & 0xff));
      writeU16(rom, o + 6, i % 4 === 0 ? 0x800 | (i & 0x1ff) : i % 768);
      o += 8;
    }
  }
  for (let c = 0; c < 70; c++) {
    writeU16(rom, ENEMIES + c * 32, c + 1);
    writeU16(rom, ENEMIES + c * 32 + 2, 0x6000);
    writeU16(rom, ENEMIES + c * 32 + 4, 0x500 + c);
  }
  // Splines: every third slot is empty; the rest fly+fire, then pause, then an explicit end.
  for (let i = 0; i < 768; i++) {
    const seq = MOVE_SEQ + i * 16;
    writeU16(rom, MOVE_IDX + i * 2, i * 16);
    writeU16(rom, seq, (i & 0xff) << 8);
    writeU16(rom, seq + 2, (i & 1 ? 0x80 : 0x10) << 8);
    if (i % 3 === 0) continue;
    rom[seq + 4] = 0x50;
    rom[seq + 5] = 60;
    rom[seq + 6] = 0x85;
    rom[seq + 7] = 0;
    rom[seq + 8] = 0xc0;
  }
  return rom;
}

// ─────────────────────────────────────────────────────────────────────────────
// Tests
// ─────────────────────────────────────────────────────────────────────────────

test.describe('v0.6 Wave 3C — Precision Dodge, Flight Deck Enter Safety & Clean-Room Classic ROM (Chromium & Firefox)', () => {
  test('v06-P1: Flight Deck zero-overflow @1280x800 & 820x640 · Volt-Seeker NO BOMBS · AUTO-SWARM · live combat 0/0 NO BAY · Shift DODGE · Pause PRECISION DODGE', async ({
    page,
  }) => {
    const collectors = attachStrictCollectors(page);

    await page.setViewportSize({ width: 1280, height: 800 });
    await bootFlightDeck(page);
    await assertNoDocumentOverflow(page);

    await page.setViewportSize({ width: 820, height: 640 });
    await waitForLayoutFrames(page, 2);
    await assertNoDocumentOverflow(page);
    await expect(page.getByTestId('campaign-mode-classic')).toHaveClass(/is-locked/);

    await page.setViewportSize({ width: 1280, height: 800 });
    await waitForLayoutFrames(page, 2);
    await assertNoDocumentOverflow(page);

    // Select Volt-Seeker on the Flight Deck: NO BOMBS · AUTO-SWARM tradeoff badge visible in viewport.
    const seekerCard = page.getByTestId('weapon-wpn_seeker');
    await seekerCard.focus();
    await expect(seekerCard).toHaveAttribute('data-focused', 'true');
    await expect(page.locator('article.fs-wcard[data-weapon="wpn_seeker"]')).toHaveClass(/hue-lime/);
    const tradeoff = page.getByTestId('weapon-tradeoff-wpn_seeker');
    await expect(tradeoff).toBeVisible();
    await expect(tradeoff).toContainText(SEEKER_TRADEOFF);
    await assertInViewport(page, '[data-testid="weapon-tradeoff-wpn_seeker"]', 'seeker tradeoff badge');

    // Launch sortie into combat: CombatFrame mounts cleanly with the 0 / 0 · NO BAY indicator.
    await launchFromFlightDeck(page, 'weapon-wpn_seeker');
    await expect(page.getByTestId('hud-weapon-p1')).toHaveText('SEEKER');
    const bombs = page.getByTestId('hud-bombs-p1');
    await expect(bombs).toBeVisible();
    await expect(bombs).toHaveAttribute('data-no-bomb-bay', 'true');
    await expect(bombs).toHaveAttribute('data-value', '0');
    await expect(bombs).toHaveAttribute('data-max', '0');
    await expect(bombs).toContainText('0/0 · NO BAY');
    await expect(page.getByTestId('hud-focus-p1')).toHaveCount(0);
    const bay = await page.evaluate(() => {
      const p = window.__fireSharkerDebug!.getSnapshot().pilots[0];
      return { bombs: p.bombs, maxBombs: p.maxBombs, weapon: p.activeWeaponId };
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

  test('v06-P2: Flight Deck campaign switcher — Classic locked before ROM import; Enter on FIRE SHARKER (6 SECTORS) pill & IMPORT ROM never launches a sortie', async ({
    page,
  }) => {
    const collectors = attachStrictCollectors(page);
    await page.setViewportSize({ width: 1280, height: 800 });
    await bootFlightDeck(page);

    // Classic campaign pill is locked before any ROM import; Core is the active campaign.
    const classicPill = page.getByTestId('campaign-mode-classic');
    await expect(classicPill).toHaveClass(/is-locked/);
    await expect(classicPill).toHaveAttribute('aria-label', /import local Fire Shark ROM/i);
    await expect(page.getByTestId('classic-rom-import-btn')).toBeVisible();
    await expect(page.getByTestId('classic-rom-remove-btn')).toHaveCount(0);
    await expect(page.getByTestId('campaign-mode-core')).toHaveClass(/is-active/);
    expect(await readCampaignSnapshot(page)).toEqual({
      screen: 'title',
      campaignMode: 'core',
      classicRomReady: false,
      classicRomTitle: null,
      classicRomStageCount: 0,
      classicRomSpawnCount: 0,
      classicRomError: null,
    });

    // Keyboard focus the Core campaign pill and press Enter: stays on the Flight Deck, no sortie.
    const corePill = page.getByTestId('campaign-mode-core');
    await corePill.focus();
    await expect(corePill).toHaveAttribute('data-focused', 'true');
    await page.keyboard.press('Enter');
    await page.waitForTimeout(400);
    await expect(page.getByTestId('title-screen')).toBeVisible();
    await expect(page.getByTestId(COMBAT_CANVAS)).toHaveCount(0);
    await expect(corePill).toHaveClass(/is-active/);
    expect(await readCampaignSnapshot(page)).toMatchObject({ screen: 'title', campaignMode: 'core' });

    // Keyboard focus the auxiliary IMPORT ROM button and press Enter: it activates ITSELF (opens the
    // file picker) and never forwards to the nav cursor (which still points at a weapon card).
    const importBtn = page.getByTestId('classic-rom-import-btn');
    await importBtn.focus();
    await expect(importBtn).toBeFocused();
    const [chooser] = await Promise.all([page.waitForEvent('filechooser', { timeout: 5_000 }), page.keyboard.press('Enter')]);
    expect(chooser).toBeTruthy();
    await page.waitForTimeout(400);
    await expect(page.getByTestId('title-screen')).toBeVisible();
    await expect(page.getByTestId(COMBAT_CANVAS)).toHaveCount(0);
    expect(await readCampaignSnapshot(page)).toMatchObject({
      screen: 'title',
      campaignMode: 'core',
      classicRomReady: false,
      classicRomError: null,
    });

    collectors.assertClean();
  });

  test('v06-P3: Clean-room synthetic Fire Shark ROM import -> Classic Stage 1 live combat (>= 20 NaN-free frames, VRAM budget) -> Pause -> Abort -> REMOVE ROM re-locks Classic', async ({
    page,
  }) => {
    test.setTimeout(90_000);
    const collectors = attachStrictCollectors(page);
    await page.setViewportSize({ width: 1280, height: 800 });
    await bootFlightDeck(page);

    // Upload the synthesized 512 KiB .md image through the Flight Deck file input.
    const rom = buildSyntheticFireSharkRom();
    expect(rom.byteLength).toBe(512 * 1024);
    await page.getByTestId('classic-rom-file-input').setInputFiles({
      name: 'synthetic-fire-shark.md',
      mimeType: 'application/octet-stream',
      buffer: rom,
    });

    // Classic 10-Stage Campaign unlocks with stage/spawn summary and switches to Classic mode.
    const ready = page.getByTestId('classic-rom-status');
    await expect(ready).toBeVisible({ timeout: 15_000 });
    await expect(ready).toContainText('READY · 10 STAGES');
    await expect(ready).toHaveAttribute('title', 'FIRE SHARK · 10 stages · 3,000 spawns');
    await expect(page.getByTestId('classic-rom-import-btn')).toHaveCount(0);
    await expect(page.getByTestId('classic-rom-remove-btn')).toBeVisible();
    await expect(page.getByTestId('classic-rom-error')).toHaveCount(0);
    await expect(page.getByTestId('campaign-mode-classic')).not.toHaveClass(/is-locked/);
    await expect(page.getByTestId('campaign-mode-classic')).toHaveClass(/is-active/);
    await expect(page.getByTestId('campaign-mode-core')).not.toHaveClass(/is-active/);
    await expect(page.locator('.fs-title-mode-hint')).toContainText('CLASSIC 10 STAGES');
    await assertNoDocumentOverflow(page);
    expect(await readCampaignSnapshot(page)).toEqual({
      screen: 'title',
      campaignMode: 'classic',
      classicRomReady: true,
      classicRomTitle: 'FIRE SHARK',
      classicRomStageCount: 10,
      classicRomSpawnCount: 3000,
      classicRomError: null,
    });

    // Durable: the imported campaign hydrates after a reload; the Classic pill switches modes cleanly.
    await page.reload();
    await page.waitForFunction(() => Boolean(window.__fireSharkerDebug));
    await expect(ready).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId('campaign-mode-classic')).not.toHaveClass(/is-locked/);
    expect(await readCampaignSnapshot(page)).toMatchObject({
      screen: 'title',
      campaignMode: 'core',
      classicRomReady: true,
      classicRomStageCount: 10,
      classicRomSpawnCount: 3000,
    });
    await page.getByTestId('campaign-mode-classic').click();
    await expect(page.getByTestId('campaign-mode-classic')).toHaveClass(/is-active/);
    expect(await readCampaignSnapshot(page)).toMatchObject({ screen: 'title', campaignMode: 'classic' });

    // Launch Classic Stage 1 from the Flight Deck: live CombatFrame mounts with zero exceptions.
    await launchFromFlightDeck(page, 'weapon-wpn_spread');
    const launched = await page.evaluate(() => {
      const s = window.__fireSharkerDebug!.getSnapshot();
      const w = window.__fireSharkerDebug!.getWorldState();
      return {
        screen: s.screen,
        sectorId: s.sectorId,
        sectorName: s.sectorName ?? null,
        sectorIndex: s.sectorIndex,
        timelineSectorId: w?.timeline.sectorId ?? null,
        phase: s.phase,
      };
    });
    expect(launched).toEqual({
      screen: 'combat',
      sectorId: 'classic_s1',
      sectorName: CLASSIC_S1_NAME,
      sectorIndex: 0,
      timelineSectorId: 'classic_s1',
      phase: 'Playing',
    });
    await expect(page.locator('.fs-sector-name')).toHaveText(CLASSIC_S1_NAME);
    await expect(page.locator('[data-testid="hud-banner"][data-banner-kind="sector_start"]')).toContainText(
      CLASSIC_S1_NAME,
    );

    // Steps smoothly for >= 20 frames with zero NaN / Infinity anywhere in the WorldState.
    const sample = await sampleWorldFrames(page, 20);
    expect(sample.elapsedTicks).toBeGreaterThanOrEqual(20);
    expect(sample.frames).toBeGreaterThanOrEqual(20);
    expect(sample.monotonic, 'simulation ticks never regress').toBe(true);
    expect(sample.scannedNodes, 'NaN deep-scan actually traversed the WorldState').toBeGreaterThan(1_000);
    expect(sample.nonFinite, 'zero NaN / Infinity in live Classic WorldState').toEqual([]);
    collectors.assertClean();

    // Atlas VRAM <= 10 MB and total VRAM <= 22 MB on the live Classic stage.
    const diag = await page.evaluate(() => window.__fireSharkerDebug!.getRenderDiagnostics());
    expect(diag.activeSectorId).toBe('classic_s1');
    expect(diag.atlasVramBytes, 'atlas VRAM <= 10 MB').toBeLessThanOrEqual(MAX_ATLAS_VRAM_BYTES);
    expect(diag.totalVramBytes, 'total VRAM <= 22 MB').toBeLessThanOrEqual(MAX_TOTAL_VRAM_BYTES);

    // Pause: Classic Stage 1 name renders cleanly without crashing.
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
        const s = window.__fireSharkerDebug!.getSnapshot();
        return { paused: s.paused, sectorId: s.sectorId, sectorName: s.sectorName ?? null };
      }),
    ).toEqual({ paused: true, sectorId: 'classic_s1', sectorName: CLASSIC_S1_NAME });

    // Abort to Hangar, back to Title: ROM stays imported and Classic stays active.
    await page.getByTestId('pause-abort').click();
    await expect(page.getByTestId('pause-confirm')).toBeVisible({ timeout: 5_000 });
    await page.getByTestId('pause-confirm-yes').click();
    await expect(page.getByTestId('hangar-screen')).toBeVisible({ timeout: 10_000 });
    await page.getByTestId('hangar-back').click();
    await expect(page.getByTestId('title-screen')).toBeVisible({ timeout: 5_000 });
    await expect(ready).toBeVisible();
    await expect(page.getByTestId('campaign-mode-classic')).toHaveClass(/is-active/);
    expect(await readCampaignSnapshot(page)).toMatchObject({ screen: 'title', campaignMode: 'classic' });

    // REMOVE ROM: Classic returns to the locked state and Core mode is active cleanly.
    await page.getByTestId('classic-rom-remove-btn').click();
    await expect(page.getByTestId('classic-rom-import-btn')).toBeVisible({ timeout: 5_000 });
    await expect(page.getByTestId('classic-rom-status')).toHaveCount(0);
    await expect(page.getByTestId('classic-rom-error')).toHaveCount(0);
    await expect(page.getByTestId('campaign-mode-classic')).toHaveClass(/is-locked/);
    await expect(page.getByTestId('campaign-mode-core')).toHaveClass(/is-active/);
    await expect(page.locator('.fs-title-mode-hint')).toContainText('SECTORS 1–6');
    expect(await readCampaignSnapshot(page)).toEqual({
      screen: 'title',
      campaignMode: 'core',
      classicRomReady: false,
      classicRomTitle: null,
      classicRomStageCount: 0,
      classicRomSpawnCount: 0,
      classicRomError: null,
    });

    // Durable removal: Classic stays locked after a reload.
    await page.reload();
    await page.waitForFunction(() => Boolean(window.__fireSharkerDebug));
    await expect(page.getByTestId('classic-rom-import-btn')).toBeVisible();
    await expect(page.getByTestId('campaign-mode-classic')).toHaveClass(/is-locked/);
    expect(await readCampaignSnapshot(page)).toMatchObject({
      screen: 'title',
      campaignMode: 'core',
      classicRomReady: false,
    });

    collectors.assertClean();
  });

  test('v06-P4: Invalid non-ROM uploads show a clear Flight Deck error banner (role=alert), keep Classic locked and never raise page/console errors', async ({
    page,
  }) => {
    const collectors = attachStrictCollectors(page);
    await page.setViewportSize({ width: 1280, height: 800 });
    await bootFlightDeck(page);

    const romInput = page.getByTestId('classic-rom-file-input');
    const errorBanner = page.getByTestId('classic-rom-error');
    const classicPill = page.getByTestId('campaign-mode-classic');

    // 512 KiB of zeros: right size, foreign header.
    await romInput.setInputFiles({
      name: 'zeros.md',
      mimeType: 'application/octet-stream',
      buffer: Buffer.alloc(512 * 1024),
    });
    await expect(errorBanner).toBeVisible({ timeout: 15_000 });
    await expect(errorBanner).toHaveAttribute('role', 'alert');
    await expect(errorBanner).toContainText(/ROM/i);
    await expect(page.getByTestId('classic-rom-status')).toHaveCount(0);
    await expect(page.getByTestId('classic-rom-import-btn')).toBeVisible();
    await expect(classicPill).toHaveClass(/is-locked/);
    await assertInViewport(page, '[data-testid="classic-rom-error"]', 'ROM error banner');
    await assertNoDocumentOverflow(page);
    const afterZeros = await readCampaignSnapshot(page);
    expect(afterZeros).toMatchObject({
      screen: 'title',
      campaignMode: 'core',
      classicRomReady: false,
      classicRomTitle: null,
    });
    expect(afterZeros.classicRomError).toMatch(/ROM/i);

    // Dismiss clears the banner.
    await page.getByTestId('classic-rom-error-dismiss').click();
    await expect(errorBanner).toBeHidden();
    expect((await readCampaignSnapshot(page)).classicRomError).toMatch(/ROM/i);

    // Tiny text file: not a Mega Drive image at all.
    await romInput.setInputFiles({
      name: 'not-a-rom.md',
      mimeType: 'application/octet-stream',
      buffer: Buffer.from('this is definitely not a mega drive rom'),
    });
    await expect(errorBanner).toBeVisible({ timeout: 15_000 });
    await expect(errorBanner).toContainText(/512 KiB|Invalid ROM|Unsupported ROM/i);
    await expect(page.getByTestId('classic-rom-status')).toHaveCount(0);
    await expect(classicPill).toHaveClass(/is-locked/);
    await expect(page.getByTestId('campaign-mode-core')).toHaveClass(/is-active/);
    expect(await readCampaignSnapshot(page)).toMatchObject({
      screen: 'title',
      campaignMode: 'core',
      classicRomReady: false,
    });

    collectors.assertClean();
  });
});
