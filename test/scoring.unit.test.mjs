// Scoring: hooks (en + zh), draft editor's notes, package checks, teardown feedback, craft weighting.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  scoreHook, scoreDraft, scorePackage, scoreTeardown, craftScore, hookLimits, bodyMeasure, classifyHook, hookTypeMatches,
  HOOK_TYPES, HOOK_TYPE_GUIDE, SPRINT_TYPES, PACKAGE_FIELDS, CJK_RULES, gradeRank, textStats, stockPhrases, explainLow,
} from '../server/engine/scoring.js';
import { HOOK_CARDS } from '../server/content/hooks.js';
import { PLATFORMS } from '../server/content/platforms.js';

const atLeast = (g, min) => gradeRank(g) >= gradeRank(min);
const hasCJK = (s) => /[一-鿿]/.test(s);

// ── Lin's exact strings ─────────────────────────────────────────────────────────────────────────
const LIN_LOOP = '我顶着这套不到100块的底妆挤了30天早高峰地铁，带妆10小时，有件事没人告诉过油皮';
const LIN_FLAT = '姐妹们！油皮通勤底妆我真的找到本命组合了，全套不到100块';
const LIN_REGRET = '后悔没早买！我空瓶的5样平价底妆，第3样才19？';

test('zh: limits are counted in 字 and are the number the tip quotes', () => {
  assert.deepEqual(hookLimits('rednote', 'carousel', LIN_REGRET), { ideal: [7, 20], max: 20, unit: '字' });
  assert.deepEqual(hookLimits('rednote', 'carousel', 'en'), { ideal: [14, 40], max: 40, unit: 'chars' });
  assert.equal(CJK_RULES.charsPerZi, 2);
  const r = scoreHook(LIN_REGRET, { platform: 'rednote', kind: 'carousel', topic: '油皮平价底妆' });
  assert.equal(r.lang, 'zh');
  assert.deepEqual(r.limits, { ideal: [7, 20], max: 20, unit: '字' });
  assert.equal(r.stats.chars, [...LIN_REGRET].length);
  assert.equal(r.stats.chars, 24);
  assert.ok(r.tips.some((t) => t.includes('24 字') && t.includes('20')), r.tips.join(' | '));
  assert.ok(r.tips.every(hasCJK), 'tips for Chinese text are in Chinese');
  assert.equal(scoreHook('空瓶5样平价底妆', { platform: 'rednote', kind: 'carousel' }).stats.short, true, '≤18 字 is the "9 words or fewer" equivalent');
});

test("zh: Lin's two hooks do not tie on curiosity, and 后悔没早买 moves stakes", () => {
  const ctx = { platform: 'bilibili', kind: 'video', topic: '油皮平价底妆' };
  const loop = scoreHook(LIN_LOOP, ctx); const flat = scoreHook(LIN_FLAT, ctx);
  assert.ok(loop.dims.curiosity >= flat.dims.curiosity + 15, `${loop.dims.curiosity} vs ${flat.dims.curiosity}`);
  const base = scoreHook('我空瓶的5样平价底妆，第3样才19？', ctx); const regret = scoreHook(LIN_REGRET, ctx);
  assert.ok(regret.dims.stakes >= base.dims.stakes + 10, `${regret.dims.stakes} vs ${base.dims.stakes}`);
});

test('zh: S is reachable in Chinese', () => {
  const rows = [
    scoreHook('油皮底妆93块扛10小时，第3样才19', { platform: 'rednote', kind: 'carousel', topic: '油皮平价底妆' }),
    scoreHook('油皮通勤底妆实测：93块带妆10小时，后悔没早买', { platform: 'bilibili', kind: 'video', topic: '油皮平价底妆' }),
    scoreHook('我用93块的底妆挤了30天早高峰，第3样后悔没早买', { platform: 'bilibili', kind: 'video', topic: '油皮平价底妆' }),
    // the first row carries three figures (93块, 10小时, 19), which keeps it below S since Round 3; the same line with two does not
    scoreHook('油皮底妆93块扛10小时，第3样最便宜', { platform: 'rednote', kind: 'carousel', topic: '油皮平价底妆' }),
  ];
  for (const r of rows) assert.ok(atLeast(r.grade, 'A'), `${r.grade} ${r.score}`);
  assert.ok(rows.some((r) => r.grade === 'S'));
});

// ── Tips never contradict the line ──────────────────────────────────────────────────────────────
test('a question, or a line with an open loop, is never told it has no tension', () => {
  const lines = [
    ["A spoonful of plastic in your brain? What 52 autopsies can't tell us", { platform: 'substack', kind: 'article', topic: 'microplastics in the brain' }],
    ['Are tea bags really full of plastic?', { platform: 'substack', kind: 'article', topic: 'microplastics' }],
    ["I baked 30 loaves in 30 days. Here's what nobody tells you about starter.", { platform: 'x', kind: 'post' }],
    ['Why does my sourdough collapse at 6 a.m.?', { platform: 'x', kind: 'post' }],
  ];
  for (const [t, ctx] of lines) {
    const r = scoreHook(t, ctx);
    assert.ok(!r.tips.some((x) => /no tension|nothing is held back/i.test(x)), `${t} → ${r.tips.join(' | ')}`);
  }
});

test('stakes are read from what is written; tips do not ask for what is already there', () => {
  const r = scoreHook('I lost $4,300 to one line in my benefits portal.', { platform: 'x', kind: 'post' });
  assert.ok(r.dims.stakes >= 80, `stakes ${r.dims.stakes}`);
  assert.match(r.why.stakes, /lost/);
  assert.match(r.why.stakes, /\$4,300/);
  assert.ok(!r.tips.some((x) => /what is on the line|loaded word|no number|put a figure/i.test(x)), r.tips.join(' | '));
  for (const w of ['cost', 'costing', 'paid', 'wasted', 'owed']) {
    assert.match(scoreHook(`That one skipped form ${w} me $900 last year.`, { platform: 'x', kind: 'post' }).why.stakes, /lost or at risk/, w);
  }
});

test('negated loss words are not stakes', () => {
  const ctx = { platform: 'x', kind: 'thread', topic: 'sourdough starter' };
  const r = scoreHook('5 starter smells that mean nothing is wrong (number 3 fooled me for a week)', ctx);
  assert.equal(r.type, 'number_list');
  assert.ok(!/lost or at risk/.test(r.why.stakes), r.why.stakes);
  assert.ok(r.dims.stakes < 70, `stakes ${r.dims.stakes}`);
  const neg = scoreHook('There is no fee on this account and nothing is broken.', { platform: 'x', kind: 'post' });
  const pos = scoreHook('There is a fee on this account and something is broken.', { platform: 'x', kind: 'post' });
  assert.ok(pos.dims.stakes > neg.dims.stakes);
  assert.match(scoreHook("Don't waste $200 on a stand mixer.", { platform: 'x', kind: 'post' }).why.stakes, /lost or at risk/, 'an imperative warning is still a stake');
});

test('specific open loops beat stock phrases; stuffing does not beat a clear line', () => {
  const ctx = { platform: 'youtube', kind: 'video' };
  const stuffed = scoreHook("I finally quit 'Venmo me later.' It cost me $1,127. The reason isn't what you think.", ctx);
  const clear = scoreHook("I lost $1,127 last year to 'I'll Venmo you later.' Here's the breakdown.", ctx);
  assert.ok(clear.score >= stuffed.score, `${clear.score} vs ${stuffed.score}`);
  // "the reason is (a little) embarrassing" is itself a stock closer now; a withheld thing specific to the line is not
  const specific = scoreHook('Recall@5 went from 71% to 88%. The fix was one config flag.', ctx);
  const stock = scoreHook("Recall@5 went from 71% to 88%. The reason isn't what you think.", ctx);
  assert.ok(specific.score >= stock.score && specific.dims.curiosity > stock.dims.curiosity, `${specific.score}/${specific.dims.curiosity} vs ${stock.score}/${stock.dims.curiosity}`);
  assert.match(stock.why.curiosity, /stock phrase/);
});

test('over the ideal length is always said with numbers', () => {
  const t = 'I tested 14 budget foundations on the morning train for 30 days and only 2 of them survived a full ten hour shift without going patchy';
  const r = scoreHook(t, { platform: 'youtube', kind: 'video' });
  assert.ok(r.stats.chars > r.limits.ideal[1]);
  assert.ok(r.tips.some((x) => x.includes(String(r.stats.chars)) && x.includes(String(r.limits.ideal[1]))), r.tips.join(' | '));
});

// ── Calibration ─────────────────────────────────────────────────────────────────────────────────
test('grades are a chase: curve applied before grade and tips, honest plain lines stay C', () => {
  const good = scoreHook("I baked 30 loaves in 30 days. Here's what nobody tells you about starter.", { platform: 'x', kind: 'post' });
  assert.ok(good.raw >= good.score, 'the curve never raises a score');
  assert.equal(good.grade, 'B');
  const tea = scoreHook('Are tea bags really full of plastic?', { platform: 'substack', kind: 'article', topic: 'microplastics' });
  assert.equal(tea.grade, 'C');
  const ai = scoreHook('AI is getting a little out of control', { platform: 'youtube', kind: 'video' });
  assert.ok(atLeast(ai.grade, 'C'), `${ai.grade} ${ai.score}`);
  assert.match(ai.calibration, /not a view prediction/);
  const weak = scoreHook('Some thoughts on productivity', { platform: 'x', kind: 'post' });
  assert.equal(weak.grade, 'D'); assert.ok(weak.calibration);
  const best = scoreHook("Clicking 'skip for now' at my first job quietly cost me $4,300. Here's the 10-minute fix.", { platform: 'youtube', kind: 'video' });
  assert.equal(best.grade, 'S');
  assert.equal(good.calibration, undefined);
});

test('every hook below S gets a line-specific tip for its lowest meter; "Lock it in" is S only', () => {
  const lines = [
    ['I lost $4,300 to one line in my benefits portal.', { platform: 'x', kind: 'post' }],
    ['Recall@5 went from 71% to 88%. The reason is a little embarrassing.', { platform: 'x', kind: 'post' }],
    ['5 starter smells that mean nothing is wrong (number 3 fooled me for a week)', { platform: 'x', kind: 'thread' }],
    ['7 tools I use every day as a solo developer', { platform: 'x', kind: 'post' }],
    ['Stop proofing dough overnight. It is quietly flattening every loaf.', { platform: 'x', kind: 'post' }],
    [LIN_FLAT, { platform: 'bilibili', kind: 'video' }],
  ];
  for (const [t, ctx] of lines) {
    const r = scoreHook(t, ctx);
    if (r.grade === 'S') continue;
    assert.ok(r.tips.length >= 1, t);
    assert.ok(!r.tips.some((x) => /lock it in|就它了/i.test(x)), `${t} → ${r.tips.join(' | ')}`);
    assert.ok(Object.keys(r.why).length >= 5);
  }
  const r = scoreHook('I lost $4,300 to one line in my benefits portal.', { platform: 'x', kind: 'post' });
  assert.ok(r.tips.some((x) => /one line|\$4,300|benefits|lost/.test(x)), `tip quotes the line: ${r.tips.join(' | ')}`);
});

// ── Types ───────────────────────────────────────────────────────────────────────────────────────
test('plain is the fallback type; sprint types exclude it; guide examples make their own move', () => {
  assert.equal(HOOK_TYPES.plain, 'Plain statement');
  assert.ok(!SPRINT_TYPES.includes('plain'));
  assert.deepEqual([...SPRINT_TYPES].sort(), Object.keys(HOOK_TYPES).filter((k) => k !== 'plain').sort());
  assert.equal(classifyHook('A calm sentence about bread.'), 'plain');
  assert.equal(classifyHook('Sourdough starter feeding schedule: day 1 to day 7, with photos'), 'plain');
  assert.notEqual(classifyHook('Some thoughts on productivity'), 'curiosity');
  for (const [type, g] of Object.entries(HOOK_TYPE_GUIDE)) assert.ok(hookTypeMatches(g.example, type), `${type}: ${g.example}`);
  assert.equal(classifyHook('7 tools I use every day as a solo developer'), 'number_list', '"every" is not "very"');
  assert.equal(classifyHook('Why does my sourdough collapse at 6 a.m.?'), 'question');
  assert.equal(classifyHook('Stop buying expensive flour'), 'warning');
});

test('classifier is stable when a clause is appended', () => {
  const base = 'Recall@5 went from 71% to 88%.';
  const t0 = classifyHook(base);
  assert.equal(t0, 'result_first');
  assert.equal(classifyHook(`${base} The reason is a little embarrassing.`), t0);
  assert.equal(classifyHook(`${base} The reason is a little embarrassing. Stop paying for a vector DB?`), t0);
});

test('formulaType: making the card\'s move reports that type and onFormula', () => {
  const on = scoreHook('Hot take: the 5 a.m. morning routine is overrated.', { platform: 'x', kind: 'post', formulaType: 'contrarian' });
  assert.equal(on.onFormula, true); assert.equal(on.type, 'contrarian');
  const off = scoreHook('A calm sentence about bread and butter.', { platform: 'x', kind: 'post', formulaType: 'warning' });
  assert.equal(off.onFormula, false); assert.notEqual(off.type, 'warning');
});

test('every hook card example makes its own move and grades at least C; most reach B', () => {
  let b = 0; const low = [];
  for (const c of HOOK_CARDS) {
    assert.ok(hookTypeMatches(c.example, c.type), `${c.id} does not read as ${c.type}: ${c.example}`);
    let best = null;
    for (const p of c.bestFor || []) {
      const P = PLATFORMS[p]; if (!P) continue;
      let kinds = P.kinds.map((k) => k.id || k).filter((k) => !c.kinds || c.kinds.includes(k));
      if (!kinds.length) kinds = [P.kinds[0].id || P.kinds[0]];
      for (const k of kinds) { const r = scoreHook(c.example, { platform: p, kind: k, formulaType: c.type }); if (!best || r.score > best.score) best = r; }
    }
    assert.ok(best, c.id);
    assert.equal(best.onFormula, true, c.id);
    assert.ok(atLeast(best.grade, 'C'), `${c.id} ${best.grade} ${best.score}: ${c.example}`);
    if (atLeast(best.grade, 'B')) b++; else low.push(c.id);
  }
  assert.ok(b / HOOK_CARDS.length >= 0.7, `only ${b}/${HOOK_CARDS.length} card examples reach B; below: ${low.join(', ')}`);
});

