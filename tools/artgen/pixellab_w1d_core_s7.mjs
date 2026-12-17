#!/usr/bin/env node
// Lane W1D — Core Sector 7 ("Volcanic Caldera") PixelLab terrain & pressure_vault arena builder.
//
// Modes:
//   --generate [--only k1,k2]   Run cached PixelLab API calls into agents/pixellab-upgrade/w1d/
//                               (enforces 260-gen hard cap & MIN_LEFT=50 subscription floor before
//                               every uncached call) and emit labeled 2x/4x candidate contact sheets.
//   --curate                    Read selected candidates from agents/pixellab-upgrade/w1d/, run
//                               deterministic cleanup / OKLab palette-lock / seam repair / de-dither,
//                               and write committed 1x sources under assets/tiles/sources/ and
//                               assets/tiles/core_s7/sources/.
//   --build (default)           Read ONLY committed 1x PNGs from assets/tiles/sources/pl_core_s7_*.png
//                               and assets/tiles/core_s7/sources/*.png (ZERO dependency on agents/ or
//                               the PixelLab API) and emit assets/tiles/core_s7/{kit.{png,json},
//                               stamps.{png,json},magma_variants.png}.
//   --check                     Verify --build outputs are byte-identical to committed files.
//   --preview <dir>             Also emit scaled visual inspection sheets into <dir>.
//
// Credentials: NEVER reads or prints .env.local; delegates strictly to ./pixellab.mjs.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { encodePng, readPng, scaleNearest, writePng } from '../gfx/png.mjs';
import {
  analyzeImage,
  buildPaletteEntries,
  cleanImage,
  hexToRgb,
  measureSeamError,
  oklabDistSq,
  quantiseToPalette,
  removeOrphanPixels,
  repairTileSeams,
  rgbToHsv,
  rgbToOklab,
} from './clean.mjs';
import { REPO_ROOT, generateCached, getBalance, pngFileToApiImage } from './pixellab.mjs';

export const LANE_ID = 'w1d';
export const RAW_DIR = join(REPO_ROOT, 'agents', 'pixellab-upgrade', LANE_ID);
export const SHEETS_DIR = join(RAW_DIR, 'sheets');
export const LANE_BUDGET = 260; // 200 base + 60 reroll hard cap
export const MIN_LEFT = 50;     // leave >= 50 subscription gens so $10 USD credit is never touched

const SOURCES_DIR = join(REPO_ROOT, 'assets', 'tiles', 'sources');
const S7_DIR = join(REPO_ROOT, 'assets', 'tiles', 'core_s7');
const S7_SOURCES_DIR = join(S7_DIR, 'sources');
const PAL = JSON.parse(readFileSync(join(REPO_ROOT, 'assets', 'palettes', 'core_s7.json'), 'utf8'));

const K = PAL.shared.black;
const SEA = PAL.sea;       // 0:SH, 1..6:D0..D5, 7..9:H0..H2, 10..11:F0..F1
const B = PAL.basalt;      // 0..7: cool violet-grey basalt/ash/obsidian; 8..14: warm rust-brown scoria/tuff
const M = PAL.steel;       // 0..7: blue-slate armor steel; 8..12: copper/dry-ember; 13..14: coolant teal
const uniq = (a) => [...new Set(a)];
const T = 16;

// Strict sub-palettes (SOLID assets MUST NEVER include any SEA color!)
const PALS = {
  // Wang transition sets (100% solid codes)
  wang_basalt_lava_shore: uniq([K, B[0], B[1], B[2], B[3], B[4], B[5], B[8], B[9], B[10], B[11], M[8], M[9], M[10]]),
  wang_basalt_ash_field: uniq([K, B[0], B[1], B[2], B[3], B[4], B[5], B[6], B[8], B[9]]),
  wang_basalt_scoria_ridge: uniq([K, B[0], B[1], B[2], B[3], B[4], B[8], B[9], B[10], B[11], B[12], B[13], M[8], M[9]]),
  wang_basalt_obsidian: uniq([K, B[0], B[1], B[2], B[3], B[4], B[5], M[0], M[1], M[2], M[3]]),

  // 64x64 seamless patches
  patch_basalt: uniq([K, B[0], B[1], B[2], B[3], B[4], B[5]]),
  patch_ash: uniq([K, B[1], B[2], B[3], B[4], B[5], B[6], B[8], B[9]]),
  patch_scoria: uniq([K, B[0], B[2], B[3], B[8], B[9], B[10], B[11], B[12], M[8]]),
  patch_magma: uniq(SEA.slice(1, 7)), // D0..D5 only (animated sea/magma pattern)

  // Volcanic craters (100% solid codes; restrained ember via M[8..11])
  crater_0: uniq([K, B[0], B[1], B[2], B[3], B[4], B[5], B[6], B[8], B[9], B[10], B[11], M[8], M[9], M[10]]),
  crater_1: uniq([K, B[0], B[1], B[2], B[3], B[4], B[5], B[8], B[9], B[10], B[11], B[12], M[8], M[9], M[10], M[11]]),
  crater_2: uniq([K, B[0], B[1], B[2], B[3], B[4], B[5], B[8], B[9], M[0], M[1], M[2], M[3]]),
  crater_3: uniq([K, B[0], B[1], B[2], B[3], B[4], B[5], B[8], B[9], B[10], B[11], M[8], M[9], M[10]]),

  // pressure_vault boss-arena plates (100% solid codes — NEVER sea codes!)
  arena_grate: uniq([K, B[0], B[1], B[8], B[9], M[0], M[1], M[2], M[3], M[4], M[8], M[9], M[10], M[11]]),
  arena_turbine: uniq([K, B[0], B[1], M[0], M[1], M[2], M[3], M[4], M[5], M[8], M[9], M[10], M[12], M[13], M[14]]),
  arena_scorch: uniq([K, B[0], B[1], B[2], B[3], B[8], B[9], M[0], M[1], M[2], M[3], M[4], M[5], M[8], M[9]]),
  arena_vent: uniq([K, B[0], B[1], M[0], M[1], M[2], M[3], M[4], M[5], M[8], M[9], M[10], M[13], M[14]]),
};

const SEA_HEX_SET = new Set(SEA.map((h) => h.toLowerCase()));
const ALL_PAL_HEX = new Set([K, ...SEA, ...B, ...M].map((h) => h.toLowerCase()));

// ── Reference 16x16 tiles for coherent Wang transition anchoring ──────────────────────────────────────────────────

function makeRefTile(fillHex, accents = []) {
  const data = new Uint8Array(T * T * 4);
  const fill = hexToRgb(fillHex);
  for (let i = 0; i < 256; i++) data.set([...fill, 255], i * 4);
  for (const [x, y, hex] of accents) data.set([...hexToRgb(hex), 255], (y * T + x) * 4);
  return { width: T, height: T, data };
}

function writeRefs() {
  mkdirSync(RAW_DIR, { recursive: true });
  // Canonical dark violet-grey basalt body (B[2] #3b3640 with subtle B[3]/B[1] fracture facets)
  writePng(join(RAW_DIR, 'ref_basalt16.png'), makeRefTile(B[2], [
    [2, 2, B[3]], [3, 2, B[3]], [4, 2, B[3]], [5, 2, B[3]],
    [2, 3, B[3]], [3, 3, B[1]], [4, 3, B[1]], [5, 3, B[1]],
    [10, 4, B[1]], [11, 4, B[1]], [11, 5, B[1]], [12, 5, B[0]],
    [1, 10, B[1]], [2, 10, B[1]], [3, 10, B[0]], [4, 11, B[0]],
    [8, 11, B[3]], [9, 11, B[3]], [10, 11, B[3]], [9, 12, B[4]], [10, 12, B[3]],
    [11, 12, B[1]], [12, 12, B[1]],
  ]));
  // Scorched dark volcanic crust shelf (B[8] #2e1e24 with B[9]/M[8] crust seams)
  writePng(join(RAW_DIR, 'ref_shore_crust16.png'), makeRefTile(B[8], [
    [1, 3, B[9]], [2, 3, B[9]], [3, 4, B[10]], [4, 4, B[9]],
    [6, 1, B[0]], [6, 2, B[0]], [7, 2, K], [8, 3, B[0]],
    [10, 9, M[8]], [11, 9, M[9]], [12, 9, M[8]], [12, 10, B[9]],
    [2, 12, B[0]], [3, 12, B[0]], [4, 13, K],
  ]));
  // Dusty warm-grey volcanic ash flat (B[4] #60545a with subtle B[5]/B[3] drifts)
  writePng(join(RAW_DIR, 'ref_ash16.png'), makeRefTile(B[4], [
    [2, 4, B[5]], [3, 4, B[5]], [4, 4, B[5]], [5, 4, B[5]],
    [3, 5, B[3]], [4, 5, B[3]], [5, 5, B[3]],
    [9, 10, B[5]], [10, 10, B[5]], [11, 10, B[5]],
    [10, 11, B[3]], [11, 11, B[3]],
  ]));
  // Rust-brown scoria ridge (B[10] #5f3b33 with B[11]/B[9]/B[8] rough clinker)
  writePng(join(RAW_DIR, 'ref_scoria16.png'), makeRefTile(B[10], [
    [1, 2, B[11]], [2, 2, B[11]], [3, 2, B[12]], [3, 3, B[9]], [4, 3, B[8]],
    [8, 6, B[9]], [9, 6, B[8]], [10, 6, B[9]], [9, 7, B[8]],
    [4, 11, B[11]], [5, 11, B[12]], [6, 11, B[11]], [5, 12, B[9]],
    [12, 13, B[8]], [13, 13, B[9]],
  ]));
  // Glossy dark blue-violet obsidian (B[0] #191724 with M[0]/M[1]/B[1] glass sheen)
  writePng(join(RAW_DIR, 'ref_obsidian16.png'), makeRefTile(B[0], [
    [2, 2, M[1]], [3, 2, M[2]], [4, 2, M[1]], [3, 3, M[0]],
    [8, 5, K], [9, 5, K], [9, 6, K], [10, 6, M[0]],
    [4, 10, M[1]], [5, 10, M[1]], [6, 11, B[1]], [7, 11, K],
    [11, 12, M[2]], [12, 12, M[1]],
  ]));
}

