import { FX } from '../../../palette';
import { Px2x, hash2d, type BakedSprite2x, type MaterialRamp, type Pt2 } from '../px2x';
import {
  AMBER_CORE_RAMP,
  B,
  C3_EMERALD_RAMP,
  C8_CHARCOAL_RAMP,
  C8_MAROON_RAMP,
  C8_SPINE_RAMP,
  CHAR_RAMP,
  E,
  STEEL_RAMP,
  WAKE_RAMP,
  bakeCoreSet,
  bakeGenericScar,
  bakeGenericTurretWreck,
  paintCrack,
  paintScorch,
  paintSocketWell,
} from './shared';

export const CLASSIC_C8_BOSS_SPRITE_IDS = [
  'boss_c8_hull',
  'boss_c8_hulk_split',
  'boss_c8_wake_0',
  'boss_c8_wake_1',
  'boss_c8_hull_scar_1',
  'boss_c8_hull_scar_2',
  'boss_c8_hull_scar_3',
  'boss_c8_hatch_l',
  'boss_c8_hatch_r',
  'boss_c8_turret_wreck',
  'boss_c8_turret_wreck_1',
  'boss_c8_core_bay',
  'boss_c8_shutter_left',
  'boss_c8_shutter_right',
  'boss_c8_core_locked',
  'boss_c8_core_exposed',
] as const;

// ─────────────────────────────────────────────────────────────────────────────
// Stage 8 Boss: `boss_c8_carrier` — Gigantic Vertical Twin-Deck Catamaran Supercarrier
// Ground truth: `boss_s8.png` (1990 Fire Shark Stage 8, `$4A` core + `$52–$55` pop-up hatches)
//
// Hull: 296×416 2× (148×208 logical), anchor centre (148, 208).
//   logical (x, y) -> 2× (148 + 2x, 208 + 2y)
// Sockets: core (0, +2) -> (148, 212); hatch_fl (-46, +58) -> (56, 324); hatch_fr (+46, +58) -> (240, 324)
//          hatch_rl (-46, -58) -> (56, 92);  hatch_rr (+46, -58) -> (240, 92)
// Stern (trefoil, triple-lobed) at −Y (top); tapered catamaran bow ramps at +Y (bottom).
//
// Palette law: maroon stays warm rust-terracotta (`C8_MAROON_RAMP`, G > B, H ≈ 8°–15°), spine is
// olive-khaki, hazards are dark charcoal + brass-amber; zero forbidden magenta on all 5 audit paths.
// ─────────────────────────────────────────────────────────────────────────────

const HULL_W = 296;
const HULL_H = 416;
const HCX = 148;
const HCY = 208;

/** Logical boss offset -> 2× hull pixel. */
const sx = (lx: number): number => HCX + lx * 2;
const sy = (ly: number): number => HCY + ly * 2;

const CORE_2X: Pt2 = [sx(0), sy(2)];
const HATCH_SOCKETS_2X: readonly Pt2[] = [
  [sx(-46), sy(58)],
  [sx(46), sy(58)],
  [sx(-46), sy(-58)],
  [sx(46), sy(-58)],
];
const WELL_R = 21;

/** Hazard amber for deck elevator safety frames (warm brass-amber, H ≈ 45°). */
const HAZARD_AMBER = E.hazard;
/** Pale khaki-cream runway lane paint. */
const LANE_PAINT = 0xd9d6b4;

function arcPts(cx: number, cy: number, rx: number, ry: number, a0Deg: number, a1Deg: number, steps: number): Pt2[] {
  const out: Pt2[] = [];
  for (let i = 0; i <= steps; i++) {
    const a = ((a0Deg + ((a1Deg - a0Deg) * i) / steps) * Math.PI) / 180;
    out.push([cx + Math.cos(a) * rx, cy + Math.sin(a) * ry]);
  }
  return out;
}

function mirrorPts(pts: readonly Pt2[], w: number): Pt2[] {
  return pts.map(([x, y]) => [w - x, y] as Pt2).reverse();
}

function inPoly(pts: readonly Pt2[], x: number, y: number): boolean {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i]!;
    const [xj, yj] = pts[j]!;
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** Left catamaran hull: stern lobe (−Y), straight flanks, tapered bow ramp (+Y). */
function leftHullPoly(): Pt2[] {
  return [
    ...arcPts(56, 50, 48, 42, 180, 360, 18),
    [104, 344],
    [100, 362],
    [88, 386],
    [70, 404],
    [52, 410],
    [34, 404],
    [20, 386],
    [10, 360],
    [8, 340],
  ];
}

