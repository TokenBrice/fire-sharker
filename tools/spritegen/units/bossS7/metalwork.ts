// Track L metalwork shared by Core 7–10. Hull coordinates are screen-space roof positions.
// Turret meshes instead rotate about the unprojected socket, then receive the key light.
import { box, lathe, ngon, prism, rotZ, type Mesh, type P2 } from '../../mesh.ts';
import { render, type Decal, type RenderSpec } from '../../render.ts';
import { O, alphaAt, block, disc, hash, mirrorX, ring, sbox } from '../bossS6/lib.ts';
import { octo } from '../bossC10/lib.ts';

export { O, block, disc, hash, line, mirrorOutline, patch, ring, sbox, slab } from '../bossS6/lib.ts';
export { octo } from '../bossC10/lib.ts';
export type { Mesh, P2, Decal };
export const sides = [-1, 1] as const;
export type Side = typeof sides[number];
export const flank = (s: Side, p: P2[]) => s < 0 ? mirrorX(p) : p;
export const mat = (mat: string, bias = 0) => ({ mat, bias });
export const iron = 'citadel_iron', gold = 'brass_bronze', heat = 'core_amber', ice = 'jets_cyan';
export const spec = (w: number, h: number, ax = w >> 1, ay = h >> 1): RenderSpec => ({
  w, h, ax, ay, oblique: O, coverage: 6, contrast: 'punchy', edgeStep: 0.95, maxColours: 16,
  noCrease: [heat, ice],
});

export function armor(p: P2[], base: number, z: number, paint: string, bias = -1, bevel = 2, rim = paint) {
  return block(p, base, z, mat(iron, -1), mat(paint, bias), mat(rim, 1), bevel);
}

export function panel(x: number, y: number, w: number, h: number, base: number, z: number, paint: string, bias = -1, bevel = 2, rim = paint) {
  return armor(octo(x - w / 2, y - h / 2, x + w / 2, y + h / 2, Math.min(w, h) * 0.21), base, z, paint, bias, bevel, rim);
}

/** Raised lip around a recessed grille, with individual vanes casting shadows. */
export function vent(x: number, y: number, w: number, rows: number, z: number, trim: string, hot = false): Mesh {
  const h = rows * 3 + 3;
  const m = panel(x, y, w, h, z - 1, z + 2, iron, -3, 1, trim);
  for (let i = 0; i < rows; i++) {
    const py = y - h / 2 + 2 + 3 * i;
    m.push(...sbox(x - w / 2 + 2, py, x + w / 2 - 2, py + 1.6, z + 2, z + 2.6, hot ? mat(heat, 1) : mat(trim)));
  }
  return m;
}

/** Recessed mechanical turntable, keyed by the live socket (including the hull core pits). */
export function bearing(x: number, y: number, z: number, radius: number, paint: string, trim: string, n = 16): Mesh {
  return [
    ...armor(ring(x, y, radius, n), z - 4, z, paint, -1, 1.8, trim),
    ...disc(x, y, radius - 2.5, z, z + 0.4, mat(iron, -3), {}, n),
    ...disc(x, y, radius - 4.5, z + 0.4, z + 1.4, mat(paint, -1), { ts: 0.9 }, n),
  ];
}

export interface Livery {
  paint: string;
  trim: string;
  signal: string;
  facets: number;
}
export type Battery = 'mortar' | 'broadside' | 'lance' | 'shield' | 'twin' | 'trident' | 'sceptre';

export function battery(kind: Battery, side: Side, colors: Livery): Mesh {
  const { paint, trim, signal } = colors;
  const wide = kind === 'shield' || kind === 'mortar';
  const r = wide ? 12 : 10.5;
  const m = prism(ngon(0, 0, r, r, 20), 0, 2, { mat: iron, topScale: 0.9 });
  const plate = kind === 'trident' || kind === 'sceptre' ? gold : 'naval_steel';
  const shape = kind === 'shield' ? ngon(0, 0, 12, 11, 8, Math.PI / 8)
    : kind === 'sceptre' ? [[0, -12], [9, -5], [7, 8], [-7, 8], [-9, -5]] as P2[]
    : octo(1 - r, -10, r - 1, 8, kind === 'broadside' ? 2 : 4);
  m.push(...prism(shape, 2, 7, { mat: plate, topScale: [0.82, 0.77], sideMat: mat(trim) }));
  m.push(...box(-6, -6, 6, -3.5, 7, 7.5, mat(paint)));
  m.push(...box(4 * side - 2, -3, 4 * side + 2, 1, 7, 8.5, mat(trim, 1)));
  if (kind === 'shield') {
    // Bright shield vanes remain visible outside the armoured fairing.
    m.push(...box(-6, -6, 6, -3, 7.5, 8, mat(ice, 1)));
    for (const s of sides) m.push(...prism(octo(s * 11 - 3, -7, s * 11 + 3, 9, 2), 1, 8,
      { mat: trim, topScale: [0.68, 0.75] }), ...box(s * 11 - 1.5, -5, s * 11 + 1.5, 6, 8, 8.4, mat(ice)));
  }
  const barrels = kind === 'trident' || kind === 'broadside' ? [-4.8, 0, 4.8]
    : kind === 'twin' || kind === 'shield' || kind === 'mortar' ? [-3.6, 3.6] : [0];
  const radius = barrels.length === 1 ? 3.6 : kind === 'mortar' ? 2.8 : barrels.length === 3 ? 1.65 : 2.15;
  for (const bx of barrels) {
    const tip = (kind === 'trident' && bx === 0) || kind === 'sceptre' ? 30 : kind === 'mortar' ? 25 : 27;
    m.push(...lathe([[5, radius * 1.2], [10, radius * 1.2], [12, radius], [tip, radius]], 12,
      { mat: plate, cx: bx, cz: 5, rz: 0.86, bias: 1 }));
    m.push(...lathe([[tip - 4, radius * 1.25], [tip - 1, radius * 1.25], [tip, radius]], 10,
      { mat: trim, cx: bx, cz: 5, bias: 1 }));
    if (barrels.length === 1) m.push(...box(-1, 8, 1, tip - 4, 8, 9, mat(signal, 1)));
  }
  m.push(...box(-6, 2, 6, 7, 6, 8, { mat: plate, bias: 1, topScale: 0.8 }));
  return m;
}

