#!/usr/bin/env node
// Core Sector 4 ("Scorched Dune Bastion", task t4) PixelLab generation batch:
//   - 4 linked 16x16 Pro Wang tilesets (salt_alkali, salt_rubble, salt_oasis, redrock_strata) = 60 gens
//   - 7 top-down static decorative landmarks (ruined_columns, caravan_camp, oasis_well, watchtower,
//     dune_wreck, supply_dump, oasis_palms) = 70 gens
// Total planned: 130 gens (hard budget cap CS4_BUDGET = 200; subscription generations ONLY, never USD).
// Raw outputs are cached under gitignored DEFAULT_RAW_DIR (`agents/graphics-review/phase1/p1c/raw/`).
// Usage: `node tools/artgen/stages/core_s4_pixellab.mjs [cacheKey ...]`

import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { writePng } from '../../gfx/png.mjs';
import { hexToRgb } from '../clean.mjs';
import { DEFAULT_RAW_DIR, REPO_ROOT, generateCached, getBalance, pngFileToApiImage } from '../pixellab.mjs';

const CS4_BUDGET = 200;
const MIN_LEFT = 20;

const PAL = JSON.parse(readFileSync(join(REPO_ROOT, 'assets/palettes/core_s4.json'), 'utf8'));
const UNITS = JSON.parse(readFileSync(join(REPO_ROOT, 'assets/palettes/units.json'), 'utf8'));
const K = PAL.shared.black;
const C = PAL.canyon; // [0..5] SD0,SD1,S0,S1,S2,S3 | [6..10] R0..R4 | [11..14] V0..V3
const B = PAL.bastion; // [0..5] L0..L5 | [6..9] T0..T3 | [10..12] C0..C2 | [13..14] A0..A1
const SEA = PAL.sea;

const SAND = [C[0], C[1], C[2], C[3], C[4], C[5]];
const ROCK = [C[6], C[7], C[8], C[9], C[10]];
const VEG = [C[11], C[12], C[13], C[14]];
const LIME = [B[0], B[1], B[2], B[3], B[4], B[5]];

/** Write deterministic 16x16 coded reference tiles so all 4 Wang sets share identical base tones. */
function writeReferenceTiles() {
  mkdirSync(DEFAULT_RAW_DIR, { recursive: true });
  const makeTile = (fillHex, accents) => {
    const data = new Uint8Array(16 * 16 * 4);
    const fill = hexToRgb(fillHex);
    for (let i = 0; i < 256; i++) data.set([...fill, 255], i * 4);
    for (const [x, y, hex] of accents) {
      data.set([...hexToRgb(hex), 255], (y * 16 + x) * 4);
    }
    return { width: 16, height: 16, data };
  };

  // Calm pale bleached salt-sand reference tile (S2 body, two tiny sparse S3/S1 wind ripple hints)
  writePng(
    join(DEFAULT_RAW_DIR, 'cs4_ref_sand16.png'),
    makeTile(C[4], [
      [3, 5, C[5]], [4, 5, C[5]], [5, 5, C[5]], [6, 5, C[5]],
      [4, 6, C[3]], [5, 6, C[3]], [6, 6, C[3]],
      [10, 12, C[5]], [11, 12, C[5]], [12, 12, C[5]],
      [11, 13, C[3]], [12, 13, C[3]],
    ]),
  );

  // Mid terracotta red-rock plateau reference tile (R2 body with subtle R3/R1 geological strata streak)
  writePng(
    join(DEFAULT_RAW_DIR, 'cs4_ref_redrock16.png'),
    makeTile(C[8], [
      [2, 4, C[9]], [3, 4, C[9]], [4, 4, C[9]], [5, 4, C[9]], [6, 4, C[9]],
      [3, 5, C[7]], [4, 5, C[7]], [5, 5, C[7]],
      [9, 11, C[9]], [10, 11, C[9]], [11, 11, C[9]], [12, 11, C[9]],
      [10, 12, C[7]], [11, 12, C[7]],
    ]),
  );
}

writeReferenceTiles();

const ref = (name) => pngFileToApiImage(join(DEFAULT_RAW_DIR, name));

const SAND_LOWER = 'top-down 16-bit arcade pixel art pale bleached desert salt-sand floor, calm sunlit ivory-apricot sand with sparse subtle wind ripples, no stones';

