#!/usr/bin/env node
// Fire Sharker (Wave A3-R1) — Unified Per-Aircraft Cabinet Wing Squadron Plaques Builder (144x56 1x).
//
// Combines:
//   1. ONE 100% identical riveted gunmetal + warm brass industrial cabinet plate (`units.json` ramps only)
//      with twin backlit analog dials, an EMPTY dark recessed LED bay (x=107..131, y=26..33) owned
//      exclusively by live CSS telemetry LEDs, and crisp cooling louver vents.
//   2. Symmetrical NB3-authored gold-brass feathered aviator wings crest (extracted from committed NB3
//      source `assets/ui/sources/wing-plaque-wpn_seeker.png` left-well feathers, mirrored symmetrically
//      and 4-connected orphan-cleaned to 0 orphans!).
//   3. Crisp per-weapon energy crest signature + the aircraft's ACTUAL 1x top-down in-game pixel sprite
//      (`assets/ui/title/planes/wpn_*_p1.png`) centered with hard `#0b0d1a` drop-shadow lift so all 6
//      aircraft share one unified camera angle, frame template, and unmistakable in-game silhouette.
//
// Usage:
//   node tools/uiart/build_wing_plaques.mjs          # deterministic rebuild + manifest
//   node tools/uiart/build_wing_plaques.mjs --check  # verify committed PNG pixels + manifest (no writes)

import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { encodePng, pngPixelsEqual, readPng, writePng } from '../gfx/png.mjs';
import { hexToRgb, loadPaletteFile, rgbToHex } from '../artgen/clean.mjs';
import { auditAsset, eliminateAllOrphans } from '../artgen/nb3.mjs';
import { isMain } from '../gfx/cli.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const UI_DIR = join(ROOT, 'assets/ui');
const SRC_DIR = join(UI_DIR, 'sources');
const PLANES_DIR = join(UI_DIR, 'title/planes');
const MANIFEST_PATH = join(UI_DIR, 'wing-plaques.manifest.json');
const WINGS_SRC_PATH = join(SRC_DIR, 'wing-plaque-wpn_seeker.png');

export const PLAQUE_W = 144;
export const PLAQUE_H = 56;

const UNITS = loadPaletteFile(join(ROOT, 'assets/palettes/units.json'));
const ALLOWED_HEX = new Set([UNITS.shared.outline.toLowerCase()]);
for (const v of Object.values(UNITS)) {
  if (Array.isArray(v)) for (const c of v) ALLOWED_HEX.add(c.toLowerCase());
}

const OUTLINE = UNITS.shared.outline; // #0b0d1a
const GUN = UNITS.crane_gunmetal;     // [0..4] dark to light
const STEEL = UNITS.steel;            // [0..4]
const BRASS = UNITS.brass_bronze;     // [0..4]
const DARK_WELL = UNITS.dark_metal[0]; // #0e1016 (strictly in units.json!)
const WELL_MID = UNITS.navy_hull[0];   // #141c2c

