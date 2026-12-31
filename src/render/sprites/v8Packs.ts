/// <reference types="vite/client" />
// v0.8 sprite packs (IMPLEMENTATION_PLAN_V0.8.md §5.2; Phase 6 single v0.8 art path).
//
// Core packs (`corePacks` in `assets/sprites/packs.json`: player planes + pickups/small scouts) load once into the
// permanent Core atlas; per-stage packs (`stagePacks[sectorId]`: stage enemies, boss, landmarks) load lazily on stage
// entry and mount into the Sector atlas (unmounted on stage swap) to keep boot fast and atlas VRAM well under 64 MB.
// The manifests drive the mapping onto the legacy procedural sprite ids, so the renderer keeps calling
// `atlas.get(<legacy id>)`:
//   - `"replaces": "<legacy id>"` on a sprite: the legacy id resolves to this sprite.
//   - `"wreckOf": "<legacy husk id>"`: same, for husk/wreck sprites. `"wreckOf": "<enemy id>"` (a key of ENEMIES)
//     gives that enemy its own wreck, also where the legacy husk is shared or absent (ships).
//   - `"dirSets": [{ "base", "count": 16 | 9 | 8, "replaces" }]` (top level): frames `<base>_dNN` replace runtime rotation
//     of the legacy sprite. 16 = full circle, d00 = pointing up, clockwise. 8 = full circle, d00 = up, d02 = east,
//     d04 = south, d06 = west. 9 = lower half-circle, d00 = west, d04 = south (toward the player), d08 = east.
//     The legacy id itself resolves to the south-facing frame.
// Later packs in `packs.json` override earlier ones; inside a pack an explicit `replaces` beats a dirSet default.
// Unknown fields and entries are ignored.

import { sliceManifestSprites, type AtlasBakedInput, type SpriteManifestV1 } from './atlas';
import { fetchAsset, withLoadTimeout } from '../loadTimeout';
import PACK_LIST from '../../../assets/sprites/packs.json';

// Lazy globs: nothing is fetched or bundled into the main chunk unless the flag is on.
const MANIFESTS = import.meta.glob<SpriteManifestV1>('../../../assets/sprites/*/*.json', { import: 'default' });
const IMAGES = import.meta.glob<string>('../../../assets/sprites/*/*.png', { query: '?url', import: 'default' });

export interface V8DirSet {
  /** Frame ids are `${base}_dNN`. */
  readonly base: string;
  readonly count: 8 | 9 | 16;
}

/** Mapping fields a manifest may carry on top of schema v1. */
export interface V8MappingManifest {
  readonly sprites: readonly { readonly id: string; readonly replaces?: unknown; readonly wreckOf?: unknown }[];
  readonly dirSets?: readonly { readonly base?: unknown; readonly count?: unknown; readonly replaces?: unknown }[];
}

export interface V8Mapping {
  /** Legacy atlas id → manifest sprite id. */
  readonly aliases: ReadonlyMap<string, string>;
  /** Legacy atlas id → direction frame set replacing its runtime rotation. */
  readonly dirSets: ReadonlyMap<string, V8DirSet>;
  /** Enemy id → its own wreck sprite id. */
  readonly wrecks: ReadonlyMap<string, string>;
}

export interface V8SpritePack extends V8Mapping {
  readonly sprites: ReadonlyMap<string, AtlasBakedInput>;
}

export interface V8LoadedPack {
  readonly dir: string;
  readonly manifest: SpriteManifestV1;
  readonly sprites: ReadonlyMap<string, AtlasBakedInput>;
}

export interface V8LoadedPackBundle {
  readonly packs: readonly V8LoadedPack[];
  readonly sprites: ReadonlyMap<string, AtlasBakedInput>;
  readonly dirs: readonly string[];
}

export const v8Frame = (n: number): string => String(n).padStart(2, '0');

/**
 * Resolve the legacy-id mapping of manifests given in pack order. `isEnemyId` tells an enemy id (per-enemy wreck)
 * from a legacy husk sprite id. Sets whose frames are missing are dropped.
 */
export function resolveV8Mapping(manifests: readonly V8MappingManifest[], isEnemyId: (id: string) => boolean): V8Mapping {
  const aliases = new Map<string, string>();
  const dirSets = new Map<string, V8DirSet>();
  const wrecks = new Map<string, string>();
  for (const m of manifests) {
    const validDirSetReplaces = new Set<string>();
    const ids = new Set(m.sprites.map((s) => s.id));
    for (const d of m.dirSets ?? []) {
      const { base, count, replaces } = d;
      if (typeof base !== 'string' || typeof replaces !== 'string' || (count !== 8 && count !== 9 && count !== 16)) continue;
      let complete = true;
      for (let k = 0; k < count; k++) if (!ids.has(`${base}_d${v8Frame(k)}`)) complete = false;
      if (!complete) continue;
      validDirSetReplaces.add(replaces);
      dirSets.set(replaces, { base, count });
      aliases.set(replaces, `${base}_d${v8Frame(count === 16 ? 8 : 4)}`);
    }
    for (const s of m.sprites) {
      if (typeof s.replaces === 'string') {
        aliases.set(s.replaces, s.id);
        if (!validDirSetReplaces.has(s.replaces)) dirSets.delete(s.replaces);
      }
      if (typeof s.wreckOf === 'string') {
        if (isEnemyId(s.wreckOf)) wrecks.set(s.wreckOf, s.id);
        else aliases.set(s.wreckOf, s.id);
      }
    }
  }
  return { aliases, dirSets, wrecks };
}

