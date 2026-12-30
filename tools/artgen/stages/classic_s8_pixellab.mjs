#!/usr/bin/env node
// Classic Stage 8 (task p4, 'Reef Armada') PixelLab generator for organic reef/atoll/kelp/rock
// Wang sets, 64x64 seamless patches, and static decorative maritime landmarks.
//   node tools/artgen/stages/classic_s8_pixellab.mjs [cacheKey ...]
// Cached under gitignored raw dir agents/graphics-review/phase1/p1c/raw/p4 (never regenerated once cached).
// Shared task p4 hard cap: 300 subscription generations (never touches pay-as-you-go USD credit).
// Prompts describe original physical subject matter only (no game names, no third-party images).
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DEFAULT_RAW_DIR, REPO_ROOT, generateCached, getBalance } from '../pixellab.mjs';
import { isMain } from '../../gfx/cli.mjs';

export const P4_RAW = join(DEFAULT_RAW_DIR, 'p4');
export const P4_BUDGET = 300;
const MIN_SUBSCRIPTION_LEFT = 50;

const P = JSON.parse(readFileSync(join(REPO_ROOT, 'assets/palettes/classic_s8.json'), 'utf8'));
const K = P.shared.black;
const uniq = (a) => [...new Set(a)];

const DEEP = P.sea.slice(0, 7);       // SH, D0..D5
const LAGOON = P.sea.slice(7, 12);    // L0..L4
const REEF = P.sea.slice(12, 16);     // R0..R3
const BAR = P.sea.slice(16, 18);      // B0..B1
const FOAM = P.sea.slice(18, 20);     // F0..F1
const KELP = P.sea.slice(20, 23);     // KLP0..KLP2
const ATOLL = P.sea.slice(23, 27);    // A0..A3
const CORAL_ACC = P.sea[27];          // CR0
const SHINGLE = P.ground.slice(0, 2); // S0..S1
const ROCK = P.ground.slice(2, 6);    // K0..K3
const STEEL = P.ground.slice(6, 12);  // C0..C5
const WOOD = P.ground.slice(12, 15);  // W0..W2
const { red: RED, rust: RUST, teal: TEAL } = P.structures;

const TD = 'top-down 16-bit arcade pixel art';
const TOP = 'pure orthographic top-down 90-degree overhead view, 16-bit arcade pixel art,';
const TAIL = 'single key light from the top-left, bold flat colour masses with bright lit top-left bevels and dark lower-right sides, clean crisp pixel clusters, no dither, no text, transparent background';

const tileset = (key, lower, upper, transition, colors, seed, extra = {}) => ({
  cacheKey: `p4_s8_ts_${key}`,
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
    roundness: extra.roundness ?? 1.2,
    boundary_amplitude: extra.boundaryAmp ?? 0.2,
    boundary_seed: seed % 97,
    target_palette: { colors: uniq(colors) },
    seed,
  }),
});

const patch = (key, description, w, h, colors, seed) => ({
  cacheKey: `p4_s8_${key}`,
  endpoint: '/generate-image-v2',
  mode: 'async-image',
  cost: 10,
  body: () => ({
    description,
    image_size: { width: w, height: h },
    no_background: false,
    target_palette: { colors: uniq(colors), max_colors: 16 },
    seed,
  }),
});

const landmark = (key, subject, w, h, colors, seed) => ({
  cacheKey: `p4_s8_lm_${key}`,
  endpoint: '/generate-image-v2',
  mode: 'async-image',
  cost: 10,
  body: () => ({
    description: `${TOP} ${subject}, ${TAIL}`,
    image_size: { width: w, height: h },
    no_background: true,
    target_palette: { colors: uniq(colors), max_colors: 16 },
    seed,
  }),
});

