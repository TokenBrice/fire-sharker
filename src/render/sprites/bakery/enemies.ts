/**
 * Fire Sharker v0.3 — Native 2× Hi-Bit Sector 1 Ground Enemies, Airborne Enemies & Destructible Ordnance.
 *
 * ZERO PixiJS / DOM imports — pure deterministic `Px2x` pixel-art bakery safe for headless Vitest.
 *
 * Conventions:
 *  - All enemies and destructible ordnance face DOWN (+Y, toward the player).
 *  - Ground units (`L2_GroundUnits`, `pixelScale: 2`) use articulated hulls + independent rotating turrets
 *    where applicable (`enemy_tank_light*`, `enemy_tank_heavy*`, `enemy_aa_turret*`) and 3-state shutters
 *    (`enemy_bunker_{closed,half,open}`).
 *  - Destructible Ordnance (`L5_ExplosionsPickups`, `pixelScale: 2`) strictly uses charcoal steel +
 *    ice-white warheads (`ORDNANCE.*`): 0 forbidden-band pixels, 0 amber pixels, >= 8 ice-white warhead px.
 */
import { AIRFRAME, BOSS_S1, ENEMY, FX, ORDNANCE, V03_LIVING } from '../../palette';
import { Px2x, hash2d, pickRampHex, shadeNormal, type BakeOptions, type BakedSprite2x, type MaterialRamp, type Pt2 } from './px2x';

const E = ENEMY;
const O = ORDNANCE;

const OLIVE_RAMP: MaterialRamp = [E.oliveDeep, E.oliveDark, E.olive, E.oliveLight, E.oliveHi];
const STEEL_RAMP: MaterialRamp = [E.steelDeep, E.steelDark, E.steel, E.steelLight, E.steelHi];
// Concrete stays capped at muted `E.concreteLight` (never bright `#c8d0d6` rivet) so bunkers/AA never compete with L6 cores
const CONCRETE_RAMP: MaterialRamp = [V03_LIVING.concreteDark, E.concreteDark, E.concrete, E.concreteLight];
const TAN_RAMP: MaterialRamp = [E.tanDark, E.tan, E.tanLight, E.tanHi];
const GLASS_RAMP: MaterialRamp = [E.glass, AIRFRAME.canopy, E.glassHi, AIRFRAME.canopyHi, AIRFRAME.glint];
const BLIMP_RED_RAMP: MaterialRamp = [E.blimpRedDeep, E.blimpRedDark, E.blimpRed, E.blimpRedLight, E.blimpRedHi];
const BRASS_RAMP: MaterialRamp = [E.brassDeep, E.brassDark, E.brass, E.brassLight, E.brassHi];
const SLATE_RAMP: MaterialRamp = [E.slateDeep, E.slateDark, E.slate, E.slateLight, E.slateHi];
const ORDNANCE_STEEL_RAMP: MaterialRamp = [O.steelDeep, O.steelDark, O.steel, O.steelLight];
const ORDNANCE_WARHEAD_RAMP: MaterialRamp = [O.steelLight, O.warheadShade, O.warhead, O.warheadFlash];
const REACTOR_RAMP: MaterialRamp = [
  BOSS_S1.coreDeep,
  BOSS_S1.coreDark,
  BOSS_S1.core,
  BOSS_S1.coreLight,
  BOSS_S1.coreHot,
  BOSS_S1.coreWhite,
];

// ─────────────────────────────────────────────────────────────────────────────
// Shared military detail helpers
// ─────────────────────────────────────────────────────────────────────────────

function paintTracks(px: Px2x, x: number, y: number, w: number, h: number, cleatPeriod = 4): void {
  px.rect(x, y, w, h, E.tread, 255, 0.35);
  for (let yy = y; yy < y + h; yy++) {
    const m = yy % cleatPeriod;
    for (let xx = x; xx < x + w; xx++) {
      if (xx === x || xx === x + w - 1) {
        px.set(xx, yy, E.steelDeep, 255, 0.45);
      } else if (m === 0) {
        px.set(xx, yy, E.treadLight, 255, 0.58, 0, -0.5, 0.86);
      } else if (m === 1) {
        px.set(xx, yy, E.steelDark, 255, 0.48, 0, 0.3, 0.95);
      }
    }
  }
  // Drive sprocket highlights at track ends
  px.rect(x + 1, y + 1, Math.max(1, w - 2), 2, E.steel, 255, 0.65);
  px.rect(x + 1, y + h - 3, Math.max(1, w - 2), 2, E.steelDark, 255, 0.5);
}

function paintTurretSocket(px: Px2x, cx: number, cy: number, r: number): void {
  px.dome(cx, cy, r + 1.5, r + 1.5, [E.steelDeep, E.steelDark, E.steel], 0.55, 10);
  // Recessed dark interior pit
  for (let y = Math.floor(cy - r); y <= Math.ceil(cy + r); y++) {
    for (let x = Math.floor(cx - r); x <= Math.ceil(cx + r); x++) {
      const d = Math.hypot(x - cx, y - cy);
      if (d <= r) {
        px.set(x, y, d > r - 1.5 ? E.steelDeep : E.muzzle, 255, 0.15);
      }
    }
  }
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * Math.PI * 2;
    px.set(cx + Math.cos(a) * (r + 0.8), cy + Math.sin(a) * (r + 0.8), E.rivet, 255, 0.72);
  }
}

function paintPropDisc(px: Px2x, cx: number, cy: number, halfW: number): void {
  for (let dx = -halfW; dx <= halfW; dx++) {
    const dist = Math.abs(dx) / Math.max(1, halfW);
    const a = Math.round((1 - dist * 0.45) * 175);
    px.set(cx + dx, cy, dist < 0.35 ? AIRFRAME.cowlHi : AIRFRAME.prop, a, 0.7);
    px.set(cx + dx, cy + 1, AIRFRAME.cowlLight, Math.round(a * 0.6), 0.6);
  }
  px.set(cx, cy, E.steelHi, 255, 0.9);
}

// ─────────────────────────────────────────────────────────────────────────────
// L2 — Ground Enemies (14 sprites)
// ─────────────────────────────────────────────────────────────────────────────

function bakeInfantry(stride: 0 | 1, includeNormals: boolean): BakedSprite2x {
  const px = new Px2x(16, 16);
  const footShift = stride === 0 ? 0 : 1;
  // Boots / legs (stride offsets left vs right boot)
  px.rect(5, 11 - footShift, 3, 3, E.tread, 255, 0.35);
  px.rect(8, 11 + footShift, 3, 3, E.tread, 255, 0.35);
  px.set(5, 11 - footShift, E.treadLight, 255, 0.45);
  px.set(8, 11 + footShift, E.treadLight, 255, 0.45);
  // Armored torso & pack
  px.bevelPlate(4, 5, 8, 7, OLIVE_RAMP, 2, 0.62, 10);
  // Shoulder belt / strap
  px.line(5, 6, 10, 10, E.tanDark, 255, 1);
  // Rounded steel helmet dome
  px.dome(7.5, 4.8, 3.6, 3.2, OLIVE_RAMP, 0.85, 18);
  px.set(6, 3, E.oliveHi, 255, 0.92);
  // Rifle pointing down-right
  px.line(11, 6 - footShift, 13, 13 - footShift, E.barrel, 255, 2);
  px.line(11, 6 - footShift, 12, 10 - footShift, E.steelLight, 255, 1);
  px.outline(E.outline, 1, false);
  return px.finalize(stride === 0 ? 'enemy_infantry' : 'enemy_infantry_1', 'L2_GroundUnits', 0.5, 0.5, 2, includeNormals);
}

