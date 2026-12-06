/**
 * Fire Sharker v1.0 — Native 2× Hi-Bit Sector 2–4 Enemies, Turrets, Sea Wakes & Charred Husks (`enemiesS2S4.ts`).
 *
 * ZERO PixiJS / DOM imports — pure deterministic `Px2x` pixel-art bakery safe for headless Vitest.
 *
 * Bakes all 17 new Act I / Act II enemy classes across Sectors 2, 3, and 4 at authentic Toaplan 2×
 * Hi-Bit craft (distinct silhouettes, beveled armor, directional normal-to-ramp shading, zero
 * forbidden-band pixels raw and post all 4 CVD/HC matrices):
 *  - Sector 2 (Azure Armada): `enemy_gunboat`, `enemy_destroyer` (+ turret), `enemy_sea_convoy`,
 *    `enemy_torpedo_bomber`, `enemy_coastal_battery` (+ gun), `enemy_carrier_ace`,
 *    `fx_sea_wake_{0,1}`, `husk_coastal_battery`
 *  - Sector 3 (Foundry Rail): `enemy_rail_locomotive`, `enemy_rail_flak_car` (+ turret),
 *    `enemy_rail_cannon_car` (+ turret), `enemy_heavy_crawler` (+ turret), `enemy_slag_minelayer`,
 *    `enemy_foundry_interceptor`, `husk_rail_car`, `husk_heavy_crawler`
 *  - Sector 4 (Scorched Dune): `enemy_desert_bunker_{closed,half,open}`, `enemy_desert_convoy`,
 *    `enemy_dune_skimmer`, `enemy_mirage_ace`, `enemy_rocket_battery` (+ pod),
 *    `husk_desert_bunker`, `husk_desert_convoy`
 */
import { AIRFRAME, BOSS_S1, ENEMY, FX, GROUND_FX, V03_LIVING } from '../../palette';
import { Px2x, hash2d, type BakeOptions, type BakedSprite2x, type MaterialRamp, type Pt2 } from './px2x';

const E = ENEMY;
const B = BOSS_S1;
const V = V03_LIVING;

// Audited Palette-Law & 4-CVD-safe material ramps
const NAVAL_HULL_RAMP: MaterialRamp = [0x1c2832, 0x2c3d4a, 0x415666, 0x5c7585, 0x829ba8];
const NAVAL_DECK_RAMP: MaterialRamp = [E.slateDeep, E.slateDark, E.slate, E.slateLight, E.slateHi];
const STEEL_RAMP: MaterialRamp = [E.steelDeep, E.steelDark, E.steel, E.steelLight, E.steelHi];
const FOUNDRY_IRON_RAMP: MaterialRamp = [0x1e1d1c, 0x33302d, 0x4b4641, 0x676058, 0x8a8278];
const FOUNDRY_RUST_RAMP: MaterialRamp = [0x3b2416, 0x593620, 0x7c4c2c, 0xa3683e, 0xc78958];
const DESERT_ARMOR_RAMP: MaterialRamp = [0x453822, E.tanDark, E.tan, E.tanLight, E.tanHi];
const DESERT_STONE_RAMP: MaterialRamp = [0x3d3326, 0x564631, 0x6e5b42, 0x8a7456];
const BRASS_RAMP: MaterialRamp = [E.brassDeep, E.brassDark, E.brass, E.brassLight, E.brassHi];
const OLIVE_RAMP: MaterialRamp = [E.oliveDeep, E.oliveDark, E.olive, E.oliveLight, E.oliveHi];
const GLASS_RAMP: MaterialRamp = [E.glass, AIRFRAME.canopy, E.glassHi, AIRFRAME.canopyHi, AIRFRAME.glint];
const CHAR_RAMP: MaterialRamp = [B.charDeep, B.char, B.charLight, E.steelDark, E.steel];
const WAKE_FOAM_RAMP: MaterialRamp = [V.geyserBase, V.geyserMid, V.geyserFoam];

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
// SECTOR 2 — AZURE ARMADA (6 enemies + 2 split turrets + 2 sea wakes + 1 husk)
// ─────────────────────────────────────────────────────────────────────────────

function bakeGunboat(includeNormals: boolean): BakedSprite2x {
  const px = new Px2x(34, 52);
  // Pointed patrol torpedo-boat hull facing DOWN (+Y)
  const hull: Pt2[] = [
    [9, 4],
    [24, 4],
    [28, 18],
    [27, 36],
    [17, 48],
    [6, 36],
    [5, 18],
  ];
  px.shadePoly(hull, NAVAL_HULL_RAMP, { baseHeight: 0.68, specPower: 16, camberX: 0.55, camberY: 0.3 });
  // Inner recessed wooden/steel deck
  const deck: Pt2[] = [
    [11, 7],
    [22, 7],
    [24, 34],
    [17, 43],
    [9, 34],
  ];
  px.shadePoly(deck, NAVAL_DECK_RAMP, { baseHeight: 0.74, specPower: 12, camberX: 0.3, camberY: 0.2 });
  // Armored bridge cabin & glass visor
  px.bevelPlate(11, 14, 12, 13, STEEL_RAMP, 2, 0.86, 18);
  px.bevelPlate(13, 21, 8, 4, GLASS_RAMP, 1, 0.9, 24);
  // Twin torpedo tubes mounted port & starboard
  px.cylinder(7, 15, 3, 14, 'vertical', STEEL_RAMP, 0.78, 18);
  px.cylinder(23, 15, 3, 14, 'vertical', STEEL_RAMP, 0.78, 18);
  // Fore rapid cannon on bow deck
  px.dome(16.5, 33, 4.2, 4.0, NAVAL_HULL_RAMP, 0.88, 18);
  px.cylinder(15.5, 35, 2.5, 8, 'vertical', STEEL_RAMP, 0.84, 20);
  // Stern exhaust louver
  px.rect(12, 8, 9, 4, E.steelDeep, 255, 0.45);
  px.rivet(13, 16, E.rivet, E.steelDeep);
  px.rivet(20, 16, E.rivet, E.steelDeep);
  px.outline(E.outline, 1, false);
  return px.finalize('enemy_gunboat', 'L2_GroundUnits', 0.5, 0.5, 2, includeNormals);
}

