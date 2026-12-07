/**
 * Fire Sharker v0.6 — Native 2× Hi-Bit Heavy Set-Piece Vehicles, Destructible Landmarks & Ruined Husks
 * (`enemiesHeavy.ts`).
 *
 * ZERO PixiJS / DOM imports — pure deterministic `Px2x` pixel-art bakery safe for headless Vitest.
 *
 * Bakes the 9 Wave 2 Toaplan heavy set-piece sprites (all facing DOWN, +Y, toward the player):
 *  - `enemy_heavy_landship`      (L2, 64×80): twin-tread-per-side armored siege crawler with two recessed
 *                                  turret barbettes (`HEAVY_LANDSHIP_TURRET_SOCKETS_2X`) for `enemy_heavy_turret`.
 *  - `enemy_heavy_cruiser`       (L2, 56×96): tapered steel battleship hull, tiered command bridge, bow/stern
 *                                  barbette rings (`HEAVY_CRUISER_TURRET_SOCKETS_2X`) & muted bow-wave foam.
 *  - `enemy_super_bomber`        (L3, 96×72): 4-engine twin-boom aerial fortress with swept heavy wing,
 *                                  prop-blur discs, glazed nose & subtle red/amber squadron wing stripes.
 *  - `enemy_heavy_turret`        (L2, 28×28): rotating twin-barrel beveled steel cupola (pivot `HEAVY_TURRET_PIVOT_2X`).
 *  - `enemy_destructible_hangar` (L2, 56×48): corrugated arched steel hangar on a concrete apron, dark open bay,
 *                                  parked-aircraft hint & amber roof beacon.
 *  - `enemy_destructible_bridge` (L2, 64×40): fortified steel truss bridge deck with stone abutments & 2 lanes.
 *  - `husk_heavy_landship`, `husk_destructible_hangar`, `husk_destructible_bridge` (L1, matching footprints):
 *    scorched wreck decals with twisted girders, soot halos and glowing ember craters.
 *
 * Palette discipline: every colour is drawn from audited `palette.ts` tokens already proven safe across
 * raw + protanopia + deuteranopia + tritanopia + high-contrast (0 forbidden magenta/violet pixels).
 * Lighting follows the shared `Px2x` convention: north-west key light, cool bottom-right rim fill and a
 * crisp dark `ENEMY.outline` silhouette.
 */
import { AIRFRAME, BOSS_S1, ENEMY, GROUND_FX, TERRAIN_S1, V03_LIVING } from '../../palette';
import { Px2x, hash2d, type BakeOptions, type BakedSprite2x, type MaterialRamp, type Pt2 } from './px2x';

const E = ENEMY;
const B = BOSS_S1;
const V = V03_LIVING;
const G = GROUND_FX;

// ─────────────────────────────────────────────────────────────────────────────
// Public contracts
// ─────────────────────────────────────────────────────────────────────────────

/** All 9 v0.6 heavy set-piece sprite IDs baked by `bakeHeavySprites2x`. */
export const HEAVY_SPRITE_IDS = [
  'enemy_heavy_landship',
  'enemy_heavy_cruiser',
  'enemy_super_bomber',
  'enemy_heavy_turret',
  'enemy_destructible_hangar',
  'enemy_destructible_bridge',
  'husk_heavy_landship',
  'husk_destructible_hangar',
  'husk_destructible_bridge',
] as const;

export type HeavySpriteId = (typeof HEAVY_SPRITE_IDS)[number];

/** Locked native 2× dimensions `[width, height]` for every heavy set-piece sprite. */
export const HEAVY_SPRITE_SIZES_2X: Readonly<Record<HeavySpriteId, readonly [number, number]>> = {
  enemy_heavy_landship: [64, 80],
  enemy_heavy_cruiser: [56, 96],
  enemy_super_bomber: [96, 72],
  enemy_heavy_turret: [28, 28],
  enemy_destructible_hangar: [56, 48],
  enemy_destructible_bridge: [64, 40],
  husk_heavy_landship: [64, 80],
  husk_destructible_hangar: [56, 48],
  husk_destructible_bridge: [64, 40],
};

/**
 * `enemy_heavy_turret` rotation pivot (cupola centre) in native 2× sprite space (continuous coords,
 * top-left origin). Matches the baked anchor `(14 / 28, 11 / 28)`.
 */
export const HEAVY_TURRET_PIVOT_2X: readonly [number, number] = [14, 11];

/** `enemy_heavy_landship` recessed turret barbette centres in native 2× `64×80` hull space (continuous coords). */
export const HEAVY_LANDSHIP_TURRET_SOCKETS_2X: Readonly<Record<'rear' | 'front', readonly [number, number]>> = {
  rear: [32, 28],
  front: [32, 50],
};

/** `enemy_heavy_cruiser` barbette ring centres in native 2× `56×96` hull space (continuous coords). */
export const HEAVY_CRUISER_TURRET_SOCKETS_2X: Readonly<Record<'stern' | 'bow', readonly [number, number]>> = {
  stern: [28, 19],
  bow: [28, 70],
};

// ─────────────────────────────────────────────────────────────────────────────
// Audited material ramps (index 0 = deepest shadow → last = highlight)
// ─────────────────────────────────────────────────────────────────────────────

const OLIVE_RAMP: MaterialRamp = [E.oliveDeep, E.oliveDark, E.olive, E.oliveLight, E.oliveHi];
const STEEL_RAMP: MaterialRamp = [E.steelDeep, E.steelDark, E.steel, E.steelLight, E.steelHi];
const GUNMETAL_RAMP: MaterialRamp = [E.steelDeep, E.steelDark, E.steel, E.steelLight];
const SLATE_RAMP: MaterialRamp = [E.slateDeep, E.slateDark, E.slate, E.slateLight, E.slateHi];
const NAVAL_HULL_RAMP: MaterialRamp = [0x1c2832, 0x2c3d4a, 0x415666, 0x5c7585, 0x829ba8];
const CONCRETE_RAMP: MaterialRamp = [V.concreteDark, E.concreteDark, E.concrete, E.concreteLight];
const STONE_RAMP: MaterialRamp = [0x3d3326, 0x564631, 0x6e5b42, 0x8a7456];
const BRIDGE_STEEL_RAMP: MaterialRamp = [V.bridgeDark, V.bridgeMid, V.bridgeLight, V.bridgeHi, E.steelLight];
const ROAD_RAMP: MaterialRamp = [TERRAIN_S1.tarmacDark, TERRAIN_S1.tarmac, TERRAIN_S1.tarmacLight];
const GLASS_RAMP: MaterialRamp = [E.glass, AIRFRAME.canopy, E.glassHi, AIRFRAME.canopyHi, AIRFRAME.glint];
const AMBER_LAMP_RAMP: MaterialRamp = [B.coreDeep, B.coreDark, B.core, B.coreLight, B.coreHot];
const CHAR_RAMP: MaterialRamp = [B.charDeep, B.char, B.charLight, E.steelDark, E.steel];

