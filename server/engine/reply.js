// Reply drill: a small account gets seen by leaving a useful reply under a bigger one.
// This reads a reply the way the person who wrote the post would: did it add anything, is it about
// what I said, would a stranger learn something from it standing alone. It cannot judge wit or truth.

const CJK = /[㐀-鿿]/;
const CJK_G = /[㐀-鿿]/g;
const isZh = (t) => { const n = (String(t).match(CJK_G) || []).length; return n > 0 && n / Math.max(1, [...String(t)].length) > 0.3; };
const wordsOf = (t) => (String(t).toLowerCase().match(/[a-z0-9][a-z0-9'’.\-]*/g) || []).map((w) => w.replace(/[.'’\-]+$/, ''));
const STOP = new Set('the a an and or but so of to in on at for with from by is are was were be been it its this that these those i you he she we they my your our their me us them as if not no yes do does did have has had just very really about into over out up down than then there here what which who when where why how all any some more most much many one two can could will would should may might also too only own same such'.split(' '));
const stem = (w) => w.replace(/['’]s$/, '').replace(/(ing|ed|es|s)$/, '').replace(/(.)\1$/, '$1');
const content = (t) => wordsOf(t).filter((w) => w.length >= 4 && !STOP.has(w)).map(stem);
const grams = (t) => { const z = (String(t).match(CJK_G) || []); const out = new Set(); for (let i = 0; i < z.length - 1; i++) out.add(z[i] + z[i + 1]); return out; };
const clamp = (n) => Math.max(0, Math.min(100, Math.round(n)));
const gradeOf = (s) => (s >= 91 ? 'S' : s >= 80 ? 'A' : s >= 68 ? 'B' : s >= 55 ? 'C' : 'D');

const FLATTERY = /\b(great|nice|awesome|amazing|love|loved|brilliant|fantastic|excellent|good) (post|thread|point|take|read|one|stuff|work|write-?up|piece|video)\b|\b(so true|this is gold|spot on|well said|couldn'?t agree more|totally agree|100%|this!+|nailed it|needed this|thanks for sharing|great share|underrated)\b/i;
const PRAISE = /\b(wow|stunning|gorgeous|beautiful|incredible|amazing|awesome|love (this|it)|so cool|so good|fantastic|brilliant)\b/i;
const PRAISE_ZH = /(太美了|好美|绝了|厉害|牛[逼啊]?|哇)/;
const FLATTERY_ZH = /(说得太好了|太对了|同意|赞同|学到了|受教了|太棒了|好文|码住|已收藏|写得好|讲得好|爱了|支持)/;
const PROMO = /\b(check out my|follow me|my (newsletter|channel|course|link|profile)|link in (my )?bio|dm me|subscribe to my)\b|https?:\/\/\S+/i;
const PROMO_ZH = /(关注我|看我主页|私信我|我的(主页|频道|专栏)|互关|回关)/;
const RUDE = /\b(idiot|stupid|dumb|moron|clown|shut up|garbage take|trash take|you people)\b/i;
const RUDE_ZH = /(傻[逼比叉]|脑残|智障|闭嘴|垃圾)/;
const TURN = /\b(but|except|unless|although|though|however|the catch|one caveat|counterpoint|the exception|on the other hand|not always|only if|depends on|until)\b/i;
const TURN_ZH = /(但是|不过|除非|然而|问题是|前提是|例外|不一定|要看|反过来)/;
const EXPERIENCE = /\b(i|we) (tried|ran|built|shipped|tested|measured|switched|saw|found|did|used|spent|lost|cut|moved|wrote|hit|had|got|learned|learnt|migrated|benchmarked)\b|\bin my (case|experience|team|shop|kitchen|class)\b|\bwhen (i|we)\b|\bfor (me|us)\b/i;
const EXPERIENCE_ZH = /(我(试过|用了|用过|做过|踩过|发现|测了|测过|换了|遇到|亲测)|我自己|我们(团队|公司)|亲测|实测)/;
const EXAMPLE = /\b(for example|for instance|e\.g\.|such as|like when|case in point|one example|here'?s one)\b/i;
const EXAMPLE_ZH = /(比如|例如|举个例子|像是|拿.{1,8}来说)/;
const POINTER = /\b(the paper|the docs|the changelog|the rfc|the spec|the study|the dataset|section \d|chapter \d|page \d|figure \d)\b/i;

/** Score one reply against the post it answers. `post` is the post's text or title. */
export function scoreReply(text, { post = '', lang } = {}) {
  const t = String(text || '').replace(/\s+/g, ' ').trim();
  const zh = isZh(t) || (lang === 'zh' && !/[a-z]{2,}/i.test(t));   // judged in the language it is written in
  const T = (en, z) => (zh ? z : en);
  const n = zh ? (t.match(CJK_G) || []).length + wordsOf(t).length : wordsOf(t).length;
  if (n < 3) return { score: 0, grade: 'D', dims: {}, why: {}, tips: [T('Nothing to read yet. Say one thing the post did not.', '还没写出内容。说一句原帖没说的。')], adds: [] };

  const promo = (zh ? PROMO_ZH : PROMO).test(t) || PROMO.test(t);
  const rude = (zh ? RUDE_ZH : RUDE).test(t) || RUDE.test(t);

  // what it adds
  const adds = [];
  const postDigits = new Set(String(post).match(/\d[\d,.]*/g) || []);
  const ownDigits = (t.match(/\d[\d,.]*%?/g) || []).filter((d) => !postDigits.has(d.replace(/%$/, '')));
  if (ownDigits.length) adds.push(T('a figure of your own', '你自己的数字'));
  if ((zh ? EXPERIENCE_ZH : EXPERIENCE).test(t)) adds.push(T('first-hand experience', '亲身经历'));
  if ((zh ? EXAMPLE_ZH : EXAMPLE).test(t)) adds.push(T('an example', '一个例子'));
  if ((zh ? TURN_ZH : TURN).test(t)) adds.push(T('a caveat or counterpoint', '一个转折或反例'));
  if (POINTER.test(t)) adds.push(T('a pointer to a source', '指向出处'));
  const q = /[?？]\s*$/.test(t) || /[?？]/.test(t);
  if (q && n >= (zh ? 10 : 6)) adds.push(T('a question that moves it on', '一个把话题往前推的问题'));
  const postNames = new Set((String(post).match(/\b[A-Z][A-Za-z0-9.+\-]{2,}\b/g) || []).map((x) => x.toLowerCase()));
  // a capital only counts as a name mid-sentence; acronyms and names with digits count anywhere
  const ownNames = [...(t.match(/(?<=[a-z0-9,;:)] )[A-Z][A-Za-z0-9.+\-]{2,}\b/g) || []), ...(t.match(/\b(?:[A-Z]{2,}[0-9]*|[A-Za-z]+[0-9]+[A-Za-z0-9]*)\b/g) || [])]
    .filter((x, i, a) => a.indexOf(x) === i && !postNames.has(x.toLowerCase()) && ![...postNames].some((p) => p === x.toLowerCase()) && !new RegExp(`\\b${x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(String(post)));
  if (ownNames.length) adds.push(T('a named thing the post did not mention', '原帖没提到的具体名字'));
  // a bare adjective is only flattery when nothing else came with it
  const flat = (zh ? FLATTERY_ZH : FLATTERY).test(t) || (!adds.length && (zh ? PRAISE_ZH : PRAISE).test(t));
  const addScore = adds.length >= 3 ? 100 : adds.length === 2 ? 88 : adds.length === 1 ? 68 : 28;

  // is it about the post
  let connected = 60; let shared = [];
  if (post) {
    if (zh || CJK.test(post)) { const a = grams(t); const b = grams(post); shared = [...a].filter((g) => b.has(g)); connected = shared.length >= 2 ? 100 : shared.length === 1 ? 75 : 35; }
    else {
      const b = new Set(content(post)); const seen = new Map();   // stem -> the word as the player wrote it
      for (const w of wordsOf(t)) if (w.length >= 4 && !STOP.has(w) && b.has(stem(w)) && !seen.has(stem(w))) seen.set(stem(w), w);
      shared = [...seen.values()]; connected = shared.length >= 2 ? 100 : shared.length === 1 ? 80 : 35;
    }
  }

  // stands alone
  const specific = clamp(35 + (ownDigits.length ? 25 : 0) + (ownNames.length ? 20 : 0) + ((zh ? EXPERIENCE_ZH : EXPERIENCE).test(t) ? 20 : 0) + (n >= (zh ? 20 : 12) ? 10 : 0));

  // length: a reply, not an essay and not a grunt
  const [lo, hi, max] = zh ? [14, 110, 180] : [8, 55, 90];
  const brevity = n < lo ? clamp(30 + (n / lo) * 50) : n <= hi ? 100 : n <= max ? clamp(100 - ((n - hi) / (max - hi)) * 45) : 45;

  // manners
  const tone = rude ? 15 : promo ? 30 : flat && adds.length === 0 ? 25 : flat ? 80 : 100;

  const dims = { adds: addScore, connected, specific, brevity, tone };
  let score = clamp(addScore * 0.4 + connected * 0.2 + specific * 0.15 + brevity * 0.1 + tone * 0.15);
  if (adds.length === 0) score = Math.min(score, flat ? 40 : 58);   // agreement alone is not a reply worth reading
  if (adds.length < 3) score = Math.min(score, 89);   // S is three moves in one reply
  if (promo) score = Math.min(score, 50);
  if (rude) score = Math.min(score, 35);

  const why = {
    adds: adds.length ? T(`adds ${adds.join(', ')}`, `补充了：${adds.join('、')}`) : T('adds nothing the post did not already say', '没有补充原帖之外的东西'),
    connected: !post ? '' : shared.length ? T(`picks up “${shared.slice(0, 3).join('”, “')}” from the post`, `接住了原帖里的“${shared.slice(0, 3).join('”“')}”`) : T('shares no words with the post', '和原帖没有共同的词'),
    specific: T(`${ownDigits.length} figure(s), ${ownNames.length} name(s) of your own`, `你自己的数字 ${ownDigits.length} 个，名字 ${ownNames.length} 个`),
    brevity: T(`${n} words; ${lo}–${hi} reads as a reply`, `${n} 字；${lo}–${hi} 字像一条回复`),
    tone: rude ? T('reads as an insult', '读起来像在骂人') : promo ? T('reads as self-promotion', '读起来像在打广告') : flat && !adds.length ? T('praise only', '只有夸奖') : T('fine', '没问题'),
  };
  const tips = [];
  if (rude) tips.push(T('Argue with the claim, not the person. The author decides who gets seen in their replies.', '反驳观点，别针对人。谁的回复被看到，是原作者说了算。'));
  if (promo) tips.push(T('No links and no “check out my…”. A reply that sells gets muted; a useful one gets a profile click.', '别放链接，也别说“看我主页”。带货的回复会被屏蔽，有用的回复才会被点进主页。'));
  if (!adds.length) tips.push(T('Add one thing the post did not say: a number you measured, a case where it fails, an example from your own work, or the question it leaves open.', '补一句原帖没说的：你量过的数字、它不成立的情况、你自己的例子，或者它留下的问题。'));
  else if (adds.length === 1) tips.push(T(`You brought ${adds[0]}. A second move makes it a reply people quote: pair it with a caveat, a figure or a question.`, `你带来了${adds[0]}。再加一个动作就更值得被引用：配一个转折、数字或问题。`));
  if (post && connected < 60) tips.push(T('Anchor it to the post: name the thing they said that you are answering.', '把话接回原帖：点出你在回应的那句话。'));
  if (brevity < 70) tips.push(n < lo ? T('Too short to carry a thought. One full sentence with a reason in it.', '太短，装不下一个想法。写一个带理由的完整句子。') : T('Long for a reply. Keep the one point and save the rest for your own post.', '作为回复太长了。只留一个点，其余的留给你自己的帖子。'));
  if (flat && adds.length) tips.push(T('Cut the compliment and open on your point: the first line is all most people see.', '把夸奖删掉，直接说你的点：大多数人只看第一行。'));
  const labels = { adds: T('Adds something', '有补充'), connected: T('About the post', '接住原帖'), specific: T('Stands alone', '具体'), brevity: T('Length', '长度'), tone: T('Tone', '语气') };
  const calibration = T('Checks whether the reply adds something a reader could use. It cannot judge wit, truth, or whether the author answers.', '只检查这条回复有没有给读者带来新东西，判断不了幽默、对错，也不知道原作者会不会回你。');
  return { score, grade: gradeOf(score), dims, why, labels, calibration, tips: tips.slice(0, 3), adds, words: n, lang: zh ? 'zh' : 'en' };
}
