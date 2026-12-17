#!/usr/bin/env node
// Lane W2A — Core S1–S3 bespoke Boss Rig v2 parts & wrecks (PixelLab, native 1×).
//
// 18 sprites replace kitbashed / fractionally scaled rig pieces in the three Core boss packs:
//   core-s1-boss  brass dozer plow, spiked steel ram plow, ammo tender hull (+ wreck each)
//   core-s2-boss  detached stern pontoon (+ wreck), sheared stern bulkhead cap, bow torpedo-door assembly
//   core-s3-boss  slag tanker car, railgun flatcar, drone crane car (+ wreck each), live and snapped train coupler
// Sizes, anchors and tags live in each pack builder's `PL_PARTS` (tools/spritegen/buildCoreS{1,2,3}Boss.ts).
//
// Modes:
//   --generate [cacheKey ...]  Cached, strictly sequential PixelLab `/generate-image-v2` calls into the gitignored
//                              `agents/pixellab-upgrade/w2a/` (LANE_CAP 420 gens, estCost >= 15 per call,
//                              MIN_LEFT 50 subscription floor, every usage record must be `generations`), then
//                              writes 4× labelled candidate contact sheets under `agents/pixellab-upgrade/w2a/sheets/`.
//   --dry                      Print every job's request summary (zero API calls).
//   --sheets [cacheKey ...]    Rebuild the contact sheets from the raw cache (zero API calls).
//   --curate [id ...]          Clean the curated candidates (binary alpha, specks, trim, pack-palette snap, <= 16
//                              colours, selective SE outline, zero 8-neighbour orphans) into the committed 1× sources
//                              `assets/sprites/core-s{1,2,3}-boss/pl_sources/<id>.png`. Needs the raw cache only.
//   --build (default)          Offline deterministic rebuild from committed sources only (no API, no `agents/`):
//                              validates every `pl_sources/*.png`, then runs `buildCoreS{1,2,3}Boss.ts` and
//                              re-composites the committed NB3 overlays with `bosses/apply_nb3_boss.mjs`.
//   --check                    Rebuilds into the working tree, compares `sheet.png` + `manifest.json` byte-for-byte
//                              with the committed files, restores them, and exits non-zero on any drift.
//   --preview                  4× sprite strip + 3× in-context composites (new parts on the live NB3 hulls) under
//                              `agents/pixellab-upgrade/w2a/preview/`.

import { spawnSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { decodePng, encodePng, readPng, writePng } from '../gfx/png.mjs';
import { PL_PARTS as S1_PARTS } from '../spritegen/buildCoreS1Boss.ts';
import { PL_PARTS as S2_PARTS } from '../spritegen/buildCoreS2Boss.ts';
import { PL_PARTS as S3_PARTS } from '../spritegen/buildCoreS3Boss.ts';

const REPO_ROOT = resolve(fileURLToPath(new URL('.', import.meta.url)), '..', '..');
export const RAW_DIR = join(REPO_ROOT, 'agents', 'pixellab-upgrade', 'w2a');
const SHEETS_DIR = join(RAW_DIR, 'sheets');
const PREVIEW_DIR = join(RAW_DIR, 'preview');
export const LANE_CAP = 420;
const MIN_LEFT = 50;
const EST_COST = 15;
const OUTLINE = '#0b0d1a';

const UNITS = JSON.parse(readFileSync(join(REPO_ROOT, 'assets/palettes/units.json'), 'utf8'));
const UNITS_HEX = new Set([UNITS.shared.outline.toLowerCase()]);
for (const v of Object.values(UNITS)) if (Array.isArray(v)) for (const c of v) UNITS_HEX.add(c.toLowerCase());

// ── Packs ─────────────────────────────────────────────────────────────────────────────────────────────────────────

const PACKS = [
  { n: 1, name: 'core-s1-boss', builder: 'tools/spritegen/buildCoreS1Boss.ts', parts: S1_PARTS, hull: 'v8b_s1_hull', bg: [64, 98, 58] },
  { n: 2, name: 'core-s2-boss', builder: 'tools/spritegen/buildCoreS2Boss.ts', parts: S2_PARTS, hull: 'v8b_cs2_hull', bg: [18, 52, 84] },
  { n: 3, name: 'core-s3-boss', builder: 'tools/spritegen/buildCoreS3Boss.ts', parts: S3_PARTS, hull: 'v8b_cs3_hull', bg: [54, 44, 38] },
];
const packDir = (p) => join(REPO_ROOT, 'assets', 'sprites', p.name);
const srcDir = (p) => join(packDir(p), 'pl_sources');
const partById = new Map(PACKS.flatMap((p) => p.parts.map((s) => [s.id, { pack: p, spec: s }])));

const hex = (r, g, b) => `#${((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1)}`;
const rgbOf = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];

/**
 * The pack's machine palette: every opaque colour of its committed machine sprites (not fx / hulk / shadow, and not
 * the new W2A parts themselves), restricted to `units.json`. New parts snap into it, so the pack's machine colour
 * count never grows.
 */
function packPalette(p) {
  const manifest = JSON.parse(readFileSync(join(packDir(p), 'manifest.json'), 'utf8'));
  const sheet = readPng(join(packDir(p), manifest.image));
  const own = new Set(p.parts.map((s) => s.id));
  const set = new Set();
  for (const e of manifest.sprites) {
    if (own.has(e.id) || e.tags.some((t) => t === 'fx' || t === 'hulk' || t === 'shadow')) continue;
    for (let y = 0; y < e.h; y++) for (let x = 0; x < e.w; x++) {
      const o = ((e.y + y) * sheet.width + e.x + x) * 4;
      if (sheet.data[o + 3] < 128) continue;
      set.add(hex(sheet.data[o], sheet.data[o + 1], sheet.data[o + 2]));
    }
  }
  return [...set].filter((c) => UNITS_HEX.has(c)).sort();
}

// ── PixelLab jobs ─────────────────────────────────────────────────────────────────────────────────────────────────

