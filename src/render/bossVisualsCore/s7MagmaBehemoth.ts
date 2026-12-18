import type {
  BossOverlayLayer,
  BossOverlaySprite,
  BossOverlayState,
  BossPartVisualSpec,
  BossVisualSpec,
} from '../bossVisuals';
import type { SpriteId } from '../sprites/proceduralBakery';

const sid = (id: string): SpriteId => id as SpriteId;
const ID = 'boss_s7_magma_behemoth';
const CORE_ID = `${ID}_core`;
const HULK_AGE = 82;

/** Locked Obsidian Ouroboros articulated vertebra part IDs (front-to-back, `chain_follow`). */
export const S7_WYRM_SEGMENTS = [
  'boss_s7_wyrm_seg_0',
  'boss_s7_wyrm_seg_1',
  'boss_s7_wyrm_seg_2',
  'boss_s7_wyrm_seg_3',
  'boss_s7_wyrm_seg_4',
  'boss_s7_wyrm_seg_5',
  'boss_s7_wyrm_seg_6',
  'boss_s7_wyrm_seg_7',
] as const;

/** Locked Obsidian Ouroboros volcanic mortar tail stinger part ID. */
export const S7_WYRM_STINGER = 'boss_s7_wyrm_stinger';

/** Nominal `chain_follow` link spacing in logical pixels when live poses are absent. */
const SEG_SPACING_PX = 22;

/** Surgical head scar anchor coordinates `[x, y, radius, tier]` aligned to `v8b_s7_wyrm_head_dmg_1..3`. */
export const S7_WYRM_HEAD_SCARS: readonly (readonly [number, number, number, 1 | 2 | 3])[] = [
  [8, -22, 5, 1],
  [-6, -28, 4, 1],
  [-20, -10, 6, 2],
  [20, -6, 6, 2],
  [0, 14, 7, 3],
  [-16, 16, 6, 3],
  [18, 12, 6, 3],
];

/** Drill-head brow sensor lamp sockets `[x, y]`. */
const HEAD_LAMPS: readonly (readonly [number, number])[] = [
  [-18, -20],
  [18, -20],
];

// ── Retained legacy geometry constants (imported by `tools/spritegen/units/bossS7/behemoth.ts` & art-bible tests) ──

/** Legacy damage spots retained for backwards-compatible spritegen imports. */
export const S7_DAMAGE = [
  [-24, -44, 6, 1, 'crater', -0.4],
  [66, 30, 6, 1, 'streak', 0.7],
  [-50, 4, 8, 2, 'breach', -0.25],
  [28, -42, 8, 2, 'crater', 0.55],
  [6, 52, 9, 3, 'breach', 0.12],
  [-70, -32, 9, 3, 'streak', -0.65],
  [62, -6, 8, 3, 'breach', 0.42],
  [-38, 42, 8, 3, 'crater', -0.85],
] as const;

export const S7_FISSURES: readonly (readonly (readonly [number, number])[])[] = [
  [[-64, -22], [-46, -12], [-28, -20], [-14, -8]],
  [[58, 12], [44, 24], [26, 32], [12, 46], [4, 62]],
];

export const S7_TRACKS = [[-86, -41], [86, -41], [-86, 41], [86, 41]] as const;
export const S7_GRATES = [[-21, -51], [21, -51], [-12, 42], [12, 42]] as const;
export const S7_BEACONS = [[-77, 41], [77, 41]] as const;
export const S7_FRACTURE_SLOPE = -0.58;

// ── BossVisualSpec parts table (exact locked Ouroboros part IDs, verbatim manifest sprite IDs) ──

const parts: readonly BossPartVisualSpec[] = [
  ...S7_WYRM_SEGMENTS.map((partId, i): BossPartVisualSpec => ({
    partId,
    armorGroup: i === 0 ? 0 : 1,
    offsetX: 0,
    offsetY: -(i + 1) * SEG_SPACING_PX - 12,
    liveSpriteId: sid('v8b_s7_seg_vent_open_d08'),
    wreckedSpriteId: sid('v8b_s7_seg_wreck_d08'),
    aimsAtPlayer: false,
    hideWhenWrecked: true,
  })),
  {
    partId: S7_WYRM_STINGER,
    armorGroup: 1,
    offsetX: 0,
    offsetY: -9 * SEG_SPACING_PX - 16,
    liveSpriteId: sid('v8b_s7_tail_stinger'),
    wreckedSpriteId: sid('v8b_s7_tail_stinger_wreck'),
    aimsAtPlayer: false,
    hideWhenWrecked: true,
  },
];

// ── Deterministic stateless overlay helpers (zero module-level mutable state) ──

function h01(n: number): number {
  let v = Math.imul(n ^ 0x5bd1e995, 0x27d4eb2d);
  v ^= v >>> 15;
  v = Math.imul(v, 0x165667b1);
  return ((v ^ (v >>> 13)) >>> 0) / 4294967296;
}

