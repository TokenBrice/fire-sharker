import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchAsset, withLoadTimeout } from '@render/loadTimeout';
import {
  fetchJsonAsset,
  loadStageTiles,
  peekStageTileData,
  registerStageTileKit,
  unregisterStageTileKit,
  type StageTileSources,
} from '@render/terrain/stageTiles/registry';
import { MAP_COLS, SEA_FRAMES, SEA_ZONES, SPECIAL_COUNT, TILE } from '@render/terrain/stageTiles/geometry';

const id = 'test_stalled_kit';
/** Base64 of `bytes` zero bytes, the exact length `decodeStageTiles` demands. */
const zeros = (bytes: number): string => btoa('\0'.repeat(bytes));
/** One u16 tile index per cell. */
const mapOf = (rows: number): StageTileSources['map'] => ({ rows, cells: zeros(rows * MAP_COLS * 2), landmarks: [] });
const tileSources: StageTileSources = {
  tileset: {
    tileCount: 1, tiles: btoa('\x01'.repeat(TILE * TILE)), colors: ['#123456'],
    sea: {
      size: 1, variants: 1, patterns: btoa('\x01'.repeat(SEA_FRAMES * SEA_ZONES)),
      lut: Array(SPECIAL_COUNT * SEA_FRAMES).fill(1), glint: [1, 1, 1],
    },
  },
  map: mapOf(1),
};

afterEach(() => {
  unregisterStageTileKit(id);
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('bounded asset loading', () => {
  it('aborts a stalled request and drops headers delivered after the deadline', async () => {
    vi.useFakeTimers();
    let finish!: (response: Response) => void;
    const request = vi.fn((_url: string, _init: RequestInit) => new Promise<Response>((resolve) => { finish = resolve; }));
    vi.stubGlobal('fetch', request);
    const read = vi.fn((r: Response) => r.blob());
    const expired = expect(fetchAsset('/sheet.png', read)).rejects.toThrow(/timed out/);
    await vi.advanceTimersByTimeAsync(5_000);
    await expired;
    expect(request.mock.calls[0]![1].signal?.aborted).toBe(true);
    finish(new Response('late'));
    await Promise.resolve();
    expect(read).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('bounds the JSON body even after headers arrive, then accepts a fresh request', async () => {
    vi.useFakeTimers();
    const json = vi.fn(() => new Promise<never>(() => {}));
    const request = vi.fn()
      .mockResolvedValueOnce({ ok: true, json })
      .mockResolvedValueOnce(new Response('', { status: 503 }))
      .mockResolvedValueOnce(Response.json({ ok: true }));
    vi.stubGlobal('fetch', request);
    const expired = expect(fetchJsonAsset('/map.json')).rejects.toThrow(/timed out/);
    await vi.advanceTimersByTimeAsync(5_000);
    await expired;
    expect(json).toHaveBeenCalledOnce();
    expect(request.mock.calls[0]![1].signal.aborted).toBe(true);
    await expect(fetchJsonAsset('/map.json')).rejects.toThrow('HTTP 503');
    await expect(fetchJsonAsset('/map.json')).resolves.toEqual({ ok: true });
    await expect(withLoadTimeout(() => { throw new Error('sync'); })).rejects.toThrow('sync');
    expect(vi.getTimerCount()).toBe(0);
  });

  it('releases the shared pending kit after three stalls and ignores their late results', async () => {
    vi.useFakeTimers();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    let finish!: (value: StageTileSources) => void;
    const stalled = new Promise<StageTileSources>((resolve) => { finish = resolve; });
    const load = vi.fn(() => stalled);
    registerStageTileKit({ sectorId: id, load });
    const pending = loadStageTiles(id);
    expect(loadStageTiles(id)).toBe(pending);
    await vi.advanceTimersByTimeAsync(18_300);
    await expect(pending).resolves.toBeNull();
    expect(load).toHaveBeenCalledTimes(3);
    expect(warn).toHaveBeenCalledOnce();
    expect(peekStageTileData(id)).toBeNull();
    load.mockResolvedValue(tileSources);
    const fresh = await loadStageTiles(id);
    expect(fresh?.rows).toBe(1);
    finish({ ...tileSources, map: mapOf(3) });
    await vi.advanceTimersByTimeAsync(0);
    expect(peekStageTileData(id)).toBe(fresh);
    expect(vi.getTimerCount()).toBe(0);
  });
});
