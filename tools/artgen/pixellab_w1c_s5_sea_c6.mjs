#!/usr/bin/env node
// Lane W1C — Core S5 Landmarks + Core S2 & Classic S8 Sea Set-Pieces + Classic S6 Rock Patch Repeat-Breaker.
//
// Deterministic two-mode script (+ one-time extraction & raw-to-source ingestion):
//   node tools/artgen/pixellab_w1c_s5_sea_c6.mjs --extract
//     Extracts exact cropped pixels of preserved existing sprites from committed landmarks.png into sources/.
//   node tools/artgen/pixellab_w1c_s5_sea_c6.mjs --generate [cacheKey ...]
//     Runs sequential cached PixelLab /generate-image-v2 calls into agents/pixellab-upgrade/w1c/,
//     strictly enforcing LANE_BUDGET=370, MIN_LEFT=50 subscription gens, and usage.type==='generations'.
//     Also writes labeled contact sheets under agents/pixellab-upgrade/w1c/sheets/.
//   node tools/artgen/pixellab_w1c_s5_sea_c6.mjs --sheets [cacheKey ...]
//     Rebuilds labeled candidate contact sheets from cached raw files (no API calls).
//   node tools/artgen/pixellab_w1c_s5_sea_c6.mjs --ingest [type ...]
//     Cleans, palette-locks, and writes curated SELECTIONS from agents/pixellab-upgrade/w1c/ into
//     committed assets/sprites/<pack>/sources/<type>.png and assets/tiles/sources/pl_classic_s6_rock_{0,1,2}.png.
//   node tools/artgen/pixellab_w1c_s5_sea_c6.mjs [--build] [--preview <dir>] [--check]
//     Reads ONLY committed sources/ PNGs (ZERO dependency on agents/ or PixelLab API) and deterministically
//     builds/validates/checks landmarks.png + manifest.json for core_s5, core_s2, and classic_s8, plus
//     verifies assets/tiles/sources/pl_classic_s6_rock_{0,1,2}.png.

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { encodePng, readPng, scaleNearest, writePng } from '../gfx/png.mjs';
import {
  applySelectiveOutline,
  buildPaletteEntries,
  cleanImage,
  countOrphanPixels,
  hexToRgb,
  isForbiddenMagenta,
  measureDarkEdgeFraction,
  measureSeamError,
  quantiseToPalette,
  removeOrphanPixels,
  repairTileSeams,
  rgbToHex,
  rgbToHsv,
} from './clean.mjs';
import {
  LANDMARK_SHADOW_ALPHA,
  LANDMARK_SHADOW_HEX,
  LANDMARK_SHADOW_TIERS,
  recastSilhouetteShadow,
  trimAlpha,
} from './landmarkShadow.mjs';
import { quiltSeamlessTile } from './nb3.mjs';
import { REPO_ROOT, generateCached, getBalance } from './pixellab.mjs';

export const LANE_ID = 'w1c';
export const RAW_DIR = join(REPO_ROOT, 'agents/pixellab-upgrade', LANE_ID);
export const SHEETS_DIR = join(RAW_DIR, 'sheets');
export const LEDGER_PATH = join(RAW_DIR, 'usage-ledger.jsonl');
export const LANE_BUDGET = 370;
export const MIN_LEFT = 50;

const uniq = (a) => [...new Set(a.map((h) => h.toLowerCase()))];

// ─────────────────────────────────────────────────────────────────────────────
// Palettes (loaded directly from committed palette JSONs)
// ─────────────────────────────────────────────────────────────────────────────
const PAL_S5 = JSON.parse(readFileSync(join(REPO_ROOT, 'assets/palettes/core_s5.json'), 'utf8'));
const PAL_S2 = JSON.parse(readFileSync(join(REPO_ROOT, 'assets/palettes/core_s2.json'), 'utf8'));
const PAL_C8 = JSON.parse(readFileSync(join(REPO_ROOT, 'assets/palettes/classic_s8.json'), 'utf8'));
const PAL_C6 = JSON.parse(readFileSync(join(REPO_ROOT, 'assets/palettes/classic_s6.json'), 'utf8'));
const PAL_UNITS = JSON.parse(readFileSync(join(REPO_ROOT, 'assets/palettes/units.json'), 'utf8'));

const K = '#0b0d1a';

// Core S5 ramps (civilian polar expedition white/ice-teal/timber + glacier ice + weathered steel/rust)
const S5_SN = [...PAL_S5.ice.slice(0, 7), PAL_UNITS.cryo_frost[4]]; // #1f3b68..#cfdce6, #eef6fc
const S5_BI = PAL_S5.ice.slice(7, 15); // #060e26..#aed2ec
const S5_BN = PAL_S5.fort.slice(5, 11); // #141a26..#8ea0b5
const S5_AM = PAL_S5.fort.slice(11, 14); // #52200c, #944016, #cf6f20 (skip #e89c3c)
const S5_TEAL = PAL_UNITS.livery_teal; // #0e2438..#a8e6e8
const S5_TEAK = PAL_UNITS.teak; // #2e1a12..#e0b878
const S5_CANVAS = PAL_UNITS.canvas_cream; // #4a4236..#f2e8cc
const S5_RUST = PAL_UNITS.rust.slice(0, 4); // #2a1210..#b8602c

// Core S2 ramps
const S2_SAND = PAL_S2.atoll.slice(0, 5);
const S2_SCRUB = PAL_S2.atoll.slice(5, 10);
const S2_ROCK = PAL_S2.atoll.slice(10, 14);
const S2_FORT = PAL_S2.fort.slice(0, 6);
const S2_OXIDE = PAL_S2.fort.slice(6, 10);
const S2_FOAM = PAL_S2.sea.slice(10, 12);
const S2_LAG = [PAL_S2.sea[4], PAL_S2.sea[5], PAL_S2.sea[6], PAL_S2.sea[8], PAL_S2.sea[9]];
const S2_RED = ['#5a1c1c', '#9c2c24', '#cc4834'];

// Classic S8 ramps (STRICTLY inside classic_s8.json LANDMARK_OK!)
const C8_LANDMARK_OK = new Set(uniq([
  PAL_C8.shared.black,
  ...PAL_C8.sea,
  ...PAL_C8.ground,
  ...Object.values(PAL_C8.structures).flat(),
]));
const C8_LAG = PAL_C8.sea.slice(7, 12); // L0..L4 turquoise lagoon
const C8_REEF = PAL_C8.sea.slice(12, 16); // R0..R3 coral heads
const C8_FOAM = PAL_C8.sea.slice(18, 20); // F0..F1 white surf
const C8_KELP = PAL_C8.sea.slice(20, 23); // KLP0..KLP2 dark kelp
const C8_ATOLL = PAL_C8.sea.slice(23, 27); // A0..A3 bleached coral-atoll sand
const C8_CORAL_ACC = PAL_C8.sea[27]; // CR0 ochre-coral
const C8_ROCK = PAL_C8.ground.slice(2, 6); // K0..K3 cold basalt sea-rock
const C8_STEEL = PAL_C8.ground.slice(6, 12); // C0..C5
const C8_WOOD = PAL_C8.ground.slice(12, 15); // W0..W2
const C8_RED = PAL_C8.structures.red;
const C8_RUST = PAL_C8.structures.rust;
const C8_TEAL = PAL_C8.structures.teal;

// Classic S6 rock ramp
const C6_REG = PAL_C6.ground.slice(0, 4); // R0..R3: #1c1418, #362624, #573e34, #7a5b46
const C6_HARD = PAL_C6.sand.slice(8, 12); // H0..H3: #261c1d, #45332d, #685042, #8c7058

