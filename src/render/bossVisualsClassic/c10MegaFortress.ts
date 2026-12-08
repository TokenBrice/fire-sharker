import type {
  BossAnimatedLayerSpec,
  BossCoreVisualSpec,
  BossOverlayLayer,
  BossOverlaySprite,
  BossOverlayState,
  BossPartVisualSpec,
  BossScarLayerSpec,
  BossShadowPartSpec,
  BossVisualSpec,
} from '../bossVisuals';
import type { SpriteId } from '../sprites/proceduralBakery';
import { isV8ArtEnabled } from '../v8art';
import { makeChainBlastPoints } from './shared';

// Stage 10 Final Boss — Towering Gothic-Industrial Citadel Mega-Fortress (`boss_c10_mega_fortress`, 162×192 logical / 324×384 2×)
// Quad-Rotor spins continuously (`spinRadPerTick`) with its plasma halo bound to the live part (extinguishes on kill).
//
// v0.8 b10 (`?v8art=1`, assets/sprites/c10-boss, tools/spritegen/buildC10Boss.ts): the same sim parts carry a citadel
// that fills the top of the screen edge to edge — terracotta brick ramparts and near-black riveted gunmetal, a keep
// stepping up in tiers to a colossal siege cannon on its crown (the sim quad, now aimed through 16 direction frames),
// four drum bastions with triple-barrel casemate guns, star-point outworks with gun galleries and searchlight towers,
// tall smoke stacks, a slag trench, and a furnace core behind an armoured iris and blast leaves. A render-only overlay
// adds the searchlights (they find the player during the entrance), gallery shutters grinding open, furnace glow,
// stack smoke, alarm beacons, and falling masonry and fires by damage tier; the wreck is drawn whole. Sim offsets are
// unchanged.

const LEGACY_ANIMATED: readonly BossAnimatedLayerSpec[] = [
  {
    frames: ['boss_c10_thruster_0', 'boss_c10_thruster_1'],
    offsetX: 0,
    offsetY: 0,
    mirrorX: false,
    tickShift: 2,
    placement: 'over_hull',
    partId: 'boss_c10_mega_fortress_quad',
  },
];

const LEGACY_SCARS: readonly BossScarLayerSpec[] = [
  {
    tierSprites: ['boss_c10_hull_scar_1', 'boss_c10_hull_scar_2', 'boss_c10_hull_scar_3'],
    offsetX: -38,
    offsetY: -4,
    mirrorX: false,
  },
  {
    tierSprites: ['boss_c10_hull_scar_1', 'boss_c10_hull_scar_2', 'boss_c10_hull_scar_3'],
    offsetX: 38,
    offsetY: 10,
    mirrorX: true,
  },
];

const LEGACY_CORES: readonly BossCoreVisualSpec[] = [
  {
    corePartId: 'boss_c10_mega_fortress_core',
    armorGroup: 0,
    offsetX: 0,
    offsetY: 36,
    lockedSpriteId: 'boss_c10_core_locked',
    baySpriteId: 'boss_c10_core_bay',
    exposedSpriteId: 'boss_c10_core_exposed',
    shutter: {
      leftSpriteId: 'boss_c10_shutter_left',
      rightSpriteId: 'boss_c10_shutter_right',
      pocketHalfWPx: 13,
      maxVisibleH2x: 48,
      retractFactor: 0.78,
    },
    coreLightRgb: [0.36, 0.96, 0.48],
    coreLightRadius2x: 160,
    coreLightIntensity: 0.5,
    emitsTelegraph: true,
  },
];

