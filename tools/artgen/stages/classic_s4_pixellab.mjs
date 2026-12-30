#!/usr/bin/env node
// Classic Stage 4 (task g4, 'Chasm & Rail Yards') PixelLab generation runner.
//   node tools/artgen/stages/classic_s4_pixellab.mjs [cacheKey ...]
// Cached under gitignored raw dir agents/graphics-review/phase1/p1c/raw/g4 (never regenerated once cached).
// Hard budget: G4_BUDGET = 300 generations counted from g4's usage-ledger.jsonl; aborts before any call that could
// exceed budget, touch pay-as-you-go USD credit, or record non-generation billing.
// Prompts describe original physical subject matter only (no game names, no third-party images).
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DEFAULT_RAW_DIR, REPO_ROOT, generateCached, getBalance, pngFileToApiImage } from '../pixellab.mjs';
import { isMain } from '../../gfx/cli.mjs';

export const G4_RAW = join(DEFAULT_RAW_DIR, 'g4');
export const G4_BUDGET = 300;
const MIN_SUBSCRIPTION_LEFT = 20;

const P = JSON.parse(readFileSync(join(REPO_ROOT, 'assets/palettes/classic_s4.json'), 'utf8'));
const K = P.shared.black;
const uniq = (a) => [...new Set(a)];

const CHASM = P.chasm; // 0..5 abyss/mist, 6..7 cliff shadow umber
const PLATEAU = P.canyon.slice(0, 6); // P0..P5 rust-ochre sandstone
const SCREE = P.canyon.slice(6, 10); // R0..R3 dark scree/shale
const SCRUB = P.canyon.slice(10, 14); // S0..S3 dry canyon scrub
const BALLAST = P.steel.slice(0, 4); // B0..B3 ballast/sleepers
const STEEL = P.steel.slice(4, 10); // G0..G5 gunmetal steel
const STONE = P.steel.slice(10, 13); // M0..M2 stone masonry
const { brick: BRICK, timber: TIMBER, slate: SLATE, rust: RUST, canvas: CANVAS } = P.structures;

const TD = 'top-down 16-bit arcade pixel art';
const TOP = 'pure orthographic top-down 90-degree overhead view, 16-bit arcade pixel art,';
const TAIL = 'single key light from the top-left, bold flat colour masses with bright lit top-left bevels and dark lower-right sides, clean crisp pixel clusters, no dither, no text, transparent background';

const tileset = (key, lower, upper, transition, colors, seed, extra = {}) => ({
  cacheKey: `g4_ts_${key}`,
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
    boundary_amplitude: extra.boundaryAmp ?? 0.18,
    boundary_seed: seed % 97,
    target_palette: { colors: uniq(colors) },
    seed,
    ...(extra.lowerRef ? { lower_reference_image: pngFileToApiImage(join(G4_RAW, extra.lowerRef)) } : {}),
    ...(extra.upperRef ? { upper_reference_image: pngFileToApiImage(join(G4_RAW, extra.upperRef)) } : {}),
  }),
  needs: [extra.lowerRef, extra.upperRef].filter(Boolean),
});

const patch = (key, description, w, h, colors, seed) => ({
  cacheKey: `g4_${key}`,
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
  needs: [],
});

const landmark = (key, subject, w, h, colors, seed) => ({
  cacheKey: `g4_lm_${key}`,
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
  needs: [],
});

