#!/usr/bin/env node
// Core Sector 5 ("Frozen Sea", task q2) PixelLab generation batch.
// Generates a fresh Frozen Sea organic kit (4 Pro 16x16 Wang sets + 4 seamless 64x64 patches + 2 iceberg landmarks = 120 gens).
// Cached in gitignored `agents/graphics-review/captures/w8-q2-raw/`; subscription generations ONLY, never USD.
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { writePng } from '../../gfx/png.mjs';
import { hexToRgb } from '../clean.mjs';
import { REPO_ROOT, generateCached, getBalance, pngFileToApiImage } from '../pixellab.mjs';
import { isMain } from '../../gfx/cli.mjs';

export const Q2_RAW_DIR = join(REPO_ROOT, 'agents/graphics-review/captures/w8-q2-raw');
const TOTAL_Q2_BUDGET = 450;
const MIN_LEFT = 50;

const PAL = JSON.parse(readFileSync(join(REPO_ROOT, 'assets/palettes/core_s5.json'), 'utf8'));
const K = PAL.shared.black;
const SEA = PAL.sea;              // 12: SH, D0-D3, D4, D5, H0-H2, F0, F1
const SN = PAL.ice.slice(0, 7);   // SN0..SN6
const BI = PAL.ice.slice(7, 15);  // BI0..BI7
const DK = PAL.fort.slice(0, 5);  // DK0..DK4 (solid dark arctic sea match)
const BN = PAL.fort.slice(5, 11); // BN0..BN5 (dark arctic steel deck)
const uniq = (a) => [...new Set(a)];

function writeRefs() {
  mkdirSync(Q2_RAW_DIR, { recursive: true });
  const makeTile = (fillHex, accents = []) => {
    const data = new Uint8Array(16 * 16 * 4);
    const fill = hexToRgb(fillHex);
    for (let i = 0; i < 256; i++) data.set([...fill, 255], i * 4);
    for (const [x, y, hex] of accents) data.set([...hexToRgb(hex), 255], (y * 16 + x) * 4);
    return { width: 16, height: 16, data };
  };
  // Calm cool arctic pack-ice snow top ref (SN5 body, subtle SN4/SN6 wind contour)
  writePng(join(Q2_RAW_DIR, 'q2_cs5_ref_snow16.png'), makeTile(SN[5], [
    [2, 4, SN[6]], [3, 4, SN[6]], [4, 4, SN[6]], [5, 4, SN[6]],
    [3, 5, SN[4]], [4, 5, SN[4]], [5, 5, SN[4]],
    [9, 11, SN[6]], [10, 11, SN[6]], [11, 11, SN[6]],
    [10, 12, SN[4]], [11, 12, SN[4]],
  ]));
  // Deep dark arctic woven ocean ref (D1 body, subtle D2/D0 diagonal weave)
  const seaAccents = [];
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
    const ph = (x + y * 2) & 7;
    if (ph === 0) seaAccents.push([x, y, SEA[3]]);
    else if (ph === 4) seaAccents.push([x, y, SEA[1]]);
  }
  writePng(join(Q2_RAW_DIR, 'q2_cs5_ref_sea16.png'), makeTile(SEA[2], seaAccents));
}

