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
import { makeChainBlastPoints } from '../bossVisualsClassic/shared';
import type { SpriteId } from '../sprites/proceduralBakery';
import { isV8ArtEnabled } from '../v8art';

// v0.8 k2 — Core Sector 2 boss `boss_s2_dreadnought` ("S-2 Dreadnought", Azure Armada) rebuilt as a brutal armoured sea
// fortress / monitor (assets/sprites/core-s2-boss, tools/spritegen/buildCoreS2Boss.ts). Only consulted with `?v8art=1`:
// `withCoreS2V8` wraps the legacy spec in src/render/bossVisuals.ts with getters that return the legacy data unchanged
// while the flag is off (byte-identical) and this rig while it is on. Sim part offsets are never moved:
//   core (0,0) · twin turrets fl/fr (±36,18), rl/rr (±38,-16) · missile batteries aa_l/aa_r (±18,-22).
// The render-only overlay adds the wash (bow wave, side wash, twin-screw and pontoon wakes), mast radar, secondary
// mounts traversing, missile hatch doors cycling, navigation and warning lamps, uptake smoke, damage fires by tier,
// burning turret pits, oil and flotsam, and the broken hull going down in an oil slick (drawn whole as the hulk).

/** v0.8 pack sprite ids (assets/sprites/core-s2-boss) are outside the legacy `SpriteId` union. */
const sid = (id: string): SpriteId => id as SpriteId;
const P = 'v8b_cs2_';

// ── Geometry (mirrors tools/spritegen/units/bossS2/*.ts; tests/render/coreS2BossArtBible.test.ts pins it) ─────────

/** Hull water shadow offset (screen px), long to the lower-right (same as `HULL_SHADOW` in the wash generator). */
export const V8_CS2_HULL_SHADOW = [9, 11] as const;
/** Wash frames (bow wave, side wash, wakes): 2 px of travel per frame, 2 ticks per frame = the sea's scroll. */
export const V8_CS2_WASH_FRAMES = 8;
/** Damage spots [x, y, radius, tier] — identical to `DAMAGE_SPOTS` in tools/spritegen/units/bossS2/damage.ts. */
export const V8_CS2_DAMAGE_SPOTS: readonly (readonly [number, number, number, 1 | 2 | 3])[] = [
  [-52, -30, 6, 1], [48, 36, 6, 1], [10, -44, 5, 1], [-88, 6, 4, 1],
  [-56, 30, 8, 2], [54, -36, 7, 2], [-8, 38, 6, 2], [90, -30, 4, 2],
  [24, -40, 8, 3], [-24, 44, 7, 3], [58, 6, 8, 3], [-46, -44, 6, 3],
];
/** Render-only machinery (screen px): mast radar, exhaust uptakes, secondary mounts [x, y, side], pontoon bows. */
export const V8_CS2_RADAR = [0, 27] as const;
export const V8_CS2_STACKS: readonly (readonly [number, number])[] = [[-23, 40], [23, 40]];
export const V8_CS2_SECONDARIES: readonly (readonly [number, number, -1 | 1])[] = [[-70, 4, -1], [70, 4, 1], [-92, -16, -1], [92, -16, 1]];
const PONTOON_BOW_Y = -40;
const PONTOON_X = 92;
const STERN_Y = 50;
const TURRETS: readonly (readonly [string, number, number])[] = [
  ['boss_s2_dreadnought_turret_fl', -36, 18], ['boss_s2_dreadnought_turret_fr', 36, 18],
  ['boss_s2_dreadnought_turret_rl', -38, -16], ['boss_s2_dreadnought_turret_rr', 38, -16],
];
export const V8_CS2_BATTERIES: readonly (readonly [string, number, number])[] = [
  ['boss_s2_dreadnought_aa_l', -18, -22], ['boss_s2_dreadnought_aa_r', 18, -22],
];
/** Missile hatch cycle (ticks): closed, cracking open, open (noses up), closing. Offset per battery. */
export const V8_CS2_DOOR_CYCLE = 240;

// ── Spec data ───────────────────────────────────────────────────────────────────────────────────────────────────

const V8_ANIMATED: readonly BossAnimatedLayerSpec[] = [];
const V8_SCARS: readonly BossScarLayerSpec[] = [
  { tierSprites: [sid(`${P}dmg_1`), sid(`${P}dmg_2`), sid(`${P}dmg_3`)], offsetX: 0, offsetY: 0 },
];
const V8_SHADOWS: readonly BossShadowPartSpec[] = [
  { spriteId: 'boss_s2_hull', offsetX: 0, offsetY: 0, alphaScale: 0.95, shadowDx: V8_CS2_HULL_SHADOW[0], shadowDy: V8_CS2_HULL_SHADOW[1] },
];
const V8_BLASTS = makeChainBlastPoints(90, 100);

