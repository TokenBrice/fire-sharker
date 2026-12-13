import {
  BOSS_S9_VISUAL_SPEC,
  S9_DAMAGE,
  S9_FISSURES,
  S9_FRACTURE_SLOPE,
} from '../../../../src/render/bossVisualsCore/s9AegisMonolith.ts';
import { blank, setPx } from '../bossS6/lib.ts';
import { renderChunk } from '../bossS7/damage.ts';
import {
  armor,
  flank,
  gold,
  hash,
  heat,
  ice,
  iron,
  line,
  mat,
  panel,
  patch,
  sbox,
  sides,
  spec,
  vent,
  type Decal,
  type Mesh,
  type Side,
} from '../bossS7/metalwork.ts';
import type { Machine } from '../bossS7/pack.ts';

const steel = 'crane_gunmetal', ochre = 'livery_ochre';

/**
 * Dedicated 54x14 6-frame plasma tether arc bridging core_l (-27, 0) <-> core_r (+27, 0):
 *  - 1 px white core (livery_ivory[4])
 *  - 2 px cyan/amber aura (amber on port half, cyan on starboard half)
 *  - core end blooms at x=0..4 and x=49..53
 */
function conduit(k: number) {
  const w = 54, h = 14;
  const f = blank(w, h);
  let prev = 7;
  for (let x = 0; x < w; x++) {
    const seg = Math.floor(x / 5);
    const frac = (x % 5) / 5;
    const v = hash(seg, k * 7 + 13) * (1 - frac) + hash(seg + 1, k * 7 + 13) * frac;
    const env = Math.sin((x / (w - 1)) * Math.PI);
    const y = Math.max(2, Math.min(h - 3, 7 + Math.round((v - 0.5) * 8 * env)));
    const aura = x < (w >> 1) ? heat : ice;
    for (let j = Math.min(prev, y) - 2; j <= Math.max(prev, y) + 2; j++) {
      if (j < 0 || j >= h) continue;
      const dist = Math.abs(j - y);
      if (dist === 0) setPx(f, x, j, 'livery_ivory', 4);
      else if (dist === 1) setPx(f, x, j, aura, 3);
      else if (dist === 2) setPx(f, x, j, aura, 2);
    }
    prev = y;
  }
  // Core end blooms anchored on both core sockets (-27 and +27).
  for (const [bx, ramp] of [[2, heat], [w - 3, ice]] as const) {
    for (let y = 3; y <= 10; y++) for (let x = bx - 2; x <= bx + 2; x++) {
      if (x < 0 || x >= w) continue;
      const d = Math.hypot(x - bx, y - 7);
      if (d <= 1.2) setPx(f, x, y, 'livery_ivory', 4);
      else if (d <= 2.4) setPx(f, x, y, ramp, 3);
      else if (d <= 3.2) setPx(f, x, y, ramp, 2);
    }
  }
  return f;
}

/** 4-frame broken sparking tether stub whipping inward from a lone surviving core. */
function brokenStub(side: Side, k: number) {
  const w = 26, h = 14;
  const f = blank(w, h);
  const ramp = side < 0 ? heat : ice;
  let prev = 7;
  for (let i = 0; i < 18; i++) {
    const x = side < 0 ? i : w - 1 - i;
    const u = i / 17;
    const y = Math.max(2, Math.min(h - 3, 7 + Math.round(Math.sin(u * 4.5 + k * 1.57) * 4 * u)));
    for (let j = Math.min(prev, y) - 1; j <= Math.max(prev, y) + 1; j++) {
      const dist = Math.abs(j - y);
      if (dist === 0) setPx(f, x, j, u < 0.72 ? 'livery_ivory' : ramp, u < 0.72 ? 4 : 3);
      else setPx(f, x, j, ramp, 2);
    }
    prev = y;
  }
  return f;
}

