// Bluesky — fully public AT Protocol AppView API. No auth, exact numbers.
import { getJson, TTL, failHttp } from './http.js';
import { normalizeHandle } from './urls.js';
import { cleanText, fail, pickStats, toIso } from './util.js';

const API = 'https://public.api.bsky.app/xrpc';
export const WHATS_HOT = 'at://did:plc:z72i7hdynmk6r22z27h6tvur/app.bsky.feed.generator/whats-hot';

const rkeyOf = (uri) => String(uri || '').split('/').pop();
export const bskyPostUrl = (handleOrDid, uri) => `https://bsky.app/profile/${handleOrDid}/post/${rkeyOf(uri)}`;

function mapPost(post) {
  const text = cleanText(post.record?.text || '');
  const handle = post.author?.handle && post.author.handle !== 'handle.invalid' ? post.author.handle : post.author?.did;
  return {
    id: rkeyOf(post.uri),
    url: bskyPostUrl(handle, post.uri),
    title: cleanText(text, 120) || '(media post)',
    text,
    publishedAt: toIso(post.record?.createdAt || post.indexedAt),
    stats: pickStats({ likes: post.likeCount, comments: post.replyCount, shares: (post.repostCount || 0) + (post.quoteCount || 0) }),
    author: { handle, name: post.author?.displayName || handle, url: `https://bsky.app/profile/${handle}`, externalId: post.author?.did },
    langs: post.record?.langs || [],
    labeled: (post.labels || []).length > 0,
  };
}

export async function bskyProfile(input) {
  const handle = normalizeHandle('bluesky', input);
  if (!handle) return fail('Enter a Bluesky handle (like you.bsky.social).');
  const res = await getJson(`${API}/app.bsky.actor.getProfile?actor=${encodeURIComponent(handle)}`);
  if (!res.ok) {
    return res.status === 400 ? fail(`Bluesky could not find "${handle}" — check the handle.`) : failHttp(res, 'Bluesky');
  }
  const p = res.data;
  return {
    ok: true, platform: 'bluesky', handle: p.handle, name: p.displayName || p.handle, url: `https://bsky.app/profile/${p.handle}`,
    bio: cleanText(p.description, 300) || undefined,
    followers: p.followersCount ?? undefined, posts: p.postsCount ?? undefined, externalId: p.did, source: 'api',
  };
}

async function resolveDid(handle) {
  if (handle.startsWith('did:')) return { did: handle };
  const res = await getJson(`${API}/com.atproto.identity.resolveHandle?handle=${encodeURIComponent(handle)}`, { ttl: TTL.trend });
  if (res.ok && res.data?.did) return { did: res.data.did };
  return res.status === 400 || res.ok ? fail(`Bluesky could not find the account "${handle}".`) : failHttp(res, 'Bluesky');
}

export async function bskyPost(parsed) {
  const handle = normalizeHandle('bluesky', parsed.handle);
  if (!handle) return fail('That Bluesky link has no account in it.');
  const resolved = await resolveDid(handle);
  if (!resolved.did) return resolved;
  const did = resolved.did;
  const uri = `at://${did}/app.bsky.feed.post/${parsed.id}`;
  const res = await getJson(`${API}/app.bsky.feed.getPosts?uris=${encodeURIComponent(uri)}`);
  if (!res.ok) return failHttp(res, 'Bluesky');
  const post = res.data?.posts?.[0];
  if (!post) return fail('Bluesky says this post does not exist (deleted, or a typo in the link?).');
  const m = mapPost(post);
  return {
    ok: true, platform: 'bluesky', id: m.id, url: m.url, title: m.title, text: m.text,
    author: m.author, publishedAt: m.publishedAt, stats: m.stats, source: 'api', verifiedLive: true,
  };
}

export async function bskyRecentPosts(input, limit = 15) {
  const actor = typeof input === 'object' && input ? (input.externalId || input.handle) : normalizeHandle('bluesky', input);
  if (!actor) return fail('Enter a Bluesky handle (like you.bsky.social).');
  const n = Math.min(100, Math.max(limit * 2, 20));
  const res = await getJson(`${API}/app.bsky.feed.getAuthorFeed?actor=${encodeURIComponent(actor)}&limit=${n}&filter=posts_no_replies`);
  if (!res.ok) return res.status === 400 ? fail(`Bluesky could not find "${actor}".`) : failHttp(res, 'Bluesky');
  const items = (res.data?.feed || [])
    .filter((f) => !f.reason && f.post?.record && !f.post.record.reply) // own posts only: no reposts, no replies
    .map((f) => mapPost(f.post))
    .slice(0, limit)
    .map(({ id, url, title, publishedAt, stats }) => ({ id, url, title, publishedAt, stats }));
  return { ok: true, items, source: 'api' };
}

