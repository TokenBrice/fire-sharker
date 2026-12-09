// v0.8 (`?v8art=1`, wave 4 k1) rig for the Core Sector 1 boss `boss_s1_colossus` (assets/sprites/core-s1-boss,
// tools/spritegen/buildCoreS1Boss.ts): a land battleship on four track units — a ship-shaped armoured hull in dark
// gunmetal with a red-oxide superstructure, bright plate bevels and hazard markings, four corner turrets (low
// triple-gun front pair, superfiring howitzer rear pair) round a raised armoured core housing, a stern engine block
// with two stacks, an offset bridge tower and an AA platform. The visual reaches far beyond the collision parts; every
// sim part stays exactly where the sim puts it.
//
// The Core bosses keep their legacy data in the main `BossVisualSpec` table (src/render/bossVisuals.ts).
// `withCoreS1V8` wraps that legacy spec: with the flag off every field is the legacy value (byte-identical); with the
// flag on the layered fields switch to this rig's data and the render-only overlay below. Legacy sprite ids keep
// resolving through the pack's `replaces` / `dirSets`, so most v8 entries only move offsets.
//
// Overlay (pure function of the frame's boss state): ground shadow that leads the hull in during the entrance, track
// dust, stack exhaust (black and heavy in the charge phase), the traversing AA mount, lamps (mast beacon, bow
// blinkers, headlights on entry, alarm beacons once the armour is broken), smoke / soot / fires by damage tier,
// burning barbettes, and the defeat sequence (fires, sparks, debris, scorch under the hulk).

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

/** v0.8 pack sprite ids (assets/sprites/core-s1-boss) are outside the legacy `SpriteId` union. */
const sid = (id: string): SpriteId => id as SpriteId;

// ── Rig geometry (mirrors tools/spritegen/units/bossS1/*.ts; tests pin them) ────────────────────────────────────────

/** Track unit centres (screen px from the boss origin). */
export const V8_S1_TRACKS: readonly (readonly [number, number])[] = [[-92, 54], [92, 54], [-92, -40], [92, -40]];
export const V8_S1_TRACK_L = 56;
/** Ground shadow offset (screen px, lower-right). */
export const V8_S1_GROUND_SHADOW = [9, 11] as const;
/** Damage spots [x, y, radius, tier] — identical to `DAMAGE_SPOTS` in tools/spritegen/units/bossS1/damage.ts. */
export const V8_S1_DAMAGE_SPOTS: readonly (readonly [number, number, number, 1 | 2 | 3])[] = [
  [-52, 34, 6, 1], [50, -24, 5, 1], [-26, -52, 5, 1],
  [38, 44, 7, 2], [-62, -30, 6, 2], [8, -58, 6, 2], [-30, 56, 6, 2],
  [56, 18, 8, 3], [-44, 2, 7, 3], [30, -44, 7, 3], [-6, 70, 6, 3], [-66, 46, 6, 3],
];
/** Render-only machinery — identical to `MACHINE` in tools/spritegen/units/bossS1/hull.ts. */
export const V8_S1_MACHINE = {
  stacks: [[-20, -64], [20, -64]],
  aa: [-48, -46],
  mast: [53, -51],
  headlights: [[-46, 63], [46, 63]],
  blinkers: [[-40, 84], [40, 84]],
  alarms: [[-42, -34], [42, 28]],
} as const;
export const V8_S1_TURRETS = [
  'boss_s1_colossus_turret_fl', 'boss_s1_colossus_turret_fr', 'boss_s1_colossus_turret_rl', 'boss_s1_colossus_turret_rr',
] as const;
const TURRET_XY: readonly (readonly [number, number])[] = [[-24, 14], [23, 14], [-24, -16], [23, -16]];
/** Defeat-sequence age at which the hulk replaces the hull. */
const HULK_AGE = 82;
/** Ticks per tread frame shift (`tickShift` 1 = 2 ticks per frame). */
export const V8_S1_TREAD_SHIFT = 1;

