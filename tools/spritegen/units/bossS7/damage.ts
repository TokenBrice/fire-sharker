import { mapMesh, recolor, rotZ, type Mesh } from '../../mesh.ts';
import { RAMPS, render, type Frame, type RenderSpec } from '../../render.ts';
import { alphaAt, blank, clearPx, hash, rampAt, setPx } from '../bossS6/lib.ts';
import { gunmetal, heat, ice, iron, mat, O } from './metalwork.ts';

export type ScarShape = 'crater' | 'breach' | 'streak';
export type DamageSpot = readonly [
  x: number,
  y: number,
  radius: number,
  tier: 1 | 2 | 3,
  shape?: ScarShape,
  angle?: number,
];
export type Damage = readonly DamageSpot[];

export function finish(f: Frame) {
  // Remove single-pixel orphans (replacing with dominant neighbor or clearing isolated 1px dots).
  const pixels = new Uint32Array(f.rgba.buffer, f.rgba.byteOffset, f.w * f.h);
  for (let pass = 0; pass < 2; pass++) {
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
      if (!same) pixels[i] = weight > 0 ? best : 0;
    }
  }
  return f;
}

/** Merge rarest colors in an RGBA frame until <= max unique colors remain (keeps wrecks <= 24 colors). */
function capRgbaColors(f: Frame, max: number) {
  const pixels = new Uint32Array(f.rgba.buffer, f.rgba.byteOffset, f.w * f.h);
  const luma = (c: number) => 0.299 * (c & 255) + 0.587 * ((c >> 8) & 255) + 0.114 * ((c >> 16) & 255);
  for (;;) {
    const counts = new Map<number, number>();
    for (let i = 0; i < pixels.length; i++) {
      const c = pixels[i]!;
      if (!c) continue;
      counts.set(c, (counts.get(c) ?? 0) + 1);
    }
    if (counts.size <= max) return f;
    let rare = 0, rareN = Infinity;
    for (const [c, n] of counts) {
      // Never fold #0b0d1a outline (little-endian 0xff1a0d0b).
      if (c === 0xff1a0d0b) continue;
      if (n < rareN || (n === rareN && c < rare)) { rare = c; rareN = n; }
    }
    let best = 0, bestD = Infinity;
    const rl = luma(rare);
    for (const c of counts.keys()) {
      if (c === rare) continue;
      const d = Math.abs(luma(c) - rl);
      if (d < bestD || (d === bestD && c < best)) { best = c; bestD = d; }
    }
    for (let i = 0; i < pixels.length; i++) if (pixels[i] === rare) pixels[i] = best;
  }
}

function defaultShape(index: number, tier: number): ScarShape {
  if (tier === 1) return index % 2 === 0 ? 'crater' : 'streak';
  if (tier === 2) return index % 2 === 0 ? 'breach' : 'crater';
  return index % 3 === 0 ? 'breach' : index % 3 === 1 ? 'streak' : 'crater';
}

/**
 * Multi-shape structural hull damage:
 *  - 'crater': radial plate-tear crater with jagged 7-sector outline, bright bare-iron peeled lip, dark cavity & radial cracks
 *  - 'breach': petalled shell breach revealing internal structural iron ribs over a glowing internal cavity
 *  - 'streak': long directional kinetic scorch gash with scraped lit upper edge, charred trench & soot wake
 * At tier 3, breaches & streaks carve deep contour-breaking structural damage (>= 450 px opening).
 */