// ---------------- niche accounts: public account search + each account's own feed ----------------
// (app.bsky.feed.searchPosts answers 403 to unauthenticated clients, so posts are reached through their authors.)

const HIDE_LABELS = new Set(['!no-unauthenticated', '!hide', '!warn', 'porn', 'sexual', 'nudity', 'graphic-media', 'spam', 'impersonation']);
const labelVals = (labels) => (Array.isArray(labels) ? labels.map((l) => String(l?.val || '')).filter(Boolean) : []);
/** An account that asked not to be shown to logged-out readers (or that carries a moderation label) is left alone. */
export const bskyHidden = (labels) => labelVals(labels).some((v) => HIDE_LABELS.has(v));

const mapActor = (a) => ({
  did: a.did, handle: a.handle && a.handle !== 'handle.invalid' ? a.handle : '', name: cleanText(a.displayName || a.handle || '', 80),
  bio: cleanText(a.description || '', 300), labels: labelVals(a.labels),
  ...(Number.isFinite(a.followersCount) ? { followers: a.followersCount } : {}), ...(Number.isFinite(a.postsCount) ? { posts: a.postsCount } : {}),
});

/** Public account search: matches display names and bios. No follower counts here — see bskyProfiles(). */
export async function bskySearchActors(q, limit = 25) {
  const query = cleanText(q, 60);
  if (!query) return fail('Nothing to search for.');
  const res = await getJson(`${API}/app.bsky.actor.searchActors?q=${encodeURIComponent(query)}&limit=${Math.max(1, Math.min(100, limit))}`, { ttl: TTL.trend });
  if (!res.ok || !Array.isArray(res.data?.actors)) return failHttp(res, 'Bluesky');
  return { ok: true, q: query, actors: res.data.actors.filter((a) => a?.did).map(mapActor) };
}

/** Detailed profiles (followers, post count) for up to 25 handles / DIDs per request. */
export async function bskyProfiles(actors) {
  const list = [...new Set((actors || []).map((a) => String(a || '').trim()).filter(Boolean))].slice(0, 25);
  if (!list.length) return { ok: true, profiles: [] };
  const res = await getJson(`${API}/app.bsky.actor.getProfiles?${list.map((a) => `actors=${encodeURIComponent(a)}`).join('&')}`, { ttl: TTL.trend });
  if (!res.ok || !Array.isArray(res.data?.profiles)) return failHttp(res, 'Bluesky');
  return { ok: true, profiles: res.data.profiles.filter((p) => p?.did).map(mapActor) };
}

/** Starter packs are public, human-curated account lists ("Food Writers", "Science communicators"…): search them by topic. */
export async function bskyStarterPacks(q, limit = 12) {
  const query = cleanText(q, 60);
  if (!query) return fail('Nothing to search for.');
  const res = await getJson(`${API}/app.bsky.graph.searchStarterPacks?q=${encodeURIComponent(query)}&limit=${Math.max(1, Math.min(25, limit))}`, { ttl: TTL.trend, maxBytes: 2_000_000 });
  if (!res.ok || !Array.isArray(res.data?.starterPacks)) return failHttp(res, 'Bluesky');
  return {
    ok: true, q: query,
    packs: res.data.starterPacks.filter((p) => p?.uri && !bskyHidden(p.labels)).map((p) => ({
      uri: p.uri, name: cleanText(p.record?.name || '', 80), description: cleanText(p.record?.description || '', 200),
      members: Number(p.listItemCount) || 0, joined: Number(p.joinedAllTimeCount) || 0, by: p.creator?.handle || '',
    })),
  };
}

