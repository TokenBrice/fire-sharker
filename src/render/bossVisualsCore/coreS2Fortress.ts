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

// v0.8 k2 — Core Sector 2 boss `boss_s2_dreadnought` ("S-2 Dreadnought", Azure Armada) rebuilt as a brutal armoured sea
// fortress / monitor (assets/sprites/core-s2-boss, tools/spritegen/buildCoreS2Boss.ts):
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

/** Hull water shadow offset (screen px), darker and bolder to the lower-right (same as `HULL_SHADOW`). */
export const V8_CS2_HULL_SHADOW = [13, 14] as const;
/** Wash frames (bow wave, side wash, wakes): 2 px of travel per frame, 2 ticks per frame = the sea's scroll. */
export const V8_CS2_WASH_FRAMES = 8;
/** Damage spots [x, y, radius, tier] — identical to `DAMAGE_SPOTS` in tools/spritegen/units/bossS2/damage.ts. */
export const V8_CS2_DAMAGE_SPOTS: readonly (readonly [number, number, number, 1 | 2 | 3])[] = [
  [-50, -30, 6, 1], [44, 36, 6, 1], [10, -44, 5, 1], [-76, 6, 4, 1],
  [-52, 30, 8, 2], [48, -36, 7, 2], [-8, 38, 6, 2], [76, -28, 4, 2],
  [24, -40, 8, 3], [-24, 44, 7, 3], [52, 6, 8, 3], [-44, -42, 6, 3],
];
/** Render-only machinery (screen px): mast radar, exhaust uptakes, secondary mounts [x, y, side], pontoon bows. */
export const V8_CS2_RADAR = [0, 27] as const;
export const V8_CS2_STACKS: readonly (readonly [number, number])[] = [[-23, 40], [23, 40]];
export const V8_CS2_SECONDARIES: readonly (readonly [number, number, -1 | 1])[] = [[-63, 4, -1], [63, 4, 1], [-77, -16, -1], [77, -16, 1]];
const PONTOON_BOW_Y = -42;
const PONTOON_X = 77;
const STERN_Y = 50;
/** W2A Boss Rig v2: sheared bulkhead cap over the split seam (keel frame) and the bow torpedo-door assembly. */
const SEAM_CAP: readonly [number, number] = [0, -40];
const BOW_DOORS: readonly [number, number] = [0, 52];
const TURRETS: readonly (readonly [string, number, number])[] = [
  ['boss_s2_dreadnought_turret_fl', -36, 18], ['boss_s2_dreadnought_turret_fr', 36, 18],
  ['boss_s2_dreadnought_turret_rl', -38, -16], ['boss_s2_dreadnought_turret_rr', 38, -16],
];
export const V8_CS2_BATTERIES: readonly (readonly [string, number, number])[] = [
  ['boss_s2_dreadnought_aa_l', -18, -22], ['boss_s2_dreadnought_aa_r', 18, -22],
];
/** Missile hatch cycle (ticks): closed, cracking open, open (noses up), closing. Offset per battery. */
export const V8_CS2_DOOR_CYCLE = 240;
/** Hardpoints riding the stern body (body 1): the pontoon shows its wreck once none of them lives. */
const V8_CS2_STERN_PARTS: readonly string[] = [
  'boss_s2_dreadnought_turret_rl', 'boss_s2_dreadnought_turret_rr', 'boss_s2_dreadnought_aa_l', 'boss_s2_dreadnought_aa_r',
];

// ── Spec data ───────────────────────────────────────────────────────────────────────────────────────────────────

const V8_ANIMATED: readonly BossAnimatedLayerSpec[] = [];
const V8_SCARS: readonly BossScarLayerSpec[] = [
  { tierSprites: [sid(`${P}dmg_1`), sid(`${P}dmg_2`), sid(`${P}dmg_3`)], offsetX: 0, offsetY: 0 },
];
const V8_SHADOWS: readonly BossShadowPartSpec[] = [
  { spriteId: 'boss_s2_hull', offsetX: 0, offsetY: 0, alphaScale: 1.45, shadowDx: V8_CS2_HULL_SHADOW[0], shadowDy: V8_CS2_HULL_SHADOW[1] },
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

// ── Overlay (render-only; pure stateless function of the frame's boss state; zero module-level mutable state) ─────

const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);

