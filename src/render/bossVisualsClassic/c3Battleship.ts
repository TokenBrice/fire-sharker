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
import type { SpriteId } from '../sprites/proceduralBakery';
import { isV8ArtEnabled } from '../v8art';
import { makeChainBlastPoints } from './shared';

// Stage 3 — Gargantuan Vertical Emerald Sea-Fortress Dreadnought (`boss_c3_battleship`, 148×208 logical / 296×416 2×).
// Ground truth: 1990 Fire Shark `boss_s3.png`. Stern cannon-bridge at the top (-Y), bow cutwater at the bottom (+Y).
// Part offsets mirror `BOSS_C3_BATTLESHIP` (`src/content/classic/bosses/c3Battleship.ts`) 1:1.
//
// v0.8 (`?v8art=1`, assets/sprites/c3-boss, tools/spritegen/buildC3Boss.ts): the same sim parts carry a towering
// dreadnought steaming north against the scrolling sea — pale planked decks, dark gunmetal pagoda bridge and funnel,
// four triple-gun main turrets in sponson bastions (the sim's corner "flak"), a six-tube mortar hatch and an armoured
// boiler skylight as the core — plus a render-only overlay (bow wave, side wash and stern wake, radar, funnel smoke,
// secondary mounts traversing, signal lamps, fires / oil / debris by damage tier, and a broken hull that sinks by the
// stern, drawn whole through the hulk pass). Sim offsets are unchanged.

const LEGACY_ANIMATED: readonly BossAnimatedLayerSpec[] = [
  // Tall frothy port & starboard wakes: crest hugs the flank at the bow and fans out toward the stern.
  {
    frames: ['boss_c3_wake_0', 'boss_c3_wake_1'],
    offsetX: -82,
    offsetY: 0,
    mirrorX: false,
    tickShift: 2,
    placement: 'under_hull',
  },
  {
    frames: ['boss_c3_wake_0', 'boss_c3_wake_1'],
    offsetX: 82,
    offsetY: 0,
    mirrorX: true,
    tickShift: 2,
    placement: 'under_hull',
  },
];

const LEGACY_SCARS: readonly BossScarLayerSpec[] = [
  {
    tierSprites: ['boss_c3_hull_scar_1', 'boss_c3_hull_scar_2', 'boss_c3_hull_scar_3'],
    offsetX: -24,
    offsetY: 4,
    mirrorX: false,
  },
  {
    tierSprites: ['boss_c3_hull_scar_1', 'boss_c3_hull_scar_2', 'boss_c3_hull_scar_3'],
    offsetX: 24,
    offsetY: 4,
    mirrorX: true,
  },
];

const LEGACY_CORES: readonly BossCoreVisualSpec[] = [
  {
    corePartId: 'boss_c3_battleship_core',
    armorGroup: 0,
    offsetX: 0,
    offsetY: 12,
    lockedSpriteId: 'boss_c3_core_locked',
    baySpriteId: 'boss_c3_core_bay',
    exposedSpriteId: 'boss_c3_core_exposed',
    shutter: {
      leftSpriteId: 'boss_c3_shutter_left',
      rightSpriteId: 'boss_c3_shutter_right',
      pocketHalfWPx: 12,
      maxVisibleH2x: 44,
      retractFactor: 0.78,
    },
    coreLightRgb: [0.28, 0.9, 1.0],
    coreLightRadius2x: 140,
    coreLightIntensity: 0.48,
    emitsTelegraph: true,
  },
];

const LEGACY_SHADOWS: readonly BossShadowPartSpec[] = [{ spriteId: 'boss_c3_hull', offsetX: 0, offsetY: 0, alphaScale: 0.85 }];

const LEGACY_BLASTS = makeChainBlastPoints(64, 160);

/** v0.8 pack sprite ids (assets/sprites/c3-boss) are outside the legacy `SpriteId` union. */
const sid = (id: string): SpriteId => id as SpriteId;

// ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────
// v0.8 dreadnought rig (geometry constants mirror tools/spritegen/units/bossC3/*.ts; tests pin them)
// ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────

/** Hull water shadow offset (screen px): long, to the lower-right (same as `HULL_SHADOW` in the wash generator). */
export const V8_C3_HULL_SHADOW = [10, 12] as const;
/** Wash frames (bow wave, side wash, stern wake): 2 px of travel per frame, 2 ticks per frame = the sea's scroll. */
export const V8_C3_WASH_FRAMES = 8;
/** Damage spots [x, y, radius, tier] — identical to `DAMAGE_SPOTS` in tools/spritegen/units/bossC3/damage.ts. */
export const V8_C3_DAMAGE_SPOTS: readonly (readonly [number, number, number, 1 | 2 | 3])[] = [
  [-36, -34, 7, 1], [30, 84, 6, 1], [42, 6, 6, 1],
  [-40, 22, 9, 2], [20, -88, 7, 2], [-24, 96, 8, 2],
  [36, -22, 9, 3], [-26, 74, 7, 3], [-44, -10, 8, 3], [12, 108, 8, 3],
];
/** Screen positions of render-only machinery: masthead radar, funnel mouth, the stern (wake start). */
export const V8_C3_RADAR = [0, -33] as const;
export const V8_C3_FUNNEL = [0, 40] as const;
const STERN_Y = 126;
/** Secondary twin mounts on the deck: [x, y, side] (they traverse slowly over their own beam). */
export const V8_C3_SECONDARIES: readonly (readonly [number, number, -1 | 1])[] = [[-38, -30, -1], [38, -30, 1], [-40, 20, -1], [40, 20, 1]];
const MAIN_TURRETS: readonly (readonly [string, number, number])[] = [
  ['boss_c3_battleship_flak_fl', -50, 58], ['boss_c3_battleship_flak_fr', 50, 58],
  ['boss_c3_battleship_flak_rl', -50, -58], ['boss_c3_battleship_flak_rr', 50, -58],
];
/** Entry glide length in sim ticks (`BOSS_ENTRY_TICKS`, src/sim/systems/boss.ts). */
const ENTRY_TICKS = 120;

const V8_ANIMATED: readonly BossAnimatedLayerSpec[] = [];
const V8_SCARS: readonly BossScarLayerSpec[] = [
  { tierSprites: [sid('v8b_c3_dmg_1'), sid('v8b_c3_dmg_2'), sid('v8b_c3_dmg_3')], offsetX: 0, offsetY: 0 },
];
const V8_CORES: readonly BossCoreVisualSpec[] = [
  {
    ...LEGACY_CORES[0]!,
    shutter: { leftSpriteId: 'boss_c3_shutter_left', rightSpriteId: 'boss_c3_shutter_right', pocketHalfWPx: 14, maxVisibleH2x: 48, retractFactor: 0.82 },
    // boiler-fire amber instead of the legacy cyan reactor (cyan would sit inside the pilot's aqua shot colour)
    coreLightRgb: [1.0, 0.62, 0.18],
    // f5: tighter and softer (was 150 / 0.6): the wide wash bleached the whole core casing near-white at near death
    coreLightRadius2x: 104,
    coreLightIntensity: 0.42,
  },
];
const V8_SHADOWS: readonly BossShadowPartSpec[] = [
  { spriteId: 'boss_c3_hull', offsetX: 0, offsetY: 0, alphaScale: 0.95, shadowDx: V8_C3_HULL_SHADOW[0], shadowDy: V8_C3_HULL_SHADOW[1] },
];
const V8_BLASTS = makeChainBlastPoints(60, 230);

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
  emit('v8b_c3_glow_amber', x, y - 4, layer, (big ? 0.5 : 0.34) + 0.12 * h01(Math.floor(time / 3) * 7 + seed), true);
  emit(`v8b_c3_${big ? 'bigfire' : 'fire'}_${k}`, x, y, layer);
}

