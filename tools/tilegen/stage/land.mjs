// Land value passes on the whole-stage code raster (first made for Classic Stage 2, r1a). Raster row R = worldY + 8
// (south first), so "screen down" is R - 1. A config's `landPass` composes these with its own codes.
import { hash, valueNoise } from './lattice.mjs';
import { distanceField } from './sea.mjs';

/**
 * Canopy and meadow:
 * - meadow (`isGrass`): a hard drop shadow (`shadowOf(code)`) where canopy lies up-left within `shadowLen` px
 *   (2 px straight up/left); tuft detail (`tufts.codes`) kept only inside sparse clusters of low-frequency noise and
 *   calmed to `tufts.to` elsewhere (`tufts: null` keeps every tuft);
 * - canopy (`isCanopy`): a lit rim (`rimLit`) on edges facing the light (up-left), a dark rim (`rimDark`) facing away.
 */
export function canopyAndMeadow(r, W, H, { isGrass, isCanopy, shadowOf, rimLit, rimDark, shadowLen = 3, tufts = null }) {
  const at = (x, R) => (x < 0 || x >= W || R < 0 || R >= H ? 0 : r[R * W + x]);
  const out = r.slice();
  let tuftCount = 0, shadow = 0;
  for (let R = 0; R < H; R++) for (let x = 0; x < W; x++) {
    const p = R * W + x, c = r[p], wy = R - 8;
    if (isGrass(c)) {
      let sh = false;
      for (let k = 1; k <= shadowLen && !sh; k++) sh = isCanopy(at(x - k, R + k)) || (k <= shadowLen - 1 && (isCanopy(at(x - k, R)) || isCanopy(at(x, R + k))));
      if (sh) { out[p] = shadowOf(c); shadow++; continue; }
      if (tufts && tufts.codes.includes(c) && valueNoise(x, wy, 22, 71) * 0.8 + valueNoise(x, wy, 7, 72) * 0.2 < (tufts.calmBelow ?? 0.68)) { out[p] = tufts.to; tuftCount++; }
      continue;
    }
    if (isCanopy(c)) {
      const upLeft = at(x - 1, R + 1), downRight = at(x + 1, R - 1);
      if (isGrass(at(x - 1, R)) || isGrass(at(x, R + 1)) || isGrass(upLeft)) out[p] = rimLit;
      else if (isGrass(at(x + 1, R)) || isGrass(at(x, R - 1)) || isGrass(downRight)) out[p] = rimDark;
    }
  }
  r.set(out);
  return { tufts: tuftCount, shadow };
}

/**
 * Paved-area decals (harbour aprons, airfields): low-contrast stains (`stain` blotches on `base`), tyre-mark pairs,
 * `helipads` painted rings with an "H" (`paint`) on the most open aprons (>= 400 px apart, clear of `landmarks`), and
 * one band of 45-degree hazard hatching (`hatch`) along the most open straight apron edge. `paved`: codes of the area.
 */