export const PLAQUE_SPECS = [
  {
    weaponId: 'wpn_flamer',
    callsign: 'MK-I Fire Shark',
    accentDark: UNITS.livery_orange[1],
    accentMid: UNITS.livery_orange[2],
    accentHi: UNITS.livery_orange[3],
    accentCore: UNITS.marking_yellow[2],
    needleL: UNITS.livery_orange[3],
    needleR: UNITS.pickup_emerald[3],
    angleL: -0.7,
    angleR: 0.55,
    crestStyle: 'flamer',
  },
  {
    weaponId: 'wpn_spread',
    callsign: 'FS-2 Cyan Shrike',
    accentDark: UNITS.livery_teal[1],
    accentMid: UNITS.jets_cyan[2],
    accentHi: UNITS.jets_cyan[3],
    accentCore: UNITS.jets_cyan[4],
    needleL: UNITS.jets_cyan[3],
    needleR: UNITS.marking_yellow[1],
    angleL: -0.35,
    angleR: 0.7,
    crestStyle: 'spread',
  },
  {
    weaponId: 'wpn_beam',
    callsign: 'PL-7 Prism Lancer',
    accentDark: UNITS.jets_emerald[0],
    accentMid: UNITS.jets_emerald[2],
    accentHi: UNITS.jets_emerald[3],
    accentCore: UNITS.jets_emerald[4],
    needleL: UNITS.jets_emerald[3],
    needleR: UNITS.marking_yellow[1],
    angleL: 0.35,
    angleR: -0.45,
    crestStyle: 'beam',
  },
  {
    weaponId: 'wpn_seeker',
    callsign: 'VX-5 Volt Wasp',
    accentDark: UNITS.olive[1],
    accentMid: UNITS.jets_volt[2],
    accentHi: UNITS.jets_volt[3],
    accentCore: UNITS.marking_yellow[2],
    needleL: UNITS.jets_volt[3],
    needleR: UNITS.livery_orange[3],
    angleL: -0.85,
    angleR: 0.4,
    crestStyle: 'seeker',
  },
  {
    weaponId: 'wpn_flame',
    callsign: 'HG-9 Iron Bastion',
    accentDark: UNITS.brass_bronze[1],
    accentMid: UNITS.brass_bronze[3],
    accentHi: UNITS.marking_yellow[1],
    accentCore: UNITS.marking_yellow[2],
    needleL: UNITS.marking_yellow[1],
    needleR: UNITS.brass_bronze[4],
    angleL: 0.1,
    angleR: 0.8,
    crestStyle: 'flame',
  },
  {
    weaponId: 'wpn_chakram',
    callsign: 'KX-6 Cobalt Glaive',
    accentDark: UNITS.ace_navy[1],
    accentMid: UNITS.ace_cobalt[2],
    accentHi: UNITS.ace_cobalt[3],
    accentCore: UNITS.ace_cobalt[4],
    needleL: UNITS.ace_cobalt[3],
    needleR: UNITS.marking_yellow[1],
    angleL: -0.55,
    angleR: 0.65,
    crestStyle: 'chakram',
  },
];

function makeCanvas(w, h) {
  const data = new Uint8Array(w * h * 4);
  return {
    width: w,
    height: h,
    data,
    set(x, y, hexStr) {
      if (x < 0 || y < 0 || x >= w || y >= h || !hexStr) return;
      const [r, g, b] = hexToRgb(hexStr);
      const o = (y * w + x) * 4;
      data[o] = r; data[o + 1] = g; data[o + 2] = b; data[o + 3] = 255;
    },
    getHex(x, y) {
      if (x < 0 || y < 0 || x >= w || y >= h) return null;
      const o = (y * w + x) * 4;
      if (data[o + 3] < 128) return null;
      return rgbToHex(data[o], data[o + 1], data[o + 2]);
    },
    rect(x0, y0, rw, rh, hexStr) {
      for (let y = y0; y < y0 + rh; y++) for (let x = x0; x < x0 + rw; x++) this.set(x, y, hexStr);
    },
  };
}

function drawRivet(im, cx, cy) {
  im.set(cx - 1, cy - 1, BRASS[4]);
  im.set(cx, cy - 1, BRASS[3]);
  im.set(cx - 1, cy, BRASS[3]);
  im.set(cx, cy, BRASS[2]);
  im.set(cx + 1, cy, BRASS[1]);
  im.set(cx, cy + 1, BRASS[1]);
  im.set(cx + 1, cy + 1, OUTLINE);
  im.set(cx + 1, cy - 1, BRASS[2]);
  im.set(cx - 1, cy + 1, BRASS[2]);
}

