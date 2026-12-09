// Classic Stage 10 ("CITADEL STRONGHOLD", v0.8 wave 6 task t10): final Classic stage.
// Hard-surface fortress: 100% coded terrain & landmarks (no PixelLab organic tiles needed).
// Art direction (report D): "terracotta brick and riveted gunmetal ramparts lit by furnace grates and searchlights".
// Concentric defensive rings mapped faithfully from the semantic grid (src/content/classic/classicTilemaps.ts):
//   - Outer moat & canal locks (a, kind 0): woven water in a dark oily green-black ramp with faint oil-sheen
//   - Fortified moat bridge (h, kind 7): riveted gunmetal & terracotta-parapet causeway casting hard shadow on moat
//   - Outer killing ground (p, rows 20-107): scorched dark earth, dragon's-teeth tank traps, blast craters, track ruts
//   - Stepped curtain walls (q, kind 16): terracotta brickwork + gunmetal plinths, buttresses, gun galleries, bastion towers
//   - Elevated citadel terraces (o, kind 14): stepped terracotta ashlar decks framed in gunmetal (rows 285-299 = dark Boss Forecourt)
//   - Recessed trenches (u, kind 20): deep shadowed ditches with sunken glowing furnace grates
//   - Inner foundry courts & Great Furnace Hall (p, rows 108-285): near-black large slabs, twin rail tracks, ammo lifts,
//     glowing orange furnace grates with baked warm slab rims, and transverse girder ribs.
// Regenerate: `node tools/tilegen/stage/build.mjs classic_s10 [--preview <dir>] [--check]`.
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { quadUpper } from '../coded.mjs';
import { readGroundSpawns } from '../landmarks.mjs';
import { FIELD_W, readSemanticGrid, semAt } from '../lattice.mjs';
import { CODE, rolesFromRamp } from '../sea.mjs';
import { paintCitadel } from '../../../artgen/stages/classic_s10_citadel.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');

export const stage = 'classic_s10';
export const palette = { file: 'assets/palettes/classic_s10.json', order: ['sea', 'masonry', 'iron'] };

/** Lattice materials (ids = index). Land/water boundary is sharp coded geometry; landPass paints exact citadel architecture. */
export const materials = ['WATER', 'FLOOR', 'DECK', 'WALL', 'BRIDGE'];
const [WATER, FLOOR, DECK, WALL, BRIDGE] = materials.map((_, i) => i);

// Semantic kinds actually present in classic_s10: 0 water, 7 bridge, 14 steel deck, 15 foundry floor, 16 wall, 20 trench.
const K_BRIDGE = 7;
const K_DECK = 14;
const K_FLOOR = 15;
const K_WALL = 16;
const K_TRENCH = 20;

const SEMANTIC = {
  waterKind: 0,
  waterBonus: 1.28, // preserves the 1-column west moat canal (col 3, rows 108-135) cleanly
  defaultClass: K_FLOOR,
  classOf(k) {
    if (k === K_BRIDGE) return K_BRIDGE;
    if (k === K_WALL) return K_WALL;
    if (k === K_DECK) return K_DECK;
    return K_FLOOR;
  },
};

const SPAWNS_SPEC = {
  file: 'src/content/classic/classicStages6to10.ts',
  from: 'function buildStage10Events',
  to: '/* Sector definitions',
};

