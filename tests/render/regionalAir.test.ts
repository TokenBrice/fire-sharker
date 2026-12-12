// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { ALL_BIOME_IDS, type BiomeId } from '@render/biomes';
import { DEFAULT_RENDER_ACCESSIBILITY, type RenderAccessibilitySettings } from '@render/filters';
import { hexToRgb, PLAYFIELD_H, PLAYFIELD_W, RENDER_SCALE } from '@render/palette';
import { drawRegionalAir, type AirStamp } from '@render/regionalAir';
import { CLOUD_SHADOW_MAX_ALPHA, PixiRenderer } from '@render/renderer';
import type { SpriteAtlas } from '@render/sprites/atlas';
import { bakeCoreSprites } from '@render/sprites/proceduralBakery';
import { createWorldState, type WorldState } from '@sim/state/world';
import { createV07WorldInit } from '../sim/bots/campaignBots';

const sprites = bakeCoreSprites({ includeV8Fx: false });
function frame(biome: BiomeId, tick = 0, scroll = 0, settings: Partial<RenderAccessibilitySettings> = {}, boss = false, shader = false) {
  const stamps: Parameters<AirStamp>[] = [];
  drawRegionalAir((...args) => stamps.push(args), biome, tick, scroll, { ...DEFAULT_RENDER_ACCESSIBILITY, ...settings }, shader, boss);
  return stamps;
}