// ─────────────────────────────────────────────────────────────────────────────
// Shared heavy-armor detail helpers
// ─────────────────────────────────────────────────────────────────────────────

/** Heavy cleated track belt with lit cleat ridges, dark recesses and sprocket highlights. */
function paintHeavyTrack(px: Px2x, x: number, y: number, w: number, h: number, period = 4): void {
  px.rect(x, y, w, h, E.tread, 255, 0.32);
  for (let yy = y; yy < y + h; yy++) {
    const m = (yy - y) % period;
    for (let xx = x; xx < x + w; xx++) {
      if (xx === x || xx === x + w - 1) {
        px.set(xx, yy, E.steelDeep, 255, 0.42);
      } else if (m === 0) {
        px.set(xx, yy, E.treadLight, 255, 0.6, 0, -0.55, 0.84);
      } else if (m === 1) {
        px.set(xx, yy, E.steelDark, 255, 0.48, 0, 0.3, 0.95);
      }
    }
  }
  // Drive sprocket & idler wheel highlights at both belt ends
  px.rect(x + 1, y + 1, Math.max(1, w - 2), 2, E.steel, 255, 0.66);
  px.set(x + 1, y + 1, E.steelLight, 255, 0.74);
  px.rect(x + 1, y + h - 3, Math.max(1, w - 2), 2, E.steelDark, 255, 0.5);
}

/** Recessed armored barbette pit (raised steel ring, dark well, 10 rim rivets). */
function paintBarbette(px: Px2x, cx: number, cy: number, r: number, ringRamp: MaterialRamp): void {
  px.dome(cx, cy, r + 1.6, r + 1.6, ringRamp, 0.58, 12);
  for (let y = Math.floor(cy - r); y <= Math.ceil(cy + r); y++) {
    for (let x = Math.floor(cx - r); x <= Math.ceil(cx + r); x++) {
      const d = Math.hypot(x - cx, y - cy);
      if (d > r) continue;
      if (d > r - 1.3) {
        // Inner lip: lit on the far (south-east) wall, shadowed on the near (north-west) wall
        const lit = x - cx + (y - cy) > 0;
        px.set(x, y, lit ? E.steelDark : E.steelDeep, 255, 0.22);
      } else {
        px.set(x, y, E.muzzle, 255, 0.12);
      }
    }
  }
  for (let k = 0; k < 10; k++) {
    const a = (k / 10) * Math.PI * 2;
    px.set(cx + Math.cos(a) * (r + 0.9), cy + Math.sin(a) * (r + 0.9), E.rivet, 255, 0.74);
  }
}

/** Charred blast crater core with smouldering ember centre (optionally glowing in the emissive mask). */
function paintEmberCrater(px: Px2x, cx: number, cy: number, r: number, seed: number, glow = true): void {
  for (let y = Math.floor(cy - r); y <= Math.ceil(cy + r); y++) {
    for (let x = Math.floor(cx - r); x <= Math.ceil(cx + r); x++) {
      if (!px.inBounds(x, y)) continue;
      const d = Math.hypot(x - cx, y - cy) / Math.max(1, r);
      const u = d + (hash2d(x, y, seed) - 0.5) * 0.3;
      if (u > 1) continue;
      if (u < 0.16) {
        px.set(x, y, B.coreDark, 255, 0.34);
        if (glow) px.setEmissive(x, y, B.core, 200);
      } else if (u < 0.3) {
        px.set(x, y, hash2d(x, y, seed + 7) > 0.5 ? V.huskEmber : B.emberDim, 255, 0.3);
        if (glow && hash2d(x, y, seed + 11) > 0.55) px.setEmissive(x, y, B.coreDark, 150);
      } else if (u < 0.62) {
        px.set(x, y, B.charDeep, 245, 0.24);
      } else {
        px.set(x, y, hash2d(x, y, seed + 3) > 0.5 ? G.scorchAsh : G.scorch, 210, 0.34);
      }
    }
  }
}

/** Twisted girder: a bent 2-segment steel beam with a lit top edge and dark underside. */
function paintTwistedGirder(px: Px2x, pts: readonly Pt2[]): void {
  for (let i = 0; i + 1 < pts.length; i++) {
    const [ax, ay] = pts[i]!;
    const [bx, by] = pts[i + 1]!;
    px.line(ax, ay + 1, bx, by + 1, E.steelDeep, 255, 1, 0.4);
    px.line(ax, ay, bx, by, E.steel, 255, 1, 0.78);
    px.line(ax, ay - 1, bx, by - 1, E.steelLight, 255, 1, 0.84);
  }
}

/** Soot halo: dithered semi-transparent scorch pixels painted ONLY into still-transparent pixels. */
function paintSootHalo(px: Px2x, cx: number, cy: number, rx: number, ry: number, seed: number): void {
  for (let y = Math.floor(cy - ry); y <= Math.ceil(cy + ry); y++) {
    for (let x = Math.floor(cx - rx); x <= Math.ceil(cx + rx); x++) {
      if (!px.inBounds(x, y) || px.alphaAt(x, y) > 0) continue;
      const dx = (x - cx) / rx;
      const dy = (y - cy) / ry;
      const d = Math.sqrt(dx * dx + dy * dy);
      if (d > 1) continue;
      const n = hash2d(x, y, seed);
      if (n > 0.86 - d * 0.5) continue;
      const a = Math.round(150 * (1 - d) + 40);
      px.set(x, y, n < 0.3 ? G.scorchCore : n < 0.6 ? G.scorch : G.scorchAsh, a, 0.12);
    }
  }
}

/** Glowing ember sparks scattered deterministically inside a rect (albedo + emissive). */
function paintEmberSparks(px: Px2x, x0: number, y0: number, w: number, h: number, count: number, seed: number): void {
  for (let i = 0; i < count; i++) {
    const x = x0 + Math.floor(hash2d(i, 1, seed) * w);
    const y = y0 + Math.floor(hash2d(i, 2, seed) * h);
    if (px.alphaAt(x, y) === 0) continue;
    const hot = hash2d(i, 3, seed) > 0.6;
    px.set(x, y, hot ? B.core : B.coreDark, 255, 0.4);
    px.setEmissive(x, y, hot ? B.coreLight : B.core, hot ? 230 : 170);
  }
}

/** Jag a wreck silhouette by clearing hashed pixels on the exposed rim of an opaque region. */
function rag(px: Px2x, x0: number, y0: number, w: number, h: number, seed: number, threshold = 0.55): void {
  const cut: [number, number][] = [];
  for (let y = y0; y < y0 + h; y++) {
    for (let x = x0; x < x0 + w; x++) {
      if (px.alphaAt(x, y) === 0) continue;
      const edge =
        px.alphaAt(x - 1, y) === 0 || px.alphaAt(x + 1, y) === 0 || px.alphaAt(x, y - 1) === 0 || px.alphaAt(x, y + 1) === 0;
      if (edge && hash2d(x, y, seed) > threshold) cut.push([x, y]);
    }
  }
  for (const [x, y] of cut) px.clear(x, y);
}

