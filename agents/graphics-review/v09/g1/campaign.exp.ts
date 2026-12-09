// g1 (f1/campaign.exp.ts + THREAT): continuous solo campaign runs, one preset x one weapon x one Threat x SEEDS.
// Env: CAMPAIGN=classic|core, PRESET=average|skilled, WEAPON, THREAT (default 0), SEEDS="101,...", EXP_OUT, TAG.
// One JSON line per run. `arrMod[i]` = Modules held on arrival at stage i; `finalModules` at run end.
import { appendFileSync } from 'node:fs';
import { it } from 'vitest';
import { CLASSIC_SECTOR_ORDER } from '@content/classic';
import { CONTENT_REGISTRY } from '@content/registry';
import type { CampaignSectorId } from '@content/types';
import { DEFAULT_SEEDS_12, runHumanTelemetry } from '../../../../tests/sim/bots/balanceHarness';

const campaign = (process.env.CAMPAIGN ?? 'classic') as 'classic' | 'core';
const preset = (process.env.PRESET ?? 'average') as 'average' | 'skilled';
const weapon = (process.env.WEAPON ?? 'wpn_flamer') as never;
const threat = Number(process.env.THREAT ?? '0');
const out = process.env.EXP_OUT!;
const tag = process.env.TAG ?? '';
const seeds = process.env.SEEDS ? process.env.SEEDS.split(',').map(Number) : DEFAULT_SEEDS_12;

it(`${campaign} ${preset} ${weapon} T${threat} ${tag}`, () => {
  const order: readonly CampaignSectorId[] = campaign === 'classic' ? CLASSIC_SECTOR_ORDER : CONTENT_REGISTRY.sectorOrder;
  for (const seed of seeds) {
    const r = runHumanTelemetry({ preset, seed, startSectorId: order[0]!, maxSectorIndex: order.length - 1, p1WeaponId: weapon, threatRank: threat });
    appendFileSync(out, JSON.stringify({
      tag, campaign, preset, weapon, threat, seed, outcome: r.outcome, ticks: r.totalTicks, livesLeft: r.livesLeft,
      deathStage: r.deathSectorId === null ? null : order.indexOf(r.deathSectorId) + 1,
      deathInBoss: r.deathInBoss,
      finalModules: r.finalModules,
      bossDefeated: r.stages.map((s) => s.bossDefeated),
      bossTimedOut: r.stages.map((s) => s.bossTimedOut),
      bossFightTicks: r.stages.map((s) => s.bossFightTicks),
      bossDeaths: r.stages.map((s) => s.bossDeaths),
      stageDeaths: r.stages.map((s) => s.stageDeaths),
      stageShatters: r.stages.map((s) => s.stageShatters),
      bossShatters: r.stages.map((s) => s.bossShatters),
      arrLives: r.stages.map((s) => s.arrivalLives),
      arrLv: r.stages.map((s) => s.arrivalWeaponLevel),
      arrOvh: r.stages.map((s) => s.arrivalOverhauls),
      arrMod: r.stages.map((s) => s.arrivalModules),
      exitMod: r.stages.map((s) => s.exitModules),
    }) + '\n');
  }
});
