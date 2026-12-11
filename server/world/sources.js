// Source Desk: pull the checkable claims out of a player's own draft, then look each one up in real public indexes
// (OpenAlex, Crossref, Wikipedia, Hacker News) so the player can attach a source, mark the claim as their own data,
// or park it on a "read before posting" list.
//
//  - claimsFrom() is pure: no network, deterministic, same sentence → same id.
//  - findSources() sends only the search words (never the draft, never anything about the player), caches every
//    index call on disk, runs the indexes in parallel with ≤ 7 s timeouts, and never throws.
import { getJson, cached, TTL, explain } from './http.js';
import { shortHash, cleanText, stripTags, decodeEntities } from './util.js';

// ---------------------------------------------------------------- shared text bits

const CJK_RE = /[㐀-鿿豈-﫿]/;
const CJK_G = /[㐀-鿿豈-﫿]/g;
const reEsc = (x) => String(x).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** 'zh' when the text is mostly Chinese, else 'en'. */
export function detectLang(text) {
  const s = String(text || '');
  const cjk = (s.match(CJK_G) || []).length;
  const lat = (s.match(/[A-Za-z]/g) || []).length;
  return cjk && cjk * 4 >= lat ? 'zh' : 'en';
}

const langOf = (lang, text) => (lang === 'zh' || lang === 'en' ? lang : detectLang(text));

/** Cut at a word boundary (CJK: anywhere) with an ellipsis. */
function clip(s, max) {
  const t = cleanText(s);
  if (t.length <= max) return t;
  let cut = t.slice(0, max - 1);
  const sp = cut.lastIndexOf(' ');
  if (sp > max * 0.6) cut = cut.slice(0, sp);
  return cut.replace(/[\s,;:，、—–-]+$/, '') + '…';
}

// ---------------------------------------------------------------- markup stripping + sentence split

const ABBR = /\b(e\.g|i\.e|etc|vs|Dr|Mr|Mrs|Ms|Prof|St|No|Inc|Ltd|Co|Jr|Sr|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec|approx|est|U\.S|U\.K|a\.m|p\.m|et al)\./g;