/** Small amber warning lamp / beacon: lens dome + glow pixels (albedo + emissive). */
function paintAmberLamp(px: Px2x, cx: number, cy: number, r: number): void {
  px.dome(cx, cy, r + 1, r + 1, GUNMETAL_RAMP, 0.7, 10);
  px.dome(cx, cy, r, r, AMBER_LAMP_RAMP, 0.95, 24, B.core);
  px.set(cx - r * 0.4, cy - r * 0.4, B.coreHot, 255, 1);
  px.setEmissive(cx - r * 0.4, cy - r * 0.4, B.coreHot, 255);
}

/** Horizontal prop-blur disc centred on pixel-centre `cx` (may be `.5`) with a bright hub (semi-transparent blades). */
function paintPropBlur(px: Px2x, cx: number, cy: number, halfW: number): void {
  for (let x = Math.ceil(cx - halfW); x <= Math.floor(cx + halfW); x++) {
    const dist = Math.abs(x - cx) / Math.max(1, halfW);
    const a = Math.round((1 - dist * 0.5) * 170);
    px.set(x, cy, dist < 0.3 ? AIRFRAME.cowlHi : AIRFRAME.prop, a, 0.7);
    px.set(x, cy + 1, AIRFRAME.cowlLight, Math.round(a * 0.55), 0.6);
    if (Math.abs(x - cx) < 1) px.set(x, cy, E.steelHi, 255, 0.92);
  }
}

function mirrorX(pts: readonly Pt2[], w: number): Pt2[] {
  return pts.map(([x, y]) => [w - x, y] as const);
}

// ─────────────────────────────────────────────────────────────────────────────
// L2 — Heavy Landship (64×80)
// ─────────────────────────────────────────────────────────────────────────────

function paintLandshipTracks(px: Px2x): void {
  // Twin heavy tracks per side: long outer belts + shorter inner belts (multi-tread siege crawler)
  paintHeavyTrack(px, 1, 4, 8, 72, 4);
  paintHeavyTrack(px, 55, 4, 8, 72, 4);
  paintHeavyTrack(px, 9, 8, 6, 64, 3);
  paintHeavyTrack(px, 49, 8, 6, 64, 3);
}

function bakeHeavyLandship(includeNormals: boolean): BakedSprite2x {
  const px = new Px2x(64, 80, includeNormals);
  paintLandshipTracks(px);
  // Riveted armored side skirts overlapping the inner belts
  px.bevelPlate(8, 20, 8, 40, OLIVE_RAMP, 1, 0.72, 14);
  px.bevelPlate(48, 20, 8, 40, OLIVE_RAMP, 1, 0.72, 14);
  for (let y = 23; y <= 56; y += 6) {
    px.rivet(10, y, E.rivet, E.oliveDeep);
    px.rivet(52, y, E.rivet, E.oliveDeep);
  }
  // Main armored hull deck
  px.bevelPlate(14, 3, 36, 64, OLIVE_RAMP, 3, 0.76, 16);
  // Rear bolted gunmetal engine deck with radiator louvers
  px.bevelPlate(17, 5, 30, 12, GUNMETAL_RAMP, 1, 0.66, 10);
  for (let x = 27; x <= 35; x += 3) {
    px.rect(x, 7, 1, 8, E.steelDeep, 255, 0.3);
    px.rect(x + 1, 7, 1, 8, E.steelLight, 255, 0.7);
  }
  // Twin soot-stained exhaust vents (port & starboard)
  for (const vx of [19, 39]) {
    px.rect(vx, 7, 6, 5, E.muzzle, 255, 0.14);
    for (let k = 0; k < 3; k++) px.rect(vx + 1 + k * 2, 8, 1, 3, E.steelDeep, 255, 0.24);
    px.rect(vx, 12, 6, 1, E.steelLight, 255, 0.72);
    px.set(vx + 2, 9, B.emberDim, 255, 0.3);
    px.set(vx + 3, 10, B.emberDim, 255, 0.3);
  }
  // Amber warning lamp on the engine deck
  paintAmberLamp(px, 31.5, 4.5, 1.6);
  for (const [rx, ry] of [
    [18, 6],
    [45, 6],
    [18, 15],
    [45, 15],
  ] as const) {
    px.rivet(rx, ry, E.rivet, E.steelDeep);
  }
  // Recessed twin turret barbettes (`enemy_heavy_turret` sits on these)
  const [rsx, rsy] = HEAVY_LANDSHIP_TURRET_SOCKETS_2X.rear;
  const [fsx, fsy] = HEAVY_LANDSHIP_TURRET_SOCKETS_2X.front;
  paintBarbette(px, rsx - 0.5, rsy - 0.5, 7, GUNMETAL_RAMP);
  paintBarbette(px, fsx - 0.5, fsy - 0.5, 7, GUNMETAL_RAMP);
  // Mid-hull command cupola (port) + radio mast housing (starboard)
  px.dome(20, 39, 3.2, 3.0, OLIVE_RAMP, 0.9, 20);
  px.rect(19, 38, 2, 1, E.glass, 255, 0.86);
  px.set(19, 38, E.glassHi, 255, 0.9);
  px.bevelPlate(40, 36, 6, 6, GUNMETAL_RAMP, 1, 0.84, 16);
  px.line(43, 37, 46, 33, E.steelHi, 255, 1, 0.9);
  // Panel seams
  px.panelSeam(15, 18, 48, 18, E.oliveDeep, E.oliveHi);
  px.panelSeam(15, 60, 48, 60, E.oliveDeep, E.oliveHi);
  px.panelSeam(24, 37, 38, 37, E.oliveDeep, E.oliveHi);
  for (let y = 22; y <= 58; y += 9) {
    px.rivet(16, y, E.rivet, E.oliveDeep);
    px.rivet(46, y, E.rivet, E.oliveDeep);
  }
  // Sloped gunmetal front glacis (bow faces the player, +Y)
  const glacis: Pt2[] = [
    [14, 62],
    [50, 62],
    [47, 77],
    [17, 77],
  ];
  px.shadePoly(glacis, GUNMETAL_RAMP, { baseHeight: 0.7, specPower: 18, camberX: 0.4, camberY: 0.72 });
  px.panelSeam(17, 66, 46, 66, E.steelDeep, E.steelLight);
  // Headlamps & dozer tow hooks
  px.rect(20, 72, 3, 2, E.steelHi, 255, 0.86);
  px.rect(41, 72, 3, 2, E.steelHi, 255, 0.86);
  px.rect(29, 74, 6, 2, E.steelDeep, 255, 0.4);
  px.rivet(25, 69, E.rivet, E.steelDeep);
  px.rivet(38, 69, E.rivet, E.steelDeep);
  // Hazard chevrons along the glacis lip
  for (let x = 22; x <= 41; x += 2) {
    px.set(x, 76, ((x >> 1) & 1) === 0 ? E.hazard : E.outline, 255, 0.62);
  }
  px.outline(E.outline, 1, false);
  return px.finalize('enemy_heavy_landship', 'L2_GroundUnits', 0.5, 0.5, 2, includeNormals);
}

