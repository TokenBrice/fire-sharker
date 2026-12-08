// Parametric low-poly geometry for tools/spritegen (plan §5.2 Track L, step 1).
// Model space is in logical px: x right, y down (screen south), z up toward the camera.
// Every triangle carries a material id (a ramp name from assets/palettes/units.json) and a tone bias.

export type V3 = [number, number, number];
export type P2 = [number, number];

export interface Tri {
  readonly p: [V3, V3, V3];
  /** Optional per-vertex normals (smooth shading); flat face normal otherwise. */
  readonly n?: [V3, V3, V3];
  readonly mat: string;
  /** Ramp-step offset applied after lighting (+1 = one step lighter). */
  readonly bias: number;
}

export type Mesh = Tri[];

export interface MatOpts {
  readonly mat: string;
  readonly bias?: number;
}

const tri = (a: V3, b: V3, c: V3, m: MatOpts, n?: [V3, V3, V3]): Tri =>
  n ? { p: [a, b, c], n, mat: m.mat, bias: m.bias ?? 0 } : { p: [a, b, c], mat: m.mat, bias: m.bias ?? 0 };

export function quad(a: V3, b: V3, c: V3, d: V3, m: MatOpts): Tri[] {
  return [tri(a, b, c, m), tri(a, c, d, m)];
}

/** Ear-clipping triangulation of a simple polygon (either winding). Returns index triples. */
export function triangulate(poly: readonly P2[]): [number, number, number][] {
  const n = poly.length;
  let area = 0;
  for (let i = 0; i < n; i++) {
    const a = poly[i]!, b = poly[(i + 1) % n]!;
    area += a[0] * b[1] - b[0] * a[1];
  }
  const sign = area >= 0 ? 1 : -1;
  const idx = poly.map((_, i) => i);
  const out: [number, number, number][] = [];
  const cross = (o: P2, a: P2, b: P2) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const inTri = (p: P2, a: P2, b: P2, c: P2) => {
    const d1 = cross(a, b, p) * sign, d2 = cross(b, c, p) * sign, d3 = cross(c, a, p) * sign;
    return d1 > 1e-9 && d2 > 1e-9 && d3 > 1e-9;
  };
  let guard = 0;
  while (idx.length > 3 && guard++ < 1000) {
    let clipped = false;
    for (let i = 0; i < idx.length; i++) {
      const i0 = idx[(i + idx.length - 1) % idx.length]!, i1 = idx[i]!, i2 = idx[(i + 1) % idx.length]!;
      const a = poly[i0]!, b = poly[i1]!, c = poly[i2]!;
      if (cross(a, b, c) * sign <= 1e-9) continue;
      let ok = true;
      for (const j of idx) if (j !== i0 && j !== i1 && j !== i2 && inTri(poly[j]!, a, b, c)) { ok = false; break; }
      if (!ok) continue;
      out.push([i0, i1, i2]);
      idx.splice(i, 1);
      clipped = true;
      break;
    }
    if (!clipped) break;
  }
  if (idx.length === 3) out.push([idx[0]!, idx[1]!, idx[2]!]);
  return out;
}

/**
 * Extrude a planform polygon (XY) from z0 to z1. The top face can be inset toward the centroid (`topScale`)
 * and shifted (`topShift`), which gives chamfered armour, sloped glacis plates and tapered superstructures.
 */
