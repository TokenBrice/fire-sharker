/**
 * Fire Sharker v0.7 — Boss Smart-Bomb Budget Gate (Wave 3.2A).
 *
 * `BossRuntimeState.bombDamageCapSub` is the shared Smart Bomb budget against a boss. It is set once at
 * `spawnBoss` as `scaleBps(bossDef.bombDamageCapSub, stage × Arcade-Pure)` from the boss's canonical home
 * stage (`SectorDef.bossHpMultBps`, composed with `ARCADE_PURE_BOSS_HP_BPS`) and NEVER by Threat Rank or
 * 2P co-op scaling (unlike core HP). Every detonation consumes it hardpoints-first through the combat
 * bomb path (`detonateSmartBomb`), with the 240 t anti-cheese window in between. All 6 Core + 9 Classic
 * bosses are covered.
 *
 * (The v0.6 cluster delivered-DPS sweep that lived here relied on Evolutions / Mastery / Retrofits,
 * all retired in v0.7; Overhaul boss-DPS budgets are gated by `tests/sim/v06Balance.test.ts` and the
 * Phase 4 `v07Balance` seats.)
 */
import { describe, expect, it } from 'vitest';
import { BOSSES } from '@content/bosses';
import { CLASSIC_BOSSES } from '@content/classic/classicBosses';
import { CLASSIC_SECTORS, CLASSIC_SECTOR_ORDER } from '@content/classic';
import { CONTENT_REGISTRY } from '@content/registry';
import { THREAT_RANKS } from '@content/threatRanks';
import type { BossId, CampaignSectorId, ContentRegistry, SectorDef } from '@content/types';
import { isClassicSectorId, resolveSectorDef } from '@content/types';
import {
  ARCADE_PURE_BOSS_HP_BPS,
  BOSS_BOMB_DAMAGE_COOLDOWN_TICKS,
  BOSS_RESERVED_SLOTS,
  COOP_BOSS_HP_SCALE_BPS,
  DEFAULT_BOSS_HP_MULT_BPS,
} from '@sim/constants';
import { scaleBps } from '@sim/math/fixed';
import { INPUT_BIT, createWorldState, type WorldState } from '@sim/state/world';
import { snapshotBossArmorAtTickStart, spawnBoss } from '@sim/systems/boss';
import { stepBombsAndDeathbombs } from '@sim/systems/combat';
import { createV07WorldInit } from './bots/campaignBots';
import { createTestRegistry } from './helpers/testRegistry';

/* ------------------------------------------------------------------ */
/* Boss / home-stage inventory (6 Core + 9 Classic)                    */
/* ------------------------------------------------------------------ */

const CORE_BOSS_IDS: readonly BossId[] = ['boss_s1_colossus', 'boss_s2_dreadnought', 'boss_s3_rail_fortress', 'boss_s4_twin_leviathan', 'boss_s5_cryo_carrier', 'boss_s6_otakebi'];

/** Classic Stage 1 has no end boss; Stages 2–10 each own one. */
const CLASSIC_BOSS_IDS: readonly BossId[] = CLASSIC_SECTOR_ORDER.flatMap((id) => {
  const bossId = CLASSIC_SECTORS[id]?.bossId ?? null;
  return bossId === null ? [] : [bossId];
});

const ALL_BOSS_IDS: readonly BossId[] = [...CORE_BOSS_IDS, ...CLASSIC_BOSS_IDS];

function homeSectorOf(registry: ContentRegistry, bossId: BossId): CampaignSectorId {
  for (const id of registry.sectorOrder) {
    if (registry.sectors[id]?.bossId === bossId) return id;
  }
  for (const id of registry.classicSectorOrder ?? []) {
    if (registry.classicSectors?.[id]?.bossId === bossId) return id;
  }
  throw new Error(`no home sector for ${bossId}`);
}

/** `SectorDef.bossHpMultBps` of the boss's canonical stage (default 10_000). */
function stageMultBps(registry: ContentRegistry, bossId: BossId): number {
  return resolveSectorDef(registry, homeSectorOf(registry, bossId)).bossHpMultBps ?? DEFAULT_BOSS_HP_MULT_BPS;
}

interface LaunchOpts {
  readonly registry?: ContentRegistry;
  readonly arcadePure?: boolean;
  readonly threatRank?: number;
  readonly coop?: boolean;
  readonly runKind?: 'campaign' | 'boss_practice' | 'drop_in';
}

