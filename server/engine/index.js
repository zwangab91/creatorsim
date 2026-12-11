// CreatorSim engine: pure, synchronous game rules. The server feeds it real-world
// data (verified posts, follower counts, real trend pairs); the engine never
// invents an audience.
import {
  APPS, FEATURES, CHAPTERS, DAILY_POOL, DAILY_CHEST, BOUNTY_POOL, WEEKLY_POOL, ACHIEVEMENTS, THEMES, SHOP, RARITY,
  SKILLS, skillLevel, SKILL_XP, levelFromXp, xpToNext, titleFor, fameTier, PREFLIGHT, ARCHETYPES, NICHES,
  ENCORE_POOL, ENCORE_CHEST, ENCORE_STEPS, levelReward, PRODUCTION, STREAK_LADDER, streakReward,
} from '../content/game.js';
import { PLATFORMS, specFor, KINDS } from '../content/platforms.js';
import { ALL_CARDS, CARD_BY_ID, HOOK_CARDS, FORMAT_CARDS, INTEL_CARDS, PROMPT_CARDS, MO_LINES, ALGO_LINES } from '../content/index.js';
import * as SC from './scoring.js';
import { redPen, stillOpen, RED_PEN_NAMES } from './redpen.js';
import { scoreReply } from './reply.js';
import { scoreHook, scoreDraft, scorePackage, craftScore, gradeRank, grade as gradeOf, textStats, keywords, HOOK_TYPES, hookTypeMatches, PACKAGE_FIELDS } from './scoring.js';

export const SESSION_RESUME_MS = 5 * 60000;
export const FLOW_WINDOW_MS = 4 * 60 * 1000;
const DAY = 86400000;
const GRADE_XP = { D: 4, C: 8, B: 14, A: 20, S: 30 };
const DRAFT_XP = { D: 15, C: 25, B: 35, A: 45, S: 60 };

const FALLBACK_MO = {
  welcome: ['{name}. Finally. I\'ve been holding a slot for you. Let\'s make something.'],
  firstHook: ['First hook on the board. Everyone remembers their first. Most people are embarrassed by it. Good.'],
  gradeS: ['S-rank. I felt that one in my teeth.'], gradeA: ['That\'s an A. That one stops thumbs.'], gradeB: ['Solid B. One more pass and it bites.'],
  gradeC: ['C. It\'s a sentence. Now make it a hook.'], gradeD: ['D. We write the bad one so the good one has somewhere to come from.'],
  improved: ['{from} to {to}. That is the whole job, right there.'], draftDone: ['Draft done. It exists now. That already beats most people.'],
  packageDone: ['Packaged. Good wrapping sells the gift.'], preflightDone: ['Pre-flight clear.'], banked: ['Banked. The Vault is filling up. Ship one when you\'re ready.'],
  shippedReal: ['It\'s LIVE. Out there. On the real internet. Go drink some water.'], firstShipReal: ['You hit publish. For real. {name}, that was the boss fight. Everything after this is reps.'],
  levelUp: ['Level {level}: {title}. Told you.'], unlockApp: ['New toy unlocked: {app}. Go poke it.'], streakKept: ['{days} days in a row. Don\'t you dare break it.'],
  streakLost: ['The streak died. We do not mourn. We restart. Today is day one.'], comeback: ['Look who\'s back. I kept your seat warm.'], comebackSameDay: ['Back already? I knew it.'],
  gutWin: ['Called it. Your gut is learning.'], gutLose: ['Wrong — and now you know something you didn\'t.'], gutStreak: ['{n} in a row. Are you reading minds?'],
  teardownDone: ['Dissected. Steal the structure, never the sentence.'], trendSaved: ['Angle saved. Strike while it\'s warm.'], ideaSaved: ['Idea banked. Future you says thanks.'],
  packOpened: ['Fresh cards. Read them. They\'re not just pretty.'], rareCard: ['Ooh. {card}. That\'s a good pull.'], linkAccount: ['{platform} linked. Now the numbers are real.'],
  rivalAdded: ['{rival} is on the board. Let\'s go get them.'], rivalAhead: ['{rival} is {gap} ahead. For now.'], followersUp: ['+{n} on {platform}. Real people. Real.'],
  followersFlat: ['Flat today. Flat is not down. Make the next one.'], dailyDone: ['Daily done.'], dailyAllDone: ['All three dailies. Chest is waiting.'], bountyDone: ['Bounty paid. Next contract is up.'],
  achievement: ['Trophy: {title}. Put it on the shelf.'], idleNudge: ['Still there? One hook. Sixty seconds. Go.'], nextNudge: ['{thing} unlocks in {xp} XP. You\'re close.'],
  logoff: ['Good session. Tomorrow\'s dailies are already cooking.'], lowCoins: ['Wallet\'s light. Bounties pay.'], revenueFirst: ['Somebody PAID you for something you made. Frame that.'], flowHigh: ['You\'re in flow. Don\'t stop now.'],
};

