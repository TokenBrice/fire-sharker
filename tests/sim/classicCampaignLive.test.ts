import { describe, expect, it } from 'vitest';
import { CLASSIC_SECTOR_ORDER, CLASSIC_STAGE_META } from '@content/classic';
import { CONTENT_REGISTRY } from '@content/registry';
import { cloneWorldState, computeStateHash, deserializeWorldState, serializeWorldState, type WorldState } from '@sim/state/world';
import {
  describeClassicFlights,
  expectReplayVerifies,
  flyClassicCampaign,
  STAGE1_WEAPON,
  stageSummary,
  type CampaignFlight,
  type FlightHooks,
} from './classicCampaignLiveHarness';

const STAGE1_MAX_TICKS = 20_000;

/* ------------------------------------------------------------------ */
/* 0. Built-in registry wiring                                         */
/* ------------------------------------------------------------------ */

describe('Classic 10-Stage Campaign — built-in CONTENT_REGISTRY wiring', () => {
  it('ships the authored classic_s1..classic_s10 arc with the canonical stage meta, boss arc, 20-col tilemaps and Act structure', () => {
    expect(CONTENT_REGISTRY.classicSectorOrder).toEqual([...CLASSIC_SECTOR_ORDER]);
    expect(CLASSIC_SECTOR_ORDER).toHaveLength(10);
    expect(CLASSIC_STAGE_META.map((meta) => meta.sectorId)).toEqual([...CLASSIC_SECTOR_ORDER]);
    CLASSIC_SECTOR_ORDER.forEach((sectorId, i) => {
      const meta = CLASSIC_STAGE_META[i]!;
      const sector = CONTENT_REGISTRY.classicSectors![sectorId];
      const label = `${sectorId} (${meta.displayName})`;
      expect(sector.id, label).toBe(sectorId);
      expect(sector.index, label).toBe(i);
      expect(sector.displayName, label).toBe(meta.displayName);
      expect(sector.bossId, label).toBe(meta.bossId);
      expect(sector.trackId, label).toBe(meta.trackId);
      expect(sector.actIndex, label).toBe(i < 4 ? 1 : i < 7 ? 2 : 3);
      const [map, boss] = sector.segments;
      expect(map?.kind, label).toBe('scroll_map');
      if (meta.bossId === null) {
        expect(sector.segments, label).toHaveLength(1);
        expect(boss, label).toBeUndefined();
      } else {
        expect(sector.segments, label).toHaveLength(2);
        expect(boss?.kind, label).toBe('boss');
        expect(boss?.kind === 'boss' ? boss.bossId : null, label).toBe(meta.bossId);
      }
      expect(sector.tilemap?.cols, label).toBe(20);
      expect(sector.tilemap?.biomeId, label).toBe(meta.biomeId);
      expect(map?.kind === 'scroll_map' ? map.totalScrollPx : 0, label).toBe(
        sector.tilemap!.rows * sector.tilemap!.rowHeightPx,
      );
      expect(sector.tilemap?.tiles, label).toHaveLength(sector.tilemap!.rows * 20);
    });
  });
});

/* ------------------------------------------------------------------ */
/* (a) Stage 1 — Starter MK-I Lv 1 Spread live playtest               */
/* ------------------------------------------------------------------ */

