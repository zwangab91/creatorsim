// CreatorSim server: static client + JSON API. The engine holds the rules; this
// file is the bridge between the engine and the real internet (server/world).
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Store } from './store.js';
import { newPlayer, act, view } from './engine/index.js';
import { publicPlatforms, PLATFORMS, KINDS } from './content/platforms.js';
import { NICHES, ARCHETYPES, THEMES, SHOP, WHY_TAGS, PREFLIGHT, RARITY, SKILLS } from './content/game.js';
import { ALL_CARDS, ANGLE_TEMPLATES } from './content/index.js';
import { HOOK_TYPES, PACKAGE_FIELDS, classifyHook } from './engine/scoring.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');
const PUBLIC = path.join(ROOT, 'public');
const PORT = Number(process.env.PORT || 4173);
const DATA = process.env.CREATORSIM_DATA || path.join(ROOT, 'data');
const store = new Store(DATA);

let world;
try { world = await import('./world/index.js'); } catch (e) {
  console.error('[world] real-platform module failed to load:', e.message);
  const off = async () => ({ ok: false, error: 'Real-platform module unavailable.' });
  world = { CAPS: {}, parseUrl: () => null, normalizeHandle: (p, h) => String(h || '').replace(/^@/, ''), sameHandle: (p, a, b) => String(a).toLowerCase() === String(b).toLowerCase(), fetchPost: off, fetchProfile: off, fetchRecentPosts: off, getTrends: off, getHits: off, getGutPairs: off, suggest: off };
}

const META = {
  platforms: publicPlatforms(), kinds: KINDS, niches: NICHES, archetypes: ARCHETYPES, themes: THEMES, shop: SHOP, whyTags: WHY_TAGS,
  preflight: PREFLIGHT, rarity: RARITY, skills: SKILLS, cards: ALL_CARDS, hookTypes: HOOK_TYPES, packageFields: PACKAGE_FIELDS,
  angles: ANGLE_TEMPLATES, caps: world.CAPS, composeText: Object.fromEntries(Object.values(PLATFORMS).map((p) => [p.id, p.compose('__TEXT__')])),
};

const uerr = (message, status = 400) => Object.assign(new Error(message), { user: true, status });
const ctx = () => ({ now: Date.now(), rng: Math.random });
const langOf = (S) => S.profile.lang || 'en';

// One live object per player: every request mutates the same state, so a slow network
// call in one request (ship verify, sync) can never overwrite another request's save.
const live = new Map();
function getPlayer(pid) {
  let S = live.get(pid);
  if (!S) { S = store.load(pid); if (!S) throw uerr('Unknown player. Start a new game.', 404); live.set(pid, S); if (live.size > 500) live.delete(live.keys().next().value); }
  return S;
}
function run(S, action) {
  const c = ctx(); const out = act(S, action, c); store.save(S);
  if (action.type === 'session.end') { const s = S.sessions[S.sessions.length - 1]; store.appendLog('sessions.jsonl', { pid: S.id, name: S.profile.name, start: s.start, end: s.end, minutes: Math.round((s.end - s.start) / 6000) / 10, activeMinutes: s.activeMin || 0, actions: s.actions, xp: (s.xpEnd ?? S.xp) - s.xpStart, level: S.level, reason: s.reason }); }
  return out;
}
const pack = (S, events = [], extra = {}) => ({ ok: true, state: S, view: view(S, ctx()), events, ...extra });

// ---------- real-world bridges ----------
async function linkAccount(S, a, events) {
  const P = PLATFORMS[a.platform]; if (!P) throw uerr('Unknown platform.');
  const raw = String(a.handle || '').trim(); if (!raw) throw uerr('Enter your handle or profile URL.');
  const handle = world.normalizeHandle(P.id, raw) || raw.replace(/^@/, '');
  let profile = null; let note = null;
  const res = await world.fetchProfile(P.id, raw);
  if (res.ok) profile = res; else note = res.manualOnly ? `${P.name} doesn't expose public numbers — you'll log them by hand (takes 5 seconds).` : `Couldn't read that ${P.name} profile right now (${res.error}). Linked anyway — you can log numbers by hand.`;
  if (!profile && (a.followers === undefined || a.followers === '' || a.followers === null) && !a.confirmManual) return { needManual: true, note, handle };
  const out = run(S, { type: a.rival ? 'rival.add' : 'platform.link', platform: P.id, handle: profile?.handle || handle, profile, followers: a.followers });
  events.push(...out.events);
  if (!a.rival && profile) {
    const rec = await world.fetchRecentPosts(P.id, profile, 15);
    if (rec.ok && rec.items?.length) run(S, { type: 'platform.update', platform: P.id, catalog: rec.items, posts: profile.posts });
  }
  if (a.rival && profile && out.result?.rivalId) {
    const rec = await world.fetchRecentPosts(P.id, profile, 8);
    if (rec.ok) run(S, { type: 'rival.update', id: out.result.rivalId, recent: rec.items });
  }
  return { note, profile: profile ? { name: profile.name, followers: profile.followers, handle: profile.handle } : null };
}