function v8Cores(legacy: readonly BossCoreVisualSpec[]): readonly BossCoreVisualSpec[] {
  return legacy.map((c) => ({
    ...c,
    shutter: { leftSpriteId: 'boss_s2_shutter_left', rightSpriteId: 'boss_s2_shutter_right', pocketHalfWPx: 14, maxVisibleH2x: 48, retractFactor: 0.84 },
    // reactor-orange instead of the legacy cyan (cyan would sit inside the pilot's aqua shot colour)
    coreLightRgb: [1.0, 0.56, 0.2] as const,
    coreLightRadius2x: 140,
    coreLightIntensity: 0.58,
  }));
}
/** The missile batteries are fixed launchers (their hatch doors animate in the overlay); the turrets keep aiming. */
function v8Parts(legacy: readonly BossPartVisualSpec[]): readonly BossPartVisualSpec[] {
  return legacy.map((p) => (V8_CS2_BATTERIES.some(([id]) => id === p.partId)
    ? { ...p, aimsAtPlayer: false, wreckedSpriteId: sid(`${P}battery_wreck`) }
    : p));
}

// ── Overlay (render-only; pure function of the frame's boss state) ──────────────────────────────────────────────

const POOL: BossOverlaySprite[] = [];
let used = 0;
let target: BossOverlaySprite[] = [];
function emit(id: string, x: number, y: number, layer: BossOverlayLayer, alpha = 1, additive = false, tint = 0xffffff): void {
  const existing = POOL[used];
  const o: BossOverlaySprite = existing ?? { id: sid(P + id), x, y, layer, alpha, additive, tint };
  if (existing) {
    o.id = sid(P + id); o.x = x; o.y = y; o.layer = layer; o.alpha = alpha; o.additive = additive; o.tint = tint;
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

/** Puff column: `n` puffs cycling through `frames` frames of `ticksPer` ticks, rising and blown aft (down-right). */
function puffs(prefix: string, frames: number, x: number, y: number, time: number, n: number, ticksPer: number, seed: number, layer: BossOverlayLayer, alpha: number, rise: number, drift: number): void {
  const life = frames * ticksPer;
  for (let i = 0; i < n; i++) {
    const age = mod(time + (i * life) / n + seed * 7, life);
    const k = Math.min(frames - 1, Math.floor(age / ticksPer));
    const j = h01(seed * 31 + i + Math.floor((time + (i * life) / n + seed * 7) / life) * 13);
    emit(`${prefix}_${k}`, Math.round(x + age * drift + (j - 0.5) * 4), Math.round(y - age * rise + age * 0.55), layer, alpha * (k >= frames - 2 ? 0.7 : 1));
  }
}

function fire(x: number, y: number, time: number, seed: number, big: boolean, layer: BossOverlayLayer = 'over'): void {
  const k = (Math.floor(time / 3) + seed) & 3;
  emit('glow_amber', x, y - 4, layer, (big ? 0.5 : 0.34) + 0.12 * h01(Math.floor(time / 3) * 7 + seed), true);
  emit(`${big ? 'bigfire' : 'fire'}_${k}`, x, y, layer);
}

function lamp(id: 'red' | 'white' | 'green', x: number, y: number, on: boolean, glow = 1): void {
  if (!on) {
    emit('lamp_off', x, y, 'top');
    return;
  }
  emit(`lamp_${id}_on`, x, y, 'top');
  emit(id === 'red' ? 'glow_red' : 'glow_lamp', x, y, 'top', 0.4 * glow, true);
}

/** Direction frame (0 west .. 4 south .. 8 east) for a slow render-only sweep over one beam. */
function sweepDir(t: number, i: number, side: -1 | 1): number {
  const a = 0.5 + 0.5 * Math.sin(t / (140 + i * 29) + i * 1.9);
  return side < 0 ? Math.round(a * 3) : 8 - Math.round(a * 3);
}

/** Hatch state of a missile battery at time t: 0 shut, 1 cracked, 2 open. */
export function v8Cs2DoorState(t: number, i: number): 0 | 1 | 2 {
  const u = mod(Math.floor(t) + i * (V8_CS2_DOOR_CYCLE >> 1), V8_CS2_DOOR_CYCLE);
  if (u < 150) return 0;
  if (u < 158 || u >= 232) return 1;
  return 2;
}

export function v8CoreS2Overlay(s: Readonly<BossOverlayState>, out: BossOverlaySprite[]): void {
  used = 0;
  target = out;
  const t = s.time;
  const tick = s.tick;
  const dead = s.wreckAge >= 0;
  const age = dead ? s.wreckAge : 0;
  const tier = dead ? 3 : s.scarTier;
  const entering = !dead && s.entryTicksLeft > 0;

  // ── Water: wash while she holds station, oil and flotsam trailing aft by damage tier, a spreading slick once dead
  if (!dead) emit(`wash_${(tick >> 1) % V8_CS2_WASH_FRAMES}`, 0, 0, 'under');
  else if (age < 40) emit(`wash_${(tick >> 2) % V8_CS2_WASH_FRAMES}`, 0, 0, 'under', 1 - age / 40);
  if (tier >= 2 || dead) {
    const n = dead ? 6 : tier >= 3 ? 5 : 3;
    for (let i = 0; i < n; i++) {
      const span = 200;
      const u = mod(t + i * (span / n) + i * 17, span);
      const x = Math.round((h01(i * 7 + Math.floor((t + i * (span / n) + i * 17) / span) * 3) - 0.5) * 120);
      const a = Math.min(1, (span - u) / 60) * (dead ? 0.9 : 0.8);
      emit(`oil_${i % 3}`, x, STERN_Y - 8 + Math.round(u), 'under', a * 0.62);
      emit(`debris_${i & 3}`, x + ((i & 1) ? 9 : -8), STERN_Y - 2 + Math.round(u), 'under', a);
    }
  }
  if (dead) {
    const g = Math.min(1, age / 90);
    for (const [i, [x, y]] of ([[-60, -10], [50, 22], [-20, 40], [30, -40], [0, 70], [-84, 30], [80, -20]] as const).entries()) {
      if (g * 7 < i) continue;
      emit(`oil_${i % 3}`, x, y, 'under', 0.62);
    }
  }

  // ── Deck life: secondary mounts traverse slowly over their beams (the sponson pair is knocked out at tier 3)
  if (!dead) {
    for (let i = 0; i < V8_CS2_SECONDARIES.length; i++) {
      const [x, y, side] = V8_CS2_SECONDARIES[i]!;
      const d = tier >= 3 && i < 2 ? (side < 0 ? 1 : 7) : sweepDir(t, i, side);
      emit(`sec_d0${d}`, x, y, 'over');
    }
  }
  // progressive damage: smoke from tier-1 hits, soot pouring from tier-2 holes, open fires in tier-3 pits
  for (let i = 0; i < V8_CS2_DAMAGE_SPOTS.length; i++) {
    const [x, y, r, k] = V8_CS2_DAMAGE_SPOTS[i]!;
    if (k > tier) continue;
    // a few big flames, not a rash of them: only the largest tier-3 holes burn, the rest pour soot
    if (k === 3 && r >= 8) fire(x, y, t, i, x < 0);
    if (k >= 2) puffs('soot', 6, x + 2, y - 4, t, 2, 7, 20 + i, 'top', 0.8, 0.3, 0.16);
    else puffs('smoke', 6, x, y - 2, t, 2, 6, 40 + i, 'over', 0.55, 0.35, 0.12);
  }
  if (!dead) {
    // destroyed turrets burn in their open pits, the magazine fire throwing black smoke
    for (let i = 0; i < TURRETS.length; i++) {
      const [id, x, y] = TURRETS[i]!;
      if (s.partAlive(id)) continue;
      fire(x - 1, y + 1, t, 60 + i, false, 'top');
      puffs('bigsoot', 6, x + 3, y - 6, t, 2, 8, 70 + i, 'top', 0.9, 0.3, 0.18);
    }
    // missile batteries: hatch doors cycle open (noses up, a yellow warning lamp) while alive; gutted ones burn
    for (let i = 0; i < V8_CS2_BATTERIES.length; i++) {
      const [id, x, y] = V8_CS2_BATTERIES[i]!;
      if (!s.partAlive(id)) {
        puffs('soot', 6, x + 2, y - 5, t, 2, 7, 85 + i, 'top', 0.85, 0.3, 0.16);
        continue;
      }
      const st = entering ? 0 : v8Cs2DoorState(t, i);
      if (st > 0) {
        emit(`doors_${st}`, x, y, 'top');
        if (st === 2) lamp('red', x + (i ? 11 : -11), y - 9, (t % 12) < 6, 1.2);
      }
    }
    // the sealed reactor glows through its slits until the armour group is gone
    let armour = false;
    for (const [id] of [...TURRETS, ...V8_CS2_BATTERIES]) if (s.partAlive(id)) armour = true;
    if (armour) emit('glow_core', 0, 0, 'top', 0.1 + 0.12 * (0.5 + 0.5 * Math.sin((t * Math.PI) / 20)), true);
  }

  // ── High machinery: mast radar, uptake smoke (grey idle, black and heavy with damage)
  if (!dead) {
    emit(`radar_${(tick >> 2) & 7}`, V8_CS2_RADAR[0], V8_CS2_RADAR[1], 'top');
    const heavy = tier >= 2;
    for (let i = 0; i < V8_CS2_STACKS.length; i++) {
      const [x, y] = V8_CS2_STACKS[i]!;
      puffs(heavy ? 'bigsoot' : 'smoke', 6, x, y - 3, t, heavy ? 3 : 2, heavy ? 8 : 9, 1 + i, 'top', heavy ? 0.85 : 0.6, -0.2, 0.2);
    }
  }

  // ── Lamps: red masthead beacon; port red / starboard green running lights on the pontoon bows; during the
  //    entrance the pontoon lamps flash white (she signals as she bears down on the player)
  if (!dead) {
    lamp('red', V8_CS2_RADAR[0], V8_CS2_RADAR[1] - 6, (t % 60) < 14);
    if (entering) {
      const fast = (t % 10) < 5;
      lamp('white', -PONTOON_X, PONTOON_BOW_Y, fast, 1.6);
      lamp('white', PONTOON_X, PONTOON_BOW_Y, !fast, 1.6);
    } else {
      lamp('red', -PONTOON_X, PONTOON_BOW_Y, (t % 90) < 60, 0.8);
      lamp('green', PONTOON_X, PONTOON_BOW_Y, ((t + 45) % 90) < 60, 0.8);
    }
    lamp('white', 0, STERN_Y - 1, (t + 15) % 90 < 50, 0.7);
  }
  // tier 3: she is flooding by the stern quarter; water slops over the after deck
  if (!dead && tier >= 3) {
    const cyc = Math.floor(t / 9);
    if (h01(cyc * 3 + 5) < 0.55) emit(`splash_${mod(Math.floor(t / 3), 4)}`, Math.round(-56 + h01(cyc) * 60), 44 + Math.round(h01(cyc * 7) * 6), 'over', 0.85);
  }

  // ── Defeat: fires across the burning raft, black columns, splashes from secondary blasts; once the hulk shows
  //    (age >= 82) the bow half keeps burning while the stern half and the port pontoon go under.
  if (dead) {
    const fade = age < 82 ? 1 : Math.max(0, 1 - (age - 82) / 70);
    if (fade > 0) {
      const spots: readonly (readonly [number, number])[] = age < 82
        ? [[-40, -24], [34, -12], [0, 4], [-30, 30], [60, 20], [12, -40]]
        : [[-14, -14], [30, -34], [-44, -30]];
      for (let i = 0; i < spots.length; i++) {
        const [x, y] = spots[i]!;
        fire(x, y, t, 90 + i, i % 2 === 0, 'top');
        if (i % 2 === 0) puffs('bigsoot', 6, x + 4, y - 10, t, 2, 7, 100 + i, 'top', 0.9 * fade, 0.3, 0.2);
      }
      const cyc = Math.floor(t / 6);
      if (h01(cyc) < 0.6) {
        const k = mod(Math.floor(t / 3), 4);
        emit(`splash_${k}`, Math.round((h01(cyc * 3) - 0.5) * 220), Math.round((h01(cyc * 5) - 0.5) * 120), 'under', fade);
      }
      if (h01(cyc + 77) < 0.5) emit(`spark_${mod(Math.floor(t / 3), 3)}`, Math.round((h01(cyc * 9) - 0.5) * 140), Math.round((h01(cyc * 11) - 0.5) * 80), 'top', fade);
    }
  }
  target = [];
}

// ── Spec wrapper: legacy data with the flag off (byte-identical), sea-fortress data with `?v8art=1` ────────────────

/** Wrap the legacy Core S2 spec: every v0.8 difference is a getter on `isV8ArtEnabled()`. */
export function withCoreS2V8(legacy: BossVisualSpec): BossVisualSpec {
  const cores = v8Cores(legacy.cores);
  const parts = v8Parts(legacy.parts);
  return {
    bossId: legacy.bossId,
    sectorId: legacy.sectorId,
    layer: legacy.layer,
    hullSpriteId: legacy.hullSpriteId,
    hullOffsetX: legacy.hullOffsetX,
    hullOffsetY: legacy.hullOffsetY,
    splitHulkSpriteId: legacy.splitHulkSpriteId,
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
    trackRuts: legacy.trackRuts,
    arcSocketOffsets: legacy.arcSocketOffsets,
    get chainBlastPoints(): readonly (readonly [number, number])[] {
      return isV8ArtEnabled() ? V8_BLASTS : legacy.chainBlastPoints;
    },
    get overlay(): BossVisualSpec['overlay'] {
      return isV8ArtEnabled() ? v8CoreS2Overlay : legacy.overlay;
    },
    get hulkWhole(): boolean | undefined {
      return isV8ArtEnabled() ? true : legacy.hulkWhole;
    },
  };
}
