// p2 draft spec: MK-I Fire Shark (wpn_flamer), the hero single-prop fighter. 34x32, anchor (17,16) = hitbox.
// Flame projectors sit on the cowl flanks at x = +-5 (the v0.7 twin-core emitters), wing roots carry the
// flank streams (+-8/9 px). Shark mouth, eye, bands and nozzle bores are hand patches in the .pm files.
const LIVERY = { chars: ['0', '1', '2', '3', '4'], t: [-0.3, 0.22, 0.8, 0.95], shadowSteps: 2 };
export default {
  idBase: 'v8s_plane_flamer_p1',
  canvas: [34, 32],
  anchor: [17, 16],
  rollDeg: [-42, -21, 0, 21, 42],
  persp: 0.01,
  lightRoll: 0.55,
  coverage: 4,
  handFrames: ['b0'],
  stepEdge: 2.4,
  ramps: {
    livery: LIVERY,
    liveryHi: { ...LIVERY, t: [-0.6, -0.1, 0.45, 0.8] },
    liveryLo: { ...LIVERY, t: [-0.1, 0.5, 0.95, 1.1] },
    steel: { chars: ['s', 'S', 'L', 'W'], t: [0.3, 0.75, 0.93], shadowSteps: 1 },
    glass: { chars: ['g', 'c', 'C'], t: [0.62, 0.9], shadowSteps: 1 },
    band: { chars: ['i', 'I'], t: [0.55], shadowSteps: 1 },
    dark: { chars: ['k'], t: [], shadowSteps: 0 },
  },
  solids: [
    // Fuselage: chunky radial cowl tapering to a slim tail.
    { type: 'loft', mat: 'livery', profile: [
      [-14.6, 3.6, 2.8, 0.2], [-13.6, 4.9, 3.5, 0.3], [-11.5, 5.3, 3.8, 0.4], [-10, 5.0, 3.8, 0.5], [-8.5, 4.2, 3.6, 0.6],
      [-5, 3.9, 3.5, 0.6], [0, 3.6, 3.3, 0.5], [5, 2.9, 2.8, 0.4], [9, 2.0, 2.2, 0.3], [13, 1.3, 1.5, 0.3], [14.6, 0.7, 0.9, 0.3]] },
    // Spinner.
    { type: 'loft', mat: 'steel', profile: [[-16.4, 0.4, 0.4, 0.6], [-15.4, 1.5, 1.4, 0.5], [-14.2, 2.1, 1.9, 0.4], [-13.6, 1.6, 1.5, 0.4]] },
    // Bubble canopy.
    { type: 'loft', mat: 'glass', profile: [[-7.8, 0.5, 0.5, 3.0], [-6.6, 1.9, 1.5, 3.3], [-4, 2.3, 1.7, 3.5], [-1.2, 2.0, 1.5, 3.3], [0.6, 0.7, 0.7, 3.0]] },
    // Flame projectors on the cowl flanks.
    { type: 'loft', mat: 'steel', mirror: true, xc: 5.2, profile: [[-11.6, 0.6, 0.6, -0.4], [-11, 1.0, 0.95, -0.4], [-7.5, 1.0, 0.95, -0.4], [-6.6, 0.5, 0.5, -0.4]] },
    // Low wing: straight leading edge, tapered trailing edge, clipped tips.
    { type: 'slab', mat: 'livery', mirror: true, z0: -1.4, thick: 1.6, dihedral: 0.07, round: 0.7, poly: [
      [0, -6.2], [12, -5.4], [15.8, -4.4], [17.2, -3.0], [17.2, 0.8], [15.8, 2.0], [11, 3.0], [4, 5.2], [0, 6.0]] },
    // Tailplane and fin.
    { type: 'slab', mat: 'livery', mirror: true, z0: 0.2, thick: 1.0, round: 0.5, poly: [[0, 9.2], [5.6, 10.0], [7.6, 11.4], [7.6, 12.8], [6.4, 13.4], [0, 13.6]] },
    { type: 'fin', mat: 'livery', xc: 0, thick: 1.1, poly: [[7.2, 1.5], [11.5, 5.0], [14.6, 5.2], [14.6, 0.5]] },
  ],
  material(mat, x, y, z, solid) {
    const ax = Math.abs(x);
    const wing = solid.type === 'slab' && solid.z0 < 0;
    if (wing && ax >= 12.2 && ax <= 13.6) return 'band';
    if (wing) {
      // Lit leading-edge bevel (front 1.3 px of the chord) and a darker flap line near the trailing edge.
      const le = ax <= 12 ? -6.2 + (0.8 * ax) / 12 : -5.4 + ((ax - 12) / 5.2) * 2.4;
      if (y < le + 1.3) return 'liveryHi';
    }
    const fus = solid.type === 'loft' && mat === 'livery';
    if (fus && y > -8.6 && y < -7.6) return 'liveryLo';
    if (fus && y > -14.6 && y < -13.6) return 'liveryHi';
    // Shark grin across the cowl mouth (two offset rows of teeth) and the eyes behind it.
    if (fus && y >= -13.6 && y < -11.6 && z > 0.5 && ax < 4.5) return (Math.floor(x + 100) + Math.floor(y + 100)) % 2 ? 'char:T' : 'char:k';
    if (fus && y >= -10.6 && y < -9.6 && z > 0.5 && ax >= 2.6 && ax < 4.6) return (x < 0 ? x < -3.6 : x >= 3.6) ? 'char:T' : 'char:k';
    if (solid.type === 'slab' && solid.z0 < 0 && ax >= 12.2 && ax <= 13.6) return 'band';
    if (solid.type === 'loft' && mat === 'livery' && y >= 6.3 && y <= 7.6) return 'band';
    if (mat === 'steel' && solid.xc && y < -10.9) return 'dark';
    return mat;
  },
  header(bank) {
    return `id: v8s_plane_flamer_p1_${bank}
layer: L3_AirUnits
anchor: 17, 16
silhouette: true
tags: player, air, plane, flamer, p1, bank_${bank}
replaces: plane_flamer_p1_${bank}

# p2 MK-I Fire Shark, P1 Crimson. Drafted by draft/draft-planes.mjs (grid only); hand work in patch/overrides.

legend:
  . = transparent
  k = shared.outline
  0 = livery_red[0]
  1 = livery_red[1]
  2 = livery_red[2]
  3 = livery_red[3]
  4 = livery_red[4]
  s = steel[1]
  S = steel[2]
  L = steel[3]
  W = steel[4]
  g = glass[0]
  c = glass[2]
  C = glass[3]
  i = canvas_cream[2]
  I = canvas_cream[3]
  T = livery_ivory[4]
`;
  },
};