/** Read ALL classic_s10 ground & sea spawns (including truckConvoy and raw scrollPx turrets) so landmarks stay clear. */
function readAllStage10Spawns() {
  const COL_W = FIELD_W / 20;
  const out = [...readGroundSpawns(ROOT, SPAWNS_SPEC)];
  const src = readFileSync(join(ROOT, SPAWNS_SPEC.file), 'utf8');
  const s = src.slice(src.indexOf(SPAWNS_SPEC.from), src.indexOf(SPAWNS_SPEC.to));
  for (const m of s.matchAll(/\.truckConvoy\(R\((\d+)\), C\((\d+)\)/g)) {
    out.push({ id: 'truckConvoy', x: (Number(m[2]) + 0.5) * COL_W, y: Number(m[1]) * 16 + 8 });
  }
  for (const m of s.matchAll(/\.sea\(R\((\d+)\), '([a-z_]+)', C\((\d+)\)/g)) {
    out.push({ id: m[2], x: (Number(m[3]) + 0.5) * COL_W, y: Number(m[1]) * 16 + 8 });
  }
  for (const m of s.matchAll(/\.ground\((\d[\d_]*), '([a-z_]+)', C\((\d+)\)/g)) {
    const wy = Number(m[1].replace(/_/g, '')) + 360;
    out.push({ id: m[2], x: (Number(m[3]) + 0.5) * COL_W, y: wy });
  }
  return out;
}
const ALL_SPAWNS = readAllStage10Spawns();

/** Crisp hard-edged water/land Wang tile (radius 1 px: square masonry/quay/bridge corners, zero beach blobs). */
function waterToLandTile(mask, landCode) {
  const t = new Uint8Array(256).fill(CODE.DEEP);
  for (let y = 0; y < 16; y++) {
    for (let x = 0; x < 16; x++) {
      if (quadUpper(mask, x, y, 1)) t[y * 16 + x] = landCode;
    }
  }
  return t;
}

export function define({ P }) {
  const { K } = P;
  const S = P.ramps.sea;
  const Ms = P.ramps.masonry;
  const Ir = P.ramps.iron;

  const B = Ms.slice(0, 7);   // B0..B6 terracotta brick
  const E = Ms.slice(7, 11);  // E0..E3 scorched killing ground
  const G = Ms.slice(11, 15); // G0..G3 furnace glow
  const F = Ir.slice(0, 5);   // F0..F4 dark inner court slabs
  const M = Ir.slice(5, 12);  // M0..M6 riveted gunmetal
  const R = Ir.slice(12, 15); // R0..R2 brass trim

  const sem = readSemanticGrid(join(ROOT, 'src/content/classic/classicTilemaps.ts'), stage);
  const solidFill = (code) => new Uint8Array(256).fill(code);
  let scorchedTiles = null;

  // Placeholder tile codes per material (immediately replaced by pixel-exact citadel pass in landPass)
  const matCode = {
    [WATER]: CODE.DEEP,
    [FLOOR]: F[1],
    [DECK]: B[3],
    [WALL]: B[4],
    [BRIDGE]: M[2],
  };

  return {
    meta: {
      generator: 'tools/tilegen/stage@1',
      sources: (weave) => [
        'assets/tiles/classic_s10/kit.json (PixelLab organic scorched-earth/rubble, cleaned)',
        'tools/artgen/stages/classic_s10_citadel.mjs (coded citadel architecture)',
        'tools/artgen/stages/classic_s10_landmarks.mjs (PixelLab + coded landmark pack)',
        `tools/tilegen/stage/sea.mjs (oily moat weave ${weave}, hard-edge quay pass)`,
      ],
    },
    kit: { index: 'assets/tiles/classic_s10/kit.json' },
    water: {
      material: WATER,
      roles: rolesFromRamp(S),
      weave: 'A',
      // All land is hard-edged fortress masonry/steel (no sand beach shelf or white surf foam!)
      hardEdgeTiles: /.*/,
      beach: { isSand: () => false, fill: F[1], wet: [F[0], F[1]] },
      coast: { shelfMin: 0, shelfSpan: 0, foamR: 0, darkT: 0.62, reefT: 0.99 },
      lapLevel: [1, 1, 2, 1],
      glint: ['D4', 'D5', 'F0'],
      glintCell: 56,
      glintChance: 16,
    },
    semantic: SEMANTIC,
    material({ k }) {
      if (k === K_BRIDGE) return BRIDGE;
      if (k === K_WALL) return WALL;
      if (k === K_DECK) return DECK;
      return FLOOR;
    },
    repair() {
      // Every pair has a transition and composeTile handles 3+ materials, so no material repair is needed
      return undefined;
    },
    bases: (kit) => {
      // Cache the 16 cleaned organic scorched-earth/rubble Wang tiles for use in landPass (Outer Killing Ground)
      scorchedTiles = new Array(16);
      scorchedTiles[0] = kit.tile('scorched_v0');
      scorchedTiles[15] = kit.tile('rubble_v0');
      for (let m = 1; m < 15; m++) scorchedTiles[m] = kit.wang('scorched_rubble', m);
      return {
        [WATER]: [['water', solidFill(CODE.DEEP)]],
        [FLOOR]: [['floor', solidFill(F[1])]],
        [DECK]: [['deck', solidFill(B[3])]],
        [WALL]: [['wall', solidFill(B[4])]],
        [BRIDGE]: [['bridge', solidFill(M[2])]],
      };
    },
    transitions: [
      { lo: WATER, up: FLOOR, name: 'water_floor', make: (m) => waterToLandTile(m, F[1]) },
      { lo: WATER, up: DECK, name: 'water_deck', make: (m) => waterToLandTile(m, B[3]) },
      { lo: WATER, up: WALL, name: 'water_wall', make: (m) => waterToLandTile(m, B[4]) },
      { lo: WATER, up: BRIDGE, name: 'water_bridge', make: (m) => waterToLandTile(m, M[2]) },
      { lo: FLOOR, up: DECK, name: 'floor_deck', make: () => solidFill(F[1]) },
      { lo: FLOOR, up: WALL, name: 'floor_wall', make: () => solidFill(F[1]) },
      { lo: FLOOR, up: BRIDGE, name: 'floor_bridge', make: () => solidFill(M[2]) },
      { lo: DECK, up: WALL, name: 'deck_wall', make: () => solidFill(B[3]) },
      { lo: DECK, up: BRIDGE, name: 'deck_bridge', make: () => solidFill(M[2]) },
      { lo: WALL, up: BRIDGE, name: 'wall_bridge', make: () => solidFill(B[4]) },
    ],
    composeTile({ nw, ne, sw, se }) {
      const mask = (nw !== WATER ? 1 : 0) | (ne !== WATER ? 2 : 0) | (sw !== WATER ? 4 : 0) | (se !== WATER ? 8 : 0);
      if (mask === 15) return solidFill(F[1]);
      if (mask === 0) return solidFill(CODE.DEEP);
      const landMat = [nw, ne, sw, se].find((m) => m !== WATER) ?? FLOOR;
      return waterToLandTile(mask, matCode[landMat]);
    },
    landPass(r, RW, RH, { landmarks, sea }) {
      const N = RW * RH;
      // Top-down canvas (y = RH - 1 - R; y=0 is north/top of stage, y=RH-1 is south/start)
      const c = new Uint8Array(N);
      for (let y = 0; y < RH; y++) c.set(r.subarray((RH - 1 - y) * RW, (RH - y) * RW), y * RW);

      // Build exact pixel masks: `water` strictly from the raster so 100% water/solid agreement is locked!
      const water = new Uint8Array(N);
      const bridge = new Uint8Array(N);
      const deck = new Uint8Array(N);
      const wall = new Uint8Array(N);
      const trench = new Uint8Array(N);

      const solidKindAt = (x, wy) => {
        const lx = Math.max(0, Math.min(FIELD_W - 1, x - 1));
        const k = semAt(sem, lx, wy);
        if (k !== 0) return k;
        // Edge land pixel inside a water-border tile: inherit nearest non-water semantic kind
        for (const [dx, dy] of [[-4, 0], [4, 0], [0, -4], [0, 4], [-8, 0], [8, 0], [0, -8], [0, 8]]) {
          const nk = semAt(sem, Math.max(0, Math.min(FIELD_W - 1, lx + dx)), wy + dy);
          if (nk !== 0) return nk;
        }
        return K_FLOOR;
      };

      for (let y = 0; y < RH; y++) {
        const R = RH - 1 - y;
        const wy = R - 8;
        for (let x = 0; x < RW; x++) {
          const p = y * RW + x;
          if (sea.isSeaCode(c[p])) {
            water[p] = 1;
            continue;
          }
          const k = solidKindAt(x, wy);
          if (k === K_BRIDGE) bridge[p] = 1;
          else if (k === K_WALL) wall[p] = 1;
          else if (k === K_DECK) deck[p] = 1;
          else if (k === K_TRENCH) trench[p] = 1;
        }
      }

      // Turret pads for ground/wall turrets so they sit on recessed brass-and-iron barbettes
      const turretPads = ALL_SPAWNS
        .filter((s) => /turret/.test(s.id))
        .map((s) => ({ x: Math.round(s.x) + 1, y: RH - 1 - (Math.round(s.y) + 8) }))
        .filter((p) => p.x >= 0 && p.x < RW && p.y >= 0 && p.y < RH && !water[p.y * RW + p.x]);

      // Landmark bounding boxes in top-down canvas coordinates (keep floor set-pieces & towers clear of them)
      const lmBoxes = landmarks.map((l) => ({
        x0: l.x + 1 - 4,
        x1: l.x + 1 + l.w + 4,
        y0: RH - 1 - (l.y + 8) - 4,
        y1: RH - 1 - (l.y - l.h + 8) + 4,
      }));

      // Key architectural zone boundaries in top-down canvas y (wy = RH - 1 - y - 8 -> y = RH - 9 - wy)
      const wyToY = (wy) => RH - 9 - wy;
      const bossRowY = wyToY(285 * 16);   // rows 285..299: Boss Keep Forecourt (dark, clean, majestic)
      const killEndY = wyToY(108 * 16);   // rows 20..107: Outer Killing Ground
      const plazaStartY = wyToY(211 * 16); // rows 180..211: Citadel Bastion Plaza & Gatehouse Chokepoint
      const plazaEndY = wyToY(180 * 16);

      const stats = paintCitadel(c, RW, RH, { water, bridge, deck, wall, trench }, {
        K, B, E, G, F, M, R, CODE, turretPads, bossRowY, killEndY, plazaStartY, plazaEndY, lmBoxes, scorchedTiles,
      });

      for (let y = 0; y < RH; y++) r.set(c.subarray(y * RW, (y + 1) * RW), (RH - 1 - y) * RW);
      return stats;
    },
    landmarks: {
      pack: 'assets/sprites/classic_s10-landmarks',
      spritePrefix: 'v8p_lm_s10_',
      spawns: ALL_SPAWNS,
      window: 360,
      start: 330, // first landmark lands cleanly around y ~ 490..520 (<= 540) right past the outer moat bridge
      clear: [24, 28],
      xScore(cx, type, w0) {
        // train_shed is 52 px wide (rail portal at x0 + 23 -> cx = x0 + 26 -> aim cx = 183 to align 1:1 with x = 180 rail!)
        if (type === 'train_shed') return 2.5 * Math.min(Math.abs(cx - 91), Math.abs(cx - 183));
        if (type === 'wrecked_siege' && w0 < 700) return -80 + 0.1 * Math.abs(cx - 135);
        return 0.1 * Math.abs(cx - FIELD_W / 2);
      },
      rules: {
        // Every landmark stays well clear of the top boss arena (y <= 4500) and outer moat (y >= 360)
        wrecked_siege: { on: [FLOOR], y: [380, 1700] },
        searchlight_tower: { on: [FLOOR, DECK], y: [420, 4480] },
        flak_tower: { on: [FLOOR, DECK], y: [460, 4480] },
        gatehouse: { on: [FLOOR, DECK], y: [500, 4460] },
        smokestack: { on: [FLOOR, DECK], y: [600, 4480] },
        train_shed: { on: [FLOOR], y: [2400, 4420] },
        banner_masts: { on: [FLOOR, DECK], y: [420, 4480] },
        ammo_crane: { on: [FLOOR, DECK], y: [1200, 4460] },
      },
    },
  };
}
