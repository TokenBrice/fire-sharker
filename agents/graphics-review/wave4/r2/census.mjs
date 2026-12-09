#!/usr/bin/env node
// r2: Core S4-S6 census capture. For every (sector, segment, wait) it launches the segment on the v0.7 debug bridge with
// `?v8art=1`, steps the frozen clock, saves the playfield canvas and records the enemies on screen (enemy id, layer, x, y).
// `node agents/graphics-review/wave4/r2/coverage.mjs <out>/census.json` then checks every on-screen enemy against the packs.
// Prerequisite: `pnpm build`. Usage:
//   node agents/graphics-review/wave4/r2/census.mjs --out <dir> [--port 4362] [--sectors 4,5,6] [--segs 0,1,2,3,4,5,6]
//     [--waits 240,600] [--hold-fire] [--seed 7]
import { chromium } from '@playwright/test';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const CANVAS = '[data-testid="playfield-mount"] canvas';
const CORE = ['sec_1_emerald_foothills', 'sec_2_azure_armada', 'sec_3_foundry_rail', 'sec_4_scorched_dune', 'sec_5_frostbound_perimeter', 'sec_6_sky_citadel'];

const o = { port: 4362, sectors: '4,5,6', segs: '0,1,2,3,4,5,6', waits: '240,600', seed: 7, out: '' };
const argv = process.argv.slice(2);
for (let i = 0; i < argv.length; i++) {
  if (!argv[i].startsWith('--')) continue;
  const k = argv[i].slice(2);
  o[k] = k === 'hold-fire' ? true : argv[++i];
}
if (!o.out) throw new Error('--out required');
if (Number(o.port) === 4173) throw new Error('4173 reserved');
mkdirSync(o.out, { recursive: true });

const server = spawn(process.execPath, [join(ROOT, 'node_modules/vite/bin/vite.js'), 'preview', '--host', '127.0.0.1', '--port', String(o.port), '--strictPort'], { cwd: ROOT, stdio: 'ignore' });
for (let i = 0; i < 100; i++) {
  try { if ((await fetch(`http://127.0.0.1:${o.port}/`)).ok) break; } catch { /* not up */ }
  await new Promise((r) => setTimeout(r, 100));
}
const browser = await chromium.launch({ args: ['--use-gl=angle', '--enable-unsafe-swiftshader'] });
const census = [];
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  await page.addInitScript(() => Object.defineProperty(navigator, 'getGamepads', { value: () => [], configurable: true }));
  page.on('pageerror', (e) => console.log('pageerror', e.message));
  await page.clock.install({ time: 0 });
  await page.goto(`http://127.0.0.1:${o.port}/?v8art=1`);
  await page.clock.pauseAt(1000);
  const until = async (pred, arg, max = 3000) => {
    for (let i = 0; i < max; i++) { if (await page.evaluate(pred, arg)) return; await page.clock.runFor(16); }
    throw new Error('condition not met');
  };
  const assist = () => page.evaluate((holdFire) => {
    const dbg = window.__FIRE_SHARKER__;
    const w = dbg.getWorldState();
    if (w) w.players[0].iFrames = 100000;
    if (w && holdFire) w.players[0].autofireEnabled = false;
    if (w && w.phase === 'RefitOffer' && w.refitOffer?.active) dbg.dispatchDraftAction(0, 'pick_0');
    return w?.tick ?? 0;
  }, Boolean(o['hold-fire']));
  const tickTo = async (target) => {
    for (let g = 0; g < 6000; g++) {
      const left = target - (await assist());
      if (left <= 0) return;
      await page.clock.runFor(left > 40 ? 16 * 30 : 16);
    }
  };
  await until(() => Boolean(window.__FIRE_SHARKER__));
  for (const sn of o.sectors.split(',').map(Number)) {
    for (const seg of o.segs.split(',').map(Number)) {
      const sectorId = CORE[sn - 1];
      await page.evaluate((a) => window.__FIRE_SHARKER__.startDirectCombat({ mode: 'solo', weapon: 'wpn_flamer', startWeaponLevel: 4,
        sectorId: a.sectorId, segmentIndex: a.seg, maxSectorIndex: 5, seed: a.seed }), { sectorId, seg, seed: Number(o.seed) });
      await until((id) => { const s = window.__FIRE_SHARKER__.getSnapshot(); return s && s.screen === 'combat' && s.sectorId === id && s.tick > 5; }, sectorId);
      const t0 = await assist();
      for (const wait of o.waits.split(',').map(Number)) {
        await tickTo(t0 + wait);
        await page.clock.runFor(16);
        const name = `core-s${sn}-seg${seg}-w${wait}`;
        await page.locator(CANVAS).screenshot({ path: join(o.out, `${name}.png`) });
        const frame = await page.evaluate(() => {
          const w = window.__FIRE_SHARKER__.getWorldState();
          const en = w.pools.enemies.filter((e) => e.active && e.enemyId !== null).map((e) => ({ id: e.enemyId, layer: e.layer, boss: e.bossPartId,
            x: Math.round(e.x / 256), y: Math.round(e.y / 256) }));
          return { tick: w.tick, seg: w.timeline.segmentIndex, sector: w.timeline.sectorId, enemies: en.filter((e) => e.y > -30 && e.y < 390 && e.x > -30 && e.x < 300) };
        });
        census.push({ name, ...frame });
        console.log(name, frame.tick, [...new Set(frame.enemies.map((e) => e.id))].join(' '));
      }
    }
  }
} finally {
  writeFileSync(join(o.out, 'census.json'), `${JSON.stringify(census, null, 1)}\n`);
  await browser.close();
  server.kill();
}
