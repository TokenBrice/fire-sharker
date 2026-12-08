// Thin PixelLab API v2 client with runtime credential loading, disk caching, and usage ledger.
// Never logs, prints, commits, or saves auth headers or secrets.
import { existsSync, mkdirSync, readFileSync, writeFileSync, appendFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = resolve(__dirname, '..', '..');
export const DEFAULT_RAW_DIR = join(REPO_ROOT, 'agents', 'graphics-review', 'phase1', 'p1c', 'raw');

const API_HOST = 'api.pixellab.ai';
const API_BASE = `https://${API_HOST}/v2`;

const ENV_CANDIDATES = [
  join(REPO_ROOT, '.env.local'),
  '/home/ahirice/Documents/git/fire-sharker/.env.local',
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

async function apiFetch(path, { method = 'GET', body = undefined, base = API_BASE } = {}) {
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
  const res = await fetch(url, { method, headers, body: payload });
  const text = await res.text();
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
        : JSON.stringify(json.detail).slice(0, 300)
      : text.slice(0, 300);
    const err = new Error(`PixelLab API ${method} ${path} failed (${res.status}): ${detail}`);
    err.status = res.status;
    err.quotaOrBilling = res.status === 402 || res.status === 429 || /credit|quota|balance|billing|limit/i.test(detail);
    throw err;
  }
  return json;
}

async function downloadBinary(urlStr) {
  const res = await fetch(urlStr);
  if (!res.ok) {
    throw new Error(`Download failed (${res.status}) for asset URL`);
  }
  return Buffer.from(await res.arrayBuffer());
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

async function pollBackgroundJob(jobId, { intervalMs = 3000, timeoutMs = 300000 } = {}) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const job = await apiFetch(`/background-jobs/${jobId}`, { method: 'GET' });
    if (job.status === 'completed') return job;
    if (job.status === 'failed') {
      const msg = job.last_response ? JSON.stringify(job.last_response).slice(0, 300) : 'unknown failure';
      throw new Error(`PixelLab background job ${jobId} failed: ${msg}`);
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

function saveBase64Png(outPath, b64) {
  mkdirSync(dirname(outPath), { recursive: true });
  const cleanB64 = b64.includes(',') ? b64.split(',').pop() : b64;
  writeFileSync(outPath, Buffer.from(cleanB64, 'base64'));
}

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
 */
export async function generateCached({
  cacheKey,
  endpoint,
  body,
  mode = 'sync-image',
  rawDir = DEFAULT_RAW_DIR,
  force = false,
}) {
  const dir = join(rawDir, cacheKey);
  const metaPath = join(dir, 'meta.json');
  const reqPath = join(dir, 'request.json');

  if (!force && existsSync(metaPath)) {
    return JSON.parse(readFileSync(metaPath, 'utf8'));
  }

  mkdirSync(dir, { recursive: true });
  writeFileSync(reqPath, JSON.stringify(sanitizeRequestForDisk(endpoint, body), null, 2));

  const initial = await apiFetch(endpoint, { method: 'POST', body });
  const usageRecords = [];
  if (initial.usage) {
    usageRecords.push(initial.usage);
    recordUsage(rawDir, cacheKey, endpoint, initial.usage);
  }
  if (initial.enhance_usage) {
    usageRecords.push(initial.enhance_usage);
    recordUsage(rawDir, cacheKey, `${endpoint}:enhance`, initial.enhance_usage);
  }

  const savedFiles = [];
  let extraMeta = {};

  if (mode === 'sync-image') {
    if (initial.image?.base64) {
      const p = join(dir, 'raw.png');
      saveBase64Png(p, initial.image.base64);
      savedFiles.push(p);
    } else if (Array.isArray(initial.images)) {
      initial.images.forEach((im, i) => {
        const p = join(dir, `raw_${i}.png`);
        saveBase64Png(p, im.base64 || im);
        savedFiles.push(p);
      });
    } else {
      throw new Error(`Unexpected sync-image response keys: ${Object.keys(initial).join(', ')}`);
    }
    extraMeta = { enhanced_prompt: initial.enhanced_prompt ?? null };
  } else if (mode === 'async-image') {
    const job = await pollBackgroundJob(initial.background_job_id);
    if (job.usage) {
      usageRecords.push(job.usage);
      recordUsage(rawDir, cacheKey, `${endpoint}:job`, job.usage);
    }
    const lr = job.last_response || {};
    if (Array.isArray(lr.images)) {
      for (let i = 0; i < lr.images.length; i++) {
        const item = lr.images[i];
        const p = join(dir, `raw_${i}.png`);
        if (typeof item === 'string') {
          if (item.startsWith('http')) writeFileSync(p, await downloadBinary(item));
          else saveBase64Png(p, item);
        } else if (item?.base64) {
          saveBase64Png(p, item.base64);
        } else if (item?.url) {
          writeFileSync(p, await downloadBinary(item.url));
        }
        savedFiles.push(p);
      }
    } else if (lr.image?.base64) {
      const p = join(dir, 'raw.png');
      saveBase64Png(p, lr.image.base64);
      savedFiles.push(p);
    } else if (lr.image_url) {
      const p = join(dir, 'raw.png');
      writeFileSync(p, await downloadBinary(lr.image_url));
      savedFiles.push(p);
    } else {
      throw new Error(`Unexpected async-image last_response keys: ${Object.keys(lr).join(', ')}`);
    }
    extraMeta = { jobId: initial.background_job_id };
  } else if (mode === 'tileset') {
    const tilesetId = initial.tileset_id;
    const job = await pollBackgroundJob(initial.background_job_id);
    if (job.usage) {
      usageRecords.push(job.usage);
      recordUsage(rawDir, cacheKey, `${endpoint}:job`, job.usage);
    }
    const result = await apiFetch(`/tilesets/${tilesetId}`, { method: 'GET' });
    const tilesMeta = [];
    const tiles = result.tileset?.tiles || [];
    for (let i = 0; i < tiles.length; i++) {
      const t = tiles[i];
      const p = join(dir, `tile_${String(i).padStart(2, '0')}.png`);
      if (t.image?.base64) {
        saveBase64Png(p, t.image.base64);
        savedFiles.push(p);
      }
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
    const job = await pollBackgroundJob(initial.background_job_id);
    if (job.usage) {
      usageRecords.push(job.usage);
      recordUsage(rawDir, cacheKey, `${endpoint}:job`, job.usage);
    }
    const result = await apiFetch(`/tiles-pro/${tileId}`, { method: 'GET' });
    const urls = result.storage_urls || {};
    const tilesMeta = [];
    for (const [k, url] of Object.entries(urls)) {
      const p = join(dir, `${k}.png`);
      writeFileSync(p, await downloadBinary(url));
      savedFiles.push(p);
      tilesMeta.push({ key: k, file: p });
    }
    extraMeta = {
      tile_id: tileId,
      kind: result.kind ?? null,
      tile_rules: result.tile_rules ?? null,
      tiles: tilesMeta,
    };
  } else if (mode === 'map-object') {
    const objectId = initial.object_id;
    const job = await pollBackgroundJob(initial.background_job_id);
    if (job.usage) {
      usageRecords.push(job.usage);
      recordUsage(rawDir, cacheKey, `${endpoint}:job`, job.usage);
    }
    const result = await apiFetch(`/map-objects/${objectId}`, { method: 'GET' });
    const p = join(dir, 'raw.png');
    if (result.image?.base64) {
      saveBase64Png(p, result.image.base64);
      savedFiles.push(p);
    } else if (result.storage_url || result.image_url) {
      writeFileSync(p, await downloadBinary(result.storage_url || result.image_url));
      savedFiles.push(p);
    } else {
      throw new Error(`Unexpected map-object response keys: ${Object.keys(result).join(', ')}`);
    }
    extraMeta = { object_id: objectId };
  } else if (mode === 'object-8dir') {
    const objectId = initial.object_id;
    const job = await pollBackgroundJob(initial.background_job_id);
    if (job.usage) {
      usageRecords.push(job.usage);
      recordUsage(rawDir, cacheKey, `${endpoint}:job`, job.usage);
    }
    const result = await apiFetch(`/objects/${objectId}`, { method: 'GET' });
    const rotUrls = result.rotation_urls || result.rotations || {};
    const rotFiles = {};
    for (const [dirName, val] of Object.entries(rotUrls)) {
      const p = join(dir, `dir_${dirName}.png`);
      if (typeof val === 'string' && val.startsWith('http')) {
        writeFileSync(p, await downloadBinary(val));
        savedFiles.push(p);
        rotFiles[dirName] = p;
      } else if (val?.base64) {
        saveBase64Png(p, val.base64);
        savedFiles.push(p);
        rotFiles[dirName] = p;
      }
    }
    extraMeta = { object_id: objectId, rotations: rotFiles, rawKeys: Object.keys(result) };
  } else {
    throw new Error(`Unknown generateCached mode: ${mode}`);
  }

  const meta = {
    cacheKey,
    endpoint,
    mode,
    createdAt: new Date().toISOString(),
    usage: usageRecords,
    files: savedFiles,
    ...extraMeta,
  };
  writeFileSync(metaPath, JSON.stringify(meta, null, 2));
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
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const cmd = process.argv[2] || 'balance';
  if (cmd === 'balance') {
    const bal = await getBalance();
    console.log(JSON.stringify(bal, null, 2));
  } else {
    console.error('Usage: node tools/artgen/pixellab.mjs balance');
    process.exit(1);
  }
}
