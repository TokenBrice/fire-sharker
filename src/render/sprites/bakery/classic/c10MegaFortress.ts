import { POWER, WEAPON } from '../../../palette';
import { Px2x, type BakedSprite2x, type MaterialRamp, type Pt2 } from '../px2x';
import {
  AMBER_CORE_RAMP,
  B,
  C10_CRIMSON_RAMP,
  C10_GUNMETAL_RAMP,
  C10_QUAD_GLOW_RAMP,
  C3_EMERALD_RAMP,
  C4_BRONZE_RAMP,
  E,
  EMERALD_CORE_RAMP,
  STEEL_RAMP,
  bakeCoreSet,
  bakeGenericScar,
  bakeGenericSplitHulk,
  bakeGenericTurretWreck,
  paintSocketWell,
} from './shared';

export const CLASSIC_C10_BOSS_SPRITE_IDS = [
  'boss_c10_hull',
  'boss_c10_hulk_split',
  'boss_c10_thruster_0',
  'boss_c10_thruster_1',
  'boss_c10_hull_scar_1',
  'boss_c10_hull_scar_2',
  'boss_c10_hull_scar_3',
  'boss_c10_quad',
  'boss_c10_bastion_f',
  'boss_c10_bastion_r',
  'boss_c10_turret_wreck',
  'boss_c10_turret_wreck_1',
  'boss_c10_core_bay',
  'boss_c10_shutter_left',
  'boss_c10_shutter_right',
  'boss_c10_core_locked',
  'boss_c10_core_exposed',
] as const;

// ─────────────────────────────────────────────────────────────────────────────
// Stage 10 Final Boss: `boss_c10_mega_fortress` — Towering Gothic-Industrial Citadel (324×384 2× / 162×192 logical)
// Ground-truth: `boss_s10.png` — a monumental vertical fortress filling the upper two-thirds of the screen:
// chamfered octagonal crown, double-walled buttress wings, twin full-height crimson coil columns, the
// spinning 4-nozzle Quad-Rotor shaft up top and the blazing orange-framed reactor heart below it.
//
// Sockets (2× px, hull centre = (162, 192)):
//   quad (162, 120)  = logical (0, -36)      core (162, 264) = logical (0, +36)
//   rl/rr (46|278, 84) = logical (±58, -54)  fl/fr (46|278, 316) = logical (±58, +62)
//
// Silhouette budget: hull 324×384 + hulk 176×220 share shelf 0 of the 512×512 sector silhouette page
// (326 + 178 = 504 <= 512); everything else fits on the 78 px + 40 px shelves beneath it.
// ─────────────────────────────────────────────────────────────────────────────

const HULL_W = 324;
const HULL_H = 384;
const CX = 162;
const QUAD_Y = 120;
const CORE_Y = 264;
const FLANK_DX = 116;
const UPPER_Y = 84;
const LOWER_Y = 316;

/** Deep dark gunmetal recess ramp (shaft walls, louvre pits). */
const C10_RECESS_RAMP: MaterialRamp = [B.charDeep, 0x161a1f, 0x1f242b, 0x2c333c, 0x3d4652];

function strokePoly(px: Px2x, pts: readonly Pt2[], hex: number, thickness: number): void {
  for (let i = 0; i < pts.length; i++) {
    const [x0, y0] = pts[i]!;
    const [x1, y1] = pts[(i + 1) % pts.length]!;
    px.line(x0, y0, x1, y1, hex, 255, thickness, 0.3);
  }
}