export function prism(
  poly: readonly P2[],
  z0: number,
  z1: number,
  m: MatOpts & { readonly topScale?: number | P2; readonly topShift?: P2; readonly sideMat?: MatOpts },
): Mesh {
  const ts = m.topScale ?? 1;
  const [sx, sy] = typeof ts === 'number' ? [ts, ts] : ts;
  const [dx, dy] = m.topShift ?? [0, 0];
  let cx = 0, cy = 0;
  for (const p of poly) { cx += p[0]; cy += p[1]; }
  cx /= poly.length; cy /= poly.length;
  const top: P2[] = poly.map((p) => [cx + (p[0] - cx) * sx + dx, cy + (p[1] - cy) * sy + dy]);
  const out: Mesh = [];
  for (const [a, b, c] of triangulate(top)) {
    out.push(tri([...top[a]!, z1], [...top[b]!, z1], [...top[c]!, z1], m));
  }
  const side = m.sideMat ?? m;
  for (let i = 0; i < poly.length; i++) {
    const j = (i + 1) % poly.length;
    out.push(...quad([...poly[i]!, z0], [...poly[j]!, z0], [...top[j]!, z1], [...top[i]!, z1], side));
  }
  return out;
}

export function rect(x0: number, y0: number, x1: number, y1: number): P2[] {
  return [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
}

export function ngon(cx: number, cy: number, rx: number, ry: number, n: number, phase = 0): P2[] {
  const out: P2[] = [];
  for (let i = 0; i < n; i++) {
    const a = phase + (i / n) * Math.PI * 2;
    out.push([cx + Math.cos(a) * rx, cy + Math.sin(a) * ry]);
  }
  return out;
}

export function box(x0: number, y0: number, x1: number, y1: number, z0: number, z1: number, m: MatOpts & { readonly topScale?: number | P2 }): Mesh {
  return prism(rect(x0, y0, x1, y1), z0, z1, m);
}

/**
 * Surface of revolution around an axis parallel to Y through (cx, ·, cz). `profile` is [y, radius] pairs.
 * `rz` squashes the vertical radius (oval fuselages). Smooth vertex normals give clean ramp bands after quantising.
 */
export function lathe(
  profile: readonly P2[],
  segs: number,
  m: MatOpts & { readonly cx?: number; readonly cz?: number; readonly rz?: number; readonly halfTop?: boolean; readonly smooth?: boolean },
): Mesh {
  const cx = m.cx ?? 0, cz = m.cz ?? 0, rz = m.rz ?? 1;
  const a0 = m.halfTop ? 0 : 0, a1 = m.halfTop ? Math.PI : Math.PI * 2;
  const ring = (i: number, k: number): { p: V3; n: V3 } => {
    const [y, r] = profile[i]!;
    const a = a0 + ((a1 - a0) * k) / segs;
    const c = Math.cos(a), s = Math.sin(a);
    // normal: radial, tilted by the profile slope
    const prev = profile[Math.max(0, i - 1)]!, next = profile[Math.min(profile.length - 1, i + 1)]!;
    const dr = next[1] - prev[1], dy = next[0] - prev[0] || 1e-6;
    const ny = -dr / dy;
    const nl = Math.hypot(c, s / rz, ny);
    return { p: [cx + c * r, y, cz + s * r * rz], n: [c / nl, ny / nl, s / rz / nl] };
  };
  const out: Mesh = [];
  for (let i = 0; i + 1 < profile.length; i++) {
    for (let k = 0; k < segs; k++) {
      const a = ring(i, k), b = ring(i, k + 1), c = ring(i + 1, k + 1), d = ring(i + 1, k);
      if (m.smooth === false) out.push(...quad(a.p, b.p, c.p, d.p, m));
      else {
        out.push(tri(a.p, b.p, c.p, m, [a.n, b.n, c.n]));
        out.push(tri(a.p, c.p, d.p, m, [a.n, c.n, d.n]));
      }
    }
  }
  return out;
}

export interface WingStation {
  /** Spanwise x of this station. */
  readonly x: number;
  /** Leading-edge y (forward = smaller y for a nose-up aircraft). */
  readonly le: number;
  /** Trailing-edge y. */
  readonly te: number;
  /** Top-surface height at the ridge (thickness). */
  readonly t: number;
}

/**
 * Cambered wing built from spanwise stations: two top facets (leading edge → ridge → trailing edge) and a flat
 * underside. The ridge sits at `ridge` of the chord. `dihedral` raises the wing by |x|·tan(angle).
 */
export function wing(stations: readonly WingStation[], z: number, m: MatOpts & { readonly ridge?: number; readonly dihedral?: number }): Mesh {
  const rf = m.ridge ?? 0.35, dh = Math.tan(((m.dihedral ?? 0) * Math.PI) / 180);
  const pts = stations.map((s) => {
    const zz = z + Math.abs(s.x) * dh;
    const ry = s.le + (s.te - s.le) * rf;
    return {
      le: [s.x, s.le, zz] as V3,
      ri: [s.x, ry, zz + s.t] as V3,
      te: [s.x, s.te, zz] as V3,
    };
  });
  const out: Mesh = [];
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i]!, b = pts[i + 1]!;
    out.push(...quad(a.le, b.le, b.ri, a.ri, m));
    out.push(...quad(a.ri, b.ri, b.te, a.te, m));
    out.push(...quad(a.le, b.le, b.te, a.te, m));
  }
  return out;
}

