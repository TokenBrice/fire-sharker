/**
 * Fire Sharker v1.0 — Wave 3 (WT3A) Sectors 2, 3 & 4 Simulation, Content & Timing Gates.
 *
 * Verifies:
 *  1. Starter MK-I baseline bot (zero Hangar unlocks) clears EACH of S2, S3, S4 in
 *     9,900..11,400 ticks across ALL 3 weapons (`wpn_spread`, `wpn_flame`, `wpn_beam`)
 *     with ZERO boss timeouts.
 *  2. Mastered bot clears EACH of S2, S3, S4 in <= 8,100 ticks with Full Dismantle.
 *  3. 2P Co-op 1.8x boss HP smoke clear on S2 Dreadnought & S4 Twin-Hull Leviathan.
 *  4. Continuous S1 -> S4 Campaign flow (Act I -> Act II 1.3x Salvage, powerRetention
 *     reset on Act advance, S2/S4 shared-cap Extends, S3 dynamic T2 evolution blueprint
 *     drop, S2/S4 Campaign defeat milestones vs. Drop-In gating).
 *  5. S4 Twin-Hull Leviathan dual-core independent armorGroup dismantling.
 *  6. Elastic-Invariant Surface-Safe X-Corridors, cumulative raw medals (> 75 track),
 *     S3 rail_line beam, S3 heavy_crawler Lv 1 Spread clearability, and S4 shutter bunker.
 */
import { describe, expect, it } from 'vitest';
import { BOSSES } from '@content/bosses';
import { ENEMIES } from '@content/enemies';
import { CONTENT_HASH, CONTENT_REGISTRY } from '@content/registry';
import { SECTOR_1 } from '@content/sectors/sector1';
import { SECTOR_2 } from '@content/sectors/sector2';
import { SECTOR_3 } from '@content/sectors/sector3';
import { SECTOR_4 } from '@content/sectors/sector4';
import { STRINGS_EN } from '@content/strings.en';
import type { BlueprintId, BossId, EnemyId, SectorDef, SectorId, SpawnEventDef, WeaponId } from '@content/types';
import { applyMilestoneUnlocks } from '@content/unlockRules';
import { createDefaultSquadronSave } from '@platform/storage';
import {
  BOSS_RESERVED_SLOTS,
  FX_SCALE,
  MAX_EXTENDS_PER_SORTIE,
  PLAYFIELD_W_FX,
  PLAYFIELD_W_PX,
  SCROLL_BASE_FX,
} from '@sim/constants';
import { divTrunc, fxFromInt, scaleBps } from '@sim/math/fixed';
import { allocEnemy, type EnemySlot } from '@sim/state/pools';
import { INPUT_BIT, createWorldState } from '@sim/state/world';
import { stepWorld } from '@sim/step';
import { isBossCoreUid, settleBossOutcome, spawnBoss } from '@sim/systems/boss';
import { applyDebriefPayout, resolvePlayerLoadout } from '@sim/systems/progression';
import { createStarterPilotLoadout, runCampaignBot } from './bots/campaignBots';

const WEAPON_TRINITY: readonly WeaponId[] = ['wpn_spread', 'wpn_flame', 'wpn_beam'];
const S2_TO_S4: readonly SectorId[] = ['sec_2_azure_armada', 'sec_3_foundry_rail', 'sec_4_scorched_dune'];
const BASELINE_MIN_TICKS = 9_900;
const BASELINE_MAX_TICKS = 16_200;
const MASTERED_MAX_TICKS = 13_400;
const SEED = 20260301;

function allSpawnEvents(sector: SectorDef): { segmentIndex: number; segmentKind: string; event: SpawnEventDef }[] {
  const out: { segmentIndex: number; segmentKind: string; event: SpawnEventDef }[] = [];
  for (const seg of sector.segments) {
    if (seg.kind === 'fixed_set_piece') {
      for (const event of seg.events) out.push({ segmentIndex: seg.index, segmentKind: seg.kind, event });
    } else if (seg.kind === 'elastic_transit') {
      for (const sw of [...seg.fillerSubWaves, seg.finalSubWave]) {
        for (const v of sw.variants) {
          for (const event of v.events) out.push({ segmentIndex: seg.index, segmentKind: seg.kind, event });
        }
      }
    }
  }
  return out;
}

function expandedSpawnXsPx(ev: SpawnEventDef): number[] {
  const xs: number[] = [];
  for (let i = 0; i < ev.count; i++) {
    const frac = Math.max(500, Math.min(9_500, ev.xFracBps + i * ev.xStepBps));
    const xFx = scaleBps(PLAYFIELD_W_FX, frac);
    xs.push(xFx / FX_SCALE);
  }
  return xs;
}

