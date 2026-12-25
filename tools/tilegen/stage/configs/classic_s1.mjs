// Classic Stage 1 (AIRBASE ASSAULT, wave 7 p2 rebuild): desert airbase takeoff -> N-S canyon with dark volcanic
// basalt & stratified sandstone plateaus, rock spires, incised dry gullies, organic boulder rubble skirts, irregular
// stepped fortress perimeter walls (<= 55% width per bastion), dark forward revetments, and badlands approach.
// No water anywhere (inert sea sentinel on hardstand PR). Semantic grid stays gameplay truth (100% water/solid).
// Regenerate: `node tools/tilegen/stage/build.mjs classic_s1 [--check] [--preview dir]`.
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { LATTICE_COLS, ORIGIN_X, ORIGIN_Y, TILE } from '../../../../src/render/terrain/stageTiles/geometry.ts';
import { pavedDecals } from '../land.mjs';
import { readGroundSpawns } from '../landmarks.mjs';
import { hash, readSemanticGrid, smoothKinds, valueNoise } from '../lattice.mjs';
import { loadNb3BiomeTiles32, loadNb3BiomeTiles48, pickNb3Base32, pickNb3Base48 } from '../nb3_classic_biomes_build.mjs';
import { SEA_ROLES, distanceField } from '../sea.mjs';
import { loadStamps, placeStamps } from '../stamps.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');

export const stage = 'classic_s1';
export const palette = { file: 'assets/palettes/classic_s1.json', order: ['desert', 'rock', 'hardstand'] };

/** Lattice materials (ids = index; written to the map's `lattice`). NONE is the water material (never used). */
export const materials = ['NONE', 'SAND', 'ROCK', 'HIGHROCK', 'BASALT', 'CRACKED', 'GULLY', 'SCRUB', 'DIRT', 'TARMAC', 'CONCRETE', 'WALL'];
const [NONE, SAND, ROCK, HIGHROCK, BASALT, CRACKED, GULLY, SCRUB, DIRT, TARMAC, CONCRETE, WALL] = materials.map((_, i) => i);
const PAVED = new Set([CONCRETE, WALL]);

/** Wang sets [lower, upper, kit transitionPair]: every pair that may share a tile. */
const PAIRS = [
  [SAND, ROCK, 'sand_rock'],
  [ROCK, HIGHROCK, 'rock_highrock'],
  [SAND, BASALT, 'sand_basalt'],
  [SAND, CRACKED, 'sand_cracked_earth'],
  [SAND, GULLY, 'sand_gully'],
  [SAND, SCRUB, 'sand_scrub'],
  [SAND, DIRT, 'sand_dirt'],
  [SAND, TARMAC, 'sand_tarmac'],
  [SAND, CONCRETE, 'sand_concrete'],
  [TARMAC, CONCRETE, 'tarmac_concrete'],
  [SAND, WALL, 'sand_concrete'],
  [TARMAC, WALL, 'tarmac_concrete'],
];
const ALLOWED = new Set(PAIRS.flatMap(([a, b]) => [a * 16 + b, b * 16 + a]));
const PRIORITY = {
  [SAND]: 0, [DIRT]: 2, [SCRUB]: 3, [CRACKED]: 4, [GULLY]: 5,
  [ROCK]: 6, [HIGHROCK]: 7, [BASALT]: 7.5, [CONCRETE]: 8, [WALL]: 8.5, [TARMAC]: 9,
};

// Semantic kinds of this stage (classicTilemaps.ts): 4 scrub, 10 runway / gun-port road, 16 fortress wall,
// 17 hangar, 18 overpass, 19 rubble, 22 dirt (open ground), 23 bunker.
const C_SCRUB = 4, C_ROAD = 10, C_WALL = 16, C_PAD = 23, C_RUBBLE = 19, C_GROUND = 22;
const classOf = (k) => (k === 10 ? C_ROAD : k === 4 ? C_SCRUB : k === 19 ? C_RUBBLE : k === 16 ? C_WALL : k === 17 || k === 18 || k === 23 ? C_PAD : C_GROUND);
const SEMANTIC = { classOf, defaultClass: C_GROUND };

/**
 * Takeoff geometry in vertices (vertex i at x = 16i - 1, j at worldY = 16j + 8).
 * Semantic runway cols 5..14 become tarmac vertices 4..13; rows 3..24 and 29..35 are runway, 25..28 bombed rubble gap.
 */
export const RUNWAY = { i0: 4, i1: 13, j0: -1, j1: 24, k0: 29, k1: 35 };
const APRONS = [{ i0: 0, i1: 3, j0: 3, j1: 12 }, { i0: 14, i1: 17, j0: 6, j1: 15 }, { i0: 0, i1: 3, j0: 30, j1: 35 }];
const TAKEOFF_J = 37;

const SPAWNS_REF = { file: 'src/content/classic/classicStages1to5.ts', from: 'const S1_EVENTS', to: 'export const CLASSIC_STAGE_1' };

