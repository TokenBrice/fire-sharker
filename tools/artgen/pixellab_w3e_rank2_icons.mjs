#!/usr/bin/env node
// Lane W3E (P9) — 15 bespoke Rank-II Overhaul inner icons (PixelLab, native 24×24, borderless).
//
// Each Weapon Overhaul family (`FAMILY_SPECS` in tools/uiart/build_overhaul_icons.mjs) gets its own stepped-up
// Rank-II illustration `assets/ui/refit/sources/family_<familyId>_r2.png` instead of reusing the Rank-I source
// inside the brass bezel. Sources follow the Rank-I convention: 24×24, transparent (binary alpha) background,
// strictly within the builder's `ALLOWED_HEX` and each weapon's `WEAPON_PROFILES` sub-palette (wpn_flame: zero blue).
// The Coordinator wires them into `buildRankedIcon(..., 2)`; this script never touches the builder or its outputs.
//
// Modes:
//   --generate [familyId ...]  Cached, strictly sequential PixelLab `/generate-image-v2` calls into the gitignored
//                              `agents/pixellab-upgrade/w3e/` (LANE_CAP 260 gens, EST_COST 15 guard, MIN_LEFT 50
//                              subscription floor, USD credit must stay 10, every usage record `generations`;
//                              `background_job_id` persisted before polling), then writes the contact sheets.
//   --sheets [familyId ...]    Rebuild 4× labelled candidate contact sheets from the raw cache (zero API calls).
//   --curate [familyId ...]    Clean the curated candidates (binary alpha, weapon-palette snap, speck removal) into
//                              the committed 1× sources. Needs the raw cache only (zero API calls).
//   --build (default)          Offline: validates every committed `_r2` source and rewrites it in canonical
//                              `encodePng` form (zero API, zero `agents/`).
//   --check                    Offline: verifies all 15 sources (24×24, binary alpha, 0 magenta, ALLOWED_HEX,
//                              weapon sub-palette, wpn_flame zero-blue, distinct from R1, canonical bytes, pinned
//                              SHA-256) and that the brass Rank-II composite builds cleanly; exits non-zero on drift.
//   --preview                  6× R1 (steel) | current R2 (R1 art in brass) | new R2 (brass) comparison under
//                              `agents/pixellab-upgrade/w3e/preview_r1_vs_r2_6x.png` (zero API calls).

import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isMain } from '../gfx/cli.mjs';
import { encodePng, readPng, writePng } from '../gfx/png.mjs';
import { hexToRgb, oklabDistSq, rgbToHex, rgbToHsv, rgbToOklab, selectPaletteColors } from './clean.mjs';
import { auditAsset } from './nb3.mjs';

const REPO_ROOT = resolve(fileURLToPath(new URL('.', import.meta.url)), '..', '..');
const RAW_DIR = join(REPO_ROOT, 'agents', 'pixellab-upgrade', 'w3e');
const SHEETS_DIR = join(RAW_DIR, 'sheets');
const SRC_DIR = join(REPO_ROOT, 'assets', 'ui', 'refit', 'sources');
export const LANE_CAP = 260;
const EST_COST = 15;
const MIN_LEFT = 50;
const USD_EXPECTED = 10;
const SIZE = 24;
const MIN_DIFF_PCT = 15;
const MIN_DIFF_PX = 80;

// The overhaul builder keeps its palette tables and `buildRankedIcon` module-private; an in-memory load hook
// re-exports them (the file on disk is untouched), so validation and previews use the exact Coordinator rules.
// The same hook exposes the shared PixelLab client's `apiFetch` / `pollBackgroundJob` for job-id persistence.
const BUILDER_URL = new URL('../uiart/build_overhaul_icons.mjs', import.meta.url).href;
const CLIENT_URL = new URL('./pixellab.mjs', import.meta.url).href;
registerHooks({
  load(url, context, nextLoad) {
    const r = nextLoad(url, context);
    if (url === BUILDER_URL) {
      return { ...r, source: `${String(r.source)}\nexport { WEAPON_PROFILES as __w3eProfiles, ALLOWED_HEX as __w3eAllowedHex, UNITS as __w3eUnits, DARK_WELL as __w3eDarkWell, buildRankedIcon as __w3eBuildRankedIcon };\n` };
    }
    if (url === CLIENT_URL) {
      return { ...r, source: `${String(r.source)}\nexport { apiFetch as __w3eApiFetch, pollBackgroundJob as __w3ePollBackgroundJob };\n` };
    }
    return r;
  },
});
const B = await import(BUILDER_URL);
const { FAMILY_SPECS } = B;
const PROFILES = B.__w3eProfiles;
const ALLOWED_HEX = B.__w3eAllowedHex;
const UNITS = B.__w3eUnits;
const DARK_WELL = B.__w3eDarkWell;
const buildRankedIcon = B.__w3eBuildRankedIcon;
if (FAMILY_SPECS.length !== 15 || !PROFILES || !ALLOWED_HEX || !buildRankedIcon) throw new Error('overhaul builder exports changed');

