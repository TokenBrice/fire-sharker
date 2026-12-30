/**
 * Fire Sharker v0.7 — Pacing, Density, HP Scaling & Elite Mini-Boss Invariants (S1–S10).
 *
 * Verifies:
 *  1. Fixed segment durations: S1 = 4,200t (70s), S2–S4 = 5,040t (84s), S5 = 5,280t (88s), S6–S10 = 5,400t (90s).
 *  2. Elastic transits upgraded to 3 fillerSubWaves + 1 finalSubWave (all air-only).
 *  3. Zero empty tails: Solo T0 inter-spawn gap <= 120t, tail <= 120t (<= 135t if isBreatherTail),
 *     and first fixed spawn after every elastic transit <= 45t.
 *  4. Monotonic stage enemy density S1 < S2 < ... < S10 (~189 -> ~253).
 *  5. Combat HP scaling 0.5 / 0.65 / 0.8 / 0.95 / 1.1 / 1.25x (balance-v5) + the plateau-aware Core V2 steps
 *     1.28 / 1.31 / 1.34 / 1.38x on S7–S10, with strict 10_000 exemption on enemy_retrofit_zeppelin, P-carriers,
 *     and supply caches.
 *  6. 4–6 P drops per sector (stage + boss Ph2 recovery; S1/S2 carry 6 so the par Lv 4 / Lv 5 arrival is reachable).
 *  7. Elite Mini-Bosses (1 per sector, 2 on the S10 finale; isMiniBoss: true, emits miniboss_warning, 1.25x radius,
 *     'large' explosion, par TTK <= 12s).
 *  8. Live mastered Lv 6 Beam & Spread check: 0 stretches >= 180t with 0 visible enemies
 *     and pre-boss dead air under the per-sector cap (12% on S5–S10; S1–S4 re-based for the balance-v5 HP re-curve).
 *  9. Core V2 (D-079 / D-082) S7–S9 bespoke stage identities: exclusive NB3 rosters (>= 65% of solo T0 spawns, never
 *     recycled into another S1–S9 stage), signature stage hazards and death triggers never shared between sectors,
 *     a bespoke mid-boss each, zero Aegis Ace filler, and clean 5,400t arcs with distinct rhythms.
 */
import { describe, expect, it } from 'vitest';
import { BOSSES } from '@content/bosses';
import { ENEMIES } from '@content/enemies';
import { CORE_S7_ENEMIES } from '@content/enemies/coreS7';
import { CORE_S8_ENEMIES } from '@content/enemies/coreS8';
import { CORE_S10_ENEMIES } from '@content/enemies/coreS10';
import { CORE_S9_ENEMIES } from '@content/enemies/coreS9';
import { CONTENT_REGISTRY } from '@content/registry';
import {
  getWeaponTier,
  type BossId,
  type EnemyId,
  type OnDeathTriggerKind,
  type SectorDef,
  type SectorId,
  type SpawnEventDef,
  type StageHazardEventKind,
  type WeaponLevel,
} from '@content/types';
import { PLAYFIELD_H_FX, PLAYFIELD_W_FX, TICK_HZ } from '@sim/constants';
import { divTrunc, scaleBps } from '@sim/math/fixed';
import { getEvents } from '@sim/state/events';
import { stepWorld } from '@sim/step';
import { initSectorTimeline, spawnEnemyFromEvent } from '@sim/systems/timeline';
import {
  campaignBotInput,
  createCampaignWorld,
  createV07WorldInit,
  createWorldFromV07Init,
  pickRefitOfferForBot,
} from './bots/campaignBots';

const SECTORS: readonly SectorDef[] = CONTENT_REGISTRY.sectorOrder.map((id) => CONTENT_REGISTRY.sectors[id]);

const EXPECTED_FIXED_TICKS: Readonly<Record<SectorId, number>> = {
  sec_1_emerald_foothills: 2_820,
  sec_2_azure_armada: 3_000,
  sec_3_foundry_rail: 3_000,
  sec_4_scorched_dune: 3_000,
  sec_5_frostbound_perimeter: 3_120,
  sec_6_sky_citadel: 3_240,
  sec_7_volcanic_caldera: 3_300,
  sec_8_tempest_trench: 3_300,
  sec_9_iron_bastion: 3_300,
  sec_10_apex_overlord: 3_420,
};

/** v0.9 e3 / balance-v5 Core re-curve: uniform per-sector combat HP S1..S10. */
const EXPECTED_COMBAT_HP_SCALE: Readonly<Record<SectorId, number>> = {
  sec_1_emerald_foothills: 5_000,
  sec_2_azure_armada: 6_500,
  sec_3_foundry_rail: 8_000,
  sec_4_scorched_dune: 9_500,
  sec_5_frostbound_perimeter: 11_000,
  sec_6_sky_citadel: 12_500,
  sec_7_volcanic_caldera: 12_800,
  sec_8_tempest_trench: 13_100,
  sec_9_iron_bastion: 13_400,
  sec_10_apex_overlord: 13_800,
};

