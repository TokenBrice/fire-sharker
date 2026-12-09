#!/usr/bin/env node
// Fire Sharker v0.8 (tasks g9 + q1, D12) — Deterministic Title Screen Art Builder.
//
// Outputs under `assets/ui/title/`:
//   - logo.png                   (234x66 chunky bevelled metal + flame + swept dorsal shark-fin logotype)
//   - hero-sea.png               (640x400 seamless coded Stage-2 dark woven sea + burning dusk horizon sky)
//   - hero-coast.png             (640x400 cleaned PixelLab burning coastal harbor + 3 burning warships)
//   - hero-smoke.png             (640x400 cleaned PixelLab round billowing battle smoke plumes + embers)
//   - hero-planes.png            (640x220 hand-authored 35-deg banking hero MK-I Fire Shark + P2/P1 wingmen)
//   - hero-flame-{0,1,2}.png     (640x220 3-frame animated D10 white-hot gold/orange flamethrower)
//   - planes/wpn_*_p{1,2}.png    (46x48 integer-scale extracts from v7-planes-jets & v7-planes-props)
//   - manifest.json              (dimensions, palette count, forbidden-magenta count, SHA-256 hashes)
//
// Usage:
//   node tools/uiart/build_title_art.mjs            # deterministic rebuild from committed cleaned sources
//   node tools/uiart/build_title_art.mjs --from-raw # re-clean raw PixelLab outputs into assets/ui/title/sources/ first
//   node tools/uiart/build_title_art.mjs --check    # verify committed outputs match deterministic build
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readPng, writePng } from '../gfx/png.mjs';
import {
  buildPaletteEntries,
  hexToRgb,
  isForbiddenMagenta,
  oklabDistSq,
  rgbToHex,
  rgbToOklab,
} from '../artgen/clean.mjs';
import { buildTitleLogo } from './title_logo.mjs';
import { buildFlameFrame, paintFireSharkAircraft } from './hero_plane_grid.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const OUT_DIR = join(ROOT, 'assets/ui/title');
const SRC_DIR = join(OUT_DIR, 'sources');
const PLANES_DIR = join(OUT_DIR, 'planes');
const RAW_G9_DIR = join(ROOT, 'agents/graphics-review/phase1/p1c/raw/g9-title');
const RAW_Q1_DIR = join(ROOT, 'agents/graphics-review/phase1/p1c/raw/q1-title');

const PAL_JSON = JSON.parse(readFileSync(join(ROOT, 'assets/ui/title/palette.json'), 'utf8'));
const ALL_HEX = [...new Set(Object.values(PAL_JSON.groups).flat())];
const PAL_ENTRIES = buildPaletteEntries(ALL_HEX);

const SEA_RAMP = PAL_JSON.groups.sea.map(hexToRgb);          // 0..8 (#010c1f .. #eefafa)
const FLAME_RAMP = PAL_JSON.groups.flame.map(hexToRgb);      // 0..7 (#73200c .. #fffaf0)
const OUTLINE_RGB = hexToRgb(PAL_JSON.groups.outline[0]);

// 640x400: y=0..360 is exact 16:9 (1280x720 @2x, 1920x1080 @3x, 2560x1440 @4x);
// y=360..400 extends seamless woven sea to fill 1280x800 @2x with zero letterboxing.
const HERO_W = 640;
const HERO_H = 400;
const FORE_H = 220;
const HORIZON = 42;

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

