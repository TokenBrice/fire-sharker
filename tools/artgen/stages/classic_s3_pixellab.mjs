// Classic Stage 3 (task k3) PixelLab runs: tropical archipelago Wang sets, texture patches and organic landmarks.
//   node tools/artgen/stages/classic_s3_pixellab.mjs [cacheKey ...]   (no args: every job whose inputs exist)
// Cached under the gitignored raw dir agents/graphics-review/phase1/p1c/raw/k3 (never regenerated once cached).
// Hard budget: K3_BUDGET generations, counted from this directory's own usage ledger; aborts before any call that could
// exceed it, when the shared subscription balance is low (USD credit must never be touched), or on non-generation billing.
// Prompts describe plain physical subject matter only (no game names, no third-party images).
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DEFAULT_RAW_DIR, REPO_ROOT, generateCached, getBalance, pngFileToApiImage } from '../pixellab.mjs';
import { isMain } from '../../gfx/cli.mjs';

export const K3_RAW = join(DEFAULT_RAW_DIR, 'k3');
const K3_BUDGET = 105;
const MIN_SUBSCRIPTION_LEFT = 4; // stop when the shared pool would fall to 3 or fewer

const P = JSON.parse(readFileSync(join(REPO_ROOT, 'assets/palettes/classic_s3.json'), 'utf8'));
const K = P.shared.black;
const uniq = (a) => [...new Set(a)];
const LAGOON = P.sea.slice(7, 12);
const FOAM = P.sea.slice(18, 20);
const REEF = P.sea.slice(12, 16);
const BAR = P.sea.slice(16, 18);
const SAND = P.ground.slice(0, 5);
const ROCK = P.ground.slice(5, 9);
const WOOD = P.ground.slice(12, 15);
const JUNGLE = P.vegetation;
const { red: RED, white: WHITE, teal: TEAL, thatch: THATCH } = P.structures;

