/**
 * Fire Sharker v0.3 — Native 2× Hi-Bit Hangar Airframes, Propulsion, Wing Pods & Drones.
 *
 * ZERO PixiJS / DOM imports — pure deterministic `Px2x` pixel-art bakery safe for headless Vitest.
 *
 * All 4 Hangar warbirds (`chassis_balanced`, `chassis_interceptor`, `chassis_gunship`,
 * `chassis_phantom`) are built directly from the single-source-of-truth polygon geometry in
 * `src/content/airframeHulls.ts` (`AIRFRAME_HULLS`), scaled into native `40×44` (`pixelScale: 2`,
 * `L3_AirUnits`) across 2 pilot liveries (`p1` crimson, `p2` amber-gold) × 5 banking angles
 * (`bm2`, `bm1`, `b0`, `bp1`, `bp2`).
 *
 * Every airframe obeys the Toaplan Palette Law (raw + all 4 CVD/HC matrices), carries pairwise
 * `b0` silhouette IoU < 0.70, and passes the >= 4-step / >= 0.12-delta anti-flatness craft gate.
 */
import { AIRFRAME_HULLS, type HullPoint } from '@content/airframeHulls';
import type { AirframeId } from '@content/types';
import {
  AIRFRAME,
  ENEMY,
  FX,
  PLAYER,
  POWER,
  V03_LIVING,
  WEAPON,
  type PilotRamp,
} from '../../palette';
import { Px2x, type BakeOptions, type BakedSprite2x, type MaterialRamp, type Pt2 } from './px2x';

export type PilotIndex = 0 | 1;
export type BankIdx = -2 | -1 | 0 | 1 | 2;
export type BankSuffix = 'bm2' | 'bm1' | 'b0' | 'bp1' | 'bp2';
export type AirframeShortKey = 'balanced' | 'interceptor' | 'gunship' | 'phantom';

export type AirframeSpriteId = `airframe_${AirframeShortKey}_p${1 | 2}_${BankSuffix}`;

const AIRFRAME_SHORT_KEY: Readonly<Record<AirframeId, AirframeShortKey>> = {
  chassis_balanced: 'balanced',
  chassis_interceptor: 'interceptor',
  chassis_gunship: 'gunship',
  chassis_phantom: 'phantom',
};

const BANK_SUFFIX: Readonly<Record<BankIdx, BankSuffix>> = {
  [-2]: 'bm2',
  [-1]: 'bm1',
  [0]: 'b0',
  [1]: 'bp1',
  [2]: 'bp2',
};

const BANK_INDICES: readonly BankIdx[] = [-2, -1, 0, 1, 2];

export interface BankTransform {
  readonly leftScale: number;
  readonly rightScale: number;
  readonly rollTilt: number;
}

export const BANK_TRANSFORMS: Readonly<Record<BankIdx, BankTransform>> = {
  [-2]: { leftScale: 0.72, rightScale: 0.96, rollTilt: -0.88 },
  [-1]: { leftScale: 0.88, rightScale: 0.98, rollTilt: -0.44 },
  [0]: { leftScale: 1.0, rightScale: 1.0, rollTilt: 0 },
  [1]: { leftScale: 0.98, rightScale: 0.88, rollTilt: 0.44 },
  [2]: { leftScale: 0.96, rightScale: 0.72, rollTilt: 0.88 },
};

/** Foreshortening scale factor for port (`-1`) or starboard (`+1`) wing sockets at a given bank angle. */
export function bankSideScale(side: -1 | 1, bank: BankIdx): number {
  const t = BANK_TRANSFORMS[bank];
  return side < 0 ? t.leftScale : t.rightScale;
}

/** Resolve the canonical 2× airframe sprite id for a given chassis, pilot (`0 | 1`), and bank step (`-2..+2`). */
export function airframeSpriteId(airframeId: AirframeId, pilot: PilotIndex, bankIdx: BankIdx): AirframeSpriteId {
  const shortKey = AIRFRAME_SHORT_KEY[airframeId];
  const pNum: 1 | 2 = pilot === 0 ? 1 : 2;
  return `airframe_${shortKey}_p${pNum}_${BANK_SUFFIX[bankIdx]}`;
}

/**
 * Wing pod mount sockets per airframe in logical `270×360` pixels relative to the ship's center anchor.
 * Derived from `AIRFRAME_HULLS[id].sockets.wingman` / `ordnance` scaled into `20×22` logical space.
 */
export const AIRFRAME_WING_POD_SOCKETS: Readonly<
  Record<AirframeId, readonly [readonly [number, number], readonly [number, number]]>
