import { Px2x, hash2d, pickRampHex, type BakedSprite2x, type MaterialRamp, type Pt2 } from '../px2x';
import {
  B,
  C3_COPPER_RAMP,
  C3_DECK_RAMP,
  C3_EMERALD_RAMP,
  CHAR_RAMP,
  CYAN_CORE_RAMP,
  E,
  STEEL_RAMP,
  WAKE_RAMP,
  bakeGenericScar,
  bakeGenericTurretWreck,
  paintCrack,
  paintScorch,
  paintShutterDoor,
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
// Stage 3 Boss: `boss_c3_battleship` — Gargantuan Vertical Emerald Sea-Fortress Dreadnought
// Ground-truth: `boss_s3.png` (1990 Fire Shark Mega Drive, Stage 3 boss).
//
// Native 2× hull canvas `296×416` (= `148×208` logical), stern/cannon-bridge at the top (-Y),
// armored bow cutwater at the bottom (+Y). Logical part offset (ox, oy) maps to 2× pixel
// `(148 + 2·ox, 208 + 2·oy)`:
//   flak_rl (-50,-58) -> ( 48,  92)   flak_rr (50,-58) -> (248,  92)
//   flak_fl (-50,+58) -> ( 48, 324)   flak_fr (50,+58) -> (248, 324)
//   hatch   (  0,-56) -> (148,  96)   core    ( 0,+12) -> (148, 232)
// ─────────────────────────────────────────────────────────────────────────────

const HW = 296;
const HH = 416;
/** Mirror an x coordinate (point/centre) across the hull's vertical keel axis. */
const mx = (x: number): number => HW - x;
/** Mirror a rect's left edge across the keel axis. */
const mrx = (x: number, w: number): number => HW - x - w;

const FLAK_SOCKETS: readonly Pt2[] = [
  [48, 92],
  [248, 92],
  [48, 324],
  [248, 324],
];

function octagon(cx: number, cy: number, r: number): Pt2[] {
  const pts: Pt2[] = [];
  for (let k = 0; k < 8; k++) {
    const a = ((k + 0.5) / 8) * Math.PI * 2;
    pts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]);
  }
  return pts;
}

/** Large circular spoked deck vent / fan housing (the iconic wheel-like deck vents in `boss_s3.png`). */
function paintSpokedVent(px: Px2x, cx: number, cy: number, r: number, spokes: number): void {
  px.dome(cx, cy, r, r, C3_EMERALD_RAMP, 0.8, 18);
  px.dome(cx, cy, r - 3.5, r - 3.5, [B.charDeep, C3_DECK_RAMP[0]!, C3_DECK_RAMP[1]!], 0.4, 8);
  for (let k = 0; k < spokes; k++) {
    const a = (k / spokes) * Math.PI * 2 + 0.2;
    const x1 = cx + Math.cos(a) * (r - 4);
    const y1 = cy + Math.sin(a) * (r - 4);
    px.line(cx, cy, x1, y1, C3_EMERALD_RAMP[1]!, 255, 3, 0.5);
    px.line(cx, cy, x1, y1, C3_EMERALD_RAMP[3]!, 255, 1, 0.7);
  }
  px.dome(cx, cy, Math.max(3, r * 0.28), Math.max(3, r * 0.28), C3_EMERALD_RAMP, 0.95, 22);
  const n = Math.max(8, Math.round(r * 0.75));
  for (let k = 0; k < n; k++) {
    const a = (k / n) * Math.PI * 2;
    px.rivet(cx + Math.cos(a) * (r - 1.8), cy + Math.sin(a) * (r - 1.8), E.rivet, C3_EMERALD_RAMP[0]!);
  }
}

/** Twin-barrelled secondary broadside casemate on the outer bulwark (barrels point outward). */
function paintCasemate(px: Px2x, y: number, right: boolean): void {
  const hx = right ? mrx(20, 14) : 20;
  px.bevelPlate(hx, y - 6, 14, 12, C3_EMERALD_RAMP, 2, 0.88, 18);
  const bx = right ? mrx(4, 17) : 4;
  px.cylinder(bx, y - 4, 17, 3, 'horizontal', STEEL_RAMP, 0.9, 22);
  px.cylinder(bx, y + 1, 17, 3, 'horizontal', STEEL_RAMP, 0.9, 22);
  const tipX = right ? HW - 6 : 4;
  px.rect(tipX, y - 4, 2, 3, E.muzzle, 255, 0.3);
  px.rect(tipX, y + 1, 2, 3, E.muzzle, 255, 0.3);
  px.dome(right ? mx(27) : 27, y, 4.5, 4.5, C3_EMERALD_RAMP, 0.95, 22);
}

/** Small green deck fighter perched on a bow catapult rail, nose pointing toward the bow (+Y). */
function paintDeckFighter(px: Px2x, cx: number, top: number): void {
  const wing: Pt2[] = [
    [cx - 1.5, top + 6],
    [cx + 1.5, top + 6],
    [cx + 12, top + 14],
    [cx + 12, top + 17],
    [cx - 12, top + 17],
    [cx - 12, top + 14],
  ];
  px.shadePoly(wing, C3_EMERALD_RAMP, { baseHeight: 0.9, specPower: 20, camberX: 0.5, camberY: 0.3 });
  px.fillPoly(
    [
      [cx - 6, top],
      [cx + 6, top],
      [cx + 6, top + 3],
      [cx - 6, top + 3],
    ],
    C3_EMERALD_RAMP[3]!,
    255,
    0.88,
  );
  px.cylinder(cx - 2, top, 5, 24, 'vertical', C3_EMERALD_RAMP, 0.94, 22);
  px.rect(cx - 1, top + 15, 3, 4, CYAN_CORE_RAMP[2]!, 255, 0.96);
  px.set(cx, top + 15, CYAN_CORE_RAMP[4]!, 255, 0.98);
  px.line(cx - 12, top + 18, cx + 12, top + 18, C3_EMERALD_RAMP[0]!, 255, 1, 0.3);
}