/** Central island spine: centre stern lobe + stepped rounded prow. */
function spinePoly(): Pt2[] {
  return [
    ...arcPts(HCX, 48, 44, 40, 180, 360, 18),
    [192, 352],
    [190, 372],
    [182, 392],
    [166, 406],
    [148, 411],
    [130, 406],
    [114, 392],
    [106, 372],
    [104, 352],
  ];
}

interface Regions {
  readonly left: Pt2[];
  readonly right: Pt2[];
  readonly spine: Pt2[];
}

function nearSocket(x: number, y: number, pad: number): boolean {
  for (const [hx, hy] of HATCH_SOCKETS_2X) {
    const dx = x - hx;
    const dy = y - hy;
    if (dx * dx + dy * dy <= (WELL_R + pad) * (WELL_R + pad)) return true;
  }
  return false;
}

function paintDecks(hull: Px2x, reg: Regions): void {
  const deckRamp = C8_MAROON_RAMP;
  for (let y = 0; y < HULL_H; y++) {
    for (let x = 0; x < HULL_W; x++) {
      const inL = inPoly(reg.left, x + 0.5, y + 0.5);
      const inR = !inL && inPoly(reg.right, x + 0.5, y + 0.5);
      if (!inL && !inR) continue;
      if (inPoly(reg.spine, x + 0.5, y + 0.5)) continue;
      // Deck-local X measured outboard -> inboard (mirror the starboard deck).
      const lx = inL ? x : HULL_W - 1 - x;
      if (nearSocket(x, y, 4)) continue;
      // Outer gunwale sponson gallery (olive-khaki catwalk) along the flanks.
      if (lx <= 17 && y >= 58 && y <= 344) {
        const u = (lx - 12.5) / 6;
        const shadeHex = lx === 8 || lx === 17 ? C8_SPINE_RAMP[0]! : lx === 10 ? C8_SPINE_RAMP[3]! : C8_SPINE_RAMP[2]!;
        hull.set(x, y, shadeHex, 255, 0.62, inL ? u : -u, 0, 0.9);
        // Catwalk rail stanchions + deck grating.
        if (lx === 12 && (y & 3) === 0) hull.set(x, y, E.rivet, 255, 0.7);
        if ((lx === 14 || lx === 15) && y % 6 === 0) hull.set(x, y, C8_SPINE_RAMP[1]!, 255, 0.5);
        continue;
      }
      // Lengthwise corrugated armored arresting-deck ribs (groove + lit rib).
      const rib = lx % 6;
      if (lx >= 18 && lx <= 100 && y >= 56 && y <= 352) {
        if (rib === 0) hull.set(x, y, deckRamp[0]!, 255, 0.34);
        else if (rib === 1) hull.set(x, y, deckRamp[inL ? 3 : 2]!, 255, 0.62);
        else if (rib === 3 && hash2d(x, y >> 3, 811) > 0.86) hull.set(x, y, deckRamp[1]!, 255, 0.5);
        // Transverse armored plate seams every 46 px.
        const seam = (y - 64) % 46;
        if (seam === 0) hull.set(x, y, C8_CHARCOAL_RAMP[0]!, 255, 0.3);
        else if (seam === 1) hull.set(x, y, deckRamp[4]!, 255, 0.6);
      }
    }
  }
}

