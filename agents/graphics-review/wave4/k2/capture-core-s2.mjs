#!/usr/bin/env node
// k2 evidence: in-game captures of the Core Sector 2 boss (`boss_s2_dreadnought`) at full health, mid damage, near death and
// through the defeat sequence. Frozen-clock harness as tools/gfx/capture.mjs (v0.7 bridge `window.__FIRE_SHARKER__`);
// damage is driven by lowering HP in the debug world and letting the invulnerable pilot's own fire finish parts.
//   node agents/graphics-review/wave4/k2/capture-core-s2.mjs --out <dir> [--port 4352] [--query v8art=1] [--label x] [--only full]
import { chromium } from '@playwright/test';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const CANVAS = '[data-testid="playfield-mount"] canvas';
const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i >= 0 ? process.argv[i + 1] : d; };
const port = Number(arg('port', '4352'));
if (port === 4173) throw new Error('4173 reserved');
const out = resolve(arg('out', 'agents/graphics-review/captures/k2'));
const query = arg('query', 'v8art=1');
const label = arg('label', 'after');
const only = arg('only', 'all');
const P = 'boss_s2_dreadnought_';
mkdirSync(out, { recursive: true });
if (!existsSync(join(ROOT, 'dist/index.html'))) throw new Error('dist/ missing: pnpm build first');
const server = spawn(process.execPath, [join(ROOT, 'node_modules/vite/bin/vite.js'), 'preview', '--host', '127.0.0.1', '--port', String(port), '--strictPort'], { cwd: ROOT, stdio: 'ignore' });
for (let i = 0; i < 100; i++) { try { if ((await fetch(`http://127.0.0.1:${port}/`)).ok) break; } catch { /* */ } await new Promise((r) => setTimeout(r, 100)); }
const browser = await chromium.launch({ args: ['--use-gl=angle', '--enable-unsafe-swiftshader'] });
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  await page.addInitScript(() => Object.defineProperty(navigator, 'getGamepads', { value: () => [], configurable: true }));
  page.on('pageerror', (e) => console.log('pageerror', e.message));
  await page.clock.install({ time: 0 });
  await page.goto(`http://127.0.0.1:${port}/?${query}`);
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
  const shot = async (name) => { await page.clock.runFor(16); await page.locator(CANVAS).screenshot({ path: join(out, `${label}-${name}.png`) }); console.log(name); };
  const damage = (frac, parts, pilotX) => page.evaluate(({ frac, parts, pilotX, P }) => {
    const w = window.__FIRE_SHARKER__.getWorldState();
    w.boss.coreHpSub = Math.max(1, Math.floor(w.boss.coreMaxHpSub * frac));
    for (const en of w.pools.enemies) {
      if (!en.active) continue;
      if (parts.includes(en.bossPartId)) en.hpSub = 1;
      if (en.bossPartId === `${P}core`) en.hpSub = w.boss.coreHpSub;
    }
    if (pilotX !== undefined) { w.players[0].x = pilotX * 256; w.players[0].prevX = w.players[0].x; }
    return w.boss.coreHpSub;
  }, { frac, parts, pilotX, P });
  const gone = (id) => page.evaluate((id) => !window.__FIRE_SHARKER__.getWorldState().pools.enemies.some((e) => e.active && e.bossPartId === id), id);
  const bossX = () => page.evaluate(() => Math.round(window.__FIRE_SHARKER__.getWorldState().boss.x / 256));
  async function kill(suffix, dx, frac) {
    const id = P + suffix;
    fireOn = true;
    for (let i = 0; i < 60 && !(await gone(id)); i++) { await damage(frac, [id], (await bossX()) + dx); await ticks(6); }
    fireOn = false;
  }
  await page.evaluate(() => window.__FIRE_SHARKER__.startDirectCombat({ mode: 'solo', weapon: 'wpn_spread', startWeaponLevel: 4, sectorId: 'sec_2_azure_armada', segmentIndex: 7, maxSectorIndex: 5, seed: 7 }));
  await until(() => { const s = window.__FIRE_SHARKER__.getSnapshot(); return s && s.screen === 'combat' && s.sectorId === 'sec_2_azure_armada' && s.tick > 5; });
  await until(() => Boolean(window.__FIRE_SHARKER__.getWorldState()?.boss?.active), undefined, 6000);
  await ticks(60); await shot('entry-t60');
  await ticks(200); await shot('full');
  await ticks(23); await shot('full-b');
  if (only === 'full') throw new Error('done');
  // mid: tier 2, one front and one rear turret knocked out
  await kill('turret_fl', -36, 0.45);
  await kill('turret_rr', 38, 0.45);
  await page.evaluate(() => { const w = window.__FIRE_SHARKER__.getWorldState(); w.players[0].x = 135 * 256; }); await ticks(30);
  await shot('mid');
  // near death: every hardpoint gone, the core open
  for (const [s, dx] of [['turret_fr', 36], ['turret_rl', -38], ['aa_l', -18], ['aa_r', 18]]) await kill(s, dx, 0.2);
  await page.evaluate((P) => { const w = window.__FIRE_SHARKER__.getWorldState(); w.players[0].x = 135 * 256; w.boss.coreHpSub = Math.floor(w.boss.coreMaxHpSub * 0.2); for (const en of w.pools.enemies) if (en.active && en.bossPartId === `${P}core`) en.hpSub = w.boss.coreHpSub; }, P); await ticks(60);
  await shot('near');
  fireOn = true;
  await page.evaluate((P) => { const w = window.__FIRE_SHARKER__.getWorldState(); w.boss.coreHpSub = 1; for (const en of w.pools.enemies) if (en.active && en.bossPartId === `${P}core`) en.hpSub = 1; }, P);
  for (let i = 0; i < 300; i++) { await ticks(1); if (await page.evaluate(() => !window.__FIRE_SHARKER__.getWorldState().boss.active)) break; }
  fireOn = false;
  for (const [n, name] of [[20, 'wreck-a20'], [50, 'wreck-a70'], [40, 'wreck-a110'], [25, 'wreck-a135']]) { await ticks(n); await shot(name); }
} catch (e) {
  if (e.message !== 'done') throw e;
} finally {
  await browser.close();
  server.kill();
}
