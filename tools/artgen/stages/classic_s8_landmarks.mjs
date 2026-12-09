#!/usr/bin/env node
// Classic Stage 8 (Reef Armada) decorative landmark pack (task a2): ids v8p_lm_s8_*, schema-v1 manifest + PNG.
//   node tools/artgen/stages/classic_s8_landmarks.mjs [--preview <dir>]
// Writes assets/sprites/classic_s8-landmarks/{manifest.json,landmarks.png}. Pure deterministic Node ESM.
//
// Eight open-ocean & sea-fort set-pieces on the classic_s8 palette (<= 16 opaque colours per sprite, zero bullet-band
// or hazard-yellow pixels, top-left 45-deg key light, selective #0b0d1a shadow-side outline, baked foam rings at the
// waterline, unified #0b0d1a alpha-150 hard cast shadow to the lower-right):
//   sea_fort, oil_platform, lighthouse_stack, sea_stacks, shipwreck, buoy_cluster, beacon_tower, caisson_wreck
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { encodePng, scaleNearest, writePng } from '../../gfx/png.mjs';
import { hash } from '../../tilegen/stage/lattice.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const OUT = join(ROOT, 'assets/sprites/classic_s8-landmarks');
const P = JSON.parse(readFileSync(join(ROOT, 'assets/palettes/classic_s8.json'), 'utf8'));

const K = P.shared.black;
const [, , K0, K1, K2, K3, C0, C1, C2, C3, C4, C5, W0, W1, W2] = P.ground;
const F0 = P.sea[18], F1 = P.sea[19];
const { red: RED, rust: RUST, teal: TEAL } = P.structures;
const SHADOW_ALPHA = 150;

const hexToRgb = (hex) => {
  const v = parseInt(hex.slice(1, 7), 16);
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
};

const canvas = (w, h) => ({ width: w, height: h, data: new Uint8Array(w * h * 4) });
const inside = (im, x, y) => x >= 0 && y >= 0 && x < im.width && y < im.height;
function put(im, x, y, hex, a = 255) {
  x = Math.round(x); y = Math.round(y);
  if (!inside(im, x, y)) return;
  const [r, g, b] = hexToRgb(hex);
  im.data.set([r, g, b, a], (y * im.width + x) * 4);
}
const alphaAt = (im, x, y) => (inside(im, x, y) ? im.data[(y * im.width + x) * 4 + 3] : 0);
function shade(im, x, y) {
  x = Math.round(x); y = Math.round(y);
  if (inside(im, x, y) && alphaAt(im, x, y) === 0) put(im, x, y, K, SHADOW_ALPHA);
}
const mask = (w, h) => ({ w, h, m: new Uint8Array(w * h) });
const mget = (M, x, y) => (x >= 0 && y >= 0 && x < M.w && y < M.h ? M.m[y * M.w + x] : 0);
const mset = (M, x, y, v = 1) => { if (x >= 0 && y >= 0 && x < M.w && y < M.h) M.m[y * M.w + x] = v; };

function blob(M, cx, cy, r, salt, lumps = 7, amp = 0.28) {
  for (let y = Math.floor(cy - r - 4); y <= cy + r + 4; y++) {
    for (let x = Math.floor(cx - r - 4); x <= cx + r + 4; x++) {
      const ang = Math.atan2(y + 0.5 - cy, x + 0.5 - cx);
      let rr = r;
      for (let k = 1; k <= 3; k++) {
        rr += r * amp * (hash(k, salt, 7) - 0.5) * Math.cos(ang * (k + 1) + hash(k, salt, 9) * 6.28) * (lumps / 7);
      }
      if (Math.hypot(x + 0.5 - cx, y + 0.5 - cy) < rr) mset(M, x, y);
    }
  }
}

function line(im, x1, y1, x2, y2, hex, a = 255) {
  const n = Math.max(1, Math.round(Math.max(Math.abs(x2 - x1), Math.abs(y2 - y1))));
  for (let i = 0; i <= n; i++) put(im, x1 + ((x2 - x1) * i) / n, y1 + ((y2 - y1) * i) / n, hex, a);
}

/** Crisp scalloped surf foam collar around a waterline footprint. */
function foamRing(im, foot, salt) {
  for (let y = 0; y < im.height; y++) {
    for (let x = 0; x < im.width; x++) {
      if (mget(foot, x, y)) continue;
      let d = 9;
      for (let dy = -3; dy <= 3; dy++) {
        for (let dx = -3; dx <= 3; dx++) {
          if (mget(foot, x + dx, y + dy)) d = Math.min(d, Math.hypot(dx, dy));
        }
      }
      const bulge = hash(x >> 2, y >> 2, salt) < 0.45 ? 1 : 0;
      if (d <= 1.05 + bulge * 0.45) put(im, x, y, F1);
      else if (d <= 2.1 + bulge * 0.85) put(im, x, y, F0);
      else if (bulge && d <= 3.1 && ((x + y) & 1) === 0) put(im, x, y, F0);
    }
  }
}