function bakeHull(includeNormals: boolean): BakedSprite2x {
  const hull = new Px2x(HW, HH, includeNormals);

  // ── 1. Towering vertical dreadnought silhouette: stepped stern bridge (top) → tapered bow cutwater (bottom)
  const half: Pt2[] = [
    [112, 2],
    [100, 10],
    [64, 10],
    [56, 18],
    [30, 18],
    [22, 26],
    [12, 34],
    [10, 44],
    [10, 336],
    [16, 352],
    [30, 372],
    [52, 390],
    [80, 402],
    [112, 410],
    [136, 415],
  ];
  const body: Pt2[] = [...half, ...[...half].reverse().map(([x, y]) => [mx(x), y] as const)];
  hull.shadePoly(body, C3_EMERALD_RAMP, { baseHeight: 0.7, specPower: 16, camberX: 0.32, camberY: 0.16 });

  // ── 2. Outer armored bulwark strips (casemate gun galleries)
  hull.bevelPlate(18, 40, 14, 298, C3_DECK_RAMP, 2, 0.72, 14);
  hull.bevelPlate(mrx(18, 14), 40, 14, 298, C3_DECK_RAMP, 2, 0.72, 14);

  // ── 3. Scalloped semi-circular side armor blisters (signature `boss_s3.png` scalloped flanks)
  for (let y = 56; y <= 320; y += 36) {
    for (const cx of [12, mx(12)]) {
      hull.dome(cx, y, 10, 14.5, C3_EMERALD_RAMP, 0.78, 16);
      hull.dome(cx, y, 5.5, 8, C3_DECK_RAMP, 0.86, 18);
      hull.line(cx, y - 7, cx, y + 7, C3_DECK_RAMP[0]!, 255, 1, 0.3);
      hull.rivet(cx - 1, y - 11, E.rivet, C3_EMERALD_RAMP[0]!);
      hull.rivet(cx - 1, y + 10, E.rivet, C3_EMERALD_RAMP[0]!);
    }
  }

  // ── 4. Port & starboard side gun decks with panel seams
  hull.bevelPlate(34, 36, 42, 306, C3_DECK_RAMP, 2, 0.7, 14);
  hull.bevelPlate(mrx(34, 42), 36, 42, 306, C3_DECK_RAMP, 2, 0.7, 14);
  for (let y = 48; y <= 336; y += 24) {
    hull.panelSeam(36, y, 74, y, C3_DECK_RAMP[0]!, C3_DECK_RAMP[3]!);
    hull.panelSeam(mx(74), y, mx(36), y, C3_DECK_RAMP[0]!, C3_DECK_RAMP[3]!);
  }
  for (let y = 42; y <= 334; y += 12) {
    hull.rivet(37, y, E.rivet, C3_DECK_RAMP[0]!);
    hull.rivet(mx(39), y, E.rivet, C3_DECK_RAMP[0]!);
  }

  // ── 5. Huge circular spoked deck fans between the corner flak rings
  for (const cx of [54, mx(54)]) {
    paintSpokedVent(hull, cx, 208, 19, 8);
    paintSpokedVent(hull, cx, 150, 12, 6);
    paintSpokedVent(hull, cx, 266, 12, 6);
  }

  // ── 6. 4 corner circular flak turret wells (rotary nests mount on top)
  for (const [sx, sy] of FLAK_SOCKETS) paintSocketWell(hull, sx, sy, 20, C3_EMERALD_RAMP);

  // ── 7. Dual vertical rows of twin-barrel broadside casemates along both outer bulwarks
  for (let y = 74; y <= 326; y += 36) {
    if (Math.abs(y - 92) < 16 || Math.abs(y - 324) < 16) continue;
    paintCasemate(hull, y, false);
    paintCasemate(hull, y, true);
  }

  // ── 8. Twin long warm bronze/copper deck runways (riveted strips, deck grates, yellow tie-down markers)
  for (const rx of [78, mrx(78, 18)]) {
    hull.bevelPlate(rx, 26, 18, 358, C3_COPPER_RAMP, 2, 0.82, 16);
    for (let y = 32; y <= 376; y += 12) hull.rect(rx + 8, y, 2, 6, C3_COPPER_RAMP[3]!, 255, 0.86);
    for (let y = 34; y <= 378; y += 16) {
      hull.rivet(rx + 2, y, E.rivet, C3_COPPER_RAMP[0]!);
      hull.rivet(rx + 14, y, E.rivet, C3_COPPER_RAMP[0]!);
    }
    for (const [g0, g1] of [
      [118, 146],
      [254, 282],
    ] as const) {
      hull.rect(rx + 2, g0, 14, g1 - g0, C3_COPPER_RAMP[1]!, 255, 0.5);
      for (let y = g0 + 1; y < g1; y += 3) hull.rect(rx + 3, y, 12, 1, B.charDeep, 255, 0.3);
    }
    for (let y = 46; y <= 370; y += 40) {
      hull.rect(rx + 2, y, 3, 2, E.hazard, 255, 0.9);
      hull.rect(rx + 13, y, 3, 2, E.hazard, 255, 0.9);
    }
  }

  // ── 9. Central tiered emerald citadel spine with ribbed ladder rails
  hull.bevelPlate(98, 12, 100, 362, C3_EMERALD_RAMP, 3, 0.8, 18);
  for (const lx of [100, mrx(100, 8)]) {
    hull.rect(lx, 40, 8, 318, C3_EMERALD_RAMP[0]!, 255, 0.4);
    for (let y = 41; y < 357; y += 4) {
      hull.rect(lx + 1, y, 6, 2, C3_EMERALD_RAMP[3]!, 255, 0.78);
      hull.rect(lx + 1, y + 2, 6, 1, C3_EMERALD_RAMP[1]!, 255, 0.5);
    }
  }
  hull.bevelPlate(110, 22, 76, 342, C3_DECK_RAMP, 3, 0.86, 18);
  for (let y = 60; y <= 352; y += 28) hull.panelSeam(112, y, 184, y, C3_DECK_RAMP[0]!, C3_DECK_RAMP[4]!);

  // ── 10. Stepped armored stern cannon-bridge (top, -Y)
  for (const sx of [56, mrx(56, 44)]) {
    hull.bevelPlate(sx, 16, 44, 22, C3_EMERALD_RAMP, 2, 0.86, 18);
    const cx = sx + 22;
    hull.cylinder(cx - 2, 10, 4, 12, 'vertical', STEEL_RAMP, 0.9, 22);
    hull.rect(cx - 2, 10, 4, 2, E.muzzle, 255, 0.3);
    hull.dome(cx, 27, 6.5, 6, C3_EMERALD_RAMP, 0.94, 22);
    hull.rivet(sx + 3, 19, E.rivet, C3_EMERALD_RAMP[0]!);
    hull.rivet(sx + 39, 33, E.rivet, C3_EMERALD_RAMP[0]!);
  }
  hull.bevelPlate(104, 6, 88, 42, C3_EMERALD_RAMP, 3, 0.9, 20);
  hull.bevelPlate(116, 10, 64, 30, C3_DECK_RAMP, 2, 0.94, 22);
  hull.cylinder(139, 0, 5, 22, 'vertical', STEEL_RAMP, 0.92, 24);
  hull.cylinder(152, 0, 5, 22, 'vertical', STEEL_RAMP, 0.92, 24);
  hull.rect(139, 0, 5, 2, E.muzzle, 255, 0.3);
  hull.rect(152, 0, 5, 2, E.muzzle, 255, 0.3);
  hull.dome(148, 26, 13, 10, C3_EMERALD_RAMP, 0.96, 24);
  hull.dome(148, 25, 5, 4, STEEL_RAMP, 0.98, 26);
  for (let x = 108; x <= 184; x += 8) hull.rect(x, 42, 5, 3, CYAN_CORE_RAMP[1]!, 255, 0.8);

  // ── 11. Stern circular heavy-armor hatch recess at (148, 96)
  hull.dome(148, 96, 31, 31, C3_EMERALD_RAMP, 0.8, 18);
  for (let y = 68; y <= 124; y++) {
    for (let x = 120; x <= 176; x++) {
      const d = Math.hypot(x - 148, y - 96);
      if (d <= 27) hull.set(x, y, d > 24.5 ? C3_DECK_RAMP[0]! : B.charDeep, 255, 0.18);
    }
  }
  for (let k = 0; k < 16; k++) {
    const a = (k / 16) * Math.PI * 2;
    hull.rivet(148 + Math.cos(a) * 29, 96 + Math.sin(a) * 29, E.rivet, C3_EMERALD_RAMP[0]!);
  }

  // ── 12. Armored vent grilles + raised radar bridge deck
  hull.bevelPlate(122, 132, 52, 18, C3_EMERALD_RAMP, 2, 0.86, 16);
  for (let y = 135; y <= 146; y += 3) hull.rect(126, y, 44, 1, B.charDeep, 255, 0.25);
  hull.bevelPlate(116, 154, 64, 42, C3_EMERALD_RAMP, 3, 0.92, 22);
  hull.bevelPlate(126, 160, 44, 22, C3_DECK_RAMP, 2, 0.95, 22);
  hull.line(130, 158, 130, 176, E.steelDark, 255, 1, 0.9);
  hull.line(166, 158, 166, 176, E.steelDark, 255, 1, 0.9);
  hull.dome(148, 170, 10, 8, STEEL_RAMP, 0.98, 26);
  hull.line(138, 170, 158, 170, E.steelDeep, 255, 1, 0.9);
  for (let x = 120; x <= 172; x += 7) {
    hull.rect(x, 187, 5, 3, CYAN_CORE_RAMP[2]!, 255, 0.85);
    hull.set(x, 187, CYAN_CORE_RAMP[4]!, 255, 0.9);
  }

  // ── 13. Forward winged cyan reactor citadel recess at (148, 232)
  hull.bevelPlate(102, 200, 92, 64, C3_EMERALD_RAMP, 3, 0.86, 18);
  hull.rect(106, 204, 84, 56, B.charDeep, 255, 0.2);
  for (const ex of [104, mx(104)]) {
    hull.rivet(ex - 1, 202, E.rivet, C3_EMERALD_RAMP[0]!);
    hull.rivet(ex - 1, 259, E.rivet, C3_EMERALD_RAMP[0]!);
  }

  // ── 14. Oval engine hatch + bow octagonal deck platform
  hull.dome(148, 292, 15, 21, C3_EMERALD_RAMP, 0.86, 18);
  hull.dome(148, 292, 10, 16, [B.charDeep, C3_DECK_RAMP[0]!, C3_DECK_RAMP[1]!], 0.4, 8);
  for (let y = 280; y <= 304; y += 4) hull.line(141, y, 155, y, C3_DECK_RAMP[2]!, 255, 1, 0.45);
  hull.shadePoly(octagon(148, 340, 25), C3_EMERALD_RAMP, { baseHeight: 0.86, specPower: 18, camberX: 0.5, camberY: 0.5 });
  hull.shadePoly(octagon(148, 340, 19), C3_DECK_RAMP, { baseHeight: 0.9, specPower: 18, camberX: 0.45, camberY: 0.45 });
  hull.fillPoly(octagon(148, 340, 10), B.charDeep, 255, 0.2);
  hull.dome(148, 340, 6, 6, C3_EMERALD_RAMP, 0.95, 22);
  for (let k = 0; k < 8; k++) {
    const a = ((k + 0.5) / 8) * Math.PI * 2;
    hull.rivet(148 + Math.cos(a) * 22, 340 + Math.sin(a) * 22, E.rivet, C3_EMERALD_RAMP[0]!);
  }

  // ── 15. Armored bow deck: twin catapult rails + perched green deck fighters + cutwater keel
  const bowDeck: Pt2[] = [
    [104, 368],
    [192, 368],
    [184, 396],
    [162, 408],
    [134, 408],
    [112, 396],
  ];
  hull.shadePoly(bowDeck, C3_DECK_RAMP, { baseHeight: 0.8, specPower: 16, camberX: 0.4, camberY: 0.3 });
  for (const cx of [126, 170]) {
    hull.line(cx - 4, 368, cx - 4, 402, E.steelDark, 255, 1, 0.6);
    hull.line(cx + 4, 368, cx + 4, 402, E.steelDark, 255, 1, 0.6);
    hull.line(cx - 3, 368, cx - 3, 402, E.steelLight, 255, 1, 0.7);
    hull.line(cx + 5, 368, cx + 5, 402, E.steelLight, 255, 1, 0.7);
    paintDeckFighter(hull, cx, 370);
  }
  hull.line(148, 392, 148, 414, C3_EMERALD_RAMP[0]!, 255, 1, 0.3);
  hull.line(149, 392, 149, 413, C3_EMERALD_RAMP[4]!, 255, 1, 0.8);
  hull.panelSeam(20, 352, 70, 392, C3_EMERALD_RAMP[0]!, C3_EMERALD_RAMP[3]!);
  hull.panelSeam(mx(20), 352, mx(70), 392, C3_EMERALD_RAMP[0]!, C3_EMERALD_RAMP[3]!);
  hull.panelSeam(80, 384, 112, 400, C3_EMERALD_RAMP[0]!, C3_EMERALD_RAMP[3]!);
  hull.panelSeam(mx(80), 384, mx(112), 400, C3_EMERALD_RAMP[0]!, C3_EMERALD_RAMP[3]!);

  hull.outline(E.outline, 1, false);
  return hull.finalize('boss_c3_hull', 'L2_GroundUnits', 0.5, 0.5, 2, includeNormals);
}

