#!/usr/bin/env node
// k4 evidence: in-game captures of the Core Sector 4 boss (`boss_s4_twin_leviathan`) at full health, one hull down,
// near death and through the defeat sequence. Same frozen-clock harness as tools/gfx/capture.mjs (v0.7 bridge
// `window.__FIRE_SHARKER__`); damage is driven by lowering part HP in the debug world and letting the invulnerable
// pilot's own fire finish the parts, so the sim handles every death normally.
//   node agents/graphics-review/wave4/k4/capture-k4.mjs --out <dir> [--port 4354] [--query v8art=1] [--label x] [--only full,one]
import { chromium } from '@playwright/test';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const CANVAS = '[data-testid="playfield-mount"] canvas';
const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i >= 0 ? process.argv[i + 1] : d; };
const port = Number(arg('port', '4354'));
if (port === 4173) throw new Error('4173 reserved');
const out = resolve(arg('out', 'agents/graphics-review/captures/k4'));
const query = arg('query', 'v8art=1');
const label = arg('label', 'after');
const stopAfter = arg('stop', 'all');
mkdirSync(out, { recursive: true });
if (!existsSync(join(ROOT, 'dist/index.html'))) throw new Error('dist/ missing: pnpm build first');
const server = spawn(process.execPath, [join(ROOT, 'node_modules/vite/bin/vite.js'), 'preview', '--host', '127.0.0.1', '--port', String(port), '--strictPort'], { cwd: ROOT, stdio: 'ignore' });
for (let i = 0; i < 100; i++) { try { if ((await fetch(`http://127.0.0.1:${port}/`)).ok) break; } catch { /* */ } await new Promise((r) => setTimeout(r, 100)); }
const browser = await chromium.launch({ args: ['--use-gl=angle', '--enable-unsafe-swiftshader'] });
const P = 'boss_s4_twin_leviathan_';
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  await page.addInitScript(() => Object.defineProperty(navigator, 'getGamepads', { value: () => [], configurable: true }));
  page.on('pageerror', (e) => console.log('pageerror', e.message));
  await page.clock.install({ time: 0 });
  await page.goto(`http://127.0.0.1:${port}/${query ? `?${query}` : ''}`);
  await page.clock.pauseAt(1000);
  const until = async (pred, a, max = 3000) => { for (let i = 0; i < max; i++) { if (await page.evaluate(pred, a)) return; await page.clock.runFor(16); } throw new Error('timeout'); };
  await until(() => Boolean(window.__FIRE_SHARKER__));
  let fireOn = false;
  let pilotX = 135;
  const assist = () => page.evaluate(({ fire, pilotX }) => {
    const dbg = window.__FIRE_SHARKER__;
    const w = dbg.getWorldState();
    if (w) {
      w.players[0].iFrames = 100000; w.players[0].autofireEnabled = fire;
      w.players[0].x = pilotX * 256; w.players[0].prevX = w.players[0].x;
      if (w.phase === 'RefitOffer' && w.refitOffer?.active) dbg.dispatchDraftAction(0, 'pick_0');
    }
    return w?.tick ?? 0;
  }, { fire: fireOn, pilotX });
  async function ticks(n) {
    const t0 = await assist();
    for (let g = 0; g < 4000; g++) { const left = t0 + n - (await assist()); if (left <= 0) return; await page.clock.runFor(left > 40 ? 16 * 30 : 16); }
  }
  const shot = async (name) => { await page.clock.runFor(16); await page.locator(CANVAS).screenshot({ path: join(out, `${label}-${name}.png`) }); console.log(name); };
  /** Set the named parts' HP: a fraction of max (0 -> 1 HP so the pilot's fire finishes them). */
  const setHp = (spec) => page.evaluate(({ spec, P }) => {
    const w = window.__FIRE_SHARKER__.getWorldState();
    for (const en of w.pools.enemies) {
      if (!en.active || !en.bossPartId) continue;
      const k = en.bossPartId.slice(P.length);
      if (k in spec) en.hpSub = spec[k] > 0 ? Math.max(1, Math.floor(en.maxHpSub * spec[k])) : 1;
    }
  }, { spec, P });
  const bossX = () => page.evaluate(() => Math.round(window.__FIRE_SHARKER__.getWorldState().boss.x / 256));
  await page.evaluate(() => window.__FIRE_SHARKER__.startDirectCombat({ mode: 'solo', weapon: 'wpn_flamer', startWeaponLevel: 4, sectorId: 'sec_4_scorched_dune', segmentIndex: 7, maxSectorIndex: 5, seed: 7 }));
  await until(() => { const s = window.__FIRE_SHARKER__.getSnapshot(); return s && s.screen === 'combat' && s.sectorId === 'sec_4_scorched_dune' && s.tick > 5; });
  await ticks(150); await shot('entry');
  await ticks(210); await shot('full');
  await ticks(37); await shot('full-b');
  if (stopAfter === 'full') throw new Error('stop');
  // one hull down: the port hull's turrets and core die (pilot under the port hull)
  fireOn = true;
  await setHp({ turret_fl: 0, turret_rl: 0, core_l: 0 });
  for (let i = 0; i < 40; i++) { pilotX = (await bossX()) - 40; await ticks(6); }
  await setHp({ core_l: 0 });
  for (let i = 0; i < 40; i++) { pilotX = (await bossX()) - 34; await ticks(6); if (await page.evaluate((P) => !window.__FIRE_SHARKER__.getWorldState().pools.enemies.some((e) => e.active && e.bossPartId === `${P}core_l`), P)) break; }
  fireOn = false; pilotX = 135; await ticks(80);
  await shot('one-down');
  await ticks(29); await shot('one-down-b');
  // near death: the starboard turrets die, the starboard core at 15%
  fireOn = true;
  await setHp({ turret_fr: 0, turret_rr: 0 });
  for (let i = 0; i < 40; i++) { pilotX = (await bossX()) + 46; await ticks(6); if (await page.evaluate((P) => !window.__FIRE_SHARKER__.getWorldState().pools.enemies.some((e) => e.active && (e.bossPartId === `${P}turret_fr` || e.bossPartId === `${P}turret_rr`)), P)) break; }
  fireOn = false; pilotX = 135;
  await setHp({ core_r: 0.15 }); await ticks(70);
  await shot('near');
  await ticks(23); await shot('near-b');
  // defeat sequence
  fireOn = true;
  await setHp({ core_r: 0 });
  for (let i = 0; i < 300; i++) { pilotX = (await bossX()) + 34; await ticks(1); if (await page.evaluate(() => !window.__FIRE_SHARKER__.getWorldState().boss.active)) break; }
  fireOn = false; pilotX = 135;
  for (const [n, name] of [[20, 'wreck-a20'], [40, 'wreck-a60'], [30, 'wreck-a90'], [30, 'wreck-a120']]) { await ticks(n); await shot(name); }
} catch (e) { if (e.message !== 'stop') throw e; } finally {
  await browser.close();
  server.kill();
}
