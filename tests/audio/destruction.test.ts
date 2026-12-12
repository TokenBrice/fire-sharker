// @vitest-environment jsdom
import { expect, it, vi } from 'vitest';
import { GameController } from '@app/gameController';
import type { AudioEngine } from '@audio/engine';
import { SfxRouter } from '@audio/sfx';
import { MemoryStorageAdapterV4 } from '@platform/storageV4';
import { VfxSystem } from '@render/vfx';

it.each([
  { sectorId: 'sec_1_emerald_foothills', segmentIndex: 7, classic: false },
  { sectorId: 'classic_s2', segmentIndex: 1, classic: true },
] as const)('matches $sectorId destruction sounds to the actual wreck, rings and clear card', async ({
  sectorId, segmentIndex, classic,
}) => {
  const controller = new GameController({ disableRenderer: true, storage: new MemoryStorageAdapterV4() });
  try {
    await controller.init();
    const game = controller as unknown as { audio: AudioEngine; onStep(): void };
    const debug = window.__FIRE_SHARKER__!;
    debug.startDirectCombat({ sectorId, segmentIndex, maxSectorIndex: classic ? 9 : 5, seed: 7, weapon: 'wpn_flamer', startWeaponLevel: 3 });
    const world = debug.getWorldState()!;
    const vfx = new VfxSystem(world.runSeed);
    vfx.observeWorld(world);
    expect(world.boss.active).toBe(true);
    world.boss.entryRemainingTicks = 0;
    for (const slot of world.pools.enemies) {
      if (slot.active && slot.bossPartId !== null) slot.hpSub = 0;
    }

    const router = new SfxRouter();
    const cues: [number, string][] = [];
    const music = vi.spyOn(game.audio, 'playMusic');
    const killTick = world.tick + 1;
    vi.spyOn(game.audio, 'handleEvents').mockImplementation((events, wreck) => {
      // Multiple steps can share an audio timestamp. Only the world clock advances.
      for (const { sfx } of router.route(events, 10, wreck).triggers) {
        // Killing every part at once also produces independent armor and hardpoint cues.
        if (sfx.startsWith('boss_blast_') || ['boss_impact', 'boss_reactor', 'boss_defeat_chain', 'sector_clear', 'sector_retreat'].includes(sfx)) {
          cues.push([world.tick - killTick, sfx]);
        }
      }
    });

    let rings = -1;
    let banner = -1;
    const blasts: number[] = [];
    for (let offset = 0; offset <= 90; offset++) {
      if (offset === 20) {
        controller.setPaused(true);
        game.onStep();
        expect(world.tick).toBe(killTick + 19);
        controller.setPaused(false);
      }
      game.onStep();
      const priorBlasts = vfx.living.bossWreck.detonationsFired;
      vfx.ingestEvents(world.events, world);
      vfx.observeWorld(world);
      if (vfx.living.bossWreck.detonationsFired > priorBlasts) blasts.push(offset);
      if (rings < 0 && vfx.rings.some(r => r.active && r.kind === 'boss_shockwave')) rings = offset;
      const card = vfx.banners.getPrimaryBanner(false);
      if (banner < 0 && card?.kind === 'sector_clear' && card.headlineScale === 2) banner = offset;
    }

    expect(blasts).toEqual(expect.arrayContaining([20, 36, 52, 64]));
    expect([rings, banner]).toEqual([76, 84]);
    expect(cues).toEqual([
      [0, 'boss_impact'], [20, 'boss_blast_1'], [36, 'boss_blast_2'], [52, 'boss_blast_3'], [64, 'boss_blast_4'],
      [rings, 'boss_reactor'], ...(classic ? [] : [[banner, 'sector_clear']]),
    ]);
    if (classic) expect(music).toHaveBeenCalledWith('bgm_classic_clear');
  } finally {
    controller.dispose();
    vi.restoreAllMocks();
  }
});
