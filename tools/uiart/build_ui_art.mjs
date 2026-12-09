// Fire Sharker v0.8 (tasks h1 + a6) — code-generated arcade-cabinet UI art + sprite-pack icon extraction
// for `?v8art=1` (assets/ui/*.png).
//
// Everything is drawn at 1 art px and scaled by CSS with `image-rendering: pixelated`, so every bezel plate,
// panel rivet, icon, and pixel-font dot shares ONE integer viewport pixel scale (`--px`: 2px @ 720p/800p/900p,
// 3px @ 1080p, 4px @ 1440p). Colours come from assets/palettes/units.json ramps + #0b0d1a outline, plus direct
// 1:1 extracts from the committed v0.8 sprite packs (assets/sprites/s2-small/sheet.png).
//
//   node tools/uiart/build_ui_art.mjs        (deterministic; rewrites assets/ui/*.png)
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { readPng, writePng } from '../gfx/png.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../..');
const OUT = join(ROOT, 'assets/ui');
const P = JSON.parse(readFileSync(join(ROOT, 'assets/palettes/units.json'), 'utf8'));
const OUTLINE = P.shared.outline;
const GUN = P.crane_gunmetal; // 0 darkest .. 4 lightest
const BRASS = P.brass_bronze;
const RED = P.livery_red;
const TEAL = P.livery_teal;
const CYAN = P.jets_cyan;
const NSTEEL = P.naval_steel;
const EMERALD = P.pickup_emerald;
const CREAM = P.canvas_cream;
const YEL = P.marking_yellow;
const ORANGE = P.livery_orange;
// p6: desaturated weathered industrial hazard ochre-brass (~45% lower saturation than marking_yellow)
const HAZARD_STRIPE = ['#52482c', '#7c6e46', '#9a8b5c'];

const hex = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16), 255];

function img(w, h) {
  const data = new Uint8Array(w * h * 4);
  return {
    width: w,
    height: h,
    data,
    set(x, y, c) {
      if (x < 0 || y < 0 || x >= w || y >= h || c === null) return;
      data.set(typeof c === 'string' ? hex(c) : c, (y * w + x) * 4);
    },
    fill(c) { for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) this.set(x, y, c); },
    rect(x0, y0, rw, rh, c) { for (let y = y0; y < y0 + rh; y++) for (let x = x0; x < x0 + rw; x++) this.set(x, y, c); },
  };
}

let seed = 0x5eed;
const rnd = () => ((seed = (seed * 1103515245 + 12345) >>> 0) / 2 ** 32);

/** 3x3 dome rivet: lit top-left, dark lower-right. */
function rivet(im, cx, cy, ramp) {
  im.set(cx, cy - 1, ramp[3]);
  im.set(cx - 1, cy, ramp[3]);
  im.set(cx, cy, ramp[2]);
  im.set(cx - 1, cy - 1, ramp[4] ?? ramp[3]);
  im.set(cx + 1, cy, ramp[0]);
  im.set(cx, cy + 1, ramp[0]);
  im.set(cx + 1, cy + 1, OUTLINE);
  im.set(cx + 1, cy - 1, ramp[1]);
  im.set(cx - 1, cy + 1, ramp[1]);
}

/** Bevelled plate rectangle (outer seam + lit TL edge + dark BR edge). */
function plate(im, x0, y0, w, h, base = GUN[1], hi = GUN[2], lo = GUN[0]) {
  im.rect(x0, y0, w, h, base);
  im.rect(x0, y0, w, 1, OUTLINE);
  im.rect(x0, y0, 1, h, OUTLINE);
  im.rect(x0 + 1, y0 + 1, w - 1, 1, hi);
  im.rect(x0 + 1, y0 + 1, 1, h - 1, hi);
  im.rect(x0 + 1, y0 + h - 1, w - 1, 1, lo);
  im.rect(x0 + w - 1, y0 + 1, 1, h - 1, lo);
}