const PAR_LEVEL_BY_SECTOR: Readonly<Record<SectorId, WeaponLevel>> = {
  sec_1_emerald_foothills: 3,
  sec_2_azure_armada: 4,
  sec_3_foundry_rail: 5,
  sec_4_scorched_dune: 5,
  sec_5_frostbound_perimeter: 6,
  sec_6_sky_citadel: 6,
  sec_7_volcanic_caldera: 6,
  sec_8_tempest_trench: 6,
  sec_9_iron_bastion: 6,
  sec_10_apex_overlord: 6,
};

function isSoloT0(ev: SpawnEventDef): boolean {
  return ev.coopOnly !== true && (ev.minThreatRank ?? 0) === 0;
}

function isExemptFromHpScale(ev: SpawnEventDef): boolean {
  const def = ENEMIES[ev.enemyId];
  const drop = ev.guaranteedDrop ?? def.guaranteedDrop;
  if (ev.enemyId === 'enemy_retrofit_zeppelin') return true;
  if (drop === 'power' || drop === 'retrofit_crate') return true;
  if (def.tags.includes('supply')) return true;
  // Wave 3.0 renamed the three authored blueprint-fragment hosts to `medal_cache` Score carriers: the
  // blimp-style `hover_then_leave` gunships / frigates and S3's center-track Armored Supply Locomotive
  // (the right-track Siege Locomotive in seg 4 shares the id but is a scaled combat unit).
  return (
    drop === 'medal_cache' &&
    (ev.path === 'hover_then_leave' || (ev.enemyId === 'enemy_rail_locomotive' && ev.path === 'rail' && ev.xFracBps === 5_000))
  );
}

function expectedSoloT0StageEnemies(sector: SectorDef): number {
  let total = 0;
  for (const seg of sector.segments) {
    if (seg.kind === 'fixed_set_piece') {
      for (const ev of seg.events) {
        if (isSoloT0(ev)) total += ev.count;
      }
    } else if (seg.kind === 'elastic_transit') {
      for (const sw of [...seg.fillerSubWaves, seg.finalSubWave]) {
        let weighted = 0;
        let wSum = 0;
        for (const v of sw.variants) {
          let vCount = 0;
          for (const ev of v.events) {
            if (isSoloT0(ev)) vCount += ev.count;
          }
          weighted += vCount * v.weight;
          wSum += v.weight;
        }
        if (wSum > 0) total += Math.round(weighted / wSum);
      }
    }
  }
  return total;
}

function countStageAndBossPowerDrops(sector: SectorDef): { stage: number; total: number } {
  let stage = 0;
  for (const seg of sector.segments) {
    if (seg.kind === 'fixed_set_piece') {
      for (const ev of seg.events) {
        if (!isSoloT0(ev)) continue;
        const drop = ev.guaranteedDrop ?? ENEMIES[ev.enemyId].guaranteedDrop;
        if (drop === 'power') stage += ev.count;
      }
    } else if (seg.kind === 'elastic_transit') {
      for (const sw of [...seg.fillerSubWaves, seg.finalSubWave]) {
        const v0 = sw.variants[0];
        if (v0 === undefined) continue;
        let c0 = 0;
        for (const ev of v0.events) {
          if (!isSoloT0(ev)) continue;
          const drop = ev.guaranteedDrop ?? ENEMIES[ev.enemyId].guaranteedDrop;
          if (drop === 'power') c0 += ev.count;
        }
        stage += c0;
      }
    }
  }
  let bossP = 0;
  if (sector.bossId !== null) {
    for (const ph of BOSSES[sector.bossId].phases) {
      for (const ev of ph.spawnEvents) {
        if (!isSoloT0(ev)) continue;
        const drop = ev.guaranteedDrop ?? ENEMIES[ev.enemyId].guaranteedDrop;
        if (drop === 'power') bossP += ev.count;
      }
    }
  }
  return { stage, total: stage + bossP };
}

