// The game's radar: real trending topics, real hits and real head-to-head pairs, pulled from public sources.
// Every source is isolated — one failing never breaks the rest — and cached ~10 minutes.
import { getJson, getText, explain, TTL, failHttp } from './http.js';
import { cleanText, fail, shortHash, shuffle, stripTags, toIso, parseCount, xmlBlocks, xmlText } from './util.js';
import { bskyHot, bskyTrendingTopics } from './bluesky.js';
import { biliPopular, biliRanking, biliSuggest } from './bilibili.js';
import { ytChannelFeed, ytResolveChannelId } from './youtube.js';

export const NICHES = ['tech', 'ai', 'gaming', 'education', 'science', 'business', 'finance', 'fitness', 'food', 'lifestyle', 'beauty', 'travel', 'music', 'art', 'comedy', 'writing', 'parenting', 'general'];

/** Well-known YouTube channels per niche (handles; ids are resolved + cached, verified ones live in youtube-seed.js). */
export const NICHE_CHANNELS = {
  tech: ['mkbhd', 'LinusTechTips', 'Fireship', 'Mrwhosetheboss'],
  ai: ['TwoMinutePapers', 'AIExplained-official', 'matthew_berman', '3blue1brown'],
  gaming: ['videogamedunkey', 'jacksepticeye', 'gameranxTV', 'Markiplier'],
  education: ['TEDEd', 'crashcourse', 'CGPGrey', 'TomScottGo'],
  science: ['veritasium', 'kurzgesagt', 'smartereveryday', 'SciShow'],
  business: ['aliabdaal', 'AlexHormozi', 'ycombinator', 'GaryVee'],
  finance: ['GrahamStephan', 'humphrey', 'AndreiJikh', 'ThePlainBagel'],
  fitness: ['JeffNippard', 'athleanx', 'blogilates', 'ChloeTing'],
  food: ['JoshuaWeissman', 'bingingwithbabish', 'NickDiGiovanni', 'EthanChlebowski'],
  lifestyle: ['mattdavella', 'PickUpLimes', 'NathanielDrew', 'emmachamberlain'],
  beauty: ['NikkieTutorials', 'Hyram', 'jamescharles', 'MichellePhan'],
  travel: ['KaraandNate', 'yestheory', 'drewbinsky', 'MarkWiens'],
  music: ['AdamNeely', 'RickBeato', 'Davie504', 'andrewhuang'],
  art: ['ProkoTV', 'Drawfee', 'samdoesarts', 'Jazza'],
  comedy: ['KeyAndPeele', 'ryangeorge', 'CalebCity', 'SaturdayNightLive'],
  writing: ['AbbieEmmons', 'HelloFutureMe', 'JennaMoreci', 'ShaelinWrites'],
  parenting: ['WhatsUpMoms', 'EmmaHubbard', 'DadHowDoI', 'jordanpage'],
  general: ['MrBeast', 'MarkRober', 'veritasium', 'mkbhd'],
};

const DEVTO_TAG = { tech: '', ai: 'ai', gaming: 'gamedev', education: 'beginners', science: 'science', business: 'startup', writing: 'writing', art: 'design', general: '' };
const BILI_RID = { gaming: 4, music: 3, tech: 188, ai: 188, science: 36, education: 36, food: 211, lifestyle: 160, beauty: 155, fitness: 234, comedy: 119, art: 1, travel: 160, parenting: 160 };
const TECHY = new Set(['tech', 'ai', 'business', 'science', 'education']);

const LABEL = {
  google_trends: 'Google Trends', wikipedia: 'Wikipedia', hackernews: 'Hacker News', devto: 'DEV Community',
  bluesky: 'Bluesky', mastodon: 'Mastodon', bilibili: 'Bilibili', youtube: 'YouTube',
};

// The radar feeds a creative game: keep it PG and do not turn tragedies into trivia.
const NSFW = /\b(porn\w*|xxx+|nsfw|onlyfans|hentai|nudes?|sex tape|xvideos|xnxx|fuck\w*|motherf\w*|cunt\w*|nigg\w*|fagg?ot\w*)\b/i;
const GRIM = /\b(killing|killed|murder\w*|deaths?|dies|died|shooting|massacre|assassinat\w*|suicide|kidnapp\w*|stabbing|rape\w*|genocide|terror\w*|bombing|obituar\w*)\b/i;
const safe = (t) => !!t && !NSFW.test(t);
const calm = (t) => safe(t) && !GRIM.test(t); // for topic sources (search + pageview charts)
const nicheOf = (n) => (NICHES.includes(n) ? n : 'general');
const langOf = (l) => (String(l || 'en').toLowerCase().startsWith('zh') ? 'zh' : 'en');

