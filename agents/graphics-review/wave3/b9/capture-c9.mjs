#!/usr/bin/env node
// b9 evidence: in-game captures of the Classic Stage 9 boss (hovercraft trio) at full strength, with one escort down
// (spin-out, crash, wreck), near death and through the defeat sequence. Same frozen-clock harness as
// tools/gfx/capture.mjs; damage is driven by lowering HP in the debug world and letting the invulnerable pilot's own
// fire finish parts (so the sim handles every death normally).
//   node agents/graphics-review/wave3/b9/capture-c9.mjs --out <dir> [--port 4289] [--query v8art=1] [--label x]
import { chromium } from '@playwright/test';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const CANVAS = '[data-testid="playfield-mount"] canvas';
const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i >= 0 ? process.argv[i + 1] : d; };
const port = Number(arg('port', '4289'));
if (port === 4173) throw new Error('4173 reserved');
const out = resolve(arg('out', 'agents/graphics-review/captures/c9'));
const query = arg('query', 'v8art=1');
const label = arg('label', 'after');
const only = arg('only', 'all');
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
  const CORE = 'boss_c9_hovercraft_trio_core';
  /** Set parts' HP (fraction of max, or 1 to let the pilot finish them), core HP fraction, and park the pilot. */
  const damage = (coreFrac, parts, pilotX, partFrac = 0) => page.evaluate(({ coreFrac, parts, pilotX, partFrac, CORE }) => {
    const w = window.__fireSharkerDebug.getWorldState();
    if (coreFrac !== null) w.boss.coreHpSub = Math.max(1, Math.floor(w.boss.coreMaxHpSub * coreFrac));
    for (const en of w.pools.enemies) {
      if (!en.active) continue;
      if (parts.includes(en.bossPartId)) en.hpSub = partFrac > 0 ? Math.floor(168000 * partFrac) : 1;
      if (en.bossPartId === CORE) en.hpSub = w.boss.coreHpSub;
    }
    if (pilotX !== undefined && pilotX !== null) { w.players[0].x = pilotX * 256; w.players[0].prevX = w.players[0].x; }
    return w.boss.coreHpSub;
  }, { coreFrac, parts, pilotX, partFrac, CORE });
  const partX = (id) => page.evaluate((id) => { const w = window.__fireSharkerDebug.getWorldState(); for (const en of w.pools.enemies) if (en.active && en.bossPartId === id) return Math.round(en.x / 256); return 135; }, id);
  const park = (x) => page.evaluate((x) => { const w = window.__fireSharkerDebug.getWorldState(); w.players[0].x = x * 256; w.players[0].prevX = w.players[0].x; }, x);
  await page.evaluate(() => window.__fireSharkerDebug.startDirectCombat({ mode: 'solo', airframeId: 'chassis_balanced', weapon: 'wpn_spread', startWeaponLevel: 4, sectorId: 'classic_s9', segmentIndex: 1, maxSectorIndex: 9, seed: 7 }));
  await until(() => { const s = window.__fireSharkerDebug.getSnapshot(); return s && s.screen === 'combat' && s.sectorId === 'classic_s9' && s.tick > 5; });
  await park(135);
  await ticks(60); await shot('entry-t60');
  await ticks(300); await shot('full');
  await ticks(37); await shot('full-b');
  if (only === 'full') process.exit(0);
  // one craft down: the port (amber) escort is finished by the pilot's fire; the starboard escort is at tier 2
  const L = 'boss_c9_hovercraft_trio_escort_l', R = 'boss_c9_hovercraft_trio_escort_r';
  await damage(null, [R], null, 0.3);
  fireOn = true;
  for (let i = 0; i < 40; i++) { await damage(0.75, [L], await partX(L)); await ticks(3); if (!(await page.evaluate((L) => window.__fireSharkerDebug.getWorldState().pools.enemies.some((e) => e.active && e.bossPartId === L), L))) break; }
  fireOn = false; await park(135);
  await ticks(12); await shot('one-spin-u12');
  await ticks(16); await shot('one-spin-u28');
  await ticks(20); await shot('one-crash-u48');
  await ticks(70); await shot('one-wreck-u118');
  // near death: the starboard escort and both guns gone, the core open and low
  fireOn = true;
  for (const id of [R, 'boss_c9_hovercraft_trio_gun_l', 'boss_c9_hovercraft_trio_gun_r']) {
    for (let i = 0; i < 40; i++) { await damage(0.2, [id], await partX(id)); await ticks(3); if (!(await page.evaluate((id) => window.__fireSharkerDebug.getWorldState().pools.enemies.some((e) => e.active && e.bossPartId === id), id))) break; }
  }
  fireOn = false; await park(135); await damage(0.2, [], 135); await ticks(50);
  await shot('near');
  await ticks(23); await shot('near-b');
  // defeat sequence
  fireOn = true;
  await damage(0.0, [], 135);
  for (let i = 0; i < 300; i++) { await ticks(1); if (await page.evaluate(() => !window.__fireSharkerDebug.getWorldState().boss.active)) break; }
  fireOn = false;
  for (const [n, name] of [[20, 'wreck-a20'], [50, 'wreck-a70'], [22, 'wreck-a92'], [18, 'wreck-a110'], [25, 'wreck-a135']]) { await ticks(n); await shot(name); }
} finally {
  await browser.close();
  server.kill();
}
