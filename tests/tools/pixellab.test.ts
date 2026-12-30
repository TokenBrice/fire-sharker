// Offline tests for the paid-API clients (`tools/artgen/pixellab.mjs`, `nb3.mjs`). `fetch` is always mocked: nothing here
// may reach the network, and no real credential file is read.
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { hostname, tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { callNanoBanana3Api } from '../../tools/artgen/nb3.mjs';

const TOKEN = 'test-token-0123456789';
const root = mkdtempSync(join(tmpdir(), 'pixellab-test-'));
writeFileSync(join(root, 'env'), `PIXELLAB_API_TOKEN=${TOKEN}\n`);
vi.stubEnv('PIXELLAB_ENV_FILE', join(root, 'env'));
const { apiFetch, cacheState, downloadBinary, generateCached, pollBackgroundJob } = await import(
  /* @vite-ignore */ new URL('../../tools/artgen/pixellab.mjs', import.meta.url).href
);

interface Call { method: string; url: string; init: RequestInit }
type Reply = Response | Error | ((call: Call) => Response | Promise<Response>);
let calls: Call[] = [];
let rawDir = '';

const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status });
const png = (text: string) => Buffer.from(text).toString('base64');

/** Answers each `METHOD /path` from its own queue; the last reply repeats. An unexpected request fails the test. */
function mockApi(routes: Record<string, Reply[]>): void {
  const queues = new Map(Object.entries(routes).map(([key, replies]) => [key, [...replies]]));
  vi.stubGlobal('fetch', async (input: string | URL, init: RequestInit = {}) => {
    const url = new URL(input);
    const call = { method: init.method ?? 'GET', url: url.href, init };
    calls.push(call);
    const queue = queues.get(`${call.method} ${url.pathname.replace(/^\/v2/, '')}`);
    if (!queue?.length) throw new Error(`unexpected request: ${call.method} ${url.href}`);
    const reply = queue.length > 1 ? queue.shift()! : queue[0]!;
    if (reply instanceof Error) throw reply;
    return typeof reply === 'function' ? reply(call) : reply.clone();
  });
}
const count = (method: string) => calls.filter((c) => c.method === method).length;

const ENDPOINT = '/generate-image-v2';
const request = (overrides: object = {}) => ({
  cacheKey: 'hull_v1', endpoint: ENDPOINT, body: { description: 'a hull', seed: 1 }, mode: 'async-image', rawDir,
  poll: { intervalMs: 1, timeoutMs: 2_000 }, ...overrides,
});
const accepted = json({ background_job_id: 'job-1', usage: { type: 'generations', generations: 20 } });
const completed = json({ status: 'completed', last_response: { images: [{ base64: png('one') }, { base64: png('two') }] } });

beforeEach(() => {
  calls = [];
  rawDir = mkdtempSync(join(root, 'raw-'));
});
afterEach(() => vi.unstubAllGlobals());
afterAll(() => {
  vi.unstubAllEnvs();
  rmSync(root, { recursive: true, force: true });
});