export function define({ P }) {
  const D = P.ramps.desert, R = P.ramps.rock, H = P.ramps.hardstand;
  const INERT = H[9]; // PR red kerb paint — never drawn on land
  const SAND_CODES = new Set([D[2], D[3], D[4]]);
  const nb3Sand = loadNb3BiomeTiles48(ROOT, 'nb3_classic_desert_sand.png', [D[2], D[3], D[4]], { prefix: 'nb3_s1_sand', toneMap: [0, 1, 1, 2] });
  const nb3Rock = loadNb3BiomeTiles48(ROOT, 'nb3_classic_desert_rock.png', [R[1], R[2], R[3], R[4]], { prefix: 'nb3_s1_rock', toneMap: [0, 1, 2, 3] });
  const nb3Basalt = loadNb3BiomeTiles48(ROOT, 'nb3_classic_desert_rock.png', [R[11], R[11], R[12], R[13]], { prefix: 'nb3_s1_basalt', toneMap: [0, 1, 2, 2] });
  const nb3Cracked = loadNb3BiomeTiles32(ROOT, 'nb3_classic_desert_rock.png', [D[8], D[9], D[10]], { prefix: 'nb3_s1_cracked', toneMap: [0, 1, 1, 2] });
  const nb3Dirt = loadNb3BiomeTiles32(ROOT, 'nb3_classic_desert_rock.png', [D[5], D[6], D[7]], { prefix: 'nb3_s1_dirt', toneMap: [0, 1, 1, 2] });
  const nb3Scrub = loadNb3BiomeTiles32(ROOT, 'nb3_classic_alpine_grass.png', [R[6], R[7], R[8]], { prefix: 'nb3_s1_scrub', toneMap: [0, 1, 2] });
  const plan = planLattice();
  const at = (i, j) => (j + 1) * LATTICE_COLS + i;
  const markings = runwayMarkings();
  return {
    water: {
      material: NONE,
      roles: Object.fromEntries(SEA_ROLES.map((r) => [r, INERT])),
      weave: 'nb3_ocean',
      beach: { isSand: () => false, fill: D[3], wet: [D[3], D[3]] },
    },
    semantic: SEMANTIC,
    material: ({ i, j }) => plan.m[at(i, j)],
    repair: (a) => (a === HIGHROCK ? ROCK : a === SAND ? undefined : SAND),
    bases: (kit) => ({
      [SAND]: nb3Sand.tiles,
      [ROCK]: nb3Rock.tiles,
      [HIGHROCK]: nb3Basalt.tiles.map(([n, t]) => [`high_${n}`, t]),
      [BASALT]: nb3Basalt.tiles,
      [CRACKED]: nb3Cracked.tiles,
      [GULLY]: kit.bases('gully').map((id) => [id, kit.tile(id)]),
      [SCRUB]: nb3Scrub.tiles,
      [DIRT]: nb3Dirt.tiles,
      [TARMAC]: kit.bases('tarmac').map((id) => [id, kit.tile(id)]),
      [CONCRETE]: kit.bases('concrete').map((id) => [id, kit.tile(id)]),
      [WALL]: kit.bases('concrete').map((id) => [`wall_${id}`, kit.tile(id)]),
    }),
    extras: (kit) => {
      const transpose16 = (src) => {
        const out = new Uint8Array(256);
        for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) out[y * 16 + x] = src[x * 16 + y];
        return out;
      };
      const featherTarmacPatch = (src) => {
        const out = src.slice();
        // Feather rigid rectangular tarmac_patch into a weathered, corner-rounded tar repair (softened H[0] seam)
        for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
          const p = y * 16 + x;
          const isCorner = (x === 3 || x === 11 || x === 12) && (y === 4 || y === 10 || y === 11);
          if (isCorner) { out[p] = H[2]; continue; }
          if (out[p] === H[0]) {
            // Break up continuous dark box border into subtle weathered tar crack pixels
            out[p] = ((x + y) % 3 === 0) ? H[0] : (x === 12 || y === 11 ? H[2] : H[1]);
          } else if (out[p] === H[1]) {
            const edge = x === 3 || x === 11 || y === 4 || y === 10;
            if (edge && ((x * 5 + y * 3) & 3) === 0) out[p] = H[2];
          } else if (out[p] === H[2]) {
            // Soft mottled transition pixels just outside the weathered patch perimeter
            const near = x >= 2 && x <= 12 && y >= 3 && y <= 11 && (x === 2 || y === 3 || x === 12 || y === 11);
            if (near && ((x * 7 + y * 5) % 5 === 0)) out[p] = H[1];
          }
        }
        return out;
      };
      const flipMap = {
        rwy_crater_flip_nw: 'rwy_crater_nw',
        rwy_crater_flip_ne: 'rwy_crater_sw',
        rwy_crater_flip_sw: 'rwy_crater_ne',
        rwy_crater_flip_se: 'rwy_crater_se',
      };
      return [...new Set(markings.values())].sort().map((id) => {
        if (flipMap[id]) return [id, transpose16(kit.tile(flipMap[id]))];
        if (id === 'tarmac_patch') return [id, featherTarmacPatch(kit.tile(id))];
        return [id, kit.tile(id)];
      });
    },
    transitions: PAIRS.map(([lo, up, pair]) => ({ lo, up, name: up === WALL ? `wall_${pair}` : pair, make: (m, kit) => kit.wang(pair, m) })),
    composeTile({ nw, ne, sw, se }, kit) {
      const c = [nw, ne, sw, se];
      if (!c.every((m) => m === SAND || m === TARMAC || m === CONCRETE || m === WALL)) return null;
      const bits = (pred) => c.reduce((b, m, k) => b | (pred(m) ? 1 << k : 0), 0);
      const t = kit.wang('tarmac_concrete', bits((m) => m === CONCRETE || m === WALL));
      const cut = kit.wang('sand_tarmac', bits((m) => m !== SAND));
      for (let p = 0; p < 256; p++) if (SAND_CODES.has(cut[p])) t[p] = cut[p];
      return t;
    },
    pickBase(m, ids, i, j) {
      if (PAVED.has(m)) return ids[(i & 1) + 2 * ((j + 1) & 1)];
      if (m === SAND || m === ROCK || m === HIGHROCK || m === BASALT) return pickNb3Base48(ids, i, j);
      if (m === CRACKED || m === DIRT || m === SCRUB) return pickNb3Base32(ids, i, j);
      return ids[Math.floor(hash(i, j, 40 + m) * ids.length)];
    },
    tileAt(i, j, m, id, named) {
      const mk = markings.get(`${i},${j}`);
      return mk && (m === TARMAC || m === CONCRETE) ? named(mk) : id;
    },
    landPass(r, W, Hr, { landmarks, mats }) {
      let inert = 0;
      for (let p = 0; p < r.length; p++) if (r[p] === INERT) inert++;
      if (inert) throw new Error(`classic_s1: ${inert} land pixels carry the inert sea code`);

      const skids = runwaySkids(r, W, Hr, { tarmac: H[2], rubber: H[1] });
      const decals = pavedDecals(r, W, Hr, { paved: [H[4], H[5]], base: H[5], stain: H[4], paint: H[8], landmarks, helipads: 0, hatch: false, tyreMarks: 0 });
      // NB3 48x48 seamless wind-rippled desert sand already populates all plain SAND base tiles (no flat reripple overwrite!)
      const calm = 0;

      const rockCodes = new Set([R[0], R[1], R[2], R[3], R[4]]);
      const basaltCodes = new Set([R[10], R[11], R[12], R[13], R[14]]);
      const cliffCodes = new Set([...rockCodes, ...basaltCodes]);
      const scrubCodes = new Set([R[5], R[6], R[7], R[8], R[9]]);
      const dirtCodes = new Set([D[5], D[6], D[7]]);
      const rubbleCodes = new Set([D[8], D[9], D[10]]);
      const gullyCodes = new Set([D[11], D[12], D[13], D[14]]);
      const groundCodes = new Set([...SAND_CODES, ...dirtCodes, ...rubbleCodes, ...gullyCodes, ...scrubCodes]);

      // Stamp PixelLab rock spires on open sand clear of landmarks, ground spawns, walls, mesas & takeoff
      const spawns = readGroundSpawns(ROOT, SPAWNS_REF);
      const avoid = [
        ...landmarks.map((l) => ({ x0: l.x + 1 - 8, x1: l.x + 1 + l.w + 10, y0: l.y - l.h + 8 - 10, y1: l.y + 8 + 8 })),
        ...spawns.map((s) => ({ x0: s.x + 1 - 16, x1: s.x + 1 + 16, y0: s.y + 8 - 16, y1: s.y + 8 + 16 })),
        { x0: 0, x1: W, y0: 0, y1: 16 * (TAKEOFF_J + 2) }, // keep clear of takeoff airfield
      ];
      const spires = loadStamps(ROOT, 'assets/tiles/classic_s1/spires.json', P);
      const spirePick = ['spire_basalt_peak', 'spire_mesa_butte', 'spire_stepped_crag', 'spire_twin_monolith', 'spire_boulder_cairn'];
      const spireById = Object.fromEntries(spires.map((s) => [s.id, s]));
      const spireGround = new Set([...SAND_CODES, ...dirtCodes, ...rubbleCodes, D[0], D[1]]);
      const placedSpires = placeStamps(r, W, Hr, {
        cell: [92, 165],
        jitter: 40,
        tries: 20,
        margin: 4,
        salt: 713,
        avoid,
        pick: (ci, cj) => (hash(ci, cj, 711) < 0.12 ? null : spireById[spirePick[Math.floor(hash(ci, cj, 712) * spirePick.length)]]),
        canStamp: (code) => spireGround.has(code),
      });

      // w11-f2: SDF-smooth toothed comb-like mesa & basalt cliff rims before interior relief and cast shadows
      const smoothRims = smoothCliffRimsPass(r, W, Hr, {
        mats, K: P.K,
        cliffCodes, basaltCodes, rockCodes,
        groundCodes, sandFill: D[3],
        R, B: R.slice(10),
        R0: 16 * (TAKEOFF_J + 1),
      });

      // Break 16 px repeating texture inside deep mesa/basalt interiors with seamless 48x48 NB3 desert rock (keeping 100% of PixelLab cliff edges!)
      const plateau = plateauTopRelief(r, W, Hr, {
        mats, K: P.K,
        rockCodes, basaltCodes,
        nb3Rock, nb3Basalt,
      });

      // Preserve PixelLab cliff/basalt art AND extend long deep lower-right shadows (10-12 px, V <= 0.10) onto ground
      const shadows = deepCliffShadowPass(r, W, Hr, {
        mats, K: P.K,
        cliffCodes, basaltCodes, rockCodes,
        groundCodes, sandCodes: SAND_CODES,
        shadowDeep: D[0], shadowMid: D[1],
        rockDark: R[0], rockShade: R[1],
      });

      // Enhance dry gully 3D depth: dark NW undercut shadow (G0) + crisp 1 px sunlit SE rim (S2)
      const gullyDepth = gullyReliefPass(r, W, Hr, { gullyCodes, sandCodes: SAND_CODES, undercut: D[11], sunlit: D[4] });

      // Irregular stepped base perimeter walls (WALL material) + dark recessed gun ports + 9 px cast shadow
      const walls = irregularWallRelief(r, W, Hr, {
        mats, K: P.K,
        paved: new Set([H[4], H[5], H[6]]),
        tarmac: new Set([H[0], H[1], H[2], H[3]]),
        ground: groundCodes,
        lit: H[6], slab: H[5], midShade: H[13], face: H[12], darkFace: H[11], portEdge: H[10],
        shadowDeep: D[0], shadowMid: D[1],
      });

      // Concrete & dark tarmac forward revetment pads past takeoff: stepped bevel + weathered tarmac bays + shadow
      const pads = padRelief(r, W, Hr, {
        mats, K: P.K,
        paved: new Set([H[4], H[5], H[6]]),
        tarmac: new Set([H[0], H[1], H[2], H[3]]),
        ground: groundCodes,
        lit: H[6], face: H[12], darkFace: H[11],
        tarmacBase: H[2], tarmacDark: H[1], tarmacCrack: H[0], tarmacDust: H[3], paintYellow: H[8],
        shadowDeep: D[0], shadowMid: D[1],
        R0: 16 * (TAKEOFF_J + 1),
      });

      // Scatter 64 px periodic organic talus pebbles along sand beside cliff feet (tight tile dedupe!)
      const talus = talusSkirtPass(r, W, Hr, {
        mats, cliffCodes, sandCodes: SAND_CODES,
        shadowDeep: D[0], shadowMid: D[1],
        pebbleDark: D[11], pebbleMid: D[9], pebbleLit: D[10], basaltMid: R[12],
        R0: 16 * (TAKEOFF_J + 1),
      });

      return { plan: plan.stats, skids, decals, calm, spires: placedSpires.length, smoothRims, plateau, shadows, gullyDepth, walls, pads, talus };
    },
    landmarks: {
      pack: 'assets/sprites/classic_s1-landmarks',
      spritePrefix: 'v8p_lm_',
      rules: {
        s1_control_tower: { on: [CONCRETE], y: [0, 640] },
        s1_vault_sheds: { on: [CONCRETE], y: [760, 1e9] },
        s1_aircraft_a: { on: [CONCRETE], y: [760, 1e9] },
        s1_aircraft_b: { on: [CONCRETE], y: [400, 760] },
        s1_bowsers: { on: [CONCRETE, TARMAC, SAND], y: [760, 1e9] },
        s1_radar: { on: [SAND, CONCRETE, TARMAC, CRACKED], y: [760, 1e9] },
        s1_water_tower: { on: [SAND, DIRT, CRACKED, TARMAC], y: [760, 1e9] },
        s1_palms: { on: [SAND, SCRUB, DIRT], y: [760, 1e9] },
        s1_wreck: { on: [SAND, DIRT, CRACKED, SCRUB], y: [760, 1e9] },
        s1_crate_berm: { on: [SAND, CRACKED, SCRUB, TARMAC], y: [760, 1e9] },
      },
      spawns: SPAWNS_REF,
    },
  };
}