/** Long vertical crimson slatted reactor cooling-coil column with emerald coolant pipes (`boss_s10.png`). */
function paintCoilColumn(px: Px2x, x: number, y0: number, h: number, pipeOnLeft: boolean): void {
  const w = 22;
  px.bevelPlate(x - 3, y0 - 4, w + 6, h + 8, C10_GUNMETAL_RAMP, 2, 0.8, 18);
  px.rect(x, y0, w, h, B.charDeep, 255, 0.22);
  for (let y = y0 + 2; y < y0 + h - 3; y += 6) {
    px.bevelPlate(x + 2, y, w - 4, 4, C10_CRIMSON_RAMP, 1, 0.86, 26);
    px.rect(x + 4, y, w - 12, 1, C10_CRIMSON_RAMP[4]!, 255, 0.95);
  }
  // Specular sheen streak running down the column
  px.rect(x + 5, y0 + 2, 2, h - 4, C10_CRIMSON_RAMP[3]!, 200, 0.92);
  // Emerald coolant pipes trimming the column (outer pipe + thin inner pipe)
  const outerX = pipeOnLeft ? x - 9 : x + w + 3;
  const innerX = pipeOnLeft ? x + w + 3 : x - 7;
  px.cylinder(outerX, y0 - 2, 6, h + 4, 'vertical', C3_EMERALD_RAMP, 0.82, 24);
  px.cylinder(innerX, y0 + 6, 4, h - 12, 'vertical', C3_EMERALD_RAMP, 0.78, 22);
  for (let y = y0 + 10; y < y0 + h - 6; y += 34) {
    px.rect(outerX - 1, y, 8, 3, STEEL_RAMP[3]!, 255, 0.86);
    px.rect(innerX - 1, y + 16, 6, 2, STEEL_RAMP[2]!, 255, 0.82);
  }
}

/** Hazard warning chevron band inside a rectangle. */
function paintHazardBand(px: Px2x, x: number, y: number, w: number, h: number, dir: 1 | -1): void {
  px.rect(x, y, w, h, E.outline, 255, 0.4);
  for (let k = -h; k < w; k += 8) {
    for (let t = 0; t < 4; t++) {
      for (let yy = 0; yy < h; yy++) {
        const xx = dir === 1 ? k + t + yy : k + t + (h - 1 - yy);
        if (xx >= 0 && xx < w) px.set(x + xx, y + yy, E.hazard, 255, 0.62);
      }
    }
  }
}

/** Heavy square armoured housing ring around a flank emplacement socket. */
function paintFlankHousing(px: Px2x, sx: number, sy: number, crimson: boolean): void {
  px.bevelPlate(sx - 27, sy - 27, 54, 54, C10_GUNMETAL_RAMP, 4, 0.84, 20);
  px.bevelPlate(sx - 23, sy - 23, 46, 46, crimson ? C10_CRIMSON_RAMP : C10_RECESS_RAMP, 2, 0.7, 16);
  for (const [rx, ry] of [
    [sx - 25, sy - 25],
    [sx + 23, sy - 25],
    [sx - 25, sy + 23],
    [sx + 23, sy + 23],
  ] as const) {
    px.rivet(rx, ry, E.rivet, C10_GUNMETAL_RAMP[0]!);
  }
  paintSocketWell(px, sx, sy, 18, C10_GUNMETAL_RAMP);
}

