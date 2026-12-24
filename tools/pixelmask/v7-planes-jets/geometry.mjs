// p1 (v7-planes-jets): planform + low-poly height model of the three v0.7 jets, used ONLY to draft the
// `grid:` of each .pm source (draft.mjs). The committed art is the .pm grid plus its hand `overrides:` / `patch:`
// blocks; this file never runs at build or test time.
//
// Plane-local coordinates in logical px: x right, y aft (screen down), z up. Origin = the sim hitbox centre
// (sprite anchor). Shots spawn on the hitbox row (muzzleOffsetFx = 0): seeker pods at x = ±12, beam lanes
// ±5 / ±13..16, spread lanes ±5..6, so guns are drawn there.
//
// Part kinds:
//   body  { prof: [[y, halfW, halfH, zc], ...], x0?, z0?, mat(y, phi) }  body of revolution (elliptic section)
//   wing  { poly: [[x, y], ...] (right half), z0, dihedral, mat(x, y, edge) }  flat surface, mirrored
//   fin   { poly: [[y, z], ...], x0, cant, mat(y, z) }                         vertical surface, mirrored if x0 > 0
//
// Materials: body (livery), accent (weapon colour), glass, metal (dark metal), steel, ivory, hot (accent core).

const inRange = (v, a, b) => v >= a && v <= b;

