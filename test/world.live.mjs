// Live smoke test for server/world — talks to the REAL internet. Run: `node test/world.live.mjs`
// (if your network needs an HTTPS proxy: `NODE_USE_ENV_PROXY=1 node test/world.live.mjs`, Node >= 22.21).
// PASS = real data came back · PARTIAL = live but some numbers are not public (by design) ·
// MANUAL = platform is closed, manual entry expected · RETRY = the site rate-limited us just now (transient) ·
// FAIL = something that should work did not.
import * as world from '../server/world/index.js';

const rows = [];
const clip = (s, n = 74) => { const t = String(s ?? '').replace(/\s+/g, ' '); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };
const statStr = (s = {}) => Object.entries(s).map(([k, v]) => `${k}=${v}`).join(' ') || 'no public stats';

async function check(name, fn, judge) {
  const t0 = Date.now();
  let res;
  try { res = await fn(); } catch (e) { res = { ok: false, error: `THREW ${e?.stack || e}`, threw: true }; }
  let [status, info] = res?.threw ? ['FAIL', res.error] : judge(res);
  rows.push({ status, name, info: clip(info), ms: Date.now() - t0 });
  return res;
}

const post = (wantStats) => (r) => {
  if (!r.ok) return [r.retryable ? 'RETRY' : r.manualOnly ? 'MANUAL' : 'FAIL', r.error];
  const has = wantStats.every((k) => typeof r.stats?.[k] === 'number');
  const info = `"${clip(r.title, 28)}" @${r.author?.handle || '?'} ${r.publishedAt?.slice(0, 10) || 'no-date'} ${statStr(r.stats)} [${r.source}]`;
  return [has && r.title && r.verifiedLive ? (wantStats.length ? 'PASS' : 'PARTIAL') : 'FAIL', info];
};
const profile = (wantFollowers) => (r) => {
  if (!r.ok) return [r.retryable ? 'RETRY' : r.manualOnly ? 'MANUAL' : 'FAIL', r.error];
  const info = `${r.name} (@${r.handle}) followers=${r.followers ?? 'manual'} posts=${r.posts ?? '?'} id=${r.externalId ?? '-'} [${r.source}]`;
  if (wantFollowers) return [typeof r.followers === 'number' ? 'PASS' : 'FAIL', info];
  return [r.name ? 'PARTIAL' : 'FAIL', info];
};
const recent = (wantStat) => (r) => {
  if (!r.ok) return [r.retryable ? 'RETRY' : r.manualOnly ? 'MANUAL' : 'FAIL', r.error];
  const f = r.items[0];
  const info = `${r.items.length} posts; latest "${clip(f?.title, 26)}" ${f?.publishedAt?.slice(0, 10)} ${statStr(f?.stats)}`;
  if (!r.items.length) return ['FAIL', 'no items'];
  return [wantStat ? (typeof f.stats?.[wantStat] === 'number' ? 'PASS' : 'FAIL') : 'PARTIAL', info];
};
const manual = (r) => (r.ok ? ['FAIL', 'expected manualOnly but got data?!'] : r.manualOnly ? ['MANUAL', `${r.error}${r.publishedAt ? ` (id→${r.publishedAt.slice(0, 10)})` : ''}`] : ['FAIL', r.error]);
const list = (min, describe) => (r) => {
  if (!r.ok) return ['FAIL', `${r.error} ${JSON.stringify(r.errors || [])}`];
  const arr = r.items || r.pairs || r.suggestions;
  const errs = (r.errors || []).length ? ` · source errors: ${r.errors.map((e) => e.source).join(',')}` : '';
  return [arr.length >= min && !(r.errors || []).length ? 'PASS' : arr.length ? 'PARTIAL' : 'FAIL', `${arr.length} · ${describe(arr)}${errs}`];
};
const sources = (arr) => Object.entries(arr.reduce((m, x) => ({ ...m, [x.source]: (m[x.source] || 0) + 1 }), {})).map(([k, v]) => `${k}:${v}`).join(' ');

