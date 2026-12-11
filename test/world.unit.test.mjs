// Offline unit tests for server/world URL + number parsing. Run: node --test test/world.unit.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseUrl, normalizeHandle, sameHandle, profileUrl, parseCount, timeFromId, CAPS, PLATFORM_IDS } from '../server/world/index.js';

const pick = (o, keys) => (o ? Object.fromEntries(keys.filter((k) => o[k] !== undefined).map((k) => [k, o[k]])) : o);
const is = (url, expected, hint) => assert.deepEqual(pick(parseUrl(url, hint), Object.keys(expected)), expected, url);

test('parseUrl: youtube', () => {
  is('https://www.youtube.com/watch?v=dQw4w9WgXcQ', { platform: 'youtube', kind: 'post', id: 'dQw4w9WgXcQ', variant: 'video', url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ' });
  is('https://youtube.com/watch?v=dQw4w9WgXcQ&t=42s&list=PLx', { platform: 'youtube', kind: 'post', id: 'dQw4w9WgXcQ' });
  is('https://youtu.be/dQw4w9WgXcQ?si=abc123', { platform: 'youtube', kind: 'post', id: 'dQw4w9WgXcQ', url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ' });
  is('https://m.youtube.com/shorts/685V77JiHCg?feature=share', { platform: 'youtube', kind: 'post', id: '685V77JiHCg', variant: 'short', url: 'https://www.youtube.com/shorts/685V77JiHCg' });
  is('https://www.youtube.com/live/jfKfPfyJRdk', { platform: 'youtube', kind: 'post', id: 'jfKfPfyJRdk', variant: 'live' });
  is('https://www.youtube.com/embed/dQw4w9WgXcQ', { platform: 'youtube', kind: 'post', id: 'dQw4w9WgXcQ' });
  is('https://music.youtube.com/watch?v=dQw4w9WgXcQ', { platform: 'youtube', kind: 'post', id: 'dQw4w9WgXcQ' });
  is('https://www.youtube.com/@mkbhd', { platform: 'youtube', kind: 'profile', handle: 'mkbhd', url: 'https://www.youtube.com/@mkbhd' });
  is('youtube.com/@MKBHD/videos', { platform: 'youtube', kind: 'profile', handle: 'MKBHD' });
  is('https://www.youtube.com/channel/UCBJycsmduvYEL83R_U4JriQ/about', { platform: 'youtube', kind: 'profile', handle: 'UCBJycsmduvYEL83R_U4JriQ', id: 'UCBJycsmduvYEL83R_U4JriQ' });
  is('https://www.youtube.com/c/veritasium', { platform: 'youtube', kind: 'profile', handle: 'c/veritasium' });
  is('https://www.youtube.com/user/marquesbrownlee', { platform: 'youtube', kind: 'profile', handle: 'user/marquesbrownlee' });
  assert.equal(parseUrl('https://www.youtube.com/watch?v=short'), null);
  assert.equal(parseUrl('https://www.youtube.com/feed/trending'), null);
});

test('parseUrl: tiktok', () => {
  is('https://www.tiktok.com/@scout2015/video/6718335390845095173?lang=en', { platform: 'tiktok', kind: 'post', handle: 'scout2015', id: '6718335390845095173', url: 'https://www.tiktok.com/@scout2015/video/6718335390845095173' });
  is('https://www.tiktok.com/@Some.User/photo/7300000000000000000', { platform: 'tiktok', kind: 'post', handle: 'some.user', variant: 'photo' });
  is('https://www.tiktok.com/@scout2015', { platform: 'tiktok', kind: 'profile', handle: 'scout2015' });
  is('https://vm.tiktok.com/ZMabcdEF/', { platform: 'tiktok', kind: 'post', id: 'ZMabcdEF', short: true });
  is('https://www.tiktok.com/t/ZTabc123/', { platform: 'tiktok', kind: 'post', id: 'ZTabc123', short: true });
  assert.equal(parseUrl('https://www.tiktok.com/foryou'), null);
});

test('parseUrl: bilibili', () => {
  is('https://www.bilibili.com/video/BV1GJ411x7h7/?spm_id_from=333.1007', { platform: 'bilibili', kind: 'post', id: 'BV1GJ411x7h7', url: 'https://www.bilibili.com/video/BV1GJ411x7h7' });
  is('https://m.bilibili.com/video/BV1GJ411x7h7', { platform: 'bilibili', kind: 'post', id: 'BV1GJ411x7h7' });
  is('https://www.bilibili.com/video/av170001', { platform: 'bilibili', kind: 'post', id: 'av170001' });
  is('https://space.bilibili.com/2?spm=1', { platform: 'bilibili', kind: 'profile', handle: '2', url: 'https://space.bilibili.com/2' });
  is('https://m.bilibili.com/space/946974', { platform: 'bilibili', kind: 'profile', handle: '946974' });
  is('https://b23.tv/AbCd123', { platform: 'bilibili', kind: 'post', id: 'AbCd123', short: true });
  is('https://b23.tv/BV1GJ411x7h7', { platform: 'bilibili', kind: 'post', id: 'BV1GJ411x7h7', url: 'https://www.bilibili.com/video/BV1GJ411x7h7' });
  is('https://www.bilibili.com/opus/123456789012345678', { platform: 'bilibili', kind: 'post', variant: 'opus' });
  assert.equal(parseUrl('https://www.bilibili.com/v/popular/all'), null);
});

test('parseUrl: x / twitter', () => {
  is('https://x.com/jack/status/20', { platform: 'x', kind: 'post', handle: 'jack', id: '20', url: 'https://x.com/jack/status/20' });
  is('https://twitter.com/BarackObama/status/896523232098078720?s=20&t=xyz', { platform: 'x', kind: 'post', handle: 'barackobama', id: '896523232098078720', url: 'https://x.com/barackobama/status/896523232098078720' });
  is('https://mobile.twitter.com/jack/status/20/photo/1', { platform: 'x', kind: 'post', handle: 'jack', id: '20' });
  is('https://x.com/i/status/1585841080431321088', { platform: 'x', kind: 'post', id: '1585841080431321088', url: 'https://x.com/i/status/1585841080431321088' });
  assert.equal(parseUrl('https://x.com/i/status/1585841080431321088').handle, undefined);
  is('https://x.com/jack', { platform: 'x', kind: 'profile', handle: 'jack', url: 'https://x.com/jack' });
  is('twitter.com/@jack', { platform: 'x', kind: 'profile', handle: 'jack' });
  assert.equal(parseUrl('https://x.com/home'), null);
  assert.equal(parseUrl('https://x.com/search?q=creator'), null);
});

test('parseUrl: threads / bluesky', () => {
  is('https://www.threads.net/@zuck/post/CuVnRAwrYq8', { platform: 'threads', kind: 'post', handle: 'zuck', id: 'CuVnRAwrYq8' });
  is('https://www.threads.com/@Zuck/post/CuVnRAwrYq8?xmt=abc', { platform: 'threads', kind: 'post', handle: 'zuck', id: 'CuVnRAwrYq8' });
  is('https://threads.net/@zuck', { platform: 'threads', kind: 'profile', handle: 'zuck' });
  is('https://www.threads.net/t/CuVnRAwrYq8', { platform: 'threads', kind: 'post', id: 'CuVnRAwrYq8' });
  is('https://bsky.app/profile/bsky.app/post/3n4dna47nzk2g', { platform: 'bluesky', kind: 'post', handle: 'bsky.app', id: '3n4dna47nzk2g', url: 'https://bsky.app/profile/bsky.app/post/3n4dna47nzk2g' });
  is('https://bsky.app/profile/did:plc:z72i7hdynmk6r22z27h6tvur/post/3n4dna47nzk2g', { platform: 'bluesky', kind: 'post', handle: 'did:plc:z72i7hdynmk6r22z27h6tvur' });
  is('https://bsky.app/profile/Someone.bsky.social', { platform: 'bluesky', kind: 'profile', handle: 'someone.bsky.social' });
  assert.equal(parseUrl('https://bsky.app/search?q=x'), null);
});

test('parseUrl: substack / medium', () => {
  is('https://simonw.substack.com/p/a-web-app-for-running-live-transcription?utm_source=x', { platform: 'substack', kind: 'post', handle: 'simonw', id: 'a-web-app-for-running-live-transcription', url: 'https://simonw.substack.com/p/a-web-app-for-running-live-transcription' });
  is('https://simonw.substack.com/', { platform: 'substack', kind: 'profile', handle: 'simonw' });
  is('https://simonw.substack.com/archive', { platform: 'substack', kind: 'profile', handle: 'simonw' });
  is('https://open.substack.com/pub/simonw/p/some-post?r=1', { platform: 'substack', kind: 'post', handle: 'simonw', id: 'some-post' });
  is('https://substack.com/@simonw', { platform: 'substack', kind: 'profile', handle: 'simonw' });
  is('https://substack.com/@simonw/note/c-12345', { platform: 'substack', kind: 'post', variant: 'note' });
  assert.equal(parseUrl('https://www.lennysnewsletter.com/p/the-management-training-you-never'), null, 'custom domain needs a hint');
  is('https://www.lennysnewsletter.com/p/the-management-training-you-never', { platform: 'substack', kind: 'post', handle: 'www.lennysnewsletter.com', id: 'the-management-training-you-never' }, 'substack');
  is('https://www.lennysnewsletter.com/', { platform: 'substack', kind: 'profile', handle: 'www.lennysnewsletter.com' }, 'substack');

  is('https://medium.com/@ev/making-social-social-again-0126fa5c6ce8', { platform: 'medium', kind: 'post', handle: 'ev', id: '0126fa5c6ce8' });
  is('https://ev.medium.com/making-social-social-again-0126fa5c6ce8?source=rss', { platform: 'medium', kind: 'post', handle: 'ev', id: '0126fa5c6ce8', url: 'https://ev.medium.com/making-social-social-again-0126fa5c6ce8' });
  is('https://medium.com/@Ev', { platform: 'medium', kind: 'profile', handle: 'ev' });
  is('https://ev.medium.com/', { platform: 'medium', kind: 'profile', handle: 'ev' });
  is('https://medium.com/better-programming/some-title-here-abc123def456', { platform: 'medium', kind: 'post', handle: 'better-programming', id: 'abc123def456', variant: 'publication' });
  is('https://medium.com/better-programming', { platform: 'medium', kind: 'profile', handle: 'better-programming', variant: 'publication' });
  is('https://medium.com/p/0126fa5c6ce8', { platform: 'medium', kind: 'post', id: '0126fa5c6ce8' });
  is('https://blog.example.com/my-story-0126fa5c6ce8', { platform: 'medium', kind: 'post', id: '0126fa5c6ce8' }, 'medium');
});

test('parseUrl: instagram / rednote', () => {
  is('https://www.instagram.com/p/CuE2WNQs6vH/?igshid=abc', { platform: 'instagram', kind: 'post', id: 'CuE2WNQs6vH', variant: 'post', url: 'https://www.instagram.com/p/CuE2WNQs6vH/' });
  is('https://www.instagram.com/reel/CuE2WNQs6vH/', { platform: 'instagram', kind: 'post', id: 'CuE2WNQs6vH', variant: 'reel' });
  is('https://www.instagram.com/natgeo/reel/CuE2WNQs6vH/', { platform: 'instagram', kind: 'post', handle: 'natgeo', id: 'CuE2WNQs6vH' });
  is('https://instagram.com/NatGeo/', { platform: 'instagram', kind: 'profile', handle: 'natgeo', url: 'https://www.instagram.com/natgeo/' });
  assert.equal(parseUrl('https://www.instagram.com/explore/tags/art/'), null);
  is('https://www.xiaohongshu.com/explore/64a1b2c3000000001203abcd?xsec_token=zzz', { platform: 'rednote', kind: 'post', id: '64a1b2c3000000001203abcd', url: 'https://www.xiaohongshu.com/explore/64a1b2c3000000001203abcd' });
  is('https://www.xiaohongshu.com/discovery/item/64a1b2c3000000001203abcd', { platform: 'rednote', kind: 'post', id: '64a1b2c3000000001203abcd' });
  is('https://www.xiaohongshu.com/user/profile/5ff0e6410000000001008400', { platform: 'rednote', kind: 'profile', handle: '5ff0e6410000000001008400' });
  is('http://xhslink.com/a/AbCdEf', { platform: 'rednote', kind: 'post', id: 'AbCdEf', short: true });
  is('https://www.rednote.com/explore/64a1b2c3000000001203abcd', { platform: 'rednote', kind: 'post', id: '64a1b2c3000000001203abcd' });
});

test('parseUrl: junk never throws', () => {
  for (const junk of [null, undefined, 42, {}, '', '   ', 'not a url', 'hello world.com/x', 'https://', 'https://example.com/whatever', 'javascript:alert(1)', 'ftp://youtube.com/watch?v=dQw4w9WgXcQ', 'https://youtube.com.evil.example/watch?v=dQw4w9WgXcQ', 'https://notyoutube.com/@x']) {
    assert.equal(parseUrl(junk), null, String(junk));
  }
});

test('normalizeHandle', () => {
  assert.equal(normalizeHandle('youtube', '@mkbhd'), 'mkbhd');
  assert.equal(normalizeHandle('youtube', ' https://www.youtube.com/@mkbhd/videos '), 'mkbhd');
  assert.equal(normalizeHandle('youtube', 'UCBJycsmduvYEL83R_U4JriQ'), 'UCBJycsmduvYEL83R_U4JriQ');
  assert.equal(normalizeHandle('x', '@Jack'), 'jack');
  assert.equal(normalizeHandle('x', 'https://twitter.com/Jack'), 'jack');
  assert.equal(normalizeHandle('bluesky', 'Someone'), 'someone.bsky.social');
  assert.equal(normalizeHandle('bluesky', '@bsky.app'), 'bsky.app');
  assert.equal(normalizeHandle('bluesky', 'https://bsky.app/profile/bsky.app'), 'bsky.app');
  assert.equal(normalizeHandle('bilibili', 'https://space.bilibili.com/946974'), '946974');
  assert.equal(normalizeHandle('bilibili', 'UID:946974'), '946974');
  assert.equal(normalizeHandle('bilibili', 'somename'), null);
  assert.equal(normalizeHandle('substack', 'simonw.substack.com'), 'simonw');
  assert.equal(normalizeHandle('substack', 'https://simonw.substack.com/archive'), 'simonw');
  assert.equal(normalizeHandle('substack', 'www.lennysnewsletter.com'), 'www.lennysnewsletter.com');
  assert.equal(normalizeHandle('substack', 'https://www.lennysnewsletter.com/'), 'www.lennysnewsletter.com');
  assert.equal(normalizeHandle('medium', 'https://ev.medium.com'), 'ev');
  assert.equal(normalizeHandle('medium', '@Ev'), 'ev');
  assert.equal(normalizeHandle('tiktok', 'https://www.tiktok.com/@Scout2015'), 'scout2015');
  assert.equal(normalizeHandle('instagram', 'instagram.com/NatGeo/'), 'natgeo');
  assert.equal(normalizeHandle('threads', '@Zuck'), 'zuck');
  assert.equal(normalizeHandle('rednote', 'https://www.xiaohongshu.com/user/profile/5ff0e6410000000001008400'), '5ff0e6410000000001008400');
  assert.equal(normalizeHandle('youtube', ''), null);
  assert.equal(normalizeHandle('youtube', null), null);
  assert.equal(normalizeHandle('myspace', 'tom'), null);
  assert.equal(normalizeHandle('x', 'https://www.youtube.com/@mkbhd'), null, 'URL of another platform is not a handle');
});

test('sameHandle + profileUrl', () => {
  assert.ok(sameHandle('youtube', '@MKBHD', 'https://www.youtube.com/@mkbhd'));
  assert.ok(sameHandle('bluesky', 'someone', 'Someone.bsky.social'));
  assert.ok(!sameHandle('x', 'jack', 'jill'));
  assert.ok(!sameHandle('x', '', ''));
  assert.equal(profileUrl('youtube', '@mkbhd'), 'https://www.youtube.com/@mkbhd');
  assert.equal(profileUrl('youtube', 'UCBJycsmduvYEL83R_U4JriQ'), 'https://www.youtube.com/channel/UCBJycsmduvYEL83R_U4JriQ');
  assert.equal(profileUrl('substack', 'simonw'), 'https://simonw.substack.com');
  assert.equal(profileUrl('substack', 'www.lennysnewsletter.com'), 'https://www.lennysnewsletter.com');
  assert.equal(profileUrl('bilibili', '2'), 'https://space.bilibili.com/2');
  assert.equal(profileUrl('x', '@jack'), 'https://x.com/jack');
});

test('parseCount', () => {
  assert.equal(parseCount('1.2M subscribers'), 1_200_000);
  assert.equal(parseCount('21.5M subscribers'), 21_500_000);
  assert.equal(parseCount('233K subscribers'), 233_000);
  assert.equal(parseCount('1.8K videos'), 1800);
  assert.equal(parseCount('12.3万'), 123_000);
  assert.equal(parseCount('12.3万粉丝'), 123_000);
  assert.equal(parseCount('1.5亿'), 150_000_000);
  assert.equal(parseCount('3千'), 3000);
  assert.equal(parseCount('10w'), 100_000);
  assert.equal(parseCount('1,234,567 views'), 1_234_567);
  assert.equal(parseCount('1.2 million subscribers'), 1_200_000);
  assert.equal(parseCount('2 billion'), 2_000_000_000);
  assert.equal(parseCount('200+'), 200);
  assert.equal(parseCount('2K+'), 2000);
  assert.equal(parseCount('987'), 987);
  assert.equal(parseCount(4321.4), 4321);
  assert.equal(parseCount('12 members'), 12, '"m" of a word is not a unit');
  assert.equal(parseCount('5 bananas'), 5);
  assert.equal(parseCount('No subscribers'), null);
  assert.equal(parseCount(''), null);
  assert.equal(parseCount(null), null);
});

test('timeFromId decodes publish time from post ids', () => {
  assert.equal(timeFromId('x', '896523232098078720').slice(0, 10), '2017-08-13');
  assert.equal(timeFromId('x', '20'), undefined, 'pre-snowflake ids carry no time');
  assert.equal(timeFromId('tiktok', '6718335390845095173').slice(0, 7), '2019-07');
  assert.equal(timeFromId('rednote', '64a1b2c3000000001203abcd').slice(0, 7), '2023-07');
  assert.match(timeFromId('instagram', 'CuE2WNQs6vH') || '', /^2023-/);
  assert.equal(timeFromId('youtube', 'dQw4w9WgXcQ'), undefined);
  assert.equal(timeFromId('x', 'garbage'), undefined);
});

test('CAPS covers every platform honestly', () => {
  assert.deepEqual(Object.keys(CAPS).sort(), [...PLATFORM_IDS].sort());
  for (const [id, c] of Object.entries(CAPS)) {
    for (const k of ['verifyPost', 'postStats', 'profileStats', 'recentPosts']) assert.equal(typeof c[k], 'boolean', `${id}.${k}`);
    assert.ok(c.note.length > 20, `${id}.note`);
  }
  for (const closed of ['instagram', 'threads', 'rednote']) assert.equal(CAPS[closed].verifyPost, false);
});

// ---------------- radar: safety net, niche config and pairing (pure — no network) ----------------
import * as world from '../server/world/index.js';
import { isGrim, grimWhy, isJunkTitle, textWeight, capPerAuthor, hasStaleDate, ageDaysOf } from '../server/world/safety.js';
import { NICHES, NICHE_CHANNELS, SUBSTACK_PUBS, LONGFORM_SHARE, HN_QUERIES, DEVTO_TAGS, BILI_NICHE, BILI_RANK_IDS } from '../server/world/niches.js';
import { YT_SEED } from '../server/world/youtube-seed.js';
import { biliClassify, biliPickUser } from '../server/world/bilibili.js';
import { laneOf } from '../server/world/http.js';
import { fitItem, validPairs, pickPairs, orderTrends, hnMatches, biliOnNiche } from '../server/world/trends.js';
import * as awaitCrypto from 'node:crypto';

test('isGrim: violence / sexual / crime / self-harm in English and Chinese', () => {
  for (const bad of [
    'Man shot dead outside shopping mall', 'Teacher arrested after school incident', 'The murder that shocked a small town', 'Leaked nudes of a streamer',
    'Singer dies at 54', 'My suicide attempt story', 'Best porn sites ranked', 'He was sentenced to 20 years',
    '男子持刀砍人致3死', '女星被曝性侵丑闻', '一家三口遇难', '网红自杀身亡', '特大诈骗案告破', '男子吸毒被捕',
  ]) assert.equal(isGrim(bad), true, bad);
  assert.equal(grimWhy('My suicide attempt story'), 'selfharm');
  assert.equal(grimWhy('女星被曝性侵丑闻'), 'sexual');
});

test('isGrim: politically sensitive Chinese topics', () => {
  for (const bad of ['习近平将赴美国出席G20峰会', '湖北原省长王晓东被双开', '哔哩哔哩被约谈', '台海局势最新消息', '特朗普宣布新关税', '外交部回应记者提问', '金砖国家治国理政研讨会举办']) {
    assert.equal(grimWhy(bad), 'politics', bad);
  }
});

test('isGrim: ordinary creator titles pass', () => {
  for (const ok of [
    'How I Edit My Videos in 10 Minutes', 'The nude lipstick that suits everyone', 'Killer abs in 10 minutes? Not quite', 'Why Tetris is to die for',
    'I Tried Every Budget Phone', 'The best sourdough of my life', 'Dead simple CSS grid layouts',
    '新手化妆教程：五分钟出门妆', '年轻生活的一天vlog', '道德绑架有多可怕？聊聊人际边界', '四川普通话挑战', '这家火锅太好吃了', '微信双开教程', '朝鲜冷面做法', '遇到大麻烦了怎么办',
    '', null, undefined,
  ]) assert.equal(isGrim(ok), false, String(ok));
});

test('isJunkTitle drops emoji-only / shortcode-only / too-short titles', () => {
  for (const junk of [':neocat_woozy:', ':blobcat: :blobcat:', '🔥🔥🔥', '#shorts #funny', 'ok', 'https://example.com/a/b/c', '我爱上班', '']) assert.equal(isJunkTitle(junk), true, junk);
  for (const fine of ['A real title here', '鸣潮年度篇章前瞻', 'Why I quit my job :tada:']) assert.equal(isJunkTitle(fine), false, fine);
  assert.equal(textWeight(':neocat_woozy:'), 0);
  assert.ok(textWeight('五个字标题') >= 10, 'a CJK character counts double');
});

test('capPerAuthor / hasStaleDate / ageDaysOf', () => {
  const items = ['a', 'a', 'a', 'a', 'b', 'A', 'b'].map((author, i) => ({ author, i }));
  assert.deepEqual(capPerAuthor(items, 3).map((x) => x.i), [0, 1, 2, 4, 6]);
  const now = Date.parse('2026-12-11T00:00:00Z');
  assert.equal(hasStaleDate('Best phones of 2021', '2021-11-01T00:00:00Z', now), true);
  assert.equal(hasStaleDate('Best phones of 2021', undefined, now), true);
  assert.equal(hasStaleDate('What 2008 taught us about money', '2026-11-01T00:00:00Z', now), false, 'a fresh piece about an old year is fine');
  assert.equal(hasStaleDate('Best phones of 2026', '2024-01-01T00:00:00Z', now), false);
  assert.equal(ageDaysOf('2026-12-01T00:00:00Z', now), 10);
  assert.equal(ageDaysOf('nope', now), undefined);
});

test('world exports the safety filter', () => {
  assert.equal(typeof world.isGrim, 'function');
  assert.equal(world.isGrim('台独'), true);
  assert.equal(world.isGrim('My cozy desk setup tour'), false);
  for (const fn of ['getTrends', 'getHits', 'getGutPairs', 'suggest', 'fetchPost', 'fetchProfile', 'fetchRecentPosts', 'parseUrl']) assert.equal(typeof world[fn], 'function', fn);
  assert.deepEqual(world.NICHES, NICHES);
});

test('niche config: every niche has verified seeds', () => {
  assert.equal(NICHES.length, 18);
  for (const n of NICHES) {
    assert.ok(NICHE_CHANNELS[n]?.length >= 4, `${n} channels`);
    for (const h of NICHE_CHANNELS[n]) assert.ok(YT_SEED[h.toLowerCase()]?.channelId, `${n}: @${h} is not in youtube-seed.js`);
    assert.equal(new Set(NICHE_CHANNELS[n].map((h) => h.toLowerCase())).size, NICHE_CHANNELS[n].length, `${n} has duplicate channels`);
    assert.ok(SUBSTACK_PUBS[n]?.length >= 2, `${n} newsletters`);
    for (const p of SUBSTACK_PUBS[n]) assert.ok(p.h && p.name, `${n} newsletter entry`);
    assert.ok(LONGFORM_SHARE[n] > 0 && LONGFORM_SHARE[n] <= 0.5, `${n} long-form share`);
    const b = BILI_NICHE[n];
    assert.ok(b && b.label && b.cats instanceof RegExp && b.kw instanceof RegExp && Array.isArray(b.search) && Array.isArray(b.rank), `${n} bilibili config`);
    assert.ok(n === 'general' || b.search.length >= 4, `${n} bilibili keywords`);
    for (const rid of b.rank) assert.ok(Object.values(BILI_RANK_IDS).includes(rid), `${n} uses a live ranking id`);
  }
  assert.ok(SUBSTACK_PUBS.writing.length >= 10 && SUBSTACK_PUBS.science.length >= 9, 'writing + science lean on long-form');
  assert.ok(LONGFORM_SHARE.writing >= 0.4 && LONGFORM_SHARE.science >= 0.35);
  // Hacker News / DEV are a tech crowd: only these niches may use them
  assert.deepEqual(Object.keys(HN_QUERIES).sort(), ['ai', 'business', 'science', 'tech']);
  assert.deepEqual(Object.keys(DEVTO_TAGS).sort(), ['ai', 'business', 'science', 'tech']);
  assert.ok(!HN_QUERIES.science.includes(''), 'science only gets science queries, never the front page');
});

test('biliOnNiche + hnMatches keep sources on-niche', () => {
  assert.equal(biliOnNiche('beauty', { title: '随便聊聊', cat: '美妆', main: '时尚美妆' }), true);
  assert.equal(biliOnNiche('beauty', { title: '五分钟底妆教程', cat: '日常' }), true);
  assert.equal(biliOnNiche('beauty', { title: '原神新角色实机演示', cat: '手机游戏', main: '游戏' }), false);
  assert.equal(biliOnNiche('gaming', { title: '原神新角色实机演示', cat: '手机游戏', main: '游戏' }), true);
  assert.equal(biliOnNiche('general', { title: '任何视频' }), true);
  assert.equal(hnMatches('AI', 'AI is forcing us to pay off technical debt'), true);
  assert.equal(hnMatches('AI', 'Reverse engineering my Coway air purifier'), false);
  assert.equal(hnMatches('physics', 'Physicists trap a single antimatter particle'), true);
  assert.equal(hnMatches('', 'anything'), true);
});

test('biliClassify + biliPickUser: what a player may paste for a Bilibili rival', () => {
  assert.deepEqual(biliClassify('946974'), { kind: 'mid', mid: '946974' });
  assert.deepEqual(biliClassify('UID: 946974'), { kind: 'mid', mid: '946974' });
  assert.deepEqual(biliClassify('https://space.bilibili.com/546195?spm_id_from=333'), { kind: 'mid', mid: '546195' });
  assert.equal(biliClassify('BV1GJ411x7h7').kind, 'video');
  assert.equal(biliClassify('https://www.bilibili.com/video/BV1GJ411x7h7/').parsed.id, 'BV1GJ411x7h7');
  assert.equal(biliClassify('【标题】 https://www.bilibili.com/video/BV1GJ411x7h7 快来看').kind, 'video');
  assert.deepEqual(biliClassify('@老番茄'), { kind: 'name', name: '老番茄' });
  assert.equal(biliClassify('https://example.com/x').kind, 'bad-url');
  assert.equal(biliClassify('').kind, 'none');
  const users = [{ mid: '1', name: '老番茄', followers: 10 }, { mid: '2', name: '老番茄', followers: 999 }, { mid: '3', name: '老番茄的小号' }];
  assert.equal(biliPickUser('老番茄', users).mid, '2', 'exact name → the biggest account');
  assert.equal(biliPickUser('番茄', users), null, 'ambiguous → ask for a link');
  assert.equal(biliPickUser('王刚', [], [{ author: '王刚', mid: '9' }, { author: '王刚', mid: '9' }]).mid, '9');
  assert.equal(biliPickUser('', users), null);
});

test('laneOf groups hosts into per-site lanes', () => {
  assert.equal(laneOf('https://simonw.substack.com/api/v1/archive'), 'substack');
  assert.equal(laneOf('https://api.bilibili.com/x/web-interface/popular'), 'bilibili');
  assert.equal(laneOf('https://www.youtube.com/feeds/videos.xml'), 'youtube');
  assert.equal(laneOf('https://dev.to/api/articles'), 'dev.to');
  assert.equal(laneOf('not a url'), 'default');
});

const fake = (n, value, extra = {}) => ({ id: `id${n}`, source: 'youtube', sourceLabel: 'YouTube', kind: 'video', title: `Video number ${n} with a real title`, url: `https://example.test/${n}`, author: 'Chan', metricLabel: 'views', metricValue: value, ...extra });

test('fitItem applies the safety net to radar items', () => {
  assert.equal(fitItem(fake(1, 10)), true);
  assert.equal(fitItem(fake(1, 10, { title: ':neocat_woozy:' })), false);
  assert.equal(fitItem(fake(1, 10, { title: 'The murder case nobody solved' })), false);
  assert.equal(fitItem(fake(1, 10, { blurb: '男子持刀砍人' })), false);
  assert.equal(fitItem({ ...fake(1, 10), kind: 'topic', title: 'nvda' }), true, 'topics may be short');
  assert.equal(fitItem(fake(1, 10, { title: 'Best budget phones of 2019', publishedAt: '2019-05-01T00:00:00Z' })), false);
});

test('validPairs: a real gap (1.4x) but not an absurd one (30x)', () => {
  const items = [fake(1, 10000), fake(2, 12000), fake(3, 30000), fake(4, 500000), fake(5, 0)];
  const pairs = validPairs(items).map(([a, b]) => `${a.id}-${b.id}`);
  assert.deepEqual(pairs, ['id1-id3', 'id2-id3', 'id3-id4']);
  assert.equal(validPairs([fake(1, 10000), { ...fake(2, 30000), title: 'Video number 1 with a real title' }]).length, 0, 'same title twice is not a question');
  assert.equal(validPairs([fake(1, 100), fake(2, 300)]).length, 0, 'a winner under 5,000 views is too small a sample to learn from');
});

test('pickPairs: family shares, no repeats, recently served pairs avoided', () => {
  const group = (key, fam, base) => ({ key, fam, weight: 2, sameAuthor: true, context: key, items: [1, 2, 4, 8, 16, 32].map((m, i) => fake(`${key}${i}`, base * m)) });
  const groups = [group('v1', 'video', 100000), group('v2', 'video', 70000), group('v3', 'video', 900000), group('l1', 'longform', 10000), group('l2', 'longform', 33000)];
  const picked = pickPairs(groups, 8, { shares: { video: 0.5, longform: 0.5 } });
  assert.equal(picked.length, 8);
  const urls = picked.flatMap((p) => [p.a.url, p.b.url]);
  assert.equal(new Set(urls).size, urls.length, 'no item appears twice in one deal');
  for (const p of picked) {
    assert.equal(p.a.id.slice(0, 4), p.b.id.slice(0, 4), 'pairs never cross groups');
    const r = Math.max(p.a.metricValue, p.b.metricValue) / Math.min(p.a.metricValue, p.b.metricValue);
    assert.ok(r >= 1.4 && r <= 30);
  }
  assert.equal(picked.filter((p) => p.group.fam === 'longform').length, 4, 'long-form gets its share');
  assert.equal(pickPairs(groups, 6, { shares: { video: 1 } }).every((p) => p.group.fam === 'video'), true, 'a family with no share is never used');
  const one = [group('solo', 'video', 100000)];
  const first = pickPairs(one, 1, { shares: { video: 1 } })[0];
  const id = (p) => [p.a.url, p.b.url].sort().join('|');
  const all = validPairs(one[0].items);
  const seenIds = new Set(); // mark everything except one pair as recently served
  const { createHash } = awaitCrypto;
  const hash = (a, b) => createHash('sha1').update([a.url, b.url].sort().join('|')).digest('base64url').slice(0, 10);
  const keep = all[3];
  for (const [a, b] of all) if (a !== keep[0] || b !== keep[1]) seenIds.add(hash(a, b));
  const next = pickPairs(one, 1, { shares: { video: 1 }, seen: seenIds })[0];
  assert.equal(id(next), id({ a: keep[0], b: keep[1] }), 'the unseen pair is preferred');
  assert.ok(first);
});

test('orderTrends: niche items first, general items after and marked', () => {
  const niche = [{ weight: 2, items: Array.from({ length: 30 }, (_, i) => fake(`n${i}`, 100 - i, { general: false })) }];
  const general = [{ weight: 1, items: Array.from({ length: 30 }, (_, i) => ({ ...fake(`g${i}`, 50 - i), title: `General topic ${i}`, kind: 'topic', general: true })) }];
  const out = orderTrends(niche, general, 20);
  assert.equal(out.length, 20);
  const firstGeneral = out.findIndex((x) => x.general);
  assert.equal(firstGeneral, 13, 'about two thirds niche');
  assert.ok(out.slice(firstGeneral).every((x) => x.general), 'no niche item after the first general one');
  assert.equal(orderTrends(niche, [], 20).length, 20, 'niche fills the list when no board answers');
  assert.equal(orderTrends([{ weight: 1, items: niche[0].items.slice(0, 3) }], general, 20).filter((x) => !x.general).length, 3);
});

test('short-video players are recognised by their platforms; Shorts pairs get their own share of the deal', async () => {
  const { wantsShortVideo, wantsShortText } = await import('../server/world/trends.js');
  assert.equal(wantsShortVideo(['tiktok', 'youtube']), true);
  assert.equal(wantsShortVideo(['instagram']), true);
  assert.equal(wantsShortVideo(['youtube', 'substack']), false);
  assert.equal(wantsShortVideo(undefined), false);
  assert.equal(wantsShortText(['tiktok']), false);
  // two channels, each with a long-form group and a Shorts group: a clips share of 0.5 deals about half the pairs from Shorts
  const item = (g, i, v) => ({ id: `${g}${i}`, url: `https://y/${g}/${i}`, title: `Title number ${i} of group ${g} long enough`, metricValue: v, metricLabel: 'views', ageDays: 30 + i, publishedAt: new Date(Date.now() - (30 + i) * 864e5).toISOString(), source: 'youtube', kind: 'video' });
  const grp = (key, fam) => ({ key, fam, weight: 3, sameAuthor: true, context: key, items: [10, 9, 8, 7, 6, 5].map((k, i) => item(key, i, k * 20000 * (i + 1))) });
  const groups = [grp('a|latest', 'video'), grp('b|latest', 'video'), grp('a|shorts', 'clips'), grp('b|shorts', 'clips')];
  const picked = pickPairs(groups, 8, { shares: { clips: 0.5, video: 0.5 }, perGroup: 3, rnd: () => 0.42 });
  const clips = picked.filter((p) => p.group.fam === 'clips').length;
  assert.ok(picked.length >= 6, `dealt ${picked.length}`);
  assert.ok(clips >= 2 && clips <= picked.length - 2, `${clips} of ${picked.length} from Shorts`);
});

test('skeletonOf reads the structure of an essay: sections, paragraph sizes, first figure, first and last line', () => {
  const para = (n, extra = '') => `<p>${Array.from({ length: n }, (_, i) => `word${i}`).join(' ')}. ${extra}</p>`;
  const html = `<figure><img src="x"><figcaption>ignored caption words here</figcaption></figure>
    <p>The world burns 100 million barrels of oil a day. Almost nobody can say where it goes.</p>${para(40)}
    <h2>How a refinery works</h2>${para(120)}${para(60, 'See <a href="https://e.x/a">this</a> and <a href="https://e.x/b">that</a>.')}
    <p><strong>II.</strong></p>${para(30)}<blockquote><p>A quoted line of some length sits here.</p></blockquote>
    <div class="subscription-widget"><p>Thanks for reading! Subscribe for free.</p></div>
    <p>So what does it mean for you? It takes a vast complex of refineries to make that possible.</p>`;
  const k = world.skeletonOf(html);
  assert.equal(k.images, 1);
  assert.equal(k.subheads, 2, 'an h2 and a bold numeral both open a section');
  assert.equal(k.sections.length, 3);
  assert.equal(k.sections[0].heading, null);
  assert.equal(k.sections[1].heading, 'How a refinery works');
  assert.ok(k.sections[1].words >= 180 && k.sections[1].words <= 200, `section words ${k.sections[1].words}`);
  assert.match(k.opening, /^The world burns 100 million barrels/);
  assert.match(k.closing, /refineries to make that possible\.$/);
  assert.equal(k.firstFigurePct, 0, 'the first figure is in the first paragraph');
  assert.equal(k.links, 2); assert.equal(k.quotes, 1); assert.equal(k.questions, 1);
  assert.ok(!JSON.stringify(k).includes('Subscribe'), 'newsletter boilerplate is not part of the essay');
  assert.ok(k.words > 250 && k.longestPara >= 120 && k.medianPara > 0);
  assert.equal(world.skeletonOf('<div>no paragraphs</div>'), null);
});

test('bench: search terms come from the topic first, acronyms keep their capitals, one generic shared word is not a match', async () => {
  const { benchTerms, benchMatch, benchWords } = await import('../server/world/trends.js');
  const terms = benchTerms('A brain scan can find amyloid years before symptoms. Here is what it cannot tell you', 'what an amyloid PET scan can and cannot tell you');
  const words = terms.map((t) => t.k);
  assert.equal(words[0], 'pet'); assert.ok(words.includes('amyloid')); assert.ok(!words.includes('cannot') && !words.includes('what'));
  assert.ok(terms.find((t) => t.k === 'pet').acro, 'PET is an acronym');
  const m = (title) => benchMatch(terms, title).map((t) => t.k);
  assert.deepEqual(m('FindMyCat – Open-Source Pet Tracker'), [], 'PET is not "pet"');
  assert.deepEqual(m('Tau PET imaging beats amyloid-based approach'), ['pet', 'amyloid']);
  // short words match whole, long ones on their stem, and one root is one term
  const t2 = benchTerms('How I cut my LLM bill from $310 to $90 a month', 'llm costs');
  const m2 = (title) => benchMatch(t2, title).map((t) => t.k);
  assert.deepEqual(m2('Today a company sold $81 billion in shares'), []);
  assert.ok(m2('New LLM optimization technique slashes memory costs').includes('llm'));
  const w3 = benchWords('The 50/30/20 budget is broken for renters', 'budgeting on rent');
  assert.equal(w3.filter((w) => w.startsWith('budget')).length, 1, JSON.stringify(w3));
  assert.deepEqual(benchWords('I did it and you can too', ''), []);
});