/** Solo campaign world parked at `bossId`'s home stage (or an explicit `sectorId`). */
function worldAt(registry: ContentRegistry, sectorId: CampaignSectorId, opts: LaunchOpts = {}): WorldState {
  const init = createV07WorldInit({
    seed: 7,
    sectorId,
    registry,
    weapons: ['wpn_spread', opts.coop ? 'wpn_spread' : null],
    arcadePure: opts.arcadePure ?? false,
    threatRank: opts.threatRank ?? 0,
    runKind: opts.runKind ?? 'campaign',
  });
  return createWorldState(init);
}

function bossWorld(bossId: BossId, opts: LaunchOpts = {}, sectorId?: CampaignSectorId): WorldState {
  const registry = opts.registry ?? CONTENT_REGISTRY;
  const world = worldAt(registry, sectorId ?? homeSectorOf(registry, bossId), opts);
  spawnBoss(world, bossId, registry);
  return world;
}

function bossParts(world: WorldState): number {
  let count = 0;
  for (let i = 0; i < BOSS_RESERVED_SLOTS; i++) {
    const slot = world.pools.enemies[i];
    if (slot?.active && slot.bossPartId !== null) count += 1;
  }
  return count;
}

/** Parts a fresh phase-0 spawn puts on the field (staged parts join on later phases). */
function phaseZeroPartCount(bossId: BossId): number {
  return CONTENT_REGISTRY.bosses[bossId].parts.filter((p) => (p.activeFromPhase ?? 0) === 0).length;
}

function totalBossDamageSub(world: WorldState): number {
  let damage = 0;
  for (let i = 0; i < BOSS_RESERVED_SLOTS; i++) {
    const slot = world.pools.enemies[i];
    if (slot?.active && slot.bossPartId !== null) damage += slot.maxHpSub - slot.hpSub;
  }
  return damage;
}

/** Fires one Smart Bomb from P1 (instant drop) and returns the boss damage it dealt. */
function detonate(world: WorldState, registry: ContentRegistry = CONTENT_REGISTRY): number {
  const before = totalBossDamageSub(world);
  world.players[0].bombs = 1;
  world.players[0].iFrames = 0;
  stepBombsAndDeathbombs(world, [INPUT_BIT.BOMB, 0], [INPUT_BIT.BOMB, 0], registry);
  stepBombsAndDeathbombs(world, [0, 0], [0, 0], registry);
  return totalBossDamageSub(world) - before;
}

/* ------------------------------------------------------------------ */
/* Inventory                                                           */
/* ------------------------------------------------------------------ */

describe('v0.7 boss bomb budget — inventory', () => {
  it('covers exactly the 6 Core and 9 Classic bosses (Classic Stage 1 has no end boss)', () => {
    expect(CORE_BOSS_IDS).toHaveLength(6);
    expect(CLASSIC_BOSS_IDS).toHaveLength(9);
    expect(ALL_BOSS_IDS).toHaveLength(15);
    expect(new Set(ALL_BOSS_IDS).size).toBe(15);
    expect(CLASSIC_SECTORS.classic_s1?.bossId).toBeNull();
    for (const bossId of CORE_BOSS_IDS) expect(BOSSES[bossId].id).toBe(bossId);
    for (const bossId of CLASSIC_BOSS_IDS) expect(CLASSIC_BOSSES[bossId as keyof typeof CLASSIC_BOSSES].id).toBe(bossId);
    // Every boss resolves a canonical home stage that names it as its `bossId`.
    for (const bossId of ALL_BOSS_IDS) {
      const home = homeSectorOf(CONTENT_REGISTRY, bossId);
      expect(resolveSectorDef(CONTENT_REGISTRY, home).bossId, bossId).toBe(bossId);
      expect(isClassicSectorId(home), bossId).toBe(bossId.startsWith('boss_c'));
    }
  });

  it('every authored bombDamageCapSub is positive and small enough for one leading hardpoint to absorb a full bomb', () => {
    for (const bossId of ALL_BOSS_IDS) {
      const def = CONTENT_REGISTRY.bosses[bossId];
      expect(def.bombDamageCapSub, bossId).toBeGreaterThan(0);
      const hardpoints = def.parts.filter((p) => p.role !== 'core');
      expect(hardpoints.length, bossId).toBeGreaterThan(0);
      // Declared hardpoints come before the core in slot order for every Core boss (the core is first for Classic,
      // but Pass 1 skips cores), so the leading open hardpoint absorbs the budget before any core is touched.
      expect(hardpoints[0]!.maxHpSub, bossId).toBeGreaterThanOrEqual(def.bombDamageCapSub);
    }
  });
});

/* ------------------------------------------------------------------ */
/* Scaling contract                                                    */
/* ------------------------------------------------------------------ */

