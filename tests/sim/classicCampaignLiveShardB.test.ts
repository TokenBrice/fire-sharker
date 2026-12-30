import { describe, expect, it } from 'vitest';
import { CLASSIC_SECTOR_ORDER, CLASSIC_STAGE_META } from '@content/classic';
import { CONTENT_HASH, CONTENT_REGISTRY } from '@content/registry';
import { MAX_WEAPON_LEVEL } from '@sim/constants';
import { buildWorldFromLaunchSpec } from '@sim/replay';
import { stepWorld } from '@sim/step';
import { computeStateHash } from '@sim/state/world';
import { campaignBotInput } from './bots/campaignBots';
import { createV07WorldInit, launchSpecFromWorldInit } from './helpers/worldInit';
import { describeClassicFlights, flySmokeStage, SMOKE_TICKS } from './classicCampaignLiveHarness';

describeClassicFlights('B');

describe('Classic 10-Stage Campaign — (c) All-10-Stage Live Tilemap Alignment & Smoke Gate', () => {
  for (const [stageIndex, sectorId] of CLASSIC_SECTOR_ORDER.entries()) {
    const meta = CLASSIC_STAGE_META[stageIndex]!;
    it(`${sectorId} (${meta.displayName}): 300 ticks zero NaN, every ground spawn on its authored tile, linked turret pods welded`, { timeout: 60_000 }, () => {
      const smoke = flySmokeStage(stageIndex);
      const { stats } = smoke;
      const label = `${sectorId} tick=${smoke.world.tick} ${JSON.stringify(stats)}`;
      // 300 live ticks of the real stage: still Playing the same scroll_map, zero NaN / out-of-envelope coords.
      expect(smoke.tickAfterSmoke, label).toBeGreaterThanOrEqual(SMOKE_TICKS);
      expect(smoke.sectorAfterSmoke, label).toBe(sectorId);
      expect(smoke.segmentKindAfterSmoke, label).toBe('scroll_map');
      expect(smoke.world.phase, label).toBe('Playing');
      expect(smoke.world.timeline.sectorId, label).toBe(sectorId);
      expect(smoke.world.timeline.isBossSegment, label).toBe(false);
      // Every live ground spawn sat on its authored landmark surface (the observer throws on the first miss).
      expect(stats.spawned, label).toBeGreaterThan(0);
      expect(stats.groundSpawned, label).toBeGreaterThanOrEqual(1);
      expect(stats.splineSpawned, label).toBeGreaterThan(0);
      // Linked multi-turret vehicle: exactly two pods welded to their parent hull on every live tick.
      expect(stats.linkedHulls, label).toBeGreaterThanOrEqual(1);
      expect(stats.linkedMounts, label).toBe(stats.linkedHulls * 2);
      expect(stats.weldedTicks, label).toBeGreaterThanOrEqual(60);
      expect(stats.maxActive, label).toBeGreaterThan(0);
      expect(smoke.world.boss.active, label).toBe(false);
      if (process.env.TEST_TELEMETRY === '1') {
        console.log(
          `[classicCampaignLive] smoke ${sectorId} (${meta.displayName}): tick=${smoke.world.tick} spawned=${stats.spawned} ground=${stats.groundSpawned} (sea=${stats.seaSpawned}, bridge=${stats.bridgeSpawned}) spline=${stats.splineSpawned} linkedHulls=${stats.linkedHulls} linkedMounts=${stats.linkedMounts} weldedTicks=${stats.weldedTicks} maxActive=${stats.maxActive}`,
        );
      }
    });
  }

  it('campaign bot harness varies early Classic C1 trajectories deterministically across seeds (SIM_R2_AUDIT P2-6)', () => {
    const seeds = [20260301, 7, 1] as const;
    const hashes = new Set<number>();
    for (const style of ['baseline', 'mastered'] as const) {
      hashes.clear();
      for (const seed of seeds) {
        const spec = launchSpecFromWorldInit(
          createV07WorldInit({
            seed,
            sectorId: 'classic_s1',
            weapons: ['wpn_seeker', null],
            startWeaponLevel: 1,
            maxSectorIndex: 0,
            rules: { maxWeaponLevel: MAX_WEAPON_LEVEL },
          }),
        );
        const w1 = buildWorldFromLaunchSpec(spec, CONTENT_REGISTRY, CONTENT_HASH);
        const w2 = buildWorldFromLaunchSpec(spec, CONTENT_REGISTRY, CONTENT_HASH);
        for (let t = 0; t < 240; t++) {
          stepWorld(w1, campaignBotInput(style, w1, 0), 0, CONTENT_REGISTRY, { maxSectorIndex: 0 });
          stepWorld(w2, campaignBotInput(style, w2, 0), 0, CONTENT_REGISTRY, { maxSectorIndex: 0 });
        }
        const h1 = computeStateHash(w1);
        expect(h1, `${style} seed=${seed} deterministic repeatability`).toBe(computeStateHash(w2));
        hashes.add(h1);
      }
      expect(hashes.size, `${style} seeds ${seeds.join(',')} produce 3 distinct Classic C1 trajectories`).toBe(seeds.length);
    }
  });
});
