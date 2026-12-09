// Shared helpers for the Core Sector 3 boss `boss_s3_rail_fortress` (v0.8 wave 4, task k3, Track L): the infernal
// foundry war-engine. Materials and re-exports of the oblique-slab and 2D pixel helpers built for the Classic Stage 3
// boss (tools/spritegen/units/bossC3/lib.ts) and the dome/shift helpers of the Stage 4 boss.
// Model space = logical px: x right, y down (screen south), z up toward the camera. Ramps from assets/palettes/units.json.

export {
  O, at, yo, slab, sbox, disc, oval, line, inPoly, rampAt, setPx, clearPx, alphaAt, blank, hash, cleanOrphans, mirrorOutline, loft,
} from '../bossC3/lib.ts';
export { shift } from '../bossC4/lib.ts';

// Materials. Few families: near-black warm iron (the masses), rust (armour plates and the lit rims of the big
// bevels), molten amber (crucibles, vents, furnace), brass (small fittings), bright steel (wheel tyres, rods).
export const IR = { mat: 'foundry_iron' } as const;
export const IR_LT = { mat: 'foundry_iron', bias: 1 } as const;
export const IR_DK = { mat: 'foundry_iron', bias: -1 } as const;
export const RU = { mat: 'rust' } as const;
export const RU_LT = { mat: 'rust', bias: 1 } as const;
export const RU_DK = { mat: 'rust', bias: -1 } as const;
export const AM = { mat: 'core_amber' } as const;
export const AM_LT = { mat: 'core_amber', bias: 1 } as const;
export const AM_HOT = { mat: 'core_amber', bias: 2 } as const;
export const AM_DK = { mat: 'core_amber', bias: -1 } as const;
export const BR = { mat: 'brass_bronze' } as const;
export const BR_DK = { mat: 'brass_bronze', bias: -1 } as const;
export const ST = { mat: 'crane_plate' } as const; // bright steel: tyres, rods, crossheads
export const ST_LT = { mat: 'crane_plate', bias: 1 } as const;
export const BONE = { mat: 'canvas_cream' } as const; // pale bone-cream armoured top mass (separates from dark foundry)
export const BONE_LT = { mat: 'canvas_cream', bias: 1 } as const;
export const BONE_DK = { mat: 'canvas_cream', bias: -1 } as const;
export const DK = { mat: 'dark_metal' } as const;
