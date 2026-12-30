#!/usr/bin/env node
// Fire Sharker v0.8 (task g9, D12) — PixelLab raw candidate generator for title screen hero key art.
// All raw responses are cached under gitignored `agents/graphics-review/phase1/p1c/raw/g9-title/`.
// Never commits raw generations; deterministic cleanup & assembly live in `build_title_art.mjs`.
//
// Usage:
//   node tools/uiart/generate_title_raw.mjs [batch1|batch2|all]
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DEFAULT_RAW_DIR, generateCached, getBalance, REPO_ROOT } from '../artgen/pixellab.mjs';
import { isMain } from '../gfx/cli.mjs';

const RAW_DIR = join(DEFAULT_RAW_DIR, 'g9-title');
const PAL_JSON = JSON.parse(readFileSync(join(REPO_ROOT, 'assets/ui/title/palette.json'), 'utf8'));
const ALL_COLORS = [...new Set(Object.values(PAL_JSON.groups).flat())];

const SMOKE_COLORS = [...new Set([
  ...PAL_JSON.groups.outline,
  ...PAL_JSON.groups.coast_smoke.slice(0, 4),
  ...PAL_JSON.groups.steel.slice(0, 4),
  ...PAL_JSON.groups.flame,
])];

const SHIP_COLORS = [...new Set([
  ...PAL_JSON.groups.outline,
  ...PAL_JSON.groups.steel,
  ...PAL_JSON.groups.livery_red.slice(0, 3),
  ...PAL_JSON.groups.flame,
  ...PAL_JSON.groups.sea.slice(5),
  ...PAL_JSON.groups.coast_smoke.slice(0, 3),
])];

const BATCH1 = [
  {
    cacheKey: 'hero_scene_v1',
    endpoint: '/generate-image-v2',
    mode: 'async-image',
    body: {
      description: '16-bit 1990s Japanese arcade shoot-em-up title screen pixel art battle panorama, dramatic high oblique aerial view looking down across a burning coastal harbor and dark deep blue ocean, flaming military bunkers piers and industrial oil tanks along a rugged green-and-ochre rocky coastline curving diagonally from upper-left to mid-right, towering billowing dark charcoal smoke plumes lit bright orange and gold from below, two steel grey enemy naval warships burning with white wakes on the dark saturated navy sea below, glowing amber fire reflections on the water, dramatic warm twilight sky above the distant horizon, big readable silhouettes and bold flat colour masses, crisp pixel clusters, sunlit from top-left, no aircraft, no text, no logo, no border, no frame',
      image_size: { width: 480, height: 270 },
      no_background: false,
      target_palette: { colors: ALL_COLORS, max_colors: 45 },
      seed: 9011,
    },
  },
  {
    cacheKey: 'hero_scene_v2',
    endpoint: '/generate-image-v2',
    mode: 'async-image',
    body: {
      description: '16-bit 1990s arcade action pixel art wide title backdrop, high aerial view over a dark deep cobalt sea and a burning island naval base coastline sweeping diagonally across the upper half, blazing orange-gold explosions and thick rising charcoal smoke columns lighting the dark clouds, armored steel battleship and patrol boats trailing white foam wakes on the dark ocean below, lower third calmer dark navy ocean water for menu legibility, bold high-contrast arcade shading with large clean shapes, crisp 1px pixel art clusters, no dithering noise, no airplanes, no text, no borders',
      image_size: { width: 480, height: 270 },
      no_background: false,
      target_palette: { colors: ALL_COLORS, max_colors: 45 },
      seed: 9022,
    },
  },
  {
    cacheKey: 'hero_scene_v3',
    endpoint: '/generate-image-v2',
    mode: 'async-image',
    body: {
      description: '16-bit 1990s arcade shoot-em-up title key art illustration, dramatic diagonal composition: a bold crimson-red single-engine WWII-style propeller fighter plane with white wing stripes banking hard toward the viewer in the upper right, firing a huge bright white-hot orange and gold flamethrower stream diagonally downward across a burning coastal fortress and dark deep blue sea, two smaller wingman propeller planes banking behind it in formation, burning enemy steel naval warships and rising smoke columns on the dark sea below, big heroic silhouettes, crisp clean 16-bit pixel art clusters, top-left lighting, no text, no logo, no frame',
      image_size: { width: 480, height: 270 },
      no_background: false,
      target_palette: { colors: ALL_COLORS, max_colors: 45 },
      seed: 9033,
    },
  },
  {
    cacheKey: 'hero_smoke_v1',
    endpoint: '/generate-image-v2',
    mode: 'async-image',
    body: {
      description: '16-bit arcade pixel art billowing battle smoke plume rising diagonally upward to the right, dark charcoal grey billowing cloud clusters underlit with bright fiery orange and gold embers at the base, bold chunky readable shapes, crisp clean pixel clusters, transparent background',
      image_size: { width: 160, height: 120 },
      no_background: true,
      target_palette: { colors: SMOKE_COLORS, max_colors: 16 },
      seed: 9044,
    },
  },
  {
    cacheKey: 'hero_warship_v1',
    endpoint: '/generate-image-v2',
    mode: 'async-image',
    body: {
      description: '16-bit arcade pixel art military steel naval destroyer battleship seen from high three-quarter aerial angle, angled diagonally, pale gunmetal steel superstructure with dual turrets, bright orange-gold fire burning on the mid deck with rising dark smoke, crisp white foam wake along hull, bold clean pixel clusters, sunlit top-left, transparent background',
      image_size: { width: 144, height: 72 },
      no_background: true,
      target_palette: { colors: SHIP_COLORS, max_colors: 20 },
      seed: 9055,
    },
  },
];

