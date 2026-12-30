// Stage 2 (task s2a) PixelLab runs: decorative landmarks and calmer terrain variants for Classic Stage 2.
//   node tools/artgen/run_s2.mjs [jobKey ...]      (no args: every job below)
// Cached under the gitignored raw dir (never regenerated once cached). Hard budget: S2A_BUDGET generations for this
// task, counted from the usage ledger entries whose cacheKey starts with `s2a_`; aborts before any call that could
// exceed it, when the subscription balance runs low, or if a response is billed in anything but generations.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DEFAULT_RAW_DIR, REPO_ROOT, generateCached, getBalance, pngFileToApiImage } from './pixellab.mjs';
import { isMain } from '../gfx/cli.mjs';

if (isMain(import.meta.url, { positionals: true })) { // body not indented, to keep blame on this one-off script
const S2A_BUDGET = 220;
const MIN_SUBSCRIPTION_LEFT = 40;

const s2 = JSON.parse(readFileSync(join(REPO_ROOT, 'assets/palettes/classic_s2.json'), 'utf8'));
const units = JSON.parse(readFileSync(join(REPO_ROOT, 'assets/palettes/units.json'), 'utf8'));
const uniq = (a) => [...new Set(a)];
const GREYS = s2.ground.slice(6, 10); // #3a3f48 .. #c8ccd2
const WOOD = ['#7a5a34', '#9a7446', '#c9a56a', '#dfc083'];
const { rust: RUST, teal: TEAL } = s2.structures;

const TOP = 'pure orthographic top-down 90-degree overhead view, 16-bit arcade pixel art,';
const TAIL = 'single key light from the top-left, muted weathered colours, bold flat colour masses, clean crisp pixel clusters, no dither, no text, no warning stripes, transparent background';

const lm = (key, subject, w, h, colors, seed) => ({
  cacheKey: `s2a_lm_${key}`,
  endpoint: '/generate-image-v2',
  mode: 'async-image',
  cost: 10,
  body: {
    description: `${TOP} ${subject}, ${TAIL}`,
    image_size: { width: w, height: h },
    no_background: true,
    target_palette: { colors: uniq(colors), max_colors: 16 },
    seed,
  },
});

const JOBS = [
  lm('tower_v1', 'small airfield control tower building: square flat concrete roof with a raised darker parapet rim, a small square glass observation cabin with a thin antenna mast near one corner, and a low flat-roofed concrete annex attached on one side',
    52, 52, [s2.shared.black, ...GREYS, ...units.steel.slice(1, 4), ...units.glass.slice(0, 3)], 3101),
  lm('crane_v1', 'harbour dockside cargo crane: a square steel gantry base with four legs standing on two rails, a long narrow lattice jib arm extending straight up from the base, a small boxy operator cab, faded teal paint with grey steel',
    44, 76, [s2.shared.black, ...TEAL, ...GREYS.slice(0, 3), ...units.steel.slice(1, 4)], 3102),
  lm('lighthouse_v1', 'small round lighthouse seen from above standing at the end of a short rocky stone breakwater: circular white tower top with a rust-brown domed lantern cap and a thin round railing, grey and brown boulders around its base',
    48, 60, [s2.shared.black, ...GREYS, ...RUST.slice(1), '#8a7a52', '#9a7446', units.steel[3]], 3103),
  lm('containers_v1', 'neat block of rectangular shipping cargo containers parked side by side in two rows on a concrete quay, ribbed corrugated container roofs in muted rust brown, faded teal and grey',
    60, 48, [s2.shared.black, ...RUST, ...TEAL, ...GREYS.slice(0, 3)], 3104),
  lm('warehouse_v1', 'long rectangular harbour warehouse building lying horizontally, pitched corrugated metal roof with a straight central ridge line, muted rust-brown roof panels and two small grey skylights',
    68, 44, [s2.shared.black, ...RUST, ...GREYS, units.steel[2]], 3105),
  lm('boathouse_v1', 'small weathered wooden fishing boathouse hut on a short plank dock at a swampy shore, pitched plank roof, a small wooden rowing boat moored alongside, a few barrels',
    48, 48, [s2.shared.black, ...WOOD, '#8a7a52', ...RUST.slice(0, 3), ...GREYS.slice(0, 2)], 3106),
  {
    // calmer canopy for the macro/micro test: bigger crowns, fewer 1 px gaps; grass referenced from the re-tuned palette
    cacheKey: 's2a_tileset_grass_forest_v2',
    endpoint: '/create-tileset',
    mode: 'tileset',
    cost: 15,
    body: {
      lower_description: 'top-down 16-bit arcade pixel art flat deep green meadow grass, almost one uniform colour, a few tiny sparse grass tufts',
      upper_description: 'top-down 16-bit arcade pixel art dense forest canopy of large round tree crowns, each crown about 12 pixels wide, every crown a flat mid green with one bright top-left highlight and a dark lower-right shadow crescent, crowns packed tightly with few dark gaps, clean flat colour masses',
      transition_description: 'rounded tree crowns at the forest edge casting a hard dark shadow onto the grass to the lower-right',
      tile_size: { width: 16, height: 16 },
      mode: 'pro',
      view: 'high top-down',
      transition_size: 0.25,
      roundness: 1.2,
      boundary_amplitude: 0.2,
      boundary_seed: 23,
      lower_reference_image: pngFileToApiImage(join(DEFAULT_RAW_DIR, 's2a_ref_grass16.png')),
      target_palette: { colors: [s2.shared.black, ...s2.vegetation] },
      seed: 3201,
    },
  },
];

function spentSoFar() {
  const p = join(DEFAULT_RAW_DIR, 'usage-ledger.jsonl');
  if (!existsSync(p)) return 0;
  let n = 0;
  for (const line of readFileSync(p, 'utf8').split('\n')) {
    if (!line.trim()) continue;
    const e = JSON.parse(line);
    if (!String(e.cacheKey).startsWith('s2a_')) continue;
    if (e.usage?.type !== 'generations') throw new Error(`non-generation usage recorded for ${e.cacheKey}: stopping`);
    n += e.usage.generations ?? 0;
  }
  return n;
}

const only = process.argv.slice(2);
for (const job of JOBS) {
  if (only.length && !only.includes(job.cacheKey)) continue;
  if (existsSync(join(DEFAULT_RAW_DIR, job.cacheKey, 'meta.json'))) {
    console.log(`cached ${job.cacheKey}`);
    continue;
  }
  const spent = spentSoFar();
  if (spent + job.cost > S2A_BUDGET) throw new Error(`budget: ${spent} spent, ${job.cacheKey} would exceed ${S2A_BUDGET}`);
  const bal = await getBalance();
  if (!(bal.subscription?.generations >= job.cost + MIN_SUBSCRIPTION_LEFT)) throw new Error('subscription balance too low: stopping before USD credit is touched');
  const meta = await generateCached({ cacheKey: job.cacheKey, endpoint: job.endpoint, body: job.body, mode: job.mode });
  for (const u of meta.usage ?? []) if (u.type !== 'generations') throw new Error(`unexpected billing type ${u.type}: stopping`);
  console.log(`generated ${job.cacheKey}: ${meta.files.length} files; s2a spent ${spentSoFar()}`);
}
console.log(`s2a generations spent: ${spentSoFar()}`);
}
