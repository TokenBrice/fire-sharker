import { computeSplitHulkAlpha, h01 } from '../bossVisualsCore/overlay';
import type {
  BossAnimatedLayerSpec,
  BossCoreVisualSpec,
  BossOverlayLayer,
  BossOverlaySprite,
  BossOverlayState,
  BossScarLayerSpec,
  BossShadowPartSpec,
  BossTrackRutSpec,
  BossVisualSpec,
} from '../bossVisuals';
import type { SpriteId } from '../sprites/proceduralBakery';
import { makeChainBlastPoints } from './shared';

// Stage 2 — Harbor Hollow-Arch Gantry-Crawler Fortress + forward Crimson Missile-Crawler
// (`boss_c2_gantry`, 160×144 logical / 320×288 2×; ground truth `boss_s2.png`).
// The hull's centre-bottom archway is TRUE transparency, so the harbor terrain scrolls beneath the gantry,
// and the outer caterpillar treads animate through open slots cut into both walking leg pylons.
//
// v0.8 (assets/sprites/s2-boss, tools/spritegen/buildS2Boss.ts): the same sim parts carry a harbour
// crane-fortress on twin crawler bogies — deck, raised core housing, barbettes and a lattice boom overhanging the
// field — plus a render-only overlay (rolling tracks, travelling trolley and hook, radar, lamps, exhaust smoke,
// progressive fires, a boom that buckles, entrance shadow / warning sweep / track dust). Sim offsets are unchanged.

/** v0.8 pack sprite ids (assets/sprites/s2-boss) are outside the legacy `SpriteId` union. */
const sid = (id: string): SpriteId => id as SpriteId;

// ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────
// v0.8 crane-fortress rig (geometry constants mirror tools/spritegen/units/bossC2Crane.ts; tests pin them)
// ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────

/** Bogie column x (both belts of a bogie) and the hull's height levels in screen px of oblique lift. */
export const V8_C2_TRACK_X = 98;
/** Boom centre line x, root and tip (screen px from the boss origin, at the boom top). */
export const V8_C2_BOOM_X = -76;
export const V8_C2_BOOM_ROOT_Y = -50;
export const V8_C2_BOOM_TIP_Y = 128;
/** Ground-shadow offsets per level: tracks, hull deck, boom (height × ~0.8 along the light, plus the oblique lift). */
// f1 (rollout wave): track and hull shadows lengthened (were track [5, 6], hull [16, 20]) so the machine's ground shadow
// clears its outboard tracks to the lower-right instead of hiding under them.
export const V8_C2_SHADOW = { track: [8, 10], hull: [20, 26], boom: [30, 44], hook: [14, 20] } as const;
/** Damage spots [x, y, radius, tier] — identical to `DAMAGE_SPOTS` in tools/spritegen/units/bossC2CraneFx.ts. */
export const V8_C2_DAMAGE_SPOTS: readonly (readonly [number, number, number, 1 | 2 | 3])[] = [
  [-62, 4, 9, 1], [16, -2, 6, 1], [56, -50, 7, 1],
  [62, 8, 11, 2], [-30, -54, 8, 2], [-46, 10, 7, 2],
  [-16, -34, 9, 3], [70, -26, 9, 3], [-72, -24, 8, 3], [36, 32, 7, 3],
];
const STACKS: readonly (readonly [number, number])[] = [[26, -57], [38, -57]];
const RADAR: readonly [number, number] = [73, -57];
/** Parts whose destruction breaks the core armour (every non-core part of the sim layout). */
const ARMOUR_PARTS: readonly string[] = ['boss_c2_gantry_turret_l', 'boss_c2_gantry_turret_r', 'boss_c2_gantry_tread_l', 'boss_c2_gantry_tread_r', 'boss_c2_gantry_crawler'];
/** Entry glide length in sim ticks (`BOSS_ENTRY_TICKS`, src/sim/systems/boss.ts). */
const ENTRY_TICKS = 120;

