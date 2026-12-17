// v0.8 (wave 4 k1) rig for the Core Sector 1 boss `boss_s1_colossus` (assets/sprites/core-s1-boss,
// tools/spritegen/buildCoreS1Boss.ts): a land battleship on four track units — a ship-shaped armoured hull in dark
// gunmetal with a red-oxide superstructure, bright plate bevels and hazard markings, four corner turrets (low
// triple-gun front pair, superfiring howitzer rear pair) round a raised armoured core housing, a stern engine block
// with two stacks, an offset bridge tower and an AA platform. The visual reaches far beyond the collision parts; every
// sim part stays exactly where the sim puts it.
//
// The Core bosses keep their legacy data in the main `BossVisualSpec` table (src/render/bossVisuals.ts).
// `withCoreS1V8` wraps that legacy spec: with the flag off every field is the legacy value (byte-identical); with the
// flag on the layered fields switch to this rig's data and the render-only overlay below. Legacy sprite ids keep
// resolving through the pack's `replaces` / `dirSets`, so most v8 entries only move offsets.
//
// Overlay (pure function of the frame's boss state): ground shadow that leads the hull in during the entrance, track
// dust, stack exhaust (black and heavy in the charge phase), the traversing AA mount, lamps (mast beacon, bow
// blinkers, headlights on entry, alarm beacons once the armour is broken), smoke / soot / fires by damage tier,
// burning barbettes, and the defeat sequence (fires, sparks, debris, scorch under the hulk).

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

/** v0.8 pack sprite ids (assets/sprites/core-s1-boss) are outside the legacy `SpriteId` union. */
const sid = (id: string): SpriteId => id as SpriteId;

// ── Rig geometry (mirrors tools/spritegen/units/bossS1/*.ts; tests pin them) ────────────────────────────────────────

/** Track unit centres (screen px from the boss origin). */
export const V8_S1_TRACKS: readonly (readonly [number, number])[] = [[-92, 54], [92, 54], [-92, -40], [92, -40]];
export const V8_S1_TRACK_L = 56;
/** Ground shadow offset (screen px, lower-right). */
export const V8_S1_GROUND_SHADOW = [9, 11] as const;
/** Damage spots [x, y, radius, tier] — identical to `DAMAGE_SPOTS` in tools/spritegen/units/bossS1/damage.ts. */
export const V8_S1_DAMAGE_SPOTS: readonly (readonly [number, number, number, 1 | 2 | 3])[] = [
  [-52, 34, 6, 1], [50, -24, 5, 1], [-26, -52, 5, 1],
  [38, 44, 7, 2], [-62, -30, 6, 2], [8, -58, 6, 2], [-30, 56, 6, 2],
  [56, 18, 8, 3], [-44, 2, 7, 3], [30, -44, 7, 3], [-6, 70, 6, 3], [-66, 46, 6, 3],
];
/** Render-only machinery — identical to `MACHINE` in tools/spritegen/units/bossS1/hull.ts. */
export const V8_S1_MACHINE = {
  stacks: [[-20, -64], [20, -64]],
  aa: [-48, -46],
  mast: [53, -51],
  headlights: [[-46, 63], [46, 63]],
  blinkers: [[-40, 84], [40, 84]],
  alarms: [[-42, -34], [42, 28]],
} as const;
export const V8_S1_TURRETS = [
  'boss_s1_colossus_turret_fl', 'boss_s1_colossus_turret_fr', 'boss_s1_colossus_turret_rl', 'boss_s1_colossus_turret_rr',
] as const;
const TURRET_XY: readonly (readonly [number, number])[] = [[-24, 14], [23, 14], [-24, -16], [23, -16]];
/** Defeat-sequence age at which the hulk replaces the hull. */
const HULK_AGE = 82;
/** Ticks per tread frame shift (`tickShift` 1 = 2 ticks per frame). */
export const V8_S1_TREAD_SHIFT = 1;