// ── bezel-plate.png: 128x128 tiling dark gunmetal cabinet armour panelling (4 staggered rows) ────────────
// Calm, grounded, non-repetitive surround that eliminates black voids while keeping the playfield focal.
function bezelPlate() {
  const W = 128, H = 128;
  const im = img(W, H);
  const darkBase = '#1c222e';
  const midHi = '#2c3546';
  const rows = [
    [[0, 0], [64, 0]],
    [[-32, 32], [32, 32], [96, 32]],
    [[0, 64], [64, 64]],
    [[-32, 96], [32, 96], [96, 96]],
  ];
  for (let r = 0; r < rows.length; r++) {
    for (const [px, py] of rows[r]) {
      const tmp = img(64, 32);
      plate(tmp, 0, 0, 64, 32, darkBase, midHi, GUN[0]);
      // Subtle recessed interior seam for industrial depth
      tmp.rect(8, 3, 48, 1, '#161b26');
      tmp.rect(8, 28, 48, 1, '#262f3e');
      for (const [rx, ry] of [[4, 4], [59, 4], [4, 27], [59, 27]]) {
        rivet(tmp, rx, ry, [GUN[0], GUN[1], GUN[2], GUN[3], GUN[3]]);
      }
      for (let y = 0; y < 32; y++) {
        for (let x = 0; x < 64; x++) {
          const s = (y * 64 + x) * 4;
          im.set(((px + x) % W + W) % W, py + y, Array.from(tmp.data.subarray(s, s + 4)));
        }
      }
    }
  }
  // Louvred cooling vent on plate (0, 0)
  for (let i = 0; i < 3; i++) {
    const y = 11 + i * 4;
    im.rect(18, y, 28, 1, OUTLINE);
    im.rect(18, y + 1, 28, 1, GUN[2]);
  }
  // Recessed service hatch on row 2 right (106, 40)
  im.rect(104, 40, 16, 16, GUN[1]);
  im.rect(104, 40, 16, 1, OUTLINE);
  im.rect(104, 40, 1, 16, OUTLINE);
  im.rect(104, 55, 16, 1, GUN[2]);
  im.rect(119, 40, 1, 16, GUN[2]);
  im.rect(110, 46, 4, 2, OUTLINE);
  im.rect(110, 48, 4, 1, GUN[3]);
  // Restrained stencilled brass serial placard (only ONCE per 128x128 tile so it never reads as wallpaper)
  im.rect(82, 76, 26, 8, BRASS[0]);
  im.rect(82, 76, 26, 1, BRASS[2]);
  im.rect(82, 76, 1, 8, BRASS[2]);
  im.rect(82, 83, 26, 1, OUTLINE);
  im.rect(107, 76, 1, 8, OUTLINE);
  for (const x of [86, 92, 98]) { im.rect(x, 78, 3, 4, OUTLINE); im.set(x + 1, 79, BRASS[2]); }
  // Twin structural rib plate on row 3 left (18, 72)
  for (let i = 0; i < 2; i++) {
    const y = 74 + i * 7;
    im.rect(16, y, 32, 3, GUN[1]);
    im.rect(16, y, 32, 1, GUN[2]);
    im.rect(16, y + 2, 32, 1, OUTLINE);
  }
  // Louvred vent on row 4 center (50, 107)
  for (let i = 0; i < 3; i++) {
    const y = 107 + i * 4;
    im.rect(50, y, 28, 1, OUTLINE);
    im.rect(50, y + 1, 28, 1, GUN[2]);
  }
  // Sparse deterministic surface wear (kept subtle on dark steel)
  const b = hex(darkBase);
  for (let i = 0; i < 90; i++) {
    const x = Math.floor(rnd() * W), y = Math.floor(rnd() * H);
    if (y % 32 < 4 || y % 32 > 27) continue;
    const d = im.data.subarray((y * W + x) * 4, (y * W + x) * 4 + 3);
    if (d[0] === b[0] && d[1] === b[1] && d[2] === b[2]) {
      im.set(x, y, rnd() < 0.55 ? GUN[1] : GUN[0]);
    }
  }
  return im;
}

// ── hazard.png: 16x16 desaturated diagonal weathered-brass/black hazard tape (p6: #18) ────────────────────
function hazard() {
  const im = img(16, 16);
  for (let y = 0; y < 16; y++) {
    for (let x = 0; x < 16; x++) {
      const t = (x + y) % 16;
      let c;
      if (t < 8) c = t === 0 ? HAZARD_STRIPE[2] : t === 7 ? HAZARD_STRIPE[0] : HAZARD_STRIPE[1];
      else c = t === 8 ? OUTLINE : GUN[0];
      im.set(x, y, c);
    }
  }
  return im;
}

// ── panel-frame.png: 12x12 nine-slice riveted HUD plate (slice 5) with brass trim + dark screen ──────────
function panelFrame() {
  const N = 12;
  const im = img(N, N);
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const dT = y, dL = x, dB = N - 1 - y, dR = N - 1 - x;
      const d = Math.min(dT, dL, dB, dR);
      const tl = (d === dT || d === dL) && !(d === dB || d === dR) ? true : (d === dB || d === dR) && !(d === dT || d === dL) ? false : x < y;
      let c;
      if (d === 0) c = OUTLINE;
      else if (d === 1) c = tl ? GUN[4] : GUN[0];
      else if (d === 2) c = tl ? GUN[3] : GUN[1];
      else if (d === 3) c = tl ? BRASS[2] : BRASS[3];
      else if (d === 4) c = OUTLINE;
      else c = '#120f0d';
      im.set(x, y, c);
    }
  }
  // Corner rivets on the metal band (d1..2), warm brass dome
  for (const [cx, cy] of [[2, 2], [N - 3, 2], [2, N - 3], [N - 3, N - 3]]) {
    im.set(cx, cy, BRASS[4]);
    im.set(cx + 1, cy, BRASS[2]);
    im.set(cx, cy + 1, BRASS[2]);
    im.set(cx + 1, cy + 1, BRASS[0]);
  }
  return im;
}