const V8_ANIMATED: readonly BossAnimatedLayerSpec[] = [
  { frames: [sid('v8b_c2_track_l_0'), sid('v8b_c2_track_l_1'), sid('v8b_c2_track_l_2'), sid('v8b_c2_track_l_3')], offsetX: -V8_C2_TRACK_X, offsetY: 0, tickShift: 2, placement: 'under_hull' },
  { frames: [sid('v8b_c2_track_r_0'), sid('v8b_c2_track_r_1'), sid('v8b_c2_track_r_2'), sid('v8b_c2_track_r_3')], offsetX: V8_C2_TRACK_X, offsetY: 0, tickShift: 2, placement: 'under_hull' },
];
const V8_SCARS: readonly BossScarLayerSpec[] = [
  { tierSprites: [sid('v8b_c2_dmg_1'), sid('v8b_c2_dmg_2'), sid('v8b_c2_dmg_3')], offsetX: 0, offsetY: 0 },
];
const V8_CORES: readonly BossCoreVisualSpec[] = [
  {
    corePartId: 'boss_c2_gantry_core',
    armorGroup: 0,
    offsetX: 0,
    offsetY: -16,
    lockedSpriteId: 'boss_c2_core_locked',
    baySpriteId: 'boss_c2_core_bay',
    exposedSpriteId: 'boss_c2_core_exposed',
    shutter: { leftSpriteId: 'boss_c2_shutter_left', rightSpriteId: 'boss_c2_shutter_right', pocketHalfWPx: 15, maxVisibleH2x: 52, retractFactor: 0.82 },
    // f5: a tighter, softer light (was 150 / 0.6): the wide wash lifted the whole recessed core well to a flat warm grey
    //     and washed out the core fire; now the glow stays round the core.
    coreLightRgb: [1.0, 0.64, 0.16],
    coreLightRadius2x: 64,
    coreLightIntensity: 0.32,
    emitsTelegraph: true,
  },
];
const V8_SHADOWS: readonly BossShadowPartSpec[] = [
  { spriteId: sid('v8b_c2_track_l_0'), offsetX: -V8_C2_TRACK_X, offsetY: 0, alphaScale: 0.9, shadowDx: V8_C2_SHADOW.track[0], shadowDy: V8_C2_SHADOW.track[1] },
  { spriteId: sid('v8b_c2_track_r_0'), offsetX: V8_C2_TRACK_X, offsetY: 0, alphaScale: 0.9, shadowDx: V8_C2_SHADOW.track[0], shadowDy: V8_C2_SHADOW.track[1] },
  { spriteId: 'boss_c2_hull', offsetX: 0, offsetY: 0, alphaScale: 0.95, shadowDx: V8_C2_SHADOW.hull[0], shadowDy: V8_C2_SHADOW.hull[1] },
  { spriteId: 'boss_c2_crawler', offsetX: 0, offsetY: 72, alphaScale: 0.85, partId: 'boss_c2_gantry_crawler', shadowDx: 4, shadowDy: 5 },
];
const V8_RUTS: readonly BossTrackRutSpec[] = [-1, 1].flatMap((s) =>
  [-9, 9].map((b) => ({ offsetX: s * V8_C2_TRACK_X + b, startOffsetY: 60, widthPx: 10, maxLengthPx: 110 })),
);
const V8_BLASTS = makeChainBlastPoints(98, 84);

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

const smooth = (t: number): number => t * t * (3 - 2 * t);

/** Trolley travel along the boom: run out, dwell, run back, dwell (period 480 ticks). */
export function v8C2TrolleyY(time: number, stuck: boolean): number {
  if (stuck) return 30;
  const p = (((time % 480) + 480) % 480) / 480;
  const near = V8_C2_BOOM_ROOT_Y + 16, far = V8_C2_BOOM_TIP_Y - 18;
  if (p < 0.38) return near + (far - near) * smooth(p / 0.38);
  if (p < 0.5) return far;
  if (p < 0.88) return far + (near - far) * smooth((p - 0.5) / 0.38);
  return near;
}

/** Puff column: `n` puffs cycling through `frames` frames of `ticksPer` ticks, rising and drifting with the wind. */
function puffs(prefix: string, frames: number, x: number, y: number, time: number, n: number, ticksPer: number, seed: number, layer: BossOverlayLayer, alpha: number, rise: number, drift: number): void {
  const life = frames * ticksPer;
  for (let i = 0; i < n; i++) {
    const age = (((time + (i * life) / n + seed * 7) % life) + life) % life;
    const k = Math.min(frames - 1, Math.floor(age / ticksPer));
    const j = h01(seed * 31 + i + Math.floor((time + (i * life) / n + seed * 7) / life) * 13);
    emit(`${prefix}_${k}`, Math.round(x + age * drift + (j - 0.5) * 4), Math.round(y - age * rise + age * 0.35), layer, alpha * (k >= frames - 2 ? 0.7 : 1));
  }
}