> = {
  chassis_balanced: [
    [-6.0, 2.0],
    [6.0, 2.0],
  ],
  chassis_interceptor: [
    [-4.5, 3.5],
    [4.5, 3.5],
  ],
  chassis_gunship: [
    [-7.0, 1.5],
    [7.0, 1.5],
  ],
  chassis_phantom: [
    [-6.5, 4.0],
    [6.5, 4.0],
  ],
};

export interface AirframePropulsionSpec {
  readonly kind: 'prop' | 'jet';
  /** Attachment offsets in logical `270×360` pixels relative to the ship's center anchor. */
  readonly offsets: readonly (readonly [number, number])[];
}

/** Per-airframe propulsion style & nozzle/spinner attachment points (logical pixels from center). */
export const AIRFRAME_PROPULSION: Readonly<Record<AirframeId, AirframePropulsionSpec>> = {
  chassis_balanced: {
    kind: 'prop',
    offsets: [[0, -9.2]],
  },
  chassis_interceptor: {
    kind: 'jet',
    offsets: [
      [-1.25, 9.5],
      [1.25, 9.5],
    ],
  },
  chassis_gunship: {
    kind: 'prop',
    offsets: [
      [-4.5, -6.2],
      [4.5, -6.2],
    ],
  },
  chassis_phantom: {
    kind: 'jet',
    offsets: [[0, 6.5]],
  },
};

// ─────────────────────────────────────────────────────────────────────────────
// Shared material ramps (100% audited palette tokens)
// ─────────────────────────────────────────────────────────────────────────────

const COWL_RAMP: MaterialRamp = [AIRFRAME.strut, AIRFRAME.cowl, AIRFRAME.cowlLight, AIRFRAME.cowlHi];
const CANOPY_RAMP: MaterialRamp = [AIRFRAME.canopy, ENEMY.glass, ENEMY.glassHi, AIRFRAME.canopyHi, AIRFRAME.glint];
const STEEL_RAMP: MaterialRamp = [ENEMY.steelDeep, ENEMY.steelDark, ENEMY.steel, ENEMY.steelLight, ENEMY.steelHi];
const GOLD_RAMP: MaterialRamp = [POWER.goldDeep, PLAYER.p2.main, POWER.gold, POWER.goldHi];

function pilotBodyRamp(p: PilotRamp): MaterialRamp {
  return [p.deep, p.dark, p.main, p.light, p.hi];
}

function pilotStripeRamp(p: PilotRamp, isP1: boolean): MaterialRamp {
  return isP1
    ? [ENEMY.tanDark, ENEMY.tanLight, p.stripe, FX.flashCream]
    : [ENEMY.steelDeep, p.stripe, ENEMY.steelDark, ENEMY.steel];
}

// ─────────────────────────────────────────────────────────────────────────────
// Hull coordinate projection (`AIRFRAME_HULLS` 240×150 schematic → 40×44 native 2×)
// ─────────────────────────────────────────────────────────────────────────────

const SHIP_W = 40;
const SHIP_H = 44;
const CX = 19.5;
const SCALE_X = 17.5 / 58.0; // maps max ±58 schematic half-span cleanly inside 1.5px outline margin
const SCALE_Y = 37.5 / 132.0; // maps y=2..132 cleanly into y=2..40 with outline margin
const OFFSET_Y = 2.0;

function mapHullPoint(hx: number, hy: number, bank: BankTransform, xMult = 1, yShift = 0): Pt2 {
  const sideScale = hx < 0 ? bank.leftScale : bank.rightScale;
  return [CX + hx * xMult * SCALE_X * sideScale, OFFSET_Y + hy * SCALE_Y + yShift];
}

/** Build full closed polygon from `AIRFRAME_HULLS[id].half` mirrored across the centreline. */
function buildHullPolygon(half: readonly HullPoint[], bank: BankTransform, xMult = 1, yShift = 0): Pt2[] {
  const pts: Pt2[] = [];
  for (let i = 0; i < half.length; i++) {
    const [hx, hy] = half[i]!;
    pts.push(mapHullPoint(hx, hy, bank, xMult, yShift));
  }
  for (let i = half.length - 2; i >= 1; i--) {
    const [hx, hy] = half[i]!;
    pts.push(mapHullPoint(-hx, hy, bank, xMult, yShift));
  }
  return pts;
}

