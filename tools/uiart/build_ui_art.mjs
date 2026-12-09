// Fire Sharker v0.8 (task h1) — code-generated arcade-cabinet UI art for `?v8art=1` (assets/ui/*.png).
//
// Everything is drawn at 1 art px and scaled by CSS with `image-rendering: pixelated`, so the bezel shares the
// playfield's pixel grid (2 CSS px at 720p, 3 CSS px at 1080p). Colours come from assets/palettes/units.json
// ramps (crane_gunmetal, brass_bronze, livery_red, livery_ochre, canvas_cream, marking_yellow) + the shared
// #0b0d1a outline. One key light top-left: lit bevels on top/left edges, dark faces + outline lower-right.
//
//   node tools/uiart/build_ui_art.mjs        (deterministic; rewrites assets/ui/*.png)
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { writePng } from '../gfx/png.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../..');
const OUT = join(ROOT, 'assets/ui');
const P = JSON.parse(readFileSync(join(ROOT, 'assets/palettes/units.json'), 'utf8'));
const OUTLINE = P.shared.outline;
const GUN = P.crane_gunmetal; // 0 darkest .. 4 lightest
const BRASS = P.brass_bronze;
const RED = P.livery_red;
const OCHRE = P.livery_ochre;
const CREAM = P.canvas_cream;
const YEL = P.marking_yellow;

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
function plate(im, x0, y0, w, h, base = GUN[1]) {
  im.rect(x0, y0, w, h, base);
  im.rect(x0, y0, w, 1, OUTLINE);
  im.rect(x0, y0, 1, h, OUTLINE);
  im.rect(x0 + 1, y0 + 1, w - 1, 1, GUN[2]);
  im.rect(x0 + 1, y0 + 1, 1, h - 1, GUN[2]);
  im.rect(x0 + 1, y0 + h - 1, w - 1, 1, GUN[0]);
  im.rect(x0 + w - 1, y0 + 1, 1, h - 1, GUN[0]);
}

// ── bezel-plate.png: 128x64 tiling gunmetal cabinet panelling (64x32 plates, brick-staggered) ───────────
function bezelPlate() {
  const W = 128, H = 64;
  const im = img(W, H);
  const plates = [[0, 0], [64, 0], [-32, 32], [32, 32], [96, 32]];
  for (const [px, py] of plates) {
    // draw with wrap so the staggered row tiles seamlessly
    const tmp = img(64, 32);
    plate(tmp, 0, 0, 64, 32);
    for (const [rx, ry] of [[4, 4], [59, 4], [4, 27], [59, 27]]) rivet(tmp, rx, ry, GUN);
    for (let y = 0; y < 32; y++) {
      for (let x = 0; x < 64; x++) {
        const s = (y * 64 + x) * 4;
        im.set(((px + x) % W + W) % W, py + y, Array.from(tmp.data.subarray(s, s + 4)));
      }
    }
  }
  // vent slots on the first plate: slit top edge in shadow, lower lip lit.
  for (let i = 0; i < 3; i++) {
    const y = 11 + i * 4;
    im.rect(20, y, 24, 1, OUTLINE);
    im.rect(20, y + 1, 24, 1, GUN[2]);
  }
  // recessed hatch on the right lower plate (reversed bevel).
  im.rect(108, 40, 14, 16, GUN[1]);
  im.rect(108, 40, 14, 1, GUN[0]);
  im.rect(108, 40, 1, 16, GUN[0]);
  im.rect(108, 55, 14, 1, GUN[3]);
  im.rect(121, 40, 1, 16, GUN[3]);
  im.rect(113, 46, 4, 2, OUTLINE);
  im.rect(113, 48, 4, 1, GUN[3]);
  // stencilled brass number plate on the top-right plate
  im.rect(84, 12, 24, 8, BRASS[1]);
  im.rect(84, 12, 24, 1, BRASS[3]);
  im.rect(84, 12, 1, 8, BRASS[3]);
  im.rect(84, 19, 24, 1, OUTLINE);
  im.rect(107, 12, 1, 8, OUTLINE);
  for (const x of [88, 94, 100]) { im.rect(x, 14, 3, 4, BRASS[0]); im.set(x + 1, 15, BRASS[2]); }
  // sparse wear (deterministic), never on seams or rivets
  for (let i = 0; i < 60; i++) {
    const x = Math.floor(rnd() * W), y = Math.floor(rnd() * H);
    if (y % 32 < 3 || y % 32 > 28) continue;
    const d = im.data.subarray((y * W + x) * 4, (y * W + x) * 4 + 3);
    const b = hex(GUN[1]);
    if (d[0] === b[0] && d[1] === b[1] && d[2] === b[2]) im.set(x, y, rnd() < 0.6 ? P.citadel_iron[2] : GUN[0]);
  }
  return im;
}