const TOP = 'pure orthographic top-down 90-degree overhead view, camera pointing straight down, 16-bit Toaplan / Raiden arcade shoot-em-up boss part pixel art,';
const TAIL = 'crisp hard-edged pixel clusters, no anti-aliasing, no dither, single key light from the top-left with bright lit north-west bevels and dark south-east edges, selective dark outline, no text, no ground shadow, no drop shadow, isolated on a transparent background';
const WRECK = 'battle-destroyed wreck of it: torn and buckled armour plates, scorched black soot burns, glowing orange-hot rents and shell holes, snapped struts and loose debris, still the same overall outline and size';

/** One job per part (plus optional rerolls); `cost` is the pre-call guard (actual spend comes from the ledger). */
const JOBS = [];
const job = (id, key, seed, subject, { wreck = false, extra = '', size = null } = {}) => {
  const { pack, spec: base } = partById.get(id);
  const spec = size ? { ...base, w: size[0], h: size[1] } : base;
  JOBS.push({
    id, cacheKey: key, cost: Math.max(EST_COST, Math.max(spec.w, spec.h) > 80 ? 30 : EST_COST),
    body: () => {
      const pal = packPalette(pack);
      return {
        description: `${TOP} ${subject}${wreck ? `, ${WRECK}` : ''}${extra ? `, ${extra}` : ''}, ${TAIL}`,
        image_size: { width: spec.w, height: spec.h },
        no_background: true,
        target_palette: { colors: pal, max_colors: 16 },
        seed,
      };
    },
  });
};

// Core S1 — Iron Colossus plow tractor (dark gunmetal, red oxide, brass/hazard gold), blades face SOUTH.
const S1_BRASS = 'a wide heavy brass bulldozer plow blade assembly of a tracked land battleship, the blade faces straight down toward the bottom of the image: a broad slightly curved polished brass-gold dozer blade spanning the full width along the bottom with a hardened dark steel cutting lip and vertical bolted rib plates, two dark gunmetal hydraulic push arms and a gunmetal hinge frame behind it at the top, small yellow and black hazard chevrons, much wider than tall';
const S1_RAM = 'a spiked steel battering-ram plow of a tracked land battleship, pointing straight down toward the bottom of the image: a V-shaped wedge of pale polished steel armour plates converging to one large sharp spearhead spike at the bottom tip, a row of short sharp steel spikes along both leading edges, dark gunmetal and red-oxide mounting frame with rivets across the top';
const S1_TENDER = 'a compact armoured tracked ammunition tender trailer seen from directly above, oriented horizontally and driving to the right: two dark steel caterpillar track belts along its top and bottom long sides, a red-oxide armoured hull deck between them carrying open ammunition hopper bins full of brass shells and a gunmetal fuel drum cradle, a towing hitch at the right end, small yellow and black hazard stripes, wider than tall';
job('v8b_s1_plow_brass', 'w2a_s1_plow_brass', 21101, S1_BRASS);
job('v8b_s1_plow_brass_wreck', 'w2a_s1_plow_brass_wreck', 21102, S1_BRASS, { wreck: true });
job('v8b_s1_plow_ram', 'w2a_s1_plow_ram', 21103, S1_RAM);
job('v8b_s1_plow_ram_wreck', 'w2a_s1_plow_ram_wreck', 21104, S1_RAM, { wreck: true });
job('v8b_s1_tender', 'w2a_s1_tender', 21105, S1_TENDER);
job('v8b_s1_tender_wreck', 'w2a_s1_tender_wreck', 21106, S1_TENDER, { wreck: true, extra: 'one track belt thrown off' });

// Core S2 — Azure Dreadnought sea fortress (pale steel deck, navy armour, red boot-topping).
const S2_STERN = 'the detached armoured stern section of a grey steel battleship floating on the sea, seen from directly above: a wide flat pale grey-blue steel deck with navy-blue armoured side plating and a thin red boot-topping stripe along the waterline, two empty launcher pads and two round turret barbette rings on its deck, a rounded transom edge along the top, a straight jagged torn-off bulkhead edge along the bottom showing ribs, much wider than tall';
job('v8b_cs2_stern', 'w2a_s2_stern', 22101, S2_STERN);
job('v8b_cs2_stern_wreck', 'w2a_s2_stern_wreck', 22102, S2_STERN, { wreck: true, extra: 'burning, half flooded, deck awash' });
job('v8b_cs2_bulkhead', 'w2a_s2_bulkhead', 22103, 'a long horizontal sheared steel bulkhead cap where a battleship hull was torn in two, seen from directly above: a thick riveted pale grey steel armour plate band with navy-blue framing, a jagged torn-off top edge with bent ribs and glowing orange-hot cut lines, red primer showing through, much wider than tall');
job('v8b_cs2_bow_doors', 'w2a_s2_bow_doors', 22104, 'a compact armoured torpedo-tube door assembly set into a battleship deck, seen from directly above: a dark navy steel frame holding three round torpedo tube hatches side by side with pale steel clamshell doors, red warning stripes and hinges, wider than tall');

// Core S3 — foundry rail fortress (near-black iron, rust, brass, canvas cream, molten amber). Cars run left/right.
const S3_SLAG = 'a heavy armoured foundry railway slag tanker car seen from directly above, oriented horizontally: a long dark cast-iron rail chassis with a round riveted rust-brown slag ladle tank in the middle whose open top glows molten orange, brass bands, buffer beams and couplers at both short ends, much wider than tall';
const S3_RAIL = 'a long armoured railway flatcar seen from directly above, oriented horizontally: a dark iron chassis deck carrying a heavy capacitor bank with copper-brass coils and cable conduits, a round empty turret mounting ring in the middle, cream canvas covers, buffer beams and couplers at both short ends, much wider than tall';
const S3_CRANE = 'an armoured railway crane car seen from directly above, oriented horizontally: a dark iron chassis with a folded brass-yellow crane boom lying along its length ending in a hook, winch drums, a small square drone launch pad with hazard markings, buffer beams and couplers at both short ends, much wider than tall';
const S3_COUPLER = 'a heavy armoured railway knuckle coupler and drawbar link between two train cars, seen from directly above and oriented horizontally: dark iron drawbar with two brass knuckle heads locked together in the middle and a glowing orange electrical spark between them';
job('v8b_cs3_car_slag', 'w2a_s3_car_slag', 23101, S3_SLAG);
job('v8b_cs3_car_slag_wreck', 'w2a_s3_car_slag_wreck', 23102, S3_SLAG, { wreck: true, extra: 'ladle cracked and spilling cooling slag' });
job('v8b_cs3_car_rail', 'w2a_s3_car_rail', 23103, S3_RAIL);
job('v8b_cs3_car_rail_wreck', 'w2a_s3_car_rail_wreck', 23104, S3_RAIL, { wreck: true });
job('v8b_cs3_car_crane', 'w2a_s3_car_crane', 23105, S3_CRANE);
job('v8b_cs3_car_crane_wreck', 'w2a_s3_car_crane_wreck', 23106, S3_CRANE, { wreck: true, extra: 'crane boom snapped' });
job('v8b_cs3_coupler', 'w2a_s3_coupler', 23107, S3_COUPLER);
job('v8b_cs3_coupler_snapped', 'w2a_s3_coupler_snapped', 23108, 'a snapped broken heavy railway knuckle coupler seen from directly above, oriented horizontally: a dark iron drawbar torn in two with a bent brass knuckle head and a jagged glowing orange-hot fracture at the broken end, small loose bolts');

