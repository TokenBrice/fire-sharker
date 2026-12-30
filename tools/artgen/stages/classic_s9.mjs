// Classic Stage 9 "Glacier Pipe" terrain kit + landmark pack (task k9, assets only; no runtime wiring).
//
//   node tools/artgen/stages/classic_s9.mjs gen [cacheKey ...]   PixelLab jobs (cached, budgeted; see GEN below)
//   node tools/artgen/stages/classic_s9.mjs build [--evidence]     clean + palette-lock + coded geometry -> assets
//
// Outputs (deterministic given the gitignored raw cache under agents/graphics-review/phase1/p1c/raw/k9_*):
//   assets/tiles/classic_s9/kit.png + kit.json         16 x 16 tiles, index format of assets/tiles/pilot-p/classic_s2.json
//   assets/sprites/classic_s9-landmarks/manifest.json + landmarks.png   8 decorative set-pieces (v8p_lm_s9_*)
//   agents/graphics-review/rollout/k9/*.png            mock screens and contact sheets (--evidence)
//
// PixelLab handles the organic material (snow, sastrugi, bare ice, crevasses, rock, the four Wang corner sets, the
// icebreaker, the nunatak and the supply huts); this file codes the exact geometry: pipelines (straight, corner, T,
// valve, trestle) with hard cast shadows on snow, concrete pads, steel walkways, the woven fjord-water tone ramp,
// ice floes, the silos, pump station, derrick, mast and the wrecked snowcat.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { isMain } from '../../gfx/cli.mjs';
import { readPng, scaleNearest, writePng } from '../../gfx/png.mjs';
import { addHardCastShadow, analyzeImage, buildPaletteEntries, cleanImage, hexToRgb, rgbToOklab } from '../clean.mjs';
import { LANDMARK_SHADOW_ALPHA, LANDMARK_SHADOW_HEX, LANDMARK_SHADOW_K, LANDMARK_SHADOW_TIERS, heightShadowLen, recastSilhouetteShadow } from '../landmarkShadow.mjs';
import { DEFAULT_RAW_DIR, REPO_ROOT, generateCached, getBalance, pngFileToApiImage } from '../pixellab.mjs';

export const PAL = JSON.parse(readFileSync(join(REPO_ROOT, 'assets/palettes/classic_s9.json'), 'utf8'));
export const K = PAL.shared.black;
export const WATER = PAL.water.slice(0, 7); // SH, D0..D5
export const EDGE = PAL.water.slice(7); // floe shadow, floe body, ice-edge line
export const SNOW = PAL.ice.slice(0, 6); // S0 cast shadow .. S5 lit crest
export const ICE = PAL.ice.slice(6); // I0 sapphire crevasse .. I5 blue-white
export const ROCK = PAL.ground.slice(0, 5);
export const CONC = PAL.ground.slice(5);
export const { pipe: PIPE, steel: STEEL, hull: HULL } = PAL.structures;
const PIPE_RAMP = PIPE;
// f4: drift crest / cornice rim (snowfx[0..1]) and the derrick's capped pipe highlight (V <= 0.90)
export const CREST = PAL.snowfx[0];
export const PIPE_CAP = PAL.structures.pipe_cap[0];
/** f4: the k9 snow ramp before the wave-4 retone (#eae9de body, V 0.92) -> the current ramp, by role. */
export const SNOW_V1 = ['#4a7396', '#7899b8', '#a6bfd2', '#c9d7de', '#dde2dc', '#eae9de'];
const uniq = (a) => [...new Set(a)];
/** Snow ramp as sent to PixelLab (frozen with the cache); the lit crest was later lowered from V 0.95 to 0.92. */
export const GEN_SNOW = ['#4a7396', '#7899b8', '#a6bfd2', '#c9d7de', '#dde2dc', '#f1efe4'];

// ── PixelLab jobs ────────────────────────────────────────────────────────────────────────────────────────────────
const BUDGET = 105; // task k9 budget, counted from usage-ledger entries whose cacheKey starts with `k9_`
const STOP_AT = 3; // never let the shared subscription drop to 3 or below (USD credit must never be touched)
const REF_SNOW = join(DEFAULT_RAW_DIR, 'k9_ref_snow16.png');

const TOP = 'pure orthographic top-down 90-degree overhead view, 16-bit arcade pixel art,';
const LM_TAIL = 'single key light from the top-left, bold flat colour masses, a few big shapes with bright lit top-left bevels, clean crisp pixel clusters, no dither, no text, transparent background';
const SNOW_D = 'top-down 16-bit arcade pixel art bright wind-packed snow field, broad calm cool white surface with a few long soft pale blue wind ridges, clean flat colour masses';

const wang = (key, lower, upper, transition, colors, seed, ref) => ({
  cacheKey: `k9_wang_${key}`,
  endpoint: '/create-tileset',
  mode: 'tileset',
  cost: 15,
  needsRef: !!ref,
  body: () => ({
    lower_description: lower,
    upper_description: upper,
    transition_description: transition,
    tile_size: { width: 16, height: 16 },
    mode: 'pro',
    view: 'high top-down',
    transition_size: 0.25,
    roundness: 1.1,
    boundary_amplitude: 0.22,
    boundary_seed: seed % 97,
    ...(ref === 'lower' ? { lower_reference_image: pngFileToApiImage(REF_SNOW) } : {}),
    ...(ref === 'upper' ? { upper_reference_image: pngFileToApiImage(REF_SNOW) } : {}),
    target_palette: { colors: uniq(colors) },
    seed,
  }),
});
const image = (key, description, w, h, colors, seed, noBg) => ({
  cacheKey: `k9_${key}`,
  endpoint: '/generate-image-v2',
  mode: 'async-image',
  cost: 10,
  body: () => ({
    description,
    image_size: { width: w, height: h },
    no_background: noBg,
    target_palette: { colors: uniq(colors), max_colors: 16 },
    seed,
  }),
});
const pixen = (key, description, w, h, seed) => ({
  cacheKey: `k9_${key}`,
  endpoint: '/create-image-pixen',
  mode: 'sync-image',
  cost: 1,
  body: () => ({ description, image_size: { width: w, height: h }, outline: 'selective outline', detail: 'medium detail', view: 'high top-down', no_background: true, seed }),
});

export const JOBS = [
  wang('ice_snow',
    'top-down 16-bit arcade pixel art bare glacier ice, smooth polished cool blue ice with a few long thin dark sapphire cracks, clean flat colour masses',
    SNOW_D,
    'edge of a snow sheet lying on blue ice: a crisp bright snow rim and a hard cool blue shadow cast onto the ice to the lower-right',
    [K, ...GEN_SNOW, ...ICE], 9101, null),
  image('patch_sastrugi_64',
    'seamless tileable top-down 16-bit arcade pixel art snow field sculpted by wind into long parallel sastrugi ridges running diagonally from upper-left to lower-right, each ridge lit bright cream on its upper-left side with a crisp cool blue shadow on its lower-right side, wide calm flat snow between the ridges, bold clean pixel clusters, no border, no objects',
    64, 64, [...GEN_SNOW, ICE[4], ICE[5]], 9201, false),
  image('patch_crevasse_64',
    'seamless tileable top-down 16-bit arcade pixel art bare blue glacier ice surface split by long jagged crevasse cracks, each crevasse a bold deep sapphire shape with a bright lit upper-left lip and a darker inner wall, smooth calm blue ice between them with a few pale frost streaks, no border, no objects',
    64, 64, [K, ...ICE, GEN_SNOW[2], GEN_SNOW[3]], 9202, false),
  wang('snow_rock',
    SNOW_D,
    'top-down 16-bit arcade pixel art dark exposed rock outcrop, big angular dark brown-grey boulders with lit top-left faces and deep black shadow cracks, flat colour masses',
    'snow drifted against the rock edge, the rock casting a hard dark shadow onto the snow to the lower-right',
    [K, ...GEN_SNOW, ...ROCK], 9102, 'lower'),
  wang('water_snow',
    'top-down 16-bit arcade pixel art very dark deep slate-teal fjord water, calm, dense fine short diagonal ripples, almost uniform dark colour',
    SNOW_D,
    'edge of a snow-covered ice shelf over dark water: a thin bright white ice rim line along the water and a dark shadow band in the water just under the ice edge',
    [K, ...WATER, ...EDGE, ...GEN_SNOW], 9103, 'upper'),
  wang('concrete_snow',
    'top-down 16-bit arcade pixel art flat concrete pad made of large square slabs with thin dark joints, warm light grey, clean flat colour masses',
    SNOW_D,
    'soft rounded snow drifts piled over the edge of the concrete pad, the drift casting a cool blue shadow onto the concrete to the lower-right',
    [K, ...CONC, ...GEN_SNOW], 9104, 'upper'),
  image('lm_icebreaker',
    `${TOP} a small icebreaker ship frozen into sea ice, seen from directly above, bow pointing up, long pointed dark red steel hull with a pale reinforced rim, white rectangular deck house with a dark window band, one short thick funnel, a few snow patches on the flat deck, no guns, ${LM_TAIL}`,
    56, 104, [K, ...HULL, ...STEEL, GEN_SNOW[2], GEN_SNOW[3], GEN_SNOW[5]], 9301, true),
  image('lm_nunatak',
    `${TOP} a jagged dark rock peak poking up through a snow field, a cluster of angular brown-grey rock crags with sharp ridges, snow-covered ledges and a snow cap on the top, deep black shadow clefts on the lower-right faces, ${LM_TAIL}`,
    64, 60, [K, ...ROCK, ...GEN_SNOW], 9302, true),
  ...[0, 1, 2, 3, 4].map((i) => pixen(`lm_huts_pixen_${i}`,
    'top-down overhead view, two small square supply huts with flat roofs buried in snow, dark red walls, roofs covered in thick white snow, deep snow drifts against the walls, hard shadow to the lower-right, 16-bit arcade pixel art, transparent background',
    48, 40, 9401 + i)),
];

function spentSoFar() {
  const p = join(DEFAULT_RAW_DIR, 'usage-ledger.jsonl');
  if (!existsSync(p)) return 0;
  let n = 0;
  for (const line of readFileSync(p, 'utf8').split('\n')) {
    if (!line.trim()) continue;
    const e = JSON.parse(line);
    if (!String(e.cacheKey).startsWith('k9_')) continue;
    if (e.usage?.type !== 'generations') throw new Error(`non-generation usage recorded for ${e.cacheKey}: stopping`);
    n += e.usage.generations ?? 0;
  }
  return n;
}

async function gen(only) {
  const jobs = JOBS.filter((j) => (!only.length || only.includes(j.cacheKey)) && !existsSync(join(DEFAULT_RAW_DIR, j.cacheKey, 'meta.json')));
  if (!jobs.length) { console.log(`nothing to generate; k9 spent ${spentSoFar()}`); return; }
  for (const j of jobs) if (j.needsRef && !existsSync(REF_SNOW)) throw new Error(`${j.cacheKey} needs ${REF_SNOW} (run build once after k9_wang_ice_snow)`);
  const cost = jobs.reduce((a, j) => a + j.cost, 0);
  const spent = spentSoFar();
  if (spent + cost > BUDGET) throw new Error(`budget: ${spent} spent, this batch (${cost}) would exceed ${BUDGET}`);
  const bal = await getBalance();
  const left = bal.subscription?.generations ?? 0;
  console.log(`subscription left ${left.toFixed(1)}; k9 spent ${spent}; batch ${cost}`);
  if (left - cost <= STOP_AT) throw new Error('subscription balance too low: stopping before USD credit is touched');
  const res = await Promise.allSettled(jobs.map(async (j) => {
    const meta = await generateCached({ cacheKey: j.cacheKey, endpoint: j.endpoint, body: j.body(), mode: j.mode });
    for (const u of meta.usage ?? []) if (u.type !== 'generations') throw new Error(`unexpected billing type ${u.type}`);
    return `${j.cacheKey}: ${meta.files.length} files`;
  }));
  for (const r of res) console.log(r.status === 'fulfilled' ? r.value : `FAILED ${r.reason?.message}`);
  console.log(`k9 spent ${spentSoFar()} of ${BUDGET}`);
}


