import { Px2x, type BakedSprite2x, type Pt2 } from '../px2x';
import {
  B,
  C3_COPPER_RAMP,
  C3_DECK_RAMP,
  C3_EMERALD_RAMP,
  CYAN_CORE_RAMP,
  E,
  STEEL_RAMP,
  WAKE_RAMP,
  bakeCoreSet,
  bakeGenericScar,
  bakeGenericSplitHulk,
  bakeGenericTurretWreck,
  paintSocketWell,
} from './shared';

export const CLASSIC_C3_BOSS_SPRITE_IDS = [
  'boss_c3_hull',
  'boss_c3_hulk_split',
  'boss_c3_wake_0',
  'boss_c3_wake_1',
  'boss_c3_hull_scar_1',
  'boss_c3_hull_scar_2',
  'boss_c3_hull_scar_3',
  'boss_c3_flak_l',
  'boss_c3_flak_r',
  'boss_c3_hatch',
  'boss_c3_turret_wreck',
  'boss_c3_turret_wreck_1',
  'boss_c3_core_bay',
  'boss_c3_shutter_left',
  'boss_c3_shutter_right',
  'boss_c3_core_locked',
  'boss_c3_core_exposed',
] as const;

// ─────────────────────────────────────────────────────────────────────────────
// Stage 3 Boss: `boss_c3_battleship` — Emerald Multi-Turret Dreadnought (296×208)
// Ground-truth: `boss_s3.png`
// Sockets: core(148,112), flak_fl(52,156), flak_fr(244,156), flak_rl(52,52), flak_rr(244,52), hatch(148,56)
// ─────────────────────────────────────────────────────────────────────────────

