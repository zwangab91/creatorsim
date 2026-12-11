// Craft scoring. These are transparent, rule-based craft checks (the kind an
// editor would run through) — NOT a prediction of views. Real performance only
// ever comes from the real platforms.
import { specFor } from '../content/platforms.js';

const CJK_RE = /[㐀-鿿豈-﫿぀-ヿ가-힯]/g;
const CJK1 = /[㐀-鿿豈-﫿぀-ヿ가-힯]/;
const clamp = (n, lo = 0, hi = 100) => Math.max(lo, Math.min(hi, n));
const { round, ceil, floor } = Math;

// The one place the CJK conversions live:
//  · a 字 takes two "chars" of a platform's character budget, so character limits are halved
//    and Chinese text is measured in real characters (the number a counter shows);
//  · one English word is worth about two 字, so word limits are doubled and measured in 字.
export const CJK_RULES = { charsPerZi: 2, ziPerWord: 2 };

const ABBR_END = /(?:\b(?:a\.m|p\.m|e\.g|i\.e|vs|mr|mrs|ms|dr|st|no|etc|inc|ltd|jr|sr|approx|fig)\.)["')\]]*$/i;
function splitSentences(text) {
  const parts = String(text || '').split(/(?<=[.!?…]["”’')\]]*)\s+|(?<=[。！？]["”’」』）]*)(?=[^\s。！？"”’」』）])|(?<=[!?]["”’」』）]*)(?=[㐀-鿿])|\n+/);
  const out = [];
  for (const raw of parts) {
    const p = (raw || '').trim();
    if (!p) continue;
    if (out.length && ABBR_END.test(out[out.length - 1]) && /^[a-z0-9]/.test(p)) out[out.length - 1] += ' ' + p;
    else out.push(p);
  }
  return out;
}

export function textStats(text) {
  const t = String(text || '').replace(/\r/g, '').trim();
  const chars = [...t].length;
  const cjk = (t.match(CJK_RE) || []).length;
  const latin = t.replace(CJK_RE, ' ');
  const wordList = latin.match(/[A-Za-z0-9$%][A-Za-z0-9'’$%.\-]*/g) || [];
  const words = wordList.length + round(cjk / 1.7);
  const elen = chars + cjk; // CJK glyphs count double against char budgets
  const isCJK = chars > 0 && cjk / chars > 0.3;
  const zi = cjk + wordList.length; // 字数: CJK glyphs, with each Latin word / number counted once
  const sentences = t.split('\n').flatMap((l) => splitSentences(l));
  const lines = t.split('\n').map((s) => s.trim()).filter(Boolean);
  const paragraphs = t.split(/\n\s*\n/).map((s) => s.trim()).filter(Boolean);
  return { t, chars, cjk, words, wordList, elen, isCJK, zi, lang: isCJK ? 'zh' : 'en', sentences, lines, paragraphs };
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

const found = (t, list) => list.filter((p) => (p instanceof RegExp ? p.test(t) : t.includes(p)));
const clip = (str, n = 140) => { const a = [...String(str || '').replace(/\s+/g, ' ').trim()]; return a.length > n ? a.slice(0, n - 1).join('').trimEnd() + '…' : a.join(''); };
const hashId = (str) => { let h = 5381; for (const ch of String(str)) h = ((h * 33) ^ ch.codePointAt(0)) >>> 0; return h.toString(36); };
const lower = (text) => String(text || '').toLowerCase().replace(/[’‘]/g, "'").replace(/[“”]/g, '"');
const norm = (text) => ' ' + lower(text).trim() + ' ';
// The writer's own wording for a lower-cased match.
function own(text, snippet) {
  const i = lower(text).indexOf(snippet);
  return i < 0 ? snippet : String(text).slice(i, i + snippet.length);
}

const VAGUE = [/\bthings\b/, /\bstuffs?\b/, /\bsomething\b/, /\bsome\b/, /\bvery\b(?! (?:little|few)\b)/, /\breally\b/, /\binteresting\b/, /\bamazing\b/, /\bawesome\b/, /\bgreat\b/, /\bnice\b/, /\bthoughts\b/, /\brandom\b/, /\bvarious\b/, /\ba lot\b/, /\bkind of\b/, /\bsort of\b/, /\betc\b/, /一些/, /很多/, /东西/, /分享一下/, /随便/, /非常/, /真的很/, /心得/, /好物/];
const vagueFound = (t) => VAGUE.map((rx) => (rx.exec(t) || [])[0]).filter(Boolean);
const CRINGE = ["you won't believe", 'you wont believe', 'shocking', 'mind-blowing', 'mind blowing', 'game changer', 'game-changer', 'delve', "in today's video", 'in todays video', 'hey guys', 'hi everyone', 'hello everyone', 'welcome back', "let's dive", 'lets dive', 'in this video', 'in this post', 'in this article', 'without further ado', 'smash that', '大家好', '今天给大家', '废话不多说'];
const CTA = ['follow', 'subscribe', 'reply', 'comment', 'share', 'save this', 'save it', 'bookmark', 'link', 'try it', 'try this', 'tell me', 'let me know', 'what would you', "what's your", 'what is your', 'which one', 'drop a', 'dm me', 'sign up', 'join', 'repost', 'tag someone', 'your turn', 'part 2', 'next time', 'see you', 'watch next', 'read next', 'steal this', 'send this', 'send it', 'send me', 'write back', 'hit reply', 'email me', '关注', '收藏', '点赞', '三连', '评论', '转发', '下期', '留言', '告诉我', '你呢', '蹲', '码住', '私信', '戳'];
// Calls to action beyond the stock list: an imperative verb at a clause start or aimed at an object.
const CTA_EXTRA_RX = /(?:^|[.!?。！？,，;:]\s*|\b(?:and|then|please|now|just|so|or)\s+)["'(]?(?:drop|send|reply|share|tag|vote|pick|guess|rate|stitch|duet|follow|subscribe|save|comment|tell me)\b|\b(?:drop|send|tag|rate|vote|guess|pick|stitch|duet|share|save) (?:your|yours|a|an|me|us|it|this|that|them|someone|a friend|below|in the comments|which|who|what)\b|\blink in (?:bio|the description)\b|\btry this\b|评论|留言|告诉我|三连|关注|收藏|点赞|转发|蹲/i;
const ctaFound = (lowerText) => CTA.find((p) => lowerText.includes(p)) || ((CTA_EXTRA_RX.exec(lowerText) || [])[0] || '').trim() || null;
const EXAMPLES = ['for example', 'for instance', 'e.g.', 'because', 'so that', 'which means', 'step ', 'first', 'second', 'third', 'instead', "here's how", 'here is how', 'specifically', 'in practice', 'the result', 'that means', 'imagine', 'case', 'when i', 'last week', 'last year', 'yesterday', 'example', '比如', '例如', '因为', '所以', '第一', '第二', '第三', '结果', '具体', '举个例子', '步骤'];
const FILLER = [/\bvery\b/gi, /\breally\b/gi, /\bjust\b/gi, /\bbasically\b/gi, /\bliterally\b/gi, /\bhonestly\b/gi, /\bkind of\b/gi, /\bsort of\b/gi, /\bin order to\b/gi, /\bi think\b/gi, /\bactually\b/gi, /\bquite\b/gi, /然后/g, /就是说?/g, /的话/g, /其实/g, /真的/g, /非常/g];

// ───────────────────────── hook types ─────────────────────────
export const HOOK_TYPES = {
  curiosity: 'Curiosity gap', bold_claim: 'Bold claim', story: 'Story open', number_list: 'Number / list',
  how_to: 'How-to', contrarian: 'Contrarian', question: 'Question', result_first: 'Result first',
  callout: 'Audience callout', warning: 'Warning', plain: 'Plain statement',
};
// Types a sprint can ask for ("plain" is the classifier's fallback, not a move to practise).
export const SPRINT_TYPES = Object.keys(HOOK_TYPES).filter((k) => k !== 'plain');

const hit = (rx) => (t) => { const m = rx.exec(t); return m ? (m[0].trim() || m[0]) : null; };
const GROUPS = 'beginners?|parents?|developers?|devs|founders?|students?|creators?|writers?|artists?|runners?|teachers?|designers?|freelancers?|owners?|managers?|engineers?|nurses?|cooks?|players?|gamers?|readers?|photographers?|marketers?|coders?|programmers?|lifters?|bakers?|gardeners?|travell?ers?|investors?|renters?|homeowners?|introverts?|newbies|moms?|dads?|illustrators?|editors?|musicians?|guitarists?|streamers?|youtubers?|podcasters?|cyclists?|climbers?|knitters?|woodworkers?|hikers?|campers?|drivers?|shoppers?|sellers?|buyers?|leaders?|juniors?|seniors?|interns?|grads?|graduates?|adults?|teens?|women|men|folks';
const NUM_TOK = '(?:\\d[\\d,.]*|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fifteen|twenty|thirty|fifty)';
const UNIT_WORD = /^(seconds?|secs?|minutes?|mins?|hours?|hrs?|days?|weeks?|months?|years?|yrs?|percent|dollars?|bucks|times|euros?|pounds?|degrees?|miles?|calories)$/;
const LEAD_COUNT = new RegExp(`^\\s*["'(]?(${NUM_TOK})\\s+((?:[\\p{L}'-]+\\s+){0,3}?)([\\p{L}'-]{3,}s)\\b`, 'u');
function leadingCount(t) { // "5 résumé mistakes", "200 cold emails" — but not "30 days" or "0 to 1,000"
  const m = LEAD_COUNT.exec(t);
  if (!m) return null;
  const mid = m[2].trim().split(/\s+/).filter(Boolean);
  if (UNIT_WORD.test(m[3]) || mid.some((w) => FUNCTION_WORDS.has(w) || UNIT_WORD.test(w))) return null;
  return m[0].trim();
}
const ZH_COUNT = /(?<![\d.])(?<!(?:测了|试了|买了|用了|换了|看了|花了|踩了|对比了|只有|只剩|其中|才|第)\s?)(?:\d+|[二三四五六七八九十两]|十[一二三四五六七八九])\s*(?:个(?!月|小时|星期|礼拜|度)|种|条|件|样|款|招|步|本|部|句|类|支|瓶|只|张|家|位|片|颗|盒|包|大(?=[一-鿿]))|盘点|合集|清单/;
// "第3支绝了", "第2款才49": a pointer into a list, with any measure word
const ZH_POINTER = /第\s?(?:\d+|[一二三四五六七八九十两]+)\s?(?:个|支|款|瓶|件|条|种|样|步|招|只|张|本|家|次|位|块|片|颗|盒|包)(?=[^，。！？]{0,4}(?:绝了|封神|最|才|竟然|居然|直接|yyds|赢|扛|不|没))/;
const PAST = /\b(was|were|did|got|quit|lost|spent|went|built|made|found|had|left|took|told|said|saw|ran|wrote|bought|sold|gave|broke|came|knew|thought|kept|met|paid|sent|slept|woke|ate|hit|cut|put|read|couldn't|didn't|grew|drew|taught|caught|fell|felt|won|began|flew|drove|chose|forgot|learnt)\b|\b[a-z]{3,}ed\b/;
const TIMEMARK = /\b(\w+ (years?|months?|weeks?|days?|hours?) ago|last (week|night|year|month|summer|winter|spring|fall|monday|tuesday|wednesday|thursday|friday|saturday|sunday)|yesterday|this morning|at \d{1,2}(:\d\d)? ?(a\.?m\.?|p\.?m\.?)|when i was)\b/;
const PAST_SRC = PAST.source;
const STORY_NEAR_RX = new RegExp(`\\b(?:i|we|my|our)\\b(?:\\s+[\\w'’-]+){0,5}?\\s+(?:${PAST_SRC})|(?:${PAST_SRC})(?:\\s+[\\w'’-]+){0,2}?\\s+(?:me|us|i|we|my|our)\\b`);
function storyHit(t) {
  const zh = /(那天|去年|上周|当时|昨天|前年|\d+年前|[一二三四五六七八九十两半]年前|个月前|小时候|第一次|后来)/.exec(t) || /我.{0,22}了/.exec(t);
  if (zh) return zh[0];
  const p = /\b(i|my|we|me|our)\b/.exec(t);
  if (!p) return null;
  // a past-tense moment needs the first person near its verb: "I quit…", "my RAG answers were…", "nobody told me".
  // "i swear half the challenge … is figuring out which chat the decision was made in" is an observation, not a story.
  const near = STORY_NEAR_RX.exec(t);
  if (near) return near[0].trim();
  const tm = TIMEMARK.exec(t);
  return tm ? tm[0] : null;
}
// A question needs a question mark or a real inversion ("Why do…", "Is it…", "Can you…").
// "Why this lead explosion is so maddening" and "What X does and doesn't tell us" are statements.
const AUX = "do|does|did|is|are|was|were|am|can|could|should|would|will|won't|has|have|had|must|might|don't|doesn't|didn't|isn't|aren't|wasn't|can't|couldn't|shouldn't|wouldn't|haven't|hasn't";
const WH_INVERTED = new RegExp(`^["'(]?(?:why|what|who|when|where|which|how)(?: [\\w'-]+)? (?:${AUX})\\b`);
function questionHit(t) {
  const tt = t.trim();
  if (/[?？]["'”’」]?$/.test(tt)) return '?';
  const m = /^["'(]?(what if|is|are|do|does|did|can|could|should|would|will|have you|has anyone|ever wonder(ed)?|(genuine|quick|serious|honest) question)\b/.exec(tt) || (WH_INVERTED.test(tt) && /^["'(]?\w+/.exec(tt));
  if (m && !/^["'(]?(when (i|we|my|you|the)\b|what (i|we|my|nobody|no one|\d+|the|happened|it|they|you)\b|who i\b|do (this|not|the)\b|can't|is it just me$|which is\b|where i\b|will power|how (to|i|we)\b)/.test(tt)) return m[0];
  const z = /^(为什么|为啥|难道|有没有|是不是|谁|哪)/.exec(tt) || /(吗|呢)[!！]?$/.exec(tt);
  return z ? z[0] : null;
}
const CURIOSITY_RX = /here(?:'?s| is| are) (?:what|why|how|where|who|the|one|a|an|my|every|everything|\d)|\bthe (?:one|single|only) [\w'-]+(?: [\w'-]+){0,4}? (?:that|which|i|we|my|the|nobody|no one|you|it)\b|\bwhat (?:almost )?(?:nobody|no one)\b|\b(?:made obvious|didn'?t show|never showed|doesn'?t show|left out|(?:was|were) hiding|never mention(?:s|ed)?|won'?t tell you|don'?t tell you|didn'?t tell (?:me|you|us))\b|\b(?:evals?|tests?|logs?|data|numbers?|dashboards?|reviews?|guides?|tutorials?|everyone|everybody|i|we|they) (?:all |completely |totally )?missed\b|(nobody|no one) (tells|told|talks|reads|knows|warns|mentions|uses|switched|noticed|explains|teaches)|almost (nobody|no one)|the (real|actual|hidden|true|one|single|embarrassing|boring|weird|strange|surprising|unexpected|interesting) (reason|cause|problem|fix|trick|secret|difference|thing|part|catch|cost|answer)|\bthe reason\b|(isn'?t|not|wasn'?t) what you (think|expect)|has nothing to do with|what (actually |really )?happen(s|ed)|turns out|the truth about|\bsecrets?\b|until (i|you|it|we|one|the)\b|you won'?t believe|\.\.\.|…|hope you (skim|miss|never|don'?t)|i almost didn'?t|it'?s the one that|what [^.?!]{1,40}? (didn'?t|doesn'?t|won'?t|can'?t|don'?t) (show|tell|say|mention|teach|want)|the (catch|twist|plot twist|kicker)\b|there'?s (one|a) [\w\s]{1,25}?(that|in every|nobody)|didn'?t expect|by accident|what i (found|learned|noticed|saw|discovered)|真相|原来|没想到|想不到|竟然|居然|秘密|结果|没人告诉|没人说|没人知道|才知道|才发现|后来|到底|究竟|揭秘|有件事|一件事|内幕|背后|不为人知|第\s?\d+\s?[个样条款种招步]|(?:那|这)(?:一)?(?:步|招|点|样|款|瓶|个细节|个原因|个习惯|个动作|个方法|个办法|件事|个东西|句话)(?=[，。！？…:：]|\s*$)|全靠|就靠|秘诀|只差一步|有一(?:步|点|招|样)|省掉的|没说的|没人提/;

const RESULT_HIT = hit(/[$€£¥]\s?\d|\d[\d,.]*\s?%|\b\d+(\.\d+)?x\b|→|->|\bin \d+ (seconds?|minutes?|hours?|days?|weeks?|months?|years?)\b|\bresults?\b|\b(grew|made|earned|saved|gained|doubled|tripled)\b[^.?!]{0,16}?[$€£\d]|\bspoiler\b|\bfinal (answer|list|setup|verdict|version)\b|\bafter \d+ (years?|months?|weeks?|days?|tries|attempts|drafts|rounds)\b|\bit started as\b|\bhere are the numbers\b|\bwent from\b|\b\d[\d,.]* to \d[\d,.]*\b|涨粉|赚了|从\d+到|\d+\s*(?:天|周|个星期|个月|年)(?:内|里)?从[^，。！？]{1,12}到|横评|测评|瘦了|省了|涨了|只花了|翻倍|拿下|考上|上岸|做到了|搞定|\d+\s*(?:天|周|个星期|个月|年|小时|分钟)[^，。！？,.!?]{0,12}?(?:少了|多了|没了|好了|白了|降了|淡了|消了|干净了|一半)|(?:少了|多了|降了|涨了|瘦了|白了)\s*(?:一半|一大半|\d|[一二三四五六七八九十两]+(?:斤|倍|成|个度))/);
// "From X to Y" is a result only when both ends can be measured (numbers, money, %, time, ranks) — not "from bag-of-words to transformers".
function measuredFromTo(t) {
  const m = /\bfrom\s+([^.?!,;:]{1,40}?)\s+to\s+([^.?!,;:]{1,30})/.exec(t);
  if (!m) return null;
  const meas = /\d|\b(?:zero|nothing|none|broke|last place|first place|top \w+|#\d)\b/;
  return meas.test(m[1]) && meas.test(m[2].split(/\s+/).slice(0, 4).join(' ')) ? m[0].trim() : null;
}
// A counted result up front, then the outcome: "100 GTA 6 tests. Only 3 broke the game.", "40 tries, 2 wins"
const COUNTED_RESULT_RX = /^\s*["'(]?\d[\d,.]*\s+[^.?!,;:—–]{2,40}?\s*[.,;:—–]\s*(?:(?:only|just|and|but|then|so far|of them|all)\s+)?\d[\d,.]*\s+[a-z][\w'-]*/;
const countedResult = hit(COUNTED_RESULT_RX);
// A reversal: the line states something, then refuses the obvious reading. It withholds the "why" and takes a side.
const REVERSAL_RX = /[.!?;:—–]\s*(?:but\s+)?(?:that|this|it|which)\s+(?:doesn'?t|does not|isn'?t|is not|wasn'?t|won'?t|didn'?t)\s+(?:mean|prove|make|tell|show|explain|cause)\b|\b(?:it|this|that)\s+(?:isn'?t|is not|wasn'?t)\b[^.?!]{1,50}?[.,;—–]\s*(?:it'?s|it is|it was|this is|that'?s)\b|[\w%°'")]\s*,\s+not\s+(?!only\b|even\b|yet\b|sure\b|once\b|always\b|that\b|to\b|so\b|much\b|many\b|least\b|really\b|quite\b|necessarily\b|exactly\b|bad\b|everyone\b|all\b)[\w$]|\b(?:doesn'?t|don'?t|isn'?t|aren'?t|didn'?t|wasn'?t)\b[^.?!]{1,50}?\s[—–-]\s(?:it|they|this|that|you)\b|不是.{1,14}而是|并不|不代表|不等于/;
const reversalHit = hit(REVERSAL_RX);
// A reversal punchline: two sentences, the second short, and it turns the goal of the first into its opposite
// ("…prove my parser was correct. It wrote a lovely proof for a bug."). A complete story with a turn.
const PUNCH_PAIRS = [
  [/\b(?:correct|right|accurate|valid|prove[sd]?|proof|true|safe|secure|fix(?:ed)?|bug-?free|clean)\b/, /\b(?:bugs?|wrong|incorrect|false|broken|broke|lie[sd]?|mistakes?|typos?|vulnerab\w*|leak(?:ed|s)?)\b/],
  [/\b(?:pass(?:ed|es)?|works?|worked|green|ship(?:ped)?|approved?|tested)\b/, /\b(?:fail(?:ed|s)?|broke|broken|crash(?:ed|es)?|red|rejected|rolled back|down)\b/],
  [/\b(?:sav(?:e|ed|es|ing)|cheap(?:er|est)?|budget(?:ed)?|frugal|deal|discount|free|refund)\b/, /\b(?:cost|costs|paid|spent|lost|bill|fees?|overdraft|interest|more)\b|[$€£¥]\s?\d/],
  [/\b(?:win|won|beat|carry|carried|clutch|rank(?:ed)?|speedrun|pb)\b/, /\b(?:lost|lose|last|died|dead|threw|soft-?locked|kicked|banned|reset)\b/],
  [/\b(?:perfect|crispy|golden|fluffy|healthy|rise|rose|tender|moist|impress)\w*\b/, /\b(?:burnt|burned|raw|flat|collapsed|soggy|dry|smoke alarm|inedible|frozen pizza|takeout)\b/],
  [/\b(?:fast(?:er)?|quick(?:er)?|speed|shortcut|automate[ds]?)\b/, /\b(?:slow(?:er)?|longer|all night|all weekend|by hand|twice as long)\b/],
  [/\b(?:help(?:ed|s)?|support(?:ed)?|calm(?:er)?|relax\w*)\b/, /\b(?:hurt|ruin(?:ed)?|worse|panic\w*|screamed)\b/],
];
const PRAISE_FOR_WRONG = /\b(?:lovely|beautiful|perfect|flawless|great|elegant|gorgeous|brilliant|confident|detailed|thorough|polished|airtight|convincing|stunning|clean|glowing)\b[^.!?]{0,30}?\b(?:for|of|to)\s+(?:a|an|the)\s+(?:bug|wrong\b|mistake|typo|broken|fake)/;
function punchline(sentences) {
  if (!sentences || sentences.length !== 2) return '';
  const [a, b] = sentences.map((x) => lower(x));
  const words = (b.match(/[a-z0-9$%'-]+/g) || []).length;
  if (words < 2 || words > 10 || (a.match(/[a-z0-9$%'-]+/g) || []).length < 4) return '';
  const turn = PRAISE_FOR_WRONG.test(b) || PUNCH_PAIRS.some(([goal, opp]) => goal.test(a) && [...b.matchAll(new RegExp(opp.source, 'g'))].some((m) => !a.includes(m[0].trim())));
  return turn ? sentences[1].trim() : '';
}
// One entry per move, in the order the classifier tries them. An id may appear twice
// (a strong opening form first, a looser form later). "weak" entries never decide on a first clause alone.
const TYPE_RX = [
  ['contrarian', hit(/\b(unpopular opinion|hot take|[\w.'-]+ (?:was|were) (?:right|wrong)\b(?! (?:to|that|when|there|here|now)\b)|i was wrong about|(is|are|was) (wildly |massively |totally |so )?(overrated|underrated)|is dead\b|(?<!\b(?:nothing|not|no one|nobody|never) )(?<!\bnothing here )(?:are|is) wrong|is a myth|\bmyths?\b|stop (saying|telling)|nobody needs|you don'?t need|(everyone|everybody) (says|thinks|tells you)|they (say|tell you)|in defense of|(think|believe|say|do|did) the opposite|conventional wisdom|considered harmful|(is|are) (just |perfectly |totally |actually )?fine\b|(doesn'?t|don'?t|does not|do not) (really |actually )?matter\b|(everyone|everybody|most people|the internet) (is|are) wrong|(isn'?t|is not|aren'?t|are not|was never) the (problem|point|answer|issue|bottleneck)|not the problem|(is|are) not (a|an|just|only|about|your)\b|(isn'?t|aren'?t) (a|an|just|only|about|your)\b)|其实|没必要|智商税|你?根本不(?:需要|用)|根本没用|你不需要|别再信|问题不在|被(?:严重|大大|过度|普遍)?(?:高估|低估)|别信|暴论|说句得罪人的|(?:大家|人人|全网|所有人)都(?:说|在说|觉得|以为)|都说.{1,14}(?:其实|但|可是|我偏)|我偏不|偏不|反而/)],
  ['contrarian', reversalHit],
  ['warning', hit(/^\s*["'(]?(stop|don'?t|do not|never|warning|avoid|beware|careful|watch out|psa\b|heads up)\b|\b(red flags?|the hard way|before it'?s too late|do this before|(is|are) (quietly|slowly|silently|secretly) \w+ing|(is|are|it'?s) (costing|killing|ruining|destroying|draining|wrecking|hurting) (you|your)|is a scam|are scams?)|千万别|别再|避雷|避坑|警告|不要|小心|慎入|踩雷|踩坑|踩过的坑|别买|别踩|别去|劝退/)],
  ['how_to', hit(/^\s*["'(]?(how to|how (?:i|we|you|my|our)\b|the (?:[\w'-]+ ){0,3}?(guide|way to|process|method|system|checklist|workflow|routine|playbook|blueprint|framework)\b|a (?:[\w'-]+ ){0,2}?guide|step[- ]by[- ]step)|\b(explained (like|in|for|with|simply|using)|a guide to|step[- ]by[- ]step|tutorial|walkthrough)\b|教程|怎么|如何|手把手|攻略|保姆级|教你|指南/)],
  ['number_list', (t) => leadingCount(t) || (ZH_COUNT.exec(t) || ZH_POINTER.exec(t) || [null])[0]],
  ['callout', hit(new RegExp(`^\\s*["'(]?(if you\\b|if\\b[^,.;:?!—–]{0,50}?\\b(?:you|your|you're|you've)\\b|for (anyone|people|everyone|those|every|new)\\b|to (every|all|the|my|anyone)\\b|attention\\b|dear\\b|hey\\b|calling all|pov\\b|only [\\w\\s-]{2,30}? (understand|know|get|remember)s?\\b|[\\w\\s'-]{0,30}?\\b(${GROUPS})\\s*[:,—–])|如果你|致所有|致每|打工人|学生党|新手|小白|姐妹们?|宝子们?|家人们|集美|[\\u4e00-\\u9fff]{1,3}党(?=[一必看注都们])|一定要看|看过来|必看|^\\s*(?:油皮|干皮|混油|混干|敏感肌|痘肌|黄皮|通勤|上班族|租房党|宝妈|考研|秋招|社恐|i人|e人|小个子|梨形|微胖|素人|零基础|懒人)[^，。！？,.!?]{0,10}?(?:别|先|快|一定|记得|注意|试试|请|要(?!不))`))],
  ['question', questionHit],
  // a why/what/how statement promises the answer without asking: how → how-to, why/what → curiosity
  // "How a single tweet transformed…" explains; it does not teach: an explainer is a curiosity move
  ['curiosity', hit(/^\s*["'(]?how\b(?! (?:to|i|we|you|my|our|do|does|did|is|are|was|were|can|could|should|would|will|much|many|come)\b)[^.?!]{6,}/)],
  ['curiosity', hit(/^\s*["'(]?(?:why|what)\b(?! if\b)[^.?!]{6,}/)],
  ['bold_claim', hit(/^\s*["'(]?(this is the (best|worst|only|last|fastest|easiest|cheapest)|the (only|best|worst|biggest|fastest|easiest|cheapest)\b|i will die on this hill|give me \d+)|没有之一|天花板|封神|绝了|(?:我)?(?:用过|见过|吃过|买过|试过|看过|去过)[^，。]{0,4}最|最(?:好|强|值|香|稳|狠|绝|便宜|好用|划算|实用)[^，。]{0,3}的|全网最|史上最/)],
  ['result_first', (t) => RESULT_HIT(t) || measuredFromTo(t) || countedResult(t)],
  ['curiosity', hit(CURIOSITY_RX), 'weak'],
  ['story', storyHit, 'weak'],
  ['bold_claim', hit(/\b(best|worst|only|greatest|most|every|always|never|ultimate|everything|nothing|no one|nobody|everyone|will die on this hill|just retired|guaranteed?)\b|最|唯一|天花板|没有之一|封神|绝了|平替/), 'weak'],
];
// Looser evidence that a move is being made somewhere in the line (used by hookTypeMatches only).
const LOOSE_RX = {
  contrarian: hit(/别再|不要再|不是.{1,12}而是|根本不|\b(actually|instead of|is a lie|are lying|wrong about|the opposite|stop (doing|using|buying|trying|chasing|optimi[sz]ing|worrying|counting|tracking|writing|posting)|(is|are|was) dead|(is|are) not (a|an|the|just|your|about|what|as)\b|isn'?t (a|an|the|just|your|about|what|as|worth|necessary|required)\b|(is|are) (good|okay|ok|enough)( enough)?\b|you (probably |really )?(don'?t|do not) (need|have to)|no,? you (don'?t|do not))\b|不是.{1,12}而是|根本不/),
  number_list: hit(/\b\d[\d,.]*\s+(?:[\p{L}'-]+\s+){0,2}?[\p{L}'-]{3,}s\b|\d+\s?[个种条件样款招本部句类张]/u),
  callout: hit(new RegExp(`\\bthis is for you\\b|\\bfor (anyone|people|everyone|those) who\\b|\\bif you('re| are| have|'ve| can)?\\b|\\b(${GROUPS})\\s*[:,]|你们|各位`)),
  question: hit(/[?？]/),
  // "if you <do / have X>, <bad consequence>" is a warning as well as a callout
  warning: hit(/\b(never|don'?t|stop) \w+|\bquietly (cost|kill|ruin)|\bif you\b[^,.;:?!]{2,60}[,—–:]\s*[^.?!]{0,60}?\b(?:cost(?:s|ing)? you|costs? (?:you|your)|(?:will |could |might )?(?:lose|losing|pay|paying|get fined|be fined|fined|banned|get banned|miss(?:ing)?|ruin(?:s|ing)?|hurt(?:s|ing)?|wreck(?:s|ing)?|kill(?:s|ing)?|drain(?:s|ing)?))\b/),
  how_to: hit(/\bhow (to|i|we)\b|\bthe exact\b/),
  // the defended form: a flat verdict carrying its own number or named case ("a $12 cable outlasted my $40 one")
  bold_claim: (t) => { const m = /\b(?:beats?|outlast(?:s|ed)?|outperform(?:s|ed)?|outsold|outlived|survived|(?:is|are|was|were) (?:better|worse|faster|slower|cheaper|stronger|safer) than|is all you need|is the reason)\b/.exec(t); return m && (/\d/.test(t) || /\b(?:than|my|your)\b/.test(t)) ? m[0] : null; },
  result_first: hit(/\b(in|after) (a|one|two|three|four|five|six|seven|eight|nine|ten) (days?|weeks?|months?|years?)\b/),
};

function openingParts(text) {
  const raw = String(text || '').trim();
  const sentence = splitSentences(raw.split('\n')[0] || '')[0] || raw;
  const m = /^[\s\S]*?(?:[;；：—–|｜]|:(?=\s|$)|,(?=\s|[㐀-鿿])|，|\s-\s|$)/.exec(sentence);
  return { clause: m ? m[0] : sentence, sentence, raw };
}
// Returns { type, evidence }. The opening decides: first clause, then first sentence, then the whole line —
// so appending a clause never re-files a hook whose opening already made its move.
function classify(text) {
  const { clause, sentence, raw } = openingParts(text);
  if (!raw) return { type: 'plain', evidence: '' };
  const c = norm(clause), s1 = norm(sentence), all = norm(raw);
  const scan = (t, skipWeak) => { for (const [id, test, lvl] of TYPE_RX) { if (skipWeak && lvl) continue; const ev = test(t); if (ev) return { type: id, evidence: own(raw, ev) }; } return null; };
  // a reversal ("不是…而是…", "X, not Y") is a sentence-level move: it outranks whatever the first clause did
  const rev = reversalHit(s1);
  if (rev && c.trim() !== s1.trim() && !scan(c, true)?.type?.match(/^(?:contrarian|warning|question)$/)) return { type: 'contrarian', evidence: own(raw, rev) };
  return (c.trim() !== s1.trim() && scan(c, true)) || scan(s1, false) || (s1.trim() !== all.trim() && scan(all, false)) || { type: 'plain', evidence: '' };
}
export function classifyHook(text) { return classify(text).type; }
function typeEvidence(text, type) {
  if (type === 'plain') return classify(text).type === 'plain' ? 'plain' : null;
  const t = norm(text);
  for (const [id, test] of TYPE_RX) if (id === type) { const ev = test(t); if (ev) return own(text, ev); }
  const ev = LOOSE_RX[type] ? LOOSE_RX[type](t) : null;
  if (ev) return own(text, ev);
  // the scorer's own curiosity signals: a held-back referent or a promised payoff is a curiosity move wherever it sits
  if (type === 'curiosity') {
    const ts = textStats(text);
    const f = hookFeatures(ts, {}, 'feed');
    const sig = curiositySignals(f, ts, classify(text).type, 'feed').sig.find((x) => (x.id === 'referent' || x.id === 'payoff') && x.ev);
    if (sig) return own(text, sig.ev);
  }
  return null;
}
// Does this text use the named move at all (regardless of which type it would be filed under)?
export function hookTypeMatches(text, type) { return !!typeEvidence(text, type); }

// What the lab looks for, in plain words — shown wherever a hook type is requested.
export const HOOK_TYPE_GUIDE = {
  curiosity: { how: 'Set it up, then point at one specific thing you are holding back: “here\'s what the spreadsheet didn\'t show”, “here\'s the one pattern the logs made obvious”, “the fix was one config flag”, “one line almost nobody reads”. Stock closers that fit any line (“the reason is embarrassing”, “here\'s why”) earn little.', example: 'I tracked every dollar for a year. Here\'s what the spreadsheet didn\'t show.' },
  bold_claim: { how: 'Make a flat claim you would defend with one number or one named case, and put that defence in the line: “X beat Y in 9 of 10 blind tests”, “the only rule that survived my worst month”.', example: 'The only budgeting rule that survived my $900 car-repair month: pay rent first.' },
  story: { how: 'Start inside a moment, first person, past tense: “I quit…”, “We lost…”, “Last week I…”.', example: 'I deleted the app at 2 a.m. and slept for the first time in a week.' },
  number_list: { how: 'Lead with a count and the thing counted: “5 mistakes…”, “3 tools…”, “200 cold emails. 4 replies.”', example: '5 mistakes I made in my first year of freelancing.' },
  how_to: { how: 'Start with “How to…” or “How I…”, or promise a guide, a process or a step-by-step.', example: 'How I plan a week of meals in 12 minutes.' },
  contrarian: { how: 'Reverse a common belief: “X is fine / is dead / is a myth / doesn\'t matter”, “you don\'t need X”, “X is not the problem, Y is”, “everyone is wrong about X” — or flag it outright (“unpopular opinion”, “hot take”, “X is overrated”).', example: 'Hot take: the 5 a.m. morning routine is overrated.' },
  question: { how: 'Ask it — end on a question mark, or open with why / what / is / can / should.', example: 'Why does every productivity system collapse in week three?' },
  result_first: { how: 'Open with the outcome in numbers: $, %, 10x, “from A to B”, “in 30 days”.', example: 'From 0 to 1,000 subscribers in 30 days — with one format.' },
  callout: { how: 'Name who it\'s for: “If you…”, “For anyone who…”, “New runners: …”, “POV: you…”.', example: 'If you freeze every time you open a blank doc, this is for you.' },
  warning: { how: 'Put up a stop sign: Stop / Don\'t / Never / Avoid, “red flags”, or “X is quietly costing you…”.', example: 'Stop proofing dough overnight. It is quietly flattening every loaf.' },
  plain: { how: 'Say the thing plainly: a clear subject and one concrete detail, no trick. Right for search titles and honest headlines.', example: 'Sourdough starter feeding schedule: day 1 to day 7, with photos' },
};

// ───────────────────────── hook scoring ─────────────────────────
const DEFAULT_HOOK_SPEC = { hookIdeal: [28, 110], hookMax: 180 };
// Length limits in the unit the writer sees. For CJK text the platform's character budget is halved
// and measured in real characters (字) — the same number a character counter shows.
export function hookLimits(platform, kind, textOrLang) {
  const spec = specFor(platform, kind) || DEFAULT_HOOK_SPEC;
  const [lo, hi] = spec.hookIdeal || DEFAULT_HOOK_SPEC.hookIdeal;
  const max = spec.hookMax || DEFAULT_HOOK_SPEC.hookMax;
  const zh = textOrLang === 'zh' || (!!textOrLang && textOrLang !== 'en' && textStats(textOrLang).isCJK);
  const k = CJK_RULES.charsPerZi;
  return zh ? { ideal: [ceil(lo / k), floor(hi / k)], max: floor(max / k), unit: '字' } : { ideal: [lo, hi], max, unit: 'chars' };
}
// 'headline' = article headline, 'title' = a title people search or browse for, 'feed' = a line in a feed.
function surfaceOf(platform, kind) {
  if (kind === 'article') return 'headline';
  if (platform === 'rednote') return 'title';
  if (kind === 'video' && (platform === 'youtube' || platform === 'bilibili')) return 'title';
  return 'feed';
}

function fitScore(n, ideal, max) {
  const [lo, hi] = ideal;
  if (n === 0) return 0;
  if (n >= lo && n <= hi) return 100;
  if (n < lo) return clamp(round(35 + 65 * (n / lo)));
  if (n <= max) return clamp(round(100 - 45 * ((n - hi) / Math.max(1, max - hi))));
  return clamp(round(40 - 40 * Math.min(1, (n - max) / max)), 5);
}

const MONEY_RX = /[$€£¥]\s?\d[\d,.]*\s?(?:k|m|b|bn|million|billion)?\b|\d[\d,.]*\s?(?:dollars|bucks|usd|euros?|pounds|grand)\b|\d[\d,.]*\s?(?:块钱|块|元|万元|万|rmb)|(?:一千|一万|几百|几千|上千|上万)块?|\b(?:thousands|millions|hundreds)\b/gi;
const TIME_RX = /\d[\d,.]*\s?-?(?:seconds?|secs?|minutes?|mins?|hours?|hrs?|days?|weeks?|months?|years?|yrs?)\b|\b(?:a|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fourteen|thirty|sixty|ninety)[- ](?:seconds?|minutes?|hours?|days?|weeks?|months?|years?)\b|\d+\s?(?:天|年|个月|小时|分钟|秒|周|个星期)|[一二三四五六七八九十两半]+(?:天|年|个月|个小时|小时|分钟|周)/gi;
const DEG_RX = /\d[\d,.]*\s?°\s?[CF]?|\d[\d,.]*\s?degrees?\b/gi;
const PCT_RX = /\d[\d,.]*\s?(?:%|percent\b|per cent\b|pct\b)|\b\d+(?:\.\d+)?x\b|\d+倍|\d[\d,.]*\s?(?:斤|kg|lbs?|公斤|岁|subscribers|followers|users|customers|views|downloads|粉)/gi;
const COUNTED_RX = /\b\d[\d,.]*-(?=[a-z])(?!(?:seconds?|secs?|minutes?|mins?|hours?|hrs?|days?|weeks?|months?|years?|yrs?)\b)[\p{L}]{3,}\b|\b\d[\d,.]*\s+(?:[\p{L}'-]+\s+){0,2}?[\p{L}'-]{3,}s\b|\d+\s?[个种条件样款招本部家张句类次篇套瓶支双只步项处遍层片颗位]/giu;
const MOMENT_RX = /\b\d{1,2}(?::\d\d)?\s?(?:a\.?m\.?|p\.?m\.?)|\b(?:19|20)\d\d\b|\b(?:mon|tues|wednes|thurs|fri|satur|sun)day\b|\b(?:january|february|march|april|june|july|august|september|october|november|december)\b|\blast (?:week|night|year|month|summer|winter)\b|\byesterday\b|\b\w+ (?:years?|months?|weeks?|days?) ago\b|凌晨(?:\d+点)?|早上\d+点|晚上\d+点|下午\d+点|去年|上周[一二三四五六日天]?|这周[一二三四五六日天]|周[一二三四五六日天](?:早上|晚上|下午)?|昨晚|昨天|今早|前天|开会前|下班后|出门前|睡前|饭后|\blast (?:mon|tues|wednes|thurs|fri|satur|sun)day\b|\b(?:this|that) morning\b|\b(?:before|after|during) (?:a|the|my) (?:meeting|interview|shift|call|flight|date|exam|presentation)\b|[一二三四五六七八九十两\d]+年前|早高峰|晚高峰/gi;
const LOSS_RX = /\b(lost|lose|losing|loses|cost|costs|costing|paid|paying|wasted?|wasting|owed?|fees?|fined|broke|broken|ruin(?:ed|s|ing)?|kill(?:ed|s|ing)?|fail(?:ed|s|ing|ure)?|fired|quit|deleted|destroy(?:ed|s|ing)?|burn(?:ed|t|ing)?|crash(?:ed|es|ing)?|banned|rejected|scam(?:med|s)?|traps?|rip-?offs?|stolen?|debt|bankrupt|died|dies|dying|dead|collapse[ds]?|hurt(?:s|ing)?|damag(?:e|ed|es|ing)|drain(?:ed|s|ing)?|wreck(?:ed|s|ing)?|stuck|missed|mistakes?|wrong|flat|freeze|froze|hide|red flags?)\b|亏|踩雷|踩坑|踩过的坑|避雷|翻车|白花|浪费|毁了|烂脸|闷痘|卡粉|脱妆|智商税|被坑|交学费|劝退|别再|千万别|冤枉钱|不好看|崩了/gi;
// A loss word only counts when it is not negated: "nothing is wrong", "no fee", "didn't fail" carry no stakes.
// Imperatives ("don't waste", "never buy") are warnings, so "don't" / clause-initial "never" do not negate.
const NEG_BEFORE = /(?:\b(?:no|nothing|without|zero|isn't|aren't|wasn't|weren't|doesn't|didn't|won't|(?<!\bdo )not|(?:i|you|it|we|they|that|this|there) never)\b(?:\s+(?:is|was|are|were|be|been|a|an|the|any|really|actually|ever|going|to|have|has|had|get|gets|got|more|longer))*\s*)$/i;
const ZH_NEG_BEFORE = /(?:不会|不再|不用|没有|不|没|零|无|防|告别)$/;
// A loss is a stake when it happens to something that is the writer's or the reader's: "my prompts break",
// "your build fails", "the save file died", "it leaked my keys". Any tense; negated forms ("my build never breaks") do not count.
const LOSS_VERB = 'break|breaks|breaking|broke|broken|fail|fails|failing|failed|crash|crashes|crashing|crashed|die|dies|dying|died|leak|leaks|leaking|leaked|lose|loses|losing|lost|corrupt(?:s|ed|ing)?|wipe[sd]?|wiping';
const OWNED_LOSS_RX = new RegExp(`\\b(?:my|your|our|their|his|her|the)\\s+(?:[\\w'-]+\\s+){0,2}?(?:${LOSS_VERB})\\b|\\b(?:${LOSS_VERB})\\s+(?:all\\s+)?(?:my|your|our|their|the)\\s+[\\w'-]+`, 'g');
const OWNED_NEG_RX = /\b(?:not|never|no|don'?t|doesn'?t|didn'?t|won'?t|can'?t|cannot|isn'?t|wasn'?t|aren'?t|stopped|without)\b/;
function lossFound(t) {
  const hits = [], spans = [];
  for (const m of String(t).matchAll(OWNED_LOSS_RX)) {
    const phrase = m[0].trim();
    const before = t.slice(Math.max(0, m.index - 24), m.index);
    spans.push([m.index, m.index + m[0].length]);
    hits.push({ at: m.index, w: phrase, neg: OWNED_NEG_RX.test(phrase) || NEG_BEFORE.test(before) });
  }
  for (const m of t.matchAll(LOSS_RX)) {
    if (spans.some(([a, b]) => m.index >= a && m.index < b)) continue; // already read as part of an owned loss
    const before = t.slice(Math.max(0, m.index - 32), m.index);
    hits.push({ at: m.index, w: m[0], neg: NEG_BEFORE.test(before) || (CJK_RE.test(m[0]) && !/^(?:别再|千万别)/.test(m[0]) && ZH_NEG_BEFORE.test(before)) });
  }
  hits.sort((a, b) => a.at - b.at);
  return { loss: uniqLower(hits.filter((h) => !h.neg).map((h) => h.w)), negated: uniqLower(hits.filter((h) => h.neg).map((h) => h.w)) };
}
// One monotone curve, applied before grading and tip selection: an S has to be chased, and the tips always match the final grade.
const CHANGE_RX = /\bfrom\b[^.?!]*?(?:\d|\bzero\b)[^.?!]*?\bto\b[^.?!]*?\d|→|->|\b(?:went|jumped|rose|dropped|fell|grew|doubled|tripled|halved)\b|从.+到|涨到|降到|翻倍/;
// a person in the writer's life, and what happened to them or because of them: "my dad asked", "my roommate called 911"
const KIN_RX = /\b(?:my|our|his|her|their)\s+(?:(?:little|big|older|younger|best|ex|step|new|old)[- ]?)?(?:dad|mom|mum|father|mother|parents|roommates?|boss|kids?|son|daughter|wife|husband|girlfriend|boyfriend|partner|grandma|grandpa|grandmother|grandfather|nan|sister|brother|friends?|landlord|neighbou?rs?|teacher|coach|manager|therapist|doctor|uncle|aunt|cousin|baby|dog|cat|coworkers?|colleagues?|mentor|ex|family|students?|clients?)\b/;
const ZH_KIN_RX = /我(?:爸|妈|爷爷|奶奶|姥姥|姥爷|外婆|外公|老公|老婆|男朋友|女朋友|男友|女友|室友|老板|闺蜜|同事|儿子|女儿|哥|姐|弟|妹|家猫|家狗)|室友|闺蜜/;
const KIN_ACT_RX = /^\s+(?:[\w'-]+\s+){0,2}?(?:asks?|asked|calls?|called|cries|cried|says|said|thinks|thought|wants?|wanted|refuses?|refused|still|never|finally|actually|told|texted|found|caught|walked|laughed|screamed|stopped|quit|left|paid|lost|made|got|was|is|did|does|has|had|[a-z]{3,}ed)\b/;
// what the moment caused: a concrete consequence clause carries its own stakes
const CONSEQ_CLAUSE_RX = /\bso (?:loud(?:ly)?|hard|bad(?:ly)?|much|fast|long|angry|loud)\b[^.?!]{3,60}?\b(?:called|came|left|quit|cried|got|broke|threw|walked|kicked|banned|asked|stopped|moved|unfollowed|blocked|knocked|complained)\b[^.?!]{0,20}|\b(?:and|then) (?:got|was|were) (?:banned|fired|kicked out|blocked|arrested|dumped|sued|evicted|caught|escorted out|suspended|declined)\b|\buntil (?:security|the police|the cops|cops|my \w+|someone|the manager|the neighbou?rs?)\s+\w+|\bcalled (?:911|the police|the cops|security|an ambulance)\b|\bgot (?:banned|fired|kicked out|dumped|evicted|arrested|sued|suspended|declined)\b|结果被|直接被|被.{0,4}(?:封号|开除|拉黑|赶出来|骂哭)|报了警|叫了保安/;
// "the fix was one rule" pays off a problem; after a line with no problem in it, it is a stock closer bolted on
const LOOSE_CLOSER_RX = /(?:^|[.!?;—–]\s*)((?:the|my|one|a|that) (?:fix|trick|secret|answer|solution|key|cure|hack)(?: (?:was|is)|:)[^.!?]*)[.!?]?\s*$/;
const PROBLEM_RX = /\b(?:not|never|no|nothing|why|problem|issue|mistake|bug|broke|broken|fail\w*|wrong|stuck|lag\w*|crash\w*|slow|hate[ds]?|lost|losing|lose|waste\w*|struggl\w*|bad|worse|worst|hard|pain|ruin\w*|miss\w*|cost\w*|debt|broke|tired|burn(?:ed|t)? out|keep|kept)\b|n't\b/;
const RARE_RX = /\b(?:the only|the first|the last|never|finally|ever|still|actually|for the first time)\b|唯一|第一次|终于|从来没|居然/;
const HOOK_CURVE = [[0, 0], [40, 36], [60, 55], [75, 68], [86, 80], [94, 91], [100, 100]];
function curveHook(x) {
  for (let i = 1; i < HOOK_CURVE.length; i++) {
    const [x0, y0] = HOOK_CURVE[i - 1]; const [x1, y1] = HOOK_CURVE[i];
    if (x <= x1) return round(y0 + ((x - x0) * (y1 - y0)) / (x1 - x0));
  }
  return 100;
}
const GAIN_RX = /\b(saved?|saves|saving|earn(?:ed|s|ing)?|won(?!'t)|wins?|grew|gain(?:ed|s)?|doubled|tripled|free|paid off|made (?=[$€£\d])|hired|promoted|fixed|fix|fixes|solved|survived?|survives|beats?|retired|replaces?|sold out|profit|landed|finished|shipped|alive|better|cleaner?|faster|cheaper|easier)\b|少了(?:一半|一大半|\d)?|没了|消了|淡了|变好|改善|不脱妆|不卡粉|不斑驳|不搓泥|省了?|赚了?|瘦了|涨粉|回购|空瓶|本命|闭眼入|免费|平价|白菜价|划算|不脱妆|持妆|带妆|上岸|搞定|学会|幸福感/gi;
const EMO_RX = /\b(regret(?:s|ted)?|embarrass(?:ing|ed|ment)?|afraid|scared|terrif(?:ied|ying)|fear|hate[ds]?|love[ds]?|obsessed|finally|cried|crying|angry|furious|ashamed|shame|guilty?|panic(?:ked)?|nightmare|disaster|brutal|painful|pain|insane|wild|out of control|unhinged|ridiculous|absurd|devastat(?:ed|ing)|miserable|exhaust(?:ed|ing)|overwhelm(?:ed|ing)|awkward|humiliat(?:ed|ing)|stunned|dread(?:s|ed)?|want to hide|hard way|quietly|secretly|forever|die on this hill)\b|wanted to (?:quit|cry|hide|disappear|scream)|almost (?:quit|cried)|nearly (?:quit|cried)|died inside|mortified|想辞职|想哭|想逃|想死|社死|当场|心态崩了?|裂开|丢人|丢脸|后悔|崩溃|哭了?|救命|绝了|封神|终于|真香|离谱|太香|爱了|焦虑|害怕|尴尬|破防|上头|惊艳|血亏|必看|千万|一定要看/gi;
// concrete things a camera could see: body, place and object nouns that put the reader in a scene
const SCENE_RX = /\b(?:sticky note|bank statement|funeral|wedding|hospital|airport|gym|register|fridge|dinner table|group chat|voicemail|living room|bedroom|basement|garage|cinema|theat(?:er|re)|stadium|arena|controller|headset|trailer|livestream|chat|mirror|kitchen|bathroom|elevator|subway|train|platform|office|desk|inbox|screen|phone|laptop|car|bed|couch|floor|door|sink|hallway|parking lot|checkout|waiting room|classroom|stage|microphone|forehead|hands|face|nose|jaw|collar|sleeve|coffee|receipt|whiteboard|slack|zoom)\b|镜子|鼻翼|额头|下巴|脸颊|T区|眼下|嘴角|口罩|地铁|电梯|工位|会议室|办公室|洗手间|厕所|宿舍|厨房|卧室|食堂|教室|出租屋|手机屏?|屏幕|粉渣|粉底|衣领|袖口|同事|老板|领导|面试官/gi;
const ABS_RX = /\b(best|worst|only|never|always|every|nobody|no one|everyone|nothing|everything|impossible|guaranteed?|ultimate|fastest|easiest|cheapest|most)\b|最|唯一|没有之一|天花板|全网/i;
const URGENT_RX = /\b(stop|don't|do not|never|before|until|warning|avoid|too late|ends|resets|expires?|psa)\b|别再|千万别|避雷|警告|小心|趁早/i;
const STANCE_RX = /\b(unpopular opinion|hot take|overrated|underrated|myth|in defense of|the opposite|die on this hill|everyone says|is dead|(?<!\b(?:nothing|not|no one|nobody|never) )(?:is|are) wrong)\b|其实|智商税|被高估|没必要/i;
const ZH_PERSONA = /油皮|干皮|混油|混干|敏感肌|学生党|打工人|通勤|上班族|新手|小白|宝妈|租房党|考研|秋招|社恐|i人|e人|小个子|梨形|微胖|黄皮|素人|零基础|懒人|[一-鿿]{1,3}党/g;
const GROUP_RX = new RegExp(`\\b(?:${GROUPS})\\b`, 'g');
const ZH_FUNC = new Set('的了是我你他她它们在有和就不也都这那很吗呢吧啊着过给把被让对从到为以而与及或但如果因所一个什么怎没还可自己大家今天分享真太好用最会能要想去来说看做些多少里上下中后前时候样子东西'.split(''));
// Stock closers and openers: lines that could be stuck on any hook. Each has an id so the engine can count
// how often a player leans on it (ctx.worn). They earn a modest curiosity credit at most.
const STOCK_PHRASES = [
  ['nobody_tells', /here'?s what (?:nobody|no one) (?:tells|told|will tell) you|\bwhat (?:nobody|no one) (?:tells|told) you|没人告诉你/],
  ['not_what_you_think', /(?:the )?(?:reason|answer|truth|result) (?:isn'?t|is not|wasn'?t|won'?t be) what you(?:'d| would)? (?:think|expect)|(?:it'?s|it is) not what you (?:think|expect)|不是你想的那样/],
  ['reason_embarrassing', /\bthe (?:real )?reason (?:is|was) (?:a (?:bit|little) |kind of |so |pretty |honestly )?(?:embarrassing|stupid|dumb|hilarious|wild|insane|surprising|simple)\b|原因(?:很|太|有点|超|真的很)?(?:尴尬|离谱|简单)|原因竟然是/],
  ['heres_why', /\bhere'?s why\b(?=[\s.!?…:]*$)/],
  ['wont_believe', /you won'?t believe|你绝对想不到|你绝对不会相信|你不会相信/],
  ['nobody_talks', /(?:nobody|no one) (?:is )?talk(?:s|ing) about (?:this|it)|没人讨论/],
  ['changed_everything', /\b(?:and )?(?:it|that) changed everything\b/],
  ['changes_everything', /\bthis changes everything\b/],
  ['watch_to_end', /看完你就懂了|看到最后|\bwait (?:for it|till the end|until the end)\b|\bwatch (?:till|until|to) the end\b/],
  ['what_happened_next', /\bwhat happened next\b/],
  ['will_shock_you', /\bwill (?:shock|surprise) you\b|震惊/],
  ['truth_about', /\bthe truth about\b/],
  ['twist_ending', /结局亮了|后面有惊喜|不看后悔/],
];
const STOCK_ZH = { nobody_tells: '没人告诉你', not_what_you_think: '不是你想的那样', reason_embarrassing: '原因很尴尬', heres_why: "here's why", wont_believe: '你绝对想不到', nobody_talks: '没人讨论', changed_everything: 'it changed everything', changes_everything: 'this changes everything', watch_to_end: '看完你就懂了', what_happened_next: 'what happened next', will_shock_you: '震惊', truth_about: 'the truth about', twist_ending: '结局亮了' };
function stockHits(text) {
  let work = typeof text === 'string' && text.startsWith(' ') ? text : norm(text);
  const out = [];
  for (const [id, rx] of STOCK_PHRASES) {
    const m = rx.exec(work);
    if (!m) continue;
    out.push({ id, phrase: m[0], index: m.index, after: work.slice(m.index + m[0].length) });
    work = work.replace(m[0], ' ~ ');
  }
  return { hits: out, work };
}
// The stock-phrase ids in a line, in the order they are checked (the same ids scoreHook returns as `stock`).
export function stockPhrases(text) { return stockHits(norm(String(text || '').replace(/[’‘]/g, "'"))).hits.map((h) => h.id); }
const STRONG_REF = 'reasons?|cause|culprit|fix|trick|catch|answer|difference|lesson|secret|mistake|problem|twist|explanation|kicker|flaw|bug|pattern|rule';
const GEN_REF = 'line|part|step|thing|number|setting|change|habit|detail|question|clause|ingredient|tool|word|sentence|move|decision|test|feature|function|page|slide|shot|email|receipt|date|file|command|flag|field|box|button|chart|metric|variable|assumption|shortcut|method|signal|sign|skill|format|tweak|swap|upgrade|purchase|prompt|template|formula|exercise|idea|principle|' + STRONG_REF;
const REF_RX = new RegExp(`\\bthe (?:boring|weird|dumb|tiny|obvious|cheap|default|hidden|ugly|simple|silly|unsexy|laziest|cheapest|smallest|one|single|forgotten|skipped) (?:[\\w'-]+\\s+)?(?:${GEN_REF}|check|checks|flag|habit)\\b|\\b(?:the|that|this|my|one|a single|its)\\s+(?:[\\w'-]+\\s+){0,2}?(?:${STRONG_REF})\\b|\\b(?:one|a single|just one|only one)\\s+(?:[\\w'-]+\\s+){0,2}?(?:${GEN_REF})\\b|(?:\\bnumber|\\bno\\.|#)\\s?\\d+\\b|\\b(?:one|a single|just one)\\s+(?:[\\w'-]+\\s+){0,2}?[\\w'-]+\\s+(?:ruined|broke|killed|cost|saved|changed|wrecked|carried|ended|still haunts?|haunts?)\\b|\\b(?:death|level|round|day|attempt|try|take|episode|chapter|boss|mission|scene|clip|item|pick|rule|tip|step|mistake) #\\s?\\d+\\b|\\bthe \\d+\\b(?=\\s+(?:had|that|who|which|were|did|got|survived|left|i)\\b|\\s*[.?!)]|\\s*$)|\\bthe (?:interesting|weird|hard|worst|best|funny|scary|boring|embarrassing) part\\b|\\bthe rest\\b(?=\\s*[.?!:]|\\s*$)|\\bit'?s the one\\b|\\bthe one (?:that|thing|change|setting|i)\\b|\\bthe [$€£]?\\d+ one\\b|\\bthe\\b[^.?!]{3,40}?\\bthat (?:changed|got|cost|saved|made|killed|fixed|ruined|ended|started|broke)\\b|有件事|一件事|这件事|一个(?:细节|原因|问题|习惯|动作|方法|办法|小技巧|秘诀|真相|错误|坑|步骤)|原因|秘诀|关键|答案|第\\s?[\\d一二三四五六七八九十]+\\s?[个样条款种招步点]|最后一[个样条款种招步]|(?:被我?)?省掉的(?:那)?一?[步样个招]|全靠[^，。！？]{1,12}|(?:那|这)一(?:步|招|样|款|瓶)(?=[，。！？…]|$)|\\bexcept (?:for )?(?:one|a single|just one|the one|two)\\b|\\ball but (?:one|two)\\b|\\bwith (?:one|a single) exception\\b`, 'g');
const PAYOFF_RX = /\b(?:here'?s|here is|here are)\s+(?:exactly |precisely )?(?:what|why|how|the|my|every|all|everything)\b[^.?!]{0,60}|\b(?:this is|that'?s)\s+(?:exactly )?(?:what|why|how)\b[^.?!]{0,60}|\b(?:let me show you|i'll show you|watch me|see for yourself|the breakdown|the receipts|the full list|the whole story|step by step)\b|看完.{0,10}就懂|一篇讲清|讲清楚|全过程|全记录|实测|亲测|测评|对比图?|附.{0,6}(?:清单|模板|链接|表格)|复盘|揭秘|内幕|合集/;
const UNKNOWN_RX = /\bonly [\w\s-]{2,30}? (?:understand|know|get|remember)s?\b|\b(?:almost |nearly )?(?:nobody|no one|few people|hardly anyone)\b|\bmost people (?:don't|never|miss|skip|ignore)\b|\bhope you (?:skim|miss|never|don't)\b|\b(?:won't|don't|didn't|doesn't|does not|never|can't|cannot) (?:tell|told|mention|show|teach|warn|explain)\b|\bdon't want you to\b|\bi almost didn't\b|\bby accident\b|\baccidentally\b|\bdidn't expect\b|\bhas had\b[^.?!]{0,40}\bsince\b|\boverlooked\b|\bhidden\b|\bburied\b|\bfine print\b|\bquietly\b|\bsecretly\b|没人告诉|没人说|没人知道|没人提|很少有人|才知道|才发现|才明白|没想到|想不到|被忽略|不为人知/;
const TURN_RX = /\b(?:but|until|instead|turns out|actually|except|yet|even though|even if|without|not because|has nothing to do with|isn't about|is not about|aren't about|the opposite|is a myth|overrated|underrated|only \d+|\d+ survived|beats?|vs\.?)\b|→|->|竟然|居然|原来|结果|后来|却|反而|但|其实|直到|偏偏|才\d+(?:\.\d+)?|vs|不是.{1,10}而是/;
const WH_RX = /\b(?:what|why|how|which|who|where)\b[^.?!]{4,70}/;
const SHIFT_RX = /\b(?:is|are) (?:getting|becoming|turning|about to|no longer|finally)\b|\bjust (?:retired|replaced|killed|changed|dropped|launched|got)\b|\bno longer\b|越来越|正在|已经|开始/;
const CHARGE_RX = /\b(?:secrets?|myth|lies?|lying|wrong|weird|strange|odd|oddly|surprising|unexpected|embarrassing|counterintuitive|controversial|unpopular|confession|spoiler|plot twist|out of control|insane|wild)\b|秘密|真相|离谱|意外|反常|冷知识/;

function properNouns(raw) {
  const out = new Set();
  for (const m of raw.matchAll(/(?<=[a-z0-9,;:"')]\s)[A-Z][a-zA-Z0-9]+(?:\s[A-Z][a-zA-Z0-9]+)*/g)) if (!/^I(?:'|$)/.test(m[0]) && m[0] !== 'I') out.add(m[0]);
  for (const m of raw.matchAll(/\b[A-Z]{2,}[A-Za-z0-9]*\b|\b[a-z]+[A-Z][A-Za-z]+\b|\b[A-Za-z]+[@#]\d+\b|\b[A-Z][a-z]+[A-Z]\w*\b/g)) if (!/^(PSA|POV|OK|TL|DR|TLDR)$/.test(m[0])) out.add(m[0]);
  // a sentence-initial possessive is a name too: "Earth's first month…" sees Earth just as "What Earth's first month…" does
  for (const m of raw.matchAll(/(?:^|[.!?]\s+)["'(]?([A-Z][a-z]{2,})'s\b/g)) if (!POSSESSIVE_COMMON.test(m[1])) out.add(m[1]);
  for (const m of raw.matchAll(/(?:^|[.!?]\s+)["'(]?([A-Z][a-zA-Z0-9]{3,})\s(?:is|has|was|will|just|can't|doesn't)\b/g)) if (!FUNCTION_WORDS.has(m[1].toLowerCase()) && !/^(This|That|There|Here|These|Those|What|Everyone|Nobody|Someone|Something|Nothing|Everything)$/.test(m[1])) out.add(m[1]);
  return [...out];
}
// Digits that belong to a name are not numbers: "GLP-1", "PS5", "4K", "GTA 6", "season 2", "Recall@5" —
// and any "word N" pair the topic itself uses. They count as a named thing, never as a figure.
const FRANCHISE = 'gta|hades|fifa|cod|diablo|zelda|elden|iphone|pixel|galaxy|windows|ios|android|python|gpt|season|episode|ep|part|chapter|vol|level|lv|round';
const ROMAN = 'II|III|IV|VI|VII|VIII|IX|XI|XII|XIII|XIV|XV|XVI';
const NAME_NUM_RX = [
  // letters joined to digits by dots or hyphens: "PJ.2.1", "GLP-1", "gpt-4o", "COVID-19", "v2.3"
  /\b[A-Za-z][A-Za-z0-9]*(?:[.-]\d+[A-Za-z]?)+\b/g,
  // model sizes are names, not figures: "7B", "70B", "1.5B", "a 13b model", "8x7B" (never "$4B")
  /(?<![$€£¥\d.,])\b(?:\d+x)?\d+(?:\.\d+)?B\b(?!\s+(?:users|people|views|downloads|dollars|subscribers|followers|customers|revenue|tokens|rows|requests|in\b))|(?<![$€£¥\d.,])\b\d+(?:\.\d+)?[bm](?=[- ](?:model|params?|parameters?|llm)\b)/g,
  /\b[A-Za-z]+\d+[A-Za-z]*\b/g,
  /\b[A-Za-z]+[@#]\d+\b/g,
  /(?<![$€£¥\d.,])\b[48]K\b/g,
  /\b[A-Z]{2,}\s\d{1,2}\b(?!\s?(?:%|percent|x\b|(?:seconds?|minutes?|mins?|hours?|hrs?|days?|weeks?|months?|years?|times|dollars|bucks)\b))/g,
  new RegExp(`\\b(?:${FRANCHISE})\\s?\\d{1,4}\\b`, 'gi'),
  // an episode / issue label after a title-cased name is a label, not a figure: "Smarter Every Day 317", "Hard Fork #42"
  /\b(?:[A-Z][\w'’]*\s){2,5}(?:#|Ep\.?\s?|No\.\s?)?\d{1,4}\b(?=\s*$|\s*[.,!?:;)—–]|\s+(?:is|was|has|and|on|in|with|about|just|shows|explains|from|by|covers|says|gets|got|nails|misses|proves)\b)/g,
  /\bEp(?:isode)?\.?\s?\d{1,4}\b|第\s?\d+\s?期/gi,
];
// A lower-case title with a sequel number is a name: "dawn of war 4", "elden ring 2" (not "for 4 years", "lost 3").
const TITLE_NUM_RX = /\b((?:[a-z][a-z'-]*\s+){0,4}?[a-z][a-z'-]*)\s+(\d{1,2})\b(?=\s+(?:is|was|has|had|are|were|and|just|still|will|looks?|feels?|finally|trailer|remaster(?:ed)?|review|leaks?|gameplay|beta|demo|launch(?:es|ed)?|release[sd]?|update|patch|dlc|on|in|at|for|by|with|from|got|did|does|made|ruined|broke)\b|\s*[.,!?:;)]|\s*$)/g;
const TITLE_NUM_NOT = /^(?:top|step|steps|number|no|part|day|days|week|weeks|level|round|page|rule|tip|item|pick|need|want|got|get|have|take|make|buy|sell|try|give|use|beat|own|run|play|bought|paid|spent|won|lost|ate|ran|hit|made|saw|did|is|was|are|be|only|just|about|over|under|than|like|around|nearly|almost|least|most|those|these|every|each|all|another|other|first|last|next|times|aged|age|plus|minus|out|up|down|off|back)$/;
const TITLE_GLUE = /^(?:of|the|and|&)$/;
function titleNumbers(raw) {
  const out = [];
  const low = String(raw).replace(/[’‘]/g, "'");
  for (const m of low.matchAll(TITLE_NUM_RX)) {
    if (/[A-Z]/.test(m[1])) continue; // capitalised names are found elsewhere
    const words = m[1].split(/\s+/);
    // keep the run of content words (with "of / the / and" inside) that ends right before the number
    let i = words.length - 1;
    const bad = (w) => STOP.has(w) || FUNCTION_WORDS.has(w) || COMMON_WORDS.has(w) || UNIT_WORD.test(w) || TITLE_NUM_NOT.test(w) || /(?:ed|ly)$/.test(w) || (w.length >= 6 && /ing$/.test(w)) || PAST.test(w) || w.length < 2;
    if (bad(words[i])) continue;
    while (i > 0 && (!bad(words[i - 1]) || (TITLE_GLUE.test(words[i - 1]) && i > 1 && !bad(words[i - 2])))) i--;
    const name = words.slice(i).join(' ') + ' ' + m[2];
    out.push({ text: name, index: m.index + m[1].length - words.slice(i).join(' ').length });
  }
  return out;
}
function nameNumbers(raw, ctx = {}) {
  const spans = [];
  for (const x of titleNumbers(raw)) spans.push(x);
  for (const rx of NAME_NUM_RX) for (const m of String(raw).matchAll(rx)) {
    if (/^[A-Z]{2,}\s/.test(m[0]) && COMMON_ACR.has(m[0].split(/\s/)[0]) && !/^(?:GTA|COD|GPT|IOS)\s/i.test(m[0])) continue;
    spans.push({ text: m[0], index: m.index });
  }
  const topic = lower(`${ctx.topic || ''}`);
  for (const m of topic.matchAll(/\b([a-z][a-z'-]{1,})\s(\d{1,4})\b/g)) {
    if (STOP.has(m[1]) || UNIT_WORD.test(m[1])) continue;
    const i = lower(raw).indexOf(m[0]);
    if (i >= 0) spans.push({ text: String(raw).slice(i, i + m[0].length), index: i });
  }
  const seen = new Set();
  return spans.filter((x) => { const k = x.index + ':' + x.text.length; if (seen.has(k)) return false; seen.add(k); return /\d/.test(x.text); });
}
// The line with name-digits blanked out ("GTA 6" → "GTA N"), for every check that counts numbers.
function maskNameNumbers(raw, ctx) {
  let out = String(raw);
  for (const x of nameNumbers(raw, ctx)) out = out.slice(0, x.index) + x.text.replace(/\d/g, 'N') + out.slice(x.index + x.text.length);
  return out;
}
const romanNames = (raw) => [...String(raw).matchAll(new RegExp(`\\b[A-Z][a-z]+(?:\\s[A-Z][a-z]+)*\\s(?:${ROMAN})\\b`, 'g'))].map((m) => m[0]);
const POSSESSIVE_COMMON = /^(?:Today|Tomorrow|Yesterday|Everyone|Everybody|Nobody|Somebody|Someone|Life|Love|Money|Time|Mom|Mum|Dad|It|That|There|Here|What|Who|Let|This|One|World|Year|Week|Night|Day)$/;
const JAB_RX = /\byou'?re (?:just |simply |probably |literally |all )?(?:bad|wrong|terrible|awful|slow|lazy|not good|doing (?:it|this|that) wrong|the problem)\b|\byou(?:'re| are)? doing (?:it|this|that) wrong\b|\bskill issue\b|\bgit gud\b|\byou (?:just )?(?:can'?t|don'?t know how to) (?:drive|play|cook|read|aim|write|spell)\b|\bit'?s (?:a )?you problem\b|你只是|是你不会|是你的问题|你根本不会/;
const uniqLower = (arr) => [...new Set((arr || []).map((x) => x.toLowerCase().trim()))];
const COMMON_WORDS = new Set('ever wonder about after again also always back been before being could does doing done down each even every from going have here into just like make many more most much must never only other over really same should some such take than that their them then there these they thing things this those through under very want well were what when where which while will with would your yours about stuff thoughts really still'.split(' '));

// a change in money or time, measured at both ends: "from $310 to $90", "14 hours to 40 minutes", "$0 to $1.2k"
const CHANGE_PAIR_RX = new RegExp(`(?:\\bfrom\\s+)?[$€£¥]?\\d[\\d,.]*\\s?(?:(?:k|m|bn)\\b)?\\s?(?:${'(?:seconds?|secs?|minutes?|mins?|hours?|hrs?|days?|weeks?|months?|years?|yrs?)'}|dollars|bucks|%)?\\s+(?:to|→|->)\\s+[$€£¥]?\\d[\\d,.]*\\s?(?:(?:k|m|bn)\\b)?\\s?(?:${'(?:seconds?|secs?|minutes?|mins?|hours?|hrs?|days?|weeks?|months?|years?|yrs?)'}|dollars|bucks|%)?`, 'i');
const CUT_RX = /\b(?:cut|cuts|slashed|slash(?:es)?|dropped|drops|shrank|shrunk|shrinks|reduced|reduces|lowered|trimmed|halved|knocked)\b/;
const COST_NOUN_RX = /\b(?:bills?|costs?|spend(?:ing)?|prices?|fees?|invoices?|rent|budget|latency|build times?|runtimes?|load times?|hours|minutes|aws|cloud|api|tokens?)\b/;
const AGE_RX = /\b\d+(?:\.\d+)?[- ](?:years?|months?|weeks?|days?)[- ]old\b|\b\d+-(?:years?|decades?)\b(?=\s+[a-z])/gi;
// Separate figures in a line (names and ages already masked). A ratio or a time ("1:5:5", "2:30") is one figure,
// a range ("3–5") is one, a "from A to B" change is two at most, and a duration that only says how long that
// change took ("$0 to $1.2k MRR in 60 days") belongs to it rather than being a third claim.
const FIG_TOKEN_RX = /\d+(?:\.\d+)?(?:块|元|万)\d+(?:毛)?|\d[\d,]*(?:\.\d+)?(?:\s?[-–]\s?\d[\d,]*(?:\.\d+)?(?!\s?(?:to)\b))?(?::\d+)*/g;
const TIME_UNIT = '(?:seconds?|secs?|minutes?|mins?|hours?|hrs?|days?|weeks?|months?|years?|yrs?)';
const PAIR_DURATION_RX = new RegExp(`[$€£¥]?\\d[\\d,.]*\\s?[a-z%]{0,8}\\s*(?:to|→|->)\\s*[$€£¥]?\\d[\\d,.]*[^.?!,;:\\d]{0,24}?\\b(?:in|within|over|after)\\s+(?:just\\s+|only\\s+)?\\d[\\d,.]*\\s?-?${TIME_UNIT}\\b`, 'gi');
const ORDINAL_RX = /第\s?\d+|\b(?:number|no\.|#)\s?\d+\b|#\d+|\b\d+(?:st|nd|rd|th)\b/gi;
function figureCount(numRaw) {
  const toks = String(numRaw).replace(ORDINAL_RX, ' ').match(FIG_TOKEN_RX) || [];
  const attached = (String(numRaw).match(PAIR_DURATION_RX) || []).length;
  return Math.max(0, toks.length - attached);
}
// Runs of words the line shares with another text (the drill source, the topic), compared case-insensitively.
// A run counts when it holds two adjacent content words: "simpsons hit and run remastered", "water temple".
function sharedRuns(raw, other) {
  const tok = (x) => [...String(x).replace(/[’‘]/g, "'").matchAll(/[A-Za-z][A-Za-z0-9'-]*|\d+/g)].map((m) => ({ w: m[0].toLowerCase(), i: m.index, end: m.index + m[0].length }));
  const a = tok(raw), bt = tok(other).map((x) => x.w);
  if (a.length < 2 || bt.length < 2) return [];
  const content = (w) => w.length >= 3 && !STOP.has(w) && !FUNCTION_WORDS.has(w) && !COMMON_WORDS.has(w) && !/^\d+$/.test(w);
  const out = [];
  for (let i = 0; i < a.length; i++) {
    let best = 0;
    for (let j = 0; j < bt.length; j++) { let k = 0; while (i + k < a.length && j + k < bt.length && a[i + k].w === bt[j + k]) k++; best = Math.max(best, k); }
    if (best < 2) continue;
    let run = a.slice(i, i + best);
    while (run.length && !content(run[0].w)) run = run.slice(1);
    while (run.length && !content(run[run.length - 1].w)) run = run.slice(0, -1);
    if (run.length >= 2 && run.some((x, n) => n && content(x.w) && content(run[n - 1].w))) { out.push(String(raw).slice(run[0].i, run[run.length - 1].end)); i += best - 1; }
  }
  return out;
}
function hookFeatures(s, ctx, surface) {
  const raw = s.t.replace(/[’‘]/g, "'").replace(/[“”]/g, '"');
  const t = ' ' + raw.toLowerCase() + ' ';
  const f = { raw, t, zh: s.isCJK };
  // name-digits ("GLP-1", "GTA 6") are part of a name: blank them before counting numbers
  f.nameNums = nameNumbers(raw, ctx).map((x) => x.text);
  // an age used as an adjective ("a 6-year-old app", "a 20-year veteran") describes the thing; it is not an amount
  f.ages = (maskNameNumbers(raw, ctx).match(AGE_RX) || []).map((x) => x.trim());
  const numRaw = maskNameNumbers(raw, ctx).replace(AGE_RX, (m) => m.replace(/\d/g, 'N'));
  f.nums = [...new Set((numRaw.match(/\d[\d,]*(?:\.\d+)?/g) || []).map((x) => x.replace(/,/g, '')))];
  f.figures = figureCount(numRaw);
  f.numWord = (t.match(/\b(?:two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|twenty|thirty|forty|fifty|hundred|thousand|million|billion|half|twice|double|dozen)\b/) || [])[0]
    || (raw.match(/[一二三四五六七八九十百千万两半](?=[个种条件样款招步本部家张句类天年月周次块元斤岁倍])/) || [])[0] || '';
  f.hasNumber = f.nums.length > 0 || !!f.numWord;
  f.money = numRaw.match(MONEY_RX) || [];
  f.time = numRaw.match(TIME_RX) || [];
  f.pct = numRaw.match(PCT_RX) || [];
  f.counted = numRaw.match(COUNTED_RX) || [];
  f.deg = numRaw.match(DEG_RX) || [];
  f.moment = numRaw.match(MOMENT_RX) || [];
  const digitFirst = (arr) => arr.find((x) => /\d/.test(x)) || arr[0];
  f.figure = (digitFirst(f.money) || digitFirst(f.pct) || digitFirst(f.time) || digitFirst(f.deg) || digitFirst(f.counted) || '').trim();
  f.amount = ([...f.money, ...f.pct, ...f.time].find((x) => /\d/.test(x)) || '').trim();
  // quoted material is a "named thing" only when it is a phrase/quote, a title, or a proper noun — not one ordinary word in scare quotes
  f.quoted = (raw.match(/"[^"]{3,}"|(?<=^|[\s(])'(?=\S)[^\n]{4,60}?(?<=[\w.!?,])'(?=$|[\s.,!?:;)])|「[^」]{2,}」|《[^》]+》/g) || []).filter((q) => { const inner = q.slice(1, -1).trim(); return /^[「《]/.test(q) || /\s/.test(inner) || (/^[A-Z]/.test(inner) && raw.indexOf(q) > 0) || /\d/.test(inner); });
  f.proper = properNouns(raw);
  for (const nm of [...f.nameNums, ...romanNames(raw)]) {
    f.proper = f.proper.filter((p) => !nm.includes(p));
    if (!f.proper.some((p) => p.includes(nm))) f.proper.push(nm);
  }
  // a run of two or more content words that the source title or the topic also uses is a name, whatever its case
  for (const nm of sharedRuns(raw, `${ctx._source || ''}\n${ctx.topic || ''}`)) {
    if (!f.proper.some((p) => lower(p).includes(lower(nm)) || lower(nm).includes(lower(p)))) f.proper.push(nm);
  }
  f.persona = uniqLower([...(raw.match(ZH_PERSONA) || []), ...(t.match(GROUP_RX) || [])]);
  f.zhContent = floor(((raw.match(CJK_RE) || []).filter((ch) => !ZH_FUNC.has(ch)).length) / 2);
  f.vague = vagueFound(t);
  f.content = uniqLower(s.wordList.filter((w) => /^[a-z][a-z'-]{3,}$/i.test(w))).filter((w) => !STOP.has(w) && !COMMON_WORDS.has(w) && !f.vague.includes(w));
  f.you = /\b(?:you|your|you're|yours|you've|you'll|you'd)\b/.test(t) || /你|姐妹|宝子|家人们/.test(t);
  // the word actually found: "us" is not "I" — and we/us/our in a line includes the reader
  f.meWord = (/\b(?:i|my|i'm|i've|i'll|i'd|me|we|our|us)\b/.exec(t) || /我们|咱们|我|自己|本人/.exec(t) || [''])[0];
  f.me = !!f.meWord;
  f.we = /^(?:we|our|us)$|^(?:我们|咱们)$/.test(f.meWord) || (!/\b(?:i|my|i'm|i've|i'll|i'd|me)\b/.test(t) && /\b(?:we|our|us)\b/.test(t));
  // a jab or challenge aimed at the viewer puts them in it: "you're just bad at it", "skill issue"
  f.jab = ((JAB_RX.exec(t) || [])[0] || '').trim();
  const lf = lossFound(t);
  f.loss = lf.loss;
  f.negated = lf.negated;
  f.gain = uniqLower([...(t.match(GAIN_RX) || []), ...lf.negated.filter((w) => CJK_RE.test(w))]);
  // a cut in money or time is the worth itself: "cut the API bill 70%", "from 14 hours to 40 minutes"
  const ft = CHANGE_PAIR_RX.exec(numRaw);
  const cut = CUT_RX.exec(t);
  f.change = '';
  if (ft && /[$€£¥]|\b(?:dollars|bucks|seconds?|secs?|minutes?|mins?|hours?|hrs?|days?|weeks?|months?|years?|yrs?)\b/i.test(ft[0])) f.change = ft[0].trim().replace(/^from\s+/i, '');
  else if (cut && (f.money.length || f.time.length || (f.pct.length && COST_NOUN_RX.test(t)))) f.change = cut[0];
  if (f.change && !f.loss.length) f.gain = uniqLower([f.change, ...f.gain]);
  f.emo = uniqLower(t.match(EMO_RX));
  f.scene = uniqLower(t.match(SCENE_RX));
  const kin = KIN_RX.exec(t) || ZH_KIN_RX.exec(raw);
  f.kin = kin ? own(raw, kin[0].trim()) : '';
  f.kinAct = '';
  if (kin) {
    const after = (kin.input === t ? t : raw).slice(kin.index + kin[0].length);
    const v = f.zh ? /^.{0,8}?了/.exec(after) : KIN_ACT_RX.exec(after);
    if (v) f.kinAct = own(raw, (kin[0] + v[0]).trim());
    f.persona = f.persona.filter((p) => !kin[0].includes(p)); // "my dad" is a person in the story, not the audience
  }
  f.conseq = ((CONSEQ_CLAUSE_RX.exec(t) || [''])[0]).trim();
  const lc = !f.zh && s.sentences.length >= 2 ? LOOSE_CLOSER_RX.exec(t.trim()) : null;
  const lead = lc ? ' ' + t.trim().slice(0, lc.index) + ' ' : '';
  // only when the opening is a method or a feat ("how i ranked 40 trailers"), not an incident ("I shipped it on Friday") or a change ("from 71% to 88%")
  f.looseCloser = lc && !PROBLEM_RX.test(lead) && !lossFound(lead).loss.length && !CHANGE_PAIR_RX.test(lead) && !/\bfrom\b[^.?!]*\bto\b/.test(lead) && (/^\s*(?:how|why)\b/.test(lead) || !PAST.test(lead.replace(/^\s*how\b/, ''))) ? own(raw, lc[1].trim()) : '';
  if (f.looseCloser) f.gain = f.gain.filter((g) => !f.looseCloser.toLowerCase().includes(g));
  if (f.conseq) f.conseq = own(raw, f.conseq);
  f.isQuestion = /[?？]/.test(raw);
  f.sentences = s.sentences.length;
  f.punch = s.isCJK ? '' : punchline(s.sentences);
  // topic
  const topicKeys = keywords(`${ctx.topic || ''} ${ctx.promise || ''}`);
  f.hasTopic = topicKeys.size > 0;
  f.topicHits = overlap(topicKeys, s.t);
  if (f.hasTopic && !f.topicHits) {
    // "plastic" names the topic "microplastics": a headline word that sits inside a topic word counts once
    const topicRaw = `${ctx.topic || ''} ${ctx.promise || ''}`.toLowerCase().match(/[a-z]{6,}/g) || [];
    const textRaw = t.match(/[a-z]{5,}/g) || [];
    if (topicRaw.some((k) => textRaw.some((w) => { const st = w.replace(/(?:ies|es|s)$/, ''); return st.length >= 5 && !STOP.has(w) && k.includes(st); }))) f.topicHits = 1;
  }
  // keyword-first: does a topic keyword (or a who/what search term) sit in the opening few words?
  const head = f.zh ? [...raw].slice(0, 8).join('') : raw.split(/\s+/).slice(0, 4).join(' ');
  f.topicKeys = topicKeys;
  f.head = head;
  f.keywordFirst = f.hasTopic ? overlap(topicKeys, head) > 0 : (f.zh ? new RegExp(ZH_PERSONA.source).test(head) : false);
  return f;
}

const QUAL_ADJ = /\b(?:embarrassing|boring|weird|dumb|stupid|tiny|obvious|free|cheap\w*|default|hidden|ugly|unsexy|simple|silly|annoying|one[- ]line|single|smallest|cheapest|laziest|only)\b|尴尬|便宜|免费|才\d+(?:\.\d+)?|第\d|没人|被我?省掉/;
const WITHHELD_RX = /\b(?:missed|made obvious|didn'?t show|never showed|doesn'?t show|left out|was hiding|were hiding|got wrong|never mention(?:s|ed)?|won'?t tell you|don'?t tell you|didn'?t tell (?:me|you|us)|nobody (?:tells|told|reads|checks))\b|没人告诉|没人说|才发现/;
const PAY_SHAPE = /\b(?:breakdown|receipts|full list|checklist|spreadsheet|template|step by step|numbers|math|script|code|diff)\b|对比|清单|实测|亲测|模板|明细/;
// a line that already says what the reader will know: "What X can and can't tell us", "…explained"
const SETTLES_RX = /\b(?:what|why|how)\b[^.?!]*\b(?:can|can'?t|cannot|does|doesn'?t|do|don'?t|tells?|shows?|means?|explains?|knows?)\b[^.?!]*\b(?:us|you|me|mean|matter|work|tell|show)\b|\bexplained\b|\bwhat we (?:know|don'?t know)\b|看完能知道|讲清楚?|一篇讲清/;
// An honest explanatory open loop: the headline says what the piece will make clear, without alarm.
const EXPLAIN_RX = /\b(?:what|why|how)\b[^.?!]{2,70}?\b(?:means?|meant|matters?|happens?|works?|can and (?:can'?t|cannot)|can'?t|cannot|does and doesn'?t|doesn'?t|tells? (?:you|us)|actually)\b|\bshould you\b|\bis it worth\b|\bwhat (?:we|you) (?:know|don'?t know)\b/;
// Why it matters to a reader (articles): what they can understand or decide, a consequence, or the honest size of the thing.
const DECIDE_RX = /\bshould (?:you|i|we)\b|\bis it worth\b|\bwhether (?:to|you)\b|\bwhat (?:to|you can) (?:do|decide|ask|expect)\b|\b(?:can and (?:can'?t|cannot)|does and doesn'?t|can'?t|cannot|doesn'?t) tell\b|\bactually (?:means?|measured|found|showed|shows|says|tested)\b|\bwhat [^.?!]{2,60}? means?\b|\bwhat (?:you|we) (?:need to )?know\b|\bbefore you\b|\bhow to (?:read|tell|know|judge|spot)\b/;
const CONSEQ_RX = /\bfor (?:your|you|the|anyone|people)\b[^.?!]{0,30}?\b(?:risk|health|odds|chances?|life|money|job|kids?|future|decision|sleep|heart|brain)|\b(?:risk|odds|chances?) of\b|\bliving longer\b|\blive longer\b|\bcan (?:still )?mean\b|\bmeans? (?:for|that)\b|\baffects?\b|\bchanges? (?:what|how|nothing|everything)\b/;
const SIZE_RX = /\b(?:very little|almost nothing|next to nothing|less than you (?:think|fear|expect)|more than you (?:think|expect)|smaller than|bigger than|barely|a fraction|how much|how big|how small|how likely|modest|tiny)\b/;
const ABSOLUTE_ONLY_RX = /^(?:almost |nearly )?(?:nobody|no one|everyone|everybody|never|always|every)$/;
const ABSOLUTE_RX = /\b(?:almost |nearly )?(?:nobody|no one|everyone|everybody|never|always)\b/;
const LOOP_DEVICES = ['referent', 'referent2', 'payoff', 'unknown', 'reversal', 'question', 'wh', 'explain', 'punchline', 'aftermath', 'human', 'jab', 'turn', 'figure', 'list', 'scene', 'cliff', 'result', 'gap', 'stock'];
function curiositySignals(f, s, type, surface, platform) {
  const sig = [];
  const add = (id, v, ev) => sig.push({ id, v, ev: (ev || '').trim() });
  const sh = stockHits(f.t);
  let work = sh.work;
  const stock = sh.hits.map((h) => h.phrase);
  for (const h of sh.hits) {
    // "…nobody tells you about starter" carries its subject; "the reason is embarrassing" at least says what kind
    const specific = /^\s+(?:about|when|after|before|in|on|at|until|to|of)\s+\S+/.test(h.after);
    add('stock', specific ? 20 : h.id === 'reason_embarrassing' ? 16 : 12, h.phrase);
  }
  if (f.looseCloser) { // a closer bolted onto a line with nothing to fix: stock, not a loop
    const lcl = f.looseCloser.toLowerCase();
    work = work.replace(lcl, ' ~ ');
    stock.push(f.looseCloser);
    add('stock', 8, f.looseCloser);
  }
  const refs = uniqLower(work.match(REF_RX));
  if (refs[0]) add('referent', 32, refs[0]);
  if (refs[1]) add('referent2', 16, refs[1]);
  // a headline that says what it will make clear ("what X actually means", "what X can and cannot tell you") is an honest loop
  const expl = surface !== 'feed' ? EXPLAIN_RX.exec(work) : null;
  if (expl) add('explain', 30, expl[0].split(/\s+/).slice(0, 6).join(' '));
  const pay = PAYOFF_RX.exec(work);
  let payQualified = false;
  if (pay) {
    payQualified = QUAL_ADJ.test(pay[0]) || /\d/.test(pay[0]) || WITHHELD_RX.test(pay[0]) || PAY_SHAPE.test(pay[0]);
    add('payoff', QUAL_ADJ.test(pay[0]) || WITHHELD_RX.test(pay[0]) ? 30 : 24, pay[0].split(/\s+/).slice(0, 5).join(' '));
    work = work.replace(pay[0], ' ~ ');
  }
  // an absolute ("almost nobody", "everyone", "never") is a claim, not a loop: it earns no curiosity on its own
  const unk = UNKNOWN_RX.exec(work);
  if (unk && ABSOLUTE_ONLY_RX.test(unk[0].trim())) add('absolute', 4, unk[0]);
  else if (unk) add('unknown', 18, unk[0]);
  else { const ab = ABSOLUTE_RX.exec(work); if (ab) add('absolute', 4, ab[0]); }
  // a reversal refuses the obvious reading and holds back the real one: that is a loop specific to the line
  const rev = REVERSAL_RX.exec(work);
  if (rev) add('reversal', 30, rev[0].replace(/^[.!?;:—–,\s]+/, ''));
  if (f.punch) add('punchline', 44, f.punch);
  if (f.jab) add('jab', 22, f.jab);
  if (f.conseq) add('aftermath', 24, f.conseq);
  if (f.kinAct && RARE_RX.test(f.t)) add('human', 40, f.kinAct);
  const turn = TURN_RX.exec(work);
  if (STANCE_RX.test(work)) add('turn', 26, STANCE_RX.exec(work)[0]);
  else if (turn) add('turn', 16, turn[0]);
  if (f.isQuestion) {
    add('question', 30 + (f.hasNumber || f.proper.length || f.content.length >= 3 || f.persona.length ? 6 : 0), '?');
    if (platform !== 'rednote' && /^\s*["'(]?(?:why|how|what if|ever wonder|为什么|为啥|怎么|如何)/.test(work)) add('opener', 8, 'why/how');
  } else {
    const wh = WH_RX.exec(work);
    if (wh) add('wh', /^\s*["'(]?(?:how|why|what)\b/.test(work) ? 20 : 18, wh[0].split(/\s+/).slice(0, 4).join(' '));
    else if (type === 'how_to') add('wh', 20, 'how-to');
  }
  if (f.figure) add('figure', 12, f.figure);
  if (f.nums.length >= 2) add('gap', 10, f.nums.slice(0, 2).join(' / '));
  if (f.sentences === 2 || /[:—–｜|]|\.\.\.|…/.test(f.raw)) add('shape', 8, '');
  if (/\b(?:this|these|those|that)\s+(?!is\b|i\b|you\b|we\b|they\b|the\b|my\b|a\b|it\b|changed\b|got\b|cost\b|saved\b|made\b|killed\b|fixed\b|ruined\b|landlords\b|quietly\b|replaces\b|are\b|was\b|week\b|year\b|month\b|morning\b|time\b)[\w$'-]+/.test(work) || /这[个件样款套种条些]|这\d/.test(work)) add('pointing', 10, 'this…');
  const shift = SHIFT_RX.exec(work);
  if (shift) add('shift', 12, shift[0]);
  const charge = CHARGE_RX.exec(work);
  if (charge) add('charge', 10, charge[0]);
  if (type === 'number_list') add('list', 18, 'a counted list');
  if (type === 'story') add('scene', f.scene.length && f.moment.length ? 20 : 14, 'opens mid-story');
  if (type === 'story' && f.emo.length && !f.loss.length) add('cliff', 16, f.emo[0]);
  if (type === 'contrarian' && !sig.some((x) => x.id === 'turn')) add('turn', 22, '');
  if (type === 'warning') add('alarm', 18, 'a warning');
  if (type === 'bold_claim') add('claim', 18, 'a claim to prove');
  if (type === 'callout') add('address', 14, 'speaks to someone');
  if (type === 'result_first') add('result', 10, 'a result to explain');
  if (surface !== 'feed' && (f.hasNumber || f.proper.length || f.persona.length) && (!f.hasTopic || f.topicHits)) add('subject', 14, 'a clear subject + a concrete detail');
  if (platform === 'rednote' && f.keywordFirst) add('keyword_first', 12, 'keyword first');
  sig.sort((a, b) => b.v - a.v);
  let total = 0;
  sig.forEach((x, i) => { total += x.v * Math.pow(0.72, i); });
  let score = clamp(round(24 + total));
  // the only device is the absolute: capped at 60, and the tip asks what would make the claim defensible
  const absOnly = sig.some((x) => x.id === 'absolute') && !sig.some((x) => LOOP_DEVICES.includes(x.id));
  if (absOnly) score = Math.min(score, 60);
  const specificLoop = sig.some((x) => ['referent', 'payoff', 'unknown', 'question', 'wh', 'reversal', 'explain', 'punchline'].includes(x.id));
  if (stock.length && !specificLoop) score = Math.min(score, 60);
  return { score, sig, stock, stockIds: sh.hits.map((h) => h.id), specificLoop, payQualified, absOnly };
}

// Example stakes in tips, in the player's own world (ctx.niche). Niches not listed keep the general wording.
const NICHE_STAKES = {
  gaming: ['the run, the save file, your rank, a night\'s sleep', 'the run, the save file, your rank'],
  comedy: ['the bit, the room, the laugh, your dignity', 'the bit, the room, the laugh'],
  music: ['the gig, the take, the crowd, the record', 'the gig, the take, the crowd'],
  art: ['the commission, the canvas, the deadline, the sale', 'the commission, the canvas, the deadline'],
  lifestyle: ['the morning, the budget, the weekend, your sanity', 'the morning, the budget, the weekend'],
  travel: ['the flight, the booking, the deposit, the trip', 'the flight, the booking, the trip'],
  food: ['the loaf, the dinner, the grocery bill, the guests', 'the loaf, the dinner, the grocery bill'],
  beauty: ['the look, your skin, the product money, the big day', 'the look, your skin, the big day'],
  fitness: ['the lift, the streak, the PR, your knees', 'the lift, the streak, the PR'],
  parenting: ['bedtime, the school run, a night\'s sleep, your patience', 'bedtime, the school run, a night\'s sleep'],
};
// a clause that singles out one item of a list is the tease itself: "(the last one is $35 a pop)", "#3…", 最后一个…
const SINGLE_OUT_RX = /\bthe (?:last|first|second|third|fourth|fifth|worst|best|cheapest|weirdest|\d+(?:st|nd|rd|th)) one\b|#\s?\d+\b|\bnumber \d+\b|\bone of them\b|\bthe last (?:fee|one|item|tip|tool|mistake|rule|step)\b|最后一[个样款条步招]|第[一二三四五六七八九十\d]+[个样款条步招]/;
const ZH_PRODUCT_RX = /[\u4e00-\u9fff]{2,4}(?=气垫|眼影|唇釉|散粉|粉底液?|面膜|口红|唇膏|腮红|眉笔|眼线|睫毛膏|遮瑕|隔离|防晒|精华|面霜|洗面奶|卸妆油|香水)/;
const EN_PRODUCT_RX = /\b[A-Z][a-zA-Z'’&-]+(?:\s[A-Z][a-zA-Z'’&-]+)*\s(?:cushion|foundation|lipstick|lip ?gloss|mascara|serum|moisturi[sz]er|cleanser|sunscreen|concealer|primer|powder|blush|palette|headphones|earbuds|laptop|phone|keyboard|mouse|monitor|chair|blender|air ?fryer|kettle|app|card|account|bank)\b/;
const ZH_TYPE = { curiosity: '悬念', bold_claim: '断言', story: '故事开场', number_list: '数字清单', how_to: '教程', contrarian: '反常识', question: '提问', result_first: '结果先行', callout: '点名人群', warning: '避雷警告', plain: '平铺直叙' };
const HOOK_WEIGHTS = {
  feed: { fit: 0.13, specificity: 0.28, curiosity: 0.24, stakes: 0.21, clarity: 0.14 },
  title: { fit: 0.15, specificity: 0.31, curiosity: 0.22, stakes: 0.15, clarity: 0.17 },
  headline: { fit: 0.13, specificity: 0.33, curiosity: 0.22, stakes: 0.13, clarity: 0.19 },
};
const DIM_LABEL = { fit: ['length', '长度'], specificity: ['specificity', '具体度'], curiosity: ['curiosity', '悬念'], stakes: ['stakes', '利害'], clarity: ['clarity', '清晰度'] };

// Drill mode (ctx.drill = { source }): in a timed riff on a real title, any figure the player types is made up.
// Figures not found in the source are placeholders and earn half credit: the line is scored as written (full) and
// with those figures neutralised (bare), and the two are averaged. Tips never ask for a number in a drill.
// What counts as made up: money, percentages, durations and other measured results ("14 months", "$2,100", "10x").
// Not made up: the list count of a number/list hook ("3 money rules"), pointers and ordinals ("number 2", "#3", "第3个"),
// calendar years, and any figure that appears in the source title.
const DRILL_FIG_RX = /\d+(?:\.\d+)?(?:块|元|万)\d+(?:毛)?|(?:[$€£¥]\s?)?\d[\d,]*(?:\.\d+)?(?::\d+)*(?:\s?(?:k|m|bn|b|x)\b|\s?%|\s?(?:percent|per cent)\b)?/gi;
const DRILL_ADJ = /^(?:extra|more|fewer|less|whole|full|straight|consecutive|long|short|hard|free|wasted|unpaid|paid|lost|new|net)$/i;
const DRILL_NOUN = /^(?:weekends?|users|people|customers|views|followers|subscribers|clients|tries|attempts|drafts|sales|signups|downloads|readers|leads|orders|kg|lbs?|pounds?|kilos?|steps|reps|deaths|wins|losses|points|grand)$/i;
const ZH_DRILL_UNIT = /^(?:个月|个小时|小时|分钟|秒|天|周|星期|年|块钱?|元|万|千|倍|斤|公斤|%|次)/;
const ZH_LIST_MEASURE = /^(?:个(?!月|小时|星期|礼拜)|种|条|件|样|款|招|步|支|瓶|本|部|句|类|只|张|家|位|盒|包|片|颗)/;
function drillPlaceholders(text, ctx, source) {
  const raw = String(text || '');
  const names = nameNumbers(raw, ctx).concat(nameNumbers(raw, { topic: source }));
  const inName = (i, len) => names.some((x) => i < x.index + x.text.length && x.index < i + len);
  const srcNums = new Set((maskNameNumbers(String(source || ''), {}).match(/\d[\d,]*(?:\.\d+)?/g) || []).map((x) => x.replace(/,/g, '')));
  for (const x of nameNumbers(String(source || ''), {})) for (const d of x.text.match(/\d+(?:\.\d+)?/g) || []) srcNums.add(d);
  const lead = leadingCount(raw); // "3 money rules I broke…": the list count is the shape, not a claim
  const leadAt = lead ? raw.indexOf(lead.replace(/^["'(]/, '')) : -1;
  const spans = [];
  for (const m of raw.matchAll(DRILL_FIG_RX)) {
    const tok = m[0].trim();
    const at = m.index + (m[0].length - m[0].trimStart().length);
    const digits = (/\d[\d,]*(?:\.\d+)?/.exec(tok) || [''])[0].replace(/,/g, '');
    const before = raw.slice(Math.max(0, at - 12), at);
    const after = raw.slice(at + tok.length);
    if (!digits || inName(at, tok.length) || /[A-Za-z]$/.test(before) || srcNums.has(digits)) continue;
    if (/\b(?:call(?:ed|ing|s)?|dial(?:ed|led)?|text(?:ed)?)\s+$/i.test(before)) continue; // "called 911": a phone number, not an amount
    if (/(?:\b(?:number|no\.?|num)\s?|#\s?|第\s?)$/i.test(before) || /^(?:st|nd|rd|th)\b/i.test(after)) continue; // pointer / ordinal
    const plain = !/[$€£¥%kmbx]|percent/i.test(tok);
    const word = /^\s+([A-Za-z]+)(?:\s+([A-Za-z]+))?/.exec(after);
    const isUnit = (w) => w && (UNIT_WORD.test(w.toLowerCase()) || DRILL_NOUN.test(w));
    let unit = '';
    if (plain && word) {
      if (isUnit(word[1])) unit = ' ' + word[1];
      else if (DRILL_ADJ.test(word[1]) && isUnit(word[2])) unit = ' ' + word[1] + ' ' + word[2];
    }
    const zhUnit = plain ? (ZH_DRILL_UNIT.exec(after) || [''])[0] : '';
    if (plain && !unit && !zhUnit && /^(?:19|20)\d\d$/.test(digits)) continue; // calendar year
    // list count: "N + plural noun" opening the line is the shape, whatever the noun ("3 smells", "5 deaths")
    if (plain && leadAt >= 0 && at >= leadAt && at < leadAt + lead.length && !(unit && UNIT_WORD.test(unit.trim().split(/\s+/).pop().toLowerCase()))) continue;
    if (plain && !zhUnit && ZH_LIST_MEASURE.test(after)) continue; // 5支 / 3步: list count
    spans.push({ text: tok + (unit || zhUnit), index: at, len: tok.length });
  }
  return spans;
}
// The drill rule exists to stop a line being pushed up by *stacking* invented figures. One concrete figure is
// ordinary craft: the first invented figure counts in full, and only the second and later ones are neutralised
// when computing `bare`. `drill.figures` lists every invented figure found; `drill.halved` the ones that counted half.
// A meter's evidence line: whole items, at most 120 characters (the engine shows it under every Sprint round).
function joinCap(parts, sep, max = 120) {
  parts = parts.filter(Boolean);
  // first shorten the quoted evidence, then drop whole items from the end
  for (const n of [28, 20, 14]) { if ([...parts.join(sep)].length <= max) return parts.join(sep); parts = parts.map((p) => p.replace(/“([^”]*)”/g, (m, x) => `“${clip(x, n)}”`)); }
  const out = [];
  for (const p of parts.filter(Boolean)) { const next = [...out, p].join(sep); if ([...next].length <= max) out.push(p); else if (!out.length) { out.push(clip(p, max)); break; } }
  return out.join(sep);
}
// "the 4 year" → "those 4 years", "the 2 hour" → "those 2 hours", "the $400" stays "the $400"
function theAmount(a) {
  const m = /^(\d[\d,.]*)\s?-?(second|sec|minute|min|hour|hr|day|week|month|year|yr)s?$/i.exec(String(a).trim());
  if (!m) return `the ${a}`;
  const n = Number(m[1].replace(/,/g, ''));
  return n === 1 ? `that 1 ${m[2]}` : `those ${m[1]} ${m[2]}s`;
}
// The tips players see most, each with three wordings: the wording is picked by how often the tip's key is already
// in ctx.seenTips (0 → first, 1 → second, 2+ → third and shortest). The key stays the same across wordings.
const TIP_FAMILIES = [
  ['long', /^(?:\d+ points? from \w\. )?(?:Long for a |Still long: |Trim it: \d+)|^偏长：|^还是偏长|^再删一点/],
  ['name_thing', /^(?:\d+ points? from \w\. )?(?:Name the thing — |Which one, exactly\?|Say which one:)|^点名：|^到底是哪一个|^说出是哪个/],
  ['what_happened_amount', /What happened to (?:the|those|that) .*Lost, saved|is on the page — did you lose it, save it|: lost, saved, earned or wasted\?|怎么了？省了|是省了还是亏了|：省、亏、赚、白花？/],
  ['nothing_won_lost', /Nothing is won or lost in “|What does “[^”]*” cost or win\?|Say what's at stake|里还看不出得失|换来了什么、丢了什么|说出得失/],
  ['no_number', /^(?:\d+ points? from \w\. )?(?:No number in it yet|How many, how long or how much\?|One figure would make)|^还没有数字|^多少钱、几天|^一个数字就/],
  ['nobody_in', /Nobody is in “|Who is this happening to in “|Put a person in it|里还没有人|这件事发生在谁身上|放一个人进去/],
  ['stop_beat', /Stop one beat earlier|Cut the last beat:|End before the outcome\.|少说半句|删掉最后一拍|停在结果之前。/],
  ['reader_in', /is your (?:stake|win) so far\. Put the reader in it|— could that be the reader's too\?|Make it the reader's:|目前只是你自己的|也可能是读者的吗|让它变成读者的事/],
];
export function tipFamilyKey(x) { const t = String(x); for (const [k, rx] of TIP_FAMILIES) if (rx.test(t)) return k; return tipKey(t); }
// The identity of a tip across lines: the line it quotes, the points-from-grade prefix and the trailing
// "(Biggest lever …)" note are stripped, so "Nothing is won or lost in “…” yet" is one tip whatever line it quotes.
function tipKey(x) {
  return String(x).replace(/\s*[(（][^()（）]*[)）]\s*$/, '').replace(/^\d+ points? from \w\.\s*/, '').replace(/^离 \w 只差 \d+ 分。/, '')
    .replace(/“[^”]*”/g, '“…”').replace(/"[^"]*"/g, '"…"').trim();
}
export function scoreHook(text, ctx = {}) {
  const drill = ctx && ctx.drill && typeof ctx.drill === 'object' ? ctx.drill : null;
  const { drill: _d, _drill, ...base } = ctx || {};
  if (!drill) return hookCore(text, base);
  // the requested move and the source title travel into the core as private fields
  const core = { ...base, _drill: true, _source: String(drill.source || ''), _move: HOOK_TYPES[drill.move] ? drill.move : '' };
  const full = hookCore(text, core, true);
  const spans = drillPlaceholders(text, base, drill.source || '');
  const halvedSpans = spans.slice(1);
  if (!spans.length || !full.out.dims || full.out.score === 0) return { ...full.out, drill: { full: full.out.score, bare: full.out.score, figures: [] } };
  const zh = full.out.lang === 'zh';
  if (!halvedSpans.length) return { ...full.out, drill: { full: full.out.score, bare: full.out.score, figures: spans.map((x) => x.text), halved: [] } };
  // bare: the better of the line with the extra figures neutralised and the line with them deleted
  let nText = String(text), dText = String(text);
  for (const x of halvedSpans.slice().sort((a, b) => b.index - a.index)) {
    nText = nText.slice(0, x.index) + 'N' + nText.slice(x.index + x.len);
    dText = (dText.slice(0, x.index) + dText.slice(x.index + x.text.length)).replace(/\s{2,}/g, ' ').replace(/\s+([.,!?;:)])/g, '$1');
  }
  const bareN = hookCore(nText, { ...core, _fitChars: full.out.stats.chars }, true).out;
  const bareD = hookCore(dText, core, true).out;
  const bare = bareD.score > bareN.score ? bareD : bareN;
  // extra figures never cost anything: the final score is never below the line without them
  const avg = round((full.out.score + bare.score) / 2) >= bare.score;
  const dims = {};
  for (const k of Object.keys(full.out.dims)) dims[k] = avg ? round(((full.out.dims[k] || 0) + (bare.dims[k] || 0)) / 2) : bare.dims[k] || 0;
  const score = avg ? round((full.out.score + bare.score) / 2) : bare.score;
  const raw = avg ? round((full.out.raw + bare.raw) / 2) : bare.raw;
  const fin = full.finish(score, raw, dims);
  const why = { ...full.out.why, drill: avg
    ? (zh ? `练习里编的数字只算一半：带着它们 ${full.out.score} 分，去掉 ${bare.score} 分。` : `Made-up figures count half in a drill: ${full.out.score} with them, ${bare.score} without.`)
    : (zh ? `练习里只有第一个数字算分，其余的不加分也不扣分：带着它们 ${full.out.score} 分，去掉 ${bare.score} 分，按 ${bare.score} 算。` : `Only the first figure counts in a drill; the rest neither help nor hurt: ${full.out.score} with them, ${bare.score} without, so ${bare.score}.`) };
  return { ...full.out, score, grade: grade(score), dims, why, tips: fin.tips, tipKeys: fin.tipKeys, lever: fin.lever, drill: { full: full.out.score, bare: bare.score, figures: spans.map((x) => x.text), halved: halvedSpans.map((x) => x.text) } };
}
function hookCore(text, ctx = {}, internal = false) {
  const D = !!ctx._drill;
  const s = textStats(text);
  const zh = s.isCJK;
  const lang = zh ? 'zh' : 'en';
  const T = (en, cn) => (zh ? cn : en);
  const kind = ctx.kind || 'post';
  const spec = specFor(ctx.platform, kind) || DEFAULT_HOOK_SPEC;
  const limits = hookLimits(ctx.platform, kind, lang);
  const surface = surfaceOf(ctx.platform, kind);
  const n = ctx._fitChars || s.chars; // real characters — what a counter shows — against limits in the same unit
  const [lo, hi] = limits.ideal;
  // stats.words is a word-equivalent for CJK (2 字 ≈ 1 word) so "9 words or fewer" means ≤ 18 字.
  const stats = { chars: s.chars, words: zh ? ceil(s.chars / CJK_RULES.ziPerWord) : s.words, elen: s.elen, n, unit: limits.unit, short: zh ? s.chars <= 18 : s.words <= 9 };
  const meta = { lang, limits, stats, surface, onFormula: false };
  if (s.chars < 4) { const out0 = { score: 0, grade: 'D', dims: {}, why: {}, tips: [T('Write something first — even a bad first line beats a blank one.', '先写点什么——再烂的第一句也比空白强。')], tipKeys: ['blank'], stock: [], type: 'plain', labels: {}, ...meta }; return internal ? { out: out0, finish: () => ({ tips: out0.tips, lever: null }) } : out0; }
  const gib = looksGibberish(s);
  const label = (spec.hookLabel || 'hook').split('(')[0].trim().toLowerCase();
  const cls = classify(s.t);
  let type = cls.type;
  // ctx.fixedMove: the round asked for one move (ctx.drill.move, or the card's formulaType). Tips stay inside it.
  const fixed = ctx.fixedMove && HOOK_TYPES[ctx._move || ctx.formulaType] ? (ctx._move || ctx.formulaType) : '';
  const formula = ctx.formulaType || fixed;
  if (formula && HOOK_TYPES[formula] && hookTypeMatches(s.t, formula)) { type = formula; meta.onFormula = true; }
  const f = hookFeatures(s, ctx, surface);
  const why = {};
  const seenN = new Map();
  for (const x of Array.isArray(ctx.seenTips) ? ctx.seenTips : []) { const k = tipFamilyKey(x); seenN.set(k, (seenN.get(k) || 0) + 1); }
  // pick the wording of a frequent tip by how often it was already shown: [first, second, third (shortest)]
  const vary = (key, variants) => { const v = variants[Math.min(2, seenN.get(key) || 0)]; return T(v[0], v[1]); };
  const evq = (rx) => { const m = rx && rx.exec(f.t); return m ? clip(own(f.raw, m[0].trim().replace(/^[.!?;:—–,\s]+/, '')), 28) : ''; };
  const typeEv = clip(cls.evidence && cls.evidence !== '?' ? cls.evidence : '', 28);
  const q = (x) => (x ? T(` (“${x}”)`, `（“${x}”）`) : '');
  const must = []; // tips that always show
  let longNote = ''; // over the sweet spot (not the limit): first only when length is the biggest lever, else last
  const byDim = {}; // one candidate tip per weak dimension

  // 1. fit
  const fit = fitScore(n, limits.ideal, limits.max);
  why.fit = T(`${n} chars; ${lo}–${hi} is the sweet spot, ${limits.max} the cut-off`, `${n} 字；最佳 ${lo}–${hi} 字，上限 ${limits.max} 字`);
  if (n > limits.max) must.push(T(`Over the limit for a ${label}: ${n} chars. It cuts off at ${limits.max}, and ${lo}–${hi} is the sweet spot. Lose at least ${n - limits.max}.`, `超出上限：现在 ${n} 字，这里最多 ${limits.max} 字（最佳 ${lo}–${hi} 字），至少删 ${n - limits.max} 字。`));
  else if (n > hi) {
    const cutWhat = f.sentences >= 3 ? 'Drop the weakest sentence.' : /[()（）]/.test(f.raw) && !SINGLE_OUT_RX.test((/[(（]([^)）]*)[)）]/.exec(f.raw) || ['', ''])[1].toLowerCase()) ? 'The bracket can go.' : 'Cut the wind-up before the first concrete word.';
    const firstWords = clip(f.raw.split(/\s+/).slice(0, 4).join(' '), 30);
    longNote = vary('long', [
      [`Long for a ${label}: ${n} chars; ${lo}–${hi} is the sweet spot here. ${cutWhat}`, `偏长：现在 ${n} 字，最佳 ${lo}–${hi} 字。${f.sentences >= 3 ? '删掉最弱的那一句。' : '把铺垫删掉，从第一个具体的词开始。'}`],
      [`Still long: ${n} chars against ${lo}–${hi}. Does “${firstWords}” need to be there, or can the line start later?`, `还是偏长：${n} 字，最佳 ${lo}–${hi} 字。“${clip(f.raw, 8)}”这几个字能删吗？`],
      [`Trim it: ${n - hi}+ chars over.`, `再删一点：多了 ${n - hi} 字以上。`],
    ]);
  }
  else if (fit < 75) byDim.fit = T(`Short: ${n} chars. You have room up to ${hi} — spend it on one concrete detail.`, `偏短：现在 ${n} 字，可以写到 ${hi} 字——多出来的字留给一个具体细节。`);

  // 2. specificity
  let sp = 24;
  const spWhy = [];
  // one token, one credit: a calendar year counts once, as the moment, not again as a number
  const yearOnly = f.nums.length > 0 && !f.numWord && f.nums.every((x) => /^(?:19|20)\d\d$/.test(x) && f.moment.some((m) => m.includes(x)));
  if (f.hasNumber && !yearOnly) { sp += 24; spWhy.push(T(`a number (${f.nums[0] || f.numWord})`, `有数字（${f.nums[0] || f.numWord}）`)); }
  if (f.money.length || f.time.length || f.pct.length || f.deg.length) { sp += 12; spWhy.push(T(`a unit (${f.figure})`, `带单位（${f.figure}）`)); } else if (f.counted.length) sp += 6;
  if (f.nums.length >= 2) sp += 6;
  const named = f.proper.length + f.quoted.length;
  if (named) { sp += named >= 2 ? 14 : 10; spWhy.push(T(`a named thing (${clip(f.proper[0] || f.quoted[0], 24)})`, `有专名/引语（${clip(f.proper[0] || f.quoted[0], 12)}）`)); }
  if (f.kin) { sp += 12; spWhy.push(T(`a real person (${f.kin})`, `有具体的人（${f.kin}）`)); }
  const acted = PAST.test(f.t) || !!f.kinAct;
  if ((f.moment.length && acted && (f.proper.length || f.scene.length || f.kin)) || (f.kinAct && (f.proper.length || f.scene.length))) { sp += 8; spWhy.push(f.moment.length ? T(`a scene: when, what happened (“${f.moment[0].trim()}”)`, `有场景：什么时候、发生了什么（“${f.moment[0].trim()}”）`) : T(`a scene: who did what (“${clip(f.kinAct || f.scene[0] || '', 28)}”)`, `有场景：谁、做了什么（“${clip(f.kinAct || f.scene[0] || '', 14)}”）`)); }
  if (f.scene.length && (type === 'story' || f.moment.length || acted)) { sp += Math.min(16, f.scene.length * 6) + (f.moment.length ? 4 : 0); spWhy.push(T(`a scene you can see (${f.scene.slice(0, 2).join(', ')})`, `有画面（${f.scene.slice(0, 2).join('、')}）`)); }
  if (f.moment.length) { sp += 6; spWhy.push(T(`an exact moment (${f.moment[0].trim()})`, `具体时间（${f.moment[0].trim()}）`)); }
  if (f.ages.length) { sp += 6; spWhy.push(T(`an exact detail (${f.ages[0]})`, `具体细节（${f.ages[0]}）`)); }
  // a headline's precision is the craft: saying exactly what the piece will make clear, and naming its source
  const explains = surface === 'headline' && !stockPhrases(f.raw).length && (EXPLAIN_RX.test(f.t) || SETTLES_RX.test(f.t));
  if (explains) { sp += 12; const ex = ((EXPLAIN_RX.exec(f.t) || SETTLES_RX.exec(f.t) || [''])[0]).trim(); spWhy.push(T(`says exactly what the piece makes clear (“${clip(own(f.raw, ex), 30)}”)`, `说清了这篇讲明白什么（“${clip(own(f.raw, ex), 15)}”）`)); }
  if (surface === 'headline' && /\b(?:study|studies|trial|paper|survey|report|scan|test result|meta-analysis|data(?:set)?)\b/.test(f.t)) sp += 8;
  if (f.persona.length) { sp += 8; spWhy.push(T(`names who it is for (${f.persona[0]})`, `点名人群/品类（${f.persona.slice(0, 2).join('、')}）`)); }
  if (f.hasTopic) { sp += f.topicHits >= 2 ? 20 : f.topicHits === 1 ? 12 : 0; const tw = f.topicHits ? (s.wordList.find((w) => f.topicKeys.has(stem(w))) || [...f.topicKeys].find((b) => /[\u4e00-\u9fff]/.test(b) && f.raw.includes(b)) || '') : ''; spWhy.push(f.topicHits ? (tw ? T(`names the topic (“${tw}”)`, `点到了主题（“${tw}”）`) : T('names the topic', '点到了主题')) : T('never names the topic', '没出现主题词')); } else sp += 8;
  sp += Math.min(18, zh ? (f.zhContent >= 2 ? f.zhContent * 3 : 0) : (f.content.length >= 2 ? f.content.length * 3 : 0));
  if (ctx.platform === 'rednote' && f.keywordFirst) { sp += 10; spWhy.push(T(`keyword first (“${clip(f.head, 24)}”)`, `关键词前置（“${clip(f.head, 12)}”）`)); }
  if (f.vague.length) { sp -= Math.min(27, f.vague.length * 9); spWhy.push(T(`vague: “${f.vague.slice(0, 2).join('”, “')}”`, `虚词：“${f.vague.slice(0, 2).join('”“')}”`)); }
  sp = clamp(sp);
  why.specificity = joinCap(spWhy, T(', ', '，')) || T('no number, name or exact detail yet', '还没有数字、名称或具体细节');
  // Every tip is an action with a precondition: it is only offered when the line does not already do it.
  // inText: does the line already contain what a suggestion would add? eg: example phrases the line does not already use.
  const plainT = f.t.replace(/[-–—]/g, ' ');
  const inText = (phrase) => {
    if (CJK_RE.test(phrase)) return f.raw.includes(phrase);
    const ws = phrase.toLowerCase().replace(/[-–—]/g, ' ').replace(/[^a-z0-9\s]/g, '').split(/\s+/).filter((w) => w.length >= 4 && !STOP.has(w));
    return ws.some((w) => new RegExp(`\\b${w.slice(0, Math.max(4, w.length - 2))}`).test(plainT));
  };
  const eg = (pool, k = 3) => { const left = pool.filter((p) => !inText(p)); return left.length >= 2 ? left.slice(0, k) : null; };
  const act = {};
  act.fit = () => byDim.fit || null;
  // a brand or product already in the line is the named thing: "Maybelline mascara", 卡姿兰气垫
  const productName = (ZH_PRODUCT_RX.exec(f.raw) || EN_PRODUCT_RX.exec(f.raw) || [])[0] || '';
  const namedThing = f.proper.length + f.quoted.length + f.persona.length + (productName ? 1 : 0);
  act.specificity = () => {
    const topicWord = clip(String(ctx.topic || '').trim(), 24);
    if (f.vague.length) return T(`Swap the vague word${f.vague.length > 1 ? 's' : ''} (“${f.vague.slice(0, 2).join('”, “')}”) for the actual thing.`, `把“${f.vague.slice(0, 2).join('”“')}”这类虚词换成具体的东西。`);
    if (f.hasTopic && !f.topicHits) return T(`It never says what this is about${topicWord ? ` (“${topicWord}”)` : ''}. A stranger should get the subject in one read.`, `标题里没出现主题词${topicWord ? `（“${topicWord}”）` : ''}，陌生人一眼看不出在讲什么。`);
    if (D) { // a drill: any figure typed against the clock is invented, so offer the next-best lever instead
      if (!namedThing) { const nn = f.content.slice().sort((a, b) => b.length - a.length)[0]; return vary('name_thing', [
        ['Name the thing — the tool, the brand, the person, the place. A name is the exact detail you do not have to invent.', '点名：工具、牌子、人或地点。名字是不用编的那个确切细节。'],
        [`Which one, exactly?${nn ? ` “${nn}” could be anyone's —` : ''} the brand, the game, the person or the place makes it yours.`, `到底是哪一个？${nn ? `“${nn}”谁都能写——` : ''}牌子、名字或地点才让它成为你的。`],
        ['Say which one: a name.', '说出是哪个：一个名字。'],
      ]); }
      if (!f.scene.length && !f.moment.length && type === 'story') return T('Pin the moment or the scene the reader can see: “the night before launch”, “in the checkout line”.', '钉住一个看得见的时刻或画面：“上线前一晚”“排队结账的时候”。');
      return null;
    }
    // "for a week", "a month", "half the budget" already say how long or how much
    const hasQty = f.money.length || f.time.length || f.pct.length || f.deg.length;
    // a person and what happened to them is exact without a digit: offer the moment, never a figure
    if (!hasQty && (f.kinAct || f.conseq)) return f.moment.length ? null : T('Pin the moment: “the night before launch”, “at 2 a.m.”, “the day he retired”. A when makes the scene real.', '钉住时间：“上线前一晚”“凌晨2点”“他退休那天”。有了时间，画面才真。');
    if (!f.hasNumber && !hasQty) return kind === 'article'
      ? (namedThing ? T('Size it or source it: which study, how many people, what year. Exact beats clever.', '给它一个量或出处：哪项研究、多少人、哪一年。准确比花哨有用。')
        : T('Give the headline one exact detail — a figure, a year, a place, a name. Exact beats clever.', '给标题一个确切细节：数字、年份、地点或名字。准确比花哨有用。'))
      : type === 'story' ? T('Pin the moment down: a time, a count, a price. “At 2 a.m.” beats “late one night”.', '把场景钉死：几点、几次、多少钱。“凌晨2点”比“有天晚上”强。')
        : type === 'how_to' ? T('Put a number on the promise: how fast, how cheap, how many steps?', '给承诺加个数：多快、多便宜、几步？')
          : vary('no_number', [
            ['No number in it yet. How many, how long, how much? One figure makes the claim checkable.', '还没有数字。多少钱、几天、几个小时？一个具体数字就让标题可信。'],
            [`How many, how long or how much? “${clip(f.raw, 36)}” has no figure a reader could check.`, `多少钱、几天、几个？“${clip(f.raw, 18)}”里没有一个能核对的数字。`],
            ['One figure would make it checkable.', '一个数字就够了。'],
          ]);
    if (ctx.platform === 'rednote' && !f.keywordFirst) return T('Put the search keyword in the first few words — on RedNote a title is found before it is clicked.', '把搜索词（品类/人群，如“油皮底妆”）放进前 8 个字——小红书标题先被搜到，再被点开。');
    if (!f.money.length && !f.time.length && !f.pct.length && !f.deg.length && !f.counted.length && f.nums[0]) return T(`Give “${f.nums[0]}” a unit — dollars, days, percent, a count of something. A bare number is hard to picture.`, `给“${f.nums[0]}”加上单位：块、天、百分比，或者“几样什么”。光有数字不好想象。`);
    if (!namedThing) {
      if (zh) return '数字有了，再点名人群或品类（油皮、学生党、某个牌子），让这句话只能是你写的。';
      const generic = /\b(tools?|apps?|software|platforms?|products?|courses?|books?|games?|databases?|frameworks?|librar(?:y|ies)|models?|brands?|compan(?:y|ies)|services?|plugins?|editors?|supplements?)\b/.exec(f.t);
      return generic ? `Name the ${generic[0]}. “${generic[0]}” could be anyone's; the actual name makes the line yours and searchable.` : null;
    }
    return null;
  };

  // 3. curiosity — specific open loops beat stock phrases; stacking has diminishing returns
  const cur = curiositySignals(f, s, type, surface, ctx.platform);
  const describe = (x) => {
    const ev = x.ev ? own(f.raw, x.ev) : '';
    return ({
      stock: T(`stock phrase “${ev}” (low credit)`, `套路句“${ev}”（加分少）`), question: T('asks a question', '用了问句'),
      referent: T(`points at something held back (“${ev}”)`, `点出一件留着没说的事（“${ev}”）`), referent2: T(`and another (“${ev}”)`, `还有“${ev}”`),
      explain: T(`an honest open loop: says what it will make clear (“${ev}”)`, `坦诚的悬念：说了要讲清什么（“${ev}”）`),
      payoff: T(`promises a payoff (“${ev}”)`, `承诺了回报（“${ev}”）`), figure: T(`a figure that begs “how?” (${ev})`, `让人想问“怎么做到的”（${ev}）`),
      absolute: T(`an absolute (“${ev}”): a claim to defend, not a loop`, `绝对化说法（“${ev}”）：是要证明的断言，不是悬念`),
      punchline: T(`a turn that reverses the setup (“${clip(ev, 60)}”)`, `结尾反转了开头的目标（“${clip(ev, 30)}”）`),
      reversal: T(`refuses the obvious reading and holds back the real one (“${ev}”)`, `否定了想当然的解读，真正的答案留着没说（“${ev}”）`), aftermath: T(`an outcome that makes them want the backstory (“${ev}”)`, `一个让人想知道前因的结果（“${ev}”）`), human: T(`a real person doing something you want the story of (“${ev}”)`, `一个真实的人做了让人想听下去的事（“${ev}”）`), jab: T(`a jab that dares them to disagree (“${ev}”)`, `直接戳观众，逼人反驳（“${ev}”）`),
      unknown: T(`something most people miss (“${ev}”)`, `多数人不知道的事（“${ev}”）`), turn: ev ? T(`a turn or contrast (“${ev}”)`, `有转折/对比（“${ev}”）`) : T('takes a side against the usual view', '和常见看法唱反调'), cliff: T(`stops on the feeling, not the outcome (“${ev}”)`, `停在情绪上，没说结果（“${ev}”）`),
      wh: T('promises the how or why', '承诺讲清怎么做/为什么'), gap: T(`two numbers to compare (${x.ev})`, `两个数字形成对比（${x.ev}）`), shape: T('a two-part setup', '两段式结构'),
      pointing: T('points at one specific thing', '指向一个具体的东西'), shift: T(`something is changing (“${ev}”)`, `事情正在变化（“${ev}”）`), charge: T(`a charged word (“${ev}”)`, `有情绪词（“${ev}”）`),
      list: T('a counted list', '数字清单'), scene: T('opens mid-story', '从故事中间开场'), alarm: T('a warning', '警告'), claim: T('a claim to prove', '一个要证明的断言'),
      address: T('speaks to someone directly', '直接叫住了人'), result: T('a result to explain', '一个需要解释的结果'), subject: T('a clear subject with a concrete detail', '主题清楚，带具体细节'), keyword_first: T('search keyword up front', '关键词前置'),
    })[x.id];
  };
  why.curiosity = cur.sig.filter((x) => x.id !== 'opener' && (x.id !== 'absolute' || cur.absOnly)).slice(0, 3).map(describe).filter(Boolean).join(T('; ', '；')) || T('nothing is held back or promised yet', '没有留白，也没有承诺看完能得到什么');
  const loopSig = cur.sig.find((x) => x.id === 'referent' && x.ev);
  const paySig = cur.sig.find((x) => x.id === 'payoff' && x.ev);
  const hasSig = (id) => cur.sig.some((x) => x.id === id);
  const sentenceWith = (ev) => (s.sentences.find((x) => x.toLowerCase().includes(String(ev).toLowerCase().trim())) || f.raw).toLowerCase();
  const payQualified = !!cur.payQualified;
  act.curiosity = () => {
    if (cur.absOnly) { const ab = own(f.raw, cur.sig.find((x) => x.id === 'absolute').ev); return D ? T(`“${ab}” is an absolute, and on its own nobody can check it. Make it defensible: name the case you saw, or point at the thing itself (“the boring check”, “the one flag”).`, `“${ab}”是绝对化的说法，单靠它没人能核实。让它站得住：说出你见过的那个例子，或者直接指向那个东西。`) : T(`“${ab}” is an absolute, and on its own nobody can check it. Make it defensible: what you counted (“9 of the 40 repos I audited”), or point at the thing itself (“the boring check”, “the one flag”).`, `“${ab}”是绝对化的说法，单靠它没人能核实。让它站得住：说出你数过什么（“我查的40个里有9个”），或者直接指向那个东西。`); }
    if (f.looseCloser) return T(`“${f.looseCloser}” is a stock closer here: nothing before it is broken or missing, so it has nothing to pay off. End on the most surprising detail of what you did instead.`, `“${f.looseCloser}”在这里是万能结尾：前面没有任何问题，它就没有东西可回答。用你做的事里最意外的那个细节收尾。`);
    if (cur.stock.length && (cur.score < 70 || cur.stock.length > 1 || !cur.specificLoop)) {
      const st = own(f.raw, cur.stock[0]);
      const kinds = eg(zh ? ['尴尬', '便宜', '只差一步', '免费', '被省掉的那一步'] : ['embarrassing', 'boring', 'one line long', 'free', 'a default setting']);
      if (/^(?:the (?:real )?reason|原因)/.test(cur.stock[0].trim())) return T(`“${st}” is a stock closer — it fits any hook, so it promises nothing. Point at the actual thing instead: what the reason touches (“one config flag”, “a $12 cable”, “my own spreadsheet”).`, `“${st}”是万能结尾，安在哪句后面都行，所以什么也没承诺。直接指向那个具体的东西：“一瓶卸妆油”“被我省掉的那一步”。`);
      return kinds ? T(`“${st}” is a stock line — readers have scrolled past it a thousand times. Say what kind of ${/reason/.test(cur.stock[0]) ? 'reason' : 'thing'} it is: ${kinds.join('? ')}?`, `“${st}”是被用烂的套路句。直接说是哪种情况：${kinds.join('？')}？`)
        : T(`“${st}” is a stock line. Cut it and end on your most concrete detail instead.`, `“${st}”是套路句。删掉它，用最具体的那个细节收尾。`);
    }
    // an honest explanatory loop ("what X actually means", "what X can and cannot tell you") is already the loop
    if (hasSig('explain')) return null;
    if (hasSig('aftermath')) return null; // the consequence is the hook; the backstory is what they stay for
    if (hasSig('punchline')) return null; // the turn is the loop: the reader wants to know how it went that wrong
    const human = cur.sig.find((x) => x.id === 'human');
    if (human) return T(`“${own(f.raw, human.ev)}” is the loop — they want to know why. One clause on what happened next would make them stay: what was said, what went wrong.`, `“${human.ev}”就是悬念——大家想知道为什么。再补半句后来发生了什么：说了什么、出了什么事。`);
    if (f.isQuestion) {
      return f.hasNumber || f.proper.length || f.quoted.length ? null
        : D ? T('The question is the loop — make it one only your piece can answer: add a name, or the thing that should not be true.', '问句本身就是悬念，再加一个只有你知道的细节：一个名字，或者一件“不该是这样”的事。')
        : T('The question is the loop — make it one only your piece can answer. Add the detail that makes it odd: a number, a name, the thing that should not be true.', '问句本身就是悬念，再加一个只有你知道的细节：数字、品名，或者一件“不该是这样”的事。');
    }
    if (loopSig) {
      const ev = own(f.raw, loopSig.ev);
      if (/\d|\bthe rest\b|\bexcept\b|\ball but\b|\bexception\b/.test(loopSig.ev) || QUAL_ADJ.test(loopSig.ev) || QUAL_ADJ.test(sentenceWith(loopSig.ev))) return null;
      const kinds = eg(zh ? ['最便宜的那样', '只差一步', '没人提过的那件事', '尴尬的那个'] : ['embarrassing', 'boring', 'one line long', 'free', 'the cheapest one', 'a default setting']);
      return kinds ? T(`“${ev}” is your open loop. Say what kind it is — ${kinds.join(', ')}? One adjective makes it yours.`, `“${ev}”是你的悬念。说出它是哪一种：${kinds.join('、')}？加一个限定词就够了。`) : null;
    }
    if (paySig) {
      const ev = own(f.raw, paySig.ev);
      if (payQualified) return null;
      const shapes = eg(zh ? ['3步', '一张对比图', '一份清单', '花了多少钱'] : ['three steps', 'one rule', 'a checklist', 'the receipts', 'a before and after']);
      return shapes ? T(`“${ev}” promises a payoff but not its shape. Say what they get: ${shapes.join(', ')}?`, `“${ev}”承诺了回报，但没说是什么形状：${shapes.join('、')}？`) : null;
    }
    if (hasSig('wh') && D) return namedThing ? null : T('You promise the how or why. Name the thing it is about — the tool, the place, the person.', '承诺了“怎么做/为什么”，再点名它讲的是哪个东西：工具、地方或人。');
    if (hasSig('wh')) return f.hasNumber ? null : T('You promise the how or why. Add the number that makes it worth the click: how long, how many, how much.', '承诺了“怎么做/为什么”，再加一个数字让它值得点：多久、几步、多少钱。');
    // nothing is held back yet
    if (type === 'story') { const lastBit = clip((s.sentences[s.sentences.length - 1] || f.raw).split(/,\s*|\band\b/).pop().trim(), 36); return hasSig('cliff') ? null : vary('stop_beat', [
      ['Stop one beat earlier. End before the outcome so they have to read on to get it.', '少说半句：停在结果之前，让人想看后续。'],
      [`Cut the last beat: “${lastBit}” gives away how it ends. Stop just before it.`, `删掉最后一拍：“${clip(lastBit, 18)}”把结局说了。停在它前面。`],
      ['End before the outcome.', '停在结果之前。'],
    ]); }
    if (type === 'number_list' && SINGLE_OUT_RX.test(f.raw.toLowerCase())) return null; // the line already singles one item out: that is the tease
    if (type === 'number_list' && D) return T('Tease one item so the list has a reason to be read: “…the last one cost me the launch.”', '点名其中一样吊胃口：“最后一样差点让我翻车”。');
    if (type === 'number_list') return T('Tease one item so the list has a reason to be read: “…number 3 cost me a week.”', '点名其中一样吊胃口：“第3样后悔没早买”。');
    if (type === 'how_to') {
      if (/\bwithout\b|\beven if\b|不用|也能/.test(f.t)) return null;
      if (D) return T('Add the constraint that makes it surprising: what it works without, or what you skipped.', '加一个反常的限制条件：不用什么也能做到，或者省掉了哪一步。');
      return f.amount ? T(`You promise the result and the ${f.amount}. Now add the catch that makes it surprising — what you skip, or what it works without.`, `结果和“${f.amount}”都有了，再加一个让人意外的条件：省掉了什么、不用什么也能做到。`)
        : T('Add the constraint that makes it surprising: what it works without, how little time it takes, or on what budget.', '加一个反常的限制条件：不用什么、多短时间、多少预算。');
    }
    if (type === 'warning') {
      if (f.loss.length && (f.money.length || f.time.length || f.pct.length)) return /\bfix\b|解决|办法/.test(f.t) ? null : T('The cost is on the page. Now tease the fix without giving it — how small it is, or how long it takes.', '代价写出来了。再吊一下解决办法的胃口：有多简单、要多久，但先别说是什么。');
      return T('Name what it is quietly costing them — and hold back the fix.', '说清它正在让读者亏什么，解决办法留到正文。');
    }
    if (type === 'callout' && (f.counted.length || /这\d|这几/.test(f.raw))) return null;
    if (type === 'callout') return T('You have their attention; now give them a reason to stay: what will they have by the end?', '已经叫住人了，再给一个留下来的理由：看完能得到什么？');
    if (type === 'contrarian') return T('You picked a side — now hint at your evidence: what did you see that everyone else missed?', '立场有了，再露一点证据：你看到了什么别人没看到的？');
    if (type === 'bold_claim' && D) return T('A big claim wants a “because”. Hint at the proof: what it survived, who it beat.', '断言需要一个“凭什么”。透露一点依据：它扛过了什么、赢过了谁。');
    if (type === 'bold_claim') return T('A big claim wants a “because”. Hint at the proof: how many you tested, what it survived.', '断言需要一个“凭什么”。透露一点依据：测了几款、撑过了什么。');
    if (f.figure && /\d/.test(f.figure) && kind !== 'article') {
      const ex = eg(zh ? (D ? ['有件事没人告诉过油皮', '只差一步', '被我省掉的那一步'] : ['第3样才19', '有件事没人告诉过油皮', '只差一步']) : (D ? ['the fix was one line', 'one setting did it', 'one flag nobody reads'] : ['the fix was one line', 'number 3 fooled me for a week', 'one setting did it']));
      return T(`You give the figure (${f.figure}). Now hold one thing back and point at it${ex ? `: “${ex.slice(0, 2).join('”, “')}”` : ''}.`, `数字给了（${f.figure}），再留一样不说并指给读者看${ex ? `：比如“${ex.slice(0, 2).join('”“')}”` : ''}。`);
    }
    if (surface !== 'feed' && SETTLES_RX.test(f.t)) return null;
    if (surface !== 'feed') return T('Tell the reader what they will know by the end — what the piece settles, measures or rules out.', '告诉读者看完能知道什么：这篇讲清了什么、测了什么、排除了什么。');
    if (hasSig('unknown') || hasSig('turn')) return null;
    return T('Nothing is held back yet. Promise a specific payoff or point at the detail they do not know yet.', '现在没有留白。承诺一个具体回报（“附清单”“实测对比”），或者点出读者还不知道的那个细节。');
  };

  // 4. stakes — what is won, lost or risked, and for whom
  let stk = 26;
  const stWhy = [];
  // "we/us/our" in a headline or title includes the reader; in a feed post it is usually the writer's own team
  const weReader = f.we && surface !== 'feed';
  if (f.you && f.me) stk += 18; else if (f.you || weReader) stk += 14; else if (f.me) stk += 10; else if (surface !== 'feed') stk += 10;
  const youWord = f.you ? ((/\b(?:you|your|you're|yours|you've|you'll|you'd)\b/.exec(f.t) || /你|姐妹|宝子|家人们/.exec(f.t) || ['you'])[0]) : '';
  if (f.you) stWhy.push(T(`the reader is in it (“${youWord}”)`, `有“${youWord}”`));
  else if (weReader) stWhy.push(T(`the reader is included (“${f.meWord}”)`, `把读者算进来了（“${f.meWord}”）`));
  else if (f.me) stWhy.push(T(`you are in it (“${(new RegExp(`\\b${f.meWord}\\b`, 'i').exec(f.raw) || [f.meWord])[0]}”)`, `有“${f.meWord}”`));
  if (f.jab) { stk += 16; stWhy.push(T(`a jab at the viewer (“${own(f.raw, f.jab)}”)`, `直接戳观众（“${f.jab}”）`)); }
  const lg = f.loss.length ? f.loss : f.gain;
  if (f.loss.length) stk += 22; else if (f.gain.length) stk += 18;
  if (f.loss.length + f.gain.length >= 2) stk += 6;
  if (lg.length) stWhy.push(T(`something ${f.loss.length ? 'lost or at risk' : 'gained'} (“${lg[0]}”)`, `${f.loss.length ? '有代价/风险' : '有好处'}（“${lg[0]}”）`));
  const amount = f.amount;
  if (f.money.length) stk += 16; else if (f.time.length || f.pct.length) stk += 8; else if (f.counted.length && lg.length) stk += 6;
  if (amount) stWhy.push(T(`an amount (${amount})`, `有量（${amount}）`));
  if (f.emo.length) { stk += 14 + (f.emo.length > 1 ? 6 : 0); stWhy.push(T(`feeling (“${f.emo[0]}”)`, `有情绪（“${f.emo[0]}”）`)); }
  if (/\bfrom\b[^.?!]*?(?:\d|\bzero\b)[^.?!]*?\bto\b[^.?!]*?\d|→|->|\bvs\.?\b|\binstead of\b|从.+到|对比|vs/.test(f.t)) stk += 8;
  if (type === 'callout' || f.persona.length || new RegExp(`\\b(?:for|to) (?:anyone|every|people|new|${GROUPS})`).test(f.t)) { stk += 10; const who = f.persona[0] || evq(new RegExp(`\\b(?:for|to) (?:anyone|every|people|new|${GROUPS})\\w*`)) || typeEv; stWhy.push(T('names who it is for', '点名了人群') + q(who)); }
  if (ABS_RX.test(f.t)) stk += 8;
  if (type === 'warning' || URGENT_RX.test(f.t)) { stk += 10; stWhy.push(T('urgency', '有紧迫感') + q(evq(URGENT_RX) || typeEv)); }
  if (type === 'contrarian' || STANCE_RX.test(f.t)) { stk += 16; stWhy.push(T('takes a side', '有立场') + q(evq(STANCE_RX) || typeEv)); }
  if (REVERSAL_RX.test(f.t)) { stk += 12; stWhy.push(T('refuses the easy conclusion', '否定了想当然的结论') + q(evq(REVERSAL_RX))); }
  if (type === 'how_to' || type === 'result_first' || type === 'bold_claim') stk += 10;
  if (f.kinAct) { stk += RARE_RX.test(f.t) ? 26 : 18; stWhy.push(T(`someone in your life is in it (“${f.kinAct}”)`, `生活里的人卷进来了（“${f.kinAct}”）`)); } else if (f.kin) stk += 6;
  if (f.conseq) { stk += 18; stWhy.push(T(`a consequence (“${f.conseq}”)`, `有后果（“${f.conseq}”）`)); }
  if (f.punch) { stk += 20; stWhy.push(T(`the goal turned into its opposite (“${clip(f.punch, 44)}”)`, `目标变成了反面（“${clip(f.punch, 22)}”）`)); }
  if (type === 'story' && f.emo.length && f.scene.length) { stk += 12; stWhy.push(T(`a consequence you can feel (“${f.emo[0]}”)`, `后果让人感同身受（“${f.emo[0]}”）`)); }
  if (type === 'question' && surface === 'feed') stk += 8;
  const bangs = (s.t.match(/[!！]/g) || []).length;
  if (bangs > 1) stk -= 10;
  const capsWords = s.wordList.filter((w) => w.length > 3 && w === w.toUpperCase() && /[A-Z]/.test(w)).length;
  if (capsWords > 2) stk -= 12;
  if (f.emo.length >= 3) stk -= 10;
  stk = clamp(stk);
  why.stakes = joinCap(stWhy, T(', ', '，')) || T('nothing is won, lost or risked yet', '还看不出得失');
  // Articles: the fifth meter is why it matters to the reader, and precision earns it as fully as alarm does.
  const article = kind === 'article';
  if (article) {
    let rel = 30;
    const rw = [];
    const ev = (rx) => own(f.raw, ((rx.exec(f.t) || [''])[0]).trim());
    if (f.you) { rel += 24; rw.push(T(`the reader is in it (“${youWord}”)`, `有“${youWord}”`)); }
    else if (weReader) { rel += 16; rw.push(T(`the reader is included (“${f.meWord}”)`, `把读者算进来了（“${f.meWord}”）`)); }
    else if (f.me) rel += 6;
    if (type === 'callout' || f.persona.length || new RegExp(`\\b(?:for|to) (?:anyone|every|people|new|${GROUPS})`).test(f.t)) { rel += 16; rw.push(T('names who it is for', '点名了读者是谁') + q(f.persona[0] || typeEv)); }
    if (DECIDE_RX.test(f.t)) { rel += 22; rw.push(T(`says what the reader will understand or be able to decide (“${clip(ev(DECIDE_RX), 40)}”)`, `说清了读者能弄懂或决定什么（“${clip(ev(DECIDE_RX), 20)}”）`)); }
    if (CONSEQ_RX.test(f.t)) { rel += 16; rw.push(T(`a consequence (“${clip(ev(CONSEQ_RX), 40)}”)`, `说了后果（“${clip(ev(CONSEQ_RX), 20)}”）`)); }
    if (SIZE_RX.test(f.t)) { rel += 14; rw.push(T(`names the size honestly (“${ev(SIZE_RX)}”)`, `如实说了有多大（“${ev(SIZE_RX)}”）`)); }
    if (lg.length) { rel += 12; rw.push(T(`something ${f.loss.length ? 'lost or at risk' : 'gained'} (“${lg[0]}”)`, `${f.loss.length ? '有代价/风险' : '有好处'}（“${lg[0]}”）`)); }
    if (amount) rel += 6;
    if (type === 'contrarian' || STANCE_RX.test(f.t)) { rel += 8; rw.push(T('takes a side', '有立场') + q(evq(STANCE_RX) || typeEv)); }
    else if (REVERSAL_RX.test(f.t)) { rel += 8; rw.push(T('refuses the easy conclusion', '否定了想当然的结论') + q(evq(REVERSAL_RX))); }
    if (bangs > 1) rel -= 10;
    if (capsWords > 2) rel -= 12;
    if (f.emo.length >= 3) rel -= 10;
    stk = clamp(rel);
    why.stakes = joinCap(rw, T(', ', '，')) || T('nothing says yet why it matters to the reader', '还看不出这对读者有什么关系');
  }
  const nicheStakes = NICHE_STAKES[ctx.niche] || null;
  act.stakes = () => {
    if (article) return stk >= 70 ? null : T('Say who this changes something for, or what the reader can decide after reading it: “what it means for your…”, “should you…”, “what it can and cannot tell you”.', '说清这件事改变了谁的什么，或者读者读完能决定什么：“对你的…意味着什么”“该不该…”“它能说明什么、不能说明什么”。');
    if (amount && !lg.length && CHANGE_RX.test(f.t) && !f.money.length && !f.time.length) return T(`You show the change (${amount}). Now say what it was worth — ${nicheStakes ? nicheStakes[1] : 'hours saved, money, a launch, a customer'}.`, `变化写出来了（${amount}）。再说它值什么：省了多少钱、多少时间，还是换来了什么结果。`);
    if (amount && !lg.length && (f.money.length || f.pct.length)) return vary('what_happened_amount', [
      [`What happened to ${theAmount(amount)}? Lost, saved, earned, wasted — say which.`, `${amount}怎么了？省了、亏了，还是白花了——说出来。`],
      [`“${amount}” is on the page — did you lose it, save it or earn it? One verb tells the reader why it matters.`, `“${amount}”是省了还是亏了？一个动词就说清它为什么重要。`],
      [`“${amount}”: lost, saved, earned or wasted?`, `“${amount}”：省、亏、赚、白花？`],
    ]);
    if (amount && !lg.length) return T(`What did ${theAmount(amount)} buy or cost? Say what changed because of it.`, `这${amount}换来了什么、花掉了什么？把变化说出来。`);
    if (lg.length && !amount && !f.counted.length && !f.hasNumber && !f.time.length && !f.money.length && D) return T(`“${own(f.raw, lg[0])}” — say what it cost or won in words: ${nicheStakes ? nicheStakes[1] : 'the launch, the client, the weekend'}.`, `“${lg[0]}”到什么程度？用话说出来：搞砸了上线、丢了客户，还是白忙一个周末。`);
    if (lg.length && !amount && !f.counted.length && !f.hasNumber && !f.time.length && !f.money.length) return T(`“${own(f.raw, lg[0])}” — how much? Put a figure on it: money, time or a count.`, `“${lg[0]}”到什么程度？给个量：多少钱、多少天、第几次。`);
    if (kind === 'article' && !f.you && !f.persona.length && !lg.length) return T('Say why it matters to the reader now: who is affected, or what decision it changes.', '说清为什么现在值得看：影响谁，或者会改变哪个决定。');
    if (surface === 'feed' && !f.you && !f.me && !f.persona.length && type !== 'callout') return vary('nobody_in', [
      [`Nobody is in “${clip(s.t, 44)}” yet. Whose problem is it — yours (“I…”) or the reader's (“you…”)?`, `“${clip(s.t, 22)}”里还没有人。这是谁的事——“我”踩的坑，还是“你”的问题？`],
      [`Who is this happening to in “${clip(s.t, 36)}”? Add an “I” or a “you”.`, `这件事发生在谁身上？“${clip(s.t, 18)}”里加一个“我”或“你”。`],
      ['Put a person in it: I or you.', '放一个人进去：我或你。'],
    ]);
    if (!lg.length && (f.kinAct || f.conseq || f.punch)) return null; // a person it happened to, what it caused, or a turn against the goal is the stake
    if (!lg.length) { const core = clip(f.content.slice().sort((a, b) => b.length - a.length)[0] || s.t, 30); return vary('nothing_won_lost', [
      [`Nothing is won or lost in “${clip(s.t, 44)}” yet. Name it — ${nicheStakes ? nicheStakes[0] : 'money, time, a result, a reputation'}.`, `“${clip(s.t, 22)}”里还看不出得失。说出来：省了什么、亏了什么、踩了什么雷。`],
      [`What does “${core}” cost or win? Say it in the line — ${nicheStakes ? nicheStakes[1] : 'the money, the hours, the result'}.`, `“${clip(core, 15)}”换来了什么、丢了什么？在这一句里说出来。`],
      [`Say what's at stake for “${clip(core, 20)}”.`, `说出得失。`],
    ]); }
    if (!f.you && !f.persona.length && surface === 'feed' && type !== 'story') return f.loss.length
      ? vary('reader_in', [
        [`“${own(f.raw, lg[0])}” is your stake so far. Put the reader in it: is this a mistake they are making right now?`, `“${lg[0]}”目前只是你自己的事。把读者放进来：他们是不是也正在踩这个坑？`],
        [`“${own(f.raw, lg[0])}” — could that be the reader's too? One “you” turns your story into their warning.`, `“${lg[0]}”也可能是读者的吗？加一个“你”，你的经历就成了他们的提醒。`],
        [`Make it the reader's: add “you”.`, `让它变成读者的事：加个“你”。`],
      ])
      : vary('reader_in', [
        [`“${own(f.raw, lg[0])}” is your win so far. Put the reader in it: are they still paying for this, in time or money?`, `“${lg[0]}”目前只是你自己的收获。把读者放进来：他们是不是还在为这件事花时间、花钱？`],
        [`“${own(f.raw, lg[0])}” — could that be the reader's too? Ask if they are still paying for it.`, `“${lg[0]}”也可能是读者的吗？问问他们是不是还在为它花钱。`],
        [`Make it the reader's: add “you”.`, `让它变成读者的事：加个“你”。`],
      ]);
    return null;
  };

  // 5. clarity
  let cla = 94;
  const claWhy = [];
  const longWords = s.wordList.filter((w) => w.replace(/[^a-z]/gi, '').length > 12).length;
  cla -= Math.min(24, longWords * 8);
  if (longWords) claWhy.push(T(`${longWords} very long word${longWords > 1 ? 's' : ''}`, `${longWords} 个超长词`));
  const commas = (s.t.match(/[,，、]/g) || []).length;
  if (commas > 2) { cla -= 8; claWhy.push(T(`${commas} commas`, `${commas} 个逗号`)); }
  if (/[()（）]/.test(s.t)) cla -= 5;
  if (/#\w/.test(s.t) && !/#\d/.test(s.t)) { cla -= 15; must.push(T('Keep hashtags out of the hook — they go in the package step.', '标题里别放 # 话题，留到发布信息那一步。')); }
  if (/https?:\/\//.test(s.t)) { cla -= 20; must.push(T('No links in the hook.', '标题里不要放链接。')); }
  const emoji = (s.t.match(/\p{Extended_Pictographic}/gu) || []).length;
  if (emoji > 2) cla -= 8;
  const longest = Math.max(0, ...s.sentences.map((x) => { const st = textStats(x); return zh ? st.chars / CJK_RULES.ziPerWord : st.words; }));
  if (longest > 24) { cla -= 12; claWhy.push(T('one overloaded sentence', '有一句太长')); }
  const cringe = found(f.t, CRINGE);
  if (cringe.length) { cla -= Math.min(36, cringe.length * 18); must.push(T(`Cut “${cringe[0].trim()}”. Start at the interesting part.`, `删掉“${cringe[0].trim()}”，直接从有意思的地方开始。`)); }
  // stuffing: many sentences, stock phrases and loaded words pulling in different directions
  const stuffed = (f.sentences >= 3 ? 1 : 0) + (cur.stock.length >= 2 ? 1 : cur.stock.length ? 0.5 : 0) + (f.emo.length >= 3 ? 1 : 0);
  if (f.sentences >= 3) { cla -= f.sentences >= 4 ? 16 : 10; claWhy.push(T(`${f.sentences} sentences`, `${f.sentences} 句`)); }
  if (cur.stock.length >= 2) cla -= 10;
  if (stuffed >= 1.5) must.push(T('It is doing too much — several sentences plus a stock phrase. Keep the clearest claim and one payoff; cut the rest.', '塞得太满了：好几句话再加套路句。只留最清楚的一个说法和一个看点。'));
  if (!zh && s.words <= 9 && f.sentences === 1 && !longWords) cla += 4;
  // stacked figures: a reader holds one or two; every figure past the second makes the line harder to take in
  const extraFigs = Math.max(0, f.figures - 2);
  if (extraFigs && !gib) {
    cla -= Math.min(36, 12 * extraFigs);
    claWhy.push(T(`${f.figures} separate figures`, `${f.figures} 个数字`));
    must.unshift(T(`I count ${f.figures} figures in one line. A reader holds one or two — keep the one that carries the claim and cut the rest.`, `这一句里有 ${f.figures} 个数字。读者一次只记得住一两个——留下撑起主张的那个，其余删掉。`));
  }
  if (gib) cla = 5;
  cla = clamp(cla);
  why.clarity = joinCap(claWhy, T(', ', '，')) || T('reads cleanly in one pass', '一眼能读完');

  const W = HOOK_WEIGHTS[surface];
  const dims = { fit, specificity: sp, curiosity: cur.score, stakes: stk, clarity: cla };
  let score = round(Object.keys(W).reduce((a, k) => a + dims[k] * W[k], 0));
  if (stuffed >= 1.5) score -= round(4 * stuffed);
  // a recognisable move, made cleanly and at full length, is craft in its own right
  const cleanMove = type !== 'plain' && !gib && cla >= 80 && stuffed < 1 && !cur.stock.length && (zh ? s.chars >= 10 : s.words >= 5);
  if (cleanMove) { score += 4; why.move = T(`+4 for a clean ${HOOK_TYPES[type].toLowerCase()} move`, `+4：${ZH_TYPE[type] || HOOK_TYPES[type]}这一招用得干净`); }
  const rawScore = clamp(score);
  const curved = curveHook(rawScore);
  score = curved;
  // a stock phrase is not a loop: a line whose only open loop is a stock phrase tops out at A 85
  const stockOnly = cur.stock.length > 0 && !cur.specificLoop;
  const stockCap = stockOnly && score > 85 ? score - 85 : 0;
  score -= stockCap;
  // past the second figure, each one costs points of its own (3 figures: −6, 4: −10, 5+: −14)
  const figCost = extraFigs && !gib ? Math.min(14, 2 + 4 * extraFigs) : 0;
  score -= figCost;
  // wear: each earlier use of the same stock phrase by this player costs 4 points (12 at most)
  const worn = ctx.worn && typeof ctx.worn === 'object' ? ctx.worn : {};
  const wornIds = cur.stockIds.filter((id) => Number(worn[id]) > 0);
  const wornCost = Math.min(12, wornIds.reduce((a, id) => a + 4 * Math.floor(Number(worn[id])), 0));
  score -= wornCost;
  if (wornIds.length) {
    const ph = own(f.raw, cur.stock[cur.stockIds.indexOf(wornIds[0])]).trim();
    const times = Math.floor(Number(worn[wornIds[0]]));
    why.worn = T(`“${ph}” is worn: you have used it ${times} time${times === 1 ? '' : 's'} before (−${wornCost})`, `“${ph}”已经用旧了：你之前用过 ${times} 次（−${wornCost}）`);
    must.push(T(`“${ph}” is worn — you have already used it ${times} time${times === 1 ? '' : 's'}, and your readers have seen it. Replace it with the one detail only this line has.`, `“${ph}”已经用旧了——你之前用过 ${times} 次，读者早就见过。换成只有这一句才有的那个细节。`));
  }
  if (gib) { score = Math.min(score, 22); must.unshift(T('That doesn\'t read like a sentence yet. Say it like you\'d say it to a friend.', '这还不像一句话。像跟朋友说话那样再写一遍。')); }
  if (s.words < 3 && !zh) score = Math.min(score, 45);
  score = clamp(score);

  act.clarity = () => {
    if (f.sentences >= 3) return T(`${f.sentences} sentences is one too many for a ${label}. Drop the weakest — usually the middle one.`, `${f.sentences} 句话对标题来说多了一句。删掉最弱的那句，通常是中间那句。`);
    if (longest > 24) return T('One sentence is doing too much. Split it or cut the middle.', '一句话塞得太满。拆成两句，或者删掉中间那截。');
    if (commas > 2) return T(`${commas} commas means one clause too many. Cut the clause that is not the claim or the payoff.`, `${commas} 个逗号，多了一截。删掉既不是主张、也不是看点的那一截。`);
    if (longWords) { const lw = s.wordList.find((w) => w.replace(/[^a-z]/gi, '').length > 12); return T(`Swap “${lw}” for a shorter word.`, `把“${lw}”换成更短的词。`); }
    return null;
  };

  // The total, explained: each meter's points, the adjustments, and the single biggest lever.
  const points = {}; for (const k of Object.keys(W)) points[k] = Math.round(dims[k] * W[k] * 10) / 10;
  const adjustments = [];
  if (cleanMove) adjustments.push({ id: 'move', points: 4, why: why.move });
  if (stuffed >= 1.5) adjustments.push({ id: 'stuffing', points: -round(4 * stuffed), why: T('several sentences plus a stock phrase or stacked emotion words', '好几句话再加套路句或堆叠的情绪词') });
  if (rawScore !== curved) adjustments.push({ id: 'curve', points: curved - rawScore, why: T(`grading curve (${rawScore} raw → ${curved})`, `评分曲线（原始 ${rawScore} → ${curved}）`) });
  if (figCost) adjustments.push({ id: 'figures', points: -figCost, why: T(`${f.figures} separate figures: a reader holds one or two`, `${f.figures} 个数字：读者只记得住一两个`) });
  if (stockCap) adjustments.push({ id: 'stock', points: -stockCap, why: T('the only open loop is a stock phrase: tops out at 85', '唯一的悬念是套路句：最高 85 分') });
  if (wornCost) adjustments.push({ id: 'worn', points: -wornCost, why: why.worn });
  why.total = T(`meters ${round(Object.values(points).reduce((a, b) => a + b, 0))}${adjustments.map((a) => ` ${a.points >= 0 ? '+' : '−'} ${Math.abs(a.points)} ${a.id}`).join('')} = ${score}`, `各项合计 ${round(Object.values(points).reduce((a, b) => a + b, 0))}${adjustments.map((a) => ` ${a.points >= 0 ? '+' : '−'} ${Math.abs(a.points)}（${({ move: '招式', stuffing: '堆砌', curve: '曲线', stock: '套路句', worn: '用旧了', figures: '数字太多' })[a.id]}）`).join('')} = ${score}`);

  const capped = gib || (s.words < 3 && !zh);
  const actions = {};
  if (!capped) for (const k of Object.keys(dims)) { const a = act[k](); if (a) actions[k] = a; }
  const target = (v) => (v < 60 ? 75 : v < 80 ? 90 : 100);
  const dl = (k) => (article && k === 'stakes' ? T('why it matters', '为什么重要') : DIM_LABEL[k][zh ? 1 : 0]);
  const TOPS = {
    fit: T('a different length', '调整长度'),
    specificity: D ? T('a second exact detail that is true — a name or a scene, not another figure', '再加一个真实的确切细节——名字或画面，而不是再加一个数字') : T('a second exact detail that is true — a name next to the number', '再加一个真实的确切细节（数字旁边的名字）'),
    curiosity: T('a sharper open loop, which means a different sentence rather than a patch', '更尖锐的悬念——那得换一句话，而不是打补丁'),
    stakes: article ? T('a clearer reason it matters to the reader — who it changes something for', '更清楚地说出它和读者的关系——改变了谁的什么') : T('higher stakes — a bigger loss or win, or the reader\'s own', '更大的得失，或者读者自己的得失'),
    clarity: T('fewer words', '更少的字'),
  };
  const moveOf = fixed || type;
  const moveName = zh ? (ZH_TYPE[moveOf] || HOOK_TYPES[moveOf]) : HOOK_TYPES[moveOf].toLowerCase();
  // the shape that would score higher on a meter this one tops out on, and why, in one clause
  const BETTER = {
    curiosity: type === 'curiosity' || type === 'result_first' ? ['question', T('a question the reader has to answer for themselves keeps the loop open', '一个读者得自己回答的问题能把悬念一直吊着')] : ['curiosity', T('holding back one concrete detail ("…one setting almost nobody changes") opens a loop this shape cannot', '留住一个具体细节不说（“…一个几乎没人改的设置”）能打开这个句式打不开的悬念')],
    stakes: type === 'warning' ? ['callout', T('naming exactly who is losing puts the reader on the line', '点名到底是谁在吃亏，读者就站到了台面上')] : ['warning', T('a warning puts the reader\'s own loss on the line', '警告把读者自己的损失摆上了台面')],
    specificity: type === 'result_first' ? ['story', T('a story opens on a scene with a when, a who and a what', '故事开场自带时间、人物和事件')] : ['result_first', T('a result first puts a figure or a name in the first words', '结果先行把数字或名字放在最前面')],
    fit: ['bold_claim', T('one short claim has nothing to unpack', '一句短断言没有需要拆开的东西')],
    clarity: ['bold_claim', T('one short claim has nothing to unpack', '一句短断言没有需要拆开的东西')],
  };
  // what would raise the ceiling inside the same move (another move is named only when ctx.suggestMove === true)
  const RAISE = {
    curiosity: T('hold back one concrete detail and point at it', '留住一个具体细节，并指给读者看'),
    specificity: T('a name or a scene next to what is already there', '在已有内容旁边加一个名字或画面'),
    stakes: T('put the reader\'s own loss or win in it', '把读者自己的得失放进去'),
    fit: T('the same move in fewer words', '同一招，用更少的字'),
    clarity: T('the same move in fewer words', '同一招，用更少的字'),
  };
  const better = (dim) => { if (fixed) return ''; if (ctx.suggestMove !== true) return RAISE[dim] ? T(` A sharper ${moveName} line would score higher: ${RAISE[dim]}.`, `更尖锐的“${moveName}”写法会更高：${RAISE[dim]}。`) : ''; const b = BETTER[dim]; if (!b || b[0] === type) return ''; const nm = zh ? (ZH_TYPE[b[0]] || HOOK_TYPES[b[0]]) : HOOK_TYPES[b[0]].toLowerCase(); return T(` A ${nm} line would score higher: ${b[1]}.`, `换成“${nm}”会更高：${b[1]}。`); };
  // Tips and the lever, for a given total. A drill calls this again with the averaged total.
  const finish = (score, rawScore, dims) => {
    const gainOf = (k) => (dims[k] >= 100 ? 0 : curveHook(clamp(rawScore + W[k] * (target(dims[k]) - dims[k]))) - curveHook(rawScore));
    const comboGain = (keys) => curveHook(clamp(rawScore + keys.reduce((a, k) => a + (dims[k] >= 100 ? 0 : W[k] * (target(dims[k]) - dims[k])), 0))) - curveHook(rawScore);
    const byGain = (keys) => keys.slice().sort((a, b) => gainOf(b) - gainOf(a) || dims[a] - dims[b]);
    const open = Object.keys(dims).filter((k) => dims[k] < 100);
    const leverDim = byGain(open.filter((k) => actions[k]))[0] || byGain(open)[0] || null;
    const lever = leverDim && !capped ? { dim: leverDim, from: dims[leverDim], to: target(dims[leverDim]), gain: gainOf(leverDim), topsOut: !actions[leverDim] } : null;
    const nextGrade = score >= 91 ? null : score >= 80 ? ['S', 91] : score >= 68 ? ['A', 80] : score >= 55 ? ['B', 68] : ['C', 55];
    const gap = nextGrade ? nextGrade[1] - score : 0;
    const near = nextGrade && gap <= 3 ? T(`${gap} point${gap === 1 ? '' : 's'} from ${nextGrade[0]}. `, `离 ${nextGrade[0]} 只差 ${gap} 分。`) : '';
    const limit = score >= 68 ? 2 : 3;
    let tips = [...must];
    if (score < 91 && lever && !gib) {
      if (lever.topsOut && fixed) tips.push(T(`${near}At its ceiling for a ${moveName} line.`, `${near}这一句的“${moveName}”写法已经到顶了。`));
      else if (lever.topsOut) tips.push(T(`${near}This shape tops out here: every concrete fix is already in the line. The last points only come from ${TOPS[lever.dim]}.${better(lever.dim)}`, `${near}这个句式的上限就在这里：能做的具体改动都已经在句子里了。最后几分只能来自${TOPS[lever.dim]}。${better(lever.dim)}`));
      else if (lever.gain >= 2 && lever.gain >= gap) tips.push(`${near}${actions[lever.dim]}${T(` (Biggest lever: ${dl(lever.dim)} ${lever.from} → ${lever.to} is worth about +${lever.gain}.)`, `（最大的提升空间：${dl(lever.dim)} ${lever.from} → ${lever.to}，约 +${lever.gain} 分。）`)}`);
      else {
        // one fix cannot matter on its own: name the combination that closes the gap, or say the line is at its ceiling
        const fixable = byGain(open.filter((k) => actions[k]));
        let combo = null;
        for (let n = 1; n <= fixable.length && !combo; n++) { const g = comboGain(fixable.slice(0, n)); if (g >= gap && g >= 1) combo = { dims: fixable.slice(0, n), gain: g }; }
        lever.combo = combo;
        if (combo && combo.dims.length === 1) tips.push(`${near}${actions[lever.dim]}${T(` (Worth about +${combo.gain}: exactly what ${nextGrade[0]} needs.)`, `（约 +${combo.gain} 分，正好够到 ${nextGrade[0]}。）`)}`);
        else if (combo) tips.push(`${near}${actions[combo.dims[0]]}${T(` (On its own that is worth about +${gainOf(combo.dims[0])}; together with fixing ${combo.dims.slice(1).map(dl).join(' and ')}, about +${combo.gain} — enough for ${nextGrade[0]}.)`, `（单改这一处约 +${gainOf(combo.dims[0])} 分；再一起改好${combo.dims.slice(1).map(dl).join('和')}，约 +${combo.gain} 分，够到 ${nextGrade[0]}。）`)}`);
        else {
          lever.ceiling = true;
          const all = comboGain(fixable);
          if (fixed) tips.push(actions[lever.dim] ? T(`${near}Near the ceiling for a ${moveName} line; the best fix left: ${actions[lever.dim]}`, `${near}这一句的“${moveName}”写法接近上限；剩下最值得改的：${actions[lever.dim]}`) : T(`${near}At its ceiling for a ${moveName} line.`, `${near}这一句的“${moveName}”写法已经到顶了。`));
          else tips.push(T(`${gap} point${gap === 1 ? '' : 's'} from ${nextGrade[0]}, and this line is at its ceiling for a ${moveName} move: every fix left adds about +${all} at most.${ctx.suggestMove === true ? ` Getting to ${nextGrade[0]} takes a different line, not a patch.` : ''}${better(lever.dim)}${actions[lever.dim] ? ` If you keep this one: ${actions[lever.dim]}` : ''}`, `离 ${nextGrade[0]} 还差 ${gap} 分，而这一句的“${moveName}”写法已经到顶了：剩下的改动加起来最多约 +${all} 分。${ctx.suggestMove === true ? `要到 ${nextGrade[0]}，得换一句，而不是打补丁。` : ''}${better(lever.dim)}${actions[lever.dim] ? `如果保留这一句：${actions[lever.dim]}` : ''}`));
        }
      }
      const weak = { fit: 75, specificity: 72, curiosity: 70, stakes: 66, clarity: 80 };
      for (const k of Object.keys(actions).filter((x) => x !== lever.dim && !(lever.combo && lever.combo.dims[0] === x) && dims[x] < weak[x]).sort((a, b) => dims[a] - dims[b])) tips.push(actions[k]);
    }
    // a label has no predicate: "妆前乳根本没用" and "你不需要妆前乳" are sentences, not labels
    const predicate = zh ? /不|没|是|要|会|能|让|把|被|越|就|都|了|过|着|需要|应该|别|才|竟|比/.test(f.raw) : PAST.test(f.t) || /\b(?:is|are|was|were|do|does|did|can|can't|will|won't|should|has|have|had|make|makes|kill|kills|cost|costs|beat|beats|need|needs|stop|don't|isn't|aren't)\b/.test(f.t);
    if (!gib && type === 'plain' && cur.score <= 40 && stk <= 46 && sp <= 52 && !f.hasNumber && !predicate) {
      // a label, not a hook: one diagnosis in their own words beats three canned notes
      const noun = f.content.slice().sort((a, b) => b.length - a.length)[0];
      tips = article ? [...must, T(`“${clip(s.t, 40)}” is a label, not a headline yet — it names the topic and stops. Say what the reader will understand by the end, or who it changes something for.`, `“${clip(s.t, 20)}”现在只是个栏目名，还不是标题——只说了主题就停了。说出读者读完能弄懂什么，或者它改变了谁的什么。`), ...[act.specificity()].filter(Boolean)] : [...must, T(`“${clip(s.t, 40)}” is a label, not a hook yet — it names the topic and stops. Say what happened, what it cost, or what the reader will walk away with.`, `“${clip(s.t, 20)}”现在只是个栏目名，还不是标题——只说了主题就停了。说出发生了什么、花了多少，或者读者看完能得到什么。`),
        D ? T(`Start with the one thing${noun ? ` about “${noun}”` : ''} only you saw — a name, a scene, what went wrong.`, '先写一个只有你知道的东西：一个名字、一个画面，或者哪里出了错。')
          : T(`Start with one number${noun ? ` on “${noun}”` : ''}: how many, how long, how much?`, '先加一个数字：多少钱、几天、几样？'), ...(f.vague.length ? [act.specificity()] : [])];
    }
    if (must.length >= limit && score < 91 && lever && !gib && tips[must.length]) tips = [...must.slice(0, limit - 1), tips[must.length]];
    if (longNote) {
      if (lever && lever.dim === 'fit') tips.unshift(longNote);
      else { tips = tips.slice(0, limit - 1); tips.push(longNote); }
    }
    // ctx.seenTips: tips already shown this session (eg. earlier Sprint rounds) go after fresh ones, never twice in a row
    // A tip already shown twice this run is dropped, not demoted, unless it is the only tip left.
    if (Array.isArray(ctx.seenTips) && ctx.seenTips.length) {
      const seen = new Map();
      for (const x of ctx.seenTips) { const k = tipFamilyKey(x); seen.set(k, (seen.get(k) || 0) + 1); }
      const times = (x) => seen.get(tipFamilyKey(x)) || 0;
      const kept = tips.filter((x) => times(x) < 2);
      tips = kept.length ? kept : tips.slice(0, 1);
      const fresh = tips.filter((x) => !times(x));
      if (fresh.length) tips = [...fresh, ...tips.filter((x) => times(x))];
    }
    if (!tips.length) tips.push(surface === 'feed' ? T('This is a scroll-stopper. Lock it in.', '这一句能让人停下来。就它了。') : T('This earns the click honestly. Lock it in.', '这个标题清楚又具体，就它了。'));
    const shown = tips.slice(0, limit);
    return { tips: shown, tipKeys: shown.map(tipFamilyKey), lever };
  };
  const fin = finish(score, rawScore, dims);
  const labels = article ? { stakes: T('Why it matters', '为什么重要') } : {};
  const out = { score, grade: grade(score), dims, why, weights: { ...W }, points, adjustments, lever: fin.lever, bonus: { move: cleanMove ? 4 : 0 }, raw: rawScore, tips: fin.tips, tipKeys: fin.tipKeys, stock: cur.stockIds.slice(), type, typeEvidence: meta.onFormula ? typeEvidence(s.t, type) : cls.evidence, labels, ...meta };
  if (!gib && (score < 55 || (surface !== 'feed' && type === 'plain' && stats.short && score < 68))) out.calibration = T('Craft checks, not a view prediction: short plain titles do win on channels that already have an audience. For a small account, specificity has to do more of the work.', '这是写作检查，不是流量预测：简短直白的标题在已有粉丝的账号上照样能火；小号更要靠具体细节把人拉进来。');
  return internal ? { out, finish } : out;
}

// ───────────────────────── real posts that grade low ─────────────────────────
// A published title that grades below B still found its audience: say what it leans on instead of wording.
const FORMAT_RX = /\b(?:official (?:trailer|video|teaser)|trailer|teaser|gameplay|walkthrough|full (?:game|movie|album|guide)|reaction|review|unboxing|tutorial|vlog|asmr|compilation|highlights|live ?stream|podcast|ep(?:isode)?\.? ?\d+|part \d+|speedrun|tier list|explained|q&a|recap|tier ranking|shorts?)\b|速通版?|合集|教程|测评|开箱|实况|直播|vlog|攻略|解说|混剪|一镜到底|挑战|盘点|名场面|完整版|精华版|速看/i;
export function explainLow(text, ctx = {}) {
  const r = scoreHook(text, ctx);
  if (!r || gradeRank(r.grade) >= gradeRank('B')) return null;
  const s = textStats(text);
  const zh = s.isCJK;
  const T = (en, cn) => (zh ? cn : en);
  const f = hookFeatures(s, ctx, surfaceOf(ctx.platform, ctx.kind || 'post'));
  const words = s.wordList.length || 1;
  // in a Title Case title every word looks like a name: trust only name-numbers, roman numerals and acronyms there
  const titleCase = !zh && s.wordList.filter((w) => /^[a-z]/i.test(w) && w.length >= 3).every((w) => /^[A-Z]/.test(w));
  const names = titleCase ? [...f.nameNums, ...romanNames(s.t), ...(s.t.match(/\b[A-Z]{2,}[A-Za-z0-9]*\b/g) || []).filter((w) => !COMMON_ACR.has(w))] : f.proper;
  const nameWords = names.join(' ').split(/\s+/).filter(Boolean).length;
  const fmt = (FORMAT_RX.exec(s.t) || [])[0];
  const aud = f.persona[0] || (AUDIENCE_CALL_RX.test(s.t) ? s.t : '') || (/姐妹|宝子|家人们|必看|看过来/.exec(s.t) || [])[0];
  if (!zh && names.length && nameWords / words >= 0.5) {
    const nm = names.slice().sort((a, b) => b.length - a.length)[0];
    return { reliesOn: 'name', line: T(`Leans on a name people already search for (“${nm}”): the name does the work, not the wording.`, `靠的是一个大家本来就会搜的名字（“${nm}”）：起作用的是名字，不是写法。`) };
  }
  if (fmt) return { reliesOn: 'format', line: T(`Sells a format people already know (“${fmt.trim()}”): the shape of the video does the work, not the line.`, `卖的是一种大家熟悉的形式（“${fmt.trim()}”）：起作用的是内容形式，不是标题写法。`) };
  if (aud) return { reliesOn: 'audience', line: T(`Speaks to a crowd that already cares (“${clip(aud, 24)}”): it rides on who it is for, not on the line.`, `点名了一群本来就关心的人（“${clip(aud, 12)}”）：靠的是受众，不是这句标题。`) };
  if (names.length) {
    const nm = names[0];
    return { reliesOn: 'name', line: T(`Leans on a name people already search for (“${nm}”): the name does the work, not the wording.`, `靠的是一个大家本来就会搜的名字（“${nm}”）：起作用的是名字，不是写法。`) };
  }
  return { reliesOn: 'topic', line: T('Names the topic and stops: this one rides on the subject and the channel\'s audience, not on the line.', '只点了主题就停了：它靠的是题材本身和账号的粉丝，不是这句标题。') };
}

// ───────────────────────── draft scoring ─────────────────────────
function splitThread(text) {
  const t = String(text || '').replace(/\r/g, '');
  let parts = t.split(/\n\s*(?:---+|\*\*\*+)\s*\n|\n\s*\n/).map((x) => x.trim()).filter(Boolean);
  if (parts.length < 2) parts = t.split(/\n(?=\s*\d+[\/.)])/).map((x) => x.trim()).filter(Boolean);
  return parts;
}
// Body limits in the unit the writer sees (see CJK_RULES for the two conversions).
function bodyLimits(spec, zh) {
  const u = spec.bodyUnit;
  let min = spec.bodyMin, ideal = spec.bodyIdeal, max = spec.bodyMax, unit = 'words';
  if (u === 'c') { unit = zh ? '字' : 'chars'; if (zh) { const k = CJK_RULES.charsPerZi; min = ceil(min / k); ideal = [ceil(ideal[0] / k), floor(ideal[1] / k)]; max = floor(max / k); } }
  else if (u === 'posts') unit = 'posts';
  else if (u === 'lines') unit = 'lines';
  else if (zh) { const k = CJK_RULES.ziPerWord; unit = '字'; min *= k; ideal = [ideal[0] * k, ideal[1] * k]; max *= k; }
  return { min, ideal, max, unit };
}
export function bodyMeasure(text, kind, spec) {
  const s = textStats(text);
  const lim = bodyLimits(spec, s.isCJK);
  let n;
  if (spec.bodyUnit === 'c') n = s.isCJK ? s.chars : s.elen;
  else if (spec.bodyUnit === 'posts') n = splitThread(text).length;
  else if (spec.bodyUnit === 'lines') n = s.lines.length;
  else n = s.isCJK ? s.zi : s.words;
  return { n, unit: lim.unit, min: lim.min, ideal: lim.ideal, max: lim.max };
}
const wordsOf = (str, zh) => { const st = textStats(str); return zh ? ceil(st.zi / CJK_RULES.ziPerWord) : st.words; };
const BEAT_MARK_RX = /^\s*(?:\[[^\]\n]{1,40}\]|【[^】\n]{1,20}】|\(\d{1,2}:\d\d(?:\s*[-–]\s*\d{1,2}:\d\d)?\))\s*[:：]?\s*/;
const isMarkerLine = (l) => /^#{1,4}\s|^\*\*.+\*\*$|^\[[^\]]{1,40}\]:?$|^\(?\d{1,2}:\d\d\)?$/.test(l.trim());
// a short standalone line is a subheading — including one phrased as a question ("Question one: who are the coffee drinkers?")
const isHeadingLine = (l) => /^#{1,4}\s|^\*\*.+\*\*$/.test(l) || (l.length < 60 && !/[.。!?！？,，:：]$/.test(l) && l.split(' ').length <= 9) || (l.length < 80 && /[?？]$/.test(l.trim()) && l.trim().split(/\s+/).length <= 12 && !/[.!。！]\s/.test(l));

const HEDGE_RX = /\b(i think|i guess|i feel like|maybe|perhaps|sort of|kind of|might be|could possibly|in my opinion|it seems|seems like|arguably|somewhat|probably|i believe|to be honest|not sure|more or less|a little bit)\b|可能|也许|大概|感觉|应该是|个人觉得|好像|或许|不太确定|算是/gi;
const WEAK_OPEN_RX = /^["'(]?(there (is|are|was|were)\b|it is\b|it's (important|no secret|been said|a well)|in this (post|article|video|essay|piece|newsletter|thread)|today,? (i|we)( want|'m going|'ll| am| will| would)|i want to (talk|write|share|tell)|i('m| am) going to (talk|share|tell|show)|let me (start|begin)|welcome( back)?\b|hi (everyone|guys|friends|all)|hey (everyone|guys|friends|all)|hello (everyone|friends|and welcome)|so,|have you ever wondered|as we all know|we all know|since the dawn|in today's|before (we|i) (start|begin|dive|get))|^(大家好|哈喽|嗨|今天(给大家|我们|来|想|要)|首先|众所周知|相信大家|最近很多人)/i;
// a physical thing a reader can picture, in a preview line: "a spoonful of plastic", "in your brain"
const PREVIEW_IMAGE_RX = /\b(?:a |the )?(?:spoonful|teaspoon|cup|handful|pile|drop|grain|slice|bottle|jar|plate|bowl|pinch|sheet|stack|bag)s? of \w+|\b(?:in|inside|into|on|under) (?:your|my|our|his|her|their|the) (?:brain|blood|lungs?|heart|gut|liver|kidneys?|skin|body|bones?|kitchen|fridge|car|bed|desk|phone|pocket|wallet|coffee|water|food)\b/;
const UNSOURCED_RX = /\b(studies (show|have shown|suggest|say|find|found)|research (shows|suggests|says|has shown|finds|found)|experts (say|agree|believe|warn)|scientists (say|agree|believe|found|have found)|according to (studies|research|experts|scientists|science)|it is (well |widely )?known that|statistics show|a recent study|recent studies|science says|data shows?|surveys? (show|say)s?|\d[\d,.]*\s?(%|percent) of)\b|研究表明|研究显示|研究发现|专家说|专家表示|数据显示|据统计|科学证明|有研究/i;
const SOURCE_RX = /https?:\/\/|\b(19|20)\d\d\b|\b(university|institute|journal|et al|dr\.|prof\.|professor|published|survey of|according to (the|a) [A-Z]|lancet|nature|science\b|nejm|jama|who\b|cdc|fda|nih|pew|gallup|harvard|stanford|mit\b|oxford|cambridge)\b|《[^》]+》|大学|研究所|期刊|发表于/i;
// a named source: an organisation, publication or person followed by a reporting verb ("FICO, the company behind
// most credit scores, says…", "Vanguard found…", "according to Bankrate")
const NAMED_SOURCE_RX = /\b([A-Z]{2,}[a-z]?|[A-Z][a-z]+(?:\s+[A-Z][a-z]+){0,3})(?:'s?\s+\w+)?(?:,[^,.;]{3,70},)?\s+(?:says|said|found|finds|reports?|reported|estimates?|estimated|shows|showed|published|surveyed|tracked|measured|calculated|warns|warned)\b|\baccording to\s+(?:the\s+)?([A-Z][\w&.-]+)/g;
const NOT_A_SOURCE = /^(?:research|studies|study|experts?|scientists?|data|science|statistics|surveys?|it|this|that|they|he|she|we|i|everyone|people|nobody|someone|the|my|our|your|a|an|everybody|most|many|some)$/i;
function namedSource(str) {
  for (const m of String(str).matchAll(NAMED_SOURCE_RX)) { const nm = (m[1] || m[2] || '').trim(); if (nm && !nm.split(/\s+/).every((w) => NOT_A_SOURCE.test(w))) return nm; }
  return '';
}
const sourced = (str) => SOURCE_RX.test(str) || !!namedSource(str);
const ZH_YIZHENGGE = /一整个(?![月天年周晚上下午夜早冬夏春秋季学期星期礼拜小时假期过程人家班房间城市世界寒暑周末])(?=[\u4e00-\u9fffA-Za-z])/;
const CLICHES = ['game changer', 'game-changer', 'at the end of the day', "in today's fast-paced world", 'fast-paced world', "let's dive in", 'dive into', 'deep dive', 'dive deep', 'unlock', 'delve', 'to the next level', 'low-hanging fruit', 'outside the box', 'tip of the iceberg', 'in a nutshell', 'when all is said and done', 'it goes without saying', 'needless to say', 'the fact of the matter', 'at this point in time', 'testament to', 'tapestry', 'in the realm of', 'ever-evolving', 'ever-changing', 'elevate your', 'supercharge', 'harness the power', 'unleash', 'revolutionize', 'seamless', 'without further ado', 'crushing it', 'secret sauce', 'move the needle', 'in conclusion', 'last but not least', 'only time will tell', 'food for thought', 'easier said than done', 'rollercoaster', 'buckle up', 'spoiler alert', "here's the thing", 'let that sink in', 'read that again', '干货满满', '绝绝子', '家人们谁懂', '废话不多说', '话不多说', '众所周知', '不得不说', '这谁顶得住', '狠狠', '天花板级别', '谁懂啊', '一整个', '直接封神'];
const PASSIVE_RX = /\b(?:is|are|was|were|been|being|be)\s+(?:\w+ly\s+)?(?:\w{3,}(?:ed|en)|made|done|built|found|given|taken|shown|known|seen|told|sold|paid|kept|left|sent|held|written)\b/i;
const COMMON_LONG = new Set('particularly unfortunately relationship relationships understanding conversation conversations organization organizations professional professionals specifically approximately significantly independent independently international environment environmental responsibility responsibilities communication opportunities immediately traditional traditionally performance information experience experienced interesting completely everything something themselves newsletter subscribers productivity intelligence circumstances nevertheless occasionally refrigerator neighborhood neighbourhood constantly accidentally embarrassing consistently increasingly surprisingly successfully automatically alternatively additionally considering considerable considerably differently difficulties disappointed disappointing entertainment establishment extraordinary fundamentally grandparents headquarters improvements individually instructions introduction manufacturer manufacturing measurements nevertheless overwhelming overwhelmed photographer photography presentation presidential recommendation recommended representative restaurants satisfaction simultaneously sophisticated straightforward subscription subscriptions temperature temperatures uncomfortable underestimate unbelievable unexpectedly unnecessarily acknowledgment acknowledgement accomplished accomplishment announcement appreciation breakthrough championship collaboration commissioner competitive concentration consequences construction contemporary contributing conventional developments disadvantage distribution enthusiastic expectations experimental explanation illustration illustrations implementation incredibly independence infrastructure installation intermediate intervention introduction investigation kindergarten maintenance marketplace mathematics modification notification observation participant participants partnership percentage personality perspective possibility possibilities preparation prescription preservation prioritize procrastination questionnaire reasonable recognition registration reproduction respectively significance specialized specification spontaneous storytelling strengthening substantial supermarket technologies thanksgiving thoroughly transformation transparent troubleshooting unfortunately universities vulnerability weightlifting wholeheartedly screenshots spreadsheet spreadsheets'.split(' '));
const COMMON_ACR = new Set('AI US USA UK EU UN CEO CTO CFO COO DIY FAQ PDF TV OK NASA FBI CIA ATM GPS HR PR ID IT DNA PHD URL API CTA HOOK INTRO OUTRO BROLL TLDR PSA POV NYC LA DC USB HD CD DVD PC AM PM AD BC ASAP FYI DM RSVP VIP SEO UX UI AC IQ GDP BBC CNN NFL NBA RN YT IG AKA ETA MVP SUV VS TBH IMO IRL LOL OMG WTF FOMO RIP HIV BMI ER ICU GP MBA BA BS MA MD II III IV VI VII VIII IX XI XII HTML CSS JSON SQL RAM CPU GPU SSD LED LCD'.split(' '));
// Chinese numbers written as characters are numbers too: 三瓶, 五分钟, 两周, 下午三点
const ZH_NUM_RX = /(?:[二三四五六七八九十两半几]|十[一二三四五六七八九]|[二三四五六七八九]十)(?:个月|个小时|分钟|小时|天|周|年|次|瓶|支|款|块|元|步|层|种|个|点|岁|斤|倍|遍|周|星期)|一(?:个月|周|年|整天|小时)/g;
const hasConcrete = (str) => /\d/.test(str) || (str.match(ZH_NUM_RX) || []).length > 0 || /["“”「」]/.test(str) || /(?<=[a-z,;:]\s)[A-Z][a-z]{2,}/.test(str) || /\b(for example|for instance|e\.g\.|such as|last (week|year|month|night)|yesterday|when i|i once|one time|my (friend|mom|mum|dad|boss|sister|brother|wife|husband|partner|neighbou?r|editor|doctor|coach|teacher))\b|比如|例如|上周|去年|昨天|有一次|我朋友|我妈/i.test(str);

const KNOWN_NAME_RX = /\b(?:elden ring|gta(?: \d| vi| online)?|grand theft auto|red dead(?: redemption)?(?: \d)?|vice city|call of duty|fortnite|minecraft|roblox|zelda|mario kart|baldur'?s gate(?: \d)?|cyberpunk(?: 2077)?|the witcher(?: \d)?|dark souls(?: \d)?|god of war|final fantasy(?: \w+)?|league of legends|valorant|apex legends|overwatch(?: \d)?|stardew valley|animal crossing|hollow knight|silksong|starfield|skyrim|iphone(?: \d+)?|chatgpt|claude|gemini|notion|excel|figma|canva|tiktok|youtube|instagram|spotify|netflix|amazon|costco|walmart|target|ikea|reddit|discord|twitch|steam|nintendo switch(?: \d)?|ps5|xbox|airpods|macbook|ipad)\b/g;
// Chinese named things: brand-like runs right before a product word or right after 用/买/入了/推荐/测了, known brands,
// and Latin tokens inside Chinese text
const ZH_PRODUCT = '粉底液|粉底|防晒霜|防晒|气垫|口红|面霜|精华|散粉|遮瑕|眼影|粉饼|妆前乳|隔离|卸妆油|洗面奶|唇釉|腮红|眉笔|眼线笔|定妆喷雾|蜜粉|乳液|爽肤水|面膜|粉扑|美妆蛋';
const ZH_BRANDS = /卡姿兰|完美日记|花西子|毛戈平|珀莱雅|薇诺娜|雅诗兰黛|兰蔻|迪奥|香奈儿|阿玛尼|植村秀|资生堂|安热沙|理肤泉|欧莱雅|美宝莲|橘朵|彩棠|酵色|稚优泉|方里|透真|自然堂|百雀羚|大宝|玉兰油|悦诗风吟|丝芙兰|屈臣氏|小米|华为|苹果/g;
const ZH_DESC = /[的了是在我你他她它这那一二三四五六七八九十两个款支瓶样种些油干混敏皮平价便宜贵好用新旧冬夏春秋天大小多少很最超更也都就还又被把给对从到为和与及说试买用入测推荐真假白黑红粉底妆脸色再扫拍压涂抹补喷换选挑擦按去手先后只以会能要想看]/;
function zhNamed(t) {
  const out = new Set((t.match(ZH_BRANDS) || []));
  // before a product word the run must reach it unbroken; after a buying verb it must start right after the verb
  const clean = (run, fromLeft) => { let r = run; if (fromLeft) while (r && ZH_DESC.test(r[0])) r = r.slice(1); else while (r && ZH_DESC.test(r[r.length - 1])) r = r.slice(0, -1); return r.length >= 2 && r.length <= 4 && !ZH_DESC.test(r) ? r : ''; };
  for (const m of t.matchAll(new RegExp(`([㐀-鿿]{2,6})的?(?:${ZH_PRODUCT})`, 'g'))) { const r = clean(m[1], true); if (r && ![...out].some((o) => o.includes(r) || r.includes(o))) out.add(r); }
  for (const m of t.matchAll(new RegExp(`(?:用|买|入了|推荐|测了)([㐀-鿿]{2,6})`, 'g'))) { const r = clean(m[1].split(new RegExp(ZH_PRODUCT))[0], false); if (r && ![...out].some((o) => o.includes(r) || r.includes(o))) out.add(r); }
  for (const m of t.matchAll(/[A-Za-z][A-Za-z0-9.+&'-]{1,}/g)) if (!/^(?:SPF\d*|PA\+*|BB|CC|ok|OK|vs|VS|diy|DIY)$/i.test(m[0])) out.add(m[0]);
  return [...out];
}
// Named things in a draft: capitalised names as before; for writers who type in lowercase, also the multi-word
// terms and distinctive words the draft shares with its topic or hook, and name-like "word N" pairs ("gta 6").
function draftNamed(s, ctx = {}) {
  const out = new Set(s.t.match(/(?<=[a-z,;:]\s)[A-Z][a-z]{2,}/g) || []);
  // the same name detector as hooks: acronyms (RAG, LLM, PET) and names with digits (gpt-4o, GLP-1, PJ.2.1, 7B)
  for (const m of s.t.matchAll(/\b[A-Z]{2,6}s?\b/g)) { const w = m[0].replace(/s$/, ''); const lw = w.toLowerCase(); if (w.length >= 2 && !COMMON_ACR.has(w) && !STOP.has(lw) && !FUNCTION_WORDS.has(lw) && !COMMON_WORDS.has(lw)) out.add(w); }
  for (const x of nameNumbers(s.t, ctx)) if (!out.has(lower(x.text))) out.add(lower(x.text));
  for (const m of s.t.matchAll(/\b[a-z]+[A-Z][A-Za-z0-9]+\b|\b[A-Z][a-z]+[A-Z]\w*\b/g)) out.add(m[0]);
  const body0 = lower(s.t);
  // known names typed in lower case ("elden ring", "gta 6") and multi-word names followed by a number ("red dead 2")
  for (const m of body0.matchAll(KNOWN_NAME_RX)) out.add(m[0]);
  for (const m of body0.matchAll(/\b([a-z]{3,}) ([a-z]{3,}) (\d{1,2})\b(?!\s*(?:%|x\b|[a-z]+s\b))/g)) if (![m[1], m[2]].some((w) => STOP.has(w) || FUNCTION_WORDS.has(w) || COMMON_WORDS.has(w) || UNIT_WORD.test(w) || /(?:ing|ed|ly)$/.test(w))) out.add(m[0]);
  // anything the topic or hook spells as a name (capitalised, all caps or alphanumeric) counts however the draft types it
  for (const m of `${ctx.topic || ''} ${ctx.hook || ''}`.matchAll(/(?<![A-Za-z])(?:[A-Z][a-z]+(?:\s[A-Z][a-z]+)*|[A-Z]{2,}[A-Za-z]*|[A-Za-z]+\s?\d+[A-Za-z]*)(?![A-Za-z])/g)) {
    const nm = m[0].trim(); const ln = lower(nm);
    if (ln.length < 3 || STOP.has(ln) || FUNCTION_WORDS.has(ln) || COMMON_WORDS.has(ln) || COMMON_ACR.has(nm) || /^(?:how|why|what|when|this|that|the|my|i|you|we|stop|never|always|everyone|nobody)$/i.test(ln)) continue;
    if (new RegExp(`(?<![a-z])${ln.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![a-z])`).test(body0) && ![...out].some((o) => lower(o) === ln)) out.add(nm);
  }
  if (s.isCJK) { for (const x of zhNamed(s.t)) out.add(x); return [...out]; }
  const letters = (s.t.match(/[A-Za-z]/g) || []).length;
  const caps = (s.t.match(/[A-Z]/g) || []).length;
  // a writer who types in lower case and capitalises one word on purpose ("Lucia") is naming it
  if (letters >= 40 && caps / letters <= 0.015) for (const m of s.t.matchAll(/\b[A-Z][a-z]{2,}\b/g)) { const lw = lower(m[0]); if (!STOP.has(lw) && !FUNCTION_WORDS.has(lw) && !COMMON_WORDS.has(lw)) out.add(m[0]); }
  if (letters < 40 || caps / letters > 0.015) return [...out];
  const ref = lower(`${ctx.topic || ''} ${ctx.hook || ''}`);
  const body = lower(s.t);
  const refWords = (ref.match(/[a-z][a-z'-]+/g) || []).filter((w) => w.length >= 3 && !STOP.has(w) && !FUNCTION_WORDS.has(w) && !COMMON_WORDS.has(w));
  // two-word terms from the topic/hook that the draft repeats ("vice city", "elden ring")
  for (let i = 0; i + 1 < refWords.length; i++) {
    const bi = `${refWords[i]} ${refWords[i + 1]}`;
    if (ref.includes(bi) && new RegExp(`\\b${bi.replace(/[-']/g, '.')}\\b`).test(body)) out.add(bi);
  }
  // distinctive single words the draft shares with its topic/hook: long, or not an everyday word
  for (const w of new Set(refWords)) {
    if ([...out].some((o) => o.split(' ').includes(w))) continue;
    if ((w.length >= 6 || !/^(?:the|and|but|for|you|was|are|not|all|can|had|her|his|one|our|out|day|get|has|him|how|man|new|now|old|see|two|way|who|boy|did|its|let|put|say|she|too|use|bad|big|end|few|got|lot|low|own|run|set|try|win|won|cost|fail|fails|game|games|play|time|best|worst|like|good|real)$/.test(w)) && !UNIT_WORD.test(w) && new RegExp(`\\b${w.replace(/[-']/g, '.')}\\b`).test(body) && !/(?:ing|ed|ly|tion|ness)$/.test(w)) out.add(w);
  }
  return [...out];
}
// Examples and cause, read from the shape of each sentence rather than from marker words:
// "两颊干的地方会搓泥卡纹", "Cut the loaf hot: the crumb turns gummy", "粉底 → 散粉 → 定妆喷雾".
// A bare "because"/"因为" with nothing structural around it is worth little, so typing one cannot move a grade.
const CAUSE_EN = /\b(?:so (?!much|many|far|that's|it's)\w|which means|that'?s why|this is why|turns out|led to|leads to|the result|as a result|resulting in|meaning|otherwise|then (?:it|the|you|i|we)|if you\b[^.?!]{2,40}?,|when you\b[^.?!]{2,40}?,)|→|->|^[^:]{2,50}:\s+\S/i;
const EXAMPLE_EN = /\b(?:for example|for instance|e\.g\.|such as|imagine|last (?:week|year|month|night)|yesterday|when i|i once|step \d|first,|second,|third,|instead|in practice|here'?s how|specifically)\b|^\s*(?:\[?\d+[\].)]|[-•*])\s/i;
const CAUSE_ZH = /就会|会(?!议|员|计)|导致|结果|于是|这样|才(?!华|艺)|否则|不然|一[^，。！？]{1,8}就|→|^[^：:]{1,20}[：:]\s*\S/;
const EXAMPLE_ZH = /比如|例如|举个例子|上周|去年|昨天|有一次|第[一二三四五六七八九十\d]|步骤/;
const BARE_MARKER = /\b(?:because|since|so that|for example|for instance)\b|因为|所以|比如|例如|由于/i;
function reasoningScore(s) {
  let full = 0, bare = 0;
  for (const raw of s.sentences) {
    const x = raw.trim();
    if (!x || isMarkerLine(x)) continue;
    const zhS = CJK1.test(x);
    const structural = zhS ? (CAUSE_ZH.test(x) || EXAMPLE_ZH.test(x)) : (CAUSE_EN.test(x) || EXAMPLE_EN.test(x.replace(/\bbecause\b/i, '')));
    if (structural) full++;
    else if (BARE_MARKER.test(x)) bare++;
  }
  return full + Math.min(1, bare * 0.25);
}
function closingPassage(s) {
  const paras = s.paragraphs;
  if (paras.length <= 1) return s.sentences.slice(-3).join(' ');
  let closing = paras[paras.length - 1];
  if (textStats(closing).words < 12) closing = paras[paras.length - 2] + '\n' + closing;
  return closing;
}
function endingCheck(s, ctx, zh) {
  const closing = closingPassage(s);
  const c = norm(closing);
  const sents = closing.split('\n').flatMap((l) => splitSentences(l));
  const question = sents.some((x) => /[?？]["”’」)]?$/.test(x.trim()));
  const cta = ctaFound(c);
  const imperative = sents.map((x) => /^["'(]?(send|try|start|pick|write|go|tell|reply|save|share|follow|subscribe|read|watch|ask|check|open|make|take|use|join|grab|steal|copy|bookmark|comment|dm|email|forward|test|run|build|bake|cook|post|ship|print|download|sign|do|stop|keep|put|give|look|count|measure|book|call|set|choose|let me know)\b/i.exec(x.trim())).find(Boolean);
  const next = /\b(next (week|time|step|up|post|issue|video)|tomorrow|this week|tonight|your turn|step one|first step|start with|from now on|part (2|two))\b|下期|下次|下一步|明天|这周/.exec(c);
  const invitation = !!(cta || imperative || next);
  const opening = `${ctx.hook || ''} ${s.paragraphs[0] || ''}`;
  const openKeys = keywords(opening);
  const callback = s.paragraphs.length >= 3 && overlap(openKeys, closing) >= (openKeys.size >= 6 ? 2 : 1);
  const takeaway = /\b(so|the point is|in short|the lesson|bottom line|that's why|which is why|remember|tl;?dr|if you (take|remember) one thing|what i'd tell|what i would tell|the takeaway|in other words|here's the rule|the rule is|moral of|that is the whole|that's the whole|the short version)\b|所以|总之|总结|一句话|记住|归根结底|说到底/.exec(c);
  const score = clamp(40 + (question ? 35 : 0) + (invitation ? 35 : 0) + (callback ? 20 : 0) + (takeaway ? 20 : 0));
  const T = (en, cn) => (zh ? cn : en);
  const got = [question && T('a question', '一个问句'), invitation && T(next && !cta && !imperative ? 'a next step' : 'an invitation', '一个邀请/行动'), callback && T('a callback to your opening', '呼应了开头'), takeaway && T('a clear takeaway', '一句清楚的结论')].filter(Boolean);
  return { score, question, invitation, callback: !!callback, takeaway: !!takeaway, closing, last: sents[sents.length - 1] || '', why: got.length ? T(`the closing passage has ${got.join(' + ')}`, `结尾有${got.join('、')}`) : T('the closing passage just stops: no question, invitation, next step, callback or takeaway', '结尾戛然而止：没有问句、邀请、下一步、呼应或结论') };
}

// Chinese promise terms: the promise's own clauses, never bigrams. Split on punctuation and 和, split "不X不Y" into
// "不X" and "不Y", and treat function characters and generic verbs ("知道", "学会") as separators.
const ZH_GENERIC = /知道|学会|了解|看完|掌握|教你|告诉你|带你|一起|对应|相关|如何|怎么|怎样|为什么|什么|哪些|方法|技巧/g;
const ZH_PROMISE_FUNC = /[的了也能都就是在把被给让和与及]/g;
function zhPromiseTerms(promise) {
  const out = [];
  for (const clause of String(promise).split(/[、，,；;。.！!？?\s]+|和/)) {
    const pieces = clause.replace(ZH_GENERIC, '|').replace(/(不[㐀-鿿]{1,3}?)(?=不|$|\|)/g, '|$1|').replace(ZH_PROMISE_FUNC, '|').split('|');
    for (let seg of pieces) {
      seg = seg.replace(/^(?:[\d一二三四五六七八九十两几]+个|一[套种些点份])/, '').replace(/^[真最超更很太好]+(?=[㐀-鿿]{2})/, ''); // "3个真原因" → "原因"
      if ([...seg.replace(/[^\d㐀-鿿A-Za-z]/g, '')].length >= 2 && CJK1.test(seg)) out.push(seg);
    }
  }
  return [...new Set(out)];
}
// Overlapping 2-字 pieces of a promise clause: the share the text has, and the runs it really lacks.
function zhPieceShare(chunk, text) {
  const ps = []; for (let i = 0; i + 2 <= chunk.length; i++) ps.push(chunk.slice(i, i + 2));
  return ps.length ? ps.filter((p) => text.includes(p)).length / ps.length : 0;
}
function zhAbsentPieces(chunk, text) {
  const miss = [...chunk].map((_, i) => !(text.includes(chunk.slice(Math.max(0, i - 1), i + 1)) && i > 0) && !text.includes(chunk.slice(i, i + 2)));
  const out = []; let cur = '';
  [...chunk].forEach((ch, i) => { if (miss[i]) cur += ch; else { if (cur) out.push(cur); cur = ''; } });
  if (cur) out.push(cur);
  const runs = out.filter((x) => x.length >= 2);
  return runs.length ? runs : [chunk];
}
// A chunk is present when the text has it, or a long enough piece of it (half the chunk, at least 2 字).
function zhChunkIn(chunk, text) {
  if (text.includes(chunk)) return true;
  const need = Math.max(2, ceil(chunk.length / 2));
  for (let len = chunk.length - 1; len >= need; len--) for (let i = 0; i + len <= chunk.length; i++) if (text.includes(chunk.slice(i, i + len))) return true;
  return false;
}
// A sentence that is (nearly) the promise pasted back: it shares most of the promise's words and adds little else.
function isPromiseCopy(promise, sentence) {
  const pk = keywords(promise);
  if (!pk.size) return false;
  const shared = overlap(pk, sentence);
  return shared / pk.size >= 0.6 && textStats(sentence).chars <= textStats(promise).chars * 1.6 + 10;
}
// A sentence carries substance when it has a number, a named thing, a quote, a step or a cause in it.
const SUBSTANCE_RX = /\d|["“”「」]|(?<=[a-z,;:]\s)[A-Z][a-z]{2,}|^\s*(?:[-•*]|\[?\d+[\].):、])|\b(?:because|so|which means|that'?s why|turns out|led to|the result|for example|for instance|step|first|then|instead)\b|因为|所以|导致|结果|于是|比如|例如|第[一二三四五六七八九十\d]|步|会|才|否则|不然|→|：|:/;
// Promise words are matched by stem, so "understand / understanding / understood", "mean / means / meant / meaning"
// and "result / results" are one word, and function words and fillers never count.
const IRREGULAR = { understood: 'understand', meant: 'mean', knew: 'know', known: 'know', told: 'tell', found: 'find', made: 'make', took: 'take', taken: 'take', gave: 'give', given: 'give', ran: 'run', wrote: 'write', written: 'write', bought: 'buy', thought: 'think', felt: 'feel', kept: 'keep', lost: 'lose', paid: 'pay', said: 'say', saw: 'see', seen: 'see', chose: 'choose', chosen: 'choose', grew: 'grow', grown: 'grow', built: 'build', spent: 'spend', sold: 'sell', taught: 'teach', caught: 'catch', better: 'good', best: 'good', worse: 'bad', worst: 'bad', children: 'child', people: 'person', mice: 'mouse' };
Object.assign(IRREGULAR, { broke: 'break', broken: 'break', wrote: 'write', written: 'write', built: 'build', lost: 'lose', found: 'find', taught: 'teach', bought: 'buy', paid: 'pay', ran: 'run',
  began: 'begin', begun: 'begin', became: 'become', bent: 'bend', bet: 'bet', bit: 'bite', bitten: 'bite', blew: 'blow', blown: 'blow', brought: 'bring', burnt: 'burn', came: 'come', cost: 'cost', dealt: 'deal', dug: 'dig', did: 'do', done: 'do', drew: 'draw', drawn: 'draw', drank: 'drink', drunk: 'drink', drove: 'drive', driven: 'drive', ate: 'eat', eaten: 'eat', fell: 'fall', fallen: 'fall', fed: 'feed', fought: 'fight', fled: 'flee', flew: 'fly', flown: 'fly', forgot: 'forget', forgotten: 'forget', froze: 'freeze', frozen: 'freeze', got: 'get', gotten: 'get', went: 'go', gone: 'go', hung: 'hang', had: 'have', heard: 'hear', hid: 'hide', hidden: 'hide', held: 'hold', hurt: 'hurt', laid: 'lay', led: 'lead', left: 'leave', lent: 'lend', lay: 'lie', lain: 'lie', meant: 'mean', met: 'meet', quit: 'quit', rode: 'ride', ridden: 'ride', rang: 'ring', rung: 'ring', rose: 'rise', risen: 'rise', sent: 'send', set: 'set', shook: 'shake', shaken: 'shake', shot: 'shoot', shrank: 'shrink', shrunk: 'shrink', sang: 'sing', sung: 'sing', sank: 'sink', sunk: 'sink', sat: 'sit', slept: 'sleep', slid: 'slide', spoke: 'speak', spoken: 'speak', sped: 'speed', spun: 'spin', split: 'split', spread: 'spread', stood: 'stand', stole: 'steal', stolen: 'steal', stuck: 'stick', struck: 'strike', swore: 'swear', sworn: 'swear', swept: 'sweep', swam: 'swim', swum: 'swim', tore: 'tear', torn: 'tear', threw: 'throw', thrown: 'throw', understood: 'understand', woke: 'wake', woken: 'wake', wore: 'wear', worn: 'wear', won: 'win', wound: 'wind', withdrew: 'withdraw', learnt: 'learn', burned: 'burn', dreamt: 'dream', leapt: 'leap', spelt: 'spell', spilt: 'spill', knew: 'know', known: 'know' });
// Near-synonyms that are interchangeable in a promise (and nothing fuzzier): one canonical stem per pair.
const PROMISE_SYNONYMS = [['quiet', 'silent'], ['quick', 'fast'], ['quick', 'rapid'], ['cheap', 'inexpensive'], ['cheap', 'affordable'], ['simple', 'easy'], ['big', 'large'], ['big', 'huge'], ['small', 'tiny'], ['small', 'little'], ['wrong', 'incorrect'], ['break', 'fail'], ['break', 'failing'], ['hidden', 'secret'], ['start', 'begin'], ['stop', 'quit'], ['fix', 'repair'], ['mistake', 'error'], ['buy', 'purchase'], ['show', 'demonstrate'], ['help', 'assist'], ['need', 'require'], ['enough', 'sufficient'], ['common', 'frequent'], ['safe', 'secure'], ['hard', 'difficult'], ['scary', 'frightening'], ['calm', 'relaxed'], ['choose', 'pick'], ['choose', 'select'], ['use', 'utilize'], ['save', 'keep'], ['money', 'cash'], ['job', 'work'], ['picture', 'photo'], ['clever', 'smart'], ['strange', 'weird'], ['annoying', 'irritating']];
// Generic promise verbs (and function-like words) are never "missing": every piece lets you know, learn or see something.
const PROMISE_GENERIC = ['know', 'learn', 'understand', 'see', 'discover', 'get', 'find', 'figure', 'read', 'without', 'able', 'realise', 'realize'];
const PROMISE_SKIP = new Set('whether actually really just very exactly basically truly simply even also still here there every everything something anything'.split(' '));
function pstem(word) {
  let x = String(word).toLowerCase().replace(/['’]s$/, '').replace(/[^a-z0-9]/g, '');
  if (IRREGULAR[x]) x = IRREGULAR[x];
  if (/(?:ss|us|is)$/.test(x)) { /* class, focus, analysis */ } else if (/ies$/.test(x) && x.length > 4) x = x.slice(0, -3) + 'y';
  else if (/(?:s|x|z|ch|sh)es$/.test(x)) x = x.slice(0, -2);
  else if (/s$/.test(x) && x.length > 3) x = x.slice(0, -1);
  if (/ing$/.test(x) && x.length > 5) x = x.slice(0, -3);
  else if (/ied$/.test(x) && x.length > 4) x = x.slice(0, -3) + 'y';
  else if (/ed$/.test(x) && x.length > 4) x = x.slice(0, -2);
  if (/ly$/.test(x) && x.length > 5) x = x.slice(0, -2);
  x = x.replace(/([^aeiou])\1$/, '$1').replace(/e$/, '');
  x = x.slice(0, 7);
  return SYN_STEM.get(x) || x;
}
const pstemRaw = pstem;
const SYN_STEM = new Map();
for (const [a, b] of PROMISE_SYNONYMS) { const ka = pstemRaw(a), kb = pstemRaw(b); if (ka !== kb) SYN_STEM.set(kb, SYN_STEM.get(ka) || ka); }
const GENERIC_STEMS = new Set(PROMISE_GENERIC.flatMap((w) => [w, w + 's', w + 'ed', w + 'ing']).map((w) => pstem(w)).concat(['knew', 'know', 'got', 'learnt'].map((w) => pstem(w))));
const promiseWords = (text) => (textStats(String(text || '').replace(/\b(?:find|found|finding|figure|figured|figuring)\s+out\b/gi, ' ')).wordList || []).map((w) => w.toLowerCase().replace(/['’]s$/, '').replace(/[^a-z0-9'-]/g, '')).filter((w) => w.length >= 3 && /[a-z]/.test(w) && !STOP.has(w) && !FUNCTION_WORDS.has(w) && !PROMISE_SKIP.has(w));
const stemSet = (text) => new Set(promiseWords(text).map(pstem));
const DELIVERABLE_RX = /\b(?:\d+|two|three|four|five|six|seven|eight|nine|ten|a few|several)\s+(?:[\w'-]+\s+){0,2}?(?:questions|steps|rules|checks|ways|signs|tips|things|mistakes|tests|reasons|habits|moves|lessons|tricks|items|picks)\b|\bhow to\b|\bhere(?:'s| is| are) (?:what|why|how|the)\b|[\d一二三四五六七八九十两几]+(?:个|条|步|招|样|件)|几步|怎么/i;
function promiseCheck(promise, s, zh) {
  // English promise words by stem (pronouns and function words never count); Chinese by the promise's own clauses
  const zhTerms = zhPromiseTerms(promise);
  const enWords = [];
  for (const w of promiseWords(promise)) { const k = pstem(w); if (k.length >= 3 && !GENERIC_STEMS.has(k) && !enWords.some((x) => x.k === k)) enWords.push({ w, k }); }
  const keys = [...enWords.map((x) => x.k), ...zhTerms];
  if (!keys.length) return null;
  const has = (k, text, set) => (CJK1.test(k) ? zhChunkIn(k, text) : !!(set && set.has(k)));
  // a sentence that only repeats the promise delivers nothing; it still counts as naming it (a closing CTA returns to it)
  const sents = s.sentences.map((x) => ({ x, keys: stemSet(x) }));
  const nearCopy = (st) => isPromiseCopy(promise, st.x);
  const live = sents.filter((st) => !nearCopy(st));
  // delivered only in sentences with substance, and one sentence delivers at most ~40% of the promise
  const capPer = Math.max(1, ceil(keys.length * 0.4));
  const delivered = new Set();
  for (const st of live) {
    if (!SUBSTANCE_RX.test(st.x)) continue;
    let n = 0;
    for (const k of keys) { if (n >= capPer) break; if (!delivered.has(k) && has(k, st.x, st.keys)) { delivered.add(k); n++; } }
  }
  // a restatement that adds its own words ("go ahead, laugh at how bad i am") is the piece returning to the promise;
  // the promise pasted back verbatim is not
  const pStems = stemSet(promise);
  const owned = sents.filter((st) => !nearCopy(st) || [...st.keys].some((k) => !pStems.has(k)) || (zh && st.x.replace(/[\s。.！!？?，,]/g, '').length > String(promise).replace(/[\s。.！!？?，,]/g, '').length + 2));
  const allText = owned.map((st) => st.x).join('\n');
  const allKeys = stemSet(allText);
  const liveText = live.map((st) => st.x).join('\n');
  const liveKeys = stemSet(liveText);
  // present (what the meter reports): words in the piece's own sentences count fully; words that only appear
  // where the promise is restated (a closing CTA) count half, so pasting the promise back cannot fill the meter
  // a Chinese clause written out anywhere and closed by punctuation is present, even in a sentence that restates the
  // promise as a question ("所以哪三样…最值得买？就是…"); otherwise it is matched on its overlapping 2-字 pieces
  const zhPresent = (k) => new RegExp(`${k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*[？?，,。.！!：:；;、…）)]`).test(s.t) || zhPieceShare(k, s.t) >= 0.6;
  const present = keys.filter((k) => has(k, allText, allKeys) || (CJK1.test(k) && zhPresent(k)));
  const presentLive = keys.filter((k) => has(k, liveText, liveKeys));
  const total = allText.length;
  const opening = allText.slice(0, Math.max(Math.min(total, 400), round(total * 0.15)));
  const lastLines = owned.slice(-2).map((st) => st.x).join('\n');
  const closing = allText.slice(Math.max(0, total - Math.max(400, round(total * 0.25)))) + '\n' + lastLines;
  const presentShare = (present.length + presentLive.length) / 2 / keys.length;
  // coverage: appearing counts, and appearing in a sentence with substance (a number, a name, a step, a cause) counts more
  const cover = 0.6 * presentShare + 0.4 * (delivered.size / keys.length);
  const need = keys.length >= 5 ? 2 : 1;
  let setUp = keys.filter((k) => has(k, opening, stemSet(opening))).length >= need;
  // set up by paraphrase: the opening shares the promise's object (a noun phrase, or two content stems) and states a deliverable
  let setUpBy = '';
  if (!setUp) {
    const firstPara = (s.paragraphs[0] || '') + '\n' + (s.paragraphs[1] || '');
    const head = firstPara.length > 40 ? firstPara : opening;
    const np = sharedRuns(head, promise)[0] || '';
    const hk = stemSet(head);
    const sharedStems = enWords.filter((x) => hk.has(x.k)).map((x) => x.w);
    const deliv = (DELIVERABLE_RX.exec(head) || [])[0] || '';
    const zhShared = zh ? zhTerms.filter((k) => zhPieceShare(k, head) >= 0.5) : [];
    if (deliv && (np || sharedStems.length >= 2 || zhShared.length)) { setUp = true; setUpBy = `“${np || zhShared[0] || sharedStems.slice(0, 2).join(' / ')}” + “${deliv.trim()}”`; }
  }
  const returns = keys.filter((k) => has(k, closing, stemSet(closing))).length >= need;
  // the promise's own words (or clauses) that never show up, whole and as written
  const missing = enWords.filter((x) => !present.includes(x.k)).map((x) => x.w);
  for (const term of zhTerms) if (!present.includes(term)) missing.push(...zhAbsentPieces(term, s.t));
  const undelivered = keys.length - delivered.size;
  const score = clamp(round(30 + 50 * cover + (setUp ? 10 : 0) + (returns ? 10 : 0)));
  return { score, cover, present: presentShare, setUp, setUpBy, returns, missing: missing.slice(0, 4), undelivered, keys: keys.length };
}

// What an S draft has that a clean first pass does not (see scoreDraft).
const QUOTABLE_EN = /\b(?:didn'?t|doesn'?t|don'?t|isn'?t|wasn'?t|aren'?t|not|never|no)\b[^.!?]{1,60}[.;,—–]\s*[^.!?]{1,40}\b(?:did|does|do|is|was|are|will|wins?|won)\b|\b(?:the (?:rule|lesson|point|trick|answer) is|that'?s the (?:whole|real) )|\bnot\b[^.!?,]{1,30},\s*(?:but\s+)?\w/i;
// a short, flat verdict that lands on its own: "Zero.", "thats the list", "delay rating: yes", "no model, no prompt"
const PUNCH_EN = /^\s*["'“]?(?:not\b|no\b|never\b|just\b|zero\b|dead\b|gone\b|nope\b|that'?s it\b|thats it\b|that'?s the \w+|thats the \w+)|:\s*(?:yes|no|zero|none|never|nope|dead|gone)\b|\bno \w+, no \w+/i;
const QUOTABLE_ZH = /不是.{1,14}(?:是|而是)|关键(?:就)?是|就是这|说到底|一句话|与其.{1,10}不如|少.{1,6}比多.{1,6}/;
function sGateMisses(s, ctx, facts, zh) {
  const T = (en, cn) => (zh ? cn : en);
  const miss = [];
  const lines = s.lines.filter((l) => !isMarkerLine(l));
  const body = lines.slice(1);
  const hk = keywords(ctx.hook || lines[0] || '');
  const restate = hk.size >= 2 ? body.find((l) => { const lk = keywords(l); return lk.size && overlap(hk, l) / hk.size >= 0.7 && [...lk].filter((k) => !hk.has(k)).length <= 2; }) : null;
  if (restate) miss.push(T(`a beat only restates the hook (“${clip(restate, 50)}”) — make it add something or cut it`, `有一拍只是把标题又说了一遍（“${clip(restate, 24)}”）——让它加点新东西，或者删掉`));
  const p = facts.promise;
  const end = facts.end || {};
  if (p ? !(p.returns && p.cover >= 0.7) : !(end.callback || end.takeaway || end.score >= 85)) miss.push(T(p ? 'the closing lines do not pay the promise off — come back to it with what you found' : 'the ending does not land on a takeaway or call back to the opening', p ? '结尾没有兑现承诺——回到它，说出你的结论' : '结尾没有落在结论上，也没有呼应开头'));
  const quotable = body.flatMap((l) => [l, ...splitSentences(l)]).some((l) => { const st = textStats(l); const short = zh ? st.chars <= 32 : st.words <= 18; return short && (zh ? QUOTABLE_ZH.test(l) : QUOTABLE_EN.test(l) || REVERSAL_RX.test(lower(l)) || (st.words <= 8 && PUNCH_EN.test(l))); });
  if (!quotable) miss.push(T('no line is quotable on its own — one short line that turns the idea (“The snowball didn’t pay off my debt. The takeout line did.”)', '没有一句能单独被引用——写一句短的、能翻转观点的话（“不是什么神仙产品，是少洗了两次脸。”）'));
  return miss;
}
// Does the body deliver what the hook itself promised? Returns a problem description or null.
function hookDelivery(hook, s, kind, zh) {
  const h = lower(hook);
  if (!h.trim()) return null;
  const T = (en, cn) => (zh ? cn : en);
  const hookEnd = lower(s.t).indexOf(h.trim());
  const body = hookEnd >= 0 ? s.t.slice(hookEnd + h.trim().length) : s.t;
  const b = lower(body);
  const bodyLines = body.split('\n').map((x) => x.trim()).filter(Boolean);
  // "5 mistakes…", "8样东西"
  const lead = leadingCount(' ' + h) || null;
  const zhList = /(\d+)\s*[个种条件样款招本部句类]/.exec(h);
  const N = lead ? parseInt(lead.replace(/[^\d]/g, ''), 10) : zhList ? parseInt(zhList[1], 10) : 0;
  if (N >= 2 && N <= 25) {
    const numbered = bodyLines.filter((l) => /^(?:\d{1,2}\s?[.):、\/]|#\d|\(\d+\)|\[\s?\d{1,2}\s?\]|[①-⑳]|第[一二三四五六七八九十\d]+)/.test(l)).length;
    const bullets = bodyLines.filter((l) => /^[-•*–·]\s/.test(l)).length;
    const ordinals = (b.match(/\b(first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth)\b|第[一二三四五六七八九十]/g) || []).length;
    const heads = kind === 'article' ? bodyLines.filter((l) => isHeadingLine(l)).length : 0;
    const units = kind === 'thread' ? splitThread(body).length : kind === 'carousel' ? bodyLines.filter((l) => !/^(caption|文案|正文)\s*[:：]/i.test(l)).length : 0;
    const items = Math.max(numbered, bullets, ordinals, heads, units);
    if (items < N) return { severity: items ? 'high' : 'med', note: T(`The hook promises ${N}; I can count ${items} in the draft.`, `标题承诺了 ${N} 样，正文里我只数到 ${items} 样。`), fix: T(`Number them (1., 2., 3.…) so a skimmer can check all ${N} are there.`, `给它们编号（1、2、3…），让人一眼能数出 ${N} 样都在。`) };
  }
  // "number 3 cost me…", "第3样…"
  const ref = /(?:\bnumber|\bno\.|#)\s?(\d+)\b/.exec(h) || /第\s?(\d+)\s?[个样条款种招步点]/.exec(h);
  const ZH_NUM = ['零', '一', '二', '三', '四', '五', '六', '七', '八', '九', '十'];
  // "[4]", "4.", "4)", "#4", "number 4", "no. 4", "第4", "第四" all label item 4
  if (ref && !new RegExp(`(?:^|\\n)\\s*(?:\\[\\s?${ref[1]}\\s?\\]|\\(${ref[1]}\\)|${ref[1]}\\s?[.):、/])|(?:\\bnumber|\\bno\\.|#)\\s?${ref[1]}\\b|第\\s?(?:${ref[1]}${ZH_NUM[+ref[1]] ? `|${ZH_NUM[+ref[1]]}` : ''})`).test(b)) {
    return { severity: 'high', note: T(`The hook teases number ${ref[1]}; the draft never gets to a number ${ref[1]}.`, `标题吊了“第${ref[1]}样”的胃口，正文里却找不到第${ref[1]}样。`), fix: T(`Label it in the draft (“${ref[1]}.”) and pay off the tease there.`, `在正文里标出“第${ref[1]}样”，把悬念兑现。`) };
  }
  // "what happened to the 6", "what the 4 had in common"
  const theN = /\bthe (\d+)\b(?=\s+(?:had|that|who|which|were|did|got|survived|left)\b|\s*[.?!)]|\s*$)/.exec(h);
  if (theN && !new RegExp(`\\b${theN[1]}\\b`).test(b)) return { severity: 'high', note: T(`The hook points at “the ${theN[1]}”; the draft never mentions them again.`, `标题提到的“${theN[1]}”在正文里没有再出现。`), fix: T(`Say what happened to the ${theN[1]} — by number — in the body.`, `在正文里交代这${theN[1]}个的下落。`) };
  // named payoffs
  const numsInBody = (b.match(/\d[\d,.]*/g) || []).length;
  const checks = [
    [/\b(the breakdown|the numbers|the receipts|the math|every dollar|tracked every)\b|明细|账单|花费清单/, numsInBody >= 3, T('the breakdown', '明细'), T('at least three real figures', '至少三个真实数字')],
    [/\b(the (real |actual |one )?reason|why)\b|原因|为什么/, (/\b(because|reason|why|turns out|since|so that|which is why|which means|that'?s why|led to|the result)\b|因为|原因|所以|导致|结果|就会/.test(b) || reasoningScore(textStats(body)) >= 1), T('the reason', '原因'), T('a “because”', '一句“因为…”')],
    [/\b(the fix|exactly how|here's how|how i)\b|方法|办法|怎么做/, /\b(fix|fixed|solution|changed|switch|switched|instead|now i|step|first|then)\b|解决|方法|改成|步骤|第一/.test(b), T('the how', '做法'), T('the steps or the fix itself', '具体步骤或解决办法')],
    [/\b(the mistake|my mistake)\b|踩过的坑|踩坑|翻车/, /\b(mistake|wrong|should have|shouldn't have|error|i assumed)\b|错|坑|不该/.test(b), T('the mistake', '踩的坑'), T('the mistake itself, named', '把那个坑说出来')],
    [/\b(the lesson|what i learned|what i wish)\b|教训|学到/, /\b(lesson|learned|learnt|takeaway|now i|next time)\b|学到|教训|下次/.test(b), T('the lesson', '教训'), T('the lesson, stated', '把教训说出来')],
    [/\b(the catch)\b/, /\b(but|catch|except|downside|however|unless)\b/.test(b), T('the catch', '代价'), T('the catch, stated', '把代价说出来')],
  ];
  for (const [rx, ok, what, need] of checks) if (rx.test(h) && !ok) return { severity: 'med', note: T(`The hook promises ${what}; I can't find it in the draft.`, `标题承诺了“${what}”，正文里没找到。`), fix: T(`Give them ${need} — in the body, in plain words.`, `在正文里给出${need}。`) };
  return null;
}

// Judgement notes a writer may waive (ctx.waived). Length and platform hard limits (post_over, stale_hook) are not waivable.
const WAIVABLE = new Set(['promise', 'hook_promise', 'drift', 'example', 'substance', 'jargon', 'ending', 'weak_open', 'unsourced', 'payoff', 'beats', 'figure_mismatch', 'cliche', 'repeat', 'hedge', 'filler', 'passive', 'thin_post', 'wall', 'long_paragraph', 'long_sentence']);
const NOTE_ORDER = ['promise', 'figure_mismatch', 'stale_hook', 'post_over', 'ending', 'payoff', 'weak_open', 'example', 'unsourced', 'wall', 'long_sentence', 'long_paragraph', 'beats', 'cliche', 'repeat', 'hedge', 'filler', 'passive', 'jargon', 'thin_post', 'drift'];
const SEV = { high: 0, med: 1, low: 2 };
const REPEAT_OK = new Set(['a', 'an', 'the', 'it', 'and', 'we', 'i', 'but', 'so', 'then', 'now']);

function draftNotes(s, ctx, kind, facts) {
  const zh = s.isCJK;
  const T = (en, cn) => (zh ? cn : en);
  const longForm = kind === 'article' || kind === 'video';
  const script = kind === 'video' || kind === 'short';
  const notes = [];
  // key: the stable identity of a note across rescores (its kind), for waivers and counting
  const mk = (k, severity, quote, note, fix, extra = {}) => { if (quote) notes.push({ id: `${k}:${hashId(k + '|' + quote)}`, key: k, kind: k, severity, quote: clip(quote, 140), note, fix, ...extra }); };
  const prose = s.sentences.filter((x) => !isMarkerLine(x));
  const sentW = prose.map((x) => ({ x, w: wordsOf(x, zh), l: lower(x) }));
  const totalW = Math.max(1, facts.words);

  // promise set up, kept and returned to
  if (facts.promise) {
    const p = facts.promise;
    if (p.cover < 0.7 || !p.setUp || !p.returns) {
      const bits = [];
      if (p.missing.length) bits.push(T(`These words from your promise never appear in the piece: ${p.missing.join(', ')}.`, `承诺里的这些词在正文里从没出现：${p.missing.join('、')}。`));
      else if (p.cover < 0.7) bits.push(p.undelivered < p.keys ? T('The promise\'s words are there, but only some land in a sentence with a number, a name or a step; the rest only appear where you restate it.', '承诺里的词都出现了，但只有一部分落在带数字、名字或步骤的句子里，其余只出现在你复述它的地方。') : T('The promise\'s words are there, but only where you name it — no sentence with a number, a name or a step delivers it yet.', '承诺里的词都出现了，但只出现在你复述它的地方——还没有哪一句用数字、名字或步骤把它兑现。'));
      if (!p.setUp) bits.push(T('The opening never sets the promise up.', '开头没有把这个承诺立起来。'));
      if (!p.returns) bits.push(T('The ending never comes back to it.', '结尾没有回到这个承诺。'));
      mk('promise', p.cover < 0.4 ? 'high' : 'med', ctx.promise, bits.join(' '), T('Name the promise in your first two paragraphs, pay it off with specifics (numbers, names, steps), and come back to what you found before you close.', '在前两段把承诺说出来，用具体内容（数字、名字、步骤）兑现它，收尾前再回到你的结论。'));
    }
  }
  if (facts.delivery) mk('promise', facts.delivery.severity, ctx.hook, facts.delivery.note, facts.delivery.fix, { source: 'hook', key: 'hook_promise' });
  if (facts.clash) mk('figure_mismatch', 'med', facts.clash.sentence, T(`The hook says “${facts.clash.hook}”; the body says “${facts.clash.body}” and never repeats “${facts.clash.hook}”.`, `标题写的是“${facts.clash.hook}”，正文写的是“${facts.clash.body}”，而且正文里从没出现“${facts.clash.hook}”。`), T('Which one is true? Make the hook and the body carry the same figure.', '哪个是真的？让标题和正文用同一个数字。'));
  if (facts.drift && !facts.stale && (longForm || kind === 'thread')) mk('drift', 'low', ctx.hook, T(`The opening drifts from the hook: “${facts.drift.absent.slice(0, 4).join('”, “')}” never shows up in the first 60 words.`, `开头和标题脱节：“${facts.drift.absent.slice(0, 4).join('”“')}”在开头没有出现。`), T('Repeat the hook\'s figure, name or main noun in the first paragraph.', '在第一段里重复标题里的数字、名字或主要名词。'));
  if (facts.stale) mk('stale_hook', kind === 'post' || kind === 'thread' ? 'med' : 'low', facts.stale, T(`Your draft opens with this line, but your hook is now “${clip(ctx.hook, 70)}”.`, `正文第一句还是旧的，而你现在的标题是“${clip(ctx.hook, 40)}”。`), T('Paste the current hook in as the first line — or go back and score the line you actually open with.', '把现在的标题贴到第一句，或者回去给你真正用的那一句打分。'));

  // thread posts
  if (kind === 'thread' && facts.posts) {
    const over = facts.posts.filter((p) => p.over);
    if (over.length) { const worst = over.slice().sort((a, b) => b.chars - a.chars)[0]; mk('post_over', 'high', worst.text, T(`Post ${worst.n} is ${worst.chars} ${facts.postUnit} — the limit is ${facts.perPostMax}${over.length > 1 ? ` (posts ${over.map((p) => p.n).join(', ')} are all over)` : ''}.`, `第 ${worst.n} 条有 ${worst.chars} 字，上限是 ${facts.perPostMax} 字${over.length > 1 ? `（第 ${over.map((p) => p.n).join('、')} 条都超了）` : ''}。`), T('Split it in two, or cut the sentence that repeats the post before it.', '拆成两条，或者删掉和上一条重复的那句。')); }
    const mid = facts.posts.slice(1, -1).filter((p) => wordsOf(p.text, zh) < 8);
    if (mid.length) mk('thin_post', 'low', mid[0].text, T(`Post ${mid[0].n} is the thinnest in the thread — it adds almost nothing on its own.`, `第 ${mid[0].n} 条是全串最薄的一条，单独看几乎没有信息。`), T('Fold it into its neighbour, or give it one concrete detail.', '并到相邻那条里，或者给它加一个具体细节。'));
  }

  // ending
  if (facts.end.score < 70) mk('ending', facts.end.score < 50 ? 'high' : 'med', facts.end.last, T('The piece stops here without landing. The closing passage has no question, invitation, next step, callback or takeaway.', '文章在这里停了，但没有“落地”：结尾没有问句、邀请、下一步、呼应或结论。'), T('Add a closing beat: return to your opening image, state the one thing to remember, or hand the reader a question.', '加一个收尾：回到开头的画面、说出最该记住的一句，或者把问题交给读者。'));

  // scripts: the payoff has to land before the ask
  if (script) {
    const lt = lower(s.t);
    const ask = /\b(subscribe|follow (me|for|along)|hit (the )?(like|follow|subscribe)|like and|smash|link in (bio|the description)|comment below)\b|关注|三连|点赞|点个赞/.exec(lt);
    if (ask) {
      const pos = ask.index / lt.length;
      const before = lt.slice(Math.floor(ask.index * 0.5), ask.index);
      const askLine = s.sentences.find((x) => lower(x).includes(ask[0])) || ask[0];
      if (pos < 0.5) mk('payoff', 'med', askLine, T('You ask for the follow before you have paid off the hook.', '还没兑现开头的承诺，就先让人关注了。'), T('Payoff first, then one ask, at the end.', '先给结果，最后再提一次请求。'));
      else if (!/\b(so|that's why|the answer|the result|turns out|here's the|which means|the fix|the lesson|bottom line|in short|that's how|the difference|it worked|the trick)\b|结果|所以|答案|原来|这就是|关键/.test(before)) mk('payoff', 'low', askLine, T('I can\'t find the payoff line before your call to action — the moment the script answers its own hook.', '在让人关注之前，没找到那句“兑现”的话——也就是回答开头问题的那一刻。'), T('Add one line that lands the answer (“So the fix was…”) right before the ask.', '在请求之前加一句把答案落地的话（“所以关键是…”）。'));
    }
    if (kind === 'video' && facts.beats < 2) mk('beats', 'med', s.lines[0], T('No beat markers. A script without beats is hard to shoot and easy to ramble in.', '没有分段标记。不分段的脚本难拍，也容易跑题。'), T('Mark the beats: [HOOK], [1], [2], [PAYOFF], [CTA] — or timestamps.', '标出段落：[开场]、[1]、[2]、[结果]、[结尾]，或者直接用时间码。'));
  }

  // opening
  if (longForm) {
    const firstProse = prose.find((x) => !isHeadingLine(x) || /[.。!?！？]$/.test(x)) || prose[0] || '';
    if (WEAK_OPEN_RX.test(lower(firstProse).trim())) mk('weak_open', 'med', firstProse, T('The first sentence clears its throat instead of starting. The reader decides here.', '第一句在清嗓子，没有真正开始。读者就在这里决定走不走。'), T('Cut it and open on your second sentence — or on the most concrete thing in the piece.', '删掉它，从第二句开始——或者用全文最具体的那件事开场。'));
  }

  // concrete examples
  if (longForm) {
    // a short line that points forward ("Here is the part most coverage skipped.") is a transition: judge what follows it
    const paras = s.paragraphs.filter((p) => !isMarkerLine(p)).map((p) => stripTransitions(p, zh)).filter((p) => p && wordsOf(p, zh) >= 45);
    const bare = paras.filter((p) => !hasConcrete(p));
    if (bare.length && (bare.length / Math.max(1, paras.length) >= 0.34 || bare.some((p) => wordsOf(p, zh) >= 80))) {
      const worst = bare.slice().sort((a, b) => wordsOf(b, zh) - wordsOf(a, zh))[0];
      mk('example', 'med', splitSentences(worst.replace(/\n/g, ' '))[0], T(`This paragraph asserts but never shows: no number, name, quote or example${bare.length > 1 ? ` (${bare.length} paragraphs like it)` : ''}.`, `这一段只有论断，没有展示：没有数字、名字、引语或例子${bare.length > 1 ? `（这样的段落有 ${bare.length} 段）` : ''}。`), T('Follow the claim with “For example…” and one real case — yours, or one you can name.', '在论断后面接一句“比如…”，给一个真实的例子：你自己的，或者能点名的。'));
    }
  } else if (totalW >= 25 && !hasConcrete(s.t)) {
    mk('example', 'med', prose[0] || s.lines[0], T('All claim, no proof: there is no number, name, quote or example anywhere in this.', '全是说法，没有凭据：通篇没有数字、名字、引语或例子。'), T('Swap one general sentence for the specific case behind it.', '把一句笼统的话换成它背后的那个具体例子。'));
  }

  // unsourced claims
  if (longForm) {
    const hits = [];
    s.sentences.forEach((x, i) => { if (UNSOURCED_RX.test(x) && !sourced(`${x} ${s.sentences[i + 1] || ''}`)) hits.push(x); });
    if (hits.length) mk('unsourced', hits.length > 1 ? 'high' : 'med', hits[0], T(`A claim with no source next to it${hits.length > 1 ? ` (${hits.length} of these)` : ''}: no name, year or link.`, `这个说法旁边没有出处${hits.length > 1 ? `（共 ${hits.length} 处）` : ''}：没有名字、年份或链接。`), T('Name who found it and when — or cut the claim.', '说清是谁、哪一年得出的结论——否则就删掉。'));
  }

  // walls and long paragraphs
  if (longForm) {
    let run = 0, runStart = '', wall = null;
    for (const p of s.paragraphs) {
      const w = wordsOf(p, zh);
      const brk = isMarkerLine(p.split('\n')[0]) || (p.split('\n').length === 1 && isHeadingLine(p)) || /^[-•*–·\d]/.test(p);
      if (brk) { run = 0; runStart = ''; continue; }
      if (!run) runStart = p;
      run += w;
      if (run > 450 && !wall) wall = runStart;
    }
    if (wall) mk('wall', 'med', splitSentences(wall.replace(/\n/g, ' '))[0], T('From here the piece runs 450+ words without a subheading, list or break. Skimmers leave at walls.', '从这里开始，连着 900 多字没有小标题、列表或停顿。扫读的人看到“墙”就走了。'), T('Drop a subheading where the idea turns.', '在话题转折的地方加一个小标题。'));
    const longP = s.paragraphs.map((p) => ({ p, w: wordsOf(p, zh) })).filter((x) => x.w > 110).sort((a, b) => b.w - a.w);
    if (longP.length) mk('long_paragraph', longP[0].w > 160 ? 'med' : 'low', splitSentences(longP[0].p.replace(/\n/g, ' '))[0], T(`This paragraph runs ${longP[0].w} words${longP.length > 1 ? ` (${longP.length} run past 110)` : ''}.`, `这一段有约 ${longP[0].w * CJK_RULES.ziPerWord} 字${longP.length > 1 ? `（共 ${longP.length} 段超过 220 字）` : ''}。`), T('Break it where the subject changes.', '在换话题的地方断开。'));
  }

  // long sentences (spoken lines get a shorter leash)
  if (longForm || kind === 'short') {
    const thr = script ? 26 : 35;
    const longS = sentW.filter((x) => x.w > thr).sort((a, b) => b.w - a.w);
    if (longS.length) mk('long_sentence', longS[0].w > thr + 12 ? 'med' : 'low', longS[0].x, script
      ? T(`${longS[0].w} words in one breath${longS.length > 1 ? ` (${longS.length} lines over ${thr})` : ''}. Spoken lines need air.`, `一口气约 ${longS[0].w * CJK_RULES.ziPerWord} 字${longS.length > 1 ? `（共 ${longS.length} 句超长）` : ''}。口播需要换气。`)
      : T(`${longS[0].w} words in one sentence${longS.length > 1 ? ` (${longS.length} run past ${thr})` : ''}.`, `这一句约 ${longS[0].w * CJK_RULES.ziPerWord} 字${longS.length > 1 ? `（共 ${longS.length} 句超过 ${thr * CJK_RULES.ziPerWord} 字）` : ''}。`),
    T('Find the “and” or “which” in the middle and put a full stop there.', '找到中间那个“而且”“然后”，在那里断句。'));
  }

  // clichés
  const lt = lower(s.t);
  // "一整个" is slang only as an intensifier before a feeling or verb ("一整个爱住"); "一整个冬天" is just a whole winter
  const cl = CLICHES.filter((c) => (c === '一整个' ? ZH_YIZHENGGE.test(s.t) : lt.includes(c)));
  const clQuote = (c) => (c === '一整个' ? s.sentences.find((x) => ZH_YIZHENGGE.test(x)) : s.sentences.find((x) => lower(x).includes(c)));
  if (cl.length) mk('cliche', cl.length > 1 ? 'med' : 'low', clQuote(cl[0]) || cl[0], T(`Stock phrasing: “${cl.slice(0, 3).join('”, “')}”. Readers skim straight past it.`, `套话：“${cl.slice(0, 3).join('”“')}”。读者会直接跳过。`), T('Say the plain thing it stands for.', '把它想说的那件事直接说出来。'));

  // repetition
  if (longForm) {
    // only a content word or a 2+ word phrase repeated three times is a tic; "The… The… The…" is just English
    // (and deliberate anaphora like "first day, first year" is left alone)
    const opener = (l) => {
      const z = /^[^a-z㐀-鿿]*([㐀-鿿]{2,4})/.exec(l);
      if (z) return /^[我这那]/.test(z[1]) ? { one: null, two: z[1].slice(0, 4).length >= 4 ? z[1].slice(0, 4) : null } : { one: z[1].slice(0, 2), two: null };
      const ws = (l.match(/[a-z][a-z']*/g) || []).slice(0, 2);
      return { one: ws[0] && !FUNCTION_WORDS.has(ws[0]) && !REPEAT_OK.has(ws[0]) ? ws[0] : null, two: ws.length === 2 && !(FUNCTION_WORDS.has(ws[0]) && FUNCTION_WORDS.has(ws[1])) ? ws.join(' ') : null };
    };
    for (let i = 0; i + 2 < sentW.length; i++) {
      const o = [0, 1, 2].map((d) => opener(sentW[i + d].l));
      const a = (o[0].two && o.every((x) => x.two === o[0].two) && o[0].two) || (o[0].one && o.every((x) => x.one === o[0].one) && o[0].one);
      if (a) { mk('repeat', 'low', sentW.slice(i, i + 3).map((x) => clip(x.x, 40)).join(' / '), T(`Three sentences in a row open with “${a}”.`, `连续三句都用“${a}”开头。`), T('Start the middle one somewhere else.', '把中间那句换个开头。')); break; }
    }
    if (!notes.some((n) => n.kind === 'repeat') && !zh) {
      const skip = keywords(`${ctx.topic || ''} ${ctx.promise || ''} ${ctx.hook || ''}`);
      const counts = {};
      for (const w of s.wordList) { const lw = w.toLowerCase().replace(/[^a-z]/g, ''); if (lw.length >= 5 && !STOP.has(lw) && !COMMON_WORDS.has(lw) && !skip.has(stem(lw))) counts[lw] = (counts[lw] || 0) + 1; }
      const lim = Math.max(5, ceil((totalW / 300) * 5));
      const top = Object.entries(counts).sort((a, b) => b[1] - a[1])[0];
      if (top && top[1] >= lim && top[1] / totalW > 0.012) mk('repeat', 'low', top[0], T(`“${top[0]}” appears ${top[1]} times in ${totalW} words.`, `“${top[0]}”出现了 ${top[1]} 次。`), T('Vary it, or cut the sentences where it is doing no work.', '换个说法，或者删掉它不起作用的那些句子。'));
    }
  }

  // hedges and filler
  const hedged = sentW.map((x) => ({ x: x.x, n: (x.l.match(HEDGE_RX) || []).length })).filter((x) => x.n);
  const hedgeN = hedged.reduce((a, x) => a + x.n, 0);
  if (hedgeN >= (longForm ? 4 : 2) && hedgeN / totalW > (longForm ? 1 / 180 : 1 / 60)) {
    const words = [...new Set((lt.match(HEDGE_RX) || []))].slice(0, 3);
    mk('hedge', hedgeN / totalW > 1 / 70 ? 'med' : 'low', hedged.sort((a, b) => b.n - a.n)[0].x, T(`${hedgeN} hedges (“${words.join('”, “')}”). Each one tells the reader you are not sure.`, `${hedgeN} 处含糊其辞（“${words.join('”“')}”）。每一处都在告诉读者你自己也不确定。`), T('Keep a hedge only where you are honestly unsure; state the rest flat.', '只在真的不确定的地方保留，其余直接下结论。'));
  }
  const fillerBy = sentW.map((x) => ({ x: x.x, n: FILLER.reduce((a, r) => a + (x.x.match(r) || []).length, 0) })).filter((x) => x.n);
  const fillerN = fillerBy.reduce((a, x) => a + x.n, 0);
  if (fillerN >= 3 && fillerN / totalW > 0.03) mk('filler', 'low', fillerBy.sort((a, b) => b.n - a.n)[0].x, T(`${fillerN} filler words (just, really, basically, actually…). Delete them and nothing is lost.`, `${fillerN} 个口头填充词（然后、其实、真的、就是…）。删掉也不影响意思。`), T('Delete them one by one and re-read: keep only the ones you miss.', '逐个删掉再读一遍，只留下你真的舍不得的。'));

  // passive clusters
  if (longForm && !zh) {
    const pv = sentW.map((x) => PASSIVE_RX.test(x.x));
    let cluster = -1;
    for (let i = 0; i < pv.length && cluster < 0; i++) if (pv.slice(i, i + 5).filter(Boolean).length >= 3) cluster = pv.indexOf(true, i);
    if (cluster >= 0) mk('passive', 'low', sentW[cluster].x, T('A run of passive sentences starts here — things happen, but nobody does them.', '从这里开始连着几句被动句：事情发生了，却看不到是谁做的。'), T('Put the doer first: “X did Y”.', '把做事的人放到句首。'));
  }

  // jargon without a gloss
  if (longForm && !zh) {
    const skip = keywords(`${ctx.topic || ''} ${ctx.promise || ''} ${ctx.hook || ''}`);
    const terms = [];
    const judged = new Set(); // a term is judged at its first mention only: glossed there, it is glossed for the whole piece
    for (const m of s.t.matchAll(/\b[A-Za-z]{12,}\b|\b[A-Z]{2,6}\b/g)) {
      const w = m[0];
      const acr = w === w.toUpperCase();
      if (judged.has(lower(w))) continue;
      judged.add(lower(w));
      if (terms.includes(w) || (acr ? COMMON_ACR.has(w) : COMMON_LONG.has(w.toLowerCase())) || skip.has(stem(w))) continue;
      if (!acr && /(ing|tion|tions|ment|ments|ness|ally|able|ibly)$/.test(w.toLowerCase()) && w.length < 14) continue;
      const around = s.t.slice(Math.max(0, m.index - 30), m.index + w.length + 45);
      // glossed when a few words after it open a bracket or a dash, or say "which is", "or", "a kind of", "is a", "means"
      const glossed = new RegExp(`\\b${w}\\b(?:[\\s,]+[\\w'’-]+){0,3}?\\s*(?:\\(|—|–|\\s-\\s|:)|\\b${w}\\b(?:[\\s,]+[\\w'’-]+){0,3}?[\\s,]+(?:or|which (?:is|are|means)|that is|i\\.e\\.|a (?:kind|type|form|sort) of|an? (?:kind|type|form|sort) of|is an?|are an?|is the|is when|is what|means|stands for)\\b|\\b${w}\\b,\\s+(?:the|a|an|which|who)\\s+\\w+|\\(${w}\\)|(called|known as|so-called|short for)\\s+("|“)?${w}`, 'i').test(around) || s.t.split(w).length > 4 || /^\[/.test(s.t.slice(Math.max(0, m.index - 1), m.index));
      if (!glossed) terms.push(w);
      if (terms.length >= 3) break;
    }
    if (terms.length) mk('jargon', 'low', s.sentences.find((x) => x.includes(terms[0])) || terms[0], T(`Used without a gloss: ${terms.join(', ')}. A reader outside the field stalls here.`, `没有解释就用了：${terms.join('、')}。圈外读者会卡在这里。`), T('Add five words of explanation the first time each one appears.', '第一次出现时加半句解释。'));
  }

  notes.sort((a, b) => SEV[a.severity] - SEV[b.severity] || NOTE_ORDER.indexOf(a.kind) - NOTE_ORDER.indexOf(b.kind));
  const top = notes.slice(0, 7);

  // one positive note: their most concrete line
  let best = null;
  const namedHere = draftNamed(s, ctx);
  for (const x of sentW) {
    if (x.w < 6 || x.w > 40 || top.some((n) => n.quote === clip(x.x, 140)) || (ctx.hook && lower(ctx.hook).includes(x.l.trim()))) continue;
    // concreteness is a named thing doing something, or a measured result — not beat indices or ranges ("4 thru 46")
    const body = x.x.replace(/^\s*(?:\[[^\]]{1,40}\]|【[^】]{1,20}】|\d{1,2}[.):、]|#\d+)\s*/, '').replace(/\b\d+\s*(?:thru|through|to|[-–])\s*\d+\b/gi, ' ');
    const bl = lower(body);
    const measured = (bl.match(MONEY_RX) || []).length + (bl.match(TIME_RX) || []).length + (bl.match(PCT_RX) || []).length + (body.match(/\d+\s*(?:块|元|天|小时|分钟|周|个月|年|%|斤|倍)/g) || []).length;
    const bareNums = Math.max(0, (body.match(/\d[\d,.]*/g) || []).length - measured);
    const namesIn = namedHere.filter((nm) => bl.includes(lower(nm))).length + (body.match(/(?<=[a-z,;:]\s)[A-Z][a-z]{2,}/g) || []).length;
    const acted = (/\b(i|we|my|he|she|they)\b/.test(bl) && PAST.test(bl)) || /我.{0,12}了/.test(body);
    const filler = /\b(?:basically|kind of|sort of|pretty much|the same|we skip|skip those|whatever|stuff)\b|差不多|之类的|跳过/.test(bl);
    const sc = measured * 2 + bareNums * 0.5 + Math.min(3, namesIn * 1.5) + (namesIn && acted ? 1.5 : acted ? 1 : 0) + (/["“「]/.test(body) ? 2 : 0) - (filler ? 2 : 0);
    if (sc >= 3 && (!best || sc > best.sc)) best = { x: x.x, sc };
  }
  // the first sentence is already as high as it goes: never tell the writer to move it up
  const isFirst = best && sentW.length && best.x === sentW.find((x) => !isHeadingLine(x.x) || /[.。!?！？]$/.test(x.x))?.x;
  if (best) top.push({ id: `strong:${hashId('strong|' + best.x)}`, key: 'strong', kind: 'strong', severity: 'low', positive: true, quote: clip(best.x, 140), note: T('Your most concrete line. This is what the rest should sound like.', '全篇最具体的一句。其余的句子都该向它看齐。'), fix: isFirst || best.x === sentW[0].x ? T('Keep it up top, and write two more like it.', '把它留在开头，再写两句这样的。') : T('Move it higher, or write two more like it.', '把它往前放，或者再写两句这样的。') });
  return top;
}

// The hook's headline figure against the body: same unit (currency, %, 块/元, x/倍), never repeated, and a different
// figure with that unit in the body ("$200 more a year" over "roughly $300 extra"; "50块以内" over items adding to 160块).
const FIG_UNITS = [
  ['cur', /[$€£¥]\s?(\d[\d,]*(?:\.\d+)?)\s?(k|m)?\b|\b(\d[\d,]*(?:\.\d+)?)\s?(?:dollars|bucks|usd|euros?)\b/gi],
  ['pct', /(\d+(?:\.\d+)?)\s?(?:%|percent\b|per cent\b)/gi],
  ['yuan', /(\d+(?:\.\d+)?)\s?(?:块钱?|元|rmb)|([百千万])元/gi],
  ['x', /\b(\d+(?:\.\d+)?)\s?x\b|(\d+(?:\.\d+)?)\s?倍/gi],
];
function unitFigures(text) {
  const out = [];
  for (const [u, rx] of FIG_UNITS) for (const m of String(text).matchAll(rx)) {
    const zhn = { 百: 100, 千: 1000, 万: 10000 };
    let v = m[1] || m[3] || m[2] || '';
    v = zhn[v] ? zhn[v] : Number(String(v).replace(/,/g, '')) * (/k/i.test(m[2] || '') && u === 'cur' ? 1000 : /m/i.test(m[2] || '') && u === 'cur' ? 1e6 : 1);
    if (Number.isFinite(v)) out.push({ u, v, text: m[0].trim(), index: m.index });
  }
  return out.sort((a, b) => a.index - b.index);
}
function figureClash(hook, body) {
  const hf = unitFigures(hook)[0];
  if (!hf) return null;
  const bf = unitFigures(body).filter((x) => x.u === hf.u);
  if (!bf.length || bf.some((x) => x.v === hf.v) || String(body).includes(hf.text)) return null;
  const other = bf[0];
  const sentence = splitSentences(String(body).replace(/\n/g, ' ')).find((x) => x.includes(other.text)) || other.text;
  return { hook: hf.text, body: other.text, sentence };
}
const TRANSITION_END_RX = /^(?:here(?:'s| is| are)\b|this is where\b|so\b|but\b|which brings|now\b|接下来|先说|问题是)|[:：]\s*$|\b(?:here(?:'s| is| are)|this is where)\b[^.!?]*[.!?]?\s*$/i;
function isTransition(x, zh) { const t = String(x).trim(); return !!t && (zh ? [...t].length <= 30 : wordsOf(t, false) < 14) && TRANSITION_END_RX.test(lower(t)); }
function stripTransitions(p, zh) {
  const sents = splitSentences(String(p).replace(/\n/g, ' '));
  while (sents.length && isTransition(sents[0], zh)) sents.shift();
  return sents.join(' ');
}
// What ties a hook to the draft's opening (~60 words after markup): content stems, names, figures and years.
// The opening has not drifted when it repeats the hook's figure, year or a name, or shares two content stems.
function hookTies(hook, s, zh) {
  const h = String(hook || '');
  if (!h.trim()) return { carried: false, ties: [], absent: [] };
  const opening = zh ? [...s.t].slice(0, 120).join('') : (s.t.match(/\S+/g) || []).slice(0, 60).join(' ');
  const ol = lower(opening);
  const ties = [], absent = [];
  let strong = false;
  for (const n of new Set(h.match(/\d[\d,.]*/g) || [])) { const d = n.replace(/[,.]+$/, ''); if (ol.includes(d)) { ties.push(d); strong = true; } else absent.push(d); }
  for (const nm of properNouns(h)) { if (ol.includes(lower(nm))) { ties.push(nm); strong = true; } else absent.push(nm); }
  if (zh) {
    for (const k of zhPromiseTerms(h)) { if (zhPieceShare(k, opening) >= 0.5) ties.push(k); else absent.push(k); }
  } else {
    const ok = stemSet(opening.replace(/(\w)-(\w)/g, '$1 $2'));
    for (const w of promiseWords(h.replace(/(\w)-(\w)/g, '$1 $2'))) { if (/^\d/.test(w) || ties.includes(w) || absent.includes(w)) continue; if (ok.has(pstem(w))) ties.push(w); else absent.push(w); }
  }
  const words = ties.filter((x) => !/^\d/.test(x));
  return { carried: strong || words.length >= 2, ties: [...new Set(ties)], absent: [...new Set(absent)].filter((x) => !ties.includes(x)) };
}
export function scoreDraft(text, ctx = {}) {
  const spec = specFor(ctx.platform, ctx.kind) || { bodyUnit: 'w', bodyMin: 50, bodyIdeal: [100, 600], bodyMax: 3000 };
  const kind = ctx.kind || 'post';
  // beat markers ("[1 THE MYTH]", "[HOOK]", "【开头】", "(0:15)") are structure, not prose: they are counted as beats
  // and stripped before any prose check; in a script (or any beat-marked draft) every line is its own paragraph
  const s0 = textStats(text);
  const markedLines = s0.lines.filter((l) => BEAT_MARK_RX.test(l)).length;
  const lineParas = kind === 'short' || kind === 'video' || markedLines >= 2;
  const cleanText = markedLines || lineParas ? s0.t.split('\n').map((l) => l.replace(BEAT_MARK_RX, '').trim()).filter((l, i, a) => l || (!lineParas && a[i - 1])).join(lineParas ? '\n\n' : '\n') : s0.t;
  const s = cleanText === s0.t ? s0 : textStats(cleanText);
  const zh = s.isCJK;
  const T = (en, cn) => (zh ? cn : en);
  const t = norm(s.t);
  const m = bodyMeasure(cleanText.trim() ? cleanText : text, kind, spec);
  const words = zh ? ceil(s.zi / CJK_RULES.ziPerWord) : s.words; // word-equivalents
  if (s.chars < 10) return { score: 0, grade: 'D', dims: {}, why: {}, tips: [T('Nothing to score yet. Ugly first drafts are allowed — encouraged, even.', '还没有可以打分的内容。初稿写得丑没关系，先写出来。')], notes: [], complete: false, measure: m, words: s.words, lang: s.lang };
  const gib = looksGibberish(s);
  const [lo, hi] = m.ideal;
  const urgent = [];
  const dimTip = {};
  const why = {};
  const facts = { words };
  const waived = new Set(Array.isArray(ctx.waived) ? ctx.waived.map(String) : []);

  // 1. length
  const length = fitScore(m.n, m.ideal, m.max);
  why.length = T(`${m.n} ${m.unit}; the sweet spot is ${lo}–${hi}`, `${m.n} ${m.unit === 'posts' ? '条' : m.unit === 'lines' ? '行' : '字'}；最佳 ${lo}–${hi}`);
  if (m.n < m.min) urgent.push(T(`Too short to ship: ${m.n} ${m.unit}, minimum ${m.min}. Aim for ${lo}–${hi}.`, `还太短：现在 ${m.n}，至少 ${m.min}，最好 ${lo}–${hi}。`));
  else if (m.n > m.max) urgent.push(T(`Over the limit: ${m.n} ${m.unit}, max ${m.max}. Cut your second-best idea.`, `超出上限：现在 ${m.n}，最多 ${m.max}。删掉第二重要的那个点。`));
  else if (length < 80) dimTip.length = m.n < lo ? T(`Room to add value: ${m.n} ${m.unit}, sweet spot is ${lo}–${hi}.`, `还有空间：现在 ${m.n}，最佳 ${lo}–${hi}。`) : T(`Running long: ${m.n} ${m.unit}, sweet spot is ${lo}–${hi}.`, `偏长：现在 ${m.n}，最佳 ${lo}–${hi}。`);

  // 2. structure
  let str = 50;
  const strWhy = [];
  const hookKeys = keywords(ctx.hook || '');
  const head = kind === 'article' || kind === 'video' ? s.t.slice(0, 500) : kind === 'thread' ? (splitThread(text)[0] || '') : (s.lines[0] || '');
  let hookCarried = hookKeys.size ? overlap(hookKeys, head) / hookKeys.size : 0.5;
  // a first sentence that shares the hook's key terms carries it, even when the hook runs longer than the opening
  const firstSent = (s.sentences.find((x) => !isMarkerLine(x)) || '').replace(/^\s*\[[^\]]{1,40}\]:?\s*/, '');
  const firstShare = hookKeys.size ? overlap(hookKeys, firstSent) : 0;
  if (hookKeys.size && (firstShare >= Math.min(3, hookKeys.size) || firstShare / hookKeys.size >= 0.4)) hookCarried = Math.max(hookCarried, 0.6);
  // ties between hook and opening (~60 words): shared stems, names, figures and years — not exact words
  const tie = hookTies(ctx.hook || '', s, zh);
  const carriedByFirstLine = hookCarried; // the stale-hook check is about the first line itself
  if (hookKeys.size && tie.carried) hookCarried = Math.max(hookCarried, 0.6);
  const driftWaived = waived.has('drift');
  if (driftWaived) hookCarried = Math.max(hookCarried, 0.6);
  facts.drift = hookKeys.size && hookCarried < 0.6 ? tie : null;
  if (hookKeys.size) strWhy.push(hookCarried >= 0.6 ? T(`the opening carries the hook${tie.ties.length ? ` (ties: “${tie.ties.slice(0, 4).join('”, “')}”)` : ''}`, `开头接住了标题${tie.ties.length ? `（连接：“${tie.ties.slice(0, 4).join('”“')}”）` : ''}`) : T(`the opening drifts from the hook${tie.absent.length ? ` (absent: “${tie.absent.slice(0, 4).join('”, “')}”)` : ''}`, `开头和标题脱节${tie.absent.length ? `（没出现：“${tie.absent.slice(0, 4).join('”“')}”）` : ''}`));
  let posts = null;
  if (kind === 'post') {
    const longish = zh ? s.chars > 70 : s.elen > 140;
    if (longish ? s.lines.length >= 2 : true) { str += 22; strWhy.push(T(`${s.lines.length} line${s.lines.length > 1 ? 's' : ''}`, `${s.lines.length} 行`)); } else { dimTip.structure = T('Break it into 2–4 short lines. Walls of text get scrolled past.', '拆成 2–4 行短句。一整块文字会被直接划走。'); strWhy.push(T('one block of text', '一整块文字')); }
    str += round(hookCarried * 28);
  } else if (kind === 'thread') {
    const parts = splitThread(text);
    const perMax = zh ? floor((spec.perPostMax || 280) / CJK_RULES.charsPerZi) : (spec.perPostMax || 280);
    posts = parts.map((p, i) => { const st = textStats(p); const chars = zh ? st.chars : st.elen; return { n: i + 1, chars, over: chars > perMax }; });
    facts.posts = posts.map((p, i) => ({ ...p, text: parts[i] })); facts.perPostMax = perMax; facts.postUnit = zh ? '字' : 'chars';
    const over = posts.filter((p) => p.over);
    if (!over.length) str += 20; else dimTip.structure = T(`Post${over.length > 1 ? 's' : ''} ${over.map((p) => p.n).join(', ')} ${over.length > 1 ? 'are' : 'is'} over the ${perMax}-char limit.`, `第 ${over.map((p) => p.n).join('、')} 条超过了 ${perMax} 字上限。`);
    strWhy.push(over.length ? T(`${over.length} post${over.length > 1 ? 's' : ''} over the limit`, `${over.length} 条超长`) : T(`${posts.length} posts, all within ${perMax}`, `${posts.length} 条，都在 ${perMax} 字以内`));
    if (posts.length >= 3) str += 12;
    str += round(hookCarried * 18);
    const last = lower(parts[parts.length - 1] || '');
    if (ctaFound(last) || /[?？]/.test(last) || /(tl;?dr|recap|summary|总结)/.test(last)) str += 10; else if (!dimTip.structure) dimTip.structure = T('End the thread with a recap or a question — the last post decides the replies.', '最后一条用总结或提问收尾——回复数由它决定。');
  } else if (kind === 'article') {
    const heads = s.lines.filter((l) => isHeadingLine(l)).length;
    if (heads >= 3) str += 24; else if (heads >= 1) str += 12; else dimTip.structure = T('Add subheadings. Most readers skim before they commit.', '加上小标题。多数读者先扫一眼再决定读不读。');
    strWhy.push(T(`${heads} subheading${heads === 1 ? '' : 's'}`, `${heads} 个小标题`));
    const longParas = s.paragraphs.filter((p) => wordsOf(p, zh) > 110).length;
    if (!longParas) str += 12; else { strWhy.push(T(`${longParas} long paragraph${longParas > 1 ? 's' : ''}`, `${longParas} 段过长`)); if (!dimTip.structure) dimTip.structure = T(`${longParas} paragraph${longParas > 1 ? 's run' : ' runs'} past ~110 words. Break ${longParas > 1 ? 'them' : 'it'} up.`, `有 ${longParas} 段超过约 220 字，拆开。`); }
    str += round(hookCarried * 14);
  } else if (kind === 'video') {
    const beats = s0.lines.filter((l) => /^\s*(\[|【|\(|#|\d+[.):]|\d+:\d\d|hook|intro|cold open|beat|scene|part|b-?roll|cut to|outro|cta|开场|片头|正片|结尾)/i.test(l)).length;
    facts.beats = beats;
    if (beats >= 4) str += 24; else if (beats >= 2 || s.paragraphs.length >= 5) str += 14; else dimTip.structure = T('Mark your beats ([HOOK], [1], [2], [CTA] or timestamps). A script without beats is a ramble.', '标出段落（[开场]、[1]、[2]、[结尾] 或时间码）。不分段的脚本容易跑题。');
    strWhy.push(T(`${beats} beat marker${beats === 1 ? '' : 's'}`, `${beats} 个分段标记`));
    str += round(hookCarried * 18);
    if (s.paragraphs.length >= 4 || s.lines.length >= 8) str += 8;
  } else if (kind === 'short') {
    if (s.lines.length >= 3) str += 20; else dimTip.structure = T('Write it beat by beat — one line per shot or sentence, at least 3 beats.', '一拍一行地写——每个镜头或每句话一行，至少 3 拍。');
    strWhy.push(T(`${s.lines.length} beat${s.lines.length === 1 ? '' : 's'}`, `${s.lines.length} 拍`));
    str += round(hookCarried * 24);
    if (s.lines.length <= 16) str += 6;
  } else if (kind === 'carousel') {
    const slideMax = zh ? 70 : 140;
    const slideish = s.lines.filter((l) => { const st = textStats(l); return (zh ? st.chars : st.elen) <= slideMax; }).length;
    if (slideish >= 4) str += 22; else dimTip.structure = T('One short line per slide. If a slide needs a paragraph, it needs two slides.', '一页一行短句。一页要写一段话，就该拆成两页。');
    const hasCaption = /caption\s*[:：]|文案\s*[:：]|正文\s*[:：]/i.test(s.t);
    str += 12; // the caption is written in the Package stage, so a draft is never asked for one
    strWhy.push(T(`${slideish} slide lines${hasCaption ? ', caption included' : ''}`, `${slideish} 行图文${hasCaption ? '，含配文' : ''}`));
    str += round(hookCarried * 16);
  }
  str = clamp(str);
  why.structure = strWhy.join(T(', ', '，'));

  // 3. readability
  let read = 100;
  const script = kind === 'video' || kind === 'short';
  const longThr = script ? 26 : 32;
  const sentLens = s.sentences.filter((x) => !isMarkerLine(x)).map((x) => wordsOf(x, zh)).filter((n) => n > 0);
  const avg = sentLens.length ? sentLens.reduce((a, b) => a + b, 0) / sentLens.length : 0;
  if (avg > 22) read -= clamp(round((avg - 22) * 4), 0, 40);
  const longS = sentLens.filter((n) => n > longThr).length;
  read -= Math.min(24, longS * 8);
  const fillerN = FILLER.reduce((n, r) => n + (s.t.match(r) || []).length, 0);
  const fillerHeavy = words > 30 && fillerN / words > 0.035;
  if (fillerHeavy) read -= 12;
  if (gib) read = 5;
  read = clamp(read);
  why.readability = T(`average ${round(avg)} words a sentence${longS ? `, ${longS} over ${longThr}` : ''}${fillerHeavy ? `, ${fillerN} filler words` : ''}`, `平均每句约 ${round(avg * CJK_RULES.ziPerWord)} 字${longS ? `，${longS} 句过长` : ''}${fillerHeavy ? `，${fillerN} 个填充词` : ''}`);
  if (read < 85) dimTip.readability = fillerHeavy && !(avg > 22 || longS) ? T('Filler alert (“just”, “really”, “basically”…). Delete them and nothing is lost.', '填充词太多（然后、其实、真的…）。删掉也不影响意思。') : T('Sentences are running long. Read it out loud; put a full stop wherever you breathe.', '句子偏长。出声读一遍，在换气的地方加句号。');

  // 4. substance
  const shortKind = !(kind === 'article' || kind === 'video');
  let sub = shortKind ? 32 : 25; // a short piece cannot carry as much evidence as an essay
  const subWhy = [];
  const nums = (s.t.match(/\d[\d,.]*/g) || []).length + (zh ? (s.t.match(ZH_NUM_RX) || []).length : 0);
  sub += Math.min(18, nums * (shortKind ? 6 : 3));
  const exScore = reasoningScore(s);
  const ex = round(exScore);
  sub += Math.min(20, round(exScore * (shortKind ? 8 : 5)));
  const named = draftNamed(s, ctx).length;
  sub += Math.min(10, named * 2);
  const quoted = /["“”「」]/.test(s.t);
  if (quoted) sub += 5;
  const topicKeys = keywords(`${ctx.topic || ''} ${ctx.promise || ''}`);
  // sentences that only paste the promise back do not cover the topic
  const coverText = String(ctx.promise || '').trim() ? s.sentences.filter((x) => !isPromiseCopy(ctx.promise, x)).join('\n') : s.t;
  const topicHit = topicKeys.size ? overlap(topicKeys, coverText) : 0;
  const cover = topicKeys.size ? topicHit / topicKeys.size : 0.5;
  sub += round(cover * 17);
  const uniq = s.wordList.length ? new Set(s.wordList.map((w) => w.toLowerCase())).size / s.wordList.length : 0.6;
  if (uniq > 0.45 || zh) sub += 5;
  const unsourced = kind === 'article' || kind === 'video' ? s.sentences.filter((x, i) => UNSOURCED_RX.test(x) && !sourced(`${x} ${s.sentences[i + 1] || ''}`)).length : 0;
  sub -= Math.min(12, unsourced * 4);
  if (waived.has('substance')) sub = Math.max(sub, 70);
  if (waived.has('unsourced')) sub += Math.min(12, unsourced * 4);
  sub = clamp(sub);
  subWhy.push(T(`${nums} number${nums === 1 ? '' : 's'}`, `${nums} 个数字`), T(`${ex} example/reasoning marker${ex === 1 ? '' : 's'}`, `${ex} 处举例/因果`), T(`${named} named thing${named === 1 ? '' : 's'}`, `${named} 个专名`));
  if (quoted) subWhy.push(T('a quote', '有引语'));
  // which topic words were found and which were not; each counts once, however often it is repeated (no reward for stuffing)
  const topicWordsOf = (() => { const seen = new Map(); for (const w of textStats(`${ctx.topic || ''} ${ctx.promise || ''}`).wordList) { const k = stem(w.toLowerCase()); if (topicKeys.has(k) && !seen.has(k)) seen.set(k, w.toLowerCase()); } for (const k of topicKeys) if (!seen.has(k)) seen.set(k, k); return seen; })();
  const coverKeys = keywords(coverText);
  const tFound = [...topicWordsOf].filter(([k]) => coverKeys.has(k) || (/[㐀-鿿]/.test(k) && coverText.includes(k))).map(([, w]) => w);
  const tMissing = [...topicWordsOf].filter(([, w]) => !tFound.includes(w)).map(([, w]) => w);
  if (topicKeys.size) subWhy.push(T(`${topicHit}/${topicKeys.size} topic words covered${tFound.length ? ` (found: ${tFound.slice(0, 6).join(', ')}` : ' ('}${tMissing.length ? `${tFound.length ? '; ' : ''}not found: ${tMissing.slice(0, 6).join(', ')}` : ''})`, `覆盖了 ${topicHit}/${topicKeys.size} 个主题词${tFound.length ? `（有：${tFound.slice(0, 6).join('、')}` : '（'}${tMissing.length ? `${tFound.length ? '；' : ''}没有：${tMissing.slice(0, 6).join('、')}` : ''}）`));
  if (unsourced) subWhy.push(T(`${unsourced} unsourced claim${unsourced > 1 ? 's' : ''}`, `${unsourced} 处没有出处的说法`));
  why.substance = subWhy.join(T(', ', '，'));
  if (sub < 70) dimTip.substance = unsourced ? T('Back the big claims: name who found it and when, or cut them.', '给大的论断找出处：谁、哪一年；找不到就删。')
    : !nums ? T('It\'s all claims, no proof. Add a number or a specific example so they believe you.', '全是说法，没有凭据。加一个数字或具体例子，读者才会信。')
      : !ex ? T('Show, don\'t assert: add one concrete example (“for example…”, “last week I…”).', '别只下结论，展示出来：加一个具体例子（“比如…”“上周我…”）。')
        : topicKeys.size && cover < 0.5 ? T(`It drifts from the topic: only ${topicHit} of your ${topicKeys.size} topic words show up in the draft.`, `有点跑题：${topicKeys.size} 个主题词里只出现了 ${topicHit} 个。`)
          : !named && !quoted ? T('Name names: a brand, a tool, a person, a place — or quote what someone actually said.', '点名：品牌、工具、人、地点——或者引用别人的原话。')
            : T('Go one level more concrete: the exact figure, the exact words, the exact step.', '再具体一层：确切的数字、原话、具体的步骤。');

  // 5. ending — judged on the closing passage, not the final sentence alone
  const endRes = endingCheck(kind === 'thread' ? textStats(splitThread(text).slice(-2).join('\n\n')) : s, ctx, zh);
  const end = waived.has('ending') ? Math.max(endRes.score, 70) : endRes.score;
  facts.end = endRes;
  why.ending = endRes.why;
  facts.end = { ...endRes, score: end };
  if (end < 70) dimTip.ending = T('The ending just… stops. Close with a question, a next step, or a line that calls back to your opening.', '结尾戛然而止。用一个问题、下一步，或者呼应开头的一句话收尾。');

  // 6. promise — only when one was given
  const dims = { length, structure: str, readability: read, substance: sub, ending: end };
  if (String(ctx.promise || '').trim()) {
    const p = promiseCheck(ctx.promise, s, zh);
    if (p) {
      if (waived.has('promise')) { p.setUp = true; p.returns = true; p.missing = []; p.cover = Math.max(p.cover, 0.7); p.score = Math.max(p.score, clamp(round(30 + 50 * p.cover + 20))); }
      facts.promise = p;
      dims.promise = p.score;
      why.promise = T(`${round(p.present * 100)}% of the promise's words appear${p.missing.length ? ` (missing: ${p.missing.join(', ')})` : ''}; ${p.setUp ? (p.setUpBy ? `set up in the opening (opening carries ${p.setUpBy})` : 'set up in the opening') : 'not set up in the opening'}; ${p.returns ? 'returned to at the end' : 'never returned to'}`, `承诺里的词出现了 ${round(p.present * 100)}%${p.missing.length ? `（没出现：${p.missing.join('、')}）` : ''}；${p.setUp ? (p.setUpBy ? `开头立住了（开头有${p.setUpBy}）` : '开头立住了') : '开头没立起来'}；${p.returns ? '结尾回到了它' : '结尾没有回到它'}`);
      if (p.score < 80) dimTip.promise = T(`You promised “${clip(ctx.promise, 60)}”. ${p.missing.length ? `The piece never says: ${p.missing.slice(0, 4).join(', ')}. ` : ''}${!p.setUp ? 'Set it up in the opening. ' : ''}${!p.returns ? 'Come back to it at the end.' : ''}${!p.missing.length && p.setUp && p.returns ? (p.undelivered < p.keys ? 'Its words are there, but only some land in a sentence with a number, a name or a step — the rest only appear where you restate it.' : 'Its words are there, but no sentence delivers it with a number, a name or a step yet.') : ''}`.trim(), `你承诺的是“${clip(ctx.promise, 30)}”。${p.missing.length ? `正文里从没出现：${p.missing.slice(0, 4).join('、')}。` : ''}${!p.setUp ? '在开头把它立起来。' : ''}${!p.returns ? '结尾要回到它。' : ''}${!p.missing.length && p.setUp && p.returns ? (p.undelivered < p.keys ? '词都出现了，但只有一部分落在带数字、名字或步骤的句子里，其余只出现在你复述承诺的地方。' : '词都出现了，但还没有哪一句用数字、名字或步骤兑现它。') : ''}`);
    }
  }
  if (ctx.hook) {
    facts.clash = figureClash(ctx.hook, s.t);
    facts.delivery = hookDelivery(ctx.hook, s0, kind, zh); // beat labels ("[4]") count as delivering a list item
    if (['post', 'thread', 'short', 'carousel'].includes(kind)) {
      const h = lower(ctx.hook).replace(/\s+/g, ' ').trim().replace(/[.!?。！？…]+$/, '');
      const body = lower(s.t).replace(/\s+/g, ' ');
      if (h.length >= 8 && !body.includes(h) && hookKeys.size && carriedByFirstLine < 0.6) facts.stale = kind === 'thread' ? (splitThread(text)[0] || '').split('\n')[0] : (s.lines[0] || '');
    }
  }

  const allNotes = gib ? [] : draftNotes(s, ctx, kind, facts);
  // ctx.waived: judgement notes the writer chose to keep as written are not emitted (and their meters scored as passed above)
  const notes = allNotes.filter((n) => !(n.key && waived.has(n.key) && WAIVABLE.has(n.key)));
  const waivable = [...new Set(notes.filter((n) => n.key && WAIVABLE.has(n.key)).map((n) => n.key))];
  if (facts.drift && !waived.has('drift') && !waivable.includes('drift')) waivable.push('drift');
  const W = dims.promise == null ? { length: 0.2, structure: 0.25, readability: 0.15, substance: 0.25, ending: 0.15 } : { length: 0.17, structure: 0.21, readability: 0.13, substance: 0.22, ending: 0.13, promise: 0.14 };
  const raw = round(Object.keys(W).reduce((a, k) => a + dims[k] * W[k], 0));
  // unresolved editor's notes cost a little (a first-draft S should be rare); honest drafts keep a floor
  const high = notes.filter((n) => n.severity === 'high').length, med = notes.filter((n) => n.severity === 'med').length;
  const penalty = Math.min(12, high * 4 + med * 2);
  let score = raw >= 70 ? Math.max(70, raw - penalty) : raw - Math.min(penalty, 4);
  if (gib) score = Math.min(score, 20);
  if (m.n < m.min) score = Math.min(score, 54);
  score = clamp(score);
  // S is earned, not reached by a clean first pass: every beat earns its place (none only restates the hook), the
  // closing lines come back to the promise, and at least one line is quotable on its own. Otherwise the ceiling is A 89.
  let sGate = '', sTip = '';
  if (score >= 91 && !gib) {
    const miss = sGateMisses(s, ctx, facts, zh);
    if (miss.length) {
      score = 89;
      sGate = T(`held at A: ${miss.join('; ')}`, `停在 A：${miss.join('；')}`);
      sTip = T(`For S: ${miss[0]}.`, `想到 S：${miss[0]}。`);
    }
  }
  const complete = m.n >= m.min && m.n <= m.max * 1.15 && score >= 45 && !gib;

  // Tips lead with the lowest meter.
  const order = Object.keys(dims).filter((k) => dimTip[k]).sort((a, b) => dims[a] - dims[b]);
  const tips = [...urgent, ...order.map((k) => dimTip[k])];
  if (sTip) tips.splice(Math.min(tips.length, 2), 0, sTip);
  if (gib) tips.unshift(T('That doesn\'t read like sentences yet. Say it like you\'d say it to a friend.', '这还不像句子。像跟朋友说话那样再写一遍。'));
  const firstNote = notes.find((n) => !n.positive && n.severity !== 'low');
  if (tips.length < 3 && firstNote && !tips.some((x) => x === firstNote.note) && !(firstNote.kind === 'promise' && dimTip.promise && tips.includes(dimTip.promise))) tips.push(`${firstNote.note} ${firstNote.fix}`);
  if (!tips.length) tips.push(score >= 91 ? T('Tight. This is ready for packaging.', '很紧凑，可以去做发布信息了。') : T(`Good bones. The lowest meter is ${Object.keys(dims).sort((a, b) => dims[a] - dims[b])[0]} — one more pass there lifts the grade.`, '底子不错。再打磨一下分数最低的那一项就能升档。'));
  const out = { score, grade: grade(score), dims, why, tips: tips.slice(0, 3), notes, waivable, complete, measure: m, words: s.words, lang: s.lang, raw, penalty: raw - score > 0 ? raw - score : 0, ...(sGate ? { sGate } : {}) };
  if (posts) out.posts = posts;
  return out;
}

// ───────────────────────── package scoring ─────────────────────────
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
    // fromBody: a "Caption:" block already in the draft satisfies this field — the form may leave it blank.
    { id: 'caption', label: 'Caption', ideal: [60, 700], max: 2200, required: true, fromBody: 'caption' },
    { id: 'tags', label: 'Hashtags / topics', tags: true },
  ],
};

// Tag relevance by substring, not by whole words: "#gta6fails" joins two topic words, "#fails" sits inside one,
// and a broad niche tag ("#gaming", "#science") is legitimate when the niche or the subject is that broad area.
const BROAD_TAGS = {
  gaming: /\b(?:games?|gaming|gamers?|play(?:ing|ed)?|players?|gta|minecraft|fortnite|elden|hades|fifa|zelda|diablo|cod|valorant|league|speedrun\w*|boss|level|controller|console|steam|xbox|playstation|ps\d|nintendo|switch)\b|游戏|玩家|通关/,
  science: /\b(?:science|scientists?|study|studies|research\w*|climate|physics|biology|chemistry|data|evidence|experiment\w*|health|medicine|brain|planet|earth|space|warming|temperature|°c)\b|科学|研究|实验/,
  climate: /\b(?:climate|warming|carbon|emissions?|temperature|°c|heat|weather|el ni[nñ]o)\b|气候|变暖/,
  beauty: /\b(?:makeup|skincare|skin|foundation|beauty|lipstick|serum)\b|底妆|彩妆|护肤|化妆|妆/,
  food: /\b(?:food|cook\w*|recipe|bak\w*|bread|sourdough|kitchen|meal)\b|美食|做饭|食谱/,
  money: /\b(?:money|budget\w*|finance|invest\w*|saving|debt|salary|\$)\b|理财|省钱|存钱/,
  tech: /\b(?:tech|software|code|coding|ai|app|apps|developer|programming|computer|gpu|cpu)\b|科技|数码|编程/,
  fitness: /\b(?:fitness|gym|workout|running|runners?|lifting|exercise)\b|健身|跑步/,
};
const BROAD_ALIAS = { games: 'gaming', gamer: 'gaming', gamers: 'gaming', videogames: 'gaming', scicomm: 'science', climatechange: 'climate', makeup: 'beauty', skincare: 'beauty', cooking: 'food', foodie: 'food', personalfinance: 'money', finance: 'money', technology: 'tech', gym: 'fitness', 美妆: 'beauty', 游戏: 'gaming', 科学: 'science' };
function tagContext(contextText, niche) {
  const lo = lower(contextText);
  const words = new Set((lo.match(/[a-z][a-z0-9'-]*|\d+/g) || []).map((w) => w.replace(/'s$/, '').replace(/'/g, '')).filter((w) => w.length >= 3 && !STOP.has(w) && !FUNCTION_WORDS.has(w)));
  const nicheWords = (lower(niche || '').match(/[a-z0-9]{3,}|[\u4e00-\u9fff]{2,}/g) || []).filter((w) => !STOP.has(w));
  return { lo, words: [...words], keys: keywords(contextText), nicheWords, niche: lower(niche || '') };
}
function tagRelates(tag, c) {
  const lx = lower(tag).replace(/^#+/, '').replace(/[\s_-]/g, '');
  if (!lx || looksGibberish(textStats(tag.replace(/[_-]/g, ' ')))) return false;
  if (CJK1.test(lx)) return (lx.length >= 2 && c.lo.includes(lx)) || [...keywords(lx)].some((k) => c.lo.includes(k)) || c.nicheWords.some((w) => w.includes(lx) || lx.includes(w));
  // the tag contains a context word ("gta6fails" ⊃ "gta", "fails"), or a context word contains the tag ("fail" ⊂ "fails")
  if (c.words.some((w) => w.length >= 3 && (lx.includes(w) || (lx.length >= 4 ? w.includes(lx) : lx.length === 3 && w.startsWith(lx))))) return true;
  if (c.nicheWords.some((w) => lx === w || lx.includes(w) || w.includes(lx))) return true;
  const broad = BROAD_TAGS[lx] ? lx : BROAD_ALIAS[lx];
  if (broad && (BROAD_TAGS[broad].test(c.lo) || BROAD_TAGS[broad].test(c.niche))) return true;
  return false;
}
export function parseTags(v) {
  return String(v || '').split(/[\s,，、]+/).map((x) => x.replace(/^#+/, '').trim()).filter(Boolean);
}
const CAPTION_BLOCK = /(?:^|\n)\s*(?:caption|文案|正文)\s*[:：]\s*([\s\S]+)$/i;
const VISUAL_CUE = /\b(close-?up|face|hands?|before|after|split|arrow|circle|text|screenshot|photo|chart|graph|vs|holding|pointing|red|blue|yellow|green|black|white|bright|dark|background|overhead|zoom|blur|crossed out|side by side|table|desk|kitchen|street)\b|特写|对比|手|脸|红|蓝|黄|白|黑|背景|箭头|截图|俯拍|近景|素颜|上脸/i;
const AUDIENCE_CALL_RX = /^(?:[\u4e00-\u9fffA-Za-z]{0,8}(?:姐妹们?|宝子们?|家人们|集美们?|朋友们|宝宝们)|[\u4e00-\u9fffA-Za-z]{1,8}(?:必看|看过来|注意了?|快进来|集合))[!！~～。,，]*$|^(?:attention|calling all|hey|dear)\b[\w\s'-]{0,30}[!:,.]*$|^[\w\s'-]{2,30}[,:]?\s*this (?:one )?is for you[.!]*$/i;
const ASK_RX = /^["'(]?(send|try|start|pick|write|tell|reply|save|share|follow|subscribe|read|watch|ask|check|grab|steal|copy|bookmark|comment|dm|email|join|download|sign)\b/i;

export function scorePackage(pkg = {}, ctx = {}) {
  const kind = ctx.kind || 'post';
  const fields = PACKAGE_FIELDS[kind] || PACKAGE_FIELDS.post;
  const spec = specFor(ctx.platform, kind) || {};
  const tagsIdeal = spec.tagsIdeal || [0, 5];
  const zh = textStats(`${Object.values(pkg || {}).join(' ')} ${ctx.hook || ''}`).isCJK;
  const T = (en, cn) => (zh ? cn : en);
  const body = String(ctx.body || '');
  const contextText = `${ctx.topic || ''} ${ctx.promise || ''} ${ctx.hook || ''} ${body.slice(0, 6000)}`;
  const ctxKeys = keywords(contextText);
  const ctxLower = lower(contextText);
  const titleText = String(pkg.title ?? ctx.hook ?? '');
  const hasNumbers = /\d/.test(`${ctx.hook || ''} ${body}`);
  const checks = [];
  const tipList = [];
  let missing = 0;
  const short = (f) => f.label.split('—')[0].split('(')[0].trim();
  const push = (f, score, why, tip) => { const sc = clamp(round(score)); checks.push({ id: f.id, label: f.tags ? 'Tags' : f.label, score: sc, why }); if (tip && sc < 85) tipList.push({ sc, tip }); };
  const lenOf = (st) => (zh ? st.chars : st.elen);
  const range = (ideal, max) => (zh ? { ideal: [ceil(ideal[0] / 2), floor(ideal[1] / 2)], max: floor(max / 2) } : { ideal, max });
  const onTopic = (raw) => !ctxKeys.size || overlap(ctxKeys, raw) > 0;
  const tagCtx = tagContext(contextText, ctx.niche);
  let realReply = false;

  for (const f of fields) {
    let raw = String(pkg[f.id] ?? '').trim();
    let pre = '';
    if (f.tags) {
      const tags = parseTags(raw);
      const [lo, hi] = tagsIdeal;
      if (!tags.length && lo === 0) continue; // optional and empty: nothing to judge
      const countScore = tags.length >= lo && tags.length <= hi ? 100 : tags.length < lo ? Math.max(30, 100 - (lo - tags.length) * 25) : clamp(100 - (tags.length - hi) * 15, 30);
      const rel = tags.filter((x) => tagRelates(x, tagCtx)).length;
      const relShare = !tags.length ? 0 : ctxKeys.size ? rel / tags.length : 0.7;
      let sc = countScore * 0.5 + relShare * 50;
      if (tags.some((x) => x.length > 28)) sc -= 15;
      if (new Set(tags.map((x) => x.toLowerCase())).size < tags.length) sc -= 10;
      const tip = tags.length < lo ? T(`Add ${lo - tags.length} more tag${lo - tags.length > 1 ? 's' : ''}: ${lo}–${hi} works here.`, `再加 ${lo - tags.length} 个标签：这里 ${lo}–${hi} 个合适。`)
        : tags.length > hi ? T(`Too many tags (${tags.length}). ${lo}–${hi} focused ones beat a wall.`, `标签太多（${tags.length} 个）。${lo}–${hi} 个精准的比一堆强。`)
          : T(`Only ${rel} of your ${tags.length} tags connect to your topic or draft. Tag what the piece is about, in the words people search.`, `${tags.length} 个标签里只有 ${rel} 个和主题/正文有关。用大家会搜的词来标内容本身。`);
      push(f, sc, T(`${tags.length} tag${tags.length === 1 ? '' : 's'} (${lo}–${hi} works here); ${rel} of ${tags.length} relate to your topic or draft`, `${tags.length} 个标签（建议 ${lo}–${hi} 个）；其中 ${rel} 个和主题/正文相关`), tip);
      continue;
    }
    if (!raw && f.fromBody === 'caption') { const m = CAPTION_BLOCK.exec(body); if (m && m[1].trim().length >= 10) { raw = m[1].trim(); pre = T('Using the caption already in your draft. ', '沿用了正文里已有的文案。'); } }
    if (!raw) {
      if (f.required) { missing++; checks.push({ id: f.id, label: f.label, score: 0, why: T('missing', '未填写') }); tipList.push({ sc: -1, tip: T(`Missing: ${short(f)}.`, `还没填：${short(f)}。`) }); }
      continue;
    }
    const st = textStats(raw);
    const n = lenOf(st);
    const gibber = looksGibberish(st) && (st.words >= 2 || st.chars >= 4);
    if (f.options) {
      if (f.id === 'visual') {
        const fits = hasNumbers && (raw === 'chart' || raw === 'screenshot');
        push(f, raw === 'none' ? 72 : fits ? 96 : 90, raw === 'none' ? T('text-only is fine when the words carry it — a visual usually earns more stops', '纯文字也可以，但带图通常更能让人停下来') : fits ? T(`a ${raw} suits a piece built on numbers`, '内容里有数据，配图表/截图很合适') : T(`${raw} attached`, `配了${raw}`), T('Consider one visual — a screenshot or photo of the thing itself.', '考虑配一张图：截图，或者实物照片。'));
      } else if (f.id === 'when') push(f, raw === 'now' ? 78 : 90, raw === 'now' ? T('posting the minute you finish is rarely your best slot', '写完立刻发，通常不是最好的时段') : T(`a chosen slot (${raw})`, `选了时段（${raw}）`), T('Pick the slot when your people are actually scrolling, not the moment you finish.', '挑你的读者真正在刷的时段，而不是你写完的那一刻。'));
      else push(f, 90, T('chosen', '已选择'));
      continue;
    }
    if (gibber) { push(f, 15, T('does not read as words', '不像是正常的文字'), T(`${short(f)}: that does not read as words yet.`, `${short(f)}：这还不像正常的文字。`)); continue; }
    if (f.id === 'title') {
      // a final title is judged exactly like a hook on this platform — filled-in is not 100
      const h = scoreHook(raw, { platform: ctx.platform, kind, topic: ctx.topic, promise: ctx.promise });
      const low = Object.keys(h.dims).sort((a, b) => h.dims[a] - h.dims[b])[0];
      push(f, h.score, T(`graded as a hook: ${h.grade} ${h.score}; weakest meter is ${low} (${h.why[low] || h.dims[low]})`, `按标题打分：${h.grade} ${h.score}；最弱的一项是${(DIM_LABEL[low] || [low, low])[1]}（${h.why[low] || h.dims[low]}）`), `${short(f)}: ${h.tips[0]}`);
      continue;
    }
    if (f.maxWords) {
      const limit = zh ? f.maxWords * CJK_RULES.ziPerWord : f.maxWords;
      const count = zh ? st.chars : st.words;
      const unit = zh ? '字' : 'words';
      const tk = keywords(titleText), rk = keywords(raw);
      const repeat = f.id === 'thumbText' && tk.size && rk.size >= 2 && overlap(tk, raw) / rk.size > 0.74;
      const punch = /\d|[?？!！]/.test(raw) || LOSS_RX.test(lower(raw)) || EMO_RX.test(lower(raw)) || TURN_RX.test(lower(raw));
      LOSS_RX.lastIndex = 0; EMO_RX.lastIndex = 0;
      // a slope, not a cliff: one to three over the limit loses a little, then each extra costs more
      if (count > limit) { const over = count - limit; push(f, Math.min(repeat ? 50 : 100, over <= 3 ? 94 - 6 * (over - 1) : Math.max(35, 82 - 14 * (over - 3))), T(`${count} words — ${over} over the limit of ${limit}`, `${count} 字，比上限 ${limit} 字多 ${over} 字`), T(`${short(f)}: ${count} words — ${over <= 3 ? `just over the ${limit}-word limit; trim ${over}` : `too many, max ${limit}`}. It has to read at thumb size.`, `${short(f)}：${count} 字，${over <= 3 ? `刚超出上限 ${limit} 字，删掉 ${over} 个字就好` : `太多了，最多 ${limit} 字`}——要在缩略图大小下一眼看清。`)); }
      else if (repeat) push(f, 55, T('repeats the title', '和标题重复'), T('Thumbnail text repeats the title. Make them a duo: the thumbnail adds, the title explains.', '封面字和标题重复了。让它俩搭档：封面字加料，标题解释。'));
      else if (f.id === 'onScreen') { const carries = !ctx.hook || overlap(keywords(ctx.hook), raw) > 0; push(f, 80 + (punch ? 10 : 0) + (carries ? 10 : 0), T(`${count} ${unit}, readable in a second${punch ? ', with a hook in it' : ''}${carries ? '' : '; it has drifted from your hook'}`, `${count} 字，一秒能读完${punch ? '，有看点' : ''}${carries ? '' : '；和你的开头脱节了'}`), punch ? T('On-screen text: make it carry the same promise as your hook.', '首帧文字要和开头说的是同一件事。') : T('On-screen text: put the number or the tension on screen, not the topic.', '首帧文字放数字或冲突，而不是主题名。')); }
      else push(f, 88 + (punch || count <= (zh ? 6 : 3) ? 12 : 0), T(`${count} ${unit}, adds to the title${punch ? ' with some punch' : ''}`, `${count} 字，和标题互补${punch ? '，有冲击力' : ''}`), T('Thumbnail text: add a number, a “vs”, or the one word that makes them look twice.', '封面字：加一个数字、一个“vs”，或者那个让人多看一眼的词。'));
      continue;
    }
    if (f.min) { // describe-the-visual fields
      if (n < (zh ? ceil(f.min / 2) : f.min)) { push(f, 50, T('too thin to picture', '太简略，想象不出画面'), T(`${short(f)}: be more specific — what exactly is in the frame?`, `${short(f)}：再具体一点——画面里到底有什么？`)); continue; }
      const detailed = zh ? st.chars >= 10 : st.words >= 6;
      const cue = VISUAL_CUE.test(raw);
      const tied = onTopic(raw);
      push(f, 66 + (detailed ? 12 : 0) + (cue ? 12 : 0) + (tied ? 10 : 0), [detailed ? T('enough detail to shoot', '细节足够拍出来') : T('brief', '比较简略'), cue ? T('names what the eye lands on', '说了视线落点') : T('no clear focal point', '没有明确的视觉焦点'), tied ? T('shows the subject', '画面里有主题') : T('does not show the subject', '画面里没有主题')].join(T(', ', '，')), T(`${short(f)}: say what the eye lands on first — a face, a before/after, the object itself — and keep the subject in frame.`, `${short(f)}：说清第一眼看到什么——脸、前后对比、还是实物——并且让主题出现在画面里。`));
      continue;
    }
    // prose fields: caption, description, subtitle, preview, reply, sound
    const r = f.ideal ? range(f.ideal, f.max || f.ideal[1] * 3) : null;
    const fit = r ? fitScore(n, r.ideal, r.max) : 100;
    // an audience call ("油皮姐妹看过来！", "Calling all new runners!") is a greeting to a crowd, not the first line: judge the one after it
    const rawSents = raw.split('\n').flatMap((l) => splitSentences(l));
    const callFirst = rawSents.length > 1 && AUDIENCE_CALL_RX.test(rawSents[0].trim());
    const firstLine = (callFirst ? rawSents[1] : splitSentences(raw.split('\n')[0])[0]) || raw;
    const standalone = wordsOf(firstLine, zh) >= 5 && !WEAK_OPEN_RX.test(lower(firstLine).trim()) && !/^(#|https?:)/.test(firstLine);
    const tied = onTopic(raw);
    const lr = lower(raw);
    const ask = !!ctaFound(lr) || /[?？]/.test(raw) || raw.split('\n').flatMap((l) => splitSentences(l)).some((x) => ASK_RX.test(x.trim()));
    const detail = /\d|["“「]/.test(raw) || /(?<=[a-z,;:]\s)[A-Z][a-z]{2,}/.test(raw);
    const lenWhy = r ? T(`${n} chars (${r.ideal[0]}–${r.ideal[1]} is the sweet spot)`, `${n} 字（最佳 ${r.ideal[0]}–${r.ideal[1]}）`) : '';
    if (f.id === 'caption' || f.id === 'description') {
      const sc = fit * 0.3 + (standalone ? 25 : 0) + (tied ? 20 : 0) + (ask ? 25 : 0);
      const lacks = [!standalone && T('a first line that stands on its own', '一句能单独成立的第一句'), !ask && T('a call to action', '一个行动号召'), !tied && T('the topic in plain words', '直白的主题词'), fit < 70 && T(`a better length (${r.ideal[0]}–${r.ideal[1]})`, `更合适的长度（${r.ideal[0]}–${r.ideal[1]} 字）`)].filter(Boolean);
      push(f, f.max && n > (r ? r.max : f.max) ? Math.min(sc, 30) : sc, pre + [lenWhy, standalone ? T('first line stands alone', '第一句能单独成立') : T('first line does not stand alone', '第一句不能单独成立'), ask ? T('has a call to action', '有行动号召') : T('no call to action', '没有行动号召'), tied ? T('names the topic', '点到了主题') : T('never names the topic', '没提主题')].join(T('; ', '；')), T(`${short(f)}: it still needs ${lacks.join(' and ')}.`, `${short(f)}：还缺${lacks.join('、')}。`));
    } else if (f.id === 'subtitle') {
      const tk = keywords(titleText), rk = keywords(raw);
      const adds = !tk.size || !rk.size || overlap(tk, raw) / rk.size < 0.75;
      push(f, fit * 0.35 + (adds ? 30 : 0) + (tied ? 15 : 0) + (detail ? 20 : 0), [lenWhy, adds ? T('adds to the headline', '补充了标题') : T('repeats the headline', '在重复标题'), detail ? T('has a concrete detail', '有具体细节') : T('no concrete detail', '没有具体细节')].join(T('; ', '；')), adds ? T('Subtitle: give it the concrete detail the headline had no room for — a number, a name, the scope.', '副标题：放进标题里装不下的具体信息——数字、名字、范围。') : T('Subtitle repeats the headline. Use it for the second half of the promise.', '副标题在重复标题。用它说完承诺的后半句。'));
    } else if (f.id === 'preview') {
      // throat-clearing is meta words and nothing else; a concrete image or a reversal is a real opening at any length
      const meta = WEAK_OPEN_RX.test(lower(raw).trim()) || /^(?:这期|今天想聊|本期)/.test(raw.trim());
      const image = (PREVIEW_IMAGE_RX.exec(lr) || [])[0] || '';
      const turn = (REVERSAL_RX.exec(lr) || /\b(?:is|are|was) real\b[^.!?]*[.!?]\s*[^.!?]*\b(?:is|are|was) not\b/.exec(lr) || [])[0] || '';
      const opens = !meta && (standalone || !!image || !!turn);
      const concrete = detail || !!image;
      push(f, fit * 0.35 + (opens ? 30 : 0) + (tied ? 15 : 0) + (concrete ? 20 : 0) + (turn && !detail ? 5 : 0), [lenWhy, opens ? (turn ? T(`opens on a turn (“${clip(own(raw, turn.trim()), 30)}”)`, `用反转开场（“${clip(own(raw, turn.trim()), 15)}”）`) : T('opens cleanly', '开门见山')) : T('clears its throat', '在清嗓子'), concrete ? (image ? T(`has a concrete image (“${own(raw, image)}”)`, `有具体画面（“${own(raw, image)}”）`) : T('has a concrete detail', '有具体细节')) : T('no concrete detail', '没有具体细节')].join(T('; ', '；')), T('Preview line: it is read in the inbox before anything else — start on something concrete, not a greeting.', '预览句：它在收件箱里最先被看到——用具体的东西开头，不要寒暄。'));
    } else if (f.id === 'reply') {
      const useful = /https?:\/\/|\bsource\b|\blink\b|\bpart\b|来源|链接/.test(lr) || detail;
      // a real first reply says something on its own: on topic, and more than a bare link
      const words = textStats(raw.replace(/https?:\/\/\S+/g, ' ')).words;
      const bareLink = /https?:\/\//.test(raw) && words < 3;
      if (tied && !bareLink && (zh ? st.chars >= 6 : words >= 3)) realReply = true;
      push(f, f.max && n > f.max ? 40 : bareLink ? 70 : 62 + (useful ? 20 : 0) + (tied ? 10 : 0) + (ask ? 8 : 0), [useful ? T('adds a link, source or detail', '补了链接、出处或细节') : T('adds little', '信息量不大'), ask ? T('gives a next step', '给了下一步') : ''].filter(Boolean).join(T('; ', '；')), T('First reply: use it for the source, the link or one bonus detail.', '第一条回复：放出处、链接，或者一个加料细节。'));
    } else push(f, 86, T('noted', '已填写'));
  }
  let score = clamp(checks.length ? round(checks.reduce((a, c) => a + c.score, 0) / checks.length) : 0);
  // a post or thread package is two dropdowns plus what you write: picking the dropdowns alone cannot reach S.
  // Only dropdowns filled: A-minus at most. A real first reply (on topic, more than a bare link) is what opens S.
  let capNote = null;
  if ((kind === 'post' || kind === 'thread') && !realReply) {
    const onlyDropdowns = !checks.some((c) => !fields.find((x) => x.id === c.id)?.options);
    const cap = onlyDropdowns ? 86 : 90;
    if (score > cap) {
      score = cap;
      capNote = T(`${kind === 'thread' ? 'The final post' : 'The first reply'} is where the link, the source or the bonus goes — write one that says something on its own, and this package can reach S.`, `${kind === 'thread' ? '最后一条' : '第一条回复'}是放链接、出处或加料的地方——写一条本身有内容的，这套发布信息才能拿到 S。`);
    }
  }
  const complete = missing === 0 && score >= 50;
  const tips = tipList.sort((a, b) => a.sc - b.sc).map((x) => x.tip);
  if (capNote) tips.unshift(capNote);
  if (!tips.length) tips.push(score >= 91 ? T('Packaged like a pro.', '发布信息做得很专业。') : T('Solid package. Every field is doing its job; the weakest one is where the next point is.', '发布信息很扎实。每一项都在起作用，最弱的那项就是下一分所在。'));
  return { score, grade: grade(score), checks, tips: tips.slice(0, 3), complete, lang: zh ? 'zh' : 'en' };
}

// ───────────────────────── teardown feedback ─────────────────────────
const LENSES = [
  { id: 'promise', label: ['promise / payoff', '承诺与回报'], said: /promis|pay ?off|deliver|expect|tells? (you|us|me) what|what you('ll| will) (get|learn)|benefit|value|outcome|takeaway|承诺|回报|收获|能学到|好处|能得到/i },
  { id: 'withheld', label: ['what is withheld', '留白 / 悬念'], said: /curio|open loop|\bloop\b|\bgap\b|withh|hold(s|ing)? (it |something |one thing )?back|wann?a see|want(?:s)? to see|see what (?:breaks|happens|goes wrong)|doesn'?t (say|tell|reveal|explain)|teas(e|es|ing)|myster|wants? to know|needs? to know|find out|cliff|unanswered|left out|leaves out|hides|hidden|intrigu|悬念|好奇|没说|留白|吊胃口|想知道|卖关子/i },
  { id: 'audience', label: ['audience / name pull', '受众 / 名气'], said: /audience|reader|viewer|who it'?s for|target|speaks to|call(s|ing|ed)? out|for (people|anyone|beginners|new)|relat(e|able)|identity|niche|fans?\b|fanbase|subscribers|famous|big name|creator|brand|clout|(?:the )?name (?:alone|pulls|sells|draws)|name (?:people|everyone|fans) (?:already )?(?:follow|know|search|recogni[sz]e)|instant(?:ly)? click|clicks? (?:on|for) (?:the |his |her |their )?name|名气|粉丝|大博主|网红|受众|人群|目标|共鸣|代入|针对|点名/i },
  { id: 'specificity', label: ['specificity', '具体度'], said: /specific|number|digit|figure|exact|concrete|detail|\bstat|data|precise|(?<![A-Za-z]\s?)\d+\s?(?:%|percent|dollars|hours|days|x\b)|[$€£¥]\d|具体|数字|数据|细节|精确/i },
  { id: 'emotion', label: ['emotion / stakes', '情绪 / 利害'], said: /emotion|feel|fear|stakes?|risk|loss|lose|lost|cost|pain|regret|anger|angry|hope|desire|fomo|urgen|shock|surpris|relief|embarrass|scar(y|ed)|anxi|worry|情绪|焦虑|后悔|害怕|痛点|损失|利益|紧迫|共情|代价/i },
  { id: 'format', label: ['format / structure', '格式 / 结构'], said: /format|structur|pattern|template|\blist|two[- ]part|set-?up|contrast|before.{0,5}after|colon|bracket|parenthes|\bshort\b|length|sentence|rhythm|punctuat|question|formula|结构|格式|句式|对比|清单|反差|模板|节奏|问句/i },
  { id: 'timing', label: ['timing', '时机'], said: /timing|timely|trend|news|season|moment|right now|recent|current|20\d\d|event|launch|deadline|时机|热点|趋势|当下|最近|节日|季节/i },
];

// Every match of a lens pattern in the player's read, as the whole word they wrote ("promise", never "promis"),
// split into credited mentions and negated ones ("no number", "without a promise", "doesn't have a hook").
const LENS_NEG_RX = /\b(?:no|not|without|lacks?|lacking|missing|zero|neither|nor|isn'?t|aren'?t|doesn'?t have|don'?t have|has no|have no|never)\b/i;
function lensHits(rx, why) {
  const text = String(why || '');
  const pos = [], neg = [];
  for (const m of text.matchAll(new RegExp(rx.source, rx.flags.includes('g') ? rx.flags : rx.flags + 'g'))) {
    if (!m[0]) continue;
    let a = m.index, b = m.index + m[0].length;
    if (/[A-Za-z]/.test(m[0])) { while (a > 0 && /[\p{L}'-]/u.test(text[a - 1])) a--; while (b < text.length && /[\p{L}'-]/u.test(text[b])) b++; }
    const word = text.slice(a, b).trim();
    const before = text.slice(0, a).split(/[,.;:!?—–]/).pop();
    const last3 = before.trim().split(/\s+/).slice(-3).join(' ');
    const negated = (last3 && LENS_NEG_RX.test(last3)) || /(?:没有|没|无|不|缺)$/.test(before);
    if (negated) { const nw = (/(?:\b(?:no|not|without|lacks?|lacking|missing|zero|neither|nor|isn'?t|aren'?t|doesn'?t have|don'?t have|has no|have no|never)\b|没有|没|无|不|缺)(?!.*(?:\b(?:no|not|without|lacks?|missing|zero)\b))/i.exec(before) || { index: before.length }); neg.push({ word, phrase: (before.slice(nw.index) + word).trim() }); }
    else pos.push(word);
  }
  return { pos, neg };
}
export function scoreTeardown({ title = '', guessType, why = '', remix = '', platform, kind, niche } = {}) {
  const zh = textStats(`${why} ${remix}`).isCJK || (!String(why + remix).trim() && textStats(title).isCJK);
  const T = (en, cn) => (zh ? cn : en);
  const name = (type) => (zh ? ZH_TYPE[type] : HOOK_TYPES[type]) || type;
  const cls = classify(title);
  const labType = cls.type;
  const validGuess = !!guessType && !!HOOK_TYPES[guessType];
  const exact = validGuess && guessType === labType;
  const guessEv = validGuess ? typeEvidence(title, guessType) : null;
  const typeMatch = exact || !!guessEv;
  const trigger = cls.evidence && cls.evidence !== '?' ? T(` — “${clip(cls.evidence, 50)}” is what triggers it`, `——触发它的是“${clip(cls.evidence, 30)}”`) : labType === 'question' ? T(' — it is phrased as a question', '——它是个问句') : labType === 'plain' ? T(' — it makes no named move, it just states the thing', '——它没有用任何套路，只是把事情说出来') : '';
  let typeNote;
  if (!validGuess) typeNote = T(`The lab reads this as ${name(labType)}${trigger}.`, `实验室把它判为“${name(labType)}”${trigger}。`);
  else if (exact) typeNote = T(`Agreed: the lab reads ${name(labType)} too${trigger}.`, `一致：实验室也判为“${name(labType)}”${trigger}。`);
  else if (typeMatch) typeNote = T(`Defensible — counted as a match. The lab files it under ${name(labType)} because of how it opens${trigger}, but ${guessEv && guessEv !== '?' && guessEv !== 'plain' ? `“${clip(guessEv, 50)}” is` : 'it also makes'} a ${name(guessType)} move.`, `说得通，算对。实验室按开头把它归为“${name(labType)}”${trigger}，但${guessEv && guessEv !== '?' && guessEv !== 'plain' ? `“${clip(guessEv, 30)}”` : '它'}同样是“${name(guessType)}”的写法。`);
  else typeNote = T(`The lab reads ${name(labType)}${trigger}. For ${name(guessType)} it would need this: ${HOOK_TYPE_GUIDE[guessType].how}`, `实验室判为“${name(labType)}”${trigger}。要算“${name(guessType)}”，它得这样写：${HOOK_TYPE_GUIDE[guessType].how}`);
  const typeScore = !validGuess ? 0 : exact ? 100 : typeMatch ? 88 : 35;

  // why it works: which lenses does the title actually use, and which did the player name?
  const ts = textStats(title);
  const f = hookFeatures(ts, {}, 'feed');
  const cur = curiositySignals(f, ts, labType, 'feed', platform);
  const loop = cur.sig.find((x) => ['referent', 'payoff', 'unknown', 'question', 'wh', 'stock', 'turn'].includes(x.id));
  const titleLens = {
    promise: ['how_to', 'number_list', 'result_first'].includes(labType) || cur.sig.some((x) => x.id === 'payoff' || x.id === 'wh') ? T('it tells the reader what they will get', '它告诉读者能得到什么') : null,
    withheld: loop ? T(`it holds something back${loop.ev && loop.ev !== '?' ? ` (“${clip(own(f.raw, loop.ev), 40)}”)` : ''}`, `它留了一手${loop.ev && loop.ev !== '?' ? `（“${clip(own(f.raw, loop.ev), 20)}”）` : ''}`) : null,
    audience: labType === 'callout' || f.you || f.persona.length ? T(`it picks its reader${f.persona[0] ? ` (“${f.persona[0]}”)` : f.you ? ' (“you”)' : ''}`, `它选了读者${f.persona[0] ? `（“${f.persona[0]}”）` : ''}`)
      : f.proper.length ? T(`it leans on a name people already follow or search for (“${clip(f.proper[0], 30)}”)`, `它借了一个大家已经在关注、在搜的名字（“${clip(f.proper[0], 20)}”）`) : null,
    specificity: f.hasNumber || f.proper.length || f.quoted.length ? T(`it leans on an exact detail (“${clip(f.figure || f.nums[0] || f.proper[0] || f.quoted[0] || f.numWord, 30)}”)`, `它靠一个确切细节（“${clip(f.figure || f.nums[0] || f.proper[0] || f.quoted[0] || f.numWord, 20)}”）`) : null,
    emotion: f.loss.length || f.emo.length ? T(`something is at stake (“${f.loss[0] || f.emo[0]}”)`, `有利害/情绪（“${f.loss[0] || f.emo[0]}”）`) : null,
    format: f.sentences === 2 || /[:—–｜|(（]/.test(f.raw) || f.isQuestion || labType === 'number_list' ? T(`its shape does work (${f.isQuestion ? 'a question' : labType === 'number_list' ? 'a counted list' : f.sentences === 2 ? 'two beats: setup, then turn' : 'a two-part line'})`, `它的句式在起作用（${f.isQuestion ? '问句' : labType === 'number_list' ? '数字清单' : '两段式：先铺垫，再转折'}）`) : null,
    timing: f.moment.length || /\b(new|just|now|today|this (week|year|month)|finally|anymore)\b|最近|今年|刚刚/.test(f.t) ? T('it is anchored in a moment', '它扣住了一个时间点') : null,
  };
  // a lens is credited only for words the player wrote; naming the creator or the topic as the pull counts as audience
  const lab = (l) => l.label[zh ? 1 : 0];
  const whyLow = lower(why);
  const named = [...f.proper, ...f.nameNums].filter((x) => x && whyLow.includes(lower(x)));
  const pull = named.length && /[+=]|\b(?:click|clicks|pull|pulls|draw|draws|sells?|known|fans?|huge|big|famous|instant|everyone knows|name)\b|名气|粉丝|自带流量/i.test(why);
  // a lens word negated in the read ("no number", "without a promise") is not that lens; it may be a correct observation of absence
  const hits = Object.fromEntries(LENSES.map((l) => [l.id, lensHits(l.said, why)]));
  const quoteOf = (l) => { if (l.id === 'audience' && pull && !hits[l.id].pos.length) return named.slice(0, 2).join(' + '); return hits[l.id].pos[0] || ''; };
  const said = LENSES.filter((l) => hits[l.id].pos.length || (l.id === 'audience' && pull));
  const lacks = { specificity: (q) => (/number|digit|figure|stat|data|\d/i.test(q) ? !f.hasNumber : !titleLens.specificity) };
  const absences = LENSES.filter((l) => !hits[l.id].pos.length && hits[l.id].neg.length && (lacks[l.id] ? lacks[l.id](hits[l.id].neg[0].word) : !titleLens[l.id]))
    .map((l) => ({ id: 'absence', lens: l.id, label: T(`what it lacks: ${lab(l)}`, `看出了它缺什么：${lab(l)}`), inTitle: true, quote: hits[l.id].neg[0].phrase }));
  const relevant = LENSES.filter((l) => titleLens[l.id]);
  const foundRelevant = said.filter((l) => titleLens[l.id]);
  const whyWords = wordsOf(why, textStats(why).isCJK);
  const quotesTitle = overlap(keywords(title), why) > 0;
  let whyScore = whyWords < 3 ? 0 : clamp(22 + foundRelevant.length * 24 + Math.min(2, absences.length) * 22 + (said.length - foundRelevant.length) * 8 + (quotesTitle ? 10 : 0) + (whyWords >= 20 ? 6 : 0));
  if (whyWords < 6) whyScore = Math.min(whyScore, 35);
  const missingLens = relevant.filter((l) => !said.includes(l) && !absences.some((a) => a.lens === l.id)).slice(0, 2).map((l) => ({ id: l.id, label: lab(l), hint: titleLens[l.id] }));
  const foundLens = [...said.map((l) => ({ id: l.id, label: lab(l), inTitle: !!titleLens[l.id], quote: quoteOf(l) })), ...absences];
  // a hit with weak wording won on its topic, timing or name: a read that says so is the right read
  const titleCraft = scoreHook(title, { platform, kind }).score;
  const pullRead = foundRelevant.some((l) => l.id === 'audience' || l.id === 'timing') || pull;
  if (titleCraft < 68 && pullRead && whyWords >= 6) whyScore = Math.max(whyScore, 74);
  const whyNote = whyWords < 3 ? T('No analysis yet — say in a sentence or two why a stranger would stop for this.', '还没有分析——用一两句话说说陌生人为什么会为它停下来。')
    : `${foundRelevant.length ? T(`You caught ${foundRelevant.map((l) => `${lab(l)} (“${clip(quoteOf(l), 40)}”)`).join(' and ')}.`, `你抓到了${foundRelevant.map((l) => `${lab(l)}（“${clip(quoteOf(l), 20)}”）`).join('、')}。`) : absences.length ? '' : T('Your read does not yet name what the title is actually doing.', '你的分析还没点到这个标题真正在做的事。')}${absences.length ? T(`${foundRelevant.length ? ' ' : ''}You also saw what it lacks: ${absences.map((a) => `“${a.quote}”`).join(', ')} — correct, the title has none.`, `你还看出了它缺什么：${absences.map((a) => `“${a.quote}”`).join('、')}——没错，标题里确实没有。`) : ''} ${missingLens.length ? T(`Also look at: ${missingLens.map((x) => `${x.label} — ${x.hint}`).join('; ')}.`, `再看看：${missingLens.map((x) => `${x.label}——${x.hint}`).join('；')}。`) : T('That covers what the lab can see in it.', '实验室能看到的你都说到了。')}`;

  // the remix: structure first, craft second
  const rs = textStats(remix);
  let remixOut;
  if (rs.chars < 4) remixOut = { score: 0, grade: 'D', structureMatch: false, sameMove: false, copied: false, note: T('No remix yet — keep the skeleton, change every noun to your niche.', '还没有改写——保留骨架，把每个名词换成你自己的领域。'), tips: [], craft: { score: 0, grade: 'D' } };
  else {
    // a remix has no declared topic: the niche label or tagline is never checked as "what this is about"
    const craft = scoreHook(remix, { platform, kind, ...(NICHE_STAKES[niche] ? { niche } : {}) });
    const rf = hookFeatures(rs, {}, 'feed');
    const sameMove = labType === 'plain' ? true : hookTypeMatches(remix, labType);
    const ratio = rs.elen / Math.max(1, ts.elen);
    const shape = [{ ok: ratio >= 0.5 && ratio <= 1.7, miss: T(`length (yours is ${round(ratio * 100)}% of the original)`, `长度（你的是原标题的 ${round(ratio * 100)}%）`) }];
    if (f.hasNumber) shape.push({ ok: rf.hasNumber, miss: T('the original has a number; yours has none', '原标题有数字，你的没有') });
    if (f.isQuestion) shape.push({ ok: rf.isQuestion, miss: T('the original is a question; yours is not', '原标题是问句，你的不是') });
    const failed = shape.filter((x) => !x.ok);
    const tk = keywords(title), rk = keywords(remix);
    const shared = rk.size ? overlap(tk, remix) / rk.size : 0;
    const copied = rk.size >= 3 && shared > 0.6;
    const structureMatch = sameMove && !failed.length && !copied;
    let sc = round(0.65 * ((sameMove ? 60 : 20) + 40 * (1 - failed.length / shape.length)) + 0.35 * craft.score);
    if (structureMatch) sc = Math.max(sc, 70);
    if (copied) sc = Math.min(sc, 38);
    const note = copied ? T(`That is the original with a few words swapped — ${round(shared * 100)}% of your key words are theirs. Keep the skeleton, replace every noun with your own subject.`, `这基本是原标题换了几个词——你的关键词有 ${round(shared * 100)}% 来自原文。保留骨架，把每个名词换成你自己的内容。`)
      : structureMatch ? T(`Same move, same shape: ${name(labType)}${f.hasNumber ? ', a number where theirs is' : ''}${f.isQuestion ? ', asked as a question' : ''}. That is the skill — the skeleton travels, the words are yours.`, `同一招、同一个骨架：${name(labType)}${f.hasNumber ? '，数字的位置也对上了' : ''}${f.isQuestion ? '，同样用了问句' : ''}。这就是要练的：骨架可以借，词是你自己的。`)
        : sameMove ? T(`Right move (${name(labType)}), different shape: ${failed.map((x) => x.miss).join('; ')}.`, `招式对了（${name(labType)}），骨架不同：${failed.map((x) => x.miss).join('；')}。`)
          : T(`The original is a ${name(labType)} hook. ${HOOK_TYPE_GUIDE[labType].how} Yours reads as ${name(craft.type)}.`, `原标题是“${name(labType)}”：${HOOK_TYPE_GUIDE[labType].how} 你的读起来是“${name(craft.type)}”。`);
    remixOut = { score: clamp(sc), grade: grade(clamp(sc)), structureMatch, sameMove, copied, note, tips: [...failed.map((x) => T(`Match the shape: ${x.miss}.`, `对齐骨架：${x.miss}。`)), ...craft.tips].slice(0, 3), craft: { score: craft.score, grade: craft.grade, dims: craft.dims, type: craft.type } };
  }
  const score = clamp(round(typeScore * 0.25 + whyScore * 0.35 + remixOut.score * 0.4));
  return { labType, typeMatch, typeNote, why: { score: whyScore, found: foundLens, missing: missingLens, note: whyNote }, remix: remixOut, score, grade: grade(score), lang: zh ? 'zh' : 'en' };
}

export function craftScore(piece) {
  const h = piece.hookScore?.score || 0;
  const d = piece.draftScore?.score || 0;
  const p = piece.packageScore?.score || 0;
  const weighted = round(h * 0.4 + d * 0.4 + p * 0.2);
  // The hook is the part a stranger actually sees: a C hook cannot bank as craft A, however polished the rest is.
  const cap = piece.hookScore ? h + 12 : 100;
  const score = Math.min(weighted, cap);
  return { score, grade: grade(score), capped: score < weighted, uncapped: weighted, parts: { hook: h, draft: d, package: p } };
}
