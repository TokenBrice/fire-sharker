// Classic Stage 10 ("CITADEL STRONGHOLD", v0.8 wave 6 task t10 + wave 8 task q4): final Classic stage.
// Regenerate: `node tools/tilegen/stage/build.mjs classic_s10 [--preview <dir>] [--check]`.
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { quadUpper } from '../coded.mjs';
import { readGroundSpawns } from '../landmarks.mjs';
import { FIELD_W, readSemanticGrid, semAt } from '../lattice.mjs';
import { loadNb3BiomeTiles32, loadNb3BiomeTiles48, pickNb3Base32 } from '../nb3_classic_biomes_build.mjs';
import { CODE, rolesFromRamp } from '../sea.mjs';
import { paintCitadel } from '../../../artgen/stages/classic_s10_citadel.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');

export const stage = 'classic_s10';
export const palette = { file: 'assets/palettes/classic_s10.json', order: ['sea', 'masonry', 'iron'] };

export const materials = ['WATER', 'FLOOR', 'DECK', 'WALL', 'BRIDGE'];
const [WATER, FLOOR, DECK, WALL, BRIDGE] = materials.map((_, i) => i);

const K_BRIDGE = 7;
const K_DECK = 14;
const K_FLOOR = 15;
const K_WALL = 16;
const K_TRENCH = 20;