// ─────────────────────────────────────────────────────────────────────────────
// L2 — Heavy Cruiser (56×96)
// ─────────────────────────────────────────────────────────────────────────────

const CRUISER_HULL: readonly Pt2[] = [
  [17, 2],
  [39, 2],
  [48, 12],
  [50, 50],
  [46, 70],
  [36, 85],
  [28, 92],
  [20, 85],
  [10, 70],
  [6, 50],
  [8, 12],
];

function paintBowWave(px: Px2x): void {
  // Muted cyan-grey foam (never pure white so it never reads as a bullet core) peeling off the bow
  for (let k = 0; k <= 14; k++) {
    const t = k / 14;
    const yy = 93 - t * 18;
    const off = 2 + t * 1.5;
    for (const side of [-1, 1] as const) {
      const edgeX = 28 + side * (t < 0.45 ? t * 18 : 8 + (t - 0.45) * 18);
      const fx = edgeX + side * off;
      const n = hash2d(k, side + 2, 611);
      const col = n > 0.55 ? V.steamLight : V.geyserFoam;
      const a = Math.round(230 - t * 120);
      if (px.alphaAt(Math.round(fx), Math.round(yy)) === 0) px.set(fx, yy, col, a, 0.3);
      if (px.alphaAt(Math.round(fx + side), Math.round(yy + 1)) === 0) px.set(fx + side, yy + 1, V.geyserMid, Math.round(a * 0.6), 0.25);
    }
  }
  // Foam notch crest directly in front of the stem
  for (let x = 25; x <= 30; x++) {
    const a = 210 - Math.abs(x - 27.5) * 30;
    if (px.alphaAt(x, 94) === 0) px.set(x, 94, Math.abs(x - 27.5) < 1.5 ? V.steamLight : V.geyserFoam, a, 0.3);
    if (px.alphaAt(x, 95) === 0) px.set(x, 95, V.geyserMid, Math.round(a * 0.55), 0.25);
  }
  // Faint stern wake churn
  for (let x = 18; x <= 37; x++) {
    if (hash2d(x, 0, 612) < 0.55 && px.alphaAt(x, 0) === 0) px.set(x, 0, V.geyserFoam, 120, 0.25);
  }
}

function bakeHeavyCruiser(includeNormals: boolean): BakedSprite2x {
  const px = new Px2x(56, 96, includeNormals);
  // Tapered armored steel hull (bow toward the player)
  px.shadePoly(CRUISER_HULL, NAVAL_HULL_RAMP, { baseHeight: 0.72, specPower: 16, camberX: 0.6, camberY: 0.22 });
  // Gunmetal deck plating inset
  const deck: Pt2[] = [
    [19, 6],
    [37, 6],
    [44, 15],
    [45, 50],
    [41, 68],
    [28, 84],
    [15, 68],
    [11, 50],
    [12, 15],
  ];
  px.shadePoly(deck, SLATE_RAMP, { baseHeight: 0.78, specPower: 12, camberX: 0.32, camberY: 0.18 });
  // Deck plating seams & rivet rows
  for (const y of [11, 30, 61, 78]) {
    px.panelSeam(13, y, 42, y, E.slateDeep, E.slateHi);
  }
  for (let y = 16; y <= 66; y += 10) {
    px.rivet(13, y, E.rivet, E.slateDeep);
    px.rivet(42, y, E.rivet, E.slateDeep);
  }
  // Stern & bow barbette rings
  const [ssx, ssy] = HEAVY_CRUISER_TURRET_SOCKETS_2X.stern;
  const [bsx, bsy] = HEAVY_CRUISER_TURRET_SOCKETS_2X.bow;
  paintBarbette(px, ssx - 0.5, ssy - 0.5, 7, STEEL_RAMP);
  paintBarbette(px, bsx - 0.5, bsy - 0.5, 7, STEEL_RAMP);
  // Raked funnel with sooty bore
  px.dome(27.5, 30.5, 4.4, 3.6, STEEL_RAMP, 0.9, 20);
  px.dome(27.5, 30.5, 2.4, 1.8, [B.charDeep, B.char, B.charLight], 0.45, 6);
  // Tiered command bridge superstructure (3 decks + visor + mast)
  px.bevelPlate(17, 35, 22, 24, STEEL_RAMP, 2, 0.84, 16);
  px.bevelPlate(20, 38, 16, 17, NAVAL_HULL_RAMP, 2, 0.9, 18);
  px.bevelPlate(23, 42, 10, 9, STEEL_RAMP, 1, 0.96, 22);
  px.bevelPlate(24, 49, 8, 2, GLASS_RAMP, 1, 0.98, 26);
  px.line(19, 46, 36, 46, E.steelDark, 255, 1, 0.9);
  px.set(19, 46, E.steelHi, 255, 0.92);
  px.set(36, 46, E.steelHi, 255, 0.92);
  px.dome(27.5, 41.5, 2.2, 2.2, STEEL_RAMP, 1, 26);
  // Twin AA gun tubs port & starboard
  for (const [tx, ty] of [
    [13.5, 44],
    [41.5, 44],
    [15.5, 58],
    [39.5, 58],
  ] as const) {
    px.dome(tx, ty, 2.6, 2.6, GUNMETAL_RAMP, 0.86, 16);
    px.rect(Math.round(tx) - 1, ty + 1, 1, 3, E.barrel, 255, 0.84);
    px.rect(Math.round(tx) + 1, ty + 1, 1, 3, E.barrel, 255, 0.84);
  }
  // Bow anchor hawse pipes & stem plating
  px.panelSeam(28, 79, 28, 89, E.steelDeep);
  px.set(24, 82, E.muzzle, 255, 0.2);
  px.set(32, 82, E.muzzle, 255, 0.2);
  px.outline(E.outline, 1, false);
  paintBowWave(px);
  return px.finalize('enemy_heavy_cruiser', 'L2_GroundUnits', 0.5, 0.5, 2, includeNormals);
}

// ─────────────────────────────────────────────────────────────────────────────
// L3 — Super Bomber (96×72)
// ─────────────────────────────────────────────────────────────────────────────

const BOMBER_W = 95;
const BOMBER_WING: readonly Pt2[] = [
  [2, 22],
  [10, 19],
  [41, 27],
  [55, 27],
  [86, 19],
  [94, 22],
  [95, 27],
  [90, 31],
  [55, 47],
  [41, 47],
  [6, 31],
  [1, 27],
];

