import { AIRFRAME, FX, POWER } from '../../../palette';
import { Px2x, type BakedSprite2x, type Pt2 } from '../px2x';
import {
  AMBER_CORE_RAMP,
  B,
  C7_GOLD_RAMP,
  C7_SILVER_RAMP,
  E,
  GLASS_RAMP,
  STEEL_RAMP,
  bakeCoreSet,
  bakeGenericScar,
  bakeGenericSplitHulk,
  bakeGenericTurretWreck,
  paintSocketWell,
} from './shared';

export const CLASSIC_C7_BOSS_SPRITE_IDS = [
  'boss_c7_hull',
  'boss_c7_hulk_split',
  'boss_c7_thruster_0',
  'boss_c7_thruster_1',
  'boss_c7_hull_scar_1',
  'boss_c7_hull_scar_2',
  'boss_c7_hull_scar_3',
  'boss_c7_wing_l',
  'boss_c7_wing_r',
  'boss_c7_turret_l',
  'boss_c7_turret_r',
  'boss_c7_turret_wreck',
  'boss_c7_turret_wreck_1',
  'boss_c7_core_bay',
  'boss_c7_shutter_left',
  'boss_c7_shutter_right',
  'boss_c7_core_locked',
  'boss_c7_core_exposed',
] as const;

// ─────────────────────────────────────────────────────────────────────────────
// Stage 7 Boss: `boss_c7_bomber_trio` — Silver-and-Gold Heavy Bomber Command Wing (328×184, L3 air)
// Ground-truth: `boss_s7.png`
// Sockets: core(164,100), wing_l(48,72), wing_r(280,72), turret_l(116,136), turret_r(212,136)
// ─────────────────────────────────────────────────────────────────────────────