const DIR16 = Math.PI / 8;
const DIR8 = Math.PI / 4;

/**
 * Frame index in a direction set for a sprite authored facing down and turned by Pixi `rotation` (clockwise).
 * 16: d00 up, d04 east, d08 south, d12 west.
 * 8: d00 up, d02 east, d04 south, d06 west.
 * 9: d00 west, d04 south, d08 east; the upper half clamps to the ends.
 */
export function v8DirIndex(count: 8 | 9 | 16, rotation: number): number {
  if (count === 8) return (((Math.round(rotation / DIR8) + 4) % 8) + 8) % 8;
  const k = Math.round(rotation / DIR16);
  if (count === 16) return (((k + 8) % 16) + 16) % 16;
  let a = rotation % (Math.PI * 2);
  if (a > Math.PI) a -= Math.PI * 2;
  if (a <= -Math.PI) a += Math.PI * 2;
  return Math.max(0, Math.min(8, 4 - Math.round(a / DIR16)));
}

function dataUrlToBlob(url: string): Blob {
  const comma = url.indexOf(',');
  const header = comma >= 0 ? url.slice(5, comma) : '';
  const mime = header.split(';')[0] || 'image/png';
  const body = comma >= 0 ? url.slice(comma + 1) : '';
  const bin = /;base64$/i.test(header)
    ? atob(body)
    : body.replace(/%([0-9a-f]{2})/gi, (_, hex: string) => String.fromCharCode(parseInt(hex, 16)));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type: mime });
}

/**
 * Fetch and decode a PNG sprite sheet (supporting `data:` URIs + `AbortSignal` / `fetchAsset` timeout)
 * into straight RGBA8 pixels using `createImageBitmap` and a `willReadFrequently` 2D context.
 * Shared by `v8Packs` and `StageTileOverlay` (replacing `pixi.js` `Assets`).
 */
