import {
  BOSS_S10_VISUAL_SPEC,
  S10_BOOMS,
  S10_DAMAGE,
  S10_FISSURES,
  S10_FRACTURE_SLOPE,
  S10_PIVOT,
} from '../../../../src/render/bossVisualsCore/s10CrimsonSovereign.ts';
import { lathe, rotY, rotZ } from '../../mesh.ts';
import { render, silhouette } from '../../render.ts';
import { alphaAt, blank, clearPx, setPx } from '../bossS6/lib.ts';
import { renderChunk } from '../bossS7/damage.ts';
import {
  armor,
  bearing,
  disc,
  flank,
  gold,
  gunmetal,
  heat,
  ice,
  iron,
  line,
  mat,
  mirrorOutline,
  panel,
  patch,
  sbox,
  sides,
  slab,
  spec,
  vent,
  type Decal,
  type Mesh,
  type Side,
} from '../bossS7/metalwork.ts';
import type { Machine } from '../bossS7/pack.ts';

const black = 'aegis_obsidian', red = 'livery_red';

function pylon(s: Side) {
  const m = bearing(0, 0, 4, 10, black, gold, 6);
  m.push(...armor(flank(s, [[-4, 8], [-6, -3], [3, -16], [7, -12], [5, 7]]), 4, 10, red, -1, 1.6, gold));
  m.push(...disc(0, 0, 5.5, 10, 13, mat(heat, 1), { ts: 0.62 }, 8));
  m.push(...panel(s * 2, 10, 6, 9, 5, 10, gold, 0, 1));
  return m;
}

/** 4-frame unfolding dorsal pylon bay collar & energizing plasma vane halo (phaseIndex >= 1). */
function pylonUnfold(k: number) {
  const f = blank(26, 26);
  const c = 13;
  const open = 3 + k * 2;
  // Sliding armored bay doors retracting left & right.
  for (const s of sides) {
    const x0 = c + s * open - (s < 0 ? 4 : 0);
    for (let y = c - 7; y <= c + 7; y++) for (let x = x0; x < x0 + 4; x++) {
      if (x < 1 || x >= 25) continue;
      setPx(f, x, y, x === x0 || x === x0 + 3 ? gold : black, x === x0 ? 3 : 2);
    }
  }
  // Rising energy collar & emitter petals.
  const r = 3.5 + k * 1.6;
  for (let y = 0; y < 26; y++) for (let x = 0; x < 26; x++) {
    const d = Math.hypot(x - c, y - c);
    if (d <= r && d >= r - 2.2) setPx(f, x, y, heat, k >= 2 ? 4 : 3);
  }
  return f;
}

/** A fan of armoured flight feathers turned in model space about the outer wing pivot. */
function wing(s: Side, k: number) {
  const m = armor(flank(s, [[-10, -11], [29, -28], [31, -18], [13, 14], [-10, 26]]), 0, 6, black, -1, 2, gold);
  for (let i = 0; i < 3; i++) {
    const u = 6 + i * 9, v = 18 - i * 11;
    m.push(...armor(flank(s, [[u - 10, v - 11], [u + 6, v - 18], [u + 6, v - 10], [u - 10, v + 5]]), 4, 9,
      i === 1 ? black : red, -1, 1.6, gold));
  }
  m.push(...slab(flank(s, [[-5, -3], [27, -23], [24, -17], [-5, 3]]), 7, 10, mat(gold)));
  return render(rotZ(m, -s * k * 0.29), spec(100, 96, 50, 54));
}

function plume(k: number, jet: boolean) {
  const h = jet ? 48 : 25;
  const f = blank(23, h);
  for (let y = 0; y < h; y++) {
    const u = (h - 1 - y) / h;
    const shock = Math.cos(0.46 * y + k * Math.PI / 2);
    const radius = (1 - u) * (8.2 + shock * 1.6);
    for (let x = 0; x < f.w; x++) {
      const d = Math.abs(x - 11 + u * Math.sin(y + k));
      if (d > radius) continue;
      const v = (1 - u) * (1 - d / 11) + shock * 0.13;
      setPx(f, x, y, jet ? heat : ice, v > 0.58 ? 4 : v > 0.24 ? 3 : 2);
    }
  }
  return f;
}

