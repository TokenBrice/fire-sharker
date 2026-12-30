#!/usr/bin/env node
// Fire Sharker v0.8 (Wave A1 — Nano Banana 3 Title Art Upgrade) — Deterministic Title Screen Art Builder.
//
// Outputs under `assets/ui/title/`:
//   - logo.png                   (234x66 chunky bevelled metal + flame + swept dorsal shark-fin logotype)
//   - hero-sea.png               (640x400 NB3 burning twilight dusk sky + deep dark cobalt ocean, seamless y=360..400)
//   - hero-coast.png             (640x400 NB3 burning coastal naval base + 2 burning gunmetal warships)
//   - hero-smoke.png             (640x400 NB3 chunky billowing dark charcoal battle smoke plumes underlit amber + embers)
//   - hero-planes.png            (640x220 NB3 35-deg banking hero MK-I Fire Shark + P2/P1 echelon wingmen)
//   - hero-flame-{0,1,2}.png     (640x220 3-frame NB3 roaring white-hot gold/orange D10 flamethrower + wing flashes)
//   - planes/wpn_*_p{1,2}.png    (46x48 integer-scale extracts from v7-planes-jets & v7-planes-props)
//   - manifest.json              (dimensions, palette count, forbidden-magenta count, SHA-256 hashes)
//
// Usage:
//   node tools/uiart/build_title_art.mjs            # deterministic rebuild from committed cleaned 1x sources/nb3_*.png
//   node tools/uiart/build_title_art.mjs --from-raw # re-clean raw NB3 plates into assets/ui/title/sources/nb3_*.png first
//   node tools/uiart/build_title_art.mjs --check    # verify committed outputs match deterministic build
//   node tools/uiart/build_title_art.mjs --preview  # also write composite 640x360 & 640x400 previews to nb3-raw/
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isMain } from '../gfx/cli.mjs';
import { encodePng, pngPixelsEqual, readPng, writePng } from '../gfx/png.mjs';
import {
  buildPaletteEntries,
  hexToRgb,
  isForbiddenMagenta,
  rgbToHex,
} from '../artgen/clean.mjs';
import {
  auditAsset,
  chromaSalientSnap,
  cropRect,
  cropToAlpha,
  decodeImageAny,
  eliminateAllOrphans,
  floodKeyBackground,
} from '../artgen/nb3.mjs';
import { buildTitleLogo } from './title_logo.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const OUT_DIR = join(ROOT, 'assets/ui/title');
const SRC_DIR = join(OUT_DIR, 'sources');
const PLANES_DIR = join(OUT_DIR, 'planes');
const RAW_NB3_DIR = join(ROOT, 'agents/graphics-review/nb3-raw/wA-title-hero');

const PAL_JSON = JSON.parse(readFileSync(join(ROOT, 'assets/ui/title/palette.json'), 'utf8'));
const ALL_HEX = [...new Set(Object.values(PAL_JSON.groups).flat())];
const PAL_ALL = buildPaletteEntries(ALL_HEX);

const palSubset = (groups) => {
  const hexes = [];
  for (const g of groups) {
    if (Array.isArray(g)) hexes.push(...g);
    else hexes.push(...PAL_JSON.groups[g]);
  }
  return buildPaletteEntries([...new Set(hexes)]);
};

const PAL_SKY = palSubset([
  'outline',
  PAL_JSON.groups.sea.slice(0, 2),
  PAL_JSON.groups.coast_smoke.slice(0, 4),
  PAL_JSON.groups.livery_red.slice(0, 2),
  PAL_JSON.groups.flame.slice(0, 7),
  'wingman_amber',
]);
const PAL_SEA_UPPER = palSubset([
  'outline',
  PAL_JSON.groups.sea.slice(0, 7),
  PAL_JSON.groups.glass.slice(0, 2),
  PAL_JSON.groups.flame.slice(0, 7),
  'wingman_amber',
  PAL_JSON.groups.cream_ivory.slice(0, 3),
]);
const PAL_SEA_DEEP = palSubset([
  'outline',
  PAL_JSON.groups.sea.slice(0, 6),
  PAL_JSON.groups.glass.slice(0, 2),
]);
const PAL_WARSHIP = palSubset([
  'outline',
  'steel',
  'sea',
  'flame',
  'livery_red',
  'cream_ivory',
  PAL_JSON.groups.coast_smoke.slice(0, 4),
  'wingman_amber',
]);
const PAL_SMOKE = palSubset([
  'outline',
  'steel',
  PAL_JSON.groups.coast_smoke.slice(0, 4),
  'flame',
  PAL_JSON.groups.cream_ivory.slice(0, 3),
  'wingman_amber',
  PAL_JSON.groups.livery_red.slice(0, 3),
]);
const PAL_PLANE_P1 = palSubset([
  'outline',
  'livery_red',
  'cream_ivory',
  'glass',
  'steel',
  PAL_JSON.groups.flame.slice(4, 8),
  PAL_JSON.groups.coast_smoke.slice(0, 2),
]);
const PAL_PLANE_P2 = palSubset([
  'outline',
  'steel',
  PAL_JSON.groups.sea.slice(3, 9),
  'glass',
  PAL_JSON.groups.flame.slice(4, 7),
  PAL_JSON.groups.cream_ivory.slice(2, 4),
]);
const PAL_FLAME = palSubset([
  'flame',
  PAL_JSON.groups.livery_red.slice(1, 5),
  [PAL_JSON.groups.cream_ivory[3]],
]);

const FLAME_RAMP = PAL_JSON.groups.flame.map(hexToRgb);
const RED_RAMP = PAL_JSON.groups.livery_red.map(hexToRgb);