const LEGACY_PARTS: readonly BossPartVisualSpec[] = [
  {
    partId: 'boss_c10_mega_fortress_quad',
    armorGroup: 1,
    offsetX: 0,
    offsetY: -36,
    liveSpriteId: 'boss_c10_quad',
    wreckedSpriteId: 'boss_c10_turret_wreck',
    aimsAtPlayer: false,
    spinRadPerTick: 0.045,
  },
  {
    partId: 'boss_c10_mega_fortress_fl',
    armorGroup: 0,
    offsetX: -58,
    offsetY: 62,
    liveSpriteId: 'boss_c10_bastion_f',
    wreckedSpriteId: 'boss_c10_turret_wreck',
    aimsAtPlayer: true,
  },
  {
    partId: 'boss_c10_mega_fortress_fr',
    armorGroup: 0,
    offsetX: 58,
    offsetY: 62,
    liveSpriteId: 'boss_c10_bastion_f',
    wreckedSpriteId: 'boss_c10_turret_wreck_1',
    aimsAtPlayer: true,
  },
  {
    partId: 'boss_c10_mega_fortress_rl',
    armorGroup: 0,
    offsetX: -58,
    offsetY: -54,
    liveSpriteId: 'boss_c10_bastion_r',
    wreckedSpriteId: 'boss_c10_turret_wreck_1',
    aimsAtPlayer: true,
  },
  {
    partId: 'boss_c10_mega_fortress_rr',
    armorGroup: 0,
    offsetX: 58,
    offsetY: -54,
    liveSpriteId: 'boss_c10_bastion_r',
    wreckedSpriteId: 'boss_c10_turret_wreck',
    aimsAtPlayer: true,
  },
];

const LEGACY_SHADOWS: readonly BossShadowPartSpec[] = [{ spriteId: 'boss_c10_hull', offsetX: 0, offsetY: 0, alphaScale: 0.9 }];

const LEGACY_BLASTS = makeChainBlastPoints(74, 88);

/** v0.8 pack sprite ids (assets/sprites/c10-boss) are outside the legacy `SpriteId` union. */
const sid = (id: string): SpriteId => id as SpriteId;

// ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────
// v0.8 citadel rig (geometry constants mirror tools/spritegen/units/bossC10/*.ts; tests pin them)
// ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────

/** Ground shadow offsets (screen px, to the lower-right): the whole citadel, and its tall front works (longer). */
export const V8_C10_HULL_SHADOW = [8, 10] as const;
export const V8_C10_TALL_SHADOW = [15, 18] as const;
/** Damage spots [x, y, radius, tier] — identical to `DAMAGE_SPOTS` in tools/spritegen/units/bossC10/damage.ts. */
export const V8_C10_DAMAGE_SPOTS: readonly (readonly [number, number, number, 1 | 2 | 3])[] = [
  [-92, -56, 5, 1], [104, 8, 4, 1], [-40, 30, 4, 1], [40, 52, 3, 1],
  [-112, 0, 6, 2], [86, -76, 5, 2], [-30, 58, 4, 2], [50, 26, 5, 2],
  [-74, -20, 6, 3], [118, -50, 6, 3], [30, -8, 5, 3], [-14, 52, 5, 3],
];
/** Front-wall breaches [x, half-width, tier] — identical to `BREACHES` in damage.ts (masonry falls from them). */
export const V8_C10_BREACHES: readonly (readonly [number, number, 1 | 2 | 3])[] = [[-20, 5, 1], [24, 4, 1], [-36, 4, 2], [8, 5, 3]];
/** Render-only machinery (screen px from the origin) — identical to `MACHINE` in tools/spritegen/units/bossC10/hull.ts. */
export const V8_C10_LAMPS: readonly (readonly [number, number])[] = [[-114, -88], [114, -88]];
export const V8_C10_STACKS: readonly (readonly [number, number])[] = [[-34, -88], [34, -88]];
export const V8_C10_BATTERY = [0, 4] as const;
export const V8_C10_GALLERIES: readonly (readonly [number, number])[] = [[-121, -8], [-111, -8], [-101, -8], [101, -8], [111, -8], [121, -8]];
export const V8_C10_GRATES: readonly (readonly [number, number])[] = [[-26, 76], [0, 76], [26, 76]];
export const V8_C10_ALARMS: readonly (readonly [number, number])[] = [[-120, 18], [120, 18], [0, -58]];
/** The keep fissure (tier 3) — identical to `FISSURE` in damage.ts. */
export const V8_C10_FISSURE: readonly (readonly [number, number])[] = [[6, -14], [-2, -6], [5, 2], [-3, 9], [4, 16], [-1, 21]];
/** Searchlight cone set: `frames` cones from -maxDeg to +maxDeg (0 = straight down, + toward screen east). */
export const V8_C10_BEAM = { frames: 13, maxDeg: 48 } as const;
const BASTIONS: readonly (readonly [string, number, number])[] = [
  ['boss_c10_mega_fortress_fl', -58, 62], ['boss_c10_mega_fortress_fr', 58, 62],
  ['boss_c10_mega_fortress_rl', -58, -54], ['boss_c10_mega_fortress_rr', 58, -54],
];
/** Entry glide length in sim ticks (`BOSS_ENTRY_TICKS`, src/sim/systems/boss.ts). */
const ENTRY_TICKS = 120;

