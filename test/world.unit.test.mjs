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
