// Shared helpers for the Core Sector 2 boss `boss_s2_dreadnought` (v0.8 k2, Track L): the generic oblique-lift slab
// kit, decal stamps and 2D pixel helpers are reused from the C3 boss (tools/spritegen/units/bossC3/lib.ts); this file
// adds the sea-fortress materials. Model space = logical px: x right, y down (screen south), z up toward the camera.
// Ramps (all existing, assets/palettes/units.json): heavy_slate (light armour deck), navy_hull (dark steel-blue belt,
// gun-houses and barrels), ship_upper_pale (white citadel, roofs, outrigger decks), ship_boot_red (red-oxide waterline),
// marking_yellow (signal markings), dark_metal (pits), core_amber (reactor), glass (bridge glazing).

export {
  O, at, yo, slab, sbox, disc, oval, mirrorOutline, inflate, inPoly, line, chain, rampAt, setPx, setHex, clearPx,
  alphaAt, blank, hash, cleanOrphans, loft,
} from '../bossC3/lib.ts';

export const DECK = { mat: 'heavy_slate' } as const;
export const DECK_LT = { mat: 'heavy_slate', bias: 1 } as const;
export const DECK_DK = { mat: 'heavy_slate', bias: -1 } as const;
export const NV = { mat: 'navy_hull' } as const; // dark steel-blue armour
export const NV_LT = { mat: 'navy_hull', bias: 1 } as const;
export const NV_DK = { mat: 'navy_hull', bias: -1 } as const;
export const WH = { mat: 'ship_upper_pale' } as const; // white superstructure
export const WH_LT = { mat: 'ship_upper_pale', bias: 1 } as const;
export const WH_DK = { mat: 'ship_upper_pale', bias: -1 } as const;
export const RD = { mat: 'ship_boot_red' } as const; // red-oxide waterline
export const RD_LT = { mat: 'ship_boot_red', bias: 1 } as const;
export const YL = { mat: 'marking_yellow' } as const; // signal yellow
export const YL_LT = { mat: 'marking_yellow', bias: 1 } as const;
export const DK = { mat: 'dark_metal' } as const;
export const DK_LT = { mat: 'dark_metal', bias: 1 } as const;
export const AM = { mat: 'core_amber' } as const;
export const GL = { mat: 'glass' } as const;

/** Id prefix of every sprite in the core-s2-boss pack. */
export const PFX = 'v8b_cs2_';