/** Weapon sub-palette exactly as the builder snaps / validates (wpn_flame's is the zero-blue set). */
function weaponPalette(weaponId) {
  const p = PROFILES[weaponId];
  return selectPaletteColors(UNITS, { subPalettes: p.subPalettes, includeShared: true, extraColors: p.extraColors });
}

// ── Jobs: one Rank-II brief per family, aligned with each family's Rank-II card ───────────────────────────────────

const HEAD = '16-bit military arcade shoot-em-up weapon upgrade menu icon, one bold emblem filling the square canvas with a 1 px clear margin,';
const TAIL = 'Rank II upgrade: visibly heavier, doubled and more energised than the basic version, crisp hard-edged pixel clusters, no anti-aliasing, no dither, top-left key light, selective dark navy outline, no text, no letters, no frame, no border, no background, isolated on a transparent background';
const NO_BLUE = 'strictly warm colours only: dark iron, rust, orange, amber, gold and white-hot yellow, absolutely no blue, no cyan, no purple';

/** familyId -> Rank-II card and the emblem brief (R1 motif -> stepped-up R2 motif). */
const BRIEFS = {
  spread_flak: { card: 'Flak Puffs', seed: 39101, text: 'a dark steel flak shell bursting into three overlapping round cyan and white smoke-puff rings with a bright cyan starburst core, small gold sparks, the puffs hang in the air' },
  spread_buckshot: { card: 'Overpressure', seed: 39102, text: 'a heavy double-barrelled dark steel shotgun muzzle pointing diagonally up-right firing a tight cone of glowing cyan pellets, a bright white and cyan overpressure shockwave ring blasting out of the muzzle, small gold sparks' },
  spread_ricochet: { card: 'Wall-Bank', seed: 39103, text: 'two glowing cyan energy pellet streaks zig-zagging upward, bouncing off two short vertical dark steel wall plates on the left and right sides, bright white and gold impact sparks at every bounce point' },
  flame_napalm: { card: 'Slag Anchors', seed: 39201, text: 'a dark foundry-iron napalm canister tilted at the top pouring fire onto a pool of burning ground, two glowing molten orange slag anchor spikes planted upright in the flames', warm: true },
  flame_backdraft: { card: 'Return to Sender', seed: 39202, text: 'a swirling ring vortex of orange and gold fire catching a dark iron missile and flinging it back out, the missile reversed with a curved U-turn flame trail behind it', warm: true },
  flame_lance: { card: 'Heat Build', seed: 39203, text: 'a heavy dark iron flame-lance nozzle with stacked cooling fins at the lower left firing a long narrow focused white-hot and orange flame jet diagonally to the upper right, three glowing amber heat rings stacked along the jet', warm: true },
  beam_rail: { card: 'Harmonic Lock', seed: 39301, text: 'a dark steel twin-rail beam cannon at the lower left pointing diagonally up-right, firing a bright emerald green beam that ends in a glowing green square lock-on target bracket at the upper right' },
  beam_arc: { card: 'Live Nodes', seed: 39302, text: 'a dark steel tesla coil emitter tower in the centre throwing crackling emerald green lightning arcs to two small glowing round green energy orb nodes on its left and right' },
  beam_refr: { card: 'Prism Split', seed: 39303, text: 'a faceted glowing emerald green crystal prism near the bottom splitting one bright green beam into four straight green rays fanning upward, each outer ray forking once more' },
  seeker_macross: { card: 'Counter-Battery', seed: 39401, text: 'three dark steel missiles with olive bodies flying upward in a fan, a crackling lime-green and yellow static electric zig-zag bolt jamming across in front of them, small sparks' },
  seeker_breach: { card: 'Long Lock', seed: 39402, text: 'a dark steel guided missile with an olive body flying diagonally up-right into a large lime-green targeting reticle circle with four corner brackets, small olive armour plate shards flying off where it hits' },
  seeker_salvo: { card: 'Picket Line', seed: 39403, text: 'three small dark steel and olive interceptor micro-missiles side by side in a horizontal row pointing up, joined by a glowing lime-green energy screen bar across their noses, small yellow sparks' },
  flamer_hydra: { card: 'Wide Wings', seed: 39501, text: 'a central dark steel flame nozzle at the bottom spraying two wide sweeping red and orange flame wings that curve out to the left and right, each wing leaving a burning trail of fire, bright yellow hot cores' },
  flamer_nova: { card: 'Recycler', seed: 39502, text: 'a white-hot yellow and orange solar fireball in the centre with a thick red flame circular arrow looping all the way around it like a recycle loop, a small dark steel bomb silhouette in the fireball core' },
  flamer_dragon: { card: 'Dragon Lance', seed: 39503, text: 'an armoured red dragon head on the left breathing a long narrow piercing lance of white-hot yellow flame to the right that ends in a sharp spear tip, red and orange scales, glowing eye' },
};
const FAMILY_BY_ID = new Map(FAMILY_SPECS.map((s) => [s.familyId, s]));
for (const id of Object.keys(BRIEFS)) if (!FAMILY_BY_ID.has(id)) throw new Error(`unknown familyId ${id}`);

