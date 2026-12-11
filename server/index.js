// CreatorSim server: static client + JSON API. The engine holds the rules; this
// file is the bridge between the engine and the real internet (server/world).
import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Store } from './store.js';
import { newPlayer, act, view, SPRINT, FIGHT, CALLS, XRAY_BUCKETS, GUT_LADDER, GUT_HINT_COST, CLAIM_XP, WAIVE_MAX, SET_REWARDS } from './engine/index.js';
import { publicPlatforms, PLATFORMS, KINDS } from './content/platforms.js';
import { NICHES, ARCHETYPES, THEMES, SHOP, WHY_TAGS, PREFLIGHT, RARITY, SKILLS, PRODUCTION, DAILY_CHEST, ENCORE_CHEST } from './content/game.js';
import { ALL_CARDS, ANGLE_TEMPLATES } from './content/index.js';
import * as SC from './engine/scoring.js';
import { HOOK_TYPES, HOOK_TYPE_GUIDE, PACKAGE_FIELDS, classifyHook } from './engine/scoring.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');
const PUBLIC = path.join(ROOT, 'public');
const PORT = Number(process.env.PORT || 4173);
const DATA = process.env.CREATORSIM_DATA || path.join(ROOT, 'data');
const store = new Store(DATA);

let world;
try { world = await import('./world/index.js'); } catch (e) {
  console.error('[world] real-platform module failed to load:', e.message);
  const off = async () => ({ ok: false, error: 'Real-platform module unavailable.' });
  world = { CAPS: {}, parseUrl: () => null, normalizeHandle: (p, h) => String(h || '').replace(/^@/, ''), sameHandle: (p, a, b) => String(a).toLowerCase() === String(b).toLowerCase(), fetchPost: off, fetchProfile: off, fetchRecentPosts: off, getTrends: off, getHits: off, getGutPairs: off, suggest: off, isGrim: () => false };
}

const META = {
  platforms: publicPlatforms(), kinds: KINDS, niches: NICHES, archetypes: ARCHETYPES, themes: THEMES, shop: SHOP, whyTags: WHY_TAGS,
  preflight: PREFLIGHT, rarity: RARITY, skills: SKILLS, cards: ALL_CARDS, hookTypes: HOOK_TYPES, hookGuide: HOOK_TYPE_GUIDE, packageFields: PACKAGE_FIELDS,
  angles: ANGLE_TEMPLATES, sprint: SPRINT, fight: FIGHT, calls: CALLS, gutLadder: GUT_LADDER, gutHintCost: GUT_HINT_COST, claimXp: CLAIM_XP, waiveMax: WAIVE_MAX, setRewards: SET_REWARDS, xrayBuckets: XRAY_BUCKETS.map(({ id, label }) => ({ id, label })), production: PRODUCTION, dailyChest: DAILY_CHEST, encoreChest: ENCORE_CHEST, grades: [['S', 91], ['A', 80], ['B', 68], ['C', 55]], caps: world.CAPS, composeText: Object.fromEntries(Object.values(PLATFORMS).map((p) => [p.id, p.compose('__TEXT__')])),
};

const uerr = (message, status = 400) => Object.assign(new Error(message), { user: true, status });
const ctx = () => ({ now: Date.now(), rng: Math.random });
const langOf = (S) => S.profile.lang || 'en';

// One live object per player: every request mutates the same state, so a slow network
// call in one request (ship verify, sync) can never overwrite another request's save.
const live = new Map();
function getPlayer(pid) {
  let S = live.get(pid);
  if (!S) { S = store.load(pid); if (!S) throw uerr('Unknown player. Start a new game.', 404); live.set(pid, S); if (live.size > 500) live.delete(live.keys().next().value); }
  return S;
}
function run(S, action) {
  const c = ctx(); const out = act(S, action, c); store.save(S);
  if (action.type === 'session.end') { const s = S.sessions[S.sessions.length - 1]; store.appendLog('sessions.jsonl', { pid: S.id, name: S.profile.name, start: s.start, end: s.end, minutes: Math.round((s.end - s.start) / 6000) / 10, activeMinutes: s.activeMin || 0, actions: s.actions, xp: (s.xpEnd ?? S.xp) - s.xpStart, level: S.level, reason: s.reason }); }
  return out;
}
const pack = (S, events = [], extra = {}) => ({ ok: true, state: S, view: view(S, ctx()), events, ...extra });

// ---------- real-world bridges ----------
async function linkAccount(S, a, events) {
  const P = PLATFORMS[a.platform]; if (!P) throw uerr('Unknown platform.');
  const raw = String(a.handle || '').trim(); if (!raw) throw uerr('Enter your handle or profile URL.');
  const handle = world.normalizeHandle(P.id, raw) || raw.replace(/^@/, '');
  let profile = null; let note = null;
  const res = await world.fetchProfile(P.id, raw);
  if (res.ok) profile = res; else note = res.manualOnly ? `${P.name} doesn't expose public numbers — you'll log them by hand (takes 5 seconds).` : `Couldn't read that ${P.name} profile right now (${res.error}). Linked anyway — you can log numbers by hand.`;
  if (!profile && (a.followers === undefined || a.followers === '' || a.followers === null) && !a.confirmManual) return { needManual: true, note, handle };
  const out = run(S, { type: a.rival ? 'rival.add' : 'platform.link', platform: P.id, handle: profile?.handle || handle, profile, followers: a.followers });
  events.push(...out.events);
  if (!a.rival && profile) {
    const rec = await world.fetchRecentPosts(P.id, profile, 15);
    if (rec.ok && rec.items?.length) run(S, { type: 'platform.update', platform: P.id, catalog: rec.items, posts: profile.posts });
  }
  if (a.rival && profile && out.result?.rivalId) {
    const rec = await world.fetchRecentPosts(P.id, profile, 8);
    if (rec.ok) run(S, { type: 'rival.update', id: out.result.rivalId, recent: rec.items });
  }
  return { note, profile: profile ? { name: profile.name, followers: profile.followers, handle: profile.handle } : null };
}

