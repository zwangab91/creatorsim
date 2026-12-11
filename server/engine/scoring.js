// Craft scoring. These are transparent, rule-based craft checks (the kind an
// editor would run through) — NOT a prediction of views. Real performance only
// ever comes from the real platforms.
import { specFor } from '../content/platforms.js';

const CJK_RE = /[㐀-鿿豈-﫿぀-ヿ가-힯]/g;
const clamp = (n, lo = 0, hi = 100) => Math.max(lo, Math.min(hi, n));
const round = Math.round;

export function textStats(text) {
  const t = String(text || '').replace(/\r/g, '').trim();
  const chars = [...t].length;
  const cjk = (t.match(CJK_RE) || []).length;
  const latin = t.replace(CJK_RE, ' ');
  const wordList = latin.match(/[A-Za-z0-9$%][A-Za-z0-9'’$%.\-]*/g) || [];
  const words = wordList.length + round(cjk / 1.7);
  const elen = chars + cjk; // CJK glyphs count double against char budgets
  const isCJK = chars > 0 && cjk / chars > 0.3;
  const sentences = t.split(/(?<=[.!?。！？…])\s+|\n+/).map((s) => s.trim()).filter(Boolean);
  const lines = t.split('\n').map((s) => s.trim()).filter(Boolean);
  const paragraphs = t.split(/\n\s*\n/).map((s) => s.trim()).filter(Boolean);
  return { t, chars, cjk, words, wordList, elen, isCJK, sentences, lines, paragraphs };
}

export function grade(score) {
  return score >= 91 ? 'S' : score >= 80 ? 'A' : score >= 68 ? 'B' : score >= 55 ? 'C' : 'D';
}
export const GRADE_ORDER = ['D', 'C', 'B', 'A', 'S'];
export const gradeRank = (g) => GRADE_ORDER.indexOf(g);

const STOP = new Set('a an the and or but of to in on for with at by from is are was were be been it its this that these those i you he she we they my your our their me us as so if then than not no do does did have has had will would can could should about into over under after before just very really more most some any how what why when who which'.split(' '));
function stem(w) {
  return w.toLowerCase().replace(/[^a-z0-9㐀-鿿]/g, '').replace(/(ing|ed|es|s|ly)$/i, '').slice(0, 6);
}
export function keywords(text) {
  const s = textStats(text);
  const out = new Set();
  for (const w of s.wordList) {
    const lw = w.toLowerCase();
    if (lw.length < 3 || STOP.has(lw)) continue;
    const st = stem(lw);
    if (st.length >= 3) out.add(st);
  }
  // CJK bigrams
  const cj = (s.t.match(/[㐀-鿿]{2,}/g) || []);
  for (const run of cj) for (let i = 0; i < run.length - 1 && i < 12; i++) out.add(run.slice(i, i + 2));
  return out;
}
function overlap(aSet, text) {
  if (!aSet.size) return 0;
  const b = keywords(text);
  const raw = String(text || '');
  let n = 0;
  for (const k of aSet) if (b.has(k) || (/[㐀-鿿]/.test(k) && raw.includes(k))) n++;
  return n;
}

const FUNCTION_WORDS = new Set('the a an to of in is are was i you my your we it this that and or for on with at by be not no how why what when who from as if so but do did has have had can will just than then they them their our me he she his her its'.split(' '));
function looksGibberish(s) {
  if (s.isCJK) return /(.)\1{5,}/.test(s.t);
  if (!s.wordList.length) return true;
  const alpha = s.wordList.filter((w) => /[a-z]/i.test(w));
  if (!alpha.length) return s.wordList.length < 2;
  const noVowel = alpha.filter((w) => w.length > 3 && !/[aeiouy]/i.test(w)).length;
  const longRun = /(.)\1{4,}/.test(s.t);
  const consonantMash = alpha.filter((w) => /[bcdfghjklmnpqrstvwxz]{6,}/i.test(w)).length;
  const uniq = new Set(alpha.map((w) => w.toLowerCase())).size;
  // keyboard mash: several "words" that are consonant runs, and not one ordinary function word among them
  const odd = alpha.filter((w) => w.length > 2 && (!/[aeiouy]/i.test(w) || /[bcdfghjklmnpqrstvwxz]{4,}/i.test(w) || /q(?!u)/i.test(w))).length;
  const plain = alpha.some((w) => FUNCTION_WORDS.has(w.toLowerCase()));
  const mash = alpha.length >= 3 && !plain && odd / alpha.length >= 0.4;
  return mash || noVowel / alpha.length > 0.4 || longRun || consonantMash / alpha.length > 0.3 || (alpha.length >= 6 && uniq / alpha.length < 0.34);
}

const count = (t, list) => list.reduce((n, p) => n + (p instanceof RegExp ? (t.match(p) || []).length : t.includes(p) ? 1 : 0), 0);
const found = (t, list) => list.filter((p) => (p instanceof RegExp ? p.test(t) : t.includes(p)));

const VAGUE = ['things', 'stuff', 'something', 'some ', 'very', 'really', 'interesting', 'amazing', 'awesome', 'great ', 'nice', 'thoughts', 'random', 'various', 'a lot', 'kind of', 'sort of', 'etc', 'stuffs', '一些', '很多', '东西', '分享一下', '随便', '非常', '真的很'];
const UNITS = [/\b(seconds?|minutes?|mins?|hours?|days?|weeks?|months?|years?|steps?|times|x)\b/i, /[$€£¥%]/, /\b\d+(k|m|b)\b/i, /(天|年|个月|小时|分钟|块|元|万|步|次|秒|斤|岁)/];
const LOOPS = ["here's what", 'here is what', "here's why", 'here is why', "here's how", 'what happened', 'the reason', 'nobody tells you', 'no one tells you', 'nobody talks about', 'no one talks about', 'nobody warns', 'until ', 'turns out', ' but ', 'instead', 'actually', 'the truth', 'secret', 'mistake', 'wrong', 'what i learned', 'this is why', "that's when", "that's why", 'and then', 'the real reason', "isn't what you think", 'not what you think', "didn't expect", 'the catch', 'except', 'what changed', 'i was wrong', 'the problem', 'almost', 'surprised', 'unexpected', 'the difference', 'without ', "it's not", "isn't", 'not the ', "wasn't", 'not because', 'the hidden', 'quietly', 'what no one', 'the part', '为什么', '怎么', '如何', '竟然', '居然', '原来', '结果', '没想到', '真相', '秘密', '才知道', '直到', '其实', '但是', '却', '反而', '到底'];
const POWER = ['lost', 'lose', 'cost', 'saved', 'save ', 'quit', 'fired', 'broke', 'fail', 'ruin', 'doubled', 'tripled', 'free', 'fastest', 'easiest', 'never', 'stop', 'warning', 'mistake', 'worst', 'best', 'killed', 'changed', 'finally', 'regret', 'afraid', 'scared', 'hard', 'truth', 'money', 'waste', 'wasted', 'hate', 'love', 'obsessed', 'embarrass', 'terrified', 'burned', 'burnt', 'banned', 'rejected', 'paid', 'debt', 'rich', 'poor', 'lazy', 'pain', 'fear', 'risk', 'dead', 'dying', 'destroy', 'expensive', 'cheap', 'simple', 'proven', 'cried', 'crying', 'angry', 'struggl', 'impossible', 'forever', 'only', 'collapse', 'hurt', 'ugly', 'broken', 'stuck', 'tired', 'exhaust', 'overwhelm', 'secret', 'steal', 'trap', 'scam', 'lie', 'lying', 'wrong', 'boring', 'ignored', 'invisible', 'zero', '亏', '赚', '省', '后悔', '崩溃', '终于', '千万', '别再', '免费', '踩坑', '避雷', '救命', '绝了', '最', '必看', '血亏', '哭'];
const CRINGE = ["you won't believe", 'you wont believe', 'shocking', 'mind-blowing', 'mind blowing', 'game changer', 'game-changer', 'delve', "in today's video", 'in todays video', 'hey guys', 'hi everyone', 'hello everyone', 'welcome back', "let's dive", 'lets dive', 'in this video', 'in this post', 'in this article', 'without further ado', 'smash that', '大家好', '今天给大家', '废话不多说'];
const CTA = ['follow', 'subscribe', 'reply', 'comment', 'share', 'save this', 'save it', 'bookmark', 'link', 'try it', 'try this', 'tell me', 'let me know', 'what would you', "what's your", 'what is your', 'which one', 'drop a', 'dm me', 'sign up', 'join', 'repost', 'tag someone', 'your turn', 'part 2', 'next time', 'see you', 'watch next', 'read next', 'steal this', 'send this', '关注', '收藏', '点赞', '三连', '评论', '转发', '下期', '留言', '告诉我', '你呢'];
const EXAMPLES = ['for example', 'for instance', 'e.g.', 'because', 'so that', 'which means', 'step ', 'first', 'second', 'third', 'instead', "here's how", 'here is how', 'specifically', 'in practice', 'the result', 'that means', 'imagine', 'case', 'when i', 'last week', 'last year', 'yesterday', 'example', '比如', '例如', '因为', '所以', '第一', '第二', '第三', '结果', '具体', '举个例子', '步骤'];
const FILLER = [/\bvery\b/gi, /\breally\b/gi, /\bjust\b/gi, /\bbasically\b/gi, /\bliterally\b/gi, /\bhonestly\b/gi, /\bkind of\b/gi, /\bsort of\b/gi, /\bin order to\b/gi, /\bi think\b/gi];

export const HOOK_TYPES = {
  curiosity: 'Curiosity gap', bold_claim: 'Bold claim', story: 'Story open', number_list: 'Number / list',
  how_to: 'How-to', contrarian: 'Contrarian', question: 'Question', result_first: 'Result first',
  callout: 'Audience callout', warning: 'Warning',
};

// One pattern per hook type, in the order the classifier tries them.
const TYPE_RX = [
  ['warning', (t) => /^\s*(stop|don'?t|never|warning|avoid|beware)\b/.test(t) || /(千万别|别再|避雷|警告|不要)/.test(t)],
  ['how_to', (t) => /^\s*(how to|how i|the .{0,30}guide|a guide|step[- ]by[- ]step)/.test(t) || /(教程|怎么|如何|手把手|攻略)/.test(t)],
  ['contrarian', (t) => /(unpopular opinion|hot take|actually|is overrated|is dead|are wrong|is wrong|myth|stop saying|nobody needs|you don'?t need|其实|没必要|智商税|被高估)/.test(t)],
  ['number_list', (t) => /^\s*(\d+|one|two|three|four|five|six|seven|eight|nine|ten)\b[^.?!]{0,60}\b(ways|tips|things|lessons|mistakes|tools|rules|reasons|ideas|habits|steps|signs|books|apps|facts|secrets)\b/.test(t) || /(\d+个|\d+种|\d+条|\d+件|盘点)/.test(t)],
  ['callout', (t) => /(if you|for (anyone|people|everyone|those)|to (every|all|the) |attention |dear |hey |calling all|如果你|致所有|打工人|学生党|新手)/.test(t)],
  ['question', (t) => /\?\s*$|？\s*$|^\s*(why|what if|what|who|when|is|are|do|does|can|should|have you)\b/.test(t)],
  ['result_first', (t) => /(\$\s?\d|\d+%|\d+x\b|\bfrom \S+ to \S+|→|in \d+ (days?|weeks?|months?|years?)|results?|grew|made|earned|涨粉|赚了|从\d+到)/.test(t)],
  ['story', (t) => (/\b(i|my|we|me)\b/.test(t) && (/\b(was|were|did|got|quit|lost|spent|went|built|made|found|had|left|took|told|said|saw|ran|wrote|bought|sold|gave|broke|came|knew|thought|kept|met|paid|sent|slept|woke|ate|hit|cut|put|read)\b/.test(t) || /\b[a-z]{3,}ed\b/.test(t))) || /(我|那天|去年|上周|当时)/.test(t)],
  ['bold_claim', (t) => /\b(best|worst|only|greatest|most|every|always|never|ultimate|everything|nothing|no one|nobody)\b|最|唯一|天花板/.test(t)],
];
const CURIOSITY_RX = /(here'?s (what|why|how)|nobody (tells|told|talks)|no one (tells|told|talks)|the (real |actual )?reason|(isn'?t|not) what you think|what happened|turns out|the truth about|secret|until (i|you|it|we)\b|you won'?t believe|\.\.\.|…|真相|原来|没想到|竟然|居然|秘密|结果)/;
const norm = (text) => ' ' + String(text || '').toLowerCase().trim() + ' ';

export function classifyHook(text) {
  const t = norm(text);
  for (const [id, test] of TYPE_RX) if (test(t)) return id;
  return 'curiosity';
}
// Does this text use the named move at all (regardless of which type it would be filed under)?
export function hookTypeMatches(text, type) {
  const t = norm(text);
  if (type === 'curiosity') return CURIOSITY_RX.test(t) || classifyHook(text) === 'curiosity';
  const rx = TYPE_RX.find(([id]) => id === type);
  return rx ? rx[1](t) : false;
}
// What the lab looks for, in plain words — shown wherever a hook type is requested.
export const HOOK_TYPE_GUIDE = {
  curiosity: { how: 'Open a loop and leave it open: “here\'s what…”, “the real reason…”, “turns out…”, a trailing “…”.', example: 'I tracked every dollar for a year. Here\'s what the spreadsheet didn\'t show.' },
  bold_claim: { how: 'Plant a flag with an absolute: best, worst, only, every, never, nobody.', example: 'This is the only budgeting rule that survives a bad month.' },
  story: { how: 'Start inside a moment, first person, past tense: “I quit…”, “We lost…”, “Last week I…”.', example: 'I deleted the app at 2 a.m. and slept for the first time in a week.' },
  number_list: { how: 'Lead with a number and a noun: “5 mistakes…”, “3 tools…”, “7 lessons…”.', example: '5 mistakes I made in my first year of freelancing.' },
  how_to: { how: 'Start with “How to…” or “How I…”, or promise a guide / step-by-step.', example: 'How I plan a week of meals in 12 minutes.' },
  contrarian: { how: 'Push against the consensus: “unpopular opinion”, “hot take”, “X is overrated”, “you don\'t need…”, “actually…”.', example: 'Hot take: your morning routine is overrated.' },
  question: { how: 'Ask it — end on a question mark, or open with why / what / is / can / should.', example: 'Why does every productivity system collapse in week three?' },
  result_first: { how: 'Open with the outcome in numbers: $, %, 10x, “from A to B”, “in 30 days”.', example: 'From 0 to 1,000 subscribers in 30 days — with one format.' },
  callout: { how: 'Name who it\'s for: “If you…”, “For anyone who…”, “Hey, new runners…”.', example: 'If you freeze every time you open a blank doc, this is for you.' },
  warning: { how: 'Start with a stop sign: Stop / Don\'t / Never / Avoid / Warning.', example: 'Stop proofing your dough overnight.' },
};

function fitScore(elen, ideal, max) {
  const [lo, hi] = ideal;
  if (elen === 0) return 0;
  if (elen >= lo && elen <= hi) return 100;
  if (elen < lo) return clamp(round(35 + 65 * (elen / lo)));
  if (elen <= max) return clamp(round(100 - 45 * ((elen - hi) / Math.max(1, max - hi))));
  return clamp(round(40 - 40 * Math.min(1, (elen - max) / max)), 5);
}

export function scoreHook(text, ctx = {}) {
  const spec = specFor(ctx.platform, ctx.kind) || { hookIdeal: [28, 110], hookMax: 180 };
  const s = textStats(text);
  const t = ' ' + s.t.toLowerCase() + ' ';
  const tips = [];
  if (s.chars < 4) return { score: 0, grade: 'D', dims: {}, tips: ['Write something first — even a bad first line beats a blank one.'], type: 'curiosity', stats: { chars: s.chars, words: s.words, elen: s.elen } };
  const gib = looksGibberish(s);
  const topicKeys = keywords(`${ctx.topic || ''} ${ctx.promise || ''}`);
  const topicHits = overlap(topicKeys, s.t);

  // 1. fit
  const fit = fitScore(s.elen, spec.hookIdeal, spec.hookMax);
  if (fit < 75) tips.push(s.elen > spec.hookIdeal[1]
    ? `Too long for a ${spec.hookLabel || 'hook'} here: you're at ${s.elen} chars, aim for ${spec.hookIdeal[0]}–${spec.hookIdeal[1]}. Cut the wind-up.`
    : `A bit thin: ${s.elen} chars. Aim for ${spec.hookIdeal[0]}–${spec.hookIdeal[1]} so there's room for a specific detail.`);

  // 2. specificity
  let spec_ = 30;
  const hasDigit = /\d/.test(s.t) || /\b(one|two|three|four|five|six|seven|eight|nine|ten|hundred|thousand|million|half|twice|double)\b/i.test(s.t) || /[一二三四五六七八九十百千万两]/.test(s.t);
  if (hasDigit) spec_ += 28;
  if (UNITS.some((r) => r.test(s.t))) spec_ += 14;
  const proper = (s.t.match(/(?<=[a-z,;:]\s)[A-Z][a-zA-Z0-9]{2,}|"[^"]{3,}"|“[^”]{3,}”|「[^」]{2,}」/g) || []).length;
  if (proper) spec_ += 10;
  if (topicKeys.size) spec_ += topicHits >= 2 ? 22 : topicHits === 1 ? 14 : 0; else spec_ += 10;
  const vague = found(t, VAGUE);
  spec_ -= Math.min(27, vague.length * 9);
  spec_ = clamp(spec_);
  if (spec_ < 75) {
    if (!hasDigit) tips.push('Add one real number — days, dollars, steps, a percentage. Numbers make a claim feel true.');
    else if (vague.length) tips.push(`Swap the vague word${vague.length > 1 ? 's' : ''} (“${vague.map((v) => v.trim()).slice(0, 2).join('”, “')}”) for the actual thing.`);
    else if (topicKeys.size && !topicHits) tips.push('Your hook never names the topic. A stranger should know what this is about in one read.');
    else tips.push('Make it more concrete: a name, a place, a timeframe, an exact result.');
  }

  // 3. curiosity
  let cur = 35;
  const loops = found(t, LOOPS);
  cur += Math.min(45, loops.length * 15);
  if (/[?？]/.test(s.t)) cur += 16;
  if (/^\s*(why|how|what if|what|为什么|怎么|如何)/.test(t.trim())) cur += 10;
  if (/[:—–]|\.\.\.|…|——/.test(s.t) || s.sentences.length === 2) cur += 8;
  if (/\b(this|these|one thing|the one|the only|that one)\b/.test(t) || /(这个|这\d*[个种件条]|一件事|唯一)/.test(t)) cur += 8;
  cur = clamp(cur);
  if (cur < 72) tips.push('No tension yet. Open a loop the reader has to close: “…here\'s what happened”, “the reason isn\'t what you think”, or a question you answer later.');

  // 4. stakes
  let stk = 26;
  const you = /\b(you|your|you're|yours)\b/.test(t) || /你/.test(t);
  const me = /\b(i|my|i'm|i've|we|our|me)\b/.test(t) || /我/.test(t);
  if (you) stk += 16;
  if (me) stk += 10;
  const power = [...new Set(found(t, POWER).map((w) => w.trim().slice(0, 4)))];
  stk += Math.min(40, power.length * 10);
  if (power.length > 5) stk -= 12;
  if (/\bfrom\b.+\bto\b|→|\bvs\.?\b|\binstead of\b|从.+到/.test(t)) stk += 10;
  if (/(for|to) (anyone|every|people|beginners|parents|developers|founders|students|creators|writers|artists|runners|teachers|designers|freelancers)/.test(t)) stk += 10;
  const bangs = (s.t.match(/[!！]/g) || []).length;
  if (bangs > 1) stk -= 10;
  const capsWords = s.wordList.filter((w) => w.length > 3 && w === w.toUpperCase() && /[A-Z]/.test(w)).length;
  if (capsWords > 2) stk -= 12;
  stk = clamp(stk);
  if (stk < 68) tips.push(you || me
    ? 'Raise the stakes: what did it cost, save, risk or change? One loaded word (lost, quit, finally, regret) does a lot.'
    : 'Nobody is in this hook. Put “you” or “I” in it so there\'s a person with something at stake.');

  // 5. clarity
  let cla = 94;
  const longWords = s.wordList.filter((w) => w.replace(/[^a-z]/gi, '').length > 12).length;
  cla -= Math.min(24, longWords * 8);
  const commas = (s.t.match(/[,，、]/g) || []).length;
  if (commas > 2) cla -= 8;
  if (/[()（）]/.test(s.t)) cla -= 5;
  if (/#\w/.test(s.t)) { cla -= 15; tips.push('Keep hashtags out of the hook — they go in the package step.'); }
  if (/https?:\/\//.test(s.t)) { cla -= 20; tips.push('No links in the hook.'); }
  const emoji = (s.t.match(/\p{Extended_Pictographic}/gu) || []).length;
  if (emoji > 2) cla -= 8;
  const longest = Math.max(0, ...s.sentences.map((x) => textStats(x).words));
  if (longest > 24) { cla -= 12; tips.push('One sentence is doing too much. Split it or cut the middle.'); }
  const cringe = found(t, CRINGE);
  if (cringe.length) { cla -= Math.min(36, cringe.length * 18); tips.push(`Cut “${cringe[0].trim()}”. Start at the interesting part.`); }
  if (gib) cla = 5;
  cla = clamp(cla);

  let score = round(fit * 0.15 + spec_ * 0.25 + cur * 0.22 + stk * 0.2 + cla * 0.18);
  if (gib) { score = Math.min(score, 22); tips.unshift('That doesn\'t read like a sentence yet. Say it like you\'d say it to a friend.'); }
  if (s.words < 3 && !s.isCJK) score = Math.min(score, 45);
  score = clamp(score);
  const dims = { fit, specificity: spec_, curiosity: cur, stakes: stk, clarity: cla };
  if (!tips.length) tips.push(score >= 91 ? 'This is a scroll-stopper. Lock it in.' : 'Solid. One more pass on the weakest meter could push it a grade.');
  return { score, grade: grade(score), dims, tips: tips.slice(0, 3), type: classifyHook(s.t), stats: { chars: s.chars, words: s.words, elen: s.elen } };
}

function splitThread(text) {
  const t = String(text || '').replace(/\r/g, '');
  let parts = t.split(/\n\s*(?:---+|\*\*\*+)\s*\n|\n\s*\n/).map((x) => x.trim()).filter(Boolean);
  if (parts.length < 2) parts = t.split(/\n(?=\s*\d+[\/.)])/).map((x) => x.trim()).filter(Boolean);
  return parts;
}

export function bodyMeasure(text, kind, spec) {
  const s = textStats(text);
  if (spec.bodyUnit === 'c') return { n: s.elen, unit: 'chars' };
  if (spec.bodyUnit === 'posts') return { n: splitThread(text).length, unit: 'posts' };
  if (spec.bodyUnit === 'lines') return { n: s.lines.length, unit: 'lines' };
  return { n: s.words, unit: 'words' };
}

export function scoreDraft(text, ctx = {}) {
  const spec = specFor(ctx.platform, ctx.kind) || { bodyUnit: 'w', bodyMin: 50, bodyIdeal: [100, 600], bodyMax: 3000 };
  const kind = ctx.kind || 'post';
  const s = textStats(text);
  const t = ' ' + s.t.toLowerCase() + ' ';
  const tips = [];
  const m = bodyMeasure(text, kind, spec);
  if (s.chars < 10) return { score: 0, grade: 'D', dims: {}, tips: ['Nothing to score yet. Ugly first drafts are allowed — encouraged, even.'], complete: false, measure: m, words: s.words };
  const gib = looksGibberish(s);

  // 1. length
  const length = fitScore(m.n, spec.bodyIdeal, spec.bodyMax);
  if (m.n < spec.bodyMin) tips.push(`Too short to ship: ${m.n} ${m.unit}, minimum ${spec.bodyMin}. Aim for ${spec.bodyIdeal[0]}–${spec.bodyIdeal[1]}.`);
  else if (m.n > spec.bodyMax) tips.push(`Over the limit: ${m.n} ${m.unit}, max ${spec.bodyMax}. Cut your second-best idea.`);
  else if (length < 80) tips.push(m.n < spec.bodyIdeal[0] ? `Room to add value: ${m.n} ${m.unit}, sweet spot is ${spec.bodyIdeal[0]}–${spec.bodyIdeal[1]}.` : `Running long: ${m.n} ${m.unit}, sweet spot is ${spec.bodyIdeal[0]}–${spec.bodyIdeal[1]}.`);

  // 2. structure
  let str = 50;
  const hookKeys = keywords(ctx.hook || '');
  const head = kind === 'article' || kind === 'video' ? s.t.slice(0, 500) : (s.lines[0] || '');
  const hookCarried = hookKeys.size ? overlap(hookKeys, head) / hookKeys.size : 0.5;
  if (kind === 'post') {
    if (s.elen > 140 ? s.lines.length >= 2 : true) str += 22; else tips.push('Break it into 2–4 short lines. Walls of text get scrolled past.');
    str += round(hookCarried * 28);
  } else if (kind === 'thread') {
    const posts = splitThread(text);
    const over = posts.filter((p) => textStats(p).elen > (spec.perPostMax || 280)).length;
    if (!over) str += 20; else tips.push(`${over} post${over > 1 ? 's are' : ' is'} over the ${spec.perPostMax}-char limit.`);
    if (posts.length >= 3) str += 12;
    str += round(hookCarried * 18);
    const last = (posts[posts.length - 1] || '').toLowerCase();
    if (CTA.some((c) => last.includes(c)) || /[?？]/.test(last) || /(tl;?dr|recap|summary|总结)/.test(last)) str += 10; else tips.push('End the thread with a recap or a question — the last post decides the replies.');
  } else if (kind === 'article') {
    const heads = s.lines.filter((l) => /^#{1,4}\s|^\*\*.+\*\*$/.test(l) || (l.length < 60 && !/[.。!?！？,，:：]$/.test(l) && l.split(' ').length <= 9 && l.split(' ').length >= 1)).length;
    if (heads >= 3) str += 24; else if (heads >= 1) str += 12; else tips.push('Add subheadings. Most readers skim before they commit.');
    const longParas = s.paragraphs.filter((p) => textStats(p).words > 110).length;
    if (!longParas) str += 12; else tips.push(`${longParas} paragraph${longParas > 1 ? 's run' : ' runs'} past ~110 words. Break ${longParas > 1 ? 'them' : 'it'} up.`);
    str += round(hookCarried * 14);
  } else if (kind === 'video') {
    const beats = s.lines.filter((l) => /^\s*(\[|\(|#|\d+[.):]|\d+:\d\d|hook|intro|cold open|beat|scene|part|b-?roll|cut to|outro|cta|开场|片头|正片|结尾)/i.test(l)).length;
    if (beats >= 4) str += 24; else if (beats >= 2 || s.paragraphs.length >= 5) str += 14; else tips.push('Mark your beats ([HOOK], [1], [2], [CTA] or timestamps). A script without beats is a ramble.');
    str += round(hookCarried * 18);
    if (s.paragraphs.length >= 4 || s.lines.length >= 8) str += 8;
  } else if (kind === 'short') {
    if (s.lines.length >= 3) str += 20; else tips.push('Write it beat by beat — one line per shot or sentence, at least 3 beats.');
    str += round(hookCarried * 24);
    if (s.lines.length <= 16) str += 6;
  } else if (kind === 'carousel') {
    const slideish = s.lines.filter((l) => textStats(l).elen <= 140).length;
    if (slideish >= 4) str += 22; else tips.push('One short line per slide. If a slide needs a paragraph, it needs two slides.');
    if (/caption\s*[:：]|文案\s*[:：]|正文\s*[:：]/i.test(s.t) || s.paragraphs.length >= 2) str += 12; else tips.push('Add the caption after a blank line (start it with “Caption:”).');
    str += round(hookCarried * 16);
  }
  str = clamp(str);

  // 3. readability
  let read = 100;
  const sentLens = s.sentences.map((x) => textStats(x).words).filter((n) => n > 0);
  const avg = sentLens.length ? sentLens.reduce((a, b) => a + b, 0) / sentLens.length : 0;
  if (avg > 22) read -= clamp(round((avg - 22) * 4), 0, 40);
  const longS = sentLens.filter((n) => n > 32).length;
  read -= Math.min(24, longS * 8);
  const fillerN = FILLER.reduce((n, r) => n + (s.t.match(r) || []).length, 0);
  if (s.words > 30 && fillerN / s.words > 0.035) { read -= 12; tips.push('Filler alert (“just”, “really”, “basically”…). Delete them and nothing is lost.'); }
  if (avg > 22 || longS) tips.push('Sentences are running long. Read it out loud; put a full stop wherever you breathe.');
  if (gib) read = 5;
  read = clamp(read);

  // 4. substance
  let sub = 30;
  const nums = (s.t.match(/\d+/g) || []).length;
  sub += Math.min(20, nums * 5);
  const ex = found(t, EXAMPLES).length;
  sub += Math.min(24, ex * 6);
  const topicKeys = keywords(`${ctx.topic || ''} ${ctx.promise || ''}`);
  const cover = topicKeys.size ? overlap(topicKeys, s.t) / topicKeys.size : 0.5;
  sub += round(cover * 18);
  const uniq = s.wordList.length ? new Set(s.wordList.map((w) => w.toLowerCase())).size / s.wordList.length : 0.6;
  if (uniq > 0.45 || s.isCJK) sub += 8;
  if (/["“”「」]/.test(s.t)) sub += 4;
  sub = clamp(sub);
  if (sub < 65) tips.push(nums ? 'Show, don\'t assert: add one concrete example (“for example…”, “last week I…”).' : 'It\'s all claims, no proof. Add a number or a specific example so they believe you.');

  // 5. ending
  const tail = s.t.slice(Math.max(0, s.t.length - Math.max(160, round(s.t.length * 0.22)))).toLowerCase();
  const hasCta = CTA.some((c) => tail.includes(c)) || /[?？]\s*$/.test(s.t);
  const end = hasCta ? 100 : 45;
  if (!hasCta) tips.push('The ending just… stops. Close with a question, a next step, or a reason to follow.');

  let score = round(length * 0.2 + str * 0.25 + read * 0.15 + sub * 0.25 + end * 0.15);
  if (gib) score = Math.min(score, 20);
  if (m.n < spec.bodyMin) score = Math.min(score, 54);
  score = clamp(score);
  const complete = m.n >= spec.bodyMin && m.n <= spec.bodyMax * 1.15 && score >= 45 && !gib;
  if (!tips.length) tips.push(score >= 85 ? 'Tight. This is ready for packaging.' : 'Good bones. Polish the weakest meter for a higher grade.');
  return { score, grade: grade(score), dims: { length, structure: str, readability: read, substance: sub, ending: end }, tips: tips.slice(0, 3), complete, measure: m, words: s.words };
}

// Package fields per kind (rendered by the client as a form).
export const PACKAGE_FIELDS = {
  video: [
    { id: 'title', label: 'Final title', ideal: [28, 62], max: 100, required: true, from: 'hook' },
    { id: 'thumbText', label: 'Thumbnail text (≤ 5 words, NOT the title again)', maxWords: 5, required: true },
    { id: 'thumbVisual', label: 'Thumbnail visual (what is in the frame?)', min: 15, required: true },
    { id: 'description', label: 'Description — first two lines', ideal: [60, 300], max: 5000 },
    { id: 'tags', label: 'Tags / hashtags', tags: true },
  ],
  short: [
    { id: 'onScreen', label: 'On-screen text in the first frame', maxWords: 9, required: true, from: 'hook' },
    { id: 'caption', label: 'Caption', ideal: [20, 220], max: 2200, required: true },
    { id: 'tags', label: 'Hashtags', tags: true },
    { id: 'sound', label: 'Sound / music note (optional)' },
  ],
  post: [
    { id: 'visual', label: 'Attached visual', options: ['none', 'image', 'video', 'screenshot', 'chart'], required: true },
    { id: 'reply', label: 'First reply (link, source or bonus — optional)', max: 500 },
    { id: 'tags', label: 'Hashtags (0–2, optional)', tags: true },
    { id: 'when', label: 'When will you post?', options: ['now', 'morning', 'lunch', 'evening', 'late night'], required: true },
  ],
  thread: [
    { id: 'visual', label: 'Visual on post #1', options: ['none', 'image', 'video', 'screenshot', 'chart'], required: true },
    { id: 'reply', label: 'Final post CTA / link (optional)', max: 500 },
    { id: 'tags', label: 'Hashtags (0–2, optional)', tags: true },
    { id: 'when', label: 'When will you post?', options: ['now', 'morning', 'lunch', 'evening', 'late night'], required: true },
  ],
  article: [
    { id: 'title', label: 'Final headline', ideal: [32, 72], max: 110, required: true, from: 'hook' },
    { id: 'subtitle', label: 'Subtitle / dek', ideal: [40, 140], max: 250, required: true },
    { id: 'preview', label: 'Email preview / first sentence', ideal: [40, 160], max: 300 },
    { id: 'cover', label: 'Cover image idea', min: 10 },
    { id: 'tags', label: 'Tags / topics', tags: true },
  ],
  carousel: [
    { id: 'title', label: 'Cover text / note title', ideal: [10, 60], max: 90, required: true, from: 'hook' },
    { id: 'coverVisual', label: 'Cover visual (what is the image?)', min: 12, required: true },
    { id: 'caption', label: 'Caption', ideal: [60, 700], max: 2200, required: true },
    { id: 'tags', label: 'Hashtags / topics', tags: true },
  ],
};

export function parseTags(v) {
  return String(v || '').split(/[\s,，、]+/).map((x) => x.replace(/^#+/, '').trim()).filter(Boolean);
}

export function scorePackage(pkg = {}, ctx = {}) {
  const kind = ctx.kind || 'post';
  const fields = PACKAGE_FIELDS[kind] || PACKAGE_FIELDS.post;
  const spec = specFor(ctx.platform, kind) || {};
  const tagsIdeal = spec.tagsIdeal || [0, 5];
  const checks = [];
  const tips = [];
  const topicKeys = keywords(`${ctx.topic || ''} ${ctx.promise || ''} ${ctx.hook || ''}`);
  let missing = 0;
  for (const f of fields) {
    const raw = String(pkg[f.id] ?? '').trim();
    const st = textStats(raw);
    if (f.tags) {
      const tags = parseTags(raw);
      const [lo, hi] = tagsIdeal;
      let sc = tags.length >= lo && tags.length <= hi ? 100 : tags.length < lo ? 45 : clamp(100 - (tags.length - hi) * 15, 30);
      if (tags.some((x) => x.length > 28)) sc -= 20;
      checks.push({ id: f.id, label: 'Tags', score: clamp(sc) });
      if (sc < 80) tips.push(tags.length < lo ? `Add ${lo - tags.length} more tag${lo - tags.length > 1 ? 's' : ''}: ${lo}–${hi} works here.` : `Too many tags (${tags.length}). ${lo}–${hi} focused ones beat a wall.`);
      continue;
    }
    if (!raw) {
      if (f.required) { missing++; checks.push({ id: f.id, label: f.label, score: 0 }); tips.push(`Missing: ${f.label.split('(')[0].trim()}.`); }
      continue;
    }
    let sc = 100;
    if (f.options) { checks.push({ id: f.id, label: f.label, score: 100 }); continue; }
    if (f.ideal) sc = Math.min(sc, fitScore(st.elen, f.ideal, f.max || f.ideal[1] * 3));
    if (f.max && st.elen > f.max) sc = Math.min(sc, 30);
    if (f.min && st.elen < f.min) { sc = Math.min(sc, 55); tips.push(`${f.label.split('(')[0].trim()}: be more specific (a few more words).`); }
    if (f.maxWords && st.words > f.maxWords) { sc = Math.min(sc, 50); tips.push(`${f.label.split('(')[0].trim()}: ${st.words} words is too many — max ${f.maxWords}. It has to read at thumb size.`); }
    if (f.id === 'thumbText' && ctx.hook) {
      const hk = keywords(ctx.hook); const ov = hk.size ? overlap(hk, raw) / Math.max(1, keywords(raw).size) : 0;
      if (ov > 0.74 && keywords(raw).size >= 2) { sc = Math.min(sc, 60); tips.push('Thumbnail text repeats the title. Make them a duo: the thumbnail adds, the title explains.'); }
    }
    if ((f.id === 'caption' || f.id === 'description' || f.id === 'subtitle') && topicKeys.size && !overlap(topicKeys, raw)) { sc = Math.min(sc, 70); tips.push(`${f.label.split('—')[0].split('(')[0].trim()}: mention the topic in plain words — search and skimmers both need it.`); }
    if (looksGibberish(st) && st.words >= 2) sc = Math.min(sc, 15);
    checks.push({ id: f.id, label: f.label, score: clamp(sc) });
  }
  const scored = checks.length ? round(checks.reduce((a, c) => a + c.score, 0) / checks.length) : 0;
  const score = clamp(scored);
  const complete = missing === 0 && score >= 50;
  if (!tips.length) tips.push(score >= 85 ? 'Packaged like a pro.' : 'Decent package. Tighten the weakest field.');
  return { score, grade: grade(score), checks, tips: tips.slice(0, 3), complete };
}

export function craftScore(piece) {
  const h = piece.hookScore?.score || 0;
  const d = piece.draftScore?.score || 0;
  const p = piece.packageScore?.score || 0;
  const score = round(h * 0.4 + d * 0.4 + p * 0.2);
  return { score, grade: grade(score) };
}
