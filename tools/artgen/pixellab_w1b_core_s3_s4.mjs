#!/usr/bin/env node
// Lane W1B — Core S3 & Core S4 Landmark Upgrade (P1-S3 + P1-S4).
// Deterministic two-mode script:
//   --build (default)      Reads ONLY committed cleaned 1x PNGs from
//                          `assets/sprites/core_s{3,4}-landmarks/sources/*.png`
//                          and writes `landmarks.png` + `manifest.json` (schema v1).
//                          Zero dependency on `agents/` or the PixelLab API.
//   --check                Verifies byte-identical output for both packs in memory.
//   --preview <dir>        With --build, emits 4x upscaled sheets for inspection.
//   --extract-preserved    One-time extraction of exact cropped RGBA sprites from the
//                          current committed `landmarks.png` into `sources/<type>.png`.
//   --generate [keys...]   Runs sequential cached PixelLab `/generate-image-v2` calls
//                          into `agents/pixellab-upgrade/w1b/` (hard cap 240 gens,
//                          subscription balance >= cost + 50, USD credit untouched)
//                          and generates labeled 4x contact sheets.
//   --sheets [keys...]     Rebuilds labeled 4x contact sheets from cached raw files.
//   --curate [types...]    Cleans curated raw candidates from `agents/pixellab-upgrade/w1b/`
//                          into committed 1x `sources/<type>.png` (opaque body only).
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { encodePng, readPng, resampleNearest, scaleNearest, writePng } from '../gfx/png.mjs';
import {
  addHardCastShadow,
  analyzeImage,
  applySelectiveOutline,
  buildPaletteEntries,
  cleanImage,
  hexToRgb,
  isForbiddenMagenta,
  quantiseToPalette,
  rgbToHsv,
  snapDownscale,
} from './clean.mjs';
import {
  LANDMARK_SHADOW_ALPHA,
  LANDMARK_SHADOW_HEX,
  LANDMARK_SHADOW_RGB,
  LANDMARK_SHADOW_TIERS,
  trimAlpha,
} from './landmarkShadow.mjs';
import { isMain } from '../gfx/cli.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = resolve(__dirname, '..', '..');
export const RAW_DIR = join(REPO_ROOT, 'agents', 'pixellab-upgrade', 'w1b');
const SHEETS_DIR = join(RAW_DIR, 'sheets');

const LANE_BUDGET = 240;
const MIN_LEFT = 50;
const FORBIDDEN_ID_RE = /hangar|bunker|depot|battery/;

const PAL_S3 = JSON.parse(readFileSync(join(REPO_ROOT, 'assets/palettes/core_s3.json'), 'utf8'));
const PAL_S4 = JSON.parse(readFileSync(join(REPO_ROOT, 'assets/palettes/core_s4.json'), 'utf8'));
const PAL_UNITS = JSON.parse(readFileSync(join(REPO_ROOT, 'assets/palettes/units.json'), 'utf8'));
const uniq = (a) => [...new Set(a.map((c) => c.toLowerCase()))];

// ── Palettes (all verified zero forbidden magenta & zero hazard yellow) ──────
const K = PAL_S3.shared.black;
const M = PAL_S3.metal;
const TR = PAL_S3.trim; // NOTE: TR[6] (#b6841c) and TR[7] (#dcad34) are hazard-yellow and EXCLUDED.

const S3_PALS = {
  steelCopper: uniq([
    K,
    M[0], M[1], M[2], M[3], M[4], M[5], M[6], M[7],
    TR[0], TR[1], TR[2], TR[3], TR[4],
    TR[9], TR[10], TR[11],
  ]),
  coolant: uniq([
    K,
    M[0], M[1], M[2], M[3], M[4], M[5], M[6], M[7],
    M[12], M[13],
    TR[0], TR[1], TR[2], TR[3], TR[4],
  ]),
  molten: uniq([
    K,
    M[0], M[1], M[2], M[3], M[4], M[5], M[6], M[7],
    TR[0], TR[1], TR[2], TR[3],
    TR[8], TR[9], TR[10], TR[11], TR[12], TR[13],
  ]),
  ruin: uniq([
    K,
    M[0], M[1], M[2], M[3], M[4], M[5], M[6],
    M[8], M[9], M[10], M[11],
    TR[0], TR[1], TR[2], TR[3], TR[8], TR[9], TR[13],
  ]),
};

const C4 = PAL_S4.canyon;
const B4 = PAL_S4.bastion;
const SEA4 = PAL_S4.sea; // ALL V <= 0.40
const LIME4 = [B4[0], B4[1], B4[2], B4[3], B4[4], B4[5], B4[6]];
const ROCK4 = [C4[6], C4[7], C4[8], C4[9], C4[10]];
const VEG4 = [C4[11], C4[12], C4[13], C4[14]];

const S4_PALS = {
  wreck: uniq([
    K,
    ...PAL_UNITS.navy_grey,
    ...PAL_UNITS.rust.slice(0, 4),
    C4[2], C4[3], C4[4], C4[5],
    B4[1], B4[2],
  ]),
  ruins: uniq([
    K,
    ...LIME4,
    ROCK4[1], ROCK4[2], ROCK4[3],
    C4[2], C4[3], C4[4],
    B4[11], B4[12], B4[13],
  ]),
  shrine: uniq([
    K,
    ...LIME4,
    ...ROCK4,
    C4[3], C4[4],
    B4[11], B4[12],
  ]),
  drill: uniq([
    K,
    B4[0], B4[1], B4[2], B4[3], B4[4],
    B4[7], B4[8], B4[9], B4[10],
    ...PAL_UNITS.rust.slice(0, 4),
    B4[11], B4[12], B4[13],
  ]),
  aqueduct: uniq([
    K,
    ...LIME4,
    SEA4[1], SEA4[2], SEA4[3], SEA4[4], SEA4[5], SEA4[8], SEA4[9],
    ROCK4[1], ROCK4[2],
    B4[11], B4[12],
  ]),
  cistern: uniq([
    K,
    ...LIME4,
    SEA4[1], SEA4[2], SEA4[3], SEA4[4], SEA4[5], SEA4[8], SEA4[9],
    VEG4[1], VEG4[2],
    ROCK4[1], ROCK4[2],
    B4[12],
  ]),
};

// ── PixelLab job definitions ─────────────────────────────────────────────────
const S3_SUFFIX =
  'strict pure orthographic 90-degree top-down overhead view looking straight down from directly above, ' +
  'vertical-scrolling 16-bit Toaplan arcade shoot-em-up industrial foundry set-piece prop, ' +
  'flat plan-view footprint, NO isometric, NO side view, NO 3/4 oblique wall perspective, ' +
  'riveted cool slate-grey gunmetal steel with bright sunlit top-left steel bevels and burnished copper-bronze accents, ' +
  'bold chunky flat color masses, single top-left 45-degree sunlight key light, crisp contrast against dark iron recesses, ' +
  'minimal dithering, no ground cast shadow, no weapons, no turrets, no text, centered with small transparent margin';