function runwayMarkings() {
  const mk = new Map();
  const put = (i, j, id) => mk.set(`${i},${j}`, id);
  const { i0, i1 } = RUNWAY;
  const iw = i0, ie = i1 - 1, ic = (i0 + i1 - 1) >> 1;
  const section = (ja, jb) => {
    for (let j = ja; j <= jb; j++) {
      put(iw, j, 'rwy_edge_w');
      put(ie, j, 'rwy_edge_e');
      if ((j & 1) === 0) put(ic, j, 'rwy_centre_dash');
    }
  };
  section(-1, 23);
  section(29, 34);
  for (let i = iw; i <= ie; i++) { put(i, -1, 'rwy_chevron'); put(i, 0, 'rwy_chevron'); put(i, 1, 'rwy_bar'); put(i, 2, 'rwy_threshold'); put(i, 3, 'rwy_threshold'); }
  for (const j of [9, 10]) { put(iw + 1, j, 'rwy_aim'); put(ie - 1, j, 'rwy_aim'); }
  const crater = (i, j) => { put(i, j + 1, 'rwy_crater_nw'); put(i + 1, j + 1, 'rwy_crater_ne'); put(i, j, 'rwy_crater_sw'); put(i + 1, j, 'rwy_crater_se'); };
  const craterFlip = (i, j) => { put(i, j + 1, 'rwy_crater_flip_nw'); put(i + 1, j + 1, 'rwy_crater_flip_ne'); put(i, j, 'rwy_crater_flip_sw'); put(i + 1, j, 'rwy_crater_flip_se'); };
  crater(ic - 2, 21);
  craterFlip(ic + 1, 17);
  crater(ic - 1, 30);
  put(ic + 2, 13, 'tarmac_patch');
  put(ic - 2, 33, 'tarmac_patch');
  for (let i = iw; i <= ie; i++) put(i, 34, 'rwy_bar');
  put(15, 8, 'apron_stand');
  put(15, 12, 'apron_stand');
  return mk;
}

