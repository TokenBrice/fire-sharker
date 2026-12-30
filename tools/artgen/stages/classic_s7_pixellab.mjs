#!/usr/bin/env node
// Classic Stage 7 (task t7) PixelLab asset generator:
//   - 7 hero-building landmarks via POST /generate-image-v2 (Pro, 10 gens each = 70 gens)
//   - 1 organic urban park grass <-> ornamental tree-canopy Wang tileset via POST /create-tileset (15 gens)
// Cached under gitignored raw dir (`agents/graphics-review/wave6/t7/raw/` or DEFAULT_RAW_DIR).
// Hard budget: T7_BUDGET = 150 subscription generations; aborts before any call that could exceed budget,
// drop subscription below MIN_LEFT, or touch USD pay-as-you-go credits. Never prints/logs .env contents.
//   node tools/artgen/stages/classic_s7_pixellab.mjs [cacheKey ...]
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEFAULT_RAW_DIR, generateCached, getBalance } from '../pixellab.mjs';
import { isMain } from '../../gfx/cli.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const PAL = JSON.parse(readFileSync(join(ROOT, 'assets/palettes/classic_s7.json'), 'utf8'));
const K = PAL.shared.black;
const ST = PAL.structures.steel;
const SN = PAL.structures.stone;
const CR = PAL.structures.cream;
const TC = PAL.structures.terracotta;
const VG = PAL.structures.verdigris;
const TF = PAL.structures.turf;
const GL = PAL.structures.glass;
const BR = PAL.structures.bronze;

const T7_BUDGET = 150;
const MIN_LEFT = 20;

const TOP = 'pure orthographic top-down 90-degree overhead view, 16-bit arcade pixel art,';
const TAIL = 'single key light from the top-left, crisp bright lit north-west bevels and dark south-east shadow sides, bold clean pixel clusters, no dither, no text, no ground shadow, transparent background';