// ── hazard.png: 16x16 diagonal yellow/black hazard tape (tiles both ways) ─────────────────────────────────
function hazard() {
  const im = img(16, 16);
  for (let y = 0; y < 16; y++) {
    for (let x = 0; x < 16; x++) {
      const t = (x + y) % 16;
      let c;
      if (t < 8) c = t === 0 ? YEL[2] : t === 7 ? YEL[0] : YEL[1];
      else c = t === 8 ? OUTLINE : GUN[0];
      im.set(x, y, c);
    }
  }
  return im;
}

// ── panel-frame.png: 12x12 nine-slice riveted HUD plate (slice 5) with brass trim + dark screen ──────────
function panelFrame() {
  const N = 12, S = 5;
  const im = img(N, N);
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const dT = y, dL = x, dB = N - 1 - y, dR = N - 1 - x;
      const d = Math.min(dT, dL, dB, dR);
      const tl = (d === dT || d === dL) && !(d === dB || d === dR) ? true : (d === dB || d === dR) && !(d === dT || d === dL) ? false : x < y ? true : false;
      let c;
      if (d === 0) c = OUTLINE;
      else if (d === 1) c = tl ? GUN[4] : GUN[0];
      else if (d === 2) c = tl ? GUN[3] : GUN[1];
      else if (d === 3) c = tl ? BRASS[1] : BRASS[3];
      else if (d === 4) c = OUTLINE;
      else c = '#120f0d';
      im.set(x, y, c);
    }
  }
  // corner rivets sit on the metal band (d1..2), brass dome
  for (const [cx, cy] of [[2, 2], [N - 3, 2], [2, N - 3], [N - 3, N - 3]]) {
    im.set(cx, cy, BRASS[4]);
    im.set(cx + 1, cy, BRASS[2]);
    im.set(cx, cy + 1, BRASS[2]);
    im.set(cx + 1, cy + 1, BRASS[0]);
  }
  void S;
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
  for (const [cx, cy] of [[3, 3], [N - 4, 3], [3, N - 4], [N - 4, N - 4]]) rivet(im, cx, cy, [GUN[0], GUN[1], GUN[3], GUN[4], CREAM[3]]);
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
        // outside pixel next to body: shadow side (body up/left of it) -> hard outline; lit side -> darkest ramp
        const shadowSide = at(x - 1, y) || at(x, y - 1);
        im.set(x + 1, y + 1, shadowSide ? OUTLINE : ramp[0]);
        continue;
      }
      let c;
      if (ch === 'w') c = opts.canopy ?? CREAM[3];
      else if (ch === 'c') c = opts.canopyDark ?? CREAM[1];
      else if (ch === 'b') c = opts.band ?? ramp[1];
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
  '......X......',
  '.....XXX.....',
  '.....XwX.....',
  '.....XcX.....',
  '.XXXXXXXXXXX.',
  'XXXXXXXXXXXXX',
  'XXXXXXXXXXXXX',
  '.....XXX.....',
  '.....XXX.....',
  '...XXXXXXX...',
  '...XXXXXXX...',
  '......X......',
];
const BOMB = [
  '..XXX..',
  '.XXXXX.',
  '.bbbbb.',
  '.XXXXX.',
  '.XXXXX.',
  '.XXXXX.',
  '.XXXXX.',
  '..XXX..',
  '..XXX..',
  '.XXXXX.',
  'X.XXX.X',
  'XX...XX',
];
const OFF = [GUN[0], GUN[0], GUN[1], GUN[2]];

/** 4x4 brass rivet head for corner decoration on fixed-geometry plates (Refit Bay, tiles). */
function rivetPng() {
  const im = img(4, 4);
  im.set(1, 0, BRASS[3]); im.set(2, 0, BRASS[2]);
  im.set(0, 1, BRASS[3]); im.set(1, 1, BRASS[4]); im.set(2, 1, BRASS[3]); im.set(3, 1, BRASS[1]);
  im.set(0, 2, BRASS[2]); im.set(1, 2, BRASS[3]); im.set(2, 2, BRASS[1]); im.set(3, 2, OUTLINE);
  im.set(1, 3, BRASS[1]); im.set(2, 3, OUTLINE);
  return im;
}

const files = {
  'bezel-plate.png': bezelPlate(),
  'hazard.png': hazard(),
  'panel-frame.png': panelFrame(),
  'plate-frame.png': plateFrame(),
  'life-p1.png': shadedIcon(FIGHTER, RED, { canopy: CREAM[3], canopyDark: P.glass?.[1] ?? CREAM[1] }),
  'life-p2.png': shadedIcon(FIGHTER, OCHRE, { canopy: CREAM[3], canopyDark: P.glass?.[1] ?? CREAM[1] }),
  'life-off.png': shadedIcon(FIGHTER, OFF, { canopy: GUN[2], canopyDark: GUN[1] }),
  'rivet.png': rivetPng(),
  'bomb.png': shadedIcon(BOMB, BRASS, { band: RED[2] }),
  'bomb-off.png': shadedIcon(BOMB, OFF, { band: GUN[1] }),
};
for (const [name, im] of Object.entries(files)) {
  writePng(join(OUT, name), im);
  console.log(`assets/ui/${name} ${im.width}x${im.height}`);
}
