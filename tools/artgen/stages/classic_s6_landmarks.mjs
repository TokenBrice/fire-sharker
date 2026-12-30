// Classic Stage 6 landmark repairs (v0.8 wave 4, task f4). Deterministic, no PixelLab:
//   node tools/artgen/stages/classic_s6_landmarks.mjs   rebuild `v8p_lm_s6_wreck` and repack the committed sheet
// The k6 wreck buried a plane nose in a smooth beige egg. The new one is a coded height field: a crashed fighter
// lying along the dune crest line (tail to the south-west), its nose and port wing buried under a wind-carved drift
// that piled up on the windward (north-west) side: feathered ripple slope, crisp sunlit crest, a dark slip face where
// the sand spills over the nose; the exposed fuselage is a lit tube with panel seams, a standing fin, a torn
// starboard wing and scorch. Hard shadows to the lower-right are cast by the metal only (the drift is low), opaque
// where they fall on the drift, translucent #0b0d1a @ 150 on the ground (the pack convention).
// The other set-pieces are copied unchanged from the committed sheet (the retired bunker_ruin is dropped from it).
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { encodePng, readPng } from '../../gfx/png.mjs';
import { LANDMARK_SHADOW_ALPHA, LANDMARK_SHADOW_HEX, LANDMARK_SHADOW_TIERS, heightShadowLen, recastSilhouetteShadow } from '../landmarkShadow.mjs';
import { isMain } from '../../gfx/cli.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const PAL = JSON.parse(readFileSync(join(ROOT, 'assets/palettes/classic_s6.json'), 'utf8'));
const UNITS = JSON.parse(readFileSync(join(ROOT, 'assets/palettes/units.json'), 'utf8'));
const K = PAL.shared.black;
const [, D1, D2, D3, D4, D5, D6] = PAL.sand;
const STEEL = UNITS.navy_grey; // #1c2130 .. #cdd0cc
const OX = UNITS.crane_oxide;
const LM_DIR = join(ROOT, 'assets/sprites/classic_s6-landmarks');
const SHADOW_ALPHA = LANDMARK_SHADOW_ALPHA;
/** Unified 45-degree lower-right shadow lengths (px) by object height tier. */
const S6_SHADOW_LEN = {
  v8p_lm_s6_supply_dump: LANDMARK_SHADOW_TIERS.low,
  v8p_lm_s6_tents: LANDMARK_SHADOW_TIERS.lowMed,
  v8p_lm_s6_well: LANDMARK_SHADOW_TIERS.lowMed,
  v8p_lm_s6_obelisk: LANDMARK_SHADOW_TIERS.medium,
  v8p_lm_s6_radar_bastion: LANDMARK_SHADOW_TIERS.medTall,
  v8p_lm_s6_watchtower: LANDMARK_SHADOW_TIERS.tall,
};