function bakeDestroyer(includeNormals: boolean): BakedSprite2x {
  const px = new Px2x(48, 84);
  // Sleek long naval destroyer hull facing DOWN (+Y)
  const hull: Pt2[] = [
    [13, 4],
    [34, 4],
    [41, 18],
    [42, 54],
    [34, 71],
    [24, 81],
    [13, 71],
    [5, 54],
    [6, 18],
  ];
  px.shadePoly(hull, NAVAL_HULL_RAMP, { baseHeight: 0.72, specPower: 16, camberX: 0.58, camberY: 0.25 });
  // Armored main deck planking
  const deck: Pt2[] = [
    [15, 8],
    [32, 8],
    [37, 22],
    [37, 54],
    [24, 75],
    [10, 54],
    [10, 22],
  ];
  px.shadePoly(deck, NAVAL_DECK_RAMP, { baseHeight: 0.78, specPower: 14, camberX: 0.35, camberY: 0.2 });
  // Central pagoda bridge superstructure & twin radar masts
  px.bevelPlate(14, 24, 20, 22, STEEL_RAMP, 2, 0.88, 18);
  px.bevelPlate(17, 29, 14, 11, NAVAL_HULL_RAMP, 2, 0.94, 20);
  px.bevelPlate(19, 36, 10, 3, GLASS_RAMP, 1, 0.96, 26);
  // Twin smokestacks aft of bridge
  px.dome(23.5, 19, 4.5, 4.5, STEEL_RAMP, 0.9, 20);
  px.dome(23.5, 19, 2.5, 2.5, [B.charDeep, B.char, B.charLight], 0.45, 8);
  // Fore & aft turret mounting sockets (main articulated twin turret mounts on fore socket)
  paintTurretPit(px, 23.5, 57, 7.2);
  // Aft fixed secondary twin gun
  px.dome(23.5, 12, 4.8, 4.5, STEEL_RAMP, 0.86, 18);
  px.cylinder(21, 6, 2.2, 6, 'vertical', STEEL_RAMP, 0.8, 18);
  px.cylinder(24.5, 6, 2.2, 6, 'vertical', STEEL_RAMP, 0.8, 18);
  // Deck panel seams & rivets
  px.panelSeam(12, 48, 35, 48, E.slateDeep, E.slateHi);
  px.panelSeam(12, 65, 35, 65, E.slateDeep, E.slateHi);
  for (let y = 26; y <= 62; y += 12) {
    px.rivet(11, y, E.rivet, E.slateDeep);
    px.rivet(35, y, E.rivet, E.slateDeep);
  }
  px.outline(E.outline, 1, false);
  return px.finalize('enemy_destroyer', 'L2_GroundUnits', 0.5, 0.5, 2, includeNormals);
}

function bakeDestroyerTurret(includeNormals: boolean): BakedSprite2x {
  const px = new Px2x(24, 28);
  // Twin naval 5-inch cannon barrels pointing down (+Y)
  px.cylinder(7.5, 12, 3.0, 14, 'vertical', STEEL_RAMP, 0.8, 20);
  px.cylinder(13.5, 12, 3.0, 14, 'vertical', STEEL_RAMP, 0.8, 20);
  px.bevelPlate(6.5, 23, 4.5, 3, STEEL_RAMP, 1, 0.86, 20);
  px.bevelPlate(12.5, 23, 4.5, 3, STEEL_RAMP, 1, 0.86, 20);
  // Angular armored naval turret house
  px.bevelPlate(4, 4, 16, 13, NAVAL_HULL_RAMP, 2, 0.88, 18);
  px.dome(11.5, 9.5, 4.2, 3.8, STEEL_RAMP, 0.94, 22);
  px.rivet(6, 6, E.rivet, E.slateDeep);
  px.rivet(16, 6, E.rivet, E.slateDeep);
  px.outline(E.outline, 1, false);
  return px.finalize('enemy_destroyer_turret', 'L2_GroundUnits', 0.5, 0.36, 2, includeNormals);
}

function bakeSeaConvoy(includeNormals: boolean): BakedSprite2x {
  const px = new Px2x(44, 76);
  // Broad heavy armored ocean supply tanker hull
  const hull: Pt2[] = [
    [10, 4],
    [33, 4],
    [39, 14],
    [39, 58],
    [32, 68],
    [22, 73],
    [11, 68],
    [4, 58],
    [4, 14],
  ];
  px.shadePoly(hull, NAVAL_HULL_RAMP, { baseHeight: 0.68, specPower: 14, camberX: 0.5, camberY: 0.25 });
  // Cargo well deck with brass/tan armored supply containers (reads immediately as high-value convoy!)
  px.bevelPlate(8, 12, 28, 50, NAVAL_DECK_RAMP, 2, 0.72, 12);
  for (const cy of [16, 30, 44]) {
    px.bevelPlate(10, cy, 24, 11, BRASS_RAMP, 2, 0.84, 18);
    px.panelSeam(11, cy + 5, 32, cy + 5, E.brassDeep, E.brassHi);
    px.rivet(12, cy + 2, E.rivet, E.brassDeep);
    px.rivet(30, cy + 2, E.rivet, E.brassDeep);
  }
  // Stern armored bridge house
  px.bevelPlate(12, 6, 20, 9, STEEL_RAMP, 2, 0.9, 18);
  px.bevelPlate(15, 11, 14, 3, GLASS_RAMP, 1, 0.94, 24);
  // Bow crane winch & hazard stripe
  for (let x = 14; x < 30; x += 2) {
    px.rect(x, 60, 1, 3, ((x >> 1) & 1) === 0 ? E.hazard : E.outline, 255, 0.85);
  }
  px.outline(E.outline, 1, false);
  return px.finalize('enemy_sea_convoy', 'L2_GroundUnits', 0.5, 0.5, 2, includeNormals);
}

