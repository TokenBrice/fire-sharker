/**
 * Fire Sharker v0.3 — Headless `LivingWorldSystem`, Semantic Living VFX & Boss 0–119 Tick
 * Chain-Detonation test suite (Wave 1 — WT1C).
 *
 * Pure headless Vitest (zero PixiJS, zero DOM).
 */
import { describe, expect, it } from 'vitest';
import type { EnemyId } from '@content/types';
import {
  BOSS_RESERVED_SLOTS,
  FX_SCALE,
  SCROLL_BASE_FX,
  SECTOR_CLEAR_GRACE_TICKS,
} from '@sim/constants';
import { clearEvents, pushEvent } from '@sim/state/events';
import { allocBossEnemy, allocEnemy, allocEnemyBullet, freeSlot } from '@sim/state/pools';
import { campaignSectorIndexOf, computeStateHash, createWorldState, serializeWorldState, type WorldState } from '@sim/state/world';
import { CONTENT_REGISTRY } from '@content/registry';
import { BIOME_THEMES } from '@render/biomes';
import {
  BOSS_S1_VISUAL_SPEC,
  BOSS_S2_VISUAL_SPEC,
  BOSS_S3_VISUAL_SPEC,
  BOSS_S4_VISUAL_SPEC,
  BOSS_S5_VISUAL_SPEC,
  BOSS_S6_VISUAL_SPEC,
  registerBossVisualSpec,
  resolveBossCoreLightOverride,
  resolveBossPartVisualState,
  resolveBossThrusterTickShift,
  unregisterBossVisualSpec,
  type BossVisualSpec,
} from '@render/bossVisuals';
import { Sector2OceanField } from '@render/terrain/sector2Ocean';
import { Sector3FoundryField } from '@render/terrain/sector3Foundry';
import { CoreStageTileField } from '@render/terrain/stageTiles/coreStageTileField';
import { loadStageTiles } from '@render/terrain/stageTiles/registry';
import { Sector5ArcticField } from '@render/terrain/sector5Arctic';
import { Sector6SkyField } from '@render/terrain/sector6Sky';
import {
  BOSS_CHAIN_BLAST_POINTS,
  BOSS_IMPLOSION_FLASH_CAP,
  BOSS_IMPLOSION_RING_INNER_R,
  BOSS_IMPLOSION_RING_OUTER_R,
  BOSS_LUNGE_WARNING_TICKS,
  BOSS_SHUTTER_ANIM_TICKS,
  CONTRAIL_NODES,
  HUSK_SMOKE_MAX_ALPHA,
  MAX_HUSKS,
  RECOIL_DURATION_TICKS,
  RECOIL_MAX_PX,
  SPLIT_HULK_FADE_END_AGE,
  SPLIT_HULK_FADE_START_AGE,
  TRAIN_CARS,
  TRAIN_TRACK_X,
  computeBossScarTier,
  computeSplitHulkAlpha,
  hasPerEnemyWreck,
  huskKindForEnemyId,
  huskKindForFallbackSize,
  pilotBankIndex,
  quantizeBankIndex,
  shutterBunkerPose,
  wingtipContrails,
} from '@render/livingWorld';
import { PLAYFIELD_H, V03_LIVING } from '@render/palette';
import {
  RAIL_TRACK_1_X,
  Sector1TerrainField,
  worldYToScreenY,
} from '@render/terrain/sectorTerrainField';
import type {
  SurfaceKind,
  TerrainBridgeAnchor,
  TerrainCanopyStamp,
  TerrainSurfaceSampler,
} from '@render/terrain/types';
import { RUNTIME_COLORS, VfxSystem } from '@render/vfx';
import type { SectorId } from '@content/types';
import { createV07WorldInit } from '../sim/bots/campaignBots';

// ─────────────────────────────────────────────────────────────────────────────
// Test Fixtures & Helpers
// ─────────────────────────────────────────────────────────────────────────────

function makeWorld(
  seed = 0x51a7,
  sectorId: SectorId | string = 'sec_1_emerald_foothills',
): WorldState {
  // Terrain-theme-only ids (e.g. `sec_5_frostbound`) are not campaign sectors: launch on S1, then re-point `sectorId`.
  let launchId = sectorId as SectorId;
  try {
    campaignSectorIndexOf(CONTENT_REGISTRY, launchId);
  } catch {
    launchId = 'sec_1_emerald_foothills';
  }
  return createWorldState({
    ...createV07WorldInit({
      contentHash: 0,
      seed: seed,
      mode: 'coop',
      sectorId: launchId,
      weapons: ['wpn_spread', 'wpn_spread'],
      startWeaponLevel: 2,
      initialAutofire: [false, false],
    }),
    sectorId: sectorId as SectorId,
    sectorIndex: sectorId === 'sec_1_emerald_foothills' ? 0 : 1,
  });
}

function deepFreeze<T>(obj: T, seen = new WeakSet<object>()): T {
  if (obj === null || typeof obj !== 'object') return obj;
  if (seen.has(obj as object)) return obj;
  seen.add(obj as object);
  for (const key of Object.keys(obj as Record<string, unknown>)) {
    deepFreeze((obj as Record<string, unknown>)[key], seen);
  }
  return Object.freeze(obj);
}

interface MockSamplerOptions {
  surfaceAt?: (x: number, y: number, scrollPx: number) => SurfaceKind;
  bridges?: TerrainBridgeAnchor[];
  canopies?: TerrainCanopyStamp[];
}

function createMockSampler(opts: MockSamplerOptions = {}): TerrainSurfaceSampler {
  const bridges = opts.bridges ?? [];
  const canopies = opts.canopies ?? [];
  return {
    sampleSurface(x, y, scrollPx): SurfaceKind {
      return opts.surfaceAt ? opts.surfaceAt(x, y, scrollPx) : 'turf';
    },
    findBridgeNear(x, y, scrollPx, padPx = 34): TerrainBridgeAnchor | null {
      for (const b of bridges) {
        const screenY = scrollPx + PLAYFIELD_H - b.worldY;
        const halfW = b.spanW * 0.5 + padPx;
        const halfH = b.spanH * 0.5 + padPx;
        if (Math.abs(x - b.centerX) <= halfW && Math.abs(y - screenY) <= halfH) {
          return b;
        }
      }
      return null;
    },
    queryCanopiesNear(x, y, scrollPx, radiusPx, out): number {
      let n = 0;
      for (const c of canopies) {
        const screenY = scrollPx + PLAYFIELD_H - c.worldY;
        const dx = x - c.x;
        const dy = y - screenY;
        const maxR = radiusPx + c.radius;
        if (dx * dx + dy * dy <= maxR * maxR) {
          out[n++] = c;
        }
      }
      out.length = n;
      return n;
    },
    observeTimeline(): void {
      // no-op
    },
    reset(): void {
      // no-op
    },
  };
}

function spawnGroundUnit(
  world: WorldState,
  enemyId: EnemyId,
  xPx: number,
  yPx: number,
  vxFx = 0,
  vyFx = 0,
): number {
  const idx = allocEnemy(world);
  if (idx === -1) throw new Error('enemy pool full');
  const slot = world.pools.enemies[idx]!;
  slot.enemyId = enemyId;
  slot.layer = 'ground';
  slot.path = 'scroll_ground';
  slot.x = xPx * FX_SCALE;
  slot.y = yPx * FX_SCALE;
  slot.vx = vxFx;
  slot.vy = vyFx;
  slot.hpSub = 5_000;
  slot.maxHpSub = 5_000;
  return idx;
}

