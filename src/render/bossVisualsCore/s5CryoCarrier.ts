import { h01, mod, spriteWriter, HULK_AGE, clamp01, puffWriter, fireWriter, lampWriter, makeChainBlastPoints } from './overlay';
import type {
  BossAnimatedLayerSpec,
  BossOverlaySprite,
  BossOverlayState,
  BossScarLayerSpec,
  BossShadowPartSpec,
  BossTrackRutSpec,
  BossVisualSpec,
} from '../bossVisuals';
import { V04_PRESENTATION } from '../palette';
import type { SpriteId } from '../sprites/proceduralBakery';

// Core Sector 5 — Cryo-Carrier Vanguard (`boss_s5_cryo_carrier`), v0.8 wave 4 task k5.
//
// On v0.8 (assets/sprites/core-s5-boss, tools/spritegen/buildCoreS5Boss.ts) the same sim parts carry a colossal
// arctic crawler-carrier in deep cobalt-navy armour, black iron and signal orange: two wide snow tracks straddling the
// stage's central crevasse, a signal-orange ice plough across the bow, a flat launch deck with two catapult lanes and
// bay hatches over the bow corners (where the interceptors enter), the cryo-reactor (the one cold cyan-white thing on
// it) behind armoured leaves, long coolant tanks on the flanks, a starboard carrier island and port vent stacks. The
// render-only overlay adds a hard ground shadow, track top runs, snow spray, bay doors and catapult launches, vapour
// from the stacks and the island funnel, the reactor pulse and pylon glows, lamps, damage by tier (smoke, soot, fires,
// ruptured coolant tanks venting white jets), and the defeat: the ice cracking under the hull, then the hull snapped
// in two sinking into a hole of open water (drawn whole through the hulk pass). Sim offsets unchanged.

/** v0.8 pack sprite ids (assets/sprites/core-s5-boss) are outside the legacy `SpriteId` union. */
const sid = (id: string): SpriteId => id as SpriteId;

// ── Geometry (mirrors tools/spritegen/units/bossS5/{hull,damage}.ts and the build's FRAMES; tests pin it) ───────────
export const V8_S5_FRAMES = { track: 4, bay: 4, spray: 6, vapour: 6, jet: 4, fire: 4, smoke: 6, burst: 6, spark: 3, crack: 4, sink: 4 } as const;
export const V8_S5_TRACK_X = 87;
export const V8_S5_TRACK_Y1 = 78;
export const V8_S5_BAYS: readonly (readonly [number, number])[] = [[-34, -45], [34, -45]];
export const V8_S5_LANE_ENDS: readonly (readonly [number, number])[] = [[-58, -58], [58, -58]];
export const V8_S5_TANK_X = 58;
export const V8_S5_TANK_R = 7;
export const V8_S5_FUNNEL = [56, 48] as const;
export const V8_S5_STACKS: readonly (readonly [number, number])[] = [[-30, 58], [-46, 58]];
export const V8_S5_MAST = [48, 24] as const;
/** Damage spots [x, y, radius, tier] — identical to `DAMAGE` in tools/spritegen/units/bossS5/damage.ts. */
export const V8_S5_DAMAGE: readonly (readonly [number, number, number, 1 | 2 | 3])[] = [
  [-46, -48, 5, 1], [54, 62, 5, 1], [-24, 30, 4, 1],
  [16, -50, 6, 2], [-50, 36, 6, 2], [6, 56, 5, 2],
  [-24, -40, 7, 3], [44, 40, 6, 3], [-14, 64, 6, 3], [52, -48, 6, 3],
];
/** Ruptured coolant tanks [side, y, tier] — identical to `TANK_RUPTURES` in the generator. */
export const V8_S5_TANK_RUPTURES: readonly (readonly [-1 | 1, number, 2 | 3])[] = [[-1, 4, 2], [1, -4, 3]];
/** Ground shadow offset (lower-right, a tall machine on the ground). */
export const V8_S5_SHADOW = [7, 8] as const;