const V8_ANIMATED: readonly BossAnimatedLayerSpec[] = [];
const V8_SCARS: readonly BossScarLayerSpec[] = [
  { tierSprites: [sid('v8b_c10_dmg_1'), sid('v8b_c10_dmg_2'), sid('v8b_c10_dmg_3')], offsetX: 0, offsetY: 0 },
];
const V8_CORES: readonly BossCoreVisualSpec[] = [
  {
    ...LEGACY_CORES[0]!,
    // blast leaves 20 px wide meeting over the 31 px furnace pit; furnace amber light (never green or aqua)
    shutter: { leftSpriteId: 'boss_c10_shutter_left', rightSpriteId: 'boss_c10_shutter_right', pocketHalfWPx: 20, maxVisibleH2x: 72, retractFactor: 0.82 },
    coreLightRgb: [1.0, 0.56, 0.16],
    coreLightRadius2x: 170,
    coreLightIntensity: 0.62,
  },
];
const V8_PARTS: readonly BossPartVisualSpec[] = LEGACY_PARTS.map((p) =>
  p.partId === 'boss_c10_mega_fortress_quad'
    ? // the colossal siege cannon traverses through its 16 direction frames instead of spinning
      { partId: p.partId, armorGroup: p.armorGroup, offsetX: p.offsetX, offsetY: p.offsetY, liveSpriteId: p.liveSpriteId, wreckedSpriteId: sid('v8b_c10_main_wreck'), aimsAtPlayer: true }
    : p,
);
const V8_SHADOWS: readonly BossShadowPartSpec[] = [
  { spriteId: 'boss_c10_hull', offsetX: 0, offsetY: 0, alphaScale: 0.95, shadowDx: V8_C10_HULL_SHADOW[0], shadowDy: V8_C10_HULL_SHADOW[1] },
  { spriteId: sid('v8b_c10_shadow_tall'), offsetX: 0, offsetY: 0, alphaScale: 0.7, shadowDx: V8_C10_TALL_SHADOW[0], shadowDy: V8_C10_TALL_SHADOW[1] },
];
const V8_BLASTS = makeChainBlastPoints(118, 96);

// ── Overlay (render-only; a function of the frame's boss state plus the remembered end of the entrance) ─────────────

const POOL: BossOverlaySprite[] = [];
let used = 0;
let target: BossOverlaySprite[] = [];
/** Sim time at which the current entrance ends (render-only memory; drives the searchlights' hand-over). */
let entryEndTime = -1e9;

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
const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);
const pad2 = (n: number): string => (n < 10 ? `0${n}` : `${n}`);

/** Puff column: `n` puffs cycling through `frames` frames of `ticksPer` ticks, rising and drifting down-right. */
function puffs(prefix: string, frames: number, x: number, y: number, time: number, n: number, ticksPer: number, seed: number, layer: BossOverlayLayer, alpha: number, rise: number, drift: number): void {
  const life = frames * ticksPer;
  for (let i = 0; i < n; i++) {
    const age = mod(time + (i * life) / n + seed * 7, life);
    const k = Math.min(frames - 1, Math.floor(age / ticksPer));
    const j = h01(seed * 31 + i + Math.floor((time + (i * life) / n + seed * 7) / life) * 13);
    emit(`${prefix}_${k}`, Math.round(x + age * drift + (j - 0.5) * 4), Math.round(y - age * rise + age * 0.4), layer, alpha * (k >= frames - 2 ? 0.7 : 1));
  }
}

function fire(x: number, y: number, time: number, seed: number, big: boolean, layer: BossOverlayLayer = 'over'): void {
  const k = (Math.floor(time / 3) + seed) & 3;
  emit('v8b_c10_glow_amber', x, y - 4, layer, (big ? 0.5 : 0.34) + 0.12 * h01(Math.floor(time / 3) * 7 + seed), true);
  emit(`v8b_c10_${big ? 'bigfire' : 'fire'}_${k}`, x, y, layer);
}

function lamp(id: 'red' | 'amber', x: number, y: number, on: boolean, glow = 1): void {
  if (!on) {
    emit('v8b_c10_lamp_off', x, y, 'top');
    return;
  }
  emit(`v8b_c10_lamp_${id}_on`, x, y, 'top');
  emit(id === 'red' ? 'v8b_c10_glow_red' : 'v8b_c10_glow_amber', x, y, 'top', 0.4 * glow, true);
}

