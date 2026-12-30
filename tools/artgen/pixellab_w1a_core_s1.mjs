#!/usr/bin/env node
// Lane W1A — Core Sector 1 ("Emerald Foothills") PixelLab Visual Upgrade (P1-S1 + P4-S1).
//
// Modes:
//   --generate [cacheKey ...]   Run uncached PixelLab API jobs sequentially (hard cap 280 gens,
//                               MIN_LEFT=50 subscription floor, USD credit never touched) into
//                               `agents/pixellab-upgrade/w1a/` and emit labeled contact sheets
//                               under `agents/pixellab-upgrade/w1a/sheets/`.
//   --sheets                    Rebuild contact sheets from cached raw outputs (zero API calls).
//   --curate                    Clean, palette-lock & copy curated raw candidates from
//                               `agents/pixellab-upgrade/w1a/` into committed 1x source PNGs:
//                                 - `assets/sprites/core_s1-landmarks/sources/<type>.png` (12 files)
//                                 - `assets/tiles/sources/pl_core_s1_*.png` (4 plates + 2 Wang strips)
//                                 - `assets/tiles/core_s1/kit_base.{png,json}` (snapshot if absent)
//   --build (or default)        100% deterministic build reading ONLY committed source files
//                               (zero dependency on `agents/` or PixelLab API). Emits:
//                                 - `assets/sprites/core_s1-landmarks/{landmarks.png,manifest.json}`
//                                 - `assets/tiles/core_s1/kit.{png,json}`
//   --preview <dir>             Optional with --build: writes 4x preview of landmarks.png & kit.png.

import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { isMain } from '../gfx/cli.mjs';
import { encodePng, readPng, scaleNearest, writePng } from '../gfx/png.mjs';
import {
  addHardCastShadow,
  analyzeImage,
  buildPaletteEntries,
  cleanImage,
  hexToRgb,
  isForbiddenMagenta,
  rgbToHex,
  rgbToHsv,
} from './clean.mjs';
import {
  LANDMARK_SHADOW_ALPHA,
  LANDMARK_SHADOW_HEX,
  LANDMARK_SHADOW_TIERS,
  trimAlpha,
} from './landmarkShadow.mjs';
import { REPO_ROOT, generateCached, getBalance, pngFileToApiImage } from './pixellab.mjs';

export const RAW_DIR = join(REPO_ROOT, 'agents', 'pixellab-upgrade', 'w1a');
export const SHEETS_DIR = join(RAW_DIR, 'sheets');
const LANE_BUDGET = 280;
const MIN_LEFT = 50;

const LM_DIR = join(REPO_ROOT, 'assets', 'sprites', 'core_s1-landmarks');
const LM_SRC_DIR = join(LM_DIR, 'sources');
const TILES_DIR = join(REPO_ROOT, 'assets', 'tiles', 'core_s1');
const TILE_SRC_DIR = join(REPO_ROOT, 'assets', 'tiles', 'sources');
const PAL_PATH = 'assets/palettes/core_s1.json';

const P = JSON.parse(readFileSync(join(REPO_ROOT, PAL_PATH), 'utf8'));
const U = JSON.parse(readFileSync(join(REPO_ROOT, 'assets/palettes/units.json'), 'utf8'));

const K = P.shared.black;
const PINE = P.foliage.slice(0, 6);
const MEADOW = P.foliage.slice(6, 11);
const BROOK = P.foliage.slice(11, 15);
const DIRT = P.earth.slice(0, 6);
const STONE = P.earth.slice(6, 13);
const IRON = P.earth.slice(13, 15);

const BRICK = U.citadel_brick;
const SLATE = U.heavy_slate;
const STEEL = U.steel;
const OLIVE = U.gantry_olive;
const TEAK = U.teak;
const GLASS = U.glass;
const CREAM = U.canvas_cream;

const uniq = (arr) => [...new Set(arr.map((h) => h.toLowerCase()))];
const STAGE_ALLOWED = new Set(uniq([K, ...P.sea, ...P.foliage, ...P.earth]));

function isHazardYellow(r, g, b) {
  const { h, s, v } = rgbToHsv(r, g, b);
  return h >= 40 && h <= 62 && s > 0.6 && v > 0.7;
}

// ── Sub-palettes (every landmark sub-palette strictly <= 16 unique hexes, zero magenta/hazard yellow) ──
const LM_PALS = {
  farmhouse: uniq([K, BRICK[1], BRICK[2], BRICK[3], BRICK[4], STONE[0], STONE[2], STONE[3], STONE[4], STONE[5], STONE[6], MEADOW[0], MEADOW[2], DIRT[1], DIRT[2]]),
  stone_barn: uniq([K, SLATE[1], SLATE[2], SLATE[3], SLATE[4], STONE[0], STONE[1], STONE[2], STONE[4], STONE[5], STONE[6], TEAK[1], TEAK[2], TEAK[3], DIRT[4]]),
  watermill: uniq([K, BRICK[1], BRICK[2], BRICK[3], BRICK[4], STONE[0], STONE[2], STONE[3], STONE[4], STONE[5], STONE[6], TEAK[0], TEAK[1], TEAK[2], TEAK[3], BROOK[2]]),
  stone_wall: uniq([K, STONE[0], STONE[1], STONE[2], STONE[3], STONE[4], STONE[5], STONE[6], DIRT[0], DIRT[1], DIRT[2], DIRT[3], DIRT[4], MEADOW[0], MEADOW[1], MEADOW[2]]),
  haystacks: uniq([K, DIRT[0], DIRT[1], DIRT[2], DIRT[3], DIRT[4], DIRT[5], TEAK[0], TEAK[1], TEAK[2], CREAM[1], CREAM[2], CREAM[3], MEADOW[0], MEADOW[1]]),
  ruined_tower: uniq([K, STONE[0], STONE[1], STONE[2], STONE[3], STONE[4], STONE[5], STONE[6], DIRT[0], DIRT[1], DIRT[2], PINE[1], PINE[2], PINE[3], MEADOW[1], MEADOW[2]]),
  radio_hut: uniq([K, STEEL[0], STEEL[1], STEEL[2], STEEL[3], STEEL[4], STONE[1], STONE[2], STONE[3], STONE[4], STONE[5], STONE[6], TEAK[1], TEAK[2], TEAK[3], IRON[1]]),
  parked_trucks: uniq([K, CREAM[0], CREAM[1], CREAM[2], CREAM[3], TEAK[0], TEAK[1], TEAK[2], TEAK[3], STONE[1], STONE[2], STONE[3], STONE[4], OLIVE[1], OLIVE[2], OLIVE[3]]),
  quonset_bay: uniq([K, OLIVE[0], OLIVE[1], OLIVE[2], OLIVE[3], OLIVE[4], STONE[0], STONE[1], STONE[2], STONE[3], STONE[4], STONE[5], STONE[6], STEEL[2], STEEL[3], IRON[1]]),
  control_tower: uniq([K, STONE[0], STONE[1], STONE[2], STONE[3], STONE[4], STONE[5], STONE[6], SLATE[1], SLATE[2], SLATE[3], GLASS[1], GLASS[2], GLASS[3], IRON[0], IRON[1]]),
  chapel_courtyard: uniq([K, STONE[0], STONE[1], STONE[2], STONE[3], STONE[4], STONE[5], STONE[6], BRICK[2], BRICK[3], BRICK[4], SLATE[1], SLATE[2], SLATE[3], PINE[1], PINE[2]]),
  wind_silo: uniq([K, STONE[0], STONE[1], STONE[2], STONE[3], STONE[4], STONE[5], STONE[6], SLATE[1], SLATE[2], SLATE[3], TEAK[1], TEAK[2], TEAK[3], BRICK[2], BRICK[3]]),
};

for (const [k, cols] of Object.entries(LM_PALS)) {
  if (cols.length > 16) throw new Error(`LM_PALS.${k} has ${cols.length} > 16 colors`);
  for (const hex of cols) {
    const [r, g, b] = hexToRgb(hex);
    if (isForbiddenMagenta(r, g, b)) throw new Error(`LM_PALS.${k} has forbidden magenta ${hex}`);
    if (isHazardYellow(r, g, b)) throw new Error(`LM_PALS.${k} has hazard yellow ${hex}`);
  }
}

