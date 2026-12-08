// u4 aegis ace planform (unit-local px, nose toward -y). Elite interceptor whose whole airframe is a heater shield
// flying point-first: the shield's point is the nose, its convex flanks sweep back to a flat trailing edge whose
// corners run out into two short tail horns. Obsidian field, a polished brass rim band just inside the edge, a
// brass chevron and spine (apex at the nose), and a glass canopy. (No glass exhausts: the relighter lights all glass about one
// centroid, which turned the canopy into a dark slot.)
// (Ogival curved flanks, black-and-gold fill and the flat horned trailing edge keep it apart from the ivory
// straight-edged mirage delta.)
const O = 'O', R = 'R', g = 'g';
const shield = (k) => [
  [-12.4, 11.2], [-10.4, 8.0], [-6, 8.0], [0, 8.4], [6, 8.0], [10.4, 8.0], [12.4, 11.2], [12.6, 2.0], [11.4, -2.6],
  [8.4, -7.0], [3.8, -10.8], [0, -13.6], [-3.8, -10.8], [-8.4, -7.0], [-11.4, -2.6], [-12.6, 2.0],
].map(([x, y]) => [x * k, (y + 0.4) * k - 0.4]);
export default {
  base: 'v8s_aegis_ace',
  tag: 'aegis ace',
  canvas: { w: 28, h: 28, ax: 14, ay: 14 },
  legend: { O: 'aegis_slate[2]', R: 'brass_bronze[3]', g: 'glass[2]' },
  shapes: [
    { poly: shield(1.0), mat: O },
    { poly: shield(0.87), mat: R, weight: 1.5 },
    { poly: shield(0.75), mat: O },
    // chevron (apex at the nose) and spine
    { poly: [[-9.0, 4.6], [0, -4.6], [9.0, 4.6], [9.0, 6.8], [0, -2.0], [-9.0, 6.8]], mat: R, weight: 1.4 },
    { poly: [[-1.3, -11.0], [1.3, -11.0], [1.6, 6.0], [-1.6, 6.0]], mat: R },
    // f1 (review n1): twin recessed thruster notches in the flat trailing edge: a slate well with a brass nozzle
    // lip, so the tail reads aerospace rather than heraldic (no new ramps: the frames sit at 14 colours)
    { poly: [[-5.6, 5.4], [-2.0, 5.4], [-2.0, 9.4], [-5.6, 9.4]], mat: O, mirror: true, weight: 1.6 },
    { poly: [[-5.0, 6.2], [-2.6, 6.2], [-2.6, 9.0], [-5.0, 9.0]], mat: R, mirror: true, weight: 1.7 },
    { ellipse: [0, -6.4, 1.15, 2.4], mat: g, weight: 1.5 },
  ],
};
