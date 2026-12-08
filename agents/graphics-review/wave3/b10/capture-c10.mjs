#!/usr/bin/env node
// b10 evidence: in-game captures of the Classic Stage 10 final boss `boss_c10_mega_fortress` through every phase:
// entrance, full health (phase 1), bastions knocked out one by one, shutters grinding open, phase 2 and phase 3 by core
// HP, the quad turret down, and the defeat sequence into the wreck. Same frozen-clock harness as tools/gfx/capture.mjs;
// damage is driven by lowering HP in the debug world and letting the invulnerable pilot's own fire finish parts.
//   node agents/graphics-review/wave3/b10/capture-c10.mjs --out <dir> [--port 4290] [--query v8art=1] [--label x] [--only a,b]
import { chromium } from '@playwright/test';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const CANVAS = '[data-testid="playfield-mount"] canvas';
const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i >= 0 ? process.argv[i + 1] : d; };
const port = Number(arg('port', '4290'));
if (port === 4173) throw new Error('4173 reserved');
const out = resolve(arg('out', 'agents/graphics-review/captures/c10'));
const query = arg('query', 'v8art=1');
const label = arg('label', 'after');
const quick = process.argv.includes('--quick');
mkdirSync(out, { recursive: true });
if (!existsSync(join(ROOT, 'dist/index.html'))) throw new Error('dist/ missing: pnpm build first');
const server = spawn(process.execPath, [join(ROOT, 'node_modules/vite/bin/vite.js'), 'preview', '--host', '127.0.0.1', '--port', String(port), '--strictPort'], { cwd: ROOT, stdio: 'ignore' });
for (let i = 0; i < 100; i++) { try { if ((await fetch(`http://127.0.0.1:${port}/`)).ok) break; } catch { /* */ } await new Promise((r) => setTimeout(r, 100)); }
const browser = await chromium.launch({ args: ['--use-gl=angle', '--enable-unsafe-swiftshader'] });
const P = (k) => `boss_c10_mega_fortress_${k}`;
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  await page.addInitScript(() => Object.defineProperty(navigator, 'getGamepads', { value: () => [], configurable: true }));
  page.on('pageerror', (e) => console.log('pageerror', e.message));
  await page.clock.install({ time: 0 });
  await page.goto(`http://127.0.0.1:${port}/?${query}`);
  await page.clock.pauseAt(1000);
  const until = async (pred, a, max = 3000) => { for (let i = 0; i < max; i++) { if (await page.evaluate(pred, a)) return; await page.clock.runFor(16); } throw new Error('timeout'); };
  await until(() => Boolean(window.__fireSharkerDebug));
  const assist = (fire) => page.evaluate((fire) => {
    const w = window.__fireSharkerDebug.getWorldState();
    if (w) { w.players[0].iFrames = 100000; w.players[0].autofireEnabled = fire; }
    if (document.querySelector('[data-testid="retrofit-picker"]')) { window.__fireSharkerDebug.dispatchTestKey('Enter', true); window.__fireSharkerDebug.dispatchTestKey('Enter', false); }
    return w?.tick ?? 0;
  }, fire);
  let fireOn = false;
  async function ticks(n) {
    const t0 = await assist(fireOn);
    for (let g = 0; g < 4000; g++) { const left = t0 + n - (await assist(fireOn)); if (left <= 0) return; await page.clock.runFor(left > 40 ? 16 * 30 : 16); }
  }
  const shot = async (name) => { await page.clock.runFor(16); await page.locator(CANVAS).screenshot({ path: join(out, `${label}-${name}.png`) }); console.log(name); };
  const pilot = (x, y) => page.evaluate(({ x, y }) => { const w = window.__fireSharkerDebug.getWorldState(); w.players[0].x = x * 256; w.players[0].prevX = w.players[0].x; if (y !== undefined) { w.players[0].y = y * 256; w.players[0].prevY = w.players[0].y; } }, { x, y });
  /** Set core HP to `frac` of max and pre-damage the named parts to 1 HP (the pilot's fire finishes them). */
  const damage = (frac, parts, pilotX) => page.evaluate(({ frac, parts, pilotX }) => {
    const w = window.__fireSharkerDebug.getWorldState();
    w.boss.coreHpSub = Math.max(1, Math.floor(w.boss.coreMaxHpSub * frac));
    for (const en of w.pools.enemies) {
      if (!en.active) continue;
      if (parts.includes(en.bossPartId)) en.hpSub = 1;
      if (en.bossPartId === 'boss_c10_mega_fortress_core') en.hpSub = w.boss.coreHpSub;
    }
    if (pilotX !== undefined) { w.players[0].x = pilotX * 256; w.players[0].prevX = w.players[0].x; }
    return w.boss.coreHpSub;
  }, { frac, parts, pilotX });
  const setHp = (frac) => page.evaluate((frac) => { const w = window.__fireSharkerDebug.getWorldState(); w.boss.coreHpSub = Math.max(1, Math.floor(w.boss.coreMaxHpSub * frac)); for (const en of w.pools.enemies) if (en.active && en.bossPartId === 'boss_c10_mega_fortress_core') en.hpSub = w.boss.coreHpSub; }, frac);
  await page.evaluate(() => window.__fireSharkerDebug.startDirectCombat({ mode: 'solo', airframeId: 'chassis_balanced', weapon: 'wpn_spread', startWeaponLevel: 4, sectorId: 'classic_s10', segmentIndex: 1, maxSectorIndex: 9, seed: 7 }));
  await until(() => { const s = window.__fireSharkerDebug.getSnapshot(); return s && s.screen === 'combat' && s.sectorId === 'classic_s10' && s.tick > 5; });
  await until(() => window.__fireSharkerDebug.getWorldState().boss.active, undefined, 6000);
  await pilot(135, 300);
  await ticks(25); await shot('entry-t25');
  await ticks(45); await shot('entry-t70');
  if (!quick) { await ticks(40); await shot('entry-t110'); }
  await ticks(quick ? 200 : 160); await shot('full');
  if (!quick) { await ticks(31); await shot('full-b'); }
  fireOn = true;
  // bastions knocked out one by one (phase 1): the front-left first, then the rear-right
  for (const [x, ids] of [[77, [P('fl')]], [193, [P('rr')]]]) { await damage(1, ids, x); await ticks(40); }
  fireOn = false; await pilot(135); await ticks(30);
  await shot('two-bastions');
  fireOn = true;
  for (const [x, ids] of [[193, [P('fr')]], [77, [P('rl')]]]) { await damage(1, ids, x); await ticks(40); }
  fireOn = false; await pilot(135);
  await ticks(6); await shot('shutters-open-t6');
  await ticks(30); await shot('core-open');
  // phase 2 (core < 65 %), tier 1 then tier 2
  await setHp(0.6); await ticks(40); await shot('p2-tier1');
  await setHp(0.4); await ticks(40); await shot('p2-tier2');
  // phase 3 (core < 30 %), tier 3, the quad turret knocked out
  fireOn = true; await damage(0.22, [P('quad')], 135); await ticks(50);
  fireOn = false; await setHp(0.22); await ticks(40);
  await shot('p3-tier3');
  if (!quick) { await ticks(17); await shot('p3-tier3-b'); }
  // defeat sequence
  fireOn = true;
  await setHp(0.0000001);
  for (let i = 0; i < 300; i++) { await ticks(1); if (await page.evaluate(() => !window.__fireSharkerDebug.getWorldState().boss.active)) break; }
  fireOn = false;
  for (const [n, name] of [[20, 'wreck-a20'], [40, 'wreck-a60'], [40, 'wreck-a100'], [35, 'wreck-a135']]) { await ticks(n); await shot(name); }
} finally {
  await browser.close();
  server.kill();
}