// Sub-palettes (<= 15 non-black colors so adding #0b0d1a outline stays <= 16!)
const PALS = {
  s5_cabin: uniq([K, S5_SN[1], S5_SN[3], S5_SN[5], S5_SN[6], S5_SN[7], S5_TEAL[1], S5_TEAL[2], S5_TEAL[3], S5_TEAL[4], S5_TEAK[1], S5_TEAK[2], S5_TEAK[3], S5_TEAK[4], S5_BN[2]]),
  s5_tent: uniq([K, S5_SN[2], S5_SN[4], S5_SN[6], S5_SN[7], S5_CANVAS[0], S5_CANVAS[1], S5_CANVAS[2], S5_CANVAS[3], S5_TEAL[1], S5_TEAL[2], S5_TEAL[3], S5_TEAL[4], S5_TEAK[1], S5_TEAK[2]]),
  s5_beacon: uniq([K, S5_SN[1], S5_SN[3], S5_SN[5], S5_SN[6], S5_SN[7], S5_TEAK[1], S5_TEAK[2], S5_TEAK[3], S5_TEAK[4], S5_TEAL[1], S5_TEAL[2], S5_TEAL[3], S5_AM[1], S5_AM[2]]),
  s5_ruin: uniq([K, S5_SN[0], S5_SN[2], S5_SN[4], S5_SN[6], S5_SN[7], S5_BI[1], S5_BI[2], S5_BI[4], S5_BI[6], S5_BN[0], S5_BN[1], S5_BN[2], S5_BN[3], S5_BN[4]]),
  s5_sledge: uniq([K, S5_SN[2], S5_SN[5], S5_SN[7], S5_TEAK[0], S5_TEAK[1], S5_TEAK[2], S5_TEAK[3], S5_CANVAS[1], S5_CANVAS[2], S5_CANVAS[3], S5_TEAL[1], S5_TEAL[2], S5_TEAL[3], S5_AM[1]]),
  s5_trawler: uniq([K, S5_SN[3], S5_SN[5], S5_SN[7], S5_BI[2], S5_BI[4], S5_BI[6], S5_BN[1], S5_BN[3], S5_BN[4], S5_RUST[1], S5_RUST[2], S5_RUST[3], S5_TEAK[2], S5_TEAK[3]]),
  s5_dome: uniq([K, S5_SN[1], S5_SN[2], S5_SN[4], S5_SN[6], S5_SN[7], S5_BI[3], S5_BI[5], S5_BI[7], S5_TEAL[1], S5_TEAL[2], S5_TEAL[3], S5_TEAK[1], S5_TEAK[2], S5_TEAK[3]]),
  s5_glacier: uniq([K, S5_SN[0], S5_SN[2], S5_SN[4], S5_SN[6], S5_SN[7], S5_BI[0], S5_BI[1], S5_BI[2], S5_BI[3], S5_BI[4], S5_BI[5], S5_BI[6], S5_BI[7], PAL_S5.sea[2]]),

  s2_atoll: uniq([K, S2_SAND[1], S2_SAND[2], S2_SAND[3], S2_SAND[4], S2_SCRUB[0], S2_SCRUB[1], S2_SCRUB[2], S2_SCRUB[3], S2_SCRUB[4], S2_ROCK[0], S2_ROCK[1], S2_ROCK[2], S2_FOAM[0], S2_FOAM[1]]),
  s2_stack: uniq([K, S2_SAND[1], S2_SAND[2], S2_SAND[3], S2_SCRUB[1], S2_SCRUB[2], S2_SCRUB[3], S2_ROCK[0], S2_ROCK[1], S2_ROCK[2], S2_ROCK[3], S2_LAG[0], S2_LAG[1], S2_FOAM[0], S2_FOAM[1]]),
  s2_lagoon: uniq([K, S2_SAND[1], S2_SAND[2], S2_SAND[3], S2_SAND[4], S2_SCRUB[1], S2_SCRUB[2], S2_SCRUB[3], S2_ROCK[1], S2_LAG[0], S2_LAG[1], S2_LAG[3], S2_LAG[4], S2_FOAM[0], S2_FOAM[1]]),
  s2_wreck: uniq([K, S2_FORT[0], S2_FORT[1], S2_FORT[2], S2_FORT[3], S2_FORT[4], S2_OXIDE[0], S2_OXIDE[1], S2_OXIDE[2], S2_OXIDE[3], S2_RED[1], S2_RED[2], S2_SAND[2], S2_FOAM[0], S2_FOAM[1]]),

  c8_atoll: uniq([K, C8_ATOLL[0], C8_ATOLL[1], C8_ATOLL[2], C8_ATOLL[3], C8_LAG[0], C8_LAG[1], C8_LAG[2], C8_LAG[3], C8_REEF[1], C8_REEF[2], C8_KELP[1], C8_CORAL_ACC, C8_FOAM[0], C8_FOAM[1]]),
  c8_volcanic: uniq([K, C8_ROCK[0], C8_ROCK[1], C8_ROCK[2], C8_ROCK[3], C8_ATOLL[1], C8_ATOLL[2], C8_ATOLL[3], C8_LAG[0], C8_LAG[1], C8_LAG[2], C8_LAG[3], C8_KELP[2], C8_FOAM[0], C8_FOAM[1]]),
  c8_shoal: uniq([K, C8_ATOLL[0], C8_ATOLL[1], C8_ATOLL[2], C8_ATOLL[3], C8_ROCK[0], C8_ROCK[1], C8_ROCK[2], C8_LAG[1], C8_LAG[2], C8_LAG[3], C8_REEF[2], C8_CORAL_ACC, C8_FOAM[0], C8_FOAM[1]]),
  c8_stacks: uniq([K, C8_ROCK[0], C8_ROCK[1], C8_ROCK[2], C8_ROCK[3], PAL_C8.ground[0], PAL_C8.ground[1], C8_LAG[0], C8_LAG[1], C8_LAG[2], C8_KELP[1], C8_ATOLL[1], C8_FOAM[0], C8_FOAM[1]]),
  c8_wreck: uniq([K, C8_RUST[0], C8_RUST[1], C8_RUST[2], C8_RUST[3], C8_RED[1], C8_RED[2], C8_STEEL[0], C8_STEEL[1], C8_STEEL[2], C8_STEEL[3], C8_STEEL[4], C8_LAG[1], C8_FOAM[0], C8_FOAM[1]]),
  c8_barge: uniq([K, C8_WOOD[0], C8_WOOD[1], C8_WOOD[2], C8_RUST[0], C8_RUST[1], C8_STEEL[0], C8_STEEL[1], C8_STEEL[2], C8_STEEL[3], C8_STEEL[4], C8_STEEL[5], C8_RED[1], C8_TEAL[1], C8_FOAM[1]]),

  c6_rock_gen: uniq([K, ...C6_REG, ...C6_HARD]),
  c6_rock_soft: uniq([...C6_REG, C6_HARD[0], C6_HARD[1], C6_HARD[2]]),
  c6_rock_lock: uniq([...C6_REG]),
};

// ─────────────────────────────────────────────────────────────────────────────
// PixelLab generation jobs (25 base × 10 = 250 gens; rerolls added explicitly)
// ─────────────────────────────────────────────────────────────────────────────
const TOP = 'pure orthographic top-down 90-degree overhead view, 16-bit arcade pixel art, sunlit saturated military-shooter terrain scenery,';
const TAIL = 'single top-left 45-degree key light, bold chunky flat colour masses, crisp bright top-left bevels, selective near-black shadow-side outline, minimal or no dither, no drop shadow baked on ground, no text, no guns, no turrets, isolated centered subject, transparent background';

const lmJob = (cacheKey, subject, w, h, palKey, seed) => ({
  cacheKey,
  endpoint: '/generate-image-v2',
  mode: 'async-image',
  cost: w > 64 || h > 64 ? 15 : 10,
  kind: 'landmark',
  body: () => ({
    description: `${TOP} ${subject}, ${TAIL}`,
    image_size: { width: w, height: h },
    no_background: true,
    target_palette: { colors: PALS[palKey], max_colors: 16 },
    seed,
  }),
});

const patchJob = (cacheKey, subject, palKey, seed, size = 64, maxColors = 8) => ({
  cacheKey,
  endpoint: '/generate-image-v2',
  mode: 'async-image',
  cost: size > 64 ? 15 : 10,
  kind: 'patch',
  body: () => ({
    description: `seamless tileable pure orthographic top-down 90-degree overhead 16-bit arcade pixel art ground texture, ${subject}, single top-left key light, chunky painterly flat pixel clusters, calm dark uniform all-over density, NO thick black cartoon outlines, NO single dominant dark cross-crack, NO central blotch or hole, NO border, NO frame, NO edge rim, NO perspective, NO text, continuous infinite repeating surface`,
    image_size: { width: size, height: size },
    no_background: false,
    target_palette: { colors: PALS[palKey], max_colors: maxColors },
    seed,
  }),
});

