// Thin PixelLab API v2 client with runtime credential loading, disk caching, and usage ledger.
// Never logs, prints, commits, or saves auth headers or secrets.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync, appendFileSync } from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isMain } from '../gfx/cli.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = resolve(__dirname, '..', '..');
export const DEFAULT_RAW_DIR = join(REPO_ROOT, 'agents', 'graphics-review', 'phase1', 'p1c', 'raw');

const API_HOST = 'api.pixellab.ai';
const API_BASE = `https://${API_HOST}/v2`;
/** Generated assets are only downloaded from PixelLab's own domain; URLs in API responses are untrusted input. */
const ASSET_DOMAIN = 'pixellab.ai';
const MAX_DOWNLOAD_BYTES = 32 * 1024 * 1024;
/** Synchronous endpoints render inside the POST, so it gets a longer limit than status and result GETs. */
const POST_TIMEOUT_MS = 300_000;
const GET_TIMEOUT_MS = 60_000;
const SAFE_KEY = /^[A-Za-z0-9._-]+$/;

const ENV_CANDIDATES = [
  join(REPO_ROOT, '.env.local'),
];

let cachedAuthHeader = null;

/**
 * Parse PixelLab credentials at runtime from .env.local (supports both `NAME: \`value\`` and `NAME=value`).
 * Returns ONLY the Authorization header string; never exposes raw contents to callers/logs.
 */
function loadAuthHeader() {
  if (cachedAuthHeader) return cachedAuthHeader;
  const envPath = process.env.PIXELLAB_ENV_FILE || ENV_CANDIDATES.find((p) => existsSync(p));
  if (!envPath || !existsSync(envPath)) {
    throw new Error('PixelLab credentials file (.env.local) not found');
  }
  const raw = readFileSync(envPath, 'utf8');
  const entries = new Map();
  for (const rawLine of raw.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const colonMatch = line.match(/^([A-Z0-9_]+)\s*:\s*(.+)$/);
    const eqMatch = line.match(/^([A-Z0-9_]+)\s*=\s*(.+)$/);
    const match = colonMatch || eqMatch;
    if (!match) continue;
    const key = match[1];
    let val = match[2].trim();
    // Strip matching backticks, single quotes, or double quotes
    if (
      (val.startsWith('`') && val.endsWith('`')) ||
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1).trim();
    }
    entries.set(key, val);
  }
  const auth = entries.get('PIXELLAB_AUTHORIZATION');
  const token = entries.get('PIXELLAB_API_TOKEN');
  if (auth) {
    cachedAuthHeader = auth;
  } else if (token) {
    cachedAuthHeader = token.startsWith('Bearer ') ? token : `Bearer ${token}`;
  } else {
    throw new Error('PixelLab credentials missing PIXELLAB_AUTHORIZATION / PIXELLAB_API_TOKEN');
  }
  return cachedAuthHeader;
}

function assertSafeApiUrl(urlStr) {
  const u = new URL(urlStr);
  if (u.protocol !== 'https:' || u.hostname !== API_HOST) {
    throw new Error(`Refusing to send PixelLab auth header to non-PixelLab host: ${u.origin}`);
  }
  return u.toString();
}

/** Removes the loaded credential (and any bearer token) from text that may end up in an error or a log. */
function redact(text) {
  let out = String(text);
  const secret = cachedAuthHeader?.replace(/^Bearer\s+/i, '');
  if (secret) out = out.replaceAll(secret, '[redacted]');
  return out.replace(/Bearer\s+[^\s"',]+/gi, 'Bearer [redacted]');
}

export async function apiFetch(path, { method = 'GET', body = undefined, base = API_BASE, timeoutMs = method === 'GET' ? GET_TIMEOUT_MS : POST_TIMEOUT_MS } = {}) {
  const url = assertSafeApiUrl(`${base}${path.startsWith('/') ? path : `/${path}`}`);
  const headers = {
    Authorization: loadAuthHeader(),
    Accept: 'application/json',
  };
  let payload;
  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
    payload = JSON.stringify(body);
  }
  let res;
  let text;
  try {
    res = await fetch(url, { method, headers, body: payload, redirect: 'error', signal: AbortSignal.timeout(timeoutMs) });
    text = await res.text();
  } catch (cause) {
    // No `cause`: fetch can quote an invalid Authorization header value in its message.
    const err = new Error(redact(`PixelLab API ${method} ${path} failed: ${cause?.name ?? 'Error'}: ${cause?.message ?? cause}`));
    err.network = true;
    throw err;
  }
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }
  if (!res.ok) {
    const detail = json?.detail
      ? typeof json.detail === 'string'
        ? json.detail
        : JSON.stringify(json.detail)
      : text;
    const err = new Error(`PixelLab API ${method} ${path} failed (${res.status}): ${redact(detail).slice(0, 300)}`);
    err.status = res.status;
    err.quotaOrBilling = res.status === 402 || res.status === 429 || /credit|quota|balance|billing|limit/i.test(detail);
    throw err;
  }
  return json;
}

