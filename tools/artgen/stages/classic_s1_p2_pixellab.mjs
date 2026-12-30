#!/usr/bin/env node
// Wave 7 (p2) PixelLab batch generator for Classic Stage 1 & Classic Stage 6 organic terrain materials.
// Runs cached, budgeted PixelLab v2 Pro Wang tilesets & spire set-pieces (shared p2 budget <= 250 generations;
// never touches USD overflow; never regenerates cached keys).
// Usage: node tools/artgen/stages/classic_s1_p2_pixellab.mjs [cacheKey ...]
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { writePng } from '../../gfx/png.mjs';
import { DEFAULT_RAW_DIR, REPO_ROOT, generateCached, getBalance, pngFileToApiImage } from '../pixellab.mjs';
import { DESERT, HARDSTAND, PALETTE_JSON, ROCK, SHARED_BLACK } from './classic_s1_palette.mjs';
import { concrete, sand, tarmac, tileImage } from './classic_s1_tiles.mjs';
import { isMain } from '../../gfx/cli.mjs';

const P2_BUDGET = 250;
const MIN_LEFT = 20;

if (isMain(import.meta.url, { positionals: true })) { // body not indented, to keep blame on this one-off script
// Ensure S1 palette & reference tiles exist
writeFileSync(join(REPO_ROOT, 'assets/palettes/classic_s1.json'), `${JSON.stringify(PALETTE_JSON, null, 2)}\n`);
mkdirSync(DEFAULT_RAW_DIR, { recursive: true });
writePng(join(DEFAULT_RAW_DIR, 'k1_ref_sand16.png'), tileImage(sand(0)));
writePng(join(DEFAULT_RAW_DIR, 'k1_ref_tarmac16.png'), tileImage(tarmac(0)));
writePng(join(DEFAULT_RAW_DIR, 'k1_ref_concrete16.png'), tileImage(concrete(0)));

// Build S6 reference sand tile from current classic_s6.json palette
const S6_PAL = JSON.parse(readFileSync(join(REPO_ROOT, 'assets/palettes/classic_s6.json'), 'utf8'));
const hexRgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
{
  const img = { width: 16, height: 16, data: new Uint8Array(16 * 16 * 4) };
  const base = hexRgb(S6_PAL.sand[4]);
  const rip = hexRgb(S6_PAL.sand[3]);
  const lit = hexRgb(S6_PAL.sand[5]);
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
    let col = base;
    if ((y === 4 && x >= 3 && x <= 7) || (y === 12 && x >= 9 && x <= 13)) col = rip;
    else if ((y === 3 && x >= 4 && x <= 6) || (y === 11 && x >= 10 && x <= 12)) col = lit;
    img.data.set([...col, 255], (y * 16 + x) * 4);
  }
  writePng(join(DEFAULT_RAW_DIR, 'p2_s6_ref_sand16.png'), img);
}

const ref = (name) => pngFileToApiImage(join(DEFAULT_RAW_DIR, name));
const S1_SAND = [DESERT.SD2, DESERT.SD, DESERT.S0, DESERT.S1, DESERT.S2];
const S1_SAND_TXT = 'top-down 16-bit arcade pixel art warm golden desert sand, calm flat surface with sparse wind ripple dashes, no rocks';
const S6_SAND_TXT = 'top-down 16-bit arcade pixel art calm golden desert sand, flat warm ochre surface with subtle wind ripple lines, no stones';

const s1Ts = (key, cost, body) => ({
  cacheKey: `p2_s1_ts_${key}`,
  endpoint: '/create-tileset',
  mode: 'tileset',
  cost,
  body: {
    lower_description: S1_SAND_TXT,
    tile_size: { width: 16, height: 16 },
    mode: 'pro',
    view: 'high top-down',
    lower_reference_image: ref('k1_ref_sand16.png'),
    ...body,
  },
});

const s6Ts = (key, cost, body) => ({
  cacheKey: `p2_s6_ts_${key}`,
  endpoint: '/create-tileset',
  mode: 'tileset',
  cost,
  body: {
    lower_description: S6_SAND_TXT,
    tile_size: { width: 16, height: 16 },
    mode: 'pro',
    view: 'high top-down',
    lower_reference_image: ref('p2_s6_ref_sand16.png'),
    ...body,
  },
});

