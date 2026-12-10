import { describe, expect, it } from 'vitest';
import { INPUT_BIT as BIT } from '@sim/constants';
import {
  clampVisualRingCenter,
  moveTouchStick,
  startTouchStick,
  touchStickConfigForRing,
} from '@ui/hud/touchStickMath';

describe('touchStickMath — floating + leashed 8-way stick', () => {
  const bounds = { width: 200, height: 220 };
  const config = touchStickConfigForRing(132);

  it('starts neutral anywhere inside the zone so initial touchdown never lurches the ship', () => {
    const start = startTouchStick(24, 30, bounds);
    expect(start.originX).toBe(24);
    expect(start.originY).toBe(30);
    expect(start.directionMask).toBe(0);
    expect(start.sector).toBeNull();
    expect(start.knobX).toBe(0);
    expect(start.knobY).toBe(0);

    // Small thumb jitter inside the deadzone keeps neutral.
    const jitter = moveTouchStick(start, 29, 34, bounds, config);
    expect(jitter.directionMask).toBe(0);
    expect(jitter.sector).toBeNull();
  });

  it('resolves all 8 compass sectors cleanly outside the deadzone', () => {
    const start = startTouchStick(100, 110, bounds);
    const cases: readonly [number, number, number, number][] = [
      [130, 110, 0, BIT.RIGHT],
      [125, 135, 1, BIT.RIGHT | BIT.DOWN],
      [100, 140, 2, BIT.DOWN],
      [75, 135, 3, BIT.DOWN | BIT.LEFT],
      [70, 110, 4, BIT.LEFT],
      [75, 85, 5, BIT.LEFT | BIT.UP],
      [100, 80, 6, BIT.UP],
      [125, 85, 7, BIT.UP | BIT.RIGHT],
    ];
    for (const [x, y, sector, expectedMask] of cases) {
      const next = moveTouchStick(start, x, y, bounds, config);
      expect(next.sector).toBe(sector);
      expect(next.directionMask).toBe(expectedMask);
    }
  });

  it('leashes the floating origin on long drags so reversing direction is immediate', () => {
    const start = startTouchStick(40, 110, bounds);
    // Drag far to the right (120px past origin).
    const draggedRight = moveTouchStick(start, 160, 110, bounds, config);
    expect(draggedRight.directionMask).toBe(BIT.RIGHT);
    expect(draggedRight.originX).toBeGreaterThan(start.originX);
    expect(Math.hypot(draggedRight.knobX, draggedRight.knobY)).toBeCloseTo(config.leashPx, 3);

    // A short flick back left past the leashed origin reverses direction immediately
    // (still well to the right of the original touchdown x=40).
    const reversed = moveTouchStick(
      draggedRight,
      draggedRight.originX - config.deadzonePx - 6,
      110,
      bounds,
      config,
    );
    expect(reversed.originX).toBeGreaterThan(start.originX);
    expect(reversed.directionMask).toBe(BIT.LEFT);
  });

  it('clamps visual ring center safely even on tiny bounds', () => {
    const edge = clampVisualRingCenter(0, 220, bounds, 132);
    expect(edge.x).toBeGreaterThan(0);
    expect(edge.y).toBeLessThan(bounds.height);

    const tiny = clampVisualRingCenter(5, 5, { width: 40, height: 40 }, 132);
    expect(Number.isFinite(tiny.x)).toBe(true);
    expect(Number.isFinite(tiny.y)).toBe(true);
    expect(tiny.x).toBe(20);
    expect(tiny.y).toBe(20);
  });
});