// ── plate-frame.png: 18x18 nine-slice (slice 7) heavy metal plate for modal cards: gunmetal face, 4 rivets ─
function plateFrame() {
  const N = 18;
  const im = img(N, N);
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const dT = y, dL = x, dB = N - 1 - y, dR = N - 1 - x;
      const d = Math.min(dT, dL, dB, dR);
      const tl = (d === dT || d === dL) && !(d === dB || d === dR) ? true : (d === dB || d === dR) && !(d === dT || d === dL) ? false : x < y;
      let c;
      if (d === 0) c = OUTLINE;
      else if (d === 1) c = tl ? GUN[4] : GUN[0];
      else if (d <= 5) c = d === 2 && tl ? GUN[3] : GUN[2];
      else if (d === 6) c = tl ? GUN[0] : GUN[3];
      else c = GUN[1];
      im.set(x, y, c);
    }
  }
  for (const [cx, cy] of [[3, 3], [N - 4, 3], [3, N - 4], [N - 4, N - 4]]) rivet(im, cx, cy, [GUN[0], GUN[1], BRASS[2], BRASS[3], BRASS[4]]);
  return im;
}

/** Mask-shaded sprite: top/left body edges lit, bottom/right edges dark, selective outline (dark on shadow side). */
function shadedIcon(rows, ramp, opts = {}) {
  const h = rows.length, w = rows[0].length;
  const W = w + 2, H = h + 2;
  const im = img(W, H);
  const at = (x, y) => y >= 0 && y < h && x >= 0 && x < w && rows[y][x] !== '.';
  for (let y = -1; y <= h; y++) {
    for (let x = -1; x <= w; x++) {
      const ch = at(x, y) ? rows[y][x] : null;
      if (ch === null) {
        const nb = at(x - 1, y) || at(x, y - 1) || at(x + 1, y) || at(x, y + 1);
        if (!nb) continue;
        const shadowSide = at(x - 1, y) || at(x, y - 1);
        im.set(x + 1, y + 1, shadowSide ? OUTLINE : ramp[0]);
        continue;
      }
      let c;
      if (ch === 'w') c = opts.canopy ?? CREAM[3];
      else if (ch === 'c') c = opts.canopyDark ?? CREAM[1];
      else if (ch === 'b') c = opts.band ?? ramp[1];
      else if (ch === 'h') c = opts.hi ?? ramp[ramp.length - 1];
      else {
        const litEdge = !at(x, y - 1) || !at(x - 1, y);
        const darkEdge = !at(x, y + 1) || !at(x + 1, y);
        c = litEdge && !darkEdge ? ramp[ramp.length - 1] : darkEdge && !litEdge ? ramp[1] : ramp[2];
        if (x > w / 2 && !litEdge) c = darkEdge ? ramp[1] : ramp[Math.max(1, ramp.length - 3)];
      }
      im.set(x + 1, y + 1, c);
    }
  }
  return im;
}

const FIGHTER = [
  '......h......',
  '.....hXh.....',
  '.....XwX.....',
  '.....XcX.....',
  '.hhhXXXXXhhh.',
  'hXXXXXXXXXXXh',
  'XXXXXXXXXXXXX',
  '.....XXX.....',
  '.....XXX.....',
  '...hhXXXhh...',
  '...XXXXXXX...',
  '......X......',
];
const SHIELD = [
  '...hhhh...',
  '.hhXXXXhh.',
  'hXXwwwwXXh',
  'hXXwXXcXXh',
  'hXXXXXXXXh',
  'hXXXXXXXXh',
  '.XXXXXXXX.',
  '.XXXXXXXX.',
  '..XXXXXX..',
  '...XXXX...',
];
const OFF = [GUN[0], GUN[0], GUN[1], GUN[2]];

/** 4x4 brass rivet head for corner decoration on fixed-geometry plates (Refit Bay, Flight Deck). */
function rivetPng() {
  const im = img(4, 4);
  im.set(1, 0, BRASS[3]); im.set(2, 0, BRASS[2]);
  im.set(0, 1, BRASS[3]); im.set(1, 1, BRASS[4]); im.set(2, 1, BRASS[3]); im.set(3, 1, BRASS[1]);
  im.set(0, 2, BRASS[2]); im.set(1, 2, BRASS[3]); im.set(2, 2, BRASS[1]); im.set(3, 2, OUTLINE);
  im.set(1, 3, BRASS[1]); im.set(2, 3, OUTLINE);
  return im;
}

/** Crisp 1-bit pixel UI glyphs (bezel buttons: F11 / Pause / Play) with drop shadow. */
function uiGlyph(rows, fg = CREAM[3], hi = '#fffaf0') {
  const h = rows.length, w = rows[0].length;
  const im = img(w + 1, h + 1);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (rows[y][x] === '#') im.set(x + 1, y + 1, OUTLINE);
    }
  }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (rows[y][x] === '#') im.set(x, y, y < 2 ? hi : fg);
    }
  }
  return im;
}