/** Cast a 45-deg lower-right shadow of height `h` from footprint `foot` onto empty pixels. */
function castShadow(im, foot, h) {
  for (let y = 0; y < foot.h; y++) {
    for (let x = 0; x < foot.w; x++) {
      if (mget(foot, x, y)) for (let k = 1; k <= h; k++) shade(im, x + k, y + k);
    }
  }
}

/** Cast a solid 45-deg lower-right band shadow from (x0, y0) of length `len` and half-width `hw`. */
function castTowerShadow(im, x0, y0, len, hw) {
  for (let s = 1; s <= len; s++) {
    for (let w = -hw; w <= hw; w++) {
      shade(im, x0 + s + w, y0 + s - w);
      shade(im, x0 + s + w + 1, y0 + s - w);
    }
  }
}

/** Oblique basalt sea-rock mass with sheer dark fractured cliffs and sunlit slate top rim. */
function drawRock(im, top, h, salt) {
  const foot = mask(top.w, top.h);
  for (let y = 0; y < top.h; y++) for (let x = 0; x < top.w; x++) if (mget(top, x, y)) for (let k = 0; k <= h; k++) mset(foot, x, y + k);
  for (let y = 0; y < top.h; y++) {
    for (let x = 0; x < top.w; x++) {
      if (!mget(foot, x, y) || mget(top, x, y)) continue;
      const bottom = !mget(foot, x, y + 1);
      const rightEdge = !mget(foot, x + 1, y);
      const leftLit = !mget(foot, x - 1, y) || !mget(foot, x - 2, y);
      const fiss = hash((x + y) >> 1, salt, 5) < 0.28 && hash(x, y, salt + 6) < 0.65;
      put(im, x, y, bottom || rightEdge ? K : leftLit ? K2 : fiss ? K0 : K1);
    }
  }
  for (let y = 0; y < top.h; y++) {
    for (let x = 0; x < top.w; x++) {
      if (!mget(top, x, y)) continue;
      const ul = !mget(top, x - 1, y) || !mget(top, x, y - 1) || !mget(top, x - 1, y - 1);
      const dr = !mget(top, x + 1, y) || !mget(top, x, y + 1) || !mget(top, x + 1, y + 1);
      const ul2 = !mget(top, x - 2, y - 2) || !mget(top, x - 2, y) || !mget(top, x, y - 2);
      const ridge = hash(x >> 2, y >> 2, salt + 3) < 0.14 && !ul2;
      put(im, x, y, ul ? K3 : dr ? K1 : ridge ? K1 : ul2 ? K3 : K2);
    }
  }
  return foot;
}

/** Raised bevelled concrete/steel block with side wall `h` px tall and sunlit NW rim. */
function drawBox(im, x0, y0, w, h, wallH, { top = C2, lit = C4, hi = C5, mid = C3, dark = C1, wall = C0, seam = C0 }) {
  // south wall
  for (let y = y0 + h; y < y0 + h + wallH; y++) {
    for (let x = x0; x < x0 + w; x++) {
      const bot = y === y0 + h + wallH - 1;
      const right = x === x0 + w - 1;
      const left = x === x0;
      put(im, x, y, bot || right ? K : left ? dark : (x - x0) % 6 === 0 ? K : wall);
    }
  }
  // top face
  for (let y = y0; y < y0 + h; y++) {
    for (let x = x0; x < x0 + w; x++) {
      const n = y === y0, s = y === y0 + h - 1, we = x === x0, ea = x === x0 + w - 1;
      let c = top;
      if (n && we) c = hi;
      else if (n || we) c = lit;
      else if (s || ea) c = wallH > 0 ? dark : K;
      else if (y === y0 + 1 || x === x0 + 1) c = mid;
      else if ((x - x0) % 8 === 0 || (y - y0) % 8 === 0) c = seam;
      put(im, x, y, c);
    }
  }
}

/** Circular tank or dome (oblique top + south skirt). */
function drawCyl(im, cx, cy, r, wallH, { top = C3, lit = C5, dark = C1, wall = C0 }) {
  for (let y = Math.floor(cy - r); y <= Math.ceil(cy + r + wallH); y++) {
    for (let x = Math.floor(cx - r); x <= Math.ceil(cx + r); x++) {
      const dx = x - cx, dy = y - cy;
      if (Math.hypot(dx, dy) <= r) continue;
      if (dy > 0 && Math.abs(dx) <= r) {
        const yBot = cy + Math.sqrt(Math.max(0, r * r - dx * dx)) + wallH;
        if (y <= yBot) {
          put(im, x, y, y >= yBot - 1 || dx > r - 1 ? K : dx < -r * 0.3 ? dark : wall);
        }
      }
    }
  }
  for (let y = Math.floor(cy - r); y <= Math.ceil(cy + r); y++) {
    for (let x = Math.floor(cx - r); x <= Math.ceil(cx + r); x++) {
      const dx = x - cx, dy = y - cy;
      const d = Math.hypot(dx, dy);
      if (d > r) continue;
      const dot = -(dx + dy) / (r * 1.414);
      const rim = d > r - 1.2;
      put(im, x, y, rim ? (dot > 0.1 ? lit : K) : dot > 0.45 ? lit : dot > -0.15 ? top : dark);
    }
  }
}

