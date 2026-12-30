// Phase 1C Terrain Generation — Pass 1:
// Generates core base tile candidate sheets and the grass<->forest Wang tileset.
// All responses are cached under agents/graphics-review/phase1/p1c/raw/.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { generateCached, getBalance, REPO_ROOT } from './pixellab.mjs';
import { isMain } from '../gfx/cli.mjs';

const pal = JSON.parse(readFileSync(join(REPO_ROOT, 'assets/palettes/classic_s2.json'), 'utf8'));

const SEA_COLORS = pal.sea;
const DEEP_SEA_COLORS = pal.sea.slice(0, 7); // #0a1a4a .. #63a0e8
const VEG_COLORS = [pal.shared.black, ...pal.vegetation];
const FOREST_COLORS = [pal.shared.black, '#0c2a16', '#12401f', '#1a5a2a', '#267a33', '#3c9a3e', '#62b84a'];
const GRASS_COLORS = ['#1a5a2a', '#267a33', '#3c9a3e', '#4f9a3a', '#6cb646', '#8fd05a'];
const DIRT_COLORS = ['#7a5a34', '#9a7446', '#8a7a52', '#c9a56a'];
const TARMAC_COLORS = [pal.shared.black, '#3a3f48', '#525964', '#6e7682', '#c8ccd2', '#dfc083'];
const HARBOUR_COLORS = [pal.shared.black, '#7a5a34', '#9a7446', '#c9a56a', '#3a3f48', '#525964', '#6e7682', '#c8ccd2'];

