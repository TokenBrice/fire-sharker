// Classic Stage 1 (AIRBASE ASSAULT, task w1): desert airbase takeoff → rubble canyon with gun-port walls → scrub and
// bunkers → open cracked desert. No water anywhere. Kit: assets/tiles/classic_s1/kit.{png,json} (task k1: PixelLab
// sand/rock/clay/scrub/dirt Wang sets, coded tarmac/concrete sets and runway markings, exact palette colours).
// Regenerates byte-identical assets: `node tools/tilegen/stage/build.mjs classic_s1 --check`.
//
// Palette reconciliation: the k1 palette names its sub-palettes desert/rock/hardstand (its `order` key) and has no
// sea ramp. The pipeline always builds a sea, so every sea role is bound to one INERT code (hardstand red paint: only
// the kit's kerb tiles use it and this stage never draws them). The sea pass then finds no water, the "water" range is
// a single code no land pixel carries (`landPass` asserts it), and the pipeline needs no dry-stage mode.
//
// Materials are planned on the whole vertex lattice up front (`planLattice`): semantic classes give runway tarmac,
// concrete structure pads and rubble rock; open ground (the stage's ~59% DIRT) stays a calm bright sand mass broken by
// derived rock outcrops with high-rock terraces (cliff shadow lips are baked into the kit), cracked-earth pans, scrub
// clumps and dirt tracks; then every tile is legalised (only kit Wang pairs; sand + tarmac + concrete is the kit's
// composite tile, `composeTile`).
import { fileURLToPath } from 'node:url';
import { LATTICE_COLS } from '../../../../src/render/terrain/stageTiles/geometry.ts';
import { pavedDecals } from '../land.mjs';
import { reripple } from '../ripples.mjs';
import { hash, readSemanticGrid, smoothKinds, valueNoise } from '../lattice.mjs';
import { SEA_ROLES, distanceField } from '../sea.mjs';

export const stage = 'classic_s1';
export const palette = { file: 'assets/palettes/classic_s1.json', order: ['desert', 'rock', 'hardstand'] };

/** Lattice materials (ids = index; written to the map's `lattice`). NONE is the water material (never used). */
export const materials = ['NONE', 'SAND', 'ROCK', 'HIGHROCK', 'CRACKED', 'SCRUB', 'DIRT', 'TARMAC', 'CONCRETE', 'WALL'];
const [NONE, SAND, ROCK, HIGHROCK, CRACKED, SCRUB, DIRT, TARMAC, CONCRETE, WALL] = materials.map((_, i) => i);
/** WALL: the gun-port fortress bands, drawn with the concrete tiles but kept apart so set-pieces never stand on them. */
const PAVED = new Set([CONCRETE, WALL]);

/** Wang sets [lower, upper, kit transitionPair]: every pair that may share a tile. */
const PAIRS = [
  [SAND, ROCK, 'sand_rock'], [ROCK, HIGHROCK, 'rock_highrock'], [SAND, CRACKED, 'sand_cracked_earth'], [SAND, SCRUB, 'sand_scrub'],
  [SAND, DIRT, 'sand_dirt'], [SAND, TARMAC, 'sand_tarmac'], [SAND, CONCRETE, 'sand_concrete'], [TARMAC, CONCRETE, 'tarmac_concrete'],
  [SAND, WALL, 'sand_concrete'], [TARMAC, WALL, 'tarmac_concrete'],
];
const ALLOWED = new Set(PAIRS.flatMap(([a, b]) => [a * 16 + b, b * 16 + a]));
/** Which material gives way (becomes sand) when two cannot share a tile. */
const PRIORITY = { [SAND]: 0, [DIRT]: 2, [CRACKED]: 3, [SCRUB]: 4, [ROCK]: 6, [HIGHROCK]: 7, [CONCRETE]: 8, [WALL]: 8.5, [TARMAC]: 9 };

// Semantic kinds of this stage (classicTilemaps.ts): 4 scrub, 10 runway / gun-port road, 16 fortress wall,
// 17 hangar, 18 overpass, 19 rubble, 22 dirt (open ground), 23 bunker. Smoothing classes (representative kinds):
const C_SCRUB = 4, C_ROAD = 10, C_WALL = 16, C_PAD = 23, C_RUBBLE = 19, C_GROUND = 22;
const classOf = (k) => (k === 10 ? C_ROAD : k === 4 ? C_SCRUB : k === 19 ? C_RUBBLE : k === 16 ? C_WALL : k === 17 || k === 18 || k === 23 ? C_PAD : C_GROUND);
const SEMANTIC = { classOf, defaultClass: C_GROUND };
/**
 * Gun-port fortress bands (semantic rows, inclusive): full-width concrete walls; their inner rows' openings (rubble or
 * ground cells between wall cells) become dark tarmac gun ports.
 */
const BANDS = [[99, 102], [107, 110], [118, 121]];

/**
 * Takeoff geometry in vertices (vertex i at x = 16i - 1, j at worldY = 16j + 8; tile (i, j) spans vertices i..i+1,
 * j..j+1). Semantic runway cols 5..14 (x 67.5 - 202.5) become tarmac vertices 4..13 (full tiles x 63..207, centred on
 * the field); semantic rows 3..24 and 29..35 are runway, 25..28 the bombed gap. The runway starts under the overpass.
 */
export const RUNWAY = { i0: 4, i1: 13, j0: -1, j1: 24, k0: 29, k1: 35 };
/** Aprons beside the runway (concrete vertices): the control tower and the helicopter pad stand on the west ones. */
const APRONS = [{ i0: 0, i1: 3, j0: 3, j1: 12 }, { i0: 14, i1: 17, j0: 6, j1: 15 }, { i0: 0, i1: 3, j0: 30, j1: 35 }];
const TAKEOFF_J = 37;