const S4_SUFFIX =
  'strict pure orthographic 90-degree top-down overhead view looking straight down from directly above, ' +
  'vertical-scrolling 16-bit Toaplan arcade shoot-em-up scorched desert canyon set-piece prop, ' +
  'flat plan-view footprint, NO isometric, NO side view, NO 3/4 oblique wall perspective, ' +
  'sunlit weathered travertine limestone, warm ochre sand, and terracotta accents matching 16-bit desert pixel art, ' +
  'bold chunky flat color masses, single top-left 45-degree sunlight key light, dark shadow-side edges, ' +
  'minimal dithering, tight organic silhouette with no background sand rectangle or stray corner flecks, ' +
  'no ground cast shadow, no weapons, no turrets, no text, centered with small transparent margin';

const v2Job = (cacheKey, tier, subject, suffix, width, height, colors, seed) => ({
  cacheKey,
  tier,
  endpoint: '/generate-image-v2',
  mode: 'async-image',
  cost: 10,
  body: {
    description: `${subject}, ${suffix}`,
    image_size: { width, height },
    no_background: true,
    target_palette: { colors: uniq(colors).slice(0, 20), max_colors: 16 },
    seed,
  },
});

const JOBS = [
  // ── Core S3 base (10 × 10 = 100 gens) ──
  v2Job(
    'w1b_cs3_gantry_crane', 'base',
    'single isolated heavy foundry overhead gantry jib crane, compact vertical rectangular riveted steel bridge carriage frame with weathered copper winch drum housing, diagonal open steel truss jib arm reaching toward the upper-right corner with hoist pulley, industrial dock machinery',
    S3_SUFFIX, 42, 54, S3_PALS.steelCopper, 9101,
  ),
  v2Job(
    'w1b_cs3_control_cabin', 'base',
    'single isolated armored foundry rail-yard control booth tower roof, stepped cool slate-steel flat roof deck with reinforced corner plates, twin burnished copper exhaust ventilator cowls, recessed dark teal observation skylight strip, side steel grated catwalk landing and roof hatch',
    S3_SUFFIX, 40, 50, S3_PALS.coolant, 9102,
  ),
  v2Job(
    'w1b_cs3_ladle_car', 'base',
    'single isolated heavy industrial molten-slag ladle railcar on a short steel stub track, elongated vertical riveted gunmetal steel flatcar chassis with heavy copper trunnion brackets holding a large circular open-top iron crucible kettle glowing deep crimson-orange molten metal with dark floating slag crust flecks',
    S3_SUFFIX, 40, 56, S3_PALS.molten, 9103,
  ),
  v2Job(
    'w1b_cs3_overhead_gantry', 'base',
    'single isolated monumental industrial overhead pipe-bridge and crane trestle module, heavy twin parallel riveted slate-steel girder deck rails running vertically with cross-braced dark steel catwalk grating, dual flanged burnished copper conduit pipes, and an off-center dark iron hoist trolley winch',
    S3_SUFFIX, 42, 56, S3_PALS.steelCopper, 9104,
  ),
  v2Job(
    'w1b_cs3_blast_furnace', 'base',
    'single isolated monumental industrial steel blast furnace top, giant central octagonal riveted dark-iron furnace dome cap surrounded by concentric burnished copper bustle pipes and four angled radial steel downcomer ducts, stepped dark grated service collar with subtle deep crimson vent glow',
    S3_SUFFIX, 48, 58, S3_PALS.molten, 9105,
  ),
  v2Job(
    'w1b_cs3_slag_ladle_pit', 'base',
    'single isolated recessed foundry molten slag pouring pit and casting bay, thick beveled riveted gunmetal-steel retaining rim with bolted copper pour-trough chute on one side, deep sunken vertical rectangular basin crossed halfway by heavy dark-iron grate bars revealing glowing deep crimson-orange molten magma with cooled dark crust',
    S3_SUFFIX, 42, 56, S3_PALS.molten, 9106,
  ),
  v2Job(
    'w1b_cs3_turbine_hall', 'base',
    'single isolated heavy foundry steam turbine generator hall roof, elongated vertical stepped cool slate-steel industrial roof with three aligned ribbed cylindrical copper-bronze turbine casing domes, recessed dark louvered exhaust vents, and twin heavy flanged side steam pipes',
    S3_SUFFIX, 42, 58, S3_PALS.coolant, 9107,
  ),
  v2Job(
    'w1b_cs3_ore_hopper', 'base',
    'single isolated industrial iron-ore chute hopper and conveyor silo, massive square beveled funnel-shaped riveted gunmetal steel bin with dark tapered interior recess filled with chunky dark charcoal-iron crushed ore rock, weathered copper corner gussets, and a short grated side feeder conveyor stub',
    S3_SUFFIX, 40, 52, S3_PALS.ruin, 9108,
  ),
  v2Job(
    'w1b_cs3_cooling_tower', 'base',
    'single isolated industrial foundry hyperboloid quench cooling tower seen straight down into its mouth, wide circular stepped cool slate-steel collar ring with radial catwalk struts and copper mist-manifold pipes, deep dark circular turbine-fan well interior with subtle dark teal-slate coolant sump glow',
    S3_SUFFIX, 42, 50, S3_PALS.coolant, 9109,
  ),
  v2Job(
    'w1b_cs3_ruined_crane', 'base',
    'single isolated collapsed battle-damaged foundry derrick crane wreckage, shattered riveted slate-steel concrete mounting plinth, buckled rusted copper-bronze machinery housing beside a scorched dark soot blast mark, and a snapped bent steel lattice crane boom fallen diagonally across torn deck plating',
    S3_SUFFIX, 42, 56, S3_PALS.ruin, 9110,
  ),

  // ── Core S3 optional upgrades & rerolls (2 upgrades + 4 rerolls = 60 gens) ──
  v2Job(
    'w1b_cs3_chimney_stack', 'optional',
    'single isolated monumental industrial foundry smokestack chimney base seen strictly straight down like an architectural blueprint, wide square riveted cool slate-steel grated foundation deck filling 85 percent of the frame, thick octagonal iron chimney collar wall with burnished copper compression rings and radial catwalk struts, peering straight down into a deep round black soot flue mouth in the center with a faint dark crimson inner ember ring, attached side copper exhaust pipe manifold, NO tall side-view chimney shaft',
    S3_SUFFIX, 44, 54, S3_PALS.molten, 9111,
  ),
  v2Job(
    'w1b_cs3_smelter_vat', 'optional',
    'single isolated monumental industrial smelter crucible vat complex, massive circular riveted cool slate-steel vat housing mounted on a wide rectangular bolted steel-and-grate service deck filling 85 percent of the frame, wrapped with burnished copper cooling coils and twin flanged copper pour spouts, wide recessed circular open top mouth filled with glowing deep crimson-orange molten slag and dark basalt crust islands',
    S3_SUFFIX, 44, 50, S3_PALS.molten, 9112,
  ),
  v2Job(
    'w1b_cs3_gantry_crane_v2', 'reroll',
    'single isolated heavy foundry overhead gantry crane, wide rectangular riveted slate-steel portal bridge frame spanning vertically with parallel walkway gratings, centered burnished copper winch motor housing and cylindrical cable drum, sturdy flat diagonal open steel truss jib boom extending to one side with a top-mounted pulley sheave wheel resting flat on the boom tip, NO dangling hook, NO vertical hanging cable, NO detached floating pieces, filling 85 percent of the frame',
    S3_SUFFIX, 44, 54, S3_PALS.steelCopper, 9121,
  ),
  v2Job(
    'w1b_cs3_cooling_tower_v2', 'reroll',
    'single isolated monumental industrial foundry quench cooling tower complex, large rectangular bolted cool slate-steel service deck plinth filling 85 percent of the frame, wide circular stepped steel cooling tower collar ring with radial catwalk walkways and flanking burnished copper mist-manifold pipes, peering straight down into a deep dark circular turbine-fan well with subtle dark teal-slate coolant sump sheen',
    S3_SUFFIX, 46, 54, S3_PALS.coolant, 9122,
  ),
  v2Job(
    'w1b_cs4_aqueduct_span_v2', 'reroll',
    'single isolated short ruined fragment of an ancient desert stone aqueduct bridge oriented horizontally, thick weathered travertine limestone masonry trough wall with two pairs of stepped side buttresses, BOTH the left end and the right end jaggedly crumbled and collapsed into small fallen sandstone rubble piles well inside the image boundaries, wide empty transparent margin on all four sides, carrying a recessed central channel filled with very dark deep pine-teal shaded water, NOT touching any canvas edge',
    S4_SUFFIX, 54, 44, S4_PALS.aqueduct, 9221,
  ),
  v2Job(
    'w1b_cs4_caravan_arch_v2', 'reroll',
    'single isolated ruined ancient desert sandstone caravan gatehouse courtyard, square flat plan-view of broken thick pale travertine limestone perimeter walls enclosing an empty central courtyard, wide entrance gateway crossed by a cracked flat stone lintel roof beam resting on twin heavy terracotta-trimmed square stone pylons, tattered ochre canvas sun-awning strip, scattered fallen stone blocks and clay urns, NO front-facing vertical arch elevation, filling 85 percent of the frame',
    S4_SUFFIX, 50, 48, S4_PALS.ruins, 9222,
  ),

  // ── Core S4 base (6 × 10 = 60 gens) ──
  v2Job(
    'w1b_cs4_dune_wreck', 'base',
    'single isolated crashed derelict vintage twin-engine bomber airplane wreck half-buried in drifting warm ochre desert sand, weathered matte dark slate-grey and rusted metallic fuselage snapped at the tail, one swept wing with torn panels exposing dark ribs, opposite wing cracked and partially submerged under ochre sand drift, shattered empty dark cockpit canopy frame, no bright yellow',
    S4_SUFFIX, 54, 48, S4_PALS.wreck, 9201,
  ),
  v2Job(
    'w1b_cs4_caravan_arch', 'base',
    'single isolated ancient weathered desert sandstone ruined caravan gateway arch and courtyard pylons, thick cracked pale travertine limestone lintel bridge spanning across two heavy carved terracotta-trimmed stone gate piers, weathered canvas sun-awning scrap and fallen carved stone masonry blocks at the edges',
    S4_SUFFIX, 48, 52, S4_PALS.ruins, 9202,
  ),
  v2Job(
    'w1b_cs4_cliff_shrine', 'base',
    'single isolated ancient carved red-rock and travertine desert sanctuary shrine pavilion, stepped octagonal warm sandstone and burnt-sienna terracotta terraced stone platform, carved recessed central dark offering courtyard floor, four broken corner stone pillar stubs and weathered clay amphora urns',
    S4_SUFFIX, 46, 52, S4_PALS.shrine, 9203,
  ),
  v2Job(
    'w1b_cs4_drill_rig', 'base',
    'single isolated weathered desert deep-well drilling derrick rig platform, square dark basalt and timber bolted deck foundation, X-braced square riveted slate-grey and rusted iron pyramid lattice derrick frame converging to a crown pulley block in the exact center, stacked steel pipe rack and small weathered terracotta-brown water tank on the side, industrial civilian water-well rig',
    S4_SUFFIX, 46, 54, S4_PALS.drill, 9204,
  ),
  v2Job(
    'w1b_cs4_aqueduct_span', 'base',
    'single isolated ancient broken Roman-style desert stone aqueduct bridge span oriented horizontally, thick elongated weathered travertine limestone masonry channel wall with heavy stepped side buttresses and a crumbled jagged broken end, carrying a narrow recessed trough filled with very dark deep pine-teal shaded water, scattered rubble blocks at the broken tip',
    S4_SUFFIX, 52, 46, S4_PALS.aqueduct, 9205,
  ),
  v2Job(
    'w1b_cs4_sandstone_cistern', 'base',
    'single isolated monumental sunken octagonal desert sandstone water cistern reservoir, wide stepped pale travertine limestone parapet rim with radial terracotta-brick buttresses and descending stone staircase on one side, framing a deep recessed pool of very dark shaded green-teal oasis water crossed by a narrow weathered timber footbridge and two dark emerald shrub tufts',
    S4_SUFFIX, 48, 50, S4_PALS.cistern, 9206,
  ),
];

