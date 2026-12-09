// Classic Stage 2 decorative landmark pack (task s2a): cached PixelLab candidates -> cleaned, palette-locked sprites
// with a baked hard cast shadow, packed as a schema-v1 sprite pack:
//   node tools/artgen/build_s2_landmarks.mjs [--preview <dir>]
// Writes assets/sprites/pilot-landmarks/{manifest.json,landmarks.png}. Deterministic given the raw cache.
// Decorative set-pieces must not read as the destructible enemy structures: no hazard/warning markings (yellow is
// painted out before quantising), muted ramps only, no gun barrels (the Phase 1 gun bunker is not used) and no hangar
// (the closest look-alike of the destructible hangar enemy).
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { readPng, scaleNearest, writePng } from '../gfx/png.mjs';
import { addHardCastShadow, buildPaletteEntries, cleanImage, hexToRgb, rgbToHsv } from './clean.mjs';
import { LANDMARK_SHADOW_ALPHA, LANDMARK_SHADOW_HEX, LANDMARK_SHADOW_TIERS } from './landmarkShadow.mjs';
import { DEFAULT_RAW_DIR, REPO_ROOT } from './pixellab.mjs';
import { readFileSync } from 'node:fs';

const s2 = JSON.parse(readFileSync(join(REPO_ROOT, 'assets/palettes/classic_s2.json'), 'utf8'));
const units = JSON.parse(readFileSync(join(REPO_ROOT, 'assets/palettes/units.json'), 'utf8'));
const uniq = (a) => [...new Set(a)];
const GREYS = s2.ground.slice(6, 10);
const WOOD = ['#7a5a34', '#9a7446', '#8a7a52', '#c9a56a', '#dfc083'];
const { rust: RUST, teal: TEAL } = s2.structures;
const K = s2.shared.black;
const PAL = {
  concrete: uniq([K, ...GREYS, ...units.steel.slice(1), ...units.dark_metal, ...units.glass.slice(0, 3)]),
  pier: uniq([K, ...WOOD, ...units.steel.slice(0, 4), ...units.dark_metal]),
  crane: uniq([K, ...TEAL, ...GREYS.slice(0, 3), ...units.steel.slice(1, 4)]),
  lighthouse: uniq([K, ...GREYS, ...RUST.slice(1), '#8a7a52', '#9a7446', units.steel[3]]),
  cargo: uniq([K, ...RUST, ...TEAL, ...GREYS.slice(0, 3)]),
  roof: uniq([K, ...RUST, ...GREYS, units.steel[2]]),
  dock: uniq([K, ...WOOD, ...RUST.slice(0, 3), ...GREYS.slice(0, 2)]),
};

const SPECS = [
  { type: 'radar', raw: 'lm_radar_v1/raw_1.png', pal: 'concrete', paintOut: true, shadow: LANDMARK_SHADOW_TIERS.medium },
  { type: 'pier', raw: 'lm_pier_v1/raw_13.png', pal: 'pier', shadow: LANDMARK_SHADOW_TIERS.low },
  { type: 'tower', raw: 's2a_lm_tower_v1/raw_7.png', pal: 'concrete', shadow: LANDMARK_SHADOW_TIERS.medium },
  { type: 'crane', raw: 's2a_lm_crane_v1/raw_3.png', pal: 'crane', shadow: LANDMARK_SHADOW_TIERS.medium },
  { type: 'lighthouse', raw: 's2a_lm_lighthouse_v1/raw_1.png', pal: 'lighthouse', shadow: LANDMARK_SHADOW_TIERS.medium },
  { type: 'containers', raw: 's2a_lm_containers_v1/raw_15.png', pal: 'cargo', shadow: LANDMARK_SHADOW_TIERS.medium },
  { type: 'warehouse', raw: 's2a_lm_warehouse_v1/raw_7.png', pal: 'roof', shadow: LANDMARK_SHADOW_TIERS.medium },
  { type: 'boathouse', raw: 's2a_lm_boathouse_v1/raw_3.png', pal: 'dock', shadow: LANDMARK_SHADOW_TIERS.low },
];

function trimAlpha(img, threshold = 128) {
  let x0 = img.width, y0 = img.height, x1 = -1, y1 = -1;
  for (let y = 0; y < img.height; y++) for (let x = 0; x < img.width; x++) {
    if (img.data[(y * img.width + x) * 4 + 3] < threshold) continue;
    x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y);
  }
  const w = x1 - x0 + 1, h = y1 - y0 + 1;
  const data = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) data.set(img.data.subarray(((y0 + y) * img.width + x0) * 4, ((y0 + y) * img.width + x1 + 1) * 4), y * w * 4);
  return { width: w, height: h, data };
}