describe('paid jobs are posted once', () => {
  it('retries a poll answered with 503 or 429 by GET only', async () => {
    mockApi({
      [`POST ${ENDPOINT}`]: [accepted],
      'GET /background-jobs/job-1': [json({}, 503), json({}, 429), new TypeError('socket closed'), json({ status: 'processing' }), completed],
    });
    const meta = await generateCached(request());
    expect(count('POST')).toBe(1);
    expect(count('GET')).toBe(5);
    expect(meta.files.map((f: string) => readFileSync(f, 'utf8'))).toEqual(['one', 'two']);
    expect(readdirSync(join(rawDir, 'hull_v1')).sort()).toEqual(['meta.json', 'raw_0.png', 'raw_1.png', 'request.json']);
  });

  it('records the job before polling and resumes it after a failed run, even with force', async () => {
    mockApi({ [`POST ${ENDPOINT}`]: [accepted], 'GET /background-jobs/job-1': [json({}, 503)] });
    await expect(generateCached(request({ poll: { intervalMs: 1, timeoutMs: 20 } }))).rejects.toThrow('timed out');
    expect(cacheState(request())).toMatchObject({ meta: null, job: { initial: { background_job_id: 'job-1' } } });

    calls = [];
    mockApi({ 'GET /background-jobs/job-1': [completed] });
    const meta = await generateCached(request({ force: true }));
    expect(count('POST')).toBe(0);
    expect(meta.usage).toEqual([{ type: 'generations', generations: 20 }]);
    expect(cacheState(request())).toMatchObject({ job: null, meta: { jobId: 'job-1' } });
    // The accepted POST was booked once, not again on resume.
    expect(readFileSync(join(rawDir, 'usage-ledger.jsonl'), 'utf8').trim().split('\n')).toHaveLength(1);
  });

  it('resumes a job.json written by a lane script', async () => {
    mkdirSync(join(rawDir, 'hull_v1'));
    writeFileSync(join(rawDir, 'hull_v1/job.json'), JSON.stringify({ jobId: 'job-1' }));
    mockApi({ 'GET /background-jobs/job-1': [completed] });
    expect((await generateCached(request())).files).toHaveLength(2);
    expect(count('POST')).toBe(0);
  });

  it('forgets a job the API reports as failed, so the next call can start over', async () => {
    mockApi({ [`POST ${ENDPOINT}`]: [accepted], 'GET /background-jobs/job-1': [json({ status: 'failed' })] });
    await expect(generateCached(request())).rejects.toThrow('background job job-1 failed');
    expect(cacheState(request()).job).toBeNull();
  });

  it('serializes calls for the same key', async () => {
    mockApi({ [`POST ${ENDPOINT}`]: [accepted], 'GET /background-jobs/job-1': [completed] });
    const metas = await Promise.all([generateCached(request()), generateCached(request()), generateCached(request())]);
    expect(count('POST')).toBe(1);
    expect(metas[1]).toEqual(metas[0]);
    expect(metas[2]).toEqual(metas[0]);
  });
});