function bakeTankLightHull(includeNormals: boolean): BakedSprite2x {
  const px = new Px2x(36, 40);
  // Heavy outer treads
  paintTracks(px, 2, 3, 7, 34, 4);
  paintTracks(px, 27, 3, 7, 34, 4);
  // Main armored chassis deck
  px.bevelPlate(8, 4, 20, 32, OLIVE_RAMP, 3, 0.68, 14);
  // Rear engine deck louvers (top)
  px.bevelPlate(10, 6, 16, 8, [E.oliveDeep, E.oliveDark, E.olive, E.oliveLight], 1, 0.6, 10);
  for (let x = 12; x <= 24; x += 3) {
    px.rect(x, 7, 1, 6, E.oliveDeep, 255, 0.35);
    px.rect(x + 1, 7, 1, 6, E.oliveLight, 255, 0.65);
  }
  // Sloped front glacis (bottom)
  px.bevelPlate(9, 29, 18, 6, [E.oliveDeep, E.oliveDark, E.olive, E.oliveLight], 2, 0.62, 16);
  // Headlights
  px.rect(10, 34, 3, 2, E.steelHi, 255, 0.8);
  px.rect(23, 34, 3, 2, E.steelHi, 255, 0.8);
  // Panel seams & rivets
  px.panelSeam(9, 15, 26, 15, E.oliveDeep, E.oliveHi);
  px.panelSeam(9, 28, 26, 28, E.oliveDeep, E.oliveHi);
  for (const [rx, ry] of [
    [10, 5],
    [24, 5],
    [10, 30],
    [24, 30],
  ] as const) {
    px.rivet(rx, ry, E.rivet, E.oliveDeep);
  }
  // Recessed turret mounting ring (turret rotates independently on top)
  paintTurretSocket(px, 18, 21, 6.2);
  px.outline(E.outline, 1, false);
  return px.finalize('enemy_tank_light', 'L2_GroundUnits', 0.5, 0.5, 2, includeNormals);
}

function bakeTankLightTurret(includeNormals: boolean): BakedSprite2x {
  const px = new Px2x(24, 30);
  const cx = 11.5;
  const cy = 11.5;
  // Main cannon barrel pointing down (+Y)
  px.cylinder(9.5, 14, 4, 13, 'vertical', STEEL_RAMP, 0.72, 18);
  // Barrel mantlet collar & flared muzzle brake
  px.bevelPlate(8, 14, 7, 4, OLIVE_RAMP, 1, 0.78, 14);
  px.bevelPlate(8.5, 25, 6, 4, STEEL_RAMP, 1, 0.8, 18);
  px.rect(10, 28, 3, 1, E.muzzle, 255, 0.2);
  // Cast domed turret cupola
  px.dome(cx, cy, 8.2, 7.8, OLIVE_RAMP, 0.85, 20);
  // Commander hatch & periscope
  px.dome(cx - 2.2, cy - 1.5, 2.8, 2.6, [E.oliveDeep, E.oliveDark, E.oliveLight, E.oliveHi], 0.92, 16);
  px.rect(cx + 2, cy - 2, 3, 2, E.steelDark, 255, 0.85);
  px.rivet(cx - 5, cy + 2, E.rivet, E.oliveDeep);
  px.rivet(cx + 4, cy + 2, E.rivet, E.oliveDeep);
  px.outline(E.outline, 1, false);
  return px.finalize('enemy_tank_light_turret', 'L2_GroundUnits', 0.5, 0.38, 2, includeNormals);
}

function bakeTankHeavyHull(includeNormals: boolean): BakedSprite2x {
  const px = new Px2x(48, 56);
  // Heavy wide outer tracks
  paintTracks(px, 2, 3, 9, 50, 4);
  paintTracks(px, 37, 3, 9, 50, 4);
  // Riveted armored side skirts overlapping inner track edge
  px.bevelPlate(9, 4, 5, 48, OLIVE_RAMP, 1, 0.72, 14);
  px.bevelPlate(34, 4, 5, 48, OLIVE_RAMP, 1, 0.72, 14);
  for (let y = 7; y <= 47; y += 6) {
    px.rivet(11, y, E.rivet, E.oliveDeep);
    px.rivet(36, y, E.rivet, E.oliveDeep);
  }
  // Main heavy armored hull deck
  px.bevelPlate(13, 4, 22, 48, OLIVE_RAMP, 3, 0.74, 16);
  // Rear twin radiator louvers + exhaust pipes
  px.bevelPlate(15, 6, 18, 11, [E.oliveDeep, E.oliveDark, E.olive, E.oliveLight], 1, 0.65, 10);
  for (let x = 17; x <= 31; x += 3) {
    px.rect(x, 8, 1, 7, E.oliveDeep, 255, 0.3);
    px.rect(x + 1, 8, 1, 7, E.oliveLight, 255, 0.7);
  }
  // Sloped front glacis + dozer tow hooks
  px.bevelPlate(14, 43, 20, 8, [E.oliveDeep, E.oliveDark, E.olive, E.oliveLight], 2, 0.68, 18);
  px.bevelPlate(12, 50, 24, 4, STEEL_RAMP, 1, 0.7, 16);
  px.rect(16, 48, 3, 2, FX.flashCream, 255, 0.85);
  px.rect(29, 48, 3, 2, FX.flashCream, 255, 0.85);
  // Panel seams
  px.panelSeam(14, 18, 33, 18, E.oliveDeep, E.oliveHi);
  px.panelSeam(14, 42, 33, 42, E.oliveDeep, E.oliveHi);
  // Recessed central heavy turret socket ring
  paintTurretSocket(px, 24, 29, 8.8);
  px.outline(E.outline, 1, false);
  return px.finalize('enemy_tank_heavy', 'L2_GroundUnits', 0.5, 0.5, 2, includeNormals);
}