function bakeHull(includeNormals: boolean): BakedSprite2x {
  const hull = new Px2x(HULL_W, HULL_H, includeNormals);

  // 1. Monumental chamfered-octagon citadel outer silhouette
  const outer: Pt2[] = [
    [46, 2],
    [278, 2],
    [321, 44],
    [321, 356],
    [297, 382],
    [27, 382],
    [3, 356],
    [3, 44],
  ];
  hull.shadePoly(outer, C10_GUNMETAL_RAMP, { baseHeight: 0.74, specPower: 18, camberX: 0.3, camberY: 0.18 });

  // 2. Double-walled outer rampart: dark channel + lit inner lip following the octagon
  const inset = (d: number): Pt2[] => [
    [46 + d * 0.42, 2 + d],
    [278 - d * 0.42, 2 + d],
    [321 - d, 44 + d * 0.42],
    [321 - d, 356 - d * 0.42],
    [297 - d * 0.42, 382 - d],
    [27 + d * 0.42, 382 - d],
    [3 + d, 356 - d * 0.42],
    [3 + d, 44 + d * 0.42],
  ];
  strokePoly(hull, inset(6), B.charDeep, 2);
  strokePoly(hull, inset(8), C10_GUNMETAL_RAMP[4]!, 1);
  strokePoly(hull, inset(11), C10_GUNMETAL_RAMP[1]!, 1);

  // 3. Outer buttress wing walls (left & right), crenellated with steel conduit pipes
  for (const side of [0, 1] as const) {
    const wx = side === 0 ? 12 : 252;
    hull.bevelPlate(wx, 46, 60, 300, C10_GUNMETAL_RAMP, 4, 0.8, 18);
    hull.bevelPlate(wx + 6, 52, 48, 288, C10_GUNMETAL_RAMP, 2, 0.72, 14);
    // Crenellation notches on the outer face
    const notchX = side === 0 ? 4 : 312;
    for (let y = 60; y < 340; y += 22) {
      hull.rect(notchX, y, 8, 10, B.charDeep, 255, 0.2);
      hull.rect(notchX + (side === 0 ? 6 : 0), y, 2, 10, C10_GUNMETAL_RAMP[4]!, 255, 0.8);
    }
    // Twin steel conduit pipes running the buttress length
    const pipeA = side === 0 ? wx + 9 : wx + 45;
    const pipeB = side === 0 ? wx + 17 : wx + 39;
    hull.cylinder(pipeA, 116, 6, 170, 'vertical', STEEL_RAMP, 0.82, 22);
    hull.cylinder(pipeB, 122, 4, 158, 'vertical', STEEL_RAMP, 0.76, 20);
    for (let y = 128; y < 280; y += 26) {
      hull.rect(pipeA - 1, y, 8, 3, C10_GUNMETAL_RAMP[0]!, 255, 0.4);
      hull.rect(pipeB - 1, y + 13, 6, 2, C10_GUNMETAL_RAMP[0]!, 255, 0.4);
    }
    // Recessed grille slots between the flank bastions
    const gx = side === 0 ? wx + 30 : wx + 8;
    for (let y = 132; y < 270; y += 9) {
      hull.rect(gx, y, 22, 4, B.charDeep, 255, 0.24);
      hull.rect(gx, y + 4, 22, 1, C10_GUNMETAL_RAMP[3]!, 255, 0.7);
    }
    // Amber indicator lamps near the base (`boss_s10.png` bottom corners)
    for (let k = 0; k < 3; k++) {
      const lx = (side === 0 ? wx + 14 : wx + 25) + k * 8;
      hull.rect(lx, 350, 5, 5, B.charDeep, 255, 0.3);
      hull.rect(lx + 1, 351, 3, 3, POWER.gold, 255, 0.9);
    }
  }

  // 4. Inner citadel keep (stepped gunmetal tiers)
  hull.bevelPlate(72, 14, 180, 356, C10_GUNMETAL_RAMP, 4, 0.86, 20);
  hull.bevelPlate(80, 22, 164, 340, C10_RECESS_RAMP, 3, 0.66, 14);

  // 5. Chamfered octagonal armoured crown battlement (stepped tiers + hazard chevrons)
  const crown: Pt2[] = [
    [84, 6],
    [240, 6],
    [252, 18],
    [252, 40],
    [72, 40],
    [72, 18],
  ];
  hull.shadePoly(crown, C10_GUNMETAL_RAMP, { baseHeight: 0.92, specPower: 22, camberX: 0.25, camberY: 0.5 });
  hull.bevelPlate(104, 10, 116, 12, C10_GUNMETAL_RAMP, 2, 0.96, 24);
  for (let x = 108; x < 216; x += 12) hull.rect(x, 12, 6, 6, B.charDeep, 255, 0.3);
  paintHazardBand(hull, 92, 26, 60, 10, 1);
  paintHazardBand(hull, 172, 26, 60, 10, -1);
  hull.rect(152, 24, 20, 14, C10_CRIMSON_RAMP[1]!, 255, 0.84);
  hull.rect(156, 27, 12, 8, C10_CRIMSON_RAMP[3]!, 255, 0.9);

  // 6. Two long vertical crimson slatted reactor cooling-coil columns (nearly full height)
  paintCoilColumn(hull, 86, 50, 266, true);
  paintCoilColumn(hull, HULL_W - 86 - 22, 50, 266, false);

  // 7. Deep circular upper-centre turret shaft for the Quad-Rotor
  hull.bevelPlate(CX - 46, QUAD_Y - 46, 92, 92, C10_GUNMETAL_RAMP, 4, 0.86, 22);
  for (const [hx, hy, dir] of [
    [CX - 44, QUAD_Y - 44, 1],
    [CX + 28, QUAD_Y - 44, -1],
    [CX - 44, QUAD_Y + 34, -1],
    [CX + 28, QUAD_Y + 34, 1],
  ] as const) {
    paintHazardBand(hull, hx, hy, 16, 10, dir);
  }
  paintSocketWell(hull, CX, QUAD_Y, 40, C10_GUNMETAL_RAMP);
  // Faint concentric shaft rings deep inside the well
  for (let y = QUAD_Y - 36; y <= QUAD_Y + 36; y++) {
    for (let x = CX - 36; x <= CX + 36; x++) {
      const d = Math.hypot(x - CX, y - QUAD_Y);
      if ((d > 29 && d < 31) || (d > 19 && d < 20.5)) hull.set(x, y, C10_GUNMETAL_RAMP[1]!, 255, 0.18);
    }
  }

  // 8. Circuit-trace conduits linking shaft & reactor heart
  for (const dx of [-30, -18, 18, 30]) {
    hull.line(CX + dx, QUAD_Y + 48, CX + dx, CORE_Y - 52, C3_EMERALD_RAMP[2]!, 255, 1, 0.42);
    hull.set(CX + dx, QUAD_Y + 48, C3_EMERALD_RAMP[4]!, 255, 0.6);
  }
  hull.line(CX - 30, CORE_Y - 52, CX - 46, CORE_Y - 40, AMBER_CORE_RAMP[1]!, 255, 1, 0.42);
  hull.line(CX + 30, CORE_Y - 52, CX + 46, CORE_Y - 40, AMBER_CORE_RAMP[1]!, 255, 1, 0.42);
  hull.panelSeam(CX - 40, QUAD_Y + 52, CX + 40, QUAD_Y + 52, B.charDeep, C10_GUNMETAL_RAMP[3]!);

  // 9. Massive blazing orange-framed mechanical heart (reactor core chamber with arched blast-door crown)
  hull.bevelPlate(CX - 50, CORE_Y - 50, 100, 100, AMBER_CORE_RAMP, 4, 0.9, 24);
  hull.bevelPlate(CX - 44, CORE_Y - 44, 88, 88, C10_RECESS_RAMP, 3, 0.62, 14);
  // Concentric glowing arch over the core bay (`boss_s10.png`)
  for (let y = CORE_Y - 46; y <= CORE_Y - 26; y++) {
    for (let x = CX - 44; x <= CX + 44; x++) {
      const d = Math.hypot(x - CX, (y - (CORE_Y - 18)) * 1.25);
      if (d > 34 && d < 37) hull.set(x, y, AMBER_CORE_RAMP[3]!, 255, 0.82);
      else if (d > 39 && d < 41) hull.set(x, y, AMBER_CORE_RAMP[1]!, 255, 0.72);
    }
  }
  // Vertical glowing orange cooling fins framing the bay
  for (const fx of [CX - 44, CX - 39, CX + 35, CX + 40]) {
    hull.bevelPlate(fx, CORE_Y - 22, 4, 60, AMBER_CORE_RAMP, 1, 0.9, 26);
  }
  // Heavy blast-door ribs beneath the bay
  for (let y = CORE_Y + 32; y < CORE_Y + 46; y += 4) {
    hull.rect(CX - 36, y, 72, 2, C10_GUNMETAL_RAMP[3]!, 255, 0.82);
    hull.rect(CX - 36, y + 2, 72, 1, B.charDeep, 255, 0.3);
  }
  for (const [rx, ry] of [
    [CX - 48, CORE_Y - 48],
    [CX + 46, CORE_Y - 48],
    [CX - 48, CORE_Y + 46],
    [CX + 46, CORE_Y + 46],
  ] as const) {
    hull.rivet(rx, ry, AMBER_CORE_RAMP[5]!, AMBER_CORE_RAMP[0]!);
  }

  // 10. Heavily louvred armoured base blast doors along the bottom prow
  hull.bevelPlate(CX - 60, 324, 120, 52, C10_GUNMETAL_RAMP, 3, 0.84, 18);
  for (const dx of [-56, 4]) {
    hull.bevelPlate(CX + dx, 328, 52, 44, C10_RECESS_RAMP, 2, 0.7, 14);
    for (let y = 332; y < 368; y += 5) {
      hull.rect(CX + dx + 4, y, 44, 2, C10_GUNMETAL_RAMP[3]!, 255, 0.82);
      hull.rect(CX + dx + 4, y + 2, 44, 1, B.charDeep, 255, 0.2);
    }
  }
  hull.rect(CX - 2, 326, 4, 48, E.outline, 255, 0.2);
  for (const dx of [-48, -24, 20, 44]) {
    hull.rect(CX + dx, 372, 5, 4, C3_EMERALD_RAMP[4]!, 255, 0.86);
  }

  // 11. Four flank emplacement housings (upper crimson bastions, lower rotary turbine bays)
  paintFlankHousing(hull, CX - FLANK_DX, UPPER_Y, true);
  paintFlankHousing(hull, CX + FLANK_DX, UPPER_Y, true);
  paintFlankHousing(hull, CX - FLANK_DX, LOWER_Y, false);
  paintFlankHousing(hull, CX + FLANK_DX, LOWER_Y, false);

  // 12. Rivet strips along the outer buttress faces
  for (let y = 120; y < 280; y += 20) {
    hull.rivet(15, y, E.rivet, C10_GUNMETAL_RAMP[0]!);
    hull.rivet(307, y, E.rivet, C10_GUNMETAL_RAMP[0]!);
  }

  hull.outline(E.outline, 1, false);
  return hull.finalize('boss_c10_hull', 'L2_GroundUnits', 0.5, 0.5, 2, includeNormals);
}

