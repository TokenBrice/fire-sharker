#!/usr/bin/env node
/**
 * Fire Sharker v0.8 — Stage 2 FX & Spread Shot Evidence Generator (task s2d, port 4214).
 *
 * Generates:
 *  1. 4x filmstrips of EVERY new v0.8 FX animation & spread shot composited over real
 *     Stage 2 grass, sea, sand (and tarmac) crops from `assets/tiles/pilot-p/classic_s2.png`.
 *  2. In-game Playwright captures on port 4214 (before flag-off vs after `?v8art=1`) of:
 *     - Busy Stage 2 mixed-land combat (craters, burning wrecks, damaged enemies, heavy kill
 *       mid-explosion with tumbling debris & shockwave ring, Electric Aqua spread shots over grass/sand,
 *       and magenta enemy bullets clearly readable on top).
 *     - Busy Stage 2 sea & coast combat (spread shots over sea, water splashes, oil slicks + floating debris).
 *
 * Usage:
 *   node tools/gfx/s2dEvidence.mjs [--sheets-only] [--port 4214] [--out agents/graphics-review/stage2/s2d]
 */
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readPng, scaleNearest, writePng } from './png.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const args = process.argv.slice(2);
const sheetsOnly = args.includes('--sheets-only');
const portArgIdx = args.indexOf('--port');
const PORT = portArgIdx >= 0 ? Number(args[portArgIdx + 1]) : 4214;
const outArgIdx = args.indexOf('--out');
const OUT_DIR = resolve(ROOT, outArgIdx >= 0 ? args[outArgIdx + 1] : 'agents/graphics-review/stage2/s2d');
if (PORT === 4173) throw new Error('Port 4173 is reserved; use 4214');
mkdirSync(OUT_DIR, { recursive: true });

// ─────────────────────────────────────────────────────────────────────────────
// 1. Filmstrips over real Stage 2 grass, sea, sand & tarmac crops (4x nearest)
// ─────────────────────────────────────────────────────────────────────────────

function cropTile(src, sx, sy, w, h) {
  const data = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    const off = ((sy + y) * src.width + sx) * 4;
    data.set(src.data.subarray(off, off + w * 4), y * w * 4);
  }
  return { width: w, height: h, data };
}

function fillTiled(dst, dstW, x0, y0, w, h, tile) {
  for (let y = 0; y < h; y++) {
    const ty = y % tile.height;
    for (let x = 0; x < w; x++) {
      const tx = x % tile.width;
      const si = (ty * tile.width + tx) * 4;
      const di = ((y0 + y) * dstW + (x0 + x)) * 4;
      dst[di] = tile.data[si];
      dst[di + 1] = tile.data[si + 1];
      dst[di + 2] = tile.data[si + 2];
      dst[di + 3] = 255;
    }
  }
}

function blitSprite(dst, dstW, dstH, sprite, cx, cy) {
  const ox = Math.round(cx - sprite.width * 0.5);
  const oy = Math.round(cy - sprite.height * 0.5);
  for (let y = 0; y < sprite.height; y++) {
    const dy = oy + y;
    if (dy < 0 || dy >= dstH) continue;
    for (let x = 0; x < sprite.width; x++) {
      const dx = ox + x;
      if (dx < 0 || dx >= dstW) continue;
      const si = (y * sprite.width + x) * 4;
      const a = sprite.rgba[si + 3] / 255;
      if (a <= 0) continue;
      const di = (dy * dstW + dx) * 4;
      dst[di] = Math.round(sprite.rgba[si] * a + dst[di] * (1 - a));
      dst[di + 1] = Math.round(sprite.rgba[si + 1] * a + dst[di + 1] * (1 - a));
      dst[di + 2] = Math.round(sprite.rgba[si + 2] * a + dst[di + 2] * (1 - a));
      dst[di + 3] = 255;
    }
  }
}

/**
 * Render rows of sprite strips side-by-side over multiple terrain tiles (e.g., grass | sea | sand).
 * Each row is `{ ids: string[], cellW: number, cellH: number }`.
 */