const TILE_PALS = {
  deck_plate: uniq([K, STONE[0], STONE[1], STONE[2], STONE[3], STONE[4], STONE[5], IRON[0]]),
  command_pad: uniq([K, STONE[0], STONE[1], STONE[2], STONE[3], STONE[4], STONE[5], STONE[6], IRON[0], IRON[1]]),
  blast_deflector: uniq([K, STONE[0], STONE[1], STONE[2], STONE[3], STONE[4], IRON[0]]),
  apron_worn: uniq([STONE[0], STONE[1], STONE[2], STONE[3], STONE[4], STONE[5], DIRT[1], DIRT[2]]),
  grass_tarmac_apron: uniq([K, ...MEADOW, STONE[0], STONE[1], STONE[2], STONE[3], STONE[4], STONE[5]]),
  grass_dirt_road: uniq([K, ...MEADOW, ...DIRT]),
};

for (const [k, cols] of Object.entries(TILE_PALS)) {
  for (const hex of cols) {
    if (!STAGE_ALLOWED.has(hex)) throw new Error(`TILE_PALS.${k} has off-palette hex ${hex}`);
  }
}

// ── Landmark specs (9 existing IDs preserved + 3 new rural/airfield set-pieces) ──
const LANDMARK_SPECS = [
  { type: 'farmhouse', w: 60, h: 56, shadow: LANDMARK_SHADOW_TIERS.medium, orphanPasses: 1, maxDim: 50 },
  { type: 'stone_barn', w: 62, h: 56, shadow: LANDMARK_SHADOW_TIERS.medium, orphanPasses: 1, maxDim: 52 },
  { type: 'watermill', w: 60, h: 58, shadow: LANDMARK_SHADOW_TIERS.medium, orphanPasses: 1, maxDim: 50 },
  { type: 'stone_wall', w: 60, h: 54, shadow: LANDMARK_SHADOW_TIERS.low, orphanPasses: 1, maxDim: 50 },
  { type: 'haystacks', w: 58, h: 56, shadow: LANDMARK_SHADOW_TIERS.lowMed, orphanPasses: 1, maxDim: 48 },
  { type: 'ruined_tower', w: 58, h: 58, shadow: LANDMARK_SHADOW_TIERS.medTall, orphanPasses: 1, maxDim: 48 },
  { type: 'radio_hut', w: 58, h: 58, shadow: LANDMARK_SHADOW_TIERS.medium, orphanPasses: 1, maxDim: 48 },
  { type: 'parked_trucks', w: 58, h: 54, shadow: LANDMARK_SHADOW_TIERS.low, orphanPasses: 1, maxDim: 48 },
  { type: 'quonset_bay', w: 62, h: 54, shadow: LANDMARK_SHADOW_TIERS.medium, orphanPasses: 1, maxDim: 52 },
  { type: 'control_tower', w: 56, h: 56, shadow: LANDMARK_SHADOW_TIERS.tall, orphanPasses: 1, maxDim: 46 },
  { type: 'chapel_courtyard', w: 64, h: 60, shadow: LANDMARK_SHADOW_TIERS.medTall, orphanPasses: 1, maxDim: 54 },
  { type: 'wind_silo', w: 60, h: 58, shadow: LANDMARK_SHADOW_TIERS.tall, orphanPasses: 1, maxDim: 50 },
];

for (const s of LANDMARK_SPECS) {
  if (/hangar|bunker|depot|battery/.test(s.type)) throw new Error(`forbidden landmark id word: ${s.type}`);
}

const PLATE_SPECS = [
  { name: 'deck_plate', cacheKey: 'w1a_plate_deck_plate', seamless: true },
  { name: 'command_pad', cacheKey: 'w1a_plate_command_pad', seamless: false },
  { name: 'blast_deflector', cacheKey: 'w1a_plate_blast_deflector', seamless: true },
  { name: 'apron_worn', cacheKey: 'w1a_plate_apron_worn', seamless: true },
];

const WANG_SPECS = [
  { name: 'grass_tarmac_apron', cacheKey: 'w1a_wang_grass_tarmac_apron' },
  { name: 'grass_dirt_road', cacheKey: 'w1a_wang_grass_dirt_road' },
];

// ── Curated selections (filled after visually inspecting contact sheets!) ──
const CURATED = {
  landmarks: {
    // Visually inspected from 16-candidate contact sheets (native 1x, zero nearest-neighbor distortion)
    farmhouse: { cacheKey: 'w1a_lm_farmhouse', index: 5, maxDim: null, shadowThreshold: -0.45 },
    stone_barn: { cacheKey: 'w1a_lm_stone_barn', index: 13, maxDim: null },
    watermill: { cacheKey: 'w1a_lm_watermill', index: 6, maxDim: null },
    stone_wall: { cacheKey: 'w1a_lm_stone_wall', index: 11, maxDim: null },
    haystacks: { cacheKey: 'w1a_lm_haystacks', index: 5, maxDim: null },
    ruined_tower: { cacheKey: 'w1a_lm_ruined_tower', index: 7, maxDim: null },
    radio_hut: { cacheKey: 'w1a_lm_radio_hut', index: 6, maxDim: null },
    parked_trucks: { cacheKey: 'w1a_lm_parked_trucks', index: 6, maxDim: null },
    quonset_bay: { cacheKey: 'w1a_lm_quonset_bay_r2', index: 10, maxDim: null },
    control_tower: { cacheKey: 'w1a_lm_control_tower', index: 2, maxDim: null },
    chapel_courtyard: { cacheKey: 'w1a_lm_chapel_courtyard', index: 9, maxDim: null },
    wind_silo: { cacheKey: 'w1a_lm_wind_silo', index: 7, maxDim: null },
  },
  plates: {
    deck_plate: { cacheKey: 'w1a_plate_deck_plate', index: 1, seamBlendPx: 0, orphanPasses: 1 },
    command_pad: { cacheKey: 'w1a_plate_command_pad', index: 5, seamBlendPx: 0, orphanPasses: 0 },
    blast_deflector: { cacheKey: 'w1a_plate_blast_deflector', index: 0, seamBlendPx: 0, orphanPasses: 1 },
    apron_worn: { cacheKey: 'w1a_plate_apron_worn', index: 4, seamBlendPx: 0, orphanPasses: 0 },
  },
  wang: {
    grass_tarmac_apron: { cacheKey: 'w1a_wang_grass_tarmac_apron_r2' },
    grass_dirt_road: { cacheKey: 'w1a_wang_grass_dirt_road' },
  },
};

// ── PixelLab job definitions (190 base gens) ──
const TOP = 'pure orthographic top-down 90-degree overhead bird-eye view, camera pointing straight down, completely flat roof plan view, no side walls visible, no isometric tilt, 16-bit sunlit arcade pixel art,';
const TAIL = 'single key light from top-left, crisp bright lit north-west bevels and dark south-east edges, bold chunky clean pixel clusters, no dither, no text, no ground shadow, no drop shadow, no weapons, no guns, no turrets, transparent background';

const lmJob = (type, subject, seed, keyOverride = null, sizeOverride = null) => {
  const spec = LANDMARK_SPECS.find((s) => s.type === type);
  const w = sizeOverride?.w ?? spec.w;
  const h = sizeOverride?.h ?? spec.h;
  return {
    cacheKey: keyOverride ?? `w1a_lm_${type}`,
    endpoint: '/generate-image-v2',
    mode: 'async-image',
    cost: 10,
    kind: 'landmark',
    subjectType: type,
    body: () => ({
      description: `${TOP} ${subject}, ${TAIL}`,
      image_size: { width: w, height: h },
      no_background: true,
      target_palette: { colors: LM_PALS[type], max_colors: 16 },
      seed,
    }),
  };
};