const TREADS: readonly SpriteId[] = ['boss_s1_treads_0', 'boss_s1_treads_1', 'boss_s1_treads_2', 'boss_s1_treads_3'];
const V8_ANIMATED: readonly BossAnimatedLayerSpec[] = V8_S1_TRACKS.map(([x, y]) => ({
  frames: TREADS, offsetX: x, offsetY: y, mirrorX: false, tickShift: V8_S1_TREAD_SHIFT, placement: 'under_hull' as const,
}));
const V8_SCARS: readonly BossScarLayerSpec[] = [
  { tierSprites: ['boss_s1_hull_scar_1', 'boss_s1_hull_scar_2', 'boss_s1_hull_scar_3'], offsetX: 0, offsetY: 0, mirrorX: false },
];
const V8_SHADOWS: readonly BossShadowPartSpec[] = [];
const V8_RUTS: readonly BossTrackRutSpec[] = [
  { offsetX: -92, startOffsetY: 82, widthPx: 24, maxLengthPx: 200 },
  { offsetX: 92, startOffsetY: 82, widthPx: 24, maxLengthPx: 200 },
];
const V8_ARCS: readonly (readonly [number, number])[] = [...TURRET_XY, [0, 0], [-60, -8], [60, -8]];
const V8_BLASTS = makeChainBlastPoints(88, 76);

function v8Cores(legacy: readonly BossCoreVisualSpec[]): readonly BossCoreVisualSpec[] {
  return legacy.map((c) => ({
    ...c,
    ...(c.shutter ? { shutter: { ...c.shutter, pocketHalfWPx: 12, maxVisibleH2x: 44, retractFactor: 0.88 } } : {}),
    coreLightRadius2x: 120,
    coreLightIntensity: 0.5,
  }));
}
function v8Parts(legacy: readonly BossPartVisualSpec[]): readonly BossPartVisualSpec[] {
  return legacy.map((p) => ({ ...p, aimsAtPlayer: true }));
}

// ── Overlay (pure stateless function of the frame's boss state; zero module-level mutable state) ──────────────────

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
    id: sid(id),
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