function bakeTorpedoBomber(includeNormals: boolean): BakedSprite2x {
  const px = new Px2x(48, 40);
  // Broad twin-engine naval torpedo bomber wings (facing DOWN +Y)
  const wings: Pt2[] = [
    [2, 15],
    [16, 11],
    [31, 11],
    [45, 15],
    [44, 24],
    [30, 26],
    [17, 26],
    [3, 24],
  ];
  px.shadePoly(wings, NAVAL_HULL_RAMP, { baseHeight: 0.74, specPower: 16, camberX: 0.45, camberY: 0.45 });
  // Tailplane & twin tail booms
  px.bevelPlate(13, 3, 22, 6, NAVAL_HULL_RAMP, 1, 0.72, 14);
  // Central fuselage & torpedo belly pod
  px.cylinder(19, 6, 10, 30, 'vertical', NAVAL_DECK_RAMP, 0.84, 18);
  px.bevelPlate(20, 28, 8, 9, STEEL_RAMP, 1, 0.88, 22);
  // Twin wing-mounted engine nacelles with spinning props
  for (const ex of [11, 31]) {
    px.cylinder(ex, 13, 6, 15, 'vertical', STEEL_RAMP, 0.86, 20);
    px.rect(ex - 2, 28, 10, 2, AIRFRAME.prop, 180, 0.75);
  }
  // Greenhouse bomber canopy + naval yellow wing ID bands
  px.dome(23.5, 22, 3.6, 5.2, GLASS_RAMP, 0.94, 26);
  px.rect(6, 16, 4, 7, E.hazard, 255, 0.8);
  px.rect(38, 16, 4, 7, E.hazard, 255, 0.8);
  px.outline(E.outline, 1, false);
  return px.finalize('enemy_torpedo_bomber', 'L3_AirUnits', 0.5, 0.5, 2, includeNormals);
}

function bakeCoastalBattery(includeNormals: boolean): BakedSprite2x {
  const px = new Px2x(42, 42);
  const c = 20.5;
  // Heavy hexagonal sea-fort armored casemate base
  const hexPoly: Pt2[] = [
    [12, 3],
    [29, 3],
    [38, 14],
    [38, 27],
    [29, 38],
    [12, 38],
    [3, 27],
    [3, 14],
  ];
  px.shadePoly(hexPoly, NAVAL_DECK_RAMP, { baseHeight: 0.74, specPower: 14, camberX: 0.42, camberY: 0.42 });
  // Armored blast glacis rings & rivets
  paintTurretPit(px, c, c, 10.5);
  for (const [rx, ry] of [
    [11, 7],
    [29, 7],
    [7, 20],
    [33, 20],
    [11, 33],
    [29, 33],
  ] as const) {
    px.rivet(rx, ry, E.rivet, E.slateDeep);
  }
  // Radar rangefinder blister on rear parapet
  px.bevelPlate(16, 4, 10, 4, STEEL_RAMP, 1, 0.84, 18);
  px.outline(E.outline, 1, false);
  return px.finalize('enemy_coastal_battery', 'L2_GroundUnits', 0.5, 0.5, 2, includeNormals);
}

function bakeCoastalBatteryGun(includeNormals: boolean): BakedSprite2x {
  const px = new Px2x(26, 32);
  // Heavy twin coastal-defense naval barrels pointing down (+Y)
  px.cylinder(7.5, 13, 4.0, 17, 'vertical', STEEL_RAMP, 0.8, 22);
  px.cylinder(14.5, 13, 4.0, 17, 'vertical', STEEL_RAMP, 0.8, 22);
  px.bevelPlate(6.5, 27, 5.5, 3, STEEL_RAMP, 1, 0.86, 22);
  px.bevelPlate(13.5, 27, 5.5, 3, STEEL_RAMP, 1, 0.86, 22);
  // Domed armored barbette turret hood
  px.dome(12.5, 11.5, 9.5, 8.8, NAVAL_HULL_RAMP, 0.9, 22);
  px.bevelPlate(8, 7, 10, 4, STEEL_RAMP, 1, 0.94, 18);
  px.rivet(6, 12, E.rivet, E.slateDeep);
  px.rivet(18, 12, E.rivet, E.slateDeep);
  px.outline(E.outline, 1, false);
  return px.finalize('enemy_coastal_battery_gun', 'L2_GroundUnits', 0.5, 0.36, 2, includeNormals);
}

function bakeCarrierAce(includeNormals: boolean): BakedSprite2x {
  const px = new Px2x(40, 38);
  // Aggressive forward-swept gull-wing carrier ace interceptor facing DOWN (+Y)
  const wings: Pt2[] = [
    [2, 19],
    [13, 12],
    [26, 12],
    [37, 19],
    [34, 25],
    [24, 21],
    [15, 21],
    [5, 25],
  ];
  px.shadePoly(wings, NAVAL_HULL_RAMP, { baseHeight: 0.76, specPower: 20, camberX: 0.5, camberY: 0.5 });
  // Sharp naval crimson-rust ace racing stripes on wings (Palette-Law safe warm rust/orange-red!)
  px.rect(7, 16, 4, 6, E.blimpRed, 255, 0.82);
  px.rect(29, 16, 4, 6, E.blimpRed, 255, 0.82);
  // Pointed fuselage needle + twin tailfins
  const fuse: Pt2[] = [
    [16, 4],
    [23, 4],
    [25, 24],
    [20, 36],
    [14, 24],
  ];
  px.shadePoly(fuse, STEEL_RAMP, { baseHeight: 0.86, specPower: 22, camberX: 0.65, camberY: 0.25 });
  px.bevelPlate(12, 3, 16, 4, NAVAL_HULL_RAMP, 1, 0.78, 16);
  // Crisp bubble cockpit canopy
  px.dome(19.5, 19, 3.0, 5.2, GLASS_RAMP, 0.95, 28);
  px.outline(E.outline, 1, false);
  return px.finalize('enemy_carrier_ace', 'L3_AirUnits', 0.5, 0.5, 2, includeNormals);
}