// ── Curated raw candidate picks (selected after visual inspection of sheets) ─
// Each entry maps `<pack>:<type>` -> { cacheKey, file, pal, maxBodyW, maxBodyH, orphanPasses, shadowThreshold }
const CURATION = {
  // Core S3 (12 upgraded PixelLab v2 landmarks)
  'core_s3:chimney_stack':   { cacheKey: 'w1b_cs3_chimney_stack',   file: 'raw_7.png',  pal: 'molten',      orphanPasses: 1, shadowThreshold: 0.08 },
  'core_s3:smelter_vat':     { cacheKey: 'w1b_cs3_smelter_vat',     file: 'raw_4.png',  pal: 'molten',      orphanPasses: 1, shadowThreshold: 0.08 },
  'core_s3:gantry_crane':    { cacheKey: 'w1b_cs3_gantry_crane_v2', file: 'raw_9.png',  pal: 'steelCopper', orphanPasses: 1, shadowThreshold: 0.08 },
  'core_s3:control_cabin':   { cacheKey: 'w1b_cs3_control_cabin',   file: 'raw_16.png', pal: 'coolant',     orphanPasses: 1, shadowThreshold: 0.08 },
  'core_s3:ladle_car':       { cacheKey: 'w1b_cs3_ladle_car',       file: 'raw_13.png', pal: 'molten',      orphanPasses: 1, shadowThreshold: 0.08 },
  'core_s3:overhead_gantry': { cacheKey: 'w1b_cs3_overhead_gantry', file: 'raw_16.png', pal: 'steelCopper', orphanPasses: 1, shadowThreshold: 0.08 },
  'core_s3:blast_furnace':   { cacheKey: 'w1b_cs3_blast_furnace',   file: 'raw_0.png',  pal: 'molten',      orphanPasses: 0, shadowThreshold: 0.08 },
  'core_s3:slag_ladle_pit':  { cacheKey: 'w1b_cs3_slag_ladle_pit',  file: 'raw_16.png', pal: 'molten',      orphanPasses: 1, shadowThreshold: 0.08 },
  'core_s3:turbine_hall':    { cacheKey: 'w1b_cs3_turbine_hall',    file: 'raw_5.png',  pal: 'coolant',     orphanPasses: 1, shadowThreshold: 0.08 },
  'core_s3:ore_hopper':      { cacheKey: 'w1b_cs3_ore_hopper',      file: 'raw_3.png',  pal: 'ruin',        orphanPasses: 1, shadowThreshold: 0.08 },
  'core_s3:cooling_tower':   { cacheKey: 'w1b_cs3_cooling_tower_v2', file: 'raw_0.png', pal: 'coolant',     orphanPasses: 1, shadowThreshold: 0.08 },
  'core_s3:ruined_crane':    { cacheKey: 'w1b_cs3_ruined_crane',    file: 'raw_6.png',  pal: 'ruin',        orphanPasses: 0, shadowThreshold: 0.08 },
  // Core S4 (1 replaced + 5 new PixelLab v2 landmarks; other 6 preserved verbatim)
  'core_s4:dune_wreck':        { cacheKey: 'w1b_cs4_dune_wreck',        file: 'raw_1.png',  pal: 'wreck',    orphanPasses: 0, shadowThreshold: 0.08 },
  'core_s4:caravan_arch':      { cacheKey: 'w1b_cs4_caravan_arch_v2',   file: 'raw_16.png', pal: 'ruins',    orphanPasses: 1, shadowThreshold: 0.08 },
  'core_s4:cliff_shrine':      { cacheKey: 'w1b_cs4_cliff_shrine',      file: 'raw_5.png',  pal: 'shrine',   orphanPasses: 1, shadowThreshold: 0.08 },
  'core_s4:drill_rig':         { cacheKey: 'w1b_cs4_drill_rig',         file: 'raw_5.png',  pal: 'drill',    orphanPasses: 1, shadowThreshold: 0.08 },
  'core_s4:aqueduct_span':     { cacheKey: 'w1b_cs4_aqueduct_span_v2',  file: 'raw_15.png', pal: 'aqueduct', orphanPasses: 1, shadowThreshold: 0.08 },
  'core_s4:sandstone_cistern': { cacheKey: 'w1b_cs4_sandstone_cistern', file: 'raw_6.png',  pal: 'cistern',  orphanPasses: 0, shadowThreshold: -0.22 },
};