function fire(x: number, y: number, time: number, seed: number, big: boolean, layer: BossOverlayLayer = 'over', alpha = 1): void {
  if (alpha <= 0) return;
  const k = (Math.floor(time / 3) + seed) & 3;
  emit('v8b_c2_glow_amber', x, y - 4, layer, ((big ? 0.5 : 0.36) + 0.12 * h01(Math.floor(time / 3) * 7 + seed)) * alpha, true);
  emit(`v8b_c2_fire_${k}`, x, y, layer, alpha);
  if (big) emit(`v8b_c2_fire_${(k + 2) & 3}`, x + 5, y + 2, layer, alpha);
}

function lamp(x: number, y: number, on: boolean, red: boolean, glowScale = 1): void {
  if (!on) {
    emit('v8b_c2_lamp_red_off', x, y, 'top');
    return;
  }
  emit(red ? 'v8b_c2_lamp_red_on' : 'v8b_c2_lamp_amber_on', x, y, 'top');
  emit(red ? 'v8b_c2_glow_red' : 'v8b_c2_glow_lamp', x, y, 'top', 0.4 * glowScale, true);
}

export function v8C2Overlay(s: Readonly<BossOverlayState>, out: BossOverlaySprite[]): void {
  used = 0;
  target = out;
  const t = s.time;
  const tick = s.tick;
  const dead = s.wreckAge >= 0;
  const fade = !dead || s.wreckAge < 82 ? 1 : computeSplitHulkAlpha(s.wreckAge);
  const tier = dead ? 3 : s.scarTier;
  const entering = !dead && s.entryTicksLeft > 0;
  const entryT = entering ? 1 - s.entryTicksLeft / ENTRY_TICKS : 1;
  const boomState = dead || (s.phaseIndex >= 1 && tier >= 3) ? 'buckled' : s.phaseIndex >= 1 || tier >= 2 ? 'damaged' : 'intact';

  // ── Entrance: the shadow arrives first, sweeping in far ahead of the hull, and settles under it.
  if (entering) {
    const lead = 170 * (1 - smooth(Math.min(1, entryT * 1.1)));
    emit('boss_c2_hull', V8_C2_SHADOW.hull[0], V8_C2_SHADOW.hull[1] + lead, 'shadow', 0.55 + 0.4 * entryT);
  }

  // ── Track dust: puffs kicked up at the rear of each bogie (heavier while the fortress drives in).
  if (!dead || s.wreckAge < 20) {
    const n = entering ? 5 : 1;
    for (const sx of [-1, 1] as const) {
      for (const bx of [-9, 9]) puffs('v8b_c2_dust', 5, sx * V8_C2_TRACK_X + bx, 64, t * (entering ? 1.6 : 1), n, 6, sx * 3 + bx, 'under', entering ? 0.8 : 0.45, -0.7, sx * 0.1);
    }
  }

  // ── Boom: ground shadow (lags far to the lower-right: the boom is the highest thing on the field), then the boom.
  const showBoom = !dead || s.wreckAge < 40;
  const sag = dead ? Math.min(1, s.wreckAge / 40) : 0;
  if (showBoom) {
    emit(`v8b_c2_boom_${boomState}`, V8_C2_SHADOW.boom[0], V8_C2_SHADOW.boom[1] - sag * 30, 'shadow', 0.62 * (1 - sag * 0.5));
  }
  const stuck = boomState === 'buckled';
  const ty = v8C2TrolleyY(t, stuck);
  const sway = Math.round(Math.sin(t / 23) * 1.2);
  if (showBoom) {
    // trolley + hook shadows on the ground
    emit('v8b_c2_trolley', V8_C2_BOOM_X + V8_C2_SHADOW.boom[0], ty + V8_C2_SHADOW.boom[1], 'shadow', 0.8);
    emit('v8b_c2_hook', V8_C2_BOOM_X + sway + V8_C2_SHADOW.hook[0], ty + 14 + V8_C2_SHADOW.hook[1], 'shadow', 0.8);
  }

  // ── Deck-level life (over the hull and its damage overlays, under the turrets and core)
  if (fade > 0) {
    // exhaust smoke: grey idle puffs, blacker and denser with damage
    for (let i = 0; i < STACKS.length; i++) {
      const [x, y] = STACKS[i]!;
      puffs(tier >= 2 ? 'v8b_c2_soot' : 'v8b_c2_smoke', 6, x, y, t, tier >= 2 ? 4 : 3, tier >= 2 ? 6 : 8, i * 5 + 1, 'top', (tier >= 2 ? 0.92 : 0.8) * fade, 0.25, 0.12);
    }
    // progressive damage: fires that stay lit at every spot of the current tier and below (fading with split hulk)
    for (let i = 0; i < V8_C2_DAMAGE_SPOTS.length; i++) {
      const [x, y, r, k] = V8_C2_DAMAGE_SPOTS[i]!;
      if (k > tier) continue;
      if (k >= 2 || tier >= 3) fire(x, y, t, i, r >= 9 && tier >= 3, 'over', fade);
      if (k >= 2) puffs('v8b_c2_soot', 6, x + 2, y - 4, t, 2, 7, 20 + i, 'top', 0.75 * fade, 0.3, 0.14);
      else puffs('v8b_c2_steam', 4, x, y - 2, t, 2, 6, 40 + i, 'over', 0.6 * fade, 0.35, 0.1);
    }
  }
  // destroyed parts burn in their sockets
  if (!dead) {
    const wrecked: readonly (readonly [string, number, number])[] = [
      ['boss_c2_gantry_turret_l', -52, -30], ['boss_c2_gantry_turret_r', 52, -30],
      ['boss_c2_gantry_tread_l', -52, 42], ['boss_c2_gantry_tread_r', 52, 42],
    ];
    for (let i = 0; i < wrecked.length; i++) {
      const [id, x, y] = wrecked[i]!;
      if (s.partAlive(id)) continue;
      fire(x - 2, y + 2, t, 60 + i, true, 'top');
      puffs('v8b_c2_soot', 6, x + 3, y - 6, t, 3, 6, 70 + i, 'top', 0.9, 0.3, 0.15);
    }
  }
  // sparks: buckle point of the boom and torn sections near death
  if ((tier >= 3 || stuck) && fade > 0) {
    const cyc = Math.floor(t / 9);
    const k = Math.floor(t / 3) % 3;
    if (h01(cyc) < 0.55) emit(`v8b_c2_spark_${k}`, V8_C2_BOOM_X + Math.round((h01(cyc * 5) - 0.5) * 10), 44 - 22 + Math.round(h01(cyc * 3) * 8), 'top', fade);
    if (h01(cyc + 99) < 0.4) {
      const spot = V8_C2_DAMAGE_SPOTS[6 + (cyc % 4)]!;
      emit(`v8b_c2_spark_${(k + 1) % 3}`, spot[0] + Math.round((h01(cyc * 7) - 0.5) * 8), spot[1] - 4, 'top', fade);
    }
  }

  // ── The sealed core glows through its armoured shutter slits until the armour is broken
  if (!dead) {
    let armour = false;
    for (let i = 0; i < ARMOUR_PARTS.length; i++) if (s.partAlive(ARMOUR_PARTS[i]!)) armour = true;
    if (armour) emit('v8b_c2_glow_amber', 0, -16, 'top', 0.22 + 0.16 * (0.5 + 0.5 * Math.sin((t * Math.PI) / 18)), true);
  }

  // ── High machinery (on top of the turrets & core): radar, boom, trolley, cable, hook
  if (!dead) emit(`v8b_c2_radar_${(tick >> 2) & 7}`, RADAR[0], RADAR[1], 'top');
  if (showBoom) {
    emit(`v8b_c2_boom_${boomState}`, 0, Math.round(sag * 26), 'top', 1);
    if (!dead) {
      // trolley shadow on the deck below it, then cable, hook and trolley
      emit('v8b_c2_trolley', V8_C2_BOOM_X + 11, ty + 15, 'top', 0.38, false, 0x000000);
      emit('v8b_c2_cable', V8_C2_BOOM_X + sway, ty + 2, 'top');
      emit('v8b_c2_hook', V8_C2_BOOM_X + sway, ty + 14, 'top');
      emit('v8b_c2_trolley', V8_C2_BOOM_X, Math.round(ty), 'top');
    }
  }

  // ── Signal lamps: slow red beacons on the boom tip, counterweight and mast; amber deck corners alternate.
  if (!dead) {
    const slow = (t % 60) < 14;
    const alt = (t % 40) < 20;
    if (!stuck) lamp(V8_C2_BOOM_X, V8_C2_BOOM_TIP_Y - 4, slow, true);
    lamp(-96, -91, (t + 30) % 60 < 14, true);
    lamp(-60, -91, (t + 30) % 60 < 14, true);
    lamp(RADAR[0], RADAR[1] - 9, slow, true);
    // entrance warning sweep: a chase of amber beacons running across the deck front, fast and bright
    if (entering || entryT < 1) {
      const n = 8;
      const head = Math.floor(t / 3) % (n + 3);
      for (let i = 0; i < n; i++) {
        const x = -70 + (140 * i) / (n - 1);
        const on = Math.abs(i - head) <= 1;
        lamp(Math.round(x), 50, on, false, 1.8);
      }
    } else {
      lamp(-77, -57, alt, false);
      lamp(77, -57, !alt, false);
      lamp(-76, 46, !alt, false);
      lamp(76, 46, alt, false);
    }
  }
  target = [];
}

