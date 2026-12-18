/**
 * Fire Sharker v0.9 (b1) — shared runner for the human-bot balance gates (`humanBalance*.test.ts`).
 *
 * Test-side only. Runs continuous Threat 0 solo campaigns with the deterministic human-like bots and reduces them
 * to clear counts and per-boss engaged fight seconds (`world.boss.elapsedTicks / 60`).
 */
import { CLASSIC_SECTOR_ORDER } from '@content/classic';
import { CONTENT_REGISTRY } from '@content/registry';
import type { ThreatRank } from '@content/threatRanks';
import type { BossId, CampaignSectorId, WeaponId } from '@content/types';
import { runHumanTelemetry, type RunTelemetry } from './balanceHarness';
import type { HumanSkillPreset } from './humanBots';

export type GateCampaign = 'classic' | 'core';

/** `101 · k` for `k = 1..n` (the first 12 equal `DEFAULT_SEEDS_12`). */
export function gateSeeds(n: number): readonly number[] {
  return Array.from({ length: n }, (_, i) => 101 * (i + 1));
}

export function campaignOrder(campaign: GateCampaign): readonly CampaignSectorId[] {
  return campaign === 'classic' ? CLASSIC_SECTOR_ORDER : CONTENT_REGISTRY.sectorOrder;
}

export function runGateCampaign(
  campaign: GateCampaign,
  preset: HumanSkillPreset,
  p1WeaponId: WeaponId,
  seeds: readonly number[],
  threatRank: ThreatRank = 0,
): readonly RunTelemetry[] {
  const order = campaignOrder(campaign);
  return seeds.map((seed) =>
    runHumanTelemetry({ preset, seed, startSectorId: order[0]!, maxSectorIndex: order.length - 1, p1WeaponId, threatRank }),
  );
}

export function clearCount(runs: readonly RunTelemetry[]): number {
  return runs.filter((r) => r.outcome === 'Victory').length;
}

export interface BossFightStat {
  readonly stageIndex: number;
  readonly bossId: BossId;
  readonly timeoutTicks: number;
  /** Fights that ended (defeated or timed out). */
  readonly fights: number;
  readonly timeouts: number;
  readonly meanSec: number;
  readonly maxSec: number;
}

/** Per-stage engaged boss fight stats over every fight that ended (deaths mid-fight are excluded). */
export function bossFightStats(runs: readonly RunTelemetry[]): readonly BossFightStat[] {
  const byStage = new Map<number, { bossId: BossId; secs: number[]; timeouts: number }>();
  for (const run of runs) {
    run.stages.forEach((st, i) => {
      if (st.bossId === null || !(st.bossDefeated || st.bossTimedOut)) return;
      const cell = byStage.get(i) ?? { bossId: st.bossId, secs: [], timeouts: 0 };
      cell.secs.push(st.bossFightTicks / 60);
      if (st.bossTimedOut) cell.timeouts += 1;
      byStage.set(i, cell);
    });
  }
  return [...byStage.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([stageIndex, c]) => ({
      stageIndex,
      bossId: c.bossId,
      timeoutTicks: CONTENT_REGISTRY.bosses[c.bossId].timeoutTicks,
      fights: c.secs.length,
      timeouts: c.timeouts,
      meanSec: c.secs.reduce((a, s) => a + s, 0) / c.secs.length,
      maxSec: Math.max(...c.secs),
    }));
}
