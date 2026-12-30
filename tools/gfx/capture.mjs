#!/usr/bin/env node
// Playwright capture of playfield-canvas and full-page PNGs per stage x checkpoint, via the v0.7 debug bridge
// (window.__FIRE_SHARKER__, src/app/debugBridge.ts).
// Prerequisite: `pnpm build` (this script only serves dist/ with its own `vite preview`; it never builds).
//   pnpm gfx:capture -- [--label baseline] [--out dir] [--stages classic-s2,core-s1|all|classic|core]
//     [--checkpoints start,mid,late,boss] [--viewport 1920x1080] [--port 4195] [--seed 7]
//     --checkpoints seg2,seg4@300,mech,setpieces   Core: segment index/tick, S8/S9 mechanic, or ground set-pieces
//     --checkpoints arena   Classic 2–10: scroll through approach, arrival, 5s, 20s and defeat in one run
//     [--filmstrip N --step TICKS --filmstrip-at mid]   N consecutive frames TICKS sim ticks apart (deterministic clock)
//     [--fast-forward]   old 10x scroll fast-forward instead of the scroll teleport (piles enemies up)
//     [--allow-stale]    use an existing build even if src/ or assets/ has newer files
//     [--query crt=off]  optional URL query string passed to the page (e.g. crt=off, graphics=high)
//     [--terrain-only]   also capture a same-tick terrain-only canvas for each checkpoint and filmstrip frame
//     [--hold-fire]      pilot does not shoot (judge unit art without hit-flash and kills)
//     [--no-iframes]     clear pilot iFrames before screenshots so planes render without invuln-blink dim
//     [--weapon wpn_flamer]  P1 plane (= weapon, v0.7 weapon-bound planes). Default wpn_flamer (MK-I Fire Shark,
//                        whose v0.8 art loads via `v7-planes-props` pack `replaces` and `src/render/sprites/v8PlaneRigs.ts`).
//     [--level 4 (1..6)] [--p2-weapon wpn_flame] [--upgrade-mask 0x1c0]  x2: start level, co-op P2 plane, Overhaul bits forced on
//                        every pilot (debug-bridge world write: `players[i].upgradeMask`; card bits from content/weaponUpgrades).
// Output: <out>/<stage>-<checkpoint>-{canvas,page}.png, <out>/manifest.json (default out: agents/graphics-review/captures/<label>/).
import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isMain } from './cli.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const CANVAS = '[data-testid="playfield-mount"] canvas';
const CLASSIC = Array.from({ length: 10 }, (_, i) => `classic-s${i + 1}`);
const CORE = [
  'sec_1_emerald_foothills',
  'sec_2_azure_armada',
  'sec_3_foundry_rail',
  'sec_4_scorched_dune',
  'sec_5_frostbound_perimeter',
  'sec_6_sky_citadel',
  'sec_7_volcanic_caldera',
  'sec_8_tempest_trench',
  'sec_9_iron_bastion',
  'sec_10_apex_overlord',
];
const CORE_SHORT = CORE.map((_, i) => `core-s${i + 1}`);
const RUNUP_TICKS = 120; // natural play after a scroll teleport so waves are in flight, not freshly spawned
const BANNER_CLEAR_TICKS = 140; // let the 135-tick sector banner clear before a long scroll jump
const DEFAULT_CORE_SETPIECES = Object.freeze(['seg2@300', 'seg4@300', 'seg6@300']);
const CORE_SETPIECE_OVERRIDES = Object.freeze({
  // Core S2 puts its fixed set-pieces on segments 1, 3, 5 (segments 2, 4, 6 are elastic ocean transits).
  'core-s2': Object.freeze(['seg1@300', 'seg3@300', 'seg5@300']),
  // Core S10 puts Act 3's Inner Reactor Trench on seg5; seg6 is a 210-tick cloud breather (< 300 ticks).
  'core-s10': Object.freeze(['seg2@300', 'seg4@300', 'seg5@300']),
});
const CORE_FIXED_MID_LATE = Object.freeze({
  'core-s2': new Set([3, 5]),
  'core-s10': new Set([5]),
});
const VALID_WEAPONS = new Set(['wpn_flamer', 'wpn_spread', 'wpn_beam', 'wpn_seeker', 'wpn_flame', 'wpn_chakram']);
const BOOL_FLAGS = new Set(['fast-forward', 'hold-fire', 'allow-stale', 'terrain-only', 'no-iframes']);
const VALUE_FLAGS = new Set([
  'label', 'out', 'port', 'viewport', 'seed', 'stages', 'checkpoints', 'step', 'filmstrip',
  'filmstrip-at', 'query', 'weapon', 'p2-weapon', 'level', 'upgrade-mask', 'wait',
]);