// Rerolls (after inspecting the first contact sheets).
// The first brass wreck batch drifted to red-oxide hazard-chevron blades that no longer match the brass dozer.
job('v8b_s1_plow_brass_wreck', 'w2a_s1_plow_brass_wreck_r2', 21112, 'a wide heavy brass bulldozer plow blade of a tracked land battleship, the blade faces straight down toward the bottom of the image, battle-wrecked: the broad flat polished brass-gold dozer blade (still mostly bright brass-gold metal, no red paint, no stripes) is bent and buckled with a torn jagged lower edge, black soot scorch patches, two glowing orange-hot shell holes, one snapped dark gunmetal hydraulic push arm and a dented dark gunmetal hinge frame behind it at the top, much wider than tall');
// The first stern-wreck batch drew whole ships; lock the torn-off section's outline instead.
job('v8b_cs2_stern_wreck', 'w2a_s2_stern_wreck_r2', 22112, 'a torn-off rectangular armoured deck section of a grey steel warship floating flat on the sea, seen from directly above, NOT a whole ship: a wide flat pale grey-blue steel deck slab with slightly chamfered top corners and a straight top edge, a straight jagged torn-off bottom edge with bent ribs hanging out, two smashed empty round turret barbette rings side by side in the middle, battle-destroyed: blackened soot scorch patches, holed and buckled plates, small orange fires and glowing hot rents, dark sea water washing over the lower half of the deck, much wider than tall');
// The first bulkhead batch (88x18) came back as hard-cropped strips; ask for one isolated cap plate.
job('v8b_cs2_bulkhead', 'w2a_s2_bulkhead_r2', 22113, 'one single isolated long horizontal armoured bulkhead cap plate, a separate object fully surrounded by transparent background on all four sides with rounded ends, seen from directly above: a thick pale grey steel plate band with navy-blue riveted framing and a row of bolts, its top edge jagged and torn with bent rib stubs, glowing orange-hot cut lines and red primer showing along the tear, much wider than tall', { size: [88, 24] });

// ── Curated picks (filled in after inspecting the contact sheets) ─────────────────────────────────────────────────
/** id -> { key: cacheKey, index: raw candidate, speck?: min island px (6), outline?: SE outline (true), rim?: NW rim light } */
export const CURATED = {
  v8b_s1_plow_brass: { key: 'w2a_s1_plow_brass', index: 19 },
  v8b_s1_plow_brass_wreck: { key: 'w2a_s1_plow_brass_wreck_r2', index: 45 },
  v8b_s1_plow_ram: { key: 'w2a_s1_plow_ram', index: 10 },
  v8b_s1_plow_ram_wreck: { key: 'w2a_s1_plow_ram_wreck', index: 20 },
  v8b_s1_tender: { key: 'w2a_s1_tender', index: 1, rim: true },
  v8b_s1_tender_wreck: { key: 'w2a_s1_tender_wreck', index: 7 },
  v8b_cs2_stern: { key: 'w2a_s2_stern', index: 4 },
  v8b_cs2_stern_wreck: { key: 'w2a_s2_stern_wreck_r2', index: 3 },
  v8b_cs2_bulkhead: { key: 'w2a_s2_bulkhead_r2', index: 2, rim: true },
  v8b_cs2_bow_doors: { key: 'w2a_s2_bow_doors', index: 60, rim: true },
  v8b_cs3_car_slag: { key: 'w2a_s3_car_slag', index: 22 },
  v8b_cs3_car_slag_wreck: { key: 'w2a_s3_car_slag_wreck', index: 36 },
  v8b_cs3_car_rail: { key: 'w2a_s3_car_rail', index: 8 },
  v8b_cs3_car_rail_wreck: { key: 'w2a_s3_car_rail_wreck', index: 12 },
  v8b_cs3_car_crane: { key: 'w2a_s3_car_crane', index: 3, rim: true },
  v8b_cs3_car_crane_wreck: { key: 'w2a_s3_car_crane_wreck', index: 34 },
  v8b_cs3_coupler: { key: 'w2a_s3_coupler', index: 26 },
  v8b_cs3_coupler_snapped: { key: 'w2a_s3_coupler_snapped', index: 2 },
};

// ── Budget & API safety ───────────────────────────────────────────────────────────────────────────────────────────

