// Classic Stage 4 (CHASM & RAIL YARDS, task g4): layered rust-red & ochre sandstone canyon plateau dropping into
// a deep blue-black abyssal gorge, bridged by shadowed steel rail trusses, riveted railway bastions with arched
// tunnel mouths, overhead signal gantries, and twin rail marshalling yards.
//
// Semantic kinds in classic_s4:
//   1  ('b') WATER_SHALLOW — 26 cells at north canyon canal (rows 266..271); woven dark indigo gorge river.
//   3  ('d') GRASS         — dry canyon scrub & rocky slopes.
//   12 ('m') DESERT_SAND   — raised sunlit ochre sandstone mesa flats.
//   16 ('q') FORTRESS_WALL — riveted steel-and-stone railway bastions & retaining decks (painted in landPass).
//   20 ('u') CHASM         — deep blue-black abyssal gorge (solid land in semantic truth, painted in chasm ramp).
//   21 ('v') RAIL_TRACK    — railway corridors & chasm rim crossings (coded tracks & truss bridges in landPass).
//   22 ('w') DIRT          — sunlit rust-red & ochre canyon plateau broken by scree shelves and dry scrub.
//
// Build: `node tools/tilegen/stage/build.mjs classic_s4 [--preview <dir>] [--check]`.
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readGroundSpawns } from '../landmarks.mjs';
import { hash, readSemanticGrid, valueNoise } from '../lattice.mjs';
import { reripple } from '../ripples.mjs';
import { CODE, rolesFromRamp } from '../sea.mjs';
import { S4_TRACKS, paintStage4Architecture } from '../../../artgen/stages/classic_s4_rails.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const COL_W = 270 / 20;

export const stage = 'classic_s4';
export const palette = { file: 'assets/palettes/classic_s4.json', order: ['sea', 'chasm', 'canyon', 'steel'] };

/** Lattice materials (ids = index). PLATEAU is the universal transition hub for all PixelLab Wang sets. */
export const materials = ['WATER', 'CHASM', 'PLATEAU', 'SCREE', 'SCRUB', 'MESA'];
const [WATER, CHASM, PLATEAU, SCREE, SCRUB, MESA] = materials.map((_, i) => i);

const K_WATER = 1;
const K_SCRUB = 3;
const K_MESA = 12;
const K_BASTION = 16;
const K_CHASM = 20;
const K_RAIL = 21;
const K_DIRT = 22;

const SEMANTIC = {
  classOf: (k) => {
    if (k === K_CHASM) return K_CHASM;
    if (k === K_BASTION) return K_BASTION;
    if (k === K_MESA) return K_MESA;
    if (k === K_SCRUB) return K_SCRUB;
    if (k === K_RAIL) return K_RAIL;
    return K_DIRT;
  },
  defaultClass: K_DIRT,
  waterKind: K_WATER,
};

const SPAWNS_REF = { file: 'src/content/classic/classicStages1to5.ts', from: 'const S4_EVENTS', to: 'export const CLASSIC_STAGE_4' };

/** Build landmark obstacle list: all real ground spawns + rail track corridors + bastion footprints so no landmark sits on tracks or walls. */
function buildLandmarkObstacles(sem) {
  const obs = readGroundSpawns(ROOT, SPAWNS_REF).map((s) => ({ ...s }));
  // Keep landmarks clear of every authored N-S rail track (samples every 28 px along each track)
  for (const tr of S4_TRACKS) {
    const x = tr.rx - 1;
    for (let y = tr.r0 * 16; y <= (tr.r1 + 1) * 16; y += 28) {
      obs.push({ id: `track_${tr.id}`, x, y });
    }
  }
  // Keep landmarks clear of bastion (`q`) walls so set-pieces sit on canyon earth/scree, not clipping wall edges
  for (let r = 0; r < sem.length; r += 2) {
    for (let c = 0; c < 20; c += 2) {
      if (sem[r][c] === K_BASTION) obs.push({ id: 'bastion', x: (c + 0.5) * COL_W, y: r * 16 + 8 });
    }
  }
  return obs;
}