// ---- YouTube
await check('youtube  fetchPost (video)', () => world.fetchPost('https://www.youtube.com/watch?v=dQw4w9WgXcQ'), post(['views', 'likes']));
await check('youtube  fetchPost (youtu.be)', () => world.fetchPost('https://youtu.be/jNQXAC9IVRw'), post(['views']));
const ytProf = await check('youtube  fetchProfile @mkbhd', () => world.fetchProfile('youtube', '@mkbhd'), profile(true));
const ytRecent = await check('youtube  fetchRecentPosts', () => world.fetchRecentPosts('youtube', ytProf.ok ? ytProf : '@mkbhd', 15), recent('views'));
if (ytRecent.ok && ytRecent.items[0]) await check('youtube  fetchPost (latest upload)', () => world.fetchPost(ytRecent.items[0].url), post(['views']));
await check('youtube  fetchPost (bad id)', () => world.fetchPost('https://www.youtube.com/watch?v=aaaaaaaaaaa'), (r) => (r.ok ? ['FAIL', 'accepted a fake video'] : ['PASS', `rejected: ${r.error}`]));

// ---- Bluesky
await check('bluesky  fetchProfile bsky.app', () => world.fetchProfile('bluesky', 'bsky.app'), profile(true));
const bsRecent = await check('bluesky  fetchRecentPosts', () => world.fetchRecentPosts('bluesky', 'bsky.app', 10), recent('likes'));
await check('bluesky  fetchPost', () => world.fetchPost(bsRecent.ok && bsRecent.items[0] ? bsRecent.items[0].url : 'https://bsky.app/profile/bsky.app/post/3n4dna47nzk2g'), post(['likes', 'comments', 'shares']));

// ---- Bilibili
await check('bilibili fetchProfile UID 2', () => world.fetchProfile('bilibili', 'https://space.bilibili.com/2'), profile(true));
const hitsZh = await world.getHits({ lang: 'zh', limit: 5 });
const biliUrl = hitsZh.ok ? hitsZh.items.find((x) => x.source === 'bilibili')?.url : null;
await check('bilibili fetchPost (popular video)', () => world.fetchPost(biliUrl || 'https://www.bilibili.com/video/BV1EVC7zzEFw'), post(['views', 'likes']));
// no public "videos of a user" list: recent uploads come from public search when it returns them, otherwise manual entry
await check('bilibili fetchRecentPosts (via search, or manual)', () => world.fetchRecentPosts('bilibili', 'https://space.bilibili.com/546195', 8),
  (r) => (r.ok ? recent('views')(r) : r.manualOnly ? [r.retryable ? 'RETRY' : 'MANUAL', r.error] : ['FAIL', r.error]));
await check('bilibili fetchProfile (video link → uploader)', () => world.fetchProfile('bilibili', biliUrl || 'https://www.bilibili.com/video/BV1EVC7zzEFw'), profile(true));
await check('bilibili fetchProfile (UP主 name)', () => world.fetchProfile('bilibili', '老番茄'), profile(true));
await check('bilibili fetchProfile (unknown name → ask for a link)', () => world.fetchProfile('bilibili', '这个名字肯定不存在zzqq9981'),
  (r) => (!r.ok && r.needsManual && /space\.bilibili\.com|video link/.test(r.error) ? ['PASS', r.error] : r.retryable ? ['RETRY', r.error] : ['FAIL', JSON.stringify(r).slice(0, 120)]));

// ---- X / TikTok (oEmbed)
await check('x        fetchPost', () => world.fetchPost('https://x.com/jack/status/20'), post([]));
await check('x        fetchPost (twitter.com, snowflake id)', () => world.fetchPost('https://twitter.com/BarackObama/status/896523232098078720'), post([]));
await check('x        fetchProfile', () => world.fetchProfile('x', '@jack'), manual);
await check('tiktok   fetchPost', () => world.fetchPost('https://www.tiktok.com/@scout2015/video/6718335390845095173'), post([]));
await check('tiktok   fetchProfile', () => world.fetchProfile('tiktok', '@scout2015'), manual);

// ---- Substack / Medium
await check('substack fetchProfile', () => world.fetchProfile('substack', 'simonw.substack.com'), profile(false));
const ssRecent = await check('substack fetchRecentPosts', () => world.fetchRecentPosts('substack', 'simonw', 10), recent('likes'));
if (ssRecent.ok && ssRecent.items[0]) await check('substack fetchPost', () => world.fetchPost(ssRecent.items[0].url), post(['likes', 'comments']));
const lenny = await check('substack fetchRecentPosts (custom domain)', () => world.fetchRecentPosts('substack', 'www.lennysnewsletter.com', 5), recent('likes'));
if (lenny.ok && lenny.items[0]) await check('substack fetchPost (custom domain + hint)', () => world.fetchPost(lenny.items[0].url, 'substack'), post(['likes']));
await check('medium   fetchProfile @ev', () => world.fetchProfile('medium', '@ev'), profile(false));
const mdRecent = await check('medium   fetchRecentPosts', () => world.fetchRecentPosts('medium', '@ev', 10), recent(null));
if (mdRecent.ok && mdRecent.items[0]) await check('medium   fetchPost (via author feed)', () => world.fetchPost(mdRecent.items[0].url), post([]));