/** Downloads one generated asset. The URL comes from an API response, so host, size, time and redirects are bounded. */
export async function downloadBinary(urlStr, { timeoutMs = GET_TIMEOUT_MS, maxBytes = MAX_DOWNLOAD_BYTES } = {}) {
  let url;
  try {
    url = new URL(urlStr);
  } catch {
    throw new Error('Refusing to download an asset from an invalid URL');
  }
  const host = url.hostname;
  if (url.protocol !== 'https:' || url.port || url.username || url.password || (host !== ASSET_DOMAIN && !host.endsWith(`.${ASSET_DOMAIN}`))) {
    throw new Error(`Refusing to download an asset from ${url.protocol}//${url.host} (https on ${ASSET_DOMAIN} only)`);
  }
  // Never attach the API credential here: asset URLs are public or pre-signed.
  const res = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(timeoutMs) });
  if (!res.ok) {
    throw new Error(`Download failed (${res.status}) for asset URL`);
  }
  const tooLarge = () => new Error(`Download exceeds ${maxBytes} bytes for asset URL`);
  if (Number(res.headers.get('content-length')) > maxBytes) throw tooLarge();
  const chunks = [];
  let total = 0;
  for await (const chunk of res.body ?? []) {
    total += chunk.length;
    if (total > maxBytes) throw tooLarge();
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

export async function getBalance() {
  return apiFetch('/balance', { method: 'GET' });
}

function recordUsage(rawDir, cacheKey, endpoint, usage) {
  if (!usage) return;
  mkdirSync(rawDir, { recursive: true });
  const entry = {
    ts: new Date().toISOString(),
    cacheKey,
    endpoint,
    usage,
  };
  appendFileSync(join(rawDir, 'usage-ledger.jsonl'), `${JSON.stringify(entry)}\n`);
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

/** Path segment for an ID returned by the API. */
function idSegment(id, what) {
  if (typeof id !== 'string' || !id) throw new Error(`PixelLab response has no ${what}`);
  return encodeURIComponent(id);
}

/** Polls by GET only. Rate limits, server errors and network failures are retried until the deadline. */
export async function pollBackgroundJob(jobId, { intervalMs = 3000, timeoutMs = 300000 } = {}) {
  const path = `/background-jobs/${idSegment(jobId, 'background_job_id')}`;
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    let job = null;
    try {
      job = await apiFetch(path, { method: 'GET' });
    } catch (err) {
      if (!err.network && err.status !== 429 && !(err.status >= 500)) throw err;
    }
    if (job?.status === 'completed') return job;
    if (job?.status === 'failed') {
      const msg = job.last_response ? redact(JSON.stringify(job.last_response)).slice(0, 300) : 'unknown failure';
      const err = new Error(`PixelLab background job ${jobId} failed: ${msg}`);
      err.jobFailed = true;
      throw err;
    }
    await sleep(intervalMs);
  }
  throw new Error(`PixelLab background job ${jobId} timed out after ${timeoutMs}ms`);
}

/**
 * Sanitize request JSON before saving to disk (strips any accidental auth fields;
 * replaces long inline base64 strings with length summaries if desired, or keeps exact payload).
 */
function sanitizeRequestForDisk(endpoint, body) {
  const clean = JSON.parse(JSON.stringify(body));
  delete clean.authorization;
  delete clean.Authorization;
  delete clean.api_key;
  delete clean.token;
  return { endpoint, base: API_BASE, body: clean };
}

const requestHash = (endpoint, body) =>
  createHash('sha256').update(JSON.stringify({ endpoint, body: sanitizeRequestForDisk(endpoint, body).body })).digest('hex');

/** `dir/<prefix><key><suffix>` for a key we did not choose (cache key, storage key, rotation name). */
function keyedPath(dir, key, { prefix = '', suffix = '' } = {}) {
  if (typeof key !== 'string' || !SAFE_KEY.test(key) || /^\.+$/.test(key)) throw new Error(`Unsafe PixelLab key: ${JSON.stringify(key)}`);
  const root = resolve(dir);
  const path = resolve(root, `${prefix}${key}${suffix}`);
  if (!path.startsWith(root + sep)) throw new Error(`PixelLab key escapes its directory: ${JSON.stringify(key)}`);
  return path;
}

/** Write then rename, so an interrupted run never leaves a truncated file that a later run trusts. */
function writeFileAtomic(path, data) {
  const tmp = `${path}.${process.pid}.tmp`;
  writeFileSync(tmp, data);
  renameSync(tmp, path);
}
const writeJson = (path, value) => writeFileAtomic(path, JSON.stringify(value, null, 2));
const readJson = (path) => (existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : null);

const decodeBase64 = (b64) => Buffer.from(b64.includes(',') ? b64.split(',').pop() : b64, 'base64');

/** PNG bytes from any shape the API uses for an image: base64 string, URL string, `{ base64 }` or `{ url }`. */
async function imageBytes(item) {
  const value = typeof item === 'string' ? item : (item?.base64 ?? item?.url);
  if (typeof value !== 'string' || !value) throw new Error('PixelLab response has an empty image');
  const bytes = /^https?:/i.test(value) ? await downloadBinary(value) : decodeBase64(value);
  if (!bytes.length) throw new Error('PixelLab response has an empty image');
  return bytes;
}

/**
 * What is on disk for a request: `meta` when it is finished, `job` when it was POSTed but not finished. Neither one
 * needs another paid POST. Entries for a different request body are ignored.
 */
export function cacheState({ cacheKey, endpoint, body, rawDir = DEFAULT_RAW_DIR }) {
  const dir = keyedPath(rawDir, cacheKey);
  const hash = requestHash(endpoint, body);
  const matching = (name) => {
    const entry = readJson(join(dir, name));
    if (!entry) return null;
    // Entries written before request hashes existed: use the saved request, or trust them when there is none.
    const request = entry.requestHash ? null : readJson(join(dir, 'request.json'));
    const entryHash = entry.requestHash ?? (request ? requestHash(request.endpoint, request.body) : hash);
    return entryHash === hash ? entry : null;
  };
  const meta = matching('meta.json');
  const job = matching('job.json');
  // Lane scripts leave `{ jobId }` behind after finishing, so next to a finished entry it is not pending.
  return { dir, hash, meta, job: meta && job && !job.initial ? null : job };
}

const GENERATE_MODES = new Set(['sync-image', 'async-image', 'tileset', 'tiles-pro', 'map-object', 'object-8dir']);
const inFlight = new Map();

/**
 * Generate or load a cached asset from PixelLab.
 *
 * Supported modes:
 * - 'sync-image': POST returns `{ image: { base64 }, usage }` (e.g. /create-image-pixen, /create-image-pixflux, /rotate)
 * - 'async-image': POST returns `{ background_job_id }`, job.last_response has `images` or `image` (e.g. /generate-image-v2, /inpaint-v3, /animate-with-text-v3)
 * - 'tileset': POST /create-tileset returns `{ background_job_id, tileset_id }`, then GET /tilesets/{tileset_id}
 * - 'tiles-pro': POST /create-tiles-pro returns `{ background_job_id, tile_id }`, then GET /tiles-pro/{tile_id}
 * - 'map-object': POST /map-objects returns `{ background_job_id, object_id }`, then GET /map-objects/{object_id}
 * - 'object-8dir': POST /create-8-direction-object returns `{ background_job_id, object_id }`, then GET /objects/{object_id}
 *
 * An accepted POST is recorded in `job.json` before anything else, so a later failure never pays twice: calling again
 * with the same body resumes that job with GETs. A different body starts a new job. `poll` overrides the
 * `pollBackgroundJob` interval and timeout.
 */
export async function generateCached(options) {
  const dir = keyedPath(options.rawDir ?? DEFAULT_RAW_DIR, options.cacheKey);
  // Calls for one key run one after another, so the second sees the first one's cache instead of paying again.
  const previous = inFlight.get(dir) ?? Promise.resolve();
  const run = previous.then(() => generateOnce(options));
  const settled = run.catch(() => {});
  inFlight.set(dir, settled);
  try {
    return await run;
  } finally {
    if (inFlight.get(dir) === settled) inFlight.delete(dir);
  }
}

async function generateOnce({
  cacheKey,
  endpoint,
  body,
  mode = 'sync-image',
  rawDir = DEFAULT_RAW_DIR,
  force = false,
  poll = {},
}) {
  if (!GENERATE_MODES.has(mode)) throw new Error(`Unknown generateCached mode: ${mode}`);
  const { dir, hash, meta: cached, job: pending } = cacheState({ cacheKey, endpoint, body, rawDir });
  if (!force && cached) return cached;

  const jobPath = join(dir, 'job.json');
  let state = pending;
  if (state && !state.initial) {
    // job.json from a lane script's own runner: `{ jobId, postedAt }`.
    state = { ...state, requestHash: hash, initial: { background_job_id: state.jobId } };
  }
  if (!state) {
    mkdirSync(dir, { recursive: true });
    // An unfinished job for another request body may already be paid for, so keep its ID.
    if (existsSync(jobPath)) renameSync(jobPath, join(dir, `job.${Date.now()}.json`));
    const initial = await apiFetch(endpoint, { method: 'POST', body });
    if (!initial) throw new Error(`PixelLab API POST ${endpoint} returned no JSON`);
    state = { requestHash: hash, endpoint, mode, postedAt: new Date().toISOString(), initial };
    // First thing after acceptance: from here on a retry or a new process resumes with GETs.
    writeJson(jobPath, state);
    // `request.json` identifies entries that have no hash, so it must not name this request while a stale one is there.
    if (!cached) rmSync(join(dir, 'meta.json'), { force: true });
    writeJson(join(dir, 'request.json'), sanitizeRequestForDisk(endpoint, body));
    if (initial.usage) recordUsage(rawDir, cacheKey, endpoint, initial.usage);
    if (initial.enhance_usage) recordUsage(rawDir, cacheKey, `${endpoint}:enhance`, initial.enhance_usage);
  }

  const { initial } = state;
  const usageRecords = [initial.usage, initial.enhance_usage].filter(Boolean);
  const savedFiles = [];
  const save = async (path, item) => {
    writeFileAtomic(path, await imageBytes(item));
    savedFiles.push(path);
    return path;
  };
  const finishJob = async () => {
    let job;
    try {
      job = await pollBackgroundJob(initial.background_job_id, poll);
    } catch (err) {
      // A failed job can never complete, so the next call has to start over.
      if (err.jobFailed) rmSync(jobPath, { force: true });
      throw err;
    }
    if (job.usage) {
      usageRecords.push(job.usage);
      if (!state.jobUsageRecorded) {
        recordUsage(rawDir, cacheKey, `${endpoint}:job`, job.usage);
        state.jobUsageRecorded = true;
        writeJson(jobPath, state);
      }
    }
    return job;
  };
  let extraMeta = {};

  if (mode === 'sync-image') {
    if (initial.image) {
      await save(join(dir, 'raw.png'), initial.image);
    } else if (Array.isArray(initial.images)) {
      for (const [i, im] of initial.images.entries()) await save(join(dir, `raw_${i}.png`), im);
    } else {
      throw new Error(`Unexpected sync-image response keys: ${Object.keys(initial).join(', ')}`);
    }
    extraMeta = { enhanced_prompt: initial.enhanced_prompt ?? null };
  } else if (mode === 'async-image') {
    const lr = (await finishJob()).last_response || {};
    if (Array.isArray(lr.images)) {
      for (const [i, im] of lr.images.entries()) await save(join(dir, `raw_${i}.png`), im);
    } else if (lr.image || lr.image_url) {
      await save(join(dir, 'raw.png'), lr.image ?? lr.image_url);
    } else {
      throw new Error(`Unexpected async-image last_response keys: ${Object.keys(lr).join(', ')}`);
    }
    extraMeta = { jobId: initial.background_job_id };
  } else if (mode === 'tileset') {
    const tilesetId = initial.tileset_id;
    await finishJob();
    const result = await apiFetch(`/tilesets/${idSegment(tilesetId, 'tileset_id')}`, { method: 'GET' });
    const tilesMeta = [];
    const tiles = result.tileset?.tiles || [];
    for (let i = 0; i < tiles.length; i++) {
      const t = tiles[i];
      const p = join(dir, `tile_${String(i).padStart(2, '0')}.png`);
      if (t.image?.base64) await save(p, t.image);
      tilesMeta.push({
        index: i,
        id: t.id ?? null,
        name: t.name ?? null,
        corners: t.corners ?? null,
        bounding_box: t.bounding_box ?? null,
        file: p,
      });
    }
    extraMeta = {
      tileset_id: tilesetId,
      tile_size: result.tileset?.tile_size ?? null,
      terrain_types: result.tileset?.terrain_types ?? null,
      metadata: result.metadata ?? null,
      tiles: tilesMeta,
    };
  } else if (mode === 'tiles-pro') {
    const tileId = initial.tile_id;
    await finishJob();
    const result = await apiFetch(`/tiles-pro/${idSegment(tileId, 'tile_id')}`, { method: 'GET' });
    const tilesMeta = [];
    for (const [k, url] of Object.entries(result.storage_urls || {})) {
      tilesMeta.push({ key: k, file: await save(keyedPath(dir, k, { suffix: '.png' }), { url }) });
    }
    extraMeta = {
      tile_id: tileId,
      kind: result.kind ?? null,
      tile_rules: result.tile_rules ?? null,
      tiles: tilesMeta,
    };
  } else if (mode === 'map-object') {
    const objectId = initial.object_id;
    await finishJob();
    const result = await apiFetch(`/map-objects/${idSegment(objectId, 'object_id')}`, { method: 'GET' });
    const image = result.image?.base64 ? result.image : (result.storage_url ?? result.image_url);
    if (!image) throw new Error(`Unexpected map-object response keys: ${Object.keys(result).join(', ')}`);
    await save(join(dir, 'raw.png'), image);
    extraMeta = { object_id: objectId };
  } else {
    const objectId = initial.object_id;
    await finishJob();
    const result = await apiFetch(`/objects/${idSegment(objectId, 'object_id')}`, { method: 'GET' });
    const rotFiles = {};
    for (const [dirName, val] of Object.entries(result.rotation_urls || result.rotations || {})) {
      if (val) rotFiles[dirName] = await save(keyedPath(dir, dirName, { prefix: 'dir_', suffix: '.png' }), val);
    }
    extraMeta = { object_id: objectId, rotations: rotFiles, rawKeys: Object.keys(result) };
  }
  if (!savedFiles.length) throw new Error(`PixelLab ${mode} response for ${cacheKey} has no images`);

  const meta = {
    cacheKey,
    endpoint,
    mode,
    requestHash: hash,
    createdAt: new Date().toISOString(),
    usage: usageRecords,
    files: savedFiles,
    ...extraMeta,
  };
  writeJson(join(dir, 'meta.json'), meta);
  rmSync(jobPath, { force: true });
  return meta;
}

export function pngFileToApiImage(pngPath) {
  return {
    type: 'base64',
    base64: readFileSync(pngPath).toString('base64'),
    format: 'png',
  };
}

// CLI entrypoint: `node tools/artgen/pixellab.mjs balance`
if (isMain(import.meta.url, { positionals: true })) {
  const cmd = process.argv[2] || 'balance';
  if (cmd === 'balance') {
    const bal = await getBalance();
    console.log(JSON.stringify(bal, null, 2));
  } else {
    console.error('Usage: node tools/artgen/pixellab.mjs balance');
    process.exit(1);
  }
}
