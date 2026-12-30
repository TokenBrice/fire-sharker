// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { GameController, type GameControllerOptions } from '@app/gameController';
import { MemoryStorageAdapterV4 } from '@platform/storageV4';
import type { PixiRenderer, SectorLoadError } from '@render/renderer';

function display() {
  return {
    init: vi.fn(async () => true),
    prepareSector: vi.fn<() => void | Promise<void>>(),
    getLastSectorLoadError: vi.fn<() => SectorLoadError | null>(() => null),
    resetVfx: vi.fn(),
    setCoverageOverlay: vi.fn(),
    render: vi.fn(),
    onSimTick: vi.fn(),
    dispose: vi.fn(),
  };
}

const host = document.createElement('div');
let controller: GameController;
async function launch(createRenderer: NonNullable<GameControllerOptions['createRenderer']>) {
  controller = new GameController({ storage: new MemoryStorageAdapterV4(), createRenderer });
  await controller.init();
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  controller.actions.startSortie({ mode: 'solo', weapons: ['wpn_spread', null], seed: 7 });
  return {
    actions: controller.actions,
    snapshot: controller.hudStore.getSnapshot,
    paused: () => (controller as unknown as { loop: { isPaused(): boolean } }).loop.isPaused(),
  };
}
afterEach(() => {
  controller.dispose();
  vi.useRealTimers();
});

