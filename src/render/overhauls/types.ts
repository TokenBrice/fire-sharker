// Refit v2 — per-weapon Overhaul render hook contract (see docs/archive/plans/refit-v2-w2-contract.md).
//
// The renderer calls `drawWeaponOverhauls(frame)` exactly once per frame after the player-fire composite. Each
// weapon seat owns one draw function that reads the world/pilot views and draws into `frame.g` (an L4 graphics
// layer in the player-fire stack, already cleared). Draw functions must be allocation-free per frame: reuse
// module-level scratch objects and style literals hoisted out of the loop.
import type { Graphics } from 'pixi.js';
import type { PlayerState, WorldState } from '@sim/state/world';
import type { RuntimeColor } from '../vfx';

export interface OverhaulRenderFrame {
  /** Current sim state (read-only). */
  world: Readonly<WorldState>;
  /** Interpolation factor `[0, 1]` between the previous and current sim tick. */
  alpha: number;
  /** Deterministic VFX clock (frame-rate independent, never wall time). */
  vfxTick: number;
  /** L4d graphics layer in the player-fire stack (cleared before the hooks run; native 540x720 px). */
  g: Graphics;
  /** Render scale (sim px -> native px). */
  scale: number;
  /** Runtime palette (`RUNTIME_COLORS`): every colour drawn must come from here. */
  colors: Readonly<Record<string, RuntimeColor>>;
  /** Accessibility: no strobing / rapid alpha flicker. */
  reducedFlash: boolean;
  /** Accessibility: screen shake is off (treat as reduced motion: no spinning or bobbing flourishes). */
  reducedMotion: boolean;
  /** Bit `p` set when pilot `p` is played on this screen (local co-op: both; online co-op: own seat). */
  localPilotMask: number;
  /** Logical Wing-Pod positions used by the player sprites, indexed by pilot. */
  pods?: readonly ({ x: Float64Array; y: Float64Array } | undefined)[];
}

/** One weapon seat's per-frame Overhaul draw; it filters `frame.world.players` to the pilots flying its weapon. */
export type OverhaulDrawFn = (frame: OverhaulRenderFrame) => void;

/** True when `p` is drawn this frame (Alive or pending a deathbomb) and flies `weaponId`. */
export function pilotFlies(p: Readonly<PlayerState>, weaponId: PlayerState['weaponId']): boolean {
  return p.active && (p.status === 'Alive' || p.status === 'PendingDeathbomb') && p.weaponId === weaponId;
}
