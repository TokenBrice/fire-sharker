import { BOSS_C8_CARRIER } from '@content/classic/bosses/c8Carrier';
import type {
  BossAnimatedLayerSpec,
  BossCoreVisualSpec,
  BossOverlayLayer,
  BossOverlaySprite,
  BossOverlayState,
  BossScarLayerSpec,
  BossShadowPartSpec,
  BossVisualSpec,
} from '../bossVisuals';
import { V03_LIVING } from '../palette';
import type { SpriteId } from '../sprites/proceduralBakery';
import { isV8ArtEnabled } from '../v8art';
import { makeChainBlastPoints } from './shared';

const C8_WAKE_FRAMES = ['boss_c8_wake_0', 'boss_c8_wake_1'] as const;

/** Tall frothy catamaran bow-wake (+Y) & stern-wake (−Y) strips streaming past both outer hulls. */
const LEGACY_WAKES: readonly BossAnimatedLayerSpec[] = [
  { frames: C8_WAKE_FRAMES, offsetX: -75, offsetY: 46, mirrorX: false, tickShift: 2, placement: 'under_hull' },
  { frames: C8_WAKE_FRAMES, offsetX: 75, offsetY: 46, mirrorX: true, tickShift: 2, placement: 'under_hull' },
  { frames: C8_WAKE_FRAMES, offsetX: -74, offsetY: -50, mirrorX: false, tickShift: 3, placement: 'under_hull' },
  { frames: C8_WAKE_FRAMES, offsetX: 74, offsetY: -50, mirrorX: true, tickShift: 3, placement: 'under_hull' },
];

const C8_SCAR_TIERS = ['boss_c8_hull_scar_1', 'boss_c8_hull_scar_2', 'boss_c8_hull_scar_3'] as const;

const LEGACY_SCARS: readonly BossScarLayerSpec[] = [
  { tierSprites: C8_SCAR_TIERS, offsetX: -46, offsetY: 0, mirrorX: false },
  { tierSprites: C8_SCAR_TIERS, offsetX: 46, offsetY: 0, mirrorX: true },
];

const LEGACY_CORES: readonly BossCoreVisualSpec[] = [
  {
    corePartId: 'boss_c8_carrier_core',
    armorGroup: 0,
    offsetX: 0,
    offsetY: 2,
    lockedSpriteId: 'boss_c8_core_locked',
    baySpriteId: 'boss_c8_core_bay',
    exposedSpriteId: 'boss_c8_core_exposed',
    shutter: {
      leftSpriteId: 'boss_c8_shutter_left',
      rightSpriteId: 'boss_c8_shutter_right',
      pocketHalfWPx: 13,
      maxVisibleH2x: 46,
      retractFactor: 0.78,
    },
    coreLightRgb: [1.0, 0.58, 0.16],
    coreLightRadius2x: 132,
    coreLightIntensity: 0.5,
    emitsTelegraph: true,
  },
];

const LEGACY_SHADOWS: readonly BossShadowPartSpec[] = [{ spriteId: 'boss_c8_hull', offsetX: 0, offsetY: 0, alphaScale: 0.86 }];
const LEGACY_BLASTS = makeChainBlastPoints(66, 96);

/** v0.8 pack sprite ids (assets/sprites/c8-boss) are outside the legacy `SpriteId` union. */
const sid = (id: string): SpriteId => id as SpriteId;

// ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────
// v0.8 fleet-carrier rig (`?v8art=1`, assets/sprites/c8-boss, tools/spritegen/buildC8Boss.ts, task b8). The same sim
// parts carry an enormous carrier steaming north: the four pop-up "hatch" silos are aircraft elevators lifting quad AA
// batteries out of the hangar (the overlay lowers them while the sim keeps them shut), the core is the centre lift over
// the hangar magazine. Render-only overlay: wash and wake, island radar, funnel smoke drifting across the deck, deck
// and signal lamps, elevators sinking and rising, fires / oil / debris by damage tier, and a broken-backed hull that
// sinks by the stern, drawn whole. Geometry constants mirror tools/spritegen/units/bossC8/*.ts (tests pin them).
// ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────