const TD = 'top-down 16-bit arcade pixel art';
const tileset = (key, lower, upper, transition, colors, seed, extra = {}) => ({
  cacheKey: `k3_ts_${key}`,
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
    transition_size: 0.25,
    roundness: 1.2,
    boundary_amplitude: 0.22,
    boundary_seed: seed % 97,
    target_palette: { colors: uniq(colors) },
    seed,
    ...(extra.lowerRef && { lower_reference_image: pngFileToApiImage(join(K3_RAW, extra.lowerRef)) }),
  }),
  needs: extra.lowerRef ? [extra.lowerRef] : [],
});
const image = (key, description, w, h, colors, seed, { bg = true, cost = 10 } = {}) => ({
  cacheKey: `k3_${key}`,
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
const LM = (subject) => `pure orthographic top-down 90-degree overhead view, 16-bit arcade pixel art, ${subject}, single key light from the top-left, bold flat colour masses with bright lit top-left bevels and dark lower-right sides, clean crisp pixel clusters, no dither, no text, transparent background`;

export const JOBS = [
  tileset('lagoon_sand',
    'clear bright turquoise tropical lagoon shallow water, calm, broad flat colour with a few faint pale ripple lines',
    'smooth cream white tropical beach sand, almost one flat colour with a few tiny pale ripple marks',
    'bright white scalloped surf foam lapping onto the beach, with a narrow dark wet sand band just above the foam line',
    [K, ...LAGOON, ...FOAM, ...SAND], 5301),
  tileset('sand_jungle',
    'smooth cream white tropical beach sand, almost one flat colour',
    'dense dark emerald tropical jungle canopy of big lumpy round leaf clusters, sunlit bright green tops on the upper-left of each cluster, deep dark shadow gaps',
    'raised jungle edge of scalloped leaf clusters casting a hard dark shadow lip onto the sand to the lower-right',
    [K, ...SAND, ...JUNGLE], 5302, { lowerRef: 'ref_sand16.png' }),
  tileset('sand_rock',
    'smooth cream white tropical beach sand, almost one flat colour',
    'dark weathered brown rock outcrop of chunky boulders with bright lit top-left bevels and deep dark crevices',
    'rounded boulders at the rock edge casting a hard dark shadow onto the sand to the lower-right',
    [K, ...SAND, ...ROCK], 5303, { lowerRef: 'ref_sand16.png' }),
  image('patch_jungle_64',
    `continuous seamless ${TD} dense tropical jungle canopy filled edge-to-edge with big overlapping lumpy rounded treetop clusters, each cluster lit bright green on its upper-left and dark emerald on its lower-right, deep near-black gaps between clusters, no ground visible, no borders`,
    64, 64, [K, ...JUNGLE], 5304, { bg: false }),
  image('patch_coral_64',
    `continuous seamless ${TD} shallow tropical coral reef seen from above through clear turquoise water: big round lumpy coral heads in muted sea green and pale ochre with sunlit upper-left tops and dark gaps, patches of pale sandy floor between them, no borders`,
    64, 64, [...LAGOON, ...REEF, ...BAR], 5305, { bg: false }),
  image('lm_huts',
    LM('two small square fishing huts with straw thatched roofs standing on wooden stilts over water, joined by a narrow plank walkway, each roof with a straight central ridge line'),
    60, 52, [K, ...THATCH, ...WOOD, SAND[2], SAND[3]], 5311),
  image('lm_palms',
    LM('a cluster of three tropical palm trees seen from directly above, each a star-shaped crown of long feathery green fronds radiating from a small brown centre, crowns overlapping'),
    48, 48, [K, ...JUNGLE.slice(1), THATCH[0], THATCH[1]], 5312),
  image('lm_boats',
    LM('two small wooden fishing boats moored side by side, pointed bows facing up, open hulls with plank benches inside, one boat painted white with a red stripe, the other teal'),
    48, 56, [K, ...WOOD, ...WHITE, RED[1], RED[2], ...TEAL], 5313),
  image('lm_wreck',
    LM('the rusted broken hull of a small old cargo steamer run aground and tilted, split open in the middle with exposed ribs, rust brown and dark red plates, a toppled funnel'),
    56, 64, [K, ...RED, ...WOOD, ...ROCK.slice(0, 3)], 5314),
];

function spent() {
  const p = join(K3_RAW, 'usage-ledger.jsonl');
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

if (isMain(import.meta.url, { positionals: true })) {
  const only = process.argv.slice(2);
  for (const job of JOBS) {
    if (only.length && !only.includes(job.cacheKey)) continue;
    if (existsSync(join(K3_RAW, job.cacheKey, 'meta.json'))) { console.log(`cached ${job.cacheKey}`); continue; }
    if (job.needs.some((f) => !existsSync(join(K3_RAW, f)))) { console.log(`skip ${job.cacheKey}: needs ${job.needs}`); continue; }
    const s = spent();
    if (s + job.cost > K3_BUDGET) throw new Error(`budget: ${s} spent, ${job.cacheKey} would exceed ${K3_BUDGET}`);
    const bal = await getBalance();
    const left = bal.subscription?.generations ?? 0;
    if (left < job.cost + MIN_SUBSCRIPTION_LEFT) throw new Error(`subscription balance ${left} too low: stopping before USD credit is touched`);
    console.log(`balance ${left}; generating ${job.cacheKey} (${job.cost})`);
    const meta = await generateCached({ cacheKey: job.cacheKey, endpoint: job.endpoint, body: job.body(), mode: job.mode, rawDir: K3_RAW });
    for (const u of meta.usage ?? []) if (u.type !== 'generations') throw new Error(`unexpected billing type ${u.type}: stopping`);
    console.log(`generated ${job.cacheKey}: ${meta.files.length} files; k3 spent ${spent()}`);
  }
  console.log(`k3 generations spent: ${spent()}`);
}
