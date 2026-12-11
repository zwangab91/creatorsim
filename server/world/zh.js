// Mainland-China hot boards that answer an honest, unauthenticated request (checked 2026-12-11).
// Topic names only — these boards expose a "heat" number, never per-post stats — plus two article rankings that do
// carry public numbers (Juejin, sspai). Everything is filtered by safety.js before it reaches the game.
//
// Tried and skipped because the site refuses an honest client (we do not work around refusals):
//   Weibo hot search (403 / visitor wall), Zhihu web hot list + billboard (401 / 403), Douyin web hot list (empty body),
//   36kr (502), Bilibili typed search (412).
import { getJson, TTL, failHttp } from './http.js';
import { cleanText, toIso } from './util.js';

const HOT = { ttl: TTL.trend, timeout: 7000, headers: { 'accept-language': 'zh-CN,zh;q=0.9,en;q=0.5' } };
const num = (v) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Math.round(Number(v)) : null);

/** 百度热搜 realtime board. */
export async function baiduHot() {
  const res = await getJson('https://top.baidu.com/api/board?platform=wise&tab=realtime', HOT);
  const cards = res.ok ? res.data?.data?.cards : null;
  if (!Array.isArray(cards)) return failHttp(res, 'Baidu');
  const rows = cards.flatMap((c) => (c.content || []).flatMap((x) => (Array.isArray(x.content) ? x.content : [x])));
  const items = rows.filter((x) => x && x.word && !x.isTop).map((x) => ({ // isTop = the pinned editorial slot, not a real trend
    title: cleanText(x.word), blurb: cleanText(x.desc || '', 200) || undefined,
    url: `https://www.baidu.com/s?wd=${encodeURIComponent(cleanText(x.word))}`, heat: num(x.hotScore),
  }));
  return items.length ? { ok: true, items } : failHttp(null, 'Baidu');
}

/** 知乎热榜 (the mobile API host; the web API wants a login). */
export async function zhihuHot() {
  const res = await getJson('https://api.zhihu.com/topstory/hot-list?limit=50', HOT);
  const rows = res.ok ? res.data?.data : null;
  if (!Array.isArray(rows)) return failHttp(res, 'Zhihu');
  const items = rows.filter((x) => x?.target?.title).map((x) => {
    const id = String(x.target.url || '').match(/questions?\/(\d+)/)?.[1];
    const heat = String(x.detail_text || '').match(/([\d.]+)\s*万/);
    return {
      title: cleanText(x.target.title), blurb: cleanText(x.target.excerpt || '', 160) || undefined,
      url: id ? `https://www.zhihu.com/question/${id}` : `https://www.zhihu.com/search?q=${encodeURIComponent(cleanText(x.target.title))}`,
      heat: heat ? Math.round(parseFloat(heat[1]) * 1e4) : null, answers: num(x.target.answer_count),
    };
  });
  return items.length ? { ok: true, items } : failHttp(null, 'Zhihu');
}

/** 抖音热点榜 (words + heat). */
export async function douyinHot() {
  const res = await getJson('https://www.iesdouyin.com/web/api/v2/hotsearch/billboard/word/', HOT);
  const rows = res.ok ? res.data?.word_list : null;
  if (!Array.isArray(rows)) return failHttp(res, 'Douyin');
  const items = rows.filter((x) => x?.word).map((x) => ({
    title: cleanText(x.word), url: `https://www.douyin.com/search/${encodeURIComponent(cleanText(x.word))}`, heat: num(x.hot_value),
  }));
  return items.length ? { ok: true, items } : failHttp(null, 'Douyin');
}

/** 今日头条热榜 — each topic carries interest categories (finance, technology, education, health, sports, entertainment…). */
export async function toutiaoHot() {
  const res = await getJson('https://www.toutiao.com/hot-event/hot-board/?origin=toutiao_pc', { ...HOT, maxBytes: 1_500_000 });
  const rows = res.ok ? res.data?.data : null;
  if (!Array.isArray(rows)) return failHttp(res, 'Toutiao');
  const items = rows.filter((x) => x?.Title).map((x) => ({
    title: cleanText(x.Title),
    url: x.ClusterIdStr || x.ClusterId ? `https://www.toutiao.com/trending/${x.ClusterIdStr || String(x.Url || '').match(/trending\/(\d+)/)?.[1] || x.ClusterId}/` : `https://so.toutiao.com/search?keyword=${encodeURIComponent(cleanText(x.Title))}`,
    heat: num(x.HotValue), categories: Array.isArray(x.InterestCategory) ? x.InterestCategory.map(String) : [],
  }));
  return items.length ? { ok: true, items } : failHttp(null, 'Toutiao');
}

/** 掘金热榜 — developer articles with public view / like counts. */
export async function juejinHot() {
  const res = await getJson('https://api.juejin.cn/content_api/v1/content/article_rank?category_id=1&type=hot', { ...HOT, ttl: TTL.hot, maxBytes: 1_500_000 });
  const rows = res.ok ? res.data?.data : null;
  if (!Array.isArray(rows)) return failHttp(res, 'Juejin');
  const items = rows.filter((x) => x?.content?.title && x.content.content_id).map((x) => ({
    title: cleanText(x.content.title), url: `https://juejin.cn/post/${x.content.content_id}`, author: cleanText(x.author?.name || '', 60) || undefined,
    views: num(x.content_counter?.view), likes: num(x.content_counter?.like), comments: num(x.content_counter?.comment_count),
  }));
  return items.length ? { ok: true, items } : failHttp(null, 'Juejin');
}

/** 少数派 热门文章 — long-form on tech, tools and everyday life, with public like / comment counts and dates. */
export async function sspaiHot() {
  const res = await getJson(`https://sspai.com/api/v1/article/tag/page/get?limit=40&offset=0&tag=${encodeURIComponent('热门文章')}`, { ...HOT, ttl: TTL.hot, maxBytes: 1_500_000 });
  const rows = res.ok ? res.data?.data : null;
  if (!Array.isArray(rows)) return failHttp(res, 'sspai');
  const items = rows.filter((x) => x?.title && x.id).map((x) => ({
    title: cleanText(x.title), blurb: cleanText(String(x.summary || '').replace(/^>.*$/gm, ''), 160) || undefined,
    url: `https://sspai.com/post/${x.id}`, author: cleanText(x.author?.nickname || '', 60) || undefined,
    likes: num(x.like_count), comments: num(x.comment_count), publishedAt: toIso(x.released_time),
  }));
  return items.length ? { ok: true, items } : failHttp(null, 'sspai');
}