function refImg(name) {
  return pngFileToApiImage(join(RAW_DIR, name));
}

// ── PixelLab job definitions (200 base gens; append rerolls below only if needed) ─────────────────────────────────

const BASALT_DESC =
  'pure orthographic top-down 16-bit Toaplan arcade pixel art dark violet-grey volcanic basalt bedrock floor, fractured matte charcoal-slate stone slabs with crisp angular facets and subtle dark cooling cracks, calm flat color masses, top-left 45-degree key light, no dithering, no noise';

function wangJob(pair, lower, upper, transition, colors, seed, opts = {}) {
  return {
    cacheKey: `w1d_wang_${pair}`,
    kind: 'wang',
    pair,
    endpoint: '/create-tileset',
    mode: 'tileset',
    cost: 15,
    makeBody: () => ({
      lower_description: lower,
      upper_description: upper,
      transition_description: transition,
      tile_size: { width: 16, height: 16 },
      mode: 'pro',
      view: 'high top-down',
      transition_size: opts.transition_size ?? 0.25,
      roundness: opts.roundness ?? 0.9,
      boundary_amplitude: opts.boundary_amplitude ?? 0.22,
      boundary_seed: seed % 97,
      ...(opts.lowerRef ? { lower_reference_image: refImg(opts.lowerRef) } : {}),
      ...(opts.upperRef ? { upper_reference_image: refImg(opts.upperRef) } : {}),
      target_palette: { colors: uniq(colors) },
      seed,
    }),
  };
}

function imageJob(cacheKey, kind, description, w, h, colors, seed, noBackground = false) {
  return {
    cacheKey,
    kind,
    endpoint: '/generate-image-v2',
    mode: 'async-image',
    cost: 10,
    makeBody: () => ({
      description,
      image_size: { width: w, height: h },
      no_background: noBackground,
      target_palette: { colors: uniq(colors), max_colors: Math.min(16, uniq(colors).length) },
      seed,
    }),
  };
}

export const JOBS = [
  // 1. 4 Pro 16x16 Wang transition sets (4 x 15 = 60 gens)
  wangJob(
    'basalt_lava_shore',
    'pure orthographic top-down 16-bit arcade pixel art scorched dark maroon-charcoal volcanic slag crust shelf bordering lava, rough baked soot-brown crust with tiny dull dark-rust crevices, very dark calm flat masses, no bright orange, no dithering',
    BASALT_DESC,
    'jagged stepped volcanic basalt cliff lip rising above dark scorched maroon-brown volcanic slag crust shelf: crisp shadowed dark undercut and hard shadow along the lower-right, subtle warm-lit weathered rock rim on the top-left, bold chunky pixel clusters, no checkerboard dither',
    PALS.wang_basalt_lava_shore,
    7701,
    { lowerRef: 'ref_shore_crust16.png', upperRef: 'ref_basalt16.png', roundness: 0.75, boundary_amplitude: 0.26 },
  ),
  wangJob(
    'basalt_ash_field',
    BASALT_DESC,
    'top-down 16-bit arcade pixel art compact dusty warm-grey volcanic ash and fine cinder field, calm wind-drifted ash-taupe surface with subtle soft ripples and a few scattered dark basalt pebbles, bold flat colour masses, no white patches',
    'irregular wind-blown dusty volcanic ash drift overlapping fractured dark violet-grey basalt rock with crisp organic stepped border and tiny shadowed basalt cracks peeking through, bold 16-bit arcade pixel clusters',
    PALS.wang_basalt_ash_field,
    7702,
    { lowerRef: 'ref_basalt16.png', roundness: 1.0, boundary_amplitude: 0.24 },
  ),
  wangJob(
    'basalt_scoria_ridge',
    BASALT_DESC,
    'top-down 16-bit arcade pixel art jagged rust-brown volcanic scoria rock and eroded terracotta-umber clinker ridge, chunky angular volcanic tuff crags with crisp top-left sunlit facets and deep dark maroon-brown crevices, flat colour masses',
    'steep angular rust-brown scoria ridge rising above dark violet-grey volcanic basalt bedrock: sunlit warm umber-rust rim on the top-left, rough dark undercut cliff face and hard dark cast shadow falling to the lower-right, bold chunky 16-bit pixel art',
    PALS.wang_basalt_scoria_ridge,
    7703,
    { lowerRef: 'ref_basalt16.png', roundness: 0.8, boundary_amplitude: 0.24 },
  ),
  wangJob(
    'basalt_obsidian',
    BASALT_DESC,
    'top-down 16-bit arcade pixel art sleek dark blue-black volcanic obsidian glass bedrock, broad deep indigo-charcoal fractured volcanic glass slabs with crisp cool slate-blue conchoidal facet highlights and deep black cleavage crevices, flat colour masses',
    'sharp cleaved dark glassy obsidian shelf emerging from matte violet-grey volcanic basalt: thin cool slate-blue glossy bevel along the top-left rim, dark fractured step face and hard dark shadow on the lower-right, bold chunky 16-bit pixel art',
    PALS.wang_basalt_obsidian,
    7704,
    { lowerRef: 'ref_basalt16.png', roundness: 0.75, boundary_amplitude: 0.24 },
  ),

  // 2. 6 seamless 64x64 organic patches (6 x 10 = 60 gens)
  imageJob(
    'w1d_patch_basalt_0',
    'patch',
    'pure orthographic 90-degree top-down 16-bit Toaplan arcade pixel art dark violet-grey volcanic basalt plateau surface, broad fractured matte charcoal-slate basalt slabs with crisp irregular dark cooling cracks and subtle top-left lit facets, calm readable game floor, bold flat pixel clusters, no dithering, no border, no objects',
    64, 64, PALS.patch_basalt, 7711, false,
  ),
  imageJob(
    'w1d_patch_basalt_1',
    'patch',
    'seamless tileable top-down 16-bit arcade pixel art weathered stratified dark volcanic basalt bedrock, rich overlapping charcoal-violet stepped rock ledges and angular stone slabs with layered 3-tone shading, deep black shadow crevices and sunlit warm-grey top-left bevels, full-bleed edge-to-edge ground texture, no outer frame, no border',
    64, 64, PALS.patch_basalt, 7712, false,
  ),
  imageJob(
    'w1d_patch_ash_0',
    'patch',
    'seamless tileable top-down 16-bit arcade pixel art calm dusty warm-grey volcanic ash and compacted cinder desert floor sculpted into broad gentle diagonal wind-blown drifts, smooth muted taupe crests, soft slate-shadowed troughs and sparse small dark basalt stones, calm low-noise arcade ground texture, flat pixel clusters, no outer frame, no border',
    64, 64, PALS.patch_ash, 7713, false,
  ),
  imageJob(
    'w1d_patch_ash_1',
    'patch',
    'seamless tileable top-down 16-bit arcade pixel art dark rust-brown volcanic scoria scree and rough eroded terracotta-umber clinker boulders, chunky angular volcanic rock fragments with crisp top-left sunlit rust edges and deep dark maroon crevices, rich 16-bit arcade shading, clean flat pixel clusters, full-bleed edge-to-edge texture, no outer frame, no border',
    64, 64, PALS.patch_scoria, 7714, false,
  ),
  imageJob(
    'w1d_patch_magma_0',
    'patch',
    'seamless tileable 16-bit arcade pixel art texture seen straight from above: sluggish cooled volcanic magma river flowing diagonally, large chunky jagged angular dark charcoal-plum cooled basalt crust slabs covering over half the surface, separated by deep crimson-red magma channels with crisp narrow glowing amber-orange core fissures, bold flat pixel clusters, no thin spiderweb curls, no outer frame, no border',
    64, 64, PALS.patch_magma, 7715, false,
  ),
  imageJob(
    'w1d_patch_magma_1',
    'patch',
    'seamless tileable 16-bit arcade pixel art texture seen straight from above: dark cooled obsidian magma crust with elongated broken angular dark-black basalt rafts drifting amid deep maroon-crimson slag and restrained branching glowing orange-red ember cracks, heavy dark crust masses, bold crisp pixel clusters, no wormy noise, no outer frame, no border',
    64, 64, PALS.patch_magma, 7716, false,
  ),

  imageJob(
    'w1d_patch_basalt_0_r2',
    'patch',
    'seamless tileable top-down 16-bit arcade pixel art calm dark violet-grey volcanic basalt bedrock floor, broad flat weathered charcoal-slate stone slabs separated by fine irregular dark cooling fractures and subtle matte 3-tone shading, low-contrast readable shooter background ground mostly dark muted plum-grey, flat pixel clusters, full-bleed edge-to-edge texture, no round island, no pebbles, no outer frame, no border',
    64, 64, uniq([K, B[0], B[1], B[2], B[3], B[4]]), 7741, false,
  ),
  // 3. 4 distinct volcanic craters (4 x 10-15 = 45 gens, 48-72 px, no_background: true)
  {
    ...imageJob(
      'w1d_crater_0',
      'crater',
      'strictly overhead 90-degree top-down 16-bit arcade pixel art single large asymmetric jagged volcanic caldera crater, irregular fractured dark violet-grey basalt rim with muted top-left sunlit rocky ridges and deep dark shadow on lower-right, stepped sunken rough cliff inner wall, deep black-obsidian collapsed pit floor with one tiny restrained dull dark-ember crack, not a smooth circle, not side-view, isolated on transparent background, rich layered 16-bit shading, bold chunky pixel clusters',
      72, 72, PALS.crater_0, 7721, true,
    ),
    cost: 15,
  },
  imageJob(
    'w1d_crater_1',
    'crater',
    'strictly overhead 90-degree top-down 16-bit arcade pixel art single angular breached volcanic fissure-vent crater, jagged rust-brown scoria and dark charcoal basalt rim broken into sharp ridges, deep sunken dark maroon pit threaded with restrained thin dull rust-orange glowing ember veins, top-left key light, asymmetric natural shape, not a round cartoon cone, not isometric, isolated on transparent background, rich 16-bit pixel art, bold flat clusters',
    64, 64, PALS.crater_1, 7722, true,
  ),
  imageJob(
    'w1d_crater_2',
    'crater',
    'strictly overhead 90-degree top-down 16-bit arcade pixel art single cooled dark volcanic obsidian collapse pit crater, jagged irregular stepped charcoal-basalt rim surrounding a deep dark blue-black glossy fractured obsidian basin with crisp cool slate-blue inner ledges, top-left 45-degree lighting, completely cooled with no orange lava, asymmetric rocky silhouette, not side-view, isolated on transparent background, bold chunky 16-bit pixel clusters',
    56, 56, PALS.crater_2, 7723, true,
  ),
  imageJob(
    'w1d_crater_3',
    'crater',
    'strictly overhead 90-degree top-down 16-bit arcade pixel art single compact eroded volcanic cinder vent crater, notched asymmetric dark basalt and umber-scoria rocky rim, deep shadowed dark soot throat with a tiny faint dull rust-ember slit at the bottom, top-left 45-degree lighting, not isometric, isolated on transparent background, rich 16-bit shading, bold flat pixel clusters',
    48, 48, PALS.crater_3, 7724, true,
  ),

  // 4. 4 pressure_vault boss-arena floor plates (4 x 10 = 40 gens, 64-96 px)
  imageJob(
    'w1d_arena_grate',
    'arena',
    'strictly overhead 90-degree top-down 16-bit Toaplan military arcade pixel art heavy industrial magma floor grate deck plate, thick dark blue-slate steel riveted cross-bars and heavy bolted outer iron grating over a very dark shadowed sub-floor pit with restrained dull dark-rust and muted burnt-copper ember glow peeking strictly through narrow recessed slots, mostly dark and calm for arcade combat readability, rich metallic shading, bold flat pixel clusters, no bright yellow',
    64, 64, PALS.arena_grate, 7731, false,
  ),
  imageJob(
    'w1d_arena_turbine',
    'arena',
    'strictly overhead 90-degree top-down 16-bit Toaplan military arcade pixel art monumental circular recessed geothermal turbine ring centerpiece, heavy bolted dark blue-slate steel octagonal armored outer collar with muted bronze-copper ring trim and tiny dark teal coolant vents, deep dark shadowed circular pit containing thick angled dark gunmetal turbine blades around a sturdy dark riveted hub, top-left 45-degree key light, dark calm interior for bullet readability, no side-view, isolated on transparent background, crisp metallic 16-bit shading',
    96, 96, PALS.arena_turbine, 7732, true,
  ),
  imageJob(
    'w1d_arena_scorch',
    'arena',
    'seamless tileable strictly overhead 90-degree top-down 16-bit Toaplan military arcade pixel art heavy dark blue-slate armored foundry vault floor plate, large beveled bolted gunmetal steel deck panels stained with dark volcanic soot, subtle cooled rust-brown slag crust patches, and fine heat-scorch weathering, dark calm low-contrast combat floor, top-left 45-degree bevel light, bold flat pixel clusters, full-bleed edge-to-edge texture, no outer border',
    64, 64, PALS.arena_scorch, 7733, false,
  ),
  imageJob(
    'w1d_arena_vent',
    'arena',
    'strictly overhead 90-degree top-down 16-bit Toaplan military arcade pixel art flush recessed armored thermal intake vent floor plate, heavy bolted dark blue-slate gunmetal steel rectangular frame with thick parallel dark angled louver slats over a deep black shadowed ventilation duct, muted bronze-copper corner clamps and a subtle narrow dark teal coolant pipe stripe along one side, top-left 45-degree key light, dark calm combat surface, no side-view, crisp metallic 16-bit shading',
    64, 64, PALS.arena_vent, 7734, false,
  ),
];

