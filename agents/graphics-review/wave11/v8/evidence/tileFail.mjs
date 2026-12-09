// Wave 11 v8 audit: what does terrain fall back to when a stage tile kit fails to load?
// Run from a repo root that has dist/:  [BLOCK=<url regex>] node <this> <outDir> <port> <tag>
// Default BLOCK aborts the stage tile kit JSON; BLOCK='/assets/sheet-[^/]*\.png$' aborts every v0.8 sprite pack sheet.
import { chromium } from '@playwright/test';
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
const [out, portS, tag] = process.argv.slice(2); const port = Number(portS); mkdirSync(out, { recursive: true });
const proc = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--host', '127.0.0.1', '--port', String(port), '--strictPort'], { stdio: 'ignore' });
for (let i = 0; i < 200; i++) { try { if ((await fetch(`http://127.0.0.1:${port}/`)).ok) break; } catch {} await new Promise((r) => setTimeout(r, 100)); }
const browser = await chromium.launch({ args: ['--use-gl=angle', '--enable-unsafe-swiftshader'] });
const res = [];
try {
  for (const [sector, short] of [['classic_s3', 'classic-s3'], ['sec_2_azure_armada', 'core-s2']]) for (const block of [false, true]) {
    const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
    const logs = []; page.on('console', (m) => { if (m.type() === 'warning' || m.type() === 'error') logs.push(m.text().slice(0, 140)); }); page.on('pageerror', (e) => logs.push('pageerror ' + e.message));
    let aborted = 0;
    if (block) await page.route(process.env.BLOCK ? new RegExp(process.env.BLOCK) : /\/assets\/(tileset|classic_s\d+|core_s\d+)-[^/]*\.json$/, (r) => { aborted++; return r.abort(); });
    await page.addInitScript(() => Object.defineProperty(navigator, 'getGamepads', { value: () => [], configurable: true }));
    await page.clock.install({ time: 0 });
    await page.goto(`http://127.0.0.1:${port}/`);
    await page.clock.pauseAt(1000);
    const until = async (pred, arg, max = 3000) => { for (let i = 0; i < max; i++) { if (await page.evaluate(pred, arg)) return; try { await page.clock.runFor(16); } catch (e) { logs.push("runFor " + String(e.message).slice(0, 120)); } } throw new Error("timeout"); };
    await until(() => Boolean(window.__FIRE_SHARKER__));
    await page.evaluate((s) => window.__FIRE_SHARKER__.startDirectCombat({ mode: 'solo', weapon: 'wpn_flamer', p2Weapon: null, startWeaponLevel: 1, sectorId: s, segmentIndex: 0, maxSectorIndex: s.startsWith('classic') ? 9 : 5, seed: 7 }), sector);
    await until((id) => { const s = window.__FIRE_SHARKER__.getSnapshot(); return s && s.screen === 'combat' && s.sectorId === id && s.tick > 5; }, sector);
    for (let g = 0; g < 200; g++) { const t = await page.evaluate(() => { const w = window.__FIRE_SHARKER__.getWorldState(); if (w) { w.players[0].iFrames = 100000; w.players[0].autofireEnabled = false; } return w?.tick ?? 0; }); if (t >= 200) break; try { await page.clock.runFor(16 * 5); } catch (e) { logs.push("runFor " + String(e.message).slice(0, 120)); } }
    const file = join(out, `${tag}-${short}-${block ? 'tilefail' : 'ok'}.png`);
    await page.locator('[data-testid="playfield-mount"] canvas').screenshot({ path: file });
    const d = await page.evaluate(() => window.__FIRE_SHARKER__.getRenderDiagnostics());
    res.push({ tag, short, block, aborted, stageTiles: d.stageTileTerrainActive, logs: logs.slice(0, 3), file });
    console.log(tag, short, block ? "BLOCKED" : "ok", "aborted=", aborted, "stageTileTerrainActive=", d.stageTileTerrainActive, "errors=", logs.length, [...new Set(logs.map((l) => l.split("\n")[0]))].slice(0, 3).join(" | "));
    await page.close();
  }
} finally { await browser.close(); proc.kill(); }
writeFileSync(join(out, `${tag}-tilefail.json`), JSON.stringify(res, null, 1));
