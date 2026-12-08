// enemy_radar_spire, Track L (c-fort, task u1; reworked in wave 3 task q1 after the in-game review): a tall tapered
// lattice mast in red-oxide / ivory bands on a small dark-kerbed octagonal plinth, crowned by a wide ivory
// "bedspring" antenna that sweeps round. Rendered with an oblique lift so the banded south face of the mast shows;
// its hard shadow is baked onto the plinth and the runtime silhouette shadow carries it onto the ground.
// The legacy unit is one static sprite; under ?v8art=1 the V8_UNIT_RIGS `pulse` loop steps the antenna through
// RADAR_SWEEP_FRAMES poses (180° of sweep, the antenna is symmetric). Wreck: toppled mast lying across the plinth.

import { box, ngon, prism, rotZ, translate, type Mesh } from '../../mesh.ts';
import type { Decal, RenderSpec } from '../../render.ts';
import { M, burnt, fire, ringWall, scorch } from '../s2/parts.ts';

const CON = M('concrete');
/** Mast foot (model px) and height. */
const TX = -4, TY = -3, TOP = 26;
/** Antenna sweep poses (q1): frame k is rotated k * 180° / RADAR_SWEEP_FRAMES. */
export const RADAR_SWEEP_FRAMES = 8;

function pad(): Mesh {
  const m: Mesh = [];
  const oct = ngon(0, 0, 18, 18, 8, Math.PI / 8);
  m.push(...prism(oct, 0, 1.6, { ...CON, bias: 2 }));
  m.push(...ringWall(oct, 1.8, 0, 2.6, M('dark_metal', 0)));
  // red-oxide range markers on the south kerb
  for (const x of [-9, 6]) m.push(...box(x, 12.5, x + 3, 14.5, 1.6, 2, M('crane_oxide', 2)));
  // low cable trench to the lower right, where the tower shadow falls
  m.push(...box(5, 5, 13, 8, 1.6, 2.4, M('dark_metal', 1)));
  return m;
}

function mast(): Mesh {
  const m: Mesh = [];
  // stepped octagonal tiers: every tier top faces the sky and catches the key light, every tier face is in shade,
  // so the stack reads as height from straight above (a thin mast shows only its unlit south face)
  const tiers: [number, number, number, string][] = [[0, 7, 11, 'crane_oxide'], [7, 14, 8, 'livery_ivory'], [14, 21, 5.6, 'crane_oxide'], [21, TOP, 3.8, 'livery_ivory']];
  for (const [z0, z1, r, mat] of tiers) {
    m.push(...prism(ngon(TX, TY, r, r, 8, Math.PI / 8), z0, z1, { ...M(mat, mat === 'livery_ivory' ? 2 : 1), topScale: 0.92 }));
  }
  // gallery platform under the antenna
  m.push(...prism(ngon(TX, TY, 5, 5, 8, Math.PI / 8), TOP, TOP + 1.4, M('dark_metal', 2)));
  m.push(...box(TX - 1, TY - 1, TX + 1, TY + 1, TOP + 1.4, TOP + 3.5, M('dark_metal', 1)));
  return m;
}

const rect4 = (r: number): [number, number][] => [[TX - r, TY - r], [TX + r, TY - r], [TX + r, TY + r], [TX - r, TY + r]];

/** Bedspring antenna centred on the mast top, long axis along x before the sweep rotation. */
function antenna(rad: number): Mesh {
  const z0 = TOP + 3.5;
  const m: Mesh = [];
  // frame: dark back girder and the bright ivory reflector face tilted toward the sky
  m.push(...box(-14, -1.4, 14, 2, z0, z0 + 1.6, M('dark_metal', 1)));
  m.push(...prism([[-15, -4.5], [15, -4.5], [15, 1], [-15, 1]], z0 + 1.6, z0 + 3.6, { ...M('livery_ivory', 1), topScale: [0.96, 0.8] }));
  // dark dipole slots across the face
  for (let x = -12, i = 0; x <= 12.1; x += 4, i++) m.push(...box(x - 0.6, -3.4, x + 0.6, -0.4, z0 + 3.6, z0 + 3.8, M('dark_metal', 0)));
  // red feed horn
  m.push(...box(-1.4, 0.6, 1.4, 4, z0 + 0.5, z0 + 2.5, M('crane_oxide', 1)));
  return translate(rotZ(m, rad), [TX, TY, 0]);
}

/** Plinth and stepped tower (the antenna is a separate overlay pass, see radarAntenna). */
export function radarSpire(): Mesh {
  return [...pad(), ...mast()];
}

/** Antenna for sweep frame `frame` (0 = the static pose); rendered alone and pasted over the tower by the build. */
export function radarAntenna(frame = 0): Mesh {
  return antenna(Math.PI / 4 + (frame * Math.PI) / RADAR_SWEEP_FRAMES);
}

export const RADAR_SPEC: RenderSpec = { w: 56, h: 64, ax: 27, ay: 38, coverage: 6, contrast: 'punchy', maxColours: 16, shadowReach: 56, oblique: 0.5 };

export function radarWreck(): { mesh: Mesh; decals: Decal[] } {
  // stump plus the mast lying across the plinth toward the lower right
  const lift = TOP / 6 + 0.01;
  const stump = mast().filter((t) => Math.max(t.p[0][2], t.p[1][2], t.p[2][2]) <= lift);
  const fallen = burnt([...mast(), ...antenna(Math.PI / 4)].filter((t) => t.p[0][2] > lift), ['crane_oxide'], 99).map((t) => ({
    ...t,
    p: t.p.map((p) => {
      const h = p[2];
      return [p[0] + h * 0.55, p[1] + h * 0.55, 1.6 + (Math.abs(p[0] - TX) + Math.abs(p[1] - TY)) * 0.12] as [number, number, number];
    }) as typeof t.p,
  }));
  const m = [...burnt(pad(), ['concrete'], 3), ...burnt(stump, ['crane_oxide', 'livery_ivory'], 2), ...fallen];
  const decals: Decal[] = [scorch([TX, TY, 5], 'dark_metal', 2), fire([TX, TY, 5], true), fire([8, 8, 3]), fire([-8, 9, 3])];
  return { mesh: m, decals };
}