export const PLANES = {
  // VX-5 Volt Wasp (wpn_seeker): small, fast, fragile interceptor. Needle nose with mandible canards, a thorax
  // cockpit, forward-swept wings carrying the micro-missile rails at x = ±12, a pinched waist and a striped
  // volt-lime abdomen (engine) ending in a sting nozzle.
  seeker: {
    key: 'wasp',
    legacy: 'seeker',
    accent: 'jets_volt',
    parts: [
      {
        kind: 'body',
        prof: [
          [-12.6, 0.2, 0.2, 1.6],
          [-11.5, 0.7, 0.6, 1.8],
          [-9, 1.5, 1.3, 2.0],
          [-6, 2.3, 2.0, 2.3],
          [-2, 2.7, 2.2, 2.3],
          [1.5, 2.6, 2.0, 2.1],
          [3.6, 1.7, 1.5, 1.9],
          [5.0, 1.6, 1.4, 1.9],
          [6.5, 2.9, 2.3, 2.0],
          [9.5, 3.8, 2.8, 2.0],
          [12.5, 3.3, 2.5, 1.9],
          [14.5, 1.8, 1.5, 1.7],
          [15.6, 1.0, 0.9, 1.6],
        ],
        mat(y, phi) {
          if (inRange(y, -8.0, -3.6) && Math.abs(phi) < 0.9) return 'glass';
          if (y >= 6.2 && y <= 14.6) {
            // abdomen: volt-lime with two black wasp bands
            if (inRange(y, 7.9, 9.4) || inRange(y, 11.0, 12.5)) return 'band';
            return 'accent';
          }
          if (y > 14.6) return 'metal';
          return 'body';
        },
      },
      {
        // forward-swept main wing (tip forward of root), missile rail at x = 12
        kind: 'wing',
        poly: [
          [1.8, -1.4],
          [11.8, -6.2],
          [13.6, -6.0],
          [13.8, -2.6],
          [2.0, 6.8],
        ],
        z0: 1.4,
        dihedral: 0.03,
        mat(x, y, edge) {
          if (x > 12.6) return 'accent';
          // volt stripe one pixel inside the leading edge (outboard of the root shadow)
          if (edge.lead > 1.15 && edge.lead < 2.1 && x > 4.2 && x < 10.8) return 'accent';
          return 'body';
        },
      },
      {
        // missile rail / micro-missile pod under each wing at the sim pod lane x = 12
        kind: 'body',
        x0: 11.6,
        prof: [
          [-7.0, 0.2, 0.2, 1.9],
          [-6.3, 0.75, 0.75, 1.9],
          [-2, 0.85, 0.85, 1.9],
          [0.6, 0.6, 0.6, 1.8],
        ],
        mat(y) {
          return y < -5.7 ? 'hot' : 'steel';
        },
      },
      {
        // mandible canards curving forward off the nose
        kind: 'wing',
        poly: [
          [1.0, -8.6],
          [3.6, -11.2],
          [5.0, -12.2],
          [5.4, -11.2],
          [2.2, -6.6],
        ],
        z0: 1.9,
        dihedral: 0.0,
        mat(x) {
          return x > 4.2 ? 'accent' : 'body';
        },
      },
      {
        // short sting tailplanes on the abdomen
        kind: 'wing',
        poly: [
          [2.6, 11.0],
          [6.2, 13.4],
          [6.4, 15.0],
          [2.4, 14.4],
        ],
        z0: 1.8,
        dihedral: 0.05,
        mat() {
          return 'body';
        },
      },
    ],
    nozzles: [[0, 15.6]],
  },

  // PL-7 Prism Lancer (wpn_beam): long narrow lance. Steel lance probe, slim forebody with small canards, long
  // fuselage carrying an emerald prism-capacitor spine, cropped delta at the rear, single tall fin, twin nozzles.
  beam: {
    key: 'lancer',
    legacy: 'beam',
    accent: 'jets_emerald',
    parts: [
      {
        kind: 'body',
        prof: [
          [-17.2, 0.2, 0.2, 2.2],
          [-15.8, 0.45, 0.45, 2.2],
          [-14.2, 0.55, 0.55, 2.2],
          [-13.4, 1.0, 1.0, 2.2],
          [-10, 1.8, 1.7, 2.3],
          [-6, 2.3, 2.2, 2.5],
          [-2, 2.5, 2.3, 2.4],
          [4, 2.6, 2.2, 2.2],
          [10, 2.9, 2.2, 2.0],
          [15, 3.2, 2.1, 1.9],
          [18.6, 3.1, 1.9, 1.8],
          [19.8, 2.6, 1.6, 1.7],
        ],
        mat(y, phi) {
          if (y < -13.6) return 'steel';
          if (inRange(y, -10.8, -4.4) && Math.abs(phi) < 1.0) return 'glass';
          if (inRange(y, -3.0, 14.2) && Math.abs(phi) < 0.62) return inRange(y, 0.0, 11.0) && Math.abs(phi) < 0.26 ? 'hot' : 'accent';
          if (y > 18.8) return 'metal';
          return 'body';
        },
      },
      {
        // canards
        kind: 'wing',
        poly: [
          [1.9, -8.6],
          [5.4, -6.0],
          [5.4, -4.8],
          [2.1, -5.0],
        ],
        z0: 2.4,
        dihedral: 0,
        mat() {
          return 'body';
        },
      },
      {
        // cropped delta
        kind: 'wing',
        poly: [
          [2.6, 0.5],
          [10.6, 13.0],
          [10.6, 17.2],
          [2.8, 18.2],
        ],
        z0: 1.6,
        dihedral: 0.03,
        mat(x, y, edge) {
          if (x > 9.4 && y > 12.6) return 'accent';
          if (edge.lead < 0.95 && x > 3.6) return 'ivory';
          return 'body';
        },
      },
      {
        // single tall fin on the centreline (edge-on level, its side shows when rolled)
        kind: 'fin',
        x0: 0,
        cant: 0,
        poly: [
          [9.5, 3.4],
          [17.2, 8.8],
          [19.2, 8.8],
          [19.0, 3.0],
        ],
        mat(y, z) {
          return z > 7.6 ? 'accent' : 'body';
        },
      },
    ],
    nozzles: [
      [-1.4, 19.8],
      [1.4, 19.8],
    ],
  },

  // FS-2 Cyan Shrike (wpn_spread): wide swept-wing skirmisher. Short fuselage, big swept wings with a cyan band
  // inside the leading edge and cyan spread emitters at the tips, twin engine nacelles with intakes, twin canted fins.
  spread: {
    key: 'shrike',
    legacy: 'spread',
    accent: 'jets_cyan',
    parts: [
      {
        kind: 'body',
        prof: [
          [-12.6, 0.2, 0.2, 2.0],
          [-11.2, 0.8, 0.7, 2.1],
          [-8.5, 1.6, 1.5, 2.3],
          [-5, 2.3, 2.1, 2.6],
          [0, 2.4, 2.1, 2.4],
          [6, 2.0, 1.8, 2.1],
          [10.5, 1.6, 1.4, 1.9],
          [12.0, 1.0, 0.9, 1.8],
        ],
        mat(y, phi) {
          if (inRange(y, -8.4, -2.8) && Math.abs(phi) < 1.05) return 'glass';
          return 'body';
        },
      },
      {
        // engine nacelles, tucked under the wing: only the intakes ahead of the wing root and the tailpipes behind
        // the trailing edge show, so the centre stays one clean mass
        kind: 'body',
        x0: 4.2,
        prof: [
          [-4.4, 0.9, 0.7, 0.6],
          [-3.4, 1.4, 1.0, 0.7],
          [4, 1.6, 1.0, 0.7],
          [10, 1.6, 1.0, 0.7],
          [12.6, 1.4, 0.9, 0.7],
        ],
        mat(y) {
          if (y < -3.9) return 'metal';
          if (y > 11.8) return 'metal';
          return 'body';
        },
      },
      {
        // big swept wing
        kind: 'wing',
        poly: [
          [2.2, -4.6],
          [15.8, 4.4],
          [17.6, 5.8],
          [17.6, 8.6],
          [15.6, 8.9],
          [5.6, 7.4],
          [2.2, 7.2],
        ],
        z0: 1.6,
        dihedral: 0.02,
        mat(x, y, edge) {
          if (x > 16.0) return 'accent';
          if (edge.lead > 0.7 && edge.lead < 1.9 && x > 6.4) return 'accent';
          return 'body';
        },
      },
      {
        // twin canted fins on the nacelles
        kind: 'fin',
        x0: 4.4,
        cant: 0.55,
        poly: [
          [5.6, 3.2],
          [10.8, 6.8],
          [12.4, 6.8],
          [12.4, 3.0],
        ],
        mat(y, z) {
          return z > 5.8 ? 'accent' : 'body';
        },
      },
    ],
    nozzles: [
      [-4.2, 12.6],
      [4.2, 12.6],
    ],
  },

  // KX-6 Cobalt Glaive (wpn_chakram): razor-wide crescent boomerang flying wing. Compact central disc hub with
  // open glowing electric-cobalt chakram bay, forward-curving crescent blade wings ending in twin razor prongs,
  // twin rear intake nacelles at ±8 px with small canted fins, and twin aft exhaust nozzles.
  chakram: {
    key: 'chakram',
    legacy: 'chakram',
    accent: 'ace_cobalt',
    parts: [
      {
        // compact central disc hub with forward glass canopy & dorsal glowing chakram bay
        kind: 'body',
        prof: [
          [-8.0, 0.3, 0.3, 2.0],
          [-7.0, 1.5, 1.1, 2.2],
          [-5.0, 2.5, 1.8, 2.5],
          [-2.0, 3.1, 2.1, 2.6],
          [1.5, 3.2, 2.0, 2.5],
          [4.8, 2.6, 1.6, 2.2],
          [6.8, 1.6, 1.1, 1.9],
          [7.6, 0.7, 0.6, 1.7],
        ],
        mat(y, phi) {
          if (inRange(y, -6.4, -2.0) && Math.abs(phi) < 1.05) return 'glass';
          if (inRange(y, -0.6, 4.8) && Math.abs(phi) < 0.82) {
            return inRange(y, 0.6, 3.4) && Math.abs(phi) < 0.42 ? 'hot' : 'accent';
          }
          if (y > 6.4) return 'metal';
          return 'body';
        },
      },
      {
        // twin rear intake nacelles tucked under the crescent trailing edge
        kind: 'body',
        x0: 7.8,
        prof: [
          [-2.2, 0.9, 0.7, 0.9],
          [-0.8, 1.5, 1.1, 1.0],
          [4.5, 1.6, 1.1, 1.0],
          [7.8, 1.5, 1.0, 0.95],
          [9.2, 1.1, 0.8, 0.9],
        ],
        mat(y) {
          if (y < -1.2) return 'steel';
          if (y > 8.0) return 'metal';
          return 'body';
        },
      },
      {
        // razor-wide forward-curving crescent boomerang flying wing
        kind: 'wing',
        poly: [
          [2.4, -4.4],
          [6.8, -5.4],
          [11.4, -7.6],
          [14.8, -9.8],
          [15.2, -7.2],
          [13.4, -2.6],
          [9.8, 1.6],
          [5.4, 3.8],
          [2.4, 4.4],
        ],
        z0: 1.7,
        dihedral: 0.02,
        mat(x, y, edge) {
          if (x > 13.0 && y < -5.8) return 'hot';
          if (edge.lead < 1.6 && x > 4.4) return 'accent';
          if (inRange(x, 6.4, 9.2) && inRange(y, -2.0, 2.2) && edge.trail < 1.4) return 'steel';
          return 'body';
        },
      },
      {
        // twin low-profile canted stabilizer fins on the rear nacelles
        kind: 'fin',
        x0: 8.0,
        cant: 0.45,
        poly: [
          [3.2, 2.2],
          [7.0, 5.2],
          [8.6, 5.2],
          [8.5, 2.0],
        ],
        mat(y, z) {
          return z > 4.2 ? 'accent' : 'body';
        },
      },
    ],
    nozzles: [
      [-7.8, 9.2],
      [7.8, 9.2],
    ],
  },
};

/** Bank roll angles in degrees (positive = roll right, right wing down). */
export const BANKS = { bm2: -38, bm1: -19, b0: 0, bp1: 19, bp2: 38 };