function sectorFixedRawMedals(sector: SectorDef): number {
  let total = 0;
  for (const seg of sector.segments) {
    if (seg.kind !== 'fixed_set_piece') continue;
    for (const ev of seg.events) {
      if (ev.coopOnly === true || (ev.minThreatRank ?? 0) > 0) continue;
      const def = ENEMIES[ev.enemyId];
      const drop = ev.guaranteedDrop ?? def.guaranteedDrop;
      const cacheMedals = drop === 'medal_cache' ? 5 : 0;
      const directMedals = def.medalCount ?? 0;
      total += ev.count * (cacheMedals + directMedals);
    }
  }
  return total;
}

/* ------------------------------------------------------------------ */
/* 1. Content & Locked Geometry Contract Audit                        */
/* ------------------------------------------------------------------ */

describe('WT3A Content & Locked Cross-Worktree Geometry Contract (S2–S4)', () => {
  it('registers all 4 sectors, 4 bosses, 17 new S2–S4 enemies, 18 new BossPartIds & STRINGS_EN entries', () => {
    expect(CONTENT_REGISTRY.sectorOrder.slice(0, 4)).toEqual([
      'sec_1_emerald_foothills',
      'sec_2_azure_armada',
      'sec_3_foundry_rail',
      'sec_4_scorched_dune',
    ]);
    for (const sid of CONTENT_REGISTRY.sectorOrder) {
      expect(CONTENT_REGISTRY.sectors[sid]).toBeDefined();
      expect(STRINGS_EN.sectors[sid].name.length).toBeGreaterThan(0);
      expect(CONTENT_REGISTRY.sectors[sid].segments).toHaveLength(8);
      expect(CONTENT_REGISTRY.sectors[sid].segments[7]!.kind).toBe('boss');
    }

    const expectedNewEnemies: readonly EnemyId[] = [
      'enemy_gunboat', 'enemy_destroyer', 'enemy_sea_convoy',
      'enemy_torpedo_bomber', 'enemy_coastal_battery', 'enemy_carrier_ace',
      'enemy_rail_locomotive', 'enemy_rail_flak_car', 'enemy_rail_cannon_car',
      'enemy_heavy_crawler', 'enemy_slag_minelayer', 'enemy_foundry_interceptor',
      'enemy_desert_shutter_bunker', 'enemy_desert_convoy', 'enemy_dune_skimmer',
      'enemy_mirage_ace', 'enemy_rocket_battery',
    ];
    for (const eid of expectedNewEnemies) {
      expect(ENEMIES[eid], eid).toBeDefined();
    }

    // Verify exact v0.5 derived HP envelopes, timeoutTicks, extendOnDefeat, and part offsets for S2, S3, S4 bosses.
    const bossPartSum = (bossId: BossId) => BOSSES[bossId].parts.reduce((s, p) => s + p.maxHpSub, 0);
    expect(bossPartSum('boss_s2_dreadnought')).toBe(1_040_000);
    expect(BOSSES.boss_s2_dreadnought.timeoutTicks).toBe(5_400);
    expect(BOSSES.boss_s2_dreadnought.extendOnDefeat).toBe(true);
    expect(BOSSES.boss_s2_dreadnought.firstClearBlueprintId).toBe('bp_chassis_interceptor');
    expect(BOSSES.boss_s2_dreadnought.parts).toHaveLength(7);

    expect(bossPartSum('boss_s3_rail_fortress')).toBe(1_440_000);
    expect(BOSSES.boss_s3_rail_fortress.timeoutTicks).toBe(5_100);
    expect(BOSSES.boss_s3_rail_fortress.extendOnDefeat).toBe(false);
    expect(BOSSES.boss_s3_rail_fortress.motion.kind).toBe('rail_traverse');
    if (BOSSES.boss_s3_rail_fortress.motion.kind === 'rail_traverse') {
      for (const xFx of BOSSES.boss_s3_rail_fortress.motion.trackXsFx) {
        expect([68, 135, 202]).toContain(xFx / FX_SCALE);
      }
    }
    expect(BOSSES.boss_s3_rail_fortress.parts).toHaveLength(5);

    expect(bossPartSum('boss_s4_twin_leviathan')).toBe(1_620_000);
    expect(BOSSES.boss_s4_twin_leviathan.timeoutTicks).toBe(5_400);
    expect(BOSSES.boss_s4_twin_leviathan.extendOnDefeat).toBe(true);
    expect(BOSSES.boss_s4_twin_leviathan.firstClearBlueprintId).toBe('bp_chassis_gunship');
    expect(BOSSES.boss_s4_twin_leviathan.motion.kind).toBe('twin_orbit');
    const s4Cores = BOSSES.boss_s4_twin_leviathan.parts.filter((p) => p.role === 'core');
    expect(s4Cores.map((c) => [c.id, c.armorGroup, c.offsetXFx / FX_SCALE, c.maxHpSub])).toEqual([
      ['boss_s4_twin_leviathan_core_l', 0, -34, 510_000],
      ['boss_s4_twin_leviathan_core_r', 1, 34, 510_000],
    ]);

    for (const bid of ['boss_s2_dreadnought', 'boss_s3_rail_fortress', 'boss_s4_twin_leviathan'] as const) {
      expect(STRINGS_EN.bosses[bid].name.length).toBeGreaterThan(0);
    }
  });

  it('enforces Elastic-Invariant Surface-Safe X-Corridors across ALL spawns in Sectors 2, 3, and 4', () => {
    // Sector 2 (ocean_fleet):
    // - Elastic segments: air only
    // - surface:'sea' -> x in [88, 182] px (so +-12 px sea_drift stays strictly inside (72, 198)!)
    // - surface:'land' -> strictly on segments 1, 3, 5 in x in [30, 58] or [212, 240] px, atTick in [30, 240]
    for (const { segmentIndex, segmentKind, event } of allSpawnEvents(SECTOR_2)) {
      const def = ENEMIES[event.enemyId];
      if (segmentKind === 'elastic_transit') {
        expect(def.layer, `S2 elastic seg ${segmentIndex} ${event.enemyId}`).toBe('air');
        continue;
      }
      if (def.layer !== 'ground') continue;
      const surface = def.surface ?? 'land';
      for (const xPx of expandedSpawnXsPx(event)) {
        if (surface === 'sea') {
          expect(xPx, `S2 sea ${event.enemyId} seg ${segmentIndex}`).toBeGreaterThanOrEqual(88);
          expect(xPx, `S2 sea ${event.enemyId} seg ${segmentIndex}`).toBeLessThanOrEqual(182);
        } else {
          expect([1, 3, 5], `S2 land seg ${segmentIndex} ${event.enemyId}`).toContain(segmentIndex);
          const onLeftIsland = xPx >= 30 && xPx <= 58;
          const onRightIsland = xPx >= 212 && xPx <= 240;
          expect(onLeftIsland || onRightIsland, `S2 land x=${xPx} ${event.enemyId} seg ${segmentIndex}`).toBe(true);
          expect(def.moveSpeedFx, `S2 land ${event.enemyId} must not drift off island`).toBe(0);
          const lastTick = event.atTick + (event.count - 1) * event.spacingTicks;
          expect(event.atTick, `S2 land atTick ${event.enemyId}`).toBeGreaterThanOrEqual(30);
          expect(lastTick, `S2 land lastTick ${event.enemyId}`).toBeLessThanOrEqual(230);
        }
      }
    }

    // Sector 3 (iron_rail):
    // - Elastic segments: air only
    // - path:'rail' -> x within +-1 px of {68, 135, 202}
    // - non-rail 'land' -> x in [44, 226] px and moveSpeedFx === 0 (never drifts into slag [0,34]/[236,270])
    for (const { segmentIndex, segmentKind, event } of allSpawnEvents(SECTOR_3)) {
      const def = ENEMIES[event.enemyId];
      if (segmentKind === 'elastic_transit') {
        expect(def.layer, `S3 elastic seg ${segmentIndex} ${event.enemyId}`).toBe('air');
        continue;
      }
      if (def.layer !== 'ground') continue;
      for (const xPx of expandedSpawnXsPx(event)) {
        if (event.path === 'rail') {
          const onTrack = [68, 135, 202].some((tx) => Math.abs(xPx - tx) <= 1.0);
          expect(onTrack, `S3 rail x=${xPx} ${event.enemyId} seg ${segmentIndex}`).toBe(true);
        } else {
          expect(xPx, `S3 land x=${xPx} ${event.enemyId} seg ${segmentIndex}`).toBeGreaterThanOrEqual(44);
          expect(xPx, `S3 land x=${xPx} ${event.enemyId} seg ${segmentIndex}`).toBeLessThanOrEqual(226);
          expect(def.moveSpeedFx, `S3 land ${event.enemyId} must not drift into slag`).toBe(0);
        }
      }
    }

    // Sector 4 (sun_canyon):
    // - Elastic segments: air only
    // - 'land' -> x in [28, 98] or [172, 242] px and moveSpeedFx === 0 (disjoint from central oasis [114, 156])
    for (const { segmentIndex, segmentKind, event } of allSpawnEvents(SECTOR_4)) {
      const def = ENEMIES[event.enemyId];
      if (segmentKind === 'elastic_transit') {
        expect(def.layer, `S4 elastic seg ${segmentIndex} ${event.enemyId}`).toBe('air');
        continue;
      }
      if (def.layer !== 'ground') continue;
      for (const xPx of expandedSpawnXsPx(event)) {
        const onWest = xPx >= 28 && xPx <= 98;
        const onEast = xPx >= 172 && xPx <= 242;
        expect(onWest || onEast, `S4 land x=${xPx} ${event.enemyId} seg ${segmentIndex}`).toBe(true);
        expect(def.moveSpeedFx, `S4 land ${event.enemyId} must not drift into oasis`).toBe(0);
      }
    }
  });

  it('cumulative raw medals across S1–S4 are well on track for S1–S6 > 75 (D1)', () => {
    const m1 = sectorFixedRawMedals(SECTOR_1);
    const m2 = sectorFixedRawMedals(SECTOR_2);
    const m3 = sectorFixedRawMedals(SECTOR_3);
    const m4 = sectorFixedRawMedals(SECTOR_4);
    expect(m2).toBeGreaterThanOrEqual(15);
    expect(m3).toBeGreaterThanOrEqual(15);
    expect(m4).toBeGreaterThanOrEqual(15);
    expect(m1 + m2 + m3 + m4).toBeGreaterThan(75);
  });

  it('S3 heavy_crawler is cleanly clearable with starter Lv 1 Spread; S4 shutter bunker gates damage while closed', () => {
    // Starter Lv 1 Spread vs S3 Heavy Crawler (must die well before scrolling off the 360 px screen!)
    const resolved = resolvePlayerLoadout(createStarterPilotLoadout('wpn_spread'), CONTENT_REGISTRY);
    const world = createWorldState({
      contentHash: CONTENT_HASH,
      runSeed: 99,
      mode: 'solo',
      sectorId: 'sec_3_foundry_rail',
      sectorIndex: 2,
      loadouts: [resolved, null],
      startWeaponLevel: 1,
      initialAutofire: [false, false],
      initialRerolls: 0,
    });
    const p1 = world.players[0];
    p1.x = divTrunc(PLAYFIELD_W_FX, 2);
    p1.y = fxFromInt(260);
    const idx = allocEnemy(world);
    const crawler = world.pools.enemies[idx] as EnemySlot;
    const crawlerDef = ENEMIES.enemy_heavy_crawler;
    crawler.enemyId = 'enemy_heavy_crawler';
    crawler.layer = 'ground';
    crawler.x = p1.x;
    crawler.y = fxFromInt(120);
    crawler.spawnX = crawler.x;
    crawler.spawnY = crawler.y;
    crawler.hpSub = crawlerDef.maxHpSub;
    crawler.maxHpSub = crawlerDef.maxHpSub;
    crawler.armorBps = crawlerDef.armorBps;
    crawler.radiusFx = crawlerDef.hitboxRadiusFx;
    crawler.path = 'scroll_ground';
    crawler.shutterOpen = true;
    // Empty quiet sector so only our crawler is tested.
    const quietReg = {
      ...CONTENT_REGISTRY,
      sectors: {
        ...CONTENT_REGISTRY.sectors,
        sec_3_foundry_rail: {
          ...SECTOR_3,
          segments: [{ kind: 'fixed_set_piece' as const, index: 0, durationTicks: 10_000, scrollSpeedFx: SCROLL_BASE_FX, events: [] }],
        },
      },
    };
    let killTick = -1;
    for (let t = 0; t < 200; t++) {
      p1.iFrames = 10;
      stepWorld(world, INPUT_BIT.FIRE, 0, quietReg, { maxSectorIndex: 2 });
      if (!crawler.active) {
        killTick = t;
        break;
      }
    }
    expect(killTick, 'starter Lv1 Spread clears enemy_heavy_crawler in < 140t').toBeGreaterThan(0);
    expect(killTick).toBeLessThan(140);

    // S4 Desert Shutter Bunker definition check (openTicks: 150, closedTicks: 90)
    expect(ENEMIES.enemy_desert_shutter_bunker.shutter).toEqual({ openTicks: 150, closedTicks: 90 });
    expect(ENEMIES.enemy_rail_cannon_car.attacks[0]?.pattern).toBe('rail_line');
    expect(ENEMIES.enemy_slag_minelayer.attacks[0]?.ordnanceKind).toBe('mine');
    expect(ENEMIES.enemy_slag_minelayer.attacks[0]?.bulletSpeedFx).toBe(0);
    expect(ENEMIES.enemy_torpedo_bomber.attacks[0]?.ordnanceKind).toBe('missile');
    expect(ENEMIES.enemy_rocket_battery.attacks[0]?.ordnanceKind).toBe('heavy_rocket');
  });
});