/** Hull water shadow offset (screen px): long, to the lower-right (same as `HULL_SHADOW` in the wash generator). */
export const V8_C8_HULL_SHADOW = [11, 13] as const;
/** Wash frames (bow wave, side wash, stern wake): 2 px of travel per frame, 2 ticks per frame = the sea's scroll. */
export const V8_C8_WASH_FRAMES = 8;
/** Damage spots [x, y, radius, tier] — identical to `DAMAGE_SPOTS` in tools/spritegen/units/bossC8/damage.ts. */
export const V8_C8_DAMAGE_SPOTS: readonly (readonly [number, number, number, 1 | 2 | 3])[] = [
  [-24, -98, 6, 1], [22, 72, 6, 1], [12, -38, 5, 1],
  [-32, 30, 9, 2], [22, -128, 7, 2], [-14, 110, 8, 2], [44, -10, 7, 2],
  [-26, -22, 9, 3], [20, 40, 9, 3], [-8, -78, 8, 3], [32, 118, 8, 3],
];
/** Lowered-elevator frames (shallow .. deep) and the ticks each depth step takes. */
export const V8_C8_PIT_FRAMES = 4;
const PIT_STEP_TICKS = 5;
/** Screen positions of render-only machinery: island radar, funnel mouth, the stern edge (wake start). */
export const V8_C8_RADAR = [-75, -48] as const;
export const V8_C8_FUNNEL = [-76, 6] as const;
const STERN_Y = 133;
/** The four elevators: [part id, x, y] (sim offsets, bow up). */
export const V8_C8_LIFTS: readonly (readonly [string, number, number])[] = [
  ['boss_c8_carrier_hatch_fl', -46, 58], ['boss_c8_carrier_hatch_fr', 46, 58],
  ['boss_c8_carrier_hatch_rl', -46, -58], ['boss_c8_carrier_hatch_rr', 46, -58],
];
/** Entry glide length in sim ticks (`BOSS_ENTRY_TICKS`, src/sim/systems/boss.ts). */
const ENTRY_TICKS = 120;

const V8_ANIMATED: readonly BossAnimatedLayerSpec[] = [];
const V8_SCARS: readonly BossScarLayerSpec[] = [
  { tierSprites: [sid('v8b_c8_dmg_1'), sid('v8b_c8_dmg_2'), sid('v8b_c8_dmg_3')], offsetX: 0, offsetY: 0 },
];
const V8_CORES: readonly BossCoreVisualSpec[] = [
  {
    ...LEGACY_CORES[0]!,
    shutter: { leftSpriteId: 'boss_c8_shutter_left', rightSpriteId: 'boss_c8_shutter_right', pocketHalfWPx: 15, maxVisibleH2x: 56, retractFactor: 0.82 },
    coreLightRgb: [1.0, 0.6, 0.18],
    coreLightRadius2x: 116,
    coreLightIntensity: 0.45,
  },
];
const V8_SHADOWS: readonly BossShadowPartSpec[] = [
  { spriteId: 'boss_c8_hull', offsetX: 0, offsetY: 0, alphaScale: 0.95, shadowDx: V8_C8_HULL_SHADOW[0], shadowDy: V8_C8_HULL_SHADOW[1] },
];
const V8_BLASTS = makeChainBlastPoints(62, 240);

// ── Overlay (render-only; the frame's boss state plus a small render-side memory of elevator moves) ───────────────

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
  emit('v8b_c8_glow_amber', x, y - 4, layer, (big ? 0.5 : 0.34) + 0.12 * h01(Math.floor(time / 3) * 7 + seed), true);
  emit(`v8b_c8_${big ? 'bigfire' : 'fire'}_${k}`, x, y, layer);
}

function lamp(id: 'red' | 'white' | 'green' | 'amber', x: number, y: number, on: boolean, glow = 1): void {
  if (!on) {
    emit('v8b_c8_lamp_off', x, y, 'top');
    return;
  }
  emit(`v8b_c8_lamp_${id}_on`, x, y, 'top');
  emit(id === 'red' ? 'v8b_c8_glow_red' : id === 'amber' ? 'v8b_c8_glow_amber' : 'v8b_c8_glow_lamp', x, y, 'top', (id === 'amber' ? 0.3 : 0.4) * glow, true);
}

/** Render-side memory of each elevator's last shutter flip: [open, time of the flip]. */
const liftMemory = new Map<string, { open: boolean; since: number }>();