// 640x400: y=0..360 is exact 16:9 (1280x720 @2x, 1920x1080 @3x, 2560x1440 @4x);
// y=360..400 extends seamless dark cobalt ocean to fill 1280x800 @2x with zero letterboxing.
const HERO_W = 640;
const HERO_H = 400;
const FORE_H = 220;
const HORIZON_Y = 48;

function sha256File(p) {
  return createHash('sha256').update(readFileSync(p)).digest('hex');
}

function makeBuf(w, h) {
  return { width: w, height: h, data: new Uint8Array(w * h * 4) };
}

function setPx(im, x, y, r, g, b, a = 255) {
  if (x < 0 || y < 0 || x >= im.width || y >= im.height) return;
  const o = (y * im.width + x) * 4;
  im.data[o] = r; im.data[o + 1] = g; im.data[o + 2] = b; im.data[o + 3] = a;
}

const hash2 = (x, y, s) => {
  let n = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(s, 1442695041)) | 0;
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
};

const BAYER4 = [
  0, 8, 2, 10,
  12, 4, 14, 6,
  3, 11, 1, 9,
  15, 7, 13, 5,
];
const bayerAt = (x, y) => (BAYER4[((y & 3) << 2) | (x & 3)] + 0.5) / 16;

function blitOpaque(dst, src, ox, oy) {
  for (let y = 0; y < src.height; y++) {
    const dy = oy + y;
    if (dy < 0 || dy >= dst.height) continue;
    for (let x = 0; x < src.width; x++) {
      const dx = ox + x;
      if (dx < 0 || dx >= dst.width) continue;
      const si = (y * src.width + x) * 4;
      if (src.data[si + 3] < 128) continue;
      const di = (dy * dst.width + dx) * 4;
      dst.data[di] = src.data[si];
      dst.data[di + 1] = src.data[si + 1];
      dst.data[di + 2] = src.data[si + 2];
      dst.data[di + 3] = 255;
    }
  }
}

/**
 * Clear enclosed pure-black background pockets (e.g. inside propeller spin arcs, warship rigging,
 * or gaps between curling flame tongues) without touching thin 1px dark outlines or small dark eyes.
 */
function clearInteriorBlackVoids(img, { maxVal = 12, minArea = 120 } = {}) {
  const { width: w, height: h } = img;
  const data = img.data.slice();
  const vis = new Uint8Array(w * h);
  const queue = new Int32Array(w * h);

  for (let i = 0; i < w * h; i++) {
    if (vis[i]) continue;
    const o = i * 4;
    if (data[o + 3] < 128) continue;
    if (Math.max(data[o], data[o + 1], data[o + 2]) > maxVal) continue;

    let head = 0;
    let tail = 0;
    vis[i] = 1;
    queue[tail++] = i;
    while (head < tail) {
      const cur = queue[head++];
      const x = cur % w;
      const y = (cur - x) / w;
      const tryPush = (nx, ny) => {
        const ni = ny * w + nx;
        if (vis[ni]) return;
        const no = ni * 4;
        if (data[no + 3] < 128) return;
        if (Math.max(data[no], data[no + 1], data[no + 2]) <= maxVal) {
          vis[ni] = 1;
          queue[tail++] = ni;
        }
      };
      if (x > 0) tryPush(x - 1, y);
      if (x + 1 < w) tryPush(x + 1, y);
      if (y > 0) tryPush(x, y - 1);
      if (y + 1 < h) tryPush(x, y + 1);
    }

    if (tail >= minArea) {
      for (let k = 0; k < tail; k++) {
        const idx = queue[k] * 4;
        data[idx] = 0;
        data[idx + 1] = 0;
        data[idx + 2] = 0;
        data[idx + 3] = 0;
      }
    }
  }
  return { width: w, height: h, data };
}

/** Key out pure-dark pixels globally (for luminous flame VFX where fire has no black soot outline). */
function keyDarkLuminous(img, { maxVal = 30 } = {}) {
  const { width: w, height: h } = img;
  const data = img.data.slice();
  for (let i = 0; i < w * h; i++) {
    const o = i * 4;
    if (Math.max(data[o], data[o + 1], data[o + 2]) <= maxVal) {
      data[o] = 0; data[o + 1] = 0; data[o + 2] = 0; data[o + 3] = 0;
    }
  }
  return { width: w, height: h, data };
}