if (isMain(import.meta.url, { positionals: true })) { // body not indented, to keep blame on this one-off script
writeRefs();
const ref = (name) => pngFileToApiImage(join(Q2_RAW_DIR, name));

const TOP = 'pure orthographic top-down 90-degree overhead view, 16-bit arcade pixel art,';
const LM_TAIL = 'single key light from top-left, bold flat colour masses, crisp lit top-left faces and deep blue-black lower-right shadow faces, clean crisp pixel clusters, no dither, no text, no weapons, transparent background';

const wang = (key, lower, upper, transition, colors, seed, opts = {}) => ({
  cacheKey: `q2_cs5_wang_${key}`,
  endpoint: '/create-tileset',
  mode: 'tileset',
  cost: 15,
  body: {
    lower_description: lower,
    upper_description: upper,
    transition_description: transition,
    tile_size: { width: 16, height: 16 },
    mode: 'pro',
    view: 'high top-down',
    transition_size: opts.transition_size ?? 0.25,
    roundness: opts.roundness ?? 0.85,
    boundary_amplitude: opts.boundary_amplitude ?? 0.20,
    boundary_seed: seed % 97,
    ...(opts.lowerRef ? { lower_reference_image: ref(opts.lowerRef) } : {}),
    ...(opts.upperRef ? { upper_reference_image: ref(opts.upperRef) } : {}),
    target_palette: { colors: uniq(colors) },
    seed,
  },
});

const patch = (key, description, w, h, colors, seed, noBg = false) => ({
  cacheKey: `q2_cs5_${key}`,
  endpoint: '/generate-image-v2',
  mode: 'async-image',
  cost: 10,
  body: {
    description,
    image_size: { width: w, height: h },
    no_background: noBg,
    target_palette: { colors: uniq(colors), max_colors: 16 },
    seed,
  },
});

const JOBS = [
  // 4 Pro 16x16 Wang sets (60 gens)
  wang(
    'sea_floe',
    'top-down 16-bit arcade pixel art very dark arctic ocean water, deep midnight-navy cold sea with subtle dark diagonal wave weave',
    'top-down 16-bit arcade pixel art flat snow-covered arctic sea pack-ice floe plate, calm cool blue-white snow top with subtle wind glaze',
    'sharp fractured angular sea-ice floe slab edge over dark arctic water: solid crisp bright frost rim on top, thin 2-pixel blue-ice vertical edge bevel, and a hard black-navy shadow line cast directly onto the dark water to the lower-right',
    [K, ...SEA.slice(0, 6), ...SN, BI[3], BI[4], BI[5], BI[6]],
    8501,
    { lowerRef: 'q2_cs5_ref_sea16.png', upperRef: 'q2_cs5_ref_snow16.png', roundness: 0.55, boundary_amplitude: 0.16 },
  ),
  wang(
    'floe_ridge',
    'top-down 16-bit arcade pixel art calm snow-covered arctic pack-ice floe plate, flat pale cool blue-white snow surface',
    'top-down 16-bit arcade pixel art colliding pack-ice pressure ridge, jammed angular upturned ice blocks and fractured sapphire-blue ice shards with bright sunlit snow facets on top-left and deep cobalt-blue shadows on lower-right',
    'crushed blue-white ice rubble ridge rising sharply where two pack-ice plates jam together, casting a hard cobalt shadow onto the flat snow to the lower-right',
    [K, ...SN, ...BI],
    8502,
    { lowerRef: 'q2_cs5_ref_snow16.png', roundness: 0.75, boundary_amplitude: 0.24 },
  ),
  wang(
    'sea_berg',
    'top-down 16-bit arcade pixel art very dark arctic ocean water, deep midnight-navy cold sea with subtle dark diagonal wave weave',
    'top-down 16-bit arcade pixel art towering faceted arctic tabular iceberg plateau, bright sunlit snow-ice top slabs and crisp sapphire-blue crevasse steps',
    'sheer faceted glacier iceberg cliff rising straight out of dark arctic sea, bright frosted top-left rim, deep royal-sapphire vertical lower-right ice wall and a hard black shadow cast across the water',
    [K, ...SEA.slice(0, 6), ...SN, ...BI],
    8503,
    { lowerRef: 'q2_cs5_ref_sea16.png', roundness: 0.65, boundary_amplitude: 0.22 },
  ),
  wang(
    'bunker_snow',
    'top-down 16-bit arcade pixel art dark weathered arctic naval steel deck plates, dark gunmetal-slate bolted plates with subtle recessed panel seams',
    'top-down 16-bit arcade pixel art wind-packed arctic snowdrift piled over a polar sea-base dock, calm cool blue-white snow with crisp lit ridge',
    'thick wind-carved snow cornice banking across dark steel deck plates, casting a crisp dark shadow onto the steel to the lower-right',
    [K, ...BN, ...SN],
    8504,
    { upperRef: 'q2_cs5_ref_snow16.png', roundness: 1.0, boundary_amplitude: 0.20 },
  ),
  // 4 Seamless 64x64 organic material patches (40 gens)
  patch(
    'patch_floes_64',
    'seamless tileable top-down 16-bit arcade pixel art frozen arctic sea covered in jammed angular pack-ice floes of varied polygon sizes separated by narrow dark midnight-navy open-water leads, each floe has a calm pale snow top, thin sapphire blue-ice beveled edge, solid crisp bright rim and hard black shadow line on the dark water to the lower-right, bold flat colour clusters, no border',
    64, 64,
    [K, ...DK, ...SN.slice(2), BI[2], BI[4], BI[5], BI[6]],
    8511,
  ),
  patch(
    'patch_pressure_64',
    'seamless tileable top-down 16-bit arcade pixel art arctic sea pack-ice collision pressure ridges, jagged linear belts of upturned angular pale snow and bright sapphire-blue ice blocks jammed together, crisp top-left sunlit edges and bold deep cobalt lower-right cast shadows over calm pack-ice snow, flat clean pixel clusters, no border',
    64, 64,
    [K, ...SN, BI[1], BI[2], BI[3], BI[4], BI[5], BI[6]],
    8512,
  ),
  patch(
    'patch_snow_64',
    'seamless tileable top-down 16-bit arcade pixel art calm wind-swept arctic sea-ice snow top surface, broad smooth pale cool blue-white snow plates with gentle flat wind-scoured snow contours and faint shallow hairline frost cracks, calm minimal low-noise surface, flat pixel clusters, no border',
    64, 64,
    [...SN.slice(2), BI[5], BI[6]],
    8513,
  ),
  patch(
    'patch_iceberg_64',
    'seamless tileable top-down 16-bit arcade pixel art sculpted arctic glacier iceberg surface, large angular faceted blue-white ice terraces and deep sapphire vertical strata ledges, bold top-left lit snow crests and deep navy-sapphire lower-right cliff faces, clean flat colour masses, no border',
    64, 64,
    [K, ...SN.slice(1), ...BI],
    8514,
  ),
  // 2 Top-down Frozen Sea iceberg landmarks (20 gens)
  patch(
    'lm_iceberg_tabular',
    `${TOP} a dramatic sculpted tabular arctic iceberg floating in polar sea, large angular flat-topped faceted snow plateau on the upper-left lit side, stepped crystalline sapphire-blue vertical ice cliff walls and fractured ledges on the lower-right shaded side, natural sculpted polar ice formation`,
    56, 48,
    [K, ...SN, ...BI],
    8521,
    true,
  ),
  patch(
    'lm_iceberg_spire',
    `${TOP} a jagged angular arctic sea-ice pressure hummock and twin-peaked pyramidal iceberg ridge, sharp faceted bright sunlit cool-white ice ridges on the upper-left and deep royal-sapphire glacial ice cliff shadows on the lower-right, natural polar sea ice`,
    44, 44,
    [K, ...SN, ...BI],
    8522,
    true,
  ),
];

function totalQ2Spent() {
  const p = join(Q2_RAW_DIR, 'usage-ledger.jsonl');
  if (!existsSync(p)) return 0;
  let n = 0;
  for (const line of readFileSync(p, 'utf8').split('\n')) {
    if (!line.trim()) continue;
    const e = JSON.parse(line);
    if (e.usage?.type !== 'generations') throw new Error(`non-generation usage recorded for ${e.cacheKey}`);
    n += e.usage.generations ?? 0;
  }
  return n;
}

const only = process.argv.slice(2);
const todo = JOBS.filter((j) => (!only.length || only.includes(j.cacheKey)) && !existsSync(join(Q2_RAW_DIR, j.cacheKey, 'meta.json')));
const cost = todo.reduce((a, j) => a + j.cost, 0);
const spent = totalQ2Spent();
const bal = await getBalance();
const left = bal.subscription?.generations ?? 0;
console.log(`[q2 core_s5] q2 spent=${spent}/${TOTAL_Q2_BUDGET}, pending=${todo.length} (${cost} gens), sub left=${Math.floor(left)} (USD untouched)`);
if (spent + cost > TOTAL_Q2_BUDGET) throw new Error(`would exceed q2 budget (${spent}+${cost} > ${TOTAL_Q2_BUDGET})`);
if (left - cost <= MIN_LEFT) throw new Error(`subscription balance too low (${left} - ${cost} <= ${MIN_LEFT})`);

if (todo.length) {
  const res = await Promise.allSettled(todo.map(async (j) => {
    const meta = await generateCached({ cacheKey: j.cacheKey, endpoint: j.endpoint, body: j.body, mode: j.mode, rawDir: Q2_RAW_DIR });
    for (const u of meta.usage ?? []) if (u.type !== 'generations') throw new Error(`unexpected billing type ${u.type}`);
    return `${j.cacheKey}: ${meta.files.length} files`;
  }));
  for (const r of res) console.log(r.status === 'fulfilled' ? `  OK ${r.value}` : `  FAIL ${r.reason?.message}`);
}
const balAfter = await getBalance();
console.log(`[q2 core_s5] done; q2 spent=${totalQ2Spent()}/${TOTAL_Q2_BUDGET}; sub left=${Math.floor(balAfter.subscription?.generations ?? 0)}`);
}