/**
 * Deactivate active transient entities before jumping the scroll cursor so opening-wave enemies,
 * projectiles, pickups and temporary hazards never ghost onto destination terrain.
 * Boss parts (`bossPartId !== null`), permanent wall hazards (`solid_wall`, `trench_wall`), and
 * player state are preserved. Self-contained so Playwright can run it directly via `page.evaluate`.
 */
export function purgeTransientEntitiesForTeleport(world) {
  const target = world === undefined
    ? (typeof window !== 'undefined' ? window.__FIRE_SHARKER__?.getWorldState?.() : null)
    : world;
  const counts = { enemies: 0, enemyBullets: 0, playerShots: 0, pickups: 0, hazards: 0 };
  if (!target?.pools) return counts;
  const { enemies, enemyBullets, playerShots, pickups, hazards } = target.pools;
  if (Array.isArray(enemies)) {
    for (const e of enemies) {
      if (e.active && e.bossPartId === null) {
        e.active = false;
        counts.enemies += 1;
      }
    }
  }
  if (Array.isArray(enemyBullets)) {
    for (const b of enemyBullets) {
      if (b.active) {
        b.active = false;
        counts.enemyBullets += 1;
      }
    }
  }
  if (Array.isArray(playerShots)) {
    for (const s of playerShots) {
      if (s.active) {
        s.active = false;
        counts.playerShots += 1;
      }
    }
  }
  if (Array.isArray(pickups)) {
    for (const p of pickups) {
      if (p.active) {
        p.active = false;
        counts.pickups += 1;
      }
    }
  }
  if (Array.isArray(hazards)) {
    for (const h of hazards) {
      if (!h.active) continue;
      if (h.kind === 'solid_wall' || h.kind === 'trench_wall') continue;
      h.active = false;
      counts.hazards += 1;
    }
  }
  if (Array.isArray(target.timeline?.formations)) {
    for (const slot of target.timeline.formations) {
      slot.id = 0;
      slot.spawned = 0;
      slot.remaining = 0;
      slot.killedByPlayer = 0;
      slot.totalExpected = 0;
    }
  }
  return counts;
}

/** Expand checkpoint list for a stage (expanding `setpieces` for Core stages and skipping it on Classic). */
export function expandCheckpoints(short, checkpoints) {
  if (!CLASSIC.includes(short) && !CORE_SHORT.includes(short)) throw new Error(`unknown stage: ${short}`);
  const raw = typeof checkpoints === 'string' ? checkpoints.split(',') : [...checkpoints];
  const out = [];
  for (const token of raw) {
    const cp = token.trim();
    if (!cp) continue;
    if (cp === 'setpieces') {
      if (!CORE_SHORT.includes(short)) continue;
      for (const sp of CORE_SETPIECE_OVERRIDES[short] ?? DEFAULT_CORE_SETPIECES) {
        if (!out.includes(sp)) out.push(sp);
      }
      continue;
    }
    if (!out.includes(cp)) out.push(cp);
  }
  return out;
}

/** Checkpoint -> launch recipe. Classic stages are one long scroll_map (segment 0, then boss = segment 1); Core stages are 8 segments (boss = 7). */
export function recipe(short, cp) {
  if (!CLASSIC.includes(short) && !CORE_SHORT.includes(short)) throw new Error(`unknown stage: ${short}`);
  if (cp === 'arena') {
    if (!CLASSIC.includes(short) || short === 'classic-s1') return null;
    // Classic visual maps include one extra tile row at j = -1 (tilegen/stage/assemble.mjs).
    const { rows, tileSize } = JSON.parse(readFileSync(join(ROOT, 'assets/maps', sectorOf(short) + '.json'), 'utf8'));
    return { seg: 0, endPx: (rows - 1) * tileSize };
  }
  if (cp === 'setpieces') {
    if (!CORE_SHORT.includes(short)) return null;
    const checkpoints = CORE_SETPIECE_OVERRIDES[short] ?? DEFAULT_CORE_SETPIECES;
    return {
      checkpoints: [...checkpoints],
      recipes: checkpoints.map((name) => ({ cp: name, ...recipe(short, name) })),
    };
  }
  if (cp === 'mech') {
    // Live lightning in the Storm Wall, or the blast-door pair after its entrance at tick 388.
    if (short === 'core-s8') return { seg: 2, segmentTick: 295 };
    if (short === 'core-s9') return { seg: 2, segmentTick: 510 };
    return null;
  }
  const segment = /^seg([0-7])(?:@(\d+))?$/.exec(cp);
  if (segment) {
    if (!CORE_SHORT.includes(short)) return null;
    const segmentTick = Number(segment[2] ?? 150);
    if (!Number.isSafeInteger(segmentTick) || segmentTick < 1) throw new Error(`invalid segment tick: ${cp}`);
    return { seg: Number(segment[1]), segmentTick };
  }
  const customScroll = short.startsWith('classic') && /^at\d+(\.\d+)?$/.test(cp);
  if (!customScroll && !['start', 'mid', 'late', 'boss'].includes(cp)) throw new Error(`unknown checkpoint: ${cp}`);
  if (short.startsWith('classic')) {
    if (cp === 'boss') return short === 'classic-s1' ? null : { seg: 1, scrollPx: 0, wait: 360 };
    if (customScroll) return { seg: 0, scrollPx: Number(cp.slice(2)), wait: RUNUP_TICKS }; // e.g. at1750: custom scroll px
    return { seg: 0, scrollPx: { start: 0, mid: 1600, late: 3200 }[cp], wait: cp === 'start' ? 150 : RUNUP_TICKS };
  }
  // Core stages: give mid (seg 3) and late (seg 5) distinct natural world-scroll offsets (1500 px and 3900 px)
  // before entering the segment so world-anchored looping fillers (e.g. Core 1 valley_loop, Core 2 ocean_loop)
  // land on different phases AND segment-anchored set-piece overlays (Core 2 seg3_drydock / seg5_fortress) scroll
  // cleanly into view instead of both checkpoints capturing identical worldY [240..600].
  if (cp === 'mid') {
    const segmentKind = CORE_FIXED_MID_LATE[short]?.has(3) ? 'fixed_set_piece' : 'elastic_transit';
    return { seg: 3, segmentKind, scrollPx: 0, corePreScrollPx: 1500, wait: 400 };
  }
  if (cp === 'late') {
    const segmentKind = CORE_FIXED_MID_LATE[short]?.has(5) ? 'fixed_set_piece' : 'elastic_transit';
    return { seg: 5, segmentKind, scrollPx: 0, corePreScrollPx: 3900, wait: 400 };
  }
  return { seg: { start: 0, boss: 7 }[cp], scrollPx: 0, corePreScrollPx: 0, wait: cp === 'boss' ? 360 : 150 };
}
const sectorOf = (short) => (short.startsWith('classic') ? short.replace('-', '_') : CORE[Number(short.slice(6)) - 1]);

