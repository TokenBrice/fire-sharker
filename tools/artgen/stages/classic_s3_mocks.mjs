// Classic Stage 3 mock screens (task k3): three 270 x 360 compositions from the committed kit, water style and
// landmark pack, beside a Stage 2 in-game frame, plus a 4-frame water animation strip.
//   node tools/artgen/stages/classic_s3_mocks.mjs [outDir]   (default agents/graphics-review/rollout/k3)
// Reads only committed assets (assets/tiles/classic_s3, assets/sprites/classic_s3-landmarks, s2 packs for scale) and
// the Stage 2 capture in tools/reference/.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { readPng, scaleNearest, writePng } from '../../gfx/png.mjs';
import { REPO_ROOT } from '../pixellab.mjs';
import { hash, valueNoise } from '../../tilegen/stage/lattice.mjs';
import { distanceField } from '../../tilegen/stage/sea.mjs';
import { applyRoles, hexRgb, KIND, paintWater, ROLE_HEX } from './classic_s3_water.mjs';
import { isMain } from '../../gfx/cli.mjs';

if (isMain(import.meta.url)) { // body not indented, to keep blame on this one-off script
const OUT = process.argv[2] ?? join(REPO_ROOT, 'agents/graphics-review/rollout/k3');
const FW = 270, FH = 360, TS = 16;
const TC = 17, TR = 23; // 272 x 368 tile canvas, cropped to the field
const P = JSON.parse(readFileSync(join(REPO_ROOT, 'assets/palettes/classic_s3.json'), 'utf8'));
const SANDS = new Set(P.ground.slice(0, 5));
const WATERISH = new Set(P.sea);

const kitJ = JSON.parse(readFileSync(join(REPO_ROOT, 'assets/tiles/classic_s3/kit.json'), 'utf8'));
const kitI = readPng(join(REPO_ROOT, 'assets/tiles/classic_s3/kit.png'));
const tile = new Map(kitJ.tiles.map((t) => [t.id, t]));
const lmJ = JSON.parse(readFileSync(join(REPO_ROOT, 'assets/sprites/classic_s3-landmarks/manifest.json'), 'utf8'));
const lmI = readPng(join(REPO_ROOT, 'assets/sprites/classic_s3-landmarks', lmJ.image));
const lm = new Map(lmJ.sprites.map((s) => [s.id.replace('v8p_lm_s3_', ''), s]));
const pack = (dir) => {
  const j = JSON.parse(readFileSync(join(REPO_ROOT, 'assets/sprites', dir, 'manifest.json'), 'utf8'));
  return { img: readPng(join(REPO_ROOT, 'assets/sprites', dir, j.image)), by: new Map(j.sprites.map((s) => [s.id, s])) };
};
const S2G = pack('s2-ground'), PS = pack('pilot-s'), S2S = pack('s2-small');

const canvas = (w, h) => ({ width: w, height: h, data: new Uint8Array(w * h * 4) });
const hexAt = (im, x, y) => { const o = (y * im.width + x) * 4; return `#${[im.data[o], im.data[o + 1], im.data[o + 2]].map((v) => v.toString(16).padStart(2, '0')).join('')}`; };
function blitRect(dst, src, sx, sy, w, h, dx, dy, alpha = true) {
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const tx = dx + x, ty = dy + y;
    if (tx < 0 || ty < 0 || tx >= dst.width || ty >= dst.height) continue;
    const si = ((sy + y) * src.width + sx + x) * 4, di = (ty * dst.width + tx) * 4;
    const a = alpha ? src.data[si + 3] / 255 : 1;
    if (a <= 0) continue;
    for (let c = 0; c < 3; c++) dst.data[di + c] = Math.round(src.data[si + c] * a + dst.data[di + c] * (1 - a));
    dst.data[di + 3] = 255;
  }
}
const sprite = (dst, packObj, id, x, y) => { const s = packObj.by.get(id); blitRect(dst, packObj.img, s.x, s.y, s.w, s.h, x, y); };
const landmark = (dst, type, x, y) => { const s = lm.get(type); if (!s) throw new Error(`no landmark ${type}`); blitRect(dst, lmI, s.x, s.y, s.w, s.h, x, y); };