/** Masonry chunk breaking off `(x, y)`, falling `fall` px down the wall face, then a dust burst (cycle `period`). */
function masonry(x: number, y: number, fall: number, time: number, seed: number, period: number, layer: BossOverlayLayer): void {
  const cyc = Math.floor((time + seed * 13) / period);
  const u = mod(time + seed * 13, period);
  const jx = Math.round((h01(cyc * 7 + seed) - 0.5) * 8);
  if (u < 10) {
    const f = u / 10;
    emit(`v8b_c10_masonry_${(cyc + seed) & 3}`, x + jx + Math.round(f * 2), Math.round(y + fall * f * f), layer);
  } else if (u < 22) {
    emit(`v8b_c10_dust_${Math.min(3, Math.floor((u - 10) / 3))}`, x + jx + 2, y + fall, layer, 0.85);
  }
}

/** Searchlight cone frame for a heading in degrees (0 = straight down, + toward screen east). */
function beamFrame(deg: number): number {
  const k = Math.round(((deg + V8_C10_BEAM.maxDeg) * (V8_C10_BEAM.frames - 1)) / (2 * V8_C10_BEAM.maxDeg));
  return k < 0 ? 0 : k > V8_C10_BEAM.frames - 1 ? V8_C10_BEAM.frames - 1 : k;
}

