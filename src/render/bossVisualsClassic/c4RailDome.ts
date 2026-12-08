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

// Stage 4 — Dual-Track Rail Siege Fortress (`boss_c4_rail_dome`, 100×154 logical / 200×308 2×)
// + independent right-track steel-emerald Armored Gun-Train Car (42×74 logical / 84×148 2×).
// Ground truth: `boss_s4.png` (1990 *Fire Shark*, `$61` body + `$46` armour + `$45` core, `$BD54`).
// Part offsets mirror `BOSS_C4_RAIL_DOME` (`src/content/classic/bosses/c4RailDome.ts`) 1:1.
//
// v0.8 (`?v8art=1`, assets/sprites/c4-boss, tools/spritegen/buildC4Boss.ts, task b4): the same sim parts carry an
// armoured railway fortress traversing the chasm on two east-west trestles — a great segmented dome (the core: its
// crown petals open as the fortress loses parts and enters phase 2), louvred radiator banks on its shoulders, twin
// rail cannons on the gun deck (9 direction frames), an engine house with a tall stack, and the gun-train car
// shuttling on its own spur in an outrigger cradle — plus a render-only overlay (trestles, bogies rolling with the
// traverse, long hard ground shadow, crown petals, stack smoke and steam, signal lamps, fires by damage tier, and a
// broken, burning machine drawn whole through the hulk pass). Sim offsets are unchanged.

const LEGACY_ANIMATED: readonly BossAnimatedLayerSpec[] = [
  // Heavy dark-steel rail bogies peeking out at the fortress waist & shoulders
  {
    frames: ['boss_c4_bogie_0', 'boss_c4_bogie_1'],
    offsetX: -44,
    offsetY: 4,
    mirrorX: false,
    tickShift: 2,
    placement: 'under_hull',
  },
  {
    frames: ['boss_c4_bogie_0', 'boss_c4_bogie_1'],
    offsetX: 44,
    offsetY: 4,
    mirrorX: true,
    tickShift: 2,
    placement: 'under_hull',
  },
  // Gun-train wheel trucks ride with the car on the right-hand track (hidden once the car is destroyed)
  {
    frames: ['boss_c4_gun_car_bogie_0', 'boss_c4_gun_car_bogie_1'],
    offsetX: 0,
    offsetY: 0,
    mirrorX: false,
    tickShift: 2,
    placement: 'under_hull',
    partId: 'boss_c4_rail_dome_gun_car',
  },
];

const LEGACY_SCARS: readonly BossScarLayerSpec[] = [
  {
    tierSprites: ['boss_c4_hull_scar_1', 'boss_c4_hull_scar_2', 'boss_c4_hull_scar_3'],
    offsetX: -19,
    offsetY: 4,
    mirrorX: false,
  },
  {
    tierSprites: ['boss_c4_hull_scar_1', 'boss_c4_hull_scar_2', 'boss_c4_hull_scar_3'],
    offsetX: 19,
    offsetY: 4,
    mirrorX: true,
  },
];

const LEGACY_CORES: readonly BossCoreVisualSpec[] = [
  {
    corePartId: 'boss_c4_rail_dome_core',
    armorGroup: 0,
    offsetX: 0,
    offsetY: -8,
    lockedSpriteId: 'boss_c4_core_locked',
    baySpriteId: 'boss_c4_core_bay',
    exposedSpriteId: 'boss_c4_core_exposed',
    shutter: {
      leftSpriteId: 'boss_c4_shutter_left',
      rightSpriteId: 'boss_c4_shutter_right',
      pocketHalfWPx: 15,
      maxVisibleH2x: 60,
      retractFactor: 0.78,
    },
    coreLightRgb: [1.0, 0.54, 0.16],
    coreLightRadius2x: 128,
    coreLightIntensity: 0.46,
    emitsTelegraph: true,
  },
];