export const JOBS = [
  // ── Batch 1: Organic 64x64 terrain patches ──
  patch(
    'patch_canyon_64',
    `continuous seamless ${TD} sunlit warm rust-red and burnt-ochre sandstone canyon plateau floor, mostly calm broad flat warm terracotta and ochre earth with sparse subtle wind-worn rock strata lines and tiny dry cracks, no borders, no grid`,
    64, 64, [K, ...PLATEAU], 4101,
  ),
  patch(
    'patch_scree_64',
    `continuous seamless ${TD} weathered dark rust-brown canyon scree and fractured red shale rock bed, angular flat rock slabs and scattered rubble stones with sunlit warm upper-left bevels and deep dark brown crevices, no borders`,
    64, 64, [K, ...PLATEAU.slice(0, 4), ...SCREE], 4102,
  ),
  patch(
    'patch_chasm_64',
    `continuous seamless ${TD} deep abyssal canyon chasm floor seen from very high above in blue-black shadow, dark stratified canyon ledges and distant jagged slate-blue rock spires barely catching faint dim light on their upper-left rims, deep dark indigo-black void, no borders`,
    64, 64, [K, ...CHASM.slice(0, 6)], 4103,
  ),

  // ── Batch 2: Wang corner transition sets (linked by g4_ref_canyon16.png) ──
  tileset(
    'chasm_canyon',
    'deep blue-black abyssal canyon chasm void in dark indigo shadow with faint dark rock ledges far below',
    'sunlit warm rust-red and burnt-ochre sandstone canyon plateau floor, calm broad flat terracotta rock',
    'sheer stratified terracotta cliff face dropping steeply into the blue-black chasm, bright sunlit ochre rim along the top-left edge, dark layered umber rock wall plunging into deep blue-black shadow on the lower-right',
    [K, ...CHASM, ...PLATEAU],
    4201,
    { upperRef: 'g4_ref_canyon16.png', transitionSize: 0.25, roundness: 1.4, boundaryAmp: 0.16 },
  ),
  tileset(
    'canyon_scree',
    'sunlit warm rust-red and burnt-ochre sandstone canyon plateau floor, calm broad flat terracotta rock',
    'dark weathered rust-brown rocky scree and fractured red shale ledges with angular boulders and dark crevices',
    'scattered dark rock ledges and red gravel scree shelving onto the smooth ochre plateau',
    [K, ...PLATEAU, ...SCREE],
    4202,
    { lowerRef: 'g4_ref_canyon16.png', transitionSize: 0.25, roundness: 1.2, boundaryAmp: 0.2 },
  ),
  tileset(
    'canyon_scrub',
    'sunlit warm rust-red and burnt-ochre sandstone canyon plateau floor, calm broad flat terracotta rock',
    'dry arid canyon scrubland with scattered dark olive-sage thorn bushes and dry bronze grass clumps on stony terracotta ground, each bush with a short dark lower-right shadow',
    'sparse small dry olive bushes and tufts thinning out onto the ochre sandstone plateau',
    [K, ...PLATEAU, ...SCRUB],
    4203,
    { lowerRef: 'g4_ref_canyon16.png', transitionSize: 0, roundness: 1.0, boundaryAmp: 0.22 },
  ),
  tileset(
    'canyon_mesa',
    'sunlit warm rust-red and burnt-ochre sandstone canyon plateau floor, calm broad flat terracotta rock',
    'raised flat-topped layered ochre sandstone rock shelf terrace with bright pale sunlit top surface and straight stepped geological strata',
    'stepped vertical sandstone cliff rim with bright pale ochre highlight on top-left and dark rust-brown cliff wall plus hard dark cast shadow on the lower-right',
    [K, ...PLATEAU, CHASM[6], CHASM[7]],
    4204,
    { lowerRef: 'g4_ref_canyon16.png', transitionSize: 0.25, roundness: 1.5, boundaryAmp: 0.14 },
  ),

  tileset(
    'canyon_scrub_v2',
    'sunlit warm rust-red and burnt-ochre sandstone canyon plateau floor, calm broad flat terracotta rock',
    'dense dry canyon chaparral scrub brush, overlapping clusters of dark olive-green and sage desert bushes casting dark shadows onto stony earth between clumps',
    'ragged edge of clustered dark olive-green dry canyon bushes with short hard cast shadows to the lower-right onto the ochre plateau',
    [K, ...PLATEAU.slice(0, 4), ...SCRUB],
    4206,
    { lowerRef: 'g4_ref_canyon16.png', transitionSize: 0.25, roundness: 1.2, boundaryAmp: 0.24 },
  ),
  tileset(
    'water_canyon',
    'deep dark blue-slate subterranean canyon river water in shadow, calm flat dark indigo',
    'sunlit warm rust-red and burnt-ochre sandstone canyon plateau floor, calm broad flat terracotta rock',
    'steep dark wet rust-brown gorge rock bank dropping into the dark blue river with a thin misty pale-blue shoreline foam edge',
    [K, P.sea[1], P.sea[2], P.sea[3], P.sea[10], P.sea[11], ...PLATEAU, CHASM[6], CHASM[7]],
    4207,
    { upperRef: 'g4_ref_canyon16.png', transitionSize: 0.25, roundness: 1.2, boundaryAmp: 0.16 },
  ),

  // ── Batch 3: 8 Static Landmarks (with ~8 px margin) ──
  landmark(
    'signal_box',
    'an old industrial railway signal box cabin with a pitched grey slate roof, weathered red brick lower story, observation window bay along the front wall and external steel staircase',
    44, 46, [K, ...BRICK, ...SLATE, ...TIMBER.slice(1, 3)], 4301,
  ),
  landmark(
    'water_tower',
    'a tall industrial railway locomotive water tower seen from directly above, round dark riveted iron cylindrical tank with conical slate cap, timber trestle legs visible at corners and iron water spout pipe',
    46, 48, [K, ...SLATE, ...RUST, ...TIMBER], 4302,
  ),
  landmark(
    'mine_headframe',
    'an industrial canyon mine shaft headframe seen from above, sturdy dark timber and steel lattice winding tower straddling a dark square pit opening with a big spoked steel pulley wheel and small corrugated hoist shed beside it',
    54, 54, [K, ...SLATE, ...TIMBER, ...RUST.slice(0, 3)], 4303,
  ),
  landmark(
    'engine_shed',
    'an old rectangular industrial railway locomotive repair workshop shed with a ribbed corrugated grey steel gabled roof, dark clerestory roof vents, brick end walls and two round smoke chimneys',
    64, 54, [K, ...SLATE, ...BRICK, ...RUST.slice(1, 4)], 4304,
  ),
  landmark(
    'ore_hoppers',
    'twin industrial iron ore loading hopper bins built side by side in heavy riveted steel and rusted iron plates over dark timber framing, filled with dark reddish crushed ore rock inside the square open chutes',
    54, 44, [K, ...SLATE, ...RUST, ...TIMBER.slice(0, 3)], 4305,
  ),
  landmark(
    'miners_huts',
    'a tight cluster of two small weathered canyon miners shacks with corrugated rust-iron and red-ochre pitched roofs, wooden porch planks and stacked timber crates beside the walls',
    56, 48, [K, ...RUST, ...TIMBER, ...CANVAS, ...SLATE.slice(0, 3)], 4306,
  ),
  landmark(
    'wrecked_wagon',
    'a derailed rusted iron railway ore wagon lying broken and tilted on its side with bent steel frame, detached spoked wheelset and a small heap of spilled red-brown rock beside it',
    48, 44, [K, ...RUST, ...SLATE, ...TIMBER.slice(0, 3), PLATEAU[2]], 4307,
  ),
  landmark(
    'rope_bridge_ruin',
    'the ruined stone-and-timber anchor posts of a collapsed canyon suspension footbridge with frayed ropes and splintered weathered wooden planks dangling from one side',
    56, 42, [K, ...TIMBER, ...CANVAS, ...STONE, ...SCREE.slice(0, 3)], 4308,
  ),
];

