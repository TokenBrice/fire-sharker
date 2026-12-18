// v0.8 wave 4 task k4 — Core Sector 4 boss `boss_s4_twin_leviathan` (S-4 Twin-Hull Leviathan) at the v0.8 art standard.
//
// On v0.8 (assets/sprites/core-s4-boss, tools/spritegen/buildCoreS4Boss.ts) the same sim parts carry a twin-hulled
// desert land-leviathan in deep blue-grey and dark steel with bone-white and signal-orange: two enormous armoured
// crawler hulls on huge tracks, joined by a bridging truss that carries the command castle, each hull with its own
// reactor core. Everything is drawn by a render-only overlay, per hull: animated tracks, sand plumes, long cast
// shadows, damage tiers per hull (from that hull's own turrets and core), stack smoke and lamps. When a hull's core dies
// the bridge breaks at that hull's joint and the dead hull becomes a dragged, burning wreck (yawed, tracks stopped, one
// thrown, ploughing sand) while the other fights on; the final wreck is both hulls broken with the bridge down between
// them, drawn whole as the hulk. Sim part offsets, phases and dismantle order are untouched.
//
// Flag off: `withV8CoreS4(legacy)` returns the legacy data unchanged (every getter falls through to the legacy spec).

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
import { makeChainBlastPoints } from '../bossVisualsClassic/shared';

/** v0.8 pack sprite ids are outside the legacy `SpriteId` union. */
const sid = (id: string): SpriteId => id as SpriteId;

// ── Geometry mirrored from tools/spritegen/units/bossS4/*.ts (tests pin these) ───────────────────────────────────────

const P = 'boss_s4_twin_leviathan_';
/** Per hull: side sign, sprite tag, core part, fore and aft turret parts. */
export const V8_S4_HULLS = [
  { s: -1, t: 'l', core: `${P}core_l`, turrets: [`${P}turret_fl`, `${P}turret_rl`] },
  { s: 1, t: 'r', core: `${P}core_r`, turrets: [`${P}turret_fr`, `${P}turret_rr`] },
] as const;
/** Damage spots [x, y, radius, tier] — identical to `DAMAGE_SPOTS` in tools/spritegen/units/bossS4/damage.ts. */
export const V8_S4_DAMAGE_SPOTS: readonly (readonly [number, number, number, 1 | 2 | 3])[] = [
  [-60, -50, 6, 1], [-30, 40, 5, 1], [-66, 2, 6, 2], [-26, 22, 5, 2], [-56, 46, 7, 3], [-64, -32, 6, 3], [-40, -44, 6, 3],
  [62, -46, 5, 1], [28, -26, 5, 1], [66, -6, 6, 2], [58, 42, 6, 2], [32, 44, 7, 3], [64, 30, 6, 3], [48, -56, 6, 3],
];
/** Dead-hull drag (px south), track centres per side ([outer, inner] |x|), tread frames, plume frames. */
export const V8_S4_DRAG = 2;
export const V8_S4_TRACK_X = [84, 18] as const;
export const V8_S4_TRACK_FRAMES = 4;
export const V8_S4_PLUME_FRAMES = 6;
/** South end of the track runs (plumes leave from here), exhaust stacks (|x|, y), bridge joints (|x|), castle mast. */
const TRACK_END_Y = 48;
export const V8_S4_STACKS: readonly (readonly [number, number])[] = [[40, -51], [54, -51]];
const JOINT_X = 18;
const MAST = [3, -45] as const;
/**
 * Boss Rig v2 bolt-on prows (PixelLab W2B, native 1x, top-centre anchor) capping each hull's bow: the Hammer's heavy
 * ram (body 0, wrecked with its jaw `turret_fl`) and the Harpoon's twin lances (body 1, wrecked with its gun
 * `turret_fr`). `x`/`y` sit the collar on a live bow; `deadX`/`deadY` on the yawed dead hull's bow.
 */
export const V8_S4_PROWS = [
  { part: `${P}turret_fl`, live: 'v8b_s4_prow_hammer', wreck: 'v8b_s4_prow_hammer_wreck', x: 47, y: 47, deadX: 43, deadY: 49 },
  { part: `${P}turret_fr`, live: 'v8b_s4_prow_harpoon', wreck: 'v8b_s4_prow_harpoon_wreck', x: 47, y: 50, deadX: 43, deadY: 52 },
] as const;
/** The Hammer's dorsal fin (base anchor) cuts the sand at its burrow while submerged: base y below the hull centre. */
export const V8_S4_FIN_Y = 6;
/** Defeat-sequence age at which the renderer swaps to the whole hulk. */
const HULK_AGE = 82;
const CORE_X = 34;