describe('request cache', () => {
  const sync = (body: object) => request({ mode: 'sync-image', body });

  it('reuses an identical request and invalidates on another body', async () => {
    mockApi({ [`POST ${ENDPOINT}`]: [json({ image: { base64: png('first') } }), json({ image: { base64: png('second') } })] });
    await generateCached(sync({ seed: 1 }));
    await generateCached(sync({ seed: 1 }));
    expect(count('POST')).toBe(1);
    const meta = await generateCached(sync({ seed: 2 }));
    expect(count('POST')).toBe(2);
    expect(readFileSync(meta.files[0], 'utf8')).toBe('second');
  });

  it('checks entries from before request hashes against their saved request', () => {
    const dir = join(rawDir, 'hull_v1');
    mkdirSync(dir);
    writeFileSync(join(dir, 'raw.png'), 'old');
    writeFileSync(join(dir, 'meta.json'), JSON.stringify({ cacheKey: 'hull_v1', files: [join(dir, 'raw.png')] }));
    expect(cacheState(request()).meta).not.toBeNull();
    writeFileSync(join(dir, 'request.json'), JSON.stringify({ endpoint: ENDPOINT, body: request().body }));
    expect(cacheState(request()).meta).not.toBeNull();
    expect(cacheState(request({ body: { seed: 2 } })).meta).toBeNull();
  });

  it('does not take an old entry for a new request whose POST or poll failed', async () => {
    const dir = join(rawDir, 'hull_v1');
    mkdirSync(dir);
    writeFileSync(join(dir, 'raw.png'), 'old');
    writeFileSync(join(dir, 'meta.json'), JSON.stringify({ cacheKey: 'hull_v1', files: [join(dir, 'raw.png')] }));
    writeFileSync(join(dir, 'request.json'), JSON.stringify({ endpoint: ENDPOINT, body: { seed: 0 } }));
    mockApi({ [`POST ${ENDPOINT}`]: [json({}, 429), accepted], 'GET /background-jobs/job-1': [json({}, 503)] });
    await expect(generateCached(request())).rejects.toMatchObject({ status: 429 });
    expect(cacheState(request())).toMatchObject({ meta: null, job: null });
    await expect(generateCached(request({ poll: { intervalMs: 1, timeoutMs: 20 } }))).rejects.toThrow('timed out');
    expect(cacheState(request())).toMatchObject({ meta: null, job: { initial: { background_job_id: 'job-1' } } });
  });

  it('rejects a finished entry whose file list is empty, malformed or names a missing file', async () => {
    mockApi({ [`POST ${ENDPOINT}`]: [json({ images: [{ base64: png('a') }, { base64: png('b') }] })] });
    const meta = await generateCached(sync({ seed: 1 }));
    const state = () => cacheState(sync({ seed: 1 })).meta;
    expect(state()).toEqual(meta);
    for (const files of [[], undefined, 'raw_0.png', [meta.files[0], null], [meta.files[0], join(rawDir, 'gone.png')]]) {
      writeFileSync(join(rawDir, 'hull_v1/meta.json'), JSON.stringify({ ...meta, files }));
      expect(state(), JSON.stringify(files)).toBeNull();
    }
    writeFileSync(join(rawDir, 'hull_v1/meta.json'), JSON.stringify(meta));
    rmSync(meta.files[1]);
    expect(state()).toBeNull();
  });

  it.each([
    ['no list entries', { images: [] }],
    ['no image field', { usage: { type: 'generations', generations: 1 } }],
    ['an empty image', { images: [{ base64: png('good') }, { base64: '' }] }],
  ])('archives a synchronous result with %s and pays again only with force', async (_, empty) => {
    mockApi({ [`POST ${ENDPOINT}`]: [json(empty), json({ image: { base64: png('good') } })] });
    await expect(generateCached(sync({ seed: 1 }))).rejects.toThrow('has no images');
    const files = () => readdirSync(join(rawDir, 'hull_v1')).map((f) => f.replace(/[0-9a-f]{16}/, 'HASH').replace(/\d{13}/, 'TIME')).sort();
    expect(files()).toEqual(['job.empty.HASH.json', 'request.json']);
    expect(cacheState(sync({ seed: 1 }))).toMatchObject({ meta: null, job: null });
    await expect(generateCached(sync({ seed: 1 }))).rejects.toThrow('pass force');
    expect(count('POST')).toBe(1);

    const meta = await generateCached({ ...sync({ seed: 1 }), force: true });
    expect(count('POST')).toBe(2);
    expect(readFileSync(meta.files[0], 'utf8')).toBe('good');
    expect(files()).toEqual(['job.empty.HASH.TIME.json', 'meta.json', 'raw.png', 'request.json']);
    expect(await generateCached(sync({ seed: 1 }))).toEqual(meta);
    expect(count('POST')).toBe(2);
  });

  it('archives an empty receipt left in job.json by an earlier version', async () => {
    mockApi({ [`POST ${ENDPOINT}`]: [json({ image: { base64: png('good') } })] });
    const { dir, hash } = cacheState(sync({ seed: 1 }));
    mkdirSync(dir);
    writeFileSync(join(dir, 'job.json'), JSON.stringify({ requestHash: hash, initial: { images: [] } }));
    await expect(generateCached(sync({ seed: 1 }))).rejects.toThrow('has no images');
    expect(count('POST')).toBe(0);
    await generateCached({ ...sync({ seed: 1 }), force: true });
    expect(count('POST')).toBe(1);
  });

  it('keeps a paid synchronous result whose download failed, even with force', async () => {
    mockApi({
      [`POST ${ENDPOINT}`]: [json({ image: { url: 'https://api.pixellab.ai/a.png' } })],
      'GET /a.png': [new Response('', { status: 503 }), new Response('image')],
    });
    await expect(generateCached(sync({ seed: 1 }))).rejects.toThrow('Download failed (503)');
    const meta = await generateCached({ ...sync({ seed: 1 }), force: true });
    expect(readFileSync(meta.files[0], 'utf8')).toBe('image');
    expect(count('POST')).toBe(1);
  });

  it('finishes a tileset only when every tile has an image', async () => {
    const tileset = (...images: unknown[]) => json({ tileset: { tiles: images.map((image, id) => ({ id, image })) } });
    const tiles = (overrides = {}) => request({ endpoint: '/create-tileset', mode: 'tileset', ...overrides });
    const one = { base64: png('one') };
    mockApi({
      'POST /create-tileset': [json({ background_job_id: 'job-1', tileset_id: 't1' })],
      'GET /background-jobs/job-1': [json({ status: 'completed' })],
      'GET /tilesets/t1': [tileset(one, null), tileset(one, {}), tileset(one, { base64: png('two') })],
    });
    // A file from an older generation must not stand in for the missing tile.
    mkdirSync(join(rawDir, 'hull_v1'));
    writeFileSync(join(rawDir, 'hull_v1/tile_01.png'), 'stale');
    for (const force of [false, true]) {
      await expect(generateCached(tiles({ force }))).rejects.toThrow('empty image');
      expect(cacheState(tiles())).toMatchObject({ meta: null, job: { initial: { background_job_id: 'job-1' } } });
    }
    const meta = await generateCached(tiles());
    expect(meta.tiles.map((t: { file: string }) => readFileSync(t.file, 'utf8'))).toEqual(['one', 'two']);
    expect(meta.files).toEqual(meta.tiles.map((t: { file: string }) => t.file));
    expect(count('POST')).toBe(1);
  });
});

