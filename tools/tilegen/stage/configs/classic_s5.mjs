// Classic Stage 5 (OLIVE MILITARY COMPLEX, wave 8 task q6): dry Mediterranean hill country turned into a vast army base.
// Irregular organic silver-green olive groves (3 varied 48x48 PixelLab macro blocks + terraces & missing-tree clearings),
// sun-bleached straw meadow with sparse tufts & red-earth scuffs, pale limestone terraces with dry-stone walls,
// churned terracotta red-earth tracks, dark saturated woven moat canals, E-W cross features every ~1.5 screens,
// strong dark masses per screen, and a heavily detailed weathered airstrip with expansion joints, patches, tyre marks,
// runway numbers (05/23), parked-aircraft stains, taxiway crossings, burnt-out hangar row & solid depot roof blocks.
// Regenerates byte-identical assets: `node tools/tilegen/stage/build.mjs classic_s5 --check`.
import { fileURLToPath } from 'node:url';
import { dirname, join, resolve } from 'node:path';
import { asphalt, concreteSlab, grassConcrete, grassTarmac, quadUpper, seaQuay, T } from '../coded.mjs';
import { hash, readSemanticGrid, valueNoise } from '../lattice.mjs';
import { loadNb3BiomeTiles32, loadNb3BiomeTiles48, pickNb3Base32, pickNb3Base48 } from '../nb3_classic_biomes_build.mjs';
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
  const O = P.ramps.olive;  // 0..4 olive canopy, 5..8 sun-bleached straw dry grass
  const E = P.ramps.earth;  // 0..3 red earth, 4..7 limestone, 8..11 sandbag/paint
  const B = P.ramps.base;   // 0..3 dark roof, 4..6 asphalt/joint, 7..8 warm concrete, 9..10 camo

  const sem = readSemanticGrid(join(ROOT, 'src/content/classic/classicTilemaps.ts'), stage);
  const spawns = readGroundSpawns(ROOT, SPAWNS_SPEC);

  const paving = {
    slab: B[7],       // sunlit warm concrete hardstand slab (#c4ba98)
    joint: B[6],      // weathered concrete panel joint (#68706a)
    asphalt: B[5],    // weathered charcoal-slate airstrip asphalt (#334150)
    patch: B[4],      // dark asphalt repair patch (#202a36)
    paint: E[11],     // crisp off-white parade/runway paint (#ece4c8)
    shoulder: B[4],   // dark asphalt kerb gutter
    kerbLit: E[7],    // bright sunlit limestone NW kerb (#e0d4ac)
    kerbDark: B[6],   // shaded SE kerb (#68706a)
    lip: E[7],        // sunlit NW quay coping
    face: B[6],       // shaded concrete quay wall face
    wall: K,          // crisp black quay foot
  };

  const grassShadow = (c) => (c === O[8] ? O[6] : c === O[7] ? O[5] : c === O[6] ? O[1] : O[0]);
  const grassTile = (kit) => kit.tile('drygrass_v0');
  const drygrassCodes = new Set([O[5], O[6], O[7], O[8]]);
  const isLimestone = (c) => c >= E[4] && c <= E[7];

  // NB3 seamless classic textures: 48x48 pine/olive canopy + 32x32 alpine airfield turf & weathered tarmac (RAM <= 1950!)
  const nb3Olive = loadNb3BiomeTiles48(ROOT, 'nb3_classic_pine_canopy.png', [O[0], O[1], O[2], O[3], O[4]], { prefix: 'nb3_s5_olive', toneMap: [0, 1, 2, 3, 4] });
  const nb3DryGrass = loadNb3BiomeTiles32(ROOT, 'nb3_classic_alpine_grass.png', [O[5], O[6], O[7], O[8]], { prefix: 'nb3_s5_drygrass', toneMap: [1, 2, 3] });
  const nb3Scrub = loadNb3BiomeTiles32(ROOT, 'nb3_classic_alpine_grass.png', [O[1], O[2], O[5], O[6]], { prefix: 'nb3_s5_scrub', toneMap: [0, 1, 2, 3] });
  const nb3Tarmac = loadNb3BiomeTiles32(ROOT, 'nb3_classic_urban_slate.png', [B[4], B[5]], { prefix: 'nb3_s5_tarmac', toneMap: [0, 1, 1, 1, 1] });

  // Organic irregular olive grove zones & wooded gullies (vertex rectangles [i0, i1, j0, j1] warped & broken with gaps!)
  const ORCHARDS = [
    [0, 3, 1, 8],       // south-west entrance grove
    [14, 17, 1, 7],     // south-east entrance grove
    [0, 4, 20, 31],     // outer west hillside olive grove #1 (broken by terrace & missing trees)
    [0, 17, 36, 40],    // E-W WOODED GULLY #1 (cross feature at ~1.6 screens! broken by convoy bridge at i=7..10)
    [0, 3, 49, 58],     // outer west hillside olive grove #2
    [5, 10, 59, 67],    // mid-south shaded grove before moat
    [13, 17, 111, 116], // east moat terrace grove #1 (organically notched west edge!)
    [12, 17, 126, 134], // east moat wooded gully / grove #2 (dark mass on east flank!)
    [0, 3, 159, 172],   // inner plaza west terraced grove
    [14, 17, 159, 168], // inner plaza east grove
    [0, 4, 178, 186],   // pre-airstrip west shaded grove
    [13, 17, 178, 185], // pre-airstrip east shaded grove
    [0, 3, 193, 201],   // south-west runway flank grove
    [14, 17, 202, 211], // east runway flank grove #1
    [0, 3, 219, 231],   // west runway flank grove #2 (shaded gully!)
    [14, 17, 224, 236], // east runway flank grove #2
    [0, 3, 250, 258],   // upper-west runway grove
  ];

  // Organic contour test: rounds corners + injects irregular hillside wobble & missing-tree indentations
  const inOrganicGrove = (i, j) => {
    // Keep convoy road crossing & light tank paths clear of trees!
    if (j >= 35 && j <= 41 && i >= 7 && i <= 11) return false;
    // Sculpt curved indentations along straight vertical grove flanks in `mid` (r113..114) and `late` (r206..207)
    if (i === 13 && (j === 113 || j === 114)) return false;
    if (i === 14 && (j === 206 || j === 207)) return false;
    if (i === 4 && (j === 25 || j === 26)) return false;
    return ORCHARDS.some(([i0, i1, j0, j1], idx) => {
      if (i < i0 || i > i1 || j < j0 || j > j1) return false;
      const onCorner = (i === i0 || i === i1) && (j === j0 || j === j1);
      if (onCorner && hash(i, j, 611 + idx) < 0.78) return false;
      // Carve occasional edge notches so groves never look like rectangular stamps
      const onEdge = i === i0 || i === i1 || j === j0 || j === j1;
      if (onEdge && i > 0 && i < 17 && hash(i, j, 619 + idx) < 0.24) return false;
      return true;
    });
  };

  // Sunlit pale limestone terrace shelves (bright warm masses + lighter ground under ground-unit spawn paths!)
  const TERRACES = [
    [0, 4, 12, 18],
    [13, 17, 12, 18],
    [3, 9, 26, 33],     // sunlit limestone terrace under r28 light-tank path + boss arena!
    [0, 4, 41, 46],     // north lip of E-W wooded gully #1
    [14, 17, 31, 35],
    [13, 17, 118, 125],
    [13, 17, 136, 143],
    [0, 5, 150, 157],
    [13, 17, 150, 157],
    [14, 17, 191, 200], // warm pale terrace under r192 east light-tank entry
    [0, 3, 232, 237],
    [14, 17, 217, 223],
    [14, 17, 245, 257], // warm pale terrace under r255 east light-tank entry
  ];
  const inOrganicRects = (rects, i, j, salt) => rects.some(([i0, i1, j0, j1]) => {
    if (i < i0 || i > i1 || j < j0 || j > j1) return false;
    const onCorner = (i === i0 || i === i1) && (j === j0 || j === j1);
    if (onCorner && hash(i, j, salt) < 0.72) return false;
    return true;
  });

  // Churned terracotta red-earth vehicle convoy tracks connecting zones (winding, never rigid vertical strips)
  function onRedEarthTrack(i, j) {
    if (j >= 17 && j <= 68) {
      const cx = 8 + Math.round(1.8 * Math.sin((j - 17) * 0.13));
      if (Math.abs(i - cx) <= 1) return true;
      // Branch track west toward Hangar #1 (r44) and east toward bastion
      if (j >= 43 && j <= 45 && i >= 4 && i <= 11) return true;
    }
    if (j >= 150 && j <= 157 && i >= 7 && i <= 10) return true;
    if (j >= 176 && j <= 187 && i >= 7 && i <= 10) return true;
    if (j >= 106 && j <= 143 && i === 12) return true;
    return false;
  }

  // Sunlit warm concrete hardstand pads, tactical roads under tank paths, and E-W cross-aprons!
  const HARDSTANDS = [
    [4, 13, -1, 8],     // opening parade hardstand
    [5, 12, 12, 17],    // outer gate hardstand
    [2, 7, 42, 47],     // Hangar #1 concrete apron (r44 col 5)
    [13, 16, 19, 30],   // outer east supply depot apron
    [13, 16, 43, 66],   // outer east battery & barracks concrete road
    [3, 14, 62, 66],    // sunlit staging road under r64 light-tank path!
    [3, 14, 69, 75],    // Moat #1 south bridgehead apron
    [2, 15, 78, 84],    // Bastion Island #1 concrete pad
    [2, 15, 89, 95],    // Bastion Island #2 concrete pad
    [2, 15, 100, 105],  // North moat embankment concrete quay
    [9, 11, 106, 145],  // East moat harbor quay apron
    [4, 13, 147, 156],  // Moat #2 north bridgehead + r154 light-tank staging pad!
    [4, 13, 158, 175],  // Grand inner base parade hardstand (Hangar #2 + Landship)
    [0, 17, 174, 177],  // E-W CROSS-ROAD & shadowed barracks terrace between parade ground and airstrip!
    [0, 4, 202, 217],   // West runway burnt-out hangar apron & taxiway turnout #1
    [13, 17, 212, 216], // East runway taxiway apron #1
    [0, 4, 238, 249],   // West runway fuel-farm / taxiway apron #2
    [13, 17, 238, 244], // East runway taxiway apron #2
    [0, 17, 262, 272],  // Command Bastion & solid Depot Roof block deck
  ];

  return {
    kit: { index: 'assets/tiles/classic_s5/kit.json' },
    water: {
      material: DEEP,
      roles: rolesFromRamp(S),
      weave: 'nb3_ocean',
      coast: { reefT: 2, darkT: 0.56 },
      beach: { isSand: isLimestone, fill: E[6], wet: [E[4], E[5]] },
      hardEdgeTiles: /^(sea_quay|concrete|asphalt|grass_concrete|concrete_tarmac|bastion)/,
    },
    semantic: SEMANTIC,
    material(ctx) {
      const { i, j, k, wd } = ctx;
      // Fortified concrete quay walls, bridge abutments, horizontal parapet bands & command deck -> BASTION (no landmarks on them!)
      if (wd === 1) return BASTION;
      if (k === K_BRIDGE || k === K_GANTRY) return BASTION;
      if (j >= 261) return BASTION;
      if (j === 11 || j === 68 || (j >= 75 && j <= 79) || (j >= 89 && j <= 90) || j === 100 || (j >= 145 && j <= 149)) return BASTION;
      // Inner weathered airstrip (r189..261, i=5..12) + TWO full-width E-W Taxiway Crossings (j=213..215 & j=239..241 spanning i=0..17!)
      if (j >= 189 && j <= 261 && i >= 5 && i <= 12) return TARMAC;
      if (((j >= 213 && j <= 215) || (j >= 239 && j <= 241)) && i >= 0 && i <= 17) return TARMAC;
      // Keep narrow bastion flank clear of oversized landmarks
      if (k === K_WALL && (j >= 18 && j <= 68 && i >= 10 && i <= 12)) return BASTION;
      // Concrete hardstands & operational aprons
      if (HARDSTANDS.some(([i0, i1, j0, j1]) => i >= i0 && i <= i1 && j >= j0 && j <= j1)) {
        if (j >= 159 && j <= 173 && (i <= 3 || i >= 14)) return DRYGRASS;
        return CONCRETE;
      }
      // Red-earth vehicle convoy tracks (broken cleanly across E-W gully by stone causeway)
      if (onRedEarthTrack(i, j)) return REDEARTH;
      // Irregular organic olive groves & E-W wooded gullies
      if (inOrganicGrove(i, j)) return OLIVE;
      // Sunlit pale limestone terrace shelves
      if (inOrganicRects(TERRACES, i, j, 562)) return LIMESTONE;
      // Keep isolated wall stubs on dry grass (no tiny square turret-like casemate boxes!)
      if (k === K_WALL && j >= 106 && j <= 144) return DRYGRASS;
      if (k === K_WALL && j >= 190 && j <= 258 && i <= 4) return DRYGRASS;
      if (k === K_WALL) return BASTION;
      // Restrained Mediterranean maquis scrub clumps on open straw meadow
      if (valueNoise(i, j, 3, 557) > 0.74 && hash(i, j, 558) < 0.45) return SCRUB;
      return DRYGRASS;
    },
    repair(a, b) {
      if (a === DEEP || b === DEEP) {
        if (a !== DEEP && a !== CONCRETE && a !== BASTION && a !== LIMESTONE) return BASTION;
        return undefined;
      }
      if ((a === CONCRETE || a === BASTION) && (b === CONCRETE || b === BASTION || b === TARMAC)) return undefined;
      if (a === TARMAC && (b === CONCRETE || b === BASTION)) return undefined;
      if (a === DRYGRASS) return undefined;
      const prio = { [DRYGRASS]: 0, [SCRUB]: 1, [OLIVE]: 2, [LIMESTONE]: 3, [REDEARTH]: 4, [CONCRETE]: 5, [BASTION]: 5.5, [TARMAC]: 6 };
      if ((prio[a] ?? 0) <= (prio[b] ?? 0)) return DRYGRASS;
      return undefined;
    },
    bases: (kit) => ({
      [DEEP]: [['sea', new Uint8Array(256).fill(CODE.DEEP)]],
      [DRYGRASS]: nb3DryGrass.tiles,
      [OLIVE]: nb3Olive.tiles,
      [LIMESTONE]: [0, 1, 2, 3].map((v) => [`limestone_v${v}`, kit.tile(`limestone_v${v}`)]),
      [REDEARTH]: [0, 1, 2].map((v) => [`redearth_v${v}`, kit.tile(`redearth_v${v}`)]),
      [SCRUB]: nb3Scrub.tiles,
      [CONCRETE]: [0, 1, 2].flatMap((v) => [0, 1, 2, 3].map((k) => [`concrete_v${v}_${k}`, concreteSlab(paving, v, (k & 2) !== 0, (k & 1) !== 0)])),
      [BASTION]: [0, 1, 2].flatMap((v) => [0, 1, 2, 3].map((k) => [`bastion_v${v}_${k}`, concreteSlab(paving, v, (k & 2) !== 0, (k & 1) !== 0)])),
      [TARMAC]: nb3Tarmac.tiles,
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
      if (m === OLIVE) return pickNb3Base48(ids, i, j);
      if (m === DRYGRASS || m === SCRUB || m === TARMAC) return pickNb3Base32(ids, i, j);
      if (m === CONCRETE || m === BASTION) {
        const stain = hash(i, j, 544) < 0.68 ? 0 : 1 + Math.floor(hash(i, j, 545) * 2);
        return ids[stain * 4 + ((i & 1) === 0 ? 2 : 0) + ((j & 1) === 1 ? 1 : 0)];
      }
      return ids[Math.floor(hash(i, j, 540 + m) * ids.length)];
    },
    landPass(r, W, H, { landmarks, sea }) {
      const stats = paintMilitaryComplex(r, W, H, { P, sem, landmarks, spawns, isWaterCode: sea.isSeaCode });
      // Subtle 32x32 NB3 weathered slate asphalt grain on bare interior runway tarmac (B[5]) without touching markings/joints
      const snap = r.slice();
      for (let R = 1; R < H - 1; R++) {
        for (let x = 1; x < W - 1; x++) {
          const p = R * W + x;
          if (snap[p] === B[5] && snap[p - 1] === B[5] && snap[p + 1] === B[5] && snap[p - W] === B[5] && snap[p + W] === B[5]) {
            r[p] = nb3Tarmac.sampleRaster(x, R);
          }
        }
      }
      return stats;
    },
    landmarks: {
      pack: 'assets/sprites/classic_s5-landmarks',
      spritePrefix: 'v8p_lm_s5_',
      window: 340,
      start: 56,
      clear: [24, 28],
      // Keep landmarks off the dead-centre flame lane, bridge roadway, and west runway burnt-hangar bay (r202..211 = wy 3230..3380)!
      xScore: (cx, type, w0) => {
        if (w0 >= 3120 && w0 <= 3460) return Math.abs(cx - 236) * 0.4;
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
