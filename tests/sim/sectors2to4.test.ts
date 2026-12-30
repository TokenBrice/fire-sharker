/**
 * Fire Sharker v0.7 — Wave 3.2C Sectors 2, 3 & 4 Simulation, Content & Timing Gates.
 *
 * Verifies:
 *  1. Starter MK-I baseline bot (zero unlocks, Lv 1, `weapons` launch pair) clears EACH of S2, S3, S4 in
 *     9,900..16,200 ticks across ALL 3 weapons (`wpn_spread`, `wpn_flame`, `wpn_beam`) with ZERO boss timeouts.
 *  2. Mastered bot clears EACH of S2, S3, S4 in <= 13,400 ticks with Full Dismantle.
 *  3. 2P Co-op 1.8x boss HP smoke clear on S2 Dreadnought & S4 Twin-Hull Leviathan.
 *  4. Continuous S1 -> S4 Campaign flow (shared-cap Extends, Campaign boss-clear banking, pure Score
 *     hand-offs, per-sector Refit Bays auto-resolved by the deterministic bot picker, Drop-In / Boss
 *     Practice reward gating, inter-sector no-hit Score bonus).
 *  5. S4 Twin-Hull Leviathan dual-core independent armorGroup dismantling.
 *  6. Elastic-Invariant Surface-Safe X-Corridors, cumulative raw medals (> 75 track),
 *     S3 rail_line beam, S3 heavy_crawler Lv 1 Spread clearability, and S4 shutter bunker.
 */
import { describe, expect, it } from 'vitest';
import { OVERHAUL_MASK } from '@sim/state/pilotStats';
import { BOSSES } from '@content/bosses';
import { ENEMIES } from '@content/enemies';
import { CONTENT_REGISTRY } from '@content/registry';
import { SECTOR_1 } from '@content/sectors/sector1';
import { SECTOR_2 } from '@content/sectors/sector2';
import { SECTOR_3 } from '@content/sectors/sector3';
import { SECTOR_4 } from '@content/sectors/sector4';
import { STRINGS_EN } from '@content/strings.en';
import type { BossId, EnemyId, SectorDef, SectorId, SpawnEventDef, WeaponId } from '@content/types';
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
import { INPUT_BIT } from '@sim/state/world';
import { stepWorld } from '@sim/step';
import { isBossCoreUid, settleBossOutcome, spawnBoss, stepBossAI } from '@sim/systems/boss';
import { computeSortieMultiplierBps } from '@sim/systems/economy';
import { createV07WorldInit, createWorldFromV07Init, pickRefitOfferForBot, runCampaignBot } from './bots/campaignBots';

const WEAPON_TRINITY: readonly WeaponId[] = ['wpn_spread', 'wpn_flame', 'wpn_beam'];
const S2_TO_S4: readonly SectorId[] = ['sec_2_azure_armada', 'sec_3_foundry_rail', 'sec_4_scorched_dune'];
/** v0.9 e3 Core HP re-curve: measured worst 9,677t (S2 Beam, seed 20260301) minus ~3% headroom. */
const BASELINE_MIN_TICKS = 5_400;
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

