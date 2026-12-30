import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CONTENT_REGISTRY } from '@content/registry';
import { stepWorld } from '@sim/step';
import { createV07WorldInit, createWorldFromV07Init } from '../sim/bots/campaignBots';

const cli = new URL('../../tools/gfx/capture.mjs', import.meta.url).href;
const { advanceClassicScroll, captureArena, expandCheckpoints, parseArgs, purgeTransientEntitiesForTeleport, reachSegmentTick, recipe, teleportScroll } = await import(/* @vite-ignore */ cli);
const { checkBuild } = await import(/* @vite-ignore */ new URL('../../tools/gfx/buildCheck.mjs', import.meta.url).href);

describe('checkBuild', () => {
  it('rejects a missing dist/, and one older than an input unless stale builds are allowed', () => {
    const root = mkdtempSync(join(tmpdir(), 'fs-build-check-'));
    const touch = (file: string, seconds: number) => { writeFileSync(join(root, file), ''); utimesSync(join(root, file), seconds, seconds); };
    try {
      for (const dir of ['src', 'assets', 'public', 'dist']) mkdirSync(join(root, dir));
      for (const file of ['index.html', 'vite.config.ts', 'src/main.ts']) touch(file, 1000);
      expect(() => checkBuild(root, true)).toThrow('dist/ missing');
      touch('dist/index.html', 2000);
      expect(() => checkBuild(root)).not.toThrow();
      touch('src/main.ts', 3000);
      expect(() => checkBuild(root)).toThrow('dist/ older than src/main.ts');
      expect(() => checkBuild(root, true)).not.toThrow();
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

describe('purgeTransientEntitiesForTeleport', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('clears non-boss enemies, bullets, player shots, pickups, and non-permanent hazards while preserving boss parts, permanent walls, and player state', () => {
    const world = createWorldFromV07Init(createV07WorldInit({ sectorId: 'classic_s2', seed: 7 }));
    const p1 = world.players[0];
    p1.x = 30_000;
    p1.y = 70_000;
    p1.lives = 4;
    p1.iFrames = 100_000;

    // Seed one boss part (preserved) and two non-boss enemies (purged).
    const bossPart = world.pools.enemies[0]!;
    bossPart.active = true;
    bossPart.bossPartId = 'boss_s1_colossus_core';
    bossPart.hpSub = 50_000;

    const groundTank = world.pools.enemies[32]!;
    groundTank.active = true;
    groundTank.bossPartId = null;
    groundTank.enemyId = 'enemy_light_tank';

    const airFighter = world.pools.enemies[33]!;
    airFighter.active = true;
    airFighter.bossPartId = null;
    airFighter.enemyId = 'enemy_scout_fighter';

    // Seed enemy bullets, player shots, pickups.
    world.pools.enemyBullets[0]!.active = true;
    world.pools.enemyBullets[1]!.active = true;
    world.pools.playerShots[0]!.active = true;
    world.pools.pickups[0]!.active = true;

    // Seed transient hazards (purged) and permanent wall hazards (preserved).
    const napalm = world.pools.hazards[0]!;
    napalm.active = true;
    napalm.kind = 'napalm';

    const mortar = world.pools.hazards[1]!;
    mortar.active = true;
    mortar.kind = 'mortar_zone';

    const solidWall = world.pools.hazards[2]!;
    solidWall.active = true;
    solidWall.kind = 'solid_wall';

    const trenchWall = world.pools.hazards[3]!;
    trenchWall.active = true;
    trenchWall.kind = 'trench_wall';

    // Seed an opening-wave formation slot.
    world.timeline.formations[0]!.id = 4;
    world.timeline.formations[0]!.remaining = 2;

    const cleared = purgeTransientEntitiesForTeleport(world);
    expect(cleared).toEqual({ enemies: 2, enemyBullets: 2, playerShots: 1, pickups: 1, hazards: 2 });

    expect(bossPart.active).toBe(true);
    expect(bossPart.hpSub).toBe(50_000);
    expect(groundTank.active).toBe(false);
    expect(airFighter.active).toBe(false);
    expect(world.pools.enemyBullets.some((b) => b.active)).toBe(false);
    expect(world.pools.playerShots.some((s) => s.active)).toBe(false);
    expect(world.pools.pickups.some((p) => p.active)).toBe(false);
    expect(napalm.active).toBe(false);
    expect(mortar.active).toBe(false);
    expect(solidWall.active).toBe(true);
    expect(trenchWall.active).toBe(true);
    expect(world.timeline.formations[0]).toMatchObject({ id: 0, spawned: 0, remaining: 0, killedByPlayer: 0, totalExpected: 0 });
    expect(p1).toMatchObject({ active: true, x: 30_000, y: 70_000, lives: 4, iFrames: 100_000 });
  });

  it('reads window.__FIRE_SHARKER__.getWorldState() when invoked with no arguments inside page.evaluate', () => {
    const world = createWorldFromV07Init(createV07WorldInit({ sectorId: 'classic_s5', seed: 7 }));
    world.players[0].iFrames = 100_000;
    for (let i = 0; i < 140; i++) stepWorld(world, 0, 0, CONTENT_REGISTRY);
    const openingEnemies = world.pools.enemies.filter((e) => e.active && e.bossPartId === null).length;
    expect(openingEnemies).toBeGreaterThan(0);

    vi.stubGlobal('window', { __FIRE_SHARKER__: { getWorldState: () => world } });
    // Invoke via a serialized copy just as Playwright's page.evaluate does (no outer closures).
    const serialized = new Function(`return (${purgeTransientEntitiesForTeleport.toString()})();`);
    const cleared = serialized();
    expect(cleared.enemies).toBe(openingEnemies);
    expect(world.pools.enemies.filter((e) => e.active && e.bossPartId === null)).toHaveLength(0);
    expect(world.pools.enemyBullets.filter((b) => b.active)).toHaveLength(0);
    expect(world.pools.playerShots.filter((s) => s.active)).toHaveLength(0);
    expect(world.pools.pickups.filter((p) => p.active)).toHaveLength(0);

    // Simulation remains healthy after scroll jump + 120-tick natural run-up.
    world.timeline.segmentScrollPxFx += 1_340 * 256;
    world.timeline.totalScrollPxFx += 1_340 * 256;
    for (let i = 0; i < 120; i++) stepWorld(world, 0, 0, CONTENT_REGISTRY);
    expect(world.phase).toBe('Playing');
  });

  it('handles null or empty worlds cleanly', () => {
    expect(purgeTransientEntitiesForTeleport(null)).toEqual({
      enemies: 0, enemyBullets: 0, playerShots: 0, pickups: 0, hazards: 0,
    });
  });

  it('purges opening-wave enemies during captureArena before the boss approach jump', async () => {
    const world = createWorldFromV07Init(createV07WorldInit({ sectorId: 'classic_s2', seed: 7 }));
    world.players[0].iFrames = 100_000;
    const { endPx } = recipe('classic-s2', 'arena');
    vi.stubGlobal('window', { __FIRE_SHARKER__: { getWorldState: () => world } });
    const page = { evaluate: (fn: (arg?: number) => unknown, arg?: number) => fn(arg) };
    let openingUids = new Set<number>();
    const tickTo = (tick: number) => {
      while (world.tick < tick && world.phase === 'Playing') {
        stepWorld(world, 0, 0, CONTENT_REGISTRY);
        if (world.tick === 140) {
          openingUids = new Set(world.pools.enemies.filter((e) => e.active && e.bossPartId === null).map((e) => e.uid));
        }
      }
    };
    let approachSurvivingOpening = -1;
    await captureArena(page, endPx, tickTo, (label: string) => {
      if (label === 'approach') {
        approachSurvivingOpening = world.pools.enemies.filter((e) => e.active && openingUids.has(e.uid)).length;
      }
    });
    expect(openingUids.size).toBeGreaterThan(0);
    expect(approachSurvivingOpening).toBe(0);
  });

  it('keeps teleportScroll a strict no-op when px <= 0 and preserves opening-wave units on short Classic atN offsets vs long jumps', async () => {
    // 1. teleportScroll(page, px <= 0) is a no-op: neither purges entities nor moves scroll cursor.
    {
      const world = createWorldFromV07Init(createV07WorldInit({ sectorId: 'classic_s4', seed: 7 }));
      world.players[0].iFrames = 100_000;
      for (let i = 0; i < 140; i++) stepWorld(world, 0, 0, CONTENT_REGISTRY);
      vi.stubGlobal('window', { __FIRE_SHARKER__: { getWorldState: () => world } });
      const page = { evaluate: (fn: (arg?: number) => unknown, arg?: number) => fn(arg) };
      const beforeScroll = world.timeline.segmentScrollPxFx;
      const beforeActive = world.pools.enemies.filter((e) => e.active && e.bossPartId === null).length;
      expect(beforeActive).toBeGreaterThan(0);

      expect(await teleportScroll(page, 0)).toBe(false);
      expect(await teleportScroll(page, -40)).toBe(false);
      expect(world.timeline.segmentScrollPxFx).toBe(beforeScroll);
      expect(world.pools.enemies.filter((e) => e.active && e.bossPartId === null).length).toBe(beforeActive);
    }

    // 2. Short Classic offsets (at260 with jumpPx === 0, and at200 with jumpPx < 0) advance naturally
    //    without purging opening-wave units — preserving Classic S4's row-26 AA turret!
    for (const cp of ['at200', 'at260'] as const) {
      const world = createWorldFromV07Init(createV07WorldInit({ sectorId: 'classic_s4', seed: 7 }));
      world.players[0].iFrames = 100_000;
      for (let i = 0; i < 6; i++) stepWorld(world, 0, 0, CONTENT_REGISTRY); // match launch minTick=6
      vi.stubGlobal('window', { __FIRE_SHARKER__: { getWorldState: () => world } });
      const page = { evaluate: (fn: (arg?: number) => unknown, arg?: number) => fn(arg) };
      const tickTo = (tick: number) => {
        while (world.tick < tick && world.phase === 'Playing') stepWorld(world, 0, 0, CONTENT_REGISTRY);
      };
      const teleportSpy = vi.fn((px: number) => teleportScroll(page, px));
      const r = recipe('classic-s4', cp);
      const jumped = await advanceClassicScroll(page, r.scrollPx, { tickTo, teleport: teleportSpy, wait: r.wait });

      expect(jumped, cp).toBe(false);
      expect(teleportSpy, cp).not.toHaveBeenCalled();
      expect(world.timeline.segmentScrollPxFx / 256, cp).toBe(r.scrollPx);
      const liveTurrets = world.pools.enemies.filter((e) => e.active && e.enemyId === 'enemy_aa_turret');
      expect(liveTurrets.length, `${cp} keeps S4 row-26 AA turret alive`).toBeGreaterThan(0);
    }

    // 3. Long Classic offset (at1600, jumpPx = 1340 > 0) purges opening-wave units and jumps cleanly.
    {
      const world = createWorldFromV07Init(createV07WorldInit({ sectorId: 'classic_s4', seed: 7 }));
      world.players[0].iFrames = 100_000;
      for (let i = 0; i < 6; i++) stepWorld(world, 0, 0, CONTENT_REGISTRY);
      vi.stubGlobal('window', { __FIRE_SHARKER__: { getWorldState: () => world } });
      const page = { evaluate: (fn: (arg?: number) => unknown, arg?: number) => fn(arg) };
      let openingUids = new Set<number>();
      const tickTo = (tick: number) => {
        while (world.tick < tick && world.phase === 'Playing') {
          stepWorld(world, 0, 0, CONTENT_REGISTRY);
          if (world.tick === 146) {
            openingUids = new Set(world.pools.enemies.filter((e) => e.active && e.bossPartId === null).map((e) => e.uid));
          }
        }
      };
      const teleportSpy = vi.fn((px: number) => teleportScroll(page, px));
      const r = recipe('classic-s4', 'at1600');
      const jumped = await advanceClassicScroll(page, r.scrollPx, { tickTo, teleport: teleportSpy, wait: r.wait });

      expect(jumped).toBe(true);
      expect(teleportSpy).toHaveBeenCalledTimes(1);
      expect(teleportSpy).toHaveBeenCalledWith(1340);
      expect(openingUids.size).toBeGreaterThan(0);
      expect(world.pools.enemies.filter((e) => e.active && openingUids.has(e.uid))).toHaveLength(0);
      expect(world.timeline.segmentScrollPxFx / 256).toBeGreaterThanOrEqual(1600);
    }
  });
});

describe('Core setpieces checkpoint expansion and recipes', () => {
  it('expands setpieces to seg2@300, seg4@300, seg6@300 on standard Core stages and skips Classic cleanly', () => {
    expect(expandCheckpoints('core-s1', 'setpieces')).toEqual(['seg2@300', 'seg4@300', 'seg6@300']);
    expect(expandCheckpoints('core-s2', 'setpieces')).toEqual(['seg1@300', 'seg3@300', 'seg5@300']);
    expect(expandCheckpoints('core-s10', 'setpieces')).toEqual(['seg2@300', 'seg4@300', 'seg5@300']);
    expect(expandCheckpoints('core-s5', 'start,mid,late,boss,setpieces')).toEqual([
      'start', 'mid', 'late', 'boss', 'seg2@300', 'seg4@300', 'seg6@300',
    ]);
    expect(expandCheckpoints('core-s5', 'setpieces,seg2@300')).toEqual(['seg2@300', 'seg4@300', 'seg6@300']);
    expect(expandCheckpoints('classic-s2', 'setpieces')).toEqual([]);
    expect(expandCheckpoints('classic-s2', 'start,mid,late,boss,setpieces')).toEqual(['start', 'mid', 'late', 'boss']);
    expect(recipe('classic-s2', 'setpieces')).toBeNull();
    expect(recipe('core-s1', 'setpieces')).toEqual({
      checkpoints: ['seg2@300', 'seg4@300', 'seg6@300'],
      recipes: [
        { cp: 'seg2@300', seg: 2, segmentTick: 300 },
        { cp: 'seg4@300', seg: 4, segmentTick: 300 },
        { cp: 'seg6@300', seg: 6, segmentTick: 300 },
      ],
    });
  });

  it('targets real fixed_set_piece segments with sufficient duration on every Core stage', () => {
    for (let i = 0; i < CONTENT_REGISTRY.sectorOrder.length; i++) {
      const sectorId = CONTENT_REGISTRY.sectorOrder[i]!;
      const short = `core-s${i + 1}`;
      const sector = CONTENT_REGISTRY.sectors[sectorId];
      const expanded = expandCheckpoints(short, 'setpieces');
      expect(expanded).toHaveLength(3);
      for (const cp of expanded) {
        const r = recipe(short, cp);
        expect(r).not.toBeNull();
        const seg = sector.segments[r.seg];
        expect(seg?.kind, `${short} ${cp} must target a fixed_set_piece`).toBe('fixed_set_piece');
        if (seg?.kind === 'fixed_set_piece') {
          expect(seg.durationTicks, `${short} ${cp} duration must exceed target tick`).toBeGreaterThan(r.segmentTick);
        }
      }
    }
  });

  it('accepts --checkpoints setpieces in parseArgs with and without expanded --filmstrip-at targets', () => {
    expect(parseArgs(['--stages', 'core', '--checkpoints', 'start,mid,late,boss,setpieces']).checkpoints)
      .toBe('start,mid,late,boss,setpieces');
    expect(parseArgs(['--stages', 'core-s1', '--checkpoints', 'setpieces', '--filmstrip', '4', '--filmstrip-at', 'seg4@300']).filmstrip)
      .toBe(4);
    expect(parseArgs(['--stages', 'core-s1', '--checkpoints', 'setpieces', '--filmstrip', '4', '--filmstrip-at', 'setpieces']).filmstrip)
      .toBe(4);
    expect(() => parseArgs(['--stages', 'core-s1', '--checkpoints', 'setpieces', '--filmstrip', '4', '--filmstrip-at', 'mid']))
      .toThrow('--filmstrip-at mid is not in --checkpoints setpieces');
  });

  it('validates unknown CLI flags, weapons, --no-iframes, and Core mid/late segmentKind recipes', () => {
    expect(() => parseArgs(['--bogus', '1'])).toThrow('unknown flag: --bogus');
    expect(() => parseArgs(['--weapon', 'wpn_laser'])).toThrow('unknown --weapon: wpn_laser');
    expect(() => parseArgs(['--p2-weapon', 'wpn_nope'])).toThrow('unknown --p2-weapon: wpn_nope');
    const parsed = parseArgs(['--weapon', 'wpn_chakram', '--p2-weapon', 'wpn_flame', '--level', '3', '--upgrade-mask', '7', '--no-iframes']);
    expect(parsed.weapon).toBe('wpn_chakram');
    expect(parsed['p2-weapon']).toBe('wpn_flame');
    expect(parsed.level).toBe(3);
    expect(parsed.upgradeMask).toBe(7);
    expect(parsed['no-iframes']).toBe(true);
    expect(recipe('core-s1', 'mid').segmentKind).toBe('elastic_transit');
    expect(recipe('core-s2', 'mid').segmentKind).toBe('fixed_set_piece');
    expect(recipe('core-s2', 'late').segmentKind).toBe('fixed_set_piece');
    expect(recipe('core-s10', 'mid').segmentKind).toBe('elastic_transit');
    expect(recipe('core-s10', 'late').segmentKind).toBe('fixed_set_piece');
  });

  it('validates --stages up front and accepts weapon levels 1 to 6', () => {
    expect(parseArgs(['--stages', 'classic-s2, core-s1']).stageList).toEqual(['classic-s2', 'core-s1']);
    expect(() => parseArgs(['--stages', 'classic-s2,classic-s11'])).toThrow('unknown --stages: classic-s11');
    expect(() => parseArgs(['--stages', ','])).toThrow('unknown --stages: (empty)');
    expect(parseArgs(['--level', '6']).level).toBe(6);
    for (const level of ['0', '7', '2.5']) expect(() => parseArgs(['--level', level]), level).toThrow('--level must be an integer in 1..6');
  });

  it('takes the port from --port, then PLAYWRIGHT_PORT, then 4195, and always refuses 4173', () => {
    expect(parseArgs([], {}).port).toBe(4195);
    expect(parseArgs([], { PLAYWRIGHT_PORT: '' }).port).toBe(4195);
    expect(parseArgs([], { PLAYWRIGHT_PORT: '4950' }).port).toBe(4950);
    expect(parseArgs(['--port', '4951'], { PLAYWRIGHT_PORT: '4950' }).port).toBe(4951);
    expect(() => parseArgs([], { PLAYWRIGHT_PORT: '4173' })).toThrow('port 4173 is reserved');
    expect(() => parseArgs(['--port', '4173'], {})).toThrow('port 4173 is reserved');
    expect(() => parseArgs([], { PLAYWRIGHT_PORT: 'abc' })).toThrow('PLAYWRIGHT_PORT');
  });

  it('reaches a segment tick through pauses but gives up on a stalled segment clock', async () => {
    const world = { tick: 0, timeline: { segmentIndex: 2, segmentTick: 0 } };
    vi.stubGlobal('window', { __FIRE_SHARKER__: { getWorldState: () => world } });
    const page = { evaluate: (fn: () => unknown) => Promise.resolve(fn()) };
    const run = (advance: (tick: number) => boolean) => {
      Object.assign(world, { tick: 0, timeline: { segmentIndex: 2, segmentTick: 0 } });
      return reachSegmentTick(page, 2, 300, (target: number) => {
        while (world.tick < target) if (advance(world.tick++)) world.timeline.segmentTick++;
      });
    };
    await expect(run((tick) => tick < 50 || tick >= 650)).resolves.toMatchObject({ segmentTick: 300, tick: 900 });
    await expect(run((tick) => tick < 100)).rejects.toThrow('seg2 stalled at segment tick 100');
    vi.unstubAllGlobals();
  });

  it('validates --wait in parseArgs (rejects non-integer, negative, and empty values)', () => {
    expect(parseArgs(['--wait', '0']).wait).toBe(0);
    expect(parseArgs(['--wait', '120']).wait).toBe(120);
    expect(() => parseArgs(['--wait', 'abc'])).toThrow('--wait must be a non-negative integer');
    expect(() => parseArgs(['--wait', '-1'])).toThrow('--wait must be a non-negative integer');
    expect(() => parseArgs(['--wait', '1.5'])).toThrow('--wait must be a non-negative integer');
    expect(() => parseArgs(['--wait', ''])).toThrow('--wait must be a non-negative integer');
  });
});
