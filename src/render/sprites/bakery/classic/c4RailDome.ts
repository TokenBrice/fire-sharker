import { FX } from '../../../palette';
import { Px2x, type BakedSprite2x, type Pt2 } from '../px2x';
import {
  AMBER_CORE_RAMP,
  B,
  C4_BRONZE_RAMP,
  C4_IRON_RAMP,
  E,
  STEEL_RAMP,
  bakeCoreSet,
  bakeGenericScar,
  bakeGenericSplitHulk,
  bakeGenericTurretWreck,
  paintSocketWell,
} from './shared';

export const CLASSIC_C4_BOSS_SPRITE_IDS = [
  'boss_c4_hull',
  'boss_c4_hulk_split',
  'boss_c4_bogie_0',
  'boss_c4_bogie_1',
  'boss_c4_hull_scar_1',
  'boss_c4_hull_scar_2',
  'boss_c4_hull_scar_3',
  'boss_c4_armor_l',
  'boss_c4_armor_r',
  'boss_c4_cannon_l',
  'boss_c4_cannon_r',
  'boss_c4_turret_wreck',
  'boss_c4_turret_wreck_1',
  'boss_c4_core_bay',
  'boss_c4_shutter_left',
  'boss_c4_shutter_right',
  'boss_c4_core_locked',
  'boss_c4_core_exposed',
] as const;

// ─────────────────────────────────────────────────────────────────────────────
// Stage 4 Boss: `boss_c4_rail_dome` — Domed Olive-Brown Rail Cannon Fortress (216×184)
// Ground-truth: `boss_s4.png`
// Sockets: core(108,88), armor_l(40,64), armor_r(176,64), cannon_l(56,140), cannon_r(160,140)
// ─────────────────────────────────────────────────────────────────────────────

