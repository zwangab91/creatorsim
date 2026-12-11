// URL + handle parsing for every supported platform. Pure functions, no network.
import { PLATFORM_IDS } from './util.js';

const YT_ID = /^[\w-]{11}$/;
const YT_CHANNEL = /^UC[\w-]{22}$/;
const X_RESERVED = new Set(['home', 'explore', 'search', 'i', 'settings', 'notifications', 'messages', 'intent', 'share', 'hashtag', 'compose', 'login', 'signup', 'tos', 'privacy', 'about', 'jobs', 'download']);
const IG_RESERVED = new Set(['explore', 'accounts', 'direct', 'reels', 'stories', 'p', 'reel', 'tv', 'about', 'developer', 'legal', 'web', 'emails', 'challenge']);
const MEDIUM_RESERVED = new Set(['m', 'me', 'tag', 'topic', 'search', 'plans', 'membership', 'about', 'jobs', 'policy', 'creators', 'new-story', 'feed', 'p']);
const TIKTOK_SHORT_HOSTS = new Set(['vm.tiktok.com', 'vt.tiktok.com']);

function decode(s) { try { return decodeURIComponent(s); } catch { return s; } }
const stripAt = (s) => String(s || '').replace(/^@+/, '');

function youtube(host, seg, u) {
  if (host === 'youtu.be') {
    return YT_ID.test(seg[0] || '') ? ytPost(seg[0], 'video') : null;
  }
  const first = seg[0] || '';
  if (first === 'watch') {
    const v = u.searchParams.get('v') || '';
    return YT_ID.test(v) ? ytPost(v, 'video') : null;
  }
  if (['shorts', 'live', 'embed', 'v'].includes(first) && YT_ID.test(seg[1] || '')) {
    return ytPost(seg[1], first === 'shorts' ? 'short' : first === 'live' ? 'live' : 'video');
  }
  if (first.startsWith('@') && first.length > 1) {
    const handle = stripAt(first);
    return { platform: 'youtube', kind: 'profile', handle, url: `https://www.youtube.com/@${handle}` };
  }
  if (first === 'channel' && YT_CHANNEL.test(seg[1] || '')) {
    return { platform: 'youtube', kind: 'profile', handle: seg[1], id: seg[1], url: `https://www.youtube.com/channel/${seg[1]}` };
  }
  if ((first === 'c' || first === 'user') && seg[1]) {
    return { platform: 'youtube', kind: 'profile', handle: `${first}/${seg[1]}`, url: `https://www.youtube.com/${first}/${seg[1]}` };
  }
  return null;
}
function ytPost(id, variant) {
  const url = variant === 'short' ? `https://www.youtube.com/shorts/${id}` : `https://www.youtube.com/watch?v=${id}`;
  return { platform: 'youtube', kind: 'post', id, variant, url };
}

function tiktok(host, seg, u) {
  if (TIKTOK_SHORT_HOSTS.has(host) && seg[0]) {
    return { platform: 'tiktok', kind: 'post', id: seg[0], short: true, url: `https://${host}/${seg[0]}` };
  }
  if (seg[0] === 't' && seg[1]) {
    return { platform: 'tiktok', kind: 'post', id: seg[1], short: true, url: `https://www.tiktok.com/t/${seg[1]}` };
  }
  if (!seg[0]?.startsWith('@') || seg[0].length < 2) return null;
  const handle = stripAt(seg[0]).toLowerCase();
  if ((seg[1] === 'video' || seg[1] === 'photo') && /^\d+$/.test(seg[2] || '')) {
    return { platform: 'tiktok', kind: 'post', handle, id: seg[2], variant: seg[1], url: `https://www.tiktok.com/@${handle}/${seg[1]}/${seg[2]}` };
  }
  return { platform: 'tiktok', kind: 'profile', handle, url: `https://www.tiktok.com/@${handle}` };
}

