// @vitest-environment jsdom
/** Classic heavy 2× sprites and husks, per-sector authored tilemap VRAM, and the squadron-wipe callout. */
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { CONTENT_HASH, CONTENT_REGISTRY } from '@content/registry';
import type { LaunchRunSpecV4 } from '@content/v07SimTypes';
import { huskKindForEnemyId } from '@render/livingWorld';
import { ENEMY_SPRITES, PixiRenderer } from '@render/renderer';
import { ATLAS_VRAM_BUDGET_BYTES, TOTAL_VRAM_BUDGET_BYTES } from '@render/sprites/atlas';
import { resolveV8Mapping, type V8MappingManifest } from '@render/sprites/v8Packs';
import { AuthoredTileTerrainField } from '@render/terrain/sectorTerrainField';
import { RUNTIME_COLORS } from '@render/vfx';
import { FX_SCALE } from '@sim/constants';
import { buildWorldFromLaunchSpec } from '@sim/replay';
import { pushEvent } from '@sim/state/events';

describe('Phase C — Renderer Heavy Sprites, Authored Tilemap Wiring & Squadron-Wipe VFX', () => {
  it('maps all 6 Wave 2 heavy enemies and ground husks to committed v0.8 pack sprites', () => {
    const expectedEnemySprites = {
      enemy_heavy_landship: 'enemy_heavy_landship',
      enemy_heavy_cruiser: 'enemy_heavy_cruiser',
      enemy_super_bomber: 'enemy_super_bomber',
      enemy_heavy_turret: 'enemy_heavy_turret',
      enemy_destructible_hangar: 'enemy_destructible_hangar',
      enemy_destructible_bridge: 'enemy_destructible_bridge',
    } as const;

    for (const [enemyId, spriteId] of Object.entries(expectedEnemySprites)) {
      expect(ENEMY_SPRITES[enemyId]).toBe(spriteId);
    }

    expect(huskKindForEnemyId('enemy_heavy_landship')).toBe('husk_heavy_landship');
    expect(huskKindForEnemyId('enemy_destructible_hangar')).toBe('husk_destructible_hangar');
    expect(huskKindForEnemyId('enemy_destructible_bridge')).toBe('husk_destructible_bridge');

    const root = resolve(__dirname, '../..');
    const packs = (JSON.parse(readFileSync(resolve(root, 'assets/sprites/packs.json'), 'utf8')) as { packs: string[] }).packs;
    const manifests: V8MappingManifest[] = [];
    const spriteIds = new Set<string>();
    for (const dir of packs) {
      const f = resolve(root, 'assets/sprites', dir, 'manifest.json');
      if (!existsSync(f)) continue;
      const m = JSON.parse(readFileSync(f, 'utf8')) as V8MappingManifest;
      manifests.push(m);
      for (const s of m.sprites) spriteIds.add(s.id);
    }
    const mapping = resolveV8Mapping(manifests, (id) => Object.hasOwn(CONTENT_REGISTRY.enemies, id));
    for (const spriteId of Object.values(expectedEnemySprites)) {
      const target = mapping.aliases.get(spriteId);
      expect(target, `v0.8 packs map ${spriteId}`).toBeDefined();
      expect(spriteIds.has(target!), `${spriteId} -> ${target}`).toBe(true);
    }
    for (const enemyId of ['enemy_heavy_landship', 'enemy_destructible_hangar', 'enemy_destructible_bridge'] as const) {
      const husk = huskKindForEnemyId(enemyId);
      const wreck = mapping.wrecks.get(enemyId) ?? mapping.aliases.get(husk);
      expect(wreck, `v0.8 packs map wreck for ${enemyId} (${husk})`).toBeDefined();
      expect(spriteIds.has(wreck!), `${enemyId} -> ${wreck}`).toBe(true);
    }
  });

  it('binds per-sector AuthoredTileTerrainField via setActiveSectorTilemap across classic_s1 -> classic_s2 with ZERO extra VRAM', async () => {
    const s1Tilemap = CONTENT_REGISTRY.classicSectors!.classic_s1.tilemap!;
    const s2Tilemap = CONTENT_REGISTRY.classicSectors!.classic_s2.tilemap!;
    expect(s1Tilemap).not.toBe(s2Tilemap);

    const getContextSpy = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    const renderer = new PixiRenderer({ latencyMarker: false });
    try {
      renderer.mountRuntimeResources();
      const baselineVram = renderer.getVramMetrics();

      renderer.setActiveSectorTilemap('classic_s1', s1Tilemap);
      renderer.setActiveSectorTilemap('classic_s2', s2Tilemap);

      const TIGHT_ATLAS_SENTINEL_BYTES = 40 * 1024 * 1024;
      const TIGHT_TOTAL_SENTINEL_BYTES = 56 * 1024 * 1024;

      await renderer.prepareSector('classic_s1', 0);
      expect(renderer.currentSectorId).toBe('classic_s1');
      expect(renderer.getTerrainField()).toBeInstanceOf(AuthoredTileTerrainField);
      const s1Vram = renderer.getVramMetrics();
      expect(s1Vram.terrainRibbonVramBytes).toBeLessThanOrEqual(baselineVram.terrainRibbonVramBytes);
      expect(s1Vram.atlasVramBytes).toBeLessThanOrEqual(ATLAS_VRAM_BUDGET_BYTES);
      expect(s1Vram.totalVramBytes).toBeLessThanOrEqual(TOTAL_VRAM_BUDGET_BYTES);
      expect(s1Vram.atlasVramBytes).toBeLessThanOrEqual(TIGHT_ATLAS_SENTINEL_BYTES);
      expect(s1Vram.totalVramBytes).toBeLessThanOrEqual(TIGHT_TOTAL_SENTINEL_BYTES);

      await renderer.prepareSector('classic_s2', 0);
      expect(renderer.currentSectorId).toBe('classic_s2');
      expect(renderer.getTerrainField()).toBeInstanceOf(AuthoredTileTerrainField);
      const s2Vram = renderer.getVramMetrics();
      expect(s2Vram.terrainRibbonVramBytes).toBeLessThanOrEqual(baselineVram.terrainRibbonVramBytes);
      expect(s2Vram.atlasVramBytes).toBeLessThanOrEqual(ATLAS_VRAM_BUDGET_BYTES);
      expect(s2Vram.totalVramBytes).toBeLessThanOrEqual(TOTAL_VRAM_BUDGET_BYTES);
      expect(s2Vram.atlasVramBytes).toBeLessThanOrEqual(TIGHT_ATLAS_SENTINEL_BYTES);
      expect(s2Vram.totalVramBytes).toBeLessThanOrEqual(TIGHT_TOTAL_SENTINEL_BYTES);

      // Swapping back to classic_s1 reproduces exact s1Vram (zero leaked VRAM)
      await renderer.prepareSector('classic_s1', 0);
      expect(renderer.getVramMetrics().terrainRibbonVramBytes).toBe(s1Vram.terrainRibbonVramBytes);
    } finally {
      renderer.dispose();
      getContextSpy.mockRestore();
    }
  });

  it('emits crisp gold SQUADRON CLEAR callout + gold shock ring on squadron_wiped sim events without affecting L4 coverage', () => {
    const getContextSpy = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    const renderer = new PixiRenderer({ latencyMarker: false });
    try {
      renderer.mountRuntimeResources();
      const spec: LaunchRunSpecV4 = {
        seed: 77,
        mode: 'solo',
        campaignMode: 'core',
        runKind: 'campaign',
        weapons: ['wpn_spread', null],
        startSectorId: 'sec_1_emerald_foothills',
        startSegmentIndex: 0,
        maxSectorIndex: 5,
        startWeaponLevel: 1,
        practicePhase: 1,
        practiceBossId: null,
        threatRank: 0,
        arcadePure: false,
        doctrineKits: [null, null],
        practiceSnapshot: [null, null],
        initialAutofire: [true, true],
      };
      const world = buildWorldFromLaunchSpec(spec, CONTENT_REGISTRY, CONTENT_HASH);

      const ev = pushEvent(world.events, 'squadron_wiped', 42);
      expect(ev).not.toBeNull();
      ev!.xFx = 135 * FX_SCALE;
      ev!.yFx = 140 * FX_SCALE;
      ev!.value = 1500;

      renderer.onSimTick(world);

      const activeCallouts = renderer.vfx.callouts.filter((c) => c.active);
      expect(activeCallouts.some((c) => c.text === 'SQUADRON CLEAR +1500')).toBe(true);
      const clearCallout = activeCallouts.find((c) => c.text === 'SQUADRON CLEAR +1500')!;
      expect(clearCallout.layer).toBe('L5_ExplosionsPickups');
      expect(clearCallout.color).toBe(RUNTIME_COLORS.calloutPower.color);

      const activeGoldRings = renderer.vfx.rings.filter(
        (r) => r.active && r.kind === 'power_level' && r.color === RUNTIME_COLORS.powerRing.color,
      );
      expect(activeGoldRings.length).toBeGreaterThanOrEqual(1);
      expect(renderer.vfx.sparks.some((p) => p.active)).toBe(true);
      // Zero L4 coverage impact
      expect(renderer.getLastCoverageStats().coverageRatio).toBe(0);
    } finally {
      renderer.dispose();
      getContextSpy.mockRestore();
      window.history.replaceState(null, '', '/');
    }
  });
});