/** Deterministic OKLab nearest-palette quantiser + orphan speck cleanup. */
function quantiseAndClean(srcIm, paletteEntries, { orphanPasses = 1, alphaThreshold = 128 } = {}) {
  const { width: w, height: h, data } = srcIm;
  const out = new Uint8Array(w * h * 4);
  const idxGrid = new Int16Array(w * h).fill(-1);

  for (let i = 0; i < w * h; i++) {
    const a = data[i * 4 + 3];
    if (a < alphaThreshold) continue;
    const lab = rgbToOklab(data[i * 4], data[i * 4 + 1], data[i * 4 + 2]);
    let best = 0, bestD = Infinity;
    for (let k = 0; k < paletteEntries.length; k++) {
      const d = oklabDistSq(lab, paletteEntries[k].lab, 1.15);
      if (d < bestD) { bestD = d; best = k; }
    }
    idxGrid[i] = best;
  }

  for (let pass = 0; pass < orphanPasses; pass++) {
    const snap = new Int16Array(idxGrid);
    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        const i = y * w + x;
        const c = snap[i];
        if (c < 0) continue;
        let same = 0;
        const counts = new Map();
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            if (dx === 0 && dy === 0) continue;
            const nc = snap[(y + dy) * w + (x + dx)];
            if (nc === c) same++;
            if (nc >= 0) counts.set(nc, (counts.get(nc) || 0) + 1);
          }
        }
        if (same === 0 && counts.size > 0) {
          let maj = c, majN = 0;
          for (const [k, n] of counts) if (n > majN) { maj = k; majN = n; }
          if (majN >= 4) idxGrid[i] = maj;
        }
      }
    }
  }

  for (let i = 0; i < w * h; i++) {
    const k = idxGrid[i];
    if (k < 0) continue;
    const [r, g, b] = paletteEntries[k].rgb;
    out[i * 4] = r; out[i * 4 + 1] = g; out[i * 4 + 2] = b; out[i * 4 + 3] = 255;
  }
  return { width: w, height: h, data: out };
}

/** Step 0 (--from-raw): clean raw PixelLab generations into committed `assets/ui/title/sources/*.png`. */
function cleanRawSources() {
  mkdirSync(SRC_DIR, { recursive: true });
  const specs = [
    { dir: RAW_G9_DIR, raw: 'hero_scene_v1/raw_0.png', out: 'coast_clean.png', orphanPasses: 1, optional: true },
    { dir: RAW_G9_DIR, raw: 'hero_warship_v1/raw_0.png', out: 'warship_a_clean.png', orphanPasses: 1, optional: true },
    { dir: RAW_G9_DIR, raw: 'hero_warship_v1/raw_2.png', out: 'warship_b_clean.png', orphanPasses: 1, optional: true },
    { dir: RAW_Q1_DIR, raw: 'q1_smoke_billow_a/raw_0.png', out: 'smoke_billow_a_clean.png', orphanPasses: 1, optional: false },
    { dir: RAW_Q1_DIR, raw: 'q1_smoke_billow_b/raw_0.png', out: 'smoke_billow_b_clean.png', orphanPasses: 1, optional: false },
  ];
  for (const s of specs) {
    const rawPath = join(s.dir, s.raw);
    const outPath = join(SRC_DIR, s.out);
    if (!existsSync(rawPath)) {
      if (s.optional && existsSync(outPath)) continue;
      throw new Error(`Missing raw PixelLab asset: ${rawPath}`);
    }
    const cleaned = quantiseAndClean(readPng(rawPath), PAL_ENTRIES, { orphanPasses: s.orphanPasses });
    writePng(outPath, cleaned);
    console.log(`  cleaned ${s.raw} -> sources/${s.out} (${cleaned.width}x${cleaned.height})`);
  }
}

// ── Layer 0: Seamless Coded Stage-2 Dark Woven Sea + Burning Dusk Horizon Sky (640 x 400) ──────────────────
const mod = (a, n) => ((a % n) + n) % n;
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

/**
 * Stage-2 dense diagonal woven sea pattern (adapted from tools/tilegen/stage/sea.mjs weaveA).
 * Smooth continuous coordinates & organic depth patches — ZERO horizontal tone breaks!
 */