function bilibili(host, seg) {
  if (host === 'b23.tv' || host === 'bili2233.cn') {
    if (!seg[0]) return null;
    if (/^BV[0-9A-Za-z]{10}$/.test(seg[0])) return biliPost(seg[0]);
    return { platform: 'bilibili', kind: 'post', id: seg[0], short: true, url: `https://b23.tv/${seg[0]}` };
  }
  if (host === 'space.bilibili.com' && /^\d+$/.test(seg[0] || '')) return biliProfile(seg[0]);
  if (seg[0] === 'space' && /^\d+$/.test(seg[1] || '')) return biliProfile(seg[1]);
  if (seg[0] === 'video' && seg[1]) {
    if (/^BV[0-9A-Za-z]{10}$/.test(seg[1])) return biliPost(seg[1]);
    if (/^av\d+$/i.test(seg[1])) return biliPost(seg[1].toLowerCase());
  }
  if (seg[0] === 'opus' && /^\d+$/.test(seg[1] || '')) {
    return { platform: 'bilibili', kind: 'post', id: seg[1], variant: 'opus', url: `https://www.bilibili.com/opus/${seg[1]}` };
  }
  if (seg[0] === 'read' && /^cv\d+$/i.test(seg[1] || '')) {
    return { platform: 'bilibili', kind: 'post', id: seg[1].toLowerCase(), variant: 'article', url: `https://www.bilibili.com/read/${seg[1].toLowerCase()}` };
  }
  return null;
}
const biliPost = (id) => ({ platform: 'bilibili', kind: 'post', id, variant: 'video', url: `https://www.bilibili.com/video/${id}` });
const biliProfile = (uid) => ({ platform: 'bilibili', kind: 'profile', handle: uid, id: uid, url: `https://space.bilibili.com/${uid}` });

function x(host, seg) {
  const first = (seg[0] || '').toLowerCase();
  if (!first) return null;
  const statusIdx = seg.findIndex((s) => s === 'status' || s === 'statuses');
  if (statusIdx >= 0 && /^\d+$/.test(seg[statusIdx + 1] || '')) {
    const id = seg[statusIdx + 1];
    const handle = statusIdx === 1 && first !== 'i' ? stripAt(first) : undefined;
    return { platform: 'x', kind: 'post', ...(handle ? { handle } : {}), id, url: `https://x.com/${handle || 'i'}/status/${id}` };
  }
  if (X_RESERVED.has(first) || !/^@?\w{1,15}$/.test(first)) return null;
  const handle = stripAt(first);
  return { platform: 'x', kind: 'profile', handle, url: `https://x.com/${handle}` };
}

function threads(host, seg) {
  if (seg[0] === 't' && seg[1]) return { platform: 'threads', kind: 'post', id: seg[1], url: `https://www.threads.net/t/${seg[1]}` };
  if (!seg[0]?.startsWith('@') || seg[0].length < 2) return null;
  const handle = stripAt(seg[0]).toLowerCase();
  if (seg[1] === 'post' && seg[2]) {
    return { platform: 'threads', kind: 'post', handle, id: seg[2], url: `https://www.threads.net/@${handle}/post/${seg[2]}` };
  }
  return { platform: 'threads', kind: 'profile', handle, url: `https://www.threads.net/@${handle}` };
}

function bluesky(host, seg) {
  if (seg[0] !== 'profile' || !seg[1]) return null;
  const handle = stripAt(seg[1]).toLowerCase();
  if (seg[2] === 'post' && seg[3]) {
    return { platform: 'bluesky', kind: 'post', handle, id: seg[3], url: `https://bsky.app/profile/${handle}/post/${seg[3]}` };
  }
  return { platform: 'bluesky', kind: 'profile', handle, url: `https://bsky.app/profile/${handle}` };
}

/** Substack "handle" is the publication: a subdomain ("simonw") or a full custom hostname ("www.lennysnewsletter.com"). */
export function substackOrigin(handle) {
  const h = String(handle || '').toLowerCase();
  return h.includes('.') ? `https://${h}` : `https://${h}.substack.com`;
}