const mod = (a: number, n: number): number => ((a % n) + n) % n;
const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);

/**
 * Convert sim `Angle1024` (`0` = East, `256` = South, `512` = West, `768` = North)
 * into Pixi clockwise rotation for south-authored sprites and `v8DirIndex(16, rot)`.
 */
function ang1024ToPixiRot(ang1024: number): number {
  return (ang1024 / 1024) * Math.PI * 2 - Math.PI / 2;
}

interface SpriteExtra {
  readonly rotation?: number;
  readonly scaleX?: number;
  readonly scaleY?: number;
  readonly dir16Base?: string;
  readonly flashPartId?: string;
}

function pushSprite(
  out: BossOverlaySprite[],
  name: string,
  x: number,
  y: number,
  layer: BossOverlayLayer,
  alpha = 1,
  additive = false,
  tint = 0xffffff,
  extra?: SpriteExtra,
): void {
  const sprite: BossOverlaySprite = {
    id: sid(`v8b_s7_${name}`),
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
    if (extra.dir16Base !== undefined) sprite.dir16Base = extra.dir16Base;
    if (extra.flashPartId !== undefined) sprite.flashPartId = extra.flashPartId;
  }
  out.push(sprite);
}

function emitPuffs(
  out: BossOverlaySprite[],
  prefix: 'smoke' | 'soot' | 'bigsoot' | 'ash',
  x: number,
  y: number,
  time: number,
  count: number,
  ticksPer: number,
  seed: number,
  layer: BossOverlayLayer,
  alpha: number,
  rise: number,
  drift: number,
): void {
  const frames = 6;
  const life = frames * ticksPer;
  for (let i = 0; i < count; i++) {
    const raw = time + (i * life) / count + seed * 7;
    const age = mod(raw, life);
    const k = Math.min(frames - 1, Math.floor(age / ticksPer));
    const j = h01(seed * 31 + i + Math.floor(raw / life) * 13);
    pushSprite(
      out,
      `${prefix}_${k}`,
      x + age * drift + (j - 0.5) * 4,
      y - age * rise,
      layer,
      alpha * (k >= frames - 2 ? 0.68 : 1),
    );
  }
}

function emitVolcanicFire(
  out: BossOverlaySprite[],
  x: number,
  y: number,
  time: number,
  seed: number,
  big: boolean,
  layer: BossOverlayLayer = 'top',
  alpha = 1,
): void {
  pushSprite(out, 'glow_amber', x, y - 4, layer, (big ? 0.5 : 0.34) * alpha, true);
  if (big) {
    const k = (Math.floor(time / 3) + seed) & 3;
    pushSprite(out, `blaze_${k}`, x, y, layer, alpha);
  } else {
    const k = mod(Math.floor(time / 3) + seed, 6);
    pushSprite(out, `fire_${k}`, x, y, layer, alpha);
  }
}

function emitLamp(
  out: BossOverlaySprite[],
  kind: 'amber' | 'red',
  x: number,
  y: number,
  on: boolean,
  glowScale = 1,
): void {
  if (!on) {
    pushSprite(out, 'lamp_off', x, y, 'top');
    return;
  }
  pushSprite(out, `lamp_${kind}_on`, x, y, 'top');
  pushSprite(out, kind === 'red' ? 'glow_red' : 'glow_amber', x, y, 'top', 0.38 * glowScale, true);
}

function emitBreachRing(
  out: BossOverlaySprite[],
  x: number,
  y: number,
  tick: number,
  time: number,
  seed: number,
  fade: number,
): void {
  const frame = ((tick >> 2) + seed) & 3;
  const pulse = 0.86 + 0.14 * Math.sin(time * 0.28 + seed * 1.3);
  pushSprite(out, 'heat', x, y, 'under', 0.76 * pulse * fade, true, 0xffffff, {
    scaleX: 1.4,
    scaleY: 1.4,
  });
  pushSprite(out, `lava_breach_${frame}`, x, y, 'under', 0.95 * fade, false, 0xffffff, {
    scaleX: 0.95 + frame * 0.05,
    scaleY: 0.95 + frame * 0.05,
  });
  pushSprite(out, 'glow_amber', x, y, 'over', 0.68 * pulse * fade, true);
  const eAge = mod(time + seed * 11, 22);
  pushSprite(out, 'ember', x + Math.sin(eAge * 0.4 + seed) * 10, y - eAge * 0.85, 'over', (1 - eAge / 22) * fade, true);
  if (eAge < 9) {
    pushSprite(out, `spark_${Math.floor(eAge / 3)}`, x + (seed % 2 ? -15 : 15), y - 10 - eAge, 'over', 0.8 * fade, true);
  }
}