function mk(source, kind, o) {
  return {
    id: shortHash(`${source}|${o.url || o.title}`),
    source, sourceLabel: LABEL[source], kind,
    title: cleanText(o.title, 220),
    ...(o.blurb ? { blurb: cleanText(o.blurb, 240) } : {}),
    url: o.url,
    ...(o.author ? { author: cleanText(o.author, 60) } : {}),
    metricLabel: o.metricLabel,
    metricValue: Number.isFinite(o.metricValue) ? o.metricValue : null,
    lang: o.lang || 'en',
    ts: o.ts || new Date().toISOString(),
    ...(o.group ? { group: o.group } : {}),
    ...(o.variant ? { variant: o.variant } : {}),
  };
}

// ---------------- sources (each returns TrendItem[] or throws Error(message)) ----------------

async function srcGoogleTrends({ lang, geo }) {
  const g = (geo || (lang === 'zh' ? 'TW' : 'US')).toUpperCase().replace(/[^A-Z-]/g, '').slice(0, 6) || 'US';
  const res = await getText(`https://trends.google.com/trending/rss?geo=${g}`, { ttl: TTL.trend });
  if (!res.ok) throw new Error(explain(res, 'Google Trends'));
  return xmlBlocks(res.text, 'item').map((it) => {
    const title = xmlText(it, 'title');
    const news = xmlBlocks(it, 'ht:news_item')[0] || '';
    return mk('google_trends', 'topic', {
      title, blurb: xmlText(news, 'ht:news_item_title'),
      url: `https://trends.google.com/trends/explore?q=${encodeURIComponent(title)}&geo=${g}&date=now%207-d`,
      metricLabel: 'searches today', metricValue: parseCount(xmlText(it, 'ht:approx_traffic')),
      lang, ts: toIso(xmlText(it, 'pubDate')),
    });
  }).filter((x) => calm(`${x.title} ${x.blurb || ''}`)).sort((a, b) => (b.metricValue || 0) - (a.metricValue || 0));
}