function paintRunwayDetails(hull: Px2x, side: 'L' | 'R'): void {
  const X = (lx: number): number => (side === 'L' ? lx : HULL_W - 1 - lx);
  const rect = (lx: number, y: number, w: number, h: number, hex: number, a = 255, hv = 0.5): void => {
    const x0 = side === 'L' ? lx : HULL_W - lx - w;
    hull.rect(x0, y, w, h, hex, a, hv);
  };
  // White / pale-khaki dashed runway takeoff lane (outboard of the silo wells).
  for (let y = 62; y <= 336; y += 24) {
    rect(23, y, 4, 13, LANE_PAINT, 255, 0.6);
    rect(23, y + 13, 4, 1, C8_MAROON_RAMP[1]!, 255, 0.4);
  }
  // Solid edge lane line + threshold bars at the bow end.
  rect(20, 60, 1, 284, C8_SPINE_RAMP[3]!, 220, 0.55);
  for (let k = 0; k < 4; k++) rect(30 + k * 12, 352, 8, 3, LANE_PAINT, 255, 0.58);

  // Twin steel catapult tracks along the inboard deck edge + shuttle blocks.
  for (const lx of [86, 92]) {
    for (let y = 66; y <= 350; y++) {
      hull.set(X(lx), y, C8_CHARCOAL_RAMP[0]!, 255, 0.3);
      hull.set(X(lx + 1), y, STEEL_RAMP[2]!, 255, 0.55);
    }
  }
  for (const yy of [150, 284]) {
    rect(84, yy, 12, 7, STEEL_RAMP[1]!, 255, 0.66);
    rect(85, yy + 1, 10, 2, STEEL_RAMP[4]!, 255, 0.7);
    rect(84, yy + 7, 12, 1, E.outline, 255, 0.3);
  }

  // Yellow deck-elevator safety frames (amber/charcoal hazard dash) mid-deck between the silos.
  const ex = 33;
  const ey = 186;
  const ew = 46;
  const eh = 50;
  const elevPx = side === 'L' ? ex : HULL_W - ex - ew;
  hull.bevelPlate(elevPx, ey, ew, eh, C8_CHARCOAL_RAMP, 2, 0.4, 10);
  for (let i = 0; i < ew; i++) {
    const hex = ((i >> 2) & 1) === 0 ? HAZARD_AMBER : C8_CHARCOAL_RAMP[0]!;
    hull.rect(elevPx + i, ey, 1, 2, hex, 255, 0.55);
    hull.rect(elevPx + i, ey + eh - 2, 1, 2, hex, 255, 0.55);
  }
  for (let j = 0; j < eh; j++) {
    const hex = ((j >> 2) & 1) === 0 ? HAZARD_AMBER : C8_CHARCOAL_RAMP[0]!;
    hull.rect(elevPx, ey + j, 2, 1, hex, 255, 0.55);
    hull.rect(elevPx + ew - 2, ey + j, 2, 1, hex, 255, 0.55);
  }
  // Elevator platform grating + lift rams.
  for (let j = ey + 6; j < ey + eh - 6; j += 4) hull.rect(elevPx + 5, j, ew - 10, 1, C8_CHARCOAL_RAMP[3]!, 255, 0.42);
  hull.rivet(elevPx + 4, ey + 4, E.rivet, E.outline);
  hull.rivet(elevPx + ew - 6, ey + 4, E.rivet, E.outline);
  hull.rivet(elevPx + 4, ey + eh - 6, E.rivet, E.outline);
  hull.rivet(elevPx + ew - 6, ey + eh - 6, E.rivet, E.outline);

  // Bow ramp: lit transverse ramp ribs + khaki chine.
  for (let y = 360; y <= 400; y += 5) {
    for (let lx = 18; lx <= 98; lx++) {
      const x = X(lx);
      if (hull.alphaAt(x, y) === 0) continue;
      hull.set(x, y, C8_MAROON_RAMP[4]!, 255, 0.6);
      if (hull.alphaAt(x, y + 1) > 0) hull.set(x, y + 1, C8_MAROON_RAMP[0]!, 255, 0.3);
    }
  }

  // Stern lobe: curved rudder / blast-deflector housing with grille slats.
  const lobeCx = X(56);
  hull.dome(lobeCx, 32, 26, 16, C8_CHARCOAL_RAMP, 0.6, 12);
  for (let k = -20; k <= 20; k += 5) {
    hull.line(lobeCx + k, 22, lobeCx + k, 40, C8_SPINE_RAMP[1]!, 255, 1, 0.5);
  }
  hull.line(lobeCx - 24, 44, lobeCx + 24, 44, C8_SPINE_RAMP[3]!, 255, 2, 0.6);

  // Outer sponson gun tubs bulging off the gunwale gallery.
  for (const yy of [148, 268]) {
    const tx = X(10);
    hull.dome(tx, yy, 10, 10, C8_SPINE_RAMP, 0.78, 18);
    hull.dome(tx, yy, 6, 6, C3_EMERALD_RAMP, 0.86, 20);
    hull.line(tx, yy, side === 'L' ? tx - 9 : tx + 9, yy + 5, STEEL_RAMP[1]!, 255, 2, 0.8);
    hull.set(tx - 1, yy - 2, C8_SPINE_RAMP[4]!, 255, 0.9);
  }
}

