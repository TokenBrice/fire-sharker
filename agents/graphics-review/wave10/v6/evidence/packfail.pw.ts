// Throwaway evidence (wave10 v6): a stage pack PNG that fails to load (aborted request) while entering a boss segment.
import { test } from '@playwright/test';
import { writeFileSync } from 'node:fs';
test('pack load failure at boss segment', async ({ page }) => {
  const log: string[] = [];
  page.on('pageerror', (e) => log.push('pageerror ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') log.push(m.type() + ' ' + m.text().slice(0, 160)); });
  let phase = 'warm';
  await page.route('**/assets/**', async (route) => {
    if (phase === 'B' && /\/(sheet|landmarks)-[^/]+\.png$/.test(route.request().url())) { log.push('abort ' + route.request().url().split('/').pop()); return route.abort('failed'); }
    return route.continue();
  });
  await page.goto('/');
  await page.waitForFunction(() => Boolean(window.__FIRE_SHARKER__), undefined, { timeout: 30_000 });
  const go = (s: string, seg: number) => page.evaluate(({ s, seg }) => window.__FIRE_SHARKER__!.startDirectCombat({ mode: 'solo', weapon: 'wpn_spread', sectorId: s as never, maxSectorIndex: 9, seed: 7, segmentIndex: seg }), { s, seg });
  await go('classic_s10', 0);
  await page.waitForFunction(() => (window.__FIRE_SHARKER__?.getSnapshot() as unknown as { sectorId: string; tick: number })?.sectorId === 'classic_s10', undefined, { timeout: 30_000 });
  phase = 'B';
  await go('classic_s3', 1);
  const ok = await page.waitForFunction(() => { const x = window.__FIRE_SHARKER__?.getSnapshot() as unknown as { sectorId: string; tick: number; screen: string }; return x?.sectorId === 'classic_s3' && x.tick >= 200; }, undefined, { timeout: 30_000 }).then(() => 'reached tick 200').catch((e) => 'TIMEOUT ' + String(e).slice(0, 100));
  const d = await page.evaluate(() => { const d = window.__FIRE_SHARKER__!.getRenderDiagnostics(); const w = window.__FIRE_SHARKER__!.getWorld(); const s = window.__FIRE_SHARKER__!.getSnapshot() as unknown as Record<string, unknown>; return { packs: d.v8LoadedPacks, boss: w?.boss.active, tick: w?.tick, banner: s.sectorLoadErrorBanner ?? null }; });
  await page.locator('[data-testid="playfield-mount"] canvas').screenshot({ path: new URL('out/packfail.png', import.meta.url).pathname });
  writeFileSync(new URL('out/packfail.txt', import.meta.url), `${ok}\n${JSON.stringify(d)}\n${log.join('\n')}\n`);
});
