// Bilibili — public JSON endpoints that answer an honest client (user card, relation stat, popular, category ranking,
// hot search words, search suggest, the unsigned "search all" endpoint) plus the SEO metadata on public video pages.
// The video "view" API, the typed search API and the per-user video list reject unsigned automated clients
// (HTTP 412 / WBI signing / risk code -352); we respect that instead of working around it.
import { getJson, getText, TTL, failHttp } from './http.js';
import { parseUrl } from './urls.js';
import { cleanText, decodeEntities, fail, metaContent, pickStats, toIso } from './util.js';

const API = 'https://api.bilibili.com';
const PASTE_HINT = 'paste any video link from this UP主 or their space URL (space.bilibili.com/UID)';

/** Bilibili answers HTTP 200 with a risk-control code when it does not want an automated read. Treat it like a 412. */
const REFUSED = new Set([-352, -412, -401, -403, -799, -509]);
function apiFail(res, what = 'Bilibili') {
  if (res.ok && REFUSED.has(res.data?.code)) return { ok: false, error: `${what} is rate-limiting or blocking automated reads right now`, retryable: true };
  return failHttp(res.ok ? { status: 200, error: res.data?.message || 'unexpected response' } : res, what);
}

/** What did the player paste? A UID, a space link, a video link / BV id (also inside Bilibili's share text), or a name. */
export function biliClassify(input) {
  if (input && typeof input === 'object') input = input.externalId || input.handle || input.url || input.name || '';
  let s = String(input ?? '').trim();
  if (!s) return { kind: 'none' };
  const inText = s.match(/https?:\/\/[^\s，。！]+/i); // share text: "【title】 https://b23.tv/xxxx"
  if (inText) s = inText[0];
  const uid = s.match(/^(?:uid|mid)?[\s:：#]*(\d{1,20})$/i);
  if (uid) return { kind: 'mid', mid: uid[1] };
  const bv = s.match(/^BV[0-9A-Za-z]{10}$/) || s.match(/^av\d+$/i);
  if (bv) return { kind: 'video', parsed: parseUrl(`https://www.bilibili.com/video/${bv[0]}`) };
  if (/^https?:\/\//i.test(s) || /^(?:[\w-]+\.)*(?:bilibili\.com|b23\.tv|bili2233\.cn)(?:\/|$)/i.test(s)) {
    const p = parseUrl(s);
    if (p && p.platform === 'bilibili') return p.kind === 'profile' ? { kind: 'mid', mid: p.handle } : { kind: 'video', parsed: p };
    return { kind: 'bad-url' };
  }
  return { kind: 'name', name: s.replace(/^@+/, '') };
}

/** Pick the UP主 a typed name refers to from public search results; null when it is not an unambiguous match. */
export function biliPickUser(name, users = [], videos = []) {
  const norm = (x) => String(x ?? '').trim().toLowerCase().replace(/\s+/g, '');
  const want = norm(name);
  if (!want) return null;
  const exact = users.filter((u) => norm(u.name) === want);
  if (exact.length) return exact.sort((a, b) => (b.followers || 0) - (a.followers || 0))[0];
  const close = users.filter((u) => norm(u.name).startsWith(want) || want.startsWith(norm(u.name)));
  if (close.length === 1 && users.length === 1) return close[0];
  const byVideo = videos.filter((v) => norm(v.author) === want && v.mid);
  if (byVideo.length >= 2 && new Set(byVideo.map((v) => v.mid)).size === 1) return { mid: byVideo[0].mid, name: byVideo[0].author };
  return null;
}

async function resolveUser(input) {
  const c = biliClassify(input);
  if (c.kind === 'mid') return { ok: true, mid: c.mid };
  if (c.kind === 'video') {
    const post = await biliPost(c.parsed);
    if (post.ok && post.author?.handle) return { ok: true, mid: post.author.handle, name: post.author.name };
    return fail(`Could not read the uploader from that Bilibili video${post.error ? ` (${post.error})` : ''} — ${PASTE_HINT}.`, { needsManual: true, ...(post.retryable ? { retryable: true } : {}) });
  }
  if (c.kind === 'name') {
    const res = await biliSearch(c.name);
    if (!res.ok) return fail(`Bilibili's public name search is not answering right now — ${PASTE_HINT}.`, { needsManual: true, retryable: true });
    const hit = biliPickUser(c.name, res.users, res.videos);
    if (hit) return { ok: true, mid: String(hit.mid), name: hit.name, followers: hit.followers, posts: hit.videos };
    return fail(`Could not match "${cleanText(c.name, 40)}" to one Bilibili UP主 — ${PASTE_HINT}.`, {
      needsManual: true,
      ...(res.users.length ? { suggestions: res.users.slice(0, 5).map((u) => ({ name: u.name, handle: String(u.mid), followers: u.followers, url: `https://space.bilibili.com/${u.mid}` })) } : {}),
    });
  }
  return fail(`Enter a Bilibili UP主: a UID, a space link, a video link, or the exact name. If the name is not found, ${PASTE_HINT}.`, { needsManual: true });
}

/**
 * Accepts a numeric UID, a space.bilibili.com/<mid> link, any video link / BV id of the UP主 (the uploader is read from
 * the video's public page) or the UP主's exact name (resolved through Bilibili's public, unsigned search).
 */
export async function biliProfile(input) {
  const who = await resolveUser(input);
  if (!who.ok) return who;
  const mid = who.mid;
  const url = `https://space.bilibili.com/${mid}`;
  const card = await getJson(`${API}/x/web-interface/card?mid=${mid}`);
  if (card.ok && card.data?.code === 0 && card.data.data?.card) {
    const d = card.data.data;
    return {
      ok: true, platform: 'bilibili', handle: mid, name: d.card.name || who.name || mid, url,
      bio: cleanText(d.card.sign, 300) || undefined,
      followers: d.follower ?? d.card.fans ?? undefined, posts: d.archive_count ?? undefined,
      externalId: mid, source: 'api',
    };
  }
  if (card.ok && card.data?.code === -404) return fail(`Bilibili has no user with UID ${mid}.`);
  if (card.status === 0 && !who.name) return failHttp(card, 'Bilibili');
  const stat = await getJson(`${API}/x/relation/stat?vmid=${mid}`);
  if (stat.ok && stat.data?.code === 0) {
    return { ok: true, platform: 'bilibili', handle: mid, name: who.name || mid, url, followers: stat.data.data?.follower ?? who.followers ?? undefined, externalId: mid, source: 'api' };
  }
  if (who.name) { // resolved through search / a video page: we still know who it is, and maybe the follower count search showed
    return {
      ok: true, platform: 'bilibili', handle: mid, name: who.name, url, externalId: mid, source: 'search',
      ...(typeof who.followers === 'number' ? { followers: who.followers } : { needsManual: ['followers'] }),
      ...(typeof who.posts === 'number' ? { posts: who.posts } : {}),
    };
  }
  return { ...apiFail(card.ok ? stat : card), manualOnly: true };
}

function parseVideoPage(html) {
  const stat = (html.match(/"stat":(\{[^{}]*"view":\d+[^{}]*\})/) || [])[1];
  let s = null;
  try { s = stat ? JSON.parse(stat) : null; } catch { s = null; }
  const desc = metaContent(html, 'description');
  const fromDesc = (label) => { const m = desc.match(new RegExp(`${label}\\s*(\\d+)`)); return m ? Number(m[1]) : undefined; };
  const owner = html.match(/"owner":\{"mid":(\d+),"name":"((?:[^"\\]|\\.)*)"/);
  const title = (metaContent(html, 'og:title') || (html.match(/<title[^>]*>([^<]*)/) || [])[1] || '').replace(/_哔哩哔哩_bilibili\s*$/, '');
  let ownerName = metaContent(html, 'author');
  if (!ownerName && owner) { try { ownerName = JSON.parse(`"${owner[2]}"`); } catch { ownerName = owner[2]; } }
  return {
    title: cleanText(title),
    ownerMid: owner ? owner[1] : '',
    ownerName: cleanText(ownerName),
    publishedAt: toIso(Number((html.match(/"pubdate":(\d+)/) || [])[1]) || metaContent(html, 'uploadDate') || undefined),
    stats: pickStats({
      views: s?.view ?? fromDesc('视频播放量'),
      likes: s?.like ?? fromDesc('点赞数'),
      comments: s?.reply,
      shares: s?.share ?? fromDesc('转发人数'),
    }),
  };
}

export async function biliPost(parsed) {
  let p = parsed;
  if (p.short) { // b23.tv short link → follow the redirect to the real video URL
    const hop = await getText(p.url, { maxBytes: 300_000 });
    if (!hop.ok && hop.status === 0) return failHttp(hop, 'Bilibili');
    const real = hop.url && parseUrl(hop.url);
    if (!real || real.platform !== 'bilibili' || real.short) return fail('Could not resolve that b23.tv short link — paste the full bilibili.com/video/BV… link instead.');
    p = real;
  }
  if (p.variant && p.variant !== 'video') {
    return fail('Only Bilibili videos (BV links) can be read automatically — log stats for this post manually.', { manualOnly: true, platform: 'bilibili', id: p.id, url: p.url });
  }
  const res = await getText(`https://www.bilibili.com/video/${p.id}/`, { maxBytes: 600_000 });
  if (!res.ok) return failHttp(res, 'Bilibili', { manualOnly: true, platform: 'bilibili', id: p.id, url: p.url });
  const v = parseVideoPage(res.text);
  if (!v.title || /视频去哪了/.test(v.title) || v.stats.views == null) {
    return fail('Bilibili says this video is unavailable (deleted, private, still in review, or region-locked).', { platform: 'bilibili', id: p.id, url: p.url });
  }
  return {
    ok: true, platform: 'bilibili', id: p.id, url: p.url, title: v.title,
    author: { handle: v.ownerMid, name: v.ownerName, url: v.ownerMid ? `https://space.bilibili.com/${v.ownerMid}` : '', ...(v.ownerMid ? { externalId: v.ownerMid } : {}) },
    ...(v.publishedAt ? { publishedAt: v.publishedAt } : {}),
    stats: v.stats, source: 'scrape', verifiedLive: true,
  };
}

/**
 * Bilibili has no public, unsigned "videos of this user" list. Best effort: the public search for the UP主's name
 * usually returns their recent uploads — we keep only videos whose uploader id matches. Otherwise: manual.
 */
export async function biliRecentPosts(input, limit = 15) {
  const manual = (why, extra = {}) => fail(`${why} — add each video by pasting its link.`, { manualOnly: true, ...extra });
  let mid = '';
  let name = '';
  if (input && typeof input === 'object') { mid = String(input.externalId || input.handle || ''); name = input.name || ''; }
  if (!/^\d+$/.test(mid) || !name || name === mid) {
    const prof = await biliProfile(input && typeof input === 'object' ? (mid || input.url || name) : input);
    if (!prof.ok) return manual('Bilibili does not offer a public, unsigned list of a user\'s videos');
    mid = prof.handle; name = prof.name;
  }
  if (!name || name === mid) return manual('Bilibili does not offer a public, unsigned list of a user\'s videos');
  const res = await biliSearch(name);
  if (!res.ok) return manual('Bilibili\'s public search is not answering right now', { retryable: true });
  const mine = res.videos.filter((v) => v.mid === mid && v.publishedAt)
    .sort((a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt)).slice(0, limit);
  if (!mine.length) return manual('Bilibili\'s public search did not return this UP主\'s videos');
  return { ok: true, source: 'search', partial: true, items: mine.map(({ id, url, title, publishedAt, stats }) => ({ id, url, title, publishedAt, stats })) };
}

function mapVideo(v) {
  return {
    id: v.bvid,
    url: `https://www.bilibili.com/video/${v.bvid}`,
    title: cleanText(v.title),
    author: v.owner?.name || '',
    mid: v.owner?.mid ? String(v.owner.mid) : '',
    publishedAt: toIso(v.pubdate),
    category: v.tnamev2 || v.tname || '', // sub-category, e.g. 美妆 / 单人RPG游戏
    mainCategory: v.pid_name_v2 || '', // main category, e.g. 时尚美妆 / 游戏
    legacyCategory: v.tname || '',
    stats: pickStats({ views: v.stat?.view, likes: v.stat?.like, comments: v.stat?.reply, shares: v.stat?.share }),
  };
}

/** 综合热门 — currently popular videos (50 per page). */
export async function biliPopular(ps = 40, pn = 1) {
  const res = await getJson(`${API}/x/web-interface/popular?ps=${Math.min(50, ps)}&pn=${Math.max(1, pn)}`, { ttl: TTL.trend, maxBytes: 1_500_000 });
  if (!res.ok || res.data?.code !== 0) return apiFail(res);
  return { ok: true, items: (res.data.data?.list || []).filter((v) => v.bvid).map(mapVideo) };
}

/**
 * 排行榜 for a category id (0 = all). Use the current category ids (BILI_RANK_IDS in niches.js): the pre-2025 ids
 * (155, 160, 211…) still answer but serve a list frozen in spring 2025.
 */
export async function biliRanking(rid = 0) {
  const res = await getJson(`${API}/x/web-interface/ranking/v2?rid=${rid}&type=all`, { ttl: TTL.trend, maxBytes: 2_000_000 });
  if (!res.ok || res.data?.code !== 0) return apiFail(res);
  return { ok: true, items: (res.data.data?.list || []).filter((v) => v.bvid).map(mapVideo) };
}

/** bilibili热搜 — the hot search words shown in the search box. */
export async function biliHotwords() {
  const res = await getJson('https://s.search.bilibili.com/main/hotword', { ttl: TTL.trend });
  let list = res.ok && res.data?.code === 0 ? res.data.list : null;
  if (!Array.isArray(list) || !list.length) {
    const alt = await getJson(`${API}/x/web-interface/wbi/search/square?limit=30`, { ttl: TTL.trend });
    list = alt.ok && alt.data?.code === 0 ? alt.data.data?.trending?.list : null;
    if (!Array.isArray(list) || !list.length) return apiFail(alt.ok || !res.ok ? alt : res);
  }
  return {
    ok: true,
    items: list.map((w) => ({ keyword: cleanText(w.show_name || w.keyword), query: cleanText(w.keyword || w.show_name), heat: Number(w.heat_score) || null })).filter((w) => w.keyword),
  };
}

const stripEm = (s) => cleanText(decodeEntities(String(s ?? '').replace(/<[^>]+>/g, '')));

/**
 * Public, unsigned search (综合). Returns matching UP主 (when the keyword is a name) and up to 20 videos per page.
 * This is the only search endpoint that answers an honest client; the typed one (search/type) returns 412.
 */
export async function biliSearch(keyword, page = 1) {
  const q = cleanText(keyword, 60);
  if (!q) return fail('Nothing to search for.');
  const res = await getJson(`${API}/x/web-interface/search/all/v2?keyword=${encodeURIComponent(q)}${page > 1 ? `&page=${page}` : ''}`, { ttl: TTL.trend, maxBytes: 2_000_000 });
  if (!res.ok || res.data?.code !== 0) return apiFail(res, 'Bilibili search');
  const groups = res.data.data?.result || [];
  const of = (type) => (groups.find((g) => g.result_type === type)?.data || []);
  const users = of('bili_user').filter((u) => u.mid).map((u) => ({
    mid: String(u.mid), name: cleanText(u.uname), followers: Number.isFinite(u.fans) ? u.fans : undefined,
    videos: Number.isFinite(u.videos) ? u.videos : undefined, verified: cleanText(u.official_verify?.desc || '', 80) || undefined,
  }));
  const videos = of('video').filter((v) => v.type === 'video' && v.bvid && v.pubdate > 0).map((v) => ({
    id: v.bvid,
    url: `https://www.bilibili.com/video/${v.bvid}`,
    title: stripEm(v.title),
    author: cleanText(v.author),
    mid: v.mid ? String(v.mid) : '',
    publishedAt: toIso(v.pubdate),
    category: v.typename || '', mainCategory: '', legacyCategory: v.typename || '',
    tags: cleanText(v.tag, 200),
    stats: pickStats({ views: v.play, likes: v.like, comments: v.review }),
  }));
  return { ok: true, q, users, videos };
}

export async function biliSuggest(q) {
  const res = await getJson(`https://s.search.bilibili.com/main/suggest?term=${encodeURIComponent(q)}`, { ttl: TTL.trend });
  if (!res.ok) return failHttp(res, 'Bilibili');
  const tags = res.data?.result?.tag || [];
  return { ok: true, suggestions: tags.map((t) => cleanText(t.value || t.term)).filter(Boolean) };
}