export const JOBS = [
  // 1. Core S5 Landmarks (10 × 10 = 100 base gens)
  lmJob('w1c_cs5_beacon_mast', 'a civilian polar-expedition survey beacon mast: sturdy snow-packed octagonal wooden deck cairn with a slender ivory-and-timber tripod triangulation tower, small solar glass panel, weather-vane anemometer cross-arms and a tiny orange-rust fabric wind pennant, guy ropes staked into banked snowdrift, clearly peaceful scientific survey marker', 52, 60, 's5_beacon', 5101),
  lmJob('w1c_cs5_weather_station', 'a civilian polar-expedition meteorological research cabin seen straight from above: pitched corrugated ice-teal and bright white snow-dusted roof with central ridge beam and small stove chimney, warm weathered timber front porch with two tiny wooden supply crates, attached side white louvered Stevenson screen weather box on a snow bank', 52, 60, 's5_cabin', 5102),
  lmJob('w1c_cs5_buried_ruin', 'ancient frost-encrusted collapsed stone archway and half-buried arctic stone foundation ruins seen straight from above: crumbling weathered dark-slate masonry blocks and broken rectangular wall corners covered by smooth pale snowdrifts and fractured sapphire glacier ice slabs', 52, 60, 's5_ruin', 5103),
  lmJob('w1c_cs5_supply_sledge', 'a parked civilian polar-expedition heavy timber cargo sledge resting on wide wooden ski runners seen straight from above: lashed pale-canvas and ice-teal tarpaulin provision bundles, wooden expedition crates, coiled rope, and two weathered fuel barrels dusted with snow', 52, 60, 's5_sledge', 5104),
  lmJob('w1c_cs5_radar_hut', 'a civilian polar-expedition domed survey tent camp seen straight from above: round paneled pale-cream-canvas and ice-teal geodesic expedition tent with ribbed seams, short snow-drifted timber entrance tunnel, and a small wooden gear rack with coiled cable beside it', 52, 60, 's5_tent', 5105),
  lmJob('w1c_cs5_ice_trawler', 'an abandoned weathered wooden-and-rusted-steel polar fishing trawler boat frozen diagonally in cracked pack-ice seen straight from above: snow-dusted planked deck, faded rust-oxide hull planks, small cream-and-slate wheelhouse cabin, broken wooden mast and angular sapphire ice wedges gripping the hull', 52, 64, 's5_trawler', 5106),
  lmJob('w1c_cs5_dome_station', 'a civilian polar-science twin geodesic observatory station seen straight from above: one larger and one smaller faceted white-and-pale-ice-blue fiberglass geodesic dome linked by a short elevated warm-timber walkway, dark-teal frosted glass skylight panels, banked by soft snowdrifts', 56, 64, 's5_dome', 5107),
  lmJob('w1c_cs5_glacial_arch', 'a dramatic natural glacial ice arch formation seen straight from above: thick curving sculpted bridge of sunlit white snow-capped sapphire glacier ice spanning over a dark deep-navy arctic melt cleft, faceted crystalline blue-ice ledges and jagged frost ridges', 56, 64, 's5_glacier', 5108),
  lmJob('w1c_cs5_snowcat_shed', 'a civilian polar-expedition curved-roof quonset equipment shelter seen straight from above: barrel-vaulted corrugated bright ice-teal and white snow-dusted roof with ribbed arch seams, weathered timber double-door threshold and cleared wooden plank ramp at the south end with spare wooden crates', 56, 60, 's5_cabin', 5109),
  lmJob('w1c_cs5_ridge_spire', 'a dramatic jagged cluster of upturned sapphire glacier-ice pressure-ridge spires and faceted crystalline ice pinnacles seen straight from above: sharp angular crystalline white-lit NW ridges and deep indigo-sapphire SE cliff facets rising from a banked snowdrift base', 52, 64, 's5_glacier', 5110),

  // 2. Core S2 Sea Set-Pieces (6 × 10 = 60 base gens)
  lmJob('w1c_cs2_atoll_reef_a', 'an organic curving sunlit golden-coral sand atoll reef islet seen straight from above: asymmetrical tapered golden sand spit, lush tight cluster of dark emerald-green tropical palm tree crowns, a few dark grey volcanic basalt boulders, surrounded by a thin crisp scalloped white breaking surf foam rim', 84, 76, 's2_atoll', 2101),
  lmJob('w1c_cs2_atoll_reef_b', 'an elongated twin-lobed golden coral sandbar cay and rocky reef islet seen straight from above: two linked irregular golden sand patches with scattered dark emerald coastal scrub bushes, jagged grey basalt reef rocks, a tiny shallow cove, edged by a thin crisp scalloped white breaking surf foam rim', 80, 84, 's2_atoll', 2102),
  lmJob('w1c_cs2_sea_stack_arch', 'a rugged natural dark volcanic basalt sea-stack and coastal stone arch seen straight from above: dramatic stepped jagged dark-slate and charcoal volcanic rock crags bridging a small narrow turquoise-blue channel, tiny golden sand pocket ledge, two small dark emerald scrub tufts, crisp white surf foam rim around the rocks', 76, 72, 's2_stack', 2103),
  lmJob('w1c_cs2_coral_lagoon', 'an organic horseshoe-shaped sunlit golden coral-sand ring atoll enclosing a calm bright sky-blue shallow turquoise lagoon seen straight from above: irregular tapered sand ring open on one side, tiny dark coral heads submerged inside the lagoon, a small dark emerald palm tuft on the wider horn, crisp white surf foam rim on outer ocean edge', 88, 80, 's2_lagoon', 2104),
  lmJob('w1c_cs2_wreck_freighter', 'a half-sunken weathered rusted-steel and battleship-grey merchant cargo freighter shipwreck grounded diagonally in open ocean seen straight from above: tilted elongated steel hull with faded red-oxide waterline, two dark open flooded cargo holds, bent derrick crane boom, broken stub mast, subtle crisp white surf foam splashes along the hull', 80, 60, 's2_wreck', 2105),
  lmJob('w1c_cs2_wreck_corvette', 'a half-submerged derelict timber-and-steel coastal vessel wreck broken in half across dark reef rocks seen straight from above: weathered rusted brown-oxide and slate-grey listing hull, snapped tilted bridge superstructure and funnel, exposed skeletal hull ribs, white surf foam breaking around the shattered prow', 76, 56, 's2_wreck', 2106),

  // 3. Classic S8 Sea Set-Pieces (6 × 10 = 60 base gens — strictly classic_s8 bleached-coral/basalt/turquoise palette)
  lmJob('w1c_s8_atoll_crescent', 'an organic crescent-shaped bleached pale ivory-cream coral-sand atoll ring enclosing a bright electric-turquoise shallow lagoon seen straight from above: tapered pale cream-sand crescent, dark teal-jade submerged coral heads and muted ochre-brown coral patches along the inner rim, crisp white breaking surf foam on the outer ocean edge, no green grass or palm trees', 84, 80, 'c8_atoll', 8101),
  lmJob('w1c_s8_atoll_volcanic', 'a jagged dark cold-basalt volcanic crater-rim reef atoll ring seen straight from above: broken rugged ring of stepped dark blue-grey volcanic rock cliffs with a small bleached pale ivory-sand inner cove and deep turquoise-teal caldera lagoon in the center, dark teal kelp smudges, subtle crisp white surf foam rim on outer ocean edge', 84, 80, 'c8_volcanic', 8102),
  lmJob('w1c_s8_reef_shoal_a', 'an organic sprawling cluster of exposed bleached ivory coral-sand shoal spits and dark basalt reef rocks seen straight from above: scattered irregular pale cream sandbars linked by bright turquoise shallow reef water, muted teal-jade and ochre-brown brain-coral reef heads, thin crisp white breaking surf rim, no palm trees', 88, 72, 'c8_shoal', 8103),
  lmJob('w1c_s8_sea_stacks', 'a rugged cluster of three jagged dark cold-basalt volcanic sea-stacks and razor reef pinnacles rising from open ocean seen straight from above: sharp angular dark slate-grey layered rock crags with sunlit pale stone ridge crests and deep near-black fissures, crisp white breaking surf foam collars hugging the submerged bases', 76, 72, 'c8_stacks', 8104),
  lmJob('w1c_s8_wreck_tanker', 'a half-sunken rusted steel coastal oil tanker shipwreck split diagonally across a shallow reef seen straight from above: weathered dark-rust and faded crimson-oxide steel deck with broken central catwalk, rusted cylindrical deck pipe manifolds, flooded dark bow section and aft wheelhouse ruin, subtle crisp white surf foam along the hull', 80, 60, 'c8_wreck', 8105),
  lmJob('w1c_s8_work_barge', 'a derelict weathered floating timber-and-steel marine salvage work barge pontoon platform seen straight from above: rectangular heavy brown planked wooden deck bordered by dark riveted steel float pontoons, small rusted steel A-frame hoist derrick, coiled anchor chain, wooden salvage crates and mooring bollards, small red-oxide cabin hut', 76, 60, 'c8_barge', 8106),

  // 4. Classic S6 Rock Patch Repeat-Breaker (3 × 10 = 30 base gens)
  patchJob('w1c_s6_rock_0', 'dark desert ironstone and basalt reg bedrock: broad irregular interlocking flat dark charcoal-umber fractured stone plates with fine shallow weathered gravel fissures and restrained warm-brown sunlit top-left ledge edges, even calm low-contrast matte desert rock surface', 'c6_rock_gen', 6101),
  patchJob('w1c_s6_rock_1', 'dark desert scree and layered dark-shale outcrop floor: varied small-to-medium angular dark umber stone fragments and broken eroded shale chips scattered evenly across dark compacted charcoal-brown earth with subtle warm-taupe sunlit top-left bevels, uniform density, no big dark voids', 'c6_rock_gen', 6102),
  patchJob('w1c_s6_rock_2', 'weathered dark desert basalt cobble and wind-scoured stratified rock pavement: undulating low dark brown-charcoal sedimentary stone slabs with subtle parallel diagonal erosion strata and tiny pebbled seams, restrained calm dark tone, even coverage across the entire square', 'c6_rock_gen', 6103),

  // 4b. Rerolls (r1): tanker (64x64, full unclipped margin) + 3 rock patches (80x80 -> trim 2px -> 76x76 -> closed-loop min-cut quilt to 64x64)
  lmJob('w1c_s8_wreck_tanker_r1', 'a compact half-sunken rusted steel coastal oil tanker shipwreck resting diagonally on a shallow reef seen straight from above: weathered dark-rust and faded crimson-oxide steel hull with broken deck catwalk, small rusted cylindrical pipe manifolds, tiny aft wheelhouse ruin, flooded dark midship breach, subtle crisp white surf foam splashes, small compact vessel fitting entirely inside the center of the canvas with generous empty transparent margin around all four sides, both pointed bow and rounded stern completely visible and never touching or cropped by any image edge', 64, 64, 'c8_wreck', 8205),
  patchJob('w1c_s6_rock_0_r1', 'dark desert ironstone and weathered basalt reg bedrock: broad irregular interlocking flat dark umber-brown and charcoal stone slabs with subtle eroded shallow gravel seams and muted warm-brown sunlit top-left bevels, gentle low-contrast matte desert rock floor, no dark grid lines', 'c6_rock_soft', 6201, 80, 6),
  patchJob('w1c_s6_rock_1_r1', 'dark desert scree and eroded dark-shale gravel bed: varied small-to-medium muted dark-umber angular shale chips and worn rounded pebbles scattered uniformly across compacted dark charcoal-brown desert earth with subtle warm-brown sunlit facets, calm restrained tone, even texture everywhere', 'c6_rock_soft', 6202, 80, 6),
  patchJob('w1c_s6_rock_2_r1', 'weathered dark desert fractured sandstone and wind-scoured reg pavement: organic overlapping low dark brown-grey rock shelves with soft shallow erosion ripples, patchy dusty grit and scattered small flat stones, calm muted value range, no diagonal trench or river crack', 'c6_rock_soft', 6203, 80, 6),
];