export function define({ P }) {
  const D = P.ramps.desert, H = P.ramps.hardstand;
  const INERT = H[9];
  const SAND_CODES = new Set([D[2], D[3], D[4]]);
  const plan = planLattice();
  const at = (i, j) => (j + 1) * LATTICE_COLS + i;
  const markings = runwayMarkings();
  return {
    water: {
      material: NONE,
      roles: Object.fromEntries(SEA_ROLES.map((r) => [r, INERT])),
      weave: 'A',
      beach: { isSand: () => false, fill: D[3], wet: [D[3], D[3]] },
    },
    semantic: SEMANTIC,
    material: ({ i, j }) => plan.m[at(i, j)],
    // the plan is already legal; a leftover conflict falls back to sand (rock for a stray terrace vertex)
    repair: (a) => (a === HIGHROCK ? ROCK : a === SAND ? undefined : SAND),
    bases: (kit) => ({
      [SAND]: kit.bases('sand').map((id) => [id, kit.tile(id)]),
      [ROCK]: kit.bases('rock').map((id) => [id, kit.tile(id)]),
      [HIGHROCK]: kit.bases('rock').map((id) => [`high_${id}`, kit.tile(id)]),
      [CRACKED]: kit.bases('cracked_earth').map((id) => [id, kit.tile(id)]),
      [SCRUB]: kit.bases('scrub').map((id) => [id, kit.tile(id)]),
      [DIRT]: kit.bases('dirt').map((id) => [id, kit.tile(id)]),
      [TARMAC]: kit.bases('tarmac').map((id) => [id, kit.tile(id)]),
      [CONCRETE]: kit.bases('concrete').map((id) => [id, kit.tile(id)]),
      [WALL]: kit.bases('concrete').map((id) => [`wall_${id}`, kit.tile(id)]),
    }),
    extras: (kit) => [...new Set(markings.values())].sort().map((id) => [id, kit.tile(id)]),
    transitions: PAIRS.map(([lo, up, pair]) => ({ lo, up, name: up === WALL ? `wall_${pair}` : pair, make: (m, kit) => kit.wang(pair, m) })),
    /**
     * Kit rule for a tile holding sand, tarmac and concrete: the tarmac/concrete Wang tile (sand corners read as
     * tarmac), then the sand pixels (S0-S2) of the sand/tarmac Wang tile (every non-sand corner set) on top.
     */
    composeTile({ nw, ne, sw, se }, kit) {
      const c = [nw, ne, sw, se];
      if (!c.every((m) => m === SAND || m === TARMAC || m === CONCRETE)) return null;
      const bits = (pred) => c.reduce((b, m, k) => b | (pred(m) ? 1 << k : 0), 0);
      const t = kit.wang('tarmac_concrete', bits((m) => m === CONCRETE));
      const cut = kit.wang('sand_tarmac', bits((m) => m !== SAND));
      for (let p = 0; p < 256; p++) if (SAND_CODES.has(cut[p])) t[p] = cut[p];
      return t;
    },
    pickBase(m, ids, i, j) {
      // 32 px concrete panels: variant = (col & 1) + 2 * (row & 1), rows counted down the screen (j grows north)
      if (PAVED.has(m)) return ids[(i & 1) + 2 * ((j + 1) & 1)];
      if (m === SAND) {
        // mostly the two calmest variants; the rippled ones in loose drifts
        const drift = valueNoise(i, j, 4, 31) > 0.62;
        return ids[drift ? 2 + Math.floor(hash(i, j, 32) * 2) : Math.floor(hash(i, j, 33) * 2)];
      }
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
      // concrete: low-contrast stains and a few tyre tracks (no helipads or hatching: the walls share these codes)
      const decals = pavedDecals(r, W, Hr, { paved: [H[4], H[5]], base: H[5], stain: H[4], paint: H[8], landmarks, helipads: 0, hatch: false, tyreMarks: 0 });
      // f3: the kit's ripple flecks repeat on a rigid 16 px grid: sand and mesa tops are re-rippled from a 64 px
      // non-grid pattern (per-tile density from broad drifts), mesas get a lit top-left bevel and broken strata,
      // cracked pans lose their thick cobble grout
      // raster tile (ti, tj) is lattice tile (ti, tj - 1): a plain base tile when its four corners share one material
      const baseOf = (ti, tj) => {
        const c = [mats.get(ti, tj - 1), mats.get(ti + 1, tj - 1), mats.get(ti, tj), mats.get(ti + 1, tj)];
        return c.every((m) => m === c[0]) ? c[0] : -1;
      };
      const calm = reripple(r, W, Hr, { isBase: (ti, tj) => baseOf(ti, tj) === SAND, body: D[3], lit: D[4], dark: D[2], codes: SAND_CODES, salt: 151, levels: [0, 1, 2, 3], drift: 0.5 });
      const R = P.ramps.rock;
      const rockCodes = new Set([R[0], R[1], R[2], R[3], R[4]]);
      const scrubCodes = new Set([R[5], R[6], R[7], R[8], R[9]]);
      const dirtCodes = new Set([D[5], D[6], D[7]]);
      const crackedCodes = new Set([D[8], D[9], D[10]]);
      const groundCodes = new Set([...SAND_CODES, ...dirtCodes, ...crackedCodes, ...scrubCodes]);
      // a5 (#15): break repeating 4-col cracked/rubble tiles & gridded scrub rows BEFORE cliff shadows fall over them
      const rubble = rubbleVarietyPass(r, W, Hr, { isCracked: (c) => crackedCodes.has(c), crack: D[8], plate: D[7], warm: D[6], lit: D[2], dark: D[5], rockMid: R[2], rockLit: R[3], rockDark: R[1] });
      const scrub = organicScrubPass(r, W, Hr, { K: P.K, scrubCodes, sandBody: D[3], sandCodes: SAND_CODES, V: R.slice(5), shadowDeep: D[0], shadowMid: D[1] });
      // a5 (#15): give mesas real vertical height, stepped ledges, smooth sculpted outlines, and deep long cliff shadows (V p05 <= 0.16)
      const mesa = mesaRelief(r, W, Hr, { mats, K: P.K, R, D, rockCodes, sandCodes: SAND_CODES, groundCodes });
      // f3/a5: remap any stray clay plate codes left at borders to warm dried-mud tones
      for (let p = 0; p < r.length; p++) if (r[p] === D[9]) r[p] = D[7]; else if (r[p] === D[10]) r[p] = D[2];
      const walls = wallRelief(r, W, Hr, { K: P.K, paved: new Set([H[4], H[5]]), tarmac: new Set([H[0], H[1], H[2], H[3]]), hard: new Set(H), sand: groundCodes, lit: H[6], face: H[3], darkFace: H[1], portEdge: H[0], shadowDeep: D[0], shadowMid: D[1] });
      const pads = padRelief(r, W, Hr, { isPadVertex: (x, Rv) => mats.get(Math.round(x / 16), Math.round((Rv - 16) / 16)) === CONCRETE, hard: new Set(H), base: H[5], sandBody: D[3], paved: new Set([H[4], H[5]]), ground: groundCodes, lit: H[6], face: H[3], shadowDeep: D[0], shadowMid: D[1], R0: 16 * (TAKEOFF_J + 1) });
      return { plan: plan.stats, skids, calm, rubble, scrub, mesa, walls, pads };
    },
    landmarks: {
      pack: 'assets/sprites/classic_s1-landmarks',
      spritePrefix: 'v8p_lm_',
      // per type: materials the opaque body may stand on (airfield pieces on paving or sand, desert pieces off it)
      // (`y`: band of the sprite's top worldY; the tower and the helicopter pad belong to the takeoff airfield)
      rules: {
        s1_control_tower: { on: [CONCRETE], y: [0, 640] },
        s1_vault_sheds: { on: [CONCRETE] },
        s1_aircraft_a: { on: [CONCRETE] },
        s1_aircraft_b: { on: [CONCRETE], y: [400, 760] },
        s1_bowsers: { on: [CONCRETE, SAND], y: [760, 1e9] },
        s1_radar: { on: [SAND, CONCRETE, CRACKED], y: [760, 1e9] },
        s1_water_tower: { on: [SAND, DIRT, CRACKED], y: [760, 1e9] },
        s1_palms: { on: [SAND, SCRUB, DIRT], y: [760, 1e9] },
        s1_wreck: { on: [SAND, DIRT, CRACKED, SCRUB], y: [760, 1e9] },
        s1_crate_berm: { on: [SAND, CRACKED, SCRUB], y: [760, 1e9] },
      },
      // ground spawns of the stage (worldY = scroll + 360): decorations keep clear of every one of them
      spawns: { file: 'src/content/classic/classicStages1to5.ts', from: 'const S1_EVENTS', to: 'export const CLASSIC_STAGE_1' },
    },
  };
}

