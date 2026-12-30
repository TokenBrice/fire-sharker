#!/usr/bin/env node
// Wave 8 (task q4): PixelLab asset generator for Core Sector 6 ("Sky Citadel Otakebi").
// Generates non-enemy tethered sky-barge / mooring-mast aerostats (dark steel & bronze, NOT cream/red enemy blimps),
// floating mooring mast towers for E-W sky tether lines, and varied asymmetric deck superstructure modules
// (gothic sky-bridge house, drydock gantry cradle, condenser vault) to replace repetitive deck modules.
// Cached under gitignored agents/graphics-review/captures/q4-raw/core_s6.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { REPO_ROOT, generateCached, getBalance } from '../pixellab.mjs';
import { Q4_RAW_ROOT, totalQ4Spent } from './classic_s10_q4_pixellab.mjs';
import { isMain } from '../../gfx/cli.mjs';

export const Q4_CS6_RAW = join(Q4_RAW_ROOT, 'core_s6');

const P = JSON.parse(readFileSync(join(REPO_ROOT, 'assets/palettes/core_s6.json'), 'utf8'));
const K = P.shared.black;
const SKY = P.sky.slice(0, 5);
const CLOUD = P.sky.slice(8, 14);
const STEEL = P.steel;
const BRASS = P.citadel.slice(0, 5);
const CRIMSON = P.citadel.slice(5, 9);
const AMBER = P.citadel.slice(9, 11);

const Q4_TOTAL_BUDGET = 250;
const MIN_SUBSCRIPTION_LEFT = 50;
const uniq = (a) => [...new Set(a)];

const LM = (subject) =>
  `pure orthographic top-down 90-degree flat overhead view, 16-bit arcade pixel art, ${subject}, single key light from top-left, bold flat colour masses with crisp top-left highlights and dark lower-right shadow sides, clean pixel clusters, no dither, no text, no guns or turrets, transparent background`;

const lmJob = (key, subject, w, h, colors, seed) => ({
  cacheKey: `q4_cs6_lm_${key}`,
  endpoint: '/generate-image-v2',
  mode: 'async-image',
  cost: 10,
  body: {
    description: LM(subject),
    image_size: { width: w, height: h },
    no_background: true,
    target_palette: { colors: uniq(colors), max_colors: 16 },
    seed,
  },
});

export const JOBS = [
  // 1. Tethered dark-slate & bronze cargo aerostat barge moored to a steel docking pylon (clearly static decoration, NOT red/cream enemy blimp!)
  lmJob(
    'moored_barge',
    'a small tethered dark slate-blue and weathered bronze ribbed cargo balloon barge anchored by heavy iron cables to a square dark gunmetal floating mooring dock platform beside it, flat top-down decorative sky harbour structure with bronze ballast crates, NO red fins, NO nose cone, clearly stationary moored cargo dock',
    56,
    60,
    [K, ...STEEL, ...BRASS, CLOUD[0], CLOUD[1], CLOUD[2]],
    6801,
  ),
  // 2. Floating sky-harbour mooring mast spire & beacon buoy (for E-W tether lines over clouds)
  lmJob(
    'mooring_mast',
    'a floating dark gunmetal steel and gilded brass aerial mooring mast tower platform seen straight from above, square braced iron frame with corner brass bollards, mooring dock ring and small warm amber navigation lamp, clearly inert static harbour architecture',
    44,
    44,
    [K, ...STEEL, ...BRASS, ...AMBER, CLOUD[0]],
    6802,
  ),
  // 3. Asymmetric gothic armoured bridge deckhouse module (replaces repetitive circular deck modules)
  lmJob(
    'sky_bridge_house',
    'a rectangular asymmetric dark gunmetal and brass sky-fortress bridge deckhouse building seen straight from above, stepped armoured slate roof with crimson imperial heraldic trim, brass skylight gallery windows and side ventilation ducts, straight horizontal and vertical walls, no circular turrets',
    52,
    64,
    [K, ...STEEL, ...BRASS, ...CRIMSON],
    6803,
  ),
  // 4. Rectangular armoured drydock repair gantry cradle (deck variety)
  lmJob(
    'drydock_cradle',
    'a rectangular dark gunmetal and brass sky-citadel repair bay gantry frame seen straight from above, twin parallel steel side walkways with crimson stripe accents spanning over a deep dark recessed structural maintenance bay with brass cross-beams',
    48,
    58,
    [K, ...STEEL, ...BRASS, ...CRIMSON.slice(0, 3)],
    6804,
  ),
  // 5. Heavy armoured steam-condenser vault hall (deck variety)
  lmJob(
    'condenser_vault',
    'a heavy rectangular ribbed dark gunmetal and bronze armoured boiler condenser hall seen straight from above, three parallel dark brass cooling pipes along a stepped steel roof with two warm amber pressure vents and bolted corner buttresses, clearly industrial architecture',
    48,
    54,
    [K, ...STEEL, ...BRASS, ...AMBER],
    6805,
  ),
];

if (isMain(import.meta.url, { positionals: true })) {
  const wanted = process.argv.slice(2);
  const list = wanted.length ? JOBS.filter((j) => wanted.includes(j.cacheKey)) : JOBS;
  for (const job of list) {
    if (existsSync(join(Q4_CS6_RAW, job.cacheKey, 'meta.json'))) {
      console.log(`CACHED ${job.cacheKey}`);
      continue;
    }
    const spent = totalQ4Spent();
    if (spent + job.cost > Q4_TOTAL_BUDGET) {
      throw new Error(`Budget exceeded: ${spent} + ${job.cost} > ${Q4_TOTAL_BUDGET}`);
    }
    const bal = await getBalance();
    const avail = Number(bal?.subscription?.generations ?? 0);
    console.log(`BALANCE before ${job.cacheKey}: sub=${avail}, q4_spent=${spent}/${Q4_TOTAL_BUDGET}`);
    if (avail - job.cost < MIN_SUBSCRIPTION_LEFT) {
      throw new Error(`Subscription balance too low (${avail}): stopping before USD credit`);
    }
    const res = await generateCached({ ...job, rawDir: Q4_CS6_RAW });
    for (const u of res.usage ?? []) {
      if (u.type !== 'generations') throw new Error(`Unexpected billing type ${u.type}`);
    }
    console.log(`DONE ${job.cacheKey}: ${res.files.length} files, q4_spent=${totalQ4Spent()}/${Q4_TOTAL_BUDGET}`);
  }
  console.log(`Total q4 generations spent: ${totalQ4Spent()} / ${Q4_TOTAL_BUDGET}`);
}
