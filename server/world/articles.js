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