/** Part-bound spinning plasma halo glowing under the Quad-Rotor (`96×96`, 0 B silhouette). */
function bakeQuadHalo(frame: 0 | 1, includeNormals: boolean): BakedSprite2x {
  const px = new Px2x(96, 96, includeNormals);
  const c = 47.5;
  for (let y = 0; y < 96; y++) {
    for (let x = 0; x < 96; x++) {
      const d = Math.hypot(x - c, y - c);
      if (d > 38 && d < 45) {
        const edge = 1 - Math.abs(d - 41.5) / 3.5;
        const ang = Math.atan2(y - c, x - c);
        const ripple = Math.cos(ang * 8 + (frame === 0 ? 0 : Math.PI)) * 0.5 + 0.5;
        const hex = ripple > 0.6 ? WEAPON.seeker.core : ripple > 0.25 ? WEAPON.seeker.bright : WEAPON.seeker.dark;
        px.set(x, y, hex, Math.round(110 + edge * 120), 0.7);
        px.setEmissive(x, y, hex, Math.round(edge * 200));
      }
    }
  }
  const rot = frame === 0 ? Math.PI / 4 : 0;
  for (let k = 0; k < 4; k++) {
    const a = rot + (k * Math.PI) / 2;
    px.dome(c + Math.cos(a) * 41.5, c + Math.sin(a) * 41.5, 5.5, 5.5, C10_QUAD_GLOW_RAMP, 0.92, 24, WEAPON.seeker.hot);
  }
  return px.finalize(`boss_c10_thruster_${frame}`, 'L2_GroundUnits', 0.5, 0.5, 2, includeNormals);
}

