// Wave 11 v8 audit: exercise accessibility paths + graphics tiers on the single v0.8 path (SwiftShader = software WebGL).
// Run from the repo root after `pnpm build`:  node agents/graphics-review/wave11/v8/evidence/a11yTiers.mjs <outDir> [port]
import { chromium } from '@playwright/test';
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { readPng } from '../../../../../tools/gfx/png.mjs';
const out = process.argv[2]; const port = Number(process.argv[3] ?? 5010); mkdirSync(out, { recursive: true });
const CANVAS = '[data-testid="playfield-mount"] canvas';
const CASES = [
  { name: 'off', settings: {} },
  { name: 'deuteranopia', settings: { colorBlindMode: 'deuteranopia' } },
  { name: 'protanopia', settings: { colorBlindMode: 'protanopia' } },
  { name: 'tritanopia', settings: { colorBlindMode: 'tritanopia' } },
  { name: 'high_contrast', settings: { colorBlindMode: 'high_contrast' } },
  { name: 'reduced', settings: { reducedFlash: true, screenShake: 'off' }, reducedMotion: true },
  { name: 'q-high', query: 'graphics=high' },
  { name: 'q-balanced', query: 'graphics=balanced' },
  { name: 'q-retro', query: 'graphics=retro' },
  { name: 'q-low', query: 'graphics=low' },
  { name: 's-retro', settings: { graphicsQuality: 'retro' } },
];
const STAGES = [['sec_3_foundry_rail', 'core-s3'], ['classic_s2', 'classic-s2']];
const proc = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--host', '127.0.0.1', '--port', String(port), '--strictPort'], { stdio: 'ignore' });
for (let i = 0; i < 200; i++) { try { if ((await fetch(`http://127.0.0.1:${port}/`)).ok) break; } catch {} await new Promise((r) => setTimeout(r, 100)); }
const browser = await chromium.launch({ args: ['--use-gl=angle', '--enable-unsafe-swiftshader'] });
const report = [];
try {
  for (const c of CASES) for (const [sector, short] of STAGES) {
    const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    if (c.reducedMotion) await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.addInitScript(() => Object.defineProperty(navigator, 'getGamepads', { value: () => [], configurable: true }));
    await page.clock.install({ time: 0 });
    await page.goto(`http://127.0.0.1:${port}/${c.query ? `?${c.query}` : ''}`);
    await page.clock.pauseAt(1000);
    const until = async (pred, arg, max = 3000) => { for (let i = 0; i < max; i++) { if (await page.evaluate(pred, arg)) return; await page.clock.runFor(16); } throw new Error('timeout'); };
    await until(() => Boolean(window.__FIRE_SHARKER__));
    if (c.settings && Object.keys(c.settings).length) {
      await page.evaluate(async (s) => { const d = window.__FIRE_SHARKER__; await d.setProfileV4({ settings: s }); }, c.settings);
    }
    await page.evaluate((a) => window.__FIRE_SHARKER__.startDirectCombat({ mode: 'solo', weapon: 'wpn_flamer', p2Weapon: null, startWeaponLevel: 4, sectorId: a.sector, segmentIndex: 0, maxSectorIndex: a.sector.startsWith('classic') ? 9 : 5, seed: 7 }), { sector });
    await until((id) => { const s = window.__FIRE_SHARKER__.getSnapshot(); return s && s.screen === 'combat' && s.sectorId === id && s.tick > 5 && Boolean(document.querySelector('[data-testid="playfield-mount"] canvas')); }, sector);
    for (let g = 0; g < 400; g++) { const t = await page.evaluate(() => { const w = window.__FIRE_SHARKER__.getWorldState(); if (w) w.players[0].iFrames = 100000; if (w?.phase === 'RefitOffer' && w.refitOffer?.active) window.__FIRE_SHARKER__.dispatchDraftAction(0, 'pick_0'); return w?.tick ?? 0; }); if (t >= 260) break; await page.clock.runFor(t < 220 ? 16 * 10 : 16); }
    const file = join(out, `${short}-${c.name}-canvas.png`);
    await page.locator(CANVAS).screenshot({ path: file });
    const diag = await page.evaluate(() => { const d = window.__FIRE_SHARKER__.getRenderDiagnostics(); const p = window.__FIRE_SHARKER__.getSnapshot(); return { ...d, settings: undefined, rootClasses: document.documentElement.className }; });
    const prof = await page.evaluate(async () => (await window.__FIRE_SHARKER__.getPersistedProfile())?.settings);
    report.push({ case: c.name, stage: short, file, errors, settings: prof, diag });
    await page.close();
  }
} finally { await browser.close(); proc.kill(); }
// pixel deltas vs the 'off' case of the same stage + bullet-band survival
const hsv = (r, g, b) => { const mx = Math.max(r, g, b) / 255, mn = Math.min(r, g, b) / 255, d = mx - mn; let h = 0; if (d) { if (mx === r / 255) h = 60 * (((g - b) / 255 / d) % 6); else if (mx === g / 255) h = 60 * ((b - r) / 255 / d + 2); else h = 60 * ((r - g) / 255 / d + 4); } return { h: (h + 360) % 360, s: mx ? d / mx : 0, v: mx }; };
for (const r of report) {
  const img = readPng(r.file), ref = readPng(report.find((x) => x.case === 'off' && x.stage === r.stage).file);
  let diff = 0, magenta = 0; for (let i = 0; i < img.data.length; i += 4) { if (Math.abs(img.data[i] - ref.data[i]) + Math.abs(img.data[i + 1] - ref.data[i + 1]) + Math.abs(img.data[i + 2] - ref.data[i + 2]) > 6) diff++; const { h, s, v } = hsv(img.data[i], img.data[i + 1], img.data[i + 2]); if (h >= 280 && h <= 340 && s > 0.55 && v > 0.55) magenta++; }
  r.pxChangedVsOff = diff; r.bulletBandPx = magenta;
  console.log(`${r.stage.padEnd(11)} ${r.case.padEnd(14)} changedVsOff=${String(diff).padStart(6)} bulletBandPx=${String(magenta).padStart(5)} errors=${r.errors.length} cb=${r.settings?.colorBlindMode} rf=${r.settings?.reducedFlash} gq=${r.settings?.graphicsQuality} diag=${JSON.stringify({ q: r.diag.effectiveGraphicsQuality ?? r.diag.graphicsQuality, sf: r.diag.shaderFallback, lights: r.diag.activeLights, filters: r.diag.activeFilters, atlas: r.diag.atlasVramBytes, total: r.diag.totalVramBytes, tiles: r.diag.stageTileTerrainActive, packs: r.diag.v8LoadedPacks?.length })}`);
}
writeFileSync(join(out, 'report.json'), JSON.stringify(report, null, 1));