const GLYPH_FULLSCREEN = [
  '###.###',
  '#.....#',
  '#.....#',
  '.......',
  '#.....#',
  '#.....#',
  '###.###',
];
const GLYPH_PAUSE = [
  '.##.##.',
  '.##.##.',
  '.##.##.',
  '.##.##.',
  '.##.##.',
  '.##.##.',
  '.##.##.',
];
const GLYPH_PLAY = [
  '.#.....',
  '.###...',
  '.#####.',
  '.######',
  '.#####.',
  '.###...',
  '.#.....',
];

/** Extract a sprite from a committed v0.8 sprite pack (exact 1:1 pixels, tight-cropped to alpha > 0). */
function extractPackSprite(packName, spriteId, { desaturateOff = false } = {}) {
  const packDir = join(ROOT, 'assets/sprites', packName);
  const manifest = JSON.parse(readFileSync(join(packDir, 'manifest.json'), 'utf8'));
  const entry = manifest.sprites.find((s) => s.id === spriteId);
  if (!entry) throw new Error(`Missing sprite ${spriteId} in pack ${packName}`);
  const sheet = readPng(join(packDir, manifest.image));
  let minX = entry.w, maxX = -1, minY = entry.h, maxY = -1;
  for (let y = 0; y < entry.h; y++) {
    for (let x = 0; x < entry.w; x++) {
      const a = sheet.data[((entry.y + y) * sheet.width + (entry.x + x)) * 4 + 3];
      if (a > 0) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  const tw = maxX - minX + 1;
  const th = maxY - minY + 1;
  const out = img(tw, th);
  const gunDark = [hex(OUTLINE), hex(GUN[0]), hex(GUN[1]), hex(GUN[2])];
  for (let y = 0; y < th; y++) {
    for (let x = 0; x < tw; x++) {
      const si = ((entry.y + minY + y) * sheet.width + (entry.x + minX + x)) * 4;
      const r = sheet.data[si], g = sheet.data[si + 1], b = sheet.data[si + 2], a = sheet.data[si + 3];
      if (a === 0) continue;
      if (desaturateOff) {
        const lum = 0.299 * r + 0.587 * g + 0.114 * b;
        const c = lum < 30 ? gunDark[0] : lum < 95 ? gunDark[1] : lum < 175 ? gunDark[2] : gunDark[3];
        out.set(x, y, c);
      } else {
        out.set(x, y, [r, g, b, a]);
      }
    }
  }
  return out;
}

// ── p6 (#18): Cabinet Wing Filler Plates (144px wide, exact 1:1 --px integer scale) ──────────────────────
/** Draw a heavy bolted cabinet chassis panel with recessed inner frame and 4 corner rivets. */
function cabinetChassis(W, H) {
  const im = img(W, H);
  plate(im, 0, 0, W, H, '#1b212d', GUN[3], GUN[0]);
  // Inner bezel channel
  im.rect(2, 2, W - 4, H - 4, '#151a24');
  im.rect(2, 2, W - 4, 1, OUTLINE);
  im.rect(2, 2, 1, H - 4, OUTLINE);
  im.rect(2, H - 3, W - 4, 1, GUN[2]);
  im.rect(W - 3, 2, 1, H - 4, GUN[2]);
  // Brass corner rivets
  for (const [rx, ry] of [[5, 5], [W - 6, 5], [5, H - 6], [W - 6, H - 6]]) {
    rivet(im, rx, ry, [GUN[0], GUN[1], BRASS[2], BRASS[3], BRASS[4]]);
  }
  return im;
}

/** Draw a weathered muted hazard trim bar of width `w` and height `h` at (x0, y0). */
function hazardBar(im, x0, y0, w, h) {
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const t = (x + y) % 10;
      const c = t < 5 ? (t === 0 ? HAZARD_STRIPE[2] : t === 4 ? HAZARD_STRIPE[0] : HAZARD_STRIPE[1]) : (t === 5 ? OUTLINE : GUN[0]);
      im.set(x0 + x, y0 + y, c);
    }
  }
}

