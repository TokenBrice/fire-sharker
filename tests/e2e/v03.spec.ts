import { test, expect, type Page } from '@playwright/test';
import type { AirframeId } from '../../src/content/types';
import type { ColorBlindMode } from '../../src/content/saveTypes';
import type { RenderDiagnostics } from '../../src/content/display';

const COMBAT_CANVAS = '[data-testid="playfield-mount"] canvas';
const LOGICAL_PLAYFIELD_W = 270;
const LOGICAL_PLAYFIELD_H = 360;
const FX_SCALE = 256;
const AIRFRAME_PATCH_SIZE = 120;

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

function countByteDiffs(a: readonly number[], b: readonly number[]): number {
  const len = Math.min(a.length, b.length);
  let diffs = Math.abs(a.length - b.length);
  for (let i = 0; i < len; i++) {
    if (a[i] !== b[i]) diffs += 1;
  }
  return diffs;
}

async function getDiagnostics(page: Page): Promise<RenderDiagnostics> {
  return page.evaluate(() => window.__fireSharkerDebug!.getRenderDiagnostics());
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

test.describe('v0.3 Visual, Shader, Airframe, CVD & Persistence Gates', () => {
  test('v03-G1: Organic Gorge, Shark Fire, HUD Swap Cue & Multi-Resolution Fit (1280x720 & 1920x1080)', async ({
    page,
    browserName,
  }) => {
    test.skip(browserName !== 'chromium', 'v0.3 visual & shader gates run in Chromium WebGL2');
    const errors = attachErrorCollector(page);

    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto('/?debug=1&graphics=high');
    await page.waitForFunction(() => Boolean(window.__fireSharkerDebug));

    await page.evaluate(() => {
      window.__fireSharkerDebug!.startDirectCombat({
        mode: 'solo',
        airframeId: 'chassis_balanced',
        weapon: 'wpn_flame',
        secondaryWeaponId: 'wpn_beam',
        startWeaponLevel: 4,
        seed: 0x301,
        graphicsQuality: 'high',
      });
    });
    await page.waitForSelector(COMBAT_CANVAS, { timeout: 10_000 });

    // Hold primary fire so Lv 4 Shark Fire plumes roar over the organic gorge and drive dynamic lights.
    await page.evaluate(() => {
      window.__fireSharkerDebug!.dispatchTestKey('KeyZ', true);
    });

    await page.waitForFunction(
      () => {
        const dbg = window.__fireSharkerDebug;
        const w = dbg?.getWorldState();
        if (!dbg || !w || w.tick < 30) return false;
        const hasFlame = w.pools.playerShots.some((s) => s.active && s.weaponId === 'wpn_flame');
        const diag = dbg.getRenderDiagnostics();
        return hasFlame && diag.activeLights > 0 && diag.presentPassActive;
      },
      undefined,
      { timeout: 12_000 },
    );
    await waitForLayoutFrames(page, 3);

    const diag720 = await getDiagnostics(page);
    expect(diag720.effectiveQuality).toBe('high');
    expect(diag720.shaderFallback).toBe(false);
    expect(diag720.activeLights).toBeGreaterThan(0);
    expect(diag720.presentPassActive).toBe(true);
    await assertNoDocumentOverflow(page);
    await auditWebglCanvas(page, 'v03-G1 @ 1280x720');

    // HUD SWAP cue is visible & pulsing while secondary weapon is equipped and before swapping.
    const swapCue = page.getByTestId('hud-swap-cue-p1');
    await expect(swapCue).toBeVisible();
    await expect(swapCue).toContainText('SWAP');
    await expect(swapCue).toHaveClass(/\bis-pulsing\b/);
    await expect(swapCue).toHaveAttribute('data-pulsing', 'true');

    await page.screenshot({ path: 'test-results/v03-gorge-flame-1280x720.png' });

    // Keep P1 invulnerable during the deterministic capture + KeyC swap sequence so stray enemy shots cannot interrupt swap.
    await page.evaluate(() => {
      const p1 = window.__fireSharkerDebug?.getWorldState()?.players[0];
      if (p1) p1.iFrames = 600;
    });

    // Resize to 1920x1080 and confirm non-integer sharp_fit present pass + lighting + zero overflow.
    await page.setViewportSize({ width: 1920, height: 1080 });
    await waitForLayoutFrames(page, 4);
    await page.waitForFunction(
      () => {
        const dbg = window.__fireSharkerDebug;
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
    await assertNoDocumentOverflow(page);
    await auditWebglCanvas(page, 'v03-G1 @ 1920x1080');

    await page.screenshot({ path: 'test-results/v03-gorge-flame-1920x1080.png' });

    // Dispatch weapon swap (KeyC) and verify the HUD SWAP cue pulse dismisses cleanly.
    await page.evaluate(() => {
      window.__fireSharkerDebug!.dispatchTestKey('KeyC', true);
    });
    await page.waitForFunction(
      () => {
        const snap = window.__fireSharkerDebug?.getSnapshot();
        return snap !== undefined && snap.pilots[0].activeWeaponId === 'wpn_beam';
      },
      undefined,
      { timeout: 5_000 },
    );
    await page.evaluate(() => {
      window.__fireSharkerDebug!.dispatchTestKey('KeyC', false);
      window.__fireSharkerDebug!.dispatchTestKey('KeyZ', false);
    });
    await waitForLayoutFrames(page, 2);

    await expect(swapCue).toBeVisible();
    await expect(swapCue).not.toHaveClass(/\bis-pulsing\b/);
    await expect(swapCue).toHaveAttribute('data-pulsing', 'false');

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
    await page.waitForFunction(() => Boolean(window.__fireSharkerDebug));

    await page.evaluate(() => {
      window.__fireSharkerDebug!.startDirectCombat({
        mode: 'solo',
        airframeId: 'chassis_balanced',
        weapon: 'wpn_beam',
        secondaryWeaponId: 'wpn_spread',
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
        const w = window.__fireSharkerDebug?.getWorldState();
        return Boolean(w && w.boss.active && w.boss.entryRemainingTicks === 0);
      },
      undefined,
      { timeout: 15_000 },
    );

    // Position P1 upper-left of Boss so P1's (+22, +26) L2b_AirShadows silhouette glides visibly
    // over the Colossus deck while firing Lv 4 Emerald Beam.
    const positionPlayerForDeckShadow = async (): Promise<void> => {
      await page.evaluate(() => {
        const dbg = window.__fireSharkerDebug!;
        const w = dbg.getWorldState()!;
        const p1 = w.players[0];
        p1.x = w.boss.x - 24 * 256;
        p1.y = w.boss.y - 18 * 256;
        p1.prevX = p1.x;
        p1.prevY = p1.y;
        p1.iFrames = 120;
        dbg.dispatchTestKey('KeyZ', true);
      });
      await page.waitForFunction(
        () => {
          const dbg = window.__fireSharkerDebug;
          const w = dbg?.getWorldState();
          if (!dbg || !w) return false;
          const hasBeam = w.pools.playerShots.some((s) => s.active && s.weaponId === 'wpn_beam');
          const notBlinking = ((w.tick >> 2) & 1) === 0;
          return hasBeam && notBlinking && dbg.getRenderDiagnostics().activeLights > 0;
        },
        undefined,
        { timeout: 10_000 },
      );
      await waitForLayoutFrames(page, 2);
    };

    await positionPlayerForDeckShadow();
    const diag720 = await getDiagnostics(page);
    expect(diag720.effectiveQuality).toBe('high');
    expect(diag720.activeLights).toBeGreaterThan(0);
    expect(diag720.shaderFallback).toBe(false);
    await assertNoDocumentOverflow(page);
    await auditWebglCanvas(page, 'v03-G2 Boss beam shadow @ 1280x720');
    await page.screenshot({ path: 'test-results/v03-boss-beam-shadow-1280x720.png' });

    // Capture the same Boss shadow + Emerald Beam showcase at 1920x1080.
    await page.setViewportSize({ width: 1920, height: 1080 });
    await waitForLayoutFrames(page, 3);
    await positionPlayerForDeckShadow();
    const diag1080 = await getDiagnostics(page);
    expect(diag1080.effectiveQuality).toBe('high');
    expect(diag1080.activeLights).toBeGreaterThan(0);
    expect(diag1080.shaderFallback).toBe(false);
    await assertNoDocumentOverflow(page);
    await auditWebglCanvas(page, 'v03-G2 Boss beam shadow @ 1920x1080');
    await page.screenshot({ path: 'test-results/v03-boss-beam-shadow-1920x1080.png' });

    // Return to 1280x720, dismantle all 4 Boss turrets + damage core to 35% HP -> ARMOR BROKEN!
    await page.setViewportSize({ width: 1280, height: 720 });
    await waitForLayoutFrames(page, 3);

    const dismantleStartTick = await page.evaluate(() => {
      const dbg = window.__fireSharkerDebug!;
      dbg.dispatchTestKey('KeyZ', false);
      const w = dbg.getWorldState()!;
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
      return w.tick;
    });

    // Wait for all 4 hardpoints to settle destroyed and the 24-tick blast shutter retraction to expose
    // the glowing molten reactor core while Phase 3 danmaku fires.
    await page.waitForFunction(
      (startTick) => {
        const dbg = window.__fireSharkerDebug;
        const w = dbg?.getWorldState();
        const snap = dbg?.getSnapshot();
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
        const w = window.__fireSharkerDebug?.getWorldState();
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

  test('v03-G3: All 4 Distinct Hangar Airframes at Fixed Pose (1280x720)', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'v0.3 visual & shader gates run in Chromium WebGL2');
    const errors = attachErrorCollector(page);

    const airframes: ReadonlyArray<{
      readonly id: AirframeId;
      readonly shortName: string;
      readonly displayName: string;
    }> = [
      { id: 'chassis_balanced', shortName: 'balanced', displayName: 'MK-I FIRE SHARK' },
      { id: 'chassis_interceptor', shortName: 'interceptor', displayName: 'VALKYRIE' },
      { id: 'chassis_gunship', shortName: 'gunship', displayName: 'IRONCLAD' },
      { id: 'chassis_phantom', shortName: 'phantom', displayName: 'PHANTOM EXPERIMENTAL' },
    ];

    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto('/?debug=1&graphics=high');
    await page.waitForFunction(() => Boolean(window.__fireSharkerDebug));

    const patches = new Map<string, PatchAudit>();

    for (const af of airframes) {
      await page.evaluate((airframeId) => {
        window.__fireSharkerDebug!.startDirectCombat({
          mode: 'solo',
          airframeId,
          weapon: 'wpn_spread',
          startWeaponLevel: 4,
          seed: 0x303,
          graphicsQuality: 'high',
        });
      }, af.id);
      await page.waitForSelector(COMBAT_CANVAS, { timeout: 10_000 });

      // Let 20 sim ticks settle so the ship sits at its clean fixed spawn pose (bank 0, no i-frames).
      await page.waitForFunction(
        (expectedAirframe) => {
          const snap = window.__fireSharkerDebug?.getSnapshot();
          const w = window.__fireSharkerDebug?.getWorldState();
          return (
            snap !== undefined &&
            w !== null &&
            w !== undefined &&
            snap.screen === 'combat' &&
            snap.pilots[0].airframeId === expectedAirframe &&
            w.tick >= 20
          );
        },
        af.id,
        { timeout: 10_000 },
      );
      await waitForLayoutFrames(page, 2);

      // Assert HUD pilot panel renders the exact active airframe display name.
      const hudAirframe = page.getByTestId('hud-airframe-p1');
      await expect(hudAirframe).toBeVisible();
      await expect(hudAirframe).toHaveText(af.displayName);

      const diag = await getDiagnostics(page);
      expect(diag.effectiveQuality).toBe('high');
      expect(diag.shaderFallback).toBe(false);
      await assertNoDocumentOverflow(page);

      await page.screenshot({ path: `test-results/v03-airframe-${af.shortName}-1280x720.png` });

      const playerNorm = await page.evaluate(
        ({ playW, playH, fxScale }) => {
          const p1 = window.__fireSharkerDebug!.getWorldState()!.players[0];
          return {
            nx: p1.x / fxScale / playW,
            ny: p1.y / fxScale / playH,
          };
        },
        { playW: LOGICAL_PLAYFIELD_W, playH: LOGICAL_PLAYFIELD_H, fxScale: FX_SCALE },
      );

      const patch = await captureCanvasPatch(page, playerNorm.nx, playerNorm.ny, AIRFRAME_PATCH_SIZE);
      expect(patch.width, `${af.shortName} patch width`).toBe(AIRFRAME_PATCH_SIZE);
      expect(patch.height, `${af.shortName} patch height`).toBe(AIRFRAME_PATCH_SIZE);
      expect(patch.distinctColors, `${af.shortName} patch colors`).toBeGreaterThanOrEqual(6);
      expect(patch.brightPixels, `${af.shortName} patch bright pixels`).toBeGreaterThan(20);
      patches.set(af.shortName, patch);
    }

    // Confirm ALL 4 airframes produce distinct rendered 120x120 player patches (pairwise byte diff > 0).
    for (let i = 0; i < airframes.length; i++) {
      for (let j = i + 1; j < airframes.length; j++) {
        const a = airframes[i]!;
        const b = airframes[j]!;
        const patchA = patches.get(a.shortName)!;
        const patchB = patches.get(b.shortName)!;
        const diffBytes = countByteDiffs(patchA.bytes, patchB.bytes);
        expect(diffBytes, `pairwise pixel diff (${a.shortName} vs ${b.shortName})`).toBeGreaterThan(0);
      }
    }

    errors.assertClean();
  });

  test('v03-G4: Default Auto->Balanced SwiftShader Cap, Graphics/Scaling Persistence Across Reload & All 4 CVD/HC Modes Over Live Boss (1280x720)', async ({
    page,
    browserName,
  }) => {
    test.skip(browserName !== 'chromium', 'v0.3 visual & shader gates run in Chromium WebGL2');
    test.setTimeout(90_000);
    const errors = attachErrorCollector(page);

    // 1. Default 'auto' without ?graphics= override: confirm SwiftShader caps cleanly to 'balanced'.
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto('/?debug=1');
    await page.waitForFunction(() => Boolean(window.__fireSharkerDebug));

    await page.evaluate(() => {
      window.__fireSharkerDebug!.startDirectCombat({
        mode: 'solo',
        airframeId: 'chassis_balanced',
        weapon: 'wpn_spread',
        startWeaponLevel: 4,
        seed: 0x304,
        segmentIndex: 7,
      });
    });
    await page.waitForSelector(COMBAT_CANVAS, { timeout: 10_000 });
    await page.waitForFunction(
      () => {
        const w = window.__fireSharkerDebug?.getWorldState();
        return Boolean(w && w.boss.active && w.boss.entryRemainingTicks === 0);
      },
      undefined,
      { timeout: 15_000 },
    );
    await waitForLayoutFrames(page, 3);

    const defaultDiag = await getDiagnostics(page);
    expect(defaultDiag.requestedQuality).toBe('auto');
    expect(defaultDiag.shaderFallback).toBe(false);
    if (defaultDiag.isSoftwareWebGL) {
      expect(defaultDiag.effectiveQuality).toBe('balanced');
    }
    await assertNoDocumentOverflow(page);
    await auditWebglCanvas(page, 'v03-G4 default auto/balanced Boss');
    await page.screenshot({ path: 'test-results/v03-default-balanced-1280x720.png' });

    // 2. Open Pause settings, switch GRAPHICS -> RETRO and SCALING -> INTEGER, reload & verify persistence.
    await page.getByTestId('btn-pause').click();
    await expect(page.getByTestId('pause-overlay')).toBeVisible({ timeout: 5_000 });
    await cycleSettingRowTo(page, 'pause-graphics', 'RETRO');
    await cycleSettingRowTo(page, 'pause-scaling', 'INTEGER');

    const preReloadSettings = await page.evaluate(() => window.__fireSharkerDebug!.getSnapshot().save.settings);
    expect(preReloadSettings.graphicsQuality).toBe('retro');
    expect(preReloadSettings.displayScaleMode).toBe('integer');

    // Allow queued IndexedDB squadron persistence to settle before reloading.
    await page.waitForTimeout(250);
    await page.reload();
    await page.waitForFunction(() => Boolean(window.__fireSharkerDebug));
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
      window.__fireSharkerDebug!.startDirectCombat({
        mode: 'solo',
        airframeId: 'chassis_balanced',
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

    // Restore GRAPHICS -> HIGH and SCALING -> SHARP FIT via Pause settings.
    await page.getByTestId('btn-pause').click();
    await expect(page.getByTestId('pause-overlay')).toBeVisible({ timeout: 5_000 });
    await cycleSettingRowTo(page, 'pause-graphics', 'HIGH');
    await cycleSettingRowTo(page, 'pause-scaling', 'SHARP FIT');
    const restoredSettings = await page.evaluate(() => window.__fireSharkerDebug!.getSnapshot().save.settings);
    expect(restoredSettings.graphicsQuality).toBe('high');
    expect(restoredSettings.displayScaleMode).toBe('sharp_fit');
    await page.waitForTimeout(250);
    await page.getByTestId('pause-resume').click();
    await expect(page.getByTestId('pause-overlay')).toBeHidden({ timeout: 5_000 });

    // 3. Cycle ALL 4 accessibility modes over live Boss combat (?debug=1&graphics=high).
    await page.goto('/?debug=1&graphics=high');
    await page.waitForFunction(() => Boolean(window.__fireSharkerDebug));

    await page.evaluate(() => {
      window.__fireSharkerDebug!.startDirectCombat({
        mode: 'solo',
        airframeId: 'chassis_balanced',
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
        const w = window.__fireSharkerDebug?.getWorldState();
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
        () => window.__fireSharkerDebug!.getSnapshot().save.settings.colorBlindMode,
      );
      expect(appliedMode).toBe(entry.mode);

      await page.getByTestId('pause-resume').click();
      await expect(page.getByTestId('pause-overlay')).toBeHidden({ timeout: 5_000 });

      // Keep P1 safe & fire Emerald Beam briefly so shaders + lighting + CVD matrices render over live Boss.
      await page.evaluate(() => {
        const dbg = window.__fireSharkerDebug!;
        const w = dbg.getWorldState()!;
        w.players[0].iFrames = 180;
        dbg.dispatchTestKey('KeyZ', true);
      });
      await page.waitForFunction(
        () => {
          const w = window.__fireSharkerDebug?.getWorldState();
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
        window.__fireSharkerDebug!.dispatchTestKey('KeyZ', false);
      });
    }

    errors.assertClean();
  });
});
