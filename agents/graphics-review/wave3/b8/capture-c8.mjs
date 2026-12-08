#!/usr/bin/env node
// b8 evidence: in-game captures of the Classic Stage 8 boss (carrier) at full health, mid damage, near death and through the
// defeat sequence. Same frozen-clock harness as tools/gfx/capture.mjs; damage is driven by lowering HP in the debug
// world and letting the invulnerable pilot's own fire finish parts (so the sim handles every death normally).
//   node agents/graphics-review/wave3/b8/capture-c8.mjs --out <dir> [--port 4253] [--query v8art=1] [--label x]
import { chromium } from '@playwright/test';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const CANVAS = '[data-testid="playfield-mount"] canvas';
const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i >= 0 ? process.argv[i + 1] : d; };
const port = Number(arg('port', '4288'));
if (port === 4173) throw new Error('4173 reserved');
const out = resolve(arg('out', 'agents/graphics-review/captures/c8'));
const query = arg('query', 'v8art=1');
const label = arg('label', 'after');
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
  /** Set boss core HP to `frac` of max and pre-damage the named parts to 1 HP (the pilot's fire finishes them). */
  const damage = (frac, parts, pilotX) => page.evaluate(({ frac, parts, pilotX }) => {
    const w = window.__fireSharkerDebug.getWorldState();
    w.boss.coreHpSub = Math.max(1, Math.floor(w.boss.coreMaxHpSub * frac));
    for (const en of w.pools.enemies) {
      if (!en.active) continue;
      if (parts.includes(en.bossPartId)) en.hpSub = 1;
      if (en.bossPartId === 'boss_c8_carrier_core') en.hpSub = w.boss.coreHpSub;
    }
    if (pilotX !== undefined) { w.players[0].x = pilotX * 256; w.players[0].prevX = w.players[0].x; }
    return w.boss.coreHpSub;
  }, { frac, parts, pilotX });
  await page.evaluate(() => window.__fireSharkerDebug.startDirectCombat({ mode: 'solo', airframeId: 'chassis_balanced', weapon: 'wpn_spread', startWeaponLevel: 4, sectorId: 'classic_s8', segmentIndex: 1, maxSectorIndex: 9, seed: 7 }));
  await until(() => { const s = window.__fireSharkerDebug.getSnapshot(); return s && s.screen === 'combat' && s.sectorId === 'classic_s8' && s.tick > 5; });
  await ticks(60); await shot('entry-t60');
  await ticks(300); await shot('full');
  await ticks(23); await shot('full-b');
  const gone = (id) => page.evaluate((id) => !window.__fireSharkerDebug.getWorldState().pools.enemies.some((e) => e.active && e.bossPartId === id), id);
  /** Pre-damage one elevator to 1 HP, park the pilot under it and fire until the sim kills it (closed lifts are immune). */
  async function kill(id, x, frac) {
    fireOn = true;
    for (let i = 0; i < 40 && !(await gone(id)); i++) { await damage(frac, [id], x); await ticks(10); }
    fireOn = false;
  }
  await ticks(150); await shot('full-c');
  // mid: tier 2, two elevators (one per shutter group) knocked out
  await kill('boss_c8_carrier_hatch_fl', 89, 0.4);
  await kill('boss_c8_carrier_hatch_fr', 181, 0.4);
  await page.evaluate(() => { const w = window.__fireSharkerDebug.getWorldState(); w.players[0].x = 135 * 256; }); await ticks(30);
  await shot('mid');
  // near death: tier 3, every elevator gone, the core open
  await kill('boss_c8_carrier_hatch_rl', 89, 0.2);
  await kill('boss_c8_carrier_hatch_rr', 181, 0.2);
  await page.evaluate(() => { const w = window.__fireSharkerDebug.getWorldState(); w.players[0].x = 135 * 256; w.boss.coreHpSub = Math.floor(w.boss.coreMaxHpSub * 0.2); for (const en of w.pools.enemies) if (en.active && en.bossPartId === 'boss_c8_carrier_core') en.hpSub = w.boss.coreHpSub; }); await ticks(60);
  await shot('near');
  // defeat sequence
  fireOn = true;
  await page.evaluate(() => { const w = window.__fireSharkerDebug.getWorldState(); w.boss.coreHpSub = 1; for (const en of w.pools.enemies) if (en.active && en.bossPartId === 'boss_c8_carrier_core') en.hpSub = 1; });
  for (let i = 0; i < 300; i++) { await ticks(1); if (await page.evaluate(() => !window.__fireSharkerDebug.getWorldState().boss.active)) break; }
  fireOn = false;
  for (const [n, name] of [[20, 'wreck-a20'], [50, 'wreck-a70'], [40, 'wreck-a110'], [25, 'wreck-a135']]) { await ticks(n); await shot(name); }
} finally {
  await browser.close();
  server.kill();
}