function trim(im) {
  let x0 = im.width, y0 = im.height, x1 = -1, y1 = -1;
  for (let y = 0; y < im.height; y++) {
    for (let x = 0; x < im.width; x++) {
      if (alphaAt(im, x, y)) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
    }
  }
  const out = canvas(x1 - x0 + 1, y1 - y0 + 1);
  for (let y = 0; y < out.height; y++) {
    out.data.set(im.data.subarray(((y0 + y) * im.width + x0) * 4, ((y0 + y) * im.width + x1 + 1) * 4), y * out.width * 4);
  }
  return out;
}

// ── 1. Maunsell-style concrete & steel naval sea fort on pilings ────────────────────────────────────────────────
function seaFort() {
  const W = 74, H = 74;
  const im = canvas(W, H);
  // 4 concrete piling bases in the water (foam rings + cast shadows)
  const piles = [[16, 48], [38, 48], [52, 41]];
  const foot = mask(W, H);
  for (const [px, py] of piles) {
    for (let dy = 0; dy <= 7; dy++) for (let dx = -3; dx <= 3; dx++) mset(foot, px + dx, py + dy);
  }
  // main octagonal deck footprint shadow cast 9 px down-right onto water
  const deck = mask(W, H);
  for (let y = 12; y <= 46; y++) {
    for (let x = 10; x <= 44; x++) {
      const dx = Math.abs(x - 27), dy = Math.abs(y - 29);
      if (dx + dy <= 28) mset(deck, x, y);
    }
  }
  // catwalk to east beacon pier
  for (let y = 27; y <= 33; y++) for (let x = 44; x <= 55; x++) mset(deck, x, y);
  for (let y = 24; y <= 37; y++) for (let x = 49; x <= 57; x++) mset(deck, x, y);

  // foam around submerged concrete caisson legs first, then shadows
  foamRing(im, foot, 101);
  castShadow(im, deck, 9);
  castShadow(im, foot, 5);
  castTowerShadow(im, 53, 28, 17, 1);

  // visible concrete pilings & dark cross-bracing under south edge of deck
  for (const [px, py] of piles) {
    for (let y = py; y <= py + 7; y++) {
      for (let x = px - 2; x <= px + 2; x++) {
        put(im, x, y, y === py + 7 || x === px + 2 ? K : x === px - 2 ? C4 : x === px - 1 ? C2 : C0);
      }
    }
  }
  line(im, 18, 51, 36, 54, C1);
  line(im, 36, 51, 18, 54, K);

  // main octagonal concrete parapet & armored steel deck (wall height 6 px)
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      if (mget(deck, x, y)) continue;
      for (let k = 1; k <= 6; k++) {
        if (mget(deck, x, y - k)) {
          const left = !mget(deck, x - 1, y - k);
          const right = !mget(deck, x + 1, y - k);
          put(im, x, y, k === 6 || right ? K : left ? C3 : k <= 2 ? C1 : C0);
          break;
        }
      }
    }
  }
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      if (!mget(deck, x, y)) continue;
      const ul = !mget(deck, x - 1, y) || !mget(deck, x, y - 1);
      const dr = !mget(deck, x + 1, y) || !mget(deck, x, y + 1);
      const in2 = !mget(deck, x - 2, y) || !mget(deck, x, y - 2) || !mget(deck, x + 2, y) || !mget(deck, x, y + 2);
      if (ul) put(im, x, y, C5);
      else if (dr) put(im, x, y, C0);
      else if (in2) put(im, x, y, C4);
      else {
        // steel plating with joint seams
        const seam = x % 7 === 0 || y % 7 === 0;
        put(im, x, y, seam ? C0 : (x + y) % 14 === 0 ? C2 : C1);
      }
    }
  }
  // armored concrete deckhouse + ventilation cupola (clearly decorative, no gun barrels)
  drawBox(im, 17, 19, 14, 12, 3, { top: C3, lit: C5, hi: C5, mid: C4, dark: C1, wall: C0, seam: C1 });
  // deckhouse shadow onto deck
  for (let y = 21; y <= 34; y++) for (let x = 31; x <= 34; x++) if (mget(deck, x, y)) put(im, x, y, C0);
  for (let y = 34; y <= 37; y++) for (let x = 19; x <= 34; x++) if (mget(deck, x, y)) put(im, x, y, C0);
  // raised rust-trimmed skylight / louver hatch on roof
  drawBox(im, 20, 22, 8, 6, 1, { top: W1, lit: W2, hi: W2, mid: W1, dark: W0, wall: W0, seam: W0 });
  // communications radome on SW deck corner
  drawCyl(im, 20, 38, 4, 2, { top: C4, lit: C5, dark: C2, wall: C0 });
  // red-and-white maritime beacon mast on the east pier
  const mx = 53, my = 29;
  for (let t = 0; t < 18; t++) {
    const red = Math.floor(t / 4) % 2 === 0;
    put(im, mx - 1, my - t, red ? RED[3] : C5);
    put(im, mx, my - t, red ? RED[2] : C4);
    put(im, mx + 1, my - t, K);
  }
  put(im, mx, my - 18, RED[3]);
  put(im, mx, my - 19, F1);
  return trim(im);
}