const LEGACY_PARTS: readonly BossPartVisualSpec[] = [
  {
    partId: 'boss_c4_rail_dome_armor_l',
    armorGroup: 0,
    offsetX: -36,
    offsetY: -10,
    liveSpriteId: 'boss_c4_armor_l',
    wreckedSpriteId: 'boss_c4_turret_wreck',
    aimsAtPlayer: false,
  },
  {
    partId: 'boss_c4_rail_dome_armor_r',
    armorGroup: 0,
    offsetX: 36,
    offsetY: -10,
    liveSpriteId: 'boss_c4_armor_r',
    wreckedSpriteId: 'boss_c4_turret_wreck_1',
    aimsAtPlayer: false,
  },
  {
    partId: 'boss_c4_rail_dome_cannon_l',
    armorGroup: 0,
    offsetX: -26,
    offsetY: 44,
    liveSpriteId: 'boss_c4_cannon_l',
    wreckedSpriteId: 'boss_c4_turret_wreck_1',
    aimsAtPlayer: true,
  },
  {
    partId: 'boss_c4_rail_dome_cannon_r',
    armorGroup: 0,
    offsetX: 26,
    offsetY: 44,
    liveSpriteId: 'boss_c4_cannon_r',
    wreckedSpriteId: 'boss_c4_turret_wreck',
    aimsAtPlayer: true,
  },
  {
    // Independent right-track Gun-Train Car: glides up/down its own rail and vanishes cleanly when destroyed.
    partId: 'boss_c4_rail_dome_gun_car',
    armorGroup: 1,
    offsetX: 72,
    offsetY: 8,
    liveSpriteId: 'boss_c4_gun_car',
    wreckedSpriteId: 'boss_c4_turret_wreck',
    aimsAtPlayer: false,
    hideWhenWrecked: true,
  },
];

const LEGACY_SHADOWS: readonly BossShadowPartSpec[] = [
  { spriteId: 'boss_c4_hull', offsetX: 0, offsetY: 0, alphaScale: 0.9 },
  { spriteId: 'boss_c4_gun_car', offsetX: 72, offsetY: 8, alphaScale: 0.85, partId: 'boss_c4_rail_dome_gun_car' },
];

const LEGACY_BLASTS = makeChainBlastPoints(48, 70);

/** v0.8 pack sprite ids (assets/sprites/c4-boss) are outside the legacy `SpriteId` union. */
const sid = (id: string): SpriteId => id as SpriteId;

// ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────
// v0.8 railway-fortress rig (geometry constants mirror tools/spritegen/units/bossC4/*.ts; tests pin them)
// ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────