/** Build seamless 640x400 Layer 0 source from raw NB3 twilight dusk seascape. */
function cleanNb3Sea(rawPath) {
  const raw = decodeImageAny(rawPath); // 1344x756, horizon at y=151
  const rawHorizon = 151;
  const skyRaw = cropRect(raw, 0, 0, raw.width, rawHorizon);
  const seaUpperRaw = cropRect(raw, 0, rawHorizon, raw.width, Math.floor((raw.height - rawHorizon) * 0.34));
  const seaLowerRaw = cropRect(
    raw,
    0,
    rawHorizon + seaUpperRaw.height,
    raw.width,
    raw.height - rawHorizon - seaUpperRaw.height,
  );

  const skySnap = chromaSalientSnap(skyRaw, HERO_W, HORIZON_Y, PAL_SKY, {
    lWeight: 1.15,
    chromaWeight: 1.45,
    saliencyChroma: 58,
    saliencyLuma: 208,
    saliencyFrac: 0.20,
    zeroOrphans: false,
  });

  // Upper ocean (y=48..154, 106px): keeps shimmering warm amber-gold sunset reflections on waves
  const upperH = 106;
  const seaUpperSnap = chromaSalientSnap(seaUpperRaw, HERO_W, upperH, PAL_SEA_UPPER, {
    lWeight: 1.12,
    chromaWeight: 1.40,
    saliencyChroma: 54,
    saliencyLuma: 195,
    saliencyFrac: 0.22,
    zeroOrphans: false,
  });

  // Lower ocean (y=154..368, 214px): pure deep dark cobalt ocean waves, fading smoothly to calm navy at bottom
  const lowerH = 214;
  const seaLowerSnap = chromaSalientSnap(seaLowerRaw, HERO_W, lowerH, PAL_SEA_DEEP, {
    lWeight: 1.15,
    chromaWeight: 1.35,
    saliencyChroma: 48,
    saliencyLuma: 185,
    saliencyFrac: 0.25,
    zeroOrphans: false,
  });

  const out = makeBuf(HERO_W, HERO_H);
  blitOpaque(out, skySnap, 0, 0);
  blitOpaque(out, seaUpperSnap, 0, HORIZON_Y);
  blitOpaque(out, seaLowerSnap, 0, HORIZON_Y + upperH);

  // Seamless extension y=368..400 for 1280x800 @2x: smoothly mirror-sample the deep calm navy ocean rows
  // (y=330..367) with subtle horizontal wave drift and progressive fade toward deep midnight navy #010c1f
  // so there is ZERO horizontal seam and ZERO geometric pattern!
  const seamStart = HORIZON_Y + upperH + lowerH; // 368
  const [n0r, n0g, n0b] = hexToRgb('#010c1f');
  for (let y = seamStart; y < HERO_H; y++) {
    const dy = y - seamStart; // 0..31
    const srcY = seamStart - 1 - Math.min(34, dy);
    const fade = Math.pow(dy / (HERO_H - seamStart), 1.15);
    for (let x = 0; x < HERO_W; x++) {
      const sx = (x + Math.floor(dy * 1.5)) % HERO_W;
      const si = (srcY * HERO_W + sx) * 4;
      let r = out.data[si], g = out.data[si + 1], b = out.data[si + 2];
      if (fade * 0.92 > bayerAt(x, y)) {
        r = n0r; g = n0g; b = n0b;
      }
      setPx(out, x, y, r, g, b, 255);
    }
  }
  return out;
}

