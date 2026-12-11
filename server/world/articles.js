// Substack and Medium — RSS feeds plus Substack's public JSON (archive / post) which include reaction + comment counts.
// Neither platform publishes subscriber/follower counts to unauthenticated clients → followers are manual.
import { getJson, getText, failHttp } from './http.js';
import { normalizeHandle, substackOrigin } from './urls.js';
import { cleanText, fail, metaContent, pickStats, stripTags, toIso, xmlBlocks, xmlText } from './util.js';

const FEED_HEAD_BYTES = 60_000;
const SUBSTACK_PAGE = 25; // the archive API answers HTTP 400 to limit > 25

// ---------------- Substack ----------------

function substackStats(p) {
  const reactions = p.reaction_count ?? Object.values(p.reactions || {}).reduce((a, b) => a + (Number(b) || 0), 0);
  return pickStats({ likes: reactions, comments: p.comment_count, shares: p.restacks });
}

export async function substackProfile(input) {
  const handle = normalizeHandle('substack', input);
  if (!handle) return fail('Enter your Substack address (like yourname.substack.com).');
  const origin = substackOrigin(handle);
  const res = await getText(`${origin}/feed`, { maxBytes: FEED_HEAD_BYTES });
  if (!res.ok || !/<rss|<feed/i.test(res.text)) {
    return res.ok ? fail(`${origin} does not look like a Substack publication.`) : failHttp(res, 'Substack');
  }
  const head = res.text.split('<item>')[0];
  return {
    ok: true, platform: 'substack', handle, name: cleanText(xmlText(head, 'title')) || handle, url: origin,
    bio: cleanText(xmlText(head, 'description'), 300) || undefined,
    source: 'rss', needsManual: ['followers'],
  };
}