// ---- Closed platforms
await check('threads  fetchPost', () => world.fetchPost('https://www.threads.net/@zuck/post/CuVnRAwrYq8'), manual);
await check('threads  fetchProfile', () => world.fetchProfile('threads', '@zuck'), manual);
await check('instagram fetchPost', () => world.fetchPost('https://www.instagram.com/p/CuE2WNQs6vH/'), manual);
await check('instagram fetchProfile', () => world.fetchProfile('instagram', 'instagram'), manual);
await check('rednote  fetchPost', () => world.fetchPost('https://www.xiaohongshu.com/explore/64a1b2c3000000001203abcd'), manual);
await check('rednote  fetchProfile', () => world.fetchProfile('rednote', '5ff0e6410000000001008400'), manual);

// ---- Radar
const top = (arr) => `${sources(arr)} · e.g. "${clip(arr[0]?.title, 30)}"`;
await check('getTrends general/en', () => world.getTrends({ niche: 'general', lang: 'en', limit: 40 }), list(25, top));
await check('getTrends tech/en', () => world.getTrends({ niche: 'tech', lang: 'en', limit: 40 }), list(25, top));
await check('getTrends food/zh', () => world.getTrends({ niche: 'food', lang: 'zh', limit: 30 }), list(15, top));
await check('getHits fitness/en', () => world.getHits({ niche: 'fitness', lang: 'en', limit: 30 }), list(15, top));
await check('getHits ai/en', () => world.getHits({ niche: 'ai', lang: 'en', limit: 30 }), list(15, top));
await check('getHits gaming/zh', () => world.getHits({ niche: 'gaming', lang: 'zh', limit: 20 }), list(10, top));
const pairInfo = (arr) => `${sources(arr)} · ratios ${arr.slice(0, 4).map((p) => (Math.max(p.a.value, p.b.value) / Math.min(p.a.value, p.b.value)).toFixed(1)).join('/')}`;
const pairRules = (min) => (r) => {
  const [status, info] = list(min, pairInfo)(r);
  if (!r.ok) return [status, info];
  const bad = r.pairs.filter((p) => { const q = Math.max(p.a.value, p.b.value) / Math.min(p.a.value, p.b.value); return q < 1.4 || q > 30 || !p.a.text || !p.b.text || p.a.url === p.b.url; });
  return bad.length ? ['FAIL', `${bad.length} pairs break the rules`] : [status, info];
};
await check('getGutPairs general/en', () => world.getGutPairs({ niche: 'general', lang: 'en', count: 10 }), pairRules(10));
await check('getGutPairs science/en', () => world.getGutPairs({ niche: 'science', lang: 'en', count: 10 }), pairRules(10));
await check('getGutPairs beauty/en', () => world.getGutPairs({ niche: 'beauty', lang: 'en', count: 10 }), pairRules(10));
await check('getGutPairs lifestyle/zh', () => world.getGutPairs({ niche: 'lifestyle', lang: 'zh', count: 10 }), pairRules(10));

