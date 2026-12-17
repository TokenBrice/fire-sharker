#!/usr/bin/env node
// Lane W3D (P8) — 6 Boss Trophy Boon emblems + 15 Rank-III Overhaul Capstone inner icons (PixelLab `/generate-image-v2`).
//
//   - Trophies: 16x16 1x medal emblems (`assets/ui/refit/sources/trophy_<id>.png`), finished offline by
//     tools/uiart/build_trophy_icons.mjs into `assets/ui/refit/trophy_<id>.png` + `trophies.manifest.json`.
//   - Capstones: 24x24 borderless Rank-III inner icons (`assets/ui/refit/sources/family_<familyId>_r3.png`) for the
//     Coordinator to wire into tools/uiart/build_overhaul_icons.mjs (gold Capstone bezel is applied there, not here).
//
// Modes:
//   --build (default)     Offline deterministic rebuild from committed 1x sources only (delegates to
//                         build_trophy_icons.mjs; the `_r3` sources are themselves committed outputs). Zero API, zero agents/.
//   --check               Validates the 15 `_r3` sources (24x24, binary alpha, ALLOWED_HEX + per-weapon sub-palette,
//                         wpn_flame zero-blue, 0 magenta, byte-distinct from R1) + the 6 trophy sources, verifies the
//                         trophy build byte-for-byte, and writes a 6x R1-vs-R3 gold-bezel preview to agents/ (if present).
//   --generate [keys...]  Sequential cached PixelLab calls into gitignored `agents/pixellab-upgrade/w3d/`
//                         (LANE_CAP 350, estCost 15 pre-call guard, subscription >= estCost + 50, USD credit untouched,
//                         every usage record `type === 'generations'`, background_job_id persisted before polling).
//   --sheets [keys...]    Rebuilds labelled 6x contact sheets from the raw cache.
//   --curate [ids...]     Cleans the curated raw candidates into the committed 1x sources.
//   --preview             Writes only the 6x R1-vs-R3 gold-bezel preview (agents/, gitignored).
//   --dry                 Lists the jobs and guard totals.
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readPng, scaleNearest, writePng } from '../gfx/png.mjs';
import { hexToRgb, oklabDistSq, rgbToOklab, selectPaletteColors } from './clean.mjs';
import { auditAsset, eliminateAllOrphans } from './nb3.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '..', '..');
const RAW_DIR = join(ROOT, 'agents', 'pixellab-upgrade', 'w3d');
const SHEETS_DIR = join(RAW_DIR, 'sheets');
const SRC_DIR = join(ROOT, 'assets', 'ui', 'refit', 'sources');

const LANE_CAP = 350;
const EST_COST = 15;
const MIN_LEFT = 50;
const K = '#0b0d1a';
const DARK_WELL = '#120f0d';
export const TROPHY_SIZE = 16;
export const CAPSTONE_SIZE = 24;
export const TROPHY_MAX_COLORS = 12;

// ── Palettes ──────────────────────────────────────────────────────────────────────────────────────────────────────
// Every colour below is a member of build_overhaul_icons.mjs ALLOWED_HEX (units.json + #120f0d + safe highlights);
// `--check` re-verifies that against the live builder.
const GOLD = ['#845014', '#c48c1a', '#f2c42c', '#fff0a0'];
export const TROPHY_PALETTES = {
  trophy_iron_grit: [K, ...GOLD, '#38445a', '#62728a', '#93a4b8', '#d0dce8', '#22b4e0', '#b8f6ff'],
  trophy_rail_feast: [K, ...GOLD, '#22262e', '#3c424e', '#5a6270', '#7a1420', '#b8202a', '#e2483a'],
  trophy_kiln_heart: [K, ...GOLD, '#2e2624', '#4f4038', '#73200c', '#b84410', '#e0821c', '#fff0a8'],
  trophy_sky_reef: [K, ...GOLD, '#1a4a64', '#2c7c96', '#58b4c4', '#a8e6e8', '#d0dce8'],
  trophy_gatekeeper: [K, ...GOLD, '#262844', '#4a5180', '#6c74a8', '#9ca4d2', '#1fd068', '#b8ffd4'],
  trophy_sovereign: [K, ...GOLD, '#3a0a12', '#7a1420', '#b8202a', '#e2483a', '#fafaf4'],
};
export const WEAPON_PALETTES = {
  wpn_spread: [K, '#1a2030', '#38445a', '#62728a', '#93a4b8', '#d0dce8', '#062a44', '#0c6890', '#22b4e0', '#08e8dc', '#b8f6ff', '#d8f4ff', '#c48c1a', '#f2c42c', '#fff0a0', '#fffaf0'],
  // Torch Bulwark: ZERO blue / cobalt — neutral iron, carrier grey, amber, orange, gold.
  wpn_flame: [K, '#22262e', '#3c424e', '#5a6270', '#2e2624', '#4f4038', '#737a80', '#a7aaa6', '#73200c', '#b84410', '#cc581a', '#e0821c', '#f89828', '#f2c42c', '#fff0a8', '#fffaf0'],
  wpn_beam: [K, '#1a2030', '#38445a', '#62728a', '#93a4b8', '#d0dce8', '#06301c', '#0e7a3c', '#1fd068', '#b8ffd4', '#28904c', '#50c862', '#a8f494', '#28f078', '#d8fff0', '#fffaf0'],
  wpn_seeker: [K, '#252c39', '#414a5a', '#677284', '#a2adbb', '#34421e', '#52642c', '#7a8c40', '#a8b860', '#5a8410', '#a0d620', '#e8ff80', '#a8e030', '#f0c020', '#fff0a0', '#fffaf0'],
  wpn_flamer: [K, '#22262e', '#3c424e', '#5a6270', '#3a0a12', '#7a1420', '#b8202a', '#e2483a', '#ff8a5a', '#cc581a', '#e0821c', '#f89828', '#f2c42c', '#ffd46a', '#fff0a8', '#fffaf0'],
};