function cleanLine(line) {
  let s = String(line || '');
  s = s.replace(/\[([^\]\n]+)\]\((?:https?:\/\/|www\.)[^)\s]*\)/gi, '$1'); // markdown link → its text
  s = s.replace(/https?:\/\/\S+|\bwww\.\S+/gi, ' ');
  s = s.replace(/\[[^\]\n]{0,200}\]|【[^】\n]{0,40}】/g, ' '); // [HOOK] [CTA] [B-ROLL: …] 【口播】
  s = s.replace(/^\s*#{1,6}\s*/, '');
  s = s.replace(/^\s*(?:[-*•·>▪►✅✔️👉]+\s*)+/u, '');
  s = s.replace(/^\s*(?:(?:step|tip|part|slide)\s*\d{1,2}\s*[:.)\-–—]?|\d{1,2}\s*\/\s*\d{0,2}|\d{1,2}(?:[)、:]|\.(?!\d))|[（(]\d{1,2}[)）]|[一二三四五六七八九十]{1,2}[、.]|第[一二三四五六七八九十\d]{1,2}[步点条][，,：:、]?)\s*/i, '');
  s = s.replace(/\*\*|__|`+|~~/g, '').replace(/(^|\s)[*_](\S)/g, '$1$2').replace(/(\S)[*_](?=\s|$)/g, '$1');
  return cleanText(decodeEntities(s));
}

function splitSentences(line, zh) {
  if (!line) return [];
  const protectedLine = line.replace(ABBR, (m) => m.replace(/\./g, '\u0001'));
  const parts = zh
    ? protectedLine.split(/(?<=[。！？!?；;…])\s*|(?<=\.)\s+(?=[A-Z㐀-鿿])/)
    : protectedLine.split(/(?<=[.!?…;])["”’')\]]*\s+(?=["“‘'(]?[A-Z0-9$£€¥])/);
  return parts.map((p) => cleanText(p.replace(/\u0001/g, '.'))).filter(Boolean);
}

// ---------------------------------------------------------------- figures

const NUM = String.raw`(?:\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?)`;
const SCALE_W = String.raw`(?:thousand|million|billion|trillion|bn|mn)`;
const SCALE_L = String.raw`(?:[kKmMbB](?![A-Za-z]))`;
const NOT_FIG_BEFORE = /(?:\b(?:step|steps|part|parts|day|days|tip|tips|episode|ep|chapter|season|level|no|number|page|slide|version|v|ios|android|windows|ps|gen|mark|rule|week)\s*|#|v)$/i;

// order matters: the first pattern to claim a span wins it
const EN_FIG = [
  ['money', new RegExp(String.raw`(?:US|A|C|NZ|HK)?[$€£¥]\s?${NUM}(?:\s?(?:${SCALE_W}\b|${SCALE_L}))?`, 'g')],
  ['money', new RegExp(String.raw`${NUM}(?:\s?(?:${SCALE_W}\b|${SCALE_L}))?\s?(?:dollars|bucks|euros|pounds sterling|yuan|rupees|USD|EUR|GBP|RMB|CNY)\b`, 'g')],
  ['pct', new RegExp(String.raw`${NUM}\s?(?:%|percent\b|per cent\b|percentage points?\b|pp\b)`, 'g')],
  ['mult', new RegExp(String.raw`${NUM}\s?(?:x|×)(?![A-Za-z0-9])|${NUM}\s?times\b|${NUM}\s?-?fold\b`, 'g')],
  ['scale', new RegExp(String.raw`${NUM}\s?(?:${SCALE_W}\b|${SCALE_L})`, 'g')],
  ['duration', new RegExp(String.raw`${NUM}\s?-?\s?(?:seconds?|secs?|minutes?|mins?|hours?|hrs?|days?|weeks?|months?|years?|yrs?|decades?|centuries)\b`, 'g')],
  ['unit', new RegExp(String.raw`${NUM}\s?(?:kg|mg|g|lbs?|pounds|oz|km|miles?|mph|km/h|calories|kcal|cm|mm|ml|mL|litres?|liters?|GB|MB|TB|fps|Hz|GHz|°[CF]|degrees|cups|glasses|servings|drinks|portions|pills|tablets|doses|steps|words|subscribers|followers|views|likes|downloads|users|employees|people|participants|patients|adults|children|students|respondents|deaths|cases)\b`, 'g')],
  ['year', /\b(?:1[89]\d\d|20\d\d)s?\b/g],
  ['count', new RegExp(String.raw`${NUM}\s+(?:(?:new|more|extra|different|active|paying|monthly|daily|weekly|other|total|young|older)\s+)?[a-z][a-z-]{2,}`, 'g')],
];

const ZH_N = String.raw`(?:\d+(?:\.\d+)?)`;
const ZH_SPELL = String.raw`(?:[零一二两三四五六七八九十百千]+)`;
const ZH_FIG = [
  ['money', new RegExp(String.raw`[¥￥$€£]\s?${ZH_N}(?:\s?[千万亿])?|${ZH_N}\s?[千万亿]?\s?(?:多)?(?:元|块钱?|美元|美金|欧元|人民币|刀)`, 'g')],
  ['pct', new RegExp(String.raw`${ZH_N}\s?[%％]|百分之[\d零一二三四五六七八九十百点.]+|(?<![\d.])\d{1,2}成(?![功本为年绩长熟员都])`, 'g')],
  ['mult', new RegExp(String.raw`(?:${ZH_N}|${ZH_SPELL})\s?倍`, 'g')],
  ['scale', new RegExp(String.raw`(?:${ZH_N}|${ZH_SPELL})\s?(?:万|亿)多?(?:人次|人|次|个|件|名|位|粉丝?|播放|用户|条|篇)?`, 'g')],
  ['year', /(?:1[89]|20)\d\d\s?年(?:代)?|\d{1,2}\s?月\s?\d{1,2}\s?[日号]/g],
  ['duration', new RegExp(String.raw`${ZH_N}\s?(?:个)?(?:秒钟?|分钟|小时|天|周|个月|年)(?!代)`, 'g')],
  ['unit', new RegExp(String.raw`${ZH_N}\s?(?:毫升|ml|ML|mL|克|g|毫克|mg|公斤|kg|斤|岁|度|大卡|千卡|卡路里|cm|厘米|公里|米|步)`, 'g')],
  ['count', new RegExp(String.raw`${ZH_N}\s?(?:多)?(?:个|人|次|位|名|件|款|支|瓶|家|篇|条|项|种|粉丝|播放|评论|赞)`, 'g')],
];

const numVal = (s) => {
  const m = String(s).match(/\d[\d,]*(?:\.\d+)?/);
  return m ? parseFloat(m[0].replace(/,/g, '')) : NaN;
};

/**
 * Figures in a sentence, as written, with a type. 'year' figures are listed but do not make a sentence a figure claim.
 * @returns {{text:string, type:string, at:number}[]}
 */
export function figuresIn(sentence, lang) {
  const s = String(sentence || '');
  const zh = langOf(lang, s) === 'zh';
  const taken = new Array(s.length).fill(false);
  const out = [];
  for (const [type, re] of zh ? ZH_FIG : EN_FIG) {
    re.lastIndex = 0;
    let m;
    while ((m = re.exec(s))) {
      const text = m[0].trim();
      const at = m.index + m[0].indexOf(text);
      const end = at + text.length;
      if (!text) { re.lastIndex++; continue; }
      let clash = false;
      for (let i = at; i < end; i++) if (taken[i]) { clash = true; break; }
      if (clash) continue;
      if (!zh) {
        const before = s.slice(Math.max(0, at - 12), at);
        if (NOT_FIG_BEFORE.test(before.trimEnd()) && type !== 'money' && type !== 'pct') continue; // "Step 3", "#1", "iOS 17"
        if (/[\d.,]$/.test(s.slice(0, at)) || /^[:\d]/.test(s.slice(end))) continue; // inside a bigger token / clock time
        if (type === 'count') {
          const v = numVal(text); const noun = text.split(/\s+/).pop().toLowerCase();
          if (!(v >= 10 || /\./.test(text.split(/\s+/)[0])) || /^(?:1[89]\d\d|20\d\d)$/.test(text.split(/\s+/)[0]) || STOP.has(noun) || HEDGE.has(noun)) continue;
        }
        if (type === 'unit' && /^(?:people|users|adults|children|students|words|steps)$/i.test(text.split(/\s+/).pop()) && !(numVal(text) >= 10)) continue;
      } else {
        if (/[\d.]$/.test(s.slice(0, at))) continue;
        if (type === 'count' && !(numVal(text) >= 10)) continue; // "3个" is a small count, not a figure
        if (type === 'duration' && /^(?:1[89]|20)\d\d\s?年$/.test(text)) continue;
      }
      for (let i = at; i < end; i++) taken[i] = true;
      out.push({ text, type, at });
    }
  }
  return out.sort((a, b) => a.at - b.at);
}

const figKey = (f) => String(f).toLowerCase().replace(/[\s,]/g, '').replace(/percentagepoints?|percent|percent/g, '%').replace(/％/g, '%');

// ---------------------------------------------------------------- kind detection

// research words that make a study claim on their own…
const EN_STUDY_STRONG = /\b(?:researchers?|scientists?|according to|data (?:shows?|suggests?|from)|meta-analys[ie]s|peer[- ]reviewed|published in|journal|census|statistics show|clinical trials?)\b/i;
// …and ones that only do with a finding verb ("one study is a starting point" is not a claim; "a study found" is)
const EN_STUDY_NOUN = /\b(?:stud(?:y|ies)|research|papers?|trials?|surveys?|polls?|reports?)\b/i;
const EN_FINDING = /\b(?:found|finds?|shows?|showed|shown|reports?|reported|measured|measures?|suggests?|suggested|concluded|estimates?|estimated|followed|tracked|analy[sz]ed|surveyed|tested|compared|linked|associated|revealed|discovered|observed|recorded|predicts?|predicted|confirmed|demonstrat\w*|indicates?|indicated)\b/i;
const ZH_STUDY_STRONG = /数据显示|数据表明|研究人员|研究者|科学家|据.{0,10}(?:统计|报道|数据)|发表在|期刊|研究发现|调查显示|统计显示/;
const ZH_STUDY_NOUN = /研究|调查|论文|实验|报告|问卷|统计/;
const ZH_FINDING = /发现|显示|表明|指出|证实|测量|测得|估计|分析|追踪|记录/;
// the writer framing a sentence as their own judgement
const EN_JUDGE = /\b(?:I think|I believe|I suspect|I guess|I feel|I'd say|I reckon|in my (?:view|opinion)|my take|my guess|to me|honestly|imo|imho|personally)\b/i;
const ZH_JUDGE = /我觉得|我认为|个人觉得|个人认为|依我看|我猜|在我看来|说实话/;
// short sentences that only point at what comes next
const EN_TRANSITION = /^(?:(?:so|now|and|but|okay|ok),?\s+)?(?:here is|here's|here are|this is where|that's where|the part|what follows|next up|next,|let's|let me|now for)\b/i;
const ZH_TRANSITION = /^(?:接下来|下面|先说|再说|我们来看|来看看|最后说)/;
// a superlative needs a concrete subject: "the only bank that…", "the first study to…", "a record high"
const EN_SUPER_NP = /\b(?:the|a|an|its|their|his|her|our|world's|america's)\s+(?:[\w-]+\s+)?(?:first|only|biggest|largest|fastest|slowest|highest|lowest|cheapest|richest|oldest|youngest|longest|smallest|most\s+\w+|least\s+\w+|record|best-selling|top-selling|#1|number one)\b/i;
/** A named entity: a capitalised word that does not open the sentence, or an acronym. */
function hasEntity(s) {
  const re = /\b[A-Z][\w'’&.+-]*/g;
  let m;
  while ((m = re.exec(s))) {
    const w = m[0];
    if (isAcronym(w)) return true;
    if (m.index === 0 || /^(?:I|I'm|I've|I'd|I'll)$/.test(w)) continue;
    if (/[.!?:]\s*["“']?$/.test(s.slice(0, m.index))) continue; // starts a clause
    return true;
  }
  return false;
}
const EN_ATTRIB_NAME = /(?:^|[\s,(])((?:[A-Z][\w'’.&-]*|[A-Z]{2,})(?:\s+(?:of|for|and|&|de|van|von)?\s*[A-Z][\w'’.&-]*){0,4})\s+(?:has\s+|have\s+|had\s+)?(?:said|says|found|finds|reported|reports|claims?|claimed|estimates?|estimated|announced|told|wrote|writes|warned|argues?|argued|confirmed|admitted|revealed|predicts?|predicted)\b/;
const EN_ATTRIB_THE = /\b(?:the|a|an)\s+(?:[a-z]+\s+){0,2}(?:company|ceo|founder|spokesperson|government|agency|ministry|bank|report|official|officials|analysts?|authors?|team|firm|platform)\s+(?:has\s+)?(?:said|says|reported|claims?|claimed|estimated|announced|confirmed|admitted|revealed)\b/i;
const EN_QUOTE = /["“][^"”]{8,}["”],?\s+(?:said|says|writes|wrote|according to|per)\s+(?:[A-Z]|the\s)/;
const PRONOUN_SUBJ = /^(?:I|We|You|He|She|They|It|This|That|There|My|Our|Your|His|Her|Their|Its|The|A|An|And|But|So|If|When|Then|Also)$/;
const ZH_ATTRIB = /表示|指出|(?<![声宣简昵俗号])称(?![为号赞呼作之道])|声称|透露|宣布|坦言|强调|援引|据.{1,12}(?:说|称|消息)/;
const EN_SUPER = /\b(?:first|only|biggest|largest|fastest|slowest|highest|lowest|cheapest|richest|oldest|youngest|longest|smallest|most|least|never|always|every|everyone|everybody|nobody|no one|record|ever|unprecedented|#1|number one|no\.\s?1)\b/i;
const ZH_SUPER = /最(?![近后终初好少要先早多])|第一(?![步点条次个是,，、：:])|唯一|从来|从未|所有|史上|首个|首次|全球首|全网|没有人|人人都/;
const EN_OPINION = /\b(?:I think|I feel|I believe|I guess|I'd say|I reckon|I love|I hate|I prefer|I like|in my (?:opinion|view|experience)|imo|imho|personally|my (?:favou?rite|top|personal|go-to)|favou?rite|to me\b|feels? like|honestly)\b/i;
const ZH_OPINION = /我觉得|我认为|我个人|个人觉得|个人认为|私心|最(?:喜欢|爱)|我爱|安利|推荐|心头好|真心觉得/;
const EN_IMPERATIVE = /^(?:(?:so|now|and|just|then|always|never|please|first|next|finally|also),?\s+)*(?:do|don't|dont|stop|start|try|make|use|go|open|write|post|take|keep|check|read|watch|ask|remember|avoid|be|let|put|get|buy|add|click|subscribe|follow|comment|like|share|save|join|grab|download|sign|tap|hit|drop|tell|pick|spend|set|turn|skip|forget|trust|stay|think)\b/i;
const EN_DATE = /\b(?:1[89]\d\d|20\d\d)s?\b|\b(?:January|February|March|April|May|June|July|August|September|October|November|December|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sept?|Oct|Nov|Dec)\.?\s+\d{1,2}(?:st|nd|rd|th)?\b/;
const ZH_DATE = /(?:1[89]|20)\d\d\s?年|\d{1,2}\s?月\s?\d{1,2}\s?[日号]/;

const EN_OWN_SUBJ = /(?:^|[,;:—–(]\s*|\b(?:and|but|so|then|when|after|because|until|since|before|once|if|while|last year|this year)\s+)(?:I|we|We)(?:['’](?:m|ve|d|ll))?\s+(?!(?:all\s+)?(?:know|think|believe|hear|heard|see|saw|read|learn|learned|found out|now know)\b)/;
const EN_OWN_POSS = /^(?:(?:so|and|but|honestly|last year|this year|in \d{4}),?\s+)?(?:my|our|My|Our)\s/;
const ZH_OWN = /我们|咱们?|我(?!国)/;

function kindOf(s, zh, figs) {
  const scaled = figs.filter((f) => f.type !== 'year');
  const finding = zh ? ZH_FINDING.test(s) : EN_FINDING.test(s);
  // the writer's own judgement is not checkable unless it carries a figure with a unit
  if ((zh ? ZH_JUDGE : EN_JUDGE).test(s) && !scaled.length) return null;
  // "Here is the part most coverage skipped." points forward; it claims nothing
  const words = zh ? (s.match(CJK_G) || []).length / 2 : s.split(/\s+/).length;
  if (words < 12 && (zh ? ZH_TRANSITION : EN_TRANSITION).test(s) && !figs.length && !finding && (zh || !hasEntity(s))) return null;
  const hasStudy = zh ? ZH_STUDY_STRONG.test(s) || (ZH_STUDY_NOUN.test(s) && finding) : EN_STUDY_STRONG.test(s) || (EN_STUDY_NOUN.test(s) && finding);
  let attrib = false;
  if (zh) attrib = ZH_ATTRIB.test(s);
  else {
    const m = s.match(EN_ATTRIB_NAME);
    const name = m ? m[1].replace(/^(?:The|A|An)\s+/, '') : '';
    attrib = (!!name && !PRONOUN_SUBJ.test(name.split(/\s+/)[0])) || EN_ATTRIB_THE.test(s) || EN_QUOTE.test(s);
  }
  const opinion = zh ? ZH_OPINION.test(s) : EN_OPINION.test(s);
  const imperative = !zh && EN_IMPERATIVE.test(s);
  const superl = (zh ? ZH_SUPER.test(s) : EN_SUPER.test(s.replace(/^(?:first|firstly),?\s/i, '')) && (hasEntity(s) || EN_SUPER_NP.test(s))) && !opinion && !imperative;
  const dated = (zh ? ZH_DATE.test(s) : EN_DATE.test(s)) && !opinion;
  if (hasStudy) return 'study';
  if (scaled.length) return 'figure';
  if (attrib) return 'attribution';
  if (superl) return 'superlative';
  if (dated) return 'date';
  return null;
}

function isOwn(s, zh, figs, kind) {
  if (kind === 'study' || kind === 'attribution') return false;
  const first = figs.find((f) => f.type !== 'year') || figs[0];
  if (zh) {
    const m = s.match(ZH_OWN);
    if (!m) return false;
    return first ? m.index < first.at : m.index < 6;
  }
  const subj = s.match(EN_OWN_SUBJ);
  const poss = s.match(EN_OWN_POSS);
  const at = Math.min(subj ? subj.index : Infinity, poss ? poss.index : Infinity);
  if (at === Infinity) return false;
  return first ? at < first.at : true;
}

// ---------------------------------------------------------------- terms

const STOP = new Set(('a an the and or but so of to in on at for with from by is are was were be been being it its it\'s this that these those i you he she we they my your our their me us them him her his as if not no yes do does did done have has had having just than then there here what which who whom when where why how all any some more most much many one two three four five six seven eight nine ten can could will would should may might must shall also too only own same such every never always still ever thing things stuff people person way ways time times year years day days week weeks month months hour hours minute minutes make made makes making get gets got getting know knew known need needs want wants like new old good bad better worse best worst first last next nobody everyone everybody something nothing anything someone anyone tell tells told says said say stop start started here\'s what\'s don\'t didn\'t doesn\'t can\'t won\'t isn\'t i\'m i\'ve wrong right real finally learned tried took take turned went work works worked using used use cannot mean means meant before after until while because without within across between against each both either neither whose onto upon aren\'t wasn\'t found find finds think thought show shows showed shown keep keeps kept give gives gave going goes come comes came look looks looked per via into over out up down about around through during under again further once off above below other another lot lots bit kind sort able across almost every per cent percent percentage dollars dollar times am pm etc vs via yet ago since whether though although however instead rather even let lets go put set see seen saw back now today tomorrow yesterday less fewer least number numbers part since according reported reports claims claim said say says found estimated announced wrote writes warned argue argues argued confirmed admitted revealed predicts predicted told'
).split(/\s+/));
const HEDGE = new Set('really very just actually basically literally probably maybe perhaps roughly nearly almost about approximately around huge massive insane crazy totally completely absolutely seriously truly simply clearly obviously definitely certainly quite pretty extremely incredibly super whole entire full big small little great major minor key important significant several various many few lot honestly frankly early late recent common typical average daily weekly monthly annual overall'.split(' '));
// words that describe the kind of claim, not its subject: useless as search terms
const GENERIC = new Set('study studies research researchers researcher scientist scientists paper papers trial trials survey surveys surveyed data report reports reported journal analysis evidence findings result results fact facts statistic statistics stat stats percent increase decrease rise drop growth average median rate rates amount total share chance risk higher lower faster slower bigger smaller cheaper record biggest largest fastest slowest highest lowest cheapest richest oldest youngest longest smallest everyone everybody nobody unprecedented ones'.split(' '));
const ZH_FUNC = /[的地得了着过是在和与及或也都就而但被把对从向给让这那吗呢吧啊呀哦嘛很太更还又才只我你他她它们您咱最一克块元倍不没有会能可要想到比超达约近占为以于之其每各该此些么啥怎款瓶个位次将已曾再并且等值涨降买花用，。！？；：、“”‘’（）《》【】—…·\s,.!?;:()"'\[\]%％\d]+/;
const ZH_GENERIC = new Set('研究 数据 显示 表明 调查 报告 表示 指出 发现 认为 觉得 时候 东西 大家 自己 今天 现在 其实 真的 已经 一下 非常 特别 可以 因为 所以 但是 如果 然后 而且 就是 还是 一个 这个 那个 什么 怎么 没有 不是 我们 你们 他们 价格 花了 买了 左右 大概 差不多 以上 以下 一共 一直 所有 第一 唯一 从来 史上 首次 科学家 论文 实验 统计 期刊 声称 透露 宣布 强调 结果 比例 增长 下降 提高 降低 超过 达到 不到 至少 最多 一年 每天 每个 每次 这种 那种 一种 一样 那么 这么 样本 单位 微克 毫克 公斤 毫升 人数 次数 倍数 可能 应该 需要 知道 告诉 宝宝们 姐妹们 家人们 姐妹 朋友们 全网 添加 减少 增加 明显 官方 同比 环比 去年 今年 明年 到底 不值 值不 规模 市场 产品'.split(' '));

// units and measurement words are never search terms ("4,800 micrograms per gram" is not about Gram stains)
const UNIT_WORDS = new Set('gram grams g microgram micrograms mcg milligram milligrams mg kilogram kilograms kg pound pounds lb lbs ounce ounces oz litre litres liter liters millilitre millilitres milliliter milliliters ml metre metres meter meters km mile miles inch inches foot feet cm mm percent percentage per cent sample samples time times year years month months week weeks day days hour hours minute minutes second seconds people person persons participants respondents unit units dose doses serving servings cup cups glass glasses spoonful spoonfuls teaspoon teaspoons tablespoon tablespoons handful piece pieces amount amounts level levels about more less dollar dollars cents usd eur gbp fold'.split(' '));

const isAcronym = (w) => /^[A-Z][A-Z0-9&-]*[A-Z0-9]s?$/.test(w) && (w.match(/[A-Z]/g) || []).length >= 2;

// verbs and verb forms make poor search words ("followed", "saves", "cancel")
const VERBS = new Set('cut cuts cancel cancelling canceled cancelled drink drinks drank save saves saved spend spends spent pay pays paid buy buys bought sell sells sold earn earns earned lose loses lost eat eats ate grow grows grew rise rises rose fall falls fell cost costs help helps helped measure measured follow followed forgot forget reduce reduces reduced increase increases increased lower lowers lowered boost boosts boosted double doubles doubled jump jumped hit hits reach reached become became lead leads led suggest suggests suggested show showed live lived die died run runs ran post posted watch watched refund refunds refunded charge charges charged collect collects collected skip skipped matter matters'.split(' '));
const verbish = (k) => VERBS.has(k) || (/(?:ed|ing)$/.test(k) && k.length > 5 && !/^(?:need|seed|feed|speed|shed|bring|thing|king|ring|spring|string|wing|ceiling|evening|morning|building|wedding|pudding|clothing|funding|housing|spending|training|marketing|nothing|something|everything|hundred|kindred|sacred|naked|wicked)$/.test(k));

const VENUE_WORDS = /\b(?:Journal|Annals|Proceedings|Review|Reviews|Magazine|Times|Post|News|Gazette|Herald|Tribune|Bulletin|Letters|Reports)\b/;

function enTerms(s, figs, max) {
  const masked = figs.reduce((acc, f) => acc.slice(0, f.at) + ' '.repeat(f.text.length) + acc.slice(f.at + f.text.length), s);
  const toks = [];
  const re = /[A-Za-z][A-Za-z0-9'’&.+-]*[A-Za-z0-9+]|[A-Za-z]/g;
  let m;
  while ((m = re.exec(masked))) toks.push({ w: m[0].replace(/['’]s$/, '').replace(/\.$/, ''), at: m.index, end: m.index + m[0].length });
  const cands = new Map(); // lower → {t, score, at}
  const add = (t, score, at) => {
    const k = t.toLowerCase();
    const old = cands.get(k);
    if (!old || old.score < score) cands.set(k, { t, score, at });
  };
  const content = (w) => {
    const k = w.toLowerCase();
    return k.length >= 3 && !STOP.has(k) && !HEDGE.has(k) && !GENERIC.has(k) && !UNIT_WORDS.has(k) && !/^\d/.test(k);
  };
  // 1. named entities: runs of capitalised words / acronyms (a lone sentence-initial capital needs to look like a name)
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i];
    if (!/^[A-Z]/.test(t.w)) continue;
    const run = [t];
    let j = i + 1;
    while (j < toks.length) {
      const gap = masked.slice(toks[j - 1].end, toks[j].at);
      if (!/^[ \t]+$/.test(gap) && !/^\s*&\s*$/.test(gap)) break;
      if (/^[A-Z]/.test(toks[j].w)) { run.push(toks[j]); j++; continue; }
      if (/^(?:of|for|de|van|von|and)$/.test(toks[j].w) && toks[j + 1] && /^[A-Z]/.test(toks[j + 1].w) && /^[ \t]+$/.test(masked.slice(toks[j].end, toks[j + 1].at))) { run.push(toks[j]); j++; continue; }
      break;
    }
    i = j - 1;
    // trim leading / trailing stop-ish words ("The", "And", "I")
    while (run.length && (STOP.has(run[0].w.toLowerCase()) || HEDGE.has(run[0].w.toLowerCase()) || GENERIC.has(run[0].w.toLowerCase()) || run[0].w === 'I')) run.shift();
    while (run.length && (STOP.has(run[run.length - 1].w.toLowerCase()) || /^(?:of|for|de|and)$/.test(run[run.length - 1].w))) run.pop();
    if (!run.length) continue;
    const phrase = run.map((r) => r.w).join(' ');
    const sentenceStart = run[0].at === toks[0]?.at && run.length === 1;
    // a journal or outlet names where the claim was published, not what it is about: keep it, but behind the subject
    if (run.length > 1) add(phrase, VENUE_WORDS.test(phrase) ? 15 : 30 + run.length, run[0].at);
    else if (isAcronym(run[0].w)) add(run[0].w.replace(/s$/, ''), 28, run[0].at);
    else if (!sentenceStart && content(run[0].w)) add(run[0].w, 24 + Math.min(run[0].w.length, 8) / 10, run[0].at);
    else if (content(run[0].w) && !verbish(run[0].w.toLowerCase())) add(run[0].w, 6 + Math.min(run[0].w.length, 12) / 2, run[0].at);
  }
  // 2. the noun phrase right after (or right before) each figure: "40% of adults", "$35 subscription"
  for (const f of figs) {
    if (f.type === 'year') continue;
    const end = f.at + f.text.length;
    const after = toks.filter((t) => t.at >= end).slice(0, 5);
    let took = 0;
    for (const t of after) {
      const k = t.w.toLowerCase();
      if (!took && (/^(?:of|a|an|the|more|less|per|in|on|for|to|than|extra|new|each|every|from|lower|higher)$/.test(k) || GENERIC.has(k) || HEDGE.has(k) || UNIT_WORDS.has(k))) continue;
      if (!content(t.w) || verbish(k)) break;
      add(t.w, 18 - took, t.at); took++;
      if (took >= 2) break;
    }
    const before = toks.filter((t) => t.end <= f.at).slice(-1)[0];
    if (before && content(before.w) && !verbish(before.w.toLowerCase()) && f.at - before.end <= 2) add(before.w, 14, before.at);
  }
  // 3. the rarest remaining content words (length is a decent proxy for rarity)
  for (const t of toks) if (content(t.w) && !verbish(t.w.toLowerCase())) add(/^[A-Z][a-z]/.test(t.w) && t !== toks[0] ? t.w : t.w.toLowerCase(), Math.min(t.w.length, 12) / 2, t.at);
  // 4. two-word noun compounds ("brain tissue", "overdraft fees"): the last two plain content words of a run
  for (let i = 0; i < toks.length; i++) {
    const plain = (t) => t && /^[a-z]/.test(t.w) && content(t.w) && !verbish(t.w.toLowerCase());
    if (!plain(toks[i])) continue;
    let j = i;
    while (plain(toks[j + 1]) && /^ +$/.test(masked.slice(toks[j].end, toks[j + 1].at))) j++;
    // English compounds are "modifier head"; a plural first word ("refunds overdrafts") is a verb or a list, not a compound
    if (j > i && !/[^su]s$/i.test(toks[j - 1].w)) add(`${toks[j - 1].w} ${toks[j].w}`.toLowerCase(), 8 + (Math.min(toks[j - 1].w.length, 12) + Math.min(toks[j].w.length, 12)) / 4, toks[j - 1].at);
    i = j;
  }
  // a word already inside a chosen phrase is not a separate term
  const ranked = [...cands.values()].sort((a, b) => b.score - a.score || a.at - b.at);
  const out = [];
  const roots = new Set();
  const rootOf = (w) => { const k = w.toLowerCase(); return k.length >= 7 ? k.slice(0, 6) : k.replace(/(?:ies|es|s)$/, ''); };
  for (const c of ranked) {
    const words = c.t.split(/\s+/);
    if (words.length === 1 && out.some((o) => o.split(/\s+/).length > 1 && o.toLowerCase().split(/\s+/).includes(c.t.toLowerCase()))) continue;
    const r = words.map(rootOf).join(' ');
    if (roots.has(r)) continue;
    roots.add(r);
    if (words.length > 1) {
      // a phrase takes the place of the single words it contains ("overdraft", "fees" → "overdraft fees")
      const lw = words.map((w) => w.toLowerCase());
      const inside = out.map((o, i) => (lw.includes(o.toLowerCase()) ? i : -1)).filter((i) => i >= 0);
      if (inside.length) {
        out[inside[0]] = c.t;
        for (const i of inside.slice(1).reverse()) out.splice(i, 1);
        continue;
      }
    }
    out.push(c.t);
    if (out.length >= max) break;
  }
  return out;
}

function zhTerms(s, figs, max) {
  const masked = figs.reduce((acc, f) => acc.slice(0, f.at) + '|'.repeat(f.text.length) + acc.slice(f.at + f.text.length), s);
  const cands = new Map();
  const add = (t, score, at) => { const old = cands.get(t); if (!old || old.score < score) cands.set(t, { t, score, at }); };
  // Latin brand / product names inside a Chinese sentence ("SK-II", "iPhone 16")
  const lat = /[A-Za-z][A-Za-z0-9+.'’-]*[A-Za-z0-9+]|[A-Z]{2,}/g;
  let m;
  while ((m = lat.exec(masked))) {
    const w = m[0];
    if (w.length >= 2 && !STOP.has(w.toLowerCase()) && !/^(?:ml|mg|kg|cm|g)$/i.test(w)) add(w, 30 + Math.min(w.length, 8) / 10, m.index);
  }
  // 2–4 character CJK runs between function characters
  const runRe = new RegExp(`[^${ZH_FUNC.source.slice(1, -2)}]+`, 'g');
  while ((m = runRe.exec(masked))) {
    const run = m[0].replace(/[A-Za-z0-9|+.'’-]+/g, ' ');
    for (const piece of run.split(/\s+/)) {
      if (!CJK_RE.test(piece)) continue;
      const base = m.index + m[0].indexOf(piece);
      const chunks = [];
      if (piece.length <= 4) chunks.push([piece, 0]);
      else for (let i = 0; i + 2 <= piece.length; i += 2) chunks.push([piece.slice(i, piece.length - i === 3 ? i + 3 : i + 2), i]); // Chinese words are mostly two characters
      for (let [c, off] of chunks) {
        // peel generic words off either end ("数据显示美白" → "美白")
        for (let k = 0; k < 2; k++) {
          for (const g of ZH_GENERIC) {
            if (c.length > g.length && c.startsWith(g)) { c = c.slice(g.length); off += g.length; }
            if (c.length > g.length && c.endsWith(g)) c = c.slice(0, -g.length);
          }
        }
        if (c.length < 2 || ZH_GENERIC.has(c) || !CJK_RE.test(c)) continue;
        const at = base + off;
        const near = figs.some((f) => f.type !== 'year' && (Math.abs(f.at + f.text.length - at) <= 1 || Math.abs(at + c.length - f.at) <= 1));
        add(c, (near ? 18 : 0) + c.length * 3 - at / 1000, at);
      }
    }
  }
  return [...cands.values()].sort((a, b) => b.score - a.score || a.at - b.at).slice(0, max).map((c) => c.t);
}

function buildQuery(terms, maxLen = 90) {
  let q = '';
  for (const t of terms) {
    const next = q ? `${q} ${t}` : t;
    if (next.length > maxLen) break;
    q = next;
  }
  return q;
}

// ---------------------------------------------------------------- claimsFrom

// sentences that open by pointing back at the previous one
const EN_BACKREF = /^(?:(?:and|but|so|also|still),?\s+)?(?:the (?:researchers?|study|studies|scientists?|authors?|team|paper|report|survey|findings|results|data|experts?|analysis|trial)|they|it|this|that|these|those|he|she|its|their)\b/i;
const ZH_BACKREF = /^(?:而且|此外|同时|但|并且)?[，,]?(?:这项研究|该研究|这项调查|该调查|这份报告|该报告|研究人员|研究者|他们|它们?|她们?|他|这些|该)/;

const KIND_RANK = { study: 0, figure: 1, attribution: 2, date: 3, superlative: 4 };
const normQuote = (s) => cleanText(s).toLowerCase().replace(/[^\p{L}\p{N}%$€£¥]+/gu, ' ').trim();
function tokenSet(s, zh) {
  const n = normQuote(s);
  if (!zh) return new Set(n.split(' ').filter(Boolean));
  const c = n.replace(/\s+/g, '');
  const out = new Set();
  for (let i = 0; i < c.length - 1; i++) out.add(c.slice(i, i + 2));
  return out;
}
const jaccard = (a, b) => { let i = 0; for (const x of a) if (b.has(x)) i++; const u = a.size + b.size - i; return u ? i / u : 1; };

/**
 * The sentences of a draft that a careful editor would want a source for, most checkable first.
 * @param {string} text the draft (game markup such as [HOOK], [B-ROLL: …], headings, list numbers and URLs is ignored)
 * @param {{lang?:'en'|'zh', hook?:string, max?:number}} [ctx]
 * @returns {{id:string, quote:string, kind:string, figures:string[], terms:string[], borrowed:string[], query:string, inHook:boolean, own?:true}[]}
 *   terms come from the sentence itself, except `borrowed` (also listed first in terms): the subject taken from the
 *   previous claim in the same paragraph (or the draft's topic words) when the sentence leans on it. The hook is only
 *   used for the inHook flag, never for terms.
 */
export function claimsFrom(text, { lang, hook, max = 6 } = {}) {
  const src = String(text || '');
  if (!src.trim()) return [];
  const L = langOf(lang, src);
  const zh = L === 'zh';
  // the hook: ctx.hook, else the [HOOK] line of the script itself
  let hookText = hook;
  if (hookText == null) {
    const hm = src.match(/^\s*(?:\[\s*hook\s*\]|【\s*(?:hook|钩子|开头)\s*】)\s*(.+)$/im);
    hookText = hm ? hm[1] : '';
  }
  const hookFigs = new Set(figuresIn(cleanLine(hookText || ''), L).map((f) => figKey(f.text)));

  // sentences with their paragraph; the hook line itself is a claim like any other, but nothing is ever borrowed from it
  const sentences = [];
  let para = 0;
  for (const raw of src.split(/\r?\n/)) {
    if (!raw.trim()) { para++; continue; }
    const isHook = /^\s*(?:\[\s*hook\s*\]|【\s*(?:hook|钩子|开头)\s*】)/i.test(raw);
    const line = cleanLine(raw);
    if (!line) continue;
    for (const text of splitSentences(line, zh)) sentences.push({ text, para, isHook });
  }
  const termsOf = (sent, figs) => (zh ? zhTerms(sent, figs, 6) : enTerms(sent, figs, 6));
  // the draft's topic words (hook line excluded): the fallback when a sentence leans on context and has no claim before it
  const topicCount = new Map(); // term → number of sentences it appears in
  for (const x of sentences) {
    if (x.isHook) continue;
    for (const t of new Set(termsOf(x.text, figuresIn(x.text, L)))) topicCount.set(t, (topicCount.get(t) || 0) + 1);
  }
  const rootKey = (t) => t.toLowerCase().split(/\s+/).map((w) => (w.length >= 7 ? w.slice(0, 6) : w.replace(/(?:ies|es|s)$/, ''))).join(' ');
  const overlaps = (a, b) => { const ra = rootKey(a).split(' '); const rb = rootKey(b).split(' '); return ra.some((w) => rb.includes(w)); };

  const found = [];
  let order = 0;
  let prev = null; // { para, terms } of the last claim-bearing (non-hook) sentence
  {
    for (const { text: sent, para: p, isHook } of sentences) {
      const len = zh ? (sent.match(CJK_G) || []).length + (sent.match(/[A-Za-z]+/g) || []).length : sent.split(/\s+/).length;
      if (len < (zh ? 6 : 4)) continue;
      const figs = figuresIn(sent, L);
      const kind = kindOf(sent, zh, figs);
      if (!kind) continue;
      const own = isOwn(sent, zh, figs, kind);
      const ownTerms = termsOf(sent, figs);
      // a sentence that leans on the one before ("The researchers measured…") borrows that one's subject
      let borrowed = [];
      const thin = ownTerms.length < 2;
      if (thin || (zh ? ZH_BACKREF : EN_BACKREF).test(sent)) {
        // the previous claim in this paragraph; else (only when the sentence has no subject of its own) the draft's topic
        const pool = prev && prev.para === p ? prev.terms
          : thin ? [...topicCount].filter(([t, n]) => n >= 2 || topicCount.size <= 3).sort((a, b) => b[1] - a[1] || b[0].length - a[0].length).map(([t]) => t) : [];
        borrowed = pool.filter((t) => !ownTerms.some((o) => overlaps(o, t))).slice(0, 2);
      }
      if (!isHook) prev = { para: p, terms: ownTerms };
      const terms = [...borrowed, ...ownTerms].slice(0, 6);
      const figures = [...new Map(figs.map((f) => [figKey(f.text), f.text])).values()];
      const quote = clip(sent, 240);
      found.push({
        id: shortHash(normQuote(sent)),
        quote, kind, figures, terms, borrowed,
        // relevance-ranked indexes do best with the 3–4 strongest words; a borrowed subject plus at most one own word
        query: buildQuery(borrowed.length ? terms.slice(0, borrowed.length + 1) : terms.slice(0, 4)),
        inHook: figures.some((f) => hookFigs.has(figKey(f))),
        ...(own ? { own: true } : {}),
        _scaled: new Set(figs.filter((f) => f.type !== 'year').map((f) => figKey(f.text))).size,
        _distinct: new Set(figs.map((f) => figKey(f.text))).size,
        _order: order++, _tok: tokenSet(sent, zh),
      });
    }
  }
  found.sort((a, b) => (a.own ? 1 : 0) - (b.own ? 1 : 0) || KIND_RANK[a.kind] - KIND_RANK[b.kind] || b._distinct - a._distinct || a._order - b._order);
  const out = [];
  for (const c of found) {
    if (out.some((o) => o.id === c.id || jaccard(o._tok, c._tok) >= 0.8)) continue; // near-identical sentence already kept
    out.push(c);
    if (out.length >= max) break;
  }
  return out.map(({ _scaled, _distinct, _order, _tok, ...rest }) => rest);
}

// ---------------------------------------------------------------- findSources

export const SOURCE_KINDS = {
  paper: { en: 'Research paper', zh: '论文' },
  reference: { en: 'Reference', zh: '参考资料' },
  discussion: { en: 'Discussion', zh: '讨论' },
};

const LABEL = { openalex: 'OpenAlex', crossref: 'Crossref', wikipedia: 'Wikipedia', hackernews: 'Hacker News' };
const DAY = 24 * 3600_000;
const HOUR = 3600_000;
const IDX = { timeout: 7000, ttl: 0 }; // cached() below does the caching
const fmtCount = (n) => Number(n).toLocaleString('en-US');

/** One citation line the player can paste under a post: "Title — Venue (Year). URL" */
export function sourceLine(item) {
  if (!item) return '';
  const title = cleanText(item.title || '');
  const venue = cleanText(item.venue || '');
  const head = [title, venue].filter(Boolean).join(' — ');
  const year = item.year ? ` (${item.year})` : '';
  return `${head}${year}.${item.url ? ` ${item.url}` : ''}`.trim();
}

/** Run one index through the disk cache; failures are reported, never thrown. */
async function viaCache(source, key, ttl, fetcher) {
  let failure = null;
  const val = await cached(`sources:${source}:${key}`, ttl, async () => {
    const r = await fetcher();
    if (r.fail) { failure = r.fail; return null; }
    return r.items;
  });
  if (val != null) return { items: val };
  const status = failure?.status;
  const error = failure
    ? (status === 429 || status === 412 ? `${LABEL[source]} is rate-limiting automated searches right now; try again in a few minutes` : explain(failure, LABEL[source]))
    : `${LABEL[source]} refused or failed a moment ago; leaving it alone for a few minutes`;
  return { error, soft: status === 429 || status === 412 };
}

const yearNow = () => new Date().getUTCFullYear();

function openalex(q) {
  return viaCache('openalex', q, DAY, async () => {
    const res = await getJson(`https://api.openalex.org/works?search=${encodeURIComponent(q)}&per-page=8&select=id,title,doi,publication_year,cited_by_count,primary_location`, IDX);
    if (!res.ok || !Array.isArray(res.data?.results)) return { fail: res };
    return {
      items: res.data.results.filter((w) => w && w.title).map((w) => ({
        title: cleanText(stripTags(w.title), 300),
        url: w.doi || w.id || null,
        venue: cleanText(w.primary_location?.source?.display_name || '', 120) || null,
        year: Number(w.publication_year) || null,
        cited: Number.isFinite(w.cited_by_count) ? w.cited_by_count : null,
        doi: w.doi ? String(w.doi).replace(/^https?:\/\/doi\.org\//i, '').toLowerCase() : null,
        kind: 'paper', source: 'openalex',
      })),
    };
  });
}