const TREADS: readonly SpriteId[] = ['boss_s1_treads_0', 'boss_s1_treads_1', 'boss_s1_treads_2', 'boss_s1_treads_3'];
const V8_ANIMATED: readonly BossAnimatedLayerSpec[] = V8_S1_TRACKS.map(([x, y]) => ({
  frames: TREADS, offsetX: x, offsetY: y, mirrorX: false, tickShift: V8_S1_TREAD_SHIFT, placement: 'under_hull' as const,
}));
const V8_SCARS: readonly BossScarLayerSpec[] = [
  { tierSprites: ['boss_s1_hull_scar_1', 'boss_s1_hull_scar_2', 'boss_s1_hull_scar_3'], offsetX: 0, offsetY: 0, mirrorX: false },
];
const V8_SHADOWS: readonly BossShadowPartSpec[] = [];
const V8_RUTS: readonly BossTrackRutSpec[] = [
  { offsetX: -92, startOffsetY: 82, widthPx: 24, maxLengthPx: 200 },
  { offsetX: 92, startOffsetY: 82, widthPx: 24, maxLengthPx: 200 },
];
const V8_ARCS: readonly (readonly [number, number])[] = [...TURRET_XY, [0, 0], [-60, -8], [60, -8]];
const V8_BLASTS = makeChainBlastPoints(88, 76);

function v8Cores(legacy: readonly BossCoreVisualSpec[]): readonly BossCoreVisualSpec[] {
  return legacy.map((c) => ({
    ...c,
    ...(c.shutter ? { shutter: { ...c.shutter, pocketHalfWPx: 12, maxVisibleH2x: 44, retractFactor: 0.88 } } : {}),
    coreLightRadius2x: 120,
    coreLightIntensity: 0.5,
  }));
}
function v8Parts(legacy: readonly BossPartVisualSpec[]): readonly BossPartVisualSpec[] {
  return legacy.map((p) => ({ ...p, aimsAtPlayer: true }));
}

// ── Overlay ────────────────────────────────────────────────────────────────────────────────────────────────────────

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

/** Puff column: `n` puffs cycling through 6 frames of `ticksPer` ticks, rising (-y) and drifting right. */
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

function fire(x: number, y: number, time: number, seed: number, big: boolean, layer: BossOverlayLayer = 'top'): void {
  const k = (Math.floor(time / 3) + seed) & 3;
  emit('v8b_s1_glow_amber', x, y - 4, layer, (big ? 0.5 : 0.34) + 0.12 * h01(Math.floor(time / 3) * 7 + seed), true);
  emit(`v8b_s1_${big ? 'bigfire' : 'fire'}_${k}`, x, y, layer);
}

function lamp(id: 'red' | 'white' | 'amber', x: number, y: number, on: boolean, glow = 1): void {
  if (!on) {
    emit('v8b_s1_lamp_off', x, y, 'top');
    return;
  }
  emit(`v8b_s1_lamp_${id}_on`, x, y, 'top');
  emit(id === 'red' ? 'v8b_s1_glow_red' : id === 'amber' ? 'v8b_s1_glow_amber' : 'v8b_s1_glow_lamp', x, y, 'top', (id === 'amber' ? 0.22 : 0.4) * glow, true);
}

/** AA mount direction (16 frames): a slow scan across the northern sky arc, with pauses. */
function aaDir(t: number): number {
  const a = Math.sin(t / 170) + 0.35 * Math.sin(t / 53);
  return mod(Math.round(a * 3.2), 16);
}

