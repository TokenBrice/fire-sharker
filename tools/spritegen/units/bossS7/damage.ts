import { mapMesh, recolor, rotZ, type Mesh } from '../../mesh.ts';
import { render, type Frame, type RenderSpec } from '../../render.ts';
import { alphaAt, blank, clearPx, hash, setPx } from '../bossS6/lib.ts';
import { heat, ice, iron, mat, O } from './metalwork.ts';

export type Damage = readonly (readonly [x: number, y: number, radius: number, tier: number])[];

export function finish(f: Frame) {
  // Only replace a singleton with an actual neighbour. Simultaneous swaps can leave
  // alternating pairs in narrow diagonal streaks, so resolve them in scan order.
  const pixels = new Uint32Array(f.rgba.buffer, f.rgba.byteOffset, f.w * f.h);
  for (let y = 0; y < f.h; y++) for (let x = 0; x < f.w; x++) {
    const i = y * f.w + x;
    if (!pixels[i]) continue;
    let same = false, best = 0, weight = 0;
    const votes = new Map<number, number>();
    for (let dy = -1; dy <= 1 && !same; dy++) for (let dx = -1; dx <= 1; dx++) {
      if ((!dx && !dy) || !alphaAt(f, x + dx, y + dy)) continue;
      const c = pixels[i + dy * f.w + dx]!;
      if (c === pixels[i]) { same = true; break; }
      const n = (votes.get(c) ?? 0) + (dx && dy ? 1 : 2);
      votes.set(c, n);
      if (n > weight) { best = c; weight = n; }
    }
    if (!same) pixels[i] = best;
  }
  return f;
}

/** Armour spalls with an exposed edge, torn internal ribs, and incandescent slag. */
export function scars(hull: Frame, spec: RenderSpec, damage: Damage, tier: number, out = blank(hull.w, hull.h)) {
  for (const [cx, cy, r, n] of damage) {
    if (tier < n) continue;
    for (let j = -r - 5; j <= r + 5; j++) for (let i = -r - 5; i <= r + 5; i++) {
      const x = cx + spec.ax + i, y = cy + spec.ay + j;
      if (!alphaAt(hull, x, y)) continue;
      const d = Math.hypot(i + 0.22 * j, j * 1.17) + 2.8 * hash(x >> 1, y >> 1, n);
      if (d > r + 3) continue;
      if (d > r + 1) setPx(out, x, y, iron, 1);
      else if (d > r - 0.6 && i + j < 0) setPx(out, x, y, iron, 4);
      else if (d < r * 0.64 && tier >= 2) setPx(out, x, y, heat, i < 0 ? 2 : 3);
      else setPx(out, x, y, iron, (i + j + 16) % 5 === 0 ? 2 : 0);
    }
  }
  return out;
}

/** Split the 3D model at a raking fracture. Each half sags and yaws independently.
 * A second raster pass lights the sheared walls and collapsed superstructure. */
export function breakUp(mesh: Mesh, spec: RenderSpec, damage: Damage, slope: number, seed: number) {
  const f = blank(spec.w, spec.h);
  const seam = (y: number) => y * slope + Math.sin(0.19 * y + seed) * 4 + (hash(y >> 1, seed) - 0.5) * 5;
  for (const s of [-1, 1]) {
    const burnt = recolor(mesh, t => mat(t.mat === iron ? 'crane_gunmetal' : iron, Math.max(-2, t.bias - 1)));
    const bent = mapMesh(burnt, ([x, y, z]) => {
      const sy = y - O * z;
      const height = z * (Math.abs(x - sy * slope) < 21 ? 0.32 : 0.77);
      return [x + s * 3, sy + s * 3 + height * O, height];
    });
    const half = render(rotZ(bent, s * 0.065), spec);
    for (let y = 0; y < f.h; y++) for (let x = 0; x < f.w; x++) {
      const d = s * (x - spec.ax - seam(y - spec.ay));
      if (d < 2 || !alphaAt(half, x, y)) continue;
      const i = (y * f.w + x) * 4;
      f.rgba.set(half.rgba.subarray(i, i + 4), i);
      if (d < 5) setPx(f, x, y, heat, y % 11 < 4 ? 3 : 1);
      else if (d < 9) setPx(f, x, y, iron, y % 7 < 2 ? 3 : 0);
      else if (d < 14 && hash(x, y) < 0.28) clearPx(f, x, y);
    }
  }
  return scars(f, spec, damage, 3, f);
}

export function glow(cold: boolean) {
  const f = blank(31, 31);
  for (let y = 0; y < f.h; y++) for (let x = 0; x < f.w; x++) {
    const d = Math.hypot(x - 15, y - 15);
    if (d <= 15) setPx(f, x, y, cold ? ice : heat, Math.floor((cold ? 4 : 5) * (1 - d / 15)));
  }
  return f;
}

export function fire(k: number, big: boolean) {
  const w = big ? 19 : 13, h = big ? 27 : 17;
  const f = blank(w, h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const t = y / h;
    const dx = x - (w >> 1) - 1.7 * Math.sin(y * 0.34 + k * 1.57);
    const tongue = 0.18 * Math.sin(x * 1.2 + k * 1.57) * (1 - t);
    const d = Math.abs(dx) / w + Math.abs(t - 0.72) * 0.53 + tongue;
    if (d < 0.39) setPx(f, x, y, heat, d < 0.14 ? 4 : d < 0.26 ? 3 : d < 0.34 ? 2 : 1);
  }
  return f;
}

export function smoke(k: number) {
  const f = blank(27, 27);
  for (let i = 0; i < 6; i++) {
    const a = i * 2.4 + k * 0.4, r = 3 + k + (i % 3);
    const cx = 13 + Math.cos(a) * (2 + k), cy = 13 + Math.sin(a) * (2 + k);
    for (let y = 0; y < f.h; y++) for (let x = 0; x < f.w; x++) {
      if (Math.hypot(x - cx, y - cy) > r) continue;
      const v = (x + y - cx - cy) / r;
      setPx(f, x, y, 'crane_gunmetal', v < -0.85 ? 3 : v < -0.2 ? 2 : v < 0.8 ? 1 : 0);
    }
  }
  return f;
}