function bakeTankHeavyTurret(includeNormals: boolean): BakedSprite2x {
  const px = new Px2x(32, 40);
  // Twin heavy cannon barrels pointing down
  for (const bx of [11.5, 16.5]) {
    px.cylinder(bx, 18, 3.6, 18, 'vertical', STEEL_RAMP, 0.74, 20);
    px.bevelPlate(bx - 0.8, 33, 5.2, 4, STEEL_RAMP, 1, 0.82, 22);
    px.rect(bx + 0.5, 37, 2, 1, E.muzzle, 255, 0.2);
  }
  // Armored gun mantlet bridge
  px.bevelPlate(9, 19, 14, 5, STEEL_RAMP, 1, 0.8, 16);
  // Angular octagonal heavy turret superstructure
  const oct: Pt2[] = [
    [10, 4],
    [21, 4],
    [27, 10],
    [27, 20],
    [22, 24],
    [10, 24],
    [5, 20],
    [5, 10],
  ];
  px.shadePoly(oct, OLIVE_RAMP, { baseHeight: 0.82, specPower: 18, camberX: 0.55, camberY: 0.48 });
  // Rear ammo bustle rack
  px.bevelPlate(10, 2, 12, 4, STEEL_RAMP, 1, 0.75, 14);
  // Commander cupola + smoke dischargers + rivets
  px.dome(12.5, 12.5, 4.0, 3.8, OLIVE_RAMP, 0.92, 20);
  px.bevelPlate(18, 10, 5, 4, STEEL_RAMP, 1, 0.86, 14);
  for (const [rx, ry] of [
    [7, 11],
    [23, 11],
    [7, 18],
    [23, 18],
  ] as const) {
    px.rivet(rx, ry, E.rivet, E.oliveDeep);
  }
  // Radio antenna whip
  px.line(23, 8, 28, 2, E.steelHi, 255, 1);
  px.outline(E.outline, 1, false);
  return px.finalize('enemy_tank_heavy_turret', 'L2_GroundUnits', 0.5, 0.38, 2, includeNormals);
}

function bakeBunker(state: 'closed' | 'half' | 'open', includeNormals: boolean): BakedSprite2x {
  const px = new Px2x(44, 44);
  const c = 21.5;
  // Circular stacked tan sandbag perimeter ring
  for (let k = 0; k < 14; k++) {
    const ang = (k / 14) * Math.PI * 2;
    const bx = c + Math.cos(ang) * 17.2;
    const by = c + Math.sin(ang) * 17.2;
    px.dome(bx, by, 4.2, 3.6, TAN_RAMP, 0.52, 8);
  }
  // Heavy octagonal reinforced concrete pillbox
  const oct: Pt2[] = [
    [13, 6],
    [30, 6],
    [37, 13],
    [37, 30],
    [30, 37],
    [13, 37],
    [6, 30],
    [6, 13],
  ];
  px.shadePoly(oct, CONCRETE_RAMP, { baseHeight: 0.74, specPower: 10, camberX: 0.45, camberY: 0.45 });
  // Concrete expansion seams & rivets
  px.panelSeam(12, 12, 31, 12, E.concreteDark, E.concreteLight);
  px.panelSeam(12, 31, 31, 31, E.concreteDark, E.concreteLight);
  for (const [rx, ry] of [
    [14, 8],
    [28, 8],
    [8, 14],
    [34, 14],
    [8, 28],
    [34, 28],
  ] as const) {
    px.rivet(rx, ry, E.rivet, E.concreteDark);
  }
  // Front gun observation slit
  px.rect(16, 33, 12, 2, E.muzzle, 255, 0.25);

  // Central steel turret well (20×20 bay at x=12..31, y=12..31)
  px.bevelPlate(11, 11, 22, 22, STEEL_RAMP, 2, 0.78, 14);
  px.rect(13, 13, 18, 18, E.muzzle, 255, 0.2);

  if (state === 'closed') {
    // Two heavy beveled steel blast shutters locked tightly together
    px.bevelPlate(13, 13, 9, 18, STEEL_RAMP, 2, 0.85, 16);
    px.bevelPlate(22, 13, 9, 18, STEEL_RAMP, 2, 0.85, 16);
    px.line(21, 13, 21, 30, E.outline, 255, 1);
    px.line(22, 13, 22, 30, E.steelHi, 255, 1);
    // Hazard lock stripe across seam
    for (let x = 18; x <= 25; x += 2) {
      px.rect(x, 20, 1, 3, E.hazard, 255, 0.88);
    }
    px.rivet(15, 15, E.rivet, E.steelDeep);
    px.rivet(27, 15, E.rivet, E.steelDeep);
    px.rivet(15, 27, E.rivet, E.steelDeep);
    px.rivet(27, 27, E.rivet, E.steelDeep);
  } else if (state === 'half') {
    // Shutters slid halfway open revealing recessed cannon emerging
    px.dome(c, c, 5.4, 5.4, OLIVE_RAMP, 0.62, 16);
    px.cylinder(19.5, 22, 4.5, 10, 'vertical', STEEL_RAMP, 0.72, 18);
    px.bevelPlate(13, 13, 5, 18, STEEL_RAMP, 1, 0.86, 16);
    px.bevelPlate(26, 13, 5, 18, STEEL_RAMP, 1, 0.86, 16);
    px.rect(17, 14, 1, 16, E.hazard, 255, 0.88);
    px.rect(26, 14, 1, 16, E.hazard, 255, 0.88);
  } else {
    // Shutters fully retracted into side pockets; heavy cannon fully deployed downward!
    px.bevelPlate(13, 13, 3, 18, STEEL_RAMP, 1, 0.86, 14);
    px.bevelPlate(28, 13, 3, 18, STEEL_RAMP, 1, 0.86, 14);
    px.dome(c, c, 6.2, 6.2, OLIVE_RAMP, 0.82, 20);
    px.cylinder(19.0, 22, 5.5, 18, 'vertical', STEEL_RAMP, 0.84, 22);
    px.bevelPlate(18, 36, 7.5, 4, STEEL_RAMP, 1, 0.88, 22);
    px.rect(20, 40, 3, 1, E.muzzle, 255, 0.2);
    px.set(19, 19, E.warnRed, 255, 0.9);
    px.setEmissive(19, 19, E.warnRed, 180);
  }

  px.outline(E.outline, 1, false);
  return px.finalize(`enemy_bunker_${state}`, 'L2_GroundUnits', 0.5, 0.5, 2, includeNormals);
}

function bakeAaTurretBase(includeNormals: boolean): BakedSprite2x {
  const px = new Px2x(32, 32);
  const c = 15.5;
  // Octagonal concrete gun emplacement wall
  const oct: Pt2[] = [
    [10, 2],
    [21, 2],
    [29, 10],
    [29, 21],
    [21, 29],
    [10, 29],
    [2, 21],
    [2, 10],
  ];
  px.shadePoly(oct, CONCRETE_RAMP, { baseHeight: 0.72, specPower: 10, camberX: 0.4, camberY: 0.4 });
  // Circular steel blast ring & deep pit interior
  paintTurretSocket(px, c, c, 9.2);
  // Corner anchor bolts & small ammo crate on parapet
  for (const [rx, ry] of [
    [7, 6],
    [23, 6],
    [7, 24],
    [23, 24],
  ] as const) {
    px.rivet(rx, ry, E.rivet, E.concreteDark);
  }
  px.bevelPlate(3, 13, 4, 6, OLIVE_RAMP, 1, 0.78, 10);
  px.outline(E.outline, 1, false);
  return px.finalize('enemy_aa_turret', 'L2_GroundUnits', 0.5, 0.5, 2, includeNormals);
}

