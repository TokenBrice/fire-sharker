// Pure floating + leashed 8-way virtual joystick math for solo touch flight.
// Zero DOM/React imports so Vitest can test deadzone, sectoring, clamping and leash reversal directly.
import { INPUT_BIT as BIT } from '@sim/constants';

export const TOUCH_STICK_DIRECTIONS = [
  BIT.RIGHT,
  BIT.RIGHT | BIT.DOWN,
  BIT.DOWN,
  BIT.DOWN | BIT.LEFT,
  BIT.LEFT,
  BIT.LEFT | BIT.UP,
  BIT.UP,
  BIT.UP | BIT.RIGHT,
] as const;

export interface TouchStickBounds {
  readonly width: number;
  readonly height: number;
}

export interface TouchStickConfig {
  /** Minimum drag distance (CSS px) before an 8-way direction engages. */
  readonly deadzonePx: number;
  /** Maximum knob travel / leash distance (CSS px) before the floating origin slides with the thumb. */
  readonly leashPx: number;
  /** Minimum margin (CSS px) kept between the floating origin and the zone boundary when leashing. */
  readonly edgeMarginPx: number;
}

export interface TouchStickState {
  /** Logical origin inside the touch zone (CSS px from top-left). */
  readonly originX: number;
  readonly originY: number;
  /** Visual offset of the thumb puck relative to the floating ring center (CSS px). */
  readonly knobX: number;
  readonly knobY: number;
  /** Active 8-way sector (0=E, 1=SE, 2=S, 3=SW, 4=W, 5=NW, 6=N, 7=NE), or null inside deadzone. */
  readonly sector: number | null;
  /** Resulting sim direction bitmask (0 inside deadzone). */
  readonly directionMask: number;
}

export const DEFAULT_TOUCH_STICK_DEADZONE_PX = 11;

function clamp(v: number, lo: number, hi: number): number {
  if (hi < lo) return (lo + hi) / 2;
  return v < lo ? lo : v > hi ? hi : v;
}

/** Derives responsive leash and edge-margin radii from the rendered ring diameter. */
export function touchStickConfigForRing(ringDiameterPx: number): TouchStickConfig {
  const safeRing = Number.isFinite(ringDiameterPx) && ringDiameterPx > 0 ? ringDiameterPx : 132;
  const leashPx = clamp(Math.round(safeRing * 0.27), 28, 42);
  const edgeMarginPx = Math.round(safeRing * 0.3);
  return {
    deadzonePx: DEFAULT_TOUCH_STICK_DEADZONE_PX,
    leashPx,
    edgeMarginPx,
  };
}

/** Anchors a new floating stick neutral right under the initial touch point inside the zone. */
export function startTouchStick(
  localX: number,
  localY: number,
  bounds: TouchStickBounds,
): TouchStickState {
  const originX = clamp(localX, 0, Math.max(0, bounds.width));
  const originY = clamp(localY, 0, Math.max(0, bounds.height));
  return {
    originX,
    originY,
    knobX: 0,
    knobY: 0,
    sector: null,
    directionMask: 0,
  };
}

/**
 * Updates the floating stick on pointer move:
 * - Deadzone (< deadzonePx) holds neutral so small thumb jitter never lurches the plane.
 * - Dragging past leashPx pulls the origin along behind the thumb (clamped inside the zone),
 *   so reversing direction to dodge bullets stays instantaneous no matter how far the thumb traveled.
 */
export function moveTouchStick(
  prev: TouchStickState,
  localX: number,
  localY: number,
  bounds: TouchStickBounds,
  config: TouchStickConfig,
): TouchStickState {
  let originX = prev.originX;
  let originY = prev.originY;
  let dx = localX - originX;
  let dy = localY - originY;
  let dist = Math.hypot(dx, dy);

  if (dist > config.leashPx && dist > 0) {
    const marginX = Math.min(config.edgeMarginPx, Math.max(0, bounds.width / 2 - 1));
    const marginY = Math.min(config.edgeMarginPx, Math.max(0, bounds.height / 2 - 1));
    const pull = (dist - config.leashPx) / dist;
    originX = clamp(originX + dx * pull, marginX, bounds.width - marginX);
    originY = clamp(originY + dy * pull, marginY, bounds.height - marginY);
    dx = localX - originX;
    dy = localY - originY;
    dist = Math.hypot(dx, dy);
  }

  const knobScale = dist > config.leashPx && dist > 0 ? config.leashPx / dist : 1;
  const knobX = dx * knobScale;
  const knobY = dy * knobScale;

  if (dist < config.deadzonePx) {
    return {
      originX,
      originY,
      knobX,
      knobY,
      sector: null,
      directionMask: 0,
    };
  }

  const sector = (Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) + 8) % 8;
  return {
    originX,
    originY,
    knobX,
    knobY,
    sector,
    directionMask: TOUCH_STICK_DIRECTIONS[sector]!,
  };
}

/** Clamps the visual ring center inside the touch zone so the graphic stays legible near screen edges. */
export function clampVisualRingCenter(
  originX: number,
  originY: number,
  bounds: TouchStickBounds,
  ringDiameterPx: number,
): { readonly x: number; readonly y: number } {
  const half = Math.max(16, ringDiameterPx * 0.5 + 4);
  const padX = Math.min(half, Math.max(0, bounds.width / 2));
  const padY = Math.min(half, Math.max(0, bounds.height / 2));
  return {
    x: clamp(originX, padX, Math.max(padX, bounds.width - padX)),
    y: clamp(originY, padY, Math.max(padY, bounds.height - padY)),
  };
}