// ── Pack manifests / build specs (reads ONLY committed sources/*.png) ────────
const PACKS = {
  core_s3: {
    dir: 'assets/sprites/core_s3-landmarks',
    prefix: 'v8p_lm_cs3_',
    maxSheetW: 320,
    note:
      'Decorative Core Sector 3 (Foundry Rail Corridor) set-pieces: 12 PixelLab v2 cleaned foundry landmarks, ' +
      'top-left anchored, unified hard cast shadow baked (#0b0d1a, alpha 150). ' +
      'Map anchors v8_landmark_<type> resolve to v8p_lm_cs3_<type>.',
    requiredIds: [
      'chimney_stack', 'smelter_vat', 'gantry_crane',
      'control_cabin', 'ladle_car', 'overhead_gantry',
    ],
    sprites: [
      { type: 'chimney_stack', preserved: false, shadow: LANDMARK_SHADOW_TIERS.medium },
      { type: 'smelter_vat', preserved: false, shadow: LANDMARK_SHADOW_TIERS.medium },
      { type: 'gantry_crane', preserved: false, shadow: LANDMARK_SHADOW_TIERS.medium },
      { type: 'control_cabin', preserved: false, shadow: LANDMARK_SHADOW_TIERS.medium },
      { type: 'ladle_car', preserved: false, shadow: LANDMARK_SHADOW_TIERS.lowMed },
      { type: 'overhead_gantry', preserved: false, shadow: LANDMARK_SHADOW_TIERS.medTall },
      { type: 'blast_furnace', preserved: false, shadow: LANDMARK_SHADOW_TIERS.medium },
      { type: 'slag_ladle_pit', preserved: false, shadow: LANDMARK_SHADOW_TIERS.low },
      { type: 'turbine_hall', preserved: false, shadow: LANDMARK_SHADOW_TIERS.medium },
      { type: 'ore_hopper', preserved: false, shadow: LANDMARK_SHADOW_TIERS.medium },
      { type: 'cooling_tower', preserved: false, shadow: LANDMARK_SHADOW_TIERS.lowMed },
      { type: 'ruined_crane', preserved: false, shadow: LANDMARK_SHADOW_TIERS.lowMed },
    ],
  },
  core_s4: {
    dir: 'assets/sprites/core_s4-landmarks',
    prefix: 'v8p_lm_cs4_',
    maxSheetW: 340,
    note:
      'Decorative Core Sector 4 (Scorched Dune Bastion) PixelLab set-pieces (12 landmarks), ' +
      'top-left anchored, unified hard cast shadow baked (#0b0d1a, alpha 150). ' +
      'Map anchors v8_landmark_<type> resolve to v8p_lm_cs4_<type>.',
    requiredIds: [
      'ruined_columns', 'caravan_camp', 'oasis_well',
      'watchtower', 'dune_wreck', 'supply_dump', 'oasis_palms',
    ],
    sprites: [
      { type: 'ruined_columns', preserved: true, rawSource: 'cs4_lm_ruined_columns/raw_7.png' },
      { type: 'caravan_camp', preserved: true, rawSource: 'cs4_lm_caravan_camp/raw_11.png' },
      { type: 'oasis_well', preserved: true, rawSource: 'cs4_lm_oasis_well/raw_8.png' },
      { type: 'watchtower', preserved: true, rawSource: 'coded:tools/artgen/stages/wave_d2_core_landmarks.mjs (D2 adobe wind-tower & awning)' },
      { type: 'dune_wreck', preserved: false, shadow: LANDMARK_SHADOW_TIERS.low },
      { type: 'supply_dump', preserved: true, rawSource: 'cs4_lm_supply_dump/raw_10.png' },
      { type: 'oasis_palms', preserved: true, rawSource: 'cs4_lm_oasis_palms/raw_1.png' },
      { type: 'caravan_arch', preserved: false, shadow: LANDMARK_SHADOW_TIERS.medium },
      { type: 'cliff_shrine', preserved: false, shadow: LANDMARK_SHADOW_TIERS.medTall },
      { type: 'drill_rig', preserved: false, shadow: LANDMARK_SHADOW_TIERS.medTall },
      { type: 'aqueduct_span', preserved: false, shadow: LANDMARK_SHADOW_TIERS.medium },
      { type: 'sandstone_cistern', preserved: false, shadow: LANDMARK_SHADOW_TIERS.lowMed },
    ],
  },
};