const SEMANTIC = {
  waterKind: 0,
  waterBonus: 1.28,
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

function waterToLandTile(mask, landCode) {
  const t = new Uint8Array(256).fill(CODE.DEEP);
  for (let y = 0; y < 16; y++) {
    for (let x = 0; x < 16; x++) {
      if (quadUpper(mask, x, y, 1)) t[y * 16 + x] = landCode;
    }
  }
  return t;
}

function stitchMacro48(kit, prefix) {
  const patch = new Uint8Array(48 * 48);
  for (let ty = 0; ty < 3; ty++) {
    for (let tx = 0; tx < 3; tx++) {
      const tile = kit.tile(`${prefix}_${tx}_${ty}`);
      for (let y = 0; y < 16; y++) {
        patch.set(tile.subarray(y * 16, y * 16 + 16), (ty * 16 + y) * 48 + tx * 16);
      }
    }
  }
  return patch;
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
  const M = Ir.slice(5, 12);  // M0..M6 gunmetal plates
  const R = Ir.slice(12, 15); // R0..R2 brass trim

  const sem = readSemanticGrid(join(ROOT, 'src/content/classic/classicTilemaps.ts'), stage);
  const solidFill = (code) => new Uint8Array(256).fill(code);
  // NB3 seamless dark iron & armored stone citadel flagstones (48x48 outer killing ground + 32x32 courtyard patina for <= 1950 tiles!)
  const nb3CitadelFloor = loadNb3BiomeTiles32(ROOT, 'nb3_classic_citadel_stone.png', [F[0], F[1], F[2]], { prefix: 'nb3_s10_floor', toneMap: [0, 1, 1, 1] });
  const nb3CitadelEarth = loadNb3BiomeTiles48(ROOT, 'nb3_classic_citadel_stone.png', [E[0], E[1], E[2]], { prefix: 'nb3_s10_earth', toneMap: [0, 0, 1, 2] });
  const nb3CitadelRubble = loadNb3BiomeTiles48(ROOT, 'nb3_classic_citadel_stone.png', [E[0], E[1], E[2], E[3]], { prefix: 'nb3_s10_rubble', toneMap: [0, 0, 2, 3] });
  let scorchedTiles = null;
  let earthPatch48 = null;
  let rubblePatch48 = null;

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
        'assets/tiles/classic_s10/kit.json (Wave 8 q4 PixelLab organic scorched-earth & quilted 48x48 rubble)',
        'tools/artgen/stages/classic_s10_citadel.mjs (chamfered citadel walls & monumental Keep Forecourt sequence)',
        'tools/artgen/stages/classic_s10_landmarks.mjs (Wave 8 q4 PixelLab colossal statues, barbican gate & pylons)',
        `tools/tilegen/stage/sea.mjs (oily moat weave ${weave}, hard-edge quay pass)`,
      ],
    },
    kit: { index: 'assets/tiles/classic_s10/kit.json' },
    water: {
      material: WATER,
      roles: rolesFromRamp(S),
      weave: 'nb3_harbor',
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
      return undefined;
    },
    bases: (kit) => {
      scorchedTiles = new Array(16);
      scorchedTiles[0] = kit.tile('scorched_v0');
      scorchedTiles[15] = kit.tile('rubble_v0');
      for (let m = 1; m < 15; m++) scorchedTiles[m] = kit.wang('scorched_rubble', m);
      earthPatch48 = nb3CitadelEarth.patch48;
      rubblePatch48 = nb3CitadelRubble.patch48;
      return {
        [WATER]: [['water', solidFill(CODE.DEEP)]],
        [FLOOR]: nb3CitadelFloor.tiles,
        [DECK]: [['deck', solidFill(B[3])]],
        [WALL]: [['wall', solidFill(B[4])]],
        [BRIDGE]: [['bridge', solidFill(M[2])]],
      };
    },
    pickBase(m, ids, i, j) {
      if (m === FLOOR) return pickNb3Base32(ids, i, j);
      return ids[0];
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
      const c = new Uint8Array(N);
      for (let y = 0; y < RH; y++) c.set(r.subarray((RH - 1 - y) * RW, (RH - y) * RW), y * RW);

      const water = new Uint8Array(N);
      const bridge = new Uint8Array(N);
      const deck = new Uint8Array(N);
      const wall = new Uint8Array(N);
      const trench = new Uint8Array(N);

      const solidKindAt = (x, wy) => {
        const lx = Math.max(0, Math.min(FIELD_W - 1, x - 1));
        const k = semAt(sem, lx, wy);
        if (k !== 0) return k;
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

      const turretPads = ALL_SPAWNS
        .filter((s) => /turret/.test(s.id))
        .map((s) => ({ x: Math.round(s.x) + 1, y: RH - 1 - (Math.round(s.y) + 8) }))
        .filter((p) => p.x >= 0 && p.x < RW && p.y >= 0 && p.y < RH && !water[p.y * RW + p.x]);

      const lmBoxes = landmarks.map((l) => ({
        x0: l.x + 1 - 4,
        x1: l.x + 1 + l.w + 4,
        y0: RH - 1 - (l.y + 8) - 4,
        y1: RH - 1 - (l.y - l.h + 8) + 4,
      }));

      const wyToY = (wy) => RH - 9 - wy;
      const bossRowY = wyToY(285 * 16);
      const killEndY = wyToY(108 * 16);
      const plazaStartY = wyToY(211 * 16);
      const plazaEndY = wyToY(180 * 16);

      const stats = paintCitadel(c, RW, RH, { water, bridge, deck, wall, trench }, {
        K, B, E, G, F, M, R, CODE, turretPads, bossRowY, killEndY, plazaStartY, plazaEndY,
        lmBoxes, scorchedTiles, earthPatch48, rubblePatch48,
      });

      // Wave D3: Enrich the late dark courtyard & marshalling grid (rows 200..247, wy 3200..3956, including at3300!)
      // Strictly preserves water/solid classification (non-sea codes only), stays tile-aligned for < 2 MB RAM,
      // and avoids all turretPads, landmarks, rails, and existing architecture.
      paintLateCourtyardRichness(c, RW, RH, { water, bridge, deck, wall, trench }, {
        K, B, E, G, F, M, R, turretPads, lmBoxes, wyToY,
      });

      // NB3 armored citadel flagstones patina across open bare dark courtyard paving:
      // 32x32 toroidal on pure open floor tiles and 16x16 NB3 slice on mixed wall/shadow/rail/Wave-D3 tiles so
      // EVERY courtyard pixel has armored NB3 texture while keeping decoded stage RAM strictly <= 2 MB!
      const snap = c.slice();
      const floor16 = nb3CitadelFloor.tiles[0][1];
      const isFloorTone = (v) => v === F[0] || v === F[1] || v === F[2];
      const rowsT = RH / 16;
      const colsT = RW / 16;
      for (let tr = 0; tr < rowsT; tr++) {
        const y0 = tr * 16;
        for (let tc = 0; tc < colsT; tc++) {
          const x0 = tc * 16;
          let pureOpenF1 = true;
          for (let ly = 0; ly < 16 && pureOpenF1; ly++) {
            const off = (y0 + ly) * RW + x0;
            for (let lx = 0; lx < 16; lx++) {
              const p = off + lx;
              if (water[p] || bridge[p] || deck[p] || wall[p] || trench[p]) {
                pureOpenF1 = false;
                break;
              }
              const v = snap[p];
              if (v !== F[1] && !((lx === 0 || ly === 0) && v === F[0])) {
                pureOpenF1 = false;
                break;
              }
            }
          }
          for (let ly = 0; ly < 16; ly++) {
            const y = y0 + ly;
            if (y <= 0 || y >= RH - 1) continue;
            for (let lx = 0; lx < 16; lx++) {
              const x = x0 + lx;
              if (x <= 0 || x >= RW - 1) continue;
              const p = y * RW + x;
              if (water[p] || bridge[p] || deck[p] || wall[p] || trench[p]) continue;
              if (snap[p] !== F[1]) continue;
              if (pureOpenF1) {
                c[p] = nb3CitadelFloor.sampleCanvas(x, y, RH);
              } else if (
                lx > 0 && lx < 15 && ly > 0 && ly < 15 &&
                isFloorTone(snap[p - 1]) &&
                isFloorTone(snap[p + 1]) &&
                isFloorTone(snap[p - RW]) &&
                isFloorTone(snap[p + RW])
              ) {
                c[p] = floor16[(ly << 4) | lx];
              }
            }
          }
        }
      }

      for (let y = 0; y < RH; y++) r.set(c.subarray(y * RW, (y + 1) * RW), (RH - 1 - y) * RW);
      return stats;
    },
    landmarks: {
      pack: 'assets/sprites/classic_s10-landmarks',
      spritePrefix: 'v8p_lm_s10_',
      spawns: ALL_SPAWNS,
      window: 310,
      start: 330,
      clear: [24, 28],
      // Keep decorative landmarks off the painted Defensive Moat Chasm (wy 3960..4080) & Barbican Curtain (wy 4104..4188)
      // and off the twin colossal pylons (wy 3870..3930) so Keep Forecourt monuments stay completely unobstructed!
      avoidBands: [
        { y0: 3948, y1: 4200 },
      ],
      xScore(cx, type, w0) {
        if (type === 'train_shed') {
          const pref = w0 >= 3100 && w0 <= 3450 ? -150 : 0;
          return pref + 2.5 * Math.min(Math.abs(cx - 91), Math.abs(cx - 183));
        }
        if (type === 'barbican_gate') return -160 + 0.6 * Math.abs(cx - 136);
        if (type === 'colossus_statue') return -160 + 0.6 * Math.abs(cx - 56);
        if (type === 'keep_pylon') return -160 + 0.6 * Math.abs(cx - 216);
        // Break up the late dark courtyard (at3300, wy 3300..3660) with weathered marshalling set-pieces!
        if (w0 >= 3400 && w0 <= 3720) {
          if (type === 'rubble_ruin') return -140 + 0.4 * Math.abs(cx - 46);
          if (type === 'ammo_crane') return -130 + 0.4 * Math.abs(cx - 136);
          if (type === 'wrecked_siege') return -125 + 0.4 * Math.abs(cx - 46);
          if (type === 'smokestack') return -120 + 0.4 * Math.abs(cx - 46);
        }
        if (type === 'wrecked_siege' && w0 < 700) return -80 + 0.1 * Math.abs(cx - 135);
        if (type === 'rubble_ruin' && w0 < 1200) return -60 + 0.1 * Math.abs(cx - 135);
        return 0.1 * Math.abs(cx - FIELD_W / 2);
      },
      rules: {
        wrecked_siege: { on: [FLOOR], y: [380, 3680] },
        rubble_ruin: { on: [FLOOR], y: [500, 3680] },
        searchlight_tower: { on: [FLOOR, DECK], y: [520, 3400] },
        flak_tower: { on: [FLOOR, DECK], y: [700, 3400] },
        smokestack: { on: [FLOOR, DECK], y: [900, 3680] },
        train_shed: { on: [FLOOR], y: [3380, 3440] },
        banner_masts: { on: [FLOOR, DECK], y: [480, 3680] },
        ammo_crane: { on: [FLOOR, DECK], y: [1100, 3680] },
        // Final ~1,000 px Keep Forecourt Hero Set-Pieces (barbican stays cleanly south of the wy=3898 pylons!)
        barbican_gate: { on: [FLOOR, DECK], y: [3750, 3830] },
        colossus_statue: { on: [FLOOR, DECK], y: [4210, 4390] },
        keep_pylon: { on: [FLOOR, DECK], y: [4360, 4560] },
      },
    },
  };
}

