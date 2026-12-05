import { describe, expect, it } from 'vitest';
import {
  REPEAT_IDLE,
  REPEAT_INITIAL_MS,
  REPEAT_INTERVAL_MS,
  accessibleCursorOwner,
  advanceRepeat,
  createDualCursorState,
  dualCursorReducer,
  isDualCursorComplete,
  mapKeyToIntent,
  resolveLinearNext,
  resolveSpatialNext,
  type NavRect,
  type SpatialCandidate,
} from '@ui/nav/useFocusNav';

/** 3×3 grid of 100×60 cells with 20px gaps; key = row*3+col. */
const cell = (row: number, col: number): NavRect => ({ x: col * 120, y: row * 80, w: 100, h: 60 });
const grid = (disabled: number[] = []): SpatialCandidate<number>[] => {
  const out: SpatialCandidate<number>[] = [];
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) out.push({ key: r * 3 + c, rect: cell(r, c), disabled: disabled.includes(r * 3 + c) });
  return out;
};

describe('resolveSpatialNext', () => {
  it('moves in all four directions from the grid centre', () => {
    const g = grid();
    const centre = cell(1, 1);
    expect(resolveSpatialNext(centre, g, 'up', false)).toBe(1);
    expect(resolveSpatialNext(centre, g, 'down', false)).toBe(7);
    expect(resolveSpatialNext(centre, g, 'left', false)).toBe(3);
    expect(resolveSpatialNext(centre, g, 'right', false)).toBe(5);
  });

  it('returns null at an edge without wrap', () => {
    const g = grid();
    expect(resolveSpatialNext(cell(0, 2), g, 'right', false)).toBeNull();
    expect(resolveSpatialNext(cell(0, 0), g, 'up', false)).toBeNull();
  });

  it('wraps to the opposite edge on the same row/column', () => {
    const g = grid();
    expect(resolveSpatialNext(cell(1, 2), g, 'right', true)).toBe(3);
    expect(resolveSpatialNext(cell(1, 0), g, 'left', true)).toBe(5);
    expect(resolveSpatialNext(cell(0, 1), g, 'up', true)).toBe(7);
    expect(resolveSpatialNext(cell(2, 2), g, 'down', true)).toBe(2);
  });

  it('does not wrap sideways in a single vertical column', () => {
    const col: SpatialCandidate<string>[] = [
      { key: 'a', rect: { x: 0, y: 0, w: 100, h: 30 } },
      { key: 'b', rect: { x: 0, y: 40, w: 100, h: 30 } },
      { key: 'c', rect: { x: 0, y: 80, w: 100, h: 30 } },
    ];
    expect(resolveSpatialNext(col[1]!.rect, col, 'right', true)).toBeNull();
    expect(resolveSpatialNext(col[2]!.rect, col, 'down', true)).toBe('a');
  });

  it('skips disabled items (jumps over them)', () => {
    const g = grid([4]);
    // From (1,0) right: (1,1) disabled → (1,2)
    expect(resolveSpatialNext(cell(1, 0), g, 'right', false)).toBe(5);
    // From (0,1) down: centre disabled → (2,1)
    expect(resolveSpatialNext(cell(0, 1), g, 'down', false)).toBe(7);
  });

  it('weights cross-axis distance 2.5× and honours the ±60° cone', () => {
    const from: NavRect = { x: 0, y: 0, w: 10, h: 10 }; // centre (5,5)
    const cands: SpatialCandidate<string>[] = [
      // far but aligned: primary 200, cross 0 → score 200
      { key: 'aligned', rect: { x: 200, y: 0, w: 10, h: 10 } },
      // near but offset: primary 100, cross 50 → 100 + 125 = 225
      { key: 'offset', rect: { x: 100, y: 50, w: 10, h: 10 } },
    ];
    expect(resolveSpatialNext(from, cands, 'right', false)).toBe('aligned');

    // near & slightly offset beats far aligned: 100 + 2.5*20 = 150 < 200
    const c2 = [...cands, { key: 'near', rect: { x: 100, y: 20, w: 10, h: 10 } }];
    expect(resolveSpatialNext(from, c2, 'right', false)).toBe('near');

    // outside cone: primary 10, cross 100 (≈84°) → ignored even though it's the only one
    const outside: SpatialCandidate<string>[] = [{ key: 'steep', rect: { x: 10, y: 100, w: 10, h: 10 } }];
    expect(resolveSpatialNext(from, outside, 'right', false)).toBeNull();
    // inside cone: primary 100, cross 150 (≈56°) → accepted
    const inside: SpatialCandidate<string>[] = [{ key: 'diag', rect: { x: 100, y: 150, w: 10, h: 10 } }];
    expect(resolveSpatialNext(from, inside, 'right', false)).toBe('diag');
  });
});

