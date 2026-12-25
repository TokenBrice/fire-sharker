import { test, expect, type Page } from '@playwright/test';
import { WEAPON_UPGRADES, WEAPON_UPGRADES_BY_WEAPON } from '../../src/content/weaponUpgrades';

/** Torch Bulwark rank I ordnance-cutter Overhaul bit (BACKDRAFT), looked up so a family reorder can't stale it. */
const BACKDRAFT_RANK1 = WEAPON_UPGRADES_BY_WEAPON.wpn_flame
  .map((id) => WEAPON_UPGRADES[id])
  .find((card) => card.rank === 1 && card.params.cutsOrdnance === true);
if (!BACKDRAFT_RANK1) throw new Error('wpn_flame has no rank I ordnance-cutter Overhaul');
const BACKDRAFT_RANK1_MASK = 1 << BACKDRAFT_RANK1.bit;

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

test.describe('v0.1b Fresh-Profile Reload, Flight Deck Plane Pick, Backdraft Overhaul & 2P Readability Gates', () => {
  test('v0.1b-G1: fresh Sector 1 clear -> reload -> IndexedDB ProfileSaveV4 restore -> Flight Deck plane pick -> Backdraft Overhaul shreds ordnance', async ({
    page,
  }) => {
    const collectors = attachStrictCollectors(page);
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'getGamepads', { value: () => [], configurable: true });
    });

    await page.goto('/');
    await page.waitForFunction(() => Boolean(window.__FIRE_SHARKER__));
    await expect(page.getByTestId('flight-deck')).toBeVisible();

    // Launch Solo Sector 1 from a fresh profile by picking the Shark Fire plane on the Flight Deck.
    await page.getByTestId('weapon-wpn_flame').click();
    await page.waitForSelector('[data-testid="playfield-mount"] canvas', { timeout: 10_000 });
    const launchedPlane = await page.evaluate(() => window.__FIRE_SHARKER__!.getHud().pilots[0].weaponId);
    expect(launchedPlane).toBe('wpn_flame');

    // Settle Sector 1 through real Boss Full Dismantle + atomic IndexedDB ProfileSaveV4 commit.
    await page.evaluate(async () => {
      await window.__FIRE_SHARKER__!.forceSettleSector1ForTest({ fullDismantle: true });
    });

    // Pure-arcade Score Debrief: Victory, a banked Score and Colossus counted as cleared.
    const debriefOutcome = page.getByTestId('debrief-outcome');
    await expect(debriefOutcome).toBeVisible({ timeout: 10_000 });
    await expect(debriefOutcome).toHaveAttribute('data-outcome', 'victory');
    await expect(page.getByTestId('debrief-bosses-cleared')).toHaveAttribute('data-count', '1');
    await expect(page.getByTestId('debrief-practice-notice')).toHaveCount(0);
    const debrief = await page.evaluate(() => window.__FIRE_SHARKER__!.getHud().debrief);
    expect(debrief).not.toBeNull();
    expect(debrief!.rewardsBanked).toBe(true);
    expect(debrief!.score).toBeGreaterThan(0);
    expect(debrief!.bossFullDismantled).toBe(true);
    expect(debrief!.weapons).toEqual(['wpn_flame', null]);

    // Hard browser reload to prove IndexedDB ProfileSaveV4 persistence survived.
    await page.reload();
    await page.waitForFunction(() => Boolean(window.__FIRE_SHARKER__));
    await expect(page.getByTestId('flight-deck')).toBeVisible();

    const restored = await page.evaluate(async () => {
      const dbg = window.__FIRE_SHARKER__!;
      const persisted = await dbg.getPersistedProfile();
      const live = dbg.getHud().profileV4;
      return {
        persistedSchema: persisted?.schemaVersion ?? null,
        schemaVersion: live.schemaVersion,
        lastP1Weapon: live.lastP1Weapon,
        clearedBossIds: [...live.clearedBossIds],
        highScoreCount: live.highScores.length,
        topScore: live.highScores[0]?.score ?? 0,
        topScoreWeapon: live.highScores[0]?.weaponId ?? null,
        settledRuns: live.settledRunIds.length,
      };
    });
    expect(restored.persistedSchema).toBe(4);
    expect(restored.schemaVersion).toBe(4);
    expect(restored.lastP1Weapon).toBe('wpn_flame');
    expect(restored.clearedBossIds).toContain('boss_s1_colossus');
    expect(restored.highScoreCount).toBeGreaterThanOrEqual(1);
    expect(restored.topScore).toBe(debrief!.score);
    expect(restored.topScoreWeapon).toBe('wpn_flame');
    expect(restored.settledRuns).toBeGreaterThanOrEqual(1);

    // Flight Deck: all 6 weapon-bound planes are always flyable (no unlock economy).
    for (const wpn of ['wpn_seeker', 'wpn_beam', 'wpn_spread', 'wpn_flamer', 'wpn_flame', 'wpn_chakram']) {
      await expect(page.getByTestId(`weapon-${wpn}`)).toBeEnabled();
    }
    await expect(page.getByTestId('launch-sortie')).toBeEnabled();

    // Relaunch Shark Fire straight from its plane card (picking the weapon IS picking the plane).
    await page.getByTestId('weapon-wpn_flame').click();
    await page.waitForSelector('[data-testid="playfield-mount"] canvas', { timeout: 10_000 });
    await page.waitForFunction(() => (window.__FIRE_SHARKER__?.getHud().tick ?? 0) >= 4, undefined, { timeout: 10_000 });

    // KeyC is a clean no-op: the weapon IS the plane, so there is nothing to swap mid-sortie.
    const tickBeforeKeyC = await page.evaluate(() => window.__FIRE_SHARKER__!.getHud().tick);
    await page.keyboard.press('KeyC');
    await page.waitForFunction(
      (minTick) => (window.__FIRE_SHARKER__?.getHud().tick ?? 0) >= minTick,
      tickBeforeKeyC + 6,
      { timeout: 5_000 },
    );
    const afterKeyC = await page.evaluate(() => window.__FIRE_SHARKER__!.getHud().pilots[0].weaponId);
    expect(afterKeyC).toBe('wpn_flame');

    // Grant the Backdraft I Overhaul (ordnance-cutter family) & inject a live Destructible Ordnance
    // missile directly ahead of P1 (past the S1 runway takeoff roll so weapons are live), then fire Shark Fire to shred it!
    await page.evaluate((backdraftMask) => {
      const world = window.__FIRE_SHARKER__!.getWorld()!;
      world.timeline.takeoffTicksRemaining = 0;
      const p1 = world.players[0];
      p1.upgradeMask |= backdraftMask;
      p1.iFrames = 600;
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
    }, BACKDRAFT_RANK1_MASK);
    await page.keyboard.down('KeyZ');
    await page.waitForFunction(
      () => {
        const w = window.__FIRE_SHARKER__?.getWorld();
        return Boolean(w && w.pools.enemyBullets.filter((b) => b.active && b.ordnanceKind === 'missile').length === 0);
      },
      undefined,
      { timeout: 5_000 },
    );
    await page.keyboard.up('KeyZ');

    const ordnanceCheck = await page.evaluate((backdraftMask) => {
      const dbg = window.__FIRE_SHARKER__!;
      const snap = dbg.getHud();
      const world = dbg.getWorld();
      const remainingOrdnance = world?.pools.enemyBullets.filter((b) => b.active && b.ordnanceKind === 'missile').length ?? -1;
      return {
        screen: snap.screen,
        p1Weapon: snap.pilots[0].weaponId,
        hasBackdraft: (snap.pilots[0].upgradeMask & backdraftMask) !== 0,
        remainingOrdnance,
      };
    }, BACKDRAFT_RANK1_MASK);
    await expect(page.getByTestId('hud-overhauls-p1')).toBeVisible();

    collectors.assertClean();
    expect(ordnanceCheck.screen).toBe('combat');
    expect(ordnanceCheck.p1Weapon).toBe('wpn_flame');
    expect(ordnanceCheck.hasBackdraft).toBe(true);
    expect(ordnanceCheck.remainingOrdnance).toBe(0);
  });

  test('v0.1b-G2: 2P input guard blocks launch + 2P peak-boss Lv 6 Shark Fire coverage > 0 and <= 50% (v0.8 §4) in live Chromium', async ({
    page,
  }) => {
    const collectors = attachStrictCollectors(page);
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'getGamepads', { value: () => [], configurable: true });
    });

    await page.goto('/');
    await page.waitForFunction(() => Boolean(window.__FIRE_SHARKER__));

    // Toggle 2P Co-op with no gamepad connected -> amber warning visible AND Flight Deck launch blocked!
    await page.getByTestId('mode-toggle').click();
    await expect(page.getByTestId('coop-warning')).toBeVisible();
    await expect(page.getByTestId('launch-sortie')).toBeDisabled();
    await expect(page.getByTestId('launch-sortie')).toContainText('NEED 2P INPUT');
    await expect(page.getByTestId('coop-ready-badge')).toHaveCount(0);

    // Spin up deterministic 2P Lv 6 Shark Fire direct combat and jump straight into Boss Colossus Phase 1.
    await page.evaluate(() => {
      const dbg = window.__FIRE_SHARKER__!;
      dbg.startDirectCombat({
        mode: 'coop',
        weapon: 'wpn_flame',
        startWeaponLevel: 6,
        seed: 20260202,
      });
      const world = dbg.getWorld()!;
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
        const dbg = window.__FIRE_SHARKER__;
        const w = dbg?.getWorld();
        if (!dbg || !w || !w.boss.active || w.boss.entryRemainingTicks > 0) return false;
        const liveBullets = w.pools.enemyBullets.filter((b) => b.active).length;
        const cov = dbg.getCoverageStats();
        return liveBullets >= 5 && cov.coveredPx > 0;
      },
      undefined,
      { timeout: 30_000 },
    );

    const result = await page.evaluate(() => {
      const dbg = window.__FIRE_SHARKER__!;
      const snap = dbg.getHud();
      const cov = dbg.getCoverageStats();
      const w = dbg.getWorld()!;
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
    // v0.8 §4 opaque-core ceiling (48,600 px / 50%) + flag-off sentinel (<= 36%, MERGE_REVIEW P2-6).
    expect(result.coveredPx).toBeLessThanOrEqual(48_600);
    expect(result.coverageRatio).toBeLessThanOrEqual(0.5);
    expect(result.coverageRatio).toBeLessThanOrEqual(0.36);

    await page.screenshot({ path: 'test-results/v01b-2p-peak-boss.png' });
  });
});