const JOBS = [
  // 1. S1: Dark volcanic basalt plateau with tall stratified cliff faces & deep lower-right shadows
  s1Ts('sand_basalt', 15, {
    upper_description: 'top-down 16-bit arcade pixel art dark volcanic basalt mesa plateau, weathered dark charcoal-slate fractured rock slabs, angular ledges, deep crevices, dark rock surface',
    transition_description: 'tall vertical stratified basalt cliff face dropping sharply to golden sand, crisp sunlit grey-brown rim on top-left edge, dark layered cliff face on south-east side, long deep black-plum shadow cast onto the sand to lower-right',
    transition_size: 0.25,
    step_slope: 0,
    roundness: 1,
    boundary_amplitude: 0.22,
    boundary_seed: 21,
    target_palette: { colors: [...new Set([SHARED_BLACK, ...S1_SAND, ROCK.B0, ROCK.B1, ROCK.B2, ROCK.B3, ROCK.B4])] },
    seed: 8101,
  }),
  // 2. S1: Stratified red-ochre sandstone cliff mesa with rubble skirt toe & deep lower-right shadow
  s1Ts('sand_strata', 15, {
    upper_description: 'top-down 16-bit arcade pixel art weathered terracotta sandstone mesa plateau, horizontal stratified rock layers, fractured ledges, dark weathered cracks',
    transition_description: 'tall stepped stratified sandstone cliff wall with rocky rubble skirt at base, bright ochre lip along top-left edge, deep rust-dark cliff bands on south-east side, long deep shadow cast onto sand to lower-right',
    transition_size: 0.25,
    step_slope: 0,
    roundness: 1,
    boundary_amplitude: 0.24,
    boundary_seed: 22,
    target_palette: { colors: [...new Set([SHARED_BLACK, ...S1_SAND, ROCK.R0, ROCK.R1, ROCK.R2, ROCK.R3, ROCK.R4, DESERT.G0, DESERT.G1])] },
    seed: 8102,
  }),
  // 3. S1: Organic desert rubble skirt & boulder talus (replaces Voronoi arrow cracked earth)
  s1Ts('sand_rubble', 15, {
    upper_description: 'top-down 16-bit arcade pixel art rugged desert boulder talus and broken stone rubble skirt, tumbled angular dark basalt and brown sandstone rocks packed in shadowed gravel, rich dark crevices between rocks, no mud cracks, no tiles',
    transition_description: 'scattered angular gravel stones and small boulders spilling irregularly from the rubble skirt onto golden sand with tiny lower-right shadows',
    transition_size: 0,
    roundness: 1,
    boundary_amplitude: 0.28,
    boundary_seed: 23,
    target_palette: { colors: [...new Set([SHARED_BLACK, ...S1_SAND, DESERT.C0, DESERT.C1, DESERT.C2, DESERT.G0, DESERT.G1, DESERT.G2, ROCK.B1, ROCK.B2])] },
    seed: 8103,
  }),
  // 4. S1: Incised dry desert wadi / erosion gully cutting across terrain
  s1Ts('sand_gully', 15, {
    upper_description: 'top-down 16-bit arcade pixel art deeply incised dry desert canyon gully and erosion wadi bed, dark packed brown-umber silt floor with scattered dark pebbles and shadowed water-carved ruts',
    transition_description: 'steep undercut desert bank dropping down into the dark dry gully, dark shadowed overhang on top-left bank, warm sunlit ochre rim on lower-right bank',
    transition_size: 0.25,
    roundness: 1,
    boundary_amplitude: 0.26,
    boundary_seed: 24,
    target_palette: { colors: [...new Set([SHARED_BLACK, ...S1_SAND, DESERT.G0, DESERT.G1, DESERT.G2, DESERT.G3, DESERT.D0, DESERT.D1])] },
    seed: 8104,
  }),
  // 5. S1: Organic desert scrub & dry brush clusters
  s1Ts('sand_scrub', 15, {
    upper_description: 'top-down 16-bit arcade pixel art dense irregular clumps of dark olive desert thorn scrub, gnarled dry bushes and weathered brush tufts over dark shadowed soil, strong lower-right bush shadows, natural organic clustering',
    transition_description: 'irregular sparse thorn bushes and tufts of dry grass scattered organically onto golden sand',
    transition_size: 0,
    roundness: 1,
    boundary_amplitude: 0.3,
    boundary_seed: 25,
    target_palette: { colors: [...new Set([SHARED_BLACK, ...S1_SAND, ROCK.V0, ROCK.V1, ROCK.V2, ROCK.V3, ROCK.V4])] },
    seed: 8105,
  }),
  // 6. S1: Basalt rock spires / pinnacles (64x64 top-down static formations, no background)
  {
    cacheKey: 'p2_s1_spires_v1',
    endpoint: '/generate-image-v2',
    mode: 'async-image',
    cost: 10,
    body: {
      description: 'pure orthographic top-down 90-degree overhead view, 16-bit arcade pixel art, a jagged desert rock spire pinnacle made of dark volcanic basalt and layered terracotta sandstone ledges, sharp sunlit top-left ridge crest, steep dark shadowed lower-right cliff face with rocky rubble skirt at base, single key light from top-left, crisp bold pixel clusters, no dither, no text, transparent background',
      image_size: { width: 48, height: 48 },
      no_background: true,
      target_palette: { colors: [...new Set([SHARED_BLACK, ROCK.B0, ROCK.B1, ROCK.B2, ROCK.B3, ROCK.B4, ROCK.R0, ROCK.R1, ROCK.R2, ROCK.R3, ROCK.R4, DESERT.G0, DESERT.G2])], max_colors: 14 },
      seed: 8201,
    },
  },
  // 7. S6: Dark basalt/ironstone desert reg rock field (replaces pale salt & deepens reg masses)
  s6Ts('sand_darkreg', 15, {
    upper_description: 'top-down 16-bit arcade pixel art dark weathered desert basalt and ironstone rock field, jagged dark umber and charcoal bedrock plates, fractured boulders with deep dark crevices and lower-right shadows, bold dark terrain mass',
    transition_description: 'craggy dark rock shelf edges and scattered dark basalt stones feathering into warm golden sand with hard lower-right shadows',
    transition_size: 0.25,
    roundness: 1,
    boundary_amplitude: 0.26,
    boundary_seed: 31,
    target_palette: { colors: [...new Set([S6_PAL.shared.black, ...S6_PAL.sand.slice(0, 6), ...S6_PAL.ground.slice(0, 4)])] },
    seed: 8301,
  }),
  // 8. S6: Sunken weathered ironstone shale / trench rubble basin (dark mass for open desert screens)
  s6Ts('sand_shale', 15, {
    upper_description: 'top-down 16-bit arcade pixel art sunken dark desert shale basin and ruined foundation hollow, dark cracked ironstone bedrock slabs, shadowed rubble fragments and deep crevices, dark weathered mass, never pale',
    transition_description: 'stepped eroded sand rim dropping into the dark shadowed shale hollow, crisp sunlit rim on lower-right, dark undercut shadow on upper-left',
    transition_size: 0.25,
    roundness: 1,
    boundary_amplitude: 0.25,
    boundary_seed: 32,
    target_palette: { colors: [...new Set([S6_PAL.shared.black, ...S6_PAL.sand.slice(0, 6), ...S6_PAL.sand.slice(8, 12), S6_PAL.ground[0], S6_PAL.ground[1]])] },
    seed: 8302,
  }),
];

