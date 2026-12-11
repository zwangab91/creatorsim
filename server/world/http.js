// Shared HTTP helper for every real-world call the game makes.
//
// Ground rules (they are product policy, not just implementation detail):
//  - We identify honestly as an automated client (no browser impersonation, no forged Referer/cookies).
//  - We only read public, unauthenticated endpoints. If a site refuses (403/412/429/login wall) we stop and the
//    caller falls back to manual entry — we never try to get around a refusal.
//  - Short timeouts, bounded response size, TTL cache, in-flight dedupe and a concurrency cap keep us polite and snappy.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const USER_AGENT = process.env.CREATORSIM_UA || 'Mozilla/5.0 (compatible; creator-stats-client/0.1)';

export const TTL = { trend: 10 * 60_000, live: 2 * 60_000, error: 20_000, month: 30 * 24 * 3600_000 };

const MAX_CONCURRENT = 6;
const MAX_CACHE_ENTRIES = 400;
const cache = new Map(); // key -> { exp, val }
const inflight = new Map(); // key -> Promise
let active = 0;
const waiters = [];

function acquire() {
  if (active < MAX_CONCURRENT) { active++; return Promise.resolve(); }
  return new Promise((resolve) => waiters.push(resolve)); // slot is handed over by release()
}
function release() {
  const next = waiters.shift();
  if (next) next(); else active--;
}

function cacheGet(key) {
  const hit = cache.get(key);
  if (!hit) return null;
  if (hit.exp < Date.now()) { cache.delete(key); return null; }
  return hit.val;
}
function cacheSet(key, val, ttl) {
  if (ttl <= 0) return;
  if (cache.size >= MAX_CACHE_ENTRIES) {
    const now = Date.now();
    for (const [k, v] of cache) if (v.exp < now) cache.delete(k);
    while (cache.size >= MAX_CACHE_ENTRIES) cache.delete(cache.keys().next().value);
  }
  cache.set(key, { exp: Date.now() + ttl, val });
}

export function clearHttpCache() { cache.clear(); }

async function readBody(res, maxBytes) {
  if (!res.body) return '';
  const reader = res.body.getReader();
  const chunks = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    size += value.byteLength;
    if (size >= maxBytes) { try { await reader.cancel(); } catch { /* ignore */ } break; }
  }
  return new TextDecoder('utf-8').decode(Buffer.concat(chunks));
}

function describeError(e, timeout) {
  if (e?.name === 'AbortError' || e?.name === 'TimeoutError') return `timed out after ${Math.round(timeout / 1000)}s`;
  const cause = e?.cause?.code || e?.cause?.message;
  return `network error${cause ? ` (${cause})` : e?.message ? ` (${e.message})` : ''}`;
}

/**
 * GET a URL. Never throws.
 * @returns {Promise<{ok:boolean, status:number, url:string, text?:string, data?:any, error?:string}>}
 */
export async function http(url, { ttl = TTL.live, timeout = 8000, headers = {}, maxBytes = 3_000_000, as = 'text' } = {}) {
  const key = `${as}:${maxBytes}:${url}`;
  const hit = cacheGet(key);
  if (hit) return hit;
  if (inflight.has(key)) return inflight.get(key);

  const run = (async () => {
    await acquire();
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeout);
    let out;
    try {
      const res = await fetch(url, {
        redirect: 'follow',
        signal: ctrl.signal,
        headers: {
          'user-agent': USER_AGENT,
          accept: as === 'json' ? 'application/json, text/plain;q=0.8, */*;q=0.5' : 'text/html, application/xhtml+xml, application/xml;q=0.9, */*;q=0.8',
          'accept-language': 'en-US,en;q=0.9',
          ...headers,
        },
      });
      const text = await readBody(res, maxBytes);
      if (!res.ok) {
        out = { ok: false, status: res.status, url: res.url || url, text, error: `HTTP ${res.status}` };
      } else if (as === 'json') {
        try { out = { ok: true, status: res.status, url: res.url || url, data: JSON.parse(text) }; }
        catch { out = { ok: false, status: res.status, url: res.url || url, text, error: 'response was not JSON' }; }
      } else {
        out = { ok: true, status: res.status, url: res.url || url, text };
      }
    } catch (e) {
      out = { ok: false, status: 0, url, error: describeError(e, timeout) };
    } finally {
      clearTimeout(timer);
      release();
    }
    cacheSet(key, out, out.ok ? ttl : Math.min(ttl, TTL.error));
    return out;
  })();

  inflight.set(key, run);
  try { return await run; } finally { inflight.delete(key); }
}

export const getJson = (url, opts = {}) => http(url, { ...opts, as: 'json' });
export const getText = (url, opts = {}) => http(url, { ...opts, as: 'text' });

/** Turn a failed http() result into a short human sentence. */
export function explain(res, what = 'The site') {
  if (!res) return `${what} did not respond`;
  if (res.status === 404) return `${what} says this does not exist (deleted, private, or a typo?)`;
  if (res.status === 401 || res.status === 403) return `${what} refused access (private, or automated reads are not allowed)`;
  if (res.status === 412 || res.status === 429) return `${what} is rate-limiting or blocking automated reads right now`;
  if (res.status >= 500) return `${what} is having server trouble (HTTP ${res.status})`;
  return `${what}: ${res.error || 'unknown error'}`;
}

/** A failed http() result → the standard { ok:false, error, retryable } shape. retryable = transient (rate limit, outage, offline). */
export function failHttp(res, what, extra = {}) {
  const status = res?.status ?? 0;
  const retryable = !res || status === 0 || status === 412 || status === 429 || status >= 500;
  return { ok: false, error: explain(res, what), ...(retryable ? { retryable: true } : {}), ...extra };
}

// ---------- tiny JSON disk cache (long-lived lookups such as YouTube handle → channelId) ----------

const DATA_DIR = process.env.CREATORSIM_DATA_DIR
  ? path.resolve(process.env.CREATORSIM_DATA_DIR)
  : path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../data');
const DISK_DIR = path.join(DATA_DIR, 'cache', 'world');
const diskMem = new Map();

export function diskRead(name) {
  if (diskMem.has(name)) return diskMem.get(name);
  let obj = {};
  try { obj = JSON.parse(fs.readFileSync(path.join(DISK_DIR, `${name}.json`), 'utf8')) || {}; } catch { /* first run */ }
  diskMem.set(name, obj);
  return obj;
}

export function diskWrite(name, obj) {
  diskMem.set(name, obj);
  try {
    fs.mkdirSync(DISK_DIR, { recursive: true });
    fs.writeFileSync(path.join(DISK_DIR, `${name}.json`), JSON.stringify(obj));
  } catch { /* cache is best-effort */ }
}