describe('renderer load recovery', () => {
  it.each(['reject', 'false', 'throw', 'constructor'])('surfaces %s immediately, then rebuilds the same sortie once', async (failure) => {
    const first = display();
    first.prepareSector.mockReturnValue(new Promise<void>(() => {}));
    first.init.mockImplementation(() => {
      if (failure === 'throw') throw new Error('context creation failed');
      return failure === 'false' ? Promise.resolve(false) : Promise.reject(new Error('init rejected'));
    });
    const second = display();
    const factory = vi.fn(() => second as unknown as PixiRenderer).mockImplementationOnce(() => {
      if (failure === 'constructor') throw new Error('unavailable');
      return first as unknown as PixiRenderer;
    });
    const { actions, snapshot, paused } = await launch(factory);
    const world = window.__FIRE_SHARKER__!.getWorldState();
    controller.mountCanvas(host);
    await vi.advanceTimersByTimeAsync(0);
    expect(snapshot().sectorLoadError?.kind).toBe('renderer');
    expect(first.dispose).toHaveBeenCalledTimes(failure === 'constructor' ? 0 : 1);
    actions.continueWithDegradedAssets();
    expect(paused()).toBe(true);
    expect(snapshot().tick).toBe(0);
    actions.retrySectorLoad();
    actions.retrySectorLoad();
    actions.continueWithDegradedAssets();
    expect(snapshot().sectorLoadError?.retrying).toBe(true);
    expect(paused()).toBe(true);
    expect(factory).toHaveBeenCalledTimes(2);
    expect(factory).toHaveBeenLastCalledWith(expect.objectContaining({ host, runSeed: 7 }));
    await vi.advanceTimersByTimeAsync(0);
    expect(second.prepareSector).toHaveBeenCalledWith('sec_1_emerald_foothills', 0);
    expect(window.__FIRE_SHARKER__!.getWorldState()).toBe(world);
    expect(snapshot().sectorLoadError).toBeNull();
    expect(paused()).toBe(false);
  });

  it('bounds a missing host and accepts a later mount', async () => {
    const { snapshot, paused } = await launch(() => display() as unknown as PixiRenderer);
    expect(snapshot().sectorLoadError).toBeNull();
    await vi.advanceTimersByTimeAsync(5_000);
    expect(snapshot().sectorLoadError?.kind).toBe('renderer');
    expect(paused()).toBe(true);
    controller.mountCanvas(host);
    await vi.advanceTimersByTimeAsync(0);
    expect(snapshot().sectorLoadError).toBeNull();
    expect(paused()).toBe(false);
  });

  it('ignores late init after timeout, including when the replacement failed', async () => {
    let finish!: (ok: boolean) => void;
    const first = display();
    first.init.mockReturnValue(new Promise<boolean>((resolve) => { finish = resolve; }));
    const second = display();
    second.init.mockResolvedValue(false);
    const { snapshot, actions, paused } = await launch(vi.fn(() => second as unknown as PixiRenderer)
      .mockReturnValueOnce(first as unknown as PixiRenderer));
    controller.mountCanvas(host);
    await vi.advanceTimersByTimeAsync(25_000);
    expect(snapshot().sectorLoadError?.message).toMatch(/too long/);
    expect(first.dispose).toHaveBeenCalledOnce();
    actions.retrySectorLoad();
    await vi.advanceTimersByTimeAsync(0);
    const error = snapshot().sectorLoadError;
    expect(error?.kind).toBe('renderer');
    finish(true);
    await vi.advanceTimersByTimeAsync(0);
    expect(snapshot().sectorLoadError).toBe(error);
    expect(first.dispose).toHaveBeenCalledOnce();
    expect(paused()).toBe(true);
  });

  it('forwards the deferred sector tick once after remount and ignores the old preparation', async () => {
    const first = display();
    const second = display();
    const { snapshot, paused } = await launch(vi.fn(() => second as unknown as PixiRenderer)
      .mockReturnValueOnce(first as unknown as PixiRenderer));
    controller.mountCanvas(host);
    await vi.advanceTimersByTimeAsync(0);
    let reject!: (error: Error) => void;
    first.prepareSector.mockReturnValue(new Promise<void>((_, fail) => { reject = fail; }));
    const world = window.__FIRE_SHARKER__!.getWorldState()!;
    world.boss.defeated = true;
    world.timeline.sectorClearGraceTicks = 1;
    const internal = controller as unknown as { stepWorldOnce(state: typeof world, p1: number, p2: number): void };
    internal.stepWorldOnce(world, 0, 0);
    expect(world.timeline.sectorId).toBe('sec_2_azure_armada');
    expect(first.onSimTick).not.toHaveBeenCalled();
    controller.mountCanvas(null);
    controller.mountCanvas(host);
    await vi.advanceTimersByTimeAsync(0);
    reject(new Error('stale preparation'));
    await vi.advanceTimersByTimeAsync(0);
    expect(second.prepareSector).toHaveBeenCalledWith('sec_2_azure_armada', 0);
    expect(second.onSimTick).toHaveBeenCalledExactlyOnceWith(world);
    expect(second.dispose).not.toHaveBeenCalled();
    expect(snapshot().sectorLoadError).toBeNull();
    expect(paused()).toBe(true); // Refit still owns the pause.
  });

  it('blocks fallback during retry, retires stalled preparation, and never reopens combat after return', async () => {
    let finish!: () => void;
    const renderer = display();
    renderer.getLastSectorLoadError.mockReturnValueOnce({
      sectorId: 'sec_1_emerald_foothills', failedPacks: [], tileKitFailed: true, message: 'missing terrain',
    });
    const { snapshot, actions, paused } = await launch(() => renderer as unknown as PixiRenderer);
    controller.mountCanvas(host);
    await vi.advanceTimersByTimeAsync(0);
    expect(snapshot().sectorLoadError?.kind).toBe('assets');
    renderer.prepareSector.mockReturnValue(new Promise<void>((resolve) => { finish = resolve; }));
    actions.retrySectorLoad();
    actions.continueWithDegradedAssets();
    expect(paused()).toBe(true);
    await vi.advanceTimersByTimeAsync(25_000);
    expect(renderer.dispose).toHaveBeenCalledOnce();
    expect(snapshot().sectorLoadError?.kind).toBe('renderer');
    actions.openTitle();
    controller.mountCanvas(null);
    finish();
    await vi.advanceTimersByTimeAsync(30_000);
    expect(snapshot()).toMatchObject({ screen: 'title', sectorLoadError: null });
  });

  it('N22-6 & O12-7: passes sectorOriginScrollPx on mid-sector remount/retry and publishes preparingSector while warming', async () => {
    let finishPrepare!: () => void;
    let contextListener: ((lost: boolean) => void) | null = null;
    const first = {
      ...display(),
      setContextLossListener: vi.fn((fn: ((lost: boolean) => void) | null) => {
        contextListener = fn;
      }),
      isContextLost: vi.fn(() => false),
    };
    const second = display();
    second.prepareSector.mockImplementation(() => new Promise<void>((resolve) => { finishPrepare = resolve; }));
    const { snapshot } = await launch(
      vi.fn(() => second as unknown as PixiRenderer).mockReturnValueOnce(first as unknown as PixiRenderer),
    );
    controller.mountCanvas(host);
    await vi.advanceTimersByTimeAsync(0);
    expect(snapshot().preparingSector).toBe(false);

    // Advance mid-sector so totalScrollPxFx differs from sectorStartScrollPxFx.
    const world = window.__FIRE_SHARKER__!.getWorldState()!;
    world.timeline.sectorStartScrollPxFx = 100 * 256;
    world.timeline.totalScrollPxFx = 420 * 256;

    // Trigger WebGL context loss and let the 5 s restore deadline remount the canvas.
    (contextListener as ((lost: boolean) => void) | null)?.(true);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(second.prepareSector).toHaveBeenCalledWith('sec_1_emerald_foothills', 420, 100);
    expect(snapshot().preparingSector).toBe(true);

    finishPrepare();
    await vi.advanceTimersByTimeAsync(0);
    expect(snapshot().preparingSector).toBe(false);
  });

  it('BUG-48: a throw while the prepared sector starts keeps the loop paused behind a retryable error', async () => {
    const renderer = display();
    const { snapshot, actions, paused } = await launch(() => renderer as unknown as PixiRenderer);
    controller.mountCanvas(host);
    await vi.advanceTimersByTimeAsync(0);
    const world = window.__FIRE_SHARKER__!.getWorldState()!;
    world.boss.defeated = true;
    world.timeline.sectorClearGraceTicks = 1;
    renderer.onSimTick.mockImplementationOnce(() => { throw new Error('first frame failed'); });
    renderer.prepareSector.mockResolvedValueOnce(undefined);
    (controller as unknown as { stepWorldOnce(state: typeof world, p1: number, p2: number): void }).stepWorldOnce(world, 0, 0);
    expect(world.timeline.sectorId).toBe('sec_2_azure_armada');
    await vi.advanceTimersByTimeAsync(0);
    expect(snapshot().sectorLoadError).toMatchObject({ sectorId: 'sec_2_azure_armada', kind: 'renderer' });
    expect(snapshot().sectorLoadError?.retrying).not.toBe(true);
    expect(paused()).toBe(true);

    // Retry replays the deferred first frame instead of dropping it.
    actions.retrySectorLoad();
    await vi.advanceTimersByTimeAsync(0);
    expect(renderer.onSimTick).toHaveBeenCalledTimes(2);
    expect(snapshot()).toMatchObject({ sectorLoadError: null, preparingSector: false });
  });

  it('BUG-48: retrying the combat interface before the canvas deadline restarts the full five seconds', async () => {
    const { snapshot, actions } = await launch(() => display() as unknown as PixiRenderer);
    await vi.advanceTimersByTimeAsync(4_500);
    actions.retrySectorLoad();
    await vi.advanceTimersByTimeAsync(4_900);
    expect(snapshot().sectorLoadError).toBeNull();
    await vi.advanceTimersByTimeAsync(100);
    expect(snapshot().sectorLoadError?.kind).toBe('renderer');
  });

  it('BUG-85: leaving combat clears the display deadline', async () => {
    const { snapshot, actions } = await launch(() => display() as unknown as PixiRenderer);
    expect(vi.getTimerCount()).toBeGreaterThan(0);
    actions.openTitle();
    expect(vi.getTimerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(snapshot()).toMatchObject({ screen: 'title', sectorLoadError: null });
  });
});
