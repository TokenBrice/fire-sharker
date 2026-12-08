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

// Stage 6 — Colossal Edge-to-Edge Cruciform Camo Super-Bomber (`boss_c6_super_bomber`, 248×166 logical / 496×332 2×).
// Ground truth `boss_s6.png`: long tapered fuselage (glazed nose +Y toward the player, rust tail & cruciform
// tailplane -Y), playfield-wide camo wings with 4 armoured engine nacelles and 4 rotary wing cannons.
// Every part offset & armorGroup mirrors `BOSS_C6_SUPER_BOMBER` 1:1.
//
// v0.8 (`?v8art=1`, assets/sprites/c6-boss, tools/spritegen/buildC6Boss.ts, task b6): the same sim parts carry a gigantic
// dark-navy six-engine super bomber flying high over the dunes — white/red identification bands, polished leading
// edges, pale gun turrets as the weak points — plus a render-only overlay: its long ground shadow far to the lower-right
// (gently breathing with altitude), spinning prop discs and their faint shadows, wingtip vapour trails, dorsal turrets
// traversing, nav lamps and a fin beacon, bomb-bay doors that open in phase 2, engines that smoke, feather and burn by
// damage tier and as their neighbouring guns die, and a break-up (both outer wings and the tail snap off and tumble to
// the sand, their shadows closing in until they hit) drawn through the whole-hulk pass. Sim offsets are unchanged.

const LEGACY_ANIMATED: readonly BossAnimatedLayerSpec[] = [
  // Twin-nozzle afterburner plumes trailing (-Y) behind each wing's 2 nacelle exhausts (hull x 44/116 → logical -102/-66).
  {
    frames: ['boss_c6_thruster_0', 'boss_c6_thruster_1'],
    offsetX: -84,
    offsetY: -50,
    mirrorX: false,
    tickShift: 1,
    placement: 'under_hull',
  },
  {
    frames: ['boss_c6_thruster_0', 'boss_c6_thruster_1'],
    offsetX: 84,
    offsetY: -50,
    mirrorX: true,
    tickShift: 1,
    placement: 'under_hull',
  },
];

// Compact mirrored half-wing battle scars (132×136 2×), masked to the wing silhouette at bake time.
const LEGACY_SCARS: readonly BossScarLayerSpec[] = [
  {
    tierSprites: ['boss_c6_hull_scar_1', 'boss_c6_hull_scar_2', 'boss_c6_hull_scar_3'],
    offsetX: -56,
    offsetY: 0,
    mirrorX: false,
  },
  {
    tierSprites: ['boss_c6_hull_scar_1', 'boss_c6_hull_scar_2', 'boss_c6_hull_scar_3'],
    offsetX: 56,
    offsetY: 0,
    mirrorX: true,
  },
];

const LEGACY_CORES: readonly BossCoreVisualSpec[] = [
  {
    corePartId: 'boss_c6_super_bomber_core',
    armorGroup: 0,
    offsetX: 0,
    offsetY: 10,
    lockedSpriteId: 'boss_c6_core_locked',
    baySpriteId: 'boss_c6_core_bay',
    exposedSpriteId: 'boss_c6_core_exposed',
    shutter: {
      leftSpriteId: 'boss_c6_shutter_left',
      rightSpriteId: 'boss_c6_shutter_right',
      pocketHalfWPx: 11,
      maxVisibleH2x: 40,
      retractFactor: 0.78,
    },
    coreLightRgb: [1.0, 0.62, 0.18],
    coreLightRadius2x: 132,
    coreLightIntensity: 0.46,
    emitsTelegraph: true,
  },
];

// Crisp cruciform airplane shadow gliding over the scorched desert below.
const LEGACY_SHADOWS: readonly BossShadowPartSpec[] = [{ spriteId: 'boss_c6_hull', offsetX: 0, offsetY: 0, alphaScale: 0.8 }];

/** v0.8 pack sprite ids (assets/sprites/c6-boss) are outside the legacy `SpriteId` union. */
const sid = (id: string): SpriteId => id as SpriteId;

// ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────
// v0.8 super-bomber rig (geometry constants mirror tools/spritegen/units/bossC6/*.ts; tests pin them)
// ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────

/** Ground shadow offset while flying (screen px): far to the lower-right, it flies high (`FLY_SHADOW` in fx.ts). */
export const V8_C6_FLY_SHADOW = [28, 54] as const;
/** Engine nacelles [x, prop-disc y, exhaust y, fire y]; prop sizes l/m/s from the inside out. */
export const V8_C6_ENGINES: readonly (readonly [number, number, number, number])[] = [
  [-101, 24, -17, -4], [-66, 36, -24, -2], [-30, 48, -30, 0],
  [30, 48, -30, 0], [66, 36, -24, -2], [101, 24, -17, -4],
];
const PROP_KEY = ['s', 'm', 'l', 'l', 'm', 's'] as const;
/** Damage spots [x, y, radius, tier] — identical to `DAMAGE_SPOTS` in tools/spritegen/units/bossC6/damage.ts. */
export const V8_C6_DAMAGE_SPOTS: readonly (readonly [number, number, number, 1 | 2 | 3])[] = [
  [-114, 4, 5, 1], [40, 6, 5, 1], [-18, -62, 4, 1],
  [-88, -10, 7, 2], [80, -4, 6, 2], [14, 52, 5, 2], [-40, 18, 6, 2],
  [116, -4, 7, 3], [-60, -20, 7, 3], [54, 20, 7, 3], [-8, -42, 6, 3],
];
/** Falling sections [piece, centre x, centre y] — identical to `PIECE_CENTRE` in damage.ts. */
export const V8_C6_PIECES: readonly (readonly ['wingl' | 'wingr' | 'tail', number, number])[] = [['wingl', -92, 2], ['wingr', 92, 2], ['tail', 0, -74]];
export const V8_C6_DORSAL: readonly (readonly [number, number])[] = [[0, 38], [0, -58]];
export const V8_C6_BAY = [0, -31] as const;
const WINGTIP_X = 128;
const OUTER = ['boss_c6_super_bomber_wing_fl', 'boss_c6_super_bomber_wing_fr'] as const;
const INNER = ['boss_c6_super_bomber_wing_rl', 'boss_c6_super_bomber_wing_rr'] as const;
/** Whole-hulk pass window (renderer `computeSplitHulkAlpha`: visible from 82, fading 125 → 155). */
const HULK_AGE = 82;
const hulkAlpha = (age: number) => (age < HULK_AGE ? 0 : age <= 125 ? 1 : age >= 155 ? 0 : (155 - age) / 30);

const V8_ANIMATED: readonly BossAnimatedLayerSpec[] = [];
const V8_SCARS: readonly BossScarLayerSpec[] = [
  { tierSprites: [sid('v8b_c6_dmg_1'), sid('v8b_c6_dmg_2'), sid('v8b_c6_dmg_3')], offsetX: 0, offsetY: 0 },
];
const V8_CORES: readonly BossCoreVisualSpec[] = [
  {
    ...LEGACY_CORES[0]!,
    shutter: { leftSpriteId: 'boss_c6_shutter_left', rightSpriteId: 'boss_c6_shutter_right', pocketHalfWPx: 14, maxVisibleH2x: 48, retractFactor: 0.8 },
    coreLightRadius2x: 150,
    coreLightIntensity: 0.56,
  },
];
/** The ground shadow is drawn by the overlay (it breathes with altitude and closes in as the wreck falls). */
const V8_SHADOWS: readonly BossShadowPartSpec[] = [];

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
const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);