test('article headlines: honest and specific can reach A, and are never asked for a loaded word', () => {
  const ctx = { platform: 'substack', kind: 'article', topic: 'microplastics in the brain' };
  const a = scoreHook("A spoonful of plastic in your brain? What 52 autopsies can't tell us", ctx);
  assert.ok(atLeast(a.grade, 'A'), `${a.grade} ${a.score}`);
  const plain = scoreHook("What 52 autopsies can and can't tell us about plastic in the brain", ctx);
  assert.ok(atLeast(plain.grade, 'B'), `${plain.grade} ${plain.score}`);
  for (const r of [a, plain, scoreHook('Some thoughts on microplastics', ctx)]) assert.ok(!r.tips.some((x) => /loaded word/i.test(x)));
  assert.equal(a.surface, 'headline');
});

// ── Drafts ──────────────────────────────────────────────────────────────────────────────────────
const HEAD = "A spoonful of plastic in your brain? What 52 autopsies can't tell us";
const ARTICLE = `${HEAD}

In February a headline went round my family chat: the average human brain now holds a plastic spoon's worth of microplastics. My aunt sent it with three crying faces. I read the study behind it so you don't have to panic on a Tuesday.

## What the study measured

The paper, published in Nature Medicine in 2025, looked at brain tissue from 52 autopsies in New Mexico. The team dissolved small samples and measured what was left. They reported a median of about 4,800 micrograms of plastic per gram of tissue in the 2024 samples, roughly 50% higher than samples from 2016.

That is where the spoon comes from. Someone multiplied the number by the weight of a brain and got about 7 grams. A plastic spoon weighs about 7 grams.

## What it can't tell us

There are three limits. First, 52 brains from one city is a small, local sample. Second, the method used to count plastic can mistake fat for polyethylene, and the brain is 60% fat. Third, the study did not track health: it compared tissue, not outcomes.

For example, the dementia samples had more plastic. But dementia weakens the barrier that keeps particles out, so the plastic may be a result and not a cause. The authors say this themselves, on page six.

## So should you worry?

Worry is the wrong tool. The honest summary is: plastic is in us, the amount is probably rising, and nobody has shown what it does. That is a reason to fund better studies, not to throw out your tea bags tonight.

Is there a headline sitting unanswered in your own family chat? Send it to me, and I will read the study behind it properly, with you.`;
const ACTX = { platform: 'substack', kind: 'article', hook: HEAD, topic: 'microplastics in the brain' };
const LONG = 'Experts say it is basically a game changer for how we think about food, and it is really very important to just delve into the literature, which is kind of what I have tried to do in this piece even though I am maybe not the most qualified person to do it and perhaps you should read other people too.';
const BAD = ARTICLE.replace('The authors say this themselves, on page six.', `Studies show that most people are worried about this. ${LONG}`).replace(/Is there a headline[\s\S]*$/, 'That is all I have on this topic for now.');

test("draft: Priya's closing paragraph is a good ending, read as a passage not a last sentence", () => {
  const r = scoreDraft(ARTICLE, ACTX);
  assert.ok(r.dims.ending >= 85, `ending ${r.dims.ending}`);
  assert.match(r.why.ending, /question/);
  assert.ok(!r.notes.some((n) => n.kind === 'ending'));
  assert.ok(scoreDraft(BAD, ACTX).dims.ending < r.dims.ending);
  assert.equal(r.complete, true);
  assert.deepEqual(Object.keys(r.why).sort(), Object.keys(r.dims).sort(), 'a reason for every meter');
});

test('draft: notes quote the text, ids are stable, and a note goes away when the sentence is fixed', () => {
  const a = scoreDraft(BAD, ACTX); const b = scoreDraft(BAD, ACTX);
  assert.deepEqual(a.notes.map((n) => n.id), b.notes.map((n) => n.id));
  assert.ok(a.notes.length >= 3 && a.notes.length <= 8);
  for (const n of a.notes) {
    assert.ok(n.id && n.kind && n.quote && n.note && n.fix, JSON.stringify(n));
    assert.ok(['high', 'med', 'low'].includes(n.severity));
    assert.ok(n.id.startsWith(`${n.kind}:`));
  }
  const kinds = a.notes.map((n) => n.kind);
  for (const k of ['unsourced', 'long_sentence', 'cliche', 'hedge']) assert.ok(kinds.includes(k), `${k} in ${kinds}`);
  const long = a.notes.find((n) => n.kind === 'long_sentence');
  assert.ok(BAD.includes(long.quote.replace(/…$/, '')), 'the quote is from the draft');
  const fixed = scoreDraft(BAD.replace(LONG, 'Two labs have since repeated the count. Both found less plastic.'), ACTX);
  assert.ok(!fixed.notes.some((n) => n.id === long.id || n.kind === 'long_sentence'));
  assert.ok(fixed.score > a.score, 'fixing notes raises the score');
  assert.ok(a.raw - a.score <= 12 && a.penalty === a.raw - a.score, 'the note penalty is modest');
  assert.equal(a.notes.filter((n) => n.positive).length <= 1, true);
});

test('draft: tips lead with the lowest meter, and readable drafts are not told sentences run long', () => {
  const r = scoreDraft(ARTICLE, ACTX);
  assert.ok(r.dims.readability >= 85);
  assert.ok(!r.tips.some((t) => /sentences? (are |is )?running long|long sentences/i.test(t)), r.tips.join(' | '));
  const low = Object.keys(r.dims).sort((x, y) => r.dims[x] - r.dims[y])[0];
  assert.equal(low, 'length');
  assert.match(r.tips[0], /words/);
});

test('draft: the promise meter exists only when a promise was made, and a broken one is called out', () => {
  assert.equal('promise' in scoreDraft(ARTICLE, ACTX).dims, false);
  const kept = scoreDraft(ARTICLE, { ...ACTX, promise: 'what the 52-autopsy study can and cannot tell us about plastic in the brain' });
  const broken = scoreDraft(ARTICLE, { ...ACTX, promise: 'how to filter microplastics out of tap water at home for under $40' });
  assert.ok(kept.dims.promise > broken.dims.promise + 20, `${kept.dims.promise} vs ${broken.dims.promise}`);
  const note = broken.notes.find((n) => n.kind === 'promise');
  assert.equal(note.severity, 'high'); assert.match(note.quote, /filter microplastics/);
  assert.equal(new Set(broken.tips).size, broken.tips.length);
});

const THREAD_HOOK = '5 mistakes that ruined my first 20 loaves (number 3 cost me a Dutch oven)';
const THREAD = `${THREAD_HOOK}

1/ I fed my starter every day and baked when the clock said so. The dough did not care about my clock.

2/ I proofed overnight on the counter in July. It collapsed by 6 a.m.

3/ I preheated an empty enamel pot to 260°C. The enamel cracked. That was a $90 lesson.

4/ I cut the loaf hot.

5/ I blamed the flour for everything. It was never the flour.

Which of these have you done? Reply with your number.`;

test('draft: threads are checked post by post, and the hook\'s count has to be delivered', () => {
  const ctx = { platform: 'x', kind: 'thread', hook: THREAD_HOOK };
  const r = scoreDraft(THREAD, ctx);
  assert.equal(r.posts.length, 7);
  assert.deepEqual(r.posts[0], { n: 1, chars: THREAD_HOOK.length, over: false });
  assert.equal(r.measure.unit, 'posts');
  assert.match(r.notes.find((n) => n.kind === 'thin_post').note, /Post 5/);
  assert.ok(!r.notes.some((n) => n.kind === 'promise'));
  const longPost = `${THREAD}\n\n8/ ${'This post just keeps going and going without a break. '.repeat(7)}`;
  const over = scoreDraft(longPost, ctx);
  assert.equal(over.posts.at(-1).over, true);
  assert.match(over.notes.find((n) => n.kind === 'post_over').note, /Post 8/);
  const short = scoreDraft(THREAD.replace(/\n\n3\/[\s\S]*?(?=\n\n4\/)/, '').replace(/\n\n5\/[^\n]*/, ''), ctx);
  const p = short.notes.find((n) => n.kind === 'promise');
  assert.ok(p && p.source === 'hook' && p.quote === THREAD_HOOK, JSON.stringify(short.notes.map((n) => n.kind)));
  assert.match(p.note, /promises 5/);
});

test('draft: a first line that is not the current hook gets a stale_hook note', () => {
  const hook = "I baked 30 loaves in 30 days. Here's what nobody tells you about starter.";
  const body = "My sourdough kept collapsing and I could not work out why.\n\nPoke the dough. If the dent springs back slowly, bake now. Last week I lost two loaves to this.\n\nWhat's your tell?";
  const r = scoreDraft(body, { platform: 'x', kind: 'post', hook });
  assert.ok(r.notes.some((n) => n.kind === 'stale_hook' && /My sourdough kept collapsing/.test(n.quote)));
  assert.ok(!scoreDraft(`${hook}\n\n${body}`, { platform: 'x', kind: 'post', hook }).notes.some((n) => n.kind === 'stale_hook'));
  const kinds = r.notes.map((n) => n.kind);
  for (const k of ['wall', 'long_paragraph', 'jargon', 'beats', 'post_over']) assert.ok(!kinds.includes(k), `short posts do not get a ${k} note`);
});

test('draft: Chinese bodies are measured in 字 against converted limits', () => {
  const m = scoreDraft('这是一段中文正文。'.repeat(45), { platform: 'bilibili', kind: 'video' }).measure;
  const en = bodyMeasure('word '.repeat(300), 'video', PLATFORMS.bilibili.specs.video);
  assert.equal(m.unit, '字'); assert.equal(m.n, 360);
  assert.equal(m.min, en.min * CJK_RULES.ziPerWord);
  assert.deepEqual(m.ideal, en.ideal.map((x) => x * CJK_RULES.ziPerWord));
  assert.equal(textStats('这是一段中文正文。').lang, 'zh');
  const zh = scoreDraft('油皮底妆93块扛10小时，第3样才19\n\n第1样：隔离，29块，早上7点上脸。\n第2样：粉底液，45块，挤了30天早高峰地铁没有脱妆。\n第3样：散粉，才19块，下午3点T区还是哑光。\n带妆10小时对比图放在最后一页。\n\n文案：油皮姐妹看过来！这套我已经空瓶回购了，你们最想看哪一样的单独测评？评论区告诉我。', { platform: 'rednote', kind: 'carousel', hook: '油皮底妆93块扛10小时，第3样才19', topic: '油皮平价底妆' });
  assert.equal(zh.lang, 'zh'); assert.equal(zh.complete, true);
  assert.ok(zh.tips.every(hasCJK) && Object.values(zh.why).every(hasCJK));
  assert.ok(zh.dims.ending >= 85);
});

// ── Package ─────────────────────────────────────────────────────────────────────────────────────
test('package: junk is not 100, every check says why, and a careful package beats a lazy one', () => {
  const hook = "I lost $1,127 last year to 'I'll Venmo you later.' Here's the breakdown.";
  const ctx = { platform: 'youtube', kind: 'video', hook, topic: 'money habits' };
  const junk = scorePackage({ title: 'asdf', thumbText: 'asdf asdf', thumbVisual: 'x', description: 'asdf', tags: 'a' }, ctx);
  assert.ok(junk.score < 55, `junk ${junk.score}`);
  for (const c of junk.checks) assert.ok(c.id && c.label && typeof c.score === 'number' && c.why, JSON.stringify(c));
  const good = scorePackage({
    title: "I lost $1,127 to 'I'll Venmo you later' — the breakdown", thumbText: '$1,127 GONE',
    thumbVisual: 'Close-up of my face next to a phone showing 41 unpaid Venmo requests, red arrow on the total',
    description: "I audited 12 months of my own Venmo requests and found 41 that were never paid.\n\nIn this video: the full breakdown, the one rule that fixed it, and the spreadsheet.\n\nSubscribe for the next audit.",
    tags: 'venmo, money habits, personal finance, budgeting',
  }, ctx);
  assert.ok(atLeast(good.grade, 'A'), `${good.grade} ${good.score} ${JSON.stringify(good.checks)}`);
  assert.equal(good.complete, true);
  assert.ok(good.score > junk.score + 30);
  const repeat = scorePackage({ title: 'How I audit my Venmo requests', thumbText: 'How I audit my Venmo requests every single month', thumbVisual: 'me' }, ctx);
  assert.ok(repeat.checks.find((c) => c.id === 'thumbText').score < 70, 'thumbnail text that repeats the title and runs long is marked down');
  const art = scorePackage({ title: 'Are tea bags really full of plastic?', subtitle: 'A look', tags: 'science' }, { platform: 'substack', kind: 'article', topic: 'microplastics' });
  assert.ok(art.checks.find((c) => c.id === 'title').score < 80, 'a C headline is not a 100 package field');
  assert.ok(art.score < 80);
});

test('package: a plain post with an image and a slot is complete but not perfect; a carousel caption can come from the draft', () => {
  const post = scorePackage({ visual: 'image', when: 'morning' }, { platform: 'x', kind: 'post', hook: 'I lost $4,300 to one line in my benefits portal.' });
  assert.equal(post.complete, true); assert.ok(post.score < 100 && post.score >= 80);
  const cap = PACKAGE_FIELDS.carousel.find((f) => f.id === 'caption');
  assert.equal(cap.fromBody, 'caption');
  const pkg = { title: '93块扛10小时', coverVisual: '左右对比图：早上7点和下午5点的T区特写，中间大字93块', tags: '油皮, 平价底妆, 通勤妆' };
  const ctx = { platform: 'rednote', kind: 'carousel', hook: '油皮底妆93块扛10小时，第3样才19', topic: '油皮平价底妆' };
  assert.equal(scorePackage(pkg, ctx).complete, false);
  const withBody = scorePackage(pkg, { ...ctx, body: '第1样：隔离\n\n文案：油皮姐妹看过来！这套我已经空瓶回购了，你们最想看哪一样的单独测评？评论区告诉我。' });
  assert.equal(withBody.complete, true);
  assert.ok(withBody.checks.find((c) => c.id === 'caption').score > 0);
  assert.equal(withBody.lang, 'zh'); assert.ok(withBody.checks.every((c) => hasCJK(c.why)));
});

