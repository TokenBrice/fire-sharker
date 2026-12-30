// Phase 1C Terrain Generation — Pass 2:
// Remaining Wang tilesets (grass<->dirt, grass<->tarmac, sand<->grass) linked via reference tiles,
// plus borderless 64x64 patches for deep sea & forest variants, and a 4-frame sea wave animation test.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { readPng, writePng } from '../gfx/png.mjs';
import { generateCached, getBalance, pngFileToApiImage, REPO_ROOT, DEFAULT_RAW_DIR } from './pixellab.mjs';
import { isMain } from '../gfx/cli.mjs';

const pal = JSON.parse(readFileSync(join(REPO_ROOT, 'assets/palettes/classic_s2.json'), 'utf8'));

const SEA_BASE_PATH = join(DEFAULT_RAW_DIR, 'probe_tileset_pro_sea_sand/tile_06.png');
const SAND_BASE_PATH = join(DEFAULT_RAW_DIR, 'probe_tileset_pro_sea_sand/tile_12.png');
const GRASS_BASE_PATH = join(DEFAULT_RAW_DIR, 'tileset_grass_forest_v1/tile_06.png');
const FOREST_BASE_PATH = join(DEFAULT_RAW_DIR, 'tileset_grass_forest_v1/tile_12.png');
const TARMAC_BASE_PATH = join(DEFAULT_RAW_DIR, 'base_tarmac_16_v1/raw_58.png');

const GRASS_COLORS = ['#1a5a2a', '#267a33', '#3c9a3e', '#4f9a3a', '#6cb646', '#8fd05a'];
const DIRT_COLORS = ['#7a5a34', '#9a7446', '#8a7a52', '#c9a56a', '#dfc083'];
const SAND_COLORS = ['#7a5a34', '#9a7446', '#8a7a52', '#c9a56a', '#dfc083', '#f0d9a0'];
const TARMAC_COLORS = [pal.shared.black, '#3a3f48', '#525964', '#6e7682', '#c8ccd2'];
const DEEP_SEA_COLORS = pal.sea.slice(0, 7);
const FOREST_COLORS = [pal.shared.black, '#0c2a16', '#12401f', '#1a5a2a', '#267a33', '#3c9a3e', '#62b84a'];

const uniq = (a) => [...new Set(a)];

function makeTiled32(tile16Path, outPath) {
  const src = readPng(tile16Path);
  const w = src.width * 2, h = src.height * 2;
  const data = new Uint8Array(w * h * 4);
  for (let ty = 0; ty < 2; ty++) {
    for (let tx = 0; tx < 2; tx++) {
      for (let y = 0; y < src.height; y++) {
        const sOff = y * src.width * 4;
        const dOff = ((ty * src.height + y) * w + tx * src.width) * 4;
        data.set(src.data.subarray(sOff, sOff + src.width * 4), dOff);
      }
    }
  }
  writePng(outPath, { width: w, height: h, data });
  return outPath;
}

