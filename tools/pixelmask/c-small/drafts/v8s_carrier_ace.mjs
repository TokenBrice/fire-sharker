// u4 carrier ace planform (unit-local px, nose toward -y). Navy carrier fighter: big radial cowl with a yellow
// nose ring, inverted-gull wing (leading edge peaks at the fold) with a yellow band just inside the leading edge,
// long tapering rear fuselage, compact yellow-tipped tailplane.
const B = 'B', Y = 'Y', g = 'g', s = 's', w = 'w';
export default {
  base: 'v8s_carrier_ace',
  tag: 'carrier ace',
  canvas: { w: 28, h: 28, ax: 14, ay: 14 },
  legend: { B: 'ace_cobalt[2]', Y: 'marking_yellow[1]', g: 'glass[2]', s: 'livery_ivory[3]', w: 'livery_ivory[3]' }, // f1: spinner and frame on the ivory ramp too (steel + ivory broke the 16-colour cap)
  shapes: [
    // rear fuselage + tail
    { poly: [[-3.2, -6], [3.2, -6], [3.0, 2], [1.6, 9], [1.0, 13.2], [-1.0, 13.2], [-1.6, 9], [-3.0, 2]], mat: B },
    { poly: [[-1, 8.6], [-5.2, 9.2], [-6.2, 10.4], [-5.6, 12.2], [-1, 12.4]], mat: B, mirror: true },
    { poly: [[-6.4, 9.6], [-4.9, 9.4], [-4.9, 12.3], [-6.4, 11.8]], mat: Y, mirror: true },
    // gull wing: root LE (-3,-2.6) -> fold (-8.6,-5.2) -> tip (-14,-3.2); TE tip (-14,1.4) -> fold (-8.6,1.4) -> root (-3,3.6)
    { poly: [[-2.5, -2.6], [-8.6, -5.4], [-14.05, -3.4], [-14.05, 1.3], [-8.6, 1.5], [-2.5, 3.8]], mat: B, mirror: true },
    { poly: [[-3.0, -1.5], [-8.6, -4.2], [-13.2, -2.5], [-13.2, -1.3], [-8.6, -3.0], [-3.0, -0.3]], mat: Y, mirror: true, weight: 1.6 },
    // cowl: yellow ring crescent in front, navy cowl, steel spinner
    { ellipse: [0, -10.2, 4.1, 3.6], mat: Y, weight: 1.4 },
    { ellipse: [0, -8.6, 4.1, 3.4], mat: B },
    { ellipse: [0, -12.8, 1.3, 1.3], mat: s },
    // f1 (review n1 #5): pale-steel accents for the dark sea: a canopy frame round the glass and a pale roundel on
    // each outer wing panel
    { ellipse: [0, -2.6, 2.0, 3.1], mat: w, weight: 1.3 },
    { ellipse: [-10.6, -0.7, 1.25, 1.25], mat: w, mirror: true, weight: 1.6 },
    // canopy + rear frame
    { ellipse: [0, -2.6, 1.15, 2.3], mat: g, weight: 1.4 },
    { poly: [[-1, 0], [1, 0], [1, 1.2], [-1, 1.2]], mat: s },
  ],
};