/** Step 0 (--from-raw): clean raw NB3 generations into committed 1x `assets/ui/title/sources/nb3_*.png`. */
function cleanRawSources() {
  mkdirSync(SRC_DIR, { recursive: true });
  const req = (name) => {
    const p = join(RAW_NB3_DIR, name);
    if (!existsSync(p)) throw new Error(`Missing raw NB3 asset: ${p}`);
    return p;
  };

  // 1. Layer 0: Twilight dusk sky & deep cobalt ocean (640x400)
  const sea = cleanNb3Sea(req('raw_sea_dusk.jpg'));
  writePng(join(SRC_DIR, 'nb3_sea.png'), sea);
  console.log(`  cleaned nb3_sea.png (${sea.width}x${sea.height}, ${auditAsset(sea).uniqueColors} cols)`);

  // 2. Layer 1A: Burning coastal naval fortress peninsula (426x271)
  {
    const raw = decodeImageAny(req('raw_coast_base.jpg'));
    const keyed = floodKeyBackground(raw, { tol: 22, seedRgb: [0, 0, 0] });
    const cropped = cropToAlpha(keyed, { pad: 2 });
    const snapped = chromaSalientSnap(cropped, 426, 271, PAL_ALL, {
      lWeight: 1.12,
      chromaWeight: 1.45,
      saliencyChroma: 56,
      saliencyLuma: 205,
      saliencyFrac: 0.22,
      alphaCoverage: 0.42,
      zeroOrphans: true,
    });
    writePng(join(SRC_DIR, 'nb3_coast.png'), snapped);
    console.log(`  cleaned nb3_coast.png (${snapped.width}x${snapped.height}, ${auditAsset(snapped).uniqueColors} cols)`);
  }

  // 3. Layer 1B: Burning enemy heavy cruiser (192x102)
  {
    const raw = decodeImageAny(req('raw_warship_cruiser.jpg'));
    let keyed = floodKeyBackground(raw, { tol: 24, seedRgb: [0, 0, 0] });
    keyed = clearInteriorBlackVoids(keyed, { maxVal: 14, minArea: 90 });
    const cropped = cropToAlpha(keyed, { pad: 2 });
    const snapped = chromaSalientSnap(cropped, 192, 102, PAL_WARSHIP, {
      lWeight: 1.12,
      chromaWeight: 1.55,
      saliencyChroma: 52,
      saliencyLuma: 200,
      saliencyFrac: 0.20,
      alphaCoverage: 0.40,
      zeroOrphans: true,
    });
    writePng(join(SRC_DIR, 'nb3_warship_cruiser.png'), snapped);
    console.log(`  cleaned nb3_warship_cruiser.png (${snapped.width}x${snapped.height}, ${auditAsset(snapped).uniqueColors} cols)`);
  }

  // 4. Layer 1C: Burning enemy naval destroyer (160x80)
  {
    const raw = decodeImageAny(req('raw_warship_destroyer.jpg'));
    let keyed = floodKeyBackground(raw, { tol: 24, seedRgb: [0, 0, 0] });
    keyed = clearInteriorBlackVoids(keyed, { maxVal: 14, minArea: 90 });
    const cropped = cropToAlpha(keyed, { pad: 2 });
    const snapped = chromaSalientSnap(cropped, 160, 80, PAL_WARSHIP, {
      lWeight: 1.12,
      chromaWeight: 1.55,
      saliencyChroma: 52,
      saliencyLuma: 200,
      saliencyFrac: 0.20,
      alphaCoverage: 0.40,
      zeroOrphans: true,
    });
    writePng(join(SRC_DIR, 'nb3_warship_destroyer.png'), snapped);
    console.log(`  cleaned nb3_warship_destroyer.png (${snapped.width}x${snapped.height}, ${auditAsset(snapped).uniqueColors} cols)`);
  }

  // 5. Layer 2: Two chunky billowing battle smoke plumes (left 92x116, right 96x129)
  {
    const raw = decodeImageAny(req('raw_smoke_plumes.jpg'));
    const leftRaw = cropRect(raw, 0, 0, 610, raw.height);
    const rightRaw = cropRect(raw, 610, 0, raw.width - 610, raw.height);

    const leftKey = cropToAlpha(floodKeyBackground(leftRaw, { tol: 24, seedRgb: [0, 0, 0] }), { pad: 2 });
    const rightKey = cropToAlpha(floodKeyBackground(rightRaw, { tol: 24, seedRgb: [0, 0, 0] }), { pad: 2 });

    const smokeLeft = chromaSalientSnap(leftKey, 92, 116, PAL_SMOKE, {
      lWeight: 1.10,
      chromaWeight: 1.45,
      saliencyChroma: 50,
      saliencyLuma: 205,
      saliencyFrac: 0.22,
      alphaCoverage: 0.45,
      zeroOrphans: true,
    });
    const smokeRight = chromaSalientSnap(rightKey, 96, 129, PAL_SMOKE, {
      lWeight: 1.10,
      chromaWeight: 1.45,
      saliencyChroma: 50,
      saliencyLuma: 205,
      saliencyFrac: 0.22,
      alphaCoverage: 0.45,
      zeroOrphans: true,
    });
    writePng(join(SRC_DIR, 'nb3_smoke_left.png'), smokeLeft);
    writePng(join(SRC_DIR, 'nb3_smoke_right.png'), smokeRight);
    console.log(`  cleaned nb3_smoke_left.png (${smokeLeft.width}x${smokeLeft.height}) & nb3_smoke_right.png (${smokeRight.width}x${smokeRight.height})`);
  }

  // 6. Layer 3A: Hero MK-I Fire Shark (176x115) + P1 rear-right echelon wingman (78x51)
  {
    const raw = decodeImageAny(req('raw_hero_plane.jpg'));
    let keyed = floodKeyBackground(raw, { tol: 22, seedRgb: [0, 0, 0] });
    keyed = clearInteriorBlackVoids(keyed, { maxVal: 14, minArea: 140 });
    const cropped = cropToAlpha(keyed, { pad: 2 });

    const hero = chromaSalientSnap(cropped, 176, 115, PAL_PLANE_P1, {
      lWeight: 1.10,
      chromaWeight: 1.55,
      saliencyChroma: 50,
      saliencyLuma: 205,
      saliencyFrac: 0.18,
      alphaCoverage: 0.36,
      zeroOrphans: true,
    });
    const wingP1 = chromaSalientSnap(cropped, 78, 51, PAL_PLANE_P1, {
      lWeight: 1.10,
      chromaWeight: 1.55,
      saliencyChroma: 50,
      saliencyLuma: 205,
      saliencyFrac: 0.20,
      alphaCoverage: 0.40,
      zeroOrphans: true,
    });
    writePng(join(SRC_DIR, 'nb3_hero_plane.png'), hero);
    writePng(join(SRC_DIR, 'nb3_wingman_p1.png'), wingP1);
    console.log(`  cleaned nb3_hero_plane.png (${hero.width}x${hero.height}, ${auditAsset(hero).uniqueColors} cols) & nb3_wingman_p1.png (${wingP1.width}x${wingP1.height})`);
  }

  // 7. Layer 3B: P2 pale steel-white/cyan echelon wingman (92x58)
  {
    const raw = decodeImageAny(req('raw_wingman_p2.jpg'));
    let keyed = floodKeyBackground(raw, { tol: 22, seedRgb: [0, 0, 0] });
    keyed = clearInteriorBlackVoids(keyed, { maxVal: 14, minArea: 140 });
    const cropped = cropToAlpha(keyed, { pad: 2 });

    const wingP2 = chromaSalientSnap(cropped, 92, 58, PAL_PLANE_P2, {
      lWeight: 1.10,
      chromaWeight: 1.60,
      saliencyChroma: 48,
      saliencyLuma: 205,
      saliencyFrac: 0.18,
      alphaCoverage: 0.38,
      zeroOrphans: true,
    });
    writePng(join(SRC_DIR, 'nb3_wingman_p2.png'), wingP2);
    console.log(`  cleaned nb3_wingman_p2.png (${wingP2.width}x${wingP2.height}, ${auditAsset(wingP2).uniqueColors} cols)`);
  }

  // 8. Animated Weapon: 3 NB3 roaring flamethrower frames (196x99 each, identical frame crop for locked nozzle origin)
  {
    const raw = decodeImageAny(req('raw_flame_frames.jpg')); // 832x1248, 3 equal vertical bands of 416px
    for (let f = 0; f < 3; f++) {
      const band = cropRect(raw, 86, f * 416 + 58, 624, 316);
      const keyed = keyDarkLuminous(band, { maxVal: 32 });
      const snapped = chromaSalientSnap(keyed, 196, 99, PAL_FLAME, {
        lWeight: 1.05,
        chromaWeight: 1.50,
        saliencyChroma: 45,
        saliencyLuma: 215,
        saliencyFrac: 0.16,
        alphaCoverage: 0.35,
        zeroOrphans: true,
      });
      writePng(join(SRC_DIR, `nb3_flame_${f}.png`), snapped);
      console.log(`  cleaned nb3_flame_${f}.png (${snapped.width}x${snapped.height}, ${auditAsset(snapped).uniqueColors} cols)`);
    }
  }
}

// ── Layer 0: NB3 Burning Twilight Dusk Horizon + Deep Dark Cobalt Ocean (640 x 400) ────────────────────────
function buildHeroSea() {
  return readPng(join(SRC_DIR, 'nb3_sea.png'));
}