/** HUGE iconic spinning 4-nozzle green-tipped Quad-Rotor Cannon (`76×76`). */
function bakeQuad(includeNormals: boolean): BakedSprite2x {
  const quad = new Px2x(76, 76, includeNormals);
  const qc = 37.5;
  // Deep dark circular rotary housing
  quad.dome(qc, qc, 33, 33, C10_GUNMETAL_RAMP, 0.86, 20);
  quad.dome(qc, qc, 27, 27, C10_RECESS_RAMP, 0.5, 10);
  for (let k = 0; k < 16; k++) {
    const a = (k / 16) * Math.PI * 2;
    quad.rivet(qc + Math.cos(a) * 30, qc + Math.sin(a) * 30, E.rivet, C10_GUNMETAL_RAMP[0]!);
  }
  // Heavy intersecting cardinal metallic cross-cannons
  quad.cylinder(qc - 7, 5, 14, 66, 'vertical', STEEL_RAMP, 0.9, 24);
  quad.cylinder(5, qc - 7, 66, 14, 'horizontal', STEEL_RAMP, 0.9, 24);
  for (const t of [14, 22, 53, 61]) {
    quad.rect(qc - 7, t, 14, 2, C10_GUNMETAL_RAMP[0]!, 255, 0.4);
    quad.rect(t, qc - 7, 2, 14, C10_GUNMETAL_RAMP[0]!, 255, 0.4);
  }
  // Bronze diagonal X-bracing arms
  for (const [x0, y0, x1, y1] of [
    [qc - 20, qc - 20, qc + 20, qc + 20],
    [qc + 20, qc - 20, qc - 20, qc + 20],
  ] as const) {
    quad.line(x0, y0, x1, y1, C4_BRONZE_RAMP[1]!, 255, 6, 0.7);
    quad.line(x0, y0, x1, y1, C4_BRONZE_RAMP[3]!, 255, 2, 0.84);
  }
  // 4 blazing lime-emerald-tipped plasma nozzles
  for (const [nx, ny] of [
    [qc, 8],
    [qc, 67],
    [8, qc],
    [67, qc],
  ] as const) {
    quad.dome(nx, ny, 8, 8, C10_GUNMETAL_RAMP, 0.9, 22);
    quad.dome(nx, ny, 6.2, 6.2, C10_QUAD_GLOW_RAMP, 0.98, 28, WEAPON.seeker.core);
    quad.set(nx - 2, ny - 2, WEAPON.seeker.hot, 255, 1);
  }
  // Central bronze X-hub
  quad.dome(qc, qc, 12, 12, C4_BRONZE_RAMP, 0.95, 26);
  quad.line(qc - 7, qc - 7, qc + 7, qc + 7, B.charDeep, 255, 3);
  quad.line(qc + 7, qc - 7, qc - 7, qc + 7, B.charDeep, 255, 3);
  quad.dome(qc, qc, 3.5, 3.5, AMBER_CORE_RAMP, 0.98, 28);
  quad.outline(E.outline, 1, false);
  return quad.finalize('boss_c10_quad', 'L2_GroundUnits', 0.5, 0.5, 2, includeNormals);
}

