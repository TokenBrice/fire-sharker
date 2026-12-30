#!/usr/bin/env node
// Classic Stage 7 (q5 polish) PixelLab generation runner.
// Cached under gitignored raw dir agents/graphics-review/phase1/p1c/raw/q5 (never regenerated once cached).
// Budget guard: shares the 300-generation q5 ledger; never touches USD credit.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { REPO_ROOT, generateCached, getBalance } from '../pixellab.mjs';
import { Q5_BUDGET, Q5_RAW, spentQ5 } from './classic_s4_q5_pixellab.mjs';
import { isMain } from '../../gfx/cli.mjs';

const MIN_SUBSCRIPTION_LEFT = 40;

const PAL = JSON.parse(readFileSync(join(REPO_ROOT, 'assets/palettes/classic_s7.json'), 'utf8'));
const K = PAL.shared.black;
const ST = PAL.structures.steel;
const SN = PAL.structures.stone;
const CR = PAL.structures.cream;
const TC = PAL.structures.terracotta;
const VG = PAL.structures.verdigris;
const TF = PAL.structures.turf;
const GL = PAL.structures.glass;
const BR = PAL.structures.bronze;

const TOP = 'pure orthographic top-down 90-degree overhead view, 16-bit arcade pixel art,';
const TAIL = 'single key light from the top-left, crisp bright lit north-west bevels and dark south-east shadow sides, bold clean pixel clusters, no dither, no text, no ground shadow, transparent background';

const lmJob = (key, subject, w, h, colors, seed) => ({
  cacheKey: `q5_s7_lm_${key}`,
  endpoint: '/generate-image-v2',
  mode: 'async-image',
  cost: 10,
  body: {
    description: `${TOP} ${subject}, ${TAIL}`,
    image_size: { width: w, height: h },
    no_background: true,
    target_palette: { colors: [...new Set(colors)], max_colors: 16 },
    seed,
  },
});

const JOBS = [
  lmJob(
    'civic_library',
    'a grand square neoclassical metropolitan civic library and art museum building seen directly from above, broad pale cream limestone rectangular perimeter wings with terracotta hipped roof trim framing an open square inner emerald garden courtyard with a small pale stone fountain in the middle, unmistakably architectural courtyard building with rectangular footprint',
    60, 56,
    [K, ...CR, ...TC, ...TF.slice(1, 4), SN[1], SN[3], VG[2]],
    5701,
  ),
  lmJob(
    'cargo_barge',
    'an unarmed civilian canal cargo barge freighter seen directly from above, blunt boxy rectangular rusted terracotta-red and dark slate-steel merchant hull oriented vertically north-south, wide open rectangular cargo holds loaded with stacked pale cream canvas tarps and brown timber crates, small cream civilian wheelhouse cabin at the bottom stern, clearly non-military commercial barge',
    36, 72,
    [K, ...TC, ...CR, SN[0], SN[2], SN[4], ST[0], ST[2], BR[1], BR[2]],
    5702,
  ),
  lmJob(
    'waterfront_shed',
    'a civilian harbour transit warehouse and twin circular grain silos seen directly from above, rectangular sawtooth terracotta-and-slate industrial warehouse roof with blue-grey glass skylights on the left joined to two round pale cream concrete grain silo cylinders on the right',
    56, 56,
    [K, ...CR, ...TC, SN[0], SN[2], SN[4], ST[1], ST[3], GL[1], GL[3]],
    5703,
  ),
  lmJob(
    'art_deco_tower',
    'a monumental stepped rectangular Art Deco metropolitan skyscraper tower seen directly from above, broad square pale cream stone and silver-concrete lower setback terraces rising symmetrically to a tall bright sunlit steel-blue and cream stepped ziggurat penthouse roof with a small bronze spire pinnacle',
    54, 54,
    [K, ...CR, ...SN.slice(1, 5), ST[1], ST[3], ST[4], BR[2], BR[3]],
    5704,
  ),
  {
    cacheKey: 'q5_s7_ts_park_canopy',
    endpoint: '/create-tileset',
    mode: 'tileset',
    cost: 15,
    body: {
      lower_description: 'top-down 16-bit arcade pixel art dark manicured metropolitan park lawn turf, calm deep emerald green grass with very subtle trimmed bands, flat dark green ground, no flowers, no rocks',
      upper_description: 'top-down 16-bit arcade pixel art dense lush dark-forest city park tree canopy, overlapping rounded dark emerald and deep pine-green leafy tree crowns with bold sunlit emerald top-left crown rims and deep near-black interior shadows',
      transition_description: 'rounded leafy dark-green park tree crowns overhanging the park lawn with a crisp dark cast shadow to the lower right onto the grass',
      tile_size: { width: 16, height: 16 },
      mode: 'pro',
      view: 'high top-down',
      transition_size: 0.25,
      roundness: 2,
      boundary_amplitude: 0.22,
      boundary_seed: 571,
      target_palette: { colors: [K, ...TF] },
      seed: 5705,
    },
  },
];

if (isMain(import.meta.url, { positionals: true })) {
  const only = process.argv.slice(2);
  const todo = JOBS.filter((j) => !only.length || only.includes(j.cacheKey));
  const bal = await getBalance();
  let left = bal.subscription?.generations ?? 0;
  let reserved = spentQ5();
  console.log(`q5 spent ${reserved}/${Q5_BUDGET}; subscription left ${Math.floor(left)}`);
  const runs = [];
  for (const job of todo) {
    if (existsSync(join(Q5_RAW, job.cacheKey, 'meta.json'))) {
      console.log(`cached ${job.cacheKey}`);
      continue;
    }
    if (reserved + job.cost > Q5_BUDGET) {
      console.log(`STOP ${job.cacheKey}: would exceed q5 budget (${reserved}+${job.cost} > ${Q5_BUDGET})`);
      break;
    }
    if (left - job.cost < MIN_SUBSCRIPTION_LEFT) {
      console.log(`STOP ${job.cacheKey}: subscription too low (${left})`);
      break;
    }
    reserved += job.cost;
    left -= job.cost;
    runs.push((async () => {
      const meta = await generateCached({ cacheKey: job.cacheKey, endpoint: job.endpoint, body: job.body, mode: job.mode, rawDir: Q5_RAW });
      for (const u of meta.usage ?? []) if (u.type !== 'generations') throw new Error(`unexpected billing type ${u.type}: stopping`);
      console.log(`generated ${job.cacheKey}: ${meta.files.length} files, usage=${JSON.stringify(meta.usage)}`);
    })().catch((e) => console.error(`FAILED ${job.cacheKey}: ${e.message}`)));
  }
  await Promise.all(runs);
  console.log(`q5 total generations spent: ${spentQ5()}/${Q5_BUDGET}`);
}
