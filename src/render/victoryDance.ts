/**
 * Fire Sharker v0.4 — 180-Tick Hybrid Plane Victory Dance & S2–S6 Cosmetic Bottom Fly-In.
 *
 * Pure headless, zero-GC choreography controller (ZERO PixiJS, ZERO DOM — safe for headless Vitest).
 * Hosted on `VfxSystem` and sampled by `PixiRenderer.drawPlayers` / `drawHitboxes`.
 *
 * Exact 180-tick choreography (`age = SECTOR_CLEAR_GRACE_TICKS - world.timeline.sectorClearGraceTicks`,
 * strictly when `inBossVictoryGrace = sectorClearInvuln && boss.defeated && !boss.timedOut`):
 *  - `0..67`   (`chain_detonation`):  Boss chain blasts & loot vacuum (normal sim pilot pose).
 *  - `68..71`  (`implosion_lock`):    Implosion lock — hides hitboxes/rings & captures start anchor.
 *  - `72..101` (`formation_align`):   Smooth ease to canonical formation:
 *                                     1P `(135, 244)`; 2P `(106, 244)` & `(164, 244)`.
 *  - `102..139`(`wing_salute`):       Symmetric Wing-Waggle Salute (mirrored outward→inward in 2P!)
 *                                     OR S6 (`sec_6_sky_citadel`) 360° Aileron Barrel-Roll + golden contrails!
 *  - `140..147`(`afterburner_squat`): Afterburner Squat (`y: 244 → 250`) + Mach shock-ring at `age 140`.
 *  - `148..175`(`mach_climb`):        Quartic Mach Climb off top border (`y: 250 → -44`, shrinking shadows).
 *  - `176..179`(`sky_breath`):        Pilots off-screen (`y = -44`, `visible = false`), clean sky breath.
 *
 * Plus `18t` cosmetic bottom fly-in on S2–S6 campaign start (`sectorIndex >= 1`, `segmentIndex === 0`).
 */
import { PLANE_HULLS } from '@content/planeHulls';
import { FX_SCALE, PLAYFIELD_H_PX, SECTOR_CLEAR_GRACE_TICKS } from '@sim/constants';
import type { PlayerState, WorldState } from '@sim/state/world';
import { bankSideScale, type BankIdx } from './sprites/bakery/weaponPlanes';

export type VictoryDancePhase =
  | 'inactive'
  | 'sector_flyin'
  | 'chain_detonation'
  | 'implosion_lock'
  | 'formation_align'
  | 'wing_salute'
  | 'afterburner_squat'
  | 'mach_climb'
  | 'sky_breath';

export const VICTORY_1P_X = 135;
export const VICTORY_2P_LEFT_X = 106;
export const VICTORY_2P_RIGHT_X = 164;
export const VICTORY_FORMATION_Y = 244;
export const VICTORY_SQUAT_Y = 250;
export const VICTORY_EXIT_Y = -44;
export const SECTOR_FLYIN_TICKS = 18;
export const SECTOR_FLYIN_START_Y = PLAYFIELD_H_PX + 28; // 388

export interface PilotDancePose {
  /** True when choreography overrides the pilot's drawn transform. */
  overrideActive: boolean;
  /** False during `sky_breath` (`age 176..179`) once the plane has cleared the top border. */
  visible: boolean;
  /** Logical playfield coordinates `(x, y)` in `[0..270] × [-44..388]`. */
  x: number;
  y: number;
  /** Bank sprite index `-2..+2`. */
  bankIdx: BankIdx;
  /** Horizontal foreshortening scale (used for S6 360° Aileron Barrel-Roll; `1` otherwise). */
  scaleX: number;
  /** Afterburner exhaust scale multiplier (`1` normal, `1.65` squat, `2.0` Mach climb). */
  afterburnerScale: number;
  /** Air shadow scale multiplier (`1` normal → `0.25` during Mach climb). */
  shadowScale: number;
  /** Air shadow alpha multiplier (`1` normal → `0.15` during Mach climb). */
  shadowAlpha: number;
  /** True during S6 360° Aileron Barrel-Roll (`age 102..139`) to emit golden contrails. */
  goldenContrails: boolean;
  /** True during `age >= 68` to hide L7 hitboxes, graze rings & shield halos. */
  hideHitboxAndRings: boolean;
  /** Current choreography phase. */
  phase: VictoryDancePhase;
  /** Exact age in `[0..179]` when in boss victory grace (`-1` otherwise). */
  ageTicks: number;
  /** Barrel-roll angle in radians (`0` outside S6 salute). */
  barrelRollRad: number;
  /** Sampled left/right wingtip coordinates (logical px) for golden S6 barrel-roll & Mach-climb contrails. */
  leftWingtipX: number;
  leftWingtipY: number;
  rightWingtipX: number;
  rightWingtipY: number;
}