/** Tall frothy sea wake strip (`40×392`): crest hugs the hull at the bow (bottom) and fans outward toward the stern. */
function bakeWake(frame: 0 | 1, includeNormals: boolean): BakedSprite2x {
  const w = 40;
  const h = 392;
  const px = new Px2x(w, h, includeNormals);
  const phase = frame * 7;
  for (let y = 0; y < h; y++) {
    const p = y / (h - 1); // 0 = stern (top), 1 = bow (bottom)
    const crestX = 5 + p * 29;
    const band = 4.5 + (1 - p) * 6;
    const fadeIn = Math.min(1, y / 28) * Math.min(1, (h - 1 - y) / 18);
    for (let x = 0; x < w; x++) {
      const dx = Math.abs(x - crestX);
      const ripple = Math.sin((y + phase) * 0.38 + x * 0.27);
      if (dx < band) {
        const a = Math.round((1 - dx / band) * (170 + ripple * 50) * fadeIn);
        if (a > 18) px.set(x, y, dx < band * 0.35 ? WAKE_RAMP[2]! : dx < band * 0.7 ? WAKE_RAMP[1]! : WAKE_RAMP[0]!, a, 0.25);
      } else if (x > crestX) {
        // Churned froth trapped between the crest and the hull flank
        const n = hash2d((x + frame * 3) >> 1, (y + phase) >> 1, 77);
        if (n > 0.66) {
          const a = Math.round((70 + n * 110) * fadeIn);
          if (a > 18) px.set(x, y, n > 0.93 ? WAKE_RAMP[2]! : WAKE_RAMP[1]!, a, 0.2);
        }
      }
    }
  }
  return px.finalize(`boss_c3_wake_${frame}`, 'L2_GroundUnits', 0.5, 0.5, 2, includeNormals);
}