/** `PLAYWRIGHT_PORT` is the port a parallel agent was given, so it stands in for a missing `--port`. */
export function parseArgs(argv, env = process.env) {
  const o = { label: 'baseline', port: env.PLAYWRIGHT_PORT || 4195, viewport: '1920x1080', seed: 7, stages: 'all', checkpoints: 'start,mid,late,boss', step: 6, 'filmstrip-at': 'mid', query: '', weapon: 'wpn_flamer', level: 4, 'upgrade-mask': 0 };
  for (let i = 0; i < argv.length; i++) {
    if (!argv[i].startsWith('--')) throw new Error(`unexpected argument: ${argv[i]}`);
    const k = argv[i].slice(2);
    if (BOOL_FLAGS.has(k)) {
      o[k] = true;
      continue;
    }
    if (!VALUE_FLAGS.has(k)) throw new Error(`unknown flag: --${k}`);
    const val = argv[++i];
    if (val === undefined || val.startsWith('--')) throw new Error(`missing value for --${k}`);
    o[k] = val;
  }
  o.port = Number(o.port); o.seed = Number(o.seed); o.step = Number(o.step); o.filmstrip = Number(o.filmstrip ?? 0);
  o.level = Number(o.level); o.upgradeMask = Number(o['upgrade-mask']);
  if (!Number.isInteger(o.port) || o.port < 1 || o.port > 65535) throw new Error('--port (or PLAYWRIGHT_PORT) must be an integer in 1..65535');
  if (!Number.isSafeInteger(o.seed)) throw new Error('--seed must be an integer');
  if (!Number.isInteger(o.level) || o.level < 1 || o.level > 6) throw new Error('--level must be an integer in 1..6');
  if (!Number.isInteger(o.upgradeMask) || o.upgradeMask < 0) throw new Error('--upgrade-mask must be a non-negative integer');
  if (!VALID_WEAPONS.has(o.weapon)) throw new Error(`unknown --weapon: ${o.weapon}`);
  if (o['p2-weapon'] !== undefined && !VALID_WEAPONS.has(o['p2-weapon'])) throw new Error(`unknown --p2-weapon: ${o['p2-weapon']}`);
  o.stageList = o.stages === 'all' ? [...CLASSIC, ...CORE_SHORT] : o.stages === 'classic' ? CLASSIC : o.stages === 'core' ? CORE_SHORT : o.stages.split(',').map((s) => s.trim()).filter(Boolean);
  const unknownStages = o.stageList.filter((s) => !CLASSIC.includes(s) && !CORE_SHORT.includes(s));
  if (unknownStages.length || !o.stageList.length) throw new Error(`unknown --stages: ${unknownStages.join(', ') || '(empty)'} (classic-s1..s10, core-s1..s10, all, classic or core)`);
  const rawCheckpoints = o.checkpoints.split(',').map((cp) => cp.trim()).filter(Boolean);
  const expandedCheckpoints = new Set(o.stageList.flatMap((short) => expandCheckpoints(short, rawCheckpoints)));
  if (!Number.isInteger(o.filmstrip) || o.filmstrip < 0) throw new Error('--filmstrip must be a non-negative integer');
  if (!Number.isInteger(o.step) || o.step < 1) throw new Error('--step must be a positive integer');
  if (o.wait !== undefined) {
    const w = String(o.wait).trim() === '' ? NaN : Number(o.wait);
    if (!Number.isInteger(w) || w < 0) throw new Error('--wait must be a non-negative integer');
    o.wait = w;
  }
  if (o.filmstrip > 0 && !rawCheckpoints.includes(o['filmstrip-at']) && !expandedCheckpoints.has(o['filmstrip-at'])) {
    throw new Error(`--filmstrip-at ${o['filmstrip-at']} is not in --checkpoints ${o.checkpoints}`);
  }
  if (rawCheckpoints.includes('arena') && (o['fast-forward'] || o.wait !== undefined)) {
    throw new Error('arena uses fixed checkpoints at normal scroll speed; omit --fast-forward and --wait');
  }
  if (o['filmstrip-at'] === 'arena' && o.filmstrip * o.step > 360) {
    throw new Error('arena approach filmstrip must fit in 360 ticks');
  }
  if (o.port === 4173) throw new Error('port 4173 is reserved for the dev/test server; pick another (default 4195)');
  o.out = resolve(ROOT, o.out ?? `agents/graphics-review/captures/${o.label}`);
  const vpMatch = /^(\d+)x(\d+)$/.exec(String(o.viewport));
  if (!vpMatch) throw new Error(`invalid --viewport: ${o.viewport} (expected WxH)`);
  o.vw = Number(vpMatch[1]); o.vh = Number(vpMatch[2]);
  if (o.vw <= 0 || o.vh <= 0) throw new Error(`invalid --viewport: ${o.viewport}`);
  return o;
}

