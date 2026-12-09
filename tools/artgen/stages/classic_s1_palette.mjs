// Classic Stage 1 "Airbase Assault" palette (task k1): the single source of assets/palettes/classic_s1.json.
// 3 terrain sub-palettes (<= 15 colours each) + shared black, ramps dark -> light. Palette codes used by the kit
// generator: 0 = transparent, 1 = shared black, then desert, rock, hardstand in file order.
import { hexToRgb, rgbToHsv } from '../clean.mjs';

export const SHARED_BLACK = '#0b0d1a';

// Sand is the dominant calm mass (V 0.70-0.88). Every material pair that can touch sits >= 0.2 V apart at mid-tone:
// sand 0.84 | dirt 0.58 | clay/rubble 0.55 | rock top 0.58 | basalt 0.37 | gully 0.40 | scrub 0.41 | concrete 0.62 | tarmac 0.38.
export const DESERT = {
  SD2: '#191016', // p2: deep cast shadow on sand (cliff foot, V 0.098 -> frame V p05 <= 0.12)
  SD: '#4d3226', //  p2: cast shadow on sand (V 0.302)
  S0: '#bf8e52', //  ripple trough (V 0.749)
  S1: '#d6a764', //  sand base (mid-tone, V 0.839)
  S2: '#e8c282', //  ripple crest / lit drift (V 0.910)
  D0: '#6e4a2e', //  dirt rut
  D1: '#93653c', //  dirt track base (V 0.576)
  D2: '#ad7e4c', //  dirt track lit
  C0: '#3c2920', //  p2: rubble / clay crevice
  C1: '#8c6d50', //  p2: warm rubble / dried mud base (V 0.549, < 0.60)
  C2: '#a88764', //  p2: rubble / mud lit edge
  G0: '#261a19', //  p2: dry gully undercut shadow (V 0.149)
  G1: '#442e24', //  p2: dry gully floor dark silt (V 0.267)
  G2: '#664532', //  p2: dry gully mid silt / talus (V 0.400)
  G3: '#7e5a40', //  p2: dry gully / rubble stone highlight (V 0.494)
};
export const ROCK = {
  R0: '#180f14', // p2: cliff foot / crevice (V 0.094)
  R1: '#4a241b', // p2: cliff face dark strata (V 0.290)
  R2: '#783c24', // p2: rock shade / strata mid (V 0.471)
  R3: '#945432', // p2: sandstone rock top (mid-tone V 0.580, < 0.60)
  R4: '#bf7a48', // p2: sandstone lit bevel (V 0.749)
  V0: '#1c2614', // scrub shadow core
  V1: '#34461c', // scrub dark
  V2: '#53682a', // scrub mid (V 0.408)
  V3: '#7a8c3a', // scrub lit
  V4: '#b49a4a', // dry grass straw
  B0: '#16141e', // p2: dark basalt crevice / spire shadow (V 0.118)
  B1: '#2b2430', // p2: dark basalt cliff face (V 0.188)
  B2: '#423640', // p2: dark basalt strata / lower terrace (V 0.259)
  B3: '#5e4e52', // p2: dark basalt plateau top (mid-tone V 0.369)
  B4: '#806d6a', // p2: dark basalt sunlit rim / spire edge (V 0.502)
};
export const HARDSTAND = {
  T0: '#24232a', // tarmac crack / joint
  T1: '#45434a', // tarmac patch
  T2: '#5a5760', // tarmac base (mid-tone V 0.376)
  T3: '#7d7870', // worn / dusted tarmac
  K0: '#80786a', // concrete joint (V 0.502)
  K1: '#9e9584', // concrete slab (mid-tone V 0.620)
  K2: '#bfb7a2', // concrete lit kerb (V 0.749)
  PW: '#ebe6d6', // paint white
  PY: '#e0a82a', // paint yellow
  PR: '#a83a2a', // paint red (kerb blocks / inert water sentinel)
  A0: '#1b1b24', // p2: deep recessed bastion / gun port (V 0.141)
  A1: '#33323c', // p2: dark weathered apron / wall shadow face (V 0.235)
  A2: '#4f4c52', // p2: dark revetment face / weathered tarmac (V 0.322)
  A3: '#6b655d', // p2: dark concrete bastion mid-shade (V 0.420)
};

export const PALETTE_JSON = {
  stage: 'classic_s1',
  note: 'v0.8 Classic Stage 1 "Airbase Assault" palette (k1 + p2 overhaul, tools/artgen/stages/classic_s1_palette.mjs). 3 terrain sub-palettes (15+15+14) + shared black = 45 colours (<=48), ramps dark to light. desert: sand (SD2,SD deep cast shadows, S0-S2), dirt D0-D2, rubble/clay C0-C2, dry gully/talus G0-G3. rock: stratified terracotta R0-R4, scrub V0-V4, dark basalt plateaus/spires B0-B4. hardstand: tarmac T0-T3, concrete K0-K2, markings PW/PY/PR, dark bastion/revetment A0-A3.',
  order: ['desert', 'rock', 'hardstand'],
  shared: { black: SHARED_BLACK },
  desert: Object.values(DESERT),
  rock: Object.values(ROCK),
  hardstand: Object.values(HARDSTAND),
};

/** Code table: index -> hex ('#00000000' = transparent). */
export const HEX = ['#00000000', SHARED_BLACK, ...PALETTE_JSON.desert, ...PALETTE_JSON.rock, ...PALETTE_JSON.hardstand];
const named = (obj, base) => Object.fromEntries(Object.keys(obj).map((k, i) => [k, base + i]));
/** Named palette codes, e.g. C.S1, C.R3, C.T2. */
export const C = {
  K: 1,
  ...named(DESERT, 2),
  ...named(ROCK, 2 + PALETTE_JSON.desert.length),
  ...named(HARDSTAND, 2 + PALETTE_JSON.desert.length + PALETTE_JSON.rock.length),
};
export const RGB = HEX.map((h, i) => (i === 0 ? [0, 0, 0] : hexToRgb(h)));
export const CODE_OF = new Map(HEX.map((h, i) => [h.toLowerCase(), i]));
export const vOf = (hex) => rgbToHsv(...hexToRgb(hex)).v;
