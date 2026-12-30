#!/usr/bin/env node
// Wave 8 (task q4): PixelLab asset generator for Classic Stage 10 ("Citadel Stronghold").
// Generates organic scorched-earth/rubble Wang tileset, 64x64 seamless scorched earth & rubble patches
// (to eliminate 16x16 polka-dot repetition), and monumental static landmarks for the final 1,000 px
// Keep Forecourt sequence (barbican gatehouse, colossal sentinel statue, keep pylon, rubble ruin).
// Cached under gitignored agents/graphics-review/captures/q4-raw/classic_s10 (never regenerated once cached).
// Budget shared with core_s6_q4_pixellab.mjs: <= 250 subscription generations, $0 USD credit.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { REPO_ROOT, generateCached, getBalance } from '../pixellab.mjs';
import { isMain } from '../../gfx/cli.mjs';

export const Q4_RAW_ROOT = join(REPO_ROOT, 'agents/graphics-review/captures/q4-raw');
export const Q4_C10_RAW = join(Q4_RAW_ROOT, 'classic_s10');

const PAL = JSON.parse(readFileSync(join(REPO_ROOT, 'assets/palettes/classic_s10.json'), 'utf8'));
const K = PAL.shared.black;
const [B0, B1, B2, B3, B4, B5, B6, E0, E1, E2, E3, G0, G1, G2, G3] = PAL.masonry;
const [F0, F1, F2, F3, F4, M0, M1, M2, M3, M4, M5, M6, R0, R1, R2] = PAL.iron;
const [BN0, BN1, BN2, BN3] = PAL.structures.banner;

const Q4_TOTAL_BUDGET = 250;
const MIN_SUBSCRIPTION_LEFT = 50;
const uniq = (a) => [...new Set(a)];

export function totalQ4Spent() {
  let n = 0;
  for (const sub of ['classic_s10', 'core_s6']) {
    const p = join(Q4_RAW_ROOT, sub, 'usage-ledger.jsonl');
    if (!existsSync(p)) continue;
    for (const line of readFileSync(p, 'utf8').split('\n')) {
      if (!line.trim()) continue;
      const e = JSON.parse(line);
      if (e.usage?.type !== 'generations') throw new Error(`non-generation usage recorded for ${e.cacheKey}`);
      n += Number(e.usage.generations ?? 0);
    }
  }
  return n;
}

const TOP_ORTHO =
  'pure orthographic top-down 90-degree flat overhead view, straight horizontal and vertical architectural alignment, not isometric, 16-bit arcade pixel art,';
const TAIL =
  'single key light from top-left, bold flat colour masses with sunlit top-left bevels and dark lower-right shadow faces, clean pixel clusters, no dither, no noise, no text, no guns or turrets, transparent background';

const lmJob = (key, subject, w, h, colors, seed) => ({
  cacheKey: `q4_c10_lm_${key}`,
  endpoint: '/generate-image-v2',
  mode: 'async-image',
  cost: 10,
  body: {
    description: `${TOP_ORTHO} ${subject}, ${TAIL}`,
    image_size: { width: w, height: h },
    no_background: true,
    target_palette: { colors: uniq(colors), max_colors: 16 },
    seed,
  },
});

const patchJob = (key, subject, colors, seed) => ({
  cacheKey: `q4_c10_${key}`,
  endpoint: '/generate-image-v2',
  mode: 'async-image',
  cost: 10,
  body: {
    description: `continuous seamless top-down 16-bit arcade pixel art ${subject}, single key light from top-left, calm large flat colour masses, clean crisp pixel clusters, no regular dots, no grid pattern, no dither, no borders, no text`,
    image_size: { width: 64, height: 64 },
    no_background: false,
    target_palette: { colors: uniq(colors), max_colors: 12 },
    seed,
  },
});