function bakeSeaWake(frame: 0 | 1, includeNormals: boolean): BakedSprite2x {
  const px = new Px2x(44, 20);
  const cx = 21.5;
  const phase = frame * 3;
  // Twin V-shaped foam wake chevrons trailing behind sea vessels
  for (let y = 0; y < 20; y++) {
    const spread = 5 + y * 0.82;
    for (let x = 0; x < 44; x++) {
      const dx = Math.abs(x - cx);
      const distToArm = Math.abs(dx - spread);
      const wave = Math.sin((y + phase) * 0.75 + dx * 0.35);
      if (distToArm < 2.6) {
        const t = 1 - distToArm / 2.6;
        const alpha = Math.round(t * (1 - y / 22) * (175 + wave * 35));
        if (alpha > 20) {
          const hex = distToArm < 1.1 ? WAKE_FOAM_RAMP[2]! : distToArm < 1.9 ? WAKE_FOAM_RAMP[1]! : WAKE_FOAM_RAMP[0]!;
          px.set(x, y, hex, alpha, 0.25);
        }
      } else if (dx < spread - 2 && ((y + phase) % 6) < 2 && hash2d(x, y, 210 + frame) > 0.68) {
        px.set(x, y, WAKE_FOAM_RAMP[0]!, Math.round((1 - y / 21) * 110), 0.2);
      }
    }
  }
  return px.finalize(`fx_sea_wake_${frame}`, 'L1_GroundFX', 0.5, 0.85, 2, includeNormals);
}

function bakeHuskCoastalBattery(includeNormals: boolean): BakedSprite2x {
  const px = new Px2x(42, 42);
  const hexPoly: Pt2[] = [
    [12, 4],
    [29, 4],
    [37, 14],
    [37, 27],
    [29, 37],
    [12, 37],
    [4, 27],
    [4, 14],
  ];
  px.shadePoly(hexPoly, CHAR_RAMP, { baseHeight: 0.55, specPower: 8, camberX: 0.35, camberY: 0.35 });
  paintCharredCraterCore(px, 20.5, 20.5, 13, 211);
  px.line(10, 14, 26, 24, E.steel, 255, 2);
  px.line(29, 12, 16, 29, E.steelDark, 255, 2);
  px.outline(E.outline, 1, false);
  return px.finalize('husk_coastal_battery', 'L1_GroundFX', 0.5, 0.5, 2, includeNormals);
}

// ─────────────────────────────────────────────────────────────────────────────
// SECTOR 3 — FOUNDRY RAIL CORRIDOR (6 enemies + 3 split turrets + 2 husks)
// ─────────────────────────────────────────────────────────────────────────────

function bakeRailLocomotive(includeNormals: boolean): BakedSprite2x {
  const px = new Px2x(34, 64);
  // Heavy armored foundry war-train locomotive facing DOWN (+Y)
  px.bevelPlate(4, 3, 26, 56, FOUNDRY_IRON_RAMP, 3, 0.78, 16);
  // Cylindrical pressurized steam boiler
  px.cylinder(8, 22, 18, 28, 'vertical', STEEL_RAMP, 0.88, 22);
  // Boiler brass girth bands & steam dome
  px.bevelPlate(8, 27, 18, 3, BRASS_RAMP, 1, 0.92, 22);
  px.bevelPlate(8, 39, 18, 3, BRASS_RAMP, 1, 0.92, 22);
  px.dome(16.5, 34, 4.5, 4.5, FOUNDRY_RUST_RAMP, 0.94, 20);
  // Forward smokestack & riveted cowcatcher plow
  px.dome(16.5, 47, 4.2, 4.2, STEEL_RAMP, 0.92, 22);
  px.dome(16.5, 47, 2.2, 2.2, [B.charDeep, B.char], 0.4, 8);
  const plow: Pt2[] = [
    [4, 54],
    [29, 54],
    [25, 62],
    [8, 62],
  ];
  px.shadePoly(plow, FOUNDRY_RUST_RAMP, { baseHeight: 0.72, specPower: 18, camberX: 0.5, camberY: 0.4 });
  // Armored engineer cab at rear with glowing firebox slit
  px.bevelPlate(5, 5, 24, 16, FOUNDRY_RUST_RAMP, 2, 0.86, 16);
  px.rect(9, 16, 16, 3, B.coreDark, 255, 0.88);
  px.rect(12, 17, 10, 1, B.coreLight, 255, 0.92);
  // Hazard nose stripes
  for (let x = 8; x < 26; x += 2) {
    px.rect(x, 54, 1, 3, ((x >> 1) & 1) === 0 ? E.hazard : E.outline, 255, 0.86);
  }
  px.outline(E.outline, 1, false);
  return px.finalize('enemy_rail_locomotive', 'L2_GroundUnits', 0.5, 0.5, 2, includeNormals);
}

function bakeRailFlakCar(includeNormals: boolean): BakedSprite2x {
  const px = new Px2x(32, 54);
  // Armored rail flatcar with high blast walls & central AA gun pit
  px.bevelPlate(3, 3, 26, 48, FOUNDRY_IRON_RAMP, 2, 0.74, 14);
  // Side armored ammo lockers
  px.bevelPlate(4, 6, 4, 42, FOUNDRY_RUST_RAMP, 1, 0.84, 14);
  px.bevelPlate(24, 6, 4, 42, FOUNDRY_RUST_RAMP, 1, 0.84, 14);
  // Coupler bumpers at fore/aft ends
  px.bevelPlate(10, 1, 12, 3, STEEL_RAMP, 1, 0.8, 16);
  px.bevelPlate(10, 50, 12, 3, STEEL_RAMP, 1, 0.8, 16);
  paintTurretPit(px, 15.5, 26.5, 7.6);
  px.rivet(6, 8, E.rivet, E.steelDeep);
  px.rivet(25, 8, E.rivet, E.steelDeep);
  px.rivet(6, 44, E.rivet, E.steelDeep);
  px.rivet(25, 44, E.rivet, E.steelDeep);
  px.outline(E.outline, 1, false);
  return px.finalize('enemy_rail_flak_car', 'L2_GroundUnits', 0.5, 0.5, 2, includeNormals);
}