describe('one payment across processes', () => {
  // `fetch` is replaced inside the child, so it stays offline. It logs every request and, for a POST, runs `onPost`.
  const child = (name: string, onPost: string) => {
    const code = `
      import { appendFileSync, existsSync, writeFileSync } from 'node:fs';
      import { setTimeout as sleep } from 'node:timers/promises';
      const root = ${JSON.stringify(rawDir)};
      globalThis.fetch = async (url, init = {}) => {
        appendFileSync(root + '/requests.log', (init.method ?? 'GET') + ' ' + process.pid + '\\n');
        ${onPost}
      };
      const { generateCached } = await import(${JSON.stringify(new URL('../../tools/artgen/pixellab.mjs', import.meta.url).href)});
      writeFileSync(root + '/ready-${name}', '');
      while (!existsSync(root + '/ready-a') || !existsSync(root + '/ready-b')) await sleep(5);
      console.log(JSON.stringify(await generateCached(${JSON.stringify(request({ mode: 'sync-image' }))})));`;
    const proc = spawn(process.execPath, ['--input-type=module', '-e', code], { env: { ...process.env, PIXELLAB_ENV_FILE: join(root, 'env') } });
    let stdout = '', stderr = '';
    proc.stdout.on('data', (d) => { stdout += d; });
    proc.stderr.on('data', (d) => { stderr += d; });
    const done = new Promise<{ status: number | null; stdout: string; stderr: string }>((res) => proc.on('close', (status) => res({ status, stdout, stderr })));
    return { proc, done };
  };
  const posts = () => (existsSync(join(rawDir, 'requests.log')) ? readFileSync(join(rawDir, 'requests.log'), 'utf8').split('\n').filter((l) => l.startsWith('POST')) : []);
  const deadPid = () => spawnSync(process.execPath, ['-e', '']).pid;
  const lockPath = () => join(rawDir, 'hull_v1/generate.lock');
  const writeLock = (fields: object) => {
    mkdirSync(join(rawDir, 'hull_v1'), { recursive: true });
    writeFileSync(lockPath(), JSON.stringify({ token: 'old', host: hostname(), endpoint: ENDPOINT, ...fields }));
  };
  const good = () => mockApi({ [`POST ${ENDPOINT}`]: [json({ image: { base64: png('good') } })] });
  const sync = (overrides = {}) => request({ mode: 'sync-image', ...overrides });

  it('two processes asking for the same asset send one POST', async () => {
    // Long enough for the other process to reach its own cache check while this POST is open.
    const reply = `await sleep(400); return new Response(JSON.stringify({ image: { base64: '${png('good')}' } }));`;
    const results = await Promise.all([child('a', reply).done, child('b', reply).done]);
    for (const r of results) expect(r.status, r.stderr).toBe(0);
    expect(posts()).toHaveLength(1);
    expect(JSON.parse(results[1]!.stdout)).toEqual(JSON.parse(results[0]!.stdout));
    expect(readdirSync(join(rawDir, 'hull_v1')).sort()).toEqual(['meta.json', 'raw.png', 'request.json']);
  }, 30_000);

  it('does not repeat a POST whose process was killed before the receipt', async () => {
    writeFileSync(join(rawDir, 'ready-b'), '');
    const { proc, done } = child('a', 'await sleep(60_000);');
    await vi.waitFor(() => expect(posts()).toHaveLength(1), { timeout: 20_000 });
    proc.kill('SIGKILL');
    await done;
    good();
    for (const force of [false, true]) await expect(generateCached(sync({ force }))).rejects.toThrow('may already be paid for');
    expect(calls).toEqual([]);
    rmSync(lockPath());
    await generateCached(sync());
    expect(count('POST')).toBe(1);
  }, 30_000);

  it('takes over from a dead process that had not submitted, or had saved its receipt', async () => {
    good();
    writeLock({ pid: deadPid() });
    await generateCached(sync());
    expect(count('POST')).toBe(1);

    calls = [];
    mockApi({ 'GET /background-jobs/job-1': [completed] });
    const { hash, dir } = cacheState(request({ body: { seed: 9 } }));
    writeLock({ pid: deadPid(), submittingAt: 'then' });
    writeFileSync(join(dir, 'job.json'), JSON.stringify({ requestHash: hash, lockToken: 'old', initial: { background_job_id: 'job-1' } }));
    expect((await generateCached(request({ body: { seed: 9 } }))).files).toHaveLength(2);
    expect(count('POST')).toBe(0);
    expect(existsSync(lockPath())).toBe(false);
  });

  it('waits for a lock it cannot prove abandoned, then gives up without a request', async () => {
    mockApi({});
    const lock = { intervalMs: 5, timeoutMs: 40 };
    for (const holder of [{ pid: process.pid }, { pid: deadPid(), host: 'elsewhere' }]) {
      writeLock(holder);
      await expect(generateCached(sync({ lock }))).rejects.toThrow('Timed out');
      expect(existsSync(lockPath())).toBe(true);
    }
    writeFileSync(lockPath(), '');
    await expect(generateCached(sync({ lock }))).rejects.toThrow('Timed out');
    expect(calls).toEqual([]);
  });

  it('releases the lock after a rejected POST', async () => {
    mockApi({ [`POST ${ENDPOINT}`]: [json({}, 429)] });
    await expect(generateCached(sync())).rejects.toMatchObject({ status: 429 });
    expect(existsSync(lockPath())).toBe(false);
  });
});

