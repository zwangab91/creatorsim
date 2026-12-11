// Real platforms the game is played on. Nothing here is simulated: these are the
// real publishing surfaces, their real constraints and their real compose URLs.

export const KINDS = {
  post: { id: 'post', name: 'Post', icon: '✎', blurb: 'One short text post' },
  thread: { id: 'thread', name: 'Thread', icon: '≡', blurb: 'A chain of short posts' },
  article: { id: 'article', name: 'Article', icon: '¶', blurb: 'Long-form writing / newsletter issue' },
  video: { id: 'video', name: 'Video', icon: '▶', blurb: 'Long-form horizontal video' },
  short: { id: 'short', name: 'Short', icon: '▮', blurb: 'Vertical video under ~90s' },
  carousel: { id: 'carousel', name: 'Carousel', icon: '▤', blurb: 'Swipeable image post / photo note' },
};

// spec per kind: what "the hook" is, and healthy ranges. Units: chars (c) or words (w).
// For CJK-heavy text we count characters and convert targets (1 CJK char ~ 0.6 word).
const POST = (limit, bodyIdeal) => ({
  hookLabel: 'First line', hookHelp: 'The line that shows before "see more". It carries the whole post.',
  hookIdeal: [28, 110], hookMax: Math.min(limit, 180), hookUnit: 'c',
  bodyLabel: 'Post text', bodyUnit: 'c', bodyMin: 60, bodyIdeal, bodyMax: limit,
  tagsIdeal: [0, 2],
});
const THREAD = (limit) => ({
  hookLabel: 'Opening post', hookHelp: 'Post #1. If it fails, nobody sees #2.',
  hookIdeal: [40, 200], hookMax: limit, hookUnit: 'c',
  bodyLabel: 'Thread (blank line between posts)', bodyUnit: 'posts', bodyMin: 3, bodyIdeal: [4, 12], bodyMax: 25, perPostMax: limit,
  tagsIdeal: [0, 2],
});
const ARTICLE = {
  hookLabel: 'Headline', hookHelp: 'Doubles as the email subject / feed title. Promise one clear thing.',
  hookIdeal: [32, 72], hookMax: 110, hookUnit: 'c',
  bodyLabel: 'Article draft', bodyUnit: 'w', bodyMin: 180, bodyIdeal: [450, 1800], bodyMax: 6000,
  tagsIdeal: [1, 5],
};
const VIDEO = {
  hookLabel: 'Title', hookHelp: 'Title and thumbnail are one package: together they earn the click.',
  hookIdeal: [28, 62], hookMax: 100, hookUnit: 'c',
  bodyLabel: 'Script / beat outline', bodyUnit: 'w', bodyMin: 110, bodyIdeal: [300, 1600], bodyMax: 6000,
  tagsIdeal: [2, 8],
};
const SHORT = {
  hookLabel: 'First line (spoken or on-screen)', hookHelp: 'What the viewer hears/reads in second one. They decide before second three.',
  hookIdeal: [16, 80], hookMax: 120, hookUnit: 'c',
  bodyLabel: 'Script', bodyUnit: 'w', bodyMin: 40, bodyIdeal: [60, 190], bodyMax: 320,
  tagsIdeal: [2, 5],
};
const CAROUSEL = {
  hookLabel: 'Cover text', hookHelp: 'The words on slide 1 / the cover. It has to win the tap on its own.',
  hookIdeal: [10, 60], hookMax: 90, hookUnit: 'c',
  bodyLabel: 'Slides (one per line) + caption', bodyUnit: 'lines', bodyMin: 4, bodyIdeal: [5, 11], bodyMax: 20,
  tagsIdeal: [3, 8],
};