// ── Curated candidate selection (updated AFTER visually inspecting contact sheets!) ───────────────────────────────
// Wang sets default to their sole 16-tile output (`w1d_wang_<pair>`).
// Image jobs select `raw_<idx>.png` after inspecting `agents/pixellab-upgrade/w1d/sheets/*.png`.
export const CURATION = {
  wang: {
    basalt_lava_shore: { key: 'w1d_wang_basalt_lava_shore', pal: 'wang_basalt_lava_shore' },
    basalt_ash_field: { key: 'w1d_wang_basalt_ash_field', pal: 'wang_basalt_ash_field' },
    basalt_scoria_ridge: { key: 'w1d_wang_basalt_scoria_ridge', pal: 'wang_basalt_scoria_ridge' },
    basalt_obsidian: { key: 'w1d_wang_basalt_obsidian', pal: 'wang_basalt_obsidian' },
  },
  patches: {
    basalt_0: { file: 'w1d_patch_basalt_0_r2/raw_2.png', pal: 'patch_basalt', out: 'pl_core_s7_basalt_0.png', trim: 2, blendPx: 2 },
    basalt_1: { file: 'w1d_patch_basalt_0_r2/raw_1.png', pal: 'patch_basalt', out: 'pl_core_s7_basalt_1.png', trim: 2, blendPx: 2 },
    ash_0: { file: 'w1d_patch_ash_0/raw_0.png', pal: 'patch_ash', out: 'pl_core_s7_ash_0.png', trim: 2, blendPx: 3 },
    ash_1: { file: 'w1d_patch_ash_1/raw_6.png', pal: 'patch_scoria', out: 'pl_core_s7_ash_1.png', trim: 2, blendPx: 2 },
    magma_0: { file: 'w1d_patch_magma_0/raw_0.png', pal: 'patch_magma', out: 'pl_core_s7_magma_0.png', trim: 2, blendPx: 2 },
    magma_1: { file: 'w1d_patch_magma_1/raw_10.png', pal: 'patch_magma', out: 'pl_core_s7_magma_1.png', trim: 2, blendPx: 2 },
  },
  stamps: {
    crater_0: { file: 'w1d_crater_0/raw_2.png', pal: 'crater_0', kind: 'crater', w: 72, h: 72, out: 'pl_core_s7_crater_0.png', alpha: true },
    crater_1: { file: 'w1d_crater_1/raw_10.png', pal: 'crater_1', kind: 'crater', w: 64, h: 64, out: 'pl_core_s7_crater_1.png', alpha: true },
    crater_2: { file: 'w1d_crater_2/raw_10.png', pal: 'crater_2', kind: 'crater', w: 56, h: 56, out: 'pl_core_s7_crater_2.png', alpha: true },
    crater_3: { file: 'w1d_crater_3/raw_22.png', pal: 'crater_3', kind: 'crater', w: 48, h: 48, out: 'pl_core_s7_crater_3.png', alpha: true },
    arena_grate: { file: 'w1d_arena_grate/raw_3.png', pal: 'arena_grate', kind: 'arena', w: 64, h: 64, out: 'pl_core_s7_arena_grate.png', alpha: false },
    arena_turbine: { file: 'w1d_arena_turbine/raw_2.png', pal: 'arena_turbine', kind: 'arena', w: 96, h: 96, out: 'pl_core_s7_arena_turbine.png', alpha: true },
    arena_scorch: { file: 'w1d_arena_scorch/raw_8.png', pal: 'arena_scorch', kind: 'arena', w: 64, h: 64, out: 'pl_core_s7_arena_scorch.png', alpha: false, darkRim: true },
    arena_vent: { file: 'w1d_arena_vent/raw_1.png', pal: 'arena_vent', kind: 'arena', w: 64, h: 64, out: 'pl_core_s7_arena_vent.png', alpha: false },
  },
};

// ── Tiny 3x5 bitmap font for labeled contact sheets ───────────────────────────────────────────────────────────────