function trail(k: number) {
  const f = blank(7, 64);
  for (let i = 0; i < 64; i++) {
    const x = Math.round(3 + Math.sin(i / 9 + k * Math.PI / 2));
    const phase = (i + k * 3) % 12;
    if (i < 28 && phase < 3) continue;
    for (let j = -1; j <= (i < 32 ? 0 : 1); j++) setPx(f, x + j, i, 'ship_foam', phase < 5 ? 1 : 3);
  }
  return f;
}

/** 4-frame stratospheric cumulus cloud puff (entry bank, thruster wisps & death cloud plunge). */
function cloudPuff(i: number) {
  const r = [6, 9, 12, 15][i]!;
  const s = r * 2 + 6;
  const f = blank(s, s);
  const c = s / 2;
  const blobs: [number, number, number][] = [[0, 0, 1], [-0.48, 0.22, 0.62], [0.5, 0.18, 0.65], [0.1, -0.44, 0.54]];
  for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) {
    let inside = false, lit = 0;
    for (const [bx, by, br] of blobs) {
      const d = Math.hypot(x - (c + bx * r), y - (c + by * r)) / (br * r);
      if (d <= 1) { inside = true; lit = Math.max(lit, -((x - (c + bx * r)) + (y - (c + by * r))) / (br * r)); }
    }
    if (!inside) continue;
    if (lit > 0.45) setPx(f, x, y, 'livery_ivory', 4);
    else if (lit > -0.35) setPx(f, x, y, 'canvas_cream', 3);
    else setPx(f, x, y, 'livery_ivory', lit > -0.85 ? 3 : 2);
  }
  return f;
}

/** 3-frame Phase-3 crimson overdrive heat-vein lines pulsing across the Sovereign hull. */
function heatVeins(k: number) {
  const w = 184, h = 136, ax = w >> 1, ay = h >> 1;
  const f = blank(w, h);
  const paths: readonly (readonly (readonly [number, number])[])[] = [
    [[-14, -46], [-24, -24], [-42, -12], [-74, -20], [-92, -10]],
    [[14, -46], [24, -24], [42, -12], [74, -20], [92, -10]],
    [[-16, 12], [-34, 24], [-58, 30], [-76, 18]],
    [[16, 12], [34, 24], [58, 30], [76, 18]],
    [[0, -56], [0, -28], [0, 26], [0, 56]],
  ];
  for (let p = 0; p < paths.length; p++) {
    const pts = paths[p]!;
    for (let i = 0; i + 1 < pts.length; i++) {
      const [x0, y0] = pts[i]!, [x1, y1] = pts[i + 1]!;
      const steps = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0)) * 2;
      for (let s = 0; s <= steps; s++) {
        const x = Math.round(ax + x0 + ((x1 - x0) * s) / steps);
        const y = Math.round(ay + y0 + ((y1 - y0) * s) / steps);
        const pulse = ((s + k * 5 + p * 3) % 12) < 6;
        setPx(f, x, y, pulse ? heat : red, pulse ? 4 : 3);
        setPx(f, x + 1, y, pulse ? red : heat, 3);
      }
    }
  }
  return f;
}

/** 4-frame tumbling/falling imperial command crown piece (like S6's piece_crown). */
function crownPiece(k: number) {
  const m: Mesh = [
    ...armor(mirrorOutline([[0, -24], [11, -12], [18, 6], [14, 18], [0, 22]]), 0, 12, black, -1, 2.2, gold),
    ...armor(mirrorOutline([[0, -18], [8, -6], [10, 10], [0, 16]]), 12, 18, red, -1, 1.5, gold),
    ...sbox(-2, -10, 2, 8, 18, 21, mat(heat, 1)),
  ];
  const spin = [0, 0.42, 0.92, 1.48][k]!;
  const roll = [0, 0.28, 0.58, 0.88][k]!;
  let rotated = m;
  if (roll) rotated = rotY(rotated, roll, 0);
  if (spin) rotated = rotZ(rotated, spin, 0, 0);
  return renderChunk(rotated, { ...spec(52, 56), maxColours: 20 }, 0, 100 + k);
}

