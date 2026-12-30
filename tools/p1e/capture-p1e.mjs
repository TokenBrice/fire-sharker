#!/usr/bin/env node
// Phase 1 Step 1.4/1.5 in-game evidence capture on port 4205 (`?v8art=1`).
// Prerequisite: `pnpm build` first.
// Captures:
//   - flamer-solo-boss-{canvas,page}.png   (Lv6 wpn_flamer solo vs boss with enemy bullets over flame)
//   - flamer-2p-boss-{canvas,page}.png     (Lv6 wpn_flamer 2P vs boss with enemy bullets over flame)
//   - flamer-solo-sand-{canvas,page}.png   (Lv6 wpn_flamer solo on Classic Stage 6 bright sand + shield arcs & focus brackets)
//   - flamer-2p-sand-{canvas,page}.png     (Lv6 wpn_flamer 2P on Classic Stage 6 bright sand + bullets & explosions)
//   - explosions-combat-canvas.png         (native 24/44/72 explosions live over combat)
import { chromium } from '@playwright/test';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isMain } from '../gfx/cli.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const PORT = 4205;
const CANVAS = '[data-testid="playfield-mount"] canvas';

if (isMain(import.meta.url, { values: ['--out'] })) { // body not indented, to keep blame on this one-off script
const outArgIdx = process.argv.indexOf('--out');
const OUT = resolve(ROOT, outArgIdx >= 0 && process.argv[outArgIdx + 1] ? process.argv[outArgIdx + 1] : 'agents/graphics-review/phase1/p1e');
mkdirSync(OUT, { recursive: true });

async function startPreview(port) {
  if (!existsSync(join(ROOT, 'dist/index.html'))) throw new Error('dist/ missing: run `pnpm build` first');
  const proc = spawn(
    process.execPath,
    [join(ROOT, 'node_modules/vite/bin/vite.js'), 'preview', '--host', '127.0.0.1', '--port', String(port), '--strictPort'],
    { cwd: ROOT, stdio: 'ignore' },
  );
  for (let i = 0; i < 100; i++) {
    try {
      if ((await fetch(`http://127.0.0.1:${port}/`)).ok) return proc;
    } catch {
      /* waiting */
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  proc.kill();
  throw new Error(`vite preview did not come up on port ${port}`);
}

const server = await startPreview(PORT);
const browser = await chromium.launch({ args: ['--use-gl=angle', '--enable-unsafe-swiftshader'] });
try {
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
  await page.addInitScript(() => Object.defineProperty(navigator, 'getGamepads', { value: () => [], configurable: true }));
  page.on('pageerror', (e) => console.log('pageerror', e.message));
  await page.clock.install({ time: 0 });
  await page.goto(`http://127.0.0.1:${PORT}/`);
  await page.clock.pauseAt(1000);

  async function until(pred, arg, maxFrames = 3000) {
    for (let i = 0; i < maxFrames; i++) {
      if (await page.evaluate(pred, arg)) return;
      await page.clock.runFor(16);
    }
    throw new Error(`frozen clock: condition not met within ${maxFrames} frames`);
  }

  const assist = () =>
    page.evaluate(() => {
      const w = window.__FIRE_SHARKER__.getWorldState();
      if (w) {
        for (const p of w.players) {
          if (p.active) {
            p.iFrames = 100000;
            p.shieldCharges = Math.max(p.shieldCharges, 2);
          }
        }
      }
      // v0.7 Refit Bay: the `RefitOffer` phase pauses the sim until every active pilot picks.
      if (w && w.phase === 'RefitOffer' && w.refitOffer?.active) {
        for (const pilot of [0, 1]) if (w.players[pilot]?.active) window.__FIRE_SHARKER__.dispatchDraftAction(pilot, 'pick_0');
      }
      return w?.tick ?? 0;
    });

  async function tickBy(ticks) {
    const start = await page.evaluate(() => window.__FIRE_SHARKER__.getWorldState()?.tick ?? 0);
    const target = start + ticks;
    for (let guard = 0; guard < 4000; guard++) {
      const left = target - (await assist());
      if (left <= 0) return;
      await page.clock.runFor(left > 30 ? 16 * 20 : 16);
    }
    throw new Error(`tick ${target} not reached`);
  }

  await until(() => Boolean(window.__FIRE_SHARKER__));

  async function launch(opts) {
    await page.evaluate((a) => window.__FIRE_SHARKER__.startDirectCombat(a), opts);
    await until(
      (id) => {
        const s = window.__FIRE_SHARKER__.getSnapshot();
        return s && s.screen === 'combat' && s.sectorId === id && s.tick > 5 && Boolean(document.querySelector('[data-testid="playfield-mount"] canvas'));
      },
      opts.sectorId,
    );
  }

  async function holdFire(mode, holdFocus = false) {
    await page.evaluate(
      ({ mode, holdFocus }) => {
        window.__FIRE_SHARKER__.dispatchTestKey('KeyZ', true);
        if (holdFocus) window.__FIRE_SHARKER__.dispatchTestKey('ShiftLeft', true);
        if (mode === 'coop') {
          window.__FIRE_SHARKER__.dispatchTestKey('Numpad1', true);
          window.__FIRE_SHARKER__.dispatchTestKey('KeyJ', true);
        }
      },
      { mode, holdFocus },
    );
  }

  async function releaseAll() {
    await page.evaluate(() => {
      for (const k of ['KeyZ', 'ShiftLeft', 'Numpad1', 'KeyJ']) {
        window.__FIRE_SHARKER__.dispatchTestKey(k, false);
      }
    });
  }

  async function spawnShowcaseBullets() {
    // Ensure clear enemy bullets cross directly over the roaring flame streams for readability verification
    await page.evaluate(() => {
      const w = window.__FIRE_SHARKER__.getWorldState();
      if (!w) return;
      const shapes = ['orb', 'med', 'diamond', 'needle'];
      let placed = 0;
      for (let i = 0; i < w.pools.enemyBullets.length && placed < 8; i++) {
        const b = w.pools.enemyBullets[i];
        if (b.active) continue;
        b.active = true;
        b.uid = 99000 + placed;
        b.x = (55 + placed * 22) * 256;
        b.y = (135 + (placed % 3) * 34) * 256;
        b.vx = 0;
        b.vy = 256;
        b.radiusFx = 1024;
        b.shape = shapes[placed % shapes.length];
        b.ordnanceKind = 'none';
        b.isBeam = false;
        b.lengthFx = 0;
        b.telegraphTicks = 0;
        b.ageTicks = placed * 3;
        b.maxAgeTicks = 300;
        placed++;
      }
    });
  }

  async function snap(name, includePage = false) {
    await page.clock.runFor(16);
    await page.locator(CANVAS).screenshot({ path: join(OUT, `${name}-canvas.png`) });
    if (includePage) {
      await page.screenshot({ path: join(OUT, `${name}-page.png`) });
    }
    console.log('captured', name);
  }

  // 1. Solo max-level wpn_flamer vs Boss (Core S1 boss) with live enemy bullets over flame
  await launch({
    mode: 'solo',
    weapon: 'wpn_flamer',
    startWeaponLevel: 6,
    sectorId: 'sec_1_emerald_foothills',
    segmentIndex: 7,
    maxSectorIndex: 5,
    seed: 7,
  });
  await holdFire('solo', false);
  await tickBy(240);
  await spawnShowcaseBullets();
  await snap('flamer-solo-boss', true);
  await releaseAll();

  // 2. 2P max-level wpn_flamer vs Boss (Core S1 boss) with live enemy bullets over both flames
  await launch({
    mode: 'coop',
    weapon: 'wpn_flamer',
    p2Weapon: 'wpn_flamer',
    startWeaponLevel: 6,
    sectorId: 'sec_1_emerald_foothills',
    segmentIndex: 7,
    maxSectorIndex: 5,
    seed: 7,
  });
  await holdFire('coop', false);
  await tickBy(240);
  await spawnShowcaseBullets();
  await snap('flamer-2p-boss', false);
  await releaseAll();

  // 3. Solo max-level wpn_flamer on bright sand (Classic Stage 6) + Focus brackets & wingtip shield arcs
  await launch({
    mode: 'solo',
    weapon: 'wpn_flamer',
    startWeaponLevel: 6,
    sectorId: 'classic_s6',
    segmentIndex: 0,
    maxSectorIndex: 9,
    seed: 7,
  });
  await tickBy(145);
  await page.evaluate(() => {
    const t = window.__FIRE_SHARKER__.getWorldState().timeline;
    t.segmentScrollPxFx += 1400 * 256;
    t.totalScrollPxFx += 1400 * 256;
  });
  await holdFire('solo', true);
  await tickBy(95);
  await spawnShowcaseBullets();
  await snap('flamer-solo-sand', false);
  await releaseAll();

  // 4. 2P max-level wpn_flamer on bright sand (Classic Stage 6) + enemy bullets + live combat explosions
  await launch({
    mode: 'coop',
    weapon: 'wpn_flamer',
    p2Weapon: 'wpn_flamer',
    startWeaponLevel: 6,
    sectorId: 'classic_s6',
    segmentIndex: 0,
    maxSectorIndex: 9,
    seed: 7,
  });
  await tickBy(145);
  await page.evaluate(() => {
    const t = window.__FIRE_SHARKER__.getWorldState().timeline;
    t.segmentScrollPxFx += 1400 * 256;
    t.totalScrollPxFx += 1400 * 256;
  });
  await holdFire('coop', false);
  await tickBy(95);
  await spawnShowcaseBullets();
  await snap('flamer-2p-sand', true);
  await releaseAll();
} finally {
  await browser.close();
  server.kill();
}
}