/** Leading/trailing-edge y at wing station `x` on the left half (mirrored for the right). */
function wingTrailingY(x: number): number {
  return 19 + ((x - 10) * 8) / 31;
}
function wingLeadingY(x: number): number {
  return 31 + ((x - 6) * 16) / 35;
}

function bakeSuperBomber(includeNormals: boolean): BakedSprite2x {
  const px = new Px2x(96, 72, includeNormals);
  // Twin-boom tailplane + fins (top = tail)
  px.bevelPlate(27, 4, 42, 6, SLATE_RAMP, 1, 0.7, 14);
  px.panelSeam(30, 7, 65, 7, E.slateDeep, E.slateHi);
  for (const fx of [28, 64]) {
    px.bevelPlate(fx, 1, 4, 11, OLIVE_RAMP, 1, 0.8, 16);
    px.rect(fx, 1, 4, 2, E.warnRed, 255, 0.84);
    px.set(fx, 1, E.blimpRedLight, 255, 0.9);
  }
  // Tail booms running back from the inner nacelles
  px.cylinder(29, 8, 6, 18, 'vertical', OLIVE_RAMP, 0.74, 16);
  px.cylinder(BOMBER_W - 34, 8, 6, 18, 'vertical', OLIVE_RAMP, 0.74, 16);
  // Swept heavy wing
  px.shadePoly(BOMBER_WING, SLATE_RAMP, { baseHeight: 0.72, specPower: 16, camberX: 0.5, camberY: 0.55 });
  // Wing spar seams & rivet rows
  const spar: Pt2[] = [
    [8, 25],
    [41, 37],
  ];
  px.panelSeam(spar[0]![0], spar[0]![1], spar[1]![0], spar[1]![1], E.slateDeep, E.slateHi);
  px.panelSeam(BOMBER_W - spar[0]![0], spar[0]![1], BOMBER_W - spar[1]![0], spar[1]![1], E.slateDeep, E.slateHi);
  for (let x = 12; x <= 38; x += 6) {
    const y = Math.round(25 + ((x - 8) * 12) / 33) + 2;
    px.rivet(x, y, E.rivet, E.slateDeep);
    px.rivet(BOMBER_W - x, y, E.rivet, E.slateDeep);
  }
  // Subtle red + amber squadron stripes across each outer wing panel
  for (const side of [0, 1] as const) {
    const stripe = (x0: number, x1: number, col: number): void => {
      const poly: Pt2[] = [
        [x0, wingTrailingY(x0) + 1],
        [x1, wingTrailingY(x1) + 1],
        [x1, wingLeadingY(x1) - 1],
        [x0, wingLeadingY(x0) - 1],
      ];
      px.fillPoly(side === 0 ? poly : mirrorX(poly, BOMBER_W + 1), col, 255, 0.74);
    };
    stripe(9, 11, E.warnRed);
    stripe(11, 12, E.hazard);
  }
  // 4 engine nacelles (outer + inner per side), spinners & spinning prop discs
  const leftNacelles: readonly (readonly [number, number, number, number])[] = [
    // [leftPixelX, width, topY, bottomY]
    [15, 6, 23, 50],
    [28, 8, 21, 52],
  ];
  const nacelles = [
    ...leftNacelles,
    ...leftNacelles.map(([x0, w, ty, by]) => [BOMBER_W + 1 - x0 - w, w, ty, by] as const),
  ];
  for (const [x0, nw, ty, by] of nacelles) {
    const ncx = x0 + nw / 2 - 0.5;
    px.cylinder(x0, ty, nw, by - ty, 'vertical', OLIVE_RAMP, 0.82, 20);
    // Cowl ring & turbo-supercharger exhaust
    px.rect(x0 + 1, by - 6, nw - 2, 1, E.oliveDeep, 255, 0.4);
    px.rect(Math.round(ncx) - 1, ty + 3, 2, 3, E.muzzle, 255, 0.2);
    px.set(Math.round(ncx) - 1, ty + 6, G.scorchAsh, 255, 0.3);
    px.dome(ncx, by, 2.2, 2.0, STEEL_RAMP, 0.95, 24);
    paintPropBlur(px, ncx, by + 2, 6);
  }
  // Armored olive fuselage, tail cone & tail-gunner glazing
  const tailCone: Pt2[] = [
    [42, 10],
    [54, 10],
    [51, 2],
    [45, 2],
  ];
  px.shadePoly(tailCone, OLIVE_RAMP, { baseHeight: 0.8, specPower: 16, camberX: 0.6, camberY: 0.2 });
  px.cylinder(41, 9, 14, 52, 'vertical', OLIVE_RAMP, 0.86, 20);
  px.dome(47.5, 3.5, 2.2, 2.0, GLASS_RAMP, 0.95, 26);
  // Fuselage armor panel seams + rivets
  for (const y of [18, 28, 40]) px.panelSeam(42, y, 53, y, E.oliveDeep, E.oliveHi);
  for (let y = 13; y <= 55; y += 6) {
    px.rivet(43, y, E.rivet, E.oliveDeep);
    px.rivet(51, y, E.rivet, E.oliveDeep);
  }
  // Dorsal twin-gun turret
  px.dome(47.5, 33.5, 3.6, 3.4, STEEL_RAMP, 0.95, 24);
  px.rect(46, 27, 1, 4, E.barrel, 255, 0.9);
  px.rect(49, 27, 1, 4, E.barrel, 255, 0.9);
  // Flight-deck canopy + glazed greenhouse nose
  px.dome(47.5, 50.5, 3.6, 4.2, GLASS_RAMP, 0.98, 28);
  px.dome(47.5, 62, 6.4, 7.6, GLASS_RAMP, 0.96, 26);
  for (const y of [58, 62, 66]) px.line(42, y, 53, y, E.steelDark, 255, 1, 0.88);
  px.line(47, 55, 47, 69, E.steelDark, 255, 1, 0.88);
  px.line(48, 55, 48, 69, E.steelDark, 255, 1, 0.88);
  px.set(45, 58, AIRFRAME.glint, 255, 1);
  // Nose gun barrels
  px.rect(46, 69, 1, 3, E.barrel, 255, 0.9);
  px.rect(49, 69, 1, 3, E.barrel, 255, 0.9);
  px.outline(E.outline, 1, false);
  return px.finalize('enemy_super_bomber', 'L3_AirUnits', 0.5, 0.5, 2, includeNormals);
}

// ─────────────────────────────────────────────────────────────────────────────
// L2 — Heavy Turret (28×28)
// ─────────────────────────────────────────────────────────────────────────────