const P = 'boss_s5_cryo_carrier_';
const TURRETS = [['turret_fl', -34, 18], ['turret_fr', 34, 18], ['turret_rl', -34, -18], ['turret_rr', 34, -18]] as const;
const PYLONS = [['pylon_l', -18, -22], ['pylon_r', 18, -22]] as const;
/** Boss Rig v2: 3 orbiting shot-blocking frost mirrors (`turret_fl`, `turret_fr`, `turret_rl`) + window counter-lance (`turret_rr`). */
const FROST_MIRRORS = [
  { key: 'turret_fl', fallbackX: -34, fallbackY: 18, baseAng: 0 },
  { key: 'turret_fr', fallbackX: 34, fallbackY: 18, baseAng: 341 },
  { key: 'turret_rl', fallbackX: -34, fallbackY: -18, baseAng: 682 },
] as const;
const COUNTER_LANCE = { key: 'turret_rr', fallbackX: 34, fallbackY: -18 } as const;
const CRYO_PUMP_ID = `${P}pylon_l`;
/**
 * Id with no atlas entry: the overlay draws the frost mirrors and the Cryo-Pump (PixelLab W2B, native 1x, centre
 * anchor) so the renderer skips their static part pass; their wrecks stay renderer-drawn at the last offset.
 */
export const V8_S5_OVERLAY_PART = sid('v8b_s5_part_overlay');
/** Mirror hp fraction under which the intact frost mirror swaps to its cracked frame. */
export const V8_S5_MIRROR_CRACK_HP = 0.5;
const MIRROR_KEYS: readonly string[] = FROST_MIRRORS.map((m) => m.key);

// ── Overlay (render-only; pure stateless function of the frame's boss state) ─────────────────────────────────────────


const pushSprite = spriteWriter('');

const puffs = puffWriter(pushSprite, { falling: true });

const fire = fireWriter(pushSprite, { id: 'v8b_s5_', layer: 'top' });

const lamp = lampWriter(pushSprite, { red: ['glow_red', 0.42], white: ['glow_lamp', 0.42], amber: ['glow_amber', 0.24] }, { id: 'v8b_s5_', on: '' });

/** Shimmering crystalline shield arc & rotating radial frost wake tracking a live orbiting frost mirror. */
function emitFrostMirrorShield(
  out: BossOverlaySprite[],
  partId: string,
  mx: number,
  my: number,
  ang1024: number,
  hpFrac: number,
  t: number,
  tick: number,
  index: number,
): void {
  const rot = (ang1024 / 1024) * Math.PI * 2;
  const ux = Math.cos(rot);
  const uy = Math.sin(rot);
  // Tangential direction along the orbit ring for the sweeping radial frost wake
  const tx = -uy;
  const ty = ux;
  const shimmer = 0.5 + 0.5 * Math.sin((t * Math.PI) / 14 + index * 2.1);
  const shieldX = mx + ux * 11;
  const shieldY = my + uy * 11;
  // Rotating radial frost wake jet & crystalline mist trailing behind the mirror's orbital sweep (native 1x frames)
  const jetFrame = mod((tick >> 1) + index, V8_S5_FRAMES.jet);
  pushSprite(out, `v8b_s5_jet_e_${jetFrame}`, mx - tx * 10, my - ty * 10, 'over', 0.62, true, 0x9ef0ff, {
    rotation: rot - Math.PI / 2,
    flashPartId: partId,
  });
  for (let w = 1; w <= 2; w++) {
    const vFrame = mod(Math.floor(t / 4) + index * 2 + w, V8_S5_FRAMES.vapour);
    pushSprite(out, `v8b_s5_vapour_${vFrame}`, mx - tx * (12 * w) + ux * 4, my - ty * (12 * w) + uy * 4, 'over', 0.56 - w * 0.14, false, 0xc8f6ff);
  }
  // Cold halo under the mirror, then the frost mirror itself (unrotated so its top-left light holds; cracked when hurt)
  pushSprite(out, 'v8b_s5_glow_pylon', mx, my, 'top', 0.26 + 0.16 * shimmer, true, 0xbcf8ff, {
    scaleX: 1.15,
    scaleY: 1.15,
  });
  pushSprite(out, hpFrac >= V8_S5_MIRROR_CRACK_HP ? 'v8b_s5_mirror' : 'v8b_s5_mirror_cracked', mx, my, 'top', 1, false, 0xffffff, {
    flashPartId: partId,
  });
  // Additive shimmering crystalline barrier arc on the mirror's outward face so players read the shot-blocking wall
  pushSprite(out, 'v8b_s5_glow_core', shieldX + ux * 2, shieldY + uy * 2, 'top', 0.2 + 0.14 * shimmer, true, 0x8ef2ff, {
    rotation: rot + Math.PI / 2,
    scaleX: 0.96,
    scaleY: 0.36,
  });
  // Fractured ice-mirror sparks once heavily damaged
  if (hpFrac < 0.55 && ((tick + index * 5) & 7) < 4) {
    pushSprite(out, `v8b_s5_spark_${mod((tick >> 1) + index, V8_S5_FRAMES.spark)}`, shieldX, shieldY, 'top', 0.88, true, 0xc8fbff, {
      rotation: rot,
    });
  }
}