function checkBuild(allowStale) {
  const build = statSync(join(ROOT, 'dist/index.html'), { throwIfNoEntry: false });
  if (!build?.isFile()) throw new Error('dist/ missing: run `pnpm build` first');
  if (allowStale) return;
  const inputs = ['index.html', 'vite.config.ts'].map((name) => join(ROOT, name));
  for (const dir of ['src', 'assets', 'public']) {
    for (const file of readdirSync(join(ROOT, dir), { recursive: true, withFileTypes: true })) {
      if (file.isFile()) inputs.push(join(file.parentPath, file.name));
    }
  }
  for (const path of inputs) {
    if (statSync(path).mtimeMs > build.mtimeMs) throw new Error(`dist/ older than ${relative(ROOT, path)}: run \`pnpm build\` first`);
  }
}

/**
 * Move the scroll cursor forward by `px` instead of simulating it: enemy waves keyed to the skipped
 * distance never spawn (no pile-up), and opening-wave transient entities are purged so they never
 * ghost onto destination terrain. Strictly a no-op when `px <= 0`.
 */
export async function teleportScroll(page, px) {
  if (!(px > 0)) return false;
  await page.evaluate(purgeTransientEntitiesForTeleport);
  await page.evaluate((px) => {
    const t = window.__FIRE_SHARKER__.getWorldState().timeline;
    t.segmentScrollPxFx += px * 256;
    t.totalScrollPxFx += px * 256;
  }, px);
  return true;
}

/**
 * Advance a Classic scroll_map stage to `scrollPx`.
 * - Long offsets (`jumpPx = scrollPx - RUNUP_TICKS - 140 > 0`): wait 140 ticks for the sector
 *   banner to clear, teleport `jumpPx` (purging opening-wave transients), then run `wait` ticks.
 * - Short offsets (`jumpPx <= 0`, e.g. `at260`): advance naturally via `tickTo` to reach `scrollPx`
 *   without purging or rewinding opening-wave units.
 * Returns whether a teleport jump occurred.
 */
export async function advanceClassicScroll(page, scrollPx, { tickTo, teleport = (px) => teleportScroll(page, px), wait = RUNUP_TICKS, explicitWait = false }) {
  const worldTick = () => page.evaluate(() => window.__FIRE_SHARKER__.getWorldState()?.tick ?? 0);
  const jumpPx = scrollPx - RUNUP_TICKS - BANNER_CLEAR_TICKS;
  if (jumpPx > 0) {
    await tickTo((await worldTick()) + BANNER_CLEAR_TICKS);
    await teleport(jumpPx);
    await tickTo((await worldTick()) + wait);
    return true;
  }
  for (;;) {
    const s = await page.evaluate(() => {
      const w = window.__FIRE_SHARKER__.getWorldState();
      if (!w) return null;
      return {
        tick: w.tick,
        scrollPx: w.timeline.segmentScrollPxFx / 256,
        hitStopTicks: w.hitStopTicks,
        isBoss: w.timeline.isBossSegment,
      };
    });
    if (!s || s.isBoss || s.scrollPx >= scrollPx) break;
    const step = Math.max(1, Math.ceil(scrollPx - s.scrollPx)) + s.hitStopTicks;
    await tickTo(s.tick + step);
    const next = await page.evaluate(() => {
      const w = window.__FIRE_SHARKER__.getWorldState();
      return w ? w.timeline.segmentScrollPxFx / 256 : scrollPx;
    });
    if (next <= s.scrollPx) throw new Error(`scroll stalled at ${s.scrollPx}px targeting ${scrollPx}px`);
  }
  if (explicitWait && wait > 0) {
    await tickTo((await worldTick()) + wait);
  }
  return false;
}