const plateJob = (name, description, seed, keyOverride = null) => ({
  cacheKey: keyOverride ?? `w1a_plate_${name}`,
  endpoint: '/generate-image-v2',
  mode: 'async-image',
  cost: 10,
  kind: 'plate',
  subjectType: name,
  body: () => ({
    description,
    image_size: { width: 64, height: 64 },
    no_background: false,
    target_palette: { colors: TILE_PALS[name], max_colors: TILE_PALS[name].length },
    seed,
  }),
});

function ensureTerrainRefs() {
  mkdirSync(RAW_DIR, { recursive: true });
  const meadowRef = join(RAW_DIR, 'ref_meadow16.png');
  if (!existsSync(meadowRef)) {
    const src = readPng(join(TILE_SRC_DIR, 'nb3_core_s1_meadow.png'));
    writePng(meadowRef, crop(src, 0, 0, 16, 16));
  }
  const earthRef = join(RAW_DIR, 'ref_earth16.png');
  if (!existsSync(earthRef)) {
    const src = readPng(join(TILE_SRC_DIR, 'nb3_core_s1_earth.png'));
    writePng(earthRef, crop(src, 0, 0, 16, 16));
  }
  const tarmacRef = join(RAW_DIR, 'ref_tarmac16.png');
  if (!existsSync(tarmacRef)) {
    const data = new Uint8Array(16 * 16 * 4);
    const fill = hexToRgb(STONE[3]);
    const seam = hexToRgb(STONE[2]);
    const lit = hexToRgb(STONE[4]);
    for (let y = 0; y < 16; y++) {
      for (let x = 0; x < 16; x++) {
        const c = (x === 0 || y === 0) ? seam : (x === 1 || y === 1) ? lit : fill;
        data.set([...c, 255], (y * 16 + x) * 4);
      }
    }
    writePng(tarmacRef, { width: 16, height: 16, data });
  }
  return { meadowRef, earthRef, tarmacRef };
}

const MEADOW_LOWER = 'top-down 16-bit arcade pixel art calm sunlit emerald alpine meadow grass pasture, broad smooth medium-green turf with sparse delicate light-green grass blades, no dark holes, no flowers';

const JOBS = [
  // ── 12 Landmarks (120 base gens) ──
  lmJob(
    'farmhouse',
    'a peaceful sunlit alpine rural stone farmhouse roof plan seen strictly from straight above: L-shaped steep pitched warm terracotta red-tile gable roof with ridge beam and small grey stone chimney, pale cream limestone porch step and tiny cobbled courtyard border with a small patch of green kitchen-garden hedge',
    9101,
  ),
  lmJob(
    'stone_barn',
    'a rustic highland limestone hay barn seen strictly from straight above: rectangular pitched weathered blue-slate shingle gable roof with a central ridge skylight hatch and pale stone wall coping, small attached timber lean-to shed with neatly stacked weathered wooden planks and pale straw bales on a stone pad',
    9102,
  ),
  lmJob(
    'watermill',
    'a charming alpine riverside stone watermill cottage seen strictly from straight above: rectangular pitched warm terracotta red-tile roof with a small chimney and pale limestone walls, a prominent brown wooden overshot paddle waterwheel mounted along the left side with a short wooden sluice trough and stacked burlap grain sacks',
    9103,
  ),
  lmJob(
    'stone_wall',
    'a rustic highland dry-stone livestock paddock courtyard seen strictly from straight above: low U-shaped thick weathered grey limestone field walls enclosing a warm golden packed-earth farmyard patch, mossy stone coping, a weathered brown timber rail fence gate across one side and a small wooden water trough',
    9104,
  ),
  lmJob(
    'haystacks',
    'a peaceful countryside cluster of four rounded golden-tan harvest haystacks seen strictly from straight above: three large and one smaller domed muted warm-ochre straw haystacks with radial bundled texture resting tightly together on a small irregular packed-earth threshing ring with a tiny wooden farm cart wheel',
    9105,
  ),
  lmJob(
    'ruined_tower',
    'an ancient crumbling highland stone watchtower ruin seen strictly from straight above: thick circular weathered grey limestone masonry ring wall with broken jagged gaps in the battlements, exposed dark rubble-filled hollow circular interior floor, fallen stone blocks and dark green creeping ivy and moss',
    9106,
  ),
  lmJob(
    'radio_hut',
    'a small civilian alpine airfield weather and radio station hut seen strictly from straight above: rectangular concrete pad holding a compact pitched corrugated steel-grey roofed shed, a slender wire-frame lattice communications antenna mast and small white-rimmed directional weather vane on the corner, two tiny wooden supply crates',
    9107,
  ),
  lmJob(
    'parked_trucks',
    'a peaceful non-military rural supply loading dock seen strictly from straight above: a small weathered brown timber-plank loading platform with stacked cream burlap sacks and wooden crates, with two small parked vintage civilian canvas-tarped flatbed utility carts tucked neatly side by side beside the dock, soft rounded pale-cream cloth covers, muted olive-tan cabs, zero armor, zero weapons, clearly civilian decorative',
    9108,
  ),
  lmJob(
    'quonset_bay',
    'a classic arched semi-cylindrical corrugated-steel Quonset Nissen airfield shelter hut seen strictly from straight above: curved ribbed weathered muted sage-olive and slate-grey barrel roof showing parallel vertical corrugation ridges and a bright sunlit north-west crest on a neat pale grey concrete apron pad, small side concrete vestibule with a tiny rusted roof vent pipe',
    9109,
  ),
  lmJob(
    'quonset_bay',
    'a compact vintage 1940s arched semi-cylindrical corrugated-steel Quonset Nissen airfield shelter hut centered with generous transparent margin on all four sides, seen strictly from straight above: neat rectangular pale warm-grey concrete apron pad with a clean curved sage-olive corrugated metal barrel-vault roof running horizontally, bold crisp sunlit upper-north ridge highlight smoothly stepping to cool dark-olive lower-south curvature shadow, crisp evenly spaced parallel corrugation ribs, two tiny dark circular roof ventilators, clean small entry vestibule on the south side, NO rust blotches, NO dirt stains, NO clutter',
    9209,
    'w1a_lm_quonset_bay_r2',
    { w: 72, h: 56 },
  ),
  lmJob(
    'control_tower',
    'a vintage 1940s sunlit allied civilian highland airfield control tower seen strictly from straight above: square pale warm-grey concrete base roof with narrow railing walkway, topped by a centered octagonal observation cab ringed with crisp cool slate-blue glass windows and a flat dark-slate roof with a tiny red-oxide rotating anemometer wind-vane and beacon mast',
    9110,
  ),
  lmJob(
    'chapel_courtyard',
    'a peaceful sunlit alpine village stone chapel and walled garden courtyard seen strictly from straight above: rectangular pale limestone chapel nave with a warm terracotta red-tile pitched gable roof, square corner stone belfry bell-tower topped with a steep pyramidal dark blue-slate spire roof, beside a neat low stone-walled courtyard with a stone cross-path and three small dark emerald cypress trees',
    9111,
  ),
  lmJob(
    'wind_silo',
    'a peaceful sunlit rural alpine farm grain silo and wooden windmill seen strictly from straight above: tall round pale grey limestone cylindrical grain silo with a conical dark blue-slate dome cap, paired beside a slender slatted brown-timber four-blade windmill vane rotor and a small attached terracotta-roofed wooden granary shed',
    9112,
  ),

  // ── 2 Pro 16x16 Wang sets (30 base gens) ──
  {
    cacheKey: 'w1a_wang_grass_tarmac_apron',
    endpoint: '/create-tileset',
    mode: 'tileset',
    cost: 15,
    kind: 'wang',
    subjectType: 'grass_tarmac_apron',
    body: () => {
      const { meadowRef, tarmacRef } = ensureTerrainRefs();
      return {
        lower_description: MEADOW_LOWER,
        upper_description: 'top-down 16-bit arcade pixel art calm weathered pale grey-slate concrete and tarmac airfield apron surface, smooth low-contrast poured concrete with faint expansion seams and mild wear',
        transition_description: 'crisp weathered concrete airfield apron curb and slightly cracked tarmac edge meeting sunlit emerald meadow grass, sparse tiny grass tufts along the curb seam and a crisp thin dark cast shadow on the lower-right side',
        tile_size: { width: 16, height: 16 },
        mode: 'pro',
        view: 'high top-down',
        transition_size: 0.25,
        roundness: 0.7,
        boundary_amplitude: 0.14,
        boundary_seed: 19,
        lower_reference_image: pngFileToApiImage(meadowRef),
        upper_reference_image: pngFileToApiImage(tarmacRef),
        target_palette: { colors: TILE_PALS.grass_tarmac_apron },
        seed: 9121,
      };
    },
  },
  {
    cacheKey: 'w1a_wang_grass_tarmac_apron_r2',
    endpoint: '/create-tileset',
    mode: 'tileset',
    cost: 15,
    kind: 'wang',
    subjectType: 'grass_tarmac_apron',
    body: () => {
      const { meadowRef } = ensureTerrainRefs();
      const apronRef = join(RAW_DIR, 'ref_apron16_r2.png');
      const apronSrc = join(RAW_DIR, 'w1a_plate_apron_worn', 'raw_4.png');
      if (existsSync(apronSrc)) {
        // Interior 16x16 slab body from curated apron_worn #4 (no dark border line!)
        writePng(apronRef, crop(readPng(apronSrc), 42, 42, 16, 16));
      } else {
        const data = new Uint8Array(16 * 16 * 4);
        const c = hexToRgb(STONE[4]);
        for (let i = 0; i < 256; i++) data.set([...c, 255], i * 4);
        writePng(apronRef, { width: 16, height: 16, data });
      }
      return {
        lower_description: MEADOW_LOWER,
        upper_description: 'top-down 16-bit arcade pixel art calm smooth sunlit warm-grey weathered poured concrete airfield apron surface, flat uniform medium-light warm grey concrete with minimal subtle texture, NO border frame lines',
        transition_description: 'weathered warm-grey concrete airfield apron edge and thin bevelled concrete curb meeting sunlit emerald meadow grass, clean slightly worn border with a crisp narrow dark lower-right shadow lip and sparse tiny grass tufts at the edge',
        tile_size: { width: 16, height: 16 },
        mode: 'pro',
        view: 'high top-down',
        transition_size: 0.25,
        roundness: 0.65,
        boundary_amplitude: 0.10,
        boundary_seed: 23,
        lower_reference_image: pngFileToApiImage(meadowRef),
        upper_reference_image: pngFileToApiImage(apronRef),
        target_palette: { colors: TILE_PALS.grass_tarmac_apron },
        seed: 9221,
      };
    },
  },
  {
    cacheKey: 'w1a_wang_grass_dirt_road',
    endpoint: '/create-tileset',
    mode: 'tileset',
    cost: 15,
    kind: 'wang',
    subjectType: 'grass_dirt_road',
    body: () => {
      const { meadowRef, earthRef } = ensureTerrainRefs();
      return {
        lower_description: MEADOW_LOWER,
        upper_description: 'top-down 16-bit arcade pixel art calm sunlit golden-ochre packed-earth dirt road and rural farm clearing, warm dusty tan-brown compacted soil with subtle gentle pebble and wear variation',
        transition_description: 'worn organic golden packed-earth dirt road verge blending cleanly into sunlit emerald meadow grass with soft rounded grassy tufts overhanging the soil and a subtle darker brown shadowed rim on lower-right',
        tile_size: { width: 16, height: 16 },
        mode: 'pro',
        view: 'high top-down',
        transition_size: 0.25,
        roundness: 1.15,
        boundary_amplitude: 0.22,
        boundary_seed: 31,
        lower_reference_image: pngFileToApiImage(meadowRef),
        upper_reference_image: pngFileToApiImage(earthRef),
        target_palette: { colors: TILE_PALS.grass_dirt_road },
        seed: 9122,
      };
    },
  },

  // ── 4 Seamless 64x64 Terrain Plates (40 base gens) ──
  plateJob(
    'deck_plate',
    'seamless tileable pure orthographic top-down 16-bit arcade pixel art low-contrast industrial fortress armored deck plating, large interlocking weathered warm-grey concrete and riveted slate-steel floor slabs aligned squarely to the tile grid, subtle thin dark expansion seams, faint recessed corner bolt clusters, very mild oil smudge and grime wear, calm readable low-contrast mid-grey surface with NO bright highlights, NO busy noise, NO yellow stripes, NO border',
    9131,
  ),
  plateJob(
    'command_pad',
    'pure orthographic top-down 90-degree overhead 16-bit arcade pixel art heavy industrial armored fortress command landing pad plate filling the full square 64x64 tile: square weathered steel-grey reinforced deck frame enclosing a centered octagonal recessed armored turntable ring with radial expansion seam lines, four heavy beveled corner anchor tie-down plates with tiny muted dark iron-oxide rivets, low-contrast mid-to-dark slate grey and warm grey tones for calm background readability, NO bright yellow, NO magenta, NO text, NO letters, NO numbers, NO glowing lights',
    9132,
  ),
  plateJob(
    'blast_deflector',
    'seamless tileable pure orthographic top-down 90-degree overhead 16-bit arcade pixel art recessed heavy industrial armored exhaust blast deflector and steel louver ventilation grate panel, thick parallel horizontal slatted dark slate-steel blast deflector vanes with sunlit mid-grey top edges and deep near-black recessed shadow slots between louvers, heavy vertical dark-steel cross-girder ribs with tiny faint rust-brown rivets, crisp geometric pixel clusters, NO glowing fire, NO yellow stripes, NO border',
    9133,
  ),
  plateJob(
    'apron_worn',
    'seamless tileable pure orthographic top-down 90-degree overhead 16-bit arcade pixel art calm weathered sunlit airfield concrete and tarmac apron surface, broad low-contrast warm-grey poured concrete slabs with very subtle faint expansion joints, soft gentle weathering patches, sparse tiny hairline cracks and faint dusty brownish tire-scuff variation, calm flat mid-tone surface suitable for crisp painted runway markings overlaid on top, NO painted lines, NO bright white patches, NO border',
    9134,
  ),
];

