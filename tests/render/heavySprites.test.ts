/**
 * v0.6 Wave 2B-Sprites — Heavy Set-Piece Vehicle, Destructible Landmark & Husk sprite audit.
 *
 * Verifies the 9 `enemiesHeavy.ts` sprites are registered in Core, bake deterministic non-empty RGBA
 * buffers at their locked native 2× sizes, keep 0 forbidden-magenta pixels across raw + protanopia +
 * deuteranopia + tritanopia + high-contrast, and keep the Core + Sector Hybrid Atlas inside its
 * exact page layout and the v0.8 §4 <= 64 MB Sprite Atlas / <= 128 MB Total VRAM envelope (v0.7: 10 / 22 MB).
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

// Legacy procedural bakery/render assertions run under the explicit ?v8art=0 opt-out (Phase 6 default flip).
beforeAll(() => vi.stubGlobal('location', { search: '?v8art=0' }));
afterAll(() => vi.unstubAllGlobals());
import { ENEMIES } from '@content/enemies';
import { CONTENT_REGISTRY } from '@content/registry';
import { createV07WorldInit } from '../sim/bots/campaignBots';
import { getBossVisualSpec, getBossVisualSpecForSector } from '@render/bossVisuals';
import { HIGH_CONTRAST_MATRIX } from '@render/filters';
import {
  COLOR_BLIND_MATRICES,
  RENDER_H,
  RENDER_W,
  applyColorMatrix,
  isInForbiddenBulletBand,
  rgbToHsv,
  type ColorMatrix,
} from '@render/palette';
import {
  ENEMY_SPLIT_TURRETS,
  ENEMY_SPRITES,
  PixiRenderer,
  resolveAvailableEnemySprite,
  resolveSectorPackId,
} from '@render/renderer';
import { AuthoredTileTerrainField } from '@render/terrain/sectorTerrainField';
import { FX_SCALE } from '@sim/constants';
import { createWorldState } from '@sim/state/world';
import type { Sprite } from 'pixi.js';
import {
  ATLAS_PAGE_H,
  ATLAS_PAGE_W,
  SILHOUETTE_PAGE_H,
  ATLAS_VRAM_BUDGET_BYTES,
  SILHOUETTE_PAGE_W,
  TOTAL_VRAM_BUDGET_BYTES,
  createHybridSpriteAtlas,
} from '@render/sprites/atlas';
import {
  HEAVY_CRUISER_TURRET_SOCKETS_2X,
  HEAVY_LANDSHIP_TURRET_SOCKETS_2X,
  HEAVY_SPRITE_IDS,
  HEAVY_SPRITE_SIZES_2X,
  HEAVY_TURRET_PIVOT_2X,
  bakeHeavySprites2x,
} from '@render/sprites/bakery/enemiesHeavy';
import {
  CORE_SPRITE_IDS,
  CORE_SPRITE_ID_SET,
  SPRITE_IDS,
  bakeCoreSprites,
  bakeProceduralSprites,
  bakeSectorPack,
  type RawBakedSprite,
  type SpriteId,
} from '@render/sprites/proceduralBakery';

const MB = 1024 * 1024;
// v0.8 merge: v0.7's 10 / 22 MB pins rewritten to the v0.8 §4 envelope (64 MB atlas / 128 MB total),
// paired with tight flag-off sentinels (12 / 24 MB, MERGE_REVIEW P2-6) so flag-off VRAM regressions still fail.
const SPRITE_ATLAS_VRAM_BUDGET_BYTES = ATLAS_VRAM_BUDGET_BYTES;
const TOTAL_RENDERER_VRAM_BUDGET_BYTES = TOTAL_VRAM_BUDGET_BYTES;
const FLAG_OFF_ATLAS_VRAM_SENTINEL_BYTES = 12 * MB;
const FLAG_OFF_TOTAL_VRAM_SENTINEL_BYTES = 24 * MB;

const EXPECTED: Readonly<Record<(typeof HEAVY_SPRITE_IDS)[number], readonly [number, number, string]>> = {
  enemy_heavy_landship: [64, 80, 'L2_GroundUnits'],
  enemy_heavy_cruiser: [56, 96, 'L2_GroundUnits'],
  enemy_super_bomber: [96, 72, 'L3_AirUnits'],
  enemy_heavy_turret: [28, 28, 'L2_GroundUnits'],
  enemy_destructible_hangar: [56, 48, 'L2_GroundUnits'],
  enemy_destructible_bridge: [64, 40, 'L2_GroundUnits'],
  husk_heavy_landship: [64, 80, 'L1_GroundFX'],
  husk_destructible_hangar: [56, 48, 'L1_GroundFX'],
  husk_destructible_bridge: [64, 40, 'L1_GroundFX'],
};

const AUDIT_PATHS: readonly (readonly [string, ColorMatrix | null])[] = [
  ['raw', null],
  ['protanopia', COLOR_BLIND_MATRICES.protanopia],
  ['deuteranopia', COLOR_BLIND_MATRICES.deuteranopia],
  ['tritanopia', COLOR_BLIND_MATRICES.tritanopia],
  ['high_contrast', HIGH_CONTRAST_MATRIX],
];

const SECTOR_IDS = [
  'sec_1_emerald_foothills',
  'sec_2_azure_armada',
  'sec_3_foundry_rail',
  'sec_4_scorched_dune',
  'sec_5_frostbound_perimeter',
  'sec_6_sky_citadel',
] as const;

function opaqueCount(s: { readonly rgba: Uint8ClampedArray }): number {
  let n = 0;
  for (let i = 3; i < s.rgba.length; i += 4) if (s.rgba[i]! > 0) n++;
  return n;
}

function tonalDepth(s: RawBakedSprite): { readonly steps: number; readonly delta: number } {
  const steps = new Set<number>();
  let minV = 1;
  let maxV = 0;
  for (let i = 0; i < s.rgba.length; i += 4) {
    if (s.rgba[i + 3]! === 0) continue;
    const v = rgbToHsv(s.rgba[i]!, s.rgba[i + 1]!, s.rgba[i + 2]!).v;
    steps.add(Math.round(v * 100));
    if (v < minV) minV = v;
    if (v > maxV) maxV = v;
  }
  return { steps: steps.size, delta: maxV - minV };
}

const fullBaked = bakeProceduralSprites({ includeNormals: true });
const heavyBaked = HEAVY_SPRITE_IDS.map((id) => fullBaked.get(id as SpriteId)!);

describe('v0.6 Wave 2B — Heavy Set-Piece & Destructible Landmark Sprites', () => {
  it('registers all 9 heavy sprite IDs in SPRITE_IDS and the universal Core manifest (no sector-pack misses)', () => {
    expect(HEAVY_SPRITE_IDS).toHaveLength(9);
    for (const id of HEAVY_SPRITE_IDS) {
      expect((SPRITE_IDS as readonly string[]).includes(id), `${id} in SPRITE_IDS`).toBe(true);
      expect(CORE_SPRITE_ID_SET.has(id), `${id} in CORE_SPRITE_IDS`).toBe(true);
    }
    const core = bakeCoreSprites({ includeNormals: false });
    expect(core.size).toBe(CORE_SPRITE_IDS.length);
    for (const id of HEAVY_SPRITE_IDS) {
      const s = core.get(id as SpriteId);
      expect(s, `${id} baked by bakeCoreSprites`).toBeDefined();
      expect(s!.normalRgba, `${id} runtime Core omits normals`).toBeUndefined();
    }
  });

  it('bakes non-empty RGBA buffers at the locked native 2× sizes, layers & anchors with normals and ember emissives', () => {
    for (const s of heavyBaked) {
      const [w, h, layer] = EXPECTED[s.id as keyof typeof EXPECTED];
      expect([s.width, s.height, s.layer, s.pixelScale], s.id).toEqual([w, h, layer, 2]);
      expect(HEAVY_SPRITE_SIZES_2X[s.id as keyof typeof HEAVY_SPRITE_SIZES_2X], s.id).toEqual([w, h]);
      expect(s.rgba.length, `${s.id} rgba bytes`).toBe(w * h * 4);
      expect(opaqueCount(s), `${s.id} opaque px`).toBeGreaterThan(w * h * 0.3);
      expect(s.normalRgba, `${s.id} normalRgba`).toBeDefined();
      expect(s.normalRgba!.length, `${s.id} normalRgba bytes`).toBe(w * h * 4);
      if (s.emissiveRgba) expect(s.emissiveRgba.length, `${s.id} emissive bytes`).toBe(w * h * 4);
      expect(s.anchorX, s.id).toBeGreaterThanOrEqual(0);
      expect(s.anchorX, s.id).toBeLessThanOrEqual(1);
      expect(s.anchorY, s.id).toBeGreaterThanOrEqual(0);
      expect(s.anchorY, s.id).toBeLessThanOrEqual(1);
    }
    // Amber beacons/lamps and smouldering husk embers glow in the emissive mask
    for (const id of ['enemy_heavy_landship', 'enemy_destructible_hangar', 'husk_heavy_landship', 'husk_destructible_hangar', 'husk_destructible_bridge']) {
      expect(fullBaked.get(id as SpriteId)!.emissiveRgba, `${id} emissive`).toBeDefined();
    }
    // Turret pivot matches the baked anchor; barbette sockets sit inside their hulls on opaque pixels
    const turret = fullBaked.get('enemy_heavy_turret')!;
    expect([turret.anchorX * turret.width, turret.anchorY * turret.height]).toEqual([...HEAVY_TURRET_PIVOT_2X]);
    const sockets: readonly (readonly [SpriteId, readonly [number, number]])[] = [
      ['enemy_heavy_landship', HEAVY_LANDSHIP_TURRET_SOCKETS_2X.rear],
      ['enemy_heavy_landship', HEAVY_LANDSHIP_TURRET_SOCKETS_2X.front],
      ['enemy_heavy_cruiser', HEAVY_CRUISER_TURRET_SOCKETS_2X.stern],
      ['enemy_heavy_cruiser', HEAVY_CRUISER_TURRET_SOCKETS_2X.bow],
    ];
    for (const [id, [sx, sy]] of sockets) {
      const s = fullBaked.get(id)!;
      expect(sx * 2, `${id} socket centred`).toBe(s.width);
      expect(s.rgba[((Math.floor(sy) * s.width + Math.floor(sx)) << 2) + 3], `${id} socket opaque`).toBe(255);
    }
  });

  it('is deterministic and matches the direct enemiesHeavy sub-baker byte-for-byte', () => {
    const direct = bakeHeavySprites2x({ includeNormals: true });
    expect([...direct.keys()].sort()).toEqual([...HEAVY_SPRITE_IDS].sort());
    for (const s of heavyBaked) {
      const d = direct.get(s.id)!;
      expect(Buffer.from(d.rgba).equals(Buffer.from(s.rgba)), `${s.id} rgba deterministic`).toBe(true);
      expect(Buffer.from(d.normalRgba!).equals(Buffer.from(s.normalRgba!)), `${s.id} normal deterministic`).toBe(true);
    }
    const subset = bakeHeavySprites2x({ includeNormals: false, onlyIds: new Set(['enemy_heavy_turret']) });
    expect([...subset.keys()]).toEqual(['enemy_heavy_turret']);
    expect(subset.get('enemy_heavy_turret')!.normalRgba).toBeUndefined();
  });

  it('passes the anti-flatness craft gate (>= 4 brightness steps AND >= 0.12 value delta) on all 9 sprites', () => {
    for (const s of heavyBaked) {
      const { steps, delta } = tonalDepth(s);
      expect(steps, `${s.id} brightness steps`).toBeGreaterThanOrEqual(4);
      expect(delta, `${s.id} value delta`).toBeGreaterThanOrEqual(0.12);
    }
  });

  it('has 0 forbidden-magenta pixels on EVERY pixel of all 9 sprites across raw + 3 CVD + high-contrast', () => {
    for (const [label, m] of AUDIT_PATHS) {
      const bad: string[] = [];
      for (const s of heavyBaked) {
        let n = 0;
        let sample = '';
        for (let i = 0; i < s.rgba.length; i += 4) {
          const a = s.rgba[i + 3]!;
          if (a === 0) continue;
          const r0 = s.rgba[i]!;
          const g0 = s.rgba[i + 1]!;
          const b0 = s.rgba[i + 2]!;
          const [r, g, b] = m ? applyColorMatrix(m, r0, g0, b0, a) : [r0, g0, b0];
          if (isInForbiddenBulletBand(r, g, b)) {
            n++;
            if (!sample) sample = ` (${(i >> 2) % s.width},${Math.floor((i >> 2) / s.width)}) rgb(${r},${g},${b})`;
          }
        }
        if (n > 0) bad.push(`${s.id}[${label}]: ${n}px${sample}`);
      }
      expect(bad, `forbidden-band leaks under ${label}`).toEqual([]);
    }
  });

  it('keeps the Core + every Sector Hybrid Atlas inside its exact pages, <= 64 MB Sprite Atlas & <= 128 MB Total VRAM (v0.8 §4)', () => {
    const core = bakeCoreSprites({ includeNormals: false });
    const hybrid = createHybridSpriteAtlas(core, { includeNormals: false });
    try {
      const coreSources = hybrid.getCoreGpuSources();
      expect(coreSources.filter((s) => s.label.includes('albedo')).map((s) => [s.width, s.height])).toEqual([
        [ATLAS_PAGE_W, ATLAS_PAGE_H],
      ]);
      expect(coreSources.filter((s) => s.label.includes('silhouette')).map((s) => [s.width, s.height])).toEqual([
        [SILHOUETTE_PAGE_W, SILHOUETTE_PAGE_H],
      ]);
      expect(hybrid.coreVramBytes).toBe(6 * MB);
      for (const id of HEAVY_SPRITE_IDS) {
        expect(hybrid.has(id), `${id} in Core atlas`).toBe(true);
        // Units get hit-flash/shadow silhouettes; husk decals cost 0 B silhouette VRAM
        if (id.startsWith('husk_')) expect(hybrid.silhouette(id), `${id} no silhouette`).toBeNull();
        else expect(hybrid.silhouette(id), `${id} silhouette`).not.toBeNull();
      }
      // 2 full-res render targets (playerFireRT + sceneRT) on top of the atlas pages
      const twoRtBytes = 2 * RENDER_W * RENDER_H * 4;
      for (const sectorId of SECTOR_IDS) {
        hybrid.mountSectorPack(sectorId, bakeSectorPack(sectorId, { includeNormals: false }));
        expect(hybrid.sectorVramBytes, `${sectorId} sector VRAM`).toBe(3_407_872);
        expect(hybrid.atlasVramBytes, `${sectorId} atlas VRAM`).toBeLessThanOrEqual(SPRITE_ATLAS_VRAM_BUDGET_BYTES);
        expect(hybrid.atlasVramBytes, `${sectorId} flag-off atlas sentinel <= 12 MB`).toBeLessThanOrEqual(FLAG_OFF_ATLAS_VRAM_SENTINEL_BYTES);
        expect(hybrid.vramBytes + twoRtBytes, `${sectorId} total VRAM`).toBeLessThanOrEqual(TOTAL_RENDERER_VRAM_BUDGET_BYTES);
        expect(hybrid.vramBytes + twoRtBytes, `${sectorId} flag-off total sentinel <= 24 MB`).toBeLessThanOrEqual(FLAG_OFF_TOTAL_VRAM_SENTINEL_BYTES);
        for (const id of HEAVY_SPRITE_IDS) expect(hybrid.has(id), `${id} resolves in ${sectorId}`).toBe(true);
        hybrid.unmountSectorPack();
      }
    } finally {
      hybrid.destroy();
    }
  });

  it('Wave 2 Rem-2B / Phase C: every built-in Classic 10-Stage pack mounts its boss hull/part sprites AND resolves every emitted enemyId via resolveAvailableEnemySprite without giant heavy fallbacks within VRAM budgets', () => {
    const classicOrder = CONTENT_REGISTRY.classicSectorOrder!;
    const classicSectors = CONTENT_REGISTRY.classicSectors!;
    expect(classicOrder).toHaveLength(10);

    const CLASSIC_DIRECT_SPRITE_IDS: readonly SpriteId[] = [
      'enemy_fighter_scout',
      'enemy_flank_interceptor',
      'enemy_missile_corvette',
      'enemy_heavy_gunship',
      'enemy_tank_light',
      'enemy_tank_light_turret',
      'enemy_tank_heavy',
      'enemy_tank_heavy_turret',
      'enemy_bunker_closed',
      'enemy_bunker_half',
      'enemy_bunker_open',
      'enemy_aa_turret',
      'enemy_aa_turret_gun',
      'enemy_gunboat',
      'enemy_destroyer',
      'enemy_destroyer_turret',
      'fx_sea_wake_0',
      'fx_sea_wake_1',
      'husk_tank_light',
      'husk_tank_heavy',
      'husk_bunker',
      'husk_depot',
      'enemy_heavy_landship',
      'enemy_heavy_cruiser',
      'enemy_super_bomber',
      'enemy_heavy_turret',
      'enemy_destructible_hangar',
      'enemy_destructible_bridge',
      'enemy_bomb_depot',
      'blimp_red_carrier',
      'zeppelin_retrofit',
    ];
    const GIANT_HEAVY_SET_PIECES: ReadonlySet<SpriteId> = new Set([
      'enemy_heavy_landship',
      'enemy_heavy_cruiser',
      'enemy_destructible_hangar',
    ]);

    const core = bakeCoreSprites({ includeNormals: false });
    const hybrid = createHybridSpriteAtlas(core, { includeNormals: false });
    const twoRtBytes = 2 * RENDER_W * RENDER_H * 4;
    try {
      expect(hybrid.coreVramBytes).toBe(6 * MB);
      for (const stageId of classicOrder) {
        const stage = classicSectors[stageId];
        expect(stage, `${stageId} in CONTENT_REGISTRY.classicSectors`).toBeDefined();
        const packId = resolveSectorPackId(stageId);
        hybrid.mountSectorPack(stageId, bakeSectorPack(packId, { includeNormals: false }));
        expect(hybrid.sectorVramBytes, `${stageId} sector VRAM <= 3.25 MB`).toBeLessThanOrEqual(3_407_872);
        expect(hybrid.atlasVramBytes, `${stageId} atlas VRAM <= 64 MB`).toBeLessThanOrEqual(SPRITE_ATLAS_VRAM_BUDGET_BYTES);
        expect(hybrid.atlasVramBytes, `${stageId} flag-off atlas sentinel <= 12 MB`).toBeLessThanOrEqual(FLAG_OFF_ATLAS_VRAM_SENTINEL_BYTES);
        expect(hybrid.vramBytes + twoRtBytes, `${stageId} total VRAM <= 128 MB`).toBeLessThanOrEqual(TOTAL_RENDERER_VRAM_BUDGET_BYTES);
        expect(hybrid.vramBytes + twoRtBytes, `${stageId} flag-off total sentinel <= 24 MB`).toBeLessThanOrEqual(FLAG_OFF_TOTAL_VRAM_SENTINEL_BYTES);

        if (stageId === 'classic_s1') {
          // Authentic 1990 Fire Shark Stage 1 has 2 Heavy Olive Super-Tank mini-bosses & NO end-stage boss.
          expect(stage.bossId, `${stageId} bossId`).toBeNull();
          expect(hybrid.has('enemy_classic_heavy_tank'), `${stageId}: heavy super-tank sprite`).toBe(true);
          expect(hybrid.has('enemy_classic_heavy_tank_husk'), `${stageId}: heavy super-tank husk`).toBe(true);
        } else {
          expect(stage.bossId, `${stageId} bossId`).not.toBeNull();
          // Mounted pack matches the stage's unique Classic boss & contains all boss hull/core/part/scar/animated sprites
          const bossSpec = getBossVisualSpec(stage.bossId);
          expect(bossSpec, `${stageId} boss visual spec for ${stage.bossId}`).not.toBeNull();
          expect(getBossVisualSpecForSector(packId)?.bossId, `${stageId} pack ${packId} matches bossId`).toBe(stage.bossId);
          expect(hybrid.has(bossSpec!.hullSpriteId), `${stageId} (${packId}): boss hull ${bossSpec!.hullSpriteId}`).toBe(true);
          expect(hybrid.has(bossSpec!.splitHulkSpriteId), `${stageId} (${packId}): boss hulk ${bossSpec!.splitHulkSpriteId}`).toBe(true);
          for (const part of bossSpec!.parts) {
            expect(hybrid.has(part.liveSpriteId), `${stageId} (${packId}): boss part live ${part.liveSpriteId}`).toBe(true);
            expect(hybrid.has(part.wreckedSpriteId), `${stageId} (${packId}): boss part wrecked ${part.wreckedSpriteId}`).toBe(true);
          }
          for (const coreSpec of bossSpec!.cores) {
            expect(hybrid.has(coreSpec.lockedSpriteId), `${stageId}: core locked ${coreSpec.lockedSpriteId}`).toBe(true);
            expect(hybrid.has(coreSpec.baySpriteId), `${stageId}: core bay ${coreSpec.baySpriteId}`).toBe(true);
            expect(hybrid.has(coreSpec.exposedSpriteId), `${stageId}: core exposed ${coreSpec.exposedSpriteId}`).toBe(true);
            if (coreSpec.shutter) {
              expect(hybrid.has(coreSpec.shutter.leftSpriteId), `${stageId}: shutter L ${coreSpec.shutter.leftSpriteId}`).toBe(true);
              expect(hybrid.has(coreSpec.shutter.rightSpriteId), `${stageId}: shutter R ${coreSpec.shutter.rightSpriteId}`).toBe(true);
            }
          }
          for (const anim of bossSpec!.animatedLayers) {
            for (const frame of anim.frames) {
              expect(hybrid.has(frame), `${stageId}: boss anim frame ${frame}`).toBe(true);
            }
          }
          for (const scar of bossSpec!.scarLayers) {
            for (const tierSprite of scar.tierSprites) {
              expect(hybrid.has(tierSprite), `${stageId}: boss scar ${tierSprite}`).toBe(true);
            }
          }
        }

        // Core universal sprites remain directly available across every Classic stage
        for (const spriteId of CLASSIC_DIRECT_SPRITE_IDS) {
          expect(hybrid.has(spriteId), `${stageId} (${packId}): ${spriteId} directly in Core + pack`).toBe(true);
        }

        // Every enemyId emitted in stage.segments[0].events resolves cleanly via resolveAvailableEnemySprite
        // and non-heavy enemies NEVER fall back to giant heavy set-pieces
        const scrollSeg = stage.segments[0];
        expect(scrollSeg?.kind, `${stageId} segment 0 is scroll_map`).toBe('scroll_map');
        if (scrollSeg && scrollSeg.kind === 'scroll_map') {
          expect(scrollSeg.events.length, `${stageId} has scroll events`).toBeGreaterThan(0);
          const emittedEnemyIds = new Set<string>();
          for (const ev of scrollSeg.events) {
            emittedEnemyIds.add(ev.enemyId);
            if (ev.linkedTurrets && ev.linkedTurrets.length > 0) {
              emittedEnemyIds.add('enemy_heavy_turret');
            }
          }
          for (const enemyId of emittedEnemyIds) {
            const primary = ENEMY_SPRITES[enemyId]!;
            expect(primary, `${stageId}: ENEMY_SPRITES[${enemyId}]`).toBeDefined();
            const def = ENEMIES[enemyId as keyof typeof ENEMIES];
            expect(def, `${stageId}: ENEMIES[${enemyId}]`).toBeDefined();
            const ground = def.layer === 'ground';
            const resolved = resolveAvailableEnemySprite(hybrid, primary, enemyId, ground);
            expect(hybrid.has(resolved), `${stageId} (${packId}): ${enemyId} -> ${resolved}`).toBe(true);
            if (!GIANT_HEAVY_SET_PIECES.has(primary)) {
              expect(
                GIANT_HEAVY_SET_PIECES.has(resolved),
                `${stageId}: non-heavy ${enemyId} must not fall back to giant heavy ${resolved}`,
              ).toBe(false);
            }
            const turret = ENEMY_SPLIT_TURRETS[enemyId];
            if (turret && CORE_SPRITE_ID_SET.has(turret.id)) {
              expect(hybrid.has(turret.id), `${stageId}: ${enemyId} core split turret ${turret.id}`).toBe(true);
            }
          }
        }

        hybrid.unmountSectorPack();
      }

      // Cross-sector fallback guard: regular/small enemies NEVER fall back to giant heavy set-pieces!
      const coreOnlyAtlas = { has: (id: string): id is SpriteId => CORE_SPRITE_ID_SET.has(id) };
      const regularFallbacks: readonly (readonly [SpriteId, string, boolean, SpriteId])[] = [
        ['enemy_sea_convoy', 'enemy_sea_convoy', true, 'enemy_gunboat'],
        ['enemy_turret_grid_node', 'enemy_turret_grid_node', true, 'enemy_aa_turret'],
        ['enemy_citadel_flak_turret', 'enemy_citadel_flak_turret', true, 'enemy_aa_turret'],
        ['enemy_desert_bunker_closed', 'enemy_desert_shutter_bunker', true, 'enemy_bunker_closed'],
        ['enemy_desert_bunker_open', 'enemy_desert_shutter_bunker', true, 'enemy_bunker_open'],
        ['enemy_coastal_battery', 'enemy_coastal_battery', true, 'enemy_bunker_closed'],
        ['enemy_rail_locomotive', 'enemy_rail_locomotive', true, 'enemy_tank_light'],
        ['enemy_carrier_ace', 'enemy_carrier_ace', false, 'enemy_flank_interceptor'],
        ['enemy_torpedo_bomber', 'enemy_torpedo_bomber', false, 'enemy_heavy_gunship'],
        ['enemy_slag_minelayer', 'enemy_slag_minelayer', false, 'enemy_missile_corvette'],
        ['enemy_dune_skimmer', 'enemy_dune_skimmer', false, 'enemy_fighter_scout'],
      ];
      for (const [primary, enemyId, ground, expectedFallback] of regularFallbacks) {
        const resolved = resolveAvailableEnemySprite(coreOnlyAtlas, primary, enemyId, ground);
        expect(resolved, `${enemyId} fallback`).toBe(expectedFallback);
        expect(GIANT_HEAVY_SET_PIECES.has(resolved), `${enemyId} must not map to giant heavy`).toBe(false);
        expect(CORE_SPRITE_ID_SET.has(resolved), `${enemyId} fallback in Core`).toBe(true);
      }
    } finally {
      hybrid.destroy();
    }
  });

  it('Phase C: PixiRenderer.mountRuntimeResources({ initialSectorId: "classic_s1" }) automatically binds AuthoredTileTerrainField with zero manual setActiveSectorTilemap call', () => {
    const renderer = new PixiRenderer({ latencyMarker: false });
    try {
      renderer.mountRuntimeResources({ initialSectorId: 'classic_s1' });
      expect(renderer.currentSectorId).toBe('classic_s1');
      expect(renderer.getTerrainField()).toBeInstanceOf(AuthoredTileTerrainField);

      // Swapping to another built-in Classic stage also binds its built-in AuthoredTileTerrainField automatically
      renderer.prepareSector('classic_s10', 0);
      expect(renderer.currentSectorId).toBe('classic_s10');
      expect(renderer.getTerrainField()).toBeInstanceOf(AuthoredTileTerrainField);

      // Clearing a custom override via setActiveSectorTilemap(id) restores the built-in Classic AuthoredTileTerrainField
      const customTilemap = CONTENT_REGISTRY.classicSectors!.classic_s1.tilemap!;
      renderer.setActiveSectorTilemap('classic_s10', customTilemap);
      expect(renderer.getTerrainField()).toBeInstanceOf(AuthoredTileTerrainField);
      renderer.setActiveSectorTilemap('classic_s10');
      expect(renderer.getTerrainField()).toBeInstanceOf(AuthoredTileTerrainField);
    } finally {
      renderer.dispose();
    }
  });

  it('Wave 2 Rem-2B P1-2: drawEnemies renders linked mounted turrets (parentEnemyUid >= 0) AFTER parent hulls even when turret occupies a lower pool index', () => {
    const renderer = new PixiRenderer({ latencyMarker: false });
    try {
      renderer.mountRuntimeResources({ initialSectorId: 'classic_s1' });
      const world = createWorldState({
        ...createV07WorldInit({
          contentHash: 1,
          seed: 1,
          mode: 'solo',
          sectorId: 'sec_1_emerald_foothills',
          weapons: ['wpn_spread', null],
          startWeaponLevel: 1,
          initialAutofire: [true, true],
        }),
        sectorIndex: 0,
      });

      // Put linked turret in slot 0 (lower pool index) and its parent landship hull in slot 1 (higher pool index)!
      const turretSlot = world.pools.enemies[0]!;
      const parentSlot = world.pools.enemies[1]!;

      parentSlot.active = true;
      parentSlot.uid = 42;
      parentSlot.enemyId = 'enemy_heavy_landship';
      parentSlot.layer = 'ground';
      parentSlot.bossPartId = null;
      parentSlot.parentEnemyUid = -1;
      parentSlot.x = 135 * FX_SCALE;
      parentSlot.y = 140 * FX_SCALE;
      parentSlot.hpSub = 5000;
      parentSlot.maxHpSub = 5000;

      turretSlot.active = true;
      turretSlot.uid = 43;
      turretSlot.enemyId = 'enemy_heavy_turret';
      turretSlot.layer = 'ground';
      turretSlot.bossPartId = null;
      turretSlot.parentEnemyUid = 42;
      turretSlot.x = 135 * FX_SCALE;
      turretSlot.y = 130 * FX_SCALE;
      turretSlot.hpSub = 1200;
      turretSlot.maxHpSub = 1200;

      const priv = renderer as unknown as {
        atlas: ReturnType<PixiRenderer['getHybridAtlas']>;
        contactShadowPool: { begin(): void; end(): void };
        groundFlashPool: { begin(): void; end(): void };
        airShadowPool: { begin(): void; end(): void };
        groundUnitPool: { used: number; sprites: Sprite[] };
        drawEnemies(w: typeof world, alpha: number, atlas: NonNullable<ReturnType<PixiRenderer['getHybridAtlas']>>): void;
      };
      const atlas = priv.atlas!;
      priv.contactShadowPool.begin();
      priv.groundFlashPool.begin();
      priv.airShadowPool.begin();
      priv.drawEnemies(world, 1, atlas);
      priv.contactShadowPool.end();
      priv.groundFlashPool.end();
      priv.airShadowPool.end();

      expect(priv.groundUnitPool.used).toBe(2);
      // Pass 1 drew parent landship hull first (index 0); Pass 2 drew linked turret ON TOP (index 1)!
      expect(priv.groundUnitPool.sprites[0]!.texture).toBe(atlas.get('enemy_heavy_landship'));
      expect(priv.groundUnitPool.sprites[1]!.texture).toBe(atlas.get('enemy_heavy_turret'));
    } finally {
      renderer.dispose();
    }
  });
});