// ── Lattice plan: true N-S canyon, irregular mesas & basalt plateaus, incised gullies, staggered bastion walls ──────
function planLattice() {
  const sem = readSemanticGrid(join(ROOT, 'src/content/classic/classicTilemaps.ts'), stage);
  const kinds = smoothKinds(sem, SEMANTIC);
  const rows = kinds.rows;
  const JMAX = rows - 2;
  const NI = LATTICE_COLS; // 18 vertices (i = 0..17)
  const m = new Uint8Array(NI * rows);
  const at = (i, j) => (j + 1) * NI + i;
  const ok = (i, j) => i >= 0 && i < NI && j >= -1 && j <= JMAX;
  const get = (i, j) => m[at(Math.max(0, Math.min(NI - 1, i)), Math.max(-1, Math.min(JMAX, j)))];
  const cls = (i, j) => kinds.get(i, j);
  const each = (f) => { for (let j = -1; j <= JMAX; j++) for (let i = 0; i < NI; i++) f(i, j); };

  // Start everything as SAND
  m.fill(SAND);

  // ── 1. Authored N-S canyon & dry wadi gully spine (cuts right across the mid-stage bands!) ─────────────────────
  // Primary canyon wadi curves N-S through the desert, staying cleanly clear of forward tarmac pads
  const mainGullyI = (j) => {
    if (j < 42) return -99;
    if (j < 88) return 7.4 + 2.4 * Math.sin((j - 42) * 0.095) + 0.7 * Math.cos(j * 0.23);
    if (j < 136) return 8.2 + 2.1 * Math.sin((j - 88) * 0.12); // slices right through mid bands!
    if (j < 158) return 7.2 + 1.5 * Math.sin((j - 136) * 0.12); // west of Screen 6 east apron
    if (j < 180) return 7.8 + 0.9 * Math.sin((j - 158) * 0.18); // clean channel between W basalt & E Siege Tank apron
    if (j < 200) return 8.4 + 1.8 * Math.sin((j - 180) * 0.14);
    return 10.6 + 2.2 * Math.sin((j - 200) * 0.095);
  };
  const sideGullyI = (j) => (j >= 198 && j <= 246 ? 2.6 + 1.5 * Math.cos((j - 198) * 0.11) : -99);

  // ── 2. Irregular N-S plateau & mesa massifs (dark BASALT + stratified ROCK/HIGHROCK) across EVERY screen ───────
  // Author organic multi-lobed mesa blobs so every screen (Screens 2..11) has at least one bold dark plateau mass
  // AND one calm bright golden sand corridor, with strong N-S flow (never full-width horizontal bands!).
  const MESAS = [
    // Screen 2-3 (j 40..88): canyon gateway flanks — bold dark basalt & terraced sandstone canyon walls
    { cx: 2.2, cy: 52, rx: 4.0, ry: 11.5, kind: 'basalt', seed: 11 },
    { cx: 15.2, cy: 61, rx: 3.8, ry: 12.0, kind: 'terraced', seed: 12 },
    { cx: 2.6, cy: 76, rx: 4.3, ry: 10.5, kind: 'terraced', seed: 13 },
    { cx: 14.8, cy: 84, rx: 4.0, ry: 9.0, kind: 'basalt', seed: 14 },

    // Screen 4-5 (j 89..135, MID — replaces the 5-band layer cake with N-S canyon massifs + irregular walls!)
    { cx: 2.5, cy: 94, rx: 4.4, ry: 5.5, kind: 'basalt', seed: 21 },
    { cx: 14.5, cy: 96, rx: 4.2, ry: 5.2, kind: 'terraced', seed: 22 },
    { cx: 3.0, cy: 110, rx: 4.6, ry: 7.2, kind: 'terraced', seed: 23 }, // tall W massif opposite Band 2 E wall!
    { cx: 14.6, cy: 119, rx: 4.4, ry: 7.5, kind: 'basalt', seed: 24 },   // tall E basalt massif opposite Band 3 W wall!
    { cx: 4.5, cy: 130, rx: 4.2, ry: 5.8, kind: 'basalt', seed: 25 },

    // Screen 6-7 (j 136..180, forward outpost & at2450 Siege Tank arena!)
    { cx: 2.5, cy: 145, rx: 4.5, ry: 8.5, kind: 'basalt', seed: 31 },
    { cx: 15.0, cy: 141, rx: 3.8, ry: 6.5, kind: 'terraced', seed: 32 },
    { cx: 2.8, cy: 168, rx: 4.6, ry: 9.5, kind: 'basalt', seed: 33 },   // W dark basalt massif at at2450!
    { cx: 15.2, cy: 179, rx: 3.8, ry: 6.5, kind: 'terraced', seed: 34 },

    // Screen 8-9 (j 181..224, canyon narrows & LATE capture = j 196..219!)
    { cx: 2.2, cy: 192, rx: 4.2, ry: 8.5, kind: 'terraced', seed: 41 },
    { cx: 14.8, cy: 197, rx: 4.4, ry: 8.2, kind: 'basalt', seed: 42 },
    { cx: 7.2, cy: 210, rx: 4.6, ry: 10.5, kind: 'terraced', seed: 43 }, // dramatic N-S central-W terraced mesa in LATE!
    { cx: 15.6, cy: 216, rx: 3.6, ry: 7.5, kind: 'basalt', seed: 44 },

    // Screen 10-11 (j 225..255, badlands approach)
    { cx: 2.8, cy: 232, rx: 4.8, ry: 9.5, kind: 'basalt', seed: 51 },
    { cx: 14.5, cy: 240, rx: 4.6, ry: 9.5, kind: 'terraced', seed: 52 },
    { cx: 4.5, cy: 251, rx: 4.5, ry: 6.2, kind: 'basalt', seed: 53 },
  ];

  each((i, j) => {
    if (j < TAKEOFF_J) return;
    for (const ms of MESAS) {
      const dx = (i - ms.cx) / ms.rx, dy = (j - ms.cy) / ms.ry;
      const warp = (valueNoise(i, j, 3, ms.seed * 7 + 1) - 0.5) * 0.42 + (valueNoise(i, j, 2, ms.seed * 7 + 2) - 0.5) * 0.22;
      const d = Math.hypot(dx, dy) + warp;
      if (d <= 0.96) {
        if (ms.kind === 'basalt') {
          m[at(i, j)] = BASALT;
        } else {
          m[at(i, j)] = d <= 0.56 ? HIGHROCK : ROCK;
        }
      }
    }
  });

  // ── 3. Irregular stepped perimeter walls (MID) & dark forward tarmac/concrete revetment aprons ──────────────────
  // Every perimeter wall segment is <= 55% of playfield width (<= 9 vertices), staggered N/S, stepped ends!
  const putRect = (i0, i1, j0, j1, mat) => {
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) if (ok(i, j)) m[at(i, j)] = mat;
  };
  // Band 1 West Bastion (i=0..7, j=98..102, stepped eastern nose at i=6..7) with dark tarmac recessed gun ports
  putRect(0, 5, 98, 102, WALL);
  putRect(6, 7, 99, 101, WALL);
  putRect(1, 2, 99, 101, TARMAC);
  putRect(4, 5, 100, 100, TARMAC);
  // Band 1 East Offset Outpost (i=12..17, j=102..105, stepped west bastion corner)
  putRect(13, 17, 102, 105, WALL);
  putRect(12, 12, 103, 104, WALL);
  putRect(14, 15, 103, 104, TARMAC);

  // Band 2 East Stepped Perimeter Wall (i=9..17, j=107..110, projecting south-west bastion at i=9..11)
  putRect(9, 17, 107, 110, WALL);
  putRect(9, 11, 106, 111, WALL);
  putRect(10, 10, 108, 109, TARMAC);
  putRect(13, 14, 108, 109, TARMAC);
  putRect(16, 16, 108, 109, TARMAC);

  // Band 3 West-Centre Fortress Wall (i=0..8, j=118..121, stepped eastern wing at i=7..8)
  putRect(0, 6, 118, 121, WALL);
  putRect(7, 8, 119, 120, WALL);
  putRect(1, 2, 119, 120, TARMAC);
  putRect(4, 5, 119, 120, TARMAC);

  // N-S tactical tarmac ramp with angled diagonal jog cutting across the mid-stage (between the staggered walls!)
  for (let j = 91; j <= 125; j++) {
    const cx = j < 103 ? 9 : j < 112 ? 8 : j < 118 ? 9 : 10;
    for (let di = 0; di <= 1; di++) {
      const ii = cx + di;
      if (ok(ii, j) && m[at(ii, j)] !== WALL) m[at(ii, j)] = TARMAC;
    }
  }

  // Forward military revetments & dark tarmac staging yards (Screens 6..10, including Siege Tank arena at2450!)
  // Screen 6 east bunker/fuel staging apron
  putRect(11, 16, 146, 153, TARMAC);
  putRect(11, 16, 153, 154, CONCRETE);
  // Screen 7 (at2450 Siege Tank!): dark heavy revetment apron on east + stepped concrete blast wall on south-west
  putRect(10, 17, 160, 172, TARMAC);
  putRect(10, 11, 160, 172, CONCRETE);
  putRect(10, 17, 160, 161, CONCRETE);
  putRect(1, 5, 154, 158, TARMAC);
  putRect(1, 5, 158, 159, CONCRETE);
  // Screen 8 west forward hangar tarmac pad (near row 192 destructible hangar)
  putRect(1, 5, 189, 195, TARMAC);
  putRect(1, 5, 195, 196, CONCRETE);
  // Screen 9 (LATE!) east forward outpost dark tarmac revetment (rows 206..213)
  putRect(12, 17, 206, 212, TARMAC);
  putRect(12, 13, 206, 212, CONCRETE);
  // Screen 10 dark outpost pad (rows 230..235)
  putRect(9, 14, 229, 234, TARMAC);
  putRect(9, 14, 234, 235, CONCRETE);

  // ── 4. Carve N-S dry gullies / wadis & organic rubble skirts around mesa feet ─────────────────────────────────
  each((i, j) => {
    if (j < TAKEOFF_J + 3) return;
    if (m[at(i, j)] !== SAND) return;
    const g1 = Math.abs(i - mainGullyI(j));
    const g2 = Math.abs(i - sideGullyI(j));
    const w = 1.05 + 0.45 * valueNoise(i, j, 5, 61);
    if (g1 <= w || g2 <= 0.95) {
      m[at(i, j)] = GULLY;
      return;
    }
  });

  // Organic desert scrub clusters on remaining open sand (respecting semantic scrub + natural canyon lee patches)
  each((i, j) => {
    if (j < TAKEOFF_J || m[at(i, j)] !== SAND) return;
    const semScrub = cls(i, j) === C_SCRUB;
    const n = valueNoise(i, j, 5, 104);
    if ((semScrub && n > 0.34) || (n > 0.68 && hash(i, j, 107) < 0.42)) {
      m[at(i, j)] = SCRUB;
    }
  });

  // ── 5. Takeoff airfield: exact runway, irregular bombed organic rubble gap, east/west aprons ─────────────────
  const inRunway = (i, j) => i >= RUNWAY.i0 && i <= RUNWAY.i1 && ((j >= RUNWAY.j0 && j <= RUNWAY.j1) || (j >= RUNWAY.k0 && j <= RUNWAY.k1));
  for (let j = -1; j < TAKEOFF_J; j++) for (let i = 0; i < NI; i++) {
    if (inRunway(i, j)) m[at(i, j)] = TARMAC;
    else m[at(i, j)] = SAND;
    if (APRONS.some((a) => j >= a.j0 && j <= a.j1 && i >= a.i0 && i <= a.i1)) m[at(i, j)] = CONCRETE;
    // Irregular bombed gap: organic PixelLab rubble debris (no rigid rectangle, no Voronoi arrows!)
    if ((j === 26 && i >= RUNWAY.i0 + 2 && i <= RUNWAY.i1 - 1) || (j === 27 && i >= RUNWAY.i0 + 1 && i <= RUNWAY.i1 - 2)) m[at(i, j)] = CRACKED;
  }

  // ── 6. Clean up lone organic spurs/diamonds (2-neighbour rule) ────────────────────────────────────────────────
  const organic = new Set([ROCK, BASALT, CRACKED, GULLY]);
  for (let pass = 0; pass < 2; pass++) {
    each((i, j) => {
      if (j < TAKEOFF_J) return;
      const v = m[at(i, j)];
      if (!organic.has(v)) return;
      let n = 0;
      for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const w = get(i + di, j + dj);
        if (w === v || (v === ROCK && w === HIGHROCK)) n++;
      }
      if (n < 2) m[at(i, j)] = SAND;
    });
  }

  // ── 7. Legalise every tile: only allowed Wang pairs (+ sand/tarmac/concrete/wall composite) ───────────────────
  let fixes = 0;
  for (let pass = 0; pass < 40; pass++) {
    let changed = 0;
    for (let j = -1; j < JMAX; j++) for (let i = 0; i < NI - 1; i++) {
      const vs = [[i, j + 1], [i + 1, j + 1], [i, j], [i + 1, j]];
      const set = [...new Set(vs.map(([a, b]) => m[at(a, b)]))];
      if (set.length < 2) continue;
      const setTo = (from, to) => { for (const [a, b] of vs) if (m[at(a, b)] === from) { m[at(a, b)] = to; changed++; } };
      if (set.includes(HIGHROCK) && set.some((v) => v !== ROCK && v !== HIGHROCK)) { setTo(HIGHROCK, ROCK); continue; }
      if (set.length === 2 && ALLOWED.has(set[0] * 16 + set[1])) continue;
      if (set.every((v) => v === SAND || v === TARMAC || v === CONCRETE || v === WALL)) {
        if (set.includes(CONCRETE) && set.includes(WALL)) { setTo(CONCRETE, WALL); continue; }
        if (set.length <= 3) continue; // composite tile
      }
      const giveWay = set.filter((v) => v !== SAND).sort((a, b) => PRIORITY[a] - PRIORITY[b])[0];
      setTo(giveWay, SAND);
    }
    fixes += changed;
    if (!changed) break;
  }

  const count = new Array(materials.length).fill(0);
  for (const v of m) count[v]++;
  return { m, stats: { fixes, count: Object.fromEntries(materials.map((n, k) => [n, count[k]])) } };
}