function crossref(q) {
  return viaCache('crossref', q, DAY, async () => {
    const res = await getJson(`https://api.crossref.org/works?query=${encodeURIComponent(q)}&rows=6&select=title,DOI,container-title,issued,is-referenced-by-count`, IDX);
    const items = res.ok ? res.data?.message?.items : null;
    if (!Array.isArray(items)) return { fail: res };
    return {
      items: items.filter((w) => w && Array.isArray(w.title) && w.title[0]).map((w) => ({
        title: cleanText(stripTags(w.title[0]), 300),
        url: w.DOI ? `https://doi.org/${w.DOI}` : null,
        venue: cleanText((w['container-title'] || [])[0] || '', 120) || null,
        year: Number(w.issued?.['date-parts']?.[0]?.[0]) || null,
        cited: Number.isFinite(w['is-referenced-by-count']) ? w['is-referenced-by-count'] : null,
        doi: w.DOI ? String(w.DOI).toLowerCase() : null,
        kind: 'paper', source: 'crossref',
      })),
    };
  });
}

function wikipedia(q, lang) {
  const host = `${lang === 'zh' ? 'zh' : 'en'}.wikipedia.org`;
  return viaCache('wikipedia', `${lang}:${q}`, DAY, async () => {
    const res = await getJson(`https://${host}/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(q)}&srlimit=4&format=json&origin=*`, IDX);
    const rows = res.ok ? res.data?.query?.search : null;
    if (!Array.isArray(rows)) return { fail: res };
    return {
      items: rows.filter((r) => r && r.title).map((r) => ({
        title: cleanText(r.title, 300),
        url: `https://${host}/wiki/${encodeURIComponent(String(r.title).replace(/ /g, '_')).replace(/%2F/g, '/').replace(/%3A/g, ':')}`,
        venue: lang === 'zh' ? '维基百科' : 'Wikipedia',
        year: null, cited: null,
        edited: r.timestamp ? String(r.timestamp).slice(0, 10) : null,
        kind: 'reference', source: 'wikipedia',
      })),
    };
  });
}

