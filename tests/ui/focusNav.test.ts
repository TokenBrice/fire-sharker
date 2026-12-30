// @vitest-environment jsdom
import { StrictMode, act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_SOURCES,
  KEYBOARD_PRIMARY,
  gamepadSource,
  useDualCursorNav,
  useFocusNav,
  type FocusNavOptions,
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
  focusNavAccepts,
  isLinuxXboxRawPad,
  isXboxRawPad,
  resolveZonedNext,
  type NavRect,
  type SpatialCandidate,
  type ZoneLinks,
  type ZonedCandidate,
} from '@ui/nav/useFocusNav';
import { isLinuxXboxRawPad as platformIsLinuxXboxRawPad } from '@platform/inputPoller';
import { INITIAL_MODALITY, POINTER_TRAVEL_PX, detectPadFamily, dispatchModality, getModality, modalityReducer, resetInputModality } from '@ui/nav/inputModality';
import { createFakePad, installFakeRafAndPads } from './hudFixture';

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
  /** Refit Bay: 3 cards in a row. */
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
    // non-exclusive allows both pilots the same card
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

// ─────────────────────────────────────────────────────────────────────────────
// v0.2 zoned spatial nav · input modality · intent filtering
// ─────────────────────────────────────────────────────────────────────────────

/** Title-like layout: top bar (2 buttons, top-right) · deck row (4 cards) · checkpoint row (1 button). */
const R = (x: number, y: number, w = 200, h = 300): NavRect => ({ x, y, w, h });
const TOP_A = 10;
const TOP_B = 11;
const CHECK = 20;
const layout = (disabled: readonly number[] = []): ZonedCandidate<number>[] => [
  { key: TOP_A, rect: R(800, 0, 60, 30), zone: 'top', disabled: disabled.includes(TOP_A) },
  { key: TOP_B, rect: R(880, 0, 60, 30), zone: 'top', disabled: disabled.includes(TOP_B) },
  ...[0, 1, 2, 3].map((k) => ({ key: k, rect: R(k * 220, 100), zone: 'deck', disabled: disabled.includes(k) })),
  { key: CHECK, rect: R(0, 460, 300, 40), zone: 'checkpoint', disabled: disabled.includes(CHECK) },
];
const LINKS: ZoneLinks = {
  top: { down: 'deck' },
  deck: { up: 'top', down: 'checkpoint' },
  checkpoint: { up: 'deck' },
};
const rectOf = (key: number): NavRect => layout().find((c) => c.key === key)!.rect;
const move = (from: number, dir: 'up' | 'down' | 'left' | 'right', extra: Partial<Parameters<typeof resolveZonedNext<number>>[0]> = {}) => {
  const zone = layout().find((c) => c.key === from)!.zone;
  return resolveZonedNext<number>({ current: from, currentRect: rectOf(from), currentZone: zone, candidates: layout(), dir, zoneLinks: LINKS, ...extra });
};

describe('resolveZonedNext (zones + links, never a global teleport)', () => {
  it('moves spatially inside the current zone first', () => {
    expect(move(1, 'right')).toEqual({ next: 2, crossedZone: null, blocked: false });
    expect(move(2, 'left')).toEqual({ next: 1, crossedZone: null, blocked: false });
  });

  it('no-teleport regression: → on the last deck card is blocked instead of jumping to the top bar', () => {
    const r = move(3, 'right');
    expect(r.next).toBeNull();
    expect(r.blocked).toBe(true);
    // ← on the first card likewise stays put (no wrap by default).
    expect(move(0, 'left').blocked).toBe(true);
  });

  it('wraps a row only when the zone opts into rowWrap', () => {
    expect(move(3, 'right', { rowWrap: ['deck'] }).next).toBe(0);
    expect(move(0, 'left', { rowWrap: ['deck'] }).next).toBe(3);
  });

  it('follows zoneLinks across zones and falls back to the nearest item when nothing lies in the cone', () => {
    // From the far-left card, nothing in the top bar lies inside the ±60° up-cone → nearest top item.
    expect(move(0, 'up')).toEqual({ next: TOP_A, crossedZone: 'top', blocked: false });
    expect(move(3, 'down')).toEqual({ next: CHECK, crossedZone: 'checkpoint', blocked: false });
    expect(move(CHECK, 'up').crossedZone).toBe('deck');
  });

  it('restores the last-focused item when re-entering a zone', () => {
    const lastByZone = new Map<string, number>([['deck', 2]]);
    expect(move(CHECK, 'up', { lastByZone })).toEqual({ next: 2, crossedZone: 'deck', blocked: false });
    expect(move(TOP_B, 'down', { lastByZone }).next).toBe(2);
  });

  it('ignores a remembered item that became disabled, and skips disabled targets', () => {
    const lastByZone = new Map<string, number>([['deck', 2]]);
    const r = resolveZonedNext<number>({
      current: CHECK,
      currentRect: rectOf(CHECK),
      currentZone: 'checkpoint',
      candidates: layout([2]),
      dir: 'up',
      zoneLinks: LINKS,
      lastByZone,
    });
    expect(r.next).not.toBe(2);
    expect(r.crossedZone).toBe('deck');
  });

  it('hops over empty zones along the same direction', () => {
    const links: ZoneLinks = { checkpoint: { up: 'ghost' }, ghost: { up: 'deck' }, deck: { up: 'top' } };
    const r = resolveZonedNext<number>({
      current: CHECK,
      currentRect: rectOf(CHECK),
      currentZone: 'checkpoint',
      candidates: layout(),
      dir: 'up',
      zoneLinks: links,
    });
    expect(r.crossedZone).toBe('deck');
    expect([0, 1]).toContain(r.next);
  });

  it('is blocked (never teleports) when the zone has no link in that direction', () => {
    expect(move(TOP_A, 'up')).toEqual({ next: null, crossedZone: null, blocked: true });
    expect(move(CHECK, 'down').blocked).toBe(true);
  });

  it('a cyclic link graph terminates', () => {
    const cyc: ZoneLinks = { a: { up: 'b' }, b: { up: 'a' } };
    const r = resolveZonedNext<number>({ current: 1, currentRect: R(0, 0), currentZone: 'a', candidates: [{ key: 1, rect: R(0, 0), zone: 'a' }], dir: 'up', zoneLinks: cyc });
    expect(r.blocked).toBe(true);
  });
});