function drawDial(im, cx, cy, r, needleHex, angleRad) {
  for (let dy = -r - 1; dy <= r + 1; dy++) {
    for (let dx = -r - 1; dx <= r + 1; dx++) {
      const d = Math.hypot(dx, dy);
      if (d > r + 1.15) continue;
      const tl = dx + dy < 0;
      if (d > r + 0.25) im.set(cx + dx, cy + dy, OUTLINE);
      else if (d > r - 0.85) im.set(cx + dx, cy + dy, tl ? BRASS[4] : BRASS[1]);
      else if (d > r - 1.65) im.set(cx + dx, cy + dy, OUTLINE);
      else im.set(cx + dx, cy + dy, DARK_WELL);
    }
  }
  // Tick marks at N/W/E/S inside dial face
  im.set(cx, cy - r + 2, STEEL[3]);
  im.set(cx - r + 2, cy, STEEL[2]);
  im.set(cx + r - 2, cy, STEEL[2]);
  // Crisp 2px-thick needle
  const len = r - 2;
  for (let s = 0; s <= len; s++) {
    const nx = Math.round(cx + Math.sin(angleRad) * s);
    const ny = Math.round(cy - Math.cos(angleRad) * s);
    im.set(nx, ny, s >= len - 1 ? UNITS.canvas_cream[3] : needleHex);
  }
  im.set(cx, cy, BRASS[3]);
}

/**
 * Extract the crisp symmetrical NB3 gold-brass feathered aviator wings from the committed NB3
 * `wing-plaque-wpn_seeker.png` left wing feathers (x=14..41, y=13..29), mirrored cleanly across
 * center X = 48 so both left and right wings are 100% symmetrical, sharp, and locked to BRASS.
 */
function extractSymmetricalNb3Wings() {
  const src = readPng(WINGS_SRC_PATH);
  const BRASS_SET = new Set(BRASS.map((c) => c.toLowerCase()));
  const warmKeep = new Set([
    ...BRASS.map((c) => c.toLowerCase()),
    UNITS.livery_ochre[1].toLowerCase(),
    UNITS.livery_ochre[2].toLowerCase(),
    UNITS.livery_ochre[3].toLowerCase(),
    UNITS.livery_ochre[4].toLowerCase(),
    UNITS.marking_yellow[0].toLowerCase(),
    UNITS.marking_yellow[1].toLowerCase(),
    UNITS.pickup_gold[1].toLowerCase(),
    UNITS.pickup_gold[2].toLowerCase(),
    UNITS.pickup_gold[3].toLowerCase(),
  ]);
  const mapToBrass = (r, g, b) => {
    const v = Math.max(r, g, b) / 255;
    if (v > 0.80) return BRASS[4];
    if (v > 0.62) return BRASS[3];
    if (v > 0.42) return BRASS[2];
    if (v > 0.24) return BRASS[1];
    return BRASS[0];
  };
  const wings = [];
  // Left feather span inside seeker source: x=14..39, y=13..28
  const cx = 48;
  for (let y = 13; y <= 28; y++) {
    for (let x = 14; x <= 39; x++) {
      const o = (y * src.width + x) * 4;
      if (src.data[o + 3] < 128) continue;
      const hx = rgbToHex(src.data[o], src.data[o + 1], src.data[o + 2]);
      if (!warmKeep.has(hx)) continue;
      const col = BRASS_SET.has(hx) ? hx : mapToBrass(src.data[o], src.data[o + 1], src.data[o + 2]);
      const dx = 44 - x; // distance from center axis
      wings.push([cx - dx, y + 6, col]);
      wings.push([cx + dx, y + 6, col]);
    }
  }
  return wings;
}

