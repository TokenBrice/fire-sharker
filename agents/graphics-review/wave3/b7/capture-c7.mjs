#!/usr/bin/env node
// b7 evidence: in-game captures of the Classic Stage 7 bomber trio at full strength, with one wingman shot down,
// near death and through the defeat sequence. Same frozen-clock harness as tools/gfx/capture.mjs; damage is driven
// by lowering HP in the debug world and letting the invulnerable pilot's own fire finish parts (the sim handles
// every death normally).
//   node agents/graphics-review/wave3/b7/capture-c7.mjs --out <dir> [--port 4287] [--query v8art=1] [--label x] [--film]
import { chromium } from '@playwright/test';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const CANVAS = '[data-testid="playfield-mount"] canvas';
const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i >= 0 ? process.argv[i + 1] : d; };
const port = Number(arg('port', '4287'));
if (port === 4173) throw new Error('4173 reserved');
const out = resolve(arg('out', 'agents/graphics-review/captures/c7'));
const query = arg('query', 'v8art=1');
const label = arg('label', 'after');
const film = process.argv.includes('--film');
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
  const CORE = 'boss_c7_bomber_trio_core';
  /** Set boss core HP to `frac` of max and pre-damage the named parts to 1 HP (the pilot's fire finishes them). */
  const damage = (frac, parts, pilotX, partFrac) => page.evaluate(({ frac, parts, pilotX, partFrac, CORE }) => {
    const w = window.__fireSharkerDebug.getWorldState();
    w.boss.coreHpSub = Math.max(1, Math.floor(w.boss.coreMaxHpSub * frac));
    for (const en of w.pools.enemies) {
      if (!en.active) continue;
      if (parts.includes(en.bossPartId)) en.hpSub = 1;
      else if (partFrac !== undefined && en.bossPartId && en.bossPartId !== CORE) en.hpSub = Math.max(1, Math.min(en.hpSub, Math.floor(en.maxHpSub * partFrac)));
      if (en.bossPartId === CORE) en.hpSub = w.boss.coreHpSub;
    }
    if (pilotX !== undefined) { w.players[0].x = pilotX * 256; w.players[0].prevX = w.players[0].x; }
    return w.boss.coreHpSub;
  }, { frac, parts, pilotX, partFrac, CORE });
  const pilotTo = (x) => page.evaluate((x) => { const w = window.__fireSharkerDebug.getWorldState(); w.players[0].x = x * 256; w.players[0].prevX = w.players[0].x; }, x);
  await page.evaluate(() => window.__fireSharkerDebug.startDirectCombat({ mode: 'solo', airframeId: 'chassis_balanced', weapon: 'wpn_spread', startWeaponLevel: 4, sectorId: 'classic_s7', segmentIndex: 1, maxSectorIndex: 9, seed: 7 }));
  await until(() => { const s = window.__fireSharkerDebug.getSnapshot(); return s && s.screen === 'combat' && s.sectorId === 'classic_s7' && s.tick > 5; });
  await ticks(60); await shot('entry-t60');
  await ticks(300); await shot('full');
  if (film) for (let i = 0; i < 8; i++) { await ticks(15); await shot(`film-${String(i).padStart(2, '0')}`); }
  await ticks(53); await shot('full-b');
  // wingmen and turrets hurt (per-ship damage tiers), core untouched
  await damage(0.95, [], undefined, 0.45); await ticks(40); await shot('hurt');
  // one ship down: the left wingman shot down (its break-up), then settled
  fireOn = true;
  await damage(0.9, ['boss_c7_bomber_trio_wing_l'], 50); 
  for (let i = 0; i < 200; i++) { await ticks(1); if (await page.evaluate(() => !window.__fireSharkerDebug.getWorldState().pools.enemies.some((e) => e.active && e.bossPartId === 'boss_c7_bomber_trio_wing_l'))) break; }
  fireOn = false; await pilotTo(135);
  for (const [n, name] of [[8, 'wingdown-a8'], [22, 'wingdown-a30'], [30, 'wingdown-a60']]) { await ticks(n); await shot(name); }
  await ticks(60); await shot('onedown');
  fireOn = true;
  // near death: tier 3, every part gone, the bay open
  for (const [x, ids] of [[220, ['boss_c7_bomber_trio_wing_r']], [110, ['boss_c7_bomber_trio_turret_l']], [160, ['boss_c7_bomber_trio_turret_r']]]) { await damage(0.2, ids, x); await ticks(50); }
  fireOn = false; await page.evaluate(() => { const w = window.__fireSharkerDebug.getWorldState(); w.players[0].x = 135 * 256; w.boss.coreHpSub = Math.floor(w.boss.coreMaxHpSub * 0.18); for (const en of w.pools.enemies) if (en.active && en.bossPartId === 'boss_c7_bomber_trio_core') en.hpSub = w.boss.coreHpSub; }); await ticks(70);
  await shot('near');
  await ticks(37); await shot('near-b');
  // defeat sequence
  fireOn = true;
  await page.evaluate(() => { const w = window.__fireSharkerDebug.getWorldState(); w.boss.coreHpSub = 1; for (const en of w.pools.enemies) if (en.active && en.bossPartId === 'boss_c7_bomber_trio_core') en.hpSub = 1; });
  for (let i = 0; i < 300; i++) { await ticks(1); if (await page.evaluate(() => !window.__fireSharkerDebug.getWorldState().boss.active)) break; }
  fireOn = false;
  for (const [n, name] of [[20, 'wreck-a20'], [40, 'wreck-a60'], [40, 'wreck-a100'], [30, 'wreck-a130']]) { await ticks(n); await shot(name); }
} finally {
  await browser.close();
  server.kill();
}
