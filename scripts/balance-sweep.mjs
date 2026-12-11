/**
 * pnpm balance:sweep -- [--campaign core,classic] [--preset average] [--planes ID,...] [--seeds 48] [--jobs 15] [--out DIR]
 * Live plane-parity sweep (balance-v5 §5): continuous Threat 0 solo campaigns with the human bot, seeds 101·1..101·N.
 * Writes one JSONL per campaign × plane to --out (default agents/balance-sweep/) and prints the parity table:
 * clears, mean boss fight (defeated bosses) and where the failed runs died.
 */
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { cpus } from 'node:os';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const PLANES = { wpn_flame: 'Torch', wpn_flamer: 'Fire Shark', wpn_beam: 'Lancer', wpn_spread: 'Shrike', wpn_seeker: 'Wasp' };
const argv = process.argv.slice(2);

if (argv[0] === '--worker') {
  const [, campaign, preset, weapon, seedsArg] = argv;
  const { createServer } = await import('vite');
  const server = await createServer({ root: ROOT, server: { middlewareMode: true, hmr: false, ws: false, watch: null }, appType: 'custom', logLevel: 'error' });
  try {
    const { runGateCampaign } = await server.ssrLoadModule('/tests/sim/bots/humanGates.ts');
    for (const seed of seedsArg.split(',').map(Number)) {
      const [r] = runGateCampaign(campaign, preset, weapon, [seed]);
      // [stage index, engaged fight s, defeated, timed out] for every boss fight that ended.
      const bosses = r.stages.flatMap((s, i) => (s.bossId && (s.bossDefeated || s.bossTimedOut) ? [[i, +(s.bossFightTicks / 60).toFixed(2), s.bossDefeated, s.bossTimedOut]] : []));
      process.stdout.write(`${JSON.stringify({ campaign, preset, weapon, seed, outcome: r.outcome, deathSector: r.deathSectorId, deathInBoss: r.deathInBoss, bosses })}\n`);
    }
  } finally {
    await server.close();
  }
  process.exit(0);
}

const { values } = parseArgs({
  args: argv[0] === '--' ? argv.slice(1) : argv,
  options: { campaign: { type: 'string' }, preset: { type: 'string' }, planes: { type: 'string' }, seeds: { type: 'string' }, jobs: { type: 'string' }, out: { type: 'string' } },
});
const campaigns = (values.campaign ?? 'core,classic').split(',');
const preset = values.preset ?? 'average';
const planes = (values.planes ?? Object.keys(PLANES).join(',')).split(',');
const nSeeds = Number(values.seeds ?? 48);
const jobs = Number(values.jobs ?? Math.max(1, cpus().length - 1));
const out = values.out ?? `${ROOT}agents/balance-sweep`;
for (const p of planes) if (!(p in PLANES)) throw new Error(`Unknown plane ${p}. Valid: ${Object.keys(PLANES).join(', ')}`);
mkdirSync(out, { recursive: true });
const seeds = Array.from({ length: nSeeds }, (_, i) => 101 * (i + 1)).join(',');

const cells = campaigns.flatMap((c) => planes.map((w) => ({ campaign: c, weapon: w })));
const rows = new Map();
async function runCell({ campaign, weapon }) {
  const child = spawn(process.execPath, [fileURLToPath(import.meta.url), '--worker', campaign, preset, weapon, seeds], { stdio: ['ignore', 'pipe', 'inherit'] });
  let text = '';
  child.stdout.on('data', (d) => (text += d));
  const code = await new Promise((res) => child.on('close', res));
  if (code !== 0) throw new Error(`${campaign} ${weapon} worker exited ${code}`);
  writeFileSync(`${out}/${campaign}-${preset}-${weapon}.jsonl`, text);
  rows.set(`${campaign}/${weapon}`, text.trim().split('\n').map((l) => JSON.parse(l)));
  process.stderr.write(`done ${campaign} ${weapon}\n`);
}
const queue = [...cells];
await Promise.all(Array.from({ length: Math.min(jobs, cells.length) }, async () => {
  while (queue.length) await runCell(queue.shift());
}));

const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN);
for (const campaign of campaigns) {
  console.log(`\n${campaign} · ${preset} · ${nSeeds} seeds`);
  console.log('plane | clears | mean boss s | deaths (stage / boss)');
  for (const w of planes) {
    const rs = rows.get(`${campaign}/${w}`);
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
