#!/usr/bin/env node
// p1 (v7-planes-jets): in-game P1/P2 side-by-side capture of one jet over Classic Stage 2 (co-op run, both pilots
// flying the same plane), through the v0.7 debug bridge. Prerequisite: `pnpm build`.
//   node tools/pixelmask/v7-planes-jets/capture-coop.mjs --weapon wpn_seeker [--port 4301] [--out dir] [--at 1600]
//     [--y 300] [--focus] [--bank -2..2 via --steer left|right] [--wait 90]
// Both pilots are pinned at (x0, y) and (x0 + dx, y) (default 110 / 50; --x0 8 --dx 254 = the sim's x clamp) with iFrames cleared on the captured frame, so they draw opaque
// (tools/gfx/capture.mjs keeps the pilot invulnerable, which draws it semi-transparent). P1 holds focus with --focus
// (hitbox dot, brackets, graze ring). --steer holds P1's left/right input for the last frames so the bank frames show.
import { chromium } from '@playwright/test';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isMain } from '../../gfx/cli.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const CANVAS = '[data-testid="playfield-mount"] canvas';
const o = { port: 4301, weapon: 'wpn_seeker', out: 'agents/graphics-review/captures/p1-coop', at: 1600, y: 300, x0: 110, dx: 50, wait: 90, steer: '', name: '' };

if (isMain(import.meta.url, { flags: ['--focus'], values: ['--port', '--weapon', '--out', '--at', '--y', '--x0', '--dx', '--wait', '--steer', '--name'] })) {
  const argv = process.argv.slice(2).filter((a) => a !== '--');
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i].slice(2);
    o[k] = k === 'focus' ? true : argv[++i];
  }
  if (Number(o.port) === 4173) throw new Error('port 4173 is reserved');
  const out = resolve(ROOT, o.out);
  mkdirSync(out, { recursive: true });
  if (!existsSync(join(ROOT, 'dist/index.html'))) throw new Error('dist/ missing: run `pnpm build` first');
  const server = spawn(process.execPath, [join(ROOT, 'node_modules/vite/bin/vite.js'), 'preview', '--host', '127.0.0.1', '--port', String(o.port), '--strictPort'], { cwd: ROOT, stdio: 'ignore' });
  for (let i = 0; i < 100; i++) {
    try { if ((await fetch(`http://127.0.0.1:${o.port}/`)).ok) break; } catch { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 100));
  }
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--enable-unsafe-swiftshader'] });
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    await page.addInitScript(() => Object.defineProperty(navigator, 'getGamepads', { value: () => [], configurable: true }));
    page.on('pageerror', (e) => console.log('pageerror', e.message));
    await page.clock.install({ time: 0 });
    await page.goto(`http://127.0.0.1:${o.port}/`);
    await page.clock.pauseAt(1000);
    const until = async (pred, arg, max = 3000) => {
      for (let i = 0; i < max; i++) { if (await page.evaluate(pred, arg)) return; await page.clock.runFor(16); }
      throw new Error('condition not met');
    };
    await until(() => Boolean(window.__FIRE_SHARKER__));
    await page.evaluate((w) => window.__FIRE_SHARKER__.startDirectCombat({ mode: 'coop', weapon: w, p2Weapon: w, startWeaponLevel: 4,
      sectorId: 'classic_s2', segmentIndex: 0, maxSectorIndex: 9, seed: 7 }), o.weapon);
    await until(() => { const s = window.__FIRE_SHARKER__.getSnapshot(); return s && s.screen === 'combat' && s.tick > 5; });
    const pin = (opaque) => page.evaluate(({ y, x0, dx, opaque }) => {
      const dbg = window.__FIRE_SHARKER__;
      const w = dbg.getWorldState();
      if (!w) return 0;
      w.players.forEach((p, i) => {
        if (!p) return;
        p.x = p.prevX = (x0 + dx * i) * 256;
        p.y = p.prevY = y * 256;
        p.iFrames = opaque ? 0 : 100000;
        p.autofireEnabled = true;
      });
      if (w.phase === 'RefitOffer' && w.refitOffer?.active) { dbg.dispatchDraftAction(0, 'pick_0'); dbg.dispatchDraftAction(1, 'pick_0'); }
      return w.tick;
    }, { y: Number(o.y), x0: Number(o.x0), dx: Number(o.dx), opaque });
    for (let i = 0; i < 150; i++) { await pin(false); await page.clock.runFor(16); }
    await page.evaluate((px) => { const t = window.__FIRE_SHARKER__.getWorldState().timeline; t.segmentScrollPxFx += px * 256; t.totalScrollPxFx += px * 256; }, Number(o.at));
    for (let i = 0; i < Number(o.wait); i++) { await pin(false); await page.clock.runFor(16); }
    if (o.focus) await page.evaluate(() => window.__FIRE_SHARKER__.dispatchTestKey('ShiftLeft', true));
    if (o.steer) await page.evaluate((k) => window.__FIRE_SHARKER__.dispatchTestKey(k, true), o.steer === 'left' ? 'ArrowLeft' : 'ArrowRight');
    for (let i = 0; i < 12; i++) { await pin(true); await page.clock.runFor(16); }
    const name = o.name || `${o.weapon}${o.focus ? '-focus' : ''}${o.steer ? `-${o.steer}` : ''}`;
    await page.locator(CANVAS).screenshot({ path: join(out, `${name}-canvas.png`) });
    console.log('wrote', join(out, `${name}-canvas.png`));
  } finally {
    await browser.close();
    server.kill();
  }
}