function bakeRailFlakTurret(includeNormals: boolean): BakedSprite2x {
  const px = new Px2x(24, 28);
  // Quad-feel heavy twin flak cannons pointing down (+Y)
  for (const bx of [6.5, 14.0]) {
    px.cylinder(bx, 11, 3.2, 15, 'vertical', STEEL_RAMP, 0.8, 20);
    px.bevelPlate(bx - 0.5, 23, 4.2, 3, FOUNDRY_RUST_RAMP, 1, 0.86, 20);
  }
  px.bevelPlate(5, 6, 14, 11, FOUNDRY_RUST_RAMP, 2, 0.86, 16);
  px.dome(11.5, 10.5, 4.5, 4.2, STEEL_RAMP, 0.92, 22);
  px.outline(E.outline, 1, false);
  return px.finalize('enemy_rail_flak_turret', 'L2_GroundUnits', 0.5, 0.4, 2, includeNormals);
}

function bakeRailCannonCar(includeNormals: boolean): BakedSprite2x {
  const px = new Px2x(32, 58);
  // Reinforced heavy siege railgun carriage
  px.bevelPlate(3, 3, 26, 52, FOUNDRY_IRON_RAMP, 3, 0.78, 16);
  // Heavy longitudinal hydraulic recoil rails
  px.bevelPlate(6, 8, 4, 42, STEEL_RAMP, 1, 0.86, 18);
  px.bevelPlate(22, 8, 4, 42, STEEL_RAMP, 1, 0.86, 18);
  // Couplers & hazard end bumpers
  px.bevelPlate(9, 1, 14, 3, STEEL_RAMP, 1, 0.82, 18);
  px.bevelPlate(9, 54, 14, 3, STEEL_RAMP, 1, 0.82, 18);
  for (let x = 7; x < 25; x += 2) {
    px.rect(x, 51, 1, 2, ((x >> 1) & 1) === 0 ? E.hazard : E.outline, 255, 0.86);
  }
  paintTurretPit(px, 15.5, 29, 8.2);
  px.outline(E.outline, 1, false);
  return px.finalize('enemy_rail_cannon_car', 'L2_GroundUnits', 0.5, 0.5, 2, includeNormals);
}

function bakeRailCannonTurret(includeNormals: boolean): BakedSprite2x {
  const px = new Px2x(26, 34);
  // Long electromagnetic railgun barrel with brass coils pointing down (+Y)
  px.cylinder(10, 12, 6, 20, 'vertical', STEEL_RAMP, 0.84, 24);
  for (const cy of [17, 22, 27]) {
    px.bevelPlate(9, cy, 8, 2, BRASS_RAMP, 1, 0.9, 22);
  }
  px.bevelPlate(5, 4, 16, 14, FOUNDRY_IRON_RAMP, 2, 0.88, 18);
  px.bevelPlate(7, 6, 12, 9, FOUNDRY_RUST_RAMP, 1, 0.92, 16);
  px.outline(E.outline, 1, false);
  return px.finalize('enemy_rail_cannon_turret', 'L2_GroundUnits', 0.5, 0.35, 2, includeNormals);
}

function bakeHeavyCrawler(includeNormals: boolean): BakedSprite2x {
  const px = new Px2x(48, 54);
  // Industrial armored foundry crawler with extra-wide ribbed iron tracks
  for (const tx of [2, 36]) {
    px.bevelPlate(tx, 3, 10, 48, [E.tread, E.treadLight, E.steelDark, E.steel], 1, 0.55, 10);
    for (let y = 5; y < 49; y += 5) {
      px.rect(tx + 1, y, 8, 2, E.steelLight, 255, 0.65);
    }
  }
  // Sloped foundry iron armored carapace
  px.bevelPlate(11, 4, 26, 46, FOUNDRY_IRON_RAMP, 3, 0.8, 16);
  px.bevelPlate(13, 6, 22, 10, FOUNDRY_RUST_RAMP, 2, 0.84, 14);
  // Heavy industrial ram bumper
  px.bevelPlate(9, 46, 30, 6, STEEL_RAMP, 2, 0.84, 20);
  for (let x = 13; x < 35; x += 2) {
    px.rect(x, 47, 1, 3, ((x >> 1) & 1) === 0 ? E.hazard : E.outline, 255, 0.86);
  }
  paintTurretPit(px, 23.5, 28, 8.8);
  px.outline(E.outline, 1, false);
  return px.finalize('enemy_heavy_crawler', 'L2_GroundUnits', 0.5, 0.5, 2, includeNormals);
}

function bakeHeavyCrawlerTurret(includeNormals: boolean): BakedSprite2x {
  const px = new Px2x(30, 36);
  // Heavy foundry siege mortar / twin cannon barrels
  px.cylinder(9.5, 16, 4.2, 16, 'vertical', STEEL_RAMP, 0.8, 20);
  px.cylinder(16.0, 16, 4.2, 16, 'vertical', STEEL_RAMP, 0.8, 20);
  px.bevelPlate(8.5, 29, 12.5, 4, FOUNDRY_RUST_RAMP, 1, 0.86, 20);
  px.bevelPlate(5, 4, 20, 17, FOUNDRY_RUST_RAMP, 3, 0.88, 18);
  px.dome(14.5, 11.5, 6.2, 5.6, FOUNDRY_IRON_RAMP, 0.94, 22);
  px.rivet(7, 6, E.rivet, E.steelDeep);
  px.rivet(22, 6, E.rivet, E.steelDeep);
  px.outline(E.outline, 1, false);
  return px.finalize('enemy_heavy_crawler_turret', 'L2_GroundUnits', 0.5, 0.38, 2, includeNormals);
}

