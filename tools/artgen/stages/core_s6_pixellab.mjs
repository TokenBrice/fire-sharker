// Core Sector 6 ("Sky Citadel Otakebi", task g6) PixelLab runs:
//   - Wang corner sets: sky<->cloud (2 candidates), lower-cloud<->upper-cloud (2 candidates)
//   - Seamless 64x64 patches: cumulus cloud tops (2 candidates), deep distant land/sea sky patchwork
//   - Static top-down landmarks: moored airship, floating gun-platform ruin, signal beacon,
//     wind turbine, cathedral command spire, cargo crane
//
// Usage: node tools/artgen/stages/core_s6_pixellab.mjs [cacheKey ...]
// Cached under gitignored agents/graphics-review/phase1/p1c/raw/core_s6 (never regenerated once cached).
// Hard budget: G6_BUDGET = 350 generations (counted from this directory's own usage-ledger.jsonl).
// Stops immediately if subscription balance is low or any non-generation billing is returned.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DEFAULT_RAW_DIR, REPO_ROOT, generateCached, getBalance, pngFileToApiImage } from '../pixellab.mjs';
import { isMain } from '../../gfx/cli.mjs';

export const G6_RAW = join(DEFAULT_RAW_DIR, 'core_s6');
const G6_BUDGET = 350;
const MIN_SUBSCRIPTION_LEFT = 20;

const P = JSON.parse(readFileSync(join(REPO_ROOT, 'assets/palettes/core_s6.json'), 'utf8'));
const K = P.shared.black;
const uniq = (a) => [...new Set(a)];

const SKY_VOID = P.sky.slice(0, 5);      // S0..S4 royal cerulean-indigo void
const SKY_LAND = P.sky.slice(5, 8);      // S5..S7 distant dark land/sea patchwork
const CLOUD = P.sky.slice(8, 14);        // C0..C5 deep cloud shadow -> warm cream sunlit crown
const STEEL = P.steel;                   // M0..M5 gunmetal armoured steel
const BRASS = P.citadel.slice(0, 5);     // B0..B4 sunlit brass/bronze
const CRIMSON = P.citadel.slice(5, 9);   // R0..R3 regal crimson
const AMBER = P.citadel.slice(9, 11);    // A0..A1 warm amber beacon/thruster

const TD = 'top-down 16-bit arcade pixel art';
const tileset = (key, lower, upper, transition, colors, seed, extra = {}) => ({
  cacheKey: `g6_ts_${key}`,
  endpoint: '/create-tileset',
  mode: 'tileset',
  cost: 15,
  body: () => ({
    lower_description: `${TD} ${lower}`,
    upper_description: `${TD} ${upper}`,
    transition_description: transition,
    tile_size: { width: 16, height: 16 },
    mode: 'pro',
    view: 'high top-down',
    transition_size: extra.transitionSize ?? 0.25,
    roundness: extra.roundness ?? 1.35,
    boundary_amplitude: extra.boundaryAmplitude ?? 0.24,
    boundary_seed: seed % 97,
    target_palette: { colors: uniq(colors) },
    seed,
    ...(extra.lowerRef && { lower_reference_image: pngFileToApiImage(join(G6_RAW, extra.lowerRef)) }),
    ...(extra.upperRef && { upper_reference_image: pngFileToApiImage(join(G6_RAW, extra.upperRef)) }),
  }),
  needs: [...(extra.lowerRef ? [extra.lowerRef] : []), ...(extra.upperRef ? [extra.upperRef] : [])],
});

const image = (key, description, w, h, colors, seed, { bg = true, cost = 10 } = {}) => ({
  cacheKey: `g6_${key}`,
  endpoint: '/generate-image-v2',
  mode: 'async-image',
  cost,
  body: () => ({
    description,
    image_size: { width: w, height: h },
    no_background: bg,
    target_palette: { colors: uniq(colors), max_colors: 16 },
    seed,
  }),
  needs: [],
});

const LM = (subject) =>
  `pure orthographic top-down 90-degree overhead view, 16-bit arcade pixel art, ${subject}, single key light from the top-left, bold flat colour masses with bright lit top-left bevels and dark lower-right sides, clean crisp pixel clusters, no dither, no text, transparent background`;

