import { test, expect, type Page } from '@playwright/test';

function attachStrictCollectors(page: Page) {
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
    assertClean(): void {
      expect(pageErrors, 'zero uncaught pageerror exceptions').toEqual([]);
      expect(consoleErrors, 'zero console.error logs').toEqual([]);
      expect(failedRequests, 'zero requestfailed network errors').toEqual([]);
      expect(httpErrors, 'zero HTTP >= 400 responses').toEqual([]);
    },
  };
}

test.describe('v0.1b Fresh-Save Hangar Reload, Mirror Dual-Hardpoint & 2P Readability Gates', () => {
  test('v0.1b-G1: fresh Sector 1 clear -> reload -> IndexedDB V3 restore -> Mirror Dual Hardpoint -> Backdraft Hammer shreds ordnance', async ({
    page,
  }) => {
    const collectors = attachStrictCollectors(page);

    await page.goto('/');
    await page.waitForFunction(() => Boolean(window.__fireSharkerDebug));

    // Launch Solo Sector 1 from a fresh V3 save with Shark Fire.
    await page.getByTestId('weapon-wpn_flame').click();
    await page.waitForSelector('[data-testid="playfield-mount"] canvas', { timeout: 10_000 });

    // Settle Sector 1 through real Boss Full Dismantle + atomic IndexedDB V3 commit.
    await page.evaluate(async () => {
      await window.__fireSharkerDebug!.forceSettleSector1ForTest({ fullDismantle: true });
    });

    // Verify Debrief overlay shows Victory & rewards.
    const debriefOutcome = page.getByTestId('debrief-outcome');
    await expect(debriefOutcome).toBeVisible({ timeout: 10_000 });
    await expect(debriefOutcome).toHaveAttribute('data-outcome', 'victory');

    // Hard browser reload to prove IndexedDB V3 persistence survived.
    await page.reload();
    await page.waitForFunction(() => Boolean(window.__fireSharkerDebug));

    // Open 3-Tab Mirror Hangar from Title screen.
    await page.getByTestId('open-hangar').click();

    // Verify V3 save restored >= 200 Salvage (S1 Boss + Full Dismantle = 210) and all 5 starter weapons unlocked.
    const restoredV3 = await page.evaluate(() => {
      const saveV3 = window.__fireSharkerDebug!.getSnapshot().saveV3;
      return {
        schemaVersion: saveV3.schemaVersion,
        salvage: saveV3.salvage,
        unlockedWeapons: saveV3.unlockedWeapons,
      };
    });
    expect(restoredV3.schemaVersion).toBe(3);
    expect(restoredV3.salvage).toBeGreaterThanOrEqual(200);
    expect(restoredV3.unlockedWeapons).toEqual([
      'wpn_spread',
      'wpn_flame',
      'wpn_beam',
      'wpn_seeker',
      'wpn_rail',
    ]);

    // Unlock mirror_dual_hardpoint (150 Salvage) in TECH TREE tab to unlock Secondary Weapon hot-swap!
    await page.getByTestId('hangar-tab-tech_tree').click();
    await expect(page.getByTestId('panel-tech_tree')).toBeVisible();
    await page.getByTestId('upgrade-mirror_dual_hardpoint').click();
    await expect(page.getByTestId('mirror-node-mirror_dual_hardpoint')).toHaveAttribute('data-rank', '1');

    // Return to LOADOUT tab: verify all 5 starter weapons are enabled, mount wpn_flame as Primary & wpn_beam as Secondary!
    await page.getByTestId('hangar-tab-loadout').click();
    for (const wpn of ['wpn_spread', 'wpn_flame', 'wpn_beam', 'wpn_seeker', 'wpn_rail']) {
      await expect(page.getByTestId(`primary-${wpn}`)).toBeEnabled();
    }
    await page.getByTestId('primary-wpn_flame').click();
    await expect(page.getByTestId('primary-wpn_flame')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('secondary-wpn_beam')).toBeEnabled();
    await page.getByTestId('secondary-wpn_beam').click();
    await expect(page.getByTestId('secondary-wpn_beam')).toHaveAttribute('aria-pressed', 'true');
    // Allow serialized IndexedDB saveSquadron transaction to commit before simulating F5.
    await page.waitForTimeout(150);

    // Second hard browser reload AFTER Mirror upgrade & equipping to prove Hangar writes persist!
    await page.reload();
    await page.waitForFunction(() => Boolean(window.__fireSharkerDebug));
    await page.getByTestId('open-hangar').click();

    const postCraftReload = await page.evaluate(() => {
      const saveV3 = window.__fireSharkerDebug!.getSnapshot().saveV3;
      return {
        salvage: saveV3.salvage,
        dualHardpointRank: saveV3.mirrorRanks.mirror_dual_hardpoint,
        primaryWeaponId: saveV3.p1Loadout.primaryWeaponId,
        secondaryWeaponId: saveV3.p1Loadout.secondaryWeaponId,
      };
    });
    expect(postCraftReload.salvage).toBe(restoredV3.salvage - 150);
    expect(postCraftReload.dualHardpointRank).toBe(1);
    expect(postCraftReload.primaryWeaponId).toBe('wpn_flame');
    expect(postCraftReload.secondaryWeaponId).toBe('wpn_beam');

    // Relaunch with Shark Fire (Primary) + Emerald Beam (Secondary).
    await page.getByTestId('launch-sortie').click();
    await page.waitForSelector('[data-testid="playfield-mount"] canvas', { timeout: 10_000 });

    // Verify 0.25s KeyC weapon swap transitions to Secondary (wpn_beam) and back to Primary (wpn_flame).
    await page.keyboard.press('KeyC');
    await page.waitForFunction(
      () => {
        const p1 = window.__fireSharkerDebug?.getSnapshot().pilots[0];
        return p1?.activeWeaponId === 'wpn_beam' && p1.swapRampTicksRemaining === 0;
      },
      undefined,
      { timeout: 5_000 },
    );
    await page.keyboard.press('KeyC');
    await page.waitForFunction(
      () => {
        const p1 = window.__fireSharkerDebug?.getSnapshot().pilots[0];
        return p1?.activeWeaponId === 'wpn_flame' && p1.swapRampTicksRemaining === 0;
      },
      undefined,
      { timeout: 5_000 },
    );

    // Grant v0.4 Backdraft Ordnance-Cutter Weapon Hammer (ham1_flame_backdraft) & inject a live
    // Destructible Ordnance missile directly ahead of P1, then fire Shark Fire to shred it!
    await page.evaluate(() => {
      const world = window.__fireSharkerDebug!.getWorldState()!;
      const p1 = world.players[0];
      p1.hammers.push({ weaponId: 'wpn_flame', hammerId: 'ham1_flame_backdraft' });
      const slot = world.pools.enemyBullets.find((b) => !b.active)!;
      slot.active = true;
      slot.uid = world.nextUid++;
      slot.x = p1.x;
      slot.y = p1.y - 12_288; // 48 px straight ahead (well inside 250 px Shark Fire range)
      slot.vx = 0;
      slot.vy = 0;
      slot.radiusFx = 2_048;
      slot.ordnanceKind = 'missile';
      slot.hpSub = 1_500;
      slot.maxHpSub = 1_500;
      slot.maxAgeTicks = 600;
      slot.ageTicks = 0;
      slot.telegraphTicks = 0;
      slot.grazeEligible = false;
    });
    await page.keyboard.down('KeyZ');
    await page.waitForTimeout(350);
    await page.keyboard.up('KeyZ');

    const ordnanceCheck = await page.evaluate(() => {
      const dbg = window.__fireSharkerDebug!;
      const snap = dbg.getSnapshot();
      const world = dbg.getWorldState();
      const remainingOrdnance = world?.pools.enemyBullets.filter((b) => b.active && b.ordnanceKind === 'missile').length ?? -1;
      return {
        screen: snap.screen,
        p1Weapon: snap.pilots[0].activeWeaponId,
        hasBackdraftHammer: snap.pilots[0].build.hammers.some((h) => h.hammerId === 'ham1_flame_backdraft'),
        remainingSalvage: snap.saveV3.salvage,
        remainingOrdnance,
      };
    });

    collectors.assertClean();
    expect(ordnanceCheck.screen).toBe('combat');
    expect(ordnanceCheck.p1Weapon).toBe('wpn_flame');
    expect(ordnanceCheck.hasBackdraftHammer).toBe(true);
    expect(ordnanceCheck.remainingSalvage).toBe(restoredV3.salvage - 150);
    expect(ordnanceCheck.remainingOrdnance).toBe(0);
  });

  test('v0.1b-G2: 2P input guard blocks launch + 2P peak-boss Lv 6 Shark Fire coverage > 0 and <= 35% in live Chromium', async ({
    page,
  }) => {
    const collectors = attachStrictCollectors(page);

    await page.goto('/');
    await page.waitForFunction(() => Boolean(window.__fireSharkerDebug));

    // Toggle 2P Co-op with no gamepad connected -> amber warning visible AND launch blocked on Title + Hangar!
    await page.getByTestId('mode-toggle').click();
    await expect(page.getByTestId('coop-warning')).toBeVisible();
    await expect(page.getByTestId('weapon-wpn_spread')).toBeDisabled();
    await page.getByTestId('open-hangar').click();
    await expect(page.getByTestId('coop-warning')).toBeVisible();
    await expect(page.getByTestId('launch-sortie')).toBeDisabled();

    // Spin up deterministic 2P Lv 6 Shark Fire direct combat and jump straight into Boss Colossus Phase 1.
    await page.evaluate(() => {
      const dbg = window.__fireSharkerDebug!;
      dbg.startDirectCombat({
        mode: 'coop',
        weapon: 'wpn_flame',
        startWeaponLevel: 6,
        seed: 20260202,
      });
      const world = dbg.getWorldState()!;
      world.timeline.segmentIndex = 7;
      world.timeline.segmentTick = 0;
      world.timeline.segmentKind = 'boss';
      world.timeline.isBossSegment = true;
    });
    await page.waitForSelector('[data-testid="playfield-mount"] canvas', { timeout: 10_000 });
    await page.keyboard.press('F3');

    // Wait for Boss Colossus entry to finish + live magenta curtains while both 2P ships autofire Lv 6 Shark Fire!
    await page.waitForFunction(
      () => {
        const dbg = window.__fireSharkerDebug;
        const w = dbg?.getWorldState();
        if (!dbg || !w || !w.boss.active || w.boss.entryRemainingTicks > 0) return false;
        const liveBullets = w.pools.enemyBullets.filter((b) => b.active).length;
        const cov = dbg.getCoverageStats();
        return liveBullets >= 5 && cov.coveredPx > 0;
      },
      undefined,
      { timeout: 15_000 },
    );

    const result = await page.evaluate(() => {
      const dbg = window.__fireSharkerDebug!;
      const snap = dbg.getSnapshot();
      const cov = dbg.getCoverageStats();
      const w = dbg.getWorldState()!;
      return {
        mode: snap.mode,
        showF3: snap.showF3Overlay,
        bossActive: snap.boss.active,
        totalHardpoints: snap.boss.totalHardpoints,
        aliveHardpoints: snap.boss.aliveHardpoints,
        liveBullets: w.pools.enemyBullets.filter((b) => b.active).length,
        p1Lv: snap.pilots[0].weaponLevel,
        p2Lv: snap.pilots[1].weaponLevel,
        coveredPx: cov.coveredPx,
        coverageRatio: cov.coverageRatio,
      };
    });

    collectors.assertClean();
    expect(result.mode).toBe('coop');
    expect(result.showF3).toBe(true);
    expect(result.bossActive).toBe(true);
    expect(result.totalHardpoints).toBe(4);
    expect(result.aliveHardpoints).toBeGreaterThanOrEqual(1);
    expect(result.liveBullets).toBeGreaterThanOrEqual(5);
    expect(result.p1Lv).toBe(6);
    expect(result.p2Lv).toBe(6);
    expect(result.coveredPx).toBeGreaterThan(0);
    expect(result.coveredPx).toBeLessThanOrEqual(34_020);
    expect(result.coverageRatio).toBeLessThanOrEqual(0.35);

    await page.screenshot({ path: 'test-results/v01b-2p-peak-boss.png' });
  });
});