/** Smoke trail: `n` puffs streaming aft (up-screen) on the airflow from (x, y), growing through `frames` frames. */
function trail(prefix: string, frames: number, x: number, y: number, time: number, n: number, ticksPer: number, seed: number, alpha: number, speed: number): void {
  const life = frames * ticksPer;
  for (let i = 0; i < n; i++) {
    const age = mod(time + (i * life) / n + seed * 7, life);
    const k = Math.min(frames - 1, Math.floor(age / ticksPer));
    const j = h01(seed * 31 + i + Math.floor((time + (i * life) / n + seed * 7) / life) * 13);
    emit(`${prefix}_${k}`, Math.round(x + (j - 0.5) * 3 + age * 0.06), Math.round(y - age * speed), 'over', alpha * (k >= frames - 2 ? 0.7 : 1));
  }
}

function fire(x: number, y: number, time: number, seed: number, big: boolean, layer: BossOverlayLayer = 'over', alpha = 1): void {
  const k = (Math.floor(time / 3) + seed) & 3;
  emit('v8b_c6_glow_amber', x, y - 6, 'top', ((big ? 0.5 : 0.34) + 0.12 * h01(Math.floor(time / 3) * 7 + seed)) * alpha, true);
  emit(`v8b_c6_${big ? 'bigfire' : 'fire'}_${k}`, x, y, layer, alpha);
}

function lamp(id: 'red' | 'white' | 'green', x: number, y: number, on: boolean, glow = 1): void {
  if (!on) {
    emit('v8b_c6_lamp_off', x, y, 'top');
    return;
  }
  emit(`v8b_c6_lamp_${id}_on`, x, y, 'top');
  emit(id === 'red' ? 'v8b_c6_glow_red' : id === 'green' ? 'v8b_c6_glow_green' : 'v8b_c6_glow_lamp', x, y, 'top', 0.45 * glow, true);
}

/**
 * Engine state (0 running, 1 smoking, 2 feathered and smoking, 3 feathered and burning): the outer engines next to a
 * dead outer gun catch fire, inner gun losses cost the inner engines, and the damage tiers work through the rest.
 */
export function v8C6EngineStates(tier: number, alive: (id: string) => boolean, out: number[] = []): number[] {
  out.length = 6;
  out.fill(0);
  const up = (i: number, s: number) => { if (out[i]! < s) out[i] = s; };
  if (!alive(OUTER[0])) { up(1, 3); up(0, 1); }
  if (!alive(OUTER[1])) up(4, 3);
  if (!alive(INNER[0])) up(2, 1);
  if (!alive(INNER[1])) up(3, 2);
  if (tier >= 1) up(5, 1);
  if (tier >= 2) up(0, 2);
  if (tier >= 3) { up(5, 3); up(2, 2); }
  return out;
}
const ENGINE_SCRATCH: number[] = [];

/** Direction frame for a slow render-only sweep: 16-direction dorsal turrets around `centre`. */
const sweep16 = (t: number, i: number, centre: number): number => mod(centre + Math.round(3 * Math.sin(t / (110 + i * 31) + i * 2.1)), 16);
const pad2 = (n: number) => (n < 10 ? `0${n}` : `${n}`);

