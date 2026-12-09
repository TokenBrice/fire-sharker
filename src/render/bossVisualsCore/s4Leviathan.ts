// v0.8 wave 4 task k4 — Core Sector 4 boss `boss_s4_twin_leviathan` (S-4 Twin-Hull Leviathan) at the v0.8 art standard.
//
// With `?v8art=1` (assets/sprites/core-s4-boss, tools/spritegen/buildCoreS4Boss.ts) the same sim parts carry a twin-hulled
// desert land-leviathan in deep blue-grey and dark steel with bone-white and signal-orange: two enormous armoured
// crawler hulls on huge tracks, joined by a bridging truss that carries the command castle, each hull with its own
// reactor core. Everything is drawn by a render-only overlay, per hull: animated tracks, sand plumes, long cast
// shadows, damage tiers per hull (from that hull's own turrets and core), stack smoke and lamps. When a hull's core dies
// the bridge breaks at that hull's joint and the dead hull becomes a dragged, burning wreck (yawed, tracks stopped, one
// thrown, ploughing sand) while the other fights on; the final wreck is both hulls broken with the bridge down between
// them, drawn whole as the hulk. Sim part offsets, phases and dismantle order are untouched.
//
// Flag off: `withV8CoreS4(legacy)` returns the legacy data unchanged (every getter falls through to the legacy spec).

import type {
  BossAnimatedLayerSpec,
  BossCoreVisualSpec,
  BossOverlayLayer,
  BossOverlaySprite,
  BossOverlayState,
  BossPartVisualSpec,
  BossScarLayerSpec,
  BossShadowPartSpec,
  BossTrackRutSpec,
  BossVisualSpec,
} from '../bossVisuals';
import type { SpriteId } from '../sprites/proceduralBakery';
import { isV8ArtEnabled } from '../v8art';
import { makeChainBlastPoints } from '../bossVisualsClassic/shared';

/** v0.8 pack sprite ids are outside the legacy `SpriteId` union. */
const sid = (id: string): SpriteId => id as SpriteId;

// ── Geometry mirrored from tools/spritegen/units/bossS4/*.ts (tests pin these) ───────────────────────────────────────

const P = 'boss_s4_twin_leviathan_';
/** Per hull: side sign, sprite tag, core part, fore and aft turret parts. */
export const V8_S4_HULLS = [
  { s: -1, t: 'l', core: `${P}core_l`, turrets: [`${P}turret_fl`, `${P}turret_rl`] },
  { s: 1, t: 'r', core: `${P}core_r`, turrets: [`${P}turret_fr`, `${P}turret_rr`] },
] as const;
/** Damage spots [x, y, radius, tier] — identical to `DAMAGE_SPOTS` in tools/spritegen/units/bossS4/damage.ts. */
export const V8_S4_DAMAGE_SPOTS: readonly (readonly [number, number, number, 1 | 2 | 3])[] = [
  [-60, -50, 6, 1], [-30, 40, 5, 1], [-66, 2, 6, 2], [-26, 22, 5, 2], [-56, 46, 7, 3], [-64, -32, 6, 3], [-40, -44, 6, 3],
  [62, -46, 5, 1], [28, -26, 5, 1], [66, -6, 6, 2], [58, 42, 6, 2], [32, 44, 7, 3], [64, 30, 6, 3], [48, -56, 6, 3],
];
/** Dead-hull drag (px south), track centres per side ([outer, inner] |x|), tread frames, plume frames. */
export const V8_S4_DRAG = 2;
export const V8_S4_TRACK_X = [82, 17] as const;
export const V8_S4_TRACK_FRAMES = 4;
export const V8_S4_PLUME_FRAMES = 6;
/** South end of the track runs (plumes leave from here), exhaust stacks (|x|, y), bridge joints (|x|), castle mast. */
const TRACK_END_Y = 58;
export const V8_S4_STACKS: readonly (readonly [number, number])[] = [[40, -51], [54, -51]];
const JOINT_X = 18;
const MAST = [3, -45] as const;
/** Defeat-sequence age at which the renderer swaps to the whole hulk. */
const HULK_AGE = 82;
const CORE_X = 34;

// ── Spec data ─────────────────────────────────────────────────────────────────────────────────────────────────────────

