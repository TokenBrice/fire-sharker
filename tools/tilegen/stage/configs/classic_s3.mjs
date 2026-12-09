// Classic Stage 3 (TROPICAL ARCHIPELAGO), task w3: about 80% open water (203 of 272 rows), a start beach, two jungle
// islands with inland pools, then the long boss run. Kit (k3): assets/tiles/classic_s3/kit.{png,json} (PixelLab sand,
// jungle macro block, rock, Wang sets lagoon_sand / sand_jungle / sand_rock, coded gun-platform tiles); landmark pack
// assets/sprites/classic_s3-landmarks. The water is the pipeline's woven sea with the lagoon layers (seaLagoon.mjs):
// jade lagoon shelves round every beach and semantic shallow, authored open-water shoals under the sea set-pieces and in
// every long gap, coral reefs and sandbars inside them, drop-off lips and shadows, trench patches.
// Build: `node tools/tilegen/stage/build.mjs classic_s3 [--preview <dir>] [--check]`.
import { readGroundSpawns } from '../landmarks.mjs';
import { hash, valueNoise } from '../lattice.mjs';
import { CODE } from '../sea.mjs';
import { lagoonLayers, lagoonRolesFromRamp } from '../seaLagoon.mjs';
import { reripple } from '../ripples.mjs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const stage = 'classic_s3';
export const palette = { file: 'assets/palettes/classic_s3.json', order: ['sea', 'vegetation', 'ground'] };

/** Lattice materials (ids = index; written to the map's `lattice`). */
export const materials = ['SEA', 'SAND', 'JUNGLE', 'ROCK'];
const [SEA, SAND, JUNGLE, ROCK] = materials.map((_, i) => i);

// Semantic kinds of this stage: 0/1 water (1 = shallow, drawn as lagoon), 2 coast sand, 4 forest (jungle).
const K_SAND = 2;
const K_FOREST = 4;

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const SPAWNS = { file: 'src/content/classic/classicStages1to5.ts', from: 'const S3_EVENTS', to: 'export const CLASSIC_STAGE_3' };
/** Emplacements (coastal battery, AA turret) stand on a coded concrete gun platform (2 x 2 tiles) in a sand clearing. */
const PADS = readGroundSpawns(ROOT, SPAWNS)
  .filter((s) => /coastal_battery|aa_turret/.test(s.id))
  .map((s) => ({ i0: Math.round((s.x + 1) / 16) - 1, j0: Math.round((s.y - 8) / 16) - 1 }));

