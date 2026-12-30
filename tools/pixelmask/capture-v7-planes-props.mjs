#!/usr/bin/env node
// p2: in-game evidence for the v7-planes-props pack (MK-I Fire Shark, HG-9 Torch Bulwark) under ?v8art=1.
// Co-op Classic Stage 2 (P1 Crimson + P2 Amber of the same plane side by side), deterministic frozen clock like
// tools/gfx/capture.mjs. Shots per plane: level flight firing, focus held (hitbox dot + shield / focus arcs), hard
// bank left and right, both pilots clamped to the screen edges, Lv 6 fire. Writes `<plane>-<shot>-3x.png`
// (playfield crop around the pilots, as rendered at 3x) and `-1x.png` (downsampled to logical px).
//   pnpm build && node tools/pixelmask/capture-v7-planes-props.mjs --port 4302 --out agents/graphics-review/wave4/p2/ingame
import { chromium } from '@playwright/test';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readPng, writePng, resampleNearest } from '../gfx/png.mjs';
import { isMain } from '../gfx/cli.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const CANVAS = '[data-testid="playfield-mount"] canvas';
const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : d; };
const port = Number(arg('port', 4302));
if (port === 4173) throw new Error('port 4173 is reserved');
const out = resolve(ROOT, arg('out', 'agents/graphics-review/wave4/p2/ingame'));
const planes = arg('planes', 'wpn_flamer,wpn_flame').split(',');
const query = arg('query', '');
const shotsWanted = arg('shots', 'calm,level,focus,bankL,bankR,edges,lv6').split(',');

