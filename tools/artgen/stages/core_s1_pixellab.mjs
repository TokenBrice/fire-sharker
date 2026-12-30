// Core Sector 1 ("Emerald Foothills", task t1) PixelLab runs: organic alpine meadow, pointed blue-green pine forest,
// rugged highland granite foothill rock, golden riverbank gravel & dirt Wang sets, plus 64x64 seamless pine & rock patches.
//   node tools/artgen/stages/core_s1_pixellab.mjs [cacheKey ...]
// Cached under gitignored agents/graphics-review/phase1/p1c/raw/core_s1 (never regenerated once cached).
// Hard budget: CS1_BUDGET = 200 subscription generations (never touches USD credit).
// Prompts describe plain physical terrain only (no game names, no third-party images).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { readPng, writePng } from '../../gfx/png.mjs';
import { DEFAULT_RAW_DIR, REPO_ROOT, generateCached, getBalance, pngFileToApiImage } from '../pixellab.mjs';
import { isMain } from '../../gfx/cli.mjs';

export const CS1_RAW = join(DEFAULT_RAW_DIR, 'core_s1');
const CS1_BUDGET = 200;
const MIN_SUBSCRIPTION_LEFT = 25;

const P = JSON.parse(readFileSync(join(REPO_ROOT, 'assets/palettes/core_s1.json'), 'utf8'));
const K = P.shared.black;
const uniq = (a) => [...new Set(a)];
const PINE = P.foliage.slice(0, 6);    // deep blue-green spruce/pine canopy
const MEADOW = P.foliage.slice(6, 11); // sunlit emerald alpine meadow
const DIRT = P.earth.slice(0, 6);      // golden riverbank gravel & dirt
const ROCK = P.earth.slice(6, 13);     // highland granite & limestone rock

const TD = 'top-down 16-bit arcade pixel art';

const tileset = (key, lower, upper, transition, colors, seed, extra = {}) => ({
  cacheKey: `cs1_ts_${key}`,
  endpoint: '/create-tileset',
  mode: 'tileset',
  cost: 15,
  body: () => ({
    lower_description: `${TD} ${lower}`,
    upper_description: `${TD} ${upper}`,
    transition_description: transition,
    tile_size: { width: 16, height: 16 },
    mode: 'pro',
    view: 'high top-down',
    transition_size: extra.transitionSize ?? 0.25,
    roundness: extra.roundness ?? 1.15,
    boundary_amplitude: extra.amplitude ?? 0.24,
    boundary_seed: seed % 97,
    target_palette: { colors: uniq(colors) },
    seed,
    ...(extra.lowerRef && { lower_reference_image: pngFileToApiImage(join(CS1_RAW, extra.lowerRef)) }),
    ...(extra.upperRef && { upper_reference_image: pngFileToApiImage(join(CS1_RAW, extra.upperRef)) }),
  }),
  needs: [extra.lowerRef, extra.upperRef].filter(Boolean),
});

const image = (key, description, w, h, colors, seed, { bg = false, cost = 10 } = {}) => ({
  cacheKey: `cs1_${key}`,
  endpoint: '/generate-image-v2',
  mode: 'async-image',
  cost,
  body: () => ({
    description,
    image_size: { width: w, height: h },
    no_background: bg,
    target_palette: { colors: uniq(colors), max_colors: 16 },
    seed,
  }),
  needs: [],
});