function bakeAaTurretGun(includeNormals: boolean): BakedSprite2x {
  const px = new Px2x(24, 28);
  const cx = 11.5;
  const cy = 11.5;
  // Twin elevated flak barrels pointing down (+Y) with cooling jackets & flash cones
  for (const bx of [6.5, 14.0]) {
    px.cylinder(bx, 12, 3.0, 14, 'vertical', STEEL_RAMP, 0.75, 20);
    // Cooling sleeve ribs
    for (let y = 14; y <= 22; y += 3) {
      px.rect(bx, y, 3, 1, E.steelDeep, 255, 0.6);
    }
    // Conical flash suppressor at tip
    px.bevelPlate(bx - 0.5, 24, 4, 3, STEEL_RAMP, 1, 0.82, 22);
  }
  // Rotating steel gun cradle & olive armored shield
  px.bevelPlate(5, 8, 14, 9, OLIVE_RAMP, 2, 0.8, 16);
  px.dome(cx, cy - 1.5, 5.2, 4.6, OLIVE_RAMP, 0.86, 18);
  // Optical gun sight dome
  px.dome(cx, cy - 1.5, 1.8, 1.8, GLASS_RAMP, 0.92, 26);
  px.rivet(7, 10, E.rivet, E.oliveDeep);
  px.rivet(15, 10, E.rivet, E.oliveDeep);
  px.outline(E.outline, 1, false);
  return px.finalize('enemy_aa_turret_gun', 'L2_GroundUnits', 0.5, 0.42, 2, includeNormals);
}

function bakeFuelDepot(includeNormals: boolean): BakedSprite2x {
  const px = new Px2x(36, 36);
  // Concrete industrial pad
  px.bevelPlate(2, 2, 32, 32, CONCRETE_RAMP, 2, 0.45, 8);
  // Twin vertical pressurized cylindrical storage tanks
  for (const tx of [5, 19]) {
    px.cylinder(tx, 5, 12, 26, 'vertical', OLIVE_RAMP, 0.82, 18);
    // Hemispherical pressure end-caps
    px.dome(tx + 5.5, 7, 5.6, 3.2, OLIVE_RAMP, 0.86, 20);
    px.dome(tx + 5.5, 28, 5.6, 3.2, OLIVE_RAMP, 0.78, 18);
    // Steel girth straps
    px.bevelPlate(tx, 11, 12, 2, STEEL_RAMP, 1, 0.86, 16);
    px.bevelPlate(tx, 23, 12, 2, STEEL_RAMP, 1, 0.86, 16);
    // Yellow-black hazard warning band across center
    for (let x = tx + 1; x < tx + 11; x++) {
      const stripe = ((x + tx) >> 1) & 1;
      px.rect(x, 16, 1, 4, stripe ? E.hazard : E.outline, 255, 0.85);
    }
    // Red pressure valve wheel on top dome
    px.dome(tx + 5.5, 8.5, 2.0, 2.0, [E.warnRedDark, E.warnRed, E.blimpRedLight], 0.94, 20);
  }
  // Steel connecting crossover catwalk & manifold pipe
  px.bevelPlate(15, 15, 6, 6, STEEL_RAMP, 1, 0.9, 16);
  px.rivet(4, 4, E.rivet, E.concreteDark);
  px.rivet(30, 4, E.rivet, E.concreteDark);
  px.rivet(4, 30, E.rivet, E.concreteDark);
  px.rivet(30, 30, E.rivet, E.concreteDark);
  px.outline(E.outline, 1, false);
  return px.finalize('enemy_fuel_depot', 'L2_GroundUnits', 0.5, 0.5, 2, includeNormals);
}

function bakeBombDepot(includeNormals: boolean): BakedSprite2x {
  const px = new Px2x(40, 40);
  // Heavy concrete munitions bunker walls
  px.bevelPlate(2, 2, 36, 36, CONCRETE_RAMP, 3, 0.74, 10);
  // Camouflaged reinforced rear bunker roof
  px.bevelPlate(4, 4, 32, 15, OLIVE_RAMP, 2, 0.82, 12);
  for (let y = 6; y < 17; y++) {
    for (let x = 6; x < 34; x++) {
      const h = hash2d(x >> 2, y >> 2, 77);
      if (h > 0.64) px.set(x, y, E.oliveDark, 255, 0.8);
      else if (h < 0.22) px.set(x, y, E.oliveLight, 255, 0.84);
    }
  }
  px.panelSeam(4, 19, 35, 19, E.oliveDeep, E.oliveHi);
  // Dark recessed open munitions rack bay (front half)
  px.rect(5, 20, 30, 15, E.muzzle, 255, 0.2);
  // 4 racked 2× cylindrical bombs lined up cleanly
  for (const bx of [7, 14, 21, 28]) {
    px.cylinder(bx, 22, 5, 11, 'vertical', OLIVE_RAMP, 0.76, 18);
    px.dome(bx + 2, 23, 2.2, 2.0, [E.warnRedDark, E.warnRed, E.blimpRedLight], 0.84, 20);
    px.bevelPlate(bx, 31, 5, 2, STEEL_RAMP, 1, 0.78, 16);
  }
  // Yellow-black hazard threshold bar
  for (let x = 5; x < 35; x++) {
    px.rect(x, 34, 1, 3, ((x >> 1) & 1) === 0 ? E.hazard : E.outline, 255, 0.82);
  }
  px.outline(E.outline, 1, false);
  return px.finalize('enemy_bomb_depot', 'L2_GroundUnits', 0.5, 0.5, 2, includeNormals);
}

function bakeSupplyConvoy(includeNormals: boolean): BakedSprite2x {
  const px = new Px2x(40, 68);
  // 6 heavy treaded armored wheels (3 axles: rear tandem + front steering)
  for (const wy of [9, 25, 52]) {
    paintTracks(px, 1, wy, 5, 10, 3);
    paintTracks(px, 34, wy, 5, 10, 3);
  }
  // Steel chassis frame bridge between cargo bed and cab
  px.bevelPlate(7, 42, 26, 6, STEEL_RAMP, 1, 0.58, 14);
  // Heavy canvas-tarp armored cargo bed (rear = top)
  px.bevelPlate(5, 3, 30, 42, TAN_RAMP, 4, 0.78, 10);
  // Arched horizontal tarp ribs & longitudinal tie-down straps
  for (let y = 9; y <= 39; y += 7) {
    px.panelSeam(6, y, 33, y, E.tanDark, E.tanHi);
  }
  px.line(12, 4, 12, 43, E.tanDark, 255, 2);
  px.line(27, 4, 27, 43, E.tanDark, 255, 2);
  // Armored olive truck cab (front = bottom)
  px.bevelPlate(7, 46, 26, 18, OLIVE_RAMP, 3, 0.8, 16);
  px.bevelPlate(10, 48, 20, 7, OLIVE_RAMP, 2, 0.86, 16);
  // Armored specular cab windshield
  px.bevelPlate(10, 56, 20, 4, GLASS_RAMP, 1, 0.88, 24);
  px.line(11, 57, 16, 57, AIRFRAME.glint, 255, 1);
  // Steel front bumper + warm headlights
  px.bevelPlate(5, 63, 30, 4, STEEL_RAMP, 1, 0.72, 18);
  px.rect(9, 63, 4, 2, FX.flashCream, 255, 0.9);
  px.rect(27, 63, 4, 2, FX.flashCream, 255, 0.9);
  px.setEmissive(10, 64, FX.flashCream, 200);
  px.setEmissive(28, 64, FX.flashCream, 200);
  px.rivet(9, 48, E.rivet, E.oliveDeep);
  px.rivet(29, 48, E.rivet, E.oliveDeep);
  px.outline(E.outline, 1, false);
  return px.finalize('enemy_supply_convoy', 'L2_GroundUnits', 0.5, 0.5, 2, includeNormals);
}