export function scars(
  hull: Frame,
  spec: RenderSpec,
  damage: Damage,
  tier: number,
  out = blank(hull.w, hull.h),
  seed = 7,
  hotMat = heat,
  fissures: readonly (readonly (readonly [number, number])[])[] = [],
) {
  const darkenHull = (x: number, y: number, drop = 1) => {
    const c = rampAt(hull, x, y);
    if (!c) return;
    setPx(out, x, y, c[0], Math.max(0, c[1] - drop));
  };

  for (let idx = 0; idx < damage.length; idx++) {
    const [cx, cy, rawR, n, explicitShape, explicitAngle] = damage[idx]!;
    if (tier < n) continue;
    const shape = explicitShape ?? defaultShape(idx, n);
    const angle = explicitAngle ?? (((idx * 1.13 + seed * 0.47) % 2.4) - 1.2);
    const r = rawR + (tier >= 3 && n === 3 ? 2.5 : tier >= 2 && n === 2 ? 1.2 : 0);

    if (shape === 'crater') {
      // Radial plate-tear crater with angular jagged sectors and radiating stress cracks.
      const bound = Math.ceil(r + 8);
      for (let j = -bound; j <= bound; j++) for (let i = -bound; i <= bound; i++) {
        const x = cx + spec.ax + i, y = cy + spec.ay + j;
        if (!alphaAt(hull, x, y)) continue;
        const ang = Math.atan2(j, i);
        const sec = Math.floor(((ang + Math.PI) / (Math.PI * 2)) * 7) % 7;
        const jag = (hash(sec + idx * 13, seed + n * 7) - 0.5) * r * 0.58;
        const d = Math.max(Math.abs(i), Math.abs(j)) * 0.45 + Math.hypot(i, j) * 0.55 + jag + (hash(x, y, seed + idx) - 0.5) * 1.1;
        const holeR = r * 0.92;
        if (d < holeR) {
          const facing = i + j;
          if (d > holeR - 1.4) setPx(out, x, y, iron, facing <= 0 ? 4 : 1);
          else if (d < holeR * 0.46 && n >= 2) setPx(out, x, y, hotMat, facing < 0 ? 3 : 2);
          else if (facing < -holeR * 0.25) setPx(out, x, y, iron, 0);
          else setPx(out, x, y, iron, ((i - j + 32) % 4 === 0) ? 2 : 1);
        } else if (d < r + 3.2) {
          darkenHull(x, y, d < r + 1.4 ? 2 : 1);
        } else {
          // 3 radial plate-tear stress cracks extending outside the crater rim.
          const dist = Math.hypot(i, j);
          if (dist < r * 1.85) {
            for (let ray = 0; ray < 3; ray++) {
              const ra = angle + ray * 2.09 + 0.3;
              const diff = Math.abs(Math.atan2(Math.sin(ang - ra), Math.cos(ang - ra)));
              if (diff * dist < 0.85) {
                setPx(out, x, y, iron, dist < r * 1.35 ? 0 : 1);
                break;
              }
            }
          }
        }
      }
    } else if (shape === 'breach') {
      // Irregular petalled shell breach revealing exposed internal structural ribs over a hot cavity.
      const ca = Math.cos(angle), sa = Math.sin(angle);
      const rx = r * 1.4, ry = r * 1.02;
      const bound = Math.ceil(rx + 8);
      for (let j = -bound; j <= bound; j++) for (let i = -bound; i <= bound; i++) {
        const x = cx + spec.ax + i, y = cy + spec.ay + j;
        if (!alphaAt(hull, x, y)) continue;
        const u = i * ca + j * sa;
        const v = -i * sa + j * ca;
        const ang = Math.atan2(v, u);
        // Asymmetric torn armor petals (irregular angular sectors + subtle harmonic) — never starfish-symmetric.
        const sec = Math.floor(((ang + Math.PI) / (Math.PI * 2)) * 6) % 6;
        const petal = (hash(sec + idx * 17, seed + 5) - 0.45) * 0.34 + 0.11 * Math.cos(3 * ang + seed + idx);
        const normD = Math.hypot(u / rx, v / ry) - petal + (hash(x, y, seed + n * 19) - 0.5) * 0.14;
        if (normD < 0.94) {
          const facing = i + j;
          const rib = ((Math.round(v) + 16) % 3 === 0);
          if (normD > 0.78) {
            // Peeled armor petal edges: bright torn metal on lit rim, shadow on far rim.
            setPx(out, x, y, iron, facing <= 0 ? 4 : 1);
          } else if (rib) {
            // Internal structural girder ribs crossing the breach cavity.
            setPx(out, x, y, iron, facing < 0 ? 3 : 2);
          } else if (normD < 0.54 && tier >= 2) {
            setPx(out, x, y, hotMat, normD < 0.28 ? 4 : 3);
          } else {
            setPx(out, x, y, iron, 0);
          }
        } else if (normD < 1.26) {
          darkenHull(x, y, normD < 1.08 ? 2 : 1);
        }
      }
    } else {
      // Long kinetic scorch streak / raking shell gash across armor plates.
      const ca = Math.cos(angle), sa = Math.sin(angle);
      const halfL = r * (n >= 3 ? 2.45 : 1.95);
      const halfW = Math.max(2.6, r * (n >= 3 ? 0.58 : 0.46));
      const bound = Math.ceil(halfL + 6);
      for (let j = -bound; j <= bound; j++) for (let i = -bound; i <= bound; i++) {
        const x = cx + spec.ax + i, y = cy + spec.ay + j;
        if (!alphaAt(hull, x, y)) continue;
        const u = i * ca + j * sa; // along streak (-halfL .. +halfL)
        const v = -i * sa + j * ca; // across streak
        if (Math.abs(u) > halfL + 4) continue;
        // Taper tail, widen impact head (+u).
        const t = (u + halfL) / (2 * halfL);
        const wAt = halfW * (0.35 + 0.85 * Math.sin(Math.min(1, Math.max(0, t)) * Math.PI * 0.82));
        const wob = (hash(Math.floor(u / 2) + idx * 7, seed + n * 11) - 0.5) * 1.4;
        const av = Math.abs(v + wob);
        if (Math.abs(u) <= halfL && av < wAt) {
          if (av > wAt - 1.25 && v < 0) setPx(out, x, y, iron, 4);
          else if (t > 0.62 && av < wAt * 0.55 && n >= 2) setPx(out, x, y, hotMat, t > 0.78 ? 3 : 2);
          else setPx(out, x, y, iron, av < wAt * 0.45 ? 0 : 1);
        } else if (Math.abs(u) <= halfL + 3 && av < wAt + 2.8) {
          darkenHull(x, y, av < wAt + 1.3 ? 2 : 1);
        }
      }
    }
  }

  // Tier 3 structural contour-breaking fissures that split hull armor plates out to the silhouette edge.
  if (tier >= 3) {
    for (let fIdx = 0; fIdx < fissures.length; fIdx++) {
      const poly = fissures[fIdx]!;
      for (let p = 0; p + 1 < poly.length; p++) {
        const [x0, y0] = poly[p]!, [x1, y1] = poly[p + 1]!;
        const steps = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0)) * 2;
        for (let k = 0; k <= steps; k++) {
          const x = Math.round(spec.ax + x0 + ((x1 - x0) * k) / steps);
          const y = Math.round(spec.ay + y0 + ((y1 - y0) * k) / steps);
          if (!alphaAt(hull, x, y)) continue;
          // 3-4 px wide contour-breaking gash with bright bare-iron lip and sparse hot core.
          setPx(out, x, y, iron, 0);
          if (alphaAt(hull, x - 1, y)) setPx(out, x - 1, y, iron, 4);
          if (alphaAt(hull, x + 1, y)) setPx(out, x + 1, y, ((k + fIdx * 5) % 9 < 3) ? hotMat : iron, ((k + fIdx * 5) % 9 < 3) ? 3 : 1);
          if (alphaAt(hull, x, y + 1)) setPx(out, x, y + 1, iron, 0);
          if (alphaAt(hull, x + 2, y)) darkenHull(x + 2, y, 2);
          if (alphaAt(hull, x - 2, y)) darkenHull(x - 2, y, 1);
        }
      }
    }
  }

  return out;
}