describe('untrusted names and URLs', () => {
  it('rejects cache keys that are not plain names before any request', async () => {
    mockApi({});
    for (const cacheKey of ['../evil', '..', '.', 'a/b', 'a\\b', '', 'a b', undefined]) {
      await expect(generateCached(request({ cacheKey })), String(cacheKey)).rejects.toThrow('Unsafe PixelLab key');
    }
    expect(calls).toEqual([]);
  });

  it('rejects storage and rotation keys that leave the cache directory', async () => {
    const evil = { base64: png('evil') };
    mockApi({
      'POST /create-tiles-pro': [json({ background_job_id: 'job-1', tile_id: 't1' })],
      'POST /create-8-direction-object': [json({ background_job_id: 'job-1', object_id: 'o1' })],
      'GET /background-jobs/job-1': [json({ status: 'completed' })],
      'GET /tiles-pro/t1': [json({ storage_urls: { '../../evil': 'https://api.pixellab.ai/x.png' } })],
      'GET /objects/o1': [json({ rotations: { '/../../evil': evil } })],
    });
    await expect(generateCached(request({ endpoint: '/create-tiles-pro', mode: 'tiles-pro' }))).rejects.toThrow('Unsafe PixelLab key');
    await expect(generateCached(request({ cacheKey: 'o', endpoint: '/create-8-direction-object', mode: 'object-8dir' }))).rejects.toThrow('Unsafe PixelLab key');
    expect(readdirSync(root).filter((f) => f.includes('evil'))).toEqual([]);
  });

  it('encodes IDs from responses into the request path', async () => {
    mockApi({ 'GET /background-jobs/..%2F..%2Fbalance%3Fx%3D1': [json({ status: 'completed' })] });
    await pollBackgroundJob('../../balance?x=1', { intervalMs: 1 });
    expect(calls).toHaveLength(1);
  });

  it('downloads only over https from PixelLab hosts, without the API credential', async () => {
    mockApi({ 'GET /a.png': [new Response('image')] });
    for (const url of ['http://169.254.169.254/latest', 'https://169.254.169.254/latest', 'http://api.pixellab.ai/a.png', 'https://pixellab.ai.evil.test/a.png',
      'https://evilpixellab.ai/a.png', 'https://user:pw@api.pixellab.ai/a.png', 'https://api.pixellab.ai:8443/a.png', 'file:///etc/passwd', 'not a url']) {
      await expect(downloadBinary(url), url).rejects.toThrow('Refusing to download');
    }
    expect(calls).toEqual([]);
    expect((await downloadBinary('https://cdn.pixellab.ai/a.png')).toString()).toBe('image');
    expect(calls[0]!.init.redirect).toBe('error');
    expect(calls[0]!.init.headers).toBeUndefined();
  });

  it('stops a download above the byte cap, with or without a content length', async () => {
    mockApi({
      'GET /declared.png': [() => new Response('x', { headers: { 'content-length': '999' } })],
      // A function, because cancelling one half of a cloned body waits for the other half.
      'GET /streamed.png': [() => new Response('x'.repeat(200))],
    });
    await expect(downloadBinary('https://api.pixellab.ai/declared.png', { maxBytes: 100 })).rejects.toThrow('exceeds 100 bytes');
    await expect(downloadBinary('https://api.pixellab.ai/streamed.png', { maxBytes: 100 })).rejects.toThrow('exceeds 100 bytes');
  });
});