// ══ Build ═══════════════════════════════════════════════════════════════════════════════════════════════════════
const T = 16;
const RAW = (rel) => readPng(join(DEFAULT_RAW_DIR, rel));
const mod = (a, n) => ((a % n) + n) % n;
export function hash(i, j, salt = 0) {
  let h = (i * 374761393 + j * 668265263 + salt * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
export const blank = (w, h) => ({ width: w, height: h, data: new Uint8Array(w * h * 4) });
const RGB = new Map();
const rgbOf = (hex) => { let v = RGB.get(hex); if (!v) { v = hexToRgb(hex); RGB.set(hex, v); } return v; };
export function put(im, x, y, hex, a = 255) {
  if (x < 0 || y < 0 || x >= im.width || y >= im.height) return;
  const o = (y * im.width + x) * 4, [r, g, b] = rgbOf(hex);
  im.data[o] = r; im.data[o + 1] = g; im.data[o + 2] = b; im.data[o + 3] = a;
}
export function hexAt(im, x, y) {
  if (x < 0 || y < 0 || x >= im.width || y >= im.height) return null;
  const o = (y * im.width + x) * 4;
  if (im.data[o + 3] < 128) return null;
  return `#${((1 << 24) | (im.data[o] << 16) | (im.data[o + 1] << 8) | im.data[o + 2]).toString(16).slice(1)}`;
}
export function crop(im, x, y, w, h) {
  const out = blank(w, h);
  for (let r = 0; r < h; r++) for (let c = 0; c < w; c++) {
    const sx = x + c, sy = y + r;
    if (sx < 0 || sy < 0 || sx >= im.width || sy >= im.height) continue;
    out.data.set(im.data.subarray((sy * im.width + sx) * 4, (sy * im.width + sx) * 4 + 4), (r * w + c) * 4);
  }
  return out;
}
/** Copy opaque pixels (alpha >= 128) of src onto dst; translucent pixels are alpha-blended. */
export function blit(dst, src, dx, dy) {
  for (let y = 0; y < src.height; y++) for (let x = 0; x < src.width; x++) {
    const tx = dx + x, ty = dy + y;
    if (tx < 0 || ty < 0 || tx >= dst.width || ty >= dst.height) continue;
    const si = (y * src.width + x) * 4, di = (ty * dst.width + tx) * 4, a = src.data[si + 3];
    if (!a) continue;
    if (a === 255 || dst.data[di + 3] === 0) { dst.data.set(src.data.subarray(si, si + 4), di); continue; }
    for (let k = 0; k < 3; k++) dst.data[di + k] = Math.round((src.data[si + k] * a + dst.data[di + k] * (255 - a)) / 255);
    dst.data[di + 3] = Math.max(dst.data[di + 3], a);
  }
}
const mapColours = (im, map) => {
  const out = { ...im, data: im.data.slice() };
  for (let y = 0; y < im.height; y++) for (let x = 0; x < im.width; x++) {
    const h = hexAt(im, x, y);
    if (h && map[h]) put(out, x, y, map[h]);
  }
  return out;
};
const zip = (a, b) => Object.fromEntries(a.map((h, i) => [h, b[i]]));
/** Generation palette -> current palette, by role. */
const GEN_TO_PAL = zip(GEN_SNOW, SNOW);

// ── Organic: Wang corner sets ────────────────────────────────────────────────────────────────────────────────────
const cornerMask = (c) => (c.NW === 'upper' ? 1 : 0) | (c.NE === 'upper' ? 2 : 0) | (c.SW === 'upper' ? 4 : 0) | (c.SE === 'upper' ? 8 : 0);
function wangRaw(key) {
  const meta = JSON.parse(readFileSync(join(DEFAULT_RAW_DIR, `k9_wang_${key}`, 'meta.json'), 'utf8'));
  const out = new Array(16);
  for (const t of meta.tiles) {
    const file = `k9_wang_${key}/tile_${String(t.index).padStart(2, '0')}.png`;
    out[cornerMask(t.corners)] = { corners: t.corners, file, img: mapColours(RAW(file), GEN_TO_PAL) };
  }
  for (let m = 0; m < 16; m++) if (!out[m]) throw new Error(`k9_wang_${key}: mask ${m} missing`);
  return out;
}
const isWaterHex = (h) => WATER.includes(h);
/** Fjord edge: open water -> weave window (runtime re-samples it in world space), thin SH under-line round the shelf
 *  and a 2 px SH shadow on its lower-right, bright ice-edge line on the shelf rim. Neighbours outside the tile clamp. */
function fjordEdge(im, mask) {
  const W = im.width;
  const water = new Uint8Array(W * W);
  // corners decide what lies beyond the tile edge (clamped sampling)
  for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) water[y * W + x] = isWaterHex(hexAt(im, x, y)) || hexAt(im, x, y) === K ? 1 : 0;
  const wAt = (x, y) => water[Math.min(W - 1, Math.max(0, y)) * W + Math.min(W - 1, Math.max(0, x))];
  const out = { ...im, data: im.data.slice() };
  for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) {
    if (wAt(x, y)) {
      const rim = !wAt(x - 1, y) || !wAt(x + 1, y) || !wAt(x, y - 1) || !wAt(x, y + 1);
      const under = !wAt(x - 1, y - 1) || !wAt(x - 2, y - 2) || !wAt(x - 1, y - 2) || !wAt(x - 2, y - 1);
      put(out, x, y, rim || under ? WATER[0] : weaveHex(weave(x, y, 0, 0)));
    } else if (!wAt(x - 1, y) || !wAt(x + 1, y) || !wAt(x, y - 1) || !wAt(x, y + 1)) {
      put(out, x, y, EDGE[2]);
    } else if (hexAt(im, x, y) === EDGE[2]) {
      put(out, x, y, SNOW[5]); // PixelLab painted a wide white band; keep the bright line to the 1 px rim
    }
  }
  return out;
}
/** Concrete side of the concrete/snow set: PixelLab painted the slabs in snow-shadow blue. Flood-fill from the concrete
 *  corners through slab colours and relight them as a warm mid-grey pad well below the snow in value. */
const CONC_FROM = { '#a6bfd2': CONC[3], '#7d7d79': CONC[2], '#a29f96': CONC[3], '#c4c0b2': CONC[3], '#5b5d5f': CONC[0], '#7899b8': CONC[1], '#4a7396': CONC[0], '#3f4146': CONC[0] };
function relightConcrete(im, corners) {
  const W = im.width, seen = new Uint8Array(W * W), st = [];
  const raw = (x, y) => hexAt(im, x, y);
  const seeds = { NW: [0, 0], NE: [W - 1, 0], SW: [0, W - 1], SE: [W - 1, W - 1] };
  for (const [k, [x, y]] of Object.entries(seeds)) if (corners[k] === 'lower') st.push([x, y]);
  const out = { ...im, data: im.data.slice() };
  while (st.length) {
    const [x, y] = st.pop();
    if (x < 0 || y < 0 || x >= W || y >= W || seen[y * W + x]) continue;
    const h = raw(x, y);
    if (!(h in CONC_FROM)) continue;
    seen[y * W + x] = 1;
    put(out, x, y, CONC_FROM[h]);
    st.push([x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]);
  }
  // pale specks PixelLab left inside the slabs (snow tones surrounded by slab) become slab too
  for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) {
    if (seen[y * W + x] || !SNOW.includes(raw(x, y))) continue;
    let n = 0;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const xx = Math.min(W - 1, Math.max(0, x + dx)), yy = Math.min(W - 1, Math.max(0, y + dy)); if (seen[yy * W + xx]) n++; }
    if (n >= 3) put(out, x, y, CONC[3]);
  }
  return out;
}
/** PixelLab drew the rock as loose boulders; close the snow gaps between them so the outcrop reads as one dark mass
 *  (a snow pixel with >= 5 rock neighbours becomes rock, two passes), then relight its rim: lit top-left, dark lower-right. */
function consolidateRock(im) {
  const isRock = (h) => ROCK.includes(h) || h === K;
  let cur = im;
  for (let pass = 0; pass < 3; pass++) {
    const next = { ...cur, data: cur.data.slice() };
    for (let y = 0; y < cur.height; y++) for (let x = 0; x < cur.width; x++) {
      if (isRock(hexAt(cur, x, y))) continue;
      let n = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if ((dx || dy) && isRock(hexAt(cur, Math.min(cur.width - 1, Math.max(0, x + dx)), Math.min(cur.height - 1, Math.max(0, y + dy))))) n++;
      if (n >= (pass === 0 ? 4 : 5)) put(next, x, y, n >= 6 ? ROCK[1] : ROCK[2]);
    }
    cur = next;
  }
  return cur;
}
const WANG = [
  { key: 'ice_snow', pair: 'ice_snow', lower: 'bare_ice', upper: 'snow', sub: [K, ...SNOW, ...ICE] },
  { key: 'snow_rock', pair: 'snow_rock', lower: 'snow', upper: 'rock', sub: [K, ...SNOW, ...ROCK], pre: (im) => consolidateRock(im) },
  { key: 'water_snow', pair: 'water_snow', lower: 'fjord_water', upper: 'snow', sub: [K, ...WATER, ...EDGE, ...SNOW], post: fjordEdge },
  { key: 'concrete_snow', pair: 'concrete_snow', lower: 'concrete', upper: 'snow', sub: [K, ...CONC, ...SNOW], pre: (im, c) => relightConcrete(im, c) },
];

// ── Organic: blocks cut from the 64 px patches (sastrugi fields, crevasse runs) ──────────────────────────────────
/** Fade a block's features into the plain body towards its border so it drops into a field of base tiles seamlessly:
 *  feature pixels survive at distance d from the border when d >= margin - 2 * depth (depth = distance into the
 *  feature), so strokes narrow to their core and end inside the block. */
function featherBlock(im, isBody, bodyHex, margin = 5, round = false) {
  const W = im.width, H = im.height, feat = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) feat[y * W + x] = isBody(hexAt(im, x, y)) ? 0 : 1;
  const depth = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (!feat[y * W + x]) continue;
    let d = 0;
    for (let r = 1; r <= 3; r++) {
      let all = true;
      for (let dy = -r; dy <= r && all; dy++) for (let dx = -r; dx <= r; dx++) {
        const xx = x + dx, yy = y + dy;
        if (xx < 0 || yy < 0 || xx >= W || yy >= H || !feat[yy * W + xx]) { all = false; break; }
      }
      if (!all) break;
      d = r;
    }
    depth[y * W + x] = d;
  }
  const out = { ...im, data: im.data.slice() };
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (!feat[y * W + x]) continue;
    let d = Math.min(x, y, W - 1 - x, H - 1 - y);
    if (round) { // irregular round patch: radius wobbles with the angle so no square or circle outline shows
      const cx = (W - 1) / 2, cy = (H - 1) / 2, ang = Math.atan2(y - cy, x - cx), k = Math.floor(((ang + Math.PI) / (2 * Math.PI)) * 9);
      const t = ((ang + Math.PI) / (2 * Math.PI)) * 9 - k, R = W / 2 - 2 - 7 * (hash(k % 9, W, 97) * (1 - t) + hash((k + 1) % 9, W, 97) * t);
      d = Math.min(d, Math.round(R - Math.hypot(x - cx, (y - cy) * 1.15)) + margin);
    }
    if (d < margin - 2 * depth[y * W + x] || d < 1) put(out, x, y, bodyHex);
  }
  return out;
}
const SAS_BODY = new Set([SNOW[5], SNOW[4]]);
const CREV_MAP = { '#b6d1e5': ICE[4], '#a6bfd2': ICE[4], '#c9d7de': ICE[5], '#7eaad0': ICE[3], '#4a7fb8': ICE[2] };
const CREV_BODY = new Set([ICE[4], ICE[5]]);
const BLOCKS = [
  { id: 'sastrugi_a', material: 'snow', raw: 'k9_patch_sastrugi_64/raw_0.png', at: [8, 8], size: 48, body: SAS_BODY, bodyHex: SNOW[5], sub: [...SNOW, ICE[4], ICE[5]] },
  { id: 'sastrugi_b', material: 'snow', raw: 'k9_patch_sastrugi_64/raw_7.png', at: [8, 8], size: 48, body: SAS_BODY, bodyHex: SNOW[5], sub: [...SNOW, ICE[4], ICE[5]] },
  { id: 'sastrugi_c', material: 'snow', raw: 'k9_patch_sastrugi_64/raw_15.png', at: [15, 15], size: 32, body: SAS_BODY, bodyHex: SNOW[5], sub: [...SNOW, ICE[4], ICE[5]] },
  { id: 'crevasse_branch', material: 'bare_ice', raw: 'k9_patch_crevasse_64/raw_0.png', at: [8, 8], size: 48, body: CREV_BODY, bodyHex: ICE[4], map: CREV_MAP, sub: [K, ...ICE] },
  { id: 'crevasse_fork', material: 'bare_ice', raw: 'k9_patch_crevasse_64/raw_1.png', at: [8, 8], size: 48, body: CREV_BODY, bodyHex: ICE[4], map: CREV_MAP, sub: [K, ...ICE] },
  { id: 'crevasse_zigzag', material: 'bare_ice', raw: 'k9_patch_crevasse_64/raw_15.png', at: [2, 8], size: 48, body: CREV_BODY, bodyHex: ICE[4], map: CREV_MAP, sub: [K, ...ICE] },
  { id: 'crevasse_rift', material: 'bare_ice', raw: 'k9_patch_crevasse_64/raw_12.png', at: [16, 16], size: 32, body: CREV_BODY, bodyHex: ICE[4], map: CREV_MAP, sub: [K, ...ICE] },
];
/** Calm 16 px windows of a patch (no feature pixels), for extra base variants. */
function calmWindow(im, isCalm, salt) {
  const wins = [];
  for (let y = 2; y + T <= im.height - 2; y += 2) for (let x = 2; x + T <= im.width - 2; x += 2) {
    let ok = true, feat = 0;
    for (let yy = 0; yy < T && ok; yy++) for (let xx = 0; xx < T; xx++) {
      const h = hexAt(im, x + xx, y + yy);
      if (!isCalm(h)) { ok = false; break; }
      if (h !== ICE[4]) feat++;
    }
    if (ok && feat > 6) wins.push([x, y, feat]);
  }
  if (!wins.length) return null;
  wins.sort((a, b) => b[2] - a[2] || a[1] - b[1] || a[0] - b[0]);
  return wins[Math.floor(hash(salt, wins.length, 7) * Math.min(4, wins.length))];
}