// ─────────────────────────────────────────────────────────────────────────────
// Curated raw candidate selections (populated AFTER visual contact-sheet inspection!)
// Format: { key: '<cacheKey>', raw: <number>, maxW?, maxH?, stripBg?, outline?, shadowDot?, surfCollar?, orphanPasses? }
// ─────────────────────────────────────────────────────────────────────────────
const SELECTIONS = {
  // Core S5 (10 — all native 1x except glacial_arch gently fitted to 46px flank width)
  cs5_beacon_mast: { key: 'w1c_cs5_beacon_mast', raw: 7 },
  cs5_weather_station: { key: 'w1c_cs5_weather_station', raw: 10 },
  cs5_buried_ruin: { key: 'w1c_cs5_buried_ruin', raw: 5 },
  cs5_supply_sledge: { key: 'w1c_cs5_supply_sledge', raw: 1 },
  cs5_radar_hut: { key: 'w1c_cs5_radar_hut', raw: 6 },
  cs5_ice_trawler: { key: 'w1c_cs5_ice_trawler', raw: 0, stripWhiskers: true },
  cs5_dome_station: { key: 'w1c_cs5_dome_station', raw: 0 },
  cs5_glacial_arch: { key: 'w1c_cs5_glacial_arch', raw: 6 },
  cs5_snowcat_shed: { key: 'w1c_cs5_snowcat_shed', raw: 5 },
  cs5_ridge_spire: { key: 'w1c_cs5_ridge_spire', raw: 2 },
  // Core S2 (6 — all native 1x!)
  cs2_atoll_reef_a: { key: 'w1c_cs2_atoll_reef_a', raw: 2, outline: false },
  cs2_atoll_reef_b: { key: 'w1c_cs2_atoll_reef_b', raw: 4, outline: false },
  cs2_sea_stack_arch: { key: 'w1c_cs2_sea_stack_arch', raw: 3, outline: false },
  cs2_coral_lagoon: { key: 'w1c_cs2_coral_lagoon', raw: 0, outline: false },
  cs2_wreck_freighter: { key: 'w1c_cs2_wreck_freighter', raw: 0, outline: false },
  cs2_wreck_corvette: { key: 'w1c_cs2_wreck_corvette', raw: 0, outline: false },
  // Classic S8 (6 — all native 1x; wreck_tanker pending r1 reroll)
  s8_atoll_crescent: { key: 'w1c_s8_atoll_crescent', raw: 1, outline: false },
  s8_atoll_volcanic: { key: 'w1c_s8_atoll_volcanic', raw: 4, outline: true, shadowDot: 0.08 },
  s8_reef_shoal_a: { key: 'w1c_s8_reef_shoal_a', raw: 6, outline: false },
  s8_sea_stacks: { key: 'w1c_s8_sea_stacks', raw: 3, outline: false },
  s8_wreck_tanker: { key: 'w1c_s8_wreck_tanker_r1', raw: 3, outline: false },
  s8_work_barge: { key: 'w1c_s8_work_barge', raw: 8, outline: true, shadowDot: 0.08 },
  // Classic S6 rock patches (3 — 80x80 -> trim 2px -> 76x76 -> closed-loop min-cut quilt to exact 64x64)
  s6_rock_0: { key: 'w1c_s6_rock_0_r1', raw: 4, borderTrim: 2, normalizeL: false },
  s6_rock_1: { key: 'w1c_s6_rock_1_r1', raw: 3, borderTrim: 2, normalizeL: false },
  s6_rock_2: { key: 'w1c_s6_rock_2_r1', raw: 2, borderTrim: 2, normalizeL: false },
};

// ─────────────────────────────────────────────────────────────────────────────
// Pack definitions (read ONLY from committed assets/sprites/<pack>/sources/)
// ─────────────────────────────────────────────────────────────────────────────
const PACKS = [
  {
    name: 'core_s5-landmarks',
    dir: join(REPO_ROOT, 'assets/sprites/core_s5-landmarks'),
    prefix: 'v8p_lm_cs5_',
    tag: 'core_s5',
    maxW: 360,
    indent: 1,
    strictPalette: null,
    generator: 'tools/artgen/pixellab_w1c_s5_sea_c6.mjs (PixelLab v2 + clean.mjs + landmarkShadow.mjs)',
    note: 'Core Sector 5 (Frozen Sea) decorative landmarks: tabular & spire icebergs, glacial arch, ridge spires, frozen wrecks/trawler, and civilian polar-expedition stations. Unified hard cast shadow baked (#0b0d1a, alpha 150).',
    sprites: [
      { type: 'beacon_mast', sel: 'cs5_beacon_mast', pal: 's5_beacon', shadow: LANDMARK_SHADOW_TIERS.tall, maxDims: [42, 54], fallbackHex: S5_TEAK[2] },
      { type: 'weather_station', sel: 'cs5_weather_station', pal: 's5_cabin', shadow: LANDMARK_SHADOW_TIERS.medium, maxDims: [44, 56], fallbackHex: S5_TEAK[2] },
      { type: 'buried_ruin', sel: 'cs5_buried_ruin', pal: 's5_ruin', shadow: LANDMARK_SHADOW_TIERS.lowMed, maxDims: [44, 54], fallbackHex: S5_BN[3] },
      { type: 'ice_wreck', preserved: true },
      { type: 'supply_sledge', sel: 'cs5_supply_sledge', pal: 's5_sledge', shadow: LANDMARK_SHADOW_TIERS.low, maxDims: [44, 58], fallbackHex: S5_TEAK[2] },
      { type: 'radar_hut', sel: 'cs5_radar_hut', pal: 's5_tent', shadow: LANDMARK_SHADOW_TIERS.medium, maxDims: [44, 56], fallbackHex: S5_CANVAS[2] },
      { type: 'iceberg_tabular', preserved: true },
      { type: 'iceberg_spire', preserved: true },
      { type: 'ice_trawler', sel: 'cs5_ice_trawler', pal: 's5_trawler', shadow: LANDMARK_SHADOW_TIERS.medium, maxDims: [44, 58], fallbackHex: S5_TEAK[2] },
      { type: 'dome_station', sel: 'cs5_dome_station', pal: 's5_dome', shadow: LANDMARK_SHADOW_TIERS.lowMed, maxDims: [46, 59], fallbackHex: S5_SN[5] },
      { type: 'glacial_arch', sel: 'cs5_glacial_arch', pal: 's5_glacier', shadow: LANDMARK_SHADOW_TIERS.medium, maxDims: [46, 56], fallbackHex: S5_BI[5] },
      { type: 'snowcat_shed', sel: 'cs5_snowcat_shed', pal: 's5_cabin', shadow: LANDMARK_SHADOW_TIERS.lowMed, maxDims: [46, 58], fallbackHex: S5_TEAL[2] },
      { type: 'ridge_spire', sel: 'cs5_ridge_spire', pal: 's5_glacier', shadow: LANDMARK_SHADOW_TIERS.tall, maxDims: [42, 56], fallbackHex: S5_BI[4] },
    ],
  },
  {
    name: 'core_s2-landmarks',
    dir: join(REPO_ROOT, 'assets/sprites/core_s2-landmarks'),
    prefix: 'v8p_lm_cs2_',
    tag: 'core_s2',
    maxW: 420,
    indent: 2,
    strictPalette: null,
    generator: 'tools/artgen/pixellab_w1c_s5_sea_c6.mjs (PixelLab v2 + clean.mjs + landmarkShadow.mjs)',
    note: 'Decorative Core Sector 2 (Azure Armada) PixelLab open-ocean naval set-pieces: sunlit golden sand lighthouse atolls, organic coral atolls & sea-stacks, armored sea-fort moles & bastions, sunken shipwrecks, floating drydocks, channel buoy lines, and palm-wharf sand atolls. Top-left anchored, hard cast shadow #0b0d1a @ 150.',
    sprites: [
      { type: 'lighthouse_atoll', preserved: true },
      { type: 'lighthouse_pier', preserved: true },
      { type: 'sea_fort_mole', preserved: true },
      { type: 'sea_bastion', preserved: true },
      { type: 'fort_tower', preserved: true },
      { type: 'sunken_cruiser', preserved: true },
      { type: 'floating_drydock', preserved: true },
      { type: 'drydock_crates', preserved: true },
      { type: 'buoy_line', preserved: true },
      { type: 'buoy_boom', preserved: true },
      { type: 'atoll_wharf', preserved: true },
      { type: 'atoll_cay', preserved: true },
      { type: 'atoll_reef_a', sel: 'cs2_atoll_reef_a', pal: 's2_atoll', shadow: LANDMARK_SHADOW_TIERS.lowMed, maxDims: [80, 72], fallbackHex: S2_SAND[3], isSeaIsland: true },
      { type: 'atoll_reef_b', sel: 'cs2_atoll_reef_b', pal: 's2_atoll', shadow: LANDMARK_SHADOW_TIERS.lowMed, maxDims: [76, 80], fallbackHex: S2_SAND[3], isSeaIsland: true },
      { type: 'sea_stack_arch', sel: 'cs2_sea_stack_arch', pal: 's2_stack', shadow: LANDMARK_SHADOW_TIERS.medium, maxDims: [72, 68], fallbackHex: S2_ROCK[2], isSeaIsland: true },
      { type: 'coral_lagoon', sel: 'cs2_coral_lagoon', pal: 's2_lagoon', shadow: LANDMARK_SHADOW_TIERS.lowMed, maxDims: [84, 76], fallbackHex: S2_SAND[3], isSeaIsland: true },
      { type: 'wreck_freighter', sel: 'cs2_wreck_freighter', pal: 's2_wreck', shadow: LANDMARK_SHADOW_TIERS.low, maxDims: [74, 56], fallbackHex: S2_OXIDE[2] },
      { type: 'wreck_corvette', sel: 'cs2_wreck_corvette', pal: 's2_wreck', shadow: LANDMARK_SHADOW_TIERS.low, maxDims: [70, 52], fallbackHex: S2_OXIDE[2] },
    ],
  },
  {
    name: 'classic_s8-landmarks',
    dir: join(REPO_ROOT, 'assets/sprites/classic_s8-landmarks'),
    prefix: 'v8p_lm_s8_',
    tag: 'classic_s8',
    maxW: 420,
    indent: 2,
    strictPalette: C8_LANDMARK_OK,
    generator: 'tools/artgen/pixellab_w1c_s5_sea_c6.mjs (PixelLab v2 + clean.mjs + landmarkShadow.mjs)',
    note: 'Decorative Classic Stage 8 (Reef Armada) PixelLab maritime set-pieces: bleached coral-sand atolls, volcanic reef rings, sea-stacks, half-submerged shipwrecks, fishing-net buoy fields, floating pontoon docks, salvage work barges, crane sea-forts, reef channel beacons. Top-left anchored, hard cast shadow #0b0d1a @ 150.',
    sprites: [
      { type: 'wreck_hulk', preserved: true },
      { type: 'wreck_funnel', preserved: true },
      { type: 'wreck_bow', preserved: true },
      { type: 'fishing_nets', preserved: true },
      { type: 'net_pens', preserved: true },
      { type: 'floating_dock', preserved: true },
      { type: 'pontoon_slip', preserved: true },
      { type: 'sea_fort_crane', preserved: true },
      { type: 'sea_fort_oct', preserved: true },
      { type: 'buoy_beacon', preserved: true },
      { type: 'atoll_crescent', sel: 's8_atoll_crescent', pal: 'c8_atoll', shadow: LANDMARK_SHADOW_TIERS.lowMed, maxDims: [80, 74], fallbackHex: C8_ATOLL[2], isSeaIsland: true },
      { type: 'atoll_volcanic', sel: 's8_atoll_volcanic', pal: 'c8_volcanic', shadow: LANDMARK_SHADOW_TIERS.medium, maxDims: [78, 74], fallbackHex: C8_ROCK[2], isSeaIsland: true },
      { type: 'reef_shoal_a', sel: 's8_reef_shoal_a', pal: 'c8_shoal', shadow: LANDMARK_SHADOW_TIERS.low, maxDims: [82, 68], fallbackHex: C8_ATOLL[2], isSeaIsland: true },
      { type: 'sea_stacks', sel: 's8_sea_stacks', pal: 'c8_stacks', shadow: LANDMARK_SHADOW_TIERS.medTall, maxDims: [70, 66], fallbackHex: C8_ROCK[2], isSeaIsland: true },
      { type: 'wreck_tanker', sel: 's8_wreck_tanker', pal: 'c8_wreck', shadow: LANDMARK_SHADOW_TIERS.low, maxDims: [74, 56], fallbackHex: C8_RUST[2] },
      { type: 'work_barge', sel: 's8_work_barge', pal: 'c8_barge', shadow: LANDMARK_SHADOW_TIERS.lowMed, maxDims: [70, 56], fallbackHex: C8_WOOD[1] },
    ],
  },
];

