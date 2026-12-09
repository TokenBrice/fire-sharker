// Throwaway evidence (wave10 v6): force the stage-pack slot race with network delays.
// Warm shared packs on classic_s10, then start classic_s8 (its unique pack PNGs delayed 1000 ms) and 50 ms later
// sec_5_frostbound_perimeter (its tile-kit map JSON delayed 2500 ms). C's packs decode first, A's late packs then
// overwrite the module-global decoded slot, and C's swap runs after its kit lands -> peekV8StagePackBundle(C) is null.
import { test, expect } from '@playwright/test';
import { writeFileSync } from 'node:fs';
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
for (const variant of ['delayed', 'control'] as const) test(`slot race ${variant}`, async ({ page }) => {
  const log: string[] = [];
  page.on('pageerror', (e) => log.push('pageerror ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') log.push(m.type() + ' ' + m.text().slice(0, 200)); });
  let phase = 'warm';
  await page.route('**/assets/**', async (route) => {
    const u = route.request().url();
    if (variant === 'delayed' && phase === 'A' && /\/(sheet|landmarks)-[^/]+\.png$/.test(u)) { log.push(`delay1000 ${u.split('/').pop()}`); await sleep(1000); }
    if (variant === 'delayed' && phase === 'C' && /\/core_s5-[^/]+\.json$/.test(u)) { log.push(`delay2500 ${u.split('/').pop()}`); await sleep(2500); }
    await route.continue();
  });
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/');
  await page.waitForFunction(() => Boolean(window.__FIRE_SHARKER__), undefined, { timeout: 30_000 });
  const start = (s: string, max: number) => page.evaluate(({ s, max }) => window.__FIRE_SHARKER__!.startDirectCombat({ mode: 'solo', weapon: 'wpn_spread', sectorId: s as never, maxSectorIndex: max, seed: 7 }), { s, max });
  await start('classic_s10', 9);
  await page.waitForFunction(() => { const x = window.__FIRE_SHARKER__?.getSnapshot(); return Boolean(x && x.sectorId === 'classic_s10' && x.tick >= 10); }, undefined, { timeout: 30_000 });
  phase = 'A'; await start('classic_s8', 9); await sleep(50);
  phase = 'C'; await start('sec_5_frostbound_perimeter', 4);
  await page.waitForFunction(() => { const x = window.__FIRE_SHARKER__?.getSnapshot(); return Boolean(x && x.screen === 'combat' && x.sectorId === 'sec_5_frostbound_perimeter' && x.tick >= 5); }, undefined, { timeout: 30_000 });
  await page.evaluate(() => { const w = window.__FIRE_SHARKER__!.getWorld(); if (w) w.players[0].iFrames = 100_000; window.__FIRE_SHARKER__!.setLegacyLookupTracking(true); window.__FIRE_SHARKER__!.resetLegacyLookups(); });
  await sleep(4000);
  const d = await page.evaluate(() => { const d = window.__FIRE_SHARKER__!.getRenderDiagnostics(); return { active: d.activeSectorId, packs: d.v8LoadedPacks, atlas: d.atlasVramBytes, legacy: Object.keys(window.__FIRE_SHARKER__!.getLegacyLookups()), snap: window.__FIRE_SHARKER__!.getSnapshot() as unknown as { tick: number; screen: string } }; });
  await page.locator('[data-testid="playfield-mount"] canvas').screenshot({ path: new URL(`out/race-${variant}.png`, import.meta.url).pathname });
  writeFileSync(new URL(`out/race-${variant}.txt`, import.meta.url), JSON.stringify({ ...d, snap: { tick: d.snap.tick, screen: d.snap.screen } }, null, 1) + '\n' + log.join('\n') + '\n');
  expect(d.active).toBe('sec_5_frostbound_perimeter');
});