function paintSpine(hull: Px2x, reg: Regions): void {
  hull.shadePoly(reg.spine, C8_SPINE_RAMP, { baseHeight: 0.84, specPower: 18, camberX: 0.34, camberY: 0.18 });

  // Raised stepped inner island deck (lighter, crowned) — step chamfers both sides.
  hull.bevelPlate(116, 60, 64, 292, C8_SPINE_RAMP, 3, 0.92, 20);
  hull.line(115, 60, 115, 351, C8_SPINE_RAMP[0]!, 255, 1, 0.5);
  hull.line(180, 60, 180, 351, C8_SPINE_RAMP[0]!, 255, 1, 0.5);

  // Bold dark diagonal chevron hazard stripes down both outer step bands (point toward the bow).
  for (let y = 58; y <= 344; y++) {
    for (let k = 0; k < 11; k++) {
      const band = (y + k) % 16;
      if (band < 6) {
        hull.set(105 + k, y, C8_CHARCOAL_RAMP[1]!, 255, 0.4);
        hull.set(190 - k, y, C8_CHARCOAL_RAMP[1]!, 255, 0.4);
      } else if (band === 6) {
        hull.set(105 + k, y, C8_SPINE_RAMP[4]!, 255, 0.7);
        hull.set(190 - k, y, C8_SPINE_RAMP[4]!, 255, 0.7);
      }
    }
  }

  // Stern centre lobe: curved blast-deflector housing.
  hull.dome(HCX, 30, 30, 18, C8_CHARCOAL_RAMP, 0.62, 12);
  for (let k = -24; k <= 24; k += 4) hull.line(HCX + k, 20, HCX + k, 42, C8_SPINE_RAMP[2]!, 255, 1, 0.5);
  hull.line(HCX - 28, 46, HCX + 28, 46, C8_SPINE_RAMP[4]!, 255, 2, 0.7);

  // Recessed blast-deflector radiator grilles at stern & bow of the island.
  for (const gy of [62, 318]) {
    hull.bevelPlate(124, gy, 48, 26, C8_CHARCOAL_RAMP, 2, 0.5, 10);
    hull.rect(127, gy + 3, 42, 20, B.charDeep, 255, 0.2);
    for (let x = 129; x < 168; x += 4) hull.rect(x, gy + 4, 2, 18, C8_SPINE_RAMP[3]!, 255, 0.66);
  }

  // Radar bridge island: armored block, window band, radar dome & mast.
  hull.bevelPlate(124, 118, 48, 44, C8_SPINE_RAMP, 3, 0.96, 22);
  hull.rect(128, 148, 40, 4, E.glass, 255, 0.7);
  for (let x = 130; x < 168; x += 6) hull.rect(x, 148, 3, 1, E.glassHi, 255, 0.76);
  hull.dome(HCX, 132, 11, 11, STEEL_RAMP, 0.98, 26);
  hull.line(HCX - 9, 132, HCX + 9, 132, STEEL_RAMP[0]!, 255, 1, 0.9);
  hull.line(HCX, 120, HCX, 112, STEEL_RAMP[3]!, 255, 1, 0.95);
  hull.line(HCX - 7, 114, HCX + 7, 114, STEEL_RAMP[3]!, 255, 1, 0.95);
  hull.set(HCX - 3, 128, FX.flashCream, 255, 1);

  // Dark armored core recess at logical (0, +2).
  const [ccx, ccy] = CORE_2X;
  hull.bevelPlate(ccx - 33, ccy - 31, 66, 62, C8_CHARCOAL_RAMP, 3, 0.62, 14);
  hull.rect(ccx - 30, ccy - 28, 60, 56, B.charDeep, 255, 0.16);
  for (const [rx, ry] of [
    [ccx - 31, ccy - 29],
    [ccx + 28, ccy - 29],
    [ccx - 31, ccy + 26],
    [ccx + 28, ccy + 26],
  ] as const) {
    hull.rivet(rx, ry, E.rivet, E.outline);
  }

  // Circular turbine-intake grille (spine landmark from `boss_s8.png`).
  const gcx = HCX;
  const gcy = 280;
  hull.dome(gcx, gcy, 21, 21, C8_SPINE_RAMP, 0.82, 16);
  for (let y = gcy - 17; y <= gcy + 17; y++) {
    for (let x = gcx - 17; x <= gcx + 17; x++) {
      const d = Math.hypot(x - gcx, y - gcy);
      if (d > 17) continue;
      const a = Math.atan2(y - gcy, x - gcx);
      const slat = Math.floor(((a + Math.PI) / (Math.PI * 2)) * 16) % 2 === 0;
      hull.set(x, y, d > 15 ? C8_CHARCOAL_RAMP[0]! : slat ? C8_CHARCOAL_RAMP[2]! : C8_CHARCOAL_RAMP[0]!, 255, 0.24);
    }
  }
  hull.dome(gcx, gcy, 5, 5, STEEL_RAMP, 0.9, 22);

  // Stepped rounded prow: concentric khaki step rings.
  for (let k = 0; k < 4; k++) {
    const r = 40 - k * 9;
    for (let a = 10; a <= 170; a += 1) {
      const rad = (a * Math.PI) / 180;
      const x = HCX + Math.cos(rad) * r;
      const y = 362 + Math.sin(rad) * r * 1.1;
      if (hull.alphaAt(Math.round(x), Math.round(y)) === 0) continue;
      hull.set(x, y, C8_SPINE_RAMP[0]!, 255, 0.5);
      hull.set(x, y - 1, C8_SPINE_RAMP[4]!, 255, 0.7);
    }
  }
  hull.dome(HCX, 372, 8, 7, C3_EMERALD_RAMP, 0.9, 20);
}