const tileset = (key, cost, body) => ({
  cacheKey: `cs4_ts_${key}`,
  endpoint: '/create-tileset',
  mode: 'tileset',
  cost,
  body: {
    lower_description: SAND_LOWER,
    tile_size: { width: 16, height: 16 },
    mode: 'pro',
    view: 'high top-down',
    lower_reference_image: ref('cs4_ref_sand16.png'),
    ...body,
  },
});

const TOP = 'pure orthographic top-down 90-degree overhead view, 16-bit arcade pixel art,';
const TAIL = 'single key light from the top-left, bold flat colour masses with a bright lit top-left edge and dark lower-right side, clean crisp pixel clusters, no dither, no text, no weapons, transparent background';

const image = (key, subject, w, h, colors, seed) => ({
  cacheKey: `cs4_lm_${key}`,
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
  // ── 4 Linked Organic Wang Tilesets (60 gens total) ───────────────────────────────────────────────────────────────
  tileset('salt_alkali', 15, {
    upper_description: 'top-down 16-bit arcade pixel art sun-baked white-ivory alkali salt-pan crust, flat pale bleached salt plates separated by thin warm brown polygonal heat cracks, arid salt flat',
    transition_description: 'pale desert sand thinly drifted over the edge of the cracked white salt-pan crust',
    transition_size: 0,
    roundness: 1,
    boundary_amplitude: 0.22,
    boundary_seed: 41,
    target_palette: { colors: [K, C[2], C[3], C[4], C[5], B[5]] },
    seed: 9401,
  }),
  tileset('salt_rubble', 15, {
    upper_description: 'top-down 16-bit arcade pixel art eroded red-rock terracotta canyon rubble and angular sandstone talus scree boulders, warm burnt-sienna fractured rock fragments with dark crevices and sunlit top-left facets',
    transition_description: 'scattered red terracotta gravel and small angular rocks thinning out onto pale bleached desert sand',
    transition_size: 0.25,
    roundness: 1,
    boundary_amplitude: 0.24,
    boundary_seed: 42,
    target_palette: { colors: [K, ...SAND, ...ROCK] },
    seed: 9402,
  }),
  tileset('salt_oasis', 15, {
    upper_description: 'top-down 16-bit arcade pixel art lush dark emerald desert oasis vegetation bed, dense clustered date-palm undergrowth and reed fronds with sunlit bright green leaf tips on top-left and deep forest green shadows on lower-right',
    transition_description: 'lush overhanging emerald palm leaves and grass tufts bordering pale desert sand with a crisp dark shadow cast onto the sand to the lower right',
    transition_size: 0.25,
    roundness: 2,
    boundary_amplitude: 0.22,
    boundary_seed: 43,
    target_palette: { colors: [K, ...SAND, ...VEG] },
    seed: 9403,
  }),
  tileset('redrock_strata', 15, {
    lower_description: 'top-down 16-bit arcade pixel art mid terracotta red-rock canyon shelf, flat burnt-sienna sandstone with subtle horizontal sedimentary rock strata',
    lower_reference_image: ref('cs4_ref_redrock16.png'),
    upper_description: 'top-down 16-bit arcade pixel art sunlit upper red-ochre sandstone mesa caprock plateau, warm bright terracotta flat slabs with crisp horizontal geological strata fissures and sunlit ochre rims',
    transition_description: 'stepped vertical red-rock sandstone terrace cliff edge with bright lit ochre rim on top and dark burnt-umber vertical cliff shadow face below',
    transition_size: 0.25,
    step_slope: 0,
    roundness: 2,
    boundary_amplitude: 0.14,
    boundary_seed: 44,
    target_palette: { colors: [K, ...ROCK, C[0], C[1]] },
    seed: 9404,
  }),

  // ── 7 Static Decorative Landmarks (70 gens total) ────────────────────────────────────────────────────────────────
  image(
    'ruined_columns',
    'ancient desert temple ruin made of sun-bleached pale limestone, two standing broken fluted stone columns joined by a cracked stone lintel beam on the upper side, one short snapped pillar stump and one fallen cylindrical column drum lying diagonally in the sand, a few terracotta masonry stones',
    44, 44,
    [K, ...LIME, C[7], C[8], C[9], C[3], C[4]],
    9501,
  ),
  image(
    'caravan_camp',
    'desert nomad caravan camp from overhead, two pitched triangular canvas pavilion tents with cream cloth and muted terracotta stripes, a small woven carpet and stone fire-ring hearth beside tied wooden supply packs and bales',
    44, 44,
    [K, ...LIME, C[7], C[8], C[9], B[10], B[11], B[12], VEG[1], VEG[2]],
    9502,
  ),
  image(
    'oasis_well',
    'circular sun-bleached limestone desert cistern well filled with vivid turquoise water in the center, a weathered wooden crossbeam windlass spanning the stone rim, a small stone watering trough with turquoise water and two terracotta clay water jars beside it',
    42, 42,
    [K, ...LIME, SEA[3], SEA[5], SEA[8], SEA[9], B[10], B[11], B[12], C[8], C[9]],
    9503,
  ),
  image(
    'watchtower',
    'tall tapered sun-bleached limestone desert signal lookout tower and minaret from high overhead, octagonal weathered pale stone shaft rising to a square open balcony gallery topped by a small muted terracotta pyramid shade roof, passive historic tower',
    44, 48,
    [K, ...LIME, C[7], C[8], C[9], C[10], B[10], B[11]],
    9504,
  ),
  image(
    'dune_wreck',
    'abandoned rusted vintage propeller aircraft wreck half buried in pale drifted desert sand, one broken weathered blue-grey metal wing and corroded rust-orange fuselage tail fin sticking obliquely out of a windblown sand drift',
    44, 40,
    [K, ...UNITS.navy_grey, ...UNITS.rust.slice(0, 4), C[2], C[3], C[4], C[5]],
    9505,
  ),
  image(
    'supply_dump',
    'passive desert logistics supply dump on wooden pallets, neat stack of pale tan canvas-tarped ration crates, muted olive green tarpaulin bales, wooden provision boxes, and three weathered grey and brown water barrels, muted earth tones',
    40, 38,
    [K, ...LIME.slice(1, 6), B[10], B[11], B[12], VEG[0], VEG[1], VEG[2], B[7], B[8], B[9]],
    9506,
  ),
  image(
    'oasis_palms',
    'cluster of three lush desert date palm trees growing close together from overhead, each palm crown a crisp radiating star of long spiky dark emerald and bright sunlit green feather fronds with warm brown centres, overlapping foliage',
    46, 46,
    [K, ...VEG, B[10], B[11], B[12], C[3], C[4]],
    9507,
  ),
];

function spentSoFar() {
  const p = join(DEFAULT_RAW_DIR, 'usage-ledger.jsonl');
  if (!existsSync(p)) return 0;
  let n = 0;
  for (const line of readFileSync(p, 'utf8').split('\n')) {
    if (!line.trim()) continue;
    const e = JSON.parse(line);
    if (!String(e.cacheKey).startsWith('cs4_')) continue;
    if (e.usage?.type !== 'generations') throw new Error(`non-generation usage recorded for ${e.cacheKey}: stopping`);
    n += e.usage.generations ?? 0;
  }
  return n;
}

const only = process.argv.slice(2);
const todo = JOBS.filter((j) => (!only.length || only.includes(j.cacheKey)));

let reserved = spentSoFar();
const bal = await getBalance();
let left = bal.subscription?.generations ?? 0;
console.log(`cs4 spent ${reserved}/${CS4_BUDGET}; subscription left ${Math.floor(left)} (USD credit untouched)`);

const runs = [];
for (const job of todo) {
  if (existsSync(join(DEFAULT_RAW_DIR, job.cacheKey, 'meta.json'))) {
    console.log(`cached ${job.cacheKey}`);
    continue;
  }
  if (reserved + job.cost > CS4_BUDGET) {
    console.log(`SKIP ${job.cacheKey}: would exceed cs4 budget (${reserved}+${job.cost} > ${CS4_BUDGET})`);
    continue;
  }
  if (left - job.cost <= MIN_LEFT) {
    console.log(`STOP ${job.cacheKey}: subscription would drop to ${left - job.cost}`);
    break;
  }
  reserved += job.cost;
  left -= job.cost;
  runs.push(
    (async () => {
      const meta = await generateCached({ cacheKey: job.cacheKey, endpoint: job.endpoint, body: job.body, mode: job.mode });
      for (const u of meta.usage ?? []) {
        if (u.type !== 'generations') throw new Error(`unexpected billing type ${u.type}: stopping`);
      }
      console.log(`generated ${job.cacheKey}: ${meta.files.length} files, usage ${JSON.stringify(meta.usage)}`);
    })().catch((e) => console.log(`FAILED ${job.cacheKey}: ${e.message}`)),
  );
}
await Promise.all(runs);
const finalBal = await getBalance();
console.log(`cs4 total generations spent: ${spentSoFar()}; subscription left: ${Math.floor(finalBal.subscription?.generations ?? 0)}`);
