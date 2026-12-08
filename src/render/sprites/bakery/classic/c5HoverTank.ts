import { Px2x, type BakedSprite2x, type Pt2 } from '../px2x';
import {
  B,
  C5_RAIL_OLIVE_RAMP,
  C5_SILVER_BLUE_RAMP,
  COBALT_CORE_RAMP,
  E,
  STEEL_RAMP,
  bakeCoreSet,
  bakeGenericScar,
  bakeGenericSplitHulk,
  bakeGenericTurretWreck,
} from './shared';

export const CLASSIC_C5_BOSS_SPRITE_IDS = [
  'boss_c5_hull',
  'boss_c5_hulk_split',
  'boss_c5_thruster_0',
  'boss_c5_thruster_1',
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
// Stage 5 Boss: `boss_c5_hover_tank` — Silver-Periwinkle Angular Hover-Tank (208×168)
// Ground-truth: `boss_s5.png` — ZERO forbidden magenta (uses cool silver-periwinkle H ~220-232°, S <= 0.30!)
// Sockets: core(104,88), sliding pods pod_l(48,92) & pod_r(160,92) sliding out to ±54 logical px!
// ─────────────────────────────────────────────────────────────────────────────

export function bakeBossC5HoverTank(includeNormals: boolean): BakedSprite2x[] {
  const hull = new Px2x(208, 168, includeNormals);

  // Horizontal heavy mechanical slide-rail crossbeam tucked cleanly behind closed pods (x=26..182),
  // revealed dramatically with twin recessed weapon/thruster sockets as pods slide out to ±54 logical px!
  hull.bevelPlate(26, 44, 156, 88, C5_RAIL_OLIVE_RAMP, 3, 0.56, 12);
  for (const ry of [56, 86, 114]) {
    hull.bevelPlate(28, ry, 152, 7, STEEL_RAMP, 1, 0.7, 18);
  }
  // Twin recessed circular weapon/thruster sockets tucked on left & right interior gaps (`boss_s5.png`)
  for (const sx of [40, 168]) {
    for (const sy of [72, 104]) {
      hull.dome(sx, sy, 9.5, 9.5, STEEL_RAMP, 0.72, 18);
      hull.dome(sx, sy, 5.5, 5.5, [0x0f1a2b, 0x1c355c, 0x3b659e], 0.45, 14);
    }
  }

  // Rear dark olive ribbed hover-skirt undercarriage & twin landing struts (`y = 122..162`, `boss_s5.png`)
  hull.bevelPlate(52, 120, 104, 34, C5_RAIL_OLIVE_RAMP, 3, 0.68, 14);
  for (let y = 126; y <= 148; y += 6) {
    hull.panelSeam(56, y, 152, y, C5_RAIL_OLIVE_RAMP[0]!, C5_RAIL_OLIVE_RAMP[3]!);
  }
  for (const sx of [58, 146]) {
    hull.rect(sx, 134, 4, 28, E.steel, 255, 0.78);
    hull.rect(sx - 2, 158, 8, 4, E.steelDark, 255, 0.72);
  }

  // Iconic sleek angular silver-periwinkle central hover-tank hull (`boss_s5.png`!)
  const nose: Pt2[] = [
    [60, 14],
    [147, 14],
    [156, 36],
    [156, 126],
    [134, 138],
    [73, 138],
    [51, 126],
    [51, 36],
  ];
  hull.shadePoly(nose, C5_SILVER_BLUE_RAMP, { baseHeight: 0.82, specPower: 22, camberX: 0.5, camberY: 0.3 });

  // Sloped upper faceted pentagonal hood ridge (`boss_s5.png`)
  const hood: Pt2[] = [
    [88, 22],
    [119, 22],
    [144, 66],
    [140, 118],
    [104, 132],
    [67, 118],
    [63, 66],
  ];
  hull.shadePoly(hood, C5_SILVER_BLUE_RAMP, { baseHeight: 0.9, specPower: 26, camberX: 0.46, camberY: 0.34 });

  // Upper twin hydraulic bumper bar & specular bevel seams
  hull.bevelPlate(62, 10, 84, 12, STEEL_RAMP, 2, 0.88, 22);
  hull.panelSeam(60, 44, 147, 44, C5_SILVER_BLUE_RAMP[0]!, C5_SILVER_BLUE_RAMP[5]!);
  for (let y = 34; y <= 118; y += 16) {
    hull.rivet(56, y, E.rivet, C5_SILVER_BLUE_RAMP[0]!);
    hull.rivet(150, y, E.rivet, C5_SILVER_BLUE_RAMP[0]!);
  }

  // Central core dome recess at (104, 88) — 56×56
  hull.bevelPlate(72, 56, 64, 64, C5_SILVER_BLUE_RAMP, 3, 0.9, 24);
  hull.rect(76, 60, 56, 56, B.charDeep, 255, 0.2);

  hull.outline(E.outline, 1, false);

  // 2-frame hover-jet undercarriage glow plumes (`44×28`, under_hull mirrored L/R)
  const thrusters = ([0, 1] as const).map((frame) => {
    const px = new Px2x(44, 28, includeNormals);
    const len = frame === 0 ? 22 : 26;
    for (let y = 0; y < len; y++) {
      const p = y / len;
      const halfW = 16 * (1 - p * 0.55);
      for (let x = 0; x < 44; x++) {
        const dx = Math.abs(x - 21.5) / Math.max(1, halfW);
        if (dx > 1) continue;
        const lum = (1 - dx) * (1 - p * 0.6);
        const a = Math.round(lum * 220);
        if (a < 18) continue;
        const hex = lum > 0.68 ? COBALT_CORE_RAMP[4]! : lum > 0.38 ? COBALT_CORE_RAMP[3]! : COBALT_CORE_RAMP[2]!;
        px.set(x, y, hex, a, 0.5);
      }
    }
    return px.finalize(`boss_c5_thruster_${frame}`, 'L2_GroundUnits', 0.5, 0.5, 2, includeNormals);
  });

  // Iconic chunky curved silver-periwinkle SLIDING ARMORED SIDE WEAPON PODS (`68×104`, `boss_s5.png`!)
  // Extended inboard telescoping steel rail struts (+9 native 2× px) maintain solid overlap with the hull
  // crossbeam (`±78` native 2× px) even at peak `±54` logical px (`±108` 2× px) lateral extension!
  const pods = ([false, true] as const).map((isRight) => {
    const px = new Px2x(68, 104, includeNormals);
    // Extended inner telescoping slide-rail strut bars (protruding inward toward hull crossbeam)
    const railX = isRight ? 1 : 48;
    px.bevelPlate(railX, 22, 19, 12, STEEL_RAMP, 1, 0.72, 18);
    px.panelSeam(railX + 1, 28, railX + 17, 28, STEEL_RAMP[0]!, STEEL_RAMP[4]!);
    px.bevelPlate(railX, 68, 19, 12, STEEL_RAMP, 1, 0.72, 18);
    px.panelSeam(railX + 1, 74, railX + 17, 74, STEEL_RAMP[0]!, STEEL_RAMP[4]!);

    // Chunky rounded-rectangular armored side pod shell (centered at identical hitbox offset as 48×104)
    const ox = isRight ? 16 : 14;
    const podPoly: Pt2[] = [
      [ox + 6, 4],
      [ox + 32, 4],
      [ox + 38, 14],
      [ox + 38, 88],
      [ox + 32, 98],
      [ox + 6, 98],
      [ox, 88],
      [ox, 14],
    ];
    px.shadePoly(podPoly, C5_SILVER_BLUE_RAMP, { baseHeight: 0.88, specPower: 26, camberX: 0.62, camberY: 0.28 });
    px.bevelPlate(ox + 6, 14, 26, 74, C5_SILVER_BLUE_RAMP, 3, 0.92, 26);

    // Horizontal recessed sensor ribs & specular panel bands (`boss_s5.png`)
    for (const ry of [30, 50, 70]) {
      px.panelSeam(ox + 4, ry, ox + 34, ry, C5_SILVER_BLUE_RAMP[0]!, C5_SILVER_BLUE_RAMP[5]!);
    }
    px.rect(ox + 12, 36, 14, 5, C5_SILVER_BLUE_RAMP[5]!, 255, 0.96);
    px.rect(ox + 12, 58, 14, 5, C5_SILVER_BLUE_RAMP[5]!, 255, 0.96);
    // Forward twin muzzle ports at pod front edge
    for (const bx of [ox + 10, ox + 24]) {
      px.rect(bx, 93, 6, 8, STEEL_RAMP[1]!, 255, 0.84);
      px.rect(bx + 1, 97, 4, 4, E.muzzle, 255, 0.25);
    }
    px.rivet(ox + 8, 18, E.rivet, C5_SILVER_BLUE_RAMP[0]!);
    px.rivet(ox + 28, 18, E.rivet, C5_SILVER_BLUE_RAMP[0]!);
    px.rivet(ox + 8, 82, E.rivet, C5_SILVER_BLUE_RAMP[0]!);
    px.rivet(ox + 28, 82, E.rivet, C5_SILVER_BLUE_RAMP[0]!);

    px.outline(E.outline, 1, false);
    return px.finalize(isRight ? 'boss_c5_pod_r' : 'boss_c5_pod_l', 'L2_GroundUnits', 0.5, 0.5, 2, includeNormals);
  });

  return [
    hull.finalize('boss_c5_hull', 'L2_GroundUnits', 0.5, 0.5, 2, includeNormals),
    bakeGenericSplitHulk('boss_c5_hulk_split', 208, 168, C5_SILVER_BLUE_RAMP, 505, 'L2_GroundUnits', includeNormals),
    ...thrusters,
    bakeGenericScar('boss_c5_hull_scar_1', 76, 136, 1, C5_SILVER_BLUE_RAMP[5]!, 510, 'L2_GroundUnits', includeNormals),
    bakeGenericScar('boss_c5_hull_scar_2', 76, 136, 2, C5_SILVER_BLUE_RAMP[5]!, 510, 'L2_GroundUnits', includeNormals),
    bakeGenericScar('boss_c5_hull_scar_3', 76, 136, 3, C5_SILVER_BLUE_RAMP[5]!, 510, 'L2_GroundUnits', includeNormals),
    ...pods,
    bakeGenericTurretWreck('boss_c5_turret_wreck', 44, 88, 0, C5_SILVER_BLUE_RAMP[4]!, 520, 'L2_GroundUnits', includeNormals),
    bakeGenericTurretWreck('boss_c5_turret_wreck_1', 44, 88, 1, C5_SILVER_BLUE_RAMP[4]!, 521, 'L2_GroundUnits', includeNormals),
    ...bakeCoreSet({
      prefix: 'boss_c5',
      w: 56,
      h: 56,
      shutterW: 24,
      shutterH: 48,
      frameRamp: C5_SILVER_BLUE_RAMP,
      shutterRamp: STEEL_RAMP,
      reactorRamp: COBALT_CORE_RAMP,
      style: 'twin_gun_dome',
      layer: 'L2_GroundUnits',
      seed: 530,
      includeNormals,
    }),
  ];
}