// ---------- small utils ----------
export function dayKey(now, tzMin = 0) { return new Date(now - tzMin * 60000).toISOString().slice(0, 10); }
function weekKey(now, tzMin = 0) {
  const d = new Date(now - tzMin * 60000); const day = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - day); return d.toISOString().slice(0, 10);
}
function localHour(now, tzMin = 0) { return new Date(now - tzMin * 60000).getUTCHours(); }
function hash(str) { let h = 2166136261; for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
function seeded(seed) { let a = seed >>> 0; return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const pick = (arr, rng) => arr[Math.floor(rng() * arr.length)];
function pickWeighted(arr, w, rng) { const ws = arr.map(w); const total = ws.reduce((a, b) => a + b, 0); if (!(total > 0)) return pick(arr, rng); let r = rng() * total; for (let i = 0; i < arr.length; i++) { r -= ws[i]; if (r <= 0) return arr[i]; } return arr[arr.length - 1]; }
const fill = (s, vars = {}) => String(s).replace(/\{(\w+)\}/g, (m, k) => (vars[k] !== undefined ? vars[k] : m));
const clip = (s, n) => { const a = [...String(s || '')]; return a.length > n ? a.slice(0, n - 1).join('') + '…' : a.join(''); };
const err = (message) => { const e = new Error(message); e.user = true; return e; };

export function newPlayer({ id, now }) {
  return {
    v: 1, id, createdAt: now, seq: 1,
    profile: { onboarded: false, name: '', niche: 'general', nicheLabel: '', archetype: 'educator', goal: '', bio: '', mains: [], tz: 0 },
    xp: 0, level: 1, coins: 0, packs: 0, rarePacks: 0, titles: [], title: null,
    skills: Object.fromEntries(Object.keys(SKILLS).map((k) => [k, 0])),
    streak: { current: 0, best: 0, lastDay: null, freezes: 0 },
    flow: { chain: 0, last: 0 },
    platforms: {}, rivals: [], revenue: [], engage: [],
    pieces: [], ideas: [], teardowns: [],
    cards: {}, newCards: [],
    counters: {}, sets: {},
    story: {}, daily: null, weekly: null, bounties: [], bountyHeat: { day: null, n: 0 }, chests: [],
    achievements: {}, unlocked: {},
    inbox: [], feed: [], gut: { streak: 0, tags: {} },
    sprint: { best: 0, runs: 0, run: null, last: null, recent: [], history: [], seen: [] },
    series: [], log: { hooks: [], drafts: [] }, pity: { epic: 0, legendary: 0 },
    shop: { themes: ['neon'], theme: 'neon', rerolls: 0 },
    settings: { sound: true },
    sessions: [], caps: {},
  };
}

// ---------- core helpers ----------
function uid(S, p) { return `${p}${(S.seq++).toString(36)}`; }
function bump(S, key, n = 1) { S.counters[key] = (S.counters[key] || 0) + n; }
function setMax(S, key, v) { if ((S.counters[key] || 0) < v) S.counters[key] = v; }
function addToSet(S, key, val) { const a = (S.sets[key] ||= []); if (!a.includes(val)) a.push(val); S.counters[key] = a.length; }
function feed(S, ctx, icon, text) { S.feed.unshift({ ts: ctx.now, icon, text }); if (S.feed.length > 80) S.feed.length = 80; }
function capOk(S, ctx, key, max) {
  const day = dayKey(ctx.now, S.profile.tz); const c = (S.caps[key] ||= { day, n: 0 });
  if (c.day !== day) { c.day = day; c.n = 0; }
  if (c.n >= max) return false; c.n++; return true;
}
// The Gut Check table limit grows as the player does: 100 until level 9, then +50 a level, 300 at most.
export const stakeCap = (S) => Math.min(300, 100 + 50 * Math.max(0, (S.level || 1) - 9));
export function isUnlocked(S, id) {
  if (S.unlocked[id]) return true;
  const def = APPS.find((a) => a.id === id) || FEATURES.find((f) => f.id === id);
  return def ? S.level >= def.level : true;
}
export function flowMult(S, now) {
  if (!S.flow.chain || now - S.flow.last > FLOW_WINDOW_MS) return 1;
  return 1 + Math.min(10, Math.max(0, S.flow.chain - 1)) * 0.05;
}
function touchFlow(S, E, ctx) {
  const alive = S.flow.chain && ctx.now - S.flow.last <= FLOW_WINDOW_MS;
  S.flow.chain = alive ? S.flow.chain + 1 : 1; S.flow.last = ctx.now;
  setMax(S, 'flow_best', S.flow.chain);
  if (S.flow.chain === 3 && !S._flowTold) { S._flowTold = true; say(S, E, ctx, 'See “Flow” in the top bar? Every creative action within 4 minutes of the last one adds +5% XP, up to ×1.5. Let the bar run out and it resets. That is the whole trick: keep making things.', 'mo', true); }
  if (S.flow.chain === 6 || S.flow.chain === 11) mo(S, E, ctx, 'flowHigh');
}

// Moments Mo always speaks for. Everything else is chatter: rate-limited and never repeated back to back.
const MO_ALWAYS = new Set(['welcome', 'firstHook', 'firstShipReal', 'shippedReal', 'streakLost', 'comeback', 'revenueFirst', 'unlockApp', 'levelUp', 'dailyAllDone', 'logoff', 'idleNudge']);
const MO_GAP_MS = 150000;   // chatter at most every two and a half minutes; milestones always speak
export function shortName(S) { const n = String(S.profile.name || '').split(/\s+[—–|:·-]\s+|[,(]/)[0].trim(); const w = n.split(/\s+/); const lead = /^(the|a|an|my|our|your|mr|mrs|ms|dr|team|its|it's)$/i.test(w[0] || ''); return (w.length > 2 && !lead ? w[0] : n) || 'you'; }
function mo(S, E, ctx, key, vars = {}, from = 'mo') {
  const pool = (MO_LINES[key] && MO_LINES[key].length ? MO_LINES[key] : FALLBACK_MO[key]) || [];
  if (!pool.length) return;
  const always = MO_ALWAYS.has(key);
  if (!always && (S.settings?.quietMo || S.settings?.focus || ctx.now - (S._moAt || 0) < MO_GAP_MS)) return; // quiet mode: milestones only
  if (S.settings?.focus && key === 'levelUp') return;   // Focus mode already shows the level as one line
  const recent = S._moRecent || [];
  const fresh = pool.filter((l) => !recent.includes(l));
  if (!fresh.length && !always) return;
  const line = pick(fresh.length ? fresh : pool, ctx.rng);
  S._moRecent = [...recent, line].slice(-24); S._moAt = ctx.now;
  say(S, E, ctx, fill(line, { name: shortName(S), ...vars }), from);
}
// A "letter" is worth opening the Inbox for; chatter is shown once as a toast and filed as read.
function say(S, E, ctx, text, from = 'mo', letter = false) {
  const msg = { id: uid(S, 'm'), from, text, ts: ctx.now, read: !letter, letter: !!letter };
  S.inbox.push(msg); if (S.inbox.length > 120) S.inbox.splice(0, S.inbox.length - 120);
  E.push({ type: 'mo', from, text, letter: !!letter });
}
// An envelope is the one thing the Inbox badge counts: a note from Mo with something in it to claim.
// Sent once each, at a handful of real firsts, so opening the Inbox always pays.
function envelope(S, E, ctx, key, text, gift) {
  S.flags ||= {}; if (S.flags[`env_${key}`]) return; S.flags[`env_${key}`] = ctx.now;
  S.inbox.push({ id: uid(S, 'm'), from: 'mo', text, ts: ctx.now, read: false, letter: true, gift, claimed: false });
  if (S.inbox.length > 120) S.inbox.splice(0, S.inbox.length - 120);
  E.push({ type: 'envelope', text: clip(text, 90) });
}

function grantXp(S, E, ctx, amount, reason, opts = {}) {
  const fm = opts.flow ? flowMult(S, ctx.now) : 1;
  const sm = opts.skill ? 1 + 0.02 * (skillLevel(S.skills[opts.skill] || 0) - 1) : 1;
  const mult = fm * sm;
  const amt = Math.max(1, Math.round(amount * mult));
  S.xp += amt; bump(S, 'xp_total', amt);
  // Two different bonuses, reported apart so "×1.5" always means Flow and the skill bonus reads as a percent.
  E.push({ type: 'xp', amount: amt, reason, mult: Math.round(mult * 100) / 100, flow: Math.round(fm * 10) / 10, skillPct: Math.round((sm - 1) * 100), skill: opts.skill && sm > 1 ? SKILLS[opts.skill].name : null });
  if (opts.skill) {
    const before = skillLevel(S.skills[opts.skill] || 0);
    S.skills[opts.skill] = (S.skills[opts.skill] || 0) + Math.round(amount);
    const after = skillLevel(S.skills[opts.skill]);
    if (after > before) { E.push({ type: 'skill', skill: opts.skill, name: SKILLS[opts.skill].name, level: after }); feed(S, ctx, '▲', `${SKILLS[opts.skill].name} skill reached level ${after}`); }
  }
  const lv = levelFromXp(S.xp).level;
  while (S.level < lv) {
    S.level++;
    const unlocks = [...APPS, ...FEATURES].filter((a) => a.level === S.level && !S.unlocked[a.id]);
    const rw = levelReward(S.level);
    giveLoot(S, E, ctx, rw, null);
    E.push({ type: 'levelup', level: S.level, title: titleFor(S.level), unlocks: unlocks.map((u) => ({ id: u.id, name: u.name, blurb: u.blurb, where: u.where || null })), reward: rw });
    feed(S, ctx, '⬆', `Reached level ${S.level} — ${titleFor(S.level)}`);
    for (const u of unlocks) S.unlocked[u.id] = true;
    // apps land on the dock; features live inside another screen, so say where
    const apps = unlocks.filter((u) => APPS.includes(u)); const feats = unlocks.filter((u) => !APPS.includes(u));
    if (apps.length) mo(S, E, ctx, 'unlockApp', { app: apps.map((u) => u.name).join(' + ') });
    for (const f of feats) say(S, E, ctx, `${f.name} unlocked. ${f.where || f.blurb}.`, 'mo');
    if (!unlocks.length) mo(S, E, ctx, 'levelUp', { level: S.level, title: titleFor(S.level) });
  }
  setMax(S, 'level', S.level);
}
function giveLoot(S, E, ctx, rw, reason) {
  if (!rw) return;
  if (rw.coins) { S.coins += rw.coins; bump(S, 'coins_earned', rw.coins); }
  if (rw.packs) S.packs += rw.packs;
  if (rw.rare) { S.rarePacks += rw.rare; }
  if (rw.title && !S.titles.includes(rw.title)) S.titles.push(rw.title);
  if (reason !== null) E.push({ type: 'loot', coins: rw.coins || 0, packs: (rw.packs || 0), rare: rw.rare || 0, title: rw.title || null, reason });
  if (rw.xp) grantXp(S, E, ctx, rw.xp, reason || 'reward');
}

function touchStreak(S, E, ctx) {
  const today = dayKey(ctx.now, S.profile.tz);
  if (S.streak.lastDay === today) return;
  const yest = dayKey(ctx.now - DAY, S.profile.tz);
  S.streak.current = S.streak.lastDay === yest ? S.streak.current + 1 : 1;
  S.streak.lastDay = today;
  if (S.streak.current > S.streak.best) S.streak.best = S.streak.current;
  setMax(S, 'streak_best', S.streak.best);
  bump(S, 'days_active');
  E.push({ type: 'streak', days: S.streak.current });
  feed(S, ctx, '🔥', `Creation streak: ${S.streak.current} day${S.streak.current > 1 ? 's' : ''}`);
  if (S.streak.current > 1) mo(S, E, ctx, 'streakKept', { days: S.streak.current });
  const rung = streakReward(S.streak.current); if (rung) giveLoot(S, E, ctx, rung, `Day ${S.streak.current} streak`);
  const h = localHour(ctx.now, S.profile.tz);
  if (h < 4) bump(S, 'night_actions'); if (h >= 5 && h < 7) bump(S, 'dawn_actions');
}
function checkStreakOnReturn(S, E, ctx) {
  if (!S.streak.lastDay || !S.streak.current) return;
  const today = dayKey(ctx.now, S.profile.tz); const yest = dayKey(ctx.now - DAY, S.profile.tz);
  if (S.streak.lastDay === today || S.streak.lastDay === yest) return;
  const twoAgo = dayKey(ctx.now - 2 * DAY, S.profile.tz);
  if (S.streak.lastDay === twoAgo && S.streak.freezes > 0) {
    S.streak.freezes--; S.streak.lastDay = yest;
    E.push({ type: 'toast', tone: 'info', text: `Streak Freeze used — your ${S.streak.current}-day streak survives.` });
    feed(S, ctx, '❄', 'A Streak Freeze saved your streak'); return;
  }
  E.push({ type: 'toast', tone: 'bad', text: `Your ${S.streak.current}-day streak ended. Day one starts now.` });
  S.streak.current = 0; mo(S, E, ctx, 'streakLost');
}

// ---------- quests ----------
function isLongform(S) { const P = PLATFORMS[S.profile.mains[0]]; return !!P && ['article', 'video'].includes(P.kinds[0]); }
function dealEncore(S, ctx, n) {
  const avail = ENCORE_POOL.filter((q) => questAvailable(S, q)); const chosen = []; const gos = new Set();
  const bag = [...avail].sort(() => ctx.rng() - 0.5);
  for (const q of bag) { if (chosen.length >= 3) break; if (gos.has(q.go) && bag.length - bag.indexOf(q) > 3 - chosen.length) continue; chosen.push(q); gos.add(q.go); }
  for (const q of bag) { if (chosen.length >= 3) break; if (!chosen.includes(q)) chosen.push(q); }
  S.daily.encore = { n, quests: chosen.map((d) => mkQuest(S, d)), chest: 'locked' };
}
function questAvailable(S, q) {
  if (q.longform && !isLongform(S)) return false;
  if (q.shortform && isLongform(S)) return false;
  if (q.needs && !isUnlocked(S, q.needs)) return false;
  if (q.real && !Object.keys(S.platforms).length) return false;
  return true;
}
// Chinese drafts are counted in 字 on the page, so word quests read in 字 too: two 字 are one word of credit.
function questText(S, def) { return S.profile.lang === 'zh' && def.metric === 'words' ? def.text.replace(/([\d,]+)( more)? words/i, (m, n) => `${(Number(n.replace(/,/g, '')) * 2).toLocaleString('en-US')} 字`) : def.text; }
function mkQuest(S, def) { return { id: def.id, base: S.counters[def.metric] || 0, done: false }; }
function questProgress(S, def, q) { return Math.max(0, Math.min(def.goal, (S.counters[def.metric] || 0) - (def.abs ? 0 : q.base))); }

function ensurePeriodic(S, ctx) {
  const today = dayKey(ctx.now, S.profile.tz);
  if (!S.daily || S.daily.day !== today) {
    const rng = seeded(hash(S.id + today));
    const avail = DAILY_POOL.filter((q) => questAvailable(S, q));
    const long = isLongform(S);
    const studio = avail.filter((q) => ['d_hooks', 'd_improve', 'd_ideas', ...(long ? [] : ['d_words']), ...((S.counters.drafts || 0) > 0 ? ['d_notes'] : [])].includes(q.id));
    const writer = PLATFORMS[S.profile.mains[0]]?.kinds?.[0] === 'article';
    const finish = avail.filter((q) => q.id === (long ? (writer ? 'd_progress' : 'd_script') : 'd_piece'));
    const other = avail.filter((q) => !studio.includes(q) && !finish.includes(q) && !['d_piece', 'd_progress', 'd_script', 'd_words', 'd_notes'].includes(q.id));
    const chosen = [pick(studio, rng), ...finish];
    const pool = other.length ? other : studio.filter((q) => !chosen.includes(q));
    const real = pool.filter((q) => q.real);
    // if the player has real accounts, one daily always points at the real world
    const third = real.length && rng() < 0.7 ? pick(real, rng) : pick(pool, rng);
    if (third && !chosen.includes(third)) chosen.push(third);
    while (chosen.length < 3) { const q = pick(avail.filter((x) => !chosen.includes(x)), rng); if (!q) break; chosen.push(q); }
    S.daily = { day: today, quests: chosen.map((d) => mkQuest(S, d)), chest: 'locked', encore: null };
  }
  const wk = weekKey(ctx.now, S.profile.tz);
  if (!S.weekly || S.weekly.week !== wk) {
    const rng = seeded(hash(S.id + wk));
    const avail = WEEKLY_POOL.filter((q) => questAvailable(S, q));
    const chosen = []; const bag = [...avail];
    while (chosen.length < 3 && bag.length) chosen.push(bag.splice(Math.floor(rng() * bag.length), 1)[0]);
    S.weekly = { week: wk, quests: chosen.map((d) => mkQuest(S, d)) };
  }
  if (S.bountyHeat.day !== today) S.bountyHeat = { day: today, n: 0 };
  fillBounties(S, ctx);
}
function fillBounties(S, ctx) {
  const slots = isUnlocked(S, 'bounty3') ? 3 : 2;
  S.bounties = S.bounties.filter((b) => !b.done);
  let guard = 0;
  while (S.bounties.length < slots && guard++ < 20) {
    const taken = new Set(S.bounties.map((b) => b.id));
    const avail = BOUNTY_POOL.filter((q) => questAvailable(S, q) && !taken.has(q.id) && q.id !== S._lastBounty);
    if (!avail.length) break;
    const d = pick(avail, ctx.rng); S.bounties.push(mkQuest(S, d));
  }
}
function chapterState(S, id) { return (S.story[id] ||= { active: false, done: false, claimed: {}, idx: 0 }); }
function activateChapter(S, E, ctx, ch) {
  const cs = chapterState(S, ch.id); if (cs.active || cs.done) return;
  cs.active = true; cs.bases = {};
  for (const st of ch.steps) cs.bases[st.id] = S.counters[st.metric] || 0;
  E.push({ type: 'chapter', id: ch.id, name: ch.name, intro: ch.intro });
  feed(S, ctx, '📖', `New chapter: ${ch.name}`);
  if (ch.sequential) applyStepUnlock(S, E, ctx, ch.steps[0]);
  else for (const st of ch.steps) applyStepUnlock(S, E, ctx, st);
}
function applyStepUnlock(S, E, ctx, st) {
  if (!st?.unlock || isUnlocked(S, st.unlock)) return;
  S.unlocked[st.unlock] = true;
  const def = APPS.find((a) => a.id === st.unlock) || FEATURES.find((f) => f.id === st.unlock);
  E.push({ type: 'unlock', id: st.unlock, name: def?.name || st.unlock, blurb: def?.blurb || '' });
  feed(S, ctx, '🔓', `Unlocked ${def?.name || st.unlock}`);
  if (APPS.includes(def)) mo(S, E, ctx, 'unlockApp', { app: def.name }); else say(S, E, ctx, `${def?.name || st.unlock} unlocked. ${def?.where || def?.blurb || ''}.`, 'mo', true);
}
function stepProgress(S, cs, st) { return Math.max(0, Math.min(st.goal, (S.counters[st.metric] || 0) - (st.abs ? 0 : cs.bases?.[st.id] || 0))); }

function settle(S, E, ctx) {
  if (!S.profile.onboarded) return;
  ensurePeriodic(S, ctx);
  S.counters.cards_unique = Object.keys(S.cards).length;
  let changed = true; let guard = 0;
  while (changed && guard++ < 12) {
    changed = false;
    // story
    for (const ch of CHAPTERS) {
      const cs = chapterState(S, ch.id);
      if (!cs.active && !cs.done && (!ch.after || S.story[ch.after]?.done)) { activateChapter(S, E, ctx, ch); changed = true; }
      if (!cs.active || cs.done) continue;
      const live = ch.sequential ? [ch.steps[cs.idx]].filter(Boolean) : ch.steps.filter((st) => !cs.claimed[st.id]);
      for (const st of live) {
        if (stepProgress(S, cs, st) < st.goal) continue;
        cs.claimed[st.id] = ctx.now; changed = true;
        E.push({ type: 'quest', kind: 'story', text: st.text, reward: st.reward, boss: !!st.boss });
        feed(S, ctx, '★', `Story: ${st.text}`);
        giveLoot(S, E, ctx, st.reward, `Story: ${clip(st.text, 50)}`);
        if (ch.sequential) { cs.idx++; applyStepUnlock(S, E, ctx, ch.steps[cs.idx]); }
      }
      if (ch.steps.every((st) => cs.claimed[st.id])) {
        cs.done = true; cs.active = false; changed = true;
        S.chests.push({ id: uid(S, 'c'), kind: 'chapter', name: `${ch.name} complete`, reward: ch.reward });
        E.push({ type: 'chapterDone', id: ch.id, name: ch.name });
        feed(S, ctx, '🏁', `Chapter complete: ${ch.name}`);
      }
    }
    // daily
    for (const q of S.daily.quests) {
      const def = DAILY_POOL.find((d) => d.id === q.id); if (!def || q.done) continue;
      if (questProgress(S, def, q) >= def.goal) {
        q.done = true; changed = true; bump(S, 'quests_daily');
        E.push({ type: 'quest', kind: 'daily', text: questText(S, def), reward: def.reward });
        feed(S, ctx, '☀', `Daily: ${def.text}`);
        giveLoot(S, E, ctx, def.reward, 'Daily quest');
        if (S.daily.quests.every((x) => x.done) && S.daily.chest === 'locked') {
          S.daily.chest = 'ready'; S.chests.push({ id: uid(S, 'c'), kind: 'daily', name: 'Daily chest', reward: DAILY_CHEST });
          mo(S, E, ctx, 'dailyAllDone');
        }
      }
    }
    for (const q of S.daily.encore?.quests || []) {
      const def = ENCORE_POOL.find((d) => d.id === q.id); if (!def || q.done) continue;
      if (questProgress(S, def, q) >= def.goal) {
        q.done = true; changed = true;
        E.push({ type: 'quest', kind: 'encore', text: questText(S, def), reward: def.reward });
        feed(S, ctx, '✦', `Encore: ${def.text}`);
        giveLoot(S, E, ctx, def.reward, 'Encore quest');
        const nth = S.daily.encore.quests.filter((x) => x.done).length; const step = ENCORE_STEPS[nth - 1];
        if (step) giveLoot(S, E, ctx, step, `Encore, number ${nth} of ${S.daily.encore.quests.length}`);
        if (S.daily.encore.quests.every((x) => x.done) && S.daily.encore.chest === 'locked') {
          S.daily.encore.chest = 'ready'; bump(S, 'encores');
          S.chests.push({ id: uid(S, 'c'), kind: 'encore', name: S.daily.encore.n > 1 ? 'Double Encore chest' : 'Encore chest', reward: ENCORE_CHEST });
        }
      }
    }
    for (const q of S.weekly.quests) {
      const def = WEEKLY_POOL.find((d) => d.id === q.id); if (!def || q.done) continue;
      if (questProgress(S, def, q) >= def.goal) {
        q.done = true; changed = true;
        E.push({ type: 'quest', kind: 'weekly', text: questText(S, def), reward: def.reward });
        feed(S, ctx, '📅', `Weekly: ${def.text}`);
        giveLoot(S, E, ctx, def.reward, 'Weekly quest');
      }
    }
    // bounties
    for (const q of S.bounties) {
      const def = BOUNTY_POOL.find((d) => d.id === q.id); if (!def || q.done) continue;
      if (questProgress(S, def, q) >= def.goal) {
        q.done = true; changed = true; bump(S, 'bounties'); S._lastBounty = q.id;
        S.bountyHeat.n++;
        const heat = 1 + Math.min(10, S.bountyHeat.n - 1) * 0.1;
        const rw = { xp: Math.round(def.reward.xp * heat), coins: Math.round(def.reward.coins * heat) };
        if (S.bountyHeat.n % 5 === 0) rw.packs = 1;
        E.push({ type: 'quest', kind: 'bounty', text: questText(S, def), reward: rw, heat: Math.round(heat * 10) / 10 });
        feed(S, ctx, '◆', `Bounty: ${def.text}`);
        giveLoot(S, E, ctx, rw, 'Bounty');
      }
    }
    if (S.bounties.some((b) => b.done)) { fillBounties(S, ctx); changed = true; }
    // achievements
    for (const a of ACHIEVEMENTS) {
      if (S.achievements[a.id]) continue;
      if ((S.counters[a.metric] || 0) >= a.goal) {
        S.achievements[a.id] = ctx.now; changed = true;
        S.coins += a.coins; bump(S, 'coins_earned', a.coins);
        E.push({ type: 'achievement', id: a.id, name: a.name, blurb: a.blurb, coins: a.coins });
        feed(S, ctx, '🏆', `Trophy: ${a.name}`);
        if (a.coins >= 150 && ctx.rng() < 0.5) mo(S, E, ctx, 'achievement', { title: a.name });   // Mo only remarks on the big ones
      }
    }
  }
}

// ---------- cards ----------
// How much a card belongs in this player's packs (0 = never).
export function cardFit(S, c) {
  const mains = S.profile.mains || []; const zh = S.profile.lang === 'zh';
  if ((c.lang || 'en') === 'zh' && !zh) return 0;
  const kinds = new Set(mains.flatMap((m) => PLATFORMS[m]?.kinds || []));
  if (c.deck === 'intel') return c.platform === 'general' || mains.includes(c.platform) ? 1 : 0.06;
  if (c.deck === 'format') return !c.kinds || c.kinds.some((k) => kinds.has(k)) ? 1 : 0.15;
  let w = 1;
  if (c.bestFor?.length) w = c.bestFor.some((p) => mains.includes(p)) ? 1.3 : 0.6;
  if (zh) w *= (c.lang || 'en') === 'zh' ? 3 : 0.8;
  return w;
}
const RARE_SLOT_W = { rare: 60, epic: 32, legendary: 8 };
function drawCard(S, ctx, minRarity, opts = {}) {
  const order = ['common', 'rare', 'epic', 'legendary'];
  const allowed = order.slice(order.indexOf(opts.force || minRarity || 'common'));
  const wOf = (r) => (minRarity === 'rare' ? RARE_SLOT_W[r] : RARITY[r].w);
  const total = allowed.reduce((a, r) => a + wOf(r), 0);
  let roll = ctx.rng() * total; let rar = allowed[0];
  for (const r of allowed) { roll -= wOf(r); if (roll <= 0) { rar = r; break; } }
  if (opts.force) rar = opts.force;
  const fits = ALL_CARDS.filter((c) => cardFit(S, c) > 0 && !opts.skip?.has(c.id));
  let pool = fits.filter((c) => c.rarity === rar);
  if (!pool.length) pool = fits.length ? fits : ALL_CARDS;
  const fresh = pool.filter((c) => !S.cards[c.id] && cardFit(S, c) >= 0.5);
  if (opts.wantNew && !fresh.length) { const anyNew = fits.filter((c) => !S.cards[c.id] && cardFit(S, c) >= 0.5 && order.indexOf(c.rarity) >= order.indexOf(minRarity || 'common')); if (anyNew.length) return pickWeighted(anyNew, (c) => cardFit(S, c) * RARITY[c.rarity].w, ctx.rng); }
  const from = fresh.length && (opts.wantNew || ctx.rng() < 0.65) ? fresh : pool;
  return pickWeighted(from, (c) => cardFit(S, c), ctx.rng);
}
function addCard(S, E, ctx, card, silent) {
  const isNew = !S.cards[card.id];
  S.cards[card.id] = (S.cards[card.id] || 0) + 1;
  let dust = 0;
  if (isNew) { S.newCards.push(card.id); } else { dust = RARITY[card.rarity]?.dust || 5; S.coins += dust; bump(S, 'coins_earned', dust); }
  if (!silent) E.push({ type: 'card', id: card.id, name: card.name, rarity: card.rarity, deck: card.deck, isNew, dust });
  if (isNew && card.deck === 'hook') checkSet(S, E, ctx, card.type);
  return { id: card.id, name: card.name, rarity: card.rarity, deck: card.deck, isNew, dust };
}
// Sets: the hook formulas of one move. Three of them is a trio, all of them a full set; each pays once.
export const SET_REWARDS = { trio: { coins: 40 }, full: { coins: 100, packs: 1 } };
export function setProgress(S, type) {
  const cards = HOOK_CARDS.filter((c) => c.type === type && cardFit(S, c) > 0);
  return { type, have: cards.filter((c) => S.cards[c.id]).length, total: cards.length, stage: (S.sets || {})[type] || 0 };
}
function checkSet(S, E, ctx, type) {
  const p = setProgress(S, type); const sets = (S.sets ||= {}); const name = HOOK_TYPES[type] || type;
  if (p.stage < 1 && p.have >= Math.min(3, p.total)) { sets[type] = 1; bump(S, 'set_trios'); giveLoot(S, E, ctx, SET_REWARDS.trio, `Trio: three ${name} formulas`); }
  if ((sets[type] || 0) < 2 && p.total > 3 && p.have >= p.total) { sets[type] = 2; bump(S, 'sets_full'); giveLoot(S, E, ctx, SET_REWARDS.full, `Full set: every ${name} formula`); feed(S, ctx, '▚', `Completed the ${name} set`); }
}

// ---------- pieces ----------
function getPiece(S, id) { const p = S.pieces.find((x) => x.id === id); if (!p) throw err('That piece no longer exists.'); return p; }
function pctx(S, p) { return { platform: p.platform, kind: p.kind, topic: p.topic, promise: p.promise, hook: p.hook, niche: S.profile.niche }; }
// Tips the player has already been shown lately, so the grader rewords or drops a note instead of repeating it.
function recentTips(S) {
  const fromPieces = [...S.pieces].sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0)).slice(0, 6).flatMap((p) => (p.hooks || []).slice(-5).flatMap((h) => h.tips || []));
  const fromSprint = (S.sprint?.run?.rounds || []).flatMap((r) => r.tips || []);
  return [...fromPieces, ...fromSprint].slice(-60);
}
function finishPiece(S, E, ctx, p) {
  if (p.finishedAt) return false;
  p.finishedAt = ctx.now;
  bump(S, 'pieces_done'); bump(S, `piece_${p.kind}`);
  if ((S.counters.pieces_done || 0) === 1) envelope(S, E, ctx, 'first_piece', `${shortName(S)}, first one is in the can. Agents take ten percent. I am sending mine back this once. Spend it on a pack.`, { coins: 60, packs: 1 });
  if ((S.counters.pieces_done || 0) === 3) envelope(S, E, ctx, 'third_piece', 'Three finished pieces is a body of work, small but real. I put something rare in this one.', { coins: 40, rare: 1 });
  addToSet(S, 'kinds_used', p.kind); addToSet(S, 'platforms_used', p.platform);
  if (['article', 'video'].includes(p.kind)) bump(S, 'long_pieces_done');
  const c = craftOf(p); p.craft = c;
  if (c.grade === 'S') bump(S, 'all_s_pieces');
  if (ctx.now - p.createdAt < 6 * 60000 && !p.remixOf) bump(S, 'speedruns');
  touchStreak(S, E, ctx);
  const sr = p.seriesId ? (S.series || []).find((x) => x.id === p.seriesId) : null;
  if (sr && !sr.eps.includes(p.id)) {
    sr.eps.push(p.id); sr.lastEpAt = ctx.now; const n = sr.eps.length; p.episode = n;
    bump(S, 'series_eps'); setMax(S, 'series_best', n);
    grantXp(S, E, ctx, 20 + 10 * Math.min(n, 8), `${clip(sr.name, 30)} — episode ${n}`, { skill: 'consistency' });
    if (n % 3 === 0) giveLoot(S, E, ctx, { packs: 1 }, `${clip(sr.name, 30)}: ${n} episodes`);
    E.push({ type: 'episode', series: sr.name, n });
    feed(S, ctx, '▤', `${sr.name}: episode ${n} done`);
  }
  return true;
}
const MARK = /^\s*(?:\[[^\]]{1,40}\]\s*)+|^\s*#{1,3}\s+|^\s*\d{1,2}[\/.)]\s+/;
const unmark = (line) => String(line).replace(MARK, '').trim();
function bodyLines(text) { return String(text || '').split('\n').map(unmark).filter((x) => x && !/^(caption|标题|文案)\s*[:：]/i.test(x) && !/^[…. ]+$/.test(x)); }
function firstLineIs(body, hook) { const first = String(body || '').split('\n').find((x) => x.trim()); return !!first && !!hook && unmark(first).toLowerCase() === hook.trim().toLowerCase(); }
// When the hook changes, the draft's opening line changes with it (if it was still the old hook).
function swapHook(p, oldHook, newHook) {
  if (!p.body || !oldHook || oldHook === newHook || !firstLineIs(p.body, oldHook)) return false;
  const lines = p.body.split('\n'); const i = lines.findIndex((x) => x.trim());
  const m = lines[i].match(MARK); lines[i] = (m ? m[0] : '') + newHook; p.body = lines.join('\n'); return true;
}
function wordBag(text) { const bag = new Map(); for (const w of String(text || '').toLowerCase().match(/[\p{L}\p{N}']+/gu) || []) bag.set(w, (bag.get(w) || 0) + 1); return bag; }
// Words in `body` that were not already in `base` (so a remix only earns credit for new writing).
function newWords(body, base, total) { if (!base) return total; const a = wordBag(body); const b = wordBag(base); let all = 0; let kept = 0; for (const [w, n] of a) { all += n; kept += Math.min(n, b.get(w) || 0); } return all ? Math.round(total * (1 - kept / all)) : 0; }
function setHook(p, h) { const old = p.hook; p.hook = h.text; p.hookScore = { score: h.score, grade: h.grade, type: h.type }; return swapHook(p, old, h.text); }
// A piece is only as strong as the line people see first: the craft score cannot run more than 14 points
// ahead of the hook, so a C hook never banks as craft A.
const craftOf = (p) => craftScore(p);   // the scorer holds craft to the hook's level (hook + 12 at most)
function recraft(p) { if (p.preflight) p.craft = craftOf(p); }
function logPush(S, key, row, max) { const L = (S.log ||= { hooks: [], drafts: [] }); (L[key] ||= []).push(row); if (L[key].length > max) L[key].shift(); }
function adaptBody(orig, kind, limit) {
  const hook = orig.hook || orig.topic;
  const raw = String(orig.body || '').split('\n');
  const ctaLine = raw.find((x) => /^\s*\[(cta|call to action)[^\]]*\]/i.test(x)); const cta = ctaLine ? unmark(ctaLine) : '';
  let lines = bodyLines(orig.body).filter((x) => x.toLowerCase() !== hook.toLowerCase() && x !== cta);
  if (lines.length < 3) { const st = textStats(lines.join(' ')); if (st.sentences.length > lines.length) lines = st.sentences.filter((x) => x.toLowerCase() !== hook.toLowerCase()); }
  const rest = lines.slice(0, 16); const end = rest.length > 2 ? rest[rest.length - 1] : '';
  const mid = end ? rest.slice(0, -1) : rest;
  if (kind === 'short') return [`[HOOK] ${hook}`, ...mid.slice(0, 6).map((x, i) => `[BEAT ${i + 1}] ${x}`), `[PAYOFF] ${end}`, `[CTA] ${cta}`].join('\n');
  if (kind === 'video') return [`[HOOK — first 30s] ${hook}`, '[SETUP] ', ...mid.slice(0, 10).map((x, i) => `[${i + 1}] ${x}`), `[PAYOFF] ${end}`, `[CTA] ${cta}`].join('\n\n');
  if (kind === 'carousel') return [clip(hook, 80), ...mid.slice(0, 7).map((x) => clip(x, 110)), clip(end || cta || 'Save this for later →', 110)].join('\n');
  if (kind === 'post') return [hook, '', ...rest.slice(0, 3)].join('\n');
  if (kind === 'thread') { const out = [hook]; for (const x of rest) out.push(clip(x, limit || 280)); if (cta) out.push(clip(cta, limit || 280)); return out.join('\n\n'); }
  if (kind === 'article') return [`# ${hook}`, '', rest.slice(0, 3).join(' '), '', '## The setup', '', '## What actually happened', '', rest.slice(3, 8).join(' '), '', '## What to do with this', ''].join('\n');
  return rest.join('\n');
}

// ---------- actions ----------
const A = {};

A['session.start'] = (S, E, ctx, a) => {
  if (typeof a.tz === 'number' && Math.abs(a.tz) <= 840) S.profile.tz = a.tz;
  const open = S.sessions[S.sessions.length - 1];
  // A reload or a dropped tab is the same sitting: resume if the last heartbeat is fresh.
  if (open && !open.end && ctx.now - open.last < SESSION_RESUME_MS) { open.last = ctx.now; return { resumed: true }; }
  if (open && !open.end) { open.end = open.last; open.reason = open.reason || 'left without logging off'; }
  const prev = S.sessions[S.sessions.length - 1];
  S.sessions.push({ start: ctx.now, last: ctx.now, end: null, actions: 0, activeMin: 0, lastActiveMin: -1, xpStart: S.xp, reason: null });
  if (S.sessions.length > 400) S.sessions.shift();
  bump(S, 'sessions');
  if (!S.profile.onboarded) return;
  checkStreakOnReturn(S, E, ctx);
  if (prev) {
    const gap = ctx.now - (prev.end || prev.last);
    if (gap > 20 * 3600000) mo(S, E, ctx, 'comeback'); else if (gap > 10 * 60000) mo(S, E, ctx, 'comebackSameDay');
    if (gap > 6 * 3600000 && ALGO_LINES.length) say(S, E, ctx, pick(ALGO_LINES, ctx.rng), 'algo');
  }
};
A['session.end'] = (S, E, ctx, a) => {
  const s = S.sessions[S.sessions.length - 1]; if (!s || s.end) return;
  // The session ends when the player asked to log off, not when they finished typing why.
  const waited = Number(a.waitedMs); s.end = Math.max(s.start, ctx.now - (Number.isFinite(waited) && waited > 0 ? Math.min(Math.floor(waited), 20 * 60000) : 0));
  s.reason = clip(a.reason || '', 600) || null; s.xpEnd = S.xp;
  setMax(S, 'longest_session_min', Math.floor((s.end - s.start) / 60000));
  mo(S, E, ctx, 'logoff');
  E.push({ type: 'sessionEnd', minutes: Math.floor((s.end - s.start) / 60000), xp: S.xp - s.xpStart, actions: s.actions });
};
A['session.beat'] = (S, E, ctx, a) => { if (a.active === true && S.flow?.chain && ctx.now - S.flow.last <= FLOW_WINDOW_MS) S.flow.last = ctx.now; };

A.onboard = (S, E, ctx, a) => {
  const name = clip(String(a.name || '').trim(), 40); if (name.length < 2) throw err('Pick a creator name (at least 2 characters).');
  const niche = NICHES.find((n) => n.id === a.niche) ? a.niche : 'general';
  const arch = ARCHETYPES.find((x) => x.id === a.archetype) ? a.archetype : 'educator';
  const mains = (Array.isArray(a.platforms) ? a.platforms : []).filter((p) => PLATFORMS[p]).slice(0, 10);
  if (!mains.length) throw err('Pick at least one platform you want to grow on.');
  const first = !S.profile.onboarded;
  Object.assign(S.profile, { onboarded: true, lang: a.lang === 'zh' ? 'zh' : 'en', name, niche, nicheLabel: clip(String(a.nicheLabel || '').trim(), 60), archetype: arch, goal: clip(String(a.goal || '').trim(), 160), mains });
  if (!first) return;
  // starter deck: useful from minute one
  const starters = [];
  for (const t of ['curiosity', 'number_list', 'story']) { const c = HOOK_CARDS.find((h) => h.type === t && h.rarity === 'common'); if (c) starters.push(c); }
  starters.push(...FORMAT_CARDS.filter((f) => f.rarity === 'common').slice(0, 2));
  const intel = INTEL_CARDS.find((i) => i.platform === mains[0] && i.rarity === 'common') || INTEL_CARDS.find((i) => i.platform === 'general');
  if (intel) starters.push(intel);
  for (const c of starters) addCard(S, E, ctx, { ...c, deck: CARD_BY_ID[c.id]?.deck }, true);
  S.newCards = [];
  feed(S, ctx, '✦', `${name} booted CreatorOS`);
  mo(S, E, ctx, 'welcome');
  say(S, E, ctx, `Here's the deal: nothing in here is fake. The platforms are real, the posts are real, the numbers are real. I just make the work feel like a game. Start in the Studio — write one hook.`);
};

A['profile.update'] = (S, E, ctx, a) => {
  if (a.name !== undefined) { const n = clip(String(a.name).trim(), 40); if (n.length >= 2) S.profile.name = n; }
  if (a.niche && NICHES.find((n) => n.id === a.niche)) S.profile.niche = a.niche;
  if (a.nicheLabel !== undefined) S.profile.nicheLabel = clip(String(a.nicheLabel).trim(), 60);
  if (a.archetype && ARCHETYPES.find((x) => x.id === a.archetype)) S.profile.archetype = a.archetype;
  if (a.goal !== undefined) S.profile.goal = clip(String(a.goal).trim(), 160);
  if (a.lang === 'zh' || a.lang === 'en') S.profile.lang = a.lang;
  if (a.bio !== undefined) S.profile.bio = clip(String(a.bio).trim(), 200);
  if (Array.isArray(a.platforms)) { const m = a.platforms.filter((p) => PLATFORMS[p]); if (m.length) S.profile.mains = m; }
  if (a.title !== undefined && (a.title === null || S.titles.includes(a.title))) S.title = a.title;
  if (a.sound !== undefined) S.settings.sound = !!a.sound;
  if (a.quietMo !== undefined) S.settings.quietMo = !!a.quietMo;
  // Focus mode: the same game with the volume down. Levels, banked pieces and trophies arrive as one line, Mo keeps to milestones.
  if (a.focus !== undefined && !!a.focus !== !!S.settings.focus) { S.settings.focus = !!a.focus; bump(S, 'focus_toggles'); }
};

A['idea.add'] = (S, E, ctx, a) => {
  const text = clip(String(a.text || '').trim(), 280); if (text.length < 6) throw err('Give the idea at least a few words.');
  if (S.ideas.some((i) => i.text.toLowerCase() === text.toLowerCase())) throw err('That idea is already in the bank.');
  const idea = { id: uid(S, 'i'), text, source: a.source || 'me', ref: a.ref ? { title: clip(a.ref.title, 160), url: clip(a.ref.url, 400), source: a.ref.source } : null, hook: a.hook ? clip(a.hook, 280) : null, ts: ctx.now, used: false };
  S.ideas.unshift(idea); if (S.ideas.length > 300) S.ideas.length = 300;
  // A search phrase saved verbatim is a lead, not an idea: three a day count toward quests and XP, the rest are just filed.
  const counted = idea.source !== 'search' || capOk(S, ctx, 'searchidea', 3);
  if (counted) bump(S, 'ideas');
  if (idea.source === 'search') { if (counted) { bump(S, 'trend_ideas'); grantXp(S, E, ctx, 8, 'Real search saved', { skill: 'analytics' }); } else E.push({ type: 'toast', tone: 'info', text: 'Filed. Three saved searches a day count toward quests; after that, turn one into an angle or a piece.' }); }
  else if (idea.source === 'trend') { bump(S, 'trend_ideas'); grantXp(S, E, ctx, 12, 'Trend angle saved', { skill: 'analytics', flow: true }); touchFlow(S, E, ctx); if (ctx.rng() < 0.4) mo(S, E, ctx, 'trendSaved'); }
  else if (capOk(S, ctx, 'idea', 12)) { grantXp(S, E, ctx, 5, 'Idea captured'); if ((S.counters.ideas || 0) === 1) mo(S, E, ctx, 'ideaSaved'); }
  feed(S, ctx, '💡', `Idea: ${clip(text, 70)}`);
  return { ideaId: idea.id };
};
A['idea.del'] = (S, E, ctx, a) => { S.ideas = S.ideas.filter((i) => i.id !== a.id); };

A['piece.new'] = (S, E, ctx, a) => {
  const P = PLATFORMS[a.platform]; if (!P) throw err('Pick a platform.');
  const kind = P.kinds.includes(a.kind) ? a.kind : P.kinds[0];
  const topic = clip(String(a.topic || '').trim(), 200); if (topic.length < 4) throw err('What is this piece about? Give it a topic.');
  const open = S.pieces.filter((p) => !p.finishedAt).length; if (open >= 12) throw err('You have 12 unfinished pieces. Finish or delete one first — the drafts graveyard is full.');
  const fmt = a.formatId && S.cards[a.formatId] ? a.formatId : null;
  const p = {
    id: uid(S, 'p'), createdAt: ctx.now, updatedAt: ctx.now, platform: P.id, kind, topic, promise: clip(String(a.promise || '').trim(), 200),
    formatId: fmt, source: a.source || 'blank', remixOf: null, hooks: [], hook: a.hook ? clip(a.hook, 300) : '', hookScore: null, body: '', draftScore: null, draftDone: false,
    pkg: {}, packageScore: null, packageDone: false, preflight: false, craft: null, status: 'wip', url: null, verified: false, stats: [], wordsCounted: 0,
  };
  if (a.ideaId) { const idea = S.ideas.find((i) => i.id === a.ideaId); if (idea) { idea.used = true; p.source = idea.source; if (idea.hook && !p.hook) p.seedHook = idea.hook; } }
  if (a.seedHook) p.seedHook = clip(a.seedHook, 300);
  const sr = a.seriesId && isUnlocked(S, 'series') ? (S.series || []).find((x) => x.id === a.seriesId) : null;
  if (sr) { p.seriesId = sr.id; p.source = 'series'; const plan = sr.plans.find((x) => x.id === a.planId); if (plan) plan.used = true; }
  S.pieces.unshift(p);
  grantXp(S, E, ctx, 5, 'New piece sparked');
  feed(S, ctx, '✎', `Started: ${clip(topic, 60)} (${P.name} ${KINDS[kind].name})`);
  return { pieceId: p.id };
};
A['piece.del'] = (S, E, ctx, a) => { const p = getPiece(S, a.id); if (p.status === 'shipped') throw err('Shipped pieces are part of your history.'); S.pieces = S.pieces.filter((x) => x.id !== p.id); };

A['piece.hook'] = (S, E, ctx, a) => {
  const p = getPiece(S, a.id); if (p.status === 'shipped') throw err('This piece already shipped.');
  const text = clip(String(a.text || '').replace(/\s+/g, ' ').trim(), 320); if (text.length < 4) throw err('Write a hook first.');
  if (p.hooks.some((h) => h.text.toLowerCase() === text.toLowerCase())) throw err('You already scored that exact hook. Change something and try again.');
  const formula = a.formulaId && S.cards[a.formulaId] && CARD_BY_ID[a.formulaId]?.deck === 'hook' ? a.formulaId : null;
  // the scorer is told which move the formula card asks for, so the card and the grade can never disagree
  // Stock closers wear out: each earlier piece (or Sprint round) that leaned on the same phrase costs the next one points.
  // Rewrites of one piece's hook count once, so polishing a line is never punished.
  const seenHere = (p.stockSeen ||= []);
  const worn = {}; for (const [k, v] of Object.entries(S.stock || {})) worn[k] = seenHere.includes(k) ? Math.max(0, v - 1) : v;
  const r = scoreHook(text, { ...pctx(S, p), formulaType: formula ? CARD_BY_ID[formula].type : null, worn, seenTips: recentTips(S) });
  for (const k of r.stock || []) if (!seenHere.includes(k)) { seenHere.push(k); (S.stock ||= {})[k] = (S.stock[k] || 0) + 1; }
  const prevBest = p.hooks.reduce((m, h) => Math.max(m, gradeRank(h.grade)), -1);
  const onFormula = formula ? (typeof r.onFormula === 'boolean' ? r.onFormula : hookTypeMatches(text, CARD_BY_ID[formula].type)) : null;
  const v = { text, score: r.score, grade: r.grade, dims: r.dims, why: r.why || null, labels: r.labels && Object.keys(r.labels).length ? r.labels : undefined, tips: r.tips, type: r.type, formula, onFormula, ts: ctx.now };
  p.hooks.push(v); if (p.hooks.length > 14) p.hooks.shift();
  p.updatedAt = ctx.now;
  const best = p.hooks.reduce((m, h) => (h.score > m.score ? h : m), p.hooks[0]);
  let swapped = false;
  if (!p.hookLocked || !p.hook) swapped = setHook(p, best);
  recraft(p); logPush(S, 'hooks', { s: r.score, t: r.type, ts: ctx.now }, 80);
  touchFlow(S, E, ctx);
  const first = !(S.counters.hooks > 0);
  bump(S, 'hooks');
  const rank = gradeRank(r.grade);
  if (rank >= 2) {
    bump(S, 'hooks_b'); bump(S, `hooks_type_${r.type}`); if (r.stats.short ?? r.stats.words <= 9) bump(S, 'hooks_short_b');
    // a formula card that landed counts for its own move too, whatever the classifier called the line
    const ft = formula && onFormula ? CARD_BY_ID[formula].type : null; if (ft && ft !== r.type) bump(S, `hooks_type_${ft}`);
  }
  if (rank >= 3) bump(S, 'hooks_a');
  if (rank >= 4) bump(S, 'hooks_s');
  if (formula) { bump(S, 'formula_hooks'); addToSet(S, 'formulas_used', formula); }
  addToSet(S, 'langs_used', textStats(text).isCJK ? 'cjk' : 'latin');
  setMax(S, 'rewrites_max', p.hooks.length);
  let amt = GRADE_XP[r.grade] * (p.hooks.length > 7 ? 0.5 : 1) * (formula ? 1.2 : 1);
  grantXp(S, E, ctx, amt, `Hook graded ${r.grade}`, { skill: 'hook', flow: true });
  let improved = null;
  if (prevBest >= 0 && rank > prevBest) {
    const steps = rank - prevBest; bump(S, 'hook_improve', steps);
    grantXp(S, E, ctx, 8 * steps, 'Rewrite paid off', { skill: 'hook' });
    improved = { from: ['D', 'C', 'B', 'A', 'S'][prevBest], to: r.grade };
  }
  touchStreak(S, E, ctx);
  if (first) mo(S, E, ctx, 'firstHook');
  else if (improved) mo(S, E, ctx, 'improved', improved);
  else if (r.grade === 'S' || ctx.rng() < 0.3) mo(S, E, ctx, `grade${r.grade}`);
  if (r.grade === 'S') feed(S, ctx, '✪', `S-rank hook: “${clip(text, 70)}”`);
  if (swapped) E.push({ type: 'toast', tone: 'info', text: 'Your draft\'s first line was updated to the new hook.' });
  return { hook: v, improved, best: p.hook };
};
A['piece.pickHook'] = (S, E, ctx, a) => {
  const p = getPiece(S, a.id); const h = p.hooks[a.idx]; if (!h) throw err('Pick one of your scored hooks.');
  const swapped = setHook(p, h); p.hookLocked = true; p.updatedAt = ctx.now; recraft(p);
  if (swapped) E.push({ type: 'toast', tone: 'info', text: 'Your draft\'s first line was updated to match.' });
};

// Editor's dares. An A or S draft has nothing left to fix, which is exactly when a strong writer gets bored.
// A dare is one harder, checkable ask on that same draft. Optional, three per piece, paid once each.
const DIM_NAME = { length: 'length', structure: 'structure', readability: 'readability', substance: 'substance', ending: 'ending', promise: 'promise' };
const draftFacts = (body, r) => {
  const st = textStats(body); const zh = st.isCJK;
  const lens = (st.sentences || []).map((x) => (zh ? textStats(x).zi : textStats(x).words));
  const lastLine = (st.lines || []).slice(-1)[0] || '';
  return { zh, words: st.words, longest: lens.length ? Math.max(...lens) : 0, nums: (body.match(/\d[\d,.]*/g) || []).length, asks: /[?？]\s*$/.test(lastLine), score: r.score, dims: r.dims || {} };
};
const DARES = [
  { id: 'meter', ok: (f) => Object.entries(f.dims).some(([k, v]) => DIM_NAME[k] && v < 90),
    make: (f) => { const [k, v] = Object.entries(f.dims).filter(([k]) => DIM_NAME[k]).sort((a, b) => a[1] - b[1])[0]; return { k, from: v, target: Math.min(100, Math.max(90, v + 10)) }; },
    text: (d) => `Your lowest meter is ${DIM_NAME[d.k]} (${d.from}). Take it to ${d.target} or higher without the total dropping.`,
    check: (d, f) => ((f.dims[d.k] || 0) >= d.target && f.score >= d.score ? null : `${DIM_NAME[d.k]} is at ${f.dims[d.k] ?? 0} (needs ${d.target}) and the total is ${f.score} (needs ${d.score}).`) },
  { id: 'cut', ok: (f) => f.words >= 70,
    make: (f) => ({ max: Math.floor(f.words * 0.85) }),
    text: (d, f) => `Cut it from ${d.words} ${f.zh ? '字-equivalent words' : 'words'} to ${d.max} or fewer and stay within 2 points of ${d.score}. Every line that survives has to earn it.`,
    check: (d, f) => (f.words <= d.max && f.score >= d.score - 2 ? null : `It is ${f.words} words (needs ${d.max} or fewer) at ${f.score} (needs ${d.score - 2}).`) },
  { id: 'tight', ok: (f) => f.longest > (f.zh ? 48 : 24),
    make: (f) => ({ max: f.zh ? 44 : 22 }),
    text: (d, f) => `Your longest sentence runs ${d.longest} ${f.zh ? '字' : 'words'}. Get every sentence to ${d.max} or fewer and stay within 2 points of ${d.score}.`,
    check: (d, f) => (f.longest <= d.max && f.score >= d.score - 2 ? null : `The longest sentence is ${f.longest} (needs ${d.max} or fewer) at ${f.score} (needs ${d.score - 2}).`) },
  { id: 'number', ok: (f) => f.nums < 6,
    make: (f) => ({ need: f.nums + 1 }),
    text: (d) => `Add one more checkable figure — a count, a price, a date, a duration — and stay within 2 points of ${d.score}. A real one: you will have to stand behind it.`,
    check: (d, f) => (f.nums >= d.need && f.score >= d.score - 2 ? null : `I count ${f.nums} figures (needs ${d.need}) at ${f.score} (needs ${d.score - 2}).`) },
  { id: 'question', ok: (f) => !f.asks,
    make: () => ({}),
    text: (d) => `End on a question you actually want answered — the kind that gets replies — and stay within 2 points of ${d.score}.`,
    check: (d, f) => (f.asks && f.score >= d.score - 2 ? null : `${f.asks ? 'It ends on a question, but' : 'The last line is not a question yet, and'} the total is ${f.score} (needs ${d.score - 2}).`) },
];
const DARE_REWARD = { xp: 30, coins: 12 };
const dareOpen = (p) => p.draftDone && p.status !== 'shipped' && p.draftScore && gradeRank(p.draftScore.grade) >= 3 && (p.daresDone || []).length < 3;
A['piece.dare'] = (S, E, ctx, a) => {
  const p = getPiece(S, a.id); if (!dareOpen(p)) throw err('Dares open on a finished draft graded A or S (three per piece).');
  if (a.drop) { p.dare = null; return {}; }
  const f = draftFacts(p.body || '', { score: p.draftScore.score, dims: p.draftScore.dims });
  const done = new Set(p.daresDone || []); const skip = p.dare?.id;
  const pool = DARES.filter((d) => !done.has(d.id) && d.id !== skip && d.ok(f));
  if (!pool.length) throw err(skip ? 'No other dare fits this draft right now.' : 'Nothing left to dare on this draft — it is as tight as the editor can measure.');
  const d = pool[(S.counters.dares_taken || 0) % pool.length]; bump(S, 'dares_taken');
  const base = { id: d.id, score: f.score, words: f.words, longest: f.longest, ts: ctx.now, ...d.make(f) };
  p.dare = { ...base, text: d.text(base, f) };
  return { dare: p.dare };
};

A['piece.draft'] = (S, E, ctx, a) => {
  const p = getPiece(S, a.id); if (p.status === 'shipped') throw err('This piece already shipped.');
  if (!p.hook) throw err('Score a hook first — the draft hangs off it.');
  const body = String(a.body || '').replace(/\r/g, '').slice(0, 60000);
  const spec = specFor(p.platform, p.kind);
  const prev = p.draftScore; const wasDone = p.draftDone;
  // A decision at the Source Desk belongs to a sentence. When that sentence is rewritten or cut, the decision goes with
  // it, so the sources block never cites a paper for a claim the draft no longer makes.
  if (p.claims) {
    const flat = (x) => String(x || '').toLowerCase().replace(/…$/, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim(); const hay = flat(body);
    for (const [k, c] of Object.entries(p.claims)) { const q = flat(c.quote).slice(0, 80); if (!q || !hay.includes(q)) delete p.claims[k]; }
  }
  // In a post or thread the first line IS the hook. If it was the hook and the player rewrote it in the draft,
  // the hook on file follows, graded like any other attempt, so the Vault, the preview and the craft score agree.
  if (['post', 'thread'].includes(p.kind) && firstLineIs(p.body || '', p.hook) && !firstLineIs(body, p.hook)) {
    const first = clip(unmark(body.split('\n').find((x) => x.trim()) || '').replace(/\s+/g, ' '), 320);
    if ([...first].length >= 12 && !p.hooks.some((h) => h.text.toLowerCase() === first.toLowerCase())) {
      const hr = scoreHook(first, pctx(S, p));
      p.hooks.push({ text: first, score: hr.score, grade: hr.grade, dims: hr.dims, why: hr.why || null, tips: hr.tips, type: hr.type, formula: null, ts: ctx.now, fromDraft: true });
      if (p.hooks.length > 12) p.hooks.splice(0, p.hooks.length - 12);
      p.hook = first; p.hookScore = { score: hr.score, grade: hr.grade, type: hr.type };
      E.push({ type: 'toast', tone: 'info', text: `You rewrote the opening line in the draft, so it is now the hook on file (${hr.grade} ${hr.score}).` });
    } else { const h = p.hooks.find((x) => x.text.toLowerCase() === first.toLowerCase()); if (h) { p.hook = h.text; p.hookScore = { score: h.score, grade: h.grade, type: h.type }; } }
  }
  const r = scoreDraft(body, { ...pctx(S, p), waived: (p.waived || []).map((w) => w.key) });
  const notes = (r.notes || []).slice(0, 12);
  p.body = body; p.draftScore = { score: r.score, grade: r.grade, dims: r.dims, why: r.why || null, tips: r.tips, notes, waivable: r.waivable || [], measure: r.measure, complete: r.complete, calibration: r.calibration || null }; p.updatedAt = ctx.now;
  const zst = textStats(body); const zhDraft = zst.isCJK;
  const credit = newWords(body, p.prefill, zhDraft ? Math.round(zst.zi / 2) : r.words);
  if (credit > p.wordsCounted && !/([\p{L}\p{N}])\1{9,}/u.test(body)) { bump(S, 'words', credit - p.wordsCounted); p.wordsCounted = credit; }
  // A remix is a re-cut. The carried-over script, saved untouched, is not a finished draft for the new room.
  if (p.source === 'remix' && p.prefill && !wasDone && r.complete && credit < Math.max(10, Math.round((r.words || 0) * 0.2))) {
    p.draftScore.complete = false;
    if (!a.silent) E.push({ type: 'toast', tone: 'info', text: `This is still the original, almost word for word. Re-cut it for ${PLATFORMS[p.platform]?.name || 'the new platform'}: a new opening, a different order, lines that fit this room. About a fifth of it should be new.` });
    return { draft: p.draftScore, cleared: 0, dare: null };
  }
  if (a.silent) return { draft: p.draftScore };
  touchFlow(S, E, ctx);
  // Notes cleared since the last score: each one pays once per piece, and only if the draft did not get worse.
  const before = new Map((prev?.notes || []).map((n) => [n.id, n])); const nowIds = new Set(notes.map((n) => n.id));
  const credited = (p.notesCredited ||= []); const cleared = [];
  if (prev && r.score >= prev.score - 2) for (const [id, n] of before) if (!n.positive && !nowIds.has(id) && !credited.includes(id)) { credited.push(id); cleared.push(n); }
  if (cleared.length) {
    bump(S, 'notes_fixed', cleared.length);
    grantXp(S, E, ctx, 7 * cleared.length, `${cleared.length} editor's note${cleared.length > 1 ? 's' : ''} cleared`, { skill: 'story', flow: true });
    E.push({ type: 'notesFixed', n: cleared.length, notes: cleared.map((n) => clip(n.note || n.kind || '', 80)) });
  }
  let dareResult = null;
  if (p.dare && r.complete) {
    const def = DARES.find((d) => d.id === p.dare.id); const miss = def ? def.check(p.dare, draftFacts(body, r)) : 'That dare no longer exists.';
    if (!miss) {
      (p.daresDone ||= []).push(p.dare.id); bump(S, 'dares_done'); const third = p.daresDone.length === 3;
      grantXp(S, E, ctx, DARE_REWARD.xp, "Editor's dare beaten", { skill: 'story', flow: true });
      const coins = DARE_REWARD.coins + (third ? 20 : 0); S.coins += coins; bump(S, 'coins_earned', coins);
      E.push({ type: 'dareDone', text: clip(p.dare.text, 110), coins, third }); feed(S, ctx, '✎', `Editor's dare beaten on “${clip(p.topic, 40)}”`);
      dareResult = { ok: true }; p.dare = null;
    } else dareResult = { ok: false, why: miss };
  }
  recraft(p); logPush(S, 'drafts', { s: r.score, d: r.dims, k: p.kind, ts: ctx.now }, 40);
  if (r.complete && !wasDone) {
    p.draftDone = true; bump(S, 'drafts'); if (gradeRank(r.grade) >= 3) { bump(S, 'drafts_a'); p.draftA = true; }
    // The grade pays for quality, the word count pays for the work: a 500-word article earns more than a 60-word post at the same grade.
    grantXp(S, E, ctx, DRAFT_XP[r.grade] + Math.min(120, Math.round(credit / 8)), `Draft complete (${r.grade}${credit >= 80 ? ` · ${zhDraft ? `${credit * 2} 字` : `${credit} words`} written` : ''})`, { skill: 'story', flow: true });
    touchStreak(S, E, ctx);
    S.flags ||= {};
    if (gradeRank(r.grade) >= 2 && !S.flags.redpenTold && (S.counters.drafts || 0) >= 1) { S.flags.redpenTold = ctx.now; say(S, E, ctx, `Draft graded ${r.grade}. The meters only check that the parts are there. When you want an editor's read (the figure with no source, the paragraph to cut, the hedge to drop), ask for the red pen under the draft. It pays per note you fix.`, 'mo'); }
    else if (ctx.rng() < 0.6 || (S.counters.drafts || 0) === 1) mo(S, E, ctx, 'draftDone');
  } else if (wasDone && prev && gradeRank(r.grade) > gradeRank(p.draftBest || prev.grade)) {
    grantXp(S, E, ctx, 8 * (gradeRank(r.grade) - gradeRank(p.draftBest || prev.grade)), 'Draft polished', { skill: 'story' });
    if (gradeRank(r.grade) >= 3 && !p.draftA) { bump(S, 'drafts_a'); p.draftA = true; }
  } else if (!r.complete) {
    E.push({ type: 'toast', tone: 'info', text: r.measure.n < (r.measure.min ?? spec.bodyMin) ? `Saved. ${(r.measure.min ?? spec.bodyMin) - r.measure.n} more ${r.measure.unit} to reach the minimum.` : 'Saved. Not quite complete yet — check the tips.' });
  }
  if (r.complete) p.draftBest = ['D', 'C', 'B', 'A', 'S'][Math.max(gradeRank(p.draftBest || 'D'), gradeRank(r.grade))];
  if (p.redpen && r.complete && (!prev || r.score >= prev.score - 3)) {
    const done = [];
    for (const n of p.redpen.notes) if (n.state === 'open') { const st = stillOpen(n, body, pctx(S, p)); if (!st.open) { n.state = 'fixed'; n.how = st.how; done.push(n); } }
    if (done.length) {
      bump(S, 'redpen_fixed', done.length);
      grantXp(S, E, ctx, RED_PEN.perNote * done.length, `Red pen: ${done.length} note${done.length > 1 ? 's' : ''} fixed`, { skill: 'story', flow: true });
      E.push({ type: 'redpenFixed', n: done.length, notes: done.map((n) => RED_PEN_NAMES[n.kind] || n.kind) });
      settleRedPen(S, E, ctx, p);
    }
  }
  if (dareResult && !dareResult.ok) E.push({ type: 'toast', tone: 'info', text: `Dare not beaten yet. ${dareResult.why}` });
  return { draft: p.draftScore, cleared: cleared.length, dare: dareResult };
};

// Red pen: a second pass on a draft that already grades B or better. Notes are generated on request,
// re-checked on every save, and pay when the edit really removes the problem. "Stet" keeps a line as written.
const RED_PEN = { perNote: 12, clean: { xp: 45, coins: 25 }, maxPasses: 3 };
export const RED_PEN_LENSES = [
  { id: 'claims', name: 'Claims and sources', kinds: ['source', 'vague', 'relative', 'claim'] },
  { id: 'clarity', name: 'Clarity', kinds: ['jargon', 'runon', 'hedge', 'this', 'filler', 'weak'] },
  { id: 'shape', name: 'Structure and cuts', kinds: ['cut', 'link', 'pet'] },
];
const redPenOpen = (p) => p.draftDone && p.status !== 'shipped' && p.draftScore && gradeRank(p.draftScore.grade) >= 2;
function settleRedPen(S, E, ctx, p) {
  const rp = p.redpen; if (!rp || rp.notes.some((n) => n.state === 'open')) return;
  const pass = rp.notes.filter((n) => n.pass === rp.passes); if (!pass.length || rp.paid === rp.passes) return;
  rp.paid = rp.passes;
  const fixed = pass.filter((n) => n.state === 'fixed').length;
  if (fixed * 2 >= pass.length) {
    grantXp(S, E, ctx, RED_PEN.clean.xp, `Second pass done (${fixed}/${pass.length} fixed)`, { skill: 'story', flow: true });
    S.coins += RED_PEN.clean.coins; bump(S, 'coins_earned', RED_PEN.clean.coins);
    if (!p.cleanCopy) { p.cleanCopy = true; bump(S, 'clean_copies'); }
    envelope(S, E, ctx, 'clean_copy', 'You went back into a draft that already graded well and made it better. Most people never do that once. Envelope enclosed.', { coins: 50, packs: 1 });
    E.push({ type: 'redpenClean', fixed, total: pass.length, coins: RED_PEN.clean.coins, more: rp.passes < RED_PEN.maxPasses });
    feed(S, ctx, '✎', `Second pass done on “${clip(p.topic, 40)}”`);
  } else E.push({ type: 'toast', tone: 'info', text: `Pass closed: ${fixed} fixed, ${pass.length - fixed} kept as written. Fix at least half the notes for the clean-copy bonus.` });
}
A['piece.redpen'] = (S, E, ctx, a) => {
  const p = getPiece(S, a.id);
  if (!redPenOpen(p)) throw err('The red pen comes out on a finished draft graded B or better.');
  const rp = (p.redpen ||= { passes: 0, notes: [], seen: [], paid: 0 });
  if (a.stet) {
    const n = rp.notes.find((x) => x.id === a.stet && x.state === 'open'); if (!n) return {};
    n.state = 'stet'; bump(S, 'redpen_stet'); settleRedPen(S, E, ctx, p); return { stet: true };
  }
  if (rp.notes.some((n) => n.state === 'open')) throw err('Fix or keep the open notes first.');
  if (rp.passes >= RED_PEN.maxPasses) throw err('Three passes is a finished edit. Ship it or bank it.');
  // Three passes, three reads. Each pass looks through one lens; a lens with nothing to say is skipped and named as clean.
  const found = redPen(p.body, pctx(S, p), { max: 40 }).filter((n) => !rp.seen.includes(n.id));
  let fresh = []; let lens = null; const cleanLenses = [];
  for (let i = rp.lens || 0; i < RED_PEN_LENSES.length; i++) {
    const L = RED_PEN_LENSES[i]; const hit = found.filter((n) => L.kinds.includes(n.kind));
    if (hit.length) { fresh = hit.slice(0, 6); lens = L; rp.lens = i + 1; break; }
    cleanLenses.push(L.name);
  }
  if (!lens && found.length) { fresh = found.slice(0, 6); rp.lens = RED_PEN_LENSES.length; }   // an edit reopened something an earlier lens covers
  rp.lensName = lens ? lens.name : null; rp.cleanLenses = cleanLenses;
  rp.passes++; bump(S, 'redpen_passes'); touchFlow(S, E, ctx);
  if (!fresh.length) {
    rp.paid = rp.passes;
    if (!p.cleanCopy && rp.passes === 1) { p.cleanCopy = true; bump(S, 'clean_copies'); grantXp(S, E, ctx, 20, 'Clean on the first read', { skill: 'story' }); }
    E.push({ type: 'toast', tone: 'good', text: 'The red pen found nothing on this pass. Clean copy.' });
    return { notes: 0 };
  }
  for (const n of fresh) { rp.notes.push({ ...n, state: 'open', pass: rp.passes }); rp.seen.push(n.id); }
  E.push({ type: 'redpenPass', n: fresh.length, pass: rp.passes, lens: rp.lensName, clean: cleanLenses });
  if (rp.passes === 1 && !(S.counters.redpen_fixed > 0)) say(S, E, ctx, `Second pass: ${fresh.length} note${fresh.length === 1 ? '' : 's'} in red. Each one quotes your own line and asks for one change. Fix it and save, or mark it "keep as written".`, 'mo');
  return { notes: fresh.length };
};

A['piece.package'] = (S, E, ctx, a) => {
  const p = getPiece(S, a.id); if (p.status === 'shipped') throw err('This piece already shipped.');
  if (!p.draftDone) throw err('Finish the draft first.');
  const pkg = {}; for (const [k, v] of Object.entries(a.pkg || {})) pkg[k] = clip(String(v ?? ''), 5000);
  const r = scorePackage(pkg, { ...pctx(S, p), body: p.body, niche: `${S.profile.nicheLabel || ''} ${S.profile.niche || ''}`.trim() });
  const wasDone = p.packageDone; const prevPkg = p.packageScore;
  p.pkg = pkg; p.packageScore = r; p.updatedAt = ctx.now; recraft(p);
  touchFlow(S, E, ctx);
  if (r.complete && !wasDone) {
    p.packageDone = true; bump(S, 'packages');
    grantXp(S, E, ctx, 14 + Math.round(r.score / 10), `Packaged (${r.grade})`, { skill: 'package', flow: true });
    if (ctx.rng() < 0.5) mo(S, E, ctx, 'packageDone');
  } else if (wasDone && r.complete && prevPkg && gradeRank(r.grade) > gradeRank(p.packageBest || prevPkg.grade)) {
    // a re-score that climbs a grade pays once per grade, like a polished draft
    grantXp(S, E, ctx, 6 * (gradeRank(r.grade) - gradeRank(p.packageBest || prevPkg.grade)), `Package polished (${r.grade})`, { skill: 'package' });
  } else if (wasDone && r.complete && prevPkg) E.push({ type: 'toast', tone: 'info', text: r.score > prevPkg.score ? `Package re-scored: ${prevPkg.score} → ${r.score}. Same grade, so no extra XP.` : r.score < prevPkg.score ? `Package re-scored: ${prevPkg.score} → ${r.score}.` : `Package saved. Still ${r.grade} ${r.score}.` });
  else if (!r.complete) E.push({ type: 'toast', tone: 'info', text: 'Saved. Fill the required fields to complete the package.' });
  if (r.complete && gradeRank(r.grade) > gradeRank(p.packageBest || 'F')) p.packageBest = r.grade;
  return { package: r };
};

A['piece.preflight'] = (S, E, ctx, a) => {
  const p = getPiece(S, a.id); if (!p.packageDone) throw err('Package the piece first.');
  const list = PREFLIGHT[p.kind] || [];
  p.todo = list.filter((_, i) => !(a.checks || [])[i]);
  if (p.preflight) return { craft: p.craft };
  p.preflight = true; p.craft = craftOf(p); p.updatedAt = ctx.now;
  touchFlow(S, E, ctx);
  grantXp(S, E, ctx, 10, 'Pre-flight clear', { flow: true });
  return { craft: p.craft };
};

A['piece.bank'] = (S, E, ctx, a) => {
  const p = getPiece(S, a.id); if (!p.preflight) throw err('Run pre-flight first.');
  if (p.status !== 'wip') throw err('Already finished.');
  p.status = 'banked'; p.updatedAt = ctx.now;
  touchFlow(S, E, ctx);
  finishPiece(S, E, ctx, p); bump(S, 'banked');
  grantXp(S, E, ctx, 25 + Math.round(p.craft.score / 5), `Banked — craft ${p.craft.grade}`, { skill: 'consistency', flow: true });
  E.push({ type: 'finished', pieceId: p.id, mode: 'banked', craft: p.craft, topic: p.topic });
  feed(S, ctx, '▣', `Banked “${clip(p.topic, 50)}” — craft ${p.craft.grade}`);
  mo(S, E, ctx, 'banked');
};

A['piece.prod'] = (S, E, ctx, a) => {
  const p = getPiece(S, a.id); if (!p.preflight) throw err('Finish the piece first.');
  const list = PRODUCTION[p.kind] || []; const i = Number(a.i); if (!(i >= 0 && i < list.length)) throw err('No such step.');
  const done = (p.prod ||= []); const at = done.indexOf(i);
  if (at >= 0) { done.splice(at, 1); return {}; }
  done.push(i); p.updatedAt = ctx.now;
  if (!(p.prodPaid ||= []).includes(i)) { p.prodPaid.push(i); bump(S, 'prod_steps'); if (capOk(S, ctx, 'prod', 8)) grantXp(S, E, ctx, 6, `Production: ${clip(list[i], 40)}`, { skill: 'consistency' }); touchStreak(S, E, ctx); }
  return {};
};

// Outline desk: five lines before the first paragraph. Long pieces die on the blank page, so the plan is worth a little on its own.
A['piece.outline'] = (S, E, ctx, a) => {
  const p = getPiece(S, a.id); if (p.status === 'shipped') throw err('This piece already shipped.');
  const o = a.outline || {}; const line = (x, n = 240) => clip(String(x || '').replace(/\s+/g, ' ').trim(), n);
  const outline = { claim: line(o.claim), points: (Array.isArray(o.points) ? o.points : []).map((x) => line(x)).filter(Boolean).slice(0, 5), objection: line(o.objection), payoff: line(o.payoff), sources: line(o.sources, 600) };
  if (!outline.claim && !outline.points.length) throw err('Write the claim and at least one point first.');
  p.outline = outline; p.updatedAt = ctx.now;
  const solid = outline.claim.length >= 12 && outline.points.filter((x) => x.length >= 8).length >= 2;
  if (solid && !p.outlinePaid) { p.outlinePaid = true; bump(S, 'outlines'); if (capOk(S, ctx, 'outline', 4)) grantXp(S, E, ctx, 12, 'Outline built', { skill: 'story' }); touchStreak(S, E, ctx); }
  return { outline, solid };
};

// Posting day: a finished piece gets a date. Saying when is half of shipping, and it gives a banked piece somewhere to go.
A['piece.plan'] = (S, E, ctx, a) => {
  const p = getPiece(S, a.id); if (!p.preflight) throw err('Finish the piece first.');
  if (p.status === 'shipped') throw err('That one is already live.');
  if (a.day === null || a.day === '') { p.plan = null; p.updatedAt = ctx.now; return {}; }
  const day = String(a.day || ''); if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || Number.isNaN(Date.parse(day))) throw err('Pick a date.');
  const today = dayKey(ctx.now, S.profile.tz);
  if (day < today) throw err('Pick today or a day ahead.');
  if (Date.parse(day) - Date.parse(today) > 60 * 86400000) throw err('Pick a day within the next two months. A date you can see is a date you keep.');
  const first = !p.plan && !p.planPaid;
  p.plan = { day, setAt: ctx.now }; p.updatedAt = ctx.now;
  if (first) { p.planPaid = true; bump(S, 'plans'); if (capOk(S, ctx, 'plan', 4)) grantXp(S, E, ctx, 12, 'Posting day set', { skill: 'consistency' }); touchStreak(S, E, ctx); }
  feed(S, ctx, '🗓', `Posting day for “${clip(p.topic, 44)}”: ${day}`);
  return {};
};
// Rehearsal: a read-through on the teleprompter counts as production work, once a day per piece.
A['piece.rehearse'] = (S, E, ctx, a) => {
  const p = getPiece(S, a.id); if (!p.preflight) throw err('Finish the piece first.');
  if (!['video', 'short'].includes(p.kind)) throw err('Only scripts get rehearsed.');
  const today = dayKey(ctx.now, S.profile.tz); if (p.rehearsedDay === today) return { again: true };
  p.rehearsedDay = today; p.rehearsals = (p.rehearsals || 0) + 1; p.updatedAt = ctx.now; bump(S, 'rehearsals');
  if (capOk(S, ctx, 'rehearse', 4)) grantXp(S, E, ctx, 10, 'Read-through on the teleprompter', { skill: 'consistency' });
  touchStreak(S, E, ctx);
  return { rehearsals: p.rehearsals };
};

// a.post = verified real post from server (or null when platform can't be read); a.honor = accepted on honor
A['piece.ship'] = (S, E, ctx, a) => {
  const p = getPiece(S, a.id); if (!p.preflight) throw err('Run pre-flight first.');
  if (p.status === 'shipped') throw err('Already shipped.');
  const url = String(a.url || '').trim(); if (!/^https?:\/\//.test(url)) throw err('Paste the full link to your live post.');
  if (S.pieces.some((x) => x.url && x.url === url)) throw err('That link is already attached to another piece.');
  const post = a.post || null;
  const publishedAt = post?.publishedAt || a.publishedAt || null;
  if (publishedAt) { const t = Date.parse(publishedAt); if (t && t < p.createdAt - 15 * 60000) throw err('That post was published before you started this piece. Ship the thing you just made — old posts belong in Channels.'); }
  const wasFinished = !!p.finishedAt; const firstEver = !(S.counters.shipped > 0);
  p.status = 'shipped'; p.url = url; p.shippedAt = ctx.now; p.verified = !!post; p.liveTitle = post?.title ? clip(post.title, 200) : null; p.updatedAt = ctx.now;
  if (post?.stats && Object.keys(post.stats).length) p.stats.push({ ts: ctx.now, ...post.stats, source: 'auto' });
  touchFlow(S, E, ctx);
  finishPiece(S, E, ctx, p);
  bump(S, 'shipped'); if (post) bump(S, 'shipped_verified'); addToSet(S, 'ship_platforms', p.platform);
  grantXp(S, E, ctx, 100 + (wasFinished ? 0 : Math.round(p.craft.score / 5)), 'Shipped on the real internet', { skill: 'consistency', flow: true });
  const loot = { coins: 50 }; if (capOk(S, ctx, 'shipPack', 1)) loot.packs = 1;
  if (firstEver) { loot.rare = 1; grantXp(S, E, ctx, 200, 'First real ship'); }
  if (p.plan?.day && dayKey(ctx.now, S.profile.tz) <= p.plan.day) { bump(S, 'plans_kept'); grantXp(S, E, ctx, 30, 'Shipped on the day you said', { skill: 'consistency' }); loot.coins += 20; }
  giveLoot(S, E, ctx, loot, 'Ship loot');
  E.push({ type: 'finished', pieceId: p.id, mode: 'shipped', craft: p.craft, topic: p.topic, verified: p.verified, url });
  feed(S, ctx, '🚀', `SHIPPED “${clip(p.topic, 50)}” on ${PLATFORMS[p.platform].name}`);
  mo(S, E, ctx, firstEver ? 'firstShipReal' : 'shippedReal');
};

A['piece.stats'] = (S, E, ctx, a) => {
  const p = getPiece(S, a.id); if (p.status !== 'shipped') throw err('Only shipped pieces have real numbers.');
  const st = {}; for (const k of ['views', 'likes', 'comments', 'shares']) { const n = Number(a.stats?.[k]); if (Number.isFinite(n) && n >= 0) st[k] = Math.floor(n); }
  if (!Object.keys(st).length) throw err('Enter at least one number.');
  const prevViews = p.stats.reduce((m, s) => Math.max(m, s.views || 0), 0);
  p.stats.push({ ts: ctx.now, ...st, source: a.source || 'manual' }); if (p.stats.length > 60) p.stats.shift();
  if (capOk(S, ctx, `stat_${p.id}`, 1)) { bump(S, 'stat_checks'); if (a.source !== 'auto') grantXp(S, E, ctx, 20, 'Checked real numbers', { skill: 'analytics' }); }
  const v = st.views || 0; setMax(S, 'best_views', v);
  for (const [m, xp] of [[100, 50], [1000, 150], [10000, 400], [100000, 1000], [1000000, 3000]]) {
    if (prevViews < m && v >= m) { grantXp(S, E, ctx, xp, `${m.toLocaleString('en-US')} real views`); E.push({ type: 'milestone', text: `“${clip(p.topic, 40)}” passed ${m.toLocaleString('en-US')} real views` }); feed(S, ctx, '👁', `${m.toLocaleString('en-US')} real views on “${clip(p.topic, 40)}”`); }
  }
};

A['piece.remix'] = (S, E, ctx, a) => {
  if (!isUnlocked(S, 'remix')) throw err('Remix unlocks at level 5.');
  const o = getPiece(S, a.id); if (!o.finishedAt) throw err('Finish the piece before remixing it.');
  const P = PLATFORMS[a.platform]; if (!P) throw err('Pick a target platform.');
  const kind = P.kinds.includes(a.kind) ? a.kind : P.kinds[0];
  if (P.id === o.platform && kind === o.kind) throw err('Remix it into a different platform or format.');
  const spec = specFor(P.id, kind);
  const body = adaptBody(o, kind, spec.perPostMax);
  const fields = new Set((PACKAGE_FIELDS[kind] || []).map((f) => f.id)); const pkg = {};
  for (const [k, v] of Object.entries(o.pkg || {})) if (fields.has(k) && v) pkg[k] = v;
  if (fields.has('caption') && !pkg.caption) pkg.caption = o.pkg?.caption || o.pkg?.description || '';
  const p = {
    id: uid(S, 'p'), createdAt: ctx.now, updatedAt: ctx.now, platform: P.id, kind, topic: o.topic, promise: o.promise, formatId: null, source: 'remix', remixOf: o.id,
    hooks: [], hook: '', seedHook: o.hook, hookScore: null, body, prefill: body, draftScore: null, draftDone: false, pkg, packageScore: null, packageDone: false,
    preflight: false, craft: null, status: 'wip', url: null, verified: false, stats: [], wordsCounted: 0, seriesId: null,
  };
  // The hook comes across already scored for the new platform, so the remix opens on the draft.
  if (o.hook) { const hr = scoreHook(o.hook, pctx(S, p)); const v = { text: o.hook, score: hr.score, grade: hr.grade, dims: hr.dims, why: hr.why || null, tips: hr.tips, type: hr.type, formula: null, ts: ctx.now, carried: true }; p.hooks.push(v); p.hook = v.text; p.hookScore = { score: v.score, grade: v.grade, type: v.type }; }
  S.pieces.unshift(p); bump(S, 'remixes'); touchFlow(S, E, ctx);
  grantXp(S, E, ctx, 15, 'Remix started', { skill: 'consistency', flow: true });
  feed(S, ctx, '⟳', `Remixing “${clip(o.topic, 40)}” for ${P.name}`);
  return { pieceId: p.id };
};

// ---------- X-ray: call the length of a real essay, then see how it is built ----------
export const XRAY_BUCKETS = [{ id: 'a', label: 'under 800 words', max: 800 }, { id: 'b', label: '800–1,500', max: 1500 }, { id: 'c', label: '1,500–3,000', max: 3000 }, { id: 'd', label: 'over 3,000', max: Infinity }];
A['xray.result'] = (S, E, ctx, a) => {
  if (!isUnlocked(S, 'teardown')) throw err('Teardown unlocks at level 4.');
  const words = Math.max(0, Math.floor(Number(a.words) || 0)); const key = clip(String(a.url || ''), 300);
  const bucket = XRAY_BUCKETS.find((b) => words < b.max) || XRAY_BUCKETS[XRAY_BUCKETS.length - 1];
  const right = a.guess === bucket.id; const seen = (S.xrays ||= []);
  if (seen.includes(key)) return { right, bucket: bucket.id, again: true };   // a second look is free and pays nothing
  seen.unshift(key); if (seen.length > 300) seen.length = 300;
  bump(S, 'xrays'); if (right) bump(S, 'xray_right'); touchFlow(S, E, ctx);
  if (capOk(S, ctx, 'xray', 8)) grantXp(S, E, ctx, right ? 16 : 7, right ? 'X-ray: length called right' : 'X-ray read', { skill: 'analytics', flow: true });
  return { right, bucket: bucket.id };
};

export const GUT_LADDER = [{ at: 3, loot: { coins: 20 } }, { at: 6, loot: { coins: 40 } }, { at: 10, loot: { packs: 1 } }, { at: 15, loot: { coins: 60 } }, { at: 20, loot: { rare: 1 } }];
A['gut.result'] = (S, E, ctx, a) => {
  if (!isUnlocked(S, 'gut')) throw err('Gut Check unlocks at level 2.');
  bump(S, 'gut_played'); touchFlow(S, E, ctx);
  if (a.lab === true || a.lab === false) { bump(S, 'gut_lab_n'); if (a.lab) bump(S, 'gut_lab_right'); }   // how often wording alone called it
  const src = (S.gut.bySource ||= {}); const row = (src[a.source || 'web'] ||= { n: 0, ok: 0 }); row.n++; if (a.correct) row.ok++;
  const stake = isUnlocked(S, 'stakes') ? Math.max(0, Math.min(stakeCap(S), S.coins, Math.floor(Number(a.stake) || 0))) : 0;
  if (stake) { if (a.correct) { S.coins += stake; bump(S, 'coins_earned', stake); bump(S, 'stakes_won'); } else S.coins -= stake; E.push({ type: 'stake', won: !!a.correct, amount: stake }); }
  S.gut.lost = null;
  const gday = dayKey(ctx.now, S.profile.tz); const lad = S.gut.ladder && S.gut.ladder.day === gday ? S.gut.ladder : (S.gut.ladder = { day: gday, ok: 0, paid: 0 });
  if (a.correct) {
    S.gut.streak++; bump(S, 'gut_correct'); setMax(S, 'gut_streak_best', S.gut.streak);
    // tonight's ladder counts right calls, not consecutive ones: a miss never takes a rung back
    lad.ok++;
    while (lad.paid < GUT_LADDER.length && lad.ok >= GUT_LADDER[lad.paid].at) { const rung = GUT_LADDER[lad.paid++]; giveLoot(S, E, ctx, rung.loot, `Gut ladder: ${rung.at} right calls tonight`); bump(S, 'gut_rungs'); }
    if (S.gut.streak % 3 === 0) bump(S, 'gut_run3');
    if (S.gut.streak === 5) bump(S, 'gut_run5');
    if (S.gut.streak === 5) envelope(S, E, ctx, 'gut5', 'Five straight calls on real posts. That is taste, and taste is the only thing I cannot teach. Here.', { coins: 50 });
    grantXp(S, E, ctx, 8 + Math.min(10, S.gut.streak), `Gut Check ✓ (streak ${S.gut.streak})`, { skill: 'analytics', flow: true });
    if (S.gut.streak % 5 === 0) { giveLoot(S, E, ctx, S.gut.streak % 10 === 0 ? { packs: 1, coins: 30 } : { coins: 25 }, `Gut streak ×${S.gut.streak}`); mo(S, E, ctx, 'gutStreak', { n: S.gut.streak }); }
    else if (ctx.rng() < 0.2) mo(S, E, ctx, 'gutWin');
  } else if (a.soft && S.gut.streak > 0) {
    // a miss the wording could not have prevented is not a misread
    bump(S, 'gut_held'); grantXp(S, E, ctx, 2, 'Gut Check ✗ — streak held', { skill: 'analytics' });
    E.push({ type: 'toast', tone: 'info', text: a.soft === 'upset' ? `Upset: the better-written line lost this one. You read the craft right, so your ${S.gut.streak}-streak holds.` : `Coin-flip round: nothing in the wording separates these two. Your ${S.gut.streak}-streak holds.` });
    return { streak: S.gut.streak, save: null, held: true };
  } else {
    const lost = S.gut.streak; S.gut.streak = 0;
    // Second wind: once per run, a streak of 3+ can be bought back.
    if (lost >= 3 && !S.gut.saved) S.gut.lost = { streak: lost, cost: 15 + lost * 5, ts: ctx.now }; else S.gut.saved = false;
    grantXp(S, E, ctx, 2, 'Gut Check ✗ — lesson logged', { skill: 'analytics' });
    if (lost >= 3 || ctx.rng() < 0.25) mo(S, E, ctx, 'gutLose');
  }
  return { streak: S.gut.streak, save: S.gut.lost };
};
A['gut.save'] = (S, E, ctx) => {
  const L = S.gut.lost; if (!L || ctx.now - L.ts > 120000) throw err('That streak is gone. Start a new one.');
  if (S.coins < L.cost) throw err(`Second wind costs ${L.cost}¢ — you have ${S.coins}¢.`);
  S.coins -= L.cost; bump(S, 'coins_spent', L.cost); S.gut.streak = L.streak; S.gut.lost = null; S.gut.saved = true; bump(S, 'gut_saves');
  E.push({ type: 'toast', tone: 'info', text: `Second wind: your ${L.streak}-streak is alive. One per run — the next miss is final.` });
  return { streak: S.gut.streak };
};
// Overrule: the editor is a set of rules and it misreads drafts. The author can strike up to three judgement notes per
// draft; the draft is read again without them and the overruled note stays on file. Hard limits cannot be overruled.
export const WAIVE_MAX = 3;
A['piece.waive'] = (S, E, ctx, a) => {
  const p = getPiece(S, a.id); if (p.status === 'shipped') throw err('This piece has shipped.');
  const ds = p.draftScore; if (!ds || !String(p.body || '').trim()) throw err('Score a draft first.');
  const key = clip(String(a.key || ''), 40); const note = (ds.notes || []).find((n) => n.key === key && !n.positive);
  if (!note) throw err('That note is not on this draft any more.');
  if (!(ds.waivable || []).includes(key)) throw err('That one is a hard limit of the format, not a judgement call. It cannot be overruled.');
  const waived = (p.waived ||= []);
  if (waived.some((w) => w.key === key)) throw err('You already overruled that note.');
  if (waived.length >= WAIVE_MAX) throw err(`You can overrule ${WAIVE_MAX} notes per draft. Past that the editor probably has a point.`);
  waived.push({ key, note: clip(String(note.note || ''), 200), quote: clip(String(note.quote || ''), 160), ts: ctx.now });
  const was = ds.score;
  const r = scoreDraft(p.body, { ...pctx(S, p), waived: waived.map((w) => w.key) });
  p.draftScore = { ...ds, score: r.score, grade: r.grade, dims: r.dims, why: r.why || null, tips: r.tips, notes: (r.notes || []).slice(0, 12), waivable: r.waivable || [], complete: r.complete, calibration: r.calibration || null };
  if (p.draftBest != null) p.draftBest = Math.max(p.draftBest, r.score);
  bump(S, 'notes_waived'); p.updatedAt = ctx.now;
  E.push({ type: 'toast', tone: 'info', text: `Overruled. The draft was read again without that note: ${was} → ${r.score}. ${WAIVE_MAX - waived.length} left on this draft.` });
  return { score: r.score, was, left: WAIVE_MAX - waived.length };
};
// Source desk: the checkable claims in a draft, each settled one of three ways. The search runs server-side against
// real public indexes; this action only records what the player decided, so it is refused from the client.
export const CLAIM_XP = 8;
A['source.mark'] = (S, E, ctx, a) => {
  const p = getPiece(S, a.id);
  const c = a.claim || {}; const cid = clip(String(c.id || ''), 24); if (!cid) throw err('Pick a claim first.');
  const status = ['sourced', 'own', 'todo'].includes(a.status) ? a.status : null; if (!status) throw err('Choose what to do with this claim.');
  let source = null;
  if (status === 'sourced') {
    const x = a.source || {}; const url = String(x.url || ''); if (!/^https?:\/\//.test(url)) throw err('Pick one of the sources found for this claim.');
    source = { title: clip(String(x.title || ''), 200), url: clip(url, 400), venue: clip(String(x.venue || ''), 80), year: Number(x.year) || null, kind: clip(String(x.kind || ''), 16), line: clip(String(x.line || ''), 420) };
  }
  const claims = (p.claims ||= {}); const prev = claims[cid];
  claims[cid] = { quote: clip(String(c.quote || ''), 240), kind: clip(String(c.kind || 'figure'), 16), status, source, ts: ctx.now };
  const keys = Object.keys(claims); if (keys.length > 12) delete claims[keys[0]];
  if (!prev) {
    bump(S, 'claims_checked'); touchFlow(S, E, ctx);
    if (capOk(S, ctx, 'claims', 10)) grantXp(S, E, ctx, CLAIM_XP, status === 'sourced' ? 'Claim sourced' : status === 'own' ? 'Claim marked as your own data' : 'Claim put on the read-before-posting list', { skill: 'analytics', flow: true });
  }
  if (status === 'sourced' && prev?.status !== 'sourced') bump(S, 'sources_attached');
  const all = Object.values(claims);
  E.push({ type: 'claim', status, sourced: all.filter((x) => x.status === 'sourced').length, todo: all.filter((x) => x.status === 'todo').length });
  return { claim: claims[cid] };
};
// A hint names the one meter where the two lines differ most, never which line is ahead. It costs coins, not XP.
export const GUT_HINT_COST = 10;
A['gut.hint'] = (S) => {
  if (S.coins < GUT_HINT_COST) throw err(`A Lab hint costs ${GUT_HINT_COST}¢ and you have ${S.coins}¢.`);
  S.coins -= GUT_HINT_COST; bump(S, 'coins_spent', GUT_HINT_COST); bump(S, 'gut_hints');
  return { cost: GUT_HINT_COST };
};
A['gut.skip'] = (S, E, ctx) => {
  if (!capOk(S, ctx, 'gutskip', 3)) { if (S.coins < 10) throw err('No free skips left today, and a skip costs 10¢.'); S.coins -= 10; bump(S, 'coins_spent', 10); }
  bump(S, 'gut_skips'); return { free: Math.max(0, 3 - (S.caps.gutskip?.n || 0)) };
};
A['gut.why'] = (S, E, ctx, a) => { const t = clip(String(a.tag || ''), 40); if (!t) return; S.gut.tags[t] = (S.gut.tags[t] || 0) + 1; if (capOk(S, ctx, 'gutwhy', 40)) grantXp(S, E, ctx, 2, 'Theory logged', { skill: 'analytics' }); };

A['teardown.submit'] = (S, E, ctx, a) => {
  if (!isUnlocked(S, 'teardown')) throw err('Teardown unlocks at level 4.');
  const it = a.item || {}; const title = clip(String(it.title || '').trim(), 300); if (title.length < 4) throw err('Pick a real post to tear down.');
  const key = it.url || title; if (S.teardowns.some((t) => t.key === key)) throw err('You already tore that one down. Pick a fresh hit.');
  if (!HOOK_TYPES[a.hookType]) throw err('Pick the hook type you think it uses.');
  const why = clip(String(a.why || '').trim(), 1200); if ([...why].length < 40) throw err('Say a bit more about WHY it works (at least a sentence or two).');
  const remix = clip(String(a.remix || '').replace(/\s+/g, ' ').trim(), 300); if (remix.length < 8) throw err('Write your own version of the hook for your niche.');
  const P = PLATFORMS[S.profile.mains[0]] || PLATFORMS.x;
  // The lab answers all three parts: was the type call right, did the "why" name what the title is doing,
  // and does the remix keep the move. The remix badge is the same craft grade the Hook Lab would give it.
  let td = null; try { td = SC.scoreTeardown ? SC.scoreTeardown({ title, guessType: a.hookType, why, remix, platform: P.id, kind: P.kinds[0], niche: S.profile.nicheLabel || S.profile.niche }) : null; } catch { td = null; }
  const craft = td?.remix?.craft || scoreHook(remix, { platform: P.id, kind: P.kinds[0], topic: S.profile.nicheLabel || S.profile.niche });
  const r = { score: craft.score, grade: craft.grade || gradeOf(craft.score), dims: craft.dims, tips: (td?.remix?.tips || craft.tips || []).slice(0, 3), type: craft.type };
  const lines = [];
  if (td) {
    if (td.typeNote) lines.push(td.typeNote);
    const named = (td.why?.found || []).map((f) => f.label).filter(Boolean);
    if (td.why) lines.push(`Your read${typeof td.why.score === 'number' ? ` (${td.why.score}/100)` : ''}: ${named.length ? `you named ${named.join(', ')}. ` : ''}${td.why.note || ''}`.trim());
    if (td.remix?.note) lines.push(`Your version: ${td.remix.note}`);
  }
  // The honest footnote: the hit's own line through the same Lab. A real hit that grades low won on topic,
  // timing or reputation, and a faithful copy of its shape will grade low too. Say so instead of looking arbitrary.
  let orig = null; try { orig = scoreHook(title, { platform: P.id, kind: P.kinds[0] }); } catch { orig = null; }
  if (orig) lines.push(orig.score < 68
    ? `For scale: the hit's own line grades ${orig.grade} ${orig.score} in the Hook Lab. It won on topic, timing or the author's name more than on wording, so matching its shape will not grade high either. Keep the move, then add what the Lab asks for.`
    : `For scale: the hit's own line grades ${orig.grade} ${orig.score} in the Hook Lab${r.score >= orig.score ? ', and yours matches or beats it on wording' : ''}.`);
  const feedback = td ? { lines, score: td.score ?? null, grade: td.grade || null, typeMatch: td.typeMatch ?? null, labType: td.labType || null } : null;
  S.teardowns.unshift({ id: uid(S, 't'), key, title, url: it.url || null, source: it.sourceLabel || it.source || 'web', metric: it.metricValue != null ? `${Number(it.metricValue).toLocaleString('en-US')} ${it.metricLabel || ''}`.trim() : null, hookType: a.hookType, why, remix, remixGrade: r.grade, score: feedback?.score ?? null, typeMatch: feedback?.typeMatch ?? null, ts: ctx.now });
  if (S.teardowns.length > 200) S.teardowns.length = 200;
  bump(S, 'teardowns'); touchFlow(S, E, ctx);
  if (feedback?.typeMatch) bump(S, 'teardown_type_hits');
  grantXp(S, E, ctx, 30 + gradeRank(feedback?.grade || r.grade) * 5 + (feedback?.typeMatch ? 6 : 0), `Teardown${feedback?.grade ? ` ${feedback.grade}` : ''}${feedback?.typeMatch ? ' · type call right' : ''}`, { skill: 'analytics', flow: true });
  S.skills.hook += 6;
  if (!S.ideas.some((i) => i.text.toLowerCase() === remix.toLowerCase())) { S.ideas.unshift({ id: uid(S, 'i'), text: remix, source: 'teardown', ref: { title, url: it.url || null, source: it.sourceLabel || it.source }, hook: remix, ts: ctx.now, used: false }); bump(S, 'ideas'); }
  touchStreak(S, E, ctx);
  let card = null;
  if (ctx.rng() < 0.4) { const pool = HOOK_CARDS.filter((c) => c.type === a.hookType && cardFit(S, c) > 0); const fresh = pool.filter((c) => !S.cards[c.id]); const c = pick(fresh.length ? fresh : pool, ctx.rng); if (c) card = addCard(S, E, ctx, { ...c, deck: 'hook' }); }
  feed(S, ctx, '✂', `Teardown: “${clip(title, 60)}”`);
  if (ctx.rng() < 0.5 || (S.counters.teardowns || 0) === 1) mo(S, E, ctx, 'teardownDone');
  return { remixScore: r, feedback, card };
};

A['scout.suggest'] = (S, E, ctx) => { bump(S, 'suggests'); if (capOk(S, ctx, 'suggest', 10)) grantXp(S, E, ctx, 5, 'Demand radar ping', { skill: 'analytics' }); };

// ---------- real accounts ----------
function recomputeFame(S) {
  let total = 0; let gain = 0;
  for (const p of Object.values(S.platforms)) { if (typeof p.followers === 'number') { total += p.followers; gain += Math.max(0, p.followers - (p.baseline ?? p.followers)); } }
  S.fame = { total, gain }; setMax(S, 'fame_gain', gain); S.counters.fame_total = total;
}
A['platform.link'] = (S, E, ctx, a) => {
  const P = PLATFORMS[a.platform]; if (!P) throw err('Unknown platform.');
  const handle = clip(String(a.handle || '').trim(), 120); if (!handle) throw err('Enter your handle or profile URL.');
  const prof = a.profile || {}; const followers = Number.isFinite(Number(a.followers)) && a.followers !== '' && a.followers != null ? Math.max(0, Math.floor(Number(a.followers))) : (typeof prof.followers === 'number' ? prof.followers : null);
  const isNew = !S.platforms[P.id];
  S.platforms[P.id] = {
    platform: P.id, handle, name: clip(prof.name || handle, 80), url: prof.url || null, externalId: prof.externalId || null,
    auto: typeof prof.followers === 'number', approx: !!prof.approx, followers, baseline: isNew ? followers : (S.platforms[P.id].baseline ?? followers),
    posts: typeof prof.posts === 'number' ? prof.posts : null, linkedAt: isNew ? ctx.now : S.platforms[P.id].linkedAt, lastSync: ctx.now,
    history: followers != null ? [{ ts: ctx.now, followers }] : [], catalog: isNew ? [] : S.platforms[P.id].catalog || [],
  };
  if (!S.profile.mains.includes(P.id)) S.profile.mains.push(P.id);
  recomputeFame(S);
  if (isNew) { bump(S, 'links'); grantXp(S, E, ctx, 50, `${P.name} linked`); mo(S, E, ctx, 'linkAccount', { platform: P.name }); feed(S, ctx, '◉', `Linked ${P.name}: ${handle}${followers != null ? ` — ${followers.toLocaleString('en-US')} ${P.followerWord}` : ''}`); }
};
A['platform.unlink'] = (S, E, ctx, a) => { delete S.platforms[a.platform]; recomputeFame(S); };
A['platform.update'] = (S, E, ctx, a) => {
  const L = S.platforms[a.platform]; if (!L) throw err('Link that account first.');
  const P = PLATFORMS[a.platform];
  const n = Number(a.followers);
  if (Number.isFinite(n) && n >= 0) {
    const prev = L.followers; L.followers = Math.floor(n); if (L.baseline == null) L.baseline = L.followers;
    L.history.push({ ts: ctx.now, followers: L.followers }); if (L.history.length > 400) L.history.shift();
    const delta = prev == null ? 0 : L.followers - prev;
    E.push({ type: 'followers', platform: P.id, name: P.name, delta, total: L.followers });
    if (delta > 0) { grantXp(S, E, ctx, Math.min(500, delta * 5), `+${delta} real ${P.followerWord.split(' ')[0]} on ${P.name}`, { skill: 'community' }); feed(S, ctx, '▲', `+${delta.toLocaleString('en-US')} on ${P.name} (now ${L.followers.toLocaleString('en-US')})`); mo(S, E, ctx, 'followersUp', { n: delta, platform: P.name }); }
    else if (a.source === 'manual' && ctx.rng() < 0.5) mo(S, E, ctx, 'followersFlat');
  }
  if (typeof a.posts === 'number') L.posts = a.posts;
  if (Array.isArray(a.catalog)) L.catalog = a.catalog.slice(0, 30).map((c) => ({ id: String(c.id || c.url), url: c.url, title: clip(c.title || '', 200), publishedAt: c.publishedAt || null, stats: c.stats || {} }));
  L.lastSync = ctx.now; recomputeFame(S);
  if (capOk(S, ctx, 'checkin', 1)) { bump(S, 'checkins'); grantXp(S, E, ctx, 15, 'Real numbers checked', { skill: 'analytics' }); }
};
A['rival.add'] = (S, E, ctx, a) => {
  if (!isUnlocked(S, 'rivals')) throw err('Rivals unlock at level 6.');
  const P = PLATFORMS[a.platform]; if (!P) throw err('Unknown platform.');
  const handle = clip(String(a.handle || '').trim(), 120); if (!handle) throw err('Enter the rival\'s handle or URL.');
  if (S.rivals.some((r) => r.platform === P.id && r.handle.toLowerCase() === handle.toLowerCase())) throw err('Already tracking that rival.');
  if (S.rivals.length >= 12) throw err('12 rivals is plenty. Drop one first.');
  const prof = a.profile || {}; const followers = typeof prof.followers === 'number' ? prof.followers : (Number.isFinite(Number(a.followers)) && a.followers !== '' && a.followers != null ? Math.floor(Number(a.followers)) : null);
  if (followers == null) throw err(`${P.name} profiles can't be read from outside. Type their current ${P.followerWord.split(' ')[0]} count and add them again.`);
  const r = { id: uid(S, 'r'), platform: P.id, handle, name: clip(prof.name || handle, 80), manual: typeof prof.followers !== 'number', url: prof.url || null, externalId: prof.externalId || null, followers, history: followers != null ? [{ ts: ctx.now, followers }] : [], recent: [], addedAt: ctx.now };
  S.rivals.push(r); bump(S, 'rivals');
  grantXp(S, E, ctx, 20, 'Rival added'); mo(S, E, ctx, 'rivalAdded', { rival: r.name });
  feed(S, ctx, '⚔', `New rival: ${r.name} on ${P.name}`);
  return { rivalId: r.id };
};
A['rival.update'] = (S, E, ctx, a) => {
  const r = S.rivals.find((x) => x.id === a.id); if (!r) return;
  if (typeof a.followers === 'number' && a.followers >= 0) { r.followers = Math.floor(a.followers); r.history.push({ ts: ctx.now, followers: a.followers }); if (r.history.length > 200) r.history.shift(); }
  if (Array.isArray(a.recent)) r.recent = a.recent.slice(0, 8).map((c) => ({ url: c.url, title: clip(c.title || '', 160), publishedAt: c.publishedAt || null, stats: c.stats || {} }));
  r.lastSync = ctx.now;
};
A['rival.del'] = (S, E, ctx, a) => { S.rivals = S.rivals.filter((r) => r.id !== a.id); };

A['engage.log'] = (S, E, ctx, a) => {
  const url = clip(String(a.url || '').trim(), 400); if (!/^https?:\/\/\S+\.\S+/.test(url)) throw err('Paste the link to the post you commented on.');
  const note = clip(String(a.note || '').trim(), 300); if ([...note].length < 12) throw err('What did you say? Paste or summarise your comment (a real one, not “nice post”).');
  const today = dayKey(ctx.now, S.profile.tz);
  if (S.engage.some((e) => e.url === url && dayKey(e.ts, S.profile.tz) === today)) throw err('You already logged a comment on that post today.');
  S.engage.unshift({ ts: ctx.now, url, note }); if (S.engage.length > 300) S.engage.length = 300;
  bump(S, 'engage');
  if (capOk(S, ctx, 'engage', 12)) grantXp(S, E, ctx, 15, 'Genuine comment logged', { skill: 'community' });
  feed(S, ctx, '💬', 'Left a genuine comment on a real post');
};
// ---------- bench: the player's hook next to real posts on the same subject (the server fetches them) ----------
A['bench.result'] = (S, E, ctx, a) => {
  const p = S.pieces.find((x) => x.id === a.id); if (!p) return;
  bump(S, 'bench_looks');
  if (!(a.n > 0) || p.benched) return;   // paid once per piece, and only when there was something real to read
  p.benched = ctx.now; bump(S, 'benches');
  if (capOk(S, ctx, 'bench', 4)) grantXp(S, E, ctx, 8, 'Read real posts on your topic', { skill: 'analytics' });
};

// ---------- reply drill: a useful reply under a bigger account's post is how a small one gets seen ----------
const REPLY_XP = [0, 6, 12, 18, 24];   // by grade rank D..S
A['reply.submit'] = (S, E, ctx, a) => {
  if (!isUnlocked(S, 'scout')) throw err('Scout unlocks at level 3.');
  const p = a.post || {}; const title = clip(String(p.title || '').trim(), 300); if ([...title].length < 6) throw err('Pick a real post from Scout to reply to.');
  const text = clip(String(a.text || '').trim(), 1200);
  const r = scoreReply(text, { post: `${title} ${clip(String(p.blurb || ''), 300)}`, lang: S.profile.lang });
  if (!r.words || r.words < 3) throw err('Write the reply first: one thing the post did not say.');
  if (/([\p{L}\p{N}])\1{9,}/u.test(text)) throw err('That is a key held down, not a reply.');
  const list = (S.replies ||= []); const today = dayKey(ctx.now, S.profile.tz);
  const key = clip(String(p.url || title), 400);
  const norm = (x) => String(x).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  const same = list.find((x) => norm(x.text) === norm(text));
  let e = list.find((x) => x.key === key && dayKey(x.ts, S.profile.tz) === today);
  const rank = gradeRank(r.grade); const before = e ? e.paid || 0 : 0;
  if (!e) { e = { id: uid(S, 'y'), key, post: { title, url: /^https?:\/\//.test(String(p.url || '')) ? clip(String(p.url), 400) : null, source: clip(String(p.source || ''), 40), author: clip(String(p.author || ''), 60) }, paid: 0, tries: 0 }; list.unshift(e); if (list.length > 40) list.length = 40; }
  Object.assign(e, { ts: ctx.now, text, score: r.score, grade: r.grade, adds: r.adds, tries: (e.tries || 0) + 1 });
  bump(S, 'reply_tries');
  // paid once per post per day, for the best grade reached; the same words pasted under another post earn nothing
  if (same && same !== e) E.push({ type: 'toast', tone: 'info', text: 'Same words as an earlier reply. A reply is written for one post.' });
  else if (rank > before) {
    if (!before) { bump(S, 'replies'); }
    if (rank >= 2 && before < 2) bump(S, 'replies_b');
    if (rank >= 3 && before < 3) bump(S, 'replies_a');
    if (!before) e.counted = capOk(S, ctx, 'reply', 8);   // the cap counts posts, not rewrites
    if (e.counted) grantXp(S, E, ctx, REPLY_XP[rank] - REPLY_XP[before], `Reply graded ${r.grade}`, { skill: 'community', flow: true });
    else E.push({ type: 'toast', tone: 'info', text: 'Eight graded replies today is the cap. The rest are practice.' });
    e.paid = rank; if (rank >= 2) touchFlow(S, E, ctx);
  }
  return { reply: r, id: e.id };
};
A['reply.posted'] = (S, E, ctx, a) => {
  const e = (S.replies || []).find((x) => x.id === a.id); if (!e) throw err('That reply is gone.');
  if (e.posted) throw err('Already logged.');
  if (!e.post.url) throw err('This post has no link to log against.');
  if (gradeRank(e.grade) < 1) throw err('Get it to a C or better before you post it under your name.');
  A['engage.log'](S, E, ctx, { url: e.post.url, note: e.text });
  e.posted = ctx.now;
};
A['revenue.add'] = (S, E, ctx, a) => {
  const amount = Number(a.amount); if (!Number.isFinite(amount) || amount <= 0 || amount > 1e8) throw err('Enter the amount you actually earned.');
  const first = !S.revenue.length;
  S.revenue.unshift({ ts: ctx.now, amount: Math.round(amount * 100) / 100, currency: clip(String(a.currency || 'USD'), 6), source: clip(String(a.source || 'other'), 40), note: clip(String(a.note || ''), 200) });
  bump(S, 'revenue_cents', Math.round(amount * 100)); bump(S, 'revenue_events');
  grantXp(S, E, ctx, first ? 150 : 25, first ? 'First real revenue' : 'Revenue logged');
  feed(S, ctx, '$', `Earned ${amount} ${a.currency || 'USD'} — ${a.source || 'content'}`);
  if (first) mo(S, E, ctx, 'revenueFirst');
};

// ---------- series: one idea, many episodes ----------
A['series.new'] = (S, E, ctx, a) => {
  if (!isUnlocked(S, 'series')) throw err('Series unlocks at level 6.');
  const list = (S.series ||= []); if (list.length >= 8) throw err('Eight shows is a network, not a channel. End one first.');
  const from = a.fromPiece ? S.pieces.find((x) => x.id === a.fromPiece) : null;
  const name = clip(String(a.name || '').trim(), 60); if (name.length < 3) throw err('Name the series (at least 3 characters).');
  if (list.some((x) => x.name.toLowerCase() === name.toLowerCase())) throw err('You already have a series with that name.');
  const P = PLATFORMS[from?.platform || a.platform] || PLATFORMS[S.profile.mains[0]]; if (!P) throw err('Pick a platform.');
  const kind = from?.kind || (P.kinds.includes(a.kind) ? a.kind : P.kinds[0]);
  const sr = { id: uid(S, 's'), name, premise: clip(String(a.premise || '').trim(), 200), platform: P.id, kind, createdAt: ctx.now, plans: [], eps: [], lastEpAt: null };
  if (from?.finishedAt && !from.seriesId) { from.seriesId = sr.id; from.episode = 1; sr.eps.push(from.id); sr.lastEpAt = from.finishedAt; setMax(S, 'series_best', 1); bump(S, 'series_eps'); }
  list.unshift(sr); bump(S, 'series_made');
  grantXp(S, E, ctx, 20, 'New series', { skill: 'consistency' });
  feed(S, ctx, '▤', `New series: ${name}`);
  return { seriesId: sr.id };
};
A['series.plan'] = (S, E, ctx, a) => {
  const sr = (S.series || []).find((x) => x.id === a.id); if (!sr) throw err('That series is gone.');
  const text = clip(String(a.text || '').trim(), 160); if ([...text].length < 6) throw err('Give the episode a working title.');
  if (sr.plans.some((x) => x.text.toLowerCase() === text.toLowerCase())) throw err('That episode is already on the board.');
  if (sr.plans.filter((x) => !x.used).length >= 20) throw err('20 planned episodes is a full season. Make one first.');
  sr.plans.push({ id: uid(S, 'e'), text, ts: ctx.now, used: false }); bump(S, 'series_plans'); touchFlow(S, E, ctx);
  if (capOk(S, ctx, 'seriesplan', 12)) grantXp(S, E, ctx, 5, 'Episode planned', { flow: true });
};
A['series.unplan'] = (S, E, ctx, a) => { const sr = (S.series || []).find((x) => x.id === a.id); if (sr) sr.plans = sr.plans.filter((x) => x.id !== a.planId); };
A['series.del'] = (S, E, ctx, a) => { S.series = (S.series || []).filter((x) => x.id !== a.id); for (const p of S.pieces) if (p.seriesId === a.id) p.seriesId = null; };

// ---------- loot / shop ----------
// server-only (dev grant and tests): put one named card in the binder the way a pack would
A['card.grant'] = (S, E, ctx, a) => { const c = CARD_BY_ID[a.id]; if (!c) throw err('No such card.'); return addCard(S, E, ctx, c, true); };
A['pack.open'] = (S, E, ctx, a) => {
  const rare = a.rare ? S.rarePacks > 0 : S.packs <= 0 && S.rarePacks > 0;
  if (rare) { if (S.rarePacks <= 0) throw err('No rare packs to open.'); S.rarePacks--; } else { if (S.packs <= 0) throw err('No packs to open. Quests, level-ups and ships drop them.'); S.packs--; }
  S.unlocked.cards = true;
  const cards = []; const seen = new Set(); const pity = (S.pity ||= { epic: 0, legendary: 0 });
  pity.epic++; pity.legendary++;
  for (let i = 0; i < 3; i++) {
    // slot 0 carries the guarantees: always new while the binder has room, and pity for the top rarities
    const force = i === 0 ? (pity.legendary >= 18 ? 'legendary' : pity.epic >= 6 ? 'epic' : null) : null;
    const c = drawCard(S, ctx, rare && i === 0 ? 'rare' : 'common', { skip: seen, wantNew: i === 0 || rare, force });   // a rare pack never deals a duplicate while the binder has room
    if (c.rarity === 'legendary') { pity.legendary = 0; pity.epic = 0; } else if (c.rarity === 'epic') pity.epic = 0;
    seen.add(c.id); cards.push(addCard(S, E, ctx, c, true));
  }
  bump(S, 'packs_opened');
  const fresh = cards.filter((c) => c.isNew).length;
  if (fresh) grantXp(S, E, ctx, fresh * 5, `${fresh} new card${fresh > 1 ? 's' : ''}`);
  E.push({ type: 'pack', rare, cards });
  const best = cards.find((c) => c.isNew && (c.rarity === 'epic' || c.rarity === 'legendary')) || cards.find((c) => c.isNew && c.rarity === 'rare');
  if (best && (best.rarity !== 'rare' || ctx.rng() < 0.4)) mo(S, E, ctx, 'rareCard', { card: best.name }); else if ((S.counters.packs_opened || 0) === 1) mo(S, E, ctx, 'packOpened');
  feed(S, ctx, '▚', `Opened a ${rare ? 'rare ' : ''}pack: ${cards.map((c) => c.name).join(', ')}`);
  return { cards };
};
A['cards.seen'] = (S) => { S.newCards = []; };
A['chest.open'] = (S, E, ctx, a) => {
  const i = S.chests.findIndex((c) => c.id === a.id); if (i < 0) throw err('That chest is gone.');
  const [c] = S.chests.splice(i, 1);
  if (c.kind === 'daily') {
    S.daily.chest = 'opened'; bump(S, 'chests');
    if (!S.daily.encore) {
      dealEncore(S, ctx, 1); E.push({ type: 'encore', n: 1 });
      const hlOpen = isUnlocked(S, 'sprint') && !headlinerState(S, ctx).won;
      say(S, E, ctx, hlOpen ? 'Dailies cleared. Two doors just opened. Tonight\'s Headliner is in Sprint: one real prompt, one take, five locks, and your line on the Marquee if you clear it. And the Encore is a short set of three: the first one you finish pays a pack, the second pays coins, the third opens a rare pack.' : 'Dailies cleared. The Encore just opened: a short set of three. The first one you finish pays a pack, the second pays coins, the third opens a rare pack. Optional. (It is never optional.)', 'mo');
    }
  }
  if (c.kind === 'encore') {
    S.daily.encore.chest = 'opened';
    if (S.daily.encore.n === 1 && isUnlocked(S, 'encore2')) { dealEncore(S, ctx, 2); E.push({ type: 'encore', n: 2 }); }
  }
  E.push({ type: 'chest', name: c.name, reward: c.reward });
  giveLoot(S, E, ctx, c.reward, c.name);
  feed(S, ctx, '🎁', `Opened: ${c.name}`);
};
// The card counter: three formulas you do not own, picked to finish the sets you are closest to. New stock every day.
// It is the one place coins buy a specific card, so a set is something you can plan for and not only hope for.
export const MARKET_PRICE = { common: 90, rare: 180, epic: 420, legendary: 900 };
function market(S, ctx) {
  const day = dayKey(ctx.now, S.profile.tz);
  if (S.market && S.market.day === day) return S.market;
  const missing = HOOK_CARDS.filter((c) => cardFit(S, c) > 0 && !S.cards[c.id]);
  const need = (c) => { const p = setProgress(S, c.type); return (p.stage < 1 ? Math.max(0, Math.min(3, p.total) - p.have) : p.total - p.have) + ({ legendary: 3, epic: 1.5 }[c.rarity] || 0); };
  const ranked = missing.map((c) => [c, need(c)]).sort((x, y) => x[1] - y[1] || (x[0].id < y[0].id ? -1 : 1));
  const offers = []; const types = new Set();
  for (const [c] of ranked) { if (offers.length >= 3) break; if (types.has(c.type)) continue; types.add(c.type); offers.push({ id: c.id, price: MARKET_PRICE[c.rarity] || 90 }); }
  for (const [c] of ranked) { if (offers.length >= 3) break; if (!offers.some((o) => o.id === c.id)) offers.push({ id: c.id, price: MARKET_PRICE[c.rarity] || 90 }); }
  S.market = { day, offers, bought: [] };
  return S.market;
}
A['market.buy'] = (S, E, ctx, a) => {
  if (!isUnlocked(S, 'shop')) throw err('The Shop unlocks at level 5.');
  const mk = market(S, ctx); const o = mk.offers.find((x) => x.id === a.id); if (!o) throw err('That card is not on the counter today.');
  if (mk.bought.includes(o.id) || S.cards[o.id]) throw err('You already have that one.');
  if (S.coins < o.price) throw err(`Not enough coins — you need ${o.price - S.coins} more.`);
  const c = CARD_BY_ID[o.id]; if (!c) throw err('No such card.');
  S.coins -= o.price; bump(S, 'coins_spent', o.price); bump(S, 'market_buys'); mk.bought.push(o.id);
  const got = addCard(S, E, ctx, { ...c, deck: c.deck || 'hook' }, true);
  E.push({ type: 'bought', name: c.name, price: o.price });
  feed(S, ctx, '🃏', `Bought “${c.name}” at the card counter`);
  return { card: got };
};
A['shop.buy'] = (S, E, ctx, a) => {
  if (!isUnlocked(S, 'shop')) throw err('The Shop unlocks at level 5.');
  const theme = THEMES.find((t) => t.id === a.item); const item = SHOP.find((s) => s.id === a.item);
  const def = theme || item; if (!def) throw err('No such item.');
  if (theme && S.shop.themes.includes(theme.id)) { S.shop.theme = theme.id; return; }
  if (item?.id === 'freeze' && S.streak.freezes >= 2) throw err('You can hold 2 Streak Freezes at most.');
  if (S.coins < def.price) { mo(S, E, ctx, 'lowCoins'); throw err(`Not enough coins — you need ${def.price - S.coins} more.`); }
  S.coins -= def.price; bump(S, 'coins_spent', def.price);
  if (theme) { S.shop.themes.push(theme.id); S.shop.theme = theme.id; }
  else if (item.id === 'pack') S.packs++;
  else if (item.id === 'rarepack') S.rarePacks++;
  else if (item.id === 'freeze') S.streak.freezes++;
  else if (item.id === 'reroll') { S.bounties = []; fillBounties(S, ctx); }
  E.push({ type: 'bought', item: def.id, name: def.name, price: def.price });
  feed(S, ctx, '¤', `Bought ${def.name}`);
};
A['theme.set'] = (S, E, ctx, a) => { if (S.shop.themes.includes(a.id)) S.shop.theme = a.id; else throw err('You don\'t own that theme yet.'); };
A['inbox.read'] = (S) => { for (const m of S.inbox) m.read = true; };
A['inbox.claim'] = (S, E, ctx, a) => {
  const m = S.inbox.find((x) => x.id === a.id); if (!m || !m.gift || m.claimed) return {};
  m.claimed = true; m.read = true; bump(S, 'envelopes'); giveLoot(S, E, ctx, m.gift, "Mo's envelope");
  E.push({ type: 'chest', name: "Mo's envelope", reward: m.gift });
  return { claimed: true };
};
A['mo.nudge'] = (S, E, ctx) => { if (capOk(S, ctx, 'nudge', 6)) mo(S, E, ctx, 'idleNudge'); };
A['prompt.draw'] = (S, E, ctx) => {
  const pool = PROMPT_CARDS.filter((p) => p.archetype === 'any' || p.archetype === S.profile.archetype);
  const p = pick(pool.length ? pool : PROMPT_CARDS, ctx.rng);
  return { prompt: p || null };
};


// ---------- Hook Sprint: a timed arcade run on real prompts ----------
// Tonight's Headliner: one real prompt, one hook, one clock, a set of locks. It opens when the day's quests are done.
// The first take is free; another take costs coins. A win puts the line on the player's Marquee for good.
export const HEADLINER = { limitMs: 75000, retry: 100, maxTries: 4, need: 80, reward: { xp: 150, coins: 120, rare: 1 } };
const HL_LOCKS = {
  short: { text: '9 words or fewer (16 字)', ok: (t, st) => (st.isCJK ? st.zi <= 16 : st.words <= 9) },
  number: { text: 'has a number in it', ok: (t) => /\d/.test(t) },
  nohype: { text: 'no exclamation marks, no ALL-CAPS words', ok: (t) => !/[!！]/.test(t) && !/\b[A-Z]{4,}\b/.test(t) },
  statement: { text: 'a statement, not a question', ok: (t) => !/[?？]/.test(t) },
  noI: { text: 'no “I”, “my” or “me” (不用“我”)', ok: (t) => !/\b(i|i'm|i've|i'd|my|me|mine)\b/i.test(t) && !/我/.test(t) },
  you: { text: 'speaks to “you” (对“你”说)', ok: (t) => /\byou(r|'re|'ll)?\b/i.test(t) || /你/.test(t) },
};
function headlinerState(S, ctx) {
  const day = dayKey(ctx.now, S.profile.tz); const h = (S.headliner ||= { day, tries: 0, won: false });
  if (h.day !== day) { h.day = day; h.tries = 0; h.won = false; h.locks = null; h.prompt = null; h.free = false; }
  return h;
}
// Two ways onto the stage: clear today's dailies, or finish a Sprint or Gauntlet today at rank B or better.
function headlinerOpen(S, ctx) {
  if (S.daily && S.daily.quests.length > 0 && S.daily.quests.every((q) => q.done)) return true;
  const l = S.sprint?.pass; return !!l && !!ctx && l === dayKey(ctx.now, S.profile.tz);
}
// A lock and a tip must never pull in opposite directions.
const HL_TIP_CLASH = { noI: /\b(first person|say “?I”?|your own (story|result)|you did)\b/i, short: /\b(add|longer|spell out|name the|put a number)\b/i, nohype: /!/, statement: /\b(question|ask)\b/i };
// Call Your Shot: what a stake returns when the run lands on or above the called rank.
export const CALLS = { A: 1.6, S: 2.5, 'S+': 4, SS: 8 };
export const CALL_MAX = 300;
export const SPRINT = { rounds: 5, limitMs: 90000, graceMs: 4000, ranks: [['SS', 525], ['S+', 490], ['S', 455], ['A', 405], ['B', 340], ['C', 280]], gauntlet: { rounds: 10, limitMs: 60000, mult: 2 } };
// Title Fight: one real creator, their strongest recent titles, your wording against theirs on the same subject.
// The purse grows with the weight class, which is only the average grade of their card by this game's own grader.
export const FIGHT = { rounds: 5, short: 3, level: 4, purse: { light: { xp: 50, coins: 40 }, middle: { xp: 65, coins: 60 }, heavy: { xp: 85, coins: 90 } }, loss: { xp: 20, coins: 10 }, fullPerDay: 4 };
const SPRINT_ORDER = ['D', 'C', 'B', 'A', 'S', 'S+', 'SS'];
const sprintIdx = (r) => SPRINT_ORDER.indexOf(r);
const SPRINT_BONUS = { SS: { xp: 140, coins: 90 }, 'S+': { xp: 105, coins: 60 }, S: { xp: 80, coins: 40 }, A: { xp: 60, coins: 25 }, B: { xp: 45, coins: 15 }, C: { xp: 30, coins: 8 }, D: { xp: 15, coins: 3 } };
function sprintState(S) { return (S.sprint ||= { best: 0, runs: 0, run: null, last: null, recent: [], history: [], seen: [] }); }
export function sprintRank(total, rounds = SPRINT.rounds) { for (const [g, min] of SPRINT.ranks) if (total >= (min * rounds) / SPRINT.rounds) return g; return 'D'; }

A['sprint.start'] = (S, E, ctx, a) => {
  if (!isUnlocked(S, 'sprint')) throw err('Hook Sprint is still locked.');
  const sp = sprintState(S);
  const hard = a.mode === 'gauntlet'; if (hard && !isUnlocked(S, 'gauntlet')) throw err('The Gauntlet unlocks at level 8, or the moment you rank A in a Sprint.');
  const boss = a.mode === 'headliner';
  const fight = a.mode === 'fight';
  if (fight && !isUnlocked(S, 'fight')) throw err(`Title Fight unlocks at level ${FIGHT.level}.`);
  if (fight && !(a.opp && a.opp.key && a.opp.name)) throw err('Pick an opponent first.');
  if (boss) {
    const h = headlinerState(S, ctx);
    if (!headlinerOpen(S, ctx)) throw err('Tonight\'s Headliner opens when today\'s daily quests are done, or after a Sprint ranked B or better today.');
    if (h.won) throw err('Tonight\'s Headliner is already yours. A new one opens tomorrow.');
    if (h.tries >= HEADLINER.maxTries) throw err('That was the last take for tonight. A new Headliner opens tomorrow.');
    if (h.tries >= 1 && !h.free && S.coins < HEADLINER.retry) throw err(`Another take costs ${HEADLINER.retry} coins.`);
  }
  const given = (Array.isArray(a.rounds) ? a.rounds : []).filter((r) => r && r.title && HOOK_TYPES[r.type]);
  const want = fight ? (given.length >= FIGHT.rounds ? FIGHT.rounds : FIGHT.short) : boss ? 1 : hard ? SPRINT.gauntlet.rounds : SPRINT.rounds;
  const rounds = given.slice(0, want)
    .map((r) => ({ title: clip(String(r.title), 160), source: clip(String(r.source || ''), 40), url: r.url ? String(r.url).slice(0, 400) : null, metric: clip(String(r.metric || ''), 40), type: r.type, text: null, pts: null }));
  if (rounds.length < want) throw err('Could not load enough real prompts. Try again in a moment.');
  let call = null;
  if (!fight && a.call && Number(a.call.stake) > 0) {
    if (!isUnlocked(S, 'callshot')) throw err('Call Your Shot unlocks at level 10.');
    if (!hard && a.timed === false) throw err('A call only counts on the clock. Start a timed run.');
    if (!CALLS[a.call.rank]) throw err('Call a rank: A, S, S+ or SS.');
    const stake = Math.max(0, Math.min(CALL_MAX, S.coins, Math.floor(Number(a.call.stake) || 0)));
    if (stake < 10) throw err('The smallest call is 10 coins.');
    S.coins -= stake; call = { rank: a.call.rank, stake }; bump(S, 'calls_made');
  }
  let locks = null;
  if (boss) {
    const h = headlinerState(S, ctx);
    if (h.tries >= 1) { if (h.free) h.free = false; else S.coins -= HEADLINER.retry; bump(S, 'headliner_retakes'); }
    h.tries++; bump(S, 'headliner_takes');
    // One night, one prompt, one set of locks: a retake is the same stage, and you know what you are paying for.
    if (!Array.isArray(h.locks) || h.locks.length !== 2 || h.locks.some((k) => !HL_LOCKS[k])) {
      const pool = ['short', 'noI', 'you', 'number', 'nohype', 'statement']; h.locks = [];
      while (h.locks.length < 2) h.locks.push(pool.splice(Math.floor(ctx.rng() * pool.length), 1)[0]);
    }
    locks = [...h.locks];
    if (h.prompt && h.prompt.title && HOOK_TYPES[h.prompt.type]) rounds[0] = { ...h.prompt, text: null, pts: null };
    else h.prompt = { title: rounds[0].title, source: rounds[0].source, url: rounds[0].url, metric: rounds[0].metric, type: rounds[0].type };
  }
  sp.run = { id: uid(S, 'sr'), mode: fight ? 'fight' : boss ? 'headliner' : hard ? 'gauntlet' : 'sprint', locks, limitMs: boss ? HEADLINER.limitMs : hard ? SPRINT.gauntlet.limitMs : SPRINT.limitMs, timed: boss || hard ? true : a.timed !== false, idx: 0, total: 0, startedAt: ctx.now, roundAt: ctx.now, rounds, done: false, call };
  if (fight) {
    const cls = FIGHT.purse[a.opp.cls] ? a.opp.cls : 'middle';
    sp.run.opp = { key: clip(String(a.opp.key), 120), name: clip(String(a.opp.name), 60), source: clip(String(a.opp.source || ''), 40), cls }; sp.run.w = 0; sp.run.l = 0;
    // the words a challenger has to stay on: the subject of their title, as they wrote it
    for (const r of rounds) { const ks = subjectKeys(r.title); r.keys = [...new Set(textStats(r.title).wordList.filter((w) => !/['’]/.test(w) && [...keywords(w)].some((k) => ks.has(k))).map((w) => w.toLowerCase().replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '')).filter((w) => w && !/^[\d.,%]+$/.test(w)))].slice(0, 8); }
    bump(S, 'fights_started');
  }
  sp.seen = [...(sp.seen || []), ...rounds.map((r) => r.title)].slice(-80);
  return { run: sp.run };
};
A['sprint.submit'] = (S, E, ctx, a) => {
  const sp = sprintState(S); const run = sp.run;
  if (!run || run.done) throw err('No sprint in progress — start a new run.');
  const r = run.rounds[run.idx]; if (r.pts != null) throw err('That round is already scored. Hit Next.');
  const text = clip(String(a.text || '').trim(), 320);
  const elapsed = ctx.now - run.roundAt;
  const main = PLATFORMS[S.profile.mains[0]] ? S.profile.mains[0] : 'x';
  const blank = text.length < 4;
  const fight = run.mode === 'fight';
  let offSubject = false;
  if (fight && !blank) {
    // a fight is over the same subject: a line about something else is sent back before it is scored, clock still running.
    // At the buzzer there is no sending back, so an off-subject line simply scores nothing.
    const ks = subjectKeys(r.title); const mine = keywords(text);
    offSubject = ks.size > 0 && ![...ks].some((k) => mine.has(k) || (/[㐀-鿿]/.test(k) && text.includes(k)));
    const flat = (x) => String(x).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
    const atBuzzer = run.timed && elapsed > (run.limitMs || SPRINT.limitMs) - 1500;
    if (flat(text) === flat(r.title)) { if (!atBuzzer) throw err('That is their title, word for word. The round is for your wording.'); offSubject = true; }
    if (offSubject && !atBuzzer) throw err(textStats(r.title).isCJK ? '这一回合比的是同一个题目：至少用上对方标题里的一个词。' : `Same subject, your wording: keep at least one of their words (${(r.keys || []).slice(0, 5).join(', ')}).`);
  }
  const sc = blank ? { score: 0, dims: {}, tips: ['Blank at the buzzer. A bad hook always outscores no hook — write anything.'], type: null }
    // a timed riff on somebody else's title: any figure typed here is invented, so the grader counts it at half
    : scoreHook(text, { platform: main, kind: PLATFORMS[main].kinds[0], worn: S.stock || {}, drill: fight ? { source: r.title } : { source: r.title, move: r.type }, fixedMove: !fight, niche: S.profile.niche, seenTips: run.rounds.slice(0, run.idx).flatMap((x) => x.tips || []) });
  for (const k of sc.stock || []) (S.stock ||= {})[k] = (S.stock[k] || 0) + 1;
  const norm = text.toLowerCase().replace(/\s+/g, ' ');
  const dup = !blank && (sp.recent || []).includes(norm);
  const limit = run.limitMs || SPRINT.limitMs; const hard = run.mode === 'gauntlet';
  const late = run.timed && elapsed > limit + SPRINT.graceMs;
  let craft = dup || offSubject ? 0 : sc.score; if (late) craft = Math.round(craft * 0.5);
  const typeHit = !fight && !dup && !blank && craft >= 40 && hookTypeMatches(text, r.type);
  const speed = !fight && run.timed && !late && craft >= 40 ? Math.round(10 * Math.max(0, 1 - elapsed / limit)) : 0;
  const pts = craft + (typeHit ? 10 : 0) + speed;
  const g = gradeOf(craft);
  const tips = offSubject ? ['Off their subject at the buzzer, so this one scores nothing. Keep one of their words and the line counts.'] : dup ? ['You already used that line. A sprint only pays for fresh hooks.'] : late ? ['Over time — craft halved. Ship the imperfect line before the buzzer.', ...(sc.tips || [])] : (sc.tips || []);
  const clash = (run.locks || []).map((k) => HL_TIP_CLASH[k]).filter(Boolean);
  const shown = clash.length ? tips.filter((t) => !clash.some((rx) => rx.test(t))) : tips;
  Object.assign(r, { text, craft, grade: g, got: sc.type, typeHit, speed, pts, late, ms: elapsed, dims: sc.dims || {}, why: sc.why && !dup ? Object.fromEntries(Object.keys(sc.dims || {}).map((k) => [k, clip(String(sc.why[k] || ''), 160)])) : null, w: sc.weights || null, tips: shown.slice(0, 2), drill: sc.drill && sc.drill.halved?.length ? { full: sc.drill.full, bare: sc.drill.bare, figures: sc.drill.halved.slice(0, 4), note: clip(String(sc.why?.drill || ''), 220) } : null });
  run.total += pts;
  if (fight) {
    // their title goes through the same grader under the same settings, so the same words always get the same score
    const th = scoreHook(r.title, { platform: main, kind: PLATFORMS[main].kinds[0], niche: S.profile.niche, drill: { source: r.title } });
    r.their = { score: th.score, grade: gradeOf(th.score), type: th.type };
    r.won = !blank && !dup && craft > th.score;   // level scores stay with the name on the card
    if (r.won) run.w++; else run.l++;
    bump(S, 'fight_rounds'); if (r.won) bump(S, 'fight_rounds_won');
    E.push({ type: 'fightRound', idx: run.idx, won: r.won, mine: craft, theirs: th.score, w: run.w, l: run.l, name: run.opp.name });
  } else { bump(S, 'sprint_rounds'); if (typeHit) bump(S, 'sprint_type_hits'); }
  if (!blank && !dup) {
    sp.recent = [...(sp.recent || []), norm].slice(-80);
    sp.lines = [...(sp.lines || []), { text, score: craft, grade: g, type: sc.type, ts: ctx.now }].slice(-40);
    bump(S, 'hooks'); const rank = gradeRank(g);
    if (rank >= 2) { bump(S, 'hooks_b'); bump(S, `hooks_type_${sc.type}`); }
    if (rank >= 3) bump(S, 'hooks_a');
    if (rank >= 4) bump(S, 'hooks_s');
    addToSet(S, 'langs_used', textStats(text).isCJK ? 'cjk' : 'latin');
    logPush(S, 'hooks', { s: craft, t: sc.type, ts: ctx.now, sprint: 1 }, 80);
    touchFlow(S, E, ctx);
    grantXp(S, E, ctx, GRADE_XP[g] * 0.8, `Sprint hook ${g}${typeHit ? ' · on type' : ''}`, { skill: 'hook', flow: true });
    touchStreak(S, E, ctx);
  }
  if (!fight) E.push({ type: 'sprintRound', idx: run.idx, pts, grade: g, typeHit, speed, late });
  if (fight) {
    if (run.idx >= run.rounds.length - 1) finishFight(S, E, ctx, sp, run);
    return { round: r, done: run.done };
  }
  if (run.mode === 'headliner') {
    const st = textStats(text); const h = headlinerState(S, ctx);
    const checks = [
      { id: 'grade', text: `graded A or better (yours: ${g} ${craft})`, ok: craft >= HEADLINER.need },
      { id: 'type', text: `lands the move: ${HOOK_TYPES[r.type]}`, ok: typeHit },
      { id: 'time', text: 'inside the clock', ok: !late },
      ...(run.locks || []).map((id) => ({ id, text: HL_LOCKS[id].text, ok: !blank && HL_LOCKS[id].ok(text, st) })),
    ];
    const won = checks.every((c) => c.ok); r.checks = checks; run.done = true; run.won = won;
    if (!won) {
      // On stage the feedback is the locks themselves: one line per lock that held, nothing that argues with another lock.
      const zh = st.isCJK; const out = []; const bad = (id) => checks.some((c) => c.id === id && !c.ok);
      const tight = (run.locks || []).includes('short');
      if (bad('time')) out.push('Over the clock, so the craft score was halved. Ship the rough line before the buzzer.');
      if (bad('short')) out.push(zh ? `这句 ${st.zi} 字，锁是 16 字以内：砍掉 ${st.zi - 16} 字。` : `Yours ran ${st.words} words and the lock is 9: cut ${st.words - 9}.`);
      if (bad('number')) out.push('This lock wants a figure in the line: a count, a price, a length of time.');
      if (bad('noI')) out.push(zh ? '这把锁不许出现“我”：把主语换成读者或者事情本身。' : 'This lock bans “I”, “my” and “me”: make the reader or the thing itself the subject.');
      if (bad('you')) out.push(zh ? '这把锁要求对“你”说话：直接点到读者。' : 'This lock wants the line spoken to “you”: point it at the reader.');
      if (bad('nohype')) out.push('This lock bans exclamation marks and ALL-CAPS words: let the claim carry the volume.');
      if (bad('statement')) out.push('This lock wants a statement: turn the question into the answer you would give.');
      if (bad('type') && SC.HOOK_TYPE_GUIDE?.[r.type]) out.push(`The move was ${HOOK_TYPES[r.type]}. ${SC.HOOK_TYPE_GUIDE[r.type].how}`);
      if (bad('grade') && !blank && !late) {
        const t = shown.find((x) => !(tight && /\b(now|add|then)\b.*\b(hold|point|say|name|put)\b/i.test(x))) || shown[0];
        if (t) out.push(`For the grade (${craft}, needs ${HEADLINER.need}): ${t}${tight ? ' Swap words, do not add them: the 9-word lock still stands.' : ''}`);
      }
      if (out.length) r.tips = out.slice(0, 4);
    }
    if (won) {
      h.won = true; bump(S, 'headliners'); const n = S.counters.headliners;
      (S.marquee ||= []).unshift({ n, line: text, title: r.title, source: r.source, grade: g, craft, ts: ctx.now }); if (S.marquee.length > 60) S.marquee.length = 60;
      grantXp(S, E, ctx, HEADLINER.reward.xp, `Headliner #${n} won`, { skill: 'hook', flow: true });
      giveLoot(S, E, ctx, { coins: HEADLINER.reward.coins, rare: HEADLINER.reward.rare }, null);
      E.push({ type: 'headliner', won: true, n, line: clip(text, 140), reward: HEADLINER.reward });
      feed(S, ctx, '🎤', `Headliner #${n}: “${clip(text, 60)}”`);
      say(S, E, ctx, `That one goes on the Marquee. Number ${n}. One prompt, one take, every lock. People pay for exactly this.`);
    } else {
      const left = HEADLINER.maxTries - h.tries; const broke = checks.filter((c) => !c.ok);
      // One check short is the take that stings: the next one is on the house.
      h.free = left > 0 && broke.length === 1;
      if (h.free) bump(S, 'headliner_near');
      E.push({ type: 'headliner', won: false, broke: broke.map((c) => c.text), left, retry: h.free ? 0 : HEADLINER.retry, near: h.free });
    }
    return { round: r, done: true, won };
  }
  let finishing = run.idx >= run.rounds.length - 1;
  if (run.photo?.live) {
    // the retake of the weakest round: the better of the two takes stands, so a retake can only help
    const ph = run.photo; const old = ph.old; const before = sprintRank(run.total - pts + (old.pts || 0), run.rounds.length);
    ph.live = false; ph.tryPts = pts; ph.gain = Math.max(0, pts - (old.pts || 0));
    if (pts <= (old.pts || 0)) { const mine = { text, pts, craft }; run.total += (old.pts || 0) - pts; for (const k of Object.keys(r)) delete r[k]; Object.assign(r, old, { photoTry: mine }); }
    else r.photoWas = { text: old.text || '', pts: old.pts || 0 };
    ph.was = old.pts || 0; delete ph.old;
    const after = sprintRank(run.total, run.rounds.length); ph.up = after !== before ? after : null;
    if (ph.up) bump(S, 'photo_wins');
    E.push({ type: 'photoDone', gain: ph.gain, up: ph.up, round: ph.idx + 1 });
    finishing = true;
  } else if (finishing && !run.photo) {
    const pc = photoGap(run);
    if (pc) {
      const shown = { ...r };
      const idx = run.rounds.reduce((b, x, i) => ((x.pts || 0) < (run.rounds[b].pts || 0) ? i : b), 0); const weak = run.rounds[idx];
      run.photo = { live: true, idx, next: pc.next, need: pc.need, old: { ...weak }, last: { n: run.idx + 1, pts, craft }, at: ctx.now };
      run.total -= weak.pts || 0;
      for (const k of ROUND_RESULT_KEYS) delete weak[k]; weak.pts = null;
      run.idx = idx; run.roundAt = ctx.now; bump(S, 'photo_finishes');
      E.push({ type: 'photo', need: pc.need, next: pc.next, round: idx + 1, was: run.photo.old.pts || 0 });
      return { round: shown, done: false, photo: true };
    }
  }
  if (finishing) finishSprint(S, E, ctx, sp, run);
  return { round: r, done: run.done };
};
// Photo finish: a run that ends a few points under the next rank gets one free retake of its weakest round.
const PHOTO_GAP = 15;
const ROUND_RESULT_KEYS = ['text', 'craft', 'grade', 'got', 'typeHit', 'speed', 'pts', 'late', 'ms', 'dims', 'why', 'w', 'tips', 'drill', 'appeal', 'kept'];
function photoGap(run) {
  const n = run.rounds.length;
  const up = [...SPRINT.ranks].reverse().map(([g, v]) => [g, Math.ceil((v * n) / SPRINT.rounds)]).find(([, v]) => v > run.total);
  if (!up) return null; const need = up[1] - run.total; return need >= 1 && need <= PHOTO_GAP ? { next: up[0], need } : null;
}
A['sprint.photoSkip'] = (S, E, ctx) => {
  const sp = sprintState(S); const run = sp.run; if (!run || run.done || !run.photo?.live) throw err('No photo finish is waiting.');
  const ph = run.photo; const r = run.rounds[ph.idx]; const old = ph.old;
  for (const k of Object.keys(r)) delete r[k]; Object.assign(r, old); run.total += old.pts || 0;
  ph.live = false; ph.skipped = true; ph.was = old.pts || 0; ph.gain = 0; delete ph.old; run.idx = run.rounds.length - 1;
  finishSprint(S, E, ctx, sp, run);
  return { done: true };
};
// A finished fight: the record against that name, the purse for a win, and a ticket to tonight's Headliner.
function finishFight(S, E, ctx, sp, run) {
  run.done = true; const n = run.rounds.length; const w = run.w; const l = run.l; const won = w > l; const sweep = w === n;
  run.won = won; const opp = run.opp; const today = dayKey(ctx.now, S.profile.tz);
  const book = (sp.fights ||= {}); const rec = (book[opp.key] ||= { name: opp.name, source: opp.source, cls: opp.cls, w: 0, l: 0 });
  const first = won && rec.w === 0; rec.name = opp.name; rec.cls = opp.cls;
  if (won) rec.w++; else rec.l++; rec.last = ctx.now; rec.score = `${w}–${l}`; rec.lastWon = won;
  const keys = Object.keys(book); if (keys.length > 60) delete book[keys.sort((x, y) => (book[x].last || 0) - (book[y].last || 0))[0]];
  sp.lastFight = { key: opp.key, name: opp.name, cls: opp.cls, w, l, won, ts: ctx.now };
  bump(S, 'fights'); if (won) bump(S, 'fights_won'); if (sweep) bump(S, 'fight_sweeps'); if (first) bump(S, 'fight_names');
  const full = capOk(S, ctx, 'fightrun', FIGHT.fullPerDay); const pay = won ? FIGHT.purse[opp.cls] || FIGHT.purse.middle : FIGHT.loss;
  // a rematch you have already won pays half: the purse is for a new name
  const m = (full ? 1 : 0.5) * (won && !first ? 0.5 : 1);
  const coins = Math.round(pay.coins * m);
  grantXp(S, E, ctx, pay.xp * m, won ? `Title Fight won ${w}–${l} against ${opp.name}` : `Title Fight lost ${w}–${l} against ${opp.name}`, { skill: 'hook', flow: true });
  S.coins += coins; bump(S, 'coins_earned', coins);
  if (sweep && first) giveLoot(S, E, ctx, { packs: 1 }, `Clean sweep of ${opp.name}`);
  run.paid = { coins, first, sweep, half: won && !first, capped: !full };
  if (won) sp.pass = today;
  E.push({ type: 'fightDone', w, l, won, sweep, first, name: opp.name, cls: opp.cls, coins });
  feed(S, ctx, '🥊', `Title Fight vs ${opp.name}: ${won ? 'won' : 'lost'} ${w}–${l}`);
  if (won && first) say(S, E, ctx, sweep ? `${n}–0 against ${opp.name}. On wording alone, by the same rules for both of you. They still have the audience; you now have the proof you can out-title them.` : `${w}–${l} over ${opp.name}. That is their real card and your wording, graded by one set of rules. Their name goes on your record.`);
  else if (!won && l - w === 1) say(S, E, ctx, `${w}–${l}. One round. ${opp.name} is still on the card if you want it back.`);
}
// The subject of a title, for a fight: its content words of four letters or more (every keyword when there are none), and
// every two-character run of a Chinese title.
function subjectKeys(title) {
  const long = new Set(); for (const w of textStats(title).wordList) if (w.length >= 4 && !/^\d+$/.test(w) && !/^(also|more|most|just|took|goodbye|here|what|about)$/i.test(w)) for (const k of keywords(w)) long.add(k);
  const all = keywords(title); const cjk = [...all].filter((k) => /[㐀-鿿]/.test(k));
  return long.size || cjk.length ? new Set([...long, ...cjk]) : all;
}
// Everything a finished run pays out. Called once per run: after the last round, or after a photo-finish retake.
function finishSprint(S, E, ctx, sp, run) {
  const hard = run.mode === 'gauntlet';
  run.done = true; const rank = sprintRank(run.total, run.rounds.length);
  const bestKey = hard ? 'gbest' : 'best'; const prevBest = sp[bestKey] || 0; const pb = run.total > prevBest;
  sp.runs = (sp.runs || 0) + 1; sp[bestKey] = Math.max(prevBest, run.total);
  sp.last = { total: run.total, rank, ts: ctx.now, timed: run.timed, mode: run.mode || 'sprint' };
  if (sprintIdx(rank) >= 2) sp.pass = dayKey(ctx.now, S.profile.tz);   // a B-or-better run is a ticket to tonight's Headliner
  if (!hard) sp.history = [...(sp.history || []), run.total].slice(-12);
  bump(S, 'sprints'); if (hard) bump(S, 'gauntlets'); else setMax(S, 'sprint_best', run.total);
  if (sprintIdx(rank) >= 2) bump(S, 'sprint_b_runs');
  if (sprintIdx(rank) >= 3) bump(S, 'sprint_a_runs'); if (sprintIdx(rank) >= 4) bump(S, 'sprint_s_runs');
  if (sprintIdx(rank) >= 5) bump(S, 'sprint_splus_runs'); if (rank === 'SS') bump(S, 'sprint_ss_runs');
  if (run.rounds.every((x) => x.typeHit)) bump(S, 'sprint_perfect_type');
  const full = capOk(S, ctx, 'sprintrun', 6); const m = hard ? SPRINT.gauntlet.mult : 1;
  const b = { xp: SPRINT_BONUS[rank].xp * m, coins: SPRINT_BONUS[rank].coins * m };
  grantXp(S, E, ctx, b.xp * (full ? 1 : 0.5), `${hard ? 'Gauntlet' : 'Sprint'} finished — rank ${rank}`, { skill: 'hook', flow: true });
  S.coins += b.coins; bump(S, 'coins_earned', b.coins);
  if (hard && sprintIdx(rank) >= 3) giveLoot(S, E, ctx, { packs: 1 }, 'Gauntlet cleared');
  if (pb && prevBest > 0) grantXp(S, E, ctx, 20, 'New personal best');
  // tonight's circuit: three heats with the prize in sight, so a second and a third run have a reason
  const today = dayKey(ctx.now, S.profile.tz); const cz = sp.circuit && sp.circuit.day === today ? sp.circuit : (sp.circuit = { day: today, mark: 0, heats: {} });
  const heat = (id, loot, label) => { if (cz.heats[id]) return; cz.heats[id] = ctx.now; giveLoot(S, E, ctx, loot, label); };
  let beatBy = 0;
  if (!hard) {
    if (sprintIdx(rank) >= 2) heat('qualify', { coins: 40 }, 'Circuit heat 1: qualified');
    if (cz.mark > 0 && run.total > cz.mark) { beatBy = run.total - cz.mark; heat('beat', { packs: 1 }, `Circuit heat 2: beat tonight's mark by ${beatBy}`); }
    cz.mark = Math.max(cz.mark, run.total);
    if (pb || !sp.ghost) sp.ghost = { total: run.total, pts: run.rounds.map((x) => x.pts || 0), ts: ctx.now };   // the run to race next time
  } else if (sprintIdx(rank) >= 2) heat('long', { rare: 1 }, 'Circuit heat 3: Gauntlet finished at B or better');
  if (!cz.done && cz.heats.qualify && cz.heats.beat && cz.heats.long) { cz.done = ctx.now; bump(S, 'circuits'); grantXp(S, E, ctx, 60, 'Circuit cleared: all three heats tonight', { skill: 'hook' }); feed(S, ctx, '🏁', 'Cleared tonight\'s Sprint circuit'); }
  E.push({ type: 'sprintDone', total: run.total, rank, pb, prevBest, coins: b.coins, runs: sp.runs, mark: cz.mark, beatBy });
  if (run.call) {
    const won = sprintIdx(rank) >= sprintIdx(run.call.rank); const payout = won ? Math.round(run.call.stake * CALLS[run.call.rank]) : 0;
    if (won) { S.coins += payout; bump(S, 'coins_earned', payout - run.call.stake); bump(S, 'calls_won'); setMax(S, 'call_best', payout); }
    run.call.won = won; run.call.payout = payout;
    E.push({ type: 'callshot', won, call: run.call.rank, rank, stake: run.call.stake, payout });
    feed(S, ctx, '🎯', won ? `Called ${run.call.rank}, hit ${rank}: ${run.call.stake}¢ became ${payout}¢` : `Called ${run.call.rank}, landed ${rank}: ${run.call.stake}¢ gone`);
  }
  if (!hard && sprintIdx(rank) >= 3) envelope(S, E, ctx, 'sprint_a', `Rank ${rank} on live prompts with a clock running. I showed the run to a friend who books talent. Envelope from both of us.`, { coins: 60, packs: 1 });
  feed(S, ctx, '⏱', `${hard ? 'Gauntlet' : 'Hook Sprint'}: ${run.total} pts — rank ${rank}${pb && prevBest ? ' (personal best)' : ''}`);
  // Ranking A proves the skill the Gauntlet asks for: open it now instead of making a strong player wait for level 8.
  if (!hard && sprintIdx(rank) >= 3 && !isUnlocked(S, 'gauntlet')) {
    S.unlocked.gauntlet = ctx.now; const f = FEATURES.find((x) => x.id === 'gauntlet');
    E.push({ type: 'unlock', name: f?.name || 'Sprint Gauntlet', blurb: 'Ten prompts, 60 seconds each, double loot. Earned by rank, not by level.' });
    feed(S, ctx, '🔓', 'Sprint Gauntlet unlocked by ranking A');
    say(S, E, ctx, `Rank ${rank}. The five-round Sprint just got too small for you, so I opened the Gauntlet early: ten prompts, sixty seconds each. It is on the Sprint screen.`);
  } else if (sprintIdx(rank) >= 4 || pb) say(S, E, ctx, pb && prevBest ? `${run.total}. That's ${run.total - prevBest} over your old best. Somewhere a blank page just got nervous.` : `Rank ${rank} on real prompts, against a clock. That's not a drill any more — that's the job.`);
}
// Appeal: the grader is a set of rules and it misreads lines. Once per five rounds the player can overrule one meter
// on the round just scored: that meter is lifted to the average of the others, and the overruled read is kept on file.
A['sprint.appeal'] = (S, E, ctx, a) => {
  const sp = sprintState(S); const run = sp.run; if (!run) throw err('No sprint in progress.');
  if (run.mode === 'headliner') throw err('The Headliner is one take, as graded.');
  if (run.mode === 'fight' && run.done) throw err('The fight is over and the card is signed.');
  const r = run.rounds[run.idx]; if (!r || r.pts == null || !r.text) throw err('Score a round first.');
  if (r.appeal) throw err('This round was already overruled.');
  const allowed = Math.ceil(run.rounds.length / SPRINT.rounds); if ((run.appeals || 0) >= allowed) throw err(`${allowed === 1 ? 'One overrule' : `${allowed} overrules`} per run, and ${allowed === 1 ? 'it is' : 'they are'} spent.`);
  const dim = String(a.dim || ''); if (!(dim in (r.dims || {})) || !r.w || r.late) throw err('Pick one of the meters on this round.');
  const others = Object.entries(r.dims).filter(([k]) => k !== dim).map(([, v]) => v); const avg = others.reduce((n, v) => n + v, 0) / Math.max(1, others.length);
  const was = r.dims[dim]; if (was >= avg - 4) throw err('That meter is not what held this line back. Pick a lower one.');
  const gain = Math.max(1, Math.min(8, Math.round((r.w[dim] || 0) * (avg - was))));
  r.dims[dim] = Math.round(avg); r.craft += gain; r.pts += gain; run.total += gain; r.grade = gradeOf(r.craft); r.appeal = { dim, was, gain };
  if (run.mode === 'fight' && r.their && !r.won && r.craft > r.their.score) { r.won = true; run.w++; run.l--; r.appeal.flipped = true; }
  run.appeals = (run.appeals || 0) + 1; bump(S, 'appeals');
  sp.overruled = [{ text: r.text, dim, was, ts: ctx.now, why: r.why?.[dim] || '' }, ...(sp.overruled || [])].slice(0, 40);
  const last = (sp.lines || []).find((x) => x.text === r.text); if (last) { last.score = r.craft; last.grade = r.grade; }
  E.push({ type: 'toast', tone: 'info', text: `Overruled: ${dim} read at ${was}, set to ${Math.round(avg)}. +${gain} points. The misread is on file.` });
  return { round: r };
};
A['sprint.next'] = (S, E, ctx) => {
  const run = sprintState(S).run; if (!run || run.done) throw err('No sprint in progress.');
  if (run.rounds[run.idx].pts == null) throw err('Submit this round first.');
  run.idx++; run.roundAt = ctx.now;
};
A['sprint.keep'] = (S, E, ctx, a) => {
  const run = sprintState(S).run; const r = run?.rounds?.[Number(a.i)];
  if (!r || !r.text || r.text.length < 6) throw err('Nothing to keep from that round.');
  if (r.kept) throw err('Already in your Idea Bank.');
  const out = A['idea.add'](S, E, ctx, { text: r.text, source: 'sprint', hook: r.text, ref: { title: r.title, url: r.url || '', source: r.source } });
  r.kept = true; return out;
};
A['sprint.quit'] = (S) => { sprintState(S).run = null; };

export const ACTIONS = Object.keys(A);


export function act(S, action, ctx) {
  const fn = A[action?.type];
  if (!fn) throw err(`Unknown action: ${action?.type}`);
  if (!S.profile.onboarded && !['onboard', 'session.start', 'session.end', 'session.beat'].includes(action.type)) throw err('Create your creator first.');
  const E = [];
  const result = fn(S, E, ctx, action) || {};
  const sess = S.sessions[S.sessions.length - 1];
  if (sess && !sess.end) {
    sess.last = ctx.now;
    const did = !action.type.startsWith('session.') && action.type !== 'mo.nudge';
    if (did) sess.actions++;
    // "active minutes": clock minutes in which the player actually did something — an action, or
    // typing/clicking reported by the heartbeat (writing a draft is minutes of work with no action).
    if (did || (action.type === 'session.beat' && action.active === true)) {
      const m = Math.floor((ctx.now - sess.start) / 60000);
      if (m !== sess.lastActiveMin) { sess.activeMin = (sess.activeMin || 0) + 1; sess.lastActiveMin = m; }
    }
    setMax(S, 'longest_session_min', Math.floor((sess.last - sess.start) / 60000));
  }
  settle(S, E, ctx);
  return { events: E, result };
}

// ---------- derived view for the client ----------
const AUDIT_CACHE = new Map();
export function view(S, ctx) {
  const lv = levelFromXp(S.xp);
  const apps = APPS.map((a) => ({ ...a, unlocked: isUnlocked(S, a.id) }));
  const features = FEATURES.map((f) => ({ ...f, unlocked: isUnlocked(S, f.id) }));
  const locked = [...apps, ...features].filter((x) => !x.unlocked).sort((a, b) => a.level - b.level);
  let nextUnlock = null;
  if (locked.length) {
    const t = locked[0]; let need = lv.need - lv.into; for (let l = S.level + 1; l < t.level; l++) need += xpToNext(l);
    nextUnlock = { id: t.id, name: t.name, level: t.level, blurb: t.blurb, xpLeft: need };
  }
  const story = CHAPTERS.map((ch) => {
    const cs = S.story[ch.id] || { active: false, done: false, claimed: {}, idx: 0 };
    return {
      id: ch.id, name: ch.name, intro: ch.intro, real: !!ch.real, sequential: !!ch.sequential, active: cs.active, done: cs.done, reward: ch.reward,
      steps: ch.steps.map((st, i) => ({ id: st.id, text: st.text, goal: st.goal, progress: cs.claimed[st.id] ? st.goal : (cs.active ? stepProgress(S, cs, st) : 0), done: !!cs.claimed[st.id], reward: st.reward, go: st.go, boss: !!st.boss, current: cs.active && (ch.sequential ? i === cs.idx : !cs.claimed[st.id]), hidden: ch.sequential && cs.active && i > cs.idx })),
    };
  });
  // Chinese drafts are counted in 字 on the page, so word quests are shown in 字 too (the game counts two 字 as one word).
  const zhWords = (def) => S.profile.lang === 'zh' && def.metric === 'words';
  const q = (pool) => (x) => { const def = pool.find((d) => d.id === x.id); if (!def) return null; const k = zhWords(def) ? 2 : 1; const prog = x.done ? def.goal : questProgress(S, def, x);
    return { id: x.id, text: questText(S, def), goal: def.goal * k, progress: prog * k, done: x.done, reward: def.reward, go: def.go }; };
  const daily = S.daily ? { day: S.daily.day, chest: S.daily.chest, quests: S.daily.quests.map(q(DAILY_POOL)).filter(Boolean), encore: S.daily.encore ? { n: S.daily.encore.n, chest: S.daily.encore.chest, reward: ENCORE_CHEST, steps: ENCORE_STEPS, quests: S.daily.encore.quests.map(q(ENCORE_POOL)).filter(Boolean) } : null } : null;
  const loot = { chests: S.chests.map((c) => ({ id: c.id, name: c.name })), packs: isUnlocked(S, 'cards') ? S.packs : 0, rarePacks: isUnlocked(S, 'cards') ? S.rarePacks : 0,
    // the pity counters were always there; now the player can see them
    odds: (() => { const t = Object.values(RARITY).reduce((a, r) => a + r.w, 0); return Object.fromEntries(Object.entries(RARITY).map(([k, r]) => [k, Math.round((r.w / t) * 1000) / 10])); })(),
    market: isUnlocked(S, 'shop') ? (() => { const mk = market(S, ctx); return mk.offers.map((o) => { const c = CARD_BY_ID[o.id]; const p = c ? setProgress(S, c.type) : null; return { id: o.id, price: o.price, bought: mk.bought.includes(o.id) || !!S.cards[o.id], type: c?.type, set: p ? { have: p.have, total: p.total, stage: p.stage } : null }; }); })() : [],
    rareOdds: (() => { const ks = ['rare', 'epic', 'legendary']; const t = ks.reduce((a, k) => a + RARE_SLOT_W[k], 0); return Object.fromEntries(ks.map((k) => [k, Math.round((RARE_SLOT_W[k] / t) * 1000) / 10])); })(),
    epicIn: Math.max(1, 6 - (S.pity?.epic || 0)), legendaryIn: Math.max(1, 18 - (S.pity?.legendary || 0)) };
  const weekly = S.weekly ? S.weekly.quests.map(q(WEEKLY_POOL)).filter(Boolean) : [];
  const heat = 1 + Math.min(10, Math.max(0, (S.bountyHeat?.n || 0))) * 0.1;
  const bounties = S.bounties.map(q(BOUNTY_POOL)).filter(Boolean).map((b) => ({ ...b, reward: { xp: Math.round(b.reward.xp * heat), coins: Math.round(b.reward.coins * heat) } }));
  const achievements = ACHIEVEMENTS.map((a) => ({ id: a.id, name: a.secret && !S.achievements[a.id] ? '???' : a.name, blurb: a.secret && !S.achievements[a.id] ? 'Secret trophy' : a.blurb, goal: a.goal, progress: Math.min(a.goal, S.counters[a.metric] || 0), done: !!S.achievements[a.id], coins: a.coins, group: a.group || a.id, secret: !!a.secret }));
  const skills = Object.values(SKILLS).map((s) => { const xp = S.skills[s.id] || 0; const l = skillLevel(xp); return { ...s, xp, level: l, into: xp - SKILL_XP[l - 1], need: (SKILL_XP[l] ?? SKILL_XP[SKILL_XP.length - 1] + 1000) - SKILL_XP[l - 1] }; });
  const alive = S.flow.chain && ctx.now - S.flow.last <= FLOW_WINDOW_MS;
  const flow = { chain: alive ? S.flow.chain : 0, mult: Math.round(flowMult(S, ctx.now) * 10) / 10, msLeft: alive ? FLOW_WINDOW_MS - (ctx.now - S.flow.last) : 0, window: FLOW_WINDOW_MS };
  const fame = S.fame || { total: 0, gain: 0 };
  const sess = S.sessions[S.sessions.length - 1];
  const unread = S.inbox.filter((m) => m.gift && !m.claimed).length;
  for (const a of apps) if (a.id === 'series') a.unlocked = isUnlocked(S, 'series');
  // Channel audit: the same craft check the Studio uses, run over real posts (yours and your rivals'),
  // so a grade can sit next to the number the platform actually reported.
  const audit = {};
  const auditOne = (c, platform) => {
    const text = clip(String(c?.title || c?.text || '').replace(/\s+/g, ' ').trim(), 300); if (!c?.url || text.length < 4) return;
    const key = `${platform}|${text}`; let hit = AUDIT_CACHE.get(key);
    if (!hit) { const actx = { platform, kind: PLATFORMS[platform]?.kinds[0] }; const r = scoreHook(text, actx); let why = null; try { why = SC.explainLow ? SC.explainLow(text, actx)?.line || null : null; } catch { why = null; } hit = { g: r.grade, s: r.score, t: r.type, why }; if (AUDIT_CACHE.size > 3000) AUDIT_CACHE.clear(); AUDIT_CACHE.set(key, hit); }
    audit[c.url] = hit;
  };
  for (const [pid, L] of Object.entries(S.platforms || {})) for (const c of (L.catalog || []).slice(0, 15)) auditOne(c, L.platform || pid);
  for (const r of S.rivals || []) for (const c of (r.recent || []).slice(0, 8)) auditOne(c, r.platform);
  const hlDay = dayKey(ctx.now, S.profile.tz); const hl = S.headliner && S.headliner.day === hlDay ? S.headliner : { tries: 0, won: false };
  const headliner = { open: isUnlocked(S, 'sprint') && headlinerOpen(S, ctx), won: !!hl.won, tries: hl.tries || 0, left: HEADLINER.maxTries - (hl.tries || 0), retry: hl.free ? 0 : HEADLINER.retry, free: !!hl.free, reward: HEADLINER.reward, limitMs: HEADLINER.limitMs, need: HEADLINER.need, wins: (S.marquee || []).length,
    // after the first take the locks and the prompt are known, so a retake is never a blind purchase
    locks: (hl.tries || 0) >= 1 && Array.isArray(hl.locks) ? hl.locks.filter((k) => HL_LOCKS[k]).map((k) => HL_LOCKS[k].text) : null, prompt: (hl.tries || 0) >= 1 && hl.prompt ? { title: hl.prompt.title, type: hl.prompt.type } : null };
  const badges = { quests: S.chests.length, cards: (isUnlocked(S, 'cards') ? S.packs + S.rarePacks : 0), inbox: unread, studio: S.pieces.filter((p) => p.status === 'wip').length };
  return {
    level: { level: S.level, into: lv.into, need: lv.need, title: S.title || titleFor(S.level), rank: titleFor(S.level) },
    apps, features, nextUnlock, story, daily, weekly, bounties, headliner, bountyHeat: Math.round(heat * 10) / 10, achievements, skills, flow,
    fame: { ...fame, tier: fameTier(fame.total) }, badges, loot, audit, production: PRODUCTION, streakLadder: STREAK_LADDER, objective: objective(S, { now: ctx.now, loot, story, daily, bounties, headliner, today: dayKey(ctx.now, S.profile.tz) }),
    session: sess ? { start: sess.start, xp: S.xp - sess.xpStart, actions: sess.actions, open: !sess.end, minutes: Math.floor((ctx.now - sess.start) / 60000) } : null,
    trophies: { done: achievements.filter((a) => a.done).length, total: achievements.length },
    cardsTotal: ALL_CARDS.length, today: dayKey(ctx.now, S.profile.tz),
  };
}

function objective(S, V) {
  if (!S.profile.onboarded) return { text: 'Create your creator', go: 'onboard', cta: 'Start' };
  const wip = S.pieces.find((p) => p.status === 'wip');
  // A date the player picked themselves outranks everything else on the day itself.
  const dueToday = S.pieces.find((p) => p.status !== 'shipped' && p.plan?.day && p.plan.day === V.today);
  if (dueToday) return { text: `Posting day: “${clip(dueToday.topic, 44)}”`, sub: 'You picked today. Make it, post it, paste the link.', go: 'studio', pieceId: dueToday.id, cta: 'Open it' };
  const stageOf = (p) => (!p.hooks.length ? 'write the hook' : !p.draftDone ? 'draft it' : !p.packageDone ? 'package it' : !p.preflight ? 'run pre-flight' : 'ship or bank it');
  for (const ch of V.story) {
    if (!ch.active) continue;
    const st = ch.steps.find((x) => x.current && !x.done); if (!st) continue;
    if (ch.real && !ch.sequential) continue; // real-world chapters never block the session
    if (S.settings?.focus && ['cards', 'shop', 'quests'].includes(st.go)) continue; // Focus mode: Next up is the work, never the loot
    const o = { text: st.text, sub: `${ch.name} · +${st.reward.xp} XP${st.goal > 1 ? ` · ${st.progress}/${st.goal}` : ''}`, go: st.go, cta: 'Go' };
    if (st.go === 'studio' && wip) { o.pieceId = wip.id; o.hint = `Next: ${stageOf(wip)}`; }
    return o;
  }
  const late = S.pieces.filter((p) => p.status !== 'shipped' && p.plan?.day && p.plan.day < V.today).sort((x, y) => (x.plan.day < y.plan.day ? -1 : 1))[0];
  if (late) return { text: `Posting day passed: “${clip(late.topic, 40)}”`, sub: `You said ${late.plan.day}. Ship it or move the date.`, go: 'studio', pieceId: late.id, cta: 'Open it' };
  // A chase that is still warm outranks chores: a rank missed by a few points minutes ago, a ladder rung one call away,
  // a set one card short with the card on the counter.
  const chase = (() => {
    const sp = S.sprint || {}; const now = V.now || 0;
    if (isUnlocked(S, 'sprint') && sp.last && sp.last.mode !== 'headliner' && now - (sp.last.ts || 0) < 20 * 60000 && !(sp.run && !sp.run.done)) {
      const n = sp.last.mode === 'gauntlet' ? SPRINT.gauntlet.rounds : SPRINT.rounds;
      const up = [...SPRINT.ranks].reverse().map(([g, v]) => [g, Math.ceil((v * n) / SPRINT.rounds)]).find(([, v]) => v > sp.last.total);
      if (up && up[1] - sp.last.total <= 30) return { text: `${up[1] - sp.last.total} points from rank ${up[0]} in Sprint`, sub: `Your last run scored ${sp.last.total}. Run it back while the prompts are warm.`, go: 'sprint', cta: 'Run it back' };
    }
    const lf = sp.lastFight;
    if (isUnlocked(S, 'fight') && lf && !lf.won && lf.l - lf.w === 1 && now - (lf.ts || 0) < 20 * 60000 && !(sp.run && !sp.run.done)) return { text: `One round from beating ${clip(lf.name, 30)}`, sub: `You lost the Title Fight ${lf.w}–${lf.l}. The same card is waiting, and so is the ${(FIGHT.purse[lf.cls] || FIGHT.purse.middle).coins}¢ purse.`, go: 'sprint', cta: 'Rematch' };
    const lad = S.gut?.ladder && S.gut.ladder.day === V.today ? S.gut.ladder : null; const rung = lad ? GUT_LADDER[lad.paid] : null;
    if (isUnlocked(S, 'gut') && rung && lad.ok > 0 && rung.at - lad.ok <= 2) return { text: `${rung.at - lad.ok} right call${rung.at - lad.ok === 1 ? '' : 's'} from the next rung in Gut Check`, sub: `Tonight's ladder pays ${rung.loot.rare ? 'a rare pack' : rung.loot.packs ? 'a pack' : `${rung.loot.coins}¢`} at ${rung.at} right.`, go: 'gut', cta: 'Call it' };
    const m = (V.loot?.market || []).find((o) => !o.bought && o.set && o.price <= S.coins && (o.set.stage < 1 ? Math.min(3, o.set.total) - o.set.have : o.set.total - o.set.have) === 1);
    if (m) return { text: `One card from a ${m.set.stage < 1 ? 'trio' : 'full set'}: it is on the card counter today`, sub: `${m.price}¢ in the Shop, and you have ${S.coins}¢.`, go: 'shop', cta: 'Open the Shop' };
    return null;
  })();
  if (chase && !(wip && wip.hooks.length && !wip.draftDone && wip.body)) return chase;
  if (wip) return { text: `Continue “${clip(wip.topic, 48)}”`, sub: `Next: ${stageOf(wip)}`, go: 'studio', pieceId: wip.id, cta: 'Continue' };
  const d = V.daily?.quests.find((x) => !x.done); if (d) return { text: d.text, sub: `Daily quest · +${d.reward.xp} XP · ${d.progress}/${d.goal}`, go: d.go, cta: 'Go' };
  if (V.headliner?.open && !V.headliner.won && V.headliner.tries === 0) return { text: 'Tonight\'s Headliner: one prompt, one take, five locks', sub: `Boss round · +${V.headliner.reward.xp} XP · +${V.headliner.reward.coins}¢ · rare pack · your line on the Marquee`, go: 'sprint', cta: 'Step on stage' };
  const en = V.daily?.encore?.quests.find((x) => !x.done); if (en) return { text: en.text, sub: `Encore · +${en.reward.xp} XP · ${en.progress}/${en.goal}`, go: en.go, cta: 'Go' };
  const b = V.bounties[0]; if (b) return { text: b.text, sub: `Bounty · +${b.reward.xp} XP`, go: b.go, cta: 'Go' };
  return { text: 'Start a new piece', sub: 'The page is blank. Fix that.', go: 'studio', cta: 'New piece' };
}
