// Classic Stage 4 (CHASM & RAIL YARDS, task g4 + q5 overhaul):
//   - Regenerated PixelLab v2 Pro stratified canyon cliffs, dark shadowed volcanic rock outcrops, natural desert
//     sagebrush scrub, and recessed rail-trench ballast/sleeper/drainage floor (kit.png + q5_materials.png).
//   - Warped lattice smoothing + two-pass SDF chamfered canyon rims with 2 px lit NW ochre lips, rich stratified
//     cliff faces, and directional SE cast shadows (zero 8 px staircases).
//   - Mid-stage dark masses: shadowed side-canyon arms & dark rock-outcrop ridges keeping mid %V>0.6 <= 50%.
//   - J-slot & narrow rail cuttings floored with recessed ballast, sleepers, and iron drainage channel (V 0.12-0.22).
//   - Full E-W steel rail transfer spurs overlaid along 100% of every enemy_rail_* unit's scroll_ground travel path,
//     plus broken rail spur under wrecked_wagon landmarks.
// Build: `node tools/tilegen/stage/build.mjs classic_s4 [--preview <dir>] [--check]`.
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readPng } from '../../../gfx/png.mjs';
import { readGroundSpawns } from '../landmarks.mjs';
import { hash, readSemanticGrid, valueNoise } from '../lattice.mjs';
import { loadNb3BiomeTiles32, loadNb3BiomeTiles48, pickNb3Base32, pickNb3Base48 } from '../nb3_classic_biomes_build.mjs';
import { CODE, rolesFromRamp } from '../sea.mjs';
import { S4_EW_SPURS, S4_TRACKS, paintStage4Architecture } from '../../../artgen/stages/classic_s4_rails.mjs';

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
  // q5: disc smoothing + domain warp melts 90-degree canyon rim staircases into organic diagonal canyon walls
  smoothRadius: 15,
  warp: { amp: 9, cell: 52, salt: 419 },
  noWarpKind: K_BASTION,
};

const SPAWNS_REF = { file: 'src/content/classic/classicStages1to5.ts', from: 'const S4_EVENTS', to: 'export const CLASSIC_STAGE_4' };

// Shadowed mid-stage organic curving side-canyon arms (away from spawns, bastions, water, and tracks -> bold dark mass!)
const inSideCanyon = (i, j) => {
  // Mid-west curving canyon arm (j=98..113, jutting organically to i=4 at center, tapering diagonally at ends!)
  if (j >= 98 && j <= 113) {
    const t = 1 - Math.abs(j - 105.5) / 8.0;
    const reach = Math.round(1.5 + 3.0 * t + 0.8 * Math.sin(j * 0.7));
    if (i <= reach) return true;
  }
  // Upper-mid east curving canyon alcove (j=149..159)
  if (j >= 149 && j <= 159) {
    const t = 1 - Math.abs(j - 154) / 5.5;
    if (i >= 17 - Math.round(1.2 + 1.8 * t)) return true;
  }
  // Late-mid west canyon cut (j=180..193, clear of west_viaduct at i=1)
  if (j >= 180 && j <= 193) {
    const t = 1 - Math.abs(j - 186.5) / 7.0;
    const w = Math.round(1.5 + 2.2 * t);
    if (i >= 2 && i <= 2 + w) return true;
  }
  // North-east canyon alcove (j=226..235)
  if (j >= 226 && j <= 235) {
    const t = 1 - Math.abs(j - 230.5) / 5.0;
    if (i >= 17 - Math.round(1.0 + 1.6 * t)) return true;
  }
  return false;
};

