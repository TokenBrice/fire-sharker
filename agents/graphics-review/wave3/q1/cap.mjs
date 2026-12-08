#!/usr/bin/env node
// q1 throwaway: in-game captures of c-fort / c-rail units (same debug-bridge approach as tools/gfx/capture.mjs).
// node agents/graphics-review/wave3/q1/cap.mjs <outDir> <shots.json> [port]
// shots.json: [{ name, sector, seg?, scrollPx, wait, holdFire?, frames?: [ticks...] , weak?: true }]
// Writes <name>[-tN]-canvas.png and <name>[-tN].json (enemies: id, x, y px logical, state) into outDir.
import { chromium } from '@playwright/test';
import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const CANVAS = '[data-testid="playfield-mount"] canvas';
const [outDir, shotsFile, portArg] = process.argv.slice(2);
const port = Number(portArg ?? 4271);
const shots = JSON.parse(readFileSync(shotsFile, 'utf8'));
mkdirSync(outDir, { recursive: true });
const proc = spawn(process.execPath, [join(ROOT, 'node_modules/vite/bin/vite.js'), 'preview', '--host', '127.0.0.1', '--port', String(port), '--strictPort'], { cwd: ROOT, stdio: 'ignore' });
for (let i = 0; i < 100; i++) { try { if ((await fetch(`http://127.0.0.1:${port}/`)).ok) break; } catch {} await new Promise((r) => setTimeout(r, 100)); }
const browser = await chromium.launch({ args: ['--use-gl=angle', '--enable-unsafe-swiftshader'] });
try {
  const page = await browser.newPage({ viewport: { width: Number(process.env.VW ?? 1600), height: Number(process.env.VH ?? 1180) } });
  await page.addInitScript(() => Object.defineProperty(navigator, 'getGamepads', { value: () => [], configurable: true }));
  page.on('pageerror', (e) => console.log('pageerror', e.message));
  await page.clock.install({ time: 0 });
  await page.goto(`http://127.0.0.1:${port}/?v8art=1`);
  await page.clock.pauseAt(1000);
  async function until(pred, arg, max = 3000) { for (let i = 0; i < max; i++) { if (await page.evaluate(pred, arg)) return; await page.clock.runFor(16); } throw new Error('until timeout'); }
  await until(() => Boolean(window.__fireSharkerDebug));
  for (const s of shots) {
    try {
      await page.evaluate((a) => window.__fireSharkerDebug.startDirectCombat({ mode: 'solo', airframeId: 'chassis_balanced', weapon: 'wpn_spread', startWeaponLevel: 4,
        sectorId: a.sector, segmentIndex: a.seg ?? 0, maxSectorIndex: a.sector.startsWith('classic') ? 9 : 5, seed: 7 }), s);
      await until((id) => { const x = window.__fireSharkerDebug.getSnapshot(); return x && x.screen === 'combat' && x.sectorId === id && x.tick > 5 && Boolean(document.querySelector('[data-testid="playfield-mount"] canvas')); }, s.sector);
      const assist = () => page.evaluate((hf) => { const w = window.__fireSharkerDebug.getWorldState(); if (w) { w.players[0].iFrames = 100000; if (hf) w.players[0].autofireEnabled = false; }
        if (document.querySelector('[data-testid="retrofit-picker"]')) { window.__fireSharkerDebug.dispatchTestKey('Enter', true); window.__fireSharkerDebug.dispatchTestKey('Enter', false); }
        return w?.tick ?? 0; }, Boolean(s.holdFire));
      async function tickTo(t) { for (let g = 0; g < 6000; g++) { const left = t - (await assist()); if (left <= 0) return; await page.clock.runFor(left > 40 ? 16 * 30 : 16); } }
      const tick0 = await assist();
      await tickTo(tick0 + 140);
      if (s.scrollPx) await page.evaluate((px) => { const t = window.__fireSharkerDebug.getWorldState().timeline; const d = px * 256 - t.segmentScrollPxFx; t.segmentScrollPxFx += d; t.totalScrollPxFx += d; }, s.scrollPx);
      const base = await assist();
      for (const dt of s.frames ?? [s.wait]) {
        await tickTo(base + dt);
        if (s.kill) await page.evaluate((ids) => { const w = window.__fireSharkerDebug.getWorldState(); for (const e of w.pools.enemies) if (e.active && ids.includes(e.enemyId)) { e.hpSub = Math.min(e.hpSub, 1); w.players[0].x = e.x; } }, s.kill);
        await page.clock.runFor(16);
        const name = (s.frames ? `${s.name}-t${dt}` : s.name);
        await page.locator(CANVAS).screenshot({ path: join(outDir, `${name}-canvas.png`) });
        const info = await page.evaluate(() => { const w = window.__fireSharkerDebug.getWorldState(); const c = document.querySelector('[data-testid="playfield-mount"] canvas');
          return { tick: w.tick, scrollPx: Math.round(w.timeline.segmentScrollPxFx / 256), canvas: [c.width, c.height, c.clientWidth, c.clientHeight],
            enemies: w.pools.enemies.filter((e) => e.active).map((e) => ({ id: e.enemyId, x: e.x / 256, y: e.y / 256, vx: e.vx, vy: e.vy, path: e.path, shutterOpen: e.shutterOpen, hp: e.hpSub, max: e.maxHpSub, sp: e.stateParam })) }; });
        writeFileSync(join(outDir, `${name}.json`), JSON.stringify(info, null, 1));
        console.log(name, info.scrollPx, info.enemies.map((e) => `${e.id}@${Math.round(e.x)},${Math.round(e.y)}`).join(' '));
      }
    } catch (e) { console.log('FAIL', s.name, String(e.message).split('\n')[0]); }
  }
} finally { await browser.close(); proc.kill(); }