async function shipPiece(S, a, events) {
  const p = S.pieces.find((x) => x.id === a.id); if (!p) throw uerr('That piece no longer exists.');
  const P = PLATFORMS[p.platform];
  const url = String(a.url || '').trim(); if (!/^https?:\/\//i.test(url)) throw uerr('Paste the full link to your live post (starting with https://).');
  const parsed = world.parseUrl(url, p.platform);
  if (parsed && parsed.platform !== p.platform) throw uerr(`That's a ${PLATFORMS[parsed.platform]?.name || parsed.platform} link, but this piece was made for ${P.name}. Remix it for that platform, or paste the ${P.name} link.`);
  if (parsed && parsed.kind === 'profile') throw uerr('That\'s a profile link. Paste the link to the post itself.');
  if (!parsed && p.platform !== 'substack') throw uerr(`That doesn't look like a ${P.name} post link.`);
  const caps = world.CAPS[p.platform] || {};
  let post = null; let note = null;
  const res = await world.fetchPost(url, p.platform);
  if (res.ok) {
    post = res;
    const linked = S.platforms[p.platform];
    const author = res.author?.handle;
    if (linked && author && !world.sameHandle(p.platform, linked.handle, author) && !(linked.externalId && res.author?.id && linked.externalId === res.author.id) && !(linked.name && res.author?.name && linked.name.toLowerCase() === res.author.name.toLowerCase())) {
      throw uerr(`That post is by ${author}, but your linked ${P.name} account is ${linked.handle}. Ship your own work — or re-link the right account in Channels.`);
    }
  } else if (caps.verifyPost && !res.manualOnly) {
    throw uerr(`Couldn't find a live post at that link (${res.error}). Check the URL, make sure the post is public, then try again.`);
  } else {
    note = `${P.name} can't be read from outside, so this ship is on your honor. Log its numbers by hand when you check in.`;
  }
  const out = run(S, { type: 'piece.ship', id: p.id, url: parsed?.url || url, post, publishedAt: post ? null : (res.publishedAt || null) });
  events.push(...out.events);
  // Only after the ship is accepted: link the account the post proved is theirs.
  if (post && !S.platforms[p.platform] && post.author?.handle) {
    try { const r = await linkAccount(S, { platform: p.platform, handle: post.author.url || post.author.handle, confirmManual: true }, events); if (r?.profile) note = `Linked your ${P.name} account (${r.profile.handle}) automatically.`; } catch { /* linking is a bonus */ }
  }
  return { note, verified: !!post };
}

async function syncAll(S, events) {
  const report = [];
  const jobs = [];
  for (const L of Object.values(S.platforms)) {
    jobs.push((async () => {
      const P = PLATFORMS[L.platform];
      const res = await world.fetchProfile(L.platform, L.url || L.handle);
      if (!res.ok || typeof res.followers !== 'number') { report.push({ platform: L.platform, ok: false, manual: true, note: res.ok ? 'No public follower count — log it by hand.' : (res.manualOnly ? 'Log numbers by hand.' : res.error) }); return; }
      const rec = await world.fetchRecentPosts(L.platform, res, 15);
      const out = run(S, { type: 'platform.update', platform: L.platform, followers: res.followers, posts: res.posts, catalog: rec.ok ? rec.items : undefined, source: 'sync' });
      events.push(...out.events); report.push({ platform: L.platform, ok: true, followers: res.followers, name: P.name });
    })());
  }
  for (const p of S.pieces.filter((x) => x.status === 'shipped' && x.url && x.verified).slice(0, 12)) {
    jobs.push((async () => {
      const res = await world.fetchPost(p.url, p.platform);
      if (res.ok && res.stats && Object.keys(res.stats).length) { const out = run(S, { type: 'piece.stats', id: p.id, stats: res.stats, source: 'auto' }); events.push(...out.events); }
    })());
  }
  for (const r of S.rivals.slice(0, 12)) {
    jobs.push((async () => {
      const res = await world.fetchProfile(r.platform, r.url || r.handle);
      if (!res.ok) return;
      const rec = await world.fetchRecentPosts(r.platform, res, 8);
      run(S, { type: 'rival.update', id: r.id, followers: typeof res.followers === 'number' ? res.followers : undefined, recent: rec.ok ? rec.items : undefined });
    })());
  }
  await Promise.allSettled(jobs);
  S.lastSync = Date.now(); store.save(S);
  return report;
}

// Gut Check: real pairs are held server-side until the player commits to an answer.
const gutQueues = new Map();
async function gutNext(S) {
  let q = gutQueues.get(S.id);
  const seen = new Set(S.gut.seen || []);
  if (!q || !q.pairs.length) {
    const res = await world.getGutPairs({ niche: S.profile.niche, lang: langOf(S), count: 14 });
    if (!res.ok || !res.pairs?.length) throw uerr(`Couldn't load real data for Gut Check right now${res.error ? ` (${res.error})` : ''}. Try again in a moment.`, 503);
    let pairs = res.pairs.filter((p) => !seen.has(p.id));
    if (pairs.length < 3) { pairs = res.pairs; S.gut.seen = []; }
    q = { pairs, current: null }; gutQueues.set(S.id, q);
  }
  q.current = q.pairs.shift();
  const c = q.current;
  return { id: c.id, source: c.source, sourceLabel: c.sourceLabel, metricLabel: c.metricLabel, context: c.context || null, a: { text: c.a.text, author: c.a.author || null }, b: { text: c.b.text, author: c.b.author || null }, left: q.pairs.length };
}
function gutAnswer(S, body, events) {
  const q = gutQueues.get(S.id); const c = q?.current;
  if (!c || c.id !== body.pairId) throw uerr('That round expired — deal a new one.');
  const choice = body.choice === 'b' ? 'b' : 'a';
  const winner = c.a.value >= c.b.value ? 'a' : 'b';
  const correct = choice === winner;
  q.current = null;
  S.gut.seen = [...(S.gut.seen || []), c.id].slice(-400);
  const out = run(S, { type: 'gut.result', correct, source: c.source, pairId: c.id });
  events.push(...out.events);
  return { correct, winner, a: c.a, b: c.b, metricLabel: c.metricLabel, ratio: Math.round((Math.max(c.a.value, c.b.value) / Math.max(1, Math.min(c.a.value, c.b.value))) * 10) / 10, streak: S.gut.streak, typeA: classifyHook(c.a.text), typeB: classifyHook(c.b.text) };
}

// Real feeds are messy: drop emoji-only / shortcode-only junk and stop one author flooding a list.
function curate(items, perAuthor = 3) {
  const seen = new Map(); const out = [];
  for (const i of items) {
    const t = String(i.title || '').replace(/:[a-z0-9_]+:/gi, ' ').replace(/https?:\/\/\S+/g, ' ');
    if ((t.match(/[\p{L}\p{N}]/gu) || []).length < 12) continue;
    const who = String(i.author || i.sourceLabel || '').toLowerCase(); const n = seen.get(who) || 0;
    if (who && n >= perAuthor) continue; seen.set(who, n + 1); out.push(i);
  }
  return out;
}

// ---------- routes ----------
const routes = {
  'GET /api/meta': async () => ({ ok: true, meta: META }),
  'POST /api/new': async () => { const S = newPlayer({ id: store.newId(), now: Date.now() }); store.save(S); live.set(S.id, S); return { ok: true, pid: S.id }; },
  'GET /api/state': async (q) => { const S = getPlayer(q.pid); return pack(S); },
  'POST /api/act': async (q, body) => {
    const S = getPlayer(body.pid); const a = body.action || {}; const events = [];
    let extra = {};
    if (a.type === 'piece.ship') extra = await shipPiece(S, a, events);
    else if (a.type === 'platform.link') extra = await linkAccount(S, a, events);
    else if (a.type === 'rival.add') extra = await linkAccount(S, { ...a, rival: true }, events);
    else if (a.type === 'sync') extra = { report: await syncAll(S, events) };
    else if (['gut.result', 'rival.update', 'scout.suggest'].includes(a.type)) throw uerr('Not allowed from the client.');
    else { const out = run(S, a); events.push(...out.events); extra = { result: out.result }; }
    return pack(S, events, extra);
  },
  'GET /api/world/trends': async (q) => { const S = getPlayer(q.pid); const r = await world.getTrends({ niche: S.profile.niche, lang: langOf(S), limit: 40 }); return r.ok ? { ok: true, items: r.items, errors: r.errors || [] } : { ok: false, error: r.error }; },
  'GET /api/world/hits': async (q) => { const S = getPlayer(q.pid); const r = await world.getHits({ niche: S.profile.niche, lang: langOf(S), limit: 60 }); const done = new Set(S.teardowns.map((t) => t.key)); return r.ok ? { ok: true, items: curate(r.items.filter((i) => !done.has(i.url)), 3).slice(0, 30).map((i) => ({ ...i, labRead: classifyHook(i.title) })), errors: r.errors || [] } : { ok: false, error: r.error }; },
  'GET /api/world/suggest': async (q) => {
    const S = getPlayer(q.pid); const term = String(q.q || '').trim().slice(0, 80); if (term.length < 2) throw uerr('Type a topic first.');
    const r = await world.suggest({ q: term, platform: q.platform || 'youtube', lang: langOf(S) });
    if (!r.ok) return { ok: false, error: r.error };
    const out = run(S, { type: 'scout.suggest' });
    return pack(S, out.events, { suggestions: r.suggestions, q: term });
  },
  'GET /api/world/post': async (q) => {
    getPlayer(q.pid); const url = String(q.url || '').trim(); if (!/^https?:\/\//.test(url)) throw uerr('Paste a full link.');
    const r = await world.fetchPost(url);
    if (!r.ok) return { ok: false, error: r.manualOnly ? 'That platform can\'t be read from outside. Type the hook in by hand instead.' : r.error };
    const metric = r.stats?.views != null ? ['views', r.stats.views] : r.stats?.likes != null ? ['likes', r.stats.likes] : [null, null];
    return { ok: true, item: { id: r.id, title: r.title || r.text, url: r.url, author: r.author?.name || r.author?.handle, source: r.platform, sourceLabel: PLATFORMS[r.platform]?.name || r.platform, metricLabel: metric[0], metricValue: metric[1], labRead: classifyHook(r.title || r.text || '') } };
  },
  'POST /api/gut/next': async (q, body) => { const S = getPlayer(body.pid); return { ok: true, pair: await gutNext(S) }; },
  'POST /api/gut/answer': async (q, body) => { const S = getPlayer(body.pid); const events = []; const reveal = gutAnswer(S, body, events); return pack(S, events, { reveal }); },
  'GET /api/admin/sessions': async () => {
    const rows = [];
    for (const id of store.list()) {
      const S = live.get(id) || store.load(id); if (!S) continue;
      for (const s of S.sessions) rows.push({ pid: id, name: S.profile.name, start: new Date(s.start).toISOString(), minutes: Math.round(((s.end || s.last) - s.start) / 6000) / 10, activeMinutes: s.activeMin || 0, open: !s.end, actions: s.actions, level: S.level, xp: S.xp, reason: s.reason });
    }
    return { ok: true, sessions: rows.sort((a, b) => a.start.localeCompare(b.start)) };
  },
};

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' };
function serveStatic(req, res, pathname) {
  let rel = decodeURIComponent(pathname); if (rel === '/' || !path.extname(rel)) rel = '/index.html';
  const file = path.normalize(path.join(PUBLIC, rel));
  if (!file.startsWith(PUBLIC)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (e, buf) => {
    if (e) { res.writeHead(404, { 'content-type': 'text/plain' }); return res.end('Not found'); }
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-cache' });
    res.end(buf);
  });
}
function readBody(req) {
  return new Promise((resolve, reject) => {
    let n = 0; const chunks = [];
    req.on('data', (c) => { n += c.length; if (n > 2e6) { reject(uerr('Too much data.', 413)); req.destroy(); } else chunks.push(c); });
    req.on('end', () => { if (!chunks.length) return resolve({}); try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); } catch { reject(uerr('Bad JSON.')); } });
    req.on('error', reject);
  });
}

const server = http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://x');
  if (!u.pathname.startsWith('/api/')) return serveStatic(req, res, u.pathname);
  const fn = routes[`${req.method} ${u.pathname}`];
  const send = (status, obj) => { res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }); res.end(JSON.stringify(obj)); };
  if (!fn) return send(404, { ok: false, error: 'No such endpoint.' });
  try {
    const body = req.method === 'POST' ? await readBody(req) : {};
    send(200, await fn(Object.fromEntries(u.searchParams), body));
  } catch (e) {
    if (e.user) return send(e.status || 400, { ok: false, error: e.message });
    console.error('[server]', req.method, u.pathname, e);
    send(500, { ok: false, error: 'Something broke on our side. Your progress is safe — try that again.' });
  }
});
server.listen(PORT, () => console.log(`CreatorSim running → http://localhost:${PORT}  (data: ${DATA})`));