export function define({ P }) {
  const { K } = P;
  const SEA = P.ramps.sea;
  const V = P.ramps.chasm;
  const CAN = P.ramps.canyon;
  const ST = P.ramps.steel;
  const PL = CAN.slice(0, 6); // P0..P5
  const Rc = CAN.slice(6, 10); // R0..R3
  const Sc = CAN.slice(10, 14); // S0..S3
  const B = ST.slice(0, 4); // B0..B3
  const G = ST.slice(4, 10); // G0..G5
  const M = ST.slice(10, 13); // M0..M2

  const sem = readSemanticGrid(join(ROOT, 'src/content/classic/classicTilemaps.ts'), stage);
  const obstacles = buildLandmarkObstacles(sem);

  // Check if a lattice vertex (i, j) is near a rail track corridor (keeps rail beds on clean plateau/scree)
  const nearTrack = (i, j) => {
    const px = i * 16; // raster x approx
    return S4_TRACKS.some((tr) => j >= tr.r0 - 1 && j <= tr.r1 + 1 && Math.abs(px - tr.rx) <= 18);
  };
  // Filter semantic bastion cells: drop tiny isolated 1-2 cell `q` markers AND close tiny 1-2 cell interior
  // cutouts inside solid bastion decks (e.g. r=209..213) so decks read as clean cohesive steel architecture.
  const bastionSem = new Uint8Array(sem.length * 20);
  for (let r = 0; r < sem.length; r++) for (let c = 0; c < 20; c++) {
    if (sem[r][c] !== K_BASTION) continue;
    let nbrs = 0;
    for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
      if (!dr && !dc) continue;
      const rr = r + dr, cc = c + dc;
      if (rr >= 0 && rr < sem.length && cc >= 0 && cc < 20 && sem[rr][cc] === K_BASTION) nbrs++;
    }
    if (nbrs >= 2) bastionSem[r * 20 + c] = 1;
  }
  // Close 1-2 cell interior pockets completely surrounded horizontally/vertically by bastion cells
  for (let pass = 0; pass < 2; pass++) {
    const snap = bastionSem.slice();
    for (let r = 1; r < sem.length - 1; r++) for (let c = 1; c < 19; c++) {
      if (snap[r * 20 + c] || sem[r][c] === K_CHASM || sem[r][c] === K_WATER) continue;
      const card = snap[(r - 1) * 20 + c] + snap[(r + 1) * 20 + c] + snap[r * 20 + c - 1] + snap[r * 20 + c + 1];
      if (card >= 3) bastionSem[r * 20 + c] = 1;
    }
  }
  // Filter tiny isolated 1-2 cell chasm potholes (keep real gorge canyons & side cuts >= 3 cells)
  const chasmComp = new Int16Array(sem.length * 20).fill(-1);
  const chasmKeep = new Uint8Array(sem.length * 20);
  for (let r = 0; r < sem.length; r++) for (let c = 0; c < 20; c++) {
    const idx = r * 20 + c;
    if (sem[r][c] !== K_CHASM || chasmComp[idx] !== -1) continue;
    const q = [[r, c]];
    chasmComp[idx] = 1;
    for (let qi = 0; qi < q.length; qi++) {
      const [rr, cc] = q[qi];
      for (const [dr, dc] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
        const nr = rr + dr, nc = cc + dc;
        if (nr < 0 || nr >= sem.length || nc < 0 || nc >= 20) continue;
        const ni = nr * 20 + nc;
        if (sem[nr][nc] === K_CHASM && chasmComp[ni] === -1) { chasmComp[ni] = 1; q.push([nr, nc]); }
      }
    }
    if (q.length >= 6) for (const [rr, cc] of q) chasmKeep[rr * 20 + cc] = 1;
  }
  const hasRealChasmNear = (i, j) => {
    const c = Math.max(0, Math.min(19, Math.floor((i * 16 - 1) / COL_W)));
    const r = Math.max(0, Math.min(sem.length - 1, j));
    for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
      const rr = Math.max(0, Math.min(sem.length - 1, r + dr));
      const cc = Math.max(0, Math.min(19, c + dc));
      if (chasmKeep[rr * 20 + cc]) return true;
    }
    return false;
  };
  const nearBastion = (i, j) => {
    const c = Math.max(0, Math.min(19, Math.floor((i * 16 - 1) / COL_W)));
    const r = Math.max(0, Math.min(sem.length - 1, j));
    for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
      const rr = Math.max(0, Math.min(sem.length - 1, r + dr));
      const cc = Math.max(0, Math.min(19, c + dc));
      if (bastionSem[rr * 20 + cc]) return true;
    }
    return false;
  };
  const semBastionAt = (x, R) => {
    const r = Math.max(0, Math.min(sem.length - 1, Math.floor((R - 8) / 16)));
    const c = Math.max(0, Math.min(19, Math.floor(Math.max(0, Math.min(269, x - 1)) / COL_W)));
    return bastionSem[r * 20 + c] === 1;
  };
  const isPlateauCode = (c) => c >= PL[0] && c <= PL[5];

  return {
    water: {
      material: WATER,
      roles: rolesFromRamp(SEA),
      weave: 'A',
      beach: { isSand: isPlateauCode, fill: PL[3], wet: [PL[0], PL[1]] },
      lapLevel: 1,
      glint: ['D4', 'D5'],
    },
    semantic: SEMANTIC,
    material(ctx) {
      const { i, j, k, wd } = ctx;
      // Water rim always resolves to solid canyon plateau bank
      if (wd === 1) return PLATEAU;
      // Semantic chasm (`u`) stays deep abyssal chasm (tiny isolated 1-2 cell pits become rocky scree)!
      if (k === K_CHASM) return hasRealChasmNear(i, j) ? CHASM : SCREE;
      // Fortress bastions (`q`) and their immediate rim sit on clean plateau (no bushes half-clipped by walls!)
      if (k === K_BASTION || nearBastion(i, j)) return PLATEAU;
      // Keep track corridors clean plateau so tracks read crisply
      if (k === K_RAIL || nearTrack(i, j)) return PLATEAU;
      // Opening sandstone mesas (`m`) get bright raised mesa terraces framed by plateau
      if (k === K_MESA) {
        if (j <= 14 && (i <= 4 || i >= 13) && valueNoise(i, j, 3, 41) > 0.36) return MESA;
        return valueNoise(i, j, 4, 42) > 0.68 ? SCREE : PLATEAU;
      }
      // Semantic dry scrub (`d`): chunky dark olive-sage brush clusters & weathered scree ledges
      if (k === K_SCRUB) {
        const n = valueNoise(i, j, 3, 43);
        if (n > 0.44) return SCRUB;
        if (n < 0.24) return SCREE;
        return PLATEAU;
      }
      // Open canyon plateau (`w`): broad calm sunlit ochre flats punctuated by scree beds, mesas & dry scrub
      const n1 = valueNoise(i, j, 4, 45);
      const n2 = valueNoise(i, j, 3, 46);
      if (n1 > 0.72) return SCREE;
      if (n1 < 0.24 && n2 > 0.56) return SCRUB;
      if (n2 > 0.76 && j > 60 && j < 200) return MESA;
      return PLATEAU;
    },
    repair(a, b) {
      // PLATEAU separates every non-plateau material (WATER, CHASM, SCREE, SCRUB, MESA never share a tile directly)
      if (a === WATER || a === PLATEAU) return undefined;
      return PLATEAU;
    },
    bases: (kit) => ({
      [WATER]: [['sea', new Uint8Array(256).fill(CODE.DEEP)]],
      // Quilted 48x48 organic PixelLab chasm abyss macro block (3x3 tiles in row-major order)
      [CHASM]: [0, 1, 2].flatMap((r) => [0, 1, 2].map((c) => [`chasm_macro_r${r}c${c}`, kit.tile(`chasm_macro_r${r}c${c}`)])),
      [PLATEAU]: ['plateau_v0', 'plateau_v1', 'plateau_v2', 'plateau_v3'].map((id) => [id, kit.tile(id)]),
      [SCREE]: ['scree_v0', 'scree_v1', 'scree_v2'].map((id) => [id, kit.tile(id)]),
      [SCRUB]: [['scrub_v0', kit.tile('scrub_v0')]],
      [MESA]: ['mesa_v0', 'mesa_v1'].map((id) => [id, kit.tile(id)]),
    }),
    transitions: [
      { lo: WATER, up: PLATEAU, name: 'water_canyon', make: (m, kit) => kit.wang('water_canyon', m) },
      { lo: CHASM, up: PLATEAU, name: 'chasm_canyon', make: (m, kit) => kit.wang('chasm_canyon', m) },
      { lo: PLATEAU, up: SCREE, name: 'canyon_scree', make: (m, kit) => kit.wang('canyon_scree', m) },
      { lo: PLATEAU, up: SCRUB, name: 'canyon_scrub', make: (m, kit) => kit.wang('canyon_scrub', m) },
      { lo: PLATEAU, up: MESA, name: 'canyon_mesa', make: (m, kit) => kit.wang('canyon_mesa', m) },
    ],
    pickBase(m, ids, i, j) {
      if (m === CHASM) {
        const mod = (a, n) => ((a % n) + n) % n;
        return ids[mod(-j, 3) * 3 + mod(i, 3)];
      }
      if (m === PLATEAU) {
        // Keep ~68% calm flat plateau_v0 with subtle strata/crack variants so macro contrast stays high
        const h = hash(i, j, 441);
        return ids[h < 0.68 ? 0 : 1 + Math.floor(hash(i, j, 442) * (ids.length - 1))];
      }
      return ids[Math.floor(hash(i, j, 450 + m) * ids.length)];
    },
    landPass(r, W, H, { mats, sea }) {
      const N = W * H;
      const chasmVoidCodes = new Set([V[0], V[1], V[2], V[3], V[4], V[5]]);
      const chasmMask = new Uint8Array(N);
      const bastionMask = new Uint8Array(N);

      // Build chasmMask from actual chasm-void pixels (preserves PixelLab Wang cliff rims!)
      // and bastionMask from semantic `q` cells (snapped cleanly to 16 px rows, never touching water)
      for (let R = 0; R < H; R++) {
        for (let x = 0; x < W; x++) {
          const p = R * W + x;
          if (sea.isSeaCode(r[p])) continue;
          const c = r[p];
          if (chasmVoidCodes.has(c) || (c === K && mats.get(Math.round(x / 16), Math.round((R - 16) / 16)) === CHASM)) {
            chasmMask[p] = 1;
          }
          if (semBastionAt(x, R)) bastionMask[p] = 1;
        }
      }

      // Close 1-2 px gaps in bastionMask horizontally so bastions form solid architectural slabs
      const bTmp = bastionMask.slice();
      for (let R = 0; R < H; R++) for (let x = 2; x < W - 2; x++) {
        const p = R * W + x;
        if (!bTmp[p] && !sea.isSeaCode(r[p]) && bTmp[p - 2] && bTmp[p + 2]) bastionMask[p] = 1;
      }
      // Bastions override chasmMask on their own footprint
      for (let p = 0; p < N; p++) if (bastionMask[p]) chasmMask[p] = 0;

      // Subtle wind-scoured canyon floor sandstone strata on plain plateau base tiles (calm, low micro-contrast)
      const isPlainPlateau = (ti, tj) => [mats.get(ti, tj - 1), mats.get(ti + 1, tj - 1), mats.get(ti, tj), mats.get(ti + 1, tj)].every((m) => m === PLATEAU);
      const strata = reripple(r, W, H, { isBase: isPlainPlateau, body: PL[4], lit: PL[4], dark: PL[3], codes: new Set([PL[3], PL[4], PL[5]]), salt: 471, levels: [0, 0, 1, 1], drift: 0.4 });

      const arch = paintStage4Architecture(r, W, H, {
        C: { K, V, P: PL, R: Rc, S: Sc, B, G, M },
        sem,
        isWaterCode: sea.isSeaCode,
        chasmMask,
        bastionMask,
        mats,
      });
      return { strata, ...arch };
    },
    landmarks: {
      pack: 'assets/sprites/classic_s4-landmarks',
      spritePrefix: 'v8p_lm_s4_',
      window: 340,
      start: 40,
      clear: [22, 26],
      rules: {
        signal_box: { on: [PLATEAU, SCREE], y: [400, 4200] },
        water_tower: { on: [PLATEAU, MESA] },
        mine_headframe: { on: [PLATEAU, SCREE, MESA], y: [400, 4200] },
        engine_shed: { on: [PLATEAU, SCREE], y: [1050, 4200] },
        ore_hoppers: { on: [PLATEAU, SCREE], y: [900, 4200] },
        miners_huts: { on: [PLATEAU, SCREE, SCRUB, MESA], y: [400, 4200] },
        wrecked_wagon: { on: [PLATEAU, SCREE, SCRUB], y: [360, 4200] },
        rope_bridge_ruin: { on: [PLATEAU, SCREE, MESA, SCRUB], y: [460, 2400] },
      },
      // Alternate landmarks left and right of the central rail corridor so compositions stay balanced!
      xScore: (cx, _type, w0) => 0.22 * Math.abs(cx - (Math.floor(w0 / 340) % 2 ? 222 : 46)),
      spawns: obstacles,
    },
  };
}