const hash = (a, b, salt = 0) => {
  let h = (a * 374761393 + b * 668265263 + salt * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};
const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const newImg = (w, h) => ({ width: w, height: h, data: new Uint8Array(w * h * 4) });
const hexOf = (d, o) => `#${[0, 1, 2].map((k) => d[o + k].toString(16).padStart(2, '0')).join('')}`;
const inPoly = (pts, x, y) => {
  let c = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i], [xj, yj] = pts[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
};
const L = (() => { const v = [-0.55, -0.55, 0.63]; const n = Math.hypot(...v); return v.map((c) => c / n); })();
const lam = (nx, ny, nz) => nx * L[0] + ny * L[1] + nz * L[2];
const steelOf = (l) => (l > 0.8 ? STEEL[4] : l > 0.5 ? STEEL[3] : l > 0.15 ? STEEL[2] : STEEL[1]);

/** The wreck: returns an RGBA image with the baked shadow. */
export function codedWreckV2() {
  const W = 76, H = 66;
  const col = new Array(W * H).fill(null), ht = new Float32Array(W * H), metal = new Uint8Array(W * H);
  const set = (x, y, c, h, m = 1) => { if (x < 0 || y < 0 || x >= W || y >= H) return; const p = y * W + x; col[p] = c; ht[p] = h; metal[p] = m; };
  // fuselage axis: tail (13, 40) -> nose (47, 12); a = unit axis, n = normal toward the south-east (lee) side
  const T0 = [17, 50], N0 = [51, 22];
  const len = Math.hypot(N0[0] - T0[0], N0[1] - T0[1]);
  const a = [(N0[0] - T0[0]) / len, (N0[1] - T0[1]) / len], n = [-a[1], a[0]]; // n points down-right
  const toLocal = (x, y) => { const dx = x + 0.5 - T0[0], dy = y + 0.5 - T0[1]; return [dx * a[0] + dy * a[1], dx * n[0] + dy * n[1]]; };
  const toXY = (s, t) => [T0[0] + a[0] * s + n[0] * t, T0[1] + a[1] * s + n[1] * t];

  // 1. starboard wing (exposed, lee side): swept, torn tip; lies flat (h 2)
  const wing = [toXY(17, 3), toXY(27, 3), toXY(21, 17), toXY(18, 19), toXY(15, 16), toXY(14, 18), toXY(12, 14)];
  // 2. tailplane stubs
  const tailS = [toXY(1, 3), toXY(6, 3), toXY(3, 9), toXY(0, 9)];
  const tailP = [toXY(1, -3), toXY(6, -3), toXY(3, -8), toXY(0, -8)];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const X = x + 0.5, Y = y + 0.5;
    if (inPoly(wing, X, Y)) {
      const [s, t] = toLocal(x, y);
      const seam = Math.round(s + t * 0.6) % 5 === 0;
      set(x, y, seam ? STEEL[2] : STEEL[3], 2);
      if (hash(x >> 1, y >> 1, 81) < 0.16 && t > 6) set(x, y, OX[1], 2); // scorch
    } else if (inPoly(tailS, X, Y) || inPoly(tailP, X, Y)) set(x, y, STEEL[3], 3);
  }
  // 3. fuselage tube, radius 4.6, tapering to the tail
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const [s, t] = toLocal(x, y);
    if (s < -1 || s > len + 2) continue;
    const r = 4.6 * Math.min(1, 0.62 + s / 22);
    if (Math.abs(t) >= r) continue;
    const nt = t / r, nz = Math.sqrt(1 - nt * nt);
    const nx = n[0] * nt, ny = n[1] * nt;
    let c = steelOf(lam(nx, ny, nz));
    if (Math.round(s) % 7 === 0 && s > 3) c = Math.abs(nt) < 0.5 ? STEEL[2] : STEEL[1]; // panel seams (frames)
    set(x, y, c, 5 + 2 * nz);
  }
  // 4. torn hull: a ragged hole behind the cockpit, oxide-burnt rim
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const [s, t] = toLocal(x, y);
    const e = ((s - 20) / 3.2) ** 2 + ((t + 0.6) / 2.1) ** 2 + 0.25 * hash(x, y, 83);
    if (e < 0.75) set(x, y, K, 4); else if (e < 1.25 && metal[y * W + x]) set(x, y, e < 1 ? OX[2] : OX[1], ht[y * W + x]);
  }
  // 5. vertical fin standing up at the tail: a 2 px blade along the axis, tall (h 12)
  for (let s = -1; s <= 6; s += 0.5) for (const t of [-0.5, 0.5]) {
    const [x, y] = toXY(s, t);
    set(Math.floor(x), Math.floor(y), t < 0 ? STEEL[4] : STEEL[2], 12 - s);
  }
  // 6. drift: a wind-carved crest along the fuselage's windward (north-west) side, burying the nose and port wing.
  //    crest line = t = -crestOff(s) (just off the hull), the slope runs upwind; over the nose (s > 23) it covers the
  //    hull and spills to the lee as a slip face.
  const sm = (e0, e1, v) => { const k = Math.max(0, Math.min(1, (v - e0) / (e1 - e0))); return k * k * (3 - 2 * k); };
  // crest curve t = tc(s): just off the hull's windward side, then across the hull to bury the nose, a horn at the end
  const tc = (s) => -5.4 + 9 * sm(21, 29, s) - 5 * sm(40, 47, s);
  const depth = (s) => 9 + 6 * Math.sin(Math.min(1, Math.max(0, (s - 2) / 44)) * Math.PI);
  const sMin = 2, sMax = len + 6;
  const buried = (s) => s > 26.5; // the hull is under the sand from here to the nose
  const drift = new Array(W * H).fill(null);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const [s, t] = toLocal(x, y);
    const e0 = Math.min(1, (s - sMin) / 9, (sMax - s) / 9), env = e0 > 0 ? Math.sqrt(e0 * (2 - e0)) : 0; // rounded ends
    if (env <= 0) continue;
    const c0 = tc(s), dW = c0 - t, D = depth(s) * env;
    if (dW >= 0 && dW <= D) {
      const f = dW / D; // 0 at the crest, 1 at the outer toe
      const q = (x * 0.82 + y * 0.57) * 1.1 + 1.1 * Math.sin((y * 0.82 - x * 0.57) / 5); // ripples run across the NW wind
      const line = ((Math.floor(q * 0.9) % 3) + 3) % 3 === 0;
      let c = null;
      if (dW < 1.2) c = D6;
      else if (f < 0.2) c = line ? D6 : D5;
      else if (f < 0.4) c = line ? D4 : D5;
      else if (f < 0.55) c = line ? D5 : hash(Math.floor(s / 3), Math.floor(q), 86) < 0.5 ? D4 : D5;
      else if (line && hash(Math.floor(s / 4), Math.floor(q), 85) < 0.75) c = D5; // feathered toe: ripples only
      if (c || buried(s)) drift[y * W + x] = c ?? D5;
    } else if (dW < 0 && s > 23) {
      // lee slip face where the drift spills over the nose (crisp under the crest, deep shade, broken toe)
      const slipW = (3 + (s - 23) * 0.3) * env;
      const d = -dW;
      if (d <= slipW) drift[y * W + x] = d < 1.6 ? D1 : d < slipW - 1.2 ? D2 : hash(x, y, 87) < 0.6 ? D3 : null;
    }
  }
  for (let p = 0; p < W * H; p++) if (metal[p] && buried(toLocal(p % W, (p / W) | 0)[0]) && !drift[p]) { col[p] = null; metal[p] = 0; ht[p] = 0; }
  // port wingtip sticking out of the drift slope (lit edge + K under-edge)
  for (const [s, t, c] of [[16, -13, STEEL[4]], [17, -13, STEEL[3]], [18, -13, STEEL[3]], [16, -12, STEEL[3]], [17, -12, STEEL[2]], [18, -12, STEEL[2]], [19, -12, K], [17, -11, K], [18, -11, K]]) {
    const [x, y] = toXY(s, t);
    drift[Math.floor(y) * W + Math.floor(x)] = null;
    set(Math.floor(x), Math.floor(y), c, 3);
  }
  // compose: drift over metal where the drift covers the hull (the nose), metal elsewhere
  const out = newImg(W, H), sh = new Uint8Array(W * H);
  for (let p = 0; p < W * H; p++) {
    if (drift[p] && (!metal[p] || buried(toLocal(p % W, (p / W) | 0)[0]) || ht[p] <= 3)) { col[p] = drift[p]; metal[p] = 0; ht[p] = 0; }
    else if (drift[p] && !col[p]) { col[p] = drift[p]; ht[p] = 0; }
  }
  // selective outline: metal pixels with an open (non-metal) lower-right side and metal upper-left
  const isM = (x, y) => x >= 0 && y >= 0 && x < W && y < H && metal[y * W + x] === 1;
  const outl = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const p = y * W + x;
    if (!metal[p]) continue;
    const lr = !isM(x + 1, y) || !isM(x, y + 1) || !isM(x + 1, y + 1);
    const ul = isM(x - 1, y) && isM(x, y - 1);
    const drop = isM(x + 1, y + 1) && ht[p] - ht[(y + 1) * W + x + 1] >= 3;
    if ((lr && ul) || drop) outl[p] = 1;
  }
  // cast shadows from metal (45 degrees, length = height * LANDMARK_SHADOW_K)
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const p = y * W + x;
    if (!metal[p]) continue;
    const h = heightShadowLen(ht[p]);
    for (let k = 1; k <= h; k++) {
      const tx = x + k, ty = y + k;
      if (tx >= W || ty >= H) break;
      const q = ty * W + tx;
      if (metal[q] && heightShadowLen(ht[q]) >= h - k) continue;
      sh[q] = 1;
    }
  }
  const SHADE = { [D6]: D3, [D5]: D3, [D4]: D2, [D3]: D2, [D2]: D1, [D1]: D1 };
  for (let p = 0; p < W * H; p++) {
    const o = p * 4;
    let c = col[p];
    if (c && metal[p] && outl[p]) c = K;
    if (c && !metal[p] && sh[p]) c = SHADE[c] ?? c;
    if (c) out.data.set([...rgb(c), 255], o);
    else if (sh[p]) out.data.set([...rgb(LANDMARK_SHADOW_HEX), SHADOW_ALPHA], o);
  }
  return trim(out);
}