const lmJob = (key, subject, w, h, colors, seed) => ({
  cacheKey: `t7_lm_${key}`,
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
  // 1. Organic urban park grass <-> manicured tree-canopy Wang corner tileset (15 gens)
  {
    cacheKey: 't7_ts_park_trees',
    endpoint: '/create-tileset',
    mode: 'tileset',
    cost: 15,
    body: {
      lower_description: 'top-down 16-bit arcade pixel art manicured urban park lawn grass, calm sunlit emerald green turf with subtle trimmed grass texture, flat clean surface, no flowers, no rocks',
      upper_description: 'top-down 16-bit arcade pixel art dense cluster of rounded ornamental city park tree crowns, lush dark emerald green leaf clusters with sunlit top-left crown rims and deep shaded foliage pockets',
      transition_description: 'rounded leafy park tree canopy overhanging the manicured grass lawn with a crisp dark shadow cast to the lower right onto the grass',
      tile_size: { width: 16, height: 16 },
      mode: 'pro',
      view: 'high top-down',
      transition_size: 0.25,
      roundness: 2,
      boundary_amplitude: 0.2,
      boundary_seed: 701,
      target_palette: { colors: [K, ...TF] },
      seed: 7701,
    },
  },
  // 2. Seven hero-building landmarks (~8 px margin included in canvas size, 10 gens each)
  lmJob(
    'domed_hall',
    'a grand neoclassical civic domed hall building seen directly from above, symmetrical pale cream limestone colonnade plinth with twin steel-blue rectangular wing roofs and a large ribbed oxidized verdigris green copper central dome topped with a small bronze lantern cupola',
    56, 52,
    [K, ...CR, ST[0], ST[2], ST[4], ...VG, BR[2], BR[3]],
    7711,
  ),
  lmJob(
    'stadium',
    'a large oval metropolitan sports stadium seen directly from above, curved pale stone and steel-blue tiered roof canopy and stepped spectator bowl surrounding a bright emerald green turf playing field with crisp white rectangular pitch markings and four small corner floodlight towers',
    64, 56,
    [K, ...SN, ST[0], ST[2], ST[4], ...TF.slice(1, 5), CR[1]],
    7712,
  ),
  lmJob(
    'clock_tower',
    'a tall ornate square civic clock tower campanile seen directly from above with slight south face visibility, stepped warm cream limestone base plinth, slender masonry shaft, steep pyramidal verdigris green copper spire roof with a small bronze pinnacle',
    44, 46,
    [K, ...CR, ST[0], ST[2], VG[1], VG[2], VG[3], BR[2], BR[3]],
    7713,
  ),
  lmJob(
    'rail_terminus',
    'a monumental metropolitan railway terminus station seen directly from above, terracotta red-brick and cream stone headhouse building across the top edge joined to three parallel arched blue-glass and steel-ribbed vaulted train shed roofs with parallel dark steel railway tracks exiting the bottom edge',
    62, 54,
    [K, SN[0], SN[1], SN[3], ...TC, ST[0], ST[2], ST[4], ...GL],
    7714,
  ),
  lmJob(
    'power_station',
    'an industrial metropolitan brick and steel turbine power station seen directly from above, rectangular terracotta red-brick main hall with three blue-glass skylight roof monitors on the left, steel-blue switchyard annex on the right topped by a vertical row of three tall round brick industrial smokestacks',
    58, 54,
    [K, SN[0], SN[1], SN[3], ...TC, ST[0], ST[1], ST[2], ST[4], GL[0], GL[2]],
    7715,
  ),
  lmJob(
    'cathedral_spire',
    'a grand cruciform gothic civic cathedral seen directly from above, cross-shaped pitched steel-blue slate roofs over cream limestone walls and buttresses, twin square stone bell towers at the bottom entrance, and a tall pointed verdigris green copper spire rising from the central roof crossing',
    54, 60,
    [K, ...CR, ST[1], ST[2], ST[3], ST[4], VG[1], VG[3], VG[4], BR[3]],
    7716,
  ),
  lmJob(
    'harbour_crane',
    'a heavy industrial canal port gantry crane seen directly from above, steel-blue rail portal base on the left side carrying a terracotta machinery cab and glazed blue operator cabin with a long horizontal steel lattice jib boom extending straight to the right side',
    62, 42,
    [K, SN[0], SN[2], SN[4], ...ST, ...TC, GL[0], GL[2], GL[3]],
    7717,
  ),
];

function spentSoFar() {
  const p = join(DEFAULT_RAW_DIR, 'usage-ledger.jsonl');
  if (!existsSync(p)) return 0;
  let n = 0;
  for (const line of readFileSync(p, 'utf8').split('\n')) {
    if (!line.trim()) continue;
    const e = JSON.parse(line);
    if (!String(e.cacheKey).startsWith('t7_')) continue;
    if (e.usage?.type !== 'generations') throw new Error(`non-generation usage recorded for ${e.cacheKey}: stopping`);
    n += e.usage.generations ?? 0;
  }
  return n;
}

if (isMain(import.meta.url, { positionals: true })) {
  const only = process.argv.slice(2);
  const todo = JOBS.filter((j) => (!only.length || only.includes(j.cacheKey)));

  let reserved = spentSoFar();
  const bal = await getBalance();
  let left = bal.subscription?.generations ?? 0;
  console.log(`t7 spent ${reserved}/${T7_BUDGET}; subscription left ${Math.floor(left)}`);

  const runs = [];
  for (const job of todo) {
    if (existsSync(join(DEFAULT_RAW_DIR, job.cacheKey, 'meta.json'))) {
      console.log(`cached ${job.cacheKey}`);
      continue;
    }
    if (reserved + job.cost > T7_BUDGET) {
      console.log(`SKIP ${job.cacheKey}: would exceed t7 budget (${reserved}+${job.cost} > ${T7_BUDGET})`);
      continue;
    }
    if (left - job.cost < MIN_LEFT) {
      console.log(`STOP ${job.cacheKey}: subscription would drop below ${MIN_LEFT}`);
      break;
    }
    reserved += job.cost;
    left -= job.cost;
    runs.push(
      (async () => {
        const meta = await generateCached({
          cacheKey: job.cacheKey,
          endpoint: job.endpoint,
          body: job.body,
          mode: job.mode,
        });
        for (const u of meta.usage ?? []) {
          if (u.type !== 'generations') throw new Error(`unexpected billing type ${u.type}: stopping`);
        }
        console.log(`generated ${job.cacheKey}: ${meta.files.length} files, usage ${JSON.stringify(meta.usage)}`);
      })().catch((e) => console.log(`FAILED ${job.cacheKey}: ${e.message}`)),
    );
  }
  await Promise.all(runs);
  const balAfter = await getBalance();
  console.log(`t7 total generations spent: ${spentSoFar()}; subscription remaining: ${Math.floor(balAfter.subscription?.generations ?? 0)}`);
}