/** Paint hazard/warning yellow out: rows that are >= 25% yellow become flat concrete; stray yellow becomes grey. */
function paintOutYellow(img) {
  const out = { ...img, data: img.data.slice() };
  const [cr, cg, cb] = hexToRgb(GREYS[2]);
  const isYellow = (o) => {
    if (out.data[o + 3] < 128) return false;
    const { h, s, v } = rgbToHsv(out.data[o], out.data[o + 1], out.data[o + 2]);
    return h >= 30 && h <= 62 && s > 0.45 && v > 0.45;
  };
  for (let y = 0; y < img.height; y++) {
    let n = 0, opaque = 0;
    for (let x = 0; x < img.width; x++) { const o = (y * img.width + x) * 4; if (out.data[o + 3] >= 128) opaque++; if (isYellow(o)) n++; }
    const band = opaque && n >= opaque * 0.25;
    for (let x = 0; x < img.width; x++) {
      const o = (y * img.width + x) * 4;
      if (out.data[o + 3] < 128) continue;
      if (band || isYellow(o)) out.data.set([cr, cg, cb], o);
    }
  }
  return out;
}

const sprites = [];
for (const spec of SPECS) {
  let raw = trimAlpha(readPng(join(DEFAULT_RAW_DIR, spec.raw)));
  if (spec.paintOut) raw = paintOutYellow(raw);
  const res = cleanImage(raw, {
    paletteEntries: buildPaletteEntries(PAL[spec.pal]),
    maxColors: 16,
    orphanPasses: 2,
    removeStraySpecks: true,
    selectiveOutline: true,
    outlineHex: K,
    shadowThreshold: 0.1,
  });
  const d = spec.shadow ?? LANDMARK_SHADOW_TIERS.medium;
  const img = addHardCastShadow(res.image, { dx: d, dy: d, shadowHex: LANDMARK_SHADOW_HEX, shadowAlpha: LANDMARK_SHADOW_ALPHA });
  sprites.push({ spec, img, report: res.report });
}

// Pack in rows of at most 256 px.
const PAD = 2;
let x = PAD, y = PAD, rowH = 0, W = 0;
const placed = sprites.map((s) => {
  if (x + s.img.width + PAD > 256) { x = PAD; y += rowH + PAD; rowH = 0; }
  const at = { x, y };
  x += s.img.width + PAD;
  rowH = Math.max(rowH, s.img.height);
  W = Math.max(W, x);
  return at;
});
const H = y + rowH + PAD;
const sheet = { width: W, height: H, data: new Uint8Array(W * H * 4) };
sprites.forEach((s, k) => {
  for (let r = 0; r < s.img.height; r++) sheet.data.set(s.img.data.subarray(r * s.img.width * 4, (r + 1) * s.img.width * 4), ((placed[k].y + r) * W + placed[k].x) * 4);
});
const manifest = {
  version: 1,
  generator: 'tools/artgen/build_s2_landmarks.mjs (PixelLab v2 + clean)',
  image: 'landmarks.png',
  note: 'Decorative Classic Stage 2 set-pieces, top-left anchored, hard cast shadow baked (black, alpha 150). Map anchors v8_landmark_<type> resolve to v8p_lm_<type>.',
  sprites: sprites.map((s, k) => ({
    id: `v8p_lm_${s.spec.type}`,
    x: placed[k].x,
    y: placed[k].y,
    w: s.img.width,
    h: s.img.height,
    anchorX: 0,
    anchorY: 0,
    layer: 'L0_Terrain',
    pixelScale: 1,
    silhouette: false,
    tags: ['landmark', 'decorative', 'classic_s2', s.spec.type],
    rawSource: s.spec.raw,
    colors: s.report.uniqueColors,
  })),
};
const dir = join(REPO_ROOT, 'assets/sprites/pilot-landmarks');
mkdirSync(dir, { recursive: true });
writePng(join(dir, 'landmarks.png'), sheet);
writeFileSync(join(dir, 'manifest.json'), `${JSON.stringify(manifest, null, 1)}\n`);
console.log(JSON.stringify(manifest.sprites.map((s) => `${s.id} ${s.w}x${s.h} ${s.colors}c`)));
const pv = process.argv.indexOf('--preview');
if (pv > 0) writePng(join(process.argv[pv + 1], 'landmarks-4x.png'), scaleNearest(sheet, 4));