function makeDefaultPose(): PilotDancePose {
  return {
    overrideActive: false,
    visible: true,
    x: VICTORY_1P_X,
    y: VICTORY_FORMATION_Y,
    bankIdx: 0,
    scaleX: 1,
    afterburnerScale: 1,
    shadowScale: 1,
    shadowAlpha: 1,
    goldenContrails: false,
    hideHitboxAndRings: false,
    phase: 'inactive',
    ageTicks: -1,
    barrelRollRad: 0,
    leftWingtipX: VICTORY_1P_X - 10,
    leftWingtipY: VICTORY_FORMATION_Y + 4,
    rightWingtipX: VICTORY_1P_X + 10,
    rightWingtipY: VICTORY_FORMATION_Y + 4,
  };
}

function isPilotDancing(p: Readonly<PlayerState> | undefined): boolean {
  return p !== undefined && p.active && (p.status === 'Alive' || p.status === 'PendingDeathbomb');
}

function easeInOutCubic(t: number): number {
  const c = t < 0 ? 0 : t > 1 ? 1 : t;
  return c < 0.5 ? 4 * c * c * c : 1 - Math.pow(-2 * c + 2, 3) / 2;
}

function easeOutCubic(t: number): number {
  const c = t < 0 ? 0 : t > 1 ? 1 : t;
  return 1 - (1 - c) * (1 - c) * (1 - c);
}

/** True iff the world is in a genuine boss-defeated or no-end-boss victory grace window (never on boss timeout!). */
export function isInBossVictoryGrace(world: Readonly<WorldState>): boolean {
  return (
    world.timeline.sectorClearInvuln &&
    !world.boss.timedOut &&
    (world.boss.defeated || world.boss.bossId === null)
  );
}

/** Classify the exact choreography phase for integer/fractional `age ∈ [0..179]`. */
export function victoryPhaseForAge(age: number): VictoryDancePhase {
  if (age < 0) return 'inactive';
  if (age <= 67) return 'chain_detonation';
  if (age <= 71) return 'implosion_lock';
  if (age <= 101) return 'formation_align';
  if (age <= 139) return 'wing_salute';
  if (age <= 147) return 'afterburner_squat';
  if (age <= 175) return 'mach_climb';
  return 'sky_breath';
}

function bankFromSigned(v: number): BankIdx {
  if (v <= -0.65) return -2;
  if (v <= -0.22) return -1;
  if (v >= 0.65) return 2;
  if (v >= 0.22) return 1;
  return 0;
}

/**
 * Pure headless, zero-GC Victory Dance & S2–S6 bottom fly-in controller.
 * Pause & hit-stop safe: derived directly from `world.timeline.sectorClearGraceTicks` and
 * `world.timeline.segmentTick` rather than wall-clock time.
 */
export class VictoryDanceController {
  private readonly startX: [number, number] = [VICTORY_1P_X, VICTORY_1P_X];
  private readonly startY: [number, number] = [VICTORY_FORMATION_Y, VICTORY_FORMATION_Y];
  private anchorCaptured = false;
  private machRingEmitted = false;
  private lastObservedAge = -1;
  private readonly poses: [PilotDancePose, PilotDancePose] = [makeDefaultPose(), makeDefaultPose()];

  /** True on the exact `139 → 140` transition when the per-pilot tail Mach shock-ring fires (consumed once per clear). */
  pendingMachRing = false;

  reset(): void {
    this.anchorCaptured = false;
    this.machRingEmitted = false;
    this.lastObservedAge = -1;
    this.pendingMachRing = false;
    this.poses[0].overrideActive = false;
    this.poses[0].phase = 'inactive';
    this.poses[0].ageTicks = -1;
    this.poses[0].hideHitboxAndRings = false;
    this.poses[1].overrideActive = false;
    this.poses[1].phase = 'inactive';
    this.poses[1].ageTicks = -1;
    this.poses[1].hideHitboxAndRings = false;
  }