export function v8C10Overlay(s: Readonly<BossOverlayState>, out: BossOverlaySprite[]): void {
  used = 0;
  target = out;
  const t = s.time;
  const dead = s.wreckAge >= 0;
  const age = dead ? s.wreckAge : 0;
  const tier = dead ? 4 : s.scarTier;
  const entering = !dead && s.entryTicksLeft > 0;
  if (entering) entryEndTime = t + s.entryTicksLeft;
  const entryT = entering ? 1 - s.entryTicksLeft / ENTRY_TICKS : 1;
  const sinceEntry = t - entryEndTime;
  const hasTarget = s.targetDx !== undefined && s.targetDy !== undefined;

  if (!dead) {
    // ── Searchlights: wide sweeps as the citadel rolls in, converging on the player and locking on; once the battle
    //    is joined they wander round the player. A tower's light dies when it collapses (right tier 2, left tier 3).
    for (let i = 0; i < V8_C10_LAMPS.length; i++) {
      const [lx, ly] = V8_C10_LAMPS[i]!;
      if (tier >= (i === 1 ? 2 : 3)) continue;
      const tx = hasTarget ? s.targetDx! - lx : 0, ty = hasTarget ? s.targetDy! - ly : 1;
      const toPlayer = hasTarget ? (Math.atan2(tx, Math.max(1, ty)) * 180) / Math.PI : 0;
      const sweep = Math.sin(t / (47 + i * 9) + i * 2.1);
      let deg: number;
      let lock = 0;
      if (entering) {
        const c = clamp01((entryT - 0.35) / 0.35);
        deg = (1 - c) * 44 * sweep + c * toPlayer;
        lock = c;
      } else {
        const a = 24 * clamp01(sinceEntry / 90);
        deg = toPlayer + a * sweep;
        lock = 1 - clamp01(sinceEntry / 90);
      }
      const k = beamFrame(deg);
      // brightest while locked on during the entrance (no bullets yet); faint once the shooting starts
      emit(`v8b_c10_beam_${pad2(k)}`, lx, ly, 'top', 0.14 + 0.2 * lock, true);
      emit('v8b_c10_glow_lamp', lx, ly, 'top', 0.55, true);
      if (hasTarget && lock > 0.2) emit('v8b_c10_pool', Math.round(s.targetDx!), Math.round(s.targetDy!), 'top', 0.36 * lock, true);
    }

    // ── Gun galleries: their shutters grind open during the entrance (staggered, sliding up into the casemate)
    for (let i = 0; i < V8_C10_GALLERIES.length; i++) {
      const [x, y] = V8_C10_GALLERIES[i]!;
      if (tier >= (x > 0 ? 2 : 3)) continue;
      const open = entering ? clamp01((entryT - 0.45 - (i % 3) * 0.08) / 0.25) : 1;
      if (open < 1) emit('v8b_c10_gallery_shut', x, y - Math.round(open * 4), 'over', 1 - open * 0.6);
      const p = 0.5 + 0.5 * Math.sin((t * Math.PI) / 23 + i * 1.3);
      emit('v8b_c10_glow_slot', x, y, 'over', open * (0.32 + 0.22 * p), true);
    }

    // ── Furnace glow: grates in the front wall and the slag trench breathe slowly
    const breath = 0.5 + 0.5 * Math.sin((t * Math.PI) / 36);
    for (let i = 0; i < V8_C10_GRATES.length; i++) {
      const [x] = V8_C10_GRATES[i]!;
      emit('v8b_c10_glow_slot', x, 72, 'over', 0.36 + 0.24 * (0.5 + 0.5 * Math.sin((t * Math.PI) / 36 + i * 0.9)), true);
    }
    emit('v8b_c10_glow_trench', 0, 81, 'over', 0.22 + 0.16 * breath, true);
    // the spiral battery's vent flickers (core attacks leave the origin)
    emit(`v8b_c10_vent_${(s.tick >> 3) & 1}`, V8_C10_BATTERY[0], V8_C10_BATTERY[1], 'over', 0.7, true);

    // ── The sealed core glows through the iris seams until the four bastions are down
    let armour = false;
    for (let i = 0; i < BASTIONS.length; i++) if (s.partAlive(BASTIONS[i]![0])) armour = true;
    if (armour) emit('v8b_c10_glow_core', 0, 36, 'top', 0.1 + 0.12 * breath, true);
    // the keep fissure pulses once the keep has cracked open (tier 3)
    if (tier >= 3) {
      for (let i = 1; i < V8_C10_FISSURE.length; i += 2) {
        const [x, y] = V8_C10_FISSURE[i]!;
        emit('v8b_c10_glow_slot', x, y, 'over', 0.3 + 0.25 * (0.5 + 0.5 * Math.sin((t * Math.PI) / 14 + i)), true);
      }
    }

    // ── Smoke stacks: grey working smoke; once a stack falls (left tier 2, right tier 3) its stump burns black
    for (let i = 0; i < V8_C10_STACKS.length; i++) {
      const [x, y] = V8_C10_STACKS[i]!;
      const fallen = tier >= (i === 0 ? 2 : 3);
      if (fallen) {
        fire(x, y + 2, t, 10 + i, false, 'top');
        puffs('v8b_c10_bigsoot', 6, x + 2, y - 6, t, 3, 8, 12 + i, 'top', 0.9, 0.32, 0.14);
      } else {
        puffs(tier >= 1 ? 'v8b_c10_soot' : 'v8b_c10_smoke', 6, x, y - 4, t, 4, 9, 1 + i, 'top', 0.85, 0.42, 0.12);
      }
    }

    // ── Alarm beacons: slow while it holds, fast during the entrance and once the citadel is badly hurt
    const fast = entering || tier >= 2;
    for (let i = 0; i < V8_C10_ALARMS.length; i++) {
      const [x, y] = V8_C10_ALARMS[i]!;
      const on = fast ? mod(t + i * 5, 12) < 6 : mod(t + i * 20, 70) < 14;
      lamp(i === 2 ? 'amber' : 'red', x, y, on, fast ? 1.4 : 1);
    }

    // ── Progressive damage: fires stay lit at every spot of the current tier and below, smoke / soot above them
    for (let i = 0; i < V8_C10_DAMAGE_SPOTS.length; i++) {
      const [x, y, r, k] = V8_C10_DAMAGE_SPOTS[i]!;
      if (k > tier) continue;
      if (k === 3) fire(x, y, t, i, r >= 6);
      if (k >= 2) puffs('v8b_c10_soot', 6, x + 2, y - 4, t, 2, 7, 20 + i, 'top', 0.8, 0.3, 0.14);
      else puffs('v8b_c10_smoke', 6, x, y - 2, t, 2, 6, 40 + i, 'over', 0.55, 0.35, 0.1);
    }
    // masonry keeps breaking off the breached front wall and the shattered works (more of it every tier)
    if (tier >= 1) {
      for (let i = 0; i < V8_C10_BREACHES.length; i++) {
        const [x, , k] = V8_C10_BREACHES[i]!;
        if (k <= tier) masonry(x, 64, 12, t, 30 + i, 64 - tier * 8, 'over');
      }
      if (tier >= 2) masonry(112, -36, 10, t, 40, 52, 'over');
      if (tier >= 3) {
        masonry(-112, -36, 10, t, 41, 46, 'over');
        masonry(-24, -6, 9, t, 42, 40, 'over');
        masonry(26, -8, 9, t, 43, 44, 'over');
      }
    }
    // destroyed bastion guns burn in their open gun-wells, throwing black smoke
    for (let i = 0; i < BASTIONS.length; i++) {
      const [id, x, y] = BASTIONS[i]!;
      if (s.partAlive(id)) continue;
      fire(x - 1, y + 1, t, 60 + i, false, 'top');
      puffs('v8b_c10_bigsoot', 6, x + 3, y - 6, t, 3, 7, 70 + i, 'top', 0.9, 0.3, 0.16);
    }
    if (!s.partAlive('boss_c10_mega_fortress_quad')) fire(0, -34, t, 80, true, 'top');
  }

  // ── Defeat: fires all over the burning shell, black columns, sparks and falling masonry; once the hulk shows
  //    (age >= 82) the collapsed keep and the bastion pits keep burning while the shell fades.
  if (dead) {
    const fade = age < 82 ? 1 : Math.max(0, 1 - (age - 82) / 70);
    if (fade > 0) {
      const spots: readonly (readonly [number, number])[] = age < 82
        ? [[-60, 60], [58, -52], [0, -30], [-96, -24], [100, 4], [-20, 40], [34, 56], [-50, -60]]
        : [[-6, -30], [12, -24], [-58, 60], [60, -52], [-100, -20], [0, 34]];
      for (let i = 0; i < spots.length; i++) {
        const [x, y] = spots[i]!;
        fire(x, y, t, 90 + i, i % 2 === 0, 'top');
        if (i % 2 === 0) puffs('v8b_c10_bigsoot', 6, x + 4, y - 10, t, 2, 7, 100 + i, 'top', 0.9 * fade, 0.3, 0.18);
      }
      const cyc = Math.floor(t / 6);
      if (h01(cyc + 77) < 0.6) emit(`v8b_c10_spark_${mod(Math.floor(t / 3), 3)}`, Math.round((h01(cyc * 9) - 0.5) * 200), Math.round((h01(cyc * 11) - 0.5) * 150), 'top', fade);
      for (let i = 0; i < 4; i++) masonry(Math.round((h01(i * 5 + 3) - 0.5) * 200), Math.round((h01(i * 7 + 1) - 0.5) * 120), 11, t, 50 + i, 34, 'top');
    }
  }
  target = [];
}

