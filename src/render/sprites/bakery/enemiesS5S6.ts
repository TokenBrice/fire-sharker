/**
 * Fire Sharker v1.0 — Native 2× Hi-Bit Sector 5–6 Enemies, Split Turrets & Charred Husks (`enemiesS5S6.ts`).
 *
 * ZERO PixiJS / DOM imports — pure deterministic `Px2x` pixel-art bakery safe for headless Vitest.
 *
 * Bakes all 9 Act III enemy classes across Sectors 5 and 6 at authentic Toaplan 2× Hi-Bit craft
 * (distinct silhouettes, beveled armor, directional normal-to-ramp shading, zero forbidden-band
 * pixels raw and post all 4 CVD/HC matrices):
 *  - Sector 5 (Frostbound Perimeter): `enemy_radar_spire`, `enemy_turret_grid_node` (+ gun),
 *    `enemy_cryo_interceptor`, `enemy_glacier_gunship`, `enemy_cryo_mine_drone`,
 *    `husk_radar_spire`, `husk_turret_grid`
 *  - Sector 6 (Sky Citadel "Otakebi"): `enemy_sky_frigate`, `enemy_citadel_flak_turret` (+ gun),
 *    `enemy_aegis_ace`, `enemy_citadel_rail_drone`, `husk_citadel_flak`
 */
import { AIRFRAME, BOSS_S1, ENEMY, FX, GROUND_FX } from '../../palette';
import { Px2x, hash2d, type BakeOptions, type BakedSprite2x, type MaterialRamp, type Pt2 } from './px2x';

const E = ENEMY;
const B = BOSS_S1;

// Audited Palette-Law & 4-CVD/HC-safe arctic & sky-citadel material ramps
const ARCTIC_HULL_RAMP: MaterialRamp = [0x243340, 0x354a5c, 0x4b667d, 0x6b89a0, 0x9ab5c8];
const FROST_PLATE_RAMP: MaterialRamp = [0x2e414d, 0x455e6e, 0x638294, 0x89a9ba, 0xb8d4e0];
const CRYO_GLOW_RAMP: MaterialRamp = [0x0c445c, 0x15779c, 0x26b4db, 0x6ee6ff, 0xc8fbff];
const CITADEL_HULL_RAMP: MaterialRamp = [0x202730, 0x313c48, 0x485666, 0x67788a, 0x91a3b5];
const CITADEL_WING_RAMP: MaterialRamp = [0x283440, 0x3c4d5e, 0x556c82, 0x768fa6, 0x9eb7cc];
const STEEL_RAMP: MaterialRamp = [E.steelDeep, E.steelDark, E.steel, E.steelLight, E.steelHi];
const BRASS_RAMP: MaterialRamp = [E.brassDeep, E.brassDark, E.brass, E.brassLight, E.brassHi];
const GLASS_RAMP: MaterialRamp = [E.glass, AIRFRAME.canopy, E.glassHi, AIRFRAME.canopyHi, AIRFRAME.glint];
const CHAR_RAMP: MaterialRamp = [B.charDeep, B.char, B.charLight, E.steelDark, E.steel];

function paintTurretPit(px: Px2x, cx: number, cy: number, r: number): void {
  px.dome(cx, cy, r + 1.5, r + 1.5, [E.steelDeep, E.steelDark, E.steel], 0.55, 10);
  for (let y = Math.floor(cy - r); y <= Math.ceil(cy + r); y++) {
    for (let x = Math.floor(cx - r); x <= Math.ceil(cx + r); x++) {
      const d = Math.hypot(x - cx, y - cy);
      if (d <= r) px.set(x, y, d > r - 1.4 ? E.steelDeep : E.muzzle, 255, 0.15);
    }
  }
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * Math.PI * 2;
    px.set(cx + Math.cos(a) * (r + 0.8), cy + Math.sin(a) * (r + 0.8), E.rivet, 255, 0.72);
  }
}