// ── Spec data ─────────────────────────────────────────────────────────────────────────────────────────────────────────

const V8_ANIMATED: readonly BossAnimatedLayerSpec[] = [];
const V8_SCARS: readonly BossScarLayerSpec[] = [];
const V8_SHADOWS: readonly BossShadowPartSpec[] = [];
const V8_RUTS: readonly BossTrackRutSpec[] = [
  { offsetX: -V8_S4_TRACK_X[0], startOffsetY: TRACK_END_Y, widthPx: 14, maxLengthPx: 160 },
  { offsetX: V8_S4_TRACK_X[0], startOffsetY: TRACK_END_Y, widthPx: 14, maxLengthPx: 160 },
];
const V8_BLASTS = makeChainBlastPoints(92, 120);

function v8Cores(legacy: readonly BossCoreVisualSpec[]): readonly BossCoreVisualSpec[] {
  return legacy.map((c) => ({
    ...c,
    shutter: { leftSpriteId: 'boss_s4_shutter_left', rightSpriteId: 'boss_s4_shutter_right', pocketHalfWPx: 9, maxVisibleH2x: 36, retractFactor: 0.9 },
    coreLightRgb: [1.0, 0.64, 0.2] as const,
    coreLightRadius2x: 104,
    coreLightIntensity: 0.48,
  }));
}
/** Live turrets aim through their 16-direction frames (the renderer adds recoil); wrecks are drawn by the overlay so
 *  they ride a dragged dead hull. */
function v8Parts(legacy: readonly BossPartVisualSpec[]): readonly BossPartVisualSpec[] {
  return legacy.map((p) => ({ ...p, aimsAtPlayer: true, hideWhenWrecked: true }));
}

// ── Overlay (render-only; pure stateless function of the frame's boss state) ─────────────────────────────────────────

interface SpriteExtra {
  readonly rotation?: number;
  readonly scaleX?: number;
  readonly scaleY?: number;
  readonly flashPartId?: string;
}

const mod = (a: number, n: number): number => ((a % n) + n) % n;
const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);

function pushSprite(
  out: BossOverlaySprite[],
  id: string,
  x: number,
  y: number,
  layer: BossOverlayLayer,
  alpha = 1,
  additive = false,
  tint = 0xffffff,
  extra?: SpriteExtra,
): void {
  const sprite: BossOverlaySprite = {
    id: sid(id),
    x: Math.round(x),
    y: Math.round(y),
    layer,
    alpha: clamp01(alpha),
    additive,
    tint,
  };
  if (extra !== undefined) {
    if (extra.rotation !== undefined) sprite.rotation = extra.rotation;
    if (extra.scaleX !== undefined) sprite.scaleX = extra.scaleX;
    if (extra.scaleY !== undefined) sprite.scaleY = extra.scaleY;
    if (extra.flashPartId !== undefined) sprite.flashPartId = extra.flashPartId;
  }
  out.push(sprite);
}

/** Small deterministic integer hash in [0, 1). */
function h01(n: number): number {
  let v = Math.imul(n ^ 0x5bd1e995, 0x27d4eb2d);
  v ^= v >>> 15;
  v = Math.imul(v, 0x165667b1);
  return ((v ^ (v >>> 13)) >>> 0) / 4294967296;
}

/** Puff column: `n` puffs cycling through 6 frames of `ticksPer` ticks, rising north and drifting east. */
function puffs(
  out: BossOverlaySprite[],
  prefix: string,
  x: number,
  y: number,
  time: number,
  n: number,
  ticksPer: number,
  seed: number,
  layer: BossOverlayLayer,
  alpha: number,
  rise: number,
  drift: number,
): void {
  const frames = 6;
  const life = frames * ticksPer;
  for (let i = 0; i < n; i++) {
    const raw = time + (i * life) / n + seed * 7;
    const age = mod(raw, life);
    const k = Math.min(frames - 1, Math.floor(age / ticksPer));
    const j = h01(seed * 31 + i + Math.floor(raw / life) * 13);
    pushSprite(out, `${prefix}_${k}`, x + age * drift + (j - 0.5) * 4, y - age * rise, layer, alpha * (k >= frames - 2 ? 0.7 : 1));
  }
}