/** Marking tile per full-paving tile "i,j" of the takeoff runway (kit `marking` tiles drawn in place of tarmac). */
function runwayMarkings() {
  const mk = new Map();
  const put = (i, j, id) => mk.set(`${i},${j}`, id);
  const { i0, i1 } = RUNWAY;
  const iw = i0, ie = i1 - 1, ic = (i0 + i1 - 1) >> 1; // edge tiles and the centre-line tile
  const section = (ja, jb) => {
    for (let j = ja; j <= jb; j++) {
      put(iw, j, 'rwy_edge_w');
      put(ie, j, 'rwy_edge_e');
      if ((j & 1) === 0) put(ic, j, 'rwy_centre_dash');
    }
  };
  section(-1, 23);
  section(29, 34);
  // under the overpass: overrun chevrons and the end bar; then the threshold piano keys and the aiming blocks
  for (let i = iw; i <= ie; i++) { put(i, -1, 'rwy_chevron'); put(i, 0, 'rwy_chevron'); put(i, 1, 'rwy_bar'); put(i, 2, 'rwy_threshold'); put(i, 3, 'rwy_threshold'); }
  for (const j of [9, 10]) { put(iw + 1, j, 'rwy_aim'); put(ie - 1, j, 'rwy_aim'); }
  // bomb damage before the gap and on the resumed strip (2 x 2 crater blocks: nw/ne on the upper row), a repair patch
  const crater = (i, j) => { put(i, j + 1, 'rwy_crater_nw'); put(i + 1, j + 1, 'rwy_crater_ne'); put(i, j, 'rwy_crater_sw'); put(i + 1, j, 'rwy_crater_se'); };
  crater(ic - 2, 21);
  crater(ic + 1, 17);
  crater(ic - 1, 30);
  put(ic + 2, 13, 'tarmac_patch');
  put(ic - 2, 33, 'tarmac_patch');
  // resumed strip ends in a bar (the runway's far end) before the desert
  for (let i = iw; i <= ie; i++) put(i, 34, 'rwy_bar');
  // parking stands on the east apron
  put(15, 8, 'apron_stand');
  put(15, 12, 'apron_stand');
  return mk;
}

// ── Lattice plan ───────────────────────────────────────────────────────────────────────────────────────────────────
/**
 * Whole-stage vertex materials. Uses the same smoothed classes as the assembler (`smoothKinds` with this config's
 * `semantic`); the stage has no water, so pinning never changes them and the plan is exactly what gets built.
 */
