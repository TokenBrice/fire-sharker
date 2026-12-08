// u4 cryo interceptor planform (unit-local px, nose toward -y). Arctic jet with forward-swept wings (tips ahead of
// the roots), long needle nose, small tailplane and twin canted fins. Ice-white airframe with high-contrast dark
// markings: anti-glare nose panel, dark wingtip arrowheads and mid-span bands, dark
// tailplane tips, fins and exhaust, so it never vanishes on snow.
const I = 'I', d = 'd', g = 'g';
export default {
  base: 'v8s_cryo_interceptor',
  tag: 'cryo interceptor',
  canvas: { w: 28, h: 28, ax: 14, ay: 14 },
  legend: { I: 'cryo_frost[2]', d: 'dark_metal[1]', g: 'glass[2]' },
  shapes: [
    // forward-swept wing: root LE (-2,2) -> tip LE (-12.6,-4.6); tip TE (-12.6,-1.6) -> root TE (-2,7)
    { poly: [[-1.5, 1.0], [-13.0, -5.4], [-13.0, -1.0], [-1.5, 7.6]], mat: I, mirror: true },
    { poly: [[-9.6, -3.4], [-13.1, -5.6], [-13.1, -0.8], [-9.6, 1.8]], mat: d, mirror: true, weight: 1.3 },
    // dark chordwise band at mid-span (reads as a black stripe across each white wing)
    { poly: [[-5.6, -1.4], [-7.0, -2.2], [-7.0, 4.1], [-5.6, 5.0]], mat: d, mirror: true, weight: 1.3 },
    // tailplane (dark-tipped) + twin fins
    { poly: [[-1.5, 8.6], [-6.4, 10.6], [-6.4, 12.4], [-1.5, 12.0]], mat: I, mirror: true },
    { poly: [[-4.6, 9.6], [-6.5, 10.5], [-6.5, 12.5], [-4.6, 12.3]], mat: d, mirror: true, weight: 1.3 },
    { poly: [[-2.4, 6.0], [-1.5, 6.0], [-2.2, 12.6], [-3.4, 12.6]], mat: d, mirror: true, weight: 1.4 },
    // fuselage needle
    { poly: [[0, -14], [1.3, -11], [2.2, -6], [2.3, 4], [1.8, 12.6], [-1.8, 12.6], [-2.3, 4], [-2.2, -6], [-1.3, -11]], mat: I },
    { poly: [[0, -14], [1.2, -11], [1.5, -8.6], [-1.5, -8.6], [-1.2, -11]], mat: d, weight: 1.3 },
    { poly: [[-1.2, 11.2], [1.2, 11.2], [1.2, 13.2], [-1.2, 13.2]], mat: d },
    { ellipse: [0, -5.6, 1.15, 2.4], mat: g, weight: 1.4 },
  ],
};
