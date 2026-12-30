#!/usr/bin/env node
// Core Sector 4 ("Scorched Dune Bastion", task q2) PixelLab generation batch.
// Fresh canyon kit (NO salt crackle, NO Classic 1/6 reuse!):
//   - 5 Pro 16x16 Wang sets: sand_cliff, sand_basalt, sand_rubble, sand_oasis, cliff_cap (75 gens)
//   - 4 seamless 64x64 patches: cliff_64, basalt_64, rubble_64, dunes_64 (40 gens)
// Total: 115 gens. Cached in gitignored `agents/graphics-review/captures/w8-q2-raw/`; subscription ONLY, never USD.
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { writePng } from '../../gfx/png.mjs';
import { hexToRgb } from '../clean.mjs';
import { REPO_ROOT, generateCached, getBalance, pngFileToApiImage } from '../pixellab.mjs';
import { isMain } from '../../gfx/cli.mjs';

export const Q2_RAW_DIR = join(REPO_ROOT, 'agents/graphics-review/captures/w8-q2-raw');
const TOTAL_Q2_BUDGET = 450;
const MIN_LEFT = 50;

const PAL = JSON.parse(readFileSync(join(REPO_ROOT, 'assets/palettes/core_s4.json'), 'utf8'));
const K = PAL.shared.black;
const C = PAL.canyon;  // [0..5] SD0,SD1,S0,S1,S2,S3 | [6..10] R0..R4 | [11..14] V0..V3
const B = PAL.bastion; // [0..6] L0..L6 | [7..10] T0..T3 | [11..14] C0,C1,C2,A1
const SAND = C.slice(0, 6);
const ROCK = C.slice(6, 11);
const VEG = C.slice(11, 15);
const BASALT = [K, B[0], B[1], B[2], B[7], B[8], B[9], C[1], C[6], C[7]];
const uniq = (a) => [...new Set(a)];

function writeRefs() {
  mkdirSync(Q2_RAW_DIR, { recursive: true });
  const makeTile = (fillHex, accents = []) => {
    const data = new Uint8Array(16 * 16 * 4);
    const fill = hexToRgb(fillHex);
    for (let i = 0; i < 256; i++) data.set([...fill, 255], i * 4);
    for (const [x, y, hex] of accents) data.set([...hexToRgb(hex), 255], (y * 16 + x) * 4);
    return { width: 16, height: 16, data };
  };
  // Warm ochre canyon sand ref (S2 body #c48b55 V=0.77, calm subtle wind ripples)
  writePng(join(Q2_RAW_DIR, 'q2_cs4_ref_sand16.png'), makeTile(C[4], [
    [2, 5, C[5]], [3, 5, C[5]], [4, 5, C[5]], [5, 5, C[5]],
    [3, 6, C[3]], [4, 6, C[3]], [5, 6, C[3]],
    [9, 12, C[5]], [10, 12, C[5]], [11, 12, C[5]],
    [10, 13, C[3]], [11, 13, C[3]],
  ]));
  // Stratified terracotta red-rock ref (R2 body #91331a with sedimentary R3/R1 strata bands)
  writePng(join(Q2_RAW_DIR, 'q2_cs4_ref_cliff16.png'), makeTile(C[8], [
    [1, 4, C[9]], [2, 4, C[9]], [3, 4, C[9]], [4, 4, C[9]], [5, 4, C[9]], [6, 4, C[9]],
    [2, 5, C[7]], [3, 5, C[7]], [4, 5, C[7]], [5, 5, C[7]],
    [8, 11, C[9]], [9, 11, C[9]], [10, 11, C[9]], [11, 11, C[9]], [12, 11, C[9]],
    [9, 12, C[7]], [10, 12, C[7]], [11, 12, C[7]],
  ]));
}