function planLattice() {
  const sem = readSemanticGrid(fileURLToPath(new URL('../../../../src/content/classic/classicTilemaps.ts', import.meta.url)), stage);
  const kinds = smoothKinds(sem, SEMANTIC);
  const rows = kinds.rows; // vertex rows j = -1 .. rows - 2
  const JMAX = rows - 2;
  const NI = LATTICE_COLS;
  const m = new Uint8Array(NI * rows);
  const at = (i, j) => (j + 1) * NI + i;
  const ok = (i, j) => i >= 0 && i < NI && j >= -1 && j <= JMAX;
  const get = (i, j) => m[at(Math.max(0, Math.min(NI - 1, i)), Math.max(-1, Math.min(JMAX, j)))];
  const cls = (i, j) => kinds.get(i, j);
  const each = (f) => { for (let j = -1; j <= JMAX; j++) for (let i = 0; i < NI; i++) f(i, j); };

  // 1. semantic structure. Rubble compounds (rubble cells and the wall / bunker cells joined to them) become rock mesas:
  // rims rock, rubble interiors raised terraces. Wall / bunker / road clusters with no rubble become rectangular concrete
  // pads (their bounding box when compact). Gun-port bands are full-width concrete walls with dark tarmac ports.
  // Scrub keeps sand clearings; everything else is open sand.
  const raw = (i, j) => sem[Math.max(0, Math.min(sem.length - 1, j))][colOf(i)];
  const comp = structureComponents(sem);
  each((i, j) => {
    const c = cls(i, j);
    let v = c === C_SCRUB && valueNoise(i, j, 4, 121) >= 0.3 && hash(i, j, 122) < 0.7 ? SCRUB : SAND; // f3: thinned
    const k = comp.at(colOf(i), Math.max(0, Math.min(sem.length - 1, j)));
    if (k >= 0 && comp.list[k].rubble && j >= TAKEOFF_J - 1) v = ROCK;
    m[at(i, j)] = v;
  });
  // pads: a compact cluster fills its bounding box; a sprawling or thin one keeps only its bunker cells (a run of >= 2;
  // bare wall lines and single cells stay sand: unbuilt slivers of grey read as placeholders, not structures)
  for (const p of comp.list) {
    if (p.rubble && p.r1 >= TAKEOFF_J - 1) continue;
    const ia = Math.ceil((13.5 * p.c0 - 4 + 1) / 16), ib = Math.floor((13.5 * (p.c1 + 1) + 4 + 1) / 16);
    const compact = p.fill >= 0.45 && p.cells.size >= 4 && p.r1 > p.r0 && p.c1 > p.c0;
    const bunkers = [...p.cells].filter((key) => { const [c, r] = key.split(',').map(Number); return sem[r][c] === 23 || r < TAKEOFF_J; });
    if (!compact && bunkers.length < 2) continue;
    for (let j = p.r0; j <= p.r1; j++) for (let i = Math.max(0, ia); i <= Math.min(NI - 1, ib); i++) {
      if (compact || bunkers.includes(`${colOf(i)},${j}`)) m[at(i, j)] = CONCRETE;
    }
  }
  const WALLISH = new Set([10, 16, 23]);
  for (const [a, b] of BANDS) for (let j = a; j <= b; j++) for (let i = 0; i < NI; i++) m[at(i, j)] = j > a && j < b && !WALLISH.has(raw(i, j)) ? TARMAC : WALL;

  // 2. takeoff: the runway on exact vertices, the bombed gap (drifted sand round a cracked crater pan), the east apron
  const inRunway = (i, j) => i >= RUNWAY.i0 && i <= RUNWAY.i1 && ((j >= RUNWAY.j0 && j <= RUNWAY.j1) || (j >= RUNWAY.k0 && j <= RUNWAY.k1));
  for (let j = -1; j < TAKEOFF_J; j++) for (let i = 0; i < NI; i++) {
    if (inRunway(i, j)) m[at(i, j)] = TARMAC;
    else if (cls(i, j) === C_ROAD) m[at(i, j)] = SAND;
    if (APRONS.some((a) => j >= a.j0 && j <= a.j1 && i >= a.i0 && i <= a.i1)) m[at(i, j)] = CONCRETE;
    if (j >= 26 && j <= 27 && i >= RUNWAY.i0 + 2 && i <= RUNWAY.i1 - 2) m[at(i, j)] = CRACKED;
  }

  // 3. rubble interiors get raised terraces (rock_highrock steps), broken up so a canyon is not one slab
  const rockCore = (i, j) => {
    for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) if (get(i + di, j + dj) !== ROCK && get(i + di, j + dj) !== HIGHROCK) return false;
    return true;
  };
  each((i, j) => { if (m[at(i, j)] === ROCK && raw(i, j) === 19 && rockCore(i, j) && valueNoise(i, j, 4, 105) > 0.35) m[at(i, j)] = HIGHROCK; });

  // 4. open ground beyond the takeoff: outcrops, cracked pans, scrub (only well clear of every semantic feature)
  const openGround = (i, j, r) => {
    for (let dj = -r; dj <= r; dj++) for (let di = -r; di <= r; di++) if (cls(i + di, j + dj) !== C_GROUND) return false;
    return true;
  };
  each((i, j) => {
    if (j < TAKEOFF_J || m[at(i, j)] !== SAND) return;
    if (openGround(i, j, 2)) {
      const nr = valueNoise(i, j, 8, 101) * 0.6 + valueNoise(i, j, 4, 108) * 0.25 + valueNoise(i, j, 2, 102) * 0.15;
      if (nr > 0.74 && openGround(i, j, 3)) { m[at(i, j)] = HIGHROCK; return; }
      if (nr > 0.64) { m[at(i, j)] = ROCK; return; }
      if (valueNoise(i + 40, j, 6, 103) * 0.75 + valueNoise(i, j, 2, 106) * 0.25 > 0.68) { m[at(i, j)] = CRACKED; return; }
    }
    // scrub: loose fields of single bushes (one vertex each draws a ~16 px clump on the four tiles around it)
    if (openGround(i, j, 1) && valueNoise(i, j + 70, 5, 104) > 0.6 && hash(i, j, 107) < 0.3) m[at(i, j)] = SCRUB; // f3: was 0.45 (rows of clumps)
  });

  // 5. dirt tracks: straight runs with right-angle jogs, one vertex wide (a 16 px rut). A track steers round rock and
  // paving (jogging to the nearest free column) and clears scrub / clay off its verges; runs shorter than 4 rows are
  // dropped so no stray ruts are left.
  const HARD = new Set([ROCK, HIGHROCK, CONCRETE, WALL, TARMAC]);
  const blocked = (i, j) => {
    if (i < 1 || i > NI - 2) return true;
    for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) if (HARD.has(get(i + di, j + dj))) return true;
    return false;
  };
  for (const [ja, jb, i0, salt] of [[40, 63, 3, 1], [126, 194, 12, 2], [150, 196, 4, 3], [200, 255, 9, 4]]) {
    let i = i0, run = 0;
    let seg = [];
    const flush = () => {
      if (seg.length >= 4) for (const [ii, jj] of seg) {
        m[at(ii, jj)] = DIRT;
        for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) { const v = get(ii + di, jj + dj); if ((v === SCRUB || v === CRACKED) && ok(ii + di, jj + dj)) m[at(ii + di, jj + dj)] = SAND; }
      }
      seg = [];
    };
    for (let j = ja; j <= jb && j <= JMAX; j++) {
      let want = i;
      if (++run >= 5 + Math.floor(hash(j, salt, 111) * 6)) {
        run = 0;
        want = Math.max(1, Math.min(NI - 2, i + (hash(j, salt, 112) < 0.5 ? -1 : 1) * (1 + Math.floor(hash(j, salt, 113) * 2))));
      }
      if (blocked(want, j)) {
        const alt = [1, -1, 2, -2, 3, -3, 4, -4].map((d) => want + d).find((ii) => !blocked(ii, j) && !blocked(ii, j - 1));
        if (alt === undefined) { flush(); continue; }
        want = alt;
      }
      // the jog runs along the previous row (an L turn), only if that row is free
      const lo = Math.min(i, want), hi = Math.max(i, want);
      let jogFree = true;
      for (let k = lo; k <= hi; k++) if (blocked(k, j - 1)) jogFree = false;
      if (!jogFree && seg.length) flush();
      if (jogFree && seg.length) for (let k = lo; k <= hi; k++) seg.push([k, j - 1]);
      seg.push([want, j]);
      i = want;
    }
    flush();
  }
  // where two runs lie side by side, a sand vertex boxed in by ruts would draw a pinhole: fill it
  each((i, j) => {
    if (m[at(i, j)] !== SAND) return;
    let n = 0;
    for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (get(i + di, j + dj) === DIRT) n++;
    if (n >= 3) m[at(i, j)] = DIRT;
  });

  // 6. clean-up: organic vertices need two orthogonal neighbours of their own material (no spurs, no lone diamonds)
  const organic = new Set([ROCK, CRACKED]);
  for (let pass = 0; pass < 2; pass++) {
    each((i, j) => {
      const v = m[at(i, j)];
      if (!organic.has(v)) return;
      let n = 0;
      for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const w = get(i + di, j + dj); if (w === v || (v === ROCK && w === HIGHROCK)) n++; }
      if (n < 2) m[at(i, j)] = SAND;
    });
  }

  // 7. legalise every tile: terraces sit inside rock; any other illegal mix gives way to sand (lowest priority first)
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
      if (set.length === 3 && set.includes(SAND) && set.includes(TARMAC) && set.includes(CONCRETE)) continue; // composite tile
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