describe('input modality reducer (pointer-modality guard)', () => {
  it('keyboard nav owns focus until the pointer really travels', () => {
    let s = modalityReducer(INITIAL_MODALITY, { type: 'nav', source: 'keyboard' });
    expect(s.modality).toBe('keyboard');
    // First sample after a nav intent only anchors (a stationary cursor under a card must not steal focus).
    s = modalityReducer(s, { type: 'pointerMove', x: 100, y: 100 });
    expect(s.modality).toBe('keyboard');
    expect(s.anchor).toEqual({ x: 100, y: 100 });
    // Sub-threshold jitter (layout shift / scroll) stays keyboard.
    s = modalityReducer(s, { type: 'pointerMove', x: 100 + POINTER_TRAVEL_PX - 1, y: 101 });
    expect(s.modality).toBe('keyboard');
    // Real travel hands focus to the pointer.
    s = modalityReducer(s, { type: 'pointerMove', x: 120, y: 100 });
    expect(s.modality).toBe('pointer');
    // The next keyboard intent takes it back and clears the anchor.
    s = modalityReducer(s, { type: 'nav', source: 'keyboard' });
    expect(s).toMatchObject({ modality: 'keyboard', anchor: null });
  });

  it('a click switches to pointer immediately; gamepad intents detect the pad family', () => {
    expect(modalityReducer(INITIAL_MODALITY, { type: 'pointerDown', x: 1, y: 1 }).modality).toBe('pointer');
    const pad = modalityReducer(INITIAL_MODALITY, { type: 'nav', source: 'gamepad', padId: 'DualSense Wireless Controller (STANDARD GAMEPAD Vendor: 054c)' });
    expect(pad).toMatchObject({ modality: 'gamepad', padFamily: 'ps' });
    expect(detectPadFamily('Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e)')).toBe('xbox');
    expect(detectPadFamily('8BitDo SN30 Pro')).toBe('generic');
  });

  it('is referentially stable for no-op events', () => {
    const s = modalityReducer(INITIAL_MODALITY, { type: 'nav', source: 'keyboard' });
    expect(modalityReducer(s, { type: 'nav', source: 'keyboard' })).toBe(s);
  });
});

describe('focusNavAccepts / extended key map', () => {
  it('ignoreEscapeCancel drops Escape (owned by the InputPoller pause toggle) but keeps X and pad B', () => {
    const o = { ignoreEscapeCancel: true };
    expect(focusNavAccepts(o, 'cancel', 'Escape')).toBe(false);
    expect(focusNavAccepts(o, 'cancel', 'x')).toBe(true);
    expect(focusNavAccepts(o, 'cancel', null)).toBe(true);
    expect(focusNavAccepts({}, 'cancel', 'Escape')).toBe(true);
  });

  it('extra intents are only consumed when a handler exists', () => {
    expect(focusNavAccepts({}, 'alt', 'c')).toBe(false);
    expect(focusNavAccepts({ onAlt: () => undefined }, 'alt', 'c')).toBe(true);
    expect(focusNavAccepts({}, 'pageNext', 'PageDown')).toBe(false);
    expect(focusNavAccepts({ onPage: () => undefined }, 'pageNext', 'PageDown')).toBe(true);
    expect(focusNavAccepts({}, 'confirm', 'Enter')).toBe(true);
  });

  it('maps the v0.2 menu keys', () => {
    expect(mapKeyToIntent('c')).toBe('alt');
    expect(mapKeyToIntent('v')).toBe('alt2');
    expect(mapKeyToIntent('PageUp')).toBe('pagePrev');
    expect(mapKeyToIntent('PageDown')).toBe('pageNext');
  });
});

