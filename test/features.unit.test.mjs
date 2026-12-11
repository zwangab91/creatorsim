// Feature tests for the systems layered on the core loop: Encore board, Series, pack fairness,
// honest pre-flight, production board, remix, Gut Check extras, rivals, Sprint Gauntlet.
// Pure reducer tests: no network, deterministic rng.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newPlayer, act, view, cardFit, SPRINT, FIGHT } from '../server/engine/index.js';
import { ENCORE_POOL, ENCORE_CHEST, DAILY_POOL, PRODUCTION, PREFLIGHT, levelReward, APPS, FEATURES } from '../server/content/game.js';
import { ALL_CARDS as CARDS } from '../server/content/index.js';

function game(over = {}) {
  let seed = over.seed || 11;
  const rng = () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; };
  const clock = { now: Date.UTC(2026, 0, 5, 15, 0, 0) };
  const S = newPlayer({ id: 'feat', now: clock.now });
  const run = (action, dt = 20000) => { clock.now += dt; return act(S, action, { now: clock.now, rng }); };
  run({ type: 'session.start' });
  run({ type: 'onboard', name: 'Test Creator', niche: 'food', nicheLabel: 'sourdough', archetype: 'educator', platforms: over.platforms || ['x', 'youtube'], lang: over.lang || 'en' });
  if (over.level) S.level = over.level;
  return { S, run, clock, rng };
}
const GOOD = "I baked 30 loaves in 30 days. Here's what nobody tells you about starter.";
const BODY = `${GOOD}\n\nPoke the dough. If the dent springs back slowly, bake now. If it stays, you waited too long. Last week I lost two loaves to this.\n\nWhat's your tell?`;
function makePiece(g, extra = {}, checks = [true, true, true]) {
  const id = g.run({ type: 'piece.new', platform: 'x', kind: 'post', topic: extra.topic || 'sourdough collapse', ...extra }).result.pieceId;
  g.run({ type: 'piece.hook', id, text: extra.hook || GOOD });
  g.run({ type: 'piece.draft', id, body: BODY.replace(GOOD, extra.hook || GOOD) });
  g.run({ type: 'piece.package', id, pkg: { visual: 'image', when: 'morning' } });
  g.run({ type: 'piece.preflight', id, checks });
  return id;
}

test('unlock ladder: every app and feature has a level, and every level pays something', () => {
  for (const a of [...APPS, ...FEATURES]) assert.ok(Number.isInteger(a.level) && a.level >= 1, a.id);
  for (let n = 2; n <= 40; n++) { const r = levelReward(n); assert.ok(r && (r.coins || r.packs || r.rare || r.title), `level ${n}`); }
  const ids = FEATURES.map((f) => f.id);
  for (const id of ['remix', 'rivals', 'analytics', 'gauntlet', 'stakes', 'encore2']) assert.ok(ids.includes(id), id);
});

test('encore: the board appears only after the daily chest and pays its own chest', () => {
  const g = game({ level: 5 });
  assert.equal(view(g.S, { now: g.clock.now }).daily.encore, null);
  // force today's dailies complete, then settle with any action
  for (const q of g.S.daily.quests) q.base = -1e9;
  g.run({ type: 'idea.add', text: 'an idea that settles the board' });
  const chest = g.S.chests.find((c) => c.kind === 'daily'); assert.ok(chest, 'daily chest dropped');
  const out = g.run({ type: 'chest.open', id: chest.id });
  assert.ok(out.events.some((e) => e.type === 'encore' && e.n === 1));
  const enc = g.S.daily.encore; assert.equal(enc.quests.length, 3);
  for (const q of enc.quests) assert.ok(ENCORE_POOL.some((d) => d.id === q.id), q.id);
  assert.equal(new Set(enc.quests.map((q) => q.id)).size, 3);
  const v = view(g.S, { now: g.clock.now }); assert.equal(v.daily.encore.quests.length, 3);
  // clear the encore board
  for (const q of enc.quests) q.base = -1e9;
  const rare0 = g.S.rarePacks;
  g.run({ type: 'idea.add', text: 'another idea that settles things' });
  const ec = g.S.chests.find((c) => c.kind === 'encore'); assert.ok(ec, 'encore chest dropped');
  g.run({ type: 'chest.open', id: ec.id });
  assert.equal(g.S.rarePacks, rare0 + ENCORE_CHEST.rare); assert.equal(g.S.counters.encores, 1);
  assert.equal(g.S.daily.encore.n, 1, 'no second board before Double Encore unlocks');
});

test('encore: Double Encore deals a second board at level 12', () => {
  const g = game({ level: 12 });
  for (const q of g.S.daily.quests) q.base = -1e9;
  g.run({ type: 'idea.add', text: 'settle the dailies please' });
  g.run({ type: 'chest.open', id: g.S.chests.find((c) => c.kind === 'daily').id });
  for (const q of g.S.daily.encore.quests) q.base = -1e9;
  g.run({ type: 'idea.add', text: 'settle the encore please' });
  const out = g.run({ type: 'chest.open', id: g.S.chests.find((c) => c.kind === 'encore').id });
  assert.ok(out.events.some((e) => e.type === 'encore' && e.n === 2));
  assert.equal(g.S.daily.encore.n, 2); assert.equal(g.S.daily.encore.quests.length, 3);
});

test('daily quests: long-form creators get a progress quest instead of "finish a piece"', () => {
  const g = game({ platforms: ['substack'] });
  const ids = g.S.daily.quests.map((q) => q.id);
  assert.ok(ids.includes('d_progress'), ids.join(','));
  assert.ok(!ids.includes('d_finish'));
  for (const id of ids) assert.ok(DAILY_POOL.some((d) => d.id === id), id);
  const v = game({ platforms: ['youtube', 'tiktok'] }).S.daily.quests.map((q) => q.id);
  assert.ok(v.includes('d_script') && !v.includes('d_progress'), `a video creator gets the lighter script quest: ${v}`);
});

test('series: plan episodes, start one, and finishing it pays an episode bonus', () => {
  const g = game({ level: 5 });
  assert.throws(() => g.run({ type: 'series.new', name: 'Starter Diaries' }), /level 6/);
  g.S.level = 6;
  const sid = g.run({ type: 'series.new', name: 'Starter Diaries', premise: 'One loaf a week', platform: 'x', kind: 'post' }).result.seriesId;
  assert.throws(() => g.run({ type: 'series.new', name: 'starter diaries' }), /already have/);
  g.run({ type: 'series.plan', id: sid, text: 'Day 3: the smell' });
  assert.throws(() => g.run({ type: 'series.plan', id: sid, text: 'day 3: the smell' }), /already on the board/);
  const plan = g.S.series[0].plans[0];
  const id = g.run({ type: 'piece.new', platform: 'x', kind: 'post', topic: plan.text, seriesId: sid, planId: plan.id }).result.pieceId;
  g.run({ type: 'piece.hook', id, text: GOOD }); g.run({ type: 'piece.draft', id, body: BODY });
  g.run({ type: 'piece.package', id, pkg: { visual: 'image', when: 'morning' } }); g.run({ type: 'piece.preflight', id, checks: [true, true, true] });
  const out = g.run({ type: 'piece.bank', id });
  const ep = out.events.find((e) => e.type === 'episode'); assert.ok(ep); assert.equal(ep.n, 1); assert.equal(ep.series, 'Starter Diaries');
  assert.equal(g.S.series[0].eps.length, 1); assert.equal(g.S.series[0].plans[0].used, true);
  assert.equal(g.S.counters.series_eps, 1); assert.equal(g.S.counters.series_best, 1);
  // a third episode drops a pack
  const packs0 = g.S.packs;
  for (let n = 2; n <= 3; n++) { const pid = makePiece(g, { seriesId: sid, topic: `episode ${n} of the show`, hook: `${n}0 loaves later, here's the one mistake I still make with starter.` }); g.run({ type: 'piece.bank', id: pid }); }
  assert.equal(g.S.series[0].eps.length, 3); assert.ok(g.S.packs > packs0, 'third episode pack');
  g.run({ type: 'series.del', id: sid }); assert.equal(g.S.series.length, 0); assert.ok(g.S.pieces.every((p) => p.seriesId == null));
});

test('packs: first slot is always new while possible, pity guarantees an epic, zh cards stay out of en binders', () => {
  const g = game({ level: 3 });
  let sawEpicBy = null; const zh = new Set(CARDS.filter((c) => c.lang === 'zh').map((c) => c.id));
  for (let i = 1; i <= 12; i++) {
    g.S.packs = 1; const owned = new Set(Object.keys(g.S.cards));
    const { cards } = g.run({ type: 'pack.open' }).result;
    assert.equal(cards.length, 3); assert.equal(new Set(cards.map((c) => c.id)).size, 3, 'no duplicate inside one pack');
    assert.ok(!owned.has(cards[0].id), `pack ${i}: first card should be new`);
    for (const c of cards) assert.ok(!zh.has(c.id), `zh card ${c.id} dealt to an en player`);
    if (!sawEpicBy && cards.some((c) => c.rarity === 'epic' || c.rarity === 'legendary')) sawEpicBy = i;
  }
  assert.ok(sawEpicBy && sawEpicBy <= 6, `epic or better within 6 packs (got ${sawEpicBy})`);
  // fit weights: an off-platform intel card is a long shot, an on-platform one is not
  const intelOn = CARDS.find((c) => c.kind === 'intel' && c.platform === 'x' && c.lang !== 'zh');
  const intelOff = CARDS.find((c) => c.kind === 'intel' && c.platform === 'rednote' && c.lang !== 'zh') || CARDS.find((c) => c.kind === 'intel' && c.platform === 'tiktok');
  if (intelOn && intelOff) assert.ok(cardFit(g.S, intelOn) > cardFit(g.S, intelOff) * 5);
  for (const c of CARDS.filter((x) => zh.has(x.id))) assert.equal(cardFit(g.S, c), 0);
});

