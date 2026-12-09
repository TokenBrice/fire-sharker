#!/usr/bin/env node
// k3 evidence: in-game captures of the Core Sector 3 boss (`boss_s3_rail_fortress`) at full health, mid damage, near
// death and through the defeat sequence. Frozen-clock harness on the v0.7 bridge (`window.__FIRE_SHARKER__`), adapted
// from wave3/b4/capture-c4.mjs. Damage is driven by lowering HP in the debug world; the invulnerable pilot's own fire
// finishes parts, so the sim handles every death normally.
//   node agents/graphics-review/wave4/k3/capture-s3.mjs --out <dir> [--port 4353] [--query v8art=1] [--label x] [--quick]
import { chromium } from '@playwright/test';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const CANVAS = '[data-testid="playfield-mount"] canvas';
const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i >= 0 ? process.argv[i + 1] : d; };
const port = Number(arg('port', '4353'));
if (port === 4173) throw new Error('4173 reserved');
const out = resolve(arg('out', 'agents/graphics-review/captures/k3'));
const query = arg('query', 'v8art=1');
const label = arg('label', 'after');
const quick = process.argv.includes('--quick');
mkdirSync(out, { recursive: true });
if (!existsSync(join(ROOT, 'dist/index.html'))) throw new Error('dist/ missing: pnpm build first');
const server = spawn(process.execPath, [join(ROOT, 'node_modules/vite/bin/vite.js'), 'preview', '--host', '127.0.0.1', '--port', String(port), '--strictPort'], { cwd: ROOT, stdio: 'ignore' });
for (let i = 0; i < 100; i++) { try { if ((await fetch(`http://127.0.0.1:${port}/`)).ok) break; } catch { /* */ } await new Promise((r) => setTimeout(r, 100)); }
const browser = await chromium.launch({ args: ['--use-gl=angle', '--enable-unsafe-swiftshader'] });
const P = 'boss_s3_rail_fortress_';
const CORE = `${P}core`;
const OFF = { turret_fl: [-28, 20], turret_fr: [28, 20], turret_rl: [-28, -20], turret_rr: [28, -20] };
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
  const shot = async (name) => { await page.clock.runFor(16); await page.locator(CANVAS).screenshot({ path: join(out, `${label}-${name}.png`) }); console.log(name); };
  const damage = (frac, parts, pilotX) => page.evaluate(({ frac, parts, pilotX, CORE }) => {
    const w = window.__FIRE_SHARKER__.getWorldState();
    w.boss.coreHpSub = Math.max(1, Math.floor(w.boss.coreMaxHpSub * frac));
    for (const en of w.pools.enemies) {
      if (!en.active) continue;
      if (parts.includes(en.bossPartId)) en.hpSub = 1;
      if (en.bossPartId === CORE) en.hpSub = w.boss.coreHpSub;
    }
    if (pilotX !== undefined) { w.players[0].x = pilotX * 256; w.players[0].prevX = w.players[0].x; }
    return w.boss.coreHpSub;
  }, { frac, parts, pilotX, CORE });
  const alive = (id) => page.evaluate((pid) => window.__FIRE_SHARKER__.getWorldState().pools.enemies.some((en) => en.active && en.bossPartId === pid), P + id);
  // keep the part at 1 hp and the pilot under it until it dies (a shuttered turret is immune while shut)
  const kill = async (id, frac) => {
    for (let k = 0; k < 40 && (await alive(id)); k++) {
      const bx = await bossX();
      await damage(frac, [P + id], Math.max(10, Math.min(260, bx + OFF[id][0]))); await ticks(10);
    }
    await ticks(20);
  };
  const bossX = () => page.evaluate(() => Math.round(window.__FIRE_SHARKER__.getWorldState().boss.x / 256));
  const centre = () => page.evaluate(() => { const w = window.__FIRE_SHARKER__.getWorldState(); w.players[0].x = 135 * 256; w.players[0].prevX = w.players[0].x; });
  await page.evaluate(() => window.__FIRE_SHARKER__.startDirectCombat({ mode: 'solo', weapon: 'wpn_spread', startWeaponLevel: 4, sectorId: 'sec_3_foundry_rail', segmentIndex: 7, maxSectorIndex: 5, seed: 7 }));
  await until(() => { const s = window.__FIRE_SHARKER__.getSnapshot(); return s && s.screen === 'combat' && s.sectorId === 'sec_3_foundry_rail' && s.tick > 5; });
  await until(() => window.__FIRE_SHARKER__.getWorldState().boss.active, undefined, 6000);
  await ticks(50); await shot('entry-t50');
  await ticks(250); await shot('full');
  await ticks(quick ? 37 : 61); await shot('full-b');
  fireOn = true;
  // mid: phase 2 (core < 65 %), tier 2, front-left and rear-right turrets knocked out
  for (const id of ['turret_fl', 'turret_rr']) await kill(id, 0.45);
  fireOn = false; await centre(); await ticks(30);
  await shot('mid');
  if (!quick) { await ticks(41); await shot('mid-b'); }
  fireOn = true;
  // near death: tier 3, every turret gone
  for (const id of ['turret_fr', 'turret_rl']) await kill(id, 0.2);
  fireOn = false; await centre();
  await page.evaluate((CORE) => { const w = window.__FIRE_SHARKER__.getWorldState(); w.boss.coreHpSub = Math.floor(w.boss.coreMaxHpSub * 0.15); for (const en of w.pools.enemies) if (en.active && en.bossPartId === CORE) en.hpSub = w.boss.coreHpSub; }, CORE);
  await ticks(60);
  await shot('near');
  if (!quick) { await ticks(33); await shot('near-b'); }
  fireOn = true;
  await page.evaluate((CORE) => { const w = window.__FIRE_SHARKER__.getWorldState(); w.boss.coreHpSub = 1; for (const en of w.pools.enemies) if (en.active && en.bossPartId === CORE) en.hpSub = 1; }, CORE);
  for (let i = 0; i < 400; i++) { await ticks(1); if (await page.evaluate(() => !window.__FIRE_SHARKER__.getWorldState().boss.active || window.__FIRE_SHARKER__.getWorldState().boss.defeated)) break; }
  fireOn = false;
  const seq = quick ? [[60, 'wreck-a60'], [50, 'wreck-a110']] : [[20, 'wreck-a20'], [40, 'wreck-a60'], [50, 'wreck-a110'], [25, 'wreck-a135']];
  for (const [n, name] of seq) { await ticks(n); await shot(name); }
} finally {
  await browser.close();
  server.kill();
}