/** Massive circular spoked emerald rotary flak turret (`46×46`, twin AA barrels point down (+Y) and aim at player). */
function bakeFlak(mirror: boolean, includeNormals: boolean): BakedSprite2x {
  const px = new Px2x(46, 46, includeNormals);
  const c = 22.5;
  // Twin heavy steel AA barrels protruding past the ring
  for (const bx of [c - 6.5, c + 2]) {
    px.cylinder(bx, c, 4.5, 23, 'vertical', STEEL_RAMP, 0.9, 22);
  }
  // Thick riveted emerald ring + dark recessed gun pit
  px.dome(c, c, 20.5, 20.5, C3_EMERALD_RAMP, 0.86, 18);
  for (let y = 0; y < 46; y++) {
    for (let x = 0; x < 46; x++) {
      const d = Math.hypot(x - c, y - c);
      if (d <= 15) px.set(x, y, d > 13.5 ? C3_EMERALD_RAMP[0]! : pickRampHex([B.charDeep, C3_DECK_RAMP[0]!, C3_DECK_RAMP[1]!], 0.2 + (d / 15) * 0.5, x, y, 0.2), 255, 0.2);
    }
  }
  for (let k = 0; k < 12; k++) {
    const a = (k / 12) * Math.PI * 2 + 0.13;
    px.rivet(c + Math.cos(a) * 17.6, c + Math.sin(a) * 17.6, E.rivet, C3_EMERALD_RAMP[0]!);
  }
  // Crisp 4-spoke armored spider frame
  for (let k = 0; k < 4; k++) {
    const a = (k / 4) * Math.PI * 2 + Math.PI / 4;
    const x1 = c + Math.cos(a) * 14.5;
    const y1 = c + Math.sin(a) * 14.5;
    px.line(c, c, x1, y1, C3_EMERALD_RAMP[1]!, 255, 4, 0.6);
    px.line(c - 1, c - 1, x1 - 1, y1 - 1, C3_EMERALD_RAMP[4]!, 255, 1, 0.8);
  }
  // Barrels re-emerge over the pit, with breech shroud and dark muzzles
  for (const bx of [c - 6.5, c + 2]) {
    px.cylinder(bx, c + 4, 4.5, 19, 'vertical', STEEL_RAMP, 0.92, 24);
    px.rect(bx, 43, 4.5, 3, E.muzzle, 255, 0.3);
  }
  px.bevelPlate(c - 8, c + 2, 17, 6, STEEL_RAMP, 1, 0.9, 20);
  // Armored rotary hub + bright cyan targeting pip
  px.dome(c, c - 1, 7.5, 7.5, C3_EMERALD_RAMP, 0.96, 24);
  px.dome(c, c - 1, 3, 3, STEEL_RAMP, 0.98, 26);
  const pipX = mirror ? c + 3.5 : c - 4.5;
  px.rect(pipX, c - 6, 2, 2, CYAN_CORE_RAMP[3]!, 255, 0.98);
  px.set(pipX, c - 6, CYAN_CORE_RAMP[5]!, 255, 1);
  px.setEmissive(pipX, c - 6, CYAN_CORE_RAMP[4]!, 230);
  px.outline(E.outline, 1, false);
  return px.finalize(mirror ? 'boss_c3_flak_r' : 'boss_c3_flak_l', 'L2_GroundUnits', 0.5, 0.5, 2, includeNormals);
}