export function bakeBossC4RailDome(includeNormals: boolean): BakedSprite2x[] {
  const hull = new Px2x(216, 184, includeNormals);

  // Top arched ribbed rail-car exhaust cowling (`boss_s4.png`)
  const cowl: Pt2[] = [
    [48, 8],
    [167, 8],
    [186, 26],
    [194, 152],
    [172, 174],
    [43, 174],
    [21, 152],
    [29, 26],
  ];
  hull.shadePoly(cowl, C4_IRON_RAMP, { baseHeight: 0.74, specPower: 16, camberX: 0.45, camberY: 0.3 });

  // Ribbed top exhaust fins
  for (let x = 52; x <= 162; x += 7) {
    hull.rect(x, 11, 3, 14, C4_IRON_RAMP[0]!, 255, 0.35);
    hull.rect(x + 3, 11, 2, 14, C4_IRON_RAMP[4]!, 255, 0.8);
  }

  // Heavy domed octagonal central carapace
  hull.bevelPlate(36, 28, 144, 118, C4_IRON_RAMP, 4, 0.82, 18);
  hull.dome(108, 86, 46, 44, C4_IRON_RAMP, 0.88, 20);
  // Lower heavy rail-bumper cowcatcher & twin cannon bolsters
  hull.bevelPlate(32, 126, 152, 42, C4_IRON_RAMP, 3, 0.8, 18);
  hull.bevelPlate(74, 146, 68, 24, STEEL_RAMP, 2, 0.84, 20);
  // Glowing red rail sensor light below central dome (`boss_s4.png`)
  hull.rect(86, 134, 44, 8, B.charDeep, 255, 0.4);
  hull.dome(108, 138, 4.5, 4.0, [E.warnRedDark, E.warnRed, FX.flashCream], 0.94, 24, E.warnRed);

  // Side armor mounting brackets (40,64) & (176,64)
  hull.bevelPlate(24, 38, 30, 52, STEEL_RAMP, 2, 0.76, 16);
  hull.bevelPlate(162, 38, 30, 52, STEEL_RAMP, 2, 0.76, 16);
  // Forward cannon sockets (56,140) & (160,140)
  paintSocketWell(hull, 56, 140, 18, C4_IRON_RAMP);
  paintSocketWell(hull, 160, 140, 18, C4_IRON_RAMP);

  // Central circular dome core well at (108, 88) — 60×60
  hull.bevelPlate(74, 54, 68, 68, STEEL_RAMP, 3, 0.88, 20);
  hull.rect(78, 58, 60, 60, B.charDeep, 255, 0.22);

  hull.outline(E.outline, 1, false);

  // 2-frame rail wheel bogies (`26×164`, under_hull mirrored L/R)
  const bogies = ([0, 1] as const).map((frame) => {
    const px = new Px2x(26, 164, includeNormals);
    px.rect(5, 4, 16, 156, E.steelDeep, 255, 0.45);
    for (let y = 12 + frame * 8; y < 152; y += 20) {
      px.bevelPlate(2, y, 22, 12, STEEL_RAMP, 2, 0.78, 20);
      px.rect(10, y + 4, 6, 4, E.hazard, 255, 0.86);
    }
    px.outline(E.outline, 1, false);
    return px.finalize(`boss_c4_bogie_${frame}`, 'L2_GroundUnits', 0.5, 0.5, 2, includeNormals);
  });

  // Flanking slatted amber/olive side armor plates (`30×52`, `boss_s4.png` vertical slatted vents!)
  const armors = ([false, true] as const).map((mirror) => {
    const px = new Px2x(30, 52, includeNormals);
    px.bevelPlate(3, 3, 24, 46, C4_IRON_RAMP, 2, 0.86, 18);
    px.rect(7, 7, 16, 38, B.charDeep, 255, 0.35);
    for (let y = 9; y <= 41; y += 4) {
      px.rect(8, y, 14, 2, C4_BRONZE_RAMP[3]!, 255, 0.86);
      px.set(mirror ? 9 : 20, y, C4_BRONZE_RAMP[4]!, 255, 0.92);
    }
    px.rivet(5, 5, E.rivet, C4_IRON_RAMP[0]!);
    px.rivet(23, 45, E.rivet, C4_IRON_RAMP[0]!);
    px.outline(E.outline, 1, false);
    return px.finalize(mirror ? 'boss_c4_armor_r' : 'boss_c4_armor_l', 'L2_GroundUnits', 0.5, 0.5, 2, includeNormals);
  });

  // Heavy forward rail cannon turrets (`38×40`, recessed circular crimson-lit bores)
  const cannons = ([false, true] as const).map((mirror) => {
    const px = new Px2x(38, 40, includeNormals);
    px.cylinder(12, 18, 14, 18, 'vertical', C4_IRON_RAMP, 0.88, 20);
    px.bevelPlate(10, 31, 18, 5, STEEL_RAMP, 1, 0.92, 22);
    px.dome(18.5, 16, 13, 12, C4_IRON_RAMP, 0.9, 20);
    px.dome(18.5, 16, 7, 7, [B.charDeep, E.warnRedDark, E.warnRed], 0.72, 16);
    px.rivet(mirror ? 26 : 10, 10, E.rivet, C4_IRON_RAMP[0]!);
    px.outline(E.outline, 1, false);
    return px.finalize(mirror ? 'boss_c4_cannon_r' : 'boss_c4_cannon_l', 'L2_GroundUnits', 0.5, 0.5, 2, includeNormals);
  });

  return [
    hull.finalize('boss_c4_hull', 'L2_GroundUnits', 0.5, 0.5, 2, includeNormals),
    bakeGenericSplitHulk('boss_c4_hulk_split', 216, 184, C4_IRON_RAMP, 404, 'L2_GroundUnits', includeNormals),
    ...bogies,
    bakeGenericScar('boss_c4_hull_scar_1', 76, 144, 1, C4_IRON_RAMP[4]!, 410, 'L2_GroundUnits', includeNormals),
    bakeGenericScar('boss_c4_hull_scar_2', 76, 144, 2, C4_IRON_RAMP[4]!, 410, 'L2_GroundUnits', includeNormals),
    bakeGenericScar('boss_c4_hull_scar_3', 76, 144, 3, C4_IRON_RAMP[4]!, 410, 'L2_GroundUnits', includeNormals),
    ...armors,
    ...cannons,
    bakeGenericTurretWreck('boss_c4_turret_wreck', 34, 34, 0, C4_IRON_RAMP[4]!, 420, 'L2_GroundUnits', includeNormals),
    bakeGenericTurretWreck('boss_c4_turret_wreck_1', 34, 34, 1, C4_IRON_RAMP[4]!, 421, 'L2_GroundUnits', includeNormals),
    ...bakeCoreSet({
      prefix: 'boss_c4',
      w: 60,
      h: 60,
      shutterW: 26,
      shutterH: 50,
      frameRamp: C4_IRON_RAMP,
      shutterRamp: STEEL_RAMP,
      reactorRamp: AMBER_CORE_RAMP,
      style: 'domed_eye',
      layer: 'L2_GroundUnits',
      seed: 430,
      includeNormals,
    }),
  ];
}
