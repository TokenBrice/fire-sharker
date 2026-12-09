#!/usr/bin/env node
// k5 evidence: in-game captures of the Core Sector 5 boss (`boss_s5_cryo_carrier`) at full strength, mid (tier 2, a
// turret and a pylon down), near death (every hardpoint gone, reactor open) and through the defeat sequence. Same
// frozen-clock harness as tools/gfx/capture.mjs on the v0.7 bridge; damage is driven by lowering HP in the debug world
// and letting the invulnerable pilot's own fire finish parts (so the sim handles every death normally).
//   node agents/graphics-review/wave4/k5/capture-k5.mjs --out <dir> [--port 4355] [--query v8art=1] [--label x] [--only full]
import { chromium } from '@playwright/test';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const CANVAS = '[data-testid="playfield-mount"] canvas';
const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i >= 0 ? process.argv[i + 1] : d; };
const port = Number(arg('port', '4355'));
if (port === 4173) throw new Error('4173 reserved');
const out = resolve(arg('out', 'agents/graphics-review/captures/k5'));
const query = arg('query', 'v8art=1');
const label = arg('label', 'after');
const only = arg('only', 'all');
mkdirSync(out, { recursive: true });
if (!existsSync(join(ROOT, 'dist/index.html'))) throw new Error('dist/ missing: pnpm build first');
const server = spawn(process.execPath, [join(ROOT, 'node_modules/vite/bin/vite.js'), 'preview', '--host', '127.0.0.1', '--port', String(port), '--strictPort'], { cwd: ROOT, stdio: 'ignore' });
for (let i = 0; i < 100; i++) { try { if ((await fetch(`http://127.0.0.1:${port}/`)).ok) break; } catch { /* */ } await new Promise((r) => setTimeout(r, 100)); }
const browser = await chromium.launch({ args: ['--use-gl=angle', '--enable-unsafe-swiftshader'] });
const P = 'boss_s5_cryo_carrier_';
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
  const damage = (coreFrac, parts, pilotX, partFrac = 0) => page.evaluate(({ coreFrac, parts, pilotX, partFrac, CORE }) => {
    const w = window.__FIRE_SHARKER__.getWorldState();
    if (coreFrac !== null) w.boss.coreHpSub = Math.max(1, Math.floor(w.boss.coreMaxHpSub * coreFrac));
    for (const en of w.pools.enemies) {
      if (!en.active) continue;
      if (parts.includes(en.bossPartId)) en.hpSub = partFrac > 0 ? Math.floor(en.hpSub * partFrac) : 1;
      if (en.bossPartId === CORE) en.hpSub = w.boss.coreHpSub;
    }
    if (pilotX !== undefined && pilotX !== null) { w.players[0].x = pilotX * 256; w.players[0].prevX = w.players[0].x; }
    return w.boss.coreHpSub;
  }, { coreFrac, parts, pilotX, partFrac, CORE: `${P}core` });
  const partX = (id) => page.evaluate((id) => { const w = window.__FIRE_SHARKER__.getWorldState(); for (const en of w.pools.enemies) if (en.active && en.bossPartId === id) return Math.round(en.x / 256); return 135; }, id);
  const alive = (id) => page.evaluate((id) => window.__FIRE_SHARKER__.getWorldState().pools.enemies.some((e) => e.active && e.bossPartId === id), id);
  const park = (x) => page.evaluate((x) => { const w = window.__FIRE_SHARKER__.getWorldState(); w.players[0].x = x * 256; w.players[0].prevX = w.players[0].x; w.players[0].y = 300 * 256; w.players[0].prevY = w.players[0].y; }, x);
  const kill = async (id, coreFrac) => { fireOn = true; for (let i = 0; i < 40; i++) { await damage(coreFrac, [id], await partX(id)); await ticks(3); if (!(await alive(id))) break; } fireOn = false; };
  await page.evaluate(() => window.__FIRE_SHARKER__.startDirectCombat({ mode: 'solo', weapon: 'wpn_flamer', startWeaponLevel: 4, sectorId: 'sec_5_frostbound_perimeter', segmentIndex: 7, maxSectorIndex: 5, seed: 7 }));
  await until(() => { const s = window.__FIRE_SHARKER__.getSnapshot(); return s && s.screen === 'combat' && s.sectorId === 'sec_5_frostbound_perimeter' && s.tick > 5; });
  await park(135);
  await ticks(150); await shot('entry');
  await ticks(250); await shot('full');
  await ticks(41); await shot('full-b');
  if (only === 'full') process.exit(0);
  await kill(`${P}turret_fl`, 0.6);
  await kill(`${P}pylon_l`, 0.55);
  await park(135); await damage(0.55, [], 135); await ticks(40);
  await shot('mid');
  await ticks(27); await shot('mid-b');
  for (const id of ['turret_fr', 'turret_rl', 'turret_rr', 'pylon_r']) await kill(`${P}${id}`, 0.2);
  await park(135); await damage(0.15, [], 135); await ticks(60);
  await shot('near');
  await ticks(23); await shot('near-b');
  fireOn = true;
  await damage(0.0, [], 135);
  for (let i = 0; i < 300; i++) { await ticks(1); if (await page.evaluate(() => !window.__FIRE_SHARKER__.getWorldState().boss.active)) break; }
  fireOn = false;
  for (const [n, name] of [[20, 'wreck-a20'], [50, 'wreck-a70'], [22, 'wreck-a92'], [18, 'wreck-a110'], [25, 'wreck-a135']]) { await ticks(n); await shot(name); }
} finally {
  await browser.close();
  server.kill();
}
