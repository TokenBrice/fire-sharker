// Classic Stage 5 (task g5) PixelLab runs: Mediterranean olive bastion organic patches, Wang corner sets, and 8 landmarks.
//   node tools/artgen/stages/classic_s5_pixellab.mjs [cacheKey ...]
// Cached under the gitignored raw dir agents/graphics-review/phase1/p1c/raw/g5 (never regenerated once cached).
// Hard budget: G5_BUDGET (300) generations counted from this directory's usage ledger; never touches USD credit.
// Prompts describe plain original physical terrain and structures only (no game names, no third-party images).
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DEFAULT_RAW_DIR, REPO_ROOT, generateCached, getBalance, pngFileToApiImage } from '../pixellab.mjs';
import { isMain } from '../../gfx/cli.mjs';

export const G5_RAW = join(DEFAULT_RAW_DIR, 'g5');
export const Q6_RAW = join(DEFAULT_RAW_DIR, 'q6');
const G5_BUDGET = 300;
const Q6_BUDGET = 300;
const MIN_SUBSCRIPTION_LEFT = 20;

const P = JSON.parse(readFileSync(join(REPO_ROOT, 'assets/palettes/classic_s5.json'), 'utf8'));
const K = P.shared.black;
const uniq = (a) => [...new Set(a)];

const SEA = P.sea;
const OLIVE = P.olive.slice(0, 5);      // dark gap -> silver-sage highlight
const DRYGRASS = P.olive.slice(5, 9);   // sun-bleached dry grass
const REDEARTH = P.earth.slice(0, 4);   // terracotta red earth
const LIMESTONE = P.earth.slice(4, 8);  // pale Mediterranean limestone
const SANDBAG = P.earth.slice(8, 12);   // sunlit sandbags / cream paint
const ROOF = P.base.slice(0, 4);        // dark bunker/barracks roofs
const PAVING = P.base.slice(4, 9);      // asphalt + warm concrete
const CAMO = P.base.slice(9, 11);       // camo netting
const { terracotta: TERRA, plaster: PLASTER, canvas: CANVAS, brick_red: BRED, steel: STEEL, timber: TIMBER } = P.structures;
const TRUCK = TIMBER; // legacy alias for g5 reference jobs

const TD = 'top-down 16-bit arcade pixel art';
const tileset = (key, lower, upper, transition, colors, seed, extra = {}) => ({
  cacheKey: `g5_ts_${key}`,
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
    roundness: extra.roundness ?? 1.15,
    boundary_amplitude: extra.amplitude ?? 0.22,
    boundary_seed: seed % 97,
    target_palette: { colors: uniq(colors) },
    seed,
    ...(extra.lowerRef && { lower_reference_image: pngFileToApiImage(join(G5_RAW, extra.lowerRef)) }),
    ...(extra.upperRef && { upper_reference_image: pngFileToApiImage(join(G5_RAW, extra.upperRef)) }),
  }),
  needs: [extra.lowerRef, extra.upperRef].filter(Boolean),
});