export async function decodePngSheet(
  url: string,
  signal?: AbortSignal,
): Promise<{ data: Uint8ClampedArray; width: number; height: number }> {
  if (signal?.aborted) throw signal.reason ?? new Error('v8 sprite pack load aborted');
  // Decode inlined `data:` URIs locally so Tauri's `connect-src 'self'` CSP never blocks `fetch(data:...)`.
  let blob: Blob;
  if (url.startsWith('data:')) {
    blob = dataUrlToBlob(url);
  } else if (signal) {
    const response = await fetch(url, { signal });
    if (signal.aborted) throw signal.reason ?? new Error('v8 sprite pack load aborted');
    if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
    blob = await response.blob();
  } else {
    blob = await fetchAsset(url, (response) => response.blob());
  }
  if (signal?.aborted) throw signal.reason ?? new Error('v8 sprite pack load aborted');
  const bmp = await createImageBitmap(blob, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
  try {
    const canvas =
      typeof OffscreenCanvas !== 'undefined'
        ? new OffscreenCanvas(bmp.width, bmp.height)
        : Object.assign(document.createElement('canvas'), { width: bmp.width, height: bmp.height });
    const ctx = canvas.getContext('2d', { willReadFrequently: true }) as
      | OffscreenCanvasRenderingContext2D
      | CanvasRenderingContext2D
      | null;
    if (!ctx) throw new Error('v8 sprite pack: no 2D context to decode PNG');
    ctx.drawImage(bmp, 0, 0);
    return { data: ctx.getImageData(0, 0, canvas.width, canvas.height).data, width: canvas.width, height: canvas.height };
  } finally {
    bmp.close();
  }
}

/** The manifest of a pack directory: `manifest.json`, else its only JSON file. */
function manifestKey(dir: string): string | undefined {
  const prefix = `../../../assets/sprites/${dir}/`;
  if (MANIFESTS[`${prefix}manifest.json`]) return `${prefix}manifest.json`;
  const keys = Object.keys(MANIFESTS).filter((k) => k.startsWith(prefix));
  return keys.length === 1 ? keys[0] : undefined;
}

const PACK_ORDER = new Map<string, number>(PACK_LIST.packs.map((dir, i) => [dir, i]));
const STAGE_PACKS_MAP: Readonly<Record<string, readonly string[]>> =
  (PACK_LIST as { readonly stagePacks?: Readonly<Record<string, readonly string[]>> }).stagePacks ?? {};
const CORE_PACK_DIRS: readonly string[] =
  (PACK_LIST as { readonly corePacks?: readonly string[] }).corePacks ?? PACK_LIST.packs;

// Packs referenced by >= 2 stages (shared enemy sheets, ~4.5 MB total CPU RAM) are cached across stage swaps;
// boss packs (even `c1-boss`, which Classic S1 and S6 share) and single-stage landmark packs are released when leaving
// a stage so CPU RAM stays bounded.
const SHARED_STAGE_PACK_DIRS: ReadonlySet<string> = (() => {
  const counts = new Map<string, number>();
  for (const dirs of Object.values(STAGE_PACKS_MAP)) {
    for (const d of dirs) counts.set(d, (counts.get(d) ?? 0) + 1);
  }
  const out = new Set<string>();
  for (const [d, c] of counts) if (c >= 2 && !d.endsWith('-boss')) out.add(d);
  return out;
})();

const sharedPackCache = new Map<string, Promise<V8LoadedPack | null>>();
let coreBundlePromise: Promise<V8LoadedPackBundle | null> | null = null;
let decodedCoreBundle: V8LoadedPackBundle | null = null;
let decodedStageSectorId: string | null = null;
let decodedStageBundle: V8LoadedPackBundle | null = null;
/** Single-slot non-blocking prefetch cache (never overwrites or evicts the active stage slot). */
let prefetchedStageSectorId: string | null = null;
let prefetchedStageBundle: V8LoadedPackBundle | null = null;
let prefetchedStagePromise: Promise<V8LoadedPackBundle | null> | null = null;
let latestStageRequestSeq = 0;
const stageLatestReqSeq = new Map<string, number>();
let packCacheEpoch = 0;
let stageCacheEpoch = 0;
const stageBundleLoading = new Map<string, Promise<V8LoadedPackBundle | null>>();
let packLoaderOverride: ((dir: string, signal?: AbortSignal) => Promise<V8LoadedPack | null>) | null = null;

/** Bounded retry attempts for transient pack network/decode failures (total attempts = 1 + V8_PACK_MAX_RETRIES). */
export const V8_PACK_MAX_RETRIES = 2;
const DEFAULT_V8_PACK_RETRY_BASE_MS = 100;
let packRetryBaseDelayMs = DEFAULT_V8_PACK_RETRY_BASE_MS;

/** Test-only helper to clear module-level pack caches between cases. */
export function resetV8PackCacheForTest(): void {
  packCacheEpoch++;
  sharedPackCache.clear();
  coreBundlePromise = null;
  decodedCoreBundle = null;
  releaseV8StagePackCaches();
}

export function releaseV8StagePackCaches(): void {
  stageCacheEpoch++;
  for (const dir of sharedPackCache.keys()) if (!CORE_PACK_DIRS.includes(dir)) sharedPackCache.delete(dir);
  decodedStageSectorId = null;
  decodedStageBundle = null;
  prefetchedStageSectorId = null;
  prefetchedStageBundle = null;
  prefetchedStagePromise = null;
  latestStageRequestSeq++;
  stageLatestReqSeq.clear();
  stageBundleLoading.clear();
}

/** Test-only hook to inject a deterministic pack loader (pass `null` to restore). */
export function setV8PackLoaderForTest(loader: ((dir: string, signal?: AbortSignal) => Promise<V8LoadedPack | null>) | null): void {
  packLoaderOverride = loader;
  resetV8PackCacheForTest();
}

/** Test-only helper to override exponential backoff base delay in ms (pass `null` to restore). */
export function setV8PackRetryDelayMsForTest(delayMs: number | null): void {
  packRetryBaseDelayMs = delayMs ?? DEFAULT_V8_PACK_RETRY_BASE_MS;
}

/** True when sprite pack decoding is available in this runtime (browser PNG decoder or injected test loader). */
export function hasV8PackLoaderAvailable(): boolean {
  return packLoaderOverride !== null || typeof createImageBitmap === 'function';
}

/** Canonical list of session-resident core pack directories from `assets/sprites/packs.json`. */
export function corePackDirs(): readonly string[] {
  return CORE_PACK_DIRS;
}

/** Return any required pack directories absent from `bundle`. */
export function missingPackDirs(
  requiredDirs: readonly string[],
  bundle: V8LoadedPackBundle | null,
): readonly string[] {
  if (!bundle) return [...requiredDirs];
  const present = new Set(bundle.dirs);
  return requiredDirs.filter((d) => !present.has(d));
}

async function delayMs(ms: number): Promise<void> {
  if (ms <= 0) return;
  await new Promise<void>((resolve) => setTimeout(resolve, ms));
}

class InvalidManifest extends Error {}

async function loadPackRawOnce(dir: string, signal: AbortSignal): Promise<V8LoadedPack | null> {
  if (packLoaderOverride) {
    const pack = await packLoaderOverride(dir, signal);
    if (pack && pack.manifest.version !== 1) throw new InvalidManifest('Unsupported manifest version');
    return pack;
  }
  const key = manifestKey(dir);
  if (!key) throw new InvalidManifest('Missing manifest');
  const manifest = await MANIFESTS[key]!();
  signal.throwIfAborted();
  const loadUrl = IMAGES[`../../../assets/sprites/${dir}/${manifest.image}`];
  if (manifest.version !== 1 || !loadUrl) throw new InvalidManifest('Unsupported manifest version or missing image');
  const url = await loadUrl();
  signal.throwIfAborted();
  const png = await decodePngSheet(url, signal);
  signal.throwIfAborted();
  try {
    return { dir, manifest, sprites: sliceManifestSprites(manifest, png.data, png.width) };
  } catch (err) {
    throw new InvalidManifest('Invalid sprite manifest', { cause: err });
  }
}

async function loadPackRaw(dir: string): Promise<V8LoadedPack | null> {
  const core = CORE_PACK_DIRS.includes(dir);
  const epoch = core ? packCacheEpoch : stageCacheEpoch;
  // In headless Node/jsdom without createImageBitmap and without a test loader override,
  // avoid waiting on retry backoffs for an unavailable browser API.
  const maxAttempts = hasV8PackLoaderAvailable() ? V8_PACK_MAX_RETRIES + 1 : 1;
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    if (epoch !== (core ? packCacheEpoch : stageCacheEpoch)) return null;
    if (attempt > 0) {
      await delayMs(packRetryBaseDelayMs * (1 << (attempt - 1)));
      if (epoch !== (core ? packCacheEpoch : stageCacheEpoch)) return null;
    }
    try {
      const pack = await withLoadTimeout((signal) => loadPackRawOnce(dir, signal));
      if (pack !== null) return pack;
    } catch (err) {
      console.warn(`v8 sprite pack ${dir} failed to load`, err);
      if (err instanceof InvalidManifest || err instanceof SyntaxError) return null;
    }
  }
  return null;
}