// ─────────────────────────────────────────────────────────────────────────────
// L3 — Airborne Enemies (7 sprites, facing DOWN)
// ─────────────────────────────────────────────────────────────────────────────

function bakeFighterScout(includeNormals: boolean): BakedSprite2x {
  const px = new Px2x(32, 32);
  // Swept steel wings + tail stabilizer
  const wings: Pt2[] = [
    [15.5, 11],
    [30, 8],
    [30, 14],
    [15.5, 21],
    [1, 14],
    [1, 8],
  ];
  px.shadePoly(wings, STEEL_RAMP, { baseHeight: 0.62, specPower: 18, camberX: 0.55, camberY: 0.35 });
  const tail: Pt2[] = [
    [15.5, 2],
    [23, 1],
    [23, 5],
    [15.5, 8],
    [8, 5],
    [8, 1],
  ];
  px.shadePoly(tail, STEEL_RAMP, { baseHeight: 0.6, specPower: 14 });
  // Olive wingtip camo bands
  px.bevelPlate(2, 9, 5, 5, OLIVE_RAMP, 1, 0.66, 12);
  px.bevelPlate(25, 9, 5, 5, OLIVE_RAMP, 1, 0.66, 12);
  // Cylindrical fuselage facing down
  px.cylinder(12.5, 2, 7, 25, 'vertical', STEEL_RAMP, 0.78, 22);
  px.dome(15.5, 27, 3.0, 3.5, STEEL_RAMP, 0.8, 22);
  // Specular cockpit canopy
  px.dome(15.5, 19, 2.6, 4.2, GLASS_RAMP, 0.92, 28, AIRFRAME.canopyHi);
  px.set(14, 17, AIRFRAME.glint, 255, 0.98);
  px.setEmissive(14, 17, AIRFRAME.glint, 200);
  // Rear thruster nozzle
  px.rect(13, 1, 5, 2, E.steelDeep, 255, 0.5);
  px.panelSeam(6, 13, 25, 13, E.steelDeep, E.steelHi);
  px.outline(E.outline, 1, false);
  return px.finalize('enemy_fighter_scout', 'L3_AirUnits', 0.5, 0.5, 2, includeNormals);
}

function bakeFlankInterceptor(includeNormals: boolean): BakedSprite2x {
  const px = new Px2x(36, 36);
  // Aggressive sharp delta wings sweeping forward toward nose
  const wings: Pt2[] = [
    [17.5, 4],
    [34, 19],
    [34, 26],
    [17.5, 23],
    [1, 26],
    [1, 19],
  ];
  px.shadePoly(wings, STEEL_RAMP, { baseHeight: 0.64, specPower: 20, camberX: 0.6, camberY: 0.36 });
  // Crimson warning chevrons along wing roots
  for (let i = 0; i < 6; i++) {
    px.rect(7 + i, 18 + Math.floor(i * 0.7), 2, 3, E.warnRed, 255, 0.74);
    px.rect(27 - i, 18 + Math.floor(i * 0.7), 2, 3, E.warnRed, 255, 0.74);
  }
  // Twin flanking intake nacelles
  px.cylinder(11, 5, 4, 20, 'vertical', SLATE_RAMP, 0.74, 18);
  px.cylinder(21, 5, 4, 20, 'vertical', SLATE_RAMP, 0.74, 18);
  // Slender central dagger fuselage pointing down
  px.cylinder(14.5, 2, 7, 30, 'vertical', STEEL_RAMP, 0.82, 24);
  px.dome(17.5, 31.5, 2.8, 3.0, STEEL_RAMP, 0.84, 24);
  // Specular cockpit dome
  px.dome(17.5, 22, 2.6, 4.6, GLASS_RAMP, 0.94, 28, AIRFRAME.canopyHi);
  px.set(16, 20, AIRFRAME.glint, 255, 0.98);
  px.setEmissive(16, 20, AIRFRAME.glint, 210);
  // Twin rear jet ports
  px.rect(12, 2, 3, 2, E.muzzle, 255, 0.3);
  px.rect(21, 2, 3, 2, E.muzzle, 255, 0.3);
  px.outline(E.outline, 1, false);
  return px.finalize('enemy_flank_interceptor', 'L3_AirUnits', 0.5, 0.5, 2, includeNormals);
}

function bakeMissileCorvette(includeNormals: boolean): BakedSprite2x {
  const px = new Px2x(48, 44);
  // Heavy armored gunboat wedge hull
  const hull: Pt2[] = [
    [12, 3],
    [36, 3],
    [40, 10],
    [40, 30],
    [24, 42],
    [8, 30],
    [8, 10],
  ];
  px.shadePoly(hull, STEEL_RAMP, { baseHeight: 0.7, specPower: 16, camberX: 0.5, camberY: 0.4 });
  // Tiered beveled armor deck plates
  px.bevelPlate(15, 7, 18, 10, STEEL_RAMP, 2, 0.78, 16);
  px.bevelPlate(15, 18, 18, 11, STEEL_RAMP, 2, 0.82, 16);
  px.panelSeam(16, 17, 32, 17, E.steelDeep, E.steelHi);
  // Twin outboard 6-tube armored missile pods
  for (const rx of [2, 38]) {
    px.bevelPlate(rx, 11, 8, 22, OLIVE_RAMP, 2, 0.78, 14);
    for (let row = 0; row < 3; row++) {
      for (let col = 0; col < 2; col++) {
        const tx = rx + 2 + col * 3;
        const ty = 14 + row * 6;
        px.rect(tx, ty, 2, 3, E.muzzle, 255, 0.3);
        px.set(tx, ty + 2, O.warhead, 255, 0.82);
      }
    }
    px.rivet(rx + 1, 12, E.rivet, E.oliveDeep);
    px.rivet(rx + 5, 12, E.rivet, E.oliveDeep);
  }
  // Glazed command bridge
  px.bevelPlate(19, 28, 10, 6, GLASS_RAMP, 1, 0.9, 26);
  px.line(20, 29, 24, 29, AIRFRAME.glint, 255, 1);
  px.setEmissive(21, 29, AIRFRAME.canopyHi, 180);
  // Twin rear engine pods
  px.cylinder(13, 1, 6, 5, 'vertical', SLATE_RAMP, 0.74, 16);
  px.cylinder(29, 1, 6, 5, 'vertical', SLATE_RAMP, 0.74, 16);
  px.outline(E.outline, 1, false);
  return px.finalize('enemy_missile_corvette', 'L3_AirUnits', 0.5, 0.5, 2, includeNormals);
}

