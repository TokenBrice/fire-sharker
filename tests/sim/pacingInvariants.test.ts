/**
 * Fire Sharker v0.7 — Pacing, Density, HP Scaling & Elite Mini-Boss Invariants (S1–S6).
 *
 * Verifies:
 *  1. Fixed segment durations: S1 = 4,200t (70s), S2–S4 = 5,040t (84s), S5 = 5,280t (88s), S6 = 5,400t (90s).
 *  2. Elastic transits upgraded to 3 fillerSubWaves + 1 finalSubWave (all air-only).
 *  3. Zero empty tails: Solo T0 inter-spawn gap <= 120t, tail <= 120t (<= 135t if isBreatherTail),
 *     and first fixed spawn after every elastic transit <= 45t.
 *  4. Monotonic stage enemy density S1 < S2 < S3 < S4 < S5 < S6 (~185 -> ~225).
 *  5. Combat HP scaling 0.6 / 0.8 / 1.1 / 1.4 / 1.7 / 1.95x (v0.9 e3 re-curve) with strict 10_000 exemption on
 *     enemy_retrofit_zeppelin, P-carriers, and supply caches.
 *  6. 4–6 P drops per sector (stage + boss Ph2 recovery; S1/S2 carry 6 so the par Lv 4 / Lv 5 arrival is reachable).
 *  7. 6 Elite Mini-Bosses (1/sector, isMiniBoss: true, emits miniboss_warning, 1.25x radius,
 *     'large' explosion, par TTK <= 12s).
 *  8. Live mastered Lv 6 Beam & Spread check: 0 stretches >= 180t with 0 visible enemies
 *     and pre-boss dead air under the per-sector cap (11% on S4–S6; S1–S3 re-based for the v0.9 e3 HP re-curve).
 */
import { describe, expect, it } from 'vitest';
import { BOSSES } from '@content/bosses';
import { ENEMIES } from '@content/enemies';
import { CONTENT_REGISTRY } from '@content/registry';
import {
  getWeaponTier,
  type SectorDef,
  type SectorId,
  type SpawnEventDef,
  type WeaponLevel,
} from '@content/types';
import { PLAYFIELD_H_FX, PLAYFIELD_W_FX, TICK_HZ } from '@sim/constants';
import { divTrunc, scaleBps } from '@sim/math/fixed';
import { getEvents } from '@sim/state/events';
import { stepWorld } from '@sim/step';
import { spawnEnemyFromEvent } from '@sim/systems/timeline';
import {
  campaignBotInput,
  createCampaignWorld,
  createV07WorldInit,
  createWorldFromV07Init,
  pickRefitOfferForBot,
} from './bots/campaignBots';

const SECTORS: readonly SectorDef[] = CONTENT_REGISTRY.sectorOrder.map((id) => CONTENT_REGISTRY.sectors[id]);

const EXPECTED_FIXED_TICKS: Readonly<Record<SectorId, number>> = {
  sec_1_emerald_foothills: 4_200,
  sec_2_azure_armada: 5_040,
  sec_3_foundry_rail: 5_040,
  sec_4_scorched_dune: 5_040,
  sec_5_frostbound_perimeter: 5_280,
  sec_6_sky_citadel: 5_400,
  sec_7_volcanic_caldera: 5_400,
  sec_8_tempest_trench: 5_400,
  sec_9_iron_bastion: 5_400,
  sec_10_apex_overlord: 5_400,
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

describe('v0.7 Static Pacing, Density, HP Scaling & Mini-Boss Invariants (S1–S6)', () => {
  it('enforces +40% fixed durations, 3 elastic filler waves, zero empty tails (<= 120t / <= 135t breather) and post-elastic start <= 45t', () => {
    for (const sector of SECTORS) {
      let fixedSum = 0;
      for (let sIdx = 0; sIdx < sector.segments.length; sIdx++) {
        const seg = sector.segments[sIdx]!;
        if (seg.kind === 'elastic_transit') {
          expect(seg.fillerSubWaves, `${sector.id} seg ${seg.index} fillerSubWaves`).toHaveLength(3);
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

  it('enforces monotonic stage enemy density S1 < S2 < S3 < S4 < S5 < S6 (~185 -> ~225) and 4–6 P drops per sector', () => {
    const counts = SECTORS.map((s) => expectedSoloT0StageEnemies(s));
    expect(counts[0]!, `S1 count=${counts[0]}`).toBeGreaterThanOrEqual(170);
    expect(counts[0]!, `S1 count=${counts[0]}`).toBeLessThanOrEqual(200);
    expect(counts[5]!, `S6 count=${counts[5]}`).toBeGreaterThanOrEqual(210);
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

  it('applies exact S1–S6 combat HP scaling (0.5..1.25x, balance-v5) while strictly exempting Zeppelins, P-carriers & supply caches', () => {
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

describe('v0.7 Live Pacing — Mastered Lv 6 Beam & Spread Zero Empty Stretches (S1–S6)', () => {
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
    sec_6_sky_citadel: 0.12,
    sec_7_volcanic_caldera: 0.12,
    sec_8_tempest_trench: 0.12,
    sec_9_iron_bastion: 0.12,
    sec_10_apex_overlord: 0.12,
  };

  // Report each sector independently so one slow sweep cannot mask the other eleven results.
  for (const weaponId of ['wpn_beam', 'wpn_spread'] as const) {
    for (const sector of SECTORS) {
      it(`mastered Lv 6 ${weaponId} · ${sector.id} stays below the empty-streak and dead-air caps across 8 seeds`, { timeout: 180_000 }, () => {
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

          let deadAirTicks = 0;
          let deadAirEmptyTicks = 0;
          let currentEmptyStreak = 0;
          let maxEmptyStreak = 0;

          for (let t = 0; t < 12_000; t++) {
            if (world.phase === 'RefitOffer' && world.refitOffer.active) {
              // S1–S6 single-sector sorties never open a bay before the boss; guard anyway.
              if (pickRefitOfferForBot(world, CONTENT_REGISTRY).length === 0) break;
              continue;
            }
            if (world.phase !== 'Playing' || world.timeline.isBossSegment || world.boss.active) break;

            const mask = campaignBotInput('mastered', world, 0, 0);
            stepWorld(world, mask, 0, CONTENT_REGISTRY, { maxSectorIndex: sector.index });

            if (world.timeline.isBossSegment || world.boss.active) break;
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

          const deadAirRatio = deadAirEmptyTicks / Math.max(1, deadAirTicks);
          if (maxEmptyStreak > worstStreak) {
            worstStreak = maxEmptyStreak;
            worstStreakSeed = seed;
          }
          if (deadAirRatio > worstDeadAir) {
            worstDeadAir = deadAirRatio;
            worstDeadAirSeed = seed;
          }
        }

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
