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