/** Hull ground shadow offset (screen px): long and hard to the lower-right (`HULL_SHADOW` in the generator). */
export const V8_C4_HULL_SHADOW = [12, 16] as const;
/** Trestle shadow offset onto the gorge floor (`TRESTLE_SHADOW`). */
export const V8_C4_TRESTLE_SHADOW = [7, 18] as const;
/** East-west trestle rows (screen y from the boss origin at hover height; `TRESTLE_YS`). */
export const V8_C4_TRESTLE_YS: readonly number[] = [-46, 50];
/** Fortress bogies [x, y] (`BOGIES`), rolling frames and px of traverse per frame (`BOGIE_FRAMES`, `BOGIE_PX_PER_FRAME`). */
export const V8_C4_BOGIES: readonly (readonly [number, number])[] = [[-58, -46], [-58, 50], [72, -46], [72, 50]];
export const V8_C4_BOGIE_FRAMES = 8;
export const V8_C4_BOGIE_PX = (2 * Math.PI * 4.2) / 8;
/** Crown opening frames (`CROWN_OPEN`). */
export const V8_C4_CROWN_FRAMES = 5;
/** Damage spots [x, y, radius, tier] — identical to `DAMAGE_SPOTS` in tools/spritegen/units/bossC4/damage.ts. */
export const V8_C4_DAMAGE_SPOTS: readonly (readonly [number, number, number, 1 | 2 | 3])[] = [
  [-40, 14, 6, 1], [-18, -52, 6, 1], [17, 16, 6, 1],
  [-17, 14, 8, 2], [38, 50, 7, 2], [6, -46, 7, 2], [72, -30, 6, 2],
  [24, -2, 9, 3], [-32, 42, 7, 3], [-40, -44, 7, 3], [42, 22, 7, 3], [-3, 24, 7, 3],
];
/** Screen positions of render-only machinery: stack mouth, the two exhausts, the signal mast head, buffer lamps. */
export const V8_C4_STACK = [-24, -66] as const;
const EXHAUSTS: readonly (readonly [number, number])[] = [[12, -62], [20, -62]];
const MAST = [39, -72] as const;
const FORTRESS_PARTS = ['boss_c4_rail_dome_armor_l', 'boss_c4_rail_dome_armor_r', 'boss_c4_rail_dome_cannon_l', 'boss_c4_rail_dome_cannon_r'] as const;
const PART_SOCKETS: readonly (readonly [string, number, number])[] = [
  ['boss_c4_rail_dome_armor_l', -36, -10], ['boss_c4_rail_dome_armor_r', 36, -10],
  ['boss_c4_rail_dome_cannon_l', -26, 44], ['boss_c4_rail_dome_cannon_r', 26, 44],
];
const GUN_CAR = 'boss_c4_rail_dome_gun_car';
/** Sim entry glide (src/sim/systems/boss.ts: 120 ticks from y -48 px at the boss def's 1.5 px/tick, holding at hover 96). */
const ENTRY_TICKS = 120;
const ENTRY_Y0 = -48;
const ENTRY_SPEED = 1.5;
const HOVER_Y = 96;

const V8_ANIMATED: readonly BossAnimatedLayerSpec[] = [
  // the gun car's wheel trucks ride with the car (drawn over the cradle, under the car)
  { frames: [sid('v8b_c4_truck_0'), sid('v8b_c4_truck_1')], offsetX: 0, offsetY: 0, mirrorX: false, tickShift: 3, placement: 'over_hull', partId: GUN_CAR },
];
const V8_SCARS: readonly BossScarLayerSpec[] = [
  { tierSprites: [sid('v8b_c4_dmg_1'), sid('v8b_c4_dmg_2'), sid('v8b_c4_dmg_3')], offsetX: 0, offsetY: 0 },
];
const V8_CORES: readonly BossCoreVisualSpec[] = [
  {
    corePartId: 'boss_c4_rail_dome_core',
    armorGroup: 0,
    offsetX: 0,
    offsetY: -8,
    lockedSpriteId: 'boss_c4_core_locked',
    baySpriteId: 'boss_c4_core_bay',
    exposedSpriteId: 'boss_c4_core_exposed',
    // no sliding shutters: the dome crown's petals (overlay) open instead
    // kept low: a stronger light washes the pale dome out to white around the open crown
    coreLightRgb: [1.0, 0.56, 0.16],
    coreLightRadius2x: 104,
    coreLightIntensity: 0.34,
    emitsTelegraph: true,
  },
];
const V8_PARTS: readonly BossPartVisualSpec[] = LEGACY_PARTS.map((p) => {
  if (p.partId === 'boss_c4_rail_dome_armor_l') return { ...p, wreckedSpriteId: sid('v8b_c4_bank_wreck_l') };
  if (p.partId === 'boss_c4_rail_dome_armor_r') return { ...p, wreckedSpriteId: sid('v8b_c4_bank_wreck_r') };
  // the car stays on screen once destroyed: knocked off its spur, burning in the cradle
  if (p.partId === GUN_CAR) return { ...p, wreckedSpriteId: sid('v8b_c4_gun_car_wreck'), hideWhenWrecked: false };
  return p;
});
const V8_SHADOWS: readonly BossShadowPartSpec[] = [
  // the hull's own shadow is an overlay sprite (it has to fall across the trestles, which are overlay sprites too)
  { spriteId: 'boss_c4_gun_car', offsetX: 72, offsetY: 8, alphaScale: 0.9, partId: GUN_CAR, shadowDx: 5, shadowDy: 7 },
];
const V8_BLASTS = makeChainBlastPoints(62, 120);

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