/** Nearest semantic column of lattice vertex column i (vertex x = 16i - 1). */
const colOf = (i) => Math.max(0, Math.min(19, Math.floor(Math.max(0, 16 * i - 1) / 13.5)));

/**
 * 4-connected clusters of structure cells (wall 16, bunker 23, hangar 17, overpass 18, rubble 19, road 10 outside the
 * runway rows) on the semantic grid: { at(c, r) -> cluster index or -1, list: [{ rubble, r0, r1, c0, c1, fill, cells }] }.
 */
function structureComponents(sem) {
  const R = sem.length;
  const isStruct = (k, r) => k === 16 || k === 23 || k === 17 || k === 18 || k === 19 || (k === 10 && r >= TAKEOFF_J);
  const id = new Int32Array(R * 20).fill(-1);
  const list = [];
  for (let r = 0; r < R; r++) for (let c = 0; c < 20; c++) {
    if (id[r * 20 + c] >= 0 || !isStruct(sem[r][c], r) || BANDS.some(([a, b]) => r >= a && r <= b)) continue;
    const k = list.length;
    const p = { rubble: false, r0: r, r1: r, c0: c, c1: c, cells: new Set(), fill: 0 };
    const stack = [[c, r]];
    id[r * 20 + c] = k;
    while (stack.length) {
      const [x, y] = stack.pop();
      p.cells.add(`${x},${y}`);
      if (sem[y][x] === 19) p.rubble = true;
      p.r0 = Math.min(p.r0, y); p.r1 = Math.max(p.r1, y); p.c0 = Math.min(p.c0, x); p.c1 = Math.max(p.c1, x);
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || nx >= 20 || ny < 0 || ny >= R || id[ny * 20 + nx] >= 0 || !isStruct(sem[ny][nx], ny)) continue;
        if (BANDS.some(([a, b]) => ny >= a && ny <= b)) continue;
        id[ny * 20 + nx] = k;
        stack.push([nx, ny]);
      }
    }
    p.fill = p.cells.size / ((p.r1 - p.r0 + 1) * (p.c1 - p.c0 + 1));
    list.push(p);
  }
  return { at: (c, r) => id[r * 20 + c], list };
}

/**
 * Rubber skid marks on the takeoff runway (raster row R = worldY + 8, raster x = logical x + 1): pairs of broken dark
 * streaks along the runway in the touchdown zones past each threshold, painted on plain tarmac only (markings stay).
 */
function runwaySkids(r, W, Hr, { tarmac, rubber }) {
  const x0 = 16 * RUNWAY.i0, x1 = 16 * RUNWAY.i1; // raster x of the full-tarmac columns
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
        if (hash(k, t + ya, 136) < 0.1) continue; // broken rubber
        const x = Math.round(cx + drift * t);
        put(x, Math.round(y0 + t) + 8);
        put(x + gauge, Math.round(y0 + t) + 8);
        if (t > 3 && t < len - 3 && hash(k, t, 137) < 0.5) { put(x + 1, Math.round(y0 + t) + 8); put(x + gauge + 1, Math.round(y0 + t) + 8); }
      }
    }
  }
  return n;
}

/**
 * Gun-port bands read as raised walls: a straight lit rim on the north edge, a 3 px darker face on the south edge,
 * recessed dark gun-port frames, and a deep 8 px hard cast shadow (D0 core + D1 outer edge) on the ground below.
 */
function wallRelief(r, W, Hr, { K, paved, tarmac, hard, sand, lit, face, darkFace, portEdge, shadowDeep, shadowMid }) {
  let n = 0;
  const median = (v) => v.sort((p, q) => p - q)[v.length >> 1];
  for (const [a, b] of BANDS) {
    const Ra = 16 * a, Rb = 16 * b + 32;
    const lo = [], hi = [];
    for (let x = 0; x < W; x++) {
      let l = -1, h = -1;
      for (let R = Ra; R <= Rb; R++) if (paved.has(r[R * W + x])) { if (l < 0) l = R; h = R; }
      if (l >= 0) { lo.push(l); hi.push(h); }
    }
    const Rs = median(lo), Rn = median(hi);
    const put = (x, R, c) => { if (R >= 0 && R < Hr) { r[R * W + x] = c; n++; } };
    for (let x = 0; x < W; x++) {
      put(x, Rn, lit);
      if (Rn + 1 < Hr && (sand.has(r[(Rn + 1) * W + x]) || hard.has(r[(Rn + 1) * W + x]))) put(x, Rn + 1, lit);
      put(x, Rs + 3, face);
      put(x, Rs + 2, face);
      put(x, Rs + 1, darkFace);
      put(x, Rs, K);
      for (let k = 1; k <= 8; k++) {
        const R = Rs - k;
        if (R < 0) break;
        const cur = r[R * W + x];
        // Round 3 fix: everything below squared-off wall face Rs is outside the wall -> solid cast shadow (no kerb dots!)
        if (!tarmac.has(cur)) put(x, R, k <= 5 ? shadowDeep : shadowMid);
      }
      // recess gun ports inside the band with a crisp 2 px top/left inner drop shadow
      for (let R = Rs + 4; R < Rn - 1; R++) {
        if (!tarmac.has(r[R * W + x])) continue;
        if (paved.has(r[(R + 1) * W + x]) || (x > 0 && paved.has(r[R * W + x - 1]))) put(x, R, K);
        else if (paved.has(r[(R + 2) * W + x]) || (x > 1 && paved.has(r[R * W + x - 2]))) put(x, R, portEdge);
      }
    }
  }
  return n;
}

/**
 * Wind-calmed sand: the kit's ripple flecks repeat every 16 px, so inside broad low-frequency patches they are smoothed
 * to the body tone. Leaves rippled drifts and calm flats at the 60-200 px scale (only sand pixels whose 3 x 3
 * neighbourhood is all sand, so Wang edges and shadows keep their art).
 */
