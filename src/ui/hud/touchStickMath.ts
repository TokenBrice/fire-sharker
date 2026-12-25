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
}

export interface TouchStickState {
  /** Logical origin in pad coordinates. Captured drags can carry it outside the pad. */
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

/** Derives a responsive leash radius from the rendered ring diameter. */
export function touchStickConfigForRing(ringDiameterPx: number): TouchStickConfig {
  const safeRing = Number.isFinite(ringDiameterPx) && ringDiameterPx > 0 ? ringDiameterPx : 132;
  const leashPx = clamp(Math.round(safeRing * 0.27), 28, 42);
  return {
    deadzonePx: DEFAULT_TOUCH_STICK_DEADZONE_PX,
    leashPx,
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

function sectorFor(dx: number, dy: number): number {
  return (Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) + 8) % 8;
}

/** Slide the anchor along the drag vector only. Clamping either axis here changes the heading at edges. */
export function moveTouchStick(
  prev: TouchStickState,
  localX: number,
  localY: number,
  _bounds: TouchStickBounds,
  config: TouchStickConfig,
): TouchStickState {
  const dx = localX - prev.originX;
  const dy = localY - prev.originY;
  const dist = Math.hypot(dx, dy);
  const leashed = dist > config.leashPx;
  const scale = leashed ? config.leashPx / dist : 1;
  const knobX = dx * scale;
  const knobY = dy * scale;
  const sector = dist < config.deadzonePx ? null : sectorFor(dx, dy);
  return {
    originX: leashed ? localX - knobX : prev.originX,
    originY: leashed ? localY - knobY : prev.originY,
    knobX,
    knobY,
    sector,
    directionMask: sector === null ? 0 : TOUCH_STICK_DIRECTIONS[sector]!,
  };
}

// Experimental relative pad. Budget commands in thumb space so the sim still controls
// distance per tick (chassis, Precision Dodge, Strafe Rails and other modifiers).
const TRAVEL_PER_TICK = 2; // CSS px
export const MAX_TRAVEL_TICKS = 12;
const SECTOR_UNIT_X = [1, Math.SQRT1_2, 0, -Math.SQRT1_2, -1, -Math.SQRT1_2, 0, Math.SQRT1_2] as const;
const SECTOR_UNIT_Y = [0, Math.SQRT1_2, 1, Math.SQRT1_2, 0, -Math.SQRT1_2, -1, -Math.SQRT1_2] as const;

/** One instance per contact. Dropping the contact discards all unconsumed travel. */
export class RelativeTravel {
  private dx = 0;
  private dy = 0;

  constructor(private x: number, private y: number) {}

  move(x: number, y: number): void {
    const dx = x - this.x;
    const dy = y - this.y;
    // Accumulate slow motion against the last accepted point, ignoring tremor.
    if (Math.hypot(dx, dy) < TRAVEL_PER_TICK) return;
    this.x = x;
    this.y = y;
    // A reversal or a sharp turn must not fight the previous swipe's backlog.
    if (dx * this.dx + dy * this.dy <= 0) {
      this.dx = 0;
      this.dy = 0;
    }
    this.dx += dx;
    this.dy += dy;
    const scale = Math.min(1, (MAX_TRAVEL_TICKS * TRAVEL_PER_TICK) / Math.hypot(this.dx, this.dy));
    this.dx *= scale;
    this.dy *= scale;
  }

  consume(): number {
    const distance = Math.hypot(this.dx, this.dy);
    if (distance < TRAVEL_PER_TICK / 2) return 0;
    const sector = sectorFor(this.dx, this.dy);
    const ux = SECTOR_UNIT_X[sector]!;
    const uy = SECTOR_UNIT_Y[sector]!;
    // Subtract only the emitted direction vector so shallow drags carry their minor-axis remainder.
    const step = Math.min(TRAVEL_PER_TICK, this.dx * ux + this.dy * uy);
    this.dx -= ux * step;
    this.dy -= uy * step;
    return TOUCH_STICK_DIRECTIONS[sector]!;
  }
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
