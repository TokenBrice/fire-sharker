// Phase 1C Landmarks & Shootout Unit Sprites — Pass 1.
// Uses generate-image-v2 (Pro) with exact target_palette subsets from units.json and classic_s2.json.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { generateCached, getBalance, REPO_ROOT } from './pixellab.mjs';
import { isMain } from '../gfx/cli.mjs';

const units = JSON.parse(readFileSync(join(REPO_ROOT, 'assets/palettes/units.json'), 'utf8'));
const s2 = JSON.parse(readFileSync(join(REPO_ROOT, 'assets/palettes/classic_s2.json'), 'utf8'));

const uniq = (arr) => [...new Set(arr)];

const FIGHTER_PAL = uniq([
  units.shared.outline,
  ...units.livery_red,
  ...units.steel,
  ...units.glass,
  ...units.marking_yellow.slice(0, 2),
]);

const TANK_PAL = uniq([
  units.shared.outline,
  ...units.olive,
  ...units.dark_metal,
  ...units.steel.slice(1, 4),
  units.marking_yellow[1],
]);

const GUNBOAT_PAL = uniq([
  units.shared.outline,
  ...units.navy_hull,
  ...units.steel,
  ...units.dark_metal,
  ...units.glass.slice(1, 4),
  units.livery_red[2],
]);

const BUNKER_PAL = uniq([
  s2.shared.black,
  ...s2.ground.slice(6), // concrete/slate #3a3f48 .. #c8ccd2
  ...units.steel,
  ...units.dark_metal,
  ...units.olive.slice(0, 3),
]);

const HANGAR_PAL = uniq([
  s2.shared.black,
  ...s2.ground.slice(6),
  ...units.steel,
  ...units.dark_metal,
  ...units.olive.slice(1, 5),
  ...units.marking_yellow,
  units.glass[2],
]);

const PIER_PAL = uniq([
  s2.shared.black,
  '#7a5a34', '#9a7446', '#8a7a52', '#c9a56a', '#dfc083',
  ...units.steel.slice(0, 4),
  ...units.dark_metal,
]);

const RADAR_PAL = uniq([
  s2.shared.black,
  ...s2.ground.slice(6),
  ...units.steel,
  ...units.dark_metal,
  ...units.glass,
  ...units.marking_yellow.slice(0, 2),
]);