function calmSand(r, W, Hr, { body, ripple, sand }) {
  let n = 0;
  const src = r.slice();
  for (let R = 1; R < Hr - 1; R++) for (let x = 1; x < W - 1; x++) {
    const p = R * W + x;
    if (!ripple.has(src[p])) continue;
    let all = true;
    for (let dy = -1; dy <= 1 && all; dy++) for (let dx = -1; dx <= 1; dx++) if (!sand.has(src[p + dy * W + dx])) { all = false; break; }
    if (!all) continue;
    if (valueNoise(x, R, 56, 141) * 0.75 + valueNoise(x, R, 17, 142) * 0.25 < 0.46) { r[p] = body; n++; }
  }
  return n;
}

// ── a5 (#15) terrain relief passes ────────────────────────────────────────────────────────────────────────────────
function smoothBinaryMask(m, W, H, R0) {
  const N = W * H;
  const dOut = distanceField(m, W, H);
  const inv = new Uint8Array(N);
  for (let p = 0; p < N; p++) inv[p] = m[p] ^ 1;
  const dIn = distanceField(inv, W, H);
  const sd = new Float32Array(N);
  for (let p = 0; p < N; p++) sd[p] = m[p] ? Math.min(dIn[p], 6) : -Math.min(dOut[p], 6);
  const tmp = new Float32Array(N), bl = new Float32Array(N);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let a = 0, c = 0;
    for (let k = -R0; k <= R0; k++) { const xx = x + k; if (xx >= 0 && xx < W) { a += sd[y * W + xx]; c++; } }
    tmp[y * W + x] = a / c;
  }
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let a = 0, c = 0;
    for (let k = -R0; k <= R0; k++) { const yy = y + k; if (yy >= 0 && yy < H) { a += tmp[yy * W + x]; c++; } }
    bl[y * W + x] = a / c;
  }
  const out = new Uint8Array(N);
  for (let p = 0; p < N; p++) out[p] = Math.abs(sd[p]) > 5 ? m[p] : (bl[p] > 0 ? 1 : 0);
  return out;
}

/**
 * a5 (#15): Replace repeating 16 px cracked/rubble tiles (especially the 4-col bombed runway gap at s1-start)
 * with a 64 px periodic organic Voronoi mud-crust & desert rubble pattern (zero 16 px repeat, clean tile dedupe).
 */
function rubbleVarietyPass(r, W, Hr, { isCracked, crack, plate, warm, lit, dark, rockMid, rockLit, rockDark }) {
  const N = W * Hr;
  const mask = new Uint8Array(N);
  for (let p = 0; p < N; p++) if (isCracked(r[p])) mask[p] = 1;
  const at = (x, R) => (x < 0 || x >= W || R < 0 || R >= Hr ? 0 : mask[R * W + x]);
  // 64 px periodic Voronoi grid (5x5 jittered seeds in 64x64 -> 12.8 px avg cell, zero 16 px repetition!)
  const PER = 64, G = 5, CS = PER / G;
  const seeds = [];
  for (let gy = 0; gy < G; gy++) for (let gx = 0; gx < G; gx++) {
    seeds.push([
      (gx + 0.16 + 0.68 * hash(gx, gy, 711)) * CS,
      (gy + 0.16 + 0.68 * hash(gx, gy, 712)) * CS,
      hash(gx, gy, 713),
    ]);
  }
  let n = 0;
  for (let R = 0; R < Hr; R++) for (let x = 0; x < W; x++) {
    const p = R * W + x;
    if (!mask[p]) continue;
    const px = ((x % PER) + PER) % PER + 0.5, py = ((R % PER) + PER) % PER + 0.5;
    let d1 = 1e9, d2 = 1e9, v1 = 0, dx1 = 0, dy1 = 0;
    for (const [sx, sy, sv] of seeds) {
      let dx = px - sx; if (dx > PER / 2) dx -= PER; else if (dx < -PER / 2) dx += PER;
      let dy = py - sy; if (dy > PER / 2) dy -= PER; else if (dy < -PER / 2) dy += PER;
      const d = Math.hypot(dx, dy);
      if (d < d1) { d2 = d1; d1 = d; v1 = sv; dx1 = dx; dy1 = dy; }
      else if (d < d2) d2 = d;
    }
    const edge = d2 - d1;
    const border = !at(x - 1, R) || !at(x + 1, R) || !at(x, R - 1) || !at(x, R + 1);
    let c;
    if (border && !at(x, R - 1)) c = dark;
    else if (border && (!at(x, R + 1) || !at(x - 1, R))) c = lit;
    else if (edge < 0.95) c = crack;
    else if (edge < 1.8 && dx1 - dy1 < 0) c = lit;
    else if (v1 < 0.24 && d1 < 3.0) c = dx1 - dy1 < -0.5 ? rockLit : dx1 - dy1 > 1.0 ? rockDark : rockMid;
    else c = v1 < 0.45 ? warm : plate;
    r[p] = c;
    n++;
  }
  return n;
}

/**
 * a5 (#15): Replace gridded 16 px scrub tiles with rounded irregular multi-lobe scrub clusters and soft ground shadows,
 * clearing all leftover kit `#0b0d1a` specks and using a 64 px periodic bush layout for tight tile dedupe.
 */
