#!/usr/bin/env node
// Classic Stage 4 (q5 polish) PixelLab generation runner.
// Cached under gitignored raw dir agents/graphics-review/phase1/p1c/raw/q5 (never regenerated once cached).
// Budget guard: shares the 300-generation q5 ledger; never touches USD credit.
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { readPng, writePng } from '../../gfx/png.mjs';
import { DEFAULT_RAW_DIR, REPO_ROOT, generateCached, getBalance, pngFileToApiImage } from '../pixellab.mjs';
import { isMain } from '../../gfx/cli.mjs';

export const Q5_RAW = join(DEFAULT_RAW_DIR, 'q5');
export const Q5_BUDGET = 300;
const MIN_SUBSCRIPTION_LEFT = 40;

const P = JSON.parse(readFileSync(join(REPO_ROOT, 'assets/palettes/classic_s4.json'), 'utf8'));
const K = P.shared.black;
const CHASM = P.chasm;
const PLATEAU = P.canyon.slice(0, 6);
const SCREE = P.canyon.slice(6, 10);
const SCRUB = P.canyon.slice(10, 14);
const BALLAST = P.steel.slice(0, 4);
const STEEL = P.steel.slice(4, 10);
const uniq = (a) => [...new Set(a)];

// Extract current committed plateau_v0 (16x16) as reference tile so all Wang sets match plateau tone seamlessly
function ensurePlateauRef() {
  const refPath = join(Q5_RAW, 'q5_s4_ref_plateau16.png');
  if (existsSync(refPath)) return refPath;
  mkdirSync(Q5_RAW, { recursive: true });
  const kitJson = JSON.parse(readFileSync(join(REPO_ROOT, 'assets/tiles/classic_s4/kit.json'), 'utf8'));
  const kitPng = readPng(join(REPO_ROOT, 'assets/tiles/classic_s4/kit.png'));
  const t = kitJson.tiles.find((x) => x.id === 'plateau_v0');
  const data = new Uint8Array(16 * 16 * 4);
  for (let y = 0; y < 16; y++) {
    data.set(kitPng.data.subarray(((t.y + y) * kitPng.width + t.x) * 4, ((t.y + y) * kitPng.width + t.x + 16) * 4), y * 16 * 4);
  }
  writePng(refPath, { width: 16, height: 16, data });
  return refPath;
}

const TD = 'top-down 16-bit arcade pixel art';

const tileset = (key, lower, upper, transition, colors, seed, extra = {}) => ({
  cacheKey: `q5_s4_ts_${key}`,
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
    roundness: extra.roundness ?? 1.3,
    boundary_amplitude: extra.boundaryAmp ?? 0.18,
    boundary_seed: seed % 97,
    target_palette: { colors: uniq(colors) },
    seed,
    ...(extra.lowerRef ? { lower_reference_image: pngFileToApiImage(extra.lowerRef) } : {}),
    ...(extra.upperRef ? { upper_reference_image: pngFileToApiImage(extra.upperRef) } : {}),
  }),
});

const patch = (key, description, w, h, colors, seed) => ({
  cacheKey: `q5_s4_${key}`,
  endpoint: '/generate-image-v2',
  mode: 'async-image',
  cost: 10,
  body: () => ({
    description,
    image_size: { width: w, height: h },
    no_background: false,
    target_palette: { colors: uniq(colors), max_colors: 16 },
    seed,
  }),
});