/** Puff column: `n` puffs cycling through `frames` frames of `ticksPer` ticks, rising (north) and drifting east. */
function puffs(prefix: string, frames: number, x: number, y: number, time: number, n: number, ticksPer: number, seed: number, layer: BossOverlayLayer, alpha: number, rise: number, drift: number): void {
  const life = frames * ticksPer;
  for (let i = 0; i < n; i++) {
    const age = mod(time + (i * life) / n + seed * 7, life);
    const k = Math.min(frames - 1, Math.floor(age / ticksPer));
    const j = h01(seed * 31 + i + Math.floor((time + (i * life) / n + seed * 7) / life) * 13);
    emit(`${prefix}_${k}`, Math.round(x + age * drift + (j - 0.5) * 4), Math.round(y - age * rise), layer, alpha * (k >= frames - 2 ? 0.7 : 1));
  }
}

function fire(x: number, y: number, time: number, seed: number, big: boolean, layer: BossOverlayLayer = 'over', alpha = 1): void {
  const k = (Math.floor(time / 3) + seed) & 3;
  emit('v8b_c4_glow_amber', x, y - 4, layer, ((big ? 0.5 : 0.34) + 0.12 * h01(Math.floor(time / 3) * 7 + seed)) * alpha, true);
  emit(`v8b_c4_${big ? 'bigfire' : 'fire'}_${k}`, x, y, layer, alpha);
}

function lamp(id: 'red' | 'white' | 'green', x: number, y: number, on: boolean, glow = 1): void {
  if (!on) {
    emit('v8b_c4_lamp_off', x, y, 'top');
    return;
  }
  emit(`v8b_c4_lamp_${id}_on`, x, y, 'top');
  emit(id === 'red' ? 'v8b_c4_glow_red' : 'v8b_c4_glow_lamp', x, y, 'top', 0.4 * glow, true);
}

/** Crown frame: the petals open one step per fortress part lost and one more in phase 2; wide open once exposed. */
export function v8C4CrownFrame(s: Readonly<BossOverlayState>): number {
  if (s.wreckAge >= 0) return V8_C4_CROWN_FRAMES - 1;
  let dead = 0;
  for (const id of FORTRESS_PARTS) if (!s.partAlive(id)) dead++;
  if (dead >= FORTRESS_PARTS.length) return V8_C4_CROWN_FRAMES - 1;
  return Math.min(V8_C4_CROWN_FRAMES - 2, dead + (s.phaseIndex >= 1 ? 1 : 0));
}

