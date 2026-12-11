// Engine + scoring unit tests: pure functions, no network.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newPlayer, act, view, isUnlocked, flowMult, sprintRank, SPRINT, SESSION_RESUME_MS, ACTIONS } from '../server/engine/index.js';
import { scoreHook, scoreDraft, classifyHook, hookTypeMatches, HOOK_TYPE_GUIDE, HOOK_TYPES, grade } from '../server/engine/scoring.js';
import { xpToNext, levelFromXp, CHAPTERS, APPS, ACHIEVEMENTS, DAILY_POOL, BOUNTY_POOL, WEEKLY_POOL } from '../server/content/game.js';

let seed = 7;
const rng = () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; };
function game() {
  const clock = { now: Date.UTC(2026, 0, 5, 15, 0, 0) };
  const S = newPlayer({ id: 'test', now: clock.now });
  const run = (action, dt = 20000) => { clock.now += dt; return act(S, action, { now: clock.now, rng }); };
  return { S, run, clock };
}
const ONBOARD = { type: 'onboard', name: 'Test Creator', niche: 'food', nicheLabel: 'sourdough', archetype: 'educator', platforms: ['x', 'youtube'], lang: 'en' };
const GOOD = "I baked 30 loaves in 30 days. Here's what nobody tells you about starter.";
const BODY = `${GOOD}\n\nPoke the dough. If the dent springs back slowly, bake now. If it stays, you waited too long. Last week I lost two loaves to this.\n\nWhat's your tell?`;
function finishPiece(g, topic = 'sourdough collapse', hook = GOOD) {
  const id = g.run({ type: 'piece.new', platform: 'x', kind: 'post', topic }).result.pieceId;
  g.run({ type: 'piece.hook', id, text: hook });
  g.run({ type: 'piece.draft', id, body: BODY.replace(GOOD, hook) });
  g.run({ type: 'piece.package', id, pkg: { visual: 'image', when: 'morning' } });
  g.run({ type: 'piece.preflight', id, checks: [true, true, true] });
  return id;
}

test('level curve is monotonic and matches cumulative thresholds', () => {
  let cum = 0;
  for (let n = 1; n < 30; n++) { assert.ok(xpToNext(n + 1) > xpToNext(n)); cum += xpToNext(n); assert.equal(levelFromXp(cum).level, n + 1); assert.equal(levelFromXp(cum - 1).level, n); }
  assert.equal(levelFromXp(0).level, 1);
});

test('hook scoring separates strong, weak and junk lines', () => {
  const strong = scoreHook(GOOD, { platform: 'x', kind: 'post' });
  const weak = scoreHook('Some thoughts on productivity', { platform: 'x', kind: 'post' });
  const junk = scoreHook('asdf qwer zxcv hjkl uiop', { platform: 'x', kind: 'post' });
  assert.ok(strong.score > weak.score + 15, `${strong.score} vs ${weak.score}`);
  assert.ok(weak.score > junk.score);
  assert.ok(['A', 'S', 'B'].includes(strong.grade));
  assert.equal(junk.grade, 'D');
  assert.equal(scoreHook('', {}).score, 0);
  assert.equal(grade(91), 'S'); assert.equal(grade(80), 'A'); assert.equal(grade(68), 'B'); assert.equal(grade(55), 'C'); assert.equal(grade(54), 'D');
});

test('every hook-type guide example is recognised as its own type', () => {
  for (const [type, g] of Object.entries(HOOK_TYPE_GUIDE)) { assert.ok(HOOK_TYPES[type], type); assert.ok(hookTypeMatches(g.example, type), `${type}: ${g.example}`); }
  assert.equal(classifyHook('Stop buying expensive flour'), 'warning');
  assert.equal(classifyHook('别再用洗脸巾了，真的是智商税'), 'warning');
  assert.ok(!hookTypeMatches('A calm sentence about bread.', 'warning'));
});

test('draft scoring: too short is incomplete, a real draft completes', () => {
  assert.equal(scoreDraft('too short', { platform: 'x', kind: 'post', hook: GOOD }).complete, false);
  assert.equal(scoreDraft(BODY, { platform: 'x', kind: 'post', hook: GOOD }).complete, true);
});

test('onboarding gates actions and hands out a starter deck', () => {
  const g = game(); g.run({ type: 'session.start' });
  assert.throws(() => g.run({ type: 'piece.new', platform: 'x', kind: 'post', topic: 'x' }), /Create your creator/);
  assert.throws(() => g.run({ ...ONBOARD, platforms: [] }), /at least one platform/);
  g.run(ONBOARD);
  assert.ok(Object.keys(g.S.cards).length >= 5);
  const v = view(g.S, { now: g.clock.now, rng });
  assert.equal(v.objective.go, 'studio');
  assert.equal(v.story.find((c) => c.id === 'c1').active, true);
});