async function main() {
  const b0 = await getBalance();
  console.log(`Starting balance: ${b0.subscription.generations.toFixed(1)} gens (USD: $${b0.credits.usd})`);
  if (b0.subscription.generations < 220) {
    throw new Error('Safety stop: subscription generations below 220');
  }

  const jobs = [
    {
      cacheKey: 'lm_bunker_v1',
      body: {
        description: 'pure orthographic top-down 90-degree overhead 16-bit arcade pixel art concrete military bunker fortification, thick beveled grey concrete octagonal roof with dark central recessed gun emplacement and heavy steel hatch, sunlit top-left 45-degree lighting, crisp dark solid hard cast shadow projecting 7 pixels to the lower-right, bold flat colour masses, clean pixel clusters, no dither, transparent background',
        image_size: { width: 44, height: 44 },
        no_background: true,
        target_palette: { colors: BUNKER_PAL, max_colors: 16 },
        seed: 2101,
      },
    },
    {
      cacheKey: 'lm_hangar_v1',
      body: {
        description: 'pure orthographic top-down 90-degree overhead 16-bit arcade pixel art military airfield curved corrugated steel aircraft hangar with grey concrete apron, yellow warning stripes, and a small olive-green parked fighter plane sitting outside the open doorway, sunlit top-left 45-degree lighting, crisp dark solid hard cast shadow projecting to the lower-right, bold flat colour masses, clean pixel clusters, transparent background',
        image_size: { width: 64, height: 48 },
        no_background: true,
        target_palette: { colors: HANGAR_PAL, max_colors: 16 },
        seed: 2102,
      },
    },
    {
      cacheKey: 'lm_pier_v1',
      body: {
        description: 'pure orthographic top-down 90-degree overhead 16-bit arcade pixel art coastal wooden pier jetty dock section running vertically, weathered brown horizontal timber planks with dark seams, heavy corner pilings, iron mooring bollards and small cargo crates, sunlit top-left lighting, crisp dark hard cast shadow along the right and bottom edge, clean pixel clusters, transparent background',
        image_size: { width: 32, height: 64 },
        no_background: true,
        target_palette: { colors: PIER_PAL, max_colors: 16 },
        seed: 2103,
      },
    },
    {
      cacheKey: 'lm_radar_v1',
      body: {
        description: 'pure orthographic top-down 90-degree overhead 16-bit arcade pixel art military coastal radar station on a square concrete pad, steel lattice base with curved metallic radar dish, cyan sensor console and yellow safety stripe, sunlit top-left 45-degree lighting, crisp dark hard cast shadow projecting 7 pixels to the lower-right, bold flat colour masses, clean pixel clusters, transparent background',
        image_size: { width: 44, height: 44 },
        no_background: true,
        target_palette: { colors: RADAR_PAL, max_colors: 16 },
        seed: 2104,
      },
    },
    {
      cacheKey: 'sprite_player_fighter_v2',
      body: {
        description: 'pure orthographic top-down 90-degree overhead 16-bit arcade pixel art crimson red WWII prop fighter aircraft flying straight north, chunky heroic silhouette, broad swept-edge wings with bright orange-red sunlit highlight on top-left wing and deep crimson shadow on lower-right, metallic silver nose cowling and spinning propeller, bright cyan glass cockpit canopy, selective dark outline only on shadow side, clean crisp pixel clusters, no dither, transparent background',
        image_size: { width: 36, height: 36 },
        no_background: true,
        target_palette: { colors: FIGHTER_PAL, max_colors: 16 },
        seed: 2201,
      },
    },
    {
      cacheKey: 'sprite_tank_light_hull_v1',
      body: {
        description: 'pure orthographic top-down 90-degree overhead 16-bit arcade pixel art olive-green armored light tank hull facing straight north, NO turret and NO gun barrel, visible dark circular turret ring opening in center, heavy dark charcoal caterpillar treads along left and right sides, rear steel engine louver grates, sunlit top-left olive highlight, dark shadow on lower-right, clean pixel clusters, transparent background',
        image_size: { width: 28, height: 32 },
        no_background: true,
        target_palette: { colors: TANK_PAL, max_colors: 16 },
        seed: 2202,
      },
    },
    {
      cacheKey: 'sprite_tank_light_turret_v1',
      body: {
        description: 'pure orthographic top-down 90-degree overhead 16-bit arcade pixel art detached olive-green armored tank turret facing straight north with single dark steel cannon barrel pointing straight up, rounded beveled turret housing with commander hatch, sunlit top-left olive highlight, dark lower-right shadow, clean crisp pixel clusters, centered on transparent background',
        image_size: { width: 20, height: 24 },
        no_background: true,
        target_palette: { colors: TANK_PAL, max_colors: 14 },
        seed: 2203,
      },
    },
    {
      cacheKey: 'sprite_gunboat_hull_v1',
      body: {
        description: 'pure orthographic top-down 90-degree overhead 16-bit arcade pixel art armored naval gunboat patrol ship hull facing straight north, sharp pointed navy-blue steel bow, narrow elongated military deck with midship bridge superstructure, cyan bridge viewport windows, rear deck mount, sunlit top-left deck edge, dark shadow on lower-right side, crisp 16-bit pixel clusters, no water, transparent background',
        image_size: { width: 24, height: 44 },
        no_background: true,
        target_palette: { colors: GUNBOAT_PAL, max_colors: 16 },
        seed: 2204,
      },
    },
  ];

  for (let i = 0; i < jobs.length; i++) {
    const j = jobs[i];
    console.log(`[${i + 1}/${jobs.length}] Generating ${j.cacheKey} (${j.body.image_size.width}x${j.body.image_size.height})...`);
    const res = await generateCached({
      cacheKey: j.cacheKey,
      endpoint: '/generate-image-v2',
      mode: 'async-image',
      body: j.body,
    });
    console.log(`  -> ${res.files?.length} candidates, usage: ${JSON.stringify(res.usage)}`);
  }

  const b1 = await getBalance();
  console.log(`Finished Sprites/Landmarks Pass 1. Balance: ${b1.subscription.generations.toFixed(1)} gens (spent ${(b0.subscription.generations - b1.subscription.generations).toFixed(1)} gens, USD: $${b1.credits.usd})`);
}

if (isMain(import.meta.url, {})) {
  main().catch((err) => {
    console.error(err.message);
    process.exit(1);
  });
}
