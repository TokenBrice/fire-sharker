import {
  BOSS_S7_VISUAL_SPEC,
  S7_DAMAGE,
  S7_FISSURES,
  S7_FRACTURE_SLOPE,
  S7_GRATES,
  S7_TRACKS,
} from '../../../../src/render/bossVisualsCore/s7MagmaBehemoth.ts';
import { render } from '../../render.ts';
import { blank, setPx } from '../bossS6/lib.ts';
import { renderChunk, smoke } from './damage.ts';
import {
  armor,
  bearing,
  disc,
  flank,
  gold,
  hash,
  heat,
  iron,
  line,
  mat,
  mirrorOutline,
  panel,
  patch,
  ring,
  sbox,
  sides,
  spec,
  vent,
  type Decal,
  type Mesh,
  type Side,
} from './metalwork.ts';
import type { Machine } from './pack.ts';

const oxide = 'crane_oxide', ash = 'foundry_iron', slate = 'aegis_obsidian';

/** 8-frame wide retractable slag-skid tread belt with staggered steel cleats. */
function belt(k: number) {
  const m = panel(0, 0, 30, 58, 0, 5, ash, -1, 1.8, iron);
  const shift = (k * 0.5) % 4;
  for (let y = -26 + shift; y < 26; y += 4) {
    const w = Math.abs(y) > 22 ? 11 : 14;
    m.push(...sbox(-w, y, w, y + 2, 5, 6.2, mat(iron)));
    for (const s of sides) m.push(...sbox(s * 9 - 1.2, y, s * 9 + 1.2, y + 2, 6.2, 6.7, mat(ash, 1)));
  }
  return render(m, spec(34, 66));
}

function kiln(s: Side) {
  const m = bearing(0, 0, 5, 12, ash, oxide, 8);
  m.push(...disc(0, 0, 8.8, 7, 8, mat(heat, 2), {}, 10));
  for (let x = -6; x <= 6; x += 4) m.push(...sbox(x - 1, -7, x + 1, 7, 8, 10, mat(iron)));
  m.push(...sbox(s * 10 - 1, -4, s * 10 + 1, 4, 6, 9, mat(oxide, 1)));
  return m;
}

/** 4-frame molten slag pour pulsing down from a live kiln opening. */
function kilnPour(k: number) {
  const f = blank(22, 26);
  const cx = 11;
  for (let y = 2; y < 24; y++) {
    const u = (y - 2) / 22;
    const halfW = (2.8 + 4.4 * Math.sin(u * Math.PI * 0.85)) * (0.88 + 0.14 * Math.sin(y * 0.6 + k * 1.57));
    const sway = Math.sin(y * 0.35 + k * 1.57) * 1.5;
    for (let x = Math.floor(cx + sway - halfW); x <= Math.ceil(cx + sway + halfW); x++) {
      const e = Math.abs(x - (cx + sway)) / Math.max(1, halfW);
      if (e > 1) continue;
      if (u > 0.78 && hash(x, y, k + 17) < (u - 0.78) * 2.5) continue;
      setPx(f, x, y, heat, e < 0.35 ? 4 : e < 0.7 ? 3 : 2);
    }
  }
  return f;
}

/** 3-frame Phase-3 pulsing magma-crack fissure overlay spanning the caldera hull. */
function magmaFissure(k: number) {
  const w = 148, h = 124, ax = w >> 1, ay = h >> 1;
  const f = blank(w, h);
  const branches: readonly (readonly (readonly [number, number])[])[] = [
    [[-64, -18], [-48, -10], [-30, -18], [-16, -6], [-6, -24], [6, -42]],
    [[64, -12], [48, -2], [32, 10], [18, 22], [8, 42], [-2, 54]],
    [[-56, 26], [-38, 18], [-22, 28], [-10, 44]],
  ];
  for (let b = 0; b < branches.length; b++) {
    const pts = branches[b]!;
    for (let i = 0; i + 1 < pts.length; i++) {
      const [x0, y0] = pts[i]!, [x1, y1] = pts[i + 1]!;
      const steps = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0)) * 2;
      for (let s = 0; s <= steps; s++) {
        const x = Math.round(ax + x0 + ((x1 - x0) * s) / steps);
        const y = Math.round(ay + y0 + ((y1 - y0) * s) / steps);
        const hot = ((s + k * 4 + b * 3) % 9) < 5;
        setPx(f, x, y, heat, hot ? 4 : 3);
        setPx(f, x + 1, y, heat, hot ? 3 : 2);
        if (k === 1 || hot) setPx(f, x, y + 1, oxide, 3);
      }
    }
  }
  return f;
}

