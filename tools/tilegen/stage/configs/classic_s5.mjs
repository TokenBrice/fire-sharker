// Classic Stage 5 (OLIVE MILITARY COMPLEX, task g5): dry Mediterranean hill country turned into a vast army base.
// Regular-row silver-green olive groves, sun-bleached dry grass, pale limestone terraces with dry-stone walls,
// churned terracotta red-earth vehicle tracks, maquis scrub, dark saturated woven moat canals with concrete quays &
// bridges, and coded military complex geometry (hardstands, barracks/sheds with dark roofs & long shadows, bunker lines
// with bright sandbag revetments, trenches, wire, ammo dumps, antenna fields, chevron airstrip, girder gantry).
// Regenerates byte-identical assets: `node tools/tilegen/stage/build.mjs classic_s5 --check`.
import { fileURLToPath } from 'node:url';
import { dirname, join, resolve } from 'node:path';
import { asphalt, concreteSlab, grassConcrete, grassTarmac, quadUpper, seaQuay, T } from '../coded.mjs';
import { hash, readSemanticGrid, smoothKinds, valueNoise } from '../lattice.mjs';
import { readGroundSpawns } from '../landmarks.mjs';
import { CODE, rolesFromRamp } from '../sea.mjs';
import { paintMilitaryComplex } from '../../../artgen/stages/classic_s5_base.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');

export const stage = 'classic_s5';
export const palette = { file: 'assets/palettes/classic_s5.json', order: ['sea', 'olive', 'earth', 'base'] };

/** Lattice materials (ids = index; written to the map's `lattice`). BASTION draws as concrete, excluded from landmarks. */
export const materials = ['DEEP', 'DRYGRASS', 'OLIVE', 'LIMESTONE', 'REDEARTH', 'SCRUB', 'CONCRETE', 'TARMAC', 'BASTION'];
const [DEEP, DRYGRASS, OLIVE, LIMESTONE, REDEARTH, SCRUB, CONCRETE, TARMAC, BASTION] = materials.map((_, i) => i);

// Semantic kinds in classic_s5: 0 water, 3 grass, 7 bridge, 9 tarmac, 10 road/runway, 14 girder gantry, 16 wall.
const K_GRASS = 3, K_BRIDGE = 7, K_TARMAC = 9, K_ROAD = 10, K_GANTRY = 14, K_WALL = 16;
const SEMANTIC = {
  classOf: (k) => (k === K_BRIDGE ? K_BRIDGE : k === K_ROAD ? K_ROAD : k === K_WALL ? K_WALL : k === K_GANTRY ? K_GANTRY : k === K_GRASS ? K_GRASS : K_TARMAC),
  defaultClass: K_TARMAC,
};

const SPAWNS_SPEC = { file: 'src/content/classic/classicStages1to5.ts', from: 'const S5_EVENTS', to: 'export const CLASSIC_STAGE_5' };

/** Coded concrete(lower) / tarmac(upper) transition with crisp kerb and white runway line. */
function concreteTarmac(c, mask) {
  const base = concreteSlab(c);
  const flat = asphalt(c);
  const out = base.slice();
  for (let y = 0; y < T; y++) for (let x = 0; x < T; x++) {
    if (!quadUpper(mask, x, y)) continue;
    let d = 9;
    for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) {
      if (!quadUpper(mask, x + dx, y + dy)) d = Math.min(d, Math.max(Math.abs(dx), Math.abs(dy)));
    }
    out[y * T + x] = d === 1 ? c.shoulder : d === 3 ? c.paint : flat[y * T + x];
  }
  return out;
}