// ── Coded: woven fjord water (Stage 2 weave A geometry on the slate-teal ramp) ──────────────────────────────────
export const PAT = 48;
const WEAVE_ROLE = { SH: WATER[0], D0: WATER[1], D1: WATER[2], D2: WATER[3], D3: WATER[4], D4: WATER[5], D5: WATER[6] };
const DARKER = { D0: 'SH', D1: 'D0', D2: 'D1', D3: 'D2', D4: 'D3', D5: 'D3' };
export const weaveHex = (role) => WEAVE_ROLE[role];
/** Steep "\" strands on a sheared 6 px lattice, lit 2 px dashes with a dark trough lower-right, neighbouring columns
 *  half a period apart (basket weave). 48 px periodic; crest ticks slide 0,1,2,1 px down their dash over 4 frames. */
export function weave(x, y, f, variant, dark = false) {
  x = mod(x, PAT); y = mod(y, PAT);
  const a = x - Math.floor(y / 2);
  const c = Math.floor(a / 6), u = mod(a, 6);
  const yy = y + c * 6, v = mod(yy, 12), d = Math.floor(yy / 12);
  const cls = mod(c, 4) * 2 + mod(d, 2);
  const len = 6 + (hash(cls, 0, 31) < 0.5 ? 1 : 0);
  const v2 = (v + 6) % 12;
  let r;
  if (u <= 1) {
    if (v < len) {
      const tick = hash(cls, variant, 37) < 0.35;
      const head = [0, 1, 2, 1][f] + 1;
      if (tick && v === head) r = u === 0 && hash(cls, variant, 39) < 0.25 ? 'D5' : 'D4';
      else if (tick && v === head + 1 && u === 0) r = 'D4';
      else r = v < 3 ? 'D3' : v < len - 1 && u === 0 ? 'D3' : 'D2';
    } else r = u === 0 ? 'D1' : 'D2';
  } else if (u === 2) r = v <= len ? 'D0' : 'D1';
  else if (u === 3) r = v2 < len ? 'D0' : 'D2';
  else if (u === 4) r = v2 < len ? 'D1' : 'D2';
  else r = v2 < len ? 'D0' : 'D1';
  return dark ? DARKER[r] : r;
}

// ── Coded: height-field painter for pipelines, walkways and landmarks ────────────────────────────────────────────
const L = (() => { const v = [-0.55, -0.55, 0.63]; const n = Math.hypot(...v); return v.map((c) => c / n); })();
const lambert = (nx, ny, nz) => nx * L[0] + ny * L[1] + nz * L[2];
/** 5-step ramp pick from a lambert value: index 1..5 of a 6-tone ramp (index 0 is reserved for the deepest shade). */
const rampPick = (ramp, lam) => {
  const n = ramp.length;
  const t = lam > 0.81 ? 1 : lam > 0.66 ? 0.8 : lam > 0.42 ? 0.6 : lam > 0.12 ? 0.4 : lam > -0.2 ? 0.2 : 0;
  return ramp[Math.min(n - 1, Math.max(0, Math.round(t * (n - 1))))];
};
/** A scene: object pixels carry colour + height; finish() casts hard shadows (45 deg sun from the top-left: a pixel of
 *  height h darkens the ground from +1 to +h px lower-right) and a selective #0b0d1a outline on the lower-right rim. */
export class Scene {
  constructor(w, h) { this.w = w; this.h = h; this.col = new Array(w * h).fill(null); this.ht = new Float32Array(w * h); this.obj = new Uint8Array(w * h); this.noOutline = new Uint8Array(w * h); this.thin = new Uint8Array(w * h); }
  set(x, y, hex, h = 1, outline = true, thin = false) {
    x = Math.round(x); y = Math.round(y);
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return;
    const i = y * this.w + x;
    this.col[i] = hex; this.ht[i] = h; this.obj[i] = 1; this.noOutline[i] = outline ? 0 : 1; this.thin[i] = thin ? 1 : 0;
  }
  get(x, y) { return x < 0 || y < 0 || x >= this.w || y >= this.h ? null : this.col[y * this.w + x]; }
  isObj(x, y) { return x >= 0 && y >= 0 && x < this.w && y < this.h && this.obj[y * this.w + x] === 1; }
  /** ground: image of the same size (or null). shadowOf(groundHex) -> hex | null; null ground -> translucent shadow. */
  finish({ ground = null, shadowOf = null, shadowHex = K, shadowAlpha = 170, shadowK = 1, shadowMax = 999, outline = true, stepOutline = 0 } = {}) {
    const out = ground ? { ...ground, data: ground.data.slice() } : blank(this.w, this.h);
    const shadow = new Uint8Array(this.w * this.h);
    const lenOf = (h) => (shadowK === 1 ? Math.round(h) : heightShadowLen(h, shadowMax));
    for (let y = 0; y < this.h; y++) for (let x = 0; x < this.w; x++) {
      const i = y * this.w + x;
      if (!this.obj[i]) continue;
      const hgt = lenOf(this.ht[i]);
      for (let t = this.thin[i] ? hgt : 1; t <= hgt; t++) { // thin parts (wires) cast only their projected point
        const tx = x + t, ty = y + t;
        if (tx >= this.w || ty >= this.h) break;
        const j = ty * this.w + tx;
        if (this.obj[j] && lenOf(this.ht[j]) >= hgt - t) continue;
        shadow[j] = 1;
      }
    }
    for (let i = 0; i < this.w * this.h; i++) {
      const x = i % this.w, y = (i / this.w) | 0;
      if (this.obj[i]) {
        let c = this.col[i];
        if (outline && !this.noOutline[i]) {
          const lowerRightOpen = !this.isObj(x + 1, y) || !this.isObj(x, y + 1) || !this.isObj(x + 1, y + 1);
          const upperLeftOpen = !this.isObj(x - 1, y) || !this.isObj(x, y - 1);
          if (lowerRightOpen && !upperLeftOpen) c = K;
          // f4: a raised part standing on its own pad (no open side) still gets the shadow-side outline where it
          // drops by >= stepOutline px to its lower-right neighbour
          else if (stepOutline && !this.thin[i]) {
            const hi = this.ht[i], drop = (xx, yy) => !this.isObj(xx, yy) || hi - this.ht[yy * this.w + xx] >= stepOutline;
            const upHi = (xx, yy) => this.isObj(xx, yy) && this.ht[yy * this.w + xx] >= hi - 1;
            if ((drop(x + 1, y) || drop(x, y + 1) || drop(x + 1, y + 1)) && (upHi(x - 1, y) || upHi(x, y - 1))) c = K;
          }
        }
        put(out, x, y, c);
      } else if (shadow[i]) {
        if (ground) { const g = hexAt(out, x, y); const s = shadowOf ? shadowOf(g) : null; if (s) put(out, x, y, s); }
        else put(out, x, y, shadowHex, shadowAlpha);
      }
    }
    return out;
  }
}
/** Tube along centre-line segments (pipe); returns per-pixel hits {x, y, nx, ny, nz}. */
function tubeHits(w, h, segs, r) {
  const hits = [];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const px = x + 0.5, py = y + 0.5;
    let best = Infinity, vx = 0, vy = 0;
    for (const [x0, y0, x1, y1] of segs) {
      const dx = x1 - x0, dy = y1 - y0, l2 = dx * dx + dy * dy;
      const t = l2 ? Math.max(0, Math.min(1, ((px - x0) * dx + (py - y0) * dy) / l2)) : 0;
      const cx = x0 + t * dx, cy = y0 + t * dy, d2 = (px - cx) ** 2 + (py - cy) ** 2;
      if (d2 < best) { best = d2; vx = px - cx; vy = py - cy; }
    }
    const d = Math.sqrt(best);
    if (d < r) hits.push({ x, y, nx: vx / r, ny: vy / r, nz: Math.sqrt(Math.max(0, 1 - (d * d) / (r * r))), d });
  }
  return hits;
}
const PIPE_R = 3.5, PIPE_H = 4;
const ARM = { N: [0, -1], E: [1, 0], S: [0, 1], W: [-1, 0] };
/** Draw a pipeline network into a scene: arms from (cx, cy) to the canvas edge, flanges where an arm crosses a 16 px
 *  tile boundary, optional trestle (cross beam under the pipe) and valve (housing + handwheel) at the junction. */
function drawPipes(sc, cx, cy, arms, { trestle = false, valve = false, cap = false } = {}) {
  const segs = arms.map((a) => [cx, cy, cx + ARM[a][0] * 64, cy + ARM[a][1] * 64]);
  if (trestle) {
    const horiz = arms.includes('E') || arms.includes('W');
    const [bw, bh] = horiz ? [4, 16] : [16, 4];
    const x0 = Math.round(cx - bw / 2), y0 = Math.round(cy - bh / 2);
    for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) {
      const edgeL = x === 0 || y === 0, edgeR = x === bw - 1 || y === bh - 1;
      sc.set(x0 + x, y0 + y, edgeL ? STEEL[3] : edgeR ? STEEL[0] : STEEL[1], 3);
    }
  }
  for (const p of tubeHits(sc.w, sc.h, segs, PIPE_R)) sc.set(p.x, p.y, rampPick(PIPE, lambert(p.nx, p.ny, p.nz)), PIPE_H);
  // flanges: 2 px steel collars 1 px proud of the pipe, straddling every tile boundary the pipe crosses
  for (const p of tubeHits(sc.w, sc.h, segs, PIPE_R + 1)) {
    const along = arms.some((a) => a === 'E' || a === 'W') && Math.abs(p.y + 0.5 - cy) < PIPE_R + 1 && (mod(p.x, T) === 15 || mod(p.x, T) === 0) && p.x !== Math.floor(cx);
    const alongV = arms.some((a) => a === 'N' || a === 'S') && Math.abs(p.x + 0.5 - cx) < PIPE_R + 1 && (mod(p.y, T) === 15 || mod(p.y, T) === 0) && p.y !== Math.floor(cy);
    if (!along && !alongV) continue;
    const tooClose = Math.hypot(p.x + 0.5 - cx, p.y + 0.5 - cy) < PIPE_R + 2;
    if (tooClose) continue;
    sc.set(p.x, p.y, rampPick(STEEL, lambert(p.nx, p.ny, p.nz) + 0.05), PIPE_H + 1);
  }
  if (cap) for (const p of tubeHits(sc.w, sc.h, [[cx, cy, cx, cy]], PIPE_R + 1)) sc.set(p.x, p.y, rampPick(STEEL, lambert(p.nx, p.ny, p.nz)), PIPE_H + 1);
  if (valve) {
    // housing block across the pipe, then a handwheel ring with four spokes on top
    for (let y = -5; y <= 5; y++) for (let x = -4; x <= 4; x++) {
      const edgeL = x === -4 || y === -5, edgeR = x === 4 || y === 5;
      sc.set(cx - 0.5 + x, cy - 0.5 + y, edgeL ? STEEL[4] : edgeR ? STEEL[1] : STEEL[2], 6);
    }
    for (const p of tubeHits(sc.w, sc.h, [[cx, cy, cx, cy]], 4.6)) {
      if (p.d < 3.4) continue;
      sc.set(p.x, p.y, p.nx + p.ny < -0.3 ? PIPE[5] : p.nx + p.ny > 0.5 ? PIPE[2] : PIPE[4], 7);
    }
    for (let k = -3; k <= 3; k++) { sc.set(cx - 0.5 + k, cy - 0.5, PIPE[3], 7); sc.set(cx - 0.5, cy - 0.5 + k, PIPE[3], 7); }
    sc.set(cx - 0.5, cy - 0.5, PIPE[5], 8);
  }
}
const SHADOW_ON = (g) => (CONC.includes(g) ? CONC[0] : ROCK.includes(g) ? ROCK[0] : ICE.includes(g) ? ICE[1] : SNOW.includes(g) ? SNOW[0] : WATER.includes(g) ? WATER[0] : g);
/** One 16 px pipe tile on a ground tile, rendered with its straight continuations as context so shadows and flanges
 *  run across tile seams. */