// ── terrain composition: vertex materials -> Wang tiles ──────────────────────────────────────────────────────────
const W_ = 0, S_ = 1, J_ = 2, R_ = 3;
const PAIR = { [`${W_}${S_}`]: ['lagoon_sand', W_, S_], [`${S_}${J_}`]: ['sand_jungle', S_, J_], [`${S_}${R_}`]: ['sand_rock', S_, R_] };
function legalise(v) {
  for (let it = 0; it < 6; it++) {
    let changed = false;
    for (let j = 0; j < TR; j++) for (let i = 0; i < TC; i++) {
      const cs = [[i, j], [i + 1, j], [i, j + 1], [i + 1, j + 1]];
      const set = new Set(cs.map(([a, b]) => v[b][a]));
      if (set.size === 1) continue;
      const key = [...set].sort().join('');
      if (set.size === 2 && PAIR[key]) continue;
      for (const [a, b] of cs) if (v[b][a] === J_ || v[b][a] === R_) { v[b][a] = S_; changed = true; }
      if (!changed) for (const [a, b] of cs) if (v[b][a] === W_) { v[b][a] = S_; changed = true; }
    }
    if (!changed) break;
  }
  return v;
}
/** vgrid[j][i] (TR+1 x TC+1) -> { img, kind } (kind: KIND codes per px), plus `paved` overrides (coded tiles). */
function compose(v, paved = new Map()) {
  legalise(v);
  const img = canvas(TC * TS, TR * TS);
  const kind = new Uint8Array(img.width * img.height);
  for (let j = 0; j < TR; j++) for (let i = 0; i < TC; i++) {
    const c = [v[j][i], v[j][i + 1], v[j + 1][i], v[j + 1][i + 1]];
    let id;
    const h = Math.floor(hash(i, j, 5) * 1000);
    if (paved.has(`${i},${j}`)) id = paved.get(`${i},${j}`);
    else if (c.every((m) => m === c[0])) id = c[0] === W_ ? null : c[0] === S_ ? (h % 9 === 4 ? `sand_scrub_v${h % 2}` : `sand_v${h % 3}`) : c[0] === J_ ? `jungle_macro_r${j % 3}c${i % 3}` : 'rock_v0';
    else {
      const [pair, , up] = PAIR[[...new Set(c)].sort().join('')];
      const m = (c[0] === up ? 1 : 0) | (c[1] === up ? 2 : 0) | (c[2] === up ? 4 : 0) | (c[3] === up ? 8 : 0);
      id = `wang_${pair}_m${String(m).padStart(2, '0')}`;
    }
    for (let y = 0; y < TS; y++) for (let x = 0; x < TS; x++) {
      const p = (j * TS + y) * img.width + i * TS + x;
      if (!id) { kind[p] = KIND.WATER; continue; }
      const t = tile.get(id);
      const o = ((t.y + y) * kitI.width + t.x + x) * 4;
      img.data.set(kitI.data.subarray(o, o + 4), p * 4);
      const hx = hexAt(kitI, t.x + x, t.y + y);
      kind[p] = id.startsWith('wang_lagoon') && WATERISH.has(hx) ? KIND.WATER : SANDS.has(hx) && !id.startsWith('pier') ? KIND.BEACH : KIND.LAND;
    }
  }
  smoothCoast(img, kind);
  return { img, kind };
}
/** Round off the 45-degree Wang stair steps on the beach waterline (sand <-> water only), radius 3 box blur. */
function smoothCoast(img, kind) {
  const W = img.width, H = img.height, N = W * H;
  const water = new Uint8Array(N);
  for (let p = 0; p < N; p++) water[p] = kind[p] === KIND.WATER ? 1 : 0;
  const dL = distanceField(water.map((v) => v ^ 1), W, H), dW = distanceField(water, W, H);
  const notBeach = new Uint8Array(N);
  for (let p = 0; p < N; p++) notBeach[p] = kind[p] === KIND.LAND ? 1 : 0;
  const dHard = distanceField(notBeach, W, H);
  const sd = new Float32Array(N);
  for (let p = 0; p < N; p++) sd[p] = water[p] ? Math.min(dL[p], 6) : -Math.min(dW[p], 6);
  const R = 3, tmp = new Float32Array(N), bl = new Float32Array(N);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { let a = 0, n = 0; for (let k = -R; k <= R; k++) { const xx = x + k; if (xx >= 0 && xx < W) { a += sd[y * W + xx]; n++; } } tmp[y * W + x] = a / n; }
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { let a = 0, n = 0; for (let k = -R; k <= R; k++) { const yy = y + k; if (yy >= 0 && yy < H) { a += tmp[yy * W + x]; n++; } } bl[y * W + x] = a / n; }
  const [r, g, b] = hexRgb(P.ground[3]);
  for (let p = 0; p < N; p++) {
    if (Math.abs(sd[p]) > 4 || dHard[p] <= 3) continue;
    const want = bl[p] > 0 ? 1 : 0;
    if (want === water[p]) continue;
    if (want && kind[p] === KIND.BEACH) kind[p] = KIND.WATER;
    else if (!want && kind[p] === KIND.WATER) { kind[p] = KIND.BEACH; img.data.set([r, g, b, 255], p * 4); }
  }
}
function vgrid(fn) { return Array.from({ length: TR + 1 }, (_, j) => Array.from({ length: TC + 1 }, (_, i) => fn(i, j))); }
function finish({ img, kind }, { wy0 = 0, frame = 0, lagoon = null, salt = 0 } = {}) {
  if (lagoon) for (let y = 0; y < img.height; y++) for (let x = 0; x < img.width; x++) { const p = y * img.width + x; if (kind[p] === KIND.WATER && lagoon(x, y)) kind[p] = KIND.LAGOON; }
  const { roles, stats } = paintWater(kind, img.width, img.height, { wy0, salt });
  const frames = roles.map((rf) => {
    const im = { width: img.width, height: img.height, data: img.data.slice() };
    // wet sand only over sand pixels
    const rr = rf.map((r, p) => (r === 'S0' || r === 'S1') && !SANDS.has(hexAt(img, p % img.width, Math.floor(p / img.width))) ? null : r);
    applyRoles(im, rr);
    return im;
  });
  return { frames, stats, kind };
}
const crop = (im, x, y, w, h) => { const o = canvas(w, h); blitRect(o, im, x, y, w, h, 0, 0, false); return o; };

