import { test, expect } from '@playwright/test';

test.describe('v0.1b Fresh-Save Hangar Reload, Horizontal Evolution & 2P Readability Gates', () => {
  test('v0.1b-G1: fresh Sector 1 clear -> reload -> IndexedDB restore -> craft Backdraft & Graze Siphon -> shred ordnance', async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(err.message));

    await page.goto('/');
    await page.waitForFunction(() => Boolean(window.__fireSharkerDebug));

    // Launch Solo Sector 1 from a fresh save.
    await page.getByTestId('weapon-wpn_flame').click();
    await page.waitForSelector('canvas', { timeout: 10_000 });

    // Settle Sector 1 through real Boss Full Dismantle + atomic IndexedDB commit.
    await page.evaluate(async () => {
      await window.__fireSharkerDebug!.forceSettleSector1ForTest({ fullDismantle: true });
    });

    // Verify Debrief overlay shows Victory & rewards.
    const debriefOutcome = page.getByTestId('debrief-outcome');
    await expect(debriefOutcome).toBeVisible({ timeout: 10_000 });
    await expect(debriefOutcome).toHaveAttribute('data-outcome', 'victory');

    // Hard browser reload to prove IndexedDB persistence survived.
    await page.reload();
    await page.waitForFunction(() => Boolean(window.__fireSharkerDebug));

    // Open Squadron Hangar from Title screen.
    await page.getByRole('button', { name: /SQUADRON HANGAR/i }).click();

    // Verify Salvage restored >= 260 (180 core + 140 dismantle + 140 turrets = >= 460).
    const salvageAfterReload = await page.evaluate(() => window.__fireSharkerDebug!.getSnapshot().save.salvage);
    expect(salvageAfterReload).toBeGreaterThanOrEqual(260);
    const unlockedBps = await page.evaluate(
      () => window.__fireSharkerDebug!.getSnapshot().save.unlockedBlueprints,
    );
    expect(unlockedBps).toContain('bp_mod_shield_graze_siphon');

    // Craft evol_flame_backdraft (120 Salvage) in Evolutions tab.
    await page.getByTestId('hangar-tab-evolutions').click();
    await page.getByTestId('craft-evol_flame_backdraft').click();
    await page.getByTestId('equip-evol_flame_backdraft').click();

    // Craft mod_shield_graze_siphon Standard (100 Salvage + guaranteed blueprint) in Modules tab.
    await page.getByTestId('hangar-tab-modules').click();
    await page.getByTestId('craft-mod_shield_graze_siphon-standard').click();
    await page.getByTestId('equip-mod_shield_graze_siphon-standard').click();

    // Relaunch with Backdraft + Graze Siphon equipped and verify Backdraft shreds Destructible Ordnance!
    await page.getByTestId('launch-sortie').click();
    await page.waitForSelector('canvas', { timeout: 10_000 });

    // Inject a live Destructible Ordnance missile directly ahead of P1 and fire Backdraft to shred it!
    await page.evaluate(() => {
      const world = window.__fireSharkerDebug!.getWorldState()!;
      const p1 = world.players[0];
      const slot = world.pools.enemyBullets.find((b) => !b.active)!;
      slot.active = true;
      slot.uid = world.nextUid++;
      slot.x = p1.x;
      slot.y = p1.y - 12_288; // 48 px straight ahead (well inside 151 px Shark Fire range)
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
        p1Evolution: snap.pilots[0].activeEvolutionId,
        hasGrazeSiphon: world?.players[0].loadout.shieldCore?.moduleId === 'mod_shield_graze_siphon',
        remainingSalvage: snap.save.salvage,
        remainingOrdnance,
      };
    });

    expect(errors).toEqual([]);
    expect(ordnanceCheck.screen).toBe('combat');
    expect(ordnanceCheck.p1Weapon).toBe('wpn_flame');
    expect(ordnanceCheck.p1Evolution).toBe('evol_flame_backdraft');
    expect(ordnanceCheck.hasGrazeSiphon).toBe(true);
    expect(ordnanceCheck.remainingSalvage).toBe(salvageAfterReload - 220);
    expect(ordnanceCheck.remainingOrdnance).toBe(0);
  });

  test('v0.1b-G2: 2P input guard amber warning + 2× Lv 4 Shark Fire coverage <= 35% in live Chromium', async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(err.message));

    await page.goto('/');
    await page.waitForFunction(() => Boolean(window.__fireSharkerDebug));

    // Toggle 2P Co-op with no gamepad connected -> amber 2P-on-1-keyboard warning must appear!
    await page.getByTestId('mode-toggle').click();
    await expect(page.getByTestId('coop-warning')).toBeVisible();

    // Spin up deterministic 2P Lv 4 Shark Fire + Backdraft direct combat and enable F3 coverage meter.
    await page.evaluate(() => {
      window.__fireSharkerDebug!.startDirectCombat({
        mode: 'coop',
        weapon: 'wpn_flame',
        evolution: 'evol_flame_backdraft',
        startWeaponLevel: 4,
        seed: 20260202,
      });
    });
    await page.waitForSelector('canvas', { timeout: 10_000 });
    await page.keyboard.press('F3');
    await page.keyboard.down('KeyZ');
    await page.waitForTimeout(450);
    await page.keyboard.up('KeyZ');

    const result = await page.evaluate(() => {
      const dbg = window.__fireSharkerDebug!;
      const snap = dbg.getSnapshot();
      const cov = dbg.getCoverageStats();
      return {
        mode: snap.mode,
        showF3: snap.showF3Overlay,
        p1Lv: snap.pilots[0].weaponLevel,
        p2Lv: snap.pilots[1].weaponLevel,
        coveredPx: cov.coveredPx,
        coverageRatio: cov.coverageRatio,
      };
    });

    expect(errors).toEqual([]);
    expect(result.mode).toBe('coop');
    expect(result.showF3).toBe(true);
    expect(result.p1Lv).toBe(4);
    expect(result.p2Lv).toBe(4);
    expect(result.coveredPx).toBeLessThanOrEqual(34_020);
    expect(result.coverageRatio).toBeLessThanOrEqual(0.35);

    await page.screenshot({ path: 'test-results/v01b-2p-lv4-sharkfire.png' });
  });
});