/** Lowered-lift frame (0 shallow .. 3 deep) for a shut elevator, or -1 when it stands raised. */
export function v8C8LiftDepth(partId: string, open: boolean, time: number, phaseIndex: number): number {
  let mem = liftMemory.get(partId);
  if (!mem || time < mem.since - 1) {
    mem = { open, since: time - 1000 };
    liftMemory.set(partId, mem);
  }
  if (mem.open !== open) {
    mem.open = open;
    mem.since = time;
  }
  if (open) return -1;
  const age = time - mem.since;
  let k = Math.min(V8_C8_PIT_FRAMES - 1, Math.floor(age / PIT_STEP_TICKS));
  // rise back toward the deck just before the sim reopens the lift (the cycle period is sim data)
  const period = BOSS_C8_CARRIER.phases[phaseIndex]?.partShutterCycle?.periodTicks ?? 0;
  if (period > 0) {
    const rem = period - age;
    if (rem < PIT_STEP_TICKS * V8_C8_PIT_FRAMES) k = Math.min(k, Math.max(0, Math.floor(rem / PIT_STEP_TICKS)));
  }
  return k;
}

export function v8C8Overlay(s: Readonly<BossOverlayState>, out: BossOverlaySprite[]): void {
  used = 0;
  target = out;
  const t = s.time;
  const tick = s.tick;
  const dead = s.wreckAge >= 0;
  const age = dead ? s.wreckAge : 0;
  const tier = dead ? 3 : s.scarTier;
  const entering = !dead && s.entryTicksLeft > 0;
  const entryT = entering ? 1 - s.entryTicksLeft / ENTRY_TICKS : 1;

  // ── Water: wash while she steams, oil slicks and debris trailing aft by damage tier, a spreading slick once dead
  if (!dead) emit(`v8b_c8_wash_${(tick >> 1) % V8_C8_WASH_FRAMES}`, 0, 0, 'under');
  else if (age < 40) emit(`v8b_c8_wash_${(tick >> 2) % V8_C8_WASH_FRAMES}`, 0, 0, 'under', 1 - age / 40);
  if (tier >= 2 || dead) {
    const n = dead ? 6 : tier >= 3 ? 5 : 3;
    for (let i = 0; i < n; i++) {
      const span = 200;
      const u = mod(t + i * (span / n) + i * 17, span);
      const x = Math.round((h01(i * 7 + Math.floor((t + i * (span / n) + i * 17) / span) * 3) - 0.5) * 60);
      const a = Math.min(1, (span - u) / 60) * (dead ? 0.9 : 0.8);
      emit(`v8b_c8_oil_${i % 3}`, x, STERN_Y + Math.round(u), 'under', a * 0.62);
      emit(`v8b_c8_debris_${i & 3}`, x + ((i & 1) ? 9 : -8), STERN_Y + 6 + Math.round(u), 'under', a);
    }
  }
  if (dead) {
    const g = Math.min(1, age / 90);
    for (const [i, [x, y]] of ([[-50, -30], [40, 40], [-30, 90], [36, -80], [0, 130], [-64, 50]] as const).entries()) {
      if (g * 6 < i) continue;
      emit(`v8b_c8_oil_${i % 3}`, x, y, 'under', 0.62);
    }
  }

  // ── Elevators: a shut lift sinks into the hangar (amber beacons turning while it moves) and rises before it opens;
  //    a wrecked lift is an open pit burning from the hangar below.
  if (!dead) {
    for (let i = 0; i < V8_C8_LIFTS.length; i++) {
      const [id, x, y] = V8_C8_LIFTS[i]!;
      if (!s.partAlive(id)) {
        fire(x - 1, y + 2, t, 60 + i, true, 'top');
        puffs('v8b_c8_bigsoot', 6, x + 3, y - 6, t, 3, 7, 70 + i, 'top', 0.9, 0.3, 0.18);
        continue;
      }
      const open = s.partShutterOpen ? s.partShutterOpen(id) : true;
      const k = v8C8LiftDepth(id, open, t, s.phaseIndex);
      if (k < 0) continue;
      emit(`v8b_c8_pit_${k}`, x, y, 'over');
      const moving = k < V8_C8_PIT_FRAMES - 1;
      const blink = (Math.floor(t / 6) + i) & 1;
      lamp('amber', x - 13, y - 13, moving ? blink === 0 : false, 1.2);
      lamp('amber', x + 13, y + 13, moving ? blink === 1 : false, 1.2);
    }
  }

  // ── Progressive damage: fires stay lit at every spot of the current tier and below, steam / soot above them
  for (let i = 0; i < V8_C8_DAMAGE_SPOTS.length; i++) {
    const [x, y, r, k] = V8_C8_DAMAGE_SPOTS[i]!;
    if (k > tier) continue;
    if (k === 3) fire(x, y, t, i, r >= 9);
    if (k >= 2) puffs('v8b_c8_soot', 6, x + 2, y - 4, t, 2, 7, 20 + i, 'top', 0.8, 0.3, 0.16);
    else puffs('v8b_c8_smoke', 6, x, y - 2, t, 2, 6, 40 + i, 'over', 0.55, 0.35, 0.12);
  }

  // ── The centre lift glows through its seam until the four elevators are gone
  if (!dead) {
    let armour = false;
    for (let i = 0; i < V8_C8_LIFTS.length; i++) if (s.partAlive(V8_C8_LIFTS[i]![0])) armour = true;
    if (armour) emit('v8b_c8_glow_core', 0, 2, 'top', 0.1 + 0.12 * (0.5 + 0.5 * Math.sin((t * Math.PI) / 20)), true);
  }

  // ── Island: search radar turning, funnel smoke streaming aft and to starboard across the deck
  if (!dead) {
    emit(`v8b_c8_radar_${(tick >> 2) & 7}`, V8_C8_RADAR[0], V8_C8_RADAR[1], 'top');
    const heavy = tier >= 2;
    puffs(heavy ? 'v8b_c8_bigsoot' : 'v8b_c8_bigsmoke', 6, V8_C8_FUNNEL[0], V8_C8_FUNNEL[1], t, 8, heavy ? 9 : 12, 1, 'top', heavy ? 0.95 : 0.9, -0.12, 0.5);
  }

  // ── Lamps: red masthead beacon; the stern deck-edge lights chase toward the round-down (landing guide);
  //    the bridge signals white; during the entrance the whole stern row flashes together.
  if (!dead) {
    lamp('red', V8_C8_RADAR[0], V8_C8_RADAR[1] - 8, (t % 60) < 14);
    const chase = Math.floor(t / 5) % 12;
    for (let j = 0; j < 9; j++) {
      const x = -48 + j * 12;
      const on = entering || entryT < 1 ? (t % 12) < 6 : chase === j || chase === j + 1;
      lamp(j === 4 ? 'red' : 'green', x, STERN_Y - 2, on, 0.7);
    }
    const morse = [1, 1, 0, 1, 1, 1, 0, 0, 1, 0, 1, 1, 1, 0, 0, 0];
    lamp('white', -62, -36, morse[Math.floor(t / 8) % morse.length] === 1);
    lamp('green', -20, -104, (t % 90) < 50, 0.8); // catapult ready light beside the launch-ready fighter
  }

  // ── Defeat: fires all over the burning deck, a black column from the funnel, splashes from secondary blasts;
  //    once the hulk shows (age >= 82) the bow section keeps burning while the stern goes under.
  if (dead) {
    const fade = age < 82 ? 1 : Math.max(0, 1 - (age - 82) / 70);
    if (fade > 0) {
      const spots: readonly (readonly [number, number])[] = age < 82
        ? [[-30, -50], [28, -12], [0, 10], [-20, 40], [24, 70], [-8, 104], [40, -90], [-60, 0]]
        : [[-12, 30], [14, 36], [-40, -30], [26, -70], [-4, -110]];
      for (let i = 0; i < spots.length; i++) {
        const [x, y] = spots[i]!;
        fire(x, y, t, 90 + i, i % 2 === 0, 'top');
        if (i % 2 === 0) puffs('v8b_c8_bigsoot', 6, x + 4, y - 10, t, 2, 7, 100 + i, 'top', 0.9 * fade, 0.3, 0.2);
      }
      const cyc = Math.floor(t / 6);
      if (h01(cyc) < 0.6) {
        const k = mod(Math.floor(t / 3), 4);
        emit(`v8b_c8_splash_${k}`, Math.round((h01(cyc * 3) - 0.5) * 190), Math.round((h01(cyc * 5) - 0.5) * 280), 'under', fade);
      }
      if (h01(cyc + 77) < 0.5) emit(`v8b_c8_spark_${mod(Math.floor(t / 3), 3)}`, Math.round((h01(cyc * 9) - 0.5) * 100), Math.round((h01(cyc * 11) - 0.5) * 160), 'top', fade);
    }
  }
  target = [];
}

