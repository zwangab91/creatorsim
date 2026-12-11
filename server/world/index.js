// server/world — CreatorSim's connection to the REAL internet. Nothing here is simulated.
//
// Contract: every async export resolves to { ok:true, … } or { ok:false, error:'human readable', manualOnly? } and
// never throws. `manualOnly:true` means the platform does not expose this publicly — the UI should ask the player to
// type the numbers in. `retryable:true` means a transient refusal (rate limit, outage, offline): try again later.
// See CAPS for the honest per-platform picture.
import { parseUrl, normalizeHandle, sameHandle, profileUrl, substackOrigin } from './urls.js';
import { SUBSTACK_PUBS } from './niches.js';
import { fail, parseCount, PLATFORM_IDS } from './util.js';
import { ytPost, ytProfile, ytRecentPosts } from './youtube.js';
import { bskyPost, bskyProfile, bskyRecentPosts } from './bluesky.js';
import { biliPost, biliProfile, biliRecentPosts } from './bilibili.js';
import { xPost, tiktokPost, closedPost, closedProfile, closedRecent, timeFromId } from './oembed.js';
import { substackPost, substackProfile, substackRecentPosts, mediumPost, mediumProfile, mediumRecentPosts, substackSkeleton, skeletonOf } from './articles.js';
import { getTrends, getHits, getGutPairs, getBench, getFighters, suggest, NICHES, NICHE_CHANNELS } from './trends.js';
import { isGrim, grimWhy, isJunkTitle, capPerAuthor } from './safety.js';

export { parseUrl, normalizeHandle, sameHandle, profileUrl, parseCount, timeFromId, PLATFORM_IDS };
export { getTrends, getHits, getGutPairs, getBench, getFighters, suggest, NICHES, NICHE_CHANNELS };
export { claimsFrom, findSources, sourceLine, SOURCE_KINDS } from './sources.js';
export { isGrim, grimWhy, isJunkTitle, capPerAuthor };

/** What can really be read without the player's login. Keep this honest — the UI promises only what is true here. */
export const CAPS = {
  youtube: {
    verifyPost: true, postStats: true, profileStats: true, recentPosts: true,
    note: 'Views, likes, publish date and channel for any public video; subscriber count is YouTube\'s rounded display value; latest 15 uploads via the channel feed. Comment counts are not read.',
  },
  bluesky: {
    verifyPost: true, postStats: true, profileStats: true, recentPosts: true,
    note: 'Open API: exact followers, likes, replies and reposts. Bluesky has no public view counts.',
  },
  bilibili: {
    verifyPost: true, postStats: true, profileStats: true, recentPosts: false,
    note: 'Any public video by link (播放/点赞/评论/转发). A profile is found from a space link (space.bilibili.com/UID), a numeric UID, any video link / BV id of that UP主, or their exact name via public search. Bilibili sometimes rate-limits automated reads (retry later). There is no public list of a user\'s videos: recent uploads come from public search when it returns them, otherwise add videos by link.',
  },
  substack: {
    verifyPost: true, postStats: true, profileStats: false, recentPosts: true,
    note: 'Posts with likes, comments and restacks; recent archive. Subscriber counts are private — enter them manually.',
  },
  medium: {
    verifyPost: true, postStats: false, profileStats: false, recentPosts: true,
    note: 'A story is verified live through the author\'s RSS feed (latest 10). Claps, reads and followers are not public — enter them manually.',
  },
  x: {
    verifyPost: true, postStats: false, profileStats: false, recentPosts: false,
    note: 'Official oEmbed confirms a post is live, its text and author. Views, likes and followers require login — enter them manually.',
  },
  tiktok: {
    verifyPost: true, postStats: false, profileStats: false, recentPosts: false,
    note: 'Official oEmbed confirms a video is live (author/title when TikTok includes them). Plays, likes and followers require login — enter them manually.',
  },
  threads: {
    verifyPost: false, postStats: false, profileStats: false, recentPosts: false,
    note: 'No public read access. Links are saved (publish time is decoded from the post id); all numbers are entered manually.',
  },
  instagram: {
    verifyPost: false, postStats: false, profileStats: false, recentPosts: false,
    note: 'No public read access. Links are saved (publish time is decoded from the post id); all numbers are entered manually.',
  },
  rednote: {
    verifyPost: false, postStats: false, profileStats: false, recentPosts: false,
    note: '小红书 has no public read access. Links are saved (publish time is decoded from the note id); all numbers are entered manually.',
  },
};

