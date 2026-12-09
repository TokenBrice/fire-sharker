#!/usr/bin/env node
// Fire Sharker v0.8 (task h1) — full-page captures of the HUD / frame / overlays for UI look-and-fix rounds.
// Prerequisite: `pnpm build`. Serves dist/ with its own `vite preview` and drives the v0.7 debug bridge.
//   node tools/uiart/captureUi.mjs --port 4341 --out <dir> [--query v8art=1] [--viewports 1280x720,1920x1080]
//     [--modes solo,coop] [--scenes title,start,warning,boss,pause,refit,victory,gameover]
// Real-time (not a frozen clock): frames are representative, not byte-identical.
import { chromium } from '@playwright/test';
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const o = { port: 4341, out: 'agents/graphics-review/captures/ui', query: 'v8art=1', viewports: '1920x1080', modes: 'solo', scenes: 'title,start,warning,boss,pause,refit,victory,gameover' };
const argv = process.argv.slice(2).filter((a) => a !== '--');
for (let i = 0; i < argv.length; i++) if (argv[i].startsWith('--')) o[argv[i].slice(2)] = argv[++i];
if (Number(o.port) === 4173) throw new Error('port 4173 is reserved');
const out = resolve(ROOT, o.out);
mkdirSync(out, { recursive: true });