/** Mirror stations across x = 0 and join them into one wing (root station must be at x = 0 or near it). */
export function mirrorStations(half: readonly WingStation[]): WingStation[] {
  const left = [...half].reverse().map((s) => ({ ...s, x: -s.x }));
  return [...left, ...half.filter((s) => s.x !== 0)];
}

export function mapMesh(mesh: Mesh, f: (p: V3) => V3, fn?: (n: V3) => V3): Mesh {
  return mesh.map((t) => {
    const p: [V3, V3, V3] = [f(t.p[0]), f(t.p[1]), f(t.p[2])];
    return t.n && fn ? { ...t, p, n: [fn(t.n[0]), fn(t.n[1]), fn(t.n[2])] } : { p, mat: t.mat, bias: t.bias };
  });
}

export function translate(mesh: Mesh, d: V3): Mesh {
  return mapMesh(mesh, (p) => [p[0] + d[0], p[1] + d[1], p[2] + d[2]], (n) => n);
}

/** Rotate around the Z axis by `rad`, clockwise on screen (y down), around (ox, oy). */
export function rotZ(mesh: Mesh, rad: number, ox = 0, oy = 0): Mesh {
  const c = Math.cos(rad), s = Math.sin(rad);
  return mapMesh(
    mesh,
    (p) => [ox + (p[0] - ox) * c - (p[1] - oy) * s, oy + (p[0] - ox) * s + (p[1] - oy) * c, p[2]],
    (n) => [n[0] * c - n[1] * s, n[0] * s + n[1] * c, n[2]],
  );
}

/** Roll around the Y (longitudinal) axis at height `oz`; negative `rad` drops the left (-x) wing. */
export function rotY(mesh: Mesh, rad: number, oz = 0): Mesh {
  const c = Math.cos(rad), s = Math.sin(rad);
  return mapMesh(
    mesh,
    (p) => [p[0] * c - (p[2] - oz) * s, p[1], oz + p[0] * s + (p[2] - oz) * c],
    (n) => [n[0] * c - n[2] * s, n[1], n[0] * s + n[2] * c],
  );
}

/** Pitch around the X axis (nose up/down) at (oy, oz). */
export function rotX(mesh: Mesh, rad: number, oy = 0, oz = 0): Mesh {
  const c = Math.cos(rad), s = Math.sin(rad);
  return mapMesh(
    mesh,
    (p) => [p[0], oy + (p[1] - oy) * c - (p[2] - oz) * s, oz + (p[1] - oy) * s + (p[2] - oz) * c],
    (n) => [n[0], n[1] * c - n[2] * s, n[1] * s + n[2] * c],
  );
}

export function recolor(mesh: Mesh, f: (t: Tri) => MatOpts | null): Mesh {
  const out: Mesh = [];
  for (const t of mesh) {
    const m = f(t);
    if (m) out.push({ ...t, mat: m.mat, bias: m.bias ?? 0 });
  }
  return out;
}