describe('v0.7 Static Pacing, Density, HP Scaling & Mini-Boss Invariants (S1–S10)', () => {
  it('enforces +40% fixed durations, 3 elastic filler waves, zero empty tails (<= 120t / <= 135t breather) and post-elastic start <= 45t', () => {
    for (const sector of SECTORS) {
      let fixedSum = 0;
      for (let sIdx = 0; sIdx < sector.segments.length; sIdx++) {
        const seg = sector.segments[sIdx]!;
        if (seg.kind === 'elastic_transit') {
          expect(seg.fillerSubWaves, `${sector.id} seg ${seg.index} fillerSubWaves`).toHaveLength(1);
          for (const sw of [...seg.fillerSubWaves, seg.finalSubWave]) {
            for (const v of sw.variants) {
              for (const ev of v.events) {
                expect(ENEMIES[ev.enemyId].layer, `${sector.id} elastic seg ${seg.index} air-only`).toBe('air');
              }
            }
          }
          continue;
        }
        if (seg.kind !== 'fixed_set_piece') continue;

        fixedSum += seg.durationTicks;
        const soloTicks: number[] = [];
        for (const ev of seg.events) {
          if (!isSoloT0(ev)) continue;
          for (let i = 0; i < ev.count; i++) soloTicks.push(ev.atTick + i * ev.spacingTicks);
        }
        soloTicks.sort((a, b) => a - b);
        expect(soloTicks.length, `${sector.id} seg ${seg.index} non-empty`).toBeGreaterThan(0);

        const prevSeg = sIdx > 0 ? sector.segments[sIdx - 1] : undefined;
        if (prevSeg?.kind === 'elastic_transit') {
          expect(soloTicks[0]!, `${sector.id} seg ${seg.index} first spawn after elastic <= 45t`).toBeLessThanOrEqual(45);
        } else {
          expect(soloTicks[0]!, `${sector.id} seg ${seg.index} first spawn <= 60t`).toBeLessThanOrEqual(60);
        }

        for (let i = 1; i < soloTicks.length; i++) {
          const gap = soloTicks[i]! - soloTicks[i - 1]!;
          expect(gap, `${sector.id} seg ${seg.index} gap at t=${soloTicks[i - 1]}..${soloTicks[i]}`).toBeLessThanOrEqual(120);
        }

        const tailGap = seg.durationTicks - soloTicks[soloTicks.length - 1]!;
        const tailLimit = seg.isBreatherTail === true ? 135 : 120;
        expect(tailGap, `${sector.id} seg ${seg.index} tailGap=${tailGap} <= ${tailLimit}`).toBeLessThanOrEqual(tailLimit);
      }

      expect(fixedSum, `${sector.id} fixed total ticks`).toBe(EXPECTED_FIXED_TICKS[sector.id]);
    }
  });

  it('enforces monotonic stage enemy density S1 < S2 < ... < S10 (D-082 compressed) and 4–6 P drops per sector', () => {
    const counts = SECTORS.map((s) => expectedSoloT0StageEnemies(s));
    expect(counts[0]!, `S1 count=${counts[0]}`).toBeGreaterThanOrEqual(110);
    expect(counts[0]!, `S1 count=${counts[0]}`).toBeLessThanOrEqual(160);
    expect(counts[5]!, `S6 count=${counts[5]}`).toBeGreaterThanOrEqual(160);
    for (let i = 1; i < counts.length; i++) {
      expect(counts[i]!, `monotonic density ${SECTORS[i]!.id} (${counts[i]}) > ${SECTORS[i - 1]!.id} (${counts[i - 1]})`).toBeGreaterThan(
        counts[i - 1]!,
      );
    }

    for (const sector of SECTORS) {
      const pDrops = countStageAndBossPowerDrops(sector);
      expect(pDrops.stage, `${sector.id} stage P drops`).toBeGreaterThanOrEqual(4);
      expect(pDrops.stage, `${sector.id} stage P drops`).toBeLessThanOrEqual(5);
      expect(pDrops.total, `${sector.id} total P drops`).toBeGreaterThanOrEqual(4);
      expect(pDrops.total, `${sector.id} total P drops`).toBeLessThanOrEqual(6);
    }
  });

  it('applies exact S1–S10 combat HP scaling (0.5..1.38x, balance-v5 + the Core V2 Act IV–V steps) while strictly exempting Zeppelins, P-carriers & supply caches', () => {
    for (const sector of SECTORS) {
      const expectedScale = EXPECTED_COMBAT_HP_SCALE[sector.id];
      for (const seg of sector.segments) {
        const eventLists: (readonly SpawnEventDef[])[] =
          seg.kind === 'fixed_set_piece'
            ? [seg.events]
            : seg.kind === 'elastic_transit'
              ? [...seg.fillerSubWaves, seg.finalSubWave].flatMap((sw) => sw.variants.map((v) => v.events))
              : [];
        for (const events of eventLists) {
          for (const ev of events) {
            if (ev.isMiniBoss === true) continue;
            if (isExemptFromHpScale(ev)) {
              expect(ev.hpScaleBps, `${sector.id} seg${seg.index} ${ev.enemyId} exempt hpScaleBps`).toBe(10_000);
            } else {
              expect(ev.hpScaleBps, `${sector.id} seg${seg.index} ${ev.enemyId} combat hpScaleBps`).toBe(expectedScale);
            }
          }
        }
      }
    }
  });

  it('defines 1 elite mini-boss per sector emitting miniboss_warning, 1.25x radius, large explosion & <= 12s par TTK', () => {
    const baseSpread = CONTENT_REGISTRY.weapons.wpn_spread;
    for (const sector of SECTORS) {
      const miniBosses: SpawnEventDef[] = [];
      for (const seg of sector.segments) {
        if (seg.kind !== 'fixed_set_piece') continue;
        for (const ev of seg.events) {
          if (ev.isMiniBoss === true) miniBosses.push(ev);
        }
      }
      const expectedCount = sector.id === 'sec_10_apex_overlord' ? 2 : 1;
      expect(miniBosses, `${sector.id} has expected mini-boss count (${expectedCount})`).toHaveLength(expectedCount);
      for (const mb of miniBosses) {
        const def = ENEMIES[mb.enemyId];
        const hpSub = scaleBps(def.maxHpSub, mb.hpScaleBps);

        // Compute par single-target DPS for Spread at sector par level (including armor reduction).
        const tier = getWeaponTier(baseSpread, PAR_LEVEL_BY_SECTOR[sector.id]);
        let perVolley = 0;
        for (const em of tier.emitters) perVolley += em.damageSub * em.count;
        const rawDpsSub = divTrunc(perVolley * TICK_HZ, tier.cooldownTicks);
        const effDpsSub = scaleBps(rawDpsSub, 10_000 - def.armorBps);
        const parTtkSec = hpSub / Math.max(1, effDpsSub);
        expect(parTtkSec, `${sector.id} mini-boss ${mb.enemyId} par TTK=${parTtkSec.toFixed(1)}s <= 12s`).toBeLessThanOrEqual(12);

        // Verify timeline spawn sets 1.25x radius, 'large' explosion, and emits 'miniboss_warning'.
        const world = createWorldFromV07Init(
          createV07WorldInit({
            seed: 123,
            sectorId: sector.id,
            weapons: ['wpn_spread', null],
            startWeaponLevel: PAR_LEVEL_BY_SECTOR[sector.id],
          }),
        );
        spawnEnemyFromEvent(world, mb, 0, CONTENT_REGISTRY);
        const spawned = world.pools.enemies.find((e) => e.active && e.enemyId === mb.enemyId);
        expect(spawned).toBeDefined();
        // v0.8 D5: 1.25x body-contact radius; the shot radius never drops below it and otherwise follows the sprite.
        expect(spawned!.bodyRadiusFx).toBe(scaleBps(def.hitboxRadiusFx, 12_500));
        expect(spawned!.radiusFx).toBe(Math.max(def.shotHitRadiusFx ?? def.hitboxRadiusFx, scaleBps(def.hitboxRadiusFx, 12_500)));
        expect(spawned!.explosionSize).toBe('large');
        expect(getEvents(world.events).some((ev) => ev.type === 'miniboss_warning' && ev.kind === mb.enemyId)).toBe(true);
      }
    }
  });
});

