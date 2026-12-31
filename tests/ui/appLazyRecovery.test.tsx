// @vitest-environment jsdom
/**
 * Fire Sharker — Lazy UI chunk Suspense & recovery regressions (R5-Astra #2 & #3).
 *
 * Verifies that:
 * 1. A stalled/never-resolving CombatFrame chunk shows a delayed loading chip and then
 *    eager recovery controls (Retry / Reload / Return to Flight Deck) OUTSIDE <Suspense>,
 *    and aborting back to Flight Deck stays clean even if the slow import later resolves.
 * 2. A rejected CombatFrame or OnlineLobby import surfaces the eager recovery UI and
 *    recovers cleanly on Retry via a fresh resettable lazy() wrapper (never rethrowing
 *    React's cached rejected promise).
 */
import 'fake-indexeddb/auto';
import { StrictMode, act, createElement, type ComponentProps, type ComponentType } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  App,
  LAZY_CHIP_DELAY_MS,
  LAZY_STALL_TIMEOUT_MS,
  type CombatFrameLoader,
  type CombatOverlaysLoader,
  type OnlineLobbyLoader,
} from '../../src/App';
import { GameController } from '@app/gameController';
import { MemoryStorageAdapterV4 } from '@platform/storageV4';
import type { CombatFrame as CombatFrameComponent } from '@ui/hud/CombatFrame';
import type { CombatOverlays as CombatOverlaysComponent } from '@ui/overlays/CombatOverlays';
import type { OnlineLobby as OnlineLobbyComponent } from '@ui/overlays/OnlineLobby';

vi.mock('@ui/useTouchLayout', () => ({ useTouchLayout: vi.fn(() => false), prefersTouchLayout: vi.fn(() => false) }));

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

class QuietMemoryStorageV4 extends MemoryStorageAdapterV4 {
  override readonly durabilityWarning: string | null = null;
}

const StubCombatFrame: ComponentType<ComponentProps<typeof CombatFrameComponent>> = ({
  canvasMountRef,
  children,
}) =>
  createElement(
    'div',
    { 'data-testid': 'stub-combat-frame' },
    createElement('div', { ref: canvasMountRef, 'data-testid': 'stub-playfield-mount' }),
    children,
  );

const StubCombatOverlays: ComponentType<ComponentProps<typeof CombatOverlaysComponent>> = () =>
  createElement('div', { 'data-testid': 'stub-combat-overlays' });

const StubOnlineLobby: ComponentType<ComponentProps<typeof OnlineLobbyComponent>> = ({ back }) =>
  createElement(
    'div',
    { 'data-testid': 'stub-online-lobby' },
    createElement('button', { type: 'button', 'data-testid': 'stub-lobby-back', onClick: back }, 'BACK'),
  );

async function flushAsync(rounds = 6): Promise<void> {
  for (let i = 0; i < rounds; i++) {
    await Promise.resolve();
  }
}