// ── Tiny 3x5 bitmap font for contact-sheet labels ────────────────────────────
const FONT_3X5 = {
  '0': ['111', '101', '101', '101', '111'],
  '1': ['010', '110', '010', '010', '111'],
  '2': ['111', '001', '111', '100', '111'],
  '3': ['111', '001', '111', '001', '111'],
  '4': ['101', '101', '111', '001', '001'],
  '5': ['111', '100', '111', '001', '111'],
  '6': ['111', '100', '111', '101', '111'],
  '7': ['111', '001', '001', '001', '001'],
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
  'J': ['001', '001', '001', '101', '111'],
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
  'Z': ['111', '001', '010', '100', '111'],
  '_': ['000', '000', '000', '000', '111'],
  '-': ['000', '000', '111', '000', '000'],
  ':': ['000', '010', '000', '010', '000'],
  '.': ['000', '000', '000', '000', '010'],
  ' ': ['000', '000', '000', '000', '000'],
};

function drawText(img, text, x0, y0, scale, rgb) {
  const up = text.toUpperCase();
  let cx = x0;
  for (const ch of up) {
    const g = FONT_3X5[ch] ?? FONT_3X5[' '];
    for (let ry = 0; ry < 5; ry++) {
      for (let rx = 0; rx < 3; rx++) {
        if (g[ry][rx] !== '1') continue;
        for (let sy = 0; sy < scale; sy++) {
          for (let sx = 0; sx < scale; sx++) {
            const x = cx + rx * scale + sx;
            const y = y0 + ry * scale + sy;
            if (x < 0 || x >= img.width || y < 0 || y >= img.height) continue;
            const o = (y * img.width + x) * 4;
            img.data[o] = rgb[0];
            img.data[o + 1] = rgb[1];
            img.data[o + 2] = rgb[2];
            img.data[o + 3] = 255;
          }
        }
      }
    }
    cx += 4 * scale;
  }
}

function alphaComposite(dst, src, dx, dy) {
  for (let y = 0; y < src.height; y++) {
    const ty = dy + y;
    if (ty < 0 || ty >= dst.height) continue;
    for (let x = 0; x < src.width; x++) {
      const tx = dx + x;
      if (tx < 0 || tx >= dst.width) continue;
      const so = (y * src.width + x) * 4;
      const sa = src.data[so + 3] / 255;
      if (sa === 0) continue;
      const doff = (ty * dst.width + tx) * 4;
      if (sa === 1) {
        dst.data[doff] = src.data[so];
        dst.data[doff + 1] = src.data[so + 1];
        dst.data[doff + 2] = src.data[so + 2];
        dst.data[doff + 3] = 255;
      } else {
        dst.data[doff] = Math.round(src.data[so] * sa + dst.data[doff] * (1 - sa));
        dst.data[doff + 1] = Math.round(src.data[so + 1] * sa + dst.data[doff + 1] * (1 - sa));
        dst.data[doff + 2] = Math.round(src.data[so + 2] * sa + dst.data[doff + 2] * (1 - sa));
        dst.data[doff + 3] = 255;
      }
    }
  }
}

function buildContactSheet(cacheKey, scale = 3) {
  const dir = join(RAW_DIR, cacheKey);
  if (!existsSync(dir)) return null;
  const files = readdirSync(dir)
    .filter((f) => /^raw(_\d+)?\.png$/.test(f))
    .sort((a, b) => {
      const na = parseInt(a.replace(/\D+/g, '') || '0', 10);
      const nb = parseInt(b.replace(/\D+/g, '') || '0', 10);
      return na - nb;
    });
  if (!files.length) return null;

  const imgs = files.map((f) => ({ f, img: readPng(join(dir, f)) }));
  const maxW = Math.max(...imgs.map((x) => x.img.width));
  const maxH = Math.max(...imgs.map((x) => x.img.height));
  const cols = Math.min(4, imgs.length);
  const rows = Math.ceil(imgs.length / cols);
  const pad = 8;
  const labelH = 18;
  const cellW = maxW * scale + pad * 2;
  const cellH = maxH * scale + pad * 2 + labelH;
  const W = cols * cellW;
  const H = rows * cellH + 22;
  const sheet = { width: W, height: H, data: new Uint8Array(W * H * 4) };

  const isS4 = cacheKey.includes('cs4');
  const bgA = isS4 ? [196, 139, 85] : [73, 86, 108];
  const bgB = isS4 ? [173, 116, 67] : [60, 72, 92];

  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const o = (y * W + x) * 4;
      if (y < 22) {
        sheet.data.set([20, 24, 34, 255], o);
      } else {
        const chk = (((x >> 4) + (y >> 4)) & 1) === 0;
        sheet.data.set([...(chk ? bgA : bgB), 255], o);
      }
    }
  }
  drawText(sheet, `${cacheKey} (${files.length})`, 8, 6, 2, [240, 244, 250]);

  imgs.forEach(({ f, img }, idx) => {
    const col = idx % cols;
    const row = Math.floor(idx / cols);
    const x0 = col * cellW;
    const y0 = 22 + row * cellH;
    // Label bar
    for (let y = y0; y < y0 + labelH; y++) {
      for (let x = x0; x < x0 + cellW; x++) {
        sheet.data.set([28, 32, 44, 255], (y * W + x) * 4);
      }
    }
    const trimmed = trimAlpha(img);
    const tag = `${f.replace('.png', '')} ${trimmed.width}X${trimmed.height}`;
    drawText(sheet, tag, x0 + 6, y0 + 4, 2, [245, 224, 150]);
    const scaled = scaleNearest(img, scale);
    alphaComposite(sheet, scaled, x0 + pad + Math.floor((maxW * scale - scaled.width) / 2), y0 + labelH + pad + Math.floor((maxH * scale - scaled.height) / 2));
    // Thin cell border
    for (let x = x0; x < x0 + cellW; x++) {
      sheet.data.set([11, 13, 26, 255], (y0 * W + x) * 4);
    }
    for (let y = y0; y < y0 + cellH; y++) {
      sheet.data.set([11, 13, 26, 255], (y * W + x0) * 4);
    }
  });

  mkdirSync(SHEETS_DIR, { recursive: true });
  const outPath = join(SHEETS_DIR, `${cacheKey}.png`);
  writePng(outPath, sheet);
  return outPath;
}