/**
 * Split the 3D model along a stage-unique raking fracture (`|slope| >= 0.35`).
 * Preserves 40-55% of each boss's own livery materials (darkened on their own ramps),
 * separates halves by 10 px with +-0.12 rad yaw, and carves jagged torn hull plates
 * with sparse seam heat glows (<= 25% of seam length).
 */
export function breakUp(
  mesh: Mesh,
  spec: RenderSpec,
  damage: Damage,
  slope: number,
  seed: number,
  hotMat = heat,
  fissures: readonly (readonly (readonly [number, number])[])[] = [],
) {
  const f = blank(spec.w, spec.h);
  const seam = (y: number) =>
    y * slope + Math.sin(0.14 * y + seed * 1.7) * 5.2 + (hash(y >> 2, seed * 3) - 0.5) * 6.5;

  // Preserve each material's OWN color ramp, darkening by 1 step instead of replacing with grey iron!
  const scorched = recolor(mesh, t => mat(t.mat, Math.max(-2, t.bias - 1)));
  // Unit normal to the fracture line (pointing from left half to right half).
  const nLen = Math.hypot(1, -slope);
  const nx = 1 / nLen;
  const ny = -slope / nLen;

  for (const s of [-1, 1] as const) {
    // Separate halves by 10 px total (±5 px along fracture normal) and yaw ±0.12 rad.
    const shiftX = s * (5.2 * nx + 1.2);
    const shiftY = s * (5.2 * ny + 1.8);
    const bent = mapMesh(scorched, ([x, y, z]) => {
      const sy = y - O * z;
      const distToSeam = Math.abs(x - sy * slope);
      const height = z * (distToSeam < 18 ? 0.52 : 0.86);
      return [x + shiftX, sy + shiftY + height * O, height];
    });
    const half = render(rotZ(bent, s * 0.12), spec);

    for (let y = 0; y < f.h; y++) for (let x = 0; x < f.w; x++) {
      const sy = y - spec.ay;
      const sx = x - spec.ax;
      // Torn jagged plate edge profile along the seam.
      const jag = (hash((x >> 2) + s * 19, (y >> 2) + seed * 11) - 0.5) * 5.0;
      const d = s * (sx - seam(sy)) + jag;
      // Wide 8-12 px physical separation gap between the two split halves.
      if (d < 4.5 || !alphaAt(half, x, y)) continue;

      const i = (y * f.w + x) * 4;
      f.rgba.set(half.rgba.subarray(i, i + 4), i);

      // Torn hull plate lip right along the fracture edge (4.5 <= d < 10.5).
      if (d < 6.8) {
        // Sparse localized ember pockets along <= 22% of seam length (never a continuous zigzag!).
        const pocket = ((y + seed * 13 + (s > 0 ? 11 : 0)) & 31);
        if (pocket < 5 && hash(x >> 1, y >> 1, seed + 29) < 0.72) {
          setPx(f, x, y, hotMat, pocket < 2 ? 3 : 2);
        } else {
          setPx(f, x, y, iron, s < 0 ? 3 : 1);
        }
      } else if (d < 10.5) {
        // Torn structural armor lip & occasional chewed plate notch.
        if (hash(x >> 1, y >> 1, seed + 41) < 0.24) {
          clearPx(f, x, y);
        } else if (hash(x, y, seed + 53) < 0.55) {
          setPx(f, x, y, iron, ((x + y) & 3) === 0 ? 2 : 0);
        }
      } else {
        // Selective soot blotching on the outer hull: darken only ~28% of pixels on their OWN ramp
        // so 45-55%+ of original livery pixels stay unmistakable!
        const blotch = Math.sin(x * 0.15 + seed * 2.1) + Math.sin(y * 0.13 - seed * 1.4);
        if (blotch > 0.72) {
          const c = rampAt(f, x, y);
          if (c && c[1] > 0) setPx(f, x, y, c[0], Math.max(0, c[1] - 1));
        }
      }
    }
  }

  return capRgbaColors(scars(f, spec, damage, 3, f, seed + 99, hotMat, fissures), spec.maxColours ?? 24);
}