/** The accounts in one starter pack (two small requests: the pack, then its list — up to 100 members). */
export async function bskyStarterPackMembers(uri) {
  const pack = await getJson(`${API}/app.bsky.graph.getStarterPack?starterPack=${encodeURIComponent(uri)}`, { ttl: TTL.trend, maxBytes: 2_000_000 });
  const listUri = pack.ok ? pack.data?.starterPack?.list?.uri : null;
  if (!listUri) return failHttp(pack.ok ? { status: 404 } : pack, 'Bluesky');
  const list = await getJson(`${API}/app.bsky.graph.getList?list=${encodeURIComponent(listUri)}&limit=100`, { ttl: TTL.trend, maxBytes: 3_000_000 });
  if (!list.ok || !Array.isArray(list.data?.items)) return failHttp(list, 'Bluesky');
  return { ok: true, name: cleanText(pack.data.starterPack.record?.name || '', 80), actors: list.data.items.map((i) => i.subject).filter((a) => a?.did).map(mapActor) };
}

const QUOTE_EMBED = /^app\.bsky\.embed\.record(WithMedia)?$/;

/**
 * From a raw getAuthorFeed page: the account's ORIGINAL text posts only — no reposts, no replies, no quote posts, nothing
 * labelled, and at least `minChars` characters of text. Also counts what was skipped, so callers can tell a writer
 * from an account that mostly reposts. Pure.
 */
export function bskyOriginals(feed, { did, minChars = 40 } = {}) {
  const out = { total: 0, reposts: 0, replies: 0, quotes: 0, short: 0, items: [] };
  for (const f of Array.isArray(feed) ? feed : []) {
    const post = f?.post;
    if (!post?.record) continue;
    out.total++;
    if (f.reason || (did && post.author?.did !== did)) { out.reposts++; continue; }
    if (post.record.reply || f.reply) { out.replies++; continue; }
    if (QUOTE_EMBED.test(post.record.embed?.$type || '')) { out.quotes++; continue; }
    if ((post.labels || []).length || labelVals(post.record.labels?.values).length) continue;
    const text = cleanText(post.record.text || '');
    if ([...text].length < minChars) { out.short++; continue; }
    const handle = post.author?.handle && post.author.handle !== 'handle.invalid' ? post.author.handle : post.author?.did;
    out.items.push({
      id: rkeyOf(post.uri), url: bskyPostUrl(handle, post.uri), text, publishedAt: toIso(post.record.createdAt || post.indexedAt),
      likes: Number.isFinite(post.likeCount) ? post.likeCount : 0, replies: post.replyCount || 0, reposts: (post.repostCount || 0) + (post.quoteCount || 0),
      langs: post.record.langs || [], media: /images|video/.test(post.record.embed?.$type || '') || undefined,
    });
  }
  return out;
}

/** An account's own recent posts (one request, newest first), already reduced to original text posts. */
export async function bskyAuthorPosts(actor, limit = 100) {
  const who = String(actor || '').trim();
  if (!who) return fail('Enter a Bluesky handle (like you.bsky.social).');
  const res = await getJson(`${API}/app.bsky.feed.getAuthorFeed?actor=${encodeURIComponent(who)}&limit=${Math.max(1, Math.min(100, limit))}&filter=posts_no_replies`, { ttl: TTL.trend, maxBytes: 4_000_000 });
  if (!res.ok || !Array.isArray(res.data?.feed)) return res.status === 400 ? fail(`Bluesky could not find "${who}".`) : failHttp(res, 'Bluesky');
  const own = res.data.feed.find((f) => !f.reason && f.post?.author && (f.post.author.did === who || f.post.author.handle === who))?.post.author;
  const o = bskyOriginals(res.data.feed, { did: own?.did || (who.startsWith('did:') ? who : undefined) });
  return { ok: true, source: 'api', did: own?.did, handle: own?.handle, name: cleanText(own?.displayName || own?.handle || '', 80), hidden: bskyHidden(own?.labels), ...o };
}

/** Posts from the official "What's Hot" feed (used for trends / teardown / gut check). */
export async function bskyHot(limit = 60) {
  const res = await getJson(`${API}/app.bsky.feed.getFeed?feed=${encodeURIComponent(WHATS_HOT)}&limit=${Math.min(100, limit)}`, { ttl: TTL.trend });
  if (!res.ok) return failHttp(res, 'Bluesky');
  return { ok: true, items: (res.data?.feed || []).filter((f) => f.post?.record).map((f) => mapPost(f.post)) };
}

export async function bskyTrendingTopics() {
  const res = await getJson(`${API}/app.bsky.unspecced.getTrendingTopics`, { ttl: TTL.trend });
  if (!res.ok) return failHttp(res, 'Bluesky');
  return { ok: true, topics: res.data?.topics || [] };
}
