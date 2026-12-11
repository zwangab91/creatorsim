// The game's radar: real trending topics, real hits and real head-to-head pairs, pulled from public sources.
//
// How it is put together:
//  - The player's NICHE is the primary filter. Every niche has its own seeds (niches.js): creators' channels, Substack
//    publications, Medium feeds, community queries, and — for Chinese — Bilibili category rankings + keyword searches.
//    General-interest boards (Google Trends, Wikipedia, hot-search lists) only ever come AFTER the niche items and are
//    marked `general: true`.
//  - English and Chinese are separate worlds: lang 'zh' reads mainland sources only (no Wikipedia, no Google Trends).
//  - Everything that leaves this module went through safety.js (no grim / NSFW / politically sensitive titles, no
//    emoji-only junk, at most 3 items per author in hits).
//  - Catalogs are cached on disk (http.js cached()), each site has its own slow lane, and a call never waits longer than
//    its budget: on a cold start it answers with what has arrived while the remaining feeds keep filling the cache.
//  - Players whose own medium is the short text post (`mains` includes x / threads / bluesky) also get real Bluesky
//    posts from accounts that write about their niche: about half of their Gut Check, and a share of hits and trends.
//  - Every source is isolated — one failing never breaks the rest.
import { getJson, getText, explain, TTL, failHttp, cached } from './http.js';
import { cleanText, fail, shortHash, shuffle, stripTags, toIso, parseCount, xmlBlocks, xmlText } from './util.js';
import { bskyHot, bskyTrendingTopics, bskySearchActors, bskyProfiles, bskyAuthorPosts, bskyStarterPacks, bskyStarterPackMembers, bskyHidden } from './bluesky.js';
import { biliPopular, biliRanking, biliSuggest, biliHotwords, biliSearch } from './bilibili.js';
import { ytPlaylistFeed, ytResolveChannelId } from './youtube.js';
import { substackArchive, mediumTopicFeed } from './articles.js';
import { baiduHot, zhihuHot, douyinHot, toutiaoHot, juejinHot, sspaiHot } from './zh.js';
import { isGrim, isPolitical, isJunkTitle, textWeight, capPerAuthor, ageDaysOf, hasStaleDate } from './safety.js';
import {
  NICHES, NICHE_CHANNELS, SUBSTACK_PUBS, LONGFORM_SHARE, MEDIUM_FEEDS, HN_QUERIES, HN_LABEL, DEVTO_TAGS, MASTODON_TAGS,
  BILI_NICHE, TOUTIAO_CATEGORY, BLUESKY_NICHE, SHORT_TEXT_PLATFORMS, SHORT_VIDEO_PLATFORMS,
} from './niches.js';

export { NICHES, NICHE_CHANNELS };

const DAY = 86_400_000;
const YEAR_DAYS = 365;

const LABEL = {
  youtube: 'YouTube', substack: 'Substack', medium: 'Medium', hackernews: 'Hacker News', devto: 'DEV Community',
  bluesky: 'Bluesky', mastodon: 'Mastodon', google_trends: 'Google Trends', wikipedia: 'Wikipedia',
  bilibili: 'Bilibili', baidu: '百度热搜', zhihu: '知乎热榜', douyin: '抖音热点', toutiao: '今日头条', juejin: '掘金', sspai: '少数派',
};