async function main() {
  const b0 = await getBalance();
  console.log(`Starting Pass 2 balance: ${b0.subscription.generations.toFixed(1)} gens (USD: $${b0.credits.usd})`);
  if (b0.subscription.generations < 220) {
    throw new Error('Safety stop: subscription generations below 220');
  }

  // 1. Grass <-> Dirt Wang tileset
  console.log('[1/6] Generating grass <-> dirt Wang tileset (pro 16x16)...');
  const tsGrassDirt = await generateCached({
    cacheKey: 'tileset_grass_dirt_v1',
    endpoint: '/create-tileset',
    mode: 'tileset',
    body: {
      lower_description: 'top-down 16-bit arcade pixel art sunlit bright green meadow grass with subtle grass tufts',
      upper_description: 'top-down 16-bit arcade pixel art warm packed brown earth dirt road soil with subtle pebbles',
      transition_description: 'organic ragged dirt shoulder edge blending crisply into sunlit meadow grass',
      tile_size: { width: 16, height: 16 },
      mode: 'pro',
      view: 'high top-down',
      transition_size: 0.0,
      roundness: 1.0,
      boundary_amplitude: 0.16,
      boundary_seed: 23,
      lower_reference_image: pngFileToApiImage(GRASS_BASE_PATH),
      target_palette: { colors: uniq([...GRASS_COLORS, ...DIRT_COLORS]) },
      seed: 1301,
    },
  });
  console.log('  -> grass<->dirt tiles:', tsGrassDirt.tiles?.length, 'usage:', JSON.stringify(tsGrassDirt.usage));

  // 2. Grass <-> Tarmac Wang tileset
  console.log('[2/6] Generating grass <-> tarmac Wang tileset (pro 16x16)...');
  const tsGrassTarmac = await generateCached({
    cacheKey: 'tileset_grass_tarmac_v1',
    endpoint: '/create-tileset',
    mode: 'tileset',
    body: {
      lower_description: 'top-down 16-bit arcade pixel art sunlit bright green meadow grass with subtle grass tufts',
      upper_description: 'top-down 16-bit arcade pixel art flat slate-grey military airfield asphalt tarmac slab',
      transition_description: 'crisp concrete curb shoulder separating straight slate-grey tarmac from bright green grass',
      tile_size: { width: 16, height: 16 },
      mode: 'pro',
      view: 'high top-down',
      transition_size: 0.0,
      roundness: 0.2,
      boundary_amplitude: 0.0,
      lower_reference_image: pngFileToApiImage(GRASS_BASE_PATH),
      upper_reference_image: pngFileToApiImage(TARMAC_BASE_PATH),
      target_palette: { colors: uniq([...GRASS_COLORS, ...TARMAC_COLORS]) },
      seed: 1302,
    },
  });
  console.log('  -> grass<->tarmac tiles:', tsGrassTarmac.tiles?.length, 'usage:', JSON.stringify(tsGrassTarmac.usage));

  // 3. Sand <-> Grass Wang tileset (links beach to inland grass cleanly!)
  console.log('[3/6] Generating sand <-> grass Wang tileset (pro 16x16)...');
  const tsSandGrass = await generateCached({
    cacheKey: 'tileset_sand_grass_v1',
    endpoint: '/create-tileset',
    mode: 'tileset',
    body: {
      lower_description: 'top-down 16-bit arcade pixel art warm sunlit golden sand beach with subtle wind ripples',
      upper_description: 'top-down 16-bit arcade pixel art sunlit bright green meadow grass with subtle grass tufts',
      transition_description: 'tufted grassy dune bank meeting sunlit coastal sand beach',
      tile_size: { width: 16, height: 16 },
      mode: 'pro',
      view: 'high top-down',
      transition_size: 0.0,
      roundness: 1.0,
      boundary_amplitude: 0.16,
      boundary_seed: 31,
      lower_reference_image: pngFileToApiImage(SAND_BASE_PATH),
      upper_reference_image: pngFileToApiImage(GRASS_BASE_PATH),
      target_palette: { colors: uniq([...SAND_COLORS, ...GRASS_COLORS]) },
      seed: 1303,
    },
  });
  console.log('  -> sand<->grass tiles:', tsSandGrass.tiles?.length, 'usage:', JSON.stringify(tsSandGrass.usage));

  // 4. Continuous 64x64 deep sea patch (slice 4 borderless 16x16 variants)
  console.log('[4/6] Generating 64x64 continuous deep sea patch...');
  const seaPatch = await generateCached({
    cacheKey: 'patch_deep_sea_64_v1',
    endpoint: '/generate-image-v2',
    mode: 'async-image',
    body: {
      description: 'continuous seamless top-down 16-bit arcade pixel art deep cobalt ocean surface filled edge-to-edge with crisp diagonal wave strokes sloping top-left to bottom-right, bright cyan wave glints, consistent uniform water texture across entire canvas, no frame, no borders',
      image_size: { width: 64, height: 64 },
      no_background: false,
      style_image: {
        image: pngFileToApiImage(SEA_BASE_PATH),
        size: { width: 16, height: 16 },
      },
      style_options: { color_palette: false, outline: true, detail: true, shading: true },
      target_palette: { colors: DEEP_SEA_COLORS },
      seed: 1304,
    },
  });
  console.log('  -> deep sea 64x64 count:', seaPatch.files?.length, 'usage:', JSON.stringify(seaPatch.usage));

  // 5. Continuous 64x64 dense forest canopy patch (slice 4 borderless 16x16 variants)
  console.log('[5/6] Generating 64x64 continuous forest canopy patch...');
  const forestPatch = await generateCached({
    cacheKey: 'patch_forest_64_v1',
    endpoint: '/generate-image-v2',
    mode: 'async-image',
    body: {
      description: 'continuous seamless top-down 16-bit arcade pixel art dense tropical forest canopy filled edge-to-edge with overlapping lumpy rounded treetop leaf clusters, deep dark green crevices and sunlit top-left crown highlights, uniform canopy texture across entire canvas, no grass gaps, no borders',
      image_size: { width: 64, height: 64 },
      no_background: false,
      style_image: {
        image: pngFileToApiImage(FOREST_BASE_PATH),
        size: { width: 16, height: 16 },
      },
      style_options: { color_palette: false, outline: true, detail: true, shading: true },
      target_palette: { colors: FOREST_COLORS },
      seed: 1305,
    },
  });
  console.log('  -> forest 64x64 count:', forestPatch.files?.length, 'usage:', JSON.stringify(forestPatch.usage));

  // 6. Sea wave 4-frame animation test (animate-with-text-v3 on 32x32 tiled deep sea)
  console.log('[6/6] Testing 4-frame deep sea animation (animate-with-text-v3)...');
  const sea32Path = makeTiled32(SEA_BASE_PATH, join(DEFAULT_RAW_DIR, 'sea_32_input.png'));
  const seaAnim = await generateCached({
    cacheKey: 'anim_sea_waves_v1',
    endpoint: '/animate-with-text-v3',
    mode: 'async-image',
    body: {
      first_frame: pngFileToApiImage(sea32Path),
      action: 'ocean wave ripples gently shimmering and drifting diagonally down-right in a smooth seamless 4-frame water loop, keeping identical deep cobalt blue palette',
      frame_count: 4,
      no_background: false,
      seed: 1306,
    },
  });
  console.log('  -> sea anim frames:', seaAnim.files?.length, 'usage:', JSON.stringify(seaAnim.usage));

  const b1 = await getBalance();
  console.log(`Finished Pass 2. Balance: ${b1.subscription.generations.toFixed(1)} gens (spent ${(b0.subscription.generations - b1.subscription.generations).toFixed(1)} gens, USD: $${b1.credits.usd})`);
}

if (isMain(import.meta.url, {})) {
  main().catch((err) => {
    console.error(err.message);
    process.exit(1);
  });
}