const ledgerPath = () => join(RAW_DIR, 'usage-ledger.jsonl');
function laneSpent() {
  if (!existsSync(ledgerPath())) return 0;
  let total = 0;
  for (const line of readFileSync(ledgerPath(), 'utf8').split('\n')) {
    if (!line.trim()) continue;
    const e = JSON.parse(line);
    if (e.usage?.type !== 'generations') throw new Error(`ABORT: non-generation usage on ${e.cacheKey}: ${JSON.stringify(e.usage)}`);
    total += Number(e.usage.generations ?? 0);
  }
  return total;
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * Loads the shared client (`./pixellab.mjs`, unchanged on disk) with its own `apiFetch` / `pollBackgroundJob`
 * additionally exported through an in-memory module load hook (credentials stay inside the client). Jobs are then
 * POSTed with their `background_job_id` persisted to `<cacheKey>/job.json` before polling, so a job that outlives the
 * client's fixed 300 s poll, or a killed process, is resumed by id (GET only) instead of being re-submitted and paid
 * twice.
 */
async function loadApi() {
  const { registerHooks } = await import('node:module');
  const target = new URL('./pixellab.mjs', import.meta.url).href;
  registerHooks({
    load(url, context, nextLoad) {
      const r = nextLoad(url, context);
      if (url !== target) return r;
      return { ...r, source: `${String(r.source)}\nexport { apiFetch as __w2aApiFetch, pollBackgroundJob as __w2aPollBackgroundJob };\n` };
    },
  });
  return import('./pixellab.mjs');
}

/** Resumes a timed-out `/generate-image-v2` job: long poll, ledger the usage, save candidates + meta like the client. */
async function recoverJob(api, j, jobId) {
  console.log(`    -> polling background job ${jobId} for ${j.cacheKey} (up to 25 min)`);
  const job = await api.__w2aPollBackgroundJob(jobId, { intervalMs: 5000, timeoutMs: 25 * 60 * 1000 });
  const dir = join(RAW_DIR, j.cacheKey);
  const usage = job.usage ? [job.usage] : [];
  for (const u of usage) {
    appendFileSync(ledgerPath(), `${JSON.stringify({ ts: new Date().toISOString(), cacheKey: j.cacheKey, endpoint: '/generate-image-v2:job', usage: u })}\n`);
    if (u.type !== 'generations') throw new Error(`ABORT: usage type ${u.type} on ${j.cacheKey}`);
  }
  const images = job.last_response?.images;
  if (!Array.isArray(images)) throw new Error(`ABORT: unexpected resumed job response on ${j.cacheKey}`);
  const files = [];
  for (let i = 0; i < images.length; i++) {
    const item = images[i];
    const p = join(dir, `raw_${i}.png`);
    const b64 = typeof item === 'string' ? (item.startsWith('http') ? null : item) : item?.base64;
    const url = typeof item === 'string' ? (item.startsWith('http') ? item : null) : item?.url;
    if (b64) writeFileSync(p, Buffer.from(b64.includes(',') ? b64.split(',').pop() : b64, 'base64'));
    else if (url) {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`download failed (${res.status}) for ${j.cacheKey}#${i}`);
      writeFileSync(p, Buffer.from(await res.arrayBuffer()));
    } else continue;
    files.push(p);
  }
  const meta = { cacheKey: j.cacheKey, endpoint: '/generate-image-v2', mode: 'async-image', createdAt: new Date().toISOString(), usage, files, jobId };
  writeFileSync(join(dir, 'meta.json'), JSON.stringify(meta, null, 2));
  return meta;
}

async function runJob(j, api) {
  const dir = join(RAW_DIR, j.cacheKey);
  const metaPath = join(dir, 'meta.json');
  const jobPath = join(dir, 'job.json');
  if (existsSync(metaPath)) {
    console.log(`  [cache] ${j.cacheKey}`);
    return JSON.parse(readFileSync(metaPath, 'utf8'));
  }
  if (existsSync(jobPath)) {
    // A previous run POSTed this job (and may have been billed) but died before saving it: resume, never re-POST.
    const meta = await recoverJob(api, j, JSON.parse(readFileSync(jobPath, 'utf8')).jobId);
    console.log(`    -> ${meta.files.length} candidates (resumed), usage ${JSON.stringify(meta.usage)} | lane ${laneSpent()}/${LANE_CAP}`);
    return meta;
  }
  for (let attempt = 0; attempt <= 4; attempt++) {
    const spent = laneSpent();
    if (spent + j.cost > LANE_CAP) throw new Error(`ABORT: lane cap (${spent} + ${j.cost} > ${LANE_CAP}) before ${j.cacheKey}`);
    const bal = await api.getBalance();
    const left = Number(bal.subscription?.generations ?? 0);
    const usd = bal.credits?.usd;
    if (!(left >= j.cost + MIN_LEFT)) throw new Error(`ABORT: subscription ${left} < ${j.cost} + ${MIN_LEFT} before ${j.cacheKey}`);
    if (api.usd0 !== undefined && usd !== api.usd0) throw new Error(`ABORT: USD credit changed (${api.usd0} -> ${usd})`);
    console.log(`  [gen] ${j.cacheKey} (guard ${j.cost}) | lane ${spent}/${LANE_CAP} | sub ${left.toFixed(1)} | usd ${usd}`);
    try {
      let meta;
      if (api.__w2aApiFetch) {
        const body = j.body();
        mkdirSync(dir, { recursive: true });
        writeFileSync(join(dir, 'request.json'), JSON.stringify({ endpoint: '/generate-image-v2', body }, null, 2));
        const initial = await api.__w2aApiFetch('/generate-image-v2', { method: 'POST', body });
        if (initial?.usage) {
          appendFileSync(ledgerPath(), `${JSON.stringify({ ts: new Date().toISOString(), cacheKey: j.cacheKey, endpoint: '/generate-image-v2', usage: initial.usage })}\n`);
          if (initial.usage.type !== 'generations') throw new Error(`ABORT: usage type ${initial.usage.type} on ${j.cacheKey}`);
        }
        if (!initial?.background_job_id) throw new Error(`ABORT: no background_job_id for ${j.cacheKey}`);
        writeFileSync(jobPath, JSON.stringify({ jobId: initial.background_job_id, postedAt: new Date().toISOString() }, null, 2));
        meta = await recoverJob(api, j, initial.background_job_id);
      } else {
        meta = await api.generateCached({ cacheKey: j.cacheKey, endpoint: '/generate-image-v2', mode: 'async-image', body: j.body(), rawDir: RAW_DIR });
      }
      for (const u of meta.usage ?? []) if (u.type !== 'generations') throw new Error(`ABORT: usage type ${u.type} on ${j.cacheKey}`);
      console.log(`    -> ${meta.files?.length ?? 0} candidates, usage ${JSON.stringify(meta.usage)} | lane ${laneSpent()}/${LANE_CAP}`);
      return meta;
    } catch (err) {
      const timedOut = String(err?.message).match(/background job (\S+) timed out/);
      if (timedOut && api.__w2aPollBackgroundJob) {
        const meta = await recoverJob(api, j, timedOut[1]);
        console.log(`    -> ${meta.files.length} candidates (resumed), usage ${JSON.stringify(meta.usage)} | lane ${laneSpent()}/${LANE_CAP}`);
        return meta;
      }
      const status = err?.status ?? 0;
      const retryable = status === 429 || (status >= 500 && status < 600);
      if (retryable && attempt < 4) {
        const ms = 4000 * 2 ** attempt;
        console.log(`    -> HTTP ${status}, retry ${attempt + 1}/4 in ${ms} ms`);
        await sleep(ms);
        continue;
      }
      throw err;
    }
  }
  throw new Error(`unreachable: ${j.cacheKey}`);
}