describe('Classic 10-Stage Campaign — (a) Stage 1 AIRBASE ASSAULT Starter MK-I Lv 1 Spread playtest (Takeoff + 2 Mini-Bosses, No End Boss)', () => {
  const stage1 = (hooks?: FlightHooks): CampaignFlight =>
    flyClassicCampaign({
      weaponId: STAGE1_WEAPON,
      maxSectorIndex: 0,
      maxTicks: STAGE1_MAX_TICKS,
      recordReplay: true,
      ...(hooks !== undefined ? { hooks } : {}),
    });

  it('clears Stage 1 (no end boss, 2 Heavy Super-Tank mini-bosses) with zero timeouts, <= 2 deaths, >= 60% stage kills, <= 60 peak bullets, zero NaN — bit-identical across 2 runs and through both replay codecs', { timeout: 120_000 }, () => {
    const first = stage1();
    const { world } = first;
    const stage = first.stages[0]!;
    const summary = stageSummary(stage);
    if (process.env.TEST_TELEMETRY === '1') {
      console.log(`[classicCampaignLive] stage1 ${STAGE1_WEAPON}: total=${world.tick}t ${summary} peakBullets=${stage.peakBullets}`);
    }
    expect(world.phase, summary).toBe('Victory');
    expect(first.snapshotTick).toBe(-1);
    expect(first.stages, summary).toHaveLength(1);
    expect(stage.sectorId, summary).toBe('classic_s1');
    expect(stage.bossId, summary).toBeNull();
    expect(stage.bossDefeated, summary).toBe(false);
    expect(stage.bossTimedOut, summary).toBe(false);
    expect(stage.bossTicks, summary).toBe(0);
    expect(world.boss.bossId, summary).toBeNull();
    // Zero deaths, or at most two deaths with positive lives remaining.
    expect(stage.deaths, summary).toBeLessThanOrEqual(2);
    expect(world.players[0].status, summary).toBe('Alive');
    expect(world.players[0].lives, summary).toBeGreaterThan(0);
    // Lv 1 Spread melts Stage 1: strong stage clear rate and clean bullet density.
    expect(stage.stageSpawned, summary).toBeGreaterThan(60);
    expect(stage.stageKills / stage.stageSpawned, summary).toBeGreaterThanOrEqual(0.6);
    expect(stage.peakStageBullets, summary).toBeLessThanOrEqual(60);
    expect(stage.peakBullets, summary).toBeLessThanOrEqual(75);
    // Power curve: early Red Blimps lift the starter to at least Lv 2 during Stage 1.
    expect(stage.weaponLevelAtBoss, summary).toBeGreaterThanOrEqual(2);
    // Pure Score: Stage 1 banks a positive Score at its hand-over; a single-stage run is final (no Refit Bay).
    expect(stage.scoreAtEnd, summary).toBeGreaterThan(0);
    expect(stage.scoreAtEnd, summary).toBe(world.economy.score);
    expect(stage.refitBays, summary).toBe(0);
    expect(first.draftCommands, summary).toEqual([]);
    expect(world.players[0].upgradeMask, summary).toBe(0);
    expect(world.players[0].modules, summary).toEqual([]);
    expect(world.economy.trueClear, summary).toBe(false);
    // Stage 1 authors exactly 1 linked Heavy Landship (r108) with 2 welded turret pods.
    expect(first.stats.linkedHulls, summary).toBe(1);
    expect(first.stats.linkedMounts, summary).toBe(2);
    expect(first.stats.groundSpawned, summary).toBeGreaterThan(20);

    // The whole stage is a pure function of the content and the pilot policy.
    const second = stage1();
    const twinSummary = stageSummary(second.stages[0]!);
    expect(second.world.phase, twinSummary).toBe('Victory');
    expect(second.world.tick, twinSummary).toBe(world.tick);
    expect(second.stages, twinSummary).toEqual(first.stages);
    expect(second.draftCommands, twinSummary).toEqual(first.draftCommands);
    expect(second.stats, twinSummary).toEqual(first.stats);
    expect(second.stateHash, twinSummary).toBe(first.stateHash);
    expect(second.serialized, twinSummary).toEqual(first.serialized);
    expect(second.replay?.inputs, twinSummary).toEqual(first.replay?.inputs);
    expect(second.replay?.finalStateHash, twinSummary).toBe(first.replay?.finalStateHash);

    // The recorded ReplayFileV4 re-verifies bit-identically through JSON + FSHK against the live final hash.
    expectReplayVerifies(first, 'stage1 spread');
  });

  it('clone / serialize / deserialize / hash round-trip mid-stage (linked landship pods + spline flock live) continues bit-identically to the plain run and still verifies', { timeout: 120_000 }, () => {
    let podsAtSnapshot = 0;
    const hooks: FlightHooks = {
      snapshotWhen: (world): boolean => {
        if (world.boss.active || world.timeline.segmentKind !== 'scroll_map') return false;
        let pods = 0;
        let spliners = 0;
        for (const e of world.pools.enemies) {
          if (!e.active || e.bossPartId !== null) continue;
          if (e.parentEnemyUid >= 0) pods += 1;
          else if (e.path === 'spline') spliners += 1;
        }
        if (pods >= 2 && spliners >= 1) podsAtSnapshot = pods;
        return podsAtSnapshot > 0;
      },
      snapshot: (world): WorldState => {
        const hash = computeStateHash(world);
        const serialized = serializeWorldState(world);
        const clone = cloneWorldState(world);
        expect(clone).not.toBe(world);
        expect(computeStateHash(clone)).toBe(hash);
        expect(serializeWorldState(clone)).toEqual(serialized);
        const restored = deserializeWorldState(JSON.parse(JSON.stringify(serialized)) as unknown);
        expect(computeStateHash(restored)).toBe(hash);
        expect(serializeWorldState(restored)).toEqual(serialized);
        expect(restored.timeline.sectorId).toBe('classic_s1');
        expect(restored.timeline.segmentKind).toBe('scroll_map');
        expect(restored.refitOffer).toEqual(world.refitOffer);
        // The flight continues on the deserialized copy.
        return restored;
      },
    };
    const roundTripped = stage1(hooks);
    const stage = roundTripped.stages[0]!;
    const summary = `snapshotTick=${roundTripped.snapshotTick} ${stageSummary(stage)}`;
    expect(roundTripped.snapshotTick, 'mid-stage round-trip actually happened').toBeGreaterThan(0);
    expect(podsAtSnapshot, summary).toBeGreaterThanOrEqual(2);
    expect(roundTripped.world.phase, summary).toBe('Victory');
    expect(roundTripped.world.boss.timedOut, summary).toBe(false);
    expect(roundTripped.stats.linkedHulls, summary).toBe(1);
    expect(roundTripped.stats.linkedMounts, summary).toBe(2);

    // Bit-identical to a plain flight that never round-tripped.
    const reference = stage1();
    expect(roundTripped.world.tick, summary).toBe(reference.world.tick);
    expect(roundTripped.stages, summary).toEqual(reference.stages);
    expect(roundTripped.stats, summary).toEqual(reference.stats);
    expect(roundTripped.stateHash, summary).toBe(reference.stateHash);
    expect(roundTripped.serialized, summary).toEqual(reference.serialized);
    expectReplayVerifies(roundTripped, 'stage1 round-trip');
  });
});

describeClassicFlights('A');
