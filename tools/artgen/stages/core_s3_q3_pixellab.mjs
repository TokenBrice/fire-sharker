#!/usr/bin/env node
// Wave 8 (q3) Core Sector 3 PixelLab lava/slag flow texture generator.
// Generates 3 distinct 64x64 viscous molten slag & large dark basalt crust textures
// with varied flow directions and bright magma cores (30 subscription generations total).
// Cached under gitignored agents/graphics-review/phase1/p1c/raw/core_s3_q3.
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DEFAULT_RAW_DIR, REPO_ROOT, generateCached, getBalance } from '../pixellab.mjs';
import { isMain } from '../../gfx/cli.mjs';

export const CS3_Q3_RAW = join(DEFAULT_RAW_DIR, 'core_s3_q3');
const Q3_S3_BUDGET = 120;
const MIN_SUBSCRIPTION_LEFT = 500;

const pal = JSON.parse(readFileSync(join(REPO_ROOT, 'assets/palettes/core_s3.json'), 'utf8'));
const SLAG_PAL = pal.sea.slice(1, 7); // D0..D5: dark cooled basalt crust -> deep crimson -> bright orange/amber core

const texJob = (key, description, seed) => ({
  cacheKey: `q3_cs3_${key}`,
  endpoint: '/generate-image-v2',
  mode: 'async-image',
  cost: 10,
  body: {
    description,
    image_size: { width: 64, height: 64 },
    no_background: false,
    target_palette: { colors: SLAG_PAL },
    seed,
  },
});

export const JOBS = [
  texJob(
    'slag_flow_vert',
    'seamless tileable 16-bit arcade pixel art texture seen straight from above: molten volcanic slag river flowing southward, two large chunky dark charcoal-black cooled basalt crust islands floating amid deep crimson-red magma with a wide bright glowing orange-amber central flow core, bold flat pixel clusters, no thin spiderweb cracks, no borders, no objects',
    8301,
  ),
  texJob(
    'slag_flow_diag_sw',
    'seamless tileable 16-bit arcade pixel art texture seen straight from above: sluggish molten foundry lava flowing diagonally down-left, big irregular dark obsidian crust slabs separated by broad glowing red-orange magma channels with bright yellow-orange hot core streaks, chunky 16-bit arcade pixel art masses, no thin repetitive web, no borders',
    8302,
  ),
  texJob(
    'slag_flow_diag_se',
    'seamless tileable 16-bit arcade pixel art texture seen straight from above: glowing molten smelter slag current winding diagonally down-right around large dark cooled basalt rock rafts, rich deep dark-red pools rising into bright incandescent orange-gold magma rivers, bold crisp pixel clusters, no fine noise, no borders',
    8303,
  ),
];

function spentSoFar() {
  const p = join(CS3_Q3_RAW, 'usage-ledger.jsonl');
  if (!existsSync(p)) return 0;
  let n = 0;
  for (const line of readFileSync(p, 'utf8').split('\n')) {
    if (!line.trim()) continue;
    const e = JSON.parse(line);
    if (e.usage?.type !== 'generations') throw new Error(`non-generation usage recorded for ${e.cacheKey}`);
    n += e.usage.generations ?? 0;
  }
  return n;
}

if (isMain(import.meta.url, { positionals: true })) {
  mkdirSync(CS3_Q3_RAW, { recursive: true });
  const only = process.argv.slice(2);
  for (const job of JOBS) {
    if (only.length && !only.includes(job.cacheKey)) continue;
    if (existsSync(join(CS3_Q3_RAW, job.cacheKey, 'meta.json'))) {
      console.log(`cached ${job.cacheKey}`);
      continue;
    }
    const spent = spentSoFar();
    if (spent + job.cost > Q3_S3_BUDGET) throw new Error(`budget exceeded: ${spent} + ${job.cost} > ${Q3_S3_BUDGET}`);
    const bal = await getBalance();
    const left = bal.subscription?.generations ?? 0;
    if (left < job.cost + MIN_SUBSCRIPTION_LEFT) {
      throw new Error(`subscription balance ${left} too low: stopping before USD credit is touched`);
    }
    console.log(`balance ${left}; generating ${job.cacheKey} (${job.cost} gens)...`);
    const meta = await generateCached({
      cacheKey: job.cacheKey,
      endpoint: job.endpoint,
      body: job.body,
      mode: job.mode,
      rawDir: CS3_Q3_RAW,
    });
    for (const u of meta.usage ?? []) {
      if (u.type !== 'generations') throw new Error(`unexpected billing type ${u.type}: stopping`);
    }
    console.log(`generated ${job.cacheKey}: ${meta.files?.length ?? 0} files; q3_cs3 spent ${spentSoFar()}`);
  }
  const endBal = await getBalance();
  console.log(`q3_cs3 total spent: ${spentSoFar()} | remaining subscription: ${endBal.subscription?.generations}`);
}