describe('single-focus menus accept ANY connected gamepad slot (0..3)', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('defaults to the primary keyboard + every pad slot 0..3', () => {
    expect(DEFAULT_SOURCES).toEqual([KEYBOARD_PRIMARY, gamepadSource(0), gamepadSource(1), gamepadSource(2), gamepadSource(3)]);
  });

  it('slot 0 empty, controller at slot 1: D-pad moves the cursor and A confirms', async () => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    const { pads, frames } = installFakeRafAndPads();

    const onConfirm = vi.fn();
    function Menu() {
      const nav = useFocusNav({ itemCount: 3, onConfirm });
      return createElement(
        'div',
        null,
        [0, 1, 2].map((i) => createElement('button', { key: i, type: 'button', 'data-testid': `item-${i}`, ...nav.getItemProps(i) }, `item ${i}`)),
      );
    }
    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);
    act(() => root.render(createElement(Menu)));
    const focused = (): string | null => host.querySelector('[data-focused="true"]')?.getAttribute('data-testid') ?? null;
    // jsdom has no layout: stack the three items vertically for the spatial resolver.
    host.querySelectorAll('button').forEach((el, i) => {
      el.getBoundingClientRect = () => ({ x: 0, y: i * 40, left: 0, top: i * 40, width: 100, height: 30, right: 100, bottom: i * 40 + 30, toJSON: () => ({}) }) as DOMRect;
    });
    try {
      expect(focused()).toBe('item-0');
      pads[1] = createFakePad(1, []); // the only controller, enumerated at slot 1
      await frames(2);
      pads[1] = createFakePad(1, [13]); // D-pad down
      await frames(1);
      expect(focused()).toBe('item-1');
      pads[1] = createFakePad(1, []);
      await frames(1);
      pads[1] = createFakePad(1, [0]); // A
      await frames(1);
      expect(onConfirm).toHaveBeenCalledWith(1);
    } finally {
      act(() => root.unmount());
      host.remove();
    }
  });

  it('v0.5 Linux Xbox raw-evdev pad navigates via axes[6..7] D-pad hat, maps button 7 -> start, and ignores Back/Start for paging', async () => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    const { pads, frames } = installFakeRafAndPads();
    const makeRawXboxPad = (pressed: readonly number[], hatX = 0, hatY = 0): Gamepad =>
      ({
        index: 0,
        id: 'Microsoft X-Box One pad (xpad)',
        connected: true,
        mapping: '',
        buttons: Array.from({ length: 11 }, (_, b) => ({ pressed: pressed.includes(b), touched: false, value: pressed.includes(b) ? 1 : 0 })),
        axes: [0, 0, -1, 0, 0, -1, hatX, hatY],
        timestamp: 0,
      }) as unknown as Gamepad;
    const stdPad = {
      mapping: 'standard',
      id: 'Microsoft X-Box One pad',
      axes: [0, 0, 0, 0],
      buttons: Array.from({ length: 16 }, () => ({ pressed: false, touched: false, value: 0 })),
    } as unknown as Gamepad;
    expect(isXboxRawPad(makeRawXboxPad([]))).toBe(true);
    expect(isXboxRawPad(stdPad)).toBe(false);

    const onConfirm = vi.fn();
    const onStart = vi.fn();
    const onPage = vi.fn();
    function GridMenu() {
      const nav = useFocusNav({ itemCount: 4, onConfirm, onStart, onPage });
      return createElement(
        'div',
        null,
        [0, 1, 2, 3].map((i) => createElement('button', { key: i, type: 'button', 'data-testid': `g-${i}`, ...nav.getItemProps(i) }, `g ${i}`)),
      );
    }
    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);
    act(() => root.render(createElement(GridMenu)));
    const focused = (): string | null => host.querySelector('[data-focused="true"]')?.getAttribute('data-testid') ?? null;
    // 2×2 grid layout for all 4 directions via hat axes[6..7]
    const coords = [
      [0, 0],
      [120, 0],
      [0, 60],
      [120, 60],
    ] as const;
    host.querySelectorAll('button').forEach((el, i) => {
      const [x, y] = coords[i]!;
      el.getBoundingClientRect = () => ({ x, y, left: x, top: y, width: 100, height: 40, right: x + 100, bottom: y + 40, toJSON: () => ({}) }) as DOMRect;
    });
    try {
      expect(focused()).toBe('g-0');
      pads[0] = makeRawXboxPad([], 0, 0);
      await frames(2);

      // Hat right (axes[6] = +1) -> g-1
      pads[0] = makeRawXboxPad([], 1, 0);
      await frames(1);
      expect(focused()).toBe('g-1');

      // Hat down (axes[7] = +1) -> g-3
      pads[0] = makeRawXboxPad([], 0, 1);
      await frames(1);
      expect(focused()).toBe('g-3');

      // Hat left (axes[6] = -1) -> g-2
      pads[0] = makeRawXboxPad([], -1, 0);
      await frames(1);
      expect(focused()).toBe('g-2');

      // Hat up (axes[7] = -1) -> g-0
      pads[0] = makeRawXboxPad([], 0, -1);
      await frames(1);
      expect(focused()).toBe('g-0');

      // Release hat, press Back (btn 6) -> MUST NOT trigger pagePrev!
      pads[0] = makeRawXboxPad([6], 0, 0);
      await frames(1);
      expect(onPage).not.toHaveBeenCalled();

      // Press raw Start (btn 7) -> triggers onStart (mapped to logical 9) and NOT pageNext!
      pads[0] = makeRawXboxPad([7], 0, 0);
      await frames(1);
      expect(onStart).toHaveBeenCalledTimes(1);
      expect(onPage).not.toHaveBeenCalled();
    } finally {
      act(() => root.unmount());
      host.remove();
    }
  });

  it('strictly locks UI isLinuxXboxRawPad parity with platform inputPoller and rejects 8BitDo/SteelSeries/non-Xbox raw pads', () => {
    const mk = (mapping: string | undefined, buttonCount: number, axisCount: number, id?: string) => ({
      ...(mapping !== undefined ? { mapping } : {}),
      ...(id !== undefined ? { id } : {}),
      buttons: Array.from({ length: buttonCount }, () => ({ pressed: false, touched: false, value: 0 })),
      axes: Array.from({ length: axisCount }, () => 0),
    });

    const cases: readonly (readonly [string, ReturnType<typeof mk>, boolean])[] = [
      ['11-btn Xbox One (xpad)', mk('', 11, 8, 'Microsoft X-Box One pad (xpad)'), true],
      ['15-btn Xbox 360 Wireless Receiver', mk('', 15, 8, '045e-0719-Xbox 360 Wireless Receiver'), true],
      ['Vendor 045e only', mk('', 11, 8, '045e-028e'), true],
      ['XInput token', mk('', 11, 8, 'Generic XInput Pad'), true],
      ['8BitDo SN30 Pro+ (8 axes, 15 btns)', mk('', 15, 8, '2dc8-6101-8BitDo SN30 Pro+'), false],
      ['SteelSeries Stratus Duo (8 axes, 15 btns)', mk('', 15, 8, 'SteelSeries Stratus Duo'), false],
      ['Honeycomb false-positive (bare one)', mk('', 15, 8, 'Honeycomb Alpha Controller'), false],
      ['Generic 360 false-positive (bare 360)', mk('', 15, 8, 'Generic 360 Flight Stick'), false],
      ['Anonymous 8-axis 15-button pad', mk('', 15, 8, ''), false],
      ['DualSense raw', mk('', 14, 6, 'Sony Interactive Entertainment DualSense Wireless Controller'), false],
      ['Generic 6-axis DirectInput', mk('', 12, 6, 'Generic USB Joystick (Vendor: 0079 Product: 0006)'), false],
      ['Standard mapping Xbox', mk('standard', 11, 8, '045e-0719-Xbox 360 Wireless Receiver'), false],
      ['Undefined mapping Xbox', mk(undefined, 11, 8, '045e-0719-Xbox 360 Wireless Receiver'), false],
    ];

    for (const [label, descriptor, expected] of cases) {
      expect(isLinuxXboxRawPad(descriptor as unknown as Gamepad), `${label} UI`).toBe(expected);
      expect(isXboxRawPad(descriptor as unknown as Gamepad), `${label} alias`).toBe(expected);
      expect(platformIsLinuxXboxRawPad(descriptor), `${label} platform parity`).toBe(expected);
    }
  });

  it('15-button Xbox 360 Wireless Receiver uses hat axes[6..7] cleanly in menus and ignores raw D-pad buttons[11..14]', async () => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    const { pads, frames } = installFakeRafAndPads();
    const makeWireless360 = (pressed: readonly number[], hatX = 0, hatY = 0): Gamepad =>
      ({
        index: 0,
        id: '045e-0719-Xbox 360 Wireless Receiver',
        connected: true,
        mapping: '',
        buttons: Array.from({ length: 15 }, (_, b) => ({ pressed: pressed.includes(b), touched: false, value: pressed.includes(b) ? 1 : 0 })),
        axes: [0, 0, -1, 0, 0, -1, hatX, hatY],
        timestamp: 0,
      }) as unknown as Gamepad;

    function GridMenu() {
      const nav = useFocusNav({ itemCount: 4 });
      return createElement(
        'div',
        null,
        [0, 1, 2, 3].map((i) => createElement('button', { key: i, type: 'button', 'data-testid': `w-${i}`, ...nav.getItemProps(i) }, `w ${i}`)),
      );
    }
    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);
    act(() => root.render(createElement(GridMenu)));
    const focused = (): string | null => host.querySelector('[data-focused="true"]')?.getAttribute('data-testid') ?? null;
    const coords = [
      [0, 0],
      [120, 0],
      [0, 60],
      [120, 60],
    ] as const;
    host.querySelectorAll('button').forEach((el, i) => {
      const [x, y] = coords[i]!;
      el.getBoundingClientRect = () => ({ x, y, left: x, top: y, width: 100, height: 40, right: x + 100, bottom: y + 40, toJSON: () => ({}) }) as DOMRect;
    });
    try {
      expect(focused()).toBe('w-0');
      pads[0] = makeWireless360([], 0, 0);
      await frames(2);

      // Raw D-pad Right reports buttons[12] + hatX=+1 -> MUST move right (w-0 -> w-1), NEVER up!
      pads[0] = makeWireless360([12], 1, 0);
      await frames(1);
      expect(focused()).toBe('w-1');

      // Raw D-pad Down reports buttons[14] + hatY=+1 -> MUST move down (w-1 -> w-3), NEVER left!
      pads[0] = makeWireless360([14], 0, 1);
      await frames(1);
      expect(focused()).toBe('w-3');

      // Raw D-pad Left reports buttons[11] + hatX=-1 -> MUST move left (w-3 -> w-2)!
      pads[0] = makeWireless360([11], -1, 0);
      await frames(1);
      expect(focused()).toBe('w-2');

      // Raw D-pad Up reports buttons[13] + hatY=-1 -> MUST move up (w-2 -> w-0), NEVER down!
      pads[0] = makeWireless360([13], 0, -1);
      await frames(1);
      expect(focused()).toBe('w-0');

      // Neutral hat + raw buttons[11..14] pressed alone MUST NOT move focus!
      pads[0] = makeWireless360([11, 12, 13, 14], 0, 0);
      await frames(1);
      expect(focused()).toBe('w-0');
    } finally {
      act(() => root.unmount());
      host.remove();
    }
  });

  it('supports raw Xbox calibrated LT/RT axes[2]/[5] for menu pagePrev/pageNext while ignoring Back(6)/Start(7) and untouched 0.0 rest', async () => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    const { pads, frames } = installFakeRafAndPads();
    const makeRawPad = (lt: number, rt: number, pressed: readonly number[] = []): Gamepad =>
      ({
        index: 0,
        id: '045e-0719-Xbox 360 Wireless Receiver',
        connected: true,
        mapping: '',
        buttons: Array.from({ length: 15 }, (_, b) => ({ pressed: pressed.includes(b), touched: false, value: pressed.includes(b) ? 1 : 0 })),
        axes: [0, 0, lt, 0, 0, rt, 0, 0],
        timestamp: 0,
      }) as unknown as Gamepad;

    const onPage = vi.fn();
    const onStart = vi.fn();
    function PagedMenu() {
      const nav = useFocusNav({ itemCount: 2, onPage, onStart });
      return createElement(
        'div',
        null,
        [0, 1].map((i) => createElement('button', { key: i, type: 'button', ...nav.getItemProps(i) }, `p ${i}`)),
      );
    }
    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);
    act(() => root.render(createElement(PagedMenu)));
    try {
      // 1. Untouched Linux evdev default (axes[2]=0, axes[5]=0) MUST NOT fire onPage.
      pads[0] = makeRawPad(0, 0);
      await frames(2);
      expect(onPage).not.toHaveBeenCalled();

      // 2. Uncalibrated pull > 0.25 fires pagePrev cleanly.
      pads[0] = makeRawPad(0.35, 0);
      await frames(1);
      expect(onPage).toHaveBeenCalledTimes(1);
      expect(onPage).toHaveBeenLastCalledWith(-1);

      // 3. Resting -1.0 calibrates LT/RT without misfiring.
      pads[0] = makeRawPad(-1, -1);
      await frames(1);
      expect(onPage).toHaveBeenCalledTimes(1);

      // 4. Calibrated threshold is > -0.65: -0.66 stays off, -0.64 fires pagePrev / pageNext!
      pads[0] = makeRawPad(-0.66, -0.66);
      await frames(1);
      expect(onPage).toHaveBeenCalledTimes(1);

      pads[0] = makeRawPad(-0.64, -1);
      await frames(1);
      expect(onPage).toHaveBeenCalledTimes(2);
      expect(onPage).toHaveBeenLastCalledWith(-1);

      // Held LT does not re-fire; releasing and pulling RT fires pageNext (+1).
      await frames(1);
      expect(onPage).toHaveBeenCalledTimes(2);

      pads[0] = makeRawPad(-1, -0.64);
      await frames(1);
      expect(onPage).toHaveBeenCalledTimes(3);
      expect(onPage).toHaveBeenLastCalledWith(1);

      // Back(6) and Start(7) buttons still never fire onPage (Start fires onStart).
      pads[0] = makeRawPad(-1, -1, [6, 7]);
      await frames(1);
      expect(onPage).toHaveBeenCalledTimes(3);
      expect(onStart).toHaveBeenCalledTimes(1);
    } finally {
      act(() => root.unmount());
      host.remove();
    }
  });

  it('non-Xbox 8-axis/15-button pads (8BitDo SN30 Pro+, SteelSeries Stratus Duo) never trigger raw axis paging or button-7 Start in menus', async () => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    for (const id of ['2dc8-6101-8BitDo SN30 Pro+', 'SteelSeries Stratus Duo']) {
      const { pads, frames } = installFakeRafAndPads();
      const makePad = (axes: readonly number[], pressed: readonly number[] = []): Gamepad =>
        ({
          index: 0,
          id,
          connected: true,
          mapping: '',
          buttons: Array.from({ length: 15 }, (_, b) => ({ pressed: pressed.includes(b), touched: false, value: pressed.includes(b) ? 1 : 0 })),
          axes,
          timestamp: 0,
        }) as unknown as Gamepad;

      const onPage = vi.fn();
      const onStart = vi.fn();
      function NonXboxMenu() {
        const nav = useFocusNav({ itemCount: 2, onPage, onStart });
        return createElement(
          'div',
          null,
          [0, 1].map((i) => createElement('button', { key: i, type: 'button', ...nav.getItemProps(i) }, `n ${i}`)),
        );
      }
      const host = document.createElement('div');
      document.body.appendChild(host);
      const root = createRoot(host);
      act(() => root.render(createElement(NonXboxMenu)));
      try {
        // Right-stick flick (-1 -> 0 -> +0.9) on axes[2]/[5] MUST NOT trigger onPage!
        pads[0] = makePad([0, 0, -1, 0, 0, -1, 0, 0]);
        await frames(2);
        pads[0] = makePad([0, 0, 0, 0, 0, 0, 0, 0]);
        await frames(1);
        pads[0] = makePad([0, 0, 0.9, 0, 0, 0.9, 0, 0]);
        await frames(1);
        expect(onPage, `${id} right-stick flick`).not.toHaveBeenCalled();

        // buttons[7] MUST NOT trigger onStart (standard mapping routes btn 9 to start, btn 7 to pageNext).
        pads[0] = makePad([0, 0, 0, 0, 0, 0, 0, 0], [7]);
        await frames(1);
        expect(onStart, `${id} btn 7 must not start`).not.toHaveBeenCalled();
        expect(onPage, `${id} btn 7 standard pageNext`).toHaveBeenCalledWith(1);
      } finally {
        act(() => root.unmount());
        host.remove();
      }
    }
  });
});

