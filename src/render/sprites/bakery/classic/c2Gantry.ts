import { FX } from '../../../palette';
import { Px2x, type BakedSprite2x } from '../px2x';
import {
  AMBER_CORE_RAMP,
  B,
  C2_GANTRY_RAMP,
  C2_TRIM_RAMP,
  E,
  STEEL_RAMP,
  bakeCoreSet,
  bakeGenericScar,
  bakeGenericSplitHulk,
  bakeGenericTurretWreck,
  mod,
  paintSocketWell,
} from './shared';

export const CLASSIC_C2_BOSS_SPRITE_IDS = [
  'boss_c2_hull',
  'boss_c2_hulk_split',
  'boss_c2_treads_0',
  'boss_c2_treads_1',
  'boss_c2_hull_scar_1',
  'boss_c2_hull_scar_2',
  'boss_c2_hull_scar_3',
  'boss_c2_turret_l',
  'boss_c2_turret_r',
  'boss_c2_tread_armor_l',
  'boss_c2_tread_armor_r',
  'boss_c2_turret_wreck',
  'boss_c2_turret_wreck_1',
  'boss_c2_core_bay',
  'boss_c2_shutter_left',
  'boss_c2_shutter_right',
  'boss_c2_core_locked',
  'boss_c2_core_exposed',
] as const;

// ─────────────────────────────────────────────────────────────────────────────
// Stage 2 Boss: `boss_c2_gantry` — Twin-Legged Gantry-Crawler Fortress (224×176)
// Ground-truth: `boss_s2.png`
// Sockets: core(112,80), turret_l(48,56), turret_r(176,56), tread_l(32,128), tread_r(192,128)
// ─────────────────────────────────────────────────────────────────────────────