function lamp(id: 'red' | 'white' | 'green', x: number, y: number, on: boolean, glow = 1): void {
  if (!on) {
    emit('v8b_c3_lamp_off', x, y, 'top');
    return;
  }
  emit(`v8b_c3_lamp_${id}_on`, x, y, 'top');
  emit(id === 'red' ? 'v8b_c3_glow_red' : 'v8b_c3_glow_lamp', x, y, 'top', 0.4 * glow, true);
}

/** Direction frame (0 west .. 4 south .. 8 east) for a slow render-only sweep over one beam. */
function sweepDir(t: number, i: number, side: -1 | 1): number {
  const a = 0.5 + 0.5 * Math.sin(t / (150 + i * 23) + i * 1.7);
  return side < 0 ? Math.round(a * 3) : 8 - Math.round(a * 3);
}

export function v8C3Overlay(s: Readonly<BossOverlayState>, out: BossOverlaySprite[]): void {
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
  // f5: the wash builds up as she steams in (at full strength the lead wake lay over the Stage 3 beach before the hull showed)
  if (!dead) emit(`v8b_c3_wash_${(tick >> 1) % V8_C3_WASH_FRAMES}`, 0, 0, 'under', entering ? 0.2 + 0.8 * entryT * entryT : 1);
  else if (age < 40) emit(`v8b_c3_wash_${(tick >> 2) % V8_C3_WASH_FRAMES}`, 0, 0, 'under', 1 - age / 40);
  if (tier >= 2 || dead) {
    // slicks and flotsam drift aft with the sea (1 px/tick) from the stern and fade out
    const n = dead ? 6 : tier >= 3 ? 5 : 3;
    for (let i = 0; i < n; i++) {
      const span = 200;
      const u = mod(t + i * (span / n) + i * 17, span);
      const x = Math.round((h01(i * 7 + Math.floor((t + i * (span / n) + i * 17) / span) * 3) - 0.5) * 40);
      const a = Math.min(1, (span - u) / 60) * (dead ? 0.9 : 0.8);
      emit(`v8b_c3_oil_${i % 3}`, x, STERN_Y - 10 + Math.round(u), 'under', a * 0.62);
      emit(`v8b_c3_debris_${i & 3}`, x + ((i & 1) ? 9 : -8), STERN_Y - 4 + Math.round(u), 'under', a);
    }
  }
  if (dead) {
    // the slick spreads around the sinking hull
    const g = Math.min(1, age / 90);
    for (const [i, [x, y]] of ([[-40, -20], [36, 30], [-24, 70], [30, -70], [0, 110], [-56, 40]] as const).entries()) {
      if (g * 6 < i) continue;
      emit(`v8b_c3_oil_${i % 3}`, x, y, 'under', 0.62);
    }
  }

  // ── Deck life: secondary mounts traverse slowly over their beams (until the deck burns at tier 3)
  if (!dead) {
    for (let i = 0; i < V8_C3_SECONDARIES.length; i++) {
      const [x, y, side] = V8_C3_SECONDARIES[i]!;
      const d = tier >= 3 && i % 2 === 0 ? (side < 0 ? 1 : 7) : sweepDir(t, i, side);
      emit(`v8b_c3_sec_d0${d}`, x, y, 'over');
    }
  }
  // progressive damage: fires stay lit at every spot of the current tier and below, steam / soot above them
  for (let i = 0; i < V8_C3_DAMAGE_SPOTS.length; i++) {
    const [x, y, r, k] = V8_C3_DAMAGE_SPOTS[i]!;
    if (k > tier) continue;
    // tier-1 hits smoulder, tier-2 holes pour soot, tier-3 hits are open fires (a few big flames, not a rash of them)
    if (k === 3) fire(x, y, t, i, r >= 8);
    if (k >= 2) puffs('v8b_c3_soot', 6, x + 2, y - 4, t, 2, 7, 20 + i, 'top', 0.8, 0.3, 0.16);
    else puffs('v8b_c3_smoke', 6, x, y - 2, t, 2, 6, 40 + i, 'over', 0.55, 0.35, 0.12);
  }
  // destroyed main turrets burn in their open barbettes, the magazine fire throwing black smoke
  if (!dead) {
    for (let i = 0; i < MAIN_TURRETS.length; i++) {
      const [id, x, y] = MAIN_TURRETS[i]!;
      if (s.partAlive(id)) continue;
      fire(x - 1, y + 1, t, 60 + i, false, 'top');
      puffs('v8b_c3_bigsoot', 6, x + 3, y - 6, t, 3, 7, 70 + i, 'top', 0.9, 0.3, 0.18);
    }
    if (!s.partAlive('boss_c3_battleship_hatch')) fire(0, -54, t, 80, false, 'top');
  }

  // ── The sealed boiler skylight glows through its grates until the four main turrets are gone
  if (!dead) {
    let armour = false;
    for (let i = 0; i < MAIN_TURRETS.length; i++) if (s.partAlive(MAIN_TURRETS[i]![0])) armour = true;
    if (armour) emit('v8b_c3_glow_core', 0, 12, 'top', 0.1 + 0.12 * (0.5 + 0.5 * Math.sin((t * Math.PI) / 20)), true);
  }

  // ── High machinery: masthead radar, funnel smoke (grey idle, black and heavy with damage)
  if (!dead) {
    emit(`v8b_c3_radar_${(tick >> 2) & 7}`, V8_C3_RADAR[0], V8_C3_RADAR[1], 'top');
    const heavy = tier >= 2;
    // she steams north: the plume streams aft (down-screen) and drifts to starboard on the breeze
    puffs(heavy ? 'v8b_c3_bigsoot' : 'v8b_c3_bigsmoke', 6, V8_C3_FUNNEL[0], V8_C3_FUNNEL[1], t, heavy ? 6 : 5, heavy ? 8 : 10, 1, 'top', heavy ? 0.92 : 0.88, -0.25, 0.22);
  }

  // ── Signal lamps: slow red masthead beacon, a white yardarm blinker spelling a short loop, stern light;
  //    during the entrance both yardarm lamps flash fast (she signals as she bears down on the player).
  if (!dead) {
    const slow = (t % 60) < 14;
    lamp('red', V8_C3_RADAR[0], V8_C3_RADAR[1] - 7, slow);
    if (entering || entryT < 1) {
      const fast = (t % 10) < 5;
      lamp('white', -13, -33, fast, 1.6);
      lamp('white', 13, -33, !fast, 1.6);
    } else {
      const morse = [1, 1, 0, 1, 1, 1, 0, 0, 1, 0, 1, 1, 1, 0, 0, 0];
      lamp('white', -13, -33, morse[Math.floor(t / 8) % morse.length] === 1);
      lamp('green', 13, -33, (t + 30) % 60 < 14, 0.8);
    }
    lamp('white', 0, STERN_Y - 2, (t + 15) % 90 < 50, 0.7);
  }

  // ── Defeat: fires all over the burning hull, a tall black column from the funnel, splashes from secondary blasts;
  //    once the hulk shows (age >= 82) the bow section keeps burning while the stern goes under.
  if (dead) {
    const fade = age < 82 ? 1 : Math.max(0, 1 - (age - 82) / 70);
    if (fade > 0) {
      const spots: readonly (readonly [number, number])[] = age < 82
        ? [[-30, -40], [28, -12], [0, 4], [-20, 30], [24, 60], [-8, 92], [40, -60], [-44, 60]]
        : [[-12, -6], [10, -4], [-34, -46], [26, -60], [-4, -86]];
      for (let i = 0; i < spots.length; i++) {
        const [x, y] = spots[i]!;
        fire(x, y, t, 90 + i, i % 2 === 0, 'top');
        if (i % 2 === 0) puffs('v8b_c3_bigsoot', 6, x + 4, y - 10, t, 2, 7, 100 + i, 'top', 0.9 * fade, 0.3, 0.2);
      }
      const cyc = Math.floor(t / 6);
      if (h01(cyc) < 0.6) {
        const k = mod(Math.floor(t / 3), 4);
        emit(`v8b_c3_splash_${k}`, Math.round((h01(cyc * 3) - 0.5) * 170), Math.round((h01(cyc * 5) - 0.5) * 240), 'under', fade);
      }
      if (h01(cyc + 77) < 0.5) emit(`v8b_c3_spark_${mod(Math.floor(t / 3), 3)}`, Math.round((h01(cyc * 9) - 0.5) * 80), Math.round((h01(cyc * 11) - 0.5) * 120), 'top', fade);
    }
  }
  target = [];
}