/** Clip & paint a crisp banked squadron stripe polygon over already-painted hull pixels. */
function paintClippedWingStripe(
  px: Px2x,
  hullMask: Uint8Array,
  pts: readonly Pt2[],
  ramp: MaterialRamp,
  rollTilt: number,
): void {
  const tmp = new Px2x(px.w, px.h);
  tmp.shadePoly(pts, ramp, { rollTilt, baseHeight: 0.72, specPower: 10, camberX: 0.35, camberY: 0.25 });
  for (let y = 0; y < px.h; y++) {
    for (let x = 0; x < px.w; x++) {
      const idx = y * px.w + x;
      if (hullMask[idx] === 0) continue;
      if (tmp.alphaAt(x, y) === 0) continue;
      const o = idx * 4;
      px.rgba[o] = tmp.rgba[o]!;
      px.rgba[o + 1] = tmp.rgba[o + 1]!;
      px.rgba[o + 2] = tmp.rgba[o + 2]!;
      px.rgba[o + 3] = 255;
    }
  }
}

/** Snapshot opaque mask of current canvas. */
function captureAlphaMask(px: Px2x): Uint8Array {
  const mask = new Uint8Array(px.w * px.h);
  for (let i = 0; i < mask.length; i++) mask[i] = px.rgba[i * 4 + 3]! > 0 ? 1 : 0;
  return mask;
}

/** Paint a 2× specular glass canopy dome with crisp dark frame & emissive sky glint. */
function paintCanopy(
  px: Px2x,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  frameHex: number,
  rollTilt: number,
): void {
  // Subtle dark metallic canopy frame rim
  px.dome(cx + rollTilt * 0.4, cy, rx + 0.85, ry + 0.85, [frameHex, AIRFRAME.strut, AIRFRAME.cowl], 0.72, 8);
  // Specular cyan/ice canopy glass + subtle emissive bounce
  px.dome(cx + rollTilt * 0.5, cy, rx, ry, CANOPY_RAMP, 0.9, 28, AIRFRAME.canopyHi);
  // Crisp sunlit specular glint on upper-left quadrant
  const gx = Math.round(cx - rx * 0.35 + rollTilt * 0.4);
  const gy = Math.round(cy - ry * 0.4);
  px.set(gx, gy, AIRFRAME.glint, 255, 0.98, -0.5, -0.6, 0.62);
  px.setEmissive(gx, gy, AIRFRAME.glint, 220);
  px.set(gx, gy + 1, AIRFRAME.canopyHi, 255, 0.95, -0.4, -0.4, 0.82);
  px.setEmissive(gx, gy + 1, AIRFRAME.canopyHi, 160);
}