/** Armored stern deck gun hatch (`52×52`): octagonal collar, curved clamshell doors, vents & twin heavy cannons. */
function bakeHatch(includeNormals: boolean): BakedSprite2x {
  const px = new Px2x(52, 52, includeNormals);
  const c = 25.5;
  px.shadePoly(octagon(c, c, 25), C3_EMERALD_RAMP, { baseHeight: 0.84, specPower: 18, camberX: 0.5, camberY: 0.5 });
  px.dome(c, c, 21, 21, C3_DECK_RAMP, 0.86, 18);
  // Twin heavy cannon barrels (fixed, firing downward)
  for (const bx of [c - 10, c + 5]) {
    px.bevelPlate(bx - 1.5, 30, 8, 8, STEEL_RAMP, 1, 0.9, 20);
    px.cylinder(bx, 34, 5, 18, 'vertical', STEEL_RAMP, 0.92, 24);
    px.rect(bx, 49, 5, 3, E.muzzle, 255, 0.3);
  }
  // Curved armored clamshell doors split along the keel
  const r = 16.5;
  const cy = c - 3;
  for (let y = Math.floor(cy - r); y <= Math.ceil(cy + r); y++) {
    for (let x = Math.floor(c - r); x <= Math.ceil(c + r); x++) {
      const dx = (x - c) / r;
      const dy = (y - cy) / r;
      const r2 = dx * dx + dy * dy;
      if (r2 > 1) continue;
      const side = x < c ? -1 : 1;
      const u = side < 0 ? (x - (c - r)) / r : (c + r - x) / r; // 0 at outer rim, 1 at seam
      const nx = side * (0.75 - u) * 0.9;
      const nz = Math.sqrt(Math.max(0.1, 1 - nx * nx - dy * dy * 0.6));
      px.setShaded(x, y, C3_EMERALD_RAMP, nx, dy * 0.6, nz, 0.8, 20);
    }
  }
  px.line(c, cy - r + 1, c, cy + r - 1, B.charDeep, 255, 2, 0.2);
  for (let y = Math.round(cy - 9); y <= cy + 9; y += 4) {
    px.rect(c - 11, y, 7, 1, C3_EMERALD_RAMP[0]!, 255, 0.3);
    px.rect(c + 5, y, 7, 1, C3_EMERALD_RAMP[0]!, 255, 0.3);
  }
  for (let y = Math.round(cy - 12); y <= cy + 12; y += 3) {
    px.set(c - 2, y, E.hazard, 255, 0.85);
    px.set(c + 2, y + 1, E.hazard, 255, 0.85);
  }
  for (let k = 0; k < 8; k++) {
    const a = ((k + 0.5) / 8) * Math.PI * 2;
    px.rivet(c + Math.cos(a) * 22.5, c + Math.sin(a) * 22.5, E.rivet, C3_EMERALD_RAMP[0]!);
  }
  px.outline(E.outline, 1, false);
  return px.finalize('boss_c3_hatch', 'L2_GroundUnits', 0.5, 0.5, 2, includeNormals);
}

