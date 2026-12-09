// f1 (copy of c1/campaign.exp.ts; same env): continuous campaign runs (Threat 0, solo), one preset x one weapon x SEEDS.
// Env: CAMPAIGN=classic|core, PRESET, WEAPON, EXP_OUT, TAG,
//      BOSS_MULT="c2,c3,...,c10" (Classic bossHpMultBps override, optional),
//      TIMEOUT="t2,...,t10" or a single number (Classic boss timeoutTicks override, optional; 99999 = uncapped),
//      SEEDS="101,202,..." (default: DEFAULT_SEEDS_12),
//      PLANE_OVERRIDE='{"wpn_beam":{"startBombs":2}}' (test-side weaponPlanes field overrides, optional).
//      CF=<c1 cf.ts counterfactual> (applied last; e.g. pre09, fw:...).
// One JSON line per run.
import { appendFileSync } from 'node:fs';
import { it } from 'vitest';
import { CLASSIC_SECTORS, CLASSIC_SECTOR_ORDER } from '@content/classic';
import { CONTENT_REGISTRY } from '@content/registry';
import type { BossId, CampaignSectorId } from '@content/types';
import { applyCf } from '@exp/cf';
import { DEFAULT_SEEDS_12, buildCounterfactualRegistry, runHumanTelemetry } from '../../../../tests/sim/bots/balanceHarness';

const campaign = (process.env.CAMPAIGN ?? 'classic') as 'classic' | 'core';
const preset = (process.env.PRESET ?? 'average') as 'average' | 'skilled';
const weapon = (process.env.WEAPON ?? 'wpn_flamer') as never;
const out = process.env.EXP_OUT!;
const tag = process.env.TAG ?? '';
const seeds = process.env.SEEDS ? process.env.SEEDS.split(',').map(Number) : DEFAULT_SEEDS_12;
const classicBossStages = CLASSIC_SECTOR_ORDER.filter((id) => CLASSIC_SECTORS[id].bossId !== null);

function registry() {
  const base = baseRegistry();
  const po = process.env.PLANE_OVERRIDE ? (JSON.parse(process.env.PLANE_OVERRIDE) as Record<string, object>) : null;
  if (!po) return base;
  const weaponPlanes = { ...base.weaponPlanes } as Record<string, object>;
  for (const [id, o] of Object.entries(po)) weaponPlanes[id] = { ...weaponPlanes[id], ...o };
  return { ...base, weaponPlanes } as typeof base;
}

function baseRegistry() {
  const mult = process.env.BOSS_MULT?.split(',').map(Number);
  const to = process.env.TIMEOUT?.split(',').map(Number);
  if (!mult && !to) return CONTENT_REGISTRY;
  const bossHpMultBps: Partial<Record<CampaignSectorId, number>> = {};
  const bossTimeoutTicks: Partial<Record<BossId, number>> = {};
  classicBossStages.forEach((sid, i) => {
    if (mult) bossHpMultBps[sid] = mult[i]!;
    if (to) bossTimeoutTicks[CLASSIC_SECTORS[sid].bossId!] = to.length === 1 ? to[0]! : to[i]!;
  });
  return buildCounterfactualRegistry({ bossHpMultBps, bossTimeoutTicks });
}

it(`${campaign} ${preset} ${weapon} ${tag}`, () => {
  const order: readonly CampaignSectorId[] = campaign === 'classic' ? CLASSIC_SECTOR_ORDER : CONTENT_REGISTRY.sectorOrder;
  const reg = applyCf(registry(), process.env.CF) as typeof CONTENT_REGISTRY;
  for (const seed of seeds) {
    const r = runHumanTelemetry({ preset, seed, startSectorId: order[0]!, maxSectorIndex: order.length - 1, p1WeaponId: weapon, registry: reg });
    appendFileSync(out, JSON.stringify({
      tag, cf: process.env.CF ?? null, campaign, preset, weapon, seed, outcome: r.outcome, ticks: r.totalTicks, livesLeft: r.livesLeft,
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
