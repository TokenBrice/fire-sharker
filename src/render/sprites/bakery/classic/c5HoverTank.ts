import { Px2x, type BakedSprite2x, type MaterialRamp, type Pt2 } from '../px2x';
import {
  AMBER_CORE_RAMP,
  B,
  C5_RAIL_OLIVE_RAMP,
  C5_SILVER_BLUE_RAMP,
  CHAR_RAMP,
  COBALT_CORE_RAMP,
  CYAN_CORE_RAMP,
  E,
  STEEL_RAMP,
  bakeGenericScar,
  bakeGenericSplitHulk,
  paintCrack,
  paintScorch,
} from './shared';

export const CLASSIC_C5_BOSS_SPRITE_IDS = [
  'boss_c5_hull',
  'boss_c5_hulk_split',
  'boss_c5_thruster_0',
  'boss_c5_thruster_1',
  'boss_c5_turbine_thruster_0',
  'boss_c5_turbine_thruster_1',
  'boss_c5_turbine_thruster_2',
  'boss_c5_hull_scar_1',
  'boss_c5_hull_scar_2',
  'boss_c5_hull_scar_3',
  'boss_c5_pod_l',
  'boss_c5_pod_r',
  'boss_c5_turret_wreck',
  'boss_c5_turret_wreck_1',
  'boss_c5_core_bay',
  'boss_c5_shutter_left',
  'boss_c5_shutter_right',
  'boss_c5_core_locked',
  'boss_c5_core_exposed',
] as const;

// ─────────────────────────────────────────────────────────────────────────────
// Stage 5 Boss: `boss_c5_hover_tank` — Faceted Diamond-Prow Stealth Hover-Fortress (`244×268` 2× = `122×134` logical)
// Ground truth: `boss_s5.png` (1990 Mega Drive). The original hardware tints it cool silver-lavender; under the
// 5-path Palette Law we re-key it to ice-steel silver-periwinkle (H ~218°–228°, S <= 0.30) with pure white-ice
// specular bevels, charcoal-olive mechanical undercarriage and cobalt-cyan / amber engine glows.
//
// Layout (native 2× px, hull centre = (122, 134)):
//   - Diamond-prow hexagonal fuselage                x =  72..172, y = 14..224
//   - Recessed twin-turbine engine bays + slide rails x =  18..88 / 156..226, y = 62..220 (under closed shields)
//   - Telescoping slide-rail sleeves                  y =  90..104 & 180..194 (pod strut rows)
//   - Core dome recess (core `0, +2` logical)         (122, 138), r = 36
//   - Wing-shield pods (`±34, +4` logical, slide to `±62`) cover x = 14..72 when closed
// ─────────────────────────────────────────────────────────────────────────────

const HULL_W = 244;
const HULL_H = 268;
const POD_W = 84;
const POD_H = 148;
const CORE_SIZE = 64;
const SHUTTER_W = 28;
const SHUTTER_H = 52;

/** Ice-steel silver-periwinkle ramp topped with a near-white ice specular (all S <= 0.30, H ~218°–228°). */
const ICE_RAMP: MaterialRamp = [...C5_SILVER_BLUE_RAMP, 0xf2f6fc];
/** Dark charcoal mechanical bay ramp (H ~214°, S <= 0.20). */
const BAY_RAMP: MaterialRamp = [0x101317, 0x1a1e23, 0x272c33, 0x383e46, 0x4c535c];
const OLIVE_RAMP = C5_RAIL_OLIVE_RAMP;
const ICE_HI = ICE_RAMP[6]!;
const ICE_DEEP = ICE_RAMP[0]!;

type Rgb3 = readonly [number, number, number];

/** Scanline polygon walker (same pixel-centre convention as `Px2x.fillPoly`). */
function scanPoly(pts: readonly Pt2[], w: number, h: number, cb: (x: number, y: number) => void): void {
  if (pts.length < 3) return;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const [, py] of pts) {
    if (py < minY) minY = py;
    if (py > maxY) maxY = py;
  }
  const y0 = Math.max(0, Math.floor(minY));
  const y1 = Math.min(h - 1, Math.ceil(maxY));
  const xs: number[] = [];
  for (let y = y0; y <= y1; y++) {
    xs.length = 0;
    const sy = y + 0.5;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const [xa, ya] = pts[i]!;
      const [xb, yb] = pts[j]!;
      if ((ya <= sy && yb > sy) || (yb <= sy && ya > sy)) xs.push(xa + ((sy - ya) * (xb - xa)) / (yb - ya));
    }
    xs.sort((a, b) => a - b);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const lx = Math.max(0, Math.ceil(xs[k]! - 0.5));
      const rx = Math.min(w - 1, Math.floor(xs[k + 1]! - 0.5));
      for (let x = lx; x <= rx; x++) cb(x, y);
    }
  }
}

/**
 * Mirrored painter: paints in "left-half" coordinates and optionally flips about the sprite's vertical axis.
 * Flat facets carry explicit normals whose X component is negated when flipped, so the top-left key light
 * stays physically consistent (left facets gleam, right facets fall into shadow).
 */