function fire(out: BossOverlaySprite[], x: number, y: number, time: number, seed: number, big: boolean): void {
  const k = (Math.floor(time / 3) + seed) & 3;
  pushSprite(out, 'v8b_s4_glow_amber', x, y - 4, 'top', (big ? 0.5 : 0.34) + 0.12 * h01(Math.floor(time / 3) * 7 + seed), true);
  pushSprite(out, `v8b_s4_${big ? 'bigfire' : 'fire'}_${k}`, x, y, 'top');
}

function lamp(out: BossOverlaySprite[], id: 'red' | 'white' | 'amber', x: number, y: number, on: boolean, glow = 1): void {
  if (!on) {
    pushSprite(out, 'v8b_s4_lamp_off', x, y, 'top');
    return;
  }
  pushSprite(out, `v8b_s4_lamp_${id}_on`, x, y, 'top');
  pushSprite(
    out,
    id === 'red' ? 'v8b_s4_glow_red' : id === 'amber' ? 'v8b_s4_glow_amber' : 'v8b_s4_glow_lamp',
    x,
    y,
    'top',
    (id === 'amber' ? 0.22 : 0.4) * glow,
    true,
  );
}

/** Swirling desert sand-vortex dust, crater scorch & heat-plume cue for Hammer's burrow / breach cycle. */
function emitHammerSandVortex(
  out: BossOverlaySprite[],
  cx: number,
  cy: number,
  t: number,
  tick: number,
  warning: boolean,
): void {
  const pulse = 0.5 + 0.5 * Math.sin((t * Math.PI) / 14);
  const scale = warning ? 1.15 + 0.18 * pulse : 1.3 + 0.12 * pulse;
  // Dark sunken sand crater beneath the swirling dust vortex
  pushSprite(out, 'v8b_s4_scorch_1', cx, cy + 4, 'under', warning ? 0.68 : 0.82, false, 0xd8c8b0, {
    scaleX: scale,
    scaleY: scale * 0.95,
  });
  pushSprite(out, 'v8b_s4_scorch_0', cx, cy, 'under', warning ? 0.55 : 0.72, false, 0xe2d0b4, {
    rotation: (t * 0.04) % (Math.PI * 2),
    scaleX: 1.05,
    scaleY: 1.05,
  });
  // Keep the churning rim outside the fin, widening as the prow breaks through.
  const vortexRadius = warning ? 34 + 7 * pulse : 28 + 5 * pulse;
  const dustScale = warning ? 1.25 : 1.12;
  for (let i = 0; i < 8; i++) {
    const ang = t * 0.13 + (i * Math.PI * 2) / 8;
    const vx = cx + Math.cos(ang) * vortexRadius;
    const vy = cy + Math.sin(ang) * (vortexRadius * 0.85);
    const frame = mod(Math.floor(t / 3) + i, 6);
    pushSprite(out, `v8b_s4_bigdust_${frame}`, vx, vy, 'over', warning ? 0.95 : 0.88, false, 0xf2dfc2, {
      rotation: ang + Math.PI / 2,
      scaleX: dustScale,
      scaleY: dustScale,
    });
  }
  // Erupting sand plumes & sprays on the north and south rims of the burrow
  pushSprite(out, `v8b_s4_plume_${mod(tick >> 1, V8_S4_PLUME_FRAMES)}`, cx - 18, cy + 12, 'under', warning ? 0.95 : 0.8);
  pushSprite(out, `v8b_s4_plume_${mod((tick >> 1) + 3, V8_S4_PLUME_FRAMES)}`, cx + 18, cy + 12, 'under', warning ? 0.95 : 0.8);
  pushSprite(out, `v8b_s4_spray_${(tick >> 2) & 3}`, cx, cy - 16, 'over', warning ? 0.92 : 0.74, false, 0xf6e6cc, {
    rotation: Math.PI,
  });
  pushSprite(out, `v8b_s4_spray_${((tick >> 2) + 2) & 3}`, cx, cy + 20, 'over', warning ? 0.92 : 0.74, false, 0xf6e6cc);
  // Rising desert dust/heat haze + subterranean thermal glow
  puffs(out, 'v8b_s4_smoke', cx, cy - 6, t, 3, 6, 141, 'top', warning ? 0.7 : 0.56, 0.36, 0.08);
  pushSprite(out, 'v8b_s4_glow_amber', cx, cy, 'top', (warning ? 0.44 : 0.28) + 0.16 * pulse, true, 0xffc864, {
    scaleX: warning ? 1.55 : 1.25,
    scaleY: warning ? 1.55 : 1.25,
  });
  // During dive/breach warning (`presence === 2`), flash red breach telegraph & flying grit chunks
  if (warning) {
    pushSprite(out, 'v8b_s4_glow_red', cx, cy, 'top', 0.35 + 0.35 * pulse, true, 0xff8844, {
      scaleX: 1.4,
      scaleY: 1.4,
    });
    const cyc = Math.floor(t / 3);
    for (let k = 0; k < 3; k++) {
      const a = t * 0.21 + (k * Math.PI * 2) / 3;
      const r = 18 + ((tick + k * 7) % 18);
      pushSprite(out, `v8b_s4_debris_${(cyc + k) & 3}`, cx + Math.cos(a) * r, cy + Math.sin(a) * r, 'top', 0.9);
    }
    if ((tick & 3) < 2) {
      pushSprite(out, `v8b_s4_spark_${mod(cyc, 3)}`, cx + Math.round((h01(cyc * 5) - 0.5) * 26), cy + Math.round((h01(cyc * 9) - 0.5) * 22), 'top', 0.9);
    }
  }
}

