#!/usr/bin/env node
// Core Sector 2 (task p4, 'Azure Armada') PixelLab generator for static decorative open-ocean
// set-piece landmarks (sunlit sand atolls, lighthouse, sea-fort mole, floating drydock, sunken cruiser, buoy line).
//   node tools/artgen/stages/core_s2_pixellab.mjs [cacheKey ...]
// Cached under gitignored raw dir agents/graphics-review/phase1/p1c/raw/p4 (never regenerated once cached).
// Shares the task p4 hard cap of 300 subscription generations with classic_s8_pixellab.mjs.
// Prompts describe original physical subject matter only (no game names, no third-party images).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { REPO_ROOT } from '../pixellab.mjs';
import { P4_RAW, runJobs } from './classic_s8_pixellab.mjs';
import { isMain } from '../../gfx/cli.mjs';

export { P4_RAW };

const P = JSON.parse(readFileSync(join(REPO_ROOT, 'assets/palettes/core_s2.json'), 'utf8'));
const K = P.shared.black;
const uniq = (a) => [...new Set(a)];

const SAND = P.atoll.slice(0, 5);    // S0..S4 golden-coral sand
const SCRUB = P.atoll.slice(5, 10);  // V0..V4 dark emerald scrub
const ROCK = P.atoll.slice(10, 14);  // R0..R3 volcanic basalt
const FORT = P.fort.slice(0, 6);     // C0..C5 battleship slate/concrete
const OXIDE = P.fort.slice(6, 10);   // M0..M3 oxide iron / timber
const FOAM = P.sea.slice(10, 12);    // F0..F1 white surf
// Crisp maritime lighthouse red & ivory (bullet-safe, zero hazard yellow)
const RED = ['#5a1c1c', '#9c2c24', '#cc4834'];
const IVORY = ['#d6dde4', '#f0f4f8'];

const TOP = 'pure orthographic top-down 90-degree overhead view, 16-bit arcade pixel art,';
const TAIL = 'single key light from the top-left, bold flat colour masses with bright lit top-left bevels and dark lower-right sides, clean crisp pixel clusters, no dither, no text, transparent background';

const landmark = (key, subject, w, h, colors, seed) => ({
  cacheKey: `p4_cs2_lm_${key}`,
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
});

export const JOBS = [
  landmark(
    'lighthouse',
    'a coastal naval lighthouse on a small sunlit golden-sand rocky islet: tall cylindrical red-and-white striped lighthouse tower with a circular gallery and dark dome, small white keeper cottage with oxide-red roof, and a short grey stone landing jetty, bright white surf foam around the rocks',
    64, 64, [K, ...SAND.slice(1), ...ROCK.slice(1), FORT[1], FORT[3], ...RED, ...IVORY], 2401,
  ),
  landmark(
    'sunken_cruiser',
    'a large sunken steel naval cruiser warship listing half-submerged in open ocean, weathered battleship-grey armoured hull and rusted red-oxide waterline, broken twin funnels, tilted armoured bridge superstructure and flooded dark aft deck, no guns or turrets, crisp white surf breaking against the bow',
    76, 56, [K, ...FORT, ...OXIDE, RED[1], RED[2], FOAM[0], FOAM[1]], 2402,
  ),
  landmark(
    'sea_fort_mole',
    'a heavy armoured concrete and battleship-slate offshore naval breakwater mole bastion, stepped thick concrete seawalls with bright sunlit top-left coping, recessed slate deck with an unloading lattice jib crane, stacked canvas supply crates and mooring bollards, no guns or cannons',
    72, 60, [K, ...FORT, ...OXIDE, SAND[3], SAND[4], FOAM[0], FOAM[1]], 2403,
  ),
  landmark(
    'floating_drydock',
    'a twin-walled battleship-grey steel floating naval drydock pontoon seen straight from above, two parallel raised armoured wing walls with steel crane rails framing a recessed flooded dark blue-grey central dock bay with cross keel blocks and a small moored supply barge, no guns',
    68, 72, [K, ...FORT, ...OXIDE, P.sea[3], P.sea[4], P.sea[7], FOAM[1]], 2404,
  ),
  landmark(
    'buoy_line',
    'a diagonal maritime naval channel buoy line and floating harbour boom: four bold white-and-red-oxide cylindrical steel navigation buoys arranged in a diagonal row linked by weathered timber-and-steel floating boom pontoons',
    64, 56, [K, ...FORT.slice(0, 5), ...OXIDE, RED[1], RED[2], IVORY[1]], 2405,
  ),
  landmark(
    'atoll_wharf',
    'a small sunlit golden-coral sand atoll cay islet with a tight cluster of dark emerald tropical palm crowns, two grey volcanic basalt boulders, and a short weathered brown timber boat wharf extending off the sandy beach',
    64, 64, [K, ...SAND, ...SCRUB, ROCK[1], ROCK[2], OXIDE[0], OXIDE[1], OXIDE[2]], 2406,
  ),
];

if (isMain(import.meta.url, { positionals: true })) {
  await runJobs(JOBS, process.argv.slice(2));
}