/** Build landmark obstacle list: all real ground spawns + N-S and E-W rail tracks + bastion footprints. */
function buildLandmarkObstacles(sem) {
  const obs = readGroundSpawns(ROOT, SPAWNS_REF).map((s) => ({ ...s }));
  for (const tr of S4_TRACKS) {
    const x = tr.rx - 1;
    for (let y = tr.r0 * 16; y <= (tr.r1 + 1) * 16; y += 28) {
      obs.push({ id: `track_${tr.id}`, x, y });
    }
  }
  for (const sp of S4_EW_SPURS) {
    const y = sp.r * 16 + 8;
    for (let x = sp.x0; x <= sp.x1; x += 24) {
      obs.push({ id: `spur_${sp.r}`, x: x - 1, y });
    }
  }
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

  // Load committed q5 PixelLab 192x64 organic material sheet (cliff strata | dark rock outcrop | recessed trench floor)
  const hexToCode = new Map();
  for (let i = 1; i < P.hex.length; i++) hexToCode.set(P.hex[i].toLowerCase(), i);
  const matPng = readPng(join(ROOT, 'assets/tiles/classic_s4/q5_materials.png'));
  const readMat64 = (ox, fallback) => {
    const out = new Uint8Array(64 * 64);
    for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) {
      const o = (y * matPng.width + ox + x) * 4;
      const hx = `#${((1 << 24) | (matPng.data[o] << 16) | (matPng.data[o + 1] << 8) | matPng.data[o + 2]).toString(16).slice(1)}`;
      out[y * 64 + x] = hexToCode.get(hx) ?? fallback;
    }
    return out;
  };
  const CLIFF_TEX_ORIG = readMat64(0, PL[1]);
  void CLIFF_TEX_ORIG;
  const TRENCH_TEX = readMat64(128, B[1]);

  // NB3 seamless classic canyon & alpine textures (48x48 plateau, 32x32 rock/cliff/scrub/canopy for compact RAM!)
  const nb3Plateau = loadNb3BiomeTiles48(ROOT, 'nb3_classic_gorge_rock.png', [PL[2], PL[3], PL[4], PL[5]], { prefix: 'nb3_s4_plateau', toneMap: [0, 1, 1, 2, 3] });
  const nb3Scree = loadNb3BiomeTiles32(ROOT, 'nb3_classic_gorge_rock.png', [V[6], Rc[0], Rc[1], Rc[2], Rc[3]], { prefix: 'nb3_s4_scree', toneMap: [0, 1, 2, 3, 4] });
  const nb3Mesa = loadNb3BiomeTiles32(ROOT, 'nb3_classic_gorge_rock.png', [PL[0], PL[1], PL[2], PL[3]], { prefix: 'nb3_s4_mesa', toneMap: [0, 1, 2, 3, 3] });
  // Match canyon_scrub Wang edges seamlessly: olive sagebrush/pine tufts on ochre canyon plateau (no green square boxes!)
  const nb3ScrubGrass = loadNb3BiomeTiles32(ROOT, 'nb3_classic_alpine_grass.png', [Sc[1], PL[3], PL[4]], { prefix: 'nb3_s4_scrub_grass', toneMap: [0, 1, 2] });
  const nb3ScrubPine = loadNb3BiomeTiles32(ROOT, 'nb3_classic_pine_canopy.png', [Sc[0], Sc[1], PL[3], PL[4]], { prefix: 'nb3_s4_scrub_pine', toneMap: [0, 1, 2, 3] });
  const CLIFF_TEX = nb3Mesa.patch64;
  const ROCK_TEX = nb3Scree.patch64;

  const sem = readSemanticGrid(join(ROOT, 'src/content/classic/classicTilemaps.ts'), stage);
  const obstacles = buildLandmarkObstacles(sem);
  const rawSpawns = readGroundSpawns(ROOT, SPAWNS_REF);

  const nearTrack = (i, j) => {
    const px = i * 16;
    if (S4_TRACKS.some((tr) => j >= tr.r0 - 1 && j <= tr.r1 + 1 && Math.abs(px - tr.rx) <= 18)) return true;
    if (S4_EW_SPURS.some((sp) => Math.abs(j - sp.r) <= 1 && px >= sp.x0 - 10 && px <= sp.x1 + 10)) return true;
    return false;
  };
  const nearSpawn = (i, j) => {
    const px = i * 16, py = j * 16 + 8;
    return rawSpawns.some((s) => Math.abs(px - s.x) <= 22 && Math.abs(py - s.y) <= 22);
  };

  // Filter semantic bastion cells (keep clean cohesive steel decks)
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
  for (let pass = 0; pass < 2; pass++) {
    const snap = bastionSem.slice();
    for (let r = 1; r < sem.length - 1; r++) for (let c = 1; c < 19; c++) {
      if (snap[r * 20 + c] || sem[r][c] === K_CHASM || sem[r][c] === K_WATER) continue;
      const card = snap[(r - 1) * 20 + c] + snap[(r + 1) * 20 + c] + snap[r * 20 + c - 1] + snap[r * 20 + c + 1];
      if (card >= 3) bastionSem[r * 20 + c] = 1;
    }
  }

  // Filter tiny isolated chasm potholes (keep real gorges >= 5 cells)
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
    if (q.length >= 5) for (const [rr, cc] of q) chasmKeep[rr * 20 + cc] = 1;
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
      weave: 'nb3_harbor',
      beach: { isSand: isPlateauCode, fill: PL[3], wet: [PL[0], PL[1]] },
      lapLevel: 1,
      glint: ['D4', 'D5'],
    },
    semantic: SEMANTIC,
    material(ctx) {
      const { i, j, k, wd } = ctx;
      if (wd === 1) return PLATEAU;
      if (k === K_CHASM) return hasRealChasmNear(i, j) ? CHASM : SCREE;
      if (k === K_BASTION || nearBastion(i, j)) return PLATEAU;
      if (k === K_RAIL || nearTrack(i, j)) return PLATEAU;
      // Mid-stage shadowed side-canyon arms (away from spawns/tracks -> strong dark anchor per screen!)
      if (!nearSpawn(i, j) && inSideCanyon(i, j) && valueNoise(i, j, 3, 49) > 0.25) return CHASM;
      // Opening sandstone mesas (`m`)
      if (k === K_MESA) {
        if (j <= 14 && (i <= 4 || i >= 13) && valueNoise(i, j, 3, 41) > 0.36) return MESA;
        return valueNoise(i, j, 4, 42) > 0.62 ? SCREE : PLATEAU;
      }
      // Semantic dry scrub (`d`): natural sparse olive sagebrush & dark rock outcrops
      if (k === K_SCRUB) {
        const n = valueNoise(i, j, 3, 43);
        if (n > 0.48) return SCRUB;
        if (n < 0.32) return SCREE;
        return PLATEAU;
      }
      // Open canyon plateau (`w`): bold dark volcanic rock outcrop ridges (SCREE) breaking the bright orange sheet
      // so every mid & late screen holds a real dark mass (%V>0.6 <= 50%)!
      const n1 = valueNoise(i * 0.9 + j * 0.25, j * 0.85 - i * 0.2, 4.5, 45);
      const n2 = valueNoise(i, j, 3.5, 46);
      const midBoost = j >= 72 && j <= 262 ? 0.14 : 0;
      if (!nearSpawn(i, j) && n1 > 0.66 - midBoost) return SCREE;
      if (n1 < 0.24 && n2 > 0.56) return SCRUB;
      if (n2 > 0.78 && j > 60 && j < 200) return MESA;
      return PLATEAU;
    },
    repair(a, b) {
      if (a === WATER || a === PLATEAU) return undefined;
      return PLATEAU;
    },
    bases: (kit) => ({
      [WATER]: [['sea', new Uint8Array(256).fill(CODE.DEEP)]],
      [CHASM]: [0, 1, 2].flatMap((r) => [0, 1, 2].map((c) => [`chasm_macro_r${r}c${c}`, kit.tile(`chasm_macro_r${r}c${c}`)])),
      [PLATEAU]: nb3Plateau.tiles,
      [SCREE]: nb3Scree.tiles,
      [SCRUB]: [...nb3ScrubGrass.tiles, ...nb3ScrubPine.tiles],
      [MESA]: nb3Mesa.tiles,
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
      if (m === PLATEAU) return pickNb3Base48(ids, i, j);
      if (m === SCREE || m === MESA) return pickNb3Base32(ids, i, j);
      if (m === SCRUB) {
        const dense = valueNoise(i, j, 5, 449) > 0.54;
        return pickNb3Base32(dense ? ids.slice(4, 8) : ids.slice(0, 4), i, j);
      }
      return ids[Math.floor(hash(i, j, 450 + m) * ids.length)];
    },
    landPass(r, W, H, { mats, sea, landmarks }) {
      const N = W * H;
      const chasmVoidCodes = new Set([V[0], V[1], V[2], V[3], V[4], V[5]]);
      const screeCodes = new Set([Rc[0], Rc[1], Rc[2], V[6], V[7]]);
      const chasmMask = new Uint8Array(N);
      const rockMask = new Uint8Array(N);
      const bastionMask = new Uint8Array(N);

      const tileHasMat = (x, R, target) => {
        const ti = Math.floor(x / 16), tj = Math.floor(R / 16) - 1;
        return mats.get(ti, tj) === target || mats.get(ti + 1, tj) === target || mats.get(ti, tj + 1) === target || mats.get(ti + 1, tj + 1) === target;
      };

      for (let R = 0; R < H; R++) {
        for (let x = 0; x < W; x++) {
          const p = R * W + x;
          if (sea.isSeaCode(r[p])) continue;
          const c = r[p];
          const hasChasm = tileHasMat(x, R, CHASM);
          const hasScree = tileHasMat(x, R, SCREE);
          if (chasmVoidCodes.has(c) || (c === K && hasChasm)) {
            chasmMask[p] = 1;
          } else if (hasScree && !hasChasm && (screeCodes.has(c) || c === K)) {
            // ONLY mark true SCREE rock-outcrop tiles (never scrub pebbles or cliff shadows!)
            rockMask[p] = 1;
          }
          if (semBastionAt(x, R)) bastionMask[p] = 1;
        }
      }

      // Close 1-2 px gaps in bastionMask horizontally
      const bTmp = bastionMask.slice();
      for (let R = 0; R < H; R++) for (let x = 2; x < W - 2; x++) {
        const p = R * W + x;
        if (!bTmp[p] && !sea.isSeaCode(r[p]) && bTmp[p - 2] && bTmp[p + 2]) bastionMask[p] = 1;
      }
      for (let p = 0; p < N; p++) if (bastionMask[p]) { chasmMask[p] = 0; rockMask[p] = 0; }

      // NB3 48x48 seamless gorge rock already provides organic canyon plateau strata (no flat reripple overwrite!)
      const strata = 0;

      const arch = paintStage4Architecture(r, W, H, {
        C: { K, V, P: PL, R: Rc, S: Sc, B, G, M },
        sem,
        isWaterCode: sea.isSeaCode,
        chasmMask,
        rockMask,
        bastionMask,
        mats,
        landmarks,
        textures: { CLIFF_TEX, ROCK_TEX, TRENCH_TEX },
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
        // Keep wrecked_wagon off green scrub (sits on rocky earth with a broken rail spur underneath!)
        wrecked_wagon: { on: [PLATEAU, SCREE], y: [360, 4200] },
        rope_bridge_ruin: { on: [PLATEAU, SCREE, MESA, SCRUB], y: [460, 2400] },
      },
      xScore: (cx, _type, w0) => 0.22 * Math.abs(cx - (Math.floor(w0 / 340) % 2 ? 222 : 46)),
      spawns: obstacles,
    },
  };
}