// ── readability overlay: player, a gunboat, a pickup, aqua shots and magenta enemy bullets ──────────────────────
function bullet(im, cx, cy) {
  for (let y = -5; y <= 5; y++) for (let x = -5; x <= 5; x++) {
    const d = Math.hypot(x, y), p = ((cy + y) * im.width + cx + x) * 4;
    if (d > 4.6 || cx + x < 0 || cy + y < 0 || cx + x >= im.width || cy + y >= im.height) continue;
    im.data.set(d < 1.6 ? [255, 255, 255, 255] : d < 3.6 ? [255, 58, 214, 255] : [11, 13, 26, 255], p);
  }
}
function shot(im, cx, cy) {
  for (let y = -6; y <= 6; y++) for (let x = -2; x <= 2; x++) {
    const p = ((cy + y) * im.width + cx + x) * 4;
    if (cx + x < 0 || cy + y < 0 || cx + x >= im.width || cy + y >= im.height) continue;
    const e = Math.abs(x) === 2 || Math.abs(y) === 6;
    if (e && Math.abs(y) > 4 && Math.abs(x) === 2) continue;
    im.data.set(e ? [8, 232, 220, 255] : Math.abs(x) <= 0 && Math.abs(y) < 4 ? [255, 255, 255, 255] : [142, 252, 244, 255], p);
  }
}
function overlay(im, { gunboat = null, pickup = null } = {}) {
  const shadow = (sx, sy) => { const s = PS.by.get('v8s_player_b0'); for (let y = 0; y < s.h; y++) for (let x = 0; x < s.w; x++) { const si = ((s.y + y) * PS.img.width + s.x + x) * 4; if (PS.img.data[si + 3] < 128) continue; const di = ((sy + y) * im.width + sx + x) * 4; for (let c = 0; c < 3; c++) im.data[di + c] = Math.round(im.data[di + c] * 0.35 + [11, 13, 26][c] * 0.65); } };
  shadow(136, 318);
  sprite(im, PS, 'v8s_player_b0', 118, 300);
  for (const [x, y] of [[129, 270], [141, 270], [129, 236], [141, 236], [129, 202], [141, 202]]) shot(im, x, y);
  if (gunboat) { sprite(im, S2G, 'v8l_patrol_gunboat_hull', gunboat[0], gunboat[1]); sprite(im, S2G, 'v8l_patrol_gunboat_turret_d04', gunboat[0] + 3, gunboat[1] + 8); }
  if (pickup) sprite(im, S2S, 'v8s_pickup_1up_0', pickup[0], pickup[1]);
  for (const [x, y] of [[60, 150], [80, 176], [200, 120], [222, 150], [170, 60], [96, 250]]) bullet(im, x, y);
}

