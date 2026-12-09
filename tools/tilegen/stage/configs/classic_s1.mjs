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
import { SEA_ROLES } from '../sea.mjs';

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
      const rockCodes = new Set([R[2], R[3], R[4]]);
      const mesa = reripple(r, W, Hr, { isBase: (ti, tj) => baseOf(ti, tj) === ROCK || baseOf(ti, tj) === HIGHROCK, body: R[3], lit: R[4], dark: R[2], codes: rockCodes, salt: 171, levels: [1, 1, 2, 2], drift: 0.45, diag: true });
      const bevel = mesaBevel(r, W, Hr, { top: rockCodes, body: R[3], lit: R[4], strata: R[2], sand: SAND_CODES, rimDark: new Set([D[0], D[1]]), sandBody: D[3] });
      const cracks = softCracks(r, W, Hr, { crack: D[8], plate: D[9], fringe: D[5] });
      // f3: grey-tan clay plates on orange sand read as cobble paving: the pans take the warm dried-mud tones of the
      // dirt ramp (plates D2-dirt light, lit chips sand S0), dark crack cores kept
      for (let p = 0; p < r.length; p++) if (r[p] === D[9]) r[p] = D[7]; else if (r[p] === D[10]) r[p] = D[2];
      const walls = wallRelief(r, W, Hr, { paved: new Set([H[4], H[5]]), sand: SAND_CODES, lit: H[6], face: H[3], shadow: D[1] });
      const pads = padRelief(r, W, Hr, { isPadVertex: (x, R) => mats.get(Math.round(x / 16), Math.round((R - 16) / 16)) === CONCRETE, hard: new Set(H), base: H[5], sandBody: D[3], paved: new Set([H[4], H[5]]), ground: new Set([...SAND_CODES, D[5], D[6], D[7]]), lit: H[6], face: H[3], shadow: D[1], R0: 16 * (TAKEOFF_J + 1) });
      return { plan: plan.stats, skids, calm, mesa, bevel, cracks, walls, pads };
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
 * Gun-port bands read as raised walls: a straight lit rim on the north edge, a 3 px darker face on the south edge and
 * a 6 px hard cast shadow on the sand below (raster row R = worldY + 8; down the screen = R - 1). The kit kerb's drift
 * bumps along those two edges are squared off so each wall is one clean mass.
 */
function wallRelief(r, W, Hr, { paved, sand, lit, face, shadow }) {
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
    const put = (x, R, c) => { r[R * W + x] = c; n++; };
    for (let x = 0; x < W; x++) {
      put(x, Rn, lit);
      if (sand.has(r[(Rn + 1) * W + x])) put(x, Rn + 1, lit);
      for (let k = 0; k < 3; k++) put(x, Rs + k, face);
      for (let k = 1; k <= 6; k++) if (sand.has(r[(Rs - k) * W + x]) || r[(Rs - k) * W + x] === shadow) put(x, Rs - k, shadow);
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

// ── f3 surface passes ─────────────────────────────────────────────────────────────────────────────────────────────
/**
 * Mesa tops (`top` codes): a 1 px lit bevel where the top meets anything else on its north or west side (light from the
 * top-left), and a broken darker strata contour 5 px inside the south and east rims.
 */
function mesaBevel(r, W, Hr, { top, body, lit, strata, sand, rimDark, sandBody }) {
  const src = r.slice();
  const isTop = (x, R) => x >= 0 && x < W && R >= 0 && R < Hr && top.has(src[R * W + x]);
  let n = 0;
  for (let R = 2; R < Hr - 2; R++) for (let x = 2; x < W - 2; x++) {
    const p = R * W + x;
    // dark kit notches on the lit (north / west) rim of a mesa read as an outline on the light side: back to sand
    if (rimDark.has(src[p]) && (isTop(x, R - 1) || isTop(x + 1, R)) && sand.has(src[p + W])) { r[p] = sandBody; n++; continue; }
    if (!isTop(x, R)) continue;
    if (!isTop(x - 1, R) || !isTop(x, R + 1) || !isTop(x, R + 2)) { if (src[p] !== lit) { r[p] = lit; n++; } continue; }
    // strata: 5 px in from a south (R - 5) or east (x + 5) rim, all-top in between, broken every few px
    const south = !isTop(x, R - 5) && isTop(x, R - 4) && isTop(x, R - 1);
    const east = !isTop(x + 5, R) && isTop(x + 4, R) && isTop(x + 1, R);
    if ((south || east) && src[p] === body && hash(x >> 2, R >> 2, 181) < 0.7) { r[p] = strata; n++; }
  }
  return n;
}

/** Cracked pans: thick (2 px) grout lines keep a 1 px dark core; the second pixel becomes a warm brown fringe. */
function softCracks(r, W, Hr, { crack, plate, fringe }) {
  const src = r.slice();
  let n = 0;
  for (let R = 1; R < Hr - 1; R++) for (let x = 1; x < W - 1; x++) {
    const p = R * W + x;
    if (src[p] !== crack) continue;
    const pan = [src[p - 1], src[p + 1], src[p - W], src[p + W]].some((c) => c === plate);
    if (pan && (src[p - 1] === crack || src[p + W] === crack)) { r[p] = fringe; n++; }
  }
  return n;
}

/**
 * f3: concrete pads past the takeoff (bunker plinths, the slivers between mesas) read as flat grey placeholders: each
 * becomes a low raised plinth: 1 px lit rim on its north and west edges, a 2 px darker face on its south edge and a
 * 3 px hard cast shadow on the ground to the south and east (light from the top-left). Gun-port wall bands are skipped
 * (wallRelief draws them).
 */
function padRelief(r, W, Hr, { isPadVertex, hard, base, sandBody, paved, ground, lit, face, shadow, R0 }) {
  const inBand = (R) => BANDS.some(([a, b]) => R >= 16 * a - 8 && R <= 16 * b + 40);
  // square the pad off first: the kit's sand/concrete Wang edge wanders +-2 px round the tile mid-line with kerb bumps;
  // a pixel is pad exactly when its nearest lattice vertex is concrete (pads are vertex rectangles)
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
    for (let x = 1; x < W - 4; x++) {
      const p = R * W + x;
      if (isPad(x, R)) {
        if (isGround(x, R + 1) || isGround(x - 1, R)) { r[p] = lit; n++; }
        else if (isGround(x, R - 1) || isGround(x, R - 2)) { r[p] = face; n++; }
        continue;
      }
      if (!isGround(x, R)) continue;
      // cast shadow: a pad pixel within 3 px up-left along the light (north = R + k, west = x - k)
      let sh = false;
      for (let k = 1; k <= 3 && !sh; k++) if (isPad(x - k, R + k) || (isPad(x, R + k) && isPad(x - 1, R + k)) || (isPad(x - k, R) && isPad(x - k, R + 1))) sh = true;
      if (sh) { r[p] = shadow; n++; }
    }
  }
  return n;
}