export const JOBS = [
  tileset(
    'meadow_pine',
    'calm sunlit alpine emerald meadow grass pasture, mostly broad smooth sunlit green with a few delicate lighter green grass blades, no dark holes',
    'dense dark blue-green alpine pine and spruce forest seen straight from above, overlapping pointed conical evergreen crowns with serrated needle branches, sunlit cool spruce needle tips on the upper-left and deep blue-black shadow crevices between trees',
    'jagged pointed evergreen pine treeline casting a crisp dark cast shadow lip onto the sunlit green meadow to the lower-right',
    [K, ...PINE, ...MEADOW],
    7101,
    { roundness: 0.9, amplitude: 0.28 },
  ),
  tileset(
    'meadow_rock',
    'calm sunlit alpine emerald meadow grass pasture, mostly broad smooth sunlit green',
    'rugged weathered highland grey granite foothill rock outcrop seen from above, stepped flat stone ledges with bright sunlit pale grey upper-left rock bevels and cool dark slate crevices',
    'stepped rocky granite cliff edge with a crisp dark cliff shadow lip cast onto the green meadow to the lower-right',
    [K, ...MEADOW, ...ROCK],
    7102,
    { lowerRef: 'ref_meadow16.png', roundness: 0.95, amplitude: 0.25 },
  ),
  tileset(
    'bank_meadow',
    'sunlit golden ochre riverbank gravel and packed sandy earth, calm warm golden-tan surface with sparse fine pebble marks',
    'calm sunlit alpine emerald meadow grass pasture, mostly broad smooth sunlit green',
    'soft scalloped grassy meadow bank overhanging warm golden riverbank gravel with a dark shadowed turf lip along the lower-right edge',
    [K, ...DIRT, ...MEADOW],
    7103,
    { upperRef: 'ref_meadow16.png', roundness: 1.2, amplitude: 0.24 },
  ),
  tileset(
    'meadow_dirt',
    'calm sunlit alpine emerald meadow grass pasture, mostly broad smooth sunlit green',
    'sunlit golden packed-earth farm clearing and worn ochre dirt trail with warm dusty highlights and darker brown soil edges',
    'worn organic golden dirt clearing blending into sunlit emerald meadow grass with subtle grassy tufts along the edge',
    [K, ...MEADOW, ...DIRT],
    7104,
    { lowerRef: 'ref_meadow16.png', roundness: 1.2, amplitude: 0.22 },
  ),
  image(
    'patch_pine_64',
    `continuous seamless ${TD} dense dark blue-green alpine pine and spruce forest canopy filled edge-to-edge with overlapping pointed evergreen treetops, serrated radiating conifer branches, bright cool blue-green needle apexes on the upper-left of each tree and deep blue-black shadow clefts between crowns, no ground visible, no borders`,
    64, 64,
    [K, ...PINE],
    7105,
    { bg: false },
  ),
  image(
    'patch_rock_64',
    `continuous seamless ${TD} rugged highland granite foothill rock plateau seen from above, big stepped weathered grey limestone and granite rock ledges with bright sunlit pale grey upper-left cliff bevels, cool slate mid-tones and dark recessed rock fissures, bold flat stone masses, no grass visible, no borders`,
    64, 64,
    [K, ...ROCK],
    7106,
    { bg: false },
  ),
];

function spent() {
  const p = join(CS1_RAW, 'usage-ledger.jsonl');
  if (!existsSync(p)) return 0;
  let n = 0;
  for (const line of readFileSync(p, 'utf8').split('\n')) {
    if (!line.trim()) continue;
    const e = JSON.parse(line);
    if (e.usage?.type !== 'generations') throw new Error(`non-generation usage recorded for ${e.cacheKey}: stopping`);
    n += e.usage.generations ?? 0;
  }
  return n;
}

/** Extract pure lower meadow 16x16 reference tile from cs1_ts_meadow_pine once available. */
function maybeExtractMeadowRef() {
  const refPath = join(CS1_RAW, 'ref_meadow16.png');
  if (existsSync(refPath)) return;
  const metaPath = join(CS1_RAW, 'cs1_ts_meadow_pine', 'meta.json');
  if (!existsSync(metaPath)) return;
  const meta = JSON.parse(readFileSync(metaPath, 'utf8'));
  const pureLower = meta.tiles.find((t) =>
    t.corners.NW === 'lower' && t.corners.NE === 'lower' && t.corners.SW === 'lower' && t.corners.SE === 'lower',
  );
  if (!pureLower) throw new Error('cs1_ts_meadow_pine has no pure lower tile for ref_meadow16.png');
  mkdirSync(CS1_RAW, { recursive: true });
  writePng(refPath, readPng(pureLower.file));
  console.log(`extracted ref_meadow16.png from ${pureLower.file}`);
}

if (isMain(import.meta.url, { positionals: true })) {
  const only = process.argv.slice(2);
  for (const job of JOBS) {
    maybeExtractMeadowRef();
    if (only.length && !only.includes(job.cacheKey)) continue;
    if (existsSync(join(CS1_RAW, job.cacheKey, 'meta.json'))) {
      console.log(`cached ${job.cacheKey}`);
      continue;
    }
    if (job.needs.some((f) => !existsSync(join(CS1_RAW, f)))) {
      console.log(`skip ${job.cacheKey}: needs ${job.needs}`);
      continue;
    }
    const s = spent();
    if (s + job.cost > CS1_BUDGET) throw new Error(`budget: ${s} spent, ${job.cacheKey} would exceed ${CS1_BUDGET}`);
    const bal = await getBalance();
    const left = bal.subscription?.generations ?? 0;
    if (left < job.cost + MIN_SUBSCRIPTION_LEFT) {
      throw new Error(`subscription balance ${left} too low: stopping before USD credit is touched`);
    }
    console.log(`balance ${left}; generating ${job.cacheKey} (${job.cost} gens)...`);
    const meta = await generateCached({
      cacheKey: job.cacheKey,
      endpoint: job.endpoint,
      body: job.body(),
      mode: job.mode,
      rawDir: CS1_RAW,
    });
    for (const u of meta.usage ?? []) {
      if (u.type !== 'generations') throw new Error(`unexpected billing type ${u.type}: stopping`);
    }
    console.log(`generated ${job.cacheKey}: ${meta.files?.length ?? meta.tiles?.length ?? 0} outputs; core_s1 spent ${spent()}`);
    maybeExtractMeadowRef();
  }
  console.log(`core_s1 total generations spent: ${spent()}`);
}