function bakeSlagMinelayer(includeNormals: boolean): BakedSprite2x {
  const px = new Px2x(44, 44);
  // Broad heavy industrial minelayer hex-frame with ventral mine rack & dual exhaust vents
  const body: Pt2[] = [
    [13, 4],
    [30, 4],
    [40, 15],
    [40, 29],
    [30, 39],
    [13, 39],
    [3, 29],
    [3, 15],
  ];
  px.shadePoly(body, FOUNDRY_IRON_RAMP, { baseHeight: 0.78, specPower: 16, camberX: 0.5, camberY: 0.45 });
  // Armored mine-chute bay & hazard framing
  px.bevelPlate(11, 10, 22, 24, FOUNDRY_RUST_RAMP, 2, 0.84, 16);
  px.rect(14, 14, 16, 16, E.steelDeep, 255, 0.35);
  // Loaded central spiky mine visible inside bay
  px.dome(21.5, 21.5, 5.5, 5.5, STEEL_RAMP, 0.9, 22);
  px.dome(21.5, 21.5, 2.4, 2.4, [B.coreDark, B.core, B.coreLight], 0.95, 20);
  // Side thruster pods
  px.bevelPlate(4, 15, 6, 14, STEEL_RAMP, 1, 0.86, 18);
  px.bevelPlate(34, 15, 6, 14, STEEL_RAMP, 1, 0.86, 18);
  for (let x = 14; x < 30; x += 2) {
    px.rect(x, 34, 1, 3, ((x >> 1) & 1) === 0 ? E.hazard : E.outline, 255, 0.88);
  }
  px.outline(E.outline, 1, false);
  return px.finalize('enemy_slag_minelayer', 'L3_AirUnits', 0.5, 0.5, 2, includeNormals);
}

function bakeFoundryInterceptor(includeNormals: boolean): BakedSprite2x {
  const px = new Px2x(38, 38);
  // Twin-boom industrial foundry strike fighter facing DOWN (+Y)
  const wings: Pt2[] = [
    [2, 14],
    [35, 14],
    [33, 24],
    [4, 24],
  ];
  px.shadePoly(wings, FOUNDRY_IRON_RAMP, { baseHeight: 0.76, specPower: 18, camberX: 0.45, camberY: 0.4 });
  // Twin armored tail booms
  px.bevelPlate(7, 4, 5, 28, FOUNDRY_RUST_RAMP, 1, 0.84, 18);
  px.bevelPlate(26, 4, 5, 28, FOUNDRY_RUST_RAMP, 1, 0.84, 18);
  px.bevelPlate(8, 4, 22, 4, STEEL_RAMP, 1, 0.8, 16);
  // Central nose gunpod & cockpit
  px.cylinder(15, 11, 8, 24, 'vertical', STEEL_RAMP, 0.88, 22);
  px.dome(18.5, 20, 3.2, 4.8, GLASS_RAMP, 0.95, 26);
  // Hazard tips
  px.rect(3, 16, 3, 6, E.hazard, 255, 0.84);
  px.rect(32, 16, 3, 6, E.hazard, 255, 0.84);
  px.outline(E.outline, 1, false);
  return px.finalize('enemy_foundry_interceptor', 'L3_AirUnits', 0.5, 0.5, 2, includeNormals);
}

function bakeHuskRailCar(includeNormals: boolean): BakedSprite2x {
  const px = new Px2x(34, 58);
  px.bevelPlate(4, 4, 26, 50, CHAR_RAMP, 2, 0.55, 8);
  paintCharredCraterCore(px, 16.5, 29, 13, 311);
  px.line(8, 14, 25, 26, E.steel, 255, 2);
  px.line(24, 34, 9, 46, E.steelDark, 255, 2);
  px.outline(E.outline, 1, false);
  return px.finalize('husk_rail_car', 'L1_GroundFX', 0.5, 0.5, 2, includeNormals);
}

function bakeHuskHeavyCrawler(includeNormals: boolean): BakedSprite2x {
  const px = new Px2x(48, 54);
  px.bevelPlate(3, 5, 9, 44, CHAR_RAMP, 1, 0.45, 6);
  px.bevelPlate(36, 5, 9, 44, CHAR_RAMP, 1, 0.45, 6);
  px.bevelPlate(12, 6, 24, 42, CHAR_RAMP, 2, 0.58, 8);
  paintCharredCraterCore(px, 23.5, 27, 14, 312);
  px.line(12, 18, 34, 33, E.steel, 255, 2);
  px.outline(E.outline, 1, false);
  return px.finalize('husk_heavy_crawler', 'L1_GroundFX', 0.5, 0.5, 2, includeNormals);
}

// ─────────────────────────────────────────────────────────────────────────────
// SECTOR 4 — SCORCHED DUNE BASTION (5 enemies + 3 shutter poses + 1 pod + 2 husks)
// ─────────────────────────────────────────────────────────────────────────────

function bakeDesertShutterBunker(state: 'closed' | 'half' | 'open', includeNormals: boolean): BakedSprite2x {
  const px = new Px2x(44, 44);
  const c = 21.5;
  // Desert sandstone earthen berm & camouflaged octagon pillbox
  for (let k = 0; k < 14; k++) {
    const ang = (k / 14) * Math.PI * 2;
    px.dome(c + Math.cos(ang) * 17.5, c + Math.sin(ang) * 17.5, 4.4, 3.8, DESERT_STONE_RAMP, 0.5, 8);
  }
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
  px.shadePoly(oct, DESERT_ARMOR_RAMP, { baseHeight: 0.74, specPower: 12, camberX: 0.45, camberY: 0.45 });
  px.bevelPlate(11, 11, 22, 22, STEEL_RAMP, 2, 0.8, 16);
  px.rect(13, 13, 18, 18, E.muzzle, 255, 0.2);

  if (state === 'closed') {
    // Heavily armored sandstone-camo blast doors sealed shut (invulnerable visual tell!)
    px.bevelPlate(13, 13, 9, 18, DESERT_ARMOR_RAMP, 2, 0.88, 16);
    px.bevelPlate(22, 13, 9, 18, DESERT_ARMOR_RAMP, 2, 0.88, 16);
    px.line(21, 13, 21, 30, E.outline, 255, 1);
    px.line(22, 13, 22, 30, E.tanHi, 255, 1);
    for (let x = 17; x <= 26; x += 2) {
      px.rect(x, 20, 1, 3, E.hazard, 255, 0.9);
    }
    px.rivet(15, 15, E.rivet, E.tanDark);
    px.rivet(27, 15, E.rivet, E.tanDark);
  } else if (state === 'half') {
    px.dome(c, c, 5.4, 5.4, BRASS_RAMP, 0.65, 18);
    px.cylinder(19.5, 22, 4.5, 10, 'vertical', STEEL_RAMP, 0.75, 18);
    px.bevelPlate(13, 13, 5, 18, DESERT_ARMOR_RAMP, 1, 0.86, 16);
    px.bevelPlate(26, 13, 5, 18, DESERT_ARMOR_RAMP, 1, 0.86, 16);
    px.rect(17, 14, 1, 16, E.hazard, 255, 0.88);
    px.rect(26, 14, 1, 16, E.hazard, 255, 0.88);
  } else {
    // Fully deployed heavy twin desert battery + bright red firing sensor!
    px.bevelPlate(13, 13, 3, 18, DESERT_ARMOR_RAMP, 1, 0.86, 14);
    px.bevelPlate(28, 13, 3, 18, DESERT_ARMOR_RAMP, 1, 0.86, 14);
    px.dome(c, c, 6.4, 6.4, BRASS_RAMP, 0.86, 22);
    px.cylinder(17.5, 22, 3.2, 17, 'vertical', STEEL_RAMP, 0.86, 22);
    px.cylinder(22.5, 22, 3.2, 17, 'vertical', STEEL_RAMP, 0.86, 22);
    px.set(21, 19, E.warnRed, 255, 0.92);
    px.setEmissive(21, 19, E.warnRed, 190);
  }
  px.outline(E.outline, 1, false);
  return px.finalize(`enemy_desert_bunker_${state}`, 'L2_GroundUnits', 0.5, 0.5, 2, includeNormals);
}