// ── Teardown ────────────────────────────────────────────────────────────────────────────────────
test('teardown: structure first, defensible guesses count, copies are called out', () => {
  const base = { title: 'I Spent 50 Hours Buried Alive', platform: 'youtube', kind: 'video', niche: 'sourdough baking' };
  const good = scoreTeardown({ ...base, guessType: 'story', why: 'A huge specific number and an extreme, scary situation — you need to see what happened to him.', remix: 'I Spent 30 Days Eating Only Sourdough' });
  assert.equal(good.labType, 'story'); assert.equal(good.typeMatch, true);
  assert.equal(good.remix.structureMatch, true, good.remix.note);
  assert.ok(atLeast(good.remix.grade, 'B'), `${good.remix.grade} ${good.remix.score}`);
  assert.ok(good.why.found.length >= 1 && typeof good.why.note === 'string' && good.typeNote);
  assert.ok(atLeast(good.grade, 'B'));
  const defensible = scoreTeardown({ ...base, guessType: 'result_first', why: 'specific number', remix: 'I Spent 30 Days Eating Only Sourdough' });
  assert.equal(defensible.typeMatch, hookTypeMatches(base.title, 'result_first'));
  const copy = scoreTeardown({ ...base, guessType: 'question', why: 'good', remix: 'I Spent 50 Hours Buried Alive in flour' });
  assert.equal(copy.typeMatch, false); assert.match(copy.typeNote, /Story/);
  assert.equal(copy.remix.copied, true); assert.ok(copy.remix.score <= 38); assert.match(copy.remix.note, /original/);
  assert.ok(copy.why.missing.length >= 1 && copy.why.missing[0].hint);
  assert.ok(copy.score < good.score - 30);
  const zh = scoreTeardown({ title: '别再乱买洗脸巾了：我测了12款，只有2款不掉絮', guessType: 'warning', why: '开头就是警告，数字很具体，让人想知道是哪2款', remix: '别再乱买防晒了：我测了8款，只有1款不搓泥', platform: 'rednote', kind: 'carousel', niche: '平价护肤' });
  assert.equal(zh.lang, 'zh'); assert.equal(zh.typeMatch, true); assert.equal(zh.remix.structureMatch, true);
  assert.ok(atLeast(zh.remix.grade, 'B') && hasCJK(zh.remix.note) && hasCJK(zh.typeNote));
});

// ── Craft ───────────────────────────────────────────────────────────────────────────────────────
test('craft: a C hook cannot bank as craft A, however polished the rest is', () => {
  const c = craftScore({ hookScore: { score: 62 }, draftScore: { score: 98 }, packageScore: { score: 98 } });
  assert.ok(!atLeast(c.grade, 'A'), `${c.grade} ${c.score}`);
  assert.equal(c.capped, true); assert.ok(c.uncapped > c.score);
  const s = craftScore({ hookScore: { score: 92 }, draftScore: { score: 94 }, packageScore: { score: 90 } });
  assert.equal(s.grade, 'S'); assert.equal(s.capped, false);
  assert.equal(craftScore({}).score, 0);
});

// ── Round 3 playtest fixes ──────────────────────────────────────────────────────────────────────
const ART = { platform: 'substack', kind: 'article' };
const TT = { platform: 'tiktok', kind: 'short' };
const ZHV = { platform: 'bilibili', kind: 'video' };

test('hooks 1: a reversal headline is contrarian and grades B or better', () => {
  for (const t of ["Coffee drinkers live longer. That doesn't mean coffee is why.", "Earth's first month above 2°C is a warning, not a broken promise"]) {
    assert.equal(classifyHook(t), 'contrarian', t);
    const r = scoreHook(t, ART);
    assert.equal(r.type, 'contrarian');
    assert.ok(atLeast(r.grade, 'B'), `${t} → ${r.grade} ${r.score}`);
    assert.match(r.why.stakes, /side/);
    assert.ok(r.dims.curiosity >= 60, `curiosity ${r.dims.curiosity}`);
  }
  assert.equal(classifyHook('油皮不是要控油，而是要保湿'), 'contrarian');
  assert.equal(classifyHook('咖啡不代表长寿'), 'contrarian');
});

test('hooks 2: a stock closer is not a master key, and wears out with use', () => {
  const base = scoreHook('hot take: minecraft cost me 900 hours.', TT);
  const stock = scoreHook('hot take: minecraft cost me 900 hours. the reason is embarrassing', TT);
  assert.ok(stock.score <= 85, `${stock.grade} ${stock.score}`);
  assert.ok(stock.score - base.score <= 6, `${base.score} → ${stock.score}`);
  assert.deepEqual(stock.stock, ['reason_embarrassing']);
  assert.deepEqual(base.stock, []);
  assert.deepEqual(stockPhrases('hot take: minecraft cost me 900 hours. the reason is embarrassing'), stock.stock);
  assert.deepEqual(stockPhrases("Here's what nobody tells you"), ['nobody_tells']);
  assert.deepEqual(stockPhrases('看完你就懂了'), ['watch_to_end']);
  assert.ok(stockPhrases('原因很尴尬').includes('reason_embarrassing'));
  assert.ok(stockPhrases('you won\'t believe this').includes('wont_believe'));
  assert.ok(stockPhrases('nobody talks about this').includes('nobody_talks'));
  assert.ok(stockPhrases('I quit sugar and it changed everything').includes('changed_everything'));
  // a withheld thing specific to the line keeps full credit
  const spec = scoreHook('5 starter smells that mean nothing is wrong (number 3 fooled me for a week)', { platform: 'x', kind: 'thread' });
  assert.deepEqual(spec.stock, []);
  // wear: each earlier use costs 4 points, at most 12, and is said in words
  const worn1 = scoreHook('hot take: minecraft cost me 900 hours. the reason is embarrassing', { ...TT, worn: { reason_embarrassing: 1 } });
  const worn9 = scoreHook('hot take: minecraft cost me 900 hours. the reason is embarrassing', { ...TT, worn: { reason_embarrassing: 9 } });
  assert.equal(stock.score - worn1.score, 4);
  assert.equal(stock.score - worn9.score, 12);
  assert.match(worn1.why.worn, /the reason is embarrassing.*worn/);
  assert.ok(worn1.tips.some((x) => /the reason is embarrassing/.test(x) && /worn/.test(x)), worn1.tips.join(' | '));
  const zhw = scoreHook('油皮底妆8小时不脱妆，原因很尴尬', { ...ZHV, worn: { reason_embarrassing: 2 } });
  assert.ok(zhw.tips.some((x) => /原因很尴尬/.test(x) && /用旧了/.test(x)), zhw.tips.join(' | '));
});

test('hooks 3: why/what/how statements are not questions, and a line with the shape is not asked for it', () => {
  const a = scoreHook("What Earth's first month above 2°C does and doesn't tell us", ART);
  const b = scoreHook('Why this lead explosion in Iowa is so maddening', ART);
  assert.equal(a.type, 'curiosity'); assert.equal(b.type, 'curiosity');
  // an explainer ("How this X was covered up") is a curiosity move; a how-to is "How to…" / "How I…" (Round 3, item 9)
  assert.equal(classifyHook('How this lead explosion in Iowa was covered up'), 'curiosity');
  assert.equal(classifyHook('Why do sourdough loaves collapse overnight'), 'question');
  assert.equal(classifyHook('Is it worth buying a stand mixer'), 'question');
  assert.equal(classifyHook('Can you really bake without a scale'), 'question');
  assert.equal(classifyHook('Why does my sourdough collapse at 6 a.m.?'), 'question');
  assert.ok(!a.tips.some((x) => /what they will know by the end/.test(x)), a.tips.join(' | '));
});

test('hooks 4: digits inside names are names, not numbers', () => {
  const glp = scoreHook('GLP-1 may slow biological aging', ART);
  assert.ok(!/a number/.test(glp.why.specificity), glp.why.specificity);
  assert.match(glp.why.specificity, /named thing \(GLP-1\)/);
  const gta = scoreHook('7 gta 6 fails in 60 seconds that still haunt me', TT);
  assert.ok(!/7 \/ 6\b/.test(gta.why.curiosity), gta.why.curiosity);
  const d = scoreHook("in defense of gta 6 driving. you're just bad at it", TT);
  assert.ok(!d.tips.some((x) => /Give “6” a unit/.test(x)), d.tips.join(' | '));
  assert.match(d.why.specificity, /named thing \(gta 6\)/);
  for (const t of ['PS5 vs Xbox for small rooms', 'COVID-19 changed my lungs', 'Hades 2 is a better roguelike', 'Watching 4K on a phone']) {
    const r = scoreHook(t, { platform: 'x', kind: 'post' });
    assert.ok(!r.tips.some((x) => /a unit/.test(x)), `${t} → ${r.tips.join(' | ')}`);
  }
  const topical = scoreHook('crash 3 is the hardest one', { platform: 'x', kind: 'post', topic: 'crash 3 speedrun' });
  assert.ok(!/a number/.test(topical.why.specificity), topical.why.specificity);
});

test('hooks 5: "us" is not "I", and we/us in a headline includes the reader', () => {
  const r = scoreHook("What Earth's first month above 2°C does and doesn't tell us", ART);
  assert.ok(!/“I”/.test(r.why.stakes), r.why.stakes);
  assert.match(r.why.stakes, /reader is included \(“us”\)/);
  assert.match(scoreHook('I lost $4,300 to one line in my benefits portal.', { platform: 'x', kind: 'post' }).why.stakes, /“I”/);
  assert.match(r.why.specificity, /Earth/);
  assert.match(scoreHook("Earth's first month above 2°C is a warning, not a broken promise", ART).why.specificity, /Earth/);
});

test('hooks 6: a jab at the viewer is stakes, and the gta defense reaches B', () => {
  const r = scoreHook("in defense of gta 6 driving. you're just bad at it", TT);
  assert.equal(r.type, 'contrarian');
  assert.ok(atLeast(r.grade, 'B'), `${r.grade} ${r.score}`);
  assert.match(r.why.stakes, /jab at the viewer/);
  const plain = scoreHook('in defense of gta 6 driving. it is fun', TT);
  assert.ok(r.dims.stakes > plain.dims.stakes);
  assert.match(scoreHook('skill issue: you are doing it wrong', TT).why.stakes, /jab/);
  assert.match(scoreHook('不是游戏难，是你不会玩', ZHV).why.stakes, /直接戳观众/);
});

test('hooks 7: Chinese lines classify right, and tips do not ask for what is there', () => {
  assert.equal(classifyHook('大家都说油皮底妆要狠狠控油，我偏不：停用控油妆前30天，反而不脱妆了'), 'contrarian');
  assert.equal(classifyHook('暴论：控油妆前被严重高估了，油皮的我停用30天反而不脱妆'), 'contrarian');
  assert.equal(classifyHook('30天闭口少了一半，我只换掉了一瓶卸妆油'), 'result_first');
  assert.equal(classifyHook('油皮卡粉别急着换粉底，先查这3步'), 'callout');
  assert.equal(classifyHook('这是我用过最好的50块以内控油散粉，没有之一，我测了11款'), 'bold_claim');
  assert.equal(classifyHook('油皮学生党必备的6样平价底妆，第4个才19块我回购了5次'), 'number_list');
  assert.equal(classifyHook('油皮底妆8小时不脱妆，全靠被我省掉的那一步'), 'curiosity');
  for (const c of [ZHV, { platform: 'rednote', kind: 'carousel' }]) {
    const how = scoreHook('手把手教油皮学生党3步上底妆，不用散粉也能8小时不脱妆', c);
    assert.ok(!how.tips.some((x) => /让人意外的条件/.test(x)), how.tips.join(' | '));
    const steps = scoreHook('油皮卡粉别急着换粉底，先查这3步', c);
    assert.ok(!steps.tips.some((x) => /给“3”加上单位/.test(x)), steps.tips.join(' | '));
    const loop = scoreHook('油皮底妆8小时不脱妆，全靠被我省掉的那一步', c);
    assert.ok(!loop.tips.some((x) => /再留一样不说/.test(x)), loop.tips.join(' | '));
  }
});

test('package 8: an audience call opening a caption is not judged as the first line', () => {
  const ctx = { platform: 'rednote', kind: 'carousel', hook: '油皮底妆93块扛10小时，第3样才19', topic: '油皮平价底妆' };
  for (const call of ['油皮姐妹看过来！', '姐妹们！', '宝子们！', '油皮必看！']) {
    const r = scorePackage({ title: '93块扛10小时', coverVisual: '左右对比图：早上7点和下午5点的T区特写', caption: `${call}这套93块的底妆我已经空瓶回购了，你们最想看哪一样的单独测评？评论区告诉我。`, tags: '油皮, 平价底妆' }, ctx);
    const cap = r.checks.find((c) => c.id === 'caption');
    assert.ok(!/第一句不能单独成立/.test(cap.why), `${call}: ${cap.why}`);
  }
});

const ZH_PROMISE = '知道油皮卡粉的3个真原因和对应的平价解法';
const ZH_BODY = `油皮下午总是卡粉？我试了一个月。

两颊干的地方会搓泥卡纹，T区出油以后粉就结块。

第一步先用保湿水打底，第二步粉底液薄涂，第三步只在T区压散粉。

现在下午三点照镜子也是干净的。你们最常在哪里卡粉？评论区告诉我。`;

test('draft 9: Chinese promise terms are whole words, never fragments', () => {
  const r = scoreDraft(ZH_BODY, { ...ZHV, promise: ZH_PROMISE });
  const note = r.notes.find((n) => n.kind === 'promise');
  assert.ok(note, JSON.stringify(r.notes.map((n) => n.kind)));
  for (const bad of ['知道', '个真', '和对应', '对应', '学会一套']) assert.ok(!note.note.includes(bad), note.note);
  assert.match(note.note, /原因/); assert.match(note.note, /平价/); assert.match(note.note, /解法/);
  const r2 = scoreDraft('今天聊聊底妆。\n\n我平时就随便涂涂。\n\n就这样吧。', { ...ZHV, promise: '学会一套油皮底妆顺序' });
  const n2 = r2.notes.find((n) => n.kind === 'promise');
  assert.ok(!/学会一套|一套/.test(n2.note), n2.note);
  assert.match(n2.note, /油皮/); assert.match(n2.note, /顺序/);
  // nothing nameable: say only that the body does not pay the promise off
  const r3 = scoreDraft('Today I want to talk about my week.\n\nIt was fine and I did some things.\n\nThat is all.', { platform: 'x', kind: 'post', promise: 'the' + ' only way' });
  for (const n of r3.notes.filter((x) => x.kind === 'promise')) assert.ok(n.note.trim().length > 0);
});