const V8_ANIMATED: readonly BossAnimatedLayerSpec[] = [];
const V8_SCARS: readonly BossScarLayerSpec[] = [];
const V8_SHADOWS: readonly BossShadowPartSpec[] = [];
const V8_RUTS: readonly BossTrackRutSpec[] = [
  { offsetX: -V8_S4_TRACK_X[0], startOffsetY: TRACK_END_Y, widthPx: 20, maxLengthPx: 160 },
  { offsetX: V8_S4_TRACK_X[0], startOffsetY: TRACK_END_Y, widthPx: 20, maxLengthPx: 160 },
];
const V8_BLASTS = makeChainBlastPoints(92, 120);

function v8Cores(legacy: readonly BossCoreVisualSpec[]): readonly BossCoreVisualSpec[] {
  return legacy.map((c) => ({
    ...c,
    shutter: { leftSpriteId: 'boss_s4_shutter_left', rightSpriteId: 'boss_s4_shutter_right', pocketHalfWPx: 9, maxVisibleH2x: 36, retractFactor: 0.9 },
    coreLightRgb: [1.0, 0.64, 0.2] as const,
    coreLightRadius2x: 104,
    coreLightIntensity: 0.48,
  }));
}
/** Live turrets aim through their 16-direction frames (the renderer adds recoil); wrecks are drawn by the overlay so
 *  they ride a dragged dead hull. */
function v8Parts(legacy: readonly BossPartVisualSpec[]): readonly BossPartVisualSpec[] {
  return legacy.map((p) => ({ ...p, aimsAtPlayer: true, hideWhenWrecked: true }));
}

// ── Overlay (render-only; pure function of the frame's boss state) ────────────────────────────────────────────────────

const POOL: BossOverlaySprite[] = [];
let used = 0;
let target: BossOverlaySprite[] = [];
function emit(id: string, x: number, y: number, layer: BossOverlayLayer, alpha = 1, additive = false, tint = 0xffffff): void {
  const existing = POOL[used];
  const o: BossOverlaySprite = existing ?? { id: sid(id), x, y, layer, alpha, additive, tint };
  if (existing) {
    o.id = sid(id); o.x = x; o.y = y; o.layer = layer; o.alpha = alpha; o.additive = additive; o.tint = tint;
  } else {
    POOL.push(o);
  }
  used++;
  target.push(o);
}

/** Small deterministic integer hash in [0, 1). */
function h01(n: number): number {
  let v = Math.imul(n ^ 0x5bd1e995, 0x27d4eb2d);
  v ^= v >>> 15;
  v = Math.imul(v, 0x165667b1);
  return ((v ^ (v >>> 13)) >>> 0) / 4294967296;
}
const mod = (a: number, n: number): number => ((a % n) + n) % n;

/** Puff column: `n` puffs cycling through 6 frames of `ticksPer` ticks, rising north and drifting east. */
function puffs(prefix: string, x: number, y: number, time: number, n: number, ticksPer: number, seed: number, layer: BossOverlayLayer, alpha: number, rise: number, drift: number): void {
  const frames = 6;
  const life = frames * ticksPer;
  for (let i = 0; i < n; i++) {
    const age = mod(time + (i * life) / n + seed * 7, life);
    const k = Math.min(frames - 1, Math.floor(age / ticksPer));
    const j = h01(seed * 31 + i + Math.floor((time + (i * life) / n + seed * 7) / life) * 13);
    emit(`${prefix}_${k}`, Math.round(x + age * drift + (j - 0.5) * 4), Math.round(y - age * rise), layer, alpha * (k >= frames - 2 ? 0.7 : 1));
  }
}

function fire(x: number, y: number, time: number, seed: number, big: boolean): void {
  const k = (Math.floor(time / 3) + seed) & 3;
  emit('v8b_s4_glow_amber', x, y - 4, 'top', (big ? 0.5 : 0.34) + 0.12 * h01(Math.floor(time / 3) * 7 + seed), true);
  emit(`v8b_s4_${big ? 'bigfire' : 'fire'}_${k}`, x, y, 'top');
}

function lamp(id: 'red' | 'white' | 'amber', x: number, y: number, on: boolean, glow = 1): void {
  if (!on) {
    emit('v8b_s4_lamp_off', x, y, 'top');
    return;
  }
  emit(`v8b_s4_lamp_${id}_on`, x, y, 'top');
  emit(id === 'red' ? 'v8b_s4_glow_red' : id === 'amber' ? 'v8b_s4_glow_amber' : 'v8b_s4_glow_lamp', x, y, 'top', (id === 'amber' ? 0.22 : 0.4) * glow, true);
}

