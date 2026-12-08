#!/usr/bin/env node
// q2 throwaway: find a given enemy in a Classic stage (debug bridge, frozen clock like tools/gfx/capture.mjs),
// then save 1x logical crops (and a 3x upscale) around it over N frames.
// node hunt.mjs --port 4272 --out <dir> --jobs jobs.json [--only name,name]
// job: { name, stage: 'classic_s3', scrollPx, enemy, frames: 1, step: 4, box: 64, holdFire: true, skip: 0, film: false, wait: 0 }
import { chromium } from '@playwright/test';
import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../../..');
const { decodePng, encodePng, resampleNearest } = await import(join(ROOT, 'tools/gfx/png.mjs'));
const CANVAS = '[data-testid="playfield-mount"] canvas';
const a = {};
for (let i = 2; i < process.argv.length; i++) if (process.argv[i].startsWith('--')) a[process.argv[i].slice(2)] = process.argv[++i];
const port = Number(a.port ?? 4272);
const out = resolve(a.out); mkdirSync(out, { recursive: true });
let jobs = JSON.parse(readFileSync(a.jobs, 'utf8'));
if (a.only) jobs = jobs.filter((j) => a.only.split(',').includes(j.name));
const query = a.query ?? 'v8art=1';

const server = spawn(process.execPath, [join(ROOT, 'node_modules/vite/bin/vite.js'), 'preview', '--host', '127.0.0.1', '--port', String(port), '--strictPort'], { cwd: ROOT, stdio: 'ignore' });
for (let i = 0; i < 100; i++) { try { if ((await fetch(`http://127.0.0.1:${port}/`)).ok) break; } catch {} await new Promise((r) => setTimeout(r, 100)); }
const browser = await chromium.launch({ args: ['--use-gl=angle', '--enable-unsafe-swiftshader'] });
const log = [];
try {
  for (const job of jobs) {
    const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
    await page.addInitScript(() => Object.defineProperty(navigator, 'getGamepads', { value: () => [], configurable: true }));
    page.on('pageerror', (e) => console.log('pageerror', e.message));
    await page.clock.install({ time: 0 });
    await page.goto(`http://127.0.0.1:${port}/?${query}`);
    await page.clock.pauseAt(1000);
    const until = async (pred, arg, max = 3000) => { for (let i = 0; i < max; i++) { if (await page.evaluate(pred, arg)) return true; await page.clock.runFor(16); } return false; };
    const assist = () => page.evaluate((hold) => {
      const w = window.__fireSharkerDebug.getWorldState();
      if (w) { w.players[0].iFrames = 100000; if (hold) w.players[0].autofireEnabled = false; }
      if (document.querySelector('[data-testid="retrofit-picker"]')) { window.__fireSharkerDebug.dispatchTestKey('Enter', true); window.__fireSharkerDebug.dispatchTestKey('Enter', false); }
      return w?.tick ?? 0;
    }, job.holdFire !== false);
    const tickTo = async (t) => { for (let g = 0; g < 4000; g++) { const left = t - (await assist()); if (left <= 0) return; await page.clock.runFor(left > 40 ? 16 * 30 : 16); } };
    const tick = () => page.evaluate(() => window.__fireSharkerDebug.getWorldState()?.tick ?? 0);
    await until(() => Boolean(window.__fireSharkerDebug));
    await page.evaluate((j) => window.__fireSharkerDebug.startDirectCombat({ mode: 'solo', airframeId: 'chassis_balanced', weapon: 'wpn_spread', startWeaponLevel: 4,
      sectorId: j.stage, segmentIndex: j.seg ?? 0, maxSectorIndex: 9, seed: 7 }), job);
    await until((id) => { const s = window.__fireSharkerDebug.getSnapshot(); return s && s.screen === 'combat' && s.sectorId === id && s.tick > 5; }, job.stage);
    await tickTo((await tick()) + 140);
    const jump = Math.max(0, job.scrollPx - 330);
    if (jump > 0) await page.evaluate((px) => { const t = window.__fireSharkerDebug.getWorldState().timeline; t.segmentScrollPxFx += px * 256; t.totalScrollPxFx += px * 256; }, jump - 140);
    // wait for the enemy to be on screen
    const find = (j) => {
      const w = window.__fireSharkerDebug.getWorldState(); if (!w) return null;
      const m = j.margin ?? 20;
      const list = w.pools.enemies.filter((e) => e.active && e.enemyId === j.enemy && e.y / 256 > m && e.y / 256 < 360 - m && e.x / 256 > 0 && e.x / 256 < 270);
      if (list.length <= (j.skip ?? 0)) return null;
      const e = list[j.skip ?? 0];
      return { uid: e.uid, x: e.x / 256, y: e.y / 256, vx: e.vx, vy: e.vy, hp: e.hpSub, tick: w.tick, scroll: Math.round(w.timeline.segmentScrollPxFx / 256) };
    };
    let hit = null;
    for (let g = 0; g < 900 && !hit; g++) { await assist(); hit = await page.evaluate(find, job); if (!hit) await page.clock.runFor(16 * 4); }
    if (!hit) { console.log('MISS', job.name); log.push({ name: job.name, miss: true }); await page.close(); continue; }
    if (job.wait) { await tickTo((await tick()) + job.wait); }
    const uid = hit.uid;
    const n = job.frames ?? 1;
    for (let f = 0; f < n; f++) {
      if (f > 0) await tickTo((await tick()) + (job.step ?? 4));
      await page.clock.runFor(16);
      const st = await page.evaluate((uid) => { const w = window.__fireSharkerDebug.getWorldState(); const e = w.pools.enemies.find((e) => e.active && e.uid === uid);
        return e ? { x: e.x / 256, y: e.y / 256, vx: e.vx, vy: e.vy, hp: e.hpSub, tick: w.tick, scroll: Math.round(w.timeline.segmentScrollPxFx / 256) } : { gone: true, tick: w.tick }; }, uid);
      const buf = await page.locator(CANVAS).screenshot();
      const img = decodePng(buf);
      const full = resampleNearest(img, 270, 360);
      const tag = n > 1 ? `-f${String(f).padStart(2, '0')}` : '';
      if (f === 0 || job.full) writeFileSync(join(out, `${job.name}${tag}-full.png`), encodePng(full));
      const B = job.box ?? 64;
      const cx = job.fixed ? job.fixed[0] : st.x ?? hit.x, cy = job.fixed ? job.fixed[1] : st.y ?? hit.y;
      const x0 = Math.max(0, Math.min(270 - B, Math.round(cx - B / 2 + (job.dx ?? 0)))), y0 = Math.max(0, Math.min(360 - B, Math.round(cy - B / 2 + (job.dy ?? 0))));
      const crop = resampleNearest(full, B, B, { x: x0, y: y0, w: B, h: B });
      writeFileSync(join(out, `${job.name}${tag}-1x.png`), encodePng(crop));
      writeFileSync(join(out, `${job.name}${tag}-3x.png`), encodePng(resampleNearest(crop, B * 3, B * 3)));
      log.push({ name: job.name, f, ...st, canvas: [img.width, img.height] });
      console.log(job.name, f, JSON.stringify(st), img.width, img.height);
      if (st.gone && !job.keepGoing) break;
    }
    await page.close();
  }
} finally {
  writeFileSync(join(out, 'hunt-log.json'), JSON.stringify(log, null, 1));
  await browser.close(); server.kill();
}