export const JOBS = [
  // ── Wang tilesets: deep royal-cerulean sky <-> hard-edged sunlit cumulus clouds ──────────────────────────────
  tileset(
    'sky_cloud_a',
    'deep royal cerulean and dark indigo sky void far below, very calm smooth dark blue with minimal subtle variation, no noise',
    'solid dense sunlit cumulus cloud bank seen from directly above, hard-edged stepped pixel art clusters with warm cream sunlit top-left crowns and cool blue-grey shadowed lower-right sides, no soft gradients, no noise, no purple or lavender',
    'crisp scalloped puffy cumulus cloud edge overhanging the deep royal blue sky void, bright warm cream billows on top-left and cool slate-blue shadowed cloud undersides casting a hard shadow edge toward lower-right',
    [...SKY_VOID.slice(1), ...CLOUD],
    6601,
    { roundness: 1.35, boundaryAmplitude: 0.24 },
  ),
  tileset(
    'sky_cloud_b',
    'deep royal cerulean and dark indigo sky void far below, very calm dark blue mass, flat crisp pixel art',
    'big billowing sunlit cumulus clouds seen from above, hard-edged 16-bit pixel art lobes in 4 clean flat tones: warm cream top-left highlight, calm muted cream body, cool blue-grey lower-right shadow, zero noise or gradients',
    'bold scalloped cumulus cloud billows meeting deep cerulean blue sky with a crisp dark blue-slate underside rim on the lower-right edge',
    [...SKY_VOID.slice(1), ...CLOUD],
    6602,
    { roundness: 1.5, boundaryAmplitude: 0.28, transitionSize: 0.25 },
  ),

  // ── Wang tilesets: lower cool blue-grey cloud deck <-> upper sunlit warm-cream cumulus bank ─────────────────
  tileset(
    'cloud_hi_a',
    'lower layer of cool blue-grey shadowed cumulus clouds seen from above, calm stepped flat tones in slate blue and muted blue-grey, no noise',
    'tall upper sunlit cumulus cloud bank seen from above, bright warm cream top-left crown lobes with crisp stepped shadows, hard-edged 16-bit pixel art, no lavender, no soft blur',
    'tall puffy warm-cream upper cumulus lobes rising above lower blue-grey clouds and casting a crisp dark slate-blue shadow band onto the lower cloud to the lower-right',
    [...CLOUD],
    6603,
    { roundness: 1.4, boundaryAmplitude: 0.25 },
  ),
  tileset(
    'cloud_hi_b',
    'calm lower deck of cool blue-slate clouds seen from above, flat hard-edged 16-bit cloud clusters',
    'bright warm-cream upper cumulus cloud tops seen from above, chunky rounded overlapping billows lit from top-left, crisp 16-bit pixel clusters',
    'scalloped warm-cream cloud shelf casting a hard stepped cool-blue shadow down-right onto the lower cloud deck',
    [...CLOUD],
    6604,
    { roundness: 1.5, boundaryAmplitude: 0.28 },
  ),

  // ── Seamless 64x64 organic base patches ──────────────────────────────────────────────────────────────────────
  image(
    'patch_cloud_a',
    `continuous seamless ${TD} dense sunlit cumulus cloud tops seen from directly above, filled edge-to-edge with big overlapping rounded billowing cloud lobes, each lobe lit warm cream on its upper-left, calm muted cream body, and cool slate-blue shadowed on its lower-right, crisp hard-edged flat pixel clusters in 5 tones, no soft gradients, no noise, no purple, no borders`,
    64,
    64,
    [...CLOUD],
    6611,
    { bg: false },
  ),
  image(
    'patch_cloud_b',
    `continuous seamless ${TD} broad layered cumulus cloud bank seen from directly above, big sculptural puffy cloud domes with sunlit warm ivory-cream upper-left rims, flat calm mid-tone bodies and stepped cool blue-grey shadowed crevices toward lower-right, crisp 16-bit arcade pixel art, zero dither, zero noise, no borders`,
    64,
    64,
    [...CLOUD],
    6612,
    { bg: false },
  ),
  image(
    'patch_sky_land_a',
    `continuous seamless ${TD} distant earth surface seen from very high altitude through dark royal-cerulean atmosphere: very dark, very calm, low-contrast abstract patchwork of deep indigo ocean channels and muted dark teal-slate coastal landmass far below, flat blocky 16-bit shapes, zero bright highlights, no clouds, no borders`,
    64,
    64,
    [...SKY_VOID, ...SKY_LAND],
    6613,
    { bg: false },
  ),

  image(
    'patch_sky_land_b',
    `continuous seamless ${TD} high-altitude aerial ocean and dark islands seen far below in deep midnight blue atmospheric haze: calm dark indigo sea with faint low-contrast muted slate-teal peninsula shapes and coastal bays, very dark and quiet, flat crisp pixel blocks, no clouds, no text, no borders`,
    64,
    64,
    [...SKY_VOID, ...SKY_LAND],
    6614,
    { bg: false },
  ),
  tileset(
    'sky_cloud_lo',
    'deep royal cerulean and dark indigo sky void far below, very calm smooth dark blue',
    'lower layer of cool blue-grey shadowed cumulus clouds seen from above, calm stepped flat tones in slate blue and muted blue-grey, hard-edged 16-bit pixel art',
    'crisp scalloped cool slate-blue lower cloud shelf overhanging deep royal-indigo sky void, stepped dark shadow rim on lower-right edge',
    [...SKY_VOID.slice(1), ...CLOUD.slice(0, 4)],
    6605,
    {
      roundness: 1.4,
      boundaryAmplitude: 0.25,
      lowerRef: 'g6_ts_sky_cloud_a/tile_06.png',
      upperRef: 'g6_ts_cloud_hi_a/tile_06.png',
    },
  ),

  // ── Static top-down landmarks (with ~8 px canvas padding, transparent bg, shadow baked deterministically later) ─
  image(
    'lm_airship',
    LM('a moored steampunk brass-and-cream cargo dirigible airship seen from directly above, elongated cigar-shaped warm cream ribbed canvas envelope with dark brass structural ribs, small crimson tail fin markings and bronze mooring rings, non-combat cargo zeppelin'),
    52,
    68,
    [K, ...BRASS, ...CRIMSON.slice(0, 3), CLOUD[3], CLOUD[4], CLOUD[5], STEEL[1], STEEL[2]],
    6621,
  ),
  image(
    'lm_floating_ruin',
    LM('a shattered floating steel-and-brass sky-fortress gun platform ruin seen from directly above, broken octagonal gunmetal armoured deck suspended in midair with jagged exposed brass girders, collapsed parapet wall and a dark burnt-out empty circular pit in the centre, clearly wrecked and inert'),
    56,
    52,
    [K, ...STEEL, ...BRASS.slice(0, 4), CRIMSON[0], CRIMSON[1]],
    6622,
  ),
  image(
    'lm_signal_beacon',
    LM('a tall sky-citadel aerial signal beacon tower seen from directly above, octagonal bolted gunmetal steel base with four diagonal brass buttress legs rising to a gilded lantern ring and glowing warm amber glass beacon dome at the centre'),
    44,
    48,
    [K, ...STEEL, ...BRASS, ...AMBER],
    6623,
  ),
  image(
    'lm_wind_turbine',
    LM('a high-altitude sky-citadel brass-and-steel wind turbine spire seen from directly above, four broad ribbed cream-and-brass rotor blades radiating symmetrically from a central gilded copper hub mounted on a dark gunmetal octagonal housing'),
    48,
    48,
    [K, ...STEEL.slice(0, 4), ...BRASS, CLOUD[4], CLOUD[5]],
    6624,
  ),
  image(
    'lm_command_spire',
    LM('a grand cathedral-like gothic brass-and-gunmetal flying citadel command spire seen from directly above, cruciform stepped steel buttress wings, dark armoured slate roof accented with crimson heraldic strips and a tall gilded brass central spire tower crown'),
    64,
    68,
    [K, ...STEEL, ...BRASS, ...CRIMSON],
    6625,
  ),
  image(
    'lm_cargo_crane',
    LM('a heavy dockside sky-citadel brass-and-gunmetal cargo gantry crane seen from directly above, bolted square gunmetal machinery house with brass trim, crimson counterweight block and a long angled steel lattice crane boom arm extending out'),
    52,
    56,
    [K, ...STEEL, ...BRASS, ...CRIMSON.slice(0, 3)],
    6626,
  ),
];