describe('resolveLinearNext / repeat / key map', () => {
  it('steps linearly with wrap and disabled skip', () => {
    const dis = (i: number): boolean => i === 1;
    expect(resolveLinearNext(0, 3, 'right', false, dis)).toBe(2);
    expect(resolveLinearNext(2, 3, 'right', false, dis)).toBeNull();
    expect(resolveLinearNext(2, 3, 'down', true, dis)).toBe(0);
    expect(resolveLinearNext(0, 3, 'up', true, dis)).toBe(2);
  });

  it('auto-repeats at 320 ms then every 90 ms', () => {
    let r = advanceRepeat(REPEAT_IDLE, 'down', 1000);
    expect(r.fire).toBe('down');
    r = advanceRepeat(r.state, 'down', 1000 + REPEAT_INITIAL_MS - 1);
    expect(r.fire).toBeNull();
    r = advanceRepeat(r.state, 'down', 1000 + REPEAT_INITIAL_MS);
    expect(r.fire).toBe('down');
    r = advanceRepeat(r.state, 'down', 1000 + REPEAT_INITIAL_MS + REPEAT_INTERVAL_MS - 1);
    expect(r.fire).toBeNull();
    r = advanceRepeat(r.state, 'down', 1000 + REPEAT_INITIAL_MS + REPEAT_INTERVAL_MS);
    expect(r.fire).toBe('down');
    // direction change fires immediately and restarts the initial delay
    r = advanceRepeat(r.state, 'left', 1500);
    expect(r.fire).toBe('left');
    expect(r.state.nextAt).toBe(1500 + REPEAT_INITIAL_MS);
    expect(advanceRepeat(r.state, null, 1600)).toEqual({ state: REPEAT_IDLE, fire: null });
  });

  it('maps confirm/cancel/tab keys', () => {
    for (const k of ['Enter', ' ', 'z', 'Z']) expect(mapKeyToIntent(k)).toBe('confirm');
    for (const k of ['Escape', 'x']) expect(mapKeyToIntent(k)).toBe('cancel');
    expect(mapKeyToIntent('q')).toBe('tabPrev');
    expect(mapKeyToIntent('E')).toBe('tabNext');
    expect(mapKeyToIntent('ArrowLeft')).toBe('left');
    expect(mapKeyToIntent('j', 'secondary')).toBe('left');
    expect(mapKeyToIntent('ArrowLeft', 'secondary')).toBeNull();
  });
});