test('the full studio loop: hook → draft → package → pre-flight → bank', () => {
  const g = game(); g.run({ type: 'session.start' }); g.run(ONBOARD);
  const id = g.run({ type: 'piece.new', platform: 'x', kind: 'post', topic: 'why sourdough collapses' }).result.pieceId;
  assert.throws(() => g.run({ type: 'piece.draft', id, body: BODY }), /hook first/i);
  const h = g.run({ type: 'piece.hook', id, text: GOOD });
  assert.ok(h.events.some((e) => e.type === 'xp'));
  assert.ok(h.events.some((e) => e.type === 'quest' && e.kind === 'story'));
  g.run({ type: 'piece.draft', id, body: BODY });
  g.run({ type: 'piece.package', id, pkg: { visual: 'image', when: 'morning' } });
  g.run({ type: 'piece.preflight', id, checks: [true, true, true] });
  const b = g.run({ type: 'piece.bank', id });
  const p = g.S.pieces.find((x) => x.id === id);
  assert.equal(p.status, 'banked'); assert.ok(p.craft.score > 50);
  assert.equal(g.S.counters.pieces_done, 1);
  assert.ok(b.events.some((e) => e.type === 'finished'));
  assert.ok(g.S.level >= 3, `level ${g.S.level}`);
  assert.equal(g.S.streak.current, 1);
});

test('shipping: verified posts must be fresh, unique, and pay more than banking', () => {
  const g = game(); g.run({ type: 'session.start' }); g.run(ONBOARD);
  const id = finishPiece(g);
  const old = { ok: true, publishedAt: new Date(g.clock.now - 3 * 3600000).toISOString(), author: { handle: '@me' }, stats: {} };
  assert.throws(() => g.run({ type: 'piece.ship', id, url: 'https://x.com/me/status/1', post: old }), /before you started/);
  const fresh = { ok: true, publishedAt: new Date(g.clock.now + 60000).toISOString(), author: { handle: '@me' }, stats: { likes: 3 } };
  const xp0 = g.S.xp;
  const out = g.run({ type: 'piece.ship', id, url: 'https://x.com/me/status/2', post: fresh }, 120000);
  const p = g.S.pieces.find((x) => x.id === id);
  assert.equal(p.status, 'shipped'); assert.equal(p.verified, true);
  assert.ok(g.S.xp - xp0 >= 150, `ship paid ${g.S.xp - xp0}`);
  assert.ok(out.events.some((e) => e.type === 'finished' && e.mode === 'shipped' && e.verified));
  assert.equal(g.S.counters.shipped, 1);
  const id2 = finishPiece(g, 'second piece', "Stop feeding your starter every day. It's costing you $200 a year.");
  assert.throws(() => g.run({ type: 'piece.ship', id: id2, url: 'https://x.com/me/status/2', post: { ...fresh, publishedAt: new Date(g.clock.now).toISOString() } }), /already/i);
  // honor mode (platform can't be read): ships, but unverified
  g.run({ type: 'piece.ship', id: id2, url: 'https://x.com/me/status/3', post: null });
  assert.equal(g.S.pieces.find((x) => x.id === id2).verified, false);
});

test('sessions: a reload resumes the same sitting, a long gap starts a new one', () => {
  const g = game(); g.run({ type: 'session.start' }); g.run(ONBOARD);
  g.run({ type: 'idea.add', text: 'an idea about bread' }, 60000);
  g.run({ type: 'session.start' }, 30000);
  assert.equal(g.S.sessions.length, 1);
  g.run({ type: 'session.start' }, SESSION_RESUME_MS + 1000);
  assert.equal(g.S.sessions.length, 2);
  assert.equal(g.S.sessions[0].reason, 'left without logging off');
  assert.ok(g.S.sessions[0].activeMin >= 1);
  const out = g.run({ type: 'session.end', reason: 'done for today' }, 120000);
  assert.ok(out.events.some((e) => e.type === 'sessionEnd'));
  assert.equal(g.S.sessions[1].reason, 'done for today');
});

test('flow chain multiplies XP and expires', () => {
  const g = game(); g.run({ type: 'session.start' }); g.run(ONBOARD);
  const id = g.run({ type: 'piece.new', platform: 'x', kind: 'post', topic: 'flow' }).result.pieceId;
  for (let i = 0; i < 6; i++) g.run({ type: 'piece.hook', id, text: `${GOOD} v${i}` }, 15000);
  assert.ok(flowMult(g.S, g.clock.now) > 1.2);
  assert.equal(flowMult(g.S, g.clock.now + 10 * 60000), 1);
});

test('gut check streak pays out and resets', () => {
  const g = game(); g.run({ type: 'session.start' }); g.run(ONBOARD); g.S.level = 2;
  for (let i = 0; i < 5; i++) g.run({ type: 'gut.result', correct: true, source: 'youtube', pairId: 'p' + i });
  assert.equal(g.S.gut.streak, 5); assert.equal(g.S.counters.gut_streak_best, 5);
  g.run({ type: 'gut.result', correct: false, source: 'youtube', pairId: 'px' });
  assert.equal(g.S.gut.streak, 0); assert.equal(g.S.counters.gut_played, 6);
});