/** wing-emblem.png (144x56): Squadron mission-badge plate — brass winged shark-fin crest + twin louvers + serial plate. */
function wingEmblemPlate() {
  const W = 144, H = 56;
  const im = cabinetChassis(W, H);
  // Subtle left & right louvered cooling vents flanking the crest
  for (const vx of [11, W - 37]) {
    im.rect(vx, 12, 26, 32, '#10141d');
    im.rect(vx, 12, 26, 1, OUTLINE);
    im.rect(vx, 12, 1, 32, OUTLINE);
    im.rect(vx, 43, 26, 1, GUN[2]);
    im.rect(vx + 25, 12, 1, 32, GUN[2]);
    for (let i = 0; i < 6; i++) {
      const ly = 15 + i * 5;
      im.rect(vx + 3, ly, 20, 1, OUTLINE);
      im.rect(vx + 3, ly + 1, 20, 1, GUN[2]);
      im.rect(vx + 3, ly + 2, 20, 1, GUN[1]);
    }
  }
  // Center recessed octagonal/bevelled mission crest medallion (x 43..100, y 7..48)
  plate(im, 43, 7, 58, 42, '#121620', GUN[2], OUTLINE);
  im.rect(45, 9, 54, 38, '#0f121a');
  // Brass inner rim
  im.rect(46, 10, 52, 1, BRASS[2]);
  im.rect(46, 10, 1, 36, BRASS[2]);
  im.rect(46, 45, 52, 1, BRASS[0]);
  im.rect(97, 10, 1, 36, BRASS[0]);
  // Winged brass squadron emblem (symmetrical stepped wings + crimson dorsal fin + cream star)
  const cx = 72;
  // Horizontal wing feathers (4 tiers)
  const tiers = [
    [16, 22, BRASS[4], BRASS[3]],
    [19, 19, BRASS[3], BRASS[2]],
    [22, 15, BRASS[2], BRASS[1]],
    [25, 11, BRASS[1], BRASS[0]],
  ];
  for (const [ty, half, hi, lo] of tiers) {
    im.rect(cx - half, ty, half * 2, 1, hi);
    im.rect(cx - half + 1, ty + 1, half * 2 - 2, 1, lo);
    im.rect(cx - half + 1, ty + 2, half * 2 - 2, 1, OUTLINE);
  }
  // Heraldic tapered shield & crimson shark-fin centerpiece
  for (let sy = 0; sy < 21; sy++) {
    const inset = sy > 13 ? sy - 13 : 0;
    const hw = 8 - inset;
    if (hw <= 0) break;
    const y = 13 + sy;
    im.rect(cx - hw, y, hw * 2, 1, sy === 0 ? RED[3] : RED[1]);
    im.set(cx - hw, y, sy === 0 ? RED[4] : RED[2]);
    im.set(cx + hw - 1, y, RED[0]);
    if (sy === 20 || hw === 1) im.rect(cx - hw, y + 1, hw * 2, 1, OUTLINE);
  }
  im.rect(cx - 8, 12, 16, 1, OUTLINE);
  // Shark fin diagonal sweep inside shield (with twin cream livery stripes)
  for (let dy = 0; dy < 11; dy++) {
    const fw = Math.max(2, Math.floor(dy * 0.85));
    const fx = cx - 4 + Math.floor((10 - dy) * 0.35);
    im.rect(fx, 16 + dy, fw, 1, dy < 4 ? RED[4] : RED[3]);
    if (dy === 5 || dy === 7) im.rect(fx + 1, 16 + dy, Math.max(1, fw - 1), 1, CREAM[3]);
  }
  // Brass star crest at top of shield
  im.rect(cx - 1, 13, 2, 2, BRASS[4]);
  im.set(cx - 2, 14, BRASS[3]);
  im.set(cx + 2, 14, BRASS[3]);
  // Stamped brass serial nameplate at bottom of medallion
  im.rect(52, 38, 40, 6, BRASS[0]);
  im.rect(52, 38, 40, 1, BRASS[2]);
  im.rect(52, 43, 40, 1, OUTLINE);
  for (let i = 0; i < 6; i++) {
    im.rect(56 + i * 5, 40, 3, 2, i === 2 ? RED[3] : BRASS[3]);
  }
  // Top & bottom subtle muted hazard corner tabs
  hazardBar(im, 11, 5, 24, 4);
  hazardBar(im, W - 35, 5, 24, 4);
  im.rect(11, 9, 24, 1, OUTLINE);
  im.rect(W - 35, 9, 24, 1, OUTLINE);
  return im;
}

/** wing-speaker.png (144x52): Recessed arcade cabinet audio speaker grille with perforated mesh & bolted frame. */
function wingSpeakerPlate() {
  const W = 144, H = 52;
  const im = cabinetChassis(W, H);
  // Deep recessed speaker housing
  im.rect(10, 8, W - 20, H - 16, '#0d1018');
  im.rect(10, 8, W - 20, 1, OUTLINE);
  im.rect(10, 8, 1, H - 16, OUTLINE);
  im.rect(10, H - 9, W - 20, 1, GUN[3]);
  im.rect(W - 11, 8, 1, H - 16, GUN[3]);
  // Inner grille steel plate
  im.rect(12, 10, W - 24, H - 20, '#181e2a');
  // Subtle recessed speaker cone ring shadows (twin stereo drivers)
  for (const cx of [44, 100]) {
    const cy = 26;
    for (let y = 12; y < H - 12; y++) {
      for (let x = 14; x < W - 14; x++) {
        const d = Math.hypot(x - cx, y - cy);
        if (d < 13 && d > 11) im.set(x, y, '#11151e');
        else if (d < 5) im.set(x, y, '#141924');
      }
    }
  }
  // Crisp staggered acoustic perforation dots (arcade speaker grille pattern)
  for (let y = 13; y <= H - 14; y += 3) {
    const shift = ((y - 13) / 3) % 2 === 0 ? 0 : 2;
    for (let x = 15 + shift; x <= W - 16; x += 4) {
      im.rect(x, y, 2, 2, OUTLINE);
      im.set(x + 1, y + 1, GUN[0]);
      im.set(x, y + 2, GUN[2]);
    }
  }
  // Center vertical divider rib with tiny brass audio badge
  plate(im, 68, 10, 8, H - 20, GUN[1], GUN[3], GUN[0]);
  im.rect(70, 22, 4, 8, BRASS[1]);
  im.rect(70, 22, 4, 1, BRASS[3]);
  im.rect(71, 24, 2, 4, BRASS[4]);
  // Subtle top/bottom mounting screws
  for (const sx of [24, W - 25]) {
    im.set(sx, 5, GUN[3]); im.set(sx + 1, 5, OUTLINE);
    im.set(sx, H - 6, GUN[3]); im.set(sx + 1, H - 6, OUTLINE);
  }
  return im;
}