export function v8C6Overlay(s: Readonly<BossOverlayState>, out: BossOverlaySprite[]): void {
  used = 0;
  target = out;
  const t = s.time;
  const tick = s.tick;
  const dead = s.wreckAge >= 0;
  const age = dead ? s.wreckAge : 0;
  const tier = dead ? 3 : s.scarTier;
  const entering = !dead && s.entryTicksLeft > 0;
  const split = dead && age >= HULK_AGE;

  // ── Altitude: the ground shadow breathes (gentle bob), sinks toward the plane as the burning wreck loses height
  const descend = dead ? clamp01(age / HULK_AGE) * 0.3 : 0;
  const bobX = dead ? 0 : Math.round(1.2 * Math.sin(t / 90));
  const bobY = dead ? 0 : Math.round(1.6 * Math.sin(t / 64 + 1));
  const sdx = Math.round(V8_C6_FLY_SHADOW[0] * (1 - descend)) + bobX;
  const sdy = Math.round(V8_C6_FLY_SHADOW[1] * (1 - descend)) + bobY;
  const engines = dead ? null : v8C6EngineStates(tier, s.partAlive, ENGINE_SCRATCH);

  if (!split) {
    emit('v8b_c6_hull', sdx, sdy, 'shadow', 0.95);
    for (let i = 0; i < 6; i++) {
      const [x, py] = V8_C6_ENGINES[i]!;
      if (!engines || engines[i]! >= 2) continue;
      emit(`v8b_c6_propsh_${PROP_KEY[i]}`, x + sdx, py + sdy, 'shadow', 0.35);
    }
    // wingtip vapour trails streaming aft
    if (!dead) for (const side of [-1, 1] as const) emit(`v8b_c6_trail_${(tick >> 1) & 3}`, side * WINGTIP_X, -6, 'under', 0.5);

    // ── Props: spinning discs (slower when the engine is sick), feathered still blades on dead engines
    for (let i = 0; i < 6; i++) {
      const [x, py] = V8_C6_ENGINES[i]!;
      const st = engines ? engines[i]! : age < 12 + i * 6 ? 1 : 2;
      if (st >= 2) emit(`v8b_c6_prop_${PROP_KEY[i]}_x`, x, py, 'over');
      else emit(`v8b_c6_prop_${PROP_KEY[i]}_${((tick + i * 3) >> (st ? 2 : 1)) & 3}`, x, py, 'over', 0.72);
    }

    // ── Bomb bay: doors fold open for the phase-2 carpet bombing (and hang open on the burning wreck)
    if (s.phaseIndex >= 1 || dead) {
      emit('v8b_c6_bay_2', V8_C6_BAY[0], V8_C6_BAY[1], 'over');
      if (!dead && (t % 40) < 20) emit('v8b_c6_glow_red', V8_C6_BAY[0], V8_C6_BAY[1] - 14, 'top', 0.35, true);
    }

    // ── Dorsal turrets: slow traverse (front one covers the nose sector, rear one the tail), frozen once she burns
    for (let i = 0; i < V8_C6_DORSAL.length; i++) {
      const [x, y] = V8_C6_DORSAL[i]!;
      const d = dead ? (i ? 2 : 10) : sweep16(t, i, i ? 0 : 8);
      emit(`v8b_c6_dorsal_d${pad2(d)}`, x, y, 'over');
    }

    // ── Engines: smoke trails, feathering, fires (the airflow drags everything aft, up-screen)
    for (let i = 0; i < 6; i++) {
      const [x, , ey, fy] = V8_C6_ENGINES[i]!;
      const st = engines ? engines[i]! : age >= ([8, 0, 24, 32, 4, 16] as const)[i]! ? 3 : 2;
      if (st === 0) continue;
      if (st === 3) {
        fire(x, fy, t, i, true);
        trail('v8b_c6_bigsoot', 6, x, ey, t, 6, 5, 10 + i, 0.92, 1.4);
      } else if (st === 2) trail('v8b_c6_soot', 6, x, ey, t, 5, 5, 20 + i, 0.85, 1.3);
      else trail('v8b_c6_smoke', 6, x, ey, t, 5, 5, 30 + i, 0.7, 1.3);
    }
    // holed panels: tier-3 holes burn, tier-2 holes stream soot
    for (let i = 0; i < V8_C6_DAMAGE_SPOTS.length; i++) {
      const [x, y, , k] = V8_C6_DAMAGE_SPOTS[i]!;
      if (k > tier || k < 2) continue;
      // a couple of holes burn; the rest only stream smoke (a rash of identical fires reads as noise)
      if (k === 3 && (i === 7 || i === 8)) fire(x, y + 2, t, 40 + i, false);
      trail(k === 3 ? 'v8b_c6_soot' : 'v8b_c6_smoke', 6, x, y - 3, t, 1, 8, 50 + i, 0.7, 1.1);
    }
    // destroyed wing guns burn in their torn collars
    if (!dead) {
      for (const [id, x, y] of [[OUTER[0], -84, 14], [OUTER[1], 84, 14], [INNER[0], -48, -16], [INNER[1], 48, -16]] as const) {
        if (s.partAlive(id)) continue;
        trail('v8b_c6_soot', 6, x + 1, y - 6, t, 2, 7, 70 + x, 0.85, 1.2);
      }
    }

    // ── The armoured core hatch glows through its slits until all four guns are gone
    if (!dead) {
      let armour = false;
      for (const id of [...OUTER, ...INNER]) if (s.partAlive(id)) armour = true;
      if (armour) emit('v8b_c6_glow_core', 0, 10, 'top', 0.1 + 0.12 * (0.5 + 0.5 * Math.sin((t * Math.PI) / 20)), true);
    }

    // ── Lamps: red port / green starboard wingtips, white tail light, red fin beacon; fast flashing on the entry run
    if (!dead) {
      const fast = (t % 10) < 5;
      lamp('red', -WINGTIP_X + 1, -4, entering ? fast : true, entering ? 1.5 : 0.8);
      lamp('green', WINGTIP_X - 1, -4, entering ? !fast : true, entering ? 1.5 : 0.8);
      lamp('white', 0, -91, (t + 15) % 70 < 35, 0.7);
      lamp('red', 0, -84, (t % 48) < 8, 1.2);
    }

    // ── Death throes: sparks and flame bursts where the wings are about to snap; debris shed into the slipstream
    if (dead) {
      const cyc = Math.floor(t / 4);
      if (age > 30) for (const side of [-1, 1] as const) {
        if (h01(cyc * 3 + side) < 0.7) emit(`v8b_c6_spark_${mod(cyc + side, 3)}`, side * 54 + Math.round((h01(cyc * 5 + side) - 0.5) * 6), Math.round((h01(cyc * 7 + side) - 0.5) * 50), 'top');
        if (age > 62) fire(side * 54, 6 - (side > 0 ? 8 : 0), t, 90 + side, true, 'top');
      }
      for (let i = 0; i < 3; i++) {
        const u = mod(t * 2 + i * 23, 70);
        emit(`v8b_c6_debris_${(i + cyc) & 3}`, Math.round((h01(i * 17 + Math.floor((t * 2 + i * 23) / 70)) - 0.5) * 220), Math.round(-u), 'top');
      }
    }
  } else {
    // ── Break-up (whole-hulk pass): centre section drops away burning, both outer wings and the tail tumble apart;
    //    every falling section's shadow closes in until it hits the sand, where a fireball and a sand plume go up.
    const u = age - HULK_AGE;
    const a = hulkAlpha(age);
    const fall = clamp01(u / 60);
    emit('v8b_c6_wreck_sh', Math.round(sdx * (1 - fall) + 4 * fall), Math.round(sdy * (1 - fall) + 7 * fall), 'shadow', 0.95 * a);
    for (let p = 0; p < V8_C6_PIECES.length; p++) {
      const [name, cx, cy] = V8_C6_PIECES[p]!;
      const side = name === 'wingl' ? -1 : name === 'wingr' ? 1 : 0;
      const hit = side ? 46 : 54;
      const v = Math.min(u, hit);
      // falling is read through the closing shadow; the sections lose airspeed and drop behind the centre section
      // (up-screen against the hulk pass's own downward drift), tumbling outward clear of the stage-clear banner
      const px = Math.round(cx + side * v * 0.72 + (side ? 0 : v * 0.12));
      const py = Math.round(cy - v * (side ? 1.1 : 0.5));
      if (u < hit) {
        const g = 1 - u / hit;
        // its shadow closes in as it drops
        emit(`v8b_c6_piece_${name}_${Math.min(3, Math.floor(u / 9))}`, px + Math.round(sdx * g), py + Math.round(sdy * g), 'shadow', 0.95);
        emit(`v8b_c6_piece_${name}_${Math.min(3, Math.floor(u / 9))}`, px, py, 'under');
        fire(px - side * 18, py + 2, t, 100 + p, true, 'under');
        trail('v8b_c6_bigsoot', 6, px - side * 16, py - 6, t, 3, 6, 110 + p, 0.9, 1.0);
      } else if (u < hit + 36) {
        emit(`v8b_c6_impact_${Math.min(5, Math.floor((u - hit) / 6))}`, px, py, 'under');
      }
    }
    // the centre section keeps burning while it falls
    const spots: readonly (readonly [number, number])[] = [[-30, 14], [24, -14], [0, 30], [-12, -34], [40, 22], [-48, -6]];
    for (let i = 0; i < spots.length; i++) {
      const [x, y] = spots[i]!;
      fire(x, y, t, 120 + i, i % 2 === 0, 'top', a);
      if (i % 2 === 0) trail('v8b_c6_bigsoot', 6, x + 2, y - 8, t, 2, 7, 130 + i, 0.9 * a, 1.0);
    }
    const cyc = Math.floor(t / 5);
    if (h01(cyc + 77) < 0.5 * a) emit(`v8b_c6_spark_${mod(Math.floor(t / 3), 3)}`, Math.round((h01(cyc * 9) - 0.5) * 100), Math.round((h01(cyc * 11) - 0.5) * 120), 'top', a);
  }
  target = [];
}