function bakeHull(includeNormals: boolean): BakedSprite2x {
  const hull = new Px2x(HULL_W, HULL_H, includeNormals);
  const left = leftHullPoly();
  const reg: Regions = { left, right: mirrorPts(left, HULL_W), spine: spinePoly() };

  // Twin long maroon catamaran hulls (shaded) — sculpted lobe sterns & tapered bow ramps.
  hull.shadePoly(reg.left, C8_MAROON_RAMP, { baseHeight: 0.72, specPower: 14, camberX: 0.3, camberY: 0.14 });
  hull.shadePoly(reg.right, C8_MAROON_RAMP, { baseHeight: 0.72, specPower: 14, camberX: 0.3, camberY: 0.14 });
  paintDecks(hull, reg);
  paintRunwayDetails(hull, 'L');
  paintRunwayDetails(hull, 'R');

  // Trefoil stern notches: dark rudder posts deep in the two V notches between the lobes.
  for (const nx of [104, 192]) {
    hull.cylinder(nx - 3, 18, 6, 30, 'vertical', C8_CHARCOAL_RAMP, 0.5, 10);
    hull.rect(nx - 1, 16, 2, 3, STEEL_RAMP[3]!, 255, 0.6);
  }

  paintSpine(hull, reg);

  // 4 deeply recessed circular pop-up shuttered gun-silo wells (amber hazard collar + iris seams).
  for (const [wx, wy] of HATCH_SOCKETS_2X) {
    for (let a = 0; a < 360; a += 3) {
      const rad = (a * Math.PI) / 180;
      const hex = Math.floor(a / 15) % 2 === 0 ? HAZARD_AMBER : C8_CHARCOAL_RAMP[0]!;
      hull.set(wx + Math.cos(rad) * (WELL_R + 4.5), wy + Math.sin(rad) * (WELL_R + 4.5), hex, 255, 0.5);
      hull.set(wx + Math.cos(rad) * (WELL_R + 5.3), wy + Math.sin(rad) * (WELL_R + 5.3), hex, 255, 0.5);
    }
    paintSocketWell(hull, wx, wy, WELL_R, C8_SPINE_RAMP);
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2 + 0.2;
      hull.line(wx + Math.cos(a) * 6, wy + Math.sin(a) * 6, wx + Math.cos(a + 0.5) * (WELL_R - 3), wy + Math.sin(a + 0.5) * (WELL_R - 3), C8_CHARCOAL_RAMP[2]!, 255, 1, 0.15);
    }
  }

  hull.outline(E.outline, 1, false);
  return hull.finalize('boss_c8_hull', 'L2_GroundUnits', 0.5, 0.5, 2, includeNormals);
}