/** Per-hull damage tier from that hull's own parts: a turret lost (1), both (2), its core under 40% (3). */
function hullTier(s: Readonly<BossOverlayState>, h: (typeof V8_S4_HULLS)[number]): number {
  let lost = 0;
  for (const id of h.turrets) if (!s.partAlive(id)) lost++;
  const core = s.partInfo?.(h.core);
  if (core && core.hpFrac < 0.4) return 3;
  if (!s.partInfo && s.scarTier >= 3 && lost >= 2) return 3;
  return lost >= 2 ? 2 : lost;
}

export function v8S4Overlay(s: Readonly<BossOverlayState>, out: BossOverlaySprite[]): void {
  used = 0;
  target = out;
  const t = s.time;
  const tick = s.tick;
  const dead = s.wreckAge >= 0;
  const age = dead ? s.wreckAge : 0;
  const hulk = dead && age >= HULK_AGE;
  const entering = !dead && s.entryTicksLeft > 0;
  const alive = V8_S4_HULLS.map((h) => !dead && s.partAlive(h.core));
  const tiers = V8_S4_HULLS.map((h, i) => (alive[i] ? hullTier(s, h) : 3));
  // a dead hull trails a little behind the one towing it and judders as it is dragged (fixed once both are dead)
  const drag = (i: number): number => (alive[i] ? 0 : V8_S4_DRAG + (dead ? 0 : (tick >> 4) & 1));
  const bridge = alive[0] && alive[1] ? 'intact' : alive[1] ? 'brk_l' : alive[0] ? 'brk_r' : 'wreck';

  if (hulk) {
    // the renderer draws the whole hulk; scorch on the sand under it, fires dying down in the wreck
    emit('v8b_s4_scorch_1', -40, 12, 'under', 0.85);
    emit('v8b_s4_scorch_0', 46, -12, 'under', 0.85);
    const fade = Math.max(0, 1 - (age - HULK_AGE) / 70);
    if (fade > 0) {
      const spots: readonly (readonly [number, number])[] = [[-46, -8], [40, 22], [-4, -18], [56, -42], [-30, 36]];
      for (let i = 0; i < spots.length; i++) {
        const [x, y] = spots[i]!;
        fire(x, y, t, 90 + i, i % 2 === 0);
        if (i % 2 === 0) puffs('v8b_s4_bigsoot', x + 4, y - 10, t, 2, 7, 100 + i, 'top', 0.9 * fade, 0.3, 0.2);
      }
    }
    target = [];
    return;
  }

  // ── Long hard ground shadows (projected from the meshes along the key light)
  for (let i = 0; i < 2; i++) {
    const h = V8_S4_HULLS[i]!;
    emit(alive[i] ? `v8b_s4_shadow_${h.t}` : `v8b_s4_shadow_dead_${h.t}`, 0, drag(i), 'shadow', 1);
  }
  emit(`v8b_s4_shadow_bridge_${bridge}`, 0, 0, 'shadow', 1);

  // ── Under the parts: the fallen bridge centre (wreck), plumes, tracks, hulls + damage tier, bridge
  if (bridge === 'wreck') emit('v8b_s4_bridge_wreck', 0, 0, 'under');
  for (let i = 0; i < 2; i++) {
    const h = V8_S4_HULLS[i]!;
    if (alive[i]) {
      // sand thrown back off the sprockets (heavier on the entrance and from the big outer runs)
      const a = entering ? 1 : 0.85;
      emit(`v8b_s4_plume_${mod((tick >> 1) + i * 3, V8_S4_PLUME_FRAMES)}`, h.s * V8_S4_TRACK_X[0], TRACK_END_Y, 'under', a);
      emit(`v8b_s4_plume_${mod((tick >> 1) + i * 3 + 2, V8_S4_PLUME_FRAMES)}`, h.s * V8_S4_TRACK_X[1], TRACK_END_Y, 'under', a * 0.7);
      // big billows of churned sand rolling off the outer runs, falling behind (south) and spreading outboard
      puffs('v8b_s4_bigdust', h.s * (V8_S4_TRACK_X[0] + 2), TRACK_END_Y + 4, t, 3, 5, 3 + i, 'under', a * 0.75, -0.55, h.s * 0.12);
      // tread plates advance one px per tick (the machine reverses north at the scroll speed; slower on the entrance)
      const f = mod(entering ? -(tick >> 1) : tick, V8_S4_TRACK_FRAMES);
      emit(`v8b_s4_track_${h.t}o_${f}`, h.s * V8_S4_TRACK_X[0], 0, 'under');
      emit(`v8b_s4_track_${h.t}i_${f}`, h.s * V8_S4_TRACK_X[1], 0, 'under');
    } else if (!dead) {
      // the dead hull ploughs sand at its bow as it is dragged
      emit(`v8b_s4_spray_${(tick >> 2) & 3}`, h.s * 46, 61 + drag(i), 'under', 0.9);
    }
  }
  for (let i = 0; i < 2; i++) {
    const h = V8_S4_HULLS[i]!;
    if (alive[i]) {
      emit(`v8b_s4_hull_${h.t}`, 0, 0, 'under');
      if (tiers[i]! > 0) emit(`v8b_s4_dmg_${h.t}_${tiers[i]}`, 0, 0, 'under');
    } else {
      emit(`v8b_s4_dead_${h.t}`, 0, drag(i), 'under');
    }
  }
  if (bridge !== 'wreck') emit(`v8b_s4_bridge_${bridge}`, 0, 0, 'under');

  // ── Over the hulls (under the live turrets): burnt-out turret sockets on a hull that still fights
  for (let i = 0; i < 2; i++) {
    const h = V8_S4_HULLS[i]!;
    if (!alive[i]) continue;
    for (let j = 0; j < 2; j++) if (!s.partAlive(h.turrets[j]!)) emit(`v8b_s4_turret_wreck_${j}`, h.s * 46, j === 0 ? 18 : -18, 'over');
  }

  // ── Stack smoke (thin and grey while healthy, black from tier 2), progressive fires per hull
  for (let i = 0; i < 2; i++) {
    const h = V8_S4_HULLS[i]!;
    if (!alive[i]) continue;
    for (let j = 0; j < V8_S4_STACKS.length; j++) {
      const [sx, sy] = V8_S4_STACKS[j]!;
      if (tiers[i]! >= 2) puffs('v8b_s4_soot', h.s * sx, sy - 3, t, 2, 7, 10 + i * 4 + j, 'top', 0.85, 0.32, 0.12);
      else puffs('v8b_s4_smoke', h.s * sx, sy - 3, t, 2, 6, 10 + i * 4 + j, 'top', entering ? 0.7 : 0.5, 0.35, 0.1);
    }
  }
  for (let i = 0; i < V8_S4_DAMAGE_SPOTS.length; i++) {
    const [x, y, r, k] = V8_S4_DAMAGE_SPOTS[i]!;
    const hi = x < 0 ? 0 : 1;
    if (alive[hi]) {
      if (k > tiers[hi]!) continue;
      if (k === 3) fire(x, y, t, i, r >= 7);
      if (k >= 2) puffs('v8b_s4_soot', x + 2, y - 4, t, 2, 7, 20 + i, 'top', 0.8, 0.3, 0.16);
      else puffs('v8b_s4_smoke', x, y - 2, t, 2, 6, 40 + i, 'over', 0.55, 0.35, 0.12);
    } else if (k === 3) {
      // the dead hull burns along its length, black smoke off the other wounds
      if (r >= 6) fire(x, y + drag(hi), t, 60 + i, r >= 7);
      puffs('v8b_s4_bigsoot', x + 4, y - 10 + drag(hi), t, 2, 7, 70 + i, 'top', 0.9, 0.3, 0.2);
    } else if (k === 2) {
      puffs('v8b_s4_soot', x + 2, y - 4 + drag(hi), t, 2, 7, 80 + i, 'top', 0.8, 0.3, 0.16);
    }
  }

  // ── The broken bridge spits sparks from the torn joint; the dead reactor pit smoulders
  if (bridge === 'brk_l' || bridge === 'brk_r') {
    const jx = bridge === 'brk_l' ? -JOINT_X - 2 : JOINT_X + 2;
    const cyc = Math.floor(t / 4);
    if (h01(cyc + 5) < 0.6) emit(`v8b_s4_spark_${mod(cyc, 3)}`, jx + Math.round((h01(cyc * 3) - 0.5) * 6), -30 + Math.round((h01(cyc * 7) - 0.5) * 22), 'top');
    if (h01(cyc + 9) < 0.35) emit(`v8b_s4_spark_${mod(cyc + 1, 3)}`, jx + (bridge === 'brk_l' ? -4 : 4), -14 + Math.round(h01(cyc * 5) * 10), 'top');
  }
  if (dead) {
    // the wreck pass draws the cores' exposed sprites at the sockets; burnt-out pits cover them
    emit('v8b_s4_core_dead', -CORE_X, 1, 'top');
    emit('v8b_s4_core_dead', CORE_X, 1, 'top');
  }

  // ── Lamps: red beacon on the castle mast, amber bow lamps on live hulls (fast during the entrance)
  if (!dead) {
    if (bridge !== 'wreck') lamp('red', MAST[0], MAST[1], (t % 60) < 14);
    for (let i = 0; i < 2; i++) {
      if (!alive[i]) continue;
      const sx = V8_S4_HULLS[i]!.s;
      const on = entering ? (t + i * 5) % 10 < 5 : (t + i * 20) % 40 < 8;
      lamp('amber', sx * 70, 54, on, entering ? 1.6 : 1);
      lamp('amber', sx * 24, 54, entering ? !on : on, entering ? 1.6 : 1);
    }
  }

  // ── Defeat: fires and sparks all over both hulls, debris thrown out
  if (dead) {
    const spots: readonly (readonly [number, number])[] = [[-46, -10], [40, 20], [-4, -20], [56, -42], [-30, 36], [62, 6], [-62, 20]];
    for (let i = 0; i < spots.length; i++) {
      const [x, y] = spots[i]!;
      fire(x, y, t, 90 + i, i % 2 === 0);
      if (i % 2 === 0) puffs('v8b_s4_bigsoot', x + 4, y - 10, t, 2, 7, 100 + i, 'top', 0.9, 0.3, 0.2);
    }
    const cyc = Math.floor(t / 6);
    if (h01(cyc + 77) < 0.55) emit(`v8b_s4_spark_${mod(Math.floor(t / 3), 3)}`, Math.round((h01(cyc * 9) - 0.5) * 170), Math.round((h01(cyc * 11) - 0.5) * 120), 'top');
    if (h01(cyc + 31) < 0.4) emit(`v8b_s4_debris_${mod(cyc, 4)}`, Math.round((h01(cyc * 3) - 0.5) * 220), Math.round((h01(cyc * 5) - 0.5) * 170), 'under');
  }
  target = [];
}

