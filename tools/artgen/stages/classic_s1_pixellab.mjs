#!/usr/bin/env node
// Classic Stage 1 (task k1) PixelLab runs: Wang corner tilesets (create-tileset pro, linked by the coded sand
// reference tile) and organic decorative landmarks (generate-image-v2). Cached under the gitignored raw dir and never
// regenerated once cached.  node tools/artgen/stages/classic_s1_pixellab.mjs [cacheKey ...]
// Hard budget: K1_BUDGET generations counted from usage-ledger entries whose cacheKey starts with `k1_`; aborts before
// any call that could exceed it, when the subscription would drop to <= 3 generations, or on non-generation billing.
// Run `node tools/artgen/stages/classic_s1.mjs refs` first (writes the reference tiles).
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DEFAULT_RAW_DIR, generateCached, getBalance, pngFileToApiImage } from '../pixellab.mjs';
import { readFileSync as readJson } from 'node:fs';
import { REPO_ROOT } from '../pixellab.mjs';
import { DESERT, HARDSTAND, ROCK, SHARED_BLACK } from './classic_s1_palette.mjs';
import { isMain } from '../../gfx/cli.mjs';

const UNITS = JSON.parse(readJson(join(REPO_ROOT, 'assets/palettes/units.json'), 'utf8'));

const K1_BUDGET = 105;
const MIN_LEFT = 3;
const ref = (name) => pngFileToApiImage(join(DEFAULT_RAW_DIR, name));
const SAND = [DESERT.SD2, DESERT.SD, DESERT.S0, DESERT.S1, DESERT.S2];
const SAND_LOWER = 'top-down 16-bit arcade pixel art bright warm golden desert sand, one calm flat colour with a few sparse short wind ripple strokes, no stones';

const tileset = (key, cost, body) => ({
  cacheKey: `k1_ts_${key}`,
  endpoint: '/create-tileset',
  mode: 'tileset',
  cost,
  body: {
    lower_description: SAND_LOWER,
    tile_size: { width: 16, height: 16 },
    mode: 'pro',
    view: 'high top-down',
    lower_reference_image: ref('k1_ref_sand16.png'),
    ...body,
  },
});

