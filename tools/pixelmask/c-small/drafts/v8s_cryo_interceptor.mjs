// u4 cryo interceptor planform (unit-local px, nose toward -y). Arctic jet with forward-swept wings (tips ahead of
// the roots), long needle nose, small tailplane and twin canted fins. Ice-white airframe with high-contrast dark
// markings: anti-glare nose panel, dark wingtip arrowheads and mid-span bands, dark
// tailplane tips, fins and exhaust, so it never vanishes on snow.
const I = 'I', d = 'd', g = 'g', o = 'o';
export default {
  base: 'v8s_cryo_interceptor',
  tag: 'cryo interceptor',
  canvas: { w: 28, h: 28, ax: 14, ay: 14 },
  legend: { I: 'cryo_frost[2]', d: 'dark_metal[1]', g: 'glass[2]', o: 'livery_orange[2]' },
  shapes: [
    // forward-swept wing: root LE (-2,2) -> tip LE (-12.6,-4.6); tip TE (-12.6,-1.6) -> root TE (-2,7)
    { poly: [[-1.5, 1.0], [-13.0, -5.4], [-13.0, -1.0], [-1.5, 7.6]], mat: I, mirror: true },
    { poly: [[-9.6, -3.4], [-13.1, -5.6], [-13.1, -0.8], [-9.6, 1.8]], mat: d, mirror: true, weight: 1.3 },
    // dark chordwise band at mid-span (reads as a black stripe across each white wing)
    { poly: [[-5.6, -1.4], [-7.0, -2.2], [-7.0, 4.1], [-5.6, 5.0]], mat: d, mirror: true, weight: 1.3 },
    // f1 (review n1 #2): arctic-orange wing roots so the jet keeps a warm mass on Stage 9 snow (matches glacier_gunship)
    { poly: [[-1.5, 1.0], [-4.1, -0.4], [-4.1, 6.4], [-1.5, 7.6]], mat: o, mirror: true, weight: 1.2 },
    // tailplane (dark-tipped) + twin fins; f1: tips chunkier (1-px 45° tips were spindly)
    { poly: [[-1.5, 8.4], [-6.9, 10.2], [-6.9, 12.8], [-1.5, 12.2]], mat: I, mirror: true },
    { poly: [[-4.4, 9.4], [-7.0, 10.1], [-7.0, 12.9], [-4.4, 12.5]], mat: d, mirror: true, weight: 1.3 },
    { poly: [[-2.4, 6.0], [-1.5, 6.0], [-2.2, 12.6], [-3.4, 12.6]], mat: d, mirror: true, weight: 1.4 },
    // fuselage needle
    { poly: [[0, -14], [1.3, -11], [2.2, -6], [2.3, 4], [1.8, 12.6], [-1.8, 12.6], [-2.3, 4], [-2.2, -6], [-1.3, -11]], mat: I },
    { poly: [[0, -14], [1.2, -11], [1.5, -8.6], [-1.5, -8.6], [-1.2, -11]], mat: d, weight: 1.3 },
    { poly: [[-1.2, 11.2], [1.2, 11.2], [1.2, 13.2], [-1.2, 13.2]], mat: d },
    // f1: dark dorsal spine from the canopy to the tail (dark_metal: a navy ramp pushed the frames past 16 colours)
    { poly: [[-0.95, -1.6], [0.95, -1.6], [0.95, 10.0], [-0.95, 10.0]], mat: d, weight: 1.3 },
    { ellipse: [0, -5.6, 1.15, 2.4], mat: g, weight: 1.4 },
  ],
};
