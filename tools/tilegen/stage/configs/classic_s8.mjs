// Classic Stage 8 (REEF ARMADA), task a2: ~84% deep midnight-cobalt ocean, ~12% turquoise coral reef shallows,
// ~3% man-made sea-fort gun platforms on concrete/steel piles + scattered basalt reef rocks.
// Art direction: "turquoise coral shallows dropping into midnight-cobalt ocean under gun platforms" — colder,
// deeper and more dramatic than Stage 3's tropical archipelago, with large organic coral reef systems, sharp
// drop-offs, submerged sandbars, abyssal trench patches, and coded exact-geometry armored sea-fort platforms
// casting hard lower-right shadows onto the water.
// Reuses cleaned organic rock/shore Wang tiles from assets/tiles/classic_s3/kit.json (re-locked to classic_s8's
// cold basalt palette) for reef-edge rocks; codes all sea-fort gun platforms and deck geometry.
// Build: `node tools/tilegen/stage/build.mjs classic_s8 [--preview <dir>] [--check]`.
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { quadUpper } from '../coded.mjs';
import { readGroundSpawns } from '../landmarks.mjs';
import { hash, readSemanticGrid, semAt, valueNoise } from '../lattice.mjs';
import { CODE, distanceField } from '../sea.mjs';
import { lagoonLayers, lagoonRolesFromRamp } from '../seaLagoon.mjs';
import { ORIGIN_X } from '../../../../src/render/terrain/stageTiles/geometry.ts';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');

export const stage = 'classic_s8';
export const palette = { file: 'assets/palettes/classic_s8.json', order: ['sea', 'ground'] };

/** Lattice materials (ids = index; written to the map's `lattice`). */
export const materials = ['SEA', 'ROCK', 'PLATFORM'];
const [SEA, ROCK, PLATFORM] = materials.map((_, i) => i);

// Semantic kinds of classic_s8: 0 deep water, 1 shallow reef water, 14 steel deck, 23 bunker.
const K_DECK = 14;
const K_BUNKER = 23;

const SPAWNS = { file: 'src/content/classic/classicStages6to10.ts', from: 'function buildStage8Events', to: '/* Stage 9' };
const GROUND_SPAWNS = readGroundSpawns(ROOT, SPAWNS);

