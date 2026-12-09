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

// Stage 5 — Faceted Diamond-Prow Stealth Hover-Fortress (`boss_c5_hover_tank`, 122×134 logical / 244×268 2×)
// with wide-sliding curved wing-shields (`±34 -> ±62` logical) revealing spinning twin-turbine engine bays.
//
// Draw order (renderer): under_hull plumes -> hull -> shadows -> over_hull turbines -> scars -> pods -> core.
// The spinning turbine layer therefore sits beneath the closed wing-shields and is physically revealed as the
// pods glide outward; mirrored L/R layers give counter-rotating twin intakes.
//
// v0.8 (`?v8art=1`, assets/sprites/c5-boss, tools/spritegen/buildC5Boss.ts, wave 3 b5): the same sim parts carry a
// giant armoured hovercraft fortress in deep blue-grey, bone white and signal orange — a broad hull riding a black
// rubber skirt, two huge lift fans, a command bridge, the core as the heavy twin-gun turret (its roof hatch is the weak
// point) and the two shield pods gliding in deep slide channels with 5-tube launchers that traverse toward the player —
// plus a render-only overlay (detached soft ground shadow with hover bob, dust ring blown out from the skirt, spinning
// fan blades, secondary mounts, exhaust, lamps, fires by damage tier, a stalled burning fan, the cushion bleeding out
// at tier 3, and a wreck that drops to the ground and breaks, drawn whole through the hulk pass). Sim offsets unchanged.

const LEGACY_ANIMATED: readonly BossAnimatedLayerSpec[] = [
  // Cobalt-cyan undercarriage hover-jet plumes beneath the engine bays
  {
    frames: ['boss_c5_thruster_0', 'boss_c5_thruster_1'],
    offsetX: -38,
    offsetY: 50,
    mirrorX: false,
    tickShift: 1,
    placement: 'under_hull',
  },
  {
    frames: ['boss_c5_thruster_0', 'boss_c5_thruster_1'],
    offsetX: 38,
    offsetY: 50,
    mirrorX: true,
    tickShift: 1,
    placement: 'under_hull',
  },
  // Spinning twin intake turbines inside the recessed flank engine bays (revealed as the shields slide out)
  {
    frames: ['boss_c5_turbine_thruster_0', 'boss_c5_turbine_thruster_1', 'boss_c5_turbine_thruster_2'],
    offsetX: -38,
    offsetY: 3,
    mirrorX: false,
    tickShift: 1,
    placement: 'over_hull',
  },
  {
    frames: ['boss_c5_turbine_thruster_0', 'boss_c5_turbine_thruster_1', 'boss_c5_turbine_thruster_2'],
    offsetX: 38,
    offsetY: 3,
    mirrorX: true,
    tickShift: 1,
    placement: 'over_hull',
  },
];

const LEGACY_SCARS: readonly BossScarLayerSpec[] = [
  {
    tierSprites: ['boss_c5_hull_scar_1', 'boss_c5_hull_scar_2', 'boss_c5_hull_scar_3'],
    offsetX: -22,
    offsetY: 2,
    mirrorX: false,
  },
  {
    tierSprites: ['boss_c5_hull_scar_1', 'boss_c5_hull_scar_2', 'boss_c5_hull_scar_3'],
    offsetX: 22,
    offsetY: 2,
    mirrorX: true,
  },
];

const LEGACY_CORES: readonly BossCoreVisualSpec[] = [
  {
    corePartId: 'boss_c5_hover_tank_core',
    armorGroup: 0,
    offsetX: 0,
    offsetY: 2,
    lockedSpriteId: 'boss_c5_core_locked',
    baySpriteId: 'boss_c5_core_bay',
    exposedSpriteId: 'boss_c5_core_exposed',
    shutter: {
      leftSpriteId: 'boss_c5_shutter_left',
      rightSpriteId: 'boss_c5_shutter_right',
      pocketHalfWPx: 14,
      maxVisibleH2x: 52,
      retractFactor: 0.8,
    },
    coreLightRgb: [0.3, 0.74, 1.0],
    coreLightRadius2x: 124,
    coreLightIntensity: 0.48,
    emitsTelegraph: true,
  },
];