// ── Subjects ──────────────────────────────────────────────────────────────────────────────────────────────────────
const TROPHY_STYLE =
  'tiny 16x16 game UI achievement medal emblem icon, a round military medal badge with a thick polished gold rim, ' +
  'one bold simple symbol in the centre, 16-bit arcade shoot-em-up pixel art, crisp 1x pixels, chunky readable shapes, ' +
  'high contrast, single top-left key light, dark navy-black outline around the whole badge, no anti-aliasing, no text, ' +
  'no letters, no ribbon, filling the canvas, centred on a transparent background';
export const TROPHIES = [
  { id: 'trophy_iron_grit', seed: 33101, subject: 'iron grit medal: a riveted gunmetal steel cog wheel with a bright cyan lightning bolt across its centre' },
  { id: 'trophy_rail_feast', seed: 33102, subject: 'rail feast medal: a round crimson bomb with a lit fuse sitting on two dark iron railway rails' },
  { id: 'trophy_kiln_heart', seed: 33103, subject: 'kiln heart medal: a glowing molten orange heart inside a dark iron furnace grate' },
  { id: 'trophy_sky_reef', seed: 33104, subject: 'sky reef medal: a curling teal whirlwind gust spiral like a wave' },
  { id: 'trophy_gatekeeper', seed: 33105, subject: 'gatekeeper medal: a violet-blue stone fortress gate arch with a bright emerald green energy beam passing through it' },
  { id: 'trophy_sovereign', seed: 33106, subject: 'sovereign medal: a small gold royal crown above a crimson heraldic shield' },
];

const CAP_STYLE =
  'small 24x24 game UI weapon upgrade icon, the ultimate maxed-out capstone evolution, dramatic powerful silhouette, ' +
  '16-bit Toaplan / Raiden arcade shoot-em-up pixel art, crisp 1x pixels, bold chunky readable clusters, bright glowing energy, ' +
  'single top-left key light, selective dark outline, no anti-aliasing, no text, no letters, no frame, no border, no background, ' +
  'filling the canvas, centred on a transparent background';
const WEAPON_THEME = {
  wpn_spread: 'cyan and ice-white energy, gunmetal steel hardware, small gold sparks',
  wpn_flame: 'roaring orange and amber fire, white-hot core, dark iron hardware, absolutely no blue',
  wpn_beam: 'emerald green laser energy, gunmetal steel hardware',
  wpn_seeker: 'volt yellow-green energy, olive drab missiles, gunmetal steel hardware',
  wpn_flamer: 'crimson red and orange fire, white-hot gold core, dark iron hardware',
};
/** Rank-III capstone per FAMILY_SPECS familyId (card ids that reuse the art are noted). */
export const CAPSTONES = [
  { familyId: 'spread_flak', weaponId: 'wpn_spread', card: 'wu_spread_flak_3 Flak Curtain', seed: 34101,
    subject: 'flak curtain: a horizontal wall of three bright cyan flak airburst starbursts in a row above a heavy twin-barrel steel flak cannon firing upward' },
  { familyId: 'spread_buckshot', weaponId: 'wpn_spread', card: 'wu_spread_buckshot_3 Breach Cannon', seed: 34102,
    subject: 'breach cannon: a heavy steel cannon muzzle at the lower left firing one huge glowing cyan-white armour-piercing slug diagonally up-right that smashes through a cracked steel armour plate with a shockwave ring' },
  { familyId: 'spread_ricochet', weaponId: 'wpn_spread', card: 'wu_spread_slipstream_3 Slipstream Blades', seed: 34103,
    subject: 'slipstream blades: six curved cyan energy blades spinning in a ring around a small steel hub, with swoosh motion trails' },
  { familyId: 'flame_napalm', weaponId: 'wpn_flame', card: 'wu_flame_napalm_3 Firewall', seed: 34104,
    subject: 'firewall: a tall roaring wall of orange fire rising between three glowing molten slag anchor posts on a dark iron base' },
  { familyId: 'flame_backdraft', weaponId: 'wpn_flame', card: 'wu_flame_backdraft_3 Thermal Aegis Ring', seed: 34105,
    subject: 'thermal aegis ring: six glowing orange fire cutter blades orbiting in a defensive halo ring around a central dark iron torch nozzle' },
  { familyId: 'flame_lance', weaponId: 'wpn_flame', card: 'wu_flame_lance_3 White Heat', seed: 34106,
    subject: 'white heat: a dark iron flamethrower nozzle at the lower left firing a white-hot incandescent lance jet diagonally up-right whose tip bursts into round fireballs' },
  { familyId: 'beam_rail', weaponId: 'wpn_beam', card: 'wu_beam_rail_3 Rail Cannon', seed: 34107,
    subject: 'rail cannon: a massive twin-rail railgun barrel pointing diagonally up-right with charged emerald coils, firing one huge glowing emerald slug bolt with energy rings' },
  { familyId: 'beam_arc', weaponId: 'wpn_beam', card: 'wu_beam_arc_3 Tesla Web', seed: 34108,
    subject: 'tesla web: a web of crackling emerald lightning linking five small glowing node orbs arranged in a ring around a central steel tesla coil' },
  { familyId: 'beam_refr', weaponId: 'wpn_beam', card: 'wu_beam_refr_3 Mirror Walls', seed: 34109,
    subject: 'mirror walls: two vertical steel mirror wall panels on the left and right edges with a bright emerald laser beam zig-zagging and bouncing between them, a glowing prism crystal at the bottom centre' },
  { familyId: 'seeker_breach', weaponId: 'wpn_seeker', card: 'wu_seeker_guidance_3 Designator Beacon', seed: 34110,
    subject: 'designator beacon: a large glowing volt-green targeting reticle crosshair beacon in the upper centre with three olive homing missiles converging on it from below trailing green exhaust' },
  { familyId: 'seeker_macross', weaponId: 'wpn_seeker', card: 'wu_seeker_static_3 Lightning Rod', seed: 34111,
    subject: 'lightning rod: a steel lightning rod mast in the centre crackling with volt-green lightning bolts, launching small homing micro missiles outward to both sides' },
  { familyId: 'seeker_salvo', weaponId: 'wpn_seeker', card: 'wu_seeker_escort_3 Escort Ring', seed: 34112,
    subject: 'escort ring: six small olive escort drones arranged in a protective ring around a central steel jet fighter, linked by volt-green energy beams' },
  { familyId: 'flamer_hydra', weaponId: 'wpn_flamer', card: 'wu_flamer_hydra_3 Fire-Ring Whirls', seed: 34113,
    subject: 'fire-ring whirls: six blazing crimson-orange fireballs with curved fiery tails whirling in a spinning ring around a white-hot centre' },
  { familyId: 'flamer_nova', weaponId: 'wpn_flamer', card: 'wu_flamer_nova_3 Solar Flare', seed: 34114,
    subject: 'solar flare: a blazing miniature sun with a white-hot core and huge crimson and gold solar flare prominences looping around it' },
  { familyId: 'flamer_dragon', weaponId: 'wpn_flamer', card: 'wu_flamer_dragon_3 Dragon Breath', seed: 34115,
    subject: 'dragon breath: a fierce crimson dragon head on the left facing right, roaring a massive furnace wall of white-hot and orange flame that fills the right half' },
];