/** wing-avionics.png (144x58): Right-wing cabinet cooling vents, bolted inspection hatch, and analog gauges. */
function wingAvionicsPlate() {
  const W = 144, H = 58;
  const im = cabinetChassis(W, H);
  // Left section: recessed dual analog dial cluster (x 10..66, y 9..48)
  plate(im, 10, 9, 56, 40, '#121620', GUN[2], OUTLINE);
  for (const [cx, cy, needleDx, needleDy, accent] of [[25, 29, 5, -5, EMERALD[3]], [51, 29, -4, -6, BRASS[4]]]) {
    for (let dy = -11; dy <= 11; dy++) {
      for (let dx = -11; dx <= 11; dx++) {
        const d = Math.hypot(dx, dy);
        if (d <= 11 && d > 9.5) im.set(cx + dx, cy + dy, OUTLINE);
        else if (d <= 9.5 && d > 8.2) im.set(cx + dx, cy + dy, dx + dy < 0 ? BRASS[3] : BRASS[1]);
        else if (d <= 8.2) im.set(cx + dx, cy + dy, '#0a0d14');
      }
    }
    // Scale ticks around upper arc
    for (let a = -2.4; a <= -0.7; a += 0.42) {
      im.set(cx + Math.round(Math.cos(a) * 6.5), cy + Math.round(Math.sin(a) * 6.5), a > -1.2 ? RED[3] : GUN[4]);
    }
    // Needle
    for (let t = 0; t <= 6; t++) {
      im.set(cx + Math.round((needleDx * t) / 6), cy + Math.round((needleDy * t) / 6), accent);
    }
    im.rect(cx - 1, cy - 1, 2, 2, BRASS[3]);
  }
  // Right section: heavy louvered exhaust vent + bolted service latch (x 71..134, y 9..48)
  plate(im, 71, 9, 63, 24, '#141822', GUN[2], OUTLINE);
  for (let i = 0; i < 4; i++) {
    const ly = 13 + i * 5;
    im.rect(76, ly, 53, 1, OUTLINE);
    im.rect(76, ly + 1, 53, 1, GUN[2]);
    im.rect(76, ly + 2, 53, 1, GUN[1]);
  }
  // Lower right: bolted brass-trimmed serial / maintenance plate
  plate(im, 71, 36, 63, 13, '#181e2a', GUN[3], GUN[0]);
  hazardBar(im, 74, 39, 14, 7);
  im.rect(88, 39, 1, 7, OUTLINE);
  // Stamped placard bars + twin recessed status LEDs
  im.rect(92, 40, 22, 2, BRASS[2]);
  im.rect(92, 44, 16, 2, GUN[3]);
  // Status LEDs (emerald + amber)
  im.rect(119, 40, 4, 4, OUTLINE);
  im.rect(120, 41, 2, 2, EMERALD[3]);
  im.set(120, 41, EMERALD[4]);
  im.rect(126, 40, 4, 4, OUTLINE);
  im.rect(127, 41, 2, 2, BRASS[3]);
  im.set(127, 41, BRASS[4]);
  return im;
}

// ── p6 (§5 item 5): 16x16 Refit Bay Overhaul & Module pixel icons ─────────────────────────────────────────
/** Render a 14x14 legend-mapped sprite onto a 16x16 canvas with 1px selective #0b0d1a shadow outline. */
function icon16(rows, map) {
  const h = rows.length, w = rows[0].length;
  const ox = Math.floor((16 - w) / 2);
  const oy = Math.floor((16 - h) / 2);
  const im = img(16, 16);
  const at = (x, y) => y >= 0 && y < h && x >= 0 && x < w && rows[y][x] !== '.';
  for (let y = -1; y <= h; y++) {
    for (let x = -1; x <= w; x++) {
      if (at(x, y)) continue;
      if (at(x - 1, y) || at(x, y - 1) || at(x + 1, y) || at(x, y + 1)) {
        im.set(ox + x, oy + y, OUTLINE);
      }
    }
  }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const ch = rows[y][x];
      if (ch !== '.' && map[ch]) im.set(ox + x, oy + y, map[ch]);
    }
  }
  return im;
}