/** Tall frothy bow/stern wake strip (`24×232`) streaming along the outer hull (under_hull, mirrored L/R). */
function bakeWake(frame: 0 | 1, includeNormals: boolean): BakedSprite2x {
  const w = 24;
  const h = 232;
  const px = new Px2x(w, h, includeNormals);
  const phase = frame * 7;
  for (let y = 0; y < h; y++) {
    const t = y / (h - 1); // 0 = stern end (top), 1 = bow end (bottom)
    // Bow wave flares outward at the bottom, trailing froth narrows toward the stern.
    const width = 6 + t * 12 + Math.sin((y + phase) * 0.21) * 2;
    const edge = 22;
    for (let x = 0; x < w; x++) {
      const d = edge - x;
      if (d < 0 || d > width) continue;
      const k = d / width;
      const churn = 0.5 + 0.5 * Math.sin((y + phase * 2) * 0.43 + x * 0.9);
      const fleck = hash2d(x, (y + phase * 3) >> 1, 840 + frame) > 0.78;
      const a = Math.round(Math.min(1, (1 - k) * 1.25) * (150 + churn * 100) * (0.62 + 0.38 * t));
      if (a < 24 && !fleck) continue;
      const hex = k < 0.35 || churn > 0.8 || fleck ? WAKE_RAMP[2]! : k < 0.65 ? WAKE_RAMP[1]! : WAKE_RAMP[0]!;
      px.set(x, y, hex, Math.max(a, fleck ? 150 : 0), 0.25);
    }
  }
  return px.finalize(`boss_c8_wake_${frame}`, 'L2_GroundUnits', 0.5, 0.5, 2, includeNormals);
}

/** Circular shuttered pop-up deck gun silo turret (`42×42`). */
function bakeHatch(mirror: boolean, includeNormals: boolean): BakedSprite2x {
  const px = new Px2x(42, 42, includeNormals);
  const c = 20.5;
  // Olive/emerald armored ring with iris shutter segment seams.
  px.dome(c, c, 20, 20, C8_SPINE_RAMP, 0.84, 18);
  px.dome(c, c, 16.5, 16.5, C3_EMERALD_RAMP, 0.88, 20);
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * Math.PI * 2;
    px.line(c + Math.cos(a) * 12, c + Math.sin(a) * 12, c + Math.cos(a) * 19, c + Math.sin(a) * 19, C8_SPINE_RAMP[0]!, 255, 1, 0.6);
  }
  for (let k = 0; k < 12; k++) {
    const a = (k / 12) * Math.PI * 2 + 0.26;
    px.rivet(c + Math.cos(a) * 18.2, c + Math.sin(a) * 18.2, E.rivet, C8_SPINE_RAMP[0]!);
  }
  // Twin heavy barrels (+Y, aim-rotated at runtime).
  for (const bx of [14, 23]) {
    px.cylinder(bx, 22, 5, 19, 'vertical', STEEL_RAMP, 0.92, 22);
    px.rect(bx, 39, 5, 2, E.muzzle, 255, 0.3);
    px.rect(bx, 30, 5, 1, STEEL_RAMP[0]!, 255, 0.6);
  }
  // Maroon armored cupola + sight hood.
  px.dome(c, 17, 10.5, 9.5, C8_MAROON_RAMP, 0.95, 22);
  px.rect(c - 4, 9, 8, 3, C8_CHARCOAL_RAMP[1]!, 255, 0.9);
  px.rect(c - 3, 10, 6, 1, E.glassHi, 255, 0.92);
  px.set(mirror ? 25 : 16, 13, FX.flashCream, 255, 0.98);
  px.outline(E.outline, 1, false);
  return px.finalize(mirror ? 'boss_c8_hatch_r' : 'boss_c8_hatch_l', 'L2_GroundUnits', 0.5, 0.5, 2, includeNormals);
}