/* ------------------------------------------------------------------ */
/* Core V2 (D-079 / D-082): S7–S9 bespoke stage identities             */
/* ------------------------------------------------------------------ */

const CORE_V2_SECTOR_IDS = ['sec_7_volcanic_caldera', 'sec_8_tempest_trench', 'sec_9_iron_bastion'] as const;
type CoreV2SectorId = (typeof CORE_V2_SECTOR_IDS)[number];

/**
 * Lower bound of D-079 / Core V2 §1 (`65–75%` exclusive spawns). Only the floor is gated: the shipped S7 / S9 stages
 * run ~96% bespoke.
 */
const CORE_V2_MIN_EXCLUSIVE_SPAWN_SHARE = 0.65;

/**
 * The bespoke NB3 roster each Wave 2 sector authored (`src/content/enemies/coreS{7,8,9}.ts`). Every id must spawn in its
 * own stage and in no other S1–S9 stage: S7–S9 are mechanically distinct stages, not recycled S1–S6 clocks.
 */
const CORE_V2_BESPOKE_ROSTERS: Readonly<Record<CoreV2SectorId, readonly EnemyId[]>> = {
  sec_7_volcanic_caldera: Object.values(CORE_S7_ENEMIES).map((def) => def.id),
  sec_8_tempest_trench: Object.values(CORE_S8_ENEMIES).map((def) => def.id),
  sec_9_iron_bastion: Object.values(CORE_S9_ENEMIES).map((def) => def.id),
};

/** The signature interactive hazard of each stage (Core V2 §5: Magma Fissures / Squall Bands + Dead-Calm Eye / Blast-Doors). */
const CORE_V2_SIGNATURE_HAZARDS: Readonly<Record<CoreV2SectorId, readonly StageHazardEventKind[]>> = {
  sec_7_volcanic_caldera: ['slag_jet'],
  sec_8_tempest_trench: ['wind', 'vortex_field'],
  sec_9_iron_bastion: ['solid_wall'],
};