/** Lower-corner circular rotary flak/artillery turbine bay (`40×40`). */
function bakeBastionF(includeNormals: boolean): BakedSprite2x {
  const px = new Px2x(40, 40, includeNormals);
  const c = 19.5;
  px.dome(c, c, 18, 18, C10_GUNMETAL_RAMP, 0.88, 20);
  px.dome(c, c, 14, 14, C10_RECESS_RAMP, 0.5, 10);
  // 6 curved turbine vanes
  for (let k = 0; k < 6; k++) {
    const a = (k / 6) * Math.PI * 2;
    const x0 = c + Math.cos(a) * 5;
    const y0 = c + Math.sin(a) * 5;
    const x1 = c + Math.cos(a + 0.55) * 13;
    const y1 = c + Math.sin(a + 0.55) * 13;
    px.line(x0, y0, x1, y1, C10_CRIMSON_RAMP[1]!, 255, 3, 0.6);
    px.line(x0, y0, x1, y1, C10_CRIMSON_RAMP[3]!, 255, 1, 0.7);
  }
  // Twin flak barrels (forward, +Y) so the rotating aim reads
  for (const bx of [c - 5, c + 2]) px.cylinder(bx, c + 6, 4, 14, 'vertical', STEEL_RAMP, 0.9, 24);
  px.dome(c, c, 6, 6, C10_CRIMSON_RAMP, 0.94, 24);
  px.line(c - 3, c - 3, c + 3, c + 3, B.charDeep, 255, 1);
  px.line(c + 3, c - 3, c - 3, c + 3, B.charDeep, 255, 1);
  px.dome(c, c, 2, 2, AMBER_CORE_RAMP, 0.98, 26);
  px.outline(E.outline, 1, false);
  return px.finalize('boss_c10_bastion_f', 'L2_GroundUnits', 0.5, 0.5, 2, includeNormals);
}

