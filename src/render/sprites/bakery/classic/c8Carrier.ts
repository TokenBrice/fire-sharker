import { FX } from '../../../palette';
import { Px2x, type BakedSprite2x, type Pt2 } from '../px2x';
import {
  AMBER_CORE_RAMP,
  B,
  C3_EMERALD_RAMP,
  C8_CHARCOAL_RAMP,
  C8_MAROON_RAMP,
  C8_SPINE_RAMP,
  E,
  STEEL_RAMP,
  WAKE_RAMP,
  bakeCoreSet,
  bakeGenericScar,
  bakeGenericSplitHulk,
  bakeGenericTurretWreck,
  paintSocketWell,
} from './shared';

export const CLASSIC_C8_BOSS_SPRITE_IDS = [
  'boss_c8_hull',
  'boss_c8_hulk_split',
  'boss_c8_wake_0',
  'boss_c8_wake_1',
  'boss_c8_hull_scar_1',
  'boss_c8_hull_scar_2',
  'boss_c8_hull_scar_3',
  'boss_c8_hatch_l',
  'boss_c8_hatch_r',
  'boss_c8_turret_wreck',
  'boss_c8_turret_wreck_1',
  'boss_c8_core_bay',
  'boss_c8_shutter_left',
  'boss_c8_shutter_right',
  'boss_c8_core_locked',
  'boss_c8_core_exposed',
] as const;

// ─────────────────────────────────────────────────────────────────────────────
// Stage 8 Boss: `boss_c8_carrier` — Maroon & Charcoal Twin-Runway Supercarrier (336×216)
// Ground-truth: `boss_s8.png`
// Sockets: core(168,108), hatch_fl(76,160), hatch_fr(260,160), hatch_rl(76,56), hatch_rr(260,56)
// ─────────────────────────────────────────────────────────────────────────────