interface SpriteOpts {
  readonly alpha?: number;
  readonly additive?: boolean;
  readonly tint?: number;
  readonly rotation?: number;
  readonly scaleX?: number;
  readonly scaleY?: number;
  readonly flashPartId?: string;
}

function pushSprite(
  out: BossOverlaySprite[],
  id: string,
  x: number,
  y: number,
  layer: BossOverlayLayer,
  opts?: SpriteOpts,
): void {
  const o: BossOverlaySprite = {
    id: sid(P + id),
    x: Math.round(x),
    y: Math.round(y),
    layer,
    alpha: clamp01(opts?.alpha ?? 1),
    additive: opts?.additive ?? false,
    tint: opts?.tint ?? 0xffffff,
  };
  if (opts?.rotation !== undefined) o.rotation = opts.rotation;
  if (opts?.scaleX !== undefined) o.scaleX = opts.scaleX;
  if (opts?.scaleY !== undefined) o.scaleY = opts.scaleY;
  if (opts?.flashPartId !== undefined) o.flashPartId = opts.flashPartId;
  out.push(o);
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
function puffs(
  out: BossOverlaySprite[],
  prefix: string,
  frames: number,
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
  tint = 0xffffff,
): void {
  const life = frames * ticksPer;
  for (let i = 0; i < n; i++) {
    const age = mod(time + (i * life) / n + seed * 7, life);
    const k = Math.min(frames - 1, Math.floor(age / ticksPer));
    const j = h01(seed * 31 + i + Math.floor((time + (i * life) / n + seed * 7) / life) * 13);
    pushSprite(out, `${prefix}_${k}`, x + age * drift + (j - 0.5) * 4, y - age * rise + age * 0.55, layer, {
      alpha: alpha * (k >= frames - 2 ? 0.7 : 1),
      tint,
    });
  }
}

function fire(
  out: BossOverlaySprite[],
  x: number,
  y: number,
  time: number,
  seed: number,
  big: boolean,
  layer: BossOverlayLayer = 'over',
): void {
  const k = (Math.floor(time / 3) + seed) & 3;
  pushSprite(out, 'glow_amber', x, y - 4, layer, {
    alpha: (big ? 0.5 : 0.34) + 0.12 * h01(Math.floor(time / 3) * 7 + seed),
    additive: true,
  });
  pushSprite(out, `${big ? 'bigfire' : 'fire'}_${k}`, x, y, layer);
}

function lamp(
  out: BossOverlaySprite[],
  id: 'red' | 'white' | 'green',
  x: number,
  y: number,
  on: boolean,
  glow = 1,
): void {
  if (!on) {
    pushSprite(out, 'lamp_off', x, y, 'top');
    return;
  }
  pushSprite(out, `lamp_${id}_on`, x, y, 'top');
  pushSprite(out, id === 'red' ? 'glow_red' : 'glow_lamp', x, y, 'top', { alpha: 0.4 * glow, additive: true });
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

const FOAM_TURQUOISE_TINT = 0x7ce8e4;
const FOAM_SEA_TINT = 0xb8f4f2;
const BROADSIDE_MUZZLE_TINT = 0xffe09a;

export function v8CoreS2Overlay(s: Readonly<BossOverlayState>, out: BossOverlaySprite[]): void {
  const t = s.time;
  const tick = s.tick;
  const dead = s.wreckAge >= 0;
  const age = dead ? s.wreckAge : 0;
  const tier = dead ? 3 : s.scarTier;
  const entering = !dead && s.entryTicksLeft > 0;

  // ── Boss Rig v2 — Rotating Keel Pose (`bodyPose(0)`: 0° bow-on ↔ 90° broadside)
  const body0 = s.bodyPose?.(0);
  const ang1024 = body0 ? mod(body0[2], 1024) : 0;
  const isTurned = ang1024 !== 0;
  const rotRad = isTurned ? (ang1024 / 1024) * Math.PI * 2 : 0;
  const cosR = isTurned ? Math.cos(rotRad) : 1;
  const sinR = isTurned ? Math.sin(rotRad) : 0;
  const broadsideAmt = isTurned ? Math.abs(sinR) : 0;
  const rx = (lx: number, ly: number): number => (isTurned ? lx * cosR - ly * sinR : lx);
  const ry = (lx: number, ly: number): number => (isTurned ? lx * sinR + ly * cosR : ly);
  const optRot = isTurned ? { rotation: rotRad } : undefined;

  // ── Rotated water shadow when turning toward broadside (keeps NW light shadow vector while rotating hull silhouette)
  if (!dead && isTurned) {
    pushSprite(out, 'hull', V8_CS2_HULL_SHADOW[0], V8_CS2_HULL_SHADOW[1], 'shadow', {
      alpha: 0.92,
      rotation: rotRad,
    });
  }

  // ── Boss Rig v2 — Body 1: P3 Detached Burning Stern / Pontoon Assembly
  const body1 = s.bodyPose?.(1);
  const b1x = body1 ? body1[0] : 0;
  const b1y = body1 ? body1[1] : 0;
  const b1Ang1024 = body1 ? mod(body1[2], 1024) : 0;
  const sternDetached = !dead && body1 !== null && body1 !== undefined && (Math.abs(b1x) > 4 || Math.abs(b1y) > 4);
  const b1Rot = sternDetached && b1Ang1024 !== 0 ? (b1Ang1024 / 1024) * Math.PI * 2 : 0;
  const cosB1 = b1Rot !== 0 ? Math.cos(b1Rot) : 1;
  const sinB1 = b1Rot !== 0 ? Math.sin(b1Rot) : 0;
  const b1rx = (lx: number, ly: number): number => (b1Rot !== 0 ? lx * cosB1 - ly * sinB1 : lx);
  const b1ry = (lx: number, ly: number): number => (b1Rot !== 0 ? lx * sinB1 + ly * cosB1 : ly);
  if (sternDetached) {
    const spFrame = mod(Math.floor(t / 3), 4);
    const sternFlashPart = s.partAlive(V8_CS2_BATTERIES[0]![0])
      ? V8_CS2_BATTERIES[0]![0]
      : s.partAlive(V8_CS2_BATTERIES[1]![0])
        ? V8_CS2_BATTERIES[1]![0]
        : undefined;
    // W2A Boss Rig v2: bespoke native-1× stern pontoon (transom north, torn bulkhead south, like the flagship's own
    // frame) that sinks to its wreck once every stern hardpoint is down.
    const sternWrecked = !V8_CS2_STERN_PARTS.some((id) => s.partAlive(id));
    const sternId = sternWrecked ? 'stern_wreck' : 'stern';
    // Water shadow for the detached burning stern pontoon
    pushSprite(
      out,
      sternId,
      b1x + Math.round(V8_CS2_HULL_SHADOW[0] * 0.65),
      b1y + Math.round(V8_CS2_HULL_SHADOW[1] * 0.65),
      'shadow',
      { alpha: 0.85, rotation: b1Rot },
    );
    // Oil slick & foaming turquoise wake under the detached stern assembly
    pushSprite(out, 'oil_1', b1x, b1y + 10, 'under', {
      alpha: 0.56,
      rotation: b1Rot,
    });
    const sternWakes: readonly (readonly [number, number])[] = [
      [0, -38],
      [-50, 4],
      [50, 4],
    ];
    for (let i = 0; i < sternWakes.length; i++) {
      const [wx, wy] = sternWakes[i]!;
      pushSprite(out, `splash_${mod(spFrame + i, 4)}`, b1x + b1rx(wx, wy), b1y + b1ry(wx, wy), 'under', {
        alpha: 0.72,
        rotation: b1Rot,
        tint: FOAM_TURQUOISE_TINT,
      });
    }
    // Armored stern pontoon raft & sheared bulkhead deck sitting cleanly beneath the detached catapults
    pushSprite(out, sternId, b1x, b1y, 'under', {
      rotation: b1Rot,
      ...(sternFlashPart ? { flashPartId: sternFlashPart } : {}),
    });
    // Hull fires, rising soot/smoke & sheared-seam sparks on the detached stern
    fire(out, b1x + b1rx(-14, 6), b1y + b1ry(-14, 6), t, 141, true, 'over');
    fire(out, b1x + b1rx(14, -4), b1y + b1ry(14, -4), t, 142, false, 'over');
    puffs(out, 'bigsoot', 6, b1x + b1rx(-10, 4), b1y + b1ry(-10, 4) - 4, t, 2, 7, 145, 'top', 0.82, 0.28, 0.16);
    puffs(out, 'smoke', 6, b1x + b1rx(12, -2), b1y + b1ry(12, -2) - 2, t, 2, 6, 146, 'over', 0.58, 0.32, 0.12);
    const cyc = Math.floor(t / 4);
    if (h01(cyc * 7 + 19) < 0.72) {
      pushSprite(
        out,
        `spark_${mod(cyc, 3)}`,
        b1x + b1rx((h01(cyc * 11) - 0.5) * 32, 14),
        b1y + b1ry((h01(cyc * 11) - 0.5) * 32, 14),
        'top',
        { alpha: 0.88, tint: BROADSIDE_MUZZLE_TINT },
      );
    }
    lamp(out, 'red', b1x + b1rx(0, 14), b1y + b1ry(0, 14), (t % 16) < 8, 1.3);
    // Sheared bulkhead cap welded over the split seam the stern tore away from (rides the keel pose)
    pushSprite(out, 'bulkhead', rx(SEAM_CAP[0], SEAM_CAP[1]), ry(SEAM_CAP[0], SEAM_CAP[1]), 'over', optRot);
    if (h01(Math.floor(t / 5) * 5 + 3) < 0.6) {
      const sx = (h01(Math.floor(t / 5) * 13) - 0.5) * 64;
      pushSprite(out, `spark_${mod(Math.floor(t / 5), 3)}`, rx(sx, SEAM_CAP[1] - 4), ry(sx, SEAM_CAP[1] - 4), 'top', {
        alpha: 0.82,
        tint: BROADSIDE_MUZZLE_TINT,
      });
    }
  }

  // ── Bow torpedo-door assembly on the transom deck: the P1 bow tubes' twin warning lamps blink while she runs
  //    bow-on (the torpedo-volley phase), then the doors stay dogged down.
  if (!dead) {
    const [bdx, bdy] = BOW_DOORS;
    pushSprite(out, 'bow_doors', rx(bdx, bdy), ry(bdx, bdy), 'over', optRot);
    if (s.phaseIndex === 0) {
      const on = (t % 20) < 10;
      lamp(out, 'red', rx(bdx - 14, bdy), ry(bdx - 14, bdy), on, 0.9);
      lamp(out, 'red', rx(bdx + 14, bdy), ry(bdx + 14, bdy), !on, 0.9);
    }
  }

  // ── Water: wash while she holds station (rotates cleanly with keel on broadside turns), turquoise turning foam,
  //    oil and flotsam trailing aft by damage tier, a spreading slick once dead
  if (!dead) {
    pushSprite(out, `wash_${(tick >> 1) % V8_CS2_WASH_FRAMES}`, 0, 0, 'under', optRot);
  } else if (age < 40) {
    pushSprite(out, `wash_${(tick >> 2) % V8_CS2_WASH_FRAMES}`, 0, 0, 'under', {
      alpha: 1 - age / 40,
      ...(isTurned ? { rotation: rotRad } : {}),
    });
  }

  if (!dead && isTurned) {
    // Foaming turquoise bow, stern, pontoon-bow and broadside keel-shear wakes rotating with the hull
    const spFrame = mod(Math.floor(t / 3), 4);
    const wakeAnchors: readonly (readonly [number, number, number])[] = [
      [0, -64, 1.35],
      [0, STERN_Y + 8, 1.25],
      [-PONTOON_X, PONTOON_BOW_Y - 8, 1.05],
      [PONTOON_X, PONTOON_BOW_Y - 8, 1.05],
    ];
    for (let i = 0; i < wakeAnchors.length; i++) {
      const [wx, wy, sc] = wakeAnchors[i]!;
      pushSprite(out, `splash_${mod(spFrame + i, 4)}`, rx(wx, wy), ry(wx, wy), 'under', {
        alpha: 0.56 + 0.32 * broadsideAmt,
        rotation: rotRad,
        scaleX: sc + 0.25 * broadsideAmt,
        scaleY: sc,
        tint: FOAM_TURQUOISE_TINT,
      });
    }
    if (broadsideAmt > 0.12) {
      const beamXs = [-68, -34, 0, 34, 68] as const;
      for (let i = 0; i < beamXs.length; i++) {
        const bxLocal = beamXs[i]!;
        const f = mod(spFrame + i, 4);
        // Windward & leeward broadside keel-shear foaming wakes
        pushSprite(out, `splash_${f}`, rx(bxLocal, 44), ry(bxLocal, 44), 'under', {
          alpha: 0.42 + 0.42 * broadsideAmt,
          rotation: rotRad,
          scaleX: 1.15,
          scaleY: 0.95,
          tint: FOAM_TURQUOISE_TINT,
        });
        pushSprite(out, `splash_${mod(f + 2, 4)}`, rx(bxLocal, -44), ry(bxLocal, -44), 'under', {
          alpha: 0.34 + 0.34 * broadsideAmt,
          rotation: rotRad,
          scaleX: 1.05,
          scaleY: 0.9,
          tint: FOAM_SEA_TINT,
        });
      }
      // Broadside sea-spray foam trail shearing across the water
      puffs(
        out,
        'smoke',
        6,
        rx(0, 48),
        ry(0, 48),
        t,
        3,
        6,
        131,
        'under',
        0.34 * broadsideAmt,
        -0.15,
        sinR >= 0 ? -0.32 : 0.32,
        FOAM_SEA_TINT,
      );
    }
  }

  if (tier >= 2 || dead) {
    const n = dead ? 6 : tier >= 3 ? 5 : 3;
    const spanX = 120 * Math.abs(cosR) + 86 * Math.abs(sinR);
    const startY = (STERN_Y - 8) * Math.abs(cosR) + 44 * Math.abs(sinR);
    for (let i = 0; i < n; i++) {
      const span = 200;
      const u = mod(t + i * (span / n) + i * 17, span);
      const ox = (h01(i * 7 + Math.floor((t + i * (span / n) + i * 17) / span) * 3) - 0.5) * spanX;
      const a = Math.min(1, (span - u) / 60) * (dead ? 0.9 : 0.8);
      const oy = startY + u;
      pushSprite(out, `oil_${i % 3}`, ox, oy, 'under', { alpha: a * 0.62 });
      pushSprite(out, `debris_${i & 3}`, ox + ((i & 1) ? 9 : -8), oy + 6, 'under', { alpha: a });
    }
  }
  if (dead) {
    const g = Math.min(1, age / 90);
    for (const [i, [x, y]] of ([[-60, -10], [50, 22], [-20, 40], [30, -40], [0, 70], [-84, 30], [80, -20]] as const).entries()) {
      if (g * 7 < i) continue;
      pushSprite(out, `oil_${i % 3}`, rx(x, y), ry(x, y), 'under', { alpha: 0.62 });
    }
  }

  // ── Deck life: secondary mounts traverse slowly over their beams (the sponson pair is knocked out at tier 3)
  if (!dead) {
    for (let i = 0; i < V8_CS2_SECONDARIES.length; i++) {
      const [x, y, side] = V8_CS2_SECONDARIES[i]!;
      const d = tier >= 3 && i < 2 ? (side < 0 ? 1 : 7) : sweepDir(t, i, side);
      pushSprite(out, `sec_d0${d}`, rx(x, y), ry(x, y), 'over', optRot);
    }
  }
  // progressive damage: smoke from tier-1 hits, soot pouring from tier-2 holes, open fires in tier-3 pits
  for (let i = 0; i < V8_CS2_DAMAGE_SPOTS.length; i++) {
    const [x, y, r, k] = V8_CS2_DAMAGE_SPOTS[i]!;
    if (k > tier) continue;
    const dx = rx(x, y);
    const dy = ry(x, y);
    // a few big flames, not a rash of them: only the largest tier-3 holes burn, the rest pour soot
    if (k === 3 && r >= 8) fire(out, dx, dy, t, i, x < 0);
    if (k >= 2) puffs(out, 'soot', 6, dx + 2, dy - 4, t, 2, 7, 20 + i, 'top', 0.8, 0.3, 0.16);
    else puffs(out, 'smoke', 6, dx, dy - 2, t, 2, 6, 40 + i, 'over', 0.55, 0.35, 0.12);
  }
  if (!dead) {
    const pulse = 0.5 + 0.5 * Math.sin((t * Math.PI) / 20);
    // Turrets: destroyed ones burn in their open pits; live ones flash broadside salvos when hull turns 90°
    for (let i = 0; i < TURRETS.length; i++) {
      const [id, x, y] = TURRETS[i]!;
      if (!s.partAlive(id)) {
        // Aft broadside batteries (`turret_rl`/`turret_rr`, i >= 2) are staged to Phase 2 (`activeFromPhase: 1`); never burn while dormant!
        if (i >= 2 && s.phaseIndex < 1) continue;
        const last = s.lastPartOffset?.(id);
        const px = last ? last[0] : rx(x, y);
        const py = last ? last[1] : ry(x, y);
        fire(out, px - 1, py + 1, t, 60 + i, false, 'top');
        puffs(out, 'bigsoot', 6, px + 3, py - 6, t, 2, 8, 70 + i, 'top', 0.9, 0.3, 0.18);
        continue;
      }
      if (isTurned && broadsideAmt > 0.25) {
        const info = s.partInfo?.(id);
        const tx = info ? info.dx : rx(x, y);
        const ty = info ? info.dy : ry(x, y);
        const muzzleCycle = mod(Math.floor(t) + i * 19, 76);
        if (muzzleCycle < 14) {
          const flashFade = 1 - muzzleCycle / 14;
          const outDirX = sinR >= 0 ? -1 : 1;
          const mx = tx + outDirX * 14;
          const my = ty + 8;
          pushSprite(out, 'glow_amber', mx, my, 'top', {
            alpha: (0.45 + 0.35 * flashFade) * broadsideAmt,
            additive: true,
            rotation: rotRad,
            scaleX: 1.15,
            scaleY: 1.15,
            tint: BROADSIDE_MUZZLE_TINT,
            flashPartId: id,
          });
          pushSprite(out, `spark_${mod(Math.floor(t / 2) + i, 3)}`, mx + outDirX * 4, my + 3, 'top', {
            alpha: flashFade * broadsideAmt,
            rotation: rotRad,
            tint: BROADSIDE_MUZZLE_TINT,
          });
          if (muzzleCycle < 6) {
            pushSprite(out, `fire_${(Math.floor(t / 2) + i) & 3}`, mx, my, 'top', {
              alpha: 0.85 * broadsideAmt,
              rotation: rotRad,
            });
          }
        }
      }
    }
    // missile batteries: hatch doors cycle open (noses up, a yellow warning lamp) while alive; gutted ones burn
    for (let i = 0; i < V8_CS2_BATTERIES.length; i++) {
      const [id, x, y] = V8_CS2_BATTERIES[i]!;
      if (!s.partAlive(id)) {
        // Stern catapults (`aa_l`/`aa_r`) are staged to Phase 3 (`activeFromPhase: 2`); never emit destroyed soot while dormant!
        if (s.phaseIndex < 2) continue;
        const last = s.lastPartOffset?.(id);
        const bx = last ? last[0] : rx(x, y);
        const by = last ? last[1] : ry(x, y);
        puffs(out, 'soot', 6, bx + 2, by - 5, t, 2, 7, 85 + i, 'top', 0.85, 0.3, 0.16);
        continue;
      }
      const info = s.partInfo?.(id);
      const bx = info ? info.dx : rx(x, y);
      const by = info ? info.dy : ry(x, y);
      const st = entering ? 0 : v8Cs2DoorState(t, i);
      if (st > 0) {
        const doorRot = sternDetached ? b1Rot : rotRad;
        pushSprite(out, `doors_${st}`, bx, by, 'top', {
          ...(doorRot !== 0 ? { rotation: doorRot } : {}),
          flashPartId: id,
        });
        if (st === 2) {
          const lx = bx + (sternDetached ? b1rx(i ? 11 : -11, -9) : rx(i ? 11 : -11, -9));
          const ly = by + (sternDetached ? b1ry(i ? 11 : -11, -9) : ry(i ? 11 : -11, -9));
          lamp(out, 'red', lx, ly, (t % 12) < 6, 1.2);
        }
      }
    }
    // the sealed reactor glows through its slits until the armour group is gone (and pulses hotter when broadside exposes magazine)
    let armour = false;
    for (const [id] of [...TURRETS, ...V8_CS2_BATTERIES]) if (s.partAlive(id)) armour = true;
    if (armour || broadsideAmt > 0.25) {
      pushSprite(out, 'glow_core', 0, 0, 'top', {
        alpha: (armour ? 0.1 + 0.12 * pulse : 0) + 0.24 * broadsideAmt * (0.65 + 0.35 * pulse),
        additive: true,
        ...(isTurned ? { rotation: rotRad } : {}),
      });
    }
  }

  // ── High machinery: mast radar, uptake smoke (grey idle, black and heavy with damage)
  if (!dead) {
    pushSprite(out, `radar_${(tick >> 2) & 7}`, rx(V8_CS2_RADAR[0], V8_CS2_RADAR[1]), ry(V8_CS2_RADAR[0], V8_CS2_RADAR[1]), 'top', optRot);
    const heavy = tier >= 2;
    for (let i = 0; i < V8_CS2_STACKS.length; i++) {
      const [x, y] = V8_CS2_STACKS[i]!;
      puffs(
        out,
        heavy ? 'bigsoot' : 'smoke',
        6,
        rx(x, y),
        ry(x, y) - 3,
        t,
        heavy ? 3 : 2,
        heavy ? 8 : 9,
        1 + i,
        'top',
        heavy ? 0.85 : 0.6,
        -0.2,
        0.2,
      );
    }
  }

  // ── Lamps: red masthead beacon; port red / starboard green running lights on the pontoon bows; during the
  //    entrance the pontoon lamps flash white (she signals as she bears down on the player)
  if (!dead) {
    lamp(out, 'red', rx(V8_CS2_RADAR[0], V8_CS2_RADAR[1] - 6), ry(V8_CS2_RADAR[0], V8_CS2_RADAR[1] - 6), (t % 60) < 14);
    const portX = rx(-PONTOON_X, PONTOON_BOW_Y);
    const portY = ry(-PONTOON_X, PONTOON_BOW_Y);
    const stbdX = rx(PONTOON_X, PONTOON_BOW_Y);
    const stbdY = ry(PONTOON_X, PONTOON_BOW_Y);
    if (entering) {
      const fast = (t % 10) < 5;
      lamp(out, 'white', portX, portY, fast, 1.6);
      lamp(out, 'white', stbdX, stbdY, !fast, 1.6);
    } else {
      lamp(out, 'red', portX, portY, (t % 90) < 60, 0.8);
      lamp(out, 'green', stbdX, stbdY, ((t + 45) % 90) < 60, 0.8);
    }
    lamp(out, 'white', rx(0, STERN_Y - 1), ry(0, STERN_Y - 1), (t + 15) % 90 < 50, 0.7);
  }
  // tier 3: she is flooding by the stern quarter; water slops over the after deck
  if (!dead && tier >= 3) {
    const cyc = Math.floor(t / 9);
    if (h01(cyc * 3 + 5) < 0.55) {
      const lx = -56 + h01(cyc) * 60;
      const ly = 44 + h01(cyc * 7) * 6;
      pushSprite(out, `splash_${mod(Math.floor(t / 3), 4)}`, rx(lx, ly), ry(lx, ly), 'over', {
        alpha: 0.85,
        ...(isTurned ? { rotation: rotRad } : {}),
      });
    }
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
        const dx = rx(x, y);
        const dy = ry(x, y);
        fire(out, dx, dy, t, 90 + i, i % 2 === 0, 'top');
        if (i % 2 === 0) puffs(out, 'bigsoot', 6, dx + 4, dy - 10, t, 2, 7, 100 + i, 'top', 0.9 * fade, 0.3, 0.2);
      }
      const cyc = Math.floor(t / 6);
      if (h01(cyc) < 0.6) {
        const k = mod(Math.floor(t / 3), 4);
        pushSprite(out, `splash_${k}`, (h01(cyc * 3) - 0.5) * 220, (h01(cyc * 5) - 0.5) * 120, 'under', { alpha: fade });
      }
      if (h01(cyc + 77) < 0.5) {
        pushSprite(out, `spark_${mod(Math.floor(t / 3), 3)}`, (h01(cyc * 9) - 0.5) * 140, (h01(cyc * 11) - 0.5) * 80, 'top', {
          alpha: fade,
        });
      }
    }
  }
}

// ── Spec builder: v0.8 sea-fortress data ───────────────────────────────────────────────────────────────────────────

export function withCoreS2V8(base: BossVisualSpec): BossVisualSpec {
  return {
    bossId: base.bossId,
    sectorId: base.sectorId,
    layer: base.layer,
    hullSpriteId: base.hullSpriteId,
    hullOffsetX: base.hullOffsetX,
    hullOffsetY: base.hullOffsetY,
    splitHulkSpriteId: base.splitHulkSpriteId,
    animatedLayers: V8_ANIMATED,
    scarLayers: V8_SCARS,
    cores: v8Cores(base.cores),
    parts: v8Parts(base.parts),
    shadowParts: V8_SHADOWS,
    trackRuts: base.trackRuts,
    arcSocketOffsets: base.arcSocketOffsets,
    chainBlastPoints: V8_BLASTS,
    overlay: v8CoreS2Overlay,
    hulkWhole: true,
  };
}
