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
export const gunmetal = 'crane_gunmetal', weatheredSteel = 'navy_grey', crimsonOxide = 'livery_red';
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

export type Battery = 'mortar' | 'broadside' | 'lance' | 'shield' | 'twin' | 'sovereign_twin' | 'sovereign_lance';

/**
 * Livery-matched boss turret batteries for Core S7–S10:
 *  - S7 `mortar`: oxide/copper octagonal turret housing + dark gunmetal twin mortar barrels
 *  - S8 `broadside` / `lance`: storm-navy turret housing + weathered steel barrels + brass muzzle rings
 *  - S9 `shield` / `twin`: crane-gunmetal bastion housing + ochre armored cap + weathered steel barrels
 *  - S10 `sovereign_twin` / `sovereign_lance`: angular octagonal crimson-oxide body + pointed pentagon
 *    armored cowl along the aim vector, 1 px gold rim & muzzle rings, and dark crane-gunmetal barrels
 *    (twin r=2.4 with >=2 px dark gap forward; single r=3.6 with 4x6 muzzle brake aft).
 */
export function battery(kind: Battery, side: Side, colors: Livery): Mesh {
  const { trim, signal } = colors;
  const isS10 = kind === 'sovereign_twin' || kind === 'sovereign_lance';
  const isS9 = kind === 'shield' || kind === 'twin';
  const isS8 = kind === 'broadside' || kind === 'lance';

  if (isS10) {
    const m: Mesh = [];
    // Low iron barbette ring under the angular octagonal crimson-oxide turret body.
    m.push(...prism(ngon(0, 0, 11.5, 11.5, 8, Math.PI / 8), 0, 2.2, { mat: iron, bias: -1, topScale: 0.92 }));
    // Angular octagonal crimson-oxide body with 1 px gold rim along its beveled side skirt.
    m.push(...prism(ngon(0, -1, 11.2, 10.6, 8, Math.PI / 8), 2.2, 7.2, {
      mat: crimsonOxide, bias: 0, topScale: [0.84, 0.80], sideMat: mat(gold, 0),
    }));
    // Pointed pentagon armored cowl oriented along the +Y aim vector (south at d=08).
    const cowl: P2[] = [[0, 14.5], [7.8, 5.5], [6.4, -6.5], [-6.4, -6.5], [-7.8, 5.5]];
    m.push(...prism(cowl, 6.2, 9.2, {
      mat: crimsonOxide, bias: 0, topScale: [0.80, 0.82], sideMat: mat(iron, -1),
    }));
    // Thin 1 px gold dorsal trim rib & side sensor boss (restrained gold trim only).
    m.push(...box(-5.2, -5.2, 5.2, -3.6, 9.2, 9.8, mat(gold, 0)));
    m.push(...box(side * 4.5 - 1.5, -2.5, side * 4.5 + 1.5, 1.5, 9.2, 10.2, mat(gunmetal, 1)));

    if (kind === 'sovereign_twin') {
      // Twin heavy dark crane-gunmetal barrels: radius 2.4, centers at ±4.4 => 4.0 px dark gap (> 2 px at all angles).
      m.push(...box(-1.6, 5, 1.6, 15, 2.5, 5.0, mat(iron, -2)));
      for (const bx of [-4.4, 4.4]) {
        const tip = 29;
        m.push(...lathe([[7, 2.9], [12, 2.8], [13.5, 2.4], [tip, 2.4]], 12, {
          mat: gunmetal, cx: bx, cz: 5.2, rz: 0.88, bias: 1,
        }));
        // 1 px gold muzzle ring near barrel tip.
        m.push(...lathe([[tip - 3.6, 2.85], [tip - 1.4, 2.85], [tip - 0.6, 2.4]], 10, {
          mat: gold, cx: bx, cz: 5.2, bias: 0,
        }));
      }
    } else {
      // Single heavy lance barrel (radius 3.6) with a 4x6 muzzle brake and 1 px gold muzzle ring.
      const tip = 30;
      m.push(...lathe([[6, 4.1], [12, 4.0], [14, 3.6], [tip - 5, 3.6]], 14, {
        mat: gunmetal, cx: 0, cz: 5.4, rz: 0.88, bias: 1,
      }));
      // Recessed warm energy rail strip down barrel center.
      m.push(...box(-1.0, 12, 1.0, tip - 6, 8.6, 9.2, mat(heat, 1)));
      // 1 px gold collar ring before the muzzle brake.
      m.push(...lathe([[tip - 6.5, 4.1], [tip - 4.8, 4.1]], 12, {
        mat: gold, cx: 0, cz: 5.4, bias: 0,
      }));
      // 4x6 armored muzzle brake (two heavy side cheeks + top/bottom baffle plates).
      m.push(...box(-4.4, tip - 5, 4.4, tip + 1, 2.6, 8.2, { mat: gunmetal, bias: 1, topScale: 0.88 }));
      m.push(...box(-2.0, tip - 4, 2.0, tip + 1.2, 8.0, 8.7, mat(iron, -2)));
      m.push(...box(-4.4, tip - 1.4, 4.4, tip + 0.6, 8.0, 8.6, mat(gold, 0)));
    }
    return m;
  }

  // S7, S8, S9 livery-matched batteries (zero bleached naval_steel!).
  const wide = kind === 'shield' || kind === 'mortar';
  const r = wide ? 12.0 : 10.8;
  const m = prism(ngon(0, 0, r, r, 16), 0, 2.2, { mat: iron, bias: -1, topScale: 0.92 });

  // Housing & barrel materials matched to each boss's livery (and keeping machine color counts <= 32).
  const housingMat = isS8 ? 'navy_hull' : isS9 ? gunmetal : 'crane_oxide';
  const housingBias = isS8 ? 1 : isS9 ? 0 : 1;
  const capMat = isS9 ? 'livery_ochre' : isS8 ? weatheredSteel : 'crane_oxide';
  const capBias = isS9 ? 0 : isS8 ? 0 : 1;
  const barrelMat = isS8 ? weatheredSteel : gunmetal;
  const barrelBias = isS8 ? 0 : 1;
  const muzzleMat = isS8 ? gold : isS9 ? 'livery_ochre' : 'crane_oxide';
  const muzzleBias = isS8 ? 0 : isS9 ? 0 : 1;

  const shape = kind === 'shield'
    ? ngon(0, 0, 12.2, 11.2, 8, Math.PI / 8)
    : kind === 'mortar'
      ? ngon(0, -0.5, 12.0, 11.0, 8, Math.PI / 8)
      : octo(1 - r, -10.5, r - 1, 8.5, kind === 'broadside' ? 2.5 : 4.0);

  m.push(...prism(shape, 2.2, 7.2, {
    mat: housingMat, bias: housingBias, topScale: [0.84, 0.78], sideMat: mat(iron, -1),
  }));
  // Raised armored glacis cap & rangefinder boss.
  m.push(...box(-6.2, -6.2, 6.2, 2.4, 7.2, 8.5, { mat: capMat, bias: capBias, topScale: 0.84 }));
  m.push(...box(side * 4.2 - 2.0, -3.5, side * 4.2 + 2.0, 0.8, 8.2, 9.4, mat(trim, 0)));

  if (kind === 'shield') {
    // S9 sliding pod side emitter vanes (ochre armored cheeks + cyan shield coils).
    m.push(...box(-5.5, -5.8, 5.5, -3.2, 8.5, 9.1, mat(ice, 0)));
    for (const s of sides) {
      m.push(...prism(octo(s * 11 - 3, -7, s * 11 + 3, 9, 2), 1.5, 8.2, {
        mat: 'livery_ochre', bias: 0, topScale: [0.70, 0.76], sideMat: mat(iron, -1),
      }));
      m.push(...box(s * 11 - 1.4, -5, s * 11 + 1.4, 6, 8.2, 8.7, mat(ice, 0)));
    }
  }

  const barrels = kind === 'broadside' ? [-4.8, 0, 4.8]
    : kind === 'twin' || kind === 'shield' || kind === 'mortar' ? [-3.8, 3.8] : [0];
  const radius = barrels.length === 1 ? 3.5 : kind === 'mortar' ? 2.75 : barrels.length === 3 ? 1.7 : 2.25;
  for (const bx of barrels) {
    const tip = kind === 'lance' ? 29 : kind === 'mortar' ? 26 : 27.5;
    m.push(...lathe([[5.5, radius * 1.2], [10.5, radius * 1.18], [12.5, radius], [tip, radius]], 12, {
      mat: barrelMat, cx: bx, cz: 5.2, rz: 0.86, bias: barrelBias,
    }));
    m.push(...lathe([[tip - 3.8, radius * 1.24], [tip - 1.2, radius * 1.24], [tip, radius]], 10, {
      mat: muzzleMat, cx: bx, cz: 5.2, bias: muzzleBias,
    }));
    if (barrels.length === 1) {
      m.push(...box(-1.0, 9, 1.0, tip - 5, 8.2, 9.0, mat(signal, 0)));
    }
  }
  // Armored mantlet fairing over barrel roots.
  m.push(...box(-6.4, 2.5, 6.4, 7.6, 6.2, 8.6, { mat: capMat, bias: capBias, topScale: 0.82 }));
  return m;
}

export const gunSpec: RenderSpec = { ...spec(68, 68, 34, 36), noCrease: [heat, ice] };

export function direction(mesh: Mesh, d: number) {
  const f = render(rotZ(mesh, (d - 8) * Math.PI / 8), gunSpec);
  // Preserve diagonal barrel edges parallel to the key light without breaking the shadow-side outline.
  if (d === 6 || d === 14) {
    const { w, h, rgba } = f;
    for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 2; x++) {
      if (!alphaAt(f, x, y) || alphaAt(f, x - 1, y) || !alphaAt(f, x + 1, y)) continue;
      const i = (y * w + x) * 4;
      if (Math.max(rgba[i]!, rgba[i + 1]!, rgba[i + 2]!) > 76) continue;
      for (let j = i + 4; j <= i + 12 && rgba[j + 3]; j += 4) {
        if (Math.max(rgba[j]!, rgba[j + 1]!, rgba[j + 2]!) < 110) continue;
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