function drawWeaponAura(im, spec) {
  const cx = 48, cy = 28;
  // Subtle recessed dark tactical chevron backdrop inside left bay (x=6..90, y=6..49)
  for (let y = 7; y <= 48; y++) {
    for (let x = 7; x <= 89; x++) {
      if (((x + y) & 7) === 0 && y > 10 && y < 45 && x > 10 && x < 86) {
        im.set(x, y, WELL_MID);
      }
    }
  }
  // Weapon-specific crisp 1x energy crest rising cleanly behind the aircraft silhouette
  if (spec.crestStyle === 'flamer') {
    for (let i = -2; i <= 2; i++) {
      const bx = cx + i * 7;
      for (let t = 0; t < 16; t++) {
        const y = 38 - t;
        const w = t < 6 ? 3 : t < 12 ? 2 : 1;
        const col = t > 11 ? spec.accentDark : t > 6 ? spec.accentMid : t > 2 ? spec.accentHi : spec.accentCore;
        for (let dx = -w; dx <= w; dx++) im.set(bx + dx, y, col);
      }
    }
  } else if (spec.crestStyle === 'spread') {
    for (const ang of [-0.62, -0.31, 0, 0.31, 0.62]) {
      for (let r = 8; r <= 20; r++) {
        const x = Math.round(cx + Math.sin(ang) * r);
        const y = Math.round(cy + 4 - Math.cos(ang) * r);
        const col = r > 16 ? spec.accentCore : r > 12 ? spec.accentHi : spec.accentMid;
        im.rect(x - 1, y, 2, 2, col);
      }
    }
  } else if (spec.crestStyle === 'beam') {
    // PL-7 Prism Lancer: inset, spear-tapered emerald prism beam framing the needle nose cleanly inside y=8..46
    for (let y = 8; y <= 46; y++) {
      const topT = y < 14 ? (y - 7) / 7 : 1;
      const botT = y > 42 ? (47 - y) / 5 : 1;
      const t = Math.min(topT, botT);
      const hwDark = Math.max(2, Math.round(7 * t));
      const hwMid = Math.max(1, Math.round(5 * t));
      const hwHi = Math.max(1, Math.round(3 * t));
      im.rect(cx - hwDark, y, hwDark * 2 + 1, 1, spec.accentDark);
      im.rect(cx - hwMid, y, hwMid * 2 + 1, 1, spec.accentMid);
      im.rect(cx - hwHi, y, hwHi * 2 + 1, 1, spec.accentHi);
      im.set(cx, y, spec.accentCore);
    }
  } else if (spec.crestStyle === 'seeker') {
    for (const [sx, sy] of [[24, 34], [28, 22], [68, 22], [72, 34]]) {
      im.rect(sx - 2, sy - 1, 5, 3, spec.accentMid);
      im.rect(sx - 1, sy - 2, 3, 2, spec.accentHi);
      im.set(sx, sy - 2, spec.accentCore);
    }
  } else if (spec.crestStyle === 'chakram') {
    // KX-6 Cobalt Glaive: spinning electric-cobalt chakram ring crest + 4 swept outer blade arcs
    for (let dy = -17; dy <= 17; dy++) {
      for (let dx = -19; dx <= 19; dx++) {
        const d = Math.hypot(dx * 0.92, dy);
        if (d >= 12.2 && d <= 16.4) {
          const col = d > 15.1 ? spec.accentDark : d > 13.7 ? spec.accentMid : spec.accentHi;
          im.set(cx + dx, cy + dy, col);
        }
      }
    }
    for (const ang of [-2.35, -0.78, 0.78, 2.35]) {
      for (let t = 0; t < 6; t++) {
        const a = ang + t * 0.11;
        const r = 15.5 + (t < 3 ? t * 0.7 : (5 - t) * 0.7);
        const bx = Math.round(cx + Math.cos(a) * r * 1.08);
        const by = Math.round(cy + Math.sin(a) * r);
        im.rect(bx - 1, by - 1, 2, 2, t < 2 ? spec.accentCore : spec.accentHi);
      }
    }
  } else {
    // HG-9 Iron Bastion (D-098): compact tungsten-brass flak-wall arc arching cleanly around the twin booms
    const arcCy = cy + 12;
    for (let dy = -32; dy <= -8; dy++) {
      for (let dx = -34; dx <= 34; dx++) {
        const d = Math.hypot(dx * 0.88, dy * 1.06);
        if (d >= 24.5 && d <= 29.8) {
          const col = d > 28.5 || d < 25.6 ? GUN[3] : d > 27.1 ? spec.accentDark : spec.accentMid;
          im.set(cx + dx, arcCy + dy, col);
        }
      }
    }
    for (const ang of [-1.04, -0.56, 0, 0.56, 1.04]) {
      const bx = Math.round(cx + Math.sin(ang) * 30.8);
      const by = Math.round(arcCy - Math.cos(ang) * 25.8);
      im.rect(bx - 2, by - 1, 5, 3, spec.accentDark);
      im.rect(bx - 1, by - 2, 3, 5, spec.accentMid);
      im.rect(bx - 1, by - 1, 3, 3, spec.accentHi);
      im.set(bx, by, spec.accentCore);
    }
  }
}

