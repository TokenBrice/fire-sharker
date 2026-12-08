import { FX } from '../../../palette';
import { Px2x, hash2d, type BakedSprite2x, type MaterialRamp, type Pt2 } from '../px2x';
import {
  AMBER_CORE_RAMP,
  B,
  C4_BRONZE_RAMP,
  C4_IRON_RAMP,
  CHAR_RAMP,
  CYAN_CORE_RAMP,
  E,
  STEEL_RAMP,
  bakeGenericScar,
  bakeGenericTurretWreck,
  paintCrack,
  paintReactorInterior,
  paintScorch,
  paintSocketWell,
  type CoreSetOpts,
} from './shared';

export const CLASSIC_C4_BOSS_SPRITE_IDS = [
  'boss_c4_hull',
  'boss_c4_hulk_split',
  'boss_c4_bogie_0',
  'boss_c4_bogie_1',
  'boss_c4_gun_car_bogie_0',
  'boss_c4_gun_car_bogie_1',
  'boss_c4_hull_scar_1',
  'boss_c4_hull_scar_2',
  'boss_c4_hull_scar_3',
  'boss_c4_armor_l',
  'boss_c4_armor_r',
  'boss_c4_cannon_l',
  'boss_c4_cannon_r',
  'boss_c4_gun_car',
  'boss_c4_turret_wreck',
  'boss_c4_turret_wreck_1',
  'boss_c4_core_bay',
  'boss_c4_shutter_left',
  'boss_c4_shutter_right',
  'boss_c4_core_locked',
  'boss_c4_core_exposed',
] as const;

// ─────────────────────────────────────────────────────────────────────────────
// Stage 4 Boss: `boss_c4_rail_dome` — Dual-Track Rail Siege Fortress + Right-Track Gun-Train Car
// Ground-truth: `boss_s4.png` (1990 *Fire Shark* Mega Drive, `$61` body + `$46` armour + `$45` core)
//
// Fortress hull 200×308 (100×154 logical), centre (100,154). Sockets (2× hull px):
//   core(100,138) · armor_l(28,134) · armor_r(172,134) · cannon_l(48,242) · cannon_r(152,242)
// Gun-train car 84×148 (42×74 logical) rides the parallel right-hand track at +72 px — the hull's
// ±50 px half-width leaves a clean visible gap to the car (left edge at +51 px) on its own rail.
// ─────────────────────────────────────────────────────────────────────────────

/** Olive-grey ironclad hull plating (H ~80-90°, low saturation, 100% CVD-safe). */
const C4_OLIVE_HULL: MaterialRamp = [0x1b1f16, 0x2f3527, 0x485039, 0x646e50, 0x86916c, 0xaab490];
/** Dark olive-iron barred eye-cover leaves. */
const C4_EYE_COVER_RAMP: MaterialRamp = [0x121510, 0x1f241a, 0x2f3626, 0x434c36, 0x5e684c];
/** Recessed dark olive well / grille tone. */
const C4_WELL_RAMP: MaterialRamp = [0x0b0d09, 0x161a12, 0x23291c, 0x343c2a, 0x4a5440];
/** Gun-train gunmetal frame (H ~200°, S <= 0.30). */
const C4_GUNMETAL: MaterialRamp = [0x141a1e, 0x232c31, 0x37444a, 0x526269, 0x768a91, 0xa4b6bc];
/** Gun-train bright emerald armour livery. */
const C4_CAR_EMERALD: MaterialRamp = [0x0a3a1a, 0x10652b, 0x1a9a40, 0x2ed05c, 0x7cf29a, 0xc8ffd4];
/** Deep teal gun housing. */
const C4_CAR_TEAL: MaterialRamp = [0x062a2c, 0x0c4a4c, 0x137073, 0x1f9a9c, 0x4cc8c8];

const RED_EYE_RAMP: MaterialRamp = [E.warnRedDark, E.warnRed, FX.flashCream];

const CORE_D = 68;
const SHUTTER_W = 30;
const SHUTTER_H = 60;

/** Radially-shaded armoured annulus (bevelled ring rim catching the key light). */
function paintRing(
  px: Px2x,
  cx: number,
  cy: number,
  rIn: number,
  rOut: number,
  ramp: MaterialRamp,
  spec = 18,
  onlyOpaque = false,
): void {
  const mid = (rIn + rOut) * 0.5;
  const half = Math.max(0.5, (rOut - rIn) * 0.5);
  for (let y = Math.floor(cy - rOut - 1); y <= Math.ceil(cy + rOut + 1); y++) {
    for (let x = Math.floor(cx - rOut - 1); x <= Math.ceil(cx + rOut + 1); x++) {
      const dx = x - cx;
      const dy = y - cy;
      const d = Math.hypot(dx, dy);
      if (d < rIn || d > rOut) continue;
      if (onlyOpaque && px.alphaAt(x, y) === 0) continue;
      const t = (d - mid) / half; // -1 inner edge .. +1 outer edge
      const inv = 1 / Math.max(0.001, d);
      const nx = dx * inv * t * 0.85;
      const ny = dy * inv * t * 0.85;
      px.setShaded(x, y, ramp, nx, ny, Math.sqrt(Math.max(0.12, 1 - t * t * 0.7)), 0.7 + 0.2 * (1 - Math.abs(t)), spec);
    }
  }
}

