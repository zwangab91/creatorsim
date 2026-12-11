// Source Desk: claimsFrom (pure) and findSources (network replaced by a stub fetch).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// the disk cache must not touch the real data/ folder: point it at a throwaway directory before http.js loads
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'creatorsim-sources-'));
process.env.CREATORSIM_DATA_DIR = tmp;
const { claimsFrom, findSources, sourceLine, SOURCE_KINDS, figuresIn, detectLang } = await import('../server/world/sources.js');

const realFetch = globalThis.fetch;
let calls = [];
let route = () => ({ status: 404, body: {} });
globalThis.fetch = async (url) => {
  calls.push(String(url));
  const r = route(new URL(String(url))) || { status: 404, body: {} };
  return new Response(typeof r.body === 'string' ? r.body : JSON.stringify(r.body), { status: r.status ?? 200, headers: { 'content-type': 'application/json' } });
};
test.after(() => { globalThis.fetch = realFetch; fs.rmSync(tmp, { recursive: true, force: true }); });

// ---------------------------------------------------------------- claimsFrom

const SCIENCE = `## Why your coffee habit might be fine
A 2022 study in the Annals of Internal Medicine followed 171,616 adults in the UK Biobank for seven years. Researchers found that people who drank 1.5 to 3.5 cups a day had a 30% lower risk of death. That is the biggest effect anyone has measured. I drink 3 cups of coffee every morning. The WHO said in 2016 that coffee is not a carcinogen.
Read more at https://example.com/coffee-study.`;

test('claimsFrom: English science paragraph → study first, kinds right, own last', () => {
  const c = claimsFrom(SCIENCE, { lang: 'en' });
  assert.ok(c.length >= 4);
  assert.equal(c[0].kind, 'study');
  assert.match(c[0].quote, /Annals of Internal Medicine/);
  assert.ok(c[0].figures.includes('171,616 adults'));
  assert.ok(c[0].terms.includes('Annals of Internal Medicine'), c[0].terms.join('|'));
  assert.ok(c[0].terms.includes('UK Biobank'));
  assert.ok(c[0].query.length <= 90 && c[0].query.includes('UK Biobank'));
  assert.equal(c[1].kind, 'study');
  assert.ok(c[1].figures.includes('30%'));
  const who = c.find((x) => /WHO/.test(x.quote));
  assert.equal(who.kind, 'attribution');
  assert.equal(c.find((x) => /biggest/.test(x.quote)).kind, 'superlative');
  const mine = c.find((x) => /I drink/.test(x.quote));
  assert.equal(mine.own, true);
  assert.equal(c[c.length - 1], mine, 'own data ranks last');
  assert.ok(!c.some((x) => /https?:/.test(x.quote)), 'URLs are stripped');
  // stable ids: same sentence → same id, in another draft too
  const again = claimsFrom(`Intro line here.\n${SCIENCE}`, { lang: 'en' });
  assert.equal(again.find((x) => /WHO/.test(x.quote)).id, who.id);
  assert.notEqual(c[0].id, c[1].id);
  for (const x of c) {
    assert.ok(x.terms.length >= 2 && x.terms.length <= 6, `${x.quote} → ${x.terms}`);
    assert.ok(!x.terms.some((t) => /^(?:study|research|researchers|the|that|biggest)$/i.test(t)), x.terms.join('|'));
  }
});

const FINANCE = `[HOOK] Cancelling one subscription saves the average household $200 more a year.
[B-ROLL: wallet, receipts, a phone with 14 apps]
1/ Americans spend an average of $219 a month on subscriptions, according to a C+R Research survey.
2/ Cancel the ones you forgot and you keep $300 a year.
3/ I cut mine from 11 to 4 and saved $86 a month.
[CTA] Follow for part 2.`;

