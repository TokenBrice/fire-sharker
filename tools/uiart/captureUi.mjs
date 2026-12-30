#!/usr/bin/env node
// Fire Sharker v0.8 (task h1) — full-page captures of the HUD / frame / overlays for UI look-and-fix rounds.
// Prerequisite: `pnpm build`. Serves dist/ with its own `vite preview` and drives the v0.7 debug bridge.
//   node tools/uiart/captureUi.mjs --port 4341 --out <dir> [--query ...] [--viewports 1280x720,1920x1080]
//     [--modes solo,coop] [--scenes title,start,warning,boss,pause,refit,victory,gameover]
// Real-time (not a frozen clock): frames are representative, not byte-identical.
import { chromium } from '@playwright/test';
import { preview } from 'vite';
import { parseArgs } from 'node:util';
import { mkdirSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isMain } from '../gfx/cli.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

function checkBuild(allowStale) {
  const build = statSync(join(ROOT, 'dist/index.html'), { throwIfNoEntry: false });
  if (!build?.isFile()) throw new Error('dist/ missing: run `pnpm build` first');
  if (allowStale) return;
  const inputs = ['index.html', 'vite.config.ts'].map((name) => join(ROOT, name));
  for (const dir of ['src', 'assets', 'public']) {
    for (const file of readdirSync(join(ROOT, dir), { recursive: true, withFileTypes: true })) {
      if (file.isFile()) inputs.push(join(file.parentPath, file.name));
    }
  }
  for (const p of inputs) {
    if (statSync(p).mtimeMs > build.mtimeMs) throw new Error(`dist/ older than ${relative(ROOT, p)}: run \`pnpm build\` first`);
  }
}

let server, browser;

