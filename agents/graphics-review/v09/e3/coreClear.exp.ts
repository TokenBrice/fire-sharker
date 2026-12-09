// e3: continuous Core S1->S6 runs (Threat 0, solo) for one preset x one weapon over the 12 default seeds.
// Writes one JSON line per run: outcome, death sector/boss, arrival weapon level per sector, boss timeouts.
import { appendFileSync } from 'node:fs';
import { it } from 'vitest';
import { CONTENT_REGISTRY } from '@content/registry';
import { DEFAULT_SEEDS_12, runHumanTelemetry } from '../../../../tests/sim/bots/balanceHarness';

const preset = (process.env.PRESET ?? 'average') as 'average' | 'skilled';
const weapon = (process.env.WEAPON ?? 'wpn_beam') as never;
const out = process.env.EXP_OUT!;

it(`core ${preset} ${weapon}`, () => {
  const order = CONTENT_REGISTRY.sectorOrder;
  for (const seed of DEFAULT_SEEDS_12) {
    const r = runHumanTelemetry({ preset, seed, startSectorId: order[0]!, maxSectorIndex: order.length - 1, p1WeaponId: weapon });
    appendFileSync(out, JSON.stringify({
      preset, weapon, seed, outcome: r.outcome, ticks: r.totalTicks,
      deathSector: r.deathSectorId === null ? null : order.indexOf(r.deathSectorId as never) + 1,
      deathInBoss: r.deathInBoss, livesLeft: r.livesLeft,
      arrLv: r.stages.map((s) => s.arrivalWeaponLevel),
      bossArrLv: r.stages.map((s) => s.bossArrivalWeaponLevel),
      bossTimedOut: r.stages.map((s) => s.bossTimedOut),
      bossFightSec: r.stages.map((s) => Math.round(s.bossFightTicks / 6) / 10),
      stageTicks: r.stages.map((s) => s.stageTicks),
    }) + '\n');
  }
});