/** Pulsing cyan regrowth beam & condensing spark ring from Cryo-Pump (`pylon_l`) to a downed frost mirror slot. */
function emitCryoPumpRegrowBeam(
  out: BossOverlaySprite[],
  px: number,
  py: number,
  tx: number,
  ty: number,
  t: number,
  tick: number,
  slotIndex: number,
): void {
  const pulse = 0.5 + 0.5 * Math.sin((t * Math.PI) / 9 + slotIndex * 1.4);
  const beamAngle = Math.atan2(ty - py, tx - px);
  // Source surge flare on Cryo-Pump (`pylon_l`)
  pushSprite(out, 'v8b_s5_glow_core', px, py - 6, 'top', 0.24 + 0.22 * pulse, true, 0x62f0ff, {
    scaleX: 0.72,
    scaleY: 0.72,
    flashPartId: CRYO_PUMP_ID,
  });
  // Travelling cyan energy pulses along the regeneration tether from Cryo-Pump to the empty orbit slot
  const steps = 5;
  for (let k = 0; k < steps; k++) {
    const u = mod((k + 0.5) / steps + t * 0.032, 1);
    const bx = px + (tx - px) * u;
    const by = py - 6 + (ty - (py - 6)) * u;
    pushSprite(out, 'v8b_s5_glow_pylon', bx, by, 'top', 0.36 + 0.34 * pulse, true, 0x68f4ff, {
      rotation: beamAngle,
      scaleX: 0.85,
      scaleY: 0.65,
    });
  }
  // Condensing frost-mirror spark ring at the empty orbit slot
  const ringR = 10 + 4 * pulse;
  for (let k = 0; k < 3; k++) {
    const a = t * 0.16 + (k * Math.PI * 2) / 3 + slotIndex;
    pushSprite(
      out,
      `v8b_s5_spark_${mod((tick >> 1) + k + slotIndex, V8_S5_FRAMES.spark)}`,
      tx + Math.cos(a) * ringR,
      ty + Math.sin(a) * ringR,
      'top',
      0.72 + 0.24 * pulse,
      true,
      0x7cf6ff,
      { rotation: a },
    );
  }
  pushSprite(out, 'v8b_s5_glow_pylon', tx, ty, 'top', 0.4 + 0.3 * pulse, true, 0x72f4ff, {
    scaleX: 1.2 + 0.25 * pulse,
    scaleY: 1.2 + 0.25 * pulse,
  });
  pushSprite(out, `v8b_s5_vapour_${mod(Math.floor(t / 4) + slotIndex, V8_S5_FRAMES.vapour)}`, tx, ty, 'top', 0.52, true, 0xa8f4ff, {
    scaleX: 0.85,
    scaleY: 0.85,
  });
}

/** Bay door frame (0 shut .. 3 open) for bay `i`: each bay cycles open → launch → shut, the two half a cycle apart. */
export function v8S5BayFrame(tick: number, i: number): number {
  const p = mod(tick + i * 150, 300);
  if (p < 8) return Math.min(3, Math.floor(p / 2.67));
  if (p < 60) return 3;
  if (p < 68) return Math.max(0, 3 - Math.floor((p - 60) / 2.67));
  return 0;
}