// ── Jobs ──────────────────────────────────────────────────────────────────────────────────────────────────────────
const JOBS = [];
const trophyJob = (t, suffix = '', over = {}) => JOBS.push({
  id: t.id, kind: 'trophy', cacheKey: `w3d_${t.id}${suffix}`,
  body: () => ({
    description: `${over.subject ?? t.subject}, ${TROPHY_STYLE}`,
    image_size: { width: over.size ?? TROPHY_SIZE, height: over.size ?? TROPHY_SIZE },
    no_background: true,
    target_palette: { colors: TROPHY_PALETTES[t.id], max_colors: TROPHY_MAX_COLORS },
    seed: t.seed + (over.seedBump ?? 0),
    // Optional style anchor: an already-curated sibling medal (keeps the shared round gold-rim medal structure).
    ...(over.styleFrom ? {
      style_image: { image: { type: 'base64', base64: readFileSync(join(SRC_DIR, `${over.styleFrom}.png`)).toString('base64'), format: 'png' }, size: { width: TROPHY_SIZE, height: TROPHY_SIZE } },
      style_options: { color_palette: false, outline: true, detail: true, shading: true },
    } : {}),
  }),
});
const capJob = (c, suffix = '', over = {}) => JOBS.push({
  id: c.familyId, kind: 'capstone', cacheKey: `w3d_cap_${c.familyId}${suffix}`,
  body: () => {
    const r1 = join(SRC_DIR, `family_${c.familyId}.png`);
    const base = {
      description: `${over.subject ?? c.subject}, ${WEAPON_THEME[c.weaponId]}, ${CAP_STYLE}`,
      image_size: { width: CAPSTONE_SIZE, height: CAPSTONE_SIZE },
      no_background: true,
      target_palette: { colors: WEAPON_PALETTES[c.weaponId], max_colors: 16 },
      seed: c.seed + (over.seedBump ?? 0),
    };
    if (over.style === false) return base;
    return {
      ...base,
      style_image: { image: { type: 'base64', base64: readFileSync(r1).toString('base64'), format: 'png' }, size: { width: CAPSTONE_SIZE, height: CAPSTONE_SIZE } },
      style_options: { color_palette: false, outline: true, detail: true, shading: true },
    };
  },
});
for (const t of TROPHIES) trophyJob(t);
for (const c of CAPSTONES) capJob(c);
const BASE_JOB_COUNT = JOBS.length;
// Rerolls (added after inspecting the first contact sheets; run by explicit cache key).
const REROLLS = [
  // Sovereign r1 came back as a crown-topped blob that breaks apart at 16 px: ask for one solid crown on a round medal face.
  { kind: 'trophy', id: 'trophy_sovereign', suffix: '_r2', seedBump: 50,
    subject: 'sovereign medal: a solid bright gold three-pointed royal crown centred on a round deep crimson medal face' },
  // r2 still read as a face with a trailing shadow: anchor the medal structure on the curated Kiln-Heart medal.
  { kind: 'trophy', id: 'trophy_sovereign', suffix: '_r3', seedBump: 100, styleFrom: 'trophy_kiln_heart',
    subject: 'sovereign medal: a small bright gold royal crown with three points inside a dark crimson circle' },
  // Rail Feast r1 collapsed to a red blob in a dim ring at 16 px (fuse spark lost to the rim): anchor on Kiln-Heart.
  { kind: 'trophy', id: 'trophy_rail_feast', suffix: '_r2', seedBump: 100, styleFrom: 'trophy_kiln_heart',
    subject: 'rail feast medal: a round dark gunmetal bomb with a bright crimson band and a short gold fuse with a spark, centred on a dark medal face' },
  // Rail Cannon r1 kept the Rank-I diagonal barrel silhouette: go vertical with expanding muzzle rings.
  { kind: 'capstone', id: 'beam_rail', suffix: '_r2', seedBump: 50,
    subject: 'rail cannon: a massive heavy twin-rail railgun pointing straight up from the bottom centre, two parallel steel rails with glowing emerald coils, firing one huge glowing emerald slug bolt upward through three expanding emerald energy rings' },
];
for (const r of REROLLS) (r.kind === 'trophy' ? trophyJob : capJob)(r.kind === 'trophy' ? TROPHIES.find((t) => t.id === r.id) : CAPSTONES.find((c) => c.familyId === r.id), r.suffix, r);