/** Read both ground AND sea warship spawns so sea landmarks never sit directly under gunboats, destroyers or cruisers. */
function readAllStage8Spawns() {
  const src = readFileSync(join(ROOT, SPAWNS.file), 'utf8');
  const s = src.slice(src.indexOf(SPAWNS.from), src.indexOf(SPAWNS.to));
  const out = [...GROUND_SPAWNS];
  const COL_W = 270 / 20;
  for (const m of s.matchAll(/\.sea\(R\((\d+)\), '([a-z_]+)', C\((\d+)\)/g)) {
    out.push({ id: m[2], x: (Number(m[3]) + 0.5) * COL_W, y: Number(m[1]) * 16 + 8 });
  }
  for (const m of s.matchAll(/\.(cruiser|seaConvoy)\(R\((\d+)\), C\((\d+)\)/g)) {
    out.push({ id: m[1], x: (Number(m[3]) + 0.5) * COL_W, y: Number(m[2]) * 16 + 8 });
  }
  return out;
}
const ALL_SPAWNS = readAllStage8Spawns();

// Read classic_s3's palette to re-lock its cleaned organic rock/shore tiles onto classic_s8's basalt palette.
const S3_PAL = JSON.parse(readFileSync(join(ROOT, 'assets/palettes/classic_s3.json'), 'utf8'));
const S3_LOCK = [
  '#00000000',
  S3_PAL.shared.black,
  ...S3_PAL.sea,
  ...S3_PAL.vegetation,
  ...S3_PAL.ground,
];

/**
 * Coded 16x16 Wang transition tile: deep ocean (lower) / man-made concrete & steel sea-fort platform (upper).
 * Shifts east-facing platform walls 1 px right (`x < 9`) so semantic col 6 centres (`x = 87.75`) stay cleanly inside
 * the platform without forcing per-cell notch spikes, while preserving 100% north-south edge alignment.
 */
function seaPlatformTile(p, mask, code) {
  const t = new Uint8Array(256).fill(code.DEEP);
  const wOnly = (mask & 5) !== 0 && (mask & 10) === 0;
  for (let y = 0; y < 16; y++) {
    for (let x = 0; x < 16; x++) {
      const upper = wOnly ? quadUpper(mask, x > 0 ? x - 1 : 0, y, 1) : quadUpper(mask, x, y, 1);
      if (upper) t[y * 16 + x] = p.deck;
    }
  }
  return t;
}

/** Coded base tile for armored steel platform deck (refined in full-raster seaFortPass). */
function platformBaseTile(p) {
  return new Uint8Array(256).fill(p.deck);
}

/**
 * Authored extra open-ocean coral reef shoals along key deep-water stretches so every screen has bold macro
 * composition while leaving the central aircraft-carrier boss lane (`x = 85..185`) unobstructed.
 */
const EXTRA_SHOALS = [
  // Opening sea & boss-warp area (rows 15..45): dramatic flanking coral reefs on outer wings
  { x: 242, R: 460, r: 50, salt: 802 },
  // Mid-ocean fleet battle (`classic-s8-mid` around R = 1607..1967): flanking reef drop-offs
  { x: 234, R: 1740, r: 54, salt: 805 },
  // Boss approach corridor (rows 225..285): flanking reef drop-offs, wide open centre for Supercarrier
  { x: 34, R: 3820, r: 52, salt: 809 },
  { x: 238, R: 4220, r: 54, salt: 810 },
];

export function define({ P }) {
  const { K } = P;
  const S = P.ramps.sea;
  const G = P.ramps.ground;
  // ground: [0..1] wet tidal shingle S0-S1, [2..5] basalt rock K0-K3, [6..11] steel & concrete C0-C5, [12..14] rust W0-W2
  const [S0, S1, K0, K1, K2, K3, C0, C1, C2, C3, C4, C5, W0, W1, W2] = G;
  const paving = { deck: C1, deckLit: C2, wallDark: C0, conc: C3, lip: C4, hi: C5, rust0: W0, rust1: W1, rust2: W2, k: K };

  // Any basalt/shingle pixel counts as natural rock shore for smoothCoast/wet band; platform pixels are quay (hard-edged).
  const isRockShore = (c) => c === K || (c >= S0 && c <= K3);
  const sem = readSemanticGrid(join(ROOT, 'src/content/classic/classicTilemaps.ts'), stage);

  // Map classic_s3's kit palette indices into classic_s8's cold basalt/shingle/steel palette.
  const S3_SEA_END = 1 + S3_PAL.sea.length; // 21
  const S3_VEG_END = S3_SEA_END + S3_PAL.vegetation.length; // 28
  const lockCode = (i) => {
    if (i <= 1) return i; // transparent / shared black
    if (i <= S3_SEA_END) return CODE.DEEP; // sea placeholder -> repainted by woven sea
    if (i <= S3_VEG_END) return K1; // unused vegetation fallback
    const g = i - S3_VEG_END - 1; // 0..14 in S3 ground (0..4 sand, 5..8 rock, 9..11 concrete, 12..14 wood)
    // Re-lock S3 organic sand/rock tiles to cold basalt/shingle sea-rock tones (never warm tropical sand!)
    const map = [S0, S1, K1, K2, K3, K0, K1, K2, K3, C0, C2, C4, W0, W1, W2];
    return map[g] ?? K2;
  };

  /** Whole-stage raster pass: sculpt exact-geometry sea-fort gun platforms, pilings, parapets, gun rings & basalt rims. */
  function paintSeaFortAndRocks(r, RW, RH, { sea }) {
    const N = RW * RH;
    const isPlat = new Uint8Array(N);
    const isRock = new Uint8Array(N);
    for (let p = 0; p < N; p++) {
      const c = r[p];
      if (sea.isSeaCode(c)) continue;
      if (c >= C0 && c <= C5) isPlat[p] = 1;
      else if (c === K || (c >= S0 && c <= K3)) isRock[p] = 1;
    }

    // 1. Sculpt crisp dark basalt sea-stack outcrops (bold sunlit ridge, fractured dark south cliff)
    const rockAt = (x, R) => (x < 0 || x >= RW || R < 0 || R >= RH ? 0 : isRock[R * RW + x]);
    let rockPx = 0;
    for (let R = 0; R < RH; R++) {
      for (let x = 0; x < RW; x++) {
        const p = R * RW + x;
        if (!isRock[p]) continue;
        rockPx++;
        const n = !rockAt(x, R + 1), w = !rockAt(x - 1, R), s = !rockAt(x, R - 1), e = !rockAt(x + 1, R);
        const s2 = !rockAt(x, R - 2) || !rockAt(x, R - 3) || !rockAt(x, R - 4);
        const e2 = !rockAt(x + 2, R);
        if (s || e) r[p] = K;
        else if (s2) r[p] = ((x + R) % 5 === 0) ? K0 : K1; // sheer dark cliff face on south side
        else if (e2) r[p] = K0;
        else if (n || w) r[p] = K3; // bright lit limestone/slate top-left rim
        else if (!rockAt(x - 1, R + 1) || !rockAt(x - 2, R + 1)) r[p] = K2;
        else {
          const ridge = valueNoise(x, R, 5, 811);
          r[p] = ridge > 0.62 ? K2 : ridge < 0.34 ? K0 : K1; // dark basalt body, not pale grey pebble
        }
      }
    }

    // 2. Exact-geometry sea-fort gun platforms on concrete/steel piles
    const platAt = (x, R) => (x < 0 || x >= RW || R < 0 || R >= RH ? 0 : isPlat[R * RW + x]);
    const dOut = distanceField(isPlat.map((v) => v ^ 1), RW, RH);
    const wyOf = (R) => R - 8;

    // Identify raised concrete/steel parapet zones from semantic BUNKER (kind 23) cells on platforms
    // (only where adjacent to STEEL_DECK so standalone small forts still have a walkable center deck!)
    const isParapet = new Uint8Array(N);
    for (let R = 0; R < RH; R++) {
      const wy = wyOf(R);
      for (let x = 0; x < RW; x++) {
        const p = R * RW + x;
        if (!isPlat[p] || dOut[p] <= 3) continue;
        const fx = Math.max(0, Math.min(269, x + ORIGIN_X));
        const sk = semAt(sem, fx, wy);
        if (sk === K_BUNKER && wy > 2200) isParapet[p] = 1;
      }
    }
    const parAt = (x, R) => (x < 0 || x >= RW || R < 0 || R >= RH ? 0 : isParapet[R * RW + x]);

    // Precompute emplacement centres (turrets, coastal batteries, hangars, fuel depots) on platforms
    const gunPads = GROUND_SPAWNS.filter((s) => /turret|coastal_battery/.test(s.id)).map((s) => ({
      px: Math.round(s.x - ORIGIN_X),
      pR: Math.round(s.y + 8),
    }));
    const structPads = GROUND_SPAWNS.filter((s) => /hangar|fuelDepot/.test(s.id)).map((s) => ({
      px: Math.round(s.x - ORIGIN_X),
      pR: Math.round(s.y + 8),
    }));

    let platPx = 0;
    for (let R = 0; R < RH; R++) {
      const wy = wyOf(R);
      for (let x = 0; x < RW; x++) {
        const p = R * RW + x;
        if (!isPlat[p]) continue;
        platPx++;

        // Distance to south/east/north/west platform water edges (R grows north!)
        const s1 = !platAt(x, R - 1), s2 = !platAt(x, R - 2), s3 = !platAt(x, R - 3), s4 = !platAt(x, R - 4), s5 = !platAt(x, R - 5);
        const e1 = !platAt(x + 1, R), e2 = !platAt(x + 2, R);
        const n1 = !platAt(x, R + 1), n2 = !platAt(x, R + 2), n3 = !platAt(x, R + 3), n4 = !platAt(x, R + 4);
        const w1 = !platAt(x - 1, R), w2 = !platAt(x - 2, R), w3 = !platAt(x - 3, R);
        const e3 = !platAt(x + 3, R);

        // South concrete seawall skirt + vertical steel/concrete pilings every 10 px (4 px visible pilings)
        const s6 = !platAt(x, R - 6);
        if (s1 || e1) {
          r[p] = K; // crisp black waterline foot & east outline
          continue;
        }
        if (s2 || s3 || s4 || s5) {
          // Pilings every 10 px: lit left flank C4, body C2, dark recess C0/K between pilings!
          const pm = ((x % 10) + 10) % 10;
          if (pm === 1) r[p] = s5 ? C5 : C4;
          else if (pm === 2) r[p] = C2;
          else if (pm === 3) r[p] = K;
          else r[p] = s5 ? C3 : s4 ? C1 : s3 ? C0 : K; // concrete cap beam above deep under-deck piling shadow
          continue;
        }
        if (s6) {
          r[p] = e2 ? K : C0; // underside shadow lip of deck overhang above seawall
          continue;
        }
        if (e2) {
          r[p] = C0; // shaded east caisson curb
          continue;
        }
        // Sunlit NW concrete parapet rim (2-3 px bright bevel catching top-left sun)
        if (n1 && w1) { r[p] = C5; continue; }
        if (n1 || w1) { r[p] = C5; continue; }
        if (n2 || w2) { r[p] = C4; continue; }
        if (n3 || w3) { r[p] = C3; continue; }
        // Maritime cast-iron mooring bollards near exposed NE concrete corners
        const e4 = !platAt(x + 4, R);
        if (n3 && e4) { r[p] = W2; continue; }
        if (n3 && e3) { r[p] = W1; continue; }
        if (n4 && e4) { r[p] = W1; continue; }
        if (n4 && e3) { r[p] = K; continue; }

        // Raised armored concrete parapet / revetment blocks on BUNKER cells
        if (isParapet[p]) {
          const pn = !parAt(x, R + 1), pw = !parAt(x - 1, R), ps = !parAt(x, R - 1), pe = !parAt(x + 1, R);
          const ps2 = !parAt(x, R - 2);
          if (ps || pe) r[p] = K;
          else if (ps2) r[p] = (x % 6 === 0) ? K : C0;
          else if (pn || pw) r[p] = C5;
          else if (!parAt(x, R + 2) || !parAt(x - 2, R)) r[p] = C4;
          else {
            // concrete block joints + subtle bolted hatch accent
            const seam = ((x % 12 === 0) || (wy % 10 === 0));
            r[p] = seam ? C1 : C3;
          }
          continue;
        }

        // Cast shadow from raised parapet onto steel deck (3 px lower-right)
        if (parAt(x - 1, R + 1) || parAt(x - 2, R + 2) || parAt(x - 3, R + 3) || parAt(x - 1, R) || parAt(x - 2, R) || parAt(x, R + 1) || parAt(x, R + 2)) {
          r[p] = C0;
          continue;
        }

        // Modular armored steel deck plates (16 x 12 grid) with recessed seams, rivets, and occasional rust panels
        const gx = ((x % 16) + 16) % 16;
        const gy = ((wy % 12) + 12) % 12;
        const plateH = hash(Math.floor(x / 16), Math.floor(wy / 12), 821);
        let c = C1;
        if (gx === 0 || gy === 0) c = C0;
        else if (gx === 1 || gy === 11) c = C2; // lit plate bevel (top-left, since wy grows north)
        else if ((gx === 3 || gx === 13) && (gy === 2 || gy === 9)) c = C0; // restrained corner bolt recess
        else if (plateH < 0.14 && gx >= 4 && gx <= 12 && gy >= 3 && gy <= 8) {
          // weathered oxidized-iron deck hatch / grate panel
          if (gx === 4 || gy === 8) c = W2;
          else if (gx === 12 || gy === 3) c = W0;
          else c = (gy % 2 === 0) ? W0 : W1;
        } else if (plateH > 0.84 && gx >= 4 && gx <= 11 && gy >= 4 && gy <= 7) {
          // bright concrete maintenance pad plate
          c = (gx === 4 || gy === 7) ? C4 : C2;
        }

        // Circular gun-emplacement rings under turret/battery spawns
        for (const g of gunPads) {
          const dx = x - g.px, dy = R - g.pR;
          const dist = Math.hypot(dx, dy);
          if (dist < 11.5) {
            if (dist >= 10.2) c = (dx - dy < 0) ? C4 : C0; // lit NW outer ring / shaded SE
            else if (dist >= 8.5) c = C3;
            else if (dist >= 7.2) c = C0; // dark recessed turret race groove
            else c = (gx === 0 || gy === 0) ? C0 : C2;
            break;
          }
        }
        // Reinforced solid bevelled concrete foundation pad under hangars & fuel depots
        for (const st of structPads) {
          const dx = Math.abs(x - st.px), dy = Math.abs(R - st.pR);
          if (dx <= 13 && dy <= 11) {
            if (dx === 13 || dy === 11) c = (x - st.px < 0 || R - st.pR > 0) ? C4 : C0;
            else if (dx === 12 || dy === 10) c = (x - st.px < 0 || R - st.pR > 0) ? C3 : C1;
            else c = (gx === 0 || gy === 0) ? C1 : C2;
            break;
          }
        }
        r[p] = c;
      }
    }
    return { rockPx, platPx };
  }

  return {
    meta: {
      generator: 'tools/tilegen/stage@1 (classic_s8)',
      sources: (weave) => [
        'assets/tiles/classic_s3/kit.json (re-locked organic rock/shore)',
        'tools/tilegen/stage/configs/classic_s8.mjs (coded sea-fort platforms)',
        `tools/tilegen/stage/sea.mjs + seaLagoon.mjs (midnight-cobalt weave ${weave}, turquoise coral reefs)`,
      ],
    },
    kit: {
      index: 'assets/tiles/classic_s3/kit.json',
      lock: S3_LOCK,
      lockCode,
    },
    water: {
      material: SEA,
      roles: lagoonRolesFromRamp(S),
      weave: 'A',
      // Colder, deeper midnight-cobalt ocean with large bright turquoise coral reef shallows, bold coral heads,
      // steep 5 px drop-off shadows, abyssal trench patches, and 6 px hard shadows cast by sea-fort gun platforms.
      layers: lagoonLayers({
        reef: { cell: 12, rMin: 2.3, rMax: 5.6, lobeRate: 0.72 },
        bar: { step: 5, sway: 1.8, waveLen: 24, rimLit: 'B1' },
        coast: {
          shelfMin: 16, shelfSpan: 10, shelfAreaRef: 420,
          foamR: 1.6, foamMax: 2.2, anchorCell: 9, wetNear: 1.2, wetBand: 2.4,
          dropShadow: 5, reefInShelf: 0.50, barInShelf: 0.67, shallowWarp: 9,
          poolMax: 0, edgePoolMax: 0, // a2: no tropical tide pools in deep channels between gun platforms
          quayShadow: 6,
        },
        open: {
          fadeFrom: 24, fadeSpan: 16,
          darkT: 0.65, darkMin: 2600, darkClear: 22,
          reefT: 0.49, barT: 0.67,
          landmarkR: 1.15, every: 420, freeR: [40, 56], landClear: 46,
          sides: [0.18, 0.82], lobe2: 0.25, lobeDist: 0.85,
          lipLit: 'R2', lipFar: 32,
          extraShoals: EXTRA_SHOALS,
        },
      }),
      beach: { isSand: isRockShore, fill: K2, wet: [S0, S1] },
      hardEdgeTiles: /^(sea_platform|platform)/,
      glint: ['D3', 'D4', 'D5'],
    },
    semantic: {
      classOf: (k) => (k === K_DECK ? K_DECK : k === K_BUNKER ? K_BUNKER : 0),
      defaultClass: K_BUNKER,
      waterBonus: 1.05,
    },
    /** Man-made sea-fort gun platforms on deck/fort clusters; basalt sea-rock on reef-edge outcrops. */
    material(ctx) {
      const { i, j, k } = ctx;
      if (k === K_DECK) return PLATFORM;
      if (j <= 14) return PLATFORM; // start beacon sea-fort (r8..11)
      if (j >= 64 && j <= 68 && i <= 5) return PLATFORM; // reef outcrop coastal-battery fort (r66)
      if (j >= 151 && j <= 163) return PLATFORM; // twin mid-sea armored gun platforms (r153..161)
      if (j >= 194 && j <= 222) return PLATFORM; // 5 west armored steel gun platforms (r196..220)
      return ROCK; // reef-edge basalt sea-stack rocks (r67, r69, r165..170)
    },
    repair(a, b) {
      if (a === ROCK && b === PLATFORM) return PLATFORM;
      return undefined;
    },
    bases: (kit) => ({
      [SEA]: [['sea', new Uint8Array(256).fill(CODE.DEEP)]],
      [ROCK]: [['rock_v0', kit.tile('rock_v0')]],
      [PLATFORM]: [['platform_deck', platformBaseTile(paving)]],
    }),
    transitions: [
      { lo: SEA, up: ROCK, name: 'sea_rock', make: (m, kit) => kit.wang('lagoon_sand', m) },
      { lo: SEA, up: PLATFORM, name: 'sea_platform', make: (m) => seaPlatformTile(paving, m, CODE) },
    ],
    landPass: paintSeaFortAndRocks,
    landmarks: {
      pack: 'assets/sprites/classic_s8-landmarks',
      spritePrefix: 'v8p_lm_s8_',
      window: 370,
      start: 180,
      clear: [24, 28],
      rules: {
        sea_fort: { on: [SEA], sea: true, seaClear: 22 },
        oil_platform: { on: [SEA], sea: true, seaClear: 22 },
        lighthouse_stack: { on: [SEA], sea: true, seaClear: 18 },
        sea_stacks: { on: [SEA], sea: true, seaClear: 16 },
        shipwreck: { on: [SEA], sea: true, seaClear: 18 },
        buoy_cluster: { on: [SEA], sea: true, seaClear: 14 },
        beacon_tower: { on: [SEA], sea: true, seaClear: 18 },
        caisson_wreck: { on: [SEA], sea: true, seaClear: 18 },
      },
      // Alternate outer flanks (x ~ 42 / 228) so the central ship & carrier boss corridor stays wide open.
      xScore: (cx, _type, w0) => {
        // Opposite the 5 West gun platforms (worldY ~3100..3560), keep landmarks on the east flank!
        if (w0 >= 2950 && w0 <= 3550) return 0.35 * Math.abs(cx - 224);
        const side = Math.floor(w0 / 370) % 2;
        return 0.32 * Math.abs(cx - (side ? 224 : 44));
      },
      spawns: ALL_SPAWNS,
    },
  };
}