export const gunSpec = { ...spec(68, 68, 34, 36), noCrease: [heat, ice, 'naval_steel', gold] };
export function direction(mesh: Mesh, d: number) {
  const f = render(rotZ(mesh, (d - 8) * Math.PI / 8), gunSpec);
  // When the barrels are parallel to the key, the raster outline wraps both long
  // edges of each diagonal. Carry a one-pixel reflected highlight down the west rail.
  if (d === 6 || d === 14) {
    const { w, h, rgba } = f;
    for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 2; x++) {
      if (!alphaAt(f, x, y) || alphaAt(f, x - 1, y) || !alphaAt(f, x + 1, y)) continue;
      const i = (y * w + x) * 4;
      if (Math.max(rgba[i]!, rgba[i + 1]!, rgba[i + 2]!) > 76) continue;
      for (let j = i + 4; j <= i + 12 && rgba[j + 3]; j += 4) {
        if (Math.max(rgba[j]!, rgba[j + 1]!, rgba[j + 2]!) < 120) continue;
        rgba.copyWithin(i, j, j + 4);
        break;
      }
    }
  }
  return f;
}

export function brokenSocket(s: Side, seed: number, r: number, trim: string): Mesh {
  const edge = ring(0, 0, r).map(([x, y], i): P2 => [x * (0.8 + 0.24 * hash(i, seed)), y]);
  const m = armor(edge, 0, 5, iron, -2, 1.6, trim);
  m.push(...disc(0, 0, r * 0.61, 5, 5.5, mat(iron, -3)));
  for (let j = 0; j < 8; j++) {
    const angle = j * 0.785 + seed;
    const x = Math.round(Math.cos(angle) * r * 0.65), y = Math.round(Math.sin(angle) * r * 0.65);
    m.push(...sbox(x - 2, y - 1, x + 2, y + 2, 5, 6 + hash(j, seed) * 6, mat(j % 3 ? iron : trim, -1)));
  }
  m.push(...sbox(-3, 0, 3, 3, 5.5, 6, mat(heat)), ...sbox(s * 2 - 1, -3, s * 2 + 1, 0, 5.5, 6, mat(heat, 1)));
  return m;
}

export function leaf(s: Side, r: number, colors: Livery): Mesh {
  const { paint, trim, signal } = colors;
  const m = panel(0, 0, r, r * 2 - 2, 0, 3, paint, -1, 1.4, trim);
  const x = -s * (r / 2 - 2);
  m.push(...sbox(x - 1, 3 - r, x + 1, r - 3, 3, 3.5, mat(signal, 1)));
  for (const y of [-r + 5, 0, r - 5]) m.push(...sbox(-r / 4, y - 1, r / 4, y + 1, 3, 4, mat(trim)));
  return m;
}

export function reactor(state: 'locked' | 'bay' | 'exposed', r: number, colors: Livery): Mesh {
  const { paint, trim, signal, facets } = colors;
  const m = bearing(0, 0, 4, r + 2, paint, trim, facets);
  if (state === 'locked') {
    for (const s of sides) {
      const arc: P2[] = [];
      for (let j = 0; j <= 8; j++) {
        const a = (j - 4) * Math.PI / 8;
        arc.push([1 + (r - 1) * Math.cos(a), r * Math.sin(a)]);
      }
      m.push(...armor(flank(s, arc), 5, 8, paint, -1, 1.4, trim));
      for (const y of [-5, 0, 5]) m.push(...sbox(s * r * 0.46 - 2, y - 1, s * r * 0.46 + 2, y + 1, 8, 9, mat(trim)));
    }
    m.push(...sbox(-1, 2 - r, 1, r - 2, 5, 8, mat(signal, 1)));
  } else {
    const open = state === 'exposed';
    m.push(...disc(0, 0, r - 2, 5, 6, mat(signal, open ? 0 : -2), {}, facets));
    m.push(...disc(0, 0, r - 4, 6, 8, mat(iron, -2), { ts: 0.87 }));
    m.push(...disc(0, 0, r * 0.54, 8, 11, mat(signal, open ? 2 : 0), { ts: 0.68 }, facets));
    for (let j = 0; j < 6; j++) {
      const a = j * Math.PI / 3;
      const x = Math.cos(a) * (r - 2), y = Math.sin(a) * (r - 2);
      m.push(...sbox(x - 1.7, y - 1.7, x + 1.7, y + 1.7, 6, 9, mat(trim), { ts: 0.75 }));
    }
  }
  return m;
}
