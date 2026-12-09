#!/usr/bin/env node
// v09 e2: Fire Shark flank readability capture. Same frozen-clock / debug-bridge approach as tools/gfx/capture.mjs,
// plus a per-frame JSON of every active enemy bullet, the pilot and the renderer's own L4 coverage readout.
//   node agents/graphics-review/v09/e2/flankCapture.mjs --root <tree with dist/> --out <dir> --level 4
//     [--stages classic-s2,core-s1] [--frames 24] [--step 5] [--port 4196] [--seed 7] [--viewport 1280x720] [--dist <built dir>]
// The pilot sits at the spawn point (no movement input) with autofire on and i-frames topped up, so enemy bullets
// aimed at it pass through the flank area right in front of the plane.
import { chromium } from '@playwright/test';
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const a = { port: 4196, seed: 7, frames: 24, step: 5, stages: 'classic-s2,core-s1', viewport: '1280x720', level: 4 };
const argv = process.argv.slice(2);
for (let i = 0; i < argv.length; i++) if (argv[i].startsWith('--')) a[argv[i].slice(2)] = argv[++i];
const ROOT = resolve(a.root);
const OUT = resolve(a.out);
mkdirSync(OUT, { recursive: true });
const [vw, vh] = a.viewport.split('x').map(Number);
const CANVAS = '[data-testid="playfield-mount"] canvas';
const CORE = ['sec_1_emerald_foothills', 'sec_2_azure_armada'];
const sectorOf = (s) => (s.startsWith('classic') ? s.replace('-', '_') : CORE[Number(s.slice(6)) - 1]);
// Boss segment: Classic stages have 2 segments (boss = 1), Core stages 8 (boss = 7). Boss fights carry the densest fire.
const bossSeg = (s) => (s.startsWith('classic') ? 1 : 7);

const server = spawn(process.execPath, [join(ROOT, 'node_modules/vite/bin/vite.js'), 'preview', '--host', '127.0.0.1', '--port', String(a.port), '--strictPort', ...(a.dist ? ['--outDir', a.dist] : [])], { cwd: ROOT, stdio: 'ignore' });
for (let i = 0; i < 100; i++) {
  try { if ((await fetch(`http://127.0.0.1:${a.port}/`)).ok) break; } catch { /* not up */ }
  await new Promise((r) => setTimeout(r, 100));
}
const browser = await chromium.launch({ args: ['--use-gl=angle', '--enable-unsafe-swiftshader'] });
const frames = [];
try {
  const page = await browser.newPage({ viewport: { width: vw, height: vh } });
  await page.addInitScript(() => Object.defineProperty(navigator, 'getGamepads', { value: () => [], configurable: true }));
  page.on('pageerror', (e) => console.log('pageerror', e.message));
  await page.clock.install({ time: 0 });
  await page.goto(`http://127.0.0.1:${a.port}/`);
  await page.clock.pauseAt(1000);
  async function until(pred, arg, max = 3000) {
    for (let i = 0; i < max; i++) { if (await page.evaluate(pred, arg)) return; await page.clock.runFor(16); }
    throw new Error('condition not met');
  }
  const assist = () => page.evaluate(() => {
    const dbg = window.__FIRE_SHARKER__;
    const w = dbg.getWorldState();
    if (w) w.players[0].iFrames = 100000;
    if (w && w.phase === 'RefitOffer' && w.refitOffer?.active) dbg.dispatchDraftAction(0, 'pick_0');
    return w?.tick ?? 0;
  });
  async function tickTo(target) {
    for (let g = 0; g < 4000; g++) { const left = target - (await assist()); if (left <= 0) return; await page.clock.runFor(left > 40 ? 16 * 30 : 16); }
    throw new Error('tick not reached');
  }
  await until(() => Boolean(window.__FIRE_SHARKER__));
  for (const short of a.stages.split(',')) {
    const sectorId = sectorOf(short);
    await page.evaluate((o) => window.__FIRE_SHARKER__.startDirectCombat({ mode: 'solo', weapon: 'wpn_flamer', p2Weapon: null, startWeaponLevel: o.level,
      sectorId: o.sectorId, segmentIndex: o.seg, maxSectorIndex: o.sectorId.startsWith('classic') ? 9 : 5, seed: o.seed }), { sectorId, seg: bossSeg(short), seed: Number(a.seed), level: Number(a.level) });
    await until((id) => { const s = window.__FIRE_SHARKER__.getSnapshot(); return s && s.screen === 'combat' && s.sectorId === id && s.tick > 5 && Boolean(document.querySelector('[data-testid="playfield-mount"] canvas')); }, sectorId);
    const t0 = await assist();
    await tickTo(t0 + 360);
    for (let f = 0; f < Number(a.frames); f++) {
      await tickTo((await assist()) + Number(a.step));
      await page.clock.runFor(16);
      const name = `${short}-L${a.level}-f${String(f).padStart(2, '0')}`;
      await page.locator(CANVAS).screenshot({ path: join(OUT, `${name}.png`) });
      const st = await page.evaluate(() => {
        const dbg = window.__FIRE_SHARKER__;
        const w = dbg.getWorldState();
        const p = w.players[0];
        const bullets = [];
        for (const b of w.pools.enemyBullets) if (b.active) bullets.push({ x: b.x / 256, y: b.y / 256, r: b.radiusFx / 256 });
        const cov = dbg.getCoverageStats();
        const c = document.querySelector('[data-testid="playfield-mount"] canvas').getBoundingClientRect();
        return { tick: w.tick, level: p.weaponLevel, px: p.x / 256, py: p.y / 256, bullets, coverageRatio: cov.coverageRatio, coveredPx: cov.coveredPx, cw: c.width, ch: c.height };
      });
      frames.push({ name, stage: short, ...st });
    }
    console.log(short, 'done', frames.length);
  }
} finally {
  writeFileSync(join(OUT, 'frames.json'), JSON.stringify(frames));
  await browser.close();
  server.kill();
}