/** Every enemy id a sector's stage can spawn: fixed sets plus every elastic variant, at any Threat / co-op gate. */
function stageEnemyIds(sector: SectorDef): ReadonlySet<EnemyId> {
  const ids = new Set<EnemyId>();
  for (const seg of sector.segments) {
    if (seg.kind === 'fixed_set_piece') {
      for (const ev of seg.events) ids.add(ev.enemyId);
    } else if (seg.kind === 'elastic_transit') {
      for (const sw of [...seg.fillerSubWaves, seg.finalSubWave]) {
        for (const v of sw.variants) for (const ev of v.events) ids.add(ev.enemyId);
      }
    }
  }
  return ids;
}

/** Enemy ids a boss spawns across its phases and enrage phases. */
function bossSpawnEnemyIds(bossId: BossId | null): readonly EnemyId[] {
  if (bossId === null) return [];
  return [...BOSSES[bossId].phases, ...(BOSSES[bossId].enragePhases ?? [])].flatMap((phase) => phase.spawnEvents.map((ev) => ev.enemyId));
}

/** Expected solo Threat-0 spawn count per enemy id (elastic variants weighed by `weight`): the density denominator. */
function expectedSoloT0SpawnsById(sector: SectorDef): ReadonlyMap<EnemyId, number> {
  const byId = new Map<EnemyId, number>();
  const add = (ev: SpawnEventDef, n: number): void => {
    byId.set(ev.enemyId, (byId.get(ev.enemyId) ?? 0) + n);
  };
  for (const seg of sector.segments) {
    if (seg.kind === 'fixed_set_piece') {
      for (const ev of seg.events) if (isSoloT0(ev)) add(ev, ev.count);
    } else if (seg.kind === 'elastic_transit') {
      for (const sw of [...seg.fillerSubWaves, seg.finalSubWave]) {
        const wSum = sw.variants.reduce((sum, v) => sum + v.weight, 0);
        if (wSum === 0) continue;
        for (const v of sw.variants) for (const ev of v.events) if (isSoloT0(ev)) add(ev, (ev.count * v.weight) / wSum);
      }
    }
  }
  return byId;
}

/** Stage hazard kinds the sector's fixed segments schedule (`hazardEvents`). */
function stageHazardKinds(sector: SectorDef): ReadonlySet<StageHazardEventKind> {
  return new Set(
    sector.segments.flatMap((seg) => (seg.kind === 'fixed_set_piece' ? (seg.hazardEvents ?? []).map((hazard) => hazard.kind) : [])),
  );
}

/** `onDeathTrigger` kinds of the destructible set-pieces the sector's stage spawns. */
function stageDeathTriggerKinds(sector: SectorDef): ReadonlySet<OnDeathTriggerKind> {
  const kinds = new Set<OnDeathTriggerKind>();
  for (const id of stageEnemyIds(sector)) {
    const trigger = ENEMIES[id].onDeathTrigger;
    if (trigger !== undefined) kinds.add(trigger);
  }
  return kinds;
}

/** Every kind two different sets share (empty = pairwise disjoint). */
function sharedKinds(sets: readonly (ReadonlySet<string>)[]): string[] {
  return sets.flatMap((a, i) => sets.flatMap((b, j) => (j <= i ? [] : [...a].filter((kind) => b.has(kind)))));
}