export function v8S5Overlay(s: Readonly<BossOverlayState>, out: BossOverlaySprite[]): void {
  const t = s.time;
  const tick = s.tick;
  const dead = s.wreckAge >= 0;
  const age = dead ? s.wreckAge : 0;
  const hulk = dead && age >= HULK_AGE;
  const tier = dead ? 3 : s.scarTier;
  const entering = !dead && s.entryTicksLeft > 0;
  const hulkFade = hulk ? clamp01(1 - (age - 125) / 30) : 1;

  // ── Ground shadow (hard, lower-right); gone once the hull has broken through the ice
  if (!hulk) pushSprite(out, 'v8b_s5_shadow', V8_S5_SHADOW[0], V8_S5_SHADOW[1], 'shadow', 0.62);

  // ── Ice under the dying carrier: cracks spread from the first blasts, then the hole of open water under the hulk
  if (dead) {
    if (hulk) pushSprite(out, 'v8b_s5_icehole', 0, 2, 'under', hulkFade);
    const k = Math.min(V8_S5_FRAMES.crack - 1, Math.floor(age / 16));
    pushSprite(out, `v8b_s5_crack_${k}`, 0, 2, 'under', 0.9 * hulkFade);
  }

  if (!dead) {
    // ── Snow spray thrown up behind both tracks (heavier on the entry glide)
    for (const [i, sx] of [-1, 1].entries()) {
      pushSprite(out, `v8b_s5_spray_${mod((tick >> 1) + i * 3, V8_S5_FRAMES.spray)}`, sx * V8_S5_TRACK_X, V8_S5_TRACK_Y1 + 1, 'under', entering ? 1 : 0.85);
    }
    // ── Track top runs (one pixel per tick, running forward); the port track limps at tier 3
    const kl = tier >= 3 ? mod(tick >> 1, V8_S5_FRAMES.track) : mod(tick, V8_S5_FRAMES.track);
    pushSprite(out, `v8b_s5_track_l_${kl}`, 0, 0, 'over');
    pushSprite(out, `v8b_s5_track_r_${mod(tick, V8_S5_FRAMES.track)}`, 0, 0, 'over');
    // ── Launch bays: doors open, a catapult launch streaks steam down the lane toward the bow corner, doors shut
    for (let i = 0; i < V8_S5_BAYS.length; i++) {
      const [bx, by] = V8_S5_BAYS[i]!;
      const [lx, ly] = V8_S5_LANE_ENDS[i]!;
      const f = v8S5BayFrame(tick, i);
      pushSprite(out, `v8b_s5_bay_${f}`, bx, by, 'over');
      const p = mod(tick + i * 150, 300);
      if (p >= 24 && p < 48) {
        const u = (p - 24) / 24;
        for (let j = 0; j < 4; j++) {
          const v = clamp01(u * 1.4 - j * 0.12);
          if (v <= 0 || v >= 1) continue;
          pushSprite(out, `v8b_s5_vapour_${Math.min(5, Math.floor(v * 6))}`, bx + (lx - bx) * v, by + (ly - by) * v, 'top', 0.75);
        }
      }
      lamp(out, 'amber', lx, ly + 2, f === 3 && (t % 16) < 8, 1);
    }
    // ── Vapour blasting out of the port stacks and the island funnel
    for (let i = 0; i < V8_S5_STACKS.length; i++) {
      const [x, y] = V8_S5_STACKS[i]!;
      puffs(out, 'v8b_s5_vapour', 6, x + 1, y - 2, t, 3, 6, 3 + i, 'top', 0.85, 0.35, 0.22);
    }
    puffs(out, 'v8b_s5_vapour', 6, V8_S5_FUNNEL[0] + 1, V8_S5_FUNNEL[1] - 3, t, 3, 7, 9, 'top', 0.8, 0.35, 0.24);
    // ── Cryo-Pump (`pylon_l`) on its wing rail: venting (pipes glowing) while it regrows a downed mirror
    if (s.partAlive(CRYO_PUMP_ID)) {
      const info = s.partInfo?.(CRYO_PUMP_ID);
      const regrowing = MIRROR_KEYS.some((k) => !s.partAlive(`${P}${k}`));
      pushSprite(out, regrowing ? 'v8b_s5_pump_active' : 'v8b_s5_pump', info ? info.dx : PYLONS[0][1], info ? info.dy : PYLONS[0][2], 'top', 1, false, 0xffffff, {
        flashPartId: CRYO_PUMP_ID,
      });
    }
    // ── Cryo pylons pulse frost-white while they stand; wrecked parts burn on their sockets
    for (let i = 0; i < PYLONS.length; i++) {
      const [id, x, y] = PYLONS[i]!;
      const fullId = `${P}${id}`;
      const info = s.partInfo?.(fullId);
      const px = info ? info.dx : x;
      const py = info ? info.dy : y;
      if (s.partAlive(fullId)) {
        pushSprite(out, 'v8b_s5_glow_pylon', px, py - 8, 'top', 0.22 + 0.2 * (0.5 + 0.5 * Math.sin((t * Math.PI) / 24 + i * 1.7)), true, 0xffffff, {
          flashPartId: fullId,
        });
      } else if (i === 0 || s.phaseIndex >= 1) {
        // Blizzard Turbine (`pylon_r`, i === 1) is staged to Phase 2 (`activeFromPhase: 1`); never smoke while dormant!
        const last = s.lastPartOffset?.(fullId);
        puffs(out, 'v8b_s5_soot', 6, (last?.[0] ?? px) + 1, (last?.[1] ?? py) - 2, t, 2, 7, 40 + i, 'top', 0.8, 0.3, 0.16);
      }
    }
    let armour = false;
    // ── Boss Rig v2: 3 orbiting shot-blocking frost mirrors (`turret_fl`, `turret_fr`, `turret_rl`)
    let refMirrorIndex = -1;
    let refMirrorRadius = 0;
    let refMirrorAng1024 = 0;
    for (let i = 0; i < FROST_MIRRORS.length; i++) {
      const m = FROST_MIRRORS[i]!;
      const fullId = `${P}${m.key}`;
      if (s.partAlive(fullId)) {
        armour = true;
        const info = s.partInfo?.(fullId);
        const mx = info ? info.dx : m.fallbackX;
        const my = info ? info.dy : m.fallbackY;
        const ang1024 = s.partAngle1024?.(fullId) ?? m.baseAng;
        const hpFrac = info ? info.hpFrac : 1;
        emitFrostMirrorShield(out, fullId, mx, my, ang1024, hpFrac, t, tick, i);
        if (refMirrorIndex < 0 && info) {
          refMirrorIndex = i;
          refMirrorRadius = Math.hypot(mx, my);
          refMirrorAng1024 = ang1024;
        }
      }
    }
    // ── Boss Rig v2: window counter-lance (`turret_rr`) — icy sightline pulse ("the window shoots back")
    const lanceId = `${P}${COUNTER_LANCE.key}`;
    if (s.partAlive(lanceId)) {
      armour = true;
      const lanceInfo = s.partInfo?.(lanceId);
      const lx = lanceInfo ? lanceInfo.dx : COUNTER_LANCE.fallbackX;
      const ly = lanceInfo ? lanceInfo.dy : COUNTER_LANCE.fallbackY;
      const lanceAng = s.partAngle1024?.(lanceId) ?? 0;
      const lanceRot = (lanceAng / 1024) * Math.PI * 2;
      const lancePulse = 0.5 + 0.5 * Math.sin((t * Math.PI) / 11);
      pushSprite(out, 'v8b_s5_glow_pylon', lx, ly, 'top', 0.3 + 0.25 * lancePulse, true, 0xc8faff, {
        rotation: lanceRot,
        scaleX: 1.05,
        scaleY: 1.05,
        flashPartId: lanceId,
      });
      pushSprite(out, `v8b_s5_jet_e_${mod(tick >> 1, V8_S5_FRAMES.jet)}`, lx, ly, 'top', 0.34 + 0.24 * lancePulse, true, 0xd8fcff, {
        rotation: lanceRot,
        scaleX: 0.78,
        scaleY: 0.52,
        flashPartId: lanceId,
      });
    }
    // ── Cryo-Pump (`pylon_l`) mirror regrowth beam & spark ring whenever any frost mirror is down
    if (s.partAlive(CRYO_PUMP_ID)) {
      const pumpInfo = s.partInfo?.(CRYO_PUMP_ID);
      const px = pumpInfo ? pumpInfo.dx : PYLONS[0][1];
      const py = pumpInfo ? pumpInfo.dy : PYLONS[0][2];
      for (let i = 0; i < FROST_MIRRORS.length; i++) {
        const m = FROST_MIRRORS[i]!;
        const fullId = `${P}${m.key}`;
        if (s.partAlive(fullId)) continue;
        let slotX: number = m.fallbackX;
        let slotY: number = m.fallbackY;
        if (refMirrorIndex >= 0 && refMirrorRadius >= 8) {
          // Track the exact rotating empty orbit slot relative to a surviving sibling mirror
          const slotAng = ((refMirrorAng1024 + (i - refMirrorIndex) * 341) & 1023) / 1024 * Math.PI * 2;
          slotX = Math.cos(slotAng) * refMirrorRadius;
          slotY = Math.sin(slotAng) * refMirrorRadius;
        } else {
          const last = s.lastPartOffset?.(fullId);
          if (last) {
            slotX = last[0];
            slotY = last[1];
          }
        }
        emitCryoPumpRegrowBeam(out, px, py, slotX, slotY, t, tick, i);
      }
    }
    for (let i = 0; i < TURRETS.length; i++) {
      const [id, x, y] = TURRETS[i]!;
      const fullId = `${P}${id}`;
      if (s.partAlive(fullId)) { armour = true; continue; }
      // Orbiting 56-px Frost Mirrors regrow on their rotating ring; suppress static soot/fire wrecks in empty air.
      if (MIRROR_KEYS.includes(id)) continue;
      const last = s.lastPartOffset?.(fullId);
      const wx = last ? last[0] : x;
      const wy = last ? last[1] : y;
      fire(out, wx - 1, wy + 2, t, 60 + i, false);
      puffs(out, 'v8b_s5_bigsoot', 6, wx + 3, wy - 2, t, 3, 7, 70 + i, 'top', 0.9, 0.3, 0.18);
    }
    for (let i = 0; i < PYLONS.length; i++) if (s.partAlive(`${P}${PYLONS[i]![0]}`)) armour = true;
    // ── The cryo-reactor: cold light leaks through the shut leaves; once the armour is gone it throbs in the open well
    const pulse = 0.5 + 0.5 * Math.sin((t * Math.PI) / 20);
    pushSprite(out, 'v8b_s5_glow_core', 0, 0, 'top', armour ? 0.06 + 0.08 * pulse : 0.18 + 0.22 * pulse, true);
    // ── Progressive damage: smoulder (tier 1), soot (tier 2), open fires (tier 3), ruptured tanks venting white jets
    for (let i = 0; i < V8_S5_DAMAGE.length; i++) {
      const [x, y, r, k] = V8_S5_DAMAGE[i]!;
      if (k > tier) continue;
      if (k === 3) fire(out, x, y, t, i, r >= 7);
      if (k >= 2) puffs(out, 'v8b_s5_soot', 6, x + 2, y - 2, t, 2, 7, 20 + i, 'top', 0.8, 0.3, 0.16);
      else puffs(out, 'v8b_s5_smoke', 6, x, y, t, 2, 6, 40 + i, 'over', 0.55, 0.35, 0.12);
    }
    for (let i = 0; i < V8_S5_TANK_RUPTURES.length; i++) {
      const [side, gy, k] = V8_S5_TANK_RUPTURES[i]!;
      if (k > tier) continue;
      const gust = 0.75 + 0.25 * h01(tick >> 2);
      pushSprite(out, `v8b_s5_jet_${side < 0 ? 'w' : 'e'}_${mod((tick >> 1) + i, V8_S5_FRAMES.jet)}`, side * (V8_S5_TANK_X + V8_S5_TANK_R - 1), gy, 'top', 0.9 * gust);
      puffs(out, 'v8b_s5_vapour', 6, side * (V8_S5_TANK_X + V8_S5_TANK_R + 22), gy - 2, t, 2, 5, 80 + i, 'top', 0.6, 0.3, side * 0.12);
    }
    // ── Lamps: red mast beacon, amber blinkers on the plough tips (fast on entry), red tail lamps
    lamp(out, 'red', V8_S5_MAST[0], V8_S5_MAST[1] - 1, (t % 60) < 14);
    const fast = entering ? (t % 10) < 5 : (t % 40) < 8;
    lamp(out, 'amber', -106, -65, fast, entering ? 1.6 : 1);
    lamp(out, 'amber', 106, -65, entering ? !fast : (t + 20) % 40 < 8, entering ? 1.6 : 1);
    lamp(out, 'red', -58, 75, (t + 15) % 90 < 60, 0.6);
    lamp(out, 'red', 58, 75, (t + 15) % 90 < 60, 0.6);
  }

  // ── Defeat: fires all over the hull, the tanks venting, sparks and bursts; then the broken hulk smoulders and steams
  //    as it settles into the water
  if (dead) {
    if (!hulk) {
      const spots: readonly (readonly [number, number])[] = [[-40, -30], [30, -20], [0, 30], [-52, 34], [54, 44], [-18, -58], [62, -20], [10, -4]];
      for (let i = 0; i < spots.length; i++) {
        const [x, y] = spots[i]!;
        fire(out, x, y, t, 90 + i, i % 2 === 0);
        if (i % 2 === 0) puffs(out, 'v8b_s5_bigsoot', 6, x + 4, y - 6, t, 2, 7, 100 + i, 'top', 0.9, 0.3, 0.2);
      }
      for (let i = 0; i < V8_S5_TANK_RUPTURES.length; i++) {
        const [side, gy] = V8_S5_TANK_RUPTURES[i]!;
        pushSprite(out, `v8b_s5_jet_${side < 0 ? 'w' : 'e'}_${mod((tick >> 1) + i, V8_S5_FRAMES.jet)}`, side * (V8_S5_TANK_X + V8_S5_TANK_R - 1), gy, 'top', 0.9);
      }
      const bk = Math.floor(age / 4);
      if (bk < 18) {
        const [bx, by] = [Math.round((h01(Math.floor(age / 24) * 5 + 1) - 0.5) * 150), Math.round((h01(Math.floor(age / 24) * 5 + 2) - 0.5) * 110)];
        pushSprite(out, `v8b_s5_burst_${Math.min(V8_S5_FRAMES.burst - 1, mod(bk, 6))}`, bx, by, 'top', 0.9);
      }
    } else {
      // the sinking water line creeping over the hulk; steam where the hot hull meets the water; dying fires
      const k = Math.min(V8_S5_FRAMES.sink - 1, Math.floor((age - HULK_AGE) / 12));
      pushSprite(out, `v8b_s5_sink_${k}`, 0, 0, 'over', hulkFade);
      const spots: readonly (readonly [number, number])[] = [[-10, -10], [26, 12], [-40, 24], [44, -34]];
      const fade = clamp01(1 - (age - HULK_AGE) / 60) * hulkFade;
      for (let i = 0; i < spots.length; i++) {
        const [x, y] = spots[i]!;
        if (fade > 0) fire(out, x, y, t, 120 + i, i === 0, 'top', fade);
        puffs(out, 'v8b_s5_vapour', 6, x + 3, y - 4, t, 2, 7, 130 + i, 'top', 0.75 * hulkFade, 0.3, 0.2);
      }
    }
    const cyc = Math.floor(t / 6);
    if (!hulk && h01(cyc + 77) < 0.55) pushSprite(out, `v8b_s5_spark_${mod(Math.floor(t / 3), 3)}`, Math.round((h01(cyc * 9) - 0.5) * 170), Math.round((h01(cyc * 11) - 0.5) * 130), 'top');
  }
}

