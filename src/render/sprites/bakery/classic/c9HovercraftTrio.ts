import { POWER } from '../../../palette';
import { Px2x, type BakedSprite2x, type Pt2 } from '../px2x';
import {
  AMBER_CORE_RAMP,
  B,
  C9_CRIMSON_RAMP,
  C9_EMERALD_RAMP,
  C9_SKIRT_RAMP,
  E,
  STEEL_RAMP,
  bakeCoreSet,
  bakeGenericScar,
  bakeGenericSplitHulk,
  bakeGenericTurretWreck,
  paintSocketWell,
} from './shared';

export const CLASSIC_C9_BOSS_SPRITE_IDS = [
  'boss_c9_hull',
  'boss_c9_hulk_split',
  'boss_c9_wake_0',
  'boss_c9_wake_1',
  'boss_c9_hull_scar_1',
  'boss_c9_hull_scar_2',
  'boss_c9_hull_scar_3',
  'boss_c9_escort_l',
  'boss_c9_escort_r',
  'boss_c9_gun_l',
  'boss_c9_gun_r',
  'boss_c9_turret_wreck',
  'boss_c9_turret_wreck_1',
  'boss_c9_core_bay',
  'boss_c9_shutter_left',
  'boss_c9_shutter_right',
  'boss_c9_core_locked',
  'boss_c9_core_exposed',
] as const;

// ─────────────────────────────────────────────────────────────────────────────
// Stage 9 Boss: `boss_c9_hovercraft_trio` — Crimson & Emerald Ice-Hovercraft Trio (256×184)
// Ground-truth: `boss_s9.png`
// Sockets: core(128,96), escort_l(28,124), escort_r(228,124), gun_l(76,48), gun_r(180,48)
// ─────────────────────────────────────────────────────────────────────────────

function paintHovercraftBody(
  px: Px2x,
  x: number,
  y: number,
  w: number,
  h: number,
  isEscort: boolean,
): void {
  const pad = isEscort ? 3 : 6;
  // 1. Chunky black segmented rubber hovercraft skirt (`boss_s9.png`)
  const skirt: Pt2[] = [
    [x + 14, y],
    [x + w - 14, y],
    [x + w, y + 14],
    [x + w, y + h - 14],
    [x + w - 14, y + h],
    [x + 14, y + h],
    [x, y + h - 14],
    [x, y + 14],
  ];
  px.shadePoly(skirt, C9_SKIRT_RAMP, { baseHeight: 0.62, specPower: 12, camberX: 0.4, camberY: 0.3 });

  // 2. Iconic glowing neon emerald-green & amber-gold segmented air-cushion plenum ring (`boss_s9.png`!)
  const ring: Pt2[] = [
    [x + 14, y + pad],
    [x + w - 14, y + pad],
    [x + w - pad, y + 14],
    [x + w - pad, y + h - 14],
    [x + w - 14, y + h - pad],
    [x + 14, y + h - pad],
    [x + pad, y + h - 14],
    [x + pad, y + 14],
  ];
  px.shadePoly(ring, C9_EMERALD_RAMP, { baseHeight: 0.78, specPower: 20, camberX: 0.35, camberY: 0.35 });
  // Amber-gold radial cushion ribs around the emerald ring
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    const rx = x + w * 0.5 + Math.cos(a) * (w * 0.42);
    const ry = y + h * 0.5 + Math.sin(a) * (h * 0.42);
    px.rect(rx - 2, ry - 2, 4, 4, POWER.gold, 255, 0.86);
  }

  // 3. Stepped bold crimson-scarlet armored superstructure (`boss_s9.png`!)
  const inX = x + (isEscort ? 9 : 18);
  const inY = y + (isEscort ? 10 : 18);
  const inW = w - (isEscort ? 18 : 36);
  const inH = h - (isEscort ? 20 : 36);
  px.bevelPlate(inX, inY, inW, inH, C9_CRIMSON_RAMP, isEscort ? 2 : 3, 0.88, 20);
  // Twin armored amber-trimmed intake prows fore & aft
  const prowW = isEscort ? 6 : 12;
  for (const pxOff of [inX + 4, inX + inW - 4 - prowW]) {
    px.bevelPlate(pxOff, y + 2, prowW, isEscort ? 14 : 22, C9_CRIMSON_RAMP, 1, 0.9, 18);
    px.bevelPlate(pxOff, y + h - (isEscort ? 16 : 24), prowW, isEscort ? 14 : 22, C9_CRIMSON_RAMP, 1, 0.9, 18);
    px.rect(pxOff + 2, y + h - 8, prowW - 4, 6, POWER.gold, 255, 0.92);
  }
  // Lateral radiator ribs
  for (let ry = inY + 8; ry < inY + inH - 8; ry += isEscort ? 8 : 12) {
    px.rect(inX - 4, ry, 6, 4, C9_CRIMSON_RAMP[3]!, 255, 0.86);
    px.rect(inX + inW - 2, ry, 6, 4, C9_CRIMSON_RAMP[3]!, 255, 0.86);
  }
}

