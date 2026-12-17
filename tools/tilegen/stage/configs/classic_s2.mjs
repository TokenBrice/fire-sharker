// Classic Stage 2 (SWAMP & HARBOR BASE): the first stage config and the style reference (owner-approved). Swamp
// meadow and forest belts, surf coast, open ocean, then a concrete harbour base with a runway. PixelLab supplies
// deep-sea/sand/grass/forest/dirt bases and their Wang sets (assets/tiles/pilot-p/classic_s2.*, locked to the Phase 1
// palette, re-mapped here); coded tiles supply runway asphalt and markings, kerbs, apron concrete and quay walls.
// Regenerates byte-identical assets: `node tools/tilegen/stage/build.mjs classic_s2 --check`.
import { asphalt, grassConcrete, grassTarmac, seaQuay } from '../coded.mjs';
import { beachRag, clearing, copse, glade, hash, valueNoise } from '../lattice.mjs';
import { canopyAndMeadow, pavedDecals } from '../land.mjs';
import { loadNb3MacroTiles } from '../nb3_sea_build.mjs';
import { CODE, rolesFromRamp } from '../sea.mjs';
import { makeFlattenCanopy, makeFlattenSand, regionsTo } from '../tileops.mjs';
import { loadNb3BiomeTexture } from '../nb3_biome_tiles.mjs';
import { distanceField } from '../sea.mjs';
import { W3B, loadCodeImage, loadWangStrip } from '../../../artgen/pixellab_w3b_terrain_polish.mjs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const stage = 'classic_s2';
export const palette = { file: 'assets/palettes/classic_s2.json', order: ['sea', 'vegetation', 'ground'] };

/** Lattice materials (ids = index; written to the map's `lattice`). */
export const materials = ['DEEP', 'SAND', 'GRASS', 'FOREST', 'DIRT', 'TARMAC', 'CONCRETE'];
const [DEEP, SAND, GRASS, FOREST, DIRT, TARMAC, CONCRETE] = materials.map((_, i) => i);

// Semantic kinds of this stage: 0/1 water, 3 grass, 4 forest, 9/10 tarmac; anything else reads as grass.
const K_GRASS = 3;
const K_FOREST = 4;
const isTarmacKind = (k) => k === 9 || k === 10;
/** Vertex rows (j) of the harbour: land touching water becomes quay concrete instead of beach. */
const HARBOUR_FROM_J = 196;
/** Runway (asphalt) vertex columns and rows; columns either side are grass verges. */
const RUNWAY = { i0: 7, i1: 10, j0: 200, j1: 216 };
/** Rows of the concrete pier between the two harbour canals. */
const PIER_J = [219, 233];

// pilot-p was locked to the Phase 1 palette; its colours are re-mapped by lock index (vegetation re-tuned since).
export const PILOT_P_LOCK = ['#00000000', '#0b0d1a',
  '#0a1a4a', '#10286b', '#17388c', '#1f4aa8', '#2a5fc4', '#3f7ad8', '#63a0e8', '#bfe3f5', '#ffffff',
  '#0c2a16', '#12401f', '#1a5a2a', '#267a33', '#3c9a3e', '#62b84a', '#4f9a3a', '#6cb646', '#8fd05a',
  '#7a5a34', '#9a7446', '#8a7a52', '#c9a56a', '#dfc083', '#f0d9a0', '#3a3f48', '#525964', '#6e7682', '#c8ccd2'];

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');