/** World ticks the segment clock may stand still (hit-stop, takeoff, a refit draft) before the run counts as stuck. */
const SEGMENT_STALL_TICKS = 1200;

/**
 * Run until segment `seg` is exactly at `target`, and return that state. Hit-stop and takeoff can pause the segment
 * clock. Never save a later segment under the requested name.
 */
export async function reachSegmentTick(page, seg, target, tickTo) {
  let progress = null;
  for (;;) {
    const state = await page.evaluate(() => {
      const { tick, timeline: t } = window.__FIRE_SHARKER__.getWorldState();
      return { tick, seg: t.segmentIndex, segmentTick: t.segmentTick };
    });
    if (state.seg !== seg || state.segmentTick > target) {
      throw new Error(`missed seg${seg}@${target} at seg${state.seg}@${state.segmentTick}`);
    }
    if (state.segmentTick === target) return state;
    if (progress?.segmentTick !== state.segmentTick) progress = state;
    else if (state.tick - progress.tick >= SEGMENT_STALL_TICKS) {
      throw new Error(`seg${seg} stalled at segment tick ${state.segmentTick} for ${state.tick - progress.tick} ticks (target ${target})`);
    }
    await tickTo(state.tick + Math.min(300, target - state.segmentTick));
  }
}

/** Drive the actual scroll_map -> boss transition. Hit-stop advances the world tick but freezes scroll. */
export async function captureArena(page, endPx, tickTo, shot) {
  const state = () => page.evaluate(() => {
    const { tick, timeline: t, boss, hitStopTicks } = window.__FIRE_SHARKER__.getWorldState();
    return {
      tick, stageScrollPx: (t.totalScrollPxFx - t.sectorStartScrollPxFx) / 256, segmentTick: t.segmentTick,
      kind: t.segmentKind, bossActive: boss.active, defeated: boss.defeated, timedOut: boss.timedOut,
      grace: t.sectorClearGraceTicks, hitStopTicks,
    };
  });
  await tickTo((await state()).tick + 140); // let the sector banner expire
  await page.evaluate(purgeTransientEntitiesForTeleport);
  await page.evaluate((px) => {
    const t = window.__FIRE_SHARKER__.getWorldState().timeline;
    t.segmentScrollPxFx = px * 256;
    t.totalScrollPxFx = t.sectorStartScrollPxFx + t.segmentScrollPxFx;
  }, endPx - 360 - RUNUP_TICKS);

  for (const [label, offset] of [['approach', -360], ['arrival', 1], ['5s', 300], ['20s', 1200]]) {
    const target = endPx + offset;
    let s = await state();
    // One pixel per active tick. Close any gap from combat freezes without skipping the requested frame.
    while (s.stageScrollPx < target && !s.defeated && !s.timedOut) {
      await tickTo(s.tick + target - s.stageScrollPx + s.hitStopTicks);
      const next = await state();
      if (next.stageScrollPx <= s.stageScrollPx) throw new Error(`arena scroll stalled at ${s.stageScrollPx}`);
      s = next;
    }
    const onTarget = offset < 0 ? s.kind === 'scroll_map' && !s.bossActive
      : s.kind === 'boss' && s.bossActive && s.segmentTick === offset;
    if (s.stageScrollPx !== target || !onTarget) {
      throw new Error(`missed arena ${label} at ${target}px: ${JSON.stringify(s)}`);
    }
    await shot(label, s);
  }

  // As in the E2E boss fixtures, zero every live core and let the sim handle defeat and hit-stop.
  await page.evaluate(() => {
    const { boss, pools } = window.__FIRE_SHARKER__.getWorldState();
    const cores = new Set([boss.coreUid, ...boss.coreUids]);
    for (const slot of pools.enemies) {
      if (slot.active && slot.bossPartId !== null && cores.has(slot.uid)) slot.hpSub = 0;
    }
  });
  const live = await state();
  await tickTo(live.tick + live.hitStopTicks + 1);
  const kill = await state();
  if (!kill.defeated || kill.timedOut || !kill.grace) throw new Error('arena defeat did not settle');
  await tickTo(kill.tick + kill.hitStopTicks + 68); // reactor rings at wreck age 68
  const wreck = await state();
  const wreckAgeTicks = kill.grace - wreck.grace;
  if (!wreck.defeated || wreckAgeTicks !== 68) throw new Error(`missed arena wreck: ${JSON.stringify(wreck)}`);
  await shot('wreck', { ...wreck, wreckAgeTicks });
}