function bakeHeavyGunship(includeNormals: boolean): BakedSprite2x {
  const px = new Px2x(60, 52);
  // Wide heavy straight-chord armored bomber wings
  const wing: Pt2[] = [
    [2, 18],
    [58, 18],
    [56, 30],
    [4, 30],
  ];
  px.shadePoly(wing, OLIVE_RAMP, { baseHeight: 0.66, specPower: 14, camberX: 0.42, camberY: 0.42 });
  // Broad tail stabilizer (rear = top)
  px.bevelPlate(16, 3, 28, 7, OLIVE_RAMP, 2, 0.64, 14);
  // Heavy cylindrical olive fuselage
  px.cylinder(24, 2, 12, 46, 'vertical', OLIVE_RAMP, 0.8, 18);
  px.dome(29.5, 46, 5.5, 4.5, OLIVE_RAMP, 0.82, 18);
  // Wing panel seams & rivets
  px.panelSeam(4, 26, 55, 26, E.oliveDeep, E.oliveHi);
  for (let x = 6; x <= 54; x += 8) {
    px.rivet(x, 20, E.rivet, E.oliveDeep);
  }
  // Twin heavy outboard steel engine nacelles + spinning rotor/propeller discs
  for (const nx of [10, 44]) {
    px.cylinder(nx, 12, 6, 24, 'vertical', STEEL_RAMP, 0.84, 20);
    px.rivet(nx + 2, 15, E.rivet, E.steelDeep);
    px.rivet(nx + 2, 29, E.rivet, E.steelDeep);
    paintPropDisc(px, nx + 2.5, 37, 7);
  }
  // Dorsal rotating steel turret dome + rear gun barrels
  px.dome(29.5, 13, 5.0, 5.0, STEEL_RAMP, 0.9, 22);
  px.cylinder(27.5, 4, 2, 7, 'vertical', STEEL_RAMP, 0.84, 18);
  px.cylinder(30.5, 4, 2, 7, 'vertical', STEEL_RAMP, 0.84, 18);
  // Glazed bombardier nose greenhouse
  px.dome(29.5, 43, 4.4, 4.8, GLASS_RAMP, 0.92, 28, AIRFRAME.canopyHi);
  px.set(28, 41, AIRFRAME.glint, 255, 0.98);
  px.setEmissive(28, 41, AIRFRAME.glint, 200);
  px.outline(E.outline, 1, false);
  return px.finalize('enemy_heavy_gunship', 'L3_AirUnits', 0.5, 0.5, 2, includeNormals);
}

function bakeBossDrone(includeNormals: boolean): BakedSprite2x {
  const px = new Px2x(24, 24);
  // Flanking thruster pods + top stabilizer
  px.bevelPlate(1, 9, 4, 6, STEEL_RAMP, 1, 0.65, 14);
  px.bevelPlate(19, 9, 4, 6, STEEL_RAMP, 1, 0.65, 14);
  px.bevelPlate(9, 1, 6, 4, STEEL_RAMP, 1, 0.65, 14);
  // Armored steel spherical hull
  px.dome(11.5, 12.0, 8.2, 8.2, STEEL_RAMP, 0.84, 22);
  px.panelSeam(5, 12, 18, 12, E.steelDeep, E.steelHi);
  px.rivet(7, 7, E.rivet, E.steelDeep);
  px.rivet(15, 7, E.rivet, E.steelDeep);
  // Glowing amber-gold reactor sensor eye + emissive core
  px.dome(11.5, 13.5, 3.6, 3.6, REACTOR_RAMP, 0.95, 26, BOSS_S1.coreLight);
  px.set(10, 12, BOSS_S1.coreWhite, 255, 0.98);
  px.setEmissive(10, 12, BOSS_S1.coreWhite, 255);
  px.setEmissive(11, 13, BOSS_S1.core, 240);
  px.outline(E.outline, 1, false);
  return px.finalize('enemy_boss_drone', 'L3_AirUnits', 0.5, 0.5, 2, includeNormals);
}

function bakeBlimpRedCarrier(includeNormals: boolean): BakedSprite2x {
  const px = new Px2x(52, 88);
  const cx = 25.5;
  const cy = 46;
  // Twin rear crimson stabilizer fins + dorsal fin
  const fins: Pt2[] = [
    [18, 6],
    [4, 2],
    [4, 15],
    [18, 22],
  ];
  px.shadePoly(fins, BLIMP_RED_RAMP, { baseHeight: 0.6, specPower: 14 });
  px.shadePoly(
    fins.map(([x, y]) => [51 - x, y] as const),
    BLIMP_RED_RAMP,
    { baseHeight: 0.6, specPower: 14 },
  );
  px.bevelPlate(24, 1, 4, 14, BLIMP_RED_RAMP, 1, 0.68, 14);

  // Twin outboard engine nacelles + prop blur discs
  for (const ex of [2, 44]) {
    px.cylinder(ex, 40, 6, 16, 'vertical', STEEL_RAMP, 0.72, 18);
    paintPropDisc(px, ex + 2.5, 57, 5);
  }

  // Elliptical ribbed crimson armored gasbag envelope
  const rx = 20.5;
  const ry = 39.5;
  for (let y = Math.floor(cy - ry); y <= Math.ceil(cy + ry); y++) {
    const dy = (y - cy) / ry;
    for (let x = Math.floor(cx - rx); x <= Math.ceil(cx + rx); x++) {
      const dx = (x - cx) / rx;
      const r2 = dx * dx + dy * dy;
      if (r2 > 1) continue;
      const nz = Math.sqrt(Math.max(0.04, 1 - r2));
      // Ribbed longitudinal gore paneling (7 gores across width)
      const gorePhase = Math.abs(Math.sin(dx * Math.PI * 3.5));
      const ribBump = (gorePhase - 0.5) * 0.22;
      const lum = shadeNormal(dx * 0.9, dy * 0.65, nz, 18) + ribBump;
      const isSeam = gorePhase < 0.1 && Math.abs(dy) < 0.88;
      const hex = isSeam ? E.blimpRedDeep : pickRampHex(BLIMP_RED_RAMP, lum, x, y, 0.22);
      px.set(x, y, hex, 255, 0.2 + nz * 0.75, dx * 0.9, dy * 0.65, nz);
    }
  }

  // Two riveted steel structural girth bands
  for (const by of [28, 64]) {
    for (let x = 5; x < 47; x++) {
      if (px.alphaAt(x, by) === 0) continue;
      const dx = (x - cx) / rx;
      const nz = Math.sqrt(Math.max(0.08, 1 - dx * dx));
      px.setShaded(x, by, STEEL_RAMP, dx * 0.85, -0.35, nz, 0.86, 18);
      px.setShaded(x, by + 1, STEEL_RAMP, dx * 0.85, 0.1, nz, 0.86, 18);
      px.setShaded(x, by + 2, STEEL_RAMP, dx * 0.85, 0.45, nz, 0.82, 14);
      if (x % 5 === 0) px.set(x, by + 1, E.rivet, 255, 0.92);
    }
  }

  // Carrier squadron roundel emblem at center
  px.dome(cx, cy, 8.2, 8.2, TAN_RAMP, 0.88, 12);
  px.dome(cx, cy, 5.8, 5.8, BLIMP_RED_RAMP, 0.9, 14);
  px.rect(cx - 1.5, cy - 4, 3, 8, E.tanHi, 255, 0.92);
  px.rect(cx - 4, cy - 1.5, 8, 3, E.tanHi, 255, 0.92);

  // Armored forward gondola nose cap & bridge window
  px.dome(cx, 81, 6.2, 4.5, STEEL_RAMP, 0.84, 20);
  px.rect(cx - 3, 82, 6, 2, GLASS_RAMP[3]!, 255, 0.9);
  px.setEmissive(cx - 1, 82, AIRFRAME.canopyHi, 180);

  px.outline(E.outline, 1, false);
  return px.finalize('blimp_red_carrier', 'L3_AirUnits', 0.5, 0.5, 2, includeNormals);
}