function paintSilverGoldBomberUnit(
  px: Px2x,
  cx: number,
  topY: number,
  wingSpan: number,
  fuselageLen: number,
  isCommand: boolean,
): void {
  const halfW = wingSpan * 0.5;
  const wingY = topY + fuselageLen * 0.54;
  const wingChord = isCommand ? 52 : 24;

  // Straight-tapered silver bomber main wings (`boss_s7.png`)
  const wing: Pt2[] = [
    [cx - halfW, wingY - wingChord * 0.36],
    [cx + halfW, wingY - wingChord * 0.36],
    [cx + halfW - 6, wingY + wingChord * 0.56],
    [cx - halfW + 6, wingY + wingChord * 0.56],
  ];
  px.shadePoly(wing, C7_SILVER_RAMP, { baseHeight: 0.78, specPower: 26, camberX: 0.25, camberY: 0.42 });

  // Bold iconic vivid gold/yellow squadron wing bands & golden wingtips (`boss_s7.png`)
  const bandOff = isCommand ? [0.34, 0.74] : [0.42, 0.82];
  const bandW = isCommand ? 14 : 6;
  for (const frac of bandOff) {
    for (const sgn of [-1, 1] as const) {
      const bx = Math.round(cx + sgn * halfW * frac - bandW * 0.5);
      px.bevelPlate(bx, Math.round(wingY - wingChord * 0.34), bandW, Math.round(wingChord * 0.88), C7_GOLD_RAMP, 1, 0.82, 22);
    }
  }
  // Golden rounded wingtips
  px.dome(cx - halfW + 3, wingY + 3, isCommand ? 8 : 4, wingChord * 0.42, C7_GOLD_RAMP, 0.82, 24);
  px.dome(cx + halfW - 3, wingY + 3, isCommand ? 8 : 4, wingChord * 0.42, C7_GOLD_RAMP, 0.82, 24);

  // Horizontal rear tailplane (`-Y` top of sprite) with gold stripe
  const tailW = halfW * 0.48;
  const tailY = topY + (isCommand ? 22 : 11);
  px.bevelPlate(cx - tailW, tailY - (isCommand ? 10 : 5), tailW * 2, isCommand ? 20 : 10, C7_SILVER_RAMP, 2, 0.8, 22);
  px.bevelPlate(cx - tailW * 0.65, tailY - (isCommand ? 9 : 4), isCommand ? 10 : 5, isCommand ? 18 : 8, C7_GOLD_RAMP, 1, 0.84, 22);
  px.bevelPlate(cx + tailW * 0.65 - (isCommand ? 10 : 5), tailY - (isCommand ? 9 : 4), isCommand ? 10 : 5, isCommand ? 18 : 8, C7_GOLD_RAMP, 1, 0.84, 22);

  // Sleek cylindrical silver fuselage (`boss_s7.png`)
  const fW = isCommand ? 44 : 18;
  px.cylinder(cx - fW * 0.5, topY + 6, fW, fuselageLen - 12, 'vertical', C7_SILVER_RAMP, 0.88, 28);
  px.dome(cx, topY + fuselageLen - 10, fW * 0.5, isCommand ? 16 : 8, C7_SILVER_RAMP, 0.9, 28);
  // Gold fuselage band behind wings
  px.bevelPlate(cx - fW * 0.48, topY + (isCommand ? 42 : 20), fW * 0.96, isCommand ? 10 : 5, C7_GOLD_RAMP, 1, 0.9, 24);
  // Vertical tail fin spine
  px.bevelPlate(cx - (isCommand ? 4 : 2), topY + 2, isCommand ? 8 : 4, isCommand ? 34 : 16, C7_SILVER_RAMP, 1, 0.94, 26);

  // Twin protruding silver engine nacelles with golden cowls & spinning prop arcs!
  const engOff = isCommand ? 48 : 16;
  const engW = isCommand ? 16 : 8;
  const engH = isCommand ? 42 : 20;
  for (const sgn of [-1, 1] as const) {
    const ex = cx + sgn * engOff - engW * 0.5;
    const ey = wingY - (isCommand ? 6 : 2);
    px.cylinder(ex, ey, engW, engH, 'vertical', C7_SILVER_RAMP, 0.9, 26);
    px.bevelPlate(ex, ey + engH - (isCommand ? 8 : 4), engW, isCommand ? 6 : 3, C7_GOLD_RAMP, 1, 0.92, 24);
    // Crisp prop blur bar ahead of engine nose
    px.rect(ex - (isCommand ? 8 : 4), ey + engH + 1, engW + (isCommand ? 16 : 8), isCommand ? 3 : 2, AIRFRAME.prop, 210, 0.92);
  }

  // Glazed greenhouse nose cockpit facing DOWN (+Y)
  const capW = isCommand ? 26 : 10;
  const capH = isCommand ? 16 : 8;
  px.bevelPlate(cx - capW * 0.5, topY + fuselageLen - (isCommand ? 32 : 16), capW, capH, GLASS_RAMP, 1, 0.96, 28);
  px.line(cx, topY + fuselageLen - (isCommand ? 32 : 16), cx, topY + fuselageLen - (isCommand ? 16 : 8), C7_SILVER_RAMP[1]!, 255, 1);
}