function loadPack(dir: string): Promise<V8LoadedPack | null> {
  if (SHARED_STAGE_PACK_DIRS.has(dir) || CORE_PACK_DIRS.includes(dir)) {
    const epoch = packCacheEpoch;
    let cached = sharedPackCache.get(dir);
    if (!cached) {
      const req = loadPackRaw(dir).then((pack) => {
        if (pack === null && epoch === packCacheEpoch && sharedPackCache.get(dir) === req) {
          sharedPackCache.delete(dir);
        }
        return pack;
      });
      sharedPackCache.set(dir, req);
      cached = req;
    }
    return cached;
  }
  return loadPackRaw(dir);
}

function packBundleFrom(loaded: readonly V8LoadedPack[]): V8LoadedPackBundle | null {
  if (!loaded.length) return null;
  const ordered = [...loaded].sort((a, b) => (PACK_ORDER.get(a.dir) ?? 0) - (PACK_ORDER.get(b.dir) ?? 0));
  return bundleInOrder(ordered);
}

/** Keep earlier successes across retries in canonical `PACK_ORDER`, with the newest copy of each recovered pack. */
export function mergePackBundles(previous: V8LoadedPackBundle | null, retry: V8LoadedPackBundle): V8LoadedPackBundle {
  const byDir = new Map(previous?.packs.map(pack => [pack.dir, pack]));
  for (const pack of retry.packs) byDir.set(pack.dir, pack);
  return packBundleFrom([...byDir.values()])!;
}

function bundleInOrder(ordered: readonly V8LoadedPack[]): V8LoadedPackBundle {
  const sprites = new Map<string, AtlasBakedInput>();
  for (const p of ordered) for (const [id, s] of p.sprites) sprites.set(id, s);
  return { packs: ordered, sprites, dirs: ordered.map((p) => p.dir) };
}

/** Pack directories required for `sectorId` (excluding core packs already resident in the Core atlas). */
export function stagePackDirsForSector(sectorId: string): readonly string[] {
  return Object.hasOwn(STAGE_PACKS_MAP, sectorId) ? STAGE_PACKS_MAP[sectorId]! : [];
}