const LEGACY_PARTS: readonly BossPartVisualSpec[] = [
  {
    partId: 'boss_c5_hover_tank_pod_l',
    armorGroup: 0,
    offsetX: -34,
    offsetY: 4,
    liveSpriteId: 'boss_c5_pod_l',
    wreckedSpriteId: 'boss_c5_turret_wreck',
    aimsAtPlayer: false,
  },
  {
    partId: 'boss_c5_hover_tank_pod_r',
    armorGroup: 0,
    offsetX: 34,
    offsetY: 4,
    liveSpriteId: 'boss_c5_pod_r',
    wreckedSpriteId: 'boss_c5_turret_wreck_1',
    aimsAtPlayer: false,
  },
];

const LEGACY_SHADOWS: readonly BossShadowPartSpec[] = [
  { spriteId: 'boss_c5_hull', offsetX: 0, offsetY: 0, alphaScale: 0.88 },
  // Live part-bound shadows track each wing-shield as it glides and vanish when the pod is destroyed
  { spriteId: 'boss_c5_pod_l', offsetX: -34, offsetY: 4, alphaScale: 0.8, partId: 'boss_c5_hover_tank_pod_l' },
  { spriteId: 'boss_c5_pod_r', offsetX: 34, offsetY: 4, alphaScale: 0.8, partId: 'boss_c5_hover_tank_pod_r' },
];

const LEGACY_BLASTS = makeChainBlastPoints(54, 50);

/** v0.8 pack sprite ids (assets/sprites/c5-boss) are outside the legacy `SpriteId` union. */
const sid = (id: string): SpriteId => id as SpriteId;

// ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────
// v0.8 hover-fortress rig (geometry constants mirror tools/spritegen/units/bossC5/*.ts; tests pin them)
// ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────

/** Ground shadow offset of the hovering hull (screen px, lower-right): the gap sells the hover height. */
export const V8_C5_HOVER_SHADOW = [18, 24] as const;
/** Shadow offset once the cushion bleeds out at tier 3 (the hull sinks lower), and on the ground (dropped wreck). */
const SAG_SHADOW = [12, 15] as const;
const GROUND_SHADOW = [3, 4] as const;
/** Dust ring frames (2 ticks each) and fan blade frames. */
export const V8_C5_DUST_FRAMES = 8;
export const V8_C5_FAN_FRAMES = 6;
/** Damage spots [x, y, radius, tier] — identical to `DAMAGE_SPOTS` in tools/spritegen/units/bossC5/damage.ts. */
export const V8_C5_DAMAGE_SPOTS: readonly (readonly [number, number, number, 1 | 2 | 3])[] = [
  [-62, 32, 6, 1], [28, -54, 5, 1], [64, -14, 5, 1],
  [-30, 44, 7, 2], [62, 40, 7, 2], [-8, -58, 6, 2],
  [44, 52, 8, 3], [-70, -20, 6, 3], [14, -40, 7, 3], [-44, 58, 6, 3],
];
/** Lift fans [x, y] (duct centres), secondary mounts [x, y, side], rear jet nozzles [x, y], bridge mast lamp. */
export const V8_C5_FANS: readonly (readonly [number, number])[] = [[-50, -38], [50, -38]];
export const V8_C5_SECONDARIES: readonly (readonly [number, number, -1 | 1])[] = [[-50, 40, -1], [50, 40, 1]];
export const V8_C5_NOZZLES: readonly (readonly [number, number])[] = [[-27, -66], [27, -66]];
const MAST_LAMP = [-12, -55] as const;
const PODS = ['boss_c5_hover_tank_pod_l', 'boss_c5_hover_tank_pod_r'] as const;
/** Defeat-sequence age at which the hulk replaces the hull (the cushion has died and the hull has dropped). */
const HULK_AGE = 82;