test('claimsFrom: hook $200 vs body $300 both come back, only the hook one is inHook', () => {
  const hook = 'Cancelling one subscription saves the average household $200 more a year.';
  for (const ctx of [{ hook }, {}]) { // ctx.hook, or the script's own [HOOK] line
    const c = claimsFrom(FINANCE, ctx);
    const h = c.find((x) => x.figures.includes('$200'));
    const b = c.find((x) => x.figures.includes('$300'));
    assert.ok(h && b, JSON.stringify(c.map((x) => x.quote)));
    assert.equal(h.inHook, true);
    assert.equal(b.inHook, false);
    assert.equal(h.kind, 'figure');
    assert.equal(b.kind, 'figure');
    assert.equal(c[0].kind, 'study', 'the survey sentence ranks first');
    assert.ok(c[0].terms.includes('C+R Research'));
    assert.equal(c[c.length - 1].own, true, 'my own $86 is ranked last');
    assert.ok(!c.some((x) => /B-ROLL|wallet|Follow for part/.test(x.quote)), 'tags and CTA are not claims');
    assert.ok(!c.some((x) => /^\d\//.test(x.quote)), 'thread numbers are stripped');
  }
});

const BEAUTY = `【开头】这瓶精华到底值不值680元？
数据显示，2023年国内美白精华市场规模超过120亿元，同比增长15%。
我花了800块买了三瓶，用了28天。
这瓶精华官方售价680元，比去年涨了12%。
它是全网唯一一款添加了专利成分的产品。
我觉得这是我最喜欢的精华。`;

test('claimsFrom: Chinese beauty script → own-data sentences flagged and ranked last', () => {
  assert.equal(detectLang(BEAUTY), 'zh');
  const c = claimsFrom(BEAUTY);
  assert.equal(c[0].kind, 'study');
  assert.deepEqual(c[0].figures, ['2023年', '120亿元', '15%']);
  assert.ok(c[0].terms.includes('美白') && c[0].terms.includes('精华'), c[0].terms.join('|'));
  const own = c.filter((x) => x.own);
  assert.equal(own.length, 1);
  assert.match(own[0].quote, /我花了800块/);
  assert.equal(c[c.length - 1], own[0]);
  const price = c.find((x) => /官方售价/.test(x.quote));
  assert.equal(price.kind, 'figure');
  assert.equal(price.inHook, true, '680元 is also in the 【开头】 hook');
  assert.equal(c.find((x) => /唯一/.test(x.quote)).kind, 'superlative');
  assert.ok(!c.some((x) => /我觉得/.test(x.quote)), 'an opinion is not a claim');
});

test('claimsFrom: a draft of opinions only returns []', () => {
  const op = `Honestly, this is my favourite camera. I love how it feels in the hand. You should try it! In my opinion the colours are the best part.\n我觉得这是我最喜欢的口红颜色。`;
  assert.deepEqual(claimsFrom(op, { lang: 'en' }), []);
  assert.deepEqual(claimsFrom(''), []);
  assert.deepEqual(claimsFrom(null), []);
});

test('claimsFrom: markup stripping, list numbers are not figures, de-dupe and max', () => {
  const md = `# 5 things nobody tells you about index funds
## 1. Fees
1. Vanguard says the average expense ratio of its funds is 0.07%.
2) Step 3: open the app.
- **Fidelity** charges **$0** in account fees, see https://fidelity.com/fees.
* Vanguard says the average expense ratio of its funds is 0.07%!
[ON SCREEN: chart]  [CTA] Subscribe.`;
  const c = claimsFrom(md, { lang: 'en' });
  assert.equal(c.filter((x) => /0\.07%/.test(x.quote)).length, 1, 'near-identical sentences are merged');
  const v = c.find((x) => /Vanguard/.test(x.quote));
  assert.equal(v.quote, 'Vanguard says the average expense ratio of its funds is 0.07%.');
  assert.ok(v.terms.includes('Vanguard'));
  const f = c.find((x) => /Fidelity/.test(x.quote));
  assert.equal(f.quote, 'Fidelity charges $0 in account fees, see');
  assert.ok(!c.some((x) => /Step 3|Subscribe|ON SCREEN|\*\*|^#/.test(x.quote)));
  assert.ok(c.every((x) => !x.figures.some((g) => /^\d\.?$/.test(g))), 'list numbers are not figures');
  assert.equal(claimsFrom(md, { lang: 'en', max: 1 }).length, 1);
  // long sentences are clipped at a word boundary
  const long = `According to a survey of 4,000 creators, ${'the typical channel spends many hours editing every single video '.repeat(6)}each week.`;
  const q = claimsFrom(long, { lang: 'en' })[0].quote;
  assert.ok(q.length <= 240 && q.endsWith('…') && !/\s…$/.test(q));
});

test('figuresIn: units and scales count, bare small numbers and years do not', () => {
  const f = (s) => figuresIn(s, 'en').map((x) => `${x.type}:${x.text}`);
  assert.deepEqual(f('Revenue hit $3.2 billion, up 40% and 3x since 2019, from 3.2 million users.'), ['money:$3.2 billion', 'pct:40%', 'mult:3x', 'year:2019', 'scale:3.2 million']);
  assert.deepEqual(f('I have 3 cats and 2 dogs.'), []);
  assert.deepEqual(f('Step 4 takes 15 minutes.'), ['duration:15 minutes']);
  assert.deepEqual(figuresIn('粉丝涨了3倍，播放量破100万，花了2个小时，买了3个。', 'zh').map((x) => x.text), ['3倍', '100万', '2个小时']);
});

const PLASTIC = 'A 2025 study found a spoonful of microplastics in human brain tissue. The researchers measured about 4,800 micrograms per gram, 50% more than in 2016 samples.\n\nI think this is overblown.\n\nMost overdraft fees are $35, and banks collected $5.8 billion in overdraft fees in 2023.';
const PLASTIC_HOOK = 'There is a spoonful of plastic in your brain, says a 2025 study';

test('claimsFrom: terms come from the claim itself (plus marked borrowings), never from the hook', () => {
  const c = claimsFrom(PLASTIC, { hook: PLASTIC_HOOK });
  assert.equal(c.length, 3, c.map((x) => x.quote).join(' / '));
  const brain = c.find((x) => /spoonful/.test(x.quote));
  const measured = c.find((x) => /micrograms/.test(x.quote));
  const fees = c.find((x) => /overdraft/.test(x.quote));
  assert.equal(brain.inHook, true, '2025 is in the hook');
  assert.deepEqual(brain.borrowed, []);
  // the second sentence leans on the first: it borrows its subject, and its unit words are never search terms
  assert.ok(measured.borrowed.includes('microplastics'), JSON.stringify(measured));
  assert.ok(measured.borrowed.length <= 2 && measured.borrowed.every((t) => measured.terms.includes(t)));
  assert.match(measured.query, /microplastics/);
  assert.match(measured.query, /brain/);
  assert.doesNotMatch(measured.query, /\b(?:gram|micrograms|samples|about|more|per)\b/i);
  assert.ok(!measured.terms.some((t) => /^(?:gram|grams|micrograms|samples|percent|times|year)$/i.test(t)), measured.terms.join('|'));
  assert.equal(fees.query, 'overdraft fees banks');
  assert.deepEqual(fees.borrowed, []);
  // no query word may come only from the hook
  for (const x of c) {
    for (const w of x.query.toLowerCase().split(/\s+/)) {
      const fromSentence = x.quote.toLowerCase().includes(w.replace(/s$/, ''));
      const fromBorrowed = x.borrowed.some((b) => b.toLowerCase().includes(w));
      assert.ok(fromSentence || fromBorrowed, `"${w}" in "${x.query}" is not from "${x.quote}"`);
    }
    assert.doesNotMatch(x.query, /spoonful|plastic(?!s)/i);
  }
  // with nothing before it in its paragraph and no subject of its own, a sentence falls back on the draft's topic words
  const lone = claimsFrom('Microplastics turned up in brain samples from 2016 and 2024.\n\nMicroplastics in brain tissue are rising.\n\nThey measured 4,800 micrograms per gram.', { lang: 'en' });
  const they = lone.find((x) => /They measured/.test(x.quote));
  assert.ok(they.borrowed.length >= 1 && they.query.toLowerCase().includes('microplastics'), JSON.stringify(they));
});

test('claimsFrom: own judgements and transitions are not claims; concrete superlatives are', () => {
  const draft = 'Here is the part most coverage skipped. I think the honest summary is smaller: plastic is in us, nobody yet knows what dose matters, and one study is a starting point. It was the first study to measure plastic in brains. Chase is the only bank that refunds overdrafts. Most coverage skipped the method section entirely. I believe the dose is 4,800 micrograms per gram.';
  const c = claimsFrom(draft, { lang: 'en', max: 10 });
  const quotes = c.map((x) => x.quote);
  assert.ok(!quotes.some((q) => /^Here is the part/.test(q)), 'a transition is not a claim');
  assert.ok(!quotes.some((q) => /honest summary/.test(q)), 'an own judgement without a figure is not a claim');
  assert.ok(!quotes.some((q) => /^Most coverage skipped/.test(q)), 'commentary with "most" is not a superlative claim');
  assert.equal(c.find((x) => /first study to measure/.test(x.quote))?.kind, 'study');
  assert.equal(c.find((x) => /Chase/.test(x.quote))?.kind, 'superlative');
  assert.ok(c.find((x) => /I believe the dose/.test(x.quote)), 'a judgement that carries a figure with a unit stays checkable');
  assert.deepEqual(claimsFrom('One study is a starting point, not the last word on anything.', { lang: 'en' }), [], '"one study" with no finding verb is not a study claim');
  assert.deepEqual(claimsFrom('我觉得这项研究只是一个开始，所有人都应该冷静。\n接下来说说最重要的成分。', { lang: 'zh' }), []);
});

// ---------------------------------------------------------------- findSources (stubbed network)

const oaWork = (n, title, extra = {}) => ({ id: `https://openalex.org/W${n}`, title, doi: `https://doi.org/10.1/${n}`, publication_year: 2020, cited_by_count: 10, primary_location: { source: { display_name: 'Journal ' + n } }, ...extra });
const hnHit = (n, title, points, extra = {}) => ({ objectID: String(n), title, points, url: `https://news.example/${n}`, created_at_i: 1700000000, num_comments: 12, ...extra });
const json = (body, status = 200) => ({ status, body });
const q = (u) => u.searchParams.get('search') ?? u.searchParams.get('query') ?? u.searchParams.get('srsearch');

test('findSources: study claim → papers first, ranked by shared terms then citations; at most 3 per index', async () => {
  calls = [];
  const claim = { kind: 'study', terms: ['Zorblax', 'quokka', 'sleep', 'tundra'], query: 'Zorblax quokka sleep tundra', figures: ['40%'] };
  route = (u) => {
    if (u.hostname === 'api.openalex.org') return json({ results: [
      oaWork(1, 'Sleep in the quokka', { cited_by_count: 5 }),
      oaWork(2, 'Zorblax and quokka sleep in the tundra', { cited_by_count: 1 }),
      oaWork(3, 'Quokka sleep patterns', { cited_by_count: 900 }),
      oaWork(4, 'Sleep and tundra', { cited_by_count: 50 }),           // two "other" terms → kept
      oaWork(5, 'Tundra soils', { cited_by_count: 9999 }),             // one "other" term → dropped
      oaWork(6, 'Quokka diets <i>in vivo</i>', { cited_by_count: 3 }), // fourth from one index → cut
    ] });
    if (u.hostname === 'en.wikipedia.org') return json({ query: { search: [{ title: 'Quokka', timestamp: '2026-11-02T00:00:00Z' }, { title: 'Penguin', timestamp: '2026-01-01T00:00:00Z' }] } });
    if (u.hostname === 'hn.algolia.com') return json({ hits: [hnHit(10, 'Why quokkas sleep all day', 120), hnHit(11, 'Quokka sleep, again', 4)] });
  };
  const r = await findSources(claim, { lang: 'en', limit: 6 });
  assert.equal(r.ok, true);
  assert.equal(r.searched, 'Zorblax quokka sleep tundra');
  assert.deepEqual(r.items.map((x) => x.kind), ['paper', 'paper', 'paper', 'reference', 'discussion']);
  assert.deepEqual(r.items.slice(0, 3).map((x) => x.title), ['Zorblax and quokka sleep in the tundra', 'Quokka sleep patterns', 'Sleep and tundra']);
  assert.deepEqual(r.items[0].shared, ['Zorblax', 'quokka', 'sleep', 'tundra']);
  assert.deepEqual(r.items[1].shared, ['Quokka', 'sleep'], 'shared terms are as written in the title');
  assert.equal(r.items[0].url, 'https://doi.org/10.1/2');
  assert.equal(r.items[0].venue, 'Journal 2');
  assert.equal(r.items[0].note, '2020 · Journal 2 · cited 1 time');
  assert.equal(r.items[3].url, 'https://en.wikipedia.org/wiki/Quokka');
  assert.equal(r.items[3].source, 'wikipedia');
  assert.equal(r.items[4].source, 'hackernews');
  assert.equal(r.items[4].cited, 120);
  assert.ok(!r.items.some((x) => /Tundra soils|Penguin|again/.test(x.title)));
  assert.deepEqual(r.errors, []);
  assert.ok(calls.every((c) => !/mailto|email/i.test(c)), 'nothing but the search words goes out');
  assert.ok(!calls.some((c) => c.includes('crossref')), 'no Crossref when OpenAlex answered');
  // the same claim again is served from the cache
  const n = calls.length;
  await findSources(claim, { lang: 'en', limit: 6 });
  assert.equal(calls.length, n);
  // limit is respected
  assert.equal((await findSources(claim, { lang: 'en', limit: 2 })).items.length, 2);
});

test('findSources: attribution claim → reference first; acronyms match case-sensitively', async () => {
  const claim = { kind: 'attribution', terms: ['IARC', 'glyphosate', 'herbicide'], query: 'IARC glyphosate herbicide' };
  route = (u) => {
    if (u.hostname === 'api.openalex.org') return json({ results: [oaWork(20, 'IARC review of glyphosate', { cited_by_count: 400 }), oaWork(21, 'Iarc is a word here')] });
    if (u.hostname === 'en.wikipedia.org') return json({ query: { search: [{ title: 'Glyphosate' }] } });
    if (u.hostname === 'hn.algolia.com') return json({ hits: [] });
  };
  const r = await findSources(claim, { lang: 'en' });
  assert.deepEqual(r.items.map((x) => x.title), ['Glyphosate', 'IARC review of glyphosate']);
  assert.equal(r.items[0].kind, 'reference');
});

test('findSources: Crossref is the fallback when OpenAlex fails or finds nothing relevant', async () => {
  for (const [i, oa] of [json({ error: 'boom' }, 500), json({ results: [oaWork(30, 'Something unrelated entirely')] })].entries()) {
    calls = [];
    const word = `Flumbrate${i}`;
    const claim = { kind: 'figure', terms: [word, 'mortgage', 'refinancing'], query: `${word} mortgage refinancing` };
    route = (u) => {
      if (u.hostname === 'api.openalex.org') return oa;
      if (u.hostname === 'api.crossref.org') return json({ message: { items: [{ title: [`${word} and mortgage refinancing`], DOI: `10.5/${word}`, 'container-title': ['Housing Review'], issued: { 'date-parts': [[2019, 3]] }, 'is-referenced-by-count': 33 }] } });
      if (u.hostname === 'en.wikipedia.org') return json({ query: { search: [] } });
      if (u.hostname === 'hn.algolia.com') return json({ hits: [] });
    };
    const r = await findSources(claim, { lang: 'en' });
    assert.equal(r.ok, true);
    assert.equal(r.items.length, 1);
    assert.equal(r.items[0].source, 'crossref');
    assert.equal(r.items[0].url, `https://doi.org/10.5/${word}`);
    assert.equal(r.items[0].year, 2019);
    assert.equal(r.items[0].note, '2019 · Housing Review · cited 33 times');
    assert.ok(calls.some((c) => c.startsWith('https://api.crossref.org/works?query=')));
    if (i === 0) assert.ok(r.errors.some((e) => e.source === 'openalex'), 'the OpenAlex failure is reported');
  }
});

test('findSources: a 429 from Wikipedia is a soft error, not a failed call', async () => {
  const claim = { kind: 'superlative', terms: ['Voyager', 'heliopause'], query: 'Voyager heliopause' };
  route = (u) => {
    if (u.hostname === 'en.wikipedia.org') return { status: 429, body: 'You are making too many requests to the API.' };
    if (u.hostname === 'api.openalex.org') return json({ results: [oaWork(40, 'Voyager 1 crosses the heliopause', { cited_by_count: 70 })] });
    if (u.hostname === 'hn.algolia.com') return json({ hits: [hnHit(41, 'Voyager 2 has left the heliosphere', 300, { url: null })] });
  };
  const r = await findSources(claim, { lang: 'en' });
  assert.equal(r.ok, true);
  const w = r.errors.find((e) => e.source === 'wikipedia');
  assert.match(w.error, /rate-limiting/);
  assert.deepEqual(r.items.map((x) => x.source), ['hackernews', 'openalex'], 'superlative: discussion before papers when there is no reference');
  assert.equal(r.items[0].url, 'https://news.ycombinator.com/item?id=41', 'an HN story with no link points at its thread');
});

test('findSources: nothing relevant for the full query → one retry with the top 3 terms', async () => {
  calls = [];
  const claim = { kind: 'figure', terms: ['Snarfwell', 'lithium', 'battery', 'recycling', 'Ontario'], query: 'Snarfwell lithium battery recycling Ontario' };
  route = (u) => {
    const words = q(u);
    if (u.hostname === 'api.openalex.org') return json({ results: words === 'Snarfwell lithium battery' ? [oaWork(50, 'Lithium battery recycling at scale', { cited_by_count: 12 })] : [oaWork(51, 'Unrelated cooking paper')] });
    if (u.hostname === 'api.crossref.org') return json({ message: { items: [] } });
    if (u.hostname === 'en.wikipedia.org') return json({ query: { search: [] } });
    if (u.hostname === 'hn.algolia.com') return json({ hits: [] });
  };
  const r = await findSources(claim, { lang: 'en' });
  assert.equal(r.ok, true);
  assert.equal(r.searched, 'Snarfwell lithium battery');
  assert.deepEqual(r.items.map((x) => x.title), ['Lithium battery recycling at scale']);
  assert.deepEqual(r.items[0].shared, ['Lithium', 'battery', 'recycling']);
  assert.equal(calls.filter((c) => c.includes('wikipedia.org')).length, 1, 'Wikipedia is asked once per claim');
  assert.equal(calls.filter((c) => c.includes('api.openalex.org')).length, 2);
});

test('findSources: every index down → ok:false with the reasons, never a throw; bad input is harmless', async () => {
  route = () => ({ status: 503, body: 'down' });
  const r = await findSources({ kind: 'date', terms: ['Plonkton', 'treaty'], query: 'Plonkton treaty' }, { lang: 'en' });
  assert.equal(r.ok, false);
  assert.ok(r.error);
  assert.ok(r.errors.length >= 3);
  const empty = await findSources(null);
  assert.equal(empty.ok, true);
  assert.deepEqual(empty.items, []);
});

test('findSources: Chinese claims use zh.wikipedia + OpenAlex only, and say so when nothing matches', async () => {
  calls = [];
  route = (u) => {
    if (u.hostname === 'zh.wikipedia.org') return json({ query: { search: [{ title: '烟酰胺美白' }] } });
    if (u.hostname === 'api.openalex.org') return json({ results: [oaWork(60, 'Niacinamide in dermatology')] });
  };
  const r = await findSources({ kind: 'study', terms: ['烟酰胺', '美白'], query: '烟酰胺 美白' }, { lang: 'zh' });
  assert.equal(r.ok, true);
  assert.deepEqual(r.items.map((x) => x.url), ['https://zh.wikipedia.org/wiki/%E7%83%9F%E9%85%B0%E8%83%BA%E7%BE%8E%E7%99%BD']);
  assert.equal(r.items[0].venue, '维基百科');
  assert.ok(r.errors.some((e) => e.source === 'openalex' && /English/.test(e.error)));
  assert.ok(!calls.some((c) => /algolia|crossref/.test(c)));
});

test('findSources: the relevance guard uses the claim\'s own + borrowed terms (no Gram stains for a microplastics claim)', async () => {
  const claim = claimsFrom(PLASTIC, { hook: PLASTIC_HOOK }).find((x) => /micrograms/.test(x.quote));
  route = (u) => {
    if (u.hostname === 'api.openalex.org') return json({ results: [oaWork(70, 'Gram affiliation and morphological forms of bacteria', { cited_by_count: 5000 }), oaWork(71, 'Bioaccumulation of microplastics in decedent human brains', { cited_by_count: 90 })] });
    if (u.hostname === 'en.wikipedia.org') return json({ query: { search: [{ title: 'Gram stain' }, { title: 'Microplastics' }] } });
    if (u.hostname === 'hn.algolia.com') return json({ hits: [hnHit(72, 'Gram for gram, the best protein', 500)] });
    if (u.hostname === 'api.crossref.org') return json({ message: { items: [] } });
  };
  const r = await findSources(claim, { lang: 'en' });
  assert.equal(r.ok, true);
  assert.deepEqual(r.items.map((x) => x.title), ['Bioaccumulation of microplastics in decedent human brains', 'Microplastics']);
});

test('sourceLine and SOURCE_KINDS', () => {
  assert.equal(sourceLine({ title: 'Coffee and mortality', venue: 'Nutrients', year: 2021, url: 'https://doi.org/10.3390/nu13041241' }), 'Coffee and mortality — Nutrients (2021). https://doi.org/10.3390/nu13041241');
  assert.equal(sourceLine({ title: 'Quokka', venue: 'Wikipedia', year: null, url: 'https://en.wikipedia.org/wiki/Quokka' }), 'Quokka — Wikipedia. https://en.wikipedia.org/wiki/Quokka');
  assert.equal(sourceLine(null), '');
  for (const k of ['paper', 'reference', 'discussion']) assert.ok(SOURCE_KINDS[k].en && SOURCE_KINDS[k].zh);
});