function runwaySkids(r, W, Hr, { tarmac, rubber }) {
  const x0 = 16 * RUNWAY.i0, x1 = 16 * RUNWAY.i1;
  let n = 0;
  const put = (x, R) => {
    if (x < x0 + 18 || x >= x1 - 18 || R < 0 || R >= Hr || r[R * W + x] !== tarmac) return;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const c = r[(R + dy) * W + x + dx]; if (c !== tarmac && c !== rubber) return; }
    r[R * W + x] = rubber;
    n++;
  };
  for (const [ya, yb, count] of [[70, 230, 9], [500, 560, 3]]) {
    for (let k = 0; k < count; k++) {
      const cx = (x0 + x1) / 2 + (hash(k, ya, 131) - 0.5) * 60, y0 = ya + hash(k, ya, 132) * (yb - ya - 40);
      const len = 22 + Math.floor(hash(k, ya, 133) * 30), drift = (hash(k, ya, 134) - 0.5) * 0.12, gauge = 5 + Math.floor(hash(k, ya, 135) * 2);
      for (let t = 0; t < len; t++) {
        if (hash(k, t + ya, 136) < 0.1) continue;
        const x = Math.round(cx + drift * t);
        put(x, Math.round(y0 + t) + 8);
        put(x + gauge, Math.round(y0 + t) + 8);
        if (t > 3 && t < len - 3 && hash(k, t, 137) < 0.5) { put(x + 1, Math.round(y0 + t) + 8); put(x + gauge + 1, Math.round(y0 + t) + 8); }
      }
    }
  }
  return n;
}