// ── the three screens ────────────────────────────────────────────────────────────────────────────────────────────
// A. Open ocean with reef: no land; shoals, reefs, sandbars and trench patches from the water style; sea landmarks.
function screenOcean() {
  const t = compose(vgrid(() => W_));
  const r = finish(t, { wy0: 1730, salt: 3 });
  const deco = (im) => { landmark(im, 'rock_stacks', 196, 22); landmark(im, 'beached_wreck', 12, 196); };
  return { ...r, deco, gunboat: [214, 226], pickup: [40, 92] };
}
// B. Island coast: a diagonal island (beach, jungle, rock), jetty, palms, radio mast, concrete gun platform.
function screenCoast() {
  const v = vgrid((i, j) => {
    const d = i + 0.62 * j - 13.2 + 1.3 * Math.sin(j * 0.55) + 0.8 * Math.sin(j * 1.3 + 1);
    if (d < 0) return W_;
    if (d < 1.6) return S_;
    if (d < 2.6) return hash(i, j, 9) < 0.18 ? R_ : S_;
    const n = valueNoise(i, j, 3, 4);
    return n < 0.18 ? S_ : J_;
  });
  // rocky headland at the top-right, a clearing for the mast
  for (let j = 0; j < 3; j++) for (let i = 14; i < 18; i++) if (v[j][i] !== W_) v[j][i] = i > 15 && j < 2 ? R_ : S_;
  for (let j = 14; j < 17; j++) for (let i = 12; i < 15; i++) if (v[j][i] !== W_) v[j][i] = S_;
  for (let j = 4; j < 7; j++) for (let i = 14; i < 17; i++) if (v[j][i] !== W_) v[j][i] = S_; // mast clearing
  const paved = new Map();
  for (let j = 14; j < 16; j++) for (let i = 12; i < 14; i++) paved.set(`${i},${j}`, (i === 12 && j === 14) ? 'gun_platform_edge_nw_v1' : (i === 13 && j === 15) ? 'gun_platform_edge_se_v2' : (i === 13 && j === 14) ? 'gun_platform_ring_v3' : 'gun_platform_slab_v0');
  const t = compose(v, paved);
  const r = finish(t, { wy0: 900, salt: 7 });
  const deco = (im) => {
    landmark(im, 'jetty', 26, 150);
    landmark(im, 'palms_a', 150, 40);
    landmark(im, 'palms_b', 196, 150);
    landmark(im, 'radio_mast', 226, 46);
    landmark(im, 'lighthouse_rock', 10, 10);
  };
  return { ...r, deco, gunboat: [100, 36], pickup: null };
}
// C. Lagoon with huts: two island arms holding a wide calm lagoon; stilt huts, moored boats, palms.
function screenLagoon() {
  const v = vgrid((i, j) => {
    const left = i < 4.2 + 1.2 * Math.sin(j * 0.45) - (j > 16 ? (j - 16) * 0.7 : 0);
    const right = i > 12.4 - 1.4 * Math.sin(j * 0.35 + 1) + (j < 5 ? (5 - j) * 0.9 : 0);
    const top = j < 3.2 + Math.sin(i * 0.6) && i > 4 && i < 9;
    if (!left && !right && !top) return W_;
    const edge = (left && i > 2.6 + 1.2 * Math.sin(j * 0.45) - (j > 16 ? (j - 16) * 0.7 : 0)) || (right && i < 14 - 1.4 * Math.sin(j * 0.35 + 1) + (j < 5 ? (5 - j) * 0.9 : 0)) || top;
    return edge ? S_ : J_;
  });
  const t = compose(v);
  const lagoon = (x, y) => Math.hypot((x - 138) / 70, (y - 196) / 150) + 0.18 * (valueNoise(x, y, 28, 95) - 0.5) < 1;
  const r = finish(t, { wy0: 400, lagoon, salt: 11 });
  const deco = (im) => {
    landmark(im, 'stilt_huts', 104, 96);
    landmark(im, 'fishing_boats', 150, 168);
    landmark(im, 'jetty', 196, 150);
    landmark(im, 'palms_a', 8, 230);
    landmark(im, 'palms_b', 222, 40);
  };
  return { ...r, deco, gunboat: null, pickup: [180, 280] };
}