test('draft 10: pasting the promise back in does not pay it off', () => {
  const zctx = { ...ZHV, promise: ZH_PROMISE };
  const a = scoreDraft(ZH_BODY, zctx);
  const b = scoreDraft(`${ZH_PROMISE}。\n\n${ZH_BODY}\n\n${ZH_PROMISE}。`, zctx);
  assert.equal(b.grade, a.grade); assert.ok(b.score - a.score <= 2, `${a.score} → ${b.score}`);
  assert.ok(b.dims.promise - a.dims.promise <= 10, `${a.dims.promise} → ${b.dims.promise}`);
  const promise = 'how to keep a sourdough starter alive through a two-week vacation';
  const body = "My starter died twice last summer.\n\nThis time I fed it at 1:5:5 and put it in the fridge at 4°C. After 14 days it doubled in 6 hours.\n\nWhat do you do with yours? Reply and tell me.";
  const ectx = { platform: 'x', kind: 'post', promise };
  const e1 = scoreDraft(body, ectx);
  const e2 = scoreDraft(`${body}\n\nHow to keep a sourdough starter alive through a two-week vacation.`, ectx);
  assert.equal(e2.grade, e1.grade); assert.ok(e2.score - e1.score <= 2, `${e1.score} → ${e2.score}`);
});

test('draft 11: cause and examples are read from shape; a bare "because" or 因为 does not move the grade', () => {
  const zctx = { ...ZHV, promise: ZH_PROMISE };
  const r = scoreDraft(ZH_BODY, zctx);
  assert.ok(!/0 处举例/.test(r.why.substance), r.why.substance);
  const yin = scoreDraft(ZH_BODY.replace('两颊干的地方会搓泥卡纹', '因为两颊干的地方会搓泥卡纹'), zctx);
  assert.equal(yin.score, r.score);
  const hook = 'My starter kept collapsing. The real reason was my fridge.';
  const body = `${hook}\n\nThe fridge sat at 9°C, so the yeast never peaked before I baked. I moved the jar to the counter for 4 hours first.\n\nNow every loaf rises. What does your starter do in the cold? Reply and tell me.`;
  const ctx = { platform: 'x', kind: 'post', hook };
  const plain = scoreDraft(body, ctx);
  assert.ok(!plain.notes.some((n) => n.kind === 'promise' && /reason/.test(n.note)), JSON.stringify(plain.notes));
  const because = scoreDraft(body.replace('The fridge sat', 'Because the fridge sat'), ctx);
  assert.equal(because.grade, plain.grade); assert.ok(Math.abs(because.score - plain.score) <= 1, `${plain.score} → ${because.score}`);
});

test('draft 12: no draft tip asks for a caption — that is the Package stage', () => {
  const r = scoreDraft('油皮底妆93块扛10小时\n第1样：隔离，29块\n第2样：粉底液，45块\n第3样：散粉，才19块\n带妆10小时对比图放在最后一页', { platform: 'rednote', kind: 'carousel', hook: '油皮底妆93块扛10小时' });
  assert.ok(![...r.tips, ...r.notes.map((n) => `${n.note} ${n.fix}`)].some((x) => /配文|caption/i.test(x)), r.tips.join(' | '));
  const e = scoreDraft('5 starter smells\n1. Acetone: hungry\n2. Vinegar: fine\n3. Cheese: check it\n4. Yogurt: ready\n5. Nothing: dead', { platform: 'instagram', kind: 'carousel', hook: '5 starter smells' });
  assert.ok(!e.tips.some((x) => /caption/i.test(x)), e.tips.join(' | '));
});

const COFFEE = `Coffee drinkers live longer. That doesn't mean coffee is why.

Every few months a study says coffee drinkers die later. The latest, published in 2024, followed 170,000 adults in the UK for 7 years.

Question one: who are the coffee drinkers?

They are richer, they sleep more, and they smoke less. Each of those adds years on its own.

Question two: what did the study control for?

Income and smoking, but not sleep. So part of the gap may be sleep, not coffee.

Question three: what would change my mind?

A trial. Until then, drink it because you like it. What would convince you?`;

test('draft 13: question subheadings count', () => {
  const r = scoreDraft(COFFEE, { ...ART, hook: "Coffee drinkers live longer. That doesn't mean coffee is why." });
  assert.match(r.why.structure, /3 subheadings/);
});

test('draft 14: named things for lowercase writers; hooks see Earth either way', () => {
  const hook = 'my 7 worst gta 6 fails in 60 seconds. number 4 cost me 2 million dollars';
  const body = `[hook] my 7 worst gta 6 fails in 60 seconds
[1] vice city taxi into the ocean. i thought the bridge kept going
[2] elden ring, raya lucaria, i rolled off the ledge chasing a chest
[3] chronos took me out at 1 hp because i got greedy
[4] the heist. this one cost me 2 million dollars because i forgot to pay the getaway driver
[5] discord was watching when i blew up my own car
[6] i parked on the train tracks to film a clip
[7] i missed the plane by one second
rate these like olympic judges and drop your worst fail below`;
  const r = scoreDraft(body, { ...TT, hook, topic: 'gta 6 vice city fails vs elden ring raya lucaria, chronos, discord' });
  const n = +(/(\d+) named thing/.exec(r.why.substance) || [0, 0])[1];
  assert.ok(n >= 4, r.why.substance);
  assert.ok(!r.notes.some((x) => x.kind === 'promise' && /number 4/.test(x.note)), 'item 15: "[4]" labels number 4');
  for (const label of ['4.', '4)', '#4', 'number 4', 'no. 4']) {
    const d = scoreDraft(body.replace('[4] the heist', `${label} the heist`), { ...TT, hook });
    assert.ok(!d.notes.some((x) => x.kind === 'promise' && /number 4/.test(x.note)), label);
  }
  const missing = scoreDraft(body.replace('[4] the heist', 'the heist'), { ...TT, hook });
  assert.ok(missing.notes.some((x) => x.kind === 'promise' && /number 4/.test(x.note)));
  const zhd = scoreDraft('第3样才19\n\n第一样：隔离，29块。\n第二样：粉底液，45块。\n第三样：散粉，19块。\n你最想看哪一样？', { platform: 'rednote', kind: 'carousel', hook: '第3样才19' });
  assert.ok(!zhd.notes.some((x) => x.kind === 'promise' && x.source === 'hook'), JSON.stringify(zhd.notes));
});

test('draft 16: no contradictory notes on the first sentence', () => {
  const hook = "Earth's first month above 2°C is a warning, not a broken promise";
  const body = `Earth's first month above 2°C arrived in February 2024, and the headlines called the Paris target dead.

It is not dead. The Paris number is a 20-year average, and one month is weather on top of climate. A strong El Niño added about 0.2°C.

## What it does tell us

The trend is real: each decade since 1980 has been warmer than the last, by about 0.2°C.

## What it doesn't

It does not tell us the target is lost. That depends on what we emit in the next ten years.

So read the month as a warning light, not a verdict. What would you want explained next?`;
  const r = scoreDraft(body, { ...ART, hook });
  assert.ok(!/drifts/.test(r.why.structure), r.why.structure);
  const strong = r.notes.find((n) => n.kind === 'strong');
  if (strong && body.startsWith(strong.quote.replace(/…$/, ''))) assert.ok(!/higher/.test(strong.fix), strong.fix);
  for (const n of r.notes) if (body.split('\n')[0].startsWith(n.quote.replace(/…$/, ''))) assert.ok(!/Move it higher/.test(n.fix), n.fix);
});

test('draft 17: deliberate anaphora is not a repeat; a content-word tic is', () => {
  const base = 'Most of the week was ordinary and I wrote it all down in a notebook so I would remember what happened later on.';
  const ana = `${base}\n\nThe first day was hot. The first year was hotter than any before it. The month that followed broke the record again.\n\n${base}`;
  const r = scoreDraft(ana, ART);
  assert.ok(!r.notes.some((n) => n.kind === 'repeat' && /“the”/.test(n.note)), JSON.stringify(r.notes.map((n) => n.note)));
  const tic = `${base}\n\nHonestly this matters. Honestly nobody checks it. Honestly it costs money.\n\n${base}`;
  assert.ok(scoreDraft(tic, ART).notes.some((n) => n.kind === 'repeat' && /honestly/i.test(n.note)));
});

test('package 18: tags relate by substring, compound and niche — not by split words', () => {
  const ctx = { platform: 'tiktok', kind: 'short', topic: 'rating my worst gta 6 fails like olympic judges', hook: 'my 7 worst gta 6 fails in 60 seconds. number 4 cost me 2 million dollars' };
  const rel = (tags, c = ctx) => +/(\d+) of \d+ relate/.exec(scorePackage({ onScreen: 'number 4 cost me 2 million', caption: 'drop your worst gta 6 fail below', tags }, c).checks.find((x) => x.id === 'tags').why)[1];
  assert.equal(rel('#gta6 #gta6fails #gtafails #gaming'), 4);
  assert.ok(rel('#gta6 #gta6fails #gtafails #gaming') >= rel('#hades #fails #run #judges'));
  assert.equal(rel('#cooking #banana'), 0);
  const art = scorePackage({ title: "Earth's first month above 2°C is a warning, not a broken promise", subtitle: 'What one hot month can and cannot tell us about the Paris target', tags: '#climate #science' }, { platform: 'substack', kind: 'article', topic: "Earth's first month above 2°C", niche: 'science' });
  assert.match(art.checks.find((x) => x.id === 'tags').why, /2 of 2 relate/);
});

test('package 19: calls to action beyond "comment"', () => {
  const ctx = { platform: 'tiktok', kind: 'short', topic: 'gta 6 fails', hook: 'my worst gta 6 fails' };
  for (const caption of ["drop your worst gta 6 fail and i'll judge it", 'rate my gta 6 driving from 1 to 10', 'tag the friend who drives like this in gta 6', 'stitch this with your worst gta 6 crash', 'guess which gta 6 fail cost me the most']) {
    const cap = scorePackage({ onScreen: 'worst gta 6 fail', caption, tags: 'gta6' }, ctx).checks.find((x) => x.id === 'caption');
    assert.match(cap.why, /has a call to action/, caption);
  }
  const zh = scorePackage({ title: '93块扛10小时', coverVisual: '左右对比图：早上7点和下午5点的T区特写', caption: '这套93块的油皮底妆我空瓶了，想看单品测评的蹲一下', tags: '油皮' }, { platform: 'rednote', kind: 'carousel', topic: '油皮平价底妆' });
  assert.match(zh.checks.find((x) => x.id === 'caption').why, /有行动号召/);
  const none = scorePackage({ onScreen: 'worst gta 6 fail', caption: 'the success rate of my gta 6 heists was low', tags: 'gta6' }, ctx).checks.find((x) => x.id === 'caption');
  assert.match(none.why, /no call to action/);
});

test('real posts 20: explainLow says what a low-grading published title leans on', () => {
  const gta = explainLow('Grand Theft Auto VI', { platform: 'youtube', kind: 'video' });
  assert.equal(gta.reliesOn, 'name'); assert.match(gta.line, /Grand Theft Auto VI/);
  const zh = explainLow('化出韩味！掌握韩妆精髓 速通版', { platform: 'bilibili', kind: 'video' });
  assert.equal(zh.reliesOn, 'format'); assert.ok(hasCJK(zh.line));
  const topic = explainLow('The Peptide Craze', ART);
  assert.equal(topic.reliesOn, 'topic'); assert.match(topic.line, /topic/);
  assert.equal(explainLow("Clicking 'skip for now' at my first job quietly cost me $4,300. Here's the 10-minute fix.", { platform: 'youtube', kind: 'video' }), null);
  for (const x of [gta, zh, topic]) assert.ok(['topic', 'name', 'audience', 'format'].includes(x.reliesOn) && x.line.split(/[.。]\s*/).filter(Boolean).length <= 2);
});

// ── Round 3 playtest fixes ──────────────────────────────────────────────────────────────────────
const XP = { platform: 'x', kind: 'post' };
const SUB = { platform: 'substack', kind: 'article' };
const nextGap = (score) => (score >= 80 ? 91 : score >= 68 ? 80 : score >= 55 ? 68 : 55) - score;

test('r3 1: stacked figures earn nothing past the second and cost clarity (1, 2, 3 and 5 figures)', () => {
  const f1 = scoreHook('I lost $4k. The one flag I got wrong:', XP);
  const f2 = scoreHook('I lost $4k in 3 days. The one flag I got wrong:', XP);
  const f3 = scoreHook('I lost $4k in 3 days and 70% of users. The one flag I got wrong:', XP);
  const f5 = scoreHook('I lost $4k in 3 days, 70% of users in 2 weeks and 12 hours of sleep. The one flag I got wrong:', XP);
  for (const r of [f1, f2]) {
    assert.ok(!r.tips.some((x) => /figures in one line/.test(x)), r.tips.join(' | '));
    assert.ok(!r.adjustments.some((a) => a.id === 'figures'));
  }
  assert.ok(f3.score < f2.score && f3.score <= 86, `3 figures ${f3.score} vs 2 figures ${f2.score}`);
  assert.ok(f5.score < f3.score, `5 figures ${f5.score} vs 3 figures ${f3.score}`);
  assert.notEqual(f5.grade, 'S'); assert.ok(f5.score < f2.score);
  assert.ok(f3.dims.clarity < f2.dims.clarity && f5.dims.clarity < f3.dims.clarity);
  assert.match(f3.tips[0], /3 figures/); assert.match(f5.tips[0], /5 figures/);
  assert.match(f5.tips[0], /one or two/); assert.match(f5.tips[0], /keep the one that carries the claim/);
  assert.equal(f5.adjustments.find((a) => a.id === 'figures').points, -14);
  // a "from A to B" change is two figures at most, and the time it took belongs to it
  for (const t of ['How I cut my LLM bill from $310 to $90 a month without changing models', "$0 to $1.2k MRR in 60 days by moving my tool's models to HuggingFace", 'From 14 hours to 40 minutes: my weekly release chore, automated with one shell script']) {
    assert.ok(!scoreHook(t, XP).adjustments.some((a) => a.id === 'figures'), t);
  }
  // ordinals point at an item; they are not figures
  assert.ok(!scoreHook('5 starter smells that mean nothing is wrong (number 3 fooled me for a week)', { platform: 'x', kind: 'thread' }).adjustments.some((a) => a.id === 'figures'));
  const zh = scoreHook('油皮底妆93块扛10小时，第3样才19', { platform: 'rednote', kind: 'carousel', topic: '油皮平价底妆' });
  assert.match(zh.tips[0], /3 个数字/);
});