function pipeTile(groundTile, arms, opts) {
  const ctx = blank(48, 48);
  for (let j = 0; j < 3; j++) for (let i = 0; i < 3; i++) blit(ctx, groundTile, i * T, j * T);
  const sc = new Scene(48, 48);
  drawPipes(sc, 23.5, 23.5, arms, opts);
  return crop(sc.finish({ ground: ctx, shadowOf: SHADOW_ON }), T, T, T, T);
}
/** Steel catwalk: 6 px grated deck between a lit rail (top/left) and a dark rail, posts every 8 px, 2 px shadow. */
function walkwayTile(groundTile, dirs) {
  const ctx = blank(48, 48);
  for (let j = 0; j < 3; j++) for (let i = 0; i < 3; i++) blit(ctx, groundTile, i * T, j * T);
  const sc = new Scene(48, 48);
  const lane = (horiz) => {
    for (let a = 0; a < 48; a++) for (let b = 19; b <= 28; b++) {
      const [x, y] = horiz ? [a, b] : [b, a];
      if (!horiz && sc.get(x, y) && b > 19 && b < 28) continue;
      const rail = b === 19 ? 'L' : b === 28 ? 'R' : null;
      const post = rail && mod(a, 8) === 3;
      const hex = rail === 'L' ? (post ? STEEL[4] : STEEL[3]) : rail === 'R' ? (post ? STEEL[2] : STEEL[1]) : mod(a, 2) ? STEEL[1] : STEEL[2];
      sc.set(x, y, hex, rail ? 3 : 2);
    }
  };
  if (dirs.includes('H')) lane(true);
  if (dirs.includes('V')) lane(false);
  return crop(sc.finish({ ground: ctx, shadowOf: SHADOW_ON }), T, T, T, T);
}
/** Coded concrete slab variants matching the Wang pad (C3 body, C1 joints on the slab grid, faint C2 stains). */
function concreteTile(base, v) {
  const im = { ...base, data: base.data.slice() };
  const body = (x, y) => hexAt(base, x, y) === CONC[3];
  if (v === 1) for (const [x, y] of [[2, 9], [3, 9], [4, 9], [2, 10], [3, 10], [4, 10], [5, 10], [3, 11], [4, 11]]) if (body(x, y)) put(im, x, y, CONC[2]); // oil stain
  if (v === 2) for (let x = 0; x < T; x++) for (const y of [7, 13]) if (body(x, y)) put(im, x, y, CONC[2]); // tyre tracks
  if (v === 3) for (let y = 9; y < T; y++) for (let x = 12 - (y - 9); x < T; x++) if (body(x, y)) put(im, x, y, y === 9 + (x > 13 ? 0 : 1) ? SNOW[5] : SNOW[3]); // drift blown into a slab corner
  return im;
}
/** Pale ice floe decal: angular plate (floe body), bright rim top-left, 2 px side face lower-right, SH under-line. */
function floeDecal(size, salt) {
  const sc = new Scene(size, size);
  const c = size / 2 - 1, R = size * 0.34;
  const n = 7, pts = [];
  for (let k = 0; k < n; k++) { const a = (k / n) * Math.PI * 2 + hash(k, salt, 61) * 0.6; const r = R * (0.72 + 0.38 * hash(k, salt, 62)); pts.push([c + Math.cos(a) * r, c + Math.sin(a) * r * 0.85]); }
  const inside = (x, y) => { let s = false; for (let i = 0, j = n - 1; i < n; j = i++) { const [xi, yi] = pts[i], [xj, yj] = pts[j]; if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) s = !s; } return s; };
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if (inside(x + 0.5, y + 0.5)) sc.set(x, y, EDGE[1], 2, false);
  const body = sc.col.slice();
  const at = (x, y) => x >= 0 && y >= 0 && x < size && y < size && body[y * size + x];
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    if (!at(x, y)) continue;
    if (!at(x - 1, y) || !at(x, y - 1)) sc.set(x, y, EDGE[2], 2, false);
    else if (!at(x + 1, y) || !at(x, y + 1) || !at(x + 2, y) || !at(x, y + 2)) sc.set(x, y, EDGE[0], 2, false);
    else if (size > 20 && hash(x >> 2, y >> 2, salt + 70) < 0.3 && at(x + 3, y + 3) && at(x - 2, y - 2)) sc.set(x, y, SNOW[5], 2, false);
  }
  const out = sc.finish({ shadowHex: WATER[0], shadowAlpha: 255, outline: false });
  return out;
}

// ── Landmarks ───────────────────────────────────────────────────────────────────────────────────────────────────
const SH_SNOW = { hex: '#0b4378', alpha: 178 }; // kit overlay pipe shadow (pinned by artBibleClassicKits.test.ts)
const SH_LM = { hex: LANDMARK_SHADOW_HEX, alpha: LANDMARK_SHADOW_ALPHA }; // a5 (#18): unified cool-neutral landmark shadow
const SH_WATER = { hex: WATER[0], alpha: 170 };
const SN3 = [SNOW[2], SNOW[4], SNOW[5]];
const PP4 = PIPE.slice(1, 5);
const CN3 = [CONC[1], CONC[3], CONC[4]];
function box(sc, x0, y0, w, d, wall, { roof, wallRamp, h = 8, bevel = true, snowRoof = null, salt = 0 }) {
  for (let y = 0; y < wall; y++) for (let x = 0; x < w; x++) {
    const shade = x === 0 ? 3 : x === w - 1 || y === wall - 1 ? 0 : y === 0 ? 2 : 1;
    sc.set(x0 + x, y0 + d + y, wallRamp[Math.min(wallRamp.length - 1, shade)], h);
  }
  for (let y = 0; y < d; y++) for (let x = 0; x < w; x++) {
    const edge = x === 0 || y === 0 ? 'lit' : x === w - 1 || y === d - 1 ? 'dark' : null;
    let c = edge === 'lit' && bevel ? roof[roof.length - 1] : edge === 'dark' && bevel ? roof[1] : roof[Math.min(roof.length - 2, 2)];
    if (snowRoof && !edge) {
      // snow load: bright top-left, a drift lip along the lower edge, cool shade under it
      const lip = d - 3 + Math.floor(hash(x >> 2, salt, 81) * 2);
      c = y > lip ? snowRoof[0] : y === lip ? snowRoof[2] : x < 4 || y < 3 ? snowRoof[2] : snowRoof[1];
    }
    sc.set(x0 + x, y0 + y, c, h);
  }
}
/** Vertical cylinder (silo/tank) in high top-down view: domed top disc with a snow cap, ribbed side with a burnt-orange
 *  band below it. */
function silo(sc, cx, cy, r, side, h, { ladder = true, band = true, cap = SN3 } = {}) {
  for (let x = Math.ceil(cx - r); x <= cx + r; x++) {
    const dx = (x + 0.5 - cx) / r;
    if (Math.abs(dx) >= 1) continue;
    const top = cy + Math.sqrt(1 - dx * dx) * r * 0.9;
    for (let y = Math.floor(top - 1); y < top + side; y++) {
      const k = y - Math.floor(top - 1);
      const lam = lambert(dx, 0, Math.sqrt(1 - dx * dx)) - 0.2 - (mod(k, 4) === 3 ? 0.22 : 0);
      sc.set(x, y, band && k >= 2 && k <= 3 ? rampPick(PP4, lam + 0.2) : rampPick(STEEL, lam), h);
    }
  }
  for (let y = Math.floor(cy - r); y <= cy + r; y++) for (let x = Math.floor(cx - r); x <= cx + r; x++) {
    const nx = (x + 0.5 - cx) / r, ny = (y + 0.5 - cy) / (r * 0.9), d2 = nx * nx + ny * ny;
    if (d2 >= 1) continue;
    const nz = Math.sqrt(1 - d2);
    const lam = lambert(nx * 0.8, ny * 0.8, nz);
    const rim = d2 > 0.8;
    const snow = !rim && nx + ny < 0.55 + 0.25 * hash(x, y, 83);
    sc.set(x, y, rim ? (nx + ny < 0 ? STEEL[3] : STEEL[1]) : snow ? rampPick(cap, lam + 0.15) : rampPick(STEEL, lam), h + 1);
  }
  if (ladder) for (let y = Math.round(cy + r * 0.75); y < cy + r * 0.9 + side - 1; y++) sc.set(Math.round(cx + r * 0.5), y, mod(y, 2) ? STEEL[4] : K, h);
}
function tube(sc, segs, r, ramp, h, { flangeEvery = 0 } = {}) {
  for (const p of tubeHits(sc.w, sc.h, segs, r)) sc.set(p.x, p.y, rampPick(ramp, lambert(p.nx, p.ny, p.nz)), h);
  if (flangeEvery) for (const p of tubeHits(sc.w, sc.h, segs, r + 1)) {
    const [x0, y0, x1, y1] = segs[0];
    const along = x1 !== x0 ? p.x - Math.min(x0, x1) : p.y - Math.min(y0, y1);
    if (mod(Math.round(along), flangeEvery) === 0) sc.set(p.x, p.y, rampPick(STEEL, lambert(p.nx, p.ny, p.nz)), h + 1);
  }
}
const pad = (sc, x0, y0, w, d, salt = 0) => {
  for (let y = 0; y < d; y++) for (let x = 0; x < w; x++) {
    const joint = (mod(x, 16) === 15 && x < w - 2) || (mod(y, 16) === 15 && y < d - 2);
    const c = x === 0 || y === 0 ? CN3[2] : x === w - 1 || y === d - 1 ? CN3[0] : joint ? CN3[0] : CN3[1];
    sc.set(x0 + x, y0 + y, c, 1, false);
  }
};
function line(sc, x0, y0, x1, y1, hex, h0, h1, outline = true, thin = false) {
  const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0), 1);
  for (let t = 0; t <= n; t++) sc.set(x0 + ((x1 - x0) * t) / n, y0 + ((y1 - y0) * t) / n, hex, h0 + ((h1 - h0) * t) / n, outline, thin);
}