/** Scorch a detached wreck chunk mesh while preserving its own livery ramp. */
export function renderChunk(
  mesh: Mesh,
  spec: RenderSpec,
  yawRad: number,
  seed: number,
  hotMat = heat,
): Frame {
  const darkened = recolor(mesh, t => mat(t.mat, Math.max(-2, t.bias - 1)));
  const f = render(rotZ(darkened, yawRad), spec);
  for (let y = 1; y < f.h - 1; y++) for (let x = 1; x < f.w - 1; x++) {
    if (!alphaAt(f, x, y)) continue;
    const edge = !alphaAt(f, x - 1, y) || !alphaAt(f, x + 1, y) || !alphaAt(f, x, y - 1) || !alphaAt(f, x, y + 1);
    if (edge && hash(x >> 1, y >> 1, seed) < 0.22) {
      setPx(f, x, y, hash(x, y, seed + 7) < 0.35 ? hotMat : iron, hash(x, y, seed + 13) < 0.5 ? 2 : 1);
    }
  }
  return f;
}

export function glow(cold: boolean, r = 15) {
  const s = r * 2 + 1;
  const f = blank(s, s);
  for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) {
    const d = Math.hypot(x - r, y - r);
    if (d <= r) setPx(f, x, y, cold ? ice : heat, Math.floor((cold ? 4 : 5) * (1 - d / r)));
  }
  return f;
}