// ── Raster helpers ────────────────────────────────────────────────────────────────────────────────────────────────

const blank = (w, h) => ({ width: w, height: h, data: new Uint8Array(w * h * 4) });
function fill(img, x0, y0, w, h, rgb) {
  for (let y = Math.max(0, y0); y < Math.min(img.height, y0 + h); y++) {
    for (let x = Math.max(0, x0); x < Math.min(img.width, x0 + w); x++) img.data.set([...rgb, 255], (y * img.width + x) * 4);
  }
}
/** Alpha-over blit of `src` scaled by integer `k` with its top-left at (ox, oy). */
function blitK(dst, src, ox, oy, k = 1, sx0 = 0, sy0 = 0, sw = src.width, sh = src.height) {
  for (let y = 0; y < sh * k; y++) for (let x = 0; x < sw * k; x++) {
    const s = ((sy0 + Math.floor(y / k)) * src.width + sx0 + Math.floor(x / k)) * 4;
    if (src.data[s + 3] < 128) continue;
    const X = ox + x, Y = oy + y;
    if (X < 0 || Y < 0 || X >= dst.width || Y >= dst.height) continue;
    dst.data.set([src.data[s], src.data[s + 1], src.data[s + 2], 255], (Y * dst.width + X) * 4);
  }
}
const FONT = {
  0: ['111', '101', '101', '101', '111'], 1: ['010', '110', '010', '010', '111'], 2: ['111', '001', '111', '100', '111'],
  3: ['111', '001', '111', '001', '111'], 4: ['101', '101', '111', '001', '001'], 5: ['111', '100', '111', '001', '111'],
  6: ['111', '100', '111', '101', '111'], 7: ['111', '001', '010', '010', '010'], 8: ['111', '101', '111', '101', '111'],
  9: ['111', '101', '111', '001', '111'],
};
function label(img, text, x, y, k = 2, rgb = [255, 255, 255]) {
  let cx = x;
  for (const ch of String(text)) {
    const g = FONT[ch];
    if (g) for (let r = 0; r < 5; r++) for (let c = 0; c < 3; c++) if (g[r][c] === '1') fill(img, cx + c * k, y + r * k, k, k, rgb);
    cx += 4 * k;
  }
}

/** 4× labelled grid of a job's candidates over the pack background. */
function contactSheet(j) {
  const metaPath = join(RAW_DIR, j.cacheKey, 'meta.json');
  if (!existsSync(metaPath)) return null;
  const meta = JSON.parse(readFileSync(metaPath, 'utf8'));
  const files = (meta.files ?? []).map((f) => join(RAW_DIR, j.cacheKey, f.split('/').pop()));
  if (!files.length) return null;
  const { pack } = partById.get(j.id);
  const imgs = files.map((f) => readPng(f));
  const K = 4;
  const cw = Math.max(...imgs.map((i) => i.width)) * K + 8, ch = Math.max(...imgs.map((i) => i.height)) * K + 20;
  const cols = Math.min(imgs.length, Math.max(2, Math.floor(1600 / cw)));
  const rows = Math.ceil(imgs.length / cols);
  const out = blank(cols * cw, rows * ch);
  fill(out, 0, 0, out.width, out.height, pack.bg);
  imgs.forEach((im, i) => {
    const x = (i % cols) * cw, y = Math.floor(i / cols) * ch;
    fill(out, x, y, cw - 2, 14, [16, 16, 24]);
    label(out, i, x + 3, y + 2);
    blitK(out, im, x + 4, y + 16, K);
  });
  mkdirSync(SHEETS_DIR, { recursive: true });
  const p = join(SHEETS_DIR, `${j.cacheKey}_4x.png`);
  writePng(p, out);
  return p;
}

// ── Curation: deterministic clean-up into the committed 1× sources ────────────────────────────────────────────────