function lmSiloA() {
  const sc = new Scene(58, 56);
  pad(sc, 2, 16, 50, 32, 1);
  tube(sc, [[16, 38, 40, 38]], 2.5, PP4, 5, { flangeEvery: 8 });
  silo(sc, 16, 15, 12, 10, 18);
  silo(sc, 39, 22, 9, 8, 15);
  return sc;
}
function lmSiloB() {
  const sc = new Scene(74, 50);
  pad(sc, 1, 12, 68, 30, 2);
  tube(sc, [[2, 36, 68, 36]], 3, PP4, 5, { flangeEvery: 11 });
  for (let k = 0; k < 3; k++) silo(sc, 12 + k * 22, 15, 9, 11, 17, { ladder: k === 1 });
  // catwalk bridging the three roofs
  for (let x = 18; x < 58; x++) for (let y = 12; y <= 15; y++) {
    if (sc.isObj(x, y) && sc.ht[y * sc.w + x] >= 17 && !(y === 12 || y === 15)) continue;
    sc.set(x, y, y === 12 ? STEEL[4] : y === 15 ? STEEL[0] : mod(x, 2) ? STEEL[1] : STEEL[2], 19);
  }
  return sc;
}
function lmPump() {
  const sc = new Scene(72, 54);
  const PP = [PIPE[1], PIPE[2], PIPE[4]], SN2 = [SNOW[4], SNOW[5], CREST]; // f4: 15 opaque colours + shadow tint (was 17 in all)
  pad(sc, 8, 6, 54, 40, 3);
  tube(sc, [[0, 34, 20, 34]], 3.5, PP, 5, { flangeEvery: 8 });
  tube(sc, [[50, 34, 72, 34]], 3.5, PP, 5, { flangeEvery: 8 });
  box(sc, 15, 8, 40, 20, 8, { roof: STEEL, wallRamp: [STEEL[0], STEEL[1], STEEL[2], STEEL[3]], h: 10, snowRoof: SN2, salt: 3 });
  box(sc, 19, 11, 14, 9, 3, { roof: STEEL, wallRamp: [K, STEEL[0], STEEL[1], STEEL[2]], h: 13 }); // machinery housing
  for (let x = 21; x < 31; x += 2) for (let y = 12; y < 19; y++) sc.set(x, y, STEEL[0], 13);
  for (let y = 30; y < 36; y++) for (let x = 39; x < 45; x++) sc.set(x, y, x === 39 || y === 30 ? STEEL[3] : K, 10); // door
  for (let x = 23; x < 29; x++) { sc.set(x, 31, STEEL[4], 10); sc.set(x, 32, STEEL[2], 10); } // window
  silo(sc, 47, 13, 3, 2, 24, { ladder: false, band: false, cap: [STEEL[1], STEEL[2], STEEL[3]] }); // exhaust stack
  for (const p of tubeHits(sc.w, sc.h, [[47, 13, 47, 13]], 1.6)) sc.set(p.x, p.y, K, 26);
  return sc;
}
function lmDerrick() {
  const sc = new Scene(92, 92);
  const c = 27;
  const PIPE = [...PIPE_RAMP.slice(0, 4), PIPE_CAP, PIPE_CAP]; // f4: highlights capped at V <= 0.90 (was #ffc47a, V 1.00)
  pad(sc, 3, 3, 49, 49, 4);
  box(sc, 38, 40, 12, 7, 3, { roof: STEEL, wallRamp: [STEEL[0], STEEL[1], STEEL[2], STEEL[3]], h: 5 }); // doghouse
  tube(sc, [[6, 44, 30, 44]], 1.8, PIPE, 3);
  tube(sc, [[6, 48, 30, 48]], 1.8, PIPE, 3);
  const L4 = [[17, 3], [12.5, 13], [8, 23], [4.5, 32]];
  const ringAt = (hw, hgt) => {
    for (let k = -hw; k <= hw; k++) {
      sc.set(c + k, c - hw, PIPE[5], hgt); sc.set(c - hw, c + k, PIPE[5], hgt);
      sc.set(c + k, c + hw, PIPE[1], hgt); sc.set(c + hw, c + k, PIPE[1], hgt);
      if (Math.abs(k) < hw) { sc.set(c + k, c - hw + 1, PIPE[3], hgt); sc.set(c - hw + 1, c + k, PIPE[3], hgt); sc.set(c + k, c + hw - 1, PIPE[2], hgt); sc.set(c + hw - 1, c + k, PIPE[2], hgt); }
    }
  };
  // K-bracing between rings, drawn first so the rings sit on top
  for (let i = 0; i < L4.length - 1; i++) {
    const [a, ha] = L4[i], [b, hb] = L4[i + 1];
    for (const [sx, sy] of [[0, -1], [0, 1], [-1, 0], [1, 0]]) {
      const lit = sx + sy < 0, hex = lit ? PIPE[4] : PIPE[2];
      const mx = c + sx * a, my = c + sy * a;
      const ex = sy ? [c - b, c + b] : [c + sx * b, c + sx * b], ey = sy ? [c + sy * b, c + sy * b] : [c - b, c + b];
      line(sc, mx, my, ex[0], ey[0], hex, ha, hb, true, true); line(sc, mx, my, ex[1], ey[1], hex, ha, hb, true, true);
    }
  }
  for (const [hw, hgt] of L4) ringAt(Math.round(hw), hgt);
  for (const [sx, sy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    const hex = sx + sy < 0 ? PIPE[5] : sx + sy > 0 ? PIPE[1] : PIPE[3];
    line(sc, c + sx * 17, c + sy * 17, c + sx * 4, c + sy * 4, hex, 3, 33);
    line(sc, c + sx * 17 + (sx < 0 ? 1 : -1), c + sy * 17, c + sx * 4 + (sx < 0 ? 1 : -1), c + sy * 4, PIPE[3], 3, 33);
  }
  for (let y = -3; y <= 3; y++) for (let x = -3; x <= 3; x++) sc.set(c + x, c + y, x === -3 || y === -3 ? STEEL[4] : x === 3 || y === 3 ? STEEL[0] : STEEL[2], 36); // crown block
  sc.set(c, c, PIPE[5], 37); sc.set(c - 1, c, PIPE[4], 37);
  return sc;
}
function lmMast() {
  const sc = new Scene(76, 74);
  const HR = [HULL[0], HULL[1], HULL[2], HULL[3]];
  box(sc, 4, 34, 20, 11, 6, { roof: STEEL, wallRamp: HR, h: 8, snowRoof: SN3, salt: 5 });
  for (let x = 9; x < 13; x++) for (let y = 47; y < 51; y++) sc.set(x, y, x === 9 || y === 47 ? STEEL[3] : K, 8); // door
  silo(sc, 34, 40, 7, 3, 11, { ladder: false, band: false, cap: [STEEL[3], STEEL[4], SNOW[5]] }); // radome
  const mx = 20, my = 17;
  for (const [ax, ay] of [[mx - 15, my - 9], [mx + 17, my - 5], [mx + 3, my + 15]]) {
    line(sc, mx, my, ax, ay, STEEL[1], 30, 1, false, true);
    for (let y = 0; y < 2; y++) for (let x = 0; x < 2; x++) sc.set(ax + x, ay + y, STEEL[2], 2);
  }
  for (let y = -2; y <= 1; y++) for (let x = -2; x <= 1; x++) {
    const ring = Math.max(Math.abs(x + 0.5), Math.abs(y + 0.5)) > 1;
    sc.set(mx + x, my + y, ring ? (x + y < -1 ? STEEL[4] : x + y > 0 ? STEEL[0] : HULL[3]) : HULL[2], 34);
  }
  for (let k = 2; k <= 7; k++) sc.set(mx + k, my - 3, STEEL[4], 33); // anemometer boom
  sc.set(mx + 7, my - 4, HULL[3], 33); sc.set(mx + 7, my - 2, HULL[3], 33);
  return sc;
}
/** f4: a banked snow drift (half-buried mound) on open ground: lit crest top-left, cool lee bottom-right; never paints
 *  over the object it is banked against. */
function drift(sc, cx, cy, rx, ry, h = 1) {
  const inE = (x, y) => ((x + 0.5 - cx) / rx) ** 2 + ((y + 0.5 - cy) / ry) ** 2 <= 1;
  const mine = [];
  for (let y = Math.floor(cy - ry); y <= cy + ry; y++) for (let x = Math.floor(cx - rx); x <= cx + rx; x++) if (inE(x, y) && !sc.isObj(x, y)) mine.push([x, y]);
  for (const [x, y] of mine) {
    const lit = !inE(x - 1, y) || !inE(x, y - 1) || !inE(x - 1, y - 1);
    const lee = !inE(x + 1, y + 1) || !inE(x, y + 1);
    sc.set(x, y, lee ? SNOW[3] : lit ? CREST : SNOW[5], h, false);
  }
}
function lmHuts() {
  const sc = new Scene(60, 50);
  const HR = [HULL[0], HULL[1], HULL[2], HULL[3]], S4 = [SNOW[4], SNOW[5], CREST];
  box(sc, 4, 4, 24, 13, 6, { roof: STEEL, wallRamp: HR, h: 9, snowRoof: S4, salt: 7 });
  box(sc, 30, 18, 18, 11, 5, { roof: STEEL, wallRamp: HR, h: 8, snowRoof: S4, salt: 8 });
  for (let x = 10; x < 14; x++) for (let y = 18; y < 23; y++) sc.set(x, y, x === 10 || y === 18 ? STEEL[2] : K, 9);
  for (let x = 18; x < 23; x++) { sc.set(x, 19, STEEL[4], 9); sc.set(x, 20, STEEL[2], 9); }
  for (let x = 36; x < 40; x++) for (let y = 30; y < 34; y++) sc.set(x, y, x === 36 || y === 30 ? STEEL[2] : K, 8);
  for (const [x, y] of [[9, 30], [14, 31], [10, 35], [52, 20]]) for (const p of tubeHits(sc.w, sc.h, [[x, y, x, y]], 2.4)) sc.set(p.x, p.y, rampPick([PIPE[2], PIPE[3], PIPE[4]], lambert(p.nx, p.ny, p.nz)), 4); // fuel drums (f4: 3 tones)
  // f4: rounded drifts banked against the walls (was a sliced triangular wedge across the huts)
  drift(sc, 22, 23, 9, 3.2);
  drift(sc, 42, 34, 8, 2.6);
  drift(sc, 29, 27, 2.6, 5);
  drift(sc, 3, 20, 2.4, 6);
  return sc;
}
// q6: non-lookalike broken snow-buried slate tractor hulk (exact 38x34 bounds; no upright bright-orange enemy tank silhouette)
function lmSnowcat() {
  const sc = new Scene(48, 44);
  const track = (x0, y0, len, h, broken = -1) => {
    for (let y = 0; y < len; y++) {
      if (y >= broken && y < broken + 4) continue;
      for (let x = 0; x < 6; x++) sc.set(x0 + x, y0 + y, x === 0 ? STEEL[3] : x === 5 ? K : mod(y, 3) === 0 ? STEEL[2] : STEEL[0], h);
    }
  };
  // Broken left track (snow-drifted middle) & snapped displaced right track fragment (exact x=4..38 bounds -> 38x34 trimmed!)
  track(4, 7, 28, 2, 13);
  track(33, 13, 24, 2, 10);
  // Weathered cold slate-grey broken tractor chassis (NOT bright enemy-orange PIPE!)
  box(sc, 10, 6, 21, 22, 5, { roof: STEEL, wallRamp: [K, STEEL[0], STEEL[1], STEEL[2]], h: 6 });
  // Collapsed cab roof & jagged charred interior bay (unmistakably wrecked, not an active vehicle)
  for (let y = 11; y < 22; y++) for (let x = 13; x < 26; x++) {
    const torn = ((x - 19) ** 2) / 26 + ((y - 17) ** 2) / 20 < 1;
    if (torn) sc.set(x, y, (x + y) % 5 === 0 ? STEEL[0] : K, 5);
  }
  // Exposed bent cross-ribs & minor rust scorch on torn hull edge
  for (let x = 14; x <= 24; x++) { sc.set(x, 15, STEEL[2], 6); sc.set(x, 19, STEEL[1], 6); }
  for (const [x, y] of [[12, 13], [13, 12], [25, 16], [26, 17], [15, 22], [23, 21]]) sc.set(x, y, PIPE[1], 6);
  // Sweeping snowdrift burying the north-west bow & roof of the wreck (inside original footprint x>=8, y>=6!)
  for (let y = 6; y < 18; y++) for (let x = 8; x < 23; x++) {
    const e = ((x + 0.5 - 14.5) / 6.5) ** 2 + ((y + 0.5 - 11.5) / 5.2) ** 2;
    if (e > 1) continue;
    const lit = ((x - 0.5 - 14.5) / 6.5) ** 2 + ((y + 0.5 - 11.5) / 5.2) ** 2 > 1 || ((x + 0.5 - 14.5) / 6.5) ** 2 + ((y - 0.5 - 11.5) / 5.2) ** 2 > 1;
    const lee = ((x + 1.5 - 14.5) / 6.5) ** 2 + ((y + 1.5 - 11.5) / 5.2) ** 2 > 1;
    sc.set(x, y, lit ? CREST : lee ? SNOW[3] : SNOW[5], 7, false);
  }
  // Rear snow load and banked stern drifts preserving exact 38x34 trimmed bbox
  for (let y = 18; y < 28; y++) for (let x = 21; x < 31; x++) {
    const e = ((x + 0.5 - 26.5) / 4.2) ** 2 + ((y + 0.5 - 23.5) / 3.4) ** 2;
    if (e > 1) continue;
    const lit = ((x - 0.5 - 26.5) / 4.2) ** 2 + ((y + 0.5 - 23.5) / 3.4) ** 2 > 1 || ((x + 0.5 - 26.5) / 4.2) ** 2 + ((y - 0.5 - 23.5) / 3.4) ** 2 > 1;
    const lee = ((x + 1.5 - 26.5) / 4.2) ** 2 + ((y + 1.5 - 23.5) / 3.4) ** 2 > 1;
    sc.set(x, y, lit ? CREST : lee ? SNOW[3] : SNOW[5], 7, false);
  }
  drift(sc, 19, 34, 14, 3.6);
  drift(sc, 7, 37, 4, 2.2);
  return sc;
}
// end q6
function finishSprite(sc, sh = SH_LM, opts = {}) {
  const im = trimAlpha(sc.finish({ shadowHex: sh.hex, shadowAlpha: sh.alpha, shadowK: LANDMARK_SHADOW_K, shadowMax: 24, ...opts }));
  const cols = new Set(); for (let y = 0; y < im.height; y++) for (let x = 0; x < im.width; x++) if (im.data[(y * im.width + x) * 4 + 3] === 255) cols.add(hexAt(im, x, y));
  // f4: <= 16 colours counting the baked shadow tint
  if (cols.size > 15) throw new Error(`landmark over 15 opaque colours + shadow (${cols.size}): ${[...cols].sort().join(' ')}`);
  return im;
}
function trimAlpha(img) {
  let x0 = img.width, y0 = img.height, x1 = -1, y1 = -1;
  for (let y = 0; y < img.height; y++) for (let x = 0; x < img.width; x++) {
    if (!img.data[(y * img.width + x) * 4 + 3]) continue;
    x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y);
  }
  return crop(img, x0, y0, x1 - x0 + 1, y1 - y0 + 1);
}
/** PixelLab landmark: trim, clean (palette lock, stray specks, selective outline), bake the hard shadow. */
function pixellabLandmark(rel, palette, { d = LANDMARK_SHADOW_TIERS.tall, sh = SH_LM, opaqueAlpha = 128, map = null } = {}) {
  let raw = RAW(rel);
  for (let i = 0; i < raw.width * raw.height; i++) raw.data[i * 4 + 3] = raw.data[i * 4 + 3] >= opaqueAlpha ? 255 : 0;
  raw = trimAlpha(raw);
  if (map) raw = mapColours(raw, map);
  const res = cleanImage(raw, { paletteEntries: buildPaletteEntries(palette), maxColors: 16, orphanPasses: 1, removeStraySpecks: true, selectiveOutline: true, outlineHex: K, shadowThreshold: 0.1 });
  return addHardCastShadow(res.image, { dx: d, dy: d, shadowHex: sh.hex, shadowAlpha: sh.alpha });
}

// ── Kit assembly ────────────────────────────────────────────────────────────────────────────────────────────────
function cleanTile(img, sub, { seamless = false, seamBlendPx = 1, orphanPasses = 1 } = {}) {
  return cleanImage(img, { targetW: img.width, targetH: img.height, paletteEntries: buildPaletteEntries(uniq(sub)), seamless, seamBlendPx: seamless ? seamBlendPx : 0, orphanPasses });
}
const codedReport = (img) => ({ ...analyzeImage(img), orphansBefore: null, seamBefore: null, seamAfter: null });