/** Clear every pixel farther than `r` from (cx, cy) — round core / shutter silhouettes. */
function clipDisc(px: Px2x, cx: number, cy: number, r: number): void {
  for (let y = 0; y < px.h; y++) {
    for (let x = 0; x < px.w; x++) {
      if (Math.hypot(x - cx, y - cy) > r) px.clear(x, y);
    }
  }
}

function rivetRing(px: Px2x, cx: number, cy: number, r: number, count: number, shadowHex: number, phase = 0): void {
  for (let k = 0; k < count; k++) {
    const a = phase + (k / count) * Math.PI * 2;
    px.rivet(cx + Math.cos(a) * r, cy + Math.sin(a) * r, E.rivet, shadowHex);
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// 1. Tall sculpted octagonal olive-bronze rail siege fortress (200×308)
// ─────────────────────────────────────────────────────────────────────────────

function bakeFortressHull(includeNormals: boolean): BakedSprite2x {
  const px = new Px2x(200, 308, includeNormals);
  const CX = 100;

  // Elongated chamfered octagonal ironclad silhouette with waist pinch + twin lower cannon lobes.
  const outline: Pt2[] = [
    [44, 6],
    [156, 6],
    [178, 28],
    [192, 50],
    [196, 62],
    [196, 186],
    [184, 202],
    [180, 214],
    [192, 228],
    [198, 248],
    [194, 276],
    [176, 298],
    [134, 304],
    [66, 304],
    [24, 298],
    [6, 276],
    [2, 248],
    [8, 228],
    [20, 214],
    [16, 202],
    [4, 186],
    [4, 62],
    [8, 50],
    [22, 28],
  ];
  px.shadePoly(outline, C4_OLIVE_HULL, { baseHeight: 0.7, specPower: 14, camberX: 0.46, camberY: 0.24 });

  // ── Chamfered slatted armoured nose grille / cowcatcher crown (-Y) ──
  px.fillPoly(
    [
      [48, 9],
      [152, 9],
      [170, 30],
      [30, 30],
    ],
    C4_WELL_RAMP[0]!,
    255,
    0.18,
  );
  for (let x = 34; x <= 160; x += 7) {
    const top = x < 48 || x > 148 ? 20 : 11;
    px.cylinder(x, top, 5, 31 - top, 'vertical', C4_IRON_RAMP, 0.86, 22);
    // Serrated radiator fin tips (crenellated crown silhouette from `boss_s4.png`)
    px.fillPoly(
      [
        [x, top],
        [x + 5, top],
        [x + 2.5, top - 4],
      ],
      C4_IRON_RAMP[4]!,
      255,
      0.92,
    );
    px.set(x + 1, top + 2, C4_OLIVE_HULL[5]!, 255, 0.95);
  }
  // Steel rail-bumper truss beam + diagonal braces + sprung buffers
  px.bevelPlate(22, 31, 156, 9, STEEL_RAMP, 2, 0.86, 22);
  for (let x = 30; x < 166; x += 20) {
    px.line(x, 39, x + 10, 32, E.steelDark, 255, 1, 0.5);
    px.line(x + 10, 32, x + 20, 39, E.steelLight, 255, 1, 0.7);
  }
  px.dome(26, 36, 7, 6, STEEL_RAMP, 0.92, 26);
  px.dome(174, 36, 7, 6, STEEL_RAMP, 0.92, 26);
  px.rect(23, 35, 6, 2, E.hazard, 255, 0.9);
  px.rect(171, 35, 6, 2, E.hazard, 255, 0.9);

  // ── Riveted armoured shoulder plates ──
  for (const sx of [6, 154] as const) {
    px.bevelPlate(sx, 46, 40, 46, C4_OLIVE_HULL, 3, 0.8, 18);
    px.panelSeam(sx + 4, 68, sx + 36, 68, C4_OLIVE_HULL[0]!, C4_OLIVE_HULL[4]!);
    px.rivet(sx + 4, 50, E.rivet, C4_OLIVE_HULL[0]!);
    px.rivet(sx + 34, 50, E.rivet, C4_OLIVE_HULL[0]!);
    px.rivet(sx + 4, 86, E.rivet, C4_OLIVE_HULL[0]!);
    px.rivet(sx + 34, 86, E.rivet, C4_OLIVE_HULL[0]!);
    px.bevelPlate(sx, 174, 40, 22, C4_OLIVE_HULL, 3, 0.78, 16);
    px.rivet(sx + 6, 178, E.rivet, C4_OLIVE_HULL[0]!);
    px.rivet(sx + 32, 190, E.rivet, C4_OLIVE_HULL[0]!);
  }

  // ── Central chamfered octagonal citadel plate framing the eye-dome ──
  const citadel: Pt2[] = [
    [56, 44],
    [144, 44],
    [170, 70],
    [170, 192],
    [152, 214],
    [48, 214],
    [30, 192],
    [30, 70],
  ];
  px.shadePoly(citadel, C4_OLIVE_HULL, { baseHeight: 0.86, specPower: 20, camberX: 0.62, camberY: 0.5 });
  const inner: Pt2[] = [
    [60, 52],
    [140, 52],
    [162, 74],
    [162, 188],
    [148, 206],
    [52, 206],
    [38, 188],
    [38, 74],
  ];
  px.shadePoly(inner, C4_OLIVE_HULL, { baseHeight: 0.78, specPower: 12, camberX: 0.3, camberY: 0.22 });
  for (let i = 0; i < inner.length; i++) {
    const [x0, y0] = inner[i]!;
    const [x1, y1] = inner[(i + 1) % inner.length]!;
    px.panelSeam(x0, y0, x1, y1, C4_OLIVE_HULL[0]!, i < 2 || i === 7 ? C4_OLIVE_HULL[5] : undefined);
  }
  // Upper deck plating seams between crown and eye
  px.panelSeam(70, 62, 130, 62, C4_OLIVE_HULL[1]!, C4_OLIVE_HULL[4]);
  px.panelSeam(64, 72, 64, 92, C4_OLIVE_HULL[1]!, C4_OLIVE_HULL[4]);
  px.panelSeam(136, 72, 136, 92, C4_OLIVE_HULL[1]!, C4_OLIVE_HULL[4]);

  // ── Deep circular eye-dome citadel socket (core sits at (100,138)) ──
  const EX = CX;
  const EY = 138;
  paintRing(px, EX, EY, 40, 50, C4_OLIVE_HULL, 22);
  paintRing(px, EX, EY, 35, 40, C4_WELL_RAMP, 10);
  for (let y = EY - 36; y <= EY + 36; y++) {
    for (let x = EX - 36; x <= EX + 36; x++) {
      const d = Math.hypot(x - EX, y - EY);
      if (d > 35) continue;
      // Vertical grille slats glimpsed around the core rim
      const slat = ((x - EX + 64) >> 2) & 1;
      px.set(x, y, slat ? C4_WELL_RAMP[1]! : C4_WELL_RAMP[0]!, 255, 0.12);
    }
  }
  rivetRing(px, EX, EY, 45, 16, C4_OLIVE_HULL[0]!, Math.PI / 16);

  // ── Recessed louvered radiator bays behind the flank armour parts ──
  for (const ax of [28, 172] as const) {
    px.bevelPlate(ax - 17, 96, 34, 76, C4_IRON_RAMP, 3, 0.8, 16);
    px.rect(ax - 13, 100, 26, 68, C4_WELL_RAMP[0]!, 255, 0.16);
    for (let y = 104; y < 166; y += 6) px.rect(ax - 11, y, 22, 2, C4_WELL_RAMP[2]!, 255, 0.22);
  }

  // ── Glowing red horizontal laser/capacitor bar in a dark slotted panel ──
  px.bevelPlate(56, 188, 88, 26, C4_IRON_RAMP, 3, 0.84, 18);
  px.rect(60, 192, 80, 18, C4_WELL_RAMP[0]!, 255, 0.2);
  for (let x = 63; x < 136; x += 6) {
    if (x > 88 && x < 112) continue;
    px.rect(x, 194, 3, 4, C4_WELL_RAMP[3]!, 255, 0.3);
    px.rect(x, 205, 3, 3, C4_WELL_RAMP[2]!, 255, 0.26);
  }
  for (let x = 64; x < 136; x++) {
    const hot = Math.abs(x - CX) < 26;
    px.set(x, 200, hot ? E.warnRed : E.warnRedDark, 255, 0.9);
    px.set(x, 201, hot ? E.warnRed : E.warnRedDark, 255, 0.9);
    px.setEmissive(x, 200, E.warnRed, hot ? 230 : 140);
    px.setEmissive(x, 201, E.warnRed, hot ? 230 : 140);
  }
  px.dome(CX, 200.5, 8, 7, RED_EYE_RAMP, 0.96, 26, E.warnRed);
  px.dome(CX - 1.5, 198.5, 2.4, 2.2, [FX.flashCream, FX.flashWhite], 0.99, 30);

  // ── Chamfered twin lower circular heavy rail-cannon bays ──
  for (const cx of [48, 152] as const) {
    paintRing(px, cx, 242, 24, 32, C4_OLIVE_HULL, 20);
    paintSocketWell(px, cx, 242, 20, C4_IRON_RAMP);
  }
  // Waist girder linking the lobes
  px.bevelPlate(76, 218, 48, 14, C4_IRON_RAMP, 2, 0.82, 18);
  px.rivet(80, 222, E.rivet, C4_IRON_RAMP[0]!);
  px.rivet(118, 222, E.rivet, C4_IRON_RAMP[0]!);

  // ── Sculpted tapered steel cowcatcher nose guard at the very front (+Y) ──
  const plow: Pt2[] = [
    [74, 236],
    [126, 236],
    [124, 284],
    [100, 305],
    [76, 284],
  ];
  px.shadePoly(plow, STEEL_RAMP, { baseHeight: 0.9, specPower: 24, camberX: 0.7, camberY: 0.35 });
  for (let k = 0; k < 6; k++) {
    const x = 78 + k * 9;
    px.line(x, 240, CX + (x - CX) * 0.2, 300, E.steelDeep, 255, 1, 0.3);
  }
  px.panelSeam(76, 248, 124, 248, E.steelDeep, E.steelHi);
  px.panelSeam(78, 270, 122, 270, E.steelDeep, E.steelHi);

  // Weathering: rust streaks below the shoulder rivets + soot under the radiators
  for (let k = 0; k < 18; k++) {
    const x = 34 + Math.floor(hash2d(k, 3, 941) * 132);
    const y = 60 + Math.floor(hash2d(k, 7, 941) * 120);
    if (Math.hypot(x - EX, y - EY) < 52) continue;
    px.line(x, y, x, y + 3 + Math.floor(hash2d(k, 11, 941) * 5), C4_IRON_RAMP[1]!, 200, 1, 0.4);
  }

  px.outline(E.outline, 1, false);
  return px.finalize('boss_c4_hull', 'L2_GroundUnits', 0.5, 0.5, 2, includeNormals);
}

// ─────────────────────────────────────────────────────────────────────────────
// 2. Rail-bogie undercarriage (fortress: 26×276 mirrored L/R; gun car: 92×160)
// ─────────────────────────────────────────────────────────────────────────────

function paintWheel(px: Px2x, cx: number, cy: number, r: number, frame: 0 | 1): void {
  px.dome(cx, cy, r, r, STEEL_RAMP, 0.8, 20);
  px.dome(cx, cy, r * 0.45, r * 0.45, [E.steelDeep, E.steelDark, E.steel], 0.6, 12);
  const a = frame === 0 ? 0 : Math.PI / 4;
  px.line(cx - Math.cos(a) * r * 0.8, cy - Math.sin(a) * r * 0.8, cx + Math.cos(a) * r * 0.8, cy + Math.sin(a) * r * 0.8, E.steelDeep, 255, 1, 0.3);
}

function bakeFortressBogie(frame: 0 | 1, includeNormals: boolean): BakedSprite2x {
  const px = new Px2x(26, 276, includeNormals);
  px.bevelPlate(4, 2, 18, 272, C4_WELL_RAMP, 2, 0.5, 8);
  for (let y = 14 + frame * 6; y < 266; y += 24) {
    px.bevelPlate(2, y - 7, 22, 14, STEEL_RAMP, 2, 0.74, 18);
    paintWheel(px, 13, y, 5.5, frame);
    px.rect(1, y - 1, 3, 2, E.hazard, 255, 0.86);
  }
  px.outline(E.outline, 1, false);
  return px.finalize(`boss_c4_bogie_${frame}`, 'L2_GroundUnits', 0.5, 0.5, 2, includeNormals);
}

function bakeGunCarBogie(frame: 0 | 1, includeNormals: boolean): BakedSprite2x {
  const px = new Px2x(92, 160, includeNormals);
  // Central chassis spine
  px.bevelPlate(30, 10, 32, 140, C4_WELL_RAMP, 2, 0.5, 8);
  for (const ty of [4, 128] as const) {
    // Wheel truck frame
    px.bevelPlate(10, ty, 72, 28, C4_GUNMETAL, 2, 0.72, 16);
    px.rect(14, ty + 12, 64, 4, C4_WELL_RAMP[0]!, 255, 0.2);
    for (const wy of [ty + 7, ty + 21] as const) {
      for (const wx of [6, 86] as const) paintWheel(px, wx, wy, 5.5, frame);
      // Axle with rotating hazard collar
      px.rect(10, wy - 1, 72, 2, E.steelDark, 255, 0.4);
      px.rect(frame === 0 ? 40 : 48, wy - 1, 4, 2, E.hazard, 255, 0.86);
    }
  }
  px.outline(E.outline, 1, false);
  return px.finalize(`boss_c4_gun_car_bogie_${frame}`, 'L2_GroundUnits', 0.5, 0.5, 2, includeNormals);
}

// ─────────────────────────────────────────────────────────────────────────────
// 3. Twin louvered bronze-amber flank radiator exhaust banks (28×64)
// ─────────────────────────────────────────────────────────────────────────────

function bakeArmorBank(mirror: boolean, includeNormals: boolean): BakedSprite2x {
  const px = new Px2x(28, 64, includeNormals);
  px.bevelPlate(1, 1, 26, 62, C4_OLIVE_HULL, 3, 0.86, 18);
  px.bevelPlate(4, 6, 20, 52, C4_IRON_RAMP, 2, 0.8, 16);
  px.rect(6, 8, 16, 48, C4_WELL_RAMP[0]!, 255, 0.24);
  for (let y = 9; y <= 52; y += 4) {
    // Glowing bronze-amber louver slats (angled fins catching the light)
    px.rect(7, y, 14, 2, C4_BRONZE_RAMP[2]!, 255, 0.82);
    px.rect(7, y, 14, 1, C4_BRONZE_RAMP[4]!, 255, 0.9);
    px.set(mirror ? 7 : 20, y + 1, C4_BRONZE_RAMP[0]!, 255, 0.6);
  }
  // Armoured top/bottom brackets with bolts
  px.bevelPlate(3, 0, 22, 5, STEEL_RAMP, 1, 0.92, 22);
  px.bevelPlate(3, 59, 22, 5, STEEL_RAMP, 1, 0.92, 22);
  px.rivet(mirror ? 22 : 4, 2, E.rivet, C4_IRON_RAMP[0]!);
  px.rivet(mirror ? 4 : 22, 60, E.rivet, C4_IRON_RAMP[0]!);
  // Outboard shoulder lip
  px.rect(mirror ? 25 : 1, 8, 2, 48, C4_OLIVE_HULL[4]!, 255, 0.88);
  px.outline(E.outline, 1, false);
  return px.finalize(mirror ? 'boss_c4_armor_r' : 'boss_c4_armor_l', 'L2_GroundUnits', 0.5, 0.5, 2, includeNormals);
}

// ─────────────────────────────────────────────────────────────────────────────
// 4. Heavy circular rail-cannon bays (44×44, rotate to aim — barrel points +Y at rest)
// ─────────────────────────────────────────────────────────────────────────────

function bakeRailCannon(mirror: boolean, includeNormals: boolean): BakedSprite2x {
  const px = new Px2x(44, 44, includeNormals);
  const c = 21.5;
  px.dome(c, c - 2, 18, 18, C4_IRON_RAMP, 0.88, 20);
  paintRing(px, c, c - 2, 13, 18, C4_OLIVE_HULL, 22);
  // Dark rifled bore with crimson capacitor glints (`boss_s4.png` lower bays)
  for (let y = 0; y < 44; y++) {
    for (let x = 0; x < 44; x++) {
      const d = Math.hypot(x - c, y - (c - 2));
      if (d > 12.5) continue;
      const ang = Math.atan2(y - (c - 2), x - c);
      const rifling = Math.sin(ang * 3 + d * 0.7) > 0.35;
      px.set(x, y, rifling ? C4_WELL_RAMP[2]! : C4_WELL_RAMP[0]!, 255, 0.15);
    }
  }
  px.dome(c - 5, c - 4, 2.2, 2.2, RED_EYE_RAMP, 0.9, 20, E.warnRed);
  px.dome(c + 5, c, 2.2, 2.2, RED_EYE_RAMP, 0.9, 20, E.warnRed);
  // Twin stubby rail-gun barrels (+Y)
  px.cylinder(c - 7, 32, 5, 11, 'vertical', STEEL_RAMP, 0.92, 24);
  px.cylinder(c + 3, 32, 5, 11, 'vertical', STEEL_RAMP, 0.92, 24);
  px.rect(c - 6, 41, 3, 2, E.muzzle, 255, 0.2);
  px.rect(c + 4, 41, 3, 2, E.muzzle, 255, 0.2);
  rivetRing(px, c, c - 2, 15.5, 8, C4_OLIVE_HULL[0]!, mirror ? Math.PI / 8 : 0);
  px.outline(E.outline, 1, false);
  return px.finalize(mirror ? 'boss_c4_cannon_r' : 'boss_c4_cannon_l', 'L2_GroundUnits', 0.5, 0.5, 2, includeNormals);
}

// ─────────────────────────────────────────────────────────────────────────────
// 5. Independent right-track steel-emerald armoured Gun-Train Car (84×148)
// ─────────────────────────────────────────────────────────────────────────────

function bakeGunCar(includeNormals: boolean): BakedSprite2x {
  const px = new Px2x(84, 148, includeNormals);
  const CX = 41.5;

  // Gunmetal underframe with chamfered sloped nose (+Y) & tail (-Y) bumpers
  const frame: Pt2[] = [
    [10, 2],
    [74, 2],
    [82, 12],
    [82, 136],
    [74, 146],
    [10, 146],
    [2, 136],
    [2, 12],
  ];
  px.shadePoly(frame, C4_GUNMETAL, { baseHeight: 0.62, specPower: 16, camberX: 0.5, camberY: 0.2 });
  px.bevelPlate(14, 2, 56, 6, STEEL_RAMP, 1, 0.9, 22);
  px.bevelPlate(14, 140, 56, 6, STEEL_RAMP, 1, 0.9, 22);
  for (let x = 16; x < 68; x += 8) {
    px.rect(x, 3, 4, 2, E.hazard, 255, 0.9);
    px.rect(x, 142, 4, 2, E.hazard, 255, 0.9);
  }

  // Emerald armoured superstructure deck
  const deck: Pt2[] = [
    [12, 10],
    [72, 10],
    [78, 18],
    [78, 130],
    [72, 138],
    [12, 138],
    [6, 130],
    [6, 18],
  ];
  px.shadePoly(deck, C4_CAR_EMERALD, { baseHeight: 0.8, specPower: 22, camberX: 0.55, camberY: 0.22 });

  // Riveted roof armour plates
  for (const [x, y, w, h] of [
    [9, 50, 18, 30],
    [57, 50, 18, 30],
    [9, 84, 16, 22],
    [59, 84, 16, 22],
  ] as const) {
    px.bevelPlate(x, y, w, h, C4_CAR_EMERALD, 2, 0.86, 20);
    px.rivet(x + 2, y + 2, E.rivet, C4_CAR_EMERALD[0]!);
    px.rivet(x + w - 4, y + h - 4, E.rivet, C4_CAR_EMERALD[0]!);
  }

  // Rear cyan sensor/command cab glazing with dark data slots (top of `boss_s4.png` car)
  px.bevelPlate(12, 14, 60, 30, C4_GUNMETAL, 2, 0.86, 18);
  px.bevelPlate(15, 17, 54, 24, CYAN_CORE_RAMP, 2, 0.9, 26);
  px.rect(20, 21, 8, 8, C4_GUNMETAL[0]!, 255, 0.2);
  px.dome(24, 25, 2.5, 2.5, CYAN_CORE_RAMP, 0.95, 26);
  for (let k = 0; k < 4; k++) {
    px.rect(34 + (k & 1) * 16, 21 + (k >> 1) * 8, 12, 3, C4_GUNMETAL[0]!, 255, 0.2);
    px.rect(34 + (k & 1) * 16, 21 + (k >> 1) * 8, 12, 1, C4_GUNMETAL[2]!, 255, 0.3);
  }
  px.rect(15, 44, 54, 2, CYAN_CORE_RAMP[3]!, 255, 0.92);

  // Central emerald glowing battery dome with crosshair reticle armour
  const DY = 68;
  paintRing(px, CX, DY, 15, 20, C4_GUNMETAL, 22);
  px.dome(CX, DY, 15, 15, C4_CAR_EMERALD, 0.92, 28);
  for (let y = DY - 15; y <= DY + 15; y++) {
    for (let x = Math.floor(CX - 15); x <= Math.ceil(CX + 15); x++) {
      const dx = x - CX;
      const dy = y - DY;
      const d = Math.hypot(dx, dy);
      if (d > 14) continue;
      // Cyan-glazed quadrant cells inside the reticle
      if (d > 4 && d < 11 && Math.abs(dx) > 2 && Math.abs(dy) > 2) {
        px.set(x, y, d < 7 ? CYAN_CORE_RAMP[4]! : CYAN_CORE_RAMP[2]!, 255, 0.9);
        px.setEmissive(x, y, CYAN_CORE_RAMP[3]!, 170);
      }
    }
  }
  px.rect(CX - 14, DY - 1, 29, 2, C4_GUNMETAL[0]!, 255, 0.4);
  px.rect(CX - 1, DY - 14, 2, 29, C4_GUNMETAL[0]!, 255, 0.4);
  px.dome(CX, DY, 3.5, 3.5, C4_CAR_EMERALD, 0.98, 30, C4_CAR_EMERALD[4]);

  // Forward rotary gun mount (teal housing with chevron + rotary barrel cluster, fires +Y)
  px.bevelPlate(30, 88, 24, 36, C4_CAR_TEAL, 2, 0.86, 22);
  px.fillPoly(
    [
      [36, 96],
      [48, 96],
      [42, 110],
    ],
    C4_CAR_TEAL[4]!,
    255,
    0.95,
  );
  px.fillPoly(
    [
      [38, 98],
      [46, 98],
      [42, 106],
    ],
    C4_CAR_EMERALD[3]!,
    255,
    0.95,
  );
  px.dome(CX, 126, 9, 6, C4_GUNMETAL, 0.92, 24);
  for (const bx of [-5, -1.5, 2, 5.5] as const) {
    px.cylinder(CX + bx - 1, 126, 3, 13, 'vertical', STEEL_RAMP, 0.94, 26);
  }
  px.rect(CX - 6, 138, 13, 2, E.muzzle, 255, 0.2);

  // Twin stubby side gun sponsons (broadside guns)
  for (const sx of [0, 70] as const) {
    px.bevelPlate(sx, 108, 14, 22, C4_GUNMETAL, 2, 0.86, 22);
    px.rect(sx + 3, 112, 8, 6, CYAN_CORE_RAMP[2]!, 255, 0.88);
    px.cylinder(sx + 5, 128, 4, 10, 'vertical', STEEL_RAMP, 0.92, 24);
    px.rect(sx + 5, 136, 4, 2, E.muzzle, 255, 0.2);
  }

  // Deck seams + side cyan running lights
  px.panelSeam(8, 48, 76, 48, C4_CAR_EMERALD[0]!, C4_CAR_EMERALD[4]);
  px.panelSeam(8, 82, 76, 82, C4_CAR_EMERALD[0]!, C4_CAR_EMERALD[4]);
  for (let y = 54; y < 104; y += 10) {
    px.rect(4, y, 2, 4, CYAN_CORE_RAMP[3]!, 255, 0.9);
    px.rect(78, y, 2, 4, CYAN_CORE_RAMP[3]!, 255, 0.9);
  }

  px.outline(E.outline, 1, false);
  return px.finalize('boss_c4_gun_car', 'L2_GroundUnits', 0.5, 0.5, 2, includeNormals);
}

// ─────────────────────────────────────────────────────────────────────────────
// 6. Compact octagonal split hulk (172×216)
// ─────────────────────────────────────────────────────────────────────────────

function bakeSplitHulk(includeNormals: boolean): BakedSprite2x {
  const w = 172;
  const h = 216;
  const px = new Px2x(w, h, includeNormals);
  const halfL: Pt2[] = [
    [40, 8],
    [78, 8],
    [74, 208],
    [24, 208],
    [8, 188],
    [6, 30],
  ];
  const halfR: Pt2[] = [
    [94, 8],
    [132, 8],
    [166, 30],
    [164, 188],
    [148, 208],
    [98, 208],
  ];
  px.shadePoly(halfL, CHAR_RAMP, { baseHeight: 0.62, specPower: 10, camberX: 0.5, camberY: 0.3 });
  px.shadePoly(halfR, CHAR_RAMP, { baseHeight: 0.62, specPower: 10, camberX: 0.5, camberY: 0.3 });
  // Scorched olive livery remnants + louver ghosts along the outer flanks
  const remnant: MaterialRamp = [B.charDeep, C4_OLIVE_HULL[0]!, C4_OLIVE_HULL[1]!, C4_OLIVE_HULL[2]!];
  px.bevelPlate(12, 40, 22, 120, remnant, 2, 0.72, 10);
  px.bevelPlate(138, 40, 22, 120, remnant, 2, 0.72, 10);
  for (let y = 48; y < 152; y += 8) {
    px.rect(16, y, 14, 2, C4_BRONZE_RAMP[0]!, 255, 0.5);
    px.rect(142, y, 14, 2, C4_BRONZE_RAMP[0]!, 255, 0.5);
  }
  // Torn half-eye socket rims on each side of the chasm
  paintRing(px, 86, 84, 30, 38, remnant, 12, true);
  // Jagged torn central chasm
  for (let y = 0; y < h; y++) {
    const xL = 80 + Math.round((hash2d(y >> 2, 1, 4404) - 0.5) * 12);
    const xR = 92 + Math.round((hash2d(y >> 2, 2, 4404) - 0.5) * 12);
    for (let x = xL; x <= xR; x++) {
      if ((x === xL || x === xR) && px.alphaAt(x, y) > 0) px.set(x, y, E.steel, 255, 0.76);
      else px.clear(x, y);
    }
  }
  // Twisted broken steel cross-ribs
  for (const ry of [56, 112, 168] as const) {
    px.line(66, ry - 4, 106, ry + 5, E.steelDark, 255, 3);
    px.line(66, ry - 4, 106, ry + 5, E.steelLight, 255, 1);
  }
  paintScorch(px, 70, 108, 15, 4414, true);
  paintScorch(px, 104, 120, 15, 4424, true);
  paintScorch(px, 40, 60, 13, 4434, true);
  paintScorch(px, 132, 170, 13, 4444, true);
  paintCrack(px, 20, 180, 66, 150, 4454, C4_OLIVE_HULL[4]!, true);
  paintCrack(px, 150, 24, 110, 60, 4464, C4_OLIVE_HULL[4]!, false);
  px.outline(E.outline, 1, false);
  return px.finalize('boss_c4_hulk_split', 'L2_GroundUnits', 0.5, 0.5, 2, includeNormals);
}

// ─────────────────────────────────────────────────────────────────────────────
// 7. Round eye-dome core set (68×68 bay / locked / exposed + 30×60 half-disc shutter leaves)
// ─────────────────────────────────────────────────────────────────────────────

function paintShutterLeaf(px: Px2x, ox: number, side: 'left' | 'right'): void {
  const r = SHUTTER_H * 0.5;
  const cx = side === 'left' ? ox + SHUTTER_W : ox; // flat diameter edge sits on the seam
  const cy = r - 0.5 + (px.h - SHUTTER_H) * 0.5;
  for (let y = 0; y < px.h; y++) {
    for (let x = ox; x < ox + SHUTTER_W; x++) {
      const dx = x + 0.5 - cx;
      const dy = y - cy;
      const d = Math.hypot(dx, dy);
      if (d > r) continue;
      const u = dx / r;
      const v = dy / r;
      px.setShaded(x, y, C4_EYE_COVER_RAMP, u * 0.75, v * 0.75, Math.sqrt(Math.max(0.1, 1 - d * d / (r * r) * 0.8)), 0.8, 20);
      // Vertical armour grille bars (the original's barred eye cover)
      const bar = (x - ox + (side === 'left' ? 0 : 3)) % 6;
      if (bar < 2 && d < r - 2.5) px.set(x, y, C4_WELL_RAMP[0]!, 255, 0.25);
      else if (bar === 2 && d < r - 2.5) px.set(x, y, C4_EYE_COVER_RAMP[4]!, 255, 0.7);
    }
  }
  // Dark meeting seam with a thin lit lip
  const edgeX = side === 'left' ? ox + SHUTTER_W - 2 : ox;
  for (let y = Math.round(cy - r + 3); y < Math.round(cy + r - 3); y++) {
    px.set(edgeX, y, side === 'left' ? C4_EYE_COVER_RAMP[3]! : E.outline, 255, 0.8);
    px.set(edgeX + 1, y, side === 'left' ? E.outline : C4_EYE_COVER_RAMP[3]!, 255, 0.8);
  }
}

function bakeCoreSet(includeNormals: boolean): BakedSprite2x[] {
  const c = (CORE_D - 1) * 0.5;
  const rOut = CORE_D * 0.5;
  const opts: CoreSetOpts = {
    prefix: 'boss_c4',
    w: CORE_D,
    h: CORE_D,
    shutterW: SHUTTER_W,
    shutterH: SHUTTER_H,
    frameRamp: C4_OLIVE_HULL,
    shutterRamp: C4_IRON_RAMP,
    reactorRamp: AMBER_CORE_RAMP,
    style: 'spiral',
    layer: 'L2_GroundUnits',
    seed: 430,
    includeNormals,
  };
  const frameRing = (px: Px2x): void => {
    paintRing(px, c, c, rOut - 4.5, rOut, C4_OLIVE_HULL, 22);
    rivetRing(px, c, c, rOut - 2.2, 12, C4_OLIVE_HULL[0]!);
    clipDisc(px, c, c, rOut);
  };
  const darkWell = (px: Px2x): void => {
    px.dome(c, c, rOut - 3, rOut - 3, C4_WELL_RAMP, 0.4, 8);
  };

  // Bay (behind retracting shutters) — blazing amber spiral reactor
  const bay = new Px2x(CORE_D, CORE_D, includeNormals);
  darkWell(bay);
  paintReactorInterior(bay, opts);
  frameRing(bay);

  // Half-disc shutter leaves
  const shL = new Px2x(SHUTTER_W, SHUTTER_H, includeNormals);
  paintShutterLeaf(shL, 0, 'left');
  const shR = new Px2x(SHUTTER_W, SHUTTER_H, includeNormals);
  paintShutterLeaf(shR, 0, 'right');

  // Locked — sealed barred eye-dome with twin glowing crimson optical sensor eyes
  const locked = new Px2x(CORE_D, CORE_D, includeNormals);
  darkWell(locked);
  const ox = Math.floor((CORE_D - SHUTTER_W * 2) / 2);
  paintShutterLeaf(locked, ox, 'left');
  paintShutterLeaf(locked, ox + SHUTTER_W, 'right');
  locked.line(ox + SHUTTER_W - 1, 6, ox + SHUTTER_W - 1, CORE_D - 7, E.outline, 255, 2);
  locked.bevelPlate(c - 18, c - 5, 37, 11, C4_WELL_RAMP, 2, 0.4, 8);
  for (const ex of [c - 9, c + 9] as const) {
    locked.dome(ex, c, 4.2, 3.4, [E.warnRedDark, E.warnRed, E.warnRed], 0.96, 28, E.warnRed);
    locked.set(ex - 1, c - 1, FX.flashCream, 255, 0.99);
  }
  frameRing(locked);

  // Exposed — shutters retracted into thin crescents + blazing reactor
  const exposed = new Px2x(CORE_D, CORE_D, includeNormals);
  darkWell(exposed);
  paintReactorInterior(exposed, opts);
  for (let y = 0; y < CORE_D; y++) {
    for (let x = 0; x < CORE_D; x++) {
      const d = Math.hypot(x - c, y - c);
      if (d > rOut - 4 || d < rOut - 9) continue;
      if (Math.abs(x - c) < 18) continue;
      const u = (x - c) / rOut;
      exposed.setShaded(x, y, C4_IRON_RAMP, u * 0.8, (y - c) / rOut * 0.5, 0.6, 0.8, 18);
    }
  }
  frameRing(exposed);

  return [
    bay.finalize('boss_c4_core_bay', 'L2_GroundUnits', 0.5, 0.5, 2, includeNormals),
    shL.finalize('boss_c4_shutter_left', 'L2_GroundUnits', 0.5, 0.5, 2, includeNormals),
    shR.finalize('boss_c4_shutter_right', 'L2_GroundUnits', 0.5, 0.5, 2, includeNormals),
    locked.finalize('boss_c4_core_locked', 'L2_GroundUnits', 0.5, 0.5, 2, includeNormals),
    exposed.finalize('boss_c4_core_exposed', 'L2_GroundUnits', 0.5, 0.5, 2, includeNormals),
  ];
}

export function bakeBossC4RailDome(includeNormals: boolean): BakedSprite2x[] {
  return [
    bakeFortressHull(includeNormals),
    bakeSplitHulk(includeNormals),
    bakeFortressBogie(0, includeNormals),
    bakeFortressBogie(1, includeNormals),
    bakeGunCarBogie(0, includeNormals),
    bakeGunCarBogie(1, includeNormals),
    bakeGenericScar('boss_c4_hull_scar_1', 76, 152, 1, C4_OLIVE_HULL[4]!, 410, 'L2_GroundUnits', includeNormals),
    bakeGenericScar('boss_c4_hull_scar_2', 76, 152, 2, C4_OLIVE_HULL[4]!, 410, 'L2_GroundUnits', includeNormals),
    bakeGenericScar('boss_c4_hull_scar_3', 76, 152, 3, C4_OLIVE_HULL[4]!, 410, 'L2_GroundUnits', includeNormals),
    bakeArmorBank(false, includeNormals),
    bakeArmorBank(true, includeNormals),
    bakeRailCannon(false, includeNormals),
    bakeRailCannon(true, includeNormals),
    bakeGunCar(includeNormals),
    bakeGenericTurretWreck('boss_c4_turret_wreck', 36, 36, 0, C4_IRON_RAMP[4]!, 420, 'L2_GroundUnits', includeNormals),
    bakeGenericTurretWreck('boss_c4_turret_wreck_1', 36, 36, 1, C4_IRON_RAMP[4]!, 421, 'L2_GroundUnits', includeNormals),
    ...bakeCoreSet(includeNormals),
  ];
}