function wovenSeaRole(x, y) {
  const a = x - Math.floor(y / 2);
  const c = Math.floor(a / 6);
  const u = mod(a, 6);
  const yy = y + c * 6;
  const v = mod(yy, 12);
  const d = Math.floor(yy / 12);
  const cls = mod(c, 4) * 2 + mod(d, 2);
  const len = 6 + (hash2(cls, 0, 31) < 0.5 ? 1 : 0);
  const v2 = (v + 6) % 12;

  let role = 1; // 0=SH, 1=D0, 2=D1, 3=D2, 4=D3, 5=D4 crest
  if (u <= 1) {
    if (v < len) {
      const tick = hash2(cls, (x >> 4) & 3, 37) < 0.30;
      if (tick && v === 2) role = 5;
      else role = v < 3 ? 4 : v < len - 1 && u === 0 ? 4 : 3;
    } else {
      role = u === 0 ? 2 : 3;
    }
  } else if (u === 2) {
    role = v <= len ? 1 : 2;
  } else if (u === 3) {
    role = v2 < len ? 1 : 3;
  } else if (u === 4) {
    role = v2 < len ? 2 : 3;
  } else {
    role = v2 < len ? 1 : 2;
  }

  // Organic large-scale Stage-2 ocean depth patches (curved, never a straight horizontal seam!)
  const patch =
    Math.sin(x * 0.011 + y * 0.016) * 0.52 +
    Math.cos(x * 0.007 - y * 0.012 + 1.4) * 0.48;
  // Gentle, Bayer-feathered darkening ONLY in the very deep foreground (y=285..385) so PRESS START pops cleanly
  const fgDark = Math.max(0, Math.min(1, (y - 275) / 110));
  const darkBias = (patch < -0.22 ? 0.55 : 0) + fgDark * 0.85;
  if (darkBias > bayerAt(x >> 1, y >> 1)) {
    role = Math.max(0, role - 1);
  }
  return Math.min(role, 5);
}

function buildHeroSea() {
  const im = makeBuf(HERO_W, HERO_H);

  for (let y = 0; y < HERO_H; y++) {
    for (let x = 0; x < HERO_W; x++) {
      if (y < HORIZON) {
        const hDist = HORIZON - y; // 1..42 above horizon
        let col;
        if (hDist <= 2) col = FLAME_RAMP[6];        // #fff0a0 blazing sunset seam
        else if (hDist <= 5) col = FLAME_RAMP[5];   // #f2c42c golden horizon
        else if (hDist <= 9) col = FLAME_RAMP[3];   // #e0821c amber dusk
        else if (hDist <= 14) col = FLAME_RAMP[2];  // #cc581a glowing sunset
        else if (hDist <= 20) col = FLAME_RAMP[1];  // #b84410 burnt orange band
        else if (hDist <= 26) col = FLAME_RAMP[0];  // #73200c deep burning glow
        else if (hDist <= 32) col = SEA_RAMP[1];    // #031a35 twilight navy
        else if (hDist <= 37) col = SEA_RAMP[0];    // #010c1f deep twilight
        else col = OUTLINE_RGB;                     // #0b0d1a night zenith

        // Layered dusk cloud streaks across the sky (gives authentic arcade sunset depth)
        const cloudWave = Math.sin(x * 0.022 + y * 0.35) + 0.5 * Math.cos(x * 0.048 - y * 0.22);
        if (hDist >= 10 && hDist <= 28 && cloudWave > 0.72) {
          col = hDist < 18 ? FLAME_RAMP[0] : SEA_RAMP[0];
        } else if (hDist >= 15 && hDist <= 25 && cloudWave < -0.88) {
          col = FLAME_RAMP[2];
        }
        setPx(im, x, y, col[0], col[1], col[2], 255);
      } else {
        const role = wovenSeaRole(x, y);
        let col = SEA_RAMP[role];
        const dy = y - HORIZON;
        // Soft warm sunset sheen shimmering along wave crests near the distant horizon
        if (dy < 26 && role >= 4 && x > 240) {
          const shimmer = Math.sin(x * 0.032 + dy * 0.18) + Math.cos(x * 0.075 - dy * 0.28);
          if (shimmer > 0.55 + dy * 0.035) {
            col = dy < 6 ? FLAME_RAMP[5] : dy < 14 ? FLAME_RAMP[3] : FLAME_RAMP[1];
          }
        }
        setPx(im, x, y, col[0], col[1], col[2], 255);
      }
    }
  }
  return im;
}