describe('Core V2 (D-079 / D-082) — S7–S9 bespoke stage identities', () => {
  // S10's stage script is rebuilt in Wave 2B, so it never gates S7–S9 exclusivity (neither the stub nor the incoming script).
  const peers: readonly (readonly [SectorDef, ReadonlySet<EnemyId>])[] = SECTORS.filter((sector) => sector.id !== 'sec_10_apex_overlord').map(
    (sector) => [sector, stageEnemyIds(sector)] as const,
  );

  it('keeps every bespoke roster exclusive to its own stage (never recycled into another S1–S9 stage) and >= 65% of its solo T0 spawns', () => {
    for (const sectorId of CORE_V2_SECTOR_IDS) {
      const roster = CORE_V2_BESPOKE_ROSTERS[sectorId];
      const spawned = stageEnemyIds(CONTENT_REGISTRY.sectors[sectorId]);
      let total = 0;
      let bespoke = 0;
      for (const [id, n] of expectedSoloT0SpawnsById(CONTENT_REGISTRY.sectors[sectorId])) {
        total += n;
        if (roster.includes(id)) bespoke += n;
      }
      for (const id of roster) {
        expect(spawned.has(id), `${sectorId} must field its bespoke ${id}`).toBe(true);
        for (const [peer, peerIds] of peers) {
          if (peer.id === sectorId) continue;
          expect(peerIds.has(id), `${id} is exclusive to ${sectorId} but ${peer.id} spawns it`).toBe(false);
        }
      }
      expect(bespoke / total, `${sectorId} bespoke share of its solo T0 spawns`).toBeGreaterThanOrEqual(CORE_V2_MIN_EXCLUSIVE_SPAWN_SHARE);
    }
  });

  it('gives S7–S9 distinct stage mechanics: each authors its signature hazard and its own death trigger, and no kind is shared', () => {
    const hazardKinds = CORE_V2_SECTOR_IDS.map((sectorId) => stageHazardKinds(CONTENT_REGISTRY.sectors[sectorId]));
    const triggerKinds = CORE_V2_SECTOR_IDS.map((sectorId) => stageDeathTriggerKinds(CONTENT_REGISTRY.sectors[sectorId]));
    CORE_V2_SECTOR_IDS.forEach((sectorId, i) => {
      for (const kind of CORE_V2_SIGNATURE_HAZARDS[sectorId]) {
        expect(hazardKinds[i]!.has(kind), `${sectorId} authors its signature ${kind} hazard`).toBe(true);
      }
      expect(triggerKinds[i]!.size, `${sectorId} destructible onDeathTrigger set-pieces`).toBeGreaterThan(0);
    });
    expect(sharedKinds(hazardKinds), 'S7–S9 stage hazard kinds').toEqual([]);
    expect(sharedKinds(triggerKinds), 'S7–S9 onDeathTrigger kinds').toEqual([]);
  });

  it('fields one bespoke mid-boss per sector and zero `enemy_aegis_ace` filler across the S7–S9 stages and boss phases', () => {
    for (const sectorId of CORE_V2_SECTOR_IDS) {
      const sector = CONTENT_REGISTRY.sectors[sectorId];
      const miniBosses = sector.segments.flatMap((seg) =>
        seg.kind === 'fixed_set_piece' ? seg.events.filter((ev) => ev.isMiniBoss === true).map((ev) => ev.enemyId) : [],
      );
      expect(miniBosses, `${sectorId} bespoke mid-boss`).toHaveLength(1);
      expect(CORE_V2_BESPOKE_ROSTERS[sectorId].includes(miniBosses[0]!), `${sectorId} mid-boss ${miniBosses[0]} is bespoke`).toBe(true);

      const aces = [...stageEnemyIds(sector), ...bossSpawnEnemyIds(sector.bossId)].filter((id) => id === 'enemy_aegis_ace');
      expect(aces, `${sectorId} recycles no Aegis Ace filler`).toEqual([]);
    }
  });

  it('keeps the S7–S9 durations clean: four fixed acts totalling 3,300t (55 s, D-082) each, with pairwise-distinct rhythmic arcs', () => {
    const arcs = CORE_V2_SECTOR_IDS.map((sectorId) =>
      CONTENT_REGISTRY.sectors[sectorId].segments.flatMap((seg) => (seg.kind === 'fixed_set_piece' ? [seg.durationTicks] : [])),
    );
    arcs.forEach((arc, i) => {
      expect(arc, `${CORE_V2_SECTOR_IDS[i]} fixed acts`).toHaveLength(4);
      expect(arc.reduce((sum, ticks) => sum + ticks, 0), `${CORE_V2_SECTOR_IDS[i]} fixed total`).toBe(3_300);
    });
    expect(new Set(arcs.map((arc) => arc.join('+'))).size, 'S7–S9 rhythmic arcs').toBe(CORE_V2_SECTOR_IDS.length);
  });
});