export function bakeBossC8Carrier(includeNormals: boolean): BakedSprite2x[] {
  const hull = new Px2x(336, 216, includeNormals);

  // Massive broad maroon-and-charcoal twin-runway supercarrier flight deck (`boss_s8.png`)
  const deck: Pt2[] = [
    [16, 12],
    [319, 12],
    [328, 30],
    [328, 186],
    [310, 204],
    [25, 204],
    [7, 186],
    [7, 30],
  ];
  hull.shadePoly(deck, C8_MAROON_RAMP, { baseHeight: 0.72, specPower: 14, camberX: 0.25, camberY: 0.22 });

  // Corrugated lengthwise maroon & charcoal runway grooves on left & right flight decks (`boss_s8.png`)
  for (let x = 22; x <= 312; x += 6) {
    if (x >= 114 && x <= 220) continue;
    hull.rect(x, 18, 2, 180, C8_CHARCOAL_RAMP[0]!, 255, 0.36);
    hull.rect(x + 2, 18, 2, 180, C8_MAROON_RAMP[3]!, 255, 0.76);
  }
  // Dashed pale khaki runway centerlines on port & starboard runways (`boss_s8.png`)
  for (const rx of [64, 270]) {
    for (let y = 22; y <= 186; y += 18) {
      hull.rect(rx, y, 4, 10, C8_SPINE_RAMP[4]!, 255, 0.84);
    }
  }
  // Outer armored khaki-olive gunwale catwalks
  hull.bevelPlate(10, 20, 10, 176, C8_SPINE_RAMP, 1, 0.82, 16);
  hull.bevelPlate(316, 20, 10, 176, C8_SPINE_RAMP, 1, 0.82, 16);

  // Central olive-khaki armored island spine with diagonal chevron markings (`boss_s8.png`)
  const spine: Pt2[] = [
    [118, 8],
    [217, 8],
    [224, 24],
    [224, 188],
    [194, 206],
    [141, 206],
    [111, 188],
    [111, 24],
  ];
  hull.shadePoly(spine, C8_SPINE_RAMP, { baseHeight: 0.84, specPower: 18, camberX: 0.35, camberY: 0.25 });
  for (let y = 20; y <= 184; y += 16) {
    hull.line(120, y, 134, y + 10, C8_SPINE_RAMP[0]!, 255, 2);
    hull.line(215, y, 201, y + 10, C8_SPINE_RAMP[0]!, 255, 2);
  }
  // Armored grille blast deflectors at bow & stern of spine
  for (const gy of [18, 182]) {
    hull.rect(144, gy, 48, 14, B.charDeep, 255, 0.35);
    for (let x = 148; x < 190; x += 5) {
      hull.rect(x, gy + 2, 2, 10, C8_SPINE_RAMP[3]!, 255, 0.78);
    }
  }

  // 4 Circular pop-up deck turret hatch wells at (±46, ±26) -> (76,160), (260,160), (76,56), (260,56)
  for (const [sx, sy] of [
    [76, 160],
    [260, 160],
    [76, 56],
    [260, 56],
  ] as const) {
    paintSocketWell(hull, sx, sy, 19, C8_SPINE_RAMP);
  }

  // Central spiral core bay at (168, 108) — 60×56
  hull.bevelPlate(134, 76, 68, 64, C8_CHARCOAL_RAMP, 3, 0.88, 18);
  hull.rect(138, 80, 60, 56, B.charDeep, 255, 0.2);

  hull.outline(E.outline, 1, false);

  // 2-frame ocean supercarrier wake strips (`30×196`, under_hull mirrored L/R)
  const wakes = ([0, 1] as const).map((frame) => {
    const px = new Px2x(30, 196, includeNormals);
    const phase = frame * 6;
    for (let y = 0; y < 196; y++) {
      const p = (195 - y) / 196;
      const cx = 24 - p * 16;
      for (let x = 0; x < 30; x++) {
        const dx = Math.abs(x - cx);
        if (dx < 5.2) {
          const a = Math.round((1 - dx / 5.2) * (150 + Math.sin((y + phase) * 0.38) * 40) * (0.45 + 0.55 * (1 - p * 0.35)));
          if (a > 18) px.set(x, y, dx < 2 ? WAKE_RAMP[2]! : dx < 3.5 ? WAKE_RAMP[1]! : WAKE_RAMP[0]!, a, 0.25);
        }
      }
    }
    return px.finalize(`boss_c8_wake_${frame}`, 'L2_GroundUnits', 0.5, 0.5, 2, includeNormals);
  });

  // Circular shuttered pop-up carrier deck hatches (`40×40`, `boss_s8.png`)
  const hatches = ([false, true] as const).map((mirror) => {
    const px = new Px2x(40, 40, includeNormals);
    const c = 19.5;
    px.dome(c, c, 17.5, 17.5, C8_SPINE_RAMP, 0.86, 18);
    px.dome(c, c, 13.5, 13.5, C3_EMERALD_RAMP, 0.88, 20);
    for (const bx of [13, 23]) {
      px.cylinder(bx, 18, 4.2, 18, 'vertical', STEEL_RAMP, 0.9, 22);
    }
    px.dome(c, 16, 7.5, 7, C8_MAROON_RAMP, 0.94, 20);
    px.set(mirror ? 22 : 16, 14, FX.flashCream, 255, 0.96);
    px.outline(E.outline, 1, false);
    return px.finalize(mirror ? 'boss_c8_hatch_r' : 'boss_c8_hatch_l', 'L2_GroundUnits', 0.5, 0.5, 2, includeNormals);
  });

  return [
    hull.finalize('boss_c8_hull', 'L2_GroundUnits', 0.5, 0.5, 2, includeNormals),
    bakeGenericSplitHulk('boss_c8_hulk_split', 296, 188, C8_MAROON_RAMP, 808, 'L2_GroundUnits', includeNormals),
    ...wakes,
    bakeGenericScar('boss_c8_hull_scar_1', 104, 168, 1, C8_SPINE_RAMP[4]!, 810, 'L2_GroundUnits', includeNormals),
    bakeGenericScar('boss_c8_hull_scar_2', 104, 168, 2, C8_SPINE_RAMP[4]!, 810, 'L2_GroundUnits', includeNormals),
    bakeGenericScar('boss_c8_hull_scar_3', 104, 168, 3, C8_SPINE_RAMP[4]!, 810, 'L2_GroundUnits', includeNormals),
    ...hatches,
    bakeGenericTurretWreck('boss_c8_turret_wreck', 36, 36, 0, C8_MAROON_RAMP[4]!, 820, 'L2_GroundUnits', includeNormals),
    bakeGenericTurretWreck('boss_c8_turret_wreck_1', 36, 36, 1, C8_SPINE_RAMP[4]!, 821, 'L2_GroundUnits', includeNormals),
    ...bakeCoreSet({
      prefix: 'boss_c8',
      w: 60,
      h: 56,
      shutterW: 26,
      shutterH: 48,
      frameRamp: C8_SPINE_RAMP,
      shutterRamp: C8_CHARCOAL_RAMP,
      reactorRamp: AMBER_CORE_RAMP,
      style: 'spiral',
      layer: 'L2_GroundUnits',
      seed: 830,
      includeNormals,
    }),
  ];
}