if (isMain(import.meta.url, { positionals: true })) { // body not indented, to keep blame on this one-off script
writeRefs();
const ref = (name) => pngFileToApiImage(join(Q2_RAW_DIR, name));

const SAND_LOWER = 'top-down 16-bit arcade pixel art calm warm ochre desert canyon sand floor, medium-warm sandstone ochre sand with sparse gentle wind ripples, flat colour masses, no white patches, no stones';

const wang = (key, lower, upper, transition, colors, seed, opts = {}) => ({
  cacheKey: `q2_cs4_wang_${key}`,
  endpoint: '/create-tileset',
  mode: 'tileset',
  cost: 15,
  body: {
    lower_description: lower,
    upper_description: upper,
    transition_description: transition,
    tile_size: { width: 16, height: 16 },
    mode: 'pro',
    view: 'high top-down',
    transition_size: opts.transition_size ?? 0.25,
    roundness: opts.roundness ?? 1.0,
    boundary_amplitude: opts.boundary_amplitude ?? 0.20,
    boundary_seed: seed % 97,
    ...(opts.lowerRef ? { lower_reference_image: ref(opts.lowerRef) } : {}),
    ...(opts.upperRef ? { upper_reference_image: ref(opts.upperRef) } : {}),
    target_palette: { colors: uniq(colors) },
    seed,
  },
});

const patch = (key, description, w, h, colors, seed) => ({
  cacheKey: `q2_cs4_${key}`,
  endpoint: '/generate-image-v2',
  mode: 'async-image',
  cost: 10,
  body: {
    description,
    image_size: { width: w, height: h },
    no_background: false,
    target_palette: { colors: uniq(colors), max_colors: 16 },
    seed,
  },
});

const JOBS = [
  // 5 Pro 16x16 Wang sets (75 gens)
  wang(
    'sand_cliff',
    SAND_LOWER,
    'top-down 16-bit arcade pixel art stratified red-rock terracotta canyon mesa cliff plateau, warm burnt-sienna sedimentary sandstone rock with crisp horizontal geological bands and sunlit rust-ochre top ledges',
    'steep stepped red-rock sandstone cliff edge rising above ochre canyon sand: bright lit ochre rim on the top-left, stratified dark burnt-umber vertical cliff wall and hard dark cast shadow falling onto the sand to the lower-right',
    [K, ...SAND, ...ROCK],
    8401,
    { lowerRef: 'q2_cs4_ref_sand16.png', upperRef: 'q2_cs4_ref_cliff16.png', roundness: 0.9, boundary_amplitude: 0.22 },
  ),
  wang(
    'sand_basalt',
    SAND_LOWER,
    'top-down 16-bit arcade pixel art dark volcanic basalt canyon flat and shadowed dry desert wadi bedrock, deep dark charcoal-umber fractured basalt rock plates with subtle warm brown-grey cracks',
    'eroded dark volcanic basalt bedrock emerging from warm ochre desert sand with crisp shadowed step ledges and wind-blown sand wisps at the edge',
    [...SAND.slice(0, 5), ...BASALT],
    8402,
    { lowerRef: 'q2_cs4_ref_sand16.png', roundness: 0.9, boundary_amplitude: 0.22 },
  ),
  wang(
    'sand_rubble',
    SAND_LOWER,
    'top-down 16-bit arcade pixel art eroded red-rock terracotta canyon rubble and angular sandstone talus scree boulders, warm burnt-sienna rock chunks with deep dark crevices and crisp top-left sunlit facets',
    'angular red terracotta scree gravel and fallen canyon boulders scattering across warm ochre sand with hard dark lower-right shadows',
    [K, ...SAND, ...ROCK],
    8403,
    { lowerRef: 'q2_cs4_ref_sand16.png', roundness: 1.0, boundary_amplitude: 0.24 },
  ),
  wang(
    'sand_oasis',
    SAND_LOWER,
    'top-down 16-bit arcade pixel art lush dark emerald-forest desert oasis palm undergrowth and dense shaded canyon reed foliage, deep dark green shadows with sunlit olive-emerald leaf tips on top-left',
    'overhanging dark emerald palm fronds and shaded reed tufts bordering warm ochre canyon sand with a hard dark shadow cast to the lower-right',
    [K, ...SAND, ...VEG],
    8404,
    { lowerRef: 'q2_cs4_ref_sand16.png', roundness: 1.4, boundary_amplitude: 0.22 },
  ),
  wang(
    'cliff_cap',
    'top-down 16-bit arcade pixel art mid terracotta red-rock canyon terrace shelf, burnt-sienna stratified sandstone ledges with subtle horizontal sedimentary rock bands',
    'top-down 16-bit arcade pixel art upper sunlit red-ochre sandstone mesa caprock plateau, flat warm terracotta stone slabs with crisp sedimentary fissures and sunlit ochre rims',
    'stepped vertical stratified sandstone mesa cliff face with bright top-left sunlit rim and deep dark burnt-umber vertical cliff shadow face on the lower-right',
    [K, ...ROCK, C[0], C[1]],
    8405,
    { lowerRef: 'q2_cs4_ref_cliff16.png', roundness: 1.2, boundary_amplitude: 0.18 },
  ),
  // 4 Seamless 64x64 organic material patches (40 gens)
  patch(
    'patch_cliff_64',
    'seamless tileable top-down 16-bit arcade pixel art stratified red-rock sandstone canyon mesa surface, stepped horizontal burnt-sienna sedimentary strata bands, deep dark umber rock fissures and sunlit terracotta top-left bevels, bold flat colour masses, no border',
    64, 64,
    [K, ...ROCK, C[0], C[1]],
    8411,
  ),
  patch(
    'patch_basalt_64',
    'seamless tileable top-down 16-bit arcade pixel art dark volcanic basalt canyon floor and dry shadowed wadi bedrock, broad dark charcoal-umber fractured basalt slabs with deep black shadow crevices and faint dusty brown-grey weathered ridges, dark calm macro mass, flat pixel clusters, no border',
    64, 64,
    [...BASALT],
    8412,
  ),
  patch(
    'patch_rubble_64',
    'seamless tileable top-down 16-bit arcade pixel art terracotta red-rock canyon talus scree and eroded sandstone boulders on warm ochre sand, chunky angular burnt-sienna rock fragments with sunlit top-left edges and hard dark lower-right shadows, clean flat pixel clusters, no border',
    64, 64,
    [K, ...SAND.slice(0, 5), ...ROCK],
    8413,
  ),
  patch(
    'patch_dunes_64',
    'seamless tileable top-down 16-bit arcade pixel art calm warm ochre desert canyon sand sculpted into broad gentle diagonal wind-blown sand dunes, smooth sunlit ochre crests and soft sienna lee slopes, calm low-noise surface, flat pixel clusters, no white salt cracks, no border',
    64, 64,
    [...SAND.slice(1, 6), B[12], B[13]],
    8414,
  ),
];

function totalQ2Spent() {
  const p = join(Q2_RAW_DIR, 'usage-ledger.jsonl');
  if (!existsSync(p)) return 0;
  let n = 0;
  for (const line of readFileSync(p, 'utf8').split('\n')) {
    if (!line.trim()) continue;
    const e = JSON.parse(line);
    if (e.usage?.type !== 'generations') throw new Error(`non-generation usage recorded for ${e.cacheKey}`);
    n += e.usage.generations ?? 0;
  }
  return n;
}

const only = process.argv.slice(2);
const todo = JOBS.filter((j) => (!only.length || only.includes(j.cacheKey)) && !existsSync(join(Q2_RAW_DIR, j.cacheKey, 'meta.json')));
const cost = todo.reduce((a, j) => a + j.cost, 0);
const spent = totalQ2Spent();
const bal = await getBalance();
const left = bal.subscription?.generations ?? 0;
console.log(`[q2 core_s4] q2 spent=${spent}/${TOTAL_Q2_BUDGET}, pending=${todo.length} (${cost} gens), sub left=${Math.floor(left)} (USD untouched)`);
if (spent + cost > TOTAL_Q2_BUDGET) throw new Error(`would exceed q2 budget (${spent}+${cost} > ${TOTAL_Q2_BUDGET})`);
if (left - cost <= MIN_LEFT) throw new Error(`subscription balance too low (${left} - ${cost} <= ${MIN_LEFT})`);

if (todo.length) {
  const res = await Promise.allSettled(todo.map(async (j) => {
    const meta = await generateCached({ cacheKey: j.cacheKey, endpoint: j.endpoint, body: j.body, mode: j.mode, rawDir: Q2_RAW_DIR });
    for (const u of meta.usage ?? []) if (u.type !== 'generations') throw new Error(`unexpected billing type ${u.type}`);
    return `${j.cacheKey}: ${meta.files.length} files`;
  }));
  for (const r of res) console.log(r.status === 'fulfilled' ? `  OK ${r.value}` : `  FAIL ${r.reason?.message}`);
}
const balAfter = await getBalance();
console.log(`[q2 core_s4] done; q2 spent=${totalQ2Spent()}/${TOTAL_Q2_BUDGET}; sub left=${Math.floor(balAfter.subscription?.generations ?? 0)}`);
}
