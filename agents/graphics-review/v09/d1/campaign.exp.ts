// d1 (copy of b1/campaign.exp.ts; registry from d1/lib.ts CF + PLANE_OVERRIDE): continuous campaign runs (Threat 0, solo), one preset x one weapon x SEEDS.
// Env: CAMPAIGN=classic|core, PRESET, WEAPON, EXP_OUT, TAG,
//      SEEDS="101,202,..." (default: DEFAULT_SEEDS_12),
//      PLANE_OVERRIDE='{"wpn_beam":{"startBombs":2}}' (test-side weaponPlanes field overrides, optional),
//      CF=<d1 lib.ts candidate grammar>, BOT=<HumanBotParams JSON override>.
// One JSON line per run.
import { appendFileSync } from 'node:fs';
import { it } from 'vitest';
import { CLASSIC_SECTOR_ORDER } from '@content/classic';
import { CONTENT_REGISTRY } from '@content/registry';
import type { CampaignSectorId } from '@content/types';
import { DEFAULT_SEEDS_12, runHumanTelemetry } from '../../../../tests/sim/bots/balanceHarness';
import { registryFromEnv } from './lib';
import { applyBotFix } from './botfix';

applyBotFix();

const campaign = (process.env.CAMPAIGN ?? 'classic') as 'classic' | 'core';
const preset = (process.env.PRESET ?? 'average') as 'average' | 'skilled';
const weapon = (process.env.WEAPON ?? 'wpn_flamer') as never;
const out = process.env.EXP_OUT!;
const tag = process.env.TAG ?? '';
const seeds = process.env.SEEDS ? process.env.SEEDS.split(',').map(Number) : DEFAULT_SEEDS_12;

function registry() {
  return registryFromEnv();
}

it(`${campaign} ${preset} ${weapon} ${tag}`, () => {
  const order: readonly CampaignSectorId[] = campaign === 'classic' ? CLASSIC_SECTOR_ORDER : CONTENT_REGISTRY.sectorOrder;
  const reg = registry();
  for (const seed of seeds) {
    const r = runHumanTelemetry({ preset, seed, paramsOverride: process.env.BOT ? JSON.parse(process.env.BOT) : undefined, startSectorId: order[0]!, maxSectorIndex: order.length - 1, p1WeaponId: weapon, registry: reg });
    appendFileSync(out, JSON.stringify({
      tag, cf: process.env.CF ?? null, plane: process.env.PLANE_OVERRIDE ?? null, bot: process.env.BOT ?? null, campaign, preset, weapon, seed, outcome: r.outcome, ticks: r.totalTicks, livesLeft: r.livesLeft,
      deathStage: r.deathSectorId === null ? null : order.indexOf(r.deathSectorId) + 1,
      deathInBoss: r.deathInBoss, deathPhase: r.deathPhaseLabel,
      arrLv: r.stages.map((s) => s.arrivalWeaponLevel),
      bossArrLv: r.stages.map((s) => s.bossArrivalWeaponLevel),
      bossId: r.stages.map((s) => s.bossId),
      bossDefeated: r.stages.map((s) => s.bossDefeated),
      bossTimedOut: r.stages.map((s) => s.bossTimedOut),
      bossFightTicks: r.stages.map((s) => s.bossFightTicks),
      bossDeaths: r.stages.map((s) => s.bossDeaths),
      bossShatters: r.stages.map((s) => s.bossShatters),
      stageDeaths: r.stages.map((s) => s.stageDeaths),
      stageShatters: r.stages.map((s) => s.stageShatters),
      deathFrac: r.stages.map((s) => s.deathStageFraction),
      stageTicks: r.stages.map((s) => s.stageTicks),
      arrLives: r.stages.map((s) => s.arrivalLives),
      arrBombs: r.stages.map((s) => s.arrivalBombs),
      arrOvh: r.stages.map((s) => s.arrivalOverhauls),
      arrMod: r.stages.map((s) => s.arrivalModules),
      killedPct: r.stages.map((s) => Math.round(s.killedPct * 10) / 10),
      leakedPerMin: r.stages.map((s) => Math.round(s.leakedPerMin * 10) / 10),
      onScreenMean: r.stages.map((s) => Math.round(s.onScreenMean * 100) / 100),
      stageHitsPerMin: r.stages.map((s) => Math.round(s.stageHitsPerMin * 100) / 100),
      stageBombsUsed: r.stages.map((s) => s.stageBombsUsed),
      bossBombsUsed: r.stages.map((s) => s.bossBombsUsed),
      meanStageLv: r.stages.map((s) => Math.round(s.meanStageWeaponLevel * 100) / 100),
    }) + '\n');
  }
});
