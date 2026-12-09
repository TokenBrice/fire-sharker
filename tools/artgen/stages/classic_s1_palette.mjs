// Classic Stage 1 "Airbase Assault" palette (task k1): the single source of assets/palettes/classic_s1.json.
// 3 terrain sub-palettes (<= 15 colours each) + shared black, ramps dark -> light. Palette codes used by the kit
// generator: 0 = transparent, 1 = shared black, then desert, rock, hardstand in file order.
import { hexToRgb, rgbToHsv } from '../clean.mjs';

export const SHARED_BLACK = '#0b0d1a';

// Sand is the dominant calm mass (V 0.70-0.88). Every material pair that can touch sits >= 0.2 V apart at mid-tone:
// sand 0.84 | dirt 0.58 | clay 0.61 | rock top 0.64 | scrub 0.41 | concrete 0.64 | tarmac 0.38.
export const DESERT = {
  SD2: '#22161b', // a5 (#15): deep cast shadow on sand (cliff foot, V 0.133 -> frame V p05 <= 0.16)
  SD: '#5a3b2c', //  a5 (#15): cast shadow on sand (V 0.353)
  S0: '#bf8e52', //  ripple trough
  S1: '#d6a764', //  sand base (mid-tone)
  S2: '#e8c282', //  ripple crest / lit drift
  D0: '#6e4a2e', //  dirt rut
  D1: '#93653c', //  dirt track base
  D2: '#ad7e4c', //  dirt track lit
  C0: '#4a3428', //  clay crack
  C1: '#9c8466', //  cracked clay plate (grey-umber pan)
  C2: '#b49c7a', //  clay plate lit rim
};
export const ROCK = {
  R0: '#1e1216', // a5 (#15): cliff foot / crevice (V 0.118)
  R1: '#562a20', // a5 (#15): cliff face (V 0.337)
  R2: '#8c4a2e', // rock shade
  R3: '#a3603a', // rock top (mid-tone)
  R4: '#c4804e', // lit bevel
  V0: '#1c2614', // scrub shadow core
  V1: '#34461c', // scrub dark
  V2: '#53682a', // scrub mid
  V3: '#7a8c3a', // scrub lit
  V4: '#b49a4a', // dry grass straw
};
export const HARDSTAND = {
  T0: '#24232a', // tarmac crack / joint
  T1: '#45434a', // tarmac patch
  T2: '#5a5760', // tarmac base (mid-tone)
  T3: '#7d7870', // worn / dusted tarmac
  K0: '#847c6e', // concrete joint
  K1: '#a39a88', // concrete slab (mid-tone)
  K2: '#c4bca6', // concrete lit kerb
  PW: '#ebe6d6', // paint white
  PY: '#e0a82a', // paint yellow
  PR: '#a83a2a', // paint red (kerb blocks)
};

export const PALETTE_JSON = {
  stage: 'classic_s1',
  note: 'v0.8 Classic Stage 1 "Airbase Assault" palette (task k1, tools/artgen/stages/classic_s1_palette.mjs). 3 terrain sub-palettes x <=15 colours + shared black, ramps dark to light. desert: sand (SD2,SD cast shadows, S0-S2 ripple ramp), dirt track D0-D2, cracked clay C0-C2. rock: terracotta outcrop/cliff R0-R4, scrub V0-V3, dry straw V4. hardstand: tarmac T0-T3, concrete K0-K2, paint white/yellow/red. Mid-tone V: sand 0.84, dirt 0.58, clay 0.61, rock 0.64, scrub 0.41, concrete 0.64, tarmac 0.38.',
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