/** Draw mirrored structural panel seams from `AIRFRAME_HULLS[id].spars`. */
function paintHullSpars(
  px: Px2x,
  airframeId: AirframeId,
  bank: BankTransform,
  darkHex: number,
  hiHex: number,
  xMult = 1,
  yShift = 0,
): void {
  const spec = AIRFRAME_HULLS[airframeId];
  for (const [p0, p1] of spec.spars) {
    const aR = mapHullPoint(p0[0], p0[1], bank, xMult, yShift);
    const bR = mapHullPoint(p1[0], p1[1], bank, xMult, yShift);
    px.panelSeam(aR[0], aR[1], bR[0], bR[1], darkHex, hiHex);
    if (p0[0] !== 0 || p1[0] !== 0) {
      const aL = mapHullPoint(-p0[0], p0[1], bank, xMult, yShift);
      const bL = mapHullPoint(-p1[0], p1[1], bank, xMult, yShift);
      px.panelSeam(aL[0], aL[1], bL[0], bL[1], darkHex, hiHex);
    }
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Per-chassis 2× Hi-Bit warbird painters
// ─────────────────────────────────────────────────────────────────────────────

function paintAirframe(
  px: Px2x,
  airframeId: AirframeId,
  pilot: PilotIndex,
  bankIdx: BankIdx,
): void {
  const isP1 = pilot === 0;
  const pRamp = isP1 ? PLAYER.p1 : PLAYER.p2;
  const bodyRamp = pilotBodyRamp(pRamp);
  const stripeRamp = pilotStripeRamp(pRamp, isP1);
  const bank = BANK_TRANSFORMS[bankIdx];
  const spec = AIRFRAME_HULLS[airframeId];

  if (airframeId === 'chassis_balanced') {
    // MK-I Fire Shark — iconic swept-wing shark warbird with forward nose cowl & wing stripes
    const hullPts = buildHullPolygon(spec.half, bank, 1.04, 0);
    px.shadePoly(hullPts, bodyRamp, {
      rollTilt: bank.rollTilt,
      baseHeight: 0.66,
      specPower: 18,
      camberX: 0.56,
      camberY: 0.36,
    });
    const hullMask = captureAlphaMask(px);

    // Squadron stripes across mid-wings
    for (const side of [-1, 1] as const) {
      const sPts: Pt2[] = [
        mapHullPoint(side * 24, 62, bank, 1.04),
        mapHullPoint(side * 34, 70, bank, 1.04),
        mapHullPoint(side * 34, 96, bank, 1.04),
        mapHullPoint(side * 24, 94, bank, 1.04),
      ];
      paintClippedWingStripe(px, hullMask, sPts, stripeRamp, bank.rollTilt);
    }

    // Fuselage metallic spine + forward radial nose cowl
    px.cylinder(CX - 2.3, 4.5, 4.6, 8.5, 'vertical', COWL_RAMP, 0.8, 22);
    px.cylinder(CX - 1.5, 3.0, 3.0, 2.5, 'vertical', STEEL_RAMP, 0.85, 24);
    // Wingtip cannon blisters
    for (const side of [-1, 1] as const) {
      const tip = mapHullPoint(side * 44, 77, bank, 1.04);
      px.cylinder(tip[0] - 1, tip[1] - 2, 2.2, 6, 'vertical', COWL_RAMP, 0.72, 14);
    }

    paintHullSpars(px, airframeId, bank, pRamp.deep, pRamp.light, 1.04);
    // Tail rudder ridge
    px.panelSeam(CX, 32, CX, 39, pRamp.deep, pRamp.hi);
    // Wing root rivets
    for (const side of [-1, 1] as const) {
      const r1 = mapHullPoint(side * 12, 64, bank, 1.04);
      const r2 = mapHullPoint(side * 12, 84, bank, 1.04);
      px.rivet(r1[0], r1[1], pRamp.hi, pRamp.deep);
      px.rivet(r2[0], r2[1], pRamp.hi, pRamp.deep);
    }
    paintCanopy(px, CX, 18.5, 2.5, 4.5, pRamp.deep, bank.rollTilt);
  } else if (airframeId === 'chassis_interceptor') {
    // Valkyrie — razor-thin needle-nose delta interceptor with forward canards & twin jets
    // Slightly narrower wing factor + crisp forward canards for distinct silhouette vs Balanced
    const hullPts = buildHullPolygon(spec.half, bank, 0.9, 1.0);
    px.shadePoly(hullPts, bodyRamp, {
      rollTilt: bank.rollTilt,
      baseHeight: 0.64,
      specPower: 22,
      camberX: 0.64,
      camberY: 0.34,
    });

    // Forward swept supersonic canards (distinctive interceptor silhouette cue)
    for (const side of [-1, 1] as const) {
      const canard: Pt2[] = [
        mapHullPoint(side * 4, 30, bank, 0.9, 1.0),
        mapHullPoint(side * 24, 44, bank, 0.9, 1.0),
        mapHullPoint(side * 22, 50, bank, 0.9, 1.0),
        mapHullPoint(side * 5, 44, bank, 0.9, 1.0),
      ];
      px.shadePoly(canard, bodyRamp, {
        rollTilt: bank.rollTilt,
        baseHeight: 0.7,
        specPower: 18,
        camberX: 0.55,
        camberY: 0.3,
      });
    }

    const hullMask = captureAlphaMask(px);
    // Racing dart stripes along delta leading edges
    for (const side of [-1, 1] as const) {
      const stripe: Pt2[] = [
        mapHullPoint(side * 10, 62, bank, 0.9, 1.0),
        mapHullPoint(side * 28, 86, bank, 0.9, 1.0),
        mapHullPoint(side * 25, 102, bank, 0.9, 1.0),
        mapHullPoint(side * 10, 96, bank, 0.9, 1.0),
      ];
      paintClippedWingStripe(px, hullMask, stripe, stripeRamp, bank.rollTilt);
    }

    // Needle nose pitot & slender metallic fuselage spine
    px.cylinder(CX - 1.4, 2.0, 2.8, 10.0, 'vertical', COWL_RAMP, 0.84, 24);
    px.line(CX, 1, CX, 4, AIRFRAME.cowlHi, 255, 1);

    // Twin jet afterburner nozzles at tail with subtle cyan/amber inner glow (exact ±1.25 logical px on b0)
    for (const side of [-1, 1] as const) {
      const nx = CX + side * 2.5 * bankSideScale(side, bankIdx);
      const x0 = Math.round(nx - 1.0);
      px.cylinder(x0, 37.5, 3, 4.2, 'vertical', STEEL_RAMP, 0.72, 18);
      px.set(Math.round(nx), 41, WEAPON.spread.bright, 255, 0.5);
      px.setEmissive(Math.round(nx), 41, WEAPON.spread.bright, 230);
    }

    paintHullSpars(px, airframeId, bank, pRamp.deep, pRamp.light, 0.9, 1.0);
    for (const side of [-1, 1] as const) {
      const r = mapHullPoint(side * 9, 76, bank, 0.9, 1.0);
      px.rivet(r[0], r[1], pRamp.hi, pRamp.deep);
    }
    paintCanopy(px, CX, 17.5, 2.1, 5.2, pRamp.deep, bank.rollTilt);
  } else if (airframeId === 'chassis_gunship') {
    // Ironclad — wide armored twin-nacelle flying fortress with broad wings & heavy tail
    const hullPts = buildHullPolygon(spec.half, bank, 1.04, 0);
    px.shadePoly(hullPts, bodyRamp, {
      rollTilt: bank.rollTilt,
      baseHeight: 0.68,
      specPower: 14,
      camberX: 0.48,
      camberY: 0.34,
    });
    const hullMask = captureAlphaMask(px);

    // Broad armored wing stripes
    for (const side of [-1, 1] as const) {
      const stripe: Pt2[] = [
        mapHullPoint(side * 34, 52, bank, 1.04),
        mapHullPoint(side * 46, 58, bank, 1.04),
        mapHullPoint(side * 46, 98, bank, 1.04),
        mapHullPoint(side * 34, 98, bank, 1.04),
      ];
      paintClippedWingStripe(px, hullMask, stripe, stripeRamp, bank.rollTilt);
    }

    // Twin oversized outboard cylindrical propeller nacelles strictly symmetric at CX ± 9 (±4.5 logical px on b0)
    const nacY = OFFSET_Y + 36 * SCALE_Y;
    for (const side of [-1, 1] as const) {
      const scale = bankSideScale(side, bankIdx);
      const nacX = CX + side * 9.0 * scale;
      const nacW = bankIdx === 0 ? 6 : Math.max(4, Math.round(5.0 * scale));
      const capW = bankIdx === 0 ? 4 : Math.max(3, Math.round(3.6 * scale));
      const bodyX0 = Math.round(nacX - (nacW - 1) * 0.5);
      const capX0 = Math.round(nacX - (capW - 1) * 0.5);
      px.cylinder(bodyX0, nacY, nacW, 18.5, 'vertical', COWL_RAMP, 0.82, 20);
      // Armored nose cowling cap & intake
      px.cylinder(capX0, nacY - 2.0, capW, 3.0, 'vertical', STEEL_RAMP, 0.88, 24);
      // Nacelle armor rivets
      const rx = Math.round(nacX - 0.5);
      px.rivet(rx, nacY + 4, AIRFRAME.cowlHi, AIRFRAME.strut);
      px.rivet(rx, nacY + 13, AIRFRAME.cowlHi, AIRFRAME.strut);
    }

    // Broad central armored nose cannon bay & glacis (x = 16..23, strictly symmetric around CX = 19.5)
    px.bevelPlate(16, 7.0, 8, 7.5, COWL_RAMP, 2, 0.78, 16);
    px.line(18, 5.5, 18, 8.0, ENEMY.barrel, 255, 1);
    px.line(21, 5.5, 21, 8.0, ENEMY.barrel, 255, 1);

    paintHullSpars(px, airframeId, bank, pRamp.deep, pRamp.hi, 1.04);
    // Heavy dorsal armor panel + rivets
    px.panelSeam(CX - 3, 27, CX + 3, 27, pRamp.deep, pRamp.hi);
    px.rivet(CX - 3, 29, pRamp.hi, pRamp.deep);
    px.rivet(CX + 2, 29, pRamp.hi, pRamp.deep);
    paintCanopy(px, CX, 19.0, 3.1, 4.4, pRamp.deep, bank.rollTilt);
  } else {
    // Phantom Experimental — stealth flying-wing chevron (zero protruding tailplane!)
    const hullPts = buildHullPolygon(spec.half, bank, 1.04, 1.5);
    px.shadePoly(hullPts, bodyRamp, {
      rollTilt: bank.rollTilt,
      baseHeight: 0.62,
      specPower: 20,
      camberX: 0.62,
      camberY: 0.4,
    });
    const hullMask = captureAlphaMask(px);

    // Angular chevron wing stripes sweeping outward
    for (const side of [-1, 1] as const) {
      const stripe: Pt2[] = [
        mapHullPoint(side * 16, 48, bank, 1.04, 1.5),
        mapHullPoint(side * 44, 88, bank, 1.04, 1.5),
        mapHullPoint(side * 38, 108, bank, 1.04, 1.5),
        mapHullPoint(side * 16, 74, bank, 1.04, 1.5),
      ];
      paintClippedWingStripe(px, hullMask, stripe, stripeRamp, bank.rollTilt);
    }

    // Faceted stealth dorsal intake spine & recessed vectoring exhaust slot
    const spine: Pt2[] = [
      mapHullPoint(0, 14, bank, 1.04, 1.5),
      mapHullPoint(7, 38, bank, 1.04, 1.5),
      mapHullPoint(6, 98, bank, 1.04, 1.5),
      mapHullPoint(0, 108, bank, 1.04, 1.5),
      mapHullPoint(-6, 98, bank, 1.04, 1.5),
      mapHullPoint(-7, 38, bank, 1.04, 1.5),
    ];
    px.shadePoly(spine, COWL_RAMP, {
      rollTilt: bank.rollTilt,
      baseHeight: 0.78,
      specPower: 22,
      camberX: 0.5,
      camberY: 0.28,
    });

    // Wingtip stealth ECM needles
    for (const side of [-1, 1] as const) {
      const tip = mapHullPoint(side * 56, 96, bank, 1.04, 1.5);
      px.line(tip[0], tip[1] - 4, tip[0], tip[1] + 2, AIRFRAME.cowlHi, 255, 1);
    }

    // Recessed glowing thrust-vector exhaust port at rear notch
    px.rect(CX - 2.5, 33, 5, 2, ENEMY.steelDeep, 255, 0.5);
    px.line(CX - 1.5, 34, CX + 1.5, 34, WEAPON.spread.bright, 255, 1);
    px.setEmissive(CX - 1, 34, WEAPON.spread.bright, 230);
    px.setEmissive(CX, 34, WEAPON.spread.core, 255);
    px.setEmissive(CX + 1, 34, WEAPON.spread.bright, 230);

    paintHullSpars(px, airframeId, bank, pRamp.deep, pRamp.light, 1.04, 1.5);
    for (const side of [-1, 1] as const) {
      const r = mapHullPoint(side * 22, 82, bank, 1.04, 1.5);
      px.rivet(r[0], r[1], pRamp.hi, pRamp.deep);
    }
    paintCanopy(px, CX, 19.5, 2.6, 4.8, AIRFRAME.strut, bank.rollTilt);
  }

  // Crisp 1px dark arcade outline around the entire warbird silhouette
  px.outline(pRamp.outline, 1, false);
}

// ─────────────────────────────────────────────────────────────────────────────
// Propulsion FX, Wing Pods & 2× Wingman Drones
// ─────────────────────────────────────────────────────────────────────────────

function bakePropBlur(frame: 0 | 1 | 2): BakedSprite2x {
  const px = new Px2x(16, 4);
  // Crisp 16×4 (8 logical px wide) translucent spinning 2× propeller blur disc with strobing blade tips & hub spinner
  const tipOffset = frame * 2;
  for (let x = 0; x < 16; x++) {
    const dist = Math.abs(x - 7.5) / 7.5;
    const baseAlpha = Math.round((1 - dist * 0.5) * 175);
    const bladeBand = ((x + tipOffset) % 4) < 2;
    const topHex = bladeBand ? AIRFRAME.cowlHi : AIRFRAME.prop;
    const botHex = bladeBand ? AIRFRAME.prop : AIRFRAME.cowlLight;
    px.set(x, 1, topHex, Math.min(240, baseAlpha + 35), 0.7);
    px.set(x, 2, botHex, baseAlpha, 0.5);
    if (dist < 0.55) {
      px.set(x, 0, AIRFRAME.cowlLight, Math.round(baseAlpha * 0.45), 0.4);
      px.set(x, 3, AIRFRAME.cowl, Math.round(baseAlpha * 0.45), 0.4);
    }
  }
  // Strobing bright blade tips (shifted per frame for crisp 60Hz spin)
  const lx = 1 + frame;
  const rx = 14 - frame;
  px.set(lx, 1, AIRFRAME.glint, 235, 0.9);
  px.set(rx, 1, AIRFRAME.glint, 235, 0.9);
  // Central spinner nut
  px.dome(7.5, 1.5, 1.8, 1.4, COWL_RAMP, 0.85, 24);
  return px.finalize(`fx_prop_blur_${frame}`, 'L3_AirUnits', 0.5, 0.5, 2, false);
}

function bakeAfterburner(frame: 0 | 1 | 2): BakedSprite2x {
  const px = new Px2x(12, 16);
  const cx = 5.5;
  const maxLen = frame === 0 ? 12.5 : frame === 1 ? 15.0 : 13.5;
  const maxWidth = frame === 0 ? 3.8 : frame === 1 ? 4.4 : 4.0;
  for (let y = 0; y < 16; y++) {
    const t = y / maxLen;
    if (t > 1) continue;
    const wobble = Math.sin(y * 1.1 + frame * 2.1) * 0.35;
    const hw = maxWidth * (1 - t * 0.78) * (0.85 + 0.15 * Math.cos(y * 1.5 + frame));
    for (let x = 0; x < 12; x++) {
      const dx = Math.abs(x - cx - wobble);
      if (dx > hw) continue;
      const u = dx / Math.max(0.4, hw);
      const heat = (1 - t * 0.7) * (1 - u * 0.65);
      let hex: number;
      let alpha = 255;
      if (heat > 0.72) hex = FX.flashWhite;
      else if (heat > 0.52) hex = WEAPON.spread.core;
      else if (heat > 0.34) hex = WEAPON.spread.bright;
      else if (heat > 0.18) {
        hex = WEAPON.flame.cobaltHi;
        alpha = 220;
      } else {
        hex = WEAPON.flame.cobalt;
        alpha = 165;
      }
      px.set(x, y, hex, alpha, 0.7);
      if (heat > 0.28) {
        px.setEmissive(x, y, hex, Math.min(255, Math.round(heat * 280)));
      }
    }
  }
  return px.finalize(`fx_afterburner_${frame}`, 'L3_AirUnits', 0.5, 0.0, 2, false);
}

function bakeWingPod(level: 2 | 3 | 4, includeNormals: boolean): BakedSprite2x {
  const px = new Px2x(6, 10);
  const bodyRamp = level === 4 ? GOLD_RAMP : STEEL_RAMP;
  // Tapered armored weapon pod body
  px.cylinder(1, 2, 4, 7, 'vertical', bodyRamp, 0.75, 20);
  // Gun barrel tip (top)
  px.rect(2, 0, 2, 2, ENEMY.barrel, 255, 0.8);
  px.set(2, 0, level === 4 ? POWER.goldHi : ENEMY.steelHi, 255, 0.9);
  // Power-level energy core pip + emissive glow
  const glowHex = level === 4 ? POWER.goldHi : level === 3 ? POWER.emeraldHi : POWER.pip;
  const glowMid = level === 4 ? POWER.gold : level === 3 ? POWER.emerald : POWER.pip;
  px.set(2, 5, glowHex, 255, 0.92);
  px.set(3, 5, glowMid, 255, 0.88);
  px.setEmissive(2, 5, glowHex, 240);
  px.setEmissive(3, 5, glowMid, 210);
  if (level >= 3) {
    px.set(2, 6, glowMid, 255, 0.85);
    px.setEmissive(2, 6, glowMid, 180);
  }
  px.outline(ENEMY.outline, 1, false);
  return px.finalize(`wing_pod_lv${level}`, 'L3_AirUnits', 0.5, 0.5, 2, includeNormals);
}

function bakeDroneFlank(includeNormals: boolean): BakedSprite2x {
  const px = new Px2x(20, 20);
  // Twin stub stabilizer winglets
  px.bevelPlate(1, 7, 5, 6, STEEL_RAMP, 1, 0.55, 14);
  px.bevelPlate(14, 7, 5, 6, STEEL_RAMP, 1, 0.55, 14);
  // Forward laser barrel
  px.cylinder(8, 1, 4, 5, 'vertical', COWL_RAMP, 0.78, 18);
  // Spherical armored fuselage dome
  px.dome(9.5, 10.5, 6.2, 6.8, STEEL_RAMP, 0.82, 22);
  // Rivets & recessed seam
  px.panelSeam(5, 10, 14, 10, ENEMY.steelDeep, ENEMY.steelLight);
  px.rivet(6, 7, ENEMY.rivet, ENEMY.steelDeep);
  px.rivet(12, 7, ENEMY.rivet, ENEMY.steelDeep);
  // Cyan optical sensor eye + emissive core
  px.dome(9.5, 12.0, 2.4, 2.4, CANOPY_RAMP, 0.92, 28, WEAPON.spread.bright);
  px.set(9, 11, AIRFRAME.glint, 255, 0.98);
  px.setEmissive(9, 11, AIRFRAME.glint, 240);
  // Exhaust vent at rear
  px.rect(8, 17, 4, 2, V03_LIVING.arcOuter, 255, 0.5);
  px.setEmissive(9, 18, V03_LIVING.arcCore, 200);
  px.outline(ENEMY.outline, 1, false);
  return px.finalize('drone_flank', 'L3_AirUnits', 0.5, 0.5, 2, includeNormals);
}

function bakeDronePointDefense(includeNormals: boolean): BakedSprite2x {
  const px = new Px2x(20, 20);
  // Hexagonal armored intercept chassis
  const hexPts: Pt2[] = [
    [9.5, 1.5],
    [17.5, 5.5],
    [17.5, 14.0],
    [9.5, 18.0],
    [1.5, 14.0],
    [1.5, 5.5],
  ];
  px.shadePoly(hexPts, STEEL_RAMP, { baseHeight: 0.72, specPower: 18, camberX: 0.52, camberY: 0.45 });
  // Panel bevel seams & corner rivets
  px.panelSeam(4, 9, 15, 9, ENEMY.steelDeep, ENEMY.steelHi);
  px.rivet(5, 5, ENEMY.rivet, ENEMY.steelDeep);
  px.rivet(13, 5, ENEMY.rivet, ENEMY.steelDeep);
  px.rivet(5, 13, ENEMY.rivet, ENEMY.steelDeep);
  px.rivet(13, 13, ENEMY.rivet, ENEMY.steelDeep);
  // Emerald/cyan point-defense emitter dome + bright emissive core
  px.dome(9.5, 9.5, 4.4, 4.4, [ENEMY.glass, AIRFRAME.canopyHi, POWER.pip, AIRFRAME.glint], 0.9, 28, POWER.pip);
  px.set(8, 8, AIRFRAME.glint, 255, 0.98);
  px.setEmissive(8, 8, AIRFRAME.glint, 250);
  px.setEmissive(9, 9, POWER.pip, 220);
  px.outline(ENEMY.outline, 1, false);
  return px.finalize('drone_point_defense', 'L3_AirUnits', 0.5, 0.5, 2, includeNormals);
}

// ─────────────────────────────────────────────────────────────────────────────
// Public entry point
// ─────────────────────────────────────────────────────────────────────────────

const ALL_AIRFRAME_IDS: readonly AirframeId[] = [
  'chassis_balanced',
  'chassis_interceptor',
  'chassis_gunship',
  'chassis_phantom',
];

/**
 * Bake all native 2× player airframes (4 chassis × 2 pilots × 5 banks = 40 sprites),
 * 6 backward-compatible `plane_p{1,2}_{center,left,right}` aliases, 3 prop-blur frames,
 * 3 jet-afterburner frames, 3 wing pods (`lv2..4`), and 2 wingman drones (`57` sprites total).
 */
export function bakeAirframeSprites2x(opts?: BakeOptions): Map<string, BakedSprite2x> {
  const includeNormals = opts?.includeNormals !== false;
  const out = new Map<string, BakedSprite2x>();

  for (const airframeId of ALL_AIRFRAME_IDS) {
    for (const pilot of [0, 1] as const) {
      for (const bankIdx of BANK_INDICES) {
        const id = airframeSpriteId(airframeId, pilot, bankIdx);
        const px = new Px2x(SHIP_W, SHIP_H);
        paintAirframe(px, airframeId, pilot, bankIdx);
        out.set(id, px.finalize(id, 'L3_AirUnits', 0.5, 0.5, 2, includeNormals));
      }
    }
  }

  // Backward-compatible `plane_p{1,2}_{center,left,right}` matching `balanced` `b0 / bm2 / bp2`
  const compatMap: readonly (readonly [string, AirframeSpriteId])[] = [
    ['plane_p1_center', 'airframe_balanced_p1_b0'],
    ['plane_p1_left', 'airframe_balanced_p1_bm2'],
    ['plane_p1_right', 'airframe_balanced_p1_bp2'],
    ['plane_p2_center', 'airframe_balanced_p2_b0'],
    ['plane_p2_left', 'airframe_balanced_p2_bm2'],
    ['plane_p2_right', 'airframe_balanced_p2_bp2'],
  ];
  for (const [compatId, srcId] of compatMap) {
    const src = out.get(srcId)!;
    out.set(compatId, {
      ...src,
      id: compatId,
      rgba: new Uint8ClampedArray(src.rgba),
      ...(src.normalRgba ? { normalRgba: new Uint8ClampedArray(src.normalRgba) } : {}),
      ...(src.emissiveRgba ? { emissiveRgba: new Uint8ClampedArray(src.emissiveRgba) } : {}),
    });
  }

  // Propulsion FX
  for (const f of [0, 1, 2] as const) {
    const prop = bakePropBlur(f);
    out.set(prop.id, prop);
    const jet = bakeAfterburner(f);
    out.set(jet.id, jet);
  }

  // Wing pods Lv 2–4
  for (const lv of [2, 3, 4] as const) {
    const pod = bakeWingPod(lv, includeNormals);
    out.set(pod.id, pod);
  }

  // Wingman drones
  const flank = bakeDroneFlank(includeNormals);
  out.set(flank.id, flank);
  const pd = bakeDronePointDefense(includeNormals);
  out.set(pd.id, pd);

  return out;
}