// ── v0.8 crane-fortress boss visual spec ────────────────────────────────────────────────────────────────────────

export const BOSS_C2_VISUAL_SPEC: BossVisualSpec = {
  bossId: 'boss_c2_gantry',
  sectorId: 'classic_s2',
  layer: 'ground',
  hullSpriteId: 'boss_c2_hull',
  hullOffsetX: 0,
  hullOffsetY: 0,
  splitHulkSpriteId: 'boss_c2_hulk_split',
  animatedLayers: V8_ANIMATED,
  scarLayers: V8_SCARS,
  cores: V8_CORES,
  parts: [
    {
      partId: 'boss_c2_gantry_turret_l',
      armorGroup: 0,
      offsetX: -52,
      offsetY: -30,
      liveSpriteId: 'boss_c2_turret_l',
      wreckedSpriteId: 'boss_c2_turret_wreck',
      aimsAtPlayer: true,
    },
    {
      partId: 'boss_c2_gantry_turret_r',
      armorGroup: 0,
      offsetX: 52,
      offsetY: -30,
      liveSpriteId: 'boss_c2_turret_r',
      wreckedSpriteId: 'boss_c2_turret_wreck_1',
      aimsAtPlayer: true,
    },
    {
      partId: 'boss_c2_gantry_tread_l',
      armorGroup: 0,
      offsetX: -52,
      offsetY: 42,
      liveSpriteId: 'boss_c2_tread_armor_l',
      wreckedSpriteId: 'boss_c2_turret_wreck_1',
      aimsAtPlayer: false,
    },
    {
      partId: 'boss_c2_gantry_tread_r',
      armorGroup: 0,
      offsetX: 52,
      offsetY: 42,
      liveSpriteId: 'boss_c2_tread_armor_r',
      wreckedSpriteId: 'boss_c2_turret_wreck',
      aimsAtPlayer: false,
    },
    {
      // Independent forward crimson missile-crawler: patrols the arch mouth and vanishes when destroyed.
      partId: 'boss_c2_gantry_crawler',
      armorGroup: 0,
      offsetX: 0,
      offsetY: 72,
      liveSpriteId: 'boss_c2_crawler',
      wreckedSpriteId: 'boss_c2_turret_wreck',
      aimsAtPlayer: false,
      hideWhenWrecked: true,
    },
  ],
  shadowParts: V8_SHADOWS,
  trackRuts: V8_RUTS,
  arcSocketOffsets: [
    [-52, -30],
    [52, -30],
    [-52, 42],
    [52, 42],
    [0, 72],
  ],
  chainBlastPoints: V8_BLASTS,
  overlay: v8C2Overlay,
  hulkWhole: true,
};