if (isMain(import.meta.url)) { // body not indented, to keep blame on this one-off script
try {
  const defaults = {
    port: '4341', out: 'agents/graphics-review/captures/ui', query: '', viewports: '1920x1080',
    modes: 'solo', scenes: 'title,start,warning,boss,pause,refit,victory,gameover',
  };
  const args = process.argv.slice(2);
  const { values: o } = parseArgs({
    args: args[0] === '--' ? args.slice(1) : args,
    options: {
      ...Object.fromEntries(Object.entries(defaults).map(([key, value]) => [key, { type: 'string', default: value }])),
      'allow-stale': { type: 'boolean', default: false },
    },
  });
  checkBuild(Boolean(o['allow-stale']));
  const port = Number(o.port);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error(`Invalid --port: ${o.port}`);
  if (port === 4173) throw new Error('port 4173 is reserved');
  const viewports = o.viewports.split(',').map((vp) => {
    const m = /^(\d+)x(\d+)$/.exec(vp.trim());
    if (!m) throw new Error(`Invalid viewport: ${vp} (expected WxH)`);
    const w = Number(m[1]), h = Number(m[2]);
    if (w <= 0 || h <= 0) throw new Error(`Invalid viewport dimensions: ${vp}`);
    return { label: `${w}x${h}`, w, h };
  });
  const SCENES = o.scenes.split(',');
  const allowed = [...defaults.scenes.split(','), 'refitmod'];
  for (const scene of SCENES) if (!allowed.includes(scene)) throw new Error(`Unknown scene: ${scene}`);
  for (const mode of o.modes.split(',')) if (!['solo', 'coop'].includes(mode)) throw new Error(`Unknown mode: ${mode}`);
  const out = resolve(ROOT, o.out);
  mkdirSync(out, { recursive: true });
  server = await preview({ root: ROOT, preview: { host: '127.0.0.1', port, strictPort: true } });
  browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const cleanQuery = o.query.replace(/^\?+/, '');
  for (const { label: vp, w, h } of viewports) {
    for (const mode of o.modes.split(',')) {
      const page = await browser.newPage({ viewport: { width: w, height: h } });
      await page.addInitScript(() => Object.defineProperty(navigator, 'getGamepads', { value: () => [], configurable: true }));
      const missing = new Set(SCENES);
      page.on('pageerror', (e) => {
        console.error(vp, mode, e.message);
        process.exitCode = 1;
      });
      await page.goto(`http://127.0.0.1:${port}/${cleanQuery ? `?${cleanQuery}` : ''}`);
      await page.waitForFunction(() => Boolean(window.__FIRE_SHARKER__));
      const shot = async (name) => {
        const file = join(out, `${vp}-${mode}-${name}.png`);
        await page.screenshot({ path: file });
        if (!statSync(file).size) throw new Error(`Empty capture: ${file}`);
        missing.delete(name === 'refit-mod' ? 'refitmod' : name);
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
        await page.waitForSelector('[data-testid="flight-deck"]', { timeout: 10000 });
        if (mode === 'coop') {
          await page.click('[data-testid="mode-toggle"]');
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
        await page.waitForFunction(() => window.__FIRE_SHARKER__.getSnapshot().boss.warningBannerTicks > 0 || window.__FIRE_SHARKER__.getSnapshot().banner?.kind === 'boss_warning', undefined, { timeout: 30000 });
        if (SCENES.includes('warning')) { await page.waitForTimeout(300); await shot('warning'); }
        await page.waitForFunction(() => { const s = window.__FIRE_SHARKER__.getSnapshot(); return s.boss.active && s.boss.warningBannerTicks === 0 && s.banner === null; }, undefined, { timeout: 30000 });
        await page.waitForTimeout(1500);
        if (SCENES.includes('boss')) await shot('boss');
        if (SCENES.includes('pause')) {
          await page.evaluate(() => window.__FIRE_SHARKER__.dispatchTestKey('Escape', true));
          await page.evaluate(() => window.__FIRE_SHARKER__.dispatchTestKey('Escape', false));
          await page.waitForSelector('[data-testid="pause-overlay"]', { timeout: 5000 });
          await page.waitForTimeout(300);
          await shot('pause');
          await page.evaluate(() => window.__FIRE_SHARKER__.dispatchTestKey('Escape', true));
          await page.evaluate(() => window.__FIRE_SHARKER__.dispatchTestKey('Escape', false));
        }
      }
      if (SCENES.includes('refit') || SCENES.includes('refitmod')) {
        await launch({ segmentIndex: 7, maxSectorIndex: 1 });
        await page.waitForFunction(() => window.__FIRE_SHARKER__.getWorld()?.boss.active, undefined, { timeout: 30000 });
        await page.evaluate(() => {
          const w = window.__FIRE_SHARKER__.getWorld();
          for (const p of w.players) p.iFrames = 100000;
          w.refitOffer.deferredCrateCount = 1;
          const cores = new Set([w.boss.coreUid, ...w.boss.coreUids]);
          for (const s of w.pools.enemies) if (s.active && s.bossPartId !== null && cores.has(s.uid)) s.hpSub = 0;
        });
        await page.waitForSelector('[data-testid="refit-bay"]', { timeout: 30000 });
        await page.waitForTimeout(700);
        if (SCENES.includes('refit')) await shot('refit');
        if (SCENES.includes('refitmod')) {
          await page.getByTestId('refit-card-p1-0').click();
          if (mode === 'coop') await page.getByTestId('refit-card-p2-0').click();
          await page.waitForTimeout(350);
          await shot('refit-mod');
        }
      }
      if (SCENES.includes('victory')) {
        await launch({ sectorId: 'classic_s2', segmentIndex: 0, maxSectorIndex: 9 });
        await page.evaluate(async () => { await window.__FIRE_SHARKER__.forceSettleSector1ForTest({ fullDismantle: true }); });
        await page.waitForSelector('[data-testid="debrief-outcome"]', { timeout: 15000 });
        await page.waitForTimeout(1800);
        await shot('victory');
      }
      if (SCENES.includes('gameover')) {
        await launch({ sectorId: 'classic_s2', segmentIndex: 0, maxSectorIndex: 9 });
        await waitTick(120);
        await page.evaluate(() => { for (const p of window.__FIRE_SHARKER__.getWorld().players) { p.status = 'Eliminated'; p.lives = 0; } });
        await page.waitForSelector('[data-testid="debrief-outcome"]', { timeout: 15000 });
        await page.waitForTimeout(1800);
        await shot('gameover');
      }
      if (missing.size) throw new Error(`Missing ${vp} ${mode} captures: ${[...missing].join(', ')}`);
      await page.close();
    }
  }
} catch (error) {
  console.error('UI capture failed:', error.message);
  process.exitCode = 1;
} finally {
  await Promise.all([browser?.close(), server?.close()]);
}
}