describe('v0.7 boss bomb budget — stage × Arcade-Pure scaling only', () => {
  it('spawnBoss sets bombDamageCapSub = scaleBps(def.bombDamageCapSub, home-stage bossHpMultBps) for all 15 bosses', () => {
    for (const bossId of ALL_BOSS_IDS) {
      const def = CONTENT_REGISTRY.bosses[bossId];
      const world = bossWorld(bossId);
      expect(world.boss.active, bossId).toBe(true);
      expect(world.boss.bossId, bossId).toBe(bossId);
      expect(world.boss.bombDamageCapSub, bossId).toBe(scaleBps(def.bombDamageCapSub, stageMultBps(CONTENT_REGISTRY, bossId)));
      expect(bossParts(world), bossId).toBe(phaseZeroPartCount(bossId));
      // Never Threat or co-op scaled at default launch.
      expect(world.rules.threatRank, bossId).toBe(0);
      expect(world.mode, bossId).toBe('solo');
    }
  });

  it('an authored stage multiplier flows into the cap (S1 9_400 bps -> 22_372; Classic C2 9_000 bps -> 19_152)', () => {
    const registry = createTestRegistry({
      sectors: { ...CONTENT_REGISTRY.sectors, sec_1_emerald_foothills: { ...CONTENT_REGISTRY.sectors.sec_1_emerald_foothills, bossHpMultBps: 9_400 } as SectorDef },
      classicSectors: {
        ...CLASSIC_SECTORS,
        classic_s2: { ...CLASSIC_SECTORS.classic_s2, bossHpMultBps: 9_000 },
      },
    });
    expect(stageMultBps(registry, 'boss_s1_colossus')).toBe(9_400);
    expect(stageMultBps(registry, 'boss_c2_gantry')).toBe(9_000);
    expect(bossWorld('boss_s1_colossus', { registry }).boss.bombDamageCapSub).toBe(scaleBps(23_800, 9_400));
    expect(bossWorld('boss_s1_colossus', { registry }).boss.bombDamageCapSub).toBe(22_372);
    expect(bossWorld('boss_c2_gantry', { registry }).boss.bombDamageCapSub).toBe(scaleBps(21_280, 9_000));
    expect(bossWorld('boss_c2_gantry', { registry }).boss.bombDamageCapSub).toBe(19_152);
    // Untouched stages keep their authored multiplier (S6 Sky Citadel 7_500 bps in the 10-sector Core campaign).
    expect(stageMultBps(registry, 'boss_s6_otakebi')).toBe(7_500);
    expect(stageMultBps(registry, 'boss_s6_otakebi')).toBe(stageMultBps(CONTENT_REGISTRY, 'boss_s6_otakebi'));
    // ... and the stage-scaled budget is what the combat bomb path enforces.
    const staged = bossWorld('boss_s1_colossus', { registry });
    snapshotBossArmorAtTickStart(staged);
    expect(detonate(staged, registry)).toBe(22_372);
  });

  it('Arcade Pure composes ARCADE_PURE_BOSS_HP_BPS (0.85x) on top of the stage multiplier for every boss', () => {
    expect(ARCADE_PURE_BOSS_HP_BPS).toBe(8_500);
    for (const bossId of ALL_BOSS_IDS) {
      const def = CONTENT_REGISTRY.bosses[bossId];
      const stage = stageMultBps(CONTENT_REGISTRY, bossId);
      const pure = bossWorld(bossId, { arcadePure: true });
      expect(pure.rules.arcadePure, bossId).toBe(true);
      expect(pure.boss.bombDamageCapSub, bossId).toBe(scaleBps(scaleBps(def.bombDamageCapSub, stage), ARCADE_PURE_BOSS_HP_BPS));
      expect(pure.boss.bombDamageCapSub, bossId).toBeLessThan(scaleBps(def.bombDamageCapSub, stage));
    }
  });

  it('Threat Rank 5 scales core HP but never the bomb cap (all 15 bosses)', () => {
    const threat5 = THREAT_RANKS[5]!.bossHpBps;
    expect(threat5).toBeGreaterThan(10_000);
    for (const bossId of ALL_BOSS_IDS) {
      const t0 = bossWorld(bossId);
      const t5 = bossWorld(bossId, { threatRank: 5 });
      expect(t5.rules.threatRank, bossId).toBe(5);
      expect(t5.boss.bombDamageCapSub, bossId).toBe(t0.boss.bombDamageCapSub);
      expect(t5.boss.coreMaxHpSub, bossId).toBe(scaleBps(t0.boss.coreMaxHpSub, threat5));
    }
  });

  it('2P co-op scales core HP 1.8x but never the bomb cap (all 15 bosses)', () => {
    expect(COOP_BOSS_HP_SCALE_BPS).toBe(18_000);
    for (const bossId of ALL_BOSS_IDS) {
      const solo = bossWorld(bossId);
      const coop = bossWorld(bossId, { coop: true });
      expect(coop.mode, bossId).toBe('coop');
      expect(coop.players[1].active, bossId).toBe(true);
      expect(coop.boss.bombDamageCapSub, bossId).toBe(solo.boss.bombDamageCapSub);
      expect(coop.boss.coreMaxHpSub, bossId).toBe(scaleBps(solo.boss.coreMaxHpSub, COOP_BOSS_HP_SCALE_BPS));
    }
  });

  it('Boss Practice away from the home stage still resolves the canonical home-stage multiplier', () => {
    const registry = createTestRegistry({
      sectors: { ...CONTENT_REGISTRY.sectors, sec_1_emerald_foothills: { ...CONTENT_REGISTRY.sectors.sec_1_emerald_foothills, bossHpMultBps: 9_400 } as SectorDef },
    });
    // Fought inside Sector 3 (authored 9_100 bps) as a Boss Practice target: the cap follows Sector 1 (9_400 bps).
    const world = worldAt(registry, 'sec_3_foundry_rail', { runKind: 'boss_practice' });
    expect(world.timeline.sectorId).toBe('sec_3_foundry_rail');
    expect(world.rules.runKind).toBe('boss_practice');
    expect(stageMultBps(registry, 'boss_s3_rail_fortress')).toBe(9_100);
    spawnBoss(world, 'boss_s1_colossus', registry);
    expect(world.boss.bombDamageCapSub).toBe(scaleBps(23_800, 9_400));
    expect(world.boss.coreMaxHpSub).toBe(scaleBps(420_000, 9_400));
  });
});