// ─────────────────────────────────────────────────────────────────────────────
// Helpers: image manipulation, cleaning, tiny 3x5 bitmap font for contact sheets
// ─────────────────────────────────────────────────────────────────────────────
const blank = (w, h) => ({ width: w, height: h, data: new Uint8Array(w * h * 4) });

function cropSub(img, x0, y0, w, h) {
  const out = blank(w, h);
  for (let y = 0; y < h; y++) {
    out.data.set(img.data.subarray(((y0 + y) * img.width + x0) * 4, ((y0 + y) * img.width + x0 + w) * 4), y * w * 4);
  }
  return out;
}

function fitMaxDims(img, maxW, maxH) {
  const s = Math.min(1, maxW / img.width, maxH / img.height);
  if (s >= 0.999) return img;
  const nw = Math.max(1, Math.round(img.width * s));
  const nh = Math.max(1, Math.round(img.height * s));
  const out = blank(nw, nh);
  for (let y = 0; y < nh; y++) {
    const sy = Math.min(img.height - 1, Math.floor((y + 0.5) / s));
    for (let x = 0; x < nw; x++) {
      const sx = Math.min(img.width - 1, Math.floor((x + 0.5) / s));
      out.data.set(img.data.subarray((sy * img.width + sx) * 4, (sy * img.width + sx) * 4 + 4), (y * nw + x) * 4);
    }
  }
  return out;
}

function scrubForbiddenColors(img, fallbackHex) {
  const out = { width: img.width, height: img.height, data: img.data.slice() };
  const [fr, fg, fb] = hexToRgb(fallbackHex);
  for (let i = 0; i < out.data.length; i += 4) {
    if (out.data[i + 3] < 128) continue;
    const r = out.data[i], g = out.data[i + 1], b = out.data[i + 2];
    const { h, s, v } = rgbToHsv(r, g, b);
    const badYellow = h >= 38 && h <= 64 && s > 0.56 && v > 0.66;
    const badMag = h >= 278 && h <= 342 && s > 0.52 && v > 0.52;
    if (badYellow || badMag) {
      out.data[i] = fr; out.data[i + 1] = fg; out.data[i + 2] = fb;
    }
  }
  return out;
}

function stripBorderDarkBg(img, rMax = 44, gMax = 50, bMax = 72) {
  const { width: W, height: H } = img;
  const data = img.data.slice();
  const seen = new Uint8Array(W * H);
  const q = [];
  const push = (x, y) => {
    const p = y * W + x;
    if (seen[p]) return;
    const o = p * 4;
    if (data[o + 3] > 0 && !(data[o] < rMax && data[o + 1] < gMax && data[o + 2] < bMax)) return;
    seen[p] = 1;
    q.push(p);
  };
  for (let x = 0; x < W; x++) { push(x, 0); push(x, H - 1); }
  for (let y = 0; y < H; y++) { push(0, y); push(W - 1, y); }
  while (q.length) {
    const p = q.pop();
    const o = p * 4;
    data[o] = data[o + 1] = data[o + 2] = data[o + 3] = 0;
    const x = p % W, y = (p - x) / W;
    if (x > 0) push(x - 1, y);
    if (x + 1 < W) push(x + 1, y);
    if (y > 0) push(x, y - 1);
    if (y + 1 < H) push(x, y + 1);
  }
  return { width: W, height: H, data };
}

function stripDarkWhiskers(img, vMax = 0.14) {
  const { width: W, height: H, data } = img;
  const out = data.slice();
  const isBright = (x, y) => {
    if (x < 0 || y < 0 || x >= W || y >= H) return false;
    const o = (y * W + x) * 4;
    if (data[o + 3] < 128) return false;
    return rgbToHsv(data[o], data[o + 1], data[o + 2]).v > vMax;
  };
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const o = (y * W + x) * 4;
    if (data[o + 3] < 128) continue;
    if (rgbToHsv(data[o], data[o + 1], data[o + 2]).v > vMax) continue;
    // Keep dark outline pixels immediately adjacent (4-connected or diagonal) to a non-dark body pixel
    let adj = false;
    for (let dy = -1; dy <= 1 && !adj; dy++) for (let dx = -1; dx <= 1; dx++) {
      if ((dx || dy) && isBright(x + dx, y + dy)) { adj = true; break; }
    }
    if (!adj) out[o] = out[o + 1] = out[o + 2] = out[o + 3] = 0;
  }
  return { width: W, height: H, data: out };
}

function dropTinyComponents(img, minPx = 8) {
  const { width: W, height: H } = img;
  const data = img.data.slice();
  const seen = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const p0 = y * W + x;
    if (seen[p0] || data[p0 * 4 + 3] < 128) continue;
    const comp = [p0];
    seen[p0] = 1;
    for (let k = 0; k < comp.length; k++) {
      const q = comp[k], qx = q % W, qy = (q / W) | 0;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]]) {
        const nx = qx + dx, ny = qy + dy;
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        const np = ny * W + nx;
        if (!seen[np] && data[np * 4 + 3] >= 128) { seen[np] = 1; comp.push(np); }
      }
    }
    if (comp.length < minPx) {
      for (const q of comp) { data[q * 4] = data[q * 4 + 1] = data[q * 4 + 2] = data[q * 4 + 3] = 0; }
    }
  }
  return { width: W, height: H, data };
}