// ── Layer 1: NB3 Burning Coastal Naval Base + 2 Burning Gunmetal Warships (640 x 400, transparent) ─────────
// Gently recess any bright ochre/cream highlights strictly behind the top-left 234x66 logo safe zone
// so the gold/chrome FIRE SHARKER logotype reads with arcade-flyer contrast.
const LOGO_SAFE_DARKEN = {
  '#fffaf0': '#8a3a22',
  '#fff0a0': '#8a3a22',
  '#f2c42c': '#4f4038',
  '#f89828': '#4f4038',
  '#e0821c': '#4f4038',
  '#cc581a': '#2e2624',
  '#b84410': '#2e2624',
  '#bf7a14': '#4f4038',
  '#7a4a0c': '#2e2624',
  '#f2e8cc': '#4f4038',
  '#bfb296': '#2e2624',
  '#827660': '#2e2624',
  '#d0dce8': '#38445a',
  '#93a4b8': '#38445a',
  '#62728a': '#1a2030',
  '#52642c': '#1c2412',
  '#34421e': '#1c2412',
};

function buildHeroCoast() {
  const im = makeBuf(HERO_W, HERO_H);
  const coast = readPng(join(SRC_DIR, 'nb3_coast.png'));           // 426x271
  const cruiser = readPng(join(SRC_DIR, 'nb3_warship_cruiser.png')); // 192x102
  const destroyer = readPng(join(SRC_DIR, 'nb3_warship_destroyer.png')); // 160x80

  // 1. Place the dramatic burning coastal naval fortress peninsula flush at top-left (y=0, ZERO top seam!)
  blitOpaque(im, coast, 0, 0);

  // Tight organic logo-safe recession strictly behind the 234x66 top-left logo box (x=0..252, y=0..78)
  // so sunlit ochre cliffs below y=82 stay 100% crisp with zero dither grid artifacts.
  for (let y = 0; y < 86; y++) {
    for (let x = 0; x < 262; x++) {
      const o = (y * HERO_W + x) * 4;
      if (im.data[o + 3] < 255) continue;
      const ldx = Math.max(0, x - 242) / 18;
      const ldy = Math.max(0, y - 72) / 12;
      const fade = Math.hypot(ldx, ldy);
      if (fade < 1.0 && (fade < 0.50 || hash2(x >> 1, y >> 1, 53) > fade - 0.10)) {
        const hx = rgbToHex(im.data[o], im.data[o + 1], im.data[o + 2]);
        const mapped = LOGO_SAFE_DARKEN[hx];
        if (mapped) {
          const [mr, mg, mb] = hexToRgb(mapped);
          im.data[o] = mr; im.data[o + 1] = mg; im.data[o + 2] = mb;
        }
      }
    }
  }

  // 2. Place burning gunmetal naval destroyer cleanly in the open harbor channel just below the stone pier
  //    (x=106..266, y=250..330 — directly in the hero Fire Shark's diagonal line of fire!)
  blitOpaque(im, destroyer, 106, 250);

  // 3. Place burning gunmetal heavy cruiser cleanly in the right-mid ocean with clear water separation
  //    from the coastal headland rocks (x=396..588, y=202..304), leaving lower-center x=268..410, y=285..400
  //    calm dark navy for PRESS START legibility!
  blitOpaque(im, cruiser, 396, 202);

  return im;
}

// ── Layer 2: NB3 Chunky Billowing Dark Charcoal Battle Smoke Plumes Underlit Amber + Embers (640 x 400) ────
// Slightly subdue brightest daytime-grey highlights on smoke tops so plumes read as moody dark charcoal
// battle smoke underlit glowing amber-orange without competing with the white/cyan P2 wingman or logo.
const SMOKE_DUSK_REMAP = {
  '#d0dce8': '#93a4b8',
  '#93a4b8': '#62728a',
  '#f2e8cc': '#bfb296',
};

function blitSmokePlume(dst, src, ox, oy, { scale = 1.0, flipX = false } = {}) {
  const tw = Math.round(src.width * scale);
  const th = Math.round(src.height * scale);
  for (let y = 0; y < th; y++) {
    const sy = Math.min(src.height - 1, Math.floor((y * src.height) / th));
    for (let x = 0; x < tw; x++) {
      const sxRaw = Math.min(src.width - 1, Math.floor((x * src.width) / tw));
      const sx = flipX ? src.width - 1 - sxRaw : sxRaw;
      const si = (sy * src.width + sx) * 4;
      if (src.data[si + 3] < 128) continue;
      const dx = ox + x;
      const dy = oy + y;
      let r = src.data[si], g = src.data[si + 1], b = src.data[si + 2];
      const hx = rgbToHex(r, g, b);
      const mapped = SMOKE_DUSK_REMAP[hx];
      if (mapped) {
        const [mr, mg, mb] = hexToRgb(mapped);
        r = mr; g = mg; b = mb;
      }
      setPx(dst, dx, dy, r, g, b, 255);
    }
  }
}

function buildHeroSmoke() {
  const im = makeBuf(HERO_W, HERO_H);
  const smokeLeft = readPng(join(SRC_DIR, 'nb3_smoke_left.png'));   // 92x116 (drifts up-left, base ~(66,106))
  const smokeRight = readPng(join(SRC_DIR, 'nb3_smoke_right.png')); // 96x129 (drifts up-right, base ~(28,119))

  // 1. Tall chunky billowing smoke anchored cleanly on the upper coastal fuel tank fire (291, 112),
  //    curling up-right at x=267..349 (100% clear of the top-left logo with ZERO rectangular clipping!)
  blitSmokePlume(im, smokeRight, 267, 11, { scale: 0.85 });

  // 2. Chunky billowing smoke anchored cleanly on the burning heavy cruiser's midship blaze (492, 234)
  blitSmokePlume(im, smokeRight, 467, 127, { scale: 0.90 });

  // 3. Secondary billowing smoke anchored cleanly on the burning harbor destroyer's mid-deck blaze (179, 284)
  blitSmokePlume(im, smokeLeft, 129, 203, { scale: 0.76 });
  return im;
}