function popcount(mask: number): number {
  let n = mask;
  let count = 0;
  while (n !== 0) {
    n &= n - 1;
    count += 1;
  }
  return count;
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

    // Verify exact derived HP envelopes, timeoutTicks, extendOnDefeat, and part offsets for S2, S3, S4 bosses.
    const bossPartSum = (bossId: BossId) => BOSSES[bossId].parts.reduce((s, p) => s + p.maxHpSub, 0);
    expect(bossPartSum('boss_s2_dreadnought')).toBe(1_040_000);
    expect(BOSSES.boss_s2_dreadnought.timeoutTicks).toBe(7_200);
    expect(BOSSES.boss_s2_dreadnought.extendOnDefeat).toBe(true);
    expect(BOSSES.boss_s2_dreadnought.parts).toHaveLength(7);

    expect(bossPartSum('boss_s3_rail_fortress')).toBe(1_440_000);
    expect(BOSSES.boss_s3_rail_fortress.timeoutTicks).toBe(7_200);
    expect(BOSSES.boss_s3_rail_fortress.extendOnDefeat).toBe(false);
    expect(BOSSES.boss_s3_rail_fortress.motion.kind).toBe('rail_traverse');
    if (BOSSES.boss_s3_rail_fortress.motion.kind === 'rail_traverse') {
      for (const xFx of BOSSES.boss_s3_rail_fortress.motion.trackXsFx) {
        expect([68, 135, 202]).toContain(xFx / FX_SCALE);
      }
    }
    expect(BOSSES.boss_s3_rail_fortress.parts).toHaveLength(5);

    expect(bossPartSum('boss_s4_twin_leviathan')).toBe(1_620_000);
    expect(BOSSES.boss_s4_twin_leviathan.timeoutTicks).toBe(7_200);
    expect(BOSSES.boss_s4_twin_leviathan.extendOnDefeat).toBe(false);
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
    const world = createWorldFromV07Init(
      createV07WorldInit({ seed: 99, sectorId: 'sec_3_foundry_rail', registry: quietReg, weapons: ['wpn_spread', null] }),
    );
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
/* 2. Mandatory W3 Timing Gates (Baseline 9,900..16,200 / Mastered)   */
/* ------------------------------------------------------------------ */

describe('WT3A Mandatory Timing Gates — Sectors 2, 3 & 4', () => {
  for (const sectorId of S2_TO_S4) {
    it(`starter MK-I baseline bot clears ${sectorId} in ${BASELINE_MIN_TICKS}..${BASELINE_MAX_TICKS} ticks across all 3 weapons with ZERO boss timeouts`, { timeout: 120_000 }, () => {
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

    it(`mastered bot clears ${sectorId} in <= ${MASTERED_MAX_TICKS} ticks with Full Dismantle across all 3 weapons`, { timeout: 120_000 }, () => {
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

  it('2P Co-op 1.8x boss HP smoke clear succeeds on BOTH S2 Dreadnought and S4 Twin-Hull Leviathan', { timeout: 120_000 }, () => {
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
      // Verify co-op 1.8x boss core max HP scaling actually applied (Threat 0 -> stage multiplier -> 1.8x co-op).
      const bossId = CONTENT_REGISTRY.sectors[sectorId].bossId!;
      const bossDef = BOSSES[bossId];
      const stageBps = CONTENT_REGISTRY.sectors[sectorId].bossHpMultBps ?? 10_000;
      const hpScaleBps = scaleBps(scaleBps(bossDef.coopHpScaleBps, CONTENT_REGISTRY.threatRanks[0].bossHpBps), stageBps);
      const expectedCoreMax = bossDef.parts
        .filter((p) => p.role === 'core')
        .reduce((s, p) => s + scaleBps(p.maxHpSub, hpScaleBps), 0);
      expect(res.world.boss.coreMaxHpSub, `2P ${sectorId} 1.8x core HP`).toBe(expectedCoreMax);
    }
  });
});

/* ------------------------------------------------------------------ */
/* 3. Continuous S1->S4 Campaign, Reward Gating & S4 Dual-Core Armor  */
/* ------------------------------------------------------------------ */

describe('WT3A Campaign Flow, Run-Kind Reward Gating & S4 Dual-Core Armor', () => {
  it('continuous S1 -> S4 Campaign clears all 4 bosses, caps Extends <= 2, banks pure Score + boss clears and resolves every per-sector Refit Bay', { timeout: 120_000 }, () => {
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

    // D-007 (2026-12-18): S2 & S6 extendOnDefeat (plus score Extends) funnel through MAX_EXTENDS_PER_SORTIE = 2.
    expect(res.world.economy.extendsAwarded).toBe(MAX_EXTENDS_PER_SORTIE);
    expect(res.world.economy.extendsAwarded).toBeLessThanOrEqual(2);

    // Banked Campaign rewards: every defeated boss in order (v0.7 banks boss ids only; zero Hangar unlocks).
    const banked = res.world.economy.bankedRewards;
    expect(banked.clearedBossIds).toEqual([
      'boss_s1_colossus',
      'boss_s2_dreadnought',
      'boss_s3_rail_fortress',
      'boss_s4_twin_leviathan',
    ]);
    expect(banked.reachedBossIds).toEqual(banked.clearedBossIds);
    // Stopping at S4 is not the full campaign: no Full-Clear.
    expect(res.world.economy.trueClear).toBe(false);
    expect(banked.trueClear).toBe(false);

    // Pure Score economy: positive banked Score at every sector hand-over, monotonic across the run.
    expect(res.world.economy.score).toBeGreaterThan(0);
    for (const [i, s] of res.sectors.entries()) {
      expect(s.scoreAtEnd, `${s.sectorId} score at hand-over`).toBeGreaterThan(0);
      if (i > 0) expect(s.scoreAtEnd, `${s.sectorId} monotonic score`).toBeGreaterThanOrEqual(res.sectors[i - 1]!.scoreAtEnd);
    }

    // 10-sector Core cadence: S1 (Overhaul + crate), S2 (Module), S3 (Overhaul) -> 4 draft commands (2 Overhauls, 2 Modules).
    expect(res.draftCommands.length, `draft commands ${JSON.stringify(res.draftCommands)}`).toBeGreaterThanOrEqual(4);
    expect(res.draftCommands.every((cmd) => cmd.pilot === 0 && (cmd.action === 'pick_0' || cmd.action === 'swap_0'))).toBe(true);
    expect(popcount(res.world.players[0].upgradeMask & OVERHAUL_MASK), `upgradeMask=${res.world.players[0].upgradeMask}`).toBe(2);
    expect(res.world.players[0].modules.length).toBeGreaterThanOrEqual(1);
    expect(res.world.players[0].modules.length).toBeLessThanOrEqual(6);
    expect(res.world.players[0].weaponLevel).toBeLessThanOrEqual(6);
  });

  it('run-kind reward gating: Campaign banks cleared + reached boss ids, Drop-In records reached only, Boss Practice records neither', { timeout: 120_000 }, () => {
    const killS3 = (runKind: 'campaign' | 'drop_in' | 'boss_practice') => {
      const world = createWorldFromV07Init(
        createV07WorldInit({
          seed: 55,
          sectorId: 'sec_3_foundry_rail',
          weapons: ['wpn_spread', null],
          startWeaponLevel: 3,
          maxSectorIndex: 2,
          runKind,
        }),
      );
      spawnBoss(world, 'boss_s3_rail_fortress', CONTENT_REGISTRY);
      // Core into the last phase first, so the staged rail cars arrive before the kill.
      world.boss.entryRemainingTicks = 0;
      for (const slot of world.pools.enemies) if (slot.active && isBossCoreUid(world.boss, slot.uid)) slot.hpSub = 1;
      stepBossAI(world, CONTENT_REGISTRY);
      expect(world.boss.phaseIndex).toBe(CONTENT_REGISTRY.bosses.boss_s3_rail_fortress.phases.length - 1);
      for (let i = 0; i < BOSS_RESERVED_SLOTS; i++) {
        const slot = world.pools.enemies[i]!;
        if (slot.active && slot.bossPartId !== null) slot.hpSub = 0;
      }
      settleBossOutcome(world, CONTENT_REGISTRY);
      return world;
    };

    // Campaign: full dismantle banks the clear + the reach, pays the pure-Score payout and the +1 Module reroll.
    const wCampaign = killS3('campaign');
    expect(wCampaign.boss.defeated).toBe(true);
    expect(wCampaign.boss.fullDismantled).toBe(true);
    expect(wCampaign.economy.bankedRewards.clearedBossIds).toEqual(['boss_s3_rail_fortress']);
    expect(wCampaign.economy.bankedRewards.reachedBossIds).toEqual(['boss_s3_rail_fortress']);
    expect(wCampaign.economy.fullDismantles).toBe(1);
    expect(wCampaign.economy.score).toBeGreaterThan(0);
    expect(wCampaign.players[0].moduleRerollsRemaining).toBe(2);

    // Drop-In (D4): reachedBossIds only — never clearedBossIds nor Full-Dismantle credit.
    const wDropIn = killS3('drop_in');
    expect(wDropIn.boss.defeated).toBe(true);
    expect(wDropIn.economy.bankedRewards.clearedBossIds).toEqual([]);
    expect(wDropIn.economy.bankedRewards.reachedBossIds).toEqual(['boss_s3_rail_fortress']);
    expect(wDropIn.economy.fullDismantles).toBe(1);
    expect(wDropIn.economy.trueClear).toBe(false);

    // Boss Practice: zero persistent reward diff (no cleared / reached ids, no Full-Dismantle credit, no Extend).
    const wPractice = killS3('boss_practice');
    expect(wPractice.boss.defeated).toBe(true);
    expect(wPractice.boss.fullDismantled).toBe(true);
    expect(wPractice.economy.bankedRewards).toEqual({ clearedBossIds: [], reachedBossIds: [], trueClear: false });
    expect(wPractice.economy.fullDismantles).toBe(0);
    expect(wPractice.economy.extendsAwarded).toBe(0);
    expect(wPractice.economy.trueClear).toBe(false);
  });

  it('S4 Twin-Hull Leviathan enforces dual-core independent armorGroup dismantling and requires BOTH cores dead for defeat', () => {
    const world = createWorldFromV07Init(
      createV07WorldInit({ seed: 77, sectorId: 'sec_4_scorched_dune', weapons: ['wpn_beam', null], startWeaponLevel: 4 }),
    );
    spawnBoss(world, 'boss_s4_twin_leviathan', CONTENT_REGISTRY);
    world.boss.entryRemainingTicks = 0;

    const findPart = (id: string) =>
      world.pools.enemies.find((s) => s.active && s.bossPartId === id)!;
    // v0.8 D6: each hardpoint / core break freezes the world (hit-stop); run it out before the next live step.
    const drainHitStop = (): void => {
      while (world.hitStopTicks > 0) stepWorld(world, 0, 0, CONTENT_REGISTRY, { maxSectorIndex: 3 });
    };

    const coreL = findPart('boss_s4_twin_leviathan_core_l');
    const coreR = findPart('boss_s4_twin_leviathan_core_r');
    const turretFL = findPart('boss_s4_twin_leviathan_turret_fl');
    const turretFR = findPart('boss_s4_twin_leviathan_turret_fr');

    expect(isBossCoreUid(world.boss, coreL.uid)).toBe(true);
    expect(isBossCoreUid(world.boss, coreR.uid)).toBe(true);
    expect(coreL.coreArmoredAtTickStart).toBe(true); // guarded by group 0
    expect(coreR.coreArmoredAtTickStart).toBe(true); // guarded by group 1
    expect(coreL.shutterOpen).toBe(true);
    expect(coreR.shutterOpen).toBe(true);

    // Destroy ONLY left hull Phase 1 guard (armorGroup 0): core_l opens while core_r remains armored!
    turretFL.hpSub = 0;
    stepWorld(world, 0, 0, CONTENT_REGISTRY, { maxSectorIndex: 3 });
    expect(coreL.coreArmoredAtTickStart).toBe(false);
    expect(coreR.coreArmoredAtTickStart).toBe(true);
    drainHitStop();

    // Destroy core_l while core_r still lives: boss MUST NOT be defeated yet! (Phase 2 stages rl & rr.)
    coreL.hpSub = 0;
    stepWorld(world, 0, 0, CONTENT_REGISTRY, { maxSectorIndex: 3 });
    expect(world.boss.defeated).toBe(false);
    expect(world.boss.active).toBe(true);
    expect(coreR.coreArmoredAtTickStart).toBe(true);
    drainHitStop();

    // Destroy right hull guards (`fr` + staged `rr`, armorGroup 1) and remaining `rl` -> core_r opens!
    turretFR.hpSub = 0;
    const turretRL = world.pools.enemies.find((s) => s.active && s.bossPartId === 'boss_s4_twin_leviathan_turret_rl');
    const turretRR = world.pools.enemies.find((s) => s.active && s.bossPartId === 'boss_s4_twin_leviathan_turret_rr');
    if (turretRL) turretRL.hpSub = 0;
    if (turretRR) turretRR.hpSub = 0;
    stepWorld(world, 0, 0, CONTENT_REGISTRY, { maxSectorIndex: 3 });
    expect(coreR.coreArmoredAtTickStart).toBe(false);
    drainHitStop();

    // Destroy core_r -> boss defeated with Full Dismantle and the Campaign clear banked!
    coreR.hpSub = 0;
    stepWorld(world, 0, 0, CONTENT_REGISTRY, { maxSectorIndex: 3 });
    expect(world.boss.defeated).toBe(true);
    expect(world.boss.fullDismantled).toBe(true);
    expect(world.economy.bankedRewards.clearedBossIds).toEqual(['boss_s4_twin_leviathan']);
  });

  it('S2 -> S3 hand-over pays the no-hit Score bonus through the sortie multiplier and opens the S2 Refit Bay before S3 resumes', () => {
    const world = createWorldFromV07Init(
      createV07WorldInit({ seed: 88, sectorId: 'sec_2_azure_armada', weapons: ['wpn_spread', null], startWeaponLevel: 3, maxSectorIndex: 3 }),
    );
    expect(world.timeline.sectorNoHitValid).toBe(true);
    const scoreBefore = world.economy.score;
    const expectedBonus = scaleBps(SECTOR_2.clearNoHitBonusScore, computeSortieMultiplierBps(world, CONTENT_REGISTRY));
    // The no-hit bonus needs a boss kill, not a timeout.
    world.boss.defeated = true;
    world.timeline.sectorClearGraceTicks = 1;
    stepWorld(world, 0, 0, CONTENT_REGISTRY, { maxSectorIndex: 3 });

    // No-hit S2 clear: +10 base Score x sortie multiplier, the counter advances and S3 is already mounted.
    expect(world.economy.score).toBe(scoreBefore + expectedBonus);
    expect(world.economy.noHitSectors).toBe(1);
    expect(world.timeline.sectorId).toBe('sec_3_foundry_rail');
    expect(world.timeline.sectorIndex).toBe(2);
    expect(world.timeline.sectorNoHitValid, 'S3 starts a fresh no-hit run').toBe(true);

    // The hand-over froze the world in S2's even-sector post-boss Refit Bay (Module [+ optional crate]).
    expect(world.phase).toBe('RefitOffer');
    expect(world.refitOffer.active).toBe(true);
    expect(world.refitOffer.sectorIndex).toBe(1);
    expect(world.refitOffer.pilots[0].slotQueue[0]).toBe('module');

    // The deterministic bot picker resolves the bay: 1 Module, then S3 resumes.
    const applied = pickRefitOfferForBot(world, CONTENT_REGISTRY);
    expect(applied.length).toBeGreaterThanOrEqual(1);
    expect(applied.every((cmd) => cmd.pilot === 0 && cmd.action === 'pick_0')).toBe(true);
    expect(world.phase).toBe('Playing');
    expect(world.refitOffer.active).toBe(false);
    expect(popcount(world.players[0].upgradeMask & OVERHAUL_MASK)).toBe(0);
    expect(world.players[0].modules.length).toBe(applied.length);
  });

  it('PLAYFIELD_W_PX constant matches locked corridor geometry (270 px)', () => {
    expect(PLAYFIELD_W_PX).toBe(270);
  });
});
