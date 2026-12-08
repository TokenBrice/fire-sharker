// Shared helpers for the Classic Stage 4 boss `boss_c4_rail_dome` (v0.8 b4, Track L): materials, the segmented dome
// (an ellipsoid cap split into armour petals over a dark inner shell) and re-exports of the oblique-slab and 2D pixel
// helpers built for the Stage 3 boss (tools/spritegen/units/bossC3/lib.ts).
// Model space = logical px: x right, y down (screen south), z up toward the camera. Ramps from assets/palettes/units.json.

import type { Mesh, Tri, V3 } from '../../mesh.ts';

export {
  O, at, yo, slab, sbox, disc, oval, line, inPoly, rampAt, setPx, clearPx, alphaAt, blank, hash, cleanOrphans, mirrorOutline,
} from '../bossC3/lib.ts';

// Materials (ramp names in units.json). Few families, chosen to separate from the rust-brown gorge:
// cool gunmetal + pale plate (the lit masses), brass and red oxide (accents), hazard yellow, dark metal, core amber.
export const GM = { mat: 'crane_gunmetal' } as const;
export const GM_LT = { mat: 'crane_gunmetal', bias: 1 } as const;
export const GM_DK = { mat: 'crane_gunmetal', bias: -1 } as const;
export const PL = { mat: 'crane_plate' } as const; // shares four tones with crane_gunmetal, adds a near-white top
export const PL_LT = { mat: 'crane_plate', bias: 1 } as const;
export const BR = { mat: 'brass_bronze' } as const;
export const BR_LT = { mat: 'brass_bronze', bias: 1 } as const;
export const BR_DK = { mat: 'brass_bronze', bias: -1 } as const;
export const OX = { mat: 'crane_oxide' } as const;
export const OX_LT = { mat: 'crane_oxide', bias: 1 } as const;
export const OX_DK = { mat: 'crane_oxide', bias: -1 } as const;
export const HZ = { mat: 'marking_yellow' } as const;
export const DK = { mat: 'dark_metal' } as const;
export const DK_LT = { mat: 'dark_metal', bias: 1 } as const;
export const AM = { mat: 'core_amber' } as const;

type Mat = { readonly mat: string; readonly bias?: number };

/** Dome geometry shared by the hull (lower petals) and the crown sprite (the opening top cap). */
export interface DomeGeom {
  /** Model-space centre of the base ellipse. */
  readonly cx: number;
  readonly cy: number;
  readonly z0: number;
  readonly R: number;
  readonly H: number;
  readonly petals: number;
  /** Azimuth of the first petal seam (radians, 0 = east, y down). */
  readonly phase: number;
}

const ell = (g: DomeGeom, rr: number, a: number, dR = 0): { p: V3; n: V3 } => {
  const R = g.R + dR, H = g.H + dR;
  const r = Math.min(rr, R);
  const x = g.cx + Math.cos(a) * r, y = g.cy + Math.sin(a) * r;
  const z = g.z0 + H * Math.sqrt(Math.max(0, 1 - (r * r) / (R * R)));
  const n: V3 = [(x - g.cx) / (R * R), (y - g.cy) / (R * R), (z - g.z0) / (H * H)];
  const l = Math.hypot(...n) || 1;
  return { p: [x, y, z], n: [n[0] / l, n[1] / l, n[2] / l] };
};

/**
 * Petal band of the dome between radii r0..r1 (r measured in plan). Each petal leaves a `gap` (radians) at its seams
 * so the dark inner shell (`shell`) reads as a seam line. `open` tilts every petal outward about its outer hinge
 * (radians; the crown's opening), `lift` raises the band (model px). Smooth normals for clean ramp bands.
 */
export function domeBand(g: DomeGeom, r0: number, r1: number, m: Mat, o: { gap?: number; open?: number; rings?: number; segs?: number; only?: (i: number) => boolean } = {}): Mesh {
  const gap = o.gap ?? 0.05, rings = o.rings ?? 6, segs = o.segs ?? 5, open = o.open ?? 0;
  const out: Mesh = [];
  const step = (Math.PI * 2) / g.petals;
  for (let i = 0; i < g.petals; i++) {
    if (o.only && !o.only(i)) continue;
    const a0 = g.phase + i * step + gap / 2, a1 = g.phase + (i + 1) * step - gap / 2;
    const mid = (a0 + a1) / 2;
    const hinge = ell(g, r1, mid).p;
    const pt = (rr: number, a: number) => {
      const v = ell(g, rr, a);
      if (!open) return v;
      // rotate about the horizontal hinge axis tangent to the ring at the petal's outer edge
      const ux = -Math.sin(mid), uy = Math.cos(mid); // tangent axis (unit, in plan)
      const rot = (q: V3): V3 => {
        const d: V3 = [q[0] - hinge[0], q[1] - hinge[1], q[2] - hinge[2]];
        // Rodrigues around (ux, uy, 0) by +open (tilts the inner edge up and outward)
        const c = Math.cos(open), s = Math.sin(open);
        const k: V3 = [ux, uy, 0];
        const kd = k[0] * d[0] + k[1] * d[1];
        const cr: V3 = [k[1] * d[2], -k[0] * d[2], k[0] * d[1] - k[1] * d[0]];
        return [
          hinge[0] + d[0] * c + cr[0] * s + k[0] * kd * (1 - c),
          hinge[1] + d[1] * c + cr[1] * s + k[1] * kd * (1 - c),
          hinge[2] + d[2] * c + cr[2] * s,
        ];
      };
      return { p: rot(v.p), n: rot([v.n[0] + hinge[0], v.n[1] + hinge[1], v.n[2] + hinge[2]]).map((x, j) => x - hinge[j]!) as V3 };
    };
    for (let ri = 0; ri < rings; ri++) {
      const ra = r0 + ((r1 - r0) * ri) / rings, rb = r0 + ((r1 - r0) * (ri + 1)) / rings;
      for (let k = 0; k < segs; k++) {
        const aa = a0 + ((a1 - a0) * k) / segs, ab = a0 + ((a1 - a0) * (k + 1)) / segs;
        const A = pt(ra, aa), B = pt(ra, ab), C = pt(rb, ab), D = pt(rb, aa);
        const t = (p: { p: V3; n: V3 }[]): Tri => ({ p: [p[0]!.p, p[1]!.p, p[2]!.p], n: [p[0]!.n, p[1]!.n, p[2]!.n], mat: m.mat, bias: m.bias ?? 0 });
        if (ra > 1e-6) out.push(t([A, B, C]));
        out.push(t([A, C, D]));
      }
    }
  }
  return out;
}

/** Dark inner shell under the petals (shows through the seams), slightly smaller than the dome. */
export function domeShell(g: DomeGeom, r1: number, m: Mat): Mesh {
  return domeBand({ ...g, petals: 1, R: g.R - 0.7, H: g.H - 0.7 }, 0, Math.min(r1, g.R - 0.7), m, { gap: 0, rings: 6, segs: 24 });
}

/** Height of the dome surface at plan radius r. */
export const domeZ = (g: DomeGeom, r: number): number => g.z0 + g.H * Math.sqrt(Math.max(0, 1 - (r * r) / (g.R * g.R)));

/** Translate a mesh (used to build parts in hull coordinates and re-anchor them on their sockets). */
export function shift(mesh: Mesh, dx: number, dy: number, dz = 0): Mesh {
  return mesh.map((t) => ({ ...t, p: t.p.map(([x, y, z]) => [x + dx, y + dy, z + dz]) as [V3, V3, V3] }));
}
