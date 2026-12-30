import { describe, expect, it } from 'vitest';
import { CONTENT_REGISTRY } from '@content/registry';
import type { SectorDef, SectorId } from '@content/types';
import { PLAYFIELD_H_FX, PLAYFIELD_W_FX } from '@sim/constants';
import { stepWorld } from '@sim/step';
import { campaignBotInput, createCampaignWorld, pickRefitOfferForBot } from './bots/campaignBots';

export const SECTORS: readonly SectorDef[] = CONTENT_REGISTRY.sectorOrder.map((id) => CONTENT_REGISTRY.sectors[id]);

export function describeDeadAir(weaponId: 'wpn_beam' | 'wpn_spread'): void {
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
  });
}
