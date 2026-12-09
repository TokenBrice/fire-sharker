#!/usr/bin/env node
// x1 in-game capture (own copy of tools/gfx/capture.mjs, extended with level / co-op / Overhaul mask; never edits the
// shared tool). Needs `pnpm build` first. Frozen page clock, deterministic per seed.
//   node agents/graphics-review/wave4/x1/capture-x1.mjs --port 4311 --out <dir> --weapon wpn_beam \
//     --cases "classic-s2:start:1:solo,classic-s2:mid:6:coop" [--mask 0] [--query v8art=1] [--seed 7] [--wait 240] [--film 0]
import { chromium } from '@playwright/test';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const CANVAS = '[data-testid="playfield-mount"] canvas';
const o = { port: 4311, seed: 7, weapon: 'wpn_beam', query: 'v8art=1', mask: '0', wait: '240', viewport: '1280x960', film: '0' };
const argv = process.argv.slice(2).filter((a) => a !== '--');
for (let i = 0; i < argv.length; i++) if (argv[i].startsWith('--')) o[argv[i].slice(2)] = argv[++i];
if (Number(o.port) === 4173) throw new Error('4173 reserved');
o.out = resolve(ROOT, o.out ?? 'agents/graphics-review/captures/x1');
mkdirSync(o.out, { recursive: true });
const [vw, vh] = o.viewport.split('x').map(Number);
const SCROLL = { start: 0, early: 700, mid: 1600, late: 3200 };

const server = spawn(process.execPath, [join(ROOT, 'node_modules/vite/bin/vite.js'), 'preview', '--host', '127.0.0.1', '--port', String(o.port), '--strictPort', ...(o.dist ? ['--outDir', o.dist] : [])], { cwd: ROOT, stdio: 'ignore' });
for (let i = 0; i < 100; i++) {
  try { if ((await fetch(`http://127.0.0.1:${o.port}/`)).ok) break; } catch { /* not up */ }
  await new Promise((r) => setTimeout(r, 100));
}
const browser = await chromium.launch({ args: ['--use-gl=angle', '--enable-unsafe-swiftshader'] });
try {
  const page = await browser.newPage({ viewport: { width: vw, height: vh } });
  await page.addInitScript(() => Object.defineProperty(navigator, 'getGamepads', { value: () => [], configurable: true }));
  page.on('pageerror', (e) => console.log('pageerror', e.message));
  await page.clock.install({ time: 0 });
  await page.goto(`http://127.0.0.1:${o.port}/?${o.query}`);
  await page.clock.pauseAt(1000);
  const until = async (pred, arg, max = 3000) => {
    for (let i = 0; i < max; i++) { if (await page.evaluate(pred, arg)) return; await page.clock.runFor(16); }
    throw new Error('condition not met');
  };
  const assist = () => page.evaluate((mask) => {
    const dbg = window.__FIRE_SHARKER__;
    const w = dbg.getWorldState();
    if (w) for (const p of w.players) { if (p) { p.iFrames = 100000; if (mask) p.upgradeMask = mask; } }
    if (w && w.phase === 'RefitOffer' && w.refitOffer?.active) { dbg.dispatchDraftAction(0, 'pick_0'); dbg.dispatchDraftAction(1, 'pick_0'); }
    return w?.tick ?? 0;
  }, Number(o.mask));
  const tickTo = async (target) => {
    for (let g = 0; g < 4000; g++) { const left = target - (await assist()); if (left <= 0) return; await page.clock.runFor(left > 40 ? 16 * 30 : 16); }
  };
  const tick = () => page.evaluate(() => window.__FIRE_SHARKER__.getWorldState()?.tick ?? 0);
  await until(() => Boolean(window.__FIRE_SHARKER__));
  for (const c of o.cases.split(',')) {
    const [stage, cp, lvl, mode] = c.split(':');
    const sectorId = stage.replace('-', '_');
    try {
      await page.evaluate((a) => window.__FIRE_SHARKER__.startDirectCombat({ mode: a.mode, weapon: a.weapon, p2Weapon: a.mode === 'coop' ? a.weapon : null,
        startWeaponLevel: a.level, sectorId: a.sectorId, segmentIndex: 0, maxSectorIndex: 9, seed: a.seed }), { mode, weapon: o.weapon, level: Number(lvl), sectorId, seed: Number(o.seed) });
      await until((id) => { const s = window.__FIRE_SHARKER__.getSnapshot(); return s && s.screen === 'combat' && s.sectorId === id && s.tick > 5 && Boolean(document.querySelector('[data-testid="playfield-mount"] canvas')); }, sectorId);
      // Co-op: P2 sits to the right of P1 and fires too (worst case: both columns / swarms on screen).
      await page.evaluate((mode) => { const w = window.__FIRE_SHARKER__.getWorldState(); if (mode === 'coop' && w.players[1]) w.players[1].autofireEnabled = true; w.players[0].autofireEnabled = true; }, mode);
      const px = SCROLL[cp] ?? Number(cp);
      if (px) { await tickTo((await tick()) + 140); await page.evaluate((d) => { const t = window.__FIRE_SHARKER__.getWorldState().timeline; t.segmentScrollPxFx += d * 256; t.totalScrollPxFx += d * 256; }, px - 260); }
      await tickTo((await tick()) + Number(o.wait));
      await page.clock.runFor(16);
      const name = `${o.weapon.replace('wpn_', '')}-${stage}-${cp}-lv${lvl}-${mode}${Number(o.mask) ? `-m${o.mask}` : ''}`;
      await page.locator(CANVAS).screenshot({ path: join(o.out, `${name}.png`) });
      for (let f = 0; f < Number(o.film); f++) {
        await tickTo((await tick()) + 2);
        await page.clock.runFor(16);
        await page.locator(CANVAS).screenshot({ path: join(o.out, `${name}-f${f}.png`) });
      }
      console.log('ok', name);
    } catch (e) { console.log('FAIL', c, String(e.message).split('\n')[0]); }
  }
} finally {
  await browser.close();
  server.kill();
}
