import { FX } from '../../../palette';
import { Px2x, type BakedSprite2x, type Pt2 } from '../px2x';
import {
  B,
  CHAR_RAMP,
  E,
  S1_KHAKI_OLIVE,
  STEEL_RAMP,
  paintScorch,
} from './shared';

export const CLASSIC_S1_MINIBOSS_SPRITE_IDS = [
  'enemy_classic_heavy_tank',
  'enemy_classic_heavy_tank_husk',
] as const;

// ─────────────────────────────────────────────────────────────────────────────
// Stage 1 Mini-Boss: Heavy Olive Super-Tank (`112×128` 2× = `56×64` logical)
// Ground-truth: `boss_s1_mb1.png`
// ─────────────────────────────────────────────────────────────────────────────

export function bakeHeavyOliveSuperTank(includeNormals: boolean): BakedSprite2x[] {
  const px = new Px2x(112, 128, includeNormals);

  // Twin heavy black/dark-steel armored tracks (left x=6..20, right x=92..106)
  for (const tx of [6, 92]) {
    px.rect(tx, 10, 14, 108, E.tread, 255, 0.35);
    for (let y = 10; y < 118; y++) {
      const m = (y - 10) % 6;
      for (let x = tx; x < tx + 14; x++) {
        if (x === tx || x === tx + 13) {
          px.set(x, y, E.steelDeep, 255, 0.45);
        } else if (m === 0) {
          px.set(x, y, E.steelLight, 255, 0.72, 0, -0.6, 0.8);
        } else if (m === 1) {
          px.set(x, y, E.steel, 255, 0.62);
        } else if (m === 2) {
          px.set(x, y, E.treadLight, 255, 0.48);
        }
      }
    }
    px.bevelPlate(tx + 1, 8, 12, 5, STEEL_RAMP, 1, 0.76, 18);
    px.bevelPlate(tx + 1, 115, 12, 5, STEEL_RAMP, 1, 0.72, 18);
  }

  // Main sloped olive-khaki armored chassis (x=18..94, y=6..118)
  px.bevelPlate(18, 8, 76, 108, S1_KHAKI_OLIVE, 4, 0.74, 16);
  // Heavy side armored shoulder fenders (mid-front flanking treads)
  px.bevelPlate(12, 62, 16, 42, S1_KHAKI_OLIVE, 2, 0.82, 18);
  px.bevelPlate(84, 62, 16, 42, S1_KHAKI_OLIVE, 2, 0.82, 18);
  px.panelSeam(14, 82, 26, 82, S1_KHAKI_OLIVE[0]!, S1_KHAKI_OLIVE[4]!);
  px.panelSeam(86, 82, 98, 82, S1_KHAKI_OLIVE[0]!, S1_KHAKI_OLIVE[4]!);

  // Upper deck armor block & rear exhaust grilles (y=10..66)
  px.bevelPlate(24, 12, 64, 54, S1_KHAKI_OLIVE, 3, 0.82, 18);
  // Iconic rear top lamps + twin red/white triangular caution emblems (`boss_s1_mb1.png`)
  for (const lx of [16, 90]) {
    px.rect(lx, 10, 6, 5, E.warnRed, 255, 0.86);
    px.setEmissive(lx + 2, 12, E.warnRed, 190);
  }
  for (const triCx of [40, 72]) {
    const tri: Pt2[] = [
      [triCx, 15],
      [triCx - 7, 23],
      [triCx + 7, 23],
    ];
    px.fillPoly(tri, FX.flashCream, 255, 0.88);
    const innerTri: Pt2[] = [
      [triCx, 17],
      [triCx - 4, 22],
      [triCx + 4, 22],
    ];
    px.fillPoly(innerTri, E.warnRed, 255, 0.9);
  }
  // Rear engine vent slots between lamps
  for (let x = 49; x <= 63; x += 4) {
    px.rect(x, 12, 2, 8, S1_KHAKI_OLIVE[0]!, 255, 0.35);
  }

  // Iconic central circular rotating twin-barrel diagonal gun dome (`cx=56, cy=45, r=20`)
  px.dome(56, 45, 20.5, 20.5, [S1_KHAKI_OLIVE[0]!, S1_KHAKI_OLIVE[1]!, S1_KHAKI_OLIVE[2]!, S1_KHAKI_OLIVE[3]!, S1_KHAKI_OLIVE[4]!], 0.9, 20);
  // Recessed circular turret ring + diagonal gun twin-housing bar
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * Math.PI * 2;
    px.rivet(56 + Math.cos(a) * 16.5, 45 + Math.sin(a) * 16.5, E.rivet, S1_KHAKI_OLIVE[0]!);
  }
  px.line(45, 56, 67, 34, S1_KHAKI_OLIVE[0]!, 255, 9);
  px.line(46, 55, 66, 35, S1_KHAKI_OLIVE[3]!, 255, 5);
  // Twin diagonal gun muzzles & central glowing red targeting pip
  for (const [gx, gy] of [
    [47, 54],
    [65, 36],
  ] as const) {
    px.dome(gx, gy, 5.2, 5.2, STEEL_RAMP, 0.94, 22);
    px.dome(gx, gy, 2.5, 2.5, [E.muzzle, E.steelDeep], 0.3, 8);
  }
  px.dome(56, 45, 2.6, 2.6, [E.warnRedDark, E.warnRed, FX.flashCream], 0.96, 22, E.warnRed);

  // Lower forward glacis turret superstructure + TRIPLE heavy forward cannons (`boss_s1_mb1.png`)
  px.bevelPlate(30, 68, 52, 34, S1_KHAKI_OLIVE, 3, 0.86, 18);
  px.bevelPlate(42, 66, 28, 16, S1_KHAKI_OLIVE, 2, 0.92, 20);
  px.panelSeam(46, 74, 66, 74, S1_KHAKI_OLIVE[0]!, S1_KHAKI_OLIVE[4]!);

  // 3 heavy forward cannon pods pointing DOWN (+Y) with dark recessed muzzles & red inner glow
  for (const [bx, by] of [
    [36, 92],
    [56, 94],
    [76, 92],
  ] as const) {
    px.cylinder(bx - 6, by - 4, 12, 20, 'vertical', S1_KHAKI_OLIVE, 0.9, 20);
    px.dome(bx, by + 13, 6.2, 5.6, STEEL_RAMP, 0.94, 24);
    px.dome(bx, by + 13, 3.6, 3.2, [E.muzzle, E.steelDeep], 0.25, 8);
    px.set(bx, by + 13, E.warnRed, 255, 0.82);
    px.setEmissive(bx, by + 13, E.warnRed, 210);
  }

  // Forward armored tow hooks & rivets
  for (const hx of [46, 66]) {
    px.rect(hx - 2, 114, 4, 8, E.steelDark, 255, 0.65);
    px.rect(hx - 1, 118, 2, 4, E.steelLight, 255, 0.72);
  }
  for (let y = 26; y <= 104; y += 16) {
    px.rivet(22, y, E.rivet, S1_KHAKI_OLIVE[0]!);
    px.rivet(88, y, E.rivet, S1_KHAKI_OLIVE[0]!);
  }

  px.outline(E.outline, 1, false);
  const live = px.finalize('enemy_classic_heavy_tank', 'L2_GroundUnits', 0.5, 0.5, 2, includeNormals);

  // Scorched cratered wreck (`enemy_classic_heavy_tank_husk` on L1_GroundFX -> 0 B silhouette VRAM!)
  const husk = new Px2x(112, 128, includeNormals);
  for (const tx of [7, 91]) {
    husk.bevelPlate(tx, 12, 14, 102, CHAR_RAMP, 1, 0.42, 8);
  }
  husk.bevelPlate(20, 10, 72, 104, CHAR_RAMP, 3, 0.55, 10);
  husk.bevelPlate(24, 16, 22, 86, [B.charDeep, S1_KHAKI_OLIVE[0]!, S1_KHAKI_OLIVE[1]!], 2, 0.6, 8);
  husk.bevelPlate(66, 16, 22, 86, [B.charDeep, S1_KHAKI_OLIVE[0]!, S1_KHAKI_OLIVE[1]!], 2, 0.6, 8);
  paintScorch(husk, 56, 46, 24, 111, true);
  paintScorch(husk, 56, 94, 22, 112, true);
  husk.line(34, 34, 78, 58, E.steel, 255, 2);
  husk.line(74, 36, 38, 60, E.steelLight, 255, 2);
  husk.line(38, 92, 48, 116, E.steelDark, 255, 3);
  husk.line(72, 92, 62, 114, E.steelDark, 255, 3);
  husk.outline(E.outline, 1, false);
  const dead = husk.finalize('enemy_classic_heavy_tank_husk', 'L1_GroundFX', 0.5, 0.5, 2, includeNormals);

  return [live, dead];
}