function render(s, frame = 0, withOverlay = true) {
  const im = crop(s.frames[frame], 0, 0, FW, FH);
  s.deco(im);
  if (withOverlay) overlay(im, s);
  return im;
}
function stage2Frame() {
  const f = readPng(join(REPO_ROOT, 'tools/reference/stage2-refined-start-mid-late-boss.png'));
  // 4 panels of 540 x 720 (2x): take the sea panel, 1x by nearest
  const out = canvas(FW, FH);
  for (let y = 0; y < FH; y++) for (let x = 0; x < FW; x++) { const si = ((y * 2) * f.width + 540 + x * 2) * 4; out.data.set(f.data.subarray(si, si + 4), (y * FW + x) * 4); out.data[(y * FW + x) * 4 + 3] = 255; }
  return out;
}
function hstack(ims, gap = 4, bg = [24, 24, 32]) {
  const W = ims.reduce((a, im) => a + im.width, 0) + gap * (ims.length - 1), H = Math.max(...ims.map((im) => im.height));
  const out = canvas(W, H);
  for (let p = 0; p < W * H; p++) out.data.set([...bg, 255], p * 4);
  let x = 0;
  for (const im of ims) { blitRect(out, im, 0, 0, im.width, im.height, x, 0, false); x += im.width + gap; }
  return out;
}

{
  const screens = { ocean: screenOcean(), coast: screenCoast(), lagoon: screenLagoon() };
  const s2 = stage2Frame();
  const shots = Object.fromEntries(Object.entries(screens).map(([k, s]) => [k, render(s)]));
  writePng(join(OUT, 'board-s2-vs-s3-1x.png'), hstack([s2, shots.ocean, shots.coast, shots.lagoon]));
  for (const [k, im] of Object.entries(shots)) writePng(join(OUT, `mock-${k}-3x.png`), scaleNearest(hstack([crop(s2, 0, 0, FW, FH), im]), 3));
  // clean terrain only (no overlay) for metrics
  for (const [k, s] of Object.entries(screens)) writePng(join(OUT, `terrain-${k}-1x.png`), render(s, 0, false));
  // 4-frame water animation strip: a coast + lagoon crop at 3x, frames side by side
  const strip = [0, 1, 2, 3].map((f) => { const im = render(screens.coast, f, false); return crop(im, 20, 150, 96, 96); });
  writePng(join(OUT, 'water-anim-4f-3x.png'), scaleNearest(hstack(strip, 2), 3));
  const ostrip = [0, 1, 2, 3].map((f) => crop(render(screens.ocean, f, false), 100, 150, 96, 96));
  writePng(join(OUT, 'water-anim-ocean-4f-3x.png'), scaleNearest(hstack(ostrip, 2), 3));
  // contact sheets: the kit at 3x, the water blocks (frame 0) at 2x, every landmark over the terrain it sits on
  writePng(join(OUT, 'kit-3x.png'), scaleNearest(kitI, 3));
  const wImg = readPng(join(REPO_ROOT, 'assets/tiles/classic_s3/water.png'));
  writePng(join(OUT, 'water-blocks-f0-2x.png'), scaleNearest(crop(wImg, 0, 0, 48, wImg.height), 2));
  const SEA_LM = new Set(['lighthouse_rock', 'rock_stacks', 'sea_fort_ruin', 'stilt_huts', 'fishing_boats', 'jetty']);
  const tilesOf = [...lm.keys()].map((type) => {
    const s = lm.get(type);
    const w = s.w + 12, h = s.h + 12;
    let bgSrc;
    if (SEA_LM.has(type)) bgSrc = crop(screens.ocean.frames[0], 4, 120, w, h);
    else { // tiled kit sand (beach pieces)
      bgSrc = canvas(w, h);
      for (let ty = 0; ty < h; ty += TS) for (let tx = 0; tx < w; tx += TS) { const t = tile.get(`sand_v${(tx / TS + ty / TS) % 3}`); blitRect(bgSrc, kitI, t.x, t.y, TS, TS, tx, ty, false); }
    }
    landmark(bgSrc, type, 6, 6);
    return bgSrc;
  });
  const lmSheet = hstack(tilesOf, 3);
  writePng(join(OUT, 'landmarks-over-terrain-1x.png'), lmSheet);
  writePng(join(OUT, 'landmarks-over-terrain-3x.png'), scaleNearest(lmSheet, 3));
  for (const [k, s] of Object.entries(screens)) console.log(k, JSON.stringify(s.stats));
  void ROLE_HEX;
}
}