export function define({ P }) {
  const { K } = P;
  const S = P.ramps.sea;
  const O = P.ramps.olive;  // 0..4 olive canopy, 5..8 dry grass
  const E = P.ramps.earth;  // 0..3 red earth, 4..7 limestone, 8..11 sandbag/paint
  const B = P.ramps.base;   // 0..3 dark roof, 4..6 asphalt/joint, 7..8 concrete, 9..10 camo

  const sem = readSemanticGrid(join(ROOT, 'src/content/classic/classicTilemaps.ts'), stage);
  const spawns = readGroundSpawns(ROOT, SPAWNS_SPEC);

  const paving = {
    slab: B[7],       // sunlit warm concrete hardstand slab (#b6b296)
    joint: B[6],      // weathered concrete panel joint (#6c726c)
    asphalt: B[5],    // dark charcoal airstrip asphalt (#3c4349)
    patch: B[4],      // darker asphalt patch (#2b3136)
    paint: E[11],     // crisp off-white parade/runway paint (#f6ecd0)
    shoulder: B[4],   // dark asphalt kerb gutter
    kerbLit: E[7],    // bright limestone/concrete NW kerb (#e8e0c2)
    kerbDark: B[6],   // shaded SE kerb (#6c726c)
    lip: E[7],        // sunlit NW quay coping
    face: B[6],       // shaded concrete quay wall face
    wall: K,          // crisp black quay foot
  };

  const grassShadow = (c) => (c === O[8] ? O[6] : c === O[7] ? O[5] : c === O[6] ? O[1] : O[0]);
  const grassTile = (kit) => kit.tile('drygrass_v0');
  const drygrassCodes = new Set([O[5], O[6], O[7], O[8]]);
  const isLimestone = (c) => c >= E[4] && c <= E[7];

  // Olive grove orchard plots (vertex rectangles [i0, i1, j0, j1]): planted in neat Mediterranean hillside terraces!
  const ORCHARDS = [
    [0, 3, 1, 7],      // south-west entrance orchard
    [14, 17, 1, 7],    // south-east entrance orchard
    [0, 4, 21, 31],    // outer west olive grove #1
    [0, 3, 48, 57],    // outer west olive grove #2
    [6, 10, 59, 67],   // mid-south terraced orchard before moat
    [13, 17, 111, 116], // east moat terrace orchard #1
    [13, 17, 129, 134], // east moat terrace orchard #2
    [0, 3, 159, 172],  // inner plaza west terraced orchard
    [14, 17, 159, 168], // inner plaza east orchard
    [0, 4, 177, 185],  // pre-airstrip west orchard
    [13, 17, 177, 184], // pre-airstrip east orchard
    [0, 3, 196, 206],  // airstrip west orchard #1
    [14, 17, 205, 216], // airstrip east orchard #1
    [0, 3, 219, 231],  // airstrip west orchard #2
    [14, 17, 229, 241], // airstrip east orchard #2
    [0, 3, 243, 253],  // airstrip west orchard #3
  ];
  // Soft organic terrace/orchard contour test (rounds rigid rectangle corners so hill terraces look sculpted)
  const inOrganicRects = (rects, i, j, salt) => rects.some(([i0, i1, j0, j1]) => {
    if (i < i0 || i > i1 || j < j0 || j > j1) return false;
    const onCorner = (i === i0 || i === i1) && (j === j0 || j === j1);
    if (onCorner && hash(i, j, salt) < 0.72) return false;
    return true;
  });

  // Sunlit pale limestone terrace shelves (bright masses contrasting with dark olive groves & dark bunker roofs!)
  const TERRACES = [
    [0, 4, 12, 18],
    [13, 17, 12, 18],
    [4, 9, 32, 41],    // prominent sunlit terrace in boss & start arena!
    [0, 4, 34, 43],
    [14, 17, 32, 41],
    [13, 17, 119, 127],
    [13, 17, 138, 143],
    [0, 4, 150, 156],
    [13, 17, 150, 157],
    [0, 3, 209, 217],
    [14, 17, 192, 202],
    [14, 17, 218, 226],
    [0, 3, 233, 241],
    [14, 17, 244, 254],
  ];

  // Churned terracotta red-earth vehicle convoy tracks connecting zones
  function onRedEarthTrack(i, j) {
    // Winding north-south convoy road through the outer olive hill country (j=17..68)
    if (j >= 17 && j <= 68) {
      const cx = 8 + Math.round(1.6 * Math.sin((j - 17) * 0.12));
      if (Math.abs(i - cx) <= 1) return true;
      // Branch track west toward Hangar #1 (r44) and east toward bastion
      if (j >= 43 && j <= 45 && i >= 4 && i <= 10) return true;
    }
    // Embankment supply track north of Moat #2 (j=150..157)
    if (j >= 150 && j <= 157 && i >= 7 && i <= 10) return true;
    // Track across pre-airstrip hills (j=176..187)
    if (j >= 176 && j <= 187 && i >= 7 && i <= 10) return true;
    // East moat inland service track
    if (j >= 106 && j <= 143 && i === 12) return true;
    return false;
  }

  // Concrete hardstand pads (sunlit warm concrete around bases, hangars, moats, bridgeheads, parade ground)
  const HARDSTANDS = [
    [4, 13, -1, 8],    // opening parade hardstand
    [5, 12, 12, 17],   // outer gate hardstand
    [2, 6, 42, 47],    // Hangar #1 concrete apron (r44 col 5)
    [13, 16, 19, 30],  // outer east supply depot apron
    [13, 16, 43, 66],  // outer east battery & barracks concrete road
    [3, 14, 69, 75],   // Moat #1 south bridgehead apron
    [2, 15, 78, 84],   // Bastion Island #1 concrete pad
    [2, 15, 89, 95],   // Bastion Island #2 concrete pad
    [2, 15, 100, 105], // North moat embankment concrete quay
    [9, 11, 106, 145], // East moat harbor quay apron
    [5, 13, 147, 150], // Moat #2 north bridgehead
    [4, 13, 158, 175], // Grand inner base parade hardstand (Hangar #2 + Landship!)
    [0, 17, 262, 272], // Command Bastion & Girder Gantry deck
  ];

  return {
    kit: { index: 'assets/tiles/classic_s5/kit.json' },
    water: {
      material: DEEP,
      roles: rolesFromRamp(S), // Mediterranean canal dark saturated weave + teal shelf + crisp foam
      weave: 'A',
      coast: { reefT: 2, darkT: 0.56 }, // fortified moat canals: deep depth patches, no ocean coral reefs
      beach: { isSand: isLimestone, fill: E[6], wet: [E[4], E[5]] },
      hardEdgeTiles: /^(sea_quay|concrete|asphalt|grass_concrete|concrete_tarmac|bastion)/,
    },
    semantic: SEMANTIC,
    material(ctx) {
      const { i, j, k, wd } = ctx;
      // Fortified concrete quay walls, bridge abutments, horizontal parapet bands & girder gantry -> BASTION (no landmarks on them!)
      if (wd === 1) return BASTION;
      if (k === K_BRIDGE || k === K_GANTRY) return BASTION;
      if (j >= 261) return BASTION;
      if (j === 11 || j === 68 || (j >= 75 && j <= 79) || (j >= 89 && j <= 90) || j === 100 || (j >= 145 && j <= 149)) return BASTION;
      // Inner chevron airstrip (r189..261, centred symmetrically on vertices i=5..12 -> raster px 72..200)
      if (j >= 189 && j <= 261 && i >= 5 && i <= 12) return TARMAC;
      // Keep narrow airstrip flanks right next to runway (i=3, i=13) clear of oversized landmarks if wall/gantry
      if (k === K_WALL && (j >= 18 && j <= 68 && i >= 10 && i <= 12)) return BASTION;
      // Concrete hardstands & aprons (excluding terraced pockets)
      if (HARDSTANDS.some(([i0, i1, j0, j1]) => i >= i0 && i <= i1 && j >= j0 && j <= j1)) {
        if (j >= 159 && j <= 173 && (i <= 3 || i >= 14)) return DRYGRASS;
        return CONCRETE;
      }
      // Red-earth vehicle convoy tracks
      if (onRedEarthTrack(i, j)) return REDEARTH;
      // Regular-row olive grove orchard plots (broken by terraces & tracks!)
      if (inOrganicRects(ORCHARDS, i, j, 561)) return OLIVE;
      // Sunlit pale limestone terrace shelves
      if (inOrganicRects(TERRACES, i, j, 562)) return LIMESTONE;
      // Isolated single-cell east moat bunker stubs stay on dry grass (painted cleanly as pillboxes in landPass)
      if (k === K_WALL && (j >= 106 && j <= 144 && (j === 110 || j === 120 || j === 129 || j === 138))) return DRYGRASS;
      if (k === K_WALL) return BASTION;
      // Organic maquis scrub clumps scattered across open dry grass (restrained so tanks pop cleanly!)
      if (valueNoise(i, j, 3, 557) > 0.72 && hash(i, j, 558) < 0.55) return SCRUB;
      return DRYGRASS;
    },
    repair(a, b) {
      // Never cross water/land: water touches BASTION/CONCRETE (sea_quay) or LIMESTONE (sea_limestone)
      if (a === DEEP || b === DEEP) {
        if (a !== DEEP && a !== CONCRETE && a !== BASTION && a !== LIMESTONE) return BASTION;
        return undefined;
      }
      // BASTION & CONCRETE share concrete slab tiles; both can meet TARMAC directly
      if ((a === CONCRETE || a === BASTION) && (b === CONCRETE || b === BASTION || b === TARMAC)) return undefined;
      if (a === TARMAC && (b === CONCRETE || b === BASTION)) return undefined;
      if (a === DRYGRASS) return undefined;
      const prio = { [DRYGRASS]: 0, [SCRUB]: 1, [OLIVE]: 2, [LIMESTONE]: 3, [REDEARTH]: 4, [CONCRETE]: 5, [BASTION]: 5.5, [TARMAC]: 6 };
      if ((prio[a] ?? 0) <= (prio[b] ?? 0)) return DRYGRASS;
      return undefined;
    },
    bases: (kit) => ({
      [DEEP]: [['sea', new Uint8Array(256).fill(CODE.DEEP)]],
      [DRYGRASS]: [0, 1, 2, 3].map((v) => [`drygrass_v${v}`, kit.tile(`drygrass_v${v}`)]),
      [OLIVE]: [0, 1, 2].flatMap((r) => [0, 1, 2].map((c) => [`olive_macro_r${r}c${c}`, kit.tile(`olive_macro_r${r}c${c}`)])),
      [LIMESTONE]: [0, 1, 2, 3].map((v) => [`limestone_v${v}`, kit.tile(`limestone_v${v}`)]),
      [REDEARTH]: [0, 1, 2].map((v) => [`redearth_v${v}`, kit.tile(`redearth_v${v}`)]),
      [SCRUB]: [0, 1, 2].map((v) => [`scrub_v${v}`, kit.tile(`scrub_v${v}`)]),
      [CONCRETE]: [0, 1, 2].flatMap((v) => [0, 1, 2, 3].map((k) => [`concrete_v${v}_${k}`, concreteSlab(paving, v, (k & 2) !== 0, (k & 1) !== 0)])),
      [BASTION]: [0, 1, 2].flatMap((v) => [0, 1, 2, 3].map((k) => [`bastion_v${v}_${k}`, concreteSlab(paving, v, (k & 2) !== 0, (k & 1) !== 0)])),
      [TARMAC]: [['asphalt', asphalt(paving)]],
    }),
    transitions: [
      { lo: DEEP, up: CONCRETE, name: 'sea_quay', make: (m) => seaQuay(paving, m, CODE) },
      { lo: DEEP, up: BASTION, name: 'bastion_sea_quay', make: (m) => seaQuay(paving, m, CODE) },
      { lo: DEEP, up: LIMESTONE, name: 'sea_limestone', make: (m, kit) => kit.wang('sea_limestone', m) },
      { lo: DRYGRASS, up: OLIVE, name: 'grass_olive', make: (m, kit) => kit.wang('grass_olive', m) },
      { lo: DRYGRASS, up: LIMESTONE, name: 'grass_limestone', make: (m, kit) => kit.wang('grass_limestone', m) },
      { lo: DRYGRASS, up: REDEARTH, name: 'grass_redearth', make: (m, kit) => kit.wang('grass_redearth', m) },
      { lo: DRYGRASS, up: SCRUB, name: 'grass_scrub', make: (m, kit) => kit.wang('grass_scrub', m) },
      { lo: DRYGRASS, up: CONCRETE, name: 'grass_concrete', make: (m, kit) => grassConcrete(paving, m, grassTile(kit), grassShadow) },
      { lo: DRYGRASS, up: BASTION, name: 'bastion_grass_concrete', make: (m, kit) => grassConcrete(paving, m, grassTile(kit), grassShadow) },
      { lo: DRYGRASS, up: TARMAC, name: 'grass_tarmac', make: (m, kit) => grassTarmac(paving, m, grassTile(kit)) },
      { lo: CONCRETE, up: TARMAC, name: 'concrete_tarmac', make: (m) => concreteTarmac(paving, m) },
      { lo: BASTION, up: TARMAC, name: 'bastion_concrete_tarmac', make: (m) => concreteTarmac(paving, m) },
      { lo: CONCRETE, up: BASTION, name: 'bastion_join', make: () => concreteSlab(paving, 0, false, false) },
    ],
    composeTile({ nw, ne, sw, se }, kit) {
      const c = [nw, ne, sw, se].map((m) => (m === BASTION ? CONCRETE : m));
      const uniqM = new Set(c);
      if (uniqM.size === 1 && uniqM.has(CONCRETE)) return concreteSlab(paving, 0, false, false);
      if (uniqM.size === 2 && uniqM.has(DEEP) && uniqM.has(CONCRETE)) {
        const bits = c.reduce((b, m, idx) => b | (m === CONCRETE ? 1 << idx : 0), 0);
        return seaQuay(paving, bits, CODE);
      }
      if (uniqM.size === 2 && uniqM.has(DRYGRASS) && uniqM.has(CONCRETE)) {
        const bits = c.reduce((b, m, idx) => b | (m === CONCRETE ? 1 << idx : 0), 0);
        return grassConcrete(paving, bits, grassTile(kit), grassShadow);
      }
      if (uniqM.size === 2 && uniqM.has(CONCRETE) && uniqM.has(TARMAC)) {
        const bits = c.reduce((b, m, idx) => b | (m === TARMAC ? 1 << idx : 0), 0);
        return concreteTarmac(paving, bits);
      }
      if (!c.every((m) => m === DRYGRASS || m === CONCRETE || m === TARMAC)) return null;
      const bits = (pred) => c.reduce((b, m, idx) => b | (pred(m) ? 1 << idx : 0), 0);
      const t = concreteTarmac(paving, bits((m) => m === TARMAC));
      const cut = grassConcrete(paving, bits((m) => m !== DRYGRASS), grassTile(kit), grassShadow);
      for (let p = 0; p < 256; p++) if (drygrassCodes.has(cut[p])) t[p] = cut[p];
      return t;
    },
    pickBase(m, ids, i, j) {
      if (m === OLIVE) {
        const r = ((2 - (j % 3)) + 3) % 3;
        const c = ((i % 3) + 3) % 3;
        return ids[r * 3 + c];
      }
      if (m === DRYGRASS) {
        const h = hash(i, j, 541);
        return ids[h < 0.45 ? 0 : h < 0.78 ? 1 : h < 0.92 ? 2 : 3];
      }
      if (m === CONCRETE || m === BASTION) {
        const stain = hash(i, j, 544) < 0.72 ? 0 : 1 + Math.floor(hash(i, j, 545) * 2);
        return ids[stain * 4 + ((i & 1) === 0 ? 2 : 0) + ((j & 1) === 1 ? 1 : 0)];
      }
      return ids[Math.floor(hash(i, j, 540 + m) * ids.length)];
    },
    landPass(r, W, H, { landmarks, sea }) {
      return paintMilitaryComplex(r, W, H, { P, sem, landmarks, spawns, isWaterCode: sea.isSeaCode });
    },
    landmarks: {
      pack: 'assets/sprites/classic_s5-landmarks',
      spritePrefix: 'v8p_lm_s5_',
      window: 340,
      start: 56,
      clear: [24, 28],
      // Frame landmarks off the dead-centre flame lane & bridge roadway, and cleanly onto airstrip flanks
      xScore: (cx, type, w0) => {
        if (w0 >= 2950) return Math.abs(cx - (cx < 135 ? 32 : 238)) * 0.3;
        if (w0 < 400) return Math.abs(cx - 185) * 0.25;
        if (w0 >= 1000 && w0 <= 1800) return Math.abs(cx - 56) * 0.35;
        return 0.1 * Math.abs(cx - 135);
      },
      rules: {
        hq_villa: { on: [DRYGRASS, LIMESTONE, CONCRETE], y: [56, 2900] },
        water_tank: { on: [DRYGRASS, LIMESTONE, CONCRETE, REDEARTH] },
        camo_dump: { on: [DRYGRASS, REDEARTH, SCRUB, LIMESTONE] },
        motor_pool: { on: [CONCRETE, LIMESTONE, DRYGRASS], y: [56, 2900] },
        farmhouse: { on: [DRYGRASS, LIMESTONE, SCRUB, REDEARTH], y: [56, 2900] },
        obs_tower: { on: [DRYGRASS, LIMESTONE, CONCRETE, SCRUB] },
        hospital_tents: { on: [DRYGRASS, LIMESTONE, CONCRETE] },
        helipad: { on: [CONCRETE, LIMESTONE, DRYGRASS] },
      },
      spawns: SPAWNS_SPEC,
    },
  };
}