// ── Raster helpers ──
function crop(img, x, y, w, h) {
  const data = new Uint8Array(w * h * 4);
  for (let r = 0; r < h; r++) {
    data.set(img.data.subarray(((y + r) * img.width + x) * 4, ((y + r) * img.width + x + w) * 4), r * w * 4);
  }
  return { width: w, height: h, data };
}

function blit(dst, src, dx, dy) {
  for (let y = 0; y < src.height; y++) {
    const ty = dy + y;
    if (ty < 0 || ty >= dst.height) continue;
    for (let x = 0; x < src.width; x++) {
      const tx = dx + x;
      if (tx < 0 || tx >= dst.width) continue;
      const so = (y * src.width + x) * 4;
      const sa = src.data[so + 3];
      if (sa === 0) continue;
      const doff = (ty * dst.width + tx) * 4;
      if (sa === 255) {
        dst.data[doff] = src.data[so];
        dst.data[doff + 1] = src.data[so + 1];
        dst.data[doff + 2] = src.data[so + 2];
        dst.data[doff + 3] = 255;
      } else {
        const a = sa / 255;
        dst.data[doff] = Math.round(src.data[so] * a + dst.data[doff] * (1 - a));
        dst.data[doff + 1] = Math.round(src.data[so + 1] * a + dst.data[doff + 1] * (1 - a));
        dst.data[doff + 2] = Math.round(src.data[so + 2] * a + dst.data[doff + 2] * (1 - a));
        dst.data[doff + 3] = 255;
      }
    }
  }
}

function fillRect(img, x, y, w, h, rgb) {
  for (let yy = Math.max(0, y); yy < Math.min(img.height, y + h); yy++) {
    for (let xx = Math.max(0, x); xx < Math.min(img.width, x + w); xx++) {
      img.data.set([rgb[0], rgb[1], rgb[2], 255], (yy * img.width + xx) * 4);
    }
  }
}