/** Compact split catamaran hulk (`184×220`): two charred half-hulls torn apart, spine wreckage across the gap. */
function bakeHulkSplit(includeNormals: boolean): BakedSprite2x {
  const w = 184;
  const h = 220;
  const px = new Px2x(w, h, includeNormals);
  const remnant: MaterialRamp = [B.charDeep, C8_MAROON_RAMP[0]!, C8_MAROON_RAMP[1]!, C8_MAROON_RAMP[2]!];
  const half: Pt2[] = [
    ...arcPts(44, 30, 36, 22, 180, 360, 12),
    [80, 30],
    [82, 92],
    [76, 98],
    [84, 120],
    [80, 182],
    [70, 200],
    [52, 212],
    [34, 210],
    [18, 196],
    [8, 176],
    [8, 30],
  ];
  const right = mirrorPts(half, w);
  for (const poly of [half, right]) {
    px.shadePoly(poly, CHAR_RAMP, { baseHeight: 0.62, specPower: 10, camberX: 0.4, camberY: 0.2 });
  }
  // Scorched maroon deck livery remnants + broken ribs.
  for (let y = 26; y < 200; y++) {
    for (let x = 0; x < w; x++) {
      const lx = x < w / 2 ? x : w - 1 - x;
      if (lx < 14 || lx > 60) continue;
      if (px.alphaAt(x, y) === 0) continue;
      if (hash2d(x >> 2, y >> 3, 851) < 0.28) continue;
      const rib = lx % 6;
      const hex = rib === 0 ? remnant[0]! : rib === 1 ? remnant[3]! : remnant[hash2d(x, y, 852) > 0.5 ? 2 : 1]!;
      px.set(x, y, hex, 255, rib === 1 ? 0.6 : 0.45);
    }
  }
  // Charred khaki spine stubs torn off both inner flanks.
  px.bevelPlate(66, 40, 14, 60, [B.charDeep, C8_SPINE_RAMP[0]!, C8_SPINE_RAMP[1]!, C8_SPINE_RAMP[2]!], 2, 0.7, 12);
  px.bevelPlate(w - 80, 120, 14, 64, [B.charDeep, C8_SPINE_RAMP[0]!, C8_SPINE_RAMP[1]!, C8_SPINE_RAMP[2]!], 2, 0.7, 12);
  // Twisted steel girders spanning the torn gap.
  for (const [y0, y1] of [
    [62, 74],
    [116, 104],
    [166, 178],
  ] as const) {
    px.line(76, y0, w - 76, y1, E.steelDark, 255, 3, 0.55);
    px.line(76, y0, w - 76, y1, E.steelLight, 255, 1, 0.7);
  }
  // Exposed silo pits + scorch & cracks.
  for (const [cx, cy] of [
    [40, 54],
    [w - 41, 166],
  ] as const) {
    px.dome(cx, cy, 13, 13, C8_CHARCOAL_RAMP, 0.4, 8);
    px.dome(cx, cy, 8, 8, [E.muzzle, B.charDeep, C8_CHARCOAL_RAMP[0]!], 0.2, 4);
  }
  paintScorch(px, 46, 120, 18, 861, true);
  paintScorch(px, w - 46, 70, 16, 862, true);
  paintScorch(px, 82, 150, 12, 863, true);
  paintScorch(px, w - 84, 40, 11, 864, true);
  paintCrack(px, 16, 90, 70, 140, 871, C8_SPINE_RAMP[4]!, true);
  paintCrack(px, w - 20, 120, w - 70, 196, 872, C8_SPINE_RAMP[4]!, true);
  px.outline(E.outline, 1, false);
  return px.finalize('boss_c8_hulk_split', 'L2_GroundUnits', 0.5, 0.5, 2, includeNormals);
}

export function bakeBossC8Carrier(includeNormals: boolean): BakedSprite2x[] {
  return [
    bakeHull(includeNormals),
    bakeHulkSplit(includeNormals),
    bakeWake(0, includeNormals),
    bakeWake(1, includeNormals),
    bakeGenericScar('boss_c8_hull_scar_1', 88, 172, 1, C8_SPINE_RAMP[4]!, 810, 'L2_GroundUnits', includeNormals),
    bakeGenericScar('boss_c8_hull_scar_2', 88, 172, 2, C8_SPINE_RAMP[4]!, 810, 'L2_GroundUnits', includeNormals),
    bakeGenericScar('boss_c8_hull_scar_3', 88, 172, 3, C8_SPINE_RAMP[4]!, 810, 'L2_GroundUnits', includeNormals),
    bakeHatch(false, includeNormals),
    bakeHatch(true, includeNormals),
    bakeGenericTurretWreck('boss_c8_turret_wreck', 36, 36, 0, C8_MAROON_RAMP[4]!, 820, 'L2_GroundUnits', includeNormals),
    bakeGenericTurretWreck('boss_c8_turret_wreck_1', 36, 36, 1, C8_SPINE_RAMP[4]!, 821, 'L2_GroundUnits', includeNormals),
    ...bakeCoreSet({
      prefix: 'boss_c8',
      w: 58,
      h: 54,
      shutterW: 26,
      shutterH: 46,
      frameRamp: C8_SPINE_RAMP,
      shutterRamp: C8_CHARCOAL_RAMP,
      reactorRamp: AMBER_CORE_RAMP,
      style: 'spiral',
      layer: 'L2_GroundUnits',
      seed: 830,
      includeNormals,
    }),
  ];
}