function emitSubterraneanTrailSpot(
  out: BossOverlaySprite[],
  x: number,
  y: number,
  time: number,
  seed: number,
  fade: number,
): void {
  // Stagger the molten rings down the spine. The larger leading boil marks the drill head.
  const pulse = 0.5 + 0.16 * Math.sin(time * 0.18 + seed * 1.7);
  const frame = mod(Math.floor(time / 6) + seed, 4);
  const scale = seed === 0 ? 1.45 : 0.78;
  pushSprite(out, 'heat', x, y, 'under', pulse * fade, true, 0xffffff, { scaleX: scale * 1.3, scaleY: scale * 1.3 });
  pushSprite(out, `lava_breach_${frame}`, x, y, 'under', (pulse + 0.12) * fade, false, 0xffffff, {
    scaleX: scale, scaleY: scale,
  });
  if (seed === 0) {
    pushSprite(out, `fissure_${mod(Math.floor(time / 8), 3)}`, x, y, 'under', 0.74 * fade, true, 0xffffff, {
      scaleX: 0.68, scaleY: 0.68,
    });
  }
  const eAge = mod(time + seed * 13, 28);
  pushSprite(
    out,
    'ember',
    x + Math.sin(eAge * 0.32 + seed) * 5,
    y - eAge * 0.52,
    'under',
    0.85 * (1 - eAge / 28) * fade,
    true,
  );
}

/**
 * Bespoke living 16-bit articulated overlay for S-7 Obsidian Ouroboros (`boss_s7_magma_behemoth`):
 *  - Ground magma ember wake sampled along the `chain_follow` `trailPose` ring buffer
 *  - Back-to-front articulated body spine (`boss_s7_wyrm_stinger` -> `seg_7` .. `seg_0`) on `'under'` so
 *    the conical drill head overlaps the neck cleanly, using pre-lit 16-dir NB3 segments (`dir16Base`)
 *    with per-segment hit-flash (`flashPartId`), peristalsis vent warning/open flames, breach rings
 *    (`presence === 2`), subterranean lava cracks (`presence === 3`), and smoking charred broken links
 *  - Drill-head maw overdrive (`v8b_s7_wyrm_head_maw`) when core exposed or Phase 3, surgical craters
 *    (`v8b_s7_wyrm_head_dmg_1..3`), soft articulated drop shadows, and defeat wreck breakup
 */