const image = (key, description, w, h, colors, seed, { bg = true, cost = 10 } = {}) => ({
  cacheKey: `g5_${key}`,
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
  `pure orthographic top-down 90-degree overhead view, 16-bit arcade pixel art, ${subject}, single key light from the top-left, bold flat colour masses with bright lit top-left bevels and dark lower-right edges, clean crisp pixel clusters, no dither, no text, transparent background`;

export const JOBS = [
  // ── 1. Organic 64x64 seamless terrain patches (50 gens) ─────────────────────
  image(
    'patch_drygrass_64',
    `continuous seamless ${TD} sun-bleached dry Mediterranean summer hill grass, mostly calm flat warm golden-ochre dry meadow with subtle clustered dry grass tufts and small shaded hollows, top-left sunlit, no borders, no grid`,
    64, 64, [...DRYGRASS, LIMESTONE[1], REDEARTH[3]], 5501, { bg: false },
  ),
  image(
    'patch_drygrass_v2_64',
    `continuous seamless ${TD} flat sun-bleached dry Mediterranean hillside grass meadow, mostly one calm warm dry yellow-olive grass midtone with sparse tiny dry grass blades and subtle warm sunlit patches, NO bushes, NO large blotches, NO sand, no borders`,
    64, 64, [...DRYGRASS], 5506, { bg: false },
  ),
  image(
    'patch_olivegrove_64',
    `continuous seamless ${TD} Mediterranean olive orchard seen from directly above, round pale silver-green olive tree canopies planted in neat regular orchard rows, sunlit silvery-sage upper-left leaf clusters on each round crown, deep dark forest-green shadow gaps and dry earth between the regular trees, no borders`,
    64, 64, [K, ...OLIVE, DRYGRASS[0], DRYGRASS[1]], 5502, { bg: false },
  ),
  image(
    'patch_limestone_64',
    `continuous seamless ${TD} sunlit pale Mediterranean limestone terrace ground and weathered chalky rock plateau, broad bright warm cream-stone slabs with crisp stepped fractures and thin dark lower-right crevices, top-left sunlit, no borders`,
    64, 64, [...LIMESTONE, DRYGRASS[0], PAVING[3]], 5503, { bg: false },
  ),
  image(
    'patch_redearth_64',
    `continuous seamless ${TD} dry Mediterranean terracotta red-earth soil track churned by heavy vehicles, warm burnt-sienna dirt with faint parallel wheel ruts, dusty ochre patches and dark rut shadows, no borders`,
    64, 64, [...REDEARTH, DRYGRASS[1], LIMESTONE[0]], 5504, { bg: false },
  ),
  image(
    'patch_scrub_64',
    `continuous seamless ${TD} dry Mediterranean rocky hillside maquis scrub, dark olive-green wild bushes and clustered low shrubs scattered over sunlit dry golden grass and pale limestone pebbles, crisp lower-right bush shadows, no borders`,
    64, 64, [K, ...OLIVE.slice(0, 4), ...DRYGRASS, LIMESTONE[2]], 5505, { bg: false },
  ),

  // ── 2. Wang 16-tile corner transition sets (75 gens, linked via ref tiles) ──
  tileset(
    'grass_olive',
    'calm flat sun-bleached warm golden-ochre Mediterranean dry grass',
    'dense Mediterranean olive grove canopy of round pale silver-green tree crowns with sunlit silvery upper-left leaf clusters and deep dark gaps',
    'scalloped round olive tree canopies overhanging dry grass and casting a hard dark shadow lip onto the grass to the lower-right',
    [K, ...DRYGRASS, ...OLIVE], 5511, { lowerRef: 'ref_drygrass16.png' },
  ),
  tileset(
    'grass_limestone',
    'calm flat sun-bleached warm golden-ochre Mediterranean dry grass',
    'sunlit pale cream Mediterranean limestone terrace rock plateau with crisp dry-stone slabs',
    'stepped pale limestone terrace ledge and low dry-stone wall casting a thin hard shadow onto the dry grass to the lower-right',
    [K, ...DRYGRASS, ...LIMESTONE], 5512, { lowerRef: 'ref_drygrass16.png', upperRef: 'ref_limestone16.png', roundness: 0.9 },
  ),
  tileset(
    'grass_redearth',
    'calm flat sun-bleached warm golden-ochre Mediterranean dry grass',
    'churned Mediterranean terracotta red-earth vehicle track soil with dusty ochre ruts',
    'worn dusty terracotta dirt shoulder blending cleanly into sun-bleached dry grass',
    [...DRYGRASS, ...REDEARTH], 5513, { lowerRef: 'ref_drygrass16.png', upperRef: 'ref_redearth16.png' },
  ),
  tileset(
    'grass_scrub',
    'calm flat sun-bleached warm golden-ochre Mediterranean dry grass',
    'clusters of dark olive-green Mediterranean maquis scrub bushes over dry grass and limestone chips',
    'scattered dark scrub tufts with short lower-right shadows breaking into open dry grass',
    [K, ...DRYGRASS, ...OLIVE.slice(0, 4), LIMESTONE[2]], 5514, { lowerRef: 'ref_drygrass16.png' },
  ),
  tileset(
    'sea_limestone',
    'dark deep saturated Mediterranean canal water, calm flat dark blue-teal',
    'sunlit pale cream Mediterranean limestone terrace bank and rock ledge',
    'crisp pale limestone canal embankment with wet shaded lower rock edge and bright white-teal water lap line',
    [K, SEA[1], SEA[2], SEA[8], SEA[10], SEA[11], ...LIMESTONE], 5515, { upperRef: 'ref_limestone16.png', roundness: 0.85 },
  ),

  // ── 3. Eight decorative landmarks (80 gens, ~+8 px transparent margin) ──────
  image(
    'lm_hq_villa',
    LM('a traditional Mediterranean limestone headquarters villa compound with L-shaped terracotta clay-tile hipped roofs, whitewashed stone courtyard wall, small dark archway entrance, and two dark cypress bushes beside the gate'),
    64, 56, [K, ...TERRA, ...PLASTER, ...OLIVE.slice(0, 4)], 5521,
  ),
  image(
    'lm_water_tank',
    LM('an elevated cylindrical weathered steel military water tank on four braced dark steel legs, round conical metal lid with small inspection hatch and perimeter maintenance walkway, small concrete base pad'),
    46, 46, [K, ...STEEL, ...PAVING.slice(2, 5), REDEARTH[1]], 5522,
  ),
  image(
    'lm_camo_dump',
    LM('a low field supply and ammunition dump covered by draped olive-green camouflage netting stretched over wooden support poles, with sandbag rim and wooden supply crates peeking out along one sunlit edge'),
    56, 48, [K, ...CAMO, ...OLIVE.slice(0, 3), ...SANDBAG, REDEARTH[1], REDEARTH[2]], 5523,
  ),
  image(
    'lm_motor_pool',
    LM('a small military motor pool parking bay with three canvas-covered olive-drab cargo trucks parked neatly side by side facing north on pale concrete apron, pale khaki canvas rear beds and darker cab hoods'),
    62, 50, [K, ...TRUCK, ...CANVAS, ...STEEL.slice(0, 3), PAVING[3], PAVING[4]], 5524,
  ),
  image(
    'lm_farmhouse',
    LM('an old Mediterranean rural stone farmhouse and tiny chapel with warm terracotta tiled gabled roof, weathered pale limestone walls, small walled stone patio and a gnarled olive tree beside the doorway'),
    56, 52, [K, ...TERRA, ...LIMESTONE, ...OLIVE.slice(0, 4)], 5525,
  ),
  image(
    'lm_obs_tower',
    LM('a tall square stone-and-timber military observation watchtower with a cantilevered slatted wooden lookout roof platform, corner support posts, and thin steel radio antenna on the upper-left corner'),
    44, 46, [K, ...LIMESTONE, ...REDEARTH.slice(0, 3), ...STEEL.slice(1, 4), ROOF[1]], 5526,
  ),
  image(
    'lm_hospital_tents',
    LM('two rectangular pitched pale-canvas military field hospital tents standing parallel with straight roof ridge lines, guy-ropes, and a clear dark brick-red cross emblem painted flat on each tent roof'),
    64, 52, [K, ...CANVAS, ...BRED, ...OLIVE.slice(0, 2), SANDBAG[0]], 5527,
  ),
  image(
    'lm_helipad',
    LM('an octagonal sunlit pale concrete helicopter landing pad with a crisp off-white circle and bold H marking in the centre, four small tan sandbag revetment stacks at the outer corners, and a tiny brick-red windsock on one corner'),
    52, 52, [K, ...PAVING.slice(1, 5), SANDBAG[1], SANDBAG[2], SANDBAG[3], ...BRED.slice(1, 3)], 5528,
  ),
];

export const Q6_JOBS = [
  // ── Wave 8 (q6) Batch 1: Organic irregular olive canopy, sun-bleached straw grass, smooth red earth, 2 non-lookalike landmarks (50 gens) ──
  {
    cacheKey: 'q6_patch_straw_64',
    endpoint: '/generate-image-v2',
    mode: 'async-image',
    cost: 10,
    needs: [],
    body: () => ({
      description: `continuous seamless ${TD} sun-bleached pale golden straw dry Mediterranean meadow grass, warm wheat-cream ground with sparse small dry grass tufts, wispy straw blades, and subtle tiny terracotta red-earth scuff spots, top-left sunlit, calm low-contrast background, no bushes, no borders, no grid`,
      image_size: { width: 64, height: 64 },
      no_background: false,
      target_palette: { colors: uniq([...DRYGRASS, REDEARTH[2], REDEARTH[3]]), max_colors: 8 },
      seed: 6501,
    }),
  },
  {
    cacheKey: 'q6_patch_olive_irreg_64',
    endpoint: '/generate-image-v2',
    mode: 'async-image',
    cost: 10,
    needs: [],
    body: () => ({
      description: `continuous seamless ${TD} wild gnarled Mediterranean olive grove canopy seen from directly above, irregularly sized and unevenly spaced silver-green olive tree crowns clustered organically with missing-tree gaps showing dark forest floor shadow and dry earth clearings, sunlit silvery-sage upper-left foliage clusters and deep dark lower-right cast shadows, NOT a grid, NOT uniform circles, no borders`,
      image_size: { width: 64, height: 64 },
      no_background: false,
      target_palette: { colors: uniq([K, ...OLIVE, DRYGRASS[0], DRYGRASS[1], REDEARTH[1]]), max_colors: 10 },
      seed: 6502,
    }),
  },
  {
    cacheKey: 'q6_patch_redearth_64',
    endpoint: '/generate-image-v2',
    mode: 'async-image',
    cost: 10,
    needs: [],
    body: () => ({
      description: `continuous seamless ${TD} sun-baked Mediterranean terracotta red-earth dirt road soil, broad warm burnt-sienna earth with subtle pale dusty ochre drifts, fine gravel grit and gentle worn wagon track streaks, NO dark grid, NO repeating circular blotches, no borders`,
      image_size: { width: 64, height: 64 },
      no_background: false,
      target_palette: { colors: uniq([...REDEARTH, DRYGRASS[1], DRYGRASS[2]]), max_colors: 8 },
      seed: 6503,
    }),
  },
  {
    cacheKey: 'q6_lm_motor_pool',
    endpoint: '/generate-image-v2',
    mode: 'async-image',
    cost: 10,
    needs: [],
    body: () => ({
      description: LM('a Mediterranean military base open-sided timber-and-corrugated field repair workshop shed on a pale stone courtyard apron, pitched terracotta-brown corrugated roof over half the bay, stacked wooden supply crates, rolled pale canvas tarps and timber workbenches along the open apron, NO trucks, NO vehicles, NO turrets'),
      image_size: { width: 62, height: 50 },
      no_background: true,
      target_palette: { colors: uniq([K, ...TIMBER, ...PLASTER, ...CANVAS, ...TERRA.slice(0, 3)]), max_colors: 15 },
      seed: 6524,
    }),
  },
  {
    cacheKey: 'q6_lm_water_tank',
    endpoint: '/generate-image-v2',
    mode: 'async-image',
    cost: 10,
    needs: [],
    body: () => ({
      description: LM('a traditional Mediterranean rectangular pale-limestone stone cistern and tiled wellhouse with stepped warm sandstone water trough, sloped terracotta roof over a rectangular pump house, wooden plank walkway, and small olive shrub beside the steps, NO circular steel tank, NO turret, NO gun'),
      image_size: { width: 52, height: 52 },
      no_background: true,
      target_palette: { colors: uniq([K, ...LIMESTONE, ...TERRA, ...TIMBER.slice(0, 3), OLIVE[1], OLIVE[2]]), max_colors: 15 },
      seed: 6522,
    }),
  },

  // ── Wave 8 (q6) Batch 2: Linked 16-tile Pro Wang corner sets on new sun-bleached straw grass (60 gens) ──
  {
    cacheKey: 'q6_ts_grass_olive',
    endpoint: '/create-tileset',
    mode: 'tileset',
    cost: 15,
    needs: ['ref_straw16.png'],
    body: () => ({
      lower_description: `${TD} calm sun-bleached pale golden straw Mediterranean dry grass meadow with sparse tufts`,
      upper_description: `${TD} irregular gnarled Mediterranean olive grove canopy of varied silver-green leafy crowns with deep dark shadow gaps`,
      transition_description: 'irregular organic olive tree boughs overhanging sun-bleached straw grass with varied crown sizes and a crisp hard dark cast shadow lip to the lower-right',
      tile_size: { width: 16, height: 16 },
      mode: 'pro',
      view: 'high top-down',
      transition_size: 0.25,
      roundness: 1.05,
      boundary_amplitude: 0.28,
      boundary_seed: 61,
      target_palette: { colors: uniq([K, ...DRYGRASS, ...OLIVE]) },
      seed: 6511,
      lower_reference_image: pngFileToApiImage(join(Q6_RAW, 'ref_straw16.png')),
    }),
  },
  {
    cacheKey: 'q6_ts_grass_limestone',
    endpoint: '/create-tileset',
    mode: 'tileset',
    cost: 15,
    needs: ['ref_straw16.png', 'ref_limestone16.png'],
    body: () => ({
      lower_description: `${TD} calm sun-bleached pale golden straw Mediterranean dry grass meadow with sparse tufts`,
      upper_description: `${TD} sunlit pale cream Mediterranean limestone terrace rock plateau with crisp dry-stone slabs`,
      transition_description: 'stepped pale limestone terrace ledge and low dry-stone retaining wall casting a thin hard shadow onto the straw grass to the lower-right',
      tile_size: { width: 16, height: 16 },
      mode: 'pro',
      view: 'high top-down',
      transition_size: 0.25,
      roundness: 0.9,
      boundary_amplitude: 0.22,
      boundary_seed: 62,
      target_palette: { colors: uniq([K, ...DRYGRASS, ...LIMESTONE]) },
      seed: 6512,
      lower_reference_image: pngFileToApiImage(join(Q6_RAW, 'ref_straw16.png')),
      upper_reference_image: pngFileToApiImage(join(Q6_RAW, 'ref_limestone16.png')),
    }),
  },
  {
    cacheKey: 'q6_ts_grass_redearth',
    endpoint: '/create-tileset',
    mode: 'tileset',
    cost: 15,
    needs: ['ref_straw16.png', 'ref_redearth16.png'],
    body: () => ({
      lower_description: `${TD} calm sun-bleached pale golden straw Mediterranean dry grass meadow with sparse tufts`,
      upper_description: `${TD} sun-baked Mediterranean terracotta red-earth vehicle track soil with dusty ochre ruts`,
      transition_description: 'scuffed dusty terracotta red-earth shoulder and sparse straw tufts blending organically into sun-bleached straw meadow',
      tile_size: { width: 16, height: 16 },
      mode: 'pro',
      view: 'high top-down',
      transition_size: 0.25,
      roundness: 1.1,
      boundary_amplitude: 0.24,
      boundary_seed: 63,
      target_palette: { colors: uniq([...DRYGRASS, ...REDEARTH]) },
      seed: 6513,
      lower_reference_image: pngFileToApiImage(join(Q6_RAW, 'ref_straw16.png')),
      upper_reference_image: pngFileToApiImage(join(Q6_RAW, 'ref_redearth16.png')),
    }),
  },
  {
    cacheKey: 'q6_ts_grass_scrub',
    endpoint: '/create-tileset',
    mode: 'tileset',
    cost: 15,
    needs: ['ref_straw16.png'],
    body: () => ({
      lower_description: `${TD} calm sun-bleached pale golden straw Mediterranean dry grass meadow with sparse tufts`,
      upper_description: `${TD} clusters of dark olive-green Mediterranean maquis scrub bushes and dry rosemary shrubs over pale straw and limestone pebbles`,
      transition_description: 'scattered irregular dark scrub tufts with short lower-right shadows breaking into open sun-bleached straw grass',
      tile_size: { width: 16, height: 16 },
      mode: 'pro',
      view: 'high top-down',
      transition_size: 0.25,
      roundness: 1.15,
      boundary_amplitude: 0.25,
      boundary_seed: 64,
      target_palette: { colors: uniq([K, ...DRYGRASS, ...OLIVE.slice(0, 4), LIMESTONE[2]]) },
      seed: 6514,
      lower_reference_image: pngFileToApiImage(join(Q6_RAW, 'ref_straw16.png')),
    }),
  },
  {
    cacheKey: 'q6_ts_grass_olive_v2',
    endpoint: '/create-tileset',
    mode: 'tileset',
    cost: 15,
    needs: ['ref_straw16_v2.png', 'ref_olive16.png'],
    body: () => ({
      lower_description: `${TD} calm warm golden sun-bleached Mediterranean straw dry grass meadow with sparse tiny tufts`,
      upper_description: `${TD} dense irregular Mediterranean olive grove canopy of overlapping gnarled silver-green leafy tree crowns with deep dark forest shadow gaps`,
      transition_description: 'thick irregular olive tree canopy boughs overhanging warm golden straw grass with varied crown sizes and a crisp dark lower-right cast shadow lip',
      tile_size: { width: 16, height: 16 },
      mode: 'pro',
      view: 'high top-down',
      transition_size: 0.25,
      roundness: 1.0,
      boundary_amplitude: 0.28,
      boundary_seed: 67,
      target_palette: { colors: uniq([K, ...DRYGRASS, ...OLIVE]) },
      seed: 6519,
      lower_reference_image: pngFileToApiImage(join(Q6_RAW, 'ref_straw16_v2.png')),
      upper_reference_image: pngFileToApiImage(join(Q6_RAW, 'ref_olive16.png')),
    }),
  },
];

export function spent(rawDir = G5_RAW) {
  const p = join(rawDir, 'usage-ledger.jsonl');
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

if (isMain(import.meta.url, { flags: ['--q6'], positionals: true })) {
  const args = process.argv.slice(2);
  const useQ6 = args.includes('--q6') || args.some((a) => a.startsWith('q6_'));
  const only = args.filter((a) => a !== '--q6');
  const jobList = useQ6 ? Q6_JOBS : JOBS;
  const rawDir = useQ6 ? Q6_RAW : G5_RAW;
  const budget = useQ6 ? Q6_BUDGET : G5_BUDGET;
  const tag = useQ6 ? 'q6' : 'g5';

  for (const job of jobList) {
    if (only.length && !only.includes(job.cacheKey)) continue;
    if (existsSync(join(rawDir, job.cacheKey, 'meta.json'))) { console.log(`cached ${job.cacheKey}`); continue; }
    if (job.needs.some((f) => !existsSync(join(rawDir, f)))) { console.log(`skip ${job.cacheKey}: needs ${job.needs}`); continue; }
    const s = spent(rawDir);
    if (s + job.cost > budget) throw new Error(`budget: ${s} spent, ${job.cacheKey} would exceed ${budget}`);
    const bal = await getBalance();
    const left = bal.subscription?.generations ?? 0;
    if (left < job.cost + MIN_SUBSCRIPTION_LEFT) throw new Error(`subscription balance ${left} too low: stopping before USD credit is touched`);
    console.log(`balance ${left}; generating ${job.cacheKey} (${job.cost})`);
    const meta = await generateCached({ cacheKey: job.cacheKey, endpoint: job.endpoint, body: job.body(), mode: job.mode, rawDir });
    for (const u of meta.usage ?? []) if (u.type !== 'generations') throw new Error(`unexpected billing type ${u.type}: stopping`);
    console.log(`generated ${job.cacheKey}: ${meta.files.length} files; ${tag} spent ${spent(rawDir)}`);
  }
  console.log(`${tag} generations spent: ${spent(rawDir)} / ${budget}`);
}