function hackernews(q) {
  return viaCache('hackernews', q, HOUR, async () => {
    const res = await getJson(`https://hn.algolia.com/api/v1/search?query=${encodeURIComponent(q)}&tags=story&hitsPerPage=6`, IDX);
    if (!res.ok || !Array.isArray(res.data?.hits)) return { fail: res };
    return {
      items: res.data.hits.filter((h) => h && h.title && h.objectID && Number(h.points) >= 20).map((h) => ({
        title: cleanText(h.title, 300),
        url: h.url || `https://news.ycombinator.com/item?id=${h.objectID}`,
        thread: `https://news.ycombinator.com/item?id=${h.objectID}`,
        venue: 'Hacker News',
        year: h.created_at_i ? new Date(h.created_at_i * 1000).getUTCFullYear() : null,
        cited: Number(h.points) || null,
        comments: Number.isFinite(h.num_comments) ? h.num_comments : null,
        kind: 'discussion', source: 'hackernews',
      })),
    };
  });
}

/** A matcher for one claim term: whole word (plural allowed), case-insensitive unless it is an acronym; CJK by substring. */
function termMatcher(term) {
  const t = String(term || '').trim();
  if (!t) return () => null;
  if (CJK_RE.test(t)) {
    const lower = t.toLowerCase();
    return (title) => { const i = String(title).toLowerCase().indexOf(lower); return i >= 0 ? String(title).slice(i, i + t.length) : null; };
  }
  const acro = isAcronym(t);
  const body = reEsc(acro ? t.replace(/s$/, '') : t).replace(/\s+/g, '[\\s-]+');
  const re = new RegExp(`(?<![\\p{L}\\p{N}])${body}(?:s|es|['’]s)?(?![\\p{L}\\p{N}])`, acro ? 'u' : 'iu');
  return (title) => { const m = String(title).match(re); return m ? m[0] : null; };
}

