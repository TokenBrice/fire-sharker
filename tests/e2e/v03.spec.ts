import { test, expect, type Page } from '@playwright/test';
import type { WeaponId } from '../../src/content/types';
import { WEAPON_PLANE_ORDER, WEAPON_PLANES } from '../../src/content/weaponPlanes';
import type { ColorBlindMode } from '../../src/content/saveTypes';
import type { RenderDiagnostics } from '../../src/content/display';

const COMBAT_CANVAS = '[data-testid="playfield-mount"] canvas';
const LOGICAL_PLAYFIELD_W = 270;
const LOGICAL_PLAYFIELD_H = 360;
const FX_SCALE = 256;
// 64x64 crop: the largest airframe (HG-9 Torch Bulwark) is 56x56 at 2x, so 64 leaves a sub-pixel
// wingtip margin on every side of the pinned ship.
const AIRFRAME_PATCH_SIZE = 64;
const PLANE_PIN_X_PX = 135;
const PLANE_PIN_Y_PX = 270;
const PLANE_PIXEL_L1_THRESHOLD = 30;
const PLANE_MIN_DIFF_PIXELS = 120;
const AIR_SHADOW_OFFSET_X = 22;
const AIR_SHADOW_OFFSET_Y = 26;

interface ErrorCollector {
  readonly pageErrors: string[];
  readonly consoleErrors: string[];
  assertClean(): void;
}

interface CanvasPixelAudit {
  readonly width: number;
  readonly height: number;
  readonly distinctColors: number;
  readonly brightPixels: number;
}

interface PatchAudit extends CanvasPixelAudit {
  readonly bytes: readonly number[];
}

