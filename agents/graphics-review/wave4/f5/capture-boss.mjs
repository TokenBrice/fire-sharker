#!/usr/bin/env node
// f5 evidence: in-game captures of the Classic Stage 2 (c2) or Stage 3 (c3) boss at full, mid, near death and wreck,
// on the v0.7 bridge (`window.__FIRE_SHARKER__`). Ported from rollout/b3/capture-c3.mjs.
//   node agents/graphics-review/wave4/f5/capture-boss.mjs --boss c2|c3 --out <dir> [--port 4325] [--query v8art=1] [--label x]
import { chromium } from '@playwright/test';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const CANVAS = '[data-testid="playfield-mount"] canvas';
const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i >= 0 ? process.argv[i + 1] : d; };
const port = Number(arg('port', '4325'));
if (port === 4173) throw new Error('4173 reserved');
const boss = arg('boss', 'c3');
const out = resolve(arg('out', `agents/graphics-review/captures/f5-${boss}`));
const query = arg('query', 'v8art=1');
const label = arg('label', 'after');
const only = arg('only', 'all');
mkdirSync(out, { recursive: true });
const B = boss === 'c2'
  ? { sector: 'classic_s2', seg: 1, core: 'boss_c2_gantry_core', mid: [[85, ['boss_c2_gantry_turret_l']], [185, ['boss_c2_gantry_tread_r']]],
      near: [[185, ['boss_c2_gantry_turret_r']], [85, ['boss_c2_gantry_tread_l']], [135, ['boss_c2_gantry_crawler']]] }
  : { sector: 'classic_s3', seg: 1, core: 'boss_c3_battleship_core', mid: [[85, ['boss_c3_battleship_flak_fl']], [185, ['boss_c3_battleship_flak_rr']]],
      near: [[185, ['boss_c3_battleship_flak_fr']], [85, ['boss_c3_battleship_flak_rl']], [135, ['boss_c3_battleship_hatch']]] };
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
  const damage = (frac, parts, pilotX, core) => page.evaluate(({ frac, parts, pilotX, core }) => {
    const w = window.__FIRE_SHARKER__.getWorldState();
    w.boss.coreHpSub = Math.max(1, Math.floor(w.boss.coreMaxHpSub * frac));
    for (const en of w.pools.enemies) {
      if (!en.active) continue;
      if (parts.includes(en.bossPartId)) en.hpSub = 1;
      if (en.bossPartId === core) en.hpSub = w.boss.coreHpSub;
    }
    if (pilotX !== undefined) { w.players[0].x = pilotX * 256; w.players[0].prevX = w.players[0].x; }
    return w.boss.coreHpSub;
  }, { frac, parts, pilotX, core });
  await page.evaluate((a) => window.__FIRE_SHARKER__.startDirectCombat({ mode: 'solo', weapon: 'wpn_spread', startWeaponLevel: 4, sectorId: a.sector, segmentIndex: a.seg, maxSectorIndex: 9, seed: 7, ...(a.q ? { graphicsQuality: a.q } : {}) }), { ...B, q: arg('quality', '') });
  await until((id) => { const s = window.__FIRE_SHARKER__.getSnapshot(); return s && s.screen === 'combat' && s.sectorId === id && s.tick > 5; }, B.sector);
  await ticks(60); await shot('entry-t60');
  await ticks(300); await shot('full');
  if (only === 'full') process.exit(0);
  fireOn = true;
  for (const [x, ids] of B.mid) { await damage(0.4, ids, x, B.core); await ticks(40); }
  fireOn = false; await page.evaluate(() => { const w = window.__FIRE_SHARKER__.getWorldState(); w.players[0].x = 135 * 256; }); await ticks(30);
  await shot('mid');
  fireOn = true;
  for (const [x, ids] of B.near) { await damage(0.2, ids, x, B.core); await ticks(40); }
  fireOn = false; await page.evaluate((core) => { const w = window.__FIRE_SHARKER__.getWorldState(); w.players[0].x = 135 * 256; w.boss.coreHpSub = Math.floor(w.boss.coreMaxHpSub * 0.12); for (const en of w.pools.enemies) if (en.active && en.bossPartId === core) en.hpSub = w.boss.coreHpSub; }, B.core); await ticks(60);
  await shot('near');
  if (only === 'near') { await ticks(7); await shot('near-b'); await ticks(13); await shot('near-c'); process.exit(0); }
  fireOn = true;
  await page.evaluate((core) => { const w = window.__FIRE_SHARKER__.getWorldState(); w.boss.coreHpSub = 1; for (const en of w.pools.enemies) if (en.active && en.bossPartId === core) en.hpSub = 1; }, B.core);
  for (let i = 0; i < 300; i++) { await ticks(1); if (await page.evaluate(() => !window.__FIRE_SHARKER__.getWorldState().boss.active)) break; }
  fireOn = false;
  for (const [n, name] of [[20, 'wreck-a20'], [50, 'wreck-a70'], [15, 'wreck-a85'], [10, 'wreck-a95'], [15, 'wreck-a110'], [25, 'wreck-a135'], [65, 'wreck-a200']]) { await ticks(n); await shot(name); }
} finally {
  await browser.close();
  server.kill();
}