function bakeHeavyTurret(includeNormals: boolean): BakedSprite2x {
  const px = new Px2x(28, 28, includeNormals);
  const cx = HEAVY_TURRET_PIVOT_2X[0] - 0.5;
  const cy = HEAVY_TURRET_PIVOT_2X[1] - 0.5;
  // Twin heavy cannon barrels pointing DOWN (+Y), with flared muzzle brakes
  for (const bx of [10, 15]) {
    px.cylinder(bx, 14, 3, 12, 'vertical', STEEL_RAMP, 0.76, 22);
    px.bevelPlate(bx - 1, 23, 5, 3, STEEL_RAMP, 1, 0.84, 22);
    px.rect(bx + 1, 26, 1, 1, E.muzzle, 255, 0.2);
  }
  // Armored gun mantlet
  px.bevelPlate(8, 15, 12, 4, GUNMETAL_RAMP, 1, 0.8, 16);
  // Beveled octagonal steel cupola
  const oct: Pt2[] = [
    [10, 4],
    [18, 4],
    [23, 8],
    [23, 14],
    [18, 18],
    [10, 18],
    [5, 14],
    [5, 8],
  ];
  px.shadePoly(oct, STEEL_RAMP, { baseHeight: 0.84, specPower: 20, camberX: 0.6, camberY: 0.5 });
  // Bevel catch-edges (lit north-west facets, shadowed south-east facets)
  px.line(10, 4, 5, 8, E.steelHi, 255, 1, 0.92);
  px.line(18, 17, 22, 14, E.steelDeep, 255, 1, 0.5);
  // Commander hatch dome + vision slit + rear vent
  px.dome(cx - 2.5, cy - 1.5, 2.8, 2.6, GUNMETAL_RAMP, 0.94, 18);
  px.rect(Math.round(cx) + 1, Math.round(cy) - 3, 4, 1, E.glass, 255, 0.86);
  px.set(Math.round(cx) + 1, Math.round(cy) - 3, E.glassHi, 255, 0.9);
  px.rect(11, 5, 6, 1, E.steelDeep, 255, 0.4);
  for (const [rx, ry] of [
    [7, 9],
    [20, 9],
    [7, 13],
    [20, 13],
  ] as const) {
    px.rivet(rx, ry, E.rivet, E.steelDeep);
  }
  px.outline(E.outline, 1, false);
  return px.finalize(
    'enemy_heavy_turret',
    'L2_GroundUnits',
    HEAVY_TURRET_PIVOT_2X[0] / 28,
    HEAVY_TURRET_PIVOT_2X[1] / 28,
    2,
    includeNormals,
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// L2 — Destructible Hangar (56×48)
// ─────────────────────────────────────────────────────────────────────────────

function paintApron(px: Px2x, seed: number, ramp: MaterialRamp = CONCRETE_RAMP): void {
  px.bevelPlate(1, 1, 54, 46, ramp, 2, 0.4, 6);
  // Expansion joints
  for (let x = 10; x < 54; x += 12) px.line(x, 2, x, 45, V.concreteSeam, 255, 1, 0.3);
  for (let y = 12; y < 46; y += 12) px.line(2, y, 53, y, V.concreteSeam, 255, 1, 0.3);
  // Oil stains & aggregate speckle
  for (let y = 2; y < 46; y++) {
    for (let x = 2; x < 54; x++) {
      const n = hash2d(x, y, seed);
      if (n < 0.05) px.set(x, y, E.concreteDark, 255, 0.36);
      else if (n > 0.975) px.set(x, y, E.concreteLight, 255, 0.44);
    }
  }
}

/** Corrugated arched roof: vertical-axis barrel curvature + ribbed per-row corrugation normals. */
function paintCorrugatedArch(px: Px2x, x0: number, y0: number, w: number, h: number, ramp: MaterialRamp): void {
  for (let y = y0; y < y0 + h; y++) {
    const phase = (y - y0) % 3;
    const ny = phase === 0 ? -0.42 : phase === 1 ? 0.05 : 0.36;
    for (let x = x0; x < x0 + w; x++) {
      const u = ((x - x0 + 0.5) / w) * 2 - 1;
      const nx = u * 0.92;
      const nz = Math.sqrt(Math.max(0.08, 1 - nx * nx));
      px.setShaded(x, y, ramp, nx, ny, nz, 0.45 + 0.45 * nz, 10, 0.2);
    }
  }
}

function bakeDestructibleHangar(includeNormals: boolean): BakedSprite2x {
  const px = new Px2x(56, 48, includeNormals);
  paintApron(px, 701);
  // Ground shadow cast south-east of the hangar
  px.rect(9, 6, 42, 32, V.concreteDark, 255, 0.3);
  // Corrugated steel arched blast roof
  paintCorrugatedArch(px, 7, 4, 42, 31, STEEL_RAMP);
  // Eave rails with rivets
  px.rect(7, 4, 42, 1, E.steelLight, 255, 0.7);
  px.rect(7, 4, 1, 31, E.steelDeep, 255, 0.4);
  px.rect(48, 4, 1, 31, E.steelDeep, 255, 0.4);
  for (let y = 7; y <= 32; y += 5) {
    px.rivet(8, y, E.rivet, E.steelDeep);
    px.rivet(46, y, E.rivet, E.steelDeep);
  }
  // Ridge ventilators
  for (const vy of [15.5, 23.5]) {
    px.dome(27.5, vy, 2.4, 1.8, GUNMETAL_RAMP, 0.86, 16);
    px.rect(26, Math.round(vy), 4, 1, E.steelDeep, 255, 0.4);
  }
  // Amber roof beacon at the ridge
  paintAmberLamp(px, 27.5, 8.5, 1.8);
  // Front gable face with sliding door leaves
  px.bevelPlate(7, 35, 42, 8, GUNMETAL_RAMP, 1, 0.6, 10);
  px.clear(7, 35);
  px.clear(48, 35);
  px.bevelPlate(8, 36, 5, 7, STEEL_RAMP, 1, 0.66, 12);
  px.bevelPlate(43, 36, 5, 7, STEEL_RAMP, 1, 0.66, 12);
  // Dark open bay door with a parked aircraft silhouette hinting inside
  px.rect(13, 36, 30, 7, E.muzzle, 255, 0.1);
  px.rect(14, 38, 28, 1, E.steelDeep, 255, 0.18);
  px.rect(26, 37, 4, 6, E.steelDark, 255, 0.24);
  px.set(27, 42, E.steel, 255, 0.28);
  px.rect(20, 37, 16, 1, E.steelDeep, 255, 0.2);
  px.set(24, 39, E.glass, 255, 0.22);
  // Door track & taxi hazard markings on the apron
  px.rect(8, 43, 40, 1, E.steelDeep, 255, 0.36);
  for (let x = 14; x <= 41; x += 4) px.rect(x, 45, 2, 1, E.hazard, 255, 0.44);
  px.outline(E.outline, 1, false);
  return px.finalize('enemy_destructible_hangar', 'L2_GroundUnits', 0.5, 0.5, 2, includeNormals);
}

// ─────────────────────────────────────────────────────────────────────────────
// L2 — Destructible Bridge (64×40)
// ─────────────────────────────────────────────────────────────────────────────

function paintStoneAbutment(px: Px2x, x0: number, w: number, seed: number, ramp: MaterialRamp = STONE_RAMP): void {
  px.bevelPlate(x0, 1, w, 38, ramp, 2, 0.6, 8);
  for (let y = 7; y < 38; y += 6) px.line(x0 + 1, y, x0 + w - 2, y, ramp[0]!, 255, 1, 0.3);
  for (let row = 0; row * 6 + 1 < 38; row++) {
    const yA = row * 6 + 2;
    const xs = (row & 1) === 0 ? [x0 + 3, x0 + 7] : [x0 + 5];
    for (const vx of xs) if (vx < x0 + w - 1) px.line(vx, yA, vx, Math.min(37, yA + 4), ramp[0]!, 255, 1, 0.3);
  }
  for (let y = 2; y < 38; y++) {
    for (let x = x0 + 1; x < x0 + w - 1; x++) {
      if (hash2d(x, y, seed) > 0.93) px.set(x, y, ramp[ramp.length - 1]!, 255, 0.7);
    }
  }
}

function paintTruss(px: Px2x, y0: number, x0: number, x1: number, ramp: MaterialRamp): void {
  // Top & bottom chords
  px.bevelPlate(x0, y0, x1 - x0, 2, ramp, 1, 0.86, 18);
  px.bevelPlate(x0, y0 + 5, x1 - x0, 2, ramp, 1, 0.82, 16);
  // Verticals + cross-bracing diagonals per 8 px bay
  for (let x = x0; x + 8 <= x1; x += 8) {
    px.line(x + 1, y0 + 2, x + 7, y0 + 4, V.bridgeHi, 255, 1, 0.78);
    px.line(x + 1, y0 + 4, x + 7, y0 + 2, V.bridgeMid, 255, 1, 0.66);
    px.rect(x, y0, 1, 7, V.bridgeLight, 255, 0.8);
  }
  px.rect(x1 - 1, y0, 1, 7, V.bridgeLight, 255, 0.8);
  for (let x = x0 + 4; x < x1; x += 8) {
    px.rivet(x, y0, E.rivet, V.bridgeDark);
    px.rivet(x, y0 + 5, E.rivet, V.bridgeDark);
  }
}

function bakeDestructibleBridge(includeNormals: boolean): BakedSprite2x {
  const px = new Px2x(64, 40, includeNormals);
  // Twin-lane roadway deck slab
  px.bevelPlate(8, 9, 48, 22, ROAD_RAMP, 1, 0.55, 6);
  for (let x = 10; x < 54; x += 6) {
    px.rect(x, 19, 3, 2, TERRAIN_S1.laneMark, 255, 0.6);
  }
  px.rect(9, 11, 46, 1, E.concreteLight, 255, 0.64);
  px.rect(9, 28, 46, 1, E.concreteDark, 255, 0.5);
  // Deck expansion joints
  for (const jx of [24, 40]) px.panelSeam(jx, 10, jx, 29, TERRAIN_S1.tarmacCrack, TERRAIN_S1.tarmacLight);
  // Heavy steel side trusses with X cross-bracing girders
  paintTruss(px, 2, 8, 56, BRIDGE_STEEL_RAMP);
  paintTruss(px, 31, 8, 56, BRIDGE_STEEL_RAMP);
  // Overhead portal frames at each end + mid-span lateral strut
  for (const fx of [10, 31, 52]) {
    px.rect(fx, 9, 2, 22, V.bridgeMid, 255, 0.74);
    px.rect(fx, 9, 1, 22, V.bridgeHi, 255, 0.8);
  }
  // Fortified stone abutments (bridge heads)
  paintStoneAbutment(px, 0, 10, 801);
  paintStoneAbutment(px, 54, 10, 802);
  px.outline(E.outline, 1, false);
  return px.finalize('enemy_destructible_bridge', 'L2_GroundUnits', 0.5, 0.5, 2, includeNormals);
}

// ─────────────────────────────────────────────────────────────────────────────
// L1 — Ruined Husks (scorched wreck decals)
// ─────────────────────────────────────────────────────────────────────────────

function bakeHuskHeavyLandship(includeNormals: boolean): BakedSprite2x {
  const px = new Px2x(64, 80, includeNormals);
  // Shredded track belts (segments blown away)
  for (const [tx, tw, ty, th, seed] of [
    [1, 8, 4, 72, 901],
    [55, 8, 4, 72, 902],
    [9, 6, 8, 64, 903],
    [49, 6, 8, 64, 904],
  ] as const) {
    // Long belt runs separated by blown-out gaps, some knocked sideways off their bogies
    let y = ty;
    let k = 0;
    while (y < ty + th) {
      const run = 8 + Math.floor(hash2d(k, 0, seed) * 14);
      const gap = 3 + Math.floor(hash2d(k, 1, seed) * 5);
      const len = Math.min(run, ty + th - y);
      const shift = hash2d(k, 2, seed) > 0.6 ? (tx < 32 ? -1 : 1) : 0;
      if (len >= 4) paintHeavyTrack(px, tx + shift, y, tw, len, 4);
      y += run + gap;
      k++;
    }
  }
  // Scorched, buckled hull slab
  px.bevelPlate(14, 4, 36, 62, CHAR_RAMP, 3, 0.56, 8);
  const glacis: Pt2[] = [
    [15, 63],
    [48, 61],
    [44, 76],
    [19, 74],
  ];
  px.shadePoly(glacis, CHAR_RAMP, { baseHeight: 0.5, specPower: 8, camberX: 0.5, camberY: 0.7, rollTilt: 0.3 });
  // Blown turret barbettes → glowing ember craters
  paintEmberCrater(px, 31.5, 27.5, 10, 911);
  paintEmberCrater(px, 31.5, 49.5, 9, 912);
  // Twisted girders & torn armor ribs
  paintTwistedGirder(px, [
    [16, 14],
    [26, 19],
    [30, 13],
  ]);
  paintTwistedGirder(px, [
    [36, 38],
    [45, 34],
    [48, 42],
  ]);
  paintTwistedGirder(px, [
    [18, 58],
    [25, 54],
    [24, 66],
  ]);
  px.line(38, 8, 46, 20, E.steelDark, 255, 2, 0.5);
  // Torn plate flaps
  px.bevelPlate(40, 56, 7, 4, GUNMETAL_RAMP, 1, 0.6, 10);
  px.bevelPlate(17, 30, 5, 6, GUNMETAL_RAMP, 1, 0.6, 10);
  paintEmberSparks(px, 14, 4, 36, 70, 26, 913);
  rag(px, 14, 3, 36, 75, 914, 0.6);
  px.outline(E.outline, 1, false);
  paintSootHalo(px, 31.5, 40, 31, 39, 915);
  return px.finalize('husk_heavy_landship', 'L1_GroundFX', 0.5, 0.5, 2, includeNormals);
}

function bakeHuskDestructibleHangar(includeNormals: boolean): BakedSprite2x {
  const px = new Px2x(56, 48, includeNormals);
  // Blackened, cracked apron
  paintApron(px, 921, [B.charDeep, V.concreteDark, E.concreteDark, E.concrete]);
  for (const [ax, ay, bx, by] of [
    [3, 40, 18, 30],
    [52, 6, 40, 16],
    [44, 44, 36, 33],
  ] as const) {
    px.line(ax, ay, bx, by, B.charDeep, 255, 1, 0.2);
  }
  // Charred hangar floor footprint
  px.bevelPlate(7, 4, 42, 39, CHAR_RAMP, 2, 0.45, 6);
  // Collapsed arch ribs: bent, broken spans of corrugated roof
  for (let i = 0; i < 7; i++) {
    const y = 7 + i * 5;
    const sag = (hash2d(i, 0, 922) - 0.5) * 6;
    const gapA = 14 + Math.floor(hash2d(i, 1, 922) * 10);
    const gapB = gapA + 4 + Math.floor(hash2d(i, 2, 922) * 8);
    paintTwistedGirder(px, [
      [8, y],
      [gapA, y + sag * 0.5],
    ]);
    paintTwistedGirder(px, [
      [gapB, y + sag],
      [47, y - sag * 0.3],
    ]);
  }
  // Surviving corrugated roof panels at the corners
  paintCorrugatedArch(px, 8, 5, 8, 7, CHAR_RAMP);
  paintCorrugatedArch(px, 40, 31, 8, 9, CHAR_RAMP);
  // Central blast crater with smouldering embers
  paintEmberCrater(px, 27.5, 23.5, 11, 923);
  paintEmberSparks(px, 8, 5, 40, 36, 20, 924);
  rag(px, 7, 4, 42, 39, 925, 0.62);
  px.outline(E.outline, 1, false);
  return px.finalize('husk_destructible_hangar', 'L1_GroundFX', 0.5, 0.5, 2, includeNormals);
}

function bakeHuskDestructibleBridge(includeNormals: boolean): BakedSprite2x {
  const px = new Px2x(64, 40, includeNormals);
  // Scorched stone abutments still standing
  paintStoneAbutment(px, 0, 10, 931, [B.charDeep, 0x3d3326, 0x564631, 0x6e5b42]);
  paintStoneAbutment(px, 54, 10, 932, [B.charDeep, 0x3d3326, 0x564631, 0x6e5b42]);
  // Broken deck stubs (centre span collapsed into the river)
  const leftStub: Pt2[] = [
    [8, 9],
    [24, 9],
    [21, 15],
    [26, 21],
    [20, 26],
    [23, 31],
    [8, 31],
  ];
  const rightStub: Pt2[] = [
    [41, 9],
    [56, 9],
    [56, 31],
    [43, 31],
    [39, 25],
    [44, 19],
    [38, 13],
  ];
  px.shadePoly(leftStub, CHAR_RAMP, { baseHeight: 0.5, specPower: 8, camberX: 0.3, camberY: 0.3, rollTilt: 0.25 });
  px.shadePoly(rightStub, CHAR_RAMP, { baseHeight: 0.5, specPower: 8, camberX: 0.3, camberY: 0.3, rollTilt: -0.25 });
  px.rect(10, 19, 3, 2, TERRAIN_S1.laneMark, 255, 0.5);
  px.rect(47, 19, 3, 2, TERRAIN_S1.laneMark, 255, 0.5);
  // Truss chords snapped at mid-span: twisted girders dangling into the gap
  for (const [y0, dip] of [
    [3, 5],
    [33, -5],
  ] as const) {
    px.bevelPlate(8, y0, 18, 2, CHAR_RAMP, 1, 0.7, 10);
    px.bevelPlate(39, y0, 17, 2, CHAR_RAMP, 1, 0.7, 10);
    paintTwistedGirder(px, [
      [25, y0 + 1],
      [30, y0 + 1 + dip],
      [28, y0 + 1 + dip * 1.6],
    ]);
    paintTwistedGirder(px, [
      [39, y0 + 1],
      [35, y0 + 1 + dip * 0.8],
    ]);
    for (let x = 9; x < 25; x += 8) px.line(x, y0, x + 6, y0 + 3, E.steelDark, 255, 1, 0.5);
    for (let x = 41; x < 55; x += 8) px.line(x, y0 + 3, x + 6, y0, E.steelDark, 255, 1, 0.5);
  }
  // Ember-lit torn deck ends
  paintEmberCrater(px, 20.5, 20.5, 5, 933);
  paintEmberCrater(px, 43.5, 19.5, 5, 934);
  paintEmberSparks(px, 8, 8, 48, 24, 14, 935);
  px.outline(E.outline, 1, false);
  paintSootHalo(px, 31.5, 20, 12, 18, 936);
  return px.finalize('husk_destructible_bridge', 'L1_GroundFX', 0.5, 0.5, 2, includeNormals);
}

// ─────────────────────────────────────────────────────────────────────────────
// Public entry point
// ─────────────────────────────────────────────────────────────────────────────

/** Bake all (or a filtered subset of) the 9 native 2× heavy set-piece vehicle, landmark & husk sprites. */
export function bakeHeavySprites2x(opts?: BakeOptions): Map<string, BakedSprite2x> {
  const includeNormals = opts?.includeNormals !== false;
  const onlyIds = opts?.onlyIds;
  const excludeIds = opts?.excludeIds;
  const catalog: readonly (readonly [HeavySpriteId, () => BakedSprite2x])[] = [
    ['enemy_heavy_landship', () => bakeHeavyLandship(includeNormals)],
    ['enemy_heavy_cruiser', () => bakeHeavyCruiser(includeNormals)],
    ['enemy_super_bomber', () => bakeSuperBomber(includeNormals)],
    ['enemy_heavy_turret', () => bakeHeavyTurret(includeNormals)],
    ['enemy_destructible_hangar', () => bakeDestructibleHangar(includeNormals)],
    ['enemy_destructible_bridge', () => bakeDestructibleBridge(includeNormals)],
    ['husk_heavy_landship', () => bakeHuskHeavyLandship(includeNormals)],
    ['husk_destructible_hangar', () => bakeHuskDestructibleHangar(includeNormals)],
    ['husk_destructible_bridge', () => bakeHuskDestructibleBridge(includeNormals)],
  ];
  const out = new Map<string, BakedSprite2x>();
  for (const [id, fn] of catalog) {
    if (onlyIds && !onlyIds.has(id)) continue;
    if (excludeIds && excludeIds.has(id)) continue;
    out.set(id, fn());
  }
  return out;
}