function attachErrorCollector(page: Page): ErrorCollector {
  const pageErrors: string[] = [];
  const consoleErrors: string[] = [];
  page.on('pageerror', (err) => pageErrors.push(err.message));
  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      consoleErrors.push(msg.text());
    }
  });
  return {
    pageErrors,
    consoleErrors,
    assertClean(): void {
      expect(pageErrors, 'zero uncaught pageerror exceptions').toEqual([]);
      expect(consoleErrors, 'zero console.error logs').toEqual([]);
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

/**
 * Decodes a compositor-captured PNG screenshot of the WebGL2 playfield canvas so
 * non-blank verification works reliably even with `preserveDrawingBuffer: false`.
 */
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
    // Sample every 2nd pixel across both axes for fast, deterministic full-frame coverage.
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
  expect(audit.brightPixels, `${label} visible foreground pixels`).toBeGreaterThan(50);
  return audit;
}

/**
 * Extracts a `patchSize × patchSize` RGBA pixel patch centered on a normalized
 * playfield coordinate `(normX, normY)` from the live WebGL2 canvas screenshot.
 */
async function captureCanvasPatch(
  page: Page,
  normX: number,
  normY: number,
  patchSize = AIRFRAME_PATCH_SIZE,
): Promise<PatchAudit> {
  const pngBuffer = await page.locator(COMBAT_CANVAS).screenshot();
  const base64 = pngBuffer.toString('base64');
  return page.evaluate(
    async ({ b64, nx, ny, size }): Promise<PatchAudit> => {
      const img = new Image();
      img.src = `data:image/png;base64,${b64}`;
      await img.decode();
      const canvas = document.createElement('canvas');
      canvas.width = img.naturalWidth;
      canvas.height = img.naturalHeight;
      const ctx = canvas.getContext('2d');
      if (!ctx) return { width: 0, height: 0, distinctColors: 0, brightPixels: 0, bytes: [] };
      ctx.drawImage(img, 0, 0);
      const pw = Math.min(size, canvas.width);
      const ph = Math.min(size, canvas.height);
      const cx = Math.round(nx * canvas.width);
      const cy = Math.round(ny * canvas.height);
      const sx = Math.max(0, Math.min(canvas.width - pw, cx - Math.floor(pw / 2)));
      const sy = Math.max(0, Math.min(canvas.height - ph, cy - Math.floor(ph / 2)));
      const { data } = ctx.getImageData(sx, sy, pw, ph);
      const colors = new Set<number>();
      let brightPixels = 0;
      for (let i = 0; i < data.length; i += 4) {
        const r = data[i] ?? 0;
        const g = data[i + 1] ?? 0;
        const b = data[i + 2] ?? 0;
        const a = data[i + 3] ?? 0;
        if (a === 0) continue;
        colors.add((r << 16) | (g << 8) | b);
        if (r >= 48 || g >= 48 || b >= 48) brightPixels += 1;
      }
      return {
        width: pw,
        height: ph,
        distinctColors: colors.size,
        brightPixels,
        bytes: Array.from(data),
      };
    },
    { b64: base64, nx: normX, ny: normY, size: patchSize },
  );
}

function countDistinctPixels(
  a: readonly number[],
  b: readonly number[],
  l1Threshold = PLANE_PIXEL_L1_THRESHOLD,
): number {
  const pixelCount = Math.floor(Math.min(a.length, b.length) / 4);
  let distinct = 0;
  for (let p = 0; p < pixelCount; p++) {
    const i = p * 4;
    const dr = Math.abs((a[i] ?? 0) - (b[i] ?? 0));
    const dg = Math.abs((a[i + 1] ?? 0) - (b[i + 1] ?? 0));
    const db = Math.abs((a[i + 2] ?? 0) - (b[i + 2] ?? 0));
    if (dr + dg + db >= l1Threshold) {
      distinct += 1;
    }
  }
  return distinct;
}

async function getDiagnostics(page: Page): Promise<RenderDiagnostics> {
  return page.evaluate(() => window.__FIRE_SHARKER__!.getRenderDiagnostics());
}

interface PlayfieldPresentation {
  readonly scale: number;
  readonly cssW: number;
  readonly cssH: number;
  readonly backW: number;
  readonly backH: number;
  readonly rendering: string;
}

/** `data-scale` (screen px per logical px), canvas CSS box, backbuffer size and CSS image-rendering. */
async function getPlayfieldPresentation(page: Page): Promise<PlayfieldPresentation> {
  return page.evaluate(() => {
    const mount = document.querySelector<HTMLElement>('[data-testid="playfield-mount"]')!;
    const canvas = mount.querySelector('canvas')!;
    const r = canvas.getBoundingClientRect();
    return {
      scale: Number(mount.dataset['scale']),
      cssW: Math.round(r.width),
      cssH: Math.round(r.height),
      backW: canvas.width,
      backH: canvas.height,
      rendering: canvas.style.imageRendering,
    };
  });
}

/**
 * Clicks a `SettingsPanel` row until its `.fs-setting-value` label matches
 * `expectedLabel` (case-insensitive). Bounded to avoid infinite loops.
 */
async function cycleSettingRowTo(page: Page, rowTestId: string, expectedLabel: string): Promise<void> {
  const row = page.getByTestId(rowTestId);
  const valueEl = row.locator('.fs-setting-value');
  await expect(row).toBeVisible();
  const target = expectedLabel.trim().toUpperCase();
  for (let attempt = 0; attempt < 8; attempt++) {
    const current = (await valueEl.innerText()).trim().toUpperCase();
    if (current === target) return;
    await row.click();
    await waitForLayoutFrames(page, 1);
  }
  await expect(valueEl).toHaveText(target, { ignoreCase: true });
}

test.describe('v0.3 Visual, Shader, Weapon-Bound Plane, CVD & Persistence Gates', () => {
  test('v03-G1: Organic Gorge, Shark Fire, HUD Swap Cue & Multi-Resolution Fit (1280x720 & 1920x1080)', async ({
    page,
    browserName,
  }) => {
    test.skip(browserName !== 'chromium', 'v0.3 visual & shader gates run in Chromium WebGL2');
    const errors = attachErrorCollector(page);

    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto('/?debug=1&graphics=high');
    await page.waitForFunction(() => Boolean(window.__FIRE_SHARKER__));

    await page.evaluate(() => {
      window.__FIRE_SHARKER__!.startDirectCombat({
        mode: 'solo',
        weapon: 'wpn_flame',
        startWeaponLevel: 4,
        seed: 0x301,
        graphicsQuality: 'high',
      });
    });
    await page.waitForSelector(COMBAT_CANVAS, { timeout: 10_000 });

    // Hold primary fire so Lv 4 Shark Fire plumes roar over the organic gorge and drive dynamic lights.
    await page.evaluate(() => {
      window.__FIRE_SHARKER__!.dispatchTestKey('KeyZ', true);
    });

    await page.waitForFunction(
      () => {
        const dbg = window.__FIRE_SHARKER__;
        const w = dbg?.getWorld();
        if (!dbg || !w || w.tick < 30) return false;
        const hasFlame = w.pools.playerShots.some((s) => s.active && s.weaponId === 'wpn_flame');
        const diag = dbg.getRenderDiagnostics();
        return hasFlame && diag.activeLights > 0;
      },
      undefined,
      { timeout: 12_000 },
    );
    await waitForLayoutFrames(page, 3);

    // v0.8 'auto' policy: zero vertical chrome lets 720p land on exactly 2× logical (the native 540×720
    // backbuffer, pixelated), so no present pass is needed.
    const diag720 = await getDiagnostics(page);
    expect(diag720.effectiveQuality).toBe('high');
    expect(diag720.shaderFallback).toBe(false);
    expect(diag720.activeLights).toBeGreaterThan(0);
    expect(diag720.displayScaleMode).toBe('auto');
    expect(diag720.presentPassActive).toBe(false);
    expect(await getPlayfieldPresentation(page)).toEqual({
      scale: 2,
      cssW: 540,
      cssH: 720,
      backW: 540,
      backH: 720,
      rendering: 'pixelated',
    });
    await assertNoDocumentOverflow(page);
    await auditWebglCanvas(page, 'v03-G1 @ 1280x720');

    // Single-weapon HUD: no SWAP cue or secondary weapon badge rendered.
    await expect(page.getByTestId('hud-swap-cue-p1')).toHaveCount(0);
    await expect(page.getByTestId('hud-loadout-p1')).not.toContainText('NO SECONDARY');

    await page.screenshot({ path: 'test-results/v03-gorge-flame-1280x720.png' });

    // Keep P1 invulnerable during the deterministic capture sequence.
    await page.evaluate(() => {
      const p1 = window.__FIRE_SHARKER__?.getWorld()?.players[0];
      if (p1) p1.iFrames = 600;
    });

    // Resize to 1920x1080: 3× logical (810×1080 = 1.5× backbuffer) via the sharp-bilinear present pass.
    await page.setViewportSize({ width: 1920, height: 1080 });
    await waitForLayoutFrames(page, 4);
    await page.waitForFunction(
      () => {
        const dbg = window.__FIRE_SHARKER__;
        if (!dbg) return false;
        const diag = dbg.getRenderDiagnostics();
        return diag.presentPassActive && diag.activeLights > 0;
      },
      undefined,
      { timeout: 10_000 },
    );

    const diag1080 = await getDiagnostics(page);
    expect(diag1080.effectiveQuality).toBe('high');
    expect(diag1080.shaderFallback).toBe(false);
    expect(diag1080.activeLights).toBeGreaterThan(0);
    expect(diag1080.presentPassActive).toBe(true);
    expect(await getPlayfieldPresentation(page)).toEqual({
      scale: 3,
      cssW: 810,
      cssH: 1080,
      backW: 810,
      backH: 1080,
      rendering: 'auto',
    });
    await assertNoDocumentOverflow(page);
    await auditWebglCanvas(page, 'v03-G1 @ 1920x1080');

    // Clear iFrames right before capture so P1 renders at crisp 1.0 opacity (no blink frame).
    await page.evaluate(() => {
      const p1 = window.__FIRE_SHARKER__?.getWorld()?.players[0];
      if (p1) {
        p1.iFrames = 0;
        p1.shieldCharges = 2;
      }
    });
    await waitForLayoutFrames(page, 1);

    await page.screenshot({ path: 'test-results/v03-gorge-flame-1920x1080.png' });

    await page.evaluate(() => {
      window.__FIRE_SHARKER__!.dispatchTestKey('KeyZ', false);
    });
    await waitForLayoutFrames(page, 2);

    errors.assertClean();
  });

  test('v03-G2: Boss Colossus, Emerald Beam, Air Shadow Over Deck & ARMOR BROKEN! Molten Reactor (1280x720 & 1920x1080)', async ({
    page,
    browserName,
  }) => {
    test.skip(browserName !== 'chromium', 'v0.3 visual & shader gates run in Chromium WebGL2');
    test.setTimeout(90_000);
    const errors = attachErrorCollector(page);

    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto('/?debug=1&graphics=high');
    await page.waitForFunction(() => Boolean(window.__FIRE_SHARKER__));

    await page.evaluate(() => {
      window.__FIRE_SHARKER__!.startDirectCombat({
        mode: 'solo',
        weapon: 'wpn_beam',
        startWeaponLevel: 4,
        seed: 0x302,
        segmentIndex: 7,
        graphicsQuality: 'high',
      });
    });
    await page.waitForSelector(COMBAT_CANVAS, { timeout: 10_000 });

    // Wait for Boss Colossus entry to finish so all 4 turrets & core are live on L2a.
    await page.waitForFunction(
      () => {
        const w = window.__FIRE_SHARKER__?.getWorld();
        return Boolean(w && w.boss.active && w.boss.entryRemainingTicks === 0);
      },
      undefined,
      { timeout: 15_000 },
    );

    // Position P1 upper-left of Boss so P1's (+22, +26) L2b_AirShadows silhouette glides squarely
    // onto the central Colossus armor deck at (boss.x, boss.y - 10) while clearing turret_rl's
    // (-24, -16, r=12) hitbox so all 5 Lv 4 Emerald Beam lanes stream cleanly from P1's nose.
    const prepareBossBeamAndLights = async (): Promise<void> => {
      await page.evaluate(
        ({ fxScale }) => {
          const dbg = window.__FIRE_SHARKER__!;
          const w = dbg.getWorld()!;
          const p1 = w.players[0];
          p1.x = p1.prevX = w.boss.x - 22 * fxScale;
          p1.y = p1.prevY = w.boss.y - 36 * fxScale;
          p1.iFrames = 180;
          p1.shieldCharges = 2;
          dbg.dispatchTestKey('KeyZ', true);
        },
        { fxScale: FX_SCALE },
      );
      await page.waitForFunction(
        () => {
          const dbg = window.__FIRE_SHARKER__;
          const w = dbg?.getWorld();
          if (!dbg || !w) return false;
          const hasBeam = w.pools.playerShots.some((s) => s.active && s.weaponId === 'wpn_beam');
          return hasBeam && dbg.getRenderDiagnostics().activeLights > 0;
        },
        undefined,
        { timeout: 10_000 },
      );
      await waitForLayoutFrames(page, 2);
    };

    // Re-pin P1 cleanly right before capture, clear iFrames (with 2 shield charges) so P1 is full 1.0
    // opacity on the captured frame, wait 1 rAF, and programmatically verify air-shadow deck overlap + beam fire.
    const pinAndAssertBossDeckShadow = async (label: string): Promise<void> => {
      await page.evaluate(
        ({ fxScale }) => {
          const dbg = window.__FIRE_SHARKER__!;
          const w = dbg.getWorld()!;
          const p1 = w.players[0];
          const boss = w.boss;
          p1.x = p1.prevX = boss.x - 22 * fxScale;
          p1.y = p1.prevY = boss.y - 36 * fxScale;
          p1.iFrames = 0;
          p1.shieldCharges = 2;
          dbg.dispatchTestKey('KeyZ', true);
        },
        { fxScale: FX_SCALE },
      );
      await waitForLayoutFrames(page, 1);

      const shadowState = await page.evaluate(
        ({ fxScale, offX, offY }) => {
          const w = window.__FIRE_SHARKER__!.getWorld()!;
          const p1 = w.players[0];
          const boss = w.boss;
          const p1X = p1.x / fxScale;
          const p1Y = p1.y / fxScale;
          const bossX = boss.x / fxScale;
          const bossY = boss.y / fxScale;
          const shadowX = p1X + offX;
          const shadowY = p1Y + offY;
          const beamShotCount = w.pools.playerShots.filter((s) => s.active && s.weaponId === 'wpn_beam').length;
          return {
            p1X,
            p1Y,
            bossX,
            bossY,
            shadowX,
            shadowY,
            beamShotCount,
          };
        },
        { fxScale: FX_SCALE, offX: AIR_SHADOW_OFFSET_X, offY: AIR_SHADOW_OFFSET_Y },
      );

      expect(
        Math.abs(shadowState.shadowX - shadowState.bossX) <= 58 &&
          Math.abs(shadowState.shadowY - shadowState.bossY) <= 38,
        `${label} air shadow (${shadowState.shadowX.toFixed(1)}, ${shadowState.shadowY.toFixed(1)}) must overlap Boss deck (${shadowState.bossX.toFixed(1)}, ${shadowState.bossY.toFixed(1)})`,
      ).toBe(true);
      expect(shadowState.beamShotCount, `${label} active Emerald Beam shots`).toBeGreaterThan(0);
    };

    await prepareBossBeamAndLights();
    const diag720 = await getDiagnostics(page);
    expect(diag720.effectiveQuality).toBe('high');
    expect(diag720.activeLights).toBeGreaterThan(0);
    expect(diag720.shaderFallback).toBe(false);
    await assertNoDocumentOverflow(page);
    await auditWebglCanvas(page, 'v03-G2 Boss beam shadow @ 1280x720');
    await pinAndAssertBossDeckShadow('v03-G2 @ 1280x720');
    await page.screenshot({ path: 'test-results/v03-boss-beam-shadow-1280x720.png' });

    // Capture the same Boss shadow + Emerald Beam showcase at 1920x1080.
    await page.setViewportSize({ width: 1920, height: 1080 });
    await waitForLayoutFrames(page, 3);
    await prepareBossBeamAndLights();
    const diag1080 = await getDiagnostics(page);
    expect(diag1080.effectiveQuality).toBe('high');
    expect(diag1080.activeLights).toBeGreaterThan(0);
    expect(diag1080.shaderFallback).toBe(false);
    await assertNoDocumentOverflow(page);
    await auditWebglCanvas(page, 'v03-G2 Boss beam shadow @ 1920x1080');
    await pinAndAssertBossDeckShadow('v03-G2 @ 1920x1080');
    await page.screenshot({ path: 'test-results/v03-boss-beam-shadow-1920x1080.png' });

    // Return to 1280x720, dismantle all 4 Boss turrets + damage core to 35% HP -> ARMOR BROKEN!
    await page.setViewportSize({ width: 1280, height: 720 });
    await waitForLayoutFrames(page, 3);

    await page.evaluate(() => {
      const dbg = window.__FIRE_SHARKER__!;
      dbg.dispatchTestKey('KeyZ', false);
      const w = dbg.getWorld()!;
      const boss = w.boss;
      for (const slot of w.pools.enemies) {
        if (!slot.active || slot.bossPartId === null) continue;
        if (slot.uid === boss.coreUid) {
          slot.hpSub = Math.max(1, Math.round(slot.maxHpSub * 0.35));
        } else {
          slot.hpSub = 0;
        }
      }
      const p1 = w.players[0];
      p1.x = boss.x;
      p1.y = Math.min(312 * 256, boss.y + 145 * 256);
      p1.prevX = p1.x;
      p1.prevY = p1.y;
      p1.iFrames = 240;
    });

    // S1's rear tender turrets unfold at Phase 2 (`activeFromPhase: 1`): wait for them to spawn, then break them.
    await page.waitForFunction(
      () => {
        const w = window.__FIRE_SHARKER__?.getWorld();
        return Boolean(w && w.boss.active && w.boss.phaseIndex >= 1);
      },
      undefined,
      { timeout: 10_000 },
    );

    const dismantleStartTick = await page.evaluate(() => {
      const dbg = window.__FIRE_SHARKER__!;
      const w = dbg.getWorld()!;
      const boss = w.boss;
      for (const slot of w.pools.enemies) {
        if (!slot.active || slot.bossPartId === null || slot.uid === boss.coreUid) continue;
        slot.hpSub = 0;
      }
      w.players[0].iFrames = 240;
      return w.tick;
    });

    // Wait for all 4 hardpoints to settle destroyed and the 24-tick blast shutter retraction to expose
    // the glowing molten reactor core while Phase 3 danmaku fires.
    await page.waitForFunction(
      (startTick) => {
        const dbg = window.__FIRE_SHARKER__;
        const w = dbg?.getWorld();
        const snap = dbg?.getHud();
        if (!dbg || !w || !snap) return false;
        return (
          w.boss.active &&
          w.boss.destroyedHardpoints >= 4 &&
          snap.boss.armorActive === false &&
          w.tick >= startTick + 28 &&
          dbg.getRenderDiagnostics().activeLights > 0
        );
      },
      dismantleStartTick,
      { timeout: 12_000 },
    );
    await waitForLayoutFrames(page, 2);

    const armorBadge = page.getByTestId('boss-armor');
    await expect(armorBadge).toBeVisible();
    await expect(armorBadge).toHaveText(/ARMOR BROKEN!/i);
    await expect(armorBadge).toHaveClass(/\bfs-boss-armor-broken\b/);

    // Verify computed opacity stays strictly '1' across both halves of the 0.8s stepped pulse.
    const opacityFirst = await armorBadge.evaluate((el) => window.getComputedStyle(el).opacity);
    expect(opacityFirst).toBe('1');
    await page.waitForTimeout(450);
    const opacitySecond = await armorBadge.evaluate((el) => window.getComputedStyle(el).opacity);
    expect(opacitySecond).toBe('1');

    // Capture on a non-blink tick so P1 renders at full alpha alongside the molten Boss reactor.
    await page.waitForFunction(
      () => {
        const w = window.__FIRE_SHARKER__?.getWorld();
        return Boolean(w && ((w.tick >> 2) & 1) === 0);
      },
      undefined,
      { timeout: 5_000 },
    );
    await waitForLayoutFrames(page, 1);

    const diagBroken = await getDiagnostics(page);
    expect(diagBroken.activeLights).toBeGreaterThan(0);
    expect(diagBroken.shaderFallback).toBe(false);
    await assertNoDocumentOverflow(page);
    await auditWebglCanvas(page, 'v03-G2 Boss armor broken @ 1280x720');
    await page.screenshot({ path: 'test-results/v03-boss-armor-broken-1280x720.png' });

    errors.assertClean();
  });

  test('v03-G3: All 5 Distinct Weapon-Bound Planes at Fixed Pose (1280x720)', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'v0.3 visual & shader gates run in Chromium WebGL2');
    const errors = attachErrorCollector(page);

    // Picking the weapon IS picking the plane: every plane has its own chassis sprite + callsign.
    const planes: ReadonlyArray<{
      readonly id: WeaponId;
      readonly shortName: string;
      readonly callsign: string;
    }> = WEAPON_PLANE_ORDER.map((id) => ({
      id,
      shortName: WEAPON_PLANES[id].shortKey,
      callsign: WEAPON_PLANES[id].callsign.toUpperCase(),
    }));
    expect(planes).toHaveLength(5);

    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto('/?debug=1&graphics=high');
    await page.waitForFunction(() => Boolean(window.__FIRE_SHARKER__));

    const patches = new Map<string, PatchAudit>();

    for (const plane of planes) {
      await page.evaluate((weapon) => {
        window.__FIRE_SHARKER__!.startDirectCombat({
          mode: 'solo',
          weapon,
          startWeaponLevel: 4,
          seed: 0x303,
          graphicsQuality: 'high',
        });
      }, plane.id);
      await page.waitForSelector(COMBAT_CANVAS, { timeout: 10_000 });

      // Wait for combat to be active (tick >= 16) before pinning P1 to identical screen coordinates.
      await page.waitForFunction(
        (expectedPlane) => {
          const snap = window.__FIRE_SHARKER__?.getHud();
          const w = window.__FIRE_SHARKER__?.getWorld();
          return (
            snap !== undefined &&
            w !== null &&
            w !== undefined &&
            snap.screen === 'combat' &&
            snap.pilots[0].weaponId === expectedPlane &&
            w.tick >= 16
          );
        },
        plane.id,
        { timeout: 10_000 },
      );

      // Assert HUD pilot panel renders the exact active plane callsign.
      const hudPlane = page.getByTestId('hud-plane-p1');
      await expect(hudPlane).toBeVisible();
      await expect(hudPlane).toHaveText(plane.callsign);

      const diag = await getDiagnostics(page);
      expect(diag.effectiveQuality).toBe('high');
      expect(diag.shaderFallback).toBe(false);
      await assertNoDocumentOverflow(page);

      // Pin P1 to the exact same logical coordinates (135, 270) with iFrames = 0 and normalize
      // background scroll + active entities/shots so neither scrolling terrain nor autofire phase
      // can create false pixel diffs inside the 64x64 ship-centered crop.
      await page.evaluate(
        ({ pinX, pinY, fxScale }) => {
          const w = window.__FIRE_SHARKER__!.getWorld()!;
          w.timeline.takeoffTicksRemaining = 0;
          const p1 = w.players[0];
          p1.x = p1.prevX = pinX * fxScale;
          p1.y = p1.prevY = pinY * fxScale;
          p1.iFrames = 0;
          p1.autofireEnabled = false;
          w.timeline.totalScrollPxFx = 0;
          for (const s of w.pools.playerShots) s.active = false;
          for (const e of w.pools.enemies) e.active = false;
          for (const b of w.pools.enemyBullets) b.active = false;
        },
        { pinX: PLANE_PIN_X_PX, pinY: PLANE_PIN_Y_PX, fxScale: FX_SCALE },
      );
      await waitForLayoutFrames(page, 1);

      const patch = await captureCanvasPatch(
        page,
        PLANE_PIN_X_PX / LOGICAL_PLAYFIELD_W,
        PLANE_PIN_Y_PX / LOGICAL_PLAYFIELD_H,
        AIRFRAME_PATCH_SIZE,
      );
      expect(patch.width, `${plane.shortName} patch width`).toBe(AIRFRAME_PATCH_SIZE);
      expect(patch.height, `${plane.shortName} patch height`).toBe(AIRFRAME_PATCH_SIZE);
      expect(patch.distinctColors, `${plane.shortName} patch colors`).toBeGreaterThanOrEqual(6);
      expect(patch.brightPixels, `${plane.shortName} patch bright pixels`).toBeGreaterThan(20);
      patches.set(plane.shortName, patch);

      await page.screenshot({ path: `test-results/v03-plane-${plane.shortName}-1280x720.png` });
    }

    // Confirm ALL 5 planes produce substantially distinct 64x64 ship-centered crops
    // (>= 120 distinct pixels with |ΔR|+|ΔG|+|ΔB| >= 30 for every pair).
    for (let i = 0; i < planes.length; i++) {
      for (let j = i + 1; j < planes.length; j++) {
        const a = planes[i]!;
        const b = planes[j]!;
        const patchA = patches.get(a.shortName)!;
        const patchB = patches.get(b.shortName)!;
        const diffPixels = countDistinctPixels(patchA.bytes, patchB.bytes, PLANE_PIXEL_L1_THRESHOLD);
        expect(
          diffPixels,
          `pairwise distinct pixels (|ΔR|+|ΔG|+|ΔB| >= ${PLANE_PIXEL_L1_THRESHOLD}) in ${AIRFRAME_PATCH_SIZE}x${AIRFRAME_PATCH_SIZE} crop (${a.shortName} vs ${b.shortName})`,
        ).toBeGreaterThanOrEqual(PLANE_MIN_DIFF_PIXELS);
      }
    }

    errors.assertClean();
  });

  test('v03-G4: Default Auto->Balanced SwiftShader Cap, Graphics/Scaling Persistence & URL Precedence, and All 4 CVD/HC Modes Over Live Boss (1280x720)', async ({
    page,
    browserName,
  }) => {
    test.skip(browserName !== 'chromium', 'v0.3 visual & shader gates run in Chromium WebGL2');
    test.setTimeout(120_000);
    const errors = attachErrorCollector(page);
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'getGamepads', { value: () => [], configurable: true });
    });

    // 1. Default 'auto' without ?graphics= override: confirm SwiftShader unconditionally caps to 'balanced' (<= 8 lights).
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto('/?debug=1');
    await page.waitForFunction(() => Boolean(window.__FIRE_SHARKER__));

    await page.evaluate(() => {
      window.__FIRE_SHARKER__!.startDirectCombat({
        mode: 'solo',
        weapon: 'wpn_spread',
        startWeaponLevel: 4,
        seed: 0x304,
        segmentIndex: 7,
      });
    });
    await page.waitForSelector(COMBAT_CANVAS, { timeout: 10_000 });
    await page.waitForFunction(
      () => {
        const w = window.__FIRE_SHARKER__?.getWorld();
        return Boolean(w && w.boss.active && w.boss.entryRemainingTicks === 0);
      },
      undefined,
      { timeout: 15_000 },
    );
    await waitForLayoutFrames(page, 3);

    const defaultDiag = await getDiagnostics(page);
    expect(defaultDiag.requestedQuality).toBe('auto');
    expect(defaultDiag.isSoftwareWebGL).toBe(true);
    expect(defaultDiag.effectiveQuality).toBe('balanced');
    expect(defaultDiag.activeLights).toBeLessThanOrEqual(8);
    expect(defaultDiag.shaderFallback).toBe(false);
    await assertNoDocumentOverflow(page);
    await auditWebglCanvas(page, 'v03-G4 default auto/balanced Boss');
    await page.screenshot({ path: 'test-results/v03-default-balanced-1280x720.png' });

    // 2. Open Pause settings, switch GRAPHICS -> RETRO and SCALING -> INTEGER, reload & verify persistence.
    await page.getByTestId('btn-pause').click();
    await expect(page.getByTestId('pause-overlay')).toBeVisible({ timeout: 5_000 });
    await cycleSettingRowTo(page, 'pause-graphics', 'RETRO');
    await cycleSettingRowTo(page, 'pause-scaling', 'INTEGER');

    const preReloadSettings = await page.evaluate(() => window.__FIRE_SHARKER__!.getHud().profileV4.settings);
    expect(preReloadSettings.graphicsQuality).toBe('retro');
    expect(preReloadSettings.displayScaleMode).toBe('integer');

    // Flush queued IndexedDB ProfileSaveV4 persistence cleanly before reloading.
    await page.evaluate(() => window.__FIRE_SHARKER__!.getPersistedProfile());
    await page.reload();
    await page.waitForFunction(() => Boolean(window.__FIRE_SHARKER__));
    await expect(page.getByTestId('title-screen')).toBeVisible();

    // Verify persisted settings in Title Options UI.
    await page.getByTestId('open-options').click();
    await expect(page.getByTestId('options-overlay')).toBeVisible();
    await expect(page.locator('[data-testid="options-graphics"] .fs-setting-value')).toHaveText('RETRO');
    await expect(page.locator('[data-testid="options-scaling"] .fs-setting-value')).toHaveText('INTEGER');
    await page.getByTestId('options-close').click();
    await expect(page.getByTestId('options-overlay')).toBeHidden();

    // Launch combat without overrides and verify getRenderDiagnostics() reflects persisted RETRO + INTEGER.
    await page.evaluate(() => {
      window.__FIRE_SHARKER__!.startDirectCombat({
        mode: 'solo',
        weapon: 'wpn_spread',
        startWeaponLevel: 4,
        seed: 0x304,
      });
    });
    await page.waitForSelector(COMBAT_CANVAS, { timeout: 10_000 });
    await waitForLayoutFrames(page, 3);

    const retroDiag = await getDiagnostics(page);
    expect(retroDiag.requestedQuality).toBe('retro');
    expect(retroDiag.effectiveQuality).toBe('retro');
    expect(retroDiag.displayScaleMode).toBe('integer');
    expect(retroDiag.presentPassActive).toBe(false);
    expect(retroDiag.shaderFallback).toBe(false);

    // 2b. Verify conflicting URL override (?graphics=high) takes precedence over persisted 'retro',
    // and that changing GRAPHICS via Pause Settings clears the URL override.
    await page.goto('/?debug=1&graphics=high');
    await page.waitForFunction(() => {
      const dbg = window.__FIRE_SHARKER__;
      return Boolean(dbg && dbg.getHud().profileV4.settings.graphicsQuality === 'retro');
    });

    await page.evaluate(() => {
      window.__FIRE_SHARKER__!.startDirectCombat({
        mode: 'solo',
        weapon: 'wpn_spread',
        startWeaponLevel: 4,
        seed: 0x304,
      });
    });
    await page.waitForSelector(COMBAT_CANVAS, { timeout: 10_000 });
    await waitForLayoutFrames(page, 3);

    const urlOverrideDiag = await getDiagnostics(page);
    expect(urlOverrideDiag.requestedQuality).toBe('high');
    expect(urlOverrideDiag.effectiveQuality).toBe('high');
    expect(urlOverrideDiag.shaderFallback).toBe(false);
    const savedDuringUrlOverride = await page.evaluate(
      () => window.__FIRE_SHARKER__!.getHud().profileV4.settings.graphicsQuality,
    );
    expect(savedDuringUrlOverride).toBe('retro');

    // Explicitly switch GRAPHICS -> BALANCED in Pause Settings; verify URL override is cleared.
    await page.getByTestId('btn-pause').click();
    await expect(page.getByTestId('pause-overlay')).toBeVisible({ timeout: 5_000 });
    await cycleSettingRowTo(page, 'pause-graphics', 'BALANCED');
    await page.getByTestId('pause-resume').click();
    await expect(page.getByTestId('pause-overlay')).toBeHidden({ timeout: 5_000 });
    await waitForLayoutFrames(page, 3);

    const clearedOverrideDiag = await getDiagnostics(page);
    expect(clearedOverrideDiag.requestedQuality).toBe('balanced');
    expect(clearedOverrideDiag.effectiveQuality).toBe('balanced');
    expect(clearedOverrideDiag.activeLights).toBeLessThanOrEqual(8);
    expect(clearedOverrideDiag.shaderFallback).toBe(false);

    // Restore GRAPHICS -> HIGH and SCALING -> AUTO (the v0.8 default) via Pause settings.
    await page.getByTestId('btn-pause').click();
    await expect(page.getByTestId('pause-overlay')).toBeVisible({ timeout: 5_000 });
    await cycleSettingRowTo(page, 'pause-graphics', 'HIGH');
    await cycleSettingRowTo(page, 'pause-scaling', 'AUTO');
    const restoredSettings = await page.evaluate(() => window.__FIRE_SHARKER__!.getHud().profileV4.settings);
    expect(restoredSettings.graphicsQuality).toBe('high');
    expect(restoredSettings.displayScaleMode).toBe('auto');
    await page.waitForTimeout(250);
    await page.getByTestId('pause-resume').click();
    await expect(page.getByTestId('pause-overlay')).toBeHidden({ timeout: 5_000 });

    // 3. Cycle ALL 4 accessibility modes over live Boss combat (?debug=1&graphics=high).
    await page.goto('/?debug=1&graphics=high');
    await page.waitForFunction(() => Boolean(window.__FIRE_SHARKER__));

    await page.evaluate(() => {
      window.__FIRE_SHARKER__!.startDirectCombat({
        mode: 'solo',
        weapon: 'wpn_beam',
        startWeaponLevel: 4,
        seed: 0x305,
        segmentIndex: 7,
        graphicsQuality: 'high',
      });
    });
    await page.waitForSelector(COMBAT_CANVAS, { timeout: 10_000 });

    await page.waitForFunction(
      () => {
        const w = window.__FIRE_SHARKER__?.getWorld();
        if (!w || !w.boss.active || w.boss.entryRemainingTicks > 0) return false;
        const liveBullets = w.pools.enemyBullets.filter((b) => b.active).length;
        return liveBullets >= 5;
      },
      undefined,
      { timeout: 15_000 },
    );

    const cvdModes: ReadonlyArray<{
      readonly mode: ColorBlindMode;
      readonly label: string;
      readonly screenshotPath: string | null;
    }> = [
      { mode: 'deuteranopia', label: 'DEUTERANOPIA', screenshotPath: 'test-results/v03-boss-deuteranopia-1280x720.png' },
      { mode: 'protanopia', label: 'PROTANOPIA', screenshotPath: null },
      { mode: 'tritanopia', label: 'TRITANOPIA', screenshotPath: null },
      { mode: 'high_contrast', label: 'HIGH CONTRAST', screenshotPath: 'test-results/v03-boss-highcontrast-1280x720.png' },
    ];

    for (const entry of cvdModes) {
      await page.getByTestId('btn-pause').click();
      await expect(page.getByTestId('pause-overlay')).toBeVisible({ timeout: 5_000 });
      await cycleSettingRowTo(page, 'pause-colorblind', entry.label);

      const appliedMode = await page.evaluate(
        () => window.__FIRE_SHARKER__!.getHud().profileV4.settings.colorBlindMode,
      );
      expect(appliedMode).toBe(entry.mode);

      await page.getByTestId('pause-resume').click();
      await expect(page.getByTestId('pause-overlay')).toBeHidden({ timeout: 5_000 });

      // Keep P1 safe & fire Emerald Beam briefly so shaders + lighting + CVD matrices render over live Boss.
      await page.evaluate(() => {
        const dbg = window.__FIRE_SHARKER__!;
        const w = dbg.getWorld()!;
        w.players[0].iFrames = 180;
        dbg.dispatchTestKey('KeyZ', true);
      });
      await page.waitForFunction(
        () => {
          const w = window.__FIRE_SHARKER__?.getWorld();
          return Boolean(w && ((w.tick >> 2) & 1) === 0);
        },
        undefined,
        { timeout: 5_000 },
      );
      await waitForLayoutFrames(page, 3);

      const modeDiag = await getDiagnostics(page);
      expect(modeDiag.effectiveQuality).toBe('high');
      expect(modeDiag.shaderFallback).toBe(false);
      await assertNoDocumentOverflow(page);
      await auditWebglCanvas(page, `v03-G4 Boss CVD ${entry.mode}`);

      if (entry.screenshotPath !== null) {
        await page.screenshot({ path: entry.screenshotPath });
      }

      await page.evaluate(() => {
        window.__FIRE_SHARKER__!.dispatchTestKey('KeyZ', false);
      });
    }

    errors.assertClean();
  });

  test('v08-P0.5: presentation policy table at every listed viewport on software WebGL (default auto -> balanced)', async ({
    page,
    browserName,
  }) => {
    test.skip(browserName !== 'chromium', 'presentation gates run in Chromium WebGL2 (SwiftShader)');
    test.setTimeout(90_000);
    const errors = attachErrorCollector(page);

    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto('/?debug=1');
    await page.waitForFunction(() => Boolean(window.__FIRE_SHARKER__));
    await page.evaluate(() => {
      window.__FIRE_SHARKER__!.startDirectCombat({
        mode: 'solo',
        weapon: 'wpn_spread',
        startWeaponLevel: 2,
        seed: 0x308,
      });
    });
    await page.waitForSelector(COMBAT_CANVAS, { timeout: 10_000 });

    // IMPLEMENTATION_PLAN_V0.8 §4: [viewport, logical scale]. Zero vertical chrome: available height = viewport.
    const table: readonly (readonly [w: number, h: number, scale: number])[] = [
      [1280, 720, 2],
      [1366, 768, 2],
      [1280, 800, 2],
      [1600, 900, 2.5],
      [1920, 1008, 2.8],
      [1920, 1080, 3],
      [2560, 1440, 4],
      [3840, 2160, 6],
    ];
    for (const [w, h, scale] of table) {
      await page.setViewportSize({ width: w, height: h });
      await page.waitForFunction(
        (expected) => Number(document.querySelector<HTMLElement>('[data-testid="playfield-mount"]')?.dataset['scale']) === expected,
        scale,
        { timeout: 5_000 },
      );
      await waitForLayoutFrames(page, 3);
      const diag = await getDiagnostics(page);
      expect(diag.displayScaleMode, `${w}x${h}`).toBe('auto');
      expect(diag.isSoftwareWebGL, `${w}x${h}`).toBe(true);
      expect(diag.effectiveQuality, `${w}x${h}`).toBe('balanced');
      expect(diag.presentPassActive, `${w}x${h} balanced software: no extra present blit`).toBe(false);
      const pres = await getPlayfieldPresentation(page);
      expect([pres.cssW, pres.cssH], `${w}x${h} playfield size`).toEqual([Math.round(270 * scale), Math.round(360 * scale)]);
      // Whole logical scales (including 3× = 1.5× backbuffer) are never bilinear-scaled by CSS.
      expect(pres.rendering, `${w}x${h} CSS scaling`).toBe(Number.isInteger(scale) ? 'pixelated' : 'auto');
      await assertNoDocumentOverflow(page);
    }

    errors.assertClean();
  });
});