function srgbToLinear(c) {
  const v = c / 255;
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
}
function oklab([r, g, b]) {
  const R = srgbToLinear(r), G = srgbToLinear(g), B = srgbToLinear(b);
  const l = Math.cbrt(0.4122214708 * R + 0.5363325363 * G + 0.0514459929 * B);
  const m = Math.cbrt(0.2119034982 * R + 0.6806995451 * G + 0.1073969566 * B);
  const s = Math.cbrt(0.0883024619 * R + 0.2817188376 * G + 0.6299787005 * B);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
}
const dist2 = (a, b) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;
const valueOf = (h) => Math.max(...rgbOf(h)) / 255;
const N8 = [[-1, -1], [0, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [0, 1], [1, 1]];

/** Indexed working image: `c[i]` palette hex or null (transparent). */
function toIndexed(img) {
  const c = new Array(img.width * img.height).fill(null);
  for (let i = 0; i < c.length; i++) {
    if (img.data[i * 4 + 3] >= 128) c[i] = hex(img.data[i * 4], img.data[i * 4 + 1], img.data[i * 4 + 2]);
  }
  return { w: img.width, h: img.height, c };
}
function fromIndexed(ix) {
  const img = blank(ix.w, ix.h);
  ix.c.forEach((h, i) => { if (h) img.data.set([...rgbOf(h), 255], i * 4); });
  return img;
}
const at = (ix, x, y) => (x < 0 || y < 0 || x >= ix.w || y >= ix.h ? null : ix.c[y * ix.w + x]);

/** Drop 8-connected opaque islands smaller than `min` px (generator specks). */
function dropSpecks(ix, min) {
  const seen = new Uint8Array(ix.c.length);
  for (let i = 0; i < ix.c.length; i++) {
    if (!ix.c[i] || seen[i]) continue;
    const comp = [i];
    seen[i] = 1;
    for (let k = 0; k < comp.length; k++) {
      const x = comp[k] % ix.w, y = Math.floor(comp[k] / ix.w);
      for (const [dx, dy] of N8) {
        const X = x + dx, Y = y + dy;
        if (X < 0 || Y < 0 || X >= ix.w || Y >= ix.h) continue;
        const j = Y * ix.w + X;
        if (ix.c[j] && !seen[j]) { seen[j] = 1; comp.push(j); }
      }
    }
    if (comp.length < min) for (const j of comp) ix.c[j] = null;
  }
}
/** Trim to the opaque bbox and centre in a w × h frame (throws if it does not fit). */
function trimCentre(ix, w, h, id) {
  let x0 = ix.w, y0 = ix.h, x1 = -1, y1 = -1;
  for (let y = 0; y < ix.h; y++) for (let x = 0; x < ix.w; x++) if (at(ix, x, y)) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  const bw = x1 - x0 + 1, bh = y1 - y0 + 1;
  if (bw > w || bh > h) throw new Error(`${id}: trimmed ${bw}x${bh} exceeds ${w}x${h}`);
  const ox = Math.floor((w - bw) / 2), oy = Math.floor((h - bh) / 2);
  const out = { w, h, c: new Array(w * h).fill(null) };
  for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) out.c[(oy + y) * w + ox + x] = at(ix, x0 + x, y0 + y);
  return out;
}
/** Snap to the nearest pack colour (OKLab), then merge the rarest colours until <= maxColours remain. */
function snapPalette(ix, palette, maxColours) {
  const lab = new Map(palette.map((h) => [h, oklab(rgbOf(h))]));
  const nearest = (h, pool) => {
    const L = oklab(rgbOf(h));
    let best = null, bd = Infinity;
    for (const p of pool) { const d = dist2(L, lab.get(p)); if (d < bd || (d === bd && p < best)) { bd = d; best = p; } }
    return best;
  };
  const cache = new Map();
  ix.c = ix.c.map((h) => { if (!h) return null; if (!cache.has(h)) cache.set(h, nearest(h, palette)); return cache.get(h); });
  for (;;) {
    const count = new Map();
    for (const h of ix.c) if (h) count.set(h, (count.get(h) ?? 0) + 1);
    if (count.size <= maxColours) return;
    const [rare] = [...count.entries()].sort((a, b) => a[1] - b[1] || (a[0] < b[0] ? -1 : 1))[0];
    const to = nearest(rare, [...count.keys()].filter((h) => h !== rare));
    ix.c = ix.c.map((h) => (h === rare ? to : h));
  }
}
/** Recolour every pixel without a same-colour 8-neighbour to its commonest neighbour colour (isolated -> cleared). */
function cleanOrphans(ix) {
  for (let pass = 0; pass < 40; pass++) {
    let changed = 0;
    const next = ix.c.slice();
    for (let y = 0; y < ix.h; y++) for (let x = 0; x < ix.w; x++) {
      const h = at(ix, x, y);
      if (!h) continue;
      const counts = new Map();
      let same = false;
      for (const [dx, dy] of N8) {
        const q = at(ix, x + dx, y + dy);
        if (!q) continue;
        if (q === h) { same = true; break; }
        counts.set(q, (counts.get(q) ?? 0) + 1);
      }
      if (same) continue;
      changed++;
      if (!counts.size) { next[y * ix.w + x] = null; continue; }
      const L = oklab(rgbOf(h));
      next[y * ix.w + x] = [...counts.entries()].sort((a, b) => b[1] - a[1] || dist2(L, oklab(rgbOf(a[0]))) - dist2(L, oklab(rgbOf(b[0]))) || (a[0] < b[0] ? -1 : 1))[0][0];
    }
    ix.c = next;
    if (!changed) return;
  }
}
/** Selective outline: shadow-side (open right / below) rim pixels take the pack outline colour. */
function outlineSE(ix) {
  const next = ix.c.slice();
  for (let y = 0; y < ix.h; y++) for (let x = 0; x < ix.w; x++) {
    if (!at(ix, x, y)) continue;
    const sh = !at(ix, x + 1, y) || !at(ix, x, y + 1);
    const lit = !at(ix, x - 1, y) || !at(ix, x, y - 1);
    if (sh && !lit) next[y * ix.w + x] = OUTLINE;
  }
  ix.c = next;
}
/**
 * NW rim light: lit-only rim pixels (open to the west / north, closed to the east / south) darker than V 0.3 take a
 * lighter pack colour (V 0.32..0.62): the commonest such body colour within 2 px inside the sprite (a bevel catching
 * the top-left key light in its own material), else the closest OKLab hue / chroma. Dark-skinned parts (track belts,
 * soot, iron) then still read as lit from the top-left.
 */
function rimLight(ix, palette) {
  const okV = (h) => valueOf(h) >= 0.32 && valueOf(h) <= 0.62;
  const lighter = palette.filter(okV).map((h) => [h, oklab(rgbOf(h))]);
  const next = ix.c.slice();
  for (let y = 0; y < ix.h; y++) for (let x = 0; x < ix.w; x++) {
    const h = at(ix, x, y);
    if (!h || valueOf(h) >= 0.3) continue;
    const lit = !at(ix, x - 1, y) || !at(ix, x, y - 1);
    const sh = !at(ix, x + 1, y) || !at(ix, x, y + 1);
    if (!lit || sh) continue;
    const near = new Map();
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
      const q = at(ix, x + dx, y + dy);
      if (q && okV(q)) near.set(q, (near.get(q) ?? 0) + 1);
    }
    let best = [...near.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0]?.[0] ?? null;
    if (!best) {
      const L = oklab(rgbOf(h));
      let bd = Infinity;
      for (const [c, Lc] of lighter) {
        const d = 4 * ((L[1] - Lc[1]) ** 2 + (L[2] - Lc[2]) ** 2) + (L[0] - Lc[0]) ** 2;
        if (d < bd || (d === bd && c < best)) { bd = d; best = c; }
      }
    }
    if (best) next[y * ix.w + x] = best;
  }
  ix.c = next;
}
/** Art-bible metrics (tests/render/coreS*BossArtBible.test.ts `inspect`). */
export function inspect(ix) {
  const colours = new Set();
  let orphans = 0, edge = 0, darkEdge = 0, litN = 0, litV = 0, shN = 0, shV = 0;
  for (let y = 0; y < ix.h; y++) for (let x = 0; x < ix.w; x++) {
    const h = at(ix, x, y);
    if (!h) continue;
    colours.add(h);
    if (!N8.some(([dx, dy]) => at(ix, x + dx, y + dy) === h)) orphans++;
    const lit = !at(ix, x - 1, y) || !at(ix, x, y - 1);
    const sh = !at(ix, x + 1, y) || !at(ix, x, y + 1);
    const v = valueOf(h);
    if (lit || sh) { edge++; if (v < 0.3) darkEdge++; }
    if (lit && !sh) { litN++; litV += v; }
    if (sh && !lit) { shN++; shV += v; }
  }
  return { colours: colours.size, orphans, darkEdgeFrac: edge ? darkEdge / edge : 0, litDelta: (litN ? litV / litN : 0) - (shN ? shV / shN : 0) };
}