// ── Spec: legacy data with the flag off (byte-identical), citadel data with `?v8art=1` ─────────────────────────────

export const BOSS_C10_VISUAL_SPEC: BossVisualSpec = {
  bossId: 'boss_c10_mega_fortress',
  sectorId: 'classic_s10',
  layer: 'ground',
  hullSpriteId: 'boss_c10_hull',
  hullOffsetX: 0,
  hullOffsetY: 0,
  splitHulkSpriteId: 'boss_c10_hulk_split',
  get animatedLayers(): readonly BossAnimatedLayerSpec[] {
    return isV8ArtEnabled() ? V8_ANIMATED : LEGACY_ANIMATED;
  },
  get scarLayers(): readonly BossScarLayerSpec[] {
    return isV8ArtEnabled() ? V8_SCARS : LEGACY_SCARS;
  },
  get cores(): readonly BossCoreVisualSpec[] {
    return isV8ArtEnabled() ? V8_CORES : LEGACY_CORES;
  },
  get parts(): readonly BossPartVisualSpec[] {
    return isV8ArtEnabled() ? V8_PARTS : LEGACY_PARTS;
  },
  get shadowParts(): readonly BossShadowPartSpec[] {
    return isV8ArtEnabled() ? V8_SHADOWS : LEGACY_SHADOWS;
  },
  trackRuts: [],
  arcSocketOffsets: [
    [0, -36],
    [0, 36],
    [-58, 62],
    [58, 62],
    [-58, -54],
    [58, -54],
  ],
  get chainBlastPoints(): readonly (readonly [number, number])[] {
    return isV8ArtEnabled() ? V8_BLASTS : LEGACY_BLASTS;
  },
  get overlay(): BossVisualSpec['overlay'] {
    return isV8ArtEnabled() ? v8C10Overlay : undefined;
  },
  get hulkWhole(): boolean {
    return isV8ArtEnabled();
  },
};
