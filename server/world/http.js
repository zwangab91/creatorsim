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

export const TTL = {
  trend: 10 * 60_000, live: 2 * 60_000, error: 20_000, month: 30 * 24 * 3600_000,
  hot: 15 * 60_000, // hot-search boards
  feed: 3 * 3600_000, // a creator's latest uploads / a publication's newest posts
  catalog: 24 * 3600_000, // evergreen "most popular" catalogs
  backoff: 5 * 60_000, // how long we leave an endpoint alone after it refused us
  stale: 3 * 24 * 3600_000, // how old a cached copy may be when the live source is refusing
};

const MAX_CONCURRENT = 6;
const MAX_CACHE_ENTRIES = 600;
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

// Per-site politeness: at most 2 requests in flight per "lane" (a site, not a hostname — every *.substack.com
// publication shares one lane) and a minimum gap between request starts. Bursts are what get honest clients blocked.
const LANE_MAX = 2;
const LANE_GAP = { youtube: 200, bilibili: 300, substack: 250, 'medium.com': 1500, 'dev.to': 1200, 'algolia.com': 250, 'mastodon.social': 300, 'bsky.app': 150, default: 60 }; // ms between request starts
const lanes = new Map(); // lane -> { active, nextAt, queue }

export function laneOf(url) {
  let host = '';
  try { host = new URL(url).hostname.toLowerCase(); } catch { return 'default'; }
  if (/(^|\.)(youtube\.com|youtu\.be|googlevideo\.com)$/.test(host)) return 'youtube';
  if (/(^|\.)(bilibili\.com|b23\.tv|hdslb\.com)$/.test(host)) return 'bilibili';
  if (/(^|\.)substack\.com$/.test(host)) return 'substack';
  return host.split('.').slice(-2).join('.');
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function enterLane(name) {
  let L = lanes.get(name);
  if (!L) { L = { active: 0, nextAt: 0, queue: [] }; lanes.set(name, L); }
  if (L.active >= LANE_MAX) await new Promise((resolve) => L.queue.push(resolve)); // slot handed over by leaveLane()
  else L.active++;
  const gap = LANE_GAP[name] ?? LANE_GAP.default;
  const wait = L.nextAt - Date.now();
  L.nextAt = Math.max(Date.now(), L.nextAt) + gap;
  if (wait > 0) await sleep(wait);
  return L;
}
function leaveLane(L) {
  const next = L.queue.shift();
  if (next) next(); else L.active--;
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
export async function http(url, { ttl = TTL.live, timeout = 8000, headers = {}, maxBytes = 3_000_000, as = 'text', lane } = {}) {
  const key = `${as}:${maxBytes}:${url}`;
  const hit = cacheGet(key);
  if (hit) return hit;
  if (inflight.has(key)) return inflight.get(key);

  const run = (async () => {
    const L = await enterLane(lane || laneOf(url));
    await acquire();
    const ctrl = new AbortController();
    let timer;
    let out;
    try {
      timer = setTimeout(() => ctrl.abort(), timeout); // the clock starts when the request does, not while it queues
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
      leaveLane(L);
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

/** Read-modify-write one key of a disk cache file (re-reads the file first so parallel processes do not clobber each other). */
function diskMerge(name, key, value) {
  let obj = {};
  try { obj = JSON.parse(fs.readFileSync(path.join(DISK_DIR, `${name}.json`), 'utf8')) || {}; } catch { obj = { ...(diskMem.get(name) || {}) }; }
  obj[key] = value;
  const cut = Date.now() - TTL.month;
  for (const [k, v] of Object.entries(obj)) if (!v || typeof v.ts !== 'number' || v.ts < cut) delete obj[k];
  diskMem.set(name, obj);
  try {
    fs.mkdirSync(DISK_DIR, { recursive: true });
    const tmp = path.join(DISK_DIR, `.${name}.${process.pid}.tmp`);
    fs.writeFileSync(tmp, JSON.stringify(obj));
    fs.renameSync(tmp, path.join(DISK_DIR, `${name}.json`));
  } catch { /* cache is best-effort */ }
}

const cachedInflight = new Map();
const cachedBackoff = new Map(); // key -> timestamp until which we do not ask again

/**
 * Persistent cache for radar catalogs (channel feeds, publication archives, category rankings…).
 * key = "<file>:<rest>" → stored in data/cache/world/radar-<file>.json and survives restarts.
 *  - a copy younger than `ttl` is returned without touching the network;
 *  - otherwise `produce()` runs (deduped while in flight). It must return a JSON-serialisable value, or null/undefined
 *    (or throw) when the source refused / failed;
 *  - on failure we leave the source alone for TTL.backoff and serve the last good copy if it is younger than `stale`.
 * Returns the value, or null when there is nothing usable. Never throws.
 */
export async function cached(key, ttl, produce, { stale = TTL.stale, backoff = TTL.backoff } = {}) {
  const file = `radar-${String(key).split(':')[0].replace(/[^a-z0-9_-]/gi, '') || 'misc'}`;
  const now = Date.now();
  const hit = diskRead(file)[key];
  if (hit && now - hit.ts < ttl) return hit.val;
  const usable = hit && now - hit.ts < stale ? hit.val : null;
  if ((cachedBackoff.get(key) || 0) > now) return usable;
  if (cachedInflight.has(key)) return cachedInflight.get(key);
  const run = (async () => {
    let val = null;
    try { val = await produce(); } catch { val = null; }
    if (val == null) { cachedBackoff.set(key, Date.now() + backoff); return usable; }
    cachedBackoff.delete(key);
    diskMerge(file, key, { ts: Date.now(), val });
    return val;
  })();
  cachedInflight.set(key, run);
  try { return await run; } finally { cachedInflight.delete(key); }
}

/** Age of a cached() entry in ms (Infinity when absent) — lets callers decide what to refresh first. */
export function cachedAge(key) {
  const file = `radar-${String(key).split(':')[0].replace(/[^a-z0-9_-]/gi, '') || 'misc'}`;
  const hit = diskRead(file)[key];
  return hit ? Date.now() - hit.ts : Infinity;
}