/** 4-frame electric rail contact sparks beneath sliding pods. */
function railSparks(k: number) {
  const f = blank(23, 19);
  for (let j = 0; j < 6; j++) {
    const a = j * Math.PI / 3 + 0.36 * k;
    for (let r = 2 + k; r <= 6 + k; r++) {
      const x = 11 + Math.round(r * Math.cos(a)), y = 9 + Math.round(r * Math.sin(a));
      setPx(f, x, y, heat, r < 4 + k ? 4 : 3);
    }
  }
  return f;
}

/** Detached leaning bastion tower chunk (rendered at ±6° = ±0.1047 rad). */
function bastionChunk(s: Side): Mesh {
  const m = panel(0, 0, 44, 58, 0, 16, iron, -1, 3, steel);
  m.push(...panel(0, -10, 32, 26, 16, 26, steel, -1, 2, ochre));
  m.push(...vent(0, 12, 20, 4, 16, gold));
  m.push(...sbox(s * 12 - 3, -24, s * 12 + 3, 24, 16, 20, mat(ochre, 0)));
  return m;
}

/** Sheared central plasma transformer bridge chunk. */
function bridgeChunk(): Mesh {
  const m = panel(0, 0, 50, 26, 0, 10, iron, -1, 2, steel);
  m.push(...panel(0, 0, 36, 12, 10, 15, steel, 0, 1.5, gold));
  m.push(...sbox(-14, -3, -4, 3, 15, 17, mat(heat, 1)));
  m.push(...sbox(4, -3, 14, 3, 15, 17, mat(ice, 1)));
  return m;
}