export function bakeBossC2Gantry(includeNormals: boolean): BakedSprite2x[] {
  const hull = new Px2x(224, 176, includeNormals);

  // Massive outer track-leg gantry pylons (left x=14..56, right x=168..210, y=18..170)
  hull.bevelPlate(14, 18, 42, 152, C2_GANTRY_RAMP, 3, 0.78, 16);
  hull.bevelPlate(168, 18, 42, 152, C2_GANTRY_RAMP, 3, 0.78, 16);

  // Heavy stepped upper bridge beam spanning both legs (x=36..188, y=18..116)
  hull.bevelPlate(36, 18, 152, 98, C2_GANTRY_RAMP, 4, 0.76, 16);
  hull.bevelPlate(46, 24, 132, 86, C2_TRIM_RAMP, 3, 0.82, 18);

  // Iconic open under-gantry archway bay (x=58..166, y=118..176) with lower steel tie-beam girder
  hull.rect(56, 120, 112, 6, C2_GANTRY_RAMP[0]!, 255, 0.45);
  hull.rect(58, 144, 108, 5, E.steelDark, 255, 0.6);
  hull.rect(58, 145, 108, 2, E.warnRed, 255, 0.7);
  for (let x = 64; x < 160; x += 12) {
    hull.rect(x, 143, 4, 7, E.steel, 255, 0.72);
  }

  // Iconic hazard checkerboard strip on right lower gantry leg & warning triangles (`boss_s2.png`)
  for (let row = 0; row < 4; row++) {
    for (let col = 0; col < 8; col++) {
      const bright = ((row + col) & 1) === 0;
      hull.rect(172 + col * 4, 142 + row * 4, 4, 4, bright ? FX.flashCream : E.outline, 255, 0.82);
    }
  }
  for (const tx of [35, 189]) {
    hull.fillPoly(
      [
        [tx, 114],
        [tx - 6, 122],
        [tx + 6, 122],
      ],
      E.warnRed,
      255,
      0.86,
    );
  }

  // Upper radiator cooling louvers across the gantry brow
  for (let x = 62; x <= 160; x += 6) {
    hull.rect(x, 22, 3, 14, C2_GANTRY_RAMP[0]!, 255, 0.35);
    hull.rect(x + 3, 22, 2, 14, C2_GANTRY_RAMP[4]!, 255, 0.76);
  }
  // Upper rear twin dark armored turret bolster arches (`boss_s2.png`)
  for (const sx of [48, 176]) {
    hull.bevelPlate(sx - 20, 8, 40, 18, STEEL_RAMP, 2, 0.86, 20);
    hull.panelSeam(sx - 16, 16, sx + 16, 16, E.steelDeep, E.steelHi);
  }

  // Panel seams & rivets along leg pylons
  for (let y = 32; y <= 156; y += 18) {
    hull.rivet(18, y, E.rivet, C2_GANTRY_RAMP[0]!);
    hull.rivet(202, y, E.rivet, C2_GANTRY_RAMP[0]!);
  }

  // Hardpoint sockets: turret_l(48,56), turret_r(176,56), tread_l(32,128), tread_r(192,128)
  paintSocketWell(hull, 48, 56, 16, C2_GANTRY_RAMP);
  paintSocketWell(hull, 176, 56, 16, C2_GANTRY_RAMP);
  hull.bevelPlate(18, 108, 28, 40, STEEL_RAMP, 2, 0.72, 16);
  hull.bevelPlate(178, 108, 28, 40, STEEL_RAMP, 2, 0.72, 16);

  // Recessed central square amber core bay at (112, 80) — 56×52
  hull.bevelPlate(80, 50, 64, 60, STEEL_RAMP, 3, 0.86, 20);
  hull.rect(84, 54, 56, 52, B.charDeep, 255, 0.22);

  hull.outline(E.outline, 1, false);

  // 2-frame tight-cropped single-side animated crawler treads (`28×148`, mirrored L/R)
  const treads = ([0, 1] as const).map((frame) => {
    const px = new Px2x(28, 148, includeNormals);
    const phase = frame * 4;
    for (let y = 0; y < 148; y++) {
      const link = mod(y + phase, 8);
      for (let x = 0; x < 28; x++) {
        const edge = x === 0 || x === 27 || y === 0 || y === 147;
        const hex = edge
          ? E.outline
          : x <= 2 || x >= 25
            ? E.steelDark
            : link === 0
              ? E.steelLight
              : link <= 2
                ? E.steel
                : link <= 4
                  ? E.treadLight
                  : E.tread;
        px.set(x, y, hex, 255, link <= 1 ? 0.76 : 0.4);
      }
    }
    return px.finalize(`boss_c2_treads_${frame}`, 'L2_GroundUnits', 0.5, 0.5, 2, includeNormals);
  });

  // Upper twin-barrel gantry sponson turrets (`36×36`)
  const turrets = ([false, true] as const).map((mirror) => {
    const px = new Px2x(36, 36, includeNormals);
    for (const bx of [10, 20]) {
      px.cylinder(bx, 18, 5, 16, 'vertical', STEEL_RAMP, 0.82, 20);
      px.rect(bx + 1, 32, 3, 2, E.muzzle, 255, 0.2);
    }
    px.bevelPlate(6, 5, 24, 18, C2_GANTRY_RAMP, 3, 0.88, 18);
    px.dome(17.5, 14, 10, 9, C2_TRIM_RAMP, 0.92, 20);
    px.rect(mirror ? 21 : 10, 8, 5, 4, E.warnRed, 255, 0.92);
    px.outline(E.outline, 1, false);
    return px.finalize(mirror ? 'boss_c2_turret_r' : 'boss_c2_turret_l', 'L2_GroundUnits', 0.5, 0.5, 2, includeNormals);
  });

  // Lower crawler leg armored gun pods (`34×48`)
  const legArmor = ([false, true] as const).map((mirror) => {
    const px = new Px2x(34, 48, includeNormals);
    px.bevelPlate(3, 3, 28, 42, C2_GANTRY_RAMP, 3, 0.86, 18);
    px.bevelPlate(7, 8, 20, 22, STEEL_RAMP, 2, 0.9, 20);
    // Recessed dual rotary vents & lower leg muzzle
    px.dome(16.5, 19, 7, 7, [B.charDeep, C2_GANTRY_RAMP[1]!, C2_GANTRY_RAMP[3]!], 0.8, 16);
    px.rect(12, 34, 10, 10, E.steelDark, 255, 0.72);
    px.rect(14, 38, 6, 5, E.muzzle, 255, 0.25);
    // Side hazard stripe
    for (let y = 10; y < 34; y += 6) {
      px.rect(mirror ? 26 : 5, y, 3, 3, E.hazard, 255, 0.88);
    }
    px.outline(E.outline, 1, false);
    return px.finalize(mirror ? 'boss_c2_tread_armor_r' : 'boss_c2_tread_armor_l', 'L2_GroundUnits', 0.5, 0.5, 2, includeNormals);
  });

  return [
    hull.finalize('boss_c2_hull', 'L2_GroundUnits', 0.5, 0.5, 2, includeNormals),
    bakeGenericSplitHulk('boss_c2_hulk_split', 224, 176, C2_GANTRY_RAMP, 202, 'L2_GroundUnits', includeNormals),
    ...treads,
    bakeGenericScar('boss_c2_hull_scar_1', 80, 140, 1, C2_GANTRY_RAMP[4]!, 210, 'L2_GroundUnits', includeNormals),
    bakeGenericScar('boss_c2_hull_scar_2', 80, 140, 2, C2_GANTRY_RAMP[4]!, 210, 'L2_GroundUnits', includeNormals),
    bakeGenericScar('boss_c2_hull_scar_3', 80, 140, 3, C2_GANTRY_RAMP[4]!, 210, 'L2_GroundUnits', includeNormals),
    ...turrets,
    ...legArmor,
    bakeGenericTurretWreck('boss_c2_turret_wreck', 34, 34, 0, C2_GANTRY_RAMP[4]!, 220, 'L2_GroundUnits', includeNormals),
    bakeGenericTurretWreck('boss_c2_turret_wreck_1', 34, 34, 1, C2_GANTRY_RAMP[4]!, 221, 'L2_GroundUnits', includeNormals),
    ...bakeCoreSet({
      prefix: 'boss_c2',
      w: 56,
      h: 52,
      shutterW: 24,
      shutterH: 44,
      frameRamp: STEEL_RAMP,
      shutterRamp: C2_TRIM_RAMP,
      reactorRamp: AMBER_CORE_RAMP,
      style: 'turbine',
      layer: 'L2_GroundUnits',
      seed: 230,
      includeNormals,
    }),
  ];
}
