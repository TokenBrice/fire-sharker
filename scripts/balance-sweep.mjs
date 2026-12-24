/**
 * pnpm balance:sweep -- [--campaign core,classic] [--preset average] [--planes ID,...] [--seeds 48] [--fire ordinary|continuous|both] [--jobs 15] [--out DIR]
 * Live plane-parity sweep (balance-v5 §5): continuous Threat 0 solo campaigns with the human bot, seeds 101·1..101·N.
 * Ordinary preserves historical pauses and filenames. Held-Fire rows add firePolicy and a -continuous filename suffix.
 * Writes one JSONL per campaign × plane to --out (default agents/balance-sweep/) and prints the parity table:
 * clears, mean boss fight (defeated bosses) and where the failed runs died.
 */
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { choice, integer, parseOptions, UsageError } from './probe-options.mjs';
import { cpus } from 'node:os';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const PLANES = {
  wpn_flame: 'Bastion',
  wpn_flamer: 'Fire Shark',
  wpn_beam: 'Lancer',
  wpn_spread: 'Shrike',
  wpn_seeker: 'Wasp',
  wpn_chakram: 'Glaive',
};
const argv = process.argv.slice(2);

if (argv[0] === '--worker') {
  const [, campaign, preset, weapon, seedsArg, firePolicy, threatArg] = argv;
  const threatRank = Number(threatArg ?? 0);
  const { createServer } = await import('vite');
  const server = await createServer({ root: ROOT, server: { middlewareMode: true, hmr: false, ws: false, watch: null }, appType: 'custom', logLevel: 'error' });
  try {
    const { campaignOrder, runGateCampaign } = await server.ssrLoadModule('/tests/sim/bots/humanGates.ts');
    const { runHumanTelemetry } = await server.ssrLoadModule('/tests/sim/bots/balanceHarness.ts');
    const order = campaignOrder(campaign);
    const continuous = firePolicy === 'continuous';
    for (let i = 1; i <= Number(seedsArg); i++) {
      const seed = 101 * i;
      const r = continuous
        ? runHumanTelemetry({ preset, seed, startSectorId: order[0], maxSectorIndex: order.length - 1, p1WeaponId: weapon, firePolicy, threatRank })
        : runGateCampaign(campaign, preset, weapon, [seed], threatRank)[0];
      // [stage index, engaged fight s, defeated, timed out] for every boss fight that ended.
      const bosses = r.stages.flatMap((s, i) => (s.bossId && (s.bossDefeated || s.bossTimedOut) ? [[i, +(s.bossFightTicks / 60).toFixed(2), s.bossDefeated, s.bossTimedOut]] : []));
      process.stdout.write(`${JSON.stringify({ campaign, preset, weapon, seed, ...(threatRank > 0 && { threatRank }), outcome: r.outcome, deathSector: r.deathSectorId, deathInBoss: r.deathInBoss, bosses, ...(continuous && { firePolicy }) })}\n`);
    }
  } finally {
    await server.close();
  }
  process.exit(0);
}

function readOptions(args) {
  const string = { type: 'string' };
  const values = parseOptions(args, {
    campaign: string, preset: string, planes: string, seeds: string,
    jobs: string, out: string, fire: string, threat: string,
  });
  function list(key, fallback, parse) {
    const items = (values[key] ?? fallback).split(',').map(parse);
    if (new Set(items).size !== items.length) throw new UsageError(`Duplicate value in --${key}.`);
    return items;
  }
  const fire = choice('--fire', values.fire ?? 'ordinary', ['ordinary', 'continuous', 'both']);
  return {
    policies: fire === 'both' ? ['ordinary', 'continuous'] : [fire],
    campaigns: list('campaign', 'core,classic', v => choice('--campaign', v, ['core', 'classic'])),
    threats: list('threat', '0', v => integer('--threat', v, 0, 5)),
    preset: choice('--preset', values.preset ?? 'average', ['novice', 'average', 'skilled']),
    planes: list('planes', Object.keys(PLANES).join(','), v => choice('--planes', v, Object.keys(PLANES))),
    nSeeds: integer('--seeds', values.seeds ?? 48, 1, Math.floor(0xffffffff / 101)),
    jobs: integer('--jobs', values.jobs ?? Math.max(1, cpus().length - 1), 1, Number.MAX_SAFE_INTEGER),
    out: values.out ?? `${ROOT}agents/balance-sweep`,
  };
}

let options;
try {
  options = readOptions(argv);
} catch (err) {
  if (!(err instanceof UsageError)) throw err;
  console.error(err.message);
  process.exit(2);
}
const { policies, campaigns, threats, preset, planes, nSeeds, jobs, out } = options;
mkdirSync(out, { recursive: true });

const cells = threats.flatMap((threat) => policies.flatMap((policy) => campaigns.flatMap((campaign) =>
  planes.map((weapon) => ({ campaign, weapon, policy, threat })))));
const rows = new Map();
async function runCell({ campaign, weapon, policy, threat }) {
  const child = spawn(process.execPath, [fileURLToPath(import.meta.url), '--worker', campaign, preset, weapon, String(nSeeds), policy, String(threat)], { stdio: ['ignore', 'pipe', 'inherit'] });
  let text = '';
  child.stdout.on('data', (d) => (text += d));
  const code = await new Promise((res) => child.on('close', res));
  if (code !== 0) throw new Error(`${campaign} ${weapon} T${threat} worker exited ${code}`);
  const suffix = `${policy === 'ordinary' ? '' : '-continuous'}${threat === 0 ? '' : `-t${threat}`}`;
  writeFileSync(`${out}/${campaign}-${preset}-${weapon}${suffix}.jsonl`, text);
  rows.set(`${threat}/${policy}/${campaign}/${weapon}`, text.trim().split('\n').map((l) => JSON.parse(l)));
  process.stderr.write(`done ${campaign} ${weapon}${suffix}\n`);
}
const queue = [...cells];
await Promise.all(Array.from({ length: Math.min(jobs, cells.length) }, async () => {
  while (queue.length) await runCell(queue.shift());
}));

const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN);
for (const threat of threats) for (const policy of policies) for (const campaign of campaigns) {
  console.log(`\n${campaign} · ${preset} · T${threat} · ${nSeeds} seeds${policy === 'ordinary' ? '' : ' · continuous FIRE'}`);
  console.log('plane | clears | mean boss s | deaths (stage / boss)');
  for (const w of planes) {
    const rs = rows.get(`${threat}/${policy}/${campaign}/${w}`);
    const clears = rs.filter((r) => r.outcome === 'Victory').length;
    const boss = mean(rs.flatMap((r) => r.bosses.filter((f) => f[2]).map((f) => f[1])));
    const deaths = {};
    for (const r of rs) if (r.outcome !== 'Victory') {
      const k = `${r.deathSector ?? '?'}${r.deathInBoss ? ' boss' : ''}`;
      deaths[k] = (deaths[k] ?? 0) + 1;
    }
    const d = Object.entries(deaths).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ×${n}`).join(', ');
    console.log(`${PLANES[w]} | ${clears}/${rs.length} | ${boss.toFixed(1)} | ${d || '—'}`);
  }
}
