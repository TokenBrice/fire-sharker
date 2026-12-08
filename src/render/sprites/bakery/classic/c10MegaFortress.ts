import { POWER, WEAPON } from '../../../palette';
import { Px2x, type BakedSprite2x, type Pt2 } from '../px2x';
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
// Stage 10 Finale Boss: `boss_c10_mega_fortress` — Citadel Juggernaut (360×232)
// Ground-truth: `boss_s10.png`
// Sockets: core(180,152), quad(180,76), fl(56,172), fr(304,172), rl(56,64), rr(304,64)
// ─────────────────────────────────────────────────────────────────────────────

export function bakeBossC10MegaFortress(includeNormals: boolean): BakedSprite2x[] {
  const hull = new Px2x(360, 232, includeNormals);

  // Towering gunmetal octagonal Citadel Mega-Fortress hull (`360×232` 2×, `boss_s10.png`!)
  const citadel: Pt2[] = [
    [68, 8],
    [291, 8],
    [336, 40],
    [352, 86],
    [352, 188],
    [326, 222],
    [33, 222],
    [7, 188],
    [7, 86],
    [23, 40],
  ];
  hull.shadePoly(citadel, C10_GUNMETAL_RAMP, { baseHeight: 0.76, specPower: 18, camberX: 0.35, camberY: 0.25 });

  // Stepped inner gunmetal bastion tiers & armor bevel ribs
  hull.bevelPlate(36, 22, 288, 186, C10_GUNMETAL_RAMP, 4, 0.82, 20);
  hull.bevelPlate(88, 28, 184, 174, C10_GUNMETAL_RAMP, 3, 0.86, 20);

  // Iconic vertical crimson-slatted radiator cooling banks flanking left & right (`boss_s10.png`!)
  for (const rx of [96, 246]) {
    hull.rect(rx, 36, 18, 146, B.charDeep, 255, 0.35);
    for (let y = 40; y <= 176; y += 5) {
      hull.rect(rx + 2, y, 14, 3, C10_CRIMSON_RAMP[2]!, 255, 0.86);
      hull.rect(rx + 4, y, 6, 2, C10_CRIMSON_RAMP[3]!, 255, 0.92);
    }
    // Thin emerald-steel edge piping next to crimson vents
    hull.rect(rx === 96 ? rx - 4 : rx + 20, 36, 3, 146, C3_EMERALD_RAMP[2]!, 255, 0.78);
  }

  // Upper caution hazard diagonal chevrons flanking the quad-rotor well (`boss_s10.png`)
  for (const hx of [122, 214]) {
    for (let i = 0; i < 16; i += 4) {
      hull.line(hx + i, 30, hx + i + 8, 42, E.hazard, 255, 2);
      hull.line(hx + i + 2, 30, hx + i + 10, 42, E.outline, 255, 2);
    }
  }

  // Lower heavy louvered armored exhaust decks flanking bow (`y = 188..214`, `boss_s10.png`)
  for (const lx of [104, 196]) {
    hull.bevelPlate(lx, 186, 60, 28, STEEL_RAMP, 2, 0.84, 18);
    for (let y = 190; y <= 208; y += 4) {
      hull.rect(lx + 4, y, 52, 2, B.charDeep, 255, 0.35);
    }
  }

  // 4 heavy corner artillery bastion sockets: fl(56,172), fr(304,172), rl(56,64), rr(304,64)
  for (const [sx, sy] of [
    [56, 172],
    [304, 172],
    [56, 64],
    [304, 64],
  ] as const) {
    paintSocketWell(hull, sx, sy, 20, C10_GUNMETAL_RAMP);
  }

  // Upper center circular quad-rotor turret well at (180, 76)
  paintSocketWell(hull, 180, 76, 28, C10_GUNMETAL_RAMP);

  // Lower center blazing orange-framed vertical-ribbed reactor alcove at (180, 152) — 60×56 (`boss_s10.png`!)
  hull.bevelPlate(144, 118, 72, 68, AMBER_CORE_RAMP, 3, 0.9, 22);
  hull.rect(150, 124, 60, 56, B.charDeep, 255, 0.2);

  hull.outline(E.outline, 1, false);

  // 2-frame animated quad-rotor plasma halo (`64×64`, over_hull at `0, -20` right beneath the rotating quad-rotor!)
  const thrusters = ([0, 1] as const).map((frame) => {
    const px = new Px2x(64, 64, includeNormals);
    const c = 31.5;
    const rot = frame === 0 ? 0 : Math.PI / 4;
    for (let k = 0; k < 4; k++) {
      const a = rot + (k * Math.PI) / 2;
      const nx = c + Math.cos(a) * 24;
      const ny = c + Math.sin(a) * 24;
      px.dome(nx, ny, 7, 7, C10_QUAD_GLOW_RAMP, 0.92, 24);
    }
    // Glowing inner plasma ring
    for (let y = 8; y < 56; y++) {
      for (let x = 8; x < 56; x++) {
        const d = Math.hypot(x - c, y - c);
        if (d > 19 && d < 24) {
          const hex = frame === 0 ? WEAPON.seeker.bright : WEAPON.seeker.core;
          px.set(x, y, hex, 180, 0.82);
        }
      }
    }
    return px.finalize(`boss_c10_thruster_${frame}`, 'L2_GroundUnits', 0.5, 0.5, 2, includeNormals);
  });

  // Iconic 4-nozzle quad-rotor central turret (`58×58`, `boss_s10.png`!)
  const quad = new Px2x(58, 58, includeNormals);
  const qc = 28.5;
  quad.dome(qc, qc, 24, 24, C10_GUNMETAL_RAMP, 0.86, 20);
  quad.dome(qc, qc, 19, 19, [B.charDeep, C10_GUNMETAL_RAMP[0]!, C10_GUNMETAL_RAMP[1]!], 0.45, 10);
  // 4 cardinal armored plasma barrels with blazing lime-yellow tips (`boss_s10.png`)
  quad.cylinder(qc - 5, 4, 10, 50, 'vertical', STEEL_RAMP, 0.9, 24);
  quad.cylinder(4, qc - 5, 50, 10, 'horizontal', STEEL_RAMP, 0.9, 24);
  for (const [nx, ny] of [
    [qc, 6],
    [qc, 51],
    [6, qc],
    [51, qc],
  ] as const) {
    quad.dome(nx, ny, 5.2, 5.2, C10_QUAD_GLOW_RAMP, 0.98, 28, WEAPON.seeker.core);
  }
  // Central amber X-hub (`boss_s10.png`)
  quad.dome(qc, qc, 9.5, 9.5, C4_BRONZE_RAMP, 0.94, 24);
  quad.line(qc - 6, qc - 6, qc + 6, qc + 6, B.charDeep, 255, 2);
  quad.line(qc + 6, qc - 6, qc - 6, qc + 6, B.charDeep, 255, 2);
  quad.outline(E.outline, 1, false);

  // Heavy lower crimson-rotary artillery bastion (`40×40`)
  const bastionF = new Px2x(40, 40, includeNormals);
  for (const bx of [11, 23]) {
    bastionF.cylinder(bx, 18, 5.5, 18, 'vertical', STEEL_RAMP, 0.88, 24);
    bastionF.bevelPlate(bx - 0.5, 32, 6.5, 4, C10_CRIMSON_RAMP, 1, 0.92, 22);
  }
  bastionF.dome(19.5, 16, 14, 13, C10_GUNMETAL_RAMP, 0.9, 22);
  bastionF.dome(19.5, 16, 8.5, 8.5, C10_CRIMSON_RAMP, 0.94, 24);
  bastionF.dome(19.5, 16, 3.5, 3.5, AMBER_CORE_RAMP, 0.98, 26);
  bastionF.outline(E.outline, 1, false);

  // Heavy upper gunmetal-and-crimson twin-cannon artillery sponson (`40×40`)
  const bastionR = new Px2x(40, 40, includeNormals);
  for (const bx of [10, 24]) {
    bastionR.cylinder(bx, 18, 5, 18, 'vertical', STEEL_RAMP, 0.88, 24);
  }
  bastionR.bevelPlate(5, 5, 30, 20, C10_GUNMETAL_RAMP, 3, 0.88, 20);
  bastionR.bevelPlate(9, 8, 22, 12, C10_CRIMSON_RAMP, 2, 0.94, 22);
  bastionR.rect(14, 12, 12, 4, POWER.gold, 255, 0.96);
  bastionR.rivet(7, 7, E.rivet, C10_GUNMETAL_RAMP[0]!);
  bastionR.rivet(31, 7, E.rivet, C10_GUNMETAL_RAMP[0]!);
  bastionR.outline(E.outline, 1, false);

  return [
    hull.finalize('boss_c10_hull', 'L2_GroundUnits', 0.5, 0.5, 2, includeNormals),
    bakeGenericSplitHulk('boss_c10_hulk_split', 308, 188, C10_CRIMSON_RAMP, 1010, 'L2_GroundUnits', includeNormals),
    ...thrusters,
    bakeGenericScar('boss_c10_hull_scar_1', 108, 172, 1, C10_CRIMSON_RAMP[3]!, 1011, 'L2_GroundUnits', includeNormals),
    bakeGenericScar('boss_c10_hull_scar_2', 108, 172, 2, C10_CRIMSON_RAMP[3]!, 1011, 'L2_GroundUnits', includeNormals),
    bakeGenericScar('boss_c10_hull_scar_3', 108, 172, 3, C10_CRIMSON_RAMP[3]!, 1011, 'L2_GroundUnits', includeNormals),
    quad.finalize('boss_c10_quad', 'L2_GroundUnits', 0.5, 0.5, 2, includeNormals),
    bastionF.finalize('boss_c10_bastion_f', 'L2_GroundUnits', 0.5, 0.5, 2, includeNormals),
    bastionR.finalize('boss_c10_bastion_r', 'L2_GroundUnits', 0.5, 0.5, 2, includeNormals),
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