function isCliffVertexNear(mats, x, Rv) {
  const ti = Math.floor(x / TILE), tj = Math.floor(Rv / TILE);
  // Raster tile (ti, tj) touches lattice vertices (ti..ti+1, tj-1..tj)
  for (let dj = -1; dj <= 0; dj++) for (let di = 0; di <= 1; di++) {
    const m = mats.get(ti + di, tj + dj);
    if (m === ROCK || m === HIGHROCK || m === BASALT) return true;
  }
  return false;
}

/**
 * w11-f2: SDF-smooth the toothed comb-like mesa & basalt silhouettes (filling jagged 2-4 px notches and trimming
 * comb teeth along ROCK/BASALT borders) and dress the smoothed contour with clean directional rim bevels so mesas
 * read as broad sculpted desert plateaus with smooth cast shadows.
 */
function smoothCliffRimsPass(r, W, Hr, { mats, K, cliffCodes, basaltCodes, rockCodes, groundCodes, sandFill, R, B, R0 }) {
  const N = W * Hr;
  const mask = new Uint8Array(N);
  const basaltMask = new Uint8Array(N);
  for (let Rv = R0; Rv < Hr; Rv++) for (let x = 0; x < W; x++) {
    const p = Rv * W + x;
    const c = r[p];
    if (!cliffCodes.has(c) && c !== K) continue;
    if (!isCliffVertexNear(mats, x, Rv)) continue;
    mask[p] = 1;
    if (basaltCodes.has(c)) basaltMask[p] = 1;
    else if (c === K) {
      const m = mats.get(Math.round((x - 1 - ORIGIN_X) / TILE), Math.round((Rv - 8 - ORIGIN_Y) / TILE));
      if (m === BASALT || m === HIGHROCK) basaltMask[p] = 1;
    }
  }
  const dOut = distanceField(mask, W, Hr);
  const dIn = distanceField(mask.map((v) => v ^ 1), W, Hr);
  const sd = new Float32Array(N);
  for (let p = 0; p < N; p++) sd[p] = mask[p] ? Math.min(dIn[p], 6) : -Math.min(dOut[p], 6);
  const boxBlur = (src, rad) => {
    const tmp = new Float32Array(N), dst = new Float32Array(N);
    for (let y = 0; y < Hr; y++) {
      let a = 0, n = 0;
      for (let k = 0; k <= rad && k < W; k++) { a += src[y * W + k]; n++; }
      for (let x = 0; x < W; x++) {
        tmp[y * W + x] = a / n;
        if (x + rad + 1 < W) { a += src[y * W + x + rad + 1]; n++; }
        if (x - rad >= 0) { a -= src[y * W + x - rad]; n--; }
      }
    }
    for (let x = 0; x < W; x++) {
      let a = 0, n = 0;
      for (let k = 0; k <= rad && k < Hr; k++) { a += tmp[k * W + x]; n++; }
      for (let y = 0; y < Hr; y++) {
        dst[y * W + x] = a / n;
        if (y + rad + 1 < Hr) { a += tmp[(y + rad + 1) * W + x]; n++; }
        if (y - rad >= 0) { a -= tmp[(y - rad) * W + x]; n--; }
      }
    }
    return dst;
  };
  const sm = boxBlur(boxBlur(sd, 5), 3);
  const newMask = mask.slice();
  let flips = 0;
  for (let Rv = R0; Rv < Hr; Rv++) for (let x = 0; x < W; x++) {
    const p = Rv * W + x;
    if (Math.abs(sd[p]) > 5.5) continue;
    const cur = r[p];
    const want = sm[p] > 0 ? 1 : 0;
    if (want === mask[p]) continue;
    if (want) {
      if (!groundCodes.has(cur)) continue;
      // Inherit basalt vs terracotta from nearest cliff vertex
      const m = mats.get(Math.round((x - 1 - ORIGIN_X) / TILE), Math.round((Rv - 8 - ORIGIN_Y) / TILE));
      const isB = m === BASALT || m === HIGHROCK || (x > 0 && basaltMask[p - 1]) || (Rv > 0 && basaltMask[p - W]);
      r[p] = isB ? B[2] : R[3];
      if (isB) basaltMask[p] = 1;
      newMask[p] = 1;
      flips++;
    } else {
      if (!cliffCodes.has(cur) && cur !== K) continue;
      r[p] = sandFill;
      basaltMask[p] = 0;
      newMask[p] = 0;
      flips++;
    }
  }
  // Dress the smoothed outer 3-px cliff contour cleanly (NW lit lip, SE stratified shaded cliff face, crisp 1-px rim)
  const atM = (x, Rv) => (x < 0 || x >= W || Rv < 0 || Rv >= Hr ? 0 : newMask[Rv * W + x]);
  const out = r.slice();
  for (let Rv = R0; Rv < Hr; Rv++) for (let x = 0; x < W; x++) {
    const p = Rv * W + x;
    if (!newMask[p]) continue;
    const se1 = !atM(x + 1, Rv) || !atM(x, Rv - 1);
    const se2 = !atM(x + 2, Rv) || !atM(x, Rv - 2) || !atM(x + 1, Rv - 1);
    const se3 = !atM(x + 3, Rv) || !atM(x, Rv - 3) || !atM(x + 2, Rv - 1) || !atM(x + 1, Rv - 2);
    const nw1 = !atM(x - 1, Rv) || !atM(x, Rv + 1);
    const nw2 = !atM(x - 2, Rv) || !atM(x, Rv + 2);
    if (!se1 && !se2 && !se3 && !nw1 && !nw2) continue;
    const isB = basaltMask[p] === 1 || basaltCodes.has(r[p]);
    const ramp = isB ? B : R;
    if (se1) out[p] = ramp[0];
    else if (se2) out[p] = ramp[1];
    else if (se3) out[p] = ramp[2];
    else if (nw1) out[p] = ramp[4];
    else if (nw2 && !rockCodes.has(r[p]) && !basaltCodes.has(r[p])) out[p] = ramp[3];
  }
  r.set(out);
  return flips;
}

/**
 * Extend long, deep lower-right cast shadows (10-12 px, deep SD2 core + SD outer band) from all ROCK / HIGHROCK /
 * BASALT plateau masses onto adjacent ground, WITHOUT overwriting the PixelLab stratified cliff & basalt art
 * and NEVER firing on CRACKED rubble boulders!
 */
