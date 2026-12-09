#!/usr/bin/env node
// k1 evidence: in-game captures of the Core Sector 1 boss `boss_s1_colossus` (core-s1 boss checkpoint): entrance,
// full health, turrets knocked out one by one (armour broken, shutters open), phase 2 / 3 by core HP (damage tiers),
// near death, and the defeat sequence into the wreck. Same frozen-clock harness as tools/gfx/capture.mjs (v0.7 bridge
// `window.__FIRE_SHARKER__`); damage is driven by lowering HP in the debug world and letting the pilot's fire finish parts.
//   node agents/graphics-review/wave4/k1/capture-core-s1.mjs --out <dir> [--port 4351] [--query v8art=1] [--label x] [--quick]
import { chromium } from '@playwright/test';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const CANVAS = '[data-testid="playfield-mount"] canvas';
const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i >= 0 ? process.argv[i + 1] : d; };
const port = Number(arg('port', '4351'));
if (port === 4173) throw new Error('4173 reserved');
const out = resolve(arg('out', 'agents/graphics-review/captures/k1'));
const query = arg('query', 'v8art=1');
const label = arg('label', 'after');
const quick = process.argv.includes('--quick');
const only = arg('only', '');
mkdirSync(out, { recursive: true });
if (!existsSync(join(ROOT, 'dist/index.html'))) throw new Error('dist/ missing: pnpm build first');
const server = spawn(process.execPath, [join(ROOT, 'node_modules/vite/bin/vite.js'), 'preview', '--host', '127.0.0.1', '--port', String(port), '--strictPort'], { cwd: ROOT, stdio: 'ignore' });
for (let i = 0; i < 100; i++) { try { if ((await fetch(`http://127.0.0.1:${port}/`)).ok) break; } catch { /* */ } await new Promise((r) => setTimeout(r, 100)); }
const browser = await chromium.launch({ args: ['--use-gl=angle', '--enable-unsafe-swiftshader'] });
const P = (k) => `boss_s1_colossus_${k}`;
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  await page.addInitScript(() => Object.defineProperty(navigator, 'getGamepads', { value: () => [], configurable: true }));
  page.on('pageerror', (e) => console.log('pageerror', e.message));
  await page.clock.install({ time: 0 });
  await page.goto(`http://127.0.0.1:${port}/${query ? `?${query}` : ''}`);
  await page.clock.pauseAt(1000);
  const until = async (pred, a, max = 3000) => { for (let i = 0; i < max; i++) { if (await page.evaluate(pred, a)) return; await page.clock.runFor(16); } throw new Error('timeout'); };
  await until(() => Boolean(window.__FIRE_SHARKER__));
  const assist = (fire) => page.evaluate((fire) => {
    const dbg = window.__FIRE_SHARKER__;
    const w = dbg.getWorldState();
    if (w) { w.players[0].iFrames = 100000; w.players[0].autofireEnabled = fire; }
    if (w && w.phase === 'RefitOffer' && w.refitOffer?.active) dbg.dispatchDraftAction(0, 'pick_0');
    return w?.tick ?? 0;
  }, fire);
  let fireOn = false;
  async function ticks(n) {
    const t0 = await assist(fireOn);
    for (let g = 0; g < 4000; g++) { const left = t0 + n - (await assist(fireOn)); if (left <= 0) return; await page.clock.runFor(left > 40 ? 16 * 30 : 16); }
  }
  const want = (name) => !only || only.split(',').some((p) => name.startsWith(p));
  const shot = async (name) => { if (!want(name)) return; await page.clock.runFor(16); await page.locator(CANVAS).screenshot({ path: join(out, `${label}-${name}.png`) }); console.log(name); };
  const pilot = (x, y) => page.evaluate(({ x, y }) => { const w = window.__FIRE_SHARKER__.getWorldState(); w.players[0].x = x * 256; w.players[0].prevX = w.players[0].x; if (y !== undefined) { w.players[0].y = y * 256; w.players[0].prevY = w.players[0].y; } }, { x, y });
  const damage = (frac, parts, pilotX) => page.evaluate(({ frac, parts, pilotX }) => {
    const w = window.__FIRE_SHARKER__.getWorldState();
    w.boss.coreHpSub = Math.max(1, Math.floor(w.boss.coreMaxHpSub * frac));
    for (const en of w.pools.enemies) {
      if (!en.active) continue;
      if (parts.includes(en.bossPartId)) en.hpSub = 1;
      if (en.bossPartId === 'boss_s1_colossus_core') en.hpSub = w.boss.coreHpSub;
    }
    if (pilotX !== undefined) { w.players[0].x = pilotX * 256; w.players[0].prevX = w.players[0].x; }
    return w.boss.coreHpSub;
  }, { frac, parts, pilotX });
  const setHp = (frac) => page.evaluate((frac) => { const w = window.__FIRE_SHARKER__.getWorldState(); w.boss.coreHpSub = Math.max(1, Math.floor(w.boss.coreMaxHpSub * frac)); for (const en of w.pools.enemies) if (en.active && en.bossPartId === 'boss_s1_colossus_core') en.hpSub = w.boss.coreHpSub; }, frac);
  await page.evaluate(() => window.__FIRE_SHARKER__.startDirectCombat({ mode: 'solo', weapon: 'wpn_flamer', startWeaponLevel: 4, sectorId: 'sec_1_emerald_foothills', segmentIndex: 7, maxSectorIndex: 5, seed: 7 }));
  await until(() => { const s = window.__FIRE_SHARKER__.getSnapshot(); return s && s.screen === 'combat' && s.sectorId === 'sec_1_emerald_foothills' && s.tick > 5; });
  await until(() => window.__FIRE_SHARKER__.getWorldState().boss.active, undefined, 8000);
  await pilot(135, 320);
  await ticks(20); await shot('entry-t20');
  await ticks(40); await shot('entry-t60');
  if (!quick) { await ticks(50); await shot('entry-t110'); }
  await ticks(quick ? 200 : 150); await shot('full');
  if (!quick) { await ticks(37); await shot('full-b'); }
  // front turrets knocked out first, then the rear pair (armour broken -> shutters open)
  fireOn = true;
  for (const [x, ids] of [[105, [P('turret_fl')]], [165, [P('turret_rr')]]]) { await damage(1, ids, x); await ticks(40); }
  fireOn = false; await pilot(135); await ticks(30);
  await shot('two-turrets');
  fireOn = true;
  for (const [x, ids] of [[165, [P('turret_fr')]], [105, [P('turret_rl')]]]) { await damage(1, ids, x); await ticks(40); }
  fireOn = false; await pilot(135);
  await ticks(6); await shot('shutters-t6');
  await ticks(30); await shot('armour-broken');
  await setHp(0.6); await ticks(40); await shot('p2-tier');
  await setHp(0.28); await ticks(60); await shot('p3-near');
  if (!quick) { await setHp(0.08); await ticks(70); await shot('near-death'); }
  fireOn = true;
  await setHp(0.0000001);
  for (let i = 0; i < 300; i++) { await ticks(1); if (await page.evaluate(() => !window.__FIRE_SHARKER__.getWorldState().boss.active)) break; }
  fireOn = false;
  for (const [n, name] of [[20, 'wreck-a20'], [40, 'wreck-a60'], [40, 'wreck-a100'], [35, 'wreck-a135']]) { await ticks(n); await shot(name); }
} finally {
  await browser.close();
  server.kill();
}