function bakeZeppelinRetrofit(includeNormals: boolean): BakedSprite2x {
  const px = new Px2x(72, 108);
  const cx = 35.5;
  const cy = 56;
  // Massive brass tail stabilizer fins + vertical rudder
  const fins: Pt2[] = [
    [26, 8],
    [6, 2],
    [6, 18],
    [26, 26],
  ];
  px.shadePoly(fins, BRASS_RAMP, { baseHeight: 0.65, specPower: 20 });
  px.shadePoly(
    fins.map(([x, y]) => [71 - x, y] as const),
    BRASS_RAMP,
    { baseHeight: 0.65, specPower: 20 },
  );
  px.bevelPlate(33, 1, 6, 18, BRASS_RAMP, 1, 0.72, 20);

  // Twin heavy outboard slate/brass engine gondolas + twin prop blur discs
  for (const ex of [2, 60]) {
    px.cylinder(ex, 40, 10, 26, 'vertical', SLATE_RAMP, 0.78, 18);
    px.bevelPlate(ex, 48, 10, 4, BRASS_RAMP, 1, 0.84, 20);
    px.rivet(ex + 2, 43, E.brassHi, E.slateDeep);
    px.rivet(ex + 6, 43, E.brassHi, E.slateDeep);
    paintPropDisc(px, ex + 4.5, 67, 7);
  }

  // Massive armored slate dreadnought hull ellipsoid with faceted longitudinal ribs
  const rx = 26.5;
  const ry = 49.5;
  for (let y = Math.floor(cy - ry); y <= Math.ceil(cy + ry); y++) {
    const dy = (y - cy) / ry;
    for (let x = Math.floor(cx - rx); x <= Math.ceil(cx + rx); x++) {
      const dx = (x - cx) / rx;
      const r2 = dx * dx + dy * dy;
      if (r2 > 1) continue;
      const nz = Math.sqrt(Math.max(0.04, 1 - r2));
      const rib = Math.abs(Math.sin(dx * Math.PI * 4.5));
      const lum = shadeNormal(dx * 0.9, dy * 0.6, nz, 18) + (rib - 0.5) * 0.16;
      const isSeam = rib < 0.09 && Math.abs(dy) < 0.9;
      const hex = isSeam ? E.slateDeep : pickRampHex(SLATE_RAMP, lum, x, y, 0.22);
      px.set(x, y, hex, 255, 0.2 + nz * 0.75, dx * 0.9, dy * 0.6, nz);
    }
  }

  // 5 riveted brass dreadnought armor bands
  for (const by of [20, 38, 56, 74, 92]) {
    for (let x = 9; x < 63; x++) {
      if (px.alphaAt(x, by) === 0) continue;
      const dx = (x - cx) / rx;
      const nz = Math.sqrt(Math.max(0.08, 1 - dx * dx));
      for (let dy = 0; dy < 4; dy++) {
        px.setShaded(x, by + dy, BRASS_RAMP, dx * 0.85, (dy - 1.5) * 0.35, nz, 0.86, 22);
      }
      if (x % 6 === 0) px.set(x, by + 1, E.brassHi, 255, 0.94);
    }
  }

  // Armored brass nose cone (front = bottom)
  for (let y = 94; y <= 105; y++) {
    for (let x = 20; x <= 52; x++) {
      if (px.alphaAt(x, y) === 0) continue;
      const dx = (x - cx) / 14;
      const dy = (y - 96) / 10;
      const nz = Math.sqrt(Math.max(0.1, 1 - Math.min(0.9, dx * dx * 0.6 + dy * dy * 0.4)));
      px.setShaded(x, y, BRASS_RAMP, dx * 0.85, dy * 0.5, nz, 0.88, 24);
    }
  }

  // Dorsal armored command bridge + glowing viewport strip
  px.bevelPlate(28, 44, 16, 22, SLATE_RAMP, 2, 0.92, 18);
  px.bevelPlate(30, 58, 12, 5, GLASS_RAMP, 1, 0.96, 28);
  px.line(31, 59, 36, 59, AIRFRAME.glint, 255, 1);
  px.setEmissive(32, 60, BOSS_S1.coreLight, 200);
  px.setEmissive(35, 60, BOSS_S1.coreHot, 220);
  px.setEmissive(38, 60, BOSS_S1.coreLight, 200);

  px.outline(E.outline, 1, false);
  return px.finalize('zeppelin_retrofit', 'L3_AirUnits', 0.5, 0.5, 2, includeNormals);
}

// ─────────────────────────────────────────────────────────────────────────────
// L5 — Destructible Ordnance (3 sprites: STRICT charcoal steel + ice-white warhead!)
// Zero magenta, zero amber, >= 8 ice-white warhead pixels!
// ─────────────────────────────────────────────────────────────────────────────

function bakeOrdnanceMissile(): BakedSprite2x {
  const px = new Px2x(16, 32);
  // Swept charcoal-steel stabilizer tail fins
  const fins: Pt2[] = [
    [7.5, 2],
    [14.5, 1],
    [14.5, 8],
    [7.5, 12],
    [0.5, 8],
    [0.5, 1],
  ];
  px.shadePoly(fins, ORDNANCE_STEEL_RAMP, { baseHeight: 0.6, specPower: 14 });
  // Cylindrical charcoal steel missile body
  px.cylinder(4.5, 3, 7, 19, 'vertical', ORDNANCE_STEEL_RAMP, 0.78, 20);
  px.panelSeam(5, 11, 10, 11, O.steelDeep, O.steelLight);
  px.panelSeam(5, 18, 10, 18, O.steelDeep, O.steelLight);
  // Rear cool ice exhaust stub
  px.rect(6, 1, 4, 2, O.exhaust, 255, 0.7);
  // Gleaming ice-white warhead cone (>= 18 ice-white pixels)
  const cone: Pt2[] = [
    [4.5, 21.5],
    [11.5, 21.5],
    [10.0, 27.0],
    [8.0, 30.5],
    [6.0, 27.0],
  ];
  px.shadePoly(cone, ORDNANCE_WARHEAD_RAMP, { baseHeight: 0.88, specPower: 26, camberX: 0.65, camberY: 0.35 });
  // Guaranteed crisp ice-white highlight core on warhead
  for (let y = 22; y <= 27; y++) {
    px.set(6, y, O.warheadFlash, 255, 0.95);
    px.set(7, y, O.warhead, 255, 0.92);
    px.set(8, y, O.warhead, 255, 0.88);
    px.setEmissive(7, y, O.warhead, 200);
  }
  px.outline(O.outline, 1, false);
  return px.finalize('ordnance_missile', 'L5_ExplosionsPickups', 0.5, 0.5, 2);
}

