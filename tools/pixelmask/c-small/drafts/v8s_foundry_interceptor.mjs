// u4 foundry interceptor planform (unit-local px, nose toward -y). Heavy twin-engine industrial fighter: straight
// square-tipped rust wing with yellow hazard tips, a rust fuselage behind a blunt gunmetal (steel ramp) nose, two
// stubby gunmetal engine cowls jutting ahead of the wing (gunmetal exhaust fairings behind it), and a rust H-tail with
// gunmetal end-plate fins. Rust owns the big masses so it never goes grey-on-grey over steel decks.
const R = 'R', G = 'G', Y = 'Y', g = 'g';
export default {
  base: 'v8s_foundry_interceptor',
  tag: 'foundry interceptor',
  canvas: { w: 28, h: 28, ax: 14, ay: 14 },
  legend: { R: 'rust[2]', G: 'steel[2]', Y: 'marking_yellow[1]', g: 'glass[2]' },
  shapes: [
    // wing + hazard tips
    { poly: [[-2, -3.6], [-13.6, -1.8], [-13.6, 3.2], [-2, 4.8]], mat: R, mirror: true },
    { poly: [[-13.7, -1.9], [-11.4, -2.3], [-11.4, 3.5], [-13.7, 3.3]], mat: Y, mirror: true, weight: 1.4 },
    // H-tail
    { poly: [[-1.5, 8.4], [-6.6, 8.6], [-6.6, 11.2], [-1.5, 11.4]], mat: R, mirror: true },
    { poly: [[-7.6, 7.4], [-6.0, 7.4], [-6.0, 12.4], [-7.6, 12.4]], mat: G, mirror: true },
    // fuselage: gunmetal nose, rust body
    { poly: [[-2.0, -11.8], [2.0, -11.8], [2.6, -8], [2.6, 3], [1.8, 11.8], [-1.8, 11.8], [-2.6, 3], [-2.6, -8]], mat: R },
    { poly: [[-2.0, -11.8], [2.0, -11.8], [2.6, -8], [2.6, -6.4], [-2.6, -6.4], [-2.6, -8]], mat: G },
    // engine nacelles: gunmetal exhaust fairing behind the wing, gunmetal cowl ahead of it
    { poly: [[-8.8, 3.6], [-5.2, 3.6], [-5.4, 6.6], [-6.4, 7.8], [-7.6, 7.8], [-8.6, 6.6]], mat: G, mirror: true },
    { poly: [[-8.6, -7.0], [-5.4, -7.0], [-4.5, -5.6], [-4.5, -2.6], [-9.5, -2.6], [-9.5, -5.6]], mat: G, mirror: true },
    { ellipse: [0, -4.4, 1.2, 2.2], mat: g, weight: 1.4 },
  ],
};