function curate(ids) {
  const want = ids.length ? ids : Object.keys(CURATED);
  for (const id of want) {
    const pick = CURATED[id];
    if (!pick) throw new Error(`no curated pick for ${id}`);
    const { pack, spec } = partById.get(id);
    const raw = readPng(join(RAW_DIR, pick.key, `raw_${pick.index}.png`));
    let ix = toIndexed(raw);
    dropSpecks(ix, pick.speck ?? 6);
    ix = trimCentre(ix, spec.w, spec.h, id);
    snapPalette(ix, packPalette(pack), 16);
    cleanOrphans(ix);
    if (pick.outline !== false) outlineSE(ix);
    if (pick.rim) rimLight(ix, packPalette(pack));
    cleanOrphans(ix);
    if (inspect(ix).colours > 16) { snapPalette(ix, packPalette(pack), 16); cleanOrphans(ix); }
    const st = inspect(ix);
    mkdirSync(srcDir(pack), { recursive: true });
    writePng(join(srcDir(pack), `${id}.png`), fromIndexed(ix));
    console.log(`  ${id} <- ${pick.key}#${pick.index}: ${spec.w}x${spec.h}, ${st.colours} colours, orphans ${st.orphans}, darkEdge ${st.darkEdgeFrac.toFixed(2)}, litDelta ${st.litDelta.toFixed(2)}`);
  }
}

// ── Build / check (offline, committed sources only) ───────────────────────────────────────────────────────────────

/** Validates every committed `pl_sources/*.png` against its pack spec and palette. */
function validateSources() {
  const problems = [];
  for (const p of PACKS) {
    const pal = new Set(packPalette(p));
    const files = existsSync(srcDir(p)) ? readdirSync(srcDir(p)).filter((f) => f.endsWith('.png')).sort() : [];
    const expected = p.parts.map((s) => `${s.id}.png`).sort();
    if (JSON.stringify(files) !== JSON.stringify(expected)) problems.push(`${p.name}: pl_sources [${files}] != [${expected}]`);
    for (const s of p.parts) {
      const f = join(srcDir(p), `${s.id}.png`);
      if (!existsSync(f)) continue;
      const img = readPng(f);
      if (img.width !== s.w || img.height !== s.h) problems.push(`${s.id}: ${img.width}x${img.height} != ${s.w}x${s.h}`);
      for (let i = 0; i < img.width * img.height; i++) {
        const a = img.data[i * 4 + 3];
        if (a !== 0 && a !== 255) { problems.push(`${s.id}: semi-alpha`); break; }
      }
      const ix = toIndexed(img);
      const strays = [...new Set(ix.c.filter((h) => h && !pal.has(h)))];
      if (strays.length) problems.push(`${s.id}: colours outside the ${p.name} machine palette: ${strays.join(', ')}`);
      const st = inspect(ix);
      if (st.colours > 16) problems.push(`${s.id}: ${st.colours} colours > 16`);
      if (st.orphans) problems.push(`${s.id}: ${st.orphans} orphans`);
    }
  }
  return problems;
}