export function monolith(): Machine {
  const hull: Mesh = [], decals: Decal[] = [];

  // Central armored transformer trench bridging the twin cores at (±27, 0).
  hull.push(...panel(0, 0, 104, 72, 0, 10, steel, -2, 3));
  for (const y of [-32, 30]) {
    hull.push(...panel(0, y, 88, 14, 6, 15, iron, -1, 2, gold));
    for (let x = -16; x <= 16; x += 6) hull.push(...sbox(x - 1, y - 5, x + 1, y + 5, 15, 17, mat(steel)));
  }
  hull.push(...panel(0, 0, 56, 16, 14, 19, iron, -3, 2, steel));

  for (const s of sides) {
    // Main twin keeps centered cleanly to cradle cores at (±27, 0) and rear turrets at (±54, -18).
    const x = 36 * s;
    hull.push(...panel(x, -1, 58, 124, 0, 16, iron, -1, 4, steel));
    hull.push(...panel(x, 45, 48, 34, 7, 23, steel, -1, 3, ochre));
    hull.push(...vent(x, 48, 24, 5, 23, steel));
    for (const dx of [-16, 16]) hull.push(...panel(x + dx, 47, 7, 32, 17, 25, iron, -1, 1.4, gold));

    // Widened outer rear turret barbette bastion firmly supporting turret_rl/rr at (±54, -18).
    hull.push(...panel(s * 62, -20, 38, 56, 2, 22, steel, -1, 3, ochre));
    hull.push(...vent(s * 73, -24, 12, 7, 22, iron));
    for (const y of [-42, -6]) decals.push(patch(s * 68 - 4, y, 8, 2, 23, ochre, 3));
    for (const dx of [-15, 15]) {
      decals.push(patch(x + dx - 2, -62, 4, 15, 49, iron, 1));
      for (let j = 0; j < 3; j++) decals.push(patch(x + dx - 2, -60 + j * 5, 4, 2, 49, steel, 3));
    }
    for (const y of [40, 52]) for (const dx of [-16, 16]) {
      decals.push(patch(x + dx - 1, y, 3, 3, 25, iron, 0), patch(x + dx - 1, y, 3, 1, 25, ochre, 3));
    }

    // Dedicated horizontal armored slide-rail apron under each pod's 8 px outward stroke (±44..±52, +14).
    hull.push(...panel(s * 56, 14, 56, 44, 1, 15, iron, -2, 3, steel));
    // Twin bright machined steel slide rails at y = +6 and y = +22 spanning x = ±32..±76.
    for (const y of [6, 22]) {
      hull.push(...panel(s * 54, y, 48, 7, 15, 22, steel, 0, 1.5, gold));
      decals.push(line(s * 34, y - 1, s * 74, y - 1, 22, steel, 4));
      decals.push(line(s * 34, y + 1, s * 74, y + 1, 22, iron, 0));
    }
    // Rail cross-ties & ochre hazard chevrons marking the pod's outward 8 px slide stroke.
    for (let j = 0; j < 7; j++) {
      const u = s * (36 + 6 * j);
      hull.push(...sbox(u - 1, 9, u + 1, 19, 15, 17, mat(steel)));
      for (const y of [-4, 28]) for (let w = 0; w < 3; w++) decals.push(line(u + w, y, u + w - 3, y + 5, 15, ochre, 4));
    }
    // Outer hydraulic bumper stop at x = ±74, y = +14.
    hull.push(...panel(s * 76, 14, 10, 26, 14, 24, ochre, -1, 1.5, iron));

    // Terraced upper bastion citadel & embrasures above cores (±27, 0).
    hull.push(...armor(flank(s, [[12, -55], [22, -68], [52, -68], [62, -55], [62, -8], [44, 8], [16, 8], [12, -6]]), 14, 32, iron, -1, 3, steel));
    hull.push(...panel(x, -48, 42, 31, 28, 43, steel, -1, 3, ochre));
    hull.push(...vent(x, -51, 20, 4, 43, gold));
    for (const dx of [-15, 15]) hull.push(...panel(x + dx, -54, 9, 28, 32, 49, iron, 0, 1.5, steel));
    for (const dx of [-9, 0, 9]) {
      decals.push(patch(x + dx - 3, -41, 7, 5, 43, iron, 0));
      decals.push(patch(x + dx - 2, -40, 5, 2, 43, s < 0 ? heat : ice, 2));
    }
    // Core surround platform centered at x = ±27, y = 0.
    hull.push(...panel(s * 27, 0, 32, 68, 21, 34, iron, -1, 2.5, steel));
    hull.push(...panel(s * 14, -12, 7, 44, 27, 38, steel, -1, 1.5, gold));
    for (const y of [-28, -21, -14, -7, 0, 7]) decals.push(patch(s * 14 - 2, y, 4, 3, 38, s < 0 ? heat : ice, 2));
    hull.push(...vent(s * 27, 24, 16, 4, 34, steel));
    hull.push(...panel(s * 8, 0, 5, 44, 14, 22, steel, -1, 1, ochre));
    for (const y of [-20, -15, -10, 10, 15, 20]) decals.push(patch(s * 5 - 1, y, 3, 3, 17, s < 0 ? heat : ice, 1));
  }

  return {
    stage: 9,
    rig: BOSS_S9_VISUAL_SPEC,
    damage: S9_DAMAGE,
    fissures: S9_FISSURES,
    hull,
    decals,
    width: 202,
    height: 154,
    mountZ: 38,
    coreZ: 43,
    fracture: S9_FRACTURE_SLOPE,
    colors: { paint: steel, trim: ochre, signal: ice, facets: 12 },
    batteries: [
      ['pl', 'shield'],
      ['pr', 'shield'],
      ['trl', 'twin'],
      ['trr', 'twin'],
    ],
    extras(add) {
      for (let k = 0; k < 6; k++) add('arc_' + k, conduit(k), 'fx', 27, 7);
      for (let k = 0; k < 4; k++) {
        add('stub_l_' + k, brokenStub(-1, k), 'fx', 13, 7);
        add('stub_r_' + k, brokenStub(1, k), 'fx', 13, 7);
        add('rail_spark_' + k, railSparks(k), 'fx');
      }
      // 3 detached wreck chunks: two leaning bastion halves (±6° = ±0.1047 rad) + sheared transformer bridge.
      add('piece_bastion_l', renderChunk(bastionChunk(-1), spec(58, 72), -0.1047, 91), 'piece');
      add('piece_bastion_r', renderChunk(bastionChunk(1), spec(58, 72), 0.1047, 92), 'piece');
      add('piece_bridge', renderChunk(bridgeChunk(), spec(60, 38), 0.14, 93), 'piece');
    },
  };
}