// ── Iconic winged cyan energy core (`80×56`): circular plasma sphere with sweeping turquoise wings.
const CORE_W = 80;
const CORE_H = 56;
const SHUTTER_W = 24;
const SHUTTER_H = 44;
const CORE_FRAME_X = 16;
const CORE_FRAME_W = 48;
const WING_L: readonly Pt2[] = [
  [CORE_FRAME_X + 1, 10],
  [6, 17],
  [0, 26],
  [1, 32],
  [6, 38],
  [CORE_FRAME_X + 1, 46],
];
const WING_L_FIN: readonly Pt2[] = [
  [CORE_FRAME_X + 1, 17],
  [8, 21],
  [4, 27],
  [5, 31],
  [8, 34],
  [CORE_FRAME_X + 1, 39],
];
const mirrorCore = (pts: readonly Pt2[]): Pt2[] => [...pts].reverse().map(([x, y]) => [CORE_W - x, y] as const);

function paintCoreShell(px: Px2x, glow: 'dim' | 'bright'): void {
  for (const wing of [WING_L, mirrorCore(WING_L)]) {
    px.shadePoly(wing, C3_DECK_RAMP, { baseHeight: 0.84, specPower: 18, camberX: 0.3, camberY: 0.6 });
  }
  for (const fin of [WING_L_FIN, mirrorCore(WING_L_FIN)]) {
    let minX = Infinity;
    let maxX = -Infinity;
    for (const [x] of fin) {
      minX = Math.min(minX, x);
      maxX = Math.max(maxX, x);
    }
    px.fillPoly(fin, glow === 'bright' ? CYAN_CORE_RAMP[2]! : CYAN_CORE_RAMP[1]!, 255, 0.9);
    // Turquoise energy streaks sweeping out along the wing
    for (let y = 20; y <= 36; y += 4) {
      const t = Math.abs(y - 28) / 10;
      const x0 = minX + 2 + t * 6;
      px.line(x0, y, maxX - 1, y, glow === 'bright' ? CYAN_CORE_RAMP[4]! : CYAN_CORE_RAMP[2]!, 255, 1, 0.95);
    }
  }
  px.bevelPlate(CORE_FRAME_X, 0, CORE_FRAME_W, CORE_H, C3_EMERALD_RAMP, 3, 0.86, 18);
  px.rect(CORE_FRAME_X + 4, 4, CORE_FRAME_W - 8, CORE_H - 8, B.charDeep, 255, 0.2);
  px.rivet(CORE_FRAME_X + 2, 2, E.rivet, C3_EMERALD_RAMP[0]!);
  px.rivet(CORE_FRAME_X + CORE_FRAME_W - 5, 2, E.rivet, C3_EMERALD_RAMP[0]!);
  px.rivet(CORE_FRAME_X + 2, CORE_H - 5, E.rivet, C3_EMERALD_RAMP[0]!);
  px.rivet(CORE_FRAME_X + CORE_FRAME_W - 5, CORE_H - 5, E.rivet, C3_EMERALD_RAMP[0]!);
}

/** Light up the cyan wing fins (outside the central frame) on the runtime emissive sheet. */
function paintWingGlow(px: Px2x): void {
  for (let y = 16; y <= 40; y++) {
    for (let x = 0; x < CORE_W; x++) {
      if (x > CORE_FRAME_X && x < CORE_FRAME_X + CORE_FRAME_W) continue;
      if (px.alphaAt(x, y) === 0) continue;
      const o = (y * CORE_W + x) * 4;
      if (px.rgba[o + 2]! > 150 && px.rgba[o + 1]! > 100) px.setEmissive(x, y, CYAN_CORE_RAMP[3]!, 200);
    }
  }
}