function fitMaxDim(img, maxDim) {
  const cur = Math.max(img.width, img.height);
  if (!maxDim || cur <= maxDim) return img;
  const s = maxDim / cur;
  const w = Math.max(1, Math.round(img.width * s));
  const h = Math.max(1, Math.round(img.height * s));
  const data = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    const sy = Math.min(img.height - 1, Math.floor((y + 0.5) / s));
    for (let x = 0; x < w; x++) {
      const sx = Math.min(img.width - 1, Math.floor((x + 0.5) / s));
      data.set(img.data.subarray((sy * img.width + sx) * 4, (sy * img.width + sx) * 4 + 4), (y * w + x) * 4);
    }
  }
  return { width: w, height: h, data };
}

function scrubBannedColors(img) {
  const out = { width: img.width, height: img.height, data: img.data.slice() };
  const [yr, yg, yb] = hexToRgb(DIRT[3]); // muted warm ochre
  const [mr, mg, mb] = hexToRgb(BRICK[2]); // muted terracotta
  for (let i = 0; i < out.data.length; i += 4) {
    if (out.data[i + 3] < 128) continue;
    const r = out.data[i], g = out.data[i + 1], b = out.data[i + 2];
    const { h, s, v } = rgbToHsv(r, g, b);
    if (h >= 38 && h <= 64 && s > 0.58 && v > 0.68) {
      out.data[i] = yr; out.data[i + 1] = yg; out.data[i + 2] = yb;
    } else if (h >= 275 && h <= 345 && s > 0.5 && v > 0.5) {
      out.data[i] = mr; out.data[i + 1] = mg; out.data[i + 2] = mb;
    }
  }
  return out;
}

function measureTileCheckerboard(img, tx = 0, ty = 0) {
  const at = (x, y) => {
    const o = ((ty + y) * img.width + (tx + x)) * 4;
    return (img.data[o] << 16) | (img.data[o + 1] << 8) | img.data[o + 2];
  };
  let d = 0;
  for (let y = 1; y < 15; y++) {
    for (let x = 1; x < 15; x++) {
      const p = at(x, y), n = at(x - 1, y);
      if (n === p || at(x + 1, y) !== n || at(x, y - 1) !== n || at(x, y + 1) !== n) continue;
      if (at(x - 1, y - 1) === p && at(x + 1, y + 1) === p && at(x - 1, y + 1) === p && at(x + 1, y - 1) === p) d++;
    }
  }
  return d / 256;
}

function suppressCheckerboard(img, maxFrac = 0.08) {
  const out = { width: img.width, height: img.height, data: img.data.slice() };
  const at = (x, y) => {
    const o = (y * out.width + x) * 4;
    return (out.data[o] << 16) | (out.data[o + 1] << 8) | out.data[o + 2];
  };
  for (let pass = 0; pass < 4; pass++) {
    let anyBad = false;
    for (let ty = 0; ty + 16 <= out.height; ty += 16) {
      for (let tx = 0; tx + 16 <= out.width; tx += 16) {
        if (measureTileCheckerboard(out, tx, ty) <= maxFrac) continue;
        anyBad = true;
        for (let y = ty + 1; y < ty + 15; y++) {
          for (let x = tx + 1; x < tx + 15; x++) {
            if (((x + y) & 1) !== 0) continue;
            const p = at(x, y), n = at(x - 1, y);
            if (n === p || at(x + 1, y) !== n || at(x, y - 1) !== n || at(x, y + 1) !== n) continue;
            if (at(x - 1, y - 1) === p && at(x + 1, y + 1) === p && at(x - 1, y + 1) === p && at(x + 1, y - 1) === p) {
              const no = (y * out.width + x - 1) * 4;
              const o = (y * out.width + x) * 4;
              out.data[o] = out.data[no];
              out.data[o + 1] = out.data[no + 1];
              out.data[o + 2] = out.data[no + 2];
            }
          }
        }
      }
    }
    if (!anyBad) break;
  }
  return out;
}

// Tiny 3x5 bitmap font for labeled contact sheets (digits + uppercase + _-)
const FONT = {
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
  'A': ['010', '101', '111', '101', '101'],
  'B': ['110', '101', '110', '101', '110'],
  'C': ['111', '100', '100', '100', '111'],
  'D': ['110', '101', '101', '101', '110'],
  'E': ['111', '100', '110', '100', '111'],
  'F': ['111', '100', '110', '100', '100'],
  'G': ['111', '100', '101', '101', '111'],
  'H': ['101', '101', '111', '101', '101'],
  'I': ['111', '010', '010', '010', '111'],
  'K': ['101', '101', '110', '101', '101'],
  'L': ['100', '100', '100', '100', '111'],
  'M': ['101', '111', '111', '101', '101'],
  'N': ['111', '101', '101', '101', '101'],
  'O': ['111', '101', '101', '101', '111'],
  'P': ['111', '101', '111', '100', '100'],
  'Q': ['111', '101', '101', '111', '001'],
  'R': ['110', '101', '110', '101', '101'],
  'S': ['111', '100', '111', '001', '111'],
  'T': ['111', '010', '010', '010', '010'],
  'U': ['101', '101', '101', '101', '111'],
  'V': ['101', '101', '101', '101', '010'],
  'W': ['101', '101', '111', '111', '101'],
  'X': ['101', '101', '010', '101', '101'],
  'Y': ['101', '101', '010', '010', '010'],
  '_': ['000', '000', '000', '000', '111'],
  '-': ['000', '000', '111', '000', '000'],
  ':': ['000', '010', '000', '010', '000'],
  ' ': ['000', '000', '000', '000', '000'],
};

function drawText(img, text, x, y, rgb = [255, 255, 255], scale = 2) {
  let cx = x;
  for (const ch of text.toUpperCase()) {
    const g = FONT[ch] ?? FONT[' '];
    for (let r = 0; r < 5; r++) {
      for (let c = 0; c < 3; c++) {
        if (g[r][c] === '1') fillRect(img, cx + c * scale, y + r * scale, scale, scale, rgb);
      }
    }
    cx += 4 * scale;
  }
}