/** Load the session-resident core packs (player planes + pickups/small scouts), cached once per session. */
export async function loadV8CorePacks(): Promise<V8LoadedPackBundle | null> {
  if (decodedCoreBundle) return decodedCoreBundle;
  if (!coreBundlePromise) {
    const epoch = packCacheEpoch;
    const req = Promise.all(CORE_PACK_DIRS.map(loadPack)).then((list) => {
      const loaded = list.filter((p): p is V8LoadedPack => p !== null);
      const bundle = packBundleFrom(loaded);
      if (epoch === packCacheEpoch) {
        // Only pin a complete core bundle; transient failures clear the promise so a subsequent call retries.
        if (bundle !== null && loaded.length === CORE_PACK_DIRS.length) {
          decodedCoreBundle = bundle;
        } else if (coreBundlePromise === req) {
          coreBundlePromise = null;
        }
      }
      return bundle;
    });
    coreBundlePromise = req;
  }
  return coreBundlePromise;
}

/** Currently decoded stage pack bundle if it matches `sectorId`, else `null`. */
export function peekV8StagePackBundle(sectorId: string): V8LoadedPackBundle | null {
  if (decodedStageSectorId === sectorId) return decodedStageBundle;
  if (prefetchedStageSectorId === sectorId && prefetchedStageBundle?.dirs.length === stagePackDirsForSector(sectorId).length) {
    return prefetchedStageBundle;
  }
  return null;
}

/**
 * Consume the decoded stage pack bundle for `sectorId`. On a completed prefetch hit, promotes
 * `prefetchedStageBundle` into the active `decodedStage*` slot and clears the prefetch slot so
 * the outgoing stage's boss/landmark RGBA sheets are released from CPU RAM immediately.
 */
export function consumeV8StagePackBundle(sectorId: string): V8LoadedPackBundle | null {
  if (!peekV8StagePackBundle(sectorId)) return null;
  stageLatestReqSeq.set(sectorId, ++latestStageRequestSeq);
  if (decodedStageSectorId === sectorId) return decodedStageBundle;
  if (prefetchedStageSectorId === sectorId && prefetchedStageBundle !== null) {
    const bundle = prefetchedStageBundle;
    decodedStageSectorId = sectorId;
    decodedStageBundle = bundle;
    prefetchedStageSectorId = null;
    prefetchedStageBundle = null;
    prefetchedStagePromise = null;
    return bundle;
  }
  return null;
}

/**
 * Non-blocking background fetch/decode of `sectorId`'s lazy sprite packs into a separate 1-slot
 * prefetch cache without disturbing the active `decodedStageSectorId` slot or VRAM.
 * Errors are ignored silently (real `loadV8StagePacks` handles error reporting & retries).
 */
export function prefetchV8StagePacks(sectorId: string): void {
  if (!hasV8PackLoaderAvailable()) return;
  const dirs = stagePackDirsForSector(sectorId);
  if (!dirs.length) return;
  if (decodedStageSectorId === sectorId && decodedStageBundle !== null) return;
  if (prefetchedStageSectorId === sectorId && (prefetchedStageBundle !== null || prefetchedStagePromise !== null)) return;
  if (stageBundleLoading.has(sectorId)) return;
  const epoch = stageCacheEpoch;
  prefetchedStageSectorId = sectorId;
  prefetchedStageBundle = null;
  const req = Promise.all(dirs.map(loadPack))
    .then((list) => {
      const loaded = list.filter((x): x is V8LoadedPack => x !== null);
      const bundle = packBundleFrom(loaded);
      if (epoch === stageCacheEpoch && prefetchedStageSectorId === sectorId && prefetchedStagePromise === req) {
        prefetchedStagePromise = null;
        if (bundle !== null) {
          prefetchedStageBundle = bundle;
        } else {
          prefetchedStageSectorId = null;
        }
      }
      return bundle;
    })
    .catch(() => {
      if (epoch === stageCacheEpoch && prefetchedStagePromise === req) {
        prefetchedStagePromise = null;
        prefetchedStageSectorId = null;
      }
      return null;
    });
  prefetchedStagePromise = req;
}