/* ------------------------------------------------------------------ */
/* Combat enforcement                                                  */
/* ------------------------------------------------------------------ */

describe('v0.7 boss bomb budget — enforced at the combat bomb cap', () => {
  it('one Smart Bomb deals exactly bombDamageCapSub to boss parts on every one of the 15 bosses', () => {
    for (const bossId of ALL_BOSS_IDS) {
      const world = bossWorld(bossId);
      const cap = world.boss.bombDamageCapSub;
      expect(cap, bossId).toBeGreaterThan(0);
      snapshotBossArmorAtTickStart(world);
      const dealt = detonate(world);
      expect(dealt, bossId).toBe(cap);
      expect(world.boss.lastBombDamageTick, bossId).toBe(world.tick);
      expect(bossParts(world), bossId).toBe(phaseZeroPartCount(bossId)); // nothing destroyed by 3.5%
    }
  });

  it('the 240 t anti-cheese window zeroes later bombs on the boss (bullet wipe kept), then the budget refills to the cap', () => {
    expect(BOSS_BOMB_DAMAGE_COOLDOWN_TICKS).toBe(240);
    for (const bossId of ['boss_s1_colossus', 'boss_s6_otakebi', 'boss_c5_hover_tank', 'boss_c10_mega_fortress'] as const) {
      const world = bossWorld(bossId);
      const cap = world.boss.bombDamageCapSub;
      snapshotBossArmorAtTickStart(world);
      expect(detonate(world), bossId).toBe(cap);

      // A second bomb inside the window: 0 boss damage, but the bullet wipe still fires.
      for (let i = 0; i < 10; i++) {
        const idx = world.pools.enemyBullets.findIndex((b) => !b.active);
        const b = world.pools.enemyBullets[idx];
        if (b === undefined) break;
        b.active = true;
        b.x = 10_000 + i * 512;
        b.y = 10_000;
        b.radiusFx = 256;
        b.maxAgeTicks = 600;
        b.grazeEligible = false;
      }
      const tickBefore = world.tick;
      expect(detonate(world), bossId).toBe(0);
      expect(world.pools.enemyBullets.some((b) => b.active), bossId).toBe(false);
      expect(world.boss.lastBombDamageTick, bossId).toBe(tickBefore);

      // After the window the full budget is available again.
      world.tick = tickBefore + BOSS_BOMB_DAMAGE_COOLDOWN_TICKS;
      expect(detonate(world), bossId).toBe(cap);
    }
  });

  it('Arcade Pure bombs are capped by the 0.85x budget at the combat cap too', () => {
    for (const bossId of ALL_BOSS_IDS) {
      const world = bossWorld(bossId, { arcadePure: true });
      const def = CONTENT_REGISTRY.bosses[bossId];
      const stage = stageMultBps(CONTENT_REGISTRY, bossId);
      const expected = scaleBps(scaleBps(def.bombDamageCapSub, stage), ARCADE_PURE_BOSS_HP_BPS);
      expect(world.boss.bombDamageCapSub, bossId).toBe(expected);
      snapshotBossArmorAtTickStart(world);
      expect(detonate(world), bossId).toBe(expected);
    }
  });
});