function addWhiteSurfCollar(img, f0Hex, f1Hex) {
  const pad = 2;
  const W = img.width + pad * 2, H = img.height + pad * 2;
  const out = new Uint8Array(W * H * 4);
  const body = new Uint8Array(W * H);
  for (let y = 0; y < img.height; y++) {
    for (let x = 0; x < img.width; x++) {
      const so = (y * img.width + x) * 4;
      if (img.data[so + 3] === 255) {
        body[(y + pad) * W + (x + pad)] = 1;
        out.set(img.data.subarray(so, so + 4), ((y + pad) * W + (x + pad)) * 4);
      }
    }
  }
  const f1 = hexToRgb(f1Hex), f0 = hexToRgb(f0Hex);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (body[y * W + x]) continue;
    let minD = 9;
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
      const nx = x + dx, ny = y + dy;
      if (nx >= 0 && nx < W && ny >= 0 && ny < H && body[ny * W + nx]) {
        const d = Math.hypot(dx, dy);
        if (d < minD) minD = d;
      }
    }
    const wave = Math.sin(x * 0.7 + y * 0.55) * 0.45;
    if (minD <= 1.25) out.set([...f1, 255], (y * W + x) * 4);
    else if (minD + wave <= 2.0) out.set([...f0, 255], (y * W + x) * 4);
  }
  return trimAlpha({ width: W, height: H, data: out });
}

function tile2x2(img) {
  const { width: w, height: h, data } = img;
  const out = blank(w * 2, h * 2);
  for (let y = 0; y < h * 2; y++) {
    const sy = y % h;
    for (let x = 0; x < w * 2; x++) {
      const sx = x % w;
      out.data.set(data.subarray((sy * w + sx) * 4, (sy * w + sx) * 4 + 4), (y * w * 2 + x) * 4);
    }
  }
  return out;
}

function maxCheckerboard16(img) {
  const { width: w, height: h, data } = img;
  const key = (x, y) => {
    const o = (y * w + x) * 4;
    return (data[o] << 16) | (data[o + 1] << 8) | data[o + 2];
  };
  let worst = 0;
  for (let ty = 0; ty < h; ty += 16) for (let tx = 0; tx < w; tx += 16) {
    let dith = 0;
    for (let ly = 1; ly < 15; ly++) for (let lx = 1; lx < 15; lx++) {
      const x = tx + lx, y = ty + ly;
      const p = key(x, y), n = key(x - 1, y);
      if (n === p || key(x + 1, y) !== n || key(x, y - 1) !== n || key(x, y + 1) !== n) continue;
      if (key(x - 1, y - 1) === p && key(x + 1, y + 1) === p && key(x - 1, y + 1) === p && key(x + 1, y - 1) === p) dith++;
    }
    worst = Math.max(worst, dith / 256);
  }
  return worst;
}

function softenCheckerboardToroidal(img) {
  const { width: w, height: h } = img;
  const data = img.data.slice();
  const keyAt = (buf, x, y) => {
    const nx = ((x % w) + w) % w, ny = ((y % h) + h) % h;
    const o = (ny * w + nx) * 4;
    return (buf[o] << 16) | (buf[o + 1] << 8) | buf[o + 2];
  };
  for (let pass = 0; pass < 4; pass++) {
    const snap = data.slice();
    let changed = 0;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const p = keyAt(snap, x, y), n = keyAt(snap, x - 1, y);
      if (n === p) continue;
      if (keyAt(snap, x + 1, y) !== n || keyAt(snap, x, y - 1) !== n || keyAt(snap, x, y + 1) !== n) continue;
      if (keyAt(snap, x - 1, y - 1) === p && keyAt(snap, x + 1, y + 1) === p && keyAt(snap, x - 1, y + 1) === p && keyAt(snap, x + 1, y - 1) === p) {
        const o = (y * w + x) * 4;
        data[o] = (n >> 16) & 255; data[o + 1] = (n >> 8) & 255; data[o + 2] = n & 255;
        changed++;
      }
    }
    if (!changed) break;
  }
  return { width: w, height: h, data };
}

const FONT3X5 = {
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
};

function drawLabel(img, text, x0, y0, scale = 2) {
  const s = String(text);
  const bw = s.length * 4 * scale + 2 * scale;
  const bh = 7 * scale;
  for (let y = y0; y < Math.min(img.height, y0 + bh); y++) {
    for (let x = x0; x < Math.min(img.width, x0 + bw); x++) {
      img.data.set([10, 12, 22, 255], (y * img.width + x) * 4);
    }
  }
  for (let ci = 0; ci < s.length; ci++) {
    const g = FONT3X5[s[ci]];
    if (!g) continue;
    for (let gy = 0; gy < 5; gy++) for (let gx = 0; gx < 3; gx++) {
      if (g[gy][gx] !== '1') continue;
      for (let dy = 0; dy < scale; dy++) for (let dx = 0; dx < scale; dx++) {
        const px = x0 + scale + (ci * 4 + gx) * scale + dx;
        const py = y0 + scale + gy * scale + dy;
        if (px < img.width && py < img.height) img.data.set([255, 240, 140, 255], (py * img.width + px) * 4);
      }
    }
  }
}

function buildContactSheet(cacheKey, kind) {
  const metaPath = join(RAW_DIR, cacheKey, 'meta.json');
  if (!existsSync(metaPath)) return;
  const meta = JSON.parse(readFileSync(metaPath, 'utf8'));
  const files = (meta.files || []).filter((f) => existsSync(f));
  if (!files.length) return;
  mkdirSync(SHEETS_DIR, { recursive: true });

  const isPatch = kind === 'patch';
  const imgs = files.map((f) => {
    let im = readPng(f);
    if (isPatch) {
      if (im.width >= 72 && im.height >= 72) {
        const trim = im.width >= 88 ? 4 : 2;
        im = cropSub(im, trim, trim, im.width - trim * 2, im.height - trim * 2);
        im = quiltSeamlessTile(im, 64, 64);
      }
      im = tile2x2(im);
    }
    return im;
  });
  const scale = isPatch ? 2 : imgs[0].width <= 56 ? 3 : 2;
  const cw = imgs[0].width * scale;
  const ch = imgs[0].height * scale;
  const cols = isPatch ? Math.min(4, imgs.length) : Math.min(6, imgs.length);
  const rows = Math.ceil(imgs.length / cols);
  const pad = 8;
  const W = cols * cw + (cols + 1) * pad;
  const H = rows * ch + (rows + 1) * pad;
  const board = blank(W, H);
  // Subtle mid-slate background for landmarks so both bright snow/foam and dark outlines are visible
  const bg = cacheKey.includes('_cs5_') ? [24, 52, 86] : [18, 56, 108];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const chk = ((x >> 3) + (y >> 3)) & 1;
    board.data.set([bg[0] + chk * 10, bg[1] + chk * 10, bg[2] + chk * 10, 255], (y * W + x) * 4);
  }
  imgs.forEach((im, idx) => {
    const sc = scaleNearest(im, scale);
    const col = idx % cols, row = Math.floor(idx / cols);
    const ox = pad + col * (cw + pad), oy = pad + row * (ch + pad);
    for (let y = 0; y < sc.height; y++) for (let x = 0; x < sc.width; x++) {
      const so = (y * sc.width + x) * 4;
      const a = sc.data[so + 3] / 255;
      if (a <= 0) continue;
      const doff = ((oy + y) * W + (ox + x)) * 4;
      board.data[doff] = Math.round(board.data[doff] * (1 - a) + sc.data[so] * a);
      board.data[doff + 1] = Math.round(board.data[doff + 1] * (1 - a) + sc.data[so + 1] * a);
      board.data[doff + 2] = Math.round(board.data[doff + 2] * (1 - a) + sc.data[so + 2] * a);
    }
    drawLabel(board, idx, ox + 2, oy + 2, 2);
  });
  const outPath = join(SHEETS_DIR, `${cacheKey}.png`);
  writePng(outPath, board);
  console.log(`  sheet ${outPath} (${imgs.length} candidates, ${W}x${H})`);
}