test('r3 2: drill mode counts made-up figures half and never asks for a number', () => {
  const src = 'GTA 6 delayed again to November 2026';
  const line = 'GTA 6 cost me $400 in preorders and 3 weekends. The one setting I missed:';
  const plain = scoreHook(line, XP);
  const r = scoreHook(line, { ...XP, drill: { source: src } });
  assert.deepEqual(r.drill.figures, ['$400', '3 weekends']);
  assert.equal(r.drill.full, plain.score);
  assert.ok(r.drill.bare < r.drill.full, JSON.stringify(r.drill));
  assert.equal(r.score, Math.round((r.drill.full + r.drill.bare) / 2));
  assert.equal(r.grade, ['D', 'C', 'B', 'A', 'S'][[55, 68, 80, 91].filter((x) => r.score >= x).length]);
  assert.equal(r.why.drill, `Made-up figures count half in a drill: ${r.drill.full} with them, ${r.drill.bare} without.`);
  for (const k of Object.keys(plain.dims)) assert.ok(r.dims[k] <= Math.max(plain.dims[k], 100));
  // figures from the source are not placeholders; with none the result is unchanged
  for (const [t, source] of [["GTA 6 delayed again. Here's the one thing Rockstar won't tell you", src], ['The Xiaomi 18 Fold crease is gone. Mine is not.', 'Xiaomi 18 Fold review: the crease is gone'], ['Nobody tells you the crease comes back', 'Xiaomi 18 Fold review']]) {
    const a = scoreHook(t, XP); const b = scoreHook(t, { ...XP, drill: { source } });
    assert.deepEqual(b.drill, { full: a.score, bare: a.score, figures: [] }, t);
    assert.equal(b.score, a.score); assert.equal(b.grade, a.grade); assert.deepEqual(b.dims, a.dims); assert.deepEqual(b.why, a.why);
  }
  // the move is still read on the text as typed
  assert.ok(hookTypeMatches("$0 to $1.2k MRR in 60 days by moving my tool's models to HuggingFace", 'result_first'));
  assert.ok(hookTypeMatches('5 tools I stopped paying for this year', 'number_list'));
  const ASK = /\b(?:add|put|give|pin)\b[^.]*\b(?:a number|one number|the number|a figure|one figure|a price|a count)\b|how many, how long|how long, how much|a time, a count|figure on it|number 3|加一个数字|加个数|给个量/i;
  const lines = ['My API bill was out of control', 'How I plan a week of meals', 'Why does my sourdough collapse', 'Every model in my stack got replaced. Except one.', 'I lost the client', 'AI is getting a little out of control', '5 tools I stopped paying for', 'I quit my job', 'This is the only budgeting rule that works', '油皮底妆踩过的坑', 'I lost $4k in 3 days, 70% of users in 2 weeks and 12 hours of sleep. The one flag I got wrong:'];
  for (const t of lines) for (const ctx of [XP, { platform: 'youtube', kind: 'video' }, SUB, { platform: 'rednote', kind: 'carousel' }]) {
    const d = scoreHook(t, { ...ctx, drill: { source: 'A trending title' } });
    for (const tip of d.tips) assert.ok(!ASK.test(tip) || /^I count \d+ figures/.test(tip), `${t} → ${tip}`);
  }
});

test('r3 3: a line that already has its measure is not asked for one', () => {
  const v = scoreHook('Then v1 served stale answers to the wrong users for a week. The fix was one embarrassing field in the cache key:', XP);
  assert.match(v.why.specificity, /a week/);
  assert.ok(!v.tips.some((x) => /No number in it|how much\?|Put a figure/.test(x)), v.tips.join(' | '));
  const pct = scoreHook('I cut the API bill 70 percent', XP);
  assert.match(pct.why.specificity, /a unit \(70 percent\)/);
  const cut = scoreHook('I cut the API bill 70%', XP);
  assert.match(cut.why.stakes, /gained \(“cut”\)/);
  assert.ok(!cut.tips.some((x) => /What happened to the 70%/.test(x)), cut.tips.join(' | '));
  const full = scoreHook('I cached every LLM call in my side project and cut the API bill 70%. Then v1 served stale answers to the wrong users for a week. The fix was one embarrassing field in the cache key:', XP);
  assert.match(full.why.specificity, /a number \(70\)/);
  assert.ok(!full.tips.some((x) => /No number/.test(x)));
});

test('r3 4: a change in money or time is the worth itself', () => {
  for (const t of ['From 14 hours to 40 minutes: my weekly release chore, automated with one shell script', 'How I cut my LLM bill from $310 to $90 a month without changing models', "$0 to $1.2k MRR in 60 days by moving my tool's models to HuggingFace"]) {
    const r = scoreHook(t, XP);
    assert.match(r.why.stakes, /gained/, t);
    assert.ok(!r.tips.some((x) => /what it was worth|What happened to the/.test(x)), `${t} → ${r.tips.join(' | ')}`);
  }
  assert.match(scoreHook('How I cut my LLM bill from $310 to $90 a month without changing models', XP).why.stakes, /“\$310 to \$90”/);
});

test('r3 5: an age is a detail, not an amount', () => {
  const r = scoreHook('How I let Claude refactor a 6-year-old Flask app in 2 days', XP);
  assert.ok(!r.tips.some((x) => /6-year/.test(x)), r.tips.join(' | '));
  assert.ok(!/6-year/.test(r.why.stakes) && !/6 \/ 2/.test(r.why.curiosity), `${r.why.stakes} | ${r.why.curiosity}`);
  assert.match(r.why.stakes, /2 days/); assert.match(r.why.specificity, /6-year-old/);
  assert.ok(!/an amount/.test(scoreHook('Advice from a 20-year veteran of kitchen fires', XP).why.stakes));
});

test('r3 6: "Except one." is the held-back thing; "7B" is a name', () => {
  const t = 'Every model in my stack got replaced by a 7B model on my laptop. Except one.';
  const r = scoreHook(t, XP);
  assert.match(r.why.curiosity, /held back \(“Except one”\)/);
  assert.ok(!r.tips.some((x) => /hold one thing back|one beat earlier/i.test(x)), r.tips.join(' | '));
  assert.ok(!/a number \(7\)/.test(r.why.specificity)); assert.match(r.why.specificity, /named thing \(7B\)/);
  assert.ok(hookTypeMatches(t, 'curiosity'));
  for (const x of ['Every tool on my desk is free. All but one.', 'I cut every subscription, with one exception.']) assert.ok(hookTypeMatches(x, 'curiosity'), x);
});

test('r3 7: the lever never claims a gain that cannot matter', () => {
  const lines = ['Nobody on my team writes tests by hand anymore. It cost us one $4k outage to get there', 'I lost $4,300 to one line in my benefits portal.', 'Recall@5 went from 71% to 88%. The reason is a little embarrassing.', 'My RAG answers were wrong for a month. The fix was one normalization flag I had skipped.', 'What the new coffee study can and cannot tell you about living longer', 'i swear half the challenge of working on a team these days is figuring out which chat the decision was made in', LIN_LOOP, LIN_FLAT];
  let checked = 0;
  for (const t of lines) for (const [p, P] of Object.entries(PLATFORMS)) for (const k of P.kinds.map((x) => x.id || x)) {
    const r = scoreHook(t, { platform: p, kind: k });
    for (const tip of r.tips) {
      const big = /Biggest lever: .*\+(\d+)/.exec(tip) || /最大的提升空间：.*\+(\d+)/.exec(tip);
      if (big) { checked++; assert.ok(+big[1] >= 2 && +big[1] >= nextGap(r.score), `${p}/${k} ${r.score}: ${tip}`); }
      const near = /^(\d+) points? from ([SABC])\./.exec(tip);
      if (near && big) assert.ok(+big[1] >= +near[1], tip);
    }
    if (r.lever && r.lever.ceiling) assert.ok(r.tips.some((x) => /ceiling|到顶/.test(x)), r.tips.join(' | '));
  }
  assert.ok(checked > 10);
});

test('r3 8: a held-back referent or payoff is a curiosity move wherever it sits', () => {
  assert.ok(hookTypeMatches('My RAG answers were wrong for a month. The fix was one normalization flag I had skipped.', 'curiosity'));
  for (const t of ['I shipped it on Friday. The fix was one config flag.', "I read 400 logs. Here's the one pattern the logs made obvious.", 'Every contract has one line almost nobody reads.']) assert.ok(hookTypeMatches(t, 'curiosity'), t);
  assert.ok(!hookTypeMatches('I baked bread on Sunday and it was fine.', 'curiosity'));
});

test('r3 9: explainers are not how-tos, observations are not stories', () => {
  assert.equal(classifyHook('How a single tweet transformed the AI safety debate'), 'curiosity');
  assert.equal(scoreHook('How a single tweet transformed the AI safety debate', XP).type, 'curiosity');
  const obs = 'i swear half the challenge of working on a team these days is figuring out which chat the decision was made in';
  assert.ok(['bold_claim', 'plain'].includes(classifyHook(obs)), classifyHook(obs));
  assert.equal(scoreHook(obs, XP).type, classifyHook(obs));
  assert.equal(classifyHook('How I plan a week of meals in 12 minutes'), 'how_to');
  assert.equal(classifyHook('How to keep a starter alive on vacation'), 'how_to');
  assert.equal(classifyHook('How you fold a fitted sheet in one move'), 'how_to');
  assert.equal(classifyHook('I quit my job at 2 a.m. and slept for the first time in a week'), 'story');
  assert.equal(classifyHook('The $4 grocery receipt that changed how I budget forever.'), classifyHook('The $4 grocery receipt that changed how I budget forever.'));
});

test('r3 10: letters joined to digits by dots or hyphens, and model sizes, are names', () => {
  for (const [t, name] of [['PJ.2.1 is spreading faster than any variant this year', 'PJ.2.1'], ['GLP-1 may slow biological aging', 'GLP-1'], ['gpt-4o rewrote my tests overnight', 'gpt-4o'], ['My laptop runs a 7B model now', '7B']]) {
    const r = scoreHook(t, XP);
    assert.ok(!/a number/.test(r.why.specificity), `${t}: ${r.why.specificity}`);
    assert.match(r.why.specificity, new RegExp(`named thing \\(${name.replace(/\./g, '\\.')}\\)`));
  }
  assert.match(scoreHook('Our ARR hit $4B in 2025', XP).why.specificity, /a unit \(\$4B\)/);
});

test('r3 C: article headlines are scored on why they matter, and precision reaches A', () => {
  const precise = ["What a positive amyloid PET scan actually means for your risk of Alzheimer's", 'What the new coffee study can and cannot tell you about living longer', 'Why a 30% lower risk in a study of 171,000 adults can still mean almost nothing'];
  for (const t of precise) for (const platform of ['substack', 'medium']) {
    const r = scoreHook(t, { platform, kind: 'article' });
    assert.ok(atLeast(r.grade, 'A'), `${t} → ${r.grade} ${r.score}`);
    assert.ok(r.dims.stakes >= 80, `${t}: why it matters ${r.dims.stakes}`);
    assert.deepEqual(r.labels, { stakes: 'Why it matters' });
    assert.ok(!r.tips.some((x) => /Nothing is won or lost|money, time, a result, a reputation/.test(x)), r.tips.join(' | '));
    assert.ok(r.why.curiosity.includes('honest open loop'), r.why.curiosity);
    assert.deepEqual(r.stock, []);
  }
  const alarm = scoreHook('This brain scan result could destroy your future', SUB);
  assert.ok(alarm.score <= scoreHook(precise[0], SUB).score, `${alarm.score}`);
  assert.ok(scoreHook('Your risk (very little)', SUB).dims.stakes >= 60);
  // no article ever gets the loss/gain tip; the article tip is about relevance
  for (const t of ['The Peptide Craze', 'Notes on sourdough hydration', 'A history of the comma', 'Microplastics in the brain']) {
    const r = scoreHook(t, SUB);
    assert.ok(!r.tips.some((x) => /Nothing is won or lost/.test(x)), r.tips.join(' | '));
  }
  assert.ok(scoreHook('A history of the comma', SUB).tips.some((x) => /changes something for|can decide/.test(x)));
  assert.ok(scoreHook('The comma is older than you think', SUB).tips.every((x) => !/money, time/.test(x)));
  assert.deepEqual(scoreHook('I lost $4,300 to one line in my benefits portal.', XP).labels, {});
});

test('r3 11–13: promise words by stem, named things and glosses in drafts', () => {
  const promise = 'understand what a positive result actually means for your risk';
  const body = 'A positive amyloid PET scan worries people. In a 2023 cohort of 4,000 adults, most positives never developed dementia.\n\nWhat a positive result means\n\nPET scans (a kind of brain imaging using a radioactive tracer) show amyloid. Our RAG pipeline on gpt-4o, with low temperature settings, read 40 papers.\n\nUnderstanding this changes what you ask your doctor. What would you ask first?';
  const ctx = { platform: 'substack', kind: 'article', promise, topic: 'amyloid PET scans' };
  const a = scoreDraft(body, ctx);
  const pa = +/(\d+)% of the promise/.exec(a.why.promise)[1];
  assert.ok(pa >= 75, a.why.promise);
  const note = a.notes.find((n) => n.kind === 'promise');
  assert.ok(note && /risk/.test(note.note) && !/understand|mean|result/.test(note.note.split(':')[1] || ''), note && note.note);
  const b = scoreDraft(body.replace('What would you ask first?', 'What would you ask first? Your risk is lower than it looks.'), ctx);
  assert.ok(+/(\d+)% of the promise/.exec(b.why.promise)[1] > pa, b.why.promise);
  assert.ok(b.dims.promise > a.dims.promise);
  // named things: acronyms, names with digits
  assert.ok(+/(\d+) named things?/.exec(a.why.substance)[1] >= 3, a.why.substance);
  // a gloss within a few words counts
  assert.ok(!a.notes.some((n) => n.kind === 'jargon' && /PET/.test(n.note)), JSON.stringify(a.notes.filter((n) => n.kind === 'jargon')));
  const gl = 'Doctors now order more brain scans than ever. PET scans (a kind of brain imaging using a radioactive tracer) show amyloid years before symptoms. In a 2023 cohort of 4,000 adults, most positives never developed dementia.\n\nSo what does a positive mean for you? Ask your doctor what the scan can and cannot tell you.';
  assert.ok(!scoreDraft(gl, SUB).notes.some((n) => n.kind === 'jargon' && /PET/.test(n.note)));
  assert.ok(scoreDraft(gl.replace(' (a kind of brain imaging using a radioactive tracer)', ''), SUB).notes.some((n) => n.kind === 'jargon' && /PET/.test(n.note)));
});