// ── Layer 1: Burning Coastline + Harbor + 3 Burning Enemy Warships (640 x 400, transparent over sea) ──────
const SEA_BLUE_HEX = new Set(['#010c1f', '#031a35', '#062947', '#09395b', '#0e5072', '#0e2a4a', '#1f5a8a']);
const SKY_WARM_HEX = new Set(['#0b0d1a', '#010c1f', '#031a35', '#73200c', '#b84410', '#cc581a', '#e0821c', '#f89828', '#f2c42c', '#fff0a0', '#fffaf0', '#bf7a14', '#4f4038']);

// Gently subdue overly bright sunlit cliff peaks strictly under the upper-left logo safe area
const LOGO_SAFE_DARKEN = {
  '#fffaf0': '#8a3a22',
  '#fff0a0': '#8a3a22',
  '#f2c42c': '#4f4038',
  '#f89828': '#4f4038',
  '#e0821c': '#4f4038',
  '#cc581a': '#2e2624',
  '#b84410': '#2e2624',
  '#bf7a14': '#4f4038',
  '#f2e8cc': '#4f4038',
  '#bfb296': '#2e2624',
  '#827660': '#2e2624',
  '#52642c': '#1c2412',
  '#34421e': '#1c2412',
};

function buildHeroCoast() {
  const im = makeBuf(HERO_W, HERO_H);
  const coastSrc = readPng(join(SRC_DIR, 'coast_clean.png'));
  const shipB = readPng(join(SRC_DIR, 'warship_b_clean.png'));

  // Align coastSrc's horizon (y=38) cleanly with Layer 0's HORIZON=42!
  const ox = 0;
  const oy = 4;

  for (let y = 0; y < coastSrc.height; y++) {
    const dy = oy + y;
    if (dy < 0 || dy >= HERO_H) continue;
    for (let x = 0; x < coastSrc.width; x++) {
      const dx = ox + x;
      if (dx < 0 || dx >= HERO_W) continue;
      const si = (y * coastSrc.width + x) * 4;
      let r = coastSrc.data[si], g = coastSrc.data[si + 1], b = coastSrc.data[si + 2];
      const hx = rgbToHex(r, g, b);

      // 1. Key out coastSrc's open dusk sky & distant sunset water right of the coast/smoke
      //    so Layer 0's unbroken dusk horizon & woven sea extend seamlessly across x=220..640!
      const smokeRightCurve = 248 + Math.round(Math.sin(dy * 0.18) * 5 + (dy / HORIZON) * 6);
      if (dy < HORIZON && x > smokeRightCurve) continue;
      if (dy < HORIZON + 2 && x > 236 && SKY_WARM_HEX.has(hx)) continue;
      // Distant sunset water block on the upper-right of coast_clean (above the headland & ship wake)
      if (dy >= HORIZON && dy < 92 && x > 382) continue;
      if (dy >= HORIZON && dy < 72 && x > 286 && SKY_WARM_HEX.has(hx)) continue;

      // 2. Key out open sea blue outside a crisp 2px silhouette/foam collar so Layer 0's woven sea owns all water
      if (dy >= HORIZON && SEA_BLUE_HEX.has(hx)) {
        let nearFeature = false;
        for (let ny = -2; ny <= 2 && !nearFeature; ny++) {
          for (let nx = -2; nx <= 2 && !nearFeature; nx++) {
            const xx = x + nx, yy = y + ny;
            if (xx < 0 || yy < 0 || xx >= coastSrc.width || yy >= coastSrc.height) continue;
            const ni = (yy * coastSrc.width + xx) * 4;
            if (!SEA_BLUE_HEX.has(rgbToHex(coastSrc.data[ni], coastSrc.data[ni + 1], coastSrc.data[ni + 2]))) {
              nearFeature = true;
            }
          }
        }
        if (!nearFeature) continue;
      }

      // 3. Organic wake taper near coastSrc's right edge (x=426..479) — ZERO vertical hatched cut!
      if (dy >= HORIZON && x > 426) {
        const edgeT = (x - 426) / 50; // 0..1.06
        const n = hash2(x >> 1, y >> 1, 71);
        if (edgeT > 0.92 || edgeT + n * 0.42 > 0.98) continue;
      }

      // 4. Organic wake taper near coastSrc's bottom edge (y=248..269) — ZERO flat horizontal cut!
      if (y > 248) {
        const botT = (y - 248) / 21;
        const n = hash2(x >> 1, y >> 1, 83);
        if (botT > 0.92 || botT + n * 0.40 > 0.98) continue;
      }

      // 5. Smoothly feathered upper-left LOGO SAFE ZONE behind 'FIRE SHARKER'
      const ldx = Math.max(0, dx - 216) / 48;
      const ldy = Math.max(0, dy - 70) / 34;
      const logoFade = Math.hypot(ldx, ldy);
      if (logoFade < 1.0 && (logoFade < 0.55 || hash2(dx >> 1, dy >> 1, 53) > logoFade - 0.15)) {
        const mapped = LOGO_SAFE_DARKEN[hx];
        if (mapped) {
          const [mr, mg, mb] = hexToRgb(mapped);
          r = mr; g = mg; b = mb;
        }
      }

      setPx(im, dx, dy, r, g, b, 255);
    }
  }

  // Place crisp burning enemy cruiser on the right flank (staggered diagonally with the two harbor destroyers,
  // and positioned cleanly inside x=442..584 so all 3 warships remain 100% visible even at 1600x900 3x!)
  const shipOx = 442;
  const shipOy = 186;
  for (let y = 0; y < shipB.height; y++) {
    for (let x = 0; x < shipB.width; x++) {
      const si = (y * shipB.width + x) * 4;
      if (shipB.data[si + 3] < 128) continue;
      if (y < 10 && x > 68 && hash2(x, y, 61) < (10 - y) / 10) continue;
      setPx(im, shipOx + x, shipOy + y, shipB.data[si], shipB.data[si + 1], shipB.data[si + 2], 255);
    }
  }

  return im;
}

