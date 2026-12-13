/**
 * pnpm sim:probe -- --list
 * pnpm sim:probe -- (--stage ID[,ID...] | --campaign core|classic)
 *   [--seed N | --seeds N,N,...] [--bot NAME] [--weapon ID] [--ticks N]
 * Writes one JSON line per independent stage/seed run, in the requested order.
 * Each stage starts at its arrival par (level 1 for stage one).
 */
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { createServer } from 'vite';

class UsageError extends Error {}

function readOptions(args) {
  const string = { type: 'string' };
  const options = {
    stage: string, campaign: string, seed: string, seeds: string,
    bot: string, weapon: string, ticks: string, list: { type: 'boolean' },
  };
  let parsed;
  try {
    // pnpm forwards the separator to package scripts.
    parsed = parseArgs({ args: args[0] === '--' ? args.slice(1) : args, options, tokens: true });
  } catch (err) {
    throw new UsageError(`${err.message}\nValid flags: ${Object.keys(options).map(key => '--' + key).join(', ')}`);
  }
  const seen = new Set();
  for (const token of parsed.tokens) {
    if (token.kind !== 'option') continue;
    if (seen.has(token.name)) throw new UsageError(`Use --${token.name} once.`);
    seen.add(token.name);
  }
  const { values } = parsed;
  if (values.list) {
    if (seen.size !== 1) throw new UsageError('Use --list alone.');
  } else if ((values.stage === undefined) === (values.campaign === undefined)) {
    throw new UsageError('Choose either --stage ID[,ID...] or --campaign core|classic.');
  }
  if (values.seed !== undefined && values.seeds !== undefined) throw new UsageError('Choose either --seed or --seeds.');
  return values;
}

function choice(flag, value, choices) {
  if (!choices.includes(value)) throw new UsageError(`Invalid ${flag} ${JSON.stringify(value)}. Valid values: ${choices.join(', ')}.`);
  return value;
}

function integer(flag, value, min, max) {
  const n = Number(value);
  if (!/^\d+$/.test(value) || !Number.isSafeInteger(n) || n < min || n > max) {
    throw new UsageError(`Invalid ${flag} ${JSON.stringify(value)}. Use a decimal integer from ${min} to ${max}.`);
  }
  return n;
}

function outcome(phase, bossTimedOut) {
  if (phase === 'Victory') return 'clear';
  if (phase === 'GameOver') return bossTimedOut ? 'boss_timeout' : 'death';
  return 'cap';
}

async function probe(flags) {
  const server = await createServer({
    root: fileURLToPath(new URL('../', import.meta.url)),
    server: { middlewareMode: true, hmr: false, ws: false, watch: null },
    appType: 'custom',
    logLevel: 'error',
  });
  try {
    const { CONTENT_HASH, CONTENT_REGISTRY } = await server.ssrLoadModule('/src/content/registry.ts');
    const { SIM_SCHEMA_VERSION } = await server.ssrLoadModule('/src/sim/constants.ts');
    const { runCampaignBot } = await server.ssrLoadModule('/tests/sim/bots/campaignBots.ts');
    const { ALL_PRESETS, ALL_WEAPONS, buildParSnapshot, runHumanTelemetry } = await server.ssrLoadModule('/tests/sim/bots/balanceHarness.ts');
    const orders = { core: CONTENT_REGISTRY.sectorOrder, classic: CONTENT_REGISTRY.classicSectorOrder };
    const stages = [...orders.core, ...orders.classic];
    const bots = ['baseline', 'mastered', ...ALL_PRESETS];
    if (flags.list) {
      console.log(JSON.stringify({ stages, weapons: ALL_WEAPONS, bots }));
      return;
    }

    const selected = flags.stage === undefined
      ? orders[choice('--campaign', flags.campaign, Object.keys(orders))]
      : flags.stage.split(',').map(id => choice('--stage', id, stages));
    const seedValues = flags.seeds === undefined ? [flags.seed ?? '7'] : flags.seeds.split(',');
    const seedFlag = flags.seeds === undefined ? '--seed' : '--seeds';
    const seeds = new Set(seedValues.map(s => integer(seedFlag, s, 0, 0xffffffff)));
    const maxTicks = flags.ticks === undefined ? undefined : integer('--ticks', flags.ticks, 1, Number.MAX_SAFE_INTEGER);
    const bot = choice('--bot', flags.bot ?? 'baseline', bots);
    const weapon = choice('--weapon', flags.weapon ?? 'wpn_spread', ALL_WEAPONS);
    for (const stage of new Set(selected)) {
      const campaign = orders.core.includes(stage) ? 'core' : 'classic';
      const practiceSnapshot = [buildParSnapshot(stage, weapon), null];
      for (const seed of seeds) {
        const options = { startSectorId: stage, seed, p1WeaponId: weapon, maxTicks, practiceSnapshot };
        const row = {
          probeFormat: 1, simSchemaVersion: SIM_SCHEMA_VERSION, contentHash: CONTENT_HASH, campaign, stage, seed, bot, weapon,
          maxTicks: maxTicks ?? null,
        };
        if (ALL_PRESETS.includes(bot)) {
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
  } finally {
    await server.close();
  }
}

try {
  const start = performance.now();
  await probe(readOptions(process.argv.slice(2)));
  console.error(`sim-probe completed in ${Math.round(performance.now() - start)} ms`);
} catch (err) {
  if (!(err instanceof UsageError)) throw err;
  console.error(err.message);
  process.exitCode = 2;
}