const V8_ANIMATED: readonly BossAnimatedLayerSpec[] = [];
const V8_SCARS: readonly BossScarLayerSpec[] = [
  { tierSprites: [sid('v8b_c5_dmg_1'), sid('v8b_c5_dmg_2'), sid('v8b_c5_dmg_3')], offsetX: 0, offsetY: 0 },
];
const V8_CORES: readonly BossCoreVisualSpec[] = [
  {
    ...LEGACY_CORES[0]!,
    shutter: { leftSpriteId: 'boss_c5_shutter_left', rightSpriteId: 'boss_c5_shutter_right', pocketHalfWPx: 10, maxVisibleH2x: 40, retractFactor: 0.9 },
    // reactor amber instead of the legacy cyan (cyan would sit inside the pilot's aqua shot colour)
    coreLightRgb: [1.0, 0.62, 0.18],
    coreLightRadius2x: 84,
    coreLightIntensity: 0.38,
  },
];
// The shield pods carry aimed 5-way fan launchers: with the art on they traverse toward the player through their
// 9-direction frames (the renderer adds the firing recoil). Offsets are the sim's.
const V8_PARTS: readonly BossPartVisualSpec[] = LEGACY_PARTS.map((p) => ({ ...p, aimsAtPlayer: true }));
/** The hover shadow is an overlay (detached, soft, bobbing); no hull-bound shadow pieces. */
const V8_SHADOWS: readonly BossShadowPartSpec[] = [];
const V8_BLASTS = makeChainBlastPoints(78, 70);

// ── Overlay (render-only; pure function of the frame's boss state) ──────────────────────────────────────────────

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

/** Puff column: `n` puffs cycling through 6 frames of `ticksPer` ticks, rising and drifting down-right. */
function puffs(prefix: string, x: number, y: number, time: number, n: number, ticksPer: number, seed: number, layer: BossOverlayLayer, alpha: number, rise: number, drift: number): void {
  const frames = 6;
  const life = frames * ticksPer;
  for (let i = 0; i < n; i++) {
    const age = mod(time + (i * life) / n + seed * 7, life);
    const k = Math.min(frames - 1, Math.floor(age / ticksPer));
    const j = h01(seed * 31 + i + Math.floor((time + (i * life) / n + seed * 7) / life) * 13);
    emit(`${prefix}_${k}`, Math.round(x + age * drift + (j - 0.5) * 4), Math.round(y - age * rise + age * 0.4), layer, alpha * (k >= frames - 2 ? 0.7 : 1));
  }
}

function fire(x: number, y: number, time: number, seed: number, big: boolean, layer: BossOverlayLayer = 'top'): void {
  const k = (Math.floor(time / 3) + seed) & 3;
  emit('v8b_c5_glow_amber', x, y - 4, layer, (big ? 0.5 : 0.34) + 0.12 * h01(Math.floor(time / 3) * 7 + seed), true);
  emit(`v8b_c5_${big ? 'bigfire' : 'fire'}_${k}`, x, y, layer);
}

function lamp(id: 'red' | 'white' | 'amber', x: number, y: number, on: boolean, glow = 1): void {
  if (!on) {
    emit('v8b_c5_lamp_off', x, y, 'top');
    return;
  }
  emit(`v8b_c5_lamp_${id}_on`, x, y, 'top');
  emit(id === 'red' ? 'v8b_c5_glow_red' : id === 'amber' ? 'v8b_c5_glow_amber' : 'v8b_c5_glow_lamp', x, y, 'top', (id === 'amber' ? 0.22 : 0.4) * glow, true);
}

/** Direction frame (0 west .. 4 south .. 8 east) for a slow render-only sweep over one bow quarter. */
function sweepDir(t: number, i: number, side: -1 | 1): number {
  const a = 0.5 + 0.5 * Math.sin(t / (130 + i * 31) + i * 2.1);
  return side < 0 ? 1 + Math.round(a * 3) : 7 - Math.round(a * 3);
}