const BATCH_Q1_SMOKE = [
  {
    cacheKey: 'q1_smoke_billow_a',
    endpoint: '/generate-image-v2',
    mode: 'async-image',
    body: {
      description: '16-bit 1990s Japanese arcade pixel art round billowing explosion smoke cloud plume rising upward and slightly right, puffy rounded cumulus-style cloud puffs stacked into a tall compact column, warm sunlit pale steel-grey and cream highlights along the upper-left rounded tops of each puff, deep charcoal and dark slate shadow undersides, warm fiery orange and gold embers glowing inside the bottom base, completely self-contained floating cloud silhouette with clear margin on all four edges, zero tentacles, zero spindly wisps, bold clean pixel clusters, transparent background',
      image_size: { width: 128, height: 112 },
      no_background: true,
      target_palette: { colors: SMOKE_COLORS, max_colors: 16 },
      seed: 8101,
    },
  },
  {
    cacheKey: 'q1_smoke_billow_b',
    endpoint: '/generate-image-v2',
    mode: 'async-image',
    body: {
      description: '16-bit 1990s arcade shoot-em-up pixel art thick puffy battle smoke cloud drifting upward to the left from a burning ship fire, big rounded cauliflower-like smoke billows with crisp warm sunlit upper-left rims in pale grey and ivory, dark charcoal shaded lower bellies, bright orange-amber fire glow at the lower-right base, self-contained silhouette with transparent margin on all edges, no spiky tendrils, no octopus tentacles, chunky readable pixel clusters, transparent background',
      image_size: { width: 128, height: 104 },
      no_background: true,
      target_palette: { colors: SMOKE_COLORS, max_colors: 16 },
      seed: 8102,
    },
  },
];

async function runJobs(jobs, rawDir = RAW_DIR) {
  const b0 = await getBalance();
  console.log(`Starting balance: ${b0.subscription.generations.toFixed(1)} gens (USD: $${b0.credits.usd})`);
  if (b0.subscription.generations < 260) {
    throw new Error(`Safety stop: subscription generations (${b0.subscription.generations}) too low`);
  }
  for (let i = 0; i < jobs.length; i++) {
    const j = jobs[i];
    console.log(`[${i + 1}/${jobs.length}] ${j.cacheKey} (${j.body.image_size.width}x${j.body.image_size.height})...`);
    const meta = await generateCached({
      cacheKey: j.cacheKey,
      endpoint: j.endpoint,
      body: j.body,
      mode: j.mode,
      rawDir,
    });
    console.log(`  -> ${meta.files.length} file(s), usage:`, JSON.stringify(meta.usage));
  }
  const b1 = await getBalance();
  const used = b0.subscription.generations - b1.subscription.generations;
  console.log(`Ending balance: ${b1.subscription.generations.toFixed(1)} gens (used this run: ${used.toFixed(1)} gens, USD: $${b1.credits.usd})`);
}

if (isMain(import.meta.url)) {
  const mode = process.argv[2] || 'batch1';
  if (mode === 'batch1' || mode === 'all') {
    await runJobs(BATCH1);
  } else if (mode === 'q1_smoke') {
    await runJobs(BATCH_Q1_SMOKE, join(DEFAULT_RAW_DIR, 'q1-title'));
  } else {
    console.error(`Unknown batch: ${mode}`);
    process.exit(1);
  }
}