function organicScrubPass(r, W, Hr, { K, scrubCodes, sandBody, sandCodes, V, shadowDeep, shadowMid }) {
  const N = W * Hr;
  const wasScrub = new Uint8Array(N);
  for (let p = 0; p < N; p++) if (scrubCodes.has(r[p])) wasScrub[p] = 1;
  // Round 3 fix: radius 3 clear for kit `#0b0d1a` (K) outline specks adjacent to deleted scrub tiles
  const clearK = new Uint8Array(N);
  for (let R = 3; R < Hr - 3; R++) for (let x = 3; x < W - 3; x++) {
    const p = R * W + x;
    if (r[p] !== K) continue;
    for (let dR = -3; dR <= 3; dR++) for (let dx = -3; dx <= 3; dx++) {
      if (wasScrub[(R + dR) * W + x + dx]) { clearK[p] = 1; break; }
    }
  }
  for (let p = 0; p < N; p++) if (wasScrub[p] || clearK[p]) r[p] = sandBody;

  const canPlace = (x, R) => {
    if (x < 3 || x >= W - 4 || R < 4 || R >= Hr - 4) return false;
    const p = R * W + x;
    return wasScrub[p] === 1 || clearK[p] === 1 || sandCodes.has(r[p]);
  };
  // 64 px periodic organic multi-lobe bush template (9 bushes per 64x64 -> irregular, zero 16 px lattice rows!)
  const PER = 64;
  const bushes = [];
  for (let k = 0; k < 11; k++) {
    const bx = Math.round(5 + hash(k, 1, 741) * (PER - 10));
    const bR = Math.round(5 + hash(k, 2, 742) * (PER - 10));
    const rad = 2.5 + hash(k, 3, 744) * 2.6;
    const ang = hash(k, 4, 746) * 6.28;
    const lobes = [[bx, bR, rad]];
    if (hash(k, 5, 745) < 0.65) lobes.push([Math.round(bx + Math.cos(ang) * rad * 0.78), Math.round(bR + Math.sin(ang) * rad * 0.78), rad * 0.72]);
    if (hash(k, 6, 747) < 0.35) lobes.push([Math.round(bx + Math.cos(ang + 2.2) * rad * 0.7), Math.round(bR + Math.sin(ang + 2.2) * rad * 0.7), rad * 0.6]);
    bushes.push({ bx, bR, lobes });
  }
  let n = 0;
  for (let by0 = 0; by0 < Hr; by0 += PER) for (let bx0 = 0; bx0 < W; bx0 += PER) {
    for (const b of bushes) {
      const cx = bx0 + b.bx, cR = by0 + b.bR;
      if (cx < 4 || cx >= W - 4 || cR < 4 || cR >= Hr - 4) continue;
      let near = 0;
      for (let dR = -5; dR <= 5; dR += 2) for (let dx = -5; dx <= 5; dx += 2) {
        const xx = cx + dx, RR = cR + dR;
        if (xx >= 0 && xx < W && RR >= 0 && RR < Hr && wasScrub[RR * W + xx]) near++;
      }
      if (near < 3) continue;
      const placedLobes = b.lobes.map(([lx, lR, lr]) => [bx0 + lx, by0 + lR, lr]);
      // 2 px lower-right cast shadow
      for (const [lx, lR, lr] of placedLobes) {
        for (let dR = -Math.ceil(lr) - 2; dR <= Math.ceil(lr); dR++) for (let dx = -Math.ceil(lr); dx <= Math.ceil(lr) + 2; dx++) {
          const sx = lx + dx, sR = lR + dR;
          if (!canPlace(sx, sR)) continue;
          const dSh = Math.hypot(dx - 1.6, dR + 1.6);
          if (dSh <= lr * 0.92 && Math.hypot(dx, dR) > lr * 0.8) {
            r[sR * W + sx] = dSh < lr * 0.68 ? shadowDeep : shadowMid;
          }
        }
      }
      // organic rounded foliage canopy
      for (const [lx, lR, lr] of placedLobes) {
        for (let dR = -Math.ceil(lr); dR <= Math.ceil(lr); dR++) for (let dx = -Math.ceil(lr); dx <= Math.ceil(lr); dx++) {
          const bx = lx + dx, bR = lR + dR;
          if (!canPlace(bx, bR)) continue;
          const d = Math.hypot(dx, dR);
          if (d > lr) continue;
          const litScore = (-dx + dR) / Math.max(1, lr);
          r[bR * W + bx] = litScore > 0.52 ? V[3] : litScore > -0.05 ? V[2] : litScore > -0.62 ? V[1] : V[0];
          n++;
        }
      }
    }
  }
  return n;
}

/**
 * a5 (#15): Sculpt rock outcrops & high-rock terraces into tall, solid desert mesas with smooth organic corners,
 * 64 px periodic strata/fissures (for tight tile dedupe), and clean deep cliff shadows (zero stray outline dots).
 */