/** Which claim terms a title shares (as written in the title), and whether that is enough to keep it. */
function relevance(terms, title) {
  const shared = [];
  let strong = 0; let other = 0;
  terms.forEach((t, i) => {
    const hit = termMatcher(t)(title);
    if (!hit) return;
    shared.push(hit);
    if (i < 2) strong++; else other++;
  });
  return { shared, keep: strong >= 1 || other >= 2 };
}

const normTitle = (t) => String(t || '').toLowerCase().replace(/<[^>]+>/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

function noteFor(it, zh) {
  const parts = [];
  if (it.source === 'wikipedia') {
    parts.push(zh ? '维基百科条目' : 'Wikipedia article');
    if (it.edited) parts.push(zh ? `最后编辑 ${it.edited}` : `last edited ${it.edited}`);
    parts.push(zh ? '请核对它引用的原始来源' : 'check the sources it cites');
    return parts.join(' · ');
  }
  if (it.year) parts.push(String(it.year));
  if (it.source === 'hackernews') {
    let host = '';
    try { host = it.url && !/news\.ycombinator\.com/.test(it.url) ? new URL(it.url).hostname.replace(/^www\./, '') : ''; } catch { /* ignore */ }
    parts.push(host ? `Hacker News discussion of ${host}` : 'Hacker News discussion');
    if (it.cited != null) parts.push(`${fmtCount(it.cited)} points`);
    if (it.comments != null) parts.push(`${fmtCount(it.comments)} comments`);
    parts.push('a discussion, not a source');
    return parts.join(' · ');
  }
  if (it.venue) parts.push(it.venue);
  parts.push(it.cited != null ? (zh ? `被引 ${fmtCount(it.cited)} 次` : `cited ${fmtCount(it.cited)} time${it.cited === 1 ? '' : 's'}`) : (zh ? '引用数未知' : 'citation count unknown'));
  if (it.year && it.year >= yearNow() - 1 && !(it.cited > 5)) parts.push(zh ? '新近发表，尚少引用' : 'recent, few citations yet');
  return parts.join(' · ');
}

const KIND_ORDER = {
  study: ['paper', 'reference', 'discussion'],
  figure: ['paper', 'reference', 'discussion'],
  attribution: ['reference', 'discussion', 'paper'],
  date: ['reference', 'discussion', 'paper'],
  superlative: ['reference', 'discussion', 'paper'],
};

/** One pass over the indexes with one set of words. */
async function searchPass(terms, q, wikiQ, zh, lang, wantHN, doWiki) { // wikiQ: the short keyword query for Wikipedia + HN; doWiki: ask those two (first pass only)
  const errors = [];
  const answered = new Set();
  const take = (source, r) => {
    if (r.error) { errors.push({ source, error: r.error }); return []; }
    answered.add(source);
    return r.items;
  };
  const guard = (items) => items.map((it) => ({ ...it, ...relevance(terms, it.title) })).filter((it) => it.keep);

  const paperTask = (async () => {
    const oa = await openalex(q).catch(() => ({ error: 'OpenAlex failed' }));
    let kept = guard(take('openalex', oa));
    if (!kept.length && !zh) {
      const cr = await crossref(q).catch(() => ({ error: 'Crossref failed' }));
      kept = guard(take('crossref', cr));
    }
    if (!kept.length && zh && !oa.error) errors.push({ source: 'openalex', error: 'OpenAlex found no paper whose title shares these words; it indexes mostly English titles, so a Chinese query rarely matches' });
    return kept;
  })();
  const wikiTask = doWiki
    ? (async () => {
      const r = await wikipedia(wikiQ, lang).catch(() => ({ error: 'Wikipedia failed' }));
      const kept = guard(take('wikipedia', r));
      return kept;
    })()
    : Promise.resolve([]);
  const hnTask = wantHN && doWiki ? (async () => guard(take('hackernews', await hackernews(wikiQ).catch(() => ({ error: 'Hacker News failed' })))))() : Promise.resolve([]);
  const [papers, refs, talk] = await Promise.all([paperTask, wikiTask, hnTask]);
  return { items: [...papers, ...refs, ...talk], errors, answered };
}

/**
 * Real public sources for one claim from claimsFrom(). Never throws.
 * @param {{query:string, terms:string[], figures?:string[], kind:string}} claim
 * @param {{lang?:'en'|'zh', limit?:number}} [opts]
 * @returns {Promise<{ok:true, searched:string, items:object[], errors:{source:string,error:string}[]} | {ok:false, error:string, errors:object[]}>}
 */
export async function findSources(claim, { lang, limit = 5 } = {}) {
  try {
    const terms = (Array.isArray(claim?.terms) ? claim.terms : []).map((t) => cleanText(t)).filter(Boolean).slice(0, 6);
    const L = langOf(lang, `${claim?.quote || ''} ${terms.join(' ')}`);
    const zh = L === 'zh';
    const q = cleanText(claim?.query || buildQuery(terms), 90) || buildQuery(terms);
    if (!q || !terms.length) return { ok: true, searched: '', items: [], errors: [{ source: 'claim', error: zh ? '这句话里没有可以搜索的词' : 'nothing in this sentence to search on' }] };
    const kind = KIND_ORDER[claim?.kind] ? claim.kind : 'figure';
    const short = buildQuery(terms.slice(0, 3));
    const wantHN = !zh; // HN is an English-language forum
    // Wikipedia and HN search want every word, so they get the top 3 terms, once per claim (Wikipedia rate-limits hard);
    // OpenAlex / Crossref rank by relevance and get the full query, then the top 3 terms if nothing relevant came back
    let pass = await searchPass(terms, q, short, zh, L, wantHN, true);
    let searched = q;
    let allErrors = pass.errors;
    const answered = new Set(pass.answered);
    if (!pass.items.length && short && short !== q) {
      const again = await searchPass(terms, short, short, zh, L, wantHN, false);
      searched = short;
      again.answered.forEach((s) => answered.add(s));
      // one error per index: an index that answered the retry is fine; the retry's word wins when both failed
      const bySource = new Map(allErrors.map((e) => [e.source, e]));
      for (const s of again.answered) bySource.delete(s);
      for (const e of again.errors) bySource.set(e.source, e);
      allErrors = [...bySource.values()];
      pass = again;
    }
    if (!answered.size) {
      return { ok: false, error: zh ? '这些资料库暂时都没有响应，请稍后再试' : 'None of the public indexes answered just now; try again in a minute', errors: allErrors };
    }
    // rank: claim kind decides which kind of source comes first; inside a kind, shared terms, then citations/points, then recency
    const order = KIND_ORDER[kind];
    const ranked = pass.items.slice().sort((a, b) =>
      order.indexOf(a.kind) - order.indexOf(b.kind)
      || b.shared.length - a.shared.length
      || (b.cited ?? -1) - (a.cited ?? -1)
      || (b.year ?? 0) - (a.year ?? 0));
    const seenDoi = new Set(); const seenTitle = new Set(); const perIndex = new Map();
    const items = [];
    for (const it of ranked) {
      const nt = normTitle(it.title);
      if ((it.doi && seenDoi.has(it.doi)) || seenTitle.has(nt)) continue;
      const n = perIndex.get(it.source) || 0;
      if (n >= 3) continue;
      if (it.doi) seenDoi.add(it.doi);
      seenTitle.add(nt);
      perIndex.set(it.source, n + 1);
      items.push({
        title: it.title, url: it.url, venue: it.venue, year: it.year, cited: it.cited,
        kind: it.kind, source: it.source, shared: [...new Set(it.shared)], note: noteFor(it, zh),
      });
      if (items.length >= limit) break;
    }
    return { ok: true, searched, items, errors: allErrors };
  } catch (e) {
    return { ok: false, error: `Source search failed (${e?.message || e})`, errors: [] };
  }
}