describe('App lazy UI chunk Suspense & resettable recovery (R5-Astra #2 & #3)', () => {
  const roots: Root[] = [];
  const containers: HTMLElement[] = [];

  afterEach(() => {
    for (const root of roots.splice(0)) {
      act(() => root.unmount());
    }
    for (const el of containers.splice(0)) {
      el.remove();
    }
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  function mountApp(props: ComponentProps<typeof App>): { container: HTMLElement; root: Root } {
    const container = document.createElement('div');
    document.body.appendChild(container);
    containers.push(container);
    const root = createRoot(container);
    roots.push(root);
    act(() => {
      root.render(createElement(App, props));
    });
    return { container, root };
  }

  it('surfaces delayed loading chip + eager recovery controls outside <Suspense> when CombatFrame stalls, and aborts cleanly even if the import later resolves', async () => {
    vi.useFakeTimers();
    let controller!: GameController;
    const mountCanvasHosts: Array<HTMLElement | null> = [];
    const reloadSpy = vi.fn();

    let resolveCombatFrame!: (mod: { default: ComponentType<ComponentProps<typeof CombatFrameComponent>> }) => void;
    const slowCombatPromise = new Promise<{ default: ComponentType<ComponentProps<typeof CombatFrameComponent>> }>(
      (resolve) => {
        resolveCombatFrame = resolve;
      },
    );
    const loadCombatFrame: CombatFrameLoader = vi.fn(() => slowCombatPromise);
    const loadCombatOverlays: CombatOverlaysLoader = vi.fn(() => Promise.resolve({ default: StubCombatOverlays }));

    const { container } = mountApp({
      createController: () => {
        controller = new GameController({
          disableRenderer: false,
          storage: new QuietMemoryStorageV4(),
        });
        const origMount = controller.mountCanvas.bind(controller);
        vi.spyOn(controller, 'mountCanvas').mockImplementation((host) => {
          mountCanvasHosts.push(host);
          return origMount(host);
        });
        return controller;
      },
      loadCombatFrame,
      loadCombatOverlays,
      reload: reloadSpy,
    });

    await act(async () => {
      await flushAsync();
    });

    // Launch combat directly so screen transitions to 'combat' while CombatFrame never resolves.
    await act(async () => {
      window.__FIRE_SHARKER__!.startDirectCombat({
        mode: 'solo',
        weapon: 'wpn_spread',
        sectorId: 'sec_1_emerald_foothills',
        seed: 77,
      });
      await flushAsync();
    });
    expect(controller.hudStore.getSnapshot().screen).toBe('combat');

    // Initial paint stays clean (zero flash before chip delay).
    expect(container.querySelector('[data-testid="lazy-loading-chip"]')).toBeNull();
    expect(container.querySelector('[data-testid="lazy-recovery-overlay"]')).toBeNull();

    // After ~350 ms, subtle loading chip appears outside <Suspense>.
    await act(async () => {
      vi.advanceTimersByTime(LAZY_CHIP_DELAY_MS + 10);
      await flushAsync();
    });
    expect(container.querySelector('[data-testid="lazy-loading-chip"]')?.textContent).toContain('LOADING COMBAT');
    expect(container.querySelector('[data-testid="lazy-recovery-overlay"]')).toBeNull();

    // Past the 5 s watchdog / stall timer, eager recovery card surfaces outside <Suspense>.
    await act(async () => {
      vi.advanceTimersByTime(LAZY_STALL_TIMEOUT_MS);
      await flushAsync();
    });
    const recovery = container.querySelector('[data-testid="lazy-recovery-overlay"]');
    expect(recovery).not.toBeNull();
    expect(container.querySelector('[data-testid="lazy-recovery-retry"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="lazy-recovery-reload"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="lazy-recovery-return"]')).not.toBeNull();

    // Clicking Reload invokes reload callback cleanly.
    act(() => {
      (container.querySelector('[data-testid="lazy-recovery-reload"]') as HTMLButtonElement).click();
    });
    expect(reloadSpy).toHaveBeenCalledTimes(1);

    // Clicking Return to Flight Deck exits combat cleanly back to Flight Deck.
    await act(async () => {
      (container.querySelector('[data-testid="lazy-recovery-return"]') as HTMLButtonElement).click();
      await flushAsync();
    });
    expect(controller.hudStore.getSnapshot().screen).toBe('title');
    expect(container.querySelector('[data-testid="lazy-recovery-overlay"]')).toBeNull();
    expect(container.querySelector('[data-testid="stub-combat-frame"]')).toBeNull();

    // Late resolution of the aborted CombatFrame import must NOT mount CombatFrame or call mountCanvas(host)!
    await act(async () => {
      resolveCombatFrame({ default: StubCombatFrame });
      await flushAsync();
    });
    expect(controller.hudStore.getSnapshot().screen).toBe('title');
    expect(container.querySelector('[data-testid="stub-combat-frame"]')).toBeNull();
    expect(mountCanvasHosts.filter((h) => h !== null)).toHaveLength(0);
  });

  it('catches rejected CombatFrame import in chunk boundary and succeeds on Retry via resettable lazy factory', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    let controller!: GameController;
    let attempts = 0;
    const loadCombatFrame: CombatFrameLoader = vi.fn(() => {
      attempts += 1;
      if (attempts === 1) {
        return Promise.reject(new Error('Failed to fetch dynamically imported module: CombatFrame.js'));
      }
      return Promise.resolve({ default: StubCombatFrame });
    });
    const loadCombatOverlays: CombatOverlaysLoader = vi.fn(() => Promise.resolve({ default: StubCombatOverlays }));

    try {
      const { container } = mountApp({
        createController: () => {
          controller = new GameController({
            disableRenderer: true,
            storage: new QuietMemoryStorageV4(),
          });
          return controller;
        },
        loadCombatFrame,
        loadCombatOverlays,
      });

      await act(async () => {
        await flushAsync();
      });

      await act(async () => {
        window.__FIRE_SHARKER__!.startDirectCombat({
          mode: 'solo',
          weapon: 'wpn_spread',
          sectorId: 'sec_1_emerald_foothills',
          seed: 78,
        });
        await flushAsync();
      });

      expect(attempts).toBe(1);
      const recovery = container.querySelector('[data-testid="lazy-recovery-overlay"]');
      expect(recovery).not.toBeNull();
      expect(container.querySelector('[data-testid="lazy-recovery-detail"]')?.textContent).toContain('CombatFrame.js');

      // Clicking Retry creates a fresh lazy() wrapper and succeeds on attempt 2.
      await act(async () => {
        (container.querySelector('[data-testid="lazy-recovery-retry"]') as HTMLButtonElement).click();
        await flushAsync();
      });

      expect(attempts).toBe(2);
      expect(container.querySelector('[data-testid="lazy-recovery-overlay"]')).toBeNull();
      expect(container.querySelector('[data-testid="stub-combat-frame"]')).not.toBeNull();
      expect(container.querySelector('[data-testid="stub-combat-overlays"]')).not.toBeNull();
    } finally {
      errorSpy.mockRestore();
    }
  });

  it('catches rejected OnlineLobby import and succeeds on Retry via resettable lazy factory', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const origSearch = window.location.search;
    window.history.replaceState({}, '', '?room=ABCD');
    let attempts = 0;
    const loadOnlineLobby: OnlineLobbyLoader = vi.fn(() => {
      attempts += 1;
      if (attempts === 1) {
        return Promise.reject(new Error('ChunkLoadError: OnlineLobby chunk missing'));
      }
      return Promise.resolve({ default: StubOnlineLobby });
    });

    try {
      const { container } = mountApp({
        createController: () =>
          new GameController({
            disableRenderer: true,
            storage: new QuietMemoryStorageV4(),
          }),
        loadOnlineLobby,
      });

      await act(async () => {
        await flushAsync();
      });

      expect(attempts).toBe(1);
      expect(container.querySelector('[data-testid="lazy-recovery-overlay"]')).not.toBeNull();
      expect(container.querySelector('[data-testid="lazy-recovery-detail"]')?.textContent).toContain('OnlineLobby');

      // Retry creates a fresh lazy() wrapper and mounts OnlineLobby cleanly.
      await act(async () => {
        (container.querySelector('[data-testid="lazy-recovery-retry"]') as HTMLButtonElement).click();
        await flushAsync();
      });

      expect(attempts).toBe(2);
      expect(container.querySelector('[data-testid="lazy-recovery-overlay"]')).toBeNull();
      expect(container.querySelector('[data-testid="stub-online-lobby"]')).not.toBeNull();
    } finally {
      window.history.replaceState({}, '', origSearch || '/');
      errorSpy.mockRestore();
    }
  });

  it('freezes combat ticks while CombatOverlays stalls or throws and only mounts canvas after successful retry', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    let overlayAttempts = 0;
    let initCalls = 0;
    const loadCombatFrame: CombatFrameLoader = vi.fn(() => Promise.resolve({ default: StubCombatFrame }));
    const loadCombatOverlays: CombatOverlaysLoader = vi.fn(() => {
      overlayAttempts += 1;
      if (overlayAttempts === 1) {
        return Promise.reject(new Error('ChunkLoadError: CombatOverlays.js failed'));
      }
      return Promise.resolve({ default: StubCombatOverlays });
    });

    try {
      const { container } = mountApp({
        createController: () =>
          new GameController({
            storage: new QuietMemoryStorageV4(),
            createRenderer: () =>
              ({
                init: vi.fn(async () => {
                  initCalls += 1;
                  return true;
                }),
                prepareSector: vi.fn(),
                setCoverageOverlay: vi.fn(),
                resetVfx: vi.fn(),
                onSimTick: vi.fn(),
                render: vi.fn(),
                dispose: vi.fn(),
              }) as never,
          }),
        loadCombatFrame,
        loadCombatOverlays,
      });

      await act(async () => {
        await flushAsync();
      });

      await act(async () => {
        window.__FIRE_SHARKER__!.startDirectCombat({
          mode: 'solo',
          weapon: 'wpn_spread',
          sectorId: 'sec_1_emerald_foothills',
          seed: 79,
        });
        await flushAsync();
      });

      // CombatOverlays threw: recovery card is visible, canvas was NEVER mounted, and ticks stay frozen at 0.
      expect(overlayAttempts).toBe(1);
      expect(initCalls).toBe(0);
      expect(container.querySelector('[data-testid="lazy-recovery-overlay"]')).not.toBeNull();
      const tickBeforeWait = window.__FIRE_SHARKER__!.getHud().tick;
      await act(async () => {
        await new Promise<void>((res) => setTimeout(res, 120));
      });
      expect(window.__FIRE_SHARKER__!.getHud().tick).toBe(tickBeforeWait);

      // Retrying succeeds -> mounts CombatOverlays + CombatMountEffect and starts renderer init.
      await act(async () => {
        (container.querySelector('[data-testid="lazy-recovery-retry"]') as HTMLButtonElement).click();
        await flushAsync();
      });
      expect(overlayAttempts).toBe(2);
      expect(initCalls).toBe(1);
      expect(container.querySelector('[data-testid="lazy-recovery-overlay"]')).toBeNull();
      expect(container.querySelector('[data-testid="stub-combat-overlays"]')).not.toBeNull();
    } finally {
      errorSpy.mockRestore();
    }
  });

  it('shows retrying progress and disables duplicate Retry clicks during a delayed second attempt after canvas timeout', async () => {
    vi.useFakeTimers();
    let frameAttempts = 0;
    let resolveSecondAttempt: ((mod: Awaited<ReturnType<CombatFrameLoader>>) => void) | null = null;
    const loadCombatFrame: CombatFrameLoader = vi.fn(() => {
      frameAttempts += 1;
      if (frameAttempts === 1) {
        return new Promise<Awaited<ReturnType<CombatFrameLoader>>>(() => undefined);
      }
      return new Promise<Awaited<ReturnType<CombatFrameLoader>>>((resolve) => {
        resolveSecondAttempt = resolve;
      });
    });
    const loadCombatOverlays: CombatOverlaysLoader = vi.fn(() => Promise.resolve({ default: StubCombatOverlays }));

    const { container } = mountApp({
      createController: () =>
        new GameController({
          storage: new QuietMemoryStorageV4(),
          createRenderer: () =>
            ({
              init: vi.fn(async () => true),
              prepareSector: vi.fn(),
              setCoverageOverlay: vi.fn(),
              resetVfx: vi.fn(),
              onSimTick: vi.fn(),
              render: vi.fn(),
              dispose: vi.fn(),
            }) as never,
        }),
      loadCombatFrame,
      loadCombatOverlays,
      chipDelayMs: 350,
      stallTimeoutMs: 5_000,
    });

    await act(async () => {
      await flushAsync();
    });

    await act(async () => {
      window.__FIRE_SHARKER__!.startDirectCombat({
        mode: 'solo',
        weapon: 'wpn_spread',
        sectorId: 'sec_1_emerald_foothills',
        seed: 80,
      });
      await flushAsync();
    });

    // Advance past 5 s canvas mount watchdog -> sectorLoadError + stall recovery appear.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5_100);
      await flushAsync();
    });
    const retryBtn = container.querySelector('[data-testid="lazy-recovery-retry"]') as HTMLButtonElement;
    expect(retryBtn).not.toBeNull();
    expect(retryBtn.disabled).toBe(false);

    // Click Retry -> starts attempt 2, updates copy to retrying progress, disables duplicate Retry clicks.
    await act(async () => {
      retryBtn.click();
      await flushAsync();
    });
    expect(frameAttempts).toBe(2);
    const retryBtnDuring = container.querySelector('[data-testid="lazy-recovery-retry"]') as HTMLButtonElement;
    expect(retryBtnDuring.disabled).toBe(true);
    expect(retryBtnDuring.textContent).toBe('RETRYING...');
    expect(container.querySelector('[data-testid="lazy-recovery-detail"]')?.textContent).toContain('Retrying');
    expect(container.querySelector('[data-testid="lazy-recovery-reload"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="lazy-recovery-return"]')).not.toBeNull();

    // Extra click while retrying must not start a 3rd attempt.
    await act(async () => {
      retryBtnDuring.click();
      await flushAsync();
    });
    expect(frameAttempts).toBe(2);

    // Resolving attempt 2 mounts cleanly and dismisses recovery card.
    await act(async () => {
      resolveSecondAttempt!({ default: StubCombatFrame });
      await flushAsync();
    });
    expect(container.querySelector('[data-testid="lazy-recovery-overlay"]')).toBeNull();
    expect(container.querySelector('[data-testid="stub-combat-frame"]')).not.toBeNull();
  });

  it('BUG-48: retrying a combat chunk that failed at 4.5 s gives the new attempt its own five seconds', async () => {
    vi.useFakeTimers();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    let controller!: GameController;
    let failFirst!: (err: Error) => void;
    const loadCombatFrame = vi.fn<CombatFrameLoader>(() => new Promise(() => undefined))
      .mockImplementationOnce(() => new Promise((_, reject) => { failFirst = reject; }));
    const { container } = mountApp({
      createController: () => (controller = new GameController({
        storage: new QuietMemoryStorageV4(),
        createRenderer: () => { throw new Error('never mounted'); },
      })),
      loadCombatFrame,
      loadCombatOverlays: () => Promise.resolve({ default: StubCombatOverlays }),
    });
    await act(async () => { await flushAsync(); });
    await act(async () => {
      window.__FIRE_SHARKER__!.startDirectCombat({ mode: 'solo', weapon: 'wpn_spread', seed: 81 });
      await flushAsync();
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(4_500);
      failFirst(new Error('chunk failed'));
      await flushAsync();
    });
    await act(async () => {
      (container.querySelector('[data-testid="lazy-recovery-retry"]') as HTMLButtonElement).click();
      await flushAsync();
    });
    expect(loadCombatFrame).toHaveBeenCalledTimes(2);
    await act(async () => { await vi.advanceTimersByTimeAsync(4_800); });
    expect(controller.hudStore.getSnapshot().sectorLoadError).toBeNull();
    await act(async () => { await vi.advanceTimersByTimeAsync(300); });
    expect(controller.hudStore.getSnapshot().sectorLoadError?.kind).toBe('renderer');
  });

  it('BUG-02: Return to Flight Deck after a resumed sortie failed to load keeps the saved checkpoint', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const storage = new QuietMemoryStorageV4();
    const seeder = new GameController({ disableRenderer: true, storage });
    await seeder.init();
    window.__FIRE_SHARKER__!.startDirectCombat({ mode: 'solo', weapon: 'wpn_spread', seed: 82 });
    const world = window.__FIRE_SHARKER__!.getWorldState()!;
    world.tick = 9_000;
    const internal = seeder as unknown as { commitSectorCheckpoint(w: typeof world): void; readonly saves: { readonly queuedWrites: Promise<void> } };
    internal.commitSectorCheckpoint(world);
    await internal.saves.queuedWrites;
    seeder.dispose();

    let controller!: GameController;
    const { container } = mountApp({
      createController: () => (controller = new GameController({ disableRenderer: true, storage })),
      loadCombatFrame: () => Promise.reject(new Error('chunk failed')),
      loadCombatOverlays: () => Promise.resolve({ default: StubCombatOverlays }),
    });
    await act(async () => { await vi.waitFor(() => expect(controller.hudStore.getSnapshot().hasCheckpoint).toBe(true)); });
    // Hold the loop so the failed screen never simulates a tick, as the canvas gate does in the real app.
    (controller as unknown as { loop: { advanceFrame(ms: number): void } }).loop.advanceFrame = () => undefined;
    const settle = vi.spyOn(storage, 'commitSortieSettlement');
    await act(async () => {
      controller.actions.resumeCheckpoint();
      await vi.waitFor(() => expect(controller.hudStore.getSnapshot().screen).toBe('combat'));
    });
    await act(async () => { await flushAsync(); });
    await act(async () => {
      (container.querySelector('[data-testid="lazy-recovery-return"]') as HTMLButtonElement).click();
      await flushAsync();
    });
    expect(controller.hudStore.getSnapshot()).toMatchObject({ screen: 'title', hasCheckpoint: true });
    expect(settle).not.toHaveBeenCalled();
    expect(await storage.peekCheckpoint()).not.toBeNull();
  });

  it('BUG-01: a startup failure still opens a usable Flight Deck and is not an unhandled rejection', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const storage = new QuietMemoryStorageV4();
    Object.defineProperty(storage, 'retiredCheckpointNotice', { get: () => { throw new Error('store is gone'); } });
    let controller!: GameController;
    const { container } = mountApp({
      createController: () => (controller = new GameController({ disableRenderer: true, storage })),
    });
    await act(async () => { await vi.waitFor(() => expect(controller.hudStore.getSnapshot().storageReady).toBe(true)); });
    expect(errorSpy).toHaveBeenCalledWith('[App] Startup failed:', expect.any(Error));
    expect(controller.hudStore.getSnapshot().storageWarning).toContain('store is gone');
    expect(container.textContent).not.toBe('');
  });

  it('BUG-01: StrictMode start, stop and start again hydrates once and leaves the deck ready', async () => {
    const storage = new QuietMemoryStorageV4();
    await storage.commitProfileMutation((p) => ({ ...p, lastP1Weapon: 'wpn_beam' }));
    const created: GameController[] = [];
    const container = document.createElement('div');
    document.body.appendChild(container);
    containers.push(container);
    const root = createRoot(container);
    roots.push(root);
    const props: ComponentProps<typeof App> = {
      createController: () => {
        created.push(new GameController({ disableRenderer: true, storage }));
        return created.at(-1)!;
      },
    };
    act(() => root.render(createElement(StrictMode, null, createElement(App, props))));
    // StrictMode also calls the state initializer twice; React keeps only one of the controllers.
    const ready = () => created.filter((c) => c.hudStore.getSnapshot().storageReady === true);
    await act(async () => { await vi.waitFor(() => expect(ready()).toHaveLength(1)); });
    expect(ready()[0]!.hudStore.getSnapshot().profileV4.lastP1Weapon).toBe('wpn_beam');
    expect(window.__FIRE_SHARKER__).toBeDefined();
  });
});
