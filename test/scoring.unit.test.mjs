// Scoring: hooks (en + zh), draft editor's notes, package checks, teardown feedback, craft weighting.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  scoreHook, scoreDraft, scorePackage, scoreTeardown, craftScore, hookLimits, bodyMeasure, classifyHook, hookTypeMatches,
  HOOK_TYPES, HOOK_TYPE_GUIDE, SPRINT_TYPES, PACKAGE_FIELDS, CJK_RULES, gradeRank, textStats,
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
  const specific = scoreHook('Recall@5 went from 71% to 88%. The reason is a little embarrassing.', ctx);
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