function mesaRelief(r, W, Hr, { mats, K, R, D, rockCodes, sandCodes, groundCodes }) {
  const N = W * Hr;
  const rockRaw = new Uint8Array(N), highRaw = new Uint8Array(N);
  for (let Rv = 0; Rv < Hr; Rv++) for (let x = 0; x < W; x++) {
    const p = Rv * W + x;
    if (rockCodes.has(r[p])) {
      rockRaw[p] = 1;
      const vi = Math.round(x / 16), vj = Math.round((Rv - 16) / 16);
      if (mats.get(vi, vj) === HIGHROCK) highRaw[p] = 1;
    }
  }
  // clear old kit cliff-shadow & rim-outline pixels around mesas back to sand so we cast one clean unified shadow
  for (let Rv = 1; Rv < Hr - 1; Rv++) for (let x = 1; x < W - 1; x++) {
    const p = Rv * W + x;
    if (r[p] === D[0] || r[p] === D[1]) { r[p] = D[3]; continue; }
    if (r[p] === K && (rockRaw[p - 1] || rockRaw[p + 1] || rockRaw[p - W] || rockRaw[p + W])) r[p] = D[3];
  }
  const rock = smoothBinaryMask(rockRaw, W, Hr, 3);
  // Round 2: smooth highrock with radius 4 so upper terrace corners curve organically instead of boxy rectangles
  const high = smoothBinaryMask(highRaw, W, Hr, 4);
  const invR = new Uint8Array(N);
  for (let p = 0; p < N; p++) invR[p] = rock[p] ^ 1;
  const dEdge = distanceField(invR, W, Hr);
  for (let p = 0; p < N; p++) if (high[p] && dEdge[p] < 5.0) high[p] = 0;

  const at = (m, x, Rv) => (x < 0 || x >= W || Rv < 0 || Rv >= Hr ? 0 : m[Rv * W + x]);
  const distDown = (m, x, Rv, max) => { for (let k = 1; k <= max; k++) if (!at(m, x, Rv - k)) return k; return 0; };
  const distRight = (m, x, Rv, max) => { for (let k = 1; k <= max; k++) if (!at(m, x + k, Rv)) return k; return 0; };
  const distUp = (m, x, Rv, max) => { for (let k = 1; k <= max; k++) if (!at(m, x, Rv + k)) return k; return 0; };
  const distLeft = (m, x, Rv, max) => { for (let k = 1; k <= max; k++) if (!at(m, x - k, Rv)) return k; return 0; };

  const out = r.slice();
  // periodic smooth noise helper (period 64 px so mesa tiles deduplicate cleanly under 2 MB!)
  const pNoise = (x, y, cell, salt) => {
    const xm = ((x % 64) + 64) % 64, ym = ((y % 64) + 64) % 64;
    const g = 64 / cell;
    const fx = xm / cell, fy = ym / cell;
    const x0 = Math.floor(fx) % g, y0 = Math.floor(fy) % g;
    const x1 = (x0 + 1) % g, y1 = (y0 + 1) % g;
    const u = fx - Math.floor(fx), v = fy - Math.floor(fy);
    const su = u * u * (3 - 2 * u), sv = v * v * (3 - 2 * v);
    const a = hash(x0, y0, salt), b = hash(x1, y0, salt), c = hash(x0, y1, salt), d = hash(x1, y1, salt);
    return (a + (b - a) * su) * (1 - sv) + (c + (d - c) * su) * sv;
  };

  let sculpted = 0, shadows = 0;
  for (let Rv = 0; Rv < Hr; Rv++) for (let x = 0; x < W; x++) {
    const p = Rv * W + x;
    // Round 3 fix: restore smoothed-off rock teeth to sand WITHOUT skipping the cast-shadow pass!
    if (rockRaw[p] && !rock[p]) out[p] = D[3];
    if (!rock[p]) {
      if (!groundCodes.has(out[p]) && !sandCodes.has(out[p]) && out[p] !== D[0] && out[p] !== D[1] && out[p] !== K) continue;
      let hit = 0, hitHigh = 0;
      for (let k = 1; k <= 12; k++) {
        if (!hit && k <= 9 && (at(rock, x - k, Rv + k) || (k <= 6 && at(rock, x, Rv + k)) || (k <= 5 && at(rock, x - k, Rv)))) hit = k;
        if (!hitHigh && at(high, x - k, Rv + k)) hitHigh = k;
      }
      if (hit || hitHigh) {
        const d = hit && hitHigh ? Math.min(hit, hitHigh) : (hit || hitHigh);
        const deepLim = hitHigh ? 9 : 6;
        out[p] = d <= deepLim ? D[0] : D[1];
        shadows++;
      }
      continue;
    }

    const ds = distDown(rock, x, Rv, 8);
    const de = distRight(rock, x, Rv, 5);
    const dn = distUp(rock, x, Rv, 4);
    const dw = distLeft(rock, x, Rv, 4);
    const faceH = 5 + Math.round(2 * pNoise(x, 0, 16, 771)); // 64 px periodic cliff height (5-7 px)

    if (ds && ds <= faceH) {
      if (ds === 1) out[p] = K;
      else if (ds === 2) out[p] = R[0];
      else if (ds === faceH) out[p] = R[2];
      else {
        const crack = hash(((x & 63) >> 1) + ds, 0, 772) < 0.2;
        const strata = ds === Math.floor(faceH * 0.6);
        out[p] = crack ? R[0] : strata ? R[2] : R[1];
      }
      sculpted++;
      continue;
    }
    if (de && de <= 3) {
      out[p] = de === 1 ? K : de === 2 ? R[0] : R[1];
      sculpted++;
      continue;
    }

    if (high[p]) {
      const hds = distDown(high, x, Rv, 5);
      const hde = distRight(high, x, Rv, 3);
      const hdn = distUp(high, x, Rv, 3);
      const hdw = distLeft(high, x, Rv, 3);
      if (hds && hds <= 4) {
        out[p] = hds === 1 ? R[0] : hds <= 3 ? R[1] : R[2];
        sculpted++;
        continue;
      }
      if (hde && hde <= 2) {
        out[p] = hde === 1 ? R[0] : R[1];
        sculpted++;
        continue;
      }
      if ((hdn && hdn <= 2) || (hdw && hdw <= 2)) {
        out[p] = R[4];
        sculpted++;
        continue;
      }
    } else {
      let hSh = false;
      for (let k = 1; k <= 3 && !hSh; k++) if (at(high, x - k, Rv + k) || at(high, x, Rv + k)) hSh = true;
      if (hSh) { out[p] = R[0]; sculpted++; continue; }
    }

    if ((dn && dn <= 2) || (dw && dw <= 2)) {
      out[p] = R[4];
    } else if (ds === faceH + 1 || de === 4) {
      out[p] = R[2];
    } else {
      // Round 3: crisp broken horizontal/diagonal sandstone strata fissures (no wavy arcs), 64 px periodic
      const xm = x & 63, Rm = Rv & 63;
      const band = (Rm + Math.round(1.5 * Math.sin((xm / 64) * Math.PI * 2))) & 15;
      const run = pNoise(xm, Rm, 16, 775);
      const frac = band === 5 && run > 0.48 && hash(xm >> 2, Rm >> 4, 777) < 0.72;
      const litLip = band === 6 && run > 0.52 && hash(xm >> 2, Rm >> 4, 777) < 0.65;
      out[p] = frac ? R[2] : litLip ? R[4] : R[3];
    }
    sculpted++;
  }
  r.set(out);
  return { sculpted, shadows };
}

/**
 * f3/a5: concrete pads past the takeoff become raised plinths with lit N/W rim, 2 px south face,
 * and deep 4 px hard cast shadow (D0 core + D1 edge).
 */
function padRelief(r, W, Hr, { isPadVertex, hard, base, sandBody, paved, ground, lit, face, shadowDeep, shadowMid, R0 }) {
  const inBand = (R) => BANDS.some(([a, b]) => R >= 16 * a - 8 && R <= 16 * b + 40);
  for (let R = Math.max(R0, 4); R < Hr - 4; R++) {
    if (inBand(R)) continue;
    for (let x = 1; x < W - 1; x++) {
      const p = R * W + x;
      if (isPadVertex(x, R)) { if (!paved.has(r[p])) r[p] = base; }
      else if (hard.has(r[p])) r[p] = sandBody;
    }
  }
  const src = r.slice();
  const isPad = (x, R) => x >= 0 && x < W && R >= 0 && R < Hr && paved.has(src[R * W + x]);
  const isGround = (x, R) => x >= 0 && x < W && R >= 0 && R < Hr && ground.has(src[R * W + x]);
  let n = 0;
  for (let R = Math.max(R0, 4); R < Hr - 4; R++) {
    if (inBand(R)) continue;
    for (let x = 1; x < W - 5; x++) {
      const p = R * W + x;
      if (isPad(x, R)) {
        if (isGround(x, R + 1) || isGround(x - 1, R)) { r[p] = lit; n++; }
        else if (isGround(x, R - 1) || isGround(x, R - 2)) { r[p] = face; n++; }
        continue;
      }
      if (!isGround(x, R)) continue;
      let hit = 0;
      for (let k = 1; k <= 4 && !hit; k++) if (isPad(x - k, R + k) || (isPad(x, R + k) && isPad(x - 1, R + k)) || (isPad(x - k, R) && isPad(x - k, R + 1))) hit = k;
      if (hit) { r[p] = hit <= 2 ? shadowDeep : shadowMid; n++; }
    }
  }
  return n;
}