function buildPlaque(spec, wingsPixels) {
  const im = makeCanvas(PLAQUE_W, PLAQUE_H);

  // 1. Unified outer gunmetal industrial housing (144x56, 100% identical across all 5 aircraft!)
  im.rect(0, 0, PLAQUE_W, PLAQUE_H, GUN[1]);
  // Outer 1px #0b0d1a outline + top-left lit bevel + bottom-right shadow bevel
  im.rect(0, 0, PLAQUE_W, 1, OUTLINE);
  im.rect(0, PLAQUE_H - 1, PLAQUE_W, 1, OUTLINE);
  im.rect(0, 0, 1, PLAQUE_H, OUTLINE);
  im.rect(PLAQUE_W - 1, 0, 1, PLAQUE_H, OUTLINE);
  im.rect(1, 1, PLAQUE_W - 2, 1, GUN[4]);
  im.rect(1, 1, 1, PLAQUE_H - 2, GUN[4]);
  im.rect(2, 2, PLAQUE_W - 4, 1, GUN[3]);
  im.rect(2, 2, 1, PLAQUE_H - 4, GUN[3]);
  im.rect(1, PLAQUE_H - 2, PLAQUE_W - 2, 1, GUN[0]);
  im.rect(PLAQUE_W - 2, 1, 1, PLAQUE_H - 2, GUN[0]);

  // Center structural steel divider bar (x=93..96)
  im.rect(93, 2, 4, PLAQUE_H - 4, GUN[2]);
  im.rect(93, 2, 1, PLAQUE_H - 4, GUN[3]);
  im.rect(96, 2, 1, PLAQUE_H - 4, GUN[0]);

  // Helper: brass-trimmed recessed bay
  const bay = (x0, y0, rw, rh) => {
    im.rect(x0 - 2, y0 - 2, rw + 4, rh + 4, OUTLINE);
    im.rect(x0 - 1, y0 - 1, rw + 2, 1, BRASS[3]);
    im.rect(x0 - 1, y0 - 1, 1, rh + 2, BRASS[3]);
    im.rect(x0 - 1, y0 + rh, rw + 2, 1, BRASS[1]);
    im.rect(x0 + rw, y0 - 1, 1, rh + 2, BRASS[1]);
    im.rect(x0, y0, rw, rh, DARK_WELL);
  };

  // Left aircraft crest showcase bay: x=7..89 (83px), y=6..49 (44px, fits 43px tall needle-nose jets cleanly)
  bay(7, 6, 83, 44);
  // Right cockpit instrumentation bay: x=100..136 (37px), y=6..49 (44px, symmetric brass frame)
  bay(100, 6, 37, 44);
  im.rect(101, 7, 35, 42, GUN[1]);

  // 4 outer corner brass dome rivets + 2 divider rivets (drawn AFTER bays so all 6 gleam cleanly!)
  drawRivet(im, 3, 3);
  drawRivet(im, PLAQUE_W - 4, 3);
  drawRivet(im, 3, PLAQUE_H - 4);
  drawRivet(im, PLAQUE_W - 4, PLAQUE_H - 4);
  drawRivet(im, 95, 4);
  drawRivet(im, 95, PLAQUE_H - 5);

  // 2. Left bay: weapon aura + symmetrical NB3 brass aviator wings + actual 1x in-game top-down aircraft sprite!
  drawWeaponAura(im, spec);

  // Blit symmetrical NB3 brass aviator wings with crisp 1px #0b0d1a shadow underside
  for (const [wx, wy] of wingsPixels) {
    if (wx >= 8 && wx <= 88 && wy + 1 >= 7 && wy + 1 <= 48) im.set(wx + 1, wy + 1, OUTLINE);
  }
  for (const [wx, wy, col] of wingsPixels) {
    if (wx >= 8 && wx <= 88 && wy >= 7 && wy <= 48) im.set(wx, wy, col);
  }

  // Blit actual 1x top-down in-game aircraft sprite (assets/ui/title/planes/wpn_*_p1.png, 46x48)
  const planeIm = readPng(join(PLANES_DIR, `${spec.weaponId}_p1.png`));
  // Find opaque bbox of plane (ignoring faint shadow alpha < 255)
  let px0 = planeIm.width, py0 = planeIm.height, px1 = -1, py1 = -1;
  for (let y = 0; y < planeIm.height; y++) {
    for (let x = 0; x < planeIm.width; x++) {
      if (planeIm.data[(y * planeIm.width + x) * 4 + 3] === 255) {
        if (x < px0) px0 = x;
        if (y < py0) py0 = y;
        if (x > px1) px1 = x;
        if (y > py1) py1 = y;
      }
    }
  }
  const pw = px1 - px0 + 1;
  const ph = py1 - py0 + 1;
  const BAY_Y0 = 6;
  const BAY_Y1 = 49;
  const dstX = Math.round(48 - pw / 2);
  const dstY = Math.max(BAY_Y0, Math.min(BAY_Y1 - ph + 1, Math.floor(28 - ph / 2)));
  // Hard 2px SE drop shadow under plane for instant figure-ground pop (strictly inside y=6..49 bay)
  for (let y = 0; y < ph; y++) {
    for (let x = 0; x < pw; x++) {
      if (planeIm.data[((py0 + y) * planeIm.width + (px0 + x)) * 4 + 3] !== 255) continue;
      const dx = dstX + x + 2;
      const dy = dstY + y + 2;
      if (dx >= 7 && dx <= 89 && dy >= BAY_Y0 && dy <= BAY_Y1) im.set(dx, dy, OUTLINE);
    }
  }
  // Plane pixels (full 44px bay height y=6..49 so 43-row PL-7 Prism Lancer never clips exhaust!)
  const planeMask = new Uint8Array(PLAQUE_W * PLAQUE_H);
  for (let y = 0; y < ph; y++) {
    for (let x = 0; x < pw; x++) {
      const si = ((py0 + y) * planeIm.width + (px0 + x)) * 4;
      if (planeIm.data[si + 3] !== 255) continue;
      const dx = dstX + x;
      const dy = dstY + y;
      if (dx >= 7 && dx <= 89 && dy >= BAY_Y0 && dy <= BAY_Y1) {
        const hx = rgbToHex(planeIm.data[si], planeIm.data[si + 1], planeIm.data[si + 2]);
        im.set(dx, dy, ALLOWED_HEX.has(hx) ? hx : STEEL[3]);
        planeMask[dy * PLAQUE_W + dx] = 1;
      }
    }
  }

  // 3. Right bay: Twin analog dials + EMPTY dark recessed LED socket (x=108..128, y=27..32) + louver grille
  drawDial(im, 109, 16, 6, spec.needleL, spec.angleL);
  drawDial(im, 127, 16, 6, spec.needleR, spec.angleR);

  // Clean EMPTY recessed LED socket bay — ZERO painted LEDs inside! Live CSS `.fs-v8-plaque-leds` mounts here.
  im.rect(107, 26, 23, 7, GUN[0]);
  im.rect(107, 26, 23, 1, OUTLINE);
  im.rect(107, 26, 1, 7, OUTLINE);
  im.rect(108, 27, 21, 5, DARK_WELL);
  im.rect(108, 32, 22, 1, GUN[3]);
  im.rect(129, 27, 1, 6, GUN[3]);

  // Crisp cooling louver vents below LED bay (y=36..46)
  for (let i = 0; i < 3; i++) {
    const ly = 36 + i * 4;
    im.rect(104, ly, 29, 1, OUTLINE);
    im.rect(104, ly + 1, 29, 1, DARK_WELL);
    im.rect(104, ly + 2, 29, 1, GUN[2]);
  }

  // Eliminate ALL 4-connected orphans while protecting the crisp outer 2px border, dial needles & plane sprite
  const protectedMask = new Uint8Array(PLAQUE_W * PLAQUE_H);
  for (let y = 0; y < PLAQUE_H; y++) {
    for (let x = 0; x < PLAQUE_W; x++) {
      if (x < 3 || y < 3 || x >= PLAQUE_W - 3 || y >= PLAQUE_H - 3 || x >= 98 || planeMask[y * PLAQUE_W + x]) {
        protectedMask[y * PLAQUE_W + x] = 1;
      }
    }
  }
  const clean = eliminateAllOrphans({ width: PLAQUE_W, height: PLAQUE_H, data: im.data }, { protectedMask });
  return clean;
}