export function define({ P, root = ROOT }) {
  const { K } = P;
  const S = P.ramps.sea, V = P.ramps.vegetation, G = P.ramps.ground;
  const isSand = (c) => c === K || (c >= G[0] && c <= G[5]);
  const paving = { slab: G[10], joint: G[11], asphalt: G[7], patch: G[6], paint: G[9], shoulder: G[6], kerbLit: G[9], kerbDark: G[7], lip: G[9], face: G[6], wall: K };
  const flattenSand = makeFlattenSand({ isSand: (c) => c >= G[0] && c <= G[5], light: G[5], body: G[4] });
  const flattenForest = makeFlattenCanopy({
    // 7 tones -> 4 (gaps and V1 -> V0, V2/V3 -> V1, V4 -> V2, V5 highlights -> V3): crowns sit well below the meadow
    map: new Map([[K, V[0]], [V[1], V[0]], [V[2], V[1]], [V[3], V[1]], [V[4], V[2]], [V[5], V[3]]]),
    isCanopy: (c) => c === K || (c >= V[0] && c <= V[5]),
  });
  // The grass<->forest Wang set paints its meadow in V5 (the canopy highlight index): large V5 regions become grass V7.
  const meadowToGrass = regionsTo({ from: V[5], to: V[7], min: 24 });
  const grassShadow = (c) => (c === V[7] ? V[6] : c === V[8] ? V[7] : c === V[6] ? V[3] : c);
  const mod = (a, n) => ((a % n) + n) % n;
  const sandMac = loadNb3MacroTiles('nb3_reef_sand', [G[3], G[4], G[5]]);
  const grassMac = loadNb3MacroTiles('nb3_reef_grass', [V[6], V[7], V[8]]);
  const forestMac = loadNb3MacroTiles('nb3_reef_forest', [V[0], V[0], V[1], V[2], V[2], V[3]]);
  const grassTile = () => grassMac.tiles9[4];
  // w3b: PixelLab Pro 16x16 Wang sets (sand<->meadow shoreline, meadow<->forest edge), palette-locked to the nb3 reef
  // base tones, replace the pilot-p kit transitions; PixelLab seamless 64x64 apron / quay concrete replace the coded
  // concrete slabs, and a PixelLab cargo hardstand pad is set into the most open aprons.
  const wangSandGrass = loadWangStrip(root, W3B.s2.wangSandGrass, P);
  const wangGrassForest = loadWangStrip(root, W3B.s2.wangGrassForest, P);
  const apronCodes = [G[7], G[8], G[11], G[10], G[9]];
  const apron = loadNb3BiomeTexture(root, W3B.s2.apron, P, apronCodes, { mode: 'auto' });
  const quayDeck = loadNb3BiomeTexture(root, W3B.s2.quay, P, apronCodes, { mode: 'auto' });
  const pad = loadCodeImage(root, W3B.s2.pad, P);
  /** Concrete vertices that are quays / pier (within 2 vertices of water or on the pier rows). */
  const quayVertex = new Map();
  const mod4 = (a) => ((a % 4) + 4) % 4;

  /** w3b: set the PixelLab hardstand pad into the 2 most open aprons (>= 400 px apart, clear of helipads / landmarks). */
  function placePads(r, W, H, landmarks, helipads) {
    const paved = new Set(apronCodes);
    const m = new Uint8Array(W * H);
    for (let p = 0; p < W * H; p++) m[p] = paved.has(r[p]) ? 0 : 1;
    const dOut = distanceField(m, W, H);
    const half = pad.w >> 1;
    const lm = landmarks.map((l) => ({ x0: l.x - 6, x1: l.x + l.w + 6, R0: l.y - l.h + 8 - 6, R1: l.y + 8 + 6 }));
    const cands = [];
    for (let R = half + 4; R < H - half - 4; R += 2) for (let x = half + 2; x < W - half - 2; x += 2) {
      const d = dOut[R * W + x];
      if (d < half + 3) continue;
      if (helipads.some(([hx, hR]) => Math.abs(hx + 1 - x) < half + 18 && Math.abs(hR + 8 - R) < half + 18)) continue;
      if (lm.some((q) => x + half > q.x0 && x - half < q.x1 && R + half > q.R0 && R - half < q.R1)) continue;
      cands.push({ x, R, d });
    }
    cands.sort((a, b) => b.d - a.d || a.R - b.R || a.x - b.x);
    const pads = [];
    for (const c of cands) if (pads.length < 2 && pads.every((q) => Math.abs(q.R - c.R) > 400)) pads.push(c);
    for (const { x, R } of pads) {
      for (let py = 0; py < pad.h; py++) for (let px = 0; px < pad.w; px++) {
        const v = pad.at(px, py);
        if (v) r[(R + half - 1 - py) * W + x - half + px] = v;
      }
    }
    return { hardstands: pads.map((q) => [q.x - 1, q.R - 8]) };
  }

  return {
    meta: {
      generator: 'tools/tilegen/s2@1', // frozen with the provenance strings below: the committed assets embed them
      sources: (weave) => ['assets/tiles/pilot-p/classic_s2.png (PixelLab, cleaned)', 'assets/tiles/sources/nb3_reef_{sand,grass,forest}.png (NB3 toroidal 48x48)', 'tools/tilegen/s2/coded.mjs (exact geometry)', `tools/tilegen/s2/sea.mjs (sea weave ${weave}, coast pass)`],
    },
    kit: {
      index: 'assets/tiles/pilot-p/classic_s2.json',
      lock: PILOT_P_LOCK,
      // every sea colour becomes plain water (the coast pass repaints all water); vegetation/ground keep their index
      lockCode: (i) => (i <= 1 ? i : i <= 10 ? CODE.DEEP : i <= 19 ? V[i - 11] : G[i - 20]),
    },
    water: {
      material: DEEP,
      roles: rolesFromRamp(S), // harbour navy: SH, D0-D3 weave, D4 crest, D5 glint, H0-H2 shelf, F0 foam edge, F1 core
      weave: 'nb3_harbor',
      beach: { isSand, fill: G[4], wet: [G[2], G[3]] },
      /** Tiles whose land edge is a hard edge (quay, paving): no beach, shelf or foam against them. */
      hardEdgeTiles: /^(sea_quay|concrete|asphalt|grass_concrete)/,
    },
    semantic: {
      classOf: (k) => (isTarmacKind(k) ? 9 : k === K_FOREST ? K_FOREST : K_GRASS),
      defaultClass: K_GRASS,
    },
    /** Land vertex material: beach belt / quays, runway + verges, harbour ground, forest glades, meadow copses/clearings. */
    material(ctx) {
      const { i, j, k, wd } = ctx;
      const inRunway = j >= RUNWAY.j0 - 1 && j <= RUNWAY.j1 + 1 && i >= RUNWAY.i0 - 1 && i <= RUNWAY.i1 + 1;
      if (wd === 1) {
        quayVertex.set(`${i},${j}`, true);
        return j >= HARBOUR_FROM_J ? CONCRETE : SAND;
      }
      quayVertex.set(`${i},${j}`, j >= PIER_J[0] && j <= PIER_J[1] && wd <= 2);
      if (isTarmacKind(k)) return inRunway ? (i >= RUNWAY.i0 && i <= RUNWAY.i1 && j >= RUNWAY.j0 && j <= RUNWAY.j1 ? TARMAC : GRASS) : harbourGround(i, j, wd);
      // big forests get meadow glades (2 x 2 vertex blocks) so the canopy has macro shape, not one textured slab
      if (k === K_FOREST) return glade(ctx) ? GRASS : FOREST;
      if (j < HARBOUR_FROM_J && beachRag(ctx)) return SAND;
      // open meadow gets sparse copses (single forest vertices) and bright clearings (2 x 2 vertex blocks), mostly
      // pale sand with some dirt: the light masses give the meadow macro contrast without adding fine texture
      if (copse(ctx)) return FOREST;
      const cl = j < HARBOUR_FROM_J ? clearing(ctx) : -1;
      if (cl >= 0) return cl < 0.3 ? DIRT : SAND;
      return GRASS;
    },
    repair(a, b) {
      if (a === FOREST || a === DIRT || a === TARMAC) return GRASS;
      if (a === SAND && b === CONCRETE) return CONCRETE;
      if (a === GRASS && b === DEEP) return SAND;
      return undefined;
    },
    /** Base tiles per material ([name, codes] in variant order). */
    bases: (kit) => ({
      [DEEP]: [['sea', new Uint8Array(256).fill(CODE.DEEP)]],
      [SAND]: sandMac.tiles9.map((t, k) => [`sand_m${k}`, t]),
      [GRASS]: grassMac.tiles9.map((t, k) => [`grass_m${k}`, t]),
      [FOREST]: forestMac.tiles9.map((t, k) => [`forest_m${k}`, t]),
      [DIRT]: [['dirt_v0', kit.tile('dirt_v0')]],
      [TARMAC]: [['asphalt', asphalt(paving)]],
      // w3b: 16 apron tiles then 16 quay-deck tiles (64 px PixelLab periods; names keep the hard-edge `concrete` prefix)
      [CONCRETE]: [...apron.baseEntries('concrete_pl_apron'), ...quayDeck.baseEntries('concrete_pl_quay')],
    }),
    /** Extra named tiles for `tileAt` (runway markings). */
    extras: () => [['asphalt_dash', asphalt(paving, 'dash')], ['asphalt_keys', asphalt(paving, 'keys')]],
    /** Wang corner sets (lower, upper): from the kit's `<kit pair>` set or coded, both through `make(mask, kit)`. */
    transitions: [
      { lo: DEEP, up: SAND, name: 'sea_sand', make: (m, kit) => flattenSand(kit.wang('sea_sand', m)) },
      { lo: SAND, up: GRASS, name: 'sand_grass', make: (m) => wangSandGrass.tile(m) },
      { lo: GRASS, up: FOREST, name: 'grass_forest', make: (m) => wangGrassForest.tile(m) },
      { lo: GRASS, up: DIRT, name: 'grass_dirt', make: (m, kit) => kit.wang('grass_dirt', m) },
      { lo: GRASS, up: TARMAC, name: 'grass_tarmac', make: (m, kit) => grassTarmac(paving, m, grassTile(kit)) },
      { lo: GRASS, up: CONCRETE, name: 'grass_concrete', make: (m, kit) => grassConcrete(paving, m, grassTile(kit), grassShadow) },
      { lo: DEEP, up: CONCRETE, name: 'sea_quay', make: (m) => seaQuay(paving, m, CODE) },
    ],
    /** Base tile choice for a single-material tile (ids = the material's base tile ids). */
    pickBase(m, ids, i, j) {
      if (m === SAND || m === GRASS || m === FOREST) {
        return ids[mod(-j, 3) * 3 + mod(i, 3)];
      }
      if (m === CONCRETE) {
        // quays and the pier take the quay-deck plate, aprons the slab plate (4 x 4 tiles = one 64 px period)
        const quay = quayVertex.get(`${i},${j}`) || quayVertex.get(`${i + 1},${j}`) || quayVertex.get(`${i},${j + 1}`) || quayVertex.get(`${i + 1},${j + 1}`);
        return ids[(quay ? 16 : 0) + mod4(j) * 4 + mod4(i)];
      }
      return ids[Math.floor(hash(i, j, 40 + m) * ids.length)];
    },
    /** Runway markings: threshold keys on the end rows, a dashed centre line every other row. */
    tileAt(i, j, m, id, named) {
      if (m !== TARMAC) return id;
      if ((j === RUNWAY.j0 || j === RUNWAY.j1 - 1) && i >= RUNWAY.i0 && i < RUNWAY.i1) return named('asphalt_keys');
      if (i === RUNWAY.i0 + 1 && (j & 1) === 0) return named('asphalt_dash');
      return id;
    },
    /** Land value pass on the whole-stage raster (after the sea pass). */
    landPass(r, W, H, { landmarks }) {
      const isGrass = (c) => c === V[6] || c === V[7] || c === V[8];
      const a = canopyAndMeadow(r, W, H, {
        isGrass, isCanopy: (c) => c >= V[0] && c <= V[5], rimLit: V[3], rimDark: V[0],
        shadowOf: (c) => (c === V[8] ? V[7] : c === V[7] ? V[6] : V[3]),
        tufts: null,
      });
      // harbour concrete: stains, tyre marks, helipad rings (G8) on the two most open aprons, hazard hatching
      const b = pavedDecals(r, W, H, { paved: apronCodes, base: G[10], stain: G[11], paint: G[8], landmarks });
      const c = placePads(r, W, H, landmarks, b.pads);
      return { ...a, ...b, ...c };
    },
    landmarks: {
      pack: 'assets/sprites/pilot-landmarks',
      spritePrefix: 'v8p_lm_',
      /** Per type: materials the opaque body may stand on, and which part must be on land. */
      rules: {
        pier: { on: [DEEP, SAND, CONCRETE], landRows: 'bottom' },
        lighthouse: { on: [DEEP, SAND, CONCRETE], landRows: 'centre' },
        boathouse: { on: [DEEP, SAND, GRASS], landRows: 'centre' },
        crane: { on: [CONCRETE, DEEP], landRows: 'centre' },
        radar: { on: [GRASS, SAND, DIRT, CONCRETE] },
        tower: { on: [GRASS, CONCRETE, TARMAC] },
        containers: { on: [CONCRETE] },
        warehouse: { on: [CONCRETE, GRASS] },
      },
      // ground spawns of the stage (worldY = scroll + 360): decorations keep clear of every one of them
      spawns: { file: 'src/content/classic/classicStages1to5.ts', from: 'const S2_EVENTS', to: 'export const CLASSIC_STAGE_2' },
    },
  };
}

/**
 * Semantic tarmac away from the runway is drawn as a base, not one grey slab: concrete for quays (within 2 vertices
 * of water), the pier, the aprons flanking the runway and lots on a 3-vertex block grid; grass with tree clumps elsewhere.
 */
function harbourGround(i, j, wd) {
  if (j < HARBOUR_FROM_J) return CONCRETE; // the small outpost pads early in the stage
  if (wd <= 2 || (j >= PIER_J[0] && j <= PIER_J[1])) return CONCRETE;
  if (j >= RUNWAY.j0 - 2 && j <= RUNWAY.j1 + 2 && i >= RUNWAY.i0 - 2 && i <= RUNWAY.i1 + 2) return CONCRETE;
  if (hash(Math.floor(i / 3), Math.floor((j + 1) / 3), 9) < 0.3) return CONCRETE;
  return valueNoise(i, j, 3, 15) < 0.35 ? FOREST : GRASS; // tree clumps in the grass lots
}