// ── Spec: legacy data with the flag off (byte-identical), super-bomber data with `?v8art=1` ───────────────────────────

export const BOSS_C6_VISUAL_SPEC: BossVisualSpec = {
  bossId: 'boss_c6_super_bomber',
  sectorId: 'classic_s6',
  layer: 'air',
  hullSpriteId: 'boss_c6_hull',
  hullOffsetX: 0,
  hullOffsetY: 0,
  splitHulkSpriteId: 'boss_c6_hulk_split',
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
      partId: 'boss_c6_super_bomber_wing_fl',
      armorGroup: 0,
      offsetX: -84,
      offsetY: 14,
      liveSpriteId: 'boss_c6_wing_gun_f',
      wreckedSpriteId: 'boss_c6_turret_wreck',
      aimsAtPlayer: true,
    },
    {
      partId: 'boss_c6_super_bomber_wing_fr',
      armorGroup: 0,
      offsetX: 84,
      offsetY: 14,
      liveSpriteId: 'boss_c6_wing_gun_f',
      wreckedSpriteId: 'boss_c6_turret_wreck_1',
      aimsAtPlayer: true,
    },
    {
      partId: 'boss_c6_super_bomber_wing_rl',
      armorGroup: 0,
      offsetX: -48,
      offsetY: -16,
      liveSpriteId: 'boss_c6_wing_gun_r',
      wreckedSpriteId: 'boss_c6_turret_wreck_1',
      aimsAtPlayer: true,
    },
    {
      partId: 'boss_c6_super_bomber_wing_rr',
      armorGroup: 0,
      offsetX: 48,
      offsetY: -16,
      liveSpriteId: 'boss_c6_wing_gun_r',
      wreckedSpriteId: 'boss_c6_turret_wreck',
      aimsAtPlayer: true,
    },
  ],
  get shadowParts(): readonly BossShadowPartSpec[] {
    return isV8ArtEnabled() ? V8_SHADOWS : LEGACY_SHADOWS;
  },
  trackRuts: [],
  arcSocketOffsets: [
    [-84, 14],
    [84, 14],
    [-48, -16],
    [48, -16],
  ],
  // Chain blasts ripple along both wings, the 4 nacelles and down the fuselage from tail to nose.
  chainBlastPoints: [
    [-112, -2],
    [-102, 10],
    [-88, -12],
    [-66, 18],
    [-58, -6],
    [-30, 12],
    [0, -62],
    [0, -30],
    [-6, 2],
    [6, 34],
    [0, 62],
    [30, -8],
    [58, 14],
    [66, -14],
    [88, 8],
    [102, -10],
    [112, 4],
  ],
  get overlay(): BossVisualSpec['overlay'] {
    return isV8ArtEnabled() ? v8C6Overlay : undefined;
  },
  get hulkWhole(): boolean {
    return isV8ArtEnabled();
  },
};