// ── Layer 3 & 4: NB3 35-deg Banking Hero MK-I Fire Shark + P2/P1 Wingmen + 3-Frame D10 Flamethrower ────────
// Hero Fire Shark placement inside 640x220 — lifted high enough so the full aircraft, starboard wing,
// and roaring flamethrower stay cleanly framed inside BOTH Solo and Co-op Flight Deck banners at 720p/1080p!
const HERO_PLANE_OX = 376;
const HERO_PLANE_OY = 12;
const WING_P2_OX = 286;
const WING_P2_OY = 4;
const WING_P1_OX = 542;
const WING_P1_OY = 18;

/** Paint a crisp pixel-art wing-cannon muzzle flare at `(mx, my)` shooting diagonally down-left. */
function paintWingMuzzleFlash(im, mx, my, frameIdx) {
  const len = 11 + frameIdx * 3;
  const ux = -0.87;
  const uy = 0.49;
  for (let s = 0; s < len; s++) {
    const t = s / len;
    const cx = mx + ux * s;
    const cy = my + uy * s;
    const rad = Math.max(0.8, (1 - t * 0.65) * (2.6 + (frameIdx === 1 ? 0.5 : 0)));
    for (let dy = -3; dy <= 3; dy++) {
      for (let dx = -3; dx <= 3; dx++) {
        const d = Math.hypot(dx, dy) / rad;
        if (d > 1.0) continue;
        const heat = (1 - d) * (1.0 - t * 0.48);
        const col =
          heat > 0.68 ? FLAME_RAMP[7]
            : heat > 0.45 ? FLAME_RAMP[5]
              : heat > 0.25 ? FLAME_RAMP[3]
                : RED_RAMP[3];
        setPx(im, Math.round(cx + dx), Math.round(cy + dy), col[0], col[1], col[2], 255);
      }
    }
  }
}

function buildHeroPlanesAndFlames() {
  const planes = makeBuf(HERO_W, FORE_H);
  const hero = readPng(join(SRC_DIR, 'nb3_hero_plane.png'));    // 176x115
  const wingP2 = readPng(join(SRC_DIR, 'nb3_wingman_p2.png'));  // 92x58
  const wingP1 = readPng(join(SRC_DIR, 'nb3_wingman_p1.png'));  // 78x51

  // Draw rear/flanking echelon wingmen first, then heroic lead MK-I Fire Shark on top!
  blitOpaque(planes, wingP2, WING_P2_OX, WING_P2_OY);
  blitOpaque(planes, wingP1, WING_P1_OX, WING_P1_OY);
  blitOpaque(planes, hero, HERO_PLANE_OX, HERO_PLANE_OY);

  // Align the 3-frame NB3 roaring flamethrower stream pixel-accurately to the hero Fire Shark's
  // lower cowling / shark-jaw chin nozzle (verified via 4x pixel grid at local (48, 82) inside
  // nb3_hero_plane.png -> (424, 120), tucked cleanly behind the silver nose spinner & prop blades!).
  // Inside nb3_flame_{0,1,2}.png (196x99), the concentrated white-hot nozzle tip is at local (194, 3).
  const flameOx = HERO_PLANE_OX + 48 - 194; // 230 -> flame spans x=230..426
  const flameOy = HERO_PLANE_OY + 82 - 3;   // 117 -> flame spans y=117..216 (100% inside 640x220!)

  // Exact twin wing-root cannon muzzle tips inside nb3_hero_plane.png (176x115), measured on 4x pixel grid:
  // Starboard upper-wing gun barrel tip: local (25, 53) -> (401, 91)
  // Port lower-wing gun barrel tip:      local (91, 96) -> (467, 134)
  const wingGuns = [
    [HERO_PLANE_OX + 25, HERO_PLANE_OY + 53],
    [HERO_PLANE_OX + 91, HERO_PLANE_OY + 96],
  ];

  const flames = [0, 1, 2].map((f) => {
    const buf = makeBuf(HERO_W, FORE_H);
    const fl = readPng(join(SRC_DIR, `nb3_flame_${f}.png`));
    blitOpaque(buf, fl, flameOx, flameOy);
    for (const [gx, gy] of wingGuns) {
      paintWingMuzzleFlash(buf, gx, gy, f);
    }
    return buf;
  });

  return { planes, flames };
}

// ── Deliverable (4): Extract Real v0.8 Plane Sprites (P1 & P2) for Flight Deck Cards ──────────────────────
const PLANE_CARDS = [
  {
    weaponId: 'wpn_seeker',
    pack: 'v7-planes-jets',
    p1: 'v8s_jet_wasp_p1_b0',
    p2: 'v8s_jet_wasp_p2_b0',
    fx: 'v8s_jet_wasp_exhaust_0',
    fxOffsets: [[0, 17]],
  },
  {
    weaponId: 'wpn_beam',
    pack: 'v7-planes-jets',
    p1: 'v8s_jet_lancer_p1_b0',
    p2: 'v8s_jet_lancer_p2_b0',
    fx: 'v8s_jet_lancer_exhaust_0',
    fxOffsets: [[-2, 21], [2, 21]],
  },
  {
    weaponId: 'wpn_spread',
    pack: 'v7-planes-jets',
    p1: 'v8s_jet_shrike_p1_b0',
    p2: 'v8s_jet_shrike_p2_b0',
    fx: 'v8s_jet_shrike_exhaust_0',
    fxOffsets: [[-5, 14], [5, 14]],
  },
  {
    weaponId: 'wpn_flamer',
    pack: 'v7-planes-props',
    p1: 'v8s_plane_flamer_p1_b0',
    p2: 'v8s_plane_flamer_p2_b0',
    fx: 'v8s_plane_flamer_prop_0',
    fxOffsets: [[0, -15]],
  },
  {
    weaponId: 'wpn_flame',
    pack: 'v7-planes-props',
    p1: 'v8s_plane_flame_p1_b0',
    p2: 'v8s_plane_flame_p2_b0',
    fx: 'v8s_plane_flame_prop_0',
    fxOffsets: [[-13, -14], [13, -14]],
  },
  {
    weaponId: 'wpn_chakram',
    pack: 'v7-planes-jets',
    p1: 'v8s_jet_chakram_p1_b0',
    p2: 'v8s_jet_chakram_p2_b0',
    fx: 'v8s_jet_chakram_exhaust_0',
    fxOffsets: [[-8, 10], [8, 10]],
  },
];