export const JOBS = [
  // ── 1. Organic Wang transition sets (3 x 15 = 45 gens) ──
  tileset(
    'sea_rock',
    'clear shallow turquoise coral reef water, calm flat turquoise surface with faint pale ripples',
    'dark cold weathered basalt sea-rock reef outcrop of angular wet slate boulders with bright pale sunlit top-left rims and deep near-black rock fissures',
    'jagged dark basalt rock shelf emerging from turquoise reef water with a crisp thin white surf line and wet dark shingle rim',
    [K, ...LAGOON.slice(0, 4), ...FOAM, ...SHINGLE, ...ROCK],
    8401,
    { transitionSize: 0.25, roundness: 1.1, boundaryAmp: 0.22 },
  ),
  tileset(
    'lagoon_atoll',
    'bright clear turquoise coral atoll lagoon water, smooth calm flat turquoise with sparse tiny ripples',
    'pale bleached ivory-cream coral-atoll sand and crushed limestone shell beach, almost one flat bright cream-tan mass with very faint wind ripples, no grass or plants',
    'clean curving pale coral-sand beach shelving into bright turquoise lagoon water with a narrow wet-sand lip and crisp white surf foam',
    [K, ...LAGOON, ...FOAM, ...ATOLL],
    8402,
    { transitionSize: 0.25, roundness: 1.3, boundaryAmp: 0.18 },
  ),
  tileset(
    'reef_kelp',
    'clear shallow turquoise coral reef water, calm flat turquoise surface',
    'dense dark underwater kelp and sea-grass bed beneath shallow water, dark deep teal-emerald wavy seaweed clumps and shadowed ocean floor troughs',
    'feathered organic patches of dark underwater kelp and sea-grass thinning out across the turquoise reef flat',
    [DEEP[0], ...LAGOON.slice(0, 4), ...KELP, REEF[1], REEF[2]],
    8403,
    { transitionSize: 0.25, roundness: 1.2, boundaryAmp: 0.24 },
  ),

  // ── 2. Seamless 64x64 organic material patches (3 x 10 = 30 gens) ──
  patch(
    'patch_coral_64',
    `continuous seamless ${TD} shallow coral reef flat seen from directly above through clear turquoise water: sculpted organic brain coral domes and table coral clusters in muted teal-jade, pale aquamarine and warm muted ochre-brown with sunlit top-left ridges and deep dark blue-black crevices, patches of turquoise reef floor between clusters, no borders`,
    64, 64, [DEEP[0], ...LAGOON.slice(0, 4), ...REEF, ...BAR, CORAL_ACC], 8411,
  ),
  patch(
    'patch_kelp_64',
    `continuous seamless ${TD} dark underwater kelp forest and sea-grass bed seen from directly above beneath shallow ocean water: dense sweeping dark teal-olive seaweed ribbons and shadowed sea-grass fronds with deep blue-black shadow troughs and muted dark emerald frond ridges, calm dark macro texture, no land, no borders`,
    64, 64, [DEEP[0], DEEP[1], LAGOON[0], LAGOON[1], ...KELP, REEF[1], REEF[2]], 8412,
  ),
  patch(
    'patch_atoll_sand_64',
    `continuous seamless ${TD} pale bleached ivory coral-atoll sand and crushed coral shell shingle seen from directly above: broad calm flat pale cream-ivory sand mass with sparse gentle curved wind-ripple lines and tiny shell-gravel flecks, low contrast, no grass, no vegetation, no borders`,
    64, 64, [K, ...ATOLL, BAR[0], BAR[1]], 8413,
  ),

  // ── 3. Static decorative maritime landmarks (6 x 10 = 60 gens) ──
  landmark(
    'wreck_hulk',
    'a rusted old steel cargo ship hull broken in two and half-submerged on a shallow coral reef, tilted weathered dark-rust and faded red hull plates, exposed dark flooded cargo hold with broken deck ribs, toppled funnel lying askew, white surf foam along the hull edge',
    72, 56, [K, ...RUST, RED[1], RED[2], STEEL[0], STEEL[2], STEEL[4], FOAM[0], FOAM[1]], 8421,
  ),
  landmark(
    'wreck_bow',
    'the severed rusted iron bow section of a sunken naval ship run aground diagonally on a coral reef, pointed weathered dark-red and battleship-slate prow emerging from water, dark flooded foredeck with broken anchor winch and snapped mast',
    60, 52, [K, ...RUST, RED[1], RED[2], STEEL[0], STEEL[1], STEEL[3], STEEL[4], FOAM[0], FOAM[1]], 8422,
  ),
  landmark(
    'fishing_nets',
    'a coastal open-water fishing-net enclosure and buoy field seen from directly above: two rectangular floating weathered timber net frames holding taut dark netted mesh over open water, surrounded by bright red-and-white spherical mooring buoys tethered by dark lines',
    68, 52, [K, ...WOOD, ...RED, STEEL[0], STEEL[4], STEEL[5], TEAL[1], TEAL[2]], 8423,
  ),
  landmark(
    'floating_dock',
    'a floating wooden and weathered-steel naval pontoon dock moored on open ocean, heavy brown timber plank walkway on dark steel float pontoons, small corrugated slate supply hut, wooden cargo barrels, rubber fenders and mooring bollards, no guns or turrets',
    64, 52, [K, ...WOOD, STEEL[0], STEEL[1], STEEL[3], STEEL[4], STEEL[5], RED[1], RED[2]], 8424,
  ),
  landmark(
    'sea_fort_crane',
    'a weathered concrete and riveted dark-steel offshore naval sea platform standing on four sturdy pilings, flat armoured steel deck with an angled rusted lattice dock crane boom, two small silver-grey cylindrical storage tanks and a red-and-white radio mast, no cannons or gun barrels',
    64, 60, [K, ...STEEL, ...WOOD, RED[1], RED[2], FOAM[1]], 8425,
  ),
  landmark(
    'buoy_beacon',
    'a maritime reef channel tripod beacon tower painted in crisp red and white horizontal bands standing on dark steel legs, linked by a dark mooring chain to two floating red-and-white spherical channel buoys',
    56, 56, [K, ...RED, STEEL[0], STEEL[1], STEEL[3], STEEL[4], STEEL[5], FOAM[0], FOAM[1]], 8426,
  ),
];