export function bakeBossC9HovercraftTrio(includeNormals: boolean): BakedSprite2x[] {
  const hull = new Px2x(256, 184, includeNormals);

  // Structural armored wing-bridge arms linking central command hovercraft to escort hovercraft at (28,124) & (228,124)
  hull.bevelPlate(16, 102, 224, 34, C9_SKIRT_RAMP, 2, 0.66, 14);
  hull.bevelPlate(20, 108, 216, 20, C9_CRIMSON_RAMP, 2, 0.78, 18);
  for (const x of [36, 52, 200, 216]) {
    hull.rect(x, 112, 8, 12, C9_EMERALD_RAMP[2]!, 255, 0.84);
  }

  // Central Command Hovercraft (`x=52..204, y=8..176`, `152×168` 2×)
  paintHovercraftBody(hull, 52, 8, 152, 168, false);

  // Twin upper deck gun sockets at gun_l(76,48) & gun_r(180,48)
  paintSocketWell(hull, 76, 48, 14, C9_CRIMSON_RAMP);
  paintSocketWell(hull, 180, 48, 14, C9_CRIMSON_RAMP);

  // Central iconic amber-orange framed square core bay at (128, 96) — 56×56
  hull.bevelPlate(96, 64, 64, 64, AMBER_CORE_RAMP, 3, 0.9, 20);
  hull.rect(100, 68, 56, 56, B.charDeep, 255, 0.2);

  hull.outline(E.outline, 1, false);

  // 2-frame glacial snow-spray & hover cushion downdraft (`34×156`, under_hull mirrored L/R)
  const wakes = ([0, 1] as const).map((frame) => {
    const px = new Px2x(34, 156, includeNormals);
    const phase = frame * 5;
    for (let y = 0; y < 156; y++) {
      const ripple = Math.sin((y + phase) * 0.45);
      for (let x = 0; x < 34; x++) {
        const edge = 1 - Math.abs(x - 18) / 14;
        if (edge <= 0) continue;
        const a = Math.round(edge * (110 + ripple * 45));
        if (a < 20) continue;
        px.set(x, y, edge > 0.6 ? 0xc8f4ff : 0x6ee6ff, a, 0.25);
      }
    }
    return px.finalize(`boss_c9_wake_${frame}`, 'L2_GroundUnits', 0.5, 0.5, 2, includeNormals);
  });

  // Flanking crimson-and-emerald armored Escort Hovercraft wings (`56×88` 2×, `boss_s9.png`!)
  const escorts = ([false, true] as const).map((isRight) => {
    const px = new Px2x(56, 88, includeNormals);
    paintHovercraftBody(px, 2, 2, 52, 84, true);
    // Mini amber cross-hatch deck turret core on each escort
    px.bevelPlate(16, 30, 24, 26, AMBER_CORE_RAMP, 2, 0.92, 20);
    px.dome(27.5, 43, 6, 6, C9_EMERALD_RAMP, 0.96, 22);
    px.line(18, 43, 37, 43, E.outline, 255, 1);
    px.line(27, 32, 27, 54, E.outline, 255, 1);
    px.outline(E.outline, 1, false);
    return px.finalize(isRight ? 'boss_c9_escort_r' : 'boss_c9_escort_l', 'L2_GroundUnits', 0.5, 0.5, 2, includeNormals);
  });

  // Twin crimson-and-amber deck guns (`32×32`)
  const guns = ([false, true] as const).map((isRight) => {
    const px = new Px2x(32, 32, includeNormals);
    for (const bx of [9, 19]) {
      px.cylinder(bx, 16, 4.5, 14, 'vertical', STEEL_RAMP, 0.86, 22);
    }
    px.dome(15.5, 13, 11, 10, C9_CRIMSON_RAMP, 0.92, 22);
    px.dome(isRight ? 18 : 13, 11, 4, 4, C9_EMERALD_RAMP, 0.96, 24);
    px.outline(E.outline, 1, false);
    return px.finalize(isRight ? 'boss_c9_gun_r' : 'boss_c9_gun_l', 'L2_GroundUnits', 0.5, 0.5, 2, includeNormals);
  });

  return [
    hull.finalize('boss_c9_hull', 'L2_GroundUnits', 0.5, 0.5, 2, includeNormals),
    bakeGenericSplitHulk('boss_c9_hulk_split', 240, 172, C9_CRIMSON_RAMP, 909, 'L2_GroundUnits', includeNormals),
    ...wakes,
    bakeGenericScar('boss_c9_hull_scar_1', 86, 144, 1, C9_CRIMSON_RAMP[4]!, 910, 'L2_GroundUnits', includeNormals),
    bakeGenericScar('boss_c9_hull_scar_2', 86, 144, 2, C9_CRIMSON_RAMP[4]!, 910, 'L2_GroundUnits', includeNormals),
    bakeGenericScar('boss_c9_hull_scar_3', 86, 144, 3, C9_CRIMSON_RAMP[4]!, 910, 'L2_GroundUnits', includeNormals),
    ...escorts,
    ...guns,
    bakeGenericTurretWreck('boss_c9_turret_wreck', 38, 38, 0, C9_CRIMSON_RAMP[4]!, 920, 'L2_GroundUnits', includeNormals),
    bakeGenericTurretWreck('boss_c9_turret_wreck_1', 38, 38, 1, C9_EMERALD_RAMP[2]!, 921, 'L2_GroundUnits', includeNormals),
    ...bakeCoreSet({
      prefix: 'boss_c9',
      w: 56,
      h: 56,
      shutterW: 24,
      shutterH: 48,
      frameRamp: AMBER_CORE_RAMP,
      shutterRamp: C9_CRIMSON_RAMP,
      reactorRamp: AMBER_CORE_RAMP,
      style: 'diamond_cross',
      layer: 'L2_GroundUnits',
      seed: 930,
      includeNormals,
    }),
  ];
}