export function colorGlow(rampName: string, r: number) {
  const n = RAMPS[rampName]!.length;
  const s = r * 2 + 1;
  const f = blank(s, s);
  for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) {
    const d = Math.hypot(x - r, y - r) / r;
    if (d > 1) continue;
    setPx(f, x, y, rampName, d < 0.32 ? n - 1 : d < 0.65 ? n - 2 : Math.min(1, n - 1));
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

/** 6-frame smoke / soot / bigsoot puffs with top-left lit rim and cool shaded underside. */
function puffBlob(f: Frame, cx: number, cy: number, r: number, rampName: string, base: number, holeSeed = 0) {
  const n = RAMPS[rampName]!.length;
  for (let y = Math.floor(cy - r - 1); y <= Math.ceil(cy + r + 1); y++) {
    for (let x = Math.floor(cx - r - 1); x <= Math.ceil(cx + r + 1); x++) {
      const d = Math.hypot(x - cx, y - cy);
      if (d > r) continue;
      if (holeSeed && hash(x, y, holeSeed) < 0.22 && d > r * 0.58) continue;
      const lit = (cx - x) + (cy - y) > r * 0.52;
      const shade = (x - cx) + (y - cy) > r * 0.58;
      setPx(f, x, y, rampName, Math.max(0, Math.min(n - 1, base + (lit ? 1 : shade ? -1 : 0))));
    }
  }
}

export function smoke(k: number, rampName = gunmetal, base = k < 2 ? 3 : 2, size = 22) {
  const f = blank(size, size);
  const c = size / 2;
  const r = 2.6 + k * (size > 24 ? 1.7 : 1.25);
  if (k < 4) {
    puffBlob(f, c, c, r, rampName, base, k >= 2 ? 31 + k : 0);
  } else {
    puffBlob(f, c - 3.2, c - 2.0, r * 0.58, rampName, Math.max(1, base - 1), 40 + k);
    puffBlob(f, c + 2.8, c + 1.8, r * 0.52, rampName, Math.max(1, base - 1), 50 + k);
    if (k === 4) puffBlob(f, c + 1.0, c - 4.0, r * 0.40, rampName, Math.max(1, base - 1));
  }
  return f;
}

export function soot(k: number, big: boolean) {
  return smoke(big ? k + 1 : k, 'dark_metal', 2, big ? 28 : 20);
}

/** Ground / deck blast scorch mark for wrecks and heavy hull impacts. */
export function scorch(variant: number) {
  const w = variant === 0 ? 36 : 28;
  const h = variant === 0 ? 28 : 22;
  const f = blank(w, h);
  const cx = w / 2, cy = h / 2;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const nx = (x - cx) / (w * 0.44);
    const ny = (y - cy) / (h * 0.44);
    const ang = Math.atan2(ny, nx);
    const jag = 0.18 * Math.sin(ang * 5 + variant * 2.1) + (hash(x >> 1, y >> 1, 71 + variant) - 0.5) * 0.24;
    const d = Math.hypot(nx, ny) + jag;
    if (d > 1) continue;
    setPx(f, x, y, d < 0.48 ? iron : 'foundry_iron', d < 0.48 ? 0 : d < 0.78 ? 1 : 2);
  }
  return f;
}