async function main() {
  const b0 = await getBalance();
  console.log(`Starting balance: ${b0.subscription.generations.toFixed(1)} gens (USD: $${b0.credits.usd})`);
  if (b0.subscription.generations < 200) {
    throw new Error('Safety stop: subscription generations below 200');
  }

  // 1. Grass <-> Forest Wang tileset (Pro, 16x16)
  console.log('[1/7] Generating grass <-> forest Wang tileset (pro 16x16)...');
  const tsGrassForest = await generateCached({
    cacheKey: 'tileset_grass_forest_v1',
    endpoint: '/create-tileset',
    mode: 'tileset',
    body: {
      lower_description: 'top-down 16-bit arcade pixel art sunlit bright green meadow grass with subtle tuft clusters, crisp flat colour masses, top-left lighting',
      upper_description: 'top-down 16-bit arcade pixel art dense dark green forest tree canopy made of round lumpy overlapping leaf clusters, deep dark shadow gaps, sunlit top-left leaf highlights',
      transition_description: 'irregular scalloped leafy tree canopy border casting crisp dark drop shadow to lower-right onto bright grass',
      tile_size: { width: 16, height: 16 },
      mode: 'pro',
      view: 'high top-down',
      transition_size: 0.25,
      roundness: 1.2,
      boundary_amplitude: 0.22,
      boundary_seed: 19,
      target_palette: { colors: VEG_COLORS },
      seed: 1101,
    },
  });
  console.log('  -> grass<->forest tiles:', tsGrassForest.tiles?.length, 'usage:', JSON.stringify(tsGrassForest.usage));

  // 2. Deep sea base variants (Pro generate-image-v2 16x16 -> many candidates to pick 4 best)
  console.log('[2/7] Generating deep sea 16x16 candidates...');
  const seaBase = await generateCached({
    cacheKey: 'base_deep_sea_16_v1',
    endpoint: '/generate-image-v2',
    mode: 'async-image',
    body: {
      description: 'seamless tileable top-down 16-bit arcade pixel art deep cobalt blue ocean water texture with crisp parallel diagonal wave strokes sloping top-left to bottom-right, bold limited blue palette, bright cyan wave glint tips, no borders, no objects, pure water tile',
      image_size: { width: 16, height: 16 },
      no_background: false,
      target_palette: { colors: DEEP_SEA_COLORS },
      seed: 1201,
    },
  });
  console.log('  -> deep sea candidates:', seaBase.files?.length, 'usage:', JSON.stringify(seaBase.usage));

  // 3. Shallow surf base tile candidates (16x16)
  console.log('[3/7] Generating shallow surf 16x16 candidates...');
  const surfBase = await generateCached({
    cacheKey: 'base_shallow_surf_16_v1',
    endpoint: '/generate-image-v2',
    mode: 'async-image',
    body: {
      description: 'seamless tileable top-down 16-bit arcade pixel art bright turquoise shallow coastal ocean water with crisp white sea foam ripples and sunlit wave crests, limited blue and white palette, no borders, no land, pure shallow water tile',
      image_size: { width: 16, height: 16 },
      no_background: false,
      target_palette: { colors: SEA_COLORS },
      seed: 1202,
    },
  });
  console.log('  -> shallow surf candidates:', surfBase.files?.length, 'usage:', JSON.stringify(surfBase.usage));

  // 4. Forest canopy variants (16x16)
  console.log('[4/7] Generating forest canopy 16x16 candidates...');
  const forestBase = await generateCached({
    cacheKey: 'base_forest_16_v1',
    endpoint: '/generate-image-v2',
    mode: 'async-image',
    body: {
      description: 'seamless tileable top-down 16-bit arcade pixel art dense tropical forest canopy with lumpy rounded treetop leaf clusters, deep dark green shadows in lower-right crevices, bright sunlit green leaf highlights on top-left crowns, limited green palette, no borders',
      image_size: { width: 16, height: 16 },
      no_background: false,
      target_palette: { colors: FOREST_COLORS },
      seed: 1203,
    },
  });
  console.log('  -> forest candidates:', forestBase.files?.length, 'usage:', JSON.stringify(forestBase.usage));

  // 5. Grass variants (16x16)
  console.log('[5/7] Generating grass 16x16 candidates...');
  const grassBase = await generateCached({
    cacheKey: 'base_grass_16_v1',
    endpoint: '/generate-image-v2',
    mode: 'async-image',
    body: {
      description: 'seamless tileable top-down 16-bit arcade pixel art sunlit bright green meadow grass ground tile with sparse small grass blade clusters, clean flat colour masses, limited green palette, no borders, no flowers',
      image_size: { width: 16, height: 16 },
      no_background: false,
      target_palette: { colors: GRASS_COLORS },
      seed: 1204,
    },
  });
  console.log('  -> grass candidates:', grassBase.files?.length, 'usage:', JSON.stringify(grassBase.usage));

  // 6. Tarmac / runway with markings (16x16)
  console.log('[6/7] Generating tarmac/runway 16x16 candidates...');
  const tarmacBase = await generateCached({
    cacheKey: 'base_tarmac_16_v1',
    endpoint: '/generate-image-v2',
    mode: 'async-image',
    body: {
      description: 'seamless tileable top-down 16-bit arcade pixel art military airfield asphalt runway concrete slab tile with crisp painted white dashed centerline runway markings, clean slate grey surface with subtle expansion joints, no borders',
      image_size: { width: 16, height: 16 },
      no_background: false,
      target_palette: { colors: TARMAC_COLORS },
      seed: 1205,
    },
  });
  console.log('  -> tarmac candidates:', tarmacBase.files?.length, 'usage:', JSON.stringify(tarmacBase.usage));

  // 7. Harbour concrete & wooden pier planks (16x16)
  console.log('[7/7] Generating harbour concrete & wooden pier planks 16x16 candidates...');
  const harbourBase = await generateCached({
    cacheKey: 'base_harbour_pier_16_v1',
    endpoint: '/generate-image-v2',
    mode: 'async-image',
    body: {
      description: 'seamless tileable top-down 16-bit arcade pixel art wooden harbour pier planks and concrete dock apron tiles, horizontal weathered timber deck boards with dark nail seams and clean grey harbour concrete slabs, sunlit top-left lighting, no borders',
      image_size: { width: 16, height: 16 },
      no_background: false,
      target_palette: { colors: HARBOUR_COLORS },
      seed: 1206,
    },
  });
  console.log('  -> harbour/pier candidates:', harbourBase.files?.length, 'usage:', JSON.stringify(harbourBase.usage));

  const b1 = await getBalance();
  console.log(`Finished Pass 1. Balance: ${b1.subscription.generations.toFixed(1)} gens (spent ${(b0.subscription.generations - b1.subscription.generations).toFixed(1)} gens, USD: $${b1.credits.usd})`);
}

if (isMain(import.meta.url, {})) {
  main().catch((err) => {
    console.error(err.message);
    process.exit(1);
  });
}
