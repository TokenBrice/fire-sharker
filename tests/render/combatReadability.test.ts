import { describe, expect, it } from 'vitest';
import { ArmorResponse, ThermalCrossings } from '@render/combatReadability';
import type { PlayerShotRenderSample } from '@render/vfx';
import { clearEvents, pushEvent } from '@sim/state/events';
import { createWorldState } from '@sim/state/world';
import { createV07WorldInit } from '../sim/bots/campaignBots';
import { CONTENT_REGISTRY } from '@content/registry';

describe('guard and thermal feedback', () => {
  it('marks only the core taking an armored hit and lets the cue decay or reset on seek', () => {
    const w = createWorldState({
      ...createV07WorldInit({ seed: 7, sectorId: 'sec_4_scorched_dune' }), registry: CONTENT_REGISTRY,
    });
    const response = new ArmorResponse();
    w.boss.active = true;
    w.boss.coreUids.push(101, 102);
    w.tick = 10;
    for (const uid of [101, 102, 103]) {
      const event = pushEvent(w.events, 'enemy_hit', w.tick, 0)!;
      event.value = uid;
      event.armored = uid !== 102;
    }
    response.observe(w);
    expect(response.intensity(101)).toBe(1);
    expect(response.intensity(102)).toBe(0);
    expect(response.intensity(103)).toBe(0);
    clearEvents(w.events);
    w.tick += 12;
    response.observe(w);
    expect(response.intensity(101)).toBeCloseTo(0.5);
    w.tick = 5;
    response.observe(w);
    expect(response.intensity(101)).toBe(0);
  });

  it('only trims Fire Shark ribbons near Torch fronts, preserving crowns and clearing stale cells', () => {
    const sample: PlayerShotRenderSample = {
      spriteId: 'v8_shot_flamer_wide_2', x: 130, y: 114, scaleX: 1, scaleY: 1,
      minTop: -Infinity, maxBottom: null, pilot: 0,
    };
    const map = new ThermalCrossings();
    const torch = { ...sample, pilot: 1 as const, spriteId: 'v8_shot_torch_gout_c0_0' };
    map.markTorch([torch, sample]);
    expect(map.crosses(sample)).toBe(true);
    expect(map.crosses(torch)).toBe(false);
    expect(map.crosses({ ...sample, x: 20 })).toBe(false);
    expect(map.crosses({ ...sample, spriteId: 'v8_shot_flamer_crown_lo_0' })).toBe(false);
    map.markTorch([]);
    expect(map.crosses(sample)).toBe(false);
  });
});