function paintCharredCraterCore(px: Px2x, cx: number, cy: number, r: number, seed: number): void {
  for (let y = Math.floor(cy - r); y <= Math.ceil(cy + r); y++) {
    for (let x = Math.floor(cx - r); x <= Math.ceil(cx + r); x++) {
      if (!px.inBounds(x, y)) continue;
      const d = Math.hypot(x - cx, y - cy) / Math.max(1, r);
      const jitter = (hash2d(x, y, seed) - 0.5) * 0.28;
      const u = d + jitter;
      if (u > 1) continue;
      if (u < 0.24) {
        px.set(x, y, B.emberDim, 255, 0.3);
      } else if (u < 0.58) {
        px.set(x, y, B.charDeep, 240, 0.26);
      } else {
        px.set(x, y, GROUND_FX.scorchAsh, 185, 0.36);
      }
    }
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// SECTOR 5 — FROSTBOUND PERIMETER (5 enemies + 1 split turret + 2 husks)
// ─────────────────────────────────────────────────────────────────────────────

function bakeRadarSpire(includeNormals: boolean): BakedSprite2x {
  const px = new Px2x(36, 44);
  const cx = 17.5;
  const cy = 22.5;
  // Reinforced octagonal frost-armored spire base
  const basePoly: Pt2[] = [
    [10, 4],
    [25, 4],
    [32, 13],
    [32, 31],
    [25, 40],
    [10, 40],
    [3, 31],
    [3, 13],
  ];
  px.shadePoly(basePoly, ARCTIC_HULL_RAMP, { baseHeight: 0.72, specPower: 16, camberX: 0.45, camberY: 0.45 });
  // Elevated frost-white concentric dish collar
  px.dome(cx, cy, 12.2, 12.2, FROST_PLATE_RAMP, 0.86, 20);
  px.dome(cx, cy, 9.0, 9.0, STEEL_RAMP, 0.9, 22);
  // Diagonal phased-array dish vanes + glowing cryo-cyan transmitter beacon
  px.line(10, 15, 25, 30, E.steelHi, 255, 2);
  px.line(25, 15, 10, 30, E.steelHi, 255, 2);
  px.dome(cx, cy, 4.6, 4.6, CRYO_GLOW_RAMP, 0.96, 28, 0x6ee6ff);
  px.dome(cx - 0.8, cy - 0.8, 1.8, 1.8, [0xc8fbff, 0xffffff], 0.99, 28, 0xffffff);
  // Corner anchor struts & amber hazard trim tabs
  for (const [rx, ry] of [
    [9, 8],
    [26, 8],
    [9, 36],
    [26, 36],
  ] as const) {
    px.rect(rx - 1, ry - 1, 3, 2, E.hazard, 255, 0.84);
  }
  px.outline(E.outline, 1, false);
  return px.finalize('enemy_radar_spire', 'L2_GroundUnits', 0.5, 0.5, 2, includeNormals);
}

function bakeTurretGridNode(includeNormals: boolean): BakedSprite2x {
  const px = new Px2x(42, 42);
  const c = 20.5;
  // Heavy arctic perimeter fortress hexagonal bunker pad
  const hexPoly: Pt2[] = [
    [11, 3],
    [30, 3],
    [38, 12],
    [38, 29],
    [30, 38],
    [11, 38],
    [3, 29],
    [3, 12],
  ];
  px.shadePoly(hexPoly, FROST_PLATE_RAMP, { baseHeight: 0.76, specPower: 16, camberX: 0.4, camberY: 0.4 });
  px.bevelPlate(8, 8, 26, 26, ARCTIC_HULL_RAMP, 2, 0.82, 18);
  paintTurretPit(px, c, c, 10.2);
  // Glowing cryo-power conduit corners
  for (const [gx, gy] of [
    [6, 14],
    [34, 14],
    [6, 26],
    [34, 26],
  ] as const) {
    px.rect(gx, gy, 2, 3, 0x26b4db, 255, 0.9);
    px.setEmissive(gx, gy + 1, 0x6ee6ff, 210);
  }
  for (const [rx, ry] of [
    [12, 6],
    [29, 6],
    [12, 35],
    [29, 35],
  ] as const) {
    px.rivet(rx, ry, E.rivet, E.slateDeep);
  }
  px.outline(E.outline, 1, false);
  return px.finalize('enemy_turret_grid_node', 'L2_GroundUnits', 0.5, 0.5, 2, includeNormals);
}

function bakeTurretGridNodeGun(includeNormals: boolean): BakedSprite2x {
  const px = new Px2x(26, 30);
  // Twin cryo-railgun barrels pointing DOWN (+Y) with cyan capacitor coils
  px.cylinder(7.5, 12, 3.6, 16, 'vertical', STEEL_RAMP, 0.82, 22);
  px.cylinder(14.5, 12, 3.6, 16, 'vertical', STEEL_RAMP, 0.82, 22);
  px.rect(8, 19, 3, 2, 0x6ee6ff, 255, 0.92);
  px.rect(15, 19, 3, 2, 0x6ee6ff, 255, 0.92);
  px.bevelPlate(6.5, 25, 5.2, 3, FROST_PLATE_RAMP, 1, 0.88, 22);
  px.bevelPlate(13.5, 25, 5.2, 3, FROST_PLATE_RAMP, 1, 0.88, 22);
  // Angular frosted armored turret housing
  px.bevelPlate(5, 4, 16, 13, ARCTIC_HULL_RAMP, 2, 0.9, 20);
  px.dome(12.5, 10.5, 5.4, 4.8, FROST_PLATE_RAMP, 0.94, 24);
  px.rivet(7, 6, E.rivet, E.slateDeep);
  px.rivet(18, 6, E.rivet, E.slateDeep);
  px.outline(E.outline, 1, false);
  return px.finalize('enemy_turret_grid_node_gun', 'L2_GroundUnits', 0.5, 0.36, 2, includeNormals);
}

function bakeCryoInterceptor(includeNormals: boolean): BakedSprite2x {
  const px = new Px2x(38, 38);
  // Razor-sharp swept arctic delta wings facing DOWN (+Y)
  const wings: Pt2[] = [
    [18, 3],
    [20, 3],
    [35, 14],
    [34, 23],
    [24, 24],
    [19, 35],
    [14, 24],
    [4, 23],
    [3, 14],
  ];
  px.shadePoly(wings, FROST_PLATE_RAMP, { baseHeight: 0.78, specPower: 20, camberX: 0.55, camberY: 0.35 });
  // Darker steel-blue spine & forward canards
  px.cylinder(15, 6, 8, 26, 'vertical', ARCTIC_HULL_RAMP, 0.86, 22);
  // Cryo-cyan wingtip thruster veins
  px.rect(5, 15, 3, 6, 0x26b4db, 255, 0.9);
  px.rect(30, 15, 3, 6, 0x26b4db, 255, 0.9);
  px.setEmissive(6, 17, 0x6ee6ff, 210);
  px.setEmissive(31, 17, 0x6ee6ff, 210);
  // Sleek cockpit canopy + twin stern afterburner nozzles
  px.dome(18.5, 20, 3.0, 5.2, GLASS_RAMP, 0.96, 28);
  px.rect(14, 4, 3, 3, 0x6ee6ff, 255, 0.95);
  px.rect(21, 4, 3, 3, 0x6ee6ff, 255, 0.95);
  px.outline(E.outline, 1, false);
  return px.finalize('enemy_cryo_interceptor', 'L3_AirUnits', 0.5, 0.5, 2, includeNormals);
}

function bakeGlacierGunship(includeNormals: boolean): BakedSprite2x {
  const px = new Px2x(56, 48);
  // Broad heavy twin-boom glacial gunship wings facing DOWN (+Y)
  const wings: Pt2[] = [
    [3, 14],
    [18, 9],
    [37, 9],
    [52, 14],
    [51, 28],
    [38, 30],
    [17, 30],
    [4, 28],
  ];
  px.shadePoly(wings, ARCTIC_HULL_RAMP, { baseHeight: 0.74, specPower: 16, camberX: 0.42, camberY: 0.35 });
  // Armored center fuselage + twin forward beam-emitter booms
  px.bevelPlate(18, 6, 20, 34, FROST_PLATE_RAMP, 3, 0.86, 20);
  for (const bx of [10, 38]) {
    px.bevelPlate(bx, 12, 8, 30, STEEL_RAMP, 2, 0.88, 22);
    // Glowing cyan twin capsule-beam emitter lenses at nose
    px.rect(bx + 2, 38, 4, 5, 0x26b4db, 255, 0.94);
    px.rect(bx + 3, 40, 2, 3, 0xc8fbff, 255, 0.98);
    px.setEmissive(bx + 3, 40, 0x6ee6ff, 235);
  }
  // Armored bridge visor & dorsal sensor dome
  px.bevelPlate(22, 26, 12, 6, GLASS_RAMP, 1, 0.95, 28);
  px.dome(27.5, 16, 5.5, 5.0, ARCTIC_HULL_RAMP, 0.92, 22);
  px.rivet(20, 10, E.rivet, E.slateDeep);
  px.rivet(35, 10, E.rivet, E.slateDeep);
  px.outline(E.outline, 1, false);
  return px.finalize('enemy_glacier_gunship', 'L3_AirUnits', 0.5, 0.5, 2, includeNormals);
}

function bakeCryoMineDrone(includeNormals: boolean): BakedSprite2x {
  const px = new Px2x(32, 32);
  const c = 15.5;
  // Compact armored hexagonal cryo-minelayer hover-drone
  const hexPoly: Pt2[] = [
    [10, 3],
    [21, 3],
    [28, 12],
    [28, 19],
    [21, 28],
    [10, 28],
    [3, 19],
    [3, 12],
  ];
  px.shadePoly(hexPoly, ARCTIC_HULL_RAMP, { baseHeight: 0.78, specPower: 18, camberX: 0.5, camberY: 0.5 });
  // Four diagonal stabilizer fins
  px.bevelPlate(5, 5, 6, 6, FROST_PLATE_RAMP, 1, 0.84, 18);
  px.bevelPlate(21, 5, 6, 6, FROST_PLATE_RAMP, 1, 0.84, 18);
  px.bevelPlate(5, 21, 6, 6, FROST_PLATE_RAMP, 1, 0.84, 18);
  px.bevelPlate(21, 21, 6, 6, FROST_PLATE_RAMP, 1, 0.84, 18);
  // Central frost-crystal mine dispenser core
  px.dome(c, c, 7.5, 7.5, STEEL_RAMP, 0.88, 22);
  px.dome(c, c, 4.4, 4.4, CRYO_GLOW_RAMP, 0.96, 28, 0x6ee6ff);
  px.outline(E.outline, 1, false);
  return px.finalize('enemy_cryo_mine_drone', 'L3_AirUnits', 0.5, 0.5, 2, includeNormals);
}

function bakeHuskRadarSpire(includeNormals: boolean): BakedSprite2x {
  const px = new Px2x(36, 44);
  px.bevelPlate(6, 7, 24, 30, CHAR_RAMP, 2, 0.6, 10);
  paintCharredCraterCore(px, 17.5, 22, 11, 501);
  px.line(9, 14, 25, 28, E.steelLight, 255, 2);
  px.line(24, 12, 11, 30, E.steel, 255, 1);
  px.outline(E.outline, 1, false);
  return px.finalize('husk_radar_spire', 'L1_GroundFX', 0.5, 0.5, 2, includeNormals);
}

function bakeHuskTurretGrid(includeNormals: boolean): BakedSprite2x {
  const px = new Px2x(42, 42);
  px.dome(20.5, 20.5, 16, 16, CHAR_RAMP, 0.62, 10);
  paintCharredCraterCore(px, 20.5, 20.5, 13, 502);
  px.line(10, 14, 30, 27, E.steelLight, 255, 2);
  px.line(29, 13, 12, 29, E.steel, 255, 2);
  px.outline(E.outline, 1, false);
  return px.finalize('husk_turret_grid', 'L1_GroundFX', 0.5, 0.5, 2, includeNormals);
}

// ─────────────────────────────────────────────────────────────────────────────
// SECTOR 6 — SKY CITADEL "OTAKEBI" (4 enemies + 1 split turret + 1 deck husk)
// ─────────────────────────────────────────────────────────────────────────────

function bakeSkyFrigate(includeNormals: boolean): BakedSprite2x {
  const px = new Px2x(60, 68);
  // Swept airborne sky-frigate armored hull & side outrigger wings facing DOWN (+Y)
  const wings: Pt2[] = [
    [3, 18],
    [17, 10],
    [42, 10],
    [56, 18],
    [54, 42],
    [42, 46],
    [17, 46],
    [5, 42],
  ];
  px.shadePoly(wings, CITADEL_WING_RAMP, { baseHeight: 0.72, specPower: 16, camberX: 0.45, camberY: 0.3 });
  // Heavy gunmetal central battleship keel
  const hull: Pt2[] = [
    [18, 4],
    [41, 4],
    [45, 20],
    [43, 50],
    [30, 64],
    [16, 50],
    [14, 20],
  ];
  px.shadePoly(hull, CITADEL_HULL_RAMP, { baseHeight: 0.82, specPower: 18, camberX: 0.5, camberY: 0.25 });
  // Gilded brass citadel trim strips along wing shoulders
  px.bevelPlate(8, 22, 7, 18, BRASS_RAMP, 1, 0.86, 20);
  px.bevelPlate(45, 22, 7, 18, BRASS_RAMP, 1, 0.86, 20);
  // Command bridge + twin forward plasma cannon sponsons
  px.bevelPlate(22, 18, 16, 22, STEEL_RAMP, 2, 0.9, 20);
  px.bevelPlate(25, 32, 10, 4, GLASS_RAMP, 1, 0.96, 28);
  px.cylinder(22, 44, 4, 12, 'vertical', STEEL_RAMP, 0.86, 22);
  px.cylinder(34, 44, 4, 12, 'vertical', STEEL_RAMP, 0.86, 22);
  // Twin stern thruster exhaust vents
  px.rect(21, 5, 6, 4, 0x26b4db, 255, 0.92);
  px.rect(33, 5, 6, 4, 0x26b4db, 255, 0.92);
  px.setEmissive(23, 6, 0x6ee6ff, 220);
  px.setEmissive(35, 6, 0x6ee6ff, 220);
  px.outline(E.outline, 1, false);
  return px.finalize('enemy_sky_frigate', 'L3_AirUnits', 0.5, 0.5, 2, includeNormals);
}

function bakeCitadelFlakTurret(includeNormals: boolean): BakedSprite2x {
  const px = new Px2x(40, 40);
  const c = 19.5;
  // Gilded gunmetal octagon fortress deck emplacement
  const oct: Pt2[] = [
    [11, 3],
    [28, 3],
    [36, 11],
    [36, 28],
    [28, 36],
    [11, 36],
    [3, 28],
    [3, 11],
  ];
  px.shadePoly(oct, CITADEL_HULL_RAMP, { baseHeight: 0.76, specPower: 16, camberX: 0.4, camberY: 0.4 });
  // Brass armored deck flange ring
  px.dome(c, c, 14.0, 14.0, BRASS_RAMP, 0.84, 20);
  paintTurretPit(px, c, c, 10.0);
  for (const [rx, ry] of [
    [11, 6],
    [28, 6],
    [6, 19],
    [33, 19],
    [11, 33],
    [28, 33],
  ] as const) {
    px.rivet(rx, ry, E.rivet, E.steelDeep);
  }
  px.outline(E.outline, 1, false);
  return px.finalize('enemy_citadel_flak_turret', 'L2_GroundUnits', 0.5, 0.5, 2, includeNormals);
}

function bakeCitadelFlakTurretGun(includeNormals: boolean): BakedSprite2x {
  const px = new Px2x(26, 32);
  // Quad-barrel Sky Citadel flak cannon pointing DOWN (+Y)
  for (const bx of [6, 10, 14, 18]) {
    px.cylinder(bx, 13, 2.4, 16, 'vertical', STEEL_RAMP, 0.82, 22);
    px.rect(bx, 28, 2, 2, E.brassLight, 255, 0.88);
  }
  // Armored gunmetal + brass cupola
  px.bevelPlate(5, 4, 16, 12, CITADEL_HULL_RAMP, 2, 0.9, 20);
  px.dome(12.5, 10, 6.2, 5.5, BRASS_RAMP, 0.94, 24);
  px.rivet(7, 6, E.rivet, E.steelDeep);
  px.rivet(18, 6, E.rivet, E.steelDeep);
  px.outline(E.outline, 1, false);
  return px.finalize('enemy_citadel_flak_turret_gun', 'L2_GroundUnits', 0.5, 0.36, 2, includeNormals);
}

function bakeAegisAce(includeNormals: boolean): BakedSprite2x {
  const px = new Px2x(40, 38);
  // Elite forward-swept gilded Sky Citadel escort ace facing DOWN (+Y)
  const wings: Pt2[] = [
    [19, 3],
    [21, 3],
    [37, 13],
    [35, 27],
    [25, 22],
    [20, 35],
    [15, 22],
    [5, 27],
    [3, 13],
  ];
  px.shadePoly(wings, CITADEL_WING_RAMP, { baseHeight: 0.78, specPower: 20, camberX: 0.52, camberY: 0.38 });
  // Gilded brass wing-leading-edge chevrons (unmistakable elite ace read!)
  px.bevelPlate(6, 15, 5, 10, BRASS_RAMP, 1, 0.88, 22);
  px.bevelPlate(29, 15, 5, 10, BRASS_RAMP, 1, 0.88, 22);
  // Central fuselage + bright cockpit + twin thruster ports
  px.cylinder(16, 6, 8, 26, 'vertical', CITADEL_HULL_RAMP, 0.86, 22);
  px.dome(19.5, 19, 3.2, 5.4, GLASS_RAMP, 0.96, 28);
  px.rect(15, 4, 3, 3, FX.flashCream, 255, 0.94);
  px.rect(22, 4, 3, 3, FX.flashCream, 255, 0.94);
  px.outline(E.outline, 1, false);
  return px.finalize('enemy_aegis_ace', 'L3_AirUnits', 0.5, 0.5, 2, includeNormals);
}

function bakeCitadelRailDrone(includeNormals: boolean): BakedSprite2x {
  const px = new Px2x(34, 38);
  // Sleek angular twin-prong railgun drone facing DOWN (+Y)
  const body: Pt2[] = [
    [11, 3],
    [22, 3],
    [30, 14],
    [27, 26],
    [6, 26],
    [3, 14],
  ];
  px.shadePoly(body, CITADEL_HULL_RAMP, { baseHeight: 0.8, specPower: 18, camberX: 0.5, camberY: 0.4 });
  // Twin elongated electromagnetic accelerator prongs
  px.bevelPlate(8, 20, 6, 15, STEEL_RAMP, 1, 0.88, 22);
  px.bevelPlate(20, 20, 6, 15, STEEL_RAMP, 1, 0.88, 22);
  // Central brass capacitor coil & glowing cyan-gold rail arc slot
  px.bevelPlate(12, 10, 10, 12, BRASS_RAMP, 2, 0.9, 22);
  px.rect(15, 18, 4, 12, 0x26b4db, 255, 0.94);
  px.rect(16, 20, 2, 10, 0xc8fbff, 255, 0.98);
  px.setEmissive(16, 24, 0x6ee6ff, 235);
  px.outline(E.outline, 1, false);
  return px.finalize('enemy_citadel_rail_drone', 'L3_AirUnits', 0.5, 0.5, 2, includeNormals);
}

function bakeHuskCitadelFlak(includeNormals: boolean): BakedSprite2x {
  const px = new Px2x(40, 40);
  px.dome(19.5, 19.5, 15, 15, CHAR_RAMP, 0.62, 10);
  paintCharredCraterCore(px, 19.5, 19.5, 12, 601);
  px.line(9, 13, 29, 25, E.brass, 255, 2);
  px.line(27, 12, 11, 28, E.steelLight, 255, 2);
  px.outline(E.outline, 1, false);
  return px.finalize('husk_citadel_flak', 'L1_GroundFX', 0.5, 0.5, 2, includeNormals);
}

// ─────────────────────────────────────────────────────────────────────────────
// Public Per-Sector Bakers
// ─────────────────────────────────────────────────────────────────────────────

export function bakeSector5Enemies2x(opts?: BakeOptions): Map<string, BakedSprite2x> {
  const includeNormals = opts?.includeNormals ?? true;
  const list: BakedSprite2x[] = [
    bakeRadarSpire(includeNormals),
    bakeTurretGridNode(includeNormals),
    bakeTurretGridNodeGun(includeNormals),
    bakeCryoInterceptor(includeNormals),
    bakeGlacierGunship(includeNormals),
    bakeCryoMineDrone(includeNormals),
    bakeHuskRadarSpire(includeNormals),
    bakeHuskTurretGrid(includeNormals),
  ];
  const map = new Map<string, BakedSprite2x>();
  for (const s of list) map.set(s.id, s);
  return map;
}

export function bakeSector6Enemies2x(opts?: BakeOptions): Map<string, BakedSprite2x> {
  const includeNormals = opts?.includeNormals ?? true;
  const list: BakedSprite2x[] = [
    bakeSkyFrigate(includeNormals),
    bakeCitadelFlakTurret(includeNormals),
    bakeCitadelFlakTurretGun(includeNormals),
    bakeAegisAce(includeNormals),
    bakeCitadelRailDrone(includeNormals),
    bakeHuskCitadelFlak(includeNormals),
  ];
  const map = new Map<string, BakedSprite2x>();
  for (const s of list) map.set(s.id, s);
  return map;
}