export async function substackPost(parsed) {
  if (!parsed.handle || parsed.variant === 'note' || parsed.variant === 'app-link') {
    return fail('Paste the post\'s own web link (yourname.substack.com/p/…) — Notes and app links cannot be read publicly.', { manualOnly: true, platform: 'substack', id: parsed.id, url: parsed.url });
  }
  const origin = substackOrigin(parsed.handle);
  const res = await getJson(`${origin}/api/v1/posts/${encodeURIComponent(parsed.id)}`, { maxBytes: 1_500_000 });
  if (res.ok && res.data?.slug) {
    const p = res.data;
    const by = (p.publishedBylines || [])[0] || {};
    return {
      ok: true, platform: 'substack', id: p.slug, url: p.canonical_url || parsed.url, title: cleanText(p.title),
      text: cleanText(p.subtitle || p.description || '', 300) || undefined,
      author: { handle: parsed.handle, name: by.name || '', url: origin, ...(by.handle ? { userHandle: by.handle } : {}) },
      publishedAt: toIso(p.post_date), stats: substackStats(p), source: 'api', verifiedLive: true,
    };
  }
  if (res.status === 404) return fail('Substack says this post does not exist (still a draft, or a typo in the link?).');
  if (res.status === 0) return failHttp(res, 'Substack');
  const page = await getText(parsed.url, { maxBytes: 400_000 });
  const title = page.ok ? metaContent(page.text, 'og:title') : '';
  if (!title) return failHttp(page.ok ? res : page, 'Substack');
  return {
    ok: true, platform: 'substack', id: parsed.id, url: parsed.url, title: cleanText(title),
    author: { handle: parsed.handle, name: metaContent(page.text, 'author'), url: origin },
    publishedAt: toIso(metaContent(page.text, 'article:published_time') || (page.text.match(/"datePublished":"([^"]+)"/) || [])[1]),
    stats: {}, source: 'scrape', verifiedLive: true, needsManual: ['stats'],
  };
}

export async function substackRecentPosts(input, limit = 15) {
  const handle = normalizeHandle('substack', typeof input === 'object' && input ? input.handle : input);
  if (!handle) return fail('Enter your Substack address (like yourname.substack.com).');
  const res = await getJson(`${substackOrigin(handle)}/api/v1/archive?sort=new&limit=${Math.min(SUBSTACK_PAGE, limit)}`, { maxBytes: 1_500_000, lane: 'substack' });
  if (!res.ok || !Array.isArray(res.data?.posts ?? res.data)) return failHttp(res, 'Substack');
  const posts = res.data.posts ?? res.data;
  return {
    ok: true, source: 'api',
    items: posts.slice(0, limit).map((p) => ({
      id: p.slug, url: p.canonical_url, title: cleanText(p.title), publishedAt: toIso(p.post_date), stats: substackStats(p),
    })),
  };
}

/**
 * A publication's archive with public like / comment / restack counts. sort = 'new' (latest) | 'top' (all-time most liked).
 * host = subdomain ("simonw") or the custom domain the publication lives on ("www.astralcodexten.com").
 */
export async function substackArchive(host, sort = 'new') {
  const handle = normalizeHandle('substack', host);
  if (!handle) return fail('Not a Substack address.');
  const origin = substackOrigin(handle);
  const res = await getJson(`${origin}/api/v1/archive?sort=${sort === 'top' ? 'top' : 'new'}&limit=${SUBSTACK_PAGE}`, { maxBytes: 2_000_000, lane: 'substack' });
  const posts = res.ok ? (res.data?.posts ?? res.data) : null;
  if (!Array.isArray(posts)) return failHttp(res, 'Substack');
  return {
    ok: true, source: 'api', handle, sort: sort === 'top' ? 'top' : 'new',
    items: posts.filter((p) => p && p.title && p.canonical_url).map((p) => ({
      id: p.slug, url: p.canonical_url, title: cleanText(p.title), subtitle: cleanText(p.subtitle || '', 200) || undefined,
      publishedAt: toIso(p.post_date), type: p.type || 'newsletter', audience: p.audience || 'everyone',
      author: cleanText((p.publishedBylines || [])[0]?.name || '', 60) || undefined, stats: substackStats(p),
    })),
  };
}

// ---------------- Medium ----------------

function mediumFeedUrl(handle, variant) {
  if (handle.includes('.')) return `https://${handle}/feed`;
  return variant === 'publication' ? `https://medium.com/feed/${handle}` : `https://medium.com/feed/@${handle}`;
}

async function mediumFeed(handle, variant) {
  let res = await getText(mediumFeedUrl(handle, variant), { maxBytes: 1_500_000 });
  if (!res.ok && res.status === 404 && !variant && !handle.includes('.')) res = await getText(mediumFeedUrl(handle, 'publication'), { maxBytes: 1_500_000 });
  if (res.status === 404 || (res.ok && !/<rss/i.test(res.text))) return fail(`Medium has no writer or publication called "${handle}".`);
  if (!res.ok) return failHttp(res, 'Medium');
  const xml = res.text;
  const head = xml.split('<item>')[0];
  const items = xmlBlocks(xml, 'item').map((it) => {
    const url = xmlText(it, 'link').split('?')[0];
    return {
      id: (url.match(/(?:-|\/)([0-9a-f]{8,16})$/) || [])[1] || url,
      url,
      title: cleanText(xmlText(it, 'title')),
      author: cleanText(xmlText(it, 'dc:creator')),
      publishedAt: toIso(xmlText(it, 'pubDate')),
      stats: {},
    };
  }).filter((p) => p.url);
  return {
    ok: true, items,
    name: cleanText(xmlText(head, 'title')).replace(/^Stories by\s+/i, '').replace(/\s+on Medium$/i, '').replace(/\s+[-–—]\s+Medium$/i, ''),
    bio: cleanText(stripTags(xmlText(head, 'description')), 300),
    link: xmlText(head, 'link').split('?')[0],
  };
}

/**
 * Newest stories under a Medium tag or in a publication — titles, authors and dates only (claps and reads are not
 * public). Medium rate-limits quickly (HTTP 429 after a couple of dozen feed reads), so callers must cache this.
 */
export async function mediumTopicFeed({ tag, pub } = {}) {
  const slug = String(pub || tag || '').toLowerCase().replace(/[^a-z0-9-]/g, '');
  if (!slug) return fail('No Medium tag or publication given.');
  const res = await getText(pub ? `https://medium.com/feed/${slug}` : `https://medium.com/feed/tag/${slug}`, { maxBytes: 1_500_000, timeout: 10_000 });
  if (!res.ok || !/<rss/i.test(res.text)) return res.ok ? fail('Medium returned no feed for that.') : failHttp(res, 'Medium');
  const head = res.text.split('<item>')[0];
  const items = xmlBlocks(res.text, 'item').map((it) => ({
    url: xmlText(it, 'link').split('?')[0],
    title: cleanText(xmlText(it, 'title')),
    author: cleanText(xmlText(it, 'dc:creator')),
    publishedAt: toIso(xmlText(it, 'pubDate')),
    tags: xmlBlocks(it, 'category').map((c) => cleanText(c.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/, '$1'))).filter(Boolean),
  })).filter((p) => p.url && p.title);
  const name = cleanText(xmlText(head, 'title')).replace(/\s+[-–—]\s+Medium$/i, '').replace(/\s+on Medium$/i, '');
  return { ok: true, source: 'rss', kind: pub ? 'publication' : 'tag', slug, name, items };
}