/** Jobs (base + rerolls). `key` is the cache dir; `ref` passes the R1 source as a reference image. */
const JOBS = [];
for (const s of FAMILY_SPECS) {
  JOBS.push({ familyId: s.familyId, key: `w3e_${s.familyId}`, seed: BRIEFS[s.familyId].seed, ref: true, text: BRIEFS[s.familyId].text });
}
// Rerolls (appended after inspecting the first contact sheets).
// Round 1 misses: macross / salvo came back as 64 near-identical blobs (the R1 reference dominated); napalm and
// dragon hugged the canvas edges or cloned R1; nova's loop read small and dim. No reference image, sharper briefs.
const REROLLS = [
  { familyId: 'seeker_macross', key: 'w3e_seeker_macross_r2', seed: 39411, ref: false, text: 'four slim olive-green missiles with dark steel nose cones flying straight upward and spreading out in a fan, bright yellow exhaust sparks at their tails, a jagged lime-green and yellow lightning bolt crackling horizontally across the middle of the fan, every missile clearly separate' },
  { familyId: 'seeker_salvo', key: 'w3e_seeker_salvo_r2', seed: 39412, ref: false, text: 'three slim dark steel micro-missiles with olive bodies flying upward side by side in a row, small lime-green exhaust flames under each, a thin glowing lime-green energy barrier bar stretched horizontally just above their nose tips, small yellow sparks, the missiles clearly separate' },
  { familyId: 'flame_napalm', key: 'w3e_flame_napalm_r2', seed: 39211, ref: false, text: 'a small dark foundry-iron napalm canister at the upper left tipping fire down onto a compact oval pool of burning ground at the bottom, two tall glowing molten orange slag spikes standing upright in the fire pool, clear empty space around the emblem' },
  { familyId: 'flamer_nova', key: 'w3e_flamer_nova_r2', seed: 39511, ref: false, text: 'a large white-hot yellow solar fireball with orange and red rays, a thick red flame circular arrow looping around it like a recycle symbol with a clear arrow head, the fireball fills most of the emblem' },
  // Round 2: macross still read as a crown, salvo's missiles too dark, rail #9's cannon darker than R1.
  { familyId: 'seeker_macross', key: 'w3e_seeker_macross_r3', seed: 39421, ref: false, text: 'five homing missiles launched from one point at the bottom centre fanning upward and outward like a firework burst, each missile a small pale steel body with an olive stripe trailing a long curving lime-green smoke trail, tiny yellow electric spark crackles between the missile tips' },
  { familyId: 'seeker_salvo', key: 'w3e_seeker_salvo_r3', seed: 39422, ref: false, text: 'three pale steel interceptor micro-missiles with olive fins pointing straight up side by side, bright lime-green exhaust flames under each, a glowing lime-green and yellow energy barrier bar floating horizontally above their tips, clear dark gaps between the missiles' },
  { familyId: 'beam_rail', key: 'w3e_beam_rail_r2', seed: 39311, ref: true, text: 'a pale polished steel twin-rail beam cannon with a glowing emerald energy core, lying diagonally from the lower left pointing to the upper right, firing a bright emerald green beam into a glowing green square lock-on target bracket at the upper right' },
  // Round 3: salvo's "row of missiles" keeps collapsing into blocks; try R1's diagonal flight instead.
  { familyId: 'seeker_salvo', key: 'w3e_seeker_salvo_r4', seed: 39432, ref: false, text: 'two slim pale steel micro-missiles with olive stripes flying diagonally toward the upper right in parallel, small bright lime-green exhaust flames behind them, a glowing lime-green energy screen wall bar standing just in front of their nose tips across the upper right, small yellow sparks' },
  { familyId: 'flamer_dragon', key: 'w3e_flamer_dragon_r2', seed: 39511, ref: false, text: 'side view of a fierce armoured red dragon head with two gold horns on the left, jaws open, breathing a long straight narrow white-hot yellow flame lance to the right that ends in a sharp pointed spear tip, glowing yellow eye, dark steel armour plates on the neck' },
];
for (const r of REROLLS) JOBS.push(r);

function jobBody(j, pngFileToApiImage) {
  const s = FAMILY_BY_ID.get(j.familyId);
  const b = BRIEFS[j.familyId];
  const pal = weaponPalette(s.weaponId).map((e) => e.hex);
  const r1 = join(SRC_DIR, `family_${j.familyId}.png`);
  const body = {
    description: `${HEAD} ${j.text}, ${b.warm ? `${NO_BLUE}, ` : ''}${TAIL}`,
    image_size: { width: SIZE, height: SIZE },
    no_background: true,
    target_palette: { colors: pal, max_colors: 16 },
    seed: j.seed,
  };
  if (j.ref && pngFileToApiImage) {
    body.reference_images = [{
      image: pngFileToApiImage(r1),
      size: { width: SIZE, height: SIZE },
      usage_description: 'the Rank I version of this same weapon upgrade emblem: keep its weapon family, colours and pixel-art style, but draw a clearly different, more powerful Rank II design',
    }];
  }
  return body;
}