/** Detached armored corner outrigger/tread pod chunk for S7 breakup. */
function detachedPod(s: Side): Mesh {
  const m = panel(0, 0, 26, 46, 0, 12, oxide, -1, 2.6, iron);
  m.push(...bearing(-s * 6, 0, 16, 10, ash, iron, 8));
  m.push(...panel(s * 5, 0, 14, 34, 6, 14, slate, -1, 1.8, oxide));
  m.push(...sbox(-4, -18, 4, -14, 12, 14, mat(oxide, 1)));
  return m;
}

export function behemoth(): Machine {
  const hull: Mesh = [], decals: Decal[] = [];

  // Heavy splayed armored outriggers on toothed rotary joints straddling wide slag-skid treads.
  for (const [x, y] of S7_TRACKS) {
    const sx = Math.sign(x) as Side, sy = Math.sign(y);
    const arm: [number, number][] = [[34, 4], [62, 4], [94, 24], [95, 52], [68, 59], [36, 37]];
    hull.push(...armor(flank(sx, arm.map(([u, v]) => [u, sy * v])), 1, 14, slate, -1, 3.2, iron));
    hull.push(...panel(sx * 78, y, 28, 52, 8, 18, oxide, -1, 3, iron));
    hull.push(...bearing(sx * 70, y, 23, 12, ash, iron, 8), ...disc(sx * 70, y, 5.5, 24, 25, mat(oxide), { ts: 0.7 }, 8));
    for (const j of [-19, 19]) {
      decals.push(patch(sx * 78 - 6, y + j, 12, 2, 18, ash, 1));
      decals.push(patch(sx * 78 - 6, y + j + 2, 12, 1, 18, oxide, 3));
    }
    for (const j of [-10, -4, 2, 8]) decals.push(patch(sx * 85 - 2, y + j, 4, 2, 18, oxide, 1));
    decals.push(patch(sx * 70 - 2, y - 1, 4, 2, 25, ash, 1));
    for (const j of [-1, 1]) {
      decals.push(line(sx * 54, sy * 16 + j, sx * 66, sy * 25 + j, 14, slate, j < 0 ? 3 : 0));
    }
  }

  // Enlarged hexagonal furnace converter hull (>= 22,000 opaque px) + armored bow ingot crusher.
  hull.push(...armor(mirrorOutline([[0, -72], [38, -65], [66, -32], [67, 26], [38, 60], [0, 65]]), 0, 16, ash, -1, 4, iron));
  hull.push(...armor(mirrorOutline([[0, -64], [32, -58], [60, -26], [60, 22], [34, 53], [0, 58]]), 13, 22, oxide, -2, 3));
  hull.push(...panel(0, 57, 74, 18, 5, 17, ash, -1, 2.2, iron));
  for (let x = -28; x <= 28; x += 8) hull.push(...panel(x, 62, 6, 13, 7, 19, slate, -1, 1, iron));

  for (const s of sides) {
    // Broadened mid-flank stabilizer sponsons & heat-sink louvers.
    hull.push(...panel(s * 72, -1, 34, 26, 0, 12, iron, -1, 2.4, ash));
    hull.push(...panel(s * 82, -1, 14, 30, 6, 18, oxide, -2, 2.2));
    hull.push(...vent(s * 82, -1, 10, 5, 18, ash));
    hull.push(...armor(flank(s, [[17, -42], [34, -45], [65, -24], [64, -4], [46, 10], [22, -5]]), 19, 26, oxide, -1, 3));
    hull.push(...armor(flank(s, [[14, 10], [42, 4], [58, 18], [50, 40], [30, 48], [14, 40]]), 17, 26, slate, -2, 3, oxide));
    // Lagged manifold pipes and gold-hot conduit seams.
    for (const dx of [0, 5]) {
      const x = s * (7 + dx);
      hull.push(...panel(x, -43, 4, 38, 22, 27, ash, 0, 1));
      decals.push(line(x, -59, x, -28, 27, heat, 2));
    }
    for (let j = 0; j < 4; j++) {
      const u = s * (32 + j * 5);
      decals.push(line(u, -39 + j * 3, u - s * 3, -34 + j * 3, 26, oxide, 4));
    }
  }

  hull.push(...vent(0, -48, 15, 7, 25, ash));
  for (const s of sides) {
    for (let j = 0; j < 3; j++) {
      const x = s * (24 + j * 4);
      decals.push(line(x, -28 + j * 2, x - s * 3, -22 + j * 2, 27, oxide, 1));
      decals.push(line(x + s, -28 + j * 2, x - s * 2, -22 + j * 2, 27, oxide, 3));
    }
    for (const y of [-20, 20]) decals.push(patch(15 * s - 1, y - 1, 3, 2, 34, ash, 4));
  }

  hull.push(...armor(ring(0, 0, 33, 8), 20, 30, slate, -2, 4, iron));
  hull.push(...armor(ring(0, 0, 28, 8), 29, 34, oxide, -1, 2));
  for (const [x, y] of S7_GRATES) {
    hull.push(...vent(x, y, 18, 5, 26, ash, true));
    for (let j = -6; j <= 6; j += 3) decals.push(patch(x - 6, y + j, 12, 1, 29, heat, j ? 3 : 4));
  }

  const cover = panel(0, 0, 24, 23, 0, 6, slate, -1, 3, iron);
  for (const y of [-5, 0, 5]) cover.push(...sbox(-8, y - 1, 8, y + 1, 6, 7, mat(oxide)));

  return {
    stage: 7,
    rig: BOSS_S7_VISUAL_SPEC,
    damage: S7_DAMAGE,
    fissures: S7_FISSURES,
    hull,
    decals,
    width: 216,
    height: 160,
    mountZ: 31,
    coreZ: 38,
    fracture: S7_FRACTURE_SLOPE,
    colors: { paint: oxide, trim: ash, signal: heat, facets: 8 },
    batteries: [['tfl', 'mortar'], ['tfr', 'mortar'], null, null],
    fixedPart: kiln,
    extras(add) {
      for (let k = 0; k < 8; k++) add('tread_' + k, belt(k), 'track');
      for (let k = 0; k < 4; k++) add('pour_' + k, kilnPour(k), 'fx', 11, 4);
      for (let k = 0; k < 3; k++) add('fissure_' + k, magmaFissure(k), 'fx');
      for (let k = 0; k < 6; k++) add('ash_' + k, smoke(k, 'foundry_iron', k < 2 ? 4 : 3, 20), 'fx');
      add('cover', render(cover, spec(28, 30)), 'shutter');
      const ember = blank(3, 5);
      for (let y = 0; y < 5; y++) setPx(ember, 1, y, heat, y < 3 ? 3 : 4);
      add('ember', ember, 'fx');
      // 3 detached wreck chunks: two armored corner tread pods + one blasted kiln dome.
      add('piece_pod_l', renderChunk(detachedPod(-1), spec(44, 62), -0.18, 71), 'piece');
      add('piece_pod_r', renderChunk(detachedPod(1), spec(44, 62), 0.16, 72), 'piece');
      add('piece_kiln', renderChunk(kiln(-1), spec(36, 36), -0.26, 73), 'piece');
    },
  };
}