/** Livery-matched tumbling armor debris shards (connected 2x2+ shapes, zero orphans). */
export function debris(variant: number, paintMat: string, trimMat: string) {
  const f = blank(10, 10);
  const shapes: Record<number, readonly (readonly [number, number, string, number])[]> = {
    0: [
      [2, 4, iron, 4], [3, 4, iron, 3], [4, 3, paintMat, 3], [5, 3, paintMat, 2],
      [4, 4, paintMat, 2], [5, 4, paintMat, 1], [6, 4, iron, 0], [5, 5, iron, 0],
    ],
    1: [
      [3, 2, paintMat, 3], [4, 2, paintMat, 2], [3, 3, paintMat, 2], [4, 3, paintMat, 1],
      [5, 3, paintMat, 1], [4, 4, iron, 0], [5, 4, iron, 0], [5, 5, iron, 0],
    ],
    2: [
      [2, 2, trimMat, 3], [3, 2, trimMat, 3], [3, 3, trimMat, 2], [4, 3, trimMat, 2],
      [4, 4, trimMat, 1], [5, 4, iron, 0], [5, 5, iron, 0],
    ],
    3: [
      [3, 2, iron, 4], [4, 2, iron, 3], [3, 3, paintMat, 2], [4, 3, paintMat, 2],
      [5, 3, paintMat, 1], [4, 4, iron, 1], [5, 4, iron, 0],
    ],
  };
  for (const [x, y, m, t] of shapes[variant & 3]!) setPx(f, x, y, m, t);
  return f;
}

/** Electric / welding spark burst (each spoke is a connected 2+ px run so zero orphans). */
export function spark(k: number, rampName = 'marking_yellow') {
  const n = RAMPS[rampName]!.length;
  const hi = n - 1, mid = Math.max(0, n - 2);
  const f = blank(13, 13);
  if (k === 0) {
    for (const [x, y, t] of [
      [6, 6, hi], [5, 6, hi], [7, 6, hi], [6, 5, hi], [6, 7, hi],
      [4, 6, mid], [8, 6, mid], [6, 4, mid], [6, 8, mid],
    ] as const) setPx(f, x, y, rampName, t);
  } else if (k === 1) {
    for (const [x, y, t] of [
      [3, 3, mid], [4, 4, hi], [5, 5, hi], [6, 6, hi],
      [9, 3, mid], [8, 4, hi], [7, 5, hi],
      [3, 9, mid], [4, 8, hi], [5, 7, hi],
      [9, 9, mid], [8, 8, hi], [7, 7, hi],
    ] as const) setPx(f, x, y, rampName, t);
  } else {
    for (const [x, y, t] of [
      [2, 2, mid], [3, 3, mid], [9, 2, mid], [10, 3, mid],
      [2, 10, mid], [3, 9, mid], [9, 10, mid], [10, 9, mid],
    ] as const) setPx(f, x, y, rampName, t);
  }
  return f;
}

/** 3x3 indicator lamp frame (connected cross, zero orphans). */
export function lamp(rampName: string, on: boolean) {
  const n = RAMPS[rampName]!.length;
  const f = blank(3, 3);
  for (const [x, y] of [[1, 0], [0, 1], [1, 1], [2, 1], [1, 2]] as const) {
    setPx(f, x, y, rampName, on ? (x === 1 && y === 1 ? n - 1 : n - 2) : 1);
  }
  return f;
}