export function pavedDecals(r, W, H, { paved, base, stain, paint, landmarks = [], helipads = 2, hatch = true, tyreMarks = 400 }) {
  const N = W * H;
  const conc = new Uint8Array(N);
  for (let p = 0; p < N; p++) conc[p] = paved.includes(r[p]) ? 1 : 0;
  const dIn = distanceField(conc.map((v) => v ^ 1), W, H);
  let painted = 0;
  const put = (x, R, c) => { if (x >= 0 && x < W && R >= 0 && R < H && conc[R * W + x]) { r[R * W + x] = c; painted++; } };
  // stains: soft blotches, dithered edge
  for (let R = 0; R < H; R++) for (let x = 0; x < W; x++) {
    const p = R * W + x;
    if (!conc[p] || r[p] !== base || dIn[p] < 2) continue;
    const n = valueNoise(x, R, 11, 81) * 0.6 + valueNoise(x, R, 4, 82) * 0.4;
    if (n > 0.8 || (n > 0.77 && ((x + R) & 1) === 0)) r[p] = stain;
  }
  // tyre marks: pairs of gently curving tracks across open paving
  for (let k = 0; k < tyreMarks; k++) {
    const x0 = Math.floor(hash(k, 1, 91) * W), R0 = Math.floor(hash(k, 2, 91) * H);
    if (!conc[R0 * W + x0] || dIn[R0 * W + x0] < 8 || hash(k, 3, 91) > 0.25) continue;
    const ang = hash(k, 4, 91) * Math.PI, bend = (hash(k, 5, 91) - 0.5) * 0.06, len = 18 + Math.floor(hash(k, 6, 91) * 16);
    for (let t = 0; t < len; t++) {
      if (hash(k, t, 92) < 0.18) continue;
      const a = ang + bend * t;
      const x = x0 + Math.cos(a) * t, y = R0 + Math.sin(a) * t;
      const nx = -Math.sin(a) * 3, ny = Math.cos(a) * 3;
      for (const s of [0, 1]) { const xx = Math.round(x + nx * s), yy = Math.round(y + ny * s); if (dIn[yy * W + xx] >= 2) put(xx, yy, stain); }
    }
  }
  // helipads on the most open aprons (>= 400 px apart), clear of landmarks
  const lmRects = landmarks.map((l) => ({ x0: l.x - 4, x1: l.x + l.w + 4, R0: l.y - l.h + 8 - 4, R1: l.y + 8 + 4 }));
  const cands = [];
  for (let R = 20; R < H - 20; R += 2) for (let x = 18; x < W - 18; x += 2) {
    const d = dIn[R * W + x];
    if (d < 18) continue;
    if (lmRects.some((q) => x + 16 > q.x0 && x - 16 < q.x1 && R + 16 > q.R0 && R - 16 < q.R1)) continue;
    cands.push({ x, R, d });
  }
  cands.sort((a, b) => b.d - a.d || a.R - b.R || a.x - b.x);
  const pads = [];
  for (const c of cands) { if (pads.length < helipads && pads.every((q) => Math.abs(q.R - c.R) > 400)) pads.push(c); }
  for (const { x: cx, R: cR } of pads) {
    for (let dy = -15; dy <= 15; dy++) for (let dx = -15; dx <= 15; dx++) {
      const d = Math.hypot(dx + 0.5, dy + 0.5);
      if (d >= 11.5 && d < 13.5) put(cx + dx, cR + dy, paint);
      else if (d < 11.5) put(cx + dx, cR + dy, base);
    }
    // "H": two posts and a bar (rows run south-first, so dy > 0 is up the screen)
    for (let dy = -6; dy <= 6; dy++) { put(cx - 4, cR + dy, paint); put(cx - 3, cR + dy, paint); put(cx + 3, cR + dy, paint); put(cx + 4, cR + dy, paint); }
    for (let dx = -3; dx <= 3; dx++) { put(cx + dx, cR, paint); put(cx + dx, cR - 1, paint); }
  }
  // hazard hatching: a 5 px band of 45-degree stripes along the most open straight stretch of apron edge
  let best = null;
  if (hatch) {
    for (let R = 40; R < H - 80; R += 4) for (let x = 8; x < W - 60; x += 4) {
      let ok = 0;
      for (let t = 0; t < 56; t++) if (dIn[R * W + x + t] >= 4 && dIn[R * W + x + t] < 6 && dIn[(R + 6) * W + x + t] >= 8) ok++;
      if (ok === 56 && !pads.some((q) => Math.abs(q.R - R) < 40) && (!best || R > best.R)) best = { x, R };
    }
    if (best) for (let t = 0; t < 56; t++) for (let b = 0; b < 5; b++) if (((best.x + t + b) >> 1) % 3 === 0) put(best.x + t, best.R + b, paint);
  }
  return { paint: painted, pads: pads.map((q) => [q.x - 1, q.R - 8]), hatch: best && [best.x - 1, best.R - 8] };
}
