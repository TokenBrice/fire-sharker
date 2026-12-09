// Throwaway evidence (wave10 v6): cycle all 16 stages twice (stage start + boss segment) in ONE renderer,
// record atlas/total VRAM + mounted packs + legacy lookups; then probe rapid stage switching and WebGL context loss.
import { test, expect, type Page } from '@playwright/test';
import { readFileSync, writeFileSync } from 'node:fs';
const P = JSON.parse(readFileSync(new URL('../../../../../assets/sprites/packs.json', import.meta.url), 'utf8'));
const CORE = ['sec_1_emerald_foothills', 'sec_2_azure_armada', 'sec_3_foundry_rail', 'sec_4_scorched_dune', 'sec_5_frostbound_perimeter', 'sec_6_sky_citadel'];
const CLASSIC = Array.from({ length: 10 }, (_, i) => `classic_s${i + 1}`);
const STAGES = [...CLASSIC.map((s, i) => ({ s, idx: i, boss: s === 'classic_s1' ? null : 1, max: 9 })), ...CORE.map((s, i) => ({ s, idx: i, boss: 7, max: 5 }))];
const expected = (s: string) => [...P.corePacks, ...P.stagePacks[s]].sort();
const OUT = new URL('./out/', import.meta.url);

async function enter(page: Page, s: string, max: number, seg?: number, waitTicks = 90) {
  await page.evaluate(({ s, max, seg }) => window.__FIRE_SHARKER__!.startDirectCombat({ mode: 'solo', weapon: 'wpn_spread', startWeaponLevel: 4, sectorId: s as never, maxSectorIndex: max, seed: 7, ...(seg !== undefined ? { segmentIndex: seg } : {}) }), { s, max, seg });
  await page.waitForFunction((s) => { const x = window.__FIRE_SHARKER__?.getSnapshot(); return Boolean(x && x.screen === 'combat' && x.sectorId === s && x.tick >= 5); }, s, { timeout: 30_000 });
  await page.evaluate(() => { const w = window.__FIRE_SHARKER__!.getWorld(); if (w) for (const p of w.players) p.iFrames = 100_000; window.__FIRE_SHARKER__!.setLegacyLookupTracking(true); window.__FIRE_SHARKER__!.resetLegacyLookups(); });
  const t0 = await page.evaluate(() => window.__FIRE_SHARKER__!.getWorld()?.tick ?? 0);
  await page.waitForFunction(({ t0, n }) => (window.__FIRE_SHARKER__?.getWorld()?.tick ?? 0) >= t0 + n, { t0, n: waitTicks }, { timeout: 60_000 });
  return page.evaluate(() => {
    (window as unknown as { gc?: () => void }).gc?.();
    const d = window.__FIRE_SHARKER__!.getRenderDiagnostics();
    const w = window.__FIRE_SHARKER__!.getWorld();
    return { atlas: d.atlasVramBytes, total: d.totalVramBytes, packs: [...(d.v8LoadedPacks ?? [])].sort(), active: d.activeSectorId, legacy: Object.keys(window.__FIRE_SHARKER__!.getLegacyLookups()), boss: !!w?.boss.active,
      heap: (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory?.usedJSHeapSize ?? -1 };
  });
}

test('cycle 16 stages x2 + race + context loss', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push('pageerror ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errors.push(m.type() + ' ' + m.text()); });
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/');
  await page.waitForFunction(() => Boolean(window.__FIRE_SHARKER__), undefined, { timeout: 30_000 });
  const rows: string[] = [];
  const MB = (b: number) => (b / 1048576).toFixed(2);
  for (const pass of [1, 2]) {
    for (const st of STAGES) {
      for (const seg of st.boss === null ? [undefined] : [undefined, st.boss]) {
        const r = await enter(page, st.s, st.max, seg, seg === undefined ? 90 : 240);
        const ok = JSON.stringify(r.packs) === JSON.stringify(expected(st.s));
        rows.push(`pass${pass} ${st.s.padEnd(27)} seg=${seg ?? 0} boss=${r.boss ? 'Y' : 'n'} atlas=${MB(r.atlas)} total=${MB(r.total)} heap=${MB(r.heap)} packsOK=${ok}${ok ? '' : ' got=' + r.packs.join(',')} legacy=[${r.legacy.join(' ')}]`);
      }
    }
  }
  // Rapid switching: start A then immediately B then C without waiting; final mounted packs must match C.
  const race: string[] = [];
  const seq = [['classic_s8', 'classic_s2', 'sec_3_foundry_rail'], ['sec_6_sky_citadel', 'classic_s10', 'classic_s4'], ['classic_s9', 'sec_1_emerald_foothills', 'classic_s2'], ['classic_s5', 'classic_s7', 'sec_2_azure_armada']];
  for (let rep = 0; rep < 3; rep++) for (const [a, b, c] of seq) {
    for (const [s, gap] of [[a, 40], [b, 15]] as const) {
      await page.evaluate((s) => window.__FIRE_SHARKER__!.startDirectCombat({ mode: 'solo', weapon: 'wpn_spread', sectorId: s as never, maxSectorIndex: s.startsWith('classic') ? 9 : 5, seed: 7 }), s);
      await page.waitForTimeout(gap);
    }
    const r = await enter(page, c, c.startsWith('classic') ? 9 : 5, undefined, 60);
    race.push(`rep${rep} ${a}->${b}->${c}: active=${r.active} packsOK=${JSON.stringify(r.packs) === JSON.stringify(expected(c))} got=${r.packs.join(',')} legacy=[${r.legacy.join(' ')}]`);
  }
  // WebGL context loss / restore mid-stage.
  const before = await enter(page, 'classic_s3', 9, 1, 60);
  const lost = await page.evaluate(async () => {
    const cv = document.querySelector('[data-testid="playfield-mount"] canvas') as HTMLCanvasElement | null;
    const gl = (cv?.getContext('webgl2') ?? cv?.getContext('webgl')) as WebGL2RenderingContext | null;
    const ext = gl?.getExtension('WEBGL_lose_context');
    if (!ext) return 'no WEBGL_lose_context';
    ext.loseContext();
    await new Promise((r) => setTimeout(r, 500));
    ext.restoreContext();
    await new Promise((r) => setTimeout(r, 1500));
    return 'lost+restored';
  });
  const after = await enter(page, 'classic_s3', 9, 1, 60).catch((e) => ({ err: String(e) }));
  const tail = [`context: ${lost}`, `before atlas=${MB(before.atlas)} packs=${before.packs.length}`, `after ${JSON.stringify(after).slice(0, 400)}`];
  writeFileSync(new URL('cycle.txt', OUT), [...rows, '--- race', ...race, '--- ctx', ...tail, '--- errors', ...errors].join('\n') + '\n');
  expect(rows.length).toBeGreaterThan(0);
});