function buildTerrainFilmstrip(baked, rows, terrains, outPath4x, outPath1x = null) {
  const PAD_X = 4;
  const PAD_Y = 4;
  const GAP = 3;
  const bandW = Math.max(...rows.map((r) => r.ids.length * r.cellW)) + PAD_X * 2;
  const totalH = rows.reduce((acc, r) => acc + r.cellH + PAD_Y, PAD_Y);
  const totalW = terrains.length * bandW + (terrains.length - 1) * GAP;
  const data = new Uint8Array(totalW * totalH * 4);
  // Dark separator background
  for (let i = 0; i < totalW * totalH; i++) {
    data[i * 4] = 11;
    data[i * 4 + 1] = 13;
    data[i * 4 + 2] = 26;
    data[i * 4 + 3] = 255;
  }

  for (let ti = 0; ti < terrains.length; ti++) {
    const bx = ti * (bandW + GAP);
    fillTiled(data, totalW, bx, 0, bandW, totalH, terrains[ti]);
    let curY = PAD_Y;
    for (const row of rows) {
      for (let i = 0; i < row.ids.length; i++) {
        const sp = baked.get(row.ids[i]);
        if (!sp) continue;
        const cx = bx + PAD_X + i * row.cellW + row.cellW * 0.5;
        const cy = curY + row.cellH * 0.5;
        blitSprite(data, totalW, totalH, sp, cx, cy);
      }
      curY += row.cellH + PAD_Y;
    }
  }

  const img1x = { width: totalW, height: totalH, data };
  if (outPath1x) writePng(outPath1x, img1x);
  writePng(outPath4x, scaleNearest(img1x, 4));
  console.log(`wrote ${outPath4x} (${totalW * 4}x${totalH * 4})`);
}