// ── Spec: legacy data with the flag off (byte-identical), fleet-carrier data with `?v8art=1` ───────────────────────

// Stage 8 — Gigantic Vertical Twin-Deck Catamaran Supercarrier (`boss_c8_carrier`, 148×208 logical / 296×416 2×)
// Ground truth `boss_s8.png`: twin maroon runways, olive-khaki chevron island spine, trefoil stern (−Y),
// tapered catamaran bow ramps (+Y), 4 pop-up silo hatches (`$52–$55`) at (±46, ±58), spiral core `$4A` at (0, +2).
export const BOSS_C8_VISUAL_SPEC: BossVisualSpec = {
  bossId: 'boss_c8_carrier',
  sectorId: 'classic_s8',
  layer: 'ground',
  hullSpriteId: 'boss_c8_hull',
  hullOffsetX: 0,
  hullOffsetY: 0,
  splitHulkSpriteId: 'boss_c8_hulk_split',
  get animatedLayers(): readonly BossAnimatedLayerSpec[] {
    return isV8ArtEnabled() ? V8_ANIMATED : LEGACY_WAKES;
  },
  get scarLayers(): readonly BossScarLayerSpec[] {
    return isV8ArtEnabled() ? V8_SCARS : LEGACY_SCARS;
  },
  get cores(): readonly BossCoreVisualSpec[] {
    return isV8ArtEnabled() ? V8_CORES : LEGACY_CORES;
  },
  parts: [
    {
      partId: 'boss_c8_carrier_hatch_fl',
      armorGroup: 0,
      offsetX: -46,
      offsetY: 58,
      liveSpriteId: 'boss_c8_hatch_l',
      wreckedSpriteId: 'boss_c8_turret_wreck',
      aimsAtPlayer: true,
    },
    {
      partId: 'boss_c8_carrier_hatch_fr',
      armorGroup: 0,
      offsetX: 46,
      offsetY: 58,
      liveSpriteId: 'boss_c8_hatch_r',
      wreckedSpriteId: 'boss_c8_turret_wreck_1',
      aimsAtPlayer: true,
    },
    {
      partId: 'boss_c8_carrier_hatch_rl',
      armorGroup: 0,
      offsetX: -46,
      offsetY: -58,
      liveSpriteId: 'boss_c8_hatch_l',
      wreckedSpriteId: 'boss_c8_turret_wreck_1',
      aimsAtPlayer: true,
    },
    {
      partId: 'boss_c8_carrier_hatch_rr',
      armorGroup: 0,
      offsetX: 46,
      offsetY: -58,
      liveSpriteId: 'boss_c8_hatch_r',
      wreckedSpriteId: 'boss_c8_turret_wreck',
      aimsAtPlayer: true,
    },
  ],
  get shadowParts(): readonly BossShadowPartSpec[] {
    return isV8ArtEnabled() ? V8_SHADOWS : LEGACY_SHADOWS;
  },
  trackRuts: [],
  arcSocketOffsets: [
    [-46, 58],
    [46, 58],
    [-46, -58],
    [46, -58],
  ],
  get chainBlastPoints(): readonly (readonly [number, number])[] {
    return isV8ArtEnabled() ? V8_BLASTS : LEGACY_BLASTS;
  },
  turretShutterCue: {
    minPhaseIndex: 0,
    closedTint: 0x6f757c,
    ventColor: V03_LIVING.steamMid,
    steamJetLengthPx: 20,
  },
  get overlay(): BossVisualSpec['overlay'] {
    return isV8ArtEnabled() ? v8C8Overlay : undefined;
  },
  get hulkWhole(): boolean {
    return isV8ArtEnabled();
  },
  get overlayDrawsShutteredParts(): boolean {
    return isV8ArtEnabled();
  },
};
