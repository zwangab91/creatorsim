// Bilibili — public JSON endpoints that answer an honest client (user card, relation stat, popular, ranking, search
// suggest) plus the SEO metadata on public video pages. The video "view" API and the per-user video list reject
// unsigned automated clients (HTTP 412 / WBI signing); we respect that instead of working around it.
import { getJson, getText, TTL, failHttp } from './http.js';
import { parseUrl, normalizeHandle } from './urls.js';
import { cleanText, fail, metaContent, pickStats, toIso } from './util.js';

const API = 'https://api.bilibili.com';

export async function biliProfile(input) {
  const mid = normalizeHandle('bilibili', input);
  if (!mid) return fail('Bilibili needs your numeric UID — it is the number in your space link (space.bilibili.com/UID).');
  const url = `https://space.bilibili.com/${mid}`;
  const card = await getJson(`${API}/x/web-interface/card?mid=${mid}`);
  if (card.ok && card.data?.code === 0 && card.data.data?.card) {
    const d = card.data.data;
    return {
      ok: true, platform: 'bilibili', handle: mid, name: d.card.name || mid, url,
      bio: cleanText(d.card.sign, 300) || undefined,
      followers: d.follower ?? d.card.fans ?? undefined, posts: d.archive_count ?? undefined,
      externalId: mid, source: 'api',
    };
  }
  if (card.ok && card.data?.code === -404) return fail(`Bilibili has no user with UID ${mid}.`);
  if (card.status === 0) return failHttp(card, 'Bilibili');
  const stat = await getJson(`${API}/x/relation/stat?vmid=${mid}`);
  if (stat.ok && stat.data?.code === 0) {
    return { ok: true, platform: 'bilibili', handle: mid, name: mid, url, followers: stat.data.data?.follower ?? undefined, externalId: mid, source: 'api' };
  }
  return failHttp(card.ok ? stat : card, 'Bilibili', { manualOnly: true });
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

export async function biliRecentPosts() {
  return fail('Bilibili does not offer a public, unsigned list of a user\'s videos — add each video by pasting its link.', { manualOnly: true });
}

function mapVideo(v) {
  return {
    id: v.bvid,
    url: `https://www.bilibili.com/video/${v.bvid}`,
    title: cleanText(v.title),
    author: v.owner?.name || '',
    publishedAt: toIso(v.pubdate),
    category: v.tname || '',
    stats: pickStats({ views: v.stat?.view, likes: v.stat?.like, comments: v.stat?.reply, shares: v.stat?.share }),
  };
}

/** 综合热门 — currently popular videos. */
export async function biliPopular(ps = 40) {
  const res = await getJson(`${API}/x/web-interface/popular?ps=${Math.min(50, ps)}&pn=1`, { ttl: TTL.trend });
  if (!res.ok || res.data?.code !== 0) return failHttp(res.ok ? { error: res.data?.message } : res, 'Bilibili');
  return { ok: true, items: (res.data.data?.list || []).filter((v) => v.bvid).map(mapVideo) };
}

/** 排行榜 for a category id (rid 0 = all). */
export async function biliRanking(rid = 0) {
  const res = await getJson(`${API}/x/web-interface/ranking/v2?rid=${rid}&type=all`, { ttl: TTL.trend, maxBytes: 1_500_000 });
  if (!res.ok || res.data?.code !== 0) return failHttp(res.ok ? { error: res.data?.message } : res, 'Bilibili');
  return { ok: true, items: (res.data.data?.list || []).filter((v) => v.bvid).map(mapVideo) };
}

export async function biliSuggest(q) {
  const res = await getJson(`https://s.search.bilibili.com/main/suggest?term=${encodeURIComponent(q)}`, { ttl: TTL.trend });
  if (!res.ok) return failHttp(res, 'Bilibili');
  const tags = res.data?.result?.tag || [];
  return { ok: true, suggestions: tags.map((t) => cleanText(t.value || t.term)).filter(Boolean) };
}