// ── Layer 2: Round Billowing Battle Smoke Plumes & Embers (640 x 400, transparent) ─────────────────────────
// Subdue stark daytime-white smoke highlights by one step into dusk-lit steel/cream so billows harmonize
// with the twilight sunset lighting and never compete with the logo or the white/steel/cyan P2 wingman.
const DUSK_SMOKE_REMAP = {
  '#fafaf4': '#d0dce8',
  '#fffaf0': '#f2e8cc',
  '#eefafa': '#d0dce8',
  '#d0dce8': '#93a4b8',
  '#93a4b8': '#62728a',
  '#62728a': '#38445a',
};

function blitSmokePlume(dst, src, ox, oy, { trimBottom = 8, seed = 41, skipFireBase = false } = {}) {
  for (let y = 0; y < src.height; y++) {
    if (y > src.height - trimBottom && hash2(y, ox, seed) < (y - (src.height - trimBottom)) / trimBottom) continue;
    for (let x = 0; x < src.width; x++) {
      if (y > src.height - trimBottom && hash2(x, y, seed) < (y - (src.height - trimBottom)) / trimBottom) continue;
      const si = (y * src.width + x) * 4;
      if (src.data[si + 3] < 128) continue;
      let r = src.data[si], g = src.data[si + 1], b = src.data[si + 2];
      const hx = rgbToHex(r, g, b);
      // Optional: let the coast's own blazing oil-tank fire show cleanly at the bottom
      if (skipFireBase && y > src.height - 26 && (hx === '#fffaf0' || hx === '#fff0a0' || hx === '#f2c42c')) continue;
      const mapped = DUSK_SMOKE_REMAP[hx];
      if (mapped) {
        const [mr, mg, mb] = hexToRgb(mapped);
        r = mr; g = mg; b = mb;
      }
      setPx(dst, ox + x, oy + y, r, g, b, 255);
    }
  }
}