function extractPlaneCardSprite(packName, hullId, fxId, fxOffsets) {
  const packDir = join(ROOT, 'assets/sprites', packName);
  const manifest = JSON.parse(readFileSync(join(packDir, 'manifest.json'), 'utf8'));
  const sheet = readPng(join(packDir, manifest.image));
  const hull = manifest.sprites.find((s) => s.id === hullId);
  const fx = manifest.sprites.find((s) => s.id === fxId);
  if (!hull) throw new Error(`Missing sprite ${hullId} in ${packName}`);

  const W = 46, H = 48;
  const opaqueBounds = (entry) => {
    let x0 = entry.w, y0 = entry.h, x1 = -1, y1 = -1;
    for (let y = 0; y < entry.h; y++) {
      for (let x = 0; x < entry.w; x++) {
        const si = ((entry.y + y) * sheet.width + (entry.x + x)) * 4;
        if (sheet.data[si + 3] === 0) continue;
        if (x < x0) x0 = x;
        if (y < y0) y0 = y;
        if (x > x1) x1 = x;
        if (y > y1) y1 = y;
      }
    }
    return { x0: x0 - entry.anchorX, y0: y0 - entry.anchorY, x1: x1 - entry.anchorX, y1: y1 - entry.anchorY };
  };
  const hb = opaqueBounds(hull);
  let minX = Math.min(hb.x0, hb.x0 + 3);
  let minY = Math.min(hb.y0, hb.y0 + 4);
  let maxX = Math.max(hb.x1, hb.x1 + 3);
  let maxY = Math.max(hb.y1, hb.y1 + 4);
  if (fx) {
    const fb = opaqueBounds(fx);
    for (const [fxDx, fxDy] of fxOffsets) {
      minX = Math.min(minX, fb.x0 + fxDx);
      minY = Math.min(minY, fb.y0 + fxDy);
      maxX = Math.max(maxX, fb.x1 + fxDx);
      maxY = Math.max(maxY, fb.y1 + fxDy);
    }
  }
  const cx = Math.floor((W - (maxX - minX + 1)) / 2) - minX;
  const cy = Math.floor((H - (maxY - minY + 1)) / 2) - minY;
  const out = makeBuf(W, H);

  const blitEntry = (entry, ox, oy, shadowOnly = false) => {
    for (let y = 0; y < entry.h; y++) {
      for (let x = 0; x < entry.w; x++) {
        const si = ((entry.y + y) * sheet.width + (entry.x + x)) * 4;
        const a = sheet.data[si + 3];
        if (a === 0) continue;
        const dx = ox + x;
        const dy = oy + y;
        if (dx < 0 || dy < 0 || dx >= W || dy >= H) continue;
        if (shadowOnly) {
          setPx(out, dx, dy, 11, 13, 26, 170);
        } else {
          setPx(out, dx, dy, sheet.data[si], sheet.data[si + 1], sheet.data[si + 2], a);
        }
      }
    }
  };

  blitEntry(hull, cx - hull.anchorX + 3, cy - hull.anchorY + 4, true);

  const isProp = packName.includes('props');
  if (fx && !isProp) {
    for (const [fxDx, fxDy] of fxOffsets) {
      blitEntry(fx, cx + fxDx - fx.anchorX, cy + fxDy - fx.anchorY);
    }
  }
  blitEntry(hull, cx - hull.anchorX, cy - hull.anchorY);
  if (fx && isProp) {
    for (const [fxDx, fxDy] of fxOffsets) {
      blitEntry(fx, cx + fxDx - fx.anchorX, cy + fxDy - fx.anchorY);
    }
  }
  return out;
}

function analyzeImage(im) {
  const colors = new Set();
  let forbiddenMagenta = 0;
  let semiAlpha = 0;
  for (let i = 0; i < im.width * im.height; i++) {
    const a = im.data[i * 4 + 3];
    if (a === 0) continue;
    if (a < 255) { semiAlpha++; continue; }
    const r = im.data[i * 4], g = im.data[i * 4 + 1], b = im.data[i * 4 + 2];
    colors.add(rgbToHex(r, g, b));
    if (isForbiddenMagenta(r, g, b)) forbiddenMagenta++;
  }
  return { uniqueColors: colors.size, forbiddenMagenta, semiAlpha, colorSet: colors };
}

function writeCompositePreview(built) {
  mkdirSync(RAW_NB3_DIR, { recursive: true });
  const comp = (h) => {
    const out = makeBuf(HERO_W, h);
    blitOpaque(out, built['hero-sea.png'], 0, 0);
    blitOpaque(out, built['hero-coast.png'], 0, 0);
    blitOpaque(out, built['hero-smoke.png'], 0, 0);
    blitOpaque(out, built['hero-flame-0.png'], 0, 0);
    blitOpaque(out, built['hero-planes.png'], 0, 0);
    blitOpaque(out, built['logo.png'], 18, 12);
    return out;
  };
  writePng(join(RAW_NB3_DIR, 'preview_1x.png'), comp(360));
  writePng(join(RAW_NB3_DIR, 'preview_1x_400.png'), comp(400));
  console.log(`  wrote previews to ${RAW_NB3_DIR}/preview_1x.png (640x360) & preview_1x_400.png (640x400)`);
}