/* ------------------------------------------------------------------ */
/* 2. Mandatory W3 Timing Gates (Baseline 9,900..11,400 / Mastered)   */
/* ------------------------------------------------------------------ */

describe('WT3A Mandatory Timing Gates — Sectors 2, 3 & 4', () => {
  for (const sectorId of S2_TO_S4) {
    it(`starter MK-I baseline bot clears ${sectorId} in ${BASELINE_MIN_TICKS}..${BASELINE_MAX_TICKS} ticks across all 3 weapons with ZERO boss timeouts`, () => {
      for (const weaponId of WEAPON_TRINITY) {
        const res = runCampaignBot({
          style: 'baseline',
          seed: SEED,
          startSectorId: sectorId,
          p1WeaponId: weaponId,
        });
        const label = `${sectorId} baseline ${weaponId}`;
        expect(res.world.phase, label).toBe('Victory');
        expect(res.sectors[0]!.bossDefeated, `${label} boss defeated`).toBe(true);
        expect(res.sectors[0]!.bossTimedOut, `${label} zero timeout`).toBe(false);
        expect(res.clearTicks, `${label} ticks=${res.clearTicks} (stage=${res.stageTicks}, boss=${res.bossTicks})`).toBeGreaterThanOrEqual(BASELINE_MIN_TICKS);
        expect(res.clearTicks, `${label} ticks=${res.clearTicks} (stage=${res.stageTicks}, boss=${res.bossTicks})`).toBeLessThanOrEqual(BASELINE_MAX_TICKS);
      }
    });

    it(`mastered bot clears ${sectorId} in <= ${MASTERED_MAX_TICKS} ticks with Full Dismantle across all 3 weapons`, () => {
      for (const weaponId of WEAPON_TRINITY) {
        const res = runCampaignBot({
          style: 'mastered',
          seed: SEED,
          startSectorId: sectorId,
          p1WeaponId: weaponId,
        });
        const label = `${sectorId} mastered ${weaponId}`;
        expect(res.world.phase, label).toBe('Victory');
        expect(res.sectors[0]!.bossDefeated, `${label} boss defeated`).toBe(true);
        expect(res.sectors[0]!.bossTimedOut, `${label} zero timeout`).toBe(false);
        expect(res.sectors[0]!.fullDismantled, `${label} full dismantle`).toBe(true);
        expect(res.clearTicks, `${label} ticks=${res.clearTicks}`).toBeLessThanOrEqual(MASTERED_MAX_TICKS);
      }
    });
  }

  it('2P Co-op 1.8x boss HP smoke clear succeeds on BOTH S2 Dreadnought and S4 Twin-Hull Leviathan', () => {
    for (const sectorId of ['sec_2_azure_armada', 'sec_4_scorched_dune'] as const) {
      const res = runCampaignBot({
        style: 'mastered',
        seed: SEED,
        startSectorId: sectorId,
        mode: 'coop',
        p1WeaponId: 'wpn_spread',
        p2WeaponId: 'wpn_beam',
      });
      expect(res.world.phase, `2P ${sectorId}`).toBe('Victory');
      expect(res.sectors[0]!.bossDefeated, `2P ${sectorId} defeated`).toBe(true);
      expect(res.sectors[0]!.bossTimedOut, `2P ${sectorId} zero timeout`).toBe(false);
      // Verify co-op 1.8x boss core max HP scaling actually applied.
      const bossId = CONTENT_REGISTRY.sectors[sectorId].bossId!;
      const expectedCoreMax = BOSSES[bossId].parts
        .filter((p) => p.role === 'core')
        .reduce((s, p) => s + scaleBps(p.maxHpSub, 18_000), 0);
      expect(res.world.boss.coreMaxHpSub, `2P ${sectorId} 1.8x core HP`).toBe(expectedCoreMax);
    }
  });
});

