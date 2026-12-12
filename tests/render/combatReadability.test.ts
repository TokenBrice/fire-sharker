import { describe, expect, it } from 'vitest';
import { ArmorResponse, ThermalCrossings, locateArmorBreak } from '@render/combatReadability';
import { SfxRouter } from '@audio/sfx';
import { VfxSystem } from '@render/vfx';
import { allocBossEnemy } from '@sim/state/pools';
import { FX_SCALE } from '@sim/constants';
import type { PlayerShotRenderSample } from '@render/vfx';
import { clearEvents, pushEvent } from '@sim/state/events';
import { createWorldState } from '@sim/state/world';
import { createV07WorldInit } from '../sim/bots/campaignBots';
import { CONTENT_REGISTRY } from '@content/registry';

describe('guard and thermal feedback', () => {
  it('locates simultaneous armor blasts, steam and stereo cues on the correct moving cores', () => {
    const w = createWorldState({
      ...createV07WorldInit({ seed: 7, sectorId: 'sec_4_scorched_dune' }), registry: CONTENT_REGISTRY,
    });
    w.boss.active = true;
    w.boss.bossId = 'boss_s4_twin_leviathan';
    const events = [0, 1].map(group => {
      const e = pushEvent(w.events, 'boss_armor_broken', w.tick)!;
      e.value = group;
      e.xFx = 135 * FX_SCALE;
      e.yFx = 80 * FX_SCALE;
      expect(locateArmorBreak(e, w)).toBe(e);
      const slot = w.pools.enemies[allocBossEnemy(w)]!;
      slot.bossPartId = group ? 'boss_s4_twin_leviathan_core_r' : 'boss_s4_twin_leviathan_core_l';
      slot.hpSub = 100;
      slot.x = (group ? 169 : 101) * FX_SCALE;
      slot.y = (group ? 78 : 82) * FX_SCALE;
      return e;
    });
    const vfx = new VfxSystem(w.runSeed);
    vfx.ingestEvents(w.events, w);
    const jets = vfx.steamArcs.filter(a => a.active && a.kind === 'steam_jet');
    expect(jets.map(a => [a.x, a.y])).toEqual([[91, 82], [111, 82], [159, 78], [179, 78]]);
    const routed = new SfxRouter().route(events.map(e => locateArmorBreak(e, w)), 0);
    expect(routed.triggers.map(t => Math.sign(t.pan))).toEqual([-1, 1]);
    expect(events.every(e => e.xFx === 135 * FX_SCALE && e.yFx === 80 * FX_SCALE)).toBe(true);
  });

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