// ── Curated picks (filled in after inspecting the contact sheets) ─────────────────────────────────────────────────
/** familyId -> { key: cache dir, index: candidate, speck?: min 8-connected island px (default 2), dx?, dy? } */
export const CURATED = {
  spread_flak: { key: 'w3e_spread_flak', index: 33 },
  spread_buckshot: { key: 'w3e_spread_buckshot', index: 18 },
  spread_ricochet: { key: 'w3e_spread_ricochet', index: 22 },
  flame_backdraft: { key: 'w3e_flame_backdraft', index: 60 },
  flame_lance: { key: 'w3e_flame_lance', index: 47 },
  beam_rail: { key: 'w3e_beam_rail_r2', index: 15 },
  beam_arc: { key: 'w3e_beam_arc', index: 35 },
  beam_refr: { key: 'w3e_beam_refr', index: 36 },
  seeker_breach: { key: 'w3e_seeker_breach', index: 15 },
  flamer_hydra: { key: 'w3e_flamer_hydra', index: 47 },
  flame_napalm: { key: 'w3e_flame_napalm', index: 21 },
  flamer_nova: { key: 'w3e_flamer_nova_r2', index: 47 },
  flamer_dragon: { key: 'w3e_flamer_dragon_r2', index: 16 },
  seeker_macross: { key: 'w3e_seeker_macross_r3', index: 53 },
  seeker_salvo: { key: 'w3e_seeker_salvo_r4', index: 25 },
};