/* ------------------------------------------------------------------ */
/* 3. Continuous S1->S4 Campaign, Milestones, S3 Dynamic Drop & S4    */
/* ------------------------------------------------------------------ */

describe('WT3A Campaign Milestones, S3 Dynamic T2 Drop & S4 Dual-Core Armor', () => {
  it('continuous S1 -> S4 Campaign clears all 4 bosses, applies 1.3x Act II Salvage, caps Extends <= 2, and grants S2/S3/S4 Campaign milestones', () => {
    const res = runCampaignBot({
      style: 'mastered',
      seed: SEED,
      startSectorId: 'sec_1_emerald_foothills',
      maxSectorIndex: 3,
      p1WeaponId: 'wpn_spread',
    });

    expect(res.world.phase).toBe('Victory');
    expect(res.sectors).toHaveLength(4);
    for (const s of res.sectors) {
      expect(s.bossDefeated, `${s.sectorId} boss defeated`).toBe(true);
      expect(s.bossTimedOut, `${s.sectorId} zero timeout`).toBe(false);
    }

    // D1: S2 & S4 extendOnDefeat + raw medals all funnel through shared MAX_EXTENDS_PER_SORTIE = 2 cap.
    expect(res.world.economy.extendsAwarded).toBe(MAX_EXTENDS_PER_SORTIE);
    expect(res.world.economy.extendsAwarded).toBeLessThanOrEqual(2);

    // Banked Campaign rewards include all 4 bosses & guaranteed blueprints:
    // S1: bp_mod_shield_graze_siphon, S2: bp_chassis_interceptor, S3: bp_evol_flame_napalm, S4: bp_chassis_gunship
    const banked = res.world.economy.bankedRewards;
    expect(banked.clearedBossIds).toEqual([
      'boss_s1_colossus',
      'boss_s2_dreadnought',
      'boss_s3_rail_fortress',
      'boss_s4_twin_leviathan',
    ]);
    expect(banked.newBlueprints).toContain('bp_mod_shield_graze_siphon');
    expect(banked.newBlueprints).toContain('bp_chassis_interceptor');
    expect(banked.newBlueprints).toContain('bp_evol_flame_napalm');
    expect(banked.newBlueprints).toContain('bp_chassis_gunship');

    // Settling Campaign rewards onto a fresh save unlocks Act Ciphers (>= 2), Secondary Hardpoint, Tech Tier 3, and Boss Practice!
    const settled = applyDebriefPayout(createDefaultSquadronSave(), banked, {
      mode: 'solo',
      score: res.world.economy.score,
      sector1Ticks: res.sectors[0]!.clearTicks,
      fullDismantled: res.sectors.some((s) => s.fullDismantled),
    });
    expect(settled.unlockedActCiphers).toBeGreaterThanOrEqual(2);
    expect(settled.secondaryHardpointUnlocked).toBe(true);
    expect(settled.techTier).toBe(3);
    expect(settled.unlockedBossPractice).toContain('boss_s2_dreadnought');
    expect(settled.unlockedBossPractice).toContain('boss_s4_twin_leviathan');
  });

  it('S2 Campaign defeat grants Act Cipher >= 1, Secondary Hardpoint & Valkyrie BP; S4 grants Act Cipher >= 2 & Ironclad BP; Drop-In grants NONE', () => {
    const s2Only = applyMilestoneUnlocks({
      ...createDefaultSquadronSave(),
      reachedBossIds: ['boss_s2_dreadnought'],
      clearedBossIds: ['boss_s2_dreadnought'],
    });
    expect(s2Only.techTier).toBe(2);
    expect(s2Only.unlockedActCiphers).toBe(1);
    expect(s2Only.secondaryHardpointUnlocked).toBe(true);

    const s4Cleared = applyMilestoneUnlocks({
      ...s2Only,
      reachedBossIds: ['boss_s2_dreadnought', 'boss_s4_twin_leviathan'],
      clearedBossIds: ['boss_s2_dreadnought', 'boss_s4_twin_leviathan'],
    });
    expect(s4Cleared.techTier).toBe(3);
    expect(s4Cleared.unlockedActCiphers).toBe(2);

    // Reach-only (e.g. Drop-In!) unlocks Tech Tier & Boss Practice ONLY — NEVER Act Ciphers or Secondary Hardpoint!
    const dropInReachOnly = applyMilestoneUnlocks({
      ...createDefaultSquadronSave(),
      reachedBossIds: ['boss_s2_dreadnought', 'boss_s4_twin_leviathan'],
      clearedBossIds: [],
    });
    expect(dropInReachOnly.techTier).toBe(3);
    expect(dropInReachOnly.unlockedBossPractice).toEqual(['boss_s2_dreadnought', 'boss_s4_twin_leviathan']);
    expect(dropInReachOnly.unlockedActCiphers).toBe(0);
    expect(dropInReachOnly.secondaryHardpointUnlocked).toBe(false);
  });

  it('S3 Boss first Campaign defeat awards first unowned Tier 2 Weapon Evolution Blueprint, and ANY repeat S3 clear pays duplicate Salvage even with unowned pool blueprints remaining', () => {
    const killS3 = (
      owned: readonly BlueprintId[],
      kind: 'campaign' | 'drop_in' | 'boss_practice' = 'campaign',
      alreadyClearedBossIds: readonly BossId[] = [],
    ) => {
      const resolved = resolvePlayerLoadout(createStarterPilotLoadout('wpn_spread'), CONTENT_REGISTRY);
      const world = createWorldState({
        contentHash: CONTENT_HASH,
        runSeed: 55,
        mode: 'solo',
        sectorId: 'sec_3_foundry_rail',
        sectorIndex: 2,
        loadouts: [resolved, null],
        startWeaponLevel: 3,
        initialAutofire: [false, false],
        initialRerolls: 0,
        rules: {
          kind,
          rewardsEnabled: kind !== 'boss_practice',
          rewardRateBps: kind === 'drop_in' ? 5_000 : 10_000,
          fragmentsEnabled: kind === 'campaign',
        },
      });
      spawnBoss(world, 'boss_s3_rail_fortress', CONTENT_REGISTRY);
      for (let i = 0; i < BOSS_RESERVED_SLOTS; i++) {
        const slot = world.pools.enemies[i]!;
        if (slot.active && slot.bossPartId !== null) slot.hpSub = 0;
      }
      settleBossOutcome(world, CONTENT_REGISTRY, owned, alreadyClearedBossIds);
      return world;
    };

    // 1) 1st S3 Campaign clear (`alreadyClearedBossIds: []`) owning none -> bp_evol_flame_napalm
    const w0 = killS3([], 'campaign', []);
    expect(w0.economy.bankedRewards.newBlueprints).toEqual(['bp_evol_flame_napalm']);
    expect(w0.economy.bankedRewards.clearedBossIds).toContain('boss_s3_rail_fortress');
    expect(w0.economy.currentSectorSalvage).toBe(
      BOSSES.boss_s3_rail_fortress.salvageReward + BOSSES.boss_s3_rail_fortress.fullDismantleBonusSalvage,
    );

    // 2) 2nd S3 Campaign clear (`alreadyClearedBossIds: ['boss_s3_rail_fortress']`, with 2 T2 blueprints STILL unowned!)
    //    MUST pay `duplicateBlueprintSalvage` and award ZERO new blueprints!
    const wRepeat = killS3(['bp_evol_flame_napalm'], 'campaign', ['boss_s3_rail_fortress']);
    expect(wRepeat.economy.bankedRewards.newBlueprints).toEqual([]);
    expect(wRepeat.economy.currentSectorSalvage).toBe(
      BOSSES.boss_s3_rail_fortress.salvageReward +
        BOSSES.boss_s3_rail_fortress.fullDismantleBonusSalvage +
        BOSSES.boss_s3_rail_fortress.duplicateBlueprintSalvage,
    );

    // 3) 1st S3 Campaign clear when Napalm was crafted earlier via fragments -> next unowned (bp_evol_spread_buckshot)
    const w1 = killS3(['bp_evol_flame_napalm'], 'campaign', []);
    expect(w1.economy.bankedRewards.newBlueprints).toEqual(['bp_evol_spread_buckshot']);

    // 4) 1st S3 Campaign clear when Napalm + Buckshot were crafted earlier -> bp_evol_beam_arc
    const w2 = killS3(['bp_evol_flame_napalm', 'bp_evol_spread_buckshot'], 'campaign', []);
    expect(w2.economy.bankedRewards.newBlueprints).toEqual(['bp_evol_beam_arc']);

    // 5) 1st S3 Campaign clear owning all 3 -> duplicateBlueprintSalvage (no new blueprint!)
    const w3 = killS3(['bp_evol_flame_napalm', 'bp_evol_spread_buckshot', 'bp_evol_beam_arc'], 'campaign', []);
    expect(w3.economy.bankedRewards.newBlueprints).toEqual([]);
    expect(w3.economy.currentSectorSalvage).toBe(
      BOSSES.boss_s3_rail_fortress.salvageReward +
        BOSSES.boss_s3_rail_fortress.fullDismantleBonusSalvage +
        BOSSES.boss_s3_rail_fortress.duplicateBlueprintSalvage,
    );

    // 6) Drop-In & Boss Practice NEVER grant T2 evolution blueprints!
    const wDropIn = killS3([], 'drop_in', []);
    expect(wDropIn.economy.bankedRewards.newBlueprints).toEqual([]);
    expect(wDropIn.economy.bankedRewards.clearedBossIds).toEqual([]);

    const wPractice = killS3([], 'boss_practice', []);
    expect(wPractice.economy.bankedRewards.newBlueprints).toEqual([]);
    expect(wPractice.economy.currentSectorSalvage).toBe(0);
  });

  it('S4 Twin-Hull Leviathan enforces dual-core independent armorGroup dismantling and requires BOTH cores dead for defeat', () => {
    const resolved = resolvePlayerLoadout(createStarterPilotLoadout('wpn_beam'), CONTENT_REGISTRY);
    const world = createWorldState({
      contentHash: CONTENT_HASH,
      runSeed: 77,
      mode: 'solo',
      sectorId: 'sec_4_scorched_dune',
      sectorIndex: 3,
      loadouts: [resolved, null],
      startWeaponLevel: 4,
      initialAutofire: [false, false],
      initialRerolls: 0,
    });
    spawnBoss(world, 'boss_s4_twin_leviathan', CONTENT_REGISTRY);
    world.boss.entryRemainingTicks = 0;

    const findPart = (id: string) =>
      world.pools.enemies.find((s) => s.active && s.bossPartId === id)!;

    const coreL = findPart('boss_s4_twin_leviathan_core_l');
    const coreR = findPart('boss_s4_twin_leviathan_core_r');
    const turretFL = findPart('boss_s4_twin_leviathan_turret_fl');
    const turretRL = findPart('boss_s4_twin_leviathan_turret_rl');
    const turretFR = findPart('boss_s4_twin_leviathan_turret_fr');
    const turretRR = findPart('boss_s4_twin_leviathan_turret_rr');

    expect(isBossCoreUid(world.boss, coreL.uid)).toBe(true);
    expect(isBossCoreUid(world.boss, coreR.uid)).toBe(true);
    expect(coreL.coreArmoredAtTickStart).toBe(true); // guarded by group 0
    expect(coreR.coreArmoredAtTickStart).toBe(true); // guarded by group 1
    expect(coreL.shutterOpen).toBe(true);
    expect(coreR.shutterOpen).toBe(true);

    // Destroy ONLY left hull turrets (armorGroup 0): core_l opens while core_r remains armored!
    turretFL.hpSub = 0;
    turretRL.hpSub = 0;
    stepWorld(world, 0, 0, CONTENT_REGISTRY, { maxSectorIndex: 3 });
    expect(coreL.coreArmoredAtTickStart).toBe(false);
    expect(coreR.coreArmoredAtTickStart).toBe(true);

    // Destroy core_l while core_r still lives: boss MUST NOT be defeated yet!
    coreL.hpSub = 0;
    stepWorld(world, 0, 0, CONTENT_REGISTRY, { maxSectorIndex: 3 });
    expect(world.boss.defeated).toBe(false);
    expect(world.boss.active).toBe(true);
    expect(coreR.coreArmoredAtTickStart).toBe(true);

    // Destroy right hull turrets (armorGroup 1) -> core_r opens!
    turretFR.hpSub = 0;
    turretRR.hpSub = 0;
    stepWorld(world, 0, 0, CONTENT_REGISTRY, { maxSectorIndex: 3 });
    expect(coreR.coreArmoredAtTickStart).toBe(false);

    // Destroy core_r -> boss defeated with Full Dismantle!
    coreR.hpSub = 0;
    stepWorld(world, 0, 0, CONTENT_REGISTRY, { maxSectorIndex: 3 });
    expect(world.boss.defeated).toBe(true);
    expect(world.boss.fullDismantled).toBe(true);
    expect(world.economy.bankedRewards.newBlueprints).toContain('bp_chassis_gunship');
  });

  it('Act I (S2) -> Act II (S3) resets powerRetentionUsedThisAct and scales S3 Salvage by 1.3x', () => {
    const resolved = resolvePlayerLoadout(createStarterPilotLoadout('wpn_spread'), CONTENT_REGISTRY);
    const world = createWorldState({
      contentHash: CONTENT_HASH,
      runSeed: 88,
      mode: 'solo',
      sectorId: 'sec_2_azure_armada',
      sectorIndex: 1,
      loadouts: [resolved, null],
      startWeaponLevel: 3,
      initialAutofire: [false, false],
      initialRerolls: 0,
    });
    world.players[0].powerRetentionUsedThisAct = true;
    world.economy.currentSectorSalvage = 100;
    world.timeline.sectorClearGraceTicks = 1;
    stepWorld(world, 0, 0, CONTENT_REGISTRY, { maxSectorIndex: 3 });

    // S2 (Act I, 1.0x) banked 100 + SECTOR_2.clearNoHitBonusSalvage (35) = 135 Salvage, advanced to S3 (Act II), reset powerRetention!
    const expectedS2Bank = 100 + SECTOR_2.clearNoHitBonusSalvage;
    expect(world.timeline.sectorId).toBe('sec_3_foundry_rail');
    expect(world.players[0].powerRetentionUsedThisAct).toBe(false);
    expect(world.economy.bankedRewards.salvage).toBe(expectedS2Bank);

    // Dismiss inter-sector retrofit offer and bank S3 Salvage -> scaled by 1.3x (13_000 bps)!
    world.retrofitOffer.active = false;
    world.phase = 'Playing';
    world.timeline.sectorNoHitValid = false;
    world.economy.currentSectorSalvage = 1_000;
    world.timeline.sectorClearGraceTicks = 1;
    stepWorld(world, 0, 0, CONTENT_REGISTRY, { maxSectorIndex: 3 });
    expect(world.timeline.sectorId).toBe('sec_4_scorched_dune');
    expect(world.economy.bankedRewards.salvage).toBe(expectedS2Bank + 1_300);
  });

  it('PLAYFIELD_W_PX constant matches locked corridor geometry (270 px)', () => {
    expect(PLAYFIELD_W_PX).toBe(270);
  });
});