async function generateFilmstrips() {
  const tileImg = readPng(resolve(ROOT, 'assets/tiles/pilot-p/classic_s2.png'));
  const seaTile = cropTile(tileImg, 0, 0, 32, 16);
  const sandTile = cropTile(tileImg, 160, 0, 32, 16);
  const grassTile = cropTile(tileImg, 192, 0, 32, 16);
  const tarmacTile = cropTile(tileImg, 64, 16, 32, 16);

  const vite = await createServer({ root: ROOT, appType: 'custom', server: { middlewareMode: true }, logLevel: 'error' });
  try {
    const v8Fx = await vite.ssrLoadModule('/src/render/sprites/bakery/v8Fx.ts');
    const bakery = await vite.ssrLoadModule('/src/render/sprites/proceduralBakery.ts');
    const baked = new Map(v8Fx.bakeV8FxSprites1x());
    // Also grab 1x-downsampled enemy bullet orb/diamond for side-by-side readability comparison on spread sheet
    const core = bakery.bakeCoreSprites({ includeNormals: false, includeV8Fx: false });
    for (const bid of ['bullet_enemy_orb', 'bullet_enemy_diamond']) {
      const b2 = core.get(bid);
      if (b2) {
        // 2x -> 1x nearest sample for 1x logical scale comparison
        const w = b2.width >> 1;
        const h = b2.height >> 1;
        const rgba = new Uint8ClampedArray(w * h * 4);
        for (let y = 0; y < h; y++) {
          for (let x = 0; x < w; x++) {
            const si = ((y * 2) * b2.width + x * 2) * 4;
            const di = (y * w + x) * 4;
            rgba.set(b2.rgba.subarray(si, si + 4), di);
          }
        }
        baked.set(bid, { id: bid, width: w, height: h, rgba });
      }
    }

    // Sheet A: Ground & Water Aftermath (craters 12/20/28/40, water slicks 20/28/40, 4f fire, 4f smoke sm & lg)
    buildTerrainFilmstrip(
      baked,
      [
        { ids: [...v8Fx.V8_CRATER_IDS], cellW: 44, cellH: 44 },
        { ids: [...v8Fx.V8_WATER_SLICK_IDS], cellW: 44, cellH: 44 },
        { ids: [...v8Fx.V8_FIRE_IDS, ...v8Fx.V8_SMOKE_SM_IDS], cellW: 20, cellH: 20 },
        { ids: [...v8Fx.V8_SMOKE_LG_IDS], cellW: 26, cellH: 24 },
      ],
      [grassTile, seaTile, sandTile],
      join(OUT_DIR, 'filmstrip-aftermath-4x.png'),
      join(OUT_DIR, 'filmstrip-aftermath-1x.png'),
    );

    // Sheet B: Small FX (enemy muzzles sm/lg 3f, sparks + 3f hit flash, 4x4f tumbling debris, 5f shockwave, water splash sm/lg + ripple)
    buildTerrainFilmstrip(
      baked,
      [
        { ids: [...v8Fx.V8_ENEMY_MUZZLE_SM_IDS, ...v8Fx.V8_ENEMY_MUZZLE_LG_IDS, ...v8Fx.V8_SPARK_IDS], cellW: 20, cellH: 24 },
        { ids: [...v8Fx.V8_HIT_FLASH_IDS, ...v8Fx.V8_WATER_SPLASH_SM_IDS], cellW: 20, cellH: 18 },
        { ids: [...v8Fx.V8_DEBRIS_PLATE_IDS, ...v8Fx.V8_DEBRIS_GIRDER_IDS], cellW: 16, cellH: 14 },
        { ids: [...v8Fx.V8_DEBRIS_SHARD_IDS, ...v8Fx.V8_DEBRIS_CAP_IDS], cellW: 16, cellH: 14 },
        { ids: [...v8Fx.V8_WATER_SPLASH_LG_IDS], cellW: 30, cellH: 38 },
        { ids: [...v8Fx.V8_WATER_RIPPLE_IDS], cellW: 36, cellH: 34 },
        { ids: [...v8Fx.V8_SHOCKWAVE_IDS], cellW: 66, cellH: 66 },
      ],
      [grassTile, seaTile, sandTile],
      join(OUT_DIR, 'filmstrip-smallfx-4x.png'),
      join(OUT_DIR, 'filmstrip-smallfx-1x.png'),
    );

    // Sheet C: Spread Shot Readability on Grass | Sea | Sand | Tarmac + Magenta Bullet reference
    buildTerrainFilmstrip(
      baked,
      [
        { ids: [v8Fx.V8_SPREAD_CENTER_IDS[1][0], v8Fx.V8_SPREAD_CENTER_IDS[2][0], v8Fx.V8_SPREAD_CENTER_IDS[3][0], v8Fx.V8_SPREAD_CENTER_IDS[4][0], v8Fx.V8_SPREAD_CENTER_IDS[5][0], v8Fx.V8_SPREAD_CENTER_IDS[6][0]], cellW: 22, cellH: 30 },
        { ids: [...v8Fx.V8_SPREAD_CENTER_IDS[4], ...v8Fx.V8_SPREAD_SIDE_IDS[4], 'bullet_enemy_orb', 'bullet_enemy_diamond'], cellW: 18, cellH: 26 },
        { ids: [v8Fx.V8_SPREAD_SIDE_IDS[1][0], v8Fx.V8_SPREAD_SIDE_IDS[2][0], v8Fx.V8_SPREAD_SIDE_IDS[3][0], v8Fx.V8_SPREAD_SIDE_IDS[4][0], v8Fx.V8_SPREAD_SIDE_IDS[5][0], v8Fx.V8_SPREAD_SIDE_IDS[6][0]], cellW: 16, cellH: 22 },
        { ids: [...v8Fx.V8_SPREAD_CRESCENT_LO_IDS, ...v8Fx.V8_SPREAD_CRESCENT_HI_IDS, ...v8Fx.V8_SPREAD_FLAK_IDS], cellW: 18, cellH: 14 },
        { ids: [...v8Fx.V8_SPREAD_MUZZLE_T1_IDS, ...v8Fx.V8_SPREAD_MUZZLE_T2_IDS, v8Fx.V8_SPREAD_MUZZLE_T3_IDS[1]], cellW: 26, cellH: 20 },
      ],
      [grassTile, seaTile, sandTile, tarmacTile],
      join(OUT_DIR, 'filmstrip-spread-4x.png'),
      join(OUT_DIR, 'filmstrip-spread-1x.png'),
    );
  } finally {
    await vite.close();
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// 2. Live In-Game Captures on port 4214 (Before flag-off vs After ?v8art=1)
// ─────────────────────────────────────────────────────────────────────────────

function stitchSideBySide(leftPath, rightPath, outPath) {
  const L = readPng(leftPath);
  const R = readPng(rightPath);
  const GAP = 4;
  const W = L.width + GAP + R.width;
  const H = Math.max(L.height, R.height);
  const data = new Uint8Array(W * H * 4);
  for (let i = 0; i < W * H; i++) {
    data[i * 4] = 11;
    data[i * 4 + 1] = 13;
    data[i * 4 + 2] = 26;
    data[i * 4 + 3] = 255;
  }
  for (let y = 0; y < L.height; y++) {
    data.set(L.data.subarray(y * L.width * 4, (y + 1) * L.width * 4), y * W * 4);
  }
  for (let y = 0; y < R.height; y++) {
    data.set(R.data.subarray(y * R.width * 4, (y + 1) * R.width * 4), (y * W + L.width + GAP) * 4);
  }
  writePng(outPath, { width: W, height: H, data });
  console.log(`wrote ${outPath} (${W}x${H})`);
}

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

async function captureInGame() {
  const server = await startPreview(PORT);
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--enable-unsafe-swiftshader'] });
  const CANVAS = '[data-testid="playfield-mount"] canvas';
  try {
    for (const variant of [
      { label: 'before', query: '' },
      { label: 'after', query: '?v8art=1' },
    ]) {
      const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
      await page.addInitScript(() => Object.defineProperty(navigator, 'getGamepads', { value: () => [], configurable: true }));
      page.on('pageerror', (e) => console.log('pageerror', e.message));
      await page.clock.install({ time: 0 });
      await page.goto(`http://127.0.0.1:${PORT}/${variant.query}`);
      await page.clock.pauseAt(1000);

      async function until(pred, arg, maxFrames = 3000) {
        for (let i = 0; i < maxFrames; i++) {
          if (await page.evaluate(pred, arg)) return;
          await page.clock.runFor(16);
        }
        throw new Error('frozen clock condition timeout');
      }
      const assist = () =>
        page.evaluate(() => {
          const w = window.__fireSharkerDebug.getWorldState();
          if (w) w.players[0].iFrames = 100000;
          if (document.querySelector('[data-testid="retrofit-picker"]')) {
            window.__fireSharkerDebug.dispatchTestKey('Enter', true);
            window.__fireSharkerDebug.dispatchTestKey('Enter', false);
          }
          return w?.tick ?? 0;
        });
      const worldTick = () => page.evaluate(() => window.__fireSharkerDebug.getWorldState()?.tick ?? 0);
      async function tickTo(target) {
        for (let g = 0; g < 4000; g++) {
          const left = target - (await assist());
          if (left <= 0) return;
          await page.clock.runFor(left > 40 ? 16 * 30 : 16);
        }
        throw new Error(`tick ${target} not reached`);
      }

      await until(() => Boolean(window.__fireSharkerDebug));

      // Helper to launch Stage 2 at a scroll position with Lv4 spread
      async function launchAt(scrollPx, runupTicks) {
        await page.evaluate(() =>
          window.__fireSharkerDebug.startDirectCombat({
            mode: 'solo',
            airframeId: 'chassis_balanced',
            weapon: 'wpn_spread',
            startWeaponLevel: 4,
            sectorId: 'classic_s2',
            segmentIndex: 0,
            maxSectorIndex: 9,
            seed: 7,
          }),
        );
        await until(() => {
          const s = window.__fireSharkerDebug.getSnapshot();
          return s && s.screen === 'combat' && s.sectorId === 'classic_s2' && s.tick > 5 && Boolean(document.querySelector('[data-testid="playfield-mount"] canvas'));
        });
        if (scrollPx > 0) {
          await tickTo((await worldTick()) + 140);
          await page.evaluate((px) => {
            const t = window.__fireSharkerDebug.getWorldState().timeline;
            t.segmentScrollPxFx += px * 256;
            t.totalScrollPxFx += px * 256;
          }, scrollPx);
        }
        await tickTo((await worldTick()) + runupTicks);
      }

      // ── Scene 1: Busy Stage 2 Mixed-Land Combat (grass + sand + craters + burning wrecks + heavy kill mid-blast + spread shots) ──
      await launchAt(0, 175);
      // Spawn real ground targets in front of the player's spread fire so the REAL sim emits enemy_destroyed
      // (creating authentic opaque craters, burning wrecks, rising pixel smoke, and a heavy kill mid-explosion + shockwave + debris!).
      await page.evaluate(() => {
        const w = window.__fireSharkerDebug.getWorldState();
        w.players[0].x = 128 * 256;
        w.players[0].y = 292 * 256;
        w.players[0].prevX = 128 * 256;
        w.players[0].prevY = 292 * 256;
        w.players[0].iFrames = 0;

        // Place 3 low-HP ground tanks in the spread cone so they die naturally within ~4 ticks, leaving craters & burning wrecks
        const targets = [
          { x: 100, y: 185, id: 'enemy_light_tank', size: 'medium' },
          { x: 152, y: 195, id: 'enemy_heavy_tank', size: 'large' },
          { x: 124, y: 155, id: 'enemy_light_tank', size: 'small' },
        ];
        let placed = 0;
        for (const en of w.pools.enemies) {
          if (en.active || placed >= targets.length) continue;
          const t = targets[placed++];
          en.active = true;
          en.uid = 90000 + placed;
          en.enemyId = t.id;
          en.bossPartId = null;
          en.layer = 'ground';
          en.path = 'scroll_ground';
          en.x = t.x * 256;
          en.y = t.y * 256;
          en.vx = 0;
          en.vy = 0;
          en.hpSub = 1;
          en.maxHpSub = 2000;
          en.armorBps = 0;
          en.radiusFx = 14 * 256;
          en.explosionSize = t.size;
          en.score = 200;
          en.ageTicks = 10;
          en.parentEnemyUid = -1;
        }
      });
      // Advance 32 ticks so those 3 targets explode naturally and leave smoking/burning craters & wrecks
      await tickTo((await worldTick()) + 32);

      // Now place ONE heavy tank right in front of the player's nose to trigger a fresh HEAVY KILL mid-explosion
      // (72×72 fireball + 10-tick ground shockwave + 5 tumbling debris shards) + 2 damaged enemies (<50% & <25% HP)!
      await page.evaluate(() => {
        const w = window.__fireSharkerDebug.getWorldState();
        w.players[0].x = 128 * 256;
        w.players[0].y = 296 * 256;
        w.players[0].prevX = 128 * 256;
        w.players[0].prevY = 296 * 256;
        w.players[0].iFrames = 0;

        // 1. Place a 1-HP heavy tank right on the sand/grass line in the center spread beam
        let spawnedHeavy = false;
        let spawnedDmg = 0;
        for (const en of w.pools.enemies) {
          if (en.active) continue;
          if (!spawnedHeavy) {
            spawnedHeavy = true;
            en.active = true;
            en.uid = 90101;
            en.enemyId = 'enemy_heavy_tank';
            en.bossPartId = null;
            en.layer = 'ground';
            en.path = 'scroll_ground';
            en.x = 132 * 256;
            en.y = 148 * 256;
            en.vx = 0;
            en.vy = 0;
            en.hpSub = 1;
            en.maxHpSub = 4000;
            en.armorBps = 0;
            en.radiusFx = 18 * 256;
            en.explosionSize = 'large';
            en.score = 500;
            en.ageTicks = 10;
            en.parentEnemyUid = -1;
          } else if (spawnedDmg < 2) {
            spawnedDmg++;
            en.active = true;
            en.uid = 90110 + spawnedDmg;
            en.enemyId = spawnedDmg === 1 ? 'enemy_heavy_tank' : 'enemy_light_tank';
            en.bossPartId = null;
            en.layer = 'ground';
            en.path = 'scroll_ground';
            en.x = (spawnedDmg === 1 ? 56 : 212) * 256;
            en.y = (spawnedDmg === 1 ? 156 : 124) * 256;
            en.vx = 0;
            en.vy = 0;
            en.maxHpSub = 6000;
            // One <20% HP (burning + dense smoke), one <45% HP (smoking trail)
            en.hpSub = spawnedDmg === 1 ? 1000 : 2500;
            en.armorBps = 0;
            en.radiusFx = 14 * 256;
            en.explosionSize = 'medium';
            en.score = 200;
            en.ageTicks = 20;
            en.parentEnemyUid = -1;
          } else {
            break;
          }
        }
      });
      // Advance 6 ticks so the spread shot hits and detonates the heavy tank right into peak explosion + shockwave + flying debris!
      await tickTo((await worldTick()) + 6);
      await page.evaluate(() => {
        const w = window.__fireSharkerDebug.getWorldState();
        w.players[0].iFrames = 0;
      });
      await page.clock.runFor(16);
      await page.locator(CANVAS).screenshot({ path: join(OUT_DIR, `ingame-s2-land-${variant.label}.png`) });
      console.log(`captured ingame-s2-land-${variant.label}.png`);

      // ── Scene 2: Stage 2 Sea & Coast Combat (spread shots over sea, water splashes, oil slicks + floating debris) ──
      await launchAt(1460, 120);
      await page.evaluate(() => {
        const w = window.__fireSharkerDebug.getWorldState();
        w.players[0].x = 122 * 256;
        w.players[0].y = 294 * 256;
        w.players[0].prevX = 122 * 256;
        w.players[0].prevY = 294 * 256;
        w.players[0].iFrames = 0;
        // Place 2 low-HP naval gunboats over open water so real sim kills leave persistent oil slicks + floating debris
        const boats = [
          { x: 96, y: 184, size: 'large' },
          { x: 146, y: 204, size: 'medium' },
        ];
        let placed = 0;
        for (const en of w.pools.enemies) {
          if (en.active || placed >= boats.length) continue;
          const b = boats[placed++];
          en.active = true;
          en.uid = 90200 + placed;
          en.enemyId = 'enemy_gunboat';
          en.bossPartId = null;
          en.layer = 'ground';
          en.path = 'scroll_ground';
          en.x = b.x * 256;
          en.y = b.y * 256;
          en.vx = 0;
          en.vy = 0;
          en.hpSub = 1;
          en.maxHpSub = 2000;
          en.armorBps = 0;
          en.radiusFx = 16 * 256;
          en.explosionSize = b.size;
          en.score = 250;
          en.ageTicks = 10;
          en.parentEnemyUid = -1;
        }
      });
      await tickTo((await worldTick()) + 28);
      await page.evaluate(() => {
        const w = window.__fireSharkerDebug.getWorldState();
        w.players[0].iFrames = 0;
        // Spawn a fresh heavy gunboat right in the spread lane for mid-explosion water geyser + shockwave + splash!
        for (const en of w.pools.enemies) {
          if (en.active) continue;
          en.active = true;
          en.uid = 90250;
          en.enemyId = 'enemy_destroyer';
          en.bossPartId = null;
          en.layer = 'ground';
          en.path = 'scroll_ground';
          en.x = 122 * 256;
          en.y = 148 * 256;
          en.vx = 0;
          en.vy = 0;
          en.hpSub = 1;
          en.maxHpSub = 4000;
          en.armorBps = 0;
          en.radiusFx = 18 * 256;
          en.explosionSize = 'large';
          en.score = 500;
          en.ageTicks = 10;
          en.parentEnemyUid = -1;
          break;
        }
      });
      await tickTo((await worldTick()) + 6);
      await page.evaluate(() => {
        const w = window.__fireSharkerDebug.getWorldState();
        w.players[0].iFrames = 0;
      });
      await page.clock.runFor(16);
      await page.locator(CANVAS).screenshot({ path: join(OUT_DIR, `ingame-s2-sea-${variant.label}.png`) });
      console.log(`captured ingame-s2-sea-${variant.label}.png`);

      await page.close();
    }

    stitchSideBySide(
      join(OUT_DIR, 'ingame-s2-land-before.png'),
      join(OUT_DIR, 'ingame-s2-land-after.png'),
      join(OUT_DIR, 'compare-s2-land-before-after.png'),
    );
    stitchSideBySide(
      join(OUT_DIR, 'ingame-s2-sea-before.png'),
      join(OUT_DIR, 'ingame-s2-sea-after.png'),
      join(OUT_DIR, 'compare-s2-sea-before-after.png'),
    );
  } finally {
    await browser.close();
    server.kill();
  }
}

await generateFilmstrips();
if (!sheetsOnly) {
  await captureInGame();
}