function substack(host, seg, u, custom) {
  if (custom) {
    const handle = u.hostname.toLowerCase();
    if (seg[0] === 'p' && seg[1]) return { platform: 'substack', kind: 'post', handle, id: seg[1], url: `https://${handle}/p/${seg[1]}` };
    return { platform: 'substack', kind: 'profile', handle, url: `https://${handle}` };
  }
  if (host === 'substack.com' || host === 'open.substack.com') {
    if (seg[0] === 'pub' && seg[1]) {
      const handle = seg[1].toLowerCase();
      if (seg[2] === 'p' && seg[3]) return { platform: 'substack', kind: 'post', handle, id: seg[3], url: `https://${handle}.substack.com/p/${seg[3]}` };
      return { platform: 'substack', kind: 'profile', handle, url: `https://${handle}.substack.com` };
    }
    if (seg[0]?.startsWith('@') && seg[0].length > 1) {
      const handle = stripAt(seg[0]).toLowerCase();
      if (seg[1] === 'note' && seg[2]) return { platform: 'substack', kind: 'post', handle, id: seg[2], variant: 'note', url: `https://substack.com/@${handle}/note/${seg[2]}` };
      return { platform: 'substack', kind: 'profile', handle, url: `https://substack.com/@${handle}` };
    }
    if (seg[0] === 'home' && seg[1] === 'post' && seg[2]) {
      return { platform: 'substack', kind: 'post', id: seg[2], variant: 'app-link', url: `https://substack.com/home/post/${seg[2]}` };
    }
    return null;
  }
  const handle = host.replace(/\.substack\.com$/, '');
  if (!handle || handle.includes('.')) return null;
  if (seg[0] === 'p' && seg[1]) return { platform: 'substack', kind: 'post', handle, id: seg[1], url: `https://${handle}.substack.com/p/${seg[1]}` };
  return { platform: 'substack', kind: 'profile', handle, url: `https://${handle}.substack.com` };
}

const mediumPostId = (slug) => (String(slug).match(/(?:^|-)([0-9a-f]{8,16})$/) || [])[1];

function medium(host, seg, u, custom) {
  if (custom) {
    const handle = u.hostname.toLowerCase();
    const last = seg[seg.length - 1] || '';
    const id = mediumPostId(last);
    if (id) return { platform: 'medium', kind: 'post', handle, id, variant: 'custom-domain', url: `https://${handle}/${seg.join('/')}` };
    return { platform: 'medium', kind: 'profile', handle, variant: 'custom-domain', url: `https://${handle}` };
  }
  if (host !== 'medium.com') {
    const handle = host.replace(/\.medium\.com$/, '').toLowerCase();
    if (!handle || handle.includes('.')) return null;
    const id = mediumPostId(seg[0] || '');
    if (seg[0] && id) return { platform: 'medium', kind: 'post', handle, id, url: `https://${handle}.medium.com/${seg[0]}` };
    return { platform: 'medium', kind: 'profile', handle, url: `https://medium.com/@${handle}` };
  }
  const first = seg[0] || '';
  if (!first) return null;
  if (first.startsWith('@') && first.length > 1) {
    const handle = stripAt(first).toLowerCase();
    const id = mediumPostId(seg[1] || '');
    if (seg[1] && id) return { platform: 'medium', kind: 'post', handle, id, url: `https://medium.com/@${handle}/${seg[1]}` };
    return { platform: 'medium', kind: 'profile', handle, url: `https://medium.com/@${handle}` };
  }
  if (first === 'p' && /^[0-9a-f]{8,16}$/.test(seg[1] || '')) {
    return { platform: 'medium', kind: 'post', id: seg[1], url: `https://medium.com/p/${seg[1]}` };
  }
  if (MEDIUM_RESERVED.has(first.toLowerCase())) return null;
  const id = mediumPostId(seg[1] || '');
  if (seg[1] && id) return { platform: 'medium', kind: 'post', handle: first.toLowerCase(), id, variant: 'publication', url: `https://medium.com/${first}/${seg[1]}` };
  return { platform: 'medium', kind: 'profile', handle: first.toLowerCase(), variant: 'publication', url: `https://medium.com/${first}` };
}