const REFIT_ICONS = {
  // Overhaul primitives
  'refit-fuse.png': icon16([
    '......ww......',
    '.....wYYw.....',
    '..y..YooY..y..',
    '...Y.orRo.Y...',
    '....oRRRRo....',
    '..ssorWWross..',
    '.sSSoWWWWoSSs.',
    '.sSSoWYYWoSSs.',
    '..ssorYYross..',
    '....oRRRRo....',
    '...Y.orRo.Y...',
    '..y..YooY..y..',
    '.....sSSs.....',
    '......ss......',
  ], { w: '#fffaf0', W: YEL[2], Y: YEL[1], y: YEL[0], o: ORANGE[3], r: ORANGE[2], R: RED[3], s: GUN[2], S: GUN[4] }),

  'refit-anchor.png': icon16([
    '......cc......',
    '....ccCCcc....',
    '...c..CC..c...',
    '......ss......',
    '....sSCCS.....',
    '...sSCWWCS....',
    '..ccSCWWCScc..',
    '....sSCCS.....',
    '.....sSSs.....',
    '....sSssSs....',
    '...sSbBBbSs...',
    '..sSbbBBbbSs..',
    '..ssbBBBBbss..',
    '....ssssss....',
  ], { c: CYAN[1], C: CYAN[2], W: CYAN[3], s: GUN[1], S: GUN[3], b: BRASS[1], B: BRASS[3] }),

  'refit-orbit.png': icon16([
    '....bbBB......',
    '..bb....bb....',
    '.b..cc....b...',
    '.b.cCCc...b...',
    'b..cWWc....b..',
    'b...cc..SS.b..',
    'b......SWWSb..',
    'b......SGGSb..',
    'b.......SS.b..',
    '.b........b...',
    '.b....cc..b...',
    '..bb.cCCc.b...',
    '....bcWWcb....',
    '......cc......',
  ], { b: BRASS[2], B: BRASS[4], c: CYAN[1], C: CYAN[2], W: CYAN[3], S: GUN[3], G: GUN[2] }),

  'refit-tune.png': icon16([
    '.....sSSs.....',
    '....sSbbSs....',
    '..cc.sSSs.cc..',
    '.cCC..ss..CCc.',
    '.c..bbBBbb..c.',
    '....bBWWBb....',
    '....bBYYBb....',
    '.c..bbBBbb..c.',
    '.cCC..ss..CCc.',
    '..cc.sSSs.cc..',
    '....sSbbSs....',
    '.....sSSs.....',
  ], { c: CYAN[1], C: CYAN[2], s: GUN[2], S: GUN[4], b: BRASS[1], B: BRASS[3], Y: YEL[1], W: '#fffaf0' }),

  'refit-capstone.png': icon16([
    '......WW......',
    '.....WYYW.....',
    '.....YWWY.....',
    '....YYWWYY....',
    'WWYYYYWWYYYYWW',
    '.WYYBBWWBBYYW.',
    '..YYBWWWWBYY..',
    '...YBBWWBBY...',
    '...YBBYYBBY...',
    '..YBBY..YBBY..',
    '..YB......BY..',
  ], { W: '#fffaf0', Y: YEL[2], B: BRASS[3] }),

  // Module categories
  'refit-cat-aegis.png': icon16([
    '....cccccc....',
    '..ccCCCCCCcc..',
    '.cCCWWWWWWCCc.',
    '.cCWWCCCCWWCc.',
    '.cCWCCccCCWCc.',
    '.cCWCCccCCWCc.',
    '.cCWWCCCCWWCc.',
    '..cCWWWWWWCc..',
    '..cCCCCCCCCc..',
    '...cCCccCCc...',
    '....cCccCc....',
    '.....cccc.....',
    '......cc......',
  ], { c: TEAL[1], C: CYAN[2], W: CYAN[3] }),

  'refit-cat-thrusters.png': icon16([
    '.....sSSs.....',
    '....sSWWSs....',
    '...sSWGGWSs...',
    '...sSGGGGSs...',
    '..ssSGGGGSss..',
    '..sSSGGGGSSs..',
    '..sSSssssSSs..',
    '...ssYYYYss...',
    '....oYWWYo....',
    '...ooYWWYoo...',
    '...o.YWWY.o...',
    '.....oYYo.....',
    '......oo......',
  ], { s: GUN[1], S: GUN[3], G: GUN[2], W: '#fffaf0', Y: YEL[1], o: ORANGE[3] }),

  'refit-cat-ordnance.png': icon16([
    '...rr....rr...',
    '..rRRr..rRRr..',
    '..rRWr..rRWr..',
    '..rRRr..rRRr..',
    '..sSSs..sSSs..',
    '..sSWs..sSWs..',
    '..sSSs..sSSs..',
    '.bsSSsbbSSssb.',
    '.bBSSSSSSSSBb.',
    '..sSSs..sSSs..',
    '..sYYs..sYYs..',
    '...oo....oo...',
  ], { r: RED[1], R: RED[3], W: '#fffaf0', s: GUN[1], S: GUN[3], b: BRASS[1], B: BRASS[3], Y: YEL[1], o: ORANGE[3] }),

  'refit-cat-cap_graze.png': icon16([
    '.......ee.....',
    '......eEEe....',
    '.....eEWEe....',
    '....eEWEEe....',
    '...eEWEee.....',
    '..eEWEeeeee...',
    '..eEWWWWWEe...',
    '.....eeEWEe...',
    '......eEWEe...',
    '.....eEWEEe...',
    '....eEWEee....',
    '...eEEEe......',
    '...eee........',
  ], { e: EMERALD[1], E: EMERALD[3], W: EMERALD[4] }),

  'refit-cat-utility.png': icon16([
    '.....sSSs.....',
    '..ss.sSSs.ss..',
    '.sSSssSSssSSs.',
    '..sSSBBBBSSs..',
    '...sBWWWWBs...',
    '.ssSBWggWBSss.',
    '.sSSBWggWBSSs.',
    '.ssSBWggWBSss.',
    '...sBWWWWBs...',
    '..sSSBBBBSSs..',
    '.sSSssSSssSSs.',
    '..ss.sSSs.ss..',
    '.....sSSs.....',
  ], { s: GUN[1], S: GUN[3], g: GUN[0], B: BRASS[2], W: BRASS[4] }),
};