// ---- Radar rules: niche first, general marked, no trivia pairs, Chinese stays on mainland sources, long-form present
const OFF_ZH = ['wikipedia', 'google_trends', 'hackernews', 'devto', 'mastodon', 'bluesky', 'youtube', 'substack', 'medium'];
const TRIVIA = ['wikipedia', 'google_trends'];
const rule = (fn) => (r) => { if (!r.ok) return ['FAIL', r.error]; const why = fn(r); return why ? ['FAIL', why] : ['PASS', `${(r.items || r.pairs).length} · ${sources(r.items || r.pairs)}`]; };
const nicheFirst = (r) => { const i = r.items.findIndex((x) => x.general); return i >= 0 && r.items.slice(i).some((x) => !x.general) ? 'a niche item comes after a general one' : r.items.some((x) => typeof x.general !== 'boolean') ? 'general flag missing' : r.items[0].general ? 'starts with a general item' : ''; };
await check('rule: trends niche-first (writing/en)', () => world.getTrends({ niche: 'writing', lang: 'en', limit: 40 }), rule((r) => nicheFirst(r) || (r.items.some((x) => !x.general && TRIVIA.includes(x.source)) ? 'trivia counted as niche' : '')));
await check('rule: trends zh = mainland sources only', () => world.getTrends({ niche: 'beauty', lang: 'zh', limit: 40 }), rule((r) => nicheFirst(r) || (r.items.some((x) => OFF_ZH.includes(x.source)) ? 'non-mainland source in zh trends' : '')));
await check('rule: hits zh = mainland sources only', () => world.getHits({ niche: 'lifestyle', lang: 'zh', limit: 60 }), rule((r) => (r.items.some((x) => OFF_ZH.includes(x.source)) ? 'non-mainland source in zh hits' : r.items.length < 25 ? `only ${r.items.length} hits` : '')));
const hitRules = (r) => {
  const per = new Map(); for (const x of r.items) per.set(x.author, (per.get(x.author) || 0) + 1);
  if ([...per.values()].some((n) => n > 3)) return 'more than 3 hits by one author';
  if (r.items.some((x) => world.isGrim(x.title) || world.isJunkTitle(x.title))) return 'a grim or junk title got through';
  if (r.items.some((x) => !(x.metricValue > 0) || x.general)) return 'a hit without a real number / an off-niche hit';
  return r.items.length < 25 ? `only ${r.items.length} hits` : '';
};
await check('rule: hits science/en (long-form share, 3 per author)', () => world.getHits({ niche: 'science', lang: 'en', limit: 60 }), rule((r) => hitRules(r) || (r.items.filter((x) => x.source === 'substack' && x.kind === 'article').length < 8 ? 'too little long-form' : r.items.some((x) => TRIVIA.includes(x.source)) ? 'trivia in hits' : '')));
await check('rule: hits gaming/en has no Hacker News / DEV', () => world.getHits({ niche: 'gaming', lang: 'en', limit: 60 }), rule((r) => hitRules(r) || (r.items.some((x) => ['hackernews', 'devto', ...TRIVIA].includes(x.source)) ? 'tech-crowd source in a non-tech niche' : '')));
const pairShape = (r) => {
  if (r.pairs.some((p) => TRIVIA.includes(p.source))) return 'trivia pair';
  if (r.pairs.some((p) => typeof p.sameAuthor !== 'boolean' || !p.context || !p.question)) return 'sameAuthor / context / question missing';
  if (r.pairs.some((p) => p.kind !== 'post' && (!p.a.publishedAt || !p.b.publishedAt || typeof p.a.ageDays !== 'number'))) return 'publishedAt / ageDays missing';
  if (r.pairs.some((p) => world.isGrim(p.a.text) || world.isGrim(p.b.text))) return 'grim pair';
  return '';
};
await check('rule: pairs writing/en (same author, long-form)', () => world.getGutPairs({ niche: 'writing', lang: 'en', count: 14 }), rule((r) => pairShape(r) || (r.pairs.filter((p) => p.sameAuthor).length < 10 ? 'too few same-author pairs' : r.pairs.filter((p) => p.source === 'substack').length < 4 ? 'too little long-form' : '')));
await check('rule: pairs beauty/zh (Bilibili only)', () => world.getGutPairs({ niche: 'beauty', lang: 'zh', count: 14 }), rule((r) => pairShape(r) || (r.pairs.some((p) => p.source !== 'bilibili') ? 'non-Bilibili pair for beauty/zh' : '')));
const sug = (arr) => arr.slice(0, 4).join(' | ');
await check('suggest youtube', () => world.suggest({ q: 'how to edit', platform: 'youtube' }), list(5, sug));
await check('suggest google', () => world.suggest({ q: 'meal prep', platform: 'google' }), list(5, sug));
await check('suggest bilibili', () => world.suggest({ q: '健身', platform: 'bilibili', lang: 'zh' }), list(5, sug));

// ---- Report
const w = Math.max(...rows.map((r) => r.name.length));
console.log(`\n${'STATUS'.padEnd(8)}${'CALL'.padEnd(w + 2)}${'MS'.padStart(6)}  RESULT`);
for (const r of rows) console.log(`${r.status.padEnd(8)}${r.name.padEnd(w + 2)}${String(r.ms).padStart(6)}  ${r.info}`);
const count = (s) => rows.filter((r) => r.status === s).length;
console.log(`\n${count('PASS')} PASS · ${count('PARTIAL')} PARTIAL · ${count('MANUAL')} MANUAL (closed platforms, by design) · ${count('RETRY')} RETRY (rate-limited just now) · ${count('FAIL')} FAIL`);
process.exit(count('FAIL') ? 1 : 0);