function spent() {
  const p = join(G6_RAW, 'usage-ledger.jsonl');
  if (!existsSync(p)) return 0;
  let n = 0;
  for (const line of readFileSync(p, 'utf8').split('\n')) {
    if (!line.trim()) continue;
    const e = JSON.parse(line);
    if (e.usage?.type !== 'generations') throw new Error(`non-generation usage recorded for ${e.cacheKey}: stopping`);
    n += e.usage.generations ?? 0;
  }
  return n;
}

if (isMain(import.meta.url, { positionals: true })) {
  const only = process.argv.slice(2);
  for (const job of JOBS) {
    if (only.length && !only.includes(job.cacheKey)) continue;
    if (existsSync(join(G6_RAW, job.cacheKey, 'meta.json'))) {
      console.log(`cached ${job.cacheKey}`);
      continue;
    }
    if (job.needs.some((f) => !existsSync(join(G6_RAW, f)))) {
      console.log(`skip ${job.cacheKey}: needs ${job.needs}`);
      continue;
    }
    const s = spent();
    if (s + job.cost > G6_BUDGET) throw new Error(`budget: ${s} spent, ${job.cacheKey} would exceed ${G6_BUDGET}`);
    const bal = await getBalance();
    const left = bal.subscription?.generations ?? 0;
    if (left < job.cost + MIN_SUBSCRIPTION_LEFT) {
      throw new Error(`subscription balance ${left} too low: stopping before USD credit is touched`);
    }
    console.log(`balance ${left}; generating ${job.cacheKey} (${job.cost})`);
    const meta = await generateCached({
      cacheKey: job.cacheKey,
      endpoint: job.endpoint,
      body: job.body(),
      mode: job.mode,
      rawDir: G6_RAW,
    });
    for (const u of meta.usage ?? []) {
      if (u.type !== 'generations') throw new Error(`unexpected billing type ${u.type}: stopping`);
    }
    console.log(`generated ${job.cacheKey}: ${meta.files.length} files; g6 spent ${spent()}`);
  }
  console.log(`g6 generations spent: ${spent()}`);
}