const POST = { youtube: ytPost, bluesky: bskyPost, bilibili: biliPost, x: xPost, tiktok: tiktokPost, substack: substackPost, medium: mediumPost, threads: closedPost, instagram: closedPost, rednote: closedPost };
const PROFILE = {
  youtube: ytProfile, bluesky: bskyProfile, bilibili: biliProfile, substack: substackProfile, medium: mediumProfile,
  x: (h) => closedProfile('x', h), tiktok: (h) => closedProfile('tiktok', h), threads: (h) => closedProfile('threads', h),
  instagram: (h) => closedProfile('instagram', h), rednote: (h) => closedProfile('rednote', h),
};
const RECENT = {
  youtube: ytRecentPosts, bluesky: bskyRecentPosts, bilibili: biliRecentPosts, substack: substackRecentPosts, medium: mediumRecentPosts,
  x: () => closedRecent('x'), tiktok: () => closedRecent('tiktok'), threads: () => closedRecent('threads'),
  instagram: () => closedRecent('instagram'), rednote: () => closedRecent('rednote'),
};

const oops = (what, e) => fail(`${what} failed unexpectedly (${e?.message || e}). Try again, or enter the numbers manually.`);

/**
 * Read a real, live post. `hintPlatform` is only needed for custom-domain Substack/Medium links.
 * ok:true → { platform, id, url, title, text?, author:{handle,name,url,externalId?,unverified?}, publishedAt?, stats:{views?,likes?,comments?,shares?},
 *             source:'api'|'oembed'|'rss'|'scrape', verifiedLive:true, needsManual?:['stats'], publishedAtDerived? }
 * ok:false → { error, manualOnly?, platform?, id?, url?, author?, publishedAt? }  (closed platforms still return what the link tells us)
 */
export { skeletonOf };
/** How a public essay is built (Substack only for now): length, sections, paragraph sizes, opening and closing lines. */
const SUBSTACK_HOSTS = new Set(Object.values(SUBSTACK_PUBS).flat().map((p) => { try { return new URL(substackOrigin(p.h)).hostname.replace(/^www\./, ''); } catch { return ''; } }).filter(Boolean));
export async function fetchSkeleton(url) {
  try {
    let u; try { u = new URL(String(url || '')); } catch { return fail('That is not a link.'); }
    const host = u.hostname.toLowerCase().replace(/^www\./, '');
    const slug = (/^\/p\/([\w-]{1,200})\/?$/.exec(u.pathname) || [])[1];
    // custom domains are only trusted when they belong to a newsletter the game already reads
    if (u.protocol !== 'https:' || !slug || !(host.endsWith('.substack.com') || SUBSTACK_HOSTS.has(host))) return fail('Only Substack essays can be X-rayed right now.');
    return await substackSkeleton({ handle: u.hostname.toLowerCase(), id: slug, url: u.href });
  } catch (e) { return fail(`Could not read that essay (${e?.message || e}).`); }
}

export async function fetchPost(url, hintPlatform) {
  try {
    const parsed = parseUrl(url, hintPlatform);
    if (!parsed) return fail('That link is not from a platform CreatorSim knows. Paste the full link to your post (YouTube, TikTok, Bilibili, X, Threads, Bluesky, Substack, Medium, Instagram or RedNote).');
    if (parsed.kind !== 'post') return fail('That is a profile link, not a post. Open the post itself and copy its link.', { platform: parsed.platform });
    return await POST[parsed.platform](parsed);
  } catch (e) { return oops('Reading that post', e); }
}

/**
 * Read a real public profile.
 * ok:true → { platform, handle, name, url, bio?, followers?, posts?, externalId?, source, approx?, needsManual?:['followers'] }
 * ok:false → { error, manualOnly?, platform?, handle?, url? }
 */
export async function fetchProfile(platform, handleOrUrl) {
  try {
    if (!PROFILE[platform]) return fail(`Unknown platform "${platform}".`);
    return await PROFILE[platform](handleOrUrl);
  } catch (e) { return oops('Reading that profile', e); }
}

/**
 * Latest posts of an account. Accepts a handle/URL or the profile object returned by fetchProfile (saves a lookup).
 * ok:true → { items:[{ id, url, title, publishedAt, stats, variant? }], source }
 */
export async function fetchRecentPosts(platform, handleOrProfile, limit = 15) {
  try {
    if (!RECENT[platform]) return fail(`Unknown platform "${platform}".`);
    return await RECENT[platform](handleOrProfile, Math.max(1, Math.min(50, limit)));
  } catch (e) { return oops('Reading recent posts', e); }
}