/** SHA-256 of the committed `_r2` sources (canonical `encodePng` bytes), pinned after curation. */
export const PINNED = {
  spread_flak: 'f0385c3e09b8fa8e19ba7c11cc33d8bc0daffb27673c0753ad3fcd8378844b80',
  spread_buckshot: '896820e41ccab7dace4714b92cfc17cba8089f5ca3a6adf3d9715f49bde2bdff',
  spread_ricochet: '352002ff06aa0f93570b32211ecdea22f86409893ba546f4474534de072584fb',
  flame_napalm: '2e34edfa9f2b9816208285384cf82de91fe78445164653e561f049eb5f845201',
  flame_backdraft: 'fc4f2ddf661d1b376744efa407f575c57868dd83c4b497d1bf70ffc1b9a06bd3',
  flame_lance: 'e200b1a1ecb751d34d1e14d65155dbff4ffff81f52e15033cd7a580f66b2a5d9',
  beam_rail: '5b49ac0f56115dbfb7e348630e36c53a802ba897d13a5c5a39fa84a58ee6ffcd',
  beam_arc: '5e6412495922612c4a52bcf4763c051c0d3cec2f6a8fd36e7aa5108a694e806f',
  beam_refr: '182676193abbdb6dd873f16ccf1fc830f239d4db8e152a251b06bb96d599e070',
  seeker_macross: '2ed10178e89dfaae7f0c46f45358d0958a35d345ccbbccaca4e6c2b763ac82d7',
  seeker_breach: '9f9ef452bb745cd9c5c6097f1223bef82bf187e3a6c1791ef0e8b696c3f5c2d8',
  seeker_salvo: '4a9154990992a636dd2909ec931dc544330c12305bd59a3562e793f0934cdde8',
  flamer_hydra: 'c626d2e51f18add8fb475b39e4140fe3aea41a507309ad22513819c8a2e9bfe6',
  flamer_nova: 'bc2d3a6ba52932ba94e785d878384558160f38203cb4569efbd74dc1a8445995',
  flamer_dragon: '037a77f654458678f9acd1cd217ee4381add28a260cce023d4cc3258cc7fa4a7',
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
const ledger = (cacheKey, endpoint, usage) => {
  mkdirSync(RAW_DIR, { recursive: true });
  appendFileSync(ledgerPath(), `${JSON.stringify({ ts: new Date().toISOString(), cacheKey, endpoint, usage })}\n`);
  if (usage?.type !== 'generations') throw new Error(`ABORT: usage type ${usage?.type} on ${cacheKey}`);
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function collectJob(api, j, jobId) {
  console.log(`    -> polling job ${jobId} for ${j.key}`);
  const job = await api.__w3ePollBackgroundJob(jobId, { intervalMs: 4000, timeoutMs: 25 * 60 * 1000 });
  const dir = join(RAW_DIR, j.key);
  const usage = job.usage ? [job.usage] : [];
  for (const u of usage) ledger(j.key, '/generate-image-v2:job', u);
  const images = job.last_response?.images ?? (job.last_response?.image ? [job.last_response.image] : null);
  if (!Array.isArray(images)) throw new Error(`ABORT: unexpected job response keys on ${j.key}: ${Object.keys(job.last_response ?? {})}`);
  const files = [];
  for (let i = 0; i < images.length; i++) {
    const item = images[i];
    const p = join(dir, `raw_${i}.png`);
    const b64 = typeof item === 'string' ? (item.startsWith('http') ? null : item) : item?.base64;
    const url = typeof item === 'string' ? (item.startsWith('http') ? item : null) : item?.url;
    if (b64) writeFileSync(p, Buffer.from(b64.includes(',') ? b64.split(',').pop() : b64, 'base64'));
    else if (url) {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`download failed (${res.status}) for ${j.key}#${i}`);
      writeFileSync(p, Buffer.from(await res.arrayBuffer()));
    } else continue;
    files.push(`raw_${i}.png`);
  }
  const meta = { cacheKey: j.key, endpoint: '/generate-image-v2', createdAt: new Date().toISOString(), usage, files, jobId };
  writeFileSync(join(dir, 'meta.json'), JSON.stringify(meta, null, 2));
  return meta;
}

async function runJob(api, j) {
  const dir = join(RAW_DIR, j.key);
  const metaPath = join(dir, 'meta.json');
  const jobPath = join(dir, 'job.json');
  if (existsSync(metaPath)) {
    console.log(`  [cache] ${j.key}`);
    return JSON.parse(readFileSync(metaPath, 'utf8'));
  }
  if (existsSync(jobPath)) return collectJob(api, j, JSON.parse(readFileSync(jobPath, 'utf8')).jobId);
  for (let attempt = 0; attempt <= 4; attempt++) {
    const spent = laneSpent();
    if (spent + EST_COST > LANE_CAP) throw new Error(`ABORT: lane cap (${spent} + ${EST_COST} > ${LANE_CAP}) before ${j.key}`);
    const bal = await api.getBalance();
    const left = Number(bal.subscription?.generations ?? 0);
    const usd = bal.credits?.usd;
    if (!(left >= EST_COST + MIN_LEFT)) throw new Error(`ABORT: subscription ${left} < ${EST_COST} + ${MIN_LEFT} before ${j.key}`);
    if (usd !== USD_EXPECTED) throw new Error(`ABORT: USD credit is ${JSON.stringify(usd)}, expected ${USD_EXPECTED}`);
    console.log(`  [gen] ${j.key} | lane ${spent}/${LANE_CAP} | sub ${left.toFixed(1)} | usd ${usd}`);
    const body = jobBody(j, api.pngFileToApiImage);
    mkdirSync(dir, { recursive: true });
    const onDisk = JSON.parse(JSON.stringify(body));
    for (const r of onDisk.reference_images ?? []) r.image.base64 = `<${r.image.base64.length} b64 chars>`;
    writeFileSync(join(dir, 'request.json'), JSON.stringify({ endpoint: '/generate-image-v2', body: onDisk }, null, 2));
    let initial;
    try {
      initial = await api.__w3eApiFetch('/generate-image-v2', { method: 'POST', body });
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
    if (initial?.usage) ledger(j.key, '/generate-image-v2', initial.usage);
    if (!initial?.background_job_id) throw new Error(`ABORT: no background_job_id for ${j.key}`);
    writeFileSync(jobPath, JSON.stringify({ jobId: initial.background_job_id, postedAt: new Date().toISOString() }, null, 2));
    const meta = await collectJob(api, j, initial.background_job_id);
    console.log(`    -> ${meta.files.length} candidates, usage ${JSON.stringify(meta.usage)} | lane ${laneSpent()}/${LANE_CAP}`);
    return meta;
  }
  throw new Error(`unreachable: ${j.key}`);
}

// ── Raster helpers ────────────────────────────────────────────────────────────────────────────────────────────────

const blank = (w, h) => ({ width: w, height: h, data: new Uint8Array(w * h * 4) });
const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');
function fill(img, x0, y0, w, h, rgb) {
  for (let y = Math.max(0, y0); y < Math.min(img.height, y0 + h); y++) {
    for (let x = Math.max(0, x0); x < Math.min(img.width, x0 + w); x++) img.data.set([...rgb, 255], (y * img.width + x) * 4);
  }
}
function blitK(dst, src, ox, oy, k) {
  for (let y = 0; y < src.height * k; y++) for (let x = 0; x < src.width * k; x++) {
    const s = (Math.floor(y / k) * src.width + Math.floor(x / k)) * 4;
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
  9: ['111', '101', '111', '001', '111'], '%': ['101', '001', '010', '100', '101'], R: ['110', '101', '110', '101', '101'],
  ' ': ['000', '000', '000', '000', '000'], '-': ['000', '000', '111', '000', '000'],
};
function label(img, text, x, y, k = 2, rgb = [255, 255, 255]) {
  let cx = x;
  for (const ch of String(text)) {
    const g = FONT[ch];
    if (g) for (let r = 0; r < 5; r++) for (let c = 0; c < 3; c++) if (g[r][c] === '1') fill(img, cx + c * k, y + r * k, k, k, rgb);
    cx += 4 * k;
  }
}

/** Binary alpha + nearest weapon-palette colour (OKLab) + drop 8-connected islands smaller than `speck`. */
function cleanCandidate(img, weaponId, { speck = 2, dx = 0, dy = 0 } = {}) {
  if (img.width !== SIZE || img.height !== SIZE) throw new Error(`candidate is ${img.width}x${img.height}, expected ${SIZE}x${SIZE}`);
  const pal = weaponPalette(weaponId);
  const out = blank(SIZE, SIZE);
  const cache = new Map();
  for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
    const sx = x - dx, sy = y - dy;
    if (sx < 0 || sy < 0 || sx >= SIZE || sy >= SIZE) continue;
    const o = (sy * SIZE + sx) * 4;
    if (img.data[o + 3] < 128) continue;
    const key = rgbToHex(img.data[o], img.data[o + 1], img.data[o + 2]);
    let hx = cache.get(key);
    if (!hx) {
      const lab = rgbToOklab(img.data[o], img.data[o + 1], img.data[o + 2]);
      let best = null, bd = Infinity;
      for (const e of pal) { const d = oklabDistSq(lab, e.lab); if (d < bd) { bd = d; best = e.hex; } }
      hx = best;
      cache.set(key, hx);
    }
    out.data.set([...hexToRgb(hx), 255], (y * SIZE + x) * 4);
  }
  // Speck removal
  const on = (i) => out.data[i * 4 + 3] === 255;
  const seen = new Uint8Array(SIZE * SIZE);
  for (let i = 0; i < SIZE * SIZE; i++) {
    if (!on(i) || seen[i]) continue;
    const comp = [i];
    seen[i] = 1;
    for (let k = 0; k < comp.length; k++) {
      const x = comp[k] % SIZE, y = Math.floor(comp[k] / SIZE);
      for (let ny = y - 1; ny <= y + 1; ny++) for (let nx = x - 1; nx <= x + 1; nx++) {
        if (nx < 0 || ny < 0 || nx >= SIZE || ny >= SIZE) continue;
        const j = ny * SIZE + nx;
        if (on(j) && !seen[j]) { seen[j] = 1; comp.push(j); }
      }
    }
    if (comp.length < speck) for (const j of comp) out.data.fill(0, j * 4, j * 4 + 4);
  }
  return out;
}

/** Pixel difference over the union of opaque pixels of either image. */
function diffVsR1(a, b) {
  let union = 0, changed = 0;
  for (let i = 0; i < SIZE * SIZE; i++) {
    const oa = a.data[i * 4 + 3] >= 128, ob = b.data[i * 4 + 3] >= 128;
    if (!oa && !ob) continue;
    union++;
    if (oa !== ob || a.data[i * 4] !== b.data[i * 4] || a.data[i * 4 + 1] !== b.data[i * 4 + 1] || a.data[i * 4 + 2] !== b.data[i * 4 + 2]) changed++;
  }
  return { changed, union, pct: union ? (100 * changed) / union : 0 };
}

/** Opaque emblem pixels hidden under the Rank-II pip tray (wrapped x 18..24, y 22..25 → inner x 16..22, y 20..23). */
function pipOverlap(img) {
  let n = 0;
  for (let y = 20; y <= 23; y++) for (let x = 16; x <= 22; x++) if (img.data[(y * SIZE + x) * 4 + 3] >= 128) n++;
  return n;
}

const rawFiles = (key) => {
  const metaPath = join(RAW_DIR, key, 'meta.json');
  if (!existsSync(metaPath)) return [];
  return JSON.parse(readFileSync(metaPath, 'utf8')).files.map((f) => join(RAW_DIR, key, f.split('/').pop()));
};

/** 4× labelled sheet: R1 first, then every candidate cleaned (label = index, diff% vs R1 below). */
function contactSheet(j) {
  const files = rawFiles(j.key);
  if (!files.length) return null;
  const spec = FAMILY_BY_ID.get(j.familyId);
  const r1 = readPng(join(SRC_DIR, `family_${j.familyId}.png`));
  const cells = [{ lab: 'R1', img: r1, sub: '' }];
  files.forEach((f, i) => {
    const c = cleanCandidate(readPng(f), spec.weaponId);
    cells.push({ lab: String(i), img: c, sub: `${Math.round(diffVsR1(r1, c).pct)}%` });
  });
  const K = 4, cw = SIZE * K + 8, ch = SIZE * K + 34;
  const cols = Math.min(cells.length, 8);
  const rows = Math.ceil(cells.length / cols);
  const out = blank(cols * cw, rows * ch);
  fill(out, 0, 0, out.width, out.height, [40, 40, 48]);
  cells.forEach((c, i) => {
    const x = (i % cols) * cw, y = Math.floor(i / cols) * ch;
    fill(out, x + 2, y + 2, cw - 4, 14, [16, 16, 24]);
    label(out, c.lab, x + 5, y + 4, 2, i === 0 ? [255, 200, 80] : [255, 255, 255]);
    fill(out, x + 4, y + 16, SIZE * K, SIZE * K, hexToRgb(DARK_WELL));
    blitK(out, c.img, x + 4, y + 16, K);
    label(out, c.sub, x + 5, y + 18 + SIZE * K, 2, [150, 220, 150]);
  });
  mkdirSync(SHEETS_DIR, { recursive: true });
  const p = join(SHEETS_DIR, `${j.key}_4x.png`);
  writePng(p, out);
  return p;
}

// ── Validation (shared by --build / --check / --curate) ───────────────────────────────────────────────────────────

function validateSource(spec, img) {
  const errs = [];
  const id = spec.familyId;
  if (img.width !== SIZE || img.height !== SIZE) errs.push(`${id}: ${img.width}x${img.height} != ${SIZE}x${SIZE}`);
  const st = auditAsset(img);
  if (st.semiAlphaPixels) errs.push(`${id}: ${st.semiAlphaPixels} semi-alpha px`);
  if (st.forbiddenMagenta) errs.push(`${id}: ${st.forbiddenMagenta} forbidden magenta px`);
  const off = st.colors.filter((c) => !ALLOWED_HEX.has(c.toLowerCase()));
  if (off.length) errs.push(`${id}: off ALLOWED_HEX ${off.join(',')}`);
  const sub = new Set([...weaponPalette(spec.weaponId).map((e) => e.hex), DARK_WELL]);
  const offSub = st.colors.filter((c) => !sub.has(c.toLowerCase()));
  if (offSub.length) errs.push(`${id}: off ${spec.weaponId} sub-palette ${offSub.join(',')}`);
  let blue = 0;
  if (spec.weaponId === 'wpn_flame') {
    // Saturated blue / cyan / cobalt hues (the builder-approved neutral `dark_metal` greys are only faintly cool).
    for (const c of st.colors) {
      const { h, s, v } = rgbToHsv(...hexToRgb(c));
      if (h >= 180 && h <= 260 && s > 0.35 && v > 0.2) blue++;
    }
    if (blue) errs.push(`${id}: ${blue} blue-dominant colours in wpn_flame`);
  }
  const r1 = readPng(join(SRC_DIR, `family_${id}.png`));
  const d = diffVsR1(r1, img);
  if (d.pct < MIN_DIFF_PCT || d.changed < MIN_DIFF_PX) errs.push(`${id}: too close to R1 (${d.changed} px, ${d.pct.toFixed(1)}%)`);
  // Exact Coordinator composite: the brass Rank-II icon must build within ALLOWED_HEX with 0 magenta / semi-alpha.
  const icon = buildRankedIcon(img, spec, 2);
  const ist = auditAsset(icon);
  const iconOff = ist.colors.filter((c) => !ALLOWED_HEX.has(c.toLowerCase()));
  if (icon.width !== 28 || ist.semiAlphaPixels || ist.forbiddenMagenta || iconOff.length) errs.push(`${id}: rank-2 composite invalid (${iconOff.join(',')})`);
  return { errs, st, d, blueColours: blue, pip: pipOverlap(img) };
}

// ── Modes ─────────────────────────────────────────────────────────────────────────────────────────────────────────

async function modeGenerate(ids) {
  const api = await import(CLIENT_URL);
  if (!api.__w3eApiFetch) throw new Error('client hook missing');
  const sel = ids.length ? JOBS.filter((j) => ids.includes(j.familyId) || ids.includes(j.key)) : JOBS;
  if (!sel.length) throw new Error(`no jobs match ${ids.join(',')}`);
  mkdirSync(RAW_DIR, { recursive: true });
  const bal0 = await api.getBalance();
  console.log(`[w3e] start lane ${laneSpent()}/${LANE_CAP} | sub ${bal0.subscription?.generations} | usd ${bal0.credits?.usd}`);
  for (const j of sel) {
    await runJob(api, j);
    console.log(`    sheet ${contactSheet(j)}`);
  }
  const bal1 = await api.getBalance();
  console.log(`[w3e] end lane ${laneSpent()}/${LANE_CAP} | sub ${bal1.subscription?.generations} | usd ${bal1.credits?.usd}`);
}

function modeSheets(ids) {
  for (const j of JOBS) if (!ids.length || ids.includes(j.familyId) || ids.includes(j.key)) {
    const p = contactSheet(j);
    if (p) console.log(p);
  }
}

function modeCurate(ids) {
  for (const [id, c] of Object.entries(CURATED)) {
    if (ids.length && !ids.includes(id)) continue;
    const spec = FAMILY_BY_ID.get(id);
    const file = join(RAW_DIR, c.key, `raw_${c.index}.png`);
    if (!existsSync(file)) throw new Error(`${id}: missing raw candidate ${file}`);
    const img = cleanCandidate(readPng(file), spec.weaponId, c);
    const v = validateSource(spec, img);
    if (v.errs.length) throw new Error(v.errs.join('\n'));
    writePng(join(SRC_DIR, `family_${id}_r2.png`), img);
    console.log(`  curated family_${id}_r2.png <- ${c.key}#${c.index} (${v.st.opaquePixels} px, ${v.st.uniqueColors} cols, diff ${v.d.pct.toFixed(1)}%, pip overlap ${v.pip})`);
  }
}

function modeBuildCheck(check) {
  const errs = [];
  const rows = [];
  for (const spec of FAMILY_SPECS) {
    const rel = `assets/ui/refit/sources/family_${spec.familyId}_r2.png`;
    const path = join(REPO_ROOT, rel);
    if (!existsSync(path)) { errs.push(`missing ${rel}`); continue; }
    const buf = readFileSync(path);
    const img = readPng(path);
    const v = validateSource(spec, img);
    errs.push(...v.errs);
    const canon = encodePng(img);
    const hash = sha256(canon);
    if (check) {
      if (!canon.equals(buf)) errs.push(`${rel}: not in canonical encodePng form (run --build)`);
      if (PINNED[spec.familyId] !== hash) errs.push(`${rel}: sha256 ${hash} != pinned ${PINNED[spec.familyId]}`);
      const r1buf = readFileSync(join(SRC_DIR, `family_${spec.familyId}.png`));
      if (r1buf.equals(buf)) errs.push(`${rel}: byte-identical to R1`);
    } else if (!canon.equals(buf)) {
      writeFileSync(path, canon);
    }
    rows.push({ familyId: spec.familyId, colors: v.st.uniqueColors, opaque: v.st.opaquePixels, diffPct: +v.d.pct.toFixed(1), diffPx: v.d.changed, flameBlue: spec.weaponId === 'wpn_flame' ? v.blueColours : '-', pipOverlap: v.pip, sha256: hash });
  }
  console.table(rows);
  if (errs.length) {
    console.error(errs.join('\n'));
    process.exit(1);
  }
  if (!check) console.log(`PINNED = ${JSON.stringify(Object.fromEntries(rows.map((r) => [r.familyId, r.sha256])), null, 2)}`);
  console.log(`w3e rank2 icons ${check ? '--check' : '--build'} OK (${rows.length} sources)`);
}

function modePreview() {
  const K = 6, cell = 28 * K, gap = 10, pad = 12, colW = cell * 3 + gap * 2 + 24;
  const cols = 3;
  const W = pad * 2 + cols * colW;
  const H = pad * 2 + 5 * (cell + gap + 14);
  const out = blank(W, H);
  fill(out, 0, 0, W, H, [32, 32, 40]);
  FAMILY_SPECS.forEach((spec, n) => {
    const r1 = readPng(join(SRC_DIR, `family_${spec.familyId}.png`));
    const p2 = join(SRC_DIR, `family_${spec.familyId}_r2.png`);
    const r2 = existsSync(p2) ? readPng(p2) : null;
    const ox = pad + (n % cols) * colW, oy = pad + Math.floor(n / cols) * (cell + gap + 14);
    blitK(out, buildRankedIcon(r1, spec, 1), ox, oy, K);
    blitK(out, buildRankedIcon(r1, spec, 2), ox + cell + gap, oy, K);
    if (r2) blitK(out, buildRankedIcon(r2, spec, 2), ox + 2 * (cell + gap), oy, K);
    label(out, 'R1', ox + 4, oy + cell + 3, 2, [200, 210, 230]);
    label(out, 'R2', ox + cell + gap + 4, oy + cell + 3, 2, [140, 120, 90]);
    label(out, 'R2', ox + 2 * (cell + gap) + 4, oy + cell + 3, 2, [255, 210, 90]);
  });
  const p = join(RAW_DIR, 'preview_r1_vs_r2_6x.png');
  writePng(p, out);
  console.log(`preview: ${p} (columns per family: R1 steel | old R2 = R1 art in brass | new R2 brass)`);
}

/** `--zoom <familyId> i,j,..`: 6× shortlist, each candidate cleaned and wrapped in the real brass Rank-II bezel. */
function modeZoom(id, list) {
  const spec = FAMILY_BY_ID.get(id);
  if (!spec) throw new Error(`unknown familyId ${id}`);
  const key = list.includes(':') ? list.split(':')[0] : `w3e_${id}`;
  const idx = (list.includes(':') ? list.split(':')[1] : list).split(',').map(Number);
  const K = 6, cell = 28 * K, gap = 8;
  const r1 = readPng(join(SRC_DIR, `family_${id}.png`));
  const icons = [buildRankedIcon(r1, spec, 1), ...idx.map((i) => buildRankedIcon(cleanCandidate(readPng(join(RAW_DIR, key, `raw_${i}.png`)), spec.weaponId), spec, 2))];
  const out = blank(icons.length * (cell + gap) + gap, cell + 2 * gap + 14);
  fill(out, 0, 0, out.width, out.height, [32, 32, 40]);
  icons.forEach((ic, n) => {
    blitK(out, ic, gap + n * (cell + gap), gap, K);
    label(out, n === 0 ? 'R1' : idx[n - 1], gap + n * (cell + gap) + 2, gap + cell + 3, 2);
  });
  const p = join(SHEETS_DIR, `zoom_${id}.png`);
  writePng(p, out);
  console.log(p);
}

if (isMain(import.meta.url, {
  flags: ['--generate', '--sheets', '--curate', '--preview', '--zoom', '--dry', '--build', '--check'], positionals: true,
})) {
  const argv = process.argv.slice(2);
  const ids = argv.filter((a) => !a.startsWith('--'));
  if (argv.includes('--generate')) await modeGenerate(ids);
  else if (argv.includes('--sheets')) modeSheets(ids);
  else if (argv.includes('--curate')) modeCurate(ids);
  else if (argv.includes('--preview')) modePreview();
  else if (argv.includes('--zoom')) modeZoom(ids[0], ids[1]);
  else if (argv.includes('--dry')) for (const j of JOBS) { const b = jobBody(j, null); console.log(`${j.key} seed ${b.seed} pal ${b.target_palette.colors.length} | ${b.description.length} chars`); }
  else modeBuildCheck(argv.includes('--check'));
}
