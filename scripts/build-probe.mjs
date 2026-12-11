/**
 * node scripts/build-probe.mjs --list
 * node scripts/build-probe.mjs [--stage ID] [--start boss|stage] [--preset average]
 *   [--planes ID,...] [--masks N,...] [--y 272,190] [--fire ordinary,continuous] [--seeds 101,202,...] [--ticks N]
 *
 * Default: the flight review's 1,440 independent Otakebi attempts. JSONL on stdout, cell means on stderr.
 * Ranks are Focus, Flight, Role. Uptime denominators are active non-frozen pilot ticks. ShotsConnected counts
 * distinct damaging projectiles, hits include repeat impacts. Condition samples count calibrated boss hits,
 * conditionHitTicks counts ticks with any positive contribution. Flat builds have a null meanConditionBps.
 */
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { createServer } from 'vite';

class UsageError extends Error {}

function readOptions(args) {
  const string = { type: 'string' };
  const options = {
    stage: string, start: string, preset: string, planes: string, masks: string, y: string,
    fire: string, seeds: string, ticks: string, list: { type: 'boolean' },
  };
  let parsed;
  try {
    parsed = parseArgs({ args: args[0] === '--' ? args.slice(1) : args, options, tokens: true });
  } catch (err) {
    throw new UsageError(err.message);
  }
  const { values, tokens } = parsed;
  const seen = new Set();
  for (const token of tokens) {
    if (token.kind !== 'option') continue;
    if (seen.has(token.name)) throw new UsageError(`Use --${token.name} once.`);
    seen.add(token.name);
  }
  if (values.list && seen.size > 1) throw new UsageError('Use --list alone.');
  return values;
}

function schedule(flags, catalog, defaults) {
  function choice(key, value, choices) {
    if (!choices.includes(value)) throw new UsageError(`Invalid --${key} ${JSON.stringify(value)}. Choose from ${choices.join(', ')}.`);
    return value;
  }
  function integer(key, value, min, max) {
    const n = Number(value);
    if (!/^\d+$/.test(value) || !Number.isSafeInteger(n) || n < min || n > max) {
      throw new UsageError(`Use --${key} with integers from ${min} to ${max}.`);
    }
    return n;
  }
  function list(key, parse) {
    if (flags[key] === undefined) return defaults[key];
    const items = flags[key].split(',').map(parse);
    if (new Set(items).size !== items.length) throw new UsageError(`Duplicate value in --${key}.`);
    return items;
  }
  const stage = choice('stage', flags.stage ?? defaults.stage, catalog.stages.map(s => s.stage));
  const start = choice('start', flags.start ?? defaults.start, catalog.starts);
  if (start === 'boss' && catalog.stages.find(s => s.stage === stage).bossSegment < 0) {
    throw new UsageError(`${stage} has no boss. Use --start stage.`);
  }
  return {
    stage, start, preset: choice('preset', flags.preset ?? defaults.preset, catalog.presets),
    planes: list('planes', v => choice('planes', v, catalog.planes)),
    masks: list('masks', v => choice('masks', integer('masks', v, 0, Number.MAX_SAFE_INTEGER), catalog.masks)),
    y: list('y', v => integer('y', v, catalog.minY, catalog.maxY)),
    seeds: list('seeds', v => integer('seeds', v, 0, 0xffffffff)),
    fire: list('fire', v => choice('fire', v, catalog.fire)),
    ticks: integer('ticks', flags.ticks ?? defaults.ticks, 1, Number.MAX_SAFE_INTEGER),
  };
}

async function probe(flags) {
  const server = await createServer({
    root: fileURLToPath(new URL('../', import.meta.url)),
    server: { middlewareMode: true, hmr: false, ws: false, watch: null }, appType: 'custom', logLevel: 'error',
  });
  try {
    const { catalog, defaults, buildSchedule, runBuildProbe } = await server.ssrLoadModule('/tests/sim/bots/buildProbe.ts');
    if (flags.list) {
      console.log(JSON.stringify({ ...catalog, defaults }));
      return;
    }
    const options = schedule(flags, catalog, defaults);
    const cells = new Map();
    for (const c of buildSchedule(options)) {
      const row = runBuildProbe(c);
      console.log(JSON.stringify(row));
      const key = `${c.weapon} · ${c.firePolicy} · Y${c.y}`;
      const cell = cells.get(key) ?? { attempts: 0, clears: 0, wins: 0, seconds: 0, deaths: 0, timeouts: 0, caps: 0 };
      cell.attempts++;
      if (row.outcome === 'clear') cell.clears++;
      if (row.outcome === 'cap') cell.caps++;
      if (row.bossTimedOut) cell.timeouts++;
      if (row.winSeconds !== null) {
        cell.wins++;
        cell.seconds += row.winSeconds;
      }
      cell.deaths += row.deaths;
      cells.set(key, cell);
    }
    for (const [key, cell] of cells) {
      const mean = cell.wins ? (cell.seconds / cell.wins).toFixed(1) : '—';
      console.error(`${key} | clears ${cell.clears}/${cell.attempts} | mean boss s ${mean} | deaths ${cell.deaths} | boss timeouts ${cell.timeouts} | caps ${cell.caps}`);
    }
  } finally {
    await server.close();
  }
}

try {
  await probe(readOptions(process.argv.slice(2)));
} catch (err) {
  if (!(err instanceof UsageError)) throw err;
  console.error(err.message);
  process.exitCode = 2;
}