function instagram(host, seg) {
  const first = (seg[0] || '').toLowerCase();
  if (!first) return null;
  const POST = new Set(['p', 'reel', 'reels', 'tv']);
  if (POST.has(first) && seg[1]) return igPost(seg[1], first, undefined);
  if (seg[1] && POST.has(seg[1].toLowerCase()) && seg[2] && !IG_RESERVED.has(first)) return igPost(seg[2], seg[1].toLowerCase(), first);
  if (IG_RESERVED.has(first) || !/^[\w.]{1,30}$/.test(first)) return null;
  return { platform: 'instagram', kind: 'profile', handle: first, url: `https://www.instagram.com/${first}/` };
}
function igPost(code, type, handle) {
  const variant = type === 'p' ? 'post' : 'reel';
  return { platform: 'instagram', kind: 'post', ...(handle ? { handle } : {}), id: code, variant, url: `https://www.instagram.com/${variant === 'post' ? 'p' : 'reel'}/${code}/` };
}

function rednote(host, seg) {
  if (host === 'xhslink.com') {
    const code = seg[0] === 'a' || seg[0] === 'o' ? seg[1] : seg[0];
    return code ? { platform: 'rednote', kind: 'post', id: code, short: true, url: `https://xhslink.com/${seg.join('/')}` } : null;
  }
  const idx = seg.findIndex((s) => s === 'explore' || s === 'item' || s === 'notes');
  if (idx >= 0 && /^[0-9a-f]{24}$/i.test(seg[idx + 1] || '')) {
    const id = seg[idx + 1].toLowerCase();
    return { platform: 'rednote', kind: 'post', id, url: `https://www.xiaohongshu.com/explore/${id}` };
  }
  if (seg[0] === 'user' && seg[1] === 'profile' && seg[2]) {
    const handle = seg[2];
    if (/^[0-9a-f]{24}$/i.test(seg[3] || '')) {
      return { platform: 'rednote', kind: 'post', handle, id: seg[3].toLowerCase(), url: `https://www.xiaohongshu.com/explore/${seg[3].toLowerCase()}` };
    }
    return { platform: 'rednote', kind: 'profile', handle, id: handle, url: `https://www.xiaohongshu.com/user/profile/${handle}` };
  }
  return null;
}

/**
 * Parse a real-world URL.
 * @param {string} input
 * @param {string} [hint] platform id — only needed for custom domains ('substack' | 'medium').
 * @returns {null | {platform:string, kind:'post'|'profile', handle?:string, id?:string, url:string, variant?:string, short?:boolean}}
 */
export function parseUrl(input, hint) {
  if (typeof input !== 'string') return null;
  let s = input.trim();
  if (!s || /\s/.test(s)) return null;
  if (!/^https?:\/\//i.test(s)) {
    if (/^[\w-]+(\.[\w-]+)+(\/|$|\?)/.test(s)) s = `https://${s}`; else return null;
  }
  let u;
  try { u = new URL(s); } catch { return null; }
  const full = u.hostname.toLowerCase();
  const host = full.replace(/^(www|m|mobile|music)\./, '');
  const seg = u.pathname.split('/').filter(Boolean).map(decode);

  if (host === 'youtube.com' || host === 'youtu.be' || host === 'youtube-nocookie.com') return youtube(host, seg, u);
  if (host === 'tiktok.com' || TIKTOK_SHORT_HOSTS.has(host)) return tiktok(host, seg, u);
  if (host === 'bilibili.com' || host === 'space.bilibili.com' || host === 'b23.tv' || host === 'bili2233.cn') return bilibili(host, seg);
  if (host === 'x.com' || host === 'twitter.com') return x(host, seg);
  if (host === 'threads.net' || host === 'threads.com') return threads(host, seg);
  if (host === 'bsky.app') return bluesky(host, seg);
  if (host === 'substack.com' || host.endsWith('.substack.com')) return substack(host, seg, u, false);
  if (host === 'medium.com' || host.endsWith('.medium.com')) return medium(host, seg, u, false);
  if (host === 'instagram.com' || host === 'instagr.am') return instagram(host, seg);
  if (host === 'xiaohongshu.com' || host === 'xhslink.com' || host === 'rednote.com') return rednote(host, seg);
  if (hint === 'substack') return substack(host, seg, u, true);
  if (hint === 'medium') return medium(host, seg, u, true);
  return null;
}