/** Puff column: `n` puffs cycling through 6 frames of `ticksPer` ticks, rising (-y) and drifting right. */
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
  tint = 0xffffff,
): void {
  const frames = 6;
  const life = frames * ticksPer;
  for (let i = 0; i < n; i++) {
    const age = mod(time + (i * life) / n + seed * 7, life);
    const k = Math.min(frames - 1, Math.floor(age / ticksPer));
    const j = h01(seed * 31 + i + Math.floor((time + (i * life) / n + seed * 7) / life) * 13);
    pushSprite(out, `${prefix}_${k}`, x + age * drift + (j - 0.5) * 4, y - age * rise, layer, {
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
  layer: BossOverlayLayer = 'top',
): void {
  const k = (Math.floor(time / 3) + seed) & 3;
  pushSprite(out, 'v8b_s1_glow_amber', x, y - 4, layer, {
    alpha: (big ? 0.5 : 0.34) + 0.12 * h01(Math.floor(time / 3) * 7 + seed),
    additive: true,
  });
  pushSprite(out, `v8b_s1_${big ? 'bigfire' : 'fire'}_${k}`, x, y, layer);
}

function lamp(
  out: BossOverlaySprite[],
  id: 'red' | 'white' | 'amber',
  x: number,
  y: number,
  on: boolean,
  glow = 1,
): void {
  if (!on) {
    pushSprite(out, 'v8b_s1_lamp_off', x, y, 'top');
    return;
  }
  pushSprite(out, `v8b_s1_lamp_${id}_on`, x, y, 'top');
  pushSprite(
    out,
    id === 'red' ? 'v8b_s1_glow_red' : id === 'amber' ? 'v8b_s1_glow_amber' : 'v8b_s1_glow_lamp',
    x,
    y,
    'top',
    { alpha: (id === 'amber' ? 0.22 : 0.4) * glow, additive: true },
  );
}

/** AA mount direction (16 frames): a slow scan across the northern sky arc, with pauses. */
function aaDir(t: number): number {
  const a = Math.sin(t / 170) + 0.35 * Math.sin(t / 53);
  return mod(Math.round(a * 3.2), 16);
}

const FRONT_PLOWS: readonly (readonly [string, number, number, -1 | 1])[] = [
  ['boss_s1_colossus_turret_fl', -24, 14, -1],
  ['boss_s1_colossus_turret_fr', 23, 14, 1],
];

const BRASS_PLOW_TINT = 0xffd27d;
const STEEL_RAM_TINT = 0xd6e6f2;
const TOW_LINK_TINT = 0xe8c47a;
/**
 * W2A plow mount (px below the live plow part): the blade hangs just south of the turret body so the gun barrels
 * cross over it and it stays visible (brass dozer, steel ram).
 */
const PLOW_DY: readonly [number, number] = [14, 30];

export function v8S1Overlay(s: Readonly<BossOverlayState>, out: BossOverlaySprite[]): void {
  const t = s.time;
  const tick = s.tick;
  const dead = s.wreckAge >= 0;
  const age = dead ? s.wreckAge : 0;
  const hulk = dead && age >= HULK_AGE;
  const tier = dead ? 3 : s.scarTier;
  const entering = !dead && s.entryTicksLeft > 0;
  const charge = !dead && s.phaseIndex >= 2;
  const pulse = 0.5 + 0.5 * Math.sin((t * Math.PI) / 16);
  let turretsUp = 0;
  if (!dead) for (let i = 0; i < V8_S1_TURRETS.length; i++) if (s.partAlive(V8_S1_TURRETS[i]!)) turretsUp++;

  // ── Ground shadow: hard, offset lower-right beyond the tracks; it arrives first during the entrance (leading the
  //    hull down the road) and settles under the machine.
  if (!hulk) {
    const lead = entering ? Math.min(34, Math.round(s.entryTicksLeft * 0.3)) : 0;
    pushSprite(out, 'v8b_s1_shadow', V8_S1_GROUND_SHADOW[0], V8_S1_GROUND_SHADOW[1] + lead, 'shadow', {
      alpha: entering ? 0.92 : 0.85,
    });
  }

  // ── Track dust kicked up off the south ends of the four units (thick on the entrance and in the charge phase)
  if (!dead) {
    const heavy = entering || charge;
    for (let i = 0; i < V8_S1_TRACKS.length; i++) {
      const [x, y] = V8_S1_TRACKS[i]!;
      if (!heavy && i >= 2) continue; // only the leading units throw dust while cruising
      puffs(
        out,
        'v8b_s1_dust',
        x + (i & 1 ? 3 : -3),
        y + V8_S1_TRACK_L / 2 + 2,
        t,
        heavy ? 3 : 2,
        heavy ? 5 : 7,
        3 + i,
        'under',
        heavy ? 0.55 : 0.3,
        -0.5,
        i & 1 ? 0.14 : -0.14,
      );
    }
  } else if (age < 70) {
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + 0.4;
      pushSprite(
        out,
        `v8b_s1_bigdust_${mod(Math.floor(age / 10) + i, 6)}`,
        Math.cos(a) * (96 + age * 0.4),
        Math.sin(a) * (80 + age * 0.3),
        'under',
        { alpha: 0.6 * (1 - age / 70) },
      );
    }
  }
  if (hulk) {
    pushSprite(out, 'v8b_s1_scorch_1', -36, 24, 'under', { alpha: 0.85 });
    pushSprite(out, 'v8b_s1_scorch_0', 44, -24, 'under', { alpha: 0.85 });
  }

  // ── Boss Rig v2 — Body 1: Peeking / Detaching Rear Ammo Tender
  if (!dead) {
    const body1 = s.bodyPose?.(1);
    if (body1 !== null && body1 !== undefined) {
      const [b1x, b1y, b1Ang1024] = body1;
      if (Math.abs(b1x) > 2 || Math.abs(b1y) > 2) {
        const dist = Math.hypot(b1x, b1y);
        const normAng = mod(b1Ang1024, 1024);
        const b1Rot = (normAng / 1024) * Math.PI * 2;
        const detached = s.phaseIndex >= 1 || dist > 64 || normAng !== 0 || (charge && dist > 38);
        const tenderFlashPart = s.partAlive('boss_s1_colossus_turret_rl')
          ? 'boss_s1_colossus_turret_rl'
          : s.partAlive('boss_s1_colossus_turret_rr')
            ? 'boss_s1_colossus_turret_rr'
            : undefined;

        // W2A Boss Rig v2: bespoke native-1× ammo tender hull (art faces east = heading 0, rotated to the body heading)
        // riding under the tractor and peeking past its skirts, with its ground shadow and, once both tender parts are
        // down, its wreck.
        const cosB = Math.cos(b1Rot);
        const sinB = Math.sin(b1Rot);
        const tenderWrecked =
          s.phaseIndex >= 1 &&
          !s.partAlive('boss_s1_colossus_turret_rl') &&
          !s.partAlive('boss_s1_colossus_turret_rr');
        const tenderId = tenderWrecked ? 'v8b_s1_tender_wreck' : 'v8b_s1_tender';
        pushSprite(out, tenderId, b1x + 5, b1y + 7, 'shadow', { alpha: detached ? 0.68 : 0.52, rotation: b1Rot });
        pushSprite(out, tenderId, b1x, b1y, 'under', {
          rotation: b1Rot,
          ...(tenderFlashPart ? { flashPartId: tenderFlashPart } : {}),
        });
        if (tenderWrecked) {
          fire(out, b1x - cosB * 10, b1y - sinB * 10, t, 41, false, 'under');
          puffs(out, 'v8b_s1_bigsoot', b1x + cosB * 6, b1y + sinB * 6 - 6, t, 3, 7, 43, 'top', 0.7, 0.4, 0.12);
        }

        if (!detached) {
          // Coupled ammo tender: taut armored tow-cable & feed-belt spark glow from Body 0 stern to Body 1
          const hitchX = Math.max(-24, Math.min(24, b1x * 0.25));
          const hitchY = -44;
          const cdx = b1x - hitchX;
          const cdy = b1y - hitchY;
          const cableRot = Math.atan2(cdy, cdx);
          const links = 5;
          for (let i = 1; i <= links; i++) {
            const u = i / (links + 1);
            const lx = hitchX + cdx * u;
            const ly = hitchY + cdy * u;
            pushSprite(out, `v8b_s1_debris_${i & 1}`, lx, ly, 'under', {
              alpha: 0.92,
              rotation: cableRot,
              tint: TOW_LINK_TINT,
            });
            pushSprite(out, 'v8b_s1_glow_amber', lx, ly, 'over', {
              alpha: 0.1 + 0.1 * (0.5 + 0.5 * Math.sin(t * 0.22 + i * 1.1)),
              additive: true,
            });
          }
          // Travelling feed-spark pulsing along the tow cable from tender to crawler
          const sparkU = 1 - mod(t * 0.032, 1);
          pushSprite(out, `v8b_s1_spark_${mod(Math.floor(t / 3), 3)}`, hitchX + cdx * sparkU, hitchY + cdy * sparkU, 'top', {
            alpha: 0.88,
            tint: BRASS_PLOW_TINT,
          });
          // Soft amber ammo-hopper peeking glow & side dust
          pushSprite(out, 'v8b_s1_glow_amber', b1x, b1y, 'top', {
            alpha: 0.28 + 0.16 * pulse,
            additive: true,
          });
          puffs(out, 'v8b_s1_dust', b1x, b1y + 14, t, 2, 7, 141, 'under', 0.36, -0.35, b1x >= 0 ? 0.14 : -0.14);
          lamp(out, 'amber', b1x, b1y - 10, t % 24 < 12, 1.25);
        } else {
          // Detached ammo tender: twin rear stack flares, heavy tread dust & bright ammo-hopper glow at (b1x, b1y)
          const exFrame = mod(tick >> 1, 3);
          const rearX = b1x - cosB * 26;
          const rearY = b1y - sinB * 26;
          pushSprite(out, `v8b_s1_exhaust_${exFrame}`, rearX + sinB * 8, rearY - cosB * 8, 'under', { alpha: 0.94 });
          pushSprite(out, `v8b_s1_exhaust_${mod(exFrame + 1, 3)}`, rearX - sinB * 8, rearY + cosB * 8, 'under', { alpha: 0.94 });
          puffs(out, 'v8b_s1_dust', b1x - 10, b1y + 16, t, 3, 5, 151, 'under', 0.58, -0.45, -0.16);
          puffs(out, 'v8b_s1_dust', b1x + 10, b1y + 16, t, 3, 5, 152, 'under', 0.58, -0.45, 0.16);
          pushSprite(out, `v8b_s1_bigdust_${mod(Math.floor(t / 6), 6)}`, rearX, rearY + 6, 'under', { alpha: 0.4 });
          // Snapped-hitch spark bursts on Body 0 stern & Body 1 nose
          const cyc = Math.floor(t / 4);
          if (h01(cyc + 17) < 0.72) {
            pushSprite(out, `v8b_s1_spark_${mod(cyc, 3)}`, 0, -52, 'over', { alpha: 0.82, tint: BRASS_PLOW_TINT });
          }
          if (h01(cyc + 29) < 0.78) {
            pushSprite(out, `v8b_s1_spark_${mod(cyc + 1, 3)}`, b1x + cosB * 31, b1y + sinB * 31, 'top', {
              alpha: 0.88,
              tint: BRASS_PLOW_TINT,
            });
          }
          // Bright ammo-hopper furnace glow & high-tempo beacon
          pushSprite(out, 'v8b_s1_glow_core', b1x, b1y, 'top', {
            alpha: 0.34 + 0.24 * pulse,
            additive: true,
          });
          pushSprite(out, 'v8b_s1_glow_amber', b1x, b1y, 'top', {
            alpha: 0.38 + 0.18 * pulse,
            additive: true,
          });
          lamp(out, 'red', b1x, b1y - 11, t % 12 < 6, 1.5);
        }
      }
    }

    // ── Boss Rig v2 — Asymmetric Shot-Blocking Siege Plows (FL brass dozer vs FR spiked steel ram)
    for (let i = 0; i < FRONT_PLOWS.length; i++) {
      const [partId, defX, defY, side] = FRONT_PLOWS[i]!;
      const plowId = side < 0 ? 'v8b_s1_plow_brass' : 'v8b_s1_plow_ram';
      const plowDy = PLOW_DY[side < 0 ? 0 : 1];
      if (!s.partAlive(partId)) {
        // W2A: the plow's bespoke wreck stays bolted where the rail last held it (the turret wreck draws on top).
        const last = s.lastPartOffset?.(partId);
        const [wx, wy] = last ?? [defX, defY];
        pushSprite(out, `${plowId}_wreck`, wx, wy + plowDy, 'over');
        puffs(out, 'v8b_s1_soot', wx + side * 6, wy + plowDy + 4, t, 2, 7, 180 + i, 'over', 0.55, 0.4, side * 0.1);
        continue;
      }
      const info = s.partInfo?.(partId);
      const px = info ? info.dx : defX;
      const py = info ? info.dy : defY;
      const hpFrac = info ? info.hpFrac : 1;
      const moved = info !== null && info !== undefined && Math.hypot(px - defX, py - defY) > 2;
      const advancing = moved || charge || entering;
      const cyc = Math.floor(t / 4);

      // W2A Boss Rig v2: bespoke native-1× plow (blade faces south, never rotated or scaled) riding the live rail
      // offset under the turret mount; it flashes with its part.
      pushSprite(out, plowId, px, py + plowDy, 'over', { flashPartId: partId });
      const bladeY = py + plowDy;

      if (side < 0) {
        // Left wide brass dozer plow: dual warm-brass edge reinforcement lamps + grinding sparks
        pushSprite(out, 'v8b_s1_glow_amber', px, bladeY + 8, 'top', {
          alpha: (advancing ? 0.22 : 0.12) + 0.08 * pulse,
          additive: true,
          tint: BRASS_PLOW_TINT,
        });
        pushSprite(out, 'v8b_s1_lamp_amber_on', px - 19, bladeY + 2, 'top', { alpha: 0.92 });
        pushSprite(out, 'v8b_s1_lamp_amber_on', px + 18, bladeY + 2, 'top', { alpha: 0.92 });
        if (h01(cyc * 5 + 11) < (advancing ? 0.78 : 0.42)) {
          pushSprite(
            out,
            `v8b_s1_spark_${mod(cyc, 3)}`,
            px + (h01(cyc * 13 + 3) - 0.5) * 24,
            bladeY + 14,
            'top',
            { alpha: advancing ? 0.92 : 0.7, tint: BRASS_PLOW_TINT, flashPartId: partId },
          );
        }
      } else {
        // Right spiked steel ram plow: piercing steel spearhead glint + twin flank bevel sparks
        pushSprite(out, 'v8b_s1_glow_head', px, bladeY + 15, 'top', {
          alpha: (advancing ? 0.36 : 0.22) + 0.1 * pulse,
          additive: true,
          tint: STEEL_RAM_TINT,
        });
        pushSprite(out, 'v8b_s1_lamp_white_on', px, bladeY + 15, 'top', { alpha: 0.95, tint: STEEL_RAM_TINT });
        if (h01(cyc * 7 + 19) < (advancing ? 0.82 : 0.46)) {
          pushSprite(
            out,
            `v8b_s1_spark_${mod(cyc + 1, 3)}`,
            px + (h01(cyc * 17 + 7) - 0.5) * 16,
            bladeY + 17,
            'top',
            { alpha: advancing ? 0.94 : 0.74, tint: STEEL_RAM_TINT, flashPartId: partId },
          );
        }
      }

      // Forward-advancing plow earth-gouge trail (dust, ground-scrape sparks & debris)
      if (advancing) {
        puffs(out, 'v8b_s1_dust', px, bladeY + 16, t, 2, 5, 160 + i, 'under', 0.48, -0.55, side * 0.22);
        if (h01(cyc * 3 + i + 41) < 0.65) {
          pushSprite(out, `v8b_s1_debris_${mod(cyc + i, 4)}`, px + side * 8, bladeY + 16, 'under', {
            alpha: 0.78,
            tint: side < 0 ? BRASS_PLOW_TINT : STEEL_RAM_TINT,
          });
        }
        if (charge) {
          pushSprite(out, 'v8b_s1_scorch_0', px, bladeY + 18, 'under', { alpha: 0.24 });
        }
      }

      // Strained armor feedback when a shot-blocking plow drops below 50% HP
      if (hpFrac < 0.5) {
        puffs(out, 'v8b_s1_smoke', px, py, t, 2, 6, 170 + i, 'over', 0.6, 0.35, side * 0.14);
        if (h01(cyc * 9 + i + 5) < 0.75) {
          pushSprite(out, `v8b_s1_spark_${mod(cyc + 2, 3)}`, px, py + 4, 'top', {
            alpha: 0.9,
            tint: BRASS_PLOW_TINT,
          });
        }
      }
    }
  }

  if (!dead) {
    // ── Stack exhaust: grey smoke cruising, black and heavy (with flame flicker) in the charge phase
    for (let i = 0; i < V8_S1_MACHINE.stacks.length; i++) {
      const [x, y] = V8_S1_MACHINE.stacks[i]!;
      if (charge || entering) pushSprite(out, `v8b_s1_exhaust_${mod((tick >> 1) + i, 3)}`, x, y + 1, 'over', { alpha: 0.9 });
      puffs(
        out,
        charge || tier >= 2 ? 'v8b_s1_bigsoot' : 'v8b_s1_soot',
        x + 1,
        y - 4,
        t,
        charge ? 4 : 3,
        charge ? 5 : 7,
        11 + i,
        'over',
        0.85,
        0.42,
        0.22,
      );
    }
    // ── AA mount scans the sky (knocked out at tier 3: stuck, smoking)
    const [ax, ay] = V8_S1_MACHINE.aa;
    pushSprite(out, `v8b_s1_aa_d${String(tier >= 3 ? 6 : aaDir(t)).padStart(2, '0')}`, ax, ay, 'over');
    if (tier >= 3) puffs(out, 'v8b_s1_soot', ax + 2, ay - 4, t, 2, 7, 31, 'top', 0.8, 0.3, 0.16);
  }

  // ── Progressive damage: smoulder (tier 1), soot (tier 2), open fires (tier 3); destroyed turrets burn in their
  //    barbettes; the sealed core breathes amber through its seams while any turret stands
  if (!dead) {
    for (let i = 0; i < V8_S1_DAMAGE_SPOTS.length; i++) {
      const [x, y, r, k] = V8_S1_DAMAGE_SPOTS[i]!;
      if (k > tier) continue;
      if (k === 3) fire(out, x, y, t, i, r >= 7);
      if (k >= 2) puffs(out, 'v8b_s1_soot', x + 2, y - 4, t, 2, 7, 20 + i, 'top', 0.8, 0.3, 0.16);
      else puffs(out, 'v8b_s1_smoke', x, y - 2, t, 2, 6, 40 + i, 'over', 0.55, 0.35, 0.12);
    }
    for (let i = 0; i < V8_S1_TURRETS.length; i++) {
      // Rear ammo tender parts (`turret_rl`/`turret_rr`, i >= 2) are staged to Phase 2 (`activeFromPhase: 1`); never burn while dormant!
      if (i >= 2 && s.phaseIndex < 1) continue;
      const partId = V8_S1_TURRETS[i]!;
      if (s.partAlive(partId)) continue;
      const last = s.lastPartOffset?.(partId);
      const [x, y] = last ?? TURRET_XY[i]!;
      // two barbettes burn, the other two smoke (the wreck sprites already glow in their pits)
      if (i === 0 || i === 3) fire(out, x - 1, y + 1, t, 60 + i, i === 3);
      puffs(out, i === 0 || i === 3 ? 'v8b_s1_bigsoot' : 'v8b_s1_soot', x + 3, y - 8, t, 2, 7, 70 + i, 'top', 0.85, 0.32, 0.18);
    }
    if (turretsUp > 0) {
      pushSprite(out, 'v8b_s1_glow_core', 0, 0, 'top', {
        alpha: 0.08 + 0.1 * (0.5 + 0.5 * Math.sin((t * Math.PI) / 22)),
        additive: true,
      });
    }
  }

  // ── Lamps: red mast beacon, amber bow blinkers (fast on the entrance and the charge), headlights on the entrance,
  //    red alarm beacons once every turret is down (the core is exposed)
  if (!dead) {
    const [mx, my] = V8_S1_MACHINE.mast;
    lamp(out, 'red', mx, my, t % 60 < 14);
    const fast = entering || charge;
    const blink = fast ? t % 12 < 6 : t % 44 < 8;
    lamp(out, 'amber', V8_S1_MACHINE.blinkers[0][0], V8_S1_MACHINE.blinkers[0][1], blink, fast ? 1.5 : 1);
    lamp(out, 'amber', V8_S1_MACHINE.blinkers[1][0], V8_S1_MACHINE.blinkers[1][1], fast ? !blink : (t + 22) % 44 < 8, fast ? 1.5 : 1);
    if (entering) {
      for (const [x, y] of V8_S1_MACHINE.headlights) {
        pushSprite(out, 'v8b_s1_lamp_white_on', x, y, 'top');
        pushSprite(out, 'v8b_s1_glow_head', x, y + 3, 'top', { alpha: 0.45, additive: true });
      }
    }
    if (turretsUp === 0) {
      for (let i = 0; i < V8_S1_MACHINE.alarms.length; i++) {
        const [x, y] = V8_S1_MACHINE.alarms[i]!;
        lamp(out, 'red', x, y, (t + i * 10) % 20 < 10, 1.4);
      }
    }
  }

  // ── Defeat: fires all over the hull, sparks and debris; the hulk keeps burning in the crack and the barbettes
  if (dead) {
    const fade = age < HULK_AGE ? 1 : Math.max(0, 1 - (age - HULK_AGE) / 70);
    if (fade > 0) {
      const spots: readonly (readonly [number, number])[] = !hulk
        ? [[-24, 14], [23, -16], [0, -2], [-50, 30], [50, 40], [-20, -60], [56, -20]]
        : [[-6, 12], [28, 2], [-40, 26], [44, -16], [-24, -18], [0, -60]];
      for (let i = 0; i < spots.length; i++) {
        const [x, y] = spots[i]!;
        fire(out, x, y, t, 90 + i, i % 2 === 0);
        if (i % 2 === 0) puffs(out, 'v8b_s1_bigsoot', x + 4, y - 10, t, 2, 7, 100 + i, 'top', 0.9 * fade, 0.3, 0.2);
      }
      const cyc = Math.floor(t / 6);
      if (h01(cyc + 77) < 0.55) {
        pushSprite(out, `v8b_s1_spark_${mod(Math.floor(t / 3), 3)}`, (h01(cyc * 9) - 0.5) * 160, (h01(cyc * 11) - 0.5) * 130, 'top', {
          alpha: fade,
        });
      }
      if (h01(cyc + 31) < 0.4) {
        pushSprite(out, `v8b_s1_debris_${mod(cyc, 4)}`, (h01(cyc * 3) - 0.5) * 220, (h01(cyc * 5) - 0.5) * 180, 'under', {
          alpha: fade,
        });
      }
    }
  }
}

// ── Spec builder: v0.8 land-battleship data ────────────────────────────────────────────────────────────────────────

export function withCoreS1V8(base: BossVisualSpec): BossVisualSpec {
  const cores = v8Cores(base.cores);
  const parts = v8Parts(base.parts);
  const lunge = { ...base.lungeExhaust!, nozzleOffsets: V8_S1_MACHINE.stacks.map(([x, y]) => [x, y - 6] as const) };
  return {
    ...base,
    animatedLayers: V8_ANIMATED,
    scarLayers: V8_SCARS,
    cores,
    parts,
    shadowParts: V8_SHADOWS,
    trackRuts: V8_RUTS,
    arcSocketOffsets: V8_ARCS,
    chainBlastPoints: V8_BLASTS,
    lungeExhaust: lunge,
    overlay: v8S1Overlay,
    hulkWhole: true,
  };
}