// ── 2. Offshore steel oil / pumping platform with tall lattice derrick ──────────────────────────────────────────
function oilPlatform() {
  const W = 76, H = 80;
  const im = canvas(W, H);
  // heavy steel corner legs in the sea (visible below south deck edge)
  const legs = [[15, 58], [43, 58]];
  const foot = mask(W, H);
  for (const [lx, ly] of legs) {
    for (let dy = 0; dy <= 7; dy++) for (let dx = -3; dx <= 3; dx++) mset(foot, lx + dx, ly + dy);
  }
  const deck = mask(W, H);
  for (let y = 24; y <= 55; y++) for (let x = 10; x <= 48; x++) mset(deck, x, y);
  // flare boom extending east
  for (let y = 34; y <= 36; y++) for (let x = 48; x <= 58; x++) mset(deck, x, y);

  foamRing(im, foot, 202);
  castShadow(im, deck, 9);
  castShadow(im, foot, 5);
  // long solid derrick tower shadow cast down-right across water
  castTowerShadow(im, 24, 36, 25, 2);

  // dark steel legs & cross-bracing beneath south deck edge
  for (const [lx, ly] of legs) {
    for (let y = ly; y <= ly + 7; y++) {
      for (let x = lx - 2; x <= lx + 2; x++) {
        put(im, x, y, y === ly + 7 || x === lx + 2 ? K : x === lx - 2 ? W2 : x === lx - 1 ? W1 : W0);
      }
    }
  }
  line(im, 17, 59, 41, 64, C1);
  line(im, 41, 59, 17, 64, K);

  // main steel platform deck
  drawBox(im, 10, 24, 39, 32, 5, { top: C1, lit: C4, hi: C5, mid: C2, dark: C0, wall: C0, seam: C0 });
  // flare boom steel truss
  for (let x = 49; x <= 58; x++) {
    put(im, x, 34, C4);
    put(im, x, 35, x % 2 === 0 ? RED[2] : C1);
    put(im, x, 36, K);
  }
  put(im, 58, 33, RED[3]); put(im, 59, 34, F1);

  // helipad circle on NE quadrant (crisp concrete-white ring + H, NO hazard yellow)
  const hx = 39, hy = 33, hr = 7;
  for (let dy = -hr; dy <= hr; dy++) {
    for (let dx = -hr; dx <= hr; dx++) {
      const d = Math.hypot(dx, dy);
      if (d <= hr && d >= hr - 1.3) put(im, hx + dx, hy + dy, C4);
      else if (d < hr - 1.3) put(im, hx + dx, hy + dy, C2);
    }
  }
  for (let dy = -3; dy <= 3; dy++) { put(im, hx - 2, hy + dy, C5); put(im, hx + 2, hy + dy, C5); }
  for (let dx = -2; dx <= 2; dx++) put(im, hx + dx, hy, C5);

  // twin rust-orange/steel cylindrical storage drums on SE quadrant
  drawCyl(im, 35, 47, 4, 2, { top: W1, lit: W2, dark: W0, wall: W0 });
  drawCyl(im, 43, 47, 3.5, 2, { top: C3, lit: C5, dark: C1, wall: C0 });
  // pipework manifold linking drums to derrick
  line(im, 26, 46, 31, 46, C4); line(im, 26, 47, 31, 47, C0);
  line(im, 26, 49, 31, 49, W2); line(im, 26, 50, 31, 50, W0);

  // operations cabin on SW quadrant
  drawBox(im, 13, 44, 12, 9, 2, { top: C3, lit: C5, hi: C5, mid: C4, dark: C1, wall: C0, seam: C1 });
  // tall tapered red-and-white lattice drilling derrick rising obliquely upward from (22, 36)
  const dx0 = 22, dy0 = 36, HT = 30;
  for (let t = 0; t < HT; t++) {
    const half = Math.max(1, Math.round(4.5 * (1 - (t / HT) * 0.72)));
    const y = dy0 - t;
    const red = Math.floor(t / 6) % 2 === 1;
    const lit = red ? RED[3] : C5, mid = red ? RED[2] : C4, dk = red ? RED[0] : C1;
    put(im, dx0 - half, y, lit);
    put(im, dx0 + half, y, dk);
    put(im, dx0 + half + 1, y, K);
    if (t % 5 === 0) for (let x = dx0 - half + 1; x < dx0 + half; x++) put(im, x, y, mid);
    else if (half >= 2) {
      const bx = Math.round(dx0 - half + 1 + ((t % 5) / 4) * (2 * half - 2));
      const bx2 = Math.round(dx0 + half - 1 - ((t % 5) / 4) * (2 * half - 2));
      put(im, bx, y, mid);
      put(im, bx2, y, dk);
    }
  }
  put(im, dx0, dy0 - HT, RED[3]);
  put(im, dx0, dy0 - HT - 1, F1);
  return trim(im);
}