describe('regional background air', () => {
  it('uses a bounded resident sprite pass and redraws the same pose in every region', () => {
    for (const id of ALL_BIOME_IDS) {
      const pose = frame(id, 100.5, 3201.25);
      expect(pose.length).toBeGreaterThan(0);
      expect(pose.length).toBeLessThanOrEqual(36);
      for (const [key, x, y, w, h, alpha] of pose) {
        expect(sprites.get(key)?.layer).toBe('L0_Terrain');
        expect([x, y, w, h].every(Number.isFinite)).toBe(true);
        expect(alpha).toBeGreaterThanOrEqual(0);
        expect(alpha).toBeLessThanOrEqual(CLOUD_SHADOW_MAX_ALPHA);
      }
      expect(frame(id, 600, 3400)).not.toEqual(pose);
      expect(frame(id, 100.5, 3201.25)).toEqual(pose);
      expect(frame(id, 600, 3400, { screenShake: 'off' })).toEqual(frame(id, 0, 0, { screenShake: 'off' }));
    }
  });

  it('leaves C3 sunny and keeps C8 banks slow, continuous and independent of shader support', () => {
    expect(frame('classic_archipelago').every(([id]) => id === 'fx_l2c_sea_spray')).toBe(true);
    const reef = 'classic_reef_armada';
    expect(frame(reef, 0, 0, {}, true, true)).toEqual(frame(reef));
    expect(frame(reef, 60)[0]![2] - frame(reef)[0]![2]).toBeCloseTo(6.6);
    let maxStep = 0;
    for (let tick = 0; tick < 2400; tick++) {
      const now = frame(reef, tick, tick);
      const next = frame(reef, tick + 1, tick + 1);
      for (const [i, [, , y, , h]] of now.entries()) {
        const ny = next[i]![2];
        if (ny < y) {
          expect(y - h / 2).toBeGreaterThan(PLAYFIELD_H);
          expect(ny + h / 2).toBeLessThan(0);
        } else maxStep = Math.max(maxStep, ny - y);
      }
    }
    expect(maxStep).toBeLessThan(0.28);
  });

  it('only draws fallback Sky Citadel shadows when the shader is absent', () => {
    const shadows = (shader: boolean, reducedFlash: boolean) =>
      frame('sky_armada', 0, 0, { reducedFlash }, false, shader).some(([id]) => id === 'cloud_shadow_0');
    expect(shadows(false, false)).toBe(true);
    expect(shadows(true, false)).toBe(false);
    expect(shadows(false, true)).toBe(false);
  });

  it('keeps C8 shadow strength low over pale foam and rust in the sensitive vision modes', () => {
    for (const colorBlindMode of ['off', 'protanopia', 'deuteranopia', 'tritanopia', 'high_contrast'] as const) {
      const light = colorBlindMode === 'deuteranopia' || colorBlindMode === 'tritanopia';
      const banks = frame('classic_reef_armada', 0, 0, { colorBlindMode });
      expect(banks.length).toBeGreaterThan(0);
      for (const [id, , , , , alpha, tint] of banks) {
        const rgba = sprites.get(id)!.rgba;
        const [r, g, b] = hexToRgb(tint ?? 0xffffff);
        let peak = 0, brightest = 0;
        for (let i = 0; i < rgba.length; i += 4) {
          peak = Math.max(peak, rgba[i + 3]!);
          brightest = Math.max(brightest, rgba[i]! * r, rgba[i + 1]! * g, rgba[i + 2]! * b);
        }
        expect(peak * alpha / 255).toBeLessThan(light ? 0.016 : 0.085);
        expect(brightest / 255).toBeLessThan(32);
      }
    }
  });

  it('lifts ash at the foundry edges and leaves directional cues to the Cryo-Carrier', () => {
    for (const [, x] of frame('iron_rail', 180)) expect(Math.abs(x - PLAYFIELD_W / 2)).toBeGreaterThan(54);
    expect(frame('iron_rail', 181)[0]![2]).toBeLessThan(frame('iron_rail', 180)[0]![2]);
    expect(frame('arctic_citadel', 1)[0]![1]).toBeGreaterThan(frame('arctic_citadel')[0]![1]);
    expect(frame('classic_glacier_pipe', 1)[0]![1]).toBeLessThan(frame('classic_glacier_pipe')[0]![1]);
    const snow = frame('arctic_citadel', 10, 0, {}, true);
    expect(snow.every(([id]) => id === 'fx_l2c_snow_mote')).toBe(true);
    expect(snow.map(s => s[1])).toEqual(frame('arctic_citadel', 50, 0, {}, true).map(s => s[1]));
    for (const settings of [{ reducedFlash: true }, { screenShake: 'reduced' }] as const) {
      for (const id of ['iron_rail', 'arctic_citadel'] as const) {
        expect(frame(id, 10, 0, settings).length).toBeLessThan(frame(id).length);
      }
    }
  });

  it('pools pixel-snapped air on terrain only, without growing VRAM or obscuring wind cues', () => {
    const ctx = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    const renderer = new PixiRenderer({ baked: sprites });
    try {
      renderer.setTerrainHook({ update: () => {} });
      renderer.mountRuntimeResources();
      const priv = renderer as unknown as { atlas: SpriteAtlas; drawTerrain(w: WorldState, alpha: number, atlas: SpriteAtlas): void };
      const air = renderer.getSubContainer('L0e_RegionalAir')!;
      expect(air.parent).toBe(renderer.getLayer('L0_Terrain'));
      expect(renderer.getSubContainer('L2c_MidAirClouds')!.children.map(c => c.label)).toEqual(['L2c_FrostCrosswind']);
      const before = renderer.getVramMetrics().totalVramBytes;
      const world = createWorldState(createV07WorldInit({ seed: 7, sectorId: 'sec_3_foundry_rail', contentHash: 0 }));
      priv.drawTerrain(world, 0, priv.atlas);
      const slots = air.children.slice();
      expect(slots.length).toBeGreaterThan(0);
      world.tick = 144;
      priv.drawTerrain(world, 0.5, priv.atlas);
      expect(air.children).toHaveLength(slots.length);
      for (const [i, sprite] of slots.entries()) {
        expect(air.children[i]).toBe(sprite);
        expect(sprite.x / RENDER_SCALE).toBe(Math.round(sprite.x / RENDER_SCALE));
        expect(sprite.y / RENDER_SCALE).toBe(Math.round(sprite.y / RENDER_SCALE));
      }
      renderer.setAccessibility({ ...DEFAULT_RENDER_ACCESSIBILITY, screenShake: 'off' });
      priv.drawTerrain(world, 1, priv.atlas);
      expect(slots.every(s => !s.visible)).toBe(true);
      expect(renderer.getVramMetrics().totalVramBytes).toBe(before);
    } finally {
      renderer.dispose();
      ctx.mockRestore();
    }
  });
});