export function define({ P }) {
  const { K } = P;
  const S = P.ramps.sea, V = P.ramps.vegetation, G = P.ramps.ground;
  // ground ramp: S0 wet line, S1 wet sand, S2-S4 cream beach; K0-K3 rock; C0-C2 concrete; W0-W2 planks
  const isSand = (c) => c === K || (c >= G[0] && c <= G[4]);
  const padAt = (i, j) => PADS.find((q) => i >= q.i0 && i <= q.i0 + 1 && j >= q.j0 && j <= q.j0 + 1);
  // the pad's 2 x 2 tiles need sand on all 9 corners; the jungle may close in right round it (Wang rim)
  const clearAt = (i, j) => PADS.some((q) => i >= q.i0 && i <= q.i0 + 2 && j >= q.j0 && j <= q.j0 + 2);
  const mod = (a, n) => ((a % n) + n) % n;

  return {
    water: {
      material: SEA,
      roles: lagoonRolesFromRamp(S), // SH, D0-D5 cobalt-teal weave, L0-L4 lagoon, R0-R3 reef, B0-B1 sandbar, F0-F1 foam
      weave: 'A',
      // f3 + p3 (#19): open-sea shoals use soft jade lip; varied seeded silhouettes; boss arena corridors (both the
      // final 360 px arena wy 3960..4352 and direct boss-start wy 410..770) are cleared of protruding shoals/islands
      // across the Dreadnought hull sweep (semantic rows 22..48 & 247..271 are 100% water).
      layers: lagoonLayers({
        // w11-f2: soften Worley crackle net on open-water shoals and enrich coral heads so shoals read as turquoise
        // reef shelves rather than flat teal crackle.
        ripple: { keep: 0.16, dashRate: 0.56 },
        reef: { lobeRate: 0.85, rMin: 2.0, rMax: 4.8 },
        open: {
          lipLit: 'R2',
          lipFar: 44,
          reefT: 0.34,
          barT: 0.62,
          variedShapes: true,
          clearBands: [
            { y0: 410, y1: 740, x0: 36, x1: 248 },
            { y0: 3960, y1: 4360, x0: 34, x1: 238 },
          ],
        },
        bar: { rimLit: 'B1' },
        coast: { edgePoolMax: 1200 },
      }),
      beach: { isSand, fill: G[3], wet: [G[0], G[1]] },
      glint: ['D4', 'D5', 'F1'],
    },
    semantic: {
      classOf: (k) => (k === K_FOREST ? K_FOREST : K_SAND),
      defaultClass: K_SAND,
    },
    /** Land vertex material: beach belt, jungle masses (semantic forest plus big noise masses inland), rock outcrops. */
    material(ctx) {
      const { i, j, k, wd } = ctx;
      if (wd === 1) return SAND;
      if (clearAt(i, j)) return SAND;
      if (k === K_FOREST) return valueNoise(i, j, 4, 13) < 0.16 && wd >= 3 ? SAND : JUNGLE; // a few glades
      if (wd === 2) return valueNoise(i, j, 3, 4) > 0.45 ? JUNGLE : hash(i, j, 9) < 0.07 ? ROCK : SAND;
      // inland: dark jungle masses (structures and tanks read light-on-dark on them), a few sandy clearings
      return valueNoise(i, j, 3, 4) < 0.2 ? SAND : JUNGLE;
    },
    repair(a, b) {
      if (a === JUNGLE || a === ROCK) return SAND; // jungle / rock never meet water or each other: the beach goes between
      return undefined;
    },
    bases: (kit) => ({
      [SEA]: [['sea', new Uint8Array(256).fill(CODE.DEEP)]],
      [SAND]: ['sand_v0', 'sand_v1', 'sand_v2', 'sand_scrub_v0', 'sand_scrub_v1'].map((id) => [id, kit.tile(id)]),
      // the jungle is one seamless 48 px macro block: base ids in row-major macro order (r0c0 .. r2c2)
      [JUNGLE]: [0, 1, 2].flatMap((r) => [0, 1, 2].map((c) => [`jungle_macro_r${r}c${c}`, kit.tile(`jungle_macro_r${r}c${c}`)])),
      [ROCK]: [['rock_v0', kit.tile('rock_v0')]],
    }),
    extras: (kit) => ['gun_platform_slab_v0', 'gun_platform_edge_nw_v1', 'gun_platform_edge_se_v2', 'gun_platform_ring_v3'].map((id) => [id, kit.tile(id)]),
    transitions: [
      { lo: SEA, up: SAND, name: 'lagoon_sand', make: (m, kit) => kit.wang('lagoon_sand', m) },
      { lo: SAND, up: JUNGLE, name: 'sand_jungle', make: (m, kit) => kit.wang('sand_jungle', m) },
      { lo: SAND, up: ROCK, name: 'sand_rock', make: (m, kit) => kit.wang('sand_rock', m) },
    ],
    pickBase(m, ids, i, j) {
      // macro rows run down the screen (tile row j grows north), columns east
      if (m === JUNGLE) return ids[mod(-j, 3) * 3 + mod(i, 3)];
      if (m === SAND) return ids[hash(i, j, 41) < 0.12 ? 3 + Math.floor(hash(i, j, 42) * 2) : Math.floor(hash(i, j, 43) * 3)];
      return ids[Math.floor(hash(i, j, 40 + m) * ids.length)];
    },
    /** Gun platforms under the emplacements: NW edge, ring / slab, SE edge (the pad's own lit and shadow sides). */
    tileAt(i, j, m, id, named) {
      if (m !== SAND) return id;
      const q = padAt(i, j);
      if (!q) return id;
      const top = j === q.j0 + 1, left = i === q.i0;
      return named(top ? (left ? 'gun_platform_edge_nw_v1' : 'gun_platform_ring_v3') : left ? 'gun_platform_slab_v0' : 'gun_platform_edge_se_v2');
    },
    /**
     * f3: the beach body is one flat cream (k3 kit sand tiles hold 0-4 flecks): sparse warm ripple dashes from a 64 px
     * pattern on plain sand tiles (four sand corners), broad calm flats between rippled drifts.
     */
    landPass(r, W, Hr, { mats }) {
      const sandTile = (ti, tj) => [mats.get(ti, tj - 1), mats.get(ti + 1, tj - 1), mats.get(ti, tj), mats.get(ti + 1, tj)].every((m) => m === SAND);
      const ripples = reripple(r, W, Hr, { isBase: sandTile, body: G[4], lit: G[4], dark: G[3], codes: new Set([G[2], G[3], G[4]]), salt: 191, levels: [0, 1, 1, 2], drift: 0.5 });
      // p3: soften the lone 1-cell start sandbar (row 10 col 10, wy 160..175) to a low wet sandbar spit instead of a bright fried egg
      for (let Rr = 154; Rr <= 192 && Rr < Hr; Rr++) for (let x = 122; x <= 162 && x < W; x++) {
        const p = Rr * W + x;
        if (r[p] === G[4]) r[p] = G[2];
        else if (r[p] === G[3]) r[p] = G[1];
      }
      // w11-f2: sculpt lush 48-px-periodic tropical canopy clusters (lit NW crowns V5/V6, emerald mid V3/V4, deep dark
      // inter-crown gaps V0/V1) over jungle interiors so islands read unmistakably as rich tropical jungle.
      const isVeg = (c) => c >= V[0] && c <= V[6];
      const vegMask = new Uint8Array(W * Hr);
      for (let p = 0; p < W * Hr; p++) if (isVeg(r[p])) vegMask[p] = 1;
      const cell = 12;
      const period = 48;
      const nCells = period / cell; // 4x4 periodic crown grid (matches 48 px macro tile -> tight dedupe!)
      let canopy = 0;
      const out = r.slice();
      for (let Rr = 1; Rr < Hr - 1; Rr++) for (let x = 1; x < W - 1; x++) {
        const p = Rr * W + x;
        if (!vegMask[p]) continue;
        // Preserve outermost 1-px PixelLab beach transition contour
        if (!vegMask[p - 1] || !vegMask[p + 1] || !vegMask[p - W] || !vegMask[p + W]) continue;
        const px = mod(x, period), py = mod(Hr - 1 - Rr, period);
        const ci = Math.floor(px / cell), cj = Math.floor(py / cell);
        let bestQ = 1e9, secondQ = 1e9, bdx = 0, bdy = 0, br = 5;
        for (let oj = -1; oj <= 1; oj++) for (let oi = -1; oi <= 1; oi++) {
          const gi = ci + oi, gj = cj + oj;
          const wi = mod(gi, nCells), wj = mod(gj, nCells);
          if (hash(wi, wj, 341) < 0.14) continue; // natural dark canopy gap
          const cr = 4.6 + hash(wi, wj, 342) * 3.1;
          const cx = gi * cell + 2.5 + hash(wi, wj, 343) * (cell - 5);
          const cy = gj * cell + 2.5 + hash(wi, wj, 344) * (cell - 5);
          const dx = px + 0.5 - cx, dy = py + 0.5 - cy;
          const ang = Math.atan2(dy, dx);
          // 5-lobed frond/crown scalloping so crowns read as leafy foliage, not smooth balls
          const rr = cr * (0.90 + 0.14 * Math.sin(ang * 5 + hash(wi, wj, 345) * 6.28));
          const q = Math.hypot(dx, dy) - rr;
          if (q < bestQ) { secondQ = bestQ; bestQ = q; bdx = dx; bdy = dy; br = rr; }
          else if (q < secondQ) secondQ = q;
        }
        let col;
        if (bestQ < 0) {
          // Crease between adjacent crowns -> deep shadow
          if (secondQ < 0.6 && Math.abs(bestQ - secondQ) < 1.0) {
            col = V[0];
          } else {
            // Directional top-left sunlight (dx < 0, dy < 0 faces NW key light)
            const lit = -(bdx + bdy) / (br * 1.414);
            const depth = -bestQ / br;
            if (lit > 0.42 && depth > 0.25) col = V[6];
            else if (lit > 0.12 && depth > 0.12) col = V[5];
            else if (lit > -0.18) col = V[4];
            else if (lit > -0.45) col = V[3];
            else col = bestQ > -1.3 ? V[1] : V[2];
          }
        } else if (bestQ < 2.1 && bdx + bdy > 0) {
          // Cast shadow on SE side of crown into canopy floor
          col = V[0];
        } else {
          // Deep shaded jungle undergrowth gap
          col = bestQ > 3.2 ? V[0] : V[1];
        }
        out[p] = col;
        canopy++;
      }
      r.set(out);
      return { ripples, canopy };
    },
    landmarks: {
      pack: 'assets/sprites/classic_s3-landmarks',
      spritePrefix: 'v8p_lm_s3_',
      window: 400,
      start: 60,
      // p3 (#19): keep the Dreadnought boss corridors clear of above-water landmarks (direct-boss wy 390..745 & final 360 px wy 3940..4360)
      avoidBands: [
        { y0: 390, y1: 745 },
        { y0: 3940, y1: 4360 },
      ],
      /** Per type: materials the opaque body may stand on; sea pieces sit wholly on open water (a shoal is laid under them). */
      rules: {
        lighthouse_rock: { on: [SEA], sea: true, seaClear: 18, y: [0, 500] }, // p3 R2: iconic start lighthouse appears ONCE (never repeats)
        coral_arch_islet: { on: [SEA], sea: true, seaClear: 18, y: [740, 1200] },
        watchtower_cay: { on: [SEA], sea: true, seaClear: 18, y: [900, 1400] },
        atoll_palms: { on: [SEA], sea: true, seaClear: 18, y: [1250, 1750] },
        beached_wreck: { on: [SEA], sea: true, seaClear: 18, y: [1650, 2100] }, // p3 R2: replaces repeated mid lighthouse
        sea_fort_ruin: { on: [SEA], sea: true, seaClear: 22, y: [3300, 3650] }, // p3 R2: upgraded rubble + 3 px shadow visible at late
        rock_stacks: { on: [SEA], sea: true, seaClear: 18, y: [3680, 3960] },
        jetty: { on: [SEA, SAND], landRows: 'bottom', y: [2860, 3160] },
        stilt_huts: { on: [SEA, SAND], landRows: 'centre' },
        fishing_boats: { on: [SEA, SAND], landRows: 'centre' },
        palms_a: { on: [SAND, JUNGLE] },
        palms_b: { on: [SAND, JUNGLE] },
        radio_mast: { on: [SAND] },
      },
      /** Sea pieces keep to the sides of the field (the player's lane and the ship columns stay open). */
      xScore: (cx, _type, w0) => 0.25 * Math.abs(cx - (Math.floor(w0 / 400) % 2 ? 212 : 58)),
      spawns: SPAWNS,
    },
  };
}
