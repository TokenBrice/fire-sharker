#!/usr/bin/env node
// a4 capture harness: in-game captures of Classic S2, S3, S5, S8 bosses at full, mid, near-death and wreck.
// Uses window.__FIRE_SHARKER__, port 4404 by default.
//   node agents/graphics-review/wave5/a4/capture-a4.mjs --boss c2|c3|c5|c8|all --out <dir> [--port 4404] [--label base] [--query v8art=1]
import { chromium } from '@playwright/test';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const CANVAS = '[data-testid="playfield-mount"] canvas';
const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i >= 0 ? process.argv[i + 1] : d; };
const port = Number(arg('port', '4404'));
if (port === 4173) throw new Error('4173 reserved');
const bossArg = arg('boss', 'all');
const out = resolve(arg('out', 'agents/graphics-review/captures/a4-base'));
const query = arg('query', 'v8art=1');
const label = arg('label', 'base');
const skipWreck = process.argv.includes('--no-wreck');
mkdirSync(out, { recursive: true });
if (!existsSync(join(ROOT, 'dist/index.html'))) throw new Error('dist/ missing: pnpm build first');

const BOSSES = {
  c2: {
    sector: 'classic_s2', seg: 1, core: 'boss_c2_gantry_core',
    mid: [[85, ['boss_c2_gantry_turret_l']], [185, ['boss_c2_gantry_tread_r']]],
    near: [[185, ['boss_c2_gantry_turret_r']], [85, ['boss_c2_gantry_tread_l']], [135, ['boss_c2_gantry_crawler']]],
    nearCoreFrac: 0.12,
  },
  c3: {
    sector: 'classic_s3', seg: 1, core: 'boss_c3_battleship_core',
    mid: [[85, ['boss_c3_battleship_flak_fl']], [185, ['boss_c3_battleship_flak_rr']]],
    near: [[185, ['boss_c3_battleship_flak_fr']], [85, ['boss_c3_battleship_flak_rl']], [135, ['boss_c3_battleship_hatch']]],
    nearCoreFrac: 0.12,
  },
  c5: {
    sector: 'classic_s5', seg: 1, core: 'boss_c5_hover_tank_core',
    mid: [[85, ['boss_c5_hover_tank_pod_l']]],
    near: [[185, ['boss_c5_hover_tank_pod_r']]],
    nearCoreFrac: 0.2,
  },
  c8: {
    sector: 'classic_s8', seg: 1, core: 'boss_c8_carrier_core',
    killMid: [['boss_c8_carrier_hatch_fl', 89, 0.4], ['boss_c8_carrier_hatch_fr', 181, 0.4]],
    killNear: [['boss_c8_carrier_hatch_rl', 89, 0.2], ['boss_c8_carrier_hatch_rr', 181, 0.2]],
    nearCoreFrac: 0.2,
  },
};

const targets = bossArg === 'all' ? ['c2', 'c3', 'c5', 'c8'] : bossArg.split(',');

const server = spawn(process.execPath, [join(ROOT, 'node_modules/vite/bin/vite.js'), 'preview', '--host', '127.0.0.1', '--port', String(port), '--strictPort'], { cwd: ROOT, stdio: 'ignore' });
for (let i = 0; i < 100; i++) {
  try { if ((await fetch(`http://127.0.0.1:${port}/`)).ok) break; } catch { /* */ }
  await new Promise((r) => setTimeout(r, 100));
}