// ── 3. Lighthouse on a craggy cold basalt sea stack ─────────────────────────────────────────────────────────────
function lighthouseStack() {
  const W = 62, H = 74;
  const im = canvas(W, H);
  const top = mask(W, H);
  blob(top, 26, 48, 15, 301, 9, 0.30);
  blob(top, 39, 53, 8, 302, 7, 0.32);
  const foot = mask(W, H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (mget(top, x, y)) for (let k = 0; k <= 5; k++) mset(foot, x, y + k);

  foamRing(im, foot, 303);
  castShadow(im, foot, 5);
  const bx = 24, by = 47, R = 5, TH = 25;
  castTowerShadow(im, bx, by, 21, R - 2);
  drawRock(im, top, 5, 304);
  // solid tower shadow falling across the rock top
  for (let s = 1; s < 17; s++) for (let w = -R + 2; w <= R - 2; w++) {
    for (const dx of [0, 1]) {
      const x = bx + s + w + dx, y = by + s - w;
      if (mget(top, x, y)) put(im, x, y, K0);
    }
  }
  // concrete keeper's bunker-shed with nautical crimson roof
  drawBox(im, 31, 49, 10, 8, 2, { top: RED[2], lit: RED[3], hi: RED[3], mid: RED[2], dark: RED[0], wall: K1, seam: RED[1] });
  // tapered steel/masonry lighthouse tower (white/steel + two crimson bands)
  const colTone = (dx, r, ramp) => (dx <= -r + 1 ? ramp[2] : dx < 1 ? ramp[1] : dx < r ? ramp[0] : K);
  for (let t = 0; t < TH; t++) {
    const y = by - t;
    const r = t > 16 ? 4 : 5;
    const band = (t >= 6 && t < 10) || (t >= 16 && t < 20);
    const ramp = band ? [RED[1], RED[2], RED[3]] : [C3, C4, C5];
    for (let dx = -r; dx <= r; dx++) put(im, bx + dx, y, dx === r ? K : colTone(dx, r, ramp));
  }
  for (let dx = -R; dx <= R; dx++) put(im, bx + dx, by + 1, dx > 1 ? K : K1);
  // gallery deck, glowing turquoise lantern room, crimson cupola
  const gy = by - TH;
  for (let dx = -6; dx <= 6; dx++) { put(im, bx + dx, gy, K); put(im, bx + dx, gy - 1, dx < 0 ? C5 : C3); }
  for (let t = 2; t <= 5; t++) {
    for (let dx = -3; dx <= 3; dx++) {
      put(im, bx + dx, gy - t, dx <= -2 ? F0 : dx >= 2 ? K : t === 3 && dx === 0 ? F1 : TEAL[2]);
    }
  }
  for (let t = 0; t < 5; t++) {
    const half = [4, 4, 3, 2, 1][t];
    for (let dx = -half; dx <= half; dx++) put(im, bx + dx, gy - 6 - t, dx < -1 ? RED[3] : dx > half - 1 ? RED[0] : RED[2]);
  }
  put(im, bx, gy - 11, K);
  return trim(im);
}

// ── 4. Jagged volcanic basalt sea stacks ────────────────────────────────────────────────────────────────────────
function seaStacks() {
  const W = 64, H = 60;
  const im = canvas(W, H);
  const stacks = [
    [22, 18, 10.5, 9, 401],
    [43, 28, 7.5, 6, 402],
    [16, 40, 5.5, 4, 403],
    [44, 46, 3.8, 3, 404],
  ];
  const foots = [];
  for (const [cx, cy, r, h, salt] of stacks) {
    const t = mask(W, H);
    blob(t, cx, cy, r, salt, 9, 0.42);
    blob(t, cx + r * 0.42, cy - r * 0.25, r * 0.55, salt + 1, 7, 0.35);
    foots.push({ t, h, salt });
  }
  const allFoot = mask(W, H);
  for (const { t, h } of foots) for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (mget(t, x, y)) for (let k = 0; k <= h; k++) mset(allFoot, x, y + k);
  foamRing(im, allFoot, 405);
  for (const { t, h } of foots) {
    const f = mask(W, H);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (mget(t, x, y)) for (let k = 0; k <= h; k++) mset(f, x, y + k);
    castShadow(im, f, Math.round(h * 0.9) + 2);
  }
  for (const { t, h, salt } of foots.sort((a, b) => a.t.m.indexOf(1) - b.t.m.indexOf(1))) drawRock(im, t, h, salt);
  return trim(im);
}

// ── 5. Broken half-submerged rusted steel shipwreck on a coral reef ─────────────────────────────────────────────
function shipwreck() {
  const W = 68, H = 68;
  const im = canvas(W, H);
  const hull = mask(W, H);
  // angled freighter broken into bow (upper-right) and listing stern (lower-left)
  const ang = -0.68; // ~-39 deg
  const ca = Math.cos(ang), sa = Math.sin(ang);
  const cx = 31, cy = 32;
  const inHull = (x, y) => {
    const u = (x - cx) * ca + (y - cy) * sa;
    const v = -(x - cx) * sa + (y - cy) * ca;
    // split crack in the middle around u = -1..3
    if (u > -2 && u < 3.5 && Math.abs(v) < 11) return 0;
    const uEff = u < -2 ? u + 2 : u;
    const vEff = u < -2 ? v + 2.5 : v; // stern listed slightly
    if (uEff > 24 || uEff < -20) return 0;
    // pointed bow on +u, rounded stern on -u
    const halfW = uEff > 10 ? Math.max(0, 9.5 * (1 - (uEff - 10) / 14)) : uEff < -13 ? Math.max(0, 9 * (1 - (-13 - uEff) / 8)) : 9.5;
    if (Math.abs(vEff) > halfW) return 0;
    return u > 3 ? 1 : 2; // 1 = bow half, 2 = stern half
  };
  for (let y = 4; y < H - 4; y++) for (let x = 4; x < W - 4; x++) if (inHull(x, y)) mset(hull, x, y);
  // side wall height 4 px
  const foot = mask(W, H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (mget(hull, x, y)) for (let k = 0; k <= 4; k++) mset(foot, x, y + k);

  foamRing(im, foot, 501);
  castShadow(im, foot, 5);

  // rusted hull side walls
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      if (mget(hull, x, y)) continue;
      for (let k = 1; k <= 4; k++) {
        if (mget(hull, x, y - k)) {
          put(im, x, y, k === 4 || !mget(hull, x + 1, y - k) ? K : k === 1 ? W1 : W0);
          break;
        }
      }
    }
  }
  // hull deck, gunwale rim, flooded cargo hold (dark teal), rusted plates
  for (let y = 4; y < H - 4; y++) {
    for (let x = 4; x < W - 4; x++) {
      const part = inHull(x, y);
      if (!part) continue;
      const ul = !mget(hull, x - 1, y) || !mget(hull, x, y - 1);
      const dr = !mget(hull, x + 1, y) || !mget(hull, x, y + 1);
      const u = (x - cx) * ca + (y - cy) * sa;
      const v = -(x - cx) * sa + (y - cy) * ca;
      const vEff = part === 2 ? v + 2.5 : v;
      const hold = part === 1 && u > 5 && u < 14 && Math.abs(vEff) < 4.5;
      const hold2 = part === 2 && u < -5 && u > -13 && Math.abs(vEff) < 4.2;
      if (ul) put(im, x, y, W2);
      else if (dr) put(im, x, y, K);
      else if (hold || hold2) {
        const edge = Math.abs(vEff) > 3.2;
        const seLit = vEff > 2.2;
        put(im, x, y, edge ? K : seLit ? TEAL[2] : TEAL[0]);
      } else {
        put(im, x, y, hash(x >> 1, y >> 1, 505) < 0.35 ? C1 : W1);
      }
    }
  }
  // tilted red-banded smokestack on stern half
  for (let t = 0; t < 11; t++) {
    const sx = 22 - Math.round(t * 0.45), sy = 39 - t;
    const red = t >= 4 && t <= 7;
    put(im, sx - 1, sy, red ? RED[3] : C3);
    put(im, sx, sy, red ? RED[2] : C1);
    put(im, sx + 1, sy, K);
  }
  // broken mast fallen diagonally across bow
  line(im, 41, 24, 52, 17, C4);
  line(im, 41, 25, 52, 18, K);
  return trim(im);
}

