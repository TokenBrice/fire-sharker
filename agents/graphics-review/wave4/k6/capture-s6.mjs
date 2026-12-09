#!/usr/bin/env node
// k6 evidence: in-game captures of the Core Stage 6 final boss `boss_s6_otakebi` through every phase and mode: the
// entrance (shadow sweeping in, breaking down through the cloud bank), cruise mode at full strength, batteries knocked
// out one by one, the Wing-Break jet-mode transformation, the pylons, the Core Overdrive damage tiers and the defeat
// sequence (break-up, falling through the clouds). Frozen-clock harness like tools/gfx/capture.mjs, driven through the
// v0.7 debug bridge `window.__FIRE_SHARKER__`: parts are pre-damaged to 1 HP and the invulnerable pilot's own fire
// finishes them; core HP is lowered directly for the damage tiers.
//   node agents/graphics-review/wave4/k6/capture-s6.mjs --out <dir> [--port 4356] [--query v8art=1] [--label x] [--quick]
import { chromium } from '@playwright/test';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const CANVAS = '[data-testid="playfield-mount"] canvas';
const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i >= 0 ? process.argv[i + 1] : d; };
const port = Number(arg('port', '4356'));
if (port === 4173) throw new Error('4173 reserved');
const out = resolve(arg('out', 'agents/graphics-review/captures/s6'));
const query = arg('query', 'v8art=1');
const label = arg('label', 'after');
const quick = process.argv.includes('--quick');
const only = arg('only', '');
mkdirSync(out, { recursive: true });
if (!existsSync(join(ROOT, 'dist/index.html'))) throw new Error('dist/ missing: pnpm build first');
const server = spawn(process.execPath, [join(ROOT, 'node_modules/vite/bin/vite.js'), 'preview', '--host', '127.0.0.1', '--port', String(port), '--strictPort'], { cwd: ROOT, stdio: 'ignore' });
for (let i = 0; i < 100; i++) { try { if ((await fetch(`http://127.0.0.1:${port}/`)).ok) break; } catch { /* */ } await new Promise((r) => setTimeout(r, 100)); }
const browser = await chromium.launch({ args: ['--use-gl=angle', '--enable-unsafe-swiftshader'] });
const P = (k) => `boss_s6_otakebi_${k}`;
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
    const api = window.__FIRE_SHARKER__;
    const w = api.getWorldState();
    if (w) { for (const p of w.players) { p.iFrames = 100000; p.autofireEnabled = fire; } }
    if (api.getSnapshot()?.phase === 'RefitOffer') api.dispatchDraftAction(0, 'pick_0');
    return w?.tick ?? 0;
  }, fire);
  let fireOn = false;
  async function ticks(n) {
    const t0 = await assist(fireOn);
    for (let g = 0; g < 4000; g++) { const left = t0 + n - (await assist(fireOn)); if (left <= 0) return; await page.clock.runFor(left > 40 ? 16 * 30 : 16); }
  }
  const shot = async (name) => {
    if (only && !only.split(',').some((o) => name.startsWith(o))) return;
    await page.clock.runFor(16);
    await page.locator(CANVAS).screenshot({ path: join(out, `${label}-${name}.png`) });
    const st = await page.evaluate(() => { const w = window.__FIRE_SHARKER__.getWorldState(); return w ? `tick ${w.tick} phase ${w.boss.phaseIndex} active ${w.boss.active}` : ''; });
    console.log(name, st);
  };
  const pilot = (x, y) => page.evaluate(({ x, y }) => { const w = window.__FIRE_SHARKER__.getWorldState(); const p = w.players[0]; p.x = x * 256; p.prevX = p.x; if (y !== undefined) { p.y = y * 256; p.prevY = p.y; } }, { x, y });
  /** Pre-damage the named parts to 1 HP (the pilot's fire finishes them) and optionally set the core HP fraction. */
  const damage = (parts, pilotX, frac) => page.evaluate(({ parts, pilotX, frac }) => {
    const w = window.__FIRE_SHARKER__.getWorldState();
    if (frac !== undefined) w.boss.coreHpSub = Math.max(1, Math.floor(w.boss.coreMaxHpSub * frac));
    for (const en of w.pools.enemies) {
      if (!en.active) continue;
      if (parts.includes(en.bossPartId)) en.hpSub = 1;
      if (frac !== undefined && en.bossPartId === 'boss_s6_otakebi_core') en.hpSub = w.boss.coreHpSub;
    }
    if (pilotX !== undefined) { w.players[0].x = pilotX * 256; w.players[0].prevX = w.players[0].x; }
    return w.boss.phaseIndex;
  }, { parts, pilotX, frac });
  const setHp = (frac) => damage([], undefined, frac);
  const phase = () => page.evaluate(() => window.__FIRE_SHARKER__.getWorldState().boss.phaseIndex);

  await page.evaluate(() => window.__FIRE_SHARKER__.startDirectCombat({ mode: 'solo', weapon: 'wpn_spread', startWeaponLevel: 4, sectorId: 'sec_6_sky_citadel', segmentIndex: 7, maxSectorIndex: 5, seed: 7 }));
  await until(() => { const s = window.__FIRE_SHARKER__.getSnapshot(); return s && s.screen === 'combat' && s.tick > 5; });
  await until(() => window.__FIRE_SHARKER__.getWorldState()?.boss.active, undefined, 8000);
  await pilot(135, 310);
  await ticks(14); await shot('entry-t14');
  await ticks(30); await shot('entry-t44');
  await ticks(30); await shot('entry-t74');
  if (!quick) { await ticks(30); await shot('entry-t104'); }
  await ticks(quick ? 80 : 50); await shot('cruise-full');
  if (!quick) { await ticks(23); await shot('cruise-full-b'); }
  // phase 1: batteries knocked out one by one (front-left first, then rear-right)
  fireOn = true;
  await damage([P('wing_fl')], 83); await ticks(40);
  fireOn = false; await pilot(135); await ticks(40); await shot('cruise-fl-down');
  fireOn = true;
  await damage([P('wing_rr')], 185); await ticks(40);
  await damage([P('wing_fr')], 187); await ticks(40);
  await damage([P('wing_rl')], 85); await ticks(30);
  for (let i = 0; i < 20 && (await phase()) < 1; i++) { await damage([P('wing_rl'), P('wing_fr'), P('wing_rr'), P('wing_fl')], i % 2 ? 85 : 185); await ticks(10); }
  fireOn = false; await pilot(135);
  await shot('jet-t0');
  await ticks(8); await shot('jet-t8');
  await ticks(16); await shot('jet-t24');
  await ticks(40); await shot('jet-full');
  if (!quick) { await ticks(19); await shot('jet-full-b'); }
  // phase 2: pylons knocked out (left first)
  fireOn = true;
  await damage([P('pylon_l')], 109); await ticks(40);
  fireOn = false; await pilot(135); await ticks(30); await shot('jet-pylon-l-down');
  fireOn = true;
  for (let i = 0; i < 20 && (await phase()) < 2; i++) { await damage([P('pylon_r'), P('pylon_l')], i % 2 ? 109 : 161); await ticks(12); }
  fireOn = false; await pilot(135);
  await ticks(10); await shot('od-t10');
  await ticks(40); await shot('od-tier0');
  await setHp(0.62); await ticks(40); await shot('od-tier1');
  await setHp(0.4); await ticks(40); await shot('od-tier2');
  await setHp(0.2); await ticks(40); await shot('od-tier3');
  if (!quick) { await ticks(17); await shot('od-tier3-b'); }
  // defeat sequence
  fireOn = true;
  await setHp(0.0000001);
  for (let i = 0; i < 300; i++) { await ticks(1); if (await page.evaluate(() => !window.__FIRE_SHARKER__.getWorldState().boss.active)) break; }
  fireOn = false;
  for (const [n, name] of [[16, 'wreck-a16'], [30, 'wreck-a46'], [30, 'wreck-a76'], [16, 'wreck-a92'], [20, 'wreck-a112'], [20, 'wreck-a132'], [20, 'wreck-a152']]) { await ticks(n); await shot(name); }
} finally {
  await browser.close();
  server.kill();
}