const TOP = 'pure orthographic top-down 90-degree overhead view, 16-bit arcade pixel art,';
const TAIL = 'single key light from the top-left, bold flat colour masses with a bright lit top-left edge and dark lower-right side, clean crisp pixel clusters, no dither, no text, transparent background';
const image = (key, subject, w, h, colors, seed) => ({
  cacheKey: `k1_lm_${key}`,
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

// Reads the reference tiles, so only a real run builds the list.
const buildJobs = () => [
  tileset('sand_rock', 15, {
    upper_description: 'top-down 16-bit arcade pixel art raised flat-topped plateau of terracotta ochre sandstone rock, large flat angular slabs with straight fractured edges, flat sunlit top surface',
    transition_description: 'stepped vertical sandstone cliff wall dropping down to the sand, bright lit rim along the top edge, dark terracotta cliff face below, hard dark shadow cast onto the sand to the lower right',
    transition_size: 0.25,
    step_slope: 0,
    roundness: 2,
    boundary_amplitude: 0.12,
    boundary_seed: 11,
    target_palette: { colors: [SHARED_BLACK, ...SAND, ...Object.values(ROCK).slice(0, 5)] },
    seed: 7101,
  }),
  tileset('sand_clay', 15, {
    upper_description: 'top-down 16-bit arcade pixel art dry cracked earth pan, flat grey-brown baked clay plates separated by thin dark polygonal cracks, sun-dried mud flat',
    transition_description: 'sand thinly drifted over the cracked clay edge',
    transition_size: 0,
    roundness: 1,
    boundary_amplitude: 0.25,
    boundary_seed: 12,
    target_palette: { colors: [SHARED_BLACK, ...SAND, DESERT.C0, DESERT.C1, DESERT.C2] },
    seed: 7102,
  }),
  tileset('sand_scrub', 15, {
    upper_description: 'top-down 16-bit arcade pixel art desert scrubland, sandy ground densely covered with small round dark olive green thorn bushes and dry straw grass tufts, each bush with a small dark shadow to the lower right',
    transition_description: 'scattered single small olive bushes thinning out onto open sand',
    transition_size: 0,
    roundness: 1,
    boundary_amplitude: 0.25,
    boundary_seed: 13,
    target_palette: { colors: [SHARED_BLACK, ...SAND, ROCK.V0, ROCK.V1, ROCK.V2, ROCK.V3, ROCK.V4] },
    seed: 7103,
  }),
  tileset('sand_dirt', 15, {
    upper_description: 'top-down 16-bit arcade pixel art packed brown dirt track, compacted earth with faint darker tyre ruts, calm flat colour',
    transition_description: 'soft worn dirt shoulder fading into sand',
    transition_size: 0,
    roundness: 1,
    boundary_amplitude: 0.1,
    boundary_seed: 14,
    target_palette: { colors: [SHARED_BLACK, ...SAND, DESERT.D0, DESERT.D1, DESERT.D2] },
    seed: 7104,
  }),
  tileset('sand_tarmac', 15, {
    upper_description: 'top-down 16-bit arcade pixel art weathered dark grey asphalt airfield tarmac, flat surface with a few faint cracks',
    transition_description: 'wind-blown sand drifting over the straight edge of the asphalt in soft low tongues',
    transition_size: 0,
    roundness: 0,
    boundary_amplitude: 0,
    upper_reference_image: ref('k1_ref_tarmac16.png'),
    target_palette: { colors: [SHARED_BLACK, ...SAND, HARDSTAND.T0, HARDSTAND.T1, HARDSTAND.T2, HARDSTAND.T3] },
    seed: 7105,
  }),
  image('palms', 'a small cluster of three tall date palm trees growing close together, each crown a star of long spiky feather fronds radiating from the centre, crowns overlapping, olive green fronds with a few dry straw-coloured dead fronds, thin brown trunks barely visible',
    48, 48, [SHARED_BLACK, ROCK.V0, ROCK.V1, ROCK.V2, ROCK.V3, ROCK.V4, DESERT.D0, DESERT.D1, DESERT.D2], 7201),
  image('wreck', 'a rusted abandoned old pickup truck wreck half buried in drifted desert sand, flat roof cab and open cargo bed, no wheels visible, dented corroded orange-brown rust bodywork with a pale sun-bleached cab roof, sand piled against one side',
    40, 40, [SHARED_BLACK, ...UNITS.rust, ...UNITS.dark_metal.slice(1), DESERT.S0, DESERT.S1, DESERT.S2, UNITS.desert_tan[3], UNITS.desert_tan[4]], 7202),
  image('gunpit', 'an empty open U-shaped sandbag gun emplacement, a thick horseshoe wall of stacked rounded tan canvas sandbags open on the bottom side, empty packed sand floor inside with two small wooden ammunition crates in one corner, no gun',
    44, 44, [SHARED_BLACK, ...UNITS.canvas_cream, ...UNITS.desert_tan.slice(1), ...UNITS.teak.slice(1, 4), DESERT.S0, DESERT.S1], 7203),
];

function spentSoFar() {
  const p = join(DEFAULT_RAW_DIR, 'usage-ledger.jsonl');
  if (!existsSync(p)) return 0;
  let n = 0;
  for (const line of readFileSync(p, 'utf8').split('\n')) {
    if (!line.trim()) continue;
    const e = JSON.parse(line);
    if (!String(e.cacheKey).startsWith('k1_')) continue;
    if (e.usage?.type !== 'generations') throw new Error(`non-generation usage recorded for ${e.cacheKey}: stopping`);
    n += e.usage.generations ?? 0;
  }
  return n;
}

export { buildJobs, image, spentSoFar };

if (isMain(import.meta.url, { positionals: true })) {
  const only = process.argv.slice(2);
  const todo = buildJobs().filter((j) => (!only.length || only.includes(j.cacheKey)));
  // Reserve budget for every requested job up front, then run them concurrently.
  let reserved = spentSoFar();
  const runs = [];
  const bal = await getBalance();
  let left = bal.subscription?.generations ?? 0;
  console.log(`k1 spent ${reserved}; subscription left ${Math.floor(left)}`);
  for (const job of todo) {
    if (existsSync(join(DEFAULT_RAW_DIR, job.cacheKey, 'meta.json'))) { console.log(`cached ${job.cacheKey}`); continue; }
    if (reserved + job.cost > K1_BUDGET) { console.log(`SKIP ${job.cacheKey}: would exceed k1 budget (${reserved}+${job.cost})`); continue; }
    if (left - job.cost <= MIN_LEFT) { console.log(`STOP ${job.cacheKey}: subscription would drop to ${left - job.cost}`); break; }
    reserved += job.cost;
    left -= job.cost;
    runs.push((async () => {
      const meta = await generateCached({ cacheKey: job.cacheKey, endpoint: job.endpoint, body: job.body, mode: job.mode });
      for (const u of meta.usage ?? []) if (u.type !== 'generations') throw new Error(`unexpected billing type ${u.type}: stopping`);
      console.log(`generated ${job.cacheKey}: ${meta.files.length} files, usage ${JSON.stringify(meta.usage)}`);
    })().catch((e) => console.log(`FAILED ${job.cacheKey}: ${e.message}`)));
  }
  await Promise.all(runs);
  console.log(`k1 generations spent: ${spentSoFar()}`);
}