// ── 6. Channel navigation buoys (crimson bell buoy + white mooring spar) ────────────────────────────────────────
function buoyCluster() {
  const W = 54, H = 56;
  const im = canvas(W, H);
  const foot = mask(W, H);
  // main crimson channel buoy at (18, 30), secondary white mooring buoy at (36, 18)
  blob(foot, 18, 31, 6.5, 601, 5, 0.08);
  blob(foot, 36, 19, 4.2, 602, 5, 0.08);

  foamRing(im, foot, 603);
  castShadow(im, foot, 4);
  // solid cage shadow from the main buoy
  castTowerShadow(im, 18, 28, 14, 1);
  for (let s = 1; s <= 9; s++) { shade(im, 36 + s, 17 + s); shade(im, 37 + s, 17 + s); }

  // submerged dark anchor chain trailing from the mooring buoy
  for (let k = 0; k < 10; k += 2) {
    put(im, 29 - k, 22 + Math.round(k * 0.6), TEAL[0]);
    put(im, 28 - k, 22 + Math.round(k * 0.6), C0);
  }

  // secondary steel/white mooring buoy
  drawCyl(im, 36, 18, 4, 2, { top: C4, lit: C5, dark: C2, wall: C0 });
  for (let t = 1; t <= 8; t++) {
    put(im, 36, 17 - t, t % 3 === 0 ? RED[3] : C5);
    put(im, 37, 17 - t, K);
  }

  // main crimson pillar/bell buoy
  drawCyl(im, 18, 30, 6, 3, { top: RED[2], lit: RED[3], dark: RED[1], wall: RED[0] });
  // steel lattice cage rising above float
  for (let t = 0; t < 13; t++) {
    const half = t < 5 ? 3 : t < 10 ? 2 : 1;
    const y = 27 - t;
    put(im, 18 - half, y, RED[3]);
    put(im, 18 + half, y, RED[0]);
    put(im, 18 + half + 1, y, K);
    if (t === 4 || t === 9) for (let x = 18 - half + 1; x < 18 + half; x++) put(im, x, y, C4);
  }
  // glowing beacon crown
  put(im, 17, 13, C5); put(im, 18, 13, F1); put(im, 19, 13, K);
  put(im, 18, 12, F1);
  return trim(im);
}