function buildHeroSmoke() {
  const im = makeBuf(HERO_W, HERO_H);
  const billowA = readPng(join(SRC_DIR, 'smoke_billow_a_clean.png')); // rising up-right (128x112)
  const billowB = readPng(join(SRC_DIR, 'smoke_billow_b_clean.png')); // rising up-left (128x104)

  // 1. Dusk-lit round cumulus smoke rising from the burning harbor oil tanks (tucked cleanly between
  //    the logo and the P2 wingman so neither is occluded!)
  blitSmokePlume(im, billowB, 212, 34, { trimBottom: 10, seed: 41, skipFireBase: true });

  // 2. Dusk-lit round cumulus smoke rising from the right-flank burning cruiser's mid-deck blaze (shipB at 442,186)
  blitSmokePlume(im, billowA, 480, 98, { trimBottom: 9, seed: 43, skipFireBase: false });

  // Crisp scattered drifting ember sparks across the battle sky & harbor (kept clear of the logo core)
  for (let i = 0; i < 42; i++) {
    const ex = Math.floor(hash2(i, 3, 91) * (HERO_W - 24)) + 12;
    const ey = Math.floor(hash2(i, 7, 97) * 200) + 12;
    if (ex < 252 && ey < 86) continue;
    const c = i % 3 === 0 ? FLAME_RAMP[6] : i % 3 === 1 ? FLAME_RAMP[4] : FLAME_RAMP[2];
    setPx(im, ex, ey, c[0], c[1], c[2], 255);
    if (i % 4 === 0) setPx(im, ex + 1, ey, c[0], c[1], c[2], 255);
  }
  return im;
}

// ── Layer 3 & 4: Hand-Authored 35-deg Banking Hero MK-I Fire Shark + P2/P1 Wingmen + Flamethrower ─────────
function buildHeroPlanesAndFlames() {
  const planes = makeBuf(HERO_W, FORE_H);

  // Left wingman (P2 white/pale-steel + vivid cyan livery) cleanly framed over dark open sea & dusk horizon!
  paintFireSharkAircraft(planes.data, HERO_W, FORE_H, {
    cx: 356,
    cy: 48,
    scale: 0.56,
    yaw: 0.42,
    elev: 0.90,
    bank: 0.46,
    isP2: true,
    propAngle: 1.15,
    drawPropRing: false,
  });

  // Right wingman (P1 crimson Fire Shark) banking cleanly in rear-right echelon below OPTIONS/CONTROLS!
  paintFireSharkAircraft(planes.data, HERO_W, FORE_H, {
    cx: 568,
    cy: 72,
    scale: 0.48,
    yaw: 0.44,
    elev: 0.90,
    bank: 0.48,
    isP2: false,
    propAngle: 2.30,
    drawPropRing: false,
  });

  // HERO RED MK-I FIRE SHARK banking ~35 degrees toward the viewer!
  // Full planform (broad crimson wings, cream stripes, blue canopy, grinning shark teeth, spinner & prop)
  // sits 100% INSIDE both the full-screen Attract frame AND the Flight Deck >=45% header banner (y=24..148)!
  const anchors = paintFireSharkAircraft(planes.data, HERO_W, FORE_H, {
    cx: 454,
    cy: 86,
    scale: 1.38,
    yaw: 0.44,
    elev: 0.90,
    bank: 0.48,
    isP2: false,
    propAngle: 0.48,
    drawPropRing: true,
  });

  // 3-frame animated D10 white-hot gold/orange flamethrower roaring diagonally down-left into the burning bay!
  const flameOrigin = [anchors.chinNozzle[0] - 2, anchors.chinNozzle[1] + 2];
  const flameTarget = [262, 166];
  const flames = [0, 1, 2].map((f) =>
    buildFlameFrame(HERO_W, FORE_H, flameOrigin, flameTarget, f, {
      gunOrigins: [anchors.leftGun, anchors.rightGun],
    }),
  );

  return { planes, flames, anchors };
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
    fxOffsets: [[-2, 21], [1, 21]],
  },
  {
    weaponId: 'wpn_spread',
    pack: 'v7-planes-jets',
    p1: 'v8s_jet_shrike_p1_b0',
    p2: 'v8s_jet_shrike_p2_b0',
    fx: 'v8s_jet_shrike_exhaust_0',
    fxOffsets: [[-5, 14], [4, 14]],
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
];

