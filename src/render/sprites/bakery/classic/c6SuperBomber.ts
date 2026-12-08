import { FX } from '../../../palette';
import { Px2x, type BakedSprite2x, type Pt2 } from '../px2x';
import {
  AMBER_CORE_RAMP,
  B,
  C6_CAMO_DARK,
  C6_CAMO_TAN,
  C6_RUST_TAIL,
  E,
  GLASS_RAMP,
  STEEL_RAMP,
  bakeCoreSet,
  bakeGenericScar,
  bakeGenericSplitHulk,
  bakeGenericTurretWreck,
  paintSocketWell,
} from './shared';

export const CLASSIC_C6_BOSS_SPRITE_IDS = [
  'boss_c6_hull',
  'boss_c6_hulk_split',
  'boss_c6_thruster_0',
  'boss_c6_thruster_1',
  'boss_c6_hull_scar_1',
  'boss_c6_hull_scar_2',
  'boss_c6_hull_scar_3',
  'boss_c6_wing_gun_f',
  'boss_c6_wing_gun_r',
  'boss_c6_turret_wreck',
  'boss_c6_turret_wreck_1',
  'boss_c6_core_bay',
  'boss_c6_shutter_left',
  'boss_c6_shutter_right',
  'boss_c6_core_locked',
  'boss_c6_core_exposed',
] as const;

// ─────────────────────────────────────────────────────────────────────────────
// Stage 6 Boss: `boss_c6_super_bomber` — Playfield-Wide Camo Flying-Wing Bomber (448×192, L3 air)
// Ground-truth: `boss_s6.png`
// Sockets: core(224,108), wing_fl(76,124), wing_fr(372,124), wing_rl(140,64), wing_rr(308,64)
// ─────────────────────────────────────────────────────────────────────────────