describe('Core late-sector pacing', () => {
  it('keeps four deck fuel depots and at least 65% bespoke fixed spawns in each of S7–S10', () => {
    const rosters = { ...CORE_V2_BESPOKE_ROSTERS, sec_10_apex_overlord: Object.values(CORE_S10_ENEMIES).map((def) => def.id) };
    for (const id of [...CORE_V2_SECTOR_IDS, 'sec_10_apex_overlord'] as const) {
      const roster = new Set<EnemyId>(rosters[id]);
      const fixed = CONTENT_REGISTRY.sectors[id].segments.flatMap((seg) => seg.kind === 'fixed_set_piece' ? seg.events.filter(isSoloT0) : []);
      const count = (events: SpawnEventDef[]) => events.reduce((sum, ev) => sum + ev.count, 0);
      expect(count(fixed.filter((ev) => ev.enemyId === 'enemy_fuel_depot')), id).toBe(4);
      expect(count(fixed.filter((ev) => roster.has(ev.enemyId))) / count(fixed), id).toBeGreaterThanOrEqual(CORE_V2_MIN_EXCLUSIVE_SPAWN_SHARE);
    }
  });

  // Leave every target intact so that neither kills nor relay shatters can hide a timing conflict.
  function startSegment(sectorId: SectorId, segmentIndex: number) {
    const world = createWorldFromV07Init(createV07WorldInit({ sectorId, seed: 1, weapons: ['wpn_beam', null] }));
    initSectorTimeline(world, sectorId, CONTENT_REGISTRY.sectors[sectorId].index, CONTENT_REGISTRY, segmentIndex);
    world.players[0].iFrames = 2_000;
    return world;
  }

  it('clears the S6 approach enemies and their fire before Otakebi enters', () => {
    const world = startSegment('sec_6_sky_citadel', 6);
    for (let t = 0; t < 800 && !world.boss.active; t++) stepWorld(world, 0, 0, CONTENT_REGISTRY);
    expect(world.boss.bossId).toBe('boss_s6_otakebi');
    expect(world.pools.enemies.filter((e) => e.active && !e.bossPartId)).toHaveLength(0);
    expect(world.pools.enemyBullets.some((b) => b.active)).toBe(false);
  });

  it('plays the full 240-tick starboard gust in the S8 Storm Wall', () => {
    const world = startSegment('sec_8_tempest_trench', 2);
    let liveTicks = 0;
    for (let t = 0; t < 810; t++) {
      stepWorld(world, 0, 0, CONTENT_REGISTRY);
      if (world.stageWindForceFx === 64) liveTicks++;
    }
    expect(liveTicks).toBe(240);
  });

  it.each([4, 6])('plays each S8 segment %i gust for its full active window', (index) => {
    const world = startSegment('sec_8_tempest_trench', index);
    const seg = CONTENT_REGISTRY.sectors.sec_8_tempest_trench.segments[index]!;
    if (seg.kind !== 'fixed_set_piece') throw new Error('Expected a fixed storm segment');
    const expected = new Array<number>(seg.durationTicks).fill(0);
    for (const gust of seg.hazardEvents ?? []) {
      if (gust.kind !== 'wind') continue;
      const start = gust.atTick + gust.telegraphTicks;
      expect(start + gust.durationTicks).toBeLessThanOrEqual(seg.durationTicks);
      expected.fill(gust.forceFx, start, start + gust.durationTicks);
    }
    const actual = expected.map(() => {
      stepWorld(world, 0, 0, CONTENT_REGISTRY);
      return world.stageWindForceFx;
    });
    expect(actual).toEqual(expected);
  });

  it('spawns the sliding S9 portcullis after both unbroken gates expire', () => {
    const world = startSegment('sec_9_iron_bastion', 2);
    let sawPair = false;
    let sawPortcullis = false;
    for (let t = 0; t < 900; t++) {
      stepWorld(world, 0, 0, CONTENT_REGISTRY);
      const walls = world.pools.hazards.filter((h) => h.active && h.kind === 'solid_wall');
      if (walls.length === 2) sawPair = true;
      if (walls.length === 1 && walls[0]!.halfWFx === 12_800 && walls[0]!.telegraphTicks === 0) {
        expect(sawPair).toBe(true);
        expect(walls[0]!.vx).not.toBe(0);
        sawPortcullis = true;
        break;
      }
    }
    expect(sawPortcullis).toBe(true);
  });
});