function run(cmd, args) {
  const r = spawnSync(process.execPath, [cmd, ...args], { cwd: REPO_ROOT, encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`${cmd} ${args.join(' ')} failed (${r.status}):\n${r.stdout}\n${r.stderr}`);
  return r.stdout.trim();
}

function build() {
  const problems = validateSources();
  if (problems.length) throw new Error(`pl_sources invalid:\n  ${problems.join('\n  ')}`);
  for (const p of PACKS) {
    console.log(`  ${run(p.builder, [])}`);
    console.log(`  ${run('tools/artgen/bosses/apply_nb3_boss.mjs', [p.name])}`);
  }
}

function check() {
  const outs = PACKS.flatMap((p) => ['sheet.png', 'manifest.json'].map((f) => join(packDir(p), f)));
  const before = new Map(outs.map((f) => [f, readFileSync(f)]));
  const drift = [];
  try {
    build();
    for (const f of outs) if (!readFileSync(f).equals(before.get(f))) drift.push(f.slice(REPO_ROOT.length + 1));
  } finally {
    for (const [f, b] of before) writeFileSync(f, b);
  }
  for (const p of PACKS) console.log(`  ${run('tools/artgen/bosses/apply_nb3_boss.mjs', [p.name, '--check'])}`);
  if (drift.length) throw new Error(`committed outputs differ from the deterministic rebuild: ${drift.join(', ')}`);
  console.log('[OK] W2A sources valid; sheet.png + manifest.json byte-identical to the rebuild for core-s1/s2/s3-boss');
}

// ── Preview ───────────────────────────────────────────────────────────────────────────────────────────────────────

/** Rig placements for the in-context composite (static, unrotated; anchor-relative to the hull origin). */
const CONTEXT = {
  'core-s1-boss': [['v8b_s1_plow_brass', -26, 26], ['v8b_s1_plow_ram', 28, 22], ['v8b_s1_tender', 0, -96], ['v8b_s1_plow_brass_wreck', -150, 26], ['v8b_s1_plow_ram_wreck', 150, 22], ['v8b_s1_tender_wreck', 0, 132]],
  'core-s2-boss': [['v8b_cs2_bulkhead', 0, -44], ['v8b_cs2_bow_doors', 0, 50], ['v8b_cs2_stern', 0, -128], ['v8b_cs2_stern_wreck', 0, 128]],
  'core-s3-boss': [['v8b_cs3_car_slag', -60, 112], ['v8b_cs3_coupler', -26, 112], ['v8b_cs3_car_rail', 8, 112], ['v8b_cs3_coupler_snapped', 42, 112], ['v8b_cs3_car_crane', 76, 112], ['v8b_cs3_car_slag_wreck', -60, 146], ['v8b_cs3_car_rail_wreck', 8, 146], ['v8b_cs3_car_crane_wreck', 76, 146]],
};

function preview() {
  mkdirSync(PREVIEW_DIR, { recursive: true });
  for (const p of PACKS) {
    const manifest = JSON.parse(readFileSync(join(packDir(p), 'manifest.json'), 'utf8'));
    const sheet = decodePng(readFileSync(join(packDir(p), manifest.image)));
    const byId = new Map(manifest.sprites.map((e) => [e.id, e]));
    // (a) every new sprite at 4×
    const ents = p.parts.map((s) => byId.get(s.id));
    const K = 4;
    const strip = blank(ents.reduce((a, e) => a + e.w * K + 12, 12), Math.max(...ents.map((e) => e.h)) * K + 40);
    fill(strip, 0, 0, strip.width, strip.height, p.bg);
    let x = 12;
    ents.forEach((e, i) => { label(strip, i + 1, x, 6); blitK(strip, sheet, x, 24, K, e.x, e.y, e.w, e.h); x += e.w * K + 12; });
    writePng(join(PREVIEW_DIR, `${p.name}_parts_4x.png`), strip);
    // (b) in context next to the live NB3 hull at 3×
    const hull = byId.get(p.hull);
    const W = 420, H = 380, cx = 210, cy = 180;
    const scene = blank(W, H);
    fill(scene, 0, 0, W, H, p.bg);
    blitK(scene, sheet, cx - hull.anchorX, cy - hull.anchorY, 1, hull.x, hull.y, hull.w, hull.h);
    for (const [id, dx, dy] of CONTEXT[p.name]) {
      const e = byId.get(id);
      blitK(scene, sheet, cx + dx - e.anchorX, cy + dy - e.anchorY, 1, e.x, e.y, e.w, e.h);
    }
    const big = blank(W * 3, H * 3);
    blitK(big, scene, 0, 0, 3);
    writePng(join(PREVIEW_DIR, `${p.name}_context_3x.png`), big);
    console.log(`  preview -> ${PREVIEW_DIR}/${p.name}_{parts_4x,context_3x}.png`);
  }
}

// ── CLI ───────────────────────────────────────────────────────────────────────────────────────────────────────────

const argv = process.argv.slice(2);
const mode = argv.find((a) => a.startsWith('--')) ?? '--build';
const rest = argv.filter((a) => !a.startsWith('--'));
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (mode === '--generate') {
    const api = await loadApi();
    const b0 = await api.getBalance();
    console.log(`[W2A] balance ${b0.subscription?.generations} gens, usd ${b0.credits?.usd}, lane spent ${laneSpent()}/${LANE_CAP}`);
    const wrapped = { getBalance: api.getBalance, generateCached: api.generateCached, usd0: b0.credits?.usd, __w2aApiFetch: api.__w2aApiFetch, __w2aPollBackgroundJob: api.__w2aPollBackgroundJob };
    // `--resume <cacheKey> <jobId>`: finish a job a previous run lost to the client's poll timeout (no new generation).
    if (argv.includes('--resume')) {
      const [key, jobId] = rest;
      const j = JOBS.find((q) => q.cacheKey === key);
      if (!j || !jobId) throw new Error('usage: --generate --resume <cacheKey> <jobId>');
      if (existsSync(join(RAW_DIR, key, 'meta.json'))) throw new Error(`${key} already cached`);
      const meta = await recoverJob(wrapped, j, jobId);
      console.log(`    -> ${meta.files.length} candidates (resumed), usage ${JSON.stringify(meta.usage)} | lane ${laneSpent()}/${LANE_CAP}`);
      console.log(`    sheet ${contactSheet(j)}`);
      rest.length = 0;
    }
    for (const j of JOBS.filter((q) => !rest.length || rest.includes(q.cacheKey) || rest.includes(q.id))) {
      try {
        await runJob(j, wrapped);
      } catch (err) {
        // Budget / billing guards abort the whole run; a rejected request (HTTP 400/422, never retried) skips the job.
        if (String(err?.message).startsWith('ABORT') || ![400, 422].includes(err?.status)) throw err;
        console.log(`    -> HTTP ${err.status} on ${j.cacheKey}, skipped: ${String(err.message).slice(0, 300)}`);
        continue;
      }
      console.log(`    sheet ${contactSheet(j)}`);
    }
    const b1 = await api.getBalance();
    console.log(`[W2A] done: lane spent ${laneSpent()}/${LANE_CAP}, balance ${b1.subscription?.generations} gens, usd ${b1.credits?.usd}`);
  } else if (mode === '--dry') {
    for (const j of JOBS) { const b = j.body(); console.log(`  ${j.cacheKey} guard ${j.cost} ${b.image_size.width}x${b.image_size.height} palette ${b.target_palette.colors.length} seed ${b.seed} | ${b.description.length} chars`); }
    console.log(`  ${JOBS.length} jobs, guard total ${JOBS.reduce((a, j) => a + j.cost, 0)} / ${LANE_CAP}, lane spent ${laneSpent()}`);
  } else if (mode === '--sheets') {
    for (const j of JOBS.filter((q) => !rest.length || rest.includes(q.cacheKey) || rest.includes(q.id))) console.log(contactSheet(j) ?? `  (no cache) ${j.cacheKey}`);
  } else if (mode === '--curate') {
    curate(rest);
  } else if (mode === '--build') {
    build();
    console.log('[OK] W2A build complete');
  } else if (mode === '--check') {
    check();
  } else if (mode === '--preview') {
    preview();
  } else {
    console.error('usage: node tools/artgen/pixellab_w2a_boss_s1_s3.mjs [--generate|--sheets|--curate|--build|--check|--preview] [ids...]');
    process.exit(1);
  }
}
