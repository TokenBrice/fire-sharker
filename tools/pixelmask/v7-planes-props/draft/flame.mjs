// p2 draft spec: HG-9 Torch Bulwark (wpn_flame), the heavy twin-prop gunship. 42x38, anchor (21,19) = hitbox.
// Central flame projector on the nose centreline (every wpn_flame emitter fires from x = 0), cheek projectors at
// x = +-6 (the Lv 5 pair), nacelles at x = +-13 with their prop discs at y = -14 (attach.json).
const LIVERY = { chars: ['0', '1', '2', '3', '4'], t: [-0.3, 0.22, 0.8, 0.95], shadowSteps: 2 };
export default {
  idBase: 'v8s_plane_flame_p1',
  canvas: [42, 38],
  anchor: [21, 19],
  rollDeg: [-40, -20, 0, 20, 40],
  persp: 0.009,
  lightRoll: 0.55,
  coverage: 4,
  stepEdge: 2.4,
  handFrames: ['b0'],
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
    { type: 'loft', mat: 'livery', profile: [
      [-16.6, 3.6, 2.6, 0.6], [-15, 5.0, 3.4, 0.8], [-12, 5.8, 3.9, 1.0], [-4, 6.2, 4.2, 1.2], [4, 5.8, 4.0, 1.1],
      [10, 4.4, 3.4, 0.9], [14, 3.0, 2.6, 0.8], [17, 1.6, 1.6, 0.6]] },
    { type: 'loft', mat: 'steel', profile: [[-19.6, 1.7, 1.6, 1.0], [-18.2, 1.7, 1.6, 1.0], [-17.6, 2.2, 2.0, 1.0], [-16.4, 2.2, 2.0, 1.0], [-15.8, 1.9, 1.8, 1.0], [-13.5, 1.9, 1.8, 1.0]] },
    { type: 'loft', mat: 'steel', mirror: true, xc: 6.4, profile: [[-15.6, 1.0, 1.0, 0.2], [-15, 1.25, 1.2, 0.2], [-10, 1.25, 1.2, 0.2], [-8.5, 0.6, 0.6, 0.2]] },
    { type: 'loft', mat: 'glass', profile: [[-12, 0.6, 0.5, 3.6], [-10.5, 2.2, 1.4, 4.0], [-7, 2.4, 1.5, 4.2], [-5, 2.0, 1.3, 4.0], [-3.8, 0.8, 0.6, 3.6]] },
    { type: 'loft', mat: 'livery', mirror: true, xc: 13, profile: [
      [-14.5, 2.6, 2.4, 0.2], [-12, 3.1, 2.9, 0.3], [-4, 3.0, 2.9, 0.3], [2, 2.6, 2.5, 0.2], [6, 1.6, 1.6, 0.1], [7.6, 0.6, 0.6, 0]] },
    { type: 'loft', mat: 'steel', mirror: true, xc: 13, profile: [[-16.6, 0.4, 0.4, 0.2], [-15.6, 1.5, 1.4, 0.2], [-14.4, 1.9, 1.8, 0.2]] },
    { type: 'slab', mat: 'livery', mirror: true, z0: -1.0, thick: 2.4, round: 0.9, poly: [
      [0, -8.6], [19, -8.0], [20.6, -7.0], [21, -5.0], [21, 2.5], [20, 4.0], [16, 4.6], [0, 5.4]] },
    { type: 'slab', mat: 'livery', mirror: true, z0: 0.6, thick: 1.2, round: 0.5, poly: [[0, 11.5], [9.5, 12.3], [11, 13.5], [11, 15.6], [9.8, 16.4], [0, 16.6]] },
    { type: 'fin', mat: 'livery', mirror: true, xc: 8, thick: 1.3, poly: [[10.5, 0.8], [14.5, 5.5], [17, 5.5], [17, 0.8]] },
  ],
  material(mat, x, y, z, solid) {
    const ax = Math.abs(x);
    const wing = solid.type === 'slab' && solid.z0 < 0;
    if (wing && ax >= 17.4 && ax <= 18.9) return 'band';
    if (wing) {
      const le = ax <= 19 ? -8.6 + (0.6 * ax) / 19 : -8.0 + ((ax - 19) / 2) * 3;
      if (y < le + 1.4) return 'liveryHi';
    }
    const fus = solid.type === 'loft' && mat === 'livery' && !solid.xc;
    const nac = solid.type === 'loft' && mat === 'livery' && solid.xc;
    if (nac && y < -12.2) return 'steel';
    if (fus && ax < 1.2 && y > -2.5 && y < 9) return 'steel';
    if (fus && y > 10.8 && y < 12.4) return 'band';
    if (fus && y > -14.4 && y < -13.4) return 'liveryLo';
    if (mat === 'steel' && !solid.xc && solid.profile[0][0] < -19 && y < -18.9 && ax < 1.1) return 'dark';
    if (mat === 'steel' && solid.xc === 6.4 && y < -14.6) return 'dark';
    if (mat === 'glass' && y > -9.2 && y < -8.4) return 'dark';
    return mat;
  },
  header(bank) {
    return `id: v8s_plane_flame_p1_${bank}
layer: L3_AirUnits
anchor: 21, 19
silhouette: true
tags: player, air, plane, flame, p1, bank_${bank}
replaces: plane_flame_p1_${bank}

# p2 HG-9 Torch Bulwark, P1 Crimson. Drafted by draft/draft-planes.mjs (grid only); hand work in patch/overrides.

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