// ── Curation (raw candidate -> committed 1x source), filled in after visual inspection ──
/** id -> { key, index, dx?, dy?, keep? } */
export const CURATED = {
  trophy_iron_grit: { key: 'w3d_trophy_iron_grit', index: 2 },
  trophy_rail_feast: { key: 'w3d_trophy_rail_feast', index: 27 },
  trophy_kiln_heart: { key: 'w3d_trophy_kiln_heart', index: 15 },
  trophy_sky_reef: { key: 'w3d_trophy_sky_reef', index: 40 },
  trophy_gatekeeper: { key: 'w3d_trophy_gatekeeper', index: 48 },
  trophy_sovereign: { key: 'w3d_trophy_sovereign_r3', index: 3 },
  spread_flak: { key: 'w3d_cap_spread_flak', index: 0 },
  spread_buckshot: { key: 'w3d_cap_spread_buckshot', index: 21 },
  spread_ricochet: { key: 'w3d_cap_spread_ricochet', index: 25 },
  flame_napalm: { key: 'w3d_cap_flame_napalm', index: 15 },
  flame_backdraft: { key: 'w3d_cap_flame_backdraft', index: 41 },
  flame_lance: { key: 'w3d_cap_flame_lance', index: 1 },
  beam_rail: { key: 'w3d_cap_beam_rail_r2', index: 41 },
  beam_arc: { key: 'w3d_cap_beam_arc', index: 16 },
  beam_refr: { key: 'w3d_cap_beam_refr', index: 1 },
  seeker_breach: { key: 'w3d_cap_seeker_breach', index: 27 },
  seeker_macross: { key: 'w3d_cap_seeker_macross', index: 41 },
  seeker_salvo: { key: 'w3d_cap_seeker_salvo', index: 39 },
  flamer_hydra: { key: 'w3d_cap_flamer_hydra', index: 3 },
  flamer_nova: { key: 'w3d_cap_flamer_nova', index: 0 },
  flamer_dragon: { key: 'w3d_cap_flamer_dragon', index: 39 },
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

/** Shared client (unchanged on disk) with its private apiFetch / pollBackgroundJob exported via an in-memory load hook. */
async function loadApi() {
  const { registerHooks } = await import('node:module');
  const target = new URL('./pixellab.mjs', import.meta.url).href;
  registerHooks({
    load(url, context, nextLoad) {
      const r = nextLoad(url, context);
      if (url !== target) return r;
      return { ...r, source: `${String(r.source)}\nexport { apiFetch as __w3dApiFetch, pollBackgroundJob as __w3dPoll };\n` };
    },
  });
  return import('./pixellab.mjs');
}

async function recoverJob(api, j, jobId) {
  console.log(`    -> polling background job ${jobId} for ${j.cacheKey}`);
  const job = await api.__w3dPoll(jobId, { intervalMs: 4000, timeoutMs: 25 * 60 * 1000 });
  const dir = join(RAW_DIR, j.cacheKey);
  const usage = job.usage ? [job.usage] : [];
  for (const u of usage) {
    appendFileSync(ledgerPath(), `${JSON.stringify({ ts: new Date().toISOString(), cacheKey: j.cacheKey, endpoint: '/generate-image-v2:job', usage: u })}\n`);
    if (u.type !== 'generations') throw new Error(`ABORT: usage type ${u.type} on ${j.cacheKey}`);
  }
  const images = job.last_response?.images;
  if (!Array.isArray(images)) throw new Error(`ABORT: unexpected job response on ${j.cacheKey}`);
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
  const jobPath = join(dir, 'job.json');
  if (existsSync(join(dir, 'meta.json'))) {
    console.log(`  [cache] ${j.cacheKey}`);
    return;
  }
  if (existsSync(jobPath)) {
    await recoverJob(api, j, JSON.parse(readFileSync(jobPath, 'utf8')).jobId);
    return;
  }
  for (let attempt = 0; attempt <= 4; attempt++) {
    const spent = laneSpent();
    if (spent + EST_COST > LANE_CAP) throw new Error(`ABORT: lane cap (${spent} + ${EST_COST} > ${LANE_CAP}) before ${j.cacheKey}`);
    const bal = await api.getBalance();
    const left = Number(bal.subscription?.generations ?? 0);
    if (!(left >= EST_COST + MIN_LEFT)) throw new Error(`ABORT: subscription ${left} < ${EST_COST} + ${MIN_LEFT} before ${j.cacheKey}`);
    if (bal.credits?.usd !== 10 || bal.credits?.usd !== api.usd0) throw new Error(`ABORT: USD credit is ${bal.credits?.usd} (must stay 10)`);
    console.log(`  [gen] ${j.cacheKey} | lane ${spent}/${LANE_CAP} | sub ${left.toFixed(1)} | usd ${bal.credits?.usd}`);
    try {
      const body = j.body();
      mkdirSync(dir, { recursive: true });
      const { style_image: _s, ...loggable } = body;
      writeFileSync(join(dir, 'request.json'), JSON.stringify({ endpoint: '/generate-image-v2', body: loggable, styleImage: Boolean(_s) }, null, 2));
      const initial = await api.__w3dApiFetch('/generate-image-v2', { method: 'POST', body });
      if (initial?.usage) {
        appendFileSync(ledgerPath(), `${JSON.stringify({ ts: new Date().toISOString(), cacheKey: j.cacheKey, endpoint: '/generate-image-v2', usage: initial.usage })}\n`);
        if (initial.usage.type !== 'generations') throw new Error(`ABORT: usage type ${initial.usage.type} on ${j.cacheKey}`);
      }
      if (!initial?.background_job_id) throw new Error(`ABORT: no background_job_id for ${j.cacheKey}`);
      writeFileSync(jobPath, JSON.stringify({ jobId: initial.background_job_id, postedAt: new Date().toISOString() }, null, 2));
      const meta = await recoverJob(api, j, initial.background_job_id);
      laneSpent();
      console.log(`    -> ${meta.files.length} candidates, usage ${JSON.stringify(meta.usage)} | lane ${laneSpent()}/${LANE_CAP}`);
      return;
    } catch (err) {
      const status = err?.status ?? 0;
      if ((status === 429 || (status >= 500 && status < 600)) && attempt < 4) {
        const ms = 4000 * 2 ** attempt;
        console.log(`    -> HTTP ${status}, retry ${attempt + 1}/4 in ${ms} ms`);
        await sleep(ms);
        continue;
      }
      throw err;
    }
  }
}

// ── Raster helpers ────────────────────────────────────────────────────────────────────────────────────────────────
const blank = (w, h) => ({ width: w, height: h, data: new Uint8Array(w * h * 4) });
function fillRect(img, x0, y0, w, h, rgb) {
  for (let y = Math.max(0, y0); y < Math.min(img.height, y0 + h); y++)
    for (let x = Math.max(0, x0); x < Math.min(img.width, x0 + w); x++) img.data.set([...rgb, 255], (y * img.width + x) * 4);
}
function blit(dst, src, dx, dy) {
  for (let y = 0; y < src.height; y++) for (let x = 0; x < src.width; x++) {
    const so = (y * src.width + x) * 4;
    if (src.data[so + 3] < 128) continue;
    const tx = dx + x, ty = dy + y;
    if (tx < 0 || ty < 0 || tx >= dst.width || ty >= dst.height) continue;
    dst.data.set([src.data[so], src.data[so + 1], src.data[so + 2], 255], (ty * dst.width + tx) * 4);
  }
}
const FONT = {
  '0': ['111', '101', '101', '101', '111'], '1': ['010', '110', '010', '010', '111'], '2': ['111', '001', '111', '100', '111'],
  '3': ['111', '001', '111', '001', '111'], '4': ['101', '101', '111', '001', '001'], '5': ['111', '100', '111', '001', '111'],
  '6': ['111', '100', '111', '101', '111'], '7': ['111', '001', '001', '001', '001'], '8': ['111', '101', '111', '101', '111'],
  '9': ['111', '101', '111', '001', '111'],
};
function drawText(img, text, x0, y0, s, rgb) {
  let cx = x0;
  for (const ch of String(text)) {
    const g = FONT[ch];
    if (g) for (let ry = 0; ry < 5; ry++) for (let rx = 0; rx < 3; rx++) if (g[ry][rx] === '1') fillRect(img, cx + rx * s, y0 + ry * s, s, s, rgb);
    cx += 4 * s;
  }
}
const rawFiles = (key) => {
  const dir = join(RAW_DIR, key);
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter((f) => /^raw_\d+\.png$/.test(f)).sort((a, b) => parseInt(a.slice(4), 10) - parseInt(b.slice(4), 10)).map((f) => join(dir, f));
};

/** 6x labelled contact sheet over a two-tone checker + the dark well, so outlines and glow read on both. */
function contactSheet(j, scale = 6) {
  const files = rawFiles(j.cacheKey);
  if (!files.length) return null;
  const imgs = files.map((f) => readPng(f));
  const side = Math.max(...imgs.map((i) => Math.max(i.width, i.height)));
  const cols = 8, pad = 6, lab = 14;
  const cw = side * scale + pad * 2, ch = side * scale + pad * 2 + lab;
  const rows = Math.ceil(imgs.length / cols);
  const sheet = blank(cols * cw, rows * ch);
  fillRect(sheet, 0, 0, sheet.width, sheet.height, [28, 32, 44]);
  imgs.forEach((im, i) => {
    const x0 = (i % cols) * cw, y0 = Math.floor(i / cols) * ch;
    drawText(sheet, i, x0 + 4, y0 + 3, 2, [245, 224, 150]);
    const half = (i % 2) === 0;
    for (let y = 0; y < side * scale; y++) for (let x = 0; x < side * scale; x++) {
      const c = half ? ((((x >> 3) + (y >> 3)) & 1) ? [74, 80, 96] : [58, 64, 80]) : [18, 15, 13];
      sheet.data.set([...c, 255], ((y0 + lab + pad + y) * sheet.width + x0 + pad + x) * 4);
    }
    blit(sheet, scaleNearest(im, scale), x0 + pad, y0 + lab + pad);
  });
  mkdirSync(SHEETS_DIR, { recursive: true });
  const out = join(SHEETS_DIR, `${j.cacheKey}.png`);
  writePng(out, sheet);
  return out;
}

// ── Cleaning ──────────────────────────────────────────────────────────────────────────────────────────────────────
function snapToPalette(img, hexes) {
  const ents = hexes.map((h) => { const rgb = hexToRgb(h); return { h, rgb, lab: rgbToOklab(...rgb) }; });
  const out = blank(img.width, img.height);
  for (let i = 0; i < img.width * img.height; i++) {
    const o = i * 4;
    if (img.data[o + 3] < 128) continue;
    const lab = rgbToOklab(img.data[o], img.data[o + 1], img.data[o + 2]);
    let best = ents[0], bd = Infinity;
    for (const e of ents) { const d = oklabDistSq(lab, e.lab, 1.0); if (d < bd) { bd = d; best = e; } }
    out.data.set([...best.rgb, 255], o);
  }
  return out;
}
function removeIsolated(img) {
  const out = { width: img.width, height: img.height, data: img.data.slice() };
  const on = (x, y) => x >= 0 && y >= 0 && x < img.width && y < img.height && img.data[(y * img.width + x) * 4 + 3] >= 128;
  for (let y = 0; y < img.height; y++) for (let x = 0; x < img.width; x++) {
    if (!on(x, y)) continue;
    let n = 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if ((dx || dy) && on(x + dx, y + dy)) n++;
    if (n === 0) out.data.fill(0, (y * img.width + x) * 4, (y * img.width + x) * 4 + 4);
  }
  return out;
}
function alphaBBox(img) {
  let x0 = img.width, y0 = img.height, x1 = -1, y1 = -1;
  for (let y = 0; y < img.height; y++) for (let x = 0; x < img.width; x++) if (img.data[(y * img.width + x) * 4 + 3] >= 128) {
    x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y);
  }
  return x1 < 0 ? null : { x0, y0, x1, y1, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}
/** Re-centre the opaque bbox on an NxN canvas (+dx/dy nudge). */
function recentre(img, n, dx = 0, dy = 0) {
  const b = alphaBBox(img);
  const out = blank(n, n);
  if (!b) return out;
  const ox = Math.floor((n - b.w) / 2) + dx - b.x0, oy = Math.floor((n - b.h) / 2) + dy - b.y0;
  blit(out, img, ox, oy);
  return out;
}
export function cleanCandidate(raw, size, palette, { dx = 0, dy = 0, orphans = false } = {}) {
  if (raw.width !== size || raw.height !== size) throw new Error(`candidate is ${raw.width}x${raw.height}, expected ${size}`);
  let img = snapToPalette(raw, palette);
  img = removeIsolated(img);
  img = recentre(img, size, dx, dy);
  if (orphans) img = eliminateAllOrphans(img);
  return img;
}

// ── Validation shared by --curate / --check ───────────────────────────────────────────────────────────────────────
/** Loads the read-only overhaul builder with its private ALLOWED_HEX / WEAPON_PROFILES / buildRankedIcon exported in memory. */
let builderCache = null;
async function loadOverhaulBuilder() {
  if (builderCache) return builderCache;
  const { registerHooks } = await import('node:module');
  const target = new URL('../uiart/build_overhaul_icons.mjs', import.meta.url).href;
  registerHooks({
    load(url, context, nextLoad) {
      const r = nextLoad(url, context);
      if (url !== target) return r;
      return { ...r, source: `${String(r.source)}\nexport { ALLOWED_HEX as __w3dAllowedHex, WEAPON_PROFILES as __w3dProfiles, buildRankedIcon as __w3dBuildRankedIcon, UNITS as __w3dUnits };\n` };
    },
  });
  builderCache = await import(target);
  return builderCache;
}

function flameAllowedSet(b) {
  const profile = b.__w3dProfiles.wpn_flame;
  return new Set(selectPaletteColors(b.__w3dUnits, { subPalettes: profile.subPalettes, includeShared: true, extraColors: [DARK_WELL, ...profile.extraColors] }).map((e) => e.hex.toLowerCase()));
}

export function validateCapstone(b, familyId, weaponId) {
  const rel = `assets/ui/refit/sources/family_${familyId}_r3.png`;
  const p = join(ROOT, rel);
  if (!existsSync(p)) throw new Error(`Missing ${rel}`);
  const img = readPng(p);
  if (img.width !== CAPSTONE_SIZE || img.height !== CAPSTONE_SIZE) throw new Error(`${rel}: ${img.width}x${img.height}, expected 24x24`);
  const st = auditAsset(img);
  if (st.semiAlphaPixels) throw new Error(`${rel}: ${st.semiAlphaPixels} semi-alpha px`);
  if (st.forbiddenMagenta) throw new Error(`${rel}: ${st.forbiddenMagenta} forbidden magenta px`);
  const off = st.colors.filter((c) => !b.__w3dAllowedHex.has(c.toLowerCase()));
  if (off.length) throw new Error(`${rel}: off ALLOWED_HEX ${off.join(', ')}`);
  const offW = st.colors.filter((c) => !WEAPON_PALETTES[weaponId].includes(c.toLowerCase()));
  if (offW.length) throw new Error(`${rel}: off ${weaponId} sub-palette ${offW.join(', ')}`);
  if (weaponId === 'wpn_flame') {
    const allowed = flameAllowedSet(b);
    const bad = st.colors.filter((c) => !allowed.has(c.toLowerCase()));
    if (bad.length) throw new Error(`${rel}: wpn_flame zero-blue violation ${bad.join(', ')}`);
  }
  if (st.opaquePixels < 120) throw new Error(`${rel}: only ${st.opaquePixels} opaque px`);
  const r1 = readFileSync(join(SRC_DIR, `family_${familyId}.png`));
  if (Buffer.compare(r1, readFileSync(p)) === 0) throw new Error(`${rel}: byte-identical to its R1 source`);
  return { rel, img, st };
}

export function validateTrophySource(b, id) {
  const rel = `assets/ui/refit/sources/${id}.png`;
  const p = join(ROOT, rel);
  if (!existsSync(p)) throw new Error(`Missing ${rel}`);
  const img = readPng(p);
  if (img.width !== TROPHY_SIZE || img.height !== TROPHY_SIZE) throw new Error(`${rel}: ${img.width}x${img.height}, expected 16x16`);
  const st = auditAsset(img);
  if (st.semiAlphaPixels) throw new Error(`${rel}: ${st.semiAlphaPixels} semi-alpha px`);
  if (st.forbiddenMagenta) throw new Error(`${rel}: ${st.forbiddenMagenta} forbidden magenta px`);
  const off = st.colors.filter((c) => !b.__w3dAllowedHex.has(c.toLowerCase()));
  if (off.length) throw new Error(`${rel}: off ALLOWED_HEX ${off.join(', ')}`);
  if (st.uniqueColors > TROPHY_MAX_COLORS) throw new Error(`${rel}: ${st.uniqueColors} colours > ${TROPHY_MAX_COLORS}`);
  return { rel, img, st };
}

// ── Curate ────────────────────────────────────────────────────────────────────────────────────────────────────────
async function curate(ids) {
  const b = await loadOverhaulBuilder();
  const todo = Object.entries(CURATED).filter(([id]) => !ids.length || ids.includes(id));
  if (!todo.length) throw new Error('nothing curated yet');
  for (const [id, pick] of todo) {
    const raw = readPng(join(RAW_DIR, pick.key, `raw_${pick.index}.png`));
    const trophy = TROPHIES.find((t) => t.id === id);
    const cap = CAPSTONES.find((c) => c.familyId === id);
    if (trophy) {
      const img = cleanCandidate(raw, TROPHY_SIZE, TROPHY_PALETTES[id], pick);
      writePng(join(SRC_DIR, `${id}.png`), img);
      const { st } = validateTrophySource(b, id);
      console.log(`  ${id}.png ${st.uniqueColors} cols, ${st.opaquePixels} px, ${st.orphans} orphans <- ${pick.key}#${pick.index}`);
    } else if (cap) {
      const img = cleanCandidate(raw, CAPSTONE_SIZE, WEAPON_PALETTES[cap.weaponId], pick);
      writePng(join(SRC_DIR, `family_${id}_r3.png`), img);
      const { st } = validateCapstone(b, id, cap.weaponId);
      console.log(`  family_${id}_r3.png ${st.uniqueColors} cols, ${st.opaquePixels} px, ${st.orphans} orphans <- ${pick.key}#${pick.index}`);
    } else throw new Error(`unknown id ${id}`);
  }
}

// ── Check / preview ───────────────────────────────────────────────────────────────────────────────────────────────
async function check({ preview = true } = {}) {
  const b = await loadOverhaulBuilder();
  const fams = b.FAMILY_SPECS.map((f) => f.familyId).sort();
  const mine = CAPSTONES.map((c) => c.familyId).sort();
  if (JSON.stringify(fams) !== JSON.stringify(mine)) throw new Error(`familyId drift vs FAMILY_SPECS: ${fams} vs ${mine}`);
  for (const c of CAPSTONES) {
    const spec = b.FAMILY_SPECS.find((f) => f.familyId === c.familyId);
    if (spec.weaponId !== c.weaponId) throw new Error(`${c.familyId}: weapon ${c.weaponId} vs ${spec.weaponId}`);
    for (const h of WEAPON_PALETTES[c.weaponId]) if (!b.__w3dAllowedHex.has(h)) throw new Error(`${c.weaponId} palette ${h} not in ALLOWED_HEX`);
  }
  for (const [id, pal] of Object.entries(TROPHY_PALETTES)) for (const h of pal) if (!b.__w3dAllowedHex.has(h)) throw new Error(`${id} palette ${h} not in ALLOWED_HEX`);
  const caps = CAPSTONES.map((c) => ({ c, ...validateCapstone(b, c.familyId, c.weaponId) }));
  const trophies = TROPHIES.map((t) => ({ t, ...validateTrophySource(b, t.id) }));
  for (const x of caps) console.log(`  ok ${x.rel} ${x.st.uniqueColors} cols, ${x.st.opaquePixels} px, ${x.st.orphans} orphans${x.c.weaponId === 'wpn_flame' ? ', zero-blue' : ''}`);
  for (const x of trophies) console.log(`  ok ${x.rel} ${x.st.uniqueColors} cols, ${x.st.opaquePixels} px`);
  const { main: buildTrophies } = await import('../uiart/build_trophy_icons.mjs');
  buildTrophies({ check: true });
  if (preview && existsSync(join(ROOT, 'agents'))) writePreview(b, caps);
  console.log(`[W3D] --check OK: ${caps.length} Rank-III sources + ${trophies.length} trophy sources`);
}

function writePreview(b, caps) {
  const S = 6, gap = 10, pad = 12;
  const cell = 28 * S;
  const W = pad * 2 + 3 * (cell * 2 + gap) + 2 * 24;
  const H = pad * 2 + 5 * (cell + gap);
  const img = blank(W, H);
  fillRect(img, 0, 0, W, H, [28, 32, 44]);
  caps.forEach(({ c, img: r3 }, i) => {
    const spec = b.FAMILY_SPECS.find((f) => f.familyId === c.familyId);
    const r1 = readPng(join(SRC_DIR, `family_${c.familyId}.png`));
    const row = Math.floor(i / 3), col = i % 3;
    const x0 = pad + col * (cell * 2 + gap + 24), y0 = pad + row * (cell + gap);
    blit(img, scaleNearest(b.__w3dBuildRankedIcon(r1, spec, 3), S), x0, y0);
    blit(img, scaleNearest(b.__w3dBuildRankedIcon(r3, spec, 3), S), x0 + cell + gap, y0);
  });
  mkdirSync(RAW_DIR, { recursive: true });
  const out = join(RAW_DIR, 'preview_r1_vs_r3_gold_6x.png');
  writePng(out, img);
  console.log(`  preview -> ${out}`);
}

// ── CLI ───────────────────────────────────────────────────────────────────────────────────────────────────────────
const argv = process.argv.slice(2);
const mode = argv.find((a) => a.startsWith('--')) ?? '--build';
const rest = argv.filter((a) => !a.startsWith('--'));
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (mode === '--generate') {
    const mod = await loadApi();
    const b0 = await mod.getBalance();
    const api = { getBalance: mod.getBalance, __w3dApiFetch: mod.__w3dApiFetch, __w3dPoll: mod.__w3dPoll, usd0: b0.credits?.usd };
    if (api.usd0 !== 10) throw new Error(`ABORT: USD credit ${api.usd0} != 10 at start`);
    console.log(`[W3D] balance ${b0.subscription?.generations} gens, usd ${b0.credits?.usd}, lane ${laneSpent()}/${LANE_CAP}`);
    const sel = rest.length ? JOBS.filter((j) => rest.includes(j.cacheKey) || rest.includes(j.id)) : JOBS.slice(0, BASE_JOB_COUNT);
    if (!sel.length) throw new Error(`no jobs match ${rest.join(' ')}`);
    for (const j of sel) {
      try {
        await runJob(j, api);
      } catch (err) {
        if (String(err?.message).startsWith('ABORT') || ![400, 422].includes(err?.status)) throw err;
        console.log(`    -> HTTP ${err.status} on ${j.cacheKey}, skipped: ${String(err.message).slice(0, 300)}`);
        continue;
      }
      console.log(`    sheet ${contactSheet(j)}`);
    }
    const b1 = await api.getBalance();
    console.log(`[W3D] done: lane ${laneSpent()}/${LANE_CAP}, balance ${b1.subscription?.generations} gens, usd ${b1.credits?.usd}`);
  } else if (mode === '--sheets') {
    for (const j of JOBS.filter((q) => !rest.length || rest.includes(q.cacheKey) || rest.includes(q.id))) console.log(contactSheet(j) ?? `  (no cache) ${j.cacheKey}`);
  } else if (mode === '--dry') {
    for (const j of JOBS) { const bd = j.body(); console.log(`  ${j.cacheKey} ${bd.image_size.width}x${bd.image_size.height} pal ${bd.target_palette.colors.length} seed ${bd.seed}${bd.style_image ? ' +style' : ''}`); }
    console.log(`  ${JOBS.length} jobs (${BASE_JOB_COUNT} base), guard ${JOBS.length * EST_COST}/${LANE_CAP}, lane spent ${laneSpent()}`);
  } else if (mode === '--curate') {
    await curate(rest);
  } else if (mode === '--build') {
    const b = await loadOverhaulBuilder();
    for (const c of CAPSTONES) validateCapstone(b, c.familyId, c.weaponId);
    const { main: buildTrophies } = await import('../uiart/build_trophy_icons.mjs');
    buildTrophies({ check: false });
    console.log('[W3D] build OK');
  } else if (mode === '--check') {
    await check();
  } else if (mode === '--preview') {
    const b = await loadOverhaulBuilder();
    writePreview(b, CAPSTONES.map((c) => ({ c, ...validateCapstone(b, c.familyId, c.weaponId) })));
  } else {
    console.error('usage: node tools/artgen/pixellab_w3d_trophy_capstone.mjs [--generate|--sheets|--curate|--build|--check|--dry] [ids...]');
    process.exit(1);
  }
}