function trim(img) {
  let x0 = img.width, y0 = img.height, x1 = -1, y1 = -1;
  for (let y = 0; y < img.height; y++) for (let x = 0; x < img.width; x++) if (img.data[(y * img.width + x) * 4 + 3]) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  const w = x1 - x0 + 1, h = y1 - y0 + 1, o = newImg(w, h);
  for (let y = 0; y < h; y++) o.data.set(img.data.subarray(((y0 + y) * img.width + x0) * 4, ((y0 + y) * img.width + x0 + w) * 4), y * w * 4);
  return o;
}
function crop(img, x0, y0, w, h) {
  const o = newImg(w, h);
  for (let y = 0; y < h; y++) o.data.set(img.data.subarray(((y0 + y) * img.width + x0) * 4, ((y0 + y) * img.width + x0 + w) * 4), y * w * 4);
  return o;
}

const S6_RETONE = {
  '#6e3f26': PAL.sand[0], '#8c5232': PAL.sand[1], '#b67b48': PAL.sand[2], '#c99459': PAL.sand[3],
  '#d8a866': PAL.sand[4], '#dbb26c': PAL.sand[5], '#e4bc76': PAL.sand[5], '#f0d18e': PAL.sand[6], '#fae6b2': PAL.sand[7],
  '#9e8466': PAL.sand[8], '#c2aa86': PAL.sand[9], '#d2be9a': PAL.sand[10], '#d8c6a0': PAL.sand[10], '#d9cbb0': PAL.sand[11], '#ebdfbf': PAL.sand[11],
  '#3d2b25': PAL.ground[0], '#5d4334': PAL.ground[1], '#82634a': PAL.ground[2], '#a6825c': PAL.ground[3],
  '#5a3822': PAL.ground[4], '#7b5233': PAL.ground[5], '#9b6c42': PAL.ground[6], '#b98b57': PAL.ground[7],
};
function remapImg(img) {
  const out = { width: img.width, height: img.height, data: img.data.slice() };
  for (let p = 0; p < out.width * out.height; p++) {
    const o = p * 4;
    if (out.data[o + 3] !== 255) continue;
    const to = S6_RETONE[hexOf(out.data, o)];
    if (to) out.data.set(rgb(to), o);
  }
  return out;
}
// q6: Replace turret-ring lookalike `v8p_lm_s6_radar_bastion` (39x37 exact bounds) with a warm desert sandstone wind-catcher tower.
export function codedDesertWindTower() {
  const BW = 32, BH = 30;
  const img = newImg(BW, BH);
  const put = (x, y, hex) => {
    if (x < 0 || y < 0 || x >= BW || y >= BH) return;
    img.data.set([...rgb(hex), 255], (y * BW + x) * 4);
  };
  const rect = (x0, y0, w, h, hex) => { for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) put(x, y, hex); };
  const [T0, T1, T2] = PAL.structures.sandstone;
  const [W0, W1, W2, W3] = PAL.ground.slice(4, 8);
  const [D0, , , D3, D4, D5, D6] = PAL.sand;

  // Lower stepped mud-brick / sandstone terrace base (32x30 -> +7 SE shadow = 39x37 exact!)
  rect(0, 0, BW, BH, T1);
  rect(0, 0, BW, 2, D6);           // sunlit NW terrace parapet
  rect(0, 0, 2, BH, D6);
  rect(0, BH - 2, BW, 2, W1);      // shaded south masonry wall
  rect(BW - 2, 0, 2, BH, W1);      // shaded east masonry wall
  rect(0, BH - 1, BW, 1, K);       // crisp selective SE outline
  rect(BW - 1, 0, 1, BH, K);
  // Weathered sandstone slab seams + drifting sand corner on NW
  for (let x = 3; x < BW - 3; x += 6) for (let y = 3; y < BH - 3; y++) put(x, y, T0);
  rect(2, 2, 10, 6, D5); rect(2, 2, 7, 3, D6);

  // Upper rectangular wind-catcher (badgir) tower offset NW — flat tiled roof with slatted timber vents (NO circular ring!)
  rect(6, 5, 19, 17, T2);
  rect(6, 5, 19, 2, D6);
  rect(6, 5, 2, 17, D6);
  rect(6, 21, 19, 1, K);
  rect(24, 5, 1, 17, K);
  // Cast shadow of upper tower onto lower sandstone terrace (3 px SE)
  for (let y = 8; y < 25; y++) for (let x = 25; x < 28; x++) put(x, y, W1);
  for (let x = 9; x < 28; x++) for (let y = 22; y < 25; y++) put(x, y, W1);
  // Slatted rectangular ventilation shafts & wooden roof rafters (distinctly architectural desert tower)
  rect(9, 8, 13, 10, W2);
  for (let y = 9; y <= 16; y += 2) {
    rect(10, y, 11, 1, D0); // cool recessed wind louver slats
    rect(10, y + 1, 11, 1, W3);
  }
  // Exposed timber beams along the parapet
  for (let x = 8; x <= 22; x += 4) { put(x, 6, W0); put(x, 20, W0); }
  // Small stacked supply sacks on SE terrace corner
  rect(20, 23, 6, 4, D4); rect(20, 23, 6, 1, D6); rect(20, 26, 6, 1, W0);

  return recastSilhouetteShadow(img, LANDMARK_SHADOW_TIERS.medTall);
}
// end q6

