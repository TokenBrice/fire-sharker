/**
 * pnpm sim:probe -- --list
 * pnpm sim:probe -- (--stage ID[,ID...] | --campaign core|classic)
 *   [--seed N | --seeds N,N,...] [--bot NAME] [--weapon ID] [--ticks N]
 * Writes one JSON line per independent stage/seed run, in the requested order.
 * Each stage starts at its arrival par (level 1 for stage one).
 */
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { choice, integer, loadProbeCatalog, parseOptions, UsageError, withSimViteServer } from './probe-options.mjs';

function readOptions(args) {
  const string = { type: 'string' };
  const options = {
    stage: string, campaign: string, seed: string, seeds: string,
    bot: string, weapon: string, ticks: string, list: { type: 'boolean' },
  };
  const values = parseOptions(args, options);
  if (!values.list && (values.stage === undefined) === (values.campaign === undefined)) {
    throw new UsageError('Choose either --stage ID[,ID...] or --campaign core|classic.');
  }
  if (values.seed !== undefined && values.seeds !== undefined) throw new UsageError('Choose either --seed or --seeds.');
  return values;
}

function unique(flag, values) {
  const repeated = values.find((value, i) => values.indexOf(value) !== i);
  if (repeated !== undefined) throw new UsageError(`Duplicate ${flag} value ${JSON.stringify(repeated)}. List each value once.`);
  return values;
}

function outcome(phase, bossTimedOut) {
  if (bossTimedOut) return 'boss_timeout';
  if (phase === 'Victory') return 'clear';
  if (phase === 'GameOver') return 'death';
  return 'cap';
}

export function resolveOptions(flags, { catalog, orders }) {
  const stages = [...orders.core, ...orders.classic];
  const bots = ['baseline', 'mastered', ...catalog.presets];
  if (flags.list) return { stages, weapons: catalog.planes, bots };

  const selected = flags.stage === undefined
    ? orders[choice('--campaign', flags.campaign, Object.keys(orders))]
    : unique('--stage', flags.stage.split(',').map(id => choice('--stage', id, stages)));
  const seedValues = flags.seeds === undefined ? [flags.seed ?? '7'] : flags.seeds.split(',');
  const seedFlag = flags.seeds === undefined ? '--seed' : '--seeds';
  const seeds = unique(seedFlag, seedValues.map(s => integer(seedFlag, s, 0, 0xffffffff)));
  const maxTicks = flags.ticks === undefined ? undefined : integer('--ticks', flags.ticks, 1, Number.MAX_SAFE_INTEGER);
  // These take one value, so a list is invalid either way. Name a repeat before choice() rejects the whole string.
  for (const flag of ['bot', 'weapon']) unique('--' + flag, (flags[flag] ?? '').split(','));
  const bot = choice('--bot', flags.bot ?? 'baseline', bots);
  const weapon = choice('--weapon', flags.weapon ?? 'wpn_spread', catalog.planes);
  return { stages: selected, seeds, maxTicks, bot, weapon };
}

async function probe(flags) {
  const data = await loadProbeCatalog();
  const options = resolveOptions(flags, data);
  if (flags.list) {
    console.log(JSON.stringify(options));
    return;
  }
  const { stages, seeds, maxTicks, bot, weapon } = options;
  await withSimViteServer(async server => {
    const { CONTENT_HASH } = await server.ssrLoadModule('/src/content/registry.ts');
    const { SIM_SCHEMA_VERSION } = await server.ssrLoadModule('/src/sim/constants.ts');
    const { runCampaignBot } = await server.ssrLoadModule('/tests/sim/bots/campaignBots.ts');
    const { buildParSnapshot, runHumanTelemetry } = await server.ssrLoadModule('/tests/sim/bots/balanceHarness.ts');
    for (const stage of stages) {
      const campaign = data.orders.core.includes(stage) ? 'core' : 'classic';
      const practiceSnapshot = [buildParSnapshot(stage, weapon), null];
      for (const seed of seeds) {
        const options = { startSectorId: stage, seed, p1WeaponId: weapon, maxTicks, practiceSnapshot };
        const row = {
          probeFormat: 1, simSchemaVersion: SIM_SCHEMA_VERSION, contentHash: CONTENT_HASH, campaign, stage, seed, bot, weapon,
          maxTicks: maxTicks ?? null,
        };
        if (data.catalog.presets.includes(bot)) {
          const run = runHumanTelemetry({ ...options, preset: bot });
          console.log(JSON.stringify({
            ...row, outcome: outcome(run.outcome, run.stages.some(stage => stage.bossTimedOut)), ticks: run.totalTicks, score: run.score,
            totalKills: run.totalKills, totalDeaths: run.totalDeaths, telemetry: run.stages[0],
          }));
        } else {
          const run = runCampaignBot({ ...options, style: bot });
          console.log(JSON.stringify({
            ...row, outcome: outcome(run.world.phase, run.sectors.some((s) => s.bossTimedOut)), ticks: run.clearTicks, score: run.world.economy.score,
            stateHash: run.stateHash, telemetry: run.sectors[0],
          }));
        }
      }
    }
  });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const start = performance.now();
    await probe(readOptions(process.argv.slice(2)));
    console.error(`sim-probe completed in ${Math.round(performance.now() - start)} ms`);
  } catch (err) {
    if (!(err instanceof UsageError)) throw err;
    console.error(err.message);
    process.exitCode = 2;
  }
}