/** Warm amber harpoon-tether energy nodes spanning between Harpoon and Hammer when skiffs separate. */
function emitHarpoonTetherGlow(
  out: BossOverlaySprite[],
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  t: number,
  tick: number,
): void {
  const pulse = 0.5 + 0.5 * Math.sin((t * Math.PI) / 10);
  const nodes = 5;
  for (let i = 0; i < nodes; i++) {
    const frac = mod((i + 0.5) / nodes + t * 0.025, 1);
    const nx = x0 + (x1 - x0) * frac;
    const ny = y0 + (y1 - y0) * frac + Math.sin(frac * Math.PI * 2 + t * 0.18) * 3;
    pushSprite(out, 'v8b_s4_glow_amber', nx, ny, 'top', 0.26 + 0.24 * pulse, true, 0xffc04c, {
      scaleX: 0.72,
      scaleY: 0.72,
    });
    if (i === (tick >> 2) % nodes) {
      pushSprite(out, `v8b_s4_spark_${mod(tick >> 1, 3)}`, nx, ny, 'top', 0.85, true, 0xffd06a);
    }
  }
  pushSprite(out, 'v8b_s4_glow_core', x1, y1, 'top', 0.3 + 0.22 * pulse, true, 0xffb844, {
    scaleX: 0.85,
    scaleY: 0.85,
  });
}

/** Per-hull damage tier from that hull's own parts: a turret lost (1), both (2), its core under 40% (3). */
function hullTier(s: Readonly<BossOverlayState>, h: (typeof V8_S4_HULLS)[number]): number {
  let lost = 0;
  for (let j = 0; j < h.turrets.length; j++) {
    // Rear turret (`rl`/`rr`, j === 1) is staged to Phase 2 (`activeFromPhase: 1`); never count as lost while dormant!
    if (j === 1 && s.phaseIndex < 1) continue;
    if (!s.partAlive(h.turrets[j]!)) lost++;
  }
  const core = s.partInfo?.(h.core);
  if (core && core.hpFrac < 0.4) return 3;
  if (!s.partInfo && s.scarTier >= 3 && lost >= 2) return 3;
  return lost >= 2 ? 2 : lost;
}