export function bakeBossC3Battleship(includeNormals: boolean): BakedSprite2x[] {
  const hull = new Px2x(296, 208, includeNormals);

  // Massive broad emerald-green battleship hull silhouette (`boss_s3.png`)
  const body: Pt2[] = [
    [22, 10],
    [273, 10],
    [288, 36],
    [288, 174],
    [268, 198],
    [186, 204],
    [109, 204],
    [27, 198],
    [7, 174],
    [7, 36],
  ];
  hull.shadePoly(body, C3_EMERALD_RAMP, { baseHeight: 0.72, specPower: 16, camberX: 0.35, camberY: 0.25 });

  // Inner recessed gun deck + iconic warm bronze/copper riveted deck runners (`boss_s3.png`)
  hull.bevelPlate(20, 18, 256, 172, C3_DECK_RAMP, 4, 0.78, 16);
  hull.bevelPlate(74, 22, 16, 164, C3_COPPER_RAMP, 2, 0.82, 16);
  hull.bevelPlate(206, 22, 16, 164, C3_COPPER_RAMP, 2, 0.82, 16);
  for (let y = 28; y <= 180; y += 14) {
    hull.rivet(81, y, E.rivet, C3_COPPER_RAMP[0]!);
    hull.rivet(213, y, E.rivet, C3_COPPER_RAMP[0]!);
  }

  // Scalloped semicircular deck armor blisters along inner edges (`boss_s3.png`)
  for (let y = 40; y <= 170; y += 26) {
    hull.dome(96, y, 10, 11, C3_EMERALD_RAMP, 0.86, 18);
    hull.dome(200, y, 10, 11, C3_EMERALD_RAMP, 0.86, 18);
  }
  // Tiny secondary twin broadside casemates along port & starboard flanks
  for (let y = 84; y <= 126; y += 14) {
    hull.bevelPlate(12, y - 4, 18, 8, C3_EMERALD_RAMP, 1, 0.84, 16);
    hull.bevelPlate(266, y - 4, 18, 8, C3_EMERALD_RAMP, 1, 0.84, 16);
  }

  // Stepped central emerald command superstructure spine & bow bridge
  hull.bevelPlate(104, 16, 88, 176, C3_EMERALD_RAMP, 3, 0.84, 18);
  hull.bevelPlate(116, 152, 64, 38, C3_EMERALD_RAMP, 3, 0.9, 20);
  hull.dome(148, 170, 22, 16, C3_DECK_RAMP, 0.86, 18);
  hull.panelSeam(108, 86, 188, 86, C3_EMERALD_RAMP[0]!, C3_EMERALD_RAMP[4]!);

  // 4 huge corner circular rotary flak nest wells
  for (const [sx, sy] of [
    [52, 156],
    [244, 156],
    [52, 52],
    [244, 52],
  ] as const) {
    paintSocketWell(hull, sx, sy, 20, C3_EMERALD_RAMP);
  }
  // Central deck hatch socket at (148, 56)
  hull.bevelPlate(122, 34, 52, 44, C3_DECK_RAMP, 2, 0.82, 16);
  // Central cyan reactor bay frame at (148, 112)
  hull.bevelPlate(116, 82, 64, 60, C3_EMERALD_RAMP, 3, 0.88, 20);
  hull.rect(120, 86, 56, 52, B.charDeep, 255, 0.2);

  hull.outline(E.outline, 1, false);

  // 2-frame tight-cropped sea wake strips (`32×188`, mirrored L/R)
  const wakes = ([0, 1] as const).map((frame) => {
    const px = new Px2x(32, 188, includeNormals);
    const phase = frame * 6;
    for (let y = 0; y < 188; y++) {
      const p = (187 - y) / 188;
      const crestX = 26 - p * 18;
      for (let x = 0; x < 32; x++) {
        const dx = Math.abs(x - crestX);
        const ripple = Math.sin((y + phase) * 0.4 + x * 0.25);
        if (dx < 5.5) {
          const a = Math.round((1 - dx / 5.5) * (155 + ripple * 45) * (0.45 + 0.55 * (1 - p * 0.35)));
          if (a > 18) px.set(x, y, dx < 2 ? WAKE_RAMP[2]! : dx < 3.8 ? WAKE_RAMP[1]! : WAKE_RAMP[0]!, a, 0.25);
        }
      }
    }
    return px.finalize(`boss_c3_wake_${frame}`, 'L2_GroundUnits', 0.5, 0.5, 2, includeNormals);
  });

  // Iconic circular spoked cross-bar emerald rotary flak nests (`40×40`)
  const flaks = ([false, true] as const).map((mirror) => {
    const px = new Px2x(40, 40, includeNormals);
    const c = 19.5;
    px.dome(c, c, 17.5, 17.5, C3_EMERALD_RAMP, 0.86, 18);
    px.dome(c, c, 13.5, 13.5, [B.charDeep, C3_DECK_RAMP[0]!, C3_DECK_RAMP[1]!], 0.45, 10);
    // Iconic rotary spoked cross-bar + twin flak barrels pointing DOWN (+Y)
    px.rect(5, 17, 30, 6, C3_EMERALD_RAMP[2]!, 255, 0.86);
    px.rect(17, 5, 6, 30, C3_EMERALD_RAMP[3]!, 255, 0.88);
    for (const bx of [13, 23]) {
      px.cylinder(bx, 18, 4.2, 18, 'vertical', STEEL_RAMP, 0.9, 22);
    }
    px.dome(c, c, 6.2, 6.2, C3_EMERALD_RAMP, 0.94, 22);
    px.set(mirror ? 22 : 17, 16, 0x6ee6ff, 255, 0.96);
    px.outline(E.outline, 1, false);
    return px.finalize(mirror ? 'boss_c3_flak_r' : 'boss_c3_flak_l', 'L2_GroundUnits', 0.5, 0.5, 2, includeNormals);
  });

  // Central deck hatch (`44×38`, dark oval armored hatch + twin bridge guns)
  const hatch = new Px2x(44, 38, includeNormals);
  hatch.bevelPlate(3, 3, 38, 32, C3_EMERALD_RAMP, 3, 0.86, 18);
  hatch.dome(21.5, 18.5, 13, 10, [B.charDeep, C3_DECK_RAMP[0]!, C3_DECK_RAMP[2]!], 0.6, 12);
  for (let y = 12; y <= 24; y += 4) {
    hatch.line(12, y, 31, y, C3_EMERALD_RAMP[4]!, 255, 1);
  }
  for (const bx of [12, 28]) {
    hatch.cylinder(bx, 24, 4, 12, 'vertical', STEEL_RAMP, 0.88, 20);
  }
  hatch.outline(E.outline, 1, false);

  return [
    hull.finalize('boss_c3_hull', 'L2_GroundUnits', 0.5, 0.5, 2, includeNormals),
    bakeGenericSplitHulk('boss_c3_hulk_split', 264, 184, C3_EMERALD_RAMP, 303, 'L2_GroundUnits', includeNormals),
    ...wakes,
    bakeGenericScar('boss_c3_hull_scar_1', 96, 160, 1, C3_EMERALD_RAMP[4]!, 310, 'L2_GroundUnits', includeNormals),
    bakeGenericScar('boss_c3_hull_scar_2', 96, 160, 2, C3_EMERALD_RAMP[4]!, 310, 'L2_GroundUnits', includeNormals),
    bakeGenericScar('boss_c3_hull_scar_3', 96, 160, 3, C3_EMERALD_RAMP[4]!, 310, 'L2_GroundUnits', includeNormals),
    ...flaks,
    hatch.finalize('boss_c3_hatch', 'L2_GroundUnits', 0.5, 0.5, 2, includeNormals),
    bakeGenericTurretWreck('boss_c3_turret_wreck', 38, 38, 0, C3_EMERALD_RAMP[4]!, 320, 'L2_GroundUnits', includeNormals),
    bakeGenericTurretWreck('boss_c3_turret_wreck_1', 38, 38, 1, C3_EMERALD_RAMP[4]!, 321, 'L2_GroundUnits', includeNormals),
    ...bakeCoreSet({
      prefix: 'boss_c3',
      w: 56,
      h: 52,
      shutterW: 24,
      shutterH: 44,
      frameRamp: C3_EMERALD_RAMP,
      shutterRamp: C3_DECK_RAMP,
      reactorRamp: CYAN_CORE_RAMP,
      style: 'winged_cyan',
      layer: 'L2_GroundUnits',
      seed: 330,
      includeNormals,
    }),
  ];
}