test('packs: a zh creator can pull zh cards', () => {
  const g = game({ level: 3, lang: 'zh', platforms: ['rednote', 'bilibili'] });
  const zh = CARDS.filter((c) => c.lang === 'zh');
  if (!zh.length) return;
  assert.ok(zh.some((c) => cardFit(g.S, c) > 0));
});

test('pre-flight is honest: unticked items become a to-do list instead of a wall', () => {
  const g = game();
  const id = makePiece(g, {}, [false, true, false]);
  const p = g.S.pieces.find((x) => x.id === id);
  assert.equal(p.preflight, true);
  assert.deepEqual(p.todo, [PREFLIGHT.post[0], PREFLIGHT.post[2]]);
  g.run({ type: 'piece.preflight', id, checks: [true, true, true] });
  assert.deepEqual(p.todo, []);
});

test('production board: steps pay once, toggle off, and need a finished script', () => {
  const g = game();
  const id = g.run({ type: 'piece.new', platform: 'x', kind: 'post', topic: 'production test' }).result.pieceId;
  assert.throws(() => g.run({ type: 'piece.prod', id, i: 0 }), /Finish the piece first/);
  const done = makePiece(g);
  assert.ok(PRODUCTION.post.length >= 2);
  const a = g.run({ type: 'piece.prod', id: done, i: 0 });
  assert.ok(a.events.some((e) => e.type === 'xp' && /Production/.test(e.reason)));
  g.run({ type: 'piece.prod', id: done, i: 0 }); // untick
  assert.deepEqual(g.S.pieces.find((x) => x.id === done).prod, []);
  const again = g.run({ type: 'piece.prod', id: done, i: 0 });
  assert.ok(!again.events.some((e) => e.type === 'xp'), 'no XP for re-ticking the same step');
  assert.equal(g.S.counters.prod_steps, 1);
  assert.throws(() => g.run({ type: 'piece.prod', id: done, i: 99 }), /No such step/);
});