export function p4Spent() {
  const p = join(P4_RAW, 'usage-ledger.jsonl');
  if (!existsSync(p)) return 0;
  let n = 0;
  for (const line of readFileSync(p, 'utf8').split('\n')) {
    if (!line.trim()) continue;
    const e = JSON.parse(line);
    if (e.usage?.type !== 'generations') throw new Error(`non-generation usage recorded for ${e.cacheKey}: stopping`);
    n += Number(e.usage.generations ?? 0);
  }
  return n;
}

export async function runJobs(jobs, only = []) {
  for (const job of jobs) {
    if (only.length && !only.includes(job.cacheKey)) continue;
    if (existsSync(join(P4_RAW, job.cacheKey, 'meta.json'))) {
      console.log(`cached ${job.cacheKey}`);
      continue;
    }
    const s = p4Spent();
    if (s + job.cost > P4_BUDGET) {
      throw new Error(`budget exceeded: ${s} spent, ${job.cacheKey} (${job.cost}) would exceed ${P4_BUDGET}`);
    }
    const bal = await getBalance();
    const left = bal.subscription?.generations ?? 0;
    if (left < job.cost + MIN_SUBSCRIPTION_LEFT) {
      throw new Error(`subscription balance ${left} too low: stopping before USD credit is touched`);
    }
    console.log(`balance ${left}; generating ${job.cacheKey} (est ${job.cost})`);
    const meta = await generateCached({
      cacheKey: job.cacheKey,
      endpoint: job.endpoint,
      body: job.body(),
      mode: job.mode,
      rawDir: P4_RAW,
    });
    for (const u of meta.usage ?? []) {
      if (u.type !== 'generations') throw new Error(`unexpected billing type ${u.type}: stopping`);
    }
    console.log(`generated ${job.cacheKey}: ${meta.files.length} files; p4 total spent ${p4Spent()}`);
  }
  console.log(`p4 total generations spent: ${p4Spent()} / ${P4_BUDGET}`);
}

if (isMain(import.meta.url, { positionals: true })) {
  await runJobs(JOBS, process.argv.slice(2));
}