const browser = await chromium.launch({ args: ['--use-gl=angle', '--enable-unsafe-swiftshader'] });
try {
  for (const key of targets) {
    const B = BOSSES[key];
    if (!B) throw new Error(`unknown boss ${key}`);
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    await page.addInitScript(() => Object.defineProperty(navigator, 'getGamepads', { value: () => [], configurable: true }));
    page.on('pageerror', (e) => console.log(`[${key}] pageerror`, e.message));
    await page.clock.install({ time: 0 });
    await page.goto(`http://127.0.0.1:${port}/?${query}`);
    await page.clock.pauseAt(1000);
    const until = async (pred, a, max = 3000) => {
      for (let i = 0; i < max; i++) { if (await page.evaluate(pred, a)) return; await page.clock.runFor(16); }
      throw new Error(`timeout (${key})`);
    };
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
      for (let g = 0; g < 4000; g++) {
        const left = t0 + n - (await assist(fireOn));
        if (left <= 0) return;
        await page.clock.runFor(left > 40 ? 16 * 30 : 16);
      }
    }
    const shot = async (name) => {
      await page.clock.runFor(16);
      await page.locator(CANVAS).screenshot({ path: join(out, `${label}-${key}-${name}.png`) });
      console.log(`${key}:${name}`);
    };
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

    const gone = (id) => page.evaluate((id) => !window.__FIRE_SHARKER__.getWorldState().pools.enemies.some((e) => e.active && e.bossPartId === id), id);

    await page.evaluate((a) => window.__FIRE_SHARKER__.startDirectCombat({
      mode: 'solo', weapon: 'wpn_spread', startWeaponLevel: 4,
      sectorId: a.sector, segmentIndex: a.seg, maxSectorIndex: 9, seed: 7,
    }), B);
    await until((id) => { const s = window.__FIRE_SHARKER__.getSnapshot(); return s && s.screen === 'combat' && s.sectorId === id && s.tick > 5; }, B.sector);

    await ticks(60); await shot('entry');
    await ticks(300); await shot('full');

    if (B.killMid) {
      for (const [id, x, frac] of B.killMid) {
        fireOn = true;
        for (let i = 0; i < 45 && !(await gone(id)); i++) { await damage(frac, [id], x, B.core); await ticks(10); }
        fireOn = false;
      }
      await page.evaluate(() => { const w = window.__FIRE_SHARKER__.getWorldState(); w.players[0].x = 135 * 256; });
      await ticks(30);
      await shot('mid');
      for (const [id, x, frac] of B.killNear) {
        fireOn = true;
        for (let i = 0; i < 45 && !(await gone(id)); i++) { await damage(frac, [id], x, B.core); await ticks(10); }
        fireOn = false;
      }
    } else {
      fireOn = true;
      for (const [x, ids] of B.mid) { await damage(0.45, ids, x, B.core); await ticks(50); }
      fireOn = false;
      await page.evaluate(() => { const w = window.__FIRE_SHARKER__.getWorldState(); w.players[0].x = 135 * 256; });
      await ticks(35);
      await shot('mid');
      fireOn = true;
      for (const [x, ids] of B.near) { await damage(0.2, ids, x, B.core); await ticks(50); }
      fireOn = false;
    }

    await page.evaluate(({ core, frac }) => {
      const w = window.__FIRE_SHARKER__.getWorldState();
      w.players[0].x = 135 * 256;
      w.boss.coreHpSub = Math.floor(w.boss.coreMaxHpSub * frac);
      for (const en of w.pools.enemies) if (en.active && en.bossPartId === core) en.hpSub = w.boss.coreHpSub;
    }, { core: B.core, frac: B.nearCoreFrac });
    await ticks(60);
    await shot('near');

    if (!skipWreck) {
      fireOn = true;
      await page.evaluate((core) => {
        const w = window.__FIRE_SHARKER__.getWorldState();
        w.boss.coreHpSub = 1;
        for (const en of w.pools.enemies) if (en.active && en.bossPartId === core) en.hpSub = 1;
      }, B.core);
      for (let i = 0; i < 300; i++) {
        await ticks(1);
        if (await page.evaluate(() => !window.__FIRE_SHARKER__.getWorldState().boss.active)) break;
      }
      fireOn = false;
      await ticks(70);
      await shot('wreck');
    }
    await page.close();
  }
} finally {
  await browser.close();
  server.kill();
}