export function v8S4Overlay(s: Readonly<BossOverlayState>, out: BossOverlaySprite[]): void {
  const t = s.time;
  const tick = s.tick;
  const dead = s.wreckAge >= 0;
  const age = dead ? s.wreckAge : 0;
  const hulk = dead && age >= HULK_AGE;
  const entering = !dead && s.entryTicksLeft > 0;
  const alive = V8_S4_HULLS.map((h) => !dead && s.partAlive(h.core));
  const tiers = V8_S4_HULLS.map((h, i) => (alive[i] ? hullTier(s, h) : 3));
  // Boss Rig v2 poses: body 0 = Hammer (left sand-shark), body 1 = Harpoon (independent flanking sand-shark)
  const rawPose0 = s.bodyPose?.(0);
  const h0x = rawPose0 ? rawPose0[0] : 0;
  const h0y = rawPose0 ? rawPose0[1] : 0;
  const rawPose1 = s.bodyPose?.(1);
  const h1x = rawPose1 ? rawPose1[0] : 0;
  const h1y = rawPose1 ? rawPose1[1] : 0;
  const h1Ang = rawPose1 ? rawPose1[2] : 0;
  const hullOffsets: readonly (readonly [number, number])[] = [
    [h0x, h0y],
    [h1x, h1y],
  ];
  const hammerPresence = !dead && alive[0] ? (s.partPresence?.(`${P}core_l`) ?? s.hullPresence ?? 0) : 0;
  const hammerWarning = hammerPresence === 2;
  const hammerSubmerged = hammerPresence === 3;
  const harpoonWeaving = !dead && Boolean(alive[1]) && (Math.abs(h1x) > 4 || Math.abs(h1y) > 4 || h1Ang !== 0);
  const harpoonBankRad = harpoonWeaving
    ? Math.max(-0.22, Math.min(0.22, Math.sin((h1Ang / 1024) * Math.PI * 2) * 0.16 + h1x * 0.0022))
    : 0;
  const skiffsSplit = hammerSubmerged || hammerWarning || harpoonWeaving;
  // a dead hull trails a little behind the one towing it and judders as it is dragged (fixed once both are dead)
  const drag = (i: number): number => (alive[i] ? 0 : V8_S4_DRAG + (dead ? 0 : (tick >> 4) & 1));
  const bridge = alive[0] && alive[1] ? 'intact' : alive[1] ? 'brk_l' : alive[0] ? 'brk_r' : 'wreck';

  if (hulk) {
    // the renderer draws the whole hulk; scorch on the sand under it, fires dying down in the wreck
    pushSprite(out, 'v8b_s4_scorch_1', -40, 12, 'under', 0.85);
    pushSprite(out, 'v8b_s4_scorch_0', 46, -12, 'under', 0.85);
    const fade = Math.max(0, 1 - (age - HULK_AGE) / 70);
    if (fade > 0) {
      const spots: readonly (readonly [number, number])[] = [[-46, -8], [40, 22], [-4, -18], [56, -42], [-30, 36]];
      for (let i = 0; i < spots.length; i++) {
        const [x, y] = spots[i]!;
        fire(out, x, y, t, 90 + i, i % 2 === 0);
        if (i % 2 === 0) puffs(out, 'v8b_s4_bigsoot', x + 4, y - 10, t, 2, 7, 100 + i, 'top', 0.9 * fade, 0.3, 0.2);
      }
    }
    return;
  }

  // ── Long hard ground shadows (projected from the meshes along the key light)
  for (let i = 0; i < 2; i++) {
    const h = V8_S4_HULLS[i]!;
    if (i === 0 && hammerSubmerged) continue;
    const [ox, oy] = hullOffsets[i]!;
    const bank = i === 1 ? harpoonBankRad : 0;
    const tuck = i === 0 && hammerWarning;
    pushSprite(
      out,
      alive[i] ? `v8b_s4_shadow_${h.t}` : `v8b_s4_shadow_dead_${h.t}`,
      ox - (tuck ? 6 : 0),
      oy + drag(i) - (tuck ? 5 : 0),
      'shadow',
      tuck ? 0.48 : 1,
      false,
      0xffffff,
      tuck ? { scaleX: 0.9, scaleY: 0.88 } : bank !== 0 ? { rotation: bank } : undefined,
    );
  }
  if (!skiffsSplit || dead) {
    pushSprite(out, `v8b_s4_shadow_bridge_${bridge}`, h0x, h0y, 'shadow', 1);
  }

  // ── Under the parts: the fallen bridge centre (wreck), plumes, tracks, hulls + damage tier, bridge
  if (bridge === 'wreck') pushSprite(out, 'v8b_s4_bridge_wreck', h0x, h0y, 'under');
  for (let i = 0; i < 2; i++) {
    const h = V8_S4_HULLS[i]!;
    const [ox, oy] = hullOffsets[i]!;
    if (i === 0 && hammerSubmerged) continue;
    if (alive[i]) {
      // sand thrown back off the sprockets (heavier on the entrance and from the big outer runs)
      const a = entering ? 1 : i === 0 && hammerWarning ? 0.65 : 0.85;
      pushSprite(out, `v8b_s4_plume_${mod((tick >> 1) + i * 3, V8_S4_PLUME_FRAMES)}`, ox + h.s * V8_S4_TRACK_X[0], oy + TRACK_END_Y, 'under', a);
      pushSprite(out, `v8b_s4_plume_${mod((tick >> 1) + i * 3 + 2, V8_S4_PLUME_FRAMES)}`, ox + h.s * V8_S4_TRACK_X[1], oy + TRACK_END_Y, 'under', a * 0.7);
      // big billows of churned sand rolling off the outer runs, falling behind (south) and spreading outboard
      puffs(out, 'v8b_s4_bigdust', ox + h.s * (V8_S4_TRACK_X[0] + 2), oy + TRACK_END_Y + 4, t, 3, 5, 3 + i, 'under', a * 0.75, -0.55, h.s * 0.12);
      // tread plates advance one px per tick (the machine reverses north at the scroll speed; slower on the entrance)
      const f = mod(entering ? -(tick >> 1) : tick, V8_S4_TRACK_FRAMES);
      const trackExtra = i === 1 && harpoonBankRad !== 0 ? { rotation: harpoonBankRad } : undefined;
      pushSprite(out, `v8b_s4_track_${h.t}o_${f}`, ox + h.s * V8_S4_TRACK_X[0], oy, 'under', 1, false, 0xffffff, trackExtra);
      pushSprite(out, `v8b_s4_track_${h.t}i_${f}`, ox + h.s * V8_S4_TRACK_X[1], oy, 'under', 1, false, 0xffffff, trackExtra);
    } else if (!dead) {
      // the dead hull ploughs sand at its bow as it is dragged
      pushSprite(out, `v8b_s4_spray_${(tick >> 2) & 3}`, ox + h.s * 46, oy + 61 + drag(i), 'under', 0.9);
    }
  }
  for (let i = 0; i < 2; i++) {
    const h = V8_S4_HULLS[i]!;
    const [ox, oy] = hullOffsets[i]!;
    if (i === 0 && hammerSubmerged) {
      // Draw Hammer's dorsal fin and bow spray on 'under' before Harpoon's hull so a weaving Harpoon stays above it.
      const fx = h0x - 48 + Math.round(Math.sin(t * 0.21) * 3);
      const fy = h0y + V8_S4_FIN_Y + ((tick >> 3) & 1);
      // The hull plate is anchored 48 px right of its centre. Centre its half-size shadow on the fin.
      pushSprite(out, 'v8b_s4_hull_l', fx + 24, fy, 'shadow', 0.62, false, 0xffffff, { scaleX: 0.5, scaleY: 0.44 });
      pushSprite(out, 'v8b_s4_fin', fx, fy, 'under');
      pushSprite(out, `v8b_s4_spray_${(tick >> 1) & 3}`, fx, fy - 2, 'under', 0.96, false, 0xf6e6cc);
      continue;
    }
    if (alive[i]) {
      const shudderY = i === 0 && hammerWarning ? ((tick & 2) ? 2 : -1) : 0;
      const hullAlpha = i === 0 && hammerWarning ? 0.74 : 1;
      const hullTint = i === 0 && hammerWarning ? 0xc8b8a4 : 0xffffff;
      const hullExtra: SpriteExtra = {
        flashPartId: h.core,
        ...(i === 1 && harpoonBankRad !== 0 ? { rotation: harpoonBankRad } : {}),
        ...(i === 0 && hammerWarning ? { scaleY: 0.92 } : {}),
      };
      pushSprite(out, `v8b_s4_hull_${h.t}`, ox, oy + shudderY, 'under', hullAlpha, false, hullTint, hullExtra);
      if (tiers[i]! > 0) {
        pushSprite(out, `v8b_s4_dmg_${h.t}_${tiers[i]}`, ox, oy + shudderY, 'under', hullAlpha, false, hullTint, hullExtra);
      }
      // bolt-on prow at the bow tip: rides the hull's dive squash and bank, flashes and wrecks with its jaw / gun part
      const pr = V8_S4_PROWS[i]!;
      const bank = i === 1 ? harpoonBankRad : 0;
      const lx = h.s * pr.x;
      const ly = i === 0 && hammerWarning ? Math.round(pr.y * 0.92) : pr.y;
      const c = Math.cos(bank);
      const sn = Math.sin(bank);
      const prowLive = s.partAlive(pr.part);
      pushSprite(out, prowLive ? pr.live : pr.wreck, ox + lx * c - ly * sn, oy + lx * sn + ly * c + shudderY, 'under', hullAlpha, false, hullTint, {
        ...(prowLive ? { flashPartId: pr.part } : {}),
        ...(bank !== 0 ? { rotation: bank } : {}),
      });
    } else {
      pushSprite(out, `v8b_s4_dead_${h.t}`, ox, oy + drag(i), 'under');
      const pr = V8_S4_PROWS[i]!;
      pushSprite(out, pr.wreck, ox + h.s * pr.deadX, oy + pr.deadY + drag(i), 'under');
    }
  }
  if (bridge !== 'wreck' && (!skiffsSplit || dead)) {
    pushSprite(out, `v8b_s4_bridge_${bridge}`, h0x, h0y, 'under');
  }

  // ── Hammer submerge / warning sand-vortex plumes at Hammer's live burrow coordinates
  if (hammerWarning || hammerSubmerged) {
    emitHammerSandVortex(out, h0x - 48, h0y, t, tick, hammerWarning);
  }

  // ── Harpoon independent flanking dune wake & warm amber harpoon-tether glows
  if (harpoonWeaving) {
    const pulse = 0.5 + 0.5 * Math.sin((t * Math.PI) / 12);
    // Carving sand spray & amber prow thruster-harpoons along Harpoon's independent weave
    pushSprite(out, `v8b_s4_spray_${(tick >> 1) & 3}`, h1x + 48, h1y + 58, 'under', 0.88, false, 0xf2dfc0, {
      rotation: harpoonBankRad,
    });
    pushSprite(out, 'v8b_s4_glow_amber', h1x + 22, h1y + 38, 'top', 0.34 + 0.24 * pulse, true, 0xffbe48, {
      scaleX: 1.15,
      scaleY: 1.15,
      flashPartId: `${P}core_r`,
    });
    pushSprite(out, 'v8b_s4_glow_amber', h1x + CORE_X, h1y, 'top', 0.28 + 0.22 * pulse, true, 0xffc656, {
      scaleX: 1.3,
      scaleY: 1.3,
      flashPartId: `${P}core_r`,
    });
    if (alive[0]) {
      emitHarpoonTetherGlow(out, h0x - CORE_X, h0y, h1x + 20, h1y, t, tick);
    }
  } else if ((hammerWarning || hammerSubmerged) && alive[1]) {
    // Even if Harpoon holds station while Hammer burrows, show the active amber tether linking Harpoon to the burrow
    emitHarpoonTetherGlow(out, h0x - 48, h0y, h1x + CORE_X, h1y, t, tick);
  }

  // ── Over the hulls (under the live turrets): burnt-out turret sockets on a hull that still fights
  for (let i = 0; i < 2; i++) {
    const h = V8_S4_HULLS[i]!;
    if (!alive[i] || (i === 0 && hammerSubmerged)) continue;
    const [ox, oy] = hullOffsets[i]!;
    for (let j = 0; j < 2; j++) {
      // Rear turret (`rl`/`rr`, j === 1) is staged to Phase 2 (`activeFromPhase: 1`); never draw wrecked socket while dormant!
      if (j === 1 && s.phaseIndex < 1) continue;
      if (!s.partAlive(h.turrets[j]!)) {
        pushSprite(out, `v8b_s4_turret_wreck_${j}`, ox + h.s * 46, oy + (j === 0 ? 18 : -18), 'over');
      }
    }
  }

  // ── Stack smoke (thin and grey while healthy, black from tier 2), progressive fires per hull
  for (let i = 0; i < 2; i++) {
    const h = V8_S4_HULLS[i]!;
    if (!alive[i] || (i === 0 && hammerSubmerged)) continue;
    const [ox, oy] = hullOffsets[i]!;
    for (let j = 0; j < V8_S4_STACKS.length; j++) {
      const [sx, sy] = V8_S4_STACKS[j]!;
      if (tiers[i]! >= 2) puffs(out, 'v8b_s4_soot', ox + h.s * sx, oy + sy - 3, t, 2, 7, 10 + i * 4 + j, 'top', 0.85, 0.32, 0.12);
      else puffs(out, 'v8b_s4_smoke', ox + h.s * sx, oy + sy - 3, t, 2, 6, 10 + i * 4 + j, 'top', entering ? 0.7 : 0.5, 0.35, 0.1);
    }
  }
  for (let i = 0; i < V8_S4_DAMAGE_SPOTS.length; i++) {
    const [x, y, r, k] = V8_S4_DAMAGE_SPOTS[i]!;
    const hi = x < 0 ? 0 : 1;
    if (hi === 0 && hammerSubmerged) continue;
    const [ox, oy] = hullOffsets[hi]!;
    if (alive[hi]) {
      if (k > tiers[hi]!) continue;
      if (k === 3) fire(out, ox + x, oy + y, t, i, r >= 7);
      if (k >= 2) puffs(out, 'v8b_s4_soot', ox + x + 2, oy + y - 4, t, 2, 7, 20 + i, 'top', 0.8, 0.3, 0.16);
      else puffs(out, 'v8b_s4_smoke', ox + x, oy + y - 2, t, 2, 6, 40 + i, 'over', 0.55, 0.35, 0.12);
    } else if (k === 3) {
      // the dead hull burns along its length, black smoke off the other wounds
      if (r >= 6) fire(out, ox + x, oy + y + drag(hi), t, 60 + i, r >= 7);
      puffs(out, 'v8b_s4_bigsoot', ox + x + 4, oy + y - 10 + drag(hi), t, 2, 7, 70 + i, 'top', 0.9, 0.3, 0.2);
    } else if (k === 2) {
      puffs(out, 'v8b_s4_soot', ox + x + 2, oy + y - 4 + drag(hi), t, 2, 7, 80 + i, 'top', 0.8, 0.3, 0.16);
    }
  }

  // ── The broken bridge spits sparks from the torn joint; the dead reactor pit smoulders
  if (!skiffsSplit && (bridge === 'brk_l' || bridge === 'brk_r')) {
    const jx = h0x + (bridge === 'brk_l' ? -JOINT_X - 2 : JOINT_X + 2);
    const cyc = Math.floor(t / 4);
    if (h01(cyc + 5) < 0.6) pushSprite(out, `v8b_s4_spark_${mod(cyc, 3)}`, jx + Math.round((h01(cyc * 3) - 0.5) * 6), h0y - 30 + Math.round((h01(cyc * 7) - 0.5) * 22), 'top');
    if (h01(cyc + 9) < 0.35) pushSprite(out, `v8b_s4_spark_${mod(cyc + 1, 3)}`, jx + (bridge === 'brk_l' ? -4 : 4), h0y - 14 + Math.round(h01(cyc * 5) * 10), 'top');
  }
  if (dead) {
    // the wreck pass draws the cores' exposed sprites at the sockets; burnt-out pits cover them
    pushSprite(out, 'v8b_s4_core_dead', -CORE_X, 1, 'top');
    pushSprite(out, 'v8b_s4_core_dead', CORE_X, 1, 'top');
  }

  // ── Lamps: red beacon on the castle mast, amber bow lamps on live hulls (fast during the entrance)
  if (!dead) {
    if (bridge !== 'wreck' && !skiffsSplit) lamp(out, 'red', h0x + MAST[0], h0y + MAST[1], (t % 60) < 14);
    for (let i = 0; i < 2; i++) {
      if (!alive[i] || (i === 0 && hammerSubmerged)) continue;
      const [ox, oy] = hullOffsets[i]!;
      const sx = V8_S4_HULLS[i]!.s;
      const on = entering ? (t + i * 5) % 10 < 5 : (t + i * 20) % 40 < 8;
      lamp(out, 'amber', ox + sx * 70, oy + 54, on, entering ? 1.6 : 1);
      lamp(out, 'amber', ox + sx * 24, oy + 54, entering ? !on : on, entering ? 1.6 : 1);
    }
  }

  // ── Defeat: fires and sparks all over both hulls, debris thrown out
  if (dead) {
    // (both hulls already burn through the dead-hull damage spots above) the fallen bridge burns between them
    fire(out, -4, -20, t, 90, true);
    puffs(out, 'v8b_s4_bigsoot', 0, -30, t, 2, 7, 100, 'top', 0.9, 0.3, 0.2);
    const cyc = Math.floor(t / 6);
    if (h01(cyc + 77) < 0.55) pushSprite(out, `v8b_s4_spark_${mod(Math.floor(t / 3), 3)}`, Math.round((h01(cyc * 9) - 0.5) * 170), Math.round((h01(cyc * 11) - 0.5) * 120), 'top');
    if (h01(cyc + 31) < 0.4) pushSprite(out, `v8b_s4_debris_${mod(cyc, 4)}`, Math.round((h01(cyc * 3) - 0.5) * 220), Math.round((h01(cyc * 5) - 0.5) * 170), 'under');
  }
}

/** Id with no atlas entry: with the art on the overlay draws the hulls, so the renderer's single hull pass is skipped. */
export const V8_S4_NO_HULL = sid('v8b_s4_hull_none');

/** v0.8 twin-hull leviathan rig spec builder. */
export function withV8CoreS4(base: BossVisualSpec): BossVisualSpec {
  return {
    ...base,
    hullSpriteId: V8_S4_NO_HULL,
    animatedLayers: V8_ANIMATED,
    scarLayers: V8_SCARS,
    cores: v8Cores(base.cores),
    parts: v8Parts(base.parts),
    shadowParts: V8_SHADOWS,
    trackRuts: V8_RUTS,
    chainBlastPoints: V8_BLASTS,
    overlay: v8S4Overlay,
    hulkWhole: true,
  };
}