// ─────────────────────────────────────────────────────────────────────────────
// Billing & ledger helpers
// ─────────────────────────────────────────────────────────────────────────────
function laneSpent() {
  if (!existsSync(LEDGER_PATH)) return 0;
  let total = 0;
  for (const line of readFileSync(LEDGER_PATH, 'utf8').split('\n')) {
    if (!line.trim()) continue;
    const e = JSON.parse(line);
    if (e.usage?.type !== 'generations') {
      throw new Error(`ABORT: non-generation usage recorded for ${e.cacheKey}: ${JSON.stringify(e.usage)}`);
    }
    total += Number(e.usage.generations ?? 0);
  }
  return total;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function isRetryable(err) {
  if (!err) return false;
  if (err.status === 402) return false;
  if (/credit|balance|billing|insufficient/i.test(err.message || '')) return false;
  return err.status === 429 || (err.status >= 500 && err.status < 600);
}

async function runGenerate(filterKeys) {
  mkdirSync(RAW_DIR, { recursive: true });
  const selected = filterKeys.length ? JOBS.filter((j) => filterKeys.includes(j.cacheKey)) : JOBS;
  if (filterKeys.length && !selected.length) throw new Error(`No matching cacheKey(s): ${filterKeys.join(', ')}`);

  for (const job of selected) {
    const metaPath = join(RAW_DIR, job.cacheKey, 'meta.json');
    if (existsSync(metaPath)) {
      console.log(`cached ${job.cacheKey}`);
      buildContactSheet(job.cacheKey, job.kind);
      continue;
    }

    let meta = null;
    for (let attempt = 0; attempt <= 3; attempt++) {
      if (existsSync(metaPath)) {
        meta = JSON.parse(readFileSync(metaPath, 'utf8'));
        break;
      }
      const spent = laneSpent();
      if (spent + job.cost > LANE_BUDGET) {
        throw new Error(`ABORT: lane budget exceeded (${spent} + ${job.cost} > ${LANE_BUDGET}) before ${job.cacheKey}`);
      }
      const bal = await getBalance();
      const left = bal.subscription?.generations ?? 0;
      const usd = bal.credits?.usd ?? null;
      if (left < job.cost + MIN_LEFT) {
        throw new Error(`ABORT: subscription balance ${left} < ${job.cost} + ${MIN_LEFT} (USD=${usd}) before ${job.cacheKey}`);
      }
      console.log(`[${job.cacheKey}] spent=${spent}/${LANE_BUDGET} sub=${left.toFixed(1)} usd=${usd} cost=${job.cost} (attempt ${attempt + 1})`);
      try {
        meta = await generateCached({
          cacheKey: job.cacheKey,
          endpoint: job.endpoint,
          body: job.body(),
          mode: job.mode,
          rawDir: RAW_DIR,
        });
        for (const u of meta.usage ?? []) {
          if (u.type !== 'generations') {
            throw new Error(`ABORT: unexpected usage.type=${u.type} on ${job.cacheKey}: ${JSON.stringify(u)}`);
          }
        }
        console.log(`  OK ${job.cacheKey}: ${meta.files.length} files, usage=${JSON.stringify(meta.usage)}, laneSpent=${laneSpent()}/${LANE_BUDGET}`);
        break;
      } catch (err) {
        if (attempt < 3 && isRetryable(err)) {
          const delay = (attempt + 1) * 5000;
          console.warn(`  RETRY ${job.cacheKey} in ${delay}ms after ${err.message}`);
          await sleep(delay);
          continue;
        }
        throw err;
      }
    }
    if (meta) buildContactSheet(job.cacheKey, job.kind);
  }

  const finalBal = await getBalance();
  console.log(`DONE generate: laneSpent=${laneSpent()}/${LANE_BUDGET}, sub=${finalBal.subscription?.generations}, usd=${finalBal.credits?.usd}`);
}

// ─────────────────────────────────────────────────────────────────────────────
// Extract preserved existing sprites from committed landmarks.png into sources/
// ─────────────────────────────────────────────────────────────────────────────
function runExtract() {
  for (const pack of PACKS) {
    const manifest = JSON.parse(readFileSync(join(pack.dir, 'manifest.json'), 'utf8'));
    const sheet = readPng(join(pack.dir, manifest.image));
    const srcDir = join(pack.dir, 'sources');
    mkdirSync(srcDir, { recursive: true });
    for (const sp of pack.sprites) {
      if (!sp.preserved) continue;
      const outPath = join(srcDir, `${sp.type}.png`);
      if (existsSync(outPath)) {
        console.log(`exists ${pack.name}/sources/${sp.type}.png (skipping)`);
        continue;
      }
      const entry = manifest.sprites.find((e) => e.id === `${pack.prefix}${sp.type}`);
      if (!entry) throw new Error(`Missing ${pack.prefix}${sp.type} in ${pack.name}/manifest.json`);
      writePng(outPath, cropSub(sheet, entry.x, entry.y, entry.w, entry.h));
      console.log(`extracted ${pack.name}/sources/${sp.type}.png (${entry.w}x${entry.h})`);
    }
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Ingest curated raw candidates into committed sources/ PNGs (and rock patches)
// ─────────────────────────────────────────────────────────────────────────────
function runIngest(filter) {
  const want = (name) => !filter.length || filter.includes(name);

  for (const pack of PACKS) {
    const srcDir = join(pack.dir, 'sources');
    mkdirSync(srcDir, { recursive: true });
    for (const sp of pack.sprites) {
      if (sp.preserved || !want(sp.sel) && !want(sp.type)) continue;
      const sel = SELECTIONS[sp.sel];
      if (!sel) {
        console.log(`skip ${sp.sel}: no selection yet`);
        continue;
      }
      const rawPath = join(RAW_DIR, sel.key, `raw_${sel.raw}.png`);
      if (!existsSync(rawPath)) throw new Error(`Missing raw file ${rawPath}`);
      let img = readPng(rawPath);
      if (sel.stripBg) img = stripBorderDarkBg(img);
      if (sel.stripWhiskers) img = stripDarkWhiskers(img);
      img = dropTinyComponents(img, sel.minComp ?? 8);
      img = trimAlpha(img);
      const maxW = sel.maxW ?? sp.maxDims[0];
      const maxH = sel.maxH ?? sp.maxDims[1];
      img = fitMaxDims(img, maxW, maxH);
      img = scrubForbiddenColors(img, sp.fallbackHex);
      const palEntries = buildPaletteEntries(PALS[sp.pal]);
      const useOutline = sel.outline ?? !sp.isSeaIsland;
      const res = cleanImage(img, {
        targetW: img.width,
        targetH: img.height,
        autoUnscale: false,
        paletteEntries: palEntries,
        maxColors: 15,
        orphanPasses: sel.orphanPasses ?? 1,
        removeStraySpecks: true,
        selectiveOutline: useOutline,
        outlineHex: K,
        shadowThreshold: sel.shadowDot ?? 0.08,
      });
      let body = res.image;
      if (sel.surfCollar === 's2') body = addWhiteSurfCollar(body, S2_FOAM[0], S2_FOAM[1]);
      if (sel.surfCollar === 'c8') body = addWhiteSurfCollar(body, C8_FOAM[0], C8_FOAM[1]);
      // Ensure strictly 0 or 255 alpha in cleaned unshadowed source
      for (let i = 0; i < body.data.length; i += 4) {
        if (body.data[i + 3] < 128) body.data[i] = body.data[i + 1] = body.data[i + 2] = body.data[i + 3] = 0;
        else body.data[i + 3] = 255;
      }
      body = trimAlpha(body);
      // Enforce <= 16 unique opaque colors after optional collar/outline
      const uniqCols = new Set();
      for (let i = 0; i < body.data.length; i += 4) {
        if (body.data[i + 3] === 255) uniqCols.add((body.data[i] << 16) | (body.data[i + 1] << 8) | body.data[i + 2]);
      }
      if (uniqCols.size > 16) {
        body = quantiseToPalette(body, palEntries, { maxColors: 16 });
      }
      const outPath = join(srcDir, `${sp.type}.png`);
      writePng(outPath, body);
      const de = measureDarkEdgeFraction(body);
      const orph = countOrphanPixels(body);
      console.log(`ingested ${pack.name}/sources/${sp.type}.png <- ${sel.key}/raw_${sel.raw}.png body=${body.width}x${body.height} final=${body.width + sp.shadow}x${body.height + sp.shadow} cols=${uniqCols.size} de=${de} orph=${orph}`);
    }
  }

  // Classic S6 seamless 64x64 rock patches
  for (let i = 0; i < 3; i++) {
    const key = `s6_rock_${i}`;
    if (!want(key)) continue;
    const sel = SELECTIONS[key];
    if (!sel) {
      console.log(`skip ${key}: no selection yet`);
      continue;
    }
    const rawPath = join(RAW_DIR, sel.key, `raw_${sel.raw}.png`);
    if (!existsSync(rawPath)) throw new Error(`Missing raw file ${rawPath}`);
    let img = readPng(rawPath);
    if (sel.borderTrim && img.width > 64 + sel.borderTrim * 2) {
      img = cropSub(img, sel.borderTrim, sel.borderTrim, img.width - sel.borderTrim * 2, img.height - sel.borderTrim * 2);
    }
    const before = measureSeamError(img);
    if (img.width >= 66 && img.height >= 66) {
      // Closed-loop min-cut DP toroidal quilting -> exact 64x64 with invisible organic seam!
      img = quiltSeamlessTile(img, 64, 64);
    } else if (img.width !== 64 || img.height !== 64) {
      img = cleanImage(img, { targetW: 64, targetH: 64, autoUnscale: false, paletteEntries: buildPaletteEntries(PALS.c6_rock_gen), orphanPasses: 0 }).image;
      img = repairTileSeams(img, sel.seamBlendPx ?? 3);
    } else {
      img = repairTileSeams(img, sel.seamBlendPx ?? 3);
    }
    const lockPal = buildPaletteEntries(PALS.c6_rock_lock);
    img = quantiseToPalette(img, lockPal, { normalizeL: sel.normalizeL ?? true, lWeight: 1.25 });
    img = softenCheckerboardToroidal(img);
    img = removeOrphanPixels(img, { wrap: true, passes: 4 });
    // Ensure 100% opaque
    for (let p = 3; p < img.data.length; p += 4) img.data[p] = 255;
    const after = measureSeamError(img);
    const dith = maxCheckerboard16(img);
    const orph = countOrphanPixels(img, { wrap: true });
    const outPath = join(REPO_ROOT, `assets/tiles/sources/pl_classic_s6_rock_${i}.png`);
    writePng(outPath, img);
    console.log(`ingested pl_classic_s6_rock_${i}.png <- ${sel.key}/raw_${sel.raw}.png seam=${before.maxRatio}->${after.maxRatio} dE=(${after.horizontalDeltaE},${after.verticalDeltaE}) dither=${(dith * 100).toFixed(1)}% orph=${orph}`);
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Validate a finished shadowed sprite
// ─────────────────────────────────────────────────────────────────────────────
function validateSprite(pack, sp, img) {
  const fullId = `${pack.prefix}${sp.type}`;
  if (/hangar|bunker|depot|battery/.test(fullId)) {
    throw new Error(`Forbidden landmark ID: ${fullId}`);
  }
  const cols = new Set();
  let shadowPx = 0;
  for (let i = 0; i < img.data.length; i += 4) {
    const a = img.data[i + 3];
    if (a === 0) continue;
    const r = img.data[i], g = img.data[i + 1], b = img.data[i + 2];
    const hex = rgbToHex(r, g, b);
    if (a < 255) {
      if (hex !== LANDMARK_SHADOW_HEX || a !== LANDMARK_SHADOW_ALPHA) {
        throw new Error(`${fullId}: unexpected translucent pixel ${hex}@${a}`);
      }
      shadowPx++;
      continue;
    }
    if (pack.strictPalette && !pack.strictPalette.has(hex)) {
      throw new Error(`${fullId}: off-palette colour ${hex}`);
    }
    if (isForbiddenMagenta(r, g, b)) {
      throw new Error(`${fullId}: forbidden magenta ${hex}`);
    }
    const { h, s, v } = rgbToHsv(r, g, b);
    if (h >= 40 && h <= 62 && s > 0.6 && v > 0.7) {
      throw new Error(`${fullId}: hazard yellow ${hex}`);
    }
    cols.add(hex);
  }
  if (cols.size > 16) throw new Error(`${fullId}: ${cols.size} opaque colours > 16`);
  if (shadowPx <= 20) throw new Error(`${fullId}: too few shadow pixels (${shadowPx})`);
  return { colors: cols.size, shadowPx };
}

// ─────────────────────────────────────────────────────────────────────────────
// Build (or --check) deterministically from committed sources/ ONLY
// ─────────────────────────────────────────────────────────────────────────────
function runBuild({ check = false, previewDir = null } = {}) {
  let bad = 0;
  const GAP = 2;

  for (const pack of PACKS) {
    const srcDir = join(pack.dir, 'sources');
    const built = pack.sprites.map((sp) => {
      const p = join(srcDir, `${sp.type}.png`);
      if (!existsSync(p)) throw new Error(`Missing committed source: ${p}`);
      const src = readPng(p);
      const img = sp.preserved ? src : recastSilhouetteShadow(src, sp.shadow);
      const { colors, shadowPx } = validateSprite(pack, sp, img);
      return { sp, img, colors, shadowPx };
    });

    let cx = GAP, cy = GAP, rowH = 0;
    const placed = built.map((b) => {
      if (cx + b.img.width + GAP > pack.maxW) { cx = GAP; cy += rowH + GAP; rowH = 0; }
      const item = { ...b, x: cx, y: cy, w: b.img.width, h: b.img.height };
      cx += b.img.width + GAP;
      rowH = Math.max(rowH, b.img.height);
      return item;
    });
    const sheetW = Math.max(...placed.map((p) => p.x + p.w)) + GAP;
    const sheetH = cy + rowH + GAP;
    const sheet = blank(sheetW, sheetH);
    for (const p of placed) {
      for (let y = 0; y < p.h; y++) {
        sheet.data.set(p.img.data.subarray(y * p.w * 4, (y + 1) * p.w * 4), ((p.y + y) * sheetW + p.x) * 4);
      }
    }

    const pngBuf = encodePng(sheet);
    const pngSha = createHash('sha256').update(pngBuf).digest('hex');
    const manifest = {
      version: 1,
      generator: pack.generator,
      image: 'landmarks.png',
      imageSha256: pngSha,
      note: pack.note,
      sprites: placed.map((p) => ({
        id: `${pack.prefix}${p.sp.type}`,
        x: p.x,
        y: p.y,
        w: p.w,
        h: p.h,
        anchorX: 0,
        anchorY: 0,
        layer: 'L0_Terrain',
        pixelScale: 1,
        silhouette: false,
        tags: ['landmark', 'decorative', pack.tag, p.sp.type],
        colors: p.colors,
      })),
    };
    const manBuf = Buffer.from(`${JSON.stringify(manifest, null, pack.indent)}\n`);
    const manSha = createHash('sha256').update(manBuf).digest('hex');

    const pngPath = join(pack.dir, 'landmarks.png');
    const manPath = join(pack.dir, 'manifest.json');
    if (check) {
      const samePng = existsSync(pngPath) && Buffer.compare(readFileSync(pngPath), pngBuf) === 0;
      const sameMan = existsSync(manPath) && Buffer.compare(readFileSync(manPath), manBuf) === 0;
      console.log(`${samePng ? 'identical' : 'DIFFERS  '} assets/sprites/${pack.name}/landmarks.png`);
      console.log(`${sameMan ? 'identical' : 'DIFFERS  '} assets/sprites/${pack.name}/manifest.json`);
      if (!samePng || !sameMan) bad++;
    } else {
      mkdirSync(pack.dir, { recursive: true });
      writeFileSync(pngPath, pngBuf);
      writeFileSync(manPath, manBuf);
      console.log(`${pack.name}: ${placed.length} sprites, ${sheetW}x${sheetH}`);
      console.log(`  landmarks.png ${pngSha}`);
      console.log(`  manifest.json ${manSha}`);
      for (const p of placed) {
        console.log(`    ${pack.prefix}${p.sp.type}: ${p.w}x${p.h}, ${p.colors} cols, ${p.shadowPx} sh px${p.sp.preserved ? ' (preserved)' : ''}`);
      }
    }

    if (previewDir) {
      mkdirSync(previewDir, { recursive: true });
      writePng(join(previewDir, `${pack.name}-3x.png`), scaleNearest(sheet, 3));
    }
  }

  // Validate committed classic_s6 rock patches
  const allowedRock = new Set(PALS.c6_rock_lock);
  for (let i = 0; i < 3; i++) {
    const p = join(REPO_ROOT, `assets/tiles/sources/pl_classic_s6_rock_${i}.png`);
    if (!existsSync(p)) {
      if (check) { console.log(`MISSING   assets/tiles/sources/pl_classic_s6_rock_${i}.png`); bad++; continue; }
      throw new Error(`Missing committed rock patch: ${p}`);
    }
    const img = readPng(p);
    if (img.width !== 64 || img.height !== 64) throw new Error(`${p}: expected 64x64, got ${img.width}x${img.height}`);
    for (let o = 0; o < img.data.length; o += 4) {
      if (img.data[o + 3] !== 255) throw new Error(`${p}: non-opaque pixel`);
      const hex = rgbToHex(img.data[o], img.data[o + 1], img.data[o + 2]);
      if (!allowedRock.has(hex)) throw new Error(`${p}: off-palette colour ${hex}`);
    }
    const seam = measureSeamError(img);
    const dith = maxCheckerboard16(img);
    if (dith > 0.1) throw new Error(`${p}: checkerboard ${(dith * 100).toFixed(1)}% > 10%`);
    const sha = createHash('sha256').update(readFileSync(p)).digest('hex');
    console.log(`pl_classic_s6_rock_${i}.png ${sha} seam=${seam.maxRatio} dither=${(dith * 100).toFixed(1)}%`);
    if (previewDir) {
      mkdirSync(previewDir, { recursive: true });
      writePng(join(previewDir, `pl_classic_s6_rock_${i}-2x2-2x.png`), scaleNearest(tile2x2(img), 2));
    }
  }

  if (check && bad) process.exit(1);
}

// ─────────────────────────────────────────────────────────────────────────────
// CLI
// ─────────────────────────────────────────────────────────────────────────────
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const pvIdx = args.indexOf('--preview');
  const previewDir = pvIdx >= 0 ? resolve(args[pvIdx + 1]) : null;
  const posArgs = args.filter((a, i) => !a.startsWith('--') && (pvIdx < 0 || i !== pvIdx + 1));

  if (args.includes('--extract')) {
    runExtract();
  } else if (args.includes('--generate')) {
    await runGenerate(posArgs);
  } else if (args.includes('--sheets')) {
    const list = posArgs.length ? JOBS.filter((j) => posArgs.includes(j.cacheKey)) : JOBS;
    for (const j of list) buildContactSheet(j.cacheKey, j.kind);
  } else if (args.includes('--ingest')) {
    runIngest(posArgs);
  } else if (args.includes('--check')) {
    runBuild({ check: true, previewDir });
  } else {
    runBuild({ check: false, previewDir });
  }
}