// ── Budget & API safety ──
function laneSpent() {
  const p = join(RAW_DIR, 'usage-ledger.jsonl');
  if (!existsSync(p)) return 0;
  let total = 0;
  for (const line of readFileSync(p, 'utf8').split('\n')) {
    if (!line.trim()) continue;
    const e = JSON.parse(line);
    if (e.usage?.type !== 'generations') {
      throw new Error(`ABORT: non-generation usage recorded for ${e.cacheKey}: ${JSON.stringify(e.usage)}`);
    }
    total += e.usage.generations ?? 0;
  }
  return total;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function runJobSafe(job) {
  const metaPath = join(RAW_DIR, job.cacheKey, 'meta.json');
  if (existsSync(metaPath)) {
    const cached = JSON.parse(readFileSync(metaPath, 'utf8'));
    console.log(`  [cache] ${job.cacheKey} (${cached.files?.length ?? cached.tiles?.length ?? 0} outputs)`);
    return cached;
  }
  for (let attempt = 1; attempt <= 4; attempt++) {
    if (existsSync(metaPath)) return JSON.parse(readFileSync(metaPath, 'utf8'));
    const spent = laneSpent();
    if (spent + job.cost > LANE_BUDGET) {
      throw new Error(`ABORT: lane budget exceeded (${spent} + ${job.cost} > ${LANE_BUDGET}) before ${job.cacheKey}`);
    }
    const bal = await getBalance();
    const left = bal.subscription?.generations ?? 0;
    if (left < job.cost + MIN_LEFT) {
      throw new Error(`ABORT: subscription balance ${left} < ${job.cost + MIN_LEFT} (MIN_LEFT=${MIN_LEFT}) before ${job.cacheKey}`);
    }
    console.log(`  [gen] ${job.cacheKey} (${job.endpoint}, ${job.cost} gens) | lane=${spent}/${LANE_BUDGET} | sub=${left.toFixed(1)}`);
    try {
      const meta = await generateCached({
        cacheKey: job.cacheKey,
        endpoint: job.endpoint,
        body: job.body(),
        mode: job.mode,
        rawDir: RAW_DIR,
      });
      for (const u of meta.usage ?? []) {
        if (u.type !== 'generations') {
          throw new Error(`ABORT: unexpected usage type ${u.type} on ${job.cacheKey}`);
        }
      }
      console.log(`    -> ok (${meta.files?.length ?? meta.tiles?.length ?? 0} outputs) | lane=${laneSpent()}/${LANE_BUDGET}`);
      return meta;
    } catch (err) {
      const status = err?.status ?? 0;
      const isBilling = status === 402 || /credit|quota|balance|billing/i.test(err?.message ?? '');
      const retryable = !isBilling && (status === 429 || (status >= 500 && status < 600));
      if (retryable && attempt <= 3) {
        const delayMs = attempt * 5000;
        console.log(`    -> HTTP ${status} retry ${attempt}/3 after ${delayMs}ms: ${err.message}`);
        await sleep(delayMs);
        continue;
      }
      throw err;
    }
  }
}

// ── Contact sheet generation ──
function buildContactSheet(cacheKey, meta, { bgHex = '#547d52', scale = 2, cols = 6, tile2x = false } = {}) {
  mkdirSync(SHEETS_DIR, { recursive: true });
  const files = meta.files ?? [];
  if (!files.length) return;
  const imgs = files.map((f) => readPng(f));
  const rawW = Math.max(...imgs.map((i) => i.width)) * (tile2x ? 2 : 1);
  const rawH = Math.max(...imgs.map((i) => i.height)) * (tile2x ? 2 : 1);
  const cellW = rawW * scale + 12;
  const cellH = rawH * scale + 24;
  const useCols = Math.min(cols, imgs.length);
  const rows = Math.ceil(imgs.length / useCols);
  const sheet = { width: useCols * cellW + 4, height: rows * cellH + 4, data: new Uint8Array((useCols * cellW + 4) * (rows * cellH + 4) * 4) };
  fillRect(sheet, 0, 0, sheet.width, sheet.height, [20, 24, 32]);
  const bgRgb = hexToRgb(bgHex);
  const bgAlt = bgRgb.map((v) => Math.max(0, v - 10));

  for (let i = 0; i < imgs.length; i++) {
    const col = i % useCols;
    const row = Math.floor(i / useCols);
    const ox = 2 + col * cellW;
    const oy = 2 + row * cellH;
    fillRect(sheet, ox + 4, oy + 4, rawW * scale, rawH * scale, bgRgb);
    if (!tile2x) {
      for (let cy = 0; cy < rawH; cy += 8) {
        for (let cx = 0; cx < rawW; cx += 8) {
          if (((cx + cy) >> 3) & 1) fillRect(sheet, ox + 4 + cx * scale, oy + 4 + cy * scale, Math.min(8, rawW - cx) * scale, Math.min(8, rawH - cy) * scale, bgAlt);
        }
      }
    }
    let src = imgs[i];
    if (tile2x) {
      const tiled = { width: src.width * 2, height: src.height * 2, data: new Uint8Array(src.width * 2 * src.height * 2 * 4) };
      blit(tiled, src, 0, 0);
      blit(tiled, src, src.width, 0);
      blit(tiled, src, 0, src.height);
      blit(tiled, src, src.width, src.height);
      src = tiled;
    }
    const up = scaleNearest(src, scale);
    const px = ox + 4 + Math.floor((rawW * scale - up.width) / 2);
    const py = oy + 4 + Math.floor((rawH * scale - up.height) / 2);
    blit(sheet, up, px, py);
    const tr = !tile2x ? trimAlpha(imgs[i]) : imgs[i];
    drawText(sheet, `${i} ${tr.width}X${tr.height}`, ox + 6, oy + rawH * scale + 8, [240, 240, 240], 2);
  }
  const outPath = join(SHEETS_DIR, `${cacheKey}.png`);
  writePng(outPath, sheet);
}

function cornerMask(c) {
  return (c.NW === 'upper' ? 1 : 0) | (c.NE === 'upper' ? 2 : 0) | (c.SW === 'upper' ? 4 : 0) | (c.SE === 'upper' ? 8 : 0);
}
function maskCorners(m) {
  return { NW: m & 1 ? 'upper' : 'lower', NE: m & 2 ? 'upper' : 'lower', SW: m & 4 ? 'upper' : 'lower', SE: m & 8 ? 'upper' : 'lower' };
}

function buildWangSheet(cacheKey, meta) {
  mkdirSync(SHEETS_DIR, { recursive: true });
  const byMask = new Map();
  for (const t of meta.tiles ?? []) byMask.set(cornerMask(t.corners), readPng(t.file));
  const scale = 4;
  const cell = 16 * scale + 8;
  const sheet = { width: 4 * cell + 4, height: 4 * (cell + 14) + 4, data: new Uint8Array((4 * cell + 4) * (4 * (cell + 14) + 4) * 4) };
  fillRect(sheet, 0, 0, sheet.width, sheet.height, [20, 24, 32]);
  for (let m = 0; m < 16; m++) {
    const col = m % 4, row = Math.floor(m / 4);
    const ox = 2 + col * cell, oy = 2 + row * (cell + 14);
    const tile = byMask.get(m);
    if (tile) blit(sheet, scaleNearest(tile, scale), ox + 4, oy + 4);
    drawText(sheet, `M${String(m).padStart(2, '0')}`, ox + 6, oy + 4 + 16 * scale + 4, [240, 240, 240], 2);
  }
  writePng(join(SHEETS_DIR, `${cacheKey}.png`), sheet);
}

function buildAllSheets() {
  for (const job of JOBS) {
    const metaPath = join(RAW_DIR, job.cacheKey, 'meta.json');
    if (!existsSync(metaPath)) continue;
    const meta = JSON.parse(readFileSync(metaPath, 'utf8'));
    if (job.kind === 'landmark') {
      const bg = ['quonset_bay', 'control_tower', 'radio_hut'].includes(job.subjectType) ? '#999990' : '#547d52';
      buildContactSheet(job.cacheKey, meta, { bgHex: bg, scale: 2, cols: 6 });
    } else if (job.kind === 'plate') {
      buildContactSheet(job.cacheKey, meta, { bgHex: '#343b48', scale: 2, cols: 4, tile2x: job.subjectType !== 'command_pad' });
    } else if (job.kind === 'wang') {
      buildWangSheet(job.cacheKey, meta);
    }
  }
  console.log(`contact sheets written to ${SHEETS_DIR}`);
}

// ── Curate mode: raw cache -> committed cleaned 1x sources ──
function runCurate() {
  mkdirSync(LM_SRC_DIR, { recursive: true });
  mkdirSync(TILE_SRC_DIR, { recursive: true });

  // Snapshot original committed kit once as kit_base.{png,json} so --build stays 100% deterministic
  const kitBasePng = join(TILES_DIR, 'kit_base.png');
  const kitBaseJson = join(TILES_DIR, 'kit_base.json');
  if (!existsSync(kitBasePng) || !existsSync(kitBaseJson)) {
    copyFileSync(join(TILES_DIR, 'kit.png'), kitBasePng);
    copyFileSync(join(TILES_DIR, 'kit.json'), kitBaseJson);
    console.log('snapshotted assets/tiles/core_s1/kit.{png,json} -> kit_base.{png,json}');
  }

  for (const spec of LANDMARK_SPECS) {
    const sel = CURATED.landmarks[spec.type];
    const meta = JSON.parse(readFileSync(join(RAW_DIR, sel.cacheKey, 'meta.json'), 'utf8'));
    const rawFile = meta.files[sel.index];
    if (!rawFile || !existsSync(rawFile)) throw new Error(`missing raw file for ${spec.type}: ${sel.cacheKey}[${sel.index}]`);
    let img = trimAlpha(readPng(rawFile));
    const maxDim = sel.maxDim !== undefined ? sel.maxDim : spec.maxDim;
    if (maxDim) img = fitMaxDim(img, maxDim);
    img = scrubBannedColors(img);
    const res = cleanImage(img, {
      paletteEntries: buildPaletteEntries(LM_PALS[spec.type]),
      maxColors: 16,
      lWeight: sel.lWeight ?? 1.15,
      orphanPasses: sel.orphanPasses ?? spec.orphanPasses,
      removeStraySpecks: true,
      selectiveOutline: true,
      outlineHex: K,
      shadowThreshold: sel.shadowThreshold ?? 0.08,
    });
    const out = trimAlpha(res.image);
    writePng(join(LM_SRC_DIR, `${spec.type}.png`), out);
    const st = analyzeImage(out);
    console.log(`  curated lm ${spec.type.padEnd(18)} ${sel.cacheKey}[${sel.index}] -> ${out.width}x${out.height} cols=${st.uniqueColors} de=${st.darkEdgeFraction}`);
  }

  for (const spec of PLATE_SPECS) {
    const sel = CURATED.plates[spec.name];
    const meta = JSON.parse(readFileSync(join(RAW_DIR, sel.cacheKey, 'meta.json'), 'utf8'));
    const rawFile = meta.files[sel.index];
    const res = cleanImage(readPng(rawFile), {
      targetW: 64,
      targetH: 64,
      paletteEntries: buildPaletteEntries(TILE_PALS[spec.name]),
      seamless: spec.seamless && (sel.seamBlendPx ?? 2) > 0,
      seamBlendPx: sel.seamBlendPx ?? (spec.seamless ? 2 : 0),
      orphanPasses: sel.orphanPasses ?? 1,
      lWeight: 1.2,
    });
    const out = suppressCheckerboard(res.image, 0.08);
    let worstD = 0;
    for (let ty = 0; ty < 64; ty += 16) for (let tx = 0; tx < 64; tx += 16) worstD = Math.max(worstD, measureTileCheckerboard(out, tx, ty));
    writePng(join(TILE_SRC_DIR, `pl_core_s1_${spec.name}.png`), out);
    console.log(`  curated plate ${spec.name.padEnd(16)} ${sel.cacheKey}[${sel.index}] -> 64x64 seam=${res.report.seamAfter?.maxRatio ?? '-'} dither=${(worstD * 100).toFixed(1)}%`);
  }

  for (const spec of WANG_SPECS) {
    const sel = CURATED.wang[spec.name];
    const meta = JSON.parse(readFileSync(join(RAW_DIR, sel.cacheKey, 'meta.json'), 'utf8'));
    const byMask = new Map();
    for (const t of meta.tiles) byMask.set(cornerMask(t.corners), readPng(t.file));
    const strip = { width: 256, height: 16, data: new Uint8Array(256 * 16 * 4) };
    let worstD = 0;
    for (let m = 0; m < 16; m++) {
      const rawT = byMask.get(m);
      if (!rawT) throw new Error(`wang ${spec.name} missing mask ${m}`);
      const res = cleanImage(rawT, {
        targetW: 16,
        targetH: 16,
        paletteEntries: buildPaletteEntries(TILE_PALS[spec.name]),
        seamless: m === 0 || m === 15,
        seamBlendPx: m === 0 || m === 15 ? 1 : 0,
        orphanPasses: 1,
        lWeight: 1.15,
      });
      const cleaned = suppressCheckerboard(res.image, 0.08);
      worstD = Math.max(worstD, measureTileCheckerboard(cleaned, 0, 0));
      blit(strip, cleaned, m * 16, 0);
    }
    writePng(join(TILE_SRC_DIR, `pl_core_s1_wang_${spec.name}.png`), strip);
    console.log(`  curated wang  ${spec.name.padEnd(20)} ${sel.cacheKey} -> 256x16 worstDither=${(worstD * 100).toFixed(1)}%`);
  }
}

// ── Build mode: 100% deterministic from committed sources ONLY ──
function runBuild(previewDir = null) {
  // 1. Landmarks sheet + manifest
  const sprites = [];
  for (const spec of LANDMARK_SPECS) {
    const srcPath = join(LM_SRC_DIR, `${spec.type}.png`);
    if (!existsSync(srcPath)) throw new Error(`missing committed landmark source: ${srcPath}`);
    const body = readPng(srcPath);
    const cols = new Set();
    for (let i = 0; i < body.data.length; i += 4) {
      if (body.data[i + 3] < 255) continue;
      const r = body.data[i], g = body.data[i + 1], b = body.data[i + 2];
      if (isForbiddenMagenta(r, g, b)) throw new Error(`${spec.type}: forbidden magenta ${rgbToHex(r, g, b)}`);
      if (isHazardYellow(r, g, b)) throw new Error(`${spec.type}: hazard yellow ${rgbToHex(r, g, b)}`);
      cols.add((r << 16) | (g << 8) | b);
    }
    if (cols.size > 16) throw new Error(`${spec.type}: ${cols.size} opaque colors > 16`);
    const st = analyzeImage(body);
    const img = addHardCastShadow(body, {
      dx: spec.shadow,
      dy: spec.shadow,
      shadowHex: LANDMARK_SHADOW_HEX,
      shadowAlpha: LANDMARK_SHADOW_ALPHA,
    });
    sprites.push({ spec, img, colors: cols.size, de: st.darkEdgeFraction });
  }

  const GAP = 2;
  const MAX_W = 280;
  let cx = GAP, cy = GAP, rowH = 0, sheetW = 0;
  const placed = sprites.map((s) => {
    if (cx + s.img.width + GAP > MAX_W) { cx = GAP; cy += rowH + GAP; rowH = 0; }
    const at = { x: cx, y: cy };
    cx += s.img.width + GAP;
    rowH = Math.max(rowH, s.img.height);
    sheetW = Math.max(sheetW, cx);
    return at;
  });
  const sheetH = cy + rowH + GAP;
  const sheet = { width: sheetW, height: sheetH, data: new Uint8Array(sheetW * sheetH * 4) };
  sprites.forEach((s, idx) => {
    const { x, y } = placed[idx];
    for (let r = 0; r < s.img.height; r++) {
      sheet.data.set(s.img.data.subarray(r * s.img.width * 4, (r + 1) * s.img.width * 4), ((y + r) * sheetW + x) * 4);
    }
  });
  const pngBuf = encodePng(sheet);
  writeFileSync(join(LM_DIR, 'landmarks.png'), pngBuf);
  const imageSha256 = createHash('sha256').update(pngBuf).digest('hex');
  const manifest = {
    version: 1,
    generator: 'tools/artgen/pixellab_w1a_core_s1.mjs (PixelLab v2 + clean.mjs + landmarkShadow.mjs)',
    image: 'landmarks.png',
    imageSha256,
    note: 'Decorative Core Sector 1 (Emerald Foothills) PixelLab set-pieces, top-left anchored, hard cast shadow baked (#0b0d1a, alpha 150). Map anchors v8_landmark_<type> resolve to v8p_lm_cs1_<type>.',
    sprites: sprites.map((s, idx) => ({
      id: `v8p_lm_cs1_${s.spec.type}`,
      x: placed[idx].x,
      y: placed[idx].y,
      w: s.img.width,
      h: s.img.height,
      anchorX: 0,
      anchorY: 0,
      layer: 'L0_Terrain',
      pixelScale: 1,
      silhouette: false,
      tags: ['landmark', 'decorative', 'core_s1', s.spec.type],
      colors: s.colors,
    })),
  };
  writeFileSync(join(LM_DIR, 'manifest.json'), `${JSON.stringify(manifest, null, 1)}\n`);
  console.log(`core_s1-landmarks: ${sprites.length} sprites -> ${sheetW}x${sheetH} sha256=${imageSha256.slice(0, 12)}`);
  for (const s of sprites) {
    console.log(`  v8p_lm_cs1_${s.spec.type.padEnd(18)} ${s.img.width}x${s.img.height} cols=${s.colors} de=${s.de}`);
  }

  // 2. Rebuild assets/tiles/core_s1/kit.{png,json} deterministically from kit_base + committed Wang strips
  const baseImg = readPng(join(TILES_DIR, 'kit_base.png'));
  const baseMeta = JSON.parse(readFileSync(join(TILES_DIR, 'kit_base.json'), 'utf8'));
  const dirtStrip = readPng(join(TILE_SRC_DIR, 'pl_core_s1_wang_grass_dirt_road.png'));
  const tarmacStrip = readPng(join(TILE_SRC_DIR, 'pl_core_s1_wang_grass_tarmac_apron.png'));

  const entries = [];
  for (const t of baseMeta.tiles) {
    if (t.transitionPair === 'meadow_dirt' && typeof t.maskBits === 'number') {
      entries.push({ ...t, rawSource: `pl_core_s1_wang_grass_dirt_road.png#m${t.maskBits}`, img: crop(dirtStrip, t.maskBits * 16, 0, 16, 16) });
    } else if (t.id === 'dirt_v0') {
      entries.push({ ...t, rawSource: 'pl_core_s1_wang_grass_dirt_road.png#m15', img: crop(dirtStrip, 15 * 16, 0, 16, 16) });
    } else {
      entries.push({ ...t, img: crop(baseImg, t.x, t.y, t.w, t.h) });
    }
  }
  // Append tarmac_v0 + grass_tarmac_apron Wang set (preserving all 89 existing kit IDs!)
  entries.push({
    id: 'tarmac_v0',
    material: 'tarmac',
    variant: 0,
    kind: 'base',
    rawSource: 'pl_core_s1_wang_grass_tarmac_apron.png#m15',
    img: crop(tarmacStrip, 15 * 16, 0, 16, 16),
  });
  for (let m = 0; m < 16; m++) {
    entries.push({
      id: `wang_grass_tarmac_apron_m${String(m).padStart(2, '0')}`,
      material: 'grass_tarmac_apron',
      variant: m,
      kind: 'transition',
      transitionPair: 'grass_tarmac_apron',
      maskBits: m,
      rawSource: `pl_core_s1_wang_grass_tarmac_apron.png#m${m}`,
      img: crop(tarmacStrip, m * 16, 0, 16, 16),
    });
  }

  const COLS = 16;
  const ROWS = Math.ceil(entries.length / COLS);
  const kitSheet = { width: COLS * 16, height: ROWS * 16, data: new Uint8Array(COLS * 16 * ROWS * 16 * 4) };
  const tilesMeta = entries.map((e, idx) => {
    const ox = (idx % COLS) * 16;
    const oy = Math.floor(idx / COLS) * 16;
    const d = measureTileCheckerboard(e.img, 0, 0);
    if (d > 0.1) throw new Error(`kit tile ${e.id}: checkerboard dither ${(d * 100).toFixed(1)}% > 10%`);
    for (let y = 0; y < 16; y++) {
      for (let x = 0; x < 16; x++) {
        const so = (y * 16 + x) * 4;
        const r = e.img.data[so], g = e.img.data[so + 1], b = e.img.data[so + 2];
        const hex = rgbToHex(r, g, b);
        if (!STAGE_ALLOWED.has(hex)) throw new Error(`kit tile ${e.id}: off-palette ${hex}`);
        kitSheet.data.set([r, g, b, 255], ((oy + y) * kitSheet.width + ox + x) * 4);
      }
    }
    return {
      id: e.id,
      x: ox,
      y: oy,
      w: 16,
      h: 16,
      material: e.material,
      variant: e.variant,
      kind: e.kind,
      ...(e.transitionPair ? { transitionPair: e.transitionPair, maskBits: e.maskBits, corners: maskCorners(e.maskBits) } : {}),
      rawSource: e.rawSource,
    };
  });
  writePng(join(TILES_DIR, 'kit.png'), kitSheet);
  writeFileSync(
    join(TILES_DIR, 'kit.json'),
    `${JSON.stringify({
      version: 1,
      stage: 'core_s1',
      palette: PAL_PATH,
      image: 'kit.png',
      tileWidth: 16,
      tileHeight: 16,
      tileCount: tilesMeta.length,
      tiles: tilesMeta,
    }, null, 2)}\n`,
  );
  console.log(`core_s1 kit: ${tilesMeta.length} tiles -> ${kitSheet.width}x${kitSheet.height}`);

  // 3. Audit the 4 committed 64x64 plates
  for (const spec of PLATE_SPECS) {
    const p = join(TILE_SRC_DIR, `pl_core_s1_${spec.name}.png`);
    const img = readPng(p);
    if (img.width !== 64 || img.height !== 64) throw new Error(`${p}: expected 64x64`);
    let worstD = 0;
    for (let i = 0; i < img.data.length; i += 4) {
      const hex = rgbToHex(img.data[i], img.data[i + 1], img.data[i + 2]);
      if (!STAGE_ALLOWED.has(hex)) throw new Error(`${p}: off-palette ${hex}`);
    }
    for (let ty = 0; ty < 64; ty += 16) for (let tx = 0; tx < 64; tx += 16) worstD = Math.max(worstD, measureTileCheckerboard(img, tx, ty));
    if (worstD > 0.1) throw new Error(`${p}: checkerboard dither ${(worstD * 100).toFixed(1)}% > 10%`);
  }
  console.log('audited 4 committed 64x64 pl_core_s1_*.png plates (palette + <=10% dither OK)');

  if (previewDir) {
    const dir = resolve(previewDir);
    mkdirSync(dir, { recursive: true });
    // 4x landmarks over emerald meadow background so shadows & outlines are easy to inspect
    const lmBg = { width: sheetW, height: sheetH, data: new Uint8Array(sheetW * sheetH * 4) };
    fillRect(lmBg, 0, 0, sheetW, sheetH, hexToRgb(MEADOW[2]));
    blit(lmBg, sheet, 0, 0);
    writePng(join(dir, 'core_s1-landmarks-4x.png'), scaleNearest(lmBg, 4));
    writePng(join(dir, 'core_s1-kit-4x.png'), scaleNearest(kitSheet, 4));
    // Also write 2x tiled plate sheet
    const pSheet = { width: 256, height: 256, data: new Uint8Array(256 * 256 * 4) };
    PLATE_SPECS.forEach((spec, idx) => {
      const im = readPng(join(TILE_SRC_DIR, `pl_core_s1_${spec.name}.png`));
      const ox = (idx % 2) * 128, oy = Math.floor(idx / 2) * 128;
      if (spec.seamless) {
        blit(pSheet, im, ox, oy); blit(pSheet, im, ox + 64, oy);
        blit(pSheet, im, ox, oy + 64); blit(pSheet, im, ox + 64, oy + 64);
      } else {
        blit(pSheet, scaleNearest(im, 2), ox, oy);
      }
    });
    writePng(join(dir, 'core_s1-plates-2x.png'), pSheet);
  }
}

// ── CLI ──
// There is no --check: a build rewrites the committed core_s1 kit and landmark files.
if (isMain(import.meta.url, { flags: ['--generate', '--sheets', '--curate', '--build'], values: ['--preview'], positionals: process.argv.includes('--generate') })) {
  const args = process.argv.slice(2);
  const flagVal = (f) => {
    const i = args.indexOf(f);
    return i >= 0 && i + 1 < args.length ? args[i + 1] : null;
  };

  if (args.includes('--generate')) {
    const only = args.filter((a) => !a.startsWith('--'));
    const todo = JOBS.filter((j) => !only.length || only.includes(j.cacheKey));
    if (!todo.length) {
      console.error(`No matching jobs for: ${only.join(', ')}`);
      process.exit(2);
    }
    const startBal = await getBalance();
    console.log(`[w1a] start | laneSpent=${laneSpent()}/${LANE_BUDGET} | sub=${(startBal.subscription?.generations ?? 0).toFixed(1)} | usd=${startBal.credits?.usd ?? '?'}`);
    for (const job of todo) {
      await runJobSafe(job);
    }
    buildAllSheets();
    const endBal = await getBalance();
    console.log(`[w1a] done  | laneSpent=${laneSpent()}/${LANE_BUDGET} | sub=${(endBal.subscription?.generations ?? 0).toFixed(1)} | usd=${endBal.credits?.usd ?? '?'}`);
  } else if (args.includes('--sheets')) {
    buildAllSheets();
  } else if (args.includes('--curate')) {
    runCurate();
  } else {
    runBuild(flagVal('--preview'));
  }
}