const FONT_3X5 = {
  '0': ['111', '101', '101', '101', '111'],
  '1': ['010', '110', '010', '010', '111'],
  '2': ['111', '001', '111', '100', '111'],
  '3': ['111', '001', '111', '001', '111'],
  '4': ['101', '101', '111', '001', '001'],
  '5': ['111', '100', '111', '001', '111'],
  '6': ['111', '100', '111', '101', '111'],
  '7': ['111', '001', '001', '010', '010'],
  '8': ['111', '101', '111', '101', '111'],
  '9': ['111', '101', '111', '001', '111'],
  'a': ['010', '101', '111', '101', '101'],
  'b': ['110', '101', '110', '101', '110'],
  'c': ['011', '100', '100', '100', '011'],
  'd': ['110', '101', '101', '101', '110'],
  'e': ['111', '100', '110', '100', '111'],
  'f': ['111', '100', '110', '100', '100'],
  'g': ['011', '100', '101', '101', '011'],
  'h': ['101', '101', '111', '101', '101'],
  'i': ['111', '010', '010', '010', '111'],
  'k': ['101', '101', '110', '101', '101'],
  'l': ['100', '100', '100', '100', '111'],
  'm': ['101', '111', '101', '101', '101'],
  'n': ['110', '101', '101', '101', '101'],
  'o': ['010', '101', '101', '101', '010'],
  'p': ['110', '101', '110', '100', '100'],
  'q': ['010', '101', '101', '111', '001'],
  'r': ['110', '101', '110', '101', '101'],
  's': ['011', '100', '010', '001', '110'],
  't': ['111', '010', '010', '010', '010'],
  'u': ['101', '101', '101', '101', '111'],
  'v': ['101', '101', '101', '101', '010'],
  'w': ['101', '101', '101', '111', '101'],
  'x': ['101', '101', '010', '101', '101'],
  'y': ['101', '101', '010', '010', '010'],
  'z': ['111', '001', '010', '100', '111'],
  '_': ['000', '000', '000', '000', '111'],
  '-': ['000', '000', '111', '000', '000'],
  ':': ['000', '010', '000', '010', '000'],
  '.': ['000', '000', '000', '000', '010'],
  ' ': ['000', '000', '000', '000', '000'],
};

function drawText(img, text, x0, y0, rgb = [240, 240, 240], scale = 2) {
  const s = text.toLowerCase();
  for (let i = 0; i < s.length; i++) {
    const g = FONT_3X5[s[i]] ?? FONT_3X5[' '];
    for (let gy = 0; gy < 5; gy++) {
      for (let gx = 0; gx < 3; gx++) {
        if (g[gy][gx] !== '1') continue;
        for (let sy = 0; sy < scale; sy++) {
          for (let sx = 0; sx < scale; sx++) {
            const x = x0 + i * 4 * scale + gx * scale + sx;
            const y = y0 + gy * scale + sy;
            if (x < 0 || x >= img.width || y < 0 || y >= img.height) continue;
            img.data.set([...rgb, 255], (y * img.width + x) * 4);
          }
        }
      }
    }
  }
}

function blankImg(w, h, bg = [28, 28, 36, 255]) {
  const data = new Uint8Array(w * h * 4);
  for (let i = 0; i < w * h; i++) data.set(bg, i * 4);
  return { width: w, height: h, data };
}

function blitAlpha(dst, src, dx0, dy0, checkerBg = false) {
  for (let y = 0; y < src.height; y++) {
    for (let x = 0; x < src.width; x++) {
      const dx = dx0 + x;
      const dy = dy0 + y;
      if (dx < 0 || dx >= dst.width || dy < 0 || dy >= dst.height) continue;
      const si = (y * src.width + x) * 4;
      const di = (dy * dst.width + dx) * 4;
      if (src.data[si + 3] >= 128) {
        dst.data[di] = src.data[si];
        dst.data[di + 1] = src.data[si + 1];
        dst.data[di + 2] = src.data[si + 2];
        dst.data[di + 3] = 255;
      } else if (checkerBg) {
        const c = (((x >> 2) + (y >> 2)) & 1) === 0 ? 58 : 74;
        dst.data.set([c, c, c + 8, 255], di);
      }
    }
  }
}

// ── Pixel-art helpers: seam repair, de-dither, palette validation ─────────────────────────────────────────────────

function maskOfCorners(c) {
  return (c.NW === 'upper' ? 1 : 0) | (c.NE === 'upper' ? 2 : 0) | (c.SW === 'upper' ? 4 : 0) | (c.SE === 'upper' ? 8 : 0);
}

/** Break 1 px checkerboard cells so every 16x16 sub-tile stays well under 10% checkerboard dither. */
function breakCheckerboard(img, { wrap = false } = {}) {
  const { width: W, height: H } = img;
  const data = new Uint8Array(img.data);
  const keyAt = (x, y) => {
    if (wrap) {
      x = ((x % W) + W) % W;
      y = ((y % H) + H) % H;
    } else if (x < 0 || x >= W || y < 0 || y >= H) return -1;
    const o = (y * W + x) * 4;
    if (data[o + 3] < 128) return -1;
    return (data[o] << 16) | (data[o + 1] << 8) | data[o + 2];
  };
  for (let pass = 0; pass < 3; pass++) {
    let changed = 0;
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const p = keyAt(x, y);
        if (p === -1) continue;
        const n = keyAt(x - 1, y);
        if (n === -1 || n === p) continue;
        if (
          keyAt(x + 1, y) === n &&
          keyAt(x, y - 1) === n &&
          keyAt(x, y + 1) === n &&
          keyAt(x - 1, y - 1) === p &&
          keyAt(x + 1, y + 1) === p &&
          keyAt(x - 1, y + 1) === p &&
          keyAt(x + 1, y - 1) === p
        ) {
          const o = (y * W + x) * 4;
          data[o] = (n >>> 16) & 255;
          data[o + 1] = (n >>> 8) & 255;
          data[o + 2] = n & 255;
          changed++;
        }
      }
    }
    if (changed === 0) break;
  }
  return { width: W, height: H, data };
}

/** Worst checkerboard fraction across all 16x16 sub-tiles (matches coreStageTiles.test.ts). */
function worstDither16(img) {
  const { width: W, height: H, data } = img;
  const keyAt = (x, y) => {
    const o = (y * W + x) * 4;
    if (data[o + 3] < 128) return -1;
    return (data[o] << 16) | (data[o + 1] << 8) | data[o + 2];
  };
  let worst = 0;
  for (let ty = 0; ty + 16 <= H; ty += 16) {
    for (let tx = 0; tx + 16 <= W; tx += 16) {
      let d = 0;
      for (let y = 1; y < 15; y++) {
        for (let x = 1; x < 15; x++) {
          const p = keyAt(tx + x, ty + y);
          if (p === -1) continue;
          const n = keyAt(tx + x - 1, ty + y);
          if (n === p || keyAt(tx + x + 1, ty + y) !== n || keyAt(tx + x, ty + y - 1) !== n || keyAt(tx + x, ty + y + 1) !== n) continue;
          if (
            keyAt(tx + x - 1, ty + y - 1) === p &&
            keyAt(tx + x + 1, ty + y + 1) === p &&
            keyAt(tx + x - 1, ty + y + 1) === p &&
            keyAt(tx + x + 1, ty + y - 1) === p
          ) d++;
        }
      }
      worst = Math.max(worst, d / 256);
    }
  }
  return worst;
}

/** Scrub stray hazard-yellow pixels before quantising so decorative props stay clean. */
function scrubHazardYellow(img, fallbackHex = B[3]) {
  const out = { width: img.width, height: img.height, data: new Uint8Array(img.data) };
  const [fr, fg, fb] = hexToRgb(fallbackHex);
  for (let i = 0; i < out.data.length; i += 4) {
    if (out.data[i + 3] < 128) continue;
    const { h, s, v } = rgbToHsv(out.data[i], out.data[i + 1], out.data[i + 2]);
    if (h >= 39 && h <= 63 && s > 0.58 && v > 0.68) {
      out.data[i] = fr;
      out.data[i + 1] = fg;
      out.data[i + 2] = fb;
    }
  }
  return out;
}

/** Force exact binary alpha and check palette lock (+ optional ban on sea codes). */
function validateLockedImage(img, label, { allowSea = false } = {}) {
  const uniqHex = new Set();
  let opaque = 0;
  for (let i = 0; i < img.width * img.height; i++) {
    const o = i * 4;
    const a = img.data[o + 3];
    if (a === 0) continue;
    if (a !== 255) throw new Error(`${label}: semi-transparent pixel alpha=${a}`);
    opaque++;
    const r = img.data[o], g = img.data[o + 1], b = img.data[o + 2];
    const hex = `#${((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1)}`;
    if (!ALL_PAL_HEX.has(hex)) throw new Error(`${label}: off-palette color ${hex}`);
    if (!allowSea && SEA_HEX_SET.has(hex)) throw new Error(`${label}: forbidden sea color ${hex} in solid asset`);
    const { h, s, v } = rgbToHsv(r, g, b);
    if (h >= 280 && h <= 340 && s > 0.55 && v > 0.55) throw new Error(`${label}: forbidden magenta ${hex}`);
    uniqHex.add(hex);
  }
  return { opaque, colors: uniqHex.size };
}

/** Strip a fixed uniform border margin (PixelLab generate-image-v2 often draws a 1-2 px outer frame). */
function cropBorder(img, pad) {
  const w = img.width - pad * 2;
  const h = img.height - pad * 2;
  const data = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    data.set(img.data.subarray(((y + pad) * img.width + pad) * 4, ((y + pad) * img.width + pad + w) * 4), y * w * 4);
  }
  return { width: w, height: h, data };
}