if (isMain(import.meta.url)) {
  await main(parseArgs(process.argv.slice(2).filter((a) => a !== '--')));
}

async function main(o) {
  checkBuild(o['allow-stale']);
  const { chromium } = await import('@playwright/test');
  const { preview } = await import('vite');
  mkdirSync(o.out, { recursive: true });
  const server = await preview({ root: ROOT, preview: { host: '127.0.0.1', port: o.port, strictPort: true } });
  const manifest = {
    label: o.label, viewport: o.viewport, seed: o.seed, weapon: o.weapon,
    p2Weapon: o['p2-weapon'] ?? null, level: o.level, upgradeMask: o.upgradeMask,
    noIframes: Boolean(o['no-iframes']), query: o.query,
    mode: o['fast-forward'] ? 'fast-forward' : 'teleport', holdFire: Boolean(o['hold-fire']),
    terrainOnlyCompanions: Boolean(o['terrain-only']), frames: [], failures: [],
  };
  let interrupted = false;
  function fail(message) {
    if (interrupted) return; // only fallout from the browser closing under a running checkpoint
    manifest.failures.push(message);
    console.error('FAIL', message);
    process.exitCode = 1;
  }
  const writeManifest = () => writeFileSync(join(o.out, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
  let browser;
  let closing;
  /** Browser first: the preview server cannot finish closing while the page still holds connections to it. */
  const close = () => (closing ??= (async () => {
    try {
      await browser?.close();
    } finally {
      await server.close();
    }
  })());
  const interrupt = (signal) => {
    fail(`interrupted by ${signal}`);
    interrupted = true;
    process.exitCode = signal === 'SIGINT' ? 130 : 143;
    writeManifest();
    void close().catch(() => {}).then(() => process.exit());
  };
  process.once('SIGINT', interrupt);
  process.once('SIGTERM', interrupt);
  try {
    browser = await chromium.launch({ handleSIGINT: false, handleSIGTERM: false, args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
    await capture(browser, o, manifest, fail);
  } catch (e) {
    fail(e.message);
  }
  try {
    writeManifest();
  } finally {
    await close();
    process.off('SIGINT', interrupt);
    process.off('SIGTERM', interrupt);
  }
}

async function capture(browser, o, manifest, fail) {
  const expectedFiles = [];
  // The page clock is frozen (Playwright fake timers) and advanced by hand, so every run of a (stage, checkpoint, seed) lands on
  // the same sim tick and the same frame regardless of machine speed. The loop is driven at 16 ms/frame, ~0.96 sim ticks/frame.
  const page = await browser.newPage({ viewport: { width: o.vw, height: o.vh } });
  await page.addInitScript(() => Object.defineProperty(navigator, 'getGamepads', { value: () => [], configurable: true }));
  page.on('pageerror', (e) => fail(`pageerror: ${e.message}`));
  await page.clock.install({ time: 0 });
  // Freeze before navigation so a slow startup cannot overrun the pause target.
  await page.clock.pauseAt(new Date(10000));
  const qs = o.query ? (o.query.startsWith('?') ? o.query : `?${o.query}`) : '';
  await page.goto(`http://127.0.0.1:${o.port}/${qs}`);
  /** Advance the frozen clock one frame at a time until `pred(arg)` holds in the page. */
  async function until(pred, arg, maxFrames = 3000) {
    for (let i = 0; i < maxFrames; i++) { if (await page.evaluate(pred, arg)) return; await page.clock.runFor(16); }
    throw new Error(`frozen clock: condition not met within ${maxFrames} frames`);
  }
  /** Keep the pilot alive and answer any Refit Bay draft (the `RefitOffer` phase pauses the sim until every pilot picks). */
  const assist = (clearIframes = false) => page.evaluate((a) => {
    const dbg = window.__FIRE_SHARKER__;
    const w = dbg.getWorldState();
    if (w) w.players[0].iFrames = a.clearIframes ? 0 : 100000;
    if (w && a.p2 && w.players[1]) {
      w.players[1].iFrames = a.clearIframes ? 0 : 100000;
      w.players[1].autofireEnabled = !a.holdFire;
    }
    if (w && a.mask) for (const p of w.players) if (p) p.upgradeMask = a.mask;
    if (w && a.holdFire) w.players[0].autofireEnabled = false;
    if (w && w.phase === 'RefitOffer' && w.refitOffer?.active) {
      dbg.dispatchDraftAction(0, 'pick_0');
      if (a.p2 && w.players[1]?.active) dbg.dispatchDraftAction(1, 'pick_0');
    }
    return w?.tick ?? 0;
  }, {
    holdFire: Boolean(o['hold-fire']),
    p2: Boolean(o['p2-weapon']),
    mask: o.upgradeMask,
    clearIframes: Boolean(o['no-iframes']) && clearIframes,
  });
  /** Advance to sim tick `target`, in coarse chunks first and single frames at the end. */
  async function tickTo(target) {
    for (let guard = 0; guard < 4000; guard++) {
      const currentTick = await assist(false);
      const left = target - currentTick;
      if (left <= 0) {
        if (o['no-iframes']) await assist(true);
        return;
      }
      if (o['no-iframes'] && left === 1) await assist(true);
      await page.clock.runFor(left > 40 ? 16 * 30 : 16);
    }
    throw new Error(`tick ${target} not reached`);
  }
  const worldTick = () => page.evaluate(() => window.__FIRE_SHARKER__.getWorldState()?.tick ?? 0);
  await until(() => Boolean(window.__FIRE_SHARKER__));
  async function launch(sectorId, segmentIndex, minTick = 6) {
    await page.evaluate((opts) => window.__FIRE_SHARKER__.startDirectCombat(opts), {
      sectorId, segmentIndex, seed: o.seed,
      maxSectorIndex: (sectorId.startsWith('classic') ? CLASSIC : CORE).length - 1,
      mode: o['p2-weapon'] ? 'coop' : 'solo',
      weapon: o.weapon, p2Weapon: o['p2-weapon'] ?? null, startWeaponLevel: o.level,
    });
    await until(({ id, minTick }) => {
      const s = window.__FIRE_SHARKER__.getSnapshot();
      return s && s.screen === 'combat' && s.sectorId === id && s.tick >= minTick && Boolean(document.querySelector('[data-testid="playfield-mount"] canvas'));
    }, { id: sectorId, minTick });
  }
  /** Move the scroll cursor forward by `px` instead of simulating it (no-op when `px <= 0`). */
  const teleport = (px) => teleportScroll(page, px);
  async function fastForward(px) { // legacy path: 10x scroll speed, every wave spawns at once
    const t0 = await page.evaluate(() => window.__FIRE_SHARKER__.getWorldState().timeline.segmentScrollPxFx);
    await until(({ t0, px }) => { const w = window.__FIRE_SHARKER__.getWorldState(); if (!w) return true; w.timeline.scrollSpeedFx = 2560;
      return w.timeline.segmentScrollPxFx - t0 >= px * 256 || w.timeline.isBossSegment; }, { t0, px }, 20000);
    await page.evaluate(() => { const w = window.__FIRE_SHARKER__.getWorldState(); if (w) w.timeline.scrollSpeedFx = 256; });
  }
  const info = () => page.evaluate(() => { const w = window.__FIRE_SHARKER__.getWorldState(); return w ? { tick: w.tick, sector: w.timeline.sectorId, seg: w.timeline.segmentIndex, kind: w.timeline.segmentKind, scrollPx: Math.round(w.timeline.segmentScrollPxFx / 256) } : null; });
  const terrainFile = (file) => file.replace(/-canvas\.png$/, '-terrain.png');
  async function captureCanvas(file) {
    const canvas = page.locator(CANVAS);
    const tick = o['terrain-only'] ? await worldTick() : null;
    await canvas.screenshot({ path: join(o.out, file) });
    if (tick === null) return;
    const toggle = (enabled) => page.evaluate((enabled) => {
      const dbg = window.__FIRE_SHARKER__;
      if (!dbg.setTerrainOnlyForCapture) throw new Error('--terrain-only requires setTerrainOnlyForCapture in the build');
      dbg.setTerrainOnlyForCapture(enabled);
    }, enabled);
    try {
      await toggle(true);
      // Locator screenshots include overlaid DOM (the boss bar is a sibling of
      // the canvas). Only the terrain companion should exclude these elements.
      await canvas.screenshot({
        path: join(o.out, terrainFile(file)),
        style: '.fs-boss-strip, .fs-overlay-slot { visibility: hidden !important; }',
      });
    } finally {
      await toggle(false);
    }
    if (await worldTick() !== tick) throw new Error(`tick changed during terrain capture for ${file}`);
  }
  async function shot(name, filmstripAt, targetFrame, short) {
    const filmstrip = [];
    const matchesFilmstrip = filmstripAt === o['filmstrip-at'] || (
      o['filmstrip-at'] === 'setpieces' &&
      short !== undefined &&
      CORE_SHORT.includes(short) &&
      (CORE_SETPIECE_OVERRIDES[short] ?? DEFAULT_CORE_SETPIECES).includes(filmstripAt)
    );
    if (matchesFilmstrip) {
      for (let f = 0; f < o.filmstrip; f++) filmstrip.push(`${name}-film-${String(f).padStart(2, '0')}-canvas.png`);
    }
    expectedFiles.push(`${name}-canvas.png`, `${name}-page.png`, ...filmstrip);
    if (o['terrain-only']) expectedFiles.push(terrainFile(`${name}-canvas.png`), ...filmstrip.map(terrainFile));
    await captureCanvas(`${name}-canvas.png`);
    await page.screenshot({ path: join(o.out, `${name}-page.png`) });
    const current = await info();
    if (targetFrame && current?.tick !== targetFrame.tick) throw new Error(`tick changed during ${name}`);
    const i = { ...targetFrame, ...current };
    // `files` lists what was really written, so a check can tell these PNGs from leftovers of an earlier run.
    const written = (file) => (o['terrain-only'] ? [file, terrainFile(file)] : [file]);
    const entry = { name, ...i, files: [`${name}-page.png`, ...written(`${name}-canvas.png`)] };
    if (filmstrip.length) entry.filmstrip = [];
    manifest.frames.push(entry);
    console.log(name, JSON.stringify(i));
    if (filmstrip.length) {
      for (const file of filmstrip) {
        await tickTo((await worldTick()) + o.step);
        await captureCanvas(file);
        entry.filmstrip.push({ file, tick: await worldTick() });
        entry.files.push(...written(file));
      }
      console.log(`${name}: ${o.filmstrip} filmstrip frames, ${o.step} ticks apart`, JSON.stringify(await info()));
    }
  }

  for (const short of o.stageList) {
    for (const cp of expandCheckpoints(short, o.checkpoints)) {
      try {
        const r = recipe(short, cp);
        if (!r) continue;
        if (cp === 'arena') {
          // Freeze CSS independently of the game clock. Keep the translucent HUD on a stable
          // compositor layer across both screenshots and the terrain-only redraw.
          const style = await page.addStyleTag({ content: `
            *, *::before, *::after { animation: none !important; transition: none !important; }
            .fs-boss-strip { will-change: transform; }
          ` });
          try {
            await launch(sectorOf(short), r.seg);
            await captureArena(page, r.endPx, tickTo, (label, details) =>
              shot(`${short}-boss-${label}`, label === 'approach' ? cp : null, details, short));
          } finally {
            // Must not replace the error that got us here, for example when the page is gone.
            await style.evaluate((node) => node.remove()).catch((e) => fail(`${short} ${cp}: arena style not removed: ${e.message}`));
          }
          continue;
        }
        if (r.segmentTick !== undefined) {
          await launch(sectorOf(short), r.seg, 0);
          const frame = await reachSegmentTick(page, r.seg, r.segmentTick, tickTo);
          await shot(`${short}-${cp}`, cp, frame, short);
          continue;
        }
        if (r.corePreScrollPx) {
          // Launch seg 0, advance totalScrollPxFx to the natural arrival distance, step 2 frames so the terrain field
          // records seg 0 at that worldY, then switch to r.seg so transitionWorldY = corePreScrollPx + 360.
          await launch(sectorOf(short), 0);
          await teleport(r.corePreScrollPx);
          await tickTo((await worldTick()) + 2);
          await page.evaluate(purgeTransientEntitiesForTeleport);
          await page.evaluate(({ segIdx, segKind }) => {
            const w = window.__FIRE_SHARKER__.getWorldState();
            if (!w) return;
            const t = w.timeline;
            t.segmentIndex = segIdx;
            t.segmentKind = segKind;
            t.isBossSegment = segKind === 'boss';
            t.segmentTick = 0;
            t.segmentScrollPxFx = 0;
            t.scrollSpeedFx = 256;
            t.spawnCursor = 0;
            t.scrollSpawnCursor = 0;
            t.elasticVariantIndex = 0;
            t.elasticSubWaveIndex = 0;
            t.elasticSubWaveCleared = false;
            t.elasticWaitingForSeam = false;
            t.elasticSeamTargetFx = 0;
            t.takeoffTicksRemaining = 0;
            t.takeoffTotalTicks = 0;
          }, { segIdx: r.seg, segKind: r.segmentKind });
        } else {
          await launch(sectorOf(short), r.seg);
        }
        if (r.scrollPx) {
          if (o['fast-forward']) {
            await fastForward(r.scrollPx);
            await tickTo((await worldTick()) + (o.wait ?? r.wait));
          } else {
            await advanceClassicScroll(page, r.scrollPx, {
              tickTo,
              teleport,
              wait: o.wait ?? r.wait,
              explicitWait: o.wait !== undefined,
            });
          }
        } else {
          await tickTo((await worldTick()) + (o.wait ?? r.wait)); // --wait <ticks> overrides the recipe
        }
        if (o['no-iframes']) await assist(true);
        await page.clock.runFor(16); // let the last render land
        await shot(`${short}-${cp}`, cp, undefined, short);
      } catch (e) { fail(`${short} ${cp}: ${e.message}`); }
    }
  }
  if (!expectedFiles.length && !manifest.failures.length) fail('no applicable capture checkpoints');
  for (const file of expectedFiles) {
    if (!statSync(join(o.out, file), { throwIfNoEntry: false })?.isFile()) fail(`missing ${file}`);
  }
}