export function v8S7Overlay(s: Readonly<BossOverlayState>, out: BossOverlaySprite[]): void {
  const t = s.time;
  const tick = s.tick;
  const dead = s.wreckAge >= 0;
  const age = dead ? s.wreckAge : 0;
  const hulk = dead && age >= HULK_AGE;
  const fade = dead ? clamp01((155 - age) / 30) : 1;
  if (fade <= 0) return;

  const entering = !dead && s.entryTicksLeft > 0;
  const tier = dead ? 3 : s.scarTier;
  const phase = s.phaseIndex;
  const headPresence = dead ? 0 : (s.hullPresence ?? s.partPresence?.(CORE_ID) ?? 0);
  const headVisible = !hulk && headPresence !== 1 && headPresence !== 3;
  const entryLead = entering ? Math.min(22, Math.round(s.entryTicksLeft * 0.2)) : 0;

  // Snapshot live segment open-vent mask so adjacent links display peristalsis warning louvers.
  let openMask = 0;
  let aliveSpineCount = 0;
  if (!dead) {
    for (let i = 0; i < S7_WYRM_SEGMENTS.length; i++) {
      const id = S7_WYRM_SEGMENTS[i]!;
      if (s.partAlive(id)) {
        aliveSpineCount++;
        if (s.partShutterOpen?.(id)) openMask |= 1 << i;
      }
    }
    if (s.partAlive(S7_WYRM_STINGER)) aliveSpineCount++;
  }
  const mawOpen = !dead && headPresence === 0 && (phase >= 2 || aliveSpineCount === 0);

  // Derive subtle drill-head heading yaw & spine tangent from `trailPose(0)` vs `trailPose(6)`.
  let headDirX = 0;
  let headDirY = 1;
  let headYaw = 0;
  if (s.trailPose !== undefined) {
    const p0: [number, number] = [0, 0];
    const p6: [number, number] = [0, 0];
    if (s.trailPose(0, p0) && s.trailPose(6, p6)) {
      const tdx = p0[0] - p6[0];
      const tdy = p0[1] - p6[1];
      const tLen = Math.hypot(tdx, tdy);
      if (tLen > 1.5) {
        headDirX = tdx / tLen;
        headDirY = tdy / tLen;
        // Subtle heading yaw clamped to ±0.16 rad (~±9°) so south-authored nose leans gently into turns.
        headYaw = Math.max(-0.16, Math.min(0.16, -headDirX * 0.16));
      }
    }
  }
  const headCos = Math.cos(headYaw);
  const headSin = Math.sin(headYaw);

  // 1. Ground magma ember wake & seared scorch decals sampled past the tail (`k = 6..180`).
  const trailPt: [number, number] = [0, 0];
  let hasTrail = false;
  if (s.trailPose !== undefined) {
    const sampleStep = headPresence === 3 ? 6 : 12;
    const maxSamples = 180;
    const baseHeatAlpha = headPresence === 3 ? 0.52 : phase >= 1 ? 0.48 : 0.42;
    for (let k = 6; k <= maxSamples; k += sampleStep) {
      if (!s.trailPose(k, trailPt)) break;
      hasTrail = true;
      const distFade = clamp01(1 - (k - 6) / 220);
      // Stamp subtle seared-ground scorch decals behind the tail (`k >= 102`) beneath the magma glow.
      if (k >= 102 && (k - 102) % 24 === 0) {
        const scorchIdx = Math.floor((k - 102) / 24) & 1;
        pushSprite(out, `scorch_${scorchIdx}`, trailPt[0], trailPt[1], 'under', 0.36 * distFade * fade);
      }
      const wakeAlpha = baseHeatAlpha * distFade * fade;
      pushSprite(out, 'heat', trailPt[0], trailPt[1], 'under', wakeAlpha, true, 0xffffff, {
        scaleX: headPresence === 3 ? 1.15 : 0.95,
        scaleY: headPresence === 3 ? 1.15 : 0.95,
      });
      const eAge = mod(t + k * 2.3, 26);
      pushSprite(
        out,
        'ember',
        trailPt[0] + Math.sin(eAge * 0.35 + k) * 6,
        trailPt[1] - eAge * 0.48,
        'under',
        0.92 * distFade * (1 - eAge / 26) * fade,
        true,
      );
      if (k % 24 === 6 && (headPresence === 3 || phase >= 1)) {
        emitPuffs(out, 'ash', trailPt[0], trailPt[1], t, 1, 8, 120 + k, 'under', 0.36 * distFade * fade, 0.26, 0.08);
      }
    }
  }
  if (!hasTrail && !hulk) {
    // Graceful wake fallback when trail ring is absent.
    const wakeAmp = phase >= 1 ? 0.48 : 0.42;
    for (let i = 1; i <= 6; i++) {
      const wy = -i * 36;
      const wx = Math.sin(t * 0.045 + i * 0.7) * 8;
      if (i >= 5) {
        pushSprite(out, `scorch_${i & 1}`, wx, wy, 'under', 0.28 * (1 - (i - 4) * 0.2) * fade);
      }
      pushSprite(out, 'heat', wx, wy, 'under', wakeAmp * (1 - i * 0.11) * fade, true, 0xffffff, {
        scaleX: 0.92,
        scaleY: 0.92,
      });
      const eAge = mod(t + i * 11, 24);
      pushSprite(out, 'ember', wx + Math.sin(eAge * 0.35 + i) * 5, wy - eAge * 0.45, 'under', (1 - eAge / 24) * 0.8 * fade, true);
    }
  }

  // 2. Resolve spine coordinates (head -> seg_0..seg_7 -> stinger) so fallback tangents are smooth.
  const segX: number[] = [];
  const segY: number[] = [];
  for (let i = 0; i < S7_WYRM_SEGMENTS.length; i++) {
    const id = S7_WYRM_SEGMENTS[i]!;
    const alive = !dead && s.partAlive(id);
    const info = alive ? (s.partInfo?.(id) ?? null) : null;
    if (info !== null) {
      segX.push(info.dx);
      segY.push(info.dy);
    } else {
      const last = s.lastPartOffset?.(id);
      if (last !== null && last !== undefined) {
        segX.push(last[0]);
        segY.push(last[1]);
      } else if (s.trailPose?.((i + 1) * 11, trailPt)) {
        segX.push(trailPt[0]);
        segY.push(trailPt[1]);
      } else {
        const coil = Math.sin(t * 0.05 + i * 0.65) * (phase >= 2 ? 12 : 7);
        segX.push(coil);
        segY.push(-(i + 1) * SEG_SPACING_PX - 12);
      }
    }
  }

  // Resolve tail stinger coordinates.
  const stingerAlive = !dead && s.partAlive(S7_WYRM_STINGER);
  const stingerInfo = stingerAlive ? (s.partInfo?.(S7_WYRM_STINGER) ?? null) : null;
  let stingerX = 0;
  let stingerY = -9 * SEG_SPACING_PX - 16;
  if (stingerInfo !== null) {
    stingerX = stingerInfo.dx;
    stingerY = stingerInfo.dy;
  } else {
    const last = s.lastPartOffset?.(S7_WYRM_STINGER);
    if (last !== null && last !== undefined) {
      stingerX = last[0];
      stingerY = last[1];
    } else if (s.trailPose?.(100, trailPt)) {
      stingerX = trailPt[0];
      stingerY = trailPt[1];
    } else {
      stingerX = Math.sin(t * 0.05 + 5.6) * (phase >= 2 ? 12 : 7);
    }
  }

  // 3. Draw volcanic mortar tail stinger FIRST (furthest back, overlapped by `seg_7`).
  if (!hulk) {
    const stingerPresence = stingerAlive ? (s.partPresence?.(S7_WYRM_STINGER) ?? headPresence) : 0;
    const stingerRot =
      stingerAlive && s.partAngle1024 !== undefined
        ? ang1024ToPixiRot(s.partAngle1024(S7_WYRM_STINGER))
        : Math.atan2(segY[7]! - stingerY, segX[7]! - stingerX) - Math.PI / 2;

    if (stingerAlive && stingerPresence === 0) {
      pushSprite(out, 'tail_stinger', stingerX + 6, stingerY + 8, 'shadow', 0.78 * fade, false, 0xffffff, {
        rotation: stingerRot,
      });
      pushSprite(out, 'tail_stinger', stingerX, stingerY, 'under', fade, false, 0xffffff, {
        rotation: stingerRot,
        flashPartId: S7_WYRM_STINGER,
      });
      // Molten mortar tip glow at local (0, -18) rotated by `stingerRot`.
      const tipX = stingerX + Math.sin(stingerRot) * 18;
      const tipY = stingerY - Math.cos(stingerRot) * 18;
      const tipPulse = 0.42 + 0.24 * Math.sin(t * 0.2 + 1.1);
      pushSprite(out, 'glow_amber', tipX, tipY, 'under', tipPulse * fade, true);
      pushSprite(out, 'heat', tipX, tipY, 'under', 0.32 * tipPulse * fade, true, 0xffffff, { scaleX: 0.75, scaleY: 0.75 });
      const eAge = mod(t + 19, 24);
      pushSprite(out, 'ember', tipX + Math.sin(eAge * 0.4) * 3, tipY - eAge * 0.6, 'under', (1 - eAge / 24) * fade, true);
    } else if (stingerAlive && stingerPresence === 2) {
      emitBreachRing(out, stingerX, stingerY, tick, t, 19, fade);
    } else if (stingerAlive && stingerPresence === 3) {
      pushSprite(out, 'tail_stinger', stingerX, stingerY, 'under', 0.32 * fade, false, 0x271c18, { rotation: stingerRot });
      emitSubterraneanTrailSpot(out, stingerX, stingerY, t, 19, fade);
    } else if (!stingerAlive) {
      const deadTint = dead && age >= 68 ? 0xfff0cc : 0xffffff;
      pushSprite(out, 'tail_stinger_wreck', stingerX + 6, stingerY + 8, 'shadow', 0.62 * fade, false, 0xffffff, {
        rotation: stingerRot,
      });
      pushSprite(out, 'tail_stinger_wreck', stingerX, stingerY, 'under', fade, false, deadTint, {
        rotation: stingerRot,
      });
      emitPuffs(out, 'soot', stingerX + 2, stingerY - 4, t, 2, 7, 99, 'under', 0.8 * fade, 0.34, 0.16);
      const eAge = mod(t + 29, 26);
      pushSprite(out, 'ember', stingerX + Math.sin(eAge * 0.35) * 4, stingerY - eAge * 0.55, 'under', (1 - eAge / 26) * 0.85 * fade, true);
    }
  }

  // 4. Articulated 8-segment spine: iterate `seg_7` down to `seg_0` (back-to-front so head overlaps neck!).
  if (!hulk) {
    for (let i = S7_WYRM_SEGMENTS.length - 1; i >= 0; i--) {
      const id = S7_WYRM_SEGMENTS[i]!;
      const alive = !dead && s.partAlive(id);
      // Pull `seg_0` render offset back by 3 px along the head tangent so the neck never bunches under the jaw at low speed.
      const dx = i === 0 ? segX[0]! - headDirX * 3 : segX[i]!;
      const dy = i === 0 ? segY[0]! - headDirY * 3 : segY[i]!;
      const aheadX = i === 0 ? 0 : segX[i - 1]!;
      const aheadY = i === 0 ? 0 : segY[i - 1]!;
      const rot =
        alive && s.partAngle1024 !== undefined
          ? ang1024ToPixiRot(s.partAngle1024(id))
          : Math.atan2(aheadY - dy, aheadX - dx) - Math.PI / 2;
      const presence = alive ? (s.partPresence?.(id) ?? headPresence) : 0;

      if (alive && presence === 0) {
        const shutterOpen = s.partShutterOpen?.(id) ?? false;
        const neighborOpen =
          (i > 0 && (openMask & (1 << (i - 1))) !== 0) ||
          (i + 1 < S7_WYRM_SEGMENTS.length && (openMask & (1 << (i + 1))) !== 0);
        const info = s.partInfo?.(id) ?? null;
        const ventWarn =
          !shutterOpen &&
          (neighborOpen ||
            (info !== null && info.hpFrac < 0.38) ||
            (openMask === 0 && mod(tick + i * 18, 144) >= 120));

        const dirBase = shutterOpen
          ? 'v8b_s7_seg_vent_open'
          : ventWarn
            ? 'v8b_s7_seg_vent_warn'
            : 'v8b_s7_seg_armor';
        const fallbackName = shutterOpen
          ? 'seg_vent_open_d08'
          : ventWarn
            ? 'seg_vent_warn_d08'
            : 'seg_armor_d08';

        // Soft articulated drop shadow per vertebra.
        pushSprite(out, 'seg_armor_d08', dx + 6, dy + 8, 'shadow', 0.78 * fade, false, 0xffffff, {
          dir16Base: 'v8b_s7_seg_armor',
          rotation: rot,
        });
        // Pre-lit 16-dir vertebra body with per-segment hit-flash.
        pushSprite(out, fallbackName, dx, dy, 'under', fade, false, 0xffffff, {
          dir16Base: dirBase,
          rotation: rot,
          flashPartId: id,
        });

        if (shutterOpen) {
          const glowPulse = 0.52 + 0.26 * Math.sin(t * 0.28 + i * 0.9);
          pushSprite(out, 'glow_amber', dx, dy - 2, 'under', glowPulse * fade, true, 0xffffff, {
            scaleX: 1.25,
            scaleY: 1.25,
          });
          pushSprite(out, `fire_${mod(Math.floor(t / 3) + i * 2, 6)}`, dx, dy - 1, 'under', 0.95 * fade);
          const eAge = mod(t + i * 9, 22);
          pushSprite(out, 'ember', dx + Math.sin(eAge * 0.4 + i) * 5, dy - eAge * 0.65, 'under', (1 - eAge / 22) * fade, true);
        } else if (ventWarn) {
          const warnPulse = 0.28 + 0.16 * Math.sin(t * 0.34 + i);
          pushSprite(out, 'glow_amber', dx, dy - 1, 'under', warnPulse * fade, true);
        }

        if (info !== null && info.hpFrac < 0.45) {
          emitPuffs(out, 'smoke', dx, dy - 4, t, 1, 7, 30 + i, 'under', 0.56 * fade, 0.34, 0.12);
        }
      } else if (alive && presence === 2) {
        emitBreachRing(out, dx, dy, tick, t, i + 1, fade);
      } else if (alive && presence === 3) {
        pushSprite(out, 'seg_armor_d08', dx, dy, 'under', 0.32 * fade, false, 0x271c18, {
          dir16Base: 'v8b_s7_seg_armor', rotation: rot,
        });
        emitSubterraneanTrailSpot(out, dx, dy, t, i + 1, fade);
      } else if (!alive) {
        // Destroyed segment: charred pre-lit 16-dir vertebra wreck + smoking soot & glowing embers.
        const wreckTint = dead && age >= 68 ? 0xfff0cc : 0xffffff;
        pushSprite(out, 'seg_wreck_d08', dx + 6, dy + 8, 'shadow', 0.65 * fade, false, 0xffffff, {
          dir16Base: 'v8b_s7_seg_wreck',
          rotation: rot,
        });
        pushSprite(out, 'seg_wreck_d08', dx, dy, 'under', fade, false, wreckTint, {
          dir16Base: 'v8b_s7_seg_wreck',
          rotation: rot,
        });
        emitPuffs(out, 'soot', dx + 2, dy - 5, t, 2, 7, 50 + i, 'under', 0.82 * fade, 0.34, 0.16);
        const eAge = mod(t + i * 13, 24);
        pushSprite(out, 'ember', dx + Math.sin(eAge * 0.36 + i) * 4, dy - eAge * 0.6, 'under', (1 - eAge / 24) * 0.9 * fade, true);
        if ((i & 1) === 0) {
          emitVolcanicFire(out, dx, dy, t, 70 + i, false, 'under', 0.9 * fade);
        }
      }
    }
  }

  // 5. Drill-head shadow, breach warning / submerged cue, maw overdrive & battle scars.
  if (!dead) {
    if (headVisible) {
      pushSprite(
        out,
        mawOpen ? 'wyrm_head_maw' : 'wyrm_head_closed',
        6,
        8 + entryLead,
        'shadow',
        0.86 * fade,
        false,
        0xffffff,
        { rotation: headYaw },
      );
    }

    if (headPresence === 2) {
      emitBreachRing(out, 0, 0, tick, t, 0, fade);
    } else if (headPresence === 3) {
      pushSprite(out, 'wyrm_head_closed', 0, 0, 'under', 0.4 * fade, false, 0x271c18, { rotation: headYaw });
      emitSubterraneanTrailSpot(out, 0, 0, t, 0, fade);
    } else if (headPresence === 0) {
      // Switch to gaping furnace maw in P3 or once all spine segments are stripped.
      if (mawOpen) {
        pushSprite(out, 'wyrm_head_maw', 0, 0, 'top', 1, false, 0xffffff, {
          rotation: headYaw,
          flashPartId: CORE_ID,
        });
        const mawPulse = 0.56 + 0.24 * Math.sin(t * 0.24);
        const m10x = -10 * headSin;
        const m10y = 10 * headCos;
        const m12x = -12 * headSin;
        const m12y = 12 * headCos;
        const m14x = -14 * headSin;
        const m14y = 14 * headCos;
        pushSprite(out, 'heat', m10x, m10y, 'top', mawPulse, true, 0xffffff, { scaleX: 1.25, scaleY: 1.25 });
        pushSprite(out, 'glow_amber', m12x, m12y, 'top', 0.72 * mawPulse, true, 0xffffff, { scaleX: 1.35, scaleY: 1.35 });
        pushSprite(out, `fire_${mod(Math.floor(t / 3), 6)}`, m14x, m14y, 'top', 0.92);
      }

      // Re-composite surgical NB3 diff-scar craters on `'top'` so they stay sharp above the core/maw.
      if (tier >= 1) {
        const scarTier = Math.min(3, tier);
        pushSprite(out, `wyrm_head_dmg_${scarTier}`, 0, 0, 'top', 1, false, 0xffffff, {
          rotation: mawOpen ? headYaw : 0,
        });
      }

      // Brow thermal lamps (amber cruising, rapid red alarm when maw open or entering), yawed with drill head.
      const fast = entering || mawOpen;
      const blink = fast ? (tick % 12) < 6 : (tick % 38) < 12;
      const l0x = HEAD_LAMPS[0]![0] * headCos - HEAD_LAMPS[0]![1] * headSin;
      const l0y = HEAD_LAMPS[0]![0] * headSin + HEAD_LAMPS[0]![1] * headCos;
      const l1x = HEAD_LAMPS[1]![0] * headCos - HEAD_LAMPS[1]![1] * headSin;
      const l1y = HEAD_LAMPS[1]![0] * headSin + HEAD_LAMPS[1]![1] * headCos;
      emitLamp(out, mawOpen ? 'red' : 'amber', l0x, l0y, blink, fast ? 1.35 : 1);
      emitLamp(
        out,
        mawOpen ? 'red' : 'amber',
        l1x,
        l1y,
        fast ? !blink : ((tick + 19) % 38) < 12,
        fast ? 1.35 : 1,
      );

      // Conical drill nose volcanic ash & slag spray during entry glide or P2/P3 aggression.
      if (entering || phase >= 1) {
        const noseX = -36 * headSin;
        const noseY = 36 * headCos;
        emitPuffs(out, 'ash', noseX, noseY, t, entering ? 3 : 2, 6, 17, 'over', entering ? 0.62 : 0.42, -0.42, 0);
        const noseEmberAge = mod(t + 7, 20);
        pushSprite(out, 'ember', noseX + Math.sin(noseEmberAge * 0.5) * 8, noseY - noseEmberAge * 0.5, 'top', 1 - noseEmberAge / 20, true);
      }

      // Progressive drill-head battle damage smoke, soot, and open volcanic fires.
      for (let i = 0; i < S7_WYRM_HEAD_SCARS.length; i++) {
        const [sx, sy, r, k] = S7_WYRM_HEAD_SCARS[i]!;
        if (k > tier) continue;
        if (k === 3) emitVolcanicFire(out, sx, sy, t, 40 + i, r >= 7, 'top');
        if (k >= 2) emitPuffs(out, 'soot', sx + 2, sy - 4, t, 2, 7, 60 + i, 'top', 0.8, 0.34, 0.16);
        else emitPuffs(out, 'smoke', sx, sy - 2, t, 1, 6, 80 + i, 'top', 0.54, 0.36, 0.12);
      }
    }
  } else {
    // 6. Defeat sequence & Obsidian Ouroboros breakup (`hulkWhole: true`).
    if (!hulk) {
      pushSprite(out, 'wyrm_head_wreck', 6, 8, 'shadow', 0.82 * fade);
      if (age >= 40) {
        const wreckTint = age >= 68 ? 0xfff0cc : 0xb8b2a8;
        pushSprite(out, 'wyrm_head_wreck', 0, 0, 'top', fade, false, wreckTint);
      }
    } else {
      const u = age - HULK_AGE;
      const drift = Math.min(42, u * 0.68);
      pushSprite(out, 'scorch_0', -16, 12, 'under', 0.84 * fade);
      pushSprite(out, 'scorch_1', 20, -18, 'under', 0.8 * fade);
      pushSprite(out, 'wyrm_head_wreck', 6, 8, 'shadow', 0.78 * fade);

      // Detached charred vertebra rings & snapped mortar tail scattering across the caldera.
      const chunks: readonly (readonly [number, number, number, number])[] = [
        [-24 - drift * 0.75, -28 - drift * 0.45, -0.7 - u * 0.014, 0],
        [26 + drift * 0.68, -22 - drift * 0.58, 0.8 + u * 0.012, 1],
        [-14 - drift * 0.38, -56 - drift * 0.72, -0.35 + u * 0.01, 2],
      ];
      for (let i = 0; i < chunks.length; i++) {
        const [cx, cy, crot] = chunks[i]!;
        pushSprite(out, 'seg_wreck_d08', cx + 5, cy + 7, 'shadow', 0.66 * fade, false, 0xffffff, {
          dir16Base: 'v8b_s7_seg_wreck',
          rotation: crot,
        });
        pushSprite(out, 'seg_wreck_d08', cx, cy, 'under', fade, false, 0xffffff, {
          dir16Base: 'v8b_s7_seg_wreck',
          rotation: crot,
        });
        emitVolcanicFire(out, cx, cy, t, 90 + i, false, 'over', fade);
      }
      const tx = 18 + drift * 0.55;
      const ty = -68 - drift * 0.65;
      const trot = 0.55 + u * 0.018;
      pushSprite(out, 'tail_stinger_wreck', tx + 5, ty + 7, 'shadow', 0.62 * fade, false, 0xffffff, { rotation: trot });
      pushSprite(out, 'tail_stinger_wreck', tx, ty, 'under', fade, false, 0xffffff, { rotation: trot });
      emitPuffs(out, 'bigsoot', tx, ty - 6, t, 2, 7, 114, 'over', 0.84 * fade, 0.36, 0.18);
    }

    for (let i = 0; i < S7_WYRM_HEAD_SCARS.length; i++) {
      const [sx, sy] = S7_WYRM_HEAD_SCARS[i]!;
      if (age < i * 4) continue;
      emitVolcanicFire(out, sx, sy, t, 100 + i, (i & 1) === 0, 'top', fade);
      if ((i & 1) === 0) {
        emitPuffs(out, 'bigsoot', sx + 2, sy - 6, t, 2, 7, 110 + i, 'top', 0.88 * fade, 0.38, 0.18);
      }
    }

    const cyc = Math.floor(t / 5);
    if (h01(cyc + 77) < 0.68) {
      pushSprite(
        out,
        `spark_${mod(Math.floor(t / 3), 3)}`,
        (h01(cyc * 9) - 0.5) * 96,
        (h01(cyc * 11) - 0.5) * 110,
        'top',
        fade,
      );
    }
    if (h01(cyc + 31) < 0.58) {
      pushSprite(
        out,
        `debris_${mod(cyc, 4)}`,
        (h01(cyc * 3) - 0.5) * 140,
        (h01(cyc * 5) - 0.5) * 140,
        'under',
        fade,
      );
    }
  }
}