export function collectKit() {
  const E = [];
  const push = (e) => E.push({ variant: 0, kind: 'base', transitionPair: null, maskBits: null, corners: null, ...e });
  const wang = Object.fromEntries(WANG.map((w) => [w.key, wangRaw(w.key)]));
  const SNOW_SUB = [K, ...SNOW];
  // 1. base organic tiles (Wang pure corners + calm patch windows)
  [['ice_snow', 15], ['snow_rock', 0], ['water_snow', 15], ['concrete_snow', 15]].forEach(([k, m], v) => {
    const r = cleanTile(wang[k][m].img, SNOW_SUB, { seamless: true });
    push({ id: `snow_v${v}`, material: 'snow', variant: v, rawSource: wang[k][m].file, img: r.image, report: r.report });
  });
  // calm snow: the streak dashes read as wallpaper when every tile carries them; calm tiles fill most of a field
  [0, 2].forEach((src, k) => {
    const base = E.find((e) => e.id === `snow_v${src}`).img, im = { ...base, data: base.data.slice() };
    for (let y = 0; y < T; y++) for (let x = 0; x < T; x++) if (hexAt(base, x, y) !== SNOW[5] && hash(x >> 3, y >> 3, 17 + k) < 0.8) put(im, x, y, SNOW[5]);
    push({ id: `snow_v${4 + k}`, material: 'snow', variant: 4 + k, rawSource: `${E.find((e) => e.id === `snow_v${src}`).rawSource} (calmed)`, img: im, report: { ...analyzeImage(im), seamBefore: null, seamAfter: null } });
  });
  {
    const r = cleanTile(wang.ice_snow[0].img, [K, ...ICE], { seamless: true });
    push({ id: 'bare_ice_v0', material: 'bare_ice', rawSource: wang.ice_snow[0].file, img: r.image, report: r.report });
    [['k9_patch_crevasse_64/raw_3.png', 1], ['k9_patch_crevasse_64/raw_10.png', 2]].forEach(([rel, v]) => {
      const src = mapColours(RAW(rel), CREV_MAP);
      const w = calmWindow(src, (h) => CREV_BODY.has(h), v);
      if (!w) throw new Error(`no calm ice window in ${rel}`);
      const rr = cleanTile(crop(src, w[0], w[1], T, T), [K, ...ICE], { seamless: true, seamBlendPx: 2 });
      push({ id: `bare_ice_v${v}`, material: 'bare_ice', variant: v, rawSource: `${rel}@(${w[0]},${w[1]})`, img: rr.image, report: rr.report });
    });
  }
  {
    const r = cleanTile(consolidateRock(wang.snow_rock[15].img), [K, ...ROCK, ...SNOW], { seamless: true });
    push({ id: 'rock_v0', material: 'rock', rawSource: wang.snow_rock[15].file, img: r.image, report: r.report });
  }
  const concBase = cleanTile(relightConcrete(wang.concrete_snow[0].img, wang.concrete_snow[0].corners), [K, ...CONC], { seamless: true });
  // flatten the slab: keep the joint lines (rows/columns mostly dark) and their dots, clear the repeated marks
  {
    const im = concBase.image, dark = (h) => h !== CONC[3] && h !== CONC[4];
    const rows = [], cols = [];
    for (let k = 0; k < T; k++) { let r = 0, c = 0; for (let t = 0; t < T; t++) { if (dark(hexAt(im, t, k))) r++; if (dark(hexAt(im, k, t))) c++; } if (r >= 11) rows.push(k); if (c >= 11) cols.push(k); }
    for (let y = 0; y < T; y++) for (let x = 0; x < T; x++) if (!rows.includes(y) && !cols.includes(x)) put(im, x, y, CONC[3]);
  }
  push({ id: 'concrete_v0', material: 'concrete', rawSource: wang.concrete_snow[0].file, img: concBase.image, report: concBase.report });
  for (let v = 1; v <= 3; v++) { const im = concreteTile(concBase.image, v); push({ id: `concrete_v${v}`, material: 'concrete', variant: v, kind: 'coded', rawSource: 'coded', img: im, report: codedReport(im) }); }

  // 2. Wang corner sets (16 masks each, bit set = corner is the `upper` material)
  for (const w of WANG) for (let m = 0; m < 16; m++) {
    const t = wang[w.key][m];
    let im = t.img;
    if (w.pre) im = w.pre(im, t.corners);
    let r = cleanTile(im, w.sub, { orphanPasses: w.key === 'snow_rock' ? 0 : 1 });
    im = r.image;
    if (w.post) { im = w.post(im, m); r = { image: im, report: { ...r.report, ...analyzeImage(im) } }; }
    push({ id: `wang_${w.pair}_m${String(m).padStart(2, '0')}`, material: w.pair, variant: m, kind: 'transition', transitionPair: w.pair, maskBits: m, corners: t.corners, lower: w.lower, upper: w.upper, rawSource: t.file, img: im, report: r.report });
  }

  // 3. blocks: sastrugi fields and crevasse runs, feathered into the plain body so they drop into a base-tile field
  for (const b of BLOCKS) {
    let src = RAW(b.raw);
    if (b.map) src = mapColours(src, b.map); else src = mapColours(src, GEN_TO_PAL);
    src = mapColours(crop(src, b.at[0], b.at[1], b.size, b.size), {});
    const r = cleanTile(src, b.sub, { orphanPasses: 1 });
    const fe = featherBlock(r.image, (h) => b.body.has(h), b.bodyHex, 5, b.material === 'snow');
    const n = b.size / T;
    for (let by = 0; by < n; by++) for (let bx = 0; bx < n; bx++) {
      const im = crop(fe, bx * T, by * T, T, T);
      push({ id: `${b.id}_${bx}${by}`, material: b.material, variant: by * n + bx, kind: 'block', block: { id: b.id, cols: n, rows: n, bx, by }, rawSource: `${b.raw}@(${b.at[0] + bx * T},${b.at[1] + by * T})`, img: im, report: { ...r.report, ...analyzeImage(im) } });
    }
  }

  // 4. woven fjord water: 3 x 3 tiles of the 48 px weave, 4 frames, plus the dark (under-shelf) zone at frame 0
  for (let f = 0; f < 4; f++) for (let ty = 0; ty < 3; ty++) for (let tx = 0; tx < 3; tx++) {
    const im = blank(T, T);
    for (let y = 0; y < T; y++) for (let x = 0; x < T; x++) put(im, x, y, weaveHex(weave(tx * T + x, ty * T + y, f, 0)));
    push({ id: `fjord_weave_f${f}_${tx}${ty}`, material: 'fjord_water', variant: ty * 3 + tx, kind: 'pattern', frame: f, block: { id: 'fjord_weave', cols: 3, rows: 3, bx: tx, by: ty }, rawSource: 'coded', img: im, report: codedReport(im) });
  }
  for (let ty = 0; ty < 3; ty++) for (let tx = 0; tx < 3; tx++) {
    const im = blank(T, T);
    for (let y = 0; y < T; y++) for (let x = 0; x < T; x++) put(im, x, y, weaveHex(weave(tx * T + x, ty * T + y, 0, 0, true)));
    push({ id: `fjord_weave_dark_${tx}${ty}`, material: 'fjord_water', variant: ty * 3 + tx, kind: 'pattern', frame: 0, block: { id: 'fjord_weave_dark', cols: 3, rows: 3, bx: tx, by: ty }, rawSource: 'coded', img: im, report: codedReport(im) });
  }

  // 5. pipelines (on snow, on concrete, and as an overlay with a translucent shadow) and steel walkways
  const snowG = E.find((e) => e.id === 'snow_v0').img, concG = concBase.image;
  const PIPES = [
    ['h', ['E', 'W']], ['v', ['N', 'S']], ['elbow_ne', ['N', 'E']], ['elbow_nw', ['N', 'W']], ['elbow_se', ['S', 'E']], ['elbow_sw', ['S', 'W']],
    ['tee_nes', ['N', 'E', 'S']], ['tee_nws', ['N', 'W', 'S']], ['tee_new', ['N', 'E', 'W']], ['tee_sew', ['S', 'E', 'W']], ['cross', ['N', 'E', 'S', 'W']],
    ['cap_n', ['N'], { cap: true }], ['cap_e', ['E'], { cap: true }], ['cap_s', ['S'], { cap: true }], ['cap_w', ['W'], { cap: true }],
    ['h_trestle', ['E', 'W'], { trestle: true }], ['v_trestle', ['N', 'S'], { trestle: true }], ['h_valve', ['E', 'W'], { valve: true }], ['v_valve', ['N', 'S'], { valve: true }],
  ];
  for (const [ground, gimg] of [['snow', snowG], ['concrete', concG], ['overlay', null]]) for (const [name, arms, opts = {}] of PIPES) {
    let im;
    if (gimg) im = pipeTile(gimg, arms, opts);
    else { const sc = new Scene(48, 48); drawPipes(sc, 23.5, 23.5, arms, opts); im = crop(sc.finish({ shadowHex: SH_SNOW.hex, shadowAlpha: SH_SNOW.alpha }), T, T, T, T); }
    push({ id: `pipe_${name}_${ground}`, material: 'pipeline', variant: 0, kind: 'coded', ground, arms, rawSource: 'coded', img: im, report: codedReport(im) });
  }
  for (const [ground, gimg] of [['snow', snowG], ['concrete', concG]]) for (const [name, dirs] of [['h', 'H'], ['v', 'V'], ['cross', 'HV']]) {
    const im = walkwayTile(gimg, dirs);
    push({ id: `walkway_${name}_${ground}`, material: 'walkway', kind: 'coded', ground, rawSource: 'coded', img: im, report: codedReport(im) });
  }
  // 6. ice floes (decals over the fjord weave; SH under-line pixels are opaque)
  [[32, 1], [32, 2], [32, 3], [16, 4], [16, 5], [16, 6]].forEach(([s, salt], v) => {
    const im = floeDecal(s, salt);
    push({ id: `floe_${s === 32 ? 'l' : 's'}${v}`, material: 'ice_floe', variant: v, kind: 'decal', rawSource: 'coded', img: im, report: codedReport(im) });
  });
  return E;
}

function packKit(entries) {
  const COLS = 16, occ = [];
  const free = (cx, cy, w, h) => { for (let y = cy; y < cy + h; y++) for (let x = cx; x < cx + w; x++) if (x >= COLS || occ[y]?.[x]) return false; return true; };
  const placed = entries.map((e) => {
    const w = e.img.width / T, h = e.img.height / T;
    for (let cy = 0; ; cy++) for (let cx = 0; cx < COLS; cx++) {
      if (!free(cx, cy, w, h)) continue;
      for (let y = cy; y < cy + h; y++) { occ[y] ??= []; for (let x = cx; x < cx + w; x++) occ[y][x] = 1; }
      return [cx * T, cy * T];
    }
  });
  const H = occ.length * T, sheet = blank(COLS * T, H);
  entries.forEach((e, i) => { const [x, y] = placed[i]; for (let r = 0; r < e.img.height; r++) sheet.data.set(e.img.data.subarray(r * e.img.width * 4, (r + 1) * e.img.width * 4), ((y + r) * sheet.width + x) * 4); });
  const tiles = entries.map((e, i) => {
    const { img, report, ...rest } = e;
    const m = report || {};
    return {
      index: i, id: e.id, x: placed[i][0], y: placed[i][1], w: img.width, h: img.height,
      material: e.material, variant: e.variant, kind: e.kind, transitionPair: e.transitionPair, maskBits: e.maskBits, corners: e.corners,
      ...Object.fromEntries(Object.entries(rest).filter(([k]) => !['id', 'material', 'variant', 'kind', 'transitionPair', 'maskBits', 'corners', 'rawSource'].includes(k))),
      rawSource: e.rawSource,
      metrics: { uniqueColors: m.uniqueColors, orphansBefore: m.orphansBefore ?? null, orphansAfter: m.orphanPixels ?? m.orphansAfter ?? null, forbiddenMagenta: m.forbiddenMagentaPixels ?? 0, seamBefore: m.seamBefore ?? null, seamAfter: m.seamAfter ?? null },
    };
  });
  return { sheet, tiles };
}