// ── 7. Offshore steel-pile ocean relay / weather-dome platform ──────────────────────────────────────────────────
function beaconTower() {
  const W = 58, H = 64;
  const im = canvas(W, H);
  const foot = mask(W, H);
  for (const [px, py] of [[16, 48], [32, 48]]) {
    for (let dy = 0; dy <= 5; dy++) for (let dx = -2; dx <= 2; dx++) mset(foot, px + dx, py + dy);
  }
  const deck = mask(W, H);
  for (let y = 26; y <= 46; y++) for (let x = 12; x <= 36; x++) mset(deck, x, y);

  foamRing(im, foot, 701);
  castShadow(im, deck, 7);
  castShadow(im, foot, 4);
  for (let s = 1; s <= 22; s++) { shade(im, 31 + s, 32 + s); shade(im, 32 + s, 32 + s); }

  // visible concrete/steel pilings below south edge
  for (const px of [16, 32]) {
    for (let y = 48; y <= 53; y++) {
      put(im, px - 1, y, C4); put(im, px, y, C1); put(im, px + 1, y, K);
    }
  }
  drawBox(im, 12, 26, 25, 21, 4, { top: C2, lit: C4, hi: C5, mid: C3, dark: C1, wall: C0, seam: C0 });
  // white geodesic weather radome on west deck
  drawCyl(im, 20, 36, 6, 2, { top: C4, lit: C5, dark: C3, wall: C1 });
  // seam arcs on dome
  put(im, 18, 34, C3); put(im, 20, 33, C3); put(im, 22, 34, C2); put(im, 20, 37, C2);
  // red-and-white relay mast on east side of deck
  for (let t = 0; t < 24; t++) {
    const red = Math.floor(t / 4) % 2 === 1;
    put(im, 30, 34 - t, red ? RED[3] : C5);
    put(im, 31, 34 - t, red ? RED[1] : C3);
    put(im, 32, 34 - t, K);
  }
  put(im, 30, 10, RED[3]); put(im, 30, 9, F1);
  // cross-arm dipole bars
  line(im, 26, 15, 34, 15, C4); line(im, 27, 19, 33, 19, C4);
  return trim(im);
}

// ── 8. Sunken concrete caisson breakwater & steel mooring dolphins ──────────────────────────────────────────────
function caissonWreck() {
  const W = 64, H = 56;
  const im = canvas(W, H);
  const foot = mask(W, H);
  // main broken concrete caisson block + 2 timber/steel mooring dolphin pile clusters
  for (let y = 14; y <= 35; y++) for (let x = 10; x <= 38; x++) if (!(x > 29 && y < 22)) mset(foot, x, y);
  for (const [dx, dy] of [[46, 20], [44, 36]]) for (let y = -3; y <= 4; y++) for (let x = -3; x <= 3; x++) mset(foot, dx + x, dy + y);

  foamRing(im, foot, 801);
  castShadow(im, foot, 5);

  // main caisson walls & broken slabs
  const body = mask(W, H);
  for (let y = 14; y <= 31; y++) for (let x = 10; x <= 38; x++) if (!(x > 28 && y < 22)) mset(body, x, y);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      if (mget(body, x, y)) continue;
      for (let k = 1; k <= 4; k++) {
        if (mget(body, x, y - k)) { put(im, x, y, k === 4 || !mget(body, x + 1, y - k) ? K : C0); break; }
      }
    }
  }
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      if (!mget(body, x, y)) continue;
      const ul = !mget(body, x - 1, y) || !mget(body, x, y - 1);
      const dr = !mget(body, x + 1, y) || !mget(body, x, y + 1);
      // flooded recessed concrete cell in the middle
      const bay = x >= 15 && x <= 25 && y >= 18 && y <= 26;
      if (ul) put(im, x, y, C5);
      else if (dr) put(im, x, y, C0);
      else if (bay) put(im, x, y, x === 15 || y === 18 ? K : TEAL[1]);
      else put(im, x, y, (x % 7 === 0 || y % 6 === 0) ? C1 : hash(x >> 1, y >> 1, 804) < 0.2 ? W1 : C3);
    }
  }
  // rusted iron bollards on caisson rim
  for (const [bx, by] of [[12, 16], [12, 28], [34, 28]]) {
    put(im, bx, by, W2); put(im, bx + 1, by, W0); put(im, bx, by + 1, W0); put(im, bx + 1, by + 1, K);
  }
  // steel/rust mooring dolphins (clusters of 3 pilings banded together)
  for (const [mx, my] of [[46, 20], [44, 36]]) {
    for (const [ox, oy] of [[-2, -2], [2, -1], [0, 2]]) {
      for (let t = 0; t <= 4; t++) {
        put(im, mx + ox, my + oy - t, t === 4 ? W2 : W1);
        put(im, mx + ox + 1, my + oy - t, K);
      }
    }
  }
  return trim(im);
}