// ── v0.8 crawler-carrier boss visual spec ─────────────────────────────────────────────────────────────────────────────

const V8_ANIMATED: readonly BossAnimatedLayerSpec[] = [];
const V8_SCARS: readonly BossScarLayerSpec[] = [
  { tierSprites: [sid('v8b_s5_dmg_1'), sid('v8b_s5_dmg_2'), sid('v8b_s5_dmg_3')], offsetX: 0, offsetY: 0 },
];
/** The ground shadow is an overlay sprite (hard, lower-right); no hull-bound silhouette pieces. */
const V8_SHADOWS: readonly BossShadowPartSpec[] = [];
const V8_RUTS: readonly BossTrackRutSpec[] = [
  { offsetX: -V8_S5_TRACK_X, startOffsetY: V8_S5_TRACK_Y1 - 4, widthPx: 24, maxLengthPx: 220 },
  { offsetX: V8_S5_TRACK_X, startOffsetY: V8_S5_TRACK_Y1 - 4, widthPx: 24, maxLengthPx: 220 },
];
const V8_BLASTS = makeChainBlastPoints(100, 80);

/** Sector 5 Cryo-Carrier. The overlay draws the live frost mirrors and Cryo-Pump; the counter-lance and Blizzard Turbine keep sprites. */
export const BOSS_S5_VISUAL_SPEC: BossVisualSpec = {
  bossId: 'boss_s5_cryo_carrier',
  sectorId: 'sec_5_frostbound_perimeter',
  layer: 'ground',
  hullSpriteId: 'boss_s5_hull',
  hullOffsetX: 0,
  hullOffsetY: 0,
  splitHulkSpriteId: 'boss_s5_hulk_split',
  animatedLayers: V8_ANIMATED,
  scarLayers: V8_SCARS,
  cores: [
    {
      corePartId: 'boss_s5_cryo_carrier_core',
      armorGroup: 0,
      offsetX: 0,
      offsetY: 0,
      lockedSpriteId: 'boss_s5_core_locked',
      baySpriteId: 'boss_s5_core_bay',
      exposedSpriteId: 'boss_s5_core_exposed',
      // closed leaves meet over the reactor; they slide out into pockets under the collar
      shutter: {
        leftSpriteId: 'boss_s5_shutter_left',
        rightSpriteId: 'boss_s5_shutter_right',
        pocketHalfWPx: 17,
        maxVisibleH2x: 64,
        retractFactor: 0.85,
      },
      coreLightRgb: [0.28, 0.88, 1],
      coreLightRadius2x: 118,
      coreLightIntensity: 0.44,
      emitsTelegraph: true,
    },
  ],
  parts: [
    {
      partId: 'boss_s5_cryo_carrier_turret_fl', armorGroup: 0, activeFromPhase: 0, offsetX: -34, offsetY: 18,
      liveSpriteId: V8_S5_OVERLAY_PART, wreckedSpriteId: 'v8b_s5_mirror_wreck', aimsAtPlayer: true, hideWhenWrecked: true,
    },
    {
      partId: 'boss_s5_cryo_carrier_turret_fr', armorGroup: 0, activeFromPhase: 0, offsetX: 34, offsetY: 18,
      liveSpriteId: V8_S5_OVERLAY_PART, wreckedSpriteId: 'v8b_s5_mirror_wreck', aimsAtPlayer: true, hideWhenWrecked: true,
    },
    {
      partId: 'boss_s5_cryo_carrier_turret_rl', armorGroup: 0, activeFromPhase: 0, offsetX: -34, offsetY: -18,
      liveSpriteId: V8_S5_OVERLAY_PART, wreckedSpriteId: 'v8b_s5_mirror_wreck', aimsAtPlayer: true, hideWhenWrecked: true,
    },
    {
      partId: 'boss_s5_cryo_carrier_turret_rr', armorGroup: 0, activeFromPhase: 0, offsetX: 34, offsetY: -18,
      liveSpriteId: 'boss_s5_turret_rr', wreckedSpriteId: 'boss_s5_turret_wreck', aimsAtPlayer: true,
    },
    {
      partId: 'boss_s5_cryo_carrier_pylon_l', armorGroup: 1, activeFromPhase: 0, offsetX: -18, offsetY: -22,
      liveSpriteId: V8_S5_OVERLAY_PART, wreckedSpriteId: 'v8b_s5_pump_wreck', aimsAtPlayer: false,
    },
    {
      partId: 'boss_s5_cryo_carrier_pylon_r', armorGroup: 1, activeFromPhase: 1, offsetX: 18, offsetY: -22,
      liveSpriteId: 'boss_s5_pylon_r', wreckedSpriteId: 'v8b_s5_pylon_wreck', aimsAtPlayer: false,
    },
  ],
  shadowParts: V8_SHADOWS,
  trackRuts: V8_RUTS,
  arcSocketOffsets: [[-34, 18], [34, 18], [-34, -18], [34, -18], [-18, -22], [18, -22]],
  chainBlastPoints: V8_BLASTS,
  cryoAura: {
    emitterPartIds: ['boss_s5_cryo_carrier_pylon_l', 'boss_s5_cryo_carrier_pylon_r'],
    mistColor: V04_PRESENTATION.cryoRing,
    windStreakColor: V04_PRESENTATION.windStreak,
  },
  overlay: v8S5Overlay,
  hulkWhole: true,
};
