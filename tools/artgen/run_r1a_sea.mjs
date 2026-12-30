// Task r1a PixelLab runs: deep-sea weave textures (sea candidate B) and wave-crest shapes (hybrid candidate C) for
// Classic Stage 2. Prompts describe original subject matter only; no reference images are sent.
//   node tools/artgen/run_r1a_sea.mjs [cacheKey ...]      (no args: every job below)
// Cached under the gitignored raw dir (never regenerated once cached). Hard budget: R1A_BUDGET generations, counted
// from usage-ledger entries whose cacheKey starts with `r1a_`; aborts before any call that could exceed it, when the
// subscription balance runs low, or if a response is billed in anything but generations.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DEFAULT_RAW_DIR, REPO_ROOT, generateCached, getBalance } from './pixellab.mjs';
import { isMain } from '../gfx/cli.mjs';

const R1A_BUDGET = 110;
const MIN_SUBSCRIPTION_LEFT = 40;
const s2 = JSON.parse(readFileSync(join(REPO_ROOT, 'assets/palettes/classic_s2.json'), 'utf8'));
const DEEP = s2.sea.slice(1, 7); // D0..D3, crest, glint

const sea = (key, description, seed, size = 64) => ({
  cacheKey: `r1a_${key}`,
  endpoint: '/generate-image-v2',
  mode: 'async-image',
  cost: 10,
  body: {
    description,
    image_size: { width: size, height: size },
    no_background: false,
    target_palette: { colors: DEEP },
    seed,
  },
});

const JOBS = [
  sea('sea_weave_v1', 'seamless tileable texture, pure orthographic top-down view of a deep dark open ocean surface in 16-bit arcade pixel art: the whole surface is a dense regular woven pattern of short parallel diagonal wave ripples running steeply from upper-left to lower-right, three close dark navy and teal tones, tiny light cyan crest ticks on some ripples, no foam, no objects, no horizon, even coverage', 4101),
  sea('sea_weave_v2', 'seamless tileable pixel art texture of calm deep sea water seen straight from above, overlapping diagonal ripple strokes like woven cloth, every stroke two pixels wide and five to eight pixels long, dark troughs between strokes, deep navy-teal colours with sparse small pale cyan highlights, uniform pattern edge to edge, no objects', 4102),
  sea('crest_shapes_v1', 'sprite sheet of small separate ocean wave crest highlights seen from directly above, pixel art, each crest a tiny curved sliver of pale cyan light on a dark navy background, many different small crest shapes of two to six pixels scattered evenly, no foam, no objects', 4103),
];

function spentSoFar() {
  const p = join(DEFAULT_RAW_DIR, 'usage-ledger.jsonl');
  if (!existsSync(p)) return 0;
  let n = 0;
  for (const line of readFileSync(p, 'utf8').split('\n')) {
    if (!line.trim()) continue;
    const e = JSON.parse(line);
    if (!String(e.cacheKey).startsWith('r1a_')) continue;
    if (e.usage?.type !== 'generations') throw new Error(`non-generation usage recorded for ${e.cacheKey}: stopping`);
    n += e.usage.generations ?? 0;
  }
  return n;
}

if (isMain(import.meta.url, { positionals: true })) {
  const only = process.argv.slice(2);
  for (const job of JOBS) {
    if (only.length && !only.includes(job.cacheKey)) continue;
    if (existsSync(join(DEFAULT_RAW_DIR, job.cacheKey, 'meta.json'))) {
      console.log(`cached ${job.cacheKey}`);
      continue;
    }
    const spent = spentSoFar();
    if (spent + job.cost > R1A_BUDGET) throw new Error(`budget: ${spent} spent, ${job.cacheKey} would exceed ${R1A_BUDGET}`);
    const bal = await getBalance();
    if (!(bal.subscription?.generations >= job.cost + MIN_SUBSCRIPTION_LEFT)) throw new Error('subscription balance too low: stopping before USD credit is touched');
    const meta = await generateCached({ cacheKey: job.cacheKey, endpoint: job.endpoint, body: job.body, mode: job.mode });
    for (const u of meta.usage ?? []) if (u.type !== 'generations') throw new Error(`unexpected billing type ${u.type}: stopping`);
    console.log(`generated ${job.cacheKey}: ${meta.files.length} files; r1a spent ${spentSoFar()}`);
  }
  console.log(`r1a generations spent: ${spentSoFar()}`);
}