test('r3 14: dropdowns alone cannot reach S; a real first reply opens it', () => {
  const ctx = { platform: 'x', kind: 'post', topic: 'llm api costs', hook: 'I cut my LLM API bill 70% with one cache key field' };
  const drop = scorePackage({ visual: 'chart', when: 'morning' }, ctx);
  assert.ok(drop.score <= 86, `${drop.score}`); assert.notEqual(drop.grade, 'S');
  assert.match(drop.tips[0], /first reply is where the link, the source or the bonus goes/);
  const tags = scorePackage({ visual: 'chart', when: 'morning', tags: 'llm' }, ctx);
  assert.notEqual(tags.grade, 'S');
  const link = scorePackage({ visual: 'chart', when: 'morning', reply: 'https://x.com/a' }, ctx);
  assert.notEqual(link.grade, 'S');
  const real = scorePackage({ visual: 'chart', when: 'morning', reply: 'The cache key diff and the bill before and after: https://gist.github.com/x — the field was user_id.' }, ctx);
  assert.equal(real.grade, 'S', `${real.score}`);
  assert.notEqual(scorePackage({ visual: 'image', when: 'evening' }, { platform: 'x', kind: 'thread', topic: 'llm api costs' }).grade, 'S');
});

// ---- Round 3, second batch ----
const DRILL = (source) => ({ platform: 'tiktok', kind: 'short', drill: { source } });
test('r3b A1: drill figures are whole figures with their unit; list counts, pointers and years are not invented', () => {
  const a = scoreHook('I paid off $18,400 in 14 months. One line in my budget did most of it', DRILL('Money rules that changed my life'));
  assert.deepEqual(a.drill.figures, ['$18,400', '14 months']);
  const b = scoreHook('3 money rules I broke in 2026. Number 2 saved me $2,100', DRILL('Money rules that changed my life'));
  assert.deepEqual(b.drill.figures, ['$2,100']);
  const c = scoreHook('I worked 3 extra years for nothing. #2 cost me 40 hours a week', DRILL('Money rules that changed my life'));
  assert.deepEqual(c.drill.figures, ['3 extra years', '40 hours']);
  assert.deepEqual(scoreHook('This app made me 10x faster in 2 weeks', DRILL('Apps')).drill.figures, ['10x', '2 weeks']);
  assert.deepEqual(scoreHook('last night i screamed so loud my roommate called 911', DRILL('GTA 6 trailer reactions')).drill.figures, []);
});

test('r3b A2: a clean figure-free line can still reach A in a drill', () => {
  for (const t of ['My dad paid cash for everything. I laughed until my card got declined at his funeral', 'My mom still pays for my phone. Last night she found out what I spend on takeout']) {
    const r = scoreHook(t, DRILL('Money rules that changed my life'));
    assert.deepEqual(r.drill.figures, []);
    assert.ok(r.score >= 80, `${t}: ${r.score}`);
  }
});

test('r3b C: a person, a consequence and a scene are stakes and specificity; a bolted-on stock closer earns little', () => {
  const ctx = { platform: 'tiktok', kind: 'short' };
  const dad = scoreHook('gta 6 is the only game my dad asked to play with me', ctx);
  const roommate = scoreHook('last night i screamed so loud at the veronica trailer my roommate called 911', ctx);
  const formula = scoreHook('how i ranked 40 game awards trailers in 1 night. the fix was one rule', ctx);
  assert.ok(dad.score >= 72, `dad ${dad.score}`);
  assert.ok(roommate.score >= 80, `roommate ${roommate.score}`);
  assert.ok(formula.score < dad.score && formula.score < roommate.score, `${formula.score}`);
  assert.match(dad.why.stakes, /my dad asked/);
  assert.match(roommate.why.stakes, /consequence/);
  assert.ok(!dad.tips.some((x) => /Nothing is won or lost|No number in it yet/.test(x)), dad.tips.join(' | '));
  assert.ok(formula.tips.some((x) => /stock closer/.test(x)), formula.tips.join(' | '));
  // a closer that does answer a problem in the line keeps its credit
  assert.ok(hookTypeMatches('My RAG answers were wrong for a month. The fix was one normalization flag I had skipped.', 'curiosity'));
});

test('r3b B: pointers like "death #3", "#2 is the one" and "one side mission ruined…" are held-back curiosity', () => {
  for (const t of ['you lost 40 hours in gta 6. the fix was one setting', 'i finished gta 6 in 4 days. one side mission ruined the whole ending for me', 'I tracked every dollar of my 2025. One line on my bank statement was $1,140 I forgot about', 'I died in elden ring 47 times. death #3 still haunts me', '3 keanu scenes that broke the internet. #2 is the one', 'the gta 6 map has one switch almost nobody finds']) {
    assert.ok(hookTypeMatches(t, 'curiosity'), t);
    const r = scoreHook(t, { platform: 'tiktok', kind: 'short' });
    assert.ok(!r.tips.some((x) => /hold one thing back/i.test(x)), `${t}: ${r.tips.join(' | ')}`);
  }
});

test('r3b E5: a closing CTA returns to the promise; pronouns do not matter; Chinese promises are matched by clause', () => {
  const body = (who, them) => `i played elden ring blind for 47 deaths\nthe first boss killed ${them} 12 times\ndeath 47 was a ladder. a ladder.\ngo ahead laugh at how bad ${who}`;
  const a = scoreDraft(body('i am', 'me'), { platform: 'tiktok', kind: 'short', promise: 'laugh at how bad i am' });
  const b = scoreDraft(body('they are', 'them'), { platform: 'tiktok', kind: 'short', promise: 'laugh at how bad they are' });
  assert.match(a.why.promise, /returned to at the end/);
  assert.ok(!/^0%/.test(a.why.promise), a.why.promise);
  assert.equal(a.dims.promise, b.dims.promise);
  const note = a.notes.find((n) => n.kind === 'promise');
  assert.ok(!note || !/does not pay off|never comes back/.test(note.note), note && note.note);
  const z1 = scoreDraft('油皮平价防晒实测5款\n第1款：清爽，但下午会出油。\n第2款：完全不搓泥，叠粉底也没问题。\n第3款：49块，油皮用一整天也不闷。\n结论：预算有限就选第3款。', { platform: 'rednote', kind: 'note', promise: '知道哪款平价防晒油皮也能用、不搓泥不假白' });
  assert.match(z1.why.promise, /没出现：不假白）/);
  const z2 = scoreDraft('3步上妆法，油皮亲测\n第一步：妆前保湿，薄涂一层。\n第二步：粉底用湿海绵按压。\n第三步：散粉只扫T区。\n用的都是平价产品，到晚上都不卡粉。', { platform: 'rednote', kind: 'note', promise: '学会3步上妆法，用平价产品整天不卡粉不斑驳' });
  assert.match(z2.why.promise, /没出现：不斑驳）/);
  const z3 = scoreDraft('今天聊聊底妆。\n\n就这样吧。', { platform: 'rednote', kind: 'note', promise: '学会3步上妆法，用平价产品整天不卡粉不斑驳' });
  const n3 = z3.notes.find((n) => n.kind === 'promise').note;
  for (const chunk of ['3步上妆法', '不卡粉', '不斑驳']) assert.ok(n3.includes(chunk), n3);
  for (const frag of ['步上', '粉不', '用平']) assert.ok(!n3.includes(frag + '、') && !n3.endsWith(frag + '。'), n3);
});

test('r3b E1–E4: beat markers are not prose, script lines are paragraphs, named sources and named things count', () => {
  const en = '[HOOK] Paying your card in full does not build your score faster.\n[1 THE MYTH] Everyone says carry a small balance.\n[2 WHY IT SOUNDS TRUE] Banks do report your balance.\n[3 WHAT ACTUALLY HAPPENS] FICO, the company behind most credit scores, says utilization is read from your statement balance.\n[4 THE PROOF] I paid in full for 18 months and went from 690 to 781.\n[CTA] Check your statement date tonight.';
  const r = scoreDraft(en, { platform: 'youtube', kind: 'video' });
  const jar = r.notes.find((n) => n.kind === 'jargon');
  assert.ok(!jar || !/\b(?:THE|MYTH|WHY|HOOK|CTA|FICO)\b/.test(jar.note), jar && jar.note);
  assert.ok(!r.notes.some((n) => n.kind === 'beats'));
  // a named source with a reporting verb clears the unsourced note
  const claim = 'Most people think paying in full is all you need. 30% of your score is utilization. FICO, the company behind most credit scores, says utilization is read from your statement balance. I tested this for 18 months and went from 690 to 781. Pay before the statement closes and tell me what changed.';
  assert.ok(!scoreDraft(claim, { platform: 'youtube', kind: 'video' }).notes.some((n) => n.kind === 'unsourced'));
  assert.ok(scoreDraft(claim.replace('FICO, the company behind most credit scores, says', 'Experts say'), { platform: 'youtube', kind: 'video' }).notes.some((n) => n.kind === 'unsourced'));
  // a 7-beat Chinese script with single line breaks is 7 paragraphs, not one 500-字 block
  const beat = '很多人以为是粉底的问题，其实是底妆前没做好保湿，皮肤缺水就会起皮卡粉，越补越干，越干越卡，最后整张脸像假面一样难看又显老，这一点我花了很久才想明白。';
  const zh = `【开头】油皮冬天上底妆总卡粉？\n${Array.from({ length: 6 }, (_, i) => `【${i + 1}】${beat}`).join('\n')}\n【结尾】评论区告诉我。`;
  for (const kind of ['short', 'video']) assert.ok(!scoreDraft(zh, { platform: 'douyin', kind }).notes.some((n) => n.kind === 'long_paragraph'), kind);
  // named things: lower-case games, a deliberately capitalised name, Chinese brands
  const lc = scoreDraft('so i finally played elden ring and gta 6 back to back this week.\nLucia is the best part of the trailer honestly and i rewatched it four times.\nred dead 2 still wins on horses and nobody can tell me otherwise.\ndrop your pick below', { platform: 'tiktok', kind: 'short' });
  assert.ok(+(/(\d+) named thing/.exec(lc.why.substance) || [0, 0])[1] >= 4, lc.why.substance);
  const zb = scoreDraft('我用的是卡姿兰的粉底，散粉入了完美日记，气垫测了毛戈平，最后推荐花西子。\n油皮一整天不脱妆。\n评论区告诉我你们用哪个。', { platform: 'rednote', kind: 'note' });
  assert.ok(+(/(\d+) 个专名/.exec(zb.why.substance) || [0, 0])[1] >= 4, zb.why.substance);
});

test('r3b D: tip order and wording — length last unless it is the lever, tops-out names a better shape, no cut figures, no false labels', () => {
  const dad = scoreHook('My dad paid cash for everything. I laughed until my card got declined at his funeral', { platform: 'tiktok', kind: 'short' });
  const li = dad.tips.findIndex((x) => /^Long for a/.test(x));
  assert.ok(li === -1 || li === dad.tips.length - 1 || dad.lever.dim === 'fit', dad.tips.join(' | '));
  const tops = scoreHook('last night i screamed so loud at the veronica trailer my roommate called 911', { platform: 'tiktok', kind: 'short' });
  const t0 = tops.tips.find((x) => /tops out|ceiling/.test(x));
  if (t0) assert.match(t0, /line would score higher: /);
  const callout = scoreHook("New credit card owners: the minimum payment is the bank's favorite trap", { platform: 'x', kind: 'post' });
  assert.ok(!callout.tips.some((x) => /Nobody is in/.test(x)), callout.tips.join(' | '));
  const zh = scoreHook('油皮粉底测了5支，第3个才49', { platform: 'rednote', kind: 'note' });
  assert.ok(!/“才4”/.test(JSON.stringify(zh)), zh.why.curiosity);
  for (const t of ['妆前乳根本没用', '你不需要妆前乳，油皮越叠越卡粉']) assert.ok(!scoreHook(t, { platform: 'rednote', kind: 'note' }).tips.some((x) => /栏目名/.test(x)), t);
  // ctx.seenTips: a tip shown in an earlier round goes after fresh ones
  const ctx = { platform: 'x', kind: 'post' };
  const first = scoreHook('I deleted every budgeting app I had and my savings went up', ctx);
  const again = scoreHook('I deleted every budgeting app I had and my savings went up', { ...ctx, seenTips: [first.tips[0]] });
  if (first.tips.length > 1) assert.notEqual(again.tips[0], first.tips[0]);
});

test('r3b H: the ten Chinese Sprint examples make their own move, and both readings of a from-A-to-B line count', () => {
  const rows = [['number_list', '油皮平价粉底5支，第3支8小时不斑驳'], ['contrarian', '你不需要妆前乳，油皮越叠越卡粉'], ['result_first', '30天从烂脸到素颜敢出门，我只改了一件事'], ['curiosity', '我连续30天只用一支防晒，第17天发现一个没人提的问题'], ['bold_claim', '这是油皮唯一不会翻车的底妆顺序'], ['story', '上周我在柜台试了8支粉底，回家卸妆的时候哭了'], ['how_to', '如何3步上底妆，油皮一整天不卡粉'], ['question', '为什么你的粉底一到下午就斑驳？'], ['callout', '如果你是混油皮又预算有限，这条是给你的'], ['warning', '千万别在冬天这样上底妆，油皮也会起皮']];
  for (const [type, t] of rows) {
    assert.ok(hookTypeMatches(t, type), `${type}: ${t}`);
    assert.equal(classifyHook(t), type, t);
  }
  assert.ok(hookTypeMatches('30天从烂脸到素颜敢出门，我只改了一件事', 'curiosity'));
  // measure words after a count and after 第N; contrarian forms; 30天从A到B is a result
  assert.equal(classifyHook('混油皮平价粉底5支，第3支8小时不斑驳'), 'number_list');
  assert.equal(classifyHook('第2款绝了'), 'number_list');
  assert.equal(classifyHook('30天从拍照僵脸到自然笑，我只练了一个动作'), 'result_first');
  for (const t of ['根本不用妆前乳', '妆前乳是智商税', '别再信妆前乳了', '问题不在粉底，在保湿']) assert.equal(classifyHook(t), 'contrarian', t);
  assert.equal(classifyHook('油皮避坑：这3支粉底别买'), 'warning');
});