  /**
   * Observe one sim tick of `WorldState` (called from `VfxSystem.observeWorld`) to capture
   * formation-align anchors at `age >= 68` and trigger the per-pilot tail Mach shock-ring on the
   * genuine `139 → 140` transition (suppressing replay when first attaching after `age 140`).
   */
  observeWorld(world: Readonly<WorldState>): void {
    this.pendingMachRing = false;
    if (!isInBossVictoryGrace(world)) {
      this.anchorCaptured = false;
      this.machRingEmitted = false;
      this.lastObservedAge = -1;
      return;
    }
    const age = Math.max(0, SECTOR_CLEAR_GRACE_TICKS - world.timeline.sectorClearGraceTicks);
    if (age >= 68 && !this.anchorCaptured) {
      this.anchorCaptured = true;
      for (let i = 0; i < 2; i++) {
        const p = world.players[i];
        this.startX[i] = p ? p.x / FX_SCALE : VICTORY_1P_X;
        this.startY[i] = p ? p.y / FX_SCALE : VICTORY_FORMATION_Y;
      }
    }
    if (this.lastObservedAge === -1 && age > 140) {
      // Mid-grace late attachment after age 140: suppress replay of the Mach shock ring!
      this.machRingEmitted = true;
    } else if (
      age >= 140 &&
      !this.machRingEmitted &&
      ((this.lastObservedAge >= 0 && this.lastObservedAge < 140) || age === 140)
    ) {
      this.machRingEmitted = true;
      this.pendingMachRing = true;
    }
    this.lastObservedAge = age;
  }