const CASE_INSENSITIVE = new Set(['tiktok', 'x', 'threads', 'bluesky', 'substack', 'medium', 'instagram']);

/**
 * Canonical handle for a platform from whatever the player typed (handle, @handle, or profile/post URL).
 * Returns null when nothing usable was given.
 */
export function normalizeHandle(platform, input) {
  if (!PLATFORM_IDS.includes(platform) || input == null) return null;
  let s = String(input).trim();
  if (!s) return null;
  if (/^https?:\/\//i.test(s) || /^[\w-]+(\.[\w-]+)+\//.test(s) || /\.(substack|medium)\.com$/i.test(s)) {
    const p = parseUrl(s, platform);
    if (p && p.platform === platform && p.handle) return p.handle;
    if (/^https?:\/\//i.test(s)) return null;
  }
  s = s.replace(/^@+/, '').replace(/\/+$/, '').trim();
  if (!s || /\s/.test(s)) return null;
  if (platform === 'bilibili') {
    const m = s.match(/\d{1,20}/);
    return m ? m[0] : null;
  }
  if (platform === 'bluesky') {
    s = s.toLowerCase();
    if (s.startsWith('did:')) return s;
    return s.includes('.') ? s : `${s}.bsky.social`;
  }
  if (platform === 'substack') return s.toLowerCase().replace(/\.substack\.com$/, '');
  if (platform === 'medium') return s.toLowerCase().replace(/\.medium\.com$/, '');
  if (platform === 'youtube') return s;
  return CASE_INSENSITIVE.has(platform) ? s.toLowerCase() : s;
}

/** Do two handles refer to the same account on a platform? (case-insensitive, tolerant of @ and URLs) */
export function sameHandle(platform, a, b) {
  const na = normalizeHandle(platform, a);
  const nb = normalizeHandle(platform, b);
  return !!na && !!nb && na.toLowerCase() === nb.toLowerCase();
}

/** Canonical public profile URL for a handle. */
export function profileUrl(platform, handleInput) {
  const h = normalizeHandle(platform, handleInput);
  if (!h) return null;
  switch (platform) {
    case 'youtube': return YT_CHANNEL.test(h) ? `https://www.youtube.com/channel/${h}` : /^(c|user)\//.test(h) ? `https://www.youtube.com/${h}` : `https://www.youtube.com/@${h}`;
    case 'tiktok': return `https://www.tiktok.com/@${h}`;
    case 'bilibili': return `https://space.bilibili.com/${h}`;
    case 'x': return `https://x.com/${h}`;
    case 'threads': return `https://www.threads.net/@${h}`;
    case 'bluesky': return `https://bsky.app/profile/${h}`;
    case 'substack': return substackOrigin(h);
    case 'medium': return h.includes('.') ? `https://${h}` : `https://medium.com/@${h}`;
    case 'instagram': return `https://www.instagram.com/${h}/`;
    case 'rednote': return `https://www.xiaohongshu.com/user/profile/${h}`;
    default: return null;
  }
}