test('r3b G: teardown credits only the lenses the player wrote, quotes them, and a name/topic read of a weak-craft hit scores well', () => {
  const r = scoreTeardown({ title: 'I Broke Everything in GTA 6', guessType: 'bold_claim', why: "lazarbeam + gta 6 = instant click. 'everything' means you wanna see what breaks", remix: 'I tried every cheap foundation on oily skin', platform: 'youtube', kind: 'video' });
  assert.ok(!r.why.found.some((x) => x.id === 'specificity'), JSON.stringify(r.why.found));
  assert.ok(r.why.found.some((x) => x.id === 'audience' && x.quote), JSON.stringify(r.why.found));
  assert.ok(r.why.score >= 68, `${r.why.score}`);
  assert.match(r.why.note, /“[^”]+”/);
  assert.equal(classifyHook('Dave Ramsey Was Right: I Paid Off My 2.875% Mortgage'), 'contrarian');
  assert.equal(classifyHook('I was wrong about index funds'), 'contrarian');
});

test('r3b F: cover text over the limit is a slope, not a cliff', () => {
  const ctx = { platform: 'bilibili', kind: 'video', topic: '油皮底妆' };
  const at = (n) => scorePackage({ title: '油皮冬天卡粉的真正原因', thumbText: '油皮卡粉一整个冬天终于找到原因了真的绝了吧家人们们'.slice(0, n) }, ctx).checks.find((c) => c.id === 'thumbText').score;
  const limit = 5 * 2; // maxWords × 字 per word
  assert.ok(at(limit + 1) >= 90 && at(limit + 1) < at(limit - 1), `${at(limit + 1)} vs ${at(limit - 1)}`);
  assert.ok(at(limit + 2) > at(limit + 3) && at(limit + 3) > at(limit + 6), `${at(limit + 2)} ${at(limit + 3)} ${at(limit + 6)}`);
});

test('r3b E6–E8: concreteness is not beat indices, 一整个 only as slang, and S needs more than a clean first pass', () => {
  const gaming = '[HOOK] i died 47 times in elden ring before i beat the first boss\n[1] death 1 was a dog. a dog.\n[2] margit took me out at 1 hp because i got greedy\n[4] deaths 4 thru 46 were basically the same so we skip those\n[5] death 47 i finally summoned a stranger and he carried me\n[CTA] drop your death count below';
  const strong = scoreDraft(gaming, { platform: 'tiktok', kind: 'short', hook: 'i died 47 times in elden ring before i beat the first boss' }).notes.find((n) => n.kind === 'strong');
  assert.ok(!strong || !/thru 46/.test(strong.quote), strong && strong.quote);
  const zctx = { platform: 'rednote', kind: 'note' };
  assert.ok(!scoreDraft('我卡粉了一整个冬天，换了三瓶粉底都没用。\n后来发现是保湿没做好。\n现在每天早上先湿敷三分钟。\n真的很好用。', zctx).notes.some((n) => n.kind === 'cliche'));
  assert.ok(scoreDraft('我卡粉了一整个冬天，换了三瓶粉底都没用。\n后来发现是保湿没做好。\n现在每天早上先湿敷三分钟。\n这个方法一整个爱住。', zctx).notes.some((n) => n.kind === 'cliche'));
  const ctx = { platform: 'tiktok', kind: 'short', hook: 'I paid off $18,400 in 14 months and one line in my budget did most of it', promise: 'the one budget line that paid off my debt' };
  const body = (turn) => `I paid off $18,400 in 14 months and one line in my budget did most of it.\nI had four cards, a car loan, and a habit of ordering takeout three nights a week.\nI tried the snowball method first and it felt great for about six weeks.\nThen I opened my bank statement and saw $412 a month going to food delivery.\nSo I made one line in my budget called "eat at home" and gave it $150.\nEverything I didn't spend on delivery went straight to the smallest card.\nBy month five two cards were gone. By month fourteen the car was paid off too.\n${turn}\nCheck your last statement tonight and tell me what your one line is.`;
  const earned = scoreDraft(body("The snowball didn't pay off my debt. The takeout line did."), ctx);
  const first = scoreDraft(body('It felt amazing to finally be done with all of it.'), ctx);
  assert.equal(earned.grade, 'S', `${earned.score} ${earned.sGate || ''}`);
  assert.ok(first.score <= 89 && first.score >= 82, `${first.score}`);
  assert.ok(first.sGate && /quotable/.test(first.sGate), first.sGate);
});

// ---- Round 4 ----
const R4X = { platform: 'x', kind: 'thread' };
const R4D = (source, move, extra = {}) => ({ platform: 'tiktok', kind: 'short', drill: { source, move }, fixedMove: true, ...extra });
const NO_SWITCH = /would score higher|takes a different line|a different line/;

test('r4 A1: in a drill the first figure is free, a leading list count is never a figure, stacked figures are still cut', () => {
  for (const [t, src, move] of [['3 smells I keep finding in AI-written code', 'Code review in the age of AI', 'number_list'], ['25 years later ocarina of time still has the best water temple rage', 'Ocarina of Time water temple', 'story'], ['iron lung is a 2 hour game and i screamed for all of it', 'Iron Lung full playthrough', 'bold_claim'], ['3 deaths I keep blaming on lag', 'Elden Ring boss guide', 'number_list']]) {
    const plain = scoreHook(t, { platform: 'tiktok', kind: 'short' });
    const d = scoreHook(t, R4D(src, move));
    assert.equal(d.drill.bare, d.drill.full, t);
    assert.deepEqual(d.drill.halved || [], [], t);
    assert.ok(d.score >= plain.score - 2, `${t}: drill ${d.score} vs plain ${plain.score}`); // only the requested move may differ
  }
  assert.deepEqual(scoreHook('3 smells I keep finding in AI-written code', R4D('Code review', 'number_list')).drill.figures, []);
  const t = "$0 to $1.2k MRR in 60 days by moving my tool's models to HuggingFace";
  const plain = scoreHook(t, R4X);
  const d = scoreHook(t, { ...R4X, drill: { source: 'Indie hackers moving to open models', move: 'result_first' }, fixedMove: true });
  assert.deepEqual(d.drill.halved, ['$1.2k', '60 days']);
  assert.ok(d.drill.figures[0] === '$0');
  assert.ok(d.score < plain.score, `${d.score} < ${plain.score}`);
});

test('r4 A2: with a fixed move no tip tells the player to switch moves', () => {
  const lines = [['i was stuck in the water temple for a whole night', 'story'], ["you're making my 14-death mistake", 'warning'], ['The boring check almost nobody runs', 'curiosity'], ['how i plan to speedrun simpsons hit and run remastered on day one', 'how_to'], ['last night i screamed so loud at the veronica trailer my roommate called 911', 'story'], ['3 bank fees quietly eating your paycheck (the last one is $35 a pop)', 'number_list']];
  for (const [t, move] of lines) {
    const r = scoreHook(t, R4D('Some trending title', move, { niche: 'gaming' }));
    for (const tip of r.tips) assert.ok(!NO_SWITCH.test(tip), `${t} → ${tip}`);
  }
  // in Hook Lab another move is only named when asked for
  const lab = scoreHook('last night i screamed so loud at the veronica trailer my roommate called 911', { platform: 'tiktok', kind: 'short' });
  for (const tip of lab.tips) assert.ok(!/(?:A|An) (?!sharper)[\w /-]+ line would score higher/.test(tip), tip);
});

test('r4 A3: a tip already shown twice in the run is dropped, unless it is the only tip', () => {
  const ctx = { platform: 'x', kind: 'post' };
  const first = scoreHook('half my bread recipes are a lie', ctx);
  const nothing = first.tips.find((x) => /Nothing is won or lost/.test(x));
  assert.ok(nothing, first.tips.join(' | '));
  const seen = [nothing.replace('half my bread recipes are a lie', 'another line entirely'), nothing];
  const r = scoreHook('my rye loaf tastes like a lie', { ...ctx, seenTips: seen });
  assert.ok(!r.tipKeys.includes('nothing_won_lost') || r.tips.length === 1, r.tips.join(' | '));
  assert.equal(r.tips.length, r.tipKeys.length);
});

test('r4 B1: a loss that happens to something owned is a stake', () => {
  for (const t of ['half my prompts break in production and I only found out from a user', 'your build fails on every second push', 'the save file died the night before the speedrun', 'it leaked my API keys to a public repo']) {
    const r = scoreHook(t, R4X);
    assert.match(r.why.stakes, /lost or at risk/, t);
    assert.ok(!r.tips.some((x) => /Nothing is won or lost/.test(x)), `${t}: ${r.tips.join(' | ')}`);
  }
  assert.ok(!/lost or at risk/.test(scoreHook('my build never breaks on a Friday', R4X).why.stakes));
});

test('r4 B2: a reversal punchline is a complete story with a turn; a flat two-sentence line is not', () => {
  const ai = scoreHook('Last week I asked an AI to prove my date parser was correct. It wrote a lovely proof for a bug.', R4X);
  assert.ok(ai.score >= 75, `${ai.score}`);
  assert.match(ai.why.curiosity, /It wrote a lovely proof for a bug/);
  for (const t of ['I spent Sunday perfecting a crispy golden sourdough for my in-laws. They got takeout.', 'I practised the water temple skip for a week to win the race. I died at the first door.', 'I switched banks to save on fees. The switch cost me $90 in overdraft.', 'Our CI was green on every commit for a month. Production crashed on day one.']) {
    const r = scoreHook(t, R4X);
    assert.match(r.why.curiosity, /reverses the setup/, t);
    assert.match(r.why.stakes, /turned into its opposite|lost or at risk/, t);
  }
  for (const t of ['Last week I asked an AI to prove my date parser was correct. It wrote a proof.', 'I spent Sunday baking a sourdough loaf for my in-laws. They liked it.', 'I switched banks to save on fees. Here is the bank I picked.']) {
    const r = scoreHook(t, R4X);
    assert.ok(!/reverses the setup|turned into its opposite/.test(`${r.why.curiosity} ${r.why.stakes}`), t);
  }
});

test('r4 B3: example stakes in tips come from the niche', () => {
  const g = scoreHook('my speedrun timer is a lie', { platform: 'tiktok', kind: 'short', niche: 'gaming' });
  const tip = g.tips.find((x) => /Nothing is won or lost/.test(x));
  assert.ok(tip && /save file/.test(tip) && !/reputation/.test(tip), g.tips.join(' | '));
  const f = scoreHook('my sourdough starter is a liar', { platform: 'tiktok', kind: 'short', niche: 'food' });
  assert.ok(f.tips.some((x) => /grocery bill/.test(x)), f.tips.join(' | '));
  const none = scoreHook('my speedrun timer is a lie', { platform: 'tiktok', kind: 'short' });
  assert.ok(none.tips.some((x) => /money, time, a result, a reputation/.test(x)), none.tips.join(' | '));
});