test('hook sprint: five scored rounds, type and speed bonuses, personal best, keep to idea bank', () => {
  const g = game(); g.run({ type: 'session.start' }); g.run(ONBOARD);
  const rounds = ['warning', 'question', 'number_list', 'story', 'result_first'].map((type, i) => ({ title: `Real trending thing number ${i}`, source: 'YouTube', url: 'https://example.com/' + i, type }));
  assert.throws(() => g.run({ type: 'sprint.start', rounds }), /locked/);
  g.S.level = 3;
  assert.throws(() => g.run({ type: 'sprint.start', rounds: rounds.slice(0, 2) }), /enough real prompts/);
  g.run({ type: 'sprint.start', rounds, timed: true });
  const lines = ["Stop feeding your starter every day. It's costing you $200 a year.", 'Why does every sourdough recipe lie about proofing time?', '5 mistakes that ruined my first 20 loaves (number 3 cost me a Dutch oven)', 'I quit kneading for 30 days and my bread got better.', 'From brick to bakery loaf in 14 days: the one change I made.'];
  assert.throws(() => g.run({ type: 'sprint.next' }), /Submit this round/);
  let total = 0;
  lines.forEach((text, i) => {
    const out = g.run({ type: 'sprint.submit', text }, 20000);
    const r = out.result.round; total += r.pts;
    assert.equal(r.typeHit, true, `round ${i} should land ${r.type} (read as ${r.got})`);
    assert.ok(r.speed >= 6 && r.speed <= 10, `speed ${r.speed}`);
    assert.equal(r.pts, r.craft + 10 + r.speed);
    if (i < 4) { assert.throws(() => g.run({ type: 'sprint.submit', text: 'again' }, 1000), /already scored/); g.run({ type: 'sprint.next' }, 3000); }
    else { assert.equal(out.result.done, true); assert.ok(out.events.some((e) => e.type === 'sprintDone' && e.total === total)); }
  });
  assert.equal(g.S.sprint.best, total); assert.equal(g.S.sprint.runs, 1); assert.equal(g.S.counters.sprints, 1);
  assert.equal(g.S.sprint.last.rank, sprintRank(total));
  assert.equal(g.S.counters.sprint_perfect_type, 1);
  const ideas = g.S.ideas.length; g.run({ type: 'sprint.keep', i: 0 });
  assert.equal(g.S.ideas.length, ideas + 1); assert.equal(g.S.ideas[0].source, 'sprint');
  assert.throws(() => g.run({ type: 'sprint.keep', i: 0 }), /Already/);
  // second run: a repeated line scores nothing, a blank scores nothing, a late line is halved
  g.run({ type: 'sprint.start', rounds, timed: true });
  assert.equal(g.run({ type: 'sprint.submit', text: lines[0] }, 5000).result.round.pts, 0);
  g.run({ type: 'sprint.next' });
  assert.equal(g.run({ type: 'sprint.submit', text: '' }, 5000).result.round.pts, 0);
  g.run({ type: 'sprint.next' });
  const late = g.run({ type: 'sprint.submit', text: '7 tools every new baker buys and only 2 they actually need' }, SPRINT.limitMs + SPRINT.graceMs + 5000).result.round;
  assert.equal(late.late, true); assert.equal(late.speed, 0);
  assert.equal(sprintRank(600), 'SS'); assert.equal(sprintRank(520), 'S+'); assert.equal(sprintRank(480), 'S'); assert.equal(sprintRank(0), 'D');
});

test('content is internally consistent', () => {
  const ids = new Set();
  for (const ch of CHAPTERS) { for (const st of ch.steps) { assert.ok(!ids.has(st.id), `dup step ${st.id}`); ids.add(st.id); assert.ok(st.goal > 0); } if (ch.after) assert.ok(CHAPTERS.some((c) => c.id === ch.after)); }
  const appIds = new Set(APPS.map((a) => a.id));
  for (const q of [...DAILY_POOL, ...BOUNTY_POOL, ...WEEKLY_POOL]) { assert.ok(q.metric && q.goal > 0, q.id); if (q.go) assert.ok(appIds.has(q.go) || q.go === 'vault', `${q.id} → ${q.go}`); }
  assert.equal(new Set(ACHIEVEMENTS.map((a) => a.id)).size, ACHIEVEMENTS.length);
  for (const t of ['session.start', 'piece.hook', 'piece.ship', 'sprint.start', 'sprint.submit', 'gut.result']) assert.ok(ACTIONS.includes(t), t);
  assert.ok(isUnlocked(newPlayer({ id: 'x', now: 0 }), 'studio'));
});