/** Id with no atlas entry: with the art on the overlay draws the hulls, so the renderer's single hull pass is skipped. */
export const V8_S4_NO_HULL = sid('v8b_s4_hull_none');

/** k4: legacy Core S4 spec with the flag off (every field falls through), the twin-hull leviathan rig with `?v8art=1`. */
export function withV8CoreS4(legacy: BossVisualSpec): BossVisualSpec {
  const cores = v8Cores(legacy.cores);
  const parts = v8Parts(legacy.parts);
  return {
    ...legacy,
    get hullSpriteId(): SpriteId {
      return isV8ArtEnabled() ? V8_S4_NO_HULL : legacy.hullSpriteId;
    },
    get animatedLayers(): readonly BossAnimatedLayerSpec[] {
      return isV8ArtEnabled() ? V8_ANIMATED : legacy.animatedLayers;
    },
    get scarLayers(): readonly BossScarLayerSpec[] {
      return isV8ArtEnabled() ? V8_SCARS : legacy.scarLayers;
    },
    get cores(): readonly BossCoreVisualSpec[] {
      return isV8ArtEnabled() ? cores : legacy.cores;
    },
    get parts(): readonly BossPartVisualSpec[] {
      return isV8ArtEnabled() ? parts : legacy.parts;
    },
    get shadowParts(): readonly BossShadowPartSpec[] {
      return isV8ArtEnabled() ? V8_SHADOWS : legacy.shadowParts;
    },
    get trackRuts(): readonly BossTrackRutSpec[] {
      return isV8ArtEnabled() ? V8_RUTS : legacy.trackRuts;
    },
    get chainBlastPoints(): readonly (readonly [number, number])[] {
      return isV8ArtEnabled() ? V8_BLASTS : legacy.chainBlastPoints;
    },
    get overlay(): BossVisualSpec['overlay'] {
      return isV8ArtEnabled() ? v8S4Overlay : legacy.overlay;
    },
    get hulkWhole(): boolean | undefined {
      return isV8ArtEnabled() ? true : legacy.hulkWhole;
    },
  };
}