// ── Spec: legacy data with the flag off (byte-identical), dreadnought data with `?v8art=1` ─────────────────────────

export const BOSS_C3_VISUAL_SPEC: BossVisualSpec = {
  bossId: 'boss_c3_battleship',
  sectorId: 'classic_s3',
  layer: 'ground',
  hullSpriteId: 'boss_c3_hull',
  hullOffsetX: 0,
  hullOffsetY: 0,
  splitHulkSpriteId: 'boss_c3_hulk_split',
  get animatedLayers(): readonly BossAnimatedLayerSpec[] {
    return isV8ArtEnabled() ? V8_ANIMATED : LEGACY_ANIMATED;
  },
  get scarLayers(): readonly BossScarLayerSpec[] {
    return isV8ArtEnabled() ? V8_SCARS : LEGACY_SCARS;
  },
  get cores(): readonly BossCoreVisualSpec[] {
    return isV8ArtEnabled() ? V8_CORES : LEGACY_CORES;
  },
  parts: [
    {
      partId: 'boss_c3_battleship_flak_fl',
      armorGroup: 0,
      offsetX: -50,
      offsetY: 58,
      liveSpriteId: 'boss_c3_flak_l',
      wreckedSpriteId: 'boss_c3_turret_wreck',
      aimsAtPlayer: true,
    },
    {
      partId: 'boss_c3_battleship_flak_fr',
      armorGroup: 0,
      offsetX: 50,
      offsetY: 58,
      liveSpriteId: 'boss_c3_flak_r',
      wreckedSpriteId: 'boss_c3_turret_wreck_1',
      aimsAtPlayer: true,
    },
    {
      partId: 'boss_c3_battleship_flak_rl',
      armorGroup: 0,
      offsetX: -50,
      offsetY: -58,
      liveSpriteId: 'boss_c3_flak_l',
      wreckedSpriteId: 'boss_c3_turret_wreck_1',
      aimsAtPlayer: true,
    },
    {
      partId: 'boss_c3_battleship_flak_rr',
      armorGroup: 0,
      offsetX: 50,
      offsetY: -58,
      liveSpriteId: 'boss_c3_flak_r',
      wreckedSpriteId: 'boss_c3_turret_wreck',
      aimsAtPlayer: true,
    },
    {
      partId: 'boss_c3_battleship_hatch',
      armorGroup: 1,
      offsetX: 0,
      offsetY: -56,
      liveSpriteId: 'boss_c3_hatch',
      wreckedSpriteId: 'boss_c3_turret_wreck',
      aimsAtPlayer: false,
    },
  ],
  get shadowParts(): readonly BossShadowPartSpec[] {
    return isV8ArtEnabled() ? V8_SHADOWS : LEGACY_SHADOWS;
  },
  trackRuts: [],
  arcSocketOffsets: [
    [-50, 58],
    [50, 58],
    [-50, -58],
    [50, -58],
    [0, -56],
  ],
  get chainBlastPoints(): readonly (readonly [number, number])[] {
    return isV8ArtEnabled() ? V8_BLASTS : LEGACY_BLASTS;
  },
  get overlay(): BossVisualSpec['overlay'] {
    return isV8ArtEnabled() ? v8C3Overlay : undefined;
  },
  get hulkWhole(): boolean {
    return isV8ArtEnabled();
  },
};