export function v8C5Overlay(s: Readonly<BossOverlayState>, out: BossOverlaySprite[]): void {
  used = 0;
  target = out;
  const t = s.time;
  const tick = s.tick;
  const dead = s.wreckAge >= 0;
  const age = dead ? s.wreckAge : 0;
  const hulk = dead && age >= HULK_AGE;
  const tier = dead ? 3 : s.scarTier;
  const entering = !dead && s.entryTicksLeft > 0;

  // ── Ground shadow: detached and soft (penumbra + core), bobbing with the cushion; lower once the cushion bleeds
  //    out at tier 3 (and wobbling: the hull lists), and settling to the ground through the defeat sequence.
  if (!hulk) {
    let dx: number = V8_C5_HOVER_SHADOW[0], dy: number = V8_C5_HOVER_SHADOW[1];
    if (dead) {
      const k = Math.min(1, age / 70);
      dx = Math.round(SAG_SHADOW[0] + (GROUND_SHADOW[0] - SAG_SHADOW[0]) * k);
      dy = Math.round(SAG_SHADOW[1] + (GROUND_SHADOW[1] - SAG_SHADOW[1]) * k);
    } else if (tier >= 3) {
      const w = Math.sin(t / 11) > 0.6 ? 1 : 0;
      dx = SAG_SHADOW[0] + w; dy = SAG_SHADOW[1] + w;
    } else {
      const bob = Math.round(Math.sin((t * Math.PI * 2) / 96));
      dx += bob; dy += bob;
    }
    emit('v8b_c5_shadow_soft', dx, dy, 'shadow', 0.5);
    emit('v8b_c5_shadow', dx, dy, 'shadow', 0.7);
  }

  // ── Dust ring blown out from under the skirt (heavier on entry, ragged once the cushion is failing), a dust
  //    burst as the dead hull slams down, then scorch marks under the hulk.
  if (!dead) {
    const a = entering ? 1 : tier >= 3 ? 0.65 + 0.3 * h01(tick >> 2) : 0.85;
    emit(`v8b_c5_dust_${(tick >> 1) % V8_C5_DUST_FRAMES}`, 0, 0, 'under', a * 0.75);
  } else if (age < 60) {
    emit(`v8b_c5_dust_${(tick >> 2) % V8_C5_DUST_FRAMES}`, 0, 0, 'under', 0.8 * (1 - age / 60));
  }
  if (dead && age >= 56 && age < 140) {
    // the cushion dies: a ring of dust bursts out as the hull slams onto the ground
    const k = Math.min(5, Math.floor((age - 56) / 8));
    const fade = age < 110 ? 1 : 1 - (age - 110) / 30;
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2 + 0.3;
      const r = 84 + (age - 56) * 0.3 + (i & 1) * 5;
      emit(`v8b_c5_bigdust_${mod(k + (i & 1), 6)}`, Math.round(Math.cos(a) * r), Math.round(Math.sin(a) * r * 0.82), 'under', 0.6 * fade);
    }
  }
  if (hulk) {
    emit('v8b_c5_scorch_1', -30, 20, 'under', 0.85);
    emit('v8b_c5_scorch_0', 42, -22, 'under', 0.85);
  }

  if (!dead) {
    // ── Rear jet exhaust flicker (stronger on entry)
    for (let i = 0; i < V8_C5_NOZZLES.length; i++) {
      const [x, y] = V8_C5_NOZZLES[i]!;
      if (tier >= 3 && i === 0) continue; // port jet out
      emit(`v8b_c5_exhaust_${mod((tick >> 1) + i, 3)}`, x, y, 'over', entering ? 1 : 0.85);
    }
    // ── Lift fans: blades spin in the ducts; the port fan stalls at tier 2 (smoking) and burns at tier 3, the
    //    starboard fan slows as the cushion bleeds out
    for (let i = 0; i < V8_C5_FANS.length; i++) {
      const [x, y] = V8_C5_FANS[i]!;
      const stalled = tier >= 2 && i === 0;
      const shift = tier >= 3 ? 2 : 0;
      const f = stalled ? 2 : mod((tick >> shift) * (i === 0 ? 1 : -1) + i * 3, V8_C5_FAN_FRAMES);
      emit(`v8b_c5_fan_${f}`, x, y, 'over');
      if (stalled) {
        puffs('v8b_c5_bigsoot', x + 2, y - 4, t, 3, 7, 3 + i, 'top', 0.85, 0.3, 0.18);
        if (tier >= 3) fire(x - 2, y + 3, t, 5 + i, true);
      }
    }
    // ── Secondary mounts traverse slowly over the bow quarters (the starboard one is knocked out at tier 3)
    for (let i = 0; i < V8_C5_SECONDARIES.length; i++) {
      const [x, y, side] = V8_C5_SECONDARIES[i]!;
      const d = tier >= 3 && i === 1 ? 6 : sweepDir(t, i, side);
      emit(`v8b_c5_sec_d0${d}`, x, y, 'over');
    }
  }

  // ── Progressive damage: smoulder (tier 1), soot (tier 2), open fires (tier 3); destroyed pods burn in the channel
  if (!dead) {
    for (let i = 0; i < V8_C5_DAMAGE_SPOTS.length; i++) {
      const [x, y, r, k] = V8_C5_DAMAGE_SPOTS[i]!;
      if (k > tier) continue;
      if (k === 3) fire(x, y, t, i, r >= 7);
      if (k >= 2) puffs('v8b_c5_soot', x + 2, y - 4, t, 2, 7, 20 + i, 'top', 0.8, 0.3, 0.16);
      else puffs('v8b_c5_smoke', x, y - 2, t, 2, 6, 40 + i, 'over', 0.55, 0.35, 0.12);
    }
    const podX = [-34, 34];
    for (let i = 0; i < PODS.length; i++) {
      if (s.partAlive(PODS[i]!)) continue;
      fire(podX[i]! - 1, 6, t, 60 + i, false);
      puffs('v8b_c5_bigsoot', podX[i]! + 3, -2, t, 3, 7, 70 + i, 'top', 0.9, 0.3, 0.18);
    }
    // the sealed reactor hatch glows through its slits while both shield pods stand
    let armour = false;
    for (let i = 0; i < PODS.length; i++) if (s.partAlive(PODS[i]!)) armour = true;
    if (armour) emit('v8b_c5_glow_core', 0, 2, 'top', 0.1 + 0.12 * (0.5 + 0.5 * Math.sin((t * Math.PI) / 20)), true);
  }

  // ── Lamps: red mast beacon, amber hazard blinkers on the bow corners (fast during the entrance), white tail lights
  if (!dead) {
    lamp('red', MAST_LAMP[0], MAST_LAMP[1], (t % 60) < 14);
    const fast = entering ? (t % 10) < 5 : (t % 40) < 8;
    lamp('amber', -64, 52, fast, entering ? 1.6 : 1);
    lamp('amber', 64, 52, entering ? !fast : (t + 20) % 40 < 8, entering ? 1.6 : 1);
    lamp('white', -44, -66, (t + 15) % 90 < 50, 0.35);
    lamp('white', 44, -66, (t + 15) % 90 < 50, 0.35);
  }

  // ── Defeat: fires all over the hull as the cushion dies, sparks; once the hulk shows it keeps burning in the crack
  if (dead) {
    const fade = age < HULK_AGE ? 1 : Math.max(0, 1 - (age - HULK_AGE) / 70);
    if (fade > 0) {
      const spots: readonly (readonly [number, number])[] = !hulk
        ? [[-50, -38], [30, -20], [0, 30], [-40, 40], [54, 44], [-20, -54], [62, -20]]
        : [[-6, 10], [24, -2], [-40, 20], [46, -12], [-62, 30]];
      for (let i = 0; i < spots.length; i++) {
        const [x, y] = spots[i]!;
        fire(x, y, t, 90 + i, i % 2 === 0);
        if (i % 2 === 0) puffs('v8b_c5_bigsoot', x + 4, y - 10, t, 2, 7, 100 + i, 'top', 0.9 * fade, 0.3, 0.2);
      }
      const cyc = Math.floor(t / 6);
      if (h01(cyc + 77) < 0.55) emit(`v8b_c5_spark_${mod(Math.floor(t / 3), 3)}`, Math.round((h01(cyc * 9) - 0.5) * 150), Math.round((h01(cyc * 11) - 0.5) * 120), 'top', fade);
      if (h01(cyc + 31) < 0.4) emit(`v8b_c5_debris_${mod(cyc, 4)}`, Math.round((h01(cyc * 3) - 0.5) * 200), Math.round((h01(cyc * 5) - 0.5) * 170), 'under', fade);
    }
  }
  target = [];
}

// ── Spec: legacy data with the flag off (byte-identical), hover-fortress data with `?v8art=1` ───────────────────────

export const BOSS_C5_VISUAL_SPEC: BossVisualSpec = {
  bossId: 'boss_c5_hover_tank',
  sectorId: 'classic_s5',
  layer: 'ground',
  hullSpriteId: 'boss_c5_hull',
  hullOffsetX: 0,
  hullOffsetY: 0,
  splitHulkSpriteId: 'boss_c5_hulk_split',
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
    [-34, 4],
    [34, 4],
    [0, 2],
    [-38, -18],
    [38, -18],
  ],
  get chainBlastPoints(): readonly (readonly [number, number])[] {
    return isV8ArtEnabled() ? V8_BLASTS : LEGACY_BLASTS;
  },
  get overlay(): BossVisualSpec['overlay'] {
    return isV8ArtEnabled() ? v8C5Overlay : undefined;
  },
  get hulkWhole(): boolean {
    return isV8ArtEnabled();
  },
};