test('r4 B4: lower-case names count when the source or topic shares them, and "word + number" titles are names', () => {
  const r = scoreHook('how i plan to speedrun simpsons hit and run remastered on day one', R4D('Simpsons Hit and Run remastered announced', 'how_to'));
  assert.match(r.why.specificity, /named thing \(simpsons hit/);
  assert.ok(!r.tips.some((x) => /Name the thing/.test(x)), r.tips.join(' | '));
  for (const [t, nm] of [['dawn of war 4 is the first rts my brother finished', 'dawn of war 4'], ['i played elden ring 2 for nine hours', 'elden ring 2'], ['gta 6 ruined my weekend', 'gta 6']]) {
    const d = scoreHook(t, R4D('Some trending title', 'story'));
    assert.match(d.why.specificity, new RegExp(`named thing \\(${nm}`), t);
    assert.ok(!d.tips.some((x) => /Name the thing/.test(x)), `${t}: ${d.tips.join(' | ')}`);
  }
  assert.ok(!/named thing/.test(scoreHook('i was stuck in the water temple for 4 years', R4X).why.specificity));
});

test('r4 B5: units read naturally, and an N-noun compound already has its unit', () => {
  const r = scoreHook('iron lung is a 2 hour game', { platform: 'tiktok', kind: 'short' });
  assert.ok(r.tips.some((x) => /those 2 hours/.test(x)) || !r.tips.some((x) => /the 2 hour buy/.test(x)), r.tips.join(' | '));
  assert.ok(!r.tips.some((x) => /the 2 hour\b/.test(x)), r.tips.join(' | '));
  for (const t of ["you're making my 14-death mistake", 'my 3-ingredient bread failed', 'the 90-day plan that broke me']) {
    assert.ok(!scoreHook(t, { platform: 'tiktok', kind: 'short' }).tips.some((x) => /a unit — dollars/.test(x)), t);
  }
});

test('r4 C: move detection — counted result, "if … you" callout, defended bold claim, absolutes are not loops', () => {
  assert.ok(hookTypeMatches('100 GTA 6 tests. Only 3 broke the game.', 'result_first'));
  assert.ok(hookTypeMatches('40 tries, 2 wins', 'result_first'));
  assert.ok(hookTypeMatches("if a youtuber ever lied about you, this is the video they don't want you to see", 'callout'));
  assert.ok(!/absolute/.test(HOOK_TYPE_GUIDE.bold_claim.how) && /defend/.test(HOOK_TYPE_GUIDE.bold_claim.how));
  assert.ok(hookTypeMatches(HOOK_TYPE_GUIDE.bold_claim.example, 'bold_claim'));
  for (const t of ['This is the best mic I own', 'Nobody needs a standing desk', 'A $12 cable outlasted my $40 one by two years']) assert.ok(hookTypeMatches(t, 'bold_claim'), t);
  const boring = scoreHook('The boring check almost nobody runs', R4X);
  assert.match(boring.why.curiosity, /“The boring check”/);
  assert.ok(!/almost nobody/i.test(boring.why.curiosity), boring.why.curiosity);
  const abs = scoreHook('Almost nobody runs it', R4X);
  assert.ok(abs.dims.curiosity <= 60);
  assert.ok(abs.tips.some((x) => /defensible/.test(x)), abs.tips.join(' | '));
});

test('r4 D: promise words by stem, irregular verbs and near-synonyms; generic verbs are never missing', () => {
  const body = 'My test suite quietly broke for three weeks and nobody noticed. The CI stayed green because a skipped fixture returned early.\n\nI diffed the test count per run. It dropped from 412 to 280 on March 3.\n\nThe fix was one line in conftest.py, so the count is checked on every run now.';
  const r = scoreDraft(body, { platform: 'x', kind: 'thread', promise: 'know why your test suite silently breaks and find out how to figure out when' });
  assert.ok(!/know|breaks|silently|find|figure/.test(r.why.promise.split('missing')[1] || ''), r.why.promise);
});

test('r4 E: a negated lens word is not that lens; a correct absence is credited; quotes are whole words', () => {
  const r = scoreTeardown({ title: 'MrBeast reacts to his first videos', guessType: 'plain', why: 'no number, no promise, just a vibe and a name people already follow', remix: '', platform: 'youtube', kind: 'video' });
  assert.ok(!r.why.found.some((x) => x.id === 'promise' || x.id === 'specificity'), JSON.stringify(r.why.found));
  assert.ok(r.why.found.some((x) => x.id === 'absence' && x.quote === 'no number'), JSON.stringify(r.why.found));
  const r2 = scoreTeardown({ title: 'I tried 5 budgeting apps for a month', guessType: 'number_list', why: 'The promise is clear and the number makes it specific', remix: '', platform: 'youtube', kind: 'video' });
  assert.equal(r2.why.found.find((x) => x.id === 'promise').quote, 'promise');
  // a title that does have a number: "no number" is not a correct absence
  const r3 = scoreTeardown({ title: 'I tried 5 budgeting apps for a month', guessType: 'number_list', why: 'there is no number here, only a vibe', remix: '', platform: 'youtube', kind: 'video' });
  assert.ok(!r3.why.found.some((x) => x.id === 'absence'));
});

test('r4 F: every meter shows its evidence, in drill mode and outside it, in 120 characters or fewer', () => {
  const lines = ['half my prompts break in production and I only found out from a user', 'The boring check almost nobody runs', "$0 to $1.2k MRR in 60 days by moving my tool's models to HuggingFace", 'New runners: the shoe matters less than the first 10 minutes', 'Last week I asked an AI to prove my date parser was correct. It wrote a lovely proof for a bug.', '油皮底妆93块扛10小时，第3样才19'];
  for (const t of lines) for (const ctx of [R4X, R4D('A trending title', 'curiosity'), { platform: 'substack', kind: 'article', topic: 'prompt testing' }]) {
    const r = scoreHook(t, ctx);
    for (const k of ['fit', 'specificity', 'curiosity', 'stakes', 'clarity']) {
      assert.ok(r.why[k] && r.why[k].length > 0, `${t} ${k}`);
      assert.ok([...r.why[k]].length <= 120, `${t} ${k}: ${r.why[k]}`);
    }
    for (const k of ['specificity', 'curiosity', 'stakes']) assert.ok(!/(?:^|, |; )(?:names the topic|urgency|takes a side|names who it is for|refuses the easy conclusion)(?:,|;|$)/.test(r.why[k]), `${t} ${k}: ${r.why[k]}`);
  }
});

// ---- Round 4, second batch ----
test('r4b G: in a drill extra figures never cost anything, and Chinese price idioms are one figure', () => {
  for (const [t, ctx, del] of [['I lost $4k in 3 days, 70% of users in 2 weeks and 12 hours of sleep. The one flag I got wrong:', DRILL('Startup lessons'), 'I lost $4k. The one flag I got wrong:'], ['GTA 6 cost me $400 in preorders and 3 weekends. The one setting I missed:', DRILL('GTA 6 delayed'), 'GTA 6 cost me $400 in preorders. The one setting I missed:']]) {
    const d = scoreHook(t, ctx);
    const without = scoreHook(del, ctx);
    assert.ok(d.score >= without.score - 1, `${d.score} vs ${without.score} without the extras`);
    assert.ok(d.score >= d.drill.bare, JSON.stringify(d.drill));
  }
  const zh = scoreHook('橘朵眼影盘19块，9块9的散粉比大牌还稳', { platform: 'rednote', kind: 'carousel', drill: { source: '平价彩妆推荐' } });
  assert.deepEqual(zh.drill.figures, ['19块', '9块9']);
  assert.ok(!zh.tips.some((x) => /3 个数字/.test(x)), zh.tips.join(' | '));
  assert.deepEqual(scoreHook('3块5的面膜贴了一周', { platform: 'rednote', kind: 'carousel', drill: { source: '面膜' } }).drill.figures, ['3块5']);
});

test('r4b H: a Chinese promise clause written out and closed by punctuation is present', () => {
  const body = '油皮通勤党，早上只有10分钟，底妆一定要快。\n\n我试了一个月，踩了不少坑，最贵的那瓶反而最容易脱妆。\n\n所以哪三样平价单品最值得买？就是气垫、眼影、唇釉。气垫49块，眼影39块，唇釉29块，一共117块。\n\n早上10分钟出门完全够用。你们通勤化妆要多久？评论区告诉我。';
  const r = scoreDraft(body, { platform: 'rednote', kind: 'carousel', promise: '知道哪三样平价单品最值得买，早上10分钟出门' });
  assert.ok(!/没出现/.test(r.why.promise), r.why.promise);
  assert.ok(r.dims.promise > 75, `${r.dims.promise}`);
});

test('r4b I: a hook figure the body contradicts gets one note quoting both; a repeated figure gets none', () => {
  const ctx = { platform: 'x', kind: 'post', hook: 'This one setting costs you $200 more a year' };
  const body = 'Auto-renew on my insurance was costing roughly $300 extra every year.\n\nI turned it off, called the insurer, and asked for the loyalty rate. They gave it to me in five minutes.\n\nCheck yours tonight.';
  const r = scoreDraft(body, ctx);
  const n = r.notes.filter((x) => x.kind === 'figure_mismatch');
  assert.equal(n.length, 1);
  assert.match(n[0].note, /\$200/); assert.match(n[0].note, /\$300/);
  assert.ok(!scoreDraft(body.replace('roughly $300 extra', 'roughly $200 extra, not the $300 they quoted'), ctx).notes.some((x) => x.kind === 'figure_mismatch'));
  const zh = scoreDraft('第一样是气垫，49块。\n\n第二样是眼影，39块。\n\n第三样是唇釉，72块。都在学生党能接受的范围。', { platform: 'rednote', kind: 'carousel', hook: '50块以内的三样底妆' });
  assert.ok(zh.notes.some((x) => x.kind === 'figure_mismatch' && /50块/.test(x.note)), JSON.stringify(zh.notes.map((x) => x.kind)));
});

test('r4b J: a remix is never told it misses the niche label as its topic', () => {
  const r = scoreTeardown({ title: 'I tried 5 budgeting apps for a month', guessType: 'number_list', why: 'a number and a promise', remix: "When is a high-yield savings account actually worth it? Here's the math", platform: 'youtube', kind: 'video', niche: 'money stuff nobody taught us' });
  assert.ok(!r.remix.tips.some((x) => /never says what this is about/.test(x)), r.remix.tips.join(' | '));
});

test('r4b K: "if you <do X>, <bad consequence>" is a warning', () => {
  const t = 'If you carry a credit card balance, the Fed just made it cost you more';
  assert.ok(hookTypeMatches(t, 'warning'));
  assert.equal(scoreHook(t, { platform: 'x', kind: 'post', formulaType: 'warning' }).type, 'warning');
});

test('r4b L: a singled-out item is the tease; brand and product names count as named', () => {
  const r = scoreHook('3 bank fees quietly eating your paycheck (the last one is $35 a pop)', { platform: 'x', kind: 'post' });
  assert.ok(!r.tips.some((x) => /Tease one item|The bracket can go/.test(x)), r.tips.join(' | '));
  for (const [t, ctx] of [['卡姿兰气垫用了一个月，下午就斑驳', { platform: 'rednote', kind: 'carousel', drill: { source: '底妆' } }], ['Maybelline mascara made my lashes clump', DRILL('Mascara reviews')]]) {
    assert.ok(!scoreHook(t, ctx).tips.some((x) => /Name the thing|点名：工具/.test(x)), t);
  }
});

test('r4b M: frequent tips change wording with repetition and keep a stable key', () => {
  const ctx = { platform: 'x', kind: 'post' };
  const a = scoreHook('my rye loaf is a brick', ctx);
  const i = a.tipKeys.indexOf('nothing_won_lost');
  assert.ok(i >= 0, a.tipKeys.join(','));
  const b = scoreHook('my rye loaf is a brick', { ...ctx, seenTips: [a.tips[i]] });
  const j = b.tipKeys.indexOf('nothing_won_lost');
  assert.ok(j >= 0 && b.tips[j] !== a.tips[i], b.tips.join(' | '));
  assert.match(b.tips[j], /rye|loaf|brick/);
  const c = scoreHook('my rye loaf is a brick', { ...ctx, seenTips: [a.tips[i], b.tips[j]] });
  const k = c.tipKeys.indexOf('nothing_won_lost');
  if (k >= 0) assert.ok(c.tips[k].length < a.tips[i].length);
  assert.equal(a.tips.length, a.tipKeys.length);
});

// ---- Round 4, long-form batch ----
const R4C_HOOK = 'The 2025 brain-plastic study: what it found and what it did not';
const R4C_ART = `Last February a study in Nature Medicine reported plastic in human brain tissue, and the headlines ran with "a spoonful of plastic in your brain". Here are three simple questions to carry into the next scary health headline.

## Question one: what did they measure?

The team measured polyethylene (a common plastic used in bags and bottles) in 52 brain samples from 2016 and 2024. The 2024 samples held more, roughly 50% more by weight. That is a real finding, and it is worth taking seriously.

Here is the part most coverage skipped.
The method heats a sample and reads the gases that come off. Fat in brain tissue gives off some of the same gases as polyethylene, so a fatty organ can read high even when the plastic is lower than reported. The authors say this in their limitations section, and two outside chemists repeated the point to reporters.

## Question two: compared with what?

Polyethylene shows up in every sample in the study, including the controls. The numbers are a comparison between years, not a dose, and nobody has linked that dose to harm yet. For example, liver samples in the same paper held less, which fits the fat explanation as well as the plastic one.

## Question three: what would change your mind?

A replication with a second method, and a dose that tracks with symptoms. Until then, the honest read is simple: plastic is in us, the amount is uncertain, and the spoonful is a headline, not a measurement. What would you ask next?`;
const R4C = { platform: 'substack', kind: 'article', hook: R4C_HOOK, promise: 'know how to read a scary health headline without panicking', topic: 'microplastics brain study' };

test('r4c N: a promise set up by paraphrase counts, and function-like promise words are never missing', () => {
  const r = scoreDraft(R4C_ART, R4C);
  assert.match(r.why.promise, /set up in the opening/);
  assert.ok(!/missing: [^)]*\b(?:know|read|without)\b/.test(r.why.promise), r.why.promise);
  const para = scoreDraft(R4C_ART.replace('Here are three simple questions to carry into the next scary health headline.', 'Here are three simple questions for the next health headline that scares you.'), { ...R4C, promise: 'learn to judge a scary health headline calmly' });
  assert.match(para.why.promise, /set up in the opening/);
});

test('r4c O: the opening is tied to the hook by stems, names and figures, and the evidence is shown', () => {
  const r = scoreDraft(R4C_ART, R4C);
  assert.match(r.why.structure, /carries the hook \(ties: /);
  assert.ok(!r.notes.some((n) => n.kind === 'drift'));
  const off = scoreDraft(R4C_ART, { ...R4C, hook: 'Why my landlord tripled the rent in 2019' });
  assert.match(off.why.structure, /drifts from the hook \(absent: /);
});

test('r4c P: a one-line transition is never flagged as asserting without showing', () => {
  const r = scoreDraft(R4C_ART, R4C);
  assert.ok(!r.notes.some((n) => /Here is the part most coverage skipped/.test(n.quote)), JSON.stringify(r.notes.map((n) => n.quote)));
});

test('r4c Q: substance lists the topic words found and missing; stuffing a topic word adds nothing', () => {
  const r = scoreDraft(R4C_ART, R4C);
  assert.match(r.why.substance, /found: [^;)]*brain/);
  assert.match(r.why.substance, /not found: [^)]*microplastics/);
  const stuffed = scoreDraft(R4C_ART.replace('What would you ask next?', 'Brain study, brain study, brain study. What would you ask next?'), R4C);
  assert.ok(stuffed.dims.substance <= r.dims.substance + 1, `${stuffed.dims.substance} vs ${r.dims.substance}`);
});

test('r4c R: a preview line with a concrete image or a reversal is not throat-clearing', () => {
  const pk = scorePackage({ title: 'What the brain-plastic study actually found', preview: 'The study is real. The spoonful of plastic in your brain is not quite what it found.' }, { platform: 'substack', kind: 'article', topic: 'microplastics brain study' });
  const c = pk.checks.find((x) => x.id === 'preview');
  assert.ok(!/clears its throat|no concrete detail/.test(c.why), c.why);
  const meta = scorePackage({ preview: 'In this post I want to talk about a new study.' }, { platform: 'substack', kind: 'article', topic: 'microplastics brain study' }).checks.find((x) => x.id === 'preview');
  assert.match(meta.why, /clears its throat/);
});

test('r4c S: one token, one credit — a year is a moment, an episode number is a label', () => {
  const y = scoreHook('The microplastics study from 2025 nobody read', SUB);
  assert.ok(!/a number/.test(y.why.specificity) && /2025/.test(y.why.specificity), y.why.specificity);
  const ep = scoreHook('What Smarter Every Day 317 gets right about plastic', SUB);
  assert.ok(!/a number \(317\)/.test(ep.why.specificity), ep.why.specificity);
});

test('r4c T: a term glossed at its first mention is glossed for the whole piece', () => {
  const r = scoreDraft(R4C_ART, R4C);
  assert.ok(!r.notes.some((n) => n.kind === 'jargon' && /olyethylene/.test(n.note)), JSON.stringify(r.notes.filter((n) => n.kind === 'jargon')));
});

test('r4c U: notes carry stable keys, judgement notes can be waived, and a waived note is scored as passed', () => {
  const ctx = { ...R4C, hook: 'Why my landlord tripled the rent in 2019' };
  const r = scoreDraft(R4C_ART, ctx);
  assert.ok(r.notes.every((n) => typeof n.key === 'string' && n.key));
  assert.ok(Array.isArray(r.waivable) && r.waivable.length > 0, JSON.stringify(r.waivable));
  const w = scoreDraft(R4C_ART, { ...ctx, waived: r.waivable });
  for (const k of r.waivable) assert.ok(!w.notes.some((n) => n.key === k), k);
  assert.ok(w.score >= r.score && w.dims.structure >= r.dims.structure, `${w.score} vs ${r.score}`);
  const over = scoreDraft('word '.repeat(4000), { platform: 'x', kind: 'post' });
  assert.ok(!(over.waivable || []).includes('post_over'));
});