export function bakeBossC7BomberTrio(includeNormals: boolean): BakedSprite2x[] {
  const hull = new Px2x(328, 184, includeNormals);

  // Central silver-and-gold Command Heavy Bomber (`196px` wingspan so flanking escort bombers at `±58, -10`
  // fly cleanly in an unmistakable 3-plane V-echelon Bomber Command Wing formation like `boss_s7.png`!)
  paintSilverGoldBomberUnit(hull, 164, 8, 196, 168, true);

  // Turret sockets at turret_l(116,136) & turret_r(212,136)
  paintSocketWell(hull, 116, 136, 13, C7_SILVER_RAMP);
  paintSocketWell(hull, 212, 136, 13, C7_SILVER_RAMP);

  // Central command reactor core bay at (164, 100) — 52×48
  hull.bevelPlate(134, 72, 60, 56, C7_GOLD_RAMP, 3, 0.9, 24);
  hull.rect(138, 76, 52, 48, B.charDeep, 255, 0.2);

  hull.outline(E.outline, 1, false);

  // 2-frame twin-engine contrail / exhaust streaks (`48×32`, under_hull mirrored L/R)
  const thrusters = ([0, 1] as const).map((frame) => {
    const px = new Px2x(48, 32, includeNormals);
    const len = frame === 0 ? 24 : 30;
    for (let y = 31; y >= 32 - len; y--) {
      const p = (31 - y) / len;
      const hw = 10 * (1 - p * 0.65);
      for (let x = 0; x < 48; x++) {
        const dx = Math.abs(x - 23.5) / Math.max(1, hw);
        if (dx > 1) continue;
        const a = Math.round((1 - dx) * (1 - p * 0.55) * 210);
        if (a < 18) continue;
        px.set(x, y, dx < 0.35 ? FX.flashWhite : POWER.goldHi, a, 0.5);
      }
    }
    return px.finalize(`boss_c7_thruster_${frame}`, 'L3_AirUnits', 0.5, 0.5, 2, includeNormals);
  });

  // Twin flanking silver-and-gold escort heavy bombers (`72×92` 2×, `boss_s7.png`!)
  const wings = ([false, true] as const).map((isRight) => {
    const px = new Px2x(72, 92, includeNormals);
    paintSilverGoldBomberUnit(px, 35.5, 6, 66, 80, false);
    px.outline(E.outline, 1, false);
    return px.finalize(isRight ? 'boss_c7_wing_r' : 'boss_c7_wing_l', 'L3_AirUnits', 0.5, 0.5, 2, includeNormals);
  });

  // Twin nose/belly silver ball turrets (`30×30`)
  const turrets = ([false, true] as const).map((isRight) => {
    const px = new Px2x(30, 30, includeNormals);
    for (const bx of [9, 17]) {
      px.cylinder(bx, 15, 4, 13, 'vertical', STEEL_RAMP, 0.86, 24);
    }
    px.dome(14.5, 12.5, 10.5, 10, C7_SILVER_RAMP, 0.92, 26);
    px.bevelPlate(9, 7, 12, 4, C7_GOLD_RAMP, 1, 0.95, 24);
    px.set(isRight ? 18 : 11, 13, GLASS_RAMP[3]!, 255, 0.98);
    px.outline(E.outline, 1, false);
    return px.finalize(isRight ? 'boss_c7_turret_r' : 'boss_c7_turret_l', 'L3_AirUnits', 0.5, 0.45, 2, includeNormals);
  });

  return [
    hull.finalize('boss_c7_hull', 'L3_AirUnits', 0.5, 0.5, 2, includeNormals),
    bakeGenericSplitHulk('boss_c7_hulk_split', 280, 160, C7_SILVER_RAMP, 707, 'L3_AirUnits', includeNormals),
    ...thrusters,
    bakeGenericScar('boss_c7_hull_scar_1', 100, 136, 1, C7_GOLD_RAMP[3]!, 710, 'L3_AirUnits', includeNormals),
    bakeGenericScar('boss_c7_hull_scar_2', 100, 136, 2, C7_GOLD_RAMP[3]!, 710, 'L3_AirUnits', includeNormals),
    bakeGenericScar('boss_c7_hull_scar_3', 100, 136, 3, C7_GOLD_RAMP[3]!, 710, 'L3_AirUnits', includeNormals),
    ...wings,
    ...turrets,
    bakeGenericTurretWreck('boss_c7_turret_wreck', 34, 34, 0, C7_GOLD_RAMP[2]!, 720, 'L3_AirUnits', includeNormals),
    bakeGenericTurretWreck('boss_c7_turret_wreck_1', 34, 34, 1, C7_SILVER_RAMP[4]!, 721, 'L3_AirUnits', includeNormals),
    ...bakeCoreSet({
      prefix: 'boss_c7',
      w: 52,
      h: 48,
      shutterW: 22,
      shutterH: 40,
      frameRamp: C7_GOLD_RAMP,
      shutterRamp: C7_SILVER_RAMP,
      reactorRamp: AMBER_CORE_RAMP,
      style: 'turbine',
      layer: 'L3_AirUnits',
      seed: 730,
      includeNormals,
    }),
  ];
}