function spentSoFar() {
  const p = join(DEFAULT_RAW_DIR, 'usage-ledger.jsonl');
  if (!existsSync(p)) return 0;
  let n = 0;
  for (const line of readFileSync(p, 'utf8').split('\n')) {
    if (!line.trim()) continue;
    const e = JSON.parse(line);
    if (!String(e.cacheKey).startsWith('p2_')) continue;
    if (e.usage?.type !== 'generations') throw new Error(`non-generation usage recorded for ${e.cacheKey}: stopping`);
    n += e.usage.generations ?? 0;
  }
  return n;
}

const only = process.argv.slice(2);
const todo = JOBS.filter((j) => (!only.length || only.includes(j.cacheKey)));
let reserved = spentSoFar();
const bal = await getBalance();
let left = bal.subscription?.generations ?? 0;
console.log(`p2 spent=${reserved}/${P2_BUDGET}; subscription left=${Math.floor(left)}; usd=${bal.credits?.usd}`);
if (left < MIN_LEFT) throw new Error(`subscription generations too low (${left})`);

const runs = [];
for (const job of todo) {
  if (existsSync(join(DEFAULT_RAW_DIR, job.cacheKey, 'meta.json'))) {
    console.log(`cached ${job.cacheKey}`);
    continue;
  }
  if (reserved + job.cost > P2_BUDGET) {
    console.log(`SKIP ${job.cacheKey}: would exceed p2 budget (${reserved}+${job.cost}>${P2_BUDGET})`);
    continue;
  }
  if (left - job.cost < MIN_LEFT) {
    console.log(`STOP ${job.cacheKey}: subscription would drop to ${left - job.cost}`);
    break;
  }
  reserved += job.cost;
  left -= job.cost;
  runs.push((async () => {
    const meta = await generateCached({ cacheKey: job.cacheKey, endpoint: job.endpoint, body: job.body, mode: job.mode });
    for (const u of meta.usage ?? []) if (u.type !== 'generations') throw new Error(`unexpected billing type ${u.type}`);
    console.log(`generated ${job.cacheKey}: ${meta.files.length} files, usage=${JSON.stringify(meta.usage)}`);
  })().catch((e) => console.log(`FAILED ${job.cacheKey}: ${e.message}`)));
}
await Promise.all(runs);
console.log(`p2 generations spent total: ${spentSoFar()}/${P2_BUDGET}`);
}