function deepCliffShadowPass(r, W, Hr, { mats, K, cliffCodes, basaltCodes, rockCodes, groundCodes, sandCodes, shadowDeep, shadowMid, rockDark, rockShade }) {
  const N = W * Hr;
  const isCliff = new Uint8Array(N);
  const isHigh = new Uint8Array(N);
  for (let Rv = 0; Rv < Hr; Rv++) for (let x = 0; x < W; x++) {
    const p = Rv * W + x;
    const c = r[p];
    if (!cliffCodes.has(c) && c !== K) continue;
    if (!isCliffVertexNear(mats, x, Rv)) continue;
    isCliff[p] = 1;
    if (basaltCodes.has(c)) {
      isHigh[p] = 1;
    } else if (c === K) {
      const m = mats.get(Math.round((x - 1 - ORIGIN_X) / TILE), Math.round((Rv - 8 - ORIGIN_Y) / TILE));
      if (m === HIGHROCK || m === BASALT) isHigh[p] = 1;
    }
  }
  const atC = (x, Rv) => (x < 0 || x >= W || Rv < 0 || Rv >= Hr ? 0 : isCliff[Rv * W + x]);
  const atH = (x, Rv) => (x < 0 || x >= W || Rv < 0 || Rv >= Hr ? 0 : isHigh[Rv * W + x]);
  const out = r.slice();
  let shadows = 0;
  for (let Rv = 0; Rv < Hr; Rv++) for (let x = 0; x < W; x++) {
    const p = Rv * W + x;
    if (isCliff[p]) {
      if (rockCodes.has(r[p]) && !isHigh[p]) {
        for (let k = 1; k <= 5; k++) {
          if (atH(x - k, Rv + k)) {
            out[p] = k <= 2 ? rockDark : rockShade;
            shadows++;
            break;
          }
        }
      }
      continue;
    }
    const cur = r[p];
    if (!groundCodes.has(cur) && !sandCodes.has(cur) && cur !== shadowMid && cur !== shadowDeep) continue;
    let hit = 0, hitHigh = 0;
    for (let k = 1; k <= 12; k++) {
      if (!hit && k <= 9 && (atC(x - k, Rv + k) || (k <= 6 && atC(x, Rv + k)) || (k <= 5 && atC(x - k, Rv)))) hit = k;
      if (!hitHigh && atH(x - k, Rv + k)) hitHigh = k;
    }
    if (hit || hitHigh) {
      const d = hit && hitHigh ? Math.min(hit, hitHigh) : (hit || hitHigh);
      const deepLim = hitHigh ? 8 : 6;
      out[p] = d <= deepLim ? shadowDeep : shadowMid;
      shadows++;
    }
  }
  r.set(out);
  return shadows;
}

/** Crisp sunken depth on dry gullies: dark undercut NW bank + 1 px sunlit SE sand rim. */
function gullyReliefPass(r, W, Hr, { gullyCodes, sandCodes, undercut, sunlit }) {
  const N = W * Hr;
  const g = new Uint8Array(N);
  for (let p = 0; p < N; p++) if (gullyCodes.has(r[p])) g[p] = 1;
  const atG = (x, Rv) => (x < 0 || x >= W || Rv < 0 || Rv >= Hr ? 0 : g[Rv * W + x]);
  const out = r.slice();
  let n = 0;
  for (let Rv = 1; Rv < Hr - 1; Rv++) for (let x = 1; x < W - 1; x++) {
    const p = Rv * W + x;
    if (g[p]) {
      if (!atG(x - 1, Rv) || !atG(x, Rv + 1) || !atG(x - 2, Rv) || !atG(x, Rv + 2)) { out[p] = undercut; n++; }
    } else if (sandCodes.has(r[p]) && (atG(x - 1, Rv) || atG(x, Rv + 1))) {
      out[p] = sunlit; n++;
    }
  }
  r.set(out);
  return n;
}

/**
 * Stepped irregular perimeter bastion walls (WALL lattice material): crisp lit N/W parapet rim, 5 px tall dark
 * masonry south cliff face + 3 px dark east face, recessed dark gun ports, and a 9 px deep lower-right cast shadow.
 */
function irregularWallRelief(r, W, Hr, { mats, K, paved, tarmac, ground, lit, slab, midShade, face, darkFace, portEdge, shadowDeep, shadowMid }) {
  const N = W * Hr;
  const isWall = new Uint8Array(N);
  for (let Rv = 0; Rv < Hr; Rv++) {
    const vj = Math.round((Rv - 8 - ORIGIN_Y) / TILE);
    for (let x = 0; x < W; x++) {
      const vi = Math.round((x - 1 - ORIGIN_X) / TILE);
      const p = Rv * W + x;
      if (mats.get(vi, vj) === WALL && (paved.has(r[p]) || tarmac.has(r[p]))) isWall[p] = 1;
    }
  }
  const atW = (x, Rv) => (x < 0 || x >= W || Rv < 0 || Rv >= Hr ? 0 : isWall[Rv * W + x]);
  const out = r.slice();
  let n = 0;
  for (let Rv = 0; Rv < Hr; Rv++) for (let x = 0; x < W; x++) {
    const p = Rv * W + x;
    if (isWall[p]) {
      if (tarmac.has(r[p])) {
        // Recessed dark gun port with 2 px inner top-left drop shadow
        if ((atW(x, Rv + 1) && !tarmac.has(r[(Rv + 1) * W + x])) || (atW(x - 1, Rv) && !tarmac.has(r[Rv * W + x - 1]))) {
          out[p] = K; n++;
        } else if ((atW(x, Rv + 2) && !tarmac.has(r[(Rv + 2) * W + x])) || (atW(x - 2, Rv) && !tarmac.has(r[Rv * W + x - 2]))) {
          out[p] = portEdge; n++;
        }
        continue;
      }
      // Wall edge distances (south = Rv - k, north = Rv + k, east = x + k, west = x - k)
      let ds = 0, de = 0, dn = 0, dw = 0;
      for (let k = 1; k <= 6; k++) if (!atW(x, Rv - k)) { ds = k; break; }
      for (let k = 1; k <= 4; k++) if (!atW(x + k, Rv)) { de = k; break; }
      for (let k = 1; k <= 3; k++) if (!atW(x, Rv + k)) { dn = k; break; }
      for (let k = 1; k <= 3; k++) if (!atW(x - k, Rv)) { dw = k; break; }
      if (ds && ds <= 5) {
        if (ds === 1) out[p] = K;
        else if (ds === 2) out[p] = darkFace;
        else if (ds <= 4) out[p] = (x % 8 === 0 && ds === 3) ? darkFace : face;
        else out[p] = midShade;
        n++;
      } else if (de && de <= 3) {
        out[p] = de === 1 ? K : de === 2 ? darkFace : face;
        n++;
      } else if ((dn && dn <= 2) || (dw && dw <= 2)) {
        out[p] = lit;
        n++;
      } else if (r[p] === slab && (x % 16 === 0 || Rv % 16 === 0)) {
        out[p] = midShade;
        n++;
      }
      continue;
    }
    const cur = r[p];
    if (!ground.has(cur) && !tarmac.has(cur) && cur !== shadowMid && cur !== shadowDeep) continue;
    let hit = 0;
    for (let k = 1; k <= 9; k++) {
      if (atW(x - k, Rv + k) || (k <= 7 && atW(x, Rv + k)) || (k <= 5 && atW(x - k, Rv))) { hit = k; break; }
    }
    if (hit) {
      out[p] = hit <= 6 ? shadowDeep : shadowMid;
      n++;
    }
  }
  r.set(out);
  return n;
}

/**
 * Break the 16 px base-tile repetition ONLY inside deep interior pixels (>= 4.2 px inside ROCK or BASALT/HIGHROCK),
 * marking whole base tiles solid so zero dark crevice holes survive in the distance field, while preserving 100% of
 * PixelLab's stratified cliff faces, ledges, and organic edges. Uses a 32 px periodic fractured plateau slab texture
 * so mesas read as calm monumental Toaplan rock masses (tight tile budget & high macro/micro!).
 */
