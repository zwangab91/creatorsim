// YouTube — keyless by default:
//   oEmbed (title/author), the public channel Atom feed (latest 15 uploads with views + likes), and the
//   metadata YouTube serves on public watch/channel pages (schema.org microdata, RSS autodiscovery, header counts).
// Optional: set YOUTUBE_API_KEY to use the official Data API v3 for exact numbers (incl. comments + exact subscribers).
import { getJson, getText, diskRead, diskWrite, TTL, failHttp } from './http.js';
import { normalizeHandle } from './urls.js';
import { cleanText, decodeEntities, fail, metaContent, parseCount, pickStats, toIso, xmlAttr, xmlBlocks, xmlText } from './util.js';
import { YT_SEED } from './youtube-seed.js';

const API_KEY = () => process.env.YOUTUBE_API_KEY || '';
const YT_CHANNEL = /^UC[\w-]{22}$/;
const PAGE_BYTES = 1_700_000; // <head> metadata sits ~0.9–1.0 MB into the document
const PROFILE_BYTES = 4_500_000; // the channel header (subscriber count) is serialised near the END of a 1–3 MB page
const DISK = 'yt-channels';

const handleFromUrl = (url) => (String(url || '').match(/youtube\.com\/@([^/?#"]+)/) || [])[1];
const safeDecode = (s) => { try { return decodeURIComponent(s); } catch { return s; } };

function rememberChannel(handle, channelId, name) {
  if (!handle || !channelId) return;
  const db = diskRead(DISK);
  db[handle.toLowerCase()] = { channelId, name: name || '', ts: Date.now() };
  diskWrite(DISK, db);
}

function knownChannel(handle) {
  const key = String(handle || '').toLowerCase();
  if (YT_SEED[key]) return YT_SEED[key];
  const hit = diskRead(DISK)[key];
  return hit && Date.now() - hit.ts < TTL.month ? hit : null;
}

function channelPageUrl(handle) {
  if (YT_CHANNEL.test(handle)) return `https://www.youtube.com/channel/${handle}`;
  if (/^(c|user)\//.test(handle)) return `https://www.youtube.com/${handle}`;
  return `https://www.youtube.com/@${encodeURIComponent(handle)}`;
}

/** The channel's own header block (the LAST pageHeaderViewModel in the document): @handle, subscribers, videos. */
function parseChannelHeader(html) {
  const idx = html.lastIndexOf('"pageHeaderViewModel"');
  if (idx < 0) return {};
  const seg = html.slice(idx, idx + 24_000);
  const rows = seg.indexOf('"metadataRows"');
  const scope = rows >= 0 ? seg.slice(rows, rows + 12_000) : seg;
  const label = (scope.match(/"accessibilityLabel":"([^"]*subscribers?[^"]*)"/i) || [])[1] || '';
  const texts = [...scope.matchAll(/"content":"([^"]{1,80})"/g)].map((m) => cleanText(m[1]));
  const firstMatch = (re) => texts.map((t) => (t.match(re) || [])[1]).find(Boolean);
  const subs = (label.match(/([\d.,]+\s*(?:thousand|million|billion|[KMB])?)\s+subscribers?/i) || [])[1] || firstMatch(/^([\d.,]+\s?[KMB]?)\s+subscribers?$/i);
  const vids = (label.match(/([\d.,]+\s*(?:thousand|million|billion|[KMB])?)\s+videos?/i) || [])[1] || firstMatch(/^([\d.,]+\s?[KMB]?)\s+videos?$/i);
  const none = /\bno subscribers\b/i.test(label) || texts.some((t) => /^no subscribers$/i.test(t)); // brand-new channel
  return {
    handle: (texts.find((t) => /^@[\w.-]+$/.test(t)) || '').slice(1),
    followers: subs ? parseCount(subs) ?? undefined : none ? 0 : undefined,
    posts: vids ? parseCount(vids) ?? undefined : undefined,
  };
}

/** full=false reads just far enough for the channel id (~1 MB); full=true reads the whole page for header counts. */
async function channelPage(handle, full = false) {
  const res = await getText(channelPageUrl(handle), { maxBytes: full ? PROFILE_BYTES : PAGE_BYTES, ttl: TTL.live });
  if (!res.ok) return failHttp(res, 'YouTube');
  if (/consent\.(youtube|google)\.com/.test(res.url)) {
    return fail('YouTube showed a cookie-consent wall instead of the channel (common on EU networks). Try again later, or enter your numbers manually.');
  }
  const html = res.text;
  const channelId = (html.match(/feeds\/videos\.xml\?channel_id=(UC[\w-]{22})/)
    || html.match(/rel="canonical" href="https:\/\/www\.youtube\.com\/channel\/(UC[\w-]{22})"/)
    || html.match(/itemprop="identifier" content="(UC[\w-]{22})"/) || [])[1];
  if (!channelId) return fail('Could not find that YouTube channel — check the handle (the part after @).');
  const header = full ? parseChannelHeader(html) : {};
  const vanity = header.handle || safeDecode((html.match(/"vanityChannelUrl":"https?:\/\/www\.youtube\.com\/@([^"]+)"/) || [])[1] || '');
  const out = {
    ok: true,
    channelId,
    name: cleanText(metaContent(html, 'og:title')),
    handle: vanity || (YT_CHANNEL.test(handle) || /^(c|user)\//.test(handle) ? channelId : handle),
    bio: cleanText(metaContent(html, 'og:description'), 300) || undefined,
    followers: header.followers,
    posts: header.posts,
  };
  rememberChannel(out.handle, channelId, out.name);
  if (!YT_CHANNEL.test(handle)) rememberChannel(handle, channelId, out.name);
  return out;
}

/** handle | UC… id | profile object → { ok, channelId, name? } using seed/disk cache before touching the network. */
export async function ytResolveChannelId(input) {
  if (input && typeof input === 'object') {
    if (YT_CHANNEL.test(input.externalId || '')) return { ok: true, channelId: input.externalId, name: input.name };
    input = input.handle || input.url || '';
  }
  const handle = normalizeHandle('youtube', input);
  if (!handle) return fail('Enter a YouTube handle (like @yourchannel) or channel URL.');
  if (YT_CHANNEL.test(handle)) return { ok: true, channelId: handle };
  const known = knownChannel(handle);
  if (known) return { ok: true, channelId: known.channelId, name: known.name };
  const page = await channelPage(handle);
  return page.ok ? { ok: true, channelId: page.channelId, name: page.name } : page;
}

async function apiChannel(handle) {
  const q = YT_CHANNEL.test(handle) ? `id=${handle}` : `forHandle=${encodeURIComponent('@' + handle)}`;
  const res = await getJson(`https://www.googleapis.com/youtube/v3/channels?part=snippet,statistics&${q}&key=${API_KEY()}`);
  const it = res.ok && res.data?.items?.[0];
  if (!it) return null;
  const st = it.statistics || {};
  const h = String(it.snippet?.customUrl || '').replace(/^@/, '') || handle;
  rememberChannel(h, it.id, it.snippet?.title);
  return {
    ok: true, platform: 'youtube', handle: h, name: it.snippet?.title || h, url: `https://www.youtube.com/channel/${it.id}`,
    bio: cleanText(it.snippet?.description, 300) || undefined,
    followers: st.hiddenSubscriberCount ? undefined : parseCount(st.subscriberCount) ?? undefined,
    posts: parseCount(st.videoCount) ?? undefined,
    externalId: it.id, source: 'api', approx: true, // the API also rounds subscriber counts to 3 significant figures
  };
}

export async function ytProfile(input) {
  const handle = normalizeHandle('youtube', input);
  if (!handle) return fail('Enter a YouTube handle (like @yourchannel) or channel URL.');
  if (API_KEY()) {
    const viaApi = await apiChannel(handle);
    if (viaApi) return viaApi;
  }
  const page = await channelPage(handle, true);
  if (!page.ok) return page;
  const out = {
    ok: true, platform: 'youtube', handle: page.handle, name: page.name || page.handle,
    url: YT_CHANNEL.test(page.handle) ? `https://www.youtube.com/channel/${page.channelId}` : `https://www.youtube.com/@${page.handle}`,
    bio: page.bio, followers: page.followers, posts: page.posts, externalId: page.channelId, source: 'scrape', approx: true,
  };
  if (out.followers == null) out.needsManual = ['followers'];
  return out;
}

function parseFeed(xml, channelId) {
  const head = xml.slice(0, xml.indexOf('<entry>') >= 0 ? xml.indexOf('<entry>') : xml.length);
  const items = xmlBlocks(xml, 'entry').map((e) => {
    const id = xmlText(e, 'yt:videoId');
    const href = xmlAttr(e, 'link', 'href');
    const variant = /\/shorts\//.test(href) ? 'short' : 'video';
    return {
      id,
      url: variant === 'short' ? `https://www.youtube.com/shorts/${id}` : `https://www.youtube.com/watch?v=${id}`,
      title: cleanText(xmlText(e, 'title')),
      publishedAt: toIso(xmlText(e, 'published')),
      variant,
      stats: pickStats({ views: xmlAttr(e, 'media:statistics', 'views'), likes: xmlAttr(e, 'media:starRating', 'count') }),
    };
  }).filter((v) => v.id);
  // a channel feed is titled with the channel name; a playlist feed is titled "Videos" and names the channel as <author>
  const channelName = cleanText(xmlText(xmlBlocks(head, 'author')[0] || '', 'name')) || cleanText(xmlText(head, 'title'));
  return { ok: true, channelId, channelName, items };
}

/** Latest uploads (max 15) from the public Atom feed: views + likes included. */
export async function ytChannelFeed(channelId, { ttl = TTL.live } = {}) {
  const res = await getText(`https://www.youtube.com/feeds/videos.xml?channel_id=${channelId}`, { ttl });
  if (!res.ok) return failHttp(res, 'YouTube feed');
  return parseFeed(res.text, channelId);
}

/**
 * The auto-generated public playlists every channel has, as keyless Atom feeds (15 entries, views + likes included):
 *   latest  = newest long-form uploads (no Shorts, no live streams)   popular       = the channel's most viewed long-form videos
 *   shorts  = newest Shorts                                           popularShorts = most viewed Shorts
 * A channel with no videos of that kind answers 404 → { ok:false }.
 */
const YT_LISTS = { latest: 'UULF', popular: 'UULP', shorts: 'UUSH', popularShorts: 'UUPS' };
export async function ytPlaylistFeed(channelId, list = 'latest', { ttl = TTL.live } = {}) {
  if (!YT_CHANNEL.test(channelId || '') || !YT_LISTS[list]) return fail('Not a YouTube channel id.');
  const res = await getText(`https://www.youtube.com/feeds/videos.xml?playlist_id=${YT_LISTS[list]}${channelId.slice(2)}`, { ttl });
  if (!res.ok) return failHttp(res, 'YouTube feed', { status: res.status });
  const feed = parseFeed(res.text, channelId);
  const short = list === 'shorts' || list === 'popularShorts';
  for (const v of feed.items) if (short) { v.variant = 'short'; v.url = `https://www.youtube.com/shorts/${v.id}`; }
  return { ...feed, channelId, list };
}

export async function ytRecentPosts(input, limit = 15) {
  const ch = await ytResolveChannelId(input);
  if (!ch.ok) return ch;
  const feed = await ytChannelFeed(ch.channelId);
  if (!feed.ok) return feed;
  return { ok: true, items: feed.items.slice(0, limit), source: 'rss' };
}

async function apiVideo(id, url) {
  const res = await getJson(`https://www.googleapis.com/youtube/v3/videos?part=snippet,statistics&id=${id}&key=${API_KEY()}`);
  const it = res.ok && res.data?.items?.[0];
  if (!it) return null;
  const st = it.statistics || {};
  return {
    ok: true, platform: 'youtube', id, url, title: cleanText(it.snippet?.title),
    author: { handle: '', name: it.snippet?.channelTitle || '', url: `https://www.youtube.com/channel/${it.snippet?.channelId}`, externalId: it.snippet?.channelId },
    publishedAt: toIso(it.snippet?.publishedAt),
    stats: pickStats({ views: st.viewCount, likes: st.likeCount, comments: st.commentCount }),
    source: 'api', verifiedLive: true,
  };
}

function watchMicrodata(html) {
  const counts = {};
  const re = /itemprop="interactionType" content="https?:\/\/schema\.org\/(\w+)Action"[^>]*>\s*<meta itemprop="userInteractionCount" content="(\d+)"/g;
  let m;
  while ((m = re.exec(html))) counts[m[1].toLowerCase()] = Number(m[2]);
  return {
    title: decodeEntities((html.match(/<meta itemprop="name" content="([^"]*)"/) || [])[1] || ''),
    views: counts.watch,
    likes: counts.like,
    publishedAt: toIso(metaContent(html, 'datePublished') || metaContent(html, 'uploadDate')),
    authorHandle: handleFromUrl((html.match(/itemprop="author"[\s\S]{0,300}?<link itemprop="url" href="([^"]+)"/) || [])[1]),
    channelId: (html.match(/"channelId":"(UC[\w-]{22})"/) || [])[1],
  };
}

export async function ytPost(parsed) {
  const id = parsed.id;
  const url = parsed.url;
  const watchUrl = `https://www.youtube.com/watch?v=${id}`;
  if (API_KEY()) {
    const viaApi = await apiVideo(id, url);
    if (viaApi) return viaApi;
  }
  const oe = await getJson(`https://www.youtube.com/oembed?url=${encodeURIComponent(watchUrl)}&format=json`);
  if (!oe.ok && oe.status === 404) return fail('YouTube says this video does not exist (deleted, or a typo in the link?).');
  if (!oe.ok && oe.status === 400) return fail('That does not look like a valid YouTube video link.');
  if (!oe.ok && oe.status === 0) return failHttp(oe, 'YouTube');
  const o = oe.ok ? oe.data : {};
  let handle = safeDecode(handleFromUrl(o.author_url) || '');

  // Cheap path: a channel we already know → its feed carries views + likes for the latest 15 uploads (one small request).
  const known = handle ? knownChannel(handle) : null;
  if (known) {
    const feed = await ytChannelFeed(known.channelId);
    const hit = feed.ok && feed.items.find((v) => v.id === id);
    if (hit) {
      return {
        ok: true, platform: 'youtube', id, url, title: cleanText(o.title || hit.title),
        author: { handle, name: o.author_name || feed.channelName, url: o.author_url || `https://www.youtube.com/channel/${known.channelId}`, externalId: known.channelId },
        publishedAt: hit.publishedAt, stats: hit.stats, variant: parsed.variant === 'live' ? 'live' : hit.variant,
        source: 'rss', verifiedLive: true,
      };
    }
  }

  // Otherwise read the schema.org metadata on the public watch page (heavier; YouTube rate-limits bursts of these).
  const page = await getText(watchUrl, { maxBytes: PAGE_BYTES });
  const md = page.ok && !/consent\.(youtube|google)\.com/.test(page.url) ? watchMicrodata(page.text) : {};
  if (!oe.ok && !md.title) {
    return oe.status === 401 || oe.status === 403
      ? fail('This video is private or not embeddable, so it cannot be verified publicly yet. Set it to Public or Unlisted and try again.')
      : failHttp(oe, 'YouTube');
  }
  handle = handle || safeDecode(md.authorHandle || '');
  const channelId = md.channelId || known?.channelId;
  if (handle && md.channelId) rememberChannel(handle, md.channelId, o.author_name);
  const stats = pickStats({ views: md.views, likes: md.likes });
  return {
    ok: true, platform: 'youtube', id, url,
    title: cleanText(o.title || md.title),
    author: {
      handle, name: o.author_name || '',
      url: o.author_url || (channelId ? `https://www.youtube.com/channel/${channelId}` : ''),
      ...(channelId ? { externalId: channelId } : {}),
    },
    ...(md.publishedAt ? { publishedAt: md.publishedAt } : {}),
    stats,
    ...(parsed.variant ? { variant: parsed.variant } : {}),
    source: stats.views != null ? 'scrape' : 'oembed', verifiedLive: true,
    ...(stats.views == null ? { needsManual: ['stats'] } : {}), // page was rate-limited or consent-walled: retry later or type it in
  };
}