function paintPlasmaSphere(px: Px2x, seed: number): void {
  const cx = (CORE_W - 1) * 0.5;
  const cy = (CORE_H - 1) * 0.5;
  // Energy conduit bar linking sphere to both wings
  px.rect(CORE_FRAME_X + 3, cy - 3, CORE_FRAME_W - 6, 6, CYAN_CORE_RAMP[2]!, 255, 0.9);
  px.rect(CORE_FRAME_X + 4, cy - 1, CORE_FRAME_W - 8, 2, CYAN_CORE_RAMP[4]!, 255, 0.98);
  for (let x = CORE_FRAME_X + 4; x < CORE_FRAME_X + CORE_FRAME_W - 4; x++) px.setEmissive(x, Math.round(cy), CYAN_CORE_RAMP[3]!, 230);
  // Diagonal containment struts
  for (const [x0, y0, x1, y1] of [
    [CORE_FRAME_X + 5, 5, cx - 9, cy - 9],
    [CORE_FRAME_X + CORE_FRAME_W - 6, 5, cx + 9, cy - 9],
    [CORE_FRAME_X + 5, CORE_H - 6, cx - 9, cy + 9],
    [CORE_FRAME_X + CORE_FRAME_W - 6, CORE_H - 6, cx + 9, cy + 9],
  ] as const) {
    px.line(x0, y0, x1, y1, E.steelDark, 255, 3);
    px.line(x0, y0, x1, y1, E.steelHi, 255, 1);
  }
  px.dome(cx, cy, 18, 18, STEEL_RAMP, 0.86, 22);
  px.dome(cx, cy, 15.5, 15.5, [B.charDeep, CYAN_CORE_RAMP[0]!, CYAN_CORE_RAMP[1]!], 0.5, 12);
  const r0 = 14.5;
  for (let y = Math.floor(cy - r0); y <= Math.ceil(cy + r0); y++) {
    for (let x = Math.floor(cx - r0); x <= Math.ceil(cx + r0); x++) {
      const dx = (x - cx) / r0;
      const dy = (y - cy) / r0;
      const r = Math.hypot(dx, dy);
      if (r > 1) continue;
      const ang = Math.atan2(dy, dx);
      const swirl = Math.sin(ang * 3 + r * 8) * 0.12;
      const flick = (hash2d(x, y, seed) - 0.5) * 0.08;
      const heat = Math.max(0, Math.min(1, 1.04 - r * 0.9 + swirl + flick));
      const hex = pickRampHex(CYAN_CORE_RAMP, heat, x, y, 0.2);
      const nz = Math.sqrt(Math.max(0.1, 1 - r * r));
      px.set(x, y, hex, 255, 0.68 + nz * 0.32, dx * 0.6, dy * 0.6, nz);
      px.setEmissive(x, y, hex, Math.min(255, Math.round((1 - r * 0.5) * 255)));
    }
  }
  const hot = CYAN_CORE_RAMP[5]!;
  px.dome(cx - 1, cy - 1, 4.5, 4.2, [CYAN_CORE_RAMP[4]!, hot], 0.98, 28, hot);
}

/** Clear any pixel outside `mask` so locked/bay/exposed share ONE silhouette shape (deduped on the 512×512 page). */
function enforceMask(px: Px2x, mask: Uint8Array): void {
  for (let i = 0; i < mask.length; i++) {
    if (mask[i] === 0 && px.rgba[i * 4 + 3]! > 0) px.clear(i % px.w, Math.floor(i / px.w));
  }
}

function bakeWingedCoreSet(includeNormals: boolean): BakedSprite2x[] {
  const ref = new Px2x(CORE_W, CORE_H, false);
  paintCoreShell(ref, 'dim');
  const mask = new Uint8Array(CORE_W * CORE_H);
  for (let i = 0; i < mask.length; i++) mask[i] = ref.rgba[i * 4 + 3]! > 0 ? 1 : 0;

  const finish = (px: Px2x, id: string): BakedSprite2x => {
    enforceMask(px, mask);
    px.outline(E.outline, 1, false);
    return px.finalize(id, 'L2_GroundUnits', 0.5, 0.5, 2, includeNormals);
  };

  const bay = new Px2x(CORE_W, CORE_H, includeNormals);
  paintCoreShell(bay, 'bright');
  paintPlasmaSphere(bay, 331);
  paintWingGlow(bay);

  const shL = new Px2x(SHUTTER_W, SHUTTER_H, includeNormals);
  paintShutterDoor(shL, 0, 0, 'left', SHUTTER_W, SHUTTER_H, C3_DECK_RAMP);
  const shR = new Px2x(SHUTTER_W, SHUTTER_H, includeNormals);
  paintShutterDoor(shR, 0, 0, 'right', SHUTTER_W, SHUTTER_H, C3_DECK_RAMP);

  const locked = new Px2x(CORE_W, CORE_H, includeNormals);
  paintCoreShell(locked, 'dim');
  const oy = Math.floor((CORE_H - SHUTTER_H) / 2);
  paintShutterDoor(locked, CORE_FRAME_X, oy, 'left', SHUTTER_W, SHUTTER_H, C3_DECK_RAMP);
  paintShutterDoor(locked, CORE_FRAME_X + SHUTTER_W, oy, 'right', SHUTTER_W, SHUTTER_H, C3_DECK_RAMP);
  locked.line(CORE_FRAME_X + SHUTTER_W - 1, oy, CORE_FRAME_X + SHUTTER_W - 1, oy + SHUTTER_H - 1, E.outline, 255, 2);
  // Armored winged clamp across the closed blast doors
  locked.dome(CORE_W * 0.5 - 0.5, CORE_H * 0.5 - 0.5, 8, 8, C3_EMERALD_RAMP, 0.94, 22);
  locked.dome(CORE_W * 0.5 - 0.5, CORE_H * 0.5 - 0.5, 3.5, 3.5, CYAN_CORE_RAMP, 0.98, 24);

  const exposed = new Px2x(CORE_W, CORE_H, includeNormals);
  paintCoreShell(exposed, 'bright');
  exposed.bevelPlate(CORE_FRAME_X + 4, 4, 5, CORE_H - 8, C3_DECK_RAMP, 1, 0.88, 16);
  exposed.bevelPlate(CORE_FRAME_X + CORE_FRAME_W - 9, 4, 5, CORE_H - 8, C3_DECK_RAMP, 1, 0.88, 16);
  paintPlasmaSphere(exposed, 333);
  paintWingGlow(exposed);

  return [
    finish(bay, 'boss_c3_core_bay'),
    shL.finalize('boss_c3_shutter_left', 'L2_GroundUnits', 0.5, 0.5, 2, includeNormals),
    shR.finalize('boss_c3_shutter_right', 'L2_GroundUnits', 0.5, 0.5, 2, includeNormals),
    finish(locked, 'boss_c3_core_locked'),
    finish(exposed, 'boss_c3_core_exposed'),
  ];
}