/** Repack: committed sprites (manifest order) with the wreck and wind-tower replaced; returns { png, manifest } buffers. */
export function landmarkFiles() {
  const man = JSON.parse(readFileSync(join(LM_DIR, 'manifest.json'), 'utf8'));
  const sheet0 = readPng(join(LM_DIR, man.image));
  const items = man.sprites.map((s) => ({
    s,
    img: s.id === 'v8p_lm_s6_wreck'
      ? codedWreckV2()
      : s.id === 'v8p_lm_s6_radar_bastion'
        ? codedDesertWindTower() // q6: non-lookalike desert wind-catcher tower
        : recastSilhouetteShadow(remapImg(crop(sheet0, s.x, s.y, s.w, s.h)), S6_SHADOW_LEN[s.id] ?? LANDMARK_SHADOW_TIERS.medium),
  }));
  const PAD = 2;
  let x = PAD, y = PAD, rowH = 0, Wd = 0;
  const at = items.map((it) => {
    if (x + it.img.width + PAD > 256) { x = PAD; y += rowH + PAD; rowH = 0; }
    const p = { x, y };
    x += it.img.width + PAD; rowH = Math.max(rowH, it.img.height); Wd = Math.max(Wd, x);
    return p;
  });
  const sheet = newImg(Wd, y + rowH + PAD);
  items.forEach((it, k) => { for (let yy = 0; yy < it.img.height; yy++) sheet.data.set(it.img.data.subarray(yy * it.img.width * 4, (yy + 1) * it.img.width * 4), ((at[k].y + yy) * sheet.width + at[k].x) * 4); });
  const sprites = items.map((it, k) => {
    const colors = new Set();
    for (let p = 0; p < it.img.width * it.img.height; p++) if (it.img.data[p * 4 + 3] === 255) colors.add(hexOf(it.img.data, p * 4));
    const wreck = it.s.id === 'v8p_lm_s6_wreck';
    return { ...it.s, x: at[k].x, y: at[k].y, w: it.img.width, h: it.img.height, ...(wreck ? { rawSource: 'coded:tools/artgen/stages/classic_s6_landmarks.mjs (f4 half-buried wreck)', colors: colors.size } : {}) };
  });
  const png = encodePng(sheet);
  const manifest = { ...man, generator: 'tools/artgen/stages/classic_s6.mjs (PixelLab v2 + clean; radar bastion coded) + classic_s6_landmarks.mjs (f4: wreck v2; a5: unified height-tiered #0b0d1a@150 shadows)', sprites };
  return { png, manifest: Buffer.from(`${JSON.stringify(manifest, null, 1)}\n`), sha: createHash('sha256').update(png).digest('hex') };
}

if (isMain(import.meta.url, { positionals: true })) {
  const { png, manifest } = landmarkFiles();
  writeFileSync(join(LM_DIR, 'landmarks.png'), png);
  writeFileSync(join(LM_DIR, 'manifest.json'), manifest);
  console.log(JSON.parse(manifest).sprites.map((s) => `${s.id} ${s.w}x${s.h} ${s.colors}c`).join(', '));
}
