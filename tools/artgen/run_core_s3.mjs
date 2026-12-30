#!/usr/bin/env node
// Core Sector 3 ("Foundry Rail Corridor") PixelLab organic textures & hero static landmark candidates (task t3).
// Run: `node tools/artgen/run_core_s3.mjs [cacheKey ...]`
// Cached under gitignored DEFAULT_RAW_DIR (`agents/graphics-review/phase1/p1c/raw/`).
// Hard budget guard: T3_BUDGET = 100 subscription generations (<= 120 allowance); checks balance before every call
// and aborts immediately if subscription balance is low or non-generation billing is ever returned.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DEFAULT_RAW_DIR, REPO_ROOT, generateCached, getBalance } from './pixellab.mjs';
import { isMain } from '../gfx/cli.mjs';

const T3_BUDGET = 100;
const MIN_SUBSCRIPTION_LEFT = 500;
const pal = JSON.parse(readFileSync(join(REPO_ROOT, 'assets/palettes/core_s3.json'), 'utf8'));
const K = pal.shared.black;

// Sub-palettes passed to PixelLab `target_palette`
const SLAG_PAL = pal.sea.slice(1, 7); // D0..D5 (dark basalt crust -> deep crimson -> blazing orange/amber veins)
const BASALT_PAL = [K, ...pal.metal.slice(0, 4)]; // near-black volcanic basalt crevices + cool slate ledges
const LANDMARK_PAL = [
  K,
  pal.metal[1], pal.metal[3], pal.metal[4], pal.metal[5], pal.metal[6], pal.metal[7],
  pal.trim[0], pal.trim[1], pal.trim[2], pal.trim[3], pal.trim[4],
  pal.trim[8], pal.trim[9], pal.trim[10], pal.trim[11],
];

const texJob = (key, description, colors, seed, size = 64) => ({
  cacheKey: `t3_${key}`,
  endpoint: '/generate-image-v2',
  mode: 'async-image',
  cost: 10,
  body: {
    description,
    image_size: { width: size, height: size },
    no_background: false,
    target_palette: { colors },
    seed,
  },
});

const lmJob = (key, description, width, height, seed) => ({
  cacheKey: `t3_${key}`,
  endpoint: '/generate-image-v2',
  mode: 'async-image',
  cost: 10,
  body: {
    description,
    image_size: { width, height },
    no_background: true,
    target_palette: { colors: LANDMARK_PAL },
    seed,
  },
});

const JOBS = [
  texJob(
    'slag_crust_v1',
    'seamless tileable 16-bit arcade pixel art texture seen straight from above: slow viscous molten volcanic slag flowing vertically, jagged dark cooled charcoal basalt crust islands floating over deep crimson-red molten magma, thin bright orange and amber glowing fissure veins weaving between the dark crust plates, bold crisp flat colour clusters, no borders, no objects, even coverage edge to edge',
    SLAG_PAL,
    6301,
    64,
  ),
  texJob(
    'basalt_pit_v1',
    'seamless tileable 16-bit arcade pixel art texture seen straight from above: dark volcanic basalt chasm rock floor, chunky fractured dark charcoal stone slabs with deep near-black jagged crevices and subtle cool slate-grey top-left bevel edges, strong flat colour masses, no noise, no borders, no objects',
    BASALT_PAL,
    6302,
    64,
  ),
  lmJob(
    'lm_chimney_v1',
    'single isolated industrial foundry smokestack chimney tower seen from top-down slightly oblique view, 16-bit arcade pixel art, riveted cool grey steel octagonal base plinth, tall tapered dark brick and iron cylindrical shaft with burnished copper reinforcement bands and dark recessed soot opening at top, crisp top-left lighting, no ground shadow, no weapons, centered with margin',
    36,
    42,
    6303,
  ),
  lmJob(
    'lm_smelter_v1',
    'single isolated heavy industrial cylindrical blast-furnace smelter crucible vat seen from top-down view, 16-bit arcade pixel art, riveted cool steel outer cylinder with burnished copper cooling coils, side pour spout, circular open top mouth filled with glowing deep orange molten slag and small dark crust flecks, crisp top-left lighting, no ground shadow, no weapons, centered with margin',
    38,
    38,
    6304,
  ),
  lmJob(
    'lm_crane_v1',
    'single isolated industrial foundry yard gantry jib crane seen from top-down view, 16-bit arcade pixel art, heavy riveted cool slate-steel portal base, weathered copper-bronze machinery cab, angled steel lattice jib boom reaching upper-right with hoist pulley, crisp top-left lighting, no ground shadow, no weapons, centered with margin',
    44,
    44,
    6305,
  ),
];

function spentSoFar() {
  const p = join(DEFAULT_RAW_DIR, 'usage-ledger.jsonl');
  if (!existsSync(p)) return 0;
  let n = 0;
  for (const line of readFileSync(p, 'utf8').split('\n')) {
    if (!line.trim()) continue;
    const e = JSON.parse(line);
    if (!String(e.cacheKey).startsWith('t3_')) continue;
    if (e.usage?.type !== 'generations') throw new Error(`non-generation usage recorded for ${e.cacheKey}: stopping`);
    n += e.usage.generations ?? 0;
  }
  return n;
}

if (isMain(import.meta.url, { positionals: true })) {
  const only = process.argv.slice(2);
  for (const job of JOBS) {
    if (only.length && !only.includes(job.cacheKey)) continue;
    if (existsSync(join(DEFAULT_RAW_DIR, job.cacheKey, 'meta.json'))) {
      console.log(`cached ${job.cacheKey}`);
      continue;
    }
    const spent = spentSoFar();
    if (spent + job.cost > T3_BUDGET) throw new Error(`budget: ${spent} spent, ${job.cacheKey} would exceed ${T3_BUDGET}`);
    const bal = await getBalance();
    if (!(bal.subscription?.generations >= job.cost + MIN_SUBSCRIPTION_LEFT)) {
      throw new Error(`subscription balance too low (${bal.subscription?.generations}): stopping before USD credit is touched`);
    }
    console.log(`calling PixelLab ${job.cacheKey} (balance=${bal.subscription.generations}, spent=${spent})...`);
    const meta = await generateCached({ cacheKey: job.cacheKey, endpoint: job.endpoint, body: job.body, mode: job.mode });
    for (const u of meta.usage ?? []) if (u.type !== 'generations') throw new Error(`unexpected billing type ${u.type}: stopping`);
    console.log(`generated ${job.cacheKey}: ${meta.files.length} files; t3 spent ${spentSoFar()}`);
  }
  const endBal = await getBalance();
  console.log(`t3 total generations spent: ${spentSoFar()} | remaining subscription: ${endBal.subscription?.generations}`);
}
