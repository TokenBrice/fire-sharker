import { describe, expect, it } from 'vitest';
import { INPUT_BIT as BIT } from '@sim/constants';
import {
  MAX_TRAVEL_TICKS,
  RelativeTravel,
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

  it('never steers off-axis at any edge, in either direction, including past pointer capture bounds', () => {
    const pad = { width: 188, height: 192 };
    expect(config.leashPx).toBe(36);
    for (const horizontal of [true, false]) {
      for (const near of [true, false]) {
        for (const sign of [1, -1]) {
          const edge = near ? 8 : (horizontal ? pad.height : pad.width) - 8;
          const start = sign > 0 ? 40 : (horizontal ? pad.width : pad.height) - 40;
          const direction = horizontal ? (sign > 0 ? BIT.RIGHT : BIT.LEFT) : (sign > 0 ? BIT.DOWN : BIT.UP);
          let state = startTouchStick(horizontal ? start : edge, horizontal ? edge : start, pad);
          // Includes the reported (40,8) → (76,8) → (77,8) transition.
          for (const distance of [36, 37, 120, 256]) {
            const pos = start + distance * sign;
            state = moveTouchStick(state, horizontal ? pos : edge, horizontal ? edge : pos, pad, config);
            expect(state.directionMask).toBe(direction);
            expect(horizontal ? state.originY : state.originX).toBe(edge);
            expect(horizontal ? state.knobY : state.knobX).toBe(0);
            const ring = clampVisualRingCenter(state.originX, state.originY, pad, 132);
            expect(ring.x).toBeGreaterThanOrEqual(70);
            expect(ring.x).toBeLessThanOrEqual(pad.width - 70);
            expect(ring.y).toBeGreaterThanOrEqual(70);
            expect(ring.y).toBeLessThanOrEqual(pad.height - 70);
          }
        }
      }
    }
  });

  it('follows a diagonal across a corner, then reverses outside the pad', () => {
    const start = startTouchStick(65, 65, bounds);
    const nw = moveTouchStick(start, -80, -80, bounds, config);
    expect(nw.directionMask).toBe(BIT.LEFT | BIT.UP);
    expect(nw.originX).toBeCloseTo(-80 + config.leashPx / Math.SQRT2);
    expect(nw.originY).toBeCloseTo(nw.originX);
    expect(moveTouchStick(nw, -40, -40, bounds, config).directionMask).toBe(BIT.RIGHT | BIT.DOWN);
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

describe('relative steering', () => {
  it('accumulates small drags, consumes only their distance and settles while held', () => {
    const travel = new RelativeTravel(10, 10);
    travel.move(10, 11);
    expect(travel.consume()).toBe(0);
    travel.move(10, 12);
    expect(travel.consume()).toBe(BIT.DOWN);
    expect(travel.consume()).toBe(0);
    travel.move(16, 12);
    expect(Array.from({ length: 4 }, () => travel.consume())).toEqual([BIT.RIGHT, BIT.RIGHT, BIT.RIGHT, 0]);
  });

  it('caps a large swipe in every sector and discards the backlog on reversal', () => {
    for (const [x, y, mask] of [
      [0, -1, BIT.UP], [0, 1, BIT.DOWN], [-1, 0, BIT.LEFT], [1, 0, BIT.RIGHT],
      [1, 1, BIT.RIGHT | BIT.DOWN], [-1, 1, BIT.LEFT | BIT.DOWN],
      [1, -1, BIT.RIGHT | BIT.UP], [-1, -1, BIT.LEFT | BIT.UP],
    ] as const) {
      const travel = new RelativeTravel(0, 0);
      travel.move(x * 500, y * 500);
      for (let i = 0; i < MAX_TRAVEL_TICKS; i++) expect(travel.consume()).toBe(mask);
      expect(travel.consume()).toBe(0);
    }
    const travel = new RelativeTravel(0, 0);
    travel.move(100, 0);
    expect(travel.consume()).toBe(BIT.RIGHT);
    travel.move(96, 0);
    expect(travel.consume()).toBe(BIT.LEFT);
    travel.move(96, -4);
    expect(travel.consume()).toBe(BIT.UP);
  });

  it('carries minor-axis remainder on shallow drags instead of collapsing onto a cardinal axis', () => {
    const travel = new RelativeTravel(0, 0);
    travel.move(20, 4); // ~11.3° below East (inside the East cardinal sector)
    const ticks: number[] = [];
    for (let i = 0; i < 20; i++) {
      const m = travel.consume();
      if (m === 0) break;
      ticks.push(m);
    }
    expect(ticks.length).toBeGreaterThan(0);
    expect(ticks.some((m) => m === BIT.RIGHT)).toBe(true);
    expect(ticks.some((m) => m === (BIT.RIGHT | BIT.DOWN))).toBe(true);
    expect(travel.consume()).toBe(0);
  });
});