export function spent() {
  const p = join(G4_RAW, 'usage-ledger.jsonl');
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
  const todo = JOBS.filter((j) => (!only.length || only.includes(j.cacheKey)));
  const bal = await getBalance();
  let left = bal.subscription?.generations ?? 0;
  let reserved = spent();
  console.log(`g4 spent ${reserved}/${G4_BUDGET}; subscription left ${Math.floor(left)}`);
  const runs = [];
  for (const job of todo) {
    if (existsSync(join(G4_RAW, job.cacheKey, 'meta.json'))) { console.log(`cached ${job.cacheKey}`); continue; }
    if (job.needs.some((f) => !existsSync(join(G4_RAW, f)))) { console.log(`skip ${job.cacheKey}: needs ${job.needs.join(', ')}`); continue; }
    if (reserved + job.cost > G4_BUDGET) { console.log(`STOP ${job.cacheKey}: would exceed g4 budget (${reserved}+${job.cost} > ${G4_BUDGET})`); break; }
    if (left - job.cost < MIN_SUBSCRIPTION_LEFT) { console.log(`STOP ${job.cacheKey}: subscription too low (${left})`); break; }
    reserved += job.cost;
    left -= job.cost;
    runs.push((async () => {
      const meta = await generateCached({ cacheKey: job.cacheKey, endpoint: job.endpoint, body: job.body(), mode: job.mode, rawDir: G4_RAW });
      for (const u of meta.usage ?? []) if (u.type !== 'generations') throw new Error(`unexpected billing type ${u.type}: stopping`);
      console.log(`generated ${job.cacheKey}: ${meta.files.length} files, usage=${JSON.stringify(meta.usage)}`);
    })().catch((e) => console.error(`FAILED ${job.cacheKey}: ${e.message}`)));
  }
  await Promise.all(runs);
  console.log(`g4 total generations spent: ${spent()}/${G4_BUDGET}`);
}