export function bakeBossC6SuperBomber(includeNormals: boolean): BakedSprite2x[] {
  const hull = new Px2x(448, 192, includeNormals);

  // Massive playfield-wide swept flying-wing silhouette (`448×192` 2×, facing DOWN +Y toward player!)
  const wings: Pt2[] = [
    [6, 66],
    [36, 56],
    [136, 48],
    [186, 36],
    [261, 36],
    [311, 48],
    [411, 56],
    [441, 66],
    [443, 126],
    [408, 140],
    [320, 146],
    [276, 152],
    [171, 152],
    [127, 146],
    [39, 140],
    [4, 126],
  ];
  hull.shadePoly(wings, C6_CAMO_DARK, { baseHeight: 0.72, specPower: 14, camberX: 0.25, camberY: 0.36 });

  // Angular military olive-tan stealth camouflage patches across wings (`boss_s6.png`)
  const camoPatches: readonly (readonly Pt2[])[] = [
    [[26, 68], [72, 62], [82, 88], [56, 104], [22, 92]],
    [[96, 56], [148, 52], [156, 78], [122, 86], [92, 74]],
    [[118, 106], [166, 98], [174, 134], [134, 140], [112, 124]],
    [[422, 68], [376, 62], [366, 88], [392, 104], [426, 92]],
    [[352, 56], [300, 52], [292, 78], [326, 86], [356, 74]],
    [[330, 106], [282, 98], [274, 134], [314, 140], [336, 124]],
  ];
  for (const patch of camoPatches) {
    hull.shadePoly(patch, C6_CAMO_TAN, { baseHeight: 0.75, specPower: 10, camberX: 0.2, camberY: 0.25 });
  }
  // 4 Armored wing-engine exhaust cowlings along the trailing wing edge (aligned with `boss_c6_thruster_*` at ±64,-26!)
  for (const ex of [72, 118, 330, 376]) {
    hull.bevelPlate(ex - 9, 44, 18, 16, STEEL_RAMP, 2, 0.84, 18);
    hull.rect(ex - 5, 44, 10, 4, B.charDeep, 255, 0.3);
  }

  // Wing armor panel ribs, recessed engine nacelles & red-amber wingtip beacons
  for (const wx of [44, 106, 162, 286, 342, 404]) {
    hull.panelSeam(wx, 54, wx, 138, C6_CAMO_DARK[0]!, C6_CAMO_DARK[4]!);
  }
  hull.panelSeam(12, 96, 184, 96, C6_CAMO_DARK[0]!, C6_CAMO_DARK[4]!);
  hull.panelSeam(264, 96, 436, 96, C6_CAMO_DARK[0]!, C6_CAMO_DARK[4]!);
  for (const tx of [14, 426]) {
    hull.rect(tx, 90, 8, 5, E.warnRed, 255, 0.9);
    hull.setEmissive(tx + 3, 92, E.warnRed, 210);
  }

  // Long central dark-olive bomber fuselage + rust-crimson rear spine & armored cockpit nose (`boss_s6.png`)
  const fuse: Pt2[] = [
    [194, 6],
    [253, 6],
    [264, 34],
    [266, 148],
    [248, 178],
    [224, 188],
    [199, 178],
    [181, 148],
    [183, 34],
  ];
  hull.shadePoly(fuse, C6_CAMO_DARK, { baseHeight: 0.84, specPower: 18, camberX: 0.48, camberY: 0.22 });
  // Rust-brown dorsal rear fuselage deck (-Y tail)
  hull.bevelPlate(204, 12, 40, 52, C6_RUST_TAIL, 2, 0.86, 14);
  hull.bevelPlate(212, 18, 24, 18, C6_CAMO_DARK, 2, 0.9, 16);
  // Twin flanking fuselage radiator intake pods
  hull.bevelPlate(170, 52, 16, 26, STEEL_RAMP, 2, 0.84, 18);
  hull.bevelPlate(262, 52, 16, 26, STEEL_RAMP, 2, 0.84, 18);
  // Slatted armored bomber cockpit canopy on forward nose (+Y)
  hull.bevelPlate(204, 146, 40, 26, C6_CAMO_TAN, 2, 0.9, 18);
  hull.bevelPlate(208, 158, 32, 8, GLASS_RAMP, 1, 0.96, 28);
  for (let x = 214; x <= 234; x += 6) {
    hull.rect(x, 158, 2, 8, C6_CAMO_DARK[0]!, 255, 0.92);
  }

  // 4 Wing Gun Hardpoint Sockets
  for (const [sx, sy] of [
    [76, 124],
    [372, 124],
    [140, 64],
    [308, 64],
  ] as const) {
    paintSocketWell(hull, sx, sy, 15, C6_CAMO_DARK);
  }

  // Central fuselage belly reactor core bay at (224, 108) — 52×48
  hull.bevelPlate(194, 80, 60, 56, STEEL_RAMP, 3, 0.88, 20);
  hull.rect(198, 84, 52, 48, B.charDeep, 255, 0.2);

  hull.outline(E.outline, 1, false);

  // 2-frame twin-engine wing exhaust plumes (`92×34`, under_hull mirrored L/R)
  const thrusters = ([0, 1] as const).map((frame) => {
    const px = new Px2x(92, 34, includeNormals);
    for (const nx of [22, 68]) {
      const len = frame === 0 ? 26 : 32;
      for (let y = 33; y >= 34 - len; y--) {
        const p = (33 - y) / len;
        const hw = 10 * (1 - p * 0.72);
        for (let x = nx - 12; x <= nx + 12; x++) {
          const dx = Math.abs(x - nx) / Math.max(1, hw);
          if (dx > 1) continue;
          const lum = (1 - dx) * (1 - p * 0.55);
          const a = Math.round(lum * 230);
          if (a < 18) continue;
          const hex = lum > 0.72 ? FX.flashCream : lum > 0.45 ? FX.fireYellow : FX.fireOrange;
          px.set(x, y, hex, a, 0.5);
        }
      }
    }
    return px.finalize(`boss_c6_thruster_${frame}`, 'L3_AirUnits', 0.5, 0.5, 2, includeNormals);
  });

  // Forward & Rear Camo Wing Gun Pods (`32×32`, L3_AirUnits)
  const gunF = new Px2x(32, 32, includeNormals);
  for (const bx of [9, 19]) {
    gunF.cylinder(bx, 16, 4, 14, 'vertical', STEEL_RAMP, 0.84, 22);
  }
  gunF.bevelPlate(6, 5, 20, 16, C6_CAMO_DARK, 2, 0.88, 18);
  gunF.dome(15.5, 13, 8, 7, C6_CAMO_TAN, 0.92, 18);
  gunF.outline(E.outline, 1, false);

  const gunR = new Px2x(32, 32, includeNormals);
  gunR.cylinder(13, 15, 6, 15, 'vertical', STEEL_RAMP, 0.86, 22);
  gunR.dome(15.5, 12, 10, 9, C6_CAMO_DARK, 0.9, 18);
  gunR.bevelPlate(10, 8, 11, 6, C6_RUST_TAIL, 1, 0.94, 18);
  gunR.outline(E.outline, 1, false);

  return [
    hull.finalize('boss_c6_hull', 'L3_AirUnits', 0.5, 0.5, 2, includeNormals),
    bakeGenericSplitHulk('boss_c6_hulk_split', 344, 168, C6_CAMO_DARK, 606, 'L3_AirUnits', includeNormals),
    ...thrusters,
    bakeGenericScar('boss_c6_hull_scar_1', 136, 140, 1, C6_CAMO_TAN[3]!, 610, 'L3_AirUnits', includeNormals),
    bakeGenericScar('boss_c6_hull_scar_2', 136, 140, 2, C6_CAMO_TAN[3]!, 610, 'L3_AirUnits', includeNormals),
    bakeGenericScar('boss_c6_hull_scar_3', 136, 140, 3, C6_CAMO_TAN[3]!, 610, 'L3_AirUnits', includeNormals),
    gunF.finalize('boss_c6_wing_gun_f', 'L3_AirUnits', 0.5, 0.45, 2, includeNormals),
    gunR.finalize('boss_c6_wing_gun_r', 'L3_AirUnits', 0.5, 0.45, 2, includeNormals),
    bakeGenericTurretWreck('boss_c6_turret_wreck', 30, 30, 0, C6_CAMO_TAN[3]!, 620, 'L3_AirUnits', includeNormals),
    bakeGenericTurretWreck('boss_c6_turret_wreck_1', 30, 30, 1, C6_CAMO_TAN[3]!, 621, 'L3_AirUnits', includeNormals),
    ...bakeCoreSet({
      prefix: 'boss_c6',
      w: 52,
      h: 48,
      shutterW: 22,
      shutterH: 40,
      frameRamp: C6_CAMO_DARK,
      shutterRamp: C6_CAMO_TAN,
      reactorRamp: AMBER_CORE_RAMP,
      style: 'turbine',
      layer: 'L3_AirUnits',
      seed: 630,
      includeNormals,
    }),
  ];
}