/** Compact torn split-hulk (`184×220`): two burning half-hulls of the dreadnought parted along the keel. */
function bakeSplitHulk(includeNormals: boolean): BakedSprite2x {
  const w = 184;
  const h = 220;
  const px = new Px2x(w, h, includeNormals);
  const scorchedEmerald: MaterialRamp = [B.charDeep, C3_EMERALD_RAMP[0]!, C3_EMERALD_RAMP[1]!, C3_EMERALD_RAMP[2]!];
  const scorchedCopper: MaterialRamp = [B.charDeep, C3_COPPER_RAMP[0]!, C3_COPPER_RAMP[1]!, C3_COPPER_RAMP[2]!];
  for (const side of [-1, 1] as const) {
    const pts: Pt2[] = [
      [70, 6],
      [44, 8],
      [22, 18],
      [8, 34],
      [6, 176],
      [16, 196],
      [40, 210],
      [74, 214],
    ];
    // Jagged torn keel edge
    for (let y = 206; y >= 12; y -= 12) {
      const jag = Math.round((hash2d(y >> 2, side + 3, 303) - 0.5) * 16);
      pts.push([80 + jag, y]);
    }
    const poly = side < 0 ? pts : pts.map(([x, y]) => [w - x, y + 3] as const);
    px.shadePoly(poly, CHAR_RAMP, { baseHeight: 0.66, specPower: 10, camberX: 0.4, camberY: 0.2 });
    const ox = (x: number, ww: number) => (side < 0 ? x : w - x - ww);
    px.bevelPlate(ox(12, 16), 30, 16, 150, scorchedEmerald, 2, 0.72, 10);
    px.bevelPlate(ox(40, 10), 20, 10, 180, scorchedCopper, 1, 0.74, 10);
    for (let y = 44; y <= 170; y += 30) {
      const cx = side < 0 ? 9 : w - 9;
      px.dome(cx, y, 7, 9, scorchedEmerald, 0.7, 10);
    }
    paintSocketWell(px, side < 0 ? 30 : w - 30, side < 0 ? 52 : 168, 9, scorchedEmerald);
  }
  // Twisted broken steel cross-ribs bridging the parted keel
  for (let k = 1; k <= 3; k++) {
    const ry = Math.round(18 + (184 * k) / 4);
    px.line(76, ry - 4, 108, ry + 5, E.steelDark, 255, 3);
    px.line(76, ry - 4, 108, ry + 5, E.steelLight, 255, 1);
  }
  paintScorch(px, 66, 110, 16, 313, true);
  paintScorch(px, 118, 80, 15, 323, true);
  paintScorch(px, 44, 50, 12, 333, true);
  paintScorch(px, 140, 170, 13, 343, true);
  paintCrack(px, 20, 120, 64, 150, 353, C3_EMERALD_RAMP[3]!, true);
  paintCrack(px, 164, 60, 122, 34, 363, C3_EMERALD_RAMP[3]!, true);
  px.outline(E.outline, 1, false);
  return px.finalize('boss_c3_hulk_split', 'L2_GroundUnits', 0.5, 0.5, 2, includeNormals);
}

export function bakeBossC3Battleship(includeNormals: boolean): BakedSprite2x[] {
  return [
    bakeHull(includeNormals),
    bakeSplitHulk(includeNormals),
    bakeWake(0, includeNormals),
    bakeWake(1, includeNormals),
    bakeGenericScar('boss_c3_hull_scar_1', 88, 172, 1, C3_EMERALD_RAMP[4]!, 310, 'L2_GroundUnits', includeNormals),
    bakeGenericScar('boss_c3_hull_scar_2', 88, 172, 2, C3_EMERALD_RAMP[4]!, 310, 'L2_GroundUnits', includeNormals),
    bakeGenericScar('boss_c3_hull_scar_3', 88, 172, 3, C3_EMERALD_RAMP[4]!, 310, 'L2_GroundUnits', includeNormals),
    bakeFlak(false, includeNormals),
    bakeFlak(true, includeNormals),
    bakeHatch(includeNormals),
    bakeGenericTurretWreck('boss_c3_turret_wreck', 46, 46, 0, C3_EMERALD_RAMP[4]!, 320, 'L2_GroundUnits', includeNormals),
    bakeGenericTurretWreck('boss_c3_turret_wreck_1', 46, 46, 1, C3_EMERALD_RAMP[4]!, 321, 'L2_GroundUnits', includeNormals),
    ...bakeWingedCoreSet(includeNormals),
  ];
}
