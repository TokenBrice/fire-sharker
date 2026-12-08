// Starting point for a new stage: copy to configs/<stage>.mjs and edit every line marked EDIT (README: "Add a stage").
// Kit-driven: base tiles and Wang sets come straight from assets/tiles/<stage>/kit.{png,json} (exact stage-palette
// colours; sea pixels of any sea-ramp colour become plain water, which the woven sea pass repaints). The smoke
// harness (smoke.mjs, tests/tools/tilegenStage.test.ts) builds this file unedited on a synthetic kit.
import { CODE, rolesFromRamp } from '../sea.mjs';
import { clearing, copse, glade } from '../lattice.mjs';
import { canopyAndMeadow } from '../land.mjs';

export const stage = 'classic_sN'; // EDIT: the Classic sector id (also names the kit dir and the outputs)
// EDIT: the palette's terrain sub-palettes, in code order (the sea ramp: 12 colours in SEA_ROLES order, see seaRamps.mjs)
export const palette = { file: `assets/palettes/${stage}.json`, order: ['sea', 'vegetation', 'ground'] };

/** EDIT: lattice materials (id = index). The water material must be id 0 here only by convention. */
export const materials = ['SEA', 'SAND', 'GRASS', 'FOREST', 'DIRT'];
const [SEA, SAND, GRASS, FOREST, DIRT] = materials.map((_, i) => i);
/** EDIT: kit `material` name of each land material's base tiles (kit.json `kind: 'base'`). */
const KIT_BASE = { [SAND]: 'sand', [GRASS]: 'grass', [FOREST]: 'forest', [DIRT]: 'dirt' };
/** EDIT: Wang sets [lower, upper, kit transitionPair]. Every pair of materials that may share a tile needs one. */
const PAIRS = [[SEA, SAND, 'sea_sand'], [SAND, GRASS, 'sand_grass'], [GRASS, FOREST, 'grass_forest'], [GRASS, DIRT, 'grass_dirt']];
/** EDIT: semantic kinds of this stage (classicTilemaps.ts) that are forest; every other land kind reads as meadow here. */
const K_FOREST = 4;
const K_LAND = 3;

export function define({ P }) {
  const { K } = P;
  const S = P.ramps.sea, V = P.ramps.vegetation, G = P.ramps.ground;
  const sand = new Set([K, ...G.slice(0, 6)]); // EDIT: sand tones incl. the dark rim (may flip to water, get wet)
  return {
    // meta: { generator, sources(weave) } only to pin legacy provenance strings (Stage 2); the defaults name this tool
    water: {
      material: SEA,
      roles: rolesFromRamp(S),
      weave: 'A',
      beach: { isSand: (c) => sand.has(c), fill: G[4], wet: [G[2], G[3]] }, // EDIT: new-sand code, wet sand near/far
      // hardEdgeTiles: /^(quay|concrete)/,  // tile names whose land edge is a wall (no beach, shelf or foam)
      // coast: { shelfMin: 19, shelfSpan: 12, foamR: 3.6, darkT: 0.67, reefT: 0.8 },
    },
    semantic: { classOf: (k) => (k === K_FOREST ? K_FOREST : K_LAND), defaultClass: K_LAND },
    /** Land vertex material (ctx: i, j, k, wd = vertex distance to water 1..2 or 9). EDIT: the stage's derived rules. */
    material(ctx) {
      if (ctx.wd === 1) return SAND; // beach belt
      if (ctx.k === K_FOREST) return glade(ctx) ? GRASS : FOREST; // glades give big forests macro shape
      if (copse(ctx)) return FOREST;
      const cl = clearing(ctx);
      return cl < 0 ? GRASS : cl < 0.3 ? DIRT : SAND; // bright clearings in open meadow
    },
    /** Repair a vertex `a` that shares a tile with `b` without a Wang set (never across water/land). */
    repair: (a, b) => (a === FOREST || a === DIRT ? GRASS : a === GRASS && b === SEA ? SAND : undefined),
    bases: (kit) => ({
      [SEA]: [['sea', new Uint8Array(256).fill(CODE.DEEP)]],
      ...Object.fromEntries(Object.entries(KIT_BASE).map(([m, name]) => [m, kit.bases(name).map((id) => [id, kit.tile(id)])])),
    }),
    transitions: PAIRS.map(([lo, up, pair]) => ({ lo, up, name: pair, make: (m, kit) => kit.wang(pair, m) })),
    // pickBase(m, ids, i, j) / extras(kit) / tileAt(i, j, m, id, named): see configs/classic_s2.mjs (runway markings)
    /** EDIT: codes assume the Stage 2 vegetation layout (V0-V5 canopy dark to light, V6-V8 meadow). */
    landPass: (r, W, H) => canopyAndMeadow(r, W, H, {
      isGrass: (c) => c === V[6] || c === V[7] || c === V[8], isCanopy: (c) => c >= V[0] && c <= V[5],
      rimLit: V[3], rimDark: V[0], shadowOf: (c) => (c === V[8] ? V[7] : c === V[7] ? V[6] : V[3]), tufts: { codes: [V[6], V[8]], to: V[7] },
    }),
    // EDIT: landmarks: { pack: `assets/sprites/${stage}-landmarks`, spritePrefix: 'v8p_<x>lm_', rules: { <type>: { on: [ids],
    //   landRows?: 'bottom' | 'centre' } }, spawns: { file: 'src/content/classic/classicStagesNtoM.ts', from, to } }
    landmarks: null,
  };
}