export const PLATFORMS = {
  youtube: {
    id: 'youtube', name: 'YouTube', short: 'YT', color: '#ff3b3b', glyph: '▶', group: 'video',
    followerWord: 'subscribers', kinds: ['video', 'short'],
    compose: () => 'https://www.youtube.com/upload',
    profileUrl: (h) => `https://www.youtube.com/@${h}`,
    handleHint: '@yourhandle or channel URL',
    specs: { video: VIDEO, short: { ...SHORT, hookLabel: 'First line / Shorts title' } },
    read: 'auto',
  },
  tiktok: {
    id: 'tiktok', name: 'TikTok', short: 'TT', color: '#25f4ee', glyph: '♪', group: 'video',
    followerWord: 'followers', kinds: ['short', 'carousel'],
    compose: () => 'https://www.tiktok.com/creator-center/upload',
    profileUrl: (h) => `https://www.tiktok.com/@${h}`,
    handleHint: '@yourhandle',
    specs: { short: SHORT, carousel: CAROUSEL },
    read: 'partial',
  },
  bilibili: {
    id: 'bilibili', name: 'Bilibili', short: 'B站', color: '#00a1d6', glyph: 'ᗷ', group: 'video',
    followerWord: 'followers (粉丝)', kinds: ['video', 'short'],
    compose: () => 'https://member.bilibili.com/platform/upload/video/frame',
    profileUrl: (h) => `https://space.bilibili.com/${h}`,
    handleHint: 'numeric UID or space.bilibili.com URL',
    specs: { video: { ...VIDEO, hookIdeal: [12, 60], hookMax: 80 }, short: SHORT },
    read: 'auto',
  },
  x: {
    id: 'x', name: 'X / Twitter', short: 'X', color: '#e7e9ea', glyph: '𝕏', group: 'text',
    followerWord: 'followers', kinds: ['post', 'thread'],
    compose: (text) => `https://x.com/intent/post?text=${encodeURIComponent(text || '')}`,
    profileUrl: (h) => `https://x.com/${h}`,
    handleHint: '@yourhandle',
    specs: { post: POST(280, [90, 280]), thread: THREAD(280) },
    read: 'partial',
  },
  threads: {
    id: 'threads', name: 'Threads', short: 'TH', color: '#c9c9c9', glyph: '@', group: 'text',
    followerWord: 'followers', kinds: ['post', 'thread'],
    compose: (text) => `https://www.threads.net/intent/post?text=${encodeURIComponent(text || '')}`,
    profileUrl: (h) => `https://www.threads.net/@${h}`,
    handleHint: '@yourhandle',
    specs: { post: POST(500, [100, 480]), thread: THREAD(500) },
    read: 'manual',
  },
  bluesky: {
    id: 'bluesky', name: 'Bluesky', short: 'BS', color: '#1185fe', glyph: '🦋', group: 'text',
    followerWord: 'followers', kinds: ['post', 'thread'],
    compose: (text) => `https://bsky.app/intent/compose?text=${encodeURIComponent(text || '')}`,
    profileUrl: (h) => `https://bsky.app/profile/${h}`,
    handleHint: 'you.bsky.social',
    specs: { post: POST(300, [80, 300]), thread: THREAD(300) },
    read: 'auto',
  },
  substack: {
    id: 'substack', name: 'Substack', short: 'SS', color: '#ff6719', glyph: '✉', group: 'article',
    followerWord: 'subscribers', kinds: ['article', 'post'],
    compose: () => 'https://substack.com/publish',
    profileUrl: (h) => (h.includes('.') ? `https://${h}` : `https://${h}.substack.com`),
    handleHint: 'yourname.substack.com',
    specs: { article: ARTICLE, post: { ...POST(1000, [100, 600]), hookLabel: 'First line (Note)' } },
    read: 'auto',
  },
  medium: {
    id: 'medium', name: 'Medium', short: 'M', color: '#f2f2f2', glyph: 'M', group: 'article',
    followerWord: 'followers', kinds: ['article'],
    compose: () => 'https://medium.com/new-story',
    profileUrl: (h) => `https://medium.com/@${h}`,
    handleHint: '@yourhandle',
    specs: { article: ARTICLE },
    read: 'partial',
  },
  instagram: {
    id: 'instagram', name: 'Instagram', short: 'IG', color: '#e1306c', glyph: '◎', group: 'image',
    followerWord: 'followers', kinds: ['carousel', 'short'],
    compose: () => 'https://www.instagram.com/',
    profileUrl: (h) => `https://www.instagram.com/${h}/`,
    handleHint: '@yourhandle',
    specs: { carousel: CAROUSEL, short: { ...SHORT, hookLabel: 'First line (Reel)' } },
    read: 'manual',
  },
  rednote: {
    id: 'rednote', name: 'RedNote 小红书', short: 'RED', color: '#ff2442', glyph: '书', group: 'image',
    followerWord: 'followers (粉丝)', kinds: ['carousel', 'short'],
    compose: () => 'https://creator.xiaohongshu.com/publish/publish',
    profileUrl: (h) => `https://www.xiaohongshu.com/user/profile/${h}`,
    handleHint: 'profile URL or user id',
    specs: { carousel: { ...CAROUSEL, hookLabel: 'Note title (标题)', hookIdeal: [14, 40], hookMax: 40, hookHelp: 'Search-heavy platform: title ≤ 20 Chinese characters (≈40 Latin), keyword first.' }, short: SHORT },
    read: 'manual',
  },
};

export const PLATFORM_IDS = Object.keys(PLATFORMS);

export function specFor(platform, kind) {
  const p = PLATFORMS[platform];
  if (!p) return null;
  return p.specs[kind] || p.specs[p.kinds[0]];
}

// Public (JSON-safe) view for the client.
export function publicPlatforms() {
  const out = {};
  for (const p of Object.values(PLATFORMS)) {
    out[p.id] = {
      id: p.id, name: p.name, short: p.short, color: p.color, glyph: p.glyph, group: p.group,
      followerWord: p.followerWord, kinds: p.kinds, handleHint: p.handleHint, read: p.read, specs: p.specs,
    };
  }
  return out;
}