/** Minimum-error vertical seam cut of length `len` through an overlap strip of width `ov`. */
function minCutPath(costAt, ov, len) {
  const E = Array.from({ length: len }, () => new Float64Array(ov));
  const B = Array.from({ length: len }, () => new Int8Array(ov));
  for (let x = 0; x < ov; x++) E[0][x] = costAt(x, 0);
  for (let y = 1; y < len; y++) {
    for (let x = 0; x < ov; x++) {
      let best = Infinity;
      let bd = 0;
      for (const d of [-1, 0, 1]) {
        const xx = x + d;
        if (xx >= 0 && xx < ov && E[y - 1][xx] < best) { best = E[y - 1][xx]; bd = d; }
      }
      E[y][x] = best + costAt(x, y);
      B[y][x] = bd;
    }
  }
  const path = new Int16Array(len);
  let x = 0;
  for (let k = 1; k < ov; k++) if (E[len - 1][k] < E[len - 1][x]) x = k;
  for (let y = len - 1; y >= 0; y--) { path[y] = x; x += B[y][x]; }
  return path;
}

/**
 * Strip `trim` px outer border, expand with an offset-shifted patch via OKLab min-cut quilting to 76x76,
 * then apply toroidal Efros-Freeman min-cut quilting down to exact 64x64 (native 1x crisp pixels, zero blur!).
 */
function quiltSeamless64(rawImg, trim = 2) {
  const src = trim > 0 ? cropBorder(rawImg, trim) : rawImg;
  const sw = src.width;
  const sh = src.height;
  const pxAt = (im, x, y) => {
    const o = ((((y % im.height) + im.height) % im.height) * im.width + (((x % im.width) + im.width) % im.width)) * 4;
    return [im.data[o], im.data[o + 1], im.data[o + 2]];
  };
  const err = (a, b) => Math.sqrt(oklabDistSq(rgbToOklab(a[0], a[1], a[2]), rgbToOklab(b[0], b[1], b[2]), 1.3));

  const BIG = 76;
  const OV_E = 14;
  // Horizontal expand sw -> BIG using offset patch B(x,y) = src(x, y + sh/2)
  const startX = sw - OV_E;
  const cutH = minCutPath((x, y) => err(pxAt(src, startX + x, y), pxAt(src, x, y + (sh >> 1))), OV_E, sh);
  const wide = { width: BIG, height: sh, data: new Uint8Array(BIG * sh * 4) };
  for (let y = 0; y < sh; y++) {
    for (let x = 0; x < BIG; x++) {
      let c;
      if (x < startX) c = pxAt(src, x, y);
      else if (x < sw) c = (x - startX) < cutH[y] ? pxAt(src, x, y) : pxAt(src, x - startX, y + (sh >> 1));
      else c = pxAt(src, x - startX, y + (sh >> 1));
      wide.data.set([...c, 255], (y * BIG + x) * 4);
    }
  }
  // Vertical expand sh -> BIG using offset patch B(x,y) = wide(x + BIG/2, y)
  const startY = sh - OV_E;
  const cutV = minCutPath((y, x) => err(pxAt(wide, x, startY + y), pxAt(wide, x + (BIG >> 1), y)), OV_E, BIG);
  const big = { width: BIG, height: BIG, data: new Uint8Array(BIG * BIG * 4) };
  for (let y = 0; y < BIG; y++) {
    for (let x = 0; x < BIG; x++) {
      let c;
      if (y < startY) c = pxAt(wide, x, y);
      else if (y < sh) c = (y - startY) < cutV[x] ? pxAt(wide, x, y) : pxAt(wide, x + (BIG >> 1), y - startY);
      else c = pxAt(wide, x + (BIG >> 1), y - startY);
      big.data.set([...c, 255], (y * BIG + x) * 4);
    }
  }
  // Toroidal quilt BIG (76) -> 64 (OV = 12)
  const N = 64;
  const OV = BIG - N;
  const tCutH = minCutPath((x, y) => err(pxAt(big, x + N, y), pxAt(big, x, y)), OV, BIG);
  const mid = { width: N, height: BIG, data: new Uint8Array(N * BIG * 4) };
  for (let y = 0; y < BIG; y++) {
    for (let x = 0; x < N; x++) {
      const c = x < OV && x < tCutH[y] ? pxAt(big, x + N, y) : pxAt(big, x, y);
      mid.data.set([...c, 255], (y * N + x) * 4);
    }
  }
  const tCutV = minCutPath((y, x) => err(pxAt(mid, x, y + N), pxAt(mid, x, y)), OV, N);
  const out = { width: N, height: N, data: new Uint8Array(N * N * 4) };
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const c = y < OV && y < tCutV[x] ? pxAt(mid, x, y + N) : pxAt(mid, x, y);
      out.data.set([...c, 255], (y * N + x) * 4);
    }
  }
  return out;
}

/** Harmonize outer 2 px border of basalt_1 to match basalt_0 so macro-cell alternation never shows a seam. */
function harmonizeMutualBorder(imgA, imgB, band = 2) {
  const { width: w, height: h } = imgB;
  const out = new Uint8Array(imgB.data);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const d = Math.min(x, y, w - 1 - x, h - 1 - y);
      if (d >= band) continue;
      const o = (y * w + x) * 4;
      const t = d === 0 ? 1.0 : 0.5;
      if (t >= 1.0) {
        out[o] = imgA.data[o]; out[o + 1] = imgA.data[o + 1]; out[o + 2] = imgA.data[o + 2];
      } else {
        out[o] = Math.round((imgA.data[o] + imgB.data[o]) * 0.5);
        out[o + 1] = Math.round((imgA.data[o + 1] + imgB.data[o + 1]) * 0.5);
        out[o + 2] = Math.round((imgA.data[o + 2] + imgB.data[o + 2]) * 0.5);
      }
    }
  }
  return { width: w, height: h, data: out };
}

/** Clean a 64x64 seamless patch: strip frame, toroidal min-cut quilt, repairTileSeams if needed, OKLab lock, remove orphans, break checkerboard. */
function cleanSeamlessPatch(rawImg, palHexes, { trim = 2, blendPx = 2 } = {}) {
  const palEntries = buildPaletteEntries(palHexes);
  const seamRaw = measureSeamError(rawImg);
  let cur = scrubHazardYellow(rawImg, palHexes[1] ?? B[2]);
  for (let i = 0; i < cur.data.length; i += 4) cur.data[i + 3] = 255;
  cur = quiltSeamless64(cur, trim);
  const seamQuilt = measureSeamError(cur);
  if (seamQuilt.maxRatio > 1.15 && blendPx > 0) cur = repairTileSeams(cur, blendPx);
  cur = quantiseToPalette(cur, palEntries, { lWeight: 1.15, maxColors: 16 });
  cur = removeOrphanPixels(cur, { wrap: true, passes: 2, removeStraySpecks: false });
  cur = breakCheckerboard(cur, { wrap: true });
  cur = removeOrphanPixels(cur, { wrap: true, passes: 1, removeStraySpecks: false });
  const seamAfter = measureSeamError(cur);
  return { image: cur, seamRaw, seamQuilt, seamAfter, dither: worstDither16(cur) };
}

/** Clean a stamp (crater or arena plate). */
function cleanStamp(rawImg, spec) {
  const palHexes = PALS[spec.pal];
  const palEntries = buildPaletteEntries(palHexes);
  let cur = scrubHazardYellow(rawImg, B[3]);
  if (!spec.alpha) {
    for (let i = 0; i < cur.data.length; i += 4) cur.data[i + 3] = 255;
  }
  const seamRaw = spec.seamless ? measureSeamError(cur) : null;
  if (spec.seamless && seamRaw.maxRatio > 1.15) {
    cur = repairTileSeams(cur, seamRaw.maxRatio > 1.6 ? 6 : 4);
  }
  const res = cleanImage(cur, {
    targetW: spec.w,
    targetH: spec.h,
    autoUnscale: false,
    trimBBox: false,
    paletteEntries: palEntries,
    lWeight: 1.15,
    maxColors: 16,
    seamless: Boolean(spec.seamless),
    seamBlendPx: 0,
    orphanPasses: 2,
    removeStraySpecks: Boolean(spec.alpha),
    selectiveOutline: false,
    outlineHex: K,
  });
  let img = breakCheckerboard(res.image, { wrap: Boolean(spec.seamless) });
  img = removeOrphanPixels(img, { wrap: Boolean(spec.seamless), passes: 1, removeStraySpecks: Boolean(spec.alpha) });
  for (let i = 0; i < img.data.length; i += 4) {
    if (img.data[i + 3] < 128) {
      img.data[i] = img.data[i + 1] = img.data[i + 2] = img.data[i + 3] = 0;
    } else {
      img.data[i + 3] = 255;
    }
  }
  if (spec.darkRim) {
    // Strip PixelLab's 1 px pale outer matte around solid armored plates -> crisp dark seam matching sibling plates
    const [kr, kg, kb] = hexToRgb(K);
    for (let x = 0; x < img.width; x++) {
      img.data.set([kr, kg, kb, 255], x * 4);
      img.data.set([kr, kg, kb, 255], ((img.height - 1) * img.width + x) * 4);
    }
    for (let y = 0; y < img.height; y++) {
      img.data.set([kr, kg, kb, 255], (y * img.width) * 4);
      img.data.set([kr, kg, kb, 255], (y * img.width + img.width - 1) * 4);
    }
  }
  return { image: img, dither: worstDither16(img), seamAfter: spec.seamless ? measureSeamError(img) : null };
}

// ── Budget ledger & safe sequential PixelLab API runner ───────────────────────────────────────────────────────────