if (isMain(import.meta.url, { values: ['--port', '--out', '--planes', '--query', '--shots'] })) { // body not indented, to keep blame on this one-off script
mkdirSync(out, { recursive: true });

if (!existsSync(join(ROOT, 'dist/index.html'))) throw new Error('dist/ missing: run `pnpm build` first');
const server = spawn(process.execPath, [join(ROOT, 'node_modules/vite/bin/vite.js'), 'preview', '--host', '127.0.0.1', '--port', String(port), '--strictPort'], { cwd: ROOT, stdio: 'ignore' });
for (let i = 0; i < 100; i++) {
  try { if ((await fetch(`http://127.0.0.1:${port}/`)).ok) break; } catch { /* not up yet */ }
  await new Promise((r) => setTimeout(r, 100));
}
const browser = await chromium.launch({ args: ['--use-gl=angle', '--enable-unsafe-swiftshader'] });
const log = [];
try {
  for (const weapon of planes) {
    for (const shotName of shotsWanted) {
      const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
      await page.addInitScript(() => Object.defineProperty(navigator, 'getGamepads', { value: () => [], configurable: true }));
      page.on('pageerror', (e) => console.log('pageerror', e.message));
      await page.clock.install({ time: 0 });
      await page.goto(`http://127.0.0.1:${port}/${query ? `?${query}` : ''}`);
      await page.clock.pauseAt(1000);
      const until = async (pred, a, max = 3000) => {
        for (let i = 0; i < max; i++) { if (await page.evaluate(pred, a)) return; await page.clock.runFor(16); }
        throw new Error('condition not met');
      };
      await until(() => Boolean(window.__FIRE_SHARKER__));
      const lv = shotName === 'lv6' ? 6 : 4;
      await page.evaluate((a) => window.__FIRE_SHARKER__.startDirectCombat({ mode: 'coop', weapon: a.weapon, p2Weapon: a.weapon, startWeaponLevel: a.lv,
        sectorId: 'classic_s2', segmentIndex: 0, maxSectorIndex: 9, seed: 7 }), { weapon, lv });
      await until(() => { const s = window.__FIRE_SHARKER__.getSnapshot(); return s && s.screen === 'combat' && s.tick > 5 && Boolean(document.querySelector('[data-testid="playfield-mount"] canvas')); });
      /** Pin both pilots (invulnerable, fixed spot; `vx` px/tick sideways motion drives the bank pose). */
      const pin = (p) => page.evaluate((p) => {
        const dbg = window.__FIRE_SHARKER__;
        const w = dbg.getWorldState();
        if (!w) return 0;
        w.players.forEach((pl, i) => {
          pl.iFrames = 100000;
          if (p.hold) pl.autofireEnabled = false;
          const t = p.pos[i];
          if (!t) return;
          pl.prevX = Math.round((t[0] - t[2]) * 256); pl.x = Math.round(t[0] * 256);
          pl.prevY = Math.round(t[1] * 256); pl.y = Math.round(t[1] * 256);
        });
        if (w.phase === 'RefitOffer' && w.refitOffer?.active) { dbg.dispatchDraftAction(0, 'pick_0'); dbg.dispatchDraftAction(1, 'pick_0'); }
        return w.tick;
      }, p);
      const shot = { calm: [[92, 300, 0], [178, 300, 0]], level: [[92, 300, 0], [178, 300, 0]], focus: [[92, 300, 0], [178, 300, 0]], bankL: [[92, 300, -6], [178, 300, -6]],
        bankR: [[92, 300, 6], [178, 300, 6]], edges: [[8, 300, 0], [262, 300, 0]]  /* PLAYER_MIN_X_FX / PLAYER_MAX_X_FX */, lv6: [[92, 300, 0], [178, 300, 0]] }[shotName];
      // Banks: P1 flies under real input (held arrow key) so the sim velocity drives the bank pose; P2 stays pinned.
      const key = { bankL: 'ArrowLeft', bankR: 'ArrowRight' }[shotName];
      if (shotName === 'bankL') shot[0] = [215, 300, 0];
      if (shotName === 'bankR') shot[0] = [55, 300, 0];
      // Let the banner clear, teleport to Stage 2 mid (open sea / coast), then settle.
      for (let i = 0; i < 150; i++) { await pin({ pos: shot.map(([x, y]) => [x, y, 0]), hold: shotName === 'calm' }); await page.clock.runFor(16); }
      await page.evaluate(() => { const t = window.__FIRE_SHARKER__.getWorldState().timeline; t.segmentScrollPxFx += 1400 * 256; t.totalScrollPxFx += 1400 * 256; });
      if (shotName === 'focus') await page.evaluate(() => window.__FIRE_SHARKER__.dispatchTestKey('ShiftLeft', true));
      if (key) {
        for (let i = 0; i < 10; i++) { await pin({ pos: shot, hold: shotName === 'calm' }); await page.clock.runFor(16); }
        await page.evaluate((k) => window.__FIRE_SHARKER__.dispatchTestKey(k, true), key);
        for (let i = 0; i < 40; i++) { await pin({ pos: [null, shot[1]] }); await page.clock.runFor(16); }
      } else {
        for (let i = 0; i < 70; i++) { await pin({ pos: shot, hold: shotName === 'calm' }); await page.clock.runFor(16); }
      }
      // The pinned pilots are invulnerable and blink at 35% alpha on odd 4-tick phases: shoot on a solid phase.
      for (let i = 0; i < 8 && ((await page.evaluate(() => window.__FIRE_SHARKER__.getWorldState().tick)) >> 2) & 1; i++) await page.clock.runFor(16);
      const canvas = page.locator(CANVAS);
      const file = join(out, `${weapon.replace('wpn_', '')}-${shotName}`);
      await canvas.screenshot({ path: `${file}-full.png` });
      const full = readPng(`${file}-full.png`);
      const k = full.width / 270;
      const crop = { x: 0, y: Math.round(250 * k), w: full.width, h: Math.round(90 * k) };
      const c3 = resampleNearest(full, Math.round(crop.w * 3 / k), Math.round(crop.h * 3 / k), crop);
      writePng(`${file}-3x.png`, c3);
      writePng(`${file}-1x.png`, resampleNearest(full, 270, 360));
      const info = await page.evaluate(() => { const w = window.__FIRE_SHARKER__.getWorldState(); return { tick: w.tick, players: w.players.map((p) => ({ x: p.x / 256, y: p.y / 256, weapon: p.weaponId, level: p.weaponLevel })) }; });
      log.push({ weapon, shot: shotName, ...info });
      console.log(weapon, shotName, JSON.stringify(info));
      await page.close();
    }
  }
} finally {
  writeFileSync(join(out, 'manifest.json'), JSON.stringify({ query, port, seed: 7, sector: 'classic_s2', frames: log }, null, 2) + '\n');
  await browser.close();
  server.kill();
}
}