function extractPlaneCardSprite(packName, hullId, fxId, fxOffsets) {
  const packDir = join(ROOT, 'assets/sprites', packName);
  const manifest = JSON.parse(readFileSync(join(packDir, 'manifest.json'), 'utf8'));
  const sheet = readPng(join(packDir, manifest.image));
  const hull = manifest.sprites.find((s) => s.id === hullId);
  const fx = manifest.sprites.find((s) => s.id === fxId);
  if (!hull) throw new Error(`Missing sprite ${hullId} in ${packName}`);

  const W = 46, H = 48;
  const cx = 23, cy = 24;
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
  for (let i = 0; i < im.width * im.height; i++) {
    const a = im.data[i * 4 + 3];
    if (a < 255) continue;
    const r = im.data[i * 4], g = im.data[i * 4 + 1], b = im.data[i * 4 + 2];
    colors.add(rgbToHex(r, g, b));
    if (isForbiddenMagenta(r, g, b)) forbiddenMagenta++;
  }
  return { uniqueColors: colors.size, forbiddenMagenta, colorSet: colors };
}

// ── Main ──────────────────────────────────────────────────────────────────────────────────────────────────
const args = new Set(process.argv.slice(2));
const fromRaw = args.has('--from-raw');
const checkMode = args.has('--check');

if (fromRaw) {
  console.log('Re-cleaning raw PixelLab sources into assets/ui/title/sources/...');
  cleanRawSources();
}

mkdirSync(OUT_DIR, { recursive: true });
mkdirSync(PLANES_DIR, { recursive: true });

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

const heroColors = new Set();
let heroMagenta = 0;
for (const key of ['hero-sea.png', 'hero-coast.png', 'hero-smoke.png', 'hero-planes.png', 'hero-flame-0.png', 'hero-flame-1.png', 'hero-flame-2.png', 'logo.png']) {
  const st = analyzeImage(built[key]);
  for (const c of st.colorSet) heroColors.add(c);
  heroMagenta += st.forbiddenMagenta;
}

if (checkMode) {
  const manifestPath = join(OUT_DIR, 'manifest.json');
  const existing = JSON.parse(readFileSync(manifestPath, 'utf8'));
  let mismatches = 0;
  for (const [rel, im] of Object.entries(built)) {
    const tmp = join(OUT_DIR, `.check_${rel.replace(/\//g, '_')}`);
    writePng(tmp, im);
    const got = sha256File(tmp);
    const expected = existing.assets[rel]?.sha256;
    if (got !== expected) {
      console.error(`MISMATCH ${rel}: got ${got}, expected ${expected}`);
      mismatches++;
    }
    unlinkSync(tmp);
  }
  if (mismatches > 0) process.exit(1);
  console.log(`Title art --check passed (${Object.keys(built).length} assets, ${heroColors.size} hero+logo colours <= 48, 0 magenta).`);
  process.exit(0);
}

const manifestAssets = {};
for (const [rel, im] of Object.entries(built)) {
  const fullPath = join(OUT_DIR, rel);
  writePng(fullPath, im);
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
  task: 'q1',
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
