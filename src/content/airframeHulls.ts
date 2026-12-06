// Fire Sharker v0.3 — shared pure airframe hull polygon geometry.
//
// Single source of truth for both `src/ui/viz/ShipSchematic.tsx` (Hangar blueprint SVG)
// and `src/render/sprites/bakery/airframes.ts` (2× Hi-Bit in-flight warbirds).
// Pure integer coordinate tuples — zero external imports, zero floats.
import type { AirframeId } from './types';

export type HullPoint = readonly [number, number];

export type HullSocketId = 'primary' | 'secondary' | 'shield_core' | 'wingman' | 'ordnance' | 'avionics';

export interface AirframeHullSpec {
  /** Right-half outline from nose (x = 0) to tail centre in 240×150 schematic units (x offset from centreline). */
  readonly half: readonly HullPoint[];
  /** Hardpoint socket coordinates (x offset from centreline, y in [0..150]). */
  readonly sockets: Readonly<Record<HullSocketId, HullPoint>>;
  /** Extra structural panel/spar lines (mirrored across centreline). */
  readonly spars: readonly (readonly [HullPoint, HullPoint])[];
}

export const AIRFRAME_HULLS: Readonly<Record<AirframeId, AirframeHullSpec>> = {
  // MK-I Fire Shark — balanced swept-wing shark fighter.
  chassis_balanced: {
    half: [
      [0, 8],
      [6, 30],
      [9, 54],
      [46, 82],
      [48, 94],
      [11, 90],
      [10, 108],
      [24, 120],
      [24, 128],
      [0, 124],
    ],
    sockets: {
      primary: [0, 22],
      secondary: [0, 50],
      shield_core: [0, 72],
      wingman: [-38, 84],
      ordnance: [34, 84],
      avionics: [0, 108],
    },
    spars: [
      [
        [9, 58],
        [40, 82],
      ],
      [
        [4, 36],
        [4, 100],
      ],
    ],
  },
  // Valkyrie — slender long-nose delta interceptor.
  chassis_interceptor: {
    half: [
      [0, 2],
      [4, 28],
      [7, 58],
      [36, 92],
      [38, 102],
      [8, 98],
      [7, 114],
      [18, 124],
      [18, 132],
      [0, 128],
    ],
    sockets: {
      primary: [0, 18],
      secondary: [0, 48],
      shield_core: [0, 74],
      wingman: [-30, 94],
      ordnance: [28, 94],
      avionics: [0, 112],
    },
    spars: [
      [
        [7, 64],
        [30, 92],
      ],
      [
        [3, 30],
        [3, 106],
      ],
    ],
  },
  // Ironclad — wide armoured twin-engine gunship.
  chassis_gunship: {
    half: [
      [0, 14],
      [10, 24],
      [14, 44],
      [54, 64],
      [58, 92],
      [18, 98],
      [18, 112],
      [32, 120],
      [32, 132],
      [0, 128],
    ],
    sockets: {
      primary: [0, 26],
      secondary: [0, 52],
      shield_core: [0, 76],
      wingman: [-44, 80],
      ordnance: [42, 80],
      avionics: [0, 110],
    },
    spars: [
      [
        [14, 50],
        [50, 68],
      ],
      [
        [26, 70],
        [26, 96],
      ],
      [
        [8, 30],
        [8, 104],
      ],
    ],
  },
  // Phantom Experimental — stealth flying-wing chevron.
  chassis_phantom: {
    half: [
      [0, 8],
      [18, 46],
      [58, 100],
      [54, 110],
      [26, 102],
      [12, 120],
      [0, 110],
    ],
    sockets: {
      primary: [0, 24],
      secondary: [0, 50],
      shield_core: [0, 76],
      wingman: [-40, 96],
      ordnance: [38, 96],
      avionics: [0, 100],
    },
    spars: [
      [
        [10, 40],
        [44, 98],
      ],
      [
        [0, 30],
        [24, 100],
      ],
    ],
  },
};