/**
 * Wave D3: Breaks up the repetitive dark paved courtyard grid around `at3300` (rows 200..247, wy 3200..3956)
 * using strictly 16x16 tile-aligned periodic architectural motifs (keeping total stage RAM well under 2 MB!):
 *   - 32x32 weathered flagstone patina, hairline cracks, and sunken corner plates on open dark floor
 *   - Tile-aligned terracotta-and-iron flanking marshalling galleries (cols 1 [x=16..31] & 15 [x=240..255])
 *     cleanly outside the furnace grates (x=42, 230) with stately 64px-periodic recessed iron drainage bays
 *   - Central recessed iron cable/drainage spine channel (col 8) with 64px-periodic brass tie-clamps
 *   - Clean recessed steel ammo-lift deck (resolves orange grate overlap at wy ~3600)
 *   - Armoured steel-and-brass rail terminus bumper stops at north ends of twin rail tracks (x=88, x=180)
 * Strictly preserves 100% water/solid semantic agreement (uses only non-sea codes K, F, M, B, E, R, G).
 */
function paintLateCourtyardRichness(c, W, H, masks, ctx) {
  const { water, bridge, deck, wall, trench } = masks;
  const { K, B, E, G, F, M, R, turretPads, lmBoxes, wyToY } = ctx;

  const isBareFloor = (p) => {
    if (water[p] || bridge[p] || deck[p] || wall[p] || trench[p]) return false;
    const v = c[p];
    return v === F[0] || v === F[1] || v === F[2];
  };
  const nearLm = (x0, y0, x1, y1) => lmBoxes.some((b) => x0 < b.x1 && x1 > b.x0 && y0 < b.y1 && y1 > b.y0);
  const nearTurret = (x, y, rad) => turretPads.some((p) => Math.abs(p.x - x) <= rad && Math.abs(p.y - y) <= rad);

  // Tile-aligned Y bounds: canvas top-down y = H - 9 - wy; tile rows align where (H - 1 - y) % 16 === 0.
  const snapTileY = (wy) => {
    const r = Math.round((wy + 8) / 16) * 16;
    return Math.max(0, Math.min(H - 1, H - 1 - r));
  };
  const yardY0 = snapTileY(3680);
  const yardY1 = snapTileY(3200);
  const flankY0 = snapTileY(3952);

  // 1. Tile-aligned 32x32 weathered flagstone patina & organic mortar hairline cracks on open dark paving
  //    (clean dark architectural stone — NO rhythmic brown striped rectangles!).
  for (let y = flankY0; y < yardY1; y++) {
    const inFlank = y < yardY0;
    const my = (H - 1 - y) & 31;
    for (let x = 16; x < W - 16; x++) {
      if (inFlank && x >= 92 && x <= 180) continue;
      if (!inFlank && ((x >= 80 && x < 96) || (x >= 176 && x < 192))) continue;
      const p = y * W + x;
      if (!isBareFloor(p)) continue;

      const mx = x & 31;
      if (c[p] === F[1]) {
        const crackA = (mx >= 5 && mx <= 11 && my === 7 + ((mx - 5) >> 1)) || (mx === 11 && my >= 10 && my <= 13);
        const crackB = (mx >= 21 && mx <= 27 && my === 24 - ((mx - 21) >> 1));
        const bolt = (mx === 14 || mx === 15) && (my === 14 || my === 15);
        const recessEdge = (mx === 2 && my >= 4 && my <= 12) || (my === 18 && mx >= 18 && mx <= 26);
        if (crackA || crackB) {
          c[p] = K;
        } else if (bolt) {
          c[p] = (mx === 14 && my === 14) ? M[1] : M[0];
        } else if (recessEdge) {
          c[p] = F[0];
        } else if ((mx === 3 && my >= 4 && my <= 12) || (my === 19 && mx >= 18 && mx <= 26)) {
          c[p] = F[2];
        }
      }
    }
  }

  // 2. Tile-aligned Flanking Marshalling Service Galleries (exact tile col 1 [x=16..31] & col 15 [x=240..255]
  //    in wy 3232..3664): cleanly OUTSIDE the furnace grates (x=42, 230) with stately 64px-periodic grates!
  const apronY0 = snapTileY(3664);
  const apronY1 = snapTileY(3232);
  for (let y = apronY0; y < apronY1; y++) {
    const gy = (H - 1 - y) & 63;
    for (const [ax0, ax1] of [[16, 31], [240, 255]]) {
      for (let x = ax0; x <= ax1; x++) {
        const p = y * W + x;
        if (water[p] || bridge[p] || deck[p] || wall[p] || trench[p]) continue;
        if (c[p] === G[0] || c[p] === G[1] || c[p] === G[2] || c[p] === G[3]) continue;
        if (c[p] === M[3] || c[p] === M[4] || c[p] === M[2]) continue;
        if (nearLm(x - 2, y - 2, x + 2, y + 2)) continue;
        if (nearTurret(x, y, 14)) continue;

        const lx = x - ax0; // 0..15 (1 full tile col!)
        if (lx === 0) c[p] = M[3];
        else if (lx === 1) c[p] = M[1];
        else if (lx === 15) c[p] = K;
        else if (lx === 14) c[p] = M[0];
        else if (gy >= 20 && gy <= 35 && lx >= 4 && lx <= 11) {
          // Recessed dark iron floor drainage bay every 64 px
          const frame = gy === 20 || gy === 35 || lx === 4 || lx === 11;
          if (frame) c[p] = (gy === 35 || lx === 4) ? M[2] : K;
          else if ((lx & 1) === 0) c[p] = M[1];
          else c[p] = (gy === 27 || gy === 28) ? M[0] : K;
        } else {
          // Quiet dark weathered terracotta-brick marshalling gallery
          const row = (gy >> 3) & 1;
          const bx = (lx + row * 6) % 12;
          const by = gy & 7;
          if (by === 0 || bx === 0) c[p] = B[0];
          else if (by === 1 && bx < 10) c[p] = B[2];
          else c[p] = B[1];
        }
      }
    }
  }

  // 3. Tile-aligned Central Marshalling Spine Channel (exact tile col 8 [x=128..143] in wy 3312..3648):
  //    Recessed iron cable/drainage trench with 64px-periodic steel & brass clamps!
  const spineY0 = snapTileY(3648);
  const spineY1 = snapTileY(3312);
  for (let y = spineY0; y < spineY1; y++) {
    const sy = (H - 1 - y) & 63;
    for (let x = 128; x < 144; x++) {
      const p = y * W + x;
      if (!isBareFloor(p)) continue;
      if (nearLm(x - 2, y - 2, x + 2, y + 2)) continue;
      if (nearTurret(x, y, 14)) continue;
      const lx = x - 128;
      if (lx === 0) c[p] = M[2];
      else if (lx === 15) c[p] = K;
      else if (lx === 1 || lx === 14) c[p] = lx === 1 ? F[0] : M[1];
      else if (sy >= 28 && sy <= 35) {
        if (sy === 35) c[p] = M[3];
        else if (sy === 28) c[p] = K;
        else if (lx <= 3 || lx >= 12) c[p] = R[0];
        else c[p] = M[1];
      } else {
        if ((lx & 3) === 0 || (sy & 7) === 0) c[p] = M[0];
        else c[p] = K;
      }
    }
  }

  // 4. Clean up the overlapping orange grate on the ammo lift at y ≈ wyToY(3608), x=120..152:
  const liftCy = Math.ceil((wyToY(3680) + 64) / 32) * 32;
  if (liftCy >= spineY0 && liftCy <= spineY1 && !nearLm(118, liftCy - 14, 154, liftCy + 14)) {
    const hw = 15, hh = 11;
    for (let dy = -hh; dy <= hh + 6; dy++) {
      for (let dx = -hw; dx <= hw; dx++) {
        const x = 136 + dx, y = liftCy + dy;
        if (x < 2 || x >= W - 2 || y < 0 || y >= H) continue;
        const p = y * W + x;
        if (water[p] || bridge[p] || deck[p] || wall[p] || trench[p]) continue;
        if (dy > hh) {
          if (c[p] === G[0] || c[p] === G[1] || c[p] === G[2] || c[p] === G[3]) c[p] = F[1];
          continue;
        }
        const ax = Math.abs(dx), ay = Math.abs(dy);
        if (ax === hw || ay === hh) c[p] = (dx === -hw || dy === -hh) ? M[4] : F[0];
        else if (ax === hw - 1 || ay === hh - 1) c[p] = (dx === -(hw - 1) || dy === -(hh - 1)) ? K : M[3];
        else if (ax >= hw - 4 && ay >= hh - 3) c[p] = (dx < 0 && dy < 0) ? R[2] : R[1];
        else if (ax === hw - 2 || ay === hh - 2) c[p] = K;
        else if (dx === 0) c[p] = F[0];
        else if (dy % 4 === 0) c[p] = M[1];
        else c[p] = (dy === -(hh - 3) || dx === -(hw - 3)) ? M[3] : M[2];
      }
    }
  }

  // 5. Armoured Rail Terminus Buffer Stops at north end of both rails (x=88 and x=180, y=wyToY(3664)):
  const bufY = wyToY(3664);
  for (const rx of [88, 180]) {
    if (nearLm(rx - 10, bufY - 6, rx + 10, bufY + 10) || nearTurret(rx, bufY, 16)) continue;
    for (let dy = 1; dy <= 7; dy++) {
      for (let dx = -4; dx <= 10; dx++) {
        const x = rx + dx, y = bufY + dy;
        if (x < 2 || x >= W - 2 || y < 0 || y >= H) continue;
        const p = y * W + x;
        if (!water[p] && !wall[p] && !trench[p] && dy >= 2) c[p] = K;
      }
    }
    for (let dy = -3; dy <= 3; dy++) {
      for (let dx = -7; dx <= 7; dx++) {
        const x = rx + dx, y = bufY + dy;
        if (x < 2 || x >= W - 2 || y < 0 || y >= H) continue;
        const p = y * W + x;
        if (water[p] || wall[p] || trench[p]) continue;
        if (dy === -3 || dx === -7) c[p] = M[4];
        else if (dy === 3 || dx === 7) c[p] = K;
        else if (dy === 2) c[p] = M[1];
        else if (Math.abs(dx) >= 4 && Math.abs(dy) <= 1) c[p] = R[1];
        else if (Math.abs(dx) <= 2) c[p] = B[3];
        else c[p] = M[2];
      }
    }
  }

  // 6. Quiet Processional Avenue Outer Flank Terracotta Curb Strips (tile cols 1 [x=16..31] & 15 [x=240..255],
  //    wy 3712..3936, cleanly outside the wy=3898 flanking obelisk pylons at x=60, 212!).
  for (let y = snapTileY(3936); y < snapTileY(3712); y++) {
    const sy = (H - 1 - y) & 63;
    for (const [fx0, fx1] of [[16, 31], [240, 255]]) {
      for (let x = fx0; x <= fx1; x++) {
        const p = y * W + x;
        if (!isBareFloor(p)) continue;
        if (nearLm(x - 2, y - 2, x + 2, y + 2)) continue;
        if (nearTurret(x, y, 16)) continue;
        const lx = x - fx0;
        if (lx === 0) c[p] = M[2];
        else if (lx === 15) c[p] = K;
        else if (sy === 0 || sy === 32) c[p] = F[0];
        else if (sy >= 12 && sy <= 19 && lx >= 4 && lx <= 11) {
          c[p] = (lx === 4 || sy === 19) ? M[1] : (lx & 1) === 0 ? M[0] : K;
        } else {
          c[p] = (sy & 7) === 0 ? B[0] : B[1];
        }
      }
    }
  }
}
