import { afterEach, describe, expect, it, vi } from 'vitest';
import { CLASSIC_SECTOR_ORDER, CLASSIC_SECTORS } from '@content/classic';
import { CONTENT_REGISTRY } from '@content/registry';
import { FX_SCALE, PLAYFIELD_H_PX, SECTOR_CLEAR_GRACE_TICKS } from '@sim/constants';
import { stepWorld } from '@sim/step';
import { createV07WorldInit, createWorldFromV07Init } from '../sim/bots/campaignBots';

const cli = new URL('../../tools/gfx/capture.mjs', import.meta.url).href;
const { captureArena, recipe } = await import(/* @vite-ignore */ cli);

describe('Classic arena capture', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('keeps direct boss entry separate and skips stages without Classic end bosses', () => {
    expect(recipe('classic-s1', 'arena')).toBeNull();
    expect(recipe('core-s1', 'arena')).toBeNull();
    expect(recipe('classic-s10', 'boss')).toEqual({ seg: 1, scrollPx: 0, wait: 360 });
    expect(recipe('core-s1', 'boss')).toMatchObject({ seg: 7, wait: 360 });
    expect(() => recipe('classic-s11', 'arena')).toThrow('unknown stage');
  });

  it.each(CLASSIC_SECTOR_ORDER.slice(1))('follows the real %s timeline through hit-stop and defeat', async (sectorId) => {
    const map = CLASSIC_SECTORS[sectorId].segments[0];
    if (map?.kind !== 'scroll_map') throw new Error('expected a scrolling map');
    const { seg, endPx } = recipe(sectorId.replace('_', '-'), 'arena');
    expect(seg).toBe(0);
    expect(endPx).toBe(map.totalScrollPx);

    // Run the same page callbacks against the live simulator without Chromium or dist/.
    const world = createWorldFromV07Init(createV07WorldInit({ sectorId, seed: 7 }));
    world.players[0].iFrames = 10000;
    vi.stubGlobal('window', { __FIRE_SHARKER__: { getWorldState: () => world } });
    const page = { evaluate: (fn: (arg?: number) => unknown, arg?: number) => fn(arg) };
    const tickTo = (tick: number) => {
      while (world.tick < tick && world.phase === 'Playing') stepWorld(world, 0, 0, CONTENT_REGISTRY);
      expect(world.tick).toBe(tick);
    };
    const frames: unknown[] = [];
    await captureArena(page, endPx, tickTo, (label: string) => {
      const t = world.timeline;
      frames.push([label, t.totalScrollPxFx / FX_SCALE - endPx, t.segmentIndex, world.boss.active]);
      if (label === 'arrival') world.hitStopTicks = 4;
      if (label === '5s') expect(t.segmentTick).toBe(300);
      if (label === '20s') expect(t.segmentTick).toBe(1200);
    });
    expect(frames).toEqual([
      ['approach', -PLAYFIELD_H_PX, 0, false], ['arrival', 1, 1, true],
      ['5s', 300, 1, true], ['20s', 1200, 1, true], ['wreck', 1201, 1, false],
    ]);
    expect(world.boss).toMatchObject({ defeated: true, timedOut: false });
    expect(SECTOR_CLEAR_GRACE_TICKS - world.timeline.sectorClearGraceTicks).toBe(68);
  });
});