function laneSpent() {
  const p = join(RAW_DIR, 'usage-ledger.jsonl');
  if (!existsSync(p)) return { total: 0, byEndpoint: {} };
  let total = 0;
  const byEndpoint = {};
  for (const line of readFileSync(p, 'utf8').split('\n')) {
    if (!line.trim()) continue;
    const e = JSON.parse(line);
    if (e.usage?.type !== 'generations') {
      throw new Error(`ABORT: non-generation billing record in ledger: ${JSON.stringify(e)}`);
    }
    const g = Number(e.usage.generations ?? 0);
    total += g;
    byEndpoint[e.endpoint] = (byEndpoint[e.endpoint] ?? 0) + g;
  }
  return { total, byEndpoint };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function runJobSafely(job) {
  const metaPath = join(RAW_DIR, job.cacheKey, 'meta.json');
  if (existsSync(metaPath)) {
    const meta = JSON.parse(readFileSync(metaPath, 'utf8'));
    console.log(`  [cache] ${job.cacheKey}: ${meta.files?.length ?? 0} files`);
    return meta;
  }

  for (let attempt = 0; attempt <= 3; attempt++) {
    if (existsSync(metaPath)) return JSON.parse(readFileSync(metaPath, 'utf8'));
    const { total: spent } = laneSpent();
    if (spent + job.cost > LANE_BUDGET) {
      throw new Error(`ABORT: lane budget exceeded (${spent} + ${job.cost} > ${LANE_BUDGET}) on ${job.cacheKey}`);
    }
    const bal = await getBalance();
    const subLeft = Number(bal.subscription?.generations ?? 0);
    if (subLeft < job.cost + MIN_LEFT) {
      throw new Error(`ABORT: subscription balance too low (${subLeft} < ${job.cost} + ${MIN_LEFT}) on ${job.cacheKey}`);
    }
    console.log(`  [call ${attempt + 1}] ${job.cacheKey} (${job.endpoint}, cost=${job.cost}) | spent=${spent}/${LANE_BUDGET} | subLeft=${subLeft.toFixed(1)}`);
    try {
      const meta = await generateCached({
        cacheKey: job.cacheKey,
        endpoint: job.endpoint,
        body: job.makeBody(),
        mode: job.mode,
        rawDir: RAW_DIR,
      });
      for (const u of meta.usage ?? []) {
        if (u.type !== 'generations') {
          throw new Error(`ABORT: unexpected billing type '${u.type}' on ${job.cacheKey}`);
        }
      }
      const after = laneSpent();
      console.log(`  [ok]    ${job.cacheKey}: ${meta.files?.length ?? 0} files | laneSpent=${after.total}/${LANE_BUDGET}`);
      return meta;
    } catch (err) {
      const status = err.status ?? 0;
      const msg = String(err.message ?? err);
      const isHardBilling = status === 402 || /credit|quota|balance|billing/i.test(msg);
      const isRetryable = !isHardBilling && (status === 429 || (status >= 500 && status < 600));
      if (isRetryable && attempt < 3) {
        const delayMs = (attempt + 1) * 5000;
        console.warn(`  [retry] ${job.cacheKey} HTTP ${status} — waiting ${delayMs / 1000}s...`);
        await sleep(delayMs);
        continue;
      }
      throw err;
    }
  }
}

// ── Contact sheet generation (for visual inspection!) ─────────────────────────────────────────────────────────────

function writeContactSheets() {
  mkdirSync(SHEETS_DIR, { recursive: true });

  // 1. Wang sets sheet (all 4 stacked, 4x scaled, labeled)
  const wangJobs = JOBS.filter((j) => j.kind === 'wang' && existsSync(join(RAW_DIR, j.cacheKey, 'meta.json')));
  if (wangJobs.length) {
    const scale = 4;
    const rowH = 16 * scale + 24;
    const sheetW = 16 * 16 * scale + 24;
    const sheet = blankImg(sheetW, wangJobs.length * rowH + 16, [22, 22, 30, 255]);
    wangJobs.forEach((j, r) => {
      const dir = join(RAW_DIR, j.cacheKey);
      const meta = JSON.parse(readFileSync(join(dir, 'meta.json'), 'utf8'));
      const y0 = 12 + r * rowH;
      drawText(sheet, j.pair, 12, y0, [235, 220, 180], 2);
      for (const t of meta.tiles ?? []) {
        const m = maskOfCorners(t.corners);
        const im = readPng(join(dir, `tile_${String(t.index).padStart(2, '0')}.png`));
        blitAlpha(sheet, scaleNearest(im, scale), 12 + m * 16 * scale, y0 + 14, false);
        drawText(sheet, String(m), 14 + m * 16 * scale, y0 + 16, [255, 255, 160], 1);
      }
    });
    writePng(join(SHEETS_DIR, 'wang_sets_4x.png'), sheet);
    console.log(`Wrote ${join(SHEETS_DIR, 'wang_sets_4x.png')}`);
  }

  // 2. Per-job candidate sheets for patches, craters, arena plates
  const imgJobs = JOBS.filter((j) => j.kind !== 'wang' && existsSync(join(RAW_DIR, j.cacheKey, 'meta.json')));
  for (const j of imgJobs) {
    const dir = join(RAW_DIR, j.cacheKey);
    const meta = JSON.parse(readFileSync(join(dir, 'meta.json'), 'utf8'));
    const files = (meta.files ?? []).filter((f) => existsSync(f));
    if (!files.length) continue;
    const imgs = files.map((f) => readPng(f));
    const w0 = imgs[0].width;
    const h0 = imgs[0].height;
    const scale = w0 <= 64 ? 3 : 2;
    const cellW = w0 * scale + 12;
    const cellH = h0 * scale + 26;
    const cols = Math.min(8, files.length);
    const rows = Math.ceil(files.length / cols);
    const sheet = blankImg(cols * cellW + 12, rows * cellH + 28, [22, 22, 30, 255]);
    drawText(sheet, `${j.cacheKey} ${w0}x${h0}`, 12, 8, [235, 220, 180], 2);
    const isAlpha = j.kind === 'crater' || j.cacheKey.includes('turbine');
    imgs.forEach((im, idx) => {
      const c = idx % cols;
      const r = Math.floor(idx / cols);
      const x = 12 + c * cellW;
      const y = 26 + r * cellH;
      drawText(sheet, String(idx), x + 2, y + 2, [255, 255, 160], 2);
      blitAlpha(sheet, scaleNearest(im, scale), x, y + 14, isAlpha);
    });
    const outPath = join(SHEETS_DIR, `${j.cacheKey}.png`);
    writePng(outPath, sheet);
    console.log(`Wrote ${outPath} (${imgs.length} candidates)`);
  }
}

// ── --curate: raw PixelLab cache -> committed cleaned 1x sources ──────────────────────────────────────────────────

function runCurate() {
  mkdirSync(SOURCES_DIR, { recursive: true });
  mkdirSync(S7_SOURCES_DIR, { recursive: true });

  // 1. Wang sets -> 256x16 cleaned strips in assets/tiles/core_s7/sources/wang_<pair>.png (indexed by mask 0..15)
  for (const [pair, spec] of Object.entries(CURATION.wang)) {
    const dir = join(RAW_DIR, spec.key);
    const meta = JSON.parse(readFileSync(join(dir, 'meta.json'), 'utf8'));
    const palEntries = buildPaletteEntries(PALS[spec.pal]);
    const strip = blankImg(16 * T, T, [0, 0, 0, 255]);
    let worstD = 0;
    for (const t of meta.tiles) {
      const m = maskOfCorners(t.corners);
      const raw = readPng(join(dir, `tile_${String(t.index).padStart(2, '0')}.png`));
      const scrubbed = scrubHazardYellow(raw, B[2]);
      const cl = cleanImage(scrubbed, {
        paletteEntries: palEntries,
        autoUnscale: false,
        maxColors: 16,
        orphanPasses: 1,
        removeStraySpecks: false,
        selectiveOutline: false,
        outlineHex: K,
      }).image;
      for (let i = 0; i < 256; i++) cl.data[i * 4 + 3] = 255;
      const dedith = breakCheckerboard(cl, { wrap: false });
      worstD = Math.max(worstD, worstDither16(dedith));
      for (let y = 0; y < T; y++) {
        strip.data.set(dedith.data.subarray(y * 64, (y + 1) * 64), (y * 256 + m * T) * 4);
      }
    }
    const check = validateLockedImage(strip, `wang_${pair}`, { allowSea: false });
    const outPath = join(S7_SOURCES_DIR, `wang_${pair}.png`);
    writePng(outPath, strip);
    console.log(`Curated wang_${pair}.png (256x16, colors=${check.colors}, worstDither=${(worstD * 100).toFixed(1)}%)`);
  }

  // 2. 6 seamless 64x64 patches -> assets/tiles/sources/pl_core_s7_*.png
  const curatedPatches = {};
  for (const [name, spec] of Object.entries(CURATION.patches)) {
    const raw = readPng(join(RAW_DIR, spec.file));
    const isMagma = name.startsWith('magma');
    let res = cleanSeamlessPatch(raw, PALS[spec.pal], { trim: spec.trim ?? 2, blendPx: spec.blendPx ?? 2 });
    if (name === 'basalt_1' && curatedPatches.basalt_0) {
      let hb = harmonizeMutualBorder(curatedPatches.basalt_0, res.image, 2);
      hb = quantiseToPalette(hb, buildPaletteEntries(PALS[spec.pal]), { lWeight: 1.15, maxColors: 16 });
      hb = removeOrphanPixels(hb, { wrap: true, passes: 1, removeStraySpecks: false });
      hb = breakCheckerboard(hb, { wrap: true });
      res = { ...res, image: hb, seamAfter: measureSeamError(hb), dither: worstDither16(hb) };
    }
    const { image, seamQuilt, seamAfter, dither } = res;
    const check = validateLockedImage(image, spec.out, { allowSea: isMagma });
    curatedPatches[name] = image;
    const outPath = join(SOURCES_DIR, spec.out);
    writePng(outPath, image);
    console.log(
      `Curated ${spec.out} (${image.width}x${image.height}, colors=${check.colors}, ` +
      `seam=${seamQuilt.maxRatio}->${seamAfter.maxRatio}, dither=${(dither * 100).toFixed(1)}%)`,
    );
  }

  // 3. 4 craters + 4 arena plates -> assets/tiles/core_s7/sources/pl_core_s7_*.png
  for (const [name, spec] of Object.entries(CURATION.stamps)) {
    const raw = readPng(join(RAW_DIR, spec.file));
    const { image, dither, seamAfter } = cleanStamp(raw, spec);
    const check = validateLockedImage(image, spec.out, { allowSea: false });
    const outPath = join(S7_SOURCES_DIR, spec.out);
    writePng(outPath, image);
    console.log(
      `Curated ${spec.out} (${image.width}x${image.height}, opaque=${check.opaque}, colors=${check.colors}, ` +
      `dither=${(dither * 100).toFixed(1)}%${seamAfter ? `, seam=${seamAfter.maxRatio}` : ''})`,
    );
  }
}

// ── --build: committed 1x sources -> kit.{png,json}, stamps.{png,json}, magma_variants.png (ZERO API/agents!) ────

function buildMagmaVariants48(magma0, magma1) {
  const SLAG_RGB = SEA.slice(1, 7).map(hexToRgb); // D0..D5
  const nearestIdx = (r, g, b) => {
    let best = 0;
    let bestD = Infinity;
    for (let i = 0; i < SLAG_RGB.length; i++) {
      const [pr, pg, pb] = SLAG_RGB[i];
      const d = (r - pr) ** 2 + (g - pg) ** 2 + (b - pb) ** 2;
      if (d < bestD) { bestD = d; best = i; }
    }
    return best;
  };

  // Derive 4 distinct 48x48 variants from the two committed 64x64 seamless magma patches
  const sources = [
    { img: magma0, ox: 0, oy: 0, flipX: false, flipY: false },
    { img: magma1, ox: 8, oy: 8, flipX: false, flipY: false },
    { img: magma0, ox: 16, oy: 12, flipX: true, flipY: false },
    { img: magma1, ox: 4, oy: 20, flipX: false, flipY: true },
  ];

  // Canonical periodic 1D seam profile along x=0/47 and y=0/47 so ALL 4 variants stitch with zero seam!
  // Kept dark-crust-dominant so outer-14% lava avgLum <= 0.16, bright(>0.65) <= 1.5%, hotOrange <= 14%.
  const seamX = (x) => {
    const d1 = Math.min(Math.abs(x - 16), 48 - Math.abs(x - 16));
    const d2 = Math.min(Math.abs(x - 36), 48 - Math.abs(x - 36));
    let v = 0.25;
    if (d1 < 6) v = Math.max(v, 3.6 - (d1 / 6) * 3.1);
    if (d2 < 4) v = Math.max(v, 2.5 - (d2 / 4) * 2.1);
    return v;
  };
  const seamY = (y) => {
    const d1 = Math.min(Math.abs(y - 22), 48 - Math.abs(y - 22));
    return d1 < 5 ? 2.6 - (d1 / 5) * 2.2 : 0.25;
  };

  // Calibrated rank shares (dark cooled crust heavy, restrained crisp ember veins):
  // D0 36%, D1 28%, D2 18%, D3 11%, D4 5.5%, D5 1.5% -> avgLum ~0.12, hotOrange ~7%, bright 0%
  const SHARES = [0.36, 0.28, 0.18, 0.11, 0.055, 0.015];

  const variants = sources.map((src) => {
    const { img, ox, oy, flipX, flipY } = src;
    const raw = new Float32Array(48 * 48);
    for (let y = 0; y < 48; y++) {
      const sy = (((flipY ? 47 - y : y) + oy) % img.height + img.height) % img.height;
      for (let x = 0; x < 48; x++) {
        const sx = (((flipX ? 47 - x : x) + ox) % img.width + img.width) % img.width;
        const o = (sy * img.width + sx) * 4;
        raw[y * 48 + x] = nearestIdx(img.data[o], img.data[o + 1], img.data[o + 2]);
      }
    }
    // Subtle 8:1:1:1:1 edge-preserving smoothing to avoid single-pixel stair-steps while keeping sharp fissures
    const smooth = new Float32Array(48 * 48);
    for (let y = 0; y < 48; y++) {
      for (let x = 0; x < 48; x++) {
        const c = raw[y * 48 + x] * 8 +
          raw[y * 48 + ((x + 47) % 48)] + raw[y * 48 + ((x + 1) % 48)] +
          raw[((y + 47) % 48) * 48 + x] + raw[((y + 1) % 48) * 48 + x];
        smooth[y * 48 + x] = c / 12;
      }
    }
    const order = Array.from({ length: 48 * 48 }, (_, i) => i).sort((a, b) => smooth[a] - smooth[b] || a - b);
    const cal = new Float32Array(48 * 48);
    let k = 0;
    let acc = SHARES[0];
    order.forEach((p, i) => {
      while (k < 5 && i >= acc * order.length) { k++; acc += SHARES[k]; }
      cal[p] = k;
    });

    const out = new Uint8Array(48 * 48);
    for (let y = 0; y < 48; y++) {
      const dy = Math.min(y, 47 - y);
      const ty = dy >= 6 ? 0 : 0.5 * (1 + Math.cos((dy / 6) * Math.PI));
      for (let x = 0; x < 48; x++) {
        const dx = Math.min(x, 47 - x);
        const tx = dx >= 6 ? 0 : 0.5 * (1 + Math.cos((dx / 6) * Math.PI));
        const target = tx > ty ? seamY(y) : seamX(x);
        const w = Math.max(ty, tx);
        out[y * 48 + x] = Math.max(0, Math.min(5, Math.round(cal[y * 48 + x] * (1 - w) + target * w)));
      }
    }
    // Remove isolated 1-px hot specks (D4/D5) so veins stay crisp continuous ribbons
    const clean = out.slice();
    for (let y = 0; y < 48; y++) {
      for (let x = 0; x < 48; x++) {
        if (out[y * 48 + x] < 4) continue;
        let hotN = 0;
        for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
          if (out[((y + dy + 48) % 48) * 48 + ((x + dx + 48) % 48)] >= 4) hotN++;
        }
        if (hotN < 2) clean[y * 48 + x] = 3;
      }
    }
    return clean;
  });

  const sheet = blankImg(192, 48, [0, 0, 0, 255]);
  for (let v = 0; v < 4; v++) {
    const g = variants[v];
    for (let y = 0; y < 48; y++) {
      for (let x = 0; x < 48; x++) {
        sheet.data.set([...SLAG_RGB[g[y * 48 + x]], 255], (y * 192 + v * 48 + x) * 4);
      }
    }
  }
  return sheet;
}