function spawnColossus(world: WorldState, xPx = 135, yPx = 90): void {
  const boss = world.boss;
  boss.active = true;
  boss.bossId = 'boss_s1_colossus';
  boss.x = xPx * FX_SCALE;
  boss.y = yPx * FX_SCALE;
  boss.vx = 0;
  boss.vy = 0;
  boss.defeated = false;
  boss.timedOut = false;
  boss.fullDismantled = false;
  boss.totalHardpoints = 4;
  boss.destroyedHardpoints = 0;
  boss.coreHpSub = 560_000;
  boss.coreMaxHpSub = 560_000;

  const partIds = [
    'boss_s1_colossus_turret_fl',
    'boss_s1_colossus_turret_fr',
    'boss_s1_colossus_turret_rl',
    'boss_s1_colossus_turret_rr',
    'boss_s1_colossus_core',
  ] as const;

  for (const id of partIds) {
    const idx = allocBossEnemy(world);
    if (idx === -1) throw new Error('boss pool full');
    const slot = world.pools.enemies[idx]!;
    slot.bossPartId = id;
    slot.layer = 'ground';
    slot.x = boss.x;
    slot.y = boss.y;
    slot.hpSub = id === 'boss_s1_colossus_core' ? 560_000 : 130_000;
    slot.maxHpSub = slot.hpSub;
    if (id === 'boss_s1_colossus_core') boss.coreUid = slot.uid;
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// 1. Deep-Frozen WorldState Immutability & Reset Hygiene
// ─────────────────────────────────────────────────────────────────────────────

describe('LivingWorldSystem read-only immutability & reset safety', () => {
  it('mutates ZERO WorldState properties on a deep-frozen world across events, observeWorld & step', () => {
    const world = makeWorld(42);
    world.tick = 10;
    world.timeline.segmentIndex = 4;
    world.timeline.totalScrollPxFx = 600 * FX_SCALE;
    world.timeline.scrollSpeedFx = SCROLL_BASE_FX;

    // Active ground unit, enemy bullet, moving pilot, active boss
    const enIdx = spawnGroundUnit(world, 'enemy_heavy_tank', 120, 140);
    const enemyUid = world.pools.enemies[enIdx]!.uid;
    const bIdx = allocEnemyBullet(world);
    const b = world.pools.enemyBullets[bIdx]!;
    b.sourceEnemyUid = enemyUid;
    b.x = 120 * FX_SCALE;
    b.y = 140 * FX_SCALE;
    b.vx = 0;
    b.vy = 512;
    b.ordnanceKind = 'none';

    world.players[0].prevX = 100 * FX_SCALE;
    world.players[0].x = 100 * FX_SCALE + world.players[0].combatStats.moveSpeedFx;
    world.players[0].dashTicksRemaining = 5;

    spawnColossus(world, 135, 90);

    const hitEv = pushEvent(world.events, 'enemy_hit', world.tick, 0)!;
    hitEv.xFx = 135 * FX_SCALE;
    hitEv.yFx = 90 * FX_SCALE;
    hitEv.armored = true;
    hitEv.value = world.boss.coreUid;

    const killEv = pushEvent(world.events, 'enemy_destroyed', world.tick, 0)!;
    killEv.xFx = 180 * FX_SCALE;
    killEv.yFx = 160 * FX_SCALE;
    killEv.kind = 'ground';
    killEv.size = 'large';
    killEv.value = 800;

    const hashBefore = computeStateHash(world);
    const serialBefore = JSON.stringify(serializeWorldState(world));
    const eventsBefore = JSON.stringify(world.events);
    const simRngBefore = world.simRng.state;
    const lootRngBefore = world.lootRng.state;

    deepFreeze(world);

    const sampler = createMockSampler({
      bridges: [{ id: 1, worldY: 600 + PLAYFIELD_H - 160, centerX: 180, spanW: 36, spanH: 20, kind: 'road' }],
      canopies: [{ id: 11, worldY: 600 + PLAYFIELD_H - 160, x: 185, radius: 10, variant: 0 }],
    });
    const vfx = new VfxSystem(world.runSeed, {}, sampler);
    const vfxRngBefore = vfx.rng.state;

    vfx.ingestEvents(world.events, world);
    vfx.observeWorld(world);
    for (let t = 0; t < 30; t++) vfx.step();

    expect(vfx.rng.state).not.toBe(vfxRngBefore);
    expect(vfx.living.destroyedBridgeIds.has(1)).toBe(true);
    expect(vfx.living.charredCanopyIds.has(11)).toBe(true);
    expect(vfx.living.recoil.has(enemyUid)).toBe(false); // decayed after 30 steps
    expect(computeStateHash(world)).toBe(hashBefore);
    expect(JSON.stringify(serializeWorldState(world))).toBe(serialBefore);
    expect(JSON.stringify(world.events)).toBe(eventsBefore);
    expect(world.simRng.state).toBe(simRngBefore);
    expect(world.lootRng.state).toBe(lootRngBefore);
  });

  it('auto-resets cleanly when world.tick rewinds (e.g. sortie restart without manual reset)', () => {
    const world = makeWorld(7);
    const sampler = createMockSampler({
      bridges: [{ id: 9, worldY: PLAYFIELD_H - 120, centerX: 90, spanW: 32, spanH: 18, kind: 'road' }],
      canopies: [{ id: 21, worldY: PLAYFIELD_H - 120, x: 92, radius: 8, variant: 0 }],
    });
    const vfx = new VfxSystem(world.runSeed, {}, sampler);

    world.tick = 50;
    world.timeline.segmentIndex = 4;
    const ev = pushEvent(world.events, 'enemy_destroyed', world.tick, 0)!;
    ev.xFx = 90 * FX_SCALE;
    ev.yFx = 120 * FX_SCALE;
    ev.kind = 'ground';
    ev.size = 'large';
    // Also spawn a bullet casing & husk smoke puff so every outer VFX pool is populated before rewind
    const bIdx = allocEnemyBullet(world);
    world.pools.enemyBullets[bIdx]!.sourceEnemyUid = 55;
    world.pools.enemyBullets[bIdx]!.vy = 512;
    vfx.ingestEvents(world.events, world);
    vfx.observeWorld(world);
    for (let t = 0; t < 18; t++) vfx.step();

    expect(vfx.living.activeHuskCount()).toBe(1);
    expect(vfx.living.destroyedBridgeIds.size).toBe(1);
    expect(vfx.living.charredCanopyIds.size).toBe(1);
    expect(vfx.living.train.active).toBe(true);
    expect(vfx.debris.some((d) => d.active)).toBe(true);
    expect(vfx.waterFx.some((w) => w.active)).toBe(true);
    expect(vfx.casings.some((c) => c.active)).toBe(true);
    expect(vfx.smokePuffs.some((p) => p.active)).toBe(true);

    // Rewind tick (checkpoint/restart) without calling vfx.reset()
    clearEvents(world.events);
    world.pools.enemyBullets[bIdx]!.active = false;
    world.tick = 1;
    world.timeline.segmentIndex = 0;
    vfx.observeWorld(world);

    expect(vfx.living.activeHuskCount()).toBe(0);
    expect(vfx.living.destroyedBridgeIds.size).toBe(0);
    expect(vfx.living.charredCanopyIds.size).toBe(0);
    expect(vfx.living.train.active).toBe(false);
    // Outer VFX pools are 100% cleared with zero leaked particles from the previous sortie
    expect(vfx.debris.some((d) => d.active)).toBe(false);
    expect(vfx.waterFx.some((w) => w.active)).toBe(false);
    expect(vfx.casings.some((c) => c.active)).toBe(false);
    expect(vfx.smokePuffs.some((p) => p.active)).toBe(false);
    expect(vfx.explosions.some((e) => e.active)).toBe(false);
    expect(vfx.sparks.some((s) => s.active)).toBe(false);
    expect(vfx.decals.some((d) => d.active)).toBe(false);

    // Also verify automatic full reset when tick rewind is detected during ingestEvents()
    world.tick = 40;
    const ev2 = pushEvent(world.events, 'enemy_destroyed', world.tick, 0)!;
    ev2.xFx = 90 * FX_SCALE;
    ev2.yFx = 120 * FX_SCALE;
    ev2.kind = 'ground';
    ev2.size = 'large';
    vfx.ingestEvents(world.events, world);
    expect(vfx.explosions.some((e) => e.active)).toBe(true);
    expect(vfx.sparks.some((s) => s.active)).toBe(true);

    clearEvents(world.events);
    world.tick = 2;
    vfx.ingestEvents(world.events, world);
    expect(vfx.explosions.some((e) => e.active)).toBe(false);
    expect(vfx.sparks.some((s) => s.active)).toBe(false);
    expect(vfx.debris.some((d) => d.active)).toBe(false);
    expect(vfx.waterFx.some((w) => w.active)).toBe(false);
    expect(vfx.living.activeHuskCount()).toBe(0);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// 2. Exact Settled-Slot Ground Husk Matching & Dedicated 48-Slot Ring Buffer
// ─────────────────────────────────────────────────────────────────────────────

describe('Exact settled-slot ground husk matching & water routing', () => {
  it('maps every ground EnemyId and fallback size to its semantic HuskKind', () => {
    expect(huskKindForEnemyId('enemy_infantry_squad')).toBe('none');
    expect(huskKindForEnemyId('enemy_light_tank')).toBe('husk_tank_light');
    expect(huskKindForEnemyId('enemy_heavy_tank')).toBe('husk_tank_heavy');
    expect(huskKindForEnemyId('enemy_aa_turret')).toBe('husk_bunker');
    expect(huskKindForEnemyId('enemy_shutter_bunker')).toBe('husk_bunker');
    expect(huskKindForEnemyId('enemy_fuel_depot')).toBe('husk_depot');
    expect(huskKindForEnemyId('enemy_bomb_depot')).toBe('husk_depot');
    expect(huskKindForEnemyId('enemy_supply_convoy_truck')).toBe('husk_convoy');

    expect(huskKindForFallbackSize('small')).toBe('none');
    expect(huskKindForFallbackSize('medium')).toBe('husk_tank_light');
    expect(huskKindForFallbackSize('large')).toBe('husk_tank_heavy');
  });

  it('matches exact moved fixed-point coordinates for simultaneous adjacent kills and consumes each slot once', () => {
    const world = makeWorld(11);
    world.tick = 1;
    world.timeline.scrollSpeedFx = SCROLL_BASE_FX;
    const vfx = new VfxSystem(world.runSeed);

    const convoyIdx = spawnGroundUnit(world, 'enemy_supply_convoy_truck', 140, 120, 48, 0);
    const depotIdx = spawnGroundUnit(world, 'enemy_fuel_depot', 141, 120, 0, 0);
    const aaIdx = spawnGroundUnit(world, 'enemy_aa_turret', 100, 150, 0, 0);
    const infantryIdx = spawnGroundUnit(world, 'enemy_infantry_squad', 80, 150, 32, 0);

    // Tick 1 observation caches all 4 ground slots
    vfx.observeWorld(world);

    // Tick 2: sim moves all 4 by (vx, scrollSpeedFx) and kills them on the same tick
    world.tick = 2;
    world.timeline.totalScrollPxFx += SCROLL_BASE_FX;
    clearEvents(world.events);

    const kills: readonly [number, 'small' | 'medium' | 'large'][] = [
      [convoyIdx, 'large'],
      [depotIdx, 'large'],
      [aaIdx, 'medium'],
      [infantryIdx, 'small'],
    ];

    for (const [idx, size] of kills) {
      const slot = world.pools.enemies[idx]!;
      slot.x += slot.vx;
      slot.y += SCROLL_BASE_FX;
      const ev = pushEvent(world.events, 'enemy_destroyed', world.tick, 0)!;
      ev.xFx = slot.x;
      ev.yFx = slot.y;
      ev.kind = 'ground';
      ev.size = size;
      freeSlot(world.pools.enemies, idx);
    }

    vfx.ingestEvents(world.events, world);
    vfx.observeWorld(world);

    const activeHusks = vfx.living.husks.filter((h) => h.active);
    // Infantry produces 'none' (crater only), so exactly 3 husks: convoy, depot, bunker!
    expect(activeHusks.map((h) => h.kind)).toEqual(['husk_convoy', 'husk_depot', 'husk_bunker']);
    // All 4 ground kills still got crater decals on dry turf
    expect(vfx.decals.filter((d) => d.active)).toHaveLength(4);
  });

  it('falls back by e.size on same-tick spawn+kill and ignores ordnance intercepts (kind === "")', () => {
    const world = makeWorld(12);
    world.tick = 5;
    const vfx = new VfxSystem(world.runSeed);
    vfx.observeWorld(world);

    world.tick = 6;
    clearEvents(world.events);

    // Same-tick spawn+kill ground medium (never cached on tick 5)
    const gMed = pushEvent(world.events, 'enemy_destroyed', world.tick, 0)!;
    gMed.xFx = 110 * FX_SCALE;
    gMed.yFx = 130 * FX_SCALE;
    gMed.kind = 'ground';
    gMed.size = 'medium';

    // Same-tick spawn+kill ground small (infantry -> 'none')
    const gSm = pushEvent(world.events, 'enemy_destroyed', world.tick, 0)!;
    gSm.xFx = 120 * FX_SCALE;
    gSm.yFx = 130 * FX_SCALE;
    gSm.kind = 'ground';
    gSm.size = 'small';

    // Ordnance intercept (`kind === ''`): must NOT spawn husk or crater
    const ord = pushEvent(world.events, 'enemy_destroyed', world.tick, 0)!;
    ord.xFx = 150 * FX_SCALE;
    ord.yFx = 130 * FX_SCALE;
    ord.kind = '';
    ord.size = 'large';

    vfx.ingestEvents(world.events, world);

    const husks = vfx.living.husks.filter((h) => h.active);
    expect(husks).toHaveLength(1);
    expect(husks[0]!.kind).toBe('husk_tank_light');
    // Only the 2 ground kills leave craters, never the ordnance intercept
    expect(vfx.decals.filter((d) => d.active)).toHaveLength(2);
  });

  it('matches exact spawn-tick ground kills via newly inactive freeSlot() metadata (AA turret -> husk_bunker, fuel depot -> husk_depot)', () => {
    const world = makeWorld(120);
    world.tick = 5;
    const vfx = new VfxSystem(world.runSeed);
    vfx.observeWorld(world);

    // Tick 6: spawn & kill enemy_aa_turret (medium) and enemy_fuel_depot (large) on the SAME tick!
    // Neither was cached on tick 5, yet freeSlot() retains enemyId, uid, x, y, layer.
    world.tick = 6;
    clearEvents(world.events);

    const aaIdx = spawnGroundUnit(world, 'enemy_aa_turret', 100, 140);
    const depotIdx = spawnGroundUnit(world, 'enemy_fuel_depot', 100, 140); // same coords to verify once-per-UID consumption
    const aaSlot = world.pools.enemies[aaIdx]!;
    const depotSlot = world.pools.enemies[depotIdx]!;

    const aaEv = pushEvent(world.events, 'enemy_destroyed', world.tick, 0)!;
    aaEv.xFx = aaSlot.x;
    aaEv.yFx = aaSlot.y;
    aaEv.kind = 'ground';
    aaEv.size = 'medium';
    freeSlot(world.pools.enemies, aaIdx);

    const depotEv = pushEvent(world.events, 'enemy_destroyed', world.tick, 0)!;
    depotEv.xFx = depotSlot.x;
    depotEv.yFx = depotSlot.y;
    depotEv.kind = 'ground';
    depotEv.size = 'large';
    freeSlot(world.pools.enemies, depotIdx);

    vfx.ingestEvents(world.events, world);
    vfx.observeWorld(world);

    const husks = vfx.living.husks.filter((h) => h.active);
    expect(husks.map((h) => h.kind)).toEqual(['husk_bunker', 'husk_depot']);
    expect(husks.map((h) => h.kind)).not.toContain('husk_tank_light');
    expect(husks.map((h) => h.kind)).not.toContain('husk_tank_heavy');
  });

  it('stores charred husks in a dedicated 48-slot ring buffer never evicted by craters and emits dark smoke <= 0.70 alpha (v0.8)', () => {
    const world = makeWorld(13);
    world.tick = 1;
    const vfx = new VfxSystem(world.runSeed);

    // Spawn 5 charred husks via ground kills
    for (let i = 0; i < 5; i++) {
      clearEvents(world.events);
      const ev = pushEvent(world.events, 'enemy_destroyed', world.tick, 0)!;
      ev.xFx = (80 + i * 20) * FX_SCALE;
      ev.yFx = 120 * FX_SCALE;
      ev.kind = 'ground';
      ev.size = 'large';
      vfx.ingestEvents(world.events, world);
    }
    expect(vfx.living.activeHuskCount()).toBe(5);

    // Flood decals with 100 craters — husks must NEVER be evicted!
    for (let i = 0; i < 100; i++) {
      vfx.spawnDecal('crater_lg', 50 + (i % 150), 100, 0);
    }
    expect(vfx.living.activeHuskCount()).toBe(5);
    expect(vfx.living.husks).toHaveLength(MAX_HUSKS);

    // Step enough ticks for husks to emit lazy dark smoke, verifying alpha <= 0.70 (v0.8 §4 cap)
    expect(HUSK_SMOKE_MAX_ALPHA).toBeLessThanOrEqual(0.7);
    for (let t = 0; t < 24; t++) vfx.step();
    const smoke = vfx.smokePuffs.filter((s) => s.active);
    expect(smoke.length).toBeGreaterThan(0);
    for (const puff of smoke) {
      expect(puff.alpha).toBeLessThanOrEqual(HUSK_SMOKE_MAX_ALPHA);
    }
  });

  it('spawns cyan-grey water geyser + concentric ripple instead of crater/husk over water when biome.waterKillGeysers is true', () => {
    const waterSampler = createMockSampler({ surfaceAt: () => 'water' });

    // Sector 1 (`emerald_foothills`): waterKillGeysers === true
    const w1 = makeWorld(14, 'sec_1_emerald_foothills');
    const vfx1 = new VfxSystem(w1.runSeed, {}, waterSampler);
    const ev1 = pushEvent(w1.events, 'enemy_destroyed', w1.tick, 0)!;
    ev1.xFx = 30 * FX_SCALE;
    ev1.yFx = 160 * FX_SCALE;
    ev1.kind = 'ground';
    ev1.size = 'large';
    vfx1.ingestEvents(w1.events, w1);

    // Over water: 0 land craters, 0 husks, + floating oil/water slick decal + geyser + concentric ripple
    expect(vfx1.decals.filter((d) => d.active && !d.isWater)).toHaveLength(0);
    expect(vfx1.decals.filter((d) => d.active && d.isWater)).toHaveLength(1);
    expect(vfx1.living.activeHuskCount()).toBe(0);
    const wfx1 = vfx1.waterFx.filter((w) => w.active);
    expect(wfx1.some((w) => w.kind === 'geyser')).toBe(true);
    expect(wfx1.some((w) => w.kind === 'ripple')).toBe(true);
    for (const w of wfx1) {
      expect(w.color).toBe(V03_LIVING.geyserMid);
      expect(w.foamColor).toBe(V03_LIVING.geyserFoam);
    }

    // Sector 2 (`ocean_fleet`): waterKillGeysers === true -> spawns geyser + ripple, still no crater/husk
    const w2 = makeWorld(14, 'sec_2_azure_armada');
    const vfx2 = new VfxSystem(w2.runSeed, {}, waterSampler);
    const ev2 = pushEvent(w2.events, 'enemy_destroyed', w2.tick, 0)!;
    ev2.xFx = 30 * FX_SCALE;
    ev2.yFx = 160 * FX_SCALE;
    ev2.kind = 'ground';
    ev2.size = 'large';
    vfx2.ingestEvents(w2.events, w2);

    expect(vfx2.decals.filter((d) => d.active && !d.isWater)).toHaveLength(0);
    expect(vfx2.decals.filter((d) => d.active && d.isWater)).toHaveLength(1);
    expect(vfx2.living.activeHuskCount()).toBe(0);
    expect(vfx2.waterFx.filter((w) => w.active).some((w) => w.kind === 'geyser')).toBe(true);

    // Sector 3 (`iron_rail`): v0.8 always emits water geyser + ripple + oil slick over water, still 0 craters/husks
    const w3 = makeWorld(15, 'sec_3_foundry_rail');
    const vfx3 = new VfxSystem(w3.runSeed, {}, waterSampler);
    const ev3 = pushEvent(w3.events, 'enemy_destroyed', w3.tick, 0)!;
    ev3.xFx = 30 * FX_SCALE;
    ev3.yFx = 160 * FX_SCALE;
    ev3.kind = 'ground';
    ev3.size = 'large';
    vfx3.ingestEvents(w3.events, w3);

    expect(vfx3.decals.filter((d) => d.active && !d.isWater)).toHaveLength(0);
    expect(vfx3.decals.filter((d) => d.active && d.isWater)).toHaveLength(1);
    expect(vfx3.living.activeHuskCount()).toBe(0);
    expect(vfx3.waterFx.filter((w) => w.active).some((w) => w.kind === 'geyser')).toBe(true);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// 3. Slot-UID Recoil, Amber Muzzle Flashes, Dark-Brass Casings & Ricochet Sparks
// ─────────────────────────────────────────────────────────────────────────────

describe('Slot-indexed bullet recoil, muzzle flashes, brass casings & armored ricochet', () => {
  it('deduplicates multi-bullet curtains per sourceEnemyUid, skips core/ordnance/uid<=0, and decays 4px over 6 ticks', () => {
    const world = makeWorld(20);
    world.tick = 1;
    world.boss.coreUid = 999;
    const vfx = new VfxSystem(world.runSeed);

    // 5-bullet curtain fired downward from enemy uid 42
    for (let i = 0; i < 5; i++) {
      const idx = allocEnemyBullet(world);
      const b = world.pools.enemyBullets[idx]!;
      b.sourceEnemyUid = 42;
      b.x = 135 * FX_SCALE;
      b.y = 100 * FX_SCALE;
      b.vx = (i - 2) * 80; // symmetric around 0 -> average vx = 0
      b.vy = 512;
      b.ordnanceKind = 'none';
    }
    // Boss core bullet -> MUST skip
    const coreIdx = allocEnemyBullet(world);
    world.pools.enemyBullets[coreIdx]!.sourceEnemyUid = 999;
    world.pools.enemyBullets[coreIdx]!.vy = 512;
    // Ordnance missile -> MUST skip
    const ordIdx = allocEnemyBullet(world);
    world.pools.enemyBullets[ordIdx]!.sourceEnemyUid = 77;
    world.pools.enemyBullets[ordIdx]!.ordnanceKind = 'missile';
    world.pools.enemyBullets[ordIdx]!.vy = 512;
    // No-source bullet (uid <= 0) -> MUST skip
    const unkIdx = allocEnemyBullet(world);
    world.pools.enemyBullets[unkIdx]!.sourceEnemyUid = -1;
    world.pools.enemyBullets[unkIdx]!.vy = 512;

    vfx.observeWorld(world);

    expect(vfx.living.recoil.size).toBe(1);
    const rec = vfx.living.recoil.get(42)!;
    expect(rec).toBeDefined();
    expect(rec.offsetX).toBeCloseTo(0, 6);
    expect(rec.offsetY).toBeCloseTo(-RECOIL_MAX_PX, 6); // opposite downward velocity
    expect(rec.remainingTicks).toBe(RECOIL_DURATION_TICKS);

    // Exactly ONE <= 4-tick amber muzzle flash for the 5-bullet curtain
    const muzzles = vfx.enemyMuzzles.filter((m) => m.active);
    expect(muzzles).toHaveLength(1);
    expect(muzzles[0]!.maxTicks).toBeLessThanOrEqual(4);

    // 1–2 dark-brass casings for the curtain (not 5–10!)
    const casings = vfx.casings.filter((c) => c.active);
    expect(casings.length).toBeGreaterThanOrEqual(1);
    expect(casings.length).toBeLessThanOrEqual(2);
    for (const c of casings) {
      expect([V03_LIVING.casingDark, V03_LIVING.casingMid, V03_LIVING.casingGlint]).toContain(c.color);
    }

    // Recoil decays monotonically to 0 over 6 ticks
    for (let t = 1; t < RECOIL_DURATION_TICKS; t++) {
      vfx.step();
      expect(Math.abs(vfx.living.getRecoilOffset(42).y)).toBeCloseTo(
        RECOIL_MAX_PX * ((RECOIL_DURATION_TICKS - t) / RECOIL_DURATION_TICKS),
        6,
      );
    }
    vfx.step();
    expect(vfx.living.recoil.has(42)).toBe(false);
    expect(vfx.living.getRecoilOffset(42)).toEqual({ x: 0, y: 0 });
  });

  it('keeps firing recoil & casings cleanly after sortie restart (nextUid reset to 1) and slot recycling', () => {
    const vfx = new VfxSystem(21);

    // Sortie 1: bullet uid=1 in slot 0
    const w1 = makeWorld(21);
    w1.tick = 10;
    const i1 = allocEnemyBullet(w1);
    w1.pools.enemyBullets[i1]!.uid = 1;
    w1.pools.enemyBullets[i1]!.sourceEnemyUid = 50;
    w1.pools.enemyBullets[i1]!.vx = 0;
    w1.pools.enemyBullets[i1]!.vy = 512;
    vfx.observeWorld(w1);
    expect(vfx.living.recoil.has(50)).toBe(true);

    // Recycle same slot 0 directly with a new uid=2 while still active
    w1.tick = 11;
    for (let t = 0; t < 6; t++) vfx.step();
    w1.pools.enemyBullets[i1]!.uid = 2;
    w1.pools.enemyBullets[i1]!.sourceEnemyUid = 50;
    vfx.observeWorld(w1);
    expect(vfx.living.recoil.has(50)).toBe(true);

    // Sortie 2 restart: nextUid resets to 1, tick resets to 1, slot 0 gets uid=1 again!
    const w2 = makeWorld(21);
    w2.tick = 1;
    const i2 = allocEnemyBullet(w2);
    w2.pools.enemyBullets[i2]!.uid = 1;
    w2.pools.enemyBullets[i2]!.sourceEnemyUid = 60;
    w2.pools.enemyBullets[i2]!.vx = 512;
    w2.pools.enemyBullets[i2]!.vy = 0;
    vfx.observeWorld(w2);

    expect(vfx.living.recoil.has(60)).toBe(true);
    expect(vfx.living.getRecoilOffset(60).x).toBeCloseTo(-RECOIL_MAX_PX, 6);
    expect(vfx.casings.filter((c) => c.active).length).toBeGreaterThanOrEqual(1);
  });

  it('emits metallic ricochet sparks when enemy_hit has armored === true', () => {
    const world = makeWorld(22);
    const vfx = new VfxSystem(world.runSeed);
    const ev = pushEvent(world.events, 'enemy_hit', world.tick, 0)!;
    ev.xFx = 135 * FX_SCALE;
    ev.yFx = 90 * FX_SCALE;
    ev.weapon = 'wpn_spread';
    ev.armored = true;
    ev.value = 500;
    vfx.ingestEvents(world.events, world);

    const sparks = vfx.sparks.filter((s) => s.active);
    expect(sparks.length).toBeGreaterThanOrEqual(2);
    for (const s of sparks) {
      expect([RUNTIME_COLORS.ricochetSpark.color, RUNTIME_COLORS.ricochetHot.color]).toContain(s.color);
    }
  });

  it('cleanly seeds existing mid-battle bullets (ageTicks > 1) on first attach without fake muzzle/casings while preserving fresh shots (ageTicks <= 1)', () => {
    const world = makeWorld(23);
    world.tick = 150;

    // Old in-flight bullets from earlier ticks (ageTicks > 1)
    const oldIdx = allocEnemyBullet(world);
    const oldB = world.pools.enemyBullets[oldIdx]!;
    oldB.sourceEnemyUid = 81;
    oldB.x = 120 * FX_SCALE;
    oldB.y = 140 * FX_SCALE;
    oldB.vy = 512;
    oldB.ageTicks = 12;

    // Fresh shot fired on the attach tick (ageTicks <= 1)
    const freshIdx = allocEnemyBullet(world);
    const freshB = world.pools.enemyBullets[freshIdx]!;
    freshB.sourceEnemyUid = 82;
    freshB.x = 160 * FX_SCALE;
    freshB.y = 110 * FX_SCALE;
    freshB.vy = 512;
    freshB.ageTicks = 1;

    const vfx = new VfxSystem(world.runSeed);
    vfx.observeWorld(world);

    // Old bullet must NOT emit recoil/muzzle/casings; fresh shot MUST!
    expect(vfx.living.recoil.has(81)).toBe(false);
    expect(vfx.living.recoil.has(82)).toBe(true);
    expect(vfx.enemyMuzzles.filter((m) => m.active)).toHaveLength(1);
    expect(vfx.casings.filter((c) => c.active).length).toBeGreaterThanOrEqual(1);

    // When attaching to a world with ONLY old bullets (ageTicks > 1), zero fake recoil/muzzle/casings emit
    world.pools.enemyBullets[freshIdx]!.active = false;
    const vfxOldOnly = new VfxSystem(world.runSeed);
    vfxOldOnly.observeWorld(world);
    expect(vfxOldOnly.living.recoil.size).toBe(0);
    expect(vfxOldOnly.enemyMuzzles.filter((m) => m.active)).toHaveLength(0);
    expect(vfxOldOnly.casings.filter((c) => c.active)).toHaveLength(0);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// 4. Symmetric Shutter Bunker Pose Helper
// ─────────────────────────────────────────────────────────────────────────────

describe('shutterBunkerPose', () => {
  it('guards undefined/NaN and is symmetric around 0 / 180 across 0..180', () => {
    expect(shutterBunkerPose(undefined)).toBe('closed');
    expect(shutterBunkerPose(Number.NaN)).toBe('closed');

    for (let t = 0; t <= 180; t++) {
      const expected = t <= 24 || t >= 164 ? 'open' : t <= 38 || t >= 150 ? 'half' : 'closed';
      expect(shutterBunkerPose(t), `timer=${t}`).toBe(expected);
    }
    // Boundary checks
    expect(shutterBunkerPose(24)).toBe('open');
    expect(shutterBunkerPose(25)).toBe('half');
    expect(shutterBunkerPose(38)).toBe('half');
    expect(shutterBunkerPose(39)).toBe('closed');
    expect(shutterBunkerPose(149)).toBe('closed');
    expect(shutterBunkerPose(150)).toBe('half');
    expect(shutterBunkerPose(163)).toBe('half');
    expect(shutterBunkerPose(164)).toBe('open');
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// 5. Destructible Bridges, Charred Pines, Off-Screen Pruning & Freight Train
// ─────────────────────────────────────────────────────────────────────────────

describe('Destructible bridges, charred canopies, off-screen pruning & freight train', () => {
  it('emits girder debris once for a visible S5 truss, never for an offscreen or suppressed anchor', () => {
    const world = makeWorld(203, 'sec_5_frostbound_perimeter');
    const bridge: TerrainBridgeAnchor = { id: 1, worldY: PLAYFIELD_H + 12, centerX: 135, spanW: 40, spanH: 20, kind: 'ice_truss' };
    let visible = true;
    const sampler = createMockSampler({ bridges: [bridge] });
    const field = {
      ...sampler,
      findBridgeNear(x: number, y: number, scroll: number, pad?: number) {
        return visible ? sampler.findBridgeNear(x, y, scroll, pad) : null;
      },
    };
    const vfx = new VfxSystem(world.runSeed, {}, field);
    const bomb = (scroll: number) => vfx.living.handleBombBlast(135, 10, scroll, world);
    bomb(0);
    visible = false;
    bomb(22);
    expect(vfx.living.destroyedBridgeIds.size).toBe(0);
    visible = true;
    bomb(22);
    bomb(22);
    const debris = vfx.debris.filter((d) => d.active && d.kind === 'girder');
    expect(debris).toHaveLength(4);
    expect(debris.every((d) => d.y >= 6 && d.y <= 14)).toBe(true);
  });

  it('collapses intact bridges (4 girders + twin water geysers & ripples), chars canopies within 24px, and prunes off-screen', () => {
    const scroll0 = 400;
    const bridgeWorldY = scroll0 + PLAYFIELD_H - 180; // screenY = 180
    const nearCanopyWorldY = scroll0 + PLAYFIELD_H - 170; // screenY = 170 (10px away)
    const farCanopyWorldY = scroll0 + PLAYFIELD_H - 100; // screenY = 100 (80px away)

    const sampler = createMockSampler({
      bridges: [{ id: 101, worldY: bridgeWorldY, centerX: 40, spanW: 36, spanH: 18, kind: 'road' }],
      canopies: [
        { id: 201, worldY: nearCanopyWorldY, x: 46, radius: 8, variant: 0 },
        { id: 202, worldY: farCanopyWorldY, x: 200, radius: 8, variant: 1 },
      ],
    });

    const world = makeWorld(30);
    world.tick = 1;
    world.timeline.totalScrollPxFx = scroll0 * FX_SCALE;
    const vfx = new VfxSystem(world.runSeed, {}, sampler);

    const ev = pushEvent(world.events, 'enemy_destroyed', world.tick, 0)!;
    ev.xFx = 52 * FX_SCALE; // within 34px pad of bridge at x=40
    ev.yFx = 180 * FX_SCALE;
    ev.kind = 'ground';
    ev.size = 'large';
    vfx.ingestEvents(world.events, world);

    expect(vfx.living.destroyedBridgeIds.has(101)).toBe(true);
    expect(vfx.living.charredCanopyIds.has(201)).toBe(true);
    expect(vfx.living.charredCanopyIds.has(202)).toBe(false);

    // 4 spinning steel bridge girders + 1 large-kill debris girder shard + twin geysers + twin concentric ripples
    const girders = vfx.debris.filter((d) => d.active && d.kind === 'girder');
    expect(girders).toHaveLength(5);
    expect(vfx.waterFx.filter((w) => w.active && w.kind === 'geyser')).toHaveLength(2);
    expect(vfx.waterFx.filter((w) => w.active && w.kind === 'ripple')).toHaveLength(2);

    // Second blast near the already-collapsed bridge does NOT spawn duplicate girders
    clearEvents(world.events);
    const bomb = pushEvent(world.events, 'bomb_detonated', world.tick, 0)!;
    bomb.xFx = 40 * FX_SCALE;
    bomb.yFx = 180 * FX_SCALE;
    vfx.ingestEvents(world.events, world);
    expect(vfx.debris.filter((d) => d.active && d.kind === 'girder')).toHaveLength(5);

    // Still retained at scrollPx = bridgeWorldY + 119 (not yet < scrollPx - 120)
    world.tick = 2;
    world.timeline.totalScrollPxFx = (bridgeWorldY + 119) * FX_SCALE;
    vfx.observeWorld(world);
    expect(vfx.living.destroyedBridgeIds.has(101)).toBe(true);
    expect(vfx.living.charredCanopyIds.has(201)).toBe(true);

    // Pruned once worldY < scrollPx - 120
    world.tick = 3;
    world.timeline.totalScrollPxFx = (nearCanopyWorldY + 125) * FX_SCALE;
    vfx.observeWorld(world);
    expect(vfx.living.destroyedBridgeIds.has(101)).toBe(false);
    expect(vfx.living.charredCanopyIds.has(201)).toBe(false);
  });

  it('drives the decorative Armored Freight Train in Sector 1 Seg 5–6 and emits gentle locomotive steam puffs', () => {
    const world = makeWorld(31);
    const vfx = new VfxSystem(world.runSeed);

    world.tick = 1;
    world.timeline.segmentIndex = 4; // Seg 5 rail corridor
    world.timeline.totalScrollPxFx = 1_500 * FX_SCALE;
    vfx.observeWorld(world);

    expect(vfx.living.train.active).toBe(true);
    expect(vfx.living.train.cars).toBe(TRAIN_CARS);
    expect(vfx.living.train.x).toBeGreaterThanOrEqual(212);
    expect(vfx.living.train.x).toBeLessThanOrEqual(232);

    // Advance across enough ticks for train to roll onto screen and emit steam puffs
    let sawSteam = false;
    for (let t = 2; t <= 120; t++) {
      world.tick = t;
      world.timeline.totalScrollPxFx += SCROLL_BASE_FX;
      vfx.observeWorld(world);
      vfx.step();
      if (vfx.smokePuffs.some((p) => p.active && p.color === V03_LIVING.steamMid)) {
        sawSteam = true;
      }
    }
    expect(sawSteam).toBe(true);
    expect(vfx.living.train.steamPhase).toBeGreaterThan(0);

    // Entering boss segment cleanly deactivates train
    world.tick = 121;
    world.timeline.segmentIndex = 7;
    world.timeline.isBossSegment = true;
    vfx.observeWorld(world);
    expect(vfx.living.train.active).toBe(false);
  });

  it('syncs collapsed bridge IDs to Sector1TerrainField so kills over collapsed bridge spawn water geysers instead of floating craters/husks', () => {
    const field = new Sector1TerrainField('sec_1_emerald_foothills');
    const world = makeWorld(32);
    world.tick = 1;
    // Bridge slot 0 is at worldY = 390; place it at screenY = 180 -> scrollPx = 210
    const scrollPx = 210;
    world.timeline.totalScrollPxFx = scrollPx * FX_SCALE;
    const vfx = new VfxSystem(world.runSeed, {}, field);
    vfx.observeWorld(world);

    const bridges: TerrainBridgeAnchor[] = [];
    field.queryBridgesInWorldYRange(scrollPx, scrollPx + PLAYFIELD_H, bridges);
    expect(bridges.length).toBeGreaterThanOrEqual(1);
    const bridge = bridges[0]!;
    const bridgeScreenY = worldYToScreenY(bridge.worldY, scrollPx);

    // Intact bridge samples as 'bridge'
    expect(field.sampleSurface(bridge.centerX, bridgeScreenY, scrollPx)).toBe('bridge');

    // First kill on the bank collapses the bridge and syncs destroyedBridgeIds into Sector1TerrainField
    world.tick = 2;
    clearEvents(world.events);
    const bankKill = pushEvent(world.events, 'enemy_destroyed', world.tick, 0)!;
    bankKill.xFx = (bridge.centerX + bridge.spanW * 0.5 + 8) * FX_SCALE;
    bankKill.yFx = bridgeScreenY * FX_SCALE;
    bankKill.kind = 'ground';
    bankKill.size = 'large';
    vfx.ingestEvents(world.events, world);

    expect(vfx.living.destroyedBridgeIds.has(bridge.id)).toBe(true);
    expect(field.sampleSurface(bridge.centerX, bridgeScreenY, scrollPx)).toBe('water');
    expect(field.sampleSurface(bridge.centerX - bridge.spanW * 0.5 + 2, bridgeScreenY, scrollPx)).toBe('bridge');

    const husksBefore = vfx.living.activeHuskCount();
    const landDecalsBefore = vfx.decals.filter((d) => d.active && !d.isWater).length;
    const waterDecalsBefore = vfx.decals.filter((d) => d.active && d.isWater).length;
    const geysersBefore = vfx.waterFx.filter((w) => w.active && w.kind === 'geyser').length;

    // Subsequent kill right over the collapsed central channel produces water geyser + slick and ZERO floating land crater/husk
    world.tick = 3;
    clearEvents(world.events);
    const chasmKill = pushEvent(world.events, 'enemy_destroyed', world.tick, 0)!;
    chasmKill.xFx = bridge.centerX * FX_SCALE;
    chasmKill.yFx = bridgeScreenY * FX_SCALE;
    chasmKill.kind = 'ground';
    chasmKill.size = 'large';
    vfx.ingestEvents(world.events, world);

    expect(vfx.living.activeHuskCount()).toBe(husksBefore);
    expect(vfx.decals.filter((d) => d.active && !d.isWater)).toHaveLength(landDecalsBefore);
    expect(vfx.decals.filter((d) => d.active && d.isWater)).toHaveLength(waterDecalsBefore + 1);
    expect(vfx.waterFx.filter((w) => w.active && w.kind === 'geyser').length).toBeGreaterThan(geysersBefore);
  });

  it('aligns Freight Train onto Track 1 (x = 220) inside the established Seg 5–6 rail corridor so sampleSurface is always rail', () => {
    expect(TRAIN_TRACK_X).toBe(RAIL_TRACK_1_X);
    expect(TRAIN_TRACK_X).toBe(220);

    const field = new Sector1TerrainField('sec_1_emerald_foothills');
    const world = makeWorld(33);
    const vfx = new VfxSystem(world.runSeed, {}, field);

    // Progress cleanly through Seg 1 -> Seg 4
    const preSteps: readonly [number, number][] = [
      [0, 0],
      [1, 720],
      [2, 1_300],
      [3, 1_900],
    ];
    for (let i = 0; i < preSteps.length; i++) {
      const [seg, sc] = preSteps[i]!;
      world.tick = i + 1;
      world.timeline.segmentIndex = seg;
      world.timeline.totalScrollPxFx = sc * FX_SCALE;
      vfx.observeWorld(world);
    }
    expect(vfx.living.train.active).toBe(false);

    // Enter Seg 5 (segmentIndex = 4) and scroll 700 ticks across Seg 5 & Seg 6
    let scrollPx = 2_400;
    let sawOnScreen = false;
    let sawSteam = false;
    for (let t = 0; t < 700; t++) {
      world.tick = 10 + t;
      world.timeline.segmentIndex = t < 450 ? 4 : 5;
      scrollPx += 1;
      world.timeline.totalScrollPxFx = scrollPx * FX_SCALE;
      vfx.observeWorld(world);
      vfx.step();

      if (vfx.living.train.active) {
        const screenY = worldYToScreenY(vfx.living.train.worldY, scrollPx);
        expect(vfx.living.train.x).toBe(RAIL_TRACK_1_X);
        expect(field.sampleSurface(vfx.living.train.x, screenY, scrollPx)).toBe('rail');
        if (screenY >= 0 && screenY <= PLAYFIELD_H) {
          sawOnScreen = true;
        }
      }
      if (vfx.smokePuffs.some((p) => p.active && p.color === V03_LIVING.steamMid)) {
        sawSteam = true;
      }
    }

    expect(sawOnScreen).toBe(true);
    expect(sawSteam).toBe(true);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// 6. 5-Angle Pilot Banking Smoother + Wingtip Contrail Ring Buffers
// ─────────────────────────────────────────────────────────────────────────────

describe('Pilot banking smoother & wingtip contrail ring buffers', () => {
  it('enforces 0.15 hysteresis and reaches {-2, -1, 0, +1, +2} cleanly', () => {
    // Enter +1 at 0.22 + 0.075 = 0.295, stay +1 down to 0.146, drop back to 0 at 0.145
    expect(quantizeBankIndex(0.29, 0)).toBe(0);
    expect(quantizeBankIndex(0.3, 0)).toBe(1);
    expect(quantizeBankIndex(0.2, 1)).toBe(1); // inside 0.15 hysteresis deadband
    expect(quantizeBankIndex(0.14, 1)).toBe(0);

    // Enter +2 at 0.62 + 0.075 = 0.695, stay +2 down to 0.55, drop to +1 at 0.54
    expect(quantizeBankIndex(0.69, 1)).toBe(1);
    expect(quantizeBankIndex(0.7, 1)).toBe(2);
    expect(quantizeBankIndex(0.56, 2)).toBe(2);
    expect(quantizeBankIndex(0.54, 2)).toBe(1);

    // Symmetric negative
    expect(quantizeBankIndex(-0.3, 0)).toBe(-1);
    expect(quantizeBankIndex(-0.7, -1)).toBe(-2);
    expect(quantizeBankIndex(-0.56, -2)).toBe(-2);
  });

  it('smooths pilot lateral movement and emits zero-GC 14-node contrails when banking hard or dashing', () => {
    const world = makeWorld(40);
    const vfx = new VfxSystem(world.runSeed);
    const p0 = world.players[0];

    // Hard right movement for 20 ticks
    for (let t = 1; t <= 20; t++) {
      world.tick = t;
      p0.prevX = p0.x;
      p0.x += p0.combatStats.moveSpeedFx;
      vfx.observeWorld(world);
      vfx.step();
    }

    expect(pilotBankIndex(vfx.living, 0)).toBe(2);
    expect(pilotBankIndex(p0)).toBe(2);

    const [leftRibbon, rightRibbon] = wingtipContrails(vfx.living, 0);
    expect(leftRibbon.nodes).toHaveLength(CONTRAIL_NODES);
    expect(rightRibbon.nodes).toHaveLength(CONTRAIL_NODES);
    expect(leftRibbon.activeCount).toBeGreaterThan(0);
    expect(rightRibbon.activeCount).toBeGreaterThan(0);

    // Zero-GC check: ribbon node array identity never changes even after 40 more emissions
    const leftNodesRef = leftRibbon.nodes;
    p0.dashTicksRemaining = 40;
    for (let t = 21; t <= 60; t++) {
      world.tick = t;
      p0.prevX = p0.x;
      vfx.observeWorld(world);
      vfx.step();
    }
    expect(wingtipContrails(vfx.living, 0)[0].nodes).toBe(leftNodesRef);
    expect(wingtipContrails(vfx.living, 0)[0].nodes).toHaveLength(CONTRAIL_NODES);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// 7. Boss Colossus Living Progression & 0–119 Tick Chain-Detonation Sequencer
// ─────────────────────────────────────────────────────────────────────────────

describe('Boss Colossus living progression & 0–119 tick chain-detonation', () => {
  it.each([BOSS_S1_VISUAL_SPEC, BOSS_S2_VISUAL_SPEC, BOSS_S3_VISUAL_SPEC, BOSS_S4_VISUAL_SPEC])(
    'opens each spawned $bossId core when only future guards remain', (spec) => {
      const world = makeWorld(49, spec.sectorId);
      world.tick = 1;
      Object.assign(world.boss, {
        active: true, bossId: spec.bossId, phaseIndex: 0, totalHardpoints: spec.parts.length,
        destroyedHardpoints: spec.parts.filter((part) => !part.activeFromPhase).length,
      });
      for (const core of spec.cores) {
        const slot = world.pools.enemies[allocBossEnemy(world)]!;
        Object.assign(slot, { bossPartId: core.corePartId, hpSub: 100, maxHpSub: 100 });
      }
      const vfx = new VfxSystem(world.runSeed);
      vfx.observeWorld(world);
      expect(vfx.living.boss.cores.map((c) => c.shutterOpenT)).toEqual(spec.cores.map(() => 1));
      expect(vfx.living.boss.wreckedPartIds.size).toBe(world.boss.destroyedHardpoints);
      const next = spec.parts.find((part) => part.activeFromPhase === 1)!;
      Object.assign(world.pools.enemies[allocBossEnemy(world)]!, { bossPartId: next.partId, hpSub: 100 });
      world.boss.phaseIndex = 1;
      world.tick++;
      vfx.observeWorld(world);
      expect(vfx.living.boss.cores[spec.cores.findIndex((c) => c.armorGroup === next.armorGroup)]!.armorBroken).toBe(false);
    },
  );

  it('derives wrecked sockets, scar tier & steady shutter state from live world.boss, and animates shutter + twin steam jets on boss_armor_broken', () => {
    const world = makeWorld(50);
    world.tick = 1;
    spawnColossus(world, 135, 90);
    const vfx = new VfxSystem(world.runSeed);

    vfx.observeWorld(world);
    expect(vfx.living.boss.armorBroken).toBe(false);
    expect(vfx.living.boss.shutterOpenT).toBe(0);
    expect(vfx.living.boss.scarTier).toBe(0);
    expect(vfx.living.boss.wreckedSockets).toEqual([false, false, false, false]);

    // Check scar tier thresholds (< 0.70 -> 1, < 0.45 -> 2, < 0.25 -> 3)
    expect(computeBossScarTier(70, 100)).toBe(0);
    expect(computeBossScarTier(69, 100)).toBe(1);
    expect(computeBossScarTier(45, 100)).toBe(1);
    expect(computeBossScarTier(44, 100)).toBe(2);
    expect(computeBossScarTier(25, 100)).toBe(2);
    expect(computeBossScarTier(24, 100)).toBe(3);

    // Destroy all 4 turrets & fire boss_armor_broken event
    for (let i = 0; i < BOSS_RESERVED_SLOTS; i++) {
      const slot = world.pools.enemies[i]!;
      if (slot.active && slot.bossPartId !== null && slot.uid !== world.boss.coreUid) {
        freeSlot(world.pools.enemies, i);
      }
    }
    world.boss.phaseIndex = 1;
    world.boss.destroyedHardpoints = 4;
    world.boss.coreHpSub = Math.floor(world.boss.coreMaxHpSub * 0.4);
    world.tick = 2;

    const broken = pushEvent(world.events, 'boss_armor_broken', world.tick, 0)!;
    broken.xFx = world.boss.x;
    broken.yFx = world.boss.y;
    vfx.ingestEvents(world.events, world);
    vfx.observeWorld(world);

    expect(vfx.living.boss.armorBroken).toBe(true);
    expect(vfx.living.boss.scarTier).toBe(2);
    expect(vfx.living.boss.wreckedSockets).toEqual([true, true, true, true]);
    // Twin horizontal steam jets emitted by boss_armor_broken
    const jets = vfx.steamArcs.filter((a) => a.active && a.kind === 'steam_jet');
    expect(jets).toHaveLength(2);
    expect(jets[0]!.vx * jets[1]!.vx).toBeLessThan(0); // opposite horizontal directions!

    // Shutter slides from 0 -> 1 cleanly over 24 ticks
    expect(vfx.living.boss.shutterOpenT).toBe(0);
    for (let t = 0; t < BOSS_SHUTTER_ANIM_TICKS / 2; t++) vfx.step();
    expect(vfx.living.boss.shutterOpenT).toBeCloseTo(0.5, 5);
    for (let t = 0; t < BOSS_SHUTTER_ANIM_TICKS / 2; t++) vfx.step();
    expect(vfx.living.boss.shutterOpenT).toBe(1);

    // Fresh VfxSystem observing already-broken live boss immediately gets steady shutterOpenT === 1
    const restored = new VfxSystem(world.runSeed);
    restored.observeWorld(world);
    expect(restored.living.boss.armorBroken).toBe(true);
    expect(restored.living.boss.shutterOpenT).toBe(1);
    expect(restored.living.boss.wreckedSockets).toEqual([true, true, true, true]);
  });

  it('runs the full 0–119 tick chain-detonation choreography (seizure -> 14 blasts -> implosion -> split hulk), hit-stop safe & dropped-event resilient', () => {
    for (const reducedFlash of [false, true]) {
      const world = makeWorld(60);
      world.tick = 1;
      world.timeline.totalScrollPxFx = 2_000 * FX_SCALE;
      spawnColossus(world, 140, 88);

      const vfx = new VfxSystem(world.runSeed, { reducedFlash });
      vfx.observeWorld(world);

      // Defeat boss WITHOUT emitting `boss_defeated` event (proves dropped-event resilience!)
      world.boss.active = false;
      world.boss.defeated = true;
      world.boss.fullDismantled = true;
      world.boss.phaseIndex = 1;
    world.boss.destroyedHardpoints = 4;
      world.timeline.sectorClearGraceTicks = SECTOR_CLEAR_GRACE_TICKS; // 120 -> age 0

      // Verify zero legacy 4-burst explosions if boss_defeated IS ingested
      const bd = pushEvent(world.events, 'boss_defeated', world.tick, 0)!;
      bd.xFx = world.boss.x;
      bd.yFx = world.boss.y;
      bd.kind = 'full_dismantle';
      vfx.ingestEvents(world.events, world);
      expect(vfx.explosions.filter((e) => e.active)).toHaveLength(0);
      expect(vfx.callouts.some((c) => c.active && c.text === 'FULL DISMANTLE!')).toBe(true);

      let sawArcs = false;
      let peakImplosionFlash = 0;
      let sawDualShockwaves = false;
      let firstHulkY = -1;
      let lastHulkY = -1;

      for (let age = 0; age < SECTOR_CLEAR_GRACE_TICKS; age++) {
        world.tick = 10 + age;
        world.timeline.sectorClearGraceTicks = SECTOR_CLEAR_GRACE_TICKS - age;
        // Scroll stays FROZEN during sectorClearGraceTicks!
        vfx.observeWorld(world);

        // Simulate a hit-stop freeze on age 16: re-observing same graceTicks must NOT double-fire blasts!
        if (age === 16) {
          const blastsBefore = vfx.living.bossWreck.detonationsFired;
          world.hitStopTicks = 2;
          vfx.observeWorld(world);
          vfx.observeWorld(world);
          world.hitStopTicks = 0;
          expect(vfx.living.bossWreck.detonationsFired).toBe(blastsBefore);
        }

        const wreck = vfx.living.bossWreck;
        expect(wreck.active).toBe(true);
        expect(wreck.ageTicks).toBe(age);
        expect(wreck.fullDismantled).toBe(true);

        if (age < 12) {
          expect(wreck.phase).toBe('seizure');
          expect(wreck.showSplitHulk).toBe(false);
          expect(Math.abs(wreck.trembleX)).toBe(1);
          expect(Math.abs(wreck.trembleY)).toBe(1);
          if (vfx.steamArcs.some((a) => a.active && a.kind === 'electric_arc')) sawArcs = true;
        } else if (age < 68) {
          expect(wreck.phase).toBe('chain_detonation');
          expect(wreck.showSplitHulk).toBe(false);
        } else if (age < 82) {
          expect(wreck.phase).toBe('implosion');
          expect(wreck.showSplitHulk).toBe(false);
          if (age === 68) {
            expect(wreck.implosionFired).toBe(true);
            peakImplosionFlash = vfx.bombFlashAlpha;
            const rings = vfx.rings.filter((r) => r.active && r.kind === 'boss_shockwave');
            const radii = rings.map((r) => r.maxRadius).sort((a, b) => a - b);
            if (radii[0] === BOSS_IMPLOSION_RING_INNER_R && radii[1] === BOSS_IMPLOSION_RING_OUTER_R) {
              sawDualShockwaves = true;
            }
          }
        } else {
          expect(wreck.phase).toBe('split_hulk');
          expect(wreck.showSplitHulk).toBe(true);
          if (age === 82) firstHulkY = wreck.y;
          if (age === 119) lastHulkY = wreck.y;
        }

        vfx.step();
      }

      expect(sawArcs).toBe(true);
      expect(vfx.living.bossWreck.detonationsFired).toBe(BOSS_CHAIN_BLAST_POINTS.length);
      expect(BOSS_CHAIN_BLAST_POINTS.length).toBe(14);
      expect(sawDualShockwaves).toBe(true);
      expect(peakImplosionFlash).toBeGreaterThan(0);
      expect(peakImplosionFlash).toBeLessThanOrEqual(reducedFlash ? 0.15 : BOSS_IMPLOSION_FLASH_CAP);
      expect(lastHulkY).toBeGreaterThan(firstHulkY + 20); // smooth downward drift despite frozen scrollPx
      expect(vfx.living.bossWreck.splitGapPx).toBeGreaterThan(10);
    }
  });

  it('still starts the 0–119 tick wreck sequencer and FULL DISMANTLE! banner if boss_defeated event was dropped', () => {
    const world = makeWorld(61);
    world.tick = 1;
    spawnColossus(world, 152, 84);

    const vfx = new VfxSystem(world.runSeed);
    vfx.observeWorld(world);

    // Transition to defeated with NO boss_defeated event in world.events
    clearEvents(world.events);
    world.tick = 2;
    world.boss.active = false;
    world.boss.defeated = true;
    world.boss.fullDismantled = true;
    world.timeline.sectorClearGraceTicks = SECTOR_CLEAR_GRACE_TICKS;

    vfx.observeWorld(world);

    expect(vfx.living.bossWreck.active).toBe(true);
    expect(vfx.living.bossWreck.baseX).toBe(152);
    expect(vfx.living.bossWreck.baseY).toBe(84);
    expect(vfx.living.bossWreck.fullDismantled).toBe(true);
    expect(vfx.callouts.some((c) => c.active && c.text === 'FULL DISMANTLE!')).toBe(true);
  });

  it('initializes bossWreck pose directly on first attach at tick 110 without replaying past explosions', () => {
    const world = makeWorld(62);
    world.tick = 4_000;
    world.boss.active = false;
    world.boss.defeated = true;
    world.boss.fullDismantled = true;
    world.boss.x = 135 * FX_SCALE;
    world.boss.y = 90 * FX_SCALE;
    // age = SECTOR_CLEAR_GRACE_TICKS - (SECTOR_CLEAR_GRACE_TICKS - 110) = 110 (well into split_hulk phase!)
    world.timeline.sectorClearGraceTicks = SECTOR_CLEAR_GRACE_TICKS - 110;

    const vfx = new VfxSystem(world.runSeed);
    vfx.observeWorld(world);

    const wreck = vfx.living.bossWreck;
    expect(wreck.active).toBe(true);
    expect(wreck.ageTicks).toBe(110);
    expect(wreck.phase).toBe('split_hulk');
    expect(wreck.showSplitHulk).toBe(true);
    expect(wreck.detonationsFired).toBe(BOSS_CHAIN_BLAST_POINTS.length);
    expect(wreck.implosionFired).toBe(true);
    expect(wreck.driftY).toBeCloseTo((110 - 82) * 0.65, 5);
    expect(wreck.splitGapPx).toBeGreaterThan(10);

    // Zero replayed explosions, shockwaves, electric arcs, or implosion flash!
    expect(vfx.explosions.filter((e) => e.active)).toHaveLength(0);
    expect(vfx.rings.filter((r) => r.active)).toHaveLength(0);
    expect(vfx.steamArcs.filter((a) => a.active)).toHaveLength(0);
    expect(vfx.bombFlashAlpha).toBe(0);
  });

  it('WT1B §8.1 #10: routes slag_splash on slag, suppresses craters/husks on cloud_abyss, supports ocean_fleet bridges, gates train on hasDecorativeTrain, and handles multi-core custom BossVisualSpec', () => {
    // 1. Slag surface: emits 'slag_splash' (amber-copper V03_LIVING.slagMid/slagFoam), 0 craters, 0 husks
    const slagSampler = createMockSampler({ surfaceAt: () => 'slag' });
    const wSlag = makeWorld(70, 'sec_3_foundry_rail');
    const vfxSlag = new VfxSystem(wSlag.runSeed, {}, slagSampler);
    const evSlag = pushEvent(wSlag.events, 'enemy_destroyed', wSlag.tick, 0)!;
    evSlag.xFx = 100 * FX_SCALE;
    evSlag.yFx = 150 * FX_SCALE;
    evSlag.kind = 'ground';
    evSlag.size = 'large';
    vfxSlag.ingestEvents(wSlag.events, wSlag);

    expect(vfxSlag.decals.filter((d) => d.active)).toHaveLength(0);
    expect(vfxSlag.living.activeHuskCount()).toBe(0);
    const slagFx = vfxSlag.waterFx.filter((w) => w.active);
    expect(slagFx).toHaveLength(1);
    expect(slagFx[0]!.kind).toBe('slag_splash');
    for (const fx of slagFx) {
      expect(fx.color).toBe(V03_LIVING.slagMid);
      expect(fx.foamColor).toBe(V03_LIVING.slagFoam);
    }

    // 2. Cloud abyss surface: 0 craters, 0 husks, 0 water/slag FX
    const cloudSampler = createMockSampler({ surfaceAt: () => 'cloud_abyss' });
    const wCloud = makeWorld(71, 'sec_6_sky_citadel');
    const vfxCloud = new VfxSystem(wCloud.runSeed, {}, cloudSampler);
    const evCloud = pushEvent(wCloud.events, 'enemy_destroyed', wCloud.tick, 0)!;
    evCloud.xFx = 120 * FX_SCALE;
    evCloud.yFx = 140 * FX_SCALE;
    evCloud.kind = 'ground';
    evCloud.size = 'large';
    vfxCloud.ingestEvents(wCloud.events, wCloud);

    expect(vfxCloud.decals.filter((d) => d.active)).toHaveLength(0);
    expect(vfxCloud.living.activeHuskCount()).toBe(0);
    expect(vfxCloud.waterFx.filter((w) => w.active)).toHaveLength(0);

    // 3. Ocean Fleet (`hasRiverGorge: false`, `hasDestructibleBridges: true`, `waterKillGeysers: true`):
    //    sea_causeway bridges still collapse cleanly and spawn water geysers + girders
    expect(BIOME_THEMES.ocean_fleet.hasRiverGorge).toBe(false);
    expect(BIOME_THEMES.ocean_fleet.hasDestructibleBridges).toBe(true);
    expect(BIOME_THEMES.ocean_fleet.waterKillGeysers).toBe(true);
    const seaSampler = createMockSampler({
      surfaceAt: () => 'water',
      bridges: [{ id: 501, worldY: PLAYFIELD_H - 160, centerX: 135, spanW: 38, spanH: 20, kind: 'sea_causeway' }],
    });
    const wSea = makeWorld(72, 'sec_2_azure_armada');
    const vfxSea = new VfxSystem(wSea.runSeed, {}, seaSampler);
    const evSea = pushEvent(wSea.events, 'enemy_destroyed', wSea.tick, 0)!;
    evSea.xFx = 135 * FX_SCALE;
    evSea.yFx = 160 * FX_SCALE;
    evSea.kind = 'ground';
    evSea.size = 'large';
    vfxSea.ingestEvents(wSea.events, wSea);
    expect(vfxSea.living.destroyedBridgeIds.has(501)).toBe(true);
    expect(vfxSea.debris.filter((d) => d.active && d.kind === 'girder')).toHaveLength(5);
    expect(vfxSea.waterFx.filter((w) => w.active && w.kind === 'geyser').length).toBeGreaterThanOrEqual(2);

    // 4. Decorative freight train is gated strictly on `field.hasDecorativeTrain` (suppressed on iron_rail & arctic_citadel!)
    for (const secId of ['sec_3_foundry_rail', 'sec_5_frostbound'] as const) {
      const wRail = makeWorld(73, secId);
      const railField = new Sector1TerrainField(secId);
      expect(railField.hasDecorativeTrain).toBe(false);
      const vfxRail = new VfxSystem(wRail.runSeed, {}, railField);
      wRail.tick = 10;
      wRail.timeline.segmentIndex = 4; // Seg 5 rail corridor
      wRail.timeline.totalScrollPxFx = 1_500 * FX_SCALE;
      vfxRail.observeWorld(wRail);
      expect(vfxRail.living.train.active, `${secId} must not spawn S1 decorative train`).toBe(false);
    }

    // 5. Data-driven multi-core custom BossVisualSpec (2 cores + 6 hardpoints across armorGroup 0 & 1)
    const customBossId = 'boss_test_twin_core';
    const customSpec: BossVisualSpec = {
      ...BOSS_S1_VISUAL_SPEC,
      bossId: customBossId,
      sectorId: 'sec_4_scorched_dune',
      layer: 'air',
      cores: [
        {
          ...BOSS_S1_VISUAL_SPEC.cores[0]!,
          corePartId: 'boss_test_core_left',
          armorGroup: 0,
          offsetX: -30,
          offsetY: 0,
        },
        {
          ...BOSS_S1_VISUAL_SPEC.cores[0]!,
          corePartId: 'boss_test_core_right',
          armorGroup: 1,
          offsetX: 30,
          offsetY: 0,
        },
      ],
      parts: [
        { ...BOSS_S1_VISUAL_SPEC.parts[0]!, partId: 'boss_test_p0', armorGroup: 0, activeFromPhase: 0 },
        { ...BOSS_S1_VISUAL_SPEC.parts[1]!, partId: 'boss_test_p1', armorGroup: 0, activeFromPhase: 0 },
        { ...BOSS_S1_VISUAL_SPEC.parts[2]!, partId: 'boss_test_p2', armorGroup: 0, activeFromPhase: 0 },
        { ...BOSS_S1_VISUAL_SPEC.parts[0]!, partId: 'boss_test_p3', armorGroup: 1, activeFromPhase: 0 },
        { ...BOSS_S1_VISUAL_SPEC.parts[1]!, partId: 'boss_test_p4', armorGroup: 1, activeFromPhase: 0 },
        { ...BOSS_S1_VISUAL_SPEC.parts[2]!, partId: 'boss_test_p5', armorGroup: 1, activeFromPhase: 0 },
      ],
    };

    registerBossVisualSpec(customSpec);
    try {
      const wBoss = makeWorld(74, 'sec_4_scorched_dune');
      wBoss.tick = 1;
      wBoss.boss.active = true;
      wBoss.boss.bossId = customBossId as unknown as WorldState['boss']['bossId'];
      wBoss.boss.x = 135 * FX_SCALE;
      wBoss.boss.y = 90 * FX_SCALE;
      wBoss.boss.totalHardpoints = 6;
      wBoss.boss.destroyedHardpoints = 0;
      wBoss.boss.coreHpSub = 400_000;
      wBoss.boss.coreMaxHpSub = 400_000;

      const partSlots: number[] = [];
      for (const pid of [
        'boss_test_p0', 'boss_test_p1', 'boss_test_p2',
        'boss_test_p3', 'boss_test_p4', 'boss_test_p5',
        'boss_test_core_left', 'boss_test_core_right',
      ]) {
        const idx = allocBossEnemy(wBoss);
        const slot = wBoss.pools.enemies[idx]!;
        slot.bossPartId = pid as unknown as typeof slot.bossPartId;
        slot.layer = 'air';
        slot.x = wBoss.boss.x;
        slot.y = wBoss.boss.y;
        slot.hpSub = 100_000;
        slot.maxHpSub = 100_000;
        partSlots.push(idx);
      }

      const vfxBoss = new VfxSystem(wBoss.runSeed);
      vfxBoss.observeWorld(wBoss);
      expect(vfxBoss.living.boss.bossId).toBe(customBossId);
      expect(vfxBoss.living.boss.layer).toBe('air');
      expect(vfxBoss.living.boss.cores).toHaveLength(2);
      expect(vfxBoss.living.boss.cores[0]!.armorBroken).toBe(false);
      expect(vfxBoss.living.boss.cores[1]!.armorBroken).toBe(false);
      expect(vfxBoss.living.boss.wreckedPartIds.size).toBe(0);

      // Destroy all 3 armorGroup=0 parts -> ONLY left core breaks & slides open while right core stays sealed!
      for (let i = 0; i < 3; i++) freeSlot(wBoss.pools.enemies, partSlots[i]!);
      wBoss.boss.destroyedHardpoints = 3;
      wBoss.tick = 2;
      vfxBoss.observeWorld(wBoss);

      expect(vfxBoss.living.boss.wreckedPartIds.has('boss_test_p0')).toBe(true);
      expect(vfxBoss.living.boss.wreckedPartIds.has('boss_test_p1')).toBe(true);
      expect(vfxBoss.living.boss.wreckedPartIds.has('boss_test_p2')).toBe(true);
      expect(vfxBoss.living.boss.wreckedPartIds.has('boss_test_p3')).toBe(false);
      expect(vfxBoss.living.boss.cores[0]!.armorBroken).toBe(true);
      expect(vfxBoss.living.boss.cores[1]!.armorBroken).toBe(false);

      for (let t = 0; t < BOSS_SHUTTER_ANIM_TICKS; t++) vfxBoss.step();
      expect(vfxBoss.living.boss.cores[0]!.shutterOpenT).toBe(1);
      expect(vfxBoss.living.boss.cores[1]!.shutterOpenT).toBe(0);
    } finally {
      unregisterBossVisualSpec(customBossId);
    }
  });

  it('forwards boss_armor_broken armorGroup per-core without clobbering cores[0], gates dormant activeFromPhase parts, and wires shutterBunkerPose to en.shutterOpen', () => {
    // 1. Shutter-bunker pose agrees strictly with sim en.shutterOpen when enemy def has shutter
    expect(shutterBunkerPose(100, true, true)).toBe('open');
    expect(shutterBunkerPose(0, false, true)).toBe('closed');
    expect(shutterBunkerPose(20, false, true)).toBe('closed');

    // 2. Dual-core boss + dormant staged part (activeFromPhase = 1)
    const customBossId = 'boss_test_rem_multicore';
    const customSpec: BossVisualSpec = {
      ...BOSS_S1_VISUAL_SPEC,
      bossId: customBossId,
      sectorId: 'sec_4_scorched_dune',
      cores: [
        { ...BOSS_S1_VISUAL_SPEC.cores[0]!, corePartId: 'boss_rem_core_0', armorGroup: 0, offsetX: -28 },
        { ...BOSS_S1_VISUAL_SPEC.cores[0]!, corePartId: 'boss_rem_core_1', armorGroup: 1, offsetX: 28 },
      ],
      parts: [
        { ...BOSS_S1_VISUAL_SPEC.parts[0]!, partId: 'boss_rem_p0', armorGroup: 0, activeFromPhase: 0 },
        { ...BOSS_S1_VISUAL_SPEC.parts[1]!, partId: 'boss_rem_p1', armorGroup: 1, activeFromPhase: 0 },
        { ...BOSS_S1_VISUAL_SPEC.parts[2]!, partId: 'boss_rem_staged', armorGroup: 0, activeFromPhase: 1 },
      ],
    };

    registerBossVisualSpec(customSpec);
    try {
      const wBoss = makeWorld(91, 'sec_4_scorched_dune');
      wBoss.tick = 1;
      wBoss.boss.active = true;
      wBoss.boss.phaseIndex = 0;
      wBoss.boss.bossId = customBossId as unknown as WorldState['boss']['bossId'];
      wBoss.boss.x = 135 * FX_SCALE;
      wBoss.boss.y = 90 * FX_SCALE;
      wBoss.boss.totalHardpoints = 2;
      wBoss.boss.destroyedHardpoints = 0;
      wBoss.boss.coreHpSub = 400_000;
      wBoss.boss.coreMaxHpSub = 400_000;

      const slots = new Map<string, number>();
      for (const pid of ['boss_rem_p0', 'boss_rem_p1', 'boss_rem_core_0', 'boss_rem_core_1']) {
        const idx = allocBossEnemy(wBoss);
        const slot = wBoss.pools.enemies[idx]!;
        slot.bossPartId = pid as unknown as typeof slot.bossPartId;
        slot.layer = 'ground';
        slot.x = wBoss.boss.x;
        slot.y = wBoss.boss.y;
        slot.hpSub = 100_000;
        slot.maxHpSub = 100_000;
        slots.set(pid, idx);
      }

      const vfx = new VfxSystem(wBoss.runSeed);
      vfx.observeWorld(wBoss);
      // Unspawned activeFromPhase=1 staged part MUST NOT be marked wrecked in phaseIndex=0!
      expect(vfx.living.boss.wreckedPartIds.has('boss_rem_staged')).toBe(false);
      expect(vfx.living.boss.wreckedSockets[2]).toBe(false);

      // Break armorGroup = 1 FIRST and dispatch boss_armor_broken with value = 1
      freeSlot(wBoss.pools.enemies, slots.get('boss_rem_p1')!);
      wBoss.boss.destroyedHardpoints = 1;
      wBoss.tick = 2;
      const ev1 = pushEvent(wBoss.events, 'boss_armor_broken', wBoss.tick, 0)!;
      ev1.xFx = wBoss.boss.x;
      ev1.yFx = wBoss.boss.y;
      ev1.value = 1;
      vfx.ingestEvents(wBoss.events, wBoss);
      vfx.observeWorld(wBoss);

      // Only cores[1] opens; cores[0] and top-level boss.shutterOpenT remain sealed (0)!
      expect(vfx.living.boss.cores[0]!.armorBroken).toBe(false);
      expect(vfx.living.boss.cores[0]!.shutterOpenT).toBe(0);
      expect(vfx.living.boss.cores[0]!.shutterAnimRemainingTicks).toBe(0);
      expect(vfx.living.boss.cores[1]!.armorBroken).toBe(true);
      expect(vfx.living.boss.cores[1]!.shutterAnimRemainingTicks).toBe(BOSS_SHUTTER_ANIM_TICKS);
      expect(vfx.living.boss.shutterOpenT).toBe(0);

      for (let t = 0; t < BOSS_SHUTTER_ANIM_TICKS / 2; t++) vfx.step();
      vfx.observeWorld(wBoss);
      expect(vfx.living.boss.cores[0]!.shutterOpenT).toBe(0);
      expect(vfx.living.boss.cores[1]!.shutterOpenT).toBeCloseTo(0.5, 5);
      expect(vfx.living.boss.shutterOpenT).toBe(0);

      for (let t = 0; t < BOSS_SHUTTER_ANIM_TICKS / 2; t++) vfx.step();
      expect(vfx.living.boss.cores[1]!.shutterOpenT).toBe(1);

      // Now advance to phaseIndex = 1 (without boss_rem_staged alive) -> now marked wrecked
      wBoss.boss.phaseIndex = 1;
      wBoss.tick = 3;
      vfx.observeWorld(wBoss);
      expect(vfx.living.boss.wreckedPartIds.has('boss_rem_staged')).toBe(true);
    } finally {
      unregisterBossVisualSpec(customBossId);
    }
  });

  it('WT4B S5 arctic husks/crevasse geysers, S6 cloud_abyss 0-crater/0-husk suppression & S6 staged Otakebi shutter guard', () => {
    // 1. S5 Arctic: shelves spawn husk_radar_spire / husk_turret_grid; central crevasse spawns water geyser (0 craters/husks)
    const s5Field = new Sector5ArcticField('sec_5_frostbound_perimeter');
    s5Field.observeTimeline('sec_5_frostbound_perimeter', 0, 0);
    const w5 = makeWorld(501, 'sec_5_frostbound_perimeter');
    const vfx5 = new VfxSystem(w5.runSeed, {}, s5Field);

    expect(huskKindForEnemyId('enemy_radar_spire')).toBe('husk_radar_spire');
    expect(huskKindForEnemyId('enemy_turret_grid_node')).toBe('husk_turret_grid');
    expect(huskKindForEnemyId('enemy_citadel_flak_turret')).toBe('husk_citadel_flak');

    // Destroy over central crevasse water (x = 135, y = 200 -> worldY = 160, clear of bridges at 390)
    const evCrevasse = pushEvent(w5.events, 'enemy_destroyed', w5.tick, 0)!;
    evCrevasse.xFx = 135 * FX_SCALE;
    evCrevasse.yFx = 200 * FX_SCALE;
    evCrevasse.kind = 'ground';
    evCrevasse.size = 'medium';
    vfx5.ingestEvents(w5.events, w5);
    expect(vfx5.decals.filter((d) => d.active && !d.isWater)).toHaveLength(0);
    expect(vfx5.decals.filter((d) => d.active && d.isWater)).toHaveLength(1);
    expect(vfx5.living.activeHuskCount()).toBe(0);
    expect(vfx5.waterFx.filter((w) => w.active && w.kind === 'geyser').length).toBeGreaterThanOrEqual(1);

    // 2. S6 Sky Citadel: cloud_abyss (seg 0..1 & seg 6..7) suppresses ALL craters, husks & geysers; deck (seg 2..5) spawns craters!
    const s6Field = new Sector6SkyField('sec_6_sky_citadel');
    s6Field.observeTimeline('sec_6_sky_citadel', 7, 0); // Open cloud_abyss finale
    const w6 = makeWorld(601, 'sec_6_sky_citadel');
    w6.timeline.segmentIndex = 7;
    const vfx6 = new VfxSystem(w6.runSeed, {}, s6Field);
    const evAbyss = pushEvent(w6.events, 'enemy_destroyed', w6.tick, 0)!;
    evAbyss.xFx = 135 * FX_SCALE;
    evAbyss.yFx = 180 * FX_SCALE;
    evAbyss.kind = 'ground';
    evAbyss.size = 'large';
    vfx6.ingestEvents(w6.events, w6);

    expect(vfx6.decals.filter((d) => d.active)).toHaveLength(0);
    expect(vfx6.living.activeHuskCount()).toBe(0);
    expect(vfx6.waterFx.filter((w) => w.active)).toHaveLength(0);

    // Switch onto S6 fortress deck (seg 3) -> ground kill on x=135 spawns crater cleanly
    s6Field.reset('sec_6_sky_citadel');
    s6Field.observeTimeline('sec_6_sky_citadel', 3, 0);
    const w6Deck = makeWorld(603, 'sec_6_sky_citadel');
    w6Deck.timeline.segmentIndex = 3;
    const vfx6Deck = new VfxSystem(w6Deck.runSeed, {}, s6Field);
    const evDeck = pushEvent(w6Deck.events, 'enemy_destroyed', w6Deck.tick, 0)!;
    evDeck.xFx = 135 * FX_SCALE;
    evDeck.yFx = 180 * FX_SCALE;
    evDeck.kind = 'ground';
    evDeck.size = 'large';
    vfx6Deck.ingestEvents(w6Deck.events, w6Deck);
    expect(vfx6Deck.decals.filter((d) => d.active)).toHaveLength(1);

    // 3. S6 Otakebi staged parts_destroyed shutter guard & dormant-core telegraph readiness:
    //    When all 4 Ph1 wings die while Ph2 pylons (`activeFromPhase: 1`) are still dormant (phaseIndex === 0),
    //    core armor MUST stay locked (both core[0].armorBroken AND top-level living.boss.armorBroken === false),
    //    while core[0].alive === true so active Ph1/Ph2 `coreAttacks` emit pre-shot telegraph warning rings!
    const wOtakebi = makeWorld(602, 'sec_6_sky_citadel');
    wOtakebi.tick = 1;
    wOtakebi.boss.active = true;
    wOtakebi.boss.bossId = 'boss_s6_otakebi' as unknown as WorldState['boss']['bossId'];
    wOtakebi.boss.phaseIndex = 0;
    wOtakebi.boss.coreUid = -1; // Dormant core in Ph1 & Ph2 (`activeFromPhase: 2`)
    wOtakebi.boss.totalHardpoints = 4;
    wOtakebi.boss.destroyedHardpoints = 4; // Exact Ph1->Ph2 transition tick before Ph2 pylons spawn!
    wOtakebi.boss.coreHpSub = 840_000;
    wOtakebi.boss.coreMaxHpSub = 840_000;
    const vfxOtakebi = new VfxSystem(wOtakebi.runSeed, {}, s6Field);
    vfxOtakebi.observeWorld(wOtakebi);
    expect(vfxOtakebi.living.boss.cores[0]!.alive).toBe(true);
    expect(vfxOtakebi.living.boss.cores[0]!.armorBroken).toBe(false);
    expect(vfxOtakebi.living.boss.armorBroken).toBe(false);
    expect(vfxOtakebi.living.boss.shutterOpenT).toBe(0);

    // Phase 2 (dormant core still alive & ready for coreAttacks telegraphs, shutter still locked):
    wOtakebi.boss.phaseIndex = 1;
    wOtakebi.boss.totalHardpoints = 6;
    wOtakebi.boss.destroyedHardpoints = 4;
    wOtakebi.tick = 2;
    vfxOtakebi.observeWorld(wOtakebi);
    expect(vfxOtakebi.living.boss.cores[0]!.alive).toBe(true);
    expect(vfxOtakebi.living.boss.cores[0]!.armorBroken).toBe(false);
    expect(vfxOtakebi.living.boss.armorBroken).toBe(false);

    // Once in Phase 3 (phaseIndex = 2) with all 6 hardpoints destroyed, core opens cleanly!
    wOtakebi.boss.phaseIndex = 2;
    wOtakebi.boss.totalHardpoints = 6;
    wOtakebi.boss.destroyedHardpoints = 6;
    wOtakebi.tick = 3;
    vfxOtakebi.observeWorld(wOtakebi);
    expect(vfxOtakebi.living.boss.cores[0]!.alive).toBe(true);
    expect(vfxOtakebi.living.boss.cores[0]!.armorBroken).toBe(true);
    expect(vfxOtakebi.living.boss.armorBroken).toBe(true);
  });

  it('WT2B Boss Visuals Polish: smooth split-hulk alpha fadeout across age 125..155, S1 lunge exhaust, S3 turret shutter steam cues & S6 jet-mode overdrive metadata', () => {
    // 1. Pure computeSplitHulkAlpha curve across 180t Victory Dance grace window
    expect(SPLIT_HULK_FADE_START_AGE).toBe(125);
    expect(SPLIT_HULK_FADE_END_AGE).toBe(155);
    expect(computeSplitHulkAlpha(81)).toBe(0);
    expect(computeSplitHulkAlpha(82)).toBe(1);
    expect(computeSplitHulkAlpha(125)).toBe(1);
    expect(computeSplitHulkAlpha(140)).toBeCloseTo(0.5, 5);
    expect(computeSplitHulkAlpha(155)).toBe(0);
    expect(computeSplitHulkAlpha(179)).toBe(0);

    // Live sequencer sets bossWreck.splitHulkAlpha smoothly & stops dark smoke before Mach fly-off (age >= 138)
    const wFade = makeWorld(701);
    wFade.tick = 1;
    spawnColossus(wFade, 135, 90);
    const vfxFade = new VfxSystem(wFade.runSeed);
    vfxFade.observeWorld(wFade);
    wFade.boss.active = false;
    wFade.boss.defeated = true;
    for (let age = 0; age < SECTOR_CLEAR_GRACE_TICKS; age++) {
      wFade.tick = 10 + age;
      wFade.timeline.sectorClearGraceTicks = SECTOR_CLEAR_GRACE_TICKS - age;
      const smokeBefore = vfxFade.smokePuffs.filter((s) => s.active && s.ageTicks === 0).length;
      vfxFade.observeWorld(wFade);
      expect(vfxFade.living.bossWreck.splitHulkAlpha).toBeCloseTo(computeSplitHulkAlpha(age), 5);
      if (age >= 140) {
        const smokeNew = vfxFade.smokePuffs.filter((s) => s.active && s.ageTicks === 0).length;
        expect(smokeNew).toBe(smokeBefore);
      }
      vfxFade.step();
    }

    // 2. S1 Phase 3 charge-lunge rear exhaust flares
    expect(BOSS_S1_VISUAL_SPEC.lungeExhaust?.nozzleOffsets).toHaveLength(2);
    const wS1 = makeWorld(702);
    wS1.tick = 3;
    spawnColossus(wS1, 135, 96);
    wS1.boss.phaseIndex = 2;
    wS1.boss.vy = 220;
    const vfxS1 = new VfxSystem(wS1.runSeed);
    vfxS1.observeWorld(wS1);
    expect(vfxS1.living.boss.lungeExhaustActive).toBe(true);
    expect(vfxS1.sparks.filter((s) => s.active).length).toBeGreaterThanOrEqual(6);

    // 3. S3 Phase 2+ turret shutter closed visual state + pressurized steam-vent emission on close
    expect(BOSS_S3_VISUAL_SPEC.turretShutterCue).toBeDefined();
    expect(resolveBossPartVisualState(BOSS_S3_VISUAL_SPEC, 'boss_s3_rail_fortress_turret_fl', 1, true, false)).toEqual({
      state: 'shuttered',
      tint: BOSS_S3_VISUAL_SPEC.turretShutterCue!.closedTint,
    });
    const wS3 = makeWorld(703, 'sec_3_foundry_rail');
    wS3.tick = 1;
    wS3.boss.active = true;
    wS3.boss.bossId = 'boss_s3_rail_fortress' as unknown as WorldState['boss']['bossId'];
    wS3.boss.phaseIndex = 1;
    wS3.boss.x = 135 * FX_SCALE;
    wS3.boss.y = 88 * FX_SCALE;
    const tIdx = allocBossEnemy(wS3);
    const tSlot = wS3.pools.enemies[tIdx]!;
    tSlot.bossPartId = 'boss_s3_rail_fortress_turret_fl' as unknown as typeof tSlot.bossPartId;
    tSlot.hpSub = 100_000;
    tSlot.maxHpSub = 100_000;
    tSlot.shutterOpen = true;
    const vfxS3 = new VfxSystem(wS3.runSeed);
    vfxS3.observeWorld(wS3);
    expect(vfxS3.living.boss.shutteredPartIds.has('boss_s3_rail_fortress_turret_fl')).toBe(false);
    // Close shutter on tick 2 -> tracks shutteredPartIds & emits directional steam_jet!
    wS3.tick = 2;
    tSlot.x = 78 * FX_SCALE;
    tSlot.y = 127 * FX_SCALE;
    tSlot.shutterOpen = false;
    vfxS3.observeWorld(wS3);
    expect(vfxS3.living.boss.shutteredPartIds.has('boss_s3_rail_fortress_turret_fl')).toBe(true);
    expect(vfxS3.steamArcs.some((a) => a.active && a.kind === 'steam_jet' && a.x === 78 && a.y === 127)).toBe(true);

    // 4. S4 enrage light override & S6 Jet-Mode / Core Overdrive metadata + afterburner sparks
    expect(resolveBossCoreLightOverride(BOSS_S4_VISUAL_SPEC, 0, 1, 1).rgb).toEqual(
      BOSS_S4_VISUAL_SPEC.enragePalette!.rightSurvivorRgb,
    );
    expect(resolveBossThrusterTickShift(BOSS_S6_VISUAL_SPEC, 1, 0)).toBe(1);
    expect(resolveBossThrusterTickShift(BOSS_S6_VISUAL_SPEC, 1, 1)).toBe(0);
    expect(resolveBossCoreLightOverride(BOSS_S6_VISUAL_SPEC, 0, 2, 0).intensity).toBe(
      BOSS_S6_VISUAL_SPEC.jetOverdrive!.overdriveLightIntensity,
    );
    const wS6 = makeWorld(704, 'sec_6_sky_citadel');
    wS6.tick = 6;
    wS6.boss.active = true;
    wS6.boss.bossId = 'boss_s6_otakebi' as unknown as WorldState['boss']['bossId'];
    wS6.boss.phaseIndex = 2;
    wS6.boss.x = 135 * FX_SCALE;
    wS6.boss.y = 84 * FX_SCALE;
    const vfxS6 = new VfxSystem(wS6.runSeed);
    vfxS6.observeWorld(wS6);
    expect(vfxS6.living.boss.jetOverdriveTier).toBe(2);
    expect(vfxS6.sparks.filter((s) => s.active).length).toBeGreaterThanOrEqual(4);
  });

  it('WT2-Rem-Render: S1 48t pre-surge lunge exhaust (charge_warn + charge_lunge_warning + sim waypoint 1), S5 cryoAura pylon mist & wind cue sign fallback', () => {
    // 1. S1 48t pre-surge lunge exhaust driven by 'boss_attack_cue' ('charge_warn' and 'charge_lunge_warning') with vy === 0!
    for (const cueKind of ['charge_warn', 'charge_lunge_warning'] as const) {
      const wWarn = makeWorld(710);
      wWarn.tick = 1;
      spawnColossus(wWarn, 135, 96);
      wWarn.boss.phaseIndex = 2;
      wWarn.boss.vy = 0; // NOT surging yet!
      const vfxWarn = new VfxSystem(wWarn.runSeed);
      vfxWarn.observeWorld(wWarn);
      expect(vfxWarn.living.boss.lungeExhaustActive).toBe(false);
      expect(vfxWarn.living.boss.lungeWarningTicks).toBe(0);

      // Fire pre-surge cue on tick 2 (not a multiple of 3 -> still emits immediately on warning onset!)
      wWarn.tick = 2;
      clearEvents(wWarn.events);
      const cue = pushEvent(wWarn.events, 'boss_attack_cue', wWarn.tick, 0)!;
      cue.kind = cueKind;
      cue.xFx = wWarn.boss.x;
      cue.yFx = wWarn.boss.y;
      vfxWarn.ingestEvents(wWarn.events, wWarn);
      expect(vfxWarn.living.boss.lungeWarningTicks).toBe(BOSS_LUNGE_WARNING_TICKS);

      let activeWarnTicks = 0;
      let sawPreSurgeSparks = false;
      let sawPreSurgeSmoke = false;
      for (let i = 0; i < BOSS_LUNGE_WARNING_TICKS; i++) {
        wWarn.tick = 2 + i;
        vfxWarn.observeWorld(wWarn);
        if (vfxWarn.living.boss.lungeExhaustActive) activeWarnTicks++;
        if (vfxWarn.sparks.some((s) => s.active && s.color === BOSS_S1_VISUAL_SPEC.lungeExhaust!.glowColor)) {
          sawPreSurgeSparks = true;
        }
        if (vfxWarn.smokePuffs.some((p) => p.active && p.color === V03_LIVING.smokeMid)) {
          sawPreSurgeSmoke = true;
        }
        vfxWarn.step();
      }
      expect(activeWarnTicks, `${cueKind} active for all 48 warning ticks`).toBe(BOSS_LUNGE_WARNING_TICKS);
      expect(sawPreSurgeSparks, `${cueKind} emits pre-surge exhaust sparks`).toBe(true);
      expect(sawPreSurgeSmoke, `${cueKind} emits pre-surge exhaust smoke`).toBe(true);

      // Tick 49 with vy === 0 decays cleanly back to inactive
      wWarn.tick = 2 + BOSS_LUNGE_WARNING_TICKS;
      vfxWarn.observeWorld(wWarn);
      expect(vfxWarn.living.boss.lungeWarningTicks).toBe(0);
      expect(vfxWarn.living.boss.lungeExhaustActive).toBe(false);

      // Surge vy > 96 reactivates exhaust seamlessly
      wWarn.tick += 1;
      wWarn.boss.vy = 200;
      vfxWarn.observeWorld(wWarn);
      expect(vfxWarn.living.boss.lungeExhaustActive).toBe(true);
    }

    // 1b. Direct sim state fallback (`motionState.waypointIndex === 1` on S1 Ph3 charge_lunge) without event
    const wSimWarn = makeWorld(711);
    wSimWarn.tick = 3;
    spawnColossus(wSimWarn, 135, 96);
    wSimWarn.boss.phaseIndex = 2;
    wSimWarn.boss.vy = 0;
    wSimWarn.boss.motionState.waypointIndex = 1;
    const vfxSimWarn = new VfxSystem(wSimWarn.runSeed);
    vfxSimWarn.observeWorld(wSimWarn);
    expect(vfxSimWarn.living.boss.lungeExhaustActive).toBe(true);
    expect(vfxSimWarn.sparks.filter((s) => s.active).length).toBeGreaterThanOrEqual(6);
    expect(vfxSimWarn.smokePuffs.filter((p) => p.active).length).toBeGreaterThanOrEqual(2);

    // 2. S5 Cryo-Carrier subtle cryoAura pylon mist puffs & frost motes on live pylons (stops when destroyed)
    const wS5 = makeWorld(712, 'sec_5_frostbound_perimeter');
    wS5.tick = 6;
    wS5.boss.active = true;
    wS5.boss.bossId = 'boss_s5_cryo_carrier' as unknown as WorldState['boss']['bossId'];
    wS5.boss.x = 135 * FX_SCALE;
    wS5.boss.y = 88 * FX_SCALE;
    const pLIdx = allocBossEnemy(wS5);
    const pL = wS5.pools.enemies[pLIdx]!;
    pL.bossPartId = 'boss_s5_cryo_carrier_pylon_l' as unknown as typeof pL.bossPartId;
    pL.x = 64 * FX_SCALE;
    pL.y = 127 * FX_SCALE;
    pL.hpSub = 50_000;
    pL.maxHpSub = 50_000;
    const pRIdx = allocBossEnemy(wS5);
    const pR = wS5.pools.enemies[pRIdx]!;
    pR.bossPartId = 'boss_s5_cryo_carrier_pylon_r' as unknown as typeof pR.bossPartId;
    pR.hpSub = 50_000;
    pR.maxHpSub = 50_000;

    const vfxS5 = new VfxSystem(wS5.runSeed);
    vfxS5.observeWorld(wS5);
    const cryoMistColor = BOSS_S5_VISUAL_SPEC.cryoAura!.mistColor;
    const mistPuffs = vfxS5.smokePuffs.filter((p) => p.active && p.color === cryoMistColor);
    expect(mistPuffs).toHaveLength(2);
    expect(mistPuffs.some((p) => Math.abs(p.x - 64) <= 3 && Math.abs(p.y - 127) <= 2)).toBe(true);
    expect(vfxS5.sparks.filter((s) => s.active && (s.color === cryoMistColor || s.color === BOSS_S5_VISUAL_SPEC.cryoAura!.windStreakColor)).length).toBe(2);

    // Destroy both cryo pylons -> zero new cryo mist puffs emitted
    freeSlot(wS5.pools.enemies, pLIdx);
    freeSlot(wS5.pools.enemies, pRIdx);
    for (const p of vfxS5.smokePuffs) p.active = false;
    wS5.tick = 12;
    vfxS5.observeWorld(wS5);
    expect(vfxS5.smokePuffs.filter((p) => p.active && p.color === cryoMistColor)).toHaveLength(0);

    // 3. S5 boss_wind_cue records signed fallback direction (-1 left / +1 right) and clears when idle
    wS5.tick = 13;
    wS5.boss.windTelegraphTicks = 48;
    wS5.boss.windActiveTicks = 0;
    wS5.boss.windForceFx = 0;
    clearEvents(wS5.events);
    const windEv = pushEvent(wS5.events, 'boss_wind_cue', wS5.tick, 0)!;
    windEv.kind = 'wind_left';
    windEv.value = -90;
    vfxS5.ingestEvents(wS5.events, wS5);
    vfxS5.observeWorld(wS5);
    expect(vfxS5.living.boss.lastWindCueSign).toBe(-1);

    wS5.tick = 14;
    wS5.boss.windTelegraphTicks = 0;
    wS5.boss.windActiveTicks = 0;
    wS5.boss.windForceFx = 0;
    vfxS5.observeWorld(wS5);
    expect(vfxS5.living.boss.lastWindCueSign).toBe(0);
  });

  it('N06-1: spawns per-enemy wreckOf husks for all 20 Core S7–S10 land enemies while excluding infantry/heavy_turret from phantom smoke', () => {
    const S7_TO_S10_LAND_WRECK_IDS: readonly EnemyId[] = [
      'enemy_caldera_phalanx',
      'enemy_slag_burrower',
      'enemy_slag_valve',
      'enemy_ignis_drill_head',
      'enemy_ignis_drill_seg',
      'enemy_aegis_rig_projector',
      'enemy_rail_mortar_wagon',
      'enemy_rail_hound',
      'enemy_searchlight_tower',
      'enemy_conduit_relay',
      'enemy_bastion_aegis_projector',
      'enemy_blast_door_l',
      'enemy_blast_door_r',
      'enemy_ironwake_loco',
      'enemy_ironwake_armor',
      'enemy_ironwake_flak',
      'enemy_ironwake_cannon',
      'enemy_ironwake_coupler',
      'enemy_sovereign_catapult_silo',
      'enemy_deck_supercannon',
    ];
    expect(S7_TO_S10_LAND_WRECK_IDS).toHaveLength(20);

    const world = makeWorld(0x7010);
    world.tick = 1;
    const vfx = new VfxSystem(world.runSeed);
    const idxs: number[] = [];
    for (let i = 0; i < S7_TO_S10_LAND_WRECK_IDS.length; i++) {
      const eid = S7_TO_S10_LAND_WRECK_IDS[i]!;
      expect(hasPerEnemyWreck(eid), eid).toBe(true);
      expect(huskKindForEnemyId(eid), eid).toBe('none');
      idxs.push(spawnGroundUnit(world, eid, 20 + (i % 10) * 24, 60 + Math.floor(i / 10) * 40, 0, 0));
    }
    vfx.observeWorld(world);

    world.tick = 2;
    clearEvents(world.events);
    for (const idx of idxs) {
      const slot = world.pools.enemies[idx]!;
      const ev = pushEvent(world.events, 'enemy_destroyed', world.tick, 0)!;
      ev.xFx = slot.x;
      ev.yFx = slot.y;
      ev.kind = 'ground';
      ev.size = 'medium';
      freeSlot(world.pools.enemies, idx);
    }
    vfx.ingestEvents(world.events, world);

    const activeHusks = vfx.living.husks.filter((h) => h.active);
    expect(activeHusks).toHaveLength(20);
    expect(activeHusks.every((h) => h.kind === 'none')).toBe(true);
    expect(new Set(activeHusks.map((h) => h.enemyId))).toEqual(new Set(S7_TO_S10_LAND_WRECK_IDS));

    // Excluded enemies (`enemy_infantry_squad`, `enemy_heavy_turret`) spawn ZERO husks and ZERO phantom smoke
    expect(hasPerEnemyWreck('enemy_infantry_squad')).toBe(false);
    expect(hasPerEnemyWreck('enemy_heavy_turret')).toBe(false);

    const worldExcl = makeWorld(0x7011);
    worldExcl.tick = 1;
    const vfxExcl = new VfxSystem(worldExcl.runSeed);
    const infIdx = spawnGroundUnit(worldExcl, 'enemy_infantry_squad', 90, 140, 0, 0);
    const turIdx = spawnGroundUnit(worldExcl, 'enemy_heavy_turret', 160, 140, 0, 0);
    vfxExcl.observeWorld(worldExcl);

    worldExcl.tick = 2;
    clearEvents(worldExcl.events);
    for (const idx of [infIdx, turIdx]) {
      const slot = worldExcl.pools.enemies[idx]!;
      const ev = pushEvent(worldExcl.events, 'enemy_destroyed', worldExcl.tick, 0)!;
      ev.xFx = slot.x;
      ev.yFx = slot.y;
      ev.kind = 'ground';
      ev.size = 'small';
      freeSlot(worldExcl.pools.enemies, idx);
    }
    vfxExcl.ingestEvents(worldExcl.events, worldExcl);
    expect(vfxExcl.living.activeHuskCount()).toBe(0);
    for (const p of vfxExcl.smokePuffs) p.active = false;
    for (let t = 0; t < 40; t++) vfxExcl.living.step();
    expect(vfxExcl.smokePuffs.filter((p) => p.active)).toHaveLength(0);
  });
});

it.each(['ground', 'air'] as const)('matches a fresh %s kill over an old inactive slot only once', layer => {
  const world = makeWorld(120);
  const vfx = new VfxSystem(world.runSeed);
  const old = spawnGroundUnit(world, 'enemy_aa_turret', 100, 140);
  const fresh = spawnGroundUnit(world, 'enemy_fuel_depot', 100, 140);
  world.pools.enemies[old]!.layer = world.pools.enemies[fresh]!.layer = layer;
  freeSlot(world.pools.enemies, old);
  vfx.observeWorld(world);
  world.tick++;
  freeSlot(world.pools.enemies, fresh);
  const event = pushEvent(world.events, 'enemy_destroyed', world.tick, 0)!;
  Object.assign(event, { kind: layer, xFx: 100 * FX_SCALE, yFx: 140 * FX_SCALE });
  vfx.ingestEvent(event, world);
  expect(vfx.deathFlashes.find(f => f.active)?.enemyId).toBe('enemy_fuel_depot');
  if (layer === 'ground') expect(vfx.living.husks.find(h => h.active)?.enemyId).toBe('enemy_fuel_depot');
  expect(vfx.living.resolveDeadEnemy(event, world)).toBeNull();
});

it.each([new Sector2OceanField(), new Sector3FoundryField()])('ignores bomb blasts on suppressed boss bridges', async inner => {
  const id = inner.currentSectorId;
  const world = makeWorld(15, id);
  const field = new CoreStageTileField(inner, (await loadStageTiles(id))!);
  field.observeTimeline(id, 7, 0);
  const anchors: TerrainBridgeAnchor[] = [];
  inner.queryBridgesInWorldYRange(200, 5000, anchors);
  const bridge = anchors[0]!;
  const vfx = new VfxSystem(world.runSeed, {}, field);
  vfx.living.handleBombBlast(bridge.centerX, 180, bridge.worldY - 180, world);
  expect(vfx.living.destroyedBridgeIds.size).toBe(0);
});