describe('Phase 4 keyboard layout codes (AZERTY / QWERTZ / non-Latin), 4-way onDirection & modality DOM sync', () => {
  it('resolves letter shortcuts via physical e.code so AZERTY, QWERTZ and non-Latin layouts stay consistent', () => {
    // AZERTY: physical KeyW emits 'z' (must move UP, never confirm!); physical KeyZ emits 'w' (must CONFIRM!).
    expect(mapKeyToIntent('z', 'primary', 'KeyW')).toBe('up');
    expect(mapKeyToIntent('Z', 'primary', 'KeyW')).toBe('up');
    expect(mapKeyToIntent('w', 'primary', 'KeyZ')).toBe('confirm');
    expect(mapKeyToIntent('q', 'primary', 'KeyA')).toBe('left');
    expect(mapKeyToIntent('a', 'primary', 'KeyQ')).toBe('tabPrev');
    expect(mapKeyToIntent(',', 'secondary', 'KeyM')).toBe('cancel');
    expect(mapKeyToIntent('m', 'secondary', 'Semicolon')).toBeNull();

    // QWERTZ: physical KeyZ emits 'y' (must confirm); physical KeyY emits 'z' (must NOT confirm!).
    expect(mapKeyToIntent('y', 'primary', 'KeyZ')).toBe('confirm');
    expect(mapKeyToIntent('z', 'primary', 'KeyY')).toBeNull();

    // Non-Latin (Cyrillic): physical KeyW ('ц') = up, KeyZ ('я') = confirm, KeyX ('ч') = cancel.
    expect(mapKeyToIntent('ц', 'primary', 'KeyW')).toBe('up');
    expect(mapKeyToIntent('я', 'primary', 'KeyZ')).toBe('confirm');
    expect(mapKeyToIntent('ч', 'primary', 'KeyX')).toBe('cancel');

    // Named keys still resolve via e.key regardless of code.
    expect(mapKeyToIntent('ArrowUp', 'primary', 'ArrowUp')).toBe('up');
    expect(mapKeyToIntent('Enter', 'primary', 'NumpadEnter')).toBe('confirm');
    expect(mapKeyToIntent(' ', 'primary', 'Space')).toBe('confirm');
    expect(mapKeyToIntent('Escape', 'primary', 'Escape')).toBe('cancel');
  });

  it('useFocusNav dispatches AZERTY KeyW as up (never confirm) and delegates 4-way onDirection before spatial/linear fallback', () => {
    const onConfirm = vi.fn();
    const dirs: string[] = [];
    function GridMenu() {
      const nav = useFocusNav({
        itemCount: 4,
        onConfirm,
        onDirection: (i, dir) => {
          dirs.push(`${i}:${dir}`);
          if (dir === 'down') nav.setFocusedIndex(3);
          return true;
        },
      });
      return createElement(
        'div',
        null,
        [0, 1, 2, 3].map((i) => createElement('button', { key: i, type: 'button', ...nav.getItemProps(i) }, `b${i}`)),
      );
    }
    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);
    act(() => root.render(createElement(GridMenu)));
    try {
      // AZERTY physical KeyW reports key='z', code='KeyW' -> must route as 'up', NEVER confirm!
      act(() => {
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', code: 'KeyW', bubbles: true, cancelable: true }));
        window.dispatchEvent(new KeyboardEvent('keyup', { key: 'z', code: 'KeyW', bubbles: true, cancelable: true }));
      });
      expect(onConfirm).not.toHaveBeenCalled();
      expect(dirs).toEqual(['0:up']);

      // Down routes through onDirection to index 3, then AZERTY KeyZ (key='w', code='KeyZ') confirms index 3.
      act(() => {
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', code: 'ArrowDown', bubbles: true, cancelable: true }));
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'w', code: 'KeyZ', bubbles: true, cancelable: true }));
      });
      expect(dirs).toEqual(['0:up', '0:down']);
      expect(onConfirm).toHaveBeenCalledExactlyOnceWith(3);
    } finally {
      act(() => root.unmount());
      host.remove();
    }
  });

  it('syncs document.documentElement.dataset.modality on modality transitions', () => {
    resetInputModality();
    expect(document.documentElement.dataset.modality).toBe('keyboard');
    dispatchModality({ type: 'pointerDown', x: 10, y: 10 });
    expect(document.documentElement.dataset.modality).toBe('pointer');
    dispatchModality({ type: 'nav', source: 'gamepad', padId: 'Xbox' });
    expect(document.documentElement.dataset.modality).toBe('gamepad');
    resetInputModality();
    expect(document.documentElement.dataset.modality).toBe('keyboard');
  });
});