export function collectLandmarks({ codedOnly = false } = {}) {
  const SNOWLM = [SNOW[1], SNOW[2], SNOW[3], SNOW[4], SNOW[5]];
  if (codedOnly) return collectCoded(); // f4: no PixelLab cache needed
  return [
    ...collectCoded(),
    { type: 'icebreaker', img: pixellabLandmark('k9_lm_icebreaker/raw_2.png', [K, ...HULL, ...STEEL, SNOW[2], SNOW[3], SNOW[5]], { d: 7, sh: SH_WATER, map: GEN_TO_PAL }), src: 'k9_lm_icebreaker/raw_2.png', shadow: 'water' },
    { type: 'nunatak', img: pixellabLandmark('k9_lm_nunatak/raw_9.png', [K, ...ROCK, ...SNOWLM], { d: LANDMARK_SHADOW_TIERS.tall, map: GEN_TO_PAL }), src: 'k9_lm_nunatak/raw_9.png' },
  ];
}
function collectCoded() {
  return [
    { type: 'silo_a', img: finishSprite(lmSiloA()), src: 'coded' },
    { type: 'silo_b', img: finishSprite(lmSiloB()), src: 'coded' },
    { type: 'pump_station', img: finishSprite(lmPump()), src: 'coded' },
    { type: 'derrick', img: finishSprite(lmDerrick(), SH_LM, { stepOutline: 4 }), src: 'coded' },
    { type: 'mast', img: finishSprite(lmMast()), src: 'coded' },
    { type: 'supply_huts', img: finishSprite(lmHuts()), src: 'coded (PixelLab k9_lm_huts_pixen_* rejected: oblique view, unreadable)' },
    { type: 'snowcat_wreck', img: finishSprite(lmSnowcat()), src: 'coded' },
  ];
}
function packLandmarks(list) {
  const PAD = 2;
  let x = PAD, y = PAD, rowH = 0, W = 0;
  const at = list.map((s) => {
    if (x + s.img.width + PAD > 256) { x = PAD; y += rowH + PAD; rowH = 0; }
    const p = [x, y];
    x += s.img.width + PAD; rowH = Math.max(rowH, s.img.height); W = Math.max(W, x);
    return p;
  });
  const sheet = blank(W, y + rowH + PAD);
  list.forEach((s, k) => blit(sheet, s.img, at[k][0], at[k][1]));
  const manifest = {
    version: 1,
    generator: 'tools/artgen/stages/classic_s9.mjs (coded height-field painter + PixelLab v2 + clean)',
    image: 'landmarks.png',
    note: 'Decorative Classic Stage 9 set-pieces (tasks k9, f4, a5), top-left anchored, unified 45-degree lower-right hard cast shadow baked (#0b0d1a @ 150, length = 0.8 * height). Not destructible; no guns, no hazard markings. Map anchors v8_landmark_s9_<type> resolve to v8p_lm_s9_<type>.',
    sprites: list.map((s, k) => ({
      id: `v8p_lm_s9_${s.type}`, x: at[k][0], y: at[k][1], w: s.img.width, h: s.img.height, anchorX: 0, anchorY: 0,
      layer: 'L0_Terrain', pixelScale: 1, silhouette: false, tags: ['landmark', 'decorative', 'classic_s9', s.type],
      shadowTint: s.shadow ?? 'snow', rawSource: s.src, colors: analyzeImage(stripTranslucent(s.img)).uniqueColors,
    })),
  };
  return { sheet, manifest };
}
const stripTranslucent = (im) => { const o = { ...im, data: im.data.slice() }; for (let i = 0; i < o.width * o.height; i++) if (o.data[i * 4 + 3] < 255) o.data[i * 4 + 3] = 0; return o; };

// ── Mock screens (270 x 360) ────────────────────────────────────────────────────────────────────────────────────
const PAIR = { 'I,S': ['ice_snow', 'S'], 'S,I': ['ice_snow', 'S'], 'S,R': ['snow_rock', 'R'], 'R,S': ['snow_rock', 'R'], 'W,S': ['water_snow', 'S'], 'S,W': ['water_snow', 'S'], 'C,S': ['concrete_snow', 'S'], 'S,C': ['concrete_snow', 'S'] };
const BASE = { S: 'snow_v', I: 'bare_ice_v', R: 'rock_v', C: 'concrete_v' };
const NVAR = { S: 4, I: 3, R: 1, C: 4 };
function valueNoise(i, j, cell, salt) {
  const fi = i / cell, fj = j / cell, i0 = Math.floor(fi), j0 = Math.floor(fj), u = fi - i0, v = fj - j0;
  const sm = (t) => t * t * (3 - 2 * t), a = hash(i0, j0, salt), b = hash(i0 + 1, j0, salt), c = hash(i0, j0 + 1, salt), d = hash(i0 + 1, j0 + 1, salt);
  return (a + (b - a) * sm(u)) * (1 - sm(v)) + (c + (d - c) * sm(u)) * sm(v);
}
/** Compose a mock from a vertex-material function. Tiles are 16 px; the 270 x 360 view starts at (ox, oy). */
export function composeMock(kit, spec) {
  const byId = new Map(kit.map((e) => [e.id, e.img]));
  const TW = 18, TH = 24, ox = 9, oy = 8;
  const V = (i, j) => spec.vertex(i, j);
  const world = blank(TW * T, TH * T);
  const tileMat = [];
  for (let j = 0; j < TH; j++) for (let i = 0; i < TW; i++) {
    const c = [V(i, j), V(i + 1, j), V(i, j + 1), V(i + 1, j + 1)];
    const set = [...new Set(c)];
    let img;
    if (set.length === 1) {
      const m = set[0];
      tileMat[j * TW + i] = m;
      if (m === 'W') { img = blank(T, T); for (let y = 0; y < T; y++) for (let x = 0; x < T; x++) put(img, x, y, WATER[2]); }
      else if (m === 'S' && valueNoise(i, j, 4, 9) < 0.6) img = byId.get(`snow_v${4 + Math.floor(hash(i, j, 6) * 2)}`); // calm snow in broad fields, streaks in low-frequency clusters
      else if (m === 'C') { const r = hash(i, j, 5); img = byId.get(`concrete_v${r < 0.64 ? 0 : r < 0.76 ? 1 : r < 0.9 ? 2 : 3}`); }
      else img = byId.get(`${BASE[m]}${Math.floor(hash(i, j, 5) * NVAR[m])}`);
    } else {
      if (set.length > 2 || !PAIR[set.join(',')]) throw new Error(`mock ${spec.name}: tile ${i},${j} mixes ${c.join('')}`);
      const [pair, up] = PAIR[set.join(',')];
      const mask = (c[0] === up ? 1 : 0) | (c[1] === up ? 2 : 0) | (c[2] === up ? 4 : 0) | (c[3] === up ? 8 : 0);
      img = byId.get(`wang_${pair}_m${String(mask).padStart(2, '0')}`);
      tileMat[j * TW + i] = pair;
    }
    blit(world, img, i * T, j * T);
  }
  const used = new Set();
  for (const [id, ti0, tj0] of spec.blocks ?? []) {
    const parts = kit.filter((e) => e.block?.id === id);
    const n = parts[0].block.cols, want = parts[0].material === 'snow' ? 'S' : 'I';
    const ok = (ti, tj) => { for (let y = tj; y < tj + n; y++) for (let x = ti; x < ti + n; x++) if (x < 0 || y < 0 || x >= TW || y >= TH || tileMat[y * TW + x] !== want || used.has(y * TW + x)) return false; return true; };
    let best = null;
    for (let tj = 0; tj < TH; tj++) for (let ti = 0; ti < TW; ti++) if (ok(ti, tj)) { const d = Math.hypot(ti - ti0, tj - tj0); if (!best || d < best[2]) best = [ti, tj, d]; }
    if (!best || best[2] > 4) { console.warn(`mock ${spec.name}: no room for block ${id} near ${ti0},${tj0}`); continue; }
    const [ti, tj] = best;
    for (let y = tj; y < tj + n; y++) for (let x = ti; x < ti + n; x++) used.add(y * TW + x);
    for (const p of parts) blit(world, p.img, (ti + p.block.bx) * T, (tj + p.block.by) * T);
  }
  // fjord water in world space: every water-ramp pixel (D0-D5) takes the weave; SH under-lines stay
  for (let y = 0; y < world.height; y++) for (let x = 0; x < world.width; x++) {
    const h = hexAt(world, x, y);
    if (h && WATER.slice(1).includes(h)) put(world, x, y, weaveHex(weave(x, y, spec.frame ?? 0, hash(x >> 6, y >> 6, 3) < 0.5 ? 0 : 1, (spec.darkWater ?? (() => false))(x, y))));
  }
  for (const [k, x, y] of spec.floes ?? []) blit(world, kit.find((e) => e.id === k).img, x + ox, y + oy);
  // pipelines and walkways as an overlay painted onto the composed ground (same painter as the kit tiles)
  if (spec.pipes || spec.walkways) {
    const sc = new Scene(world.width, world.height);
    for (const w of spec.walkways ?? []) {
      const [i0, j0, i1, j1] = w;
      const horiz = j0 === j1;
      for (let a = (horiz ? i0 : j0) * T; a < ((horiz ? i1 : j1) + 1) * T; a++) for (let b = 3; b <= 12; b++) {
        const x = horiz ? a : i0 * T + b, y = horiz ? j0 * T + b : a;
        const rail = b === 3 ? 'L' : b === 12 ? 'R' : null;
        const post = rail && mod(a, 8) === 3;
        sc.set(x, y, rail === 'L' ? (post ? STEEL[4] : STEEL[3]) : rail === 'R' ? (post ? STEEL[2] : STEEL[1]) : mod(a, 2) ? STEEL[1] : STEEL[2], rail ? 3 : 2);
      }
    }
    for (const p of spec.pipes ?? []) drawPipes(sc, p.i * T + 7.5, p.j * T + 7.5, p.arms, p);
    const done = sc.finish({ ground: world, shadowOf: SHADOW_ON });
    world.data.set(done.data);
  }
  for (const [type, x, y] of spec.landmarks ?? []) blit(world, spec.lm.get(type), x + ox, y + oy);
  return crop(world, ox, oy, 270, 360);
}
/** World-to-view helpers for the specs: pipes are given in tile coordinates of the 18 x 24 world (view = world - (9, 8)). */
function mockSpecs(lm) {
  const S = 'S';
  const ell = (i, j, ci, cj, ri, rj) => ((i - ci) / ri) ** 2 + ((j - cj) / rj) ** 2 <= 1;
  const iceShelf = {
    name: 'ice-shelf',
    vertex: (i, j) => {
      if (ell(i, j, 14.8, 3.2, 2.2, 1.8) || ell(i, j, 1.5, 11.5, 1.6, 1.3)) return 'R';
      if (Math.abs(j - 0.42 * i - 6.4) < 2.9 && i < 13 && i > 3) return 'I';
      if (ell(i, j, 3.2, 19.5, 3.4, 2.6) || ell(i, j, 15.5, 21.5, 2.6, 2.2)) return 'I';
      return S;
    },
    blocks: [['crevasse_fork', 5, 6], ['crevasse_zigzag', 9, 9], ['sastrugi_a', 12, 15], ['sastrugi_c', 1, 1], ['crevasse_rift', 2, 18], ['sastrugi_b', 4, 13], ['sastrugi_c', 13, 9]],
    pipes: [
      ...[23, 22, 21, 20, 18, 17, 16, 15].map((j) => ({ i: 9, j, arms: ['N', 'S'], trestle: j % 2 === 0 })),
      { i: 9, j: 19, arms: ['N', 'S', 'W'] },
      { i: 9, j: 14, arms: ['S', 'E'] },
      ...[10, 11, 12, 13, 14, 15, 16, 17].map((i) => ({ i, j: 14, arms: ['E', 'W'], trestle: i % 2 === 1, valve: i === 12 })),
      ...[8, 7].map((i) => ({ i, j: 19, arms: ['E', 'W'], trestle: i === 7 })),
      { i: 6, j: 19, arms: ['E'], cap: true },
    ],
    landmarks: [['silo_a', 196, 186], ['mast', 150, 2], ['snowcat_wreck', 30, 250]],
  };
  const fjord = {
    name: 'fjord-edge',
    vertex: (i, j) => {
      const coast = 7.6 + 2 * Math.sin(j * 0.27) + (j > 15 ? (j - 15) * 0.35 : 0);
      if (i < coast) return 'W';
      if (ell(i, j, 15.4, 15, 1.8, 2) || ell(i, j, 13.4, 3.6, 1.5, 1.3)) return 'R';
      return S;
    },
    blocks: [['sastrugi_b', 13, 19], ['sastrugi_a', 11, 8], ['sastrugi_c', 15, 9]],
    floes: [['floe_l0', 20, 24], ['floe_s3', 70, 78], ['floe_l1', 14, 160], ['floe_s4', 84, 236], ['floe_l2', 36, 282], ['floe_s5', 8, 336], ['floe_s3', 64, 4], ['floe_s4', 40, 120]],
    landmarks: [['icebreaker', 108, 96], ['nunatak', 186, 200], ['supply_huts', 196, 104]],
  };
  const pad = {
    name: 'industrial-pad',
    vertex: (i, j) => {
      if (i >= 3 && i <= 15 && j >= 5 && j <= 19 && !(i >= 13 && j >= 16)) return 'C';
      if (ell(i, j, 1.2, 22.5, 1.5, 1.2)) return 'R';
      if (ell(i, j, 15.5, 1.5, 2.4, 1.4)) return 'I';
      return S;
    },
    pipes: [
      ...[3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17].filter((i) => i !== 10).map((i) => ({ i, j: 12, arms: ['E', 'W'], trestle: i % 3 === 0, valve: i === 6 })),
      { i: 10, j: 12, arms: ['E', 'W', 'S'] },
      ...[13, 14, 15, 16].map((j) => ({ i: 10, j, arms: ['N', 'S'], valve: j === 15 })),
      { i: 10, j: 17, arms: ['N', 'E'] },
      ...[11, 12, 13, 14, 15, 16, 17].map((i) => ({ i, j: 17, arms: ['E', 'W'], trestle: i % 2 === 0 })),
    ],
    walkways: [[4, 9, 9, 9], [5, 13, 5, 17]],
    landmarks: [['pump_station', 158, 100], ['derrick', 30, 150], ['silo_b', 8, 26], ['supply_huts', 182, 2], ['silo_a', 210, 270]],
  };
  for (const s of [iceShelf, fjord, pad]) s.lm = lm;
  return [iceShelf, fjord, pad];
}