describe('timeouts and credentials', () => {
  const hang = ({ init }: Call) => new Promise<Response>((_, reject) => {
    init.signal!.addEventListener('abort', () => reject(init.signal!.reason as Error));
  });

  it('aborts a hung request', async () => {
    mockApi({ 'GET /balance': [hang], 'GET /a.png': [hang] });
    await expect(apiFetch('/balance', { timeoutMs: 20 })).rejects.toThrow('TimeoutError');
    await expect(downloadBinary('https://api.pixellab.ai/a.png', { timeoutMs: 20 })).rejects.toMatchObject({ name: 'TimeoutError' });
  });

  it('keeps the token out of API and network errors', async () => {
    mockApi({ 'GET /balance': [json({ detail: `bad token ${TOKEN}` }, 401), new TypeError(`"Bearer ${TOKEN}" is an invalid header value`)] });
    for (let i = 0; i < 2; i++) {
      const error: Error = await apiFetch('/balance').then(() => { throw new Error('expected a rejection'); }, (e: Error) => e);
      expect(error.message).toContain('[redacted]');
      expect(`${error.message}${error.stack}${String(error.cause)}`).not.toContain(TOKEN);
    }
    expect(new Headers(calls[0]!.init.headers).get('authorization')).toBe(`Bearer ${TOKEN}`);
  });

  it('an unreadable or empty GEMINI_API_KEY_FILE throws instead of using another key', async () => {
    mockApi({});
    vi.stubEnv('GEMINI_API_KEY', '');
    vi.stubEnv('GEMINI_API_KEY_FILE', join(root, 'missing-key'));
    await expect(callNanoBanana3Api({ prompt: 'x' })).rejects.toThrow('GEMINI_API_KEY_FILE is set but');
    writeFileSync(join(root, 'empty-key'), '\n');
    vi.stubEnv('GEMINI_API_KEY_FILE', join(root, 'empty-key'));
    await expect(callNanoBanana3Api({ prompt: 'x' })).rejects.toThrow('is empty');
    expect(calls).toEqual([]);
  });
});