export function v8S1Overlay(s: Readonly<BossOverlayState>, out: BossOverlaySprite[]): void {
  used = 0;
  target = out;
  const t = s.time;
  const tick = s.tick;
  const dead = s.wreckAge >= 0;
  const age = dead ? s.wreckAge : 0;
  const hulk = dead && age >= HULK_AGE;
  const tier = dead ? 3 : s.scarTier;
  const entering = !dead && s.entryTicksLeft > 0;
  const charge = !dead && s.phaseIndex >= 2;
  let turretsUp = 0;
  if (!dead) for (let i = 0; i < V8_S1_TURRETS.length; i++) if (s.partAlive(V8_S1_TURRETS[i]!)) turretsUp++;

  // ── Ground shadow: hard, offset lower-right beyond the tracks; it arrives first during the entrance (leading the
  //    hull down the road) and settles under the machine.
  if (!hulk) {
    const lead = entering ? Math.min(34, Math.round(s.entryTicksLeft * 0.3)) : 0;
    emit('v8b_s1_shadow', V8_S1_GROUND_SHADOW[0], V8_S1_GROUND_SHADOW[1] + lead, 'shadow', entering ? 0.92 : 0.85);
  }

  // ── Track dust kicked up off the south ends of the four units (thick on the entrance and in the charge phase)
  if (!dead) {
    const heavy = entering || charge;
    for (let i = 0; i < V8_S1_TRACKS.length; i++) {
      const [x, y] = V8_S1_TRACKS[i]!;
      if (!heavy && i >= 2) continue; // only the leading units throw dust while cruising
      puffs('v8b_s1_dust', x + (i & 1 ? 3 : -3), y + V8_S1_TRACK_L / 2 + 2, t, heavy ? 3 : 2, heavy ? 5 : 7, 3 + i, 'under', heavy ? 0.55 : 0.3, -0.5, i & 1 ? 0.14 : -0.14);
    }
  } else if (age < 70) {
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + 0.4;
      emit(`v8b_s1_bigdust_${mod(Math.floor(age / 10) + i, 6)}`, Math.round(Math.cos(a) * (96 + age * 0.4)), Math.round(Math.sin(a) * (80 + age * 0.3)), 'under', 0.6 * (1 - age / 70));
    }
  }
  if (hulk) {
    emit('v8b_s1_scorch_1', -36, 24, 'under', 0.85);
    emit('v8b_s1_scorch_0', 44, -24, 'under', 0.85);
  }

  if (!dead) {
    // ── Stack exhaust: grey smoke cruising, black and heavy (with flame flicker) in the charge phase
    for (let i = 0; i < V8_S1_MACHINE.stacks.length; i++) {
      const [x, y] = V8_S1_MACHINE.stacks[i]!;
      if (charge || entering) emit(`v8b_s1_exhaust_${mod((tick >> 1) + i, 3)}`, x, y + 1, 'over', 0.9);
      puffs(charge || tier >= 2 ? 'v8b_s1_bigsoot' : 'v8b_s1_soot', x + 1, y - 4, t, charge ? 4 : 3, charge ? 5 : 7, 11 + i, 'over', 0.85, 0.42, 0.22);
    }
    // ── AA mount scans the sky (knocked out at tier 3: stuck, smoking)
    const [ax, ay] = V8_S1_MACHINE.aa;
    emit(`v8b_s1_aa_d${String(tier >= 3 ? 6 : aaDir(t)).padStart(2, '0')}`, ax, ay, 'over');
    if (tier >= 3) puffs('v8b_s1_soot', ax + 2, ay - 4, t, 2, 7, 31, 'top', 0.8, 0.3, 0.16);
  }

  // ── Progressive damage: smoulder (tier 1), soot (tier 2), open fires (tier 3); destroyed turrets burn in their
  //    barbettes; the sealed core breathes amber through its seams while any turret stands
  if (!dead) {
    for (let i = 0; i < V8_S1_DAMAGE_SPOTS.length; i++) {
      const [x, y, r, k] = V8_S1_DAMAGE_SPOTS[i]!;
      if (k > tier) continue;
      if (k === 3) fire(x, y, t, i, r >= 7);
      if (k >= 2) puffs('v8b_s1_soot', x + 2, y - 4, t, 2, 7, 20 + i, 'top', 0.8, 0.3, 0.16);
      else puffs('v8b_s1_smoke', x, y - 2, t, 2, 6, 40 + i, 'over', 0.55, 0.35, 0.12);
    }
    for (let i = 0; i < V8_S1_TURRETS.length; i++) {
      if (s.partAlive(V8_S1_TURRETS[i]!)) continue;
      const [x, y] = TURRET_XY[i]!;
      // two barbettes burn, the other two smoke (the wreck sprites already glow in their pits)
      if (i === 0 || i === 3) fire(x - 1, y + 1, t, 60 + i, i === 3);
      puffs(i === 0 || i === 3 ? 'v8b_s1_bigsoot' : 'v8b_s1_soot', x + 3, y - 8, t, 2, 7, 70 + i, 'top', 0.85, 0.32, 0.18);
    }
    if (turretsUp > 0) emit('v8b_s1_glow_core', 0, 0, 'top', 0.08 + 0.1 * (0.5 + 0.5 * Math.sin((t * Math.PI) / 22)), true);
  }

  // ── Lamps: red mast beacon, amber bow blinkers (fast on the entrance and the charge), headlights on the entrance,
  //    red alarm beacons once every turret is down (the core is exposed)
  if (!dead) {
    const [mx, my] = V8_S1_MACHINE.mast;
    lamp('red', mx, my, t % 60 < 14);
    const fast = entering || charge;
    const blink = fast ? t % 12 < 6 : t % 44 < 8;
    lamp('amber', V8_S1_MACHINE.blinkers[0][0], V8_S1_MACHINE.blinkers[0][1], blink, fast ? 1.5 : 1);
    lamp('amber', V8_S1_MACHINE.blinkers[1][0], V8_S1_MACHINE.blinkers[1][1], fast ? !blink : (t + 22) % 44 < 8, fast ? 1.5 : 1);
    if (entering) {
      for (const [x, y] of V8_S1_MACHINE.headlights) {
        emit('v8b_s1_lamp_white_on', x, y, 'top');
        emit('v8b_s1_glow_head', x, y + 3, 'top', 0.45, true);
      }
    }
    if (turretsUp === 0) {
      for (let i = 0; i < V8_S1_MACHINE.alarms.length; i++) {
        const [x, y] = V8_S1_MACHINE.alarms[i]!;
        lamp('red', x, y, (t + i * 10) % 20 < 10, 1.4);
      }
    }
  }

  // ── Defeat: fires all over the hull, sparks and debris; the hulk keeps burning in the crack and the barbettes
  if (dead) {
    const fade = age < HULK_AGE ? 1 : Math.max(0, 1 - (age - HULK_AGE) / 70);
    if (fade > 0) {
      const spots: readonly (readonly [number, number])[] = !hulk
        ? [[-24, 14], [23, -16], [0, -2], [-50, 30], [50, 40], [-20, -60], [56, -20]]
        : [[-6, 12], [28, 2], [-40, 26], [44, -16], [-24, -18], [0, -60]];
      for (let i = 0; i < spots.length; i++) {
        const [x, y] = spots[i]!;
        fire(x, y, t, 90 + i, i % 2 === 0);
        if (i % 2 === 0) puffs('v8b_s1_bigsoot', x + 4, y - 10, t, 2, 7, 100 + i, 'top', 0.9 * fade, 0.3, 0.2);
      }
      const cyc = Math.floor(t / 6);
      if (h01(cyc + 77) < 0.55) emit(`v8b_s1_spark_${mod(Math.floor(t / 3), 3)}`, Math.round((h01(cyc * 9) - 0.5) * 160), Math.round((h01(cyc * 11) - 0.5) * 130), 'top', fade);
      if (h01(cyc + 31) < 0.4) emit(`v8b_s1_debris_${mod(cyc, 4)}`, Math.round((h01(cyc * 3) - 0.5) * 220), Math.round((h01(cyc * 5) - 0.5) * 180), 'under', fade);
    }
  }
  target = [];
}