async function shipPiece(S, a, events) {
  const p = S.pieces.find((x) => x.id === a.id); if (!p) throw uerr('That piece no longer exists.');
  const P = PLATFORMS[p.platform];
  const url = String(a.url || '').trim(); if (!/^https?:\/\//i.test(url)) throw uerr('Paste the full link to your live post (starting with https://).');
  const parsed = world.parseUrl(url, p.platform);
  if (parsed && parsed.platform !== p.platform) throw uerr(`That's a ${PLATFORMS[parsed.platform]?.name || parsed.platform} link, but this piece was made for ${P.name}. Remix it for that platform, or paste the ${P.name} link.`);
  if (parsed && parsed.kind === 'profile') throw uerr('That\'s a profile link. Paste the link to the post itself.');
  if (!parsed && p.platform !== 'substack') throw uerr(`That doesn't look like a ${P.name} post link.`);
  const caps = world.CAPS[p.platform] || {};
  let post = null; let note = null;
  const res = await world.fetchPost(url, p.platform);
  if (res.ok) {
    post = res;
    const linked = S.platforms[p.platform];
    const author = res.author?.handle;
    if (linked && author && !world.sameHandle(p.platform, linked.handle, author) && !(linked.externalId && res.author?.id && linked.externalId === res.author.id) && !(linked.name && res.author?.name && linked.name.toLowerCase() === res.author.name.toLowerCase())) {
      throw uerr(`That post is by ${author}, but your linked ${P.name} account is ${linked.handle}. Ship your own work — or re-link the right account in Channels.`);
    }
  } else if (caps.verifyPost && !res.manualOnly) {
    throw uerr(`Couldn't find a live post at that link (${res.error}). Check the URL, make sure the post is public, then try again.`);
  } else {
    note = `${P.name} can't be read from outside, so this ship is on your honor. Log its numbers by hand when you check in.`;
  }
  const out = run(S, { type: 'piece.ship', id: p.id, url: parsed?.url || url, post, publishedAt: post ? null : (res.publishedAt || null) });
  events.push(...out.events);
  // Only after the ship is accepted: link the account the post proved is theirs.
  if (post && !S.platforms[p.platform] && post.author?.handle) {
    try { const r = await linkAccount(S, { platform: p.platform, handle: post.author.url || post.author.handle, confirmManual: true }, events); if (r?.profile) note = `Linked your ${P.name} account (${r.profile.handle}) automatically.`; } catch { /* linking is a bonus */ }
  }
  return { note, verified: !!post };
}

async function syncAll(S, events) {
  const report = [];
  const jobs = [];
  for (const L of Object.values(S.platforms)) {
    jobs.push((async () => {
      const P = PLATFORMS[L.platform];
      const res = await world.fetchProfile(L.platform, L.url || L.handle);
      if (!res.ok || typeof res.followers !== 'number') { report.push({ platform: L.platform, ok: false, manual: true, note: res.ok ? 'No public follower count — log it by hand.' : (res.manualOnly ? 'Log numbers by hand.' : res.error) }); return; }
      const rec = await world.fetchRecentPosts(L.platform, res, 15);
      const out = run(S, { type: 'platform.update', platform: L.platform, followers: res.followers, posts: res.posts, catalog: rec.ok ? rec.items : undefined, source: 'sync' });
      events.push(...out.events); report.push({ platform: L.platform, ok: true, followers: res.followers, name: P.name });
    })());
  }
  for (const p of S.pieces.filter((x) => x.status === 'shipped' && x.url && x.verified).slice(0, 12)) {
    jobs.push((async () => {
      const res = await world.fetchPost(p.url, p.platform);
      if (res.ok && res.stats && Object.keys(res.stats).length) { const out = run(S, { type: 'piece.stats', id: p.id, stats: res.stats, source: 'auto' }); events.push(...out.events); }
    })());
  }
  for (const r of S.rivals.slice(0, 12)) {
    jobs.push((async () => {
      const res = await world.fetchProfile(r.platform, r.url || r.handle);
      if (!res.ok) return;
      const rec = await world.fetchRecentPosts(r.platform, res, 8);
      run(S, { type: 'rival.update', id: r.id, followers: typeof res.followers === 'number' ? res.followers : undefined, recent: rec.ok ? rec.items : undefined });
    })());
  }
  await Promise.allSettled(jobs);
  S.lastSync = Date.now(); store.save(S);
  return report;
}

const sourceFinds = new Map();   // what the Source Desk found per player, piece and claim: only these can be attached
// Gut Check: real pairs are held server-side until the player commits to an answer.
const gutQueues = new Map();
async function gutNext(S) {
  let q = gutQueues.get(S.id);
  const seen = new Set(S.gut.seen || []);
  if (!q || !q.pairs.length) {
    let res = await world.getGutPairs({ niche: S.profile.niche, lang: langOf(S), count: 30, mains: S.profile.mains });
    // A cold catalog answers "still loading" with few or no pairs: give it one more window before giving up.
    if ((!res.ok || (res.pairs?.length || 0) < 3) && stillLoading(res)) { await sleep(2500); res = await world.getGutPairs({ niche: S.profile.niche, lang: langOf(S), count: 30, mains: S.profile.mains }); }
    if (!res.ok || !res.pairs?.length) throw uerr(`Couldn't load real data for Gut Check right now${res.error ? ` (${res.error})` : ''}. Try again in a moment.`, 503);
    // platform categories are wider than a niche (Bilibili files men's grooming and underwear ads under fashion and beauty)
    const OFF = { beauty: /男士|男生发型|男发|内裤|理发|剃须|球鞋|西装|menswear|men's (hair|underwear|grooming)/i }[S.profile.niche];
    const clean = res.pairs.filter((p) => !grim(p.a.text) && !grim(p.b.text) && !(OFF && (OFF.test(p.a.text) || OFF.test(p.b.text))));
    const fair = clean.filter(fairPair);   // a call you can reason about: real gap, real sample, comparable time on the clock
    // "which of these two years-old uploads has more views by now" is trivia about the channel, not a read of the titles
    const fresh = fair.filter((p) => !(p.evergreen && Math.max(p.a.ageDays || 0, p.b.ageDays || 0) > 1100));
    const base = fresh.length >= 8 ? fresh : fair.length >= 4 ? fair : clean;
    let pool = base.filter((p) => !seen.has(p.id));
    if (pool.length < 3) { pool = base.length ? base : res.pairs; S.gut.seen = []; }
    // a newsletter or blog writer is dealt newsletters and articles first: there are only so many of those pairs, so they lead the queue
    const writer = ['substack', 'medium', 'devto'].includes(String(S.profile.mains?.[0] || '').toLowerCase());
    const own = writer ? pool.filter((p) => ['substack', 'medium', 'devto', 'hackernews'].includes(p.source)) : [];
    const ordered = own.length >= 3 ? [...dealOrder(own), ...dealOrder(pool.filter((p) => !own.includes(p)))] : dealOrder(pool);
    q = { pairs: ordered.slice(0, 14), current: null }; gutQueues.set(S.id, q);
  }
  q.current = q.pairs.shift();
  const c = q.current;
  return { id: c.id, source: c.source, sourceLabel: c.sourceLabel, metricLabel: c.metricLabel, kind: c.kind || 'post', context: c.context || null, sameAuthor: !!c.sameAuthor, evergreen: !!c.evergreen, a: { text: c.a.text, author: c.a.author || null, ageDays: c.a.ageDays ?? null }, b: { text: c.b.text, author: c.b.author || null, ageDays: c.b.ageDays ?? null }, left: q.pairs.length };
}
// A deal the player can get better at. Every pair is read by the Lab before it is dealt: rounds where the stronger
// wording really did win come first, widest gap first, so the calls start readable and get finer. About one round in
// four is a wildcard (the Lab cannot split the lines, or the better-written one lost); those never break a streak.
function dealOrder(pool) {
  const read = [], wild = [];
  for (const p of pool) {
    const w = p.a.value >= p.b.value ? 'a' : 'b'; const lab = labRead(p, w);
    const gap = Math.abs((lab.a?.score || 0) - (lab.b?.score || 0));
    if (lab.pick && lab.right && gap >= 6) read.push({ p, gap }); else wild.push({ p, gap });
  }
  if (read.length < 4) return pool;
  read.sort((x, y) => y.gap - x.gap);
  // easiest third first, then the rest in a shuffled order so a session is not a strict staircase
  const easy = read.slice(0, Math.ceil(read.length / 3)), rest = read.slice(easy.length).sort(() => Math.random() - 0.5);
  const order = [...easy, ...rest].map((x) => x.p); const out = []; let wi = 0;
  wild.sort(() => Math.random() - 0.5);
  for (let i = 0; i < order.length; i++) { out.push(order[i]); if (i % 3 === 2 && wi < wild.length) out.push(wild[wi++].p); }
  return out;
}
const HINT_EN = { specificity: 'how specific each line is: names, numbers, exact things', curiosity: 'how big a question each line leaves open', stakes: 'what each line puts at stake for the person reading', clarity: 'how cleanly each line reads on one pass', fit: 'how well each line fits the format: its length and shape' };
const HINT_ZH = { specificity: '具体程度：名字、数字、确切的东西', curiosity: '留下的悬念有多大', stakes: '对读者来说利害有多大', clarity: '一遍读下来顺不顺', fit: '长度和形式合不合这个平台' };
function gutHint(S) {
  const q = gutQueues.get(S.id); const c = q?.current; if (!c) throw uerr('Deal a round first.');
  if (c.hint) return c.hint;
  const [platform, kind] = LAB_CTX[c.source] || ['x', 'post'];
  const sa = SC.scoreHook(c.a.text, { platform, kind }), sb = SC.scoreHook(c.b.text, { platform, kind }); const zh = sa.lang === 'zh';
  const top = Object.keys(HINT_EN).map((k) => [k, Math.abs((sa.dims?.[k] || 0) - (sb.dims?.[k] || 0))]).sort((x, y) => y[1] - x[1])[0];
  const text = !top || top[1] < 8
    ? (zh ? '实验室看这两句文案几乎分不出高下：这一局多半是选题、时机或封面决定的。猜错不会断连胜。' : 'The Lab can barely separate these two on wording. This one was probably decided by topic, timing or packaging, and a miss here will not break your streak.')
    : (zh ? `两句差得最多的地方：${HINT_ZH[top[0]]}。哪一句在这点上更强，由你来判断。` : `Where these two lines differ most: ${HINT_EN[top[0]]}. Which one is stronger there is your call.`);
  c.hint = { text, dim: top && top[1] >= 8 ? top[0] : null };
  return c.hint;
}
function gutAnswer(S, body, events) {
  const q = gutQueues.get(S.id); const c = q?.current;
  if (!c || c.id !== body.pairId) throw uerr('That round expired — deal a new one.');
  const choice = body.choice === 'b' ? 'b' : 'a';
  const winner = c.a.value >= c.b.value ? 'a' : 'b';
  const correct = choice === winner;
  q.current = null;
  S.gut.seen = [...(S.gut.seen || []), c.id].slice(-400);
  const lab = labRead(c, winner);
  // a streak should only break on a call the wording could have told you: not when the Lab cannot separate the two lines,
  // and not when the better-written line lost (then the player read the craft right and the audience had other reasons)
  const soft = !lab.pick ? 'tie' : !lab.right ? 'upset' : null;
  const out = run(S, { type: 'gut.result', correct, source: c.source, pairId: c.id, stake: body.stake, lab: lab.pick ? lab.right : null, soft });
  events.push(...out.events);
  return { correct, winner, wild: soft, hinted: !!c.hint, held: !!out.result?.held, save: out.result?.save || null, note: c.note || ageNote(c) || null, lab, sameAuthor: !!c.sameAuthor, kind: c.kind || 'post', a: c.a, b: c.b, metricLabel: c.metricLabel, ratio: Math.round((Math.max(c.a.value, c.b.value) / Math.max(1, Math.min(c.a.value, c.b.value))) * 10) / 10, streak: S.gut.streak, typeA: classifyHook(c.a.text), typeB: classifyHook(c.b.text) };
}

// A Gut Check call should be winnable by reading the two lines. Three things make it a coin flip instead:
// a gap too small to mean anything, a sample too small to trust, and an older post that won by being older.
function fairPair(p) {
  const a = p.a, b = p.b; const hi = Math.max(a.value, b.value), lo = Math.min(a.value, b.value);
  if (hi < (/view|play|播放|pageview/i.test(p.metricLabel || '') ? 5000 : 60)) return false;
  if (hi / Math.max(1, lo) < 1.35) return false;
  if (a.ageDays != null && b.ageDays != null) {
    const [old, young] = a.ageDays >= b.ageDays ? [a, b] : [b, a];
    if (young.ageDays < 3) return false;   // still inside its launch burst
    if (old.ageDays / Math.max(1, young.ageDays) > 3 && young.ageDays < 90 && old.value > young.value) return false;
  }
  return true;
}
function ageNote(c) {
  const a = c.a.ageDays, b = c.b.ageDays; if (a == null || b == null) return null;
  const r = Math.max(a, b) / Math.max(1, Math.min(a, b)); if (r < 2 || Math.min(a, b) >= 90) return null;
  return `Keep in mind: ${a > b ? 'A' : 'B'} has been up about ${Math.round(r)}× longer.`;
}
// The Lab's own call on the same two lines, shown after the reveal. It reads wording only, and says so when wording lost.
const LAB_CTX = { youtube: ['youtube', 'video'], bilibili: ['bilibili', 'video'], substack: ['substack', 'article'], medium: ['medium', 'article'], devto: ['medium', 'article'], sspai: ['medium', 'article'], juejin: ['medium', 'article'], hackernews: ['x', 'post'], bluesky: ['bluesky', 'post'], mastodon: ['bluesky', 'post'] };
const EDGE = { specificity: 'is more specific', curiosity: 'opens a bigger loop', stakes: 'puts more at stake', clarity: 'reads cleaner', fit: 'fits the format better' };
const EDGE_ZH = { specificity: '更具体', curiosity: '悬念更大', stakes: '利害更清楚', clarity: '更好读', fit: '更合这个平台的长度' };
function labRead(c, winner) {
  try {
    const [platform, kind] = LAB_CTX[c.source] || ['x', 'post'];
    const sa = SC.scoreHook(c.a.text, { platform, kind }), sb = SC.scoreHook(c.b.text, { platform, kind });
    const w = winner === 'a' ? sa : sb, l = winner === 'a' ? sb : sa; const zh = w.lang === 'zh';
    const pick = Math.abs(sa.score - sb.score) < 3 ? null : (sa.score > sb.score ? 'a' : 'b');
    const edges = Object.keys(EDGE).map((k) => [k, (w.dims?.[k] || 0) - (l.dims?.[k] || 0)]).filter(([, d]) => d >= 12).sort((x, y) => y[1] - x[1]).slice(0, 2);
    const top = edges[0]?.[0]; const detail = top && w.why?.[top] ? String(w.why[top]) : '';
    let line;
    if (zh) {
      line = !pick ? `实验室给这两个标题的文案分几乎一样（${sa.score} 对 ${sb.score}）。决定胜负的东西不在标题里：选题、时机、封面。`
        : pick === winner ? `只看文案，赢的那条${edges.length ? edges.map(([k]) => EDGE_ZH[k]).join('、') : '略胜一筹'}（文案分 ${w.score} 对 ${l.score}）${detail ? `——${detail}` : ''}。实验室只读得到文字，看不到选题、封面和推荐量。`
        : `只看文案，实验室会选另一条（${l.score} 对 ${w.score}）。这一局是选题、时机或封面赢了文案——直觉训练练的就是这个。`;
    } else {
      line = !pick ? `The Lab scores these two lines about the same (${sa.score} vs ${sb.score}). Whatever decided this lives outside the wording: topic, timing, thumbnail.`
        : pick === winner ? `On wording, the winner ${edges.length ? edges.map(([k]) => EDGE[k]).join(' and ') : 'is slightly stronger line for line'} (craft ${w.score} vs ${l.score})${detail ? ` — ${detail}` : ''}. The Lab reads the words only; it cannot see the topic's pull, the thumbnail, or who was shown the post.`
        : `On wording alone the Lab would have picked the other one (craft ${l.score} vs ${w.score}). Topic, timing or packaging beat the line here, which is exactly what a gut check trains.`;
    }
    return { pick, right: pick ? pick === winner : null, a: { score: sa.score, grade: sa.grade }, b: { score: sb.score, grade: sb.grade }, line };
  } catch { return { pick: null, right: null, line: '' }; }
}

// Real feeds are messy: drop emoji-only / shortcode-only junk and stop one author flooding a list.
// Not a moderation system — just keeps the grimmest corners of live feeds out of a writing game.
const GRIM = /\b(pedo\w*|pred'?s|predators?|rape[ds]?|rapist|murder\w*|kill(ed|ing|s)?|suicide|shooting|shot dead|massacre|genocide|nazi\w*|porn\w*|nsfw|molest\w*|trafficking|beheaded|terrorist\w*|war criminal|slur)\b|强奸|自杀|杀人|色情/i;
const grim = (t) => GRIM.test(String(t || '')) || !!world.isGrim?.(String(t || ''));
// The general boards (search trends, Wikipedia, open social) lead with partisan news most days. This is a writing
// game with no politics niche, so those headlines stay out of the "wider internet" block.
const HEATED = /\b(trump|biden|harris|vance|obama|putin|zelensk\w*|netanyahu|hamas|gaza|israel\w*|palestin\w*|ukrain\w*|kremlin|republicans?|democrats?|gop|maga|senate|congress\w*|white house|supreme court|fbi|cia|ice raid\w*|election\w*|impeach\w*|abortion|immigra\w*|deport\w*|tariffs?|shutdown|idf|airstrikes?|missiles?|hostages?|ceasefire|coup|sanctions?)\b/i;
const calmGeneral = (i) => !i.general || !HEATED.test(`${i.title || ''} ${i.blurb || ''}`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const stillLoading = (r) => (r?.errors || []).some((e) => /still loading/i.test(e.error || ''));
// Catalogs are cold on a niche's first read (7-8 s); warm them the moment we know who is playing.
const warmed = new Map();
function prewarm(S) {
  const niche = S.profile?.niche; if (!niche || !S.profile?.onboarded) return;
  const lang = langOf(S); const k = `${niche}|${lang}|${(S.profile.mains || []).some((m) => ['x', 'threads', 'bluesky'].includes(m)) ? 'text' : ''}`; const now = Date.now();
  if (now - (warmed.get(k) || 0) < 20 * 60e3) return; warmed.set(k, now);
  Promise.allSettled([world.getGutPairs({ niche, lang, count: 30, mains: S.profile.mains }), world.getHits({ niche, lang, limit: 60, mains: S.profile.mains }), world.getTrends({ niche, lang, limit: 40, mains: S.profile.mains })]).catch(() => {});
}
// Spam that reaches open feeds (gambling, adult, "free followers"), and posts in a language the player does not write in.
const SPAM = /\b(casino|bahis|deneme bonus\w*|bonus veren|sportsbook|betting tips?|slot (siteleri|games?|online)|togel|judi|sbobet|escort|porn\w*|xxx|onlyfans leaks?|airdrop|forex signals?|free followers|buy followers|viagra|cbd gummies|weight loss pills?|payday loans?)\b/i;
const FOREIGN_EN = /[ğışöüçñáéíóúâêôãõàèìòùäßøåœ]|\b(nedir|için|önce|bilmeniz|nasıl|que|para|como|los|las|del|une|des|pour|avec|und|der|das|nicht|não|uma)\b/i;
function fitsPlayer(title, lang) {
  const t = String(title || ''); if (SPAM.test(t)) return false;
  if (lang === 'zh') return true;
  const letters = t.match(/\p{L}/gu) || []; const latin = letters.filter((c) => /[A-Za-z]/.test(c)).length;
  if (letters.length && latin / letters.length < 0.8) return false;   // mostly another script
  return (t.match(new RegExp(FOREIGN_EN.source, 'gi')) || []).length < 2;
}
function curate(items, perAuthor = 3, lang = 'en') {
  const seen = new Map(); const out = [];
  for (const i of items) {
    if (grim(i.title) || grim(i.blurb) || !fitsPlayer(i.title, lang)) continue;
    const t = String(i.title || '').replace(/:[a-z0-9_]+:/gi, ' ').replace(/https?:\/\/\S+/g, ' ');
    if ((t.match(/[\p{L}\p{N}]/gu) || []).length < 12) continue;
    const who = String(i.author || i.sourceLabel || '').toLowerCase(); const n = seen.get(who) || 0;
    if (who && n >= perAuthor) continue; seen.set(who, n + 1); out.push(i);
  }
  return out;
}

// Title Fight. The card is real creators from the player's niche, one per weight class, plus anyone the player still
// owes a rematch. A weight class is only the average grade of that creator's strongest recent titles by this game's grader.
const fightCards = new Map();   // pid → { at, opps:[…] }
const FIGHT_CLASSES = ['light', 'middle', 'heavy'];
function gradeFighter(S, f) {
  const lang = langOf(S); const main = PLATFORMS[S.profile.mains[0]] ? S.profile.mains[0] : 'x'; const kind = PLATFORMS[main].kinds[0];
  const seen = new Set();
  const titles = f.titles.filter((t) => { const k = String(t.title).toLowerCase(); if (seen.has(k) || grim(t.title) || !fitsPlayer(t.title, lang)) return false; seen.add(k); return true; })
    .map((t) => ({ ...t, score: SC.scoreHook(t.title, { platform: main, kind, niche: S.profile.niche, drill: { source: t.title } }).score }));
  const top = [...titles].sort((a, b) => b.score - a.score).slice(0, FIGHT.rounds);
  return { ...f, titles, top, avg: top.length ? Math.round(top.reduce((n, t) => n + t.score, 0) / top.length) : 0 };
}
// A creator who came back with a short card but whose page can be read: read it once and grade the fuller card.
async function fillFighter(S, f) {
  if (f.top.length >= FIGHT.rounds || !f.handle || f.filled) return f;
  const rp = await world.fetchRecentPosts(f.source, f.handle, 15);
  if (!rp.ok) return { ...f, filled: true };
  const more = rp.items.filter((x) => x.title && x.url).map((x) => ({ title: x.title, url: x.url, metricLabel: 'views', metricValue: x.stats?.views ?? null, ts: x.publishedAt }));
  const g = gradeFighter(S, { ...f, titles: [...f.titles, ...more].filter((t) => { const n = [...String(t.title)].length; return n >= 6 && n <= 130; }) });
  return { ...g, filled: true, thin: g.top.length < FIGHT.rounds };
}
async function fightCard(S, fresh = false) {
  const hit = fightCards.get(S.id); const book0 = S.sprint?.fights || {};
  // a name beaten since the card was drawn is replaced by a new one; the other names stay
  const beaten = !!hit && hit.opps.some((o) => book0[o.key]?.lastWon && (book0[o.key].last || 0) > hit.at);
  if (!fresh && !beaten && hit && Date.now() - hit.at < 15 * 60000 && hit.niche === S.profile.niche) return hit;
  const r = await world.getFighters({ niche: S.profile.niche, lang: langOf(S), mains: S.profile.mains });
  if (!r.ok) throw uerr(r.error || 'Could not load opponents right now. Try again in a moment.', 503);
  let all = r.fighters.map((f) => gradeFighter(S, f)).filter((f) => f.top.length >= (f.handle ? 1 : FIGHT.rounds));
  // a writer fights newsletters and a video maker fights channels, while the niche has enough of them
  const mainKind = PLATFORMS[S.profile.mains[0]]?.kinds?.[0]; const writer = ['article', 'post', 'thread'].includes(mainKind);
  const own = all.filter((f) => (writer ? !['youtube', 'bilibili'].includes(f.source) : ['youtube', 'bilibili'].includes(f.source))); if (own.length >= 3) all = own;
  if (!all.length) throw uerr('No creator in your niche has enough recent titles on file right now. Try again later.', 503);
  const book = S.sprint?.fights || {}; const prev = new Set((hit?.opps || []).map((o) => o.key));
  all.sort((a, b) => a.avg - b.avg);
  const third = Math.max(1, Math.ceil(all.length / 3)); const picks = [];
  for (let i = 0; i < FIGHT_CLASSES.length; i++) {
    const cls = FIGHT_CLASSES[i];
    const band = all.slice(i * third, i === 2 ? all.length : (i + 1) * third).filter((f) => !picks.some((p) => p.key === f.key)); if (!band.length) continue;
    // a name not beaten yet comes first, and a redraw brings new names
    const ranked = band.map((f) => [(book[f.key]?.w ? 2 : 0) + (prev.has(f.key) ? (fresh ? 1 : -1) : 0) + Math.random() * 0.9, f]).sort((a, b) => a[0] - b[0]);
    for (const [, cand] of ranked.slice(0, 4)) {   // only a name with enough titles for a fight goes on the card
      const f = await fillFighter(S, cand);
      if (f.top.length >= FIGHT.short) { picks.push({ ...f, cls }); break; }
    }
  }
  if (!picks.length) throw uerr('No creator in your niche has enough recent titles on file right now. Try again later.', 503);
  // a card that was filled in from a creator's page can grade differently: the classes follow the final averages
  picks.sort((a, b) => a.avg - b.avg); const labels = picks.length === 3 ? FIGHT_CLASSES : picks.length === 2 ? ['light', 'heavy'] : ['middle'];
  picks.forEach((p, i) => { p.cls = labels[i]; });
  for (const [key, rec] of Object.entries(book)) {   // unfinished business stays on the card
    if (rec.lastWon !== false || picks.some((p) => p.key === key) || picks.length >= 5) continue;
    const c = all.find((x) => x.key === key); const f = c ? await fillFighter(S, c) : null; if (f && f.top.length >= FIGHT.short) picks.push({ ...f, cls: FIGHT.purse[rec.cls] ? rec.cls : 'middle', rematch: true });
  }
  const card = { at: Date.now(), niche: S.profile.niche, pool: all.length, opps: picks };
  fightCards.set(S.id, card); return card;
}
const fightCardView = (S, card) => ({ pool: card.pool, opps: card.opps.map((o) => { const rec = S.sprint?.fights?.[o.key]; return { key: o.key, name: o.name, source: o.sourceLabel || o.source, cls: o.cls, avg: o.avg, n: Math.min(o.top.length, FIGHT.rounds) >= FIGHT.rounds ? FIGHT.rounds : FIGHT.short, rematch: !!o.rematch, rec: rec ? { w: rec.w, l: rec.l, score: rec.score, lastWon: rec.lastWon } : null, purse: FIGHT.purse[o.cls] }; }) });
async function fightStart(S, a, events) {
  const card = await fightCard(S); const f = card.opps.find((o) => o.key === a.opp);
  if (!f) throw uerr('That name is not on the card any more. Draw the card again.');
  if (f.top.length < FIGHT.short) throw uerr(`${f.name} does not have enough recent titles on file for a fight. Pick another name.`);
  const n = f.top.length >= FIGHT.rounds ? FIGHT.rounds : FIGHT.short;
  const fmt = (t) => (t.metricValue != null ? `${Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 }).format(t.metricValue)} ${t.metricLabel || ''}`.trim() : '');
  // weakest title first, their best one last: the card builds
  const rounds = f.top.slice(0, n).sort((x, y) => x.score - y.score).map((t) => ({ title: t.title, source: f.sourceLabel || f.source, url: t.url, metric: fmt(t), type: classifyHook(t.title) }));
  const out = run(S, { type: 'sprint.start', mode: 'fight', rounds, timed: true, opp: { key: f.key, name: f.name, source: f.sourceLabel || f.source, cls: f.cls } });
  events.push(...out.events);
  return { result: out.result };
}

const shuffled = (xs) => { const o = [...xs]; for (let i = o.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [o[i], o[j]] = [o[j], o[i]]; } return o; };
// Hook Sprint: five real prompts (live hits + trends), each with a hook type to hit.
async function sprintStart(S, a, events) {
  if (a.mode === 'fight') return fightStart(S, a, events);
  const lang = langOf(S);
  const [h, t] = await Promise.all([world.getHits({ niche: S.profile.niche, lang, limit: 60, mains: S.profile.mains }), world.getTrends({ niche: S.profile.niche, lang, limit: 40, mains: S.profile.mains })]);
  const seen = new Set(S.sprint?.seen || []); const titles = new Set();
  let pool = curate([...(h.ok ? h.items : []), ...(t.ok ? t.items : [])].filter(calmGeneral), 2, lang).filter((i) => { const n = [...String(i.title)].length; if (n < 10 || n > 130 || titles.has(i.title)) return false; titles.add(i.title); return true; });
  const hard = a.mode === 'gauntlet'; const boss = a.mode === 'headliner'; const want = boss ? 1 : hard ? SPRINT.gauntlet.rounds : SPRINT.rounds;
  // Each step narrows the pool to prompts closer to what this player makes. A narrower pool is only taken while it still
  // holds enough titles the player has not riffed on yet: a fresh prompt from one ring out beats the same ten videos again.
  const unseen = (xs) => xs.filter((i) => !seen.has(i.title));
  const narrow = (xs) => { if (xs.length >= 8 && unseen(xs).length >= Math.min(want, unseen(pool).length)) pool = xs; };
  narrow(pool.filter((i) => !['bluesky', 'mastodon', 'wikipedia'].includes(i.source)));   // open social feeds are too random for prompts
  narrow(pool.filter((i) => !i.general));   // general boards only top up a thin niche
  // A video creator riffs on videos, a writer on articles and posts: prompts from the player's own medium come first.
  const mainKind = PLATFORMS[S.profile.mains[0]]?.kinds?.[0];
  narrow(pool.filter((i) => (['short', 'video', 'carousel'].includes(mainKind) ? i.kind === 'video' : ['article'].includes(mainKind) ? ['article', 'post'].includes(i.kind) || i.kind === 'video' : true)));
  // someone who makes 30-second clips riffs on Shorts titles, not on 40-minute video essays
  if (mainKind === 'short') narrow(pool.filter((i) => i.format === 'short'));
  const fresh = unseen(pool); if (fresh.length >= want) pool = fresh; else if (fresh.length) pool = [...fresh, ...shuffled(pool.filter((i) => seen.has(i.title))).slice(0, want - fresh.length)];
  if (pool.length < want) { const extra = curate([...(h.ok ? h.items : []), ...(t.ok ? t.items : [])], 4, lang).filter((i) => !pool.includes(i) && [...String(i.title)].length >= 10 && [...String(i.title)].length <= 130); pool = [...pool, ...extra]; }
  if (pool.length < want) throw uerr('Couldn\'t load enough live prompts right now. Try again in a moment.', 503);
  const shuffle = shuffled;
  const typePool = (SC.SPRINT_TYPES || Object.keys(HOOK_TYPES)).filter((k) => k !== 'plain' && HOOK_TYPE_GUIDE[k]);
  const types = [...shuffle(typePool), ...shuffle(typePool)].slice(0, want);
  const rounds = shuffle(pool).slice(0, want).map((i, k) => ({ title: i.title, source: i.sourceLabel || i.source, url: i.url, metric: i.metricValue != null ? `${Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 }).format(i.metricValue)} ${i.metricLabel || ''}`.trim() : '', type: types[k] }));
  const out = run(S, { type: 'sprint.start', rounds, timed: a.timed !== false, mode: boss ? 'headliner' : hard ? 'gauntlet' : 'sprint', call: a.call || null });
  events.push(...out.events);
  return { result: out.result };
}

// ---------- routes ----------
const routes = {
  'GET /api/meta': async () => ({ ok: true, meta: META }),
  'POST /api/new': async () => { const S = newPlayer({ id: store.newId(), now: Date.now() }); store.save(S); live.set(S.id, S); return { ok: true, pid: S.id }; },
  'GET /api/state': async (q) => { const S = getPlayer(q.pid); prewarm(S); return pack(S); },
  'POST /api/act': async (q, body) => {
    const S = getPlayer(body.pid); const a = body.action || {}; const events = [];
    let extra = {};
    if (a.type === 'piece.ship') extra = await shipPiece(S, a, events);
    else if (a.type === 'platform.link') extra = await linkAccount(S, a, events);
    else if (a.type === 'rival.add') extra = await linkAccount(S, { ...a, rival: true }, events);
    else if (a.type === 'sync') extra = { report: await syncAll(S, events) };
    else if (a.type === 'sprint.start') extra = await sprintStart(S, a, events);
    else if (['gut.result', 'rival.update', 'scout.suggest', 'xray.result', 'bench.result', 'card.grant', 'source.mark'].includes(a.type)) throw uerr('Not allowed from the client.');
    else { const out = run(S, a); events.push(...out.events); extra = { result: out.result }; }
    if (a.type === 'onboard' || a.type === 'profile.update') { gutQueues.delete(S.id); prewarm(S); }   // a new niche means new real data
    return pack(S, events, extra);
  },
  'GET /api/world/trends': async (q) => { const S = getPlayer(q.pid); const r = await world.getTrends({ niche: S.profile.niche, lang: langOf(S), limit: 40, mains: S.profile.mains }); return r.ok ? { ok: true, items: r.items.filter((i) => !grim(i.title) && !grim(i.blurb) && calmGeneral(i)), loading: stillLoading(r), errors: r.errors || [] } : { ok: false, error: r.error }; },
  'GET /api/world/hits': async (q) => { const S = getPlayer(q.pid); const r = await world.getHits({ niche: S.profile.niche, lang: langOf(S), limit: 60, mains: S.profile.mains }); const done = new Set(S.teardowns.map((t) => t.key)); return r.ok ? { ok: true, items: curate(r.items.filter((i) => !done.has(i.url) && !i.general), 3, langOf(S)).slice(0, 30).map((i) => ({ ...i, labRead: classifyHook(i.title) })), loading: stillLoading(r), errors: r.errors || [] } : { ok: false, error: r.error }; },
  'GET /api/world/suggest': async (q) => {
    const S = getPlayer(q.pid); const term = String(q.q || '').trim().slice(0, 80); if (term.length < 2) throw uerr('Type a topic first.');
    const r = await world.suggest({ q: term, platform: q.platform || 'youtube', lang: langOf(S) });
    if (!r.ok) return { ok: false, error: r.error };
    const out = run(S, { type: 'scout.suggest' });
    return pack(S, out.events, { suggestions: r.suggestions, q: term });
  },
  // Source desk. Claims are always re-read from the saved draft, and a source can only be attached if this server
  // found it for that claim, so nothing the client sends is trusted as a citation.
  'GET /api/sources/claims': async (q) => {
    const S = getPlayer(q.pid); const p = S.pieces.find((x) => x.id === q.id); if (!p) throw uerr('Open a piece first.');
    if (!String(p.body || '').trim()) throw uerr('Save a draft first: the desk reads your own sentences.');
    const claims = world.claimsFrom(p.body, { lang: langOf(S), hook: p.hook, max: 6 });
    return { ok: true, claims, settled: p.claims || {} };
  },
  'GET /api/sources/find': async (q) => {
    const S = getPlayer(q.pid); const p = S.pieces.find((x) => x.id === q.id); if (!p) throw uerr('Open a piece first.');
    const claim = world.claimsFrom(p.body || '', { lang: langOf(S), hook: p.hook, max: 12 }).find((c) => c.id === q.claim);
    if (!claim) throw uerr('That sentence is no longer in the draft. Pull the claims again.');
    const r = await world.findSources(claim, { lang: langOf(S), limit: 5 });
    if (!r.ok) return { ok: false, error: r.error || 'The public indexes did not answer just now.' };
    const items = (r.items || []).filter((i) => !grim(i.title)).map((i) => ({ ...i, line: world.sourceLine(i) }));
    sourceFinds.set(`${S.id}:${p.id}:${claim.id}`, items); if (sourceFinds.size > 400) sourceFinds.delete(sourceFinds.keys().next().value);
    return { ok: true, claim: claim.id, items, searched: r.searched || claim.query, errors: (r.errors || []).map((e) => e.source) };
  },
  'POST /api/sources/mark': async (q, body) => {
    const S = getPlayer(body.pid); const p = S.pieces.find((x) => x.id === body.id); if (!p) throw uerr('Open a piece first.');
    const claim = world.claimsFrom(p.body || '', { lang: langOf(S), hook: p.hook, max: 12 }).find((c) => c.id === body.claim);
    if (!claim) throw uerr('That sentence is no longer in the draft. Pull the claims again.');
    let source = null;
    if (body.status === 'sourced') { source = (sourceFinds.get(`${S.id}:${p.id}:${claim.id}`) || []).find((i) => i.url === body.url); if (!source) throw uerr('Find sources for this claim first, then attach one of the results.'); }
    const out = run(S, { type: 'source.mark', id: p.id, claim: { id: claim.id, quote: claim.quote, kind: claim.kind }, status: body.status, source });
    return pack(S, out.events, { settled: p.claims || {} });
  },
  'GET /api/world/bench': async (q) => {
    const S = getPlayer(q.pid); const p = S.pieces.find((x) => x.id === q.id); if (!p) throw uerr('Open a piece first.');
    const hook = String(p.hook || '').trim(); if ([...hook].length < 6) throw uerr('Grade a hook first, then see what it stands next to.');
    const r = await world.getBench({ hook, topic: p.topic, niche: S.profile.niche, lang: langOf(S), mains: S.profile.mains });
    if (!r.ok) return { ok: false, error: r.error };
    const items = r.items.filter((i) => !grim(i.title)).map((i) => ({ ...i, labRead: classifyHook(i.title) }));
    const out = run(S, { type: 'bench.result', id: p.id, n: items.length });
    return pack(S, out.events, { items, words: r.words, hook });
  },
  'GET /api/world/post': async (q) => {
    getPlayer(q.pid); const url = String(q.url || '').trim(); if (!/^https?:\/\//.test(url)) throw uerr('Paste a full link.');
    const r = await world.fetchPost(url);
    if (!r.ok) return { ok: false, error: r.manualOnly ? 'That platform can\'t be read from outside. Type the hook in by hand instead.' : r.error };
    const metric = r.stats?.views != null ? ['views', r.stats.views] : r.stats?.likes != null ? ['likes', r.stats.likes] : [null, null];
    return { ok: true, item: { id: r.id, title: r.title || r.text, url: r.url, author: r.author?.name || r.author?.handle, source: r.platform, sourceLabel: PLATFORMS[r.platform]?.name || r.platform, metricLabel: metric[0], metricValue: metric[1], labRead: classifyHook(r.title || r.text || '') } };
  },
  'POST /api/world/xray': async (q, body) => {
    const S = getPlayer(body.pid); const url = String(body.url || '').trim();
    const r = await world.fetchSkeleton(url);
    if (!r.ok) return { ok: false, error: r.error };
    const out = run(S, { type: 'xray.result', url: r.url || url, words: r.words, guess: String(body.guess || '') });
    return pack(S, out.events, { skeleton: r, verdict: out.result });
  },
  'POST /api/gut/next': async (q, body) => { const S = getPlayer(body.pid); return { ok: true, pair: await gutNext(S) }; },
  'POST /api/gut/skip': async (q, body) => {
    const S = getPlayer(body.pid); const gq = gutQueues.get(S.id); const c = gq?.current;
    if (!c) throw uerr('Nothing to skip — deal a round first.');
    const out = run(S, { type: 'gut.skip' });
    S.gut.seen = [...(S.gut.seen || []), c.id].slice(-400); gq.current = null;
    return pack(S, out.events, { pair: await gutNext(S), free: out.result.free });
  },
  'GET /api/fight/card': async (q) => { const S = getPlayer(q.pid); if (S.level < FIGHT.level && !S.unlocked?.fight) throw uerr(`Title Fight unlocks at level ${FIGHT.level}.`); return { ok: true, card: fightCardView(S, await fightCard(S, q.fresh === '1')) }; },
  'POST /api/gut/hint': async (q, body) => { const S = getPlayer(body.pid); const gq = gutQueues.get(S.id); if (!gq?.current) throw uerr('Deal a round first.'); const paid = !!gq.current.hint; const out = paid ? { events: [] } : run(S, { type: 'gut.hint' }); return pack(S, out.events, { hint: gutHint(S) }); },
  'POST /api/gut/answer': async (q, body) => { const S = getPlayer(body.pid); const events = []; const reveal = gutAnswer(S, body, events); return pack(S, events, { reveal }); },
  // Developer aid (off unless CREATORSIM_DEV=1): jump a test save forward to exercise late-game screens.
  'POST /api/admin/grant': async (q, body) => {
    if (process.env.CREATORSIM_DEV !== '1') throw uerr('No such endpoint.', 404);
    const S = getPlayer(body.pid); S.xp += Math.max(0, Number(body.xp) || 0); S.coins += Math.max(0, Number(body.coins) || 0); S.packs += Math.max(0, Number(body.packs) || 0);
    const out = run(S, { type: 'idea.add', text: `dev grant ${Date.now()}` }); return pack(S, out.events);
  },
  // A host that forgets its disk (a free instance put to sleep) can take a save back from the browser that played it.
  // Off unless the host opts in, and never over a save the server still has.
  'POST /api/restore': async (q, body) => {
    if (process.env.CREATORSIM_RESTORE !== '1') throw uerr('No such endpoint.', 404);
    const pid = String(body.pid || ''); const st = body.state;
    if (!store.valid(pid) || !st || typeof st !== 'object' || st.id !== pid || !st.profile || typeof st.profile !== 'object' || !Array.isArray(st.pieces) || !Array.isArray(st.sessions) || !Number.isFinite(st.xp)) throw uerr('That backup cannot be read.');
    if (live.get(pid) || store.load(pid)) return { ok: true, restored: false };
    store.save(st); live.set(pid, st); return { ok: true, restored: true };
  },
  'GET /api/admin/sessions': async () => {
    const rows = [];
    for (const id of store.list()) {
      const S = live.get(id) || store.load(id); if (!S) continue;
      for (const s of S.sessions) rows.push({ pid: id, name: S.profile.name, start: new Date(s.start).toISOString(), minutes: Math.round(((s.end || s.last) - s.start) / 6000) / 10, activeMinutes: s.activeMin || 0, open: !s.end, actions: s.actions, level: S.level, xp: S.xp, reason: s.reason });
    }
    return { ok: true, sessions: rows.sort((a, b) => a.start.localeCompare(b.start)) };
  },
};

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' };
function serveStatic(req, res, pathname) {
  let rel = decodeURIComponent(pathname); if (rel === '/' || !path.extname(rel)) rel = '/index.html';
  const file = path.normalize(path.join(PUBLIC, rel));
  if (!file.startsWith(PUBLIC)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (e, buf) => {
    if (e) { res.writeHead(404, { 'content-type': 'text/plain' }); return res.end('Not found'); }
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-cache' });
    res.end(buf);
  });
}
function readBody(req) {
  return new Promise((resolve, reject) => {
    let n = 0; const chunks = [];
    req.on('data', (c) => { n += c.length; if (n > 2e6) { reject(uerr('Too much data.', 413)); req.destroy(); } else chunks.push(c); });
    req.on('end', () => { if (!chunks.length) return resolve({}); try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); } catch { reject(uerr('Bad JSON.')); } });
    req.on('error', reject);
  });
}

// A hosted preview. With CREATORSIM_KEY set, the server answers only to a browser that opened the keyed link once
// (?key=…), which leaves a cookie; everyone else gets a closed door, pages and API alike.
const KEY = process.env.CREATORSIM_KEY || '';
const sameKey = (a) => { const x = Buffer.from(String(a || '')); const y = Buffer.from(KEY); return x.length === y.length && crypto.timingSafeEqual(x, y); };
function keyOk(req, u, res) {
  if (!KEY) return true;
  if (sameKey(u.searchParams.get('key'))) {
    res.setHeader('set-cookie', `cs_key=${encodeURIComponent(KEY)}; Path=/; Max-Age=31536000; HttpOnly; SameSite=Lax${req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : ''}`);
    return true;
  }
  const m = String(req.headers.cookie || '').match(/(?:^|;\s*)cs_key=([^;]+)/);
  return !!m && sameKey(decodeURIComponent(m[1]));
}

const server = http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://x');
  if (u.pathname === '/healthz') { res.writeHead(200, { 'content-type': 'text/plain' }); return res.end('ok'); }
  if (!keyOk(req, u, res)) {
    if (u.pathname.startsWith('/api/')) { res.writeHead(401, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }); return res.end(JSON.stringify({ ok: false, error: 'This is a private preview. Open it with the link you were given.' })); }
    res.writeHead(401, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
    return res.end('<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>CreatorSim</title><body style="font:16px system-ui;margin:15vh auto;max-width:28em;padding:0 1em"><h1>Private preview</h1><p>Open this game with the full link you were given (it ends in <code>?key=…</code>). After the first visit this browser is remembered.</p></body>');
  }
  if (!u.pathname.startsWith('/api/')) return serveStatic(req, res, u.pathname);
  const fn = routes[`${req.method} ${u.pathname}`];
  const send = (status, obj) => { res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }); res.end(JSON.stringify(obj)); };
  if (!fn) return send(404, { ok: false, error: 'No such endpoint.' });
  try {
    const body = req.method === 'POST' ? await readBody(req) : {};
    send(200, await fn(Object.fromEntries(u.searchParams), body));
  } catch (e) {
    if (e.user) return send(e.status || 400, { ok: false, error: e.message });
    console.error('[server]', req.method, u.pathname, e);
    send(500, { ok: false, error: 'Something broke on our side. Your progress is safe — try that again.' });
  }
});
server.listen(PORT, () => console.log(`CreatorSim running → http://localhost:${PORT}  (data: ${DATA})`));