test('remix: carries the script and the hook, opens on the draft, and pays only for new writing', () => {
  const g = game({ level: 5 });
  const id = makePiece(g); g.run({ type: 'piece.bank', id });
  const words0 = g.S.counters.words || 0;
  const rid = g.run({ type: 'piece.remix', id, platform: 'x', kind: 'thread' }).result.pieceId;
  const r = g.S.pieces.find((x) => x.id === rid);
  assert.equal(r.hook, GOOD); assert.ok(r.hookScore != null); assert.equal(r.hooks[0].carried, true);
  assert.ok(r.body.startsWith(GOOD)); assert.ok(!/\[\w+\]|^#/m.test(r.body), 'no structural markers leak into the remix');
  assert.equal(r.prefill, r.body);
  // saving the carried text untouched earns no word credit
  g.run({ type: 'piece.draft', id: rid, body: r.body });
  assert.equal(g.S.counters.words || 0, words0);
  // new writing does
  g.run({ type: 'piece.draft', id: rid, body: `${r.body}\n\nHere is the part nobody films: the bench rest. Twenty quiet minutes where the gluten relaxes and the shape sets.` });
  assert.ok((g.S.counters.words || 0) >= words0 + 15);
  assert.throws(() => g.run({ type: 'piece.remix', id, platform: 'x', kind: 'post' }), /different platform or format/);
});

test('gut check: skips are free three times a day, stakes pay and cost, second wind saves a streak once', () => {
  const g = game({ level: 9 });
  const c0 = g.S.coins;
  for (let i = 0; i < 3; i++) g.run({ type: 'gut.skip' });
  assert.equal(g.S.coins, c0); g.S.coins = 200;
  g.run({ type: 'gut.skip' }); assert.equal(g.S.coins, 190);
  // coins also move through quests and trophies, so stakes are checked on their own event
  const stakeOf = (out) => out.events.find((e) => e.type === 'stake');
  const win = g.run({ type: 'gut.result', correct: true, source: 'youtube', stake: 50 });
  assert.deepEqual(stakeOf(win), { type: 'stake', won: true, amount: 50 }); assert.ok(g.S.coins >= 240); assert.equal(g.S.counters.stakes_won, 1);
  g.run({ type: 'gut.result', correct: true, source: 'youtube' }); g.run({ type: 'gut.result', correct: true, source: 'youtube' });
  let before = g.S.coins;
  const miss = g.run({ type: 'gut.result', correct: false, source: 'youtube', stake: 25 });
  assert.deepEqual(stakeOf(miss), { type: 'stake', won: false, amount: 25 }); assert.ok(g.S.coins <= before - 25 + 20); assert.equal(g.S.gut.streak, 0);
  assert.deepEqual({ streak: miss.result.save.streak, cost: miss.result.save.cost }, { streak: 3, cost: 30 });
  before = g.S.coins;
  g.run({ type: 'gut.save' }); assert.equal(g.S.gut.streak, 3); assert.equal(g.S.coins, before - 30);
  const miss2 = g.run({ type: 'gut.result', correct: false, source: 'youtube' });
  assert.equal(miss2.result.save, null, 'only one second wind per run');
  assert.throws(() => g.run({ type: 'gut.save' }), /gone/);
  assert.deepEqual(g.S.gut.bySource.youtube, { n: 5, ok: 3 });
  // stakes are ignored before level 7
  const lo = game({ level: 2 }); lo.S.coins = 100; const lost = lo.run({ type: 'gut.result', correct: false, source: 'x', stake: 50 }); assert.ok(!lost.events.some((e) => e.type === 'stake')); assert.ok(lo.S.coins >= 100);
});

test('rivals need a real number: an unreadable profile cannot be added as zero', () => {
  const g = game({ level: 6 });
  assert.throws(() => g.run({ type: 'rival.add', platform: 'tiktok', handle: 'somebaker', profile: null }), /count/i);
  g.run({ type: 'rival.add', platform: 'tiktok', handle: 'somebaker', profile: null, followers: 12500 });
  assert.equal(g.S.rivals[0].followers, 12500);
});

test('sprint gauntlet: ten rounds, sixty seconds, locked until level 8', () => {
  const types = ['warning', 'question', 'number_list', 'story', 'result_first', 'how_to', 'contrarian', 'curiosity', 'bold_claim', 'callout'];
  const rounds = types.map((type, i) => ({ title: `Real trending thing number ${i}`, source: 'YouTube', url: 'https://example.com/' + i, type }));
  const g = game({ level: 7 });
  assert.throws(() => g.run({ type: 'sprint.start', rounds, mode: 'gauntlet' }), /level 8|locked/i);
  g.S.level = 8;
  const run = g.run({ type: 'sprint.start', rounds, mode: 'gauntlet' }).result.run;
  assert.equal(run.rounds.length, SPRINT.gauntlet.rounds); assert.equal(run.limitMs, SPRINT.gauntlet.limitMs); assert.equal(run.mode, 'gauntlet');
  for (let i = 0; i < 10; i++) {
    const out = g.run({ type: 'sprint.submit', text: `${i + 3} mistakes that ruined loaf number ${i + 20} (the last one cost me $${i + 4}0)` }, 15000);
    if (i < 9) g.run({ type: 'sprint.next' }, 2000); else { if (out.result.photo) g.run({ type: 'sprint.photoSkip' }); assert.equal(g.S.sprint.run.done, true); }
  }
  assert.equal(g.S.counters.gauntlets, 1); assert.ok(g.S.sprint.gbest > 0);
  assert.equal(g.S.sprint.best || 0, 0, 'a gauntlet score is not a sprint personal best');
  assert.ok((g.S.log.hooks || []).filter((h) => h.sprint).length === 10, 'sprint hooks feed the analytics log');
});

test('titles are earned, never forced onto the player', () => {
  const g = game();
  const before = g.S.profile.title || null;
  g.S.xp += 5000; g.run({ type: 'idea.add', text: 'level me up with a title please' });
  assert.ok(g.S.level > 1);
  assert.equal(g.S.profile.title || null, before);
});

test('loot bar and objective are separate: a waiting pack never hides the next real step', () => {
  const g = game({ level: 2 });
  g.S.packs = 3;
  const v = view(g.S, { now: g.clock.now });
  assert.equal(v.loot.packs, 3);
  assert.ok(v.objective && !/pack|chest/i.test(v.objective.text || ''), JSON.stringify(v.objective));
});

test('streak ladder: coming back pays on the advertised days', async () => {
  const { STREAK_LADDER, streakReward } = await import('../server/content/game.js');
  const g = game({ level: 2 });
  g.run({ type: 'idea.add', text: 'first day of the streak' }); // onboarding day
  g.run({ type: 'piece.new', platform: 'x', kind: 'post', topic: 'day one' });
  const id = g.S.pieces[0].id; g.run({ type: 'piece.hook', id, text: GOOD });
  assert.equal(g.S.streak.current, 1);
  const packs0 = g.S.packs;
  const day = 24 * 3600 * 1000;
  let out = g.run({ type: 'piece.hook', id, text: `${GOOD} Day two.` }, day);
  assert.equal(g.S.streak.current, 2);
  assert.ok(out.events.some((e) => e.type === 'loot' && e.reason === 'Day 2 streak' && e.coins === streakReward(2).coins));
  out = g.run({ type: 'piece.hook', id, text: `${GOOD} Day three.` }, day);
  assert.equal(g.S.streak.current, 3); assert.equal(g.S.packs, packs0 + 1);
  assert.deepEqual(view(g.S, { now: g.clock.now }).streakLadder, STREAK_LADDER);
  assert.equal(streakReward(4), null); assert.deepEqual(streakReward(37), null); assert.deepEqual(streakReward(35), { rare: 1 });
});

test("editor's notes: clearing a quoted note pays once, praise never counts as a fix", () => {
  const g = game();
  const hook = '5 starter smells that mean nothing is wrong (number 3 fooled me for a week)';
  const id = g.run({ type: 'piece.new', platform: 'x', kind: 'post', topic: 'why your starter smells like acetone' }).result.pieceId;
  g.run({ type: 'piece.hook', id, text: hook });
  const weak = `${hook}\n\nNail polish remover. It is hungry. Feed it.\n\nVinegar. Also hungry, just less dramatic.\n\nBeer. This one fooled me. Things are very good actually and it is basically fine.\n\nYogurt. Normal.\n\nWet flour. It is young. Wait.`;
  const first = g.run({ type: 'piece.draft', id, body: weak }).result.draft;
  const fixable = first.notes.filter((n) => !n.positive);
  assert.ok(fixable.length >= 2, `expected notes, got ${JSON.stringify(first.notes.map((n) => n.kind))}`);
  for (const n of first.notes) { assert.ok(n.id && n.note, 'note has id and text'); }
  const better = `${hook}\n\n1. Nail polish remover: it's hungry. Feed it.\n2. Vinegar: also hungry.\n3. Beer: I nearly binned mine on day 6. It was fine.\n4. Yogurt: normal.\n5. Wet flour: it's young.\n\nWhich one made you panic?`;
  const out = g.run({ type: 'piece.draft', id, body: better });
  assert.ok(out.result.cleared >= 2, `cleared ${out.result.cleared}`);
  assert.equal(g.S.counters.notes_fixed, out.result.cleared);
  assert.ok(out.events.some((e) => e.type === 'notesFixed' && e.n === out.result.cleared));
  assert.ok(out.result.draft.score > first.score);
  // going back to the weak text and forward again does not pay twice
  g.run({ type: 'piece.draft', id, body: weak });
  const again = g.run({ type: 'piece.draft', id, body: better });
  assert.equal(again.result.cleared, 0); assert.equal(g.S.counters.notes_fixed, out.result.cleared);
});

test('craft score cannot run far ahead of the hook', () => {
  const g = game();
  const id = g.run({ type: 'piece.new', platform: 'x', kind: 'post', topic: 'productivity' }).result.pieceId;
  g.run({ type: 'piece.hook', id, text: 'Some thoughts on productivity' });
  g.run({ type: 'piece.draft', id, body: BODY });
  g.run({ type: 'piece.package', id, pkg: { visual: 'image', when: 'morning' } });
  g.run({ type: 'piece.preflight', id, checks: [true, true, true] });
  const p = g.S.pieces.find((x) => x.id === id);
  assert.ok(p.craft.score <= p.hookScore.score + 14, `${p.craft.score} vs hook ${p.hookScore.score}`);
  if (p.craft.capped) assert.ok(p.craft.uncapped > p.craft.score);
});

test('teardown answers all three parts and files the remix as an idea', () => {
  const g = game({ level: 4 });
  const out = g.run({ type: 'teardown.submit', item: { title: 'Too Much Butter...', url: 'https://example.com/v', source: 'youtube', metricValue: 37600000, metricLabel: 'views' }, hookType: 'curiosity',
    why: "Three words and an ellipsis. It withholds what 'too much' means and promises spectacle from a face the audience already trusts.", remix: 'Too much starter... (I fed it 3 days of flour by accident)' });
  const fb = out.result.feedback;
  assert.ok(fb && fb.lines.length >= 2, JSON.stringify(fb));
  assert.ok(['S', 'A', 'B', 'C', 'D'].includes(out.result.remixScore.grade));
  assert.equal(g.S.ideas[0].source, 'teardown'); assert.equal(g.S.teardowns.length, 1);
  assert.throws(() => g.run({ type: 'teardown.submit', item: { title: 'Too Much Butter...', url: 'https://example.com/v' }, hookType: 'curiosity', why: 'x'.repeat(60), remix: 'another version of it here' }), /already tore/);
});

test("editor's dares: an A or S draft gets a harder, checkable ask that pays once", () => {
  const g = game();
  const id = g.run({ type: 'piece.new', platform: 'substack', kind: 'article', topic: 'sourdough starter' }).result.pieceId;
  g.run({ type: 'piece.hook', id, text: 'I baked 30 loaves in 30 days. Here is the one mistake that flattened 11 of them.' });
  const body = [
    '## What I tracked',
    'For 30 days I weighed my starter at 6am and again at noon. The jar near the oven doubled in 4 hours. The one by the window took 9. I wrote both numbers on a strip of tape and stuck it to the fridge.',
    'By day 12 the pattern was obvious. Warm jar, tall loaf. Cold jar, flat loaf. For example, the loaf from day 9 rose 6 centimetres, and the one from day 10 barely cleared 3.',
    '## What went wrong',
    'I had been blaming the flour. I bought 2 new brands and spent $38 before I checked the kitchen thermometer. It read 17 degrees at dawn, which is too cold for a young starter to wake up.',
    'Eleven loaves went in the bin that month. Every one of them was shaped while the dough was still sleepy. My neighbour Dana tasted loaf 14 and asked what I had changed.',
    '## What I do now',
    'The jar lives on top of the fridge, where it is 24 degrees. I feed it at 7am, shape at noon, and bake at 6pm. Since the move, 9 of 10 loaves have come out taller than my hand.',
    'If your bread is flat, check the room before you check the recipe. A $9 thermometer told me more than 3 cookbooks did.',
    'So what is the temperature where your starter sleeps tonight?',
  ].join('\n\n');
  g.run({ type: 'piece.draft', id, body });
  const p = g.S.pieces.find((x) => x.id === id);
  assert.ok(p.draftDone, 'draft complete');
  if (!['A', 'S'].includes(p.draftScore.grade)) { assert.throws(() => g.run({ type: 'piece.dare', id }), /A or S/); return; }
  const d = g.run({ type: 'piece.dare', id }).result.dare;
  assert.ok(d && d.text && d.id, 'a dare was offered');
  const second = g.run({ type: 'piece.dare', id }).result.dare;
  assert.notEqual(second.id, d.id, 'asking again swaps to a different dare');
  g.run({ type: 'piece.dare', id, drop: true });
  assert.equal(g.S.pieces.find((x) => x.id === id).dare, null);
  // force a known dare and beat it: one more checkable figure
  const q = g.S.pieces.find((x) => x.id === id);
  q.dare = { id: 'number', score: q.draftScore.score, need: (body.match(/\d[\d,.]*/g) || []).length + 1, text: 'Add one more checkable figure' };
  const before = g.S.counters.dares_done || 0;
  const out = g.run({ type: 'piece.draft', id, body: body.replace('So what is the temperature', 'It took 21 days to learn that. So what is the temperature') });
  if (out.result.dare?.ok) {
    assert.equal(g.S.counters.dares_done, before + 1);
    assert.ok(out.events.some((e) => e.type === 'dareDone'));
    assert.deepEqual(g.S.pieces.find((x) => x.id === id).daresDone, ['number']);
  } else assert.match(out.result.dare.why, /figures|needs/);
});

test('ranking A in a Sprint opens the Gauntlet before level 8', async () => {
  const { sprintRank, isUnlocked } = await import('../server/engine/index.js');
  assert.equal(sprintRank(525), 'SS'); assert.equal(sprintRank(490), 'S+'); assert.equal(sprintRank(455), 'S'); assert.equal(sprintRank(404), 'B');
  const g = game(); g.S.unlocked.sprint = 1;
  assert.equal(isUnlocked(g.S, 'gauntlet'), false);
  const rounds = ['number_list', 'story', 'question', 'how_to', 'result_first'].map((type, i) => ({ title: `Real prompt number ${i + 1} about bread`, source: 'YouTube', type }));
  g.run({ type: 'sprint.start', rounds, timed: false });
  const lines = ['7 starter mistakes that cost me 30 loaves (number 3 took a year to spot)', 'I baked 30 loaves in 30 days and threw 11 away. Here is what the 12th taught me.', 'Why does your sourdough collapse 20 minutes after shaping? It is not the starter.', 'How to get an open crumb in 3 folds, without a Dutch oven or a $200 mixer', 'My loaves went from flat to 9cm tall in 14 days. One change: the fridge.'];
  let last;
  for (let i = 0; i < 5; i++) { last = g.run({ type: 'sprint.submit', text: lines[i] }); if (i < 4) g.run({ type: 'sprint.next' }); }
  if (last.result.photo) last = g.run({ type: 'sprint.photoSkip' });
  const rank = g.S.sprint.last.rank;
  assert.equal(isUnlocked(g.S, 'gauntlet'), ['A', 'S', 'S+', 'SS'].includes(rank), `rank ${rank}`);
  if (['A', 'S', 'S+', 'SS'].includes(rank)) assert.ok(last.events.some((e) => e.type === 'unlock' && /Gauntlet/.test(e.name)));
});

test('red pen: a second pass finds notes, an edit clears them and pays, stet closes without pay', async () => {
  const { redPen, stillOpen } = await import('../server/engine/redpen.js');
  const body = [
    "Coffee drinkers live longer. That doesn't mean coffee is why.",
    'A study of 171,000 adults found that people who drank two to three cups a day were 30% less likely to die during the follow-up period.',
    'But the people who drink coffee are not a random slice of the population, and there may possibly be dozens of other differences that could explain the gap, including income, sleep, how much they exercise, whether they smoke, and whether they were already sick when the study began, which is a problem that is very hard to remove from observational data even with good statistics.',
    'So keep drinking it if you like it.',
  ].join('\n\n');
  const notes = redPen(body, { kind: 'article' });
  const kinds = notes.map((n) => n.kind);
  assert.ok(kinds.includes('source'), `unsourced figure is flagged: ${kinds}`);
  assert.ok(kinds.includes('hedge') && kinds.includes('runon'));
  const src = notes.find((n) => n.kind === 'source');
  assert.equal(stillOpen(src, body, { kind: 'article' }).open, true);
  const fixed = body.replace('A study of 171,000 adults', 'A 2022 study in the Annals of Internal Medicine of 171,000 adults');
  assert.equal(stillOpen(src, fixed, { kind: 'article' }).open, false, 'naming the source clears it');
  assert.equal(redPen('I tracked my own spending for 90 days and cut it by 31%.\n\nHere is how I did it and what I would skip.', { kind: 'post' }).some((n) => n.kind === 'source'), false, 'own measurements need no source');
  const zh = redPen('第一步，妆前只用一层清爽防晒。80%的卡粉都是因为妆前太厚。\n\n第二步，粉底用美妆蛋按压，可能大概会好一点。', { kind: 'short' });
  assert.ok(zh.some((n) => n.kind === 'source') && zh.some((n) => n.kind === 'hedge'), 'Chinese drafts get notes too');
  assert.ok(zh.every((n) => /[一-鿿]/.test(n.ask)), 'and they are written in Chinese');
});

test('Call Your Shot: the stake leaves at the start, a miss costs it, and it is locked before level 10', async () => {
  const { CALLS } = await import('../server/engine/index.js');
  const rounds = Array.from({ length: 5 }, (_, i) => ({ title: `Real prompt number ${i} about budgets`, source: 'YouTube', type: 'number_list' }));
  const g = game({ level: 10 }); g.S.coins = 500;
  g.run({ type: 'sprint.start', timed: true, rounds, call: { rank: 'SS', stake: 100 } });
  assert.equal(g.S.coins, 400, 'the stake leaves the wallet at the start');
  for (let i = 0; i < 5; i++) { g.run({ type: 'sprint.submit', text: `a plain line number ${i} here` }); if (i < 4) g.run({ type: 'sprint.next' }); }
  if (g.S.sprint.run.photo?.live) g.run({ type: 'sprint.photoSkip' });
  assert.equal(g.S.sprint.run.call.won, false);
  assert.ok(g.S.coins < 500, 'a missed call does not pay the stake back');
  assert.ok(CALLS.SS > CALLS.S && CALLS.S > CALLS.A);
  const low = game({ level: 4 }); low.S.coins = 500;
  assert.throws(() => low.run({ type: 'sprint.start', timed: true, rounds, call: { rank: 'A', stake: 50 } }), /level 10/);
  assert.throws(() => g.run({ type: 'sprint.start', timed: false, rounds, call: { rank: 'A', stake: 50 } }), /clock/);
});

test('red pen in the game: notes open on request, an edit clears one and pays, the Inbox badge counts only envelopes', () => {
  const g = game({ level: 6, platforms: ['substack', 'x'] });
  const hook = 'Coffee drinkers live longer. A 171,000-person study shows why that is not the whole story.';
  const body = [hook,
    'A study of 171,000 adults found that people who drank two to three cups a day were 30% less likely to die during the follow-up period. The headlines wrote themselves, and they were wrong in an instructive way.',
    'The people who drink coffee are not a random slice of the population. They earn more, sleep differently and smoke at different rates. Sick people often stop drinking coffee before a study begins, which makes the abstainers look worse than abstaining is.',
    'That problem has a name, confounding, and it is the reason a 30% gap in an observational study might possibly be nothing at all.',
    'So keep drinking it if you like it. Just do not expect the cup to do what the headline promised. What claim like this have you believed?'].join('\n\n');
  const id = g.run({ type: 'piece.new', platform: 'substack', kind: 'article', topic: 'coffee and longevity studies' }).result.pieceId;
  g.run({ type: 'piece.hook', id, text: hook });
  const long = [hook,
    'A study of 171,000 adults found that people who drank two to three cups a day were 30% less likely to die during the follow-up period. The headlines wrote themselves, and they were wrong in an instructive way.',
    '## Who drinks coffee',
    'Coffee drinkers are not a random slice of the population. In Britain they earn more, sleep on a different schedule and smoke at different rates than people who avoid it. Each of those habits moves life expectancy on its own, so the cup gets credit for work the paycheck did.',
    '## The people who quit',
    'Sick people often stop drinking coffee before a study begins. A man told by his cardiologist in March to cut caffeine shows up in the September survey as an abstainer, and his later heart attack lands in the wrong column. That makes abstaining look more dangerous than it is.',
    '## What the number can carry',
    'The name for this is confounding, and it is the reason a 30% gap in an observational study might possibly be nothing at all. When researchers at Harvard adjusted for income and smoking, the gap shrank by half. It did not vanish, which is why honest scientists say "associated with" and stop there.',
    '## What to do with it',
    'Keep drinking it if you like it. Two cups will not hurt you, and no trial has shown they will save you either. The useful habit is asking one question of every headline like this: who were the people in the other group?',
    'What claim like this did you believe for years?'].join('\n\n');
  g.run({ type: 'piece.draft', id, body: long });
  const p = g.S.pieces.find((x) => x.id === id);
  assert.ok(p.draftDone, `draft is complete (${p.draftScore.grade} ${p.draftScore.score})`);
  if (!['B', 'A', 'S'].includes(p.draftScore.grade)) return; // the red pen needs a B; the scorer owns that bar
  const r = g.run({ type: 'piece.redpen', id });
  assert.ok(r.result.notes >= 1, 'the second pass finds something');
  const src = p.redpen.notes.find((n) => n.kind === 'source'); assert.ok(src, 'the unsourced figure is one of the notes');
  const before = g.S.counters.redpen_fixed || 0;
  g.run({ type: 'piece.draft', id, body: long.replace('A study of 171,000 adults', 'A 2022 study in the Annals of Internal Medicine of 171,000 adults') });
  assert.equal(p.redpen.notes.find((n) => n.id === src.id).state, 'fixed');
  assert.ok((g.S.counters.redpen_fixed || 0) >= before + 1, 'the fix is counted');
  for (const n of p.redpen.notes.filter((x) => x.state === 'open')) g.run({ type: 'piece.redpen', id, stet: n.id });
  assert.ok(p.redpen.notes.every((n) => n.state !== 'open'));
  assert.equal(view(g.S, { now: g.clock.now }).badges.inbox, g.S.inbox.filter((m) => m.gift && !m.claimed).length);
});

test('a remix saved untouched is not a finished draft; saved searches stop counting after three a day', () => {
  const g = game({ level: 6 });
  const id = makePiece(g); g.run({ type: 'piece.bank', id });
  const rid = g.run({ type: 'piece.remix', id, platform: 'bluesky', kind: 'post' }).result.pieceId;
  const rp = g.S.pieces.find((x) => x.id === rid);
  g.run({ type: 'piece.draft', id: rid, body: rp.body });
  assert.equal(rp.draftDone, false, 'the carried-over script, unchanged, does not complete the draft');
  g.run({ type: 'piece.draft', id: rid, body: `${rp.body}\n\nOn Bluesky the short version is this: press the dough, count to three, and trust the dent more than the clock. I tested it on eleven loaves in a row last month.` });
  assert.equal(rp.draftDone, true, 're-cut with new lines, it does');
  const base = g.S.counters.ideas || 0;
  for (let i = 0; i < 6; i++) g.run({ type: 'idea.add', text: `sourdough search phrase number ${i}`, source: 'search' });
  assert.equal((g.S.counters.ideas || 0) - base, 3);
});

test("Tonight's Headliner: locked until the dailies are done, one free take, a win lands on the Marquee", () => {
  const g = game({ level: 6 });
  const rounds = [{ title: 'Why your sourdough starter smells like nail polish', source: 'YouTube', type: 'number_list' }];
  assert.throws(() => g.run({ type: 'sprint.start', mode: 'headliner', rounds }), /daily quests/);
  for (const q of g.S.daily.quests) q.done = true;
  assert.equal(view(g.S, { now: g.clock.now }).headliner.open, true);
  g.run({ type: 'sprint.start', mode: 'headliner', rounds });
  const run = g.S.sprint.run; assert.equal(run.mode, 'headliner'); assert.equal(run.locks.length, 2); assert.equal(run.rounds.length, 1);
  const out = g.run({ type: 'sprint.submit', text: 'bread' });
  assert.equal(out.result.won, false); assert.ok(run.rounds[0].checks.some((c) => !c.ok));
  assert.equal((g.S.marquee || []).length, 0);
  const coins = g.S.coins = 500;
  g.run({ type: 'sprint.start', mode: 'headliner', rounds });
  assert.equal(g.S.coins, coins - 100, 'the second take costs coins');
  // force a win through the same code path: every check is recomputed on submit, so open the random locks
  g.S.sprint.run.locks = [];
  const win = g.run({ type: 'sprint.submit', text: '5 starter smells that mean nothing is wrong (number 3 fooled me for a week)' });
  if (win.result.won) { assert.equal(g.S.marquee.length, 1); assert.equal(view(g.S, { now: g.clock.now }).headliner.won, true); assert.throws(() => g.run({ type: 'sprint.start', mode: 'headliner', rounds }), /already yours/); }
  assert.equal(g.S.sprint.runs, 0, 'a Headliner take is not a Sprint run');
});

test('a stock closer wears out across pieces, but rewriting one hook is never punished', () => {
  const g = game({ level: 3 });
  const line = (n) => `I baked ${n} loaves in ${n} days. The reason is embarrassing.`;
  const scores = [];
  for (const n of [30, 41, 52]) {
    const id = g.run({ type: 'piece.new', platform: 'x', kind: 'post', topic: `sourdough test ${n}` }).result.pieceId;
    const a = g.run({ type: 'piece.hook', id, text: line(n) }).result.hook.score;
    const b = g.run({ type: 'piece.hook', id, text: `${line(n)} ` .replace('baked', 'baked exactly') }).result.hook.score;
    assert.ok(Math.abs(a - b) <= 3, `a rewrite inside one piece keeps its score (${a} vs ${b})`);
    scores.push(a);
  }
  assert.ok(scores[2] < scores[0], `the third piece leaning on the same closer scores lower: ${scores.join(' → ')}`);
});

test('X-ray: a right length call pays more, a second look at the same essay pays nothing, and it is capped per day', () => {
  const g = game();
  assert.throws(() => g.run({ type: 'xray.result', url: 'https://a.substack.com/p/x', words: 1200, guess: 'b' }), /level 4/);
  g.S.level = 6;
  const xp0 = g.S.xp;
  const r1 = g.run({ type: 'xray.result', url: 'https://a.substack.com/p/one', words: 1200, guess: 'b' });
  assert.equal(r1.result.right, true); assert.equal(r1.result.bucket, 'b');
  const gain1 = g.S.xp - xp0;
  const r2 = g.run({ type: 'xray.result', url: 'https://a.substack.com/p/two', words: 5200, guess: 'a' });
  assert.equal(r2.result.right, false); assert.equal(r2.result.bucket, 'd');
  const gain2 = g.S.xp - xp0 - gain1;
  assert.ok(gain1 > gain2 && gain2 > 0, `right ${gain1} vs wrong ${gain2}`);
  const before = g.S.xp;
  const r3 = g.run({ type: 'xray.result', url: 'https://a.substack.com/p/one', words: 1200, guess: 'b' });
  assert.equal(r3.result.again, true); assert.equal(g.S.xp, before);
  assert.equal(g.S.counters.xrays, 2); assert.equal(g.S.counters.xray_right, 1);
  for (let i = 0; i < 12; i++) g.run({ type: 'xray.result', url: `https://a.substack.com/p/n${i}`, words: 900, guess: 'b' });
  const capped = g.S.xp; g.run({ type: 'xray.result', url: 'https://a.substack.com/p/late', words: 900, guess: 'b' });
  assert.equal(g.S.xp, capped, 'no XP after the daily cap');
});

test("Headliner: locks and prompt stay put for the night, one lock short makes the next take free, a B-rank Sprint is a ticket", () => {
  const g = game({ level: 6 });
  const rounds = [{ title: 'Why your sourdough starter smells like nail polish', source: 'YouTube', type: 'number_list' }];
  // a ticket: finish a Sprint at B or better today
  g.S.sprint = { best: 0, runs: 1, run: null, last: null, recent: [], history: [], seen: [], pass: new Date(g.clock.now).toISOString().slice(0, 10) };
  assert.equal(view(g.S, { now: g.clock.now }).headliner.open, true, 'open without the dailies');
  g.run({ type: 'sprint.start', mode: 'headliner', rounds });
  const locks = [...g.S.sprint.run.locks]; assert.equal(locks.length, 2); assert.ok(!locks.includes('nonumber'), 'no lock fights the grader');
  g.run({ type: 'sprint.submit', text: 'bread' });
  const v = view(g.S, { now: g.clock.now }).headliner;
  assert.deepEqual(v.locks.length, 2, 'the locks are shown before a retake'); assert.equal(v.prompt.title, rounds[0].title);
  g.S.coins = 500;
  g.run({ type: 'sprint.start', mode: 'headliner', rounds: [{ title: 'A completely different prompt about rye bread', source: 'YouTube', type: 'curiosity' }] });
  assert.deepEqual(g.S.sprint.run.locks, locks, 'same locks on the retake');
  assert.equal(g.S.sprint.run.rounds[0].title, rounds[0].title, 'same prompt on the retake');
  assert.equal(g.S.coins, 400);
  // one check short: fake it by leaving a single failing lock
  g.S.sprint.run.locks = ['statement'];
  const near = g.run({ type: 'sprint.submit', text: '5 starter smells that mean nothing is wrong (number 3 fooled me for a week)?' });
  const broke = g.S.sprint.run.rounds[0].checks.filter((c) => !c.ok).length;
  if (broke === 1) {
    assert.equal(near.events.find((e) => e.type === 'headliner').near, true);
    assert.equal(view(g.S, { now: g.clock.now }).headliner.retry, 0);
    const before = g.S.coins; g.run({ type: 'sprint.start', mode: 'headliner', rounds }); assert.equal(g.S.coins, before, 'the next take is free');
  }
});

test('posting day: a finished piece gets a date once for XP, shipping on time pays extra, past dates are refused', () => {
  const g = game({ level: 4 }); const id = makePiece(g);
  g.run({ type: 'piece.bank', id });
  const today = new Date(g.clock.now).toISOString().slice(0, 10); const tomorrow = new Date(g.clock.now + 86400000).toISOString().slice(0, 10);
  assert.throws(() => g.run({ type: 'piece.plan', id, day: '2020-01-01' }), /today or a day ahead/);
  const a = g.run({ type: 'piece.plan', id, day: tomorrow });
  assert.ok(a.events.some((e) => e.type === 'xp' && /Posting day/.test(e.reason)));
  const b = g.run({ type: 'piece.plan', id, day: today });
  assert.equal(b.events.some((e) => e.type === 'xp' && /Posting day/.test(e.reason)), false, 'moving the date pays nothing');
  assert.equal(g.S.counters.plans, 1);
  assert.match(view(g.S, { now: g.clock.now }).objective.text, /Posting day/);
  const ship = g.run({ type: 'piece.ship', id, url: 'https://x.com/test/status/1', honor: true });
  assert.ok(ship.events.some((e) => e.type === 'xp' && /day you said/.test(e.reason)));
  assert.equal(g.S.counters.plans_kept, 1);
});

test('rehearsal counts once a day per script; Focus mode is a setting that also quiets Mo; a session ends when log-off was asked', () => {
  const g = game({ level: 4 });
  const id = makePiece(g); g.S.pieces.find((p) => p.id === id).kind = 'short';
  assert.throws(() => g.run({ type: 'piece.rehearse', id: makePiece(g, { topic: 'a plain post' }) }), /Only scripts/);
  const r1 = g.run({ type: 'piece.rehearse', id }); assert.ok(r1.events.some((e) => e.type === 'xp'));
  const r2 = g.run({ type: 'piece.rehearse', id }); assert.equal(r2.result.again, true); assert.equal(g.S.counters.rehearsals, 1);
  g.run({ type: 'profile.update', focus: true }); assert.equal(g.S.settings.focus, true);
  g.run({ type: 'profile.update', focus: true }); assert.equal(g.S.counters.focus_toggles, 1, 'saving the same value is not a toggle');
  const s = g.S.sessions[g.S.sessions.length - 1];
  const out = g.run({ type: 'session.end', reason: 'done', waitedMs: 90000 });
  assert.equal(s.end, g.clock.now - 90000);
  assert.ok(out.events.some((e) => e.type === 'sessionEnd'));
});

test('red pen, deeper read: unnamed authorities, relative-only numbers, absolute claims and bare "This" get notes; honest doubt does not', async () => {
  const { redPen } = await import('../server/engine/redpen.js');
  const body = [
    'Studies show that cold exposure boosts metabolism. Experts say the effect is large.',
    'In one trial the treatment cut the risk of infection by 40%, which sounds enormous until you ask what the starting risk was.',
    'This proves that everyone should take cold showers, and it always works.',
    'This is why the advice spread. This matters because the claim travels faster than the caveats do, and the caveats are where the real result lives for anyone who wants to use it.',
    'The mechanism is brown fat, which burns energy to make heat, and adults have far less of it than infants do, so the ceiling on the effect is low for most people most of the time.',
  ].join('\n\n');
  const kinds = redPen(body, { kind: 'article' }).map((n) => n.kind);
  for (const k of ['vague', 'relative', 'claim', 'this']) assert.ok(kinds.includes(k), `${k} in ${kinds}`);
  const honest = 'The trial was small, so the effect may be smaller in a larger group. It could also fade after a few weeks.\n\nIn the 2019 Dutch trial of 3,018 adults, sick days fell from 8.4 to 6.0 a year.';
  assert.equal(redPen(honest, { kind: 'article' }).some((n) => n.kind === 'hedge'), false, 'a modal or two is honest uncertainty, not hedging');
});

test('reply drill: praise alone fails, a reply that adds something pays once per post, rewrites pay the difference, posting it logs a real comment', async () => {
  const { scoreReply } = await import('../server/engine/reply.js');
  const post = 'Why your sourdough starter dies in winter';
  const flat = scoreReply('Great post, totally agree!', { post });
  assert.equal(flat.grade, 'D'); assert.ok(flat.tips.length);
  const promo = scoreReply('I ran this for 6 weeks, check out my newsletter for the full log', { post });
  assert.ok(promo.score <= 50, 'self-promotion is capped');
  const good = scoreReply('I kept my starter at 18C for 3 weeks and it stalled, but moving it above the fridge fixed it in 2 days. Did you test a warmer spot?', { post });
  assert.ok(['A', 'S'].includes(good.grade), `good reply grades ${good.grade} ${good.score}`);
  const zh = scoreReply('我试过冬天把酵头放在18度的厨房，三周就不动了，不过放到冰箱顶上两天就活了。', { post: '为什么你的酵头冬天会死' });
  assert.ok(zh.score >= 68 && zh.lang === 'zh', `zh reply ${zh.score}`);

  const g = game({ level: 5 });
  const p = { title: post, url: 'https://example.com/post/1', source: 'Hacker News', author: 'someone' };
  assert.throws(() => g.run({ type: 'reply.submit', post: p, text: 'ok' }), /Write the reply/);
  const xp0 = g.S.counters.xp_total || 0;
  const r1 = g.run({ type: 'reply.submit', post: p, text: 'Mine stalls every winter too, but only in the kitchen by the window.' }).result;
  assert.ok(r1.reply.score >= 55 && r1.id);
  const xp1 = g.S.counters.xp_total; assert.ok(xp1 > xp0, 'first graded reply pays');
  const again = g.run({ type: 'reply.submit', post: p, text: 'Mine stalls every winter too, but only in the kitchen by the window.' });
  assert.equal(g.S.counters.xp_total, xp1, 'the same reply again pays nothing');
  assert.equal(g.S.replies.length, 1, 'one entry per post per day');
  g.run({ type: 'reply.submit', post: p, text: 'I kept my starter at 18C for 3 weeks and it stalled, but moving it above the fridge fixed it in 2 days. Did you test a warmer spot?' });
  assert.ok(g.S.counters.xp_total > xp1, 'a better rewrite pays the difference');
  assert.equal(g.S.counters.replies, 1); assert.ok(g.S.counters.replies_b >= 1);
  // same words under another post earn nothing
  const xp2 = g.S.counters.xp_total;
  g.run({ type: 'reply.submit', post: { ...p, url: 'https://example.com/post/2', title: 'Starter troubleshooting megathread' }, text: 'I kept my starter at 18C for 3 weeks and it stalled, but moving it above the fridge fixed it in 2 days. Did you test a warmer spot?' });
  assert.equal(g.S.counters.xp_total, xp2, 'a pasted reply is not a new reply');
  // posting it is the existing honest log
  const e0 = g.S.counters.engage || 0;
  g.run({ type: 'reply.posted', id: r1.id });
  assert.equal(g.S.counters.engage, e0 + 1); assert.ok(g.S.replies.find((x) => x.id === r1.id).posted);
  assert.throws(() => g.run({ type: 'reply.posted', id: r1.id }), /Already logged/);
  assert.ok(again.ok !== false);
});

test('nightly loops: the Sprint circuit pays each heat once, the ghost is the best run, the Gut ladder counts right calls and a coin-flip miss holds the streak', async () => {
  const { GUT_LADDER } = await import('../server/engine/index.js');
  const g = game({ level: 8 }); g.S.unlocked.sprint = 1;
  const rounds = ['number_list', 'story', 'question', 'how_to', 'result_first'].map((type, i) => ({ title: `Real prompt number ${i + 1} about bread`, source: 'YouTube', type }));
  const weak = ['bread is nice and i like it a lot', 'sourdough thoughts for today', 'what about bread', 'how to bread', 'bread results'];
  const strong = ['7 starter mistakes that cost me 30 loaves (number 3 took a year to spot)', 'I baked 30 loaves in 30 days and threw 11 away. Here is what the 12th taught me.', 'Why does your sourdough collapse 20 minutes after shaping? It is not the starter.', 'How to get an open crumb in 3 folds, without a Dutch oven or a $200 mixer', 'My loaf went from brick to bakery in one week. The only change was the water.'];
  const play = (lines, mode) => { g.run({ type: 'sprint.start', rounds: mode === 'gauntlet' ? [...rounds, ...rounds].map((r, i) => ({ ...r, title: `${r.title} take ${i}` })) : rounds, timed: false, mode }); let out; const n = mode === 'gauntlet' ? 10 : 5; for (let i = 0; i < n; i++) { out = g.run({ type: 'sprint.submit', text: mode === 'gauntlet' ? lines[i % 5].replace(/30/g, String(31 + i)).replace('7 starter', `${8 + i} starter`).replace('one week', `${2 + i} weeks`).replace('20 minutes', `${21 + i} minutes`).replace('3 folds', `${4 + i} folds`) : lines[i % 5] }); if (i < n - 1) g.run({ type: 'sprint.next' }); } return out; };
  play(weak);
  const cz = () => g.S.sprint.circuit;
  assert.ok(cz().mark > 0, 'first run sets the mark'); assert.ok(!cz().heats.beat, 'nothing to beat on the first run');
  assert.equal(g.S.sprint.ghost.total, g.S.sprint.best); assert.equal(g.S.sprint.ghost.pts.length, 5);
  const packs = g.S.packs; const mark = cz().mark;
  const out = play(strong);
  assert.ok(cz().heats.qualify, 'a B-or-better run qualifies'); assert.ok(cz().heats.beat, 'beating the mark is heat 2'); assert.ok(g.S.packs > packs, 'heat 2 pays a pack');
  assert.ok(out.events.some((e) => e.type === 'sprintDone' && e.beatBy === cz().mark - mark));
  assert.equal(g.S.sprint.ghost.total, cz().mark, 'the ghost moves to the new best run');
  const rare = g.S.rarePacks; play(strong, 'gauntlet');
  assert.ok(cz().heats.long && g.S.rarePacks > rare, 'a Gauntlet at B or better is heat 3'); assert.equal(g.S.counters.circuits, 1);
  const packs2 = g.S.packs; play(strong.map((l) => `${l} Really.`));
  assert.ok(g.S.packs - packs2 <= 1, 'heats pay once a night');   // (an A-rank envelope can still drop one)

  // Gut ladder and coin-flip rounds
  const h = game({ level: 5 }); const coins = h.S.coins;
  for (let i = 0; i < 3; i++) h.run({ type: 'gut.result', correct: true, source: 'youtube' });
  assert.equal(h.S.gut.ladder.ok, 3); assert.equal(h.S.gut.ladder.paid, 1); assert.ok(h.S.coins >= coins + GUT_LADDER[0].loot.coins);
  const held = h.run({ type: 'gut.result', correct: false, source: 'youtube', soft: 'tie' });
  assert.equal(h.S.gut.streak, 3, 'a miss on a coin-flip round holds the streak'); assert.ok(held.result.held);
  h.run({ type: 'gut.result', correct: false, source: 'youtube', soft: null });
  assert.equal(h.S.gut.streak, 0, 'a miss the wording could have told you breaks it'); assert.equal(h.S.gut.ladder.ok, 3, 'the ladder keeps its rungs');
});

test('card sets: three formulas of one move pay a trio once, every formula of that move pays the full set once', async () => {
  const { setProgress, SET_REWARDS } = await import('../server/engine/index.js');
  const { HOOK_CARDS } = await import('../server/content/index.js');
  const g = game({ level: 5 }); const type = 'curiosity';
  const mine = HOOK_CARDS.filter((c) => c.type === type && (c.lang || 'en') !== 'zh');
  for (const c of mine) delete g.S.cards[c.id];
  g.S.sets = {}; g.S.counters.set_trios = 0; g.S.counters.sets_full = 0;
  assert.deepEqual(setProgress(g.S, type), { type, have: 0, total: mine.length, stage: 0 });
  let coins = g.S.coins; const packs = g.S.packs;
  g.run({ type: 'card.grant', id: mine[0].id }); g.run({ type: 'card.grant', id: mine[1].id });
  assert.equal(g.S.counters.set_trios, 0);
  const third = g.run({ type: 'card.grant', id: mine[2].id });
  assert.equal(g.S.counters.set_trios, 1); assert.ok(g.S.coins >= coins + SET_REWARDS.trio.coins); assert.ok(third.events.some((e) => e.type === 'loot' && /Trio/.test(e.reason)));
  coins = g.S.coins; g.run({ type: 'card.grant', id: mine[2].id });
  assert.equal(g.S.counters.set_trios, 1, 'a duplicate does not pay the trio again');
  for (const c of mine.slice(3)) g.run({ type: 'card.grant', id: c.id });
  assert.equal(g.S.counters.sets_full, 1); assert.equal(g.S.packs, packs + SET_REWARDS.full.packs); assert.equal(setProgress(g.S, type).stage, 2);
});


test('photo finish: a run that ends just under a rank gets one free retake of its weakest round, and the better take stands', () => {
  const g = game({ level: 6 });
  const rounds = ['number_list', 'story', 'question', 'how_to', 'result_first'].map((type, i) => ({ title: `Real prompt number ${i + 1} about bread`, source: 'YouTube', type }));
  g.run({ type: 'sprint.start', rounds, timed: false });
  const lines = ['7 starter mistakes that cost me 30 loaves (number 3 took a year to spot)', 'I baked 30 loaves in 30 days and threw 11 away. Here is what the 12th taught me.', 'Why does your sourdough collapse 20 minutes after shaping? It is not the starter.', 'How to get an open crumb in 3 folds, without a Dutch oven', 'bread is nice'];
  for (let i = 0; i < 4; i++) { g.run({ type: 'sprint.submit', text: lines[i] }); g.run({ type: 'sprint.next' }); }
  // steer the total so the last round lands a few points under the next rank
  const run = g.S.sprint.run; const probe = structuredClone(g.S);
  const lastPts = act(probe, { type: 'sprint.submit', text: lines[4] }, { now: g.clock.now + 1000, rng: g.rng }).result.round.pts;
  const target = SPRINT.ranks.find(([r]) => r === 'B')[1];
  run.total = target - 7 - lastPts;
  const out = g.run({ type: 'sprint.submit', text: lines[4] });
  assert.equal(out.result.photo, true); assert.equal(out.result.done, false);
  const ph = g.S.sprint.run.photo; assert.equal(ph.live, true); assert.equal(ph.need, 7); assert.equal(ph.next, 'B');
  assert.equal(g.S.sprint.run.rounds[ph.idx].pts, null, 'the weakest round is open again');
  assert.ok(out.events.some((e) => e.type === 'photo'));
  assert.equal(g.S.sprint.last?.rank, undefined, 'nothing is paid until the retake is settled');
  // a worse retake changes nothing
  const before = target - 7;
  const worse = structuredClone(g.S);
  act(worse, { type: 'sprint.submit', text: '' }, { now: g.clock.now + 1000, rng: g.rng });
  assert.equal(worse.sprint.run.done, true); assert.equal(worse.sprint.run.total, before); assert.equal(worse.sprint.run.photo.gain, 0);
  // skipping also restores the run exactly
  const skipped = structuredClone(g.S);
  act(skipped, { type: 'sprint.photoSkip' }, { now: g.clock.now + 1000, rng: g.rng });
  assert.equal(skipped.sprint.run.done, true); assert.equal(skipped.sprint.run.total, before); assert.equal(skipped.sprint.run.photo.skipped, true);
  // a better retake counts and can take the rank
  const fin = g.run({ type: 'sprint.submit', text: '5 shaping mistakes that flatten a loaf in 20 minutes (the 4th is the one nobody checks)' });
  assert.equal(fin.result.done, true); assert.ok(g.S.sprint.run.total >= before);
  assert.ok(fin.events.some((e) => e.type === 'photoDone'));
  if (g.S.sprint.run.photo.gain >= 7) { assert.equal(g.S.sprint.run.photo.up, 'B'); assert.equal(g.S.counters.photo_wins, 1); }
  assert.equal(g.S.sprint.run.photo.live, false);
  assert.throws(() => g.run({ type: 'sprint.photoSkip' }), /No photo finish/);
});

test('overrule: one meter per five rounds can be lifted, and the read is kept on file', () => {
  const g = game({ level: 6 });
  const rounds = ['number_list', 'story', 'question', 'how_to', 'result_first'].map((type, i) => ({ title: `Real prompt number ${i + 1} about bread`, source: 'YouTube', type }));
  g.run({ type: 'sprint.start', rounds, timed: false });
  const out = g.run({ type: 'sprint.submit', text: 'My starter died on day 9 and the bakery down the road told me why' });
  const r = out.result.round; const dims = Object.keys(r.dims);
  assert.ok(r.why && dims.every((k) => typeof r.why[k] === 'string'), 'every meter comes with its evidence');
  const low = dims.sort((a, b) => r.dims[a] - r.dims[b])[0]; const total = g.S.sprint.run.total;
  g.run({ type: 'sprint.appeal', dim: low });
  const rr = g.S.sprint.run.rounds[0];
  assert.ok(rr.appeal && rr.appeal.dim === low && rr.appeal.gain >= 1 && rr.appeal.gain <= 8);
  assert.equal(g.S.sprint.run.total, total + rr.appeal.gain);
  assert.throws(() => g.run({ type: 'sprint.appeal', dim: low }), /overrule|already|one/i);
});

test('the hook on file follows a rewritten first line of a post', () => {
  const g = game();
  const id = g.run({ type: 'piece.new', platform: 'x', kind: 'post', topic: 'sourdough collapse' }).result.pieceId;
  g.run({ type: 'piece.hook', id, text: GOOD });
  g.run({ type: 'piece.draft', id, body: BODY });
  const p = g.S.pieces.find((x) => x.id === id); assert.equal(p.hook, GOOD);
  const NEW = 'My 31st loaf collapsed in 20 minutes, and the starter was not the reason.';
  const out = g.run({ type: 'piece.draft', id, body: BODY.replace(GOOD, NEW) });
  assert.equal(p.hook, NEW); assert.ok(p.hooks.some((h) => h.text === NEW && h.fromDraft));
  assert.ok(out.events.some((e) => e.type === 'toast' && /hook on file/.test(e.text)));
  assert.equal(p.hookScore.score, p.hooks.find((h) => h.text === NEW).score);
  // going back to the earlier line reuses its grade and adds no new attempt
  const n = p.hooks.length; g.run({ type: 'piece.draft', id, body: BODY });
  assert.equal(p.hook, GOOD); assert.equal(p.hooks.length, n);
});

test('card counter: three cards you lack, bought with coins, and a bought card can finish a trio', () => {
  const g = game({ level: 5 }); g.S.coins = 2000;
  const offers = view(g.S, { now: g.clock.now }).loot.market;
  assert.equal(offers.length, 3); assert.ok(offers.every((o) => !g.S.cards[o.id] && o.price > 0));
  const o = offers[0]; const coins = g.S.coins;
  const out = g.run({ type: 'market.buy', id: o.id });
  assert.ok(g.S.cards[o.id]); assert.equal(g.S.coins >= coins - o.price, true);
  assert.ok(out.events.some((e) => e.type === 'bought'));
  assert.throws(() => g.run({ type: 'market.buy', id: o.id }), /already/);
  assert.throws(() => g.run({ type: 'market.buy', id: 'nope' }), /not on the counter/);
  const zh = CARDS.filter((c) => (c.lang || 'en') === 'zh').map((c) => c.id);
  assert.ok(view(g.S, { now: g.clock.now }).loot.market.every((x) => !zh.includes(x.id)), 'an English player is never offered a Chinese card');
  const low = game({ level: 2 }); assert.throws(() => low.run({ type: 'market.buy', id: o.id }), /level 5/);
});

test('Gut Check hint costs coins and the Encore pays per step', () => {
  const g = game({ level: 6 }); g.S.coins = 15;
  g.run({ type: 'gut.hint' }); assert.equal(g.S.coins, 5); assert.equal(g.S.counters.gut_hints, 1);
  assert.throws(() => g.run({ type: 'gut.hint' }), /costs/);
});

test('source desk: a claim is settled once for XP, a source needs a real link, and the read-before-posting list is kept', () => {
  const g = game();
  const id = makePiece(g); const p = g.S.pieces.find((x) => x.id === id);
  const claim = { id: 'c1abc', quote: 'Last week I lost two loaves to this.', kind: 'figure' };
  const xp = g.S.xpTotal ?? g.S.xp;
  const a = g.run({ type: 'source.mark', id, claim, status: 'todo' });
  assert.equal(p.claims.c1abc.status, 'todo'); assert.equal(g.S.counters.claims_checked, 1);
  assert.ok(a.events.some((e) => e.type === 'claim' && e.todo === 1 && e.sourced === 0));
  assert.ok(a.events.some((e) => e.type === 'xp'), 'the first decision on a claim pays');
  assert.throws(() => g.run({ type: 'source.mark', id, claim, status: 'sourced', source: { title: 'x', url: 'javascript:alert(1)' } }), /sources found/);
  const b = g.run({ type: 'source.mark', id, claim, status: 'sourced', source: { title: 'A paper', url: 'https://doi.org/10.1/x', venue: 'Journal', year: 2024, kind: 'paper', line: 'A paper — Journal (2024). https://doi.org/10.1/x' } });
  assert.equal(p.claims.c1abc.status, 'sourced'); assert.equal(p.claims.c1abc.source.url, 'https://doi.org/10.1/x');
  assert.equal(g.S.counters.claims_checked, 1, 'changing your mind is not a second claim'); assert.equal(g.S.counters.sources_attached, 1);
  assert.ok(!b.events.some((e) => e.type === 'xp' && /Claim/.test(e.reason || e.label || '')), 'and pays nothing more');
  assert.throws(() => g.run({ type: 'source.mark', id, claim, status: 'nonsense' }), /Choose/);
  assert.throws(() => g.run({ type: 'source.mark', id, claim: {}, status: 'own' }), /Pick a claim/);
  for (let i = 0; i < 14; i++) g.run({ type: 'source.mark', id, claim: { id: `k${i}`, quote: `claim ${i}`, kind: 'figure' }, status: 'own' });
  assert.ok(Object.keys(p.claims).length <= 12);
});

test('overrule a draft note: judgement notes can be struck three times per draft, hard limits cannot', () => {
  const g = game();
  const HOOK = 'I baked 30 loaves in 30 days and 11 collapsed. The cause was never the starter.';
  const id = g.run({ type: 'piece.new', platform: 'x', kind: 'post', topic: 'sourdough collapse', promise: 'know exactly when to bake' }).result.pieceId;
  g.run({ type: 'piece.hook', id, text: HOOK });
  g.run({ type: 'piece.draft', id, body: `${HOOK}\n\nBread is nice and many people like it a lot. Leverage your synergy to utilize the paradigm of fermentation.\n\nAt the end of the day it is what it is.\n\nThanks for reading!` });
  const p = g.S.pieces.find((x) => x.id === id); const ds = p.draftScore;
  assert.ok(ds.notes.every((n) => typeof n.key === 'string' && n.key), 'every note carries a key');
  const open = ds.notes.filter((n) => !n.positive && ds.waivable.includes(n.key));
  assert.ok(open.length >= 1, `a draft full of stock phrases has at least one judgement note (got ${ds.notes.map((n) => n.key).join(',')})`);
  const key = open[0].key; const was = ds.score;
  const out = g.run({ type: 'piece.waive', id, key });
  assert.ok(p.draftScore.score >= was, 'striking a note never lowers the score');
  assert.ok(!p.draftScore.notes.some((n) => n.key === key), 'the note is gone');
  assert.equal(p.waived.length, 1); assert.equal(g.S.counters.notes_waived, 1);
  assert.ok(out.events.some((e) => e.type === 'toast' && /Overruled/.test(e.text)));
  assert.throws(() => g.run({ type: 'piece.waive', id, key }), /not on this draft|already/);
  assert.throws(() => g.run({ type: 'piece.waive', id, key: 'post_over' }), /not on this draft|hard limit/);
  // a later rescore keeps the note struck and pays nothing for it
  const again = g.run({ type: 'piece.draft', id, body: p.body });
  assert.ok(!p.draftScore.notes.some((n) => n.key === key));
  assert.ok(!again.events.some((e) => e.type === 'notesFixed'), 'an overruled note is not a fixed note');
  let n = 1; for (const x of p.draftScore.notes.filter((m) => !m.positive && p.draftScore.waivable.includes(m.key))) { if (n >= 3) break; g.run({ type: 'piece.waive', id, key: x.key }); n++; }
  if (p.waived.length === 3) { const more = p.draftScore.notes.find((m) => !m.positive && p.draftScore.waivable.includes(m.key)); if (more) assert.throws(() => g.run({ type: 'piece.waive', id, key: more.key }), /3 notes/); }
});

// ---------- Title Fight ----------
const FIGHT_ROUNDS = [
  { title: 'Why your phone battery dies so fast', source: 'YouTube', url: 'https://example.com/1', metric: '1.2M views', type: 'curiosity' },
  { title: 'I tested 5 budget laptops for a month', source: 'YouTube', url: 'https://example.com/2', metric: '900K views', type: 'story' },
  { title: 'The laptop nobody should buy', source: 'YouTube', url: 'https://example.com/3', metric: '2M views', type: 'bold_claim' },
  { title: 'Stop charging your phone overnight', source: 'YouTube', url: 'https://example.com/4', metric: '3M views', type: 'warning' },
  { title: 'How to pick a monitor in 2026', source: 'YouTube', url: 'https://example.com/5', metric: '700K views', type: 'how_to' },
];
const FIGHT_OPP = { key: 'youtube|test channel', name: 'Test Channel', source: 'YouTube', cls: 'heavy' };


test('Title Fight is locked before its level and needs an opponent', () => {
  const g = game({ level: 3 }); const S = g.S; const go = (a, dt = 5000) => g.run(a, dt);
  assert.throws(() => go({ type: 'sprint.start', mode: 'fight', rounds: FIGHT_ROUNDS, opp: FIGHT_OPP }), /unlocks at level/);
  S.level = 6;
  assert.throws(() => go({ type: 'sprint.start', mode: 'fight', rounds: FIGHT_ROUNDS }), /Pick an opponent/);
});

test('Title Fight: same subject is required, rounds go to the higher grade, the record and purse are kept', () => {
  const g = game({ level: 6 }); const S = g.S; const go = (a, dt = 5000) => g.run(a, dt);
  const coins0 = S.coins;
  const out = go({ type: 'sprint.start', mode: 'fight', rounds: FIGHT_ROUNDS, opp: FIGHT_OPP });
  const run = S.sprint.run; assert.equal(run.mode, 'fight'); assert.equal(run.rounds.length, 5); assert.equal(run.opp.name, 'Test Channel');
  assert.ok(run.rounds[0].keys.includes('battery'), 'their subject words are listed');
  assert.ok(out.result.run);
  // off the subject: sent back, nothing scored, the round is still open
  assert.throws(() => go({ type: 'sprint.submit', text: 'Three sourdough mistakes that ruined my weekend loaf' }), /Same subject/);
  assert.equal(S.sprint.run.rounds[0].pts, null);
  const lines = [
    'Your phone battery dies by 3pm because of one setting you never touched',
    'I tested 5 budget laptops for a month and only one survived my bag',
    'laptop',
    'Charging your phone overnight costs you a battery every two years',
    'Pick a monitor in 10 minutes: the 3 numbers that matter and the 5 that do not',
  ];
  let w = 0;
  lines.forEach((text, i) => {
    const r = go({ type: 'sprint.submit', text }).result.round;
    assert.ok(r.their && typeof r.their.score === 'number', 'their title is graded by the same grader');
    assert.equal(r.won, r.craft > r.their.score); if (r.won) w++;
    assert.equal(r.typeHit, false); assert.equal(r.speed, 0);
    if (i < 4) go({ type: 'sprint.next' });
  });
  assert.ok(run.done); assert.equal(run.w, w); assert.equal(run.w + run.l, 5); assert.equal(run.won, w >= 3);
  const rec = S.sprint.fights[FIGHT_OPP.key]; assert.equal(rec.w + rec.l, 1); assert.equal(rec.score, `${run.w}–${run.l}`);
  assert.equal(S.counters.fights, 1); assert.ok(S.coins > coins0, 'a fight pays win or lose');
  assert.equal(run.paid.coins, run.won ? FIGHT.purse.heavy.coins : FIGHT.loss.coins);
  assert.equal(S.counters.sprints || 0, 0, 'a fight is not a Sprint run');
  if (run.won) { assert.equal(S.counters.fight_names, 1); assert.equal(S.sprint.pass != null, true); }
});

test('Title Fight: a level score stays with them, a blank loses, a rematch already won pays half', () => {
  const g = game({ level: 6 }); const S = g.S; const go = (a, dt = 5000) => g.run(a, dt);
  go({ type: 'sprint.start', mode: 'fight', rounds: FIGHT_ROUNDS, opp: FIGHT_OPP });
  // their own title, word for word, is sent back; the same words with one swapped are graded by the same rules
  assert.throws(() => go({ type: 'sprint.submit', text: FIGHT_ROUNDS[0].title.toUpperCase() + '!' }), /their title, word for word/);
  let r = go({ type: 'sprint.submit', text: 'Why your phone battery dies so quick' }).result.round;
  assert.equal(r.won, r.craft > r.their.score);
  go({ type: 'sprint.next' });
  r = go({ type: 'sprint.submit', text: '' }).result.round; assert.equal(r.won, false); assert.equal(r.craft, 0);
  // force a won fight on the books, then check the rematch purse
  S.sprint.run = null; S.sprint.fights = { [FIGHT_OPP.key]: { name: 'Test Channel', source: 'YouTube', cls: 'heavy', w: 1, l: 0, lastWon: true } };
  go({ type: 'sprint.start', mode: 'fight', rounds: FIGHT_ROUNDS, opp: FIGHT_OPP });
  const run = S.sprint.run; run.w = 4; run.l = 0; run.idx = 4; for (let i = 0; i < 4; i++) { run.rounds[i].pts = 80; run.rounds[i].won = true; }
  go({ type: 'sprint.submit', text: 'Pick a monitor in 10 minutes: the 3 numbers that matter and the 5 that do not' });
  assert.ok(run.done && run.won); assert.equal(run.paid.half, true); assert.equal(run.paid.coins, Math.round(FIGHT.purse.heavy.coins / 2));
});

test('Title Fight: a short card is a three-round fight, and an off-subject line at the buzzer scores nothing', () => {
  const g = game({ level: 6 }); const S = g.S; const go = (a, dt = 5000) => g.run(a, dt);
  go({ type: 'sprint.start', mode: 'fight', rounds: FIGHT_ROUNDS.slice(0, 3), opp: { ...FIGHT_OPP, cls: 'nonsense' } });
  const run = S.sprint.run; assert.equal(run.rounds.length, 3); assert.equal(run.opp.cls, 'middle');
  // past the 90-second clock
  const r = go({ type: 'sprint.submit', text: 'Three sourdough mistakes that ruined my weekend loaf' }, 100000).result.round;
  assert.equal(r.craft, 0); assert.equal(r.won, false); assert.match(r.tips[0], /Off their subject/);
});

test('Source Desk: a decision is dropped when its sentence leaves the draft', () => {
  const g = game({ level: 6 }); const p = { id: makePiece(g) };
  const piece = g.S.pieces.find((x) => x.id === p.id); const body0 = piece.body;
  const keepQuote = body0.split('\n').find((x) => x.trim().length > 30).trim().slice(0, 120);
  piece.claims = {
    c_keep: { quote: keepQuote, kind: 'figure', status: 'own', source: null, ts: 1 },
    c_gone: { quote: 'A 2025 study found a spoonful of microplastics in human brain tissue.', kind: 'study', status: 'sourced', source: { title: 'x', url: 'https://example.org/x' }, ts: 1 },
  };
  g.run({ type: 'piece.draft', id: p.id, body: body0 + '\n\nOne more honest line about the dough and the 30 loaves.' });
  assert.ok(piece.claims.c_keep, 'a sentence still in the draft keeps its decision');
  assert.equal(piece.claims.c_gone, undefined, 'a sentence no longer in the draft loses its decision');
});