const files = {
  'bezel-plate.png': bezelPlate(),
  'hazard.png': hazard(),
  'panel-frame.png': panelFrame(),
  'plate-frame.png': plateFrame(),
  'life-p1.png': shadedIcon(FIGHTER, [RED[0], RED[1], RED[2], RED[3], '#ffb89c'], { canopy: '#fffaf0', canopyDark: CREAM[2], hi: '#ffd0b8' }),
  // p6 (#13): P2 life pip matches new White / Pale Steel + Cyan trim livery
  'life-p2.png': shadedIcon(FIGHTER, [TEAL[0], TEAL[2], NSTEEL[3], NSTEEL[4], CYAN[2]], { canopy: CYAN[3], canopyDark: CYAN[1], hi: CYAN[2] }),
  'life-off.png': shadedIcon(FIGHTER, OFF, { canopy: GUN[2], canopyDark: GUN[1], hi: GUN[2] }),
  'shield-on.png': shadedIcon(SHIELD, [BRASS[0], BRASS[1], BRASS[3], BRASS[4], '#fff8d4'], { canopy: '#fffaf0', canopyDark: BRASS[2], hi: '#fff4c0' }),
  'shield-off.png': shadedIcon(SHIELD, OFF, { canopy: GUN[2], canopyDark: GUN[1], hi: GUN[2] }),
  'rivet.png': rivetPng(),
  'glyph-fullscreen.png': uiGlyph(GLYPH_FULLSCREEN),
  'glyph-pause.png': uiGlyph(GLYPH_PAUSE),
  'glyph-play.png': uiGlyph(GLYPH_PLAY),
  // p6 (#18): HUD wing filler cabinet plates
  'wing-emblem.png': wingEmblemPlate(),
  'wing-speaker.png': wingSpeakerPlate(),
  'wing-avionics.png': wingAvionicsPlate(),
  // p6 (§5.5): Refit Bay Overhaul & Module 16x16 pixel icons
  ...REFIT_ICONS,
  // Direct 1:1 sprite-pack icons from assets/sprites/s2-small/sheet.png
  'bomb.png': extractPackSprite('s2-small', 'v8s_pickup_bomb_0'),
  'bomb-off.png': extractPackSprite('s2-small', 'v8s_pickup_bomb_0', { desaturateOff: true }),
  'icon-power.png': extractPackSprite('s2-small', 'v8s_pickup_power_0'),
  'icon-1up.png': extractPackSprite('s2-small', 'v8s_pickup_1up_0'),
  'icon-1up-off.png': extractPackSprite('s2-small', 'v8s_pickup_1up_0', { desaturateOff: true }),
  'icon-medal.png': extractPackSprite('s2-small', 'v8s_pickup_medal_0'),
  'icon-overhaul.png': extractPackSprite('s2-small', 'v8s_pickup_blueprint_0'),
  'icon-module.png': extractPackSprite('s2-small', 'v8s_pickup_salvage_0'),
  'icon-fragment.png': extractPackSprite('s2-small', 'v8s_pickup_fragment_0'),
};

for (const [name, im] of Object.entries(files)) {
  writePng(join(OUT, name), im);
  console.log(`assets/ui/${name} ${im.width}x${im.height}`);
}