// ── PixelLab budget & sequential retry runner ────────────────────────────────
function readLaneSpent() {
  const p = join(RAW_DIR, 'usage-ledger.jsonl');
  if (!existsSync(p)) return 0;
  let total = 0;
  for (const line of readFileSync(p, 'utf8').split('\n')) {
    if (!line.trim()) continue;
    const rec = JSON.parse(line);
    if (rec.usage?.type !== 'generations') {
      throw new Error(`ABORT: non-generation billing recorded in ledger for ${rec.cacheKey}: ${JSON.stringify(rec.usage)}`);
    }
    total += rec.usage.generations ?? 0;
  }
  return total;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function runGenerate(onlyKeys) {
  const { generateCached, getBalance } = await import('./pixellab.mjs');
  const selected = onlyKeys.length
    ? JOBS.filter((j) => onlyKeys.includes(j.cacheKey))
    : JOBS.filter((j) => j.tier === 'base');
  if (!selected.length) throw new Error(`No matching jobs for: ${onlyKeys.join(', ')}`);

  mkdirSync(RAW_DIR, { recursive: true });
  const initBal = await getBalance();
  console.log(
    `[w1b] start: spent=${readLaneSpent()}/${LANE_BUDGET}, ` +
    `sub=${initBal.subscription?.generations}, usd=${initBal.credits?.usd}`,
  );

  for (const job of selected) {
    const metaPath = join(RAW_DIR, job.cacheKey, 'meta.json');
    if (existsSync(metaPath)) {
      console.log(`  CACHED ${job.cacheKey}`);
      const sp = buildContactSheet(job.cacheKey);
      if (sp) console.log(`    sheet -> ${sp}`);
      continue;
    }

    let meta = null;
    const delays = [5000, 10000, 15000];
    for (let attempt = 0; attempt <= delays.length; attempt++) {
      if (existsSync(metaPath)) {
        meta = JSON.parse(readFileSync(metaPath, 'utf8'));
        break;
      }
      const spent = readLaneSpent();
      if (spent + job.cost > LANE_BUDGET) {
        throw new Error(`BUDGET CAP: laneSpent=${spent} + ${job.cost} > ${LANE_BUDGET} on ${job.cacheKey}`);
      }
      const bal = await getBalance();
      const subLeft = bal.subscription?.generations ?? 0;
      if (!(subLeft >= job.cost + MIN_LEFT)) {
        throw new Error(`BALANCE FLOOR: sub=${subLeft} < ${job.cost} + ${MIN_LEFT} on ${job.cacheKey}`);
      }
      console.log(
        `  CALL ${job.cacheKey} (${job.body.image_size.width}x${job.body.image_size.height}, ` +
        `cost=${job.cost}, spent=${spent}/${LANE_BUDGET}, sub=${subLeft.toFixed(1)}, attempt=${attempt + 1})`,
      );
      try {
        meta = await generateCached({
          cacheKey: job.cacheKey,
          endpoint: job.endpoint,
          body: job.body,
          mode: job.mode,
          rawDir: RAW_DIR,
        });
        break;
      } catch (err) {
        const is402 = err.status === 402;
        const isRetryable = !is402 && (err.status === 429 || (err.status >= 500 && err.status < 600));
        if (!isRetryable || attempt === delays.length) throw err;
        console.warn(`  RETRY ${job.cacheKey} after status=${err.status} in ${delays[attempt] / 1000}s`);
        await sleep(delays[attempt]);
      }
    }

    for (const u of meta.usage ?? []) {
      if (u.type !== 'generations') {
        throw new Error(`ABORT: non-generation usage returned for ${job.cacheKey}: ${JSON.stringify(u)}`);
      }
    }
    const sp = buildContactSheet(job.cacheKey);
    console.log(
      `  OK ${job.cacheKey}: ${meta.files.length} candidates, spent=${readLaneSpent()}/${LANE_BUDGET}` +
      (sp ? ` -> ${sp}` : ''),
    );
  }

  const endBal = await getBalance();
  console.log(
    `[w1b] done: spent=${readLaneSpent()}/${LANE_BUDGET}, ` +
    `sub=${endBal.subscription?.generations}, usd=${endBal.credits?.usd}`,
  );
}

// ── Extract preserved sprites verbatim from committed landmarks.png ──────────
function extractPreserved(includeS3 = false) {
  const targets = includeS3 ? ['core_s3', 'core_s4'] : ['core_s4'];
  for (const packId of targets) {
    const cfg = PACKS[packId];
    const packDir = join(REPO_ROOT, cfg.dir);
    const manifest = JSON.parse(readFileSync(join(packDir, 'manifest.json'), 'utf8'));
    const sheet = readPng(join(packDir, manifest.image));
    const srcDir = join(packDir, 'sources');
    mkdirSync(srcDir, { recursive: true });
    for (const sp of cfg.sprites) {
      if (!sp.preserved) continue;
      const entry = manifest.sprites.find((s) => s.id === `${cfg.prefix}${sp.type}`);
      if (!entry) throw new Error(`Missing preserved sprite ${cfg.prefix}${sp.type} in ${cfg.dir}/manifest.json`);
      const out = { width: entry.w, height: entry.h, data: new Uint8Array(entry.w * entry.h * 4) };
      for (let y = 0; y < entry.h; y++) {
        const so = ((entry.y + y) * sheet.width + entry.x) * 4;
        out.data.set(sheet.data.subarray(so, so + entry.w * 4), y * entry.w * 4);
      }
      const outPath = join(srcDir, `${sp.type}.png`);
      writePng(outPath, out);
      console.log(`  extracted ${outPath} (${entry.w}x${entry.h})`);
    }
  }
}

// ── Hazard-yellow & magenta scrub + strict <=16 cleaner ──────────────────────
function isHazardYellow(r, g, b) {
  const { h, s, v } = rgbToHsv(r, g, b);
  return h >= 40 && h <= 62 && s > 0.6 && v > 0.7;
}

function scrubForbiddenPreQuant(img, fallbackHex) {
  const out = { width: img.width, height: img.height, data: img.data.slice() };
  const [fr, fg, fb] = hexToRgb(fallbackHex);
  for (let i = 0; i < out.data.length; i += 4) {
    if (out.data[i + 3] < 128) {
      out.data[i] = out.data[i + 1] = out.data[i + 2] = out.data[i + 3] = 0;
      continue;
    }
    const r = out.data[i], g = out.data[i + 1], b = out.data[i + 2];
    const { h, s, v } = rgbToHsv(r, g, b);
    if ((h >= 38 && h <= 64 && s > 0.56 && v > 0.66) || isForbiddenMagenta(r, g, b)) {
      out.data[i] = fr;
      out.data[i + 1] = fg;
      out.data[i + 2] = fb;
    }
  }
  return out;
}

function countOpaqueColors(img) {
  const s = new Set();
  for (let i = 0; i < img.data.length; i += 4) {
    if (img.data[i + 3] === 255) {
      s.add((img.data[i] << 16) | (img.data[i + 1] << 8) | img.data[i + 2]);
    }
  }
  return s.size;
}

function fitToBox(img, maxW, maxH, method = 'snap') {
  if ((!maxW || img.width <= maxW) && (!maxH || img.height <= maxH)) return img;
  const sw = maxW ? maxW / img.width : 1;
  const sh = maxH ? maxH / img.height : 1;
  const s = Math.min(sw, sh);
  const w = Math.max(1, Math.min(maxW || 9999, Math.round(img.width * s)));
  const h = Math.max(1, Math.min(maxH || 9999, Math.round(img.height * s)));
  if (method === 'nearest') return resampleNearest(img, w, h);
  return snapDownscale(img, w, h, { alphaThreshold: 128 });
}

function cropBodyOpaque(img, threshold = 128) {
  const out = { width: img.width, height: img.height, data: img.data.slice() };
  for (let i = 0; i < out.data.length; i += 4) {
    if (out.data[i + 3] < threshold) {
      out.data[i] = out.data[i + 1] = out.data[i + 2] = out.data[i + 3] = 0;
    } else {
      out.data[i + 3] = 255;
    }
  }
  return trimAlpha(out);
}

function runCurate(onlyKeys) {
  const entries = Object.entries(CURATION).filter(
    ([k]) => !onlyKeys.length || onlyKeys.includes(k) || onlyKeys.includes(k.split(':')[1]),
  );
  if (!entries.length) {
    console.log('No CURATION entries selected yet.');
    return;
  }
  for (const [key, spec] of entries) {
    const [packId, type] = key.split(':');
    const pack = PACKS[packId];
    const palHex = packId === 'core_s3' ? S3_PALS[spec.pal] : S4_PALS[spec.pal];
    if (!palHex) throw new Error(`Unknown palette ${spec.pal} for ${key}`);
    const rawPath = join(RAW_DIR, spec.cacheKey, spec.file);
    let raw = cropBodyOpaque(readPng(rawPath), spec.alphaThreshold ?? 128);
    if (spec.maxBodyW || spec.maxBodyH) {
      raw = fitToBox(raw, spec.maxBodyW, spec.maxBodyH, spec.scaleMethod ?? 'snap');
    }
    raw = scrubForbiddenPreQuant(raw, packId === 'core_s3' ? TR[2] : B4[3]);
    const palEntries = buildPaletteEntries(palHex);
    const cleaned = cleanImage(raw, {
      paletteEntries: palEntries,
      maxColors: spec.maxColors ?? 15,
      autoUnscale: false,
      orphanPasses: spec.orphanPasses ?? 1,
      removeStraySpecks: spec.removeStraySpecks ?? true,
      selectiveOutline: true,
      outlineHex: K,
      shadowThreshold: spec.shadowThreshold ?? 0.08,
    });
    let img = trimAlpha(cleaned.image);
    // Guarantee <= 16 opaque colors after selective outline (if outline introduced a 16th/17th)
    if (countOpaqueColors(img) > 16) {
      img = quantiseToPalette(img, palEntries, { maxColors: 15 });
      img = applySelectiveOutline(img, palEntries, { outlineHex: K, shadowThreshold: spec.shadowThreshold ?? 0.08 });
      if (countOpaqueColors(img) > 16) {
        img = quantiseToPalette(img, palEntries, { maxColors: 16 });
      }
    }
    const outPath = join(REPO_ROOT, pack.dir, 'sources', `${type}.png`);
    writePng(outPath, img);
    const stats = analyzeImage(img);
    console.log(
      `  curated ${key} <- ${spec.cacheKey}/${spec.file} => ${img.width}x${img.height}, ` +
      `colors=${stats.uniqueColors}, darkEdge=${stats.darkEdgeFraction}, orphans=${stats.orphanPixels}`,
    );
  }
}

// ── Deterministic offline --build from committed sources/*.png ───────────────
function validateSprite(id, img) {
  if (FORBIDDEN_ID_RE.test(id)) throw new Error(`Forbidden landmark id: ${id}`);
  const cols = new Set();
  for (let i = 0; i < img.data.length; i += 4) {
    const r = img.data[i], g = img.data[i + 1], b = img.data[i + 2], a = img.data[i + 3];
    if (a === 0) continue;
    if (a === 255) {
      cols.add((r << 16) | (g << 8) | b);
      if (isForbiddenMagenta(r, g, b)) throw new Error(`Forbidden magenta in ${id}: rgb(${r},${g},${b})`);
      if (isHazardYellow(r, g, b)) throw new Error(`Hazard yellow in ${id}: rgb(${r},${g},${b})`);
    } else {
      if (a !== LANDMARK_SHADOW_ALPHA || r !== LANDMARK_SHADOW_RGB[0] || g !== LANDMARK_SHADOW_RGB[1] || b !== LANDMARK_SHADOW_RGB[2]) {
        throw new Error(`Invalid shadow pixel in ${id}: rgba(${r},${g},${b},${a})`);
      }
    }
  }
  if (cols.size > 16) throw new Error(`${id} exceeds 16 opaque colors (${cols.size})`);
  return cols.size;
}

function measureOpaqueDarkEdge(img) {
  const body = { width: img.width, height: img.height, data: img.data.slice() };
  for (let i = 0; i < body.data.length; i += 4) {
    if (body.data[i + 3] < 255) {
      body.data[i] = body.data[i + 1] = body.data[i + 2] = body.data[i + 3] = 0;
    }
  }
  return analyzeImage(body).darkEdgeFraction;
}

function buildPack(packId) {
  const cfg = PACKS[packId];
  const srcDir = join(REPO_ROOT, cfg.dir, 'sources');
  const built = [];

  for (const sp of cfg.sprites) {
    const srcPath = join(srcDir, `${sp.type}.png`);
    if (!existsSync(srcPath)) throw new Error(`Missing committed source: ${srcPath}`);
    const src = readPng(srcPath);
    const id = `${cfg.prefix}${sp.type}`;
    let finalImg;
    if (sp.preserved) {
      finalImg = src;
    } else {
      // Ensure clean opaque body before casting shadow
      finalImg = addHardCastShadow(src, {
        dx: sp.shadow,
        dy: sp.shadow,
        shadowHex: LANDMARK_SHADOW_HEX,
        shadowAlpha: LANDMARK_SHADOW_ALPHA,
      });
    }
    const colors = validateSprite(id, finalImg);
    const darkEdge = measureOpaqueDarkEdge(finalImg);
    const cur = CURATION[`${packId}:${sp.type}`];
    built.push({
      sp,
      id,
      img: finalImg,
      colors,
      darkEdge,
      rawSource: sp.preserved ? (sp.rawSource ?? `preserved:${cfg.dir}/sources/${sp.type}.png`) : (cur ? `${cur.cacheKey}/${cur.file}` : undefined),
    });
  }

  for (const req of cfg.requiredIds) {
    if (!built.some((b) => b.sp.type === req)) {
      throw new Error(`Missing required preserved id ${cfg.prefix}${req}`);
    }
  }

  // Deterministic shelf packing with 2 px gutter
  const GAP = 2;
  let cx = GAP, cy = GAP, rowH = 0, sheetW = 0;
  const placed = built.map((b) => {
    if (cx > GAP && cx + b.img.width + GAP > cfg.maxSheetW) {
      cx = GAP;
      cy += rowH + GAP;
      rowH = 0;
    }
    const at = { x: cx, y: cy };
    cx += b.img.width + GAP;
    rowH = Math.max(rowH, b.img.height);
    sheetW = Math.max(sheetW, cx);
    return at;
  });
  const sheetH = cy + rowH + GAP;
  const sheet = { width: sheetW, height: sheetH, data: new Uint8Array(sheetW * sheetH * 4) };
  built.forEach((b, i) => {
    const { x, y } = placed[i];
    for (let r = 0; r < b.img.height; r++) {
      sheet.data.set(
        b.img.data.subarray(r * b.img.width * 4, (r + 1) * b.img.width * 4),
        ((y + r) * sheetW + x) * 4,
      );
    }
  });

  const pngBuf = encodePng(sheet);
  const imageSha256 = createHash('sha256').update(pngBuf).digest('hex');
  const manifest = {
    version: 1,
    generator: 'tools/artgen/pixellab_w1b_core_s3_s4.mjs (deterministic from committed sources/)',
    image: 'landmarks.png',
    imageSha256,
    note: cfg.note,
    sprites: built.map((b, i) => {
      const entry = {
        id: b.id,
        x: placed[i].x,
        y: placed[i].y,
        w: b.img.width,
        h: b.img.height,
        anchorX: 0,
        anchorY: 0,
        layer: 'L0_Terrain',
        pixelScale: 1,
        silhouette: false,
        tags: ['landmark', 'decorative', packId, b.sp.type],
      };
      if (b.rawSource) entry.rawSource = b.rawSource;
      entry.colors = b.colors;
      return entry;
    }),
  };
  const manifestBuf = Buffer.from(`${JSON.stringify(manifest, null, 1)}\n`, 'utf8');
  return { packId, cfg, sheet, pngBuf, manifestBuf, manifest, built };
}

function runBuild({ check = false, previewDir = null } = {}) {
  let bad = 0;
  for (const packId of ['core_s3', 'core_s4']) {
    const res = buildPack(packId);
    const pngRel = `${res.cfg.dir}/landmarks.png`;
    const manRel = `${res.cfg.dir}/manifest.json`;
    if (check) {
      for (const [rel, bytes] of [[pngRel, res.pngBuf], [manRel, res.manifestBuf]]) {
        const p = join(REPO_ROOT, rel);
        const same = existsSync(p) && Buffer.compare(readFileSync(p), bytes) === 0;
        console.log(`${same ? 'identical' : 'DIFFERS  '} ${rel}`);
        if (!same) bad++;
      }
      continue;
    }
    mkdirSync(join(REPO_ROOT, res.cfg.dir), { recursive: true });
    writeFileSync(join(REPO_ROOT, pngRel), res.pngBuf);
    writeFileSync(join(REPO_ROOT, manRel), res.manifestBuf);
    const manSha = createHash('sha256').update(res.manifestBuf).digest('hex');
    console.log(
      `${packId}: ${res.built.length} sprites -> ${pngRel} (${res.sheet.width}x${res.sheet.height}) ` +
      `png=${res.manifest.imageSha256.slice(0, 12)} manifest=${manSha.slice(0, 12)}`,
    );
    for (const b of res.built) {
      console.log(
        `  ${b.id.padEnd(28)} ${String(b.img.width).padStart(2)}x${String(b.img.height).padEnd(2)} ` +
        `cols=${String(b.colors).padStart(2)} darkEdge=${b.darkEdge.toFixed(3)} ${b.sp.preserved ? '[preserved]' : `[sh=${b.sp.shadow}]`}`,
      );
    }
    if (previewDir) {
      mkdirSync(previewDir, { recursive: true });
      const bg = packId === 'core_s3' ? [73, 86, 108] : [196, 139, 85];
      const sc = scaleNearest(res.sheet, 4);
      const comp = { width: sc.width + 16, height: sc.height + 16, data: new Uint8Array((sc.width + 16) * (sc.height + 16) * 4) };
      for (let i = 0; i < comp.width * comp.height; i++) comp.data.set([...bg, 255], i * 4);
      alphaComposite(comp, sc, 8, 8);
      writePng(join(previewDir, `${packId}-landmarks-4x.png`), comp);
      writePng(join(previewDir, `${packId}-landmarks-4x-alpha.png`), sc);
    }
  }
  if (check && bad) process.exit(1);
}

// ── CLI ──────────────────────────────────────────────────────────────────────
if (isMain(import.meta.url, {
  flags: ['--extract-preserved', '--include-s3-preserved', '--generate', '--sheets', '--curate', '--check'],
  values: ['--preview'],
  positionals: true,
})) {
  const args = process.argv.slice(2);
  const has = (f) => args.includes(f);
  const flagVal = (f) => (has(f) ? args[args.indexOf(f) + 1] : null);
  const positional = args.filter((a, i) => !a.startsWith('--') && args[i - 1] !== '--preview');

  if (has('--extract-preserved')) {
    extractPreserved(has('--include-s3-preserved'));
  } else if (has('--generate')) {
    await runGenerate(positional);
  } else if (has('--sheets')) {
    const keys = positional.length ? positional : JOBS.map((j) => j.cacheKey);
    for (const k of keys) {
      const sp = buildContactSheet(k);
      if (sp) console.log(`  sheet -> ${sp}`);
    }
  } else if (has('--curate')) {
    runCurate(positional);
  } else if (has('--check')) {
    runBuild({ check: true });
  } else {
    const pv = flagVal('--preview');
    runBuild({ check: false, previewDir: pv ? resolve(pv) : null });
  }
}