export function spentQ5() {
  const p = join(Q5_RAW, 'usage-ledger.jsonl');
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
  const plateauRef = ensurePlateauRef();
  const JOBS = [
    tileset(
      'chasm_cliff',
      'deep blue-black abyssal canyon chasm void in dark indigo shadow with faint dark stratified slate ledges far below',
      'calm sunlit warm rust-ochre sandstone canyon plateau floor, broad flat warm earth',
      'sheer multi-layered stratified red-ochre canyon cliff face with horizontal sedimentary rock bands, bright sunlit pale ochre rim lip along top-left edge, stepped burnt-sienna and dark umber cliff ledges plunging into deep blue-black shadow',
      [K, ...CHASM, ...PLATEAU, SCREE[0], SCREE[1]],
      5401,
      { upperRef: plateauRef, transitionSize: 0.5, roundness: 1.5, boundaryAmp: 0.16 },
    ),
    patch(
      'patch_cliff_strata',
      `continuous seamless ${TD} sheer stratified red-ochre sandstone canyon cliff face seen from high above, horizontal sedimentary rock strata layers in burnt-sienna, rust-red, and dark mahogany-umber crevices with narrow bright sunlit pale ochre upper ledges and deep dark cast shadow cracks, bold clean pixel clusters, no dither, no text`,
      64, 64, [K, ...PLATEAU, ...SCREE, CHASM[6], CHASM[7]], 5402,
    ),
    tileset(
      'canyon_scrub',
      'calm sunlit warm rust-ochre sandstone canyon plateau floor, broad flat warm earth',
      'natural arid desert canyon scrubland with irregular scattered dark olive-sage desert bushes, dry bronze grass tufts, and small weathered red-brown canyon rocks blended organically into stony ochre ground, each shrub casting a crisp dark lower-right shadow, no uniform green carpet',
      'irregular sparse dry olive desert sagebrush tufts and small reddish boulders tapering naturally onto warm ochre sandstone',
      [K, ...PLATEAU, SCREE[0], SCREE[1], ...SCRUB],
      5403,
      { lowerRef: plateauRef, transitionSize: 0.25, roundness: 1.2, boundaryAmp: 0.24 },
    ),
    tileset(
      'canyon_rock',
      'calm sunlit warm rust-ochre sandstone canyon plateau floor, broad flat warm earth',
      'dark weathered mahogany-brown and deep umber volcanic canyon rock outcrop ridge in shadow, stepped angular dark shale rock slabs with narrow sunlit rust-ochre upper-left crests and deep dark crevices',
      'stepped dark brown canyon rock shelves and angular talus boulders rising from ochre sandstone with crisp dark cast shadows to the lower-right',
      [K, ...PLATEAU.slice(0, 5), ...SCREE, CHASM[6], CHASM[7]],
      5404,
      { lowerRef: plateauRef, transitionSize: 0.25, roundness: 1.3, boundaryAmp: 0.2 },
    ),
    patch(
      'patch_rock_outcrop',
      `continuous seamless ${TD} dark weathered canyon rock outcrop and shaded fractured red-shale boulder ridge seen from high above, large angular dark umber and deep mahogany stone masses with crisp sunlit terracotta top-left bevels and deep black-brown crevices, calm big rock facets, no dither, no text`,
      64, 64, [K, PLATEAU[0], PLATEAU[1], PLATEAU[2], ...SCREE, CHASM[6], CHASM[7]], 5405,
    ),
    patch(
      'patch_trench_floor',
      `continuous seamless ${TD} recessed industrial canyon railway trench cutting floor seen from above, dark crushed charcoal-brown gravel ballast bed with weathered dark timber sleepers, central recessed iron drainage grating channel, low dark value, bold clean pixel clusters, no dither, no text`,
      64, 64, [K, CHASM[0], CHASM[1], ...BALLAST, STEEL[0], STEEL[1], STEEL[2], STEEL[3]], 5406,
    ),
  ];

  const only = process.argv.slice(2);
  const todo = JOBS.filter((j) => !only.length || only.includes(j.cacheKey));
  const bal = await getBalance();
  let left = bal.subscription?.generations ?? 0;
  let reserved = spentQ5();
  console.log(`q5 spent ${reserved}/${Q5_BUDGET}; subscription left ${Math.floor(left)}`);
  const runs = [];
  for (const job of todo) {
    if (existsSync(join(Q5_RAW, job.cacheKey, 'meta.json'))) {
      console.log(`cached ${job.cacheKey}`);
      continue;
    }
    if (reserved + job.cost > Q5_BUDGET) {
      console.log(`STOP ${job.cacheKey}: would exceed q5 budget (${reserved}+${job.cost} > ${Q5_BUDGET})`);
      break;
    }
    if (left - job.cost < MIN_SUBSCRIPTION_LEFT) {
      console.log(`STOP ${job.cacheKey}: subscription too low (${left})`);
      break;
    }
    reserved += job.cost;
    left -= job.cost;
    runs.push((async () => {
      const meta = await generateCached({ cacheKey: job.cacheKey, endpoint: job.endpoint, body: job.body(), mode: job.mode, rawDir: Q5_RAW });
      for (const u of meta.usage ?? []) if (u.type !== 'generations') throw new Error(`unexpected billing type ${u.type}: stopping`);
      console.log(`generated ${job.cacheKey}: ${meta.files.length} files, usage=${JSON.stringify(meta.usage)}`);
    })().catch((e) => console.error(`FAILED ${job.cacheKey}: ${e.message}`)));
  }
  await Promise.all(runs);
  console.log(`q5 total generations spent: ${spentQ5()}/${Q5_BUDGET}`);
}
