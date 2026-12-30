#!/usr/bin/env node
// Wave 8 (q3) Core Sector 1 PixelLab rock outcrop generator.
// Regenerates warm-lit angular sculpted highland limestone/granite rock outcrops
// (Wang transition set + 64x64 rock plateau patch) onto the calmer core_s1 palette (25 gens).
// Cached under gitignored agents/graphics-review/phase1/p1c/raw/core_s1_q3.
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DEFAULT_RAW_DIR, REPO_ROOT, generateCached, getBalance } from '../pixellab.mjs';
import { isMain } from '../../gfx/cli.mjs';

export const CS1_Q3_RAW = join(DEFAULT_RAW_DIR, 'core_s1_q3');
const Q3_S1_BUDGET = 120;
const MIN_SUBSCRIPTION_LEFT = 500;

const P = JSON.parse(readFileSync(join(REPO_ROOT, 'assets/palettes/core_s1.json'), 'utf8'));
const K = P.shared.black;
const MEADOW = P.foliage.slice(6, 11); // calmer emerald meadow
const ROCK = P.earth.slice(6, 13);     // warm sunlit limestone/granite rock + deep slate shadows
const uniq = (a) => [...new Set(a)];
const TD = 'top-down 16-bit arcade pixel art';

export const JOBS = [
  {
    cacheKey: 'q3_cs1_ts_meadow_rock',
    endpoint: '/create-tileset',
    mode: 'tileset',
    cost: 15,
    body: {
      lower_description: `${TD} calm rich green highland meadow pasture, broad smooth sunlit green grass with subtle blade clusters, no holes`,
      upper_description: `${TD} angular faceted highland limestone rock ridge seen straight from above, bold flat warm buff-grey sunlit stone plateau tops lit from upper-left, sharp stepped chiseled cliff faces and dark slate shadow crevices, solid geometric crags not clouds`,
      transition_description: 'crisp angular rocky cliff edge with warm sunlit upper-left rock bevel and a hard dark lower-right cast shadow onto the green meadow',
      tile_size: { width: 16, height: 16 },
      mode: 'pro',
      view: 'high top-down',
      transition_size: 0.25,
      roundness: 0.78,
      boundary_amplitude: 0.22,
      boundary_seed: 41,
      target_palette: { colors: uniq([K, ...MEADOW, ...ROCK]) },
      seed: 8102,
    },
  },
  {
    cacheKey: 'q3_cs1_patch_rock_64',
    endpoint: '/generate-image-v2',
    mode: 'async-image',
    cost: 10,
    body: {
      description: `continuous seamless ${TD} rugged angular highland granite and limestone rocky cliff plateau seen straight from above, large flat warm sunlit pale stone shelf tops facing upper-left, sharp stepped rocky escarpment ledges, crisp dark slate shadow faces on lower-right sides, chunky architectural rock facets, NOT fluffy clouds or smoke, no grass, no borders`,
      image_size: { width: 64, height: 64 },
      no_background: false,
      target_palette: { colors: uniq([K, ...ROCK]), max_colors: 8 },
      seed: 8106,
    },
  },
];

function spentSoFar() {
  const p = join(CS1_Q3_RAW, 'usage-ledger.jsonl');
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
  mkdirSync(CS1_Q3_RAW, { recursive: true });
  const only = process.argv.slice(2);
  for (const job of JOBS) {
    if (only.length && !only.includes(job.cacheKey)) continue;
    if (existsSync(join(CS1_Q3_RAW, job.cacheKey, 'meta.json'))) {
      console.log(`cached ${job.cacheKey}`);
      continue;
    }
    const spent = spentSoFar();
    if (spent + job.cost > Q3_S1_BUDGET) throw new Error(`budget exceeded: ${spent} + ${job.cost} > ${Q3_S1_BUDGET}`);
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
      rawDir: CS1_Q3_RAW,
    });
    for (const u of meta.usage ?? []) {
      if (u.type !== 'generations') throw new Error(`unexpected billing type ${u.type}: stopping`);
    }
    console.log(`generated ${job.cacheKey}: ${meta.files?.length ?? meta.tiles?.length ?? 0} outputs; q3_cs1 spent ${spentSoFar()}`);
  }
  const endBal = await getBalance();
  console.log(`q3_cs1 total spent: ${spentSoFar()} | remaining subscription: ${endBal.subscription?.generations}`);
}