function bakeOrdnanceMine(): BakedSprite2x {
  const px = new Px2x(28, 28);
  const c = 13.5;
  // 8 heavy steel contact horns radiating from spherical casing
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * Math.PI * 2;
    const x0 = c + Math.cos(a) * 7.5;
    const y0 = c + Math.sin(a) * 7.5;
    const x1 = c + Math.cos(a) * 12.2;
    const y1 = c + Math.sin(a) * 12.2;
    px.line(x0, y0, x1, y1, O.steel, 255, 3);
    px.set(x1, y1, O.steelLight, 255, 0.82);
  }
  // Charcoal-steel riveted spherical mine casing
  px.dome(c, c, 9.2, 9.2, ORDNANCE_STEEL_RAMP, 0.82, 20);
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * Math.PI * 2 + Math.PI / 8;
    px.set(c + Math.cos(a) * 6.8, c + Math.sin(a) * 6.8, O.steelLight, 255, 0.88);
  }
  // Flashing ice-white proximity detonator core (>= 16 ice-white pixels)
  px.dome(c, c, 4.4, 4.4, ORDNANCE_WARHEAD_RAMP, 0.95, 28, O.warhead);
  for (let dy = -2; dy <= 1; dy++) {
    for (let dx = -2; dx <= 1; dx++) {
      if (dx * dx + dy * dy <= 4) {
        px.set(Math.round(c + dx), Math.round(c + dy), dx < 0 && dy < 0 ? O.warheadFlash : O.warhead, 255, 0.98);
        px.setEmissive(Math.round(c + dx), Math.round(c + dy), O.warheadFlash, 230);
      }
    }
  }
  px.outline(O.outline, 1, false);
  return px.finalize('ordnance_mine', 'L5_ExplosionsPickups', 0.5, 0.5, 2);
}

function bakeOrdnanceHeavyRocket(): BakedSprite2x {
  const px = new Px2x(24, 40);
  // Heavy swept stabilizer booster fins
  const fins: Pt2[] = [
    [11.5, 2],
    [22.5, 1],
    [22.5, 10],
    [11.5, 16],
    [0.5, 10],
    [0.5, 1],
  ];
  px.shadePoly(fins, ORDNANCE_STEEL_RAMP, { baseHeight: 0.62, specPower: 16 });
  // Thick charcoal-steel cylindrical rocket body
  px.cylinder(6, 3, 12, 25, 'vertical', ORDNANCE_STEEL_RAMP, 0.8, 22);
  // 3 reinforced steel collar rings
  for (const ry of [9, 16, 23]) {
    px.bevelPlate(6, ry, 12, 2, ORDNANCE_STEEL_RAMP, 1, 0.84, 18);
  }
  // Rear thruster ice-blue exhaust cone
  px.rect(9, 1, 6, 2, O.exhaust, 255, 0.72);
  px.setEmissive(11, 1, O.exhaust, 190);
  px.setEmissive(12, 1, O.warhead, 210);
  // Massive ice-white armored warhead nose cone (>= 28 ice-white pixels)
  const cone: Pt2[] = [
    [6, 27.5],
    [18, 27.5],
    [15.5, 35.0],
    [12, 38.5],
    [8.5, 35.0],
  ];
  px.shadePoly(cone, ORDNANCE_WARHEAD_RAMP, { baseHeight: 0.9, specPower: 28, camberX: 0.62, camberY: 0.35 });
  for (let y = 28; y <= 34; y++) {
    const hw = y < 32 ? 3 : 2;
    for (let x = 11 - hw; x <= 11 + hw; x++) {
      px.set(x, y, x <= 11 ? O.warheadFlash : O.warhead, 255, 0.96);
      px.setEmissive(x, y, O.warhead, 210);
    }
  }
  px.outline(O.outline, 1, false);
  return px.finalize('ordnance_heavy_rocket', 'L5_ExplosionsPickups', 0.5, 0.5, 2);
}

// ─────────────────────────────────────────────────────────────────────────────
// Public entry point
// ─────────────────────────────────────────────────────────────────────────────

/** Bake all (or filtered subset of) native 2× ground/air enemies & destructible ordnance sprites. */
export function bakeEnemySprites2x(opts?: BakeOptions): Map<string, BakedSprite2x> {
  const includeNormals = opts?.includeNormals !== false;
  const onlyIds = opts?.onlyIds;
  const excludeIds = opts?.excludeIds;

  const catalog: readonly (readonly [string, () => BakedSprite2x])[] = [
    // L2 ground enemies (14)
    ['enemy_infantry', () => bakeInfantry(0, includeNormals)],
    ['enemy_infantry_1', () => bakeInfantry(1, includeNormals)],
    ['enemy_tank_light', () => bakeTankLightHull(includeNormals)],
    ['enemy_tank_light_turret', () => bakeTankLightTurret(includeNormals)],
    ['enemy_tank_heavy', () => bakeTankHeavyHull(includeNormals)],
    ['enemy_tank_heavy_turret', () => bakeTankHeavyTurret(includeNormals)],
    ['enemy_bunker_closed', () => bakeBunker('closed', includeNormals)],
    ['enemy_bunker_half', () => bakeBunker('half', includeNormals)],
    ['enemy_bunker_open', () => bakeBunker('open', includeNormals)],
    ['enemy_aa_turret', () => bakeAaTurretBase(includeNormals)],
    ['enemy_aa_turret_gun', () => bakeAaTurretGun(includeNormals)],
    ['enemy_fuel_depot', () => bakeFuelDepot(includeNormals)],
    ['enemy_bomb_depot', () => bakeBombDepot(includeNormals)],
    ['enemy_supply_convoy', () => bakeSupplyConvoy(includeNormals)],
    // L3 airborne enemies (7)
    ['enemy_fighter_scout', () => bakeFighterScout(includeNormals)],
    ['enemy_flank_interceptor', () => bakeFlankInterceptor(includeNormals)],
    ['enemy_missile_corvette', () => bakeMissileCorvette(includeNormals)],
    ['enemy_heavy_gunship', () => bakeHeavyGunship(includeNormals)],
    ['enemy_boss_drone', () => bakeBossDrone(includeNormals)],
    ['blimp_red_carrier', () => bakeBlimpRedCarrier(includeNormals)],
    ['zeppelin_retrofit', () => bakeZeppelinRetrofit(includeNormals)],
    // L5 destructible ordnance (3 — always unlit)
    ['ordnance_missile', () => bakeOrdnanceMissile()],
    ['ordnance_mine', () => bakeOrdnanceMine()],
    ['ordnance_heavy_rocket', () => bakeOrdnanceHeavyRocket()],
  ];

  const out = new Map<string, BakedSprite2x>();
  for (const [id, fn] of catalog) {
    if (onlyIds && !onlyIds.has(id)) continue;
    if (excludeIds && excludeIds.has(id)) continue;
    const s = fn();
    out.set(s.id, s);
  }
  return out;
}