/** Load `sectorId`'s lazy sprite packs (reusing cached shared enemy packs; dropping the outgoing stage's boss/landmarks). */
export function loadV8StagePacks(sectorId: string): Promise<V8LoadedPackBundle | null> {
  const epoch = stageCacheEpoch;
  const dirs = stagePackDirsForSector(sectorId);
  if (!dirs.length) return Promise.resolve(null);
  const hit = consumeV8StagePackBundle(sectorId);
  if (hit) return Promise.resolve(hit);
  stageLatestReqSeq.set(sectorId, ++latestStageRequestSeq);
  let p = stageBundleLoading.get(sectorId);
  if (!p) {
    const warm = prefetchedStageSectorId === sectorId;
    const inflight = warm ? prefetchedStagePromise : null;
    const partial = warm ? prefetchedStageBundle : null;
    if (warm) {
      prefetchedStageSectorId = null;
      prefetchedStageBundle = null;
      prefetchedStagePromise = null;
    }
    const basePromise = (async () => {
      const previous = inflight ? await inflight : partial;
      if (epoch !== stageCacheEpoch) return null;
      const missing = missingPackDirs(dirs, previous);
      if (!missing.length) return previous;
      const loaded = await Promise.all(missing.map(loadPack));
      const retry = packBundleFrom(loaded.filter((x): x is V8LoadedPack => x !== null));
      return retry && previous ? mergePackBundles(previous, retry) : retry ?? previous;
    })();
    const req = basePromise.then((bundle) => {
      if (epoch === stageCacheEpoch && stageBundleLoading.get(sectorId) === req) {
        stageBundleLoading.delete(sectorId);
      }
      // Commit to the shared decoded-stage cache only for complete loads of the latest requested sector so
      // superseded loads never clobber a newer stage and transient failures are never pinned for the session.
      if (
        epoch === stageCacheEpoch &&
        bundle !== null &&
        bundle.dirs.length === dirs.length &&
        stageLatestReqSeq.get(sectorId) === latestStageRequestSeq
      ) {
        decodedStageSectorId = sectorId;
        decodedStageBundle = bundle;
        if (prefetchedStageSectorId === sectorId) {
          prefetchedStageSectorId = null;
          prefetchedStageBundle = null;
          prefetchedStagePromise = null;
        }
      }
      return bundle;
    });
    stageBundleLoading.set(sectorId, req);
    p = req;
  }
  return p;
}

/**
 * Promise to await before mounting `sectorId`'s Sector Pack, or `null` when nothing needs loading
 * (flag off or `sectorId`'s packs are already decoded). Mirrors `stageTileKitPending`.
 */
export function v8StagePacksPending(sectorId: string): Promise<V8LoadedPackBundle | null> | null {
  if (consumeV8StagePackBundle(sectorId) !== null) return null;
  return loadV8StagePacks(sectorId);
}

/** Merge core + active stage pack manifests in canonical `packs.json` priority order. */
export function resolveMergedV8Mapping(
  coreBundle: V8LoadedPackBundle | null,
  stageBundle: V8LoadedPackBundle | null,
  isEnemyId: (id: string) => boolean,
): V8Mapping {
  const combined: V8LoadedPack[] = [];
  if (coreBundle) combined.push(...coreBundle.packs);
  if (stageBundle) combined.push(...stageBundle.packs);
  combined.sort((a, b) => (PACK_ORDER.get(a.dir) ?? 0) - (PACK_ORDER.get(b.dir) ?? 0));
  return resolveV8Mapping(
    combined.map((p) => p.manifest as unknown as V8MappingManifest),
    isEnemyId,
  );
}

// p2: the Track S `v8s_player_*` bank-id helper and `V8_PLAYER` sockets (interim P1 Fire Shark stand-in) are retired;
// plane attach points live in ./v8PlaneRigs.ts.

type Px = readonly [number, number];

/**
 * Unit geometry the manifests cannot express (logical px, hull facing down, relative to the hull anchor). Keyed by
 * enemy id (v0.8 unit rigs).
 * - `turret`: split-turret sprite id or dirSet key for units without one in `ENEMY_SPLIT_TURRETS`.
 * - `turretRings`: where the split turret is drawn; several rings draw several turrets.
 * - `linkedTurret` / `linkedSockets`: sprite id (or dirSet key) and sockets for sim-linked `enemy_heavy_turret`
 *   pods; each pod snaps to the socket nearest its sim mount offset scaled by `linkedScale`. Parents must not rotate.
 * - `shadow`: contact shadow offset (default 3, 4). `wakeY`: stern wake offset along the hull.
 */
export interface V8UnitRig {
  readonly turret?: string;
  readonly turretRings?: readonly Px[];
  readonly linkedTurret?: string;
  readonly linkedSockets?: readonly Px[];
  readonly linkedScale?: number;
  readonly shadow?: Px;
  readonly shadowAlpha?: number;
  readonly wakeY?: number;
  readonly bowWakeY?: number;
  readonly wakeScale?: number;
  /** u4: looping frame set `${base}${n}` (n < count) stepped every 2^shift ticks, staggered per enemy uid. */
  readonly pulse?: { readonly base: string; readonly count: number; readonly shift: number };
  /** q2: when the drawn frame is `from` and |vx| >= minVx (fx/tick), draw `${base}bp1` (moving right) or `${base}bm1`. */
  readonly bank?: { readonly from: string; readonly base: string; readonly minVx: number };
  /** q2: prop overlay `${overlay}${drawn id minus base}_${n}` (n < count, every 2^shift ticks) over frames starting with `base`. */
  readonly props?: { readonly base: string; readonly overlay: string; readonly count: number; readonly shift: number };
  // s2: baked-hull muzzle sockets (logical px, facing down) for units whose guns are not separate split-turret sprites.
  readonly muzzleSockets?: readonly Px[];
  // end s2
}