class Mirror {
  constructor(
    readonly px: Px2x,
    readonly flip: boolean,
  ) {}

  private ex(x: number): number {
    return this.flip ? this.px.w - x : x;
  }

  private cx(x: number): number {
    return this.flip ? this.px.w - 1 - x : x;
  }

  private rx(x: number, w: number): number {
    return this.flip ? this.px.w - x - w : x;
  }

  poly(pts: readonly Pt2[]): Pt2[] {
    return pts.map(([x, y]) => [this.ex(x), y] as const);
  }

  facet(pts: readonly Pt2[], ramp: MaterialRamp, n: Rgb3, hVal = 0.7, spec = 20, dither = 0.22): void {
    const nx = this.flip ? -n[0] : n[0];
    scanPoly(this.poly(pts), this.px.w, this.px.h, (x, y) => {
      this.px.setShaded(x, y, ramp, nx, n[1], n[2], hVal, spec, dither);
    });
  }

  shade(pts: readonly Pt2[], ramp: MaterialRamp, opts: Parameters<Px2x['shadePoly']>[2]): void {
    this.px.shadePoly(this.poly(pts), ramp, opts);
  }

  fill(pts: readonly Pt2[], hex: number, alpha = 255, hVal?: number): void {
    this.px.fillPoly(this.poly(pts), hex, alpha, hVal);
  }

  bevel(x: number, y: number, w: number, h: number, ramp: MaterialRamp, bevel = 3, hVal = 0.6, spec = 12): void {
    this.px.bevelPlate(this.rx(x, w), y, w, h, ramp, bevel, hVal, spec);
  }

  rect(x: number, y: number, w: number, h: number, hex: number, alpha = 255, hVal = 0.5): void {
    this.px.rect(this.rx(x, w), y, w, h, hex, alpha, hVal);
  }

  cyl(x: number, y: number, w: number, h: number, axis: 'vertical' | 'horizontal', ramp: MaterialRamp, hVal = 0.7, spec = 16): void {
    this.px.cylinder(this.rx(x, w), y, w, h, axis, ramp, hVal, spec);
  }

  dome(cx: number, cy: number, rx: number, ry: number, ramp: MaterialRamp, hVal = 0.75, spec = 18, em?: number): void {
    this.px.dome(this.cx(cx), cy, rx, ry, ramp, hVal, spec, em);
  }

  line(x0: number, y0: number, x1: number, y1: number, hex: number, alpha = 255, t = 1, hVal?: number): void {
    this.px.line(this.cx(x0), y0, this.cx(x1), y1, hex, alpha, t, hVal);
  }

  seam(x0: number, y0: number, x1: number, y1: number, dark: number, hi?: number): void {
    this.px.panelSeam(this.cx(x0), y0, this.cx(x1), y1, dark, hi);
  }

  rivet(x: number, y: number): void {
    this.px.rivet(this.cx(x), y, E.rivet, ICE_DEEP);
  }

  set(x: number, y: number, hex: number, alpha = 255, hVal?: number): void {
    this.px.set(this.cx(x), y, hex, alpha, hVal);
  }

  glow(x: number, y: number, hex: number, alpha = 255): void {
    this.px.setEmissive(this.cx(x), y, hex, alpha);
  }

  /** Diagonal black/amber hazard stripes inside a rect. */
  hazard(x: number, y: number, w: number, h: number): void {
    for (let yy = y; yy < y + h; yy++) {
      for (let xx = x; xx < x + w; xx++) {
        const band = (((xx + yy) >> 2) & 1) === 0;
        this.set(xx, yy, band ? E.hazard : E.outline, 255, 0.62);
      }
    }
  }