// ── Spec wrapper: legacy data with the flag off (byte-identical), land-battleship data with `?v8art=1` ───────────────

export function withCoreS1V8(legacy: BossVisualSpec): BossVisualSpec {
  const cores = v8Cores(legacy.cores);
  const parts = v8Parts(legacy.parts);
  // the S1 legacy spec always carries the charge-lunge exhaust; the v8 flare leaves the stack mouths
  const legacyLunge = legacy.lungeExhaust!;
  const lunge = { ...legacyLunge, nozzleOffsets: V8_S1_MACHINE.stacks.map(([x, y]) => [x, y - 6] as const) };
  return {
    ...legacy,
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
    get arcSocketOffsets(): readonly (readonly [number, number])[] {
      return isV8ArtEnabled() ? V8_ARCS : legacy.arcSocketOffsets;
    },
    get chainBlastPoints(): readonly (readonly [number, number])[] {
      return isV8ArtEnabled() ? V8_BLASTS : legacy.chainBlastPoints;
    },
    get lungeExhaust(): NonNullable<BossVisualSpec['lungeExhaust']> {
      return isV8ArtEnabled() ? lunge : legacyLunge;
    },
    get overlay(): BossVisualSpec['overlay'] {
      return isV8ArtEnabled() ? v8S1Overlay : legacy.overlay;
    },
    get hulkWhole(): boolean | undefined {
      return isV8ArtEnabled() ? true : legacy.hulkWhole;
    },
  };
}