// ── Build entry ─────────────────────────────────────────────────────────────────────────────────────────────────
const sha = (buf) => createHash('sha256').update(buf).digest('hex');
async function build(args) {
  const kit = collectKit();
  const { sheet, tiles } = packKit(kit);
  const kitDir = join(REPO_ROOT, 'assets/tiles/classic_s9');
  mkdirSync(kitDir, { recursive: true });
  writePng(join(kitDir, 'kit.png'), sheet);
  const kitJson = {
    version: 1, stage: 'classic_s9', generator: 'tools/artgen/stages/classic_s9.mjs (pixellab-v2+clean-v1 organic, coded geometry)',
    palette: 'assets/palettes/classic_s9.json', image: 'kit.png', tileSize: T, pixelScale: 1, tileCount: tiles.length,
    note: 'Classic Stage 9 Glacier Pipe terrain kit (task k9; assets only). kind: base | transition (Wang corner set, maskBits NW=1 NE=2 SW=4 SE=8 set = corner is `upper`) | block (cols x rows tiles placed together, feathered into the plain body) | pattern (48 px periodic fjord weave, 4 frames) | coded (pipelines, walkways, concrete; ground = snow | concrete | overlay with translucent #0b4378@178 shadow) | decal (ice floes, alpha). Water pixels in water_snow tiles use D0-D5 (water[1..6]) and should be re-sampled from the world-space weave at runtime; SH (water[0]) marks the dark under-line under the shelf and stays.',
    imageSha256: sha(readFileSync(join(kitDir, 'kit.png'))),
    tiles,
  };
  writeFileSync(join(kitDir, 'kit.json'), `${JSON.stringify(kitJson, null, 1)}\n`);
  const lmList = collectLandmarks();
  const { sheet: lmSheet, manifest } = packLandmarks(lmList);
  const lmDir = join(REPO_ROOT, 'assets/sprites/classic_s9-landmarks');
  mkdirSync(lmDir, { recursive: true });
  writePng(join(lmDir, 'landmarks.png'), lmSheet);
  manifest.imageSha256 = sha(readFileSync(join(lmDir, 'landmarks.png')));
  writeFileSync(join(lmDir, 'manifest.json'), `${JSON.stringify(manifest, null, 1)}\n`);
  console.log(`kit: ${tiles.length} tiles, ${sheet.width}x${sheet.height}; landmarks: ${manifest.sprites.map((s) => `${s.id} ${s.w}x${s.h} ${s.colors}c`).join(', ')}`);
  if (args.includes('--evidence')) await evidence(kit, lmList, sheet, lmSheet);
}

// ── Evidence (mock screens with live shots/bullets baked by the game's own FX bakery) ───────────────────────────
/** Committed pack sprite that replaces legacy atlas id `replaces` (the procedural bakery no longer draws the pickups). */
function packSprite(pack, replaces) {
  const dir = join(REPO_ROOT, 'assets/sprites', pack);
  const manifest = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8'));
  const s = manifest.sprites.find((e) => e.replaces === replaces);
  if (!s) throw new Error(`${pack}: no sprite replaces ${replaces}`);
  return crop(readPng(join(dir, manifest.image)), s.x, s.y, s.w, s.h);
}
async function bakeFx() {
  const { createServer } = await import('vite');
  const vite = await createServer({ root: REPO_ROOT, appType: 'custom', server: { middlewareMode: true }, logLevel: 'error' });
  try {
    const fx = await vite.ssrLoadModule('/src/render/sprites/bakery/v8Fx.ts');
    const bakery = await vite.ssrLoadModule('/src/render/sprites/proceduralBakery.ts');
    const all = new Map([...bakery.bakeCoreSprites({ includeNormals: false }), ...fx.bakeV8FxSprites1x()]);
    const take = (id) => {
      const s = all.get(id);
      const im = { width: s.width, height: s.height, data: new Uint8Array(s.rgba) };
      if (s.pixelScale !== 2) return im;
      const o = blank(s.width / 2, s.height / 2); // 2x-density art -> 1 logical px (centre sample of each 2x2)
      for (let y = 0; y < o.height; y++) for (let x = 0; x < o.width; x++) o.data.set(im.data.subarray(((y * 2 + 1) * im.width + x * 2 + 1) * 4, ((y * 2 + 1) * im.width + x * 2 + 1) * 4 + 4), (y * o.width + x) * 4);
      return o;
    };
    return { shot: take('v8_shot_spread_lv3_0'), side: take('v8_shot_spread_side_lv3_0'), shot6: take('v8_shot_spread_lv6_0'), bullet: take('bullet_enemy_orb'), bulletMed: take('bullet_enemy_med'), pickup: packSprite('s2-small', 'pickup_p') };
  } finally { await vite.close(); }
}
function overlayFx(img, fx, salt) {
  const out = { ...img, data: img.data.slice() };
  // player stream: two columns of main shots with side shots, as fired from the bottom centre
  for (let k = 0; k < 7; k++) {
    const y = 330 - k * 46;
    blit(out, fx.shot, 126, y); blit(out, fx.shot, 138, y);
    blit(out, fx.side, 112 - k * 9, y + 8); blit(out, fx.side, 156 + k * 9, y + 8);
  }
  for (let k = 0; k < 5; k++) blit(out, fx.shot6, 30 + k * 52, 40 + mod(k * 67 + salt * 31, 240));
  // enemy bullets: a fan and singles spread over every material in the screen
  for (let k = 0; k < 14; k++) blit(out, k % 3 ? fx.bullet : fx.bulletMed, 8 + Math.floor(hash(k, salt, 11) * 250), 10 + Math.floor(hash(k, salt, 12) * 330));
  blit(out, fx.pickup, 220, 60 + salt * 40);
  return out;
}
function oklabOf(hex) { const [r, g, b] = rgbOf(hex); return rgbToOklab(r, g, b); }
const dE = (a, b) => { const p = oklabOf(a), q = oklabOf(b); return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]) * 100; };
async function evidence(kit, lmList, kitSheet, lmSheet) {
  const out = join(REPO_ROOT, 'agents/graphics-review/rollout/k9');
  mkdirSync(out, { recursive: true });
  const fx = await bakeFx();
  const lm = new Map(lmList.map((s) => [s.type, s.img]));
  const specs = mockSpecs(lm);
  const mocks = specs.map((s) => [s.name, composeMock(kit, s)]);
  // Stage 2 reference frames: final strip is 4 frames of 540 x 720 (2x); sample to 270 x 360
  const strip = readPng(join(REPO_ROOT, 'tools/reference/stage2-refined-start-mid-late-boss.png'));
  const s2 = (k) => { const fw = strip.width / 4, o = blank(270, 360); for (let y = 0; y < 360; y++) for (let x = 0; x < 270; x++) o.data.set(strip.data.subarray(((y * 2) * strip.width + k * fw + x * 2) * 4, ((y * 2) * strip.width + k * fw + x * 2) * 4 + 4), (y * 270 + x) * 4); return o; };
  const s2land = s2(0), s2sea = s2(1);
  const withFx = mocks.map(([n, im], k) => [n, overlayFx(im, fx, k)]);
  const row = (imgs, gap = 4, bg = '#202434') => {
    const W = imgs.reduce((a, im) => a + im.width, 0) + gap * (imgs.length - 1), H = Math.max(...imgs.map((i) => i.height));
    const o = blank(W, H); for (let i = 0; i < W * H; i++) o.data.set([...rgbOf(bg), 255], i * 4);
    let x = 0; for (const im of imgs) { blit(o, im, x, 0); x += im.width + gap; }
    return o;
  };
  writePng(join(out, 'mocks-1x-vs-stage2.png'), row([s2land, ...withFx.map(([, im]) => im), s2sea]));
  writePng(join(out, 'mocks-1x-terrain-only.png'), row(mocks.map(([, im]) => im)));
  const crops = { 'ice-shelf': [60, 120], 'fjord-edge': [0, 40], 'industrial-pad': [60, 110] };
  for (const [n, im] of withFx) {
    const [cx, cy] = crops[n];
    const ref = n === 'fjord-edge' ? s2sea : s2land;
    writePng(join(out, `mock-${n}-3x-vs-stage2.png`), row([scaleNearest(crop(ref, 30, 100, 150, 200), 3), scaleNearest(crop(im, cx, cy, 150, 200), 3)], 6));
  }
  // kit and landmark contact sheets
  writePng(join(out, 'kit-1x.png'), kitSheet);
  writePng(join(out, 'kit-3x.png'), scaleNearest(kitSheet, 3));
  const snowField = blank(lmSheet.width + 8, lmSheet.height + 8);
  const snowTile = kit.find((e) => e.id === 'snow_v0').img;
  for (let y = 0; y < snowField.height; y += T) for (let x = 0; x < snowField.width; x += T) blit(snowField, snowTile, x, y);
  blit(snowField, lmSheet, 4, 4);
  writePng(join(out, 'landmarks-on-snow-1x.png'), snowField);
  writePng(join(out, 'landmarks-on-snow-3x.png'), scaleNearest(snowField, 3));
  // readability: shot body / bullet body against every terrain colour (OKLab dE x 100)
  const shotBody = '#08e8dc', bulletBody = '#d41ae8';
  const terrain = uniq([...WATER, ...EDGE, ...SNOW, ...ICE, ...ROCK, ...CONC, ...PIPE, ...STEEL]);
  const rows = terrain.map((h) => `| ${h} | ${dE(shotBody, h).toFixed(1)} | ${dE(bulletBody, h).toFixed(1)} |`);
  const { computeMetrics } = await import('../../gfx/metrics.mjs');
  const met = mocks.map(([n, im]) => { const m = computeMetrics(im); return `| ${n} | ${['meanS', 'p05V', 'p95V', 'fracV60', 'uniqueColors', 'macroV', 'microV', 'ratio'].map((k) => (typeof m[k] === 'number' ? m[k].toFixed(3) : m[k])).join(' | ')} |`; });
  writeFileSync(join(out, 'readability.md'), `# k9 readability and screen metrics (generated)\n\nOKLab dE x 100 of the aqua player-shot body (${shotBody}) and the magenta bullet body (${bulletBody}) against each Stage 9 terrain colour.\n\n| colour | shot dE | bullet dE |\n|---|---|---|\n${rows.join('\n')}\n\n## Mock terrain metrics (no sprites)\n\n| mock | meanS | vP05 | vP95 | %V>0.6 | colours | macro sigmaV | micro sigmaV | macro/micro |\n|---|---|---|---|---|---|---|---|---|\n${met.join('\n')}\n`);
  console.log(`evidence -> ${out}`);
}

// ── f4 (v0.8 wave 4): deterministic repairs without the PixelLab cache ─────────────────────────────────────────────
// `retone`: map the committed kit.png from the k9 snow ramp (SNOW_V1) to the current one (idempotent).
// `landmarks`: rebuild the coded set-pieces (pump <= 16 colours, derrick capped + outlined, huts/snowcat drifts) and keep
// the PixelLab nunatak from the committed sheet (retoned); the icebreaker is dropped (this stage has no water).
const RETONE = zip(SNOW_V1, SNOW);
function retoneKit() {
  const kitDir = join(REPO_ROOT, 'assets/tiles/classic_s9');
  const img = mapColours(readPng(join(kitDir, 'kit.png')), RETONE);
  writePng(join(kitDir, 'kit.png'), img);
  const idx = readFileSync(join(kitDir, 'kit.json'), 'utf8');
  const was = JSON.parse(idx).imageSha256;
  writeFileSync(join(kitDir, 'kit.json'), idx.replace(was, sha(readFileSync(join(kitDir, 'kit.png')))));
}
function patchLandmarks() {
  const lmDir = join(REPO_ROOT, 'assets/sprites/classic_s9-landmarks');
  const old = JSON.parse(readFileSync(join(lmDir, 'manifest.json'), 'utf8'));
  const atlas = readPng(join(lmDir, 'landmarks.png'));
  const keep = (type, shadowLen) => {
    const s = old.sprites.find((e) => e.id === `v8p_lm_s9_${type}`);
    return { type, img: recastSilhouetteShadow(mapColours(crop(atlas, s.x, s.y, s.w, s.h), RETONE), shadowLen), src: s.rawSource };
  };
  const list = [...collectLandmarks({ codedOnly: true }), keep('nunatak', LANDMARK_SHADOW_TIERS.tall)];
  const { sheet, manifest } = packLandmarks(list);
  manifest.note = manifest.note.concat(' f4: icebreaker dropped (no water on this stage); snow retoned to V 0.83. a5: unified #0b0d1a @ 150 45-deg cast shadows.');
  writePng(join(lmDir, 'landmarks.png'), sheet);
  manifest.imageSha256 = sha(readFileSync(join(lmDir, 'landmarks.png')));
  writeFileSync(join(lmDir, 'manifest.json'), `${JSON.stringify(manifest, null, 1)}\n`);
  console.log(manifest.sprites.map((s) => `${s.id} ${s.w}x${s.h} ${s.colors}c`).join(', '));
}

const cmd = isMain(import.meta.url) ? (process.argv[2] ?? '') : undefined;
if (cmd === 'gen') await gen(process.argv.slice(3));
else if (cmd === 'build') await build(process.argv.slice(3));
else if (cmd === 'retone') retoneKit();
else if (cmd === 'landmarks') patchLandmarks();
else if (cmd !== undefined) { console.error('usage: classic_s9.mjs gen|build|retone|landmarks'); process.exit(2); }