  /**
   * Sample the zero-GC choreography pose for both pilots at interpolation `alpha ∈ [0, 1]`.
   * Pause/hit-stop safe: pass `alpha = 0` (or `world.hitStopTicks > 0 ? 0 : alpha`) to freeze cleanly.
   */
  sample(
    world: Readonly<WorldState>,
    alpha: number,
  ): readonly [Readonly<PilotDancePose>, Readonly<PilotDancePose>] {
    const a = world.hitStopTicks > 0 || world.phase !== 'Playing' ? 0 : Math.max(0, Math.min(1, alpha));
    const inVictory = isInBossVictoryGrace(world);

    // 1. Check 18-tick cosmetic bottom fly-in on S2–S6 campaign start
    const inSectorFlyIn =
      !inVictory &&
      world.rules.runKind !== 'boss_practice' &&
      world.timeline.sectorIndex >= 1 &&
      world.timeline.segmentIndex === 0 &&
      world.timeline.segmentTick < SECTOR_FLYIN_TICKS;

    if (!inVictory && !inSectorFlyIn) {
      for (let i = 0; i < 2; i++) {
        const pose = this.poses[i]!;
        const p = world.players[i];
        pose.overrideActive = false;
        pose.visible = true;
        pose.x = p ? (p.prevX + (p.x - p.prevX) * a) / FX_SCALE : VICTORY_1P_X;
        pose.y = p ? (p.prevY + (p.y - p.prevY) * a) / FX_SCALE : VICTORY_FORMATION_Y;
        pose.bankIdx = 0;
        pose.scaleX = 1;
        pose.afterburnerScale = 1;
        pose.shadowScale = 1;
        pose.shadowAlpha = 1;
        pose.goldenContrails = false;
        pose.hideHitboxAndRings = false;
        pose.phase = 'inactive';
        pose.ageTicks = -1;
        pose.barrelRollRad = 0;
        pose.leftWingtipX = pose.x - 10;
        pose.leftWingtipY = pose.y + 4;
        pose.rightWingtipX = pose.x + 10;
        pose.rightWingtipY = pose.y + 4;
      }
      return this.poses;
    }

    if (inSectorFlyIn) {
      const t = (world.timeline.segmentTick + a) / SECTOR_FLYIN_TICKS;
      const eased = easeOutCubic(t);
      for (let i = 0; i < 2; i++) {
        const pose = this.poses[i]!;
        const p = world.players[i];
        const targetX = p ? (p.prevX + (p.x - p.prevX) * a) / FX_SCALE : VICTORY_1P_X;
        const targetY = p ? (p.prevY + (p.y - p.prevY) * a) / FX_SCALE : 300;
        pose.overrideActive = true;
        pose.visible = true;
        pose.x = targetX;
        pose.y = SECTOR_FLYIN_START_Y + (targetY - SECTOR_FLYIN_START_Y) * eased;
        pose.bankIdx = 0;
        pose.scaleX = 1;
        pose.afterburnerScale = 1.4 - 0.4 * eased;
        pose.shadowScale = 0.75 + 0.25 * eased;
        pose.shadowAlpha = 0.65 + 0.35 * eased;
        pose.goldenContrails = false;
        pose.hideHitboxAndRings = false;
        pose.phase = 'sector_flyin';
        pose.ageTicks = world.timeline.segmentTick;
        pose.barrelRollRad = 0;
        pose.leftWingtipX = pose.x - 10;
        pose.leftWingtipY = pose.y + 4;
        pose.rightWingtipX = pose.x + 10;
        pose.rightWingtipY = pose.y + 4;
      }
      return this.poses;
    }

    // 2. Boss Victory 180-tick choreography (`age = SECTOR_CLEAR_GRACE_TICKS - sectorClearGraceTicks`)
    const ageInt = Math.max(0, Math.min(SECTOR_CLEAR_GRACE_TICKS - 1, SECTOR_CLEAR_GRACE_TICKS - world.timeline.sectorClearGraceTicks));
    const ageF = Math.min(SECTOR_CLEAR_GRACE_TICKS - 1, ageInt + a);
    const phase = victoryPhaseForAge(ageInt);
    const p0Alive = isPilotDancing(world.players[0]);
    const p1Alive = isPilotDancing(world.players[1]);
    const twoAlive = p0Alive && p1Alive;
    const isBarrelRollFinale =
      world.timeline.sectorId === 'sec_6_sky_citadel' ||
      world.timeline.sectorId === 'sec_10_apex_overlord';

    for (let i = 0; i < 2; i++) {
      const pose = this.poses[i]!;
      const p = world.players[i];
      const simX = p ? (p.prevX + (p.x - p.prevX) * a) / FX_SCALE : VICTORY_1P_X;
      const simY = p ? (p.prevY + (p.y - p.prevY) * a) / FX_SCALE : VICTORY_FORMATION_Y;
      const formX = twoAlive ? (i === 0 ? VICTORY_2P_LEFT_X : VICTORY_2P_RIGHT_X) : VICTORY_1P_X;

      pose.ageTicks = ageInt;
      pose.phase = phase;
      pose.hideHitboxAndRings = ageInt >= 68;
      pose.goldenContrails = false;
      pose.barrelRollRad = 0;
      pose.scaleX = 1;
      pose.afterburnerScale = 1;
      pose.shadowScale = 1;
      pose.shadowAlpha = 1;
      pose.visible = true;

      if (phase === 'chain_detonation') {
        // 0..67: Normal sim control during boss chain blasts & loot vacuum
        pose.overrideActive = false;
        pose.x = simX;
        pose.y = simY;
        pose.bankIdx = 0;
      } else if (phase === 'implosion_lock') {
        // 68..71: Lock at implosion anchor, hide hitboxes/rings
        pose.overrideActive = true;
        pose.x = this.anchorCaptured ? this.startX[i]! : simX;
        pose.y = this.anchorCaptured ? this.startY[i]! : simY;
        pose.bankIdx = 0;
      } else if (phase === 'formation_align') {
        // 72..101 (30t): Smooth ease to canonical 1P (135, 244) / 2P (106|164, 244) formation
        const sx = this.anchorCaptured ? this.startX[i]! : simX;
        const sy = this.anchorCaptured ? this.startY[i]! : simY;
        const t = Math.max(0, Math.min(1, (ageF - 72) / 29));
        const e = easeInOutCubic(t);
        pose.overrideActive = true;
        pose.x = sx + (formX - sx) * e;
        pose.y = sy + (VICTORY_FORMATION_Y - sy) * e;
        const dx = formX - sx;
        const velFactor = Math.sin(t * Math.PI);
        pose.bankIdx = Math.abs(dx) > 4 ? bankFromSigned(Math.sign(dx) * Math.min(1, (Math.abs(dx) / 36) * velFactor)) : 0;
      } else if (phase === 'wing_salute') {
        // 102..139 (38t): Wing-Waggle Salute (mirrored in 2P) OR S6 360° Aileron Barrel-Roll + golden contrails
        const t = Math.max(0, Math.min(1, (ageF - 102) / 37));
        const mirrorSign = twoAlive && i === 1 ? -1 : 1;
        pose.overrideActive = true;
        pose.x = formX;
        pose.y = VICTORY_FORMATION_Y;
        if (isBarrelRollFinale) {
          // 360° Aileron Barrel-Roll + Golden Contrails!
          const rollRad = t * Math.PI * 2 * mirrorSign;
          pose.barrelRollRad = rollRad;
          pose.goldenContrails = true;
          const cosR = Math.cos(rollRad);
          const sinR = Math.sin(rollRad);
          // Smooth horizontal foreshortening through knife-edge without collapsing to 0
          const absCos = Math.abs(cosR);
          pose.scaleX = (cosR < 0 ? -1 : 1) * (0.35 + 0.65 * absCos);
          pose.bankIdx = bankFromSigned(-sinR);
          pose.afterburnerScale = 1.3;
        } else {
          // Symmetric Wing-Waggle Salute: outward -> inward -> dampened -> level
          // P1 (mirrorSign=+1): -2 -> +2 -> -1 -> +1 -> 0; P2 (mirrorSign=-1): +2 -> -2 -> +1 -> -1 -> 0
          const envelope = 1 - t * 0.55;
          const wave = -Math.sin(t * Math.PI * 4) * envelope * mirrorSign;
          pose.bankIdx = bankFromSigned(wave * 1.15);
          pose.x = formX + wave * 3;
        }
      } else if (phase === 'afterburner_squat') {
        // 140..147 (8t): Squat back +6 px (244 -> 250) with roaring afterburners
        const t = Math.max(0, Math.min(1, (ageF - 140) / 7));
        const e = easeOutCubic(t);
        pose.overrideActive = true;
        pose.x = formX;
        pose.y = VICTORY_FORMATION_Y + (VICTORY_SQUAT_Y - VICTORY_FORMATION_Y) * e;
        pose.bankIdx = 0;
        pose.afterburnerScale = 1.65;
        pose.goldenContrails = isBarrelRollFinale;
      } else if (phase === 'mach_climb') {
        // 148..175 (28t): Quartic Mach Climb off top border (y: 250 -> -44, shrinking air shadows)
        const t = Math.max(0, Math.min(1, (ageF - 148) / 27));
        const q = t * t * t * t;
        pose.overrideActive = true;
        pose.x = formX;
        pose.y = VICTORY_SQUAT_Y + (VICTORY_EXIT_Y - VICTORY_SQUAT_Y) * q;
        pose.bankIdx = 0;
        pose.afterburnerScale = 2.0;
        pose.shadowScale = 1 - 0.75 * t;
        pose.shadowAlpha = 1 - 0.85 * t;
        pose.goldenContrails = isBarrelRollFinale;
      } else {
        // 176..179 (4t): Sky Breath — off top border, hidden
        pose.overrideActive = true;
        pose.visible = false;
        pose.x = formX;
        pose.y = VICTORY_EXIT_Y;
        pose.bankIdx = 0;
        pose.shadowScale = 0.25;
        pose.shadowAlpha = 0;
      }

      // Compute exact wingtip coordinates (helical roll projection during S6 360° barrel-roll; full span during Mach climb)
      const halfSpanPx = p ? PLANE_HULLS[p.weaponId].halfSpanPx : 10;
      if (pose.barrelRollRad !== 0) {
        const wx = halfSpanPx * Math.cos(pose.barrelRollRad);
        const wy = 3.5 * Math.sin(pose.barrelRollRad);
        pose.leftWingtipX = pose.x - wx;
        pose.leftWingtipY = pose.y + 4 - wy;
        pose.rightWingtipX = pose.x + wx;
        pose.rightWingtipY = pose.y + 4 + wy;
      } else {
        pose.leftWingtipX = pose.x - bankSideScale(-1, pose.bankIdx) * halfSpanPx;
        pose.leftWingtipY = pose.y + 4;
        pose.rightWingtipX = pose.x + bankSideScale(1, pose.bankIdx) * halfSpanPx;
        pose.rightWingtipY = pose.y + 4;
      }
    }

    return this.poses;
  }
}