const WIKI_SKIP = /^(Main_Page|Special:|Wikipedia:|Portal:|File:|Help:|Category:|Template:|Talk:|User:|Draft:|特別:|特殊:|Wikipedia：|首页|首頁|-$|\.|X{2,}$|Cookie_\(|Index_\()/i;

async function srcWikipedia({ lang }) {
  const project = lang === 'zh' ? 'zh.wikipedia' : 'en.wikipedia';
  for (const back of [1, 2, 3]) { // yesterday's numbers land a few hours after UTC midnight
    const d = new Date(Date.now() - back * 86_400_000);
    const ymd = `${d.getUTCFullYear()}/${String(d.getUTCMonth() + 1).padStart(2, '0')}/${String(d.getUTCDate()).padStart(2, '0')}`;
    const res = await getJson(`https://wikimedia.org/api/rest_v1/metrics/pageviews/top/${project}/all-access/${ymd}`, { ttl: TTL.trend });
    if (!res.ok && res.status === 0) throw new Error(explain(res, 'Wikipedia'));
    const arts = res.ok && res.data?.items?.[0]?.articles;
    if (!arts) continue;
    return arts.filter((a) => !WIKI_SKIP.test(a.article) && calm(a.article.replace(/_/g, ' '))).slice(0, 80).map((a) => mk('wikipedia', 'topic', {
      title: a.article.replace(/_/g, ' '),
      url: `https://${project}.org/wiki/${encodeURIComponent(a.article)}`,
      metricLabel: 'pageviews yesterday', metricValue: a.views, lang, ts: d.toISOString(),
    }));
  }
  throw new Error('Wikipedia pageview data is not available right now');
}

const hnItem = (h) => mk('hackernews', 'article', {
  title: h.title, url: `https://news.ycombinator.com/item?id=${h.objectID || h.id}`,
  blurb: h.url ? new URL(h.url).hostname.replace(/^www\./, '') : undefined,
  author: h.author || h.by, metricLabel: 'points', metricValue: h.points ?? h.score, ts: toIso(h.created_at_i ?? h.time),
});

async function srcHackerNews({ week = false } = {}) {
  const now = Math.floor(Date.now() / 1000);
  const url = week
    ? `https://hn.algolia.com/api/v1/search?tags=story&numericFilters=${encodeURIComponent(`created_at_i>${now - 7 * 86400},created_at_i<${now - 86400},points>40`)}&hitsPerPage=80`
    : 'https://hn.algolia.com/api/v1/search?tags=front_page&hitsPerPage=40';
  const res = await getJson(url, { ttl: TTL.trend });
  if (res.ok && Array.isArray(res.data?.hits) && res.data.hits.length) {
    return res.data.hits.filter((h) => h.title && safe(h.title)).map((h) => { try { return hnItem(h); } catch { return null; } }).filter(Boolean);
  }
  if (res.status === 0) throw new Error(explain(res, 'Hacker News'));
  // fallback: official Firebase API (one request per story → keep it small)
  const top = await getJson(`https://hacker-news.firebaseio.com/v0/${week ? 'best' : 'top'}stories.json`, { ttl: TTL.trend });
  if (!top.ok || !Array.isArray(top.data)) throw new Error(explain(top, 'Hacker News'));
  const items = await Promise.all(top.data.slice(0, 12).map((id) => getJson(`https://hacker-news.firebaseio.com/v0/item/${id}.json`, { ttl: TTL.trend })));
  return items.filter((r) => r.ok && r.data?.title && safe(r.data.title)).map((r) => { try { return hnItem(r.data); } catch { return null; } }).filter(Boolean);
}

async function srcDevto({ niche }) {
  const tag = DEVTO_TAG[niche];
  if (tag === undefined) return [];
  const res = await getJson(`https://dev.to/api/articles?top=7&per_page=40${tag ? `&tag=${tag}` : ''}`, { ttl: TTL.trend });
  if (!res.ok || !Array.isArray(res.data)) throw new Error(explain(res, 'DEV'));
  return res.data.filter((a) => a.title && safe(a.title)).map((a) => mk('devto', 'article', {
    title: a.title, blurb: a.description, url: a.url, author: a.user?.name || a.user?.username,
    metricLabel: 'reactions', metricValue: a.positive_reactions_count ?? a.public_reactions_count, ts: toIso(a.published_at),
  }));
}

async function srcBlueskyTopics() {
  const res = await bskyTrendingTopics();
  if (!res.ok) throw new Error(res.error);
  return res.topics.filter((t) => safe(t.displayName || t.topic)).map((t) => mk('bluesky', 'topic', {
    title: t.displayName || t.topic, blurb: t.description,
    url: String(t.link || '').startsWith('http') ? t.link : `https://bsky.app${t.link || ''}`,
    metricLabel: 'trending on Bluesky', metricValue: null,
  }));
}

async function srcBlueskyHot({ lang }) {
  const res = await bskyHot(80);
  if (!res.ok) throw new Error(res.error);
  return res.items
    .filter((p) => !p.labeled && p.text.length >= 12 && safe(p.text) && (p.langs.length === 0 ? lang === 'en' : p.langs.some((l) => l.startsWith(lang))))
    .map((p) => mk('bluesky', 'post', {
      title: cleanText(p.text, 220), url: p.url, author: `@${p.author.handle}`,
      metricLabel: 'likes', metricValue: p.stats.likes ?? 0, lang, ts: p.publishedAt,
    }));
}

async function srcMastodonTags() {
  const res = await getJson('https://mastodon.social/api/v1/trends/tags?limit=20', { ttl: TTL.trend });
  if (!res.ok || !Array.isArray(res.data)) throw new Error(explain(res, 'Mastodon'));
  return res.data.filter((t) => safe(t.name)).map((t) => mk('mastodon', 'topic', {
    title: `#${t.name}`, url: t.url, metricLabel: 'posts today', metricValue: Number(t.history?.[0]?.uses) || 0,
  }));
}

async function srcMastodonStatuses({ lang }) {
  const res = await getJson('https://mastodon.social/api/v1/trends/statuses?limit=40', { ttl: TTL.trend, maxBytes: 1_500_000 });
  if (!res.ok || !Array.isArray(res.data)) throw new Error(explain(res, 'Mastodon'));
  return res.data
    .filter((s) => !s.sensitive && !s.spoiler_text && (s.language || 'en').startsWith(lang))
    .map((s) => ({ s, text: cleanText(stripTags(s.content).replace(/\n/g, ' '), 220) }))
    .filter(({ text }) => text.length >= 12 && safe(text))
    .map(({ s, text }) => mk('mastodon', 'post', {
      title: text, url: s.url, author: `@${s.account?.acct}`, metricLabel: 'favourites', metricValue: s.favourites_count, lang, ts: toIso(s.created_at),
    }));
}

async function srcBilibili({ niche }) {
  const rid = BILI_RID[niche];
  const [pop, rank] = await Promise.all([biliPopular(50), rid ? biliRanking(rid) : Promise.resolve({ ok: true, items: [] })]);
  if (!pop.ok && !rank.ok) throw new Error(pop.error || rank.error);
  const seen = new Set();
  const out = [];
  const lists = [rank.ok ? rank.items.slice(0, 40) : [], pop.ok ? pop.items : []];
  for (let i = 0; i < 50; i++) for (const list of lists) {
    const v = list[i];
    if (!v || seen.has(v.id) || !safe(v.title)) continue;
    seen.add(v.id);
    out.push(mk('bilibili', 'video', {
      title: v.title, url: v.url, author: v.author, blurb: v.category, metricLabel: '播放', metricValue: v.stats.views ?? 0, lang: 'zh', ts: v.publishedAt,
    }));
  }
  return out;
}

/** Recent uploads of the niche's curated channels (≤4 feeds, cached). group = channel so pairs stay apples-to-apples. */
async function srcYoutube({ niche }) {
  const handles = NICHE_CHANNELS[niche] || NICHE_CHANNELS.general;
  const feeds = await Promise.all(handles.slice(0, 4).map(async (h) => {
    const ch = await ytResolveChannelId(h);
    return ch.ok ? ytChannelFeed(ch.channelId, { ttl: TTL.trend }) : ch;
  }));
  const ok = feeds.filter((f) => f.ok);
  if (!ok.length) throw new Error(feeds[0]?.error || 'YouTube feeds unavailable');
  const out = [];
  for (const f of ok) for (const v of f.items) {
    if (v.stats.views == null || !safe(v.title)) continue;
    out.push(mk('youtube', 'video', {
      title: v.title, url: v.url, author: f.channelName, metricLabel: 'views', metricValue: v.stats.views, ts: v.publishedAt,
      group: `${f.channelName}|${v.variant}`, variant: v.variant,
    }));
  }
  return out;
}

// ---------------- aggregation ----------------

async function gather(plan, ctx) {
  const settled = await Promise.allSettled(plan.map((p) => p.fn(ctx)));
  const buckets = [];
  const errors = [];
  settled.forEach((r, i) => {
    if (r.status === 'fulfilled') buckets.push({ ...plan[i], items: r.value || [] });
    else errors.push({ source: plan[i].source, error: cleanText(r.reason?.message || String(r.reason), 160) });
  });
  return { buckets, errors };
}

function interleave(buckets, limit) {
  const out = [];
  const seen = new Set();
  const pos = buckets.map(() => 0);
  let progressed = true;
  while (out.length < limit && progressed) {
    progressed = false;
    buckets.forEach((b, i) => {
      for (let k = 0; k < b.weight && out.length < limit; k++) {
        while (pos[i] < b.items.length && seen.has(b.items[pos[i]].id)) pos[i]++;
        const it = b.items[pos[i]++];
        if (!it) return;
        seen.add(it.id);
        out.push(it);
        progressed = true;
      }
    });
  }
  return out;
}

const byMetric = (items) => items.slice().sort((a, b) => (b.metricValue ?? -1) - (a.metricValue ?? -1));
const recentFirst = (items, days) => {
  const cut = Date.now() - days * 86_400_000;
  const fresh = items.filter((v) => Date.parse(v.ts) >= cut);
  return byMetric(fresh.length >= 4 ? fresh : items);
};
const strip = ({ group, variant, ...rest }) => rest; // internal fields never leave this module

export async function getTrends({ niche = 'general', lang = 'en', limit = 40, geo } = {}) {
  try {
    const n = nicheOf(niche);
    const l = langOf(lang);
    const techy = TECHY.has(n);
    const plan = l === 'zh'
      ? [
        { source: 'bilibili', weight: 4, fn: srcBilibili },
        { source: 'wikipedia', weight: 2, fn: srcWikipedia },
        { source: 'google_trends', weight: 1, fn: srcGoogleTrends },
      ]
      : [
        ...(techy ? [{ source: 'hackernews', weight: 3, fn: () => srcHackerNews() }] : []),
        ...(techy && DEVTO_TAG[n] !== undefined ? [{ source: 'devto', weight: 2, fn: srcDevto }] : []),
        { source: 'google_trends', weight: techy ? 2 : 3, fn: srcGoogleTrends },
        { source: 'youtube', weight: techy ? 2 : 3, fn: async (c) => recentFirst(await srcYoutube(c), 14) },
        { source: 'wikipedia', weight: techy ? 1 : 2, fn: srcWikipedia },
        { source: 'bluesky', weight: techy ? 1 : 2, fn: srcBlueskyTopics },
        { source: 'mastodon', weight: 1, fn: srcMastodonTags },
        ...(n === 'general' ? [{ source: 'hackernews', weight: 1, fn: () => srcHackerNews() }] : []),
      ];
    const { buckets, errors } = await gather(plan, { niche: n, lang: l, geo });
    const items = interleave(buckets, Math.max(1, Math.min(100, limit))).map(strip);
    return items.length ? { ok: true, items, errors } : { ok: false, error: 'No trend source answered — check your connection.', errors };
  } catch (e) {
    return fail(`Trends are unavailable right now (${e?.message || e}).`);
  }
}

export async function getHits({ niche = 'general', lang = 'en', limit = 30 } = {}) {
  try {
    const n = nicheOf(niche);
    const l = langOf(lang);
    const techy = TECHY.has(n);
    const plan = l === 'zh'
      ? [{ source: 'bilibili', weight: 1, fn: async (c) => byMetric(await srcBilibili(c)) }]
      : [
        { source: 'youtube', weight: techy ? 2 : 3, fn: async (c) => byMetric(await srcYoutube(c)) },
        ...(techy || n === 'general' ? [{ source: 'hackernews', weight: techy ? 3 : 1, fn: async () => byMetric(await srcHackerNews()) }] : []),
        ...(DEVTO_TAG[n] !== undefined && (techy || n !== 'general') ? [{ source: 'devto', weight: 2, fn: async (c) => byMetric(await srcDevto(c)) }] : []),
        { source: 'bluesky', weight: 2, fn: async (c) => byMetric(await srcBlueskyHot(c)) },
        { source: 'mastodon', weight: 1, fn: async (c) => byMetric(await srcMastodonStatuses(c)) },
      ];
    const { buckets, errors } = await gather(plan, { niche: n, lang: l });
    for (const b of buckets) b.items = b.items.filter((x) => x.kind !== 'topic' && x.metricValue != null && x.metricValue > 0);
    const items = interleave(buckets, Math.max(1, Math.min(100, limit))).map(strip);
    return items.length ? { ok: true, items, errors } : { ok: false, error: 'No source of real hits answered — check your connection.', errors };
  } catch (e) {
    return fail(`Hits are unavailable right now (${e?.message || e}).`);
  }
}

// ---------------- Gut Check pairs ----------------

const QUESTION = {
  youtube: 'Same channel. Which video pulled more views?',
  hackernews: 'Which story earned more points on Hacker News?',
  devto: 'Which article got more reactions on DEV this week?',
  bluesky: 'Which post has more likes on Bluesky right now?',
  mastodon: 'Which post has more favourites on Mastodon right now?',
  wikipedia: 'Which Wikipedia article got more pageviews yesterday?',
  bilibili: '哪个视频播放量更高？',
};
const PAIR_METRIC = { youtube: 'views', hackernews: 'points', devto: 'reactions', bluesky: 'likes', mastodon: 'favourites', wikipedia: 'pageviews yesterday', bilibili: '播放' };

/** Greedy random pairing inside one comparable group; ratio must be a real gap but not absurd. */
function pairUp(items, { minLen = 12, max = 99 } = {}) {
  const pool = shuffle(items.filter((x) => x.metricValue > 0 && x.title.length >= minLen));
  const used = new Set();
  const pairs = [];
  for (let i = 0; i < pool.length && pairs.length < max; i++) {
    if (used.has(i)) continue;
    for (let j = i + 1; j < pool.length; j++) {
      if (used.has(j) || pool[i].title === pool[j].title) continue;
      const hi = Math.max(pool[i].metricValue, pool[j].metricValue);
      const lo = Math.min(pool[i].metricValue, pool[j].metricValue);
      if (hi / lo < 1.4 || hi / lo > 30) continue;
      used.add(i); used.add(j);
      pairs.push([pool[i], pool[j]]);
      break;
    }
  }
  return pairs;
}

function toPair([a, b]) {
  const [x, y] = Math.random() < 0.5 ? [a, b] : [b, a];
  const side = (it) => ({ text: it.title, url: it.url, value: it.metricValue, ...(it.author ? { author: it.author } : {}), ...(it.kind !== 'topic' && it.ts ? { publishedAt: it.ts } : {}) });
  const src = a.source;
  return {
    id: shortHash([a.url, b.url].sort().join('|')),
    source: src, sourceLabel: LABEL[src], metricLabel: PAIR_METRIC[src], question: QUESTION[src],
    ...(src === 'youtube' ? { context: `${a.author} — same channel${a.variant === 'short' ? ', both Shorts' : ''}` } : {}),
    a: side(x), b: side(y),
  };
}

export async function getGutPairs({ niche = 'general', lang = 'en', count = 10 } = {}) {
  try {
    const n = nicheOf(niche);
    const l = langOf(lang);
    const techy = TECHY.has(n);
    const want = Math.max(1, Math.min(30, count));
    const old = (days) => (v) => Date.parse(v.ts) < Date.now() - days * 86_400_000;
    const plan = l === 'zh'
      ? [
        { source: 'bilibili', weight: 7, fn: srcBilibili },
        { source: 'wikipedia', weight: 3, fn: srcWikipedia },
      ]
      : [
        { source: 'youtube', weight: techy ? 3 : 5, fn: async (c) => (await srcYoutube(c)).filter(old(4)) },
        ...(techy || n === 'general' ? [{ source: 'hackernews', weight: techy ? 3 : 1, fn: () => srcHackerNews({ week: true }) }] : []),
        ...(techy && DEVTO_TAG[n] !== undefined ? [{ source: 'devto', weight: 2, fn: srcDevto }] : []),
        { source: 'bluesky', weight: techy ? 1 : 2, fn: srcBlueskyHot },
        { source: 'mastodon', weight: 1, fn: srcMastodonStatuses },
        { source: 'wikipedia', weight: techy ? 1 : 2, fn: srcWikipedia },
      ];
    const { buckets, errors } = await gather(plan, { niche: n, lang: l });
    const totalWeight = buckets.reduce((s, b) => s + b.weight, 0) || 1;
    const perSource = buckets.map((b) => {
      let pairs;
      if (b.source === 'youtube') { // only compare videos of the same channel and the same type
        const groups = new Map();
        for (const it of b.items) groups.set(it.group, [...(groups.get(it.group) || []), it]);
        pairs = shuffle([...groups.values()].flatMap((g) => pairUp(g)));
      } else {
        // topic names are short by nature; social posts need enough text to actually be the hook
        pairs = pairUp(b.items, { minLen: b.source === 'wikipedia' ? 4 : b.source === 'bluesky' || b.source === 'mastodon' ? 40 : 12 });
      }
      return { ...b, pairs, quota: Math.max(1, Math.round((want * b.weight) / totalWeight)) };
    });
    const picked = [];
    for (const s of perSource) picked.push(...s.pairs.splice(0, s.quota));
    for (let guard = 0; picked.length < want && guard < 60; guard++) { // top up from whoever still has pairs
      const s = perSource[guard % perSource.length];
      if (s?.pairs.length) picked.push(s.pairs.shift());
      else if (perSource.every((p) => !p.pairs.length)) break;
    }
    const seen = new Set();
    const pairs = shuffle(picked).map(toPair).filter((p) => !seen.has(p.id) && seen.add(p.id)).slice(0, want);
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
      return res.ok ? { ok: true, q: query, platform, suggestions: res.suggestions.slice(0, 10) } : res;
    }
    const hl = langOf(lang) === 'zh' ? 'zh-CN' : 'en';
    const ds = platform === 'youtube' ? '&ds=yt' : '';
    const res = await getJson(`https://suggestqueries.google.com/complete/search?client=firefox${ds}&hl=${hl}&q=${encodeURIComponent(query)}`, { ttl: TTL.trend });
    if (!res.ok || !Array.isArray(res.data?.[1])) return failHttp(res, 'Search suggestions');
    return {
      ok: true, q: query, platform: platform === 'youtube' ? 'youtube' : 'google',
      suggestions: res.data[1].map((s) => cleanText(s)).filter((s) => s && safe(s)).slice(0, 10),
    };
  } catch (e) {
    return fail(`Suggestions are unavailable right now (${e?.message || e}).`);
  }
}
