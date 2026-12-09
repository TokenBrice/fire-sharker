#!/usr/bin/env node
// r1 (core-a): play Core sectors segment by segment (invulnerable pilot, natural scroll), log every active enemy id
// per segment and take canvas shots at chosen ticks. Needs `pnpm build`. Usage:
//   node agents/graphics-review/wave4/r1/audit.mjs --port 4361 --sectors 1,2,3 [--segs 0-7] [--ticks 1100] [--shots 300,700]
//     [--query v8art=1] [--out <dir>]
import { chromium } from '@playwright/test';
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const CORE = ['sec_1_emerald_foothills', 'sec_2_azure_armada', 'sec_3_foundry_rail', 'sec_4_scorched_dune', 'sec_5_frostbound_perimeter', 'sec_6_sky_citadel'];
const CANVAS = '[data-testid="playfield-mount"] canvas';
const a = { port: 4361, sectors: '1,2,3', segs: '0-7', ticks: 1100, shots: '', query: 'v8art=1', out: 'agents/graphics-review/captures/r1-audit', weapon: 'wpn_flamer', level: 4 };
const argv = process.argv.slice(2);
for (let i = 0; i < argv.length; i++) if (argv[i].startsWith('--')) a[argv[i].slice(2)] = argv[++i];
const out = resolve(ROOT, a.out);
mkdirSync(out, { recursive: true });
const [s0, s1] = a.segs.split('-').map(Number);
const segs = Array.from({ length: (s1 ?? s0) - s0 + 1 }, (_, i) => s0 + i);
const shots = a.shots ? a.shots.split(',').map(Number) : [];

const server = spawn(process.execPath, [join(ROOT, 'node_modules/vite/bin/vite.js'), 'preview', '--host', '127.0.0.1', '--port', String(a.port), '--strictPort'], { cwd: ROOT, stdio: 'ignore' });
for (let i = 0; i < 100; i++) { try { if ((await fetch(`http://127.0.0.1:${a.port}/`)).ok) break; } catch {} await new Promise((r) => setTimeout(r, 100)); }
const browser = await chromium.launch({ args: ['--use-gl=angle', '--enable-unsafe-swiftshader'] });
const report = {};
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 1000 } });
  await page.addInitScript(() => Object.defineProperty(navigator, 'getGamepads', { value: () => [], configurable: true }));
  page.on('pageerror', (e) => console.log('pageerror', e.message));
  await page.clock.install({ time: 0 });
  await page.goto(`http://127.0.0.1:${a.port}/?${a.query}`);
  await page.clock.pauseAt(1000);
  async function until(pred, arg, max = 3000) { for (let i = 0; i < max; i++) { if (await page.evaluate(pred, arg)) return; await page.clock.runFor(16); } throw new Error('timeout'); }
  await until(() => Boolean(window.__FIRE_SHARKER__));
  const step = () => page.evaluate(() => {
    const dbg = window.__FIRE_SHARKER__; const w = dbg.getWorldState(); if (!w) return null;
    w.players[0].iFrames = 100000;
    if (w.phase === 'RefitOffer' && w.refitOffer?.active) dbg.dispatchDraftAction(0, 'pick_0');
    const ids = [];
    for (const e of w.pools.enemies) if (e.active && e.enemyId && e.bossPartId === null) ids.push(e.enemyId + (e.parentEnemyUid >= 0 ? '(linked)' : ''));
    return { tick: w.tick, seg: w.timeline.segmentIndex, ids };
  });
  for (const sn of a.sectors.split(',').map(Number)) {
    const sid = CORE[sn - 1];
    for (const seg of segs) {
      await page.evaluate((x) => window.__FIRE_SHARKER__.startDirectCombat({ mode: 'solo', weapon: x.weapon, startWeaponLevel: Number(x.level), sectorId: x.sid, segmentIndex: x.seg, maxSectorIndex: 5, seed: 7 }), { sid, seg, weapon: a.weapon, level: a.level });
      await until((id) => { const s = window.__FIRE_SHARKER__.getSnapshot(); return s && s.screen === 'combat' && s.sectorId === id && s.tick > 5; }, sid);
      const seen = {};
      let t0 = null; const pending = [...shots];
      for (let g = 0; g < 4000; g++) {
        const st = await step(); if (!st) break;
        if (t0 === null) t0 = st.tick;
        if (st.seg !== seg) break;
        for (const id of st.ids) seen[id] = (seen[id] ?? 0) + 1;
        const el = st.tick - t0;
        if (pending.length && el >= pending[0]) {
          pending.shift();
          await page.locator(CANVAS).screenshot({ path: join(out, `core-s${sn}-seg${seg}-t${el}-canvas.png`) });
          console.log('shot', sn, seg, el, st.ids.join(' '));
        }
        if (el >= Number(a.ticks)) break;
        await page.clock.runFor(16 * 8);
      }
      report[`s${sn}-seg${seg}`] = seen;
      console.log(`s${sn} seg${seg}`, JSON.stringify(seen));
    }
  }
} finally {
  writeFileSync(join(out, 'audit.json'), JSON.stringify(report, null, 1));
  await browser.close();
  server.kill();
}