const nicheOf = (n) => (NICHES.includes(n) ? n : 'general');
const langOf = (l) => (String(l || 'en').toLowerCase().startsWith('zh') ? 'zh' : 'en');
const clamp = (v, lo, hi, dflt) => (Number.isFinite(Number(v)) ? Math.max(lo, Math.min(hi, Math.round(Number(v)))) : dflt);
const hostOf = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return undefined; } };
const titleKey = (t) => String(t || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
/** Letters + digits in a title once links and :shortcodes: are gone — what a reader can actually react to. */
const hookLen = (t) => (String(t || '').replace(/:[a-z0-9_+-]+:/gi, ' ').replace(/https?:\/\/\S+/g, ' ').match(/[\p{L}\p{N}]/gu) || []).length;

/** One radar item. `group` is internal (pairing bucket) and never leaves this module. */
function mk(source, kind, o) {
  const publishedAt = kind !== 'topic' && o.ts ? toIso(o.ts) : undefined;
  const ageDays = ageDaysOf(publishedAt);
  return {
    id: shortHash(`${source}|${o.url || o.title}`),
    source, sourceLabel: LABEL[source], kind,
    title: cleanText(o.title, o.max || 220),
    ...(o.blurb ? { blurb: cleanText(o.blurb, 240) } : {}),
    url: o.url,
    ...(o.author ? { author: cleanText(o.author, 60) } : {}),
    ...(o.handle ? { authorHandle: o.handle } : {}),
    metricLabel: o.metricLabel,
    metricValue: Number.isFinite(o.metricValue) ? o.metricValue : null,
    lang: o.lang || 'en',
    ts: publishedAt || toIso(o.ts) || new Date().toISOString(),
    ...(publishedAt ? { publishedAt, ageDays } : {}),
    general: !!o.general,
    ...(o.evergreen ? { evergreen: true } : {}),
    ...(o.tag ? { tag: cleanText(o.tag, 40) } : {}),
    ...(o.group ? { group: o.group } : {}),
    ...(o.format ? { format: o.format } : {}),
  };
}
const strip = ({ group, mid, paid, ...rest }) => rest;

const MIN_TEXT = { topic: 3, post: 30 }; // everything else: 10 letters (5 CJK characters)

/** The safety net every item passes: not grim, not junk, not a stale "best of 2021" list. */
export function fitItem(it) {
  if (!it || !it.title || !it.url) return false;
  if (isGrim(it.title) || (it.blurb && isGrim(it.blurb))) return false;
  if (isJunkTitle(it.title, MIN_TEXT[it.kind] ?? 10)) return false;
  if (it.kind !== 'topic' && hasStaleDate(it.title, it.publishedAt)) return false;
  return true;
}
const isFresh = (it, days = YEAR_DAYS) => it.ageDays === undefined || it.ageDays <= days;
const byMetric = (items) => items.slice().sort((a, b) => (b.metricValue ?? -1) - (a.metricValue ?? -1));
/** Rank by how fast something is moving (metric per day alive) — a 2-day-old hit beats a month-old one. */
const byVelocity = (items) => items.slice().sort((a, b) => (b.metricValue ?? 0) / ((b.ageDays ?? 3) + 2) - (a.metricValue ?? 0) / ((a.ageDays ?? 3) + 2));

function dedupe(items) {
  const ids = new Set();
  const titles = new Set();
  return items.filter((it) => {
    const tk = titleKey(it.title);
    if (ids.has(it.id) || titles.has(tk)) return false;
    ids.add(it.id); titles.add(tk);
    return true;
  });
}

// ---------------- cold-start budget ----------------

/** Wait for every task, but never longer than `ms`: late ones keep running and fill the cache. Pending → undefined, failed → null. */
async function within(ms, tasks) {
  const out = new Array(tasks.length).fill(undefined);
  if (!tasks.length) return out;
  let timer;
  const deadline = new Promise((resolve) => { timer = setTimeout(resolve, Math.max(0, ms)); });
  await Promise.race([Promise.all(tasks.map((t, i) => Promise.resolve(t).then((v) => { out[i] = v ?? null; }, () => { out[i] = null; }))), deadline]);
  clearTimeout(timer);
  return out;
}

const lastError = new Map(); // source → last human-readable failure (cached() itself only knows "no value")
const noteFail = (source, res, what) => { lastError.set(source, cleanText(res?.error || explain(res, what || LABEL[source]), 160)); return null; };

/** One radar request: a shared deadline plus the per-source error list the caller gets back. */
class Run {
  constructor(budgetMs) { this.deadline = Date.now() + budgetMs; this.errors = new Map(); }
  async all(source, tasks, reserve = 0) {
    const res = await within(this.deadline - reserve - Date.now(), tasks);
    if (tasks.length && res.every((r) => r == null)) {
      this.errors.set(source, res.some((r) => r === undefined) ? 'still loading — ask again in a few seconds' : (lastError.get(source) || 'did not answer'));
    }
    return res;
  }
  async one(source, task, reserve = 0) { return (await this.all(source, [task], reserve))[0]; }
  report() { return [...this.errors].map(([source, error]) => ({ source, error })); }
}

// ---------------- raw loaders (network → compact JSON, cached on disk; null = the source said no) ----------------

function loadYoutube(channelId, list) {
  return cached(`yt:${list}:${channelId}`, list === 'popular' || list === 'popularShorts' ? TTL.catalog : TTL.feed, async () => {
    const f = await ytPlaylistFeed(channelId, list, { ttl: 0 });
    if (!f.ok) return f.status === 404 ? { name: '', items: [] } : noteFail('youtube', f); // 404 = the channel has no videos of that kind
    return { name: f.channelName, items: f.items.filter((v) => v.title && v.stats.views != null).map((v) => ({ title: v.title, url: v.url, value: v.stats.views, ts: v.publishedAt })) };
  });
}

// newsletters also publish chat threads, link dumps and housekeeping — those are not essays anyone "hooked" a reader with
const SUBSTACK_SKIP = /\b(open threads?|hidden open thread|links? for|link ?roundup|roundup|weekly links|subscriber (?:chat|thread|only)|ask me anything|AMA|classifieds|housekeeping|office hours|discussion thread|monthly thread|live ?streams?|livestream|live with|podcast|Q&A|mailbag|announcement|programming note|meetups?|book club|chat thread|what i(?:'|’)m reading|reading list|grants? results|survey results)\b/i;

function loadSubstack(pub, sort) {
  return cached(`substack:${sort}:${pub.h}`, sort === 'top' ? TTL.catalog : TTL.feed, async () => {
    const r = await substackArchive(pub.h, sort);
    if (!r.ok) return noteFail('substack', r);
    return r.items.filter((p) => p.type === 'newsletter' && p.stats.likes != null && !SUBSTACK_SKIP.test(p.title))
      .map((p) => ({ title: p.title, url: p.url, value: p.stats.likes, ts: p.publishedAt, blurb: p.subtitle, ...(p.audience === 'only_paid' ? { paid: 1 } : {}) }));
  });
}

/** Algolia matches prefixes ("AI" → "Airbnb"); keep a story only when its title really contains the query word (or its stem). */
export function hnMatches(q, title) {
  if (!q) return true;
  const stem = q.length >= 7 ? q.slice(0, 6) : q;
  const re = q.length >= 7 ? new RegExp(`(?<![\\p{L}\\p{N}])${stem}`, 'iu') : new RegExp(`(?<![\\p{L}\\p{N}])${stem}s?(?![\\p{L}\\p{N}])`, 'iu');
  return re.test(String(title || ''));
}

/** span 'now' = front page (or the query's past week) · 'month' = the settled stories of the past 30–90 days (for pairs). */
function loadHN(q, span) {
  return cached(`hn:${span}:${q || '_top'}`, span === 'now' ? 2 * TTL.hot : TTL.feed, async () => {
    const now = Math.floor(Date.now() / 1000);
    let url = 'https://hn.algolia.com/api/v1/search?tags=front_page&hitsPerPage=40';
    if (q || span !== 'now') {
      const days = span === 'now' ? 10 : q ? 90 : 30;
      const nf = `created_at_i>${now - days * 86400},created_at_i<${now - (span === 'now' ? 0 : 86400)},points>${q ? 12 : 60}`;
      url = `https://hn.algolia.com/api/v1/search?tags=story${q ? `&query=${encodeURIComponent(q)}&restrictSearchableAttributes=title` : ''}&numericFilters=${encodeURIComponent(nf)}&hitsPerPage=80`;
    }
    const res = await getJson(url, { ttl: 0 });
    if (!res.ok || !Array.isArray(res.data?.hits)) return noteFail('hackernews', res);
    return res.data.hits.filter((h) => h.title && h.objectID && hnMatches(q, h.title)).map((h) => ({
      title: h.title, url: `https://news.ycombinator.com/item?id=${h.objectID}`, blurb: hostOf(h.url), author: h.author, value: h.points, ts: toIso(h.created_at_i),
    }));
  });
}

/** DEV answers 429 to anything faster than about one request a second, so: one list per tag (past month), kept for hours. */
function loadDev(tag) {
  return cached(`dev:30:${tag || '_all'}`, TTL.feed, async () => {
    const res = await getJson(`https://dev.to/api/articles?top=30&per_page=60${tag ? `&tag=${encodeURIComponent(tag)}` : ''}`, { ttl: 0 });
    if (!res.ok || !Array.isArray(res.data)) return noteFail('devto', res, 'DEV');
    return res.data.filter((a) => a.title && a.url).map((a) => ({
      title: a.title, blurb: a.description, url: a.url, author: a.user?.name || a.user?.username,
      value: a.positive_reactions_count ?? a.public_reactions_count, ts: toIso(a.published_at),
    }));
  }, { backoff: 15 * 60_000 });
}

function loadMedium(kind, slug) {
  return cached(`medium:${kind}:${slug}`, 2 * TTL.feed, async () => {
    const r = await mediumTopicFeed(kind === 'pub' ? { pub: slug } : { tag: slug });
    if (!r.ok) return noteFail('medium', r);
    return { name: r.name, items: r.items.slice(0, 12).map((p) => ({ title: p.title, url: p.url, author: p.author, ts: p.publishedAt })) };
  }, { backoff: 30 * 60_000 });
}

function loadMastodonTag(tag) {
  return cached(`masto:tag:${tag}`, 2 * TTL.hot, async () => {
    const res = await getJson(`https://mastodon.social/api/v1/timelines/tag/${encodeURIComponent(tag)}?limit=40`, { ttl: 0, maxBytes: 1_500_000 });
    if (!res.ok || !Array.isArray(res.data)) return noteFail('mastodon', res);
    return res.data.filter((s) => !s.sensitive && !s.spoiler_text && !s.reblog && (s.language || 'en').startsWith('en'))
      .map((s) => ({ title: cleanText(stripTags(s.content).replace(/\n/g, ' '), 220), url: s.url, author: `@${s.account?.acct}`, value: (s.favourites_count || 0) + (s.reblogs_count || 0), ts: toIso(s.created_at) }))
      .filter((s) => s.url && s.value >= 2);
  });
}

function loadMastodonTrendingTags() {
  return cached('masto:trending-tags', TTL.hot, async () => {
    const res = await getJson('https://mastodon.social/api/v1/trends/tags?limit=20', { ttl: 0 });
    if (!res.ok || !Array.isArray(res.data)) return noteFail('mastodon', res);
    return res.data.filter((t) => t.name && t.url).map((t) => ({ title: `#${t.name}`, url: t.url, value: Number(t.history?.[0]?.uses) || 0 }));
  });
}

function loadGoogleTrends(geo) {
  const g = String(geo || 'US').toUpperCase().replace(/[^A-Z-]/g, '').slice(0, 6) || 'US';
  return cached(`gen:gtrends:${g}`, TTL.hot, async () => {
    const res = await getText(`https://trends.google.com/trending/rss?geo=${g}`, { ttl: 0 });
    if (!res.ok) return noteFail('google_trends', res);
    return xmlBlocks(res.text, 'item').map((it) => {
      const title = xmlText(it, 'title');
      const news = xmlBlocks(it, 'ht:news_item')[0] || '';
      return {
        title, blurb: xmlText(news, 'ht:news_item_title'), value: parseCount(xmlText(it, 'ht:approx_traffic')), ts: toIso(xmlText(it, 'pubDate')),
        url: `https://trends.google.com/trends/explore?q=${encodeURIComponent(title)}&geo=${g}&date=now%207-d`,
      };
    }).filter((x) => x.title);
  });
}

const WIKI_SKIP = /^(Main_Page|Special:|Wikipedia:|Portal:|File:|Help:|Category:|Template:|Talk:|User:|Draft:|-$|\.|X{2,}$|Cookie_\(|Index_\(|List_of_|Deaths_in_)/i;

/** English Wikipedia only: it is a general-interest board, never niche content, and it is not a mainland source. */
function loadWikipediaTop() {
  return cached('gen:wiki:en', TTL.feed, async () => {
    for (const back of [1, 2, 3]) { // yesterday's numbers land a few hours after UTC midnight
      const d = new Date(Date.now() - back * DAY);
      const ymd = `${d.getUTCFullYear()}/${String(d.getUTCMonth() + 1).padStart(2, '0')}/${String(d.getUTCDate()).padStart(2, '0')}`;
      const res = await getJson(`https://wikimedia.org/api/rest_v1/metrics/pageviews/top/en.wikipedia/all-access/${ymd}`, { ttl: 0 });
      if (!res.ok && res.status === 0) return noteFail('wikipedia', res);
      const arts = res.ok && res.data?.items?.[0]?.articles;
      if (!arts) continue;
      return arts.filter((a) => !WIKI_SKIP.test(a.article)).slice(0, 120).map((a) => ({
        title: a.article.replace(/_/g, ' '), url: `https://en.wikipedia.org/wiki/${encodeURIComponent(a.article)}`, value: a.views, ts: d.toISOString(),
      }));
    }
    lastError.set('wikipedia', 'Wikipedia pageview data is not available right now');
    return null;
  });
}

function loadBlueskyTopics() {
  return cached('gen:bsky-topics', TTL.hot, async () => {
    const res = await bskyTrendingTopics();
    if (!res.ok) return noteFail('bluesky', res);
    return res.topics.filter((t) => t.displayName || t.topic).map((t) => ({
      title: t.displayName || t.topic, blurb: t.description, url: String(t.link || '').startsWith('http') ? t.link : `https://bsky.app${t.link || ''}`,
    }));
  });
}

function loadBlueskyHot() {
  return cached('gen:bsky-hot', TTL.hot, async () => {
    const res = await bskyHot(80);
    if (!res.ok) return noteFail('bluesky', res);
    return res.items.filter((p) => !p.labeled && (p.langs.length === 0 || p.langs.some((l) => l.startsWith('en'))))
      .map((p) => ({ title: cleanText(p.text, 220), url: p.url, author: `@${p.author.handle}`, value: p.stats.likes ?? 0, ts: p.publishedAt }));
  });
}

// ----- Bluesky niche accounts (short text posts) -----

const isEnglishPost = (p) => !p.langs?.length || p.langs.some((l) => String(l).toLowerCase().startsWith('en'));

/** One account's own original text posts (see bskyOriginals) — a single request, kept for hours. */
function loadBskyFeed(did) {
  return cached(`bsky:feed:${did}`, TTL.feed, async () => {
    const r = await bskyAuthorPosts(did, 100);
    if (!r.ok) return noteFail('bluesky', r);
    return {
      handle: r.handle || '', name: r.name || '', ...(r.hidden ? { hidden: 1 } : {}), total: r.total, reposts: r.reposts, quotes: r.quotes,
      items: r.items.filter(isEnglishPost).map((p) => ({ text: p.text, url: p.url, likes: p.likes, ts: p.publishedAt })),
    };
  });
}

const BSKY_RECENT_DAYS = 120;
const BSKY_MIN_FOLLOWERS = 1500;
const BSKY_KEEP = 12; // accounts per niche
const BSKY_TRY = 36; // feeds read during discovery

/**
 * Does this account really post about the niche, in its own words? Pure — `feed` is what loadBskyFeed() stores.
 * Rejected: hidden accounts, mostly-reposts, mostly link-only, too political / grim, off-niche, or too small to have a
 * post anyone reacted to (best post under 25 likes). Returns { share, posts } (posts = the ones the radar may show) or null.
 */
export function bskyAccountFit(feed, kw, now = Date.now()) {
  if (!feed || feed.hidden || !feed.handle || !Array.isArray(feed.items)) return null;
  if (feed.total > 0 && feed.reposts / feed.total > 0.6) return null; // mostly reposts
  const recent = feed.items.filter((p) => { const age = ageDaysOf(p.ts, now); return age !== undefined && age <= BSKY_RECENT_DAYS; });
  if (recent.length < 5) return null;
  const worded = recent.filter((p) => textWeight(p.text) >= 30);
  if (worded.length / recent.length < 0.4) return null; // mostly links / hashtags
  const clean = worded.filter((p) => !isGrim(p.text) && !isPolitical(p.text));
  if (clean.length / worded.length < 0.6) return null; // mostly politics or grim news
  const onNiche = clean.filter((p) => kw.test(p.text));
  const share = clean.length ? onNiche.length / clean.length : 0;
  if (share < 0.3) return null;
  const posts = share >= 0.6 ? clean : onNiche; // a focused account's asides are fine; a generalist's are not
  if (posts.length < 5 || Math.max(...posts.map((p) => p.likes)) < 25) return null;
  return { share, posts };
}

/**
 * Find the niche's Bluesky accounts, live: curated starter packs + account search + the seed handles → follower counts
 * → the biggest ones' own feeds → keep those that pass bskyAccountFit(). About 40 small requests, once every two days
 * per niche (the result is cached on disk and served stale for a month if Bluesky is unreachable).
 */
function loadBskyAccounts(niche) {
  const cfg = BLUESKY_NICHE[niche];
  return cached(`bsky:accounts:${niche}`, 2 * TTL.catalog, async () => {
    const [packHits, actorHits] = await Promise.all([
      Promise.all(cfg.packs.map((q) => bskyStarterPacks(q, 15))),
      Promise.all(cfg.actors.map((q) => bskySearchActors(q, 25))),
    ]);
    if (![...packHits, ...actorHits].some((r) => r.ok)) return noteFail('bluesky', [...packHits, ...actorHits][0]);
    const packs = packHits.flatMap((r) => (r.ok ? r.packs.filter((p) => !isGrim(`${p.name} ${p.description}`)).sort((a, b) => b.joined - a.joined).slice(0, 2) : []));
    const members = await Promise.all(packs.slice(0, 4).map((p) => bskyStarterPackMembers(p.uri)));
    const cand = new Map();
    const consider = (a) => { if (a?.did && a.handle && !bskyHidden(a.labels) && !isGrim(`${a.name} ${a.bio}`) && !cand.has(a.did)) cand.set(a.did, a); };
    for (const m of members) for (const a of (m.ok ? m.actors : []).slice(0, 60)) consider(a);
    for (const r of actorHits) for (const a of r.ok ? r.actors : []) consider(a);
    const ids = [...(cfg.seeds || []), ...[...cand.keys()].slice(0, 150)];
    const batches = [];
    for (let i = 0; i < ids.length; i += 25) batches.push(bskyProfiles(ids.slice(i, i + 25)));
    const profiles = (await Promise.all(batches)).flatMap((r) => (r.ok ? r.profiles : []));
    const seen = new Set();
    // biggest first, but an account whose own name / bio is about the niche outranks a bigger generalist
    const reach = (a) => a.followers * (cfg.kw.test(`${a.name} ${a.bio}`) ? 4 : 1) * ((cfg.seeds || []).includes(a.handle) ? 4 : 1);
    const ranked = profiles
      .filter((a) => a.handle && !bskyHidden(a.labels) && (a.followers || 0) >= BSKY_MIN_FOLLOWERS && (a.posts || 0) >= 50 && !seen.has(a.did) && seen.add(a.did))
      .sort((a, b) => reach(b) - reach(a)).slice(0, BSKY_TRY);
    if (!ranked.length) return noteFail('bluesky', { error: 'no Bluesky accounts found for this niche' });
    const feeds = await Promise.all(ranked.map((a) => loadBskyFeed(a.did)));
    const accounts = ranked.map((a, i) => ({ a, fit: bskyAccountFit(feeds[i], cfg.kw) })).filter((x) => x.fit)
      .map(({ a, fit }) => ({ did: a.did, handle: a.handle, name: a.name, followers: a.followers, share: Math.round(fit.share * 100) / 100 }))
      .sort((x, y) => Math.log10(y.followers) * (0.5 + y.share) - Math.log10(x.followers) * (0.5 + x.share)).slice(0, BSKY_KEEP);
    if (!accounts.length && feeds.every((f) => !f)) return null; // feeds did not answer: try again later rather than remember "nobody"
    return { accounts, considered: ranked.length, candidates: profiles.length };
  }, { stale: TTL.month, backoff: 30 * 60_000 });
}

// ----- Bilibili (Chinese radar) -----

const slimBili = (v) => ({
  id: v.id, title: v.title, url: v.url, author: v.author, mid: v.mid, ts: v.publishedAt, value: v.stats.views,
  cat: v.category || '', main: v.mainCategory || '', legacy: v.legacyCategory || '', ...(v.tags ? { tags: v.tags } : {}),
});
const biliList = (key, ttl, fn) => cached(key, ttl, async () => {
  const r = await fn();
  if (!r.ok) return noteFail('bilibili', r);
  return (r.items || r.videos || []).filter((v) => v.id && v.title && v.stats.views != null).map(slimBili);
});
const loadBiliPopular = (pn) => biliList(`bili:pop:${pn}`, 2 * TTL.hot, () => biliPopular(50, pn));
const loadBiliRanking = (rid) => biliList(`bili:rank:${rid}`, TTL.feed, () => biliRanking(rid));
const loadBiliKeyword = (kw, page = 1) => biliList(`bili:kw:${kw}:${page}`, 2 * TTL.feed, () => biliSearch(kw, page));
/** A UP主's own videos, via the public search for their name (kept only when the uploader id matches). */
const loadBiliUp = (mid, name) => cached(`bili:up:${mid}`, TTL.catalog, async () => {
  const r = await biliSearch(name);
  if (!r.ok) return noteFail('bilibili', r);
  return r.videos.filter((v) => v.mid === mid && v.title && v.stats.views != null).map(slimBili);
});
const loadBiliHotwords = () => cached('bili:hotwords', TTL.hot, async () => {
  const r = await biliHotwords();
  if (!r.ok) return noteFail('bilibili', r);
  return r.items.map((w) => ({ title: w.keyword, url: `https://search.bilibili.com/all?keyword=${encodeURIComponent(w.query || w.keyword)}`, value: w.heat }));
});

const board = (source, fn, map) => cached(`zh:${source}`, TTL.hot, async () => {
  const r = await fn();
  if (!r.ok) return noteFail(source, r);
  return r.items.map(map);
});
const loadBaidu = () => board('baidu', baiduHot, (x) => ({ title: x.title, blurb: x.blurb, url: x.url, value: x.heat }));
const loadZhihu = () => board('zhihu', zhihuHot, (x) => ({ title: x.title, url: x.url, value: x.heat }));
const loadDouyin = () => board('douyin', douyinHot, (x) => ({ title: x.title, url: x.url, value: x.heat }));
const loadToutiao = () => board('toutiao', toutiaoHot, (x) => ({ title: x.title, url: x.url, value: x.heat, cats: x.categories }));
const loadJuejin = () => board('juejin', juejinHot, (x) => ({ title: x.title, url: x.url, author: x.author, value: x.views }));
const loadSspai = () => board('sspai', sspaiHot, (x) => ({ title: x.title, blurb: x.blurb, url: x.url, author: x.author, value: x.likes, ts: x.publishedAt }));

// ---------------- English niche pools ----------------

/** The niche's creators: each channel's newest long-form uploads and its all-time most viewed videos. */
async function ytPool(run, niche, { shorts = false } = {}) {
  const handles = NICHE_CHANNELS[niche] || NICHE_CHANNELS.general;
  const chans = (await Promise.all(handles.map((h) => ytResolveChannelId(h)))).map((c, i) => (c.ok ? { id: c.channelId, name: c.name || handles[i] } : null)).filter(Boolean);
  // Shorts live in their own auto-playlists; only players who make short video pay for the extra requests
  const lists = shorts ? ['latest', 'popular', 'shorts', 'popularShorts'] : ['latest', 'popular'];
  const res = await run.all('youtube', chans.flatMap((c) => lists.map((l) => loadYoutube(c.id, l))));
  const out = [];
  chans.forEach((c, i) => {
    lists.forEach((list, k) => {
      const r = res[lists.length * i + k]; if (!r) return;
      const catalog = list === 'popular' || list === 'popularShorts';
      const short = list === 'shorts' || list === 'popularShorts';
      for (const v of r.items) {
        const it = mk('youtube', 'video', { title: v.title, url: v.url, author: r.name || c.name, metricLabel: 'views', metricValue: v.value, ts: v.ts, group: `yt|${c.id}|${list}`, format: short ? 'short' : undefined });
        if (short) it.sourceLabel = 'YouTube Shorts';
        if (catalog && !isFresh(it)) it.evergreen = true;
        if (fitItem(it) && (catalog || isFresh(it))) out.push(it);
      }
    });
  });
  return out;
}

/** The niche's newsletters: each publication's newest essays and its most-liked ones. */
async function substackPool(run, niche) {
  const pubs = SUBSTACK_PUBS[niche] || [];
  const res = await run.all('substack', pubs.flatMap((p) => [loadSubstack(p, 'new'), loadSubstack(p, 'top')]));
  const out = [];
  pubs.forEach((p, i) => {
    const seen = new Set();
    for (const r of [res[2 * i], res[2 * i + 1]]) {
      for (const a of r || []) {
        if (seen.has(a.url)) continue;
        seen.add(a.url);
        const it = mk('substack', 'article', { title: a.title, blurb: a.blurb, url: a.url, author: p.name, metricLabel: 'likes', metricValue: a.value, ts: a.ts });
        const old = !isFresh(it);
        if (old) it.evergreen = true;
        it.group = `ss|${p.h}|${old ? 'classic' : 'recent'}`;
        if (a.paid) it.paid = true;
        if (fitItem(it)) out.push(it);
      }
    }
  });
  return out;
}

/** Hacker News + DEV — a tech crowd, so only for tech / ai / business, and science through science queries. */
async function communityPool(run, niche, spans = ['now', 'month']) {
  const queries = HN_QUERIES[niche] || [];
  const tags = DEVTO_TAGS[niche] || [];
  const [hn, dev] = await Promise.all([
    run.all('hackernews', queries.flatMap((q) => spans.map((s) => loadHN(q, s)))),
    run.all('devto', tags.map((t) => loadDev(t))),
  ]);
  const out = [];
  queries.forEach((q, qi) => spans.forEach((span, si) => {
    for (const h of hn[qi * spans.length + si] || []) {
      const it = mk('hackernews', 'article', { title: h.title, blurb: h.blurb, url: h.url, author: h.author, metricLabel: 'points', metricValue: h.value, ts: h.ts, tag: q || undefined, group: `hn|${niche}` });
      if (fitItem(it)) out.push(it);
    }
  }));
  tags.forEach((t, i) => {
    for (const a of dev[i] || []) {
      const it = mk('devto', 'article', { title: a.title, blurb: a.blurb, url: a.url, author: a.author, metricLabel: 'reactions', metricValue: a.value, ts: a.ts, tag: t || undefined, group: `dev|${t || 'top'}` });
      if (fitItem(it)) out.push(it);
    }
  });
  return dedupe(out);
}

/** Medium: titles only (no public numbers) — the niche's curated publication plus its tag feed, at most two requests. */
async function mediumPool(run, niche) {
  const cfg = MEDIUM_FEEDS[niche];
  if (!cfg) return [];
  const feeds = [cfg.pub && ['pub', cfg.pub], cfg.pub2 ? ['pub', cfg.pub2] : cfg.tag && ['tag', cfg.tag]].filter(Boolean);
  const res = await run.all('medium', feeds.map(([kind, slug]) => loadMedium(kind, slug)));
  const out = [];
  res.forEach((r, i) => {
    for (const p of r?.items || []) {
      const it = mk('medium', 'article', { title: p.title, url: p.url, author: p.author, metricLabel: 'new on Medium', metricValue: null, ts: p.ts, tag: feeds[i][1], blurb: feeds[i][0] === 'pub' ? r.name : undefined });
      if (fitItem(it) && isFresh(it, 60)) out.push(it);
    }
  });
  return out;
}

async function mastodonTagPool(run, niche) {
  const tag = MASTODON_TAGS[niche];
  if (!tag) return [];
  const r = await run.one('mastodon', loadMastodonTag(tag));
  return byMetric((r || []).map((s) => mk('mastodon', 'post', { title: s.title, url: s.url, author: s.author, metricLabel: 'boosts + favourites', metricValue: s.value, ts: s.ts, tag: `#${tag}` })).filter(fitItem));
}

/** General-interest boards for English players. Always marked general:true. */
async function generalPoolEn(run, geo) {
  const [g, b, w, m] = await Promise.all([
    run.one('google_trends', loadGoogleTrends(geo)), run.one('bluesky', loadBlueskyTopics()), run.one('wikipedia', loadWikipediaTop()), run.one('mastodon', loadMastodonTrendingTags()),
  ]);
  const topic = (source, metricLabel) => (x) => mk(source, 'topic', { title: x.title, blurb: x.blurb, url: x.url, metricLabel, metricValue: x.value, ts: x.ts, general: true });
  return [
    { source: 'google_trends', weight: 3, items: byMetric((g || []).map(topic('google_trends', 'searches today')).filter(fitItem)) },
    { source: 'bluesky', weight: 2, items: (b || []).map(topic('bluesky', 'trending on Bluesky')).filter((x) => fitItem(x) && !isPolitical(`${x.title} ${x.blurb || ''}`)) },
    { source: 'wikipedia', weight: 2, items: (w || []).slice(0, 60).map(topic('wikipedia', 'pageviews yesterday')).filter(fitItem) },
    { source: 'mastodon', weight: 1, items: (m || []).map(topic('mastodon', 'posts today')).filter(fitItem) },
  ];
}

async function blueskyHotPool(run) {
  const r = await run.one('bluesky', loadBlueskyHot());
  return (r || []).map((p) => mk('bluesky', 'post', { title: p.title, url: p.url, author: p.author, metricLabel: 'likes', metricValue: p.value, ts: p.ts, group: 'bsky|hot' }))
    .filter((x) => fitItem(x) && !isPolitical(x.title));
}

/** Is the player's own medium the short text post? (`mains` = their platform ids.) */
export const wantsShortText = (mains) => Array.isArray(mains) && mains.some((m) => SHORT_TEXT_PLATFORMS.includes(String(m).toLowerCase()));
/** Does the player make vertical short video (TikTok, Reels)? Then YouTube Shorts from their niche is their playground. */
export const wantsLongform = (mains) => Array.isArray(mains) && ['substack', 'medium', 'devto'].includes(String(mains[0] || '').toLowerCase());
export const wantsShortVideo = (mains) => Array.isArray(mains) && mains.some((m) => SHORT_VIDEO_PLATFORMS.includes(String(m).toLowerCase()));

/** Original posts from the niche's Bluesky accounts. group = one account, so pairs are "same account, recent posts". */
async function bskyNichePool(run, niche) {
  const cfg = BLUESKY_NICHE[niche];
  if (!cfg) return [];
  const found = await run.one('bluesky', loadBskyAccounts(niche));
  if (!found?.accounts?.length) return [];
  const feeds = await run.all('bluesky', found.accounts.map((a) => loadBskyFeed(a.did)));
  const out = [];
  found.accounts.forEach((a, i) => {
    const fit = bskyAccountFit(feeds[i], cfg.kw);
    if (!fit) return; // the account drifted off-niche (or went quiet) since it was discovered
    const handle = feeds[i].handle || a.handle;
    for (const p of fit.posts.slice(0, 40)) {
      const it = mk('bluesky', 'post', { title: p.text, max: 300, url: p.url, author: feeds[i].name || a.name || handle, handle: `@${handle}`, metricLabel: 'likes', metricValue: p.likes, ts: p.ts, group: `bsky|${a.did}` });
      if (fitItem(it)) out.push(it);
    }
  });
  return out;
}

// ---------------- Chinese niche pool (Bilibili) ----------------

/** Is this Bilibili video on-niche? Category names first, title / tag keywords second. */
export function biliOnNiche(niche, v) {
  const cfg = BILI_NICHE[niche];
  if (!cfg || niche === 'general') return true;
  return cfg.cats.test(`${v.cat || ''} ${v.main || ''} ${v.legacy || ''}`) || cfg.kw.test(`${v.title || ''} ${v.tags || ''}`);
}

const biliItem = (v, group, tag) => mk('bilibili', 'video', {
  title: v.title, url: v.url, author: v.author, blurb: v.cat || v.legacy || undefined, metricLabel: '播放', metricValue: v.value, lang: 'zh', ts: v.ts, tag, group,
});

/**
 * The niche on Bilibili: its live category rankings, the on-niche part of 综合热门, and keyword searches (the only way
 * to reach niches whose rankings are frozen). Then the same-UP主 catalogs of the pool's biggest creators.
 * Returns { videos, groups } where groups are the apples-to-apples buckets for Gut Check.
 */
async function biliPool(run, niche, { ups = true } = {}) {
  const cfg = BILI_NICHE[niche] || BILI_NICHE.general;
  const kws = cfg.search.slice(0, cfg.rank.length ? 4 : 6);
  const tasks = [
    ...cfg.rank.map((rid) => loadBiliRanking(rid)),
    ...[1, 2, 3, 4].map((pn) => loadBiliPopular(pn)),
    ...kws.map((kw) => loadBiliKeyword(kw, 1)),
    ...(cfg.rank.length ? [] : kws.slice(0, 3).map((kw) => loadBiliKeyword(kw, 2))),
  ];
  const res = await run.all('bilibili', tasks, ups ? 2500 : 0);
  const nRank = cfg.rank.length;
  const byId = new Map();
  const groups = new Map(); // key → { fam, weight, sameAuthor, context, question, items }
  const add = (key, meta, it) => { if (!groups.has(key)) groups.set(key, { key, ...meta, items: [] }); groups.get(key).items.push(it); };
  const consider = (v, via) => {
    if (!v || v.value < 1000 || !biliOnNiche(niche, v)) return null;
    const it = biliItem(v, undefined, via);
    if (!fitItem(it) || !isFresh(it)) return null;
    if (!byId.has(it.id)) byId.set(it.id, { ...it, mid: v.mid });
    return it;
  };
  res.forEach((list, i) => {
    const kw = i >= nRank + 4 ? kws[(i - nRank - 4) % kws.length] : null;
    for (const v of list || []) {
      const it = consider(v, kw || undefined);
      if (!it) continue;
      if (kw) add(`bili|kw|${kw}`, { fam: 'kw', weight: 3, sameAuthor: false, context: `话题：${kw}`, question: '同一话题，哪个视频播放量更高？' }, it);
      else if (v.cat) add(`bili|cat|${v.cat}`, { fam: 'cat', weight: 3, sameAuthor: false, context: `${v.cat}区${niche === 'general' ? '' : ` · ${cfg.label}`}`, question: '同一分区，哪个视频播放量更高？' }, it);
    }
  });
  const videos = [...byId.values()];

  if (ups && videos.length) {
    // same-author pairs: look up the catalogs of the creators who carry this niche right now
    const top = new Map();
    for (const v of byMetric(videos)) if (v.mid && v.author && v.author.length >= 2 && !top.has(v.mid)) top.set(v.mid, v.author);
    const picks = [...top].slice(0, 6);
    const cats = await run.all('bilibili-up', picks.map(([mid, name]) => loadBiliUp(mid, name)));
    run.errors.delete('bilibili-up'); // optional extra: its absence is not an error worth reporting
    picks.forEach(([mid, name], i) => {
      const mine = (cats[i] || []).map((v) => biliItem(v, undefined, undefined)).filter((it) => fitItem(it) && it.metricValue >= 1000);
      const recent = mine.filter((it) => isFresh(it));
      const use = recent.length >= 4 ? recent : mine.filter((it) => isFresh(it, 3 * YEAR_DAYS));
      for (const it of use) add(`bili|up|${mid}`, { fam: 'up', weight: 3, sameAuthor: true, context: `${name} · 同一UP主`, question: '同一位UP主，哪个视频播放量更高？' }, it);
    });
  }
  return { videos, groups: [...groups.values()] };
}

/** Mainland hot boards. A topic that matches the niche's keywords (or Toutiao's own category) counts as niche; the rest is general. */
async function boardsZh(run, niche) {
  const [bw, dy, bd, zh, tt] = await Promise.all([
    run.one('bilibili', loadBiliHotwords()), run.one('douyin', loadDouyin()), run.one('baidu', loadBaidu()), run.one('zhihu', loadZhihu()), run.one('toutiao', loadToutiao()),
  ]);
  const cfg = BILI_NICHE[niche];
  const wanted = new Set(TOUTIAO_CATEGORY[niche] || []);
  const onNiche = (x) => niche !== 'general' && !!cfg && (cfg.kw.test(x.title) || (x.cats || []).some((c) => wanted.has(c)));
  const topic = (source, metricLabel) => (x) => mk(source, 'topic', { title: x.title, blurb: x.blurb, url: x.url, metricLabel, metricValue: x.value, lang: 'zh', general: !onNiche(x) });
  return [
    { source: 'bilibili', weight: 2, items: (bw || []).map(topic('bilibili', 'B站热搜')).filter(fitItem) },
    { source: 'douyin', weight: 2, items: (dy || []).map(topic('douyin', '抖音热度')).filter(fitItem) },
    { source: 'baidu', weight: 2, items: (bd || []).map(topic('baidu', '百度热搜')).filter(fitItem) },
    { source: 'zhihu', weight: 1, items: (zh || []).map(topic('zhihu', '知乎热度')).filter(fitItem) },
    { source: 'toutiao', weight: 1, items: (tt || []).map(topic('toutiao', '头条热度')).filter(fitItem) },
  ];
}

/** Chinese long-form with public numbers: 掘金 for developers, 少数派 for tech + everyday tools. */
async function articlesZh(run, niche) {
  const out = [];
  if (niche === 'tech' || niche === 'ai') {
    const cfg = BILI_NICHE[niche];
    for (const a of (await run.one('juejin', loadJuejin())) || []) {
      if (niche === 'ai' && !cfg.kw.test(a.title)) continue;
      const it = mk('juejin', 'article', { title: a.title, url: a.url, author: a.author, metricLabel: '阅读', metricValue: a.value, lang: 'zh', group: 'juejin|hot' });
      if (fitItem(it)) out.push(it);
    }
  }
  if (niche === 'tech' || niche === 'lifestyle' || niche === 'general') {
    for (const a of (await run.one('sspai', loadSspai())) || []) {
      const it = mk('sspai', 'article', { title: a.title, blurb: a.blurb, url: a.url, author: a.author, metricLabel: '赞', metricValue: a.value, lang: 'zh', ts: a.ts, group: 'sspai|hot' });
      if (fitItem(it) && isFresh(it, 120)) out.push(it);
    }
  }
  return out;
}

// ---------------- assembling lists ----------------

/** Weighted round-robin over buckets ({ weight, items }) without repeating an id or a title. */
function interleave(buckets, limit) {
  const out = [];
  const seen = new Set();
  const live = buckets.filter((b) => b.items.length && b.weight > 0);
  const pos = live.map(() => 0);
  let progressed = true;
  while (out.length < limit && progressed) {
    progressed = false;
    live.forEach((b, i) => {
      for (let k = 0; k < b.weight && out.length < limit; k++) {
        let it;
        while (pos[i] < b.items.length) {
          const c = b.items[pos[i]++];
          const tk = titleKey(c.title);
          if (seen.has(c.id) || seen.has(tk)) continue;
          seen.add(c.id); seen.add(tk);
          it = c;
          break;
        }
        if (!it) return;
        out.push(it);
        progressed = true;
      }
    });
  }
  return out;
}

/** Group items by author and deal them out in passes (everyone's best first), so no creator crowds the top. */
function dealByAuthor(items, perAuthor = 3) {
  const by = new Map();
  for (const it of items) {
    const who = (it.author || it.source).toLowerCase();
    if (!by.has(who)) by.set(who, []);
    if (by.get(who).length < perAuthor) by.get(who).push(it);
  }
  const out = [];
  for (let pass = 0; pass < perAuthor; pass++) out.push(...byMetric([...by.values()].map((list) => list[pass]).filter(Boolean)));
  return out;
}

const weightOf = (share) => Math.max(1, Math.round(share * 10));

/**
 * Niche first, general after: the final order of a trends list.
 * `nicheBuckets` / `generalBuckets` are [{ weight, items }]. About two thirds of the list is niche when both sides can
 * fill their part; whichever side runs short hands its seats to the other.
 */
export function orderTrends(nicheBuckets, generalBuckets, limit, nicheShare = 0.65) {
  const nicheAll = interleave(nicheBuckets, limit);
  const generalAll = interleave(generalBuckets, limit).filter((g) => !nicheAll.some((n) => n.id === g.id));
  let nNiche = Math.min(nicheAll.length, Math.round(limit * nicheShare));
  const nGeneral = Math.min(generalAll.length, limit - nNiche);
  nNiche = Math.min(nicheAll.length, limit - nGeneral);
  return [...nicheAll.slice(0, nNiche), ...generalAll.slice(0, nGeneral)];
}

export async function getTrends({ niche = 'general', lang = 'en', limit = 40, geo, mains, budgetMs = 7000 } = {}) {
  try {
    const n = nicheOf(niche);
    const l = langOf(lang);
    const want = clamp(limit, 1, 100, 40);
    const run = new Run(clamp(budgetMs, 500, 60_000, 7000));
    let nicheBuckets;
    let generalBuckets;
    if (l === 'zh') {
      const [pool, boards, arts] = await Promise.all([biliPool(run, n, { ups: false }), boardsZh(run, n), articlesZh(run, n)]);
      const recent = pool.videos.filter((v) => isFresh(v, 45));
      const mine = boards.map((b) => ({ ...b, weight: 1, items: b.items.filter((x) => !x.general) }));
      nicheBuckets = [
        { source: 'bilibili', weight: 4, items: dealByAuthor(byVelocity(recent.length >= 8 ? recent : pool.videos), 2) },
        { source: 'articles', weight: 1, items: byMetric(arts) },
        ...mine,
      ];
      generalBuckets = boards.map((b) => ({ ...b, items: b.items.filter((x) => x.general) }));
    } else {
      // a newsletter or blog writer gets mostly newsletter and article rounds: their own medium, not YouTube titles
      const lf = wantsLongform(mains) ? Math.max(0.65, LONGFORM_SHARE[n] ?? 0.15) : (LONGFORM_SHARE[n] ?? 0.15);
      const short = wantsShortText(mains);
      const clips = wantsShortVideo(mains);
      const [yt, ss, comm, med, masto, general, hot, posts] = await Promise.all([
        ytPool(run, n, { shorts: clips }), substackPool(run, n), communityPool(run, n, ['now']), mediumPool(run, n), mastodonTagPool(run, n), generalPoolEn(run, geo),
        n === 'general' ? blueskyHotPool(run) : [], short ? bskyNichePool(run, n) : [],
      ]);
      const postsNow = posts.filter((p) => isFresh(p, 10));
      const shortsNew = yt.filter((v) => v.group.endsWith('|shorts'));
      const shortsNow = shortsNew.filter((v) => isFresh(v, 21));
      const ytNew = yt.filter((v) => v.group.endsWith('|latest'));
      const ytRecent = ytNew.filter((v) => isFresh(v, 30));
      const ssRecent = ss.filter((a) => isFresh(a, 45) && !a.paid);
      nicheBuckets = [
        // short-text players first see what people in their niche are posting this week
        { source: 'bluesky', weight: short ? 6 : 0, items: dealByAuthor(byVelocity(postsNow.length >= 8 ? postsNow : posts.filter((p) => isFresh(p, 30))), 2) },
        // short-video players first see the Shorts their niche posted this month
        { source: 'youtube', weight: clips ? 7 : 0, items: dealByAuthor(byVelocity(shortsNow.length >= 8 ? shortsNow : shortsNew), 2) },
        { source: 'youtube', weight: clips ? 2 : weightOf(0.9 - lf), items: dealByAuthor(byVelocity(ytRecent.length >= 6 ? ytRecent : ytNew), 2) },
        { source: 'substack', weight: weightOf(lf), items: dealByAuthor(byVelocity(ssRecent.length >= 4 ? ssRecent : ss.filter((a) => isFresh(a) && !a.paid)), 2) },
        { source: 'hackernews', weight: 2, items: byMetric(comm.filter((x) => x.source === 'hackernews' && isFresh(x, 14))) },
        { source: 'devto', weight: 1, items: byMetric(comm.filter((x) => x.source === 'devto' && isFresh(x, 10))) },
        { source: 'medium', weight: 1, items: med },
        { source: 'mastodon', weight: 1, items: masto.slice(0, 6) },
        { source: 'bluesky', weight: 1, items: byMetric(hot).slice(0, 8) },
      ];
      generalBuckets = general;
    }
    const items = orderTrends(nicheBuckets, generalBuckets, want).map(strip);
    const errors = run.report();
    return items.length ? { ok: true, items, errors } : { ok: false, error: 'No trend source answered — check your connection.', errors };
  } catch (e) {
    return fail(`Trends are unavailable right now (${e?.message || e}).`);
  }
}

export async function getHits({ niche = 'general', lang = 'en', limit = 30, mains, budgetMs = 8000 } = {}) {
  try {
    const n = nicheOf(niche);
    const l = langOf(lang);
    const want = clamp(limit, 1, 100, 30);
    const run = new Run(clamp(budgetMs, 500, 60_000, 8000));
    // a hit must carry a real number and a title long enough to study
    const real = (items) => items.filter((x) => x.kind !== 'topic' && x.metricValue > 0 && hookLen(x.title) >= 12);
    let buckets;
    if (l === 'zh') {
      const [pool, arts] = await Promise.all([biliPool(run, n, { ups: false }), articlesZh(run, n)]);
      const vids = real(pool.videos);
      const recent = vids.filter((v) => isFresh(v, 90));
      buckets = [
        { source: 'bilibili', weight: 5, items: dealByAuthor(byMetric(recent.length >= 20 ? recent : vids), 3) },
        { source: 'articles', weight: 1, items: dealByAuthor(byMetric(real(arts)), 2) },
      ];
    } else {
      const lf = LONGFORM_SHARE[n] ?? 0.15;
      const commShare = HN_QUERIES[n] ? (n === 'tech' || n === 'ai' ? 0.22 : 0.12) : 0;
      const short = wantsShortText(mains);
      const clips = wantsShortVideo(mains);
      const [yt, ss, comm, hot, posts] = await Promise.all([
        ytPool(run, n, { shorts: clips }), substackPool(run, n), communityPool(run, n), n === 'general' ? blueskyHotPool(run) : [], short ? bskyNichePool(run, n) : [],
      ]);
      // per creator: their two best Shorts of the past months, then one from the all-time shelf
      const shortHits = dealByAuthor([
        ...dealByAuthor(byMetric(real(yt.filter((v) => v.group.endsWith('|shorts')))), 2),
        ...dealByAuthor(byMetric(real(yt.filter((v) => v.group.endsWith('|popularShorts')))), 1),
      ].filter((it, i, all) => all.findIndex((x) => x.id === it.id) === i), 3);
      const postHits = real(posts.filter((p) => p.metricValue >= 20));
      const postsRecent = postHits.filter((p) => isFresh(p, 60));
      // per creator: their best recent uploads first, then one evergreen hit from the catalog
      const ytHits = dealByAuthor([...byMetric(real(yt.filter((v) => v.group.endsWith('|latest')))), ...byMetric(real(yt.filter((v) => v.group.endsWith('|popular'))))].sort((a, b) => {
        const fa = a.group.endsWith('|latest') ? 0 : 1; const fb = b.group.endsWith('|latest') ? 0 : 1;
        return fa - fb || (b.metricValue - a.metricValue);
      }).reduce((acc, it) => { // at most 2 recent + 1 evergreen per channel, in that order
        const who = it.author; const slot = acc.count.get(who) || { latest: 0, popular: 0 };
        const kind = it.group.endsWith('|latest') ? 'latest' : 'popular';
        if (acc.ids.has(it.id) || slot[kind] >= (kind === 'latest' ? 2 : 3) || slot.latest + slot.popular >= 3) return acc;
        slot[kind]++; acc.count.set(who, slot); acc.ids.add(it.id); acc.list.push(it);
        return acc;
      }, { list: [], ids: new Set(), count: new Map() }).list, 3);
      const ssHits = dealByAuthor([...byMetric(real(ss.filter((a) => !a.evergreen && !a.paid))), ...byMetric(real(ss.filter((a) => a.evergreen && !a.paid)))], 3);
      buckets = [
        // short-text players: the best recent posts from accounts in their niche, about a third of the list
        { source: 'bluesky', weight: short ? 6 : 0, items: dealByAuthor(byMetric(postsRecent.length >= 12 ? postsRecent : postHits), 3) },
        // short-video players: about two thirds of the list is Shorts from their niche
        { source: 'youtube', weight: clips ? 8 : 0, items: shortHits },
        { source: 'youtube', weight: clips ? 2 : weightOf(1 - lf - commShare), items: ytHits },
        { source: 'substack', weight: weightOf(lf), items: ssHits },
        { source: 'hackernews', weight: weightOf(commShare * 0.65), items: commShare ? byMetric(real(comm.filter((x) => x.source === 'hackernews'))) : [] },
        { source: 'devto', weight: weightOf(commShare * 0.35), items: commShare ? byMetric(real(comm.filter((x) => x.source === 'devto' && x.metricValue >= 15))) : [] },
        { source: 'bluesky', weight: 1, items: byMetric(real(hot)) },
      ];
    }
    const items = capPerAuthor(interleave(buckets, want * 2), 3).slice(0, want).map(strip);
    const errors = run.report();
    return items.length ? { ok: true, items, errors } : { ok: false, error: 'No source of real hits answered — check your connection.', errors };
  } catch (e) {
    return fail(`Hits are unavailable right now (${e?.message || e}).`);
  }
}

// ---------------- Title Fight opponents ----------------

/**
 * Real creators in the niche with enough recent titles to fill a fight card: each one's newest titles, in the order they
 * were published. A writer's card is drawn from newsletters first, a video maker's from channels.
 * ok:true → { fighters:[{ key, name, source, sourceLabel, handle?, thin?, titles:[{ title, url, metricLabel, metricValue, ts }] }], errors }
 */
export async function getFighters({ niche = 'general', lang = 'en', mains, min = 5, budgetMs = 8000 } = {}) {
  try {
    const n = nicheOf(niche);
    const l = langOf(lang);
    const run = new Run(clamp(budgetMs, 500, 60_000, 8000));
    let items;
    if (l === 'zh') items = (await biliPool(run, n, { ups: false })).videos;
    else {
      const [yt, ss] = await Promise.all([ytPool(run, n), substackPool(run, n)]);
      const vids = yt.filter((v) => v.group.endsWith('|latest'));
      const essays = ss.filter((a) => !a.evergreen);
      items = wantsLongform(mains) ? [...essays, ...vids] : [...vids, ...essays];
    }
    const by = new Map();
    for (const it of items) {
      if (!it.author || hookLen(it.title) < 12 || hookLen(it.title) > 120) continue;
      const key = `${it.source}|${it.author.toLowerCase()}`;
      if (!by.has(key)) by.set(key, { key, name: it.author, source: it.source, sourceLabel: it.sourceLabel, ...(it.mid ? { handle: String(it.mid) } : {}), titles: [], seen: new Set() });
      const f = by.get(key);
      const norm = it.title.toLowerCase();
      if (f.seen.has(norm)) continue;
      f.seen.add(norm);
      f.titles.push({ title: it.title, url: it.url, metricLabel: it.metricLabel, metricValue: it.metricValue, ts: it.ts });
    }
    const need = clamp(min, 3, 10, 5);
    // a creator whose page can be read directly (handle on file) may come back with a short card: the caller tops it up
    const fighters = [...by.values()].filter((f) => f.titles.length >= need || f.handle)
      .sort((a, b) => b.titles.length - a.titles.length || (b.titles[0]?.metricValue || 0) - (a.titles[0]?.metricValue || 0)).slice(0, 24)
      .map(({ seen, ...f }) => ({ ...f, ...(f.titles.length < need ? { thin: true } : {}), titles: f.titles.sort((a, b) => String(b.ts).localeCompare(String(a.ts))).slice(0, 12) }));
    const errors = run.report();
    return fighters.length ? { ok: true, fighters, errors } : { ok: false, error: 'No creator in this niche has enough recent titles on file right now.', errors };
  } catch (e) {
    return fail(`Opponents are unavailable right now (${e?.message || e}).`);
  }
}

// ---------------- Gut Check pairs ----------------

const RATIO_MIN = 1.4; // a real gap…
const RATIO_MAX = 30; // …but not an absurd one
const pairId = (a, b) => shortHash([a.url, b.url].sort().join('|'));

const BIG_NUMBERS = /view|play|播放|pageview/i; // metrics counted in thousands; everything else (likes, points…) in tens

/**
 * Can a player reason about this head-to-head from the two lines alone? The same rules the game applies when it deals:
 *  - a real gap (≥ 1.4×) but not an absurd one (≤ 30×), on a sample big enough to trust (winner ≥ 60 likes / 5,000 views);
 *  - both posts past their launch burst (≥ 3 days old);
 *  - the older post must not win just by having been up much longer (> 3× the time, while the younger is under 90 days).
 */
export function fairPair(a, b) {
  const hi = Math.max(a.metricValue, b.metricValue);
  const lo = Math.min(a.metricValue, b.metricValue);
  if (!(lo > 0) || hi < (BIG_NUMBERS.test(a.metricLabel || '') ? 5000 : 60)) return false;
  if (hi / lo < RATIO_MIN || hi / lo > RATIO_MAX) return false;
  if (a.ageDays != null && b.ageDays != null) {
    const [old, young] = a.ageDays >= b.ageDays ? [a, b] : [b, a];
    if (young.ageDays < 3) return false;
    if (old.ageDays / Math.max(1, young.ageDays) > 3 && young.ageDays < 90 && old.metricValue > young.metricValue) return false;
    // Inside the first year a head start still shows: when the older one is ahead and has had twice the time, the clock won, not the title.
    if (old.ageDays / Math.max(1, young.ageDays) > 2 && young.ageDays < 365 && old.metricValue > young.metricValue) return false;
    // Titles from another era of the platform are trivia, not a read of what works now.
    if (old.ageDays > 2920) return false;
  }
  return true;
}

/** Every fair head-to-head inside one comparable group. */
export function validPairs(items) {
  const out = [];
  const list = items.slice(0, 40);
  for (let i = 0; i < list.length; i++) {
    for (let j = i + 1; j < list.length; j++) {
      const a = list[i];
      const b = list[j];
      if (a.url === b.url || titleKey(a.title) === titleKey(b.title)) continue;
      if (fairPair(a, b)) out.push([a, b]);
    }
  }
  return out;
}

/**
 * Choose `want` pairs from comparable groups.
 * groups: [{ key, fam, weight, items, … }] · shares: { fam: share } (how the batch is split between families) ·
 * seen: ids served recently (avoided while anything unseen is left) · at most `perGroup` pairs per group, and no item twice.
 * Returns [{ group, a, b }].
 */
export function pickPairs(groups, want, { shares = {}, seen = new Set(), perGroup = 2, rnd = Math.random } = {}) {
  const live = groups.map((g) => ({ g, cands: shuffle(validPairs(g.items), rnd), taken: 0 })).filter((x) => x.cands.length);
  const picked = [];
  const usedItems = new Set();
  const usedPairs = new Set();
  const take = (x, allowSeen, cap) => {
    if (x.taken >= cap) return false;
    for (let i = 0; i < x.cands.length; i++) {
      const [a, b] = x.cands[i];
      const id = pairId(a, b);
      if (usedPairs.has(id) || usedItems.has(a.url) || usedItems.has(b.url) || (!allowSeen && seen.has(id))) continue;
      x.cands.splice(i, 1);
      x.taken++;
      usedPairs.add(id); usedItems.add(a.url); usedItems.add(b.url);
      picked.push({ group: x.g, a, b });
      return true;
    }
    return false;
  };
  // weighted order without replacement (exponential clocks): heavier groups tend to come first, nobody is starved
  const order = (xs) => xs.map((x) => [x, -Math.log(1 - rnd() * 0.999999) / (x.g.weight || 1)]).sort((p, q) => p[1] - q[1]).map((p) => p[0]);
  const fill = (xs, need, allowSeen, cap) => {
    let got = 0;
    for (let round = 0; round < cap && got < need; round++) {
      let any = false;
      for (const x of order(xs)) {
        if (got >= need) break;
        if (x.taken <= round && take(x, allowSeen, cap)) { got++; any = true; }
      }
      if (!any) break;
    }
    return got;
  };
  const fams = [...new Set(live.map((x) => x.g.fam))];
  const total = fams.reduce((s, f) => s + (shares[f] ?? 0), 0) || 1;
  for (const f of fams.sort((a, b) => (shares[b] ?? 0) - (shares[a] ?? 0))) {
    const need = Math.min(want - picked.length, Math.round((want * (shares[f] ?? 0)) / total));
    if (need > 0) fill(live.filter((x) => x.g.fam === f), need, false, perGroup);
  }
  const open = live.filter((x) => (shares[x.g.fam] ?? 0) > 0);
  for (const [allowSeen, cap] of [[false, perGroup], [false, perGroup + 2], [true, perGroup + 2], [true, 99]]) {
    if (picked.length >= want) break;
    fill(open, want - picked.length, allowSeen, cap);
  }
  return picked.slice(0, want);
}

const QUESTION = {
  youtube: 'Same channel. Which video pulled more views?',
  shorts: 'Same channel. Which Short pulled more views?',
  blueskyAccount: 'Same account. Which post got more likes?',
  substack: 'Same publication. Which essay got more likes?',
  hackernews: 'Which story earned more points on Hacker News?',
  devto: 'Which article got more reactions on DEV?',
  bluesky: 'Which post has more likes on Bluesky right now?',
  bilibili: '哪个视频播放量更高？',
  juejin: '同在掘金热榜，哪篇文章阅读量更高？',
  sspai: '同在少数派热门，哪篇文章获赞更多？',
};

function toPair({ group, a, b }, rnd = Math.random) {
  const [x, y] = rnd() < 0.5 ? [a, b] : [b, a];
  const side = (it) => ({
    text: it.title, url: it.url, value: it.metricValue,
    ...(it.author ? { author: it.author } : {}),
    ...(it.authorHandle ? { authorHandle: it.authorHandle } : {}),
    ...(it.publishedAt ? { publishedAt: it.publishedAt, ageDays: it.ageDays } : {}),
  });
  return {
    id: pairId(a, b),
    source: a.source, sourceLabel: a.sourceLabel, kind: a.kind, metricLabel: a.metricLabel,
    question: group.question || QUESTION[a.source],
    context: group.context,
    sameAuthor: !!group.sameAuthor,
    ...(group.evergreen ? { evergreen: true } : {}),
    a: side(x), b: side(y),
  };
}

// Recently served pair ids per niche + language, so back-to-back deals do not repeat (the game asks for 14 at a time).
const served = new Map();
const SERVED_MAX = 600;
function remember(key, ids) {
  const list = [...(served.get(key) || []), ...ids];
  served.set(key, list.slice(-SERVED_MAX));
}

function groupsFrom(items, describe) {
  const map = new Map();
  for (const it of items) {
    if (!it.group) continue;
    if (!map.has(it.group)) { const meta = describe(it); if (!meta) continue; map.set(it.group, { key: it.group, ...meta, items: [] }); }
    map.get(it.group).items.push(it);
  }
  return [...map.values()].filter((g) => g.items.length >= 2);
}

export async function getGutPairs({ niche = 'general', lang = 'en', count = 10, mains, budgetMs = 8000 } = {}) {
  try {
    const n = nicheOf(niche);
    const l = langOf(lang);
    const want = clamp(count, 1, 30, 10);
    const run = new Run(clamp(budgetMs, 500, 60_000, 8000));
    const key = `${n}|${l}`;
    const seen = new Set(served.get(key) || []);
    let groups = [];
    let shares;
    if (l === 'zh') {
      const [pool, arts] = await Promise.all([biliPool(run, n), articlesZh(run, n)]);
      groups = [
        ...pool.groups.map((g) => ({ ...g, items: byMetric(g.items) })),
        ...groupsFrom(arts, (it) => ({ fam: 'article', weight: 1, sameAuthor: false, context: it.source === 'juejin' ? '掘金热榜' : '少数派 · 热门文章' })),
      ];
      shares = { up: 0.35, cat: 0.3, kw: 0.3, article: 0.08 };
    } else {
      const lf = LONGFORM_SHARE[n] ?? 0.15;
      const commShare = HN_QUERIES[n] ? (n === 'tech' || n === 'ai' ? 0.2 : 0.1) : 0;
      const social = n === 'general' ? 0.1 : 0;
      const short = wantsShortText(mains) ? 0.5 : 0; // their own medium: about half the deal, when the accounts are there
      const clips = wantsShortVideo(mains) ? (short ? 0.3 : 0.55) : 0;
      const [yt, ss, comm, hot, posts] = await Promise.all([
        ytPool(run, n, { shorts: clips > 0 }), substackPool(run, n), communityPool(run, n, ['month']), social ? blueskyHotPool(run) : [], short ? bskyNichePool(run, n) : [],
      ]);
      const settled = (days) => (it) => it.ageDays === undefined || it.ageDays >= days; // numbers of brand-new posts are still moving
      groups = [
        ...groupsFrom(yt.filter((v) => !v.format && (v.group.endsWith('|popular') || settled(4)(v))), (it) => (it.group.endsWith('|latest')
          ? { fam: 'video', weight: 3, sameAuthor: true, context: `${it.author} — same channel, recent uploads` }
          : { fam: 'video', weight: 2, sameAuthor: true, evergreen: true, context: `${it.author} — same channel, all-time most viewed` })),
        ...groupsFrom(yt.filter((v) => v.format === 'short' && (v.group.endsWith('|popularShorts') || settled(4)(v))), (it) => (it.group.endsWith('|shorts')
          ? { fam: 'clips', weight: 3, sameAuthor: true, context: `${it.author} — same channel, recent Shorts`, question: QUESTION.shorts }
          : { fam: 'clips', weight: 2, sameAuthor: true, evergreen: true, context: `${it.author} — same channel, most viewed Shorts`, question: QUESTION.shorts })),
        ...groupsFrom(ss.filter(settled(3)), (it) => (it.group.endsWith('|recent')
          ? { fam: 'longform', weight: 3, sameAuthor: true, context: `${it.author} — same publication, past year` }
          : { fam: 'longform', weight: 1, sameAuthor: true, evergreen: true, context: `${it.author} — same publication, from the archive` })),
        ...groupsFrom(comm.filter((x) => x.metricValue >= 15), (it) => (it.source === 'hackernews'
          ? { fam: 'community', weight: 3, sameAuthor: false, context: `Hacker News — ${HN_LABEL[n] || 'top stories'}, past ${HN_QUERIES[n]?.[0] ? '3 months' : 'month'}` }
          : { fam: 'community', weight: 2, sameAuthor: false, context: `DEV Community — ${it.tag ? `#${it.tag}` : 'top posts'}, past month` })),
        ...groupsFrom(hot.filter((p) => hookLen(p.title) >= 40), () => ({ fam: 'social', weight: 1, sameAuthor: false, context: 'Bluesky — What\'s Hot feed' })),
        ...groupsFrom(posts, (it) => ({ fam: 'short', weight: 3, sameAuthor: true, context: `${it.author} — same account, recent posts`, question: QUESTION.blueskyAccount })),
      ];
      const rest = 1 - short - clips;
      shares = { short, clips, video: Math.max(0.1, 1 - lf - commShare - social) * rest, longform: lf * rest, community: commShare * rest, social: social * rest };
    }
    const perGroup = groups.length >= want ? 2 : 3;
    // Niche sources only: Wikipedia / Google Trends are general-interest trivia and never become Gut Check pairs.
    const picked = pickPairs(groups, want, { shares, seen, perGroup });
    const pairs = shuffle(picked).map((p) => toPair(p));
    remember(key, pairs.map((p) => p.id));
    const errors = run.report();
    return pairs.length ? { ok: true, pairs, errors } : { ok: false, error: 'Could not build any real head-to-head pairs right now — try again in a minute.', errors };
  } catch (e) {
    return fail(`Gut Check data is unavailable right now (${e?.message || e}).`);
  }
}

// ---------------- real autocomplete demand ----------------

export async function suggest({ q, platform = 'youtube', lang = 'en' } = {}) {
  try {
    const query = cleanText(q, 80);
    if (!query) return fail('Type a topic to see what people really search for.');
    if (platform === 'bilibili') {
      const res = await biliSuggest(query);
      return res.ok ? { ok: true, q: query, platform, suggestions: res.suggestions.filter((s) => !isGrim(s)).slice(0, 10) } : res;
    }
    const hl = langOf(lang) === 'zh' ? 'zh-CN' : 'en';
    const ds = platform === 'youtube' ? '&ds=yt' : '';
    const res = await getJson(`https://suggestqueries.google.com/complete/search?client=firefox${ds}&hl=${hl}&q=${encodeURIComponent(query)}`, { ttl: TTL.trend });
    if (!res.ok || !Array.isArray(res.data?.[1])) return failHttp(res, 'Search suggestions');
    return {
      ok: true, q: query, platform: platform === 'youtube' ? 'youtube' : 'google',
      suggestions: res.data[1].map((s) => cleanText(s)).filter((s) => s && !isGrim(s)).slice(0, 10),
    };
  } catch (e) {
    return fail(`Suggestions are unavailable right now (${e?.message || e}).`);
  }
}

// ---------------- bench: real posts on the same topic as the player's own line ----------------

const BENCH_STOP = new Set(('the a an and or but so of to in on at for with from by is are was were be been it its this that these those i you he she we they my your our their me us them as if not no yes do does did have has had just very really about into over out up down than then there here what which who when where why how all any some more most much many one two three four five can could will would should may might also too only own same such every never always still ever thing things stuff people way ways time times year years day days week weeks month months hour hours minute minutes make made makes making get gets got getting know knew need needs want wants like new old best worst good bad better worse first last next nobody everyone something nothing anything tell tells told says said say stop start started here\'s what\'s don\'t didn\'t doesn\'t can\'t won\'t isn\'t i\'m i\'ve it\'s that\'s wrong right real really actually finally learned tried took take turned went work works worked using used use cannot tell mean means meant live lives longer shorter before after until while because without within across between against each both either neither whose onto upon aren\'t wasn\'t found find finds think thought show shows showed keep keeps kept give gives gave goes going come comes came look looks looked').split(' '));
// Words that are about the kind of post, not its subject: fine as a second match, never enough alone.
const BENCH_GENERIC = new Set('study studies research guide guides tips lesson lessons mistake mistakes reason reasons rule rules result results test tests review reviews story stories truth myth myths fact facts problem problems question questions answer answers idea ideas plan plans system systems method methods tool tools trick tricks habit habits beginner beginners cost costs price prices money bill bills number numbers data report reports case cases change changes point points part parts kind level life world home job jobs side scan scans users readers symptoms broken'.split(' '));
const reEsc = (x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const benchRe = (t) => {
  if (t.acro) return new RegExp(`(?<![\\p{L}\\p{N}])${reEsc(t.w)}s?(?![\\p{L}\\p{N}])`, 'u');   // an acronym keeps its capitals: PET is not "pet"
  const w = t.k;
  if (w.length >= 7) return new RegExp(`(?<![\\p{L}\\p{N}])${reEsc(w.slice(0, 6))}`, 'iu');   // long words match on their stem
  const base = w.length > 4 ? w.replace(/ies$/, 'y').replace(/(?<=[^s])s$/, '') : w;   // short ones as whole words: "bill" is not "billion"
  return new RegExp(`(?<![\\p{L}\\p{N}])${reEsc(base)}(?:s|es|ed|ing|['’]s)?(?![\\p{L}\\p{N}])`, 'iu');
};

/** The terms worth searching on: names and acronyms first, then the longer plain words. `topic` words outrank `hook` words. */
export function benchTerms(hook, topic = '', max = 6) {
  const seen = new Map();
  const take = (text, bonus) => {
    const raw = String(text || '').match(/[A-Za-z][A-Za-z0-9+#.-]*[A-Za-z0-9+#]/g) || [];
    raw.forEach((w, i) => {
      const k = w.toLowerCase().replace(/['’]s$/, ''); if (k.length < 3 || BENCH_STOP.has(k) || /^\d+$/.test(k)) return;
      const acro = /^[A-Z]{2,}[0-9]*s?$/.test(w); const name = acro || /[0-9]/.test(w) || (i > 0 && /^[A-Z]/.test(w));
      const generic = BENCH_GENERIC.has(k);
      const score = bonus + (name ? 6 : 0) + Math.min(k.length, 10) - (generic ? 8 : 0);
      const root = k.length >= 7 ? k.slice(0, 6) : k.replace(/(ies|es|s|ing|ed|ers?)$/, '');   // "budget" and "budgeting" are one word to search on
      const old = seen.get(root);
      if (!old || old.score < score) seen.set(root, { k: old && old.k.length <= k.length ? old.k : k, w: acro ? w.replace(/s$/, '') : w, acro: acro || (old?.acro ?? false), generic, score });
    });
  };
  take(topic, 4); take(hook, 0);
  return [...seen.values()].sort((a, b) => b.score - a.score).slice(0, max);
}
export const benchWords = (hook, topic, max) => benchTerms(hook, topic, max).map((t) => t.k);
const cjkGrams = (t) => { const z = String(t || '').match(/[㐀-鿿]/g) || []; const out = new Set(); for (let i = 0; i < z.length - 1; i++) out.add(z[i] + z[i + 1]); return out; };

/** Which of `terms` a title really contains (whole word or its stem). */
export function benchMatch(terms, title) {
  const t = String(title || '');
  return terms.filter((x) => benchRe(x).test(t));
}

function searchHN(q) {
  return cached(`hn:bench:${q}`, TTL.feed, async () => {
    const res = await getJson(`https://hn.algolia.com/api/v1/search?tags=story&query=${encodeURIComponent(q)}&restrictSearchableAttributes=title&numericFilters=${encodeURIComponent('points>40')}&hitsPerPage=30`, { ttl: 0 });
    if (!res.ok || !Array.isArray(res.data?.hits)) return [];
    return res.data.hits.filter((h) => h.title && h.objectID).map((h) => ({ title: h.title, url: `https://news.ycombinator.com/item?id=${h.objectID}`, blurb: hostOf(h.url), author: h.author, value: h.points, ts: toIso(h.created_at_i) }));
  });
}

/**
 * Real posts on the same subject as a line the player just wrote, with the numbers they really earned.
 * First the niche's own pools (already fetched for Scout and Teardown), then a live title search for the two strongest words.
 */
export async function getBench({ hook = '', topic = '', niche = 'general', lang = 'en', mains, limit = 5 } = {}) {
  try {
    const zh = langOf(lang) === 'zh';
    const terms = zh ? [] : benchTerms(hook, topic); const words = terms.map((t) => t.k);
    const strong = new Set(terms.filter((t) => !t.generic).slice(0, 2).map((t) => t.k));
    const grams = zh ? cjkGrams(`${topic} ${hook}`) : null;
    if (!zh && !words.length) return { ok: true, items: [], words: [] };
    const scoreOf = (title) => (zh ? [...cjkGrams(title)].filter((g) => grams.has(g)) : benchMatch(terms, title).map((t) => t.k));
    const pools = await Promise.all([
      getHits({ niche, lang, limit: 60, mains, budgetMs: 2500 }).catch(() => null),
      getTrends({ niche, lang, limit: 40, mains, budgetMs: 2500 }).catch(() => null),
    ]);
    const local = pools.flatMap((r) => (r && r.ok ? r.items : [])).filter((it) => it.kind !== 'topic' && it.url && it.metricValue != null);
    let live = [];
    if (zh) {
      const key = cleanText(topic || hook, 14);
      const res = key ? await biliSearch(key).catch(() => null) : null;
      if (res?.ok) live = res.videos.filter((v) => v.stats?.views != null).map((v) => mk('bilibili', 'video', { title: v.title, url: v.url, author: v.author, metricLabel: '播放', metricValue: v.stats.views, ts: v.publishedAt, lang: 'zh' }));
    } else {
      // titles with two of the words first (that is the same subject), then each word alone
      const top = terms.slice(0, 4).map((t) => (t.acro ? t.w : t.k)); const qs = top.slice(0, 2);
      for (let i = 0; i < top.length; i++) for (let j = i + 1; j < top.length; j++) qs.push(`${top[i]} ${top[j]}`);
      const found = await Promise.all(qs.map((w) => searchHN(w).catch(() => [])));
      live = found.flat().map((h) => mk('hackernews', 'article', { title: h.title, blurb: h.blurb, url: h.url, author: h.author, metricLabel: 'points', metricValue: h.value, ts: h.ts }));
    }
    const seen = new Set(); const ranked = [];
    for (const it of [...local, ...live]) {
      if (!it.title || seen.has(it.url) || isGrim(it.title) || isPolitical(it.title) || isJunkTitle(it.title)) continue;
      const match = scoreOf(it.title);
      // one shared word is only a match when it is one of the two the line is really about
      if (zh ? match.length < 2 : !(match.length >= 2 || (match.length === 1 && strong.has(match[0])))) continue;
      // the words the line is most about weigh most: sharing its first two beats sharing its fourth and fifth
      const weight = zh ? match.length : match.reduce((n, w) => n + (words.length - words.indexOf(w)), 0);
      seen.add(it.url); ranked.push({ ...it, match: match.slice(0, 4), _m: match.length, _w: weight });
    }
    // more shared words first; among equals the one that travelled further within its own source
    ranked.sort((a, b) => (b._m >= 2) - (a._m >= 2) || b._w - a._w || (b.metricValue || 0) - (a.metricValue || 0));
    const out = []; const perSource = new Map();
    const close = ranked.filter((x) => x._m >= 2).length; let loose = 0;
    for (const it of ranked) {
      const n = perSource.get(it.source) || 0; if (n >= 3 && close < limit) continue;
      if (it._m < 2 && ++loose > (close ? 2 : 4)) continue;   // one shared word is a neighbour, not the same subject: keep those few
      perSource.set(it.source, n + 1); const { _m, _w, group, ...rest } = it; out.push(rest); if (out.length >= limit) break;
    }
    return { ok: true, items: out, words: zh ? [] : words.slice(0, 4) };
  } catch (e) {
    return fail(`Real posts are unavailable right now (${e?.message || e}).`);
  }
}