function buildOutputs() {
  // 1. Verify all 6 committed 64x64 seamless patches exist & are strictly palette-locked
  const patches = {};
  for (const [name, spec] of Object.entries(CURATION.patches)) {
    const p = join(SOURCES_DIR, spec.out);
    if (!existsSync(p)) throw new Error(`Missing committed patch source: ${p}`);
    const img = readPng(p);
    if (img.width !== 64 || img.height !== 64) throw new Error(`${spec.out}: expected 64x64, got ${img.width}x${img.height}`);
    validateLockedImage(img, spec.out, { allowSea: name.startsWith('magma') });
    const d = worstDither16(img);
    if (d > 0.1) throw new Error(`${spec.out}: checkerboard dither ${(d * 100).toFixed(1)}% > 10%`);
    patches[name] = img;
  }

  // 2. Assemble kit.{png,json} from committed 256x16 Wang strips (loadKit-compatible schema)
  const WANG_PAIRS = [
    { pair: 'basalt_lava_shore', loMat: 'shore', upMat: 'basalt' },
    { pair: 'basalt_ash_field', loMat: 'basalt', upMat: 'ash' },
    { pair: 'basalt_scoria_ridge', loMat: 'basalt', upMat: 'scoria' },
    { pair: 'basalt_obsidian', loMat: 'basalt', upMat: 'obsidian' },
  ];
  const kitEntries = [];
  const kitTiles = [];
  const seenBaseMat = new Set();

  for (const spec of WANG_PAIRS) {
    const p = join(S7_SOURCES_DIR, `wang_${spec.pair}.png`);
    if (!existsSync(p)) throw new Error(`Missing committed Wang strip: ${p}`);
    const strip = readPng(p);
    if (strip.width !== 256 || strip.height !== 16) throw new Error(`wang_${spec.pair}.png: expected 256x16, got ${strip.width}x${strip.height}`);
    validateLockedImage(strip, `wang_${spec.pair}.png`, { allowSea: false });
    const slice = (m) => {
      const data = new Uint8Array(256 * 4);
      for (let y = 0; y < T; y++) data.set(strip.data.subarray((y * 256 + m * T) * 4, (y * 256 + m * T + T) * 4), y * 64);
      return { width: T, height: T, data };
    };
    if (!seenBaseMat.has(spec.loMat)) {
      seenBaseMat.add(spec.loMat);
      kitEntries.push({ id: `${spec.loMat}_v0`, material: spec.loMat, variant: 0, kind: 'base', transitionPair: null, maskBits: null });
      kitTiles.push(slice(0));
    }
    if (!seenBaseMat.has(spec.upMat)) {
      seenBaseMat.add(spec.upMat);
      kitEntries.push({ id: `${spec.upMat}_v0`, material: spec.upMat, variant: 0, kind: 'base', transitionPair: null, maskBits: null });
      kitTiles.push(slice(15));
    }
    for (let m = 1; m <= 14; m++) {
      const tm = slice(m);
      const d = worstDither16(tm);
      if (d > 0.1) throw new Error(`wang_${spec.pair}_m${m}: dither ${(d * 100).toFixed(1)}% > 10%`);
      kitEntries.push({
        id: `wang_${spec.pair}_m${String(m).padStart(2, '0')}`,
        material: spec.upMat,
        variant: m,
        kind: 'transition',
        transitionPair: spec.pair,
        maskBits: m,
      });
      kitTiles.push(tm);
    }
  }

  const COLS = 16;
  const ROWS = Math.ceil(kitTiles.length / COLS);
  const kitSheet = blankImg(COLS * T, ROWS * T, [...hexToRgb(K), 255]);
  const manifestTiles = kitEntries.map((e, idx) => {
    const x = (idx % COLS) * T;
    const y = Math.floor(idx / COLS) * T;
    const im = kitTiles[idx];
    for (let r = 0; r < T; r++) kitSheet.data.set(im.data.subarray(r * 64, (r + 1) * 64), ((y + r) * kitSheet.width + x) * 4);
    return { index: idx, ...e, x, y, w: T, h: T };
  });
  const kitJson = `${JSON.stringify({
    version: 2,
    stage: 'core_s7',
    generator: 'tools/artgen/pixellab_w1d_core_s7.mjs (w1d PixelLab pro + clean.mjs)',
    palette: 'assets/palettes/core_s7.json',
    image: 'kit.png',
    tileSize: T,
    pixelScale: 1,
    sheetCols: COLS,
    tileCount: manifestTiles.length,
    wangBits: { NW: 1, NE: 2, SW: 4, SE: 8 },
    tiles: manifestTiles,
  }, null, 1)}\n`;

  // 3. Assemble stamps.{png,json} (4 craters on row 0, 4 arena plates on row 1, loadStamps-compatible)
  const STAMP_ORDER = [
    ['crater_0', 'crater_1', 'crater_2', 'crater_3'],
    ['arena_grate', 'arena_turbine', 'arena_scorch', 'arena_vent'],
  ];
  const PAD = 2;
  const loadedStamps = {};
  for (const [id, spec] of Object.entries(CURATION.stamps)) {
    const p = join(S7_SOURCES_DIR, spec.out);
    if (!existsSync(p)) throw new Error(`Missing committed stamp source: ${p}`);
    const img = readPng(p);
    validateLockedImage(img, spec.out, { allowSea: false });
    const d = worstDither16(img);
    if (d > 0.1) throw new Error(`${spec.out}: dither ${(d * 100).toFixed(1)}% > 10%`);
    loadedStamps[id] = { img, spec };
  }
  const rowMetrics = STAMP_ORDER.map((ids) => ({
    ids,
    w: ids.reduce((a, id) => a + loadedStamps[id].img.width + PAD, PAD),
    h: Math.max(...ids.map((id) => loadedStamps[id].img.height)),
  }));
  const stampW = Math.max(...rowMetrics.map((r) => r.w));
  const stampH = rowMetrics.reduce((a, r) => a + r.h + PAD, PAD);
  const stampSheet = blankImg(stampW, stampH, [0, 0, 0, 0]);
  const stampManifest = [];
  let cy = PAD;
  for (const row of rowMetrics) {
    let cx = PAD;
    for (const id of row.ids) {
      const { img, spec } = loadedStamps[id];
      for (let y = 0; y < img.height; y++) {
        stampSheet.data.set(img.data.subarray(y * img.width * 4, (y + 1) * img.width * 4), ((cy + y) * stampW + cx) * 4);
      }
      stampManifest.push({ id, kind: spec.kind, x: cx, y: cy, w: img.width, h: img.height });
      cx += img.width + PAD;
    }
    cy += row.h + PAD;
  }
  const stampsJson = `${JSON.stringify({
    version: 1,
    stage: 'core_s7',
    generator: 'tools/artgen/pixellab_w1d_core_s7.mjs',
    palette: 'assets/palettes/core_s7.json',
    image: 'stamps.png',
    stamps: stampManifest,
  }, null, 1)}\n`;

  // 4. Build 192x48 seamless 4-variant magma pattern sheet from committed 64x64 patches
  const magmaSheet = buildMagmaVariants48(patches.magma_0, patches.magma_1);

  return {
    files: {
      'assets/tiles/core_s7/kit.png': encodePng(kitSheet),
      'assets/tiles/core_s7/kit.json': Buffer.from(kitJson, 'utf8'),
      'assets/tiles/core_s7/stamps.png': encodePng(stampSheet),
      'assets/tiles/core_s7/stamps.json': Buffer.from(stampsJson, 'utf8'),
      'assets/tiles/core_s7/magma_variants.png': encodePng(magmaSheet),
    },
    previews: { kitSheet, stampSheet, magmaSheet, patches },
    stats: {
      kitTiles: manifestTiles.length,
      kitSize: `${kitSheet.width}x${kitSheet.height}`,
      stamps: stampManifest.length,
      stampSize: `${stampW}x${stampH}`,
      magmaSize: '192x48',
    },
  };
}