function plateauTopRelief(r, W, Hr, { mats, K, rockCodes, basaltCodes, nb3Rock, nb3Basalt }) {
  const N = W * Hr;
  const invRock = new Uint8Array(N).fill(1);
  const invBasalt = new Uint8Array(N).fill(1);
  for (let Rv = 0; Rv < Hr; Rv++) {
    const tj = Math.floor(Rv / TILE);
    for (let x = 0; x < W; x++) {
      const ti = Math.floor(x / TILE);
      const p = Rv * W + x;
      const m00 = mats.get(ti, tj - 1), m10 = mats.get(ti + 1, tj - 1);
      const m01 = mats.get(ti, tj), m11 = mats.get(ti + 1, tj);
      const allB = (m00 === BASALT || m00 === HIGHROCK) && (m10 === BASALT || m10 === HIGHROCK) && (m01 === BASALT || m01 === HIGHROCK) && (m11 === BASALT || m11 === HIGHROCK);
      if (allB) { invBasalt[p] = 0; continue; }
      const allR = m00 === ROCK && m10 === ROCK && m01 === ROCK && m11 === ROCK;
      if (allR) { invRock[p] = 0; continue; }
      if (!isCliffVertexNear(mats, x, Rv)) continue;
      const c = r[p];
      if (basaltCodes.has(c) || (c === K && (m00 === BASALT || m10 === BASALT || m01 === BASALT || m11 === BASALT || m00 === HIGHROCK || m10 === HIGHROCK || m01 === HIGHROCK || m11 === HIGHROCK))) {
        invBasalt[p] = 0;
      } else if (rockCodes.has(c) || c === K) {
        invRock[p] = 0;
      }
    }
  }
  const dBasalt = distanceField(invBasalt, W, Hr);
  const dRock = distanceField(invRock, W, Hr);

  let n = 0;
  const out = r.slice();
  for (let Rv = 0; Rv < Hr; Rv++) for (let x = 0; x < W; x++) {
    const p = Rv * W + x;
    if (dBasalt[p] >= 4.2) {
      out[p] = nb3Basalt.sampleRaster(x, Rv);
      n++;
    } else if (dRock[p] >= 4.2) {
      out[p] = nb3Rock.sampleRaster(x, Rv);
      n++;
    }
  }
  r.set(out);
  return n;
}

/**
 * Scatter 32 px periodic weathered talus pebbles along sand beside cliff feet (tight tile dedupe!).
 */
function talusSkirtPass(r, W, Hr, { mats, cliffCodes, sandCodes, shadowDeep, shadowMid, pebbleDark, pebbleMid, pebbleLit, basaltMid, R0 }) {
  let n = 0;
  const nearCliff = (x, Rv) => {
    for (const [dx, dy] of [[-5, 0], [5, 0], [0, -5], [0, 5], [-4, 4], [4, -4]]) {
      const xx = x + dx, yy = Rv + dy;
      if (xx >= 0 && xx < W && yy >= 0 && yy < Hr && cliffCodes.has(r[yy * W + xx]) && isCliffVertexNear(mats, xx, yy)) return true;
    }
    return false;
  };
  for (let Rv = R0; Rv < Hr - 4; Rv += 4) for (let x = 4; x < W - 4; x += 4) {
    const p = Rv * W + x;
    if (!sandCodes.has(r[p]) && r[p] !== shadowMid) continue;
    if (!nearCliff(x, Rv)) continue;
    const h = hash((x & 31) >> 2, (Rv & 31) >> 2, 851);
    if (h > 0.22) continue;
    const inSh = r[p] === shadowMid || r[p] === shadowDeep;
    const colTop = inSh ? basaltMid : (h < 0.1 ? pebbleLit : pebbleMid);
    const colBase = inSh ? shadowDeep : pebbleDark;
    r[p] = colTop;
    if (h < 0.1 && sandCodes.has(r[p + 1])) r[p + 1] = colBase;
    if (h < 0.1 && sandCodes.has(r[p - W])) r[p - W] = colBase;
    n++;
  }
  return n;
}

/**
 * Forward concrete & tarmac revetment pads past takeoff: crisp lit NW bevel, dark 3 px south blast wall,
 * 32 px periodic weathered tarmac seams, and 5 px cast shadow.
 */
function padRelief(r, W, Hr, { mats, K, paved, tarmac, ground, lit, face, darkFace, tarmacBase, tarmacDark, tarmacCrack, tarmacDust, paintYellow, shadowDeep, shadowMid, R0 }) {
  void paintYellow;
  const N = W * Hr;
  const isPad = new Uint8Array(N);
  const isApron = new Uint8Array(N);
  for (let Rv = Math.max(R0, 4); Rv < Hr - 4; Rv++) {
    const vj = Math.round((Rv - 8 - ORIGIN_Y) / TILE);
    for (let x = 1; x < W - 1; x++) {
      const vi = Math.round((x - 1 - ORIGIN_X) / TILE);
      const m = mats.get(vi, vj);
      if (m === CONCRETE && paved.has(r[Rv * W + x])) isPad[Rv * W + x] = 1;
      else if (m === TARMAC && tarmac.has(r[Rv * W + x])) isApron[Rv * W + x] = 1;
    }
  }
  const atP = (x, Rv) => (x < 0 || x >= W || Rv < 0 || Rv >= Hr ? 0 : isPad[Rv * W + x]);
  const atA = (x, Rv) => (x < 0 || x >= W || Rv < 0 || Rv >= Hr ? 0 : isApron[Rv * W + x]);
  const out = r.slice();
  let n = 0;
  for (let Rv = Math.max(R0, 4); Rv < Hr - 4; Rv++) for (let x = 1; x < W - 1; x++) {
    const p = Rv * W + x;
    if (isPad[p]) {
      if (!atP(x, Rv - 1)) { out[p] = K; n++; }
      else if (!atP(x, Rv - 2)) { out[p] = darkFace; n++; }
      else if (!atP(x, Rv - 3) || !atP(x + 1, Rv)) { out[p] = face; n++; }
      else if (!atP(x, Rv + 1) || !atP(x - 1, Rv)) { out[p] = lit; n++; }
      continue;
    }
    if (isApron[p]) {
      const wide = atA(x - 12, Rv) && atA(x + 12, Rv) && atA(x, Rv - 12) && atA(x, Rv + 12);
      if (wide && (x % 32 === 0 || Rv % 32 === 0) && r[p] === tarmacBase) { out[p] = tarmacDark; n++; }
      else if (wide && (x % 32 === 16) && ((Rv & 15) >= 4 && (Rv & 15) <= 9) && r[p] === tarmacBase) { out[p] = tarmacDust; n++; }
      let hit = 0;
      for (let k = 1; k <= 5; k++) if (atP(x - k, Rv + k) || (k <= 4 && atP(x, Rv + k)) || (k <= 3 && atP(x - k, Rv))) { hit = k; break; }
      if (hit) { out[p] = hit <= 2 ? tarmacCrack : tarmacDark; n++; }
      continue;
    }
    const cur = r[p];
    if (!ground.has(cur) && !tarmac.has(cur)) continue;
    let hit = 0;
    for (let k = 1; k <= 5; k++) if (atP(x - k, Rv + k) || (k <= 4 && atP(x, Rv + k)) || (k <= 3 && atP(x - k, Rv))) { hit = k; break; }
    if (hit) { out[p] = hit <= 3 ? shadowDeep : shadowMid; n++; }
  }
  r.set(out);
  return n;
}