function bakeDesertConvoy(includeNormals: boolean): BakedSprite2x {
  const px = new Px2x(42, 68);
  // Heavy desert armored halftrack supply carrier facing DOWN (+Y)
  // Rear tracks + front armored desert wheels
  px.bevelPlate(3, 6, 7, 30, [E.tread, E.treadLight, E.steelDark], 1, 0.5, 8);
  px.bevelPlate(32, 6, 7, 30, [E.tread, E.treadLight, E.steelDark], 1, 0.5, 8);
  px.bevelPlate(4, 44, 6, 14, [E.tread, E.treadLight, E.steelDark], 1, 0.55, 10);
  px.bevelPlate(32, 44, 6, 14, [E.tread, E.treadLight, E.steelDark], 1, 0.55, 10);
  // Armored desert hull
  px.bevelPlate(9, 4, 24, 58, DESERT_ARMOR_RAMP, 3, 0.78, 14);
  // Ribbed canvas / brass armored cargo bed at rear
  px.bevelPlate(11, 7, 20, 32, BRASS_RAMP, 2, 0.86, 18);
  for (let y = 12; y <= 34; y += 6) {
    px.panelSeam(12, y, 29, y, E.brassDeep, E.brassHi);
  }
  // Armored cab & visor windshield
  px.bevelPlate(11, 42, 20, 14, DESERT_ARMOR_RAMP, 2, 0.88, 16);
  px.bevelPlate(14, 50, 14, 4, GLASS_RAMP, 1, 0.94, 24);
  // Bullbar bumper & headlights
  px.bevelPlate(8, 60, 26, 4, STEEL_RAMP, 1, 0.84, 18);
  px.rect(12, 58, 3, 2, FX.flashCream, 255, 0.9);
  px.rect(27, 58, 3, 2, FX.flashCream, 255, 0.9);
  px.outline(E.outline, 1, false);
  return px.finalize('enemy_desert_convoy', 'L2_GroundUnits', 0.5, 0.5, 2, includeNormals);
}

function bakeDuneSkimmer(includeNormals: boolean): BakedSprite2x {
  const px = new Px2x(36, 36);
  // Sleek arrowhead desert skimmer craft with dual intake nacelles facing DOWN (+Y)
  const hull: Pt2[] = [
    [9, 5],
    [26, 5],
    [33, 18],
    [26, 28],
    [18, 34],
    [9, 28],
    [2, 18],
  ];
  px.shadePoly(hull, DESERT_ARMOR_RAMP, { baseHeight: 0.76, specPower: 18, camberX: 0.55, camberY: 0.45 });
  // Twin side hover-duct fans
  px.dome(8.5, 17, 4.5, 5.5, STEEL_RAMP, 0.84, 20);
  px.dome(27.0, 17, 4.5, 5.5, STEEL_RAMP, 0.84, 20);
  // Central brass spine & cockpit canopy
  px.bevelPlate(14, 8, 8, 22, BRASS_RAMP, 2, 0.88, 20);
  px.dome(17.5, 20, 3.2, 4.8, GLASS_RAMP, 0.95, 26);
  px.outline(E.outline, 1, false);
  return px.finalize('enemy_dune_skimmer', 'L3_AirUnits', 0.5, 0.5, 2, includeNormals);
}

function bakeMirageAce(includeNormals: boolean): BakedSprite2x {
  const px = new Px2x(40, 38);
  // Razor-sharp desert delta-wing Mirage Ace fighter facing DOWN (+Y)
  const delta: Pt2[] = [
    [19, 36],
    [37, 13],
    [33, 7],
    [24, 10],
    [19, 4],
    [14, 10],
    [5, 7],
    [2, 13],
  ];
  px.shadePoly(delta, DESERT_ARMOR_RAMP, { baseHeight: 0.78, specPower: 20, camberX: 0.55, camberY: 0.4 });
  // Twin canards & olive camo flank panels
  px.bevelPlate(9, 12, 6, 8, OLIVE_RAMP, 1, 0.82, 16);
  px.bevelPlate(25, 12, 6, 8, OLIVE_RAMP, 1, 0.82, 16);
  // Central metallic spine + bronze ace stripe + canopy
  px.cylinder(16, 6, 8, 28, 'vertical', STEEL_RAMP, 0.88, 22);
  px.rect(18, 25, 4, 7, E.blimpRed, 255, 0.86);
  px.dome(19.5, 19, 3.0, 5.4, GLASS_RAMP, 0.96, 28);
  px.outline(E.outline, 1, false);
  return px.finalize('enemy_mirage_ace', 'L3_AirUnits', 0.5, 0.5, 2, includeNormals);
}