// ── Main ──────────────────────────────────────────────────────────────────────────────────────────────────
if (isMain(import.meta.url, { flags: ['--from-raw', '--check', '--preview'] })) {
  const args = new Set(process.argv.slice(2));
  const fromRaw = args.has('--from-raw');
  const checkMode = args.has('--check');
  const previewMode = args.has('--preview');
  if (checkMode && (fromRaw || previewMode)) throw new Error('--check writes nothing, so it cannot be combined with --from-raw or --preview');

  if (fromRaw) {
    console.log('Re-cleaning raw Nano Banana 3 sources into assets/ui/title/sources/nb3_*.png...');
    cleanRawSources();
  }

  const built = {};
  const logo = buildTitleLogo();
  built['logo.png'] = logo;
  built['hero-sea.png'] = buildHeroSea();
  built['hero-coast.png'] = buildHeroCoast();
  built['hero-smoke.png'] = buildHeroSmoke();
  const { planes, flames } = buildHeroPlanesAndFlames();
  built['hero-planes.png'] = planes;
  built['hero-flame-0.png'] = flames[0];
  built['hero-flame-1.png'] = flames[1];
  built['hero-flame-2.png'] = flames[2];

  for (const card of PLANE_CARDS) {
    built[`planes/${card.weaponId}_p1.png`] = extractPlaneCardSprite(card.pack, card.p1, card.fx, card.fxOffsets);
    built[`planes/${card.weaponId}_p2.png`] = extractPlaneCardSprite(card.pack, card.p2, card.fx, card.fxOffsets);
  }

  const allowedSet = new Set(ALL_HEX.map((h) => h.toLowerCase()));
  const heroColors = new Set();
  let heroMagenta = 0;
  let heroOffPalette = 0;
  let heroSemiAlpha = 0;
  for (const key of ['hero-sea.png', 'hero-coast.png', 'hero-smoke.png', 'hero-planes.png', 'hero-flame-0.png', 'hero-flame-1.png', 'hero-flame-2.png', 'logo.png']) {
    const st = analyzeImage(built[key]);
    for (const c of st.colorSet) {
      heroColors.add(c);
      if (!allowedSet.has(c)) heroOffPalette++;
    }
    heroMagenta += st.forbiddenMagenta;
    heroSemiAlpha += st.semiAlpha;
  }
  if (heroOffPalette > 0 || heroMagenta > 0 || heroSemiAlpha > 0 || heroColors.size > 48) {
    throw new Error(
      `Palette law violation: colors=${heroColors.size}/48 offPalette=${heroOffPalette} magenta=${heroMagenta} semiAlpha=${heroSemiAlpha}`,
    );
  }

  if (previewMode) {
    writeCompositePreview(built);
  }

  if (checkMode) {
    const manifestPath = join(OUT_DIR, 'manifest.json');
    const existing = JSON.parse(readFileSync(manifestPath, 'utf8'));
    let mismatches = 0;
    for (const [rel, im] of Object.entries(built)) {
      const fullPath = join(OUT_DIR, rel);
      if (!existsSync(fullPath)) {
        console.error(`MISSING ${rel}`);
        mismatches++;
        continue;
      }
      const diskBuf = readFileSync(fullPath);
      const eq = pngPixelsEqual(diskBuf, encodePng(im));
      if (!eq.equal) {
        console.error(`PIXEL MISMATCH ${rel}: ${eq.reason}`);
        mismatches++;
        continue;
      }
      const got = createHash('sha256').update(diskBuf).digest('hex');
      const expected = existing.assets[rel]?.sha256;
      if (got !== expected) {
        console.error(`MISMATCH ${rel}: got ${got}, expected ${expected}`);
        mismatches++;
      }
    }
    if (mismatches > 0) process.exit(1);
    console.log(`Title art --check passed (${Object.keys(built).length} assets, ${heroColors.size} hero+logo colours <= 48, 0 magenta).`);
    process.exit(0);
  }

  mkdirSync(PLANES_DIR, { recursive: true });
  const manifestAssets = {};
  for (const [rel, im] of Object.entries(built)) {
    const fullPath = join(OUT_DIR, rel);
    const nextBuf = encodePng(im);
    if (!(existsSync(fullPath) && pngPixelsEqual(readFileSync(fullPath), nextBuf).equal)) {
      writeFileSync(fullPath, nextBuf);
    }
    const st = analyzeImage(im);
    manifestAssets[rel] = {
      width: im.width,
      height: im.height,
      uniqueColors: st.uniqueColors,
      forbiddenMagenta: st.forbiddenMagenta,
      sha256: sha256File(fullPath),
    };
    console.log(`  assets/ui/title/${rel} ${im.width}x${im.height} (${st.uniqueColors} cols, ${st.forbiddenMagenta} magenta)`);
  }

  const manifest = {
    version: 2,
    task: 'wA-title-hero',
    generator: 'tools/uiart/build_title_art.mjs',
    paletteFile: 'assets/ui/title/palette.json',
    paletteLimit: 48,
    heroAndLogoUniqueColors: heroColors.size,
    heroAndLogoForbiddenMagenta: heroMagenta,
    heroLogicalSize: { width: HERO_W, height: HERO_H },
    logoLogicalSize: { width: logo.width, height: logo.height },
    planeCardLogicalSize: { width: 46, height: 48 },
    assets: manifestAssets,
  };
  writeFileSync(join(OUT_DIR, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
  console.log(`\nManifest written: ${heroColors.size} unique hero+logo colours (limit 48), ${heroMagenta} forbidden magenta.`);
}