export function v8C4Overlay(s: Readonly<BossOverlayState>, out: BossOverlaySprite[]): void {
  used = 0;
  target = out;
  const t = s.time;
  const tick = s.tick;
  const dead = s.wreckAge >= 0;
  const age = dead ? s.wreckAge : 0;
  const tier = dead ? 3 : s.scarTier;
  const entering = !dead && s.entryTicksLeft > 0;
  const hulk = dead && age >= 82;
  // the hulk fades out with the renderer's split-hulk alpha (1 until 125, 0 by 155): the trestles go with it
  const fade = !dead || age < 125 ? 1 : Math.max(0, 1 - (age - 125) / 30);
  // trestles are screen-fixed: undo the boss's entry glide (the ground has stopped scrolling for the fight)
  const by = entering ? Math.min(HOVER_Y, ENTRY_Y0 + ENTRY_SPEED * (ENTRY_TICKS - s.entryTicksLeft + (t - tick))) : HOVER_Y;
  const dy = HOVER_Y - by;
  const tx = 135 - s.x;

  // ── Ground: trestles (with their shadow far down on the gorge floor), bogies rolling with the traverse, hull shadow
  for (const ty of V8_C4_TRESTLE_YS) {
    emit('v8b_c4_trestle_sil', tx + V8_C4_TRESTLE_SHADOW[0], ty + dy + V8_C4_TRESTLE_SHADOW[1], 'under', 0.45 * fade);
    emit('v8b_c4_trestle', tx, ty + dy, 'under', fade);
  }
  if (!hulk) {
    const f = mod(Math.floor(s.x / V8_C4_BOGIE_PX), V8_C4_BOGIE_FRAMES);
    for (const [x, y] of V8_C4_BOGIES) emit(`v8b_c4_bogie_${f}`, x, y, 'under');
    emit('v8b_c4_hull_sil', V8_C4_HULL_SHADOW[0], V8_C4_HULL_SHADOW[1], 'under', 0.5);
  } else {
    emit('v8b_c4_wreck_sil', V8_C4_HULL_SHADOW[0] - 4, V8_C4_HULL_SHADOW[1] - 6, 'under', 0.5 * fade);
  }

  // ── Progressive damage: tier-1 hits smoulder, tier-2 holes pour soot, tier-3 hits are open fires
  for (let i = 0; i < V8_C4_DAMAGE_SPOTS.length; i++) {
    const [x, y, r, k] = V8_C4_DAMAGE_SPOTS[i]!;
    if (k > tier || hulk) continue;
    // a few big flames, not a rash of them: only the large tier-3 hits burn, the rest pour soot
    if (k === 3 && (r >= 9 || i === 9)) fire(x, y, t, i, r >= 8);
    if (k >= 2) puffs('v8b_c4_soot', 6, x + 2, y - 4, t, 2, 7, 20 + i, 'top', 0.8, 0.32, 0.14);
    else puffs('v8b_c4_smoke', 6, x, y - 2, t, 2, 6, 40 + i, 'over', 0.55, 0.36, 0.1);
  }
  // destroyed hardpoints burn in their sockets; the derailed gun car burns in its cradle
  if (!dead) {
    for (let i = 0; i < PART_SOCKETS.length; i++) {
      const [id, x, y] = PART_SOCKETS[i]!;
      if (s.partAlive(id)) continue;
      // the cannon magazines burn in their open barbettes; the torn radiator banks vent steam and soot
      if (i >= 2) fire(x - 1, y + 1, t, 60 + i, false, 'top');
      else puffs('v8b_c4_steam', 6, x, y - 4, t, 2, 5, 66 + i, 'top', 0.7, 0.5, x < 0 ? -0.12 : 0.12);
      puffs('v8b_c4_bigsoot', 6, x + 3, y - 6, t, 2, 8, 70 + i, 'top', 0.85, 0.34, 0.16);
    }
    if (!s.partAlive(GUN_CAR)) {
      fire(70, 10, t, 80, true, 'top');
      fire(76, -4, t, 81, false, 'top');
      puffs('v8b_c4_bigsoot', 6, 74, -6, t, 4, 7, 82, 'top', 0.9, 0.34, 0.18);
    }
  }

  // ── The dome crown: petals open by phase and losses; a reactor glow leaks through the opening seams
  if (!hulk) {
    const k = v8C4CrownFrame(s);
    if (k >= 1 && k < V8_C4_CROWN_FRAMES - 1) emit('v8b_c4_glow_core', 0, -6, 'top', 0.14 + 0.06 * k * (0.6 + 0.4 * Math.sin((t * Math.PI) / 18)), true);
    emit(`v8b_c4_crown_${k}`, 0, -8, 'top');
  }

  // ── Stack smoke (grey idle, black and heavy with damage) and exhaust steam; relief valves vent in phase 2
  if (!dead) {
    const heavy = tier >= 2;
    puffs(heavy ? 'v8b_c4_bigsoot' : 'v8b_c4_bigsmoke', 6, V8_C4_STACK[0], V8_C4_STACK[1], t, heavy ? 6 : 5, heavy ? 8 : 10, 1, 'top', heavy ? 0.92 : 0.85, 0.42, 0.2);
    for (let i = 0; i < EXHAUSTS.length; i++) {
      const [x, y] = EXHAUSTS[i]!;
      if ((Math.floor(t / 50) + i) % 3 === 0) continue; // the engine breathes: steam in bursts
      puffs('v8b_c4_steam', 6, x, y, t, 2, 5, 5 + i, 'top', 0.75, 0.5, 0.16);
    }
    if (s.phaseIndex >= 1) for (const [i, x] of [-30, 30].entries()) if ((Math.floor(t / 36) + i) % 2 === 0) puffs('v8b_c4_steam', 6, x, 20, t, 2, 4, 9 + i, 'over', 0.7, 0.45, x < 0 ? -0.2 : 0.2);
  }

  // ── Signal lamps: red mast beacon, buffer-beam crossing lamps alternating; fast flashing during the entrance
  if (!dead) {
    lamp('red', MAST[0], MAST[1], (t % 60) < 16);
    const fast = entering ? (t % 10) < 5 : (t % 40) < 20;
    lamp('red', -40, 62, fast, 0.9);
    lamp('red', 40, 62, !fast, 0.9);
    lamp(entering ? 'white' : 'green', MAST[0] - 6, MAST[1] + 1, entering ? !fast : (t + 30) % 80 < 18, 0.8);
  }

  // ── Defeat: fires across the fortress, secondary blasts, black columns; the broken hulk keeps burning as it fades
  if (dead && fade > 0) {
    const spots: readonly (readonly [number, number])[] = !hulk
      ? [[-30, -40], [24, -6], [-4, 18], [-20, 44], [30, 46], [70, 12], [-40, 10], [8, -50]]
      : [[-6, 26], [20, -2], [-30, 34], [70, 20], [-22, -46]];
    for (let i = 0; i < spots.length; i++) {
      const [x, y] = spots[i]!;
      fire(x, y, t, 90 + i, i % 2 === 0, 'top', fade);
      if (i % 2 === 0) puffs('v8b_c4_bigsoot', 6, x + 4, y - 10, t, 2, 7, 100 + i, 'top', 0.9 * fade, 0.36, 0.18);
    }
    if (!hulk) {
      const cyc = Math.floor(t / 6);
      if (h01(cyc + 77) < 0.7) emit(`v8b_c4_spark_${mod(Math.floor(t / 3), 3)}`, Math.round((h01(cyc * 9) - 0.5) * 120), Math.round((h01(cyc * 11) - 0.5) * 110), 'top', fade);
    }
  }
  target = [];
}

// ── Spec: legacy data with the flag off (byte-identical), railway-fortress data with `?v8art=1` ──────────────────────

export const BOSS_C4_VISUAL_SPEC: BossVisualSpec = {
  bossId: 'boss_c4_rail_dome',
  sectorId: 'classic_s4',
  layer: 'ground',
  hullSpriteId: 'boss_c4_hull',
  hullOffsetX: 0,
  hullOffsetY: 0,
  splitHulkSpriteId: 'boss_c4_hulk_split',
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
    [-36, -10],
    [36, -10],
    [-26, 44],
    [26, 44],
  ],
  get chainBlastPoints(): readonly (readonly [number, number])[] {
    return isV8ArtEnabled() ? V8_BLASTS : LEGACY_BLASTS;
  },
  get overlay(): BossVisualSpec['overlay'] {
    return isV8ArtEnabled() ? v8C4Overlay : undefined;
  },
  get hulkWhole(): boolean {
    return isV8ArtEnabled();
  },
};