const server = spawn(process.execPath, [join(ROOT, 'node_modules/vite/bin/vite.js'), 'preview', '--host', '127.0.0.1', '--port', String(o.port), '--strictPort'], { cwd: ROOT, stdio: 'ignore' });
for (let i = 0; i < 100; i++) {
  try { if ((await fetch(`http://127.0.0.1:${o.port}/`)).ok) break; } catch { /* not up */ }
  await new Promise((r) => setTimeout(r, 100));
}
const browser = await chromium.launch({ args: ['--use-gl=angle', '--enable-unsafe-swiftshader'] });
const SCENES = o.scenes.split(',');
try {
  for (const vp of o.viewports.split(',')) {
    const [w, h] = vp.split('x').map(Number);
    for (const mode of o.modes.split(',')) {
      const page = await browser.newPage({ viewport: { width: w, height: h } });
      await page.addInitScript(() => Object.defineProperty(navigator, 'getGamepads', { value: () => [], configurable: true }));
      page.on('pageerror', (e) => console.log('pageerror', e.message));
      await page.goto(`http://127.0.0.1:${o.port}/${o.query ? `?${o.query}` : ''}`);
      await page.waitForFunction(() => Boolean(window.__FIRE_SHARKER__));
      const shot = async (name) => {
        const file = join(out, `${vp}-${mode}-${name}.png`);
        await page.screenshot({ path: file });
        const overflow = await page.evaluate(() => {
          const bad = [];
          for (const el of document.querySelectorAll('.fs-wing, .fs-panel, .fs-modal-card, .fs-rb, .fs-boss-strip, .fs-wing-cap')) {
            if (el.scrollWidth > el.clientWidth + 1) bad.push(`${el.className.split(' ').slice(0, 2).join('.')} x+${el.scrollWidth - el.clientWidth}`);
          }
          const doc = document.documentElement;
          if (doc.scrollWidth > doc.clientWidth) bad.push(`page x+${doc.scrollWidth - doc.clientWidth}`);
          return bad;
        });
        console.log(vp, mode, name, overflow.length ? `OVERFLOW ${overflow.join(', ')}` : 'ok');
      };
      const launch = async (opts) => {
        await page.evaluate((a) => window.__FIRE_SHARKER__.startDirectCombat(a), { mode, weapon: 'wpn_flamer', p2Weapon: mode === 'coop' ? 'wpn_spread' : null, startWeaponLevel: 4, seed: 7, ...opts });
        await page.waitForFunction(() => { const s = window.__FIRE_SHARKER__.getSnapshot(); return s && s.screen === 'combat' && s.tick > 2; });
        await page.evaluate(() => { for (const p of window.__FIRE_SHARKER__.getWorld().players) p.iFrames = 100000; });
      };
      const waitTick = (t) => page.waitForFunction((t) => (window.__FIRE_SHARKER__.getWorld()?.tick ?? 0) >= t, t, { timeout: 30000 });
      if (SCENES.includes('title')) {
        await page.waitForSelector('[data-testid="flight-deck"]', { timeout: 10000 }).catch(() => {});
        if (mode === 'coop') {
          await page.click('[data-testid="mode-toggle"]').catch(() => {});
        }
        await page.waitForTimeout(500);
        await shot('title');
      }
      if (SCENES.includes('start')) {
        await launch({ sectorId: 'classic_s2', segmentIndex: 0, maxSectorIndex: 9 });
        await waitTick(45);
        await shot('start');
      }
      if (SCENES.some((s) => ['warning', 'boss', 'pause'].includes(s))) {
        await launch({ sectorId: 'classic_s2', segmentIndex: 1, maxSectorIndex: 9 });
        await page.waitForFunction(() => window.__FIRE_SHARKER__.getSnapshot().boss.warningBannerTicks > 0 || window.__FIRE_SHARKER__.getSnapshot().banner?.kind === 'boss_warning', undefined, { timeout: 30000 }).catch(() => {});
        if (SCENES.includes('warning')) { await page.waitForTimeout(300); await shot('warning'); }
        await page.waitForFunction(() => { const s = window.__FIRE_SHARKER__.getSnapshot(); return s.boss.active && s.boss.warningBannerTicks === 0 && s.banner === null; }, undefined, { timeout: 30000 }).catch(() => {});
        await page.waitForTimeout(1500);
        if (SCENES.includes('boss')) await shot('boss');
        if (SCENES.includes('pause')) {
          await page.evaluate(() => window.__FIRE_SHARKER__.dispatchTestKey('Escape', true));
          await page.evaluate(() => window.__FIRE_SHARKER__.dispatchTestKey('Escape', false));
          await page.waitForSelector('[data-testid="pause-overlay"]', { timeout: 5000 }).catch(() => {});
          await page.waitForTimeout(300);
          await shot('pause');
          await page.evaluate(() => window.__FIRE_SHARKER__.dispatchTestKey('Escape', true));
          await page.evaluate(() => window.__FIRE_SHARKER__.dispatchTestKey('Escape', false));
        }
      }
      if (SCENES.includes('refit')) {
        await launch({ segmentIndex: 7, maxSectorIndex: 1 });
        await page.waitForFunction(() => window.__FIRE_SHARKER__.getWorld()?.boss.active, undefined, { timeout: 30000 });
        await page.evaluate(() => {
          const w = window.__FIRE_SHARKER__.getWorld();
          for (const p of w.players) p.iFrames = 100000;
          w.refitOffer.deferredCrateCount = 1;
          const cores = new Set([w.boss.coreUid, ...w.boss.coreUids]);
          for (const s of w.pools.enemies) if (s.active && s.bossPartId !== null && cores.has(s.uid)) s.hpSub = 0;
        });
        await page.waitForSelector('[data-testid="refit-bay"]', { timeout: 30000 }).catch(() => console.log('no refit bay'));
        await page.waitForTimeout(700);
        await shot('refit');
        if (SCENES.includes('refitmod')) {
          await page.evaluate(() => {
            document.querySelector('[data-testid="refit-card-p1-0"]')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
            document.querySelector('[data-testid="refit-card-p2-0"]')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
          });
          await page.waitForTimeout(350);
          await shot('refit-mod');
        }
      }
      if (SCENES.includes('victory')) {
        await launch({ sectorId: 'classic_s2', segmentIndex: 0, maxSectorIndex: 9 });
        await page.evaluate(async () => { await window.__FIRE_SHARKER__.forceSettleSector1ForTest({ fullDismantle: true }); }).catch((e) => console.log('settle', e.message));
        await page.waitForSelector('[data-testid="debrief-outcome"]', { timeout: 15000 }).catch(() => console.log('no debrief'));
        await page.waitForTimeout(1800);
        await shot('victory');
      }
      if (SCENES.includes('gameover')) {
        await launch({ sectorId: 'classic_s2', segmentIndex: 0, maxSectorIndex: 9 });
        await waitTick(120);
        await page.evaluate(() => { for (const p of window.__FIRE_SHARKER__.getWorld().players) { p.status = 'Eliminated'; p.lives = 0; } });
        await page.waitForSelector('[data-testid="debrief-outcome"]', { timeout: 15000 }).catch(() => console.log('no debrief'));
        await page.waitForTimeout(1800);
        await shot('gameover');
      }
      await page.close();
    }
  }
} finally {
  await browser.close();
  server.kill();
}