const PIECES = [
  ['sea_fort', seaFort],
  ['oil_platform', oilPlatform],
  ['lighthouse_stack', lighthouseStack],
  ['sea_stacks', seaStacks],
  ['shipwreck', shipwreck],
  ['buoy_cluster', buoyCluster],
  ['beacon_tower', beaconTower],
  ['caisson_wreck', caissonWreck],
];

function countOpaqueColors(im) {
  const s = new Set();
  for (let i = 0; i < im.width * im.height; i++) {
    if (im.data[i * 4 + 3] === 255) s.add((im.data[i * 4] << 16) | (im.data[i * 4 + 1] << 8) | im.data[i * 4 + 2]);
  }
  return s.size;
}

export function buildLandmarksPack() {
  const built = PIECES.map(([type, fn]) => {
    const img = fn();
    const colors = countOpaqueColors(img);
    if (colors > 16) throw new Error(`v8p_lm_s8_${type}: ${colors} opaque colours (> 16)`);
    return { type, img, colors };
  });
  const PAD = 2;
  let x = PAD, y = PAD, rowH = 0, W = 0;
  const placed = built.map((s) => {
    if (x + s.img.width + PAD > 280) { x = PAD; y += rowH + PAD; rowH = 0; }
    const at = { x, y };
    x += s.img.width + PAD;
    rowH = Math.max(rowH, s.img.height);
    W = Math.max(W, x);
    return at;
  });
  const H = y + rowH + PAD;
  const sheet = canvas(W, H);
  built.forEach((s, k) => {
    for (let r = 0; r < s.img.height; r++) {
      sheet.data.set(
        s.img.data.subarray(r * s.img.width * 4, (r + 1) * s.img.width * 4),
        ((placed[k].y + r) * W + placed[k].x) * 4,
      );
    }
  });
  const manifest = {
    version: 1,
    generator: 'tools/artgen/stages/classic_s8_landmarks.mjs (coded exact-geometry + basalt stacks) a2@1',
    image: 'landmarks.png',
    note: 'Decorative Classic Stage 8 (Reef Armada) sea set-pieces, top-left anchored, hard cast shadow baked (#0b0d1a, alpha 150) toward the lower-right; sea pieces carry a baked foam ring. Map anchors v8_landmark_<type> resolve to v8p_lm_s8_<type>.',
    sprites: built.map((s, k) => ({
      id: `v8p_lm_s8_${s.type}`,
      x: placed[k].x,
      y: placed[k].y,
      w: s.img.width,
      h: s.img.height,
      anchorX: 0,
      anchorY: 0,
      layer: 'L0_Terrain',
      pixelScale: 1,
      silhouette: false,
      tags: ['landmark', 'decorative', 'classic_s8', s.type],
      rawSource: 'coded:tools/artgen/stages/classic_s8_landmarks.mjs',
      colors: s.colors,
    })),
  };
  return { sheet, manifest };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { sheet, manifest } = buildLandmarksPack();
  mkdirSync(OUT, { recursive: true });
  writePng(join(OUT, 'landmarks.png'), sheet);
  writeFileSync(join(OUT, 'manifest.json'), `${JSON.stringify(manifest, null, 1)}\n`);
  console.log(`classic_s8-landmarks: ${manifest.sprites.length} sprites, ${sheet.width}x${sheet.height}`);
  for (const s of manifest.sprites) console.log(`  ${s.id} ${s.w}x${s.h} (${s.colors} colours)`);
  const pi = process.argv.indexOf('--preview');
  if (pi >= 0 && process.argv[pi + 1]) {
    const dir = resolve(process.argv[pi + 1]);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'landmarks-4x.png'), encodePng(scaleNearest(sheet, 4)));
  }
}