export async function mediumProfile(input) {
  const handle = normalizeHandle('medium', input);
  if (!handle) return fail('Enter your Medium handle (like @yourname).');
  const feed = await mediumFeed(handle);
  if (!feed.ok) return feed;
  return {
    ok: true, platform: 'medium', handle, name: feed.name || handle, url: feed.link || `https://medium.com/@${handle}`,
    bio: /^Stories by/i.test(feed.bio) ? undefined : feed.bio || undefined,
    source: 'rss', needsManual: ['followers'],
  };
}

export async function mediumPost(parsed) {
  // A just-published story shows up in its author's RSS feed within minutes — that is our public proof it is live.
  if (parsed.handle) {
    const feed = await mediumFeed(parsed.handle, parsed.variant === 'publication' ? 'publication' : undefined);
    const hit = feed.ok && feed.items.find((p) => p.id === parsed.id);
    if (hit) {
      return {
        ok: true, platform: 'medium', id: hit.id, url: hit.url, title: hit.title,
        author: { handle: parsed.handle, name: hit.author || feed.name, url: feed.link || `https://medium.com/@${parsed.handle}` },
        publishedAt: hit.publishedAt, stats: {}, source: 'rss', verifiedLive: true, needsManual: ['stats'],
      };
    }
  }
  const page = await getText(parsed.url, { maxBytes: 400_000 });
  const title = page.ok ? metaContent(page.text, 'og:title') : '';
  if (!title && page.status === 0) return failHttp(page, 'Medium');
  if (!title) {
    const extra = {
      manualOnly: true, platform: 'medium', id: parsed.id, url: parsed.url,
      ...(parsed.handle ? { author: { handle: parsed.handle, name: parsed.handle, url: `https://medium.com/@${parsed.handle}`, unverified: true } } : {}),
    };
    return page.ok || page.status === 403
      ? fail('Medium would not show this story to an automated reader, and it is not in the author\'s latest 10 feed items — the link is saved; log its stats manually.', extra)
      : failHttp(page, 'Medium', extra);
  }
  const authorUrl = metaContent(page.text, 'article:author');
  const handle = (authorUrl.match(/medium\.com\/@([^/?#]+)/) || [])[1] || parsed.handle || '';
  return {
    ok: true, platform: 'medium', id: parsed.id, url: parsed.url, title: cleanText(title.replace(/\s+\|\s+by .*$/, '')),
    author: { handle: handle.toLowerCase(), name: metaContent(page.text, 'author'), url: authorUrl || (handle ? `https://medium.com/@${handle}` : '') },
    publishedAt: toIso(metaContent(page.text, 'article:published_time')),
    stats: {}, source: 'scrape', verifiedLive: true, needsManual: ['stats'],
  };
}

export async function mediumRecentPosts(input, limit = 15) {
  const handle = normalizeHandle('medium', typeof input === 'object' && input ? input.handle : input);
  if (!handle) return fail('Enter your Medium handle (like @yourname).');
  const feed = await mediumFeed(handle);
  if (!feed.ok) return feed;
  return {
    ok: true, source: 'rss',
    items: feed.items.slice(0, limit).map(({ id, url, title, publishedAt, stats }) => ({ id, url, title, publishedAt, stats })),
  };
}


// ---------------- the skeleton of a public essay: how it is built, not what it says ----------------

const BOILER = /^(subscribe|share|thanks for reading|thank you for reading|leave a comment|read more|this post is public|upgrade to paid|get \d+% off|give a gift|start writing today|refer a friend|become a (?:paid|paying))/i;
const wordsIn = (t) => Math.round((String(t).match(/[㐀-鿿]/g) || []).length / 2) + (String(t).replace(/[㐀-鿿]/g, ' ').match(/[\p{L}\p{N}][\p{L}\p{N}'’.-]*/gu) || []).length;
const sentencesOf = (t) => String(t).match(/[^.!?。！？]+[.!?。！？]+["”’)\]]*|[^.!?。！？]+$/g)?.map((x) => x.trim()).filter(Boolean) || [];

/**
 * Structure facts for an article body: length, sections, paragraph sizes, where the first figure lands, and the
 * opening and closing sentences (short quotes, for study). Pure: html in, numbers out.
 */
export function skeletonOf(html) {
  let h = String(html || '');
  const images = (h.match(/<figure\b/gi) || []).length || (h.match(/<img\b/gi) || []).length;
  h = h.replace(/<figure[\s\S]*?<\/figure>/gi, ' ').replace(/<(script|style|iframe|svg|button|form|picture)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<div class="footnote"[\s\S]*$/i, ' ')
    .replace(/<a\b[^>]*class="[^"]*footnote[^"]*"[^>]*>[\s\S]*?<\/a>/gi, '').replace(/<sup\b[^>]*>[\s\S]*?<\/sup>/gi, '');
  const links = (h.match(/<a\b[^>]*href=/gi) || []).length;
  const quotes = (h.match(/<blockquote\b/gi) || []).length;
  const lists = (h.match(/<(?:ul|ol)\b/gi) || []).length;
  const blocks = [];
  for (const m of h.matchAll(/<(h[1-6]|p|li)\b[^>]*>([\s\S]*?)<\/\1>/gi)) {
    const text = cleanText(stripTags(m[2])); if (!text || BOILER.test(text)) continue;
    // essayists often mark sections with a bold line or a bare numeral ("II.") instead of a heading tag
    const marker = m[1].toLowerCase() === 'p' && wordsIn(text) <= 10 && (/^\s*<(strong|b)\b[^>]*>[\s\S]*<\/\1>\s*$/i.test(m[2]) || /^(?:[IVXivx]{1,5}|\d{1,2})[.:)]?$/.test(text));
    blocks.push({ head: m[1][0].toLowerCase() === 'h' || marker, text });
  }
  const paras = blocks.filter((b) => !b.head);
  if (!paras.length) return null;
  const sections = [{ heading: null, words: 0, paras: 0 }];
  for (const b of blocks) {
    if (b.head) { sections.push({ heading: cleanText(b.text, 90), words: 0, paras: 0 }); continue; }
    const sec = sections[sections.length - 1]; sec.words += wordsIn(b.text); sec.paras++;
  }
  const kept = sections.filter((x) => x.paras > 0);
  const sizes = paras.map((b) => wordsIn(b.text)).sort((a, b) => a - b);
  const words = sizes.reduce((a, n) => a + n, 0);
  // the first exact figure: how far into the piece does the reader meet a number?
  const FIG = /(?:[$€£¥]\s?\d|\d[\d,.]*\s?(?:%|percent|million|billion|trillion|thousand|k\b|x\b|°|years?|days?|hours?|minutes?|people|miles|km|kg|tons?)|\b\d{1,3}(?:,\d{3})+\b|\b\d+\.\d+\b)/i;
  let seen = 0; let firstFigure = null; let figures = 0;
  for (const b of paras) {
    const n = wordsIn(b.text);
    const hits = b.text.match(new RegExp(FIG.source, 'gi')) || [];
    if (hits.length && firstFigure === null) firstFigure = Math.round((seen / Math.max(1, words)) * 100);
    figures += hits.length; seen += n;
  }
  const open = sentencesOf(paras[0].text); const close = sentencesOf(paras[paras.length - 1].text);
  return {
    words, readMin: Math.max(1, Math.round(words / 230)), paragraphs: paras.length,
    medianPara: sizes[Math.floor(sizes.length / 2)], longestPara: sizes[sizes.length - 1],
    subheads: kept.filter((x) => x.heading).length,
    sections: kept.slice(0, 24),
    opening: cleanText(open.slice(0, 2).join(' '), 280), closing: cleanText(close[close.length - 1] || '', 240),
    figures, firstFigurePct: firstFigure, images, links, quotes, lists,
    questions: paras.reduce((a, b) => a + (b.text.match(/[?？]/g) || []).length, 0),
  };
}

/** Read one public Substack essay and return its skeleton. Paywalled essays answer { ok:false }. */
export async function substackSkeleton(parsed) {
  if (!parsed?.handle || !parsed.id || parsed.variant === 'note' || parsed.variant === 'app-link') return fail('Only a Substack essay\'s own web link can be read this way.');
  const origin = substackOrigin(parsed.handle);
  const res = await getJson(`${origin}/api/v1/posts/${encodeURIComponent(parsed.id)}`, { maxBytes: 4_000_000, ttl: 6 * 3600_000 });
  if (!res.ok || !res.data?.slug) return res.status === 404 ? fail('Substack says this essay does not exist any more.') : failHttp(res, 'Substack');
  const p = res.data;
  if (p.audience && p.audience !== 'everyone') return fail('This essay is for paying subscribers, so only its title can be studied.');
  const sk = skeletonOf(p.body_html);
  if (!sk || sk.words < 120) return fail('This essay has too little readable text to X-ray (it may be mostly audio, video or images).');
  return { ok: true, platform: 'substack', url: p.canonical_url || parsed.url, title: cleanText(p.title), ...sk };
}