function writeBuildPreviews(dir, { kitSheet, stampSheet, magmaSheet, patches }) {
  mkdirSync(dir, { recursive: true });
  writePng(join(dir, 'kit-4x.png'), scaleNearest(kitSheet, 4));
  // Stamps on subtle checkerboard so alpha edges are visible
  const stVis = blankImg(stampSheet.width, stampSheet.height, [40, 40, 50, 255]);
  blitAlpha(stVis, stampSheet, 0, 0, true);
  writePng(join(dir, 'stamps-3x.png'), scaleNearest(stVis, 3));
  writePng(join(dir, 'magma-variants-3x.png'), scaleNearest(magmaSheet, 3));
  // 2x2 tiled preview of all 6 seamless 64x64 patches to visually verify zero seams
  const names = Object.keys(patches);
  const tiled = blankImg(names.length * 132 + 4, 148, [22, 22, 30, 255]);
  names.forEach((n, i) => {
    const im = patches[n];
    const x0 = 4 + i * 132;
    drawText(tiled, n, x0 + 2, 4, [235, 220, 180], 2);
    for (let ty = 0; ty < 2; ty++) {
      for (let tx = 0; tx < 2; tx++) {
        blitAlpha(tiled, im, x0 + tx * 64, 16 + ty * 64, false);
      }
    }
  });
  writePng(join(dir, 'patches-tiled-2x2.png'), scaleNearest(tiled, 2));
  console.log(`Wrote build previews to ${dir}`);
}

// ── CLI ───────────────────────────────────────────────────────────────────────────────────────────────────────────

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const has = (f) => args.includes(f);
  const val = (f) => (args.includes(f) ? args[args.indexOf(f) + 1] : null);

  if (has('--generate')) {
    writeRefs();
    const onlyRaw = val('--only');
    const only = onlyRaw ? new Set(onlyRaw.split(',').map((s) => s.trim()).filter(Boolean)) : null;
    const selected = JOBS.filter((j) => !only || only.has(j.cacheKey));
    const bal0 = await getBalance();
    const spent0 = laneSpent();
    console.log(`[w1d --generate] jobs=${selected.length}, spent=${spent0.total}/${LANE_BUDGET}, subLeft=${Number(bal0.subscription?.generations ?? 0).toFixed(1)}, usd=${bal0.credits?.usd ?? '?'}`);
    for (const job of selected) {
      await runJobSafely(job);
    }
    writeContactSheets();
    const bal1 = await getBalance();
    const spent1 = laneSpent();
    console.log(`[w1d --generate] DONE spent=${spent1.total}/${LANE_BUDGET}, byEndpoint=${JSON.stringify(spent1.byEndpoint)}, subLeft=${Number(bal1.subscription?.generations ?? 0).toFixed(1)}, usd=${bal1.credits?.usd ?? '?'}`);
  }

  if (has('--sheets')) {
    writeContactSheets();
  }

  if (has('--curate')) {
    runCurate();
  }

  const doBuild = has('--build') || has('--check') || (!has('--generate') && !has('--curate') && !has('--sheets'));
  if (doBuild) {
    const { files, previews, stats } = buildOutputs();
    if (has('--check')) {
      let bad = 0;
      for (const [rel, bytes] of Object.entries(files)) {
        const p = join(REPO_ROOT, rel);
        const same = existsSync(p) && Buffer.compare(readFileSync(p), bytes) === 0;
        console.log(`${same ? 'identical' : 'DIFFERS  '} ${rel}`);
        if (!same) bad++;
      }
      process.exit(bad ? 1 : 0);
    }
    for (const [rel, bytes] of Object.entries(files)) {
      const p = join(REPO_ROOT, rel);
      mkdirSync(dirname(p), { recursive: true });
      writeFileSync(p, bytes);
    }
    console.log(`[w1d --build] OK ${JSON.stringify(stats)}`);
    const pvDir = val('--preview');
    if (pvDir) writeBuildPreviews(resolve(pvDir), previews);
  }
}
