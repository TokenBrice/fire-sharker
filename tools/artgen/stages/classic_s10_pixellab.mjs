#!/usr/bin/env node
// Classic Stage 10 (task t10) PixelLab generator for organic scorched-earth/rubble ground tiles
// and static decorative Citadel landmarks (up to 140 subscription gens, never USD credit).
// Cached under gitignored agents/graphics-review/phase1/p1c/raw/t10_*.
//   node tools/artgen/stages/classic_s10_pixellab.mjs [cacheKey ...]
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DEFAULT_RAW_DIR, REPO_ROOT, generateCached, getBalance } from '../pixellab.mjs';
import { isMain } from '../../gfx/cli.mjs';

const PAL = JSON.parse(readFileSync(join(REPO_ROOT, 'assets/palettes/classic_s10.json'), 'utf8'));
const K = PAL.shared.black;
const [B0, B1, B2, B3, B4, B5, B6, E0, E1, E2, E3, G0, G1, G2, G3] = PAL.masonry;
const [F0, F1, F2, F3, F4, M0, M1, M2, M3, M4, M5, M6, R0, R1, R2] = PAL.iron;
const [BN0, BN1, BN2, BN3] = PAL.structures.banner;

const T10_BUDGET = 140;
const MIN_LEFT = 50;

function spentSoFar() {
  const p = join(DEFAULT_RAW_DIR, 'usage-ledger.jsonl');
  if (!existsSync(p)) return 0;
  let n = 0;
  for (const line of readFileSync(p, 'utf8').split('\n')) {
    if (!line.trim()) continue;
    const e = JSON.parse(line);
    if (String(e.cacheKey ?? '').startsWith('t10_') && e.usage?.type === 'generations') {
      n += Number(e.usage.generations ?? 0);
    }
  }
  return n;
}

const TOP = 'top-down high-angle 3/4 overhead view, 16-bit arcade pixel art,';
const TAIL = 'single key light from the top-left, crisp flat colour masses with a bright lit top-left bevel and dark lower-right shadow face, clean pixel clusters, no dither, no noise, no text, transparent background';

const image = (key, subject, w, h, colors, seed) => ({
  cacheKey: `t10_lm_${key}`,
  endpoint: '/generate-image-v2',
  mode: 'async-image',
  cost: 10,
  body: {
    description: `${TOP} ${subject}, ${TAIL}`,
    image_size: { width: w, height: h },
    no_background: true,
    target_palette: { colors: [...new Set(colors)], max_colors: 16 },
    seed,
  },
});

const TOP_ORTHO = 'pure orthographic top-down 90-degree flat overhead view, edges aligned straight horizontal and vertical, not isometric, not rotated, 16-bit arcade pixel art,';
const imageOrtho = (key, subject, w, h, colors, seed) => ({
  cacheKey: `t10_lm_${key}`,
  endpoint: '/generate-image-v2',
  mode: 'async-image',
  cost: 10,
  body: {
    description: `${TOP_ORTHO} ${subject}, ${TAIL}`,
    image_size: { width: w, height: h },
    no_background: true,
    target_palette: { colors: [...new Set(colors)], max_colors: 16 },
    seed,
  },
});