  /** Glowing amber vent slit (albedo + emissive). */
  amberVent(x: number, y: number, w: number, h: number): void {
    this.rect(x - 1, y - 1, w + 2, h + 2, BAY_RAMP[0]!, 255, 0.2);
    for (let yy = y; yy < y + h; yy++) {
      for (let xx = x; xx < x + w; xx++) {
        const hot = yy === y + (h >> 1);
        const hex = hot ? AMBER_CORE_RAMP[4]! : AMBER_CORE_RAMP[2]!;
        this.set(xx, yy, hex, 255, 0.4);
        this.glow(xx, yy, hex, hot ? 235 : 180);
      }
    }
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Hull
// ─────────────────────────────────────────────────────────────────────────────

/** Recessed twin-turbine engine bay, telescoping slide rails & pistons (left-half coordinates). */
function paintEngineBay(m: Mirror): void {
  // Recessed charcoal crossbeam backing plate (exposed whenever the wing-shields glide outward)
  m.bevel(18, 64, 72, 154, BAY_RAMP, 3, 0.34, 8);
  // Inner bulkhead ribs (structural frames between the turbines)
  for (const ry of [110, 140, 170]) m.seam(28, ry, 84, ry, BAY_RAMP[0]!, BAY_RAMP[3]!);
  // Outer hazard strip along the bay mouth
  m.hazard(20, 70, 5, 140);
  // Heavy steel bay lips (top & bottom)
  m.bevel(16, 60, 76, 8, STEEL_RAMP, 2, 0.62, 16);
  m.bevel(16, 212, 76, 8, STEEL_RAMP, 2, 0.62, 16);

  // Twin cobalt-cyan intake turbine wells (fan blades come from the animated `boss_c5_turbine_thruster_*` layer)
  const tx = 45.5;
  for (const ty of [120, 160]) {
    m.dome(tx, ty, 18, 18, STEEL_RAMP, 0.7, 20);
    m.dome(tx, ty, 15, 15, BAY_RAMP, 0.42, 10);
    m.dome(tx, ty, 12.5, 12.5, [COBALT_CORE_RAMP[0]!, COBALT_CORE_RAMP[1]!, CYAN_CORE_RAMP[2]!, CYAN_CORE_RAMP[3]!], 0.36, 10, CYAN_CORE_RAMP[2]!);
    // Static fallback blades so the baked hull reads correctly even before the spin layer is drawn
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2;
      m.line(tx + Math.cos(a) * 4, ty + Math.sin(a) * 4, tx + Math.cos(a + 0.35) * 12, ty + Math.sin(a + 0.35) * 12, STEEL_RAMP[2]!, 255, 2, 0.5);
    }
    m.dome(tx, ty, 4, 4, ICE_RAMP, 0.9, 26);
  }

  // Telescoping slide-rail sleeves (the pods' inboard struts ride inside these)
  for (const ry of [90, 180]) {
    m.cyl(18, ry, 74, 14, 'horizontal', STEEL_RAMP, 0.72, 22);
    m.seam(22, ry + 7, 88, ry + 7, STEEL_RAMP[0]!, STEEL_RAMP[4]!);
    m.bevel(16, ry - 2, 6, 18, STEEL_RAMP, 1, 0.76, 18);
    for (let x = 28; x <= 84; x += 14) m.rivet(x, ry + 2);
  }

  // Hydraulic shield pistons (chrome rods catching the key light)
  m.cyl(70, 108, 9, 32, 'vertical', STEEL_RAMP, 0.7, 18);
  m.cyl(72, 140, 5, 34, 'vertical', ICE_RAMP, 0.82, 28);
  m.bevel(68, 172, 13, 6, STEEL_RAMP, 1, 0.72, 16);

  // Amber exhaust vent slits beneath the lower rail
  for (let k = 0; k < 4; k++) m.amberVent(28 + k * 13, 200, 8, 4);
}

/** Crest hydraulic bumper rams (left-half coordinates). */
function paintCrestRams(m: Mirror): void {
  m.cyl(90, 10, 13, 26, 'vertical', STEEL_RAMP, 0.82, 22);
  m.cyl(93, 4, 7, 10, 'vertical', ICE_RAMP, 0.9, 28);
  m.bevel(86, 0, 21, 6, STEEL_RAMP, 2, 0.92, 24);
  m.seam(90, 20, 102, 20, STEEL_RAMP[0]!, STEEL_RAMP[4]!);
}

/** Stern landing struts & feet (left-half coordinates). */
function paintSternStruts(m: Mirror): void {
  m.cyl(92, 222, 9, 38, 'vertical', STEEL_RAMP, 0.78, 20);
  m.cyl(94, 240, 5, 18, 'vertical', ICE_RAMP, 0.84, 26);
  m.bevel(86, 258, 21, 8, STEEL_RAMP, 2, 0.8, 18);
}

/** Faceted diamond-prow fuselage flank facets & details (left-half coordinates). */
function paintBodyFlank(m: Mirror): void {
  // Upper prow chamfer facet (left) — catches full key light
  m.facet([[122, 14], [80, 40], [96, 56], [122, 36]], ICE_RAMP, [-0.45, -0.62, 0.64], 0.86, 26);
  // Long flank chamfer facet
  m.facet([[80, 40], [72, 62], [72, 198], [88, 206], [88, 66], [96, 56]], ICE_RAMP, [-0.7, -0.06, 0.71], 0.78, 22);

  // Rail sleeve sockets where the pod struts plug into the fuselage
  for (const ry of [90, 180]) {
    m.rect(72, ry, 20, 14, BAY_RAMP[0]!, 255, 0.24);
    m.bevel(73, ry + 2, 18, 10, BAY_RAMP, 1, 0.3, 8);
    m.line(72, ry - 1, 92, ry - 1, ICE_HI, 255, 1, 0.9);
    m.line(72, ry + 14, 92, ry + 14, ICE_DEEP, 255, 1, 0.3);
  }
  // Armored louver grille along the flank chamfer
  for (let y = 114; y <= 168; y += 6) {
    m.line(75, y, 85, y, ICE_DEEP, 255, 2, 0.3);
    m.line(75, y + 2, 85, y + 2, ICE_RAMP[4]!, 255, 1, 0.8);
  }

  // A-frame spine beam (raised "A" ridge of `boss_s5.png`)
  m.facet([[119, 30], [124, 34], [104, 104], [96, 104]], ICE_RAMP, [-0.55, -0.25, 0.8], 0.96, 30);
  m.line(118, 31, 96, 103, ICE_HI, 255, 1, 0.98);
  m.line(124, 35, 104, 105, ICE_DEEP, 255, 1, 0.4);

  // Specular white-ice bevel catch-lines along top-left facing edges, dark creases on the facet seams
  m.line(121, 15, 81, 40, ICE_HI, 255, 1, 0.95);
  m.line(80, 41, 73, 62, ICE_HI, 255, 1, 0.95);
  m.line(72, 63, 72, 197, ICE_RAMP[5]!, 255, 1, 0.9);
  m.line(96, 56, 122, 37, ICE_DEEP, 255, 1, 0.4);
  m.line(88, 66, 88, 205, ICE_DEEP, 255, 1, 0.4);
  m.line(96, 57, 88, 66, ICE_DEEP, 255, 1, 0.4);

  // Rivets along the flank chamfer
  for (let y = 70; y <= 200; y += 16) {
    if (y > 86 && y < 108) continue;
    if (y > 176 && y < 198) continue;
    m.rivet(80, y);
  }
}

function bakeHull(includeNormals: boolean): BakedSprite2x {
  const hull = new Px2x(HULL_W, HULL_H, includeNormals);
  const L = new Mirror(hull, false);
  const R = new Mirror(hull, true);

  // 1. Recessed engine bays + slide rails (tucked under the closed wing-shields)
  paintEngineBay(L);
  paintEngineBay(R);

  // 2. Charcoal-olive stern hover-skirt, louver grilles & stepped skids
  hull.bevelPlate(78, 190, 88, 54, OLIVE_RAMP, 3, 0.5, 12);
  for (let y = 198; y <= 234; y += 6) hull.panelSeam(84, y, 160, y, OLIVE_RAMP[0]!, OLIVE_RAMP[3]!);
  hull.bevelPlate(70, 236, 104, 12, STEEL_RAMP, 2, 0.62, 16);
  hull.bevelPlate(84, 248, 76, 10, OLIVE_RAMP, 2, 0.55, 12);
  hull.panelSeam(74, 242, 170, 242, STEEL_RAMP[0]!, STEEL_RAMP[4]!);
  paintSternStruts(L);
  paintSternStruts(R);

  // 3. Crest crossbar + twin hydraulic bumper rams
  hull.bevelPlate(84, 24, 76, 12, STEEL_RAMP, 2, 0.84, 22);
  paintCrestRams(L);
  paintCrestRams(R);

  // 4. Diamond-prow fuselage: central deck, flank facets & stern chamfer
  const deck: Pt2[] = [
    [122, 36],
    [148, 56],
    [156, 66],
    [156, 206],
    [138, 216],
    [106, 216],
    [88, 206],
    [88, 66],
    [96, 56],
  ];
  hull.shadePoly(deck, ICE_RAMP, { baseHeight: 0.9, specPower: 26, camberX: 0.34, camberY: 0.24 });
  paintBodyFlank(L);
  paintBodyFlank(R);
  // Stern chamfer (faces down/away from the key light)
  L.facet(
    [[88, 206], [72, 198], [90, 224], [154, 224], [172, 198], [156, 206], [138, 216], [106, 216]],
    ICE_RAMP,
    [0, 0.62, 0.78],
    0.66,
    14,
  );
  hull.line(91, 224, 153, 224, ICE_DEEP, 255, 1, 0.3);

  // A-frame crossbar & apex cap
  hull.bevelPlate(104, 70, 36, 8, ICE_RAMP, 2, 0.94, 28);
  hull.dome(122, 33, 6, 5, ICE_RAMP, 0.98, 30);

  // Deck panel seams
  hull.panelSeam(98, 62, 146, 62, ICE_DEEP, ICE_RAMP[5]!);
  hull.panelSeam(92, 178, 152, 178, ICE_DEEP, ICE_RAMP[5]!);
  hull.panelSeam(100, 178, 100, 214, ICE_DEEP, ICE_RAMP[5]!);
  hull.panelSeam(144, 178, 144, 214, ICE_DEEP, ICE_RAMP[5]!);
  // Stern deck louver grille with amber reactor-exhaust glow
  for (let k = 0; k < 4; k++) L.amberVent(108 + k * 8, 186, 4, 20);

  // 5. Core dome recess ring at (122, 138)
  hull.dome(122, 138, 36, 36, ICE_RAMP, 0.82, 24);
  hull.dome(122, 138, 32, 32, BAY_RAMP, 0.3, 8);
  for (let k = 0; k < 16; k++) {
    const a = (k / 16) * Math.PI * 2;
    hull.rivet(122 + Math.cos(a) * 34, 138 + Math.sin(a) * 34, E.rivet, ICE_DEEP);
  }

  hull.outline(E.outline, 1, false);
  return hull.finalize('boss_c5_hull', 'L2_GroundUnits', 0.5, 0.5, 2, includeNormals);
}

// ─────────────────────────────────────────────────────────────────────────────
// Curved wing-shield pods (`84×148`)
// ─────────────────────────────────────────────────────────────────────────────

const SHIELD_OUTER: readonly Pt2[] = [
  [22, 2],
  [10, 16],
  [4, 40],
  [2, 74],
  [4, 108],
  [10, 132],
  [22, 146],
];
const SHIELD_RIM_INNER: readonly Pt2[] = [
  [26, 10],
  [16, 22],
  [11, 42],
  [9, 74],
  [11, 106],
  [16, 126],
  [26, 138],
];
const SHIELD_SHELL: readonly Pt2[] = [
  [22, 2],
  [48, 4],
  [58, 14],
  [60, 30],
  [57, 74],
  [60, 118],
  [58, 134],
  [48, 144],
  [22, 146],
  [10, 132],
  [4, 108],
  [2, 74],
  [4, 40],
  [10, 16],
];

/** Paint the curved wing-shield shell (left-pod coordinates; outboard = left). */
function paintShieldShell(m: Mirror, ramp: MaterialRamp): void {
  m.shade(SHIELD_SHELL, ramp, { baseHeight: 0.84, specPower: 24, camberX: 0.72, camberY: 0.3 });
  // Faceted curved outer rim: one chamfer facet per arc segment, normals sweeping around the curve
  for (let i = 0; i + 1 < SHIELD_OUTER.length; i++) {
    const a = SHIELD_OUTER[i]!;
    const b = SHIELD_OUTER[i + 1]!;
    const c = SHIELD_RIM_INNER[i + 1]!;
    const d = SHIELD_RIM_INNER[i]!;
    const midY = (a[1] + b[1]) * 0.5;
    const ny = (midY - 74) / 80;
    m.facet([a, b, c, d], ramp, [-0.78, ny * 0.9, 0.62], 0.78, 22);
  }
  // Inboard chamfer strip (faces away from the key light)
  m.facet([[48, 4], [58, 14], [60, 30], [57, 74], [60, 118], [58, 134], [48, 144], [50, 130], [52, 118], [50, 74], [52, 30], [50, 16]], ramp, [0.72, 0, 0.7], 0.72, 14);
}

function bakePod(isRight: boolean, includeNormals: boolean): BakedSprite2x {
  const px = new Px2x(POD_W, POD_H, includeNormals);
  const m = new Mirror(px, isRight);

  // 1. Inboard telescoping hydraulic rail struts (ride inside the hull's slide-rail sleeves; stay overlapped with
  //    the hull crossbeam at peak lateral extension so the shield never floats free of the fuselage).
  m.bevel(52, 18, 10, 112, STEEL_RAMP, 2, 0.6, 14); // inboard rail carriage
  for (const ry of [22, 112]) {
    m.cyl(50, ry, 16, 14, 'horizontal', STEEL_RAMP, 0.72, 20); // outer sleeve
    m.hazard(54, ry + 1, 4, 3);
    m.cyl(64, ry + 2, 12, 10, 'horizontal', ICE_RAMP, 0.84, 28); // chrome telescoping bar
    m.bevel(74, ry, 4, 14, BAY_RAMP, 1, 0.5, 10); // end stop
  }

  // 2. Curved, chamfered armored wing-shield shell
  paintShieldShell(m, ICE_RAMP);

  // 3. Raised central armor plate with spine ridge & seams
  m.shade(
    [[24, 18], [44, 18], [50, 26], [50, 122], [44, 130], [24, 130], [16, 118], [14, 74], [16, 30]],
    ICE_RAMP,
    { baseHeight: 0.96, specPower: 28, camberX: 0.6, camberY: 0.32 },
  );
  m.line(25, 18, 15, 30, ICE_HI, 255, 1, 0.98);
  m.line(15, 31, 14, 117, ICE_RAMP[5]!, 255, 1, 0.95);
  m.line(32, 22, 32, 126, ICE_HI, 255, 1, 0.98);
  m.line(33, 22, 33, 126, ICE_RAMP[2]!, 255, 1, 0.6);
  for (const sy of [48, 74, 100]) m.seam(16, sy, 49, sy, ICE_DEEP, ICE_RAMP[5]!);

  // 4. Cobalt-cyan shield emitter vents & amber running light
  for (const vy of [58, 86]) {
    m.rect(20, vy - 1, 26, 6, BAY_RAMP[0]!, 255, 0.2);
    for (let x = 21; x < 45; x++) {
      for (let y = vy; y < vy + 4; y++) {
        const hot = y === vy + 1 || y === vy + 2;
        const hex = hot ? CYAN_CORE_RAMP[3]! : COBALT_CORE_RAMP[2]!;
        m.set(x, y, hex, 255, 0.45);
        m.glow(x, y, hex, hot ? 230 : 170);
      }
    }
  }
  m.amberVent(28, 9, 6, 2);

  // 5. Twin stubby forward (+Y) fan barrels at the shield prow
  for (const bx of [19, 34]) {
    m.cyl(bx, 128, 8, 18, 'vertical', STEEL_RAMP, 0.82, 22);
    m.rect(bx + 1, 143, 6, 3, E.muzzle, 255, 0.2);
    m.seam(bx, 134, bx + 7, 134, STEEL_RAMP[0]!, STEEL_RAMP[4]!);
  }

  // 6. Rivets
  for (const [rx, ry] of [[20, 24], [44, 24], [20, 124], [44, 124], [12, 60], [12, 88]] as const) m.rivet(rx, ry);

  px.outline(E.outline, 1, false);
  return px.finalize(isRight ? 'boss_c5_pod_r' : 'boss_c5_pod_l', 'L2_GroundUnits', 0.5, 0.5, 2, includeNormals);
}

/** Torn, scorched wing-shield wreck aligned with the closed pod footprint (0 B silhouette: `_turret_wreck`). */
function bakePodWreck(isRight: boolean, includeNormals: boolean): BakedSprite2x {
  const px = new Px2x(POD_W, POD_H, includeNormals);
  const m = new Mirror(px, isRight);
  const charRamp: MaterialRamp = [B.charDeep, ...CHAR_RAMP.slice(1), ICE_RAMP[2]!];
  // Snapped strut stubs
  m.cyl(52, 22, 12, 14, 'horizontal', STEEL_RAMP, 0.6, 12);
  m.cyl(52, 112, 10, 14, 'horizontal', STEEL_RAMP, 0.6, 12);
  // Buckled, blackened shell with torn top & bottom
  m.shade(
    [[24, 14], [46, 10], [56, 24], [54, 74], [58, 112], [50, 136], [30, 130], [12, 120], [6, 92], [6, 52], [12, 26]],
    charRamp,
    { baseHeight: 0.62, specPower: 10, camberX: 0.7, camberY: 0.3 },
  );
  // Surviving ice-steel plate fragment on the outboard rim
  m.facet([[12, 30], [20, 26], [16, 80], [8, 78]], ICE_RAMP, [-0.7, -0.1, 0.7], 0.7, 16);
  const seed = isRight ? 571 : 561;
  const cx = isRight ? POD_W - 30 : 30;
  paintScorch(px, cx, 54, 16, seed, true);
  paintScorch(px, cx + (isRight ? -4 : 4), 102, 14, seed + 7, true);
  paintCrack(px, isRight ? POD_W - 12 : 12, 40, isRight ? POD_W - 50 : 50, 70, seed + 3, ICE_RAMP[4]!, true);
  paintCrack(px, isRight ? POD_W - 14 : 14, 112, isRight ? POD_W - 48 : 48, 92, seed + 5, ICE_RAMP[4]!, false);
  px.outline(E.outline, 1, false);
  return px.finalize(isRight ? 'boss_c5_turret_wreck_1' : 'boss_c5_turret_wreck', 'L2_GroundUnits', 0.5, 0.5, 2, includeNormals);
}

// ─────────────────────────────────────────────────────────────────────────────
// Animated layers: spinning intake turbines (`36×76`, 3 frames) & hover-jet plumes (`40×40`, 2 frames)
// ─────────────────────────────────────────────────────────────────────────────

function bakeTurbineFrame(frame: 0 | 1 | 2, includeNormals: boolean): BakedSprite2x {
  const W = 36;
  const H = 76;
  const px = new Px2x(W, H, includeNormals);
  const blades = 8;
  const rot = (frame / 3) * ((Math.PI * 2) / blades);
  for (const cy of [18, 58]) {
    const cx = 17.5;
    for (let y = cy - 15; y <= cy + 15; y++) {
      for (let x = 0; x < W; x++) {
        const dx = x - cx;
        const dy = y - cy;
        const r = Math.hypot(dx, dy);
        if (r > 13.6) continue;
        if (r > 12.4) {
          px.set(x, y, STEEL_RAMP[1]!, 255, 0.5);
          continue;
        }
        // Swept fan blades (slight twist with radius) over a glowing cobalt-cyan intake
        const a = Math.atan2(dy, dx) - rot - r * 0.06;
        const seg = (Math.PI * 2) / blades;
        const t = (((a % seg) + seg) % seg) / seg;
        if (r > 3.5 && t < 0.42) {
          const lit = 1 - t / 0.42;
          const hex = lit > 0.66 ? STEEL_RAMP[4]! : lit > 0.33 ? STEEL_RAMP[3]! : STEEL_RAMP[2]!;
          px.set(x, y, hex, 255, 0.62);
        } else {
          const heat = 1 - r / 12.4;
          const hex = heat > 0.55 ? CYAN_CORE_RAMP[4]! : heat > 0.28 ? CYAN_CORE_RAMP[3]! : COBALT_CORE_RAMP[2]!;
          px.set(x, y, hex, 255, 0.3);
          px.setEmissive(x, y, hex, 200);
        }
      }
    }
    px.dome(cx, cy, 3.6, 3.6, ICE_RAMP, 0.95, 28);
  }
  return px.finalize(`boss_c5_turbine_thruster_${frame}`, 'L2_GroundUnits', 0.5, 0.5, 2, includeNormals);
}

function bakeHoverJet(frame: 0 | 1, includeNormals: boolean): BakedSprite2x {
  const W = 40;
  const H = 40;
  const px = new Px2x(W, H, includeNormals);
  const len = frame === 0 ? 34 : 40;
  for (let y = 0; y < len; y++) {
    const p = y / len;
    const halfW = 15 * (1 - p * 0.62);
    for (let x = 0; x < W; x++) {
      const d = Math.abs(x - 19.5) / Math.max(1, halfW);
      if (d > 1) continue;
      const lum = (1 - d) * (1 - p * 0.7);
      const a = Math.round(lum * 235);
      if (a < 16) continue;
      const hex =
        lum > 0.72 ? CYAN_CORE_RAMP[5]! : lum > 0.5 ? CYAN_CORE_RAMP[4]! : lum > 0.28 ? COBALT_CORE_RAMP[3]! : COBALT_CORE_RAMP[2]!;
      px.set(x, y, hex, a, 0.5);
    }
  }
  return px.finalize(`boss_c5_thruster_${frame}`, 'L2_GroundUnits', 0.5, 0.5, 2, includeNormals);
}

// ─────────────────────────────────────────────────────────────────────────────
// Core: circular recessed twin-barrel stealth dome cracking open onto a cobalt-cyan plasma reactor
// ─────────────────────────────────────────────────────────────────────────────

const CORE_C = (CORE_SIZE - 1) * 0.5;

function paintCoreRim(px: Px2x): void {
  px.dome(CORE_C, CORE_C, 31.5, 31.5, ICE_RAMP, 0.84, 24);
  px.dome(CORE_C, CORE_C, 27.5, 27.5, BAY_RAMP, 0.3, 8);
  for (let k = 0; k < 12; k++) {
    const a = (k / 12) * Math.PI * 2 + 0.26;
    px.rivet(CORE_C + Math.cos(a) * 29.5, CORE_C + Math.sin(a) * 29.5, E.rivet, ICE_DEEP);
  }
}

function paintPlasmaReactor(px: Px2x, seed: number): void {
  // Containment spokes
  for (let k = 0; k < 6; k++) {
    const a = (k / 6) * Math.PI * 2 + 0.52;
    px.line(CORE_C + Math.cos(a) * 26, CORE_C + Math.sin(a) * 26, CORE_C + Math.cos(a) * 15, CORE_C + Math.sin(a) * 15, STEEL_RAMP[1]!, 255, 3, 0.5);
    px.line(CORE_C + Math.cos(a) * 26, CORE_C + Math.sin(a) * 26, CORE_C + Math.cos(a) * 15, CORE_C + Math.sin(a) * 15, STEEL_RAMP[4]!, 255, 1, 0.7);
  }
  px.dome(CORE_C, CORE_C, 17, 17, STEEL_RAMP, 0.86, 22);
  const r0 = 14.5;
  for (let y = Math.floor(CORE_C - r0); y <= Math.ceil(CORE_C + r0); y++) {
    for (let x = Math.floor(CORE_C - r0); x <= Math.ceil(CORE_C + r0); x++) {
      const dx = (x - CORE_C) / r0;
      const dy = (y - CORE_C) / r0;
      const r = Math.hypot(dx, dy);
      if (r > 1) continue;
      const ang = Math.atan2(dy, dx);
      const swirl = Math.sin(ang * 3 + r * 8 + seed * 0.01) * 0.14;
      const heat = Math.max(0, Math.min(1, 1.05 - r * 0.92 + swirl));
      const ramp = heat > 0.5 ? CYAN_CORE_RAMP : COBALT_CORE_RAMP;
      const idx = Math.min(ramp.length - 1, Math.floor(heat * ramp.length));
      const hex = ramp[idx]!;
      const nz = Math.sqrt(Math.max(0.1, 1 - r * r));
      px.set(x, y, hex, 255, 0.7 + nz * 0.3, dx * 0.6, dy * 0.6, nz);
      px.setEmissive(x, y, hex, Math.min(255, Math.round((1 - r * 0.5) * 255)));
    }
  }
  px.dome(CORE_C - 1, CORE_C - 1, 4.2, 4, [CYAN_CORE_RAMP[4]!, CYAN_CORE_RAMP[5]!], 0.98, 28, CYAN_CORE_RAMP[5]!);
}

/** Half-cupola armored leaf — the dome cracks open along its centreline (x = offsetX + w). */
function paintCupolaDome(m: Mirror, offsetX: number, offsetY: number, w: number): void {
  // Cupola centred on the leaf's inboard edge so each leaf holds exactly one half of the dome.
  m.dome(offsetX + w - 0.5, offsetY + 22, 20, 19, ICE_RAMP, 0.94, 28);
  m.dome(offsetX + w - 0.5, offsetY + 20, 11, 10, ICE_RAMP, 0.98, 30);
}

/** One stubby forward (+Y) barrel per leaf, plus the centreline split seam. */
function paintCupolaBarrel(m: Mirror, offsetX: number, offsetY: number, w: number): void {
  m.cyl(offsetX + w - 11, offsetY + 30, 8, 22, 'vertical', ICE_RAMP, 0.9, 26);
  m.seam(offsetX + w - 11, offsetY + 40, offsetX + w - 4, offsetY + 40, ICE_DEEP, ICE_RAMP[5]!);
  m.rect(offsetX + w - 10, offsetY + 49, 6, 3, E.muzzle, 255, 0.2);
  m.line(offsetX + w - 1, offsetY + 6, offsetX + w - 1, offsetY + 36, ICE_RAMP[1]!, 255, 1, 0.3);
}

function paintCupolaHalf(m: Mirror, offsetX: number, offsetY: number, w: number): void {
  paintCupolaDome(m, offsetX, offsetY, w);
  paintCupolaBarrel(m, offsetX, offsetY, w);
}

function bakeCoreSprites(includeNormals: boolean): BakedSprite2x[] {
  // Bay (seen while the dome halves retract)
  const bay = new Px2x(CORE_SIZE, CORE_SIZE, includeNormals);
  paintCoreRim(bay);
  paintPlasmaReactor(bay, 530);

  // Left & right half-cupola leaves
  const shL = new Px2x(SHUTTER_W, SHUTTER_H, includeNormals);
  paintCupolaHalf(new Mirror(shL, false), 0, 0, SHUTTER_W);
  shL.outline(E.outline, 1, false);
  const shR = new Px2x(SHUTTER_W, SHUTTER_H, includeNormals);
  paintCupolaHalf(new Mirror(shR, true), 0, 0, SHUTTER_W);
  shR.outline(E.outline, 1, false);

  // Locked: gleaming metallic cupola with twin forward (+Y) barrels in its circular recess
  const locked = new Px2x(CORE_SIZE, CORE_SIZE, includeNormals);
  paintCoreRim(locked);
  locked.dome(CORE_C, CORE_C - 3, 22, 21, STEEL_RAMP, 0.8, 18); // armored collar
  const ox = (CORE_SIZE >> 1) - SHUTTER_W;
  const oy = (CORE_SIZE - SHUTTER_H) >> 1;
  const lockL = new Mirror(locked, false);
  const lockR = new Mirror(locked, true);
  paintCupolaDome(lockL, ox, oy - 2, SHUTTER_W);
  paintCupolaDome(lockR, ox, oy - 2, SHUTTER_W);
  paintCupolaBarrel(lockL, ox, oy - 2, SHUTTER_W);
  paintCupolaBarrel(lockR, ox, oy - 2, SHUTTER_W);
  locked.line(CORE_C - 6, CORE_C - 14, CORE_C - 12, CORE_C - 6, ICE_HI, 255, 2, 0.98);
  locked.rect(CORE_C - 4, CORE_C - 22, 8, 3, BAY_RAMP[0]!, 255, 0.4); // sensor slit
  locked.rect(CORE_C - 3, CORE_C - 21, 6, 1, CYAN_CORE_RAMP[3]!, 255, 0.5);
  locked.setEmissive(CORE_C, CORE_C - 21, CYAN_CORE_RAMP[3]!, 200);

  // Exposed: retracted leaf slivers framing the blazing reactor
  const exposed = new Px2x(CORE_SIZE, CORE_SIZE, includeNormals);
  paintCoreRim(exposed);
  paintPlasmaReactor(exposed, 531);
  exposed.bevelPlate(5, 18, 5, 28, ICE_RAMP, 1, 0.88, 18);
  exposed.bevelPlate(CORE_SIZE - 10, 18, 5, 28, ICE_RAMP, 1, 0.88, 18);

  return [
    bay.finalize('boss_c5_core_bay', 'L2_GroundUnits', 0.5, 0.5, 2, includeNormals),
    shL.finalize('boss_c5_shutter_left', 'L2_GroundUnits', 0.5, 0.5, 2, includeNormals),
    shR.finalize('boss_c5_shutter_right', 'L2_GroundUnits', 0.5, 0.5, 2, includeNormals),
    locked.finalize('boss_c5_core_locked', 'L2_GroundUnits', 0.5, 0.5, 2, includeNormals),
    exposed.finalize('boss_c5_core_exposed', 'L2_GroundUnits', 0.5, 0.5, 2, includeNormals),
  ];
}

export function bakeBossC5HoverTank(includeNormals: boolean): BakedSprite2x[] {
  return [
    bakeHull(includeNormals),
    bakeGenericSplitHulk('boss_c5_hulk_split', 192, 184, C5_SILVER_BLUE_RAMP, 505, 'L2_GroundUnits', includeNormals),
    bakeHoverJet(0, includeNormals),
    bakeHoverJet(1, includeNormals),
    bakeTurbineFrame(0, includeNormals),
    bakeTurbineFrame(1, includeNormals),
    bakeTurbineFrame(2, includeNormals),
    bakeGenericScar('boss_c5_hull_scar_1', 82, 152, 1, C5_SILVER_BLUE_RAMP[5]!, 510, 'L2_GroundUnits', includeNormals),
    bakeGenericScar('boss_c5_hull_scar_2', 82, 152, 2, C5_SILVER_BLUE_RAMP[5]!, 510, 'L2_GroundUnits', includeNormals),
    bakeGenericScar('boss_c5_hull_scar_3', 82, 152, 3, C5_SILVER_BLUE_RAMP[5]!, 510, 'L2_GroundUnits', includeNormals),
    bakePod(false, includeNormals),
    bakePod(true, includeNormals),
    bakePodWreck(false, includeNormals),
    bakePodWreck(true, includeNormals),
    ...bakeCoreSprites(includeNormals),
  ];
}