describe('useFocusNav / useDualCursorNav held input, focus and list-shape regressions', () => {
  let cleanup: (() => void) | null = null;
  afterEach(() => {
    cleanup?.();
    cleanup = null;
    vi.unstubAllGlobals();
    resetInputModality();
  });

  function mountNode(node: ReturnType<typeof createElement>) {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);
    act(() => root.render(node));
    cleanup = () => {
      act(() => root.unmount());
      host.remove();
    };
    return { host, render: (next: ReturnType<typeof createElement>) => act(() => root.render(next)) };
  }
  const key = (k: string): KeyboardEvent => {
    const e = new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true });
    act(() => {
      window.dispatchEvent(e);
      window.dispatchEvent(new KeyboardEvent('keyup', { key: k, bubbles: true }));
    });
    return e;
  };

  interface MenuProps {
    readonly items: readonly { readonly id: string; readonly disabled?: boolean; readonly zone?: string }[];
    readonly nav?: Partial<FocusNavOptions>;
    readonly onClick?: (id: string) => void;
    readonly remount?: number;
  }
  function Menu({ items, nav: opts, onClick, remount = 0 }: MenuProps) {
    const nav = useFocusNav({ itemCount: items.length, ...opts });
    return createElement(
      'div',
      { 'data-cursor': nav.focusedIndex },
      items.map((it, i) =>
        createElement(
          'button',
          {
            key: `${it.id}:${remount}`,
            id: it.id,
            type: 'button',
            onClick: () => onClick?.(it.id),
            ...nav.getItemProps(i, { disabled: it.disabled === true, ...(it.zone ? { zone: it.zone } : {}) }),
          },
          it.id,
        ),
      ),
    );
  }
  const cursor = (host: HTMLElement): string | null => host.firstElementChild!.getAttribute('data-cursor');
  const ABCD = ['a', 'b', 'c', 'd'].map((id) => ({ id }));

  it('BUG-28: a direction held on mount, or on a pad that just appeared, waits for release', async () => {
    const { pads, frames } = installFakeRafAndPads();
    pads[0] = createFakePad(0, [13]);
    const onDirection = vi.fn(() => true);
    mountNode(createElement(Menu, { items: ABCD, nav: { onDirection } }));
    await frames(3);
    pads[1] = createFakePad(1, [13]);
    await frames(3);
    expect(onDirection).not.toHaveBeenCalled();
    pads[0] = createFakePad(0, []);
    await frames(1);
    pads[0] = createFakePad(0, [13]);
    await frames(1);
    expect(onDirection).toHaveBeenCalledExactlyOnceWith(0, 'down');
  });

  it('BUG-28: a suspended menu stays bound but silent, and held input must be released after it resumes', async () => {
    const { pads, frames } = installFakeRafAndPads();
    pads[0] = createFakePad(0, []);
    const onDirection = vi.fn(() => true);
    const onConfirm = vi.fn();
    const at = (suspended: boolean) => createElement(Menu, { items: ABCD, nav: { onDirection, onConfirm, suspended } });
    const { render } = mountNode(at(true));
    await frames(1);
    pads[0] = createFakePad(0, [0, 13]);
    await frames(2);
    key('Enter');
    render(at(false));
    await frames(3);
    expect(onDirection).not.toHaveBeenCalled();
    expect(onConfirm).not.toHaveBeenCalled();
    pads[0] = createFakePad(0, []);
    await frames(1);
    pads[0] = createFakePad(0, [0]);
    await frames(1);
    expect(onConfirm).toHaveBeenCalledOnce();
  });

  it('BUG-27: Enter and Space belong to a focused button outside the menu, but Z still confirms', () => {
    const onConfirm = vi.fn();
    mountNode(createElement('div', null, createElement(Menu, { items: ABCD, nav: { onConfirm } }), createElement('button', { id: 'outside', type: 'button' })));
    act(() => document.getElementById('outside')!.focus());
    expect(key('Enter').defaultPrevented).toBe(false);
    expect(key(' ').defaultPrevented).toBe(false);
    expect(onConfirm).not.toHaveBeenCalled();
    key('z');
    expect(onConfirm).toHaveBeenCalledOnce();
  });

  it('BUG-30: shrinking onto a disabled tail lands on the nearest enabled item', () => {
    const { host, render } = mountNode(createElement(Menu, { items: ABCD, nav: { initialIndex: 3 } }));
    render(createElement(Menu, { items: [{ id: 'a' }, { id: 'b', disabled: true }], nav: { initialIndex: 3 } }));
    expect(cursor(host)).toBe('0');
    expect(document.getElementById('a')!.tabIndex).toBe(0);
    expect(document.activeElement?.id).toBe('a');
  });

  it('BUG-30: a replaced node at the cursor is focused, without taking focus from another control', () => {
    const at = (remount: number) =>
      createElement('div', null, createElement(Menu, { items: ABCD, remount }), createElement('input', { id: 'field' }));
    const { render } = mountNode(at(0));
    expect(document.activeElement?.id).toBe('a');
    render(at(1));
    expect(document.activeElement?.id).toBe('a');
    act(() => document.getElementById('field')!.focus());
    render(at(2));
    expect(document.activeElement?.id).toBe('field');
  });

  it('BUG-30: zone memory follows the item key, not its old index', () => {
    const zoneLinks: ZoneLinks = { top: { down: 'low' }, low: { up: 'top' } };
    const at = (ids: readonly string[]) =>
      createElement(Menu, {
        items: ids.map((id) => ({ id, zone: id.startsWith('t') ? 'top' : 'low' })),
        nav: { zoneLinks, itemKeys: ids },
      });
    const { render } = mountNode(at(['l1', 't1', 't2', 't3']));
    act(() => document.getElementById('t2')!.focus());
    act(() => document.getElementById('l1')!.focus());
    render(at(['l1', 't0', 't1', 't2', 't3']));
    act(() => document.getElementById('l1')!.focus());
    key('ArrowUp');
    expect(document.activeElement?.id).toBe('t2');
  });

  it('BUG-70: confirming an aria-disabled item clicks it for feedback instead of confirming', () => {
    const onConfirm = vi.fn();
    const onClick = vi.fn();
    mountNode(createElement(Menu, { items: [{ id: 'a', disabled: true }, { id: 'b' }], nav: { onConfirm }, onClick }));
    key('Enter');
    expect(onClick).toHaveBeenCalledExactlyOnceWith('a');
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it('BUG-88: unmounted items leave no disabled flag behind', () => {
    const onConfirm = vi.fn();
    const { render } = mountNode(createElement(Menu, { items: [{ id: 'a' }, { id: 'b', disabled: true }], nav: { onConfirm } }));
    render(createElement(Menu, { items: [{ id: 'a' }], nav: { onConfirm, itemCount: 2 } }));
    act(() => document.getElementById('a')!.focus());
    key('ArrowDown'); // no element at 1 any more, so nothing marks it disabled or takes the cursor
    key('Enter');
    expect(onConfirm).toHaveBeenLastCalledWith(0);
  });

  it('BUG-88: polls pads once per frame and not at all without sources', async () => {
    const { frames } = installFakeRafAndPads();
    const getGamepads = vi.fn(() => [null, null, null, null]);
    Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: getGamepads });
    const { render } = mountNode(createElement(Menu, { items: ABCD }));
    getGamepads.mockClear();
    await frames(1);
    expect(getGamepads).toHaveBeenCalledOnce();
    const raf = vi.fn(() => 1);
    render(createElement(Menu, { items: ABCD, nav: { sources: [] } }));
    vi.stubGlobal('requestAnimationFrame', raf);
    render(createElement(Menu, { items: ABCD, nav: { sources: [{ kind: 'none' }] } }));
    expect(raf).not.toHaveBeenCalled();
  });

  function Dual({ start, rerollKey = 0 }: { readonly start?: readonly [number, number]; readonly rerollKey?: number }) {
    const nav = useDualCursorNav({ itemCount: 4, rerollKey });
    return createElement(
      'div',
      { ...nav.getContainerProps() },
      [0, 1, 2, 3].map((i) =>
        createElement('div', {
          key: i,
          ...nav.getItemProps(i),
          onClick: () => start && nav.dispatch({ type: 'batch', actions: [{ type: 'setIndex', player: 'p1', index: start[0] }, { type: 'setIndex', player: 'p2', index: start[1] }] }),
        }),
      ),
    );
  }
  const duo = (host: HTMLElement) =>
    ['p1', 'p2'].map((p) => [...host.querySelectorAll('[role="option"]')].findIndex((el) => el.getAttribute(`data-${p}-cursor`) === 'true'));

  it('BUG-01: dual cursors reset on a new reroll key only', () => {
    const at = (rerollKey: number) => createElement(StrictMode, null, createElement(Dual, { start: [2, 1], rerollKey }));
    const { host, render } = mountNode(at(0));
    act(() => host.querySelector<HTMLElement>('[role="option"]')!.click());
    expect(duo(host)).toEqual([2, 1]);
    render(at(0));
    expect(duo(host)).toEqual([2, 1]);
    render(at(1));
    expect(duo(host)).toEqual([0, 3]);
  });

  it('BUG-70: touch drags do not move the dual cursor or change modality', () => {
    const { host } = mountNode(createElement(Dual, {}));
    const target = host.querySelectorAll('[role="option"]')[2]!;
    const swipe = (pointerType: string) =>
      act(() => {
        for (const v of [0, 40, 80]) target.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, pointerType, clientX: v, clientY: v }));
      });
    swipe('touch');
    expect(getModality()).toBe('keyboard');
    expect(duo(host)[0]).toBe(0);
    swipe('mouse');
    expect(duo(host)[0]).toBe(2);
  });
});