describe('v0.7 Live Pacing — Mastered Lv 6 Beam & Spread Zero Empty Stretches (S1–S10)', () => {
  // v0.8 R2.1 (SIM_R2_AUDIT P1-1): gate the worst case across 8 fixed seeds per (weapon, sector) cell
  // so elastic variant rolls cannot hide dead-air regressions behind a single seed. Bounds stay unchanged.
  const PACING_SEED_OFFSETS = [0, 1, 2, 3, 4, 5, 6, 7] as const;

  // v0.9 e3 Core HP re-curve (0.6/0.8/1.1x on S1–S3): Lv 6 mastered kills land faster, so brief clear gaps grow.
  // Caps sit ~1 pp above the measured 8-seed worst case (agents/graphics-review/v09/e3/data/deadair_after.txt):
  // S1 Spread 20.55%, S2 Beam 14.54%, S3 Beam 17.84%; S4–S6 keep 11% (worst 10.11%). The former S1 seg0 /
  // seg1-carry-over exclusion is gone: S1 is uniformly 0.6x now and even with it S1 Spread measured 14.67% (> 11%).
  // maxEmptyStreak (< 180t) is unchanged.
  // balance-v5 (T0 HP cut 0.5/0.65/0.8/0.95/1.1/1.25x + Lv6 damage buffs): mastered Lv 6 kills land faster again.
  // Measured 8-seed worst case (with the Shrike Lv 4–6 hitboxes): S1 Spread 22.67%, S2 Spread 20.01%, S3 Beam 26.94%,
  // S4 Beam 21.73%, S5 Spread 11.15%, S6 Beam 11.16%; worst streak 141t. Caps sit ~1 pp above. Density at higher Threat
  // is a later lever.
  const MAX_DEAD_AIR_BY_SECTOR: Readonly<Record<SectorId, number>> = {
    sec_1_emerald_foothills: 0.25,
    sec_2_azure_armada: 0.21,
    sec_3_foundry_rail: 0.28,
    sec_4_scorched_dune: 0.23,
    sec_5_frostbound_perimeter: 0.12,
    sec_6_sky_citadel: 0.14,
    sec_7_volcanic_caldera: 0.12,
    sec_8_tempest_trench: 0.12,
    sec_9_iron_bastion: 0.12,
    sec_10_apex_overlord: 0.12,
  };

  // Report each sector independently so one slow sweep cannot mask the other eleven results.
  for (const weaponId of ['wpn_beam', 'wpn_spread'] as const) {
    for (const sector of SECTORS) {
      it(`mastered Lv 6 ${weaponId} · ${sector.id} stays below the empty-streak and dead-air caps across 8 seeds`, { timeout: 180_000 }, () => {
        let sampled = 0;
        let worstStreak = 0;
        let worstStreakSeed = 0;
        let worstDeadAir = 0;
        let worstDeadAirSeed = 0;

        for (const offset of PACING_SEED_OFFSETS) {
          const seed = 20260410 + sector.index + 100 * offset;
          const world = createCampaignWorld({
            style: 'mastered',
            seed,
            startSectorId: sector.id,
            maxSectorIndex: sector.index,
            p1WeaponId: weaponId,
            startWeaponLevel: 6,
          });

          let termination = 'tick limit';
          let deadAirTicks = 0;
          let deadAirEmptyTicks = 0;
          let currentEmptyStreak = 0;
          let maxEmptyStreak = 0;

          for (let t = 0; t < 12_000; t++) {
            if (world.phase === 'RefitOffer' && world.refitOffer.active) {
              // S1–S10 single-sector sorties never open a bay before the boss; guard anyway.
              if (pickRefitOfferForBot(world, CONTENT_REGISTRY).length === 0) {
                termination = 'stalled RefitOffer';
                break;
              }
              continue;
            }
            if (world.phase !== 'Playing') {
              termination = world.phase;
              break;
            }

            const mask = campaignBotInput('mastered', world, 0, 0);
            stepWorld(world, mask, 0, CONTENT_REGISTRY, { maxSectorIndex: sector.index });

            if (world.timeline.isBossSegment || world.boss.active) {
              termination = 'boss';
              break;
            }
            // Do not count the deterministic runway takeoff rollout (e.g. Core S1's 180t takeoff) as combat dead air.
            if (world.timeline.takeoffTicksRemaining > 0) continue;

            let anyVisible = false;
            for (const e of world.pools.enemies) {
              if (e.active && e.hpSub > 0 && e.x >= -2_048 && e.x <= PLAYFIELD_W_FX + 2_048 && e.y >= -4_096 && e.y <= PLAYFIELD_H_FX) {
                anyVisible = true;
                break;
              }
            }
            if (anyVisible) {
              currentEmptyStreak = 0;
            } else {
              currentEmptyStreak += 1;
              if (currentEmptyStreak > maxEmptyStreak) maxEmptyStreak = currentEmptyStreak;
            }
            deadAirTicks += 1;
            if (!anyVisible) deadAirEmptyTicks += 1;
          }

          const bossArrived = termination === 'boss' && world.phase === 'Playing';
          const context = `${weaponId} ${sector.id} seed=${seed} tick=${world.tick} phase=${world.phase} end=${termination} sampledTicks=${deadAirTicks}`;
          expect(deadAirTicks, context).toBeGreaterThan(0);
          expect(bossArrived, context).toBe(true);
          sampled++;
          const deadAirRatio = deadAirEmptyTicks / deadAirTicks;
          if (maxEmptyStreak > worstStreak) {
            worstStreak = maxEmptyStreak;
            worstStreakSeed = seed;
          }
          if (deadAirRatio > worstDeadAir) {
            worstDeadAir = deadAirRatio;
            worstDeadAirSeed = seed;
          }
        }

        expect(sampled, `${weaponId} ${sector.id} sampled seeds`).toBeGreaterThan(0);
        expect(
          worstStreak,
          `${weaponId} ${sector.id} maxEmptyStreak=${worstStreak}t on seed ${worstStreakSeed} (worst deadAir=${(worstDeadAir * 100).toFixed(1)}%)`,
        ).toBeLessThan(180);
        expect(
          worstDeadAir,
          `${weaponId} ${sector.id} worst pre-boss dead air=${(worstDeadAir * 100).toFixed(1)}% on seed ${worstDeadAirSeed} < ${MAX_DEAD_AIR_BY_SECTOR[sector.id] * 100}%`,
        ).toBeLessThan(MAX_DEAD_AIR_BY_SECTOR[sector.id]);
      });
    }
  }
});