function bakeRocketBattery(includeNormals: boolean): BakedSprite2x {
  const px = new Px2x(42, 42);
  // Reinforced desert octagon concrete pad for Sandstorm Rocket Battery
  const oct: Pt2[] = [
    [11, 3],
    [30, 3],
    [38, 11],
    [38, 30],
    [30, 38],
    [11, 38],
    [3, 30],
    [3, 11],
  ];
  px.shadePoly(oct, DESERT_STONE_RAMP, { baseHeight: 0.72, specPower: 10, camberX: 0.4, camberY: 0.4 });
  paintTurretPit(px, 20.5, 20.5, 10.5);
  // Corner blast deflectors & hazard markings
  for (const [rx, ry] of [
    [10, 7],
    [30, 7],
    [10, 33],
    [30, 33],
  ] as const) {
    px.rivet(rx, ry, E.rivet, E.tanDark);
  }
  px.outline(E.outline, 1, false);
  return px.finalize('enemy_rocket_battery', 'L2_GroundUnits', 0.5, 0.5, 2, includeNormals);
}

function bakeRocketBatteryPod(includeNormals: boolean): BakedSprite2x {
  const px = new Px2x(28, 30);
  // Heavy 6-tube Sandstorm Rocket Launcher pod pointing down (+Y)
  px.bevelPlate(3, 3, 22, 22, DESERT_ARMOR_RAMP, 2, 0.86, 18);
  px.rect(6, 6, 16, 16, E.steelDeep, 255, 0.4);
  for (let row = 0; row < 2; row++) {
    for (let col = 0; col < 3; col++) {
      const tx = 9 + col * 5;
      const ty = 10 + row * 7;
      px.dome(tx, ty, 2.3, 2.3, STEEL_RAMP, 0.88, 20);
      px.set(tx, ty, E.warnRed, 255, 0.9);
    }
  }
  // Forward exhaust blast hood
  px.bevelPlate(5, 24, 18, 4, STEEL_RAMP, 1, 0.88, 20);
  px.outline(E.outline, 1, false);
  return px.finalize('enemy_rocket_battery_pod', 'L2_GroundUnits', 0.5, 0.45, 2, includeNormals);
}

function bakeHuskDesertBunker(includeNormals: boolean): BakedSprite2x {
  const px = new Px2x(44, 44);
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
  px.shadePoly(oct, CHAR_RAMP, { baseHeight: 0.55, specPower: 8, camberX: 0.35, camberY: 0.35 });
  paintCharredCraterCore(px, 21.5, 21.5, 13, 411);
  px.line(12, 14, 29, 28, E.steel, 255, 2);
  px.outline(E.outline, 1, false);
  return px.finalize('husk_desert_bunker', 'L1_GroundFX', 0.5, 0.5, 2, includeNormals);
}

function bakeHuskDesertConvoy(includeNormals: boolean): BakedSprite2x {
  const px = new Px2x(42, 68);
  px.bevelPlate(8, 6, 26, 56, CHAR_RAMP, 2, 0.55, 8);
  paintCharredCraterCore(px, 20.5, 34, 14, 412);
  px.line(10, 16, 30, 34, E.steel, 255, 2);
  px.line(29, 44, 12, 56, E.steelDark, 255, 2);
  px.outline(E.outline, 1, false);
  return px.finalize('husk_desert_convoy', 'L1_GroundFX', 0.5, 0.5, 2, includeNormals);
}

// ─────────────────────────────────────────────────────────────────────────────
// Public Per-Sector Sub-Bakers
// ─────────────────────────────────────────────────────────────────────────────

export function bakeSector2Enemies2x(opts?: BakeOptions): Map<string, BakedSprite2x> {
  const includeNormals = opts?.includeNormals !== false;
  const sprites: BakedSprite2x[] = [
    bakeGunboat(includeNormals),
    bakeDestroyer(includeNormals),
    bakeDestroyerTurret(includeNormals),
    bakeSeaConvoy(includeNormals),
    bakeTorpedoBomber(includeNormals),
    bakeCoastalBattery(includeNormals),
    bakeCoastalBatteryGun(includeNormals),
    bakeCarrierAce(includeNormals),
    bakeSeaWake(0, includeNormals),
    bakeSeaWake(1, includeNormals),
    bakeHuskCoastalBattery(includeNormals),
  ];
  const out = new Map<string, BakedSprite2x>();
  for (const s of sprites) out.set(s.id, s);
  return out;
}

export function bakeSector3Enemies2x(opts?: BakeOptions): Map<string, BakedSprite2x> {
  const includeNormals = opts?.includeNormals !== false;
  const sprites: BakedSprite2x[] = [
    bakeRailLocomotive(includeNormals),
    bakeRailFlakCar(includeNormals),
    bakeRailFlakTurret(includeNormals),
    bakeRailCannonCar(includeNormals),
    bakeRailCannonTurret(includeNormals),
    bakeHeavyCrawler(includeNormals),
    bakeHeavyCrawlerTurret(includeNormals),
    bakeSlagMinelayer(includeNormals),
    bakeFoundryInterceptor(includeNormals),
    bakeHuskRailCar(includeNormals),
    bakeHuskHeavyCrawler(includeNormals),
  ];
  const out = new Map<string, BakedSprite2x>();
  for (const s of sprites) out.set(s.id, s);
  return out;
}

export function bakeSector4Enemies2x(opts?: BakeOptions): Map<string, BakedSprite2x> {
  const includeNormals = opts?.includeNormals !== false;
  const sprites: BakedSprite2x[] = [
    bakeDesertShutterBunker('closed', includeNormals),
    bakeDesertShutterBunker('half', includeNormals),
    bakeDesertShutterBunker('open', includeNormals),
    bakeDesertConvoy(includeNormals),
    bakeDuneSkimmer(includeNormals),
    bakeMirageAce(includeNormals),
    bakeRocketBattery(includeNormals),
    bakeRocketBatteryPod(includeNormals),
    bakeHuskDesertBunker(includeNormals),
    bakeHuskDesertConvoy(includeNormals),
  ];
  const out = new Map<string, BakedSprite2x>();
  for (const s of sprites) out.set(s.id, s);
  return out;
}