/** Detached swept tail fin chunk for S10 breakup. */
function finChunk(s: Side): Mesh {
  const m = armor(flank(s, [[-12, 18], [8, -22], [14, -18], [10, 16], [-4, 24]]), 0, 10, red, -1, 2, gold);
  m.push(...slab(flank(s, [[-4, 12], [7, -14], [5, 10], [-2, 16]]), 10, 12, mat(black, -1)));
  return m;
}

export function sovereign(): Machine {
  const hull: Mesh = [], decals: Decal[] = [];

  // Enlarged flagship hull (234x172, >= 26,000 opaque px — decisively the largest boss in the game!).
  for (const [x, y] of S10_BOOMS) {
    const s = Math.sign(x) as Side;
    // Broad cranked delta wing glove spanning ±115 px with heavier leading/trailing armor skirts.
    hull.push(...armor(flank(s, [
      [8, -46], [56, -52], [92, -52], [115, -38], [115, 6], [100, 34], [72, 50], [16, 68],
    ]), 0, 10, black, -2, 3.2, gold));
    hull.push(...armor(flank(s, [
      [18, -36], [70, -42], [108, -36], [102, 8], [70, 34], [24, 40],
    ]), 9, 14, red, -2, 2.5));
    hull.push(...armor(flank(s, [
      [24, 14], [86, -8], [106, -4], [88, 28], [60, 44], [22, 54],
    ]), 8, 15, iron, -1, 2, black));
    for (let i = 0; i < 3; i++) {
      const u = 68 + 11 * i, v = 26 - 10 * i;
      hull.push(...armor(flank(s, [[u, v - 12], [u + 13, v - 24], [u + 13, v - 14], [u, v]]), 11, 17, red, -1, 1.4, gold));
    }
    hull.push(...bearing(s * 91, -20, 17, 10, black, gold, 10));
    hull.push(...vent(s * 91, -20, 11, 4, 18, gold));
    // Twin oversized main engine nacelles, ringed throats and heavy tapered fairings.
    hull.push(...lathe([[y - 4, 9.5], [-42, 13.5], [4, 16.5], [32, 12.5], [46, 4], [48, 0.8]], 22, {
      cx: x, cz: 12, mat: black, rz: 0.82, bias: -1,
    }));
    for (const j of [-52, -44, -2, 30]) {
      hull.push(...lathe([[j, j < -30 ? 12 : 15.5], [j + 3, j < -30 ? 12.5 : 15.5]], 18, {
        cx: x, cz: 12, mat: gold, rz: 0.95,
      }));
    }
    hull.push(...panel(x, -41, 16, 14, 15, 23, red, -1, 1.5));
    hull.push(...panel(s * 29, 2, 25, 52, 11, 20, red, -2, 3, gold));
    // Armored trailing-edge thruster cowling apron behind the booms.
    hull.push(...panel(s * 68, -46, 36, 18, 2, 12, gunmetal, -1, 2, iron));

    // Gold-edged pylon hatch seals, nacelle vents and rank stripes.
    const px = 28 * s;
    for (const j of [-3, 0, 3]) decals.push(patch(x - 4, -41 + j, 8, 2, 23, red, 0));
    decals.push(patch(px - 6, 5, 12, 2, 28, black, 0));
    for (const j of [-4, 4]) decals.push(patch(px + j - 1, 2, 2, 8, 28, gold, 3));
    for (const j of [0, 4]) decals.push(line(s * 28, -56 + j, s * 38, -60 + j, 21, gold, 3));
    for (const j of [0, 3]) decals.push(line(s * 70, 2 + j, s * 84, -6 + j, 15, black, j ? 0 : 3));

    // Swept vertical tail fins framing the three-spired command crown.
    hull.push(...armor(flank(s, [[14, -32], [35, -75], [42, -71], [38, -26], [24, -6]]), 9, 21, red, -1, 2, gold));
    hull.push(...slab(flank(s, [[22, -30], [35, -62], [33, -32], [24, -20]]), 21, 22, mat(black, -2)));
    for (let i = 0; i < 3; i++) decals.push(line(s * 68, -28 + i * 4, s * 78, -30 + i * 4, 14, gold, i === 1 ? 2 : 4));
  }

  // Tall vaulted command spine & imperial prow ram reaching y = -82..+78.
  hull.push(...armor(mirrorOutline([[0, -82], [9, -72], [15, -50], [28, -32], [27, 30], [11, 68], [0, 78]]), 0, 22, black, -1, 3.2, gold));
  hull.push(...armor(mirrorOutline([[0, -70], [10, -44], [21, -24], [21, 30], [0, 70]]), 20, 27, red, -2, 3));
  for (const s of sides) {
    hull.push(...armor(flank(s, [[6, -34], [18, -64], [24, -48], [18, -24], [10, -18]]), 18, 33, black, -1, 1.8, gold));
    hull.push(...vent(s * 14, -41, 9, 4, 33, red, true));
    for (let i = 0; i < 3; i++) {
      const y = 21 + i * 11, w = 20 - i * 3;
      hull.push(...armor(flank(s, [[0, y + 7], [w, y - 3], [w - 2, y + 5], [0, y + 17]]), 25, 31, i % 2 ? black : red, -1, 1.5, gold));
    }
  }
  hull.push(...armor(mirrorOutline([[0, -66], [8, -48], [9, -27], [0, -14]]), 24, 37, black, -1, 1.8, gold));
  hull.push(...armor(mirrorOutline([[0, -52], [5, -38], [0, -25]]), 36, 39, red, 0, 1));
  hull.push(...slab(mirrorOutline([[0, 52], [7, 59], [0, 76]]), 23, 33, mat(gold), { ts: 0.67 }));
  decals.push(patch(-1, -44, 2, 13, 39, heat, 4));

  return {
    stage: 10,
    rig: BOSS_S10_VISUAL_SPEC,
    damage: S10_DAMAGE,
    fissures: S10_FISSURES,
    hull,
    decals,
    width: 234,
    height: 172,
    mountZ: 28,
    coreZ: 36,
    fracture: S10_FRACTURE_SLOPE,
    colors: { paint: red, trim: gold, signal: heat, facets: 10 },
    batteries: [
      ['wfl', 'sovereign_twin'],
      ['wfr', 'sovereign_twin'],
      ['wrl', 'sovereign_lance'],
      ['wrr', 'sovereign_lance'],
      null,
      null,
    ],
    fixedPart: pylon,
    extras(add, deck) {
      for (let k = 0; k < 4; k++) {
        for (const s of sides) {
          const name = `wing_${s < 0 ? 'l' : 'r'}_${k}`;
          const wPanel = wing(s, k);
          add(name, wPanel, 'wing', 50, 54);
          // Knock out overlap at the pivot so the cloud deck never double-darkens.
          const mask = silhouette(wPanel);
          const originX = (deck.w >> 1) + s * S10_PIVOT[0] - 50;
          const originY = (deck.h >> 1) + S10_PIVOT[1] - 54;
          for (let j = 0; j < mask.h; j++) for (let i = 0; i < mask.w; i++) {
            if (alphaAt(deck, originX + i, originY + j)) clearPx(mask, i, j);
          }
          add(name + '_shadow', mask, 'shadow', 50, 54);
        }
        add('thruster_' + k, plume(k, false), 'fx', 11, 24);
        add('afterburner_' + k, plume(k, true), 'fx', 11, 47);
        add('trail_' + k, trail(k), 'fx', 3, 63);
        add('pylon_unfold_' + k, pylonUnfold(k), 'fx');
        add('cloud_' + k, cloudPuff(k), 'fx');
        add('piece_crown_' + k, crownPiece(k), 'piece');
      }
      for (let k = 0; k < 3; k++) add('heatvein_' + k, heatVeins(k), 'fx');
      add('piece_fin_l', renderChunk(finChunk(-1), spec(38, 56), -0.22, 105), 'piece');
      add('piece_fin_r', renderChunk(finChunk(1), spec(38, 56), 0.22, 106), 'piece');
    },
  };
}