const SHIP_SHADOW: Px = [3, 4];
const EMPLACEMENT: Px = [4, 5];
const STRUCTURE: Px = [7, 8];

/** Stage 2 rigs (assets/sprites/s2-ground/MAPPING.md). */
export const V8_UNIT_RIGS: Readonly<Partial<Record<string, V8UnitRig>>> = {
  enemy_light_tank: { turretRings: [[0, -2]], shadow: [3, 4] },
  enemy_heavy_tank: { turretRings: [[0, -3]], shadow: [3, 4] },
  enemy_desert_convoy: { shadow: [3, 4] },
  enemy_aa_turret: { shadow: EMPLACEMENT },
  enemy_rocket_battery: { shadow: EMPLACEMENT },
  enemy_gunboat: {
    turret: 'v8_gunboat_turret',
    turretRings: [[0, 9]],
    wakeY: -25, // f2: 3 px aft so the stern wake starts behind the transom (was -22)
    bowWakeY: 21,
    wakeScale: 0.95,
    shadow: SHIP_SHADOW,
    shadowAlpha: 0.62, // f1: darker water shadow to the lower-right (was 0.48)
  },
  enemy_destroyer: {
    turretRings: [[0, 29], [0, -33]],
    wakeY: -50, // f2: 3 px aft so the stern wake starts behind the transom (was -47)
    bowWakeY: 46,
    wakeScale: 1.25,
    shadow: SHIP_SHADOW,
    shadowAlpha: 0.62, // f1: darker water shadow to the lower-right (was 0.48)
  },
  enemy_heavy_cruiser: {
    linkedTurret: 'v8_heavy_cruiser_turret',
    linkedSockets: [[0, 41], [0, -47]],
    // s2: baked superfiring fore triple turret B (0, 27) and fore secondary twin mounts (±15, 10)
    muzzleSockets: [[0, 27], [-15, 10], [15, 10]],
    // end s2
    wakeY: -68,
    bowWakeY: 67,
    wakeScale: 1.55,
    shadow: SHIP_SHADOW,
    shadowAlpha: 0.62, // f1: darker water shadow to the lower-right (was 0.48)
  },
  enemy_heavy_landship: {
    linkedSockets: [[0, 11], [0, -15]],
    // s2: flank hull sponson gun muzzles (±22, 0)
    muzzleSockets: [[-22, 0], [22, 0]],
    // end s2
    shadow: [5, 6],
  },
  enemy_fuel_depot: { shadow: STRUCTURE },
  enemy_desert_shutter_bunker: { shadow: STRUCTURE },
  enemy_destructible_hangar: { shadow: STRUCTURE },
  // u1 (c-fort, Classic fortifications; assets/sprites/c-fort/MAPPING.md) — append
  enemy_shutter_bunker: { shadow: STRUCTURE },
  enemy_coastal_battery: { shadow: [5, 6] },
  enemy_citadel_flak_turret: { shadow: EMPLACEMENT },
  enemy_turret_grid_node: { shadow: EMPLACEMENT },
  // q1: taller stepped spire throws a longer shadow; its antenna sweeps (c-fort v8l_radar_spire_a0..a7)
  enemy_radar_spire: { shadow: [6, 7], pulse: { base: 'v8l_radar_spire_a', count: 8, shift: 3 } },
  enemy_bomb_depot: { shadow: STRUCTURE },
  enemy_destructible_bridge: { shadow: EMPLACEMENT },
  // end u1
  // ── u2 (c-rail pack, assets/sprites/c-rail/MAPPING.md): rail cars + Classic vehicles ──
  enemy_rail_locomotive: {
    shadow: [4, 5],
    // s2: front buffer-beam / prow battery (LOCO_FRONT 26 + LOCO_SHIFT 8 = 34)
    muzzleSockets: [[0, 34]],
    // end s2
  },
  enemy_rail_flak_car: { turretRings: [[0, 0]], shadow: [4, 5] },
  enemy_rail_cannon_car: { turretRings: [[0, -2]], shadow: [4, 5] }, // q1: car art 2 px aft so rail-path cars couple
  enemy_heavy_crawler: { turretRings: [[0, -1]], shadow: [4, 5] },
  // q1: rail drone rotor spin loop (c-rail v8l_citadel_rail_drone_r0..r2)
  enemy_citadel_rail_drone: { pulse: { base: 'v8l_citadel_rail_drone_r', count: 3, shift: 1 } },
  // ── end u2 ──
  // ── v0.8 task u3 (append): Classic sea + large air, assets/sprites/c-seaair/MAPPING.md ──
  enemy_sea_convoy: { wakeY: -37, bowWakeY: 34, wakeScale: 1.1, shadow: [4, 5], shadowAlpha: 0.55 },
  enemy_missile_corvette: { turret: 'v8_missile_corvette_turret', turretRings: [[0, 11]] },
  enemy_sky_frigate: { turret: 'v8_sky_frigate_turret', turretRings: [[0, 31], [-10, -27], [10, -27]] },
  // ── end u3 ──
  // q2: in-game bank frames and prop discs for the c-seaair bomber and gunship (assets/sprites/c-seaair/MAPPING.md).
  enemy_torpedo_bomber: {
    bank: { from: 'v8l_torpedo_bomber_d08', base: 'v8l_torpedo_bomber_', minVx: 24 },
    props: { base: 'v8l_torpedo_bomber', overlay: 'v8l_torpedo_bomber_prop', count: 4, shift: 1 },
  },
  enemy_glacier_gunship: {
    bank: { from: 'v8l_glacier_gunship_b0', base: 'v8l_glacier_gunship_', minVx: 24 },
    // s2: twin underwing beam projector lenses (±13, 5)
    muzzleSockets: [[-13, 5], [13, 5]],
    // end s2
  },
  // ── end q2 ──
  // u4 (c-small): the mine drone does not rotate; it loops a 4-frame warning-lamp pulse instead.
  enemy_cryo_mine_drone: { pulse: { base: 'v8s_cryo_mine_drone_', count: 4, shift: 3 } },
  // b1: Classic Stage 1 mini-boss (assets/sprites/c1-boss): long hard hull shadow (deck ~14 px up).
  enemy_classic_heavy_tank: { shadow: [7, 9], shadowAlpha: 0.9 },
  // r1 (core-a, assets/sprites/core-a/MAPPING.md): S-1 Colossus boss drone, 4-frame rotor loop (2 ticks per frame)
  enemy_boss_drone: {
    pulse: { base: 'v8s_boss_drone_', count: 4, shift: 1 },
    // s2: forward amber sensor-eye emitter (0, 3)
    muzzleSockets: [[0, 3]],
    // end s2
  }, // end r1
  // a1: align c-rail supply convoy truck contact shadow with sibling Track L ground vehicles
  enemy_supply_convoy_truck: { shadow: [4, 5] },
  // end a1
  // s2 (re-freeze R2): baked-hull muzzle sockets for s2-air large units (assets/sprites/s2-air/MAPPING.md).
  enemy_super_bomber: {
    bank: { from: 'v8l_super_bomber_b0', base: 'v8l_super_bomber_', minVx: 24 },
    // Only the level hull has a matching overlay. The entire id is the prefix, leaving no direction suffix.
    props: { base: 'v8l_super_bomber_b0', overlay: 'v8l_super_bomber_prop', count: 4, shift: 1 },
    muzzleSockets: [[0, 34], [0, -1]],
  },
  enemy_retrofit_zeppelin: { muzzleSockets: [[-20, 32], [20, 32], [0, 12]] },
  enemy_heavy_gunship: {
    bank: { from: 'v8l_heavy_gunship_b0', base: 'v8l_heavy_gunship_', minVx: 24 },
    muzzleSockets: [[0, -5], [-19, 11], [19, 11], [0, 22]],
  },
  // end s2
  // ── Core V2 S7–S10 bespoke NB3 unit packs (`core-s{7..10}-units`) ──
  enemy_pyro_cluster_pod: {
    pulse: { base: 'v8u_s7_pyro_cluster_pod_', count: 2, shift: 3 },
  },
  enemy_abyssal_sub: {
    wakeY: -25,
    bowWakeY: 22,
    wakeScale: 0.95,
    shadow: SHIP_SHADOW,
    shadowAlpha: 0.62,
  },
  enemy_hydro_carrier: {
    wakeY: -34,
    bowWakeY: 31,
    wakeScale: 1.35,
    shadow: SHIP_SHADOW,
    shadowAlpha: 0.62,
  },
  enemy_squall_vortex_pod: {
    pulse: { base: 'v8u_s8_squall_vortex_pod_', count: 4, shift: 2 },
  },
  enemy_storm_buoy: {
    pulse: { base: 'v8u_s8_storm_buoy_', count: 4, shift: 3 },
  },
  enemy_storm_skiff: {
    bank: { from: 'v8u_s8_storm_skiff_b0', base: 'v8u_s8_storm_skiff_', minVx: 24 },
  },
  enemy_bastion_aegis_projector: {
    pulse: { base: 'v8u_s9_aegis_projector_', count: 4, shift: 2 },
  },
  enemy_sovereign_royal_guard: {
    bank: { from: 'v8u_s10_royal_guard_b0', base: 'v8u_s10_royal_guard_', minVx: 24 },
  },
  enemy_sovereign_prism_relay: {
    pulse: { base: 'v8u_s10_prism_relay_', count: 4, shift: 2 },
  },
  enemy_triarchy_ace: {
    bank: { from: 'v8u_s10_triarchy_ace_b0', base: 'v8u_s10_triarchy_ace_', minVx: 24 },
  },
};
