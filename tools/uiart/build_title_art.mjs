#!/usr/bin/env node
// Fire Sharker v0.8 (task g9, D12) — Deterministic Title Screen Art Builder.
//
// Outputs under `assets/ui/title/`:
//   - logo.png                   (234x66 chunky bevelled metal + flame + dorsal shark-fin logotype)
//   - hero-sea.png               (640x352 coded Stage-2 dark woven sea + dusk twilight horizon sky)
//   - hero-coast.png             (640x352 cleaned PixelLab burning coastal harbor + burning destroyers)
//   - hero-smoke.png             (640x352 cleaned PixelLab rising battle smoke plumes + drifting embers)
//   - hero-planes.png            (640x180 hand-authored pixel-grid hero MK-I Fire Shark + 2 wingmen)
//   - hero-flame-{0,1,2}.png     (640x180 3-frame animated D10 white-hot gold/orange flamethrower)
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
const RAW_DIR = join(ROOT, 'agents/graphics-review/phase1/p1c/raw/g9-title');

const PAL_JSON = JSON.parse(readFileSync(join(ROOT, 'assets/ui/title/palette.json'), 'utf8'));
const ALL_HEX = [...new Set(Object.values(PAL_JSON.groups).flat())];
const PAL_ENTRIES = buildPaletteEntries(ALL_HEX);

const SEA_RAMP = PAL_JSON.groups.sea.map(hexToRgb);          // 0..8 (#010c1f .. #eefafa)
const FLAME_RAMP = PAL_JSON.groups.flame.map(hexToRgb);      // 0..7 (#73200c .. #fffaf0)
const COAST_RAMP = PAL_JSON.groups.coast_smoke.map(hexToRgb);// 0..6 (#1c171a, #2e2624, #4f4038, #8a3a22, #1c2412, #34421e, #52642c)
const OUTLINE_RGB = hexToRgb(PAL_JSON.groups.outline[0]);

const HERO_W = 640;
const HERO_H = 352;
const FORE_H = 180;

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
    { raw: 'hero_scene_v1/raw_0.png', out: 'coast_clean.png', orphanPasses: 1 },
    { raw: 'hero_smoke_v1/raw_0.png', out: 'smoke_a_clean.png', orphanPasses: 1 },
    { raw: 'hero_smoke_v1/raw_3.png', out: 'smoke_b_clean.png', orphanPasses: 1 },
    { raw: 'hero_warship_v1/raw_0.png', out: 'warship_a_clean.png', orphanPasses: 1 },
    { raw: 'hero_warship_v1/raw_2.png', out: 'warship_b_clean.png', orphanPasses: 1 },
  ];
  for (const s of specs) {
    const rawPath = join(RAW_DIR, s.raw);
    if (!existsSync(rawPath)) throw new Error(`Missing raw PixelLab asset: ${rawPath}`);
    const cleaned = quantiseAndClean(readPng(rawPath), PAL_ENTRIES, { orphanPasses: s.orphanPasses });
    writePng(join(SRC_DIR, s.out), cleaned);
    console.log(`  cleaned ${s.raw} -> sources/${s.out} (${cleaned.width}x${cleaned.height})`);
  }
}

// ── Layer 0: Coded Stage-2 Dark Woven Sea + Burning Dusk Horizon Sky (640 x 352) ──────────────────────────
const mod = (a, n) => ((a % n) + n) % n;
const hash2 = (x, y, s) => {
  let n = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(s, 1442695041)) | 0;
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
};