export const JOBS = [
  // 1. Calm scorched battlefield earth <-> broken brick & stone rubble Wang tileset (15 gens)
  {
    cacheKey: 'q4_c10_ts_scorched_rubble',
    endpoint: '/create-tileset',
    mode: 'tileset',
    cost: 15,
    body: {
      lower_description:
        'top-down 16-bit arcade pixel art calm flat dark scorched charcoal-brown packed earth and ash soil, broad smooth dirt masses with very subtle organic fissures, NO dots, NO pebbles, NO repeating spots, low contrast',
      upper_description:
        'top-down 16-bit arcade pixel art shattered fortress masonry rubble and cracked terracotta stone debris mound, irregular angular broken flagstone slabs and charred brick chunks on dark scorched earth, bold flat pixel clusters lit from top-left',
      transition_description:
        'organic uneven edge of tumbled broken stone slabs and charred masonry rubble spilling onto calm flat dark scorched earth with a dark lower-right cast shadow rim',
      tile_size: { width: 16, height: 16 },
      mode: 'pro',
      view: 'high top-down',
      transition_size: 0.25,
      roundness: 1.15,
      boundary_amplitude: 0.25,
      boundary_seed: 410,
      target_palette: { colors: uniq([K, F0, E0, E1, E2, E3, B0, B1, B2]) },
      seed: 41001,
    },
  },
  // 2. Seamless 64x64 calm scorched earth & subtle ash streaks patch (10 gens)
  patchJob(
    'patch_earth_64',
    'broad calm dark scorched battlefield earth and compacted charred clay ground, wide flat dark brown-charcoal dirt expanses with a few sweeping wind-blown ash streaks and subtle faint scorch scars, very calm low contrast, zero dots or pebbles',
    [F0, E0, E1, E2, E3],
    41002,
  ),
  // 3. Seamless 64x64 shattered masonry rubble & cratered slabs patch (10 gens)
  patchJob(
    'patch_rubble_64',
    'weathered scorched battlefield rubble field with large irregular cracked basalt flagstones, scattered broken dark terracotta bricks, and recessed dark scorch pockets, bold flat 16-bit shapes lit top-left, calm readable surfaces, no repetitive dots',
    [K, F0, E0, E1, E2, E3, B0, B1, B2],
    41003,
  ),
  // 4. Monumental Barbican Gatehouse tower-archway for final 1,000 px sequence (10 gens)
  lmJob(
    'barbican_gate',
    'a monumental fortified twin-towered citadel barbican gatehouse bridge seen straight from above, two heavy square crenellated terracotta brick and dark gunmetal bastion towers connected by a wide flat armoured bridge walkway with crimson imperial banners and dark iron portcullis archway shadow',
    80,
    52,
    [K, B0, B1, B2, B3, B4, B5, B6, M0, M1, M2, M3, M4, M5, BN2, R2],
    41004,
  ),
  // 5. Colossal Sentinel Statue / Armoured Fortress Guardian on stepped plinth (10 gens)
  lmJob(
    'colossus_statue',
    'a monumental colossal weathered dark-iron and gilded-bronze imperial eagle-winged guardian obelisk statue seen from directly above standing on a stepped square terracotta brick pedestal plinth, heavy stone architectural monument with folded sculpted iron wings, clearly inert statue, no weapons',
    44,
    52,
    [K, B0, B1, B2, B3, B4, B5, M0, M1, M2, M3, M4, M5, R0, R1, R2],
    41005,
  ),
  // 6. Monumental Keep Forecourt Brazier Obelisk Pylon (10 gens)
  lmJob(
    'keep_pylon',
    'a tall monumental stepped dark-gunmetal and terracotta-brick fortress ceremonial obelisk pylon seen straight from above, broad square masonry buttress base rising to a bronze collar and a bright glowing amber-orange ceremonial brazier basin at the summit',
    40,
    44,
    [K, B0, B1, B2, B4, B5, M0, M1, M2, M3, M4, M5, R1, R2, G2, G3],
    41006,
  ),
  // 7. Blasted Scorched Fortress Rubble Ruin for outer killing ground (10 gens)
  lmJob(
    'rubble_ruin',
    'a collapsed shattered terracotta brick and dark iron fortress wall ruin seen from directly above, jagged broken corner masonry foundation, fallen brick courses, charred dark earth pit and twisted steel beam debris, clearly ruined and inert',
    52,
    46,
    [K, E0, E1, E2, E3, B0, B1, B2, B3, B4, M0, M1, M2, M3],
    41007,
  ),
];

if (isMain(import.meta.url, { positionals: true })) {
  const wanted = process.argv.slice(2);
  const list = wanted.length ? JOBS.filter((j) => wanted.includes(j.cacheKey)) : JOBS;
  for (const job of list) {
    if (existsSync(join(Q4_C10_RAW, job.cacheKey, 'meta.json'))) {
      console.log(`CACHED ${job.cacheKey}`);
      continue;
    }
    const spent = totalQ4Spent();
    if (spent + job.cost > Q4_TOTAL_BUDGET) {
      throw new Error(`Budget exceeded: ${spent} + ${job.cost} > ${Q4_TOTAL_BUDGET}`);
    }
    const bal = await getBalance();
    const avail = Number(bal?.subscription?.generations ?? 0);
    console.log(`BALANCE before ${job.cacheKey}: sub=${avail}, q4_spent=${spent}/${Q4_TOTAL_BUDGET}`);
    if (avail - job.cost < MIN_SUBSCRIPTION_LEFT) {
      throw new Error(`Subscription balance too low (${avail}): stopping before USD credit`);
    }
    const res = await generateCached({ ...job, rawDir: Q4_C10_RAW });
    for (const u of res.usage ?? []) {
      if (u.type !== 'generations') throw new Error(`Unexpected billing type ${u.type}`);
    }
    console.log(`DONE ${job.cacheKey}: ${res.files.length} files, q4_spent=${totalQ4Spent()}/${Q4_TOTAL_BUDGET}`);
  }
  console.log(`Total q4 generations spent: ${totalQ4Spent()} / ${Q4_TOTAL_BUDGET}`);
}