describe('DualCursorState reducer', () => {
  /** Retrofit picker: 3 cards in a row. */
  const row: NavRect[] = [0, 1, 2].map((i) => ({ x: i * 120, y: 0, w: 100, h: 140 }));

  it('starts P1 on the first card and P2 on the last', () => {
    const s = createDualCursorState({ itemCount: 3 });
    expect(s.p1.index).toBe(0);
    expect(s.p2.index).toBe(2);
    expect(isDualCursorComplete(s)).toBe(false);
  });

  it('P1 and P2 navigate independently without interference', () => {
    let s = createDualCursorState({ itemCount: 3 });
    s = dualCursorReducer(s, { type: 'navigate', player: 'p1', dir: 'right', layout: row });
    expect(s.p1.index).toBe(1);
    expect(s.p2.index).toBe(2);
    s = dualCursorReducer(s, { type: 'navigate', player: 'p2', dir: 'left', layout: row });
    expect(s.p1.index).toBe(1);
    expect(s.p2.index).toBe(1); // both may hover the same card
    s = dualCursorReducer(s, { type: 'navigate', player: 'p2', dir: 'right' }); // linear fallback
    s = dualCursorReducer(s, { type: 'navigate', player: 'p2', dir: 'right' }); // wraps
    expect(s.p2.index).toBe(0);
    expect(s.p1.index).toBe(1);
    // pointer hover moves only the assigned player
    s = dualCursorReducer(s, { type: 'setIndex', player: 'p1', index: 2 });
    expect(s.p1.index).toBe(2);
    expect(s.p2.index).toBe(0);
  });

  it('a confirmed pilot is locked while the other keeps navigating; cancel unlocks', () => {
    let s = createDualCursorState({ itemCount: 3 });
    s = dualCursorReducer(s, { type: 'confirm', player: 'p1' });
    const locked = dualCursorReducer(s, { type: 'navigate', player: 'p1', dir: 'right', layout: row });
    expect(locked.p1.index).toBe(0);
    s = dualCursorReducer(locked, { type: 'navigate', player: 'p2', dir: 'left', layout: row });
    expect(s.p2.index).toBe(1);
    expect(accessibleCursorOwner(s)).toBe('p2');
    s = dualCursorReducer(s, { type: 'cancel', player: 'p1' });
    expect(s.p1.confirmed).toBe(false);
    expect(s.p1.choice).toBeNull();
    expect(accessibleCursorOwner(s)).toBe('p1');
  });

  it('supports simultaneous same-frame confirmation of different cards', () => {
    let s = createDualCursorState({ itemCount: 3, exclusive: true });
    s = dualCursorReducer(s, {
      type: 'batch',
      actions: [
        { type: 'navigate', player: 'p1', dir: 'right', layout: row },
        { type: 'navigate', player: 'p2', dir: 'right', layout: row }, // wraps 2 → 0
        { type: 'confirm', player: 'p1' },
        { type: 'confirm', player: 'p2' },
      ],
    });
    expect(s.p1).toMatchObject({ confirmed: true, choice: 1 });
    expect(s.p2).toMatchObject({ confirmed: true, choice: 0 });
    expect(isDualCursorComplete(s)).toBe(true);
  });

  it('exclusive mode rejects the same card in one frame (P1 wins deterministically)', () => {
    let s = createDualCursorState({ itemCount: 3, exclusive: true });
    s = dualCursorReducer(s, { type: 'setIndex', player: 'p2', index: 0 });
    s = dualCursorReducer(s, {
      type: 'batch',
      actions: [
        { type: 'confirm', player: 'p1' },
        { type: 'confirm', player: 'p2' },
      ],
    });
    expect(s.p1.choice).toBe(0);
    expect(s.p2.confirmed).toBe(false);
    // non-exclusive allows both pilots the same retrofit
    let t = createDualCursorState({ itemCount: 3 });
    t = dualCursorReducer(t, { type: 'setIndex', player: 'p2', index: 0 });
    t = dualCursorReducer(t, { type: 'batch', actions: [{ type: 'confirm', player: 'p1' }, { type: 'confirm', player: 'p2' }] });
    expect(isDualCursorComplete(t)).toBe(true);
  });

  it('auto-confirms a SittingOut P2 and ignores its input', () => {
    let s = createDualCursorState({ itemCount: 3, p2SittingOut: true });
    expect(s.p2).toMatchObject({ confirmed: true, autoConfirmed: true, sittingOut: true, choice: 2 });
    expect(accessibleCursorOwner(s)).toBe('p1');
    const before = s;
    s = dualCursorReducer(s, { type: 'navigate', player: 'p2', dir: 'left', layout: row });
    s = dualCursorReducer(s, { type: 'cancel', player: 'p2' });
    expect(s).toBe(before);
    expect(isDualCursorComplete(s)).toBe(false);
    s = dualCursorReducer(s, { type: 'confirm', player: 'p1' });
    expect(isDualCursorComplete(s)).toBe(true);
  });

  it('auto-confirms when a pilot is downed mid-pick and frees them on rejoin', () => {
    let s = createDualCursorState({ itemCount: 3, exclusive: true });
    s = dualCursorReducer(s, { type: 'setIndex', player: 'p2', index: 0 });
    s = dualCursorReducer(s, { type: 'confirm', player: 'p1' }); // P1 takes card 0
    s = dualCursorReducer(s, { type: 'setSittingOut', player: 'p2', sittingOut: true });
    expect(s.p2).toMatchObject({ confirmed: true, autoConfirmed: true, choice: 1 }); // skips taken card 0
    expect(isDualCursorComplete(s)).toBe(true);
    s = dualCursorReducer(s, { type: 'setSittingOut', player: 'p2', sittingOut: false });
    expect(s.p2).toMatchObject({ confirmed: false, autoConfirmed: false, sittingOut: false, choice: null });
  });

  it('resets cleanly on reroll (and re-applies autoConfirm)', () => {
    let s = createDualCursorState({ itemCount: 3, p2SittingOut: true });
    s = dualCursorReducer(s, { type: 'navigate', player: 'p1', dir: 'right', layout: row });
    s = dualCursorReducer(s, { type: 'confirm', player: 'p1' });
    expect(isDualCursorComplete(s)).toBe(true);
    const gen = s.generation;
    s = dualCursorReducer(s, { type: 'reset', itemCount: 4, disabled: [true, false, false, false] });
    expect(s.generation).toBe(gen + 1);
    expect(s.itemCount).toBe(4);
    expect(s.p1).toMatchObject({ index: 1, confirmed: false, choice: null, autoConfirmed: false });
    expect(s.p2).toMatchObject({ index: 3, confirmed: true, autoConfirmed: true, sittingOut: true, choice: 3 });
    expect(isDualCursorComplete(s)).toBe(false);
  });

  it('never lands on or confirms disabled cards', () => {
    let s = createDualCursorState({ itemCount: 3, disabled: [false, true, false] });
    s = dualCursorReducer(s, { type: 'navigate', player: 'p1', dir: 'right', layout: row });
    expect(s.p1.index).toBe(2);
    s = dualCursorReducer(s, { type: 'setIndex', player: 'p2', index: 1 });
    expect(s.p2.index).toBe(2);
  });
});
