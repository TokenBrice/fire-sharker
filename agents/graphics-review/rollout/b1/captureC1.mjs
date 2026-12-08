#!/usr/bin/env node
// b1: in-game capture of the Classic Stage 1 mini-boss (`enemy_classic_heavy_tank`) at full, mid and near-death HP,
// plus the wreck. Deterministic frozen clock (same approach as tools/gfx/capture.mjs). Needs `pnpm build` first.
//   node agents/graphics-review/rollout/b1/captureC1.mjs --out <dir> [--port 4251] [--query v8art=1] [--tag r1]
import { chromium } from '@playwright/test';
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const CANVAS = '[data-testid="playfield-mount"] canvas';
const o = { port: 4251, query: '', tag: 'cap', out: '', boss: '1' };
const argv = process.argv.slice(2);
for (let i = 0; i < argv.length; i++) if (argv[i].startsWith('--')) o[argv[i].slice(2)] = argv[++i];
if (Number(o.port) === 4173) throw new Error('4173 reserved');
mkdirSync(o.out, { recursive: true });

const proc = spawn(process.execPath, [join(ROOT, 'node_modules/vite/bin/vite.js'), 'preview', '--host', '127.0.0.1', '--port', String(o.port), '--strictPort'], { cwd: ROOT, stdio: 'ignore' });
for (let i = 0; i < 100; i++) { try { if ((await fetch(`http://127.0.0.1:${o.port}/`)).ok) break; } catch { /* */ } await new Promise((r) => setTimeout(r, 100)); }
const browser = await chromium.launch({ args: ['--use-gl=angle', '--enable-unsafe-swiftshader'] });
try {
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
  await page.addInitScript(() => Object.defineProperty(navigator, 'getGamepads', { value: () => [], configurable: true }));
  page.on('pageerror', (e) => console.log('pageerror', e.message));
  await page.clock.install({ time: 0 });
  const qs = o.query ? `?${o.query}` : '';
  await page.goto(`http://127.0.0.1:${o.port}/${qs}`);
  await page.clock.pauseAt(1000);
  const until = async (pred, arg, max = 4000) => { for (let i = 0; i < max; i++) { if (await page.evaluate(pred, arg)) return; await page.clock.runFor(16); } throw new Error('timeout'); };
  await until(() => Boolean(window.__fireSharkerDebug));
  // per-frame assist: invulnerable pilot, optional hold fire, the tank's HP pinned to a fraction
  const step = async (n, cfg) => {
    for (let i = 0; i < n; i++) {
      await page.evaluate((c) => {
        const w = window.__fireSharkerDebug.getWorldState();
        if (!w) return;
        w.players[0].iFrames = 100000;
        w.players[0].autofireEnabled = !c.hold;
        if (c.px !== undefined) { w.players[0].x = c.px * 256; w.players[0].y = c.py * 256; }
        for (const e of w.pools.enemies) {
          if (e.active && e.enemyId === 'enemy_classic_heavy_tank' && c.hp !== undefined) e.hpSub = Math.max(1, Math.round(e.maxHpSub * c.hp));
          // keep the frame about the tank: clear the escorts
          if (e.active && c.clear && e.enemyId !== 'enemy_classic_heavy_tank' && e.layer === 'air') e.active = false;
        }
        if (document.querySelector('[data-testid="retrofit-picker"]')) { window.__fireSharkerDebug.dispatchTestKey('Enter', true); window.__fireSharkerDebug.dispatchTestKey('Enter', false); }
      }, cfg);
      await page.clock.runFor(16);
    }
  };
  const tank = () => page.evaluate(() => { const w = window.__fireSharkerDebug.getWorldState(); const e = w.pools.enemies.find((e) => e.active && e.enemyId === 'enemy_classic_heavy_tank'); return e ? { x: e.x / 256, y: e.y / 256, hold: e.stateParam, hp: e.hpSub / e.maxHpSub } : null; });
  const shot = async (name) => { await page.locator(CANVAS).screenshot({ path: join(o.out, `${o.tag}-${name}.png`) }); console.log(name, JSON.stringify(await tank())); };

  const boss = Number(o.boss);
  const spawnPx = (boss === 1 ? 168 : 241) * 16 + 8 - 360; // classicRowToScrollPx
  await page.evaluate(() => window.__fireSharkerDebug.startDirectCombat({ mode: 'solo', airframeId: 'chassis_balanced', weapon: 'wpn_spread', startWeaponLevel: 4, sectorId: 'classic_s1', segmentIndex: 0, maxSectorIndex: 9, seed: 7 }));
  await until(() => { const s = window.__fireSharkerDebug.getSnapshot(); return s && s.screen === 'combat' && s.tick > 5; });
  await step(140, { hold: true });
  await page.evaluate((px) => { const t = window.__fireSharkerDebug.getWorldState().timeline; const cur = t.segmentScrollPxFx; const tgt = (px - 60) * 256; t.totalScrollPxFx += tgt - cur; t.segmentScrollPxFx = tgt; }, spawnPx);
  // roll-in: wait for the spawn, then capture the approach
  for (let i = 0; i < 400 && !(await tank()); i++) await step(1, { hold: true, clear: true });
  const px = boss === 1 ? 150 : 120;
  for (let i = 0; i < 900 && !(await tank()); i++) await step(2, { hold: true, clear: true, px, py: 300 });
  await step(24, { hold: true, clear: true, hp: 1, px, py: 300 });
  await shot('entry');
  for (let i = 0; i < 400; i++) { const t = await tank(); if (t && t.hold > 60) break; await step(4, { hold: true, clear: true, hp: 1, px, py: 300 }); }
  await shot('full');
  await step(37, { hold: false, clear: true, hp: 1, px, py: 300 });
  await shot('full-firing');
  // main-gun shot sequence: wait for the curtain timer to reset (the shot), then +1, +4, +9 ticks
  const t0 = () => page.evaluate(() => { const e = window.__fireSharkerDebug.getWorldState().pools.enemies.find((e) => e.active && e.enemyId === 'enemy_classic_heavy_tank'); return e ? e.attackTimers[0] : -1; });
  let prev = await t0();
  for (let i = 0; i < 120; i++) { await step(1, { hold: true, clear: true, hp: 1, px: px + 30, py: 300 }); const v = await t0(); if (v > prev) break; prev = v; }
  await shot('gun1');
  await step(3, { hold: true, clear: true, hp: 1, px: px + 30, py: 300 });
  await shot('gun4');
  await step(5, { hold: true, clear: true, hp: 1, px: px + 30, py: 300 });
  await shot('gun9');
  await step(45, { hold: true, clear: true, hp: 0.55, px: px - 60, py: 290 });
  await shot('mid');
  await step(41, { hold: true, clear: true, hp: 0.12, px: px + 40, py: 300 });
  await shot('near');
  // kill it: let the pilot fire at a tiny HP, then watch the wreck
  await step(1, { hold: true, clear: true, hp: 0.004, px, py: 300 });
  for (let i = 0; i < 200 && (await tank()); i++) await step(1, { hold: false, clear: true, px, py: 300 });
  await step(20, { hold: true, clear: true, px, py: 300 });
  await shot('wreck20');
  await step(100, { hold: true, clear: true, px, py: 300 });
  await shot('wreck120');
} finally {
  await browser.close();
  proc.kill();
}