const JOBS = [
  // 1. Organic scorched battlefield earth & blasted masonry rubble Wang tileset (15 gens)
  {
    cacheKey: 't10_ts_scorched_rubble',
    endpoint: '/create-tileset',
    mode: 'tileset',
    cost: 15,
    body: {
      lower_description: 'top-down 16-bit arcade pixel art dark scorched battlefield earth and compacted mud, calm flat dark brown-charcoal soil with sparse faint dried cracks, low contrast, no stones',
      upper_description: 'top-down 16-bit arcade pixel art weathered blasted stone rubble and churned earth mounds, dark brown-grey broken masonry slabs and rough scorched dirt berms, bold flat clusters',
      transition_description: 'organic jagged transition of scattered broken brick and dirt berms spilling onto flat scorched earth, dark shadow along the lower-right edge',
      tile_size: { width: 16, height: 16 },
      mode: 'pro',
      view: 'high top-down',
      transition_size: 0.25,
      roundness: 1,
      boundary_amplitude: 0.2,
      boundary_seed: 101,
      target_palette: { colors: [K, E0, E1, E2, E3, F0, F1, F2, B0, B1, B2] },
      seed: 10101,
    },
  },
  // 2. Six static top-down Citadel Stronghold landmarks (+8 px canvas margin, <= 16 colours each, 10 gens each)
  image(
    'wrecked_siege',
    'a destroyed abandoned heavy armoured tracked siege vehicle wreck tilted inside a jagged scorched dirt blast crater, cracked dark gunmetal armour plates, torn open central engine bay glowing faintly orange with embers, one broken snapped gun barrel lying askew, dusty rubble',
    48, 42,
    [K, E0, E1, E2, E3, F0, M0, M1, M2, M3, M4, B2, G1, G2, G3],
    10201,
  ),
  image(
    'searchlight_tower',
    'a heavy octagonal terracotta brick and riveted dark gunmetal fortress watchtower, stepped stone plinth with dark steel collar, a large round brass-rimmed parabolic searchlight lamp housing mounted on the flat top deck with bright glowing white-amber glass lens, no ground shadow',
    48, 52,
    [K, B0, B1, B2, B3, B4, B5, B6, M0, M1, M2, M3, M5, R0, R1, R2],
    10202,
  ),
  image(
    'flak_tower',
    'a monumental heavy square stepped terracotta brick and dark gunmetal fortress blockhouse observation tower, thick masonry walls with dark recessed casemate window slits on the south wall, four small square steel observation cupolas at the four corners, empty flat recessed steel roof deck in the middle with no guns or barrels',
    56, 56,
    [K, B0, B1, B2, B3, B4, B5, B6, M0, M1, M2, M3, M4, M5, R1, G2],
    10203,
  ),
  image(
    'smokestack',
    'a compact industrial terracotta brick boiler house with three small glowing orange furnace vents along its south wall and two tall cylindrical brick factory smokestack chimneys bound with dark iron rings rising from its dark steel roof',
    50, 52,
    [K, B0, B1, B2, B3, B4, B5, M0, M1, M2, M3, M4, M5, G1, G2, G3],
    10204,
  ),
  image(
    'gatehouse',
    'a fortified double-towered terracotta brick and riveted dark gunmetal citadel gatehouse archway, two stout square brick-and-steel towers flanking a wide crenellated brick wall bridge with a dark iron barred portcullis arch in the middle and two tiny crimson wall banners',
    64, 48,
    [K, B0, B1, B2, B3, B4, B5, B6, M0, M1, M2, M3, M5, R2, BN2, BN3],
    10205,
  ),
  image(
    'train_shed',
    'an armoured vaulted steel and terracotta brick railway train shed building, arched corrugated dark gunmetal barrel roof with prominent riveted ribs and a sunlit top-left edge, chunky terracotta brick buttress piers along both sides, dark arched tunnel mouth at the bottom with steel rail tracks',
    56, 64,
    [K, B0, B1, B2, B3, B4, B5, M0, M1, M2, M3, M4, M5, M6, G2],
    10206,
  ),
  // 3. Pure orthographic straight-aligned v2 rolls for rectangular buildings (30 gens)
  imageOrtho(
    'flak_tower_v2',
    'a monumental square concrete-and-terracotta fortress tower roof seen straight from above, four small square dark gunmetal watch cupolas at the four corners, flat brick roof framing a recessed dark steel central courtyard deck with ventilation grates, straight horizontal and vertical sides, no guns or barrels',
    56, 56,
    [K, B0, B1, B2, B3, B4, B5, B6, M0, M1, M2, M3, M4, M5, R1, G2],
    10301,
  ),
  imageOrtho(
    'smokestack_v2',
    'a rectangular dark gunmetal and terracotta brick foundry boiler house roof seen straight from above with straight horizontal and vertical walls, two large round iron-rimmed brick factory chimney tops seen from directly above with dark soot centres, three glowing orange furnace vents along the bottom wall',
    50, 50,
    [K, B0, B1, B2, B3, B4, B5, M0, M1, M2, M3, M4, M5, G1, G2, G3],
    10302,
  ),
  imageOrtho(
    'train_shed_v2',
    'a long rectangular vertical armoured railway train shed roof seen straight from directly above, ribbed arched dark gunmetal steel roof running straight north-to-south with bright lit left side and shaded right side, chunky terracotta brick buttress blocks lining the left and right walls, straight parallel steel train tracks emerging at the bottom edge',
    54, 62,
    [K, B0, B1, B2, B3, B4, B5, M0, M1, M2, M3, M4, M5, M6, G2],
    10303,
  ),
];

if (isMain(import.meta.url, {})) {
  const wanted = process.argv.slice(2);
  const runList = wanted.length ? JOBS.filter((j) => wanted.includes(j.cacheKey)) : JOBS;

  for (const job of runList) {
    const cached = existsSync(join(DEFAULT_RAW_DIR, job.cacheKey, 'meta.json'));
    if (cached) {
      console.log(`CACHED ${job.cacheKey}`);
      continue;
    }
    const bal = await getBalance();
    const avail = Number(bal?.subscription?.generations ?? 0);
    const spent = spentSoFar();
    console.log(`BALANCE before ${job.cacheKey}: sub=${avail} gens, t10_spent=${spent}/${T10_BUDGET}`);
    if (avail - job.cost < MIN_LEFT) {
      throw new Error(`Aborting: subscription generations (${avail}) would drop below ${MIN_LEFT}`);
    }
    if (spent + job.cost > T10_BUDGET) {
      throw new Error(`Aborting: t10 spend (${spent} + ${job.cost}) would exceed budget ${T10_BUDGET}`);
    }
    const res = await generateCached(job);
    console.log(`DONE ${job.cacheKey}:`, JSON.stringify({ files: res.files?.length ?? res.savedFiles?.length ?? 0, usage: res.usage }));
  }
  console.log(`Total t10 subscription generations spent: ${spentSoFar()} / ${T10_BUDGET}`);
}