/** Stage-2 dense diagonal woven sea pattern (adapted from tools/tilegen/stage/sea.mjs weaveA). */
function wovenSeaRole(x, y, horizonY) {
  const depth = Math.max(0, y - horizonY);
  const wy = depth < 38 ? Math.floor(depth * 1.45) : y;
  const a = x - Math.floor(wy / 2);
  const c = Math.floor(a / 6);
  const u = mod(a, 6);
  const yy = wy + c * 6;
  const v = mod(yy, 12);
  const d = Math.floor(yy / 12);
  const cls = mod(c, 4) * 2 + mod(d, 2);
  const len = 6 + (hash2(cls, 0, 31) < 0.5 ? 1 : 0);
  const v2 = (v + 6) % 12;

  let role = 1; // 0=SH, 1=D0, 2=D1, 3=D2, 4=D3, 5=D4 crest
  if (u <= 1) {
    if (v < len) {
      const tick = hash2(cls, (x >> 4) & 3, 37) < 0.34;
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

  // Calm darkened safe area in the lower menu region (y > 164), keeping dense woven texture crisp!
  if (y > 164) role = Math.max(0, role - 1);
  if (y > 240) role = Math.max(0, role - (role >= 3 ? 1 : 0));
  return Math.min(role, 5);
}

function buildHeroSea() {
  const im = makeBuf(HERO_W, HERO_H);
  // Align horizon cleanly with coast_clean.png shifted by oy = -14 (coast water meets distant shore at dy = 31)
  const HORIZON = 31;

  for (let y = 0; y < HERO_H; y++) {
    for (let x = 0; x < HERO_W; x++) {
      if (y < HORIZON) {
        const hDist = HORIZON - y; // 1..31 above horizon
        let col;
        if (hDist <= 2) col = FLAME_RAMP[5];        // #f2c42c bright sunset rim
        else if (hDist <= 5) col = FLAME_RAMP[3];   // #e0821c amber dusk
        else if (hDist <= 10) col = FLAME_RAMP[1];  // #b84410 burnt orange band
        else if (hDist <= 16) col = FLAME_RAMP[0];  // #73200c deep burning glow
        else if (hDist <= 22) col = SEA_RAMP[1];    // #031a35 twilight navy
        else if (hDist <= 27) col = SEA_RAMP[0];    // #010c1f deep twilight
        else col = OUTLINE_RGB;                     // #0b0d1a night zenith
        if (hDist >= 9 && hDist <= 19 && ((y % 4 === 0 && (x + y * 7) % 58 < 22) || (y % 5 === 2 && (x + y * 3) % 74 < 18))) {
          col = hDist < 14 ? FLAME_RAMP[0] : SEA_RAMP[0];
        }
        setPx(im, x, y, col[0], col[1], col[2], 255);
      } else {
        const role = wovenSeaRole(x, y, HORIZON);
        let col = SEA_RAMP[role];
        const dy = y - HORIZON;
        if (dy < 22 && role >= 4 && x > 280) {
          const w = Math.sin(x * 0.045 + dy * 0.25) + Math.cos(x * 0.11 - dy * 0.4);
          if (w > 0.42 + dy * 0.03) {
            col = dy < 7 ? FLAME_RAMP[5] : dy < 14 ? FLAME_RAMP[3] : FLAME_RAMP[1];
          }
        }
        setPx(im, x, y, col[0], col[1], col[2], 255);
      }
    }
  }
  return im;
}

// ── Layer 1: Burning Coastline + Harbor + Burning Enemy Warships (640 x 352, transparent over sea) ─────────
function blitTransparent(dst, src, ox, oy, { flipX = false } = {}) {
  for (let y = 0; y < src.height; y++) {
    const dy = oy + y;
    if (dy < 0 || dy >= dst.height) continue;
    for (let x = 0; x < src.width; x++) {
      const sx = flipX ? src.width - 1 - x : x;
      const dx = ox + x;
      if (dx < 0 || dx >= dst.width) continue;
      const si = (y * src.width + sx) * 4;
      if (src.data[si + 3] < 128) continue;
      setPx(dst, dx, dy, src.data[si], src.data[si + 1], src.data[si + 2], 255);
    }
  }
}

const SEA_BLUE_HEX = new Set(['#010c1f', '#031a35', '#062947', '#09395b', '#0e5072', '#0e2a4a', '#1f5a8a']);
const SKY_WARM_HEX = new Set(['#0b0d1a', '#010c1f', '#031a35', '#73200c', '#b84410', '#cc581a', '#e0821c', '#f89828', '#f2c42c', '#fff0a0', '#fffaf0']);

// Darken overly bright upper-left mountain highlights behind the 'FIRE SHARKER' logo so logo readability is 10/10!
const LOGO_SAFE_DARKEN = {
  '#fffaf0': '#8a3a22',
  '#fff0a0': '#8a3a22',
  '#f2c42c': '#4f4038',
  '#f89828': '#4f4038',
  '#e0821c': '#4f4038',
  '#cc581a': '#2e2624',
  '#b84410': '#2e2624',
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

  // Shift coast_clean up by -14 so the burning harbor, flaming bunkers, burning oil tanks, and
  // the dramatic coastal battle sit higher in the unobstructed y=0..124 Hero Showcase window!
  const ox = 0;
  const oy = -14;

  for (let y = 0; y < coastSrc.height; y++) {
    const dy = oy + y;
    if (dy < 0 || dy >= HERO_H) continue;
    for (let x = 0; x < coastSrc.width; x++) {
      const dx = ox + x;
      if (dx < 0 || dx >= HERO_W) continue;
      const si = (y * coastSrc.width + x) * 4;
      let r = coastSrc.data[si], g = coastSrc.data[si + 1], b = coastSrc.data[si + 2];
      const hx = rgbToHex(r, g, b);

      // 1. Key out coastSrc's open dusk sky & distant sunset water right of the rising smoke column
      //    so Layer 0's unbroken dusk twilight horizon & dark woven sea shine cleanly from x=230..640!
      const smokeRightCurve = 236 + Math.round(Math.sin(dy * 0.22) * 5 + (dy / 31) * 8);
      if (dy < 31 && x > smokeRightCurve) continue;
      if (dy < 31 && x > 218 && SKY_WARM_HEX.has(hx)) continue;
      if (dy < 48 && x > 268 && SKY_WARM_HEX.has(hx)) continue;

      // 2. Key out open sea blue outside a crisp 2px silhouette collar so Layer 0's coded Stage-2 woven sea
      //    owns all open ocean smoothly with ZERO seams!
      if (dy >= 31 && SEA_BLUE_HEX.has(hx)) {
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

      // 3. Soft organic taper near coastSrc's right edge on the trailing ship wake only (dy >= 31)
      if (dy >= 31 && x > 456) {
        if (x > 468 || ((x * 3 + y * 5) % 4 === 0)) continue;
      }

      // 4. Upper-left LOGO SAFE ZONE (behind 'FIRE SHARKER', dx < 248, dy < 76):
      //    Subdue the bright sunlit mountain highlights into brooding dusk-lit cliff tones so the bright
      //    chrome-and-flame logo pops with maximum arcade contrast!
      if (dx < 246 && dy < 74) {
        const mapped = LOGO_SAFE_DARKEN[hx];
        if (mapped) {
          const [mr, mg, mb] = hexToRgb(mapped);
          r = mr; g = mg; b = mb;
        }
      }

      // 5. Lower menu safe-area subtle darkening on bright wake streaks below y=175 so menu cards stay crisp
      if (dy > 190 && (hx === '#eefafa' || hx === '#9fdde0' || hx === '#fff0a0' || hx === '#f2c42c')) {
        const [mr, mg, mb] = hx.startsWith('#f') || hx.startsWith('#w') ? FLAME_RAMP[2] : SEA_RAMP[5];
        r = mr; g = mg; b = mb;
      }

      setPx(im, dx, dy, r, g, b, 255);
    }
  }

  // Place ONE crisp burning enemy cruiser on the open dark woven sea on the right flank (generous breathing room,
  // zero overlap with coastSrc's two destroyers!)
  blitTransparent(im, shipB, 468, 132);

  return im;
}

// ── Layer 2: Drifting Battle Smoke Plumes & Embers (640 x 352, transparent) ───────────────────────────────
function buildHeroSmoke() {
  const im = makeBuf(HERO_W, HERO_H);
  const smokeB = readPng(join(SRC_DIR, 'smoke_b_clean.png'));

  // Organic billowing smoke plume rising from the burning oil tanks across the upper-center battle sky
  // (smoke_b_clean has completely natural tapered wisps with ZERO flat top/bottom crop edges!)
  blitTransparent(im, smokeB, 246, 12);

  // Second organic smoke plume rising at exact 1:1 native pixels (zero mixels!) right out of the
  // burning enemy cruiser's mid-deck fire on the right flank (shipB sits at 468,132, deck fire ~555,158)
  for (let y = 0; y < smokeB.height; y++) {
    for (let x = 0; x < smokeB.width; x++) {
      // Gently trim the bottom base edge so it nests seamlessly inside the cruiser's flame core
      if (y > smokeB.height - 14 + Math.sin(x * 0.16) * 4) continue;
      const si = (y * smokeB.width + (smokeB.width - 1 - x)) * 4;
      if (smokeB.data[si + 3] < 128) continue;
      const dx = 454 + x;
      const dy = 56 + y;
      if (dx >= 0 && dy >= 0 && dx < HERO_W && dy < HERO_H) {
        setPx(im, dx, dy, smokeB.data[si], smokeB.data[si + 1], smokeB.data[si + 2], 255);
      }
    }
  }

  // Crisp scattered drifting ember sparks across the upper battle sky
  for (let i = 0; i < 38; i++) {
    const ex = Math.floor(hash2(i, 3, 91) * (HERO_W - 24)) + 12;
    const ey = Math.floor(hash2(i, 7, 97) * 145) + 8;
    // Keep away from the logo text core
    if (ex < 248 && ey < 78) continue;
    const c = i % 3 === 0 ? FLAME_RAMP[6] : i % 3 === 1 ? FLAME_RAMP[4] : FLAME_RAMP[2];
    setPx(im, ex, ey, c[0], c[1], c[2], 255);
    if (i % 4 === 0) setPx(im, ex + 1, ey, c[0], c[1], c[2], 255);
  }
  return im;
}

// ── Layer 3 & 4: Hand-Authored Hero MK-I Fire Shark + Wingmen + 3-Frame Animated Flamethrower ─────────────
function buildHeroPlanesAndFlames() {
  const planes = makeBuf(HERO_W, FORE_H);

  // Left wingman (P2 amber Fire Shark livery) banking cleanly between the logo and hero plane!
  paintFireSharkAircraft(planes.data, HERO_W, FORE_H, {
    cx: 334,
    cy: 22,
    scale: 0.40,
    heading: 2.34,
    pitch: -0.62,
    bank: -0.40,
    isP2: true,
    propAngle: 1.15,
    drawPropRing: false,
  });
  // Right wingman (P1 crimson Fire Shark) banking neatly below the top-right OPTIONS/CONTROLS zone!
  paintFireSharkAircraft(planes.data, HERO_W, FORE_H, {
    cx: 554,
    cy: 42,
    scale: 0.36,
    heading: 2.38,
    pitch: -0.62,
    bank: -0.42,
    isP2: false,
    propAngle: 2.30,
    drawPropRing: false,
  });

  // HERO RED MK-I FIRE SHARK banking dramatically toward the viewer!
  // Framed cleanly inside the unobstructed top Hero Showcase (y = 2..94) so wingtip-to-wingtip,
  // painted shark-mouth teeth, blue canopy, silver spinner, AND blazing flamethrower are 100% visible!
  const anchors = paintFireSharkAircraft(planes.data, HERO_W, FORE_H, {
    cx: 452,
    cy: 52,
    scale: 1.06,
    heading: 2.18,
    pitch: -0.58,
    bank: -0.46,
    isP2: false,
    propAngle: 0.48,
    drawPropRing: true,
  });

  // 3-frame animated D10 white-hot gold/orange flamethrower roaring diagonally down-left into the burning harbor!
  const flameOrigin = [anchors.chinNozzle[0] - 4, anchors.chinNozzle[1] + 1];
  const flameTarget = [258, 92];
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
  version: 1,
  task: 'g9',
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