function sha256Buf(buf) {
  return createHash('sha256').update(buf).digest('hex');
}

function main() {
  const args = new Set(process.argv.slice(2));
  const checkOnly = args.has('--check');

  if (!existsSync(WINGS_SRC_PATH)) {
    throw new Error(`Missing NB3 aviator wings source: ${WINGS_SRC_PATH}`);
  }
  const wingsPixels = extractSymmetricalNb3Wings();
  const plaques = [];
  const existingManifest = checkOnly && existsSync(MANIFEST_PATH)
    ? JSON.parse(readFileSync(MANIFEST_PATH, 'utf8'))
    : null;

  for (const spec of PLAQUE_SPECS) {
    const outImg = buildPlaque(spec, wingsPixels);
    const st = auditAsset(outImg);
    if (st.forbiddenMagenta > 0) throw new Error(`${spec.weaponId}: ${st.forbiddenMagenta} magenta px`);
    if (st.semiAlphaPixels > 0) throw new Error(`${spec.weaponId}: ${st.semiAlphaPixels} semi-alpha px`);
    const offPal = st.colors.filter((c) => !ALLOWED_HEX.has(c.toLowerCase()));
    if (offPal.length > 0) throw new Error(`${spec.weaponId}: off-palette colours ${offPal.join(', ')}`);

    const buf = encodePng(outImg);
    const rel = `wing-plaque-${spec.weaponId}.png`;
    const outPath = join(UI_DIR, rel);
    let finalBuf = buf;

    if (checkOnly) {
      if (!existsSync(outPath)) throw new Error(`Missing ${outPath}`);
      const diskBuf = readFileSync(outPath);
      const eq = pngPixelsEqual(diskBuf, buf);
      if (!eq.equal) throw new Error(`Pixel mismatch ${rel}: ${eq.reason}`);
      finalBuf = diskBuf;
      const diskHash = sha256Buf(diskBuf);
      const mEntry = existingManifest?.plaques?.find((p) => p.weaponId === spec.weaponId);
      if (mEntry?.outputSha256 !== diskHash) {
        throw new Error(`Manifest SHA mismatch for ${rel}`);
      }
    } else {
      if (existsSync(outPath) && pngPixelsEqual(readFileSync(outPath), buf).equal) {
        finalBuf = readFileSync(outPath);
      } else {
        writeFileSync(outPath, buf);
      }
      console.log(`  assets/ui/${rel} ${PLAQUE_W}x${PLAQUE_H} (${st.uniqueColors} cols, ${st.orphans} orphans, 0 magenta)`);
    }
    const hash = sha256Buf(finalBuf);

    plaques.push({
      weaponId: spec.weaponId,
      callsign: spec.callsign,
      output: `assets/ui/${rel}`,
      width: PLAQUE_W,
      height: PLAQUE_H,
      uniqueColors: st.uniqueColors,
      orphans: st.orphans,
      forbiddenMagenta: 0,
      semiAlphaPixels: 0,
      outputSha256: hash,
    });
  }

  const manifest = {
    version: 2,
    task: 'wA-wing-plaques',
    generator: 'tools/uiart/build_wing_plaques.mjs',
    paletteFile: 'assets/palettes/units.json',
    dimensions: { width: PLAQUE_W, height: PLAQUE_H },
    plaques,
  };
  const manifestText = `${JSON.stringify(manifest, null, 2)}\n`;
  if (checkOnly) {
    if (readFileSync(MANIFEST_PATH, 'utf8') !== manifestText) {
      throw new Error('wing-plaques.manifest.json does not match deterministic build');
    }
    console.log(`wing-plaques --check OK (${PLAQUE_SPECS.length} unified plaques verified, strict units.json, 0 magenta, 0 semi-alpha)`);
  } else {
    writeFileSync(MANIFEST_PATH, manifestText, 'utf8');
    console.log(`Wrote ${MANIFEST_PATH}`);
  }
}

if (isMain(import.meta.url, { flags: ['--check'] })) {
  main();
}