export const BOSS_S7_VISUAL_SPEC: BossVisualSpec = {
  bossId: ID,
  sectorId: 'sec_7_volcanic_caldera' as BossVisualSpec['sectorId'],
  layer: 'ground',
  hullSpriteId: sid('v8b_s7_wyrm_head_closed'),
  hullOffsetX: 0,
  hullOffsetY: 0,
  splitHulkSpriteId: sid('v8b_s7_wyrm_head_wreck'),
  animatedLayers: [],
  scarLayers: [
    {
      tierSprites: [
        sid('v8b_s7_wyrm_head_dmg_1'),
        sid('v8b_s7_wyrm_head_dmg_2'),
        sid('v8b_s7_wyrm_head_dmg_3'),
      ],
      offsetX: 0,
      offsetY: 0,
    },
  ],
  cores: [
    {
      corePartId: CORE_ID,
      armorGroup: 0,
      offsetX: 0,
      offsetY: 0,
      lockedSpriteId: '' as SpriteId,
      baySpriteId: sid('v8b_s7_wyrm_head_maw'),
      exposedSpriteId: sid('v8b_s7_wyrm_head_maw'),
      coreLightRgb: [1, 0.52, 0.14],
      coreLightRadius2x: 154,
      coreLightIntensity: 0.62,
      emitsTelegraph: true,
    },
  ],
  parts,
  shadowParts: [],
  overlayDrawsShutteredParts: true,
  overlayDrawsLiveParts: true,
  trackRuts: [],
  arcSocketOffsets: [
    [0, 10],
    [-20, -10],
    [20, -10],
    [0, -28],
    [0, -54],
    [0, -80],
  ],
  chainBlastPoints: [
    [0, -148],
    [-12, -124],
    [12, -100],
    [-10, -76],
    [10, -52],
    [0, -32],
    [-22, -16],
    [22, -16],
    [-18, 12],
    [18, 12],
    [0, 32],
    [-10, -2],
    [10, -2],
    [0, 10],
  ],
  overlay: v8S7Overlay,
  hulkWhole: true,
};