/** Upper-flank armoured crimson-and-gunmetal twin-cannon bastion (`40×40`). */
function bakeBastionR(includeNormals: boolean): BakedSprite2x {
  const px = new Px2x(40, 40, includeNormals);
  for (const bx of [11, 24]) {
    px.cylinder(bx, 20, 5, 19, 'vertical', STEEL_RAMP, 0.88, 24);
    px.rect(bx, 36, 5, 2, E.muzzle, 255, 0.2);
  }
  const plate: Pt2[] = [
    [10, 3],
    [30, 3],
    [37, 10],
    [37, 24],
    [30, 30],
    [10, 30],
    [3, 24],
    [3, 10],
  ];
  px.shadePoly(plate, C10_GUNMETAL_RAMP, { baseHeight: 0.88, specPower: 20, camberX: 0.5, camberY: 0.4 });
  px.bevelPlate(9, 8, 22, 16, C10_CRIMSON_RAMP, 2, 0.94, 24);
  px.rect(13, 13, 14, 4, POWER.gold, 255, 0.96);
  px.rect(15, 14, 10, 2, B.coreHot, 255, 0.98);
  px.rivet(6, 11, E.rivet, C10_GUNMETAL_RAMP[0]!);
  px.rivet(32, 11, E.rivet, C10_GUNMETAL_RAMP[0]!);
  px.rivet(6, 22, E.rivet, C10_GUNMETAL_RAMP[0]!);
  px.rivet(32, 22, E.rivet, C10_GUNMETAL_RAMP[0]!);
  px.outline(E.outline, 1, false);
  return px.finalize('boss_c10_bastion_r', 'L2_GroundUnits', 0.5, 0.5, 2, includeNormals);
}

export function bakeBossC10MegaFortress(includeNormals: boolean): BakedSprite2x[] {
  return [
    bakeHull(includeNormals),
    bakeGenericSplitHulk('boss_c10_hulk_split', 176, 220, C10_CRIMSON_RAMP, 1010, 'L2_GroundUnits', includeNormals),
    bakeQuadHalo(0, includeNormals),
    bakeQuadHalo(1, includeNormals),
    bakeGenericScar('boss_c10_hull_scar_1', 92, 172, 1, C10_CRIMSON_RAMP[3]!, 1011, 'L2_GroundUnits', includeNormals),
    bakeGenericScar('boss_c10_hull_scar_2', 92, 172, 2, C10_CRIMSON_RAMP[3]!, 1011, 'L2_GroundUnits', includeNormals),
    bakeGenericScar('boss_c10_hull_scar_3', 92, 172, 3, C10_CRIMSON_RAMP[3]!, 1011, 'L2_GroundUnits', includeNormals),
    bakeQuad(includeNormals),
    bakeBastionF(includeNormals),
    bakeBastionR(includeNormals),
    bakeGenericTurretWreck('boss_c10_turret_wreck', 38, 38, 0, C10_CRIMSON_RAMP[3]!, 1020, 'L2_GroundUnits', includeNormals),
    bakeGenericTurretWreck('boss_c10_turret_wreck_1', 38, 38, 1, AMBER_CORE_RAMP[3]!, 1021, 'L2_GroundUnits', includeNormals),
    ...bakeCoreSet({
      prefix: 'boss_c10',
      w: 60,
      h: 56,
      shutterW: 26,
      shutterH: 48,
      frameRamp: AMBER_CORE_RAMP,
      shutterRamp: C10_GUNMETAL_RAMP,
      reactorRamp: EMERALD_CORE_RAMP,
      style: 'dual_emerald_orange',
      layer: 'L2_GroundUnits',
      seed: 1030,
      includeNormals,
    }),
  ];
}
