// X and TikTok — official oEmbed endpoints only. They prove a post is live and who posted it; neither exposes
// public counts without login, so stats and follower numbers are entered by the player.
// Instagram, Threads and RedNote expose nothing to unauthenticated clients: for those we only decode what the link
// itself tells us (post id → publish time) and hand back `manualOnly`.
import { getJson, failHttp } from './http.js';
import { normalizeHandle, profileUrl } from './urls.js';
import { cleanText, fail, stripTags, toIso } from './util.js';

const DAY = 86_400_000;
const plausible = (ms, minYear) => Number.isFinite(ms) && ms > Date.UTC(minYear, 0, 1) && ms < Date.now() + DAY;

/** Publish time encoded in the post id itself (no network). Returns ISO string or undefined. */
export function timeFromId(platform, id) {
  try {
    const s = String(id || '');
    let ms;
    if (platform === 'x' && /^\d{11,20}$/.test(s)) ms = Number((BigInt(s) >> 22n) + 1288834974657n);
    else if (platform === 'tiktok' && /^\d{15,20}$/.test(s)) ms = Number(BigInt(s) >> 32n) * 1000;
    else if ((platform === 'instagram' || platform === 'threads') && /^[\w-]{5,}$/.test(s)) {
      const ABC = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
      let n = 0n;
      for (const ch of s.slice(0, 11)) n = n * 64n + BigInt(ABC.indexOf(ch));
      ms = Number((n >> 23n) + 1314220021721n);
    } else if (platform === 'rednote' && /^[0-9a-f]{24}$/i.test(s)) ms = parseInt(s.slice(0, 8), 16) * 1000;
    const minYear = { x: 2010, tiktok: 2016, instagram: 2010, threads: 2023, rednote: 2013 }[platform] || 2005;
    return plausible(ms, minYear) ? new Date(ms).toISOString() : undefined;
  } catch { return undefined; }
}

export async function xPost(parsed) {
  const res = await getJson(`https://publish.twitter.com/oembed?url=${encodeURIComponent(`https://twitter.com/${parsed.handle || 'i'}/status/${parsed.id}`)}&omit_script=1&dnt=1`);
  if (!res.ok) {
    if (res.status === 404) return fail('X says this post does not exist (deleted, or a typo in the link?).');
    if (res.status === 403) return fail('This post is from a protected account, so it cannot be verified publicly.');
    return failHttp(res, 'X');
  }
  const o = res.data || {};
  const handle = (String(o.author_url || '').match(/(?:x|twitter)\.com\/(\w+)/) || [])[1] || parsed.handle || '';
  const text = cleanText(stripTags((String(o.html || '').match(/<p[^>]*>([\s\S]*?)<\/p>/) || [])[1] || ''));
  const dateText = stripTags((String(o.html || '').match(/<a href="[^"]*\/status\/\d+[^"]*">([^<]+)<\/a>\s*<\/blockquote>/) || [])[1] || '');
  const publishedAt = timeFromId('x', parsed.id) || (dateText ? toIso(`${dateText} UTC`) : undefined);
  return {
    ok: true, platform: 'x', id: parsed.id, url: `https://x.com/${handle || 'i'}/status/${parsed.id}`,
    title: cleanText(text, 120) || '(media post)', text,
    author: { handle: handle.toLowerCase(), name: o.author_name || handle, url: handle ? `https://x.com/${handle}` : '' },
    ...(publishedAt ? { publishedAt } : {}),
    stats: {}, source: 'oembed', verifiedLive: true, needsManual: ['stats'],
  };
}

export async function tiktokPost(parsed) {
  const res = await getJson(`https://www.tiktok.com/oembed?url=${encodeURIComponent(parsed.url)}`);
  if (!res.ok) {
    return res.status === 400 || res.status === 404 ? fail('TikTok says this video does not exist or is private.') : failHttp(res, 'TikTok');
  }
  const o = res.data || {};
  const id = String(o.embed_product_id || (parsed.short ? '' : parsed.id) || parsed.id);
  const apiHandle = String(o.author_unique_id || (String(o.author_url || '').match(/tiktok\.com\/@([^/?#]+)/) || [])[1] || '').toLowerCase();
  const handle = apiHandle || parsed.handle || '';
  const publishedAt = timeFromId('tiktok', id);
  return {
    ok: true, platform: 'tiktok', id,
    url: handle && /^\d+$/.test(id) ? `https://www.tiktok.com/@${handle}/video/${id}` : parsed.url,
    title: cleanText(o.title, 200) || '(TikTok video)',
    author: {
      handle, name: o.author_name || handle, url: handle ? `https://www.tiktok.com/@${handle}` : '',
      ...(apiHandle ? {} : { unverified: true }), // oEmbed omitted the author; handle is only what the pasted link claims
    },
    ...(publishedAt ? { publishedAt, publishedAtDerived: true } : {}),
    stats: {}, source: 'oembed', verifiedLive: true, needsManual: ['stats'],
  };
}

const CLOSED_NAME = { instagram: 'Instagram', threads: 'Threads', rednote: 'RedNote (小红书)', x: 'X', tiktok: 'TikTok' };

/** Platforms with no public read access: return what the link itself tells us and ask for manual numbers. */
export function closedPost(parsed) {
  const publishedAt = parsed.short ? undefined : timeFromId(parsed.platform, parsed.id);
  return fail(`${CLOSED_NAME[parsed.platform]} does not let apps read posts without logging in — the link is saved; enter its numbers by hand.`, {
    manualOnly: true, platform: parsed.platform, id: parsed.id, url: parsed.url,
    ...(parsed.handle ? { author: { handle: parsed.handle, name: parsed.handle, url: profileUrl(parsed.platform, parsed.handle) || '', unverified: true } } : {}),
    ...(publishedAt ? { publishedAt, publishedAtDerived: true } : {}),
  });
}

export function closedProfile(platform, input) {
  const handle = normalizeHandle(platform, input);
  if (!handle) return fail(`Enter your ${CLOSED_NAME[platform]} handle or profile link.`);
  return fail(`${CLOSED_NAME[platform]} does not publish follower counts to apps without login — type your numbers in at check-in.`, {
    manualOnly: true, platform, handle, url: profileUrl(platform, handle) || '',
  });
}

export function closedRecent(platform) {
  return fail(`${CLOSED_NAME[platform]} has no public feed of your posts — add each post by pasting its link.`, { manualOnly: true });
}
